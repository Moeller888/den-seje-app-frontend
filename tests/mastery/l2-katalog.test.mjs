// FASE 0.9 DEL 2-5: kontrakttests for den lokale L2-prototype (målkatalog, G1-kobling, versionskompatibilitet).
// KUN SYNTETISK. Demonstrationskataloget er ikke autoritativt og kræver faglig gennemgang.
//   node --test tests/mastery/l2-katalog.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validérKatalog, arv, fastfrysKobling, tilLæsemodelKatalog, pilotkrav, berørtEvidens, STEPS } from "../../tools/mastery-fold/l2-katalog.mjs";
import { læs, sha } from "../../tools/mastery-fold/laesemodel.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const MÅL = "kildekritik_ophav";
const DEMO = JSON.parse(readFileSync(new URL("../../tools/mastery-fold/l2-demo/kildekritik_ophav.json", import.meta.url), "utf8"));
const kopi = () => structuredClone(DEMO);
const koder = (k) => validérKatalog(k).fejl.map((f) => f.kode);

/** Ny målversion v2 med ændringstype og (for D) ændrede delkompetencer; koblingsversion 2 dækker v2. */
// K8c (F03, L2 0.5.0): B og D arver kun med en eksplicit, dateret godkendelse af faglig kompatibilitet pr. delkompetence.
// Hjælperen giver derfor som standard en (syntetisk, lokal) godkendt erklæring, der svarer præcis til ændringen
// (tilføjet/fjernet/ændret_betydning, ellers uændret). `kompatibilitet: false` udelader den (ukendt kompatibilitet).
function medV2(type, { tilføj = [], fjern = [], godkendt = true, ændretBetydning, kompatibilitet = true } = {}) {
  const k = kopi();
  const v1 = k.mål[0];
  const dk = [...v1.delkompetencer.filter((d) => !fjern.includes(d.id)), ...tilføj.map((id) => ({ id, kritisk: true, beskrivelse: "SYNTETISK ny delkompetence" }))];
  const status = (id) => (tilføj.includes(id) ? "tilføjet" : fjern.includes(id) ? "fjernet" : (ændretBetydning ?? []).includes(id) ? "ændret_betydning" : "uændret");
  const kp = kompatibilitet && ["B", "D"].includes(type)
    ? { kompatibilitet: { delkompetencer: Object.fromEntries([...new Set([...v1.delkompetencer.map((d) => d.id), ...tilføj])].map((id) => [id, status(id)])), godkendt: true, godkendt_at: "2026-05-31T00:00:00Z" } } : {};
  k.mål.push({ ...structuredClone(v1), version: 2, delkompetencer: dk,
    ændring: { fra_version: 1, type, begrundelse: `SYNTETISK ændring af type ${type}`, godkendt, delkompetencer_tilføjet: tilføj, delkompetencer_fjernet: fjern, delkompetencer_ændret_betydning: ændretBetydning, ...kp } });
  return k;
}

/** Serverens forløb: fryser koblingen ved serveringen og registrerer runden (som testserveren / G1-forslaget). */
function forløb(k, svar) {
  const svarlog = [], instanser = {}, runder = {};
  for (const [i, [q, dag, ok = true]] of svar.entries()) {
    const ov = k.opgaver.find((o) => o.question_id === q).versioner[0];
    const t = at(dag, 1 + i * 0.01);
    const snap = fastfrysKobling(k, q, ov.sha, t);
    const inst = `inst-${i}`;
    const mode = STEPS[ov.learning_step];
    instanser[inst] = { question_id: q, student_id: "e1" };
    // K8a (F07): serverens registrering af runden angiver, at L3-hintloggen (her tom) dækker runden.
    runder[`${inst}#1`] = { student_id: "e1", presented_at: t, served_mode: mode, served_content_sha256: ov.sha, objective_ids: snap.objective_ids, objective_mapping_version: snap.objective_mapping_version, hjælp_registrering: "l3_log" };
    svarlog.push({ id: `a${i}`, source: "server", student_id: "e1", question_instance_id: inst, attempt_no: 1, submission_id: `s${i}`, grading: "auto", was_correct: ok,
      answered_at: t, created_at: t, mode, hints_used: 0, objective_ids: snap.objective_ids, objective_mapping_version: snap.objective_mapping_version, question_content_sha256: ov.sha });
  }
  return { tilstand: "serverautoritativ", svarlog, instanser, runder, hintlog: [], eksponeringer: [] };
}
const vurder = (k, version, kilde, nu = at(30, 0), opt = {}) => {
  const { katalog, rapport } = tilLæsemodelKatalog(k, MÅL, version, opt);
  const ud = læs({ ...kilde, katalog }, P, nu);
  return { r: ud.resultater.find((x) => x.mål === MÅL), ud, rapport };
};
const ALLE_TRE = [["id_a1", 0], ["va_a1", 0], ["be_a1", 0], ["re_1", 2], ["re_2", 9], ["re_3", 10]];

