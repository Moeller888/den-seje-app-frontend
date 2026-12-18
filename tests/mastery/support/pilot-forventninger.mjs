// Pilotmotorens versionsspecifikke testforventninger (CI-leverancen, DEL 4). Gælder KUN mastery-fold-0.5.0.
//
// Baggrund: 52 case-tests (cases.mjs og cases-fase04/05/06.mjs) blev skrevet til motor 0.3.0. Med F02 (0.4.0, uændret i
// 0.5.0) skal hver kritisk delkompetence være dækket af mindst én stærk observation (gætteloft ≤ P_STRONG_GUESS = 0,05),
// før mestring kan registreres. I de 52 tests er en kritisk delkompetence (B) kun dækket af en genkendelsesopgave med
// gætteloft 0,5. Under 0.5.0 bliver den historiske forventning derfor ikke opfyldt. Det er den ændrede kontrakt, ikke
// en fejl i motoren (K8c-henføring: kun F02-kald afviger).
//
// Mekanisme (ingen kopi af testsuiten, ingen acceptliste, intet genereret ud fra motorens output):
//   * Testens egen funktion og ALLE dens assertions køres uændret mod pilotmotoren.
//   * Pilotmotoren får et F02-kompatibelt fixture: en deklareret, afgrænset tilpasning af inputtet ved kaldgrænsen
//     (se TILPASNINGER). Tilpasningen er skrevet i hånden pr. test og begrundet nedenfor.
//   * For HVERT kald vurderes også det oprindelige, historiske fixture med pilotmotoren. Testen kræver, at F02-kontrakten
//     faktisk viser sig dér: mindst ét kald har den deklarerede delkompetence i delmål_uden_stærk_evidens sammen med
//     utilstrækkeligheden mangler_dækning, og intet kald med en udækket kritisk delkompetence er mestret.
//   * Pilotmotorens output returneres til testen. Den historiske motor indgår ikke.
// Den historiske gate (0.3.0) bruger aldrig dette modul (forventningFor returnerer null for andre versioner).
import assert from "node:assert/strict";

export const PILOT_FORVENTNINGER_VERSION = "pilot-forventninger-0.1.0";
/** De motorversioner, modulet gælder for. Kun pilotmotoren; 0.4.0 har samme F02, men er ikke en CI-gate. */
export const GÆLDER_FOR = Object.freeze(["mastery-fold-0.5.0"]);

/** Tilpasningerne af fixturet. Hver er en ren funktion af inputtet og ændrer intet andet end det angivne. */
export const TILPASNINGER = Object.freeze({
  /**
   * styrk: de navngivne genkendelsesopgaver får gætteloft 0,02 (≤ 0,05, dvs. stærk efter motorens klassifikation).
   * Opgavens id, delmål, evidenstype, form, tidspunkt og udfald er uændrede, så antal forskellige opgaver, dage,
   * forsinkelser og variation i evidenstyper er de samme som i det historiske fixture. Fagligt: samme opgave, men
   * svær at gætte (fx mange svarmuligheder).
   */
  styrk: (inp, ids) => {
    if (!inp || typeof inp !== "object" || !Array.isArray(inp.attempts)) return inp;
    const mål = new Set(ids.map((q) => `q-${q}`));
    return { ...inp, attempts: inp.attempts.map((x) => (x && typeof x === "object" && mål.has(x.question_id) ? { ...x, guess_ceiling_partial: 0.02 } : x)) };
  },
  /**
   * kunKritisk: målet har kun de navngivne kritiske delkompetencer (de øvrige delmål er stadig til stede, men ikke
   * kritiske). Bruges til de tests, der prøver selve skellet mellem svag og stærk evidens, og som ikke kan udtrykkes
   * med to kritiske delkompetencer under F02 (se FUND_F02_SKÆRPER nedenfor).
   */
  kunKritisk: (inp, subs) => {
    if (!inp || typeof inp !== "object" || !inp.objective || typeof inp.objective !== "object" || !Array.isArray(inp.objective.critical_subgoals)) return inp;
    return { ...inp, objective: { ...inp.objective, critical_subgoals: [...subs] } };
  },
});

const HISTORISK_M = (q) => `Det historiske fixture dækker den kritiske delkompetence B kun med genkendelsesopgaven ${q} (gætteloft 0,5). ` +
  "Under 0.3.0 var det nok, at B var dækket af en talt observation; forventningen (fx mestret på dag 1) bygger på det.";
const ÆNDRING_F02 = "F02 (0.4.0, uændret i 0.5.0): hver kritisk delkompetence kræver mindst én stærk observation i den mestringsbærende " +
  "mængde. Med kun svag dækning af B registreres mestring ikke (mangler_dækning, delmål_uden_stærk_evidens = [B]). F10 ændrer kun tidsfelter og påvirker ikke testen.";
const NY_M = (q) => `Samme forløb, men ${q} er svær at gætte (gætteloft 0,02). Alle testens assertions gælder uændret for pilotmotoren. ` +
  "På det historiske fixture kræves F02-udfaldet (mangler_dækning, B udækket, ikke mestret).";
