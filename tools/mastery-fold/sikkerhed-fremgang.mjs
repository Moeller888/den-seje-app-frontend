// Isoleret prototype: vurderingssikkerhed med fagligt fremgangspunkt (FASE 0.8 DEL 9). KUN SYNTETISK.
// IKKE standard. Motoren (fold.mjs) og dens sikkerhedsmodeller v1/v2 er uændrede. Ingen empiriske sandsynlighedsudsagn.
//
// Ikke-cirkulær: fremgangspunktet T* bestemmes ALENE af observerbar, gyldig og selvstændig evidens (motorens egne
// gyldighedsregler genbruges via `excluded`), aldrig af motorens tilstand eller sikkerhed. Funktionen får ikke
// tilstanden som input.
//
// Definition (prototype, alle tal er motorens pilotparametre; intet er kalibreret):
//   Observationer: poster med mode check/review/application, ikke afledte, ikke udelukket af motoren, med tid.
//   En FREMGANGSSERIE er en sammenhængende serie korrekte observationer uden fejl imellem, der
//     (1) spænder over to tidspunkter mindst P_DELAY fra hinanden, (2) har mindst to forskellige opgaver
//     (variantgruppe eller hash), (3) har mindst én stærk opgave (gætteloft ≤ P_STRONG_GUESS) og
//     (4) dækker alle kritiske delmål.
//   T* = starten af den FØRSTE fuldførte fremgangsserie. T* flytter kun til en senere fuldført serie, hvis fremgangen
//   er BRUDT: to uopklarede fejl efter T*, eller en fejl med en misopfattelsestype, der også optrådte før T*.
//   En enkelt opklaret fejl (sjusk) flytter ikke T*. Fejl efter T* tæller fuldt.
//
// Sikkerhed:
//   ingen    ingen gyldige observationer;
//   lav      ingen T*; eller to eller flere fejl efter T* uden genopretning; eller en vedvarende misopfattelse
//            (samme misopfattelsestype før og efter T*);
//   middel   T* findes, men kravene til høj er ikke opfyldt;
//   høj      efter T*: korrekte observationer over mindst P_RETENTION_HIGH (retention), ingen uopklaret fejl, og
//            tidlige fejl (før T*) er "falmet" (se nedenfor).
//   Genopretning efter én fejl efter T*: to korrekte observationer efter fejlen, mindst P_DELAY fra hinanden.
//   Tidlige fejl (før T*) slettes aldrig. De sænker høj til middel, når de ligger i et kritisk delmål og inden for
//   P_REVIEW_INTERVALS[0] før T*, og kun indtil evidensen efter T* spænder over 2 × P_RETENTION_HIGH.
//   Aktualitet: er seneste korrekte observation ældre end P_REVIEW_INTERVALS[1], sænkes sikkerheden ét trin
//   (aldrig under lav). T* og den historiske evidens bevares; manglende nye observationer gør intet ugyldigt.
export const SIKKERHED_FREMGANG_VERSION = "sikkerhed-fremgang-0.1.0";

const TJEK = new Set(["check", "review", "application"]);
const NIVEAU = ["ingen", "lav", "middel", "høj"];
const ned = (n) => NIVEAU[Math.max(1, NIVEAU.indexOf(n) - 1)];

/**
 * @param {object} input   motorens input (objective, attempts, grading_corrections)
 * @param {object} output  motorens output for samme input (bruges KUN for `excluded`: gyldighed genbruges)
 * @param {object} P       pilotparametre (P_DELAY, P_STRONG_GUESS, P_RETENTION_HIGH, P_REVIEW_INTERVALS)
 * @param {string} now
 */
