// Manifestvagt 0.3.0 (D-399; reviewfund F-1 og N-1 til N-7): vagtens egne tests. V01–V05 prøver forklaringsfunktionerne.
// V06–V21 prøver tillidsgrænsen, godkendelsesbindingen, registerreglen og kommandolinjen i midlertidige git-repoer:
// basis, PR-head og GitHubs merge-commit bygges med git-plumbing (ingen netværk, intet push, repoet her røres ikke).
//   node --test tests/mastery-ci/manifest-vagt.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  sammenlign, testfilSignaler, vurdér, validérKonfig, læsRegister, gyldigRelativSti, rapport, EXIT,
  KONFIG_STI, KONFIG_SKEMA, REGISTER_SKEMA, VAGT_VERSION, VAGTFILER, VAGT_WORKFLOW,
} from "../../tools/mastery-fold/manifest-vagt.mjs";

const H = "0".repeat(64), H2 = "1".repeat(64);
const base = () => ({
  gate: "historisk", motor: { modul: "m.mjs", engine_version: "v1", kode_sha256: H }, testmappe: "tests/mastery", filer: ["a.test.mjs", "b.test.mjs"],
  todo: [{ fil: "b.test.mjs", navn: "S11b åben", grund: "afventer" }], tests: [{ fil: "a.test.mjs", navn: "A1 x" }, { fil: "b.test.mjs", navn: "B1 y" }],
});
const koder = (l) => l.map((x) => x.kode).sort();

test("V01 uændret manifest: intet blokerende og intet at review", () => {
  assert.deepEqual(sammenlign(base(), base()), { blok: [], info: [] });
});

test("V02 fjernet testfil, fjernet test og omdøbning blokerer; en omdøbning tæller som fjernelse plus tilføjelse", () => {
  const nu = base(); nu.filer = ["a.test.mjs"]; nu.tests = [{ fil: "a.test.mjs", navn: "A1 x ændret" }];
  const d = sammenlign(base(), nu);
  assert.deepEqual(koder(d.blok), ["mulig_omdøbning", "test_fjernet", "test_fjernet", "testfil_fjernet"]);
  assert.deepEqual(koder(d.info), ["test_tilføjet"]);
});

test("V03 TODO-ændringer blokerer: ny TODO, fjernet TODO og ændret grund", () => {
  const ny = base(); ny.todo.push({ fil: "a.test.mjs", navn: "A1 x", grund: "senere" });
  assert.deepEqual(koder(sammenlign(base(), ny).blok), ["todo_tilføjet"]);
  const væk = base(); væk.todo = [];
  assert.deepEqual(koder(sammenlign(base(), væk).blok), ["todo_fjernet"]);
  const grund = base(); grund.todo[0].grund = "noget andet";
  assert.deepEqual(koder(sammenlign(base(), grund).blok), ["todo_grund_ændret"]);
});

test("V04 motorbinding, kodehash, forventninger, gate, testmappe og grænser: ændringer blokerer; en tilføjet kodehash er en skærpelse", () => {
  const c = (f) => { const x = base(); f(x); return koder(sammenlign(base(), x).blok); };
  assert.deepEqual(c((x) => { x.motor.modul = "n.mjs"; }), ["motorbinding_ændret"]);
  assert.deepEqual(c((x) => { x.motor.engine_version = "v2"; }), ["motorbinding_ændret"]);
  assert.deepEqual(c((x) => { x.motor.kode_sha256 = H2; }), ["kodehash_ændret"]);
  assert.deepEqual(c((x) => { delete x.motor.kode_sha256; }), ["kodehash_ændret"]);
  assert.deepEqual(c((x) => { x.forventninger = { modul: "f.mjs", sha256: H }; }), ["forventningsbinding_ændret"]);
  assert.deepEqual(c((x) => { x.gate = "pilot"; }), ["gate_ændret"]);
  assert.deepEqual(c((x) => { x.testmappe = "andet"; }), ["testmappe_ændret"]);
  assert.deepEqual(c((x) => { x.grænser = { test_ms: 999_999 }; }), ["grænser_ændret"]);
  const r = base(); delete r.motor.kode_sha256; delete r.gate;
  const d = sammenlign(r, base());
  assert.deepEqual(d.blok, []);
  assert.deepEqual(koder(d.info), ["gate_tilføjet", "kodehash_tilføjet"]);
});

test("V05 testfilsignaler: færre assertions, ændrede assertionlinjer, skip/todo, tidlig udgang, catch, golden hash og fixtures", () => {
  const ref = `test("a", () => {\n  assert.equal(f(1), 2);\n  assert.ok(g());\n});\nconst GOLD = "${"a".repeat(64)}";\n`;
  const svag = `test("a", { skip: true }, () => {\n  if (!x) return;\n  try { assert.ok(g()); } catch {}\n});\nconst GOLD = "${"b".repeat(64)}";\n`;
  assert.deepEqual(koder(testfilSignaler("tests/mastery/x.test.mjs", ref, svag)),
    ["assertionlinjer_ændret_eller_fjernet", "færre_assertions", "golden_hash_ændret", "ny_catch", "ny_tidlig_udgang", "skip_eller_todo_tilføjet", "testfil_ændret"]);
  assert.deepEqual(testfilSignaler("tests/mastery/x.test.mjs", ref, ref), []);
  assert.deepEqual(koder(testfilSignaler("tests/mastery/support/f.mjs", "a", "b")), ["fixture_eller_forventning_ændret", "testfil_ændret"]);
  assert.deepEqual(koder(testfilSignaler("x", null, "a")), ["testfil_ny"]);
  assert.deepEqual(koder(testfilSignaler("x", "a", null)), ["testfil_slettet"]);
});

