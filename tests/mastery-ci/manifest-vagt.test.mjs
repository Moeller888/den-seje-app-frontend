// CI-leverancen B10c: manifestvagtens egne tests (rene funktioner; ingen git, ingen commits). Plus én læsende røgtest
// mod repoets egen historik (git show af den betroede F10-reference).
//   node --test tests/mastery-ci/manifest-vagt.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sammenlign, testfilSignaler, vurdér } from "../../tools/mastery-fold/manifest-vagt.mjs";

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

const KONFIG = { manifester: { historisk: { sti: "h.json", betroet_reference: "abc" }, pilot: { sti: "p.json", første_etablering: true } }, kontrolfiler: ["vagt.mjs"] };
const fra = (o) => (s) => (Object.hasOwn(o, s) ? o[s] : null);

test("V06 manglende baseline er aldrig et tomt godkendt manifest: blokerer uden betroet reference og uden første etablering", () => {
  const v = vurdér({ konfig: { manifester: { h: { sti: "h.json" } } }, læsRef: fra({}), læsNu: fra({ "h.json": JSON.stringify(base()) }) });
  assert.deepEqual(koder(v.blok), ["baseline_mangler"]);
  const v2 = vurdér({ konfig: KONFIG, læsRef: fra({}), læsNu: fra({ "h.json": JSON.stringify(base()), "p.json": JSON.stringify(base()) }), læsBetroet: fra({}) });
  assert.deepEqual(koder(v2.blok), ["betroet_reference_mangler"]);
});

test("V07 referencekilder: PR-basen før betroet reference; første etablering kun når den er angivet; et fjernet manifest blokerer", () => {
  const nu = base(); nu.tests.push({ fil: "a.test.mjs", navn: "A2 ny" });
  const læsNu = fra({ "h.json": JSON.stringify(nu), "p.json": JSON.stringify(base()), "vagt.mjs": "v2" });
  const viaBetroet = vurdér({ konfig: KONFIG, læsRef: fra({ "vagt.mjs": "v1" }), læsNu, læsBetroet: fra({ "h.json": JSON.stringify(base()) }) });
  assert.deepEqual(viaBetroet.blok, []);
  assert.match(viaBetroet.kilder.historisk, /^betroet reference abc/);
  assert.equal(viaBetroet.kilder.pilot, "første etablering");
  assert.deepEqual(koder(viaBetroet.review), ["første_etablering", "kontrolfil_ændret"]);
  assert.deepEqual(koder(viaBetroet.info), ["test_tilføjet"]);
  // Har PR-basen pilotmanifestet, gælder første etablering ikke længere: ændringer sammenlignes med basen.
  const p = base(); p.motor.kode_sha256 = H2;
  const viaBase = vurdér({ konfig: KONFIG, læsRef: fra({ "h.json": JSON.stringify(base()), "p.json": JSON.stringify(base()) }), læsNu: fra({ "h.json": JSON.stringify(base()), "p.json": JSON.stringify(p) }) });
  assert.deepEqual(koder(viaBase.blok), ["kodehash_ændret"]);
  assert.equal(viaBase.kilder.pilot, "reference (PR-base)");
  const fjernet = vurdér({ konfig: KONFIG, læsRef: fra({ "h.json": JSON.stringify(base()), "p.json": "{}" }), læsNu: fra({ "h.json": JSON.stringify(base()) }) });
  assert.deepEqual(koder(fjernet.blok), ["manifest_fjernet"]);
  assert.deepEqual(koder(vurdér({ konfig: null, læsRef: fra({}), læsNu: fra({}) }).blok), ["ugyldig_konfiguration"]);
});

test("V08 røgtest mod repoets historik: vagten kører, bruger den betroede F10-reference og afviser ukendte referencer", () => {
  const vagt = fileURLToPath(new URL("../../tools/mastery-fold/manifest-vagt.mjs", import.meta.url));
  const rod = fileURLToPath(new URL("../..", import.meta.url));
  const kør = (...a) => spawnSync(process.execPath, [vagt, ...a], { cwd: rod, encoding: "utf8", timeout: 60_000 });
  const r = kør("--reference", "d4fd20a10b90b2d6d47426c41eb77dac187345e4");
  assert.ok(r.status === 0 || r.status === 1, r.stdout + r.stderr);
  assert.match(r.stdout, /kilde \[historisk\]: reference \(PR-base\)/);
  assert.match(r.stdout, /kilde \[pilot\]: første etablering/);
  assert.equal(kør("--reference", "findes-ikke-ref").status, 2);
  assert.equal(kør().status, 2);
});
