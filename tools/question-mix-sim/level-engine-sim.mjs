// Deterministic simulator for the LEVEL ENGINE v1 (sværhedsskala 1–10.000). No database, no network.
//
// Usage:  node tools/question-mix-sim/level-engine-sim.mjs --suite smoke|baseline|models|banks|sensitivity|holdout|all
//              [--pupils 100] [--length 500] [--out <dir>]
//
// WHAT THIS IS — AND IS NOT. It shows how the level engine behaves for SYNTHETIC pupils under stated
// answer-model assumptions: where the level settles, how fast, how much it swings, how it follows a
// change of ability, what guessing does, and which questions are served. It is NOT evidence of a learning
// effect, and the synthetic ability is not a calibrated measure of real pupils (README-level-engine-sim.md).
//
// PRODUCTION CODE, IMPORTED — NEVER COPIED
//   get-next-question/level-flow.ts   levelStep, foldLevel (the TS twin of SQL advance_student_level,
//                                     pinned equal in tests/unit/difficulty-scale-b-migration-run.test.mjs),
//                                     toLevelRelative, orderByLevel, relativeBand, CELL_WIDTH, MIN/MAX_LEVEL,
//                                     LEVEL_CANDIDATE_LIMIT
//   get-next-question/server-band.ts  startBand (grade → start band; the same table as the SQL seed)
//   _shared/interaction-kinds.ts      classifyQuestion / isServableKind / INTERACTION_KINDS
// SQL EMULATED HERE (each named, small, and tested):
//   seedLevel        = coalesce(difficulty_level_from_grade_band(grade, band), 143)  (migrations A + B)
//   candidatesFor    = get_level_questions_for_student: unserved, levelled, servable, ORDER BY
//                      |level − pupil|, md5(student||question), id, LIMIT 50 (the window shortcut is proven
//                      equal to the full search in the migration test, so the full search is emulated)
//   repeatFor        = request_repeat_level_question_for_student: only when no servable unserved levelled
//                      question is left; auto-graded only; incorrect first, oldest answer first
//   fold filter      = only first (non-repeat), auto-graded, non-long verdicts move the level
// CLIENT EMULATED: app.js updateWavePhase (the wave phase sent with each request; reset per session).
// NOT MODELLED: QUESTION_MIX_ENGINE=v2 (production runs "shadow", so the level route uses orderByLevel),
//   course-scope filtering (D-383), the open-instance due step, teacher grading (long answers never fold),
//   lastMisconceptionType (null, as tools/question-mix-sim/sim.mjs), placement (D-356: no placement test).
//
// DETERMINISM: every random number comes from a seeded mulberry32 stream; pupil i of a profile draws its
// ability from one stream and ONE uniform per answer index from another (common random numbers), so two
// engine variants see the same pupils and the same luck. Same arguments → byte-identical output.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  levelStep, foldLevel, toLevelRelative, orderByLevel, relativeBand,
  CELL_WIDTH, MIN_LEVEL, MAX_LEVEL, LEVEL_CANDIDATE_LIMIT,
} from "../../supabase/functions/get-next-question/level-flow.ts";
import { startBand } from "../../supabase/functions/get-next-question/server-band.ts";
import { classifyQuestion, isServableKind, INTERACTION_KINDS } from "../../supabase/functions/_shared/interaction-kinds.ts";

export const SIM_VERSION = "1.2.0"; // 1.2.0 (2026-12-02): round 3 — R3 policies, weighted fold, multigap/tiny/multigapH, frozen/tracking/emergency metrics
// earlier: "1.1.0"; // 1.1.0 (2026-12-02): F1/F3 round — policies, real+N, streak, added metrics
export const PRODUCTION = Object.freeze({ levelStep, foldLevel, toLevelRelative, orderByLevel, relativeBand });
export { CELL_WIDTH, MIN_LEVEL, MAX_LEVEL };

// ── Random numbers ───────────────────────────────────────────────────────────────────────────────
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seedOf(...parts) {
  return parseInt(createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 8), 16);
}
const md5 = (s) => createHash("md5").update(s).digest("hex");

// ── SQL emulation: the seed ────────────────────────────────────────────────────────────────────────
// difficulty_level_from_grade_band (migration 20261020120000): NULL outside grade 3–9 / band 1–5.
export function levelFromGradeBand(grade, band) {
  if (!Number.isInteger(grade) || !Number.isInteger(band) || grade < 3 || grade > 9 || band < 1 || band > 5) return null;
  return Math.round(((grade - 3) * 5 + (band - 1) + 0.5) * 10000 / 35);
}
// advance_student_level's seed for a pupil without placement (D-356: no placement test).
export function seedLevel(grade) {
  const g = Number.isInteger(grade) && grade >= 3 && grade <= 9 ? grade : null;
  const { seed: band } = startBand(g, null);
  return levelFromGradeBand(g, band) ?? 143;
}