test("K01 demonstrationskataloget er gyldigt; alle strukturelle pilotkrav er opfyldt, men målet er ikke fagligt godkendt", () => {
  assert.deepEqual(validérKatalog(DEMO), { ok: true, fejl: [] });
  const p = pilotkrav(DEMO, MÅL, 1);
  assert.equal(p.ok, false);
  assert.deepEqual(p.krav.filter((x) => !x.ok).map((x) => x.krav), ["mål_godkendt_fagligt"]);
  assert.match(DEMO.status, /SYNTETISK/);
});

test("K02 validering fanger strukturfejl (id, kredsløb, ukendt delkompetence, modstridende post, ændring uden type, D uden delkompetencer)", () => {
  const a = kopi(); a.mål[0].objective_id = "Kildekritik-Ophav"; assert.ok(koder(a).includes("ugyldigt_id"));
  const b = kopi(); b.mål.push({ ...structuredClone(b.mål[0]), objective_id: "andet_maal", forudsætninger: [MÅL] }); b.mål[0].forudsætninger = ["andet_maal"];
  assert.ok(koder(b).includes("kredsløb_i_forudsætninger"));
  const c = kopi(); c.koblingsversioner[0].poster[0].subgoal_id = "ukendt"; assert.ok(koder(c).includes("ukendt_delkompetence"));
  const d = kopi(); d.koblingsversioner[0].poster.push({ ...d.koblingsversioner[0].poster[0], subgoal_id: "valg" }); assert.ok(koder(d).includes("modstridende_post"));
  const e = medV2("B"); delete e.mål[1].ændring.type; assert.ok(koder(e).includes("ugyldig_ændring"));
  const f = medV2("D"); assert.ok(koder(f).includes("d_uden_delkompetenceændring"));
  const g = kopi(); g.opgaver[0].versioner[0].learning_step = "introduction"; assert.ok(koder(g).includes("ukendt_learning_step"));
  const h = kopi(); delete h.koblingsversioner[0].poster[0].variant_group; assert.ok(koder(h).includes("mangler_variantgruppe"));
});

test("K03 G1: koblingen fryses ved serveringen; senere koblingsversioner ændrer ikke et tidligere øjebliksbillede", () => {
  const før = fastfrysKobling(DEMO, "id_a1", "demo-id_a1-v1", at(0, 1));
  assert.deepEqual(før.objective_ids, [MÅL]);
  assert.equal(før.objective_mapping_version, 1);
  assert.deepEqual(før.mål_versioner, { [MÅL]: 1 });
  assert.equal(fastfrysKobling(DEMO, "id_a1", "demo-id_a1-v1", "2026-05-01T00:00:00Z").grund, "ingen_aktiv_koblingsversion");
  assert.equal(fastfrysKobling(DEMO, "id_a1", "ukendt-sha", at(0, 1)).objective_ids, null, "ukendt indholdsversion → null, aldrig et gæt");
  const k = kopi();
  k.koblingsversioner.push({ ...structuredClone(k.koblingsversioner[0]), mapping_version: 2, godkendt_at: at(5, 0) });
  assert.equal(fastfrysKobling(k, "id_a1", "demo-id_a1-v1", at(0, 1)).objective_mapping_version, 1, "serveret før v2 → v1");
  assert.equal(fastfrysKobling(k, "id_a1", "demo-id_a1-v1", at(6, 0)).objective_mapping_version, 2);
  const udkast = kopi(); udkast.koblingsversioner[0].status = "udkast";
  assert.equal(fastfrysKobling(udkast, "id_a1", "demo-id_a1-v1", at(0, 1)).objective_ids, null, "et udkast bruges aldrig");
  // K8a-afslutning: en tilbagetrækning af en opgaveversion skal have årsag og gyldigt tidspunkt (som for
  // koblingsversioner). Fixturen får derfor en gyldig tilbagetrækning; påstanden er uændret. Uden tidspunkt er kataloget
  // ugyldigt, og intet serveres (stadig fail-closed).
  const trukket = kopi(); Object.assign(trukket.opgaver[0].versioner[0], { status: "tilbagetrukket", tilbagetrækning: { årsag: "SYNTETISK", at: at(0, 0.5) } });
  assert.equal(fastfrysKobling(trukket, "id_a1", "demo-id_a1-v1", at(0, 1)).grund, "opgaveversion_ikke_godkendt");
  const udenTid = kopi(); udenTid.opgaver[0].versioner[0].status = "tilbagetrukket";
  assert.equal(fastfrysKobling(udenTid, "id_a1", "demo-id_a1-v1", at(0, 1)).grund, "ugyldigt_katalog");
});

