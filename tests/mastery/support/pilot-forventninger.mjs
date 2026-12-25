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
//   * Det oprindelige, historiske fixture vurderes også med pilotmotoren, og F02-kontrakten skal vise sig dér (K1, K2,
//     I1 og I2 i kørMedForventning nedenfor).
//   * Pilotmotorens output returneres til testen. Den historiske motor indgår ikke.
// Den historiske gate (0.3.0) bruger aldrig dette modul (forventningFor returnerer null for andre versioner).
import assert from "node:assert/strict";

export const PILOT_FORVENTNINGER_VERSION = "pilot-forventninger-0.3.0";
/** De motorversioner, modulet gælder for. Kun pilotmotoren; 0.4.0 har samme F02, men er ikke en CI-gate. */
export const GÆLDER_FOR = Object.freeze(["mastery-fold-0.5.0"]);

/** Referenceforløbet i cases.mjs (mastered()): øvelse m1, øvelse s4, tjek s1, tjek m2 (dag 0) og forsinket tjek s3 (dag 1). */
export const REFERENCE_IDS = Object.freeze(["q-m1", "q-s4", "q-s1", "q-m2", "q-s3"]);
/**
 * X08's fire konstruerede forløb (cases-fase04.mjs), som rækkefølgen af opgaver: dayOne() + m3; mastered() + m4, m5,
 * m6; mastered() + m4, s2; m1, m3, m5. Det sidste indeholder ikke m2 og ændres derfor ikke af tilpasningen.
 */
export const X08_KONSTRUEREDE = Object.freeze([
  ["m1", "s4", "s1", "m2", "m3"], ["m1", "s4", "s1", "m2", "s3", "m4", "m5", "m6"], ["m1", "s4", "s1", "m2", "s3", "m4", "s2"], ["m1", "m3", "m5"],
].map((l) => Object.freeze(l.map((q) => `q-${q}`))));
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
  /**
   * styrkReference: som styrk, men KUN i kald, hvis forsøg er præcis referenceforløbet (mastered(): m1, s4, s1, m2, s3 i
   * denne rækkefølge). Bruges i egenskabstestene P01–P11, hvor kun ankeret (referenceforløbet er mestret) bygger på,
   * at m2 er nok til B. Egenskabernes egne, tilfældige historikker køres uændret, så m2 stadig prøves som svag opgave
   * under pilotmotoren (reviewfund F-13).
   */
  styrkReference: (inp, ids) => {
    if (!inp || typeof inp !== "object" || !Array.isArray(inp.attempts)) return inp;
    const rækkefølge = inp.attempts.map((x) => x?.question_id);
    if (rækkefølge.length !== REFERENCE_IDS.length || !rækkefølge.every((q, i) => q === REFERENCE_IDS[i])) return inp;
    return TILPASNINGER.styrk(inp, ids);
  },
  /**
   * styrkKonstrueret: som styrk, men KUN i kald, hvis forsøg er præcis et af X08's fire konstruerede forløb
   * (X08_KONSTRUEREDE, samme rækkefølge af opgaver). X08's 150 tilfældige historikker køres helt uændret mod
   * pilotmotoren, så m2 dér stadig prøves som svag opgave (B0, samme princip som reviewfund F-13).
   */
  styrkKonstrueret: (inp, ids) => {
    if (!inp || typeof inp !== "object" || !Array.isArray(inp.attempts)) return inp;
    const rækkefølge = inp.attempts.map((x) => x?.question_id);
    const match = X08_KONSTRUEREDE.some((f) => f.length === rækkefølge.length && f.every((q, i) => q === rækkefølge[i]));
    return match ? TILPASNINGER.styrk(inp, ids) : inp;
  },
  kunKritisk: (inp, subs) => {
    if (!inp || typeof inp !== "object" || !inp.objective || typeof inp.objective !== "object" || !Array.isArray(inp.objective.critical_subgoals)) return inp;
    return { ...inp, objective: { ...inp.objective, critical_subgoals: [...subs] } };
  },
});

/** Fund: med to kritiske delkompetencer gør F02 to andre krav redundante (rapporteres særskilt; ingen forventning skjules). */
export const FUND_F02_SKÆRPER = Object.freeze({
  id: "CI-F1",
  tekst: "Under F02 med to kritiske delkompetencer er mindst to forskellige stærke opgaver (gætteloft ≤ 0,05) nødvendige for mestring. " +
    "Derfor kan gætteproduktet (P_SET_GUESS_MAX 0,01 ≥ 0,05 × 0,05) ikke længere være den afgørende grænse (X03), sikkerhedsmodel v2's krav om " +
    "2 stærke opgaver er altid opfyldt ved regelbaseret mestring (Y14), og kvalitetsniveauet 'middel via variation med én stærk' kan ikke " +
    "forekomme i basisevidensen, når variationen skyldes en svagt dækket kritisk delkompetence (Y06). Reglerne er stadig virksomme ved én " +
    "kritisk delkompetence. Ingen motorændring; registreret til ejeren som en faglig konsekvens af F02.",
});