// ── Banks (synthetic; history domains) ─────────────────────────────────────────────────────────────
const SHAPE = JSON.parse(readFileSync(new URL("./bank-shape-2026-10-19.json", import.meta.url), "utf8"));
const META = SHAPE.profiles.map((p) => {
  const [dt, cr, it, cs, mis] = p.split("/").map((x) => (x === "-" ? null : x));
  return { difficulty_type: dt, challenge_role: cr, insight_type: it, cognitive_skill: cs, misconception_type: mis };
});
const HISTORY = SHAPE.domains.filter((d) => d !== "english");
const uuidFor = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Guess floor per kind: the chance a pure random answer is right. SYNTHETIC ASSUMPTIONS (the production
// table INTERACTION_KINDS.guessFloor is null for most kinds): "mc" is padded to 4 options in the browser
// (js/answer-options.js), typed answers ≈ 0, true/false 0.5, matching/ordering of 4 items ≈ 1/24.
export const GUESS_FLOOR = Object.freeze({
  choice: 0.25, short_text: 0.01, number: 0.01, force_text: 0.01, long_text: 0,
  true_false: 0.5, match_pairs: 1 / 23, order_items: 1 / 24, categorize: 1 / 16,
});

export function makeRow(i, { level, format = "mc", type = "short", domain, meta }) {
  const q = { id: uuidFor(i), difficulty_level: level, learning_objective: domain ?? HISTORY[i % HISTORY.length],
    answer_format: format, answer_type: type, content: {}, metadata: meta ?? META[(i * 37) % META.length] };
  q.kind = classifyQuestion(q);
  q.servable = q.kind !== null && isServableKind(q.kind);
  q.autoGraded = q.servable && !INTERACTION_KINDS[q.kind].teacherGraded;
  q.guess = GUESS_FLOOR[q.kind] ?? 0;
  return q;
}

export const BANKS = Object.freeze({
  // The real bank SHAPE (2026-10-19, history rows): levels from the migration-A backfill, so 35 discrete
  // levels with very uneven counts. No question text, no keys, no pupil data.
  real: () => SHAPE.rows.split(" ").map((code, i) => {
    const [g, b, d, f, t, m] = code.split(".");
    return { g: +g, b: +b, row: [i, { level: levelFromGradeBand(+g, +b), format: f, type: t, domain: SHAPE.domains[+d], meta: META[+m] }] };
  }).filter((x) => x.row[1].domain !== "english").map((x) => makeRow(...x.row)),
  // 2,100 MC questions spread evenly over 1–10,000.
  uniform: () => Array.from({ length: 2100 }, (_, i) => makeRow(i, { level: Math.max(1, Math.round((i + 0.5) * 10000 / 2100)) })),
  // uniform, but only every 10th question between 5,000 and 8,000 (a thin band of the scale).
  sparse: () => BANKS.uniform().filter((q) => q.difficulty_level < 5000 || q.difficulty_level > 8000 || Number(q.id.slice(-4)) % 10 === 0),
  // uniform with a format mix: 70 % MC, the rest typed / number / order / categorize / true-false
  // (not servable today) / long (teacher-graded, never folded).
  mixed: () => Array.from({ length: 2100 }, (_, i) => {
    const spec = [["mc", "short"], ["mc", "short"], ["mc", "short"], ["mc", "short"], ["mc", "short"], ["mc", "short"], ["mc", "short"],
      ["text", "short"], ["number", "short"], ["order", "short"], ["categorize", "short"], ["true_false", "short"], ["text", "long"]][i % 13];
    return makeRow(i, { level: Math.max(1, Math.round((i + 0.5) * 10000 / 2100)), format: spec[0], type: spec[1] });
  }),
  // little variation: 4 questions per cell (140), so a 500-answer pupil exhausts it and gets repeats.
  small: () => Array.from({ length: 140 }, (_, i) => makeRow(i, { level: levelFromGradeBand(3 + Math.floor((i % 35) / 5), 1 + (i % 5)) })),
  // effectively inexhaustible: 1,000 MC questions per cell (35,000). Separates the engine's own
  // dynamics from bank exhaustion.
  ample: () => Array.from({ length: 35000 }, (_, i) => makeRow(i, { level: Math.max(1, Math.round((i + 0.5) * 10000 / 35000)) })),
  // uniform without any question between 4,000 and 6,000 (a missing interval of the scale).
  gap: () => BANKS.uniform().filter((q) => q.difficulty_level < 4000 || q.difficulty_level > 6000),
  empty: () => [],
  // ROUND 3 (2026-12-02). multigap: uniform with three separate holes (screening). tiny: ONE question per
  // cell (35) — the repeat gap cannot be met, so the emergency path is exercised. multigapH: four OTHER
  // holes, used only in the S3 holdout (never seen in development).
  multigap: () => BANKS.uniform().filter((q) => !HOLES_SCREEN.some(([a, b]) => q.difficulty_level >= a && q.difficulty_level <= b)),
  tiny: () => Array.from({ length: 35 }, (_, i) => makeRow(i, { level: Math.round((i + 0.5) * 10000 / 35) })),
  multigapH: () => BANKS.uniform().filter((q) => !HOLES_HOLDOUT.some(([a, b]) => q.difficulty_level >= a && q.difficulty_level <= b)),
});
const HOLES_SCREEN = [[1500, 2300], [4600, 5400], [7500, 8300]];
const HOLES_HOLDOUT = [[800, 1500], [3000, 3800], [6200, 7000], [8800, 9500]];
// "real+N": the real bank shape with every one of the 35 cells topped up to at least N questions
// (synthetic MC at the cell's backfill level) — "would more content alone prevent F1?".
export function resolveBank(name) {
  if (typeof name !== "string") return null;
  if (Object.hasOwn(BANKS, name)) return BANKS[name]();
  const m = /^real\+(\d{1,4})$/.exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  const bank = BANKS.real();
  let i = 100000;
  for (let g = 3; g <= 9; g++) for (let b = 1; b <= 5; b++) {
    const level = levelFromGradeBand(g, b);
    for (let k = bank.filter((q) => q.difficulty_level === level).length; k < n; k++) bank.push(makeRow(i++, { level }));
  }
  return bank;
}

// ── Answer models ─────────────────────────────────────────────────────────────────────────────────
// P(correct) = g + (1 − g) · (1 − slip) · σ(a · (θ − d) / CELL_WIDTH)
//   θ = the pupil's synthetic ability (the level where knowledge is 50 %), d = question level,
//   a = logits per cell of the scale, slip = careless errors, g = the kind's guess floor.
export const MODELS = Object.freeze({
  M1: { a: 1.3, slip: 0.05, note: "basis: hældning som sim.mjs (1,3 pr. celle), 5 % sjuskefejl" },
  M2: { a: 0.6, slip: 0.05, note: "flad: svag sammenhæng mellem evne og opgaveniveau" },
  M3: { a: 2.5, slip: 0.02, note: "stejl: næsten deterministisk" },
  M4: { a: 1.3, slip: 0.15, note: "mange sjuskefejl" },
});
export function pCorrect(model, theta, d, guess, extraSlip = 0) {
  if (theta === null) return guess; // pure guesser: no knowledge at all
  const know = 1 / (1 + Math.exp(-model.a * (theta - d) / CELL_WIDTH));
  const slip = Math.min(1, model.slip + extraSlip);
  return guess + (1 - guess) * (1 - slip) * know;
}
// The level where P(correct) on a 4-option MC question is 0.75 — the engine's DESIGN target (design §6,
// owner decision B3: up:down = 1:3). Solved per model: θ − d = −ln((1−s)(1−g)/(0.75−g) − 1)·W/a.
export function target75Offset(model, guess = 0.25, p = 0.75) {
  const k = (p - guess) / ((1 - guess) * (1 - model.slip));
  if (!(k > 0 && k < 1)) return null; // unreachable target (too many slips)
  return Math.log(k / (1 - k)) * CELL_WIDTH / model.a; // d = θ − offset
}

// ── Profiles ──────────────────────────────────────────────────────────────────────────────────────
// ability(t) in levels, t = answer index. Every parameter is a synthetic assumption.
const lerp = (a, b, x) => a + (b - a) * Math.min(1, Math.max(0, x));
export const PROFILES = Object.freeze({
  A: { name: "fagligt stærk", draw: (r) => ({ base: 7000 + r() * 2500 }), ability: (p) => p.base },
  B: { name: "fagligt udfordret", draw: (r) => ({ base: 300 + r() * 2200 }), ability: (p) => p.base },
  C: { name: "gradvis fremgang", draw: (r) => ({ base: 2000 + r() * 2000 }), ability: (p, t, L) => p.base + 3000 * Math.min(1, t / L) },
  D: { name: "faglig tilbagegang", draw: (r) => ({ base: 5000 + r() * 2000 }), ability: (p, t, L) => p.base - 2500 * lerp(0, 1, (t - 0.2 * L) / (0.4 * L)) },
  E: { name: "tilfældig gætter", draw: () => ({}), ability: () => null },
  F: { name: "ustabil", draw: (r) => ({ base: 3000 + r() * 4000 }), ability: (p) => p.base, unstable: true },
  G: { name: "tilbagevendende (−1.500 efter pause)", draw: (r) => ({ base: 3000 + r() * 4000 }),
    ability: (p, t, L) => (t < 0.3 * L ? p.base : p.base - 1500), pauseAt: 0.3 },
  H: { name: "sen fremgang (+2.000 efter 60 % af svarene)", draw: (r) => ({ base: 3000 + r() * 2000 }),
    ability: (p, t, L) => p.base + 2000 * lerp(0, 1, (t - 0.6 * L) / (0.2 * L)) },
  K: { name: "kontrol: fast evne, ingen støj", draw: (r) => ({ base: 2000 + r() * 6000 }), ability: (p) => p.base, control: true },
  T: { name: "tvillinger: alle evne 5.000", draw: () => ({ base: 5000 }), ability: (p) => p.base },
});
export const MAIN_PROFILES = ["A", "B", "C", "D", "E", "F", "G"];
export const ALL_PROFILES = [...MAIN_PROFILES, "H"]; // the 2026-12-02 F1/F3 suites
const GRADES = [3, 5, 7, 9, null]; // start levels: the grade seeds + "no grade" (143)
export const SESSION = 25;                // answers per session: the client's wave phase resets with each page load

// ── Engines: production (imported) and simulator-local alternatives (injection only) ───────────────
// makeFold reproduces the production rule ONLY for experiments; tests prove makeFold(PROD_PARAMS) ≡ foldLevel.
export const PROD_PARAMS = Object.freeze({ base: 150, min: 15, down: 3, power: 0.5 });
export function makeFold(params) {
  validateParams(params);
  const { base, min, down, power } = params;
  const streak = params.streak ?? 0; // > 0: double the step once the last `streak` folded verdicts agree
  return (state, verdicts) => {
    let { level, answered } = state;
    let run = state.run ?? 0;
    for (const correct of verdicts) {
      run = correct ? (run > 0 ? run + 1 : 1) : (run < 0 ? run - 1 : -1);
      let step = Math.max(min, Math.round(base / Math.pow(answered + 1, power)));
      if (streak > 0 && Math.abs(run) >= streak) step *= 2;
      level = correct ? Math.min(MAX_LEVEL, level + step) : Math.max(MIN_LEVEL, level - down * step);
      answered++;
    }
    return streak > 0 ? { level, answered, run } : { level, answered };
  };
}
export function validateParams(p) {
  if (!p || typeof p !== "object") throw new Error("level-sim: params must be an object");
  for (const k of ["base", "min", "down", "power"]) {
    if (typeof p[k] !== "number" || !Number.isFinite(p[k]) || p[k] <= 0) throw new Error(`level-sim: invalid param ${k}`);
  }
  if (p.power > 2) throw new Error("level-sim: invalid param power");
  if (p.streak !== undefined && !(Number.isInteger(p.streak) && p.streak >= 0 && p.streak <= 10)) throw new Error("level-sim: invalid param streak");
}

// ── F1 alternatives (simulator-local selection/fold policies; production is untouched) ─────────────
//   A  near repeat:   a NEW candidate farther than `near` cells is replaced by an already answered question
//                     within `near` cells, last seen ≥ `gap` answers ago (nearest level, then oldest)
//   B  max distance:  as A, but the repeat may be at any distance (nearest first) — a far NEW question is
//                     served only when no repeat is eligible (never a permanent block)
//   C  protect:       selection unchanged; a verdict on a question farther than `foldFar` cells is not folded
//   D  combined:      A + C
// Repeats never fold (as production) — except with foldRepeats (ROUND 2, added after round 1 showed that
// non-folding repeats freeze the level): a near repeat's verdict then moves the level like a new answer.
// Repetition is still NOT modelled as learning; model.memory (hypothetical) raises P(correct) on a repeat
// of a question the pupil answered correctly before: P' = P + memory·(1 − P).
//
// ROUND 3 (kind "R3", 2026-12-02; parameters fixed before the screening, see reports/…/R3-KRITERIER.md):
//   selection  a NEW candidate within `near` cells is served. Otherwise an answered auto-graded question within
//              `near` cells, last seen ≥ `gap` answers ago and shown fewer than `maxServes` times (nearest, then
//              oldest). Otherwise the far NEW question (never a block, never a freeze). With no new question
//              left: production's repeat order, restricted by gap/maxServes; if nothing qualifies, an EMERGENCY
//              repeat that ignores both (counted separately).
//   fold       every auto-graded, non-long verdict folds (also repeats), with a WEIGHT w ∈ (0, 1]:
//              level ± w·step (rounded), evidence n += w, step = levelStep(floor(n)). w = 1 everywhere ≡ foldLevel.
//              weight "graded"      (R3-A): w = max(wMin, far/|d|) when |d| > far cells, for every verdict;
//              weight "directional" (R3-B): as graded, but only for the EXPECTED verdict (wrong on a harder
//                                           question, right on an easier one); a surprising verdict keeps w = 1;
//              repWeightRight / repWeightWrong (R3-C): an extra factor on repeats (remembering ≠ competence).
export function validateR3(p) {
  const num = (k, lo, hi) => { if (!(typeof p[k] === "number" && Number.isFinite(p[k]) && p[k] >= lo && p[k] <= hi)) throw new Error(`level-sim: invalid policy ${k}`); };
  num("near", 0.25, 10); num("gap", 1, 1000); num("maxServes", 1, 1000); num("far", 0.25, 35); num("wMin", 0.01, 1);
  num("repWeightRight", 0.01, 1); num("repWeightWrong", 0.01, 1);
  if (!["graded", "directional"].includes(p.weight)) throw new Error("level-sim: invalid policy weight");
  for (const k of Object.keys(p)) if (!["kind", "near", "gap", "maxServes", "far", "wMin", "weight", "repWeightRight", "repWeightWrong"].includes(k)) throw new Error(`level-sim: unknown policy field ${k}`);
}
// The R3 fold weight of one verdict (d = question level − pupil level, in cells).
export function r3Weight(p, d, correct, isRepeat) {
  let w = 1;
  const ad = Math.abs(d);
  if (ad > p.far) {
    const expected = (d > 0 && !correct) || (d < 0 && correct);
    if (p.weight === "graded" || expected) w = Math.max(p.wMin, p.far / ad);
  }
  if (isRepeat) w *= correct ? p.repWeightRight : p.repWeightWrong;
  return w;
}
// Weighted fold: w = 1 for every verdict reproduces foldLevel exactly (test: level-engine-sim-r3.test.mjs).
export function foldWeighted(state, correct, w) {
  const ev = state.ev ?? state.answered;
  const step = levelStep(Math.floor(ev));
  const level = correct ? Math.min(MAX_LEVEL, state.level + Math.round(w * step)) : Math.max(MIN_LEVEL, state.level - Math.round(w * 3 * step));
  return { level, answered: state.answered + 1, ev: ev + w };
}
export function validatePolicy(p) {
  if (p === undefined || p === null) return;
  if (typeof p === "object" && p.kind === "R3") { validateR3(p); return; }
  if (typeof p !== "object" || !["A", "B", "C", "D"].includes(p.kind)) throw new Error("level-sim: invalid policy kind");
  const num = (k, lo, hi) => { if (!(typeof p[k] === "number" && Number.isFinite(p[k]) && p[k] >= lo && p[k] <= hi)) throw new Error(`level-sim: invalid policy ${k}`); };
  if (p.kind !== "C") { num("near", 0.25, 10); num("gap", 1, 1000); }
  if (p.kind === "C" || p.kind === "D") num("foldFar", 0.25, 35);
  if (p.foldRepeats !== undefined && typeof p.foldRepeats !== "boolean") throw new Error("level-sim: invalid policy foldRepeats");
}
// The engine the baseline runs: production functions, untouched.
export const PRODUCTION_ENGINE = Object.freeze({ name: "v1 (produktion)", fold: foldLevel, order: orderByLevel });

// ── One pupil ─────────────────────────────────────────────────────────────────────────────────────
export function sortedByLevel(bank) {
  const s = bank.filter((q) => q.servable && Number.isInteger(q.difficulty_level))
    .sort((a, b) => a.difficulty_level - b.difficulty_level || (a.id < b.id ? -1 : 1));
  s.forEach((q, i) => { q.pos = i; });
  return s;
}

// get_level_questions_for_student over a level-sorted servable bank.
export function candidatesFor(sorted, served, level, rank) {
  let hi = 0, n = sorted.length;
  { let lo = 0, h = n; while (lo < h) { const m = (lo + h) >> 1; if (sorted[m].difficulty_level < level) lo = m + 1; else h = m; } hi = lo; }
  let lo = hi - 1;
  const out = [];
  let cutoff = Infinity;
  while (lo >= 0 || hi < n) {
    while (lo >= 0 && served[lo] === 1) lo--;
    while (hi < n && served[hi] === 1) hi++;
    const dl = lo >= 0 ? level - sorted[lo].difficulty_level : Infinity;
    const dh = hi < n ? sorted[hi].difficulty_level - level : Infinity;
    const d = Math.min(dl, dh);
    if (d === Infinity || d > cutoff) break;
    if (dl <= dh) out.push({ q: sorted[lo--], d }); else out.push({ q: sorted[hi++], d });
    if (out.length === LEVEL_CANDIDATE_LIMIT) cutoff = d; // collect every tie at the 50th distance
  }
  out.sort((x, y) => x.d - y.d || (rank(x.q) < rank(y.q) ? -1 : rank(x.q) > rank(y.q) ? 1 : 0) || (x.q.id < y.q.id ? -1 : 1));
  return out.slice(0, LEVEL_CANDIDATE_LIMIT).map((x) => x.q);
}

export function nextPhase(st, correct) { // app.js updateWavePhase, verbatim logic
  if (correct) {
    st.ci = 0; st.cc++;
    if (st.phase === "recovery" && st.cc >= 3) { st.phase = "challenge"; st.cc = 0; }
    else if (st.phase === "reinforcement" && st.cc >= 2) { st.phase = "challenge"; st.cc = 0; }
    else if (st.phase === "challenge" && st.cc >= 4) st.phase = "deep_challenge";
  } else {
    st.cc = 0; st.ci++;
    if (st.ci >= 2) st.phase = "recovery";
    else if (st.phase === "deep_challenge" || st.phase === "challenge") st.phase = "reinforcement";
  }
}

export function runPupil({ bankSorted, profileKey, idx, seedSet, model, engine = PRODUCTION_ENGINE, length, grade, trace = false, pupilId: forcedId, theta: forcedTheta }) {
  const prof = PROFILES[profileKey];
  // pupilId / theta overrides exist for the SQL parity test (the same pupil and ability as in PGlite).
  const pupilId = forcedId ?? `22222222-0000-4000-8000-${String(seedOf(seedSet, profileKey, idx) % 1e12).padStart(12, "0")}`;
  const p = prof.draw(mulberry32(seedOf(seedSet, profileKey, idx, "ability")));
  const luck = mulberry32(seedOf(seedSet, profileKey, idx, "answers"));
  const focus = mulberry32(seedOf(seedSet, profileKey, idx, "focus"));
  const rankCache = new Array(bankSorted.length);
  const rank = (q) => rankCache[q.pos] ?? (rankCache[q.pos] = md5(pupilId + q.id));

  const seed = seedLevel(grade);
  let state = { level: seed, answered: 0 };
  const served = new Uint8Array(bankSorted.length);
  const instances = []; // auto-graded instances, for repeats: { q, wasCorrect, answeredAt }
  const st = { phase: "challenge", cc: 0, ci: 0 };
  let focused = true;
  const rec = { seed, grade, levels: new Int16Array(length), abilities: new Float32Array(length), fitAt: new Int8Array(length).fill(-1), stoppedAt: null,
    served: 0, repeats: 0, tooEasy: 0, fit: 0, tooHard: 0, extremeHard: 0, outsideNear: 0, kinds: {}, correct: 0, folded: 0, foldSkipped: 0,
    repeatGapSum: 0, repeatGapMin: null, lowServed: 0, servedLevelSum: 0, maxServes: 0,
    bigDrops: 0, outOfBounds: 0, duplicates: 0, maxLevel: seed, maxGain: 0, trace: trace ? [] : null,
    emergency: 0, emergencyGapMin: null, weightSum: 0, farServedNoNear: 0 };
  const pol = engine.policy ?? null;
  const control = prof.control === true;

  for (let t = 0; t < length; t++) {
    if (t % SESSION === 0 || (prof.pauseAt && t === Math.floor(prof.pauseAt * length))) { st.phase = "challenge"; st.cc = 0; st.ci = 0; }
    if (prof.unstable && t % 10 === 0) focused = focus() < (focused ? 0.8 : 0.5); // concentration spells
    const theta = forcedTheta ?? prof.ability(p, t, length);
    const level = state.level;
    if (!(Number.isInteger(level) && level >= MIN_LEVEL && level <= MAX_LEVEL)) rec.outOfBounds++;
    rec.levels[t] = level; rec.abilities[t] = theta ?? NaN;

    // 1. candidates, 2. relative bands, 3. order — the production functions.
    const cands = candidatesFor(bankSorted, served, level, rank);
    const ordered = engine.order(toLevelRelative(cands, level), st.phase, null);
    let q = ordered.length > 0 ? ordered[0] : null;
    let repeat = null;
    let emergency = false;
    if (pol && pol.kind === "R3") {
      const nearEnough = (x) => Math.abs(x.difficulty_level - level) <= pol.near * CELL_WIDTH;
      const allowed = (x) => x.q.autoGraded && t - x.answeredAt >= pol.gap && (x.n ?? 1) < pol.maxServes;
      if (!q || !nearEnough(q)) {
        const elig = instances.filter((x) => allowed(x) && nearEnough(x.q));
        if (elig.length > 0) {
          elig.sort((a, b) => Math.abs(a.q.difficulty_level - level) - Math.abs(b.q.difficulty_level - level) || a.answeredAt - b.answeredAt || (a.q.id < b.q.id ? -1 : 1));
          repeat = elig[0]; q = null;
        } else if (q) rec.farServedNoNear++;
      }
      if (!q && !repeat) {
        // No new question left: production's order (incorrect first, oldest first), within gap/maxServes;
        // otherwise an EMERGENCY repeat that ignores both.
        const order = (a, b) => (a.wasCorrect === b.wasCorrect ? 0 : a.wasCorrect ? 1 : -1) || a.answeredAt - b.answeredAt;
        const ok = instances.filter(allowed).sort(order);
        if (ok.length > 0) repeat = ok[0];
        else {
          const pool = instances.filter((x) => x.q.autoGraded).sort(order);
          if (pool.length > 0) { repeat = pool[0]; emergency = true; }
        }
        if (!repeat) { rec.stoppedAt = t; rec.levels = rec.levels.slice(0, t); rec.abilities = rec.abilities.slice(0, t); break; }
      }
    } else if (pol && pol.kind !== "C") {
      const nearEnough = (x) => Math.abs(x.difficulty_level - level) <= pol.near * CELL_WIDTH;
      if (!q || !nearEnough(q)) {
        const elig = instances.filter((x) => x.q.autoGraded && t - x.answeredAt >= pol.gap && (pol.kind === "B" || nearEnough(x.q)));
        if (elig.length > 0) {
          elig.sort((a, b) => Math.abs(a.q.difficulty_level - level) - Math.abs(b.q.difficulty_level - level) || a.answeredAt - b.answeredAt || (a.q.id < b.q.id ? -1 : 1));
          repeat = elig[0]; q = null;
        }
      }
    }
    if (!q && !repeat) {
      // request_repeat_level_question_for_student: incorrect first, oldest answer first.
      const pool = instances.filter((x) => x.q.autoGraded);
      pool.sort((a, b) => (a.wasCorrect === b.wasCorrect ? 0 : a.wasCorrect ? 1 : -1) || a.answeredAt - b.answeredAt);
      repeat = pool.length > 0 ? pool[0] : null;
      if (!repeat) { rec.stoppedAt = t; rec.levels = rec.levels.slice(0, t); rec.abilities = rec.abilities.slice(0, t); break; }
    }
    const item = q ?? repeat.q;
    if (q) { if (served[q.pos] === 1) rec.duplicates++; served[q.pos] = 1; }

    // The answer: one uniform per answer index (common random numbers across engines).
    const u = luck();
    let correct;
    if (control) correct = item.difficulty_level <= theta;
    else {
      let p = pCorrect(model, theta, item.difficulty_level, item.guess, prof.unstable && !focused ? 0.35 : 0);
      if (repeat && repeat.wasCorrect && model.memory) p += model.memory * (1 - p);
      correct = u < p;
    }
    if (correct) rec.correct++;

    // Served-question fit to the pupil (θ75 = the design target level).
    if (theta !== null) {
      const tgt = theta - model.target75;
      const off = (item.difficulty_level - tgt) / CELL_WIDTH;
      if (off < -1) { rec.tooEasy++; rec.fitAt[t] = 0; } else if (off > 1) { rec.tooHard++; rec.fitAt[t] = 2; } else { rec.fit++; rec.fitAt[t] = 1; }
      if (off > 3) { rec.extremeHard++; rec.fitAt[t] = 3; }
    }
    if (item.difficulty_level <= 1000) rec.lowServed++;
    rec.servedLevelSum += item.difficulty_level;
    if (Math.abs(item.difficulty_level - level) > CELL_WIDTH * 1.5) rec.outsideNear++;
    rec.kinds[item.kind] = (rec.kinds[item.kind] ?? 0) + 1;
    rec.served++;
    if (repeat) {
      const gapSeen = t - repeat.answeredAt;
      rec.repeats++; rec.repeatGapSum += gapSeen;
      if (emergency) { rec.emergency++; rec.emergencyGapMin = rec.emergencyGapMin === null ? gapSeen : Math.min(rec.emergencyGapMin, gapSeen); }
      else rec.repeatGapMin = rec.repeatGapMin === null ? gapSeen : Math.min(rec.repeatGapMin, gapSeen);
      repeat.wasCorrect = correct; repeat.answeredAt = t; repeat.n = (repeat.n ?? 1) + 1;
      if (repeat.n > rec.maxServes) rec.maxServes = repeat.n;
    }
    else { if (rec.maxServes < 1) rec.maxServes = 1; if (item.autoGraded) instances.push({ q: item, wasCorrect: correct, answeredAt: t, n: 1 }); }

    // Fold: only first, auto-graded, non-long verdicts (advance_student_level).
    if (pol && pol.kind === "R3") {
      if (item.autoGraded && item.answer_type !== "long") {
        const w = r3Weight(pol, (item.difficulty_level - level) / CELL_WIDTH, correct, !!repeat);
        const before = state.level;
        state = foldWeighted(state, correct, w);
        rec.folded++; rec.weightSum += w;
        if (before - state.level >= CELL_WIDTH) rec.bigDrops++;
      }
      if (state.level > rec.maxLevel) rec.maxLevel = state.level;
      if (state.level - seed > rec.maxGain) rec.maxGain = state.level - seed;
      nextPhase(st, correct);
      if (rec.trace) rec.trace.push({ t, level, theta, id: item.id, d: item.difficulty_level, kind: item.kind, correct, repeat: !!repeat, emergency });
      continue;
    }
    const farForFold = pol && (pol.kind === "C" || pol.kind === "D") && Math.abs(item.difficulty_level - level) > pol.foldFar * CELL_WIDTH;
    const folds = (!repeat || (pol && pol.foldRepeats === true)) && item.autoGraded && item.answer_type !== "long";
    if (folds && farForFold) rec.foldSkipped++;
    else if (folds) {
      const before = state.level;
      state = engine.fold(state, [correct]);
      rec.folded++;
      if (before - state.level >= CELL_WIDTH) rec.bigDrops++;
    }
    if (state.level > rec.maxLevel) rec.maxLevel = state.level;
    if (state.level - seed > rec.maxGain) rec.maxGain = state.level - seed;
    nextPhase(st, correct);
    if (rec.trace) rec.trace.push({ t, level, theta, id: item.id, d: item.difficulty_level, kind: item.kind, correct, repeat: !!repeat });
  }
  rec.finalLevel = state.level;
  return rec;
}

// ── Metrics (pre-registered 2026-12-02, before the first large run; README-level-engine-sim.md §4) ──
// Additions of the F1/F3 round (fixed before those runs): extremeHard, repeat gaps, newShare, absErr50,
// foldSkipped, checkpoints, guesser served levels.
const W = CELL_WIDTH;
export const METRIC_DEFS = Object.freeze({
  target: "θ75 = niveauet, hvor eleven svarer rigtigt på 75 % af 4-valgs-MC (designets mål, §6/B3). e(t) = (niveau − θ75)/celle. θ (evnen, 50 % viden) ligger over θ75; e50 = (niveau − θ)/celle rapporteres ved siden af.",
  precisionWindow: "Præcision måles over de sidste 40 % af svarene (t ≥ 0,6·L).",
  converged: "Konvergeret = første t med |e(t)| ≤ 1 celle; aldrig = ikke inden for L svar.",
  postConvOutside: "Efter konvergens: andel svar med |e| > 2 celler.",
  swing: "Udsving = standardafvigelse af niveauet (celler) i præcisionsvinduet.",
  bigDrop: "Stort fald = ét enkelt svar, der sænker niveauet ≥ 1 celle.",
  stuck: "Fastlåst = |e| > 2 celler ved sidste svar (for højt / for lavt). Kollaps = niveau ≤ 143, mens θ75 ≥ 1.000.",
  lag: "Tilpasning (C/D/G/H): middel |e| mens evnen ændrer sig; genfinding = svar efter ændringens slutning til |e| ≤ 1.",
  guess: "Gætter (E): slutniveau; maks. stigning over startniveau; maks. niveau efter de første 20 % svar; andel > 1.000 ved slut; andel der slutter over start; middel serveret opgaveniveau; andel opgaver ≤ 1.000.",
  selection: "For let/passende/for svær: opgavens niveau < / inden for / > θ75 ± 1 celle. Ekstremt svær: > θ75 + 3 celler. Uden for nær-tier: |d − niveau| > 1,5 celle.",
  repeats: "Gentagelser: andel af svarene; afstand = antal svar siden opgaven sidst blev vist (middel og minimum). Variation = andel nye opgaver. Maks. visninger = det højeste antal gange én opgave er vist én elev (median og maks. over elever; tilføjet før holdout).",
  checkpoints: "Pr. sessionslængde T ∈ {200, 500, 1000}: kollaps ved T, median |e| ved T, andel passende og ekstremt svære i svar (T−100, T].",
});

const q = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1) + 0.5)))] : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sd = (xs) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) : 0; };
const r2 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 100) / 100);
export const CHECKPOINTS = [200, 500, 1000];
export const FREEZE_RUN = 200;
// True if some window of ≥ FREEZE_RUN consecutive answers has every bad(t) and a level range ≤ 0,5 cell.
export function hasFrozenRun(levels, bad) {
  const mn = [], mx = []; // monotonic deques of indices
  let left = 0;
  for (let t = 0; t < levels.length; t++) {
    if (!bad(t)) { left = t + 1; mn.length = 0; mx.length = 0; continue; }
    while (mn.length && levels[mn[mn.length - 1]] >= levels[t]) mn.pop(); mn.push(t);
    while (mx.length && levels[mx[mx.length - 1]] <= levels[t]) mx.pop(); mx.push(t);
    while (levels[mx[0]] - levels[mn[0]] > 0.5 * CELL_WIDTH) {
      left++;
      while (mn.length && mn[0] < left) mn.shift();
      while (mx.length && mx[0] < left) mx.shift();
    }
    if (t - left + 1 >= FREEZE_RUN) return true;
  }
  return false;
}

