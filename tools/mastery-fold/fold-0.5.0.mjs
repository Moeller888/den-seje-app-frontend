// Mestringsfolden for D-277 (mestringsspecifikation v0.2). FASE 0.4, E28: isoleret motor.
//
// En ren, deterministisk funktion: foldMastery(input, params, now) -> resultat.
// - Ingen I/O, intet netværk, ingen database, ingen implicit systemtid (kun `now`), ingen tilfældighed.
// - Læser aldrig arbejdsniveau, XP, mønter, streaks, avatar eller spilprogression.
// - Alle tærskler læses fra `params` (versioneret). Tallene er pilotparametre og hypoteser (E8 afventer).
// - Importeres ikke af appen. Ingen afhængigheder.
//
// Tolkninger af huller i specifikationen er markeret "TOLKNING" og står i fase-0.4-rapporten.
//
// mastery-fold-0.4.0 (K8c, F02). Byteidentisk kopi af mastery-fold-0.3.0 (fold.mjs, historisk fastlåst og uændret)
// bortset fra præcis disse fire ændringer, alle markeret "F02 (0.4.0)":
//   1. ENGINE_VERSION.
//   2. masteryMet: hver kritisk delkompetence skal være understøttet af mindst én stærk observation (motorens egen
//      klassifikation: gætteloft ≤ P_STRONG_GUESS) i SAMME mængde, som bærer mestringen (basis + forsinkede tjek).
//      Mængden indeholder kun gyldige, selvstændige (uden hjælp, ikke afledte), korrekte og talte poster. Kravet er
//      nødvendigt, ikke tilstrækkeligt: alle øvrige krav er uændrede. Kravet håndhæves FØR mestring registreres, så
//      mestringstidspunkt, overgange, tidligere_mestret, repetitionsplan, retention og sikkerhed kun opstår ved
//      påvist mestring. Alle regelbaserede veje til mestret går gennem masteryMet; genopfrisk → mestret bygger på
//      mængden fra den påviste mestring (counted), som er beregnet i samme fold med de aktuelle klassifikationer.
//   3. attributes.delmål_uden_stærk_evidens: de kritiske delkompetencer uden stærk observation i den relevante mængde
//      (manglende dokumentation, ikke dokumenteret manglende kompetence).
//   4. insufficiency: "mangler_dækning" også, når en kritisk delkompetence kun er dækket af svag evidens.
//
// mastery-fold-0.5.0 (F10, C2 løsning B). Byteidentisk kopi af mastery-fold-0.4.0 (fold-0.4.0.mjs, bevaret uændret)
// bortset fra præcis disse ændringer, alle markeret "F10 (0.5.0)". Kun outputtet ændres; ingen beslutning læser
// tidsfelterne (tilstand, overgange, F02, sikkerhed, repetition, nyt tjek og klassifikation er uændrede):
//   1. ENGINE_VERSION.
//   2. T1 attributes.senest_korrekte_observation (NY): seneste gyldige, korrekte faglige observation. Opdateres af
//      rollerne tjek (check, review), anvendelse (application) og diagnostik. Samme beregning som 0.4.0's
//      senest_korrekte_evidens. Ikke dokumentation for selvstændig mestring.
//   3. T2 attributes.senest_korrekte_evidens (BETYDNING ÆNDRET): seneste gyldige, korrekte, selvstændige og
//      mestringsunderstøttende observation = rollen tjek (mode check eller review; evidence_kind er uden betydning).
//      Diagnostik, anvendelse (mode application: kun transfer, §6.9), øvelse, afledte og udelukkede poster (hjælp,
//      ugyldig, tvetydig, delvis, fremtidig, samme opgave) opdaterer ikke T2. Opgjort med de aktuelle klassifikationer.
//   4. T3 attributes.senest_påvist_mestring (NY): tidspunktet for den seneste regelbaserede overgang til mestret
//      (første mestring og genvundet mestring efter genopfrisk, når mængden er regelbaseret). Lærervurdering tæller
//      ikke. Et korrekt svar under mestret ændrer den ikke. Bevares, når mestringen senere går tabt; null, hvis
//      mestring aldrig er påvist.
//   5. attributes.evidens_alder_dage beregnes ud fra T2 og `now` (samme enhed og afrunding); null, når T2 er null.

export const ENGINE_VERSION = "mastery-fold-0.5.0";

const STATES = ["ikke_påvist", "formodet_kendt", "øver", "klaret_i_dag", "mestret", "genopfrisk"];
const CONF = ["ingen", "lav", "middel", "høj"];
const MODES = new Set(["diagnostic", "practice", "check", "review", "application", "quiz_v1"]);
const OUTCOMES = new Set(["correct", "incorrect", "partial", "ungraded"]);
const TRANSFER_RANK = { nej: 0, nær: 1, mellem: 2 };
// Koder, der betyder, at posten slet ikke hører til målets forløb (indgår ikke i "evidens findes").
const OUTSIDE = new Set(["ugyldig_post", "dublet", "dublet_konflikt", "andet_mål", "holdt_tilbage", "fremtidig"]);
const ITEM_CODES = new Set(["ugyldig_opgave", "ukendt_version", "gættelig_form"]);

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => typeof v === "string" && v.length > 0;
const arr = (v) => (Array.isArray(v) ? v : []);
const iso = (t) => new Date(t).toISOString();
const round1 = (x) => Math.round(x * 10) / 10;

