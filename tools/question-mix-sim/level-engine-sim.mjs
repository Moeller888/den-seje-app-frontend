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
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  levelStep, foldLevel, toLevelRelative, orderByLevel, relativeBand,
  CELL_WIDTH, MIN_LEVEL, MAX_LEVEL, LEVEL_CANDIDATE_LIMIT,
} from "../../supabase/functions/get-next-question/level-flow.ts";
import { startBand } from "../../supabase/functions/get-next-question/server-band.ts";
import { classifyQuestion, isServableKind, INTERACTION_KINDS } from "../../supabase/functions/_shared/interaction-kinds.ts";

export const SIM_VERSION = "1.0.0";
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

function makeRow(i, { level, format = "mc", type = "short", domain, meta }) {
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
  empty: () => [],
});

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
  K: { name: "kontrol: fast evne, ingen støj", draw: (r) => ({ base: 2000 + r() * 6000 }), ability: (p) => p.base, control: true },
  T: { name: "tvillinger: alle evne 5.000", draw: () => ({ base: 5000 }), ability: (p) => p.base },
});
export const MAIN_PROFILES = ["A", "B", "C", "D", "E", "F", "G"];
const GRADES = [3, 5, 7, 9, null]; // start levels: the grade seeds + "no grade" (143)
const SESSION = 25;                // answers per session: the client's wave phase resets with each page load