export function summarise(recs, model, profileKey, length) {
  const out = { profile: profileKey, pupils: recs.length, answers: recs.reduce((a, r) => a + r.served, 0) };
  const from = Math.floor(0.6 * length);
  const errAt = (r, t) => (r.levels[t] - (r.abilities[t] - model.target75)) / W;
  if (profileKey !== "E") {
    const window = [], swings = [], conv = [], post = [], abs50 = [];
    let never = 0, stuckHigh = 0, stuckLow = 0, collapsed = 0;
    for (const r of recs) {
      const n = r.levels.length;
      for (let t = from; t < n; t++) { window.push(errAt(r, t)); abs50.push(Math.abs(r.levels[t] - r.abilities[t]) / W); }
      const w = []; for (let t = from; t < n; t++) w.push(r.levels[t] / W);
      swings.push(sd(w));
      let tc = -1; for (let t = 0; t < n; t++) if (Math.abs(errAt(r, t)) <= 1) { tc = t; break; }
      if (tc < 0) never++; else { conv.push(tc); let o = 0; for (let t = tc; t < n; t++) if (Math.abs(errAt(r, t)) > 2) o++; post.push(o / Math.max(1, n - tc)); }
      if (n > 0) { const e = errAt(r, n - 1); if (e > 2) stuckHigh++; else if (e < -2) stuckLow++; }
      if (n > 0 && r.levels[n - 1] <= 143 && r.abilities[n - 1] - model.target75 >= 1000) collapsed++;
    }
    window.sort((a, b) => a - b); conv.sort((a, b) => a - b); abs50.sort((a, b) => a - b);
    const abs = window.map(Math.abs).sort((a, b) => a - b);
    Object.assign(out, {
      absErrMedian: r2(q(abs, 0.5)), absErrP90: r2(q(abs, 0.9)), absErr50Median: r2(q(abs50, 0.5)),
      errP10: r2(q(window, 0.1)), errP50: r2(q(window, 0.5)), errP90: r2(q(window, 0.9)), bias: r2(mean(window)),
      convMedian: q(conv, 0.5), convP90: q(conv, 0.9), neverConverged: r2(never / recs.length),
      postConvOutside: r2(mean(post)), swingCells: r2(mean(swings)),
      stuckHigh: r2(stuckHigh / recs.length), stuckLow: r2(stuckLow / recs.length), collapsedToFloor: r2(collapsed / recs.length),
    });
    const change = { C: [0, length], D: [Math.floor(0.2 * length), Math.floor(0.6 * length)], G: [Math.floor(0.3 * length), Math.floor(0.3 * length) + 1],
      H: [Math.floor(0.6 * length), Math.floor(0.8 * length)] }[profileKey];
    if (change) {
      const [c0, c1] = change;
      const during = [], recover = [];
      for (const r of recs) {
        for (let t = c0; t < Math.min(c1, r.levels.length); t++) during.push(Math.abs(errAt(r, t)));
        let k = -1; for (let t = c1; t < r.levels.length; t++) if (Math.abs(errAt(r, t)) <= 1) { k = t - c1; break; }
        recover.push(k < 0 ? Infinity : k);
      }
      recover.sort((a, b) => a - b);
      const fin = (x) => (x === Infinity ? null : x);
      Object.assign(out, { lagDuringChange: r2(mean(during)), recoverMedian: fin(q(recover, 0.5)), recoverP90: fin(q(recover, 0.9)),
        neverRecovered: r2(recover.filter((x) => x === Infinity).length / recs.length) });
    }
    out.checkpoints = {};
    for (const T of CHECKPOINTS) if (T <= length) {
      let col = 0, fit = 0, ext = 0, cnt = 0; const e = [];
      for (const r of recs) {
        if (r.levels.length < T) continue;
        if (r.levels[T - 1] <= 143 && r.abilities[T - 1] - model.target75 >= 1000) col++;
        e.push(Math.abs(errAt(r, T - 1)));
        for (let t = Math.max(0, T - 100); t < T; t++) { if (r.fitAt[t] < 0) continue; cnt++; if (r.fitAt[t] === 1) fit++; if (r.fitAt[t] === 3) ext++; }
      }
      e.sort((a, b) => a - b);
      out.checkpoints[T] = { collapsed: r2(col / recs.length), absErrMedian: r2(q(e, 0.5)), fitLast100: r2(cnt ? fit / cnt : null), extremeHardLast100: r2(cnt ? ext / cnt : null) };
    }
  } else {
    const fin = recs.map((r) => r.finalLevel).sort((a, b) => a - b);
    const gain = recs.map((r) => r.maxGain).sort((a, b) => a - b);
    const late = recs.map((r) => { let m = 0; for (let t = Math.floor(0.2 * length); t < r.levels.length; t++) m = Math.max(m, r.levels[t]); return m; }).sort((a, b) => a - b);
    const tot = recs.reduce((a, r) => a + r.served, 0) || 1;
    Object.assign(out, { finalMedian: q(fin, 0.5), finalP90: q(fin, 0.9), finalMax: fin[fin.length - 1] ?? null,
      maxGainMedian: q(gain, 0.5), maxGainP90: q(gain, 0.9), maxGainMax: gain[gain.length - 1] ?? null,
      lateMaxP90: q(late, 0.9), lateMaxMax: late[late.length - 1] ?? null,
      above1000AtEnd: r2(fin.filter((x) => x > 1000).length / recs.length),
      endAboveSeed: r2(recs.filter((r) => r.finalLevel > r.seed).length / recs.length),
      servedLevelMean: Math.round(recs.reduce((a, r) => a + r.servedLevelSum, 0) / tot),
      servedLow: r2(recs.reduce((a, r) => a + r.lowServed, 0) / tot) });
  }
  const tot = recs.reduce((a, r) => a + r.served, 0) || 1;
  const sum = (k) => recs.reduce((a, r) => a + r[k], 0);
  const reps = sum("repeats");
  const mins = recs.map((r) => r.repeatGapMin).filter((x) => x !== null);
  const maxServes = recs.map((r) => r.maxServes).sort((a, b) => a - b);
  Object.assign(out, {
    correctRate: r2(sum("correct") / tot), tooEasy: r2(sum("tooEasy") / tot), fit: r2(sum("fit") / tot), tooHard: r2(sum("tooHard") / tot),
    extremeHard: r2(sum("extremeHard") / tot),
    outsideNear: r2(sum("outsideNear") / tot), repeats: r2(reps / tot), newShare: r2(1 - reps / tot),
    repeatGapMean: reps ? Math.round(sum("repeatGapSum") / reps) : null, repeatGapMin: mins.length ? Math.min(...mins) : null,
    maxServesMedian: q(maxServes, 0.5), maxServesMax: maxServes[maxServes.length - 1] ?? null,
    foldSkipped: r2(sum("foldSkipped") / tot), bigDropsPerPupil: r2(sum("bigDrops") / recs.length),
    stoppedNoQuestions: recs.filter((r) => r.stoppedAt !== null).length, duplicates: sum("duplicates"), outOfBounds: sum("outOfBounds"),
  });
  // ROUND 3 additions (fixed before the R3 screening; existing fields above are unchanged).
  // frozen: ≥ FREEZE_RUN consecutive answers with the level inside a 0,5-cell band while the pupil is wrongly
  // placed (|e| > 2 cells; for the guesser E: level > 1.000). C tracking: running deviation over [0,2·L, L)
  // and the adaptation lag in answers = −mean signed e · W / (ability slope per answer), floored at 0.
  let frozen = 0;
  for (const r of recs) if (hasFrozenRun(r.levels, (t) => (profileKey === "E" ? r.levels[t] > 1000 : Math.abs(errAt(r, t)) > 2))) frozen++;
  out.frozen = r2(frozen / recs.length);
  if (profileKey === "C") {
    const tr = [], sg = [];
    for (const r of recs) for (let t = Math.floor(0.2 * length); t < r.levels.length; t++) { const e = errAt(r, t); tr.push(Math.abs(e)); sg.push(e); }
    tr.sort((a, b) => a - b);
    const slope = 3000 / length;
    Object.assign(out, { trackAbsMedian: r2(q(tr, 0.5)), trackAbsP90: r2(q(tr, 0.9)), trackBias: r2(mean(sg)),
      lagAnswers: sg.length ? Math.max(0, Math.round(-mean(sg) * W / slope)) : null });
  }
  const em = recs.map((r) => r.emergencyGapMin).filter((x) => x !== null);
  Object.assign(out, { emergencyShare: r2(sum("emergency") / tot), emergencyPupils: recs.filter((r) => r.emergency > 0).length,
    emergencyGapMin: em.length ? Math.min(...em) : null, meanFoldWeight: sum("folded") ? r2(sum("weightSum") / sum("folded")) : null,
    farServedNoNear: r2(sum("farServedNoNear") / tot),
    newShareMin: r2(Math.min(...recs.map((r) => (r.served ? 1 - r.repeats / r.served : 1)))) });
  const kinds = {}; for (const r of recs) for (const [k, v] of Object.entries(r.kinds)) kinds[k] = (kinds[k] ?? 0) + v;
  out.kindShare = Object.fromEntries(Object.entries(kinds).sort().map(([k, v]) => [k, r2(v / tot)]));
  return out;
}

