// FASE 0.9 DEL 11: negative kontroller af den lokale CI-wrapper (tools/mastery-fold/ci-mastery.mjs).
// Hver kontrol bygger en lille, isoleret fixture-suite i en midlertidig mappe og viser, at wrapperen AFVISER.
// Ligger bevidst uden for tests/mastery, så den ikke selv er en del af den suite, wrapperen kontrollerer.
//   node --test tests/mastery-ci/ci-wrapper.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { kørCi, sha256, kørselsidentitet, verificérResultat, udtjekketCommit } from "../../tools/mastery-fold/ci-mastery.mjs";

const MOTOR = `export const ENGINE_VERSION = "fx-1"; export function foldMastery() { return { state: "ikke_påvist" }; }\n`;
/** Testfil, der som den rigtige suite bliver TODO, hvis motoren ikke er indlæst. `krop` pr. test: "ok", "fejl", "todo", "skip". */
const testfil = (tests, { envNavn = "MASTERY_FOLD_MODULE", afbryd = false } = {}) => [
  `import test from "node:test";`,
  `const sti = process.env.${envNavn};`,
  `const m = sti ? await import(new URL("../../" + sti, import.meta.url)) : null;`,
  ...tests.map(([navn, krop], i) => {
    const opt = krop === "todo" ? `{ todo: "AFVENTER" }` : krop === "skip" ? `{ skip: true }` : `{ todo: m ? false : "motor mangler" }`;
    const linje = `test(${JSON.stringify(navn)}, ${opt}, () => { if (${JSON.stringify(krop)} === "fejl") throw new Error("fejl"); m.foldMastery(); });`;
    return afbryd && i === 1 ? `process.exit(0);\n${linje}` : linje;
  }),
].join("\n") + "\n";

function fixture({ filer = { "a.test.mjs": [["A1", "ok"], ["A2", "ok"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "todo"]] }, motor = MOTOR, opts = {} } = {}) {
  const rod = mkdtempSync(join(tmpdir(), "ci-mastery-"));
  mkdirSync(join(rod, "tests", "mastery"), { recursive: true });
  if (motor) writeFileSync(join(rod, "motor.mjs"), motor);
  for (const [n, t] of Object.entries(filer)) writeFileSync(join(rod, "tests", "mastery", n), testfil(t, opts[n]));
  return rod;
}
// CI-leverancen 0.2.0: manifestet binder motoren til dens faktiske kodehash (kontrolleres før indlæsning).
const MANIFEST = {
  motor: { modul: "motor.mjs", engine_version: "fx-1", kode_sha256: sha256(MOTOR) }, testmappe: "tests/mastery", filer: ["a.test.mjs", "b.test.mjs"],
  tests: [{ fil: "a.test.mjs", navn: "A1" }, { fil: "a.test.mjs", navn: "A2" }, { fil: "b.test.mjs", navn: "B1" }],
  todo: [{ fil: "b.test.mjs", navn: "S11b åben", grund: "afventer ejerbeslutning" }],
};
async function kør(fx = {}, { modul = "motor.mjs", manifest, argv = [] } = {}) {
  const rod = fixture(fx);
  // Uden eksplicit manifest bindes fixturets egen motorfil (så versions- og eksportkontrollerne nås); se N14 for afvigende hash.
  if (manifest === undefined) manifest = { ...MANIFEST, motor: { ...MANIFEST.motor, kode_sha256: sha256(typeof fx.motor === "string" ? fx.motor : MOTOR) } };
  try { return await kørCi({ rod, manifest, modul, argv }); } finally { rmSync(rod, { recursive: true, force: true }); }
}
const koder = (r) => [...new Set(r.fejl.map((f) => f.kode))].sort();

test("N00 positiv kontrol: korrekt suite med præcis den forventede TODO godkendes", async () => {
  const r = await kør();
  assert.deepEqual(r.fejl, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.tal, { forventede: 4, bestået: 3, todo: 1, skip: 0, fejlet: 0, fundet: 4 });
});

