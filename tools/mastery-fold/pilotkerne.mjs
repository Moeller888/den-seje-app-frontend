// K8b: den ene godkendte LOKALE pilotvej. KUN SYNTETISK og lokalt; ingen produktionsmæssig proveniens eller autoritet.
//
// Pilotvejen samler de eksisterende komponenter uden at duplikere dem:
//   L2-katalogets validerede indgang (l2Grundlag) → læsemodellens strenge behandling (læs, "serverautoritativ")
//   → tidsvalideret motorindgang (fold-tidskontrakt, kaldt af læsemodellen) → den låste motor (fold.mjs)
//   med den versionerede pilotprofil (pilotprofil-0.1.0) og håndhævelse af blokerende mangler (her).
//
// Den godkendte lokale pilotkontrakt (K8b DEL 3): en vurdering med en blokerende mangel må ikke anvendes som grundlag for
// elevprogression, mestringstildeling, nedjustering, repetition, lærerinformation om dokumenteret mestring eller andre
// faglige beslutninger. Fire egenskaber holdes adskilt i outputtet:
//   A. faglig_tilstand      motorens beregnede tilstand; kun til stede, når vurderingen er anvendelig
//   B. anvendelig           om vurderingen må bruges som lokalt pilotgrundlag
//   C. proveniens           om oplysningerne har faktisk verificeret serverproveniens: altid false her (lokal validering)
//   D. empirisk_valideret   om vurderingsreglen er empirisk valideret: altid false (E8 er ikke godkendt)
// Der er ingen ny mestringstilstand. En blokeret vurdering har ingen faglig tilstand (heller ikke "ikke_påvist"):
// manglende gyldig evidens er ikke evidens for, at eleven mangler kompetencen.
//
// 0.2.0 (K8c): pilotvejen er entydigt bundet til motorversionen mastery-fold-0.4.0 (F02), valgt statisk her og kørt
// gennem tidskontraktens register. Den rapporterede motorversion og kodehash er den kørte motors (registret), og hvert
// resultat kontrolleres mod den (ellers pilotvej_brudt). Pilotprofilen (parametrene) er uændret: pilotprofil-0.1.0 med
// parameterhash 06c9b44b…ae32. Bindingen til motoren er en del af pilotkontrakten (pilotkontrakt_sha256), ikke af
// parametrene. Historisk genskabelse med motor 0.3.0 sker uden for pilotvejen (læs med { motor: "mastery-fold-0.3.0" }).
//
// 0.3.0 (F10): pilotvejen er statisk bundet til mastery-fold-0.5.0 (F02 som 0.4.0 + adskilte tidsfelter T1/T2/T3;
// senest_korrekte_evidens og evidens_alder_dage betyder nu mestringsunderstøttende evidens, se fold-0.5.0.mjs). En
// forbruger skal læse feltbetydningen ud fra spor.motor.version. Parametrene er uændrede. Motoren 0.4.0 bevares til
// historisk genskabelse uden for pilotvejen.
//
// Pilotvejen tager ingen parametre og ingen tilstand fra kalderen. Diagnostiske beregninger (fx et manipuleret katalog
// eller syntetiske scenarier) foretages med læsemodellen i tilstanden "udvikling", som er ikke-autoritativ og ikke er
// pilotvejen.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { læs, sha, BLOKERENDE_MANGLER, KODE, KODE_AFHÆNGIGHEDER, LAESEMODEL_VERSION } from "./laesemodel.mjs";
import { l2Grundlag, L2_VERSION } from "./l2-katalog.mjs";
import { kontrollérTid, TIDSKONTRAKT_VERSION, MOTORER } from "./fold-tidskontrakt.mjs";
import { PILOTPROFIL } from "./pilotprofil-0.1.0.mjs";

export const PILOTKERNE_VERSION = "pilotkerne-0.3.0";
/** Den eneste motorversion, pilotvejen bruger (statisk; kan ikke vælges af kalderen eller inputtet). */
export const PILOTMOTOR = "mastery-fold-0.5.0";
if (!Object.hasOwn(MOTORER, PILOTMOTOR)) throw new Error(`${PILOTKERNE_VERSION}: pilotmotoren ${PILOTMOTOR} findes ikke i tidskontraktens register`);
const kodeSha = (navn) => createHash("sha256").update(readFileSync(new URL(navn, import.meta.url))).digest("hex");
/** Hash af pilotkernens og pilotprofilens konkrete kode. */
export const PILOT_KODE = Object.freeze({ pilotkerne_kode_sha256: kodeSha("./pilotkerne.mjs"), pilotprofil_kode_sha256: kodeSha("./pilotprofil-0.1.0.mjs") });