// Median/p10/p90 of level and θ75 per checkpoint, for the curves.
export function curves(recs, model, length, every = 10) {
  const pts = [];
  for (let t = 0; t < length; t += every) {
    const lv = recs.filter((r) => t < r.levels.length).map((r) => r.levels[t] / W).sort((a, b) => a - b);
    const th = recs.filter((r) => t < r.levels.length && !Number.isNaN(r.abilities[t])).map((r) => (r.abilities[t] - model.target75) / W).sort((a, b) => a - b);
    const er = recs.filter((r) => t < r.levels.length && !Number.isNaN(r.abilities[t])).map((r) => (r.levels[t] - r.abilities[t] + model.target75) / W).sort((a, b) => a - b);
    pts.push({ t, lvP10: r2(q(lv, 0.1)), lvP50: r2(q(lv, 0.5)), lvP90: r2(q(lv, 0.9)), thP50: r2(q(th, 0.5)),
      eP10: r2(q(er, 0.1)), eP50: r2(q(er, 0.5)), eP90: r2(q(er, 0.9)) });
  }
  return pts;
}

// ── Configurations ────────────────────────────────────────────────────────────────────────────────
export function validateConfig(c) {
  if (!c || typeof c !== "object") throw new Error("level-sim: config must be an object");
  if (!Number.isInteger(c.pupils) || c.pupils < 1 || c.pupils > 100000) throw new Error("level-sim: invalid pupils");
  if (!Number.isInteger(c.length) || c.length < 1 || c.length > 10000) throw new Error("level-sim: invalid length");
  if (!(Object.hasOwn(BANKS, c.bank) || /^real\+\d{1,4}$/.test(c.bank ?? ""))) throw new Error(`level-sim: unknown bank ${c.bank}`);
  if (!Object.hasOwn(MODELS, c.model)) throw new Error(`level-sim: unknown model ${c.model}`);
  if (!Array.isArray(c.profiles) || c.profiles.length === 0 || !c.profiles.every((p) => Object.hasOwn(PROFILES, p))) throw new Error("level-sim: invalid profiles");
  if (typeof c.seedSet !== "string" || c.seedSet.length === 0) throw new Error("level-sim: invalid seedSet");
  if (c.params !== undefined) validateParams(c.params);
  validatePolicy(c.policy);
  if (c.memory !== undefined && !(typeof c.memory === "number" && c.memory >= 0 && c.memory <= 1)) throw new Error("level-sim: invalid memory");
}