test("K04 stærk evidens i én delkompetence er ikke mestring af målet; alle tre kritiske delkompetencer kræves", () => {
  const kunId = vurder(DEMO, 1, forløb(DEMO, [["id_a1", 0], ["id_b1", 0], ["id_a2", 2], ["re_1", 9]])).r;
  assert.equal(kunId.autoritativ, true);
  // id_a2 deler variantgruppe med id_a1 og udelukkes af motoren (samme_opgave): variantgrupperne virker.
  assert.deepEqual(kunId.resultat.counted_evidence, ["a0", "a1", "a3"]);
  assert.deepEqual(kunId.resultat.excluded, [{ attempt_id: "a2", code: "samme_opgave" }]);
  // Én delkompetence kan give "klaret i dag", men aldrig "mestret".
  assert.notEqual(kunId.resultat.state, "mestret");
  assert.ok(kunId.resultat.insufficiency.includes("mangler_dækning"));
  const alle = vurder(DEMO, 1, forløb(DEMO, ALLE_TRE)).r;
  assert.equal(alle.resultat.state, "mestret");
  assert.deepEqual([...alle.resultat.attributes.dækkede_delmål].sort(), ["begrundelse", "identifikation", "valg"]);
});

test("K05 type A1/B (metadata, præcisering): evidens under v1 arves fuldt af v2; v1-vurderingen er uændret", () => {
  for (const type of ["A1", "B"]) {
    const k = medV2(type);
    assert.deepEqual(validérKatalog(k).ok, true, JSON.stringify(validérKatalog(k).fejl));
    assert.equal(arv(k, MÅL, 1, 2).arv, "fuld");
    const kilde = forløb(k, ALLE_TRE);
    const v1 = vurder(k, 1, kilde).r, v2 = vurder(k, 2, kilde).r;
    assert.equal(v2.resultat.state, "mestret");
    assert.deepEqual(v2.resultat.counted_evidence, v1.resultat.counted_evidence);
    assert.equal(v1.udfald_sha256, vurder(DEMO, 1, forløb(DEMO, ALLE_TRE)).r.udfald_sha256, "den historiske vurdering ændres ikke");
  }
});

test("K06 type C (faglig ændring): ingen arv; v2 starter forfra, v1-historikken bevares", () => {
  const k = medV2("C");
  assert.equal(arv(k, MÅL, 1, 2).arv, "ingen");
  const kilde = forløb(k, ALLE_TRE);
  const { r: v2, rapport } = vurder(k, 2, kilde);
  assert.equal(v2.resultat.state, "ikke_påvist");
  assert.deepEqual(v2.sporbarhed.brugte_rækker, []);
  assert.ok(v2.sporbarhed.afvist_af_læsemodellen.every((a) => a.kode === "kobling_mangler"));
  assert.equal(rapport[0].arv, "ingen");
  assert.equal(vurder(k, 1, kilde).r.resultat.state, "mestret", "v1 er uændret");
});

