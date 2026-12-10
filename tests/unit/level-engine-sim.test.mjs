// The level-engine v1 simulator (tools/question-mix-sim/level-engine-sim.mjs): TECHNICAL invariants only.
//
// What is pinned here: the simulator runs the production functions (not copies), its SQL emulations agree
// with the SQL, it is deterministic, it keeps the level inside 1–10,000, it rejects invalid input, it handles
// empty and exhausted banks, it reaches no network, and — negative controls — it detects deliberately broken
// engines. What is NOT pinned: pedagogical targets (how fast a pupil "should" converge, which success rate is
// "right"). Those are owner decisions and are reported, never enforced, by the simulator.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import * as Sim from "../../tools/question-mix-sim/level-engine-sim.mjs";
import { foldLevel, levelStep, orderByLevel, toLevelRelative, relativeBand }
  from "../../supabase/functions/get-next-question/level-flow.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SIM_FILE = join(ROOT, "tools/question-mix-sim/level-engine-sim.mjs");
const SIM_SRC = readFileSync(SIM_FILE, "utf8");
const small = (over = {}) => ({ pupils: 6, length: 120, bank: "ample", model: "M1", profiles: ["A", "B", "E", "K"], seedSet: "T1", ...over });

// ── The production functions are used, not copied ────────────────────────────
test("the baseline engine IS the production foldLevel / orderByLevel (import identity, no local copy)", () => {
  assert.equal(Sim.PRODUCTION_ENGINE.fold, foldLevel);
  assert.equal(Sim.PRODUCTION_ENGINE.order, orderByLevel);
  assert.equal(Sim.PRODUCTION.levelStep, levelStep);
  assert.equal(Sim.PRODUCTION.toLevelRelative, toLevelRelative);
  assert.equal(Sim.PRODUCTION.relativeBand, relativeBand);
  for (const name of ["levelStep", "foldLevel", "orderByLevel", "toLevelRelative", "relativeBand", "sortByWave", "getWaveScore"]) {
    assert.doesNotMatch(SIM_SRC, new RegExp(`function\\s+${name}\\b`), `${name} must be imported, not redefined`);
  }
  assert.match(SIM_SRC, /from "\.\.\/\.\.\/supabase\/functions\/get-next-question\/level-flow\.ts"/);
});

test("makeFold(PROD_PARAMS) is step-for-step identical to foldLevel, clamps included (experiments start from production)", () => {
  const fold = Sim.makeFold(Sim.PROD_PARAMS);
  const r = Sim.mulberry32(42);
  for (let k = 0; k < 300; k++) {
    const start = { level: 1 + Math.floor(r() * 10000), answered: Math.floor(r() * 400) };
    const verdicts = Array.from({ length: 1 + Math.floor(r() * 60) }, () => r() < (k % 3 === 0 ? 0.05 : k % 3 === 1 ? 0.95 : 0.7));
    assert.deepEqual(fold(start, verdicts), foldLevel(start, verdicts));
  }
  assert.deepEqual(fold({ level: 9990, answered: 0 }, [true]), { level: 10000, answered: 1 });
  assert.deepEqual(fold({ level: 20, answered: 0 }, [false]), { level: 1, answered: 1 });
});

test("a simulated pupil's level equals foldLevel over its folded verdicts (the simulator folds exactly like production)", () => {
  const sorted = Sim.sortedByLevel(Sim.BANKS.mixed());
  const model = { ...Sim.MODELS.M1, target75: Sim.target75Offset(Sim.MODELS.M1) };
  for (const [pk, grade] of [["A", 3], ["B", 9], ["F", null], ["E", 5]]) {
    const rec = Sim.runPupil({ bankSorted: sorted, profileKey: pk, idx: 1, seedSet: "T1", model, length: 200, grade, trace: true });
    const folded = rec.trace.filter((x) => !x.repeat && x.kind !== "long_text").map((x) => x.correct);
    assert.equal(rec.folded, folded.length);
    assert.equal(rec.finalLevel, foldLevel({ level: rec.seed, answered: 0 }, folded).level, pk);
  }
});

// ── SQL emulations agree with the SQL ────────────────────────────────────────
test("levelFromGradeBand / seedLevel equal the SQL seed (difficulty_level_from_grade_band, run in PGlite)", async () => {
  const migA = readFileSync(join(ROOT, "supabase/migrations/20261020120000_difficulty_scale_a.sql"), "utf8");
  const fn = migA.match(/CREATE FUNCTION public\.difficulty_level_from_grade_band[\s\S]*?\$\$;/);
  assert.ok(fn, "migration A must still define difficulty_level_from_grade_band");
  const db = new PGlite();
  try {
    await db.exec(fn[0].replace("SET search_path = public", ""));
    for (let g = 1; g <= 11; g++) for (let b = 0; b <= 6; b++) {
      const sql = (await db.query("SELECT public.difficulty_level_from_grade_band($1, $2) AS v", [g, b])).rows[0].v;
      assert.equal(Sim.levelFromGradeBand(g, b), sql, `grade ${g} band ${b}`);
    }
  } finally { await db.close(); }
  // advance_student_level's seed (migration B test values): grade 9 → band 3 → 9286; no grade → 143.
  assert.equal(Sim.seedLevel(9), 9286);
  assert.equal(Sim.seedLevel(8), Sim.levelFromGradeBand(8, 2));
  assert.equal(Sim.seedLevel(3), Sim.levelFromGradeBand(3, 1));
  assert.equal(Sim.seedLevel(null), 143);
  assert.equal(Sim.seedLevel(12), 143);
});