test("N01 manglende motor: MASTERY_FOLD_MODULE ikke sat afvises, før noget køres", async () => {
  const r = await kør({}, { modul: null }); // null = ikke sat (undefined ville udløse standardværdien)
  assert.deepEqual(koder(r), ["motor_mangler"]);
});

test("N02 forkert modulsti afvises (både afvigelse fra manifestet og ikke-eksisterende fil)", async () => {
  assert.deepEqual(koder(await kør({}, { modul: "andet/motor.mjs" })), ["modul_findes_ikke", "modulsti_afviger"]);
  assert.deepEqual(koder(await kør({ motor: null })), ["modul_findes_ikke"]);
});

test("N03 et andet modul end den forventede motor afvises (version og eksport)", async () => {
  assert.deepEqual(koder(await kør({ motor: `export const ENGINE_VERSION = "fx-2"; export function foldMastery() {}\n` })), ["motorversion_afviger"]);
  assert.deepEqual(koder(await kør({ motor: `export const ENGINE_VERSION = "fx-1";\n` })), ["modul_uden_motor"]);
  assert.deepEqual(koder(await kør({ motor: `throw new Error("kan ikke indlæses");\n` })), ["modul_kan_ikke_indlæses"]);
});

test("N04 den rigtige fælde: suiten indlæser ikke motoren (alt bliver TODO, exit 0) afvises", async () => {
  const r = await kør({ opts: { "a.test.mjs": { envNavn: "FORKERT_NAVN" }, "b.test.mjs": { envNavn: "FORKERT_NAVN" } } });
  assert.equal(r.ok, false);
  assert.deepEqual(koder(r), ["uventet_todo"]);
  assert.equal(r.tal.todo, 4);
});

test("N05 fejlende test afvises", async () => {
  assert.deepEqual(koder(await kør({ filer: { "a.test.mjs": [["A1", "ok"], ["A2", "fejl"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "todo"]] } })), ["test_fejlet"]);
});

test("N06 uventet TODO afvises; kun den navngivne afventende beslutning er tilladt", async () => {
  assert.deepEqual(koder(await kør({ filer: { "a.test.mjs": [["A1", "ok"], ["A2", "todo"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "todo"]] } })), ["uventet_todo"]);
});

test("N07 uventet skip afvises", async () => {
  assert.deepEqual(koder(await kør({ filer: { "a.test.mjs": [["A1", "ok"], ["A2", "skip"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "todo"]] } })), ["uventet_skip"]);
});

test("N08 ingen fundne tests afvises", async () => {
  const r = await kør({ filer: {} });
  assert.deepEqual(koder(r), ["ingen_tests", "manglende_testfil"]);
});

test("N09 ufuldstændig afvikling: en fil, der stopper midt i, giver forsvundne tests", async () => {
  const r = await kør({ opts: { "a.test.mjs": { afbryd: true } } });
  assert.equal(r.ok, false);
  assert.ok(koder(r).includes("test_forsvundet"), JSON.stringify(r.fejl));
});

test("N10 testen forsvinder stiltiende eller omdøbes: afvises", async () => {
  const r = await kør({ filer: { "a.test.mjs": [["A1", "ok"], ["A2 omdøbt", "ok"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "todo"]] } });
  assert.deepEqual(koder(r), ["test_forsvundet", "ukendt_test"]);
});

test("N11 ukendt testfil afvises (manifestet skal opdateres bevidst)", async () => {
  const r = await kør({ filer: { "a.test.mjs": [["A1", "ok"], ["A2", "ok"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "todo"]], "c.test.mjs": [["C1", "ok"]] } });
  assert.deepEqual(koder(r), ["ukendt_test", "ukendt_testfil"]);
});

test("N12 den forventede TODO er ikke længere TODO: afvises, indtil manifestet opdateres med beslutningen", async () => {
  const r = await kør({ filer: { "a.test.mjs": [["A1", "ok"], ["A2", "ok"]], "b.test.mjs": [["B1", "ok"], ["S11b åben", "ok"]] } });
  assert.deepEqual(koder(r), ["forventet_todo_mangler"]);
});

