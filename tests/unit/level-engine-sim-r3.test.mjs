// Round 3 of the simulator-local F1 design work (2026-12-02): the R3 policy kind (adaptive fold weight,
// directional weight, repetition control), the weighted fold, the multigap/tiny/multigapH banks, the freeze
// and tracking metrics and the round-3 suites. Production code is only imported, never changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldLevel, CELL_WIDTH } from "../../supabase/functions/get-next-question/level-flow.ts";
import * as Sim from "../../tools/question-mix-sim/level-engine-sim.mjs";

const R3 = Sim.R3_POLICIES;
const cfg = (policy, bank, extra = {}) => ({ pupils: 3, length: 400, bank, model: "M1", seedSet: "r3-test", profiles: ["A", "B", "E"], policy, ...extra });

test("weighted fold with weight 1 on every verdict is exactly production's foldLevel", () => {
  let r = 12345;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let s = 0; s < 20; s++) {
    let a = { level: 1 + Math.floor(rnd() * 10000), answered: 0 }, b = { ...a };
    for (let i = 0; i < 300; i++) {
      const correct = rnd() < 0.7;
      a = foldLevel(a, [correct]);
      b = Sim.foldWeighted(b, correct, 1);
      assert.deepEqual([b.level, b.answered, b.ev], [a.level, a.answered, a.answered]);
    }
  }
});

test("r3Weight: graded vs directional, the floor wMin, and the repeat factors", () => {
  const A = R3["R3-A adaptiv fold"], B = R3["R3-B retningsvægt"], C = R3["R3-C gentagelseskontrol"];
  assert.equal(Sim.r3Weight(A, 0.9, false, false), 1);           // within `far`: full weight
  assert.equal(Sim.r3Weight(A, 4, false, false), 0.25);          // graded: far/|d|
  assert.equal(Sim.r3Weight(A, 4, true, false), 0.25);
  assert.equal(Sim.r3Weight(A, -20, true, false), 0.1);          // floor
  assert.equal(Sim.r3Weight(B, 4, false, false), 0.25);          // expected (wrong on harder): reduced
  assert.equal(Sim.r3Weight(B, 4, true, false), 1);              // surprising (right on harder): full
  assert.equal(Sim.r3Weight(B, -4, true, false), 0.25);          // expected (right on easier): reduced
  assert.equal(Sim.r3Weight(B, -4, false, false), 1);            // surprising (wrong on easier): full
  assert.equal(Sim.r3Weight(C, 0, true, true), 0.25);            // a right repeat counts a quarter
  assert.equal(Sim.r3Weight(C, 0, false, true), 0.5);            // a wrong repeat counts half
});

test("R3 validation: every registered direction is valid; malformed or unknown fields are rejected", () => {
  for (const p of Object.values(R3)) Sim.validatePolicy(p);
  const ok = R3["R3-C gentagelseskontrol"];
  for (const bad of [{ ...ok, weight: "x" }, { ...ok, maxServes: 0 }, { ...ok, wMin: 0 }, { ...ok, repWeightRight: 2 }, { ...ok, extra: 1 }]) {
    assert.throws(() => Sim.validatePolicy(bad), /invalid policy|unknown policy field/, JSON.stringify(bad));
  }
  for (const b of ["multigap", "tiny", "multigapH"]) Sim.validateConfig(cfg(ok, b));
});

test("new banks: multigap and multigapH have their holes; tiny has one question per cell", () => {
  const holes = (bank, hs) => hs.every(([a, b]) => !Sim.resolveBank(bank).some((q) => q.difficulty_level >= a && q.difficulty_level <= b));
  assert.ok(holes("multigap", [[1500, 2300], [4600, 5400], [7500, 8300]]));
  assert.ok(holes("multigapH", [[800, 1500], [3000, 3800], [6200, 7000], [8800, 9500]]));
  const tiny = Sim.resolveBank("tiny");
  assert.equal(tiny.length, 35);
  assert.deepEqual([...new Set(tiny.map((q) => Math.floor((q.difficulty_level - 1) / CELL_WIDTH)))].length, 35);
});

