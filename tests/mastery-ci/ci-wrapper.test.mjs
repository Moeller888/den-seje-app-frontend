// FASE 0.9 DEL 11: negative kontroller af den lokale CI-wrapper (tools/mastery-fold/ci-mastery.mjs).
// Hver kontrol bygger en lille, isoleret fixture-suite i en midlertidig mappe og viser, at wrapperen AFVISER.
// Ligger bevidst uden for tests/mastery, så den ikke selv er en del af den suite, wrapperen kontrollerer.
//   node --test tests/mastery-ci/ci-wrapper.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kørCi } from "../../tools/mastery-fold/ci-mastery.mjs";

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
const MANIFEST = {
  motor: { modul: "motor.mjs", engine_version: "fx-1" }, testmappe: "tests/mastery", filer: ["a.test.mjs", "b.test.mjs"],
  tests: [{ fil: "a.test.mjs", navn: "A1" }, { fil: "a.test.mjs", navn: "A2" }, { fil: "b.test.mjs", navn: "B1" }],
  todo: [{ fil: "b.test.mjs", navn: "S11b åben", grund: "afventer ejerbeslutning" }],
};
async function kør(fx = {}, { modul = "motor.mjs", manifest = MANIFEST, argv = [] } = {}) {
  const rod = fixture(fx);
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