test("N13 forkert testkommando: ekstra argumenter (fx et filter) afvises", async () => {
  assert.deepEqual(koder(await kør({}, { argv: ["--test-name-pattern=A1"] })), ["ukendt_argument"]);
  assert.deepEqual(koder(await kør({}, { manifest: { motor: {} } })), ["ugyldigt_manifest"]);
});

// ------------------------------------------------------------------------------------------- CI-leverancen (0.2.0)
// Motoridentitet (DEL 3), afbrydelser og tidsgrænser (F11), exitkoder og resultatfiler (F15).
const kodeKør = (krop) => `import test from "node:test";\nimport { writeFileSync } from "node:fs";\n${krop}\n`;
const lever = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("N14 kodehash, der ikke matcher: afvises FØR modulet indlæses (en selvangivet version er ikke nok)", async () => {
  const rod = fixture({ motor: `import { writeFileSync } from "node:fs"; writeFileSync(new URL("./indlæst.txt", import.meta.url), "ja");\nexport const ENGINE_VERSION = "fx-1"; export function foldMastery() { return {}; }\n` });
  try {
    const r = await kørCi({ rod, manifest: MANIFEST, modul: "motor.mjs" }); // MANIFEST er bundet til den rigtige motors hash
    assert.deepEqual(koder(r), ["kodehash_afviger"]);
    assert.equal(r.status, "afvist");
    assert.equal(existsSync(join(rod, "indlæst.txt")), false, "en motor med forkert kodehash må ikke indlæses");
  } finally { rmSync(rod, { recursive: true, force: true }); }
});

test("N15 manifest uden kodehash eller med ugyldige grænser afvises (fail-closed)", async () => {
  assert.deepEqual(koder(await kør({}, { manifest: { ...MANIFEST, motor: { modul: "motor.mjs", engine_version: "fx-1" } } })), ["manifest_uden_kodehash"]);
  assert.deepEqual(koder(await kør({}, { manifest: { ...MANIFEST, motor: { ...MANIFEST.motor, kode_sha256: "abc" } } })), ["manifest_uden_kodehash"]);
  assert.deepEqual(koder(await kør({}, { manifest: { ...MANIFEST, grænser: { test_ms: 0 } } })), ["ugyldigt_manifest"]);
});

test("N16 forventningsmodul: manglende fil eller afvigende hash afvises før kørsel", async () => {
  assert.deepEqual(koder(await kør({}, { manifest: { ...MANIFEST, forventninger: { modul: "findes-ikke.mjs", sha256: "0".repeat(64) } } })), ["forventninger_mangler"]);
  assert.deepEqual(koder(await kør({}, { manifest: { ...MANIFEST, forventninger: { modul: "motor.mjs", sha256: "0".repeat(64) } } })), ["forventninger_afviger"]);
  const r = await kør({}, { manifest: { ...MANIFEST, forventninger: { modul: "motor.mjs", sha256: sha256(MOTOR) } } });
  assert.equal(r.ok, true, JSON.stringify(r.fejl));
  assert.equal(r.identitet.forventninger_sha256, sha256(MOTOR));
});

test("N17 tidsgrænse pr. test og pr. fil: en hængende test giver AFBRUDT, og filens underproces afsluttes", async () => {
  const rod = fixture();
  const pidfil = join(rod, "pid.txt");
  writeFileSync(join(rod, "tests", "mastery", "a.test.mjs"), kodeKør(`writeFileSync(${JSON.stringify(pidfil)}, String(process.pid));\ntest("A1", () => new Promise(() => { setInterval(() => {}, 1000); }));\ntest("A2", () => {});`));
  try {
    const r = await kørCi({ rod, manifest: { ...MANIFEST, grænser: { test_ms: 500, fil_ms: 2500, kørsel_ms: 60_000 } }, modul: "motor.mjs" });
    assert.equal(r.status, "afbrudt", JSON.stringify(r.fejl));
    assert.ok(koder(r).includes("test_timeout"), JSON.stringify(r.fejl));
    assert.ok(koder(r).includes("fil_timeout"), JSON.stringify(r.fejl));
    await new Promise((res) => setTimeout(res, 1000));
    assert.equal(lever(Number(readFileSync(pidfil, "utf8"))), false, "underprocessen lever efter tidsgrænsen");
  } finally { rmSync(rod, { recursive: true, force: true }); }
});