// ---------------------------------------------------------------------------------------------------------------------
// Midlertidige git-repoer. Hver commit bygges med read-tree/update-index/write-tree/commit-tree i et eget indeks, og
// GitHubs merge-commit med `git merge-tree --write-tree` (første forælder = basis). Forfatter og tid er faste.

const ROD = fileURLToPath(new URL("../..", import.meta.url));
const VAGTKODE = Object.fromEntries(VAGTFILER.map((s) => [s, readFileSync(join(ROD, ...s.split("/")))]));
const ENV = {
  ...process.env, GIT_AUTHOR_NAME: "vagt-test", GIT_AUTHOR_EMAIL: "vagt-test@example.invalid", GIT_COMMITTER_NAME: "vagt-test",
  GIT_COMMITTER_EMAIL: "vagt-test@example.invalid", GIT_AUTHOR_DATE: "2026-12-20T12:00:00Z", GIT_COMMITTER_DATE: "2026-12-20T12:00:00Z",
};
const REG = "tests/mastery-ci/godkendelser.json";
const KONFIG_OBJ = {
  skema: KONFIG_SKEMA, beskyttet: ["tests/mastery/", "tests/mastery-ci/", "tools/mastery-fold/", VAGT_WORKFLOW],
  register: REG, manifester: { historisk: "tests/mastery/ci-manifest.json" },
};
const MANIFEST = JSON.stringify(base(), null, 1);
const CASE = `test("A1 x", () => {\n  assert.equal(f(1), 2);\n  assert.ok(g());\n});\n`;
const sha = (t) => createHash("sha256").update(t).digest("hex");
const register = (godkendelser = []) => JSON.stringify({ skema: REGISTER_SKEMA, godkendelser }, null, 1) + "\n";
const STANDARD = () => ({
  ...VAGTKODE,
  [KONFIG_STI]: JSON.stringify(KONFIG_OBJ, null, 1),
  [REG]: register(),
  "tests/mastery/ci-manifest.json": MANIFEST,
  "tests/mastery/a.test.mjs": CASE,
  "tests/mastery/support/cases.mjs": "export const x = 1;\n",
  "index.html": "<!doctype html>\n",
});

class Repo {
  constructor() {
    this.dir = mkdtempSync(join(tmpdir(), "mvagt-git-"));
    this.idx = join(this.dir, ".git", "vagt-test-index");
    this.g(["init", "-q", "-b", "main"]);
    this.n = 0;
  }
  g(args, input, env = ENV) { return execFileSync("git", ["-C", this.dir, ...args], { env, input, maxBuffer: 1 << 26, stdio: ["pipe", "pipe", "pipe"] }).toString().trim(); }
  /** Ny commit på `forælder` med ændringerne: sti → indhold (string/Buffer), null (slet) eller { mode, objekt }. */
  commit(forælder, ændringer) {
    const env = { ...ENV, GIT_INDEX_FILE: this.idx };
    this.g(forælder ? ["read-tree", forælder] : ["read-tree", "--empty"], undefined, env);
    for (const [sti, v] of Object.entries(ændringer)) {
      if (v === null) this.g(["update-index", "--force-remove", "--", sti], undefined, env);
      else if (typeof v === "object" && !Buffer.isBuffer(v)) this.g(["update-index", "--add", "--cacheinfo", `${v.mode},${v.objekt},${sti}`], undefined, env);
      else this.g(["update-index", "--add", "--cacheinfo", `100644,${this.g(["hash-object", "-w", "--stdin"], v)},${sti}`], undefined, env);
    }
    const træ = this.g(["write-tree"], undefined, env);
    return this.g(["commit-tree", træ, ...(forælder ? ["-p", forælder] : []), "-m", `c${++this.n}`]);
  }
  /** GitHubs merge-commit for en PR: første forælder = basis, anden = PR'ens head. */
  merge(basis, head) {
    const træ = this.g(["merge-tree", "--write-tree", basis, head]).split("\n")[0];
    return this.g(["commit-tree", træ, "-p", basis, "-p", head, "-m", `merge ${++this.n}`]);
  }
  blob(t) { return this.g(["hash-object", "-w", "--stdin"], t); }
  ryd() { rmSync(this.dir, { recursive: true, force: true }); }
}

/** Basis med standardindhold (plus `over`), en PR med `ændringer` og merge-committen. */
function scenarie(ændringer, { over = {}, repo = new Repo() } = {}) {
  const basis = repo.commit(null, { ...STANDARD(), ...over });
  const head = repo.commit(basis, ændringer);
  return { repo, basis, head, mc: repo.merge(basis, head) };
}
const v = (s, pr = 804) => vurdér({ repo: s.repo.dir, mergeCommit: s.mc, prNummer: pr });
/** Godkendelsesposten, som ejeren ville tilføje ud fra forslaget. */
const post = (forslag, x = {}) => ({ id: "G-1", ...forslag, dato: "2026-12-20", ejerbeslutning: "D-399 (testens ejerbeslutning)", ...x });