const bankCache = new Map();
function bankSorted(name) {
  if (!bankCache.has(name)) { bankCache.clear(); bankCache.set(name, sortedByLevel(resolveBank(name))); } // one bank in memory at a time
  return bankCache.get(name);
}

export function runConfig(c) {
  validateConfig(c);
  const model = { ...MODELS[c.model] };
  model.target75 = target75Offset(model);
  model.memory = c.memory ?? 0;
  const base = c.engine ?? PRODUCTION_ENGINE;
  const engine = (c.params || c.policy)
    ? { name: JSON.stringify({ params: c.params ?? "prod", policy: c.policy ?? null }), fold: c.params ? makeFold(c.params) : foldLevel, order: orderByLevel, policy: c.policy ?? null }
    : base;
  const sorted = bankSorted(c.bank);
  const result = { config: { ...c, engine: engine.name }, model: { ...model }, bankSize: sorted.length, profiles: {}, curves: {} };
  let answers = 0;
  for (const pk of c.profiles) {
    // The control answers deterministically (right iff d ≤ θ), so its target is θ itself, not θ75.
    const m = PROFILES[pk].control ? { ...model, target75: 0 } : model;
    const recs = [];
    for (let i = 0; i < c.pupils; i++) {
      recs.push(runPupil({ bankSorted: sorted, profileKey: pk, idx: i, seedSet: c.seedSet, model: m, engine, length: c.length, grade: GRADES[i % GRADES.length] }));
    }
    result.profiles[pk] = summarise(recs, m, pk, c.length);
    if (c.withCurves) result.curves[pk] = curves(recs, m, c.length);
    if (c.byStart) {
      result.profiles[pk].byStart = Object.fromEntries(GRADES.map((g) => {
        const sub = recs.filter((r) => r.grade === g);
        const s = summarise(sub, m, pk, c.length);
        return [g === null ? "ingen" : `kl${g}`, { seed: seedLevel(g), absErrMedian: s.absErrMedian, convMedian: s.convMedian, neverConverged: s.neverConverged, bias: s.bias, finalMedian: s.finalMedian }];
      }));
    }
    answers += result.profiles[pk].answers;
  }
  result.totalPupils = c.pupils * c.profiles.length;
  result.totalAnswers = answers;
  return result;
}