// Fælles faktuelle forhold, som hver forventning henviser til (fixtures i tests/mastery/support/cases*.mjs):
//   * Delkompetence A dækkes af opgaverne med ulige numre (s1, s3, s5, m1, m3, m5), B af de lige (s2, s4, s6, m2, m4, m6,
//     a1, tf2). s-opgaver har gætteloft 0,01 (stærke), m-opgaver 0,5 (svage).
//   * Referenceforløbet mastered() er dayOne() (øvelse m1 og s4, tjek s1 og m2 på dag 0) plus det forsinkede tjek s3 på
//     dag 1. s4 er øvelse og bærer aldrig mestring; den eneste mestringsunderstøttende observation af B er derfor tjekket
//     m2 med gætteloft 0,5. Det samme gælder alle forløb, der bygger på dayOne() eller mastered().
//   * a1 i tilstanden application er transfer (§6.9) og bærer ikke mestring. Repetitioner af m4/m6 er svage.
// Den ændrede kontrakt er den samme for alle 52 (F02, 0.4.0, uændret i 0.5.0; F10 ændrer kun tidsfelter): hver kritisk
// delkompetence kræver mindst én stærk observation i den mestringsbærende mængde. Feltet `ændring` beskriver, hvordan F02
// rammer netop den pågældende test.
const BEVARET_ALLE = "Alle testens assertions køres uændret (testfunktionen er den samme); ";
const s = (id, fil, q, intention, historisk, ændring, ny, begrundelse, bevaret, type = "styrk") => ({
  id, fil, tilpasning: { type, værdi: [q] }, udækket: "B", intention, historisk, ændring, ny, begrundelse, bevaret: BEVARET_ALLE + bevaret,
});
const k = (id, fil, intention, historisk, ændring, ny, begrundelse, bevaret) => ({
  id, fil, tilpasning: { type: "kunKritisk", værdi: ["A"] }, udækket: "B", intention, historisk, ændring, ny, begrundelse, bevaret: BEVARET_ALLE + bevaret,
});
const P_HIST = "Ankeret kræver, at referenceforløbet mastered() er mestret på dag 1; derefter prøves egenskaben på mange tilfældige eller afledte historikker.";
const P_ÆND = "F02 udelukker mestring af referenceforløbet, fordi B kun er dækket af det svage tjek m2; ankeret fejler, og egenskaben bliver aldrig prøvet.";
const P_NY = "Kun kald med præcis referenceforløbet får m2 med gætteloft 0,02 (styrkReference); egenskabens egne historikker køres uændret mod pilotmotoren.";
const P_BEG = "Kun ankeret afhænger af, at m2 alene dækker B. Egenskabens historikker indeholder m2 som svag opgave og skal fortsat prøve den under pilotmotoren (F-13); derfor tilpasses de ikke.";
const p = (id, intention, bevaret) => s(id, "mastery-spec.test.mjs", "m2", intention, P_HIST, P_ÆND, P_NY, P_BEG, bevaret, "styrkReference");

