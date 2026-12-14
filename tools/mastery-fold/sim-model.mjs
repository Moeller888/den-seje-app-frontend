// Syntetisk elev- og rutemodel til FASE 0.5. KUN SYNTETISK: elevtyperne er antagelser, ikke empiri. Ingen elevdata.
//
// Forskel fra FASE 0.4's simulate.mjs (som er bevaret uændret):
// - Opgavebanken er så stor (200 pr. type), at den ikke løber tør. 0.4's bank (12 stærke) løb tør på dag 6.
// - Elevens viden er en eksplicit tilstand: "kender stoffet nu" (ja/nej). Den trækkes ved sessionens start og kan blive
//   genopfrisket i sessionen af øvelse, hint, eksempel, feedback efter et svar eller et beslægtet mål.
// - Rækkefølgen i sessionen (R1-R6) er en parameter, så retention og genlæring kan adskilles.
// - Kun summerbare tal returneres pr. elev. Historikken kasseres efter hver elev.
import { foldMastery } from "./fold.mjs";
import { attempt as a, input, at, rng } from "../../tests/mastery/support/contract.mjs";

const BANK_SIZE = 200;

// ------------------------------------------------------------------------------------------- Elevtyper
// mode "session": `known` trækkes ved sessionens start (pStart) og kan blive sand ved genopfriskning (relearn).
// mode "answer": hvert svar trækkes uafhængigt (pAnswer). truth(s) = bør eleven vurderes som mestret i session s?
// guess/slip: elevens SANDE sandsynligheder (opgavernes metadata er altid g = 0,01 for stærke og 0,5 for MC).
const T = (o) => ({ mode: "session", relearn: 0, relRefresh: 0, slip: { strong: 0.05, mc: 0.03 }, guess: { strong: 0.01, mc: 0.3 }, help: 0, days: (r, S) => daily(S), ...o });
const daily = (n) => Array.from({ length: n }, (_, i) => i);
const irregular = (lo, hi) => (r, n) => { let d = 0; return Array.from({ length: n }, (_, i) => (i === 0 ? 0 : (d += lo + Math.floor(r() * (hi - lo + 1))))); };
const decay = (tau) => (c) => (c.s === 0 ? 0 : Math.exp(-c.gap / tau)); // sandsynlighed for at kunne stoffet efter pausen

export const TYPES = {
  // --- Udvikling (D) -------------------------------------------------------------------------------
  D1_gætter: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.01, mc: 0.25 } }),
  D2_delvis_viden: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.05, mc: 0.5 } }),
  D3_genkender: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.1, mc: 0.9 } }),
  D4_korttidshukommelse: T({ truth: () => false, pStart: decay(0.5), relearn: 1, guess: { strong: 0.05, mc: 0.4 } }),
  D5_halvt_lært: T({ truth: () => false, mode: "answer", pAnswer: () => 0.5, guess: { strong: 0.05, mc: 0.4 } }),
  D6_kompetent_slip: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.13, mc: 0.1 } }),
  D7_kompetent: T({ truth: (s) => s >= 3, pStart: () => 1 }),
  D8_langsom_fremgang: T({ truth: (s) => 0.2 + 0.07 * s >= 0.7, mode: "answer", pAnswer: (c) => Math.min(0.95, 0.2 + 0.07 * c.s), days: (r, S) => daily(Math.max(S, 15)) }),
  D9_hjælpebruger: T({ truth: () => false, mode: "answer", pAnswer: () => 0.3, help: 0.7 }),
  D10_ustabil: T({ truth: () => false, mode: "answer", pAnswer: (c) => c.sessionP, sessionP: (r) => 0.3 + 0.65 * r() }),
  D11_hurtig_glemsel: T({ truth: () => false, pStart: decay(1.5), relearn: 1, days: irregular(1, 3) }),
  // --- Ny syntetisk evaluering (N). Ikke brugt i udviklingen. Alternative antagelser. ---------------
  N1_strategisk_gætter: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.08, mc: 0.6 }, days: irregular(1, 4) }),
  N2_middel_glemsel: T({ truth: () => false, pStart: decay(3), relearn: 0.9, days: irregular(1, 3) }),
  N3_kun_ét_delmål: T({ truth: () => false, pStart: () => 1, subgoalOnly: "A" }),
  N4_nervøs_start: T({ truth: (s) => s >= 3, pStart: () => 1, firstSlip: 0.35 }),
  N5_sjældne_sessioner: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.08, mc: 0.05 }, days: irregular(3, 10) }),
  N6_genlært_via_beslægtet_mål: T({ truth: () => false, pStart: decay(0.5), relearn: 1, relRefresh: 0.8 }),
  N7_plateau_så_fremgang: T({ truth: (s) => s >= 6, mode: "answer", pAnswer: (c) => (c.s < 5 ? 0.4 : 0.9), days: (r, S) => daily(Math.max(S, 16)) }),
  N8_stilladsering_i_øvelse: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.08, mc: 0.05 }, practiceHelp: 0.5 }),
  N9_fejlvurderet_metadata: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.3, mc: 0.6 } }),
  N10_gætter_lang_horisont: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.02, mc: 0.3 }, days: (r, S) => daily(Math.max(S, 40)) }),
};

// ------------------------------------------------------------------------------------- Rækkefølge (DEL 5)
// pre: aktiviteten før det første tjek i en session. visible: kan motoren se den?
export const ROUTERS = {
  R1_øvelse_først: { pre: "practice" },
  R2_tjek_først: { pre: null },
  R3a_eksempel_registreret: { pre: "exposure" },
  R3b_eksempel_ikke_registreret: { pre: "hidden" },
  R4_ingen_eksponering: { pre: null, noFeedback: true },
  R5_beslægtet_mål_før: { pre: "related" },
  R6_ny_variant: { pre: null }, // = R2 med garanteret ny opgave (banken løber ikke tør)
};

