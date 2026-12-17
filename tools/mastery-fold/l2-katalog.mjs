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
import { kontrollérTid } from "./fold-tidskontrakt.mjs";
export const L2_VERSION = "l2-katalog-0.5.0";
// 0.5.0 (K8c, F03): faglig versionskompatibilitet skal være eksplicit og dateret godkendt; ukendt er aldrig godkendt.
//   En målversions `ændring` kan bære `kompatibilitet: { delkompetencer: { <id>: status }, godkendt, godkendt_at }` med
//   status "uændret" | "ændret_betydning" | "tilføjet" | "fjernet" | "ukendt" for HVER delkompetence i den forrige og
//   den nye version. En almindelig godkendelse af ændringen (`ændring.godkendt`) er ikke en godkendelse af
//   kompatibiliteten.
//   A1  uændret: fuld arv, når definition, afgrænsning og delkompetencer er uændrede (mekanisk kontrol som før).
//   A2  uændret (K7: rettelsesrelationer mellem koblingsversioner).
//   B   fuld arv KUN med godkendt kompatibilitet, der er kendt på grundlagstidspunktet, og hvor alle delkompetencer er
//       "uændret". Uden den: ingen arv. En B, der erklærer andet end "uændret" eller ændrer kritikalitet, er ugyldig
//       (det er D).
//   C   ingen arv (som før).
//   D   kan nu repræsentere tilføjede, fjernede og betydningsændrede delkompetencer (også uden id-ændring) og
//       kombinationer. Arv KUN med godkendt, kendt kompatibilitet og kun for delkompetencer erklæret "uændret";
//       "ændret_betydning" og "ukendt" arves ikke. Uden godkendt kompatibilitet: ingen arv.
//   Kæder: hvert trin kræver sin egen godkendelse; et ukendt trin giver ingen arv (aldrig fuld gennem en kæde).
//   Mestring arves aldrig: motoren genberegner på den arvede evidens. Arv gælder pr. koblingspost, og en post har
//   præcis én delkompetence pr. mål (`modstridende_post`), så en kompatibel og en inkompatibel delkompetence aldrig
//   deler én post. Kompatibilitetsgodkendelser er daterede kataloghændelser (historisk genskabelse via grundlag_at,
//   `l2Grundlag`). Syntetiske godkendelser i fixtures er lokale demonstrationer, ikke faglige beslutninger.
// 0.4.0 (K8a):
//   F13  Én fælles valideret indgang: `tilLæsemodelKatalog` er det eneste sted, arvereglerne (A1/B/C/D) anvendes. Dens
//        katalog registreres i et modulprivat register sammen med en kopi af indholdet (`erL2Katalog`). Læsemodellen
//        accepterer kun arv mellem målversioner fra et registreret, uændret katalog. Registreringen er objektidentitet i
//        processen, ikke et felt i inputtet, og kan derfor ikke selvangives; et serialiseret eller ændret katalog er
//        ikke længere registreret. Hver koblingsversion bærer `mål_versioner` (den målversion, posterne blev koblet
//        under) og `arv` pr. mål.
//   F18  En opgaveversion trukket tilbage i kataloget (autoritativ tilbagetrækning af fejlbehæftet indhold) er ugyldig
//        fra sit tilbagetrækningstidspunkt: ved et grundlag før tidspunktet er den gyldig (historisk genskabelse).
//   K8a-afslutning:
//   - Validering gælder de faktisk anvendte oplysninger: registeret gemmer en dybt frossen kopi af kataloget, og
//     `l2Grundlag` udleverer KOPIEN (ikke kalderens objekt). En getter eller en toJSON-metode på kalderens objekt kan
//     derfor ikke ændre det, læsemodellen bruger.
//   - Grundlagstidspunktet registreres. `l2Grundlag(katalog, now)` afviser et katalog, hvis en dateret
//     kataloghændelse (godkendelse, tilbagetrækning, rettelsesrelation) ligger mellem grundlagstidspunktet og `now`:
//     så er kataloget ikke det, der var kendt på vurderingstidspunktet (`grundlag_uforeneligt`).
//   - En tilbagetrækning af en opgaveversion kræver årsag og gyldigt tidspunkt (som for koblingsversioner, F05);
//     ellers er kataloget ugyldigt (`tilbagetrækning_uden_årsag`). Et ukendt tidspunkt fremstilles dermed aldrig som
//     kendt historisk ugyldighed: hele grundlaget afvises synligt i stedet.
//   - F08: tidspunkter kontrolleres med tidskontraktens `kontrollérTid` (ingen stiltiende kalenderoverløb).
// 0.3.0 (K7, review af PR #804):
//   F05  Fail-closed: `tilLæsemodelKatalog`, `fastfrysKobling`, `pilotkrav` og `berørtEvidens` validerer kataloget selv
//        og bruger aldrig et ugyldigt katalog som grundlag. En tilbagetrukken koblingsversion uden gyldigt
//        tilbagetrækningstidspunkt behandles som tilbagetrukket (aldrig som aktiv).
//   F06  En A2-rettelsesrelation skal pege fra en tilbagetrukken version til en godkendt (eller selv korrekt rettet)
//        version, der var godkendt senest samtidig med relationen, med samme målversion for de berørte mål. Højst én
//        godkendt relation pr. kildeversion; ingen kredsløb. Kæder følges kun gennem godkendte relationer og kun med
//        det, der var kendt på grundlagstidspunktet.
// 0.2.0 (FASE 1.0 DEL 7): A deles i A1 og A2.
//   A1  administrativ metadatarettelse uden faglig betydning (målversion): fuld arv, men KUN hvis definition,
//       afgrænsning og delkompetencer er uændrede; ellers afvises versionen (a1_ændrer_fagligt_indhold).
//   A2  rettelse af en forkert opgave- eller læringsmålskobling (rettelsesrelation mellem koblingsversioner): de
//       berørte poster skal være listet; den berørte evidens kan identificeres (`berørtEvidens`) og revurderes.
//   B   sproglig præcisering: delkompetencerne skal være de samme (ellers er det D).
//   Historik: `tilLæsemodelKatalog(..., { grundlag_at })` ignorerer godkendelser, tilbagetrækninger og rettelser efter
//   grundlag_at, så en historisk vurdering kan genskabes under sit oprindelige grundlag.