const BEGRUNDELSE_M = (q) => `Testens faglige intention afhænger ikke af, at B kun er svagt dækket; ${q} er den eneste dækning af B i det relevante forløb. ` +
  "En stærk version af samme opgave bevarer opgavens identitet, tid og evidenstype og opfylder F02 uden at ændre andet.";
const BEVARET = "Alle testens assertions, uændrede (testfunktionen køres som den er).";

/** Fund: med to kritiske delkompetencer gør F02 to andre krav redundante (rapporteres særskilt; ingen forventning skjules). */
export const FUND_F02_SKÆRPER = Object.freeze({
  id: "CI-F1",
  tekst: "Under F02 med to kritiske delkompetencer er mindst to forskellige stærke opgaver (gætteloft ≤ 0,05) nødvendige for mestring. " +
    "Derfor kan gætteproduktet (P_SET_GUESS_MAX 0,01 ≥ 0,05 × 0,05) ikke længere være den afgørende grænse (X03), sikkerhedsmodel v2's krav om " +
    "2 stærke opgaver er altid opfyldt ved regelbaseret mestring (Y14), og kvalitetsniveauet 'middel via variation med én stærk' kan ikke " +
    "forekomme i basisevidensen, når variationen skyldes en svagt dækket kritisk delkompetence (Y06). Reglerne er stadig virksomme ved én " +
    "kritisk delkompetence. Ingen motorændring; registreret til ejeren som en faglig konsekvens af F02.",
});

const m = (id, fil, q = "m2") => ({
  id, fil, tilpasning: { type: "styrk", værdi: [q] }, udækket: "B",
  historisk: HISTORISK_M(q), ændring: ÆNDRING_F02, ny: NY_M(q), begrundelse: BEGRUNDELSE_M(q), bevaret: BEVARET,
});
const k = (id, fil, begrundelse) => ({
  id, fil, tilpasning: { type: "kunKritisk", værdi: ["A"] }, udækket: "B",
  historisk: "Testen prøver selve grænsen mellem svag og stærk evidens med målets to kritiske delkompetencer A og B, hvor B kun er dækket af genkendelsesopgaver.",
  ændring: ÆNDRING_F02 + " Med to kritiske delkompetencer gør F02 testens grænse uopnåelig eller redundant (fund CI-F1).",
  ny: "Samme forløb og samme assertions, men målet har kun A som kritisk delkompetence (B er stadig et delmål). Dermed prøves den regel, " +
    "testen handler om, under pilotmotoren. På det historiske fixture (A og B kritiske) kræves F02-udfaldet.",
  begrundelse, bevaret: BEVARET,
});

const LISTE = [
  ...["S01", "S02", "S05", "S06", "S09", "S13", "S14", "S15", "S16", "S17", "S18", "S19", "S21", "S23", "S24", "S26", "S32",
    "G01", "G05", "G06", "G07", "G08", "P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09", "P10", "P11"].map((id) => m(id, "mastery-spec.test.mjs")),
  ...["X04", "X07", "X08", "X14", "X15", "X16", "X18"].map((id) => m(id, "fase04.test.mjs")),
  m("X23", "fase04.test.mjs", "m4"),
  ...["Y02", "Y04", "Y05", "Y07", "Y11", "Y13"].map((id) => m(id, "fase05.test.mjs")),
  ...["Y18", "Y19"].map((id) => m(id, "fase06.test.mjs")),
  k("X03", "fase04.test.mjs", "Testen handler om gætteproduktet ved grænsen (0,05 × 0,5 × 0,5 > 0,01 > 0,05 × 0,5 × 0,05). Under F02 med to kritiske delkompetencer " +
    "er produktet altid ≤ 0,0025, så grænsen kan kun prøves med én kritisk delkompetence."),
  k("Y06", "fase05.test.mjs", "Testen handler om tre kvalitetsniveauer for basisevidensen (høj, middel, lav). Niveauet 'middel' (én stærk opgave og variation via to delmål) " +
    "kan med to kritiske delkompetencer ikke bære mestring under F02, fordi B kun er svagt dækket. Med A som eneste kritiske delkompetence prøves alle tre niveauer uændret."),
  k("Y14", "fase05.test.mjs", "Testen handler om, at sikkerhedsmodel v2 kræver 2 forskellige stærke opgaver for 'høj'. Med to kritiske delkompetencer kræver F02 allerede " +
    "det for selve mestringen, så v2-kravet kan kun prøves med én kritisk delkompetence."),
];
// Note til Y07 og Y13: tilpasningen ændrer kun gætteloftet. En udskiftning med en genkaldelsesopgave ville fjerne variationen
// i evidenstyper og dermed ændre sikkerheden (afprøvet: 'middel' i stedet for 'høj' også under 0.3.0). Det er ikke testens emne.

export const FORVENTNINGER = Object.freeze(Object.fromEntries(LISTE.map((x) => [x.id, Object.freeze(x)])));