/** Kør kommandolinjen som workflowet: begge filer hentes fra basis (git show) til en særskilt mappe. */
function kørCli(s, pr = 804, { kopi } = {}) {
  const d = mkdtempSync(join(tmpdir(), "mvagt-basis-"));
  try {
    mkdirSync(join(d, "tools", "mastery-fold"), { recursive: true });
    for (const sti of VAGTFILER) writeFileSync(join(d, ...sti.split("/")), kopi?.[sti] ?? execFileSync("git", ["-C", s.repo.dir, "show", `${s.basis}:${sti}`]));
    return spawnSync(process.execPath, [join(d, "tools", "mastery-fold", "manifest-vagt-cli.mjs"), "--repo", s.repo.dir, "--merge-commit", s.mc, "--pr-nummer", String(pr)],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  } finally { rmSync(d, { recursive: true, force: true }); }
}
const STATUSLINJE = /^manifest-vagt-0\.3\.0: (UÆNDRET|GODKENDT|REGISTERÆNDRING)$/;

test("V06 ingen betroet basis: manglende eller løs konfiguration, en commit uden to forældre og ugyldigt input giver INGEN BETROET BASIS (exit 1)", () => {
  const s = scenarie({ "tests/mastery/a.test.mjs": "x" }, { over: { [KONFIG_STI]: null } });
  try {
    assert.equal(v(s).status, "INGEN BETROET BASIS");
    assert.equal(vurdér({ repo: s.repo.dir, mergeCommit: s.head, prNummer: 804 }).status, "INGEN BETROET BASIS", "PR-head er ikke en merge-commit");
    for (const [mc, pr] of [["abc", 804], [s.mc, 0], [s.mc, 1.5], [s.mc, "804"]]) assert.equal(vurdér({ repo: s.repo.dir, mergeCommit: mc, prNummer: pr }).status, "INGEN BETROET BASIS");
    const c = kørCli(s);
    assert.equal(c.status, 1, c.stdout);
    assert.equal(c.stdout.split("\n")[0], "manifest-vagt-0.3.0: INGEN BETROET BASIS");
  } finally { s.repo.ryd(); }
  // En konfiguration, der ikke beskytter sig selv, vagten, kommandolinjen eller vagtworkflowet, eller som har en
  // ignorer-liste (N-5) eller et andet skema, er ikke betroet.
  const minus = (sti) => ({ ...KONFIG_OBJ, beskyttet: KONFIG_OBJ.beskyttet.filter((b) => b !== sti) });
  for (const k of [minus("tests/mastery-ci/"), minus("tools/mastery-fold/"), minus(VAGT_WORKFLOW), { ...KONFIG_OBJ, skema: "manifest-vagt-konfig-2" },
    { ...KONFIG_OBJ, ignorer: [] }, { ...KONFIG_OBJ, register: "andet.json" }, { ...KONFIG_OBJ, manifester: { x: "../x.json" } }, [], null])
    assert.ok(validérKonfig(k).fejl, JSON.stringify(k));
  assert.equal(EXIT["INGEN BETROET BASIS"], 1);
});

test("V07 UÆNDRET: ændringer uden for de beskyttede stier og usporede lokale filer tæller ikke (N-5: git-træet, ikke disken)", () => {
  const s = scenarie({ "index.html": "<!doctype html><title>ny</title>\n" });
  try {
    writeFileSync(join(s.repo.dir, "lokal-uden-for-git.mjs"), "x");
    mkdirSync(join(s.repo.dir, "tools", "mastery-fold", ".sim-out"), { recursive: true });
    writeFileSync(join(s.repo.dir, "tools", "mastery-fold", ".sim-out", "r.json"), "{}");
    const r = v(s);
    assert.equal(r.status, "UÆNDRET");
    assert.deepEqual(r.afvigelser, []);
    const c = kørCli(s);
    assert.equal(c.status, 0, c.stdout);
    assert.match(c.stdout.split("\n")[0], STATUSLINJE);
  } finally { s.repo.ryd(); }
});

test("V08 svækket assertion, ændret fixture, ny og slettet testfil og en committet .sim-fil kræver godkendelse; forslaget er præcist", () => {
  const svag = `test("A1 x", () => {\n  assert.ok(g());\n});\n`;
  const s = scenarie({ "tests/mastery/a.test.mjs": svag, "tests/mastery/support/cases.mjs": "export const x = 2;\n", "tests/mastery/ny.test.mjs": "x", "tools/mastery-fold/.sim-ondt.mjs": "export default 1;\n" });
  const s2 = scenarie({ "tests/mastery/a.test.mjs": null });
  try {
    const r = v(s);
    assert.equal(r.status, "KRÆVER EJERGODKENDELSE");
    assert.equal(r.godkendelse, null);
    assert.deepEqual(r.forslag.ændringer, {
      "tests/mastery/a.test.mjs": { før: sha(CASE), efter: sha(svag) },
      "tests/mastery/ny.test.mjs": { før: null, efter: sha("x") },
      "tests/mastery/support/cases.mjs": { før: sha("export const x = 1;\n"), efter: sha("export const x = 2;\n") },
      "tools/mastery-fold/.sim-ondt.mjs": { før: null, efter: sha("export default 1;\n") },
    });
    assert.equal(r.forslag.pr, 804);
    assert.equal(r.forslag.basis_fingeraftryk, r.fingeraftryk);
    for (const k of ["færre_assertions", "fixture_eller_forventning_ændret", "testfil_ny"]) assert.ok(r.forklaring.some((x) => x.kode === k), k);
    const c = kørCli(s);
    assert.equal(c.status, 1, c.stdout);
    assert.equal(c.stdout.split("\n")[0], "manifest-vagt-0.3.0: KRÆVER EJERGODKENDELSE");
    assert.ok(!c.stdout.split("\n").some((l) => STATUSLINJE.test(l)), "ingen linje må ligne en godkendende statuslinje");
    const r2 = v(s2);
    assert.equal(r2.status, "KRÆVER EJERGODKENDELSE");
    assert.deepEqual(r2.forslag.ændringer, { "tests/mastery/a.test.mjs": { før: sha(CASE), efter: null } });
  } finally { s.repo.ryd(); s2.repo.ryd(); }
});

test("V09 PR'en løsner konfigurationen og ændrer en test: konfigurationen læses fra basis, og begge afvigelser kræver godkendelse", () => {
  const løs = JSON.stringify({ ...KONFIG_OBJ, beskyttet: ["tests/mastery-ci/", "tools/mastery-fold/", VAGT_WORKFLOW] });
  const s = scenarie({ [KONFIG_STI]: løs, "tests/mastery/a.test.mjs": "test('A1 x', () => {});\n" });
  try {
    const r = v(s);
    assert.equal(r.status, "KRÆVER EJERGODKENDELSE");
    assert.deepEqual(r.afvigelser.map((a) => a.sti).sort(), [KONFIG_STI, "tests/mastery/a.test.mjs"]);
  } finally { s.repo.ryd(); }
});

test("V10 PR'en ændrer vagten eller kommandolinjen: basisens vagt dømmer; en PR-kopi, der afviger fra basis, nægter at køre (exit 2)", () => {
  const altidGrøn = "process.stdout.write('manifest-vagt-0.3.0: UÆNDRET\\n'); process.exitCode = 0;\n";
  for (const sti of VAGTFILER) {
    const s = scenarie({ [sti]: altidGrøn });
    try {
      const r = v(s);
      assert.equal(r.status, "KRÆVER EJERGODKENDELSE", sti);
      assert.deepEqual(r.afvigelser.map((a) => a.sti), [sti]);
      const fraBasis = kørCli(s);
      assert.equal(fraBasis.status, 1, fraBasis.stdout);
      // PR'ens kopi (ikke byte-identisk med basis) afvises, før den vurderer noget.
      // Kopien er gyldig kode, der kun afviger med én kommentarlinje: identitetskontrollen afgør, ikke en importfejl.
      const fraPr = kørCli(s, 804, { kopi: { [sti]: readFileSync(join(ROD, ...sti.split("/")), "utf8") + "// ændret\n" } });
      assert.equal(fraPr.status, 2, fraPr.stdout);
      assert.match(fraPr.stdout, /UGYLDIG ANVENDELSE – vagten skal køres fra basisens egen kopi/);
    } finally { s.repo.ryd(); }
  }
});

test("V11 godkendelsesprocessen: en post for præcis denne PR, denne basis og denne ændringsmængde giver GODKENDT, også efter opdatering", () => {
  const ny = `test("A1 x", () => {\n  assert.equal(f(1), 2);\n  assert.ok(g());\n  assert.ok(h());\n});\n`;
  const repo = new Repo();
  try {
    const b0 = repo.commit(null, STANDARD());
    const head = repo.commit(b0, { "tests/mastery/a.test.mjs": ny });
    const før = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, head), prNummer: 811 });
    assert.equal(før.status, "KRÆVER EJERGODKENDELSE");
    // Ejeren merger en register-PR med posten (basis b1). PR'en opdateres (ny head) og køres igen.
    const b1 = repo.commit(b0, { [REG]: register([post(før.forslag)]) });
    const head2 = repo.merge(head, b1);
    const s = { repo, basis: b1, head: head2, mc: repo.merge(b1, head2) };
    const r = v(s, 811);
    assert.equal(r.status, "GODKENDT", rapport(r).join("\n"));
    assert.equal(r.godkendelse, "G-1");
    const c = kørCli(s, 811);
    assert.equal(c.status, 0, c.stdout);
    assert.equal(c.stdout.split("\n")[0], "manifest-vagt-0.3.0: GODKENDT");
    // Samme indhold uden at opdatere PR'en (gammel head, ny basis): ny merge-commit, godkendelsen gælder stadig.
    assert.equal(v({ repo, basis: b1, head, mc: repo.merge(b1, head) }, 811).status, "GODKENDT");
  } finally { repo.ryd(); }
});

