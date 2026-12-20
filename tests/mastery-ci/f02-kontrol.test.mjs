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
import { FORVENTNINGER, kørMedForventning } from "../mastery/support/pilot-forventninger.mjs";
import { cases } from "../mastery/support/cases.mjs";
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
