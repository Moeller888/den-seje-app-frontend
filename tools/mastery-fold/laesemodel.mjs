// Lokal læsemodel (FASE 0.7 DEL 6). KUN SYNTETISK. Isoleret prototype: ingen Supabase, ingen database, ingen
// netværk, ingen skrivning. Ren funktion af input + `now`.
//
// Formål: omsætte en serverautoritativ svarlog (H5 `question_attempts` + L1 K1-kolonner) og den versionerede kobling
// (K8) til gyldigt input for mestringsmotoren (`foldMastery`, mestringsspecifikation v0.2 §2), køre motoren pr. elev og
// læringsmål og returnere resultatet med fuld sporbarhed til de rækker, det bygger på.
//
// Ingen konkurrerende evidensarkitektur: læsemodellen OVERSÆTTER kun felter. Evidensreglerne (hints, mode, gætteloft,
// dubletter, rettelser, tid) ligger i motoren. Læsemodellen afviser kun det, motoren ikke kan se (kilde, mål,
// koblingsversion, manglende kobling, tid uden tidszone, ikke-modtaget-endnu, modstridende submission). Ukendt
// overføres som ukendt (null), aldrig som et gæt: hints_used = null → motorens "hints_ukendt"; mode = null →
// "ukendt_mode"; question_content_sha256 = null → "ukendt_version"; ukendt gætteloft → motorens 1,0.
//
// Kilder til feltnavne (læst, ikke ændret):
// - H5/K1-feltliste: docs/research/p0-learning-foundation/appendix/A2-h5-k1-dataflow.md §1.4 (hovedrepoet).
// - Lærligversets evidenskæde D-330 (learning-bridge/src/evidence.ts): Source "server" | "testadapter" | "local".
//   Kun "server" kan blive evidens her, som i evidence.ts.
// - Mestringsspecifikation v0.2 §2 (inputkontrakt) og §4.3 (årsagskoder).
import { createHash } from "node:crypto";
import { foldMastery, ENGINE_VERSION } from "./fold.mjs";

export const LAESEMODEL_VERSION = "laesemodel-0.1.0";

/** Læsemodellens egne afvisningskoder (motorens koder står i motorens `excluded`). */
export const AFVISNINGSKODER = Object.freeze({
  kilde_ikke_server: "rækken kommer ikke fra serveren (D-330: kun server kan blive evidens)",
  ugyldig_række: "rækken mangler id eller elev, eller har en ugyldig form",
  endnu_ikke_modtaget: "rækken var ikke registreret på opgørelsestidspunktet (created_at > now)",
  tid_uden_zone: "tidspunktet mangler eksplicit tidszone; læsemodellen gætter ikke (C7)",
  mål_ukendt: "objective_ids mangler (K1 er NULL); målet udledes ikke af fritekst",
  anden_koblingsversion: "rækkens objective_mapping_version er en anden end målkatalogets (K8: aldrig bagudrettet)",
  opgave_ukendt: "question_instance_id kan ikke føres til en opgave",
  kobling_mangler: "ingen koblingspost for (opgave, indholdshash, koblingsversion) i målkataloget",
  submission_konflikt: "to forskellige rækker med samme (elev, submission_id); ingen af dem bruges",
  mål_uden_katalog: "målet findes ikke i målkataloget",
});