test("V12 N-3: anden PR, anden basis, delmængde, overmængde, kombination, anden hash og ugyldige poster matcher ikke; sletning kan godkendes", () => {
  const ny = "test('A1 x', () => { assert.ok(1); });\n", ny2 = "export const x = 3;\n";
  const repo = new Repo();
  try {
    const b0 = repo.commit(null, STANDARD());
    const hA = repo.commit(b0, { "tests/mastery/a.test.mjs": ny });
    const fA = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, hA), prNummer: 820 }).forslag;
    const hAB = repo.commit(b0, { "tests/mastery/a.test.mjs": ny, "tests/mastery/support/cases.mjs": ny2 });
    const fAB = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, hAB), prNummer: 820 }).forslag;
    const prøv = (poster, head, pr) => { const b = repo.commit(b0, { [REG]: register(poster) }); return vurdér({ repo: repo.dir, mergeCommit: repo.merge(b, head), prNummer: pr }); };
    assert.equal(prøv([post(fA)], hA, 820).status, "GODKENDT", "kontrol");
    assert.equal(prøv([post(fA)], hA, 821).status, "KRÆVER EJERGODKENDELSE", "anden PR (genbrug)");
    assert.equal(prøv([post(fA)], hAB, 820).status, "KRÆVER EJERGODKENDELSE", "overmængde");
    assert.equal(prøv([post(fAB)], hA, 820).status, "KRÆVER EJERGODKENDELSE", "delmængde");
    const fB = { ...fAB, ændringer: { "tests/mastery/support/cases.mjs": fAB.ændringer["tests/mastery/support/cases.mjs"] } };
    assert.equal(prøv([post(fA), post(fB, { id: "G-2" })], hAB, 820).status, "KRÆVER EJERGODKENDELSE", "kombination af to separate poster");
    assert.equal(prøv([post({ ...fA, basis_fingeraftryk: H })], hA, 820).status, "KRÆVER EJERGODKENDELSE", "anden basis");
    const forkert = { ...fA, ændringer: { "tests/mastery/a.test.mjs": { før: fA.ændringer["tests/mastery/a.test.mjs"].før, efter: H2 } } };
    assert.equal(prøv([post(forkert)], hA, 820).status, "KRÆVER EJERGODKENDELSE", "anden hash");
    for (const x of [{ ejerbeslutning: "ok" }, { dato: "i dag" }, { pr: "820" }, { pr: 0 }, { basis_fingeraftryk: "abc" }, { id: "" },
      { ændringer: { "../uden/for.mjs": { før: null, efter: H } } }, { ændringer: { "tests/mastery/a.test.mjs": { efter: H } } },
      { ændringer: { "tests/mastery/a.test.mjs": { før: H, efter: H } } }, { ændringer: { [REG]: { før: null, efter: H } } }]) {
      const r = prøv([post(fA, x)], hA, 820);
      assert.equal(r.status, "KRÆVER EJERGODKENDELSE", JSON.stringify(x));
      assert.ok(r.fejl.some((f) => /godkendelse (G-1|#0) er ugyldig/.test(f)), JSON.stringify(x));
    }
    assert.equal(prøv([post(fA), post(fA)], hA, 820).fejl.filter((f) => /ugyldig/.test(f)).length, 1, "en dublet-id tæller kun første gang");
    const hDel = repo.commit(b0, { "tests/mastery/a.test.mjs": null });
    const fDel = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, hDel), prNummer: 822 }).forslag;
    assert.deepEqual(fDel.ændringer, { "tests/mastery/a.test.mjs": { før: sha(CASE), efter: null } });
    assert.equal(prøv([post(fDel)], hDel, 822).status, "GODKENDT", "sletning godkendt med efter = null");
  } finally { repo.ryd(); }
});

