// K7: regressionstests for de bekræftede fund F01, F04, F05, F06 og F08 i review af PR #804 (2026-12-16).
// KUN SYNTETISK. Hver test har en forventning, der er begrundet uafhængigt af implementeringen:
// - F01/F04: en afvist oplysning må ikke have NOGEN virkning. Forventningen er derfor "resultatet er identisk med det
//   resultat, man får, når oplysningen slet ikke er i inputtet" (hele resultatet: tilstand, observationer, sporbarhed,
//   tid, sikkerhed og repetition), ikke kun en sluttilstand.
// - F05/F06: et katalog, der ikke validerer, giver intet grundlag (tomt katalog og en synlig fejl).
// - F08: samme absolutte tidspunkter giver samme resultat på enhver maskintidszone.
// Testene F01-1, F01-2, F01-3, F04-1, F05-1, F05-2, F06-1 og F08-1 fejler på K6 (cd3d2e2d); se K7-rapporten.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { nyTestserver } from "../../tools/mastery-fold/evidenskaede-testserver.mjs";
import { læs, AFVISNINGSKODER } from "../../tools/mastery-fold/laesemodel.mjs";
import { validérKatalog, tilLæsemodelKatalog, fastfrysKobling, berørtEvidens, pilotkrav } from "../../tools/mastery-fold/l2-katalog.mjs";
import { foldMastery } from "../../tools/mastery-fold/fold.mjs";
import { foldMasteryMedTidskontrakt, kontrollérTid, TIDSKONTRAKT_VERSION } from "../../tools/mastery-fold/fold-tidskontrakt.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at, attempt, input, PILOT } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const MÅL = "maal_1";
const NU = at(20, 0);
const meta = (sub) => ({ subgoal_id: sub, evidence_kind: "genkaldelse", guess_ceiling_partial: 0.01, form: "kort_svar", difficulty_tier: "kerne", transfer_distance: "ingen", item_valid: true });
const BANK = [["t1", "A"], ["t2", "B"], ["t3", "A"], ["t4", "B"]];

/** Serverforløb via testserveren: [opgave, tidspunkt, korrekt?]. Returnerer det strenge udtræk og række-id'er. */
function forløb(svar) {
  const s = nyTestserver();
  s.opretMål(MÅL, 1, ["A", "B"]);
  const sha = {};
  for (const [q] of BANK) sha[q] = s.opgaveVersion(q, { tekst: q, facit: `svar-${q}`, learning_step: "independent_application" });
  s.udgivKobling(1, BANK.map(([q, sub]) => ({ question_id: q, question_content_sha256: sha[q], objective_id: MÅL, ...meta(sub) })));
  const ids = {};
  for (const [q, nu, ok = true] of svar) {
    const v = s.server("e1", q, "check", nu);
    s.præsenteret("e1", v.instance_id, 1, nu);
    ids[q] = s.svar("e1", v.instance_id, 1, `s-${q}`, ok ? `svar-${q}` : "forkert", nu).attempt_id;
  }
  return { u: s.udtræk(), ids };
}
const res = (ud, elev = "e1") => ud.resultater.find((r) => r.elev === elev && r.mål === MÅL);

// =================================================================================================== F01
const F01_FORLØB = [["t1", at(0, 1)], ["t2", at(0, 2), false], ["t3", at(2, 1)]];

test("K7-F01-1 streng tilstand: en uverificeret rettelse kan ikke ændre forkert til korrekt eller skabe mestring", () => {
  const { u, ids } = forløb(F01_FORLØB);
  const basis = læs(u, P, NU);
  const med = læs({ ...u, rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(1, 0), student_id: "e1", kilde: "lærer" }] }, P, NU);
  assert.notEqual(res(basis).resultat.state, "mestret", "forudsætning: uden rettelsen er målet ikke mestret");
  assert.deepEqual(med.resultater, basis.resultater, "hele resultatet er identisk med resultatet uden rettelsen");
  assert.deepEqual(res(med).sporbarhed.rettelser, []);
  assert.deepEqual(med.afviste_rettelser, [{ attempt_id: ids.t2, kode: "rettelse_uden_proveniens" }]);
  assert.equal(res(med).autoritativ, true);
});

