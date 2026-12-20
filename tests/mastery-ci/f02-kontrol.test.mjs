// Reviewfund F-2: negative kontroller for F02-kontrollen i tests/mastery/support/pilot-forventninger.mjs.
// Mutanter af pilotmotoren skrives til en midlertidig mappe (motoren i repoet ændres aldrig). Hver mutant skal få ALLE
// 52 versionsspecifikke tests til at fejle med en assertion-fejl, og den uændrede motor skal få dem alle til at bestå.
//   node --test tests/mastery-ci/f02-kontrol.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { FORVENTNINGER, kørMedForventning } from "../mastery/support/pilot-forventninger.mjs";
import { cases, randomHistory } from "../mastery/support/cases.mjs";
import { attempt as forsøg, input, at, run, rng } from "../mastery/support/contract.mjs";
import { extraCases } from "../mastery/support/cases-fase04.mjs";
import { caseList as c05 } from "../mastery/support/cases-fase05.mjs";
import { caseList as c06 } from "../mastery/support/cases-fase06.mjs";

const MOTOR = fileURLToPath(new URL("../../tools/mastery-fold/fold-0.5.0.mjs", import.meta.url));
const KILDE = readFileSync(MOTOR, "utf8");
const ALLE = new Map([...cases, ...extraCases, ...c05, ...c06].map((c) => [c.id, c]));
const F02_LINJE = "    if (!critical.every((s) => list.some((r) => r.subgoal === s && r.strong))) return false;";
const DIAGNOSE = "  const udenStærk = critical.filter((s) => !relevantForF02.some((r) => r.subgoal === s && r.strong));";

// Hver mutant er én præcis erstatning i en kopi af motoren. Teksten skal forekomme præcis én gang.
const MUTANTER = [
  ["MUT-A F02 fjernet fra masteryMet", F02_LINJE, ""],
  ["MUT-B blokering bevaret, diagnosen fjernet", DIAGNOSE, "  const udenStærk = [];"],
  ["MUT-C F02 erstattet af 2 stærke opgaver uanset delkompetence", F02_LINJE,
    "    if (new Set(list.filter((r) => r.strong).map((r) => r.key)).size < 2) return false;"],
  ["MUT-D diagnosen ser kun dækning, ikke styrke", DIAGNOSE, "  const udenStærk = critical.filter((s) => !relevantForF02.some((r) => r.subgoal === s));"],
  ["MUT-E F02 kun for den første kritiske delkompetence", F02_LINJE,
    "    if (!critical.slice(0, 1).every((s) => list.some((r) => r.subgoal === s && r.strong))) return false;"],
];

const prøv = (fold) => {
  const ud = { bestået: [], assertion: [], andet: [] };
  for (const [id, fv] of Object.entries(FORVENTNINGER)) {
    const c = ALLE.get(id);
    assert.ok(c, `case ${id} findes ikke`);
    try { kørMedForventning(c, fold, fv); ud.bestået.push(id); } catch (e) { (e instanceof assert.AssertionError ? ud.assertion : ud.andet).push(`${id}: ${String(e?.message ?? e).split("\n")[0]}`); }
  }
  return ud;
};

test("F02-0 basis: den uændrede pilotmotor består alle 52 med F02-kontrollen", async () => {
  const { foldMastery } = await import(pathToFileURL(MOTOR).href);
  const r = prøv(foldMastery);
  assert.equal(Object.keys(FORVENTNINGER).length, 52);
  assert.deepEqual([...r.assertion, ...r.andet], []);
  assert.equal(r.bestået.length, 52);
});