test("V13 N-4: ændrer main's beskyttede indhold sig, er godkendelsen ugyldig; en ændring uden for den beskyttede mængde rører den ikke", () => {
  const ny = "test('A1 x', () => { assert.ok(1); });\n";
  const repo = new Repo();
  try {
    const b0 = repo.commit(null, STANDARD());
    const h = repo.commit(b0, { "tests/mastery/a.test.mjs": ny });
    const f = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, h), prNummer: 830 }).forslag;
    const b1 = repo.commit(b0, { [REG]: register([post(f)]) });
    assert.equal(vurdér({ repo: repo.dir, mergeCommit: repo.merge(b1, h), prNummer: 830 }).status, "GODKENDT");
    const uden = repo.commit(b1, { "index.html": "<!doctype html><p>andet</p>\n" });
    assert.equal(vurdér({ repo: repo.dir, mergeCommit: repo.merge(uden, h), prNummer: 830 }).status, "GODKENDT", "ubeskyttet ændring på main");
    const med = repo.commit(b1, { "tests/mastery/support/cases.mjs": "export const x = 9;\n" });
    const r = vurdér({ repo: repo.dir, mergeCommit: repo.merge(med, h), prNummer: 830 });
    assert.equal(r.status, "KRÆVER EJERGODKENDELSE", "beskyttet ændring på main: ny godkendelse kræves");
    assert.notEqual(r.forslag.basis_fingeraftryk, f.basis_fingeraftryk);
  } finally { repo.ryd(); }
});

