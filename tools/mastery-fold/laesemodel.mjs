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
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { foldMastery, ENGINE_VERSION } from "./fold.mjs";

export const LAESEMODEL_VERSION = "laesemodel-0.4.0";
const kodeSha = (navn) => createHash("sha256").update(readFileSync(new URL(navn, import.meta.url))).digest("hex");
/** Hash af motorens og læsemodellens konkrete kode (versionsnavnet alene beviser ikke, hvilken kode der kørte). */
export const KODE = Object.freeze({ motor_kode_sha256: kodeSha("./fold.mjs"), læsemodel_kode_sha256: kodeSha("./laesemodel.mjs") });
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
});

const MOTOR_UDFALD = new Set(["correct", "incorrect", "partial", "ungraded"]);
const ISO_MED_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const tid = (s) => (typeof s === "string" && ISO_MED_ZONE.test(s) && !Number.isNaN(Date.parse(s)) ? Date.parse(s) : null);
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
 *   { served_mode|null, served_content_sha256|null, objective_ids|null, objective_mapping_version|null }.
 *   Mangler feltet, foretages ingen rundekontrol (og det fremgår af `kontroller`).
 * @param {Array<object>} [kilde.gamle_svar]  K2 G0 (før loggen): id, student_id, question_id, answered_at, was_correct.
 * @param {Array<object>} [kilde.eksponeringer]  { student_id, objective_id, at, source }
 * @param {boolean} [kilde.eksponering_kendt]   false = historikken er ukendt (ikke: "ingen eksponering")
 * @param {Array<object>} [kilde.rettelser]  { attempt_id, outcome, at }
 * @param {Array<object>} [kilde.opgaveflag] { question_hash, ambiguous, at } (A20: fejlagtigt indhold)
 * @param {object} params  motorparametre (ingen standard her; kalderen vælger)
 * @param {string} now     opgørelsestidspunkt (ISO med tidszone)
 */