const LISTE = [
  s("S01", "mastery-spec.test.mjs", "m2",
    "En elev, der allerede kan stoffet: påvisning ved diagnostik giver formodet kendt med lav sikkerhed, et forsinket tjek giver mestret (middel), og en senere repetition giver høj sikkerhed.",
    "Dag 0: diagnostik s1 (A) og m2 (B, 0,5) giver formodet_kendt/lav. Dag 1: tjek s3 giver mestret/middel. Dag 9: repetition m4 (B, svag) giver mestret/høj.",
    "B er kun dækket af den diagnostiske m2 og den svage repetition m4, så F02 udelukker mestring på dag 1 og dag 9.",
    "Den diagnostiske m2 er svær at gætte (0,02); m4 forbliver svag. Samme tre kald og samme forventede tilstande og sikkerheder.",
    "Testen handler om forløbet påvisning → bekræftelse → retention, ikke om B's styrke. m2 er den eneste B-observation, der indgår i basis; at den er stærk, bevarer diagnostik som kilde og ændrer ikke forløbets dage. " +
      "Bemærk (B0): på ruten formodet_kendt regner motoren en korrekt diagnostisk observation med i den mestringsbærende mængde, så B's stærke evidens er alene den diagnostiske m2; B får intet forsinket tjek (s3 er A). Var m2 et tjek, ville dag 1 give klaret_i_dag. " +
      "Kontrolhjælperen stærkUnderstøttende følger kontraktens ordlyd (kun check/review) og regner ikke diagnostik med; det ændrer intet udfald her. Det faglige spørgsmål er registreret som udviklingspunkt 1 (forsinket genkaldelse af hver kritisk delkompetence).",
    "3 × is(tilstand), 3 × confidence."),
  s("S02", "mastery-spec.test.mjs", "m2",
    "Gradvis læring: øver efter de første svar, klaret i dag efter to korrekte tjek, mestret efter det forsinkede tjek.",
    "dayOne() delvist giver øver, dayOne() giver klaret_i_dag, referenceforløbet giver mestret/middel på dag 1.",
    "Referenceforløbet dækker B kun med tjekket m2 (0,5); F02 udelukker mestret på dag 1 (klaret_i_dag og øver påvirkes ikke).",
    "m2 er svær at gætte; de to første kald er uændrede i udfald, det tredje giver mestret/middel.",
    "Intentionen er rækkefølgen øver → klaret_i_dag → mestret. s4 er øvelse og tæller ikke, så m2 er den eneste mestringsunderstøttende B-observation.",
    "3 × is(tilstand), 1 × confidence."),
  s("S05", "mastery-spec.test.mjs", "m2",
    "Kortsigtet hukommelse: en fejlet repetition efter mestring giver genopfrisk med bevaret historik, og en ny korrekt repetition giver mestret med et kortere interval.",
    "Mestret dag 1 (referenceforløbet), fejl på m4 dag 9 giver genopfrisk med en tidligere overgang til mestret; korrekt s2 dag 10 giver mestret og next_due inden for første interval.",
    "Uden stærk B før dag 10 opstår mestringen på dag 1 ikke; genopfrisk forudsætter tidligere mestring og nås derfor ikke på dag 9.",
    "m2 er svær at gætte, så mestringen på dag 1 opstår; s2 (stærk) dag 10 er uændret.",
    "Testen handler om tab og genvinding efter mestring. B's første stærke, mestringsunderstøttende observation er s2 på dag 10; før dét bærer kun m2 B. At m2 er stærk, gør dag 1-mestringen mulig uden at ændre tabet.",
    "2 × is(tilstand), transitions indeholder mestret, next_due-intervallet."),
  s("S06", "mastery-spec.test.mjs", "m2",
    "Nær transfer: et korrekt anvendelsessvar efter mestring registreres som nær transfer og giver flaget klar_til_udfordring.",
    "Referenceforløbet plus a1 (application) dag 3 giver mestret, transfer_påvist = nær og klar_til_udfordring.",
    "B er kun dækket af m2 (a1 er transfer og bærer ikke mestring); F02 udelukker mestret og dermed flaget.",
    "m2 er svær at gætte (0,02); anvendelsen a1 er uændret, og de tre assertions gælder for pilotmotoren.",
    "Testen handler om transfer, som kun registreres under mestring. a1 er en anvendelse og må ikke gøres til mestringsbærende; m2 er den eneste mulighed.",
    "is(mestret), transfer_påvist, flag."),
  s("S09", "mastery-spec.test.mjs", "m2",
    "Langt fravær ændrer sikkerheden, ikke tilstanden: efter 60 dage er eleven stadig mestret med forfalden repetition og lav sikkerhed; en korrekt repetition fjerner flaget og viser retention.",
    "Referenceforløbet på dag 60: mestret, repetition_forfalden, lav. Med repetition m4 dag 61: mestret uden flaget, retention ≈ 60 dage.",
    "Uden stærk B er referenceforløbet aldrig mestret; m4 er også svag, så heller ikke dag 61.",
    "m2 er svær at gætte (0,02); repetitionen m4 dag 61 forbliver svag, og alle seks assertions gælder uændret.",
    "Intentionen er fraværets virkning på sikkerheden. Mestringen stammer fra dag 1, hvor m2 er eneste B-observation; m4 forbliver svag, så repetitionen prøves uændret.",
    "2 × is(tilstand), 2 × flag, confidence, retention_påvist_dage."),
  s("S13", "mastery-spec.test.mjs", "m2",
    "Svartid ignoreres: en elev, der svarer meget hurtigt (200 ms), bedømmes som referencen.",
    "Referenceforløbet med presented_interval_ms = 200 giver mestret og samme kerne som referencen.",
    "Begge sider af sammenligningen er referenceforløbet, som F02 ikke lader blive mestret; is(mestret) fejler.",
    "m2 er svær at gætte i begge forløb (samme tilpasning), så sammenligningen sker mellem to mestrede resultater.",
    "Testen sammenligner to forløb, der kun adskiller sig i svartid; m2 er eneste B-observation i begge. Tilpasningen er ens på begge sider og kan ikke skjule en svartidsafhængighed.",
    "is(mestret), deepEqual af kernen."),
  s("S14", "mastery-spec.test.mjs", "m2",
    "Gamle quizsvar (afledte) giver højst formodet kendt og er aldrig negative: forkerte quizsvar ændrer ikke en mestring.",
    "Fire afledte quizsvar giver ikke_påvist eller formodet_kendt; referenceforløbet plus to forkerte quizsvar giver mestret og samme kerne som referencen.",
    "Referenceforløbet bliver ikke mestret uden stærk B; de afledte quizsvar (også m2 og m4) bærer aldrig mestring.",
    "Tjekket m2 og den afledte quizbesvarelse af m2 får gætteloft 0,02 (samme opgave); afledte svar er stadig udelukket fra mestring.",
    "Intentionen er, at afledte svar hverken løfter eller sænker. Den afledte m2 forbliver afledt (derived), så den kan ikke bære mestring; første kald er uændret i udfald.",
    "assert.ok(første kald i ikke_påvist/formodet_kendt), is(mestret), deepEqual af kernen."),
  s("S15", "mastery-spec.test.mjs", "m2",
    "En tvetydig opgave trækkes ud (ikke mestret, ugyldig_opgave) og tæller igen, når flaget fjernes.",
    "s3 markeret tvetydig dag 2: ikke mestret og ugyldig_opgave; flaget fjernet dag 3: mestret.",
    "F02 udelukker mestret af referenceforløbet; det sidste kald fejler.",
    "m2 er svær at gætte; flaget rammer stadig s3 (A).",
    "Testen handler om s3's flag. m2 er eneste B-observation; den tvetydige opgave er en A-opgave, så tilpasningen rører den ikke.",
    "not(mestret, genopfrisk), codes indeholder ugyldig_opgave, is(mestret)."),
  s("S16", "mastery-spec.test.mjs", "m2",
    "Læsevanskeligheder: oplæsning, ekstra tid og meget lang svartid ændrer intet.",
    "Referenceforløbet med tilpasninger giver mestret og samme kerne som referencen.",
    "Referenceforløbet bliver ikke mestret under F02 (B kun m2).",
    "m2 er svær at gætte i begge sider af sammenligningen.",
    "Som S13: de to forløb adskiller sig kun i hjælpemidler og svartid, og m2 er eneste B-observation i begge; tilpasningen er ens på begge sider og kan ikke skjule en afhængighed.",
    "is(mestret), deepEqual af kernen."),
  s("S17", "mastery-spec.test.mjs", "m2",
    "Stærk elev med lav motivation: få svar er nok, og en lang pause straffes ikke.",
    "s1 og m2 dag 0 giver klaret_i_dag (også dag 11); s3 dag 12 giver mestret.",
    "B er kun dækket af m2; F02 udelukker mestret dag 12.",
    "m2 er svær at gætte; de to første kald er uændrede i udfald.",
    "Intentionen er, at to tjek plus et forsinket tjek er nok uanset pause. m2 er forløbets eneste B-observation overhovedet.",
    "3 × is(tilstand)."),
  s("S18", "mastery-spec.test.mjs", "m2",
    "Hurtig læring og hurtig glemsel: tre fejlede repetitioner efter mestring giver øver, men historikken bevarer mestringen.",
    "Referenceforløbet plus fejl på m4, m5, m6 (dag 8–10) giver øver med en overgang til mestret i historikken.",
    "Uden stærk B opstår mestringen dag 1 aldrig; overgangen til mestret findes ikke.",
    "m2 er svær at gætte; repetitionerne er uændrede.",
    "Testen handler om historikken efter tab; mestringen på dag 1 bæres af m2 som eneste B-observation. Ingen senere stærk B findes, så F02 viser sig som udebleven mestring.",
    "is(øver), transitions indeholder mestret."),
  s("S19", "mastery-spec.test.mjs", "m2",
    "Langsom læring, stabil mestring: efter mange øvedage ender eleven lige så højt (mestret, høj) som andre.",
    "Øvelse dag 0–9 (forkerte m5/m6), forkert tjek m1 dag 11, tjek s1/m2 dag 20, s3 dag 21, repetition m4 dag 30 (B, svag), repetition s2 dag 60 (B, stærk): mestret dag 21 og mestret/høj på dag 60.",
    "Første stærke B er s2 dag 60; mestringen flyttes til dag 60 med sikkerheden middel, og retention (og dermed høj) kan ikke påvises.",
    "m2 er svær at gætte, så mestringen opstår dag 21 som i det historiske forløb; m4 forbliver en svag B-repetition dag 30 og s2 den stærke repetition dag 60, begge uændrede.",
    "Intentionen er, at et langsomt forløb ender højt. m2 er eneste B-observation i basis; m4 dag 30 er en svag repetition og s2 dag 60 den stærke repetition, der påviser retentionen. Det forkerte tjek m1 dag 11 (A) ligger før basis og er uændret. At m2 er stærk, flytter ikke dage og bevarer forløbets længde.",
    "is(mestret), confidence = høj."),
  s("S21", "mastery-spec.test.mjs", "m2",
    "Ét transfersvar alene er ikke mestring, og fejlet transfer sænker aldrig en mestring.",
    "Kun a1 (application): ikke mestret. Referenceforløbet plus forkert a1 dag 3: mestret.",
    "Referenceforløbet bliver ikke mestret under F02; det andet kald fejler.",
    "m2 er svær at gætte; a1 er uændret i begge kald.",
    "a1 skal forblive en anvendelse (testens emne). m2 er eneste mestringsunderstøttende B-observation i referenceforløbet.",
    "not(mestret), is(mestret)."),
  s("S23", "mastery-spec.test.mjs", "m2",
    "En rettet bedømmelse virker, som om svaret var bedømt rigtigt fra start; en rettelse til forkert fjerner mestringen.",
    "s3 forkert: ikke mestret; rettet til korrekt dag 2: mestret med referencens kerne; referenceforløbet rettet til forkert: ikke mestret.",
    "Referenceforløbet og det rettede forløb bliver ikke mestret under F02 (B kun m2).",
    "m2 er svær at gætte (0,02) i alle fire kald; rettelserne af s3 er uændrede.",
    "Rettelsen rammer s3 (A). m2 er eneste B-observation; tilpasningen er ens i det rettede forløb og referencen.",
    "2 × not(mestret), is(mestret), deepEqual af kernen."),
  s("S24", "mastery-spec.test.mjs", "m2",
    "Dublerede hændelser tælles én gang: en gentaget leverance ændrer ikke vurderingen og markeres som dublet.",
    "Referenceforløbet to gange giver mestret, referencens kerne og koden dublet.",
    "Referenceforløbet bliver ikke mestret under F02 (B kun dækket af m2), hverken i originalen eller i den dublerede leverance.",
    "m2 er svær at gætte i både original og dublet (samme opgave).",
    "Dubletterne er identiske kopier; tilpasningen af m2 rammer original og dublet ens, så dubletbehandlingen prøves uændret.",
    "is(mestret), deepEqual af kernen, codes indeholder dublet."),
  s("S26", "mastery-spec.test.mjs", "m2",
    "Hændelser, der ankommer i en anden rækkefølge, giver præcis samme resultat.",
    "Referenceforløbet i ombyttet rækkefølge giver mestret og et resultat, der er deepEqual med referencen.",
    "Referenceforløbet bliver ikke mestret under F02 (B kun dækket af m2), uanset i hvilken rækkefølge hændelserne ankommer.",
    "m2 er svær at gætte (0,02) i begge rækkefølger; resultaterne skal stadig være identiske.",
    "Testen sammenligner det fulde resultat; tilpasningen af m2 er en funktion af hver post og afhænger ikke af rækkefølgen.",
    "is(mestret), deepEqual af hele resultatet."),
  s("S32", "mastery-spec.test.mjs", "m2",
    "Forkert diagnostik er aldrig negativ, heller ikke efter undervisning.",
    "Kun forkert diagnostik: ikke_påvist. Referenceforløbet plus forkert diagnostik m6 dag 3: mestret.",
    "Referenceforløbet bliver ikke mestret under F02 (B kun dækket af m2); den forkerte diagnostik m6 kan ikke dække B.",
    "m2 er svær at gætte; diagnostikken m6 forbliver svag og forkert.",
    "Intentionen er diagnostikkens neutralitet. m2 er eneste mestringsunderstøttende B-observation.",
    "2 × is(tilstand)."),
  s("G01", "mastery-spec.test.mjs", "m2",
    "Forsinkelsesgrænsen: et tjek 19,99 timer efter klaret i dag er ikke nok, 20,01 timer er nok.",
    "dayOne() plus s3 lige under grænsen: ikke mestret; lige over: mestret.",
    "B er kun dækket af m2; F02 udelukker mestret lige over grænsen.",
    "m2 er svær at gætte; tidspunkterne er uændrede.",
    "Testen handler om tidsgrænsen for s3 (A). m2 er eneste B-observation; tilpasningen ændrer ingen tid.",
    "not(mestret), is(mestret)."),
  s("G05", "mastery-spec.test.mjs", "m2",
    "Sandt/falsk og små matchopgaver er hverken positiv eller negativ evidens.",
    "Referenceforløbet plus tf1, tf2, mp3 (rigtige eller forkerte) giver mestret og tre gættelig_form-koder; kun gættelige former giver ikke klaret_i_dag eller mestret.",
    "Referenceforløbet bliver ikke mestret under F02; tf2 (B) er udelukket og kan ikke dække B.",
    "m2 er svær at gætte; tf2 forbliver en gættelig form.",
    "Intentionen er, at gættelige former udelukkes. tf2 skal forblive gættelig; m2 er eneste B-observation, der kan tælle.",
    "2 × is(mestret), 2 × antal gættelig_form, not(klaret_i_dag, mestret)."),
  s("G06", "mastery-spec.test.mjs", "m2",
    "Delvise svar er hverken positiv eller negativ evidens.",
    "Referenceforløbet plus delvis repetition m4 dag 4: mestret og koden delvis.",
    "Referenceforløbet bliver ikke mestret under F02; den delvise m4 tæller ikke.",
    "m2 er svær at gætte; m4 forbliver delvis og svag.",
    "Det delvise svar er testens emne og må ikke ændres; m2 er eneste B-observation, der kan tælle.",
    "is(mestret), codes indeholder delvis."),
  s("G07", "mastery-spec.test.mjs", "m2",
    "Ukendte hints er hverken positiv eller negativ evidens.",
    "dayOne() plus s3 med ukendte hints: ikke mestret, hints_ukendt. Referenceforløbet plus forkert m4 med ukendte hints: mestret.",
    "Referenceforløbet bliver ikke mestret under F02 (B kun dækket af m2); den forkerte m4 med ukendte hints tæller ikke.",
    "m2 er svær at gætte; s3 og m4 med ukendte hints er uændrede.",
    "Opgaverne med ukendte hints (s3, m4) er testens emne og ændres ikke; m2 er eneste B-observation.",
    "not(mestret), codes indeholder hints_ukendt, is(mestret)."),
  s("G08", "mastery-spec.test.mjs", "m2",
    "Holdt-tilbage-opgaver påvirker aldrig folden.",
    "Referenceforløbet plus en holdt-tilbage m4 (rigtig eller forkert): mestret, referencens kerne, koden holdt_tilbage.",
    "Referenceforløbet bliver ikke mestret under F02; den holdt-tilbage m4 tæller ikke.",
    "m2 er svær at gætte; m4 forbliver holdt tilbage og svag.",
    "Den holdt-tilbage opgave skal forblive uden virkning; m2 er eneste B-observation, der kan tælle. Tilpasningen er ens i sammenligningens to sider.",
    "2 × is(mestret), 2 × deepEqual af kernen, 2 × codes indeholder holdt_tilbage."),
  p("P01", "Determinisme: samme input giver byte-identisk resultat.", "anker is(mestret) og egenskabens deepEqual-sammenligninger."),
  p("P02", "Rækkefølgen af input er ligegyldig: samme hændelser i en anden rækkefølge giver samme vurdering.", "anker is(mestret) og egenskabens sammenligninger på tværs af rækkefølger."),
  p("P03", "Idempotens: gentagne leverancer ændrer ikke vurderingen.", "anker is(mestret) og egenskabens sammenligninger med dubletter."),
  p("P04", "Niveau, XP, svartid og hjælpemidler ændrer intet.", "anker is(mestret) og egenskabens sammenligninger med irrelevante felter."),
  p("P05", "Forkerte diagnostiske svar og quizsvar ændrer aldrig tilstanden.", "anker is(mestret) og egenskabens sammenligninger med tilføjede forkerte diagnostiske svar og quizsvar."),
  p("P06", "Replay til tidspunkt t svarer til kun at kende hændelserne til og med t.", "anker is(mestret) og egenskabens replay-sammenligninger."),
  p("P07", "Tidsforskydning af hele forløbet ændrer ikke vurderingen.", "anker is(mestret) og egenskabens sammenligninger efter tidsforskydning."),
  p("P08", "Monotoni: ét ekstra korrekt, gyldigt tjek sænker aldrig en påvist tilstand.", "anker is(mestret) og egenskabens monotonikontrol."),
  p("P09", "Vilkårligt mange svar på én opgave giver aldrig mestring.", "anker is(mestret) og egenskabens kontrol af, at én opgave aldrig giver mestring."),
  p("P10", "Ugyldige input giver aldrig undtagelse eller mestring.", "anker is(mestret) og egenskabens kontrol af ugyldige input."),
  p("P11", "Invariant: mestret hviler altid på gyldig evidens fra flere opgaver og dage.", "anker is(mestret) og egenskabens invariantkontrol."),
  s("X04", "fase04.test.mjs", "m2",
    "Genopfrisk ophæves ikke af den opgave, der fejlede (m4), heller ikke efter vinduet; en anden opgave (s2) ophæver den.",
    "Referenceforløbet, fejl på m4 dag 9 og korrekt m4 dag 17: genopfrisk; plus s2 dag 18: mestret.",
    "Uden stærk B før s2 opstår mestringen dag 1 ikke, og genopfrisk nås ikke.",
    "m2 er svær at gætte; m4 (den fejlede opgave) forbliver svag og uændret; s2 uændret.",
    "Testens emne er m4's rolle efter fejlen, så m4 ændres ikke. Første stærke B er s2 dag 18; før dét bærer m2 alene B.",
    "2 × is(tilstand)."),
  s("X07", "fase04.test.mjs", "m2",
    "Ustabilitet sænker sikkerheden, også når tilstanden er positiv (§7).",
    "Referenceforløbet, fejl på m4 dag 9, korrekt s2 dag 10: mestret med lav sikkerhed.",
    "Mestringen dag 1 opstår ikke uden stærk B; dag 10 bliver første mestring uden ustabilitetshistorik.",
    "m2 er svær at gætte (0,02); fejlen på m4 dag 9 og den stærke s2 dag 10 er uændrede.",
    "Testen handler om fejlen på m4 efter mestring. Mestringen dag 1 bæres af m2 som eneste B-observation; s2 er den senere, stærke repetition.",
    "is(mestret), confidence = lav."),
  s("X08", "fase04.test.mjs", "m2",
    "Ingen forklaring er negativ, heller ikke ved tilbagegang (A19); de centrale tilbagegangsovergange skal forekomme.",
    "Fire konstruerede forløb og 150 tilfældige historikker: ingen negativ forklaringstekst, og overgangene klaret_i_dag>øver, mestret>genopfrisk, genopfrisk>øver og genopfrisk>mestret forekommer.",
    "Uden stærk B opstår mestringerne i de konstruerede forløb (referenceforløbet) ikke, og overgangene fra mestret forekommer ikke (genopfrisk>øver og genopfrisk>mestret mangler).",
    "m2 er svær at gætte, men kun i de fire konstruerede forløb (styrkKonstrueret, X08_KONSTRUEREDE). De 150 tilfældige historikker køres helt uændret, også med m2 som svag opgave.",
    "Overgangene fra mestret bæres af de konstruerede forløb, som bygger på referenceforløbet; de tilfældige historikker prøver forklaringsteksterne bredt og må ikke ændres (samme princip som F-13). Tilpasningen rammer kun m2 i de konstruerede forløb; det fjerde forløb indeholder ikke m2.",
    "doesNotMatch for hver overgangsforklaring, 4 × overgangen findes.", "styrkKonstrueret"),
  s("X14", "fase04.test.mjs", "m2",
    "E25: fravær nedjusterer ikke mestring; tidligere mestring, aktualitet og behov for nyt tjek vises særskilt.",
    "Referenceforløbet dag 60: mestret, tidligere_mestret, nyt_tjek_anbefalet, evidensalder ≈ 59 dage; frisk dag 1: intet nyt tjek; fejl på m4 dag 61: genopfrisk med tidligere_mestret.",
    "Uden stærk B bliver referenceforløbet aldrig mestret, og genopfrisk nås ikke.",
    "m2 er svær at gætte (0,02); m4 forbliver svag, så tabet dag 61 bæres af samme svage repetition som før.",
    "Attributterne beskriver en påvist mestring; m2 er eneste B-observation i referenceforløbet.",
    "2 × is(tilstand), 2 × tidligere_mestret, 2 × nyt_tjek_anbefalet, evidens_alder_dage."),
  s("X15", "fase04.test.mjs", "m2",
    "Konfiguration C: to forsinkede tjek skal ligge på forskellige dage.",
    "Referenceforløbet: klaret_i_dag (ét forsinket er ikke nok); m3 samme dag: ikke mestret; m3 dag 2: mestret.",
    "B er kun dækket af m2; F02 udelukker mestret dag 2.",
    "m2 er svær at gætte; de forsinkede tjek (s3, m3) er uændrede.",
    "Testen handler om de forsinkede tjeks dage (A-opgaver). m2 er eneste B-observation.",
    "2 × is(tilstand), not(mestret)."),
  s("X16", "fase04.test.mjs", "m2",
    "Konfiguration B og D: den forsinkede opgaves styrke afgør, om ét forsinket tjek er nok.",
    "Svagt forsinket m3: ikke mestret (B og D); stærkt s3: mestret (B og D); m3 plus s5 dag 2: mestret (D).",
    "B er kun dækket af m2 i dayOne(); F02 udelukker de tre forventede mestringer.",
    "m2 er svær at gætte; de forsinkede A-opgaver (m3, s3, s5) er uændrede.",
    "Testen handler om styrken af det forsinkede tjek (A). B's styrke i basis er ikke testens emne; m2 er eneste B-observation.",
    "3 × is(mestret), 2 × not(mestret)."),
  s("X18", "fase04.test.mjs", "m2",
    "Replay: en rettelse efter vurderingstidspunktet bruges ikke.",
    "s3 forkert med en rettelse dag 5: ikke mestret dag 2, mestret dag 5.",
    "B er kun dækket af m2; F02 udelukker mestret dag 5.",
    "m2 er svær at gætte; rettelsen af s3 er uændret.",
    "Rettelsen rammer s3 (A) og er testens emne; m2 er eneste B-observation.",
    "not(mestret), is(mestret)."),
  s("X23", "fase04.test.mjs", "m4",
    "En opgave tæller højst én gang som forskellig opgave i hele historikken, også efter vinduet (§6.3).",
    "dayOne() og et forkert m3 dag 0; s1 og m2 igen dag 8: ikke klaret_i_dag; nye s3 og m4 dag 8: klaret_i_dag; dag 9: m1 tæller (var kun øvet, aldrig talt), m2 tæller ikke (talt dag 0), m5 tæller.",
    "Den nye basis dag 8 dækker B med m4 (0,5); m2 er allerede talt. F02 udelukker mestret dag 9. I første kald (før m4) blokerer F02 desuden, fordi B er udækket.",
    "m4 er svær at gætte (0,02); m2 forbliver svag og allerede talt. Under pilotmotoren bæres første kalds 'ikke klaret_i_dag' både af tællereglen og af F02; tællereglen er fortsat afgørende (med stærk B er udfaldet stadig øver, afprøvet i B0).",
    "Testens emne er, at m2 ikke kan tælle igen; derfor må m2 ikke ændres. m4 er den nye B-opgave i basis dag 8 og eneste stærke B-dækning, der kan tilføjes uden nye opgaver i forløbet (s2 og s6 ville ændre testens forløb). I kaldet med m2 dag 9 er F02 opfyldt af m4, så det er tællereglen, der udelukker mestring.",
    "2 × not(...), 3 × is(tilstand)."),
  s("Y02", "fase05.test.mjs", "m2",
    "P_REPEAT_FAIL_COUNTS: et forkert tjek på en genbrugt opgave er modstridende evidens.",
    "dayOne() plus forkert s1, m3, s3 dag 1: mestret med pilotreglen; med P_REPEAT_FAIL_COUNTS ikke mestret, og fejlen er ikke udelukket.",
    "B er kun dækket af m2; F02 udelukker mestret med pilotreglen.",
    "m2 er svær at gætte; den genbrugte, fejlede opgave s1 (A) er uændret.",
    "Testens emne er fejlen på s1. m2 er eneste B-observation; tilpasningen rører ikke den genbrugte opgave.",
    "is(mestret), not(mestret), assert.ok(fejlen ikke udelukket)."),
  s("Y04", "fase05.test.mjs", "m2",
    "P_RETENTION_STRICT: det forsinkede tjek skal være første besvarelse i målet efter pausen.",
    "Pilotregel: mestret; streng: klaret_i_dag med next_due 20 timer efter s3, mestret efter s5 dag 2; tilsvarende med en ugyldig opgave før tjekket.",
    "B er kun dækket af m2; F02 udelukker de tre forventede mestringer.",
    "m2 er svær at gætte; s1, s3, s5 og m5 er uændrede.",
    "Testen handler om rækkefølgen efter pausen (A-opgaver og en ugyldig opgave). m2 er eneste B-observation.",
    "5 × is(tilstand), next_due."),
  s("Y05", "fase05.test.mjs", "m2",
    "P_DELAYED_MIN_SPACING: to forsinkede tjek skal ligge mindst den angivne tid fra hinanden.",
    "s3 og s5 med 24 timers afstand: ikke mestret med kravet, mestret uden; s6 72 timer senere: mestret med kravet.",
    "B er kun dækket af m2 indtil s6 (dag 4); F02 udelukker mestret uden kravet.",
    "m2 er svær at gætte; s3, s5 og s6 er uændrede.",
    "Testen handler om afstanden mellem forsinkede tjek. Før s6 er m2 eneste B-observation; s6 er stærk og uændret.",
    "not(mestret), 2 × is(mestret)."),
  s("Y07", "fase05.test.mjs", "m2",
    "Sikkerhedsmodel v2: fejl før mestringen forhindrer 'høj', som v1 ikke ser.",
    "Forløbet 'shaky' (fejl på s1 og m1, derefter s2, m2, s3 og repetition s4): mestret/høj med v1, middel med v2. Forløbet 'clean' (s1, m2, s3, repetition s4): høj med v2.",
    "I 'shaky' er B stærkt dækket af tjekket s2, så F02 ændrer intet. I 'clean' er m2 eneste B-observation før repetitionen s4 dag 8; F02 flytter mestringen til dag 8, og 'høj' (retention) kan ikke påvises.",
    "m2 er svær at gætte i begge forløb. I 'clean' gør det mestringen på dag 1 mulig; i 'shaky' er udfaldet det samme som uden tilpasning.",
    "Skabelonpåstanden 'm2 er eneste B-dækning' gælder kun 'clean'. 'shaky' har s2. En udskiftning af m2 med en genkaldelsesopgave ville fjerne variationen i evidenstyper og ændre sikkerheden også under 0.3.0 (afprøvet); derfor ændres kun gætteloftet.",
    "is(mestret), 3 × confidence."),
  s("Y11", "fase05.test.mjs", "m2",
    "En registreret eksponering lige før et tjek genstarter uret (spec R3).",
    "dayOne() plus s3 dag 1: mestret; med en eksponering kl. 0,9 dag 1: ikke mestret.",
    "B er kun dækket af m2; F02 udelukker mestret i første kald.",
    "m2 er svær at gætte; eksponeringerne er uændrede.",
    "Testens emne er eksponeringen før s3; m2 er eneste B-observation.",
    "is(mestret), not(mestret)."),
  s("Y13", "fase05.test.mjs", "m2",
    "Sikkerhedsmodel v2: 'høj' kræver evidens på mindst 3 forskellige dage.",
    "s1 og m2 kl. 00:30, s3 kl. 21:48 samme dag, repetition s4 dag 9: mestret/høj med v1, middel med v2 (kun 2 dage).",
    "m2 er eneste B-observation før repetitionen s4; F02 flytter mestringen til dag 9, og retention (og dermed høj under v1) kan ikke påvises.",
    "m2 er svær at gætte; tidspunkterne er uændrede, så forløbet stadig kun har 2 dage.",
    "Testen handler om antallet af dage. Tilpasningen af m2 ændrer ingen tid og bevarer variationen i evidenstyper (se Y07).",
    "is(mestret), 2 × confidence."),
  s("Y18", "fase06.test.mjs", "m2",
    "P_REPEAT_FAIL_DEDUP: gentagelser af samme fejl får ikke uforholdsmæssig vægt i genopfrisk.",
    "dayOne() og m3 dag 1: mestret; tre fejl på s1 dag 2: øver uden dedup, genopfrisk med dedup.",
    "B er kun dækket af m2; F02 udelukker mestringen dag 1, og genopfrisk nås ikke.",
    "m2 er svær at gætte; de gentagne fejl på s1 (A) er uændrede.",
    "Testens emne er de gentagne fejl på s1; m2 er eneste B-observation.",
    "3 × is(tilstand)."),
  s("Y19", "fase06.test.mjs", "m2",
    "P_MASTERY_RECENT_WINDOW: tidligere fejl blokerer mestring, men glider ud af vinduet, så reel læring anerkendes.",
    "Fire fejl (s2, s3, s5, s6) før dayOne() og m3: mestret med pilotreglen, klaret_i_dag med vinduet; efter m4–m6 og et ekstra tjek dag 3: mestret.",
    "B's stærke opgaver s2 og s6 er besvaret forkert; korrekt B er kun m2 (og senere de svage m4, m6). F02 udelukker begge forventede mestringer.",
    "m2 er svær at gætte; de fejlede stærke opgaver og de svage m4, m6 er uændrede.",
    "Testens emne er de tidligere fejl i vinduet; de må ikke ændres. m2 er eneste korrekte, mestringsunderstøttende B-observation med en mulig stærk version.",
    "4 × is(tilstand)."),
  k("X03", "fase04.test.mjs",
    "Gætteproduktet afgør, når den stærke opgave ligger på grænsen (g = 0,05).",
    "s1 (A, 0,05) og m2 (B, 0,5) plus m3: produkt 0,0125 > 0,01, ikke mestret; plus s3 (0,05): produkt 0,00125, mestret.",
    "Med A og B kritiske kræver F02 en stærk B; m2 er svag, så det andet kald fejler. Under F02 er produktet altid ≤ 0,05 × 0,05 = 0,0025, så grænsen kan ikke prøves med to kritiske delkompetencer (CI-F1).",
    "Isoleret regeltest med én kritisk delkompetence: samme forløb, men A er eneste kritiske delkompetence. B er fortsat delmål på opgaverne (m2), men ikke kritisk; målet har ingen delmålsliste ud over de kritiske. Grænsen prøves uændret.",
    "Testens emne er gætteproduktets grænse. Den kan kun udtrykkes med én kritisk delkompetence under F02; en stærk m2 ville flytte produktet og ødelægge grænsen. Produktreglen er afgørende begge veje (B0: kald 1 bliver mestret ved P_SET_GUESS_MAX 0,02, kald 2 fejler ved 0,001).",
    "not(mestret), is(mestret)."),
  k("Y06", "fase05.test.mjs",
    "P_DELAYED_QUALITY_WAIVER: antal forsinkede tjek følger basisevidensens kvalitet (1, 2 eller 3).",
    "Høj kvalitet (s1, s2): 1 forsinket tjek; middel (s1, m2): 2; lav (s1, svag s3): 3.",
    "Med A og B kritiske kræver F02 en stærk B i 'middel'; m2 er svag, så niveauet kan ikke bære mestring (CI-F1).",
    "Isoleret regeltest med én kritisk delkompetence: A er eneste kritiske delkompetence. B er fortsat delmål på opgaverne (s2, m2), men ikke kritisk. Alle tre niveauer prøves uændret.",
    "Niveauet 'middel' er netop én stærk opgave plus variation via B's svage m2; en stærk m2 ville gøre det til 'høj' (B0: så er ét forsinket tjek nok). Kun ændringen af de kritiske delkompetencer bevarer niveauet.",
    "3 × is(mestret), 3 × not(mestret)."),
  k("Y14", "fase05.test.mjs",
    "Sikkerhedsmodel v2: 'høj' kræver mindst 2 forskellige stærke opgaver.",
    "s1 (stærk), m2, m3 og repetition m4: mestret/høj med v1, middel med v2 (kun én stærk opgave).",
    "Med A og B kritiske kræver F02 allerede en stærk B for selve mestringen; v2-kravet kan ikke prøves (CI-F1).",
    "Isoleret regeltest med én kritisk delkompetence: A er eneste kritiske delkompetence. B er fortsat delmål på opgaverne (m2, m4), men ikke kritisk. v2-kravet prøves uændret.",
    "Testens emne er, at én stærk opgave ikke er nok til 'høj'. En stærk m2 ville give to stærke opgaver og fjerne testens pointe (B0: med to stærke opgaver giver v2 'høj').",
    "is(mestret), 2 × confidence."),
];