test("N18 en fil, der hænger før sine tests, og en samlet tidsgrænse: AFBRUDT; resterende filer køres ikke; ingen proces efterlades", async () => {
  const rod = fixture();
  const pidfil = join(rod, "pid.txt");
  writeFileSync(join(rod, "tests", "mastery", "a.test.mjs"), kodeKør(`writeFileSync(${JSON.stringify(pidfil)}, String(process.pid));\nsetInterval(() => {}, 1000);\nawait new Promise(() => {});\ntest("A1", () => {});`));
  try {
    const r = await kørCi({ rod, manifest: { ...MANIFEST, grænser: { test_ms: 60_000, fil_ms: 60_000, kørsel_ms: 2000 } }, modul: "motor.mjs" });
    assert.equal(r.status, "afbrudt");
    assert.ok(koder(r).includes("kørsel_timeout"), JSON.stringify(r.fejl));
    assert.ok(r.fejl.some((x) => x.kode === "kørsel_timeout" && /b\.test\.mjs blev ikke kørt/.test(x.detalje)), JSON.stringify(r.fejl));
    await new Promise((res) => setTimeout(res, 1000));
    assert.equal(lever(Number(readFileSync(pidfil, "utf8"))), false, "underprocessen lever efter den samlede tidsgrænse");
  } finally { rmSync(rod, { recursive: true, force: true }); }
});

test("N19 syntaksfejl og importfejl i en testfil afvises som filfejl (aldrig som bestået)", async () => {
  for (const krop of [`test("A1", () => { ;;; ) });`, `import { findesIkke } from "./findes-ikke.mjs";\ntest("A1", () => {});`]) {
    const rod = fixture();
    writeFileSync(join(rod, "tests", "mastery", "a.test.mjs"), kodeKør(krop));
    try {
      const r = await kørCi({ rod, manifest: MANIFEST, modul: "motor.mjs" });
      assert.equal(r.status, "afvist");
      assert.ok(koder(r).includes("fil_fejlede"), JSON.stringify(r.fejl));
      assert.ok(koder(r).includes("test_forsvundet"));
    } finally { rmSync(rod, { recursive: true, force: true }); }
  }
});

// Kommandolinjen og resultatfilerne afprøves mod den rigtige wrapper og repoets manifester, men kun med hurtige
// kørsler, der afvises før suiten afvikles (forkert modulsti). Ingen fuld gatekørsel i wrapperens egne tests.
const WRAPPER = fileURLToPath(new URL("../../tools/mastery-fold/ci-mastery.mjs", import.meta.url));
const ROD = fileURLToPath(new URL("../..", import.meta.url));
const cli = (args, env = {}) => {
  const e = { ...process.env, ...env };
  delete e.NODE_TEST_CONTEXT;
  if (env.MASTERY_FOLD_MODULE === undefined) delete e.MASTERY_FOLD_MODULE;
  return spawnSync(process.execPath, [WRAPPER, ...args], { cwd: ROD, encoding: "utf8", env: e, timeout: 60_000 });
};