// ── Suites ────────────────────────────────────────────────────────────────────────────────────────
// F3 (step rule) alternatives. Fixed 2026-12-02 before the runs.
export const ALTERNATIVES = Object.freeze({
  "prod (150/15/3×/√)": PROD_PARAMS,
  "base 120 (−20 %)": { ...PROD_PARAMS, base: 120 },
  "base 180 (+20 %)": { ...PROD_PARAMS, base: 180 },
  "base 300 (×2)": { ...PROD_PARAMS, base: 300 },
  "min 12 (−20 %)": { ...PROD_PARAMS, min: 12 },
  "min 18 (+20 %)": { ...PROD_PARAMS, min: 18 },
  "min 30 (×2)": { ...PROD_PARAMS, min: 30 },
  "min 45 (×3)": { ...PROD_PARAMS, min: 45 },
  "ned 2,4× (−20 %)": { ...PROD_PARAMS, down: 2.4 },
  "ned 3,6× (+20 %)": { ...PROD_PARAMS, down: 3.6 },
  "aftagning n^0,3": { ...PROD_PARAMS, power: 0.3 },
  "aftagning n^0,4": { ...PROD_PARAMS, power: 0.4 },
  "aftagning n^0,6": { ...PROD_PARAMS, power: 0.6 },
  "stime ×2 efter 3 ens": { ...PROD_PARAMS, streak: 3 },
  "min 30 + stime 3": { ...PROD_PARAMS, min: 30, streak: 3 },
});
// F1 alternatives. Fixed 2026-12-02 before the runs; the holdout runs ALL of them (no post-hoc picking).
export const POLICIES = Object.freeze({
  "baseline (v1)": null,
  "A nær R1 g10": { kind: "A", near: 1, gap: 10 },
  "A nær R2 g30": { kind: "A", near: 2, gap: 30 },
  "B maks R1 g10": { kind: "B", near: 1, gap: 10 },
  "C fold ≤ 2": { kind: "C", foldFar: 2 },
  "D R1 g10 fold ≤ 2": { kind: "D", near: 1, gap: 10, foldFar: 2 },
  "D R2 g30 fold ≤ 2": { kind: "D", near: 2, gap: 30, foldFar: 2 },
  // ROUND 2 (post hoc, see the comment at validatePolicy) — must pass the S2 holdout incl. the memory model.
  "R2: A R1 g30 + gentagelser foldes": { kind: "A", near: 1, gap: 30, foldRepeats: true },
  "R2: D R1 g30 fold ≤ 2 + gentagelser foldes": { kind: "D", near: 1, gap: 30, foldFar: 2, foldRepeats: true },
});
// ROUND 3 directions (fixed 2026-12-02 BEFORE the screening; cumulative: B = A + directional weight,
// C = B + repetition control). No parameter is tuned on screening results.
export const R3_POLICIES = Object.freeze({
  "R3-A adaptiv fold": { kind: "R3", near: 1, gap: 30, maxServes: 1000, far: 1, wMin: 0.1, weight: "graded", repWeightRight: 1, repWeightWrong: 1 },
  "R3-B retningsvægt": { kind: "R3", near: 1, gap: 30, maxServes: 1000, far: 1, wMin: 0.1, weight: "directional", repWeightRight: 1, repWeightWrong: 1 },
  "R3-C gentagelseskontrol": { kind: "R3", near: 1, gap: 30, maxServes: 3, far: 1, wMin: 0.1, weight: "directional", repWeightRight: 0.25, repWeightWrong: 0.5 },
});
// Set ONLY in the freezing commit, after the screening and before the holdout (R3-FASTLAAS.md).
export const R3_FROZEN = null;
export const R3_SCREEN_SCENARIOS = Object.freeze([
  ["real", "M1", 0], ["real", "M1", 0.5], ["gap", "M1", 0], ["multigap", "M1", 0], ["small", "M1", 0], ["ample", "M1", 0],
]);
export const R3_HOLDOUT_SCENARIOS = Object.freeze([
  ["real", "M3", 0], ["uniform", "M4", 0], ["multigapH", "M2", 0], ["real", "M2", 0.5], ["sparse", "M1", 0],
]);
const scenarioLabel = (b, m, mem, seeds) => `${b} · ${m}${mem ? " + hukommelse " + String(mem).replace(".", ",") : ""} · ${seeds}`;

