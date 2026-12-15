// Lokal L2-prototype: målkatalog, versionerede koblinger og kompatibilitet mellem målversioner (FASE 0.9 DEL 2-5).
// KUN SYNTETISK. Rene funktioner over et versionsstyret fixture. Ingen Supabase, ingen migration, ingen tabel.
// IKKE AUTORITATIV: K8 er et forslag (L1-kontrakterne, Q2 "godkendes sammen med L2"); intet her ændrer K8.
//
// Genbrug i stedet for et konkurrerende system:
// - Læsemodellen (laesemodel.mjs) er uændret i sin tolkning: den får sit katalog fra `tilLæsemodelKatalog`.
// - Mestringsmotoren (fold.mjs) er uændret: kritiske delkompetencer er `critical_subgoals` (D-382 §1: metadata,
//   ingen motor pr. delkompetence).
// - Serverens trin (learning-sequence.ts STEPS) og id-reglen fra D-329 genbruges.
//
// Kompatibilitet mellem målversioner (DEL 5). En ny målversion bærer `ændring.type`:
//   A  administrativ/teknisk metadatafejl (fx stavefejl i titlen): betydningen er uændret → fuld arv.
//   B  præcisering af formuleringen uden ændret faglig betydning → fuld arv.
//   C  faglig ændring af kompetencen → INGEN arv. Gammel evidens bevares under den gamle version, men tæller ikke for
//      den nye. Den kan højst foreslå et tjek (som K2 G0).
//   D  ændrede nødvendige delkompetencer → DELVIS arv: kun delkompetencer, der findes uændret i begge versioner.
//      Nye kritiske delkompetencer kræver ny evidens (motorens dækningskrav), så mestring arves ikke automatisk.
// En ændring, der ikke er godkendt, giver ingen arv (fail-safe). En kæde v1→v2→v3 kombineres: et C giver ingen arv,
// et D giver fællesmængden.
//
// Koblingsfejl (type A på en KOBLINGSVERSION, fx forkert delkompetence på en post) rettes aldrig stiltiende: den fejlbehæftede
// version trækkes tilbage, og gamle rækker genfortolkes KUN gennem en eksplicit, godkendt rettelsesrelation. Uden den bruges
// rækkerne ikke (læsemodellen: koblingsversion_ukendt).
export const L2_VERSION = "l2-katalog-0.1.0";

/** Serverens trin (kopi af supabase/functions/_shared/learning-sequence.ts STEPS på origin/main). */
export const STEPS = Object.freeze({
  guided_practice: "practice", revision: "practice", independent_application: "check", transfer: "application", revisit: "review",
});
const ID = /^[a-z][a-z0-9_]{0,63}$/; // D-329
const ÆNDRING = new Set(["A", "B", "C", "D"]);
const MAP_STATUS = new Set(["udkast", "godkendt", "tilbagetrukket"]);
const ITEM_STATUS = new Set(["udkast", "godkendt", "tilbagetrukket"]);
const arr = (a) => (Array.isArray(a) ? a : []);
const obj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const str = (s) => typeof s === "string" && s.length > 0;
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const tid = (s) => (typeof s === "string" && /(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s)) ? Date.parse(s) : null);

const målVersion = (k, id, v) => arr(k?.mål).find((m) => obj(m) && m.objective_id === id && m.version === v) ?? null;
const opgaveVersion = (k, q, sha) => arr(arr(k?.opgaver).find((o) => obj(o) && o.question_id === q)?.versioner).find((v) => obj(v) && v.sha === sha) ?? null;
const kritiske = (m) => arr(m?.delkompetencer).filter((d) => obj(d) && d.kritisk === true).map((d) => d.id).sort(byStr);

/**
 * Strukturel validering. Returnerer alle fejl (ingen kortslutning), så et katalog kan gennemgås samlet.
 * @returns {{ ok: boolean, fejl: Array<{kode:string, sti:string}> }}
 */