test("K07 type D (ny kritisk delkompetence): kun uændrede delkompetencer arves; mestring arves ikke uden ny dækning", () => {
  const k = medV2("D", { tilføj: ["kildetype"] });
  const a = arv(k, MÅL, 1, 2);
  // K8c (F03): grundteksten nævner nu den godkendte kompatibilitet; arven er uændret med godkendt erklæring.
  assert.deepEqual(a, { arv: "delvis", delkompetencer: ["begrundelse", "identifikation", "valg"], kæde: ["v2:D"], grund: "D: kun delkompetencer med godkendt kompatibilitet \"uændret\" arves" });
  const v2 = vurder(k, 2, forløb(k, ALLE_TRE)).r;
  assert.equal(v2.resultat.counted_evidence.length, ALLE_TRE.length, "den arvede evidens tæller");
  assert.notEqual(v2.resultat.state, "mestret");
  assert.ok(v2.resultat.insufficiency.includes("mangler_dækning"));
  // En delkompetence, der beholder navnet men skifter betydning, arves ikke.
  const ændret = medV2("D", { tilføj: ["kildetype"], ændretBetydning: ["valg"] });
  assert.deepEqual(arv(ændret, MÅL, 1, 2).delkompetencer, ["begrundelse", "identifikation"]);
  // Fjernes en delkompetence, arves resten fuldt for den nye version.
  const fjernet = medV2("D", { fjern: ["valg"] });
  assert.equal(vurder(fjernet, 2, forløb(fjernet, ALLE_TRE)).r.resultat.counted_evidence.length, 4, "valg-evidensen tæller ikke for v2");
});

test("K08 kæder og godkendelse: ikke-godkendt ændring giver ingen arv; v1→v2(B)→v3(C) giver ingen arv; kun fremad", () => {
  assert.equal(arv(medV2("B", { godkendt: false }), MÅL, 1, 2).arv, "ingen");
  const k = medV2("B");
  k.mål.push({ ...structuredClone(k.mål[1]), version: 3, ændring: { fra_version: 2, type: "C", begrundelse: "SYNTETISK", godkendt: true } });
  assert.equal(arv(k, MÅL, 1, 3).arv, "ingen");
  assert.deepEqual(arv(k, MÅL, 1, 3).kæde, ["v2:B", "v3:C"]);
  assert.equal(arv(k, MÅL, 2, 1).arv, "ingen", "ingen bagudrettet arv");
});

/** v1 havde en forkert delkompetence på be_a1 ("valg"); v2 retter den (A2). Rækkerne bærer stadig v1. */
function medKoblingsfejl({ relation = true } = {}) {
  const k = kopi();
  k.koblingsversioner[0].poster.find((p) => p.question_id === "be_a1").subgoal_id = "valg";
  k.koblingsversioner[0].status = "tilbagetrukket";
  k.koblingsversioner[0].tilbagetrækning = { årsag: "forkert delkompetence på be_a1", at: at(15, 0) };
  k.koblingsversioner.push({ ...structuredClone(DEMO.koblingsversioner[0]), mapping_version: 2, godkendt_at: at(15, 0) });
  if (relation) k.rettelsesrelationer.push({ fra_mapping_version: 1, til_mapping_version: 2, ændringstype: "A2", godkendt: true, godkendt_at: at(15, 0),
    berørte_poster: [{ question_id: "be_a1", question_content_sha256: "demo-be_a1-v1", objective_id: MÅL }], diff: ["be_a1: valg → begrundelse"] });
  return k;
}

test("K09 A2 (koblingsfejl) rettes aldrig stiltiende: tilbagetrukket version bruges kun via en godkendt rettelsesrelation", () => {
  const uden = medKoblingsfejl({ relation: false });
  const kilde = forløb(uden, ALLE_TRE);
  const u = vurder(uden, 1, kilde);
  assert.deepEqual(u.r?.sporbarhed.brugte_rækker ?? [], [], "uden rettelsesrelation bruges v1-rækkerne ikke");
  assert.match(u.rapport[0].grund, /ingen godkendt rettelsesrelation/);
  const k = medKoblingsfejl();
  assert.equal(validérKatalog(k).ok, true, JSON.stringify(validérKatalog(k).fejl));
  const med = vurder(k, 1, kilde);
  assert.equal(med.rapport[0].genfortolket_af, 2);
  assert.equal(med.rapport[0].berørte_poster, 1);
  assert.equal(med.r.resultat.state, "mestret");
  const forkertType = structuredClone(k); forkertType.rettelsesrelationer[0].ændringstype = "C";
  assert.ok(koder(forkertType).includes("rettelsesrelation_ikke_a2"), "kun A2 må genfortolke historiske rækker");
});