for (const [navn, fra, til] of MUTANTER) {
  test(`F02-${navn.slice(4, 5)} ${navn}: alle 52 fejler med en assertion-fejl`, async () => {
    assert.equal(KILDE.split(fra).length, 2, `mutationsstedet findes ikke præcis én gang i motoren (${navn})`);
    const dir = mkdtempSync(join(tmpdir(), "f02-mutant-"));
    try {
      const sti = join(dir, "fold-mutant.mjs");
      writeFileSync(sti, KILDE.replace(fra, () => til));
      const { foldMastery } = await import(pathToFileURL(sti).href);
      const r = prøv(foldMastery);
      assert.deepEqual(r.bestået, [], `${navn}: overlevende`);
      assert.deepEqual(r.andet, [], `${navn}: fejl uden assertion (ugyldig mutant)`);
      assert.equal(r.assertion.length, 52);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// D-399 / F-2: kontrakten for feltet delmål_uden_stærk_evidens under REGELBASERET mestring. Under regelbaseret mestring
// sikrer F02, at den mestringsbærende mængde dækker hver kritisk delkompetence med en stærk observation; feltet skal
// derfor være []. Regelbaseret mestring aflæses i outputtet: tilstanden er mestret, og den seneste overgang til mestret
// fandt sted på tidspunktet T3 (senest_påvist_mestring), som kun sættes af regelbaseret mestring. Mestring uden regel
// (overgang uden forsøg) må gerne have en ikke-tom liste: den er korrekt beskrivende.
//
// Mutant M1 (relevantForF02 bruger aldrig den mestringsbærende mængde) er ÆKVIVALENT: den giver samme output som
// originalen på hele datasættet nedenfor, så der er intet kontraktbrud at opdage. Mutant M1b (relevantForF02 = [] under
// regelbaseret mestring) bryder kontrakten og skal fanges af invarianten.
const M1_STED = '  const relevantForF02 = state === "mestret" && masteryByRule ? counted';
const M1 = ["M1 relevant mængde uden den mestringsbærende", M1_STED, "  const relevantForF02 = false ? counted"];
const M1B = ["M1b relevant mængde tom under regelbaseret mestring", M1_STED, '  const relevantForF02 = state === "mestret" && masteryByRule ? []'];

const regelMestret = (r) => r?.state === "mestret" && r.attributes?.senest_påvist_mestring != null
  && (r.transitions ?? []).filter((t) => t.to === "mestret").at(-1)?.at === r.attributes.senest_påvist_mestring;
const Q = ["s1", "s2", "s3", "s4", "s5", "m1", "m2", "m3", "m4", "m5", "a1"], MODES = ["check", "check", "check", "review", "practice", "diagnostic"];

/** Kører alle fixtures, de 52 pilotforventninger, 1.000 seedede og 2.000 flerdagshistorikker gennem `fold` og kalder `se`. */
function datasæt(fold, se) {
  const spion = (inp, params, now) => { const r = fold(inp, params, now); se(r, inp, params, now); return r; };
  // Fixtures, der er skrevet til andre motorversioner, kan fejle her; kun kaldene og deres output bruges.
  for (const c of ALLE.values()) { try { c.fn(spion); } catch { /* versionsspecifik forventning; outputtet er observeret */ } }
  for (const [id, fv] of Object.entries(FORVENTNINGER)) { try { kørMedForventning(ALLE.get(id), spion, fv); } catch { /* som ovenfor */ } }
  for (let s = 1; s <= 1000; s++) { const { atts, now } = randomHistory(s); run(spion, input(atts), now); }
  for (let s = 1; s <= 2000; s++) {
    const r = rng(100000 + s), pick = (l) => l[Math.floor(r() * l.length)];
    const atts = []; let dag = 0;
    for (let i = 0, n = 3 + Math.floor(r() * 12); i < n; i++) {
      dag += r() < 0.5 ? 0 : 1 + Math.floor(r() * 12);
      atts.push(forsøg(pick(Q), dag, Number((r() * 20).toFixed(3)), r() < 0.8, { attempt_id: `y${i}`, mode: pick(MODES), hints_used: r() < 0.1 ? 1 : 0 }));
    }
    run(spion, input(atts, { exposures: [{ at: at(0, 0), source: "app", content_version: "v1" }] }), at(dag + 1, 0));
  }
}
function invariant(fold) {
  const ud = { kald: 0, regelMestret: 0, brud: [] };
  datasæt(fold, (r) => {
    ud.kald++;
    if (!regelMestret(r)) return;
    ud.regelMestret++;
    if (!isDeepStrictEqual(r.attributes.delmål_uden_stærk_evidens, [])) ud.brud.push(r.attributes.delmål_uden_stærk_evidens);
  });
  return ud;
}
async function mutant([navn, fra, til]) {
  assert.equal(KILDE.split(fra).length, 2, `mutationsstedet findes ikke præcis én gang i motoren (${navn})`);
  const dir = mkdtempSync(join(tmpdir(), "f02-m1-"));
  const sti = join(dir, "fold-mutant.mjs");
  writeFileSync(sti, KILDE.replace(fra, () => til));
  return { dir, foldMastery: (await import(pathToFileURL(sti).href)).foldMastery };
}

test("F02-M1 kontrakt: regelbaseret mestret ⇒ delmål_uden_stærk_evidens = [] i pilotmotoren; datasættet er ikke tomt", async () => {
  const { foldMastery } = await import(pathToFileURL(MOTOR).href);
  const r = invariant(foldMastery);
  assert.ok(r.kald > 10_000, `for få kald (${r.kald})`);
  assert.ok(r.regelMestret >= 500, `for få regelbaserede mestringer til at prøve kontrakten (${r.regelMestret})`);
  assert.deepEqual(r.brud, []);
});

test("F02-M1b negativ kontrol: en motor, der bryder kontrakten under regelbaseret mestring, fanges af invarianten", async () => {
  const { dir, foldMastery } = await mutant(M1B);
  try {
    const r = invariant(foldMastery);
    assert.ok(r.brud.length > 0, "M1b skal fanges");
    assert.equal(r.brud.length, r.regelMestret, "hver regelbaseret mestring med kritiske delkompetencer er et brud");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("F02-M1 ækvivalens: M1 giver præcis samme output som pilotmotoren på hele datasættet (ingen adfærd at opdage)", async () => {
  const { foldMastery: original } = await import(pathToFileURL(MOTOR).href);
  const { dir, foldMastery } = await mutant(M1);
  try {
    let kald = 0, forskelle = 0;
    datasæt(original, (r, inp, params, now) => { kald++; if (!isDeepStrictEqual(r, foldMastery(structuredClone(inp), params, now))) forskelle++; });
    assert.ok(kald > 10_000);
    assert.equal(forskelle, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