export function validérKatalog(k) {
  const fejl = [];
  const f = (kode, sti) => fejl.push({ kode, sti });
  if (!obj(k)) return { ok: false, fejl: [{ kode: "ikke_et_katalog", sti: "" }] };
  const fag = new Set(), emner = new Set();
  for (const x of arr(k.fag)) { if (!obj(x) || !ID.test(x.id ?? "")) f("ugyldigt_id", `fag:${x?.id}`); else if (fag.has(x.id)) f("dublet_id", `fag:${x.id}`); else fag.add(x.id); }
  for (const x of arr(k.emner)) {
    if (!obj(x) || !ID.test(x.id ?? "")) { f("ugyldigt_id", `emne:${x?.id}`); continue; }
    if (emner.has(x.id)) f("dublet_id", `emne:${x.id}`); emner.add(x.id);
    if (!fag.has(x.fag)) f("ukendt_fag", `emne:${x.id}`);
  }
  const målIds = new Set();
  const versioner = new Map();
  for (const m of arr(k.mål)) {
    const sti = `mål:${m?.objective_id}@${m?.version}`;
    if (!obj(m) || !ID.test(m.objective_id ?? "")) { f("ugyldigt_id", sti); continue; }
    if (!Number.isInteger(m.version) || m.version < 1) { f("ugyldig_version", sti); continue; }
    if (!versioner.has(m.objective_id)) versioner.set(m.objective_id, []);
    if (versioner.get(m.objective_id).includes(m.version)) f("dublet_version", sti);
    versioner.get(m.objective_id).push(m.version);
    målIds.add(m.objective_id);
    if (!emner.has(m.emne)) f("ukendt_emne", sti);
    if (!str(m.definition)) f("mangler_definition", sti);
    if (!["udkast", "godkendt"].includes(m.status)) f("ugyldig_status", sti);
    const dk = arr(m.delkompetencer);
    if (!dk.length) f("mangler_delkompetencer", sti);
    const ids = dk.map((d) => d?.id);
    if (ids.some((i) => !ID.test(i ?? ""))) f("ugyldigt_id", `${sti}:delkompetence`);
    if (new Set(ids).size !== ids.length) f("dublet_id", `${sti}:delkompetence`);
    if (!kritiske(m).length) f("ingen_kritisk_delkompetence", sti);
    if (m.version > 1) {
      const æ = m.ændring;
      if (!obj(æ) || !ÆNDRING.has(æ.type) || æ.fra_version !== m.version - 1 || !str(æ.begrundelse)) f("ugyldig_ændring", sti);
      else if (æ.type === "D" && !arr(æ.delkompetencer_tilføjet).length && !arr(æ.delkompetencer_fjernet).length) f("d_uden_delkompetenceændring", sti);
    }
  }
  for (const [id, vs] of versioner) {
    const s = [...vs].sort((a, b) => a - b);
    if (s.some((v, i) => v !== i + 1)) f("huller_i_versioner", `mål:${id}`);
  }
  // Forudsætninger: findes og er kredsløbsfri (design §5.2).
  const kanter = new Map();
  for (const m of arr(k.mål)) for (const p of arr(m?.forudsætninger)) {
    if (!målIds.has(p)) f("ukendt_forudsætning", `mål:${m.objective_id}->${p}`);
    if (!kanter.has(m.objective_id)) kanter.set(m.objective_id, new Set());
    kanter.get(m.objective_id).add(p);
  }
  const farve = new Map();
  const dfs = (n) => {
    farve.set(n, 1);
    for (const p of kanter.get(n) ?? []) {
      if (farve.get(p) === 1) { f("kredsløb_i_forudsætninger", `mål:${n}->${p}`); continue; }
      if (!farve.has(p)) dfs(p);
    }
    farve.set(n, 2);
  };
  for (const n of [...kanter.keys()].sort(byStr)) if (!farve.has(n)) dfs(n);
  // Opgaver og versioner.
  for (const o of arr(k.opgaver)) {
    if (!obj(o) || !str(o.question_id)) { f("ugyldig_opgave", `opgave:${o?.question_id}`); continue; }
    for (const v of arr(o.versioner)) {
      const sti = `opgave:${o.question_id}@${v?.sha}`;
      if (!obj(v) || !str(v.sha)) { f("ugyldig_opgaveversion", sti); continue; }
      if (!ITEM_STATUS.has(v.status)) f("ugyldig_status", sti);
      if (!(v.learning_step in STEPS)) f("ukendt_learning_step", sti);
      if (typeof v.guess_ceiling_partial !== "number" || v.guess_ceiling_partial < 0 || v.guess_ceiling_partial > 1) f("ugyldigt_gætteloft", sti);
      if (!str(v.form) || !str(v.evidence_kind)) f("mangler_form", sti);
    }
  }
  // Koblingsversioner.
  const mv = new Set();
  for (const c of arr(k.koblingsversioner)) {
    const sti = `kobling:${c?.mapping_version}`;
    if (!obj(c) || !Number.isInteger(c.mapping_version) || c.mapping_version < 1) { f("ugyldig_version", sti); continue; }
    if (mv.has(c.mapping_version)) f("dublet_version", sti); mv.add(c.mapping_version);
    if (!MAP_STATUS.has(c.status)) f("ugyldig_status", sti);
    if (c.status !== "udkast" && tid(c.godkendt_at) === null) f("mangler_godkendelsestid", sti);
    if (c.status === "tilbagetrukket" && (!obj(c.tilbagetrækning) || !str(c.tilbagetrækning.årsag) || tid(c.tilbagetrækning.at) === null)) f("tilbagetrækning_uden_årsag", sti);
    const set = new Map();
    for (const p of arr(c.poster)) {
      const ps = `${sti}:${p?.question_id}/${p?.objective_id}`;
      const mvv = c.mål_versioner?.[p?.objective_id];
      const m = målVersion(k, p?.objective_id, mvv);
      if (!m) { f("ukendt_målversion", ps); continue; }
      if (!opgaveVersion(k, p.question_id, p.question_content_sha256)) { f("ukendt_opgaveversion", ps); continue; }
      if (!arr(m.delkompetencer).some((d) => d.id === p.subgoal_id)) f("ukendt_delkompetence", ps);
      if (!str(p.variant_group)) f("mangler_variantgruppe", ps);
      const nøgle = `${p.question_id}\u0000${p.question_content_sha256}\u0000${p.objective_id}`;
      const indhold = `${p.subgoal_id}\u0000${p.variant_group}\u0000${p.transfer_distance ?? ""}`;
      if (set.has(nøgle) && set.get(nøgle) !== indhold) f("modstridende_post", ps);
      set.set(nøgle, indhold);
    }
  }
  for (const r of arr(k.rettelsesrelationer)) {
    const sti = `rettelse:${r?.fra_mapping_version}->${r?.til_mapping_version}`;
    if (!obj(r) || r.ændringstype !== "A") { f("rettelsesrelation_ikke_type_a", sti); continue; }
    if (!mv.has(r.fra_mapping_version) || !mv.has(r.til_mapping_version)) f("ukendt_koblingsversion", sti);
  }
  return { ok: fejl.length === 0, fejl: fejl.sort((a, b) => byStr(a.sti, b.sti) || byStr(a.kode, b.kode)) };
}