// --------------------------------------------------------------------------------------------- Én elev
/** Kører én syntetisk elev og returnerer kun tal (summerbare). */
export function simulateLearner(type, params, router, seed, S = 10) {
  const rand = rng(seed);
  const days = type.days(rand, S);
  const atts = [], exposures = [{ at: at(0, 0), source: "app" }];
  const used = { strong: new Set(), mc: new Set() };
  let n = 0, r = null, prevDay = null, lastContact = null, answers = 0, firstAt = null, evidenceAtFirst = null, answersAtFirst = null;
  let entries = 0, wrongSessions = 0, judged = 0, inMastery = 0, reviews = 0, correctionLag = 0, corrected = 0, openSince = null;
  const pick = (kind) => {
    if (used[kind].size >= BANK_SIZE) throw new Error("opgavebanken er opbrugt");
    for (;;) { const i = Math.floor(rand() * BANK_SIZE); if (!used[kind].has(i)) { used[kind].add(i); return i; } }
  };
  days.forEach((day, s) => {
    // Rettet efter fastlåsningen (FASE 0.5): glemsel regnes fra seneste kontakt med MÅLET, ikke fra seneste session.
    const gap = lastContact === null ? 99 : day - lastContact;
    prevDay = day;
    const c = { s, gap, sessionP: type.sessionP ? type.sessionP(rand) : 0 };
    let known = type.mode === "session" ? rand() < type.pStart(c) : false;
    const refresh = (p = type.relearn) => { if (type.mode === "session" && !known && rand() < p) known = true; };
    let hour = 1, firstAnswer = true;
    const answer = (kind, mode) => {
      const i = pick(kind);
      const sub = type.subgoalOnly ?? (i % 2 ? "B" : "A");
      let k = type.mode === "answer" ? rand() < type.pAnswer(c) : known;
      if (type.subgoalOnly && sub !== type.subgoalOnly) k = false;
      const usesHelp = (mode === "practice" && type.practiceHelp && rand() < type.practiceHelp) || (type.help && rand() < type.help);
      let p = k ? 1 - type.slip[kind] : type.guess[kind];
      if (k && firstAnswer && type.firstSlip) p = 1 - type.firstSlip;
      const ok = usesHelp ? rand() < 0.9 : rand() < p;
      atts.push(a(kind === "strong" ? "s1" : "m1", day, (hour += 0.1), ok, {
        attempt_id: `e${n++}`, question_id: `${kind}${i}`, question_hash: `h-${kind}${i}`, subgoal_id: sub, mode, hints_used: usesHelp ? 1 : 0,
      }));
      answers++;
      firstAnswer = false;
      lastContact = day;
      if (!router.noFeedback || mode === "practice") refresh(); // feedback/løsning efter svaret genopfrisker
    };
    const pre = () => {
      if (router.pre === "practice") answer(rand() < 0.5 ? "strong" : "mc", "practice");
      else if (router.pre === "exposure") { hour += 0.05; exposures.push({ at: at(day, hour), source: "app" }); refresh(); }
      else if (router.pre === "hidden") refresh();
      else if (router.pre === "related") refresh(type.relRefresh || 0.6);
    };
    if (type.relRefresh && router.pre === null) refresh(type.relRefresh); // N6: beslægtet mål før, usynligt
    const state = r?.state ?? "ikke_påvist";
    if (state === "mestret" || state === "genopfrisk") {
      if (state === "genopfrisk" || r.attributes.nyt_tjek_anbefalet) {
        pre();
        answer(rand() < 0.5 ? "strong" : "mc", "review");
        reviews++;
      }
    } else {
      if (s === 0) answer(rand() < 0.5 ? "strong" : "mc", "practice"); // introduktion
      else pre();
      const startStrong = rand() < 0.5;
      for (let k = 0; k < 3; k++) answer((k % 2 === 0) === startStrong ? "strong" : "mc", "check");
    }
    r = foldMastery(input(atts, { exposures }), params, at(day, 5));
    if (r.error) throw new Error(`motorfejl: ${r.error}`);
    const m = r.state === "mestret";
    const truth = type.truth(s);
    if (m) inMastery++;
    if (m && firstAt === null) { firstAt = s + 1; evidenceAtFirst = r.counted_evidence.length; answersAtFirst = answers; }
    if (!truth) {
      if (m && openSince === null) { entries++; openSince = s; }
      if (!m && openSince !== null) { correctionLag += s - openSince; corrected++; openSince = null; }
    }
    judged++;
    if (m !== truth) wrongSessions++;
  });
  const end = r;
  return {
    n: 1,
    ever: firstAt !== null ? 1 : 0,
    end: end.state === "mestret" ? 1 : 0,
    endHøj: end.state === "mestret" && end.confidence === "høj" ? 1 : 0,
    firstSession: firstAt, // null = aldrig
    answersAtFirst, evidenceAtFirst,
    answers, reviews,
    unjustEntries: entries,
    correctionLag, corrected, uncorrected: openSince !== null ? 1 : 0,
    wrongShare: judged ? wrongSessions / judged : 0,
    inMasteryShare: judged ? inMastery / judged : 0,
    sessions: days.length,
    premature: firstAt !== null && !type.truth(firstAt - 1) ? 1 : 0,
  };
}

export const SET_TYPES = {
  udvikling: Object.keys(TYPES).filter((k) => k.startsWith("D")),
  ny_evaluering: Object.keys(TYPES).filter((k) => k.startsWith("N")),
};
export const typeNo = (id) => Object.keys(TYPES).indexOf(id) + 1;