export function sikkerhedMedFremgang(input, output, P, now) {
  const nowT = Date.parse(now);
  const udelukket = new Set((output?.excluded ?? []).map((e) => e.attempt_id));
  const rettet = new Map();
  for (const c of input?.grading_corrections ?? []) if (Date.parse(c.at) <= nowT) rettet.set(c.attempt_id, c.outcome);
  const kritiske = [...(input?.objective?.critical_subgoals ?? [])];
  const obs = (input?.attempts ?? [])
    .filter((a) => a && TJEK.has(a.mode) && a.derived !== true && !udelukket.has(a.attempt_id) && !Number.isNaN(Date.parse(a.answered_at)) && Date.parse(a.answered_at) <= nowT)
    .map((a) => {
      const outcome = rettet.get(a.attempt_id) ?? a.outcome;
      return { id: a.attempt_id, t: Date.parse(a.answered_at), ok: outcome === "correct", sub: a.subgoal_id ?? null, key: a.variant_group ?? a.question_hash, stærk: typeof a.guess_ceiling_partial === "number" && a.guess_ceiling_partial <= P.P_STRONG_GUESS, mis: a.misconception_type ?? null };
    })
    .sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  const historik = obs.map((o) => ({ attempt_id: o.id, korrekt: o.ok }));
  if (!obs.length) return { version: SIKKERHED_FREMGANG_VERSION, fremgangspunkt: null, sikkerhed: "ingen", begrundelse: ["ingen gyldige selvstændige observationer"], historik };

  // Fremgangsserier: maksimale serier af korrekte observationer uden fejl imellem.
  const fuldført = (serie) => {
    const ts = serie.map((o) => o.t);
    return Math.max(...ts) - Math.min(...ts) >= P.P_DELAY && new Set(serie.map((o) => o.key)).size >= 2 && serie.some((o) => o.stærk)
      && kritiske.every((s) => serie.some((o) => o.sub === s));
  };
  const opklaretInden = (f, tilOgMed) => { const k = obs.filter((o) => o.ok && o.t > f.t && o.t <= tilOgMed).map((o) => o.t); return k.length >= 2 && Math.max(...k) - Math.min(...k) >= P.P_DELAY; };
  let tStjerne = null, brudt = false, serie = [];
  const brud = [];
  const misBrud = new Set();
  for (const o of obs) {
    if (!o.ok) {
      serie = [];
      if (tStjerne !== null && !brudt) {
        const misFør = new Set(obs.filter((x) => !x.ok && x.mis && x.t < tStjerne).map((x) => x.mis));
        const uopkl = obs.filter((x) => !x.ok && x.t >= tStjerne && x.t <= o.t && !opklaretInden(x, o.t));
        if (o.mis && misFør.has(o.mis)) { brudt = true; misBrud.add(o.mis); brud.push(`misopfattelsen "${o.mis}" vendte tilbage`); }
        else if (uopkl.length >= 2) { brudt = true; brud.push(`${uopkl.length} uopklarede fejl`); }
      }
      continue;
    }
    serie.push(o);
    if ((tStjerne === null || brudt) && fuldført(serie)) { tStjerne = serie[0].t; brudt = false; }
  }
  const begr = [];
  if (tStjerne === null) return { version: SIKKERHED_FREMGANG_VERSION, fremgangspunkt: null, sikkerhed: "lav", begrundelse: ["intet fremgangspunkt: ingen fuldført serie af tidsadskilte, varierede, stærke og dækkende korrekte observationer"], historik };

  const før = obs.filter((o) => o.t < tStjerne);
  const efter = obs.filter((o) => o.t >= tStjerne);
  const fejlEfter = efter.filter((o) => !o.ok);
  const korrektEfter = efter.filter((o) => o.ok);
  let niveau = "middel";
  begr.push(`fremgangspunkt ${new Date(tStjerne).toISOString()}`);

  if (brud.length) begr.push(`tidligere fremgang brudt: ${brud.join("; ")}`);
  const vedvarende = brudt && misBrud.size > 0;
  // Uopklarede fejl efter T*: en fejl er opklaret, når to korrekte følger efter den, mindst P_DELAY fra hinanden.
  const opklaret = (f) => { const k = korrektEfter.filter((o) => o.t > f.t).map((o) => o.t); return k.length >= 2 && Math.max(...k) - Math.min(...k) >= P.P_DELAY; };
  const uopklarede = fejlEfter.filter((f) => !opklaret(f));
  if (vedvarende) { niveau = "lav"; begr.push("vedvarende misopfattelse før og efter fremgangspunktet"); }
  else if (brudt || uopklarede.length >= 2) { niveau = "lav"; begr.push(`${uopklarede.length} uopklarede fejl efter fremgangspunktet`); }
  else if (uopklarede.length === 1) { niveau = "middel"; begr.push("én uopklaret fejl efter fremgangspunktet"); }
  else {
    const spænd = Math.max(...korrektEfter.map((o) => o.t)) - tStjerne;
    if (spænd >= P.P_RETENTION_HIGH) {
      niveau = "høj";
      begr.push("retention efter fremgangspunktet");
      const tidlige = før.filter((o) => !o.ok && kritiske.includes(o.sub) && tStjerne - o.t <= P.P_REVIEW_INTERVALS[0]);
      if (tidlige.length && spænd < 2 * P.P_RETENTION_HIGH) { niveau = "middel"; begr.push(`${tidlige.length} nylige fejl før fremgangspunktet er endnu ikke falmet`); }
    } else begr.push("retention efter fremgangspunktet mangler");
    if (fejlEfter.length) begr.push(`${fejlEfter.length} fejl efter fremgangspunktet er opklaret`);
  }
  if (misBrud.size && niveau === "høj") { niveau = "middel"; begr.push("en misopfattelse er tidligere vendt tilbage efter fremgang; høj kræver mere end én ny serie"); }
  const senest = Math.max(...obs.filter((o) => o.ok).map((o) => o.t));
  if (nowT - senest > P.P_REVIEW_INTERVALS[1] && niveau !== "lav") { niveau = ned(niveau); begr.push("evidensen er ikke aktuel (intet gøres ugyldigt)"); }
  return { version: SIKKERHED_FREMGANG_VERSION, fremgangspunkt: new Date(tStjerne).toISOString(), sikkerhed: niveau, begrundelse: begr, før_fremgang: før.length, efter_fremgang: efter.length, historik };
}