/**
 * Arv fra en målversion til en anden (DEL 5). Kun fremad (fra ≤ til).
 * @returns {{ arv: "fuld"|"delvis"|"ingen", delkompetencer: string[]|null, kæde: string[], grund: string }}
 */
export function arv(k, objective_id, fra, til) {
  const kæde = [];
  if (fra === til) return { arv: "fuld", delkompetencer: null, kæde, grund: "samme version" };
  if (!(Number.isInteger(fra) && Number.isInteger(til) && fra < til)) return { arv: "ingen", delkompetencer: null, kæde, grund: "kun fremadrettet arv" };
  let fælles = arr(målVersion(k, objective_id, fra)?.delkompetencer).map((d) => d.id);
  let delvis = false;
  for (let v = fra + 1; v <= til; v++) {
    const m = målVersion(k, objective_id, v);
    const æ = m?.ændring;
    if (!m || !obj(æ) || æ.godkendt !== true) return { arv: "ingen", delkompetencer: null, kæde, grund: `v${v}: ændringen er ikke godkendt` };
    kæde.push(`v${v}:${æ.type}`);
    if (æ.type === "C") return { arv: "ingen", delkompetencer: null, kæde, grund: `v${v}: faglig ændring af kompetencen` };
    if (æ.type === "D") {
      delvis = true;
      const nye = new Set(arr(m.delkompetencer).map((d) => d.id));
      const ændrede = new Set(arr(æ.delkompetencer_ændret_betydning));
      fælles = fælles.filter((s) => nye.has(s) && !ændrede.has(s));
    }
  }
  if (!delvis) return { arv: "fuld", delkompetencer: null, kæde, grund: "kun A/B: betydningen er uændret" };
  return { arv: fælles.length ? "delvis" : "ingen", delkompetencer: fælles.sort(byStr), kæde, grund: "D: kun uændrede delkompetencer arves" };
}

