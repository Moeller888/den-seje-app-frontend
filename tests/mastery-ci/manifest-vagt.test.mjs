// CI-leverancen B10c og reviewfund F-1: manifestvagtens egne tests. V01–V05 prøver forklaringsfunktionerne; V06–V16
// prøver tillidsgrænsen med midlertidige basis- og PR-mapper (ingen git, ingen commits, intet netværk).
//   node --test tests/mastery-ci/manifest-vagt.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, sep } from "node:path";
import { createHash } from "node:crypto";
import {
  sammenlign, testfilSignaler, vurdér, validérKonfig, læsRegister, gyldigRelativSti, rapport, EXIT,
  KONFIG_STI, KONFIG_SKEMA, REGISTER_SKEMA, VAGT_VERSION,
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
// Reviewfund F-1: tillidsgrænsen. Testene bygger en basis og en PR som midlertidige mapper (ingen git, ingen netværk) og
// kører vagten som i CI: fra basisens egen kopi. Hver omgåelse, reviewet beskriver, prøves som negativ kontrol.

const VAGT = fileURLToPath(new URL("../../tools/mastery-fold/manifest-vagt.mjs", import.meta.url));
const ROD = fileURLToPath(new URL("../..", import.meta.url));
const KONFIG_OBJ = {
  skema: KONFIG_SKEMA, beskyttet: ["tests/mastery/", "tests/mastery-ci/", "tools/mastery-fold/"], ignorer: ["tools/mastery-fold/.sim-"],
  register: "tests/mastery-ci/godkendelser.json", manifester: { historisk: "tests/mastery/ci-manifest.json" },
};
const MANIFEST = JSON.stringify(base(), null, 1);
const CASE = `test("A1 x", () => {\n  assert.equal(f(1), 2);\n  assert.ok(g());\n});\n`;
const sha = (t) => createHash("sha256").update(t).digest("hex");
const register = (godkendelser = []) => JSON.stringify({ skema: REGISTER_SKEMA, godkendelser }, null, 1);

/** Et minimalt træ med vagten, konfigurationen, registret, et manifest og en testfil. `over` overskriver/fjerner filer. */
function træ(over = {}) {
  const rod = mkdtempSync(join(tmpdir(), "mvagt-"));
  const filer = {
    "tools/mastery-fold/manifest-vagt.mjs": readFileSync(VAGT, "utf8"),
    [KONFIG_STI]: JSON.stringify(KONFIG_OBJ, null, 1),
    "tests/mastery-ci/godkendelser.json": register(),
    "tests/mastery/ci-manifest.json": MANIFEST,
    "tests/mastery/a.test.mjs": CASE,
    "tests/mastery/support/cases.mjs": "export const x = 1;\n",
    ...over,
  };
  for (const [p, t] of Object.entries(filer)) {
    if (t === null) continue;
    mkdirSync(dirname(join(rod, p)), { recursive: true });
    writeFileSync(join(rod, p), t);
  }
  return rod;
}
const kør = (basis, pr, vagt = join(basis, "tools/mastery-fold/manifest-vagt.mjs")) =>
  spawnSync(process.execPath, [vagt, "--basis", basis, "--pr", pr], { encoding: "utf8", timeout: 60_000, env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
const udfald = (r) => (r.stdout.split("\n")[0] ?? "").replace(/^manifest-vagt-[0-9.]+: /, "");
const ryd = (...d) => { for (const x of d) rmSync(x, { recursive: true, force: true }); };

test("V06 første etablering kan ikke selvgodkendes: basis uden (gyldig) vagtkonfiguration giver INGEN BETROET BASIS, exit 1", () => {
  const basis = træ({ [KONFIG_STI]: null }), pr = træ();
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 1, r.stdout);
    assert.match(udfald(r), /^INGEN BETROET BASIS/);
  } finally { ryd(basis, pr); }
  // En konfiguration, der ikke beskytter sig selv eller vagten, er ikke betroet.
  for (const k of [{ ...KONFIG_OBJ, beskyttet: ["tests/mastery/"] }, { ...KONFIG_OBJ, skema: "x" }, { ...KONFIG_OBJ, ignorer: ["tests/mastery/"] }, { ...KONFIG_OBJ, register: "andet.json" }])
    assert.ok(validérKonfig(k).fejl, JSON.stringify(k));
  assert.equal(vurdér({ konfigTekst: "{ikke json", registerTekst: null, basis: new Map(), pr: new Map() }).status, "INGEN BETROET BASIS");
  assert.equal(EXIT["INGEN BETROET BASIS"], 1);
});

test("V07 uændret indhold: UÆNDRET, exit 0; lokale simulationsfiler under basisens ignorer-præfiks tæller ikke", () => {
  const basis = træ(), pr = træ({ "tools/mastery-fold/.sim-out-x/r.json": "{}" });
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(udfald(r), "UÆNDRET");
  } finally { ryd(basis, pr); }
});