test("K7-F01-2 streng tilstand: en uverificeret rettelse kan ikke skabe negativ evidens eller fjerne mestring", () => {
  const { u, ids } = forløb([["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(2, 1)]]);
  const basis = læs(u, P, NU);
  assert.equal(res(basis).resultat.state, "mestret", "forudsætning: tre korrekte, stærke svar over to dage");
  const med = læs({ ...u, rettelser: [{ attempt_id: ids.t3, outcome: "incorrect", at: at(3, 0) }] }, P, NU);
  assert.deepEqual(med.resultater, basis.resultater);
  assert.equal(med.afviste_rettelser[0].kode, "rettelse_uden_proveniens");
});

test("K7-F01-3 streng tilstand: ingen rettelse påvirker tid, sikkerhed eller repetition (alle udfald, alle former)", () => {
  const { u, ids } = forløb([["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(2, 1), false], ["t4", at(3, 1)]]);
  const basis = læs(u, P, NU);
  const rettelser = [];
  for (const id of Object.values(ids)) for (const outcome of ["correct", "incorrect", "partial", "ungraded"]) rettelser.push({ attempt_id: id, outcome, at: at(4, 0) });
  rettelser.push({ attempt_id: "findes-ikke", outcome: "correct", at: at(4, 0) }, { attempt_id: ids.t3, outcome: "correct", at: at(40, 0) }, null, 7);
  const med = læs({ ...u, rettelser }, P, NU);
  assert.deepEqual(med.resultater, basis.resultater);
  const r = res(med).resultat;
  assert.deepEqual([r.next_due, r.confidence, r.attributes], [res(basis).resultat.next_due, res(basis).resultat.confidence, res(basis).resultat.attributes]);
  assert.ok(med.afviste_rettelser.every((a) => a.kode === "rettelse_uden_proveniens"));
  assert.equal(med.afviste_rettelser.length, rettelser.length);
});

test("K7-F01-4 udviklingstilstand: syntetiske rettelser kan stadig demonstreres, men aldrig autoritativt", () => {
  const { u, ids } = forløb(F01_FORLØB);
  const dev = { ...u, tilstand: "udvikling" };
  const basis = læs(dev, P, NU), med = læs({ ...dev, rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(1, 0) }] }, P, NU);
  assert.deepEqual(res(med).sporbarhed.rettelser, [ids.t2]);
  assert.notDeepEqual(res(med).resultat, res(basis).resultat, "rettelsen virker i udviklingstilstand");
  assert.equal(res(med).autoritativ, false);
  assert.equal(med.autoritativ, false);
});

test("K7-F01-5 en rettelse kan ikke anvendes på en anden elev (udviklingstilstand med genbrugt række-id)", () => {
  const { u, ids } = forløb(F01_FORLØB);
  const kopi = { ...u.svarlog.find((r) => r.id === ids.t2), student_id: "e2", submission_id: "s-t2-e2" };
  const dev = { ...u, tilstand: "udvikling", svarlog: [...u.svarlog, kopi] };
  const basis = læs(dev, P, NU);
  const tvetydig = læs({ ...dev, rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(1, 0) }] }, P, NU);
  assert.deepEqual(tvetydig.afviste_rettelser, [{ attempt_id: ids.t2, kode: "rettelse_tvetydig_elev" }]);
  assert.deepEqual(tvetydig.resultater, basis.resultater);
  const e2 = læs({ ...dev, rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(1, 0), student_id: "e2" }] }, P, NU);
  assert.deepEqual(res(e2, "e1"), res(basis, "e1"), "e1 er upåvirket af e2's rettelse");
  assert.deepEqual(res(e2, "e2").sporbarhed.rettelser, [ids.t2]);
  const fremmed = læs({ ...dev, rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(1, 0), student_id: "e9" }] }, P, NU);
  assert.deepEqual(fremmed.afviste_rettelser, [{ attempt_id: ids.t2, kode: "rettelse_forkert_elev" }]);
  assert.deepEqual(fremmed.resultater, basis.resultater);
});