/** Serverens trin (kopi af supabase/functions/_shared/learning-sequence.ts STEPS på origin/main). */
export const STEPS = Object.freeze({
  guided_practice: "practice", revision: "practice", independent_application: "check", transfer: "application", revisit: "review",
});
const ID = /^[a-z][a-z0-9_]{0,63}$/; // D-329
const ÆNDRING = new Set(["A1", "B", "C", "D"]);
const KOMPATIBILITET = new Set(["uændret", "ændret_betydning", "tilføjet", "fjernet", "ukendt"]); // F03 (0.5.0)
const fagligt = (m) => JSON.stringify([m?.definition ?? null, arr(m?.afgrænsning), arr(m?.delkompetencer).map((d) => [d?.id, d?.kritisk === true, d?.beskrivelse ?? null])]);
const delIds = (m) => arr(m?.delkompetencer).map((d) => d?.id).sort(byStr).join("\u0000");
const MAP_STATUS = new Set(["udkast", "godkendt", "tilbagetrukket"]);
const ITEM_STATUS = new Set(["udkast", "godkendt", "tilbagetrukket"]);
const arr = (a) => (Array.isArray(a) ? a : []);
const obj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const str = (s) => typeof s === "string" && s.length > 0;
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// F08 (K8a-afslutning): samme tidskontrol som tidskontrakten; Date.parse alene ruller fx 30. februar over til marts.
const tid = (s) => (kontrollérTid(s) === "ok" ? Date.parse(s) : null);

const målVersion = (k, id, v) => arr(k?.mål).find((m) => obj(m) && m.objective_id === id && m.version === v) ?? null;
const opgaveVersion = (k, q, sha) => arr(arr(k?.opgaver).find((o) => obj(o) && o.question_id === q)?.versioner).find((v) => obj(v) && v.sha === sha) ?? null;
const kritiske = (m) => arr(m?.delkompetencer).filter((d) => obj(d) && d.kritisk === true).map((d) => d.id).sort(byStr);