export const FORVENTNINGER = Object.freeze(Object.fromEntries(LISTE.map((x) => [x.id, Object.freeze(x)])));

/** Den versionsspecifikke forventning for et testtilfælde, eller null (fx altid for den historiske motor 0.3.0). */
export function forventningFor(engineVersion, caseId) {
  if (typeof engineVersion !== "string" || !GÆLDER_FOR.includes(engineVersion)) return null;
  return Object.hasOwn(FORVENTNINGER, caseId) ? FORVENTNINGER[caseId] : null;
}

/** Den deklarerede delkompetences observation er mestringsunderstøttende og stærk (kontraktens formulering, ikke motorens kode). */
const stærkUnderstøttende = (x, sub) => x?.subgoal_id === sub && x.outcome === "correct" && (x.mode === "check" || x.mode === "review")
  && x.hints_used === 0 && x.derived !== true && x.item_valid !== false && x.held_out !== true
  && typeof x.guess_ceiling_partial === "number" && x.guess_ceiling_partial <= 0.05;
/** Metamorf kontrolvariant: alle observationer af ANDRE delkompetencer gøres stærke; den deklarerede forbliver uændret. */
export const styrkAndre = (inp, sub) => {
  if (!inp || typeof inp !== "object" || !Array.isArray(inp.attempts)) return inp;
  return { ...inp, attempts: inp.attempts.map((x) => (x && typeof x === "object" && x.subgoal_id !== sub ? { ...x, guess_ceiling_partial: 0.02 } : x)) };
};