// The plan of a suite: a list of { label, config } — executed one config at a time (resumable from --out).
export function planSuite(name, { pupils, length }) {
  const base = { pupils, length, profiles: MAIN_PROFILES, seedSet: "S1" };
  const plan = [];
  const add = (label, c) => plan.push({ label, config: { ...base, ...c } });
  const ALL = [...MAIN_PROFILES, "K", "T"];
  if (name === "smoke") add("smoke", { bank: "real", model: "M1", pupils: Math.min(pupils, 10), length: Math.min(length, 100), profiles: ALL });
  // Baseline: the unchanged production engine on the real bank shape AND on an inexhaustible bank.
  if (name === "baseline") for (const b of ["real", "ample"]) add(`baseline · ${b}`, { bank: b, model: "M1", withCurves: true, byStart: true, profiles: ALL });
  if (name === "models") for (const b of ["real", "ample"]) for (const m of Object.keys(MODELS)) add(`model ${m} · ${b}`, { bank: b, model: m });
  if (name === "banks") for (const b of ["real", "uniform", "sparse", "mixed", "small", "ample", "empty"]) add(`bank ${b}`, { bank: b, model: "M1" });
  // F3 / step-rule sensitivity (seed set S1).
  if (name === "sensitivity") for (const [label, params] of Object.entries(ALTERNATIVES)) {
    for (const [b, m] of [["ample", "M1"], ["ample", "M2"], ["real", "M1"]]) add(`${label} · ${b} · ${m}`, { bank: b, model: m, params, profiles: ALL_PROFILES, byStart: true });
  }
  // F1 alternatives on every bank shape (seed set S1); checkpoints give session lengths 200/500/1000.
  if (name === "f1") for (const [label, policy] of Object.entries(POLICIES)) for (const b of ["real", "uniform", "small", "sparse", "gap", "ample"]) {
    add(`${label} · ${b}`, { bank: b, model: "M1", policy: policy ?? undefined, profiles: ALL_PROFILES });
  }
  // Content alone vs engine change: the real shape topped up to N per cell.
  if (name === "banksize") for (const [label, policy] of [["baseline (v1)", null], ["D R1 g10 fold ≤ 2", POLICIES["D R1 g10 fold ≤ 2"]], ["R2: D R1 g30 fold ≤ 2 + gentagelser foldes", POLICIES["R2: D R1 g30 fold ≤ 2 + gentagelser foldes"]]]) {
    for (const b of ["real", "real+30", "real+60", "real+120", "real+250"]) add(`${label} · ${b}`, { bank: b, model: "M1", policy: policy ?? undefined, profiles: ALL_PROFILES });
  }
  // Fresh seeds (S2), other answer models and banks: every F1 policy and the F3 candidates.
  if (name === "holdout") {
    for (const [label, policy] of Object.entries(POLICIES)) {
      for (const [b, m] of [["real", "M3"], ["uniform", "M4"], ["gap", "M2"]]) {
        add(`${label} · ${b} · ${m} · S2`, { bank: b, model: m, policy: policy ?? undefined, seedSet: "S2", profiles: ALL_PROFILES });
      }
      add(`${label} · real · M1 + hukommelse 0,5 · S2`, { bank: "real", model: "M1", memory: 0.5, policy: policy ?? undefined, seedSet: "S2", profiles: ALL_PROFILES });
    }
    for (const label of ["prod (150/15/3×/√)", "base 300 (×2)", "min 30 (×2)", "aftagning n^0,3", "stime ×2 efter 3 ens", "min 30 + stime 3"]) {
      for (const [b, m] of [["ample", "M3"], ["ample", "M4"]]) add(`${label} · ${b} · ${m} · S2`, { bank: b, model: m, params: ALTERNATIVES[label], seedSet: "S2", profiles: ALL_PROFILES, byStart: true });
    }
  }
  // ROUND 3 screening (development seeds S1 and S2) + the tiny-bank emergency case (reported separately).
  if (name === "r3screen") {
    for (const [label, policy] of Object.entries(R3_POLICIES)) for (const seeds of ["S1", "S2"]) for (const [b, m, mem] of R3_SCREEN_SCENARIOS) {
      add(`${label} · ${scenarioLabel(b, m, mem, seeds)}`, { bank: b, model: m, ...(mem ? { memory: mem } : {}), policy, seedSet: seeds, profiles: ALL_PROFILES });
    }
    for (const seeds of ["S1", "S2"]) add(`baseline (v1) · ${scenarioLabel("multigap", "M1", 0, seeds)}`, { bank: "multigap", model: "M1", seedSet: seeds, profiles: ALL_PROFILES });
    for (const [label, policy] of [["baseline (v1)", undefined], ...Object.entries(R3_POLICIES)]) {
      add(`${label} · ${scenarioLabel("tiny", "M1", 0, "S1")} (nødsti)`, { bank: "tiny", model: "M1", policy, seedSet: "S1", profiles: ALL_PROFILES });
    }
  }
  // ROUND 3 holdout: fresh seeds S3, new scenarios, the frozen candidate only (+ baseline for context).
  if (name === "r3holdout") {
    if (!R3_FROZEN || !Object.hasOwn(R3_POLICIES, R3_FROZEN)) throw new Error("level-sim: r3holdout needs a frozen R3 candidate");
    for (const [label, policy] of [["baseline (v1)", undefined], [R3_FROZEN, R3_POLICIES[R3_FROZEN]]]) for (const [b, m, mem] of R3_HOLDOUT_SCENARIOS) {
      add(`${label} · ${scenarioLabel(b, m, mem, "S3")}`, { bank: b, model: m, ...(mem ? { memory: mem } : {}), policy, seedSet: "S3", profiles: ALL_PROFILES });
    }
  }
  if (plan.length === 0) throw new Error(`level-sim: unknown suite ${name}`);
  return plan;
}