const ISO_MED_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const tid = (s) => (typeof s === "string" && ISO_MED_ZONE.test(s) && !Number.isNaN(Date.parse(s)) ? Date.parse(s) : null);
const str = (s) => typeof s === "string" && s.length > 0;
const arr = (a) => (Array.isArray(a) ? a : []);
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Kanonisk JSON (sorterede nøgler) til hash og sammenligning. */
export function kanonisk(v) {
  if (Array.isArray(v)) return `[${v.map(kanonisk).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort(byStr).filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${kanonisk(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
const sha = (v) => createHash("sha256").update(kanonisk(v)).digest("hex");

const OUTCOME = (r) => (r.was_correct === true ? "correct" : r.was_correct === false ? "incorrect" : "ungraded");

/**
 * @param {object} kilde
 * @param {Array<object>} kilde.svarlog          H5 + K1-rækker (se A2 §1.4). Felter: id, source, student_id,
 *   question_instance_id, submission_id, attempt_no, is_repeat, grading, was_correct, answered_at, created_at,
 *   mode, hints_used, objective_ids, objective_mapping_version, question_content_sha256.
 * @param {Array<object>} [kilde.historiske_svar] gamle quizsvar (før H5): id, student_id, question_id,
 *   question_content_sha256|null, objective_id, answered_at, was_correct. Bliver `derived: true`, mode quiz_v1 (K8, C5).
 * @param {Record<string,{question_id:string}>} kilde.instanser  question_instance_id → opgave (H5 har ikke question_id)
 * @param {Array<object>} kilde.målkatalog  { objective_id, mapping_version, critical_subgoals, kobling: [{ question_id,
 *   question_content_sha256, subgoal_id, evidence_kind, guess_ceiling_partial, form, pair_count?, difficulty_tier?,
 *   transfer_distance?, variant_group?, item_valid }] }
 * @param {Array<object>} [kilde.eksponeringer]  { student_id, objective_id, at, source } (K9 mark_presented / D-382)
 * @param {boolean} [kilde.eksponering_kendt]   false = eksponeringshistorikken er ukendt (ikke: "ingen eksponering")
 * @param {Array<object>} [kilde.rettelser]     { attempt_id, outcome, at } (fx review_answer); `outcome` i motorens sprog
 * @param {object} params  motorparametre (ingen standard her; kalderen vælger)
 * @param {string} now     opgørelsestidspunkt (ISO med tidszone)
 */
export function læs(kilde, params, now) {
  if (tid(now) === null) return { fejl: "ugyldig_now", læsemodel: LAESEMODEL_VERSION };
  const nowT = tid(now);
  const afvist = [];
  const katalog = new Map();
  for (const m of arr(kilde?.målkatalog)) if (m && str(m.objective_id) && str(m.mapping_version)) katalog.set(m.objective_id, m);
  const koblingFor = (m, qid, hash) => arr(m.kobling).find((k) => k.question_id === qid && (k.question_content_sha256 ?? null) === (hash ?? null)) ?? null;

  // 1. Submission-konflikter (H5: UNIQUE (student_id, submission_id); her kontrolleres det, ikke antaget).
  const rows = arr(kilde?.svarlog);
  const subs = new Map();
  for (const r of rows) {
    if (!r || !str(r.student_id) || !str(r.submission_id)) continue;
    const k = `${r.student_id}\u0000${r.submission_id}`;
    const s = subs.get(k) ?? new Set();
    s.add(kanonisk(r));
    subs.set(k, s);
  }

  // 2. Oversæt rækker til evidensposter pr. (elev, mål).
  const poster = new Map(); // `${elev}\u0000${mål}` → [{ post, kildeId }]
  const tilføj = (elev, mål, post, kildeId) => {
    const k = `${elev}\u0000${mål}`;
    if (!poster.has(k)) poster.set(k, []);
    poster.get(k).push({ post, kildeId });
  };
  const elevMål = new Set();
  for (const r of rows) {
    const id = r && str(r.id) ? r.id : null;
    if (!r || !id || !str(r.student_id)) { afvist.push({ kilde_id: id, kode: "ugyldig_række" }); continue; }
    if (r.source !== "server") { afvist.push({ kilde_id: id, elev: r.student_id, kode: "kilde_ikke_server" }); continue; }
    const tA = tid(r.answered_at), tC = r.created_at == null ? tA : tid(r.created_at);
    if (tA === null || tC === null) { afvist.push({ kilde_id: id, elev: r.student_id, kode: "tid_uden_zone" }); continue; }
    if (tC > nowT) { afvist.push({ kilde_id: id, elev: r.student_id, kode: "endnu_ikke_modtaget" }); continue; }
    if (str(r.submission_id) && subs.get(`${r.student_id}\u0000${r.submission_id}`).size > 1) {
      afvist.push({ kilde_id: id, elev: r.student_id, kode: "submission_konflikt" }); continue;
    }
    const mål = arr(r.objective_ids).filter(str);
    if (!mål.length) { afvist.push({ kilde_id: id, elev: r.student_id, kode: "mål_ukendt" }); continue; }
    const qid = kilde?.instanser?.[r.question_instance_id]?.question_id;
    for (const o of [...new Set(mål)].sort(byStr)) {
      const m = katalog.get(o);
      if (!m) { afvist.push({ kilde_id: id, elev: r.student_id, mål: o, kode: "mål_uden_katalog" }); continue; }
      elevMål.add(`${r.student_id}\u0000${o}`);
      if (r.objective_mapping_version !== m.mapping_version) { afvist.push({ kilde_id: id, elev: r.student_id, mål: o, kode: "anden_koblingsversion" }); continue; }
      if (!str(qid)) { afvist.push({ kilde_id: id, elev: r.student_id, mål: o, kode: "opgave_ukendt" }); continue; }
      const k = koblingFor(m, qid, r.question_content_sha256);
      if (!k) { afvist.push({ kilde_id: id, elev: r.student_id, mål: o, kode: "kobling_mangler" }); continue; }
      tilføj(r.student_id, o, {
        attempt_id: id, objective_id: o, question_id: qid,
        question_hash: str(r.question_content_sha256) ? r.question_content_sha256 : null, // null → motorens "ukendt_version"
        variant_group: k.variant_group ?? null, subgoal_id: k.subgoal_id ?? null, evidence_kind: k.evidence_kind ?? null,
        guess_ceiling_partial: typeof k.guess_ceiling_partial === "number" ? k.guess_ceiling_partial : null,
        form: k.form ?? null, pair_count: k.pair_count ?? null, difficulty_tier: k.difficulty_tier ?? null,
        transfer_distance: k.transfer_distance ?? null, item_valid: k.item_valid === true,
        mode: r.mode ?? null, hints_used: r.hints_used ?? null, outcome: OUTCOME(r),
        derived: false, held_out: false, misconception_type: null, answered_at: r.answered_at,
      }, id);
    }
  }
  for (const h of arr(kilde?.historiske_svar)) {
    const id = h && str(h.id) ? h.id : null;
    if (!h || !id || !str(h.student_id)) { afvist.push({ kilde_id: id, kode: "ugyldig_række" }); continue; }
    if (tid(h.answered_at) === null) { afvist.push({ kilde_id: id, elev: h.student_id, kode: "tid_uden_zone" }); continue; }
    if (!str(h.objective_id)) { afvist.push({ kilde_id: id, elev: h.student_id, kode: "mål_ukendt" }); continue; }
    const m = katalog.get(h.objective_id);
    if (!m) { afvist.push({ kilde_id: id, elev: h.student_id, mål: h.objective_id, kode: "mål_uden_katalog" }); continue; }
    elevMål.add(`${h.student_id}\u0000${h.objective_id}`);
    const k = koblingFor(m, h.question_id, h.question_content_sha256);
    if (!k) { afvist.push({ kilde_id: id, elev: h.student_id, mål: h.objective_id, kode: "kobling_mangler" }); continue; }
    tilføj(h.student_id, h.objective_id, {
      attempt_id: id, objective_id: h.objective_id, question_id: h.question_id,
      question_hash: str(h.question_content_sha256) ? h.question_content_sha256 : null,
      variant_group: k.variant_group ?? null, subgoal_id: k.subgoal_id ?? null, evidence_kind: k.evidence_kind ?? null,
      guess_ceiling_partial: typeof k.guess_ceiling_partial === "number" ? k.guess_ceiling_partial : null,
      form: k.form ?? null, pair_count: k.pair_count ?? null, difficulty_tier: k.difficulty_tier ?? null,
      transfer_distance: k.transfer_distance ?? null, item_valid: k.item_valid === true,
      mode: "quiz_v1", hints_used: null, outcome: OUTCOME(h), derived: true, held_out: false, misconception_type: null,
      answered_at: h.answered_at,
    }, id);
  }

  // 3. Kør motoren pr. (elev, mål) i fast rækkefølge.
  const eksp = arr(kilde?.eksponeringer);
  const ekspKendt = kilde?.eksponering_kendt !== false;
  const rettelser = arr(kilde?.rettelser);
  const resultater = [];
  for (const k of [...elevMål].sort(byStr)) {
    const [elev, mål] = k.split("\u0000");
    const m = katalog.get(mål);
    const egne = (poster.get(k) ?? []).slice().sort((a, b) => byStr(a.post.attempt_id, b.post.attempt_id));
    const ids = new Set(egne.map((x) => x.post.attempt_id));
    const exposures = ekspKendt
      ? eksp.filter((e) => e && e.student_id === elev && e.objective_id === mål && e.source === "server" && tid(e.at) !== null && tid(e.at) <= nowT)
        .map((e) => ({ at: e.at, source: "app" })).sort((a, b) => byStr(a.at, b.at))
      : [];
    const corrections = rettelser.filter((c) => c && ids.has(c.attempt_id) && tid(c.at) !== null)
      .map((c) => ({ attempt_id: c.attempt_id, outcome: c.outcome, at: c.at }))
      .sort((a, b) => byStr(a.attempt_id, b.attempt_id) || byStr(a.at, b.at) || byStr(String(a.outcome), String(b.outcome)));
    const input = {
      objective: { objective_id: mål, critical_subgoals: arr(m.critical_subgoals), mapping_version: m.mapping_version },
      attempts: egne.map((x) => x.post), exposures, teacher_judgements: [], item_flag_changes: [], grading_corrections: corrections,
    };
    const r = foldMastery(input, params, now);
    const mangler = [];
    if (!ekspKendt) mangler.push("eksponeringshistorik_ukendt");
    if (egne.some((x) => x.post.hints_used === null && !x.post.derived)) mangler.push("hjælp_ukendt");
    if (egne.some((x) => x.post.mode === null)) mangler.push("mode_ukendt");
    if (egne.some((x) => x.post.question_hash === null)) mangler.push("opgaveversion_ukendt");
    if (egne.some((x) => x.post.derived)) mangler.push("historiske_quizsvar_kun_afledt");
    resultater.push({
      elev, mål, koblingsversion: m.mapping_version,
      motor: ENGINE_VERSION, læsemodel: LAESEMODEL_VERSION, now,
      input_sha256: sha(input),
      resultat: r,
      sporbarhed: {
        brugte_rækker: egne.map((x) => x.kildeId),
        afvist_af_læsemodellen: afvist.filter((a) => a.elev === elev && a.mål === mål).map(({ kilde_id, kode }) => ({ kilde_id, kode })).sort((a, b) => byStr(String(a.kilde_id), String(b.kilde_id)) || byStr(a.kode, b.kode)),
        rettelser: corrections.length,
        eksponeringer: exposures.length,
      },
      mangler,
    });
  }
  const globaleAfvisninger = afvist.filter((a) => !a.mål).map(({ kilde_id, elev, kode }) => ({ kilde_id, elev: elev ?? null, kode }))
    .sort((a, b) => byStr(String(a.kilde_id), String(b.kilde_id)) || byStr(a.kode, b.kode));
  const ud = { læsemodel: LAESEMODEL_VERSION, motor: ENGINE_VERSION, now, resultater, afvist_uden_mål: globaleAfvisninger };
  return { ...ud, resultat_sha256: sha(ud) };
}