/** F03 (0.5.0): kompatibilitetserklæringen skal være fuldstændig, konsistent med versionerne og dateret, hvis godkendt. */
function validérKompatibilitet(æ, forrige, m, sti, f) {
  const kp = æ.kompatibilitet;
  if (!obj(kp) || !obj(kp.delkompetencer)) { f("ugyldig_kompatibilitet", sti); return; }
  const før = new Set(arr(forrige.delkompetencer).map((d) => d?.id)), efter = new Set(arr(m.delkompetencer).map((d) => d?.id));
  const alle = [...new Set([...før, ...efter])].sort(byStr);
  const d = kp.delkompetencer;
  if (Object.keys(d).sort(byStr).join("\u0000") !== alle.join("\u0000") || !Object.values(d).every((x) => KOMPATIBILITET.has(x))) { f("ugyldig_kompatibilitet", sti); return; }
  for (const id of alle) {
    const ok = d[id] === "tilføjet" ? !før.has(id) && efter.has(id) : d[id] === "fjernet" ? før.has(id) && !efter.has(id) : før.has(id) && efter.has(id);
    if (!ok) f("kompatibilitet_modstrid", `${sti}:${id}`);
  }
  // De ældre lister skal stemme med erklæringen.
  for (const [liste, status] of [["delkompetencer_tilføjet", "tilføjet"], ["delkompetencer_fjernet", "fjernet"], ["delkompetencer_ændret_betydning", "ændret_betydning"]]) {
    for (const id of arr(æ[liste])) if (d[id] !== status) f("kompatibilitet_modstrid", `${sti}:${id}`);
  }
  if (æ.type === "B" && Object.values(d).some((x) => x !== "uændret")) f("b_med_ændret_kompatibilitet", sti);
  if (æ.type === "A1" && Object.values(d).some((x) => x !== "uændret")) f("a1_med_ændret_kompatibilitet", sti);
  if (kp.godkendt === true && tid(kp.godkendt_at) === null) f("kompatibilitet_uden_godkendelsestid", sti);
}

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
      else if (æ.type === "D" && !arr(æ.delkompetencer_tilføjet).length && !arr(æ.delkompetencer_fjernet).length
        && !arr(æ.delkompetencer_ændret_betydning).length && !(obj(æ.kompatibilitet?.delkompetencer) && Object.values(æ.kompatibilitet.delkompetencer).some((x) => x !== "uændret"))) f("d_uden_delkompetenceændring", sti);
      else {
        const forrige = arr(k.mål).find((x) => obj(x) && x.objective_id === m.objective_id && x.version === m.version - 1);
        if (forrige && æ.type === "A1" && fagligt(forrige) !== fagligt(m)) f("a1_ændrer_fagligt_indhold", sti);
        if (forrige && æ.type === "B" && delIds(forrige) !== delIds(m)) f("b_ændrer_delkompetencer", sti);
        if (forrige && æ.type === "B" && kritiske(forrige).join("\u0000") !== kritiske(m).join("\u0000")) f("b_ændrer_kritikalitet", sti); // F03 (0.5.0)
        if (forrige && æ.kompatibilitet !== undefined) validérKompatibilitet(æ, forrige, m, sti, f); // F03 (0.5.0)
      }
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
      // K8a-afslutning (F18): som for koblingsversioner kræver en tilbagetrækning årsag og gyldigt tidspunkt.
      if (v.status === "tilbagetrukket" && (!obj(v.tilbagetrækning) || !str(v.tilbagetrækning.årsag) || tid(v.tilbagetrækning.at) === null)) f("tilbagetrækning_uden_årsag", sti);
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
  const godkendteFra = new Map(); // F06: fra → [til] for godkendte relationer
  for (const r of arr(k.rettelsesrelationer)) {
    const sti = `rettelse:${r?.fra_mapping_version}->${r?.til_mapping_version}`;
    if (!obj(r) || r.ændringstype !== "A2") { f("rettelsesrelation_ikke_a2", sti); continue; }
    if (!mv.has(r.fra_mapping_version) || !mv.has(r.til_mapping_version)) { f("ukendt_koblingsversion", sti); continue; }
    if (r.fra_mapping_version === r.til_mapping_version) { f("a2_selvrelation", sti); continue; }
    if (r.godkendt === true && tid(r.godkendt_at) === null) f("mangler_godkendelsestid", sti);
    const fra = arr(k.koblingsversioner).find((c) => c?.mapping_version === r.fra_mapping_version);
    const til = arr(k.koblingsversioner).find((c) => c?.mapping_version === r.til_mapping_version);
    // F06: kilden skal være trukket tilbage; destinationen skal være godkendt senest samtidig med relationen.
    if (fra?.status !== "tilbagetrukket") f("a2_kilde_ikke_tilbagetrukket", sti);
    if (til?.status === "udkast" || !MAP_STATUS.has(til?.status)) f("a2_destination_ikke_godkendt", sti);
    else if (tid(til.godkendt_at) !== null && tid(r.godkendt_at) !== null && tid(til.godkendt_at) > tid(r.godkendt_at)) f("a2_destination_godkendt_efter_relation", sti);
    for (const o of new Set(arr(r.berørte_poster).map((b) => b?.objective_id))) {
      if (fra?.mål_versioner?.[o] !== til?.mål_versioner?.[o]) f("a2_målversion_afviger", `${sti}:${o}`);
    }
    if (r.godkendt === true) {
      if (!godkendteFra.has(r.fra_mapping_version)) godkendteFra.set(r.fra_mapping_version, []);
      godkendteFra.get(r.fra_mapping_version).push(r.til_mapping_version);
    }
    const post = (c, b) => arr(c?.poster).find((p) => p.question_id === b?.question_id && p.question_content_sha256 === b?.question_content_sha256 && p.objective_id === b?.objective_id);
    if (!arr(r.berørte_poster).length) f("a2_uden_berørte_poster", sti);
    for (const b of arr(r.berørte_poster)) {
      const a = post(fra, b), c = post(til, b);
      if (JSON.stringify(a ?? null) === JSON.stringify(c ?? null)) f("a2_berørt_post_uændret", `${sti}:${b?.question_id}`);
    }
    // Alle ændrede poster skal være listet: ingen stiltiende ændringer ud over de berørte.
    const nøgler = new Set(arr(r.berørte_poster).map((b) => `${b?.question_id}\u0000${b?.question_content_sha256}\u0000${b?.objective_id}`));
    for (const p of [...arr(fra?.poster), ...arr(til?.poster)]) {
      const n = `${p.question_id}\u0000${p.question_content_sha256}\u0000${p.objective_id}`;
      if (!nøgler.has(n) && JSON.stringify(post(fra, p) ?? null) !== JSON.stringify(post(til, p) ?? null)) f("a2_ulistet_ændring", `${sti}:${p.question_id}`);
    }
  }
  // F06: højst én godkendt relation pr. kildeversion; en tilbagetrukken destination kræver selv en godkendt relation
  // videre; ingen kredsløb.
  for (const [fraV, tilV] of godkendteFra) {
    if (tilV.length > 1) f("a2_modstridende_relationer", `rettelse:${fraV}`);
    for (const t of tilV) {
      const til = arr(k.koblingsversioner).find((c) => c?.mapping_version === t);
      if (til?.status === "tilbagetrukket" && !godkendteFra.has(t)) f("a2_destination_tilbagetrukket", `rettelse:${fraV}->${t}`);
    }
  }
  for (const start of [...godkendteFra.keys()].sort((a, b) => a - b)) {
    const set = new Set([start]);
    let cur = start;
    while (godkendteFra.get(cur)?.length === 1) {
      cur = godkendteFra.get(cur)[0];
      if (set.has(cur)) { f("a2_kredsløb", `rettelse:${start}`); break; }
      set.add(cur);
    }
  }
  return { ok: fejl.length === 0, fejl: fejl.sort((a, b) => byStr(a.sti, b.sti) || byStr(a.kode, b.kode)) };
}

