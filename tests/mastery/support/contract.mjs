// Kontrakten for mestringsfolden (mestringsspecifikation v0.2, D-277). Kun data og formkontrol: INGEN motor.
// Testsuiten afprøver en fold, som endnu ikke findes. Alle tal er pilotparametre (E8 afventer).
import assert from "node:assert/strict";

export const STATES = ["ikke_påvist", "formodet_kendt", "øver", "klaret_i_dag", "mestret", "genopfrisk"];
export const CONFIDENCE = ["ingen", "lav", "middel", "høj"];
export const EXCLUSION_CODES = [
  "assisteret", "hints_ukendt", "ugyldig_opgave", "delvis", "ikke_bedømt", "ukendt_mode", "dublet", "samme_opgave",
  "ingen_tid", "ukendt_version", "gættelig_form", "holdt_tilbage", "andet_mål", "fremtidig", "dublet_konflikt", "ugyldig_post",
];
export const INSUFFICIENCY_CODES = [
  "ingen_evidens", "kun_øvelse", "kun_assisteret", "kun_gættelige", "for_få_opgaver", "mangler_forsinkelse",
  "mangler_dækning", "ugyldige_opgaver",
];

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export const PILOT = Object.freeze({
  version: "pilot-0.2",
  P_DELAY: 20 * HOUR,
  P_MIN_DISTINCT_ITEMS: 2,
  P_STRONG_GUESS: 0.05,
  P_SET_GUESS_MAX: 0.01,
  P_DIAG_ITEMS: 2,
  P_SAME_ITEM_WINDOW: 7 * DAY,
  P_REVIEW_INTERVALS: Object.freeze([7 * DAY, 30 * DAY, 90 * DAY]),
  P_REVIEW_SHRINK: 0.5,
  P_OVERDUE: 14 * DAY,
  P_RETENTION_HIGH: 7 * DAY,
  P_STABILITY_WINDOW: 3,
  P_REFRESH_FAILS: 2,
  P_HELP_FAILS: 3,
  P_GUESSER_MAX: 0.01,
});

// Fast starttidspunkt uden for skift mellem sommer- og vintertid.
const T0 = Date.parse("2026-06-01T08:00:00.000Z");
/** Tidspunkt: dag `day` + `hour` timer efter kl. 08:00Z på dag 0. */
export const at = (day, hour = 0) => new Date(T0 + day * DAY + hour * HOUR).toISOString();

export const OBJECTIVE = Object.freeze({
  objective_id: "test_maal", critical_subgoals: Object.freeze(["A", "B"]), mapping_version: "v1",
});

const item = (subgoal_id, evidence_kind, guess_ceiling_partial, extra = {}) => Object.freeze({
  subgoal_id, evidence_kind, guess_ceiling_partial, form: evidence_kind === "genkendelse" ? "mc" : "kort_svar",
  difficulty_tier: "kerne", transfer_distance: "ingen", ...extra,
});
/** Syntetisk opgavebank: s* er stærke (svære at gætte), m* er multiple choice, a* er anvendelse. */
export const BANK = Object.freeze({
  s1: item("A", "genkaldelse", 0.01), s2: item("B", "genkaldelse", 0.01), s3: item("A", "genkaldelse", 0.01),
  s4: item("B", "genkaldelse", 0.01), s5: item("A", "genkaldelse", 0.01), s6: item("B", "genkaldelse", 0.01),
  m1: item("A", "genkendelse", 0.5), m2: item("B", "genkendelse", 0.5), m3: item("A", "genkendelse", 0.5),
  m4: item("B", "genkendelse", 0.5), m5: item("A", "genkendelse", 0.5), m6: item("B", "genkendelse", 0.5),
  a1: item("B", "anvendelse", 0.02, { transfer_distance: "nær" }),
  a2: item("A", "anvendelse", 0.02, { transfer_distance: "mellem" }),
  tf1: item("A", "genkendelse", 0.5, { form: "sandt_falsk" }),
  tf2: item("B", "genkendelse", 0.5, { form: "sandt_falsk" }),
  mp3: item("A", "struktur", 0.5, { form: "match_par", pair_count: 3 }),
});

/** Én evidenspost. `ok`: true = korrekt, false = forkert, ellers en outcome-tekst. */
export function attempt(q, day, hour, ok = true, extra = {}) {
  const base = BANK[q];
  if (!base) throw new Error(`ukendt opgave i banken: ${q}`);
  return {
    attempt_id: `${q}@${day}+${hour}`, objective_id: OBJECTIVE.objective_id,
    question_id: `q-${q}`, question_hash: `hash-${q}`, variant_group: null, ...base,
    mode: "check", hints_used: 0, outcome: ok === true ? "correct" : ok === false ? "incorrect" : ok,
    item_valid: true, derived: false, held_out: false, misconception_type: null, answered_at: at(day, hour),
    presented_interval_ms: 15_000, ...extra,
  };
}

export function input(attempts = [], extra = {}) {
  return {
    objective: OBJECTIVE, attempts, exposures: [], teacher_judgements: [], item_flag_changes: [], grading_corrections: [],
    ...extra,
  };
}

export function deepFreeze(v) {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

/** Formkontrol af et resultat. Kaster AssertionError ved brud på outputkontrakten. */
export function assertResultShape(r) {
  assert.ok(r && typeof r === "object", "resultatet skal være et objekt");
  if (r.error !== undefined) {
    assert.equal(typeof r.error, "string");
    return r;
  }
  assert.ok(STATES.includes(r.state), `ukendt tilstand: ${r.state}`);
  assert.ok(CONFIDENCE.includes(r.confidence), `ukendt sikkerhed: ${r.confidence}`);
  for (const k of ["flags", "counted_evidence", "excluded", "insufficiency", "transitions"]) {
    assert.ok(Array.isArray(r[k]), `${k} skal være en liste`);
  }
  for (const e of r.excluded) assert.ok(EXCLUSION_CODES.includes(e?.code), `ukendt udelukkelseskode: ${e?.code}`);
  for (const c of r.insufficiency) assert.ok(INSUFFICIENCY_CODES.includes(c), `ukendt utilstrækkelighedskode: ${c}`);
  for (const t of r.transitions) {
    assert.ok(STATES.includes(t.from) && STATES.includes(t.to), "overgang med ukendt tilstand");
    assert.ok(typeof t.explanation === "string" && t.explanation.length > 0, "overgang uden forklaring");
  }
  assert.ok(r.attributes && typeof r.attributes === "object", "attributes mangler");
  assert.ok(r.next_due === null || Number.isFinite(Date.parse(r.next_due)), "next_due skal være tid eller null");
  assert.equal(typeof r.params_version, "string");
  for (const k of ["score", "grade", "level", "karakter", "niveau"]) assert.ok(!(k in r), `resultatet må ikke indeholde ${k}`);
  return r;
}

/** Kører folden på frosne input (en fold, der muterer, fejler) og kontrollerer outputformen. */
export function run(fold, inp, now, params = PILOT) {
  return assertResultShape(fold(deepFreeze(structuredClone(inp)), params, now));
}

/** Seedet generator (mulberry32). Testene bruger aldrig Math.random. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