/**
 * Kører testtilfældet `c` mod pilotmotoren `fold` med forventningen `fv`. Testfunktionen får pilotmotorens output for
 * det tilpassede fixture og kører med alle sine assertions uændret. Bagefter kontrolleres F02 på det historiske fixture
 * ud fra kontraktens ordlyd (reviewfund F-2), ikke ud fra motorens implementering:
 *
 *   K1 (diagnose på det afgørende tidspunkt). For hvert kald, hvor det tilpassede fixture er mestret, vurderes begge
 *      fixtures på tidspunktet for den tilpassede mestring (motorens `now` = overgangstidspunktet; senere poster er
 *      fremtidige) og på kaldets eget tidspunkt. Mindst ét sådant tidspunkt skal vise: tilpasset mestret, historisk ikke mestret, den deklarerede
 *      delkompetence i delmål_uden_stærk_evidens og utilstrækkeligheden mangler_dækning. Fanger en motor, der stadig
 *      blokerer, men ikke længere diagnosticerer (MUT-B), og en, der slet ikke blokerer (MUT-A).
 *   K2 (metamorf: delkompetencen er afgørende). På hvert af disse tidspunkter, hvor den deklarerede delkompetence endnu
 *      ikke har nogen stærk, mestringsunderstøttende observation (dvs. hvor F02 udelukker mestring), gøres alle ANDRE delkompetencers
 *      observationer stærke i det historiske fixture. Ifølge F02 er mestring stadig udelukket, og den deklarerede
 *      delkompetence er stadig udækket. Fanger en motor, der erstatter F02 med en regel om antal stærke opgaver uanset
 *      delkompetence (MUT-C).
 *   I1. Intet kald på det historiske fixture er mestret med en udækket kritisk delkompetence.
 *   I2. En regelbaseret mestring på det historiske fixture forudsætter en stærk, mestringsunderstøttende observation af
 *      den deklarerede delkompetence senest på mestringstidspunktet.
 * Kald med lærervurderinger indgår ikke (en lærervurdering er ikke regelbaseret mestring).
 */