// ── Engines: production (imported) and simulator-local alternatives (injection only) ───────────────
// makeFold reproduces the production rule ONLY for experiments; tests prove makeFold(PROD_PARAMS) ≡ foldLevel.
export const PROD_PARAMS = Object.freeze({ base: 150, min: 15, down: 3, power: 0.5 });
export function makeFold(params) {
  validateParams(params);
  const { base, min, down, power } = params;
  return (state, verdicts) => {
    let { level, answered } = state;
    for (const correct of verdicts) {
      const step = Math.max(min, Math.round(base / Math.pow(answered + 1, power)));
      level = correct ? Math.min(MAX_LEVEL, level + step) : Math.max(MIN_LEVEL, level - down * step);
      answered++;
    }
    return { level, answered };
  };
}
export function validateParams(p) {
  if (!p || typeof p !== "object") throw new Error("level-sim: params must be an object");
  for (const k of ["base", "min", "down", "power"]) {
    if (typeof p[k] !== "number" || !Number.isFinite(p[k]) || p[k] <= 0) throw new Error(`level-sim: invalid param ${k}`);
  }
  if (p.power > 2) throw new Error("level-sim: invalid param power");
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

function nextPhase(st, correct) { // app.js updateWavePhase, verbatim logic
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

export function runPupil({ bankSorted, profileKey, idx, seedSet, model, engine = PRODUCTION_ENGINE, length, grade, trace = false }) {
  const prof = PROFILES[profileKey];
  const pupilId = `22222222-0000-4000-8000-${String(seedOf(seedSet, profileKey, idx) % 1e12).padStart(12, "0")}`;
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
  const rec = { seed, grade, levels: new Int16Array(length), abilities: new Float32Array(length), stoppedAt: null,
    served: 0, repeats: 0, tooEasy: 0, fit: 0, tooHard: 0, outsideNear: 0, kinds: {}, correct: 0, folded: 0,
    bigDrops: 0, outOfBounds: 0, duplicates: 0, maxLevel: seed, maxGain: 0, trace: trace ? [] : null };
  const control = prof.control === true;

  for (let t = 0; t < length; t++) {
    if (t % SESSION === 0 || (prof.pauseAt && t === Math.floor(prof.pauseAt * length))) { st.phase = "challenge"; st.cc = 0; st.ci = 0; }
    if (prof.unstable && t % 10 === 0) focused = focus() < (focused ? 0.8 : 0.5); // concentration spells
    const theta = prof.ability(p, t, length);
    const level = state.level;
    if (!(Number.isInteger(level) && level >= MIN_LEVEL && level <= MAX_LEVEL)) rec.outOfBounds++;
    rec.levels[t] = level; rec.abilities[t] = theta ?? NaN;

    // 1. candidates, 2. relative bands, 3. order — the production functions.
    const cands = candidatesFor(bankSorted, served, level, rank);
    const ordered = engine.order(toLevelRelative(cands, level), st.phase, null);
    let q = ordered.length > 0 ? ordered[0] : null;
    let repeat = null;
    if (!q) {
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
    else correct = u < pCorrect(model, theta, item.difficulty_level, item.guess, prof.unstable && !focused ? 0.35 : 0);
    if (correct) rec.correct++;

    // Served-question fit to the pupil (θ75 = the design target level).
    if (theta !== null) {
      const tgt = theta - model.target75;
      const off = (item.difficulty_level - tgt) / CELL_WIDTH;
      if (off < -1) rec.tooEasy++; else if (off > 1) rec.tooHard++; else rec.fit++;
    }
    if (Math.abs(item.difficulty_level - level) > CELL_WIDTH * 1.5) rec.outsideNear++;
    rec.kinds[item.kind] = (rec.kinds[item.kind] ?? 0) + 1;
    rec.served++;
    if (repeat) { rec.repeats++; repeat.wasCorrect = correct; repeat.answeredAt = t; }
    else if (item.autoGraded) instances.push({ q: item, wasCorrect: correct, answeredAt: t });

    // Fold: only first, auto-graded, non-long verdicts (advance_student_level).
    if (!repeat && item.autoGraded && item.answer_type !== "long") {
      const before = state.level;
      state = engine.fold(state, [correct]);
      rec.folded++;
      if (before - state.level >= CELL_WIDTH) rec.bigDrops++;
    }
    if (state.level > rec.maxLevel) rec.maxLevel = state.level;
    if (state.level - seed > rec.maxGain) rec.maxGain = state.level - seed;
    nextPhase(st, correct);
    if (rec.trace) rec.trace.push({ t, level, theta, d: item.difficulty_level, kind: item.kind, correct, repeat: !!repeat });
  }
  rec.finalLevel = state.level;
  return rec;
}

// ── Metrics (pre-registered 2026-12-02, before the first large run; README-level-engine-sim.md §4) ──
const W = CELL_WIDTH;
export const METRIC_DEFS = Object.freeze({
  target: "θ75 = niveauet, hvor eleven svarer rigtigt på 75 % af 4-valgs-MC (designets mål, §6/B3). e(t) = (niveau − θ75)/celle.",
  precisionWindow: "Præcision måles over de sidste 40 % af svarene (t ≥ 0,6·L).",
  converged: "Konvergeret = første t med |e(t)| ≤ 1 celle; aldrig = ikke inden for L svar.",
  postConvOutside: "Efter konvergens: andel svar med |e| > 2 celler.",
  swing: "Udsving = standardafvigelse af niveauet (celler) i præcisionsvinduet.",
  bigDrop: "Stort fald = ét enkelt svar, der sænker niveauet ≥ 1 celle.",
  stuck: "Fastlåst = |e| > 2 celler ved sidste svar (for højt / for lavt). Kollaps = slutniveau ≤ 143, mens θ75 ≥ 1.000.",
  lag: "Tilpasning (C/D): middel |e| mens evnen ændrer sig; genfinding = svar efter ændringens slutning til |e| ≤ 1.",
  guess: "Gætter (E): slutniveau; maks. stigning over startniveau; maks. niveau efter de første 20 % svar; andel > 1.000 ved slut; andel der slutter over start.",
  selection: "For let/passende/for svær: opgavens niveau < / inden for / > θ75 ± 1 celle. Uden for nær-tier: |d − niveau| > 1,5 celle.",
});

const q = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1) + 0.5)))] : null);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sd = (xs) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) : 0; };
const r2 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 100) / 100);