test("K7-F01-6 en rettelse efter opgørelsestidspunktet påvirker ikke en tidligere vurdering; modstridende rettelser er deterministiske", () => {
  const { u, ids } = forløb(F01_FORLØB);
  const dev = { ...u, tilstand: "udvikling" };
  const historisk = at(3, 0);
  const basis = læs(dev, P, historisk);
  const senere = læs({ ...dev, rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(5, 0) }] }, P, historisk);
  assert.deepEqual(senere.resultater, basis.resultater);
  assert.equal(senere.afviste_rettelser[0].kode, "fremtidig_rettelse");
  const a = { attempt_id: ids.t2, outcome: "correct", at: at(1, 0) }, b = { attempt_id: ids.t2, outcome: "partial", at: at(1, 0) };
  const ab = læs({ ...dev, rettelser: [a, b] }, P, NU), ba = læs({ ...dev, rettelser: [b, a] }, P, NU);
  assert.deepEqual(ab.resultater, ba.resultater, "rækkefølgen i inputtet afgør ikke udfaldet");
  assert.equal(ab.resultat_sha256, ba.resultat_sha256);
});

test("K7-F01-7 afvisningskoderne for rettelser og tid er dokumenterede", () => {
  for (const k of ["rettelse_uden_proveniens", "rettelse_forkert_elev", "rettelse_tvetydig_elev", "tid_svar_efter_registrering", "tid_registrering_mangler", "mål_ufuldstændigt"]) assert.ok(k in AFVISNINGSKODER, k);
});