test("R3-C: repeat gap and serve cap hold outside the emergency path; the emergency path appears only when the bank is too small", () => {
  const C = R3["R3-C gentagelseskontrol"];
  const small = Sim.runConfig(cfg(C, "small", { length: 1000 }));
  for (const p of Object.values(small.profiles)) {
    if (p.repeatGapMin !== null) assert.ok(p.repeatGapMin >= C.gap, `gap ${p.repeatGapMin}`);
    if (p.emergencyShare === 0) assert.ok(p.maxServesMax <= C.maxServes, `cap ${p.maxServesMax}`);
  }
  const tiny = Sim.runConfig(cfg(C, "tiny"));
  assert.ok(Object.values(tiny.profiles).every((p) => p.emergencyShare > 0), "35 questions × 3 serves < 400 answers");
  const ample = Sim.runConfig(cfg(C, "ample", { length: 200 }));
  assert.ok(Object.values(ample.profiles).every((p) => p.emergencyShare === 0 && p.repeats === 0));
});

test("R3 never stops while a question exists, and the existing policies ignore the R3 code paths", () => {
  for (const p of Object.values(R3)) {
    const r = Sim.runConfig(cfg(p, "gap", { length: 300 }));
    for (const s of Object.values(r.profiles)) assert.deepEqual([s.stoppedNoQuestions, s.outOfBounds, s.emergencyShare], [0, 0, 0]);
  }
  const r2 = Sim.runConfig(cfg(Sim.POLICIES["R2: D R1 g30 fold ≤ 2 + gentagelser foldes"], "small", { length: 300 }));
  for (const s of Object.values(r2.profiles)) assert.deepEqual([s.emergencyShare, s.meanFoldWeight === null || s.meanFoldWeight === 0], [0, true]);
});

test("hasFrozenRun: a long flat wrong-placed run is frozen; a moving or correctly placed one is not", () => {
  const n = 400, flat = new Int16Array(n).fill(5000), ramp = Int16Array.from({ length: n }, (_, t) => 1000 + t * 10);
  assert.equal(Sim.hasFrozenRun(flat, () => true), true);
  assert.equal(Sim.hasFrozenRun(flat, (t) => t % 150 !== 0), false); // the run is broken every 150 answers
  assert.equal(Sim.hasFrozenRun(ramp, () => true), false);
  assert.equal(Sim.hasFrozenRun(flat.slice(0, Sim.FREEZE_RUN - 1), () => true), false);
  assert.equal(Sim.hasFrozenRun(flat.slice(0, Sim.FREEZE_RUN), () => true), true);
});

test("metrics: profile C gets running deviation and lag; every profile gets frozen and emergency fields", () => {
  const r = Sim.runConfig({ ...cfg(R3["R3-B retningsvægt"], "uniform", { length: 300 }), profiles: ["C", "E"] });
  const c = r.profiles.C;
  for (const k of ["trackAbsMedian", "trackAbsP90", "trackBias", "lagAnswers", "frozen", "emergencyShare", "meanFoldWeight", "newShareMin"]) assert.ok(k in c, k);
  assert.ok(c.lagAnswers >= 0);
  assert.ok("frozen" in r.profiles.E && !("trackAbsMedian" in r.profiles.E));
});

test("suites: r3screen plans 42 parts on development seeds only; r3holdout refuses to run without a frozen candidate", () => {
  const plan = Sim.planSuite("r3screen", { pupils: 30, length: 1000 });
  assert.equal(plan.length, 42);
  assert.ok(plan.every((p) => ["S1", "S2"].includes(p.config.seedSet)));
  assert.ok(!plan.some((p) => p.config.bank === "multigapH"), "the holdout bank is never used in development");
  if (Sim.R3_FROZEN === null) assert.throws(() => Sim.planSuite("r3holdout", { pupils: 60, length: 1000 }), /frozen R3 candidate/);
  else {
    const h = Sim.planSuite("r3holdout", { pupils: 60, length: 1000 });
    assert.ok(h.every((p) => p.config.seedSet === "S3"));
  }
});

test("R3 evaluator: one failing profile fails the scenario; a good average cannot compensate", async () => {
  const { checkRun, evaluate } = await import("../../tools/question-mix-sim/level-engine-r3-report.mjs");
  const run = Sim.runConfig({ ...cfg(R3["R3-C gentagelseskontrol"], "ample", { length: 200 }), profiles: ["A", "B", "C", "D", "E", "F", "G", "H"] });
  const label = { ...run, label: "X · ample · M1 · S1" };
  const ids = checkRun(label).map((c) => c.id);
  assert.deepEqual(ids, ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11"]);
  const broken = structuredClone(label);
  broken.profiles.B.collapsedToFloor = 0.04; // one profile, otherwise identical
  const t1 = checkRun(broken).find((c) => c.id === "T1");
  assert.deepEqual([t1.ok, t1.bad], [false, ["B"]]);
  assert.equal(evaluate([broken]).verdict.X.pass, false);
});
