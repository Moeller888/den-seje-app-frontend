// Lokal læsemodel (FASE 0.7 DEL 6; udvidet i FASE 0.8). KUN SYNTETISK. Isoleret prototype: ingen Supabase, ingen
// database, ingen netværk, ingen skrivning. Ren funktion af input + parametre + `now`.
//
// Formål: omsætte en serverautoritativ svarlog (H5 `question_attempts` + L1 K1-kolonner) og den versionerede kobling
// (K8) til gyldigt input for mestringsmotoren (`foldMastery`, mestringsspecifikation v0.2 §2), køre motoren pr. elev og
// læringsmål og returnere resultatet med fuld sporbarhed til de rækker og versioner, det bygger på.
//
// Ingen konkurrerende evidensarkitektur: læsemodellen OVERSÆTTER kun felter. Evidensreglerne (hints, mode, gætteloft,
// dubletter, rettelser, tid, afledte svar) ligger i motoren. Læsemodellen afviser kun det, motoren ikke kan se.
// Ukendt overføres som ukendt (null), aldrig som et gæt.
//
// Autoritative kilder (læst på origin/main 318a746e, 2026-12-15; intet ændret):
// - docs/learning-progression-l1-contracts.md: Grundregel (serveren bestemmer), K1 (kolonner), K2 (gamle svar:
//   G0 før loggen bruges ikke til mestring; quiz_v1 kun påvisning; objective_ids NULL kun via K8), K8 (versioneret
//   kobling, aldrig bagudrettet, ny version ved siden af den gamle, K8.6 ændret indhold).
// - supabase/migrations/20261103110000_l1_k1_attempt_context.sql (K1), 20261108043500 (L5 served_mode / L3 hint-log),
//   20261109043500 (K9 presented_at). Ingen af dem er anvendt i produktion.
// - D-330 learning-bridge/src/evidence.ts (sha256 3d4a7c1c…): kun kilden "server" kan blive evidens.
//
// 0.2.0 (FASE 0.8):
// - Målkatalog med versionerede koblinger (K8.1: gamle versioner slettes aldrig). En række tolkes under SIN EGEN
//   koblingsversion (øjebliksbilledet på rækken), aldrig under en senere (K1: "udfyldes aldrig bagudrettet").
// - Afledt kobling (K2 G3/K8): rækker med objective_ids = NULL kan kun bruges via en godkendt, versioneret afledt
//   kobling, og så kun som påvisning (`derived: true`, højst formodet_kendt; K8.3).
// - Gamle svar før loggen (K2 G0) er IKKE evidens: de rapporteres som aktivitet og kan foreslå et fagligt tjek.
// - Valgfri rundekontrol: rækkens mode/version/mål skal svare til serverens registrering af runden.
// - Rettelser: kun rettelser til egne rækker og til og med `now` føres videre; andre rapporteres.
// - Hash omfatter parametre, inputkontraktversion, målversion og koblingsversioner.
//
// 0.3.0 (FASE 0.9 DEL 9-10): TILLIDSGRÆNSE.
// - `kilde.tilstand` er "udvikling" (standard) eller "serverautoritativ". Kun i "serverautoritativ" er outputtet
//   markeret `autoritativ: true`. Et syntetisk `source: "server"` beviser ikke serverautoritet; det gør først
//   bindingen til serverens egen registrering af runden (elev, opgave, runde, mode, indholdsversion, mål).
// - "serverautoritativ" KRÆVER rundekontrol (ellers `fejl: "rundekontrol_påkrævet"`, ingen resultater) og afviser
//   rækker, hvis proveniens mangler eller strider: forkert elev, ukendt opgaveversion, ugyldig mode eller hjælp,
//   præsentation efter svaret. Intet manglende opgraderes stiltiende til gyldig evidens.
// - "udvikling" bevarer 0.2.0-adfærden (simulation og testadaptere) og markeres `autoritativ: false`.
// - Tre hashes pr. resultat: `input_sha256` (kanonisk motorinput), `grundlag_sha256` (vurderingsgrundlaget:
//   versioner, kodehashes, parametre, tidspunkt, tilstand, kontroller, brugte og afviste rækker, rettelser,
//   koblingsposter) og `udfald_sha256` (motorens resultat).
//
// 0.4.0 (K7, review af PR #804):
// - F01: i "serverautoritativ" afvises ALLE rettelser (`rettelse_uden_proveniens`). Ingen kontrakt registrerer i dag,
//   hvem der rettede, hvornår og på hvilket grundlag (G7; D-266 H4 er ikke etableret), så en rettelse i inputtet er
//   kun en påstand. En afvist rettelse når aldrig motoren og påvirker derfor hverken udfald, sikkerhed, tid eller
//   repetition. I "udvikling" kan syntetiske rettelser stadig demonstreres (ikke-autoritativt), men en rettelse
//   gælder kun én elevs række: `student_id` på rettelsen skal passe, og et række-id brugt af flere elever kræver det.
// - F04: H5 sætter `answered_at = now()` (transaktionens start) og `created_at = clock_timestamp()` i samme
//   transaktion (20261030211428_question_attempts_v2.sql), så `answered_at ≤ created_at` altid. En række, der påstår
//   at være besvaret efter sin registrering, er et umuligt tidsforløb og afvises (`tid_svar_efter_registrering`).
//   Det modsatte (registrering efter besvarelse) er normalt og afvises ikke. I "serverautoritativ" skal
//   `created_at` findes (H5: NOT NULL), ellers kan invarianten ikke kontrolleres.
// - F05 (læsemodellens del): i "serverautoritativ" skal et mål i kataloget have en ikke-tom liste af kritiske
//   delkompetencer; et manglende eller tomt felt omdannes ikke stiltiende til "ingen krav" (`mål_ufuldstændigt`).
//
// 0.5.0 (K8a): SAMLET TILLIDSGRÆNSE.
// - `TILLIDSKORT` klassificerer hver oplysningsklasse (besvarelser, præsentationer, opgaveversioner, koblinger, hjælp,
//   eksponeringer, bedømmelser, rettelser, opgaveflag, tidsstempler, faglige versionsrelationer) med status, kontrakt
//   og behandling i "serverautoritativ". Klasser med behandlingen "afvis" når aldrig motoren i streng tilstand. Et
//   inputfelt uden plads i kortet bruges aldrig og rapporteres (`afviste_inputklasser`).
// - F18: i "serverautoritativ" afvises ALLE opgaveflag (`opgaveflag_uden_proveniens`): et flag i inputtet er en
//   uverificeret påstand. En autoritativ tilbagetrækning af en opgaveversion kommer kun gennem L2-kataloget
//   (`item_valid`, tidsbestemt), som giver en faglig revurdering, og som ikke ændrer en historisk genskabelse.
// - F13: arv mellem målversioner accepteres kun fra et katalog produceret af L2's validerede indgang
//   (`erL2Katalog`; objektidentitet, ikke et inputfelt). I "serverautoritativ" skal hver brugt koblingsversion angive
//   den målversion, posterne blev koblet under (`mål_versioner`); afviger den fra målets version uden L2-indgangen,
//   afvises rækken (`kobling_arv_uverificeret`). Kun ét valideringssystem: L2 anvender arvereglerne, læsemodellen
//   kontrollerer blot, at de er anvendt.
// - F08: motoren kaldes kun gennem `fold-tidskontrakt.mjs`, og læsemodellens tidskontrol er tidskontraktens
//   (`kontrollérTid`): ét tidsvalideringssystem. Læsemodellen importerer ikke længere fold.mjs.
// - F07 (lokal del): i "serverautoritativ" bærer `hints_used` kun autoritet, når serverens registrering af runden
//   angiver, at L3-hintloggen dækker runden (`hjælp_registrering: "l3_log"`, FORSLAG), og loggen er leveret. Ellers
//   overføres hjælpen som ukendt (null → motorens `hints_ukendt`). En tom eller manglende log er ikke i sig selv
//   dokumentation for fravær af hjælp, og et selvangivet fravær af hjælpefunktion giver ikke autoritet.
// - K8a-afslutning (ejerordre "Afslutning af K8a", DEL 2-7):
//   · `autoritativ: true` betyder KUN, at læsemodellens strenge behandling er anvendt på et input, som kalderen
//     erklærer serverautoritativt. Det er IKKE bevis for produktionsmæssig proveniens: inputtet (svarlog, runder,
//     instanser, hintlog, katalog) er stadig kalderens påstand, og dets fuldstændighed kan ikke kontrolleres. Et resultat
//     er kun et sikkert lokalt vurderingsgrundlag, hvis `autoritativ` er true OG `mangler` ikke indeholder en kode fra
//     `BLOKERENDE_MANGLER` (FORSLAG; outputkontrakten er uændret).
//   · F13: kataloget bruges i streng tilstand kun som verificeret, når det kommer fra L2's indgang, er uændret og har et
//     foreneligt grundlagstidspunkt (`l2Grundlag`); så bruges L2's frosne kopi. Ellers er HELE kataloget uverificeret
//     (gætteloft, evidensklassifikation, kritiske delkompetencer, gyldighed, variantgruppe, godkendelse og
//     målversioner er selvangivne): blokerende mangel `katalog_uverificeret`. Én fælles regel, ingen særregel pr. felt.
//   · F07: et forkert svar, der tilbageholdes fra motoren, fordi hjælpen er ukendt, ugyldig eller modstridende, gør
//     vurderingen usikker (det fjerner negativ evidens): blokerende mangel `negativ_evidens_hjælp_ukendt`. Hjælpen
//     omklassificeres ikke; der er ingen ny mestringstilstand.
//   · Eksponeringer: `source: "server"` er selvangivet, og ingen kontrakt binder en eksponering til serverens
//     registrering (C1 er ikke besluttet). I motoren flytter en eksponering forsinkelsesuret og dermed mestring,
//     næste tjek og anbefalinger; den er altså ikke "kun aktivitet". I streng tilstand afvises alle eksponeringer
//     (`eksponering_uden_proveniens`), og historikken er ukendt (`eksponeringshistorik_ukendt`, ikke blokerende: C4).
//   · Sporbarhed: tidskontraktens og L2's kodehashes står i outputtet; et L2-katalog giver `katalog_grundlag`
//     (kataloghash samt målversion og arv pr. brugt koblingsversion).
// 0.6.0 (K8c): kontrolleret motorvalg. `læs(kilde, params, now, { motor })` kører motorversionen `motor` fra
//   tidskontraktens statiske register (standard: den historiske mastery-fold-0.3.0, uændret adfærd). Kun en kendt
//   versionsstreng accepteres (ellers `ukendt_motor`); inputtet (`kilde`) kan ikke vælge motor. Outputtets `motor` og
//   `motor_kode_sha256` er den kørte motors (registret; tidskontrakten afviser et engine_version, der afviger).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { foldMasteryMedTidskontrakt, kontrollérTid, TIDSKONTRAKT_VERSION, MOTORER, STANDARDMOTOR, kendtMotor } from "./fold-tidskontrakt.mjs";
import { l2Grundlag, L2_VERSION } from "./l2-katalog.mjs";