// =================================================================================================== F04
test("K7-F04-1 svar 'besvaret' efter registreringen kan ikke fabrikere forsinkelse eller mestring", () => {
  const { u, ids } = forløb([["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(0, 3)]]);
  const basis = læs(u, P, NU);
  const manipuleret = { ...u, svarlog: u.svarlog.map((r) => (r.id === ids.t3 ? { ...r, answered_at: at(2, 3) } : r)) };
  const ud = læs(manipuleret, P, NU);
  const udenRækken = læs({ ...u, svarlog: u.svarlog.filter((r) => r.id !== ids.t3) }, P, NU);
  assert.notEqual(res(ud).resultat.state, "mestret");
  assert.deepEqual(ud.resultater, udenRækken.resultater, "den umulige række har ingen virkning");
  assert.deepEqual(ud.afvist_uden_mål, [{ kilde_id: ids.t3, elev: "e1", kode: "tid_svar_efter_registrering" }]);
  assert.notEqual(res(basis).resultat.state, "mestret", "forudsætning: samme dag er ikke mestring");
});

test("K7-F04-2 tidsmatrix: normale forløb bevares, umulige afvises", () => {
  const { u, ids } = forløb([["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(2, 1)]]);
  const ændr = (felt, v) => ({ ...u, svarlog: u.svarlog.map((r) => (r.id === ids.t3 ? { ...r, [felt]: v } : r)) });
  const kode = (ud) => ud.afvist_uden_mål.concat(ud.resultater.flatMap((r) => r.sporbarhed.afvist_af_læsemodellen)).find((a) => a.kilde_id === ids.t3)?.kode ?? "brugt";
  assert.equal(kode(læs(u, P, NU)), "brugt", "identiske tidsstempler (answered_at = created_at)");
  assert.equal(kode(læs(ændr("created_at", at(4, 0)), P, NU)), "brugt", "forsinket registrering er normal");
  assert.equal(kode(læs(ændr("created_at", at(25, 0)), P, NU)), "endnu_ikke_modtaget", "registreret efter opgørelsestidspunktet");
  assert.equal(kode(læs(ændr("answered_at", at(2, 2)), P, NU)), "tid_svar_efter_registrering", "svar efter registrering");
  assert.equal(kode(læs(ændr("answered_at", at(25, 0)), P, NU)), "tid_svar_efter_registrering", "fremtidigt svar");
  assert.equal(kode(læs(ændr("answered_at", "2026-06-03T09:00:00"), P, NU)), "tid_uden_zone", "tid uden zone");
  assert.equal(kode(læs(ændr("answered_at", "ikke en tid"), P, NU)), "tid_uden_zone", "ugyldig tid");
  assert.equal(kode(læs(ændr("created_at", null), P, NU)), "tid_registrering_mangler", "streng: created_at mangler");
  assert.equal(kode(læs({ ...ændr("created_at", null), tilstand: "udvikling" }, P, NU)), "brugt", "udvikling: som før (created_at = answered_at)");
  // Svar før præsentationen (K9): runden siger præsenteret senere end svaret.
  const inst = u.svarlog.find((r) => r.id === ids.t3).question_instance_id;
  const før = structuredClone(u); før.runder[`${inst}#1`].presented_at = at(2, 2);
  assert.equal(kode(læs(før, P, NU)), "præsentation_modstrid");
  // Historisk vurdering: en række registreret efter det historiske tidspunkt indgår ikke.
  assert.equal(kode(læs(u, P, at(2, 0))), "endnu_ikke_modtaget");
});

// =================================================================================================== F05
const DEMO = JSON.parse(readFileSync(new URL("../../tools/mastery-fold/l2-demo/kildekritik_ophav.json", import.meta.url), "utf8"));
const KM = "kildekritik_ophav";
const kopi = () => structuredClone(DEMO);

test("K7-F05-1 en tilbagetrukken koblingsversion uden gyldigt tidspunkt bruges aldrig (katalog, fastfrysning, pilotkrav)", () => {
  for (const at_ of [undefined, null, "", "2026-06-10", "i går"]) {
    const k = kopi();
    k.koblingsversioner[0].status = "tilbagetrukket";
    k.koblingsversioner[0].tilbagetrækning = at_ === undefined ? { årsag: "fejl" } : { årsag: "fejl", at: at_ };
    assert.equal(validérKatalog(k).ok, false);
    const { katalog, rapport } = tilLæsemodelKatalog(k, KM, 1);
    assert.deepEqual(katalog, { mål: [], koblingsversioner: [] }, String(at_));
    assert.equal(rapport[0].fejl, "ugyldigt_katalog");
    const f = fastfrysKobling(k, "id_a1", "demo-id_a1-v1", "2026-06-02T00:00:00Z");
    assert.deepEqual([f.objective_ids, f.objective_mapping_version, f.grund], [null, null, "ugyldigt_katalog"]);
    assert.equal(pilotkrav(k, KM, 1).krav.find((x) => x.krav === "katalog_gyldigt").ok, false);
    assert.throws(() => berørtEvidens(k, 1, [], {}), /ugyldigt_katalog/);
  }
});

test("K7-F05-2 manglende kritiske delkompetencer bliver aldrig et tomt krav", () => {
  const k = kopi();
  for (const d of k.mål[0].delkompetencer) delete d.kritisk;
  assert.ok(validérKatalog(k).fejl.some((f) => f.kode === "ingen_kritisk_delkompetence"));
  assert.deepEqual(tilLæsemodelKatalog(k, KM, 1).katalog.mål, [], "intet mål med critical_subgoals: []");
  // Læsemodellen i streng tilstand: et katalog givet direkte (uden L2) med tomt eller manglende krav.
  const { u } = forløb([["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(2, 1)]]);
  for (const cs of [[], undefined, null, "A", [""], [7]]) {
    const kat = structuredClone(u.katalog); kat.mål[0].critical_subgoals = cs;
    const ud = læs({ ...u, katalog: kat }, P, NU);
    assert.deepEqual(ud.resultater, [], JSON.stringify(cs));
    assert.ok(ud.afvist_uden_mål.length === 3 && ud.afvist_uden_mål.every((a) => a.kode === "mål_ufuldstændigt"), JSON.stringify(cs));
  }
});

test("K7-F05-3 positive tilfælde: gyldigt katalog bruges; ukendt mål giver ingen standardværdier; tilbagetrækning gælder fra sit tidspunkt", () => {
  const ok = tilLæsemodelKatalog(DEMO, KM, 1);
  assert.equal(ok.rapport[0].brugt, true);
  assert.deepEqual(ok.katalog.mål[0].critical_subgoals.length > 0, true);
  assert.deepEqual(tilLæsemodelKatalog(DEMO, "ukendt_maal", 1), { katalog: { mål: [], koblingsversioner: [] }, rapport: [{ fejl: "ukendt_målversion" }] });
  const k = kopi();
  k.koblingsversioner[0].status = "tilbagetrukket";
  k.koblingsversioner[0].tilbagetrækning = { årsag: "fejl", at: "2026-06-10T00:00:00Z" };
  assert.equal(validérKatalog(k).ok, true);
  assert.equal(tilLæsemodelKatalog(k, KM, 1, { grundlag_at: "2026-06-05T00:00:00Z" }).rapport[0].brugt, true, "før tilbagetrækningen: historisk gyldig");
  assert.equal(tilLæsemodelKatalog(k, KM, 1).rapport[0].brugt, false, "efter tilbagetrækningen uden rettelse: bruges ikke");
  assert.equal(fastfrysKobling(k, "id_a1", "demo-id_a1-v1", "2026-06-05T00:00:00Z").objective_mapping_version, 1);
  assert.equal(fastfrysKobling(k, "id_a1", "demo-id_a1-v1", "2026-06-11T00:00:00Z").grund, "ingen_aktiv_koblingsversion");
});

// =================================================================================================== F06
/** v1 har en forkert delkompetence på be_a1; versionerne i `kæde` retter den skridt for skridt. */
function medRettelser(trin, { relationer } = {}) {
  const k = kopi();
  const be = (c) => c.poster.find((p) => p.question_id === "be_a1");
  be(k.koblingsversioner[0]).subgoal_id = "valg";
  for (const [i, t] of trin.entries()) {
    const v = structuredClone(DEMO.koblingsversioner[0]);
    Object.assign(v, { mapping_version: i + 2, godkendt_at: t.godkendt_at, status: t.status ?? "godkendt" });
    if (t.status === "udkast") delete v.godkendt_at;
    be(v).subgoal_id = t.sub;
    if (t.tilbagetrukket) { v.status = "tilbagetrukket"; v.tilbagetrækning = { årsag: "fejl igen", at: t.tilbagetrukket }; }
    k.koblingsversioner.push(v);
  }
  k.koblingsversioner[0].status = "tilbagetrukket";
  k.koblingsversioner[0].tilbagetrækning = { årsag: "forkert delkompetence på be_a1", at: "2026-06-15T00:00:00Z" };
  const berørt = [{ question_id: "be_a1", question_content_sha256: "demo-be_a1-v1", objective_id: KM }];
  k.rettelsesrelationer = (relationer ?? trin.map((t, i) => [i + 1, i + 2, t.relation_at ?? t.godkendt_at]))
    .map(([fra, til, godkendt_at]) => ({ fra_mapping_version: fra, til_mapping_version: til, ændringstype: "A2", godkendt: true, godkendt_at, berørte_poster: berørt }));
  return k;
}
const koder = (k) => validérKatalog(k).fejl.map((f) => f.kode);

test("K7-F06-1 en rettelse kan ikke føre til en udkastversion", () => {
  const k = medRettelser([{ sub: "begrundelse", status: "udkast", relation_at: "2026-06-15T00:00:00Z" }]);
  assert.ok(koder(k).includes("a2_destination_ikke_godkendt"));
  const { katalog, rapport } = tilLæsemodelKatalog(k, KM, 1);
  assert.equal(rapport[0].fejl, "ugyldigt_katalog");
  assert.deepEqual(katalog.koblingsversioner, []);
});

test("K7-F06-2 ugyldige relationer: ukendt, tilbagetrukket, for sent godkendt destination, ikke-tilbagetrukket kilde, afvigende målversion, selvrelation", () => {
  const ukendt = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z" }]); ukendt.rettelsesrelationer[0].til_mapping_version = 9;
  assert.ok(koder(ukendt).includes("ukendt_koblingsversion"));
  const trukket = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z", tilbagetrukket: "2026-06-20T00:00:00Z" }]);
  assert.ok(koder(trukket).includes("a2_destination_tilbagetrukket"));
  const sent = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-16T00:00:00Z", relation_at: "2026-06-15T00:00:00Z" }]);
  assert.ok(koder(sent).includes("a2_destination_godkendt_efter_relation"));
  const ikkeTrukket = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z" }]); ikkeTrukket.koblingsversioner[0].status = "godkendt"; delete ikkeTrukket.koblingsversioner[0].tilbagetrækning;
  assert.ok(koder(ikkeTrukket).includes("a2_kilde_ikke_tilbagetrukket"));
  const målv = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z" }]); målv.koblingsversioner[1].mål_versioner = { [KM]: 2 };
  assert.ok(koder(målv).includes("a2_målversion_afviger"));
  const selv = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z" }]); selv.rettelsesrelationer[0].til_mapping_version = 1;
  assert.ok(koder(selv).includes("a2_selvrelation"));
  for (const k of [ukendt, trukket, sent, ikkeTrukket, målv, selv]) assert.equal(tilLæsemodelKatalog(k, KM, 1).rapport[0].fejl, "ugyldigt_katalog");
});

test("K7-F06-3 modstridende relationer og kredsløb afvises", () => {
  const to = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z" }, { sub: "identifikation", godkendt_at: "2026-06-15T00:00:00Z" }],
    { relationer: [[1, 2, "2026-06-15T00:00:00Z"], [1, 3, "2026-06-15T00:00:00Z"]] });
  assert.ok(koder(to).includes("a2_modstridende_relationer"));
  const ring = medRettelser([{ sub: "begrundelse", godkendt_at: "2026-06-15T00:00:00Z", tilbagetrukket: "2026-06-20T00:00:00Z" }],
    { relationer: [[1, 2, "2026-06-15T00:00:00Z"], [2, 1, "2026-06-20T00:00:00Z"]] });
  assert.ok(koder(ring).includes("a2_kredsløb"));
});

test("K7-F06-4 rettelseskæde v1→v2→v3 følges; historisk genskabelse før og efter hvert led", () => {
  const k = medRettelser([
    { sub: "identifikation", godkendt_at: "2026-06-15T00:00:00Z", tilbagetrukket: "2026-06-20T00:00:00Z" },
    { sub: "begrundelse", godkendt_at: "2026-06-20T00:00:00Z" },
  ]);
  assert.deepEqual(validérKatalog(k), { ok: true, fejl: [] });
  const r = (g) => tilLæsemodelKatalog(k, KM, 1, g ? { grundlag_at: g } : {}).rapport.find((x) => x.mapping_version === 1);
  assert.deepEqual([r("2026-06-10T00:00:00Z").brugt, r("2026-06-10T00:00:00Z").genfortolket_af], [true, null], "før rettelsen: v1 som den var");
  assert.equal(r("2026-06-16T00:00:00Z").genfortolket_af, 2, "efter første rettelse");
  assert.equal(r(null).genfortolket_af, 3, "efter anden rettelse");
  const be = (g) => tilLæsemodelKatalog(k, KM, 1, g ? { grundlag_at: g } : {}).katalog.koblingsversioner.find((c) => c.mapping_version === 1).poster.find((p) => p.question_id === "be_a1").subgoal_id;
  assert.deepEqual([be("2026-06-10T00:00:00Z"), be("2026-06-16T00:00:00Z"), be(null)], ["valg", "identifikation", "begrundelse"]);
  // En ikke-godkendt relation udpeger ingen evidens.
  const ikke = structuredClone(k); ikke.rettelsesrelationer[0].godkendt = false;
  assert.deepEqual(berørtEvidens(ikke, 1, [{ id: "a", objective_mapping_version: 1, question_instance_id: "i", question_content_sha256: "demo-be_a1-v1" }], { i: { question_id: "be_a1" } }), []);
});

// =================================================================================================== F08
const FOLD_KODE = new URL("../../tools/mastery-fold/fold-tidskontrakt.mjs", import.meta.url).href;
const CONTRACT = new URL("./support/contract.mjs", import.meta.url).href;
/** Kører motoren (gennem tidskontrakten) i en ny proces med en given maskintidszone. */
function iZone(tz, rå = false) {
  const kode = `const T = await import(${JSON.stringify(FOLD_KODE)}); const C = await import(${JSON.stringify(CONTRACT)});
const tider = ["2026-03-28T10:00:00+01:00", "2026-03-28T10:30:00+01:00", "2026-03-29T10:00:00+02:00", "2026-03-30T09:00:00Z"];
const forsøg = [C.attempt("s1", 0, 1), C.attempt("s2", 0, 2), C.attempt("s3", 0, 3), C.attempt("s4", 0, 4)].map((a, i) => ({ ...a, answered_at: ${rå ? "tider[i].replace(/(Z|[+-]\\d{2}:\\d{2})$/, '')" : "tider[i]"} }));
const f = ${rå ? "(await import(" + JSON.stringify(new URL("../../tools/mastery-fold/fold.mjs", import.meta.url).href) + ")).foldMastery" : "T.foldMasteryMedTidskontrakt"};
process.stdout.write(JSON.stringify(f(C.input(forsøg), C.PILOT, ${rå ? "'2026-04-05T12:00:00'" : "'2026-04-05T12:00:00+02:00'"})));`;
  const p = spawnSync(process.execPath, ["--input-type=module", "-e", kode], { env: { ...process.env, TZ: tz }, encoding: "utf8", timeout: 60000 });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
}

test("K7-F08-1 samme input giver identisk resultat i forskellige maskintidszoner (også hen over sommertidsskiftet)", () => {
  const ud = ["UTC", "America/New_York", "Europe/Copenhagen", "Asia/Kolkata"].map((tz) => iZone(tz));
  for (const x of ud) assert.equal(x, ud[0]);
  const r = JSON.parse(ud[0]);
  assert.equal(r.error, undefined);
  // Den låste motor med tidspunkter uden zone afhænger af maskinens zone; det er netop det, tidskontrakten forhindrer.
  assert.notEqual(iZone("UTC", true), iZone("America/New_York", true), "dokumenterer K6-fejlen i den låste motor");
});

test("K7-F08-2 tidskontrakten afviser manglende og ugyldige zoner i alle tidsfelter og bevarer gyldige formater", () => {
  const gyldig = input([attempt("s1", 0, 1), attempt("s2", 0, 2), attempt("s3", 2, 1)]);
  assert.deepEqual(foldMasteryMedTidskontrakt(gyldig, PILOT, at(5)), foldMastery(gyldig, PILOT, at(5)), "gyldigt input: uændret motorresultat");
  for (const s of ["2026-06-01T10:00:00Z", "2026-06-01T10:00Z", "2026-06-01T10:00:00.123+02:00", "2026-06-01T10:00:00-05:30", "2026-06-01T10:00:00+14:00"]) assert.equal(kontrollérTid(s), "ok", s);
  for (const [s, k] of [["2026-06-01T10:00:00", "tid_uden_zone"], ["2026-06-01", "tid_uden_zone"], ["2026-06-01T10:00:00+25:00", "ugyldig_tidszone"], ["2026-06-01T10:00:00+02:60", "ugyldig_tidszone"],
    ["2026-06-01T10:00:00 CET", "ugyldig_tidszone"], ["2026-02-30T10:00:00Z", "ugyldig_tid"], ["2026-06-01T24:00:00Z", "ugyldig_tid"], [42, "ugyldig_tid"]]) assert.equal(kontrollérTid(s), k, String(s));
  const zoneløs = (x) => x.replace(/Z$/, "");
  const felter = {
    attempts: (i) => ({ ...i, attempts: i.attempts.map((a, n) => (n === 1 ? { ...a, answered_at: zoneløs(a.answered_at) } : a)) }),
    exposures: (i) => ({ ...i, exposures: [{ at: "2026-06-01T09:00:00", source: "app" }] }),
    grading_corrections: (i) => ({ ...i, grading_corrections: [{ attempt_id: i.attempts[0].attempt_id, outcome: "incorrect", at: "2026-06-02T09:00:00" }] }),
    item_flag_changes: (i) => ({ ...i, item_flag_changes: [{ question_hash: "x", ambiguous: true, at: "2026-06-02T09:00:00" }] }),
    teacher_judgements: (i) => ({ ...i, teacher_judgements: [{ state: "øver", at: "2026-06-02T09:00:00" }] }),
  };
  for (const [navn, f] of Object.entries(felter)) {
    const r = foldMasteryMedTidskontrakt(f(gyldig), PILOT, at(5));
    assert.equal(r.error, "tid_uden_zone", navn);
    assert.ok(r.felter.some((x) => x.felt.startsWith(navn)), navn);
    assert.equal(r.tidskontrakt, TIDSKONTRAKT_VERSION);
  }
  assert.equal(foldMasteryMedTidskontrakt(gyldig, PILOT, "2026-06-05T00:00:00").error, "tid_uden_zone", "vurderingstidspunktet");
  assert.equal(foldMasteryMedTidskontrakt(gyldig, PILOT, "2026-06-05T00:00:00+99:00").error, "ugyldig_tidszone");
});

test("K7-F08-3 samme øjeblik med forskellig offset giver samme tilstand og samme repetitionstidspunkt", () => {
  const zulu = input([attempt("s1", 0, 1), attempt("s2", 0, 2), attempt("s3", 2, 1)]);
  const plus2 = { ...zulu, attempts: zulu.attempts.map((a) => ({ ...a, answered_at: new Date(Date.parse(a.answered_at) + 2 * 3600e3).toISOString().replace("Z", "+02:00").replace(".000", "") })) };
  const a = foldMasteryMedTidskontrakt(zulu, PILOT, at(5)), b = foldMasteryMedTidskontrakt(plus2, PILOT, at(5));
  assert.deepEqual([b.state, b.next_due, b.confidence, b.counted_evidence], [a.state, a.next_due, a.confidence, a.counted_evidence]);
});

test("K7-F08-4 tidskontrakten er isoleret: importerer kun de registrerede, versionerede motorer", () => {
  const src = readFileSync(new URL("../../tools/mastery-fold/fold-tidskontrakt.mjs", import.meta.url), "utf8");
  // K8c: tidskontrakten 0.2.0 registrerer den låste motor 0.3.0 og den versionerede motor 0.4.0 statisk; node:crypto og
  // node:fs bruges kun til motorernes kodehash. Ingen anden afhængighed.
  assert.deepEqual([...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]), ["node:crypto", "node:fs", "./fold.mjs", "./fold-0.4.0.mjs", "./fold-0.5.0.mjs"]); // F10: + motor 0.5.0
  assert.doesNotMatch(src.replace(/^\/\/.*$/gm, ""), /process\.env|fetch\(|writeFile|Date\.now|new Date\(\)/);
});
