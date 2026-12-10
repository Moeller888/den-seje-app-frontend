// The simulator-local F1/F3 experiments (2026-12-02 round): policies A–D, the "real+N" bank top-up, the
// streak step rule, the added metrics and the resumable suite cache. Production code is only imported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldLevel, CELL_WIDTH } from "../../supabase/functions/get-next-question/level-flow.ts";
import * as Sim from "../../tools/question-mix-sim/level-engine-sim.mjs";

const base = { pupils: 4, length: 300, bank: "real", model: "M1", seedSet: "policy-test" };

test("policy and bank validation: every registered policy is valid, malformed ones are rejected", () => {
  for (const p of Object.values(Sim.POLICIES)) Sim.validatePolicy(p);
  for (const bad of [{ kind: "X" }, { kind: "A", near: 0, gap: 10 }, { kind: "A", near: 1 }, { kind: "C" }, { kind: "D", near: 1, gap: 10 },
    { kind: "A", near: 1, gap: 10, foldRepeats: "yes" }, "A"]) {
    assert.throws(() => Sim.validatePolicy(bad), /invalid policy/, JSON.stringify(bad));
  }
  assert.throws(() => Sim.validateConfig({ ...base, profiles: ["A"], bank: "real+x" }), /unknown bank/);
  assert.throws(() => Sim.validateConfig({ ...base, profiles: ["A"], memory: 2 }), /invalid memory/);
  Sim.validateConfig({ ...base, profiles: ["A"], bank: "real+30", policy: Sim.POLICIES["D R1 g10 fold ≤ 2"] });
});

test("resolveBank: real+N keeps every real row and tops each of the 35 cells up to N", () => {
  const real = Sim.resolveBank("real");
  const top = Sim.resolveBank("real+30");
  assert.equal(Sim.resolveBank("nope"), null);
  assert.equal(Sim.resolveBank("real+"), null);
  const ids = new Set(top.map((q) => q.id));
  assert.ok(real.every((q) => ids.has(q.id)), "no real row is dropped");
  assert.equal(ids.size, top.length, "ids are unique");
  for (let g = 3; g <= 9; g++) for (let b = 1; b <= 5; b++) {
    const level = Sim.levelFromGradeBand(g, b);
    assert.ok(top.filter((q) => q.difficulty_level === level).length >= 30, `cell ${g}/${b}`);
  }
});

test("streak rule: streak 0 is the production fold; streak 3 doubles the step from the third agreeing verdict", () => {
  const verdicts = [true, true, false, true, true, true, true, false, false, false, false];
  const s0 = { level: 3000, answered: 0 };
  assert.deepEqual(Sim.makeFold({ ...Sim.PROD_PARAMS, streak: 0 })(s0, verdicts), foldLevel(s0, verdicts));
  const step = (n) => Math.max(15, Math.round(150 / Math.sqrt(n + 1)));
  const r = Sim.makeFold({ ...Sim.PROD_PARAMS, streak: 3 })(s0, [true, true, true]);
  assert.deepEqual(r, { level: 3000 + step(0) + step(1) + 2 * step(2), answered: 3, run: 3 });
  assert.throws(() => Sim.validateParams({ ...Sim.PROD_PARAMS, streak: 11 }), /streak/);
});

test("no policy = the production engine, byte for byte", () => {
  const big = { ...base, pupils: 10, length: 500 };
  const a = Sim.runConfig({ ...big, profiles: ["B", "T"] });
  const b = Sim.runConfig({ ...big, profiles: ["B", "T"], policy: undefined });
  assert.deepEqual(a.profiles, b.profiles);
  assert.equal(a.profiles.T.foldSkipped, 0);
  assert.equal(a.profiles.T.collapsedToFloor, 1, "F1 on the real bank shape (the twin)");
});