test("K11 A1 må ikke ændre faglig betydning, og B må ikke ændre delkompetencer", () => {
  const a1 = medV2("A1"); a1.mål[1].definition += " Også film.";
  assert.ok(koder(a1).includes("a1_ændrer_fagligt_indhold"));
  const a1ok = medV2("A1"); a1ok.mål[1].titel = "Kildens ophav og anvendelighed (rettet stavning)";
  assert.equal(validérKatalog(a1ok).ok, true, "en ren titelrettelse er A1");
  const b = medV2("B", { tilføj: ["kildetype"] });
  assert.ok(koder(b).includes("b_ændrer_delkompetencer"), "en ny delkompetence er D, ikke B");
  assert.ok(koder(medV2("A")).includes("ugyldig_ændring"), "den gamle samlede type A findes ikke længere");
});

test("K12 A2 kræver listede berørte poster; den berørte evidens kan identificeres præcist", () => {
  const k = medKoblingsfejl();
  const kilde = forløb(k, ALLE_TRE);
  const be = kilde.svarlog.find((x) => kilde.instanser[x.question_instance_id].question_id === "be_a1");
  assert.deepEqual(berørtEvidens(k, 1, kilde.svarlog, kilde.instanser), [be.id], "kun be_a1-rækken revurderes");
  const tom = structuredClone(k); tom.rettelsesrelationer[0].berørte_poster = [];
  assert.ok(koder(tom).includes("a2_uden_berørte_poster"));
  const skjult = structuredClone(k); skjult.koblingsversioner[1].poster.find((p) => p.question_id === "va_a1").subgoal_id = "begrundelse";
  assert.ok(koder(skjult).includes("a2_ulistet_ændring"), "en ændring, der ikke er listet, afvises");
  const uændret = structuredClone(k); uændret.rettelsesrelationer[0].berørte_poster.push({ question_id: "id_a1", question_content_sha256: "demo-id_a1-v1", objective_id: MÅL });
  assert.ok(koder(uændret).includes("a2_berørt_post_uændret"));
});

test("K13 historikken kan genskabes under sit oprindelige grundlag (grundlag_at før rettelsen)", () => {
  const før = kopi(); før.koblingsversioner[0].poster.find((p) => p.question_id === "be_a1").subgoal_id = "valg";
  const efter = medKoblingsfejl();
  const kilde = forløb(før, ALLE_TRE);
  // K8a-afslutning: den oprindelige vurdering blev foretaget, før rettelsen (dateret dag 15) fandtes, dvs. på dag 12
  // (alle svar ligger senest dag 10). Tidligere brugte testen dag 30, hvor rettelsen ifølge sin egen dato var kendt.
  const original = vurder(før, 1, kilde, at(12, 0)).r;
  const genskabt = vurder(efter, 1, kilde, at(12, 0), { grundlag_at: at(10, 0) });
  assert.equal(genskabt.r.grundlag_sha256, original.grundlag_sha256, "samme grundlag som før rettelsen fandtes");
  assert.equal(genskabt.r.udfald_sha256, original.udfald_sha256);
  assert.match(genskabt.rapport[1].grund, /ikke godkendt på grundlagstidspunktet/);
  // Et grundlag fra dag 10 er ikke foreneligt med en vurdering på dag 30 (rettelsen dag 15 ligger imellem).
  const uforeneligt = vurder(efter, 1, kilde, at(30, 0), { grundlag_at: at(10, 0) }).r;
  assert.equal(uforeneligt.katalog_proveniens, "l2_grundlag_uforeneligt");
  assert.ok(uforeneligt.mangler.includes("katalog_uverificeret"));
  const nu = vurder(efter, 1, kilde).r;
  assert.notEqual(nu.grundlag_sha256, original.grundlag_sha256, "den rettede vurdering er en ny vurdering, ikke en omskrivning");
});

test("K10 determinisme og sporbarhed: samme katalog og log giver samme katalog-hash og samme vurdering", () => {
  const a = tilLæsemodelKatalog(DEMO, MÅL, 1), b = tilLæsemodelKatalog(kopi(), MÅL, 1);
  assert.equal(sha(a.katalog), sha(b.katalog));
  const r1 = vurder(DEMO, 1, forløb(DEMO, ALLE_TRE)).r, r2 = vurder(kopi(), 1, forløb(kopi(), ALLE_TRE)).r;
  assert.equal(r1.grundlag_sha256, r2.grundlag_sha256);
  assert.deepEqual(a.rapport, [{ mapping_version: 1, brugt: true, mål_version: 1, arv: "fuld", kæde: [], poster: 15, udeladt: 0, genfortolket_af: null }]);
});
