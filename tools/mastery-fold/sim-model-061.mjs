// Syntetisk elev- og rutemodel 0.6.1 (FASE 0.7). Kopi af den fastlåste sim-model.mjs (0.6.0, uændret som historisk
// grundlag) med rettet opgaveudvælgelse:
// - pick() har altid en garanteret udgang: findes ingen gyldig opgave, returneres en eksplicit status, aldrig en løkke.
// - Ingen opgave uden for banken (bankstørrelse 0 med genbrug gav i 0.6.0 opgave nr. 0).
// - Intet tavst skift af delmål: er det ønskede delmål udtømt, er det en registreret status ("delmål_udtømt"), og
//   aktiviteten stopper i stedet for at bruge en opgave, der ikke opfylder formålet. Med genbrug genbruges en opgave i
//   SAMME delmål.
// - Uden genbrug og med tom bank stopper aktiviteten registreret (0.6.0 kastede en fejl, som stoppede hele kørslen).
// Når ingen af tilfældene rammes, er tilfældighedsstrømmen og alle tal identiske med 0.6.0 (regressionstest).
// Udvælgeren får desuden view.historik (målets tidligere tjek med delmål og udfald), som en server kan se.
//
// Oprindelig beskrivelse (0.6.0): FASE 0.5, rettet; udvidet i FASE 0.6. KUN SYNTETISK: elevtyperne er antagelser, ikke
// empiri. Ingen elevdata.
//
// SIM_MODEL_VERSION skal ændres ved enhver ændring, der kan ændre et resultat. Runneren lægger filens SHA-256 i planens
// hash, så et checkpoint aldrig kan genoptages med en anden model (fundet i FASE 0.6: 0.5-runneren gjorde det ikke).
//
// Forskel fra FASE 0.4's simulate.mjs (som er bevaret uændret):
// - Opgavebanken er så stor (200 pr. type), at den ikke løber tør. 0.4's bank (12 stærke) løb tør på dag 6.
// - Elevens viden er en eksplicit tilstand: "kender stoffet nu" (ja/nej). Den trækkes ved sessionens start og kan blive
//   genopfrisket i sessionen af øvelse, hint, eksempel, feedback efter et svar eller et beslægtet mål.
//   Glemsel MELLEM sessioner regnes fra seneste kontakt med målet (rettet efter fastlåsningen i FASE 0.5).
//   Glemsel INDEN FOR en session er ikke modelleret: kender eleven stoffet ved et svar, glemmer eleven det ikke før næste
//   session.
// - Rækkefølgen i sessionen (R1-R6) er en parameter, så retention og genlæring kan adskilles.
// - Kun summerbare tal returneres pr. elev. Historikken kasseres efter hver elev.
//
// FASE 0.6 (tilføjet uden at ændre de gamle ruters tilfældighedsstrøm; kontrolleret elev for elev, se testene):
// - `opts.trace`: valgfri krog, der får hver session og hvert svar. Bruges kun af testene.
// - `opts.bankSize` / `opts.reuse`: lille opgavebank med genbrug (DEL 8). Standard: 200 og ingen genbrug (fejl ved tom bank).
// - `opts.tilladt`: niveaumotorens begrænsning som input til udvælgeren (DEL 5).
// - Ruter med `select` (evidensudvælgelse, `evidens-udvaelger.mjs`) og `strongFirst` (F med stærk opgave først, DEL 7).
// - Ekstra tal pr. elev: tjek, øvelse, falsk positive/negative sessioner, høj sikkerhed, udgange af mestring m.m.
import { foldMastery } from "./fold.mjs";
import { attempt as a, input, at, rng } from "../../tests/mastery/support/contract.mjs";

export const SIM_MODEL_VERSION = "sim-model-0.6.1";
export const BANK_SIZE = 200;

// ------------------------------------------------------------------------------------------- Elevtyper
// mode "session": `known` trækkes ved sessionens start (pStart) og kan blive sand ved genopfriskning (relearn).
// mode "answer": hvert svar trækkes uafhængigt (pAnswer). truth(s) = bør eleven vurderes som mestret i session s?
// guess/slip: elevens SANDE sandsynligheder (opgavernes metadata er altid g = 0,01 for stærke og 0,5 for MC).
const T = (o) => ({ mode: "session", relearn: 0, relRefresh: 0, slip: { strong: 0.05, mc: 0.03 }, guess: { strong: 0.01, mc: 0.3 }, help: 0, days: (r, S) => daily(S), ...o });
export const daily = (n) => Array.from({ length: n }, (_, i) => i);
export const irregular = (lo, hi) => (r, n) => { let d = 0; return Array.from({ length: n }, (_, i) => (i === 0 ? 0 : (d += lo + Math.floor(r() * (hi - lo + 1))))); };
/** Sandsynlighed for at kunne stoffet efter en pause på `c.gap` dage siden seneste kontakt med målet. */
export const decay = (tau) => (c) => (c.s === 0 ? 0 : Math.exp(-c.gap / tau));
/** Pausen i dage siden seneste kontakt med målet. Første session (ingen kontakt): 99. */
export const gapSince = (lastContact, day) => (lastContact === null ? 99 : day - lastContact);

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
  // --- Ny syntetisk evaluering fra FASE 0.5 (N). Nu udviklingsgrundlag (DEL 11), ikke længere holdout. ------------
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
  // --- FASE 0.6, DEL 6: situationer ved "retention først" (udvikling) ---------------------------------------
  Q1_giver_op_efter_fejl: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.13, mc: 0.1 }, quitP: 0.5 }),
};