export const LAESEMODEL_VERSION = "laesemodel-0.6.0";
const kodeSha = (navn) => createHash("sha256").update(readFileSync(new URL(navn, import.meta.url))).digest("hex");
/** Hash af motorens og læsemodellens konkrete kode (versionsnavnet alene beviser ikke, hvilken kode der kørte). */
/** Standardmotorens (fold.mjs) og læsemodellens kodehash. 0.6.0: outputtet bruger den KØRTE motors hash (MOTORER). */
export const KODE = Object.freeze({ motor_kode_sha256: kodeSha("./fold.mjs"), læsemodel_kode_sha256: kodeSha("./laesemodel.mjs") });
/** 0.5.0: koden for tidskontrakten og L2-indgangen indgår i vurderingsgrundlaget. */
export const KODE_AFHÆNGIGHEDER = Object.freeze({ tidskontrakt_kode_sha256: kodeSha("./fold-tidskontrakt.mjs"), l2_kode_sha256: kodeSha("./l2-katalog.mjs") });

/**
 * 0.5.0: den samlede tillidsgrænse. Én post pr. oplysningsklasse. `felter` er de inputfelter i `kilde`, klassen
 * ankommer gennem (tom: klassen ankommer inde i andre felter). `streng` er behandlingen i "serverautoritativ":
 *   brug           kun efter læsemodellens bindings- og kontraktkontrol
 *   kun_aktivitet  påvirker højst seneste aktivitet eller et forslag om fagligt tjek, aldrig evidens
 *   afvis          når aldrig motoren; rapporteres
 *   styring        styrer læsemodellen; ingen faglig oplysning
 */