/**
 * Informationsmangler: kendte mangler, der IKKE blokerer en afgrænset vurdering af aktuel kompetence, fordi deres
 * virkning er konservativ (de kan kun fjerne positiv evidens eller begrænse fortolkningen). De rapporteres altid.
 * Sondringen (K8b DEL 4): en mangel er kun ikke-blokerende, hvis den står her. Alt andet er blokerende: læsemodellens
 * BLOKERENDE_MANGLER, pilotkernens egne koder og enhver ny eller uklassificeret kode (fail-closed). Koder, der ikke kan
 * opstå i streng tilstand (mode_ukendt, opgaveversion_ukendt, rundekontrol_ikke_udført), står bevidst ikke her: optræder
 * de alligevel, er pilotvejen brudt, og vurderingen blokeres.
 */
export const INFORMATIONSMANGLER = Object.freeze({
  eksponeringshistorik_ukendt: "eksponeringshistorikken er ukendt (C1 åben). Vurderingen af aktuel kompetence er ikke blokeret, men dokumenterer ikke retention uden genopfriskning",
  hjælp_ukendt: "hjælpen på mindst én række er ukendt og overført som ukendt; den er udelukket som evidens (kun positiv evidens kan være fjernet, ellers er negativ_evidens_hjælp_ukendt også sat)",
  hjælp_dækning_ukendt: "rundens hjælp er ikke registreret dækket af L3-loggen (F07); rækken bærer ingen hjælpeautoritet",
  hjælp_ikke_krydstjekket: "ingen L3-hintlog er leveret; hints_used er ikke krydstjekket",
  hjælp_ikke_observeret_quiz_v1: "hints_used = 0 for quiz_v1 er en serverkonstant (L1), ikke en observation",
  afledt_kobling_kun_påvisning: "en afledt kobling bruges kun til påvisning (K2 G3 / K8.3)",
});

/** Pilotkernens egne blokeringskoder (ud over læsemodellens BLOKERENDE_MANGLER). */
export const PILOT_BLOKERINGER = Object.freeze({
  katalog_uverificeret: BLOKERENDE_MANGLER.katalog_uverificeret,
  negativ_evidens_hjælp_ukendt: BLOKERENDE_MANGLER.negativ_evidens_hjælp_ukendt,
  ingen_gyldig_evidens: "ingen række for (elev, mål) blev gyldig evidens; manglende gyldig evidens er ikke evidens for manglende kompetence, så der gives ingen faglig tilstand",
  pilotvej_brudt: "læsemodellens resultat er ikke fremstillet under pilotvejens betingelser (streng tilstand, verificeret L2-katalog, pilotprofilen)",
  uklassificeret_mangel: "manglen er ikke klassificeret som informationsmangel og behandles derfor som blokerende, indtil den er klassificeret",
});

/**
 * Klassificerer en vurderings mangler. Kun INFORMATIONSMANGLER er ikke-blokerende; alt andet blokerer (fail-closed).
 * @returns {{ blokerende: Array<{kode:string, klasse:string, forklaring:string}>, information: Array<{kode:string, forklaring:string}> }}
 */
export function klassificérMangler(mangler) {
  const blokerende = [], information = [];
  for (const kode of [...new Set(Array.isArray(mangler) ? mangler : [])].map(String).sort()) {
    if (Object.hasOwn(INFORMATIONSMANGLER, kode)) information.push({ kode, forklaring: INFORMATIONSMANGLER[kode] });
    else if (Object.hasOwn(BLOKERENDE_MANGLER, kode)) blokerende.push({ kode, klasse: "blokerende_mangel", forklaring: BLOKERENDE_MANGLER[kode] });
    else blokerende.push({ kode, klasse: "uklassificeret_mangel", forklaring: PILOT_BLOKERINGER.uklassificeret_mangel });
  }
  return { blokerende, information };
}