test("candidatesFor equals the full search: unserved, ORDER BY |level − pupil|, md5(student||question), id, LIMIT 50", () => {
  const sorted = Sim.sortedByLevel(Sim.BANKS.real()); // 35 discrete levels → many distance ties
  const r = Sim.mulberry32(7);
  for (let k = 0; k < 40; k++) {
    const pupil = `p-${k}`;
    const rank = (q) => createHash("md5").update(pupil + q.id).digest("hex");
    const served = new Uint8Array(sorted.length);
    const share = k % 4 === 0 ? 0.97 : r() * 0.6;
    for (let i = 0; i < sorted.length; i++) if (r() < share) served[i] = 1;
    const level = 1 + Math.floor(r() * 10000);
    const brute = sorted.filter((q) => served[q.pos] === 0)
      .map((q) => ({ q, d: Math.abs(q.difficulty_level - level), m: rank(q) }))
      .sort((a, b) => a.d - b.d || (a.m < b.m ? -1 : a.m > b.m ? 1 : 0) || (a.q.id < b.q.id ? -1 : 1))
      .slice(0, 50).map((x) => x.q.id);
    assert.deepEqual(Sim.candidatesFor(sorted, served, level, rank).map((q) => q.id), brute, `case ${k}`);
  }
});

// ── Determinism ───────────────────────────────────────────────────────────────
test("same seed and configuration → identical result; another seed set → a different one", () => {
  const a = JSON.stringify(Sim.runConfig(small()));
  assert.equal(JSON.stringify(Sim.runConfig(small())), a);
  assert.notEqual(JSON.stringify(Sim.runConfig(small({ seedSet: "T2" }))), a);
});

test("the CLI prints byte-identical output on two runs and rejects unknown or incomplete flags (exit 64)", () => {
  const run = (args) => spawnSync(process.execPath, [SIM_FILE, ...args], { encoding: "utf8", cwd: ROOT });
  const one = run(["--suite", "smoke", "--pupils", "2", "--length", "30"]);
  const two = run(["--suite", "smoke", "--pupils", "2", "--length", "30"]);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, two.stdout);
  assert.ok(JSON.parse(one.stdout).runs[0].totalAnswers > 0);
  for (const bad of [["--suite", "smoke", "--dryrun", "x"], ["--pupils"], ["--suite", "nope"], ["--pupils", "--suite"]]) {
    const r = run(bad);
    assert.equal(r.status, 64, `${bad.join(" ")} → ${r.status} ${r.stderr}`);
  }
});

// ── Invariants ────────────────────────────────────────────────────────────────
test("the level stays an integer in 1–10,000, nothing is served twice, across every bank and profile", () => {
  for (const bank of ["real", "uniform", "sparse", "mixed", "small"]) {
    const res = Sim.runConfig(small({ bank, profiles: [...Sim.MAIN_PROFILES, "K", "T"], pupils: 3, length: 160 }));
    for (const [pk, s] of Object.entries(res.profiles)) {
      assert.equal(s.outOfBounds, 0, `${bank}/${pk}`);
      assert.equal(s.duplicates, 0, `${bank}/${pk}`);
    }
  }
});

test("an exhausted bank falls back to repeats (incorrect first, never folded); an empty bank stops cleanly", () => {
  const sorted = Sim.sortedByLevel(Sim.BANKS.small());
  const model = { ...Sim.MODELS.M1, target75: Sim.target75Offset(Sim.MODELS.M1) };
  const rec = Sim.runPupil({ bankSorted: sorted, profileKey: "T", idx: 0, seedSet: "T1", model, length: 220, grade: 5, trace: true });
  assert.equal(rec.served, 220);
  assert.equal(rec.repeats, 80);
  assert.equal(rec.folded, 140);
  const first = rec.trace.findIndex((x) => x.repeat);
  assert.equal(first, 140);
  const wrongBefore = rec.trace.slice(0, 140).filter((x) => !x.correct).length;
  assert.ok(wrongBefore > 0);
  assert.equal(rec.trace[140].d, rec.trace.slice(0, 140).find((x) => !x.correct).d, "oldest incorrect answer is repeated first");

  const empty = Sim.runConfig(small({ bank: "empty" }));
  for (const s of Object.values(empty.profiles)) { assert.equal(s.answers, 0); assert.equal(s.stoppedNoQuestions, 6); }
  assert.equal(empty.totalAnswers, 0);
  // Unlevelled or unservable questions never become candidates.
  assert.deepEqual(Sim.sortedByLevel([{ id: "x", servable: true, difficulty_level: null }, { id: "y", servable: false, difficulty_level: 50 }]), []);
});