/** Den koblingsversion, der var aktiv på tidspunktet `t` (seneste godkendte, ikke tilbagetrukne inden t). */
function aktivVersion(k, t) {
  const tt = tid(t);
  if (tt === null) return null;
  const kand = arr(k?.koblingsversioner).filter((c) => obj(c) && c.status !== "udkast" && tid(c.godkendt_at) !== null && tid(c.godkendt_at) <= tt
    && !(c.status === "tilbagetrukket" && tid(c.tilbagetrækning?.at) !== null && tid(c.tilbagetrækning.at) <= tt));
  return kand.sort((a, b) => b.mapping_version - a.mapping_version)[0] ?? null;
}

/**
 * G1 (DEL 5): koblingen fryses ved serveringen. Returnerer det øjebliksbillede, runden skal bære
 * (`served_objective_ids`, `served_mapping_version`), og som `process-event` kopierer til forsøget. Ukendt → null, aldrig et gæt.
 */
export function fastfrysKobling(k, question_id, question_content_sha256, serveret_at) {
  const c = aktivVersion(k, serveret_at);
  const ov = opgaveVersion(k, question_id, question_content_sha256);
  if (!c || !ov || ov.status !== "godkendt") return { objective_ids: null, objective_mapping_version: null, koblet_at: serveret_at, grund: !c ? "ingen_aktiv_koblingsversion" : "opgaveversion_ikke_godkendt" };
  const ids = [...new Set(arr(c.poster).filter((p) => p.question_id === question_id && p.question_content_sha256 === question_content_sha256).map((p) => p.objective_id))].sort(byStr);
  return ids.length
    ? { objective_ids: ids, objective_mapping_version: c.mapping_version, koblet_at: serveret_at, mål_versioner: Object.fromEntries(ids.map((i) => [i, c.mål_versioner[i]])) }
    : { objective_ids: null, objective_mapping_version: null, koblet_at: serveret_at, grund: "opgaven_er_ikke_koblet" };
}

/**
 * Oversætter L2-kataloget til læsemodellens katalog for ÉT mål i ÉN målversion. Hver koblingsversion bevarer sit
 * nummer (rækker tolkes under deres egen version); poster filtreres efter arv fra koblingsversionens målversion.
 * @returns {{ katalog: object, rapport: Array<object> }}
 */