test("V14 N-2 registerreglen: en ren tilføjelse er REGISTERÆNDRING og vises fuldt; alt andet i en register-PR kræver godkendelse", () => {
  const repo = new Repo();
  try {
    const gammel = post({ pr: 801, basis_fingeraftryk: H, ændringer: { "tests/mastery/a.test.mjs": { før: H, efter: H2 } } }, { id: "G-0" });
    const b0 = repo.commit(null, { ...STANDARD(), [REG]: register([gammel]) });
    const ny = post({ pr: 811, basis_fingeraftryk: H, ændringer: { [VAGT_WORKFLOW]: { før: null, efter: H2 } } }, { id: "G-1" });
    const prøv = (ændringer, pr = 812) => vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, repo.commit(b0, ændringer)), prNummer: pr });
    const ok = prøv({ [REG]: register([gammel, ny]) });
    assert.equal(ok.status, "REGISTERÆNDRING");
    assert.deepEqual(ok.nyePoster.map((g) => g.id), ["G-1"]);
    const linjer = rapport(ok);
    assert.ok(linjer.some((l) => l.includes("NY GODKENDELSE G-1 for PR #811")));
    assert.ok(linjer.some((l) => l.includes(`${VAGT_WORKFLOW}: (ny) → ${H2}`)));
    const sager = [
      [{ [REG]: register([gammel, ny]), "index.html": "x\n" }, /skal stå alene; diffen rører også: index\.html/],
      [{ [REG]: register([gammel, ny]), "tests/mastery/a.test.mjs": "x" }, /skal stå alene/],
      [{ [REG]: register([{ ...gammel, pr: 999 }, ny]) }, /kun tilføjes til/],
      [{ [REG]: register([ny]) }, /kun tilføjes til/],
      [{ [REG]: register([ny, gammel]) }, /kun tilføjes til/],
      [{ [REG]: JSON.stringify({ skema: REGISTER_SKEMA, godkendelser: [gammel] }) }, /uden nye poster/],
      [{ [REG]: register([gammel, { ...ny, ændringer: { [REG]: { før: null, efter: H2 } } }]) }, /nye register er ugyldigt/],
      [{ [REG]: register([gammel, { ...ny, ejerbeslutning: "kort" }]) }, /nye register er ugyldigt/],
      [{ [REG]: "{ikke json" }, /nye register er ugyldigt/],
      [{ [REG]: JSON.stringify({ skema: "godkendelser-1", godkendelser: [] }) }, /nye register er ugyldigt/],
      [{ [REG]: null }, /nye register er ugyldigt/],
    ];
    for (const [æ, fejl] of sager) {
      const r = prøv(æ);
      assert.equal(r.status, "KRÆVER EJERGODKENDELSE", JSON.stringify(Object.keys(æ)));
      assert.ok(r.fejl.some((f) => fejl.test(f)), `${fejl}: ${r.fejl.join(" | ")}`);
    }
    // En post kan ikke godkende den register-PR, den står i.
    const egen = prøv({ [REG]: register([gammel, { ...ny, pr: 812 }]) }, 812);
    assert.equal(egen.status, "KRÆVER EJERGODKENDELSE");
    assert.ok(egen.fejl.some((f) => /kan ikke godkende den register-PR, den står i \(#812\)/.test(f)));
    // Et nyt id må ikke genbruge et eksisterende id.
    const dublet = prøv({ [REG]: register([gammel, { ...ny, id: "G-0" }]) });
    assert.equal(dublet.status, "KRÆVER EJERGODKENDELSE");
    assert.ok(dublet.fejl.some((f) => /id G-0 findes allerede/.test(f)));
  } finally { repo.ryd(); }
});

test("V14b reviewfund V-1: en gammel post, der er blevet ugyldig (fx efter en indsnævret konfiguration), låser ikke registret", () => {
  const repo = new Repo();
  try {
    // Posten godkendte engang en sti, som basisens konfiguration ikke længere beskytter: den er ugyldig og tæller ikke.
    const forældet = post({ pr: 790, basis_fingeraftryk: H, ændringer: { "andet/ikke-beskyttet.mjs": { før: null, efter: H2 } } }, { id: "G-gl" });
    const b0 = repo.commit(null, { ...STANDARD(), [REG]: register([forældet]) });
    const ny = post({ pr: 811, basis_fingeraftryk: H, ændringer: { [VAGT_WORKFLOW]: { før: null, efter: H2 } } }, { id: "G-1" });
    const r = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, repo.commit(b0, { [REG]: register([forældet, ny]) })), prNummer: 812 });
    assert.equal(r.status, "REGISTERÆNDRING", r.fejl.join(" | "));
    assert.ok(r.fejl.some((f) => /basisregister: godkendelse G-gl er ugyldig/.test(f)), "den gamle post rapporteres, men blokerer ikke");
    // En ugyldig NY post afvises stadig.
    const r2 = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, repo.commit(b0, { [REG]: register([forældet, { ...ny, ændringer: { "andet/x.mjs": { før: null, efter: H2 } } }]) })), prNummer: 812 });
    assert.equal(r2.status, "KRÆVER EJERGODKENDELSE");
  } finally { repo.ryd(); }
});

test("V15 symbolske links og gitlinks kan aldrig godkendes; stier uden for træet er ugyldige", () => {
  const repo = new Repo();
  try {
    const b0 = repo.commit(null, STANDARD());
    const link = repo.commit(b0, { "tests/mastery/a.test.mjs": { mode: "120000", objekt: repo.blob("../../index.html") } });
    const gl = repo.commit(b0, { "tests/mastery/modul": { mode: "160000", objekt: b0 } });
    for (const h of [link, gl]) {
      const r = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, h), prNummer: 840 });
      assert.equal(r.status, "KRÆVER EJERGODKENDELSE");
      assert.equal(r.forslag, null, "der foreslås ingen godkendelse");
      assert.ok(r.fejl.some((f) => /kan aldrig godkendes/.test(f)));
    }
  } finally { repo.ryd(); }
  for (const p of ["../x", "/abs", "C:/x", "a\\b", "a//b", "./a", "a/../b", ""]) assert.equal(gyldigRelativSti(p), false, p);
  assert.equal(gyldigRelativSti("tests/mastery/a.test.mjs"), true);
});