test("V08 svækket assertion, ændret fixture, slettet og ny testfil: KRÆVER EJERGODKENDELSE, exit 1, med forklaring", () => {
  const svag = `test("A1 x", () => {\n  assert.ok(g());\n});\n`;
  const basis = træ(), pr = træ({ "tests/mastery/a.test.mjs": svag, "tests/mastery/support/cases.mjs": "export const x = 2;\n", "tests/mastery/ny.test.mjs": "x" });
  const pr2 = træ({ "tests/mastery/a.test.mjs": null });
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 1, r.stdout);
    assert.equal(udfald(r), "KRÆVER EJERGODKENDELSE");
    for (const x of ["ændret: tests/mastery/a.test.mjs", "ændret: tests/mastery/support/cases.mjs", "tilføjet: tests/mastery/ny.test.mjs", "færre_assertions", "fixture_eller_forventning_ændret"]) assert.ok(r.stdout.includes(x), x);
    assert.ok(!/^Godkendt/m.test(r.stdout), "intet må fremstå som godkendt");
    const r2 = kør(basis, pr2);
    assert.equal(r2.status, 1);
    assert.ok(r2.stdout.includes("slettet: tests/mastery/a.test.mjs"));
  } finally { ryd(basis, pr, pr2); }
});

test("V09 PR'en ændrer vagtens konfiguration (fjerner beskyttelsen) og en test: konfigurationen læses fra basis; begge kræver godkendelse", () => {
  const løs = JSON.stringify({ ...KONFIG_OBJ, beskyttet: ["tests/mastery-ci/", "tools/mastery-fold/"] });
  const basis = træ(), pr = træ({ [KONFIG_STI]: løs, "tests/mastery/a.test.mjs": "test('A1 x', () => {});\n" });
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes(`ændret: ${KONFIG_STI}`));
    assert.ok(r.stdout.includes("ændret: tests/mastery/a.test.mjs"));
  } finally { ryd(basis, pr); }
});

test("V10 PR'en godkender sig selv i registret (og fjerner en TODO i manifestet): registret læses fra basis; intet godkendes", () => {
  const ny = `test("A1 x", () => {});\n`;
  const m = base(); m.todo = [];
  const selv = register([{ id: "G-selv", dato: "2026-12-19", ejerbeslutning: "påstået ejerbeslutning i PR'en", filer: { "tests/mastery/a.test.mjs": sha(ny), "tests/mastery/ci-manifest.json": sha(JSON.stringify(m, null, 1)) } }]);
  const basis = træ(), pr = træ({ "tests/mastery/a.test.mjs": ny, "tests/mastery/ci-manifest.json": JSON.stringify(m, null, 1), "tests/mastery-ci/godkendelser.json": selv });
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 1, r.stdout);
    assert.ok(!/^Godkendt/m.test(r.stdout));
    for (const x of ["ændret: tests/mastery-ci/godkendelser.json", "ændret: tests/mastery/a.test.mjs", "todo_fjernet"]) assert.ok(r.stdout.includes(x), x);
  } finally { ryd(basis, pr); }
});