export function tilLæsemodelKatalog(k, objective_id, version) {
  const m = målVersion(k, objective_id, version);
  if (!m) return { katalog: { mål: [], koblingsversioner: [] }, rapport: [{ fejl: "ukendt_målversion" }] };
  const rapport = [];
  const koblingsversioner = [];
  const rettelser = arr(k.rettelsesrelationer).filter((r) => obj(r) && r.ændringstype === "A" && r.godkendt === true);
  for (const c of arr(k.koblingsversioner).filter(obj).sort((a, b) => a.mapping_version - b.mapping_version)) {
    if (c.status === "udkast") { rapport.push({ mapping_version: c.mapping_version, brugt: false, grund: "udkast" }); continue; }
    let kilde = c;
    let genfortolket = null;
    if (c.status === "tilbagetrukket") {
      const r = rettelser.find((x) => x.fra_mapping_version === c.mapping_version);
      if (!r) { rapport.push({ mapping_version: c.mapping_version, brugt: false, grund: `tilbagetrukket: ${c.tilbagetrækning?.årsag}; ingen godkendt rettelsesrelation` }); continue; }
      kilde = arr(k.koblingsversioner).find((x) => x.mapping_version === r.til_mapping_version);
      genfortolket = r.til_mapping_version;
    }
    const fraV = c.mål_versioner?.[objective_id];
    if (!Number.isInteger(fraV)) { rapport.push({ mapping_version: c.mapping_version, brugt: false, grund: "målet indgår ikke" }); continue; }
    const a = arv(k, objective_id, fraV, version);
    const poster = [];
    let udeladt = 0;
    for (const p of arr(kilde.poster).filter((x) => x.objective_id === objective_id)) {
      // Genfortolkning (A): de rettede poster gælder de rækker, der bærer den gamle versions indholdshash.
      if (a.arv === "ingen" || (a.arv === "delvis" && !a.delkompetencer.includes(p.subgoal_id))) { udeladt++; continue; }
      const ov = opgaveVersion(k, p.question_id, p.question_content_sha256);
      poster.push({
        question_id: p.question_id, question_content_sha256: p.question_content_sha256, objective_id, subgoal_id: p.subgoal_id,
        evidence_kind: ov.evidence_kind, guess_ceiling_partial: ov.guess_ceiling_partial, form: ov.form, pair_count: ov.pair_count ?? null,
        difficulty_tier: ov.difficulty_tier ?? null, transfer_distance: p.transfer_distance ?? ov.transfer_distance ?? null,
        variant_group: p.variant_group, item_valid: ov.status === "godkendt",
      });
    }
    koblingsversioner.push({ mapping_version: c.mapping_version, godkendt: true, poster });
    rapport.push({ mapping_version: c.mapping_version, brugt: true, mål_version: fraV, arv: a.arv, kæde: a.kæde, poster: poster.length, udeladt, genfortolket_af: genfortolket });
  }
  return {
    katalog: { mål: [{ objective_id, objective_version: version, critical_subgoals: kritiske(m) }], koblingsversioner },
    rapport,
  };
}

/** Pilotkrav til ét mål (DEL 3-4): det, der skal være opfyldt, før målet kan bære en afgrænset pilot. */
export function pilotkrav(k, objective_id, version) {
  const m = målVersion(k, objective_id, version);
  const c = aktivVersion(k, "9999-12-31T00:00:00Z");
  const poster = arr(c?.poster).filter((p) => p.objective_id === objective_id);
  const ov = (p) => opgaveVersion(k, p.question_id, p.question_content_sha256);
  const krav = [];
  const tjek = (navn, ok) => krav.push({ krav: navn, ok: !!ok });
  tjek("mål_godkendt_fagligt", m?.status === "godkendt");
  tjek("definition_og_afgrænsning", str(m?.definition) && arr(m?.afgrænsning).length > 0);
  for (const s of kritiske(m)) {
    const ps = poster.filter((p) => p.subgoal_id === s && ov(p)?.status === "godkendt" && STEPS[ov(p).learning_step] === "check");
    tjek(`${s}: ≥2 variantgrupper med selvstændige tjek`, new Set(ps.map((p) => p.variant_group)).size >= 2);
    tjek(`${s}: ≥1 stærk opgave`, ps.some((p) => ov(p).guess_ceiling_partial <= 0.05));
  }
  tjek("retentionstjek (revisit) findes", poster.some((p) => STEPS[ov(p)?.learning_step] === "review"));
  tjek("anvendelse/transfer findes", poster.some((p) => STEPS[ov(p)?.learning_step] === "application"));
  return { ok: krav.every((x) => x.ok), krav };
}