/** Den versionsspecifikke forventning for et testtilfælde, eller null (fx altid for den historiske motor 0.3.0). */
export function forventningFor(engineVersion, caseId) {
  if (typeof engineVersion !== "string" || !GÆLDER_FOR.includes(engineVersion)) return null;
  return Object.hasOwn(FORVENTNINGER, caseId) ? FORVENTNINGER[caseId] : null;
}

/**
 * Kører testtilfældet `c` mod pilotmotoren `fold` med forventningen `fv`. Testfunktionen får pilotmotorens output for
 * det tilpassede fixture. For hvert kald vurderes det oprindelige fixture også, og F02-udfaldet kræves bagefter.
 */
export function kørMedForventning(c, fold, fv) {
  const tilpas = TILPASNINGER[fv.tilpasning.type];
  assert.equal(typeof tilpas, "function", `ukendt tilpasning ${fv.tilpasning.type}`);
  const kald = [];
  const pilotFold = (inp, params, now) => {
    const t = fold(tilpas(inp, fv.tilpasning.værdi), params, now);
    kald.push({ inp, o: fold(inp, params, now), t, lærer: Array.isArray(inp?.teacher_judgements) && inp.teacher_judgements.length > 0 });
    return t;
  };
  c.fn(pilotFold);
  const udækket = (r) => (Array.isArray(r?.attributes?.delmål_uden_stærk_evidens) ? r.attributes.delmål_uden_stærk_evidens : []);
  const førsteMestring = (r) => {
    const x = Array.isArray(r?.transitions) ? r.transitions.find((y) => y?.to === "mestret") : undefined;
    return x && typeof x.at === "string" ? Date.parse(x.at) : null;
  };
  // F02 skal vise sig på det historiske fixture (o) på en af kontraktens to måder: (a) mestring registreres ikke
  // (mangler_dækning, den deklarerede delkompetence udækket), eller (b) mestring registreres senere end i det
  // F02-kompatible fixture (t), fordi den deklarerede delkompetence først bliver stærkt dækket senere.
  // Blokeret: i SAMME kald er det F02-kompatible fixture mestret, mens det historiske fixture ikke er det og har den
  // deklarerede delkompetence udækket med mangler_dækning (F02 er årsagen til, at mestringen udebliver).
  const blokeret = ({ o, t }) => t?.state === "mestret" && o?.state !== "mestret" && udækket(o).includes(fv.udækket)
    && Array.isArray(o?.insufficiency) && o.insufficiency.includes("mangler_dækning");
  // Udskydelsen skal skyldes F02: det tilpassede fixture er mestret, FØR den deklarerede delkompetence får sin første
  // korrekte, stærke observation i det historiske fixture, og det historiske fixture er ikke mestret før dette tidspunkt.
  // Kun en mestringsunderstøttende observation tæller: tjek eller repetition, uden hjælp, ikke afledt, gyldig og ikke holdt tilbage.
  const førsteStærke = (inp) => (Array.isArray(inp?.attempts) ? inp.attempts : []).filter((x) => x?.subgoal_id === fv.udækket && x.outcome === "correct"
    && (x.mode === "check" || x.mode === "review") && x.hints_used === 0 && x.derived !== true && x.item_valid !== false && x.held_out !== true
    && typeof x.guess_ceiling_partial === "number" && x.guess_ceiling_partial <= 0.05).reduce((m, x) => Math.min(m, Date.parse(x.answered_at)), Infinity);
  const udskudt = ({ inp, o, t }) => {
    if (fv.tilpasning.type !== "styrk") return false;
    const a = førsteMestring(t), b = førsteMestring(o), sB = førsteStærke(inp);
    return a !== null && a < sB && (b === null || b >= sB);
  };
  assert.ok(kald.some((x) => blokeret(x) || udskudt(x)),
    `${c.id}: F02 viser sig ikke på det historiske fixture (hverken blokeret med ${fv.udækket} udækket eller udskudt mestring)`);
  // Invariant (F02) på det historiske fixture: et resultat med en udækket kritisk delkompetence er ikke mestret, og en
  // regelbaseret mestring kræver en korrekt, stærk observation af den deklarerede delkompetence senest på mestringstidspunktet.
  for (const { inp, o, lærer } of kald) {
    if (lærer) continue;
    if (udækket(o).length > 0) assert.notEqual(o.state, "mestret", `${c.id}: mestret trods udækket kritisk delkompetence ${udækket(o)}`);
    const tm = førsteMestring(o);
    if (tm === null || fv.tilpasning.type !== "styrk") continue;
    const stærk = (Array.isArray(inp?.attempts) ? inp.attempts : []).some((x) => x?.subgoal_id === fv.udækket && x.outcome === "correct"
      && typeof x.guess_ceiling_partial === "number" && x.guess_ceiling_partial <= 0.05 && Date.parse(x.answered_at) <= tm);
    assert.ok(stærk, `${c.id}: mestret ${new Date(tm).toISOString()} uden en stærk observation af ${fv.udækket}`);
  }
}