test("policies A/B/D never repeat within the gap; C skips far folds and never repeats before exhaustion", () => {
  for (const [label, p] of Object.entries(Sim.POLICIES)) {
    if (!p) continue;
    const r = Sim.runConfig({ ...base, profiles: ["B", "T", "E"], policy: p });
    for (const [pk, s] of Object.entries(r.profiles)) {
      assert.equal(s.duplicates, 0, `${label} ${pk}`);
      assert.equal(s.outOfBounds, 0, `${label} ${pk}`);
      if (p.kind === "C") {
        assert.equal(s.repeats, 0, `${label} ${pk}: C does not change selection`);
      } else if (s.repeatGapMin !== null) {
        assert.ok(s.repeatGapMin >= p.gap, `${label} ${pk}: min gap ${s.repeatGapMin} < ${p.gap}`);
        assert.ok(s.maxServesMax <= Math.floor((base.length - 1) / p.gap) + 1, `${label} ${pk}: max serves ${s.maxServesMax}`);
      }
      assert.ok(s.maxServesMedian >= 1 && s.maxServesMedian <= s.maxServesMax);
      if (p.kind === "A" || p.kind === "B") assert.equal(s.foldSkipped, 0, `${label} ${pk}`);
    }
    if (p.kind === "C") assert.ok(r.profiles.T.foldSkipped > 0, `${label}: far folds are skipped`);
  }
});

test("added metrics are consistent", () => {
  const r = Sim.runConfig({ ...base, length: 500, profiles: ["B", "H", "E"], policy: Sim.POLICIES["D R1 g10 fold ≤ 2"] });
  for (const s of Object.values(r.profiles)) {
    assert.ok(Math.abs(s.newShare + s.repeats - 1) < 0.011);
    assert.ok(s.extremeHard <= s.tooHard + 1e-9);
  }
  assert.deepEqual(Object.keys(r.profiles.B.checkpoints), ["200", "500"]);
  assert.ok(r.profiles.H.lagDuringChange !== undefined, "late-progress profile has adaptation metrics");
  assert.ok(Number.isFinite(r.profiles.E.servedLevelMean) && r.profiles.E.servedLow >= 0);
  assert.ok(r.profiles.B.absErr50Median >= 0);
  assert.ok(CELL_WIDTH > 285 && CELL_WIDTH < 286);
});

test("the memory model is hypothetical and off by default: memory 0 equals no memory", () => {
  const p = Sim.POLICIES["R2: D R1 g30 fold ≤ 2 + gentagelser foldes"];
  const a = Sim.runConfig({ ...base, profiles: ["B"], policy: p });
  const b = Sim.runConfig({ ...base, profiles: ["B"], policy: p, memory: 0 });
  assert.deepEqual(a.profiles, b.profiles);
});

test("runSuite resumes from per-config part files instead of recomputing", () => {
  const dir = mkdtempSync(join(tmpdir(), "level-sim-"));
  const first = Sim.runSuite("smoke", { pupils: 3, length: 60 }, { cacheDir: dir });
  const part = readdirSync(dir).find((f) => f.startsWith("smoke.part-"));
  assert.ok(part);
  const cached = JSON.parse(readFileSync(join(dir, part), "utf8"));
  cached.marker = "from-cache";
  writeFileSync(join(dir, part), JSON.stringify(cached));
  const second = Sim.runSuite("smoke", { pupils: 3, length: 60 }, { cacheDir: dir });
  assert.equal(second.runs[0].marker, "from-cache");
  assert.deepEqual(second.runs[0].profiles, first.runs[0].profiles);
  const third = Sim.runSuite("smoke", { pupils: 4, length: 60 }, { cacheDir: dir });
  assert.equal(third.runs[0].marker, undefined, "a different config is not taken from the cache");
  // A part written by another simulator version, or for another seed set, is never reused.
  const p = join(dir, part);
  for (const tamper of [(c) => { c.simVersion = "0.9.0"; }, (c) => { c.config.seedSet = "S2"; }, (c) => { delete c.simVersion; }]) {
    const c = JSON.parse(readFileSync(p, "utf8")); c.marker = "stale"; tamper(c); writeFileSync(p, JSON.stringify(c));
    assert.equal(Sim.runSuite("smoke", { pupils: 4, length: 60 }, { cacheDir: dir }).runs[0].marker, undefined);
  }
  // --part runs exactly one configuration.
  const one = Sim.runSuite("smoke", { pupils: 4, length: 60 }, { cacheDir: dir, only: 0 });
  assert.deepEqual([one.runs.length, one.part, one.parts, one.runs[0].simVersion], [1, 0, 1, Sim.SIM_VERSION]);
  assert.throws(() => Sim.runSuite("smoke", { pupils: 4, length: 60 }, { only: 1 }), /out of range/);
});