// Ny fastlåst evaluering i FASE 0.6 (DEL 11). Typerne er skrevet FØR kørslen og bruges ikke i udviklingen.
// Alternative antagelser: læring i spring, langsom glemsel med gæt, kompetent med lange pauser, eksamensnervøsitet,
// stilladsering i halvdelen af svarene, genkender med sjuskefejl.
export const TYPES_06 = {
  M1_lærer_i_spring: T({ truth: (s) => s >= 5, mode: "answer", pAnswer: (c) => (c.s < 4 ? 0.25 : 0.92), days: (r, S) => daily(Math.max(S, 14)) }),
  M2_langsom_glemsel_gætter: T({ truth: () => false, pStart: decay(6), relearn: 0.7, guess: { strong: 0.05, mc: 0.5 }, days: irregular(2, 5) }),
  M3_kompetent_lange_pauser: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.1, mc: 0.07 }, days: irregular(5, 14) }),
  M4_eksamensnervøs: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.05, mc: 0.03 }, firstSlip: 0.5, quitP: 0.3 }),
  M5_hjælp_halvdelen: T({ truth: (s) => s >= 3, pStart: () => 1, slip: { strong: 0.08, mc: 0.05 }, help: 0.5 }),
  M6_genkender_sjusk: T({ truth: () => false, pStart: () => 0, guess: { strong: 0.15, mc: 0.85 }, days: irregular(1, 2) }),
};
export const ALL_TYPES = { ...TYPES, ...TYPES_06 };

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
  // FASE 0.6, DEL 7: som R2, men første opgave efter pausen (forsinket tjek eller repetition) er altid stærk.
  R2s_stærk_først: { pre: null, strongFirst: true },
};

// --------------------------------------------------------------------------------------------- Én elev
/**
 * Kører én syntetisk elev og returnerer kun tal (summerbare).
 * @param {object} [opts] { trace(ev), bankSize, reuse, tilladt }
 */