test("V16 N-6 kommandolinjen fejler lukket: ugyldige argumenter giver exit 2; et ugyldigt repo giver exit 1 uden statuslinje", () => {
  const cli = join(ROD, "tools", "mastery-fold", "manifest-vagt-cli.mjs");
  const k = (...a) => spawnSync(process.execPath, [cli, ...a], { encoding: "utf8", timeout: 60_000, env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  const mc = "a".repeat(40);
  for (const a of [[], ["--repo", "."], ["--repo", ".", "--merge-commit", mc], ["--repo", ".", "--merge-commit", "abc", "--pr-nummer", "1"],
    ["--repo", ".", "--merge-commit", mc, "--pr-nummer", "0"], ["--repo", ".", "--merge-commit", mc, "--pr-nummer", "1e3"],
    ["--repo", ".", "--merge-commit", mc, "--pr-nummer", "-1"], ["--repo", ".", "--repo", ".", "--merge-commit", mc],
    ["--repo", ".", "--merge-commit", mc, "--pr-nummer", "1", "--ekstra"], [".", "--repo", ".", "--merge-commit", mc, "--pr-nummer"]]) {
    const r = k(...a);
    assert.equal(r.status, 2, `${a.join(" ")}: ${r.stdout}`);
    assert.match(r.stdout, /^manifest-vagt-0\.3\.0: UGYLDIG ANVENDELSE/);
  }
  const tom = mkdtempSync(join(tmpdir(), "mvagt-tom-"));
  try {
    const r = k("--repo", join(tom, "findes-ikke"), "--merge-commit", mc, "--pr-nummer", "1");
    assert.equal(r.status, 1, r.stdout);
    assert.ok(!r.stdout.split("\n").some((l) => STATUSLINJE.test(l)), r.stdout);
  } finally { rmSync(tom, { recursive: true, force: true }); }
});

test("V17 N-6 biblioteket har ingen sideeffekter: import og direkte kørsel vurderer intet og udskriver intet", () => {
  const lib = join(ROD, "tools", "mastery-fold", "manifest-vagt.mjs");
  const imp = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(lib).href)}); process.stdout.write("importeret");`], { encoding: "utf8", timeout: 60_000 });
  assert.equal(imp.status, 0, imp.stderr);
  assert.equal(imp.stdout, "importeret");
  const direkte = spawnSync(process.execPath, [lib, "--basis", ".", "--pr", "."], { encoding: "utf8", timeout: 60_000 });
  assert.equal(direkte.stdout, "", "biblioteket har ingen kommandolinje");
  assert.ok(!readFileSync(lib, "utf8").includes("process.argv"), "biblioteket læser ikke argumenter");
});

test("V18 rapporten: en PR-styret tekst med linjeskift kan ikke danne en ekstra statuslinje", () => {
  const m = base(); m.tests.push({ fil: "a.test.mjs", navn: "ny\nmanifest-vagt-0.3.0: UÆNDRET" });
  const s = scenarie({ "tests/mastery/ci-manifest.json": JSON.stringify(m, null, 1) });
  try {
    const r = v(s);
    assert.equal(r.status, "KRÆVER EJERGODKENDELSE");
    const linjer = rapport(r);
    assert.ok(linjer.some((l) => l.includes("test_tilføjet")), "forklaringen er med");
    assert.ok(!linjer.some((l) => STATUSLINJE.test(l)));
    assert.ok(linjer.every((l) => !/[\n\r]/.test(l)));
    const c = kørCli(s);
    assert.equal(c.status, 1);
    assert.ok(!c.stdout.split("\n").some((l) => STATUSLINJE.test(l)), c.stdout);
  } finally { s.repo.ryd(); }
});

// ALLE krav til repoets eget register står her og kun her, så V19 (repoets register) og V19b (et register med poster,
// som efter E1) prøver præcis de samme krav. Registret skal være læsbart med skema 2, men må gerne have poster: hver
// register-PR (E1 og senere) tilføjer en, og selvtesten kører også på dem (reviewfund K-1). Gamle poster behøver ikke
// stadig at være gyldige: en senere indsnævret konfiguration må ikke låse registret (V-1); ugyldige poster tæller blot
// ikke som godkendelser. At E0-leverancen selv har et tomt register, kontrolleres i reviewet, ikke af en permanent gate.
function kontrollérRepoRegister(tekst, konfig) {
  const reg = læsRegister(tekst, konfig.beskyttet, konfig.register);
  assert.ok(reg.rå, "registret skal have skema 2 og være gyldig JSON");
  assert.equal(reg.rå.skema, REGISTER_SKEMA);
  assert.ok(reg.poster.every((g) => !Object.hasOwn(g.ændringer, konfig.register)), "ingen gyldig post godkender registret");
  return reg;
}

test("V19 repoets egen konfiguration og register: skema 3 og 2, hele mestringssuiten og begge workflows beskyttet, registret gyldigt", () => {
  const k = JSON.parse(readFileSync(join(ROD, KONFIG_STI), "utf8"));
  const r = validérKonfig(k);
  assert.equal(r.fejl, undefined);
  assert.deepEqual([...r.konfig.beskyttet].sort(), [".github/workflows/mastery-vagt.yml", ".github/workflows/mastery.yml", "tests/mastery-ci/", "tests/mastery/", "tools/mastery-fold/"]);
  assert.deepEqual(Object.keys(r.konfig.manifester).sort(), ["historisk", "pilot", "selvtest"]);
  for (const m of Object.values(r.konfig.manifester)) assert.ok(existsSync(join(ROD, m)), m);
  kontrollérRepoRegister(readFileSync(join(ROD, r.konfig.register), "utf8"), r.konfig);
  assert.equal(VAGT_VERSION, "manifest-vagt-0.3.0");
  assert.deepEqual({ ...EXIT }, { "UÆNDRET": 0, "GODKENDT": 0, "REGISTERÆNDRING": 0, "KRÆVER EJERGODKENDELSE": 1, "INGEN BETROET BASIS": 1 });
});

test("V19b reviewfund K-1: repoets registerkrav accepterer et register med poster (E1 og senere), også en forældet gammel post", () => {
  const konfig = validérKonfig(JSON.parse(readFileSync(join(ROD, KONFIG_STI), "utf8"))).konfig;
  const basis = JSON.parse(readFileSync(join(ROD, konfig.register), "utf8"));
  const e1 = { id: "G-E1", pr: 811, basis_fingeraftryk: "a".repeat(64), ændringer: { [VAGT_WORKFLOW]: { før: null, efter: "b".repeat(64) } }, dato: "2026-12-20", ejerbeslutning: "D-399 E1: vagtens workflow etableres" };
  const forældet = { id: "G-gl", pr: 790, basis_fingeraftryk: "c".repeat(64), ændringer: { "andet/ikke-beskyttet.mjs": { før: null, efter: "d".repeat(64) } }, dato: "2026-12-19", ejerbeslutning: "post for en sti, der ikke længere er beskyttet" };
  const efterE1 = JSON.stringify({ ...basis, godkendelser: [...basis.godkendelser, e1] });
  const reg = kontrollérRepoRegister(efterE1, konfig);
  assert.equal(reg.poster.length, basis.godkendelser.length + 1, "E1-posten er gyldig og tæller");
  // V-1 i samme krav: en forældet gammel post gør ikke repoets register ugyldigt for selvtesten.
  const medForældet = JSON.stringify({ ...basis, godkendelser: [forældet, ...basis.godkendelser, e1] });
  const reg2 = kontrollérRepoRegister(medForældet, konfig);
  assert.ok(reg2.fejl.length >= 1, "den forældede post rapporteres");
  // Negativ kontrol: kravene afviser stadig et register, der godkender sig selv, og et forkert skema.
  const selv = JSON.stringify({ ...basis, godkendelser: [{ ...e1, ændringer: { [konfig.register]: { før: null, efter: "b".repeat(64) } } }] });
  const regSelv = læsRegister(selv, konfig.beskyttet, konfig.register);
  assert.ok(regSelv.poster.every((g) => !Object.hasOwn(g.ændringer, konfig.register)), "læsRegister lader aldrig en selvgodkendelse blive gyldig");
  assert.ok(regSelv.fejl.length >= 1);
  assert.throws(() => kontrollérRepoRegister(JSON.stringify({ ...basis, skema: "godkendelser-1" }), konfig));
});

test("V20 ende-til-ende på repoets egne beskyttede filer: en kopi er UÆNDRET; én fjernet assertion i cases.mjs kræver godkendelse", () => {
  const k = validérKonfig(JSON.parse(readFileSync(join(ROD, KONFIG_STI), "utf8"))).konfig;
  const filer = execFileSync("git", ["-C", ROD, "ls-files", "-z", "--", ...k.beskyttet.map((b) => b.replace(/\/$/, ""))], { maxBuffer: 1 << 26 })
    .toString("utf8").split("\u0000").filter(Boolean);
  const indhold = Object.fromEntries(filer.filter((p) => existsSync(join(ROD, ...p.split("/")))).map((p) => [p, readFileSync(join(ROD, ...p.split("/")))]));
  for (const sti of [...VAGTFILER, KONFIG_STI, REG]) indhold[sti] = readFileSync(join(ROD, ...sti.split("/")));
  const repo = new Repo();
  try {
    const b0 = repo.commit(null, indhold);
    assert.equal(vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, repo.commit(b0, { "README-x.md": "x" })), prNummer: 850 }).status, "UÆNDRET");
    const før = indhold["tests/mastery/support/cases.mjs"].toString("utf8");
    const linje = før.split("\n").find((l) => /^\s+assert\.equal\(r\.confidence, "høj"\);$/.test(l));
    assert.ok(linje, "fixturet skal indeholde en assertion at fjerne");
    const r = vurdér({ repo: repo.dir, mergeCommit: repo.merge(b0, repo.commit(b0, { "tests/mastery/support/cases.mjs": før.replace(linje + "\n", "") })), prNummer: 850 });
    assert.equal(r.status, "KRÆVER EJERGODKENDELSE");
    assert.deepEqual(Object.keys(r.forslag.ændringer), ["tests/mastery/support/cases.mjs"]);
    assert.ok(r.forklaring.some((x) => x.kode === "færre_assertions"));
  } finally { repo.ryd(); }
});

test("V21 etableringen i miniature: E0 uden vagtworkflow, E2 rød indtil E1, E1 er REGISTERÆNDRING, E2 derefter GODKENDT", () => {
  const repo = new Repo();
  try {
    const e0 = repo.commit(null, STANDARD());
    const yml = "name: Mastery-vagt\n";
    const e2 = repo.commit(e0, { [VAGT_WORKFLOW]: yml, "tools/merge/expected-checks.json": "{}\n" });
    const før = vurdér({ repo: repo.dir, mergeCommit: repo.merge(e0, e2), prNummer: 811 });
    assert.equal(før.status, "KRÆVER EJERGODKENDELSE");
    assert.deepEqual(før.forslag.ændringer, { [VAGT_WORKFLOW]: { før: null, efter: sha(yml) } }, "kun workflowet; checklisten er ikke beskyttet");
    const e1 = repo.commit(e0, { [REG]: register([post(før.forslag)]) });
    assert.equal(vurdér({ repo: repo.dir, mergeCommit: repo.merge(e0, e1), prNummer: 812 }).status, "REGISTERÆNDRING");
    const e2opd = repo.merge(e2, e1);
    assert.equal(vurdér({ repo: repo.dir, mergeCommit: repo.merge(e1, e2opd), prNummer: 811 }).status, "GODKENDT");
  } finally { repo.ryd(); }
});