test("V11 PR'en ændrer vagten selv: basisens vagt kører og kræver godkendelse; PR-kopien af vagten nægter at køre (exit 2)", () => {
  const altidGrøn = "process.stdout.write('UÆNDRET\\n'); process.exitCode = 0;\n";
  const basis = træ(), pr = træ({ "tools/mastery-fold/manifest-vagt.mjs": altidGrøn, "tests/mastery/a.test.mjs": "x" });
  const ægte = træ();
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes("ændret: tools/mastery-fold/manifest-vagt.mjs"));
    // Den ægte vagt, startet fra en anden mappe end basis (fx PR'ens checkout), afviser at køre.
    const fraPr = kør(basis, ægte, join(ægte, "tools/mastery-fold/manifest-vagt.mjs"));
    assert.equal(fraPr.status, 2, fraPr.stdout);
    assert.match(fraPr.stdout, /UGYLDIG ANVENDELSE/);
  } finally { ryd(basis, pr, ægte); }
});

test("V12 godkendelsesprocessen: en gyldig godkendelse i basis med præcis filhashen giver GODKENDT; forkert hash og ugyldige poster tæller ikke", () => {
  const ny = `test("A1 x", () => {\n  assert.equal(f(1), 2);\n  assert.ok(g());\n  assert.ok(h());\n});\n`;
  const post = (h, x = {}) => ({ id: "G-1", dato: "2026-12-19", ejerbeslutning: "Ejer-GO til skærpet A1 (eksempel)", filer: { "tests/mastery/a.test.mjs": h }, ...x });
  // Under pull_request tjekkes merge-committen ud; PR-træet har derfor basisens register (godkendelsen er merget til basis).
  const sager = [
    [register([post(sha(ny))]), 0, "GODKENDT"],
    [register([post("f".repeat(64))]), 1, "KRÆVER EJERGODKENDELSE"],
    [register([post(sha(ny), { ejerbeslutning: "ok" })]), 1, "KRÆVER EJERGODKENDELSE"],
    [register([post(sha(ny), { dato: "i dag" })]), 1, "KRÆVER EJERGODKENDELSE"],
    [register([post(sha(ny), { filer: { "../uden/for.mjs": sha(ny) } })]), 1, "KRÆVER EJERGODKENDELSE"],
    [JSON.stringify({ skema: "andet", godkendelser: [post(sha(ny))] }), 1, "KRÆVER EJERGODKENDELSE"],
  ];
  try {
    for (const [reg, status, ud] of sager) {
      const basis = træ({ "tests/mastery-ci/godkendelser.json": reg }), pr = træ({ "tests/mastery-ci/godkendelser.json": reg, "tests/mastery/a.test.mjs": ny });
      try {
        const r = kør(basis, pr);
        assert.equal(r.status, status, r.stdout);
        assert.equal(udfald(r), ud);
      } finally { ryd(basis, pr); }
    }
    // Sletning godkendes med null; en dublet-id tæller kun første gang.
    const v = vurdér({ konfigTekst: JSON.stringify(KONFIG_OBJ), registerTekst: register([post(null, { filer: { "tests/mastery/a.test.mjs": null } }), post(sha(ny))]),
      basis: new Map([["tests/mastery/a.test.mjs", sha(CASE)]]), pr: new Map() });
    assert.equal(v.status, "GODKENDT");
    assert.deepEqual(v.registerfejl, ["godkendelse G-1 er ugyldig og tæller ikke"]);
    // Godkendelsesforslaget i rapporten indeholder præcis den nye filhash.
    const r = vurdér({ konfigTekst: JSON.stringify(KONFIG_OBJ), registerTekst: register(), basis: new Map([["tests/mastery/a.test.mjs", sha(CASE)]]), pr: new Map([["tests/mastery/a.test.mjs", sha(ny)]]) });
    assert.ok(rapport(r).some((l) => l.includes(`"tests/mastery/a.test.mjs":"${sha(ny)}"`)));
  } finally { /* mapperne ryddes i løkken */ }
});

