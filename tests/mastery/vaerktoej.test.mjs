// FASE 0.6, færdiggørelsesordren DEL 9: regressionstests for værktøjerne omkring simulationen (ikke for motoren).
// 9.1 mutationsværktøjerne kræver en grøn basiskørsel og tæller ikke ugyldige mutanter som fanget.
// 9.2 checkpoint-kontrol.mjs afviser beskadigede, dobbelte, ukendte og ufuldstændige poster.
//   node --test tests/mastery/vaerktoej.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { kontrollér } from "../../tools/mastery-fold/checkpoint-kontrol.mjs";
import { emptyAgg } from "../../tools/mastery-fold/sim-aggregat.mjs";

const root = resolve(".");
const H = "0123456789abcdef";
const post = (o = {}) => ({ planHash: H, cell: "rute|D7_kompetent|E_to_stærke_forsinkede|P1_evidensrute|S14", batch: 0, agg: { ...emptyAgg(), n: 100 }, ...o });
const fil = (...poster) => poster.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join("\n") + "\n";

test("V01 checkpoint: gyldige poster accepteres; sidste batch må være mindre", () => {
  const r = kontrollér(fil(post(), post({ batch: 6, agg: { ...emptyAgg(), n: 50 } })), { plan: "rute", N: 650 });
  assert.deepEqual(r.fejl, []);
  assert.equal(r.linjer, 2);
  assert.equal(r.planHash, H);
});

test("V02 checkpoint: afbrudt SIDSTE linje accepteres med advarsel; beskadiget linje midt i afvises", () => {
  const afbrudt = fil(post()) + JSON.stringify(post({ batch: 1 })).slice(0, 40);
  const a = kontrollér(afbrudt, { plan: "rute" });
  assert.equal(a.ok, true);
  assert.equal(a.advarsler.length, 1);
  const midt = fil(post(), "{\"planHash\":\"01", post({ batch: 1 }));
  const m = kontrollér(midt, { plan: "rute" });
  assert.equal(m.ok, false);
  assert.match(m.fejl.join(), /beskadiget post .* midt i/);
});

test("V03 checkpoint: dobbelt batch, ugyldigt batchnummer og forkert antal observationer afvises", () => {
  assert.match(kontrollér(fil(post(), post())).fejl.join(), /dobbelt batch/);
  for (const b of [-1, 6, 1.5, "1"]) assert.match(kontrollér(fil(post({ batch: b }))).fejl.join(), /ugyldigt batchnummer/, String(b));
  assert.match(kontrollér(fil(post({ agg: { ...emptyAgg(), n: 99 } }))).fejl.join(), /forkert antal observationer n=99/);
  assert.match(kontrollér(fil(post({ agg: { ...emptyAgg(), n: 100, ever: 101 } }))).fejl.join(), /ever=101/);
});

test("V04 checkpoint: ukendte celler og forkert plan afvises", () => {
  const celle = (c) => kontrollér(fil(post({ cell: c })), { plan: "rute" }).fejl.join();
  assert.match(celle("rute|D99_findes_ikke|E_to_stærke_forsinkede|P1_evidensrute|S14"), /ukendt elevtype/);
  assert.match(celle("rute|D7_kompetent|Z_findes_ikke|P1_evidensrute|S14"), /ukendt konfiguration/);
  assert.match(celle("rute|D7_kompetent|E_to_stærke_forsinkede|R9_findes_ikke|S14"), /ukendt rute/);
  assert.match(celle("rute|D7_kompetent|E_to_stærke_forsinkede|P1_evidensrute|S0"), /ugyldigt sessionsantal/);
  assert.match(celle("genbrug|D7_kompetent|E_to_stærke_forsinkede|P1_evidensrute|S14"), /tilhører sættet genbrug/);
  assert.match(celle("rute|D7_kompetent"), /ukendt celleformat/);
  // Sættene muligheder-10/-20/-40 hører til planen muligheder.
  assert.deepEqual(kontrollér(fil(post({ cell: "muligheder-40|D3_genkender|EW_vindue|P1_evidensrute|S40" })), { plan: "muligheder" }).fejl, []);
});