export function kørMedForventning(c, fold, fv) {
  const tilpas = TILPASNINGER[fv.tilpasning.type];
  assert.equal(typeof tilpas, "function", `ukendt tilpasning ${fv.tilpasning.type}`);
  const sub = fv.udækket;
  const kald = [];
  const pilotFold = (inp, params, now) => {
    const tInp = tilpas(inp, fv.tilpasning.værdi);
    const t = fold(tInp, params, now);
    kald.push({ inp, tInp, params, o: fold(inp, params, now), t, lærer: Array.isArray(inp?.teacher_judgements) && inp.teacher_judgements.length > 0 });
    return t;
  };
  c.fn(pilotFold);
  const udækket = (r) => (Array.isArray(r?.attributes?.delmål_uden_stærk_evidens) ? r.attributes.delmål_uden_stærk_evidens : []);
  const mangler = (r) => Array.isArray(r?.insufficiency) && r.insufficiency.includes("mangler_dækning");
  const førsteMestring = (r) => {
    const x = Array.isArray(r?.transitions) ? r.transitions.find((y) => y?.to === "mestret") : undefined;
    return x && typeof x.at === "string" ? x.at : null;
  };
  let k1 = 0, k2 = 0, prøver = 0;
  for (const x of kald) {
    if (x.lærer) continue;
    const P = førsteMestring(x.t);
    if (P === null) continue;
    prøver++;
    const afgørende = (r, tt) => tt?.state === "mestret" && r?.state !== "mestret" && udækket(r).includes(sub) && mangler(r);
    if (afgørende(fold(x.inp, x.params, P), fold(x.tInp, x.params, P)) || afgørende(x.o, x.t)) k1++;
    // K2 gælder kun, hvor F02 faktisk udelukker mestring: den deklarerede delkompetence har ingen stærk,
    // mestringsunderstøttende observation på eller før tidspunktet.
    if ((Array.isArray(x.inp?.attempts) ? x.inp.attempts : []).some((y) => stærkUnderstøttende(y, sub) && Date.parse(y.answered_at) <= Date.parse(P))) continue;
    k2++;
    const o2 = fold(styrkAndre(x.inp, sub), x.params, P);
    assert.notEqual(o2?.state, "mestret", `${c.id}: K2 mestret ${P}, selv om ${sub} kun er svagt dækket (kun andre delkompetencer er gjort stærke)`);
    assert.ok(udækket(o2).includes(sub), `${c.id}: K2 ${sub} mangler i delmål_uden_stærk_evidens ${P} (${JSON.stringify(udækket(o2))})`);
  }
  assert.ok(prøver > 0, `${c.id}: det tilpassede fixture blev aldrig mestret; tilpasningen prøver ikke F02`);
  assert.ok(k2 > 0, `${c.id}: K2 blev aldrig prøvet (intet tidspunkt, hvor ${sub} kun er svagt dækket)`);
  assert.ok(k1 > 0, `${c.id}: K1 F02 viser sig ikke på det historiske fixture på det afgørende tidspunkt (blokeret, ${sub} i delmål_uden_stærk_evidens og mangler_dækning)`);
  for (const { inp, o, lærer } of kald) {
    if (lærer) continue;
    if (udækket(o).length > 0) assert.notEqual(o.state, "mestret", `${c.id}: I1 mestret trods udækket kritisk delkompetence ${udækket(o)}`);
    const tm = førsteMestring(o);
    if (tm === null) continue;
    const stærk = (Array.isArray(inp?.attempts) ? inp.attempts : []).some((y) => stærkUnderstøttende(y, sub) && Date.parse(y.answered_at) <= Date.parse(tm));
    assert.ok(stærk, `${c.id}: I2 mestret ${tm} uden en stærk, mestringsunderstøttende observation af ${sub}`);
  }
}