test("N20 exitkoder: ugyldig anvendelse giver 2, afvisning giver 1; ingen ukendt gate eller fallback", () => {
  // Reviewfund F-11: --gate er obligatorisk (ingen standardgate). F-5: --commit skal være den udtjekkede commit.
  for (const args of [[], ["--ukendt"], ["--gate", "findes-ikke"], ["--gate"], ["--resultat", "x.json"], ["--run-id", "1"], ["--verificér", "x.json"], ["--test-name-pattern=A1"],
    ["--resultat", "x.json", "--run-id", "1", "--commit", "0".repeat(40)], ["--gate", "historisk", "--resultat", "x.json", "--run-id", "1", "--commit", "0".repeat(40)],
    ["--gate", "historisk", "--verificér", "x.json", "--run-id", "1", "--commit", "c1"]]) {
    const r = cli(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}`);
    assert.match(r.stdout, /UGYLDIG ANVENDELSE/);
  }
  assert.match(cli(["--gate", "historisk", "--resultat", "x.json", "--run-id", "1", "--commit", "0".repeat(40)]).stdout, /commit_afviger/);
  assert.match(cli([]).stdout, /--gate er obligatorisk/);
  const af = cli(["--gate", "pilot"], { MASTERY_FOLD_MODULE: "tools/mastery-fold/fold.mjs" });
  assert.equal(af.status, 1, af.stdout);
  assert.match(af.stdout, /\[pilot\]: AFVIST/);
  assert.match(af.stdout, /modulsti_afviger/);
});

test("N21 F15: en ny, afvist kørsel overskriver en tidligere godkendt resultatfil; hverken gammelt eller nyt run-id kan godkendes", () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-resultat-"));
  const sti = join(dir, "historisk.json");
  const HEAD = udtjekketCommit(ROD);
  assert.match(HEAD ?? "", /^[0-9a-f]{40}$/, "testen kræver et git-checkout (som i CI)");
  try {
    const id = kørselsidentitet(ROD, "historisk");
    writeFileSync(sti, JSON.stringify({ run_id: "A", commit: "c1", ...id, status: "godkendt", afsluttet: true }));
    assert.deepEqual(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "A", commit: "c1" }), { ok: true, fejl: [] }, "forudsætning: den gamle fil er gyldig for sin egen kørsel");
    const r = cli(["--gate", "historisk", "--resultat", sti, "--run-id", "B", "--commit", HEAD], { MASTERY_FOLD_MODULE: "forkert/motor.mjs" });
    assert.equal(r.status, 1, r.stdout);
    const ny = JSON.parse(readFileSync(sti, "utf8"));
    assert.equal(ny.run_id, "B");
    assert.equal(ny.status, "afvist");
    assert.equal(ny.afsluttet, true);
    assert.equal(ny.commit, HEAD);
    assert.equal(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "B", commit: HEAD }).ok, false);
    assert.equal(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "A", commit: "c1" }).ok, false);
    // En kørsel, der aldrig når at skrive (fx dræbt), efterlader den gamle fil, men den har et andet run-id.
    writeFileSync(sti, JSON.stringify({ run_id: "A", commit: "c1", ...id, status: "godkendt", afsluttet: true }));
    assert.deepEqual(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "C", commit: "c1" }).fejl, ["run_id_afviger"]);
    assert.ok(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "A", commit: "c2" }).fejl.includes("commit_afviger"));
    assert.ok(verificérResultat({ rod: ROD, sti, gate: "pilot", runId: "A", commit: "c1" }).fejl.includes("manifest_sha256_afviger"));
    writeFileSync(sti, JSON.stringify({ run_id: "A", commit: "c1", ...id, status: "startet", afsluttet: false }));
    assert.deepEqual(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "A", commit: "c1" }).fejl, ["status_startet", "ikke_afsluttet"]);
    writeFileSync(sti, JSON.stringify({ run_id: "A", commit: "c1", ...id, status: "afbrudt", afsluttet: true }));
    assert.deepEqual(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "A", commit: "c1" }).fejl, ["status_afbrudt"]);
    writeFileSync(sti, "{ ikke json");
    assert.deepEqual(verificérResultat({ rod: ROD, sti, gate: "historisk", runId: "A", commit: "c1" }).fejl, ["resultatfil_ugyldig"]);
    assert.deepEqual(verificérResultat({ rod: ROD, sti: join(dir, "mangler.json"), gate: "historisk", runId: "A", commit: "c1" }).fejl, ["resultatfil_mangler"]);
    const v = cli(["--verificér", sti, "--gate", "historisk", "--run-id", "A", "--commit", HEAD]);
    assert.equal(v.status, 1, v.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