/**
 * Arv fra en målversion til en anden (DEL 5). Kun fremad (fra ≤ til).
 * 0.5.0 (F03): B og D kræver en godkendt kompatibilitet, der er kendt på grundlagstidspunktet `gT` (ms; standard:
 * alt kendt). Ukendt kompatibilitet giver ingen arv.
 * @returns {{ arv: "fuld"|"delvis"|"ingen", delkompetencer: string[]|null, kæde: string[], grund: string }}
 */
export function arv(k, objective_id, fra, til, gT = Infinity) {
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
    if (æ.type === "B" || æ.type === "D") {
      // F03 (0.5.0): kun en godkendt, kendt og (for B) fuldt "uændret" kompatibilitet giver arv.
      const kp = æ.kompatibilitet;
      const godkendt = obj(kp) && kp.godkendt === true && obj(kp.delkompetencer) && tid(kp.godkendt_at) !== null && tid(kp.godkendt_at) <= gT;
      if (!godkendt) return { arv: "ingen", delkompetencer: null, kæde, grund: `v${v}: ${æ.type} uden godkendt faglig kompatibilitet på grundlagstidspunktet (ukendt kompatibilitet giver ingen arv)` };
      if (æ.type === "B" && !Object.values(kp.delkompetencer).every((x) => x === "uændret")) return { arv: "ingen", delkompetencer: null, kæde, grund: `v${v}: B med ændret kompatibilitet` };
      if (æ.type === "D") {
        delvis = true;
        const nye = new Set(arr(m.delkompetencer).map((d) => d.id));
        fælles = fælles.filter((s) => nye.has(s) && kp.delkompetencer[s] === "uændret");
      }
    }
  }
  if (!delvis) return { arv: "fuld", delkompetencer: null, kæde, grund: "kun A1 og B med godkendt kompatibilitet: betydningen er uændret" };
  return { arv: fælles.length ? "delvis" : "ingen", delkompetencer: fælles.sort(byStr), kæde, grund: "D: kun delkompetencer med godkendt kompatibilitet \"uændret\" arves" };
}