export function summarise(recs, model, profileKey, length) {
  const prof = PROFILES[profileKey];
  const out = { profile: profileKey, pupils: recs.length, answers: recs.reduce((a, r) => a + r.served, 0) };
  const from = Math.floor(0.6 * length);
  const errAt = (r, t) => (r.levels[t] - (r.abilities[t] - model.target75)) / W;
  if (profileKey !== "E") {
    const window = [], bias = [], swings = [], conv = [], post = [];
    let never = 0, stuckHigh = 0, stuckLow = 0, collapsed = 0;
    for (const r of recs) {
      const n = r.levels.length;
      for (let t = from; t < n; t++) window.push(errAt(r, t));
      const w = []; for (let t = from; t < n; t++) w.push(r.levels[t] / W);
      swings.push(sd(w));
      let tc = -1; for (let t = 0; t < n; t++) if (Math.abs(errAt(r, t)) <= 1) { tc = t; break; }
      if (tc < 0) never++; else { conv.push(tc); let o = 0; for (let t = tc; t < n; t++) if (Math.abs(errAt(r, t)) > 2) o++; post.push(o / Math.max(1, n - tc)); }
      if (n > 0) { const e = errAt(r, n - 1); if (e > 2) stuckHigh++; else if (e < -2) stuckLow++; }
      if (n > 0 && r.levels[n - 1] <= 143 && r.abilities[n - 1] - model.target75 >= 1000) collapsed++;
    }
    window.sort((a, b) => a - b); conv.sort((a, b) => a - b);
    const abs = window.map(Math.abs).sort((a, b) => a - b);
    Object.assign(out, {
      absErrMedian: r2(q(abs, 0.5)), absErrP90: r2(q(abs, 0.9)),
      errP10: r2(q(window, 0.1)), errP50: r2(q(window, 0.5)), errP90: r2(q(window, 0.9)), bias: r2(mean(window)),
      convMedian: q(conv, 0.5), convP90: q(conv, 0.9), neverConverged: r2(never / recs.length),
      postConvOutside: r2(mean(post)), swingCells: r2(mean(swings)),
      stuckHigh: r2(stuckHigh / recs.length), stuckLow: r2(stuckLow / recs.length), collapsedToFloor: r2(collapsed / recs.length),
    });
    if (profileKey === "C" || profileKey === "D" || profileKey === "G") {
      const [c0, c1] = profileKey === "C" ? [0, length] : profileKey === "D" ? [Math.floor(0.2 * length), Math.floor(0.6 * length)] : [Math.floor(0.3 * length), Math.floor(0.3 * length) + 1];
      const during = [], recover = [];
      for (const r of recs) {
        for (let t = c0; t < Math.min(c1, r.levels.length); t++) during.push(Math.abs(errAt(r, t)));
        let k = -1; for (let t = c1; t < r.levels.length; t++) if (Math.abs(errAt(r, t)) <= 1) { k = t - c1; break; }
        recover.push(k < 0 ? Infinity : k);
      }
      recover.sort((a, b) => a - b);
      Object.assign(out, { lagDuringChange: r2(mean(during)), recoverMedian: q(recover, 0.5), recoverP90: q(recover, 0.9),
        neverRecovered: r2(recover.filter((x) => x === Infinity).length / recs.length) });
    }
  } else {
    const fin = recs.map((r) => r.finalLevel).sort((a, b) => a - b);
    const gain = recs.map((r) => r.maxGain).sort((a, b) => a - b);
    const late = recs.map((r) => { let m = 0; for (let t = Math.floor(0.2 * length); t < r.levels.length; t++) m = Math.max(m, r.levels[t]); return m; }).sort((a, b) => a - b);
    Object.assign(out, { finalMedian: q(fin, 0.5), finalP90: q(fin, 0.9), finalMax: fin[fin.length - 1] ?? null,
      maxGainMedian: q(gain, 0.5), maxGainP90: q(gain, 0.9), maxGainMax: gain[gain.length - 1] ?? null,
      lateMaxP90: q(late, 0.9), lateMaxMax: late[late.length - 1] ?? null,
      above1000AtEnd: r2(fin.filter((x) => x > 1000).length / recs.length),
      endAboveSeed: r2(recs.filter((r) => r.finalLevel > r.seed).length / recs.length) });
  }
  const tot = recs.reduce((a, r) => a + r.served, 0) || 1;
  const sum = (k) => recs.reduce((a, r) => a + r[k], 0);
  Object.assign(out, {
    correctRate: r2(sum("correct") / tot), tooEasy: r2(sum("tooEasy") / tot), fit: r2(sum("fit") / tot), tooHard: r2(sum("tooHard") / tot),
    outsideNear: r2(sum("outsideNear") / tot), repeats: r2(sum("repeats") / tot), bigDropsPerPupil: r2(sum("bigDrops") / recs.length),
    stoppedNoQuestions: recs.filter((r) => r.stoppedAt !== null).length, duplicates: sum("duplicates"), outOfBounds: sum("outOfBounds"),
  });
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
  if (!Object.hasOwn(BANKS, c.bank)) throw new Error(`level-sim: unknown bank ${c.bank}`);
  if (!Object.hasOwn(MODELS, c.model)) throw new Error(`level-sim: unknown model ${c.model}`);
  if (!Array.isArray(c.profiles) || c.profiles.length === 0 || !c.profiles.every((p) => Object.hasOwn(PROFILES, p))) throw new Error("level-sim: invalid profiles");
  if (typeof c.seedSet !== "string" || c.seedSet.length === 0) throw new Error("level-sim: invalid seedSet");
  if (c.params !== undefined) validateParams(c.params);
}