test("invalid configurations and engine parameters are rejected", () => {
  const bad = [{ pupils: 0 }, { pupils: 1.5 }, { length: 0 }, { bank: "nope" }, { model: "M9" }, { profiles: [] }, { profiles: ["Z"] }, { seedSet: "" },
    { params: { base: 150, min: 0, down: 3, power: 0.5 } }, { params: { base: 150, min: 15, down: -1, power: 0.5 } },
    { params: { base: 150, min: 15, down: 3, power: 5 } }, { params: { base: NaN, min: 15, down: 3, power: 0.5 } }];
  for (const over of bad) assert.throws(() => Sim.runConfig(small(over)), /level-sim:/, JSON.stringify(over));
  assert.throws(() => Sim.validateConfig(null), /level-sim:/);
  assert.throws(() => Sim.makeFold({ base: 150 }), /level-sim:/);
});

test("documented step-rule facts hold for the production fold (design §6: 10 right ≈ +750; 1 → 10,000 in ≈ 600)", () => {
  assert.equal(foldLevel({ level: 1, answered: 0 }, Array(10).fill(true)).level - 1, 753);
  let s = { level: 1, answered: 0 }; let n = 0;
  while (s.level < 10000) { s = foldLevel(s, [true]); n++; }
  assert.ok(n >= 540 && n <= 660, `all-correct climb took ${n}`);
  assert.equal(Sim.target75Offset({ a: 1, slip: 0 }, 0.25, 0.75) > 0, true);
});

// ── No network ────────────────────────────────────────────────────────────────
test("the simulator's whole import graph is local: only node:crypto/fs/url/path and repository modules, no fetch/Deno/client", () => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return; seen.add(file);
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, ""), /\bfetch\s*\(|\bDeno\.|createClient\s*\(|node:(https?|net|dgram|tls|dns)\b/, file);
    for (const m of src.matchAll(/^\s*import\s[^;]*?from\s+"([^"]+)"/gm)) {
      const spec = m[1];
      if (spec.startsWith(".")) visit(resolve(dirname(file), spec));
      else assert.ok(["node:crypto", "node:fs", "node:url", "node:perf_hooks"].includes(spec), `${file} imports ${spec}`);
    }
  };
  visit(SIM_FILE);
  assert.ok([...seen].some((f) => f.endsWith("level-flow.ts")));
});

// ── Negative controls: the simulator detects broken engines ──────────────────
test("NEGATIVE CONTROLS: a frozen, a guess-rewarding, a level-blind and an unclamped engine are each caught", () => {
  const cfg = { pupils: 12, length: 300, bank: "ample", model: "M1", seedSet: "NC" };
  const prod = Sim.runConfig({ ...cfg, profiles: ["K", "E", "T"] }).profiles;

  // 1. frozen: the level never moves → the control pupil never converges.
  const frozen = Sim.runConfig({ ...cfg, profiles: ["K"], engine: { name: "frozen", fold: (s) => ({ ...s, answered: s.answered + 1 }), order: orderByLevel } }).profiles;
  assert.ok(prod.K.neverConverged <= 0.1, `prod K never ${prod.K.neverConverged}`);
  assert.ok(frozen.K.neverConverged >= 0.5, `frozen K never ${frozen.K.neverConverged}`);

  // 2. no penalty for a wrong answer → a pure guesser climbs.
  const lenient = Sim.runConfig({ ...cfg, profiles: ["E"], params: { ...Sim.PROD_PARAMS, down: 0.01 } }).profiles;
  assert.equal(prod.E.above1000AtEnd, 0);
  assert.ok(lenient.E.above1000AtEnd >= 0.9, `lenient guesser ${lenient.E.above1000AtEnd}`);

  // 3. pupil-blind: the level is pinned at 9,000 whatever the pupil answers → the fit metric drops.
  const blind = Sim.runConfig({ ...cfg, profiles: ["T"], engine: { name: "blind", fold: (s) => ({ level: 9000, answered: s.answered + 1 }), order: orderByLevel } }).profiles;
  assert.ok(prod.T.outsideNear <= 0.01, `prod outsideNear ${prod.T.outsideNear}`);
  assert.ok(blind.T.fit < prod.T.fit - 0.3 && blind.T.tooHard > 0.5, `blind fit ${blind.T.fit} vs ${prod.T.fit}`);

  // 4. no clamp → the invariant check counts out-of-range levels.
  const unclamped = Sim.runConfig({ ...cfg, profiles: ["E"], engine: { name: "unclamped", fold: (s, v) => ({ level: s.level + (v[0] ? 150 : -450), answered: s.answered + 1 }), order: orderByLevel } }).profiles;
  assert.equal(prod.E.outOfBounds, 0);
  assert.ok(unclamped.E.outOfBounds > 0);
});
