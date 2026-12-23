// K8a: regressionstests for den samlede tillidsgrænse (F18, F13, F08-integrationen, den lokale del af F07 og de
// sekundære hændelser). KUN SYNTETISK. Forventningerne er begrundet uafhængigt af implementeringen:
// - En oplysning uden verificerbar proveniens må ikke have NOGEN virkning i streng tilstand: resultatet er identisk med
//   resultatet uden oplysningen (hele resultatet, ikke kun en sluttilstand). Hver sådan test har en kontrol, der viser,
//   at oplysningen ville have virket uden tillidsgrænsen (udviklingstilstand eller K7-koden).
// - En autoritativ tilbagetrækning (L2) skal give en faglig revurdering, men må ikke ændre en historisk genskabelse.
// - Arv mellem målversioner kræver L2's validerede indgang; et selvangivet felt etablerer den ikke.
// - Ukendt hjælp overføres som ukendt, aldrig som "ingen hjælp".
// Hvilke tests der fejler på K7 (2f1a33c0), står i K8a-rapporten.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { nyTestserver } from "../../tools/mastery-fold/evidenskaede-testserver.mjs";
import { læs, AFVISNINGSKODER, TILLIDSKORT, LAESEMODEL_VERSION, BLOKERENDE_MANGLER, KODE_AFHÆNGIGHEDER } from "../../tools/mastery-fold/laesemodel.mjs";
import { tilLæsemodelKatalog, fastfrysKobling, validérKatalog, erL2Katalog, l2Grundlag, L2_VERSION, STEPS } from "../../tools/mastery-fold/l2-katalog.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const MÅL = "maal_1";
const NU = at(20, 0);
const meta = (sub) => ({ subgoal_id: sub, evidence_kind: "genkaldelse", guess_ceiling_partial: 0.01, form: "kort_svar", difficulty_tier: "kerne", transfer_distance: "ingen", item_valid: true });
const BANK = [["t1", "A"], ["t2", "B"], ["t3", "A"], ["t4", "B"]];