const obj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const dybFrys = (v) => { if (v && typeof v === "object") { for (const x of Object.values(v)) dybFrys(x); Object.freeze(v); } return v; };
const blok = (kode) => ({ kode, klasse: "pilotkerne", forklaring: PILOT_BLOKERINGER[kode] });
const PROVENIENS = Object.freeze({
  serververificeret: false,
  grundlag: "lokal_validering",
  forklaring: "pilotvejen kontrollerer lokalt (L2-prototype, læsemodellens strenge behandling, tidskontrakt). Det er ikke faktisk verificeret serverproveniens; inputtets fuldstændighed og oprindelse er kalderens påstand",
});
const FAST = Object.freeze({
  anvendelsesområde: "lokal_pilot",
  proveniens: PROVENIENS,
  empirisk_valideret: false,
});

/** Versioner og kodehashes for de komponenter, pilotvejen faktisk har kørt. */
const komponenter = () => ({
  motor: { version: PILOTMOTOR, kode_sha256: MOTORER[PILOTMOTOR].kode_sha256 },
  læsemodel: { version: LAESEMODEL_VERSION, kode_sha256: KODE.læsemodel_kode_sha256 },
  tidskontrakt: { version: TIDSKONTRAKT_VERSION, kode_sha256: KODE_AFHÆNGIGHEDER.tidskontrakt_kode_sha256 },
  l2: { version: L2_VERSION, kode_sha256: KODE_AFHÆNGIGHEDER.l2_kode_sha256 },
  pilotprofil: { version: PILOTPROFIL.version, parameter_sha256: PILOTPROFIL.parameter_sha256, parametre_version: PILOTPROFIL.parametre.version, kode_sha256: PILOT_KODE.pilotprofil_kode_sha256 },
  pilotkerne: { version: PILOTKERNE_VERSION, kode_sha256: PILOT_KODE.pilotkerne_kode_sha256 },
  // Den samlede pilotkontrakt: kerne, motor og profil. Ændres kun versionsmetadata (fx motorbindingen), ændres denne
  // hash, men parameterhashen (de faglige værdier) er uændret.
  pilotkontrakt_sha256: PILOTKONTRAKT_SHA256,
});
/** Pilotkontrakten: hvilken kerne, motor og parameterprofil der hører sammen (versionsmetadata, ikke faglige værdier). */
export const PILOTKONTRAKT = Object.freeze({ pilotkerne: PILOTKERNE_VERSION, motor: PILOTMOTOR, pilotprofil: PILOTPROFIL.version, parameter_sha256: PILOTPROFIL.parameter_sha256 });
const PILOTKONTRAKT_SHA256 = sha(PILOTKONTRAKT);

/** Tidligere anvendelige pilotvurderinger, kun som historik (aldrig aktuelle, aldrig grundlag for beslutninger her). */
function historikFor(tidligere, nowT) {
  const m = new Map();
  for (const v of Array.isArray(tidligere?.vurderinger) ? tidligere.vurderinger : []) {
    if (!obj(v) || v.anvendelig !== true || !obj(v.faglig_tilstand) || !obj(v.spor)) continue;
    const t = kontrollérTid(v.spor.vurderingstidspunkt) === "ok" ? Date.parse(v.spor.vurderingstidspunkt) : null;
    if (t === null || t > nowT) continue; // en "tidligere" vurdering efter vurderingstidspunktet er ikke historik
    m.set(`${v.elev}\u0000${v.mål}`, dybFrys(structuredClone({
      aktuel: false,
      vurderingstidspunkt: v.spor.vurderingstidspunkt,
      pilot_grundlag_sha256: v.pilot_grundlag_sha256 ?? null,
      faglig_tilstand: v.faglig_tilstand,
    })));
  }
  return m;
}

/**
 * Den lokale pilotvej.
 * @param {object} kilde  læsemodellens input (svarlog, instanser, runder, katalog fra L2's indgang, hintlog, ...).
 *   `tilstand` må kun være udeladt eller "serverautoritativ".
 * @param {string} now  vurderingstidspunkt (ISO med tidszone; tidskontrakten)
 * @param {{ tidligere?: object }} [opt]  en tidligere pilotoutput; dens anvendelige vurderinger vises som historik ved
 *   blokerede vurderinger. Den påvirker hverken anvendelighed eller faglig tilstand.
 */