test("V13 symbolske links kan aldrig godkendes; stier uden for træet er ugyldige", () => {
  const k = JSON.stringify(KONFIG_OBJ);
  const v = vurdér({ konfigTekst: k, registerTekst: register([{ id: "G", dato: "2026-12-19", ejerbeslutning: "forsøg på at godkende et link", filer: { "tests/mastery/a.test.mjs": "symbolsk_link" } }]),
    basis: new Map([["tests/mastery/a.test.mjs", sha(CASE)]]), pr: new Map([["tests/mastery/a.test.mjs", "symbolsk_link"]]) });
  assert.equal(v.status, "KRÆVER EJERGODKENDELSE");
  assert.ok(v.forklaring.some((x) => x.kode === "symbolsk_link"));
  const begge = vurdér({ konfigTekst: k, registerTekst: register(), basis: new Map([["x", "symbolsk_link"]]), pr: new Map([["x", "symbolsk_link"]]) });
  assert.equal(begge.status, "KRÆVER EJERGODKENDELSE", "et link er aldrig uændret indhold");
  for (const p of ["../x", "/abs", "C:/x", "a\\b", "a//b", "./a", "a/../b", ""]) assert.equal(gyldigRelativSti(p), false, p);
  assert.equal(gyldigRelativSti("tests/mastery/a.test.mjs"), true);
});

test("V14 ugyldig anvendelse: forkerte argumenter, manglende mappe og samme mappe som basis og PR giver exit 2", () => {
  const basis = træ();
  try {
    const v = join(basis, "tools/mastery-fold/manifest-vagt.mjs");
    const k = (...a) => spawnSync(process.execPath, [v, ...a], { encoding: "utf8", timeout: 60_000 });
    for (const a of [[], ["--basis", basis], ["--basis", basis, "--pr", join(basis, "findes-ikke")], ["--basis", basis, "--pr", basis], ["--reference", "abc"]])
      assert.equal(k(...a).status, 2, a.join(" "));
  } finally { ryd(basis); }
});

test("V15 repoets egen konfiguration er betroet-gyldig, beskytter hele mestringssuiten og workflowet, og leverancen godkender intet selv", () => {
  const k = JSON.parse(readFileSync(join(ROD, KONFIG_STI), "utf8"));
  const v = validérKonfig(k);
  assert.equal(v.fejl, undefined);
  assert.deepEqual([...v.konfig.beskyttet].sort(), [".github/workflows/mastery.yml", "tests/mastery-ci/", "tests/mastery/", "tools/mastery-fold/"]);
  for (const m of Object.values(v.konfig.manifester)) assert.ok(existsSync(join(ROD, m)), m);
  assert.deepEqual(Object.keys(v.konfig.manifester).sort(), ["historisk", "pilot", "selvtest"]);
  const reg = læsRegister(readFileSync(join(ROD, v.konfig.register), "utf8"), v.konfig.beskyttet);
  assert.deepEqual(reg, { poster: [], fejl: [] }, "leverancen må ikke indeholde godkendelser af sig selv");
  assert.equal(VAGT_VERSION, "manifest-vagt-0.2.0");
});

test("V16 ende-til-ende på repoets egne beskyttede filer: en kopi er UÆNDRET; én fjernet assertion i cases.mjs kræver godkendelse", () => {
  const k = validérKonfig(JSON.parse(readFileSync(join(ROD, KONFIG_STI), "utf8"))).konfig;
  const kopi = () => {
    const d = mkdtempSync(join(tmpdir(), "mvagt-repo-"));
    for (const b of k.beskyttet) {
      const fra = join(ROD, ...b.replace(/\/$/, "").split("/"));
      if (!existsSync(fra)) continue;
      cpSync(fra, join(d, ...b.replace(/\/$/, "").split("/")), { recursive: true, filter: (s) => !k.ignorer.some((p) => s.split(sep).join("/").includes(p)) });
    }
    return d;
  };
  const basis = kopi(), pr = kopi();
  try {
    const r = kør(basis, pr);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(udfald(r), "UÆNDRET");
    const sti = join(pr, "tests", "mastery", "support", "cases.mjs");
    const før = readFileSync(sti, "utf8");
    const linje = før.split("\n").find((l) => /^\s+assert\.equal\(r\.confidence, "høj"\);$/.test(l));
    assert.ok(linje, "fixturet skal indeholde en assertion at fjerne");
    writeFileSync(sti, før.replace(linje + "\n", ""));
    const r2 = kør(basis, pr);
    assert.equal(r2.status, 1, r2.stdout);
    assert.ok(r2.stdout.includes("ændret: tests/mastery/support/cases.mjs"));
    assert.ok(r2.stdout.includes("færre_assertions"));
  } finally { ryd(basis, pr); }
});