function parseTime(v) {
  if (!str(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** Stabil serialisering (sorterede nøgler) til dubletkontrol. */
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  if (v === undefined) return "u";
  if (typeof v === "number" && !Number.isFinite(v)) return `n:${String(v)}`;
  return JSON.stringify(v);
}

const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ------------------------------------------------------------------------------------------- Parametre

const REQUIRED_NUMBERS = [
  "P_DELAY", "P_MIN_DISTINCT_ITEMS", "P_STRONG_GUESS", "P_SET_GUESS_MAX", "P_DIAG_ITEMS", "P_SAME_ITEM_WINDOW",
  "P_REVIEW_SHRINK", "P_OVERDUE", "P_RETENTION_HIGH", "P_STABILITY_WINDOW", "P_REFRESH_FAILS", "P_HELP_FAILS",
];

/** Læser og validerer parametrene. Valgfrie udvidelser (FASE 0.4) har standardværdier, der giver pilotreglen. */
export function readParams(p) {
  if (!isObj(p) || !str(p.version)) return null;
  for (const k of REQUIRED_NUMBERS) if (typeof p[k] !== "number" || !Number.isFinite(p[k]) || p[k] < 0) return null;
  const iv = p.P_REVIEW_INTERVALS;
  if (!Array.isArray(iv) || iv.length === 0 || !iv.every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)) return null;
  const delayed = p.P_DELAYED_CHECKS ?? 1;
  if (!Number.isInteger(delayed) || delayed < 1 || delayed > 5) return null;
  const reqStrong = p.P_DELAYED_REQUIRE_STRONG ?? false;
  const waiver = p.P_DELAYED_STRONG_WAIVER ?? false;
  if (typeof reqStrong !== "boolean" || typeof waiver !== "boolean") return null;
  // FASE 0.5 (hypoteser, ingen er godkendt; standardværdierne giver pilotreglen uændret):
  const repeatFail = p.P_REPEAT_FAIL_COUNTS ?? false; // forkert tjek på en genbrugt opgave er gyldig negativ evidens
  const strict = p.P_RETENTION_STRICT ?? false; // et forsinket tjek skal være første besvarelse i målet efter pausen
  const quality = p.P_DELAYED_QUALITY_WAIVER ?? false; // antal forsinkede tjek afhænger af basisevidensens kvalitet
  const spacing = p.P_DELAYED_MIN_SPACING ?? p.P_DELAY; // mindste afstand mellem to forsinkede tjek
  const confModel = p.P_CONFIDENCE_MODEL ?? "v1";
  if (![repeatFail, strict, quality].every((x) => typeof x === "boolean")) return null;
  if (typeof spacing !== "number" || !Number.isFinite(spacing) || spacing < p.P_DELAY) return null;
  if (confModel !== "v1" && confModel !== "v2") return null;
  if (quality && waiver) return null; // to differentierede regler på én gang er tvetydigt
  // FASE 0.6 (hypoteser, standard fra):
  const dedup = p.P_REPEAT_FAIL_DEDUP ?? false; // samme fejl på samme opgave igen er ikke en ny, uafhængig observation
  const recentWin = p.P_MASTERY_RECENT_WINDOW ?? 0; // 0 = fra. Ellers: antal seneste gyldige tjek, der skal vurderes
  const recentMin = p.P_MASTERY_RECENT_MIN ?? 0; // mindste andel korrekte blandt dem, før mestring kan opnås
  if (typeof dedup !== "boolean" || (dedup && !repeatFail)) return null; // dedup giver kun mening med P_REPEAT_FAIL_COUNTS
  if (!Number.isInteger(recentWin) || recentWin < 0 || recentWin > 50) return null;
  if (typeof recentMin !== "number" || !Number.isFinite(recentMin) || recentMin < 0 || recentMin > 1) return null;
  return {
    ...p, P_REVIEW_INTERVALS: [...iv].sort((a, b) => a - b),
    P_DELAYED_CHECKS: delayed, P_DELAYED_REQUIRE_STRONG: reqStrong, P_DELAYED_STRONG_WAIVER: waiver,
    P_REPEAT_FAIL_COUNTS: repeatFail, P_RETENTION_STRICT: strict, P_DELAYED_QUALITY_WAIVER: quality,
    P_DELAYED_MIN_SPACING: spacing, P_CONFIDENCE_MODEL: confModel,
    P_REPEAT_FAIL_DEDUP: dedup, P_MASTERY_RECENT_WINDOW: recentWin, P_MASTERY_RECENT_MIN: recentMin,
  };
}

// --------------------------------------------------------------------------------------- Normalisering

/**
 * Klassificerer én post. Returnerer { code } (udelukket uden tid), eller { rec, code? }.
 * En post med `code` og `rec` er udelukket som evidens, men er stadig aktivitet (fx hjælp) eller "set" (samme opgave).
 */
function classify(x, ctx) {
  const { objectiveId, nowT, corrections, ambiguous } = ctx;
  if (x.objective_id !== objectiveId) return { code: "andet_mål" };
  if (x.held_out === true) return { code: "holdt_tilbage" };
  if (x.held_out !== undefined && x.held_out !== null && x.held_out !== false) return { code: "ugyldig_post" };
  if (x.derived !== undefined && x.derived !== null && typeof x.derived !== "boolean") return { code: "ugyldig_post" };
  const t = parseTime(x.answered_at);
  if (t === null) return { code: "ingen_tid" };
  if (t > nowT) return { code: "fremtidig" };
  if (!MODES.has(x.mode)) return { code: "ukendt_mode" };
  if (!str(x.question_hash)) return { code: "ukendt_version" };

  const g = typeof x.guess_ceiling_partial === "number" && x.guess_ceiling_partial >= 0 && x.guess_ceiling_partial <= 1
    ? x.guess_ceiling_partial : 1; // R10: ukendt gætteloft = 1,0
  const outcome = corrections.get(x.attempt_id)?.outcome ?? x.outcome;
  const rec = {
    id: x.attempt_id, t, mode: x.mode, hash: x.question_hash,
    key: str(x.variant_group) ? `v:${x.variant_group}` : `h:${x.question_hash}`,
    correct: outcome === "correct", g, strong: false,
    subgoal: str(x.subgoal_id) ? x.subgoal_id : null,
    kind: str(x.evidence_kind) ? x.evidence_kind : null,
    transfer: x.transfer_distance === "nær" || x.transfer_distance === "mellem" ? x.transfer_distance : "ingen",
    tier: ["basis", "kerne", "udvidet"].includes(x.difficulty_tier) ? x.difficulty_tier : null,
    misconception: str(x.misconception_type) ? x.misconception_type : null,
    derived: x.derived === true, hints: x.hints_used,
  };
  rec.strong = rec.g <= ctx.P.P_STRONG_GUESS;

  if (x.item_valid !== true || ambiguous.get(x.question_hash) === true) return { rec, code: "ugyldig_opgave" };
  if (outcome === "partial") return { rec, code: "delvis" };
  if (outcome === "ungraded") return { rec, code: "ikke_bedømt" };
  if (outcome !== "correct" && outcome !== "incorrect") return { code: "ugyldig_post" };
  const h = x.hints_used;
  if (h === null || h === undefined) return { rec, code: "hints_ukendt" };
  if (!Number.isInteger(h) || h < 0) return { code: "ugyldig_post" };
  if (h > 0) return { rec, code: "assisteret" };
  const guessable = x.form === "sandt_falsk" || (x.form === "match_par" && !(Number.isInteger(x.pair_count) && x.pair_count > 3));
  if (guessable && x.mode !== "practice") return { rec, code: "gættelig_form" };
  return { rec };
}

/** Rolle for en post uden udelukkelseskode. */
function roleOf(rec) {
  if (rec.mode === "practice") return "øvelse";
  if (rec.derived || rec.mode === "quiz_v1") return "afledt";
  if (rec.mode === "diagnostic") return "diagnostik";
  if (rec.mode === "application") return "anvendelse";
  return "tjek"; // check og review
}

// ------------------------------------------------------------------------------------------- Forklaringer

const TEXT = {
  øver: "Eleven er i gang med at arbejde med målet.",
  øver_hjælp: "Eleven arbejder med målet med hjælp. Svar med hjælp tæller ikke som mestring.",
  klaret_i_dag: (n) => `Eleven klarede ${n} forskellige opgaver uden hjælp, heraf mindst én, der er svær at gætte.`,
  formodet_kendt: "Diagnostikken tyder på, at eleven allerede kender stoffet. Det skal bekræftes senere med en ny opgave.",
  mestret: (h) => `Eleven klarede også en ny opgave mindst ${h} timer senere. Kravene til mestring er opfyldt.`,
  tilbage_øver: "Et senere tjek var forkert. Eleven øver videre, før kriteriet prøves igen.",
  genopfrisk: "En repetition var forkert. Det er tid til at genopfriske stoffet. Den tidligere mestring står i historikken.",
  genopfrisk_mestret: "Eleven klarede en ny repetition. Mestringen er bekræftet igen, og næste repetition kommer lidt tidligere.",
  genopfrisk_øver: "Flere repetitioner i træk var forkerte. Eleven øver stoffet igen.",
  lærer: (reason) => `Lærervurdering${str(reason) ? `: ${reason}` : "."}`,
};
const STATUS_TEXT = {
  ikke_påvist: "Ikke påvist endnu.",
  formodet_kendt: TEXT.formodet_kendt,
  øver: TEXT.øver,
  klaret_i_dag: "Eleven har klaret målet i én omgang. Et tjek på en senere dag mangler.",
  mestret: "Målet er mestret.",
  genopfrisk: TEXT.genopfrisk,
};

// ---------------------------------------------------------------------------------------------- Folden

export function foldMastery(input, params, now) {
  const objective = isObj(input) ? input.objective : null;
  if (!isObj(objective) || !str(objective.objective_id)) return { error: "mangler_mål" };
  const P = readParams(params);
  if (!P) return { error: "ugyldige_parametre" };
  const nowT = parseTime(now);
  if (nowT === null) return { error: "ugyldig_tid" };

  const critical = [...new Set(arr(objective.critical_subgoals).filter(str))].sort(byStr);
  const excluded = [];

  // Rettelser (R8): den seneste rettelse til og med `now` gælder.
  const corrections = new Map();
  for (const c of arr(input.grading_corrections)) {
    if (!isObj(c) || !str(c.attempt_id) || !OUTCOMES.has(c.outcome)) continue;
    const t = parseTime(c.at);
    if (t === null || t > nowT) continue;
    const prev = corrections.get(c.attempt_id);
    if (!prev || t > prev.t || (t === prev.t && c.outcome > prev.outcome)) corrections.set(c.attempt_id, { t, outcome: c.outcome });
  }
  // Tvetydighedsmarkeringer (A20): status til og med `now`. Ved samme tidspunkt vinder "tvetydig".
  const flagState = new Map();
  for (const f of arr(input.item_flag_changes)) {
    if (!isObj(f) || !str(f.question_hash) || typeof f.ambiguous !== "boolean") continue;
    const t = parseTime(f.at);
    if (t === null || t > nowT) continue;
    const prev = flagState.get(f.question_hash);
    if (!prev || t > prev.t || (t === prev.t && f.ambiguous)) flagState.set(f.question_hash, { t, v: f.ambiguous });
  }
  const ambiguous = new Map([...flagState].map(([k, v]) => [k, v.v]));

  // Dubletter (R7): samme id og samme indhold tælles én gang; samme id med forskelligt indhold bruges slet ikke.
  const groups = new Map();
  for (const x of arr(input.attempts)) {
    if (!isObj(x) || !str(x.attempt_id)) {
      excluded.push({ attempt_id: isObj(x) && typeof x.attempt_id === "string" ? x.attempt_id : null, code: "ugyldig_post" });
      continue;
    }
    const c = canon(x);
    const g = groups.get(x.attempt_id);
    if (!g) groups.set(x.attempt_id, { c, x, n: 1, conflict: false });
    else {
      g.n++;
      if (g.c !== c) g.conflict = true;
    }
  }
  const ctx = { objectiveId: objective.objective_id, nowT, corrections, ambiguous, P };
  const recs = [];
  const roles = new Map();
  for (const [id, g] of groups) {
    if (g.conflict) {
      for (let i = 0; i < g.n; i++) excluded.push({ attempt_id: id, code: "dublet_konflikt" });
      continue;
    }
    for (let i = 1; i < g.n; i++) excluded.push({ attempt_id: id, code: "dublet" });
    const r = classify(g.x, ctx);
    if (r.code) excluded.push({ attempt_id: id, code: r.code });
    if (r.rec) {
      r.rec.code = r.code ?? null;
      recs.push(r.rec);
    }
  }

  // Tidslinje: faglig kronologi (answered_at), uafhængig af modtagelsesrækkefølge. Tie-break: type, derefter id.
  const events = [];
  for (const e of arr(input.exposures)) {
    const t = isObj(e) ? parseTime(e.at) : null;
    if (t !== null && t <= nowT) events.push({ t, o: 0, id: "", kind: "exposure" });
  }
  for (const r of recs) events.push({ t: r.t, o: 1, id: r.id, kind: "post", rec: r });
  for (const j of arr(input.teacher_judgements)) {
    const t = isObj(j) ? parseTime(j.at) : null;
    if (t === null || t > nowT || !STATES.includes(j.state)) continue;
    events.push({ t, o: 2, id: canon([j.state, j.reason ?? null]), kind: "teacher", state: j.state, reason: j.reason });
  }
  events.sort((a, b) => a.t - b.t || a.o - b.o || byStr(a.id, b.id));

  // ------------------------------------------------------------------------------------------ Tilstand
  let state = "ikke_påvist";
  const transitions = [];
  const move = (to, t, id, explanation) => {
    if (to === state) return;
    transitions.push({ at: iso(t), from: state, to, attempt_id: id ?? null, explanation });
    state = to;
  };

  let lastActivity = -Infinity; // R3: eksponering, øvelse, hjælp, diagnostik
  let reachedAt = null; // tidspunkt for klaret_i_dag / formodet_kendt
  let streak = new Map(); // nøgle -> første korrekte tjek siden seneste forkerte gyldige tjek
  let diagSet = new Map(); // korrekte, ikke-afledte diagnostiske svar
  let derivedSet = new Map();
  let viaDiag = false;
  let delayed = [];
  let counted = []; // mængden, der bar den seneste mestring efter reglen
  let failing = []; // forkerte repetitioner i genopfrisk
  let support = [];
  let masteredAt = null, interval = null, nextDue = null, failedKey = null, refreshFails = 0;
  let masteryByRule = false, everMastered = false, teacherActive = false;
  let retentionMs = null;
  let transfer = "nej";
  const activeMisc = new Set();
  const practiceMisc = new Map();
  let helpRun = [];
  let helpFlag = false;
  const stability = [];
  const outcomes = []; // alle gyldige, selvstændige tjek (også før mestring); bruges af sikkerhedsmodel v2
  const lastSeen = new Map();
  const lastWrong = new Map(); // P_REPEAT_FAIL_DEDUP: var seneste besvarelse af opgaven forkert?
  let lastAnswer = -Infinity, answerAnchor = -Infinity; // P_RETENTION_STRICT: seneste besvarelse i målet
  // §6.3: en opgave tæller højst én gang som "forskellig opgave" i hele målets historik. Den kan senere bruges
  // som repetition (retention), men aldrig igen til at nå klaret_i_dag, formodet_kendt eller et forsinket tjek.
  const everCounted = new Set();
  const countOnce = (map, rec) => {
    if (everCounted.has(rec.key)) return false;
    everCounted.add(rec.key);
    map.set(rec.key, rec);
    return true;
  };
  let latestEvidenceT = null;
  let ruleMasteryT = null; // F10 (0.5.0): T3

  const resetProgress = () => {
    streak = new Map();
    delayed = [];
    diagSet = new Map();
    viaDiag = false;
    reachedAt = null;
  };
  const enterMastered = (t, id, list, text, byRule) => {
    counted = list;
    support = [];
    masteredAt = t;
    interval = interval === null ? P.P_REVIEW_INTERVALS[0] : interval;
    nextDue = t + interval;
    masteryByRule = byRule;
    if (byRule) ruleMasteryT = t; // F10 (0.5.0)
    everMastered = true;
    failedKey = null;
    refreshFails = 0;
    move("mestret", t, id, text);
  };
  const clearHelp = () => {
    helpRun = [];
    helpFlag = false;
  };
  const noteMisc = (rec) => {
    if (!rec.misconception) return;
    if (rec.correct) {
      activeMisc.delete(rec.misconception);
      practiceMisc.delete(rec.misconception);
    } else if (rec.mode === "practice") {
      const n = (practiceMisc.get(rec.misconception) ?? 0) + 1;
      practiceMisc.set(rec.misconception, n);
      if (n >= 2) activeMisc.add(rec.misconception);
    } else activeMisc.add(rec.misconception);
  };

  /** Basismængden for et forsinket tjek: diagnostikken (hvis ruten er formodet_kendt) og den aktuelle række. */
  const baseMap = () => {
    const m = new Map(viaDiag ? diagSet : []);
    for (const [k, r] of streak) if (!m.has(k)) m.set(k, r);
    return m;
  };
  /** Mestringskravene for en mængde (§5.1, §6.2, §6.5, §6.7, §5.2). */
  const masteryMet = (base, list) => {
    if (base.size < P.P_MIN_DISTINCT_ITEMS) return false;
    if (activeMisc.size > 0) return false;
    if (!list.some((r) => r.strong)) return false;
    if (list.reduce((p, r) => p * r.g, 1) > P.P_SET_GUESS_MAX) return false;
    const subs = new Set(list.map((r) => r.subgoal));
    if (!critical.every((s) => subs.has(s))) return false;
    // F02 (0.4.0): mindst én stærk observation pr. kritisk delkompetence i den mestringsbærende mængde.
    if (!critical.every((s) => list.some((r) => r.subgoal === s && r.strong))) return false;
    if (list.some((r) => r.tier !== null) && !list.some((r) => r.tier === "kerne" || r.tier === "udvidet")) return false;
    return true;
  };
  /**
   * P_DELAYED_QUALITY_WAIVER (konfiguration G, hypotese): kvaliteten af basisevidensen afgør antallet af forsinkede tjek.
   * Høj kvalitet (≥ 2 forskellige stærke opgaver og variation: ≥ 2 delmål eller ≥ 2 evidenstyper) + stærkt første
   * forsinkede tjek: 1. Middel (én af delene): P_DELAYED_CHECKS. Lav (ingen): P_DELAYED_CHECKS + 1 (højst 5).
   */
  const neededByQuality = (base, firstDelayed) => {
    const vals = [...base.values()];
    const strongItems = new Set(vals.filter((r) => r.strong).map((r) => r.key)).size >= 2;
    const variation = new Set(vals.map((r) => r.subgoal).filter(Boolean)).size >= 2 || new Set(vals.map((r) => r.kind).filter(Boolean)).size >= 2;
    const q = (strongItems ? 1 : 0) + (variation ? 1 : 0);
    if (q === 2 && firstDelayed.strong) return 1;
    return q === 0 ? Math.min(5, P.P_DELAYED_CHECKS + 1) : P.P_DELAYED_CHECKS;
  };
  /** Forsøger at bruge et korrekt tjek som forsinket tjek. Returnerer true, hvis det blev brugt. */
  const tryDelayed = (rec) => {
    if (activeMisc.size > 0 || reachedAt === null) return false;
    const anchor = Math.max(reachedAt, lastActivity, delayed.length ? delayed.at(-1).t : -Infinity, P.P_RETENTION_STRICT ? answerAnchor : -Infinity);
    if (rec.t - anchor < P.P_DELAY) return false;
    if (delayed.length && rec.t - delayed.at(-1).t < P.P_DELAYED_MIN_SPACING) return false;
    const base = baseMap();
    if (everCounted.has(rec.key)) return false;
    if (P.P_DELAYED_REQUIRE_STRONG && !rec.strong) return false;
    everCounted.add(rec.key);
    delayed.push(rec);
    const needed = P.P_DELAYED_QUALITY_WAIVER ? neededByQuality(base, delayed[0])
      : P.P_DELAYED_STRONG_WAIVER && delayed[0].strong ? 1 : P.P_DELAYED_CHECKS;
    if (delayed.length < needed) return true;
    const list = [...base.values(), ...delayed].sort((a, b) => a.t - b.t || byStr(a.id, b.id));
    // P_MASTERY_RECENT_WINDOW (hypotese, FASE 0.6, DEL 9): mestring kræver også, at de seneste gyldige tjek i HELE
    // historikken ikke modsiger vurderingen. Vinduet glider, så gamle fejl forsvinder, når der kommer nye korrekte svar.
    if (P.P_MASTERY_RECENT_WINDOW > 0) {
      const recent = outcomes.slice(-P.P_MASTERY_RECENT_WINDOW);
      if (recent.filter((r) => r.correct).length < P.P_MASTERY_RECENT_MIN * recent.length) return true;
    }
    if (masteryMet(base, list)) enterMastered(rec.t, rec.id, list, TEXT.mestret(round1(P.P_DELAY / 3_600_000)), true);
    return true;
  };

  for (const ev of events) {
    if (ev.kind === "exposure") {
      lastActivity = Math.max(lastActivity, ev.t);
      continue;
    }
    if (ev.kind === "teacher") {
      const from = state;
      move(ev.state, ev.t, null, TEXT.lærer(ev.reason));
      if (from === ev.state) continue;
      teacherActive = true;
      if (ev.state === "mestret") enterMastered(ev.t, null, [], TEXT.lærer(ev.reason), false);
      else if (ev.state === "klaret_i_dag" || ev.state === "formodet_kendt") {
        reachedAt = ev.t;
        delayed = [];
      } else if (ev.state === "genopfrisk") {
        interval = (interval ?? P.P_REVIEW_INTERVALS[0]) * P.P_REVIEW_SHRINK;
        nextDue = ev.t;
        refreshFails = 0;
        failedKey = null;
      }
      continue;
    }

    const rec = ev.rec;
    // P_RETENTION_STRICT: enhver besvarelse i målet (også en udelukket, fordi eleven så opgaven og feedback) er
    // faglig aktivitet. Et forsinket tjek tæller kun, hvis det er den første besvarelse efter pausen.
    answerAnchor = lastAnswer;
    lastAnswer = Math.max(lastAnswer, rec.t);
    const role = rec.code ? null : roleOf(rec);
    // Samme opgave (§6.3): set inden for P_SAME_ITEM_WINDOW tæller ikke igen.
    const seen = lastSeen.get(rec.key);
    lastSeen.set(rec.key, rec.t);
    const wrongBefore = lastWrong.get(rec.key) === true;
    if (role) lastWrong.set(rec.key, !rec.correct);
    // P_REPEAT_FAIL_COUNTS: genkendelse kan kun puste et KORREKT svar op. Et forkert tjek på en kendt opgave er
    // modstridende evidens og udelukkes ikke (hypotese; spec §6.3 omtaler kun korrekte svar).
    // P_REPEAT_FAIL_DEDUP (mulighed D, FASE 0.6): et forkert svar efter et forkert svar på SAMME opgave i vinduet er ikke
    // en ny, uafhængig observation og udelukkes som samme_opgave. Et forkert svar efter et korrekt tæller fortsat.
    const repeatFail = P.P_REPEAT_FAIL_COUNTS && role === "tjek" && !rec.correct && !(P.P_REPEAT_FAIL_DEDUP && wrongBefore);
    if (role && role !== "øvelse" && !repeatFail && seen !== undefined && rec.t - seen < P.P_SAME_ITEM_WINDOW) {
      excluded.push({ attempt_id: rec.id, code: "samme_opgave" });
      rec.code = "samme_opgave";
      continue;
    }

    if (rec.code) {
      // Udelukket som evidens. Hjælp (og ukendt hjælp, TOLKNING) er aktivitet og nulstiller forsinkelsesuret.
      if (rec.code === "assisteret" || rec.code === "hints_ukendt") {
        lastActivity = Math.max(lastActivity, rec.t);
        if (state === "ikke_påvist") move("øver", rec.t, rec.id, TEXT.øver_hjælp);
        if (rec.mode === "practice" && !rec.correct) {
          helpRun = [...helpRun.filter((x) => rec.t - x <= P.P_DELAY), rec.t];
          if (helpRun.length >= P.P_HELP_FAILS) helpFlag = true;
        }
      }
      continue;
    }
    roles.set(rec.id, role);

    if (role === "øvelse") {
      lastActivity = Math.max(lastActivity, rec.t);
      if (state === "ikke_påvist") move("øver", rec.t, rec.id, TEXT.øver);
      noteMisc(rec);
      if (rec.correct) clearHelp();
      else {
        // TOLKNING: "én session" = fejlene ligger inden for P_DELAY af hinanden.
        helpRun = [...helpRun.filter((x) => rec.t - x <= P.P_DELAY), rec.t];
        if (helpRun.length >= P.P_HELP_FAILS) helpFlag = true;
      }
      continue;
    }

    if (role === "afledt") {
      if (rec.correct && state === "ikke_påvist") {
        if (!derivedSet.has(rec.key)) derivedSet.set(rec.key, rec);
        if (derivedSet.size >= P.P_DIAG_ITEMS && [...derivedSet.values()].some((r) => r.strong) && activeMisc.size === 0) {
          viaDiag = false; // afledt evidens kan aldrig bære mestring (K8.3)
          reachedAt = rec.t;
          delayed = [];
          move("formodet_kendt", rec.t, rec.id, TEXT.formodet_kendt);
        }
      }
      continue;
    }

    if (role === "diagnostik") {
      lastActivity = Math.max(lastActivity, rec.t);
      if (!rec.correct) continue; // forkert diagnostik er aldrig negativ (A1)
      latestEvidenceT = rec.t;
      if (state === "ikke_påvist" || state === "formodet_kendt") {
        if (!diagSet.has(rec.key)) countOnce(diagSet, rec);
        if (state === "ikke_påvist" && diagSet.size >= P.P_DIAG_ITEMS && [...diagSet.values()].some((r) => r.strong) && activeMisc.size === 0) {
          viaDiag = true;
          reachedAt = rec.t;
          delayed = [];
          move("formodet_kendt", rec.t, rec.id, TEXT.formodet_kendt);
        }
      }
      continue;
    }

    // Gyldig evidens: tjek, repetition eller anvendelse.
    teacherActive = false;
    noteMisc(rec);
    if (rec.correct) {
      clearHelp();
      latestEvidenceT = rec.t;
    }
    if (state === "ikke_påvist") move("øver", rec.t, rec.id, TEXT.øver);

    if (role === "anvendelse") {
      // Transfer (§6.9): kun positiv, og kun efter klaret_i_dag eller mestret. En fejl sænker intet (R12).
      if (rec.correct && (state === "mestret" || state === "klaret_i_dag") && TRANSFER_RANK[rec.transfer] > TRANSFER_RANK[transfer]) {
        transfer = rec.transfer;
      }
      continue;
    }

    stability.push(rec.correct);
    if (stability.length > P.P_STABILITY_WINDOW) stability.shift();
    outcomes.push(rec);

    if (state === "øver") {
      if (!rec.correct) {
        streak = new Map();
        continue;
      }
      if (!streak.has(rec.key)) countOnce(streak, rec);
      if (streak.size >= P.P_MIN_DISTINCT_ITEMS && [...streak.values()].some((r) => r.strong) && activeMisc.size === 0) {
        reachedAt = rec.t;
        delayed = [];
        move("klaret_i_dag", rec.t, rec.id, TEXT.klaret_i_dag(streak.size));
      }
    } else if (state === "klaret_i_dag" || state === "formodet_kendt") {
      if (!rec.correct) {
        resetProgress();
        move("øver", rec.t, rec.id, TEXT.tilbage_øver);
        continue;
      }
      if (!tryDelayed(rec) && !streak.has(rec.key)) countOnce(streak, rec);
    } else if (state === "mestret") {
      if (!rec.correct) {
        failedKey = rec.key;
        interval = (interval ?? P.P_REVIEW_INTERVALS[0]) * P.P_REVIEW_SHRINK;
        nextDue = rec.t;
        refreshFails = 0;
        failing = [rec];
        move("genopfrisk", rec.t, rec.id, TEXT.genopfrisk);
        continue;
      }
      if (nextDue !== null && rec.t >= nextDue) {
        interval = P.P_REVIEW_INTERVALS.find((x) => x > interval) ?? P.P_REVIEW_INTERVALS.at(-1);
        nextDue = rec.t + interval;
      }
      if (masteredAt !== null) {
        const d = rec.t - masteredAt;
        retentionMs = retentionMs === null ? d : Math.max(retentionMs, d);
        support.push(rec);
      }
    } else if (state === "genopfrisk") {
      if (!rec.correct) {
        refreshFails++;
        failing = [...failing, rec];
        if (refreshFails >= P.P_REFRESH_FAILS) {
          resetProgress();
          counted = [];
          failing = [];
          masteryByRule = false;
          move("øver", rec.t, rec.id, TEXT.genopfrisk_øver);
        }
        continue;
      }
      if (rec.key !== failedKey) {
        // Intervallet er allerede forkortet (P_REVIEW_SHRINK) og bevares. Mængden fra mestringen bærer fortsat.
        enterMastered(rec.t, rec.id, masteryByRule ? [...counted, rec] : [rec], TEXT.genopfrisk_mestret, masteryByRule);
        failing = [];
      }
    }
  }

  // ------------------------------------------------------------------------------------------- Resultat
  const flags = [...activeMisc].sort(byStr).map((m) => `misopfattelse:${m}`);
  if (helpFlag) flags.push("brug_for_hjælp");
  const overdue = (state === "mestret" || state === "genopfrisk") && nextDue !== null && nowT > nextDue + P.P_OVERDUE;
  if (overdue) flags.push("repetition_forfalden");
  if (state === "mestret" && transfer !== "nej") flags.push("klar_til_udfordring");

  const live = recs.filter((r) => !r.code);
  const evidence = live.filter((r) => ["tjek", "anvendelse"].includes(roles.get(r.id)) || (roles.get(r.id) === "diagnostik" && r.correct) || (roles.get(r.id) === "afledt" && r.correct));
  const validCorrect = live.filter((r) => r.correct && (roles.get(r.id) === "tjek" || roles.get(r.id) === "diagnostik"));

  // Sikkerhed (§7) – adskilt fra tilstanden.
  let conf;
  if (evidence.length === 0) conf = "ingen";
  else if (state === "mestret" && masteryByRule) {
    const kinds = new Set([...counted, ...support].map((r) => r.kind).filter(Boolean));
    const retained = support.some((r) => masteredAt !== null && r.t - masteredAt >= P.P_RETENTION_HIGH);
    if (P.P_CONFIDENCE_MODEL === "v2") {
      // v2 (hypotese, FASE 0.5): "høj" kræver også ≥ 2 forskellige stærke opgaver, evidens på ≥ 3 forskellige dage og
      // ingen fejl blandt de seneste 2 × P_STABILITY_WINDOW gyldige tjek i HELE historikken (ikke kun de talte).
      const bearingAll = [...counted, ...support];
      const strongItems = new Set(bearingAll.filter((r) => r.strong).map((r) => r.key)).size;
      const days = new Set(bearingAll.map((r) => Math.floor(r.t / 86_400_000))).size;
      const recent = outcomes.slice(-2 * P.P_STABILITY_WINDOW);
      conf = retained && kinds.size >= 2 && strongItems >= 2 && days >= 3 && recent.every((r) => r.correct) ? "høj" : "middel";
    } else conf = retained && kinds.size >= 2 && stability.every(Boolean) ? "høj" : "middel";
  } else conf = "lav";
  if (conf !== "ingen" && !stability.every(Boolean)) conf = "lav";
  if (overdue && CONF.indexOf(conf) > 1) conf = CONF[CONF.indexOf(conf) - 1];
  if (teacherActive && CONF.indexOf(conf) > 2) conf = "middel";

  // F02 (0.4.0): kritiske delkompetencer uden stærk observation i den relevante mængde (den mestringsbærende mængde,
  // den mængde, et forsinket tjek vil blive vurderet på, ellers alle gyldige korrekte tjek).
  const relevantForF02 = state === "mestret" && masteryByRule ? counted
    : state === "klaret_i_dag" || state === "formodet_kendt" ? [...baseMap().values(), ...delayed] : validCorrect;
  const udenStærk = critical.filter((s) => !relevantForF02.some((r) => r.subgoal === s && r.strong));

  // F10 (0.5.0): T2 = seneste gyldige, korrekte observation med rollen tjek (mestringsunderstøttende).
  const supportT = live.filter((r) => r.correct && roles.get(r.id) === "tjek").reduce((m, r) => (m === null || r.t > m ? r.t : m), null);

  // Utilstrækkelighed (§4.4) – årsager, ikke domme.
  const insufficiency = [];
  if (state !== "mestret") {
    const relevant = excluded.some((e) => !OUTSIDE.has(e.code)) || live.length > 0;
    if (!relevant) insufficiency.push("ingen_evidens");
    else {
      const keys = new Set(validCorrect.map((r) => r.key));
      if (validCorrect.length === 0) {
        if (recs.some((r) => r.code === "assisteret" && r.correct)) insufficiency.push("kun_assisteret");
        else if (live.some((r) => ["øvelse", "diagnostik", "afledt"].includes(roles.get(r.id)))) insufficiency.push("kun_øvelse");
      }
      if (keys.size < P.P_MIN_DISTINCT_ITEMS) insufficiency.push("for_få_opgaver");
      if (validCorrect.length > 0) {
        const first = [...new Map(validCorrect.map((r) => [r.key, r])).values()];
        if (!first.some((r) => r.strong) || first.reduce((p, r) => p * r.g, 1) > P.P_SET_GUESS_MAX) insufficiency.push("kun_gættelige");
        const subs = new Set(validCorrect.map((r) => r.subgoal));
        if (!critical.every((s) => subs.has(s))) insufficiency.push("mangler_dækning");
        else if (udenStærk.length) insufficiency.push("mangler_dækning"); // F02 (0.4.0): kun svagt dækket
      }
      if (state === "klaret_i_dag" || state === "formodet_kendt") insufficiency.push("mangler_forsinkelse");
      if (excluded.some((e) => ITEM_CODES.has(e.code))) insufficiency.push("ugyldige_opgaver");
    }
  }

  let due = null;
  if (state === "mestret" || state === "genopfrisk") due = nextDue;
  else if ((state === "klaret_i_dag" || state === "formodet_kendt") && reachedAt !== null) {
    due = Math.max(reachedAt, lastActivity, P.P_RETENTION_STRICT ? lastAnswer : -Infinity, delayed.length ? delayed.at(-1).t : -Infinity) + P.P_DELAY;
    if (delayed.length) due = Math.max(due, delayed.at(-1).t + P.P_DELAYED_MIN_SPACING);
  }

  const bearing =
    state === "mestret" ? [...counted, ...support]
    : state === "genopfrisk" ? failing
    : state === "klaret_i_dag" || state === "formodet_kendt" ? [...baseMap().values(), ...delayed]
    : [];
  const ordered = [...new Map(bearing.map((r) => [r.id, r])).values()].sort((a, b) => a.t - b.t || byStr(a.id, b.id));
  const countedIds = ordered.map((r) => r.id);
  const countedSet = new Set(countedIds);
  const uncounted = live.filter((r) => !countedSet.has(r.id))
    .sort((a, b) => a.t - b.t || byStr(a.id, b.id))
    .map((r) => ({ attempt_id: r.id, rolle: roles.get(r.id) }));

  const subgoalsShown = state === "mestret" && masteryByRule ? counted : validCorrect;
  excluded.sort((a, b) => byStr(a.attempt_id ?? "", b.attempt_id ?? "") || byStr(a.code, b.code));

  return {
    state,
    confidence: conf,
    flags,
    attributes: {
      retention_påvist_dage: retentionMs === null ? null : round1(retentionMs / 86_400_000),
      transfer_påvist: transfer,
      dækkede_delmål: [...new Set(subgoalsShown.map((r) => r.subgoal).filter(Boolean))].sort(byStr),
      // E25: tidligere demonstreret mestring, evidensens aktualitet og behov for ny evidens holdes adskilt fra tilstanden.
      tidligere_mestret: everMastered,
      delmål_uden_stærk_evidens: udenStærk, // F02 (0.4.0)
      senest_korrekte_observation: latestEvidenceT === null ? null : iso(latestEvidenceT), // F10 (0.5.0): T1
      senest_korrekte_evidens: supportT === null ? null : iso(supportT), // F10 (0.5.0): T2
      senest_påvist_mestring: ruleMasteryT === null ? null : iso(ruleMasteryT), // F10 (0.5.0): T3
      evidens_alder_dage: supportT === null ? null : round1((nowT - supportT) / 86_400_000), // F10 (0.5.0): fra T2
      nyt_tjek_anbefalet: due !== null && nowT >= due,
    },
    counted_evidence: countedIds,
    excluded,
    ikke_talt: uncounted,
    insufficiency,
    transitions,
    next_due: due === null ? null : iso(due),
    explanation: transitions.length ? transitions.at(-1).explanation : STATUS_TEXT[state],
    params_version: P.version,
    engine_version: ENGINE_VERSION,
  };
}