export function vurdérPilot(kilde, now, { tidligere = null } = {}) {
  const fejl = (kode) => dybFrys({ pilotkerne: PILOTKERNE_VERSION, fejl: kode, ...FAST, motor_kørt: false, blokeringer: [], vurderinger: [] });
  if (kontrollérTid(now) !== "ok") return fejl("ugyldig_now");
  const nowT = Date.parse(now);
  if (!obj(kilde)) return fejl("ugyldig_kilde");
  // Kun "tilstand" og "katalog" læses før katalogkontrollen: et uverificeret katalog når aldrig motoren (og svarloggen
  // læses ikke).
  if (kilde.tilstand !== undefined && kilde.tilstand !== "serverautoritativ") return fejl("udviklingstilstand_er_ikke_pilotvej");
  const katalog = kilde.katalog;
  const g = l2Grundlag(katalog, now);
  const spor0 = { ...komponenter(), vurderingstidspunkt: now };
  const historik = historikFor(tidligere, nowT);
  if (!g.ok) {
    return dybFrys({
      pilotkerne: PILOTKERNE_VERSION, ...FAST, motor_kørt: false,
      katalog: { verificeret: false, grund: g.grund },
      blokeringer: [blok("katalog_uverificeret")],
      vurderinger: [],
      // Tidligere anvendelige vurderinger bevares som historik; de fremstilles ikke som aktuelle.
      historik: [...historik.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, h]) => ({ elev: k.split("\u0000")[0], mål: k.split("\u0000")[1], ...h })),
      spor: spor0,
    });
  }

  const ud = læs({ ...kilde, katalog, tilstand: "serverautoritativ" }, PILOTPROFIL.parametre, now, { motor: PILOTMOTOR });
  if (ud.fejl) return fejl(ud.fejl);
  // Den kørte motor (læsemodellens output fra tidskontraktens register) skal være pilotmotoren med dens kodehash.
  const motorOk = ud.motor === PILOTMOTOR && ud.motor_kode_sha256 === MOTORER[PILOTMOTOR].kode_sha256;
  const vurderinger = [];
  for (const r of ud.resultater) {
    const { blokerende, information } = klassificérMangler(r.mangler);
    // Pilotvejens betingelser kontrolleres på resultatet selv (ikke kun på indgangen).
    if (!(r.tilstand === "serverautoritativ" && r.autoritativ === true && r.katalog_proveniens === L2_VERSION
      && r.parametre_sha256 === PILOTPROFIL.parameter_sha256 && obj(r.katalog_grundlag)
      && motorOk && r.motor === PILOTMOTOR && (r.resultat?.ingen_evidensposter === true || r.resultat?.engine_version === PILOTMOTOR))) blokerende.push(blok("pilotvej_brudt"));
    if (r.resultat?.ingen_evidensposter === true) blokerende.push(blok("ingen_gyldig_evidens"));
    const spor = {
      ...spor0,
      katalog: { l2_version: L2_VERSION, katalog_sha256: r.katalog_grundlag?.katalog_sha256 ?? null, mål_version: r.mål_version, koblingsversioner: r.koblingsversioner, arv: r.katalog_grundlag?.arv ?? null },
      læsemodel_grundlag_sha256: r.grundlag_sha256, input_sha256: r.input_sha256,
    };
    const fælles = { elev: r.elev, mål: r.mål, spor, pilot_grundlag_sha256: sha(spor), informationsmangler: information, sporbarhed: r.sporbarhed };
    if (blokerende.length) {
      vurderinger.push({
        ...fælles, anvendelig: false, blokeringer: blokerende, faglig_tilstand: null,
        // Ingen automatisk op- eller nedjustering: progressionen er uændret, og en tidligere anvendelig vurdering
        // bevares som historik (aktuel: false).
        progression: "uændret",
        historik: historik.get(`${r.elev}\u0000${r.mål}`) ?? null,
      });
    } else {
      vurderinger.push({ ...fælles, anvendelig: true, blokeringer: [], faglig_tilstand: r.resultat, udfald_sha256: r.udfald_sha256 });
    }
  }
  return dybFrys({
    pilotkerne: PILOTKERNE_VERSION, ...FAST, motor_kørt: true,
    katalog: { verificeret: true, grund: null },
    blokeringer: [],
    vurderinger,
    afvisninger: {
      afvist_uden_mål: ud.afvist_uden_mål, afviste_rettelser: ud.afviste_rettelser, afviste_opgaveflag: ud.afviste_opgaveflag,
      afviste_inputklasser: ud.afviste_inputklasser, afviste_eksponeringer: ud.afviste_eksponeringer,
    },
    spor: { ...spor0, læsemodel_resultat_sha256: ud.resultat_sha256 },
  });
}