export const TILLIDSKORT = Object.freeze({
  besvarelser: Object.freeze({ felter: ["svarlog"], status: "serverautoritativ", kontrakt: "H5 question_attempts + K1", streng: "brug" }),
  opgavepræsentationer: Object.freeze({ felter: ["instanser", "runder"], status: "serverautoritativ", kontrakt: "H5 instanser, L5 served_mode, K9 presented_at, G1-FORSLAG", streng: "brug" }),
  opgaveversioner: Object.freeze({ felter: [], status: "serverautoritativ", kontrakt: "K1 question_content_sha256 = rundens served version; tilbagetrækning kun via L2 (F18)", streng: "brug" }),
  læringsmålskoblinger: Object.freeze({ felter: ["katalog"], status: "godkendt_grundlag", kontrakt: "K8 versioneret kobling; verificeret kun via L2-indgangen med foreneligt grundlag (F13), ellers blokerende katalog_uverificeret", streng: "brug" }),
  hjælp: Object.freeze({ felter: ["hintlog"], status: "serverautoritativ_med_dækning", kontrakt: "L3 hintlog; dækning: runde.hjælp_registrering = l3_log (FORSLAG, F07); tilbageholdt negativ evidens er blokerende", streng: "brug" }),
  eksponeringer: Object.freeze({ felter: ["eksponeringer", "eksponering_kendt"], status: "uverificeret", kontrakt: "D-382 introduktion; source = server er selvangivet; proveniens afventer C1. Flytter motorens forsinkelsesur", streng: "afvis" }),
  bedømmelser: Object.freeze({ felter: [], status: "uverificeret", kontrakt: "kun grading = auto; lærerbedømmelse afventer D-266 H4 (G7)", streng: "afvis" }),
  rettelser: Object.freeze({ felter: ["rettelser"], status: "uverificeret", kontrakt: "ingen (G7; D-266 H4 ikke etableret) (F01)", streng: "afvis" }),
  opgaveflag: Object.freeze({ felter: ["opgaveflag"], status: "uverificeret", kontrakt: "ingen; autoritativ tilbagetrækning via L2 (F18)", streng: "afvis" }),
  tidsstempler: Object.freeze({ felter: [], status: "serverautoritativ", kontrakt: "H5 answered_at ≤ created_at (F04); fold-tidskontrakt (F08)", streng: "brug" }),
  faglige_versionsrelationer: Object.freeze({ felter: [], status: "godkendt_grundlag", kontrakt: "L2 A1/B/C/D og A2 (F06); arv kun via L2-indgangen (F13)", streng: "brug" }),
  gamle_svar: Object.freeze({ felter: ["gamle_svar"], status: "kun_aktivitet", kontrakt: "K2 G0 (før loggen)", streng: "kun_aktivitet" }),
  styring: Object.freeze({ felter: ["tilstand"], status: "styring", kontrakt: "læsemodellen", streng: "styring" }),
});
const FELT_KLASSE = new Map(Object.entries(TILLIDSKORT).flatMap(([klasse, p]) => p.felter.map((f) => [f, klasse])));
const afvisesStrengt = (felt) => TILLIDSKORT[FELT_KLASSE.get(felt)]?.streng === "afvis";
export const TILSTANDE = Object.freeze(["udvikling", "serverautoritativ"]);
const K1_MODES = new Set(["quiz_v1", "diagnostic", "practice", "check", "review", "application"]);
/** Den inputkontrakt, motorinputtet følger. */
export const INPUTKONTRAKT = "mestringsspecifikation-v0.2";

/** Læsemodellens egne afvisningskoder (motorens koder står i motorens `excluded`). */
export const AFVISNINGSKODER = Object.freeze({
  kilde_ikke_server: "rækken kommer ikke fra serveren (D-330: kun server kan blive evidens)",
  ugyldig_række: "rækken mangler id eller elev, eller har en ugyldig form",
  endnu_ikke_modtaget: "rækken var ikke registreret på opgørelsestidspunktet (created_at > now)",
  tid_uden_zone: "tidspunktet mangler eksplicit tidszone; læsemodellen gætter ikke (C7)",
  mål_ukendt: "objective_ids mangler (K1 er NULL), og ingen godkendt afledt kobling dækker opgaven",
  koblingsversion_ukendt: "rækkens koblingsversion findes ikke eller er ikke godkendt i kataloget",
  opgave_ukendt: "question_instance_id kan ikke føres til en opgave",
  kobling_mangler: "ingen koblingspost for (opgave, indholdshash, mål) i rækkens koblingsversion",
  kobling_modstrid: "koblingsversionen har flere forskellige poster for samme (opgave, indholdshash, mål)",
  submission_konflikt: "to forskellige rækker med samme (elev, submission_id); ingen af dem bruges",
  mål_uden_katalog: "målet findes ikke i målkataloget",
  runde_ukendt: "rundekontrol er slået til, men serveren har ingen registrering af rækkens runde",
  runde_modstrid: "rækkens mode, version eller mål afviger fra serverens registrering af runden",
  rettelse_uden_række: "rettelsen peger på en række, der ikke bruges for nogen elev og mål",
  ugyldig_rettelse: "rettelsen mangler id, gyldigt udfald eller tidspunkt med tidszone",
  fremtidig_rettelse: "rettelsen er registreret efter opgørelsestidspunktet",
  // 0.3.0, kun i tilstanden "serverautoritativ":
  proveniens_mangler: "rækken eller runden mangler den binding til elev og instans, serveren skal registrere",
  forkert_elev: "rækkens elev er ikke den elev, serveren registrerede instansen eller runden til",
  opgaveversion_ukendt: "indholdsversionen (question_content_sha256) er ukendt på rækken eller runden",
  mode_ugyldig: "mode mangler eller er ikke en K1-værdi",
  hjælp_ugyldig: "hints_used mangler eller ligger uden for 0–3 (K1)",
  præsentation_modstrid: "runden er registreret præsenteret efter svaret (K9)",
  bedømmelse_ikke_endelig: "lærerbedømt række: bedømmelsen kan i dag overskrives (G7) og afventer D-266 H4; ikke evidens endnu",
  hjælp_modstrid: "hints_used afviger fra antallet af forskellige hjælpeniveauer i serverens L3-log for runden",
  // 0.4.0 (K7):
  rettelse_uden_proveniens: "serverautoritativ: rettelsen har ingen verificerbar proveniens (G7; afventer D-266 H4) og bruges ikke",
  rettelse_forkert_elev: "rettelsens student_id ejer ikke en brugt række med dette id",
  rettelse_tvetydig_elev: "række-id'et bruges af flere elever, og rettelsen angiver ikke student_id",
  tid_svar_efter_registrering: "answered_at ligger efter created_at; H5 sætter begge i samme transaktion, så forløbet er umuligt",
  tid_registrering_mangler: "serverautoritativ: created_at mangler (H5: NOT NULL), så tidsforløbet kan ikke kontrolleres",
  mål_ufuldstændigt: "serverautoritativ: målet mangler en ikke-tom liste af kritiske delkompetencer i kataloget",
  // 0.5.0 (K8a):
  tid_ugyldig: "tidspunktet har en ugyldig tidszone eller kalenderdato (fold-tidskontrakt)",
  opgaveflag_uden_proveniens: "serverautoritativ: opgaveflaget er en uverificeret påstand; autoritativ tilbagetrækning sker kun via L2-kataloget",
  kobling_målversion_ukendt: "serverautoritativ: koblingsversionen angiver ikke, under hvilken målversion posterne blev koblet",
  kobling_arv_uverificeret: "serverautoritativ: koblingen er lavet under en anden målversion, og arven er ikke anvendt af L2's validerede indgang",
  inputklasse_uden_kontrakt: "inputfeltet har ingen plads i tillidskortet og bruges ikke",
  // K8a-afslutning:
  eksponering_uden_proveniens: "serverautoritativ: eksponeringen er en uverificeret påstand (C1 ikke besluttet) og når ikke motoren",
});