test("V05 checkpoint: manglende eller beskadigede målefelter og blandede planer afvises", () => {
  const uden = { ...emptyAgg(), n: 100 };
  delete uden.fnSessions;
  assert.match(kontrollér(fil(post({ agg: uden }))).fejl.join(), /målefelter mangler .*fnSessions/);
  assert.match(kontrollér(fil(post({ agg: { ...emptyAgg(), n: 100, checks: "7" } }))).fejl.join(), /checks/);
  assert.match(kontrollér(fil(post({ agg: { ...emptyAgg(), n: 100, wrongShare: [1] } }))).fejl.join(), /wrongShare er beskadiget/);
  assert.match(kontrollér(fil(post({ agg: { ...emptyAgg(), n: 100, firstHist: { 3: -1 } } }))).fejl.join(), /firstHist er beskadiget/);
  assert.match(kontrollér(fil(post({ agg: null }))).fejl.join(), /agg mangler/);
  assert.match(kontrollér(fil(post(), post({ batch: 1, planHash: "fedcba9876543210" }))).fejl.join(), /blander 2 planer/);
  assert.match(kontrollér(fil(post({ planHash: "x" }))).fejl.join(), /planHash mangler eller er ugyldig/);
});

// ------------------------------------------------------------------------------------- 9.1 mutationsværktøjer
/** Kopi af værktøjerne og testene i en midlertidig mappe; originalerne røres ikke. */
const kopi = () => {
  const d = mkdtempSync(join(tmpdir(), "mf-vaerktoej-"));
  cpSync(join(root, "tools/mastery-fold"), join(d, "tools/mastery-fold"), { recursive: true, filter: (p) => !/\.sim-out|sim-resultat|output/.test(p) });
  cpSync(join(root, "tests/mastery"), join(d, "tests/mastery"), { recursive: true });
  return d;
};
const ret = (d, f, a, b) => { const p = join(d, f); const s = readFileSync(p, "utf8"); assert.equal(s.split(a).length, 2, `søgetekst i ${f}`); writeFileSync(p, s.replace(a, b)); };

test("V06 motorens mutationsprøve: rød basiskørsel giver kode 2 og ingen 'fanget'", () => {
  const d = kopi();
  try {
    ret(d, "tools/mastery-fold/fold.mjs", "if (h > 0) return { rec, code: \"assisteret\" };", "");
    const r = spawnSync(process.execPath, ["tools/mastery-fold/mutation.mjs"], { cwd: d, encoding: "utf8" });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /basiskørslen fejler/);
    assert.doesNotMatch(r.stdout, /FANGET/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("V07 simulationens mutationsprøve: rød basis giver kode 2; en mutant, der ikke kan indlæses, er UGYLDIG, ikke fanget", () => {
  const d = kopi();
  try {
    const t = join(d, "tests/mastery/sim-model.test.mjs");
    writeFileSync(t, "import test from 'node:test'; import assert from 'node:assert'; test('rød', () => assert.fail('basis rød'));\n");
    const rød = spawnSync(process.execPath, ["tools/mastery-fold/sim-mutation.mjs"], { cwd: d, encoding: "utf8" });
    assert.equal(rød.status, 2, rød.stdout + rød.stderr);
    assert.match(rød.stderr, /basiskørslen .* fejler/);
    // Grøn basis, og den eneste mutant giver en syntaksfejl. Testen ville fejle mod en kopi, der ikke kan indlæses,
    // så uden kontrollen ville mutanten se "fanget" ud.
    writeFileSync(t, "import test from 'node:test'; import assert from 'node:assert'; import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';\n" +
      "test('indlæs', async () => { const m = await import(pathToFileURL(resolve(process.env.SIM_AGG_MODULE ?? 'tools/mastery-fold/sim-aggregat.mjs')).href); assert.ok(m.SUM_KEYS); });\n");
    ret(d, "tools/mastery-fold/sim-mutation.mjs", "// Basiskørslen skal være grøn;", "MUTANTS.splice(0, MUTANTS.length, [\"syntaksfejl\", \"sim-aggregat.mjs\", \"SIM_AGG_MODULE\", \"export const SUM_KEYS = [\", \"export const SUM_KEYS = [[\"]);\n// Basiskørslen skal være grøn;");
    const r = spawnSync(process.execPath, ["tools/mastery-fold/sim-mutation.mjs"], { cwd: d, encoding: "utf8" });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /UGYLDIG {3}syntaksfejl/);
    assert.match(r.stdout, /0 af 0 gyldige mutanter fanget/);
    assert.doesNotMatch(r.stdout, /^fanget/m);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