/** Serverforløb via testserveren: [opgave, tidspunkt, korrekt?]. Returnerer det strenge udtræk, række-id'er og hashes. */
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
  return { u: s.udtræk(), ids, sha };
}
const res = (ud, elev = "e1", mål = MÅL) => ud.resultater.find((r) => r.elev === elev && r.mål === mål);
const alleAfviste = (ud) => [...ud.afvist_uden_mål, ...ud.resultater.flatMap((r) => r.sporbarhed.afvist_af_læsemodellen)];
const MED_FEJL = [["t1", at(0, 1)], ["t2", at(0, 2), false], ["t3", at(2, 1)]];
const KORREKT = [["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(2, 1)]];

// =================================================================================================== Tillidsgrænse
test("K8a-TG-1 tillidskortet klassificerer alle oplysningsklasser; kun uverificerede klasser afvises", () => {
  for (const k of ["besvarelser", "opgavepræsentationer", "opgaveversioner", "læringsmålskoblinger", "hjælp", "eksponeringer", "bedømmelser",
    "rettelser", "opgaveflag", "tidsstempler", "faglige_versionsrelationer"]) {
    const p = TILLIDSKORT[k];
    assert.ok(p, k);
    assert.ok(typeof p.status === "string" && typeof p.kontrakt === "string" && p.kontrakt.length > 0, k);
    assert.ok(["brug", "kun_aktivitet", "afvis", "styring"].includes(p.streng), k);
    assert.ok(Object.isFrozen(p) && Object.isFrozen(TILLIDSKORT), k);
  }
  const felter = Object.values(TILLIDSKORT).flatMap((p) => p.felter);
  assert.equal(new Set(felter).size, felter.length, "et inputfelt tilhører præcis én klasse");
  // K8a-afslutning: eksponeringer er uverificerede (C1) og afvises; de flytter motorens forsinkelsesur.
  assert.deepEqual(Object.entries(TILLIDSKORT).filter(([, p]) => p.streng === "afvis").map(([k]) => k).sort(), ["bedømmelser", "eksponeringer", "opgaveflag", "rettelser"]);
  assert.ok(Object.entries(TILLIDSKORT).filter(([, p]) => p.streng === "afvis").every(([, p]) => p.status === "uverificeret"));
  // Det ærlige udtræk bruger kun klassificerede felter.
  const { u } = forløb(KORREKT);
  for (const f of Object.keys(u)) assert.ok(felter.includes(f), f);
  assert.deepEqual(læs(u, P, NU).afviste_inputklasser, []);
});

test("K8a-TG-2 et inputfelt uden plads i tillidskortet bruges aldrig og rapporteres (fx lærerbedømmelser)", () => {
  const { u } = forløb(MED_FEJL);
  const basis = læs(u, P, NU);
  const med = læs({ ...u, teacher_judgements: [{ student_id: "e1", objective_id: MÅL, state: "mestret", at: at(3, 0) }], lærervurdering: "mestret" }, P, NU);
  assert.deepEqual(med.resultater, basis.resultater);
  assert.deepEqual(med.afviste_inputklasser, [{ felt: "lærervurdering", kode: "inputklasse_uden_kontrakt" }, { felt: "teacher_judgements", kode: "inputklasse_uden_kontrakt" }]);
});

test("K8a-TG-3 hver klasse med behandlingen \"afvis\" har ingen virkning i streng tilstand (men ville have virket i udvikling)", () => {
  const { u, ids, sha } = forløb(MED_FEJL);
  const nyttelast = {
    rettelser: [{ attempt_id: ids.t2, outcome: "correct", at: at(1, 0), student_id: "e1" }],
    opgaveflag: [{ question_hash: sha.t2, ambiguous: true, at: at(1, 0) }],
  };
  for (const [felt, v] of Object.entries(nyttelast)) {
    assert.equal(TILLIDSKORT[Object.keys(TILLIDSKORT).find((k) => TILLIDSKORT[k].felter.includes(felt))].streng, "afvis", felt);
    assert.deepEqual(læs({ ...u, [felt]: v }, P, NU).resultater, læs(u, P, NU).resultater, felt);
    const dev = (x) => res(læs({ ...x, tilstand: "udvikling" }, P, NU)).resultat;
    assert.notDeepEqual(dev({ ...u, [felt]: v }), dev(u), `${felt}: kontrol, oplysningen virker uden tillidsgrænsen`);
  }
});

test("K8a-TG-4 alle nye afvisningskoder er dokumenterede", () => {
  for (const k of ["tid_ugyldig", "opgaveflag_uden_proveniens", "kobling_målversion_ukendt", "kobling_arv_uverificeret", "inputklasse_uden_kontrakt"]) assert.ok(AFVISNINGSKODER[k], k);
  // K8c: læsemodellen 0.6.0 (kontrolleret motorvalg) og L2 0.5.0 (F03). Afvisningskoderne ovenfor er uændrede.
  assert.equal(LAESEMODEL_VERSION, "laesemodel-0.6.0");
  assert.equal(L2_VERSION, "l2-katalog-0.5.0");
});

// =================================================================================================== F18
test("K8a-F18-1 streng tilstand: et uverificeret opgaveflag kan ikke fjerne gyldig negativ evidens eller skabe mestring", () => {
  const { u, ids, sha } = forløb(MED_FEJL);
  const basis = læs(u, P, NU);
  assert.notEqual(res(basis).resultat.state, "mestret", "forudsætning: det forkerte svar tæller");
  const med = læs({ ...u, opgaveflag: [{ question_hash: sha.t2, ambiguous: true, at: at(1, 0) }] }, P, NU);
  assert.deepEqual(med.resultater, basis.resultater, "hele resultatet er identisk med resultatet uden flaget");
  assert.deepEqual(med.afviste_opgaveflag, [{ question_hash: sha.t2, kode: "opgaveflag_uden_proveniens" }]);
  assert.ok(!(res(med).resultat.excluded ?? []).some((e) => e.attempt_id === ids.t2), "det forkerte svar er ikke udelukket");
  assert.equal(res(med).autoritativ, true);
  // Også et flag, der påstår at fjerne tvetydighed, og et ugyldigt flag afvises uden virkning.
  const flere = læs({ ...u, opgaveflag: [{ question_hash: sha.t1, ambiguous: false, at: at(1, 0) }, { kaput: true }] }, P, NU);
  assert.deepEqual(flere.resultater, basis.resultater);
  assert.equal(flere.afviste_opgaveflag.length, 2);
});

test("K8a-F18-2 udviklingstilstand demonstrerer stadig flaget, men aldrig autoritativt", () => {
  const { u, ids, sha } = forløb(MED_FEJL);
  const r = res(læs({ ...u, tilstand: "udvikling", opgaveflag: [{ question_hash: sha.t2, ambiguous: true, at: at(1, 0) }] }, P, NU));
  assert.ok(r.resultat.excluded.some((e) => e.attempt_id === ids.t2 && e.code === "ugyldig_opgave"));
  assert.equal(r.autoritativ, false);
});

// L2-forløb for den autoritative tilbagetrækning (demonstrationskataloget).
const DEMO = JSON.parse(readFileSync(new URL("../../tools/mastery-fold/l2-demo/kildekritik_ophav.json", import.meta.url), "utf8"));
const KM = "kildekritik_ophav";
function l2Forløb(k, svar) {
  const svarlog = [], instanser = {}, runder = {};
  for (const [i, [q, dag, ok = true]] of svar.entries()) {
    const ov = k.opgaver.find((o) => o.question_id === q).versioner[0];
    const t = at(dag, 1 + i * 0.01);
    const snap = fastfrysKobling(k, q, ov.sha, t);
    const inst = `inst-${i}`;
    const mode = STEPS[ov.learning_step];
    instanser[inst] = { question_id: q, student_id: "e1" };
    runder[`${inst}#1`] = { student_id: "e1", presented_at: t, served_mode: mode, served_content_sha256: ov.sha, objective_ids: snap.objective_ids, objective_mapping_version: snap.objective_mapping_version, hjælp_registrering: "l3_log" };
    svarlog.push({ id: `a${i}`, source: "server", student_id: "e1", question_instance_id: inst, attempt_no: 1, submission_id: `s${i}`, grading: "auto", was_correct: ok,
      answered_at: t, created_at: t, mode, hints_used: 0, objective_ids: snap.objective_ids, objective_mapping_version: snap.objective_mapping_version, question_content_sha256: ov.sha });
  }
  return { tilstand: "serverautoritativ", svarlog, instanser, runder, hintlog: [], eksponeringer: [] };
}
const L2_SVAR = [["id_a1", 0], ["va_a1", 0], ["be_a1", 0], ["be_b1", 1, false], ["re_1", 2], ["re_2", 9], ["re_3", 10]];
const trækTilbage = (k, q, tilbagetrækning) => { const v = k.opgaver.find((o) => o.question_id === q).versioner[0]; v.status = "tilbagetrukket"; if (tilbagetrækning !== undefined) v.tilbagetrækning = tilbagetrækning; return k; };
const l2Vurder = (k, kilde, opt = {}, nu = at(30, 0)) => { const { katalog } = tilLæsemodelKatalog(k, KM, 1, opt); return res(læs({ ...kilde, katalog }, P, nu), "e1", KM); };

test("K8a-F18-3 autoritativ tilbagetrækning via L2 giver faglig revurdering; en historisk genskabelse før tilbagetrækningen er uændret", () => {
  const kilde = l2Forløb(DEMO, L2_SVAR); // serveret før tilbagetrækningen
  const før = l2Vurder(DEMO, kilde);
  assert.ok(før.sporbarhed.brugte_rækker.includes("a3"));
  assert.ok(!før.resultat.excluded.some((e) => e.attempt_id === "a3"), "forudsætning: det forkerte svar på be_b1 tæller");
  const k = trækTilbage(structuredClone(DEMO), "be_b1", { årsag: "SYNTETISK fejl i facit", at: at(15, 0) });
  assert.equal(validérKatalog(k).ok, true);
  const nu = l2Vurder(k, kilde);
  assert.ok(nu.resultat.excluded.some((e) => e.attempt_id === "a3" && e.code === "ugyldig_opgave"), "revurdering: tilbagetrukket indhold er ikke evidens");
  assert.notDeepEqual(nu.resultat, før.resultat);
  assert.equal(nu.autoritativ, true);
  assert.equal(nu.katalog_proveniens, L2_VERSION);
  // Historisk genskabelse på et grundlag før tilbagetrækningen (vurderingen dag 14): identisk med vurderingen før.
  // K8a-afslutning: vurderingstidspunktet er grundlagstidspunktet; tidligere brugte testen dag 30 med grundlag dag 14.
  const hist = l2Vurder(k, kilde, { grundlag_at: at(14, 0) }, at(14, 0));
  assert.deepEqual(hist.resultat, l2Vurder(DEMO, kilde, { grundlag_at: at(14, 0) }, at(14, 0)).resultat);
  assert.equal(hist.katalog_proveniens, L2_VERSION);
  assert.equal(hist.grundlag_sha256, l2Vurder(DEMO, kilde, { grundlag_at: at(14, 0) }, at(14, 0)).grundlag_sha256);
  // Grundlaget fra dag 14 kan ikke genbruges til en vurdering dag 30: tilbagetrækningen dag 15 ligger imellem.
  assert.equal(l2Vurder(k, kilde, { grundlag_at: at(14, 0) }).katalog_proveniens, "l2_grundlag_uforeneligt");
  // En ny servering af den tilbagetrukne version sker ikke.
  assert.equal(fastfrysKobling(k, "be_b1", "demo-be_b1-v1", at(16, 0)).grund, "opgaveversion_ikke_godkendt");
});

test("K8a-F18-4 en tilbagetrækning uden gyldigt tidspunkt gør kataloget ugyldigt; ukendt tidspunkt fremstilles aldrig som kendt historisk ugyldighed", () => {
  const kilde = l2Forløb(DEMO, L2_SVAR);
  // K8a-afslutning: som for koblingsversioner (F05) kræver tilbagetrækningen årsag og gyldigt tidspunkt. Også en ugyldig
  // kalenderdato (tidskontraktens kontrol, F08) er et manglende tidspunkt.
  for (const t of [undefined, { årsag: "fejl" }, { årsag: "fejl", at: "i går" }, { årsag: "fejl", at: "2026-06-10" }, { årsag: "fejl", at: "2026-02-30T00:00:00Z" }, { at: at(15, 0) }]) {
    const k = trækTilbage(structuredClone(DEMO), "be_b1", t);
    assert.ok(validérKatalog(k).fejl.some((f) => f.kode === "tilbagetrækning_uden_årsag" && f.sti.startsWith("opgave:be_b1@")), JSON.stringify(t));
    for (const [opt, nu] of [[{ grundlag_at: at(0.5, 0) }, at(0.5, 0)], [{ grundlag_at: at(14, 0) }, at(14, 0)], [{}, at(30, 0)]]) {
      const { katalog, rapport } = tilLæsemodelKatalog(k, KM, 1, opt);
      assert.equal(rapport[0].fejl, "ugyldigt_katalog");
      const ud = læs({ ...kilde, katalog }, P, nu);
      // Ingen vurdering påstår, at a3 var ugyldig; rækkerne afvises synligt (aktuel afvisning af usikkert grundlag).
      assert.deepEqual(ud.resultater, [], JSON.stringify([t, nu]));
      assert.ok(ud.afvist_uden_mål.some((a) => a.kode === "mål_uden_katalog"), "afvisningerne forsvinder ikke");
      assert.ok(ud.afvist_uden_mål.every((a) => ["mål_uden_katalog", "endnu_ikke_modtaget"].includes(a.kode)));
    }
  }
  // Med gyldigt tidspunkt er tilbagetrækningen tidsbestemt (K8a-F18-3).
  assert.equal(validérKatalog(trækTilbage(structuredClone(DEMO), "be_b1", { årsag: "fejl", at: at(15, 0) })).ok, true);
});

// =================================================================================================== F13
test("K8a-F13-1 et katalog givet direkte kan ikke lade en kobling fra en tidligere målversion tælle uden L2's arvekontrol", () => {
  const { u } = forløb(KORREKT);
  assert.equal(res(læs(u, P, NU)).resultat.state, "mestret", "forudsætning: under målversion 1 er målet mestret");
  const v2 = structuredClone(u.katalog); v2.mål[0].objective_version = 2; // koblingen er lavet under version 1
  const ud = læs({ ...u, katalog: v2 }, P, NU);
  assert.equal(ud.katalog_proveniens, "uverificeret");
  assert.ok(alleAfviste(ud).filter((a) => u.svarlog.some((r) => r.id === a.kilde_id)).every((a) => a.kode === "kobling_arv_uverificeret"));
  assert.equal(alleAfviste(ud).length, 3);
  assert.deepEqual(res(ud).sporbarhed.brugte_rækker, []);
  assert.notEqual(res(ud).resultat.state, "mestret");
});

test("K8a-F13-2 et selvangivet stempel eller en kopi af et L2-katalog etablerer ikke arven", () => {
  const { u } = forløb(KORREKT);
  const stemplet = structuredClone(u.katalog);
  stemplet.mål[0].objective_version = 2;
  Object.assign(stemplet.koblingsversioner[0], { mål_versioner: { [MÅL]: 1 }, arv: { [MÅL]: "fuld" }, l2: L2_VERSION });
  Object.assign(stemplet, { katalog_proveniens: L2_VERSION, l2_valideret: true });
  assert.equal(erL2Katalog(stemplet), false);
  assert.ok(alleAfviste(læs({ ...u, katalog: stemplet }, P, NU)).every((a) => a.kode === "kobling_arv_uverificeret"));
  // Et ægte L2-katalog (B-præcisering, fuld arv) virker, men ikke en kopi eller en ændret udgave af det.
  const k = structuredClone(DEMO);
  const v1 = k.mål[0];
  // K8c (F03, L2 0.5.0): en B giver kun fuld arv med en eksplicit, dateret godkendelse af faglig kompatibilitet. Fixturen
  // bærer derfor en (syntetisk) godkendelse; påstandene nedenfor er uændrede.
  k.mål.push({ ...structuredClone(v1), version: 2, ændring: { fra_version: 1, type: "B", begrundelse: "SYNTETISK præcisering", godkendt: true, kompatibilitet: { delkompetencer: Object.fromEntries(v1.delkompetencer.map((d) => [d.id, "uændret"])), godkendt: true, godkendt_at: "2026-05-31T00:00:00Z" } } });
  assert.equal(validérKatalog(k).ok, true);
  const kilde = l2Forløb(DEMO, L2_SVAR.filter(([q]) => q !== "be_b1"));
  const { katalog } = tilLæsemodelKatalog(k, KM, 2);
  assert.equal(erL2Katalog(katalog), true);
  const ægte = res(læs({ ...kilde, katalog }, P, at(30, 0)), "e1", KM);
  assert.equal(ægte.katalog_proveniens, L2_VERSION);
  assert.equal(ægte.mål_version, 2);
  assert.equal(ægte.resultat.state, "mestret");
  const kopi = structuredClone(katalog);
  assert.equal(erL2Katalog(kopi), false);
  assert.ok(res(læs({ ...kilde, katalog: kopi }, P, at(30, 0)), "e1", KM).sporbarhed.afvist_af_læsemodellen.every((a) => a.kode === "kobling_arv_uverificeret"));
  katalog.koblingsversioner[0].poster[0].subgoal_id = "valg"; // ændret efter indgangen
  assert.equal(erL2Katalog(katalog), false);
  assert.deepEqual(res(læs({ ...kilde, katalog }, P, at(30, 0)), "e1", KM).sporbarhed.brugte_rækker, []);
});

test("K8a-F13-3 streng tilstand kræver koblingens målversion; samme målversion kræver ingen arv; udvikling er uændret", () => {
  const { u } = forløb(KORREKT);
  const uden = structuredClone(u.katalog); delete uden.koblingsversioner[0].mål_versioner;
  const ud = læs({ ...u, katalog: uden }, P, NU);
  assert.equal(alleAfviste(ud).length, 3);
  assert.ok(alleAfviste(ud).every((a) => a.kode === "kobling_målversion_ukendt"));
  assert.equal(res(læs({ ...u, katalog: uden, tilstand: "udvikling" }, P, NU)).resultat.state, "mestret");
  // Samme målversion: et direkte katalog bruges (det er ikke arv) og markeres med sin proveniens.
  const ok = læs(u, P, NU);
  assert.equal(res(ok).resultat.state, "mestret");
  assert.equal(res(ok).katalog_proveniens, "uverificeret");
});

// =================================================================================================== F08
const MAPPE = new URL("../../tools/mastery-fold/", import.meta.url);
const importer = (fil) => [...readFileSync(new URL(fil, MAPPE), "utf8").matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);

test("K8a-F08-1 importgrafen: pilotkernen når kun motoren gennem tidskontrakten; direkte brug af fold.mjs er kendt og afgrænset", () => {
  // Transitiv lukning fra læsemodellen.
  const set = new Set(), kø = ["laesemodel.mjs"];
  const kanter = [];
  while (kø.length) {
    const f = kø.shift();
    if (set.has(f)) continue;
    set.add(f);
    for (const i of importer(f).filter((x) => x.startsWith("./"))) { kanter.push(`${f}->${i.slice(2)}`); kø.push(i.slice(2)); }
  }
  // K8c: tidskontrakten (0.2.0) registrerer også den versionerede motor 0.4.0; begge nås kun gennem tidskontrakten.
  // F10: tidskontrakten 0.3.0 registrerer også motoren 0.5.0; alle motorer nås kun gennem tidskontrakten.
  assert.deepEqual([...set].sort(), ["fold-0.4.0.mjs", "fold-0.5.0.mjs", "fold-tidskontrakt.mjs", "fold.mjs", "l2-katalog.mjs", "laesemodel.mjs"]);
  assert.deepEqual(kanter.filter((k) => k.endsWith("->fold.mjs")), ["fold-tidskontrakt.mjs->fold.mjs"]);
  assert.deepEqual(kanter.filter((k) => k.endsWith("->fold-0.4.0.mjs")), ["fold-tidskontrakt.mjs->fold-0.4.0.mjs"]);
  assert.deepEqual(readdirSync(MAPPE).filter((f) => f.endsWith(".mjs") && importer(f).includes("./fold-0.4.0.mjs")), ["fold-tidskontrakt.mjs"]);
  assert.deepEqual(kanter.filter((k) => k.endsWith("->fold-0.5.0.mjs")), ["fold-tidskontrakt.mjs->fold-0.5.0.mjs"]);
  assert.deepEqual(readdirSync(MAPPE).filter((f) => f.endsWith(".mjs") && importer(f).includes("./fold-0.5.0.mjs")), ["fold-tidskontrakt.mjs"]);
  assert.deepEqual(importer("evidenskaede-testserver.mjs").filter((x) => x.startsWith("./")), []);
  // Alle værktøjer, der importerer den låste motor direkte: historiske simulations- og målingsværktøjer (ikke pilotveje).
  const direkte = readdirSync(MAPPE).filter((f) => f.endsWith(".mjs") && importer(f).includes("./fold.mjs")).sort();
  assert.deepEqual(direkte, ["bench.mjs", "eval-runner.mjs", "fold-tidskontrakt.mjs", "sim-model-061.mjs", "sim-model.mjs", "simulate.mjs"],
    "en ny direkte import af fold.mjs skal klassificeres bevidst");
});

test("K8a-F08-2 læsemodellen bruger tidskontraktens kontrol: ugyldig zone eller kalenderdato afvises, zoneløs som før", () => {
  const { u, ids } = forløb(KORREKT);
  const ændr = (felt, v) => ({ ...u, svarlog: u.svarlog.map((r) => (r.id === ids.t3 ? { ...r, [felt]: v, ...(felt === "answered_at" ? { created_at: v } : {}) } : r)) });
  const kode = (ud) => alleAfviste(ud).find((a) => a.kilde_id === ids.t3)?.kode ?? "brugt";
  assert.equal(kode(læs(ændr("answered_at", "2026-02-30T10:00:00Z"), P, NU)), "tid_ugyldig", "30. februar");
  assert.equal(kode(læs(ændr("answered_at", "2026-06-03T10:00:00+15:00"), P, NU)), "tid_ugyldig", "offset uden for ±14:00");
  assert.equal(kode(læs(ændr("answered_at", "2026-06-03T24:00:00Z"), P, NU)), "tid_ugyldig", "24:00");
  assert.equal(kode(læs(ændr("answered_at", "2026-06-03T10:00:00"), P, NU)), "tid_uden_zone");
  const sammeØjeblik = new Date(Date.parse(at(2, 1)) + 72e5).toISOString().replace(/\.\d{3}Z$/, "+02:00"); // = præsentationen
  assert.equal(kode(læs(ændr("answered_at", sammeØjeblik), P, NU)), "brugt", "gyldig offset bevares");
  assert.equal(læs(u, P, "2026-06-21T00:00:00+15:00").fejl, "ugyldig_now");
  assert.equal(læs(u, P, "2026-06-31T00:00:00Z").fejl, "ugyldig_now");
  const ud = læs(u, P, NU);
  // K8c: tidskontrakten 0.2.0 (kontrolleret motorvalg); tidskontrollen ovenfor er uændret.
  // F10: tidskontrakten 0.3.0 (register med motoren 0.5.0); tidskontrollen er uændret.
  assert.equal(ud.tidskontrakt, "fold-tidskontrakt-0.3.0");
  assert.equal(res(ud).tidskontrakt, "fold-tidskontrakt-0.3.0");
});

test("K8a-F08-3 læsemodellens resultat er uafhængigt af maskinens tidszone", () => {
  const kode = `const L = await import(${JSON.stringify(new URL("../../tools/mastery-fold/laesemodel.mjs", import.meta.url).href)});
const T = await import(${JSON.stringify(new URL("../../tools/mastery-fold/evidenskaede-testserver.mjs", import.meta.url).href)});
const C = await import(${JSON.stringify(new URL("../../tools/mastery-fold/configs-fase06.mjs", import.meta.url).href)});
const s = T.nyTestserver(); s.opretMål("m", 1, ["A"]);
const h = s.opgaveVersion("q", { tekst: "q", facit: "x", learning_step: "independent_application" });
const h2 = s.opgaveVersion("r", { tekst: "r", facit: "y", learning_step: "independent_application" });
s.udgivKobling(1, [{ question_id: "q", question_content_sha256: h, objective_id: "m", subgoal_id: "A", evidence_kind: "genkaldelse", guess_ceiling_partial: 0.01, form: "kort_svar", difficulty_tier: "kerne", transfer_distance: "ingen", item_valid: true },
  { question_id: "r", question_content_sha256: h2, objective_id: "m", subgoal_id: "A", evidence_kind: "genkaldelse", guess_ceiling_partial: 0.01, form: "kort_svar", difficulty_tier: "kerne", transfer_distance: "ingen", item_valid: true }]);
for (const [q, t, svar] of [["q", "2026-03-28T23:30:00+01:00", "x"], ["r", "2026-03-29T03:30:00+02:00", "y"]]) { const v = s.server("e", q, "check", t); s.præsenteret("e", v.instance_id, 1, t); s.svar("e", v.instance_id, 1, "s" + q, svar, t); }
const ud = L.læs(s.udtræk(), C.CONFIGS.A_pilot, "2026-04-02T12:00:00+02:00");
process.stdout.write(JSON.stringify(ud.resultater.map((r) => [r.resultat, r.input_sha256, r.udfald_sha256])));`;
  const kør = (tz) => { const p = spawnSync(process.execPath, ["--input-type=module", "-e", kode], { env: { ...process.env, TZ: tz }, encoding: "utf8", timeout: 60000 }); assert.equal(p.status, 0, p.stderr); return p.stdout; };
  const a = kør("UTC"), b = kør("America/New_York"), c = kør("Europe/Copenhagen");
  assert.ok(JSON.parse(a).length === 1);
  assert.equal(b, a);
  assert.equal(c, a);
});

// =================================================================================================== F07
const udenRegistrering = (u) => ({ ...u, runder: Object.fromEntries(Object.entries(u.runder).map(([k, r]) => { const { hjælp_registrering, ...x } = r; return [k, x]; })) });

test("K8a-F07-1 streng tilstand: en manglende eller tom hint-log uden registreret dækning giver ikke autoritet til hints_used = 0", () => {
  const { u } = forløb(KORREKT);
  assert.equal(res(læs(u, P, NU)).resultat.state, "mestret", "forudsætning: med registreret dækning er målet mestret");
  for (const [navn, kilde] of [["manglende log", (() => { const { hintlog, ...x } = udenRegistrering(u); return x; })()], ["tom log", { ...udenRegistrering(u), hintlog: [] }],
    ["registreret dækning, men ingen log", (() => { const { hintlog, ...x } = u; return x; })()]]) {
    const r = res(læs(kilde, P, NU));
    assert.notEqual(r.resultat.state, "mestret", navn);
    assert.ok(r.mangler.includes("hjælp_dækning_ukendt"), navn);
    assert.ok(r.resultat.excluded.every((e) => e.code === "hints_ukendt") && r.resultat.excluded.length === 3, `${navn}: hjælp overført som ukendt`);
  }
});

test("K8a-F07-2 et selvangivet fravær af hjælpefunktion giver ikke autoritet", () => {
  const { u } = forløb(KORREKT);
  const påstand = { ...u, runder: Object.fromEntries(Object.entries(u.runder).map(([k, r]) => [k, { ...r, hjælp_registrering: "ingen_hjælpefunktion", hints_tilladt: false }])) };
  for (const kilde of [påstand, { ...påstand, hints_tilladt: false }]) {
    const r = res(læs(kilde, P, NU));
    assert.notEqual(r.resultat.state, "mestret");
    assert.ok(r.mangler.includes("hjælp_dækning_ukendt"));
  }
});

test("K8a-F07-3 positive tilfælde: registreret L3-dækning bruges; modstrid med loggen afvises stadig; udvikling er uændret", () => {
  const { u, ids } = forløb(KORREKT);
  const r = res(læs(u, P, NU));
  assert.equal(r.resultat.state, "mestret");
  assert.ok(!r.mangler.includes("hjælp_dækning_ukendt"));
  const inst = u.svarlog.find((x) => x.id === ids.t3).question_instance_id;
  const medHint = { ...u, hintlog: [{ student_id: "e1", question_instance_id: inst, round: 1, hint_level: 1 }] };
  assert.ok(alleAfviste(læs(medHint, P, NU)).some((a) => a.kilde_id === ids.t3 && a.kode === "hjælp_modstrid"));
  const { hintlog, ...udenLog } = udenRegistrering(u);
  assert.equal(res(læs({ ...udenLog, tilstand: "udvikling" }, P, NU)).resultat.state, "mestret", "udvikling: som før");
});

// =================================================================================================== Sekundære hændelser
test("K8a-S-1 streng tilstand: en selvangivet eksponering har ingen faglig virkning, og manglende registrering er aldrig kendt dækning", () => {
  // K8a-afslutning: i motoren flytter en eksponering forsinkelsesuret (R3). Kontrol: i udvikling forhindrer en
  // eksponering lige før det forsinkede tjek mestring. I streng tilstand er `source: "server"` selvangivet (C1).
  const { u } = forløb(KORREKT);
  const e = (t, src = "server") => [{ student_id: "e1", objective_id: MÅL, at: t, source: src }];
  const dev = (x) => res(læs({ ...x, tilstand: "udvikling" }, P, NU)).resultat;
  assert.equal(dev(u).state, "mestret");
  assert.notEqual(dev({ ...u, eksponeringer: e(at(1.9, 0)) }).state, "mestret", "kontrol: eksponeringen virker uden tillidsgrænsen");
  const basis = res(læs(u, P, NU));
  for (const x of [e(at(1.9, 0)), e(at(15, 0)), e(at(1.9, 0), "klient"), e(at(25, 0))]) {
    const ud = læs({ ...u, eksponeringer: x }, P, NU);
    const r = res(ud);
    assert.deepEqual(r.resultat, basis.resultat, JSON.stringify(x)); // tilstand, sikkerhed, evidens, næste tjek, anbefaling, historik
    assert.equal(r.sporbarhed.eksponeringer, 0);
    assert.deepEqual(r.mangler, basis.mangler);
    assert.deepEqual(ud.afviste_eksponeringer, [{ elev: "e1", mål: MÅL, kode: "eksponering_uden_proveniens" }]);
  }
  // Manglende, tom, påstået kendt eller ukendt registrering: historikken er ukendt i streng tilstand.
  const { eksponeringer, ...udenFelt } = u;
  for (const k of [udenFelt, { ...u, eksponeringer: [] }, { ...u, eksponering_kendt: true }, { ...u, eksponering_kendt: false }]) {
    const ud = læs(k, P, NU);
    assert.equal(ud.kontroller.eksponering_kendt, false);
    assert.ok(res(ud).mangler.includes("eksponeringshistorik_ukendt"));
    assert.ok(!(res(ud).mangler.some((m) => m in BLOKERENDE_MANGLER && m.startsWith("eksponering"))), "C4: ikke blokerende");
  }
  assert.equal(TILLIDSKORT.eksponeringer.streng, "afvis");
  assert.equal(TILLIDSKORT.eksponeringer.status, "uverificeret");
});

test("K8a-S-2 bedømmelser: en lærerbedømt række er ikke evidens, og en lærervurdering i inputtet bruges ikke", () => {
  const { u, ids } = forløb(KORREKT);
  const lærer = { ...u, svarlog: u.svarlog.map((r) => (r.id === ids.t3 ? { ...r, grading: "teacher" } : r)) };
  assert.ok(alleAfviste(læs(lærer, P, NU)).some((a) => a.kilde_id === ids.t3 && a.kode === "bedømmelse_ikke_endelig"));
  assert.equal(TILLIDSKORT.bedømmelser.streng, "afvis");
  const vurdering = læs({ ...u, teacher_judgements: [{ state: "øver", at: at(3, 0) }] }, P, NU);
  assert.deepEqual(vurdering.resultater, læs(u, P, NU).resultater);
});

// =================================================================================================== K8a-afslutning
// Ejerordre "Afslutning af K8a" (DEL 2-7). Kun målrettede kontroller, der ikke allerede er dækket ovenfor.
const blokerende = (r) => r.mangler.filter((m) => m in BLOKERENDE_MANGLER);
const TILSTANDE_KENDTE = ["ikke_påvist", "øver", "formodet_kendt", "klaret_i_dag", "mestret", "genopfrisk"];
const u0 = () => forløb(KORREKT).u;
const rundeNøgle = (u, id) => `${u.svarlog.find((x) => x.id === id).question_instance_id}#1`;

test("K8a-F13-4 streng tilstand: et direkte konstrueret katalog med samme målversion er uverificeret i sin helhed (én fælles regel)", () => {
  const { u } = forløb(MED_FEJL);
  const basis = res(læs(u, P, NU));
  assert.deepEqual(blokerende(basis), ["katalog_uverificeret"], "testserverens katalog kommer heller ikke fra L2");
  const t2 = (k, f) => k.koblingsversioner[0].poster.filter((p) => p.question_id === "t2").forEach(f);
  const manip = {
    gætteloft: (k) => k.koblingsversioner[0].poster.forEach((p) => { p.guess_ceiling_partial = 1; }),
    evidensklassifikation: (k) => t2(k, (p) => { p.form = "sandt_falsk"; }),
    kritiske_delkompetencer: (k) => { k.mål[0].critical_subgoals = ["A"]; },
    opgavegyldighed: (k) => t2(k, (p) => { p.item_valid = false; }),
    variantgruppe: (k) => k.koblingsversioner[0].poster.forEach((p) => { p.variant_group = "fælles"; }),
    godkendelsesstatus: (k) => { k.koblingsversioner[0].godkendt = false; },
    målversion: (k) => { k.mål[0].objective_version = 2; k.koblingsversioner[0].mål_versioner = { [MÅL]: 2 }; },
  };
  let virker = 0;
  for (const [n, f] of Object.entries(manip)) {
    const k = structuredClone(u.katalog); f(k);
    const r = res(læs({ ...u, katalog: k }, P, NU));
    assert.equal(r.katalog_proveniens, "uverificeret", n);
    assert.ok(blokerende(r).includes("katalog_uverificeret"), n);
    if (JSON.stringify(r.resultat) !== JSON.stringify(basis.resultat)) virker++;
  }
  assert.ok(virker >= 4, `kontrol: katalogets selvangivne felter påvirker vurderingen (${virker})`);
  // Den afledte koblingsvej: rækker uden objective_ids, dækket af en afledt kobling i et direkte katalog.
  const ua = structuredClone(u);
  for (const r of ua.svarlog) Object.assign(r, { objective_ids: null, objective_mapping_version: null });
  for (const r of Object.values(ua.runder)) Object.assign(r, { objective_ids: null, objective_mapping_version: null });
  ua.katalog.afledt_kobling = { mapping_version: 1, godkendt: true, poster: BANK.map(([q]) => ({ question_id: q, objective_ids: [MÅL] })) };
  const afledt = res(læs(ua, P, NU));
  assert.ok(afledt.mangler.includes("afledt_kobling_kun_påvisning") && blokerende(afledt).includes("katalog_uverificeret"));
  // Et ægte L2-katalog kan ikke bære en afledt kobling: tilføjes den, er forseglingen brudt.
  const { katalog } = tilLæsemodelKatalog(DEMO, KM, 1);
  katalog.afledt_kobling = { mapping_version: 1, godkendt: true, poster: [] };
  assert.equal(erL2Katalog(katalog), false);
});

test("K8a-F13-5 valideringen gælder de anvendte oplysninger: getter eller toJSON på et registreret L2-katalog ændrer intet", () => {
  const kilde = l2Forløb(DEMO, L2_SVAR);
  const nu = at(30, 0);
  const ægte = res(læs({ ...kilde, katalog: tilLæsemodelKatalog(DEMO, KM, 1).katalog }, P, nu), "e1", KM);
  assert.equal(ægte.katalog_proveniens, L2_VERSION);
  assert.deepEqual(blokerende(ægte), []);
  // toJSON: serialiseringen ligner originalen, men objektet siger, at det negative svar (be_b1) er ugyldigt.
  const a = tilLæsemodelKatalog(DEMO, KM, 1).katalog;
  const pa = a.koblingsversioner[0].poster.find((p) => p.question_id === "be_b1");
  Object.defineProperty(pa, "toJSON", { enumerable: false, value() { return { ...this, item_valid: true }; } });
  pa.item_valid = false;
  assert.equal(erL2Katalog(a), true, "forudsætning: serialiseringen er uændret");
  const ra = res(læs({ ...kilde, katalog: a }, P, nu), "e1", KM);
  assert.deepEqual(ra.resultat, ægte.resultat, "L2's frosne kopi bruges, ikke kalderens objekt");
  // Getter, der skifter værdi: forseglingen brydes, og kataloget er uverificeret (blokerende).
  const b = tilLæsemodelKatalog(DEMO, KM, 1).katalog;
  const pb = b.koblingsversioner[0].poster.find((p) => p.question_id === "be_b1");
  let n = 0;
  Object.defineProperty(pb, "item_valid", { enumerable: true, get: () => n++ % 2 === 0 });
  const rb = res(læs({ ...kilde, katalog: b }, P, nu), "e1", KM);
  assert.ok(rb.katalog_proveniens === L2_VERSION ? JSON.stringify(rb.resultat) === JSON.stringify(ægte.resultat) : blokerende(rb).includes("katalog_uverificeret"));
  // Kopien er dybt frossen og ikke kalderens objekt.
  const c = tilLæsemodelKatalog(DEMO, KM, 1).katalog;
  const g = l2Grundlag(c, nu);
  assert.ok(g.ok && g.katalog !== c && Object.isFrozen(g.katalog.koblingsversioner[0].poster[0]));
});

test("K8a-F13-6 et valideret katalog kan ikke genbruges på et uforeneligt grundlagstidspunkt; gyldige kataloger virker fortsat", () => {
  const k = trækTilbage(structuredClone(DEMO), "be_b1", { årsag: "SYNTETISK", at: at(15, 0) });
  const kilde14 = l2Forløb(DEMO, L2_SVAR); // alle svar senest dag 10
  // Aktuelt grundlag (tilbagetrækningen dag 15 kendt) brugt til en vurdering dag 14: uforeneligt.
  const r = l2Vurder(k, kilde14, {}, at(14, 0));
  assert.equal(r.katalog_proveniens, "l2_grundlag_uforeneligt");
  assert.ok(blokerende(r).includes("katalog_uverificeret"));
  assert.equal(r.katalog_grundlag, undefined, "et uverificeret katalog giver ingen katalog_grundlag");
  assert.deepEqual(l2Grundlag(tilLæsemodelKatalog(k, KM, 1).katalog, at(14, 0)), { ok: false, grund: "grundlag_uforeneligt" });
  // Positiv kontrol: grundlag = vurderingstidspunkt, og et aktuelt grundlag efter alle hændelser.
  for (const [opt, nu] of [[{ grundlag_at: at(14, 0) }, at(14, 0)], [{}, at(30, 0)], [{ grundlag_at: at(16, 0) }, at(30, 0)]]) {
    const ok = l2Vurder(k, kilde14, opt, nu);
    assert.equal(ok.katalog_proveniens, L2_VERSION, JSON.stringify(opt));
    assert.deepEqual(blokerende(ok), []);
  }
});

test("K8a-F07-4 ukendt, modstridende eller manglende hjælpedækning kan ikke stiltiende forbedre vurderingen ved at fjerne negativ evidens", () => {
  // Mestret, derefter et forkert, selvstændigt repetitionstjek (A: dokumenteret) → genopfrisk.
  const { u, ids } = forløb([["t1", at(0, 1)], ["t2", at(0, 2)], ["t3", at(2, 1)], ["t4", at(10, 1), false]]);
  const rd = rundeNøgle(u, ids.t4);
  const A = u;
  const B = { ...u, runder: { ...u.runder, [rd]: (({ hjælp_registrering, ...x }) => x)(u.runder[rd]) } };
  const C = { ...u, hintlog: [{ student_id: "e1", question_instance_id: rd.split("#")[0], round: 1, hint_level: 2 }] };
  const { hintlog, ...D } = u;
  const ra = res(læs(A, P, NU));
  assert.equal(ra.resultat.state, "genopfrisk", "forudsætning: den dokumenterede negative observation tæller");
  assert.ok(!ra.mangler.includes("negativ_evidens_hjælp_ukendt"));
  for (const [navn, kilde] of [["B ukendt dækning", B], ["C modstrid", C], ["D uden hint-log", D]]) {
    const r = res(læs(kilde, P, NU));
    assert.ok(blokerende(r).includes("negativ_evidens_hjælp_ukendt"), navn);
    // Hjælpen omklassificeres ikke: hverken til selvstændighed (talt) eller til afslørende hjælp (assisteret).
    assert.ok(!r.resultat.counted_evidence.includes(ids.t4), navn);
    assert.ok(!(r.resultat.excluded ?? []).some((e) => e.code === "assisteret"), navn);
    assert.ok(TILSTANDE_KENDTE.includes(r.resultat.state), `${navn}: ingen ny mestringstilstand`);
  }
  // B: motoren ser hjælpen som ukendt (hints_ukendt); C: rækken afvises (hjælp_modstrid). Begge indgår i grundlaget.
  assert.ok(res(læs(B, P, NU)).resultat.excluded.some((e) => e.attempt_id === ids.t4 && e.code === "hints_ukendt"));
  assert.ok(læs(C, P, NU).afvist_uden_mål.some((a) => a.kilde_id === ids.t4 && a.kode === "hjælp_modstrid"));
  // Et korrekt svar med ukendt hjælp fjerner kun positiv evidens (konservativt) og er ikke blokerende.
  const { u: u2, ids: i2 } = forløb(KORREKT);
  const rd2 = rundeNøgle(u2, i2.t3);
  const B2 = { ...u2, runder: { ...u2.runder, [rd2]: (({ hjælp_registrering, ...x }) => x)(u2.runder[rd2]) } };
  assert.ok(!res(læs(B2, P, NU)).mangler.includes("negativ_evidens_hjælp_ukendt"));
});

test("K8a-A-1 autoritativ betyder lokal streng behandling, ikke proveniens; blokerende mangler skal læses sammen med det", () => {
  const { u } = forløb(KORREKT);
  const streng = læs(u, P, NU);
  assert.equal(streng.autoritativ, true);
  assert.equal(res(streng).autoritativ, true);
  assert.deepEqual(blokerende(res(streng)), ["katalog_uverificeret"], "testserverens selvbyggede katalog er ikke et sikkert grundlag");
  assert.equal(læs({ ...u, tilstand: "udvikling" }, P, NU).autoritativ, false);
  assert.deepEqual(Object.keys(BLOKERENDE_MANGLER).sort(), ["katalog_uverificeret", "negativ_evidens_hjælp_ukendt"]);
  for (const v of Object.values(BLOKERENDE_MANGLER)) assert.ok(typeof v === "string" && v.length > 20);
  assert.ok(Object.isFrozen(BLOKERENDE_MANGLER));
  assert.ok(AFVISNINGSKODER.eksponering_uden_proveniens);
});

test("K8a-V-1 sporbarhed: kodehashes for tidskontrakt og L2 samt katalogets grundlag og versionsarv står i vurderingen", () => {
  const ud = læs(u0(), P, NU);
  assert.equal(ud.tidskontrakt_kode_sha256, KODE_AFHÆNGIGHEDER.tidskontrakt_kode_sha256);
  assert.equal(ud.l2_kode_sha256, KODE_AFHÆNGIGHEDER.l2_kode_sha256);
  assert.match(ud.tidskontrakt_kode_sha256, /^[0-9a-f]{64}$/);
  assert.equal(res(ud).katalog_grundlag, undefined, "kun et verificeret L2-katalog har et katalog_grundlag");
  // L2 med B-præcisering (v1 → v2, fuld arv): arven og målversionen ved koblingen kan spores.
  const k = structuredClone(DEMO);
  // K8c (F03): B med eksplicit, dateret (syntetisk) godkendelse af faglig kompatibilitet; ellers ingen arv.
  const v1 = k.mål[0];
  k.mål.push({ ...structuredClone(v1), version: 2, ændring: { fra_version: 1, type: "B", begrundelse: "SYNTETISK præcisering", godkendt: true, kompatibilitet: { delkompetencer: Object.fromEntries(v1.delkompetencer.map((d) => [d.id, "uændret"])), godkendt: true, godkendt_at: "2026-05-31T00:00:00Z" } } });
  const { katalog } = tilLæsemodelKatalog(k, KM, 2);
  const r = res(læs({ ...l2Forløb(DEMO, L2_SVAR), katalog }, P, at(30, 0)), "e1", KM);
  assert.equal(r.katalog_proveniens, L2_VERSION);
  assert.equal(r.mål_version, 2);
  assert.deepEqual(r.katalog_grundlag.arv, { 1: { mål_version: 1, arv: "fuld" } });
  assert.match(r.katalog_grundlag.katalog_sha256, /^[0-9a-f]{64}$/);
  // Ingen eksperimentelle motorparametre i pilotprofilen (standardværdierne giver pilotreglen).
  for (const f of ["P_RETENTION_STRICT", "P_DELAYED_QUALITY_WAIVER", "P_MASTERY_RECENT_WINDOW", "P_REPEAT_FAIL_DEDUP", "P_REPEAT_FAIL_COUNTS", "P_DELAYED_STRONG_WAIVER", "P_DELAYED_REQUIRE_STRONG"]) assert.ok(!P[f], f);
});