/**
 * K8a-afslutning (FORSLAG): mangler, der gør et resultat usikkert som lokalt vurderingsgrundlag, selv om
 * `autoritativ` er true. Ingen af dem ændrer motorens resultat; de skal læses sammen med det.
 */
export const BLOKERENDE_MANGLER = Object.freeze({
  katalog_uverificeret: "serverautoritativ: kataloget kommer ikke uændret fra L2's indgang med et foreneligt grundlag; dets faglige indhold er selvangivet",
  negativ_evidens_hjælp_ukendt: "serverautoritativ: et forkert svar er tilbageholdt, fordi hjælpen er ukendt, ugyldig eller modstridende; manglende metadata kan have forbedret vurderingen",
});

const MOTOR_UDFALD = new Set(["correct", "incorrect", "partial", "ungraded"]);
// F08 (0.5.0): ét tidsvalideringssystem; tidskontraktens kontrol er også læsemodellens.
const tid = (s) => (kontrollérTid(s) === "ok" ? Date.parse(s) : null);
/** `tid_ugyldig`: en zone er angivet, men zonen eller kalenderdatoen er ugyldig. Ellers (ingen gyldig form) `tid_uden_zone`. */
const ISO_FORM_MED_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const tidKode = (...xs) => (xs.some((s) => typeof s === "string" && ISO_FORM_MED_ZONE.test(s) && kontrollérTid(s) !== "ok") ? "tid_ugyldig" : "tid_uden_zone");
const str = (s) => typeof s === "string" && s.length > 0;
const arr = (a) => (Array.isArray(a) ? a : []);
const obj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const ver = (v) => (Number.isInteger(v) && v >= 1 ? v : str(v) ? v : null);