// A cached part is reused only if it was written by THIS simulator version for exactly this label and config
// (seed set, bank, model, policy, params, memory, pupils, length …); anything else is recomputed.
const partFile = (dir, name, i) => `${dir}/${name}.part-${String(i).padStart(3, "0")}.json`;
function cachedPart(file, label, config) {
  if (!existsSync(file)) return null;
  let cached;
  try { cached = JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
  const { engine: _engine, ...stored } = cached.config ?? {};
  return cached.simVersion === SIM_VERSION && cached.label === label && JSON.stringify(stored) === JSON.stringify(config) ? cached : null;
}
function runPart(label, config, file) {
  const run = { simVersion: SIM_VERSION, label, ...runConfig(config) };
  if (file) writeFileSync(file, JSON.stringify(run) + "\n");
  return run;
}
export function runSuite(name, { pupils, length }, { cacheDir = null, only = null } = {}) {
  const plan = planSuite(name, { pupils, length });
  if (only !== null) {
    if (!Number.isInteger(only) || only < 0 || only >= plan.length) throw new Error(`level-sim: --part out of range 0..${plan.length - 1}`);
    const { label, config } = plan[only];
    const file = cacheDir ? partFile(cacheDir, name, only) : null;
    return { simVersion: SIM_VERSION, suite: name, pupils, length, part: only, parts: plan.length, runs: [(file && cachedPart(file, label, config)) || runPart(label, config, file)] };
  }
  const runs = plan.map(({ label, config }, i) => {
    const file = cacheDir ? partFile(cacheDir, name, i) : null;
    return (file && cachedPart(file, label, config)) || runPart(label, config, file);
  });
  return { simVersion: SIM_VERSION, suite: name, pupils, length, runs };
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────
function cli(argv) {
  const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  const known = new Set(["--suite", "--pupils", "--length", "--out", "--part"]);
  for (let i = 0; i < argv.length; i += 2) if (!known.has(argv[i]) || argv[i + 1] === undefined || argv[i + 1].startsWith("--")) {
    throw new Error(`level-sim: unknown or incomplete argument ${argv[i]}`);
  }
  const pupils = Number(arg("pupils", "100")), length = Number(arg("length", "500"));
  const out = arg("out", null);
  if (out) mkdirSync(out, { recursive: true });
  const part = arg("part", null);
  if (part !== null && !out) throw new Error("level-sim: --part requires --out");
  const res = runSuite(arg("suite", "smoke"), { pupils, length }, { cacheDir: out, only: part === null ? null : Number(part) });
  const json = JSON.stringify(res, null, 1);
  if (part !== null) process.stdout.write(`part ${res.part + 1}/${res.parts} ${res.runs[0].label}\n`); // the part file is the output
  else if (out) writeFileSync(`${out}/${res.suite}.json`, json + "\n");
  else process.stdout.write(json + "\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { cli(process.argv.slice(2)); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(64); }
}