/** Den koblingsversion, der var aktiv på tidspunktet `t` (seneste godkendte, ikke tilbagetrukne inden t). */
function aktivVersion(k, t) {
  const tt = tid(t);
  if (tt === null) return null;
  const kand = arr(k?.koblingsversioner).filter((c) => obj(c) && MAP_STATUS.has(c.status) && c.status !== "udkast" && tid(c.godkendt_at) !== null && tid(c.godkendt_at) <= tt
    && !trukketTilbage(c, tt));
  return kand.sort((a, b) => b.mapping_version - a.mapping_version)[0] ?? null;
}
/** F05: tilbagetrukket på tidspunktet `tt`. Et manglende eller ugyldigt tidspunkt tæller som tilbagetrukket (fail-closed). */
function trukketTilbage(c, tt) {
  if (c?.status !== "tilbagetrukket") return false;
  const at = tid(c.tilbagetrækning?.at);
  return at === null || at <= tt;
}
/**
 * F13: kataloger produceret af `tilLæsemodelKatalog` → { json, kopi (dybt frossen), grundlag_at, grundlag_ms,
 * hændelser (daterede kataloghændelser i ms) } (modulprivat).
 */
const REGISTRERET = new WeakMap();
const json = (k) => { try { return JSON.stringify(k); } catch { return null; } };
const dybFrys = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(dybFrys); Object.freeze(o); } return o; };
/**
 * F13: er kataloget produceret af L2's validerede indgang og uændret siden? Kun da er arvereglerne håndhævet.
 * @returns {boolean}
 */
export function erL2Katalog(katalog) {
  const r = obj(katalog) ? REGISTRERET.get(katalog) : undefined;
  return !!r && json(katalog) === r.json;
}
/**
 * K8a-afslutning: det validerede L2-grundlag for en vurdering på tidspunktet `now`.
 * ok: `katalog` er L2's egen, dybt frosne kopi fra indgangen; det er den, der skal bruges (ikke kalderens objekt).
 * Ellers `grund`: "ikke_l2" (ikke produceret af indgangen, fx en kopi eller et direkte konstrueret katalog), "ændret"
 * (ændret efter indgangen), "ugyldig_now", eller "grundlag_uforeneligt" (en dateret kataloghændelse ligger mellem
 * grundlagstidspunktet og `now`, så kataloget er ikke det, der var kendt på vurderingstidspunktet).
 * Lokal validering; ikke produktionsmæssig autoritet.
 */