export function læs(kilde, params, now) {
  const nowT = tid(now);
  if (nowT === null) return { fejl: "ugyldig_now", læsemodel: LAESEMODEL_VERSION };
  const tilstand = kilde?.tilstand ?? "udvikling";
  if (!TILSTANDE.includes(tilstand)) return { fejl: "ukendt_tilstand", læsemodel: LAESEMODEL_VERSION, resultater: [] };
  const streng = tilstand === "serverautoritativ";
  if (streng && !obj(kilde?.runder)) return { fejl: "rundekontrol_påkrævet", læsemodel: LAESEMODEL_VERSION, tilstand, autoritativ: false, resultater: [] };
  const afvist = [];
  const kat = obj(kilde?.katalog) ? kilde.katalog : {};
  const målKat = new Map();
  const ufuldstændige = new Set(); // F05: kun i streng tilstand; målet findes, men dets kritiske krav mangler
  for (const m of arr(kat.mål)) {
    if (!obj(m) || !str(m.objective_id) || ver(m.objective_version) === null) continue;
    if (streng && !(Array.isArray(m.critical_subgoals) && m.critical_subgoals.length > 0 && m.critical_subgoals.every(str))) { ufuldstændige.add(m.objective_id); continue; }
    målKat.set(m.objective_id, m);
  }
  const versioner = new Map();
  for (const v of arr(kat.koblingsversioner)) if (obj(v) && ver(v.mapping_version) !== null && v.godkendt === true) versioner.set(String(v.mapping_version), indeksér(v));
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
  const brugteVersioner = new Map(); // `${elev}\u0000${mål}` → Set(koblingsversion)
  for (const r of rows) {
    const id = obj(r) && str(r.id) ? r.id : null;
    if (!obj(r) || !id || !str(r.student_id)) { afvist.push({ kilde_id: id, kode: "ugyldig_række" }); continue; }
    const elev = r.student_id;
    if (r.source !== "server") { afvist.push({ kilde_id: id, elev, kode: "kilde_ikke_server" }); continue; }
    const tA = tid(r.answered_at), tC = r.created_at == null ? tA : tid(r.created_at);
    if (tA === null || tC === null) { afvist.push({ kilde_id: id, elev, kode: "tid_uden_zone" }); continue; }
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
      if (!Number.isInteger(r.hints_used) || r.hints_used < 0 || r.hints_used > 3) { afvist.push({ kilde_id: id, elev, kode: "hjælp_ugyldig" }); continue; }
      if (!str(r.question_content_sha256) || (obj(rd0) && !str(rd0.served_content_sha256))) { afvist.push({ kilde_id: id, elev, kode: "opgaveversion_ukendt" }); continue; }
      if (obj(rd0) && rd0.presented_at != null && !(tid(rd0.presented_at) !== null && tid(rd0.presented_at) <= tA)) { afvist.push({ kilde_id: id, elev, kode: "præsentation_modstrid" }); continue; }
    }
    if (streng && Array.isArray(kilde?.hintlog)) {
      const niveauer = new Set(kilde.hintlog.filter((h) => obj(h) && h.question_instance_id === r.question_instance_id && h.round === r.attempt_no && h.student_id === elev).map((h) => h.hint_level));
      if (Math.min(3, niveauer.size) !== r.hints_used) { afvist.push({ kilde_id: id, elev, kode: "hjælp_modstrid" }); continue; }
    }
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
      const nøgle = `${elev}\u0000${o}`;
      if (!brugteVersioner.has(nøgle)) brugteVersioner.set(nøgle, new Set());
      brugteVersioner.get(nøgle).add(`${derived ? "afledt:" : ""}${versionNøgle}`);
      tilføj(elev, o, {
        attempt_id: id, objective_id: o, question_id: qid,
        question_hash: str(r.question_content_sha256) ? r.question_content_sha256 : null, // null → "ukendt_version"
        ...k, item_valid: k.item_valid === true,
        guess_ceiling_partial: typeof k.guess_ceiling_partial === "number" ? k.guess_ceiling_partial : null,
        mode: r.mode ?? null, hints_used: Number.isInteger(r.hints_used) ? r.hints_used : null, outcome: OUTCOME(r),
        derived, held_out: false, misconception_type: null, answered_at: r.answered_at,
      }, id);
    }
  }

  // 3. Gamle svar før loggen (K2 G0): aldrig evidens. Kun aktivitet + forslag om fagligt tjek (mulighed A).
  const gamleAktivitet = new Map();
  for (const h of arr(kilde?.gamle_svar)) {
    const id = obj(h) && str(h.id) ? h.id : null;
    if (!obj(h) || !id || !str(h.student_id)) { afvist.push({ kilde_id: id, kode: "ugyldig_række" }); continue; }
    if (tid(h.answered_at) === null) { afvist.push({ kilde_id: id, elev: h.student_id, kode: "tid_uden_zone" }); continue; }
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
    // F01: ingen kontrakt giver i dag en rettelse proveniens; i streng tilstand er den kun en påstand.
    if (streng) { afvisteRettelser.push({ attempt_id: aid, kode: "rettelse_uden_proveniens" }); continue; }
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
  const ekspKendt = kilde?.eksponering_kendt !== false;
  const flag = arr(kilde?.opgaveflag).filter((f) => obj(f) && str(f.question_hash) && typeof f.ambiguous === "boolean" && tid(f.at) !== null)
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
    const r = egne.length ? foldMastery(input, params, now) : null;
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
    const versionsspor = {
      motor: ENGINE_VERSION, læsemodel: LAESEMODEL_VERSION, inputkontrakt: INPUTKONTRAKT, parametre_sha256,
      mål_version: m.objective_version, koblingsversioner: [...(brugteVersioner.get(k) ?? [])].sort(byStr),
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
      grundlag_sha256: sha({ ...versionsspor, ...KODE, now, tilstand, kontroller: { rundekontrol: !!runder, eksponering_kendt: ekspKendt }, input_sha256,
        brugte_rækker: sporbarhed.brugte_rækker, afviste: sporbarhed.afvist_af_læsemodellen, rettelser: sporbarhed.rettelser,
        koblingsposter: egne.map((x) => sha(Object.fromEntries(META.map((f2) => [f2, x.post[f2] ?? null])))) }),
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
    læsemodel: LAESEMODEL_VERSION, motor: ENGINE_VERSION, inputkontrakt: INPUTKONTRAKT, parametre_sha256, now, ...KODE,
    tilstand, autoritativ: streng,
    kontroller: { rundekontrol: !!runder, eksponering_kendt: ekspKendt, hjælp_krydstjekket: Array.isArray(kilde?.hintlog) },
    resultater,
    afvist_uden_mål: afvist.filter((a) => !a.mål).map(({ kilde_id, elev, kode }) => ({ kilde_id, elev: elev ?? null, kode })).sort(sortér),
    afviste_rettelser: afvisteRettelser.sort(sortér),
  };
  return { ...ud, resultat_sha256: sha(ud) };
}