/** Kanonisk JSON (sorterede nøgler) til hash og sammenligning. */
export function kanonisk(v) {
  if (Array.isArray(v)) return `[${v.map(kanonisk).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort(byStr).filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${kanonisk(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
export const sha = (v) => createHash("sha256").update(kanonisk(v)).digest("hex");

const OUTCOME = (r) => (r.was_correct === true ? "correct" : r.was_correct === false ? "incorrect" : "ungraded");
const META = ["subgoal_id", "evidence_kind", "guess_ceiling_partial", "form", "pair_count", "difficulty_tier", "transfer_distance", "variant_group", "item_valid"];

/**
 * Bygger opslag over én koblingsversion. Modstridende poster for samme nøgle markeres (bruges ikke).
 * @returns {Map<string, object|"modstrid">}
 */
function indeksér(version) {
  const m = new Map();
  for (const p of arr(version?.poster)) {
    if (!obj(p) || !str(p.question_id) || !str(p.objective_id)) continue;
    const k = `${p.question_id}\u0000${p.question_content_sha256 ?? ""}\u0000${p.objective_id}`;
    const meta = Object.fromEntries(META.map((f) => [f, p[f] ?? null]));
    const prev = m.get(k);
    if (prev === undefined) m.set(k, meta);
    else if (prev !== "modstrid" && kanonisk(prev) !== kanonisk(meta)) m.set(k, "modstrid");
  }
  return m;
}

/**
 * @param {object} kilde
 * @param {Array<object>} kilde.svarlog  H5 + K1-rækker: id, source, student_id, question_instance_id, attempt_no,
 *   submission_id, grading, was_correct, answered_at, created_at, mode, hints_used, objective_ids,
 *   objective_mapping_version, question_content_sha256.
 * @param {Record<string,{question_id:string}>} kilde.instanser  question_instance_id → opgave (H5 har ikke question_id)
 * @param {object} kilde.katalog  { mål: [{ objective_id, objective_version, critical_subgoals }],
 *   koblingsversioner: [{ mapping_version, godkendt, poster: [{ question_id, question_content_sha256, objective_id,
 *   subgoal_id, evidence_kind, guess_ceiling_partial, form, pair_count?, difficulty_tier?, transfer_distance?,
 *   variant_group?, item_valid }] }],
 *   afledt_kobling?: { mapping_version, godkendt, poster: [{ question_id, objective_ids }] } }
 * @param {Record<string,object>} [kilde.runder]  `${instance}#${attempt_no}` → serverens registrering af runden:
 *   { served_mode|null, served_content_sha256|null, objective_ids|null, objective_mapping_version|null,
 *     hjælp_registrering?: "l3_log" (0.5.0, FORSLAG, F07) }. Koblingsversioner bærer i streng tilstand
 *   `mål_versioner: { objective_id: målversion ved koblingen }` (0.5.0, F13).
 *   Mangler feltet, foretages ingen rundekontrol (og det fremgår af `kontroller`).
 * @param {Array<object>} [kilde.gamle_svar]  K2 G0 (før loggen): id, student_id, question_id, answered_at, was_correct.
 * @param {Array<object>} [kilde.eksponeringer]  { student_id, objective_id, at, source }
 * @param {boolean} [kilde.eksponering_kendt]   false = historikken er ukendt (ikke: "ingen eksponering")
 * @param {Array<object>} [kilde.rettelser]  { attempt_id, outcome, at }
 * @param {Array<object>} [kilde.opgaveflag] { question_hash, ambiguous, at } (A20: fejlagtigt indhold)
 * @param {object} params  motorparametre (ingen standard her; kalderen vælger)
 * @param {string} now     opgørelsestidspunkt (ISO med tidszone)
 * @param {{ motor?: string }} [opt]  motorversion fra tidskontraktens register (0.6.0; standard: STANDARDMOTOR)
 */
export function læs(kilde, params, now, { motor = STANDARDMOTOR } = {}) {
  if (!kendtMotor(motor)) return { fejl: "ukendt_motor", læsemodel: LAESEMODEL_VERSION, resultater: [] };
  const kode = { motor_kode_sha256: MOTORER[motor].kode_sha256, læsemodel_kode_sha256: KODE.læsemodel_kode_sha256 };
  const nowT = tid(now);
  if (nowT === null) return { fejl: "ugyldig_now", læsemodel: LAESEMODEL_VERSION };
  const tilstand = kilde?.tilstand ?? "udvikling";
  if (!TILSTANDE.includes(tilstand)) return { fejl: "ukendt_tilstand", læsemodel: LAESEMODEL_VERSION, resultater: [] };
  const streng = tilstand === "serverautoritativ";
  if (streng && !obj(kilde?.runder)) return { fejl: "rundekontrol_påkrævet", læsemodel: LAESEMODEL_VERSION, tilstand, autoritativ: false, resultater: [] };
  const afvist = [];
  // Tillidsgrænse (0.5.0): inputfelter uden plads i tillidskortet bruges aldrig og rapporteres.
  const afvisteInputklasser = (obj(kilde) ? Object.keys(kilde) : []).filter((f) => !FELT_KLASSE.has(f)).sort(byStr)
    .map((felt) => ({ felt, kode: "inputklasse_uden_kontrakt" }));
  // F13: kun et katalog fra L2's validerede indgang har håndhævet arvereglerne. K8a-afslutning: så bruges L2's frosne
  // kopi (valideringen gælder de anvendte oplysninger), og grundlagstidspunktet skal være foreneligt med `now`.
  const l2 = l2Grundlag(kilde?.katalog, now);
  const katalogL2 = l2.ok;
  const kat = l2.ok ? l2.katalog : obj(kilde?.katalog) ? kilde.katalog : {};
  const katalog_proveniens = l2.ok ? L2_VERSION : l2.grund === "grundlag_uforeneligt" ? "l2_grundlag_uforeneligt" : "uverificeret";
  const målKat = new Map();
  const ufuldstændige = new Set(); // F05: kun i streng tilstand; målet findes, men dets kritiske krav mangler
  for (const m of arr(kat.mål)) {
    if (!obj(m) || !str(m.objective_id) || ver(m.objective_version) === null) continue;
    if (streng && !(Array.isArray(m.critical_subgoals) && m.critical_subgoals.length > 0 && m.critical_subgoals.every(str))) { ufuldstændige.add(m.objective_id); continue; }
    målKat.set(m.objective_id, m);
  }
  const versioner = new Map();
  const koblingsMålversioner = new Map(); // F13: koblingsversion → { objective_id: målversion ved koblingen }
  for (const v of arr(kat.koblingsversioner)) {
    if (!(obj(v) && ver(v.mapping_version) !== null && v.godkendt === true)) continue;
    versioner.set(String(v.mapping_version), indeksér(v));
    koblingsMålversioner.set(String(v.mapping_version), obj(v.mål_versioner) ? v.mål_versioner : null);
  }
  const afledt = obj(kat.afledt_kobling) && kat.afledt_kobling.godkendt === true && ver(kat.afledt_kobling.mapping_version) !== null ? kat.afledt_kobling : null;
  const afledtFor = (qid) => {
    if (!afledt || !str(qid)) return [];
    const p = arr(afledt.poster).filter((x) => obj(x) && x.question_id === qid);
    const ids = [...new Set(p.flatMap((x) => arr(x.objective_ids)).filter(str))].sort(byStr);
    return ids;
  };
  const runder = obj(kilde?.runder) ? kilde.runder : null;

  // 1. Submission-konflikter (H5: UNIQUE (student_id, submission_id); kontrolleres, antages ikke).
  const rows = arr(kilde?.svarlog);
  const subs = new Map();
  for (const r of rows) {
    if (!obj(r) || !str(r.student_id) || !str(r.submission_id)) continue;
    const k = `${r.student_id}\u0000${r.submission_id}`;
    if (!subs.has(k)) subs.set(k, new Set());
    subs.get(k).add(kanonisk(r));
  }

  // 2. Oversæt rækker til evidensposter pr. (elev, mål).
  const poster = new Map();
  const tilføj = (elev, mål, post, spor) => {
    const k = `${elev}\u0000${mål}`;
    if (!poster.has(k)) poster.set(k, []);
    poster.get(k).push({ post, spor });
  };
  const elevMål = new Set();
  const hjælpUdækket = new Set(); // F07: brugte række-id'er, hvis hjælp er overført som ukendt
  // K8a-afslutning (F07): `${elev}\u0000${mål}` → række-id'er for forkerte svar, der er tilbageholdt pga. hjælpen.
  const negativUsikker = new Map();
  const noterNegativ = (elev, mål, id) => { const k = `${elev}\u0000${mål}`; if (!negativUsikker.has(k)) negativUsikker.set(k, new Set()); negativUsikker.get(k).add(id); };
  const rækkensMål = (r) => { const m = arr(r.objective_ids).filter(str); return m.length ? m : afledtFor(kilde?.instanser?.[r.question_instance_id]?.question_id); };
  const brugteVersioner = new Map(); // `${elev}\u0000${mål}` → Set(koblingsversion)
  for (const r of rows) {
    const id = obj(r) && str(r.id) ? r.id : null;
    if (!obj(r) || !id || !str(r.student_id)) { afvist.push({ kilde_id: id, kode: "ugyldig_række" }); continue; }
    const elev = r.student_id;
    if (r.source !== "server") { afvist.push({ kilde_id: id, elev, kode: "kilde_ikke_server" }); continue; }
    const tA = tid(r.answered_at), tC = r.created_at == null ? tA : tid(r.created_at);
    if (tA === null || tC === null) { afvist.push({ kilde_id: id, elev, kode: tidKode(r.answered_at, r.created_at) }); continue; }
    if (streng && r.created_at == null) { afvist.push({ kilde_id: id, elev, kode: "tid_registrering_mangler" }); continue; }
    if (tC > nowT) { afvist.push({ kilde_id: id, elev, kode: "endnu_ikke_modtaget" }); continue; }
    if (tA > tC) { afvist.push({ kilde_id: id, elev, kode: "tid_svar_efter_registrering" }); continue; } // F04 (H5)
    if (str(r.submission_id) && subs.get(`${elev}\u0000${r.submission_id}`).size > 1) { afvist.push({ kilde_id: id, elev, kode: "submission_konflikt" }); continue; }
    if (streng) {
      const inst = kilde?.instanser?.[r.question_instance_id];
      const rd0 = runder[`${r.question_instance_id}#${r.attempt_no}`];
      if (!obj(inst) || !str(inst.student_id) || (obj(rd0) && !str(rd0.student_id))) { afvist.push({ kilde_id: id, elev, kode: "proveniens_mangler" }); continue; }
      if (inst.student_id !== elev || (obj(rd0) && rd0.student_id !== elev)) { afvist.push({ kilde_id: id, elev, kode: "forkert_elev" }); continue; }
      if (r.grading !== "auto") { afvist.push({ kilde_id: id, elev, kode: "bedømmelse_ikke_endelig" }); continue; }
      if (!K1_MODES.has(r.mode)) { afvist.push({ kilde_id: id, elev, kode: "mode_ugyldig" }); continue; }
      if (!Number.isInteger(r.hints_used) || r.hints_used < 0 || r.hints_used > 3) {
        afvist.push({ kilde_id: id, elev, kode: "hjælp_ugyldig" });
        if (r.was_correct === false) rækkensMål(r).forEach((o) => noterNegativ(elev, o, id));
        continue;
      }
      if (!str(r.question_content_sha256) || (obj(rd0) && !str(rd0.served_content_sha256))) { afvist.push({ kilde_id: id, elev, kode: "opgaveversion_ukendt" }); continue; }
      if (obj(rd0) && rd0.presented_at != null && !(tid(rd0.presented_at) !== null && tid(rd0.presented_at) <= tA)) { afvist.push({ kilde_id: id, elev, kode: "præsentation_modstrid" }); continue; }
    }
    if (streng && Array.isArray(kilde?.hintlog)) {
      const niveauer = new Set(kilde.hintlog.filter((h) => obj(h) && h.question_instance_id === r.question_instance_id && h.round === r.attempt_no && h.student_id === elev).map((h) => h.hint_level));
      if (Math.min(3, niveauer.size) !== r.hints_used) {
        afvist.push({ kilde_id: id, elev, kode: "hjælp_modstrid" });
        if (r.was_correct === false) rækkensMål(r).forEach((o) => noterNegativ(elev, o, id));
        continue;
      }
    }
    // F07: i streng tilstand bærer hints_used kun autoritet, når runden er registreret dækket af den leverede L3-log.
    const hjælpDækket = !streng || (runder?.[`${r.question_instance_id}#${r.attempt_no}`]?.hjælp_registrering === "l3_log" && Array.isArray(kilde?.hintlog));
    if (runder) {
      const rd = runder[`${r.question_instance_id}#${r.attempt_no}`];
      if (!obj(rd)) { afvist.push({ kilde_id: id, elev, kode: "runde_ukendt" }); continue; }
      const forventetMode = rd.served_mode ?? "quiz_v1"; // L5: NULL served_mode → process-event sender quiz_v1
      if (r.mode !== forventetMode || (r.question_content_sha256 ?? null) !== (rd.served_content_sha256 ?? null)
        || kanonisk(r.objective_ids ?? null) !== kanonisk(rd.objective_ids ?? null) || (r.objective_mapping_version ?? null) !== (rd.objective_mapping_version ?? null)) {
        afvist.push({ kilde_id: id, elev, kode: "runde_modstrid" }); continue;
      }
    }
    const qid = kilde?.instanser?.[r.question_instance_id]?.question_id;
    let mål = arr(r.objective_ids).filter(str);
    let versionNøgle = ver(r.objective_mapping_version) !== null ? String(r.objective_mapping_version) : null;
    let derived = false;
    if (!mål.length) {
      mål = afledtFor(qid);
      if (!mål.length) { afvist.push({ kilde_id: id, elev, kode: "mål_ukendt" }); continue; }
      versionNøgle = String(afledt.mapping_version);
      derived = true; // K2 G3 / K8.3: kun påvisning
    }
    for (const o of [...new Set(mål)].sort(byStr)) {
      if (ufuldstændige.has(o)) { afvist.push({ kilde_id: id, elev, kode: "mål_ufuldstændigt" }); continue; }
      if (!målKat.has(o)) { afvist.push({ kilde_id: id, elev, mål: o, kode: "mål_uden_katalog" }); continue; }
      elevMål.add(`${elev}\u0000${o}`);
      const idx = versionNøgle !== null ? versioner.get(versionNøgle) : undefined;
      if (!idx) { afvist.push({ kilde_id: id, elev, mål: o, kode: "koblingsversion_ukendt" }); continue; }
      if (!str(qid)) { afvist.push({ kilde_id: id, elev, mål: o, kode: "opgave_ukendt" }); continue; }
      const k = idx.get(`${qid}\u0000${r.question_content_sha256 ?? ""}\u0000${o}`);
      if (k === undefined) { afvist.push({ kilde_id: id, elev, mål: o, kode: "kobling_mangler" }); continue; }
      if (k === "modstrid") { afvist.push({ kilde_id: id, elev, mål: o, kode: "kobling_modstrid" }); continue; }
      if (streng) { // F13
        const mv = koblingsMålversioner.get(versionNøgle)?.[o];
        if (ver(mv) === null) { afvist.push({ kilde_id: id, elev, mål: o, kode: "kobling_målversion_ukendt" }); continue; }
        if (String(mv) !== String(målKat.get(o).objective_version) && !katalogL2) { afvist.push({ kilde_id: id, elev, mål: o, kode: "kobling_arv_uverificeret" }); continue; }
      }
      if (!hjælpDækket) { hjælpUdækket.add(id); if (r.was_correct === false) noterNegativ(elev, o, id); }
      const nøgle = `${elev}\u0000${o}`;
      if (!brugteVersioner.has(nøgle)) brugteVersioner.set(nøgle, new Set());
      brugteVersioner.get(nøgle).add(`${derived ? "afledt:" : ""}${versionNøgle}`);
      tilføj(elev, o, {
        attempt_id: id, objective_id: o, question_id: qid,
        question_hash: str(r.question_content_sha256) ? r.question_content_sha256 : null, // null → "ukendt_version"
        ...k, item_valid: k.item_valid === true,
        guess_ceiling_partial: typeof k.guess_ceiling_partial === "number" ? k.guess_ceiling_partial : null,
        mode: r.mode ?? null, hints_used: hjælpDækket && Number.isInteger(r.hints_used) ? r.hints_used : null, outcome: OUTCOME(r),
        derived, held_out: false, misconception_type: null, answered_at: r.answered_at,
      }, id);
    }
  }

  // 3. Gamle svar før loggen (K2 G0): aldrig evidens. Kun aktivitet + forslag om fagligt tjek (mulighed A).
  const gamleAktivitet = new Map();
  for (const h of arr(kilde?.gamle_svar)) {
    const id = obj(h) && str(h.id) ? h.id : null;
    if (!obj(h) || !id || !str(h.student_id)) { afvist.push({ kilde_id: id, kode: "ugyldig_række" }); continue; }
    if (tid(h.answered_at) === null) { afvist.push({ kilde_id: id, elev: h.student_id, kode: tidKode(h.answered_at) }); continue; }
    if (tid(h.answered_at) > nowT) continue;
    const mål = afledtFor(h.question_id).filter((o) => målKat.has(o));
    if (!mål.length) { afvist.push({ kilde_id: id, elev: h.student_id, kode: "mål_ukendt" }); continue; }
    for (const o of mål) {
      const k = `${h.student_id}\u0000${o}`;
      elevMål.add(k);
      if (!gamleAktivitet.has(k)) gamleAktivitet.set(k, { ids: [], korrekte: 0 });
      const g = gamleAktivitet.get(k);
      g.ids.push(id);
      if (h.was_correct === true) g.korrekte++;
    }
  }

  // 4. Rettelser: valider proveniens (F01), relation, elev og tidspunkt.
  const ejere = new Map(); // brugt række-id → Set(elev)
  for (const [k, l] of poster) {
    const elev = k.split("\u0000")[0];
    for (const x of l) { if (!ejere.has(x.post.attempt_id)) ejere.set(x.post.attempt_id, new Set()); ejere.get(x.post.attempt_id).add(elev); }
  }
  const gyldigeRettelser = [];
  const afvisteRettelser = [];
  for (const c of arr(kilde?.rettelser)) {
    const aid = obj(c) && str(c.attempt_id) ? c.attempt_id : null;
    // F01: ingen kontrakt giver i dag en rettelse proveniens; i streng tilstand er den kun en påstand (tillidskortet).
    if (streng && afvisesStrengt("rettelser")) { afvisteRettelser.push({ attempt_id: aid, kode: "rettelse_uden_proveniens" }); continue; }
    if (!aid || !MOTOR_UDFALD.has(c.outcome) || tid(c.at) === null || (c.student_id != null && !str(c.student_id))) { afvisteRettelser.push({ attempt_id: aid, kode: "ugyldig_rettelse" }); continue; }
    if (tid(c.at) > nowT) { afvisteRettelser.push({ attempt_id: aid, kode: "fremtidig_rettelse" }); continue; }
    const ej = ejere.get(aid);
    if (!ej) { afvisteRettelser.push({ attempt_id: aid, kode: "rettelse_uden_række" }); continue; }
    if (str(c.student_id) && !ej.has(c.student_id)) { afvisteRettelser.push({ attempt_id: aid, kode: "rettelse_forkert_elev" }); continue; }
    if (!str(c.student_id) && ej.size > 1) { afvisteRettelser.push({ attempt_id: aid, kode: "rettelse_tvetydig_elev" }); continue; }
    gyldigeRettelser.push({ attempt_id: aid, outcome: c.outcome, at: c.at, elev: str(c.student_id) ? c.student_id : [...ej][0] });
  }

  // 5. Kør motoren pr. (elev, mål) i fast rækkefølge.
  const parametre_sha256 = sha(params ?? null);
  const eksp = arr(kilde?.eksponeringer);
  // K8a-afslutning: i streng tilstand er en eksponering en uverificeret påstand (tillidskortet; C1 ikke besluttet). Den
  // når aldrig motoren, og historikken er dermed ukendt; en manglende registreringsoplysning er aldrig kendt dækning.
  // "udvikling" bevarer 0.2.0-adfærden (manglende felt = kendt), som ikke-autoritativ demonstration.
  const ekspKendt = streng ? false : kilde?.eksponering_kendt !== false;
  const afvisteEksponeringer = streng && afvisesStrengt("eksponeringer")
    ? eksp.map((e) => ({ elev: obj(e) && str(e.student_id) ? e.student_id : null, mål: obj(e) && str(e.objective_id) ? e.objective_id : null, kode: "eksponering_uden_proveniens" }))
    : [];
  // F18: i streng tilstand er et opgaveflag en uverificeret påstand (tillidskortet) og når aldrig motoren.
  const afvisteOpgaveflag = streng && afvisesStrengt("opgaveflag")
    ? arr(kilde?.opgaveflag).map((f) => ({ question_hash: obj(f) && str(f.question_hash) ? f.question_hash : null, kode: "opgaveflag_uden_proveniens" }))
    : [];
  const flag = afvisteOpgaveflag.length ? [] : arr(kilde?.opgaveflag).filter((f) => obj(f) && str(f.question_hash) && typeof f.ambiguous === "boolean" && tid(f.at) !== null)
    .map((f) => ({ question_hash: f.question_hash, ambiguous: f.ambiguous, at: f.at }));
  const resultater = [];
  for (const k of [...elevMål].sort(byStr)) {
    const [elev, mål] = k.split("\u0000");
    const m = målKat.get(mål);
    const egne = (poster.get(k) ?? []).slice().sort((a, b) => byStr(a.post.attempt_id, b.post.attempt_id));
    const ids = new Set(egne.map((x) => x.post.attempt_id));
    const hashes = new Set(egne.map((x) => x.post.question_hash).filter(str));
    const exposures = ekspKendt
      ? eksp.filter((e) => obj(e) && e.student_id === elev && e.objective_id === mål && e.source === "server" && tid(e.at) !== null && tid(e.at) <= nowT)
        .map((e) => ({ at: e.at, source: "app" })).sort((a, b) => byStr(a.at, b.at))
      : [];
    const corrections = gyldigeRettelser.filter((c) => c.elev === elev && ids.has(c.attempt_id))
      .map(({ attempt_id, outcome, at }) => ({ attempt_id, outcome, at }))
      .sort((a, b) => byStr(a.attempt_id, b.attempt_id) || byStr(a.at, b.at) || byStr(a.outcome, b.outcome));
    const item_flag_changes = flag.filter((f) => hashes.has(f.question_hash))
      .sort((a, b) => byStr(a.question_hash, b.question_hash) || byStr(a.at, b.at) || Number(a.ambiguous) - Number(b.ambiguous));
    const input = {
      objective: { objective_id: mål, critical_subgoals: arr(m.critical_subgoals), mapping_version: String(m.objective_version) },
      attempts: egne.map((x) => x.post), exposures, teacher_judgements: [], item_flag_changes, grading_corrections: corrections,
    };
    // F08: motoren kaldes kun gennem tidskontrakten. Læsemodellen har allerede afvist ugyldige tider, så en fejl her er
    // et brud på læsemodellens egen kontrol og stopper hele opgørelsen synligt (ingen delvise resultater).
    const r = egne.length ? foldMasteryMedTidskontrakt(input, params, now, motor) : null;
    if (r && r.error) return { fejl: "tidskontrakt_brudt", læsemodel: LAESEMODEL_VERSION, tidskontrakt: TIDSKONTRAKT_VERSION, felter: r.felter, tilstand, autoritativ: false, resultater: [] };
    const gamle = gamleAktivitet.get(k) ?? null;
    const mangler = [];
    if (!ekspKendt) mangler.push("eksponeringshistorik_ukendt");
    if (egne.some((x) => x.post.hints_used === null)) mangler.push("hjælp_ukendt");
    if (egne.some((x) => x.post.mode === null)) mangler.push("mode_ukendt");
    if (egne.some((x) => x.post.question_hash === null)) mangler.push("opgaveversion_ukendt");
    if (egne.some((x) => x.post.derived)) mangler.push("afledt_kobling_kun_påvisning");
    if (!runder) mangler.push("rundekontrol_ikke_udført");
    if (!Array.isArray(kilde?.hintlog)) mangler.push("hjælp_ikke_krydstjekket");
    // DEL 7: i L1 er hints_used = 0 for quiz_v1 en serverkonstant (L1_ATTEMPT_CONTEXT), ikke en observation.
    if (egne.some((x) => x.post.mode === "quiz_v1")) mangler.push("hjælp_ikke_observeret_quiz_v1");
    if (egne.some((x) => hjælpUdækket.has(x.post.attempt_id))) mangler.push("hjælp_dækning_ukendt"); // F07
    // K8a-afslutning: blokerende mangler (BLOKERENDE_MANGLER), kun i streng tilstand.
    const negative = [...(negativUsikker.get(k) ?? [])].sort(byStr);
    if (streng && !katalogL2) mangler.push("katalog_uverificeret");
    if (streng && negative.length) mangler.push("negativ_evidens_hjælp_ukendt");
    const brugte = [...(brugteVersioner.get(k) ?? [])].sort(byStr);
    const versionsspor = {
      motor, læsemodel: LAESEMODEL_VERSION, tidskontrakt: TIDSKONTRAKT_VERSION, katalog_proveniens, inputkontrakt: INPUTKONTRAKT, parametre_sha256,
      mål_version: m.objective_version, koblingsversioner: brugte,
      // K8a-afslutning: katalogets grundlag og versionsarv kan spores (kun for et verificeret L2-katalog). Et verificeret
      // katalog er foreneligt med `now` (l2Grundlag), dvs. indholdsmæssigt lig grundlaget på `now`; derfor identificeres
      // grundlaget ved indholdet (katalog_sha256), ikke ved det grundlagstidspunkt, kataloget blev bygget med.
      ...(katalogL2 ? { katalog_grundlag: {
        katalog_sha256: sha(kat),
        arv: Object.fromEntries(arr(kat.koblingsversioner).filter((v) => brugte.includes(String(v.mapping_version)))
          .map((v) => [String(v.mapping_version), { mål_version: v.mål_versioner?.[mål] ?? null, arv: v.arv?.[mål] ?? null }])),
      } } : {}),
    };
    const resultat = r ?? { state: "ikke_påvist", ingen_evidensposter: true };
    const sporbarhed = {
      brugte_rækker: egne.map((x) => x.spor),
      afvist_af_læsemodellen: afvist.filter((a) => a.elev === elev && a.mål === mål).map(({ kilde_id, kode }) => ({ kilde_id, kode })).sort((a, b) => byStr(String(a.kilde_id), String(b.kilde_id)) || byStr(a.kode, b.kode)),
      rettelser: corrections.map((c) => c.attempt_id),
      eksponeringer: exposures.length,
    };
    const input_sha256 = sha(input);
    resultater.push({
      elev, mål, ...versionsspor, now, tilstand, autoritativ: streng,
      input_sha256,
      // Vurderingsgrundlaget: alt, der skal være uændret, for at en historisk vurdering kan genskabes. Uden elev-id.
      grundlag_sha256: sha({ ...versionsspor, ...kode, ...KODE_AFHÆNGIGHEDER, now, tilstand, kontroller: { rundekontrol: !!runder, eksponering_kendt: ekspKendt }, input_sha256,
        brugte_rækker: sporbarhed.brugte_rækker, afviste: sporbarhed.afvist_af_læsemodellen, rettelser: sporbarhed.rettelser,
        koblingsposter: egne.map((x) => sha(Object.fromEntries(META.map((f2) => [f2, x.post[f2] ?? null])))),
        // K8a-afslutning: tilbageholdt negativ evidens og afviste eksponeringer er en del af vurderingsgrundlaget.
        negativ_evidens_hjælp_ukendt: negative.length ? negative : undefined,
        afviste_eksponeringer: afvisteEksponeringer.some((e) => e.elev === elev) ? afvisteEksponeringer.filter((e) => e.elev === elev).length : undefined }),
      udfald_sha256: sha(resultat),
      resultat,
      sporbarhed,
      // Mulighed A (G3): gamle svar foreslår et fagligt tjek; de er aldrig evidens og indgår ikke i motorinput.
      gammel_aktivitet: gamle ? { antal: gamle.ids.length, korrekte: gamle.korrekte, tjek_foreslået: gamle.korrekte > 0 && !(r && ["klaret_i_dag", "mestret"].includes(r.state)), kilde_ids: gamle.ids.sort(byStr) } : null,
      mangler,
    });
  }
  const sortér = (a, b) => byStr(String(a.kilde_id ?? a.attempt_id), String(b.kilde_id ?? b.attempt_id)) || byStr(a.kode, b.kode);
  const ud = {
    læsemodel: LAESEMODEL_VERSION, motor, tidskontrakt: TIDSKONTRAKT_VERSION, katalog_proveniens, inputkontrakt: INPUTKONTRAKT, parametre_sha256, now, ...kode, ...KODE_AFHÆNGIGHEDER,
    tilstand, autoritativ: streng,
    kontroller: { rundekontrol: !!runder, eksponering_kendt: ekspKendt, hjælp_krydstjekket: Array.isArray(kilde?.hintlog) },
    resultater,
    // K8a-afslutning: også afvisninger for et mål uden resultat (fx mål_uden_katalog) rapporteres; ellers forsvinder de.
    afvist_uden_mål: afvist.filter((a) => !a.mål || !elevMål.has(`${a.elev}\u0000${a.mål}`)).map(({ kilde_id, elev, kode }) => ({ kilde_id, elev: elev ?? null, kode })).sort(sortér),
    afviste_rettelser: afvisteRettelser.sort(sortér),
    afviste_opgaveflag: afvisteOpgaveflag.sort((a, b) => byStr(String(a.question_hash), String(b.question_hash))), // F18
    afviste_inputklasser: afvisteInputklasser, // tillidsgrænse (0.5.0)
    afviste_eksponeringer: afvisteEksponeringer.sort((a, b) => byStr(String(a.elev), String(b.elev)) || byStr(String(a.mål), String(b.mål))), // K8a-afslutning
  };
  return { ...ud, resultat_sha256: sha(ud) };
}