export function l2Grundlag(katalog, now) {
  const r = obj(katalog) ? REGISTRERET.get(katalog) : undefined;
  if (!r) return { ok: false, grund: "ikke_l2" };
  if (json(katalog) !== r.json) return { ok: false, grund: "ændret" };
  const n = tid(now);
  if (n === null) return { ok: false, grund: "ugyldig_now" };
  const lo = Math.min(r.grundlag_ms, n), hi = Math.max(r.grundlag_ms, n);
  if (r.hændelser.some((t) => t > lo && t <= hi)) return { ok: false, grund: "grundlag_uforeneligt" };
  return { ok: true, katalog: r.kopi, grundlag_at: r.grundlag_at };
}
/** Daterede hændelser, som `tilLæsemodelKatalog` afhænger af gennem grundlagstidspunktet. */
function hændelser(k) {
  const ts = [
    ...arr(k?.koblingsversioner).flatMap((c) => [c?.godkendt_at, c?.tilbagetrækning?.at]),
    ...arr(k?.rettelsesrelationer).map((r) => r?.godkendt_at),
    ...arr(k?.opgaver).flatMap((o) => arr(o?.versioner).map((v) => v?.tilbagetrækning?.at)),
    ...arr(k?.mål).map((m) => m?.ændring?.kompatibilitet?.godkendt_at), // F03 (0.5.0)
  ].map(tid).filter((t) => t !== null);
  return [...new Set(ts)].sort((a, b) => a - b);
}
/** F05: et ugyldigt katalog bruges aldrig som grundlag. */
function ugyldigt(k) {
  const v = validérKatalog(k);
  return v.ok ? null : v.fejl;
}

/**
 * G1 (DEL 5): koblingen fryses ved serveringen. Returnerer det øjebliksbillede, runden skal bære
 * (`served_objective_ids`, `served_mapping_version`), og som `process-event` kopierer til forsøget. Ukendt → null, aldrig et gæt.
 */
export function fastfrysKobling(k, question_id, question_content_sha256, serveret_at) {
  const fejl = ugyldigt(k);
  if (fejl) return { objective_ids: null, objective_mapping_version: null, koblet_at: serveret_at, grund: "ugyldigt_katalog", valideringsfejl: fejl };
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
export function tilLæsemodelKatalog(k, objective_id, version, { grundlag_at = null } = {}) {
  const gT = grundlag_at === null ? Infinity : tid(grundlag_at);
  if (gT === null) return { katalog: { mål: [], koblingsversioner: [] }, rapport: [{ fejl: "ugyldigt_grundlag_at" }] };
  const valideringsfejl = ugyldigt(k);
  if (valideringsfejl) return { katalog: { mål: [], koblingsversioner: [] }, rapport: [{ fejl: "ugyldigt_katalog", valideringsfejl }] };
  const kendt = (at) => tid(at) !== null && tid(at) <= gT; // kun det, der var godkendt på grundlagstidspunktet
  const m = målVersion(k, objective_id, version);
  if (!m) return { katalog: { mål: [], koblingsversioner: [] }, rapport: [{ fejl: "ukendt_målversion" }] };
  const rapport = [];
  const koblingsversioner = [];
  const rettelser = arr(k.rettelsesrelationer).filter((r) => obj(r) && r.ændringstype === "A2" && r.godkendt === true && kendt(r.godkendt_at));
  const alle = arr(k.koblingsversioner).filter(obj);
  for (const c of alle.slice().sort((a, b) => a.mapping_version - b.mapping_version)) {
    if (c.status === "udkast" || !kendt(c.godkendt_at)) { rapport.push({ mapping_version: c.mapping_version, brugt: false, grund: c.status === "udkast" ? "udkast" : "ikke godkendt på grundlagstidspunktet" }); continue; }
    let kilde = c;
    let genfortolket = null;
    // F05/F06: en tilbagetrukken version (også uden gyldigt tidspunkt) bruges kun gennem en kæde af godkendte
    // rettelsesrelationer til en version, der var godkendt og ikke selv tilbagetrukket på grundlagstidspunktet.
    let stop = null;
    const besøgt = new Set([c.mapping_version]);
    while (trukketTilbage(kilde, gT)) {
      const rs = rettelser.filter((x) => x.fra_mapping_version === kilde.mapping_version);
      if (!rs.length) { stop = kilde === c ? `tilbagetrukket: ${c.tilbagetrækning?.årsag}; ingen godkendt rettelsesrelation` : `rettelseskæden ender i en tilbagetrukken version (${kilde.mapping_version}); ingen godkendt rettelsesrelation`; break; }
      if (rs.length > 1) { stop = "modstridende rettelsesrelationer"; break; }
      const næste = alle.find((x) => x.mapping_version === rs[0].til_mapping_version);
      if (!næste || næste.status === "udkast" || !kendt(næste.godkendt_at)) { stop = "rettelsens destination var ikke godkendt på grundlagstidspunktet"; break; }
      if (besøgt.has(næste.mapping_version)) { stop = "kredsløb i rettelsesrelationer"; break; }
      besøgt.add(næste.mapping_version);
      kilde = næste;
      genfortolket = næste.mapping_version;
    }
    if (stop) { rapport.push({ mapping_version: c.mapping_version, brugt: false, grund: stop }); continue; }
    const fraV = c.mål_versioner?.[objective_id];
    if (!Number.isInteger(fraV)) { rapport.push({ mapping_version: c.mapping_version, brugt: false, grund: "målet indgår ikke" }); continue; }
    const a = arv(k, objective_id, fraV, version, gT);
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
        // F18: autoritativ tilbagetrækning af opgaveversionen gælder fra sit tidspunkt (historisk genskabelse).
        variant_group: p.variant_group, item_valid: ov.status === "godkendt" || (ov.status === "tilbagetrukket" && !trukketTilbage(ov, gT)),
      });
    }
    // F13: målversionen, posterne blev koblet under, og den arv, der er anvendt til den ønskede version.
    koblingsversioner.push({ mapping_version: c.mapping_version, godkendt: true, mål_versioner: { [objective_id]: fraV }, arv: { [objective_id]: a.arv }, poster });
    rapport.push({ mapping_version: c.mapping_version, brugt: true, mål_version: fraV, arv: a.arv, kæde: a.kæde, poster: poster.length, udeladt, genfortolket_af: genfortolket,
      ...(genfortolket !== null ? { berørte_poster: arr(rettelser.find((x) => x.fra_mapping_version === c.mapping_version)?.berørte_poster).length } : {}) });
  }
  const katalog = { mål: [{ objective_id, objective_version: version, critical_subgoals: kritiske(m) }], koblingsversioner };
  // F13 + K8a-afslutning: registrér indhold, en frossen kopi og grundlaget.
  const j = JSON.stringify(katalog);
  REGISTRERET.set(katalog, { json: j, kopi: dybFrys(JSON.parse(j)), grundlag_at, grundlag_ms: gT, hændelser: hændelser(k) });
  return { katalog, rapport };
}

