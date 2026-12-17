// Aggregering af simulationsresultater (FASE 0.6: flyttet ud af eval-runner.mjs, så den kan testes for sig).
// Kun summerbare tal: resultatet afhænger ikke af batchstørrelse, rækkefølge eller afbrydelser.

export const SUM_KEYS = [
  "n", "ever", "end", "endHøj", "answers", "reviews", "unjustEntries", "correctionLag", "corrected", "uncorrected", "premature", "sessions",
  // FASE 0.6
  "checks", "practices", "transfers", "fpSessions", "fnSessions", "truthSessions", "højSessions", "højWrongSessions", "exits",
  "bankReuse", "quits", "frustrationStops", "retentionChecks", "retentionPass",
];

export const emptyAgg = () => ({ ...Object.fromEntries(SUM_KEYS.map((k) => [k, 0])), wrongShare: [0, 0], inMasteryShare: [0, 0], firstHist: {}, answersAtFirst: [0, 0, 0], evidenceAtFirst: [0, 0, 0] });

/** Lægger én elevs tal til. Mangler et FASE 0.6-felt (gammel model), tælles det som 0. */
export const addTo = (agg, x) => {
  for (const k of SUM_KEYS) agg[k] += x[k] ?? 0;
  for (const k of ["wrongShare", "inMasteryShare"]) { agg[k][0] += x[k]; agg[k][1] += x[k] * x[k]; }
  if (x.firstSession !== null) {
    agg.firstHist[x.firstSession] = (agg.firstHist[x.firstSession] ?? 0) + 1;
    for (const k of ["answersAtFirst", "evidenceAtFirst"]) { agg[k][0] += 1; agg[k][1] += x[k]; agg[k][2] += x[k] * x[k]; }
  }
  return agg;
};

/** Lægger aggregat b til aggregat a (a ændres). */
export const merge = (a, b) => {
  for (const k of SUM_KEYS) a[k] += b[k] ?? 0;
  for (const k of ["wrongShare", "inMasteryShare"]) { a[k][0] += b[k][0]; a[k][1] += b[k][1]; }
  for (const [s, v] of Object.entries(b.firstHist)) a.firstHist[s] = (a.firstHist[s] ?? 0) + v;
  for (const k of ["answersAtFirst", "evidenceAtFirst"]) for (let i = 0; i < 3; i++) a[k][i] += b[k][i];
  return a;
};

/** Wilson-interval (95 %) for k ud af n. Monte Carlo-usikkerhed for den syntetiske model, ikke for virkeligheden. */
export const wilson = (k, n) => {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, ctr = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { p, lo: Math.max(0, ctr - h), hi: Math.min(1, ctr + h) };
};

/** Median af et histogram {værdi: antal}. Null, hvis tomt. */
export const median = (hist) => {
  const tot = Object.values(hist).reduce((s, v) => s + v, 0);
  if (!tot) return null;
  let acc = 0;
  for (const s of Object.keys(hist).map(Number).sort((x, y) => x - y)) { acc += hist[s]; if (acc >= tot / 2) return s; }
  return null;
};

const ratio = (a, b) => (b ? a / b : null);

/** Resultatmål for én celle. */
export const summarize = (agg) => {
  const n = agg.n;
  const falseS = agg.sessions - agg.truthSessions;
  return {
    nogensinde_mestret: wilson(agg.ever, n),
    mestret_ved_slut: wilson(agg.end, n),
    høj_ved_slut: wilson(agg.endHøj, n),
    for_tidlig_mestring: wilson(agg.premature, n),
    median_session_første_mestring: median(agg.firstHist),
    gns_svar_til_første_mestring: ratio(agg.answersAtFirst[1], agg.answersAtFirst[0]),
    gns_talt_evidens_ved_første: ratio(agg.evidenceAtFirst[1], agg.evidenceAtFirst[0]),
    gns_svar_i_alt: agg.answers / n,
    gns_repetitioner: agg.reviews / n,
    uberettigede_overgange_pr_elev: agg.unjustEntries / n,
    gns_sessioner_til_korrektion: ratio(agg.correctionLag, agg.corrected),
    andel_ukorrigerede_ved_slut: wilson(agg.uncorrected, n),
    andel_tid_forkert_vurdering: agg.wrongShare[0] / n,
    andel_tid_mestret: agg.inMasteryShare[0] / n,
    // FASE 0.6
    gns_tjek: agg.checks / n,
    gns_øvelse: agg.practices / n,
    gns_transfer: agg.transfers / n,
    falsk_positiv_andel_af_ikke_sande_sessioner: ratio(agg.fpSessions, falseS),
    falsk_negativ_andel_af_sande_sessioner: ratio(agg.fnSessions, agg.truthSessions),
    høj_andel_af_sessioner: agg.højSessions / agg.sessions,
    høj_uberettiget_andel_af_ikke_sande_sessioner: ratio(agg.højWrongSessions, falseS),
    udgange_af_mestring_pr_elev: agg.exits / n,
    genbrug_pr_elev: agg.bankReuse / n,
    afbrudte_sessioner_pr_elev: agg.quits / n,
    frustrationsstop_pr_elev: agg.frustrationStops / n,
    retentionstjek_pr_elev: agg.retentionChecks / n,
    retentionstjek_bestået: ratio(agg.retentionPass, agg.retentionChecks),
  };
};