export function simulateLearner(type, params, router, seed, S = 10, opts = {}) {
  const rand = rng(seed);
  const days = type.days(rand, S);
  const trace = opts.trace ?? null;
  const bankSize = opts.bankSize ?? BANK_SIZE;
  const tilladt = opts.tilladt ?? { strong: true, mc: true, app: true };
  const atts = [], exposures = [{ at: at(0, 0), source: "app" }];
  const used = { strong: new Set(), mc: new Set(), app: new Set() };
  let n = 0, r = null, prevDay = null, lastContact = null, answers = 0, firstAt = null, evidenceAtFirst = null, answersAtFirst = null;
  let entries = 0, wrongSessions = 0, judged = 0, inMastery = 0, reviews = 0, correctionLag = 0, corrected = 0, openSince = null;
  const x = { noItem: 0, subExhausted: 0, checks: 0, practices: 0, transfers: 0, fp: 0, fn: 0, truthS: 0, høj: 0, højWrong: 0, exits: 0, bankReuse: 0, quits: 0, frustration: 0, retChecks: 0, retPass: 0, workload: 0 };
  let wasMastered = false;
  const historik = []; // målets tidligere tjek/repetitioner: { sub, ok, mode } (serverens eget svarlog)
  const subOf = (i) => (i % 2 ? "B" : "A");
  /** Trækker blandt kandidater med samme tilfældighedsstrøm som 0.6.0. Garanteret udgang: efter MAX_DRAW forsøg vælges
   * deterministisk blandt kandidaterne (kan kun ske, hvis generatoren rammer meget skævt). */
  const MAX_DRAW = 10_000;
  const draw = (ok, count) => {
    for (let d = 0; d < MAX_DRAW; d++) { const i = Math.floor(rand() * bankSize); if (ok(i)) return i; }
    let k = MAX_DRAW % count;
    for (let j = 0; j < bankSize; j++) if (ok(j) && k-- === 0) return j;
    return null; // utilgængeligt: count > 0 er kontrolleret af kalderen
  };
  /** @returns {{ i: number, genbrug?: boolean } | { i: null, status: string }} */
  const pick = (kind, sub = null) => {
    const fits = (j) => !sub || subOf(j) === sub;
    let unusedFit = 0, anyFit = 0, unusedAny = 0;
    for (let j = 0; j < bankSize; j++) { const f = fits(j); if (f) anyFit++; if (!used[kind].has(j)) { unusedAny++; if (f) unusedFit++; } }
    if (unusedFit > 0) { const i = draw((j) => !used[kind].has(j) && fits(j), unusedFit); used[kind].add(i); return { i }; }
    if (opts.reuse && anyFit > 0) { x.bankReuse++; return { i: draw(fits, anyFit), genbrug: true }; }
    return { i: null, status: anyFit === 0 ? "ingen_opgave_i_banken" : unusedAny === 0 ? "opgavebanken_opbrugt" : "delmål_udtømt" };
  };
  days.forEach((day, s) => {
    // Rettet efter fastlåsningen (FASE 0.5): glemsel regnes fra seneste kontakt med MÅLET, ikke fra seneste session.
    const gap = gapSince(lastContact, day);
    prevDay = day;
    const c = { s, gap, sessionP: type.sessionP ? type.sessionP(rand) : 0 };
    let known = type.mode === "session" ? rand() < type.pStart(c) : false;
    trace?.({ ev: "session", s, day, gap, known });
    const refresh = (p = type.relearn) => { if (type.mode === "session" && !known && rand() < p) known = true; };
    let hour = 1, firstAnswer = true, quit = false;
    let lastSub = null;
    const answer = (kind, mode, wantSub = null) => {
      const pk = pick(kind, wantSub);
      if (pk.i === null) {
        if (pk.status === "delmål_udtømt") x.subExhausted++; else x.noItem++;
        trace?.({ ev: "ingen_opgave", s, day, kind, mode, sub: wantSub, status: pk.status });
        return null; // eksplicit: aktiviteten stopper; ingen opgave uden for formålet
      }
      const i = pk.i;
      // alternateSub (kun testenes deterministiske typer): delmålet skifter A/B efter svarnummer i stedet for opgavenummer.
      const sub = type.subgoalOnly ?? (type.alternateSub ? (n % 2 ? "B" : "A") : (i % 2 ? "B" : "A"));
      let k = type.mode === "answer" ? rand() < type.pAnswer(c) : known;
      if (type.subgoalOnly && sub !== type.subgoalOnly) k = false;
      const usesHelp = (mode === "practice" && type.practiceHelp && rand() < type.practiceHelp) || (type.help && rand() < type.help);
      const kk = kind === "app" ? "strong" : kind; // anvendelsesopgaver: elevens sandsynligheder som for stærke opgaver
      let p = k ? 1 - type.slip[kk] : type.guess[kk];
      if (k && firstAnswer && type.firstSlip) p = 1 - type.firstSlip;
      const ok = usesHelp ? rand() < 0.9 : rand() < p;
      const base = kind === "strong" ? "s1" : kind === "mc" ? "m1" : "a1";
      atts.push(a(base, day, (hour += 0.1), ok, {
        attempt_id: `e${n++}`, question_id: `${kind}${i}`, question_hash: `h-${kind}${i}`, subgoal_id: sub, mode, hints_used: usesHelp ? 1 : 0,
      }));
      answers++;
      if (mode === "check" || mode === "review") x.checks++;
      else if (mode === "practice") x.practices++;
      else if (mode === "application") x.transfers++;
      trace?.({ ev: "answer", s, day, kind, mode, sub, item: i, known: k, ok, help: !!usesHelp, first: firstAnswer });
      firstAnswer = false;
      lastContact = day;
      lastSub = sub;
      if (mode === "check" || mode === "review") historik.push({ sub, ok, mode });
      if (!router.noFeedback || mode === "practice") refresh(); // feedback/løsning efter svaret genopfrisker
      if (!ok && type.quitP && rand() < type.quitP) quit = true; // eleven ønsker ikke at fortsætte
      return ok;
    };
    const pre = () => {
      if (router.pre === "practice") answer(rand() < 0.5 ? "strong" : "mc", "practice");
      else if (router.pre === "exposure") { hour += 0.05; exposures.push({ at: at(day, hour), source: "app" }); refresh(); }
      else if (router.pre === "hidden") refresh();
      else if (router.pre === "related") refresh(type.relRefresh || 0.6);
    };
    if (type.relRefresh && (router.pre === null || router.select)) refresh(type.relRefresh); // N6: beslægtet mål før, usynligt
    const state = r?.state ?? "ikke_påvist";
    if (router.select) {
      // Evidensudvælgelse: udvælgeren ser kun motorens output, sessionens egne hændelser, banken og niveaugrænsen.
      // Sessionen starter på et tilfældigt tidspunkt (kl. 1-7 efter dagens start), og udvælgeren ser motorens vurdering
      // på DET tidspunkt. (Rettet i FASE 0.6 før brug: en fast starttid og vurderingen fra forrige sessions slutning
      // gjorde forsinkede tjek systematisk "ikke forfaldne endnu".)
      hour = 1 + rand() * 6;
      if (atts.length) { r = foldMastery(input(atts, { exposures }), params, at(day, hour)); if (r.error) throw new Error(`motorfejl: ${r.error}`); }
      const session = [];
      for (let guard = 0; guard < 20; guard++) {
        const act = router.select({ r, session, historik, maxSvar: router.maxSvar ?? 4, tilladt, bank: { strong: bankSize - used.strong.size, mc: bankSize - used.mc.size, app: bankSize - used.app.size } });
        if (act.type === "stop") { if (act.grund.startsWith("frustration")) x.frustration++; break; }
        if (quit) { x.quits++; break; }
        if (act.type === "introduktion") { hour += 0.05; exposures.push({ at: at(day, hour), source: "app" }); refresh(); session.push({ type: act.type }); continue; }
        const isRet = act.type === "retentionstjek";
        const ok = answer(act.kind, act.mode, act.sub);
        if (ok === null) break; // ingen gyldig opgave til formålet: registreret stop
        if (isRet) { x.retChecks++; if (ok) x.retPass++; }
        session.push({ type: act.type, kind: act.kind, ok, sub: lastSub });
        r = foldMastery(input(atts, { exposures }), params, at(day, hour + 0.01));
        if (r.error) throw new Error(`motorfejl: ${r.error}`);
      }
    } else if (state === "mestret" || state === "genopfrisk") {
      if (state === "genopfrisk" || r.attributes.nyt_tjek_anbefalet) {
        pre();
        if (answer(rand() < 0.5 || router.strongFirst ? "strong" : "mc", "review") !== null) reviews++;
      }
    } else {
      if (s === 0) answer(rand() < 0.5 ? "strong" : "mc", "practice"); // introduktion
      else pre();
      const startStrong = rand() < 0.5 || (router.strongFirst === true && (state === "klaret_i_dag" || state === "formodet_kendt"));
      for (let k = 0; k < 3; k++) {
        if (quit) { x.quits++; break; }
        if (answer((k % 2 === 0) === startStrong ? "strong" : "mc", "check") === null) break;
      }
    }
    r = foldMastery(input(atts, { exposures }), params, at(day, router.select ? Math.max(5, hour + 0.01) : 5));
    if (r.error) throw new Error(`motorfejl: ${r.error}`);
    const m = r.state === "mestret";
    const truth = type.truth(s);
    trace?.({ ev: "end", s, day, state: r.state, confidence: r.confidence, truth, known });
    if (m) inMastery++;
    if (m && firstAt === null) { firstAt = s + 1; evidenceAtFirst = r.counted_evidence.length; answersAtFirst = answers; }
    if (!truth) {
      if (m && openSince === null) { entries++; openSince = s; }
      if (!m && openSince !== null) { correctionLag += s - openSince; corrected++; openSince = null; }
    }
    judged++;
    if (m !== truth) wrongSessions++;
    if (m && !truth) x.fp++;
    if (!m && truth) x.fn++;
    if (truth) x.truthS++;
    if (m && r.confidence === "høj") { x.høj++; if (!truth) x.højWrong++; }
    if (wasMastered && !m) x.exits++;
    wasMastered = m;
  });
  const end = r;
  x.workload = answers;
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
    // FASE 0.6
    checks: x.checks, practices: x.practices, transfers: x.transfers,
    fpSessions: x.fp, fnSessions: x.fn, truthSessions: x.truthS, højSessions: x.høj, højWrongSessions: x.højWrong,
    exits: x.exits, bankReuse: x.bankReuse, quits: x.quits, frustrationStops: x.frustration,
    retentionChecks: x.retChecks, retentionPass: x.retPass,
    // 0.6.1
    noItemStops: x.noItem, subgoalExhausted: x.subExhausted,
  };
}

export const SET_TYPES = {
  udvikling: Object.keys(TYPES).filter((k) => k.startsWith("D")),
  ny_evaluering: Object.keys(TYPES).filter((k) => k.startsWith("N")),
  ny_evaluering_06: Object.keys(TYPES_06),
};
export const typeNo = (id) => Object.keys(ALL_TYPES).indexOf(id) + 1;