const bankCache = new Map();
function bankSorted(name) { if (!bankCache.has(name)) bankCache.set(name, sortedByLevel(BANKS[name]())); return bankCache.get(name); }

export function runConfig(c) {
  validateConfig(c);
  const model = { ...MODELS[c.model] };
  model.target75 = target75Offset(model);
  const engine = c.params ? { name: JSON.stringify(c.params), fold: makeFold(c.params), order: orderByLevel } : (c.engine ?? PRODUCTION_ENGINE);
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
export const ALTERNATIVES = Object.freeze({
  "prod (150/15/3×/√)": PROD_PARAMS,
  "base 120 (−20 %)": { ...PROD_PARAMS, base: 120 },
  "base 180 (+20 %)": { ...PROD_PARAMS, base: 180 },
  "min 12 (−20 %)": { ...PROD_PARAMS, min: 12 },
  "min 18 (+20 %)": { ...PROD_PARAMS, min: 18 },
  "min 30 (×2)": { ...PROD_PARAMS, min: 30 },
  "min 45 (×3)": { ...PROD_PARAMS, min: 45 },
  "ned 2,4× (−20 %)": { ...PROD_PARAMS, down: 2.4 },
  "ned 3,6× (+20 %)": { ...PROD_PARAMS, down: 3.6 },
  "aftagning n^0,4": { ...PROD_PARAMS, power: 0.4 },
  "aftagning n^0,6": { ...PROD_PARAMS, power: 0.6 },
});

export function runSuite(name, { pupils, length }) {
  const base = { pupils, length, profiles: MAIN_PROFILES, seedSet: "S1" };
  const runs = [];
  const add = (label, c) => runs.push({ label, ...runConfig({ ...base, ...c }) });
  const ALL = [...MAIN_PROFILES, "K", "T"];
  if (name === "smoke") add("smoke", { bank: "real", model: "M1", pupils: Math.min(pupils, 10), length: Math.min(length, 100), profiles: ALL });
  // Baseline: the unchanged production engine on the real bank shape AND on an inexhaustible bank.
  if (name === "baseline") for (const b of ["real", "ample"]) add(`baseline · ${b}`, { bank: b, model: "M1", withCurves: true, byStart: true, profiles: ALL });
  if (name === "models") for (const b of ["real", "ample"]) for (const m of Object.keys(MODELS)) add(`model ${m} · ${b}`, { bank: b, model: m });
  if (name === "banks") for (const b of ["real", "uniform", "sparse", "mixed", "small", "ample", "empty"]) add(`bank ${b}`, { bank: b, model: "M1" });
  // Sensitivity (seed set S1) and the confirmation of EVERY alternative on fresh seeds and other
  // scenarios (S2) — no alternative is picked before the holdout runs, so nothing is tuned to S1.
  if (name === "sensitivity") for (const [label, params] of Object.entries(ALTERNATIVES)) for (const b of ["real", "ample"]) for (const m of ["M1", "M2"]) {
    add(`${label} · ${b} · ${m}`, { bank: b, model: m, params });
  }
  if (name === "holdout") for (const [label, params] of Object.entries(ALTERNATIVES)) for (const [b, m] of [["uniform", "M3"], ["ample", "M4"], ["sparse", "M1"]]) {
    add(`${label} · ${b} · ${m} · S2`, { bank: b, model: m, params, seedSet: "S2" });
  }
  if (runs.length === 0) throw new Error(`level-sim: unknown suite ${name}`);
  return { simVersion: SIM_VERSION, suite: name, pupils, length, runs };
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────
function cli(argv) {
  const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
  const known = new Set(["--suite", "--pupils", "--length", "--out"]);
  for (let i = 0; i < argv.length; i += 2) if (!known.has(argv[i]) || argv[i + 1] === undefined || argv[i + 1].startsWith("--")) {
    throw new Error(`level-sim: unknown or incomplete argument ${argv[i]}`);
  }
  const pupils = Number(arg("pupils", "100")), length = Number(arg("length", "500"));
  const res = runSuite(arg("suite", "smoke"), { pupils, length });
  const json = JSON.stringify(res, null, 1);
  const out = arg("out", null);
  if (out) { mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${res.suite}.json`, json + "\n"); }
  else process.stdout.write(json + "\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { cli(process.argv.slice(2)); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(64); }
}