/**
 * A2: identificér den evidens, en godkendt rettelsesrelation berører: rækker tolket under den fejlbehæftede
 * koblingsversion, hvis (opgave, indholdshash, mål) står i relationens `berørte_poster`. De revurderes; ingen andre.
 */
export function berørtEvidens(k, fra_mapping_version, svarlog, instanser) {
  // F05: et ugyldigt katalog kan ikke udpege berørt evidens; fejlen er synlig, ikke en tom liste.
  const fejl = ugyldigt(k);
  if (fejl) throw new Error(`ugyldigt_katalog: ${fejl.map((x) => x.kode).join(",")}`);
  // F06: kun en godkendt relation udpeger evidens til revurdering.
  const r = arr(k?.rettelsesrelationer).find((x) => obj(x) && x.ændringstype === "A2" && x.godkendt === true && x.fra_mapping_version === fra_mapping_version);
  if (!r) return [];
  const b = new Set(arr(r.berørte_poster).map((p) => `${p.question_id}\u0000${p.question_content_sha256}`));
  return arr(svarlog).filter((x) => obj(x) && x.objective_mapping_version === fra_mapping_version && b.has(`${instanser?.[x.question_instance_id]?.question_id}\u0000${x.question_content_sha256}`)).map((x) => x.id).sort(byStr);
}

/** Pilotkrav til ét mål (DEL 3-4): det, der skal være opfyldt, før målet kan bære en afgrænset pilot. */
export function pilotkrav(k, objective_id, version) {
  const m = målVersion(k, objective_id, version);
  const c = aktivVersion(k, "9999-12-31T00:00:00Z");
  const poster = arr(c?.poster).filter((p) => p.objective_id === objective_id);
  const ov = (p) => opgaveVersion(k, p.question_id, p.question_content_sha256);
  const krav = [];
  const tjek = (navn, ok) => krav.push({ krav: navn, ok: !!ok });
  tjek("katalog_gyldigt", ugyldigt(k) === null); // F05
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
