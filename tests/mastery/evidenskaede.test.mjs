// FASE 0.8 DEL 2/3/4: integrationstests for den vertikale, syntetiske evidenskæde:
//   udvælger → versioneret opgave + mål (K8/G1) → serverens servering (L5) → præsentation (K9) → hjælp (L3) →
//   svar (H5/K1) → udtræk → læsemodel → mestringsmotor → reproducerbart, forklaret resultat.
// Testserveren er IKKE PRODUKTIONSAUTORITATIV. KUN SYNTETISK.
//   node --test tests/mastery/evidenskaede.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { nyTestserver, STEPS, FORMÅL_TIL_TRIN, ADAPTER } from "../../tools/mastery-fold/evidenskaede-testserver.mjs";
import { læs } from "../../tools/mastery-fold/laesemodel.mjs";
import { vælgAktivitet } from "../../tools/mastery-fold/evidens-udvaelger.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const MÅL = "maal_1";
const meta = (sub, stærk) => ({ subgoal_id: sub, evidence_kind: stærk ? "genkaldelse" : "genkendelse", guess_ceiling_partial: stærk ? 0.01 : 0.5, form: stærk ? "kort_svar" : "mc", difficulty_tier: "kerne", transfer_distance: "ingen", item_valid: true });
/** Opgavebank: 6 stærke tjekopgaver, 4 øveopgaver, 2 repetitionsopgaver, 1 uden trin. Delmål A/B skifter. */
const BANK = [
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ q: `t${n}`, step: "independent_application", sub: n % 2 ? "A" : "B", stærk: true })),
  ...[1, 2, 3, 4].map((n) => ({ q: `p${n}`, step: "guided_practice", sub: n % 2 ? "A" : "B", stærk: false })),
  ...[1, 2].map((n) => ({ q: `r${n}`, step: "revisit", sub: n % 2 ? "A" : "B", stærk: true })),
  { q: "u1", step: null, sub: "A", stærk: true },
];
function opsæt() {
  const s = nyTestserver();
  s.opretMål(MÅL, 1, ["A", "B"]);
  const sha = {};
  for (const b of BANK) sha[b.q] = s.opgaveVersion(b.q, { tekst: `Opgave ${b.q}`, facit: `svar-${b.q}`, learning_step: b.step });
  s.udgivKobling(1, BANK.map((b) => ({ question_id: b.q, question_content_sha256: sha[b.q], objective_id: MÅL, ...meta(b.sub, b.stærk) })));
  return { s, sha };
}
/** Ét serveret, præsenteret og besvaret forsøg. */
function besvar(s, elev, q, mode, nu, korrekt = true, ekstra = {}) {
  const sv = s.server(elev, q, mode, nu);
  assert.equal(sv.udfald, "served", JSON.stringify(sv));
  assert.equal(s.præsenteret(elev, sv.instance_id, 1, nu).udfald, "recorded");
  if (ekstra.hint) assert.equal(s.hint(elev, sv.instance_id, 1, 1, `req-${sv.instance_id}`, nu).udfald, "recorded");
  const r = s.svar(elev, sv.instance_id, 1, `sub-${sv.instance_id}`, korrekt ? `svar-${q}` : "forkert", nu, ekstra.klient);
  assert.equal(r.udfald, "recorded");
  return { ...sv, attempt_id: r.attempt_id };
}
const vurder = (s, nu, extra = {}) => læs({ ...s.udtræk(), ...extra }, P, nu);
const ét = (ud, elev = "e1") => ud.resultater.find((r) => r.elev === elev && r.mål === MÅL);

/** Hele kæden styret af udvælgeren (P1-prototypen) og serverens trin. Eleven kan stoffet. */
function kæde(s, elev, dage) {
  const brugt = new Set();
  const log = [];
  for (const d of dage) {
    let nu = at(d, 1);
    const session = [];
    for (let g = 0; g < 8; g++) {
      const ud = vurder(s, nu);
      const r = ét(ud, elev);
      const view = { r: r && !r.resultat.ingen_evidensposter ? r.resultat : null, session, maxSvar: 4, tilladt: { strong: true, mc: true, app: false }, bank: { strong: 10, mc: 10, app: 0 } };
      const act = vælgAktivitet(view);
      if (act.type === "stop") { log.push({ d, stop: act.grund }); break; }
      if (act.type === "introduktion") { s.introduktion(elev, MÅL, nu); session.push({ type: "introduktion" }); log.push({ d, act: "introduktion" }); continue; }
      const trin = FORMÅL_TIL_TRIN[act.type];
      const kandidat = BANK.find((b) => b.step === trin && !brugt.has(b.q) && (!act.sub || b.sub === act.sub)) ?? BANK.find((b) => b.step === trin && !brugt.has(b.q));
      assert.ok(kandidat, `ingen opgave til trin ${trin}`);
      brugt.add(kandidat.q);
      nu = at(d, 1 + (g + 1) * 0.05);
      const res = besvar(s, elev, kandidat.q, STEPS[trin].mode, nu);
      session.push({ type: act.type, kind: kandidat.stærk ? "strong" : "mc", ok: true });
      log.push({ d, act: act.type, trin, q: kandidat.q, attempt: res.attempt_id });
    }
  }
  return log;
}

test("E01 hele kæden: udvælger → servering → præsentation → svar → læsemodel → motor → reproducerbart og forklaret", () => {
  const { s } = opsæt();
  const log = kæde(s, "e1", [0, 2, 9]);
  assert.equal(log[0].act, "introduktion", "første aktivitet er en registreret introduktion (D-382)");
  const nu = at(10, 0);
  const a = vurder(s, nu);
  const r = ét(a);
  assert.equal(r.resultat.state, "mestret", JSON.stringify(log));
  // K8a-afslutning: i streng tilstand er introduktionen (D-382, source = server er selvangivet) en uverificeret
  // eksponering og når ikke motoren (C1 ikke besluttet). Den er registreret og afvises synligt; i udvikling bruges den.
  assert.equal(r.sporbarhed.eksponeringer, 0);
  assert.ok(a.afviste_eksponeringer.length >= 1 && a.afviste_eksponeringer.every((e) => e.kode === "eksponering_uden_proveniens"));
  assert.ok(ét(vurder(s, nu, { tilstand: "udvikling" })).sporbarhed.eksponeringer >= 1);
  assert.equal(r.sporbarhed.afvist_af_læsemodellen.length, 0);
  assert.ok(!r.mangler.includes("rundekontrol_ikke_udført"));
  assert.match(r.resultat.explanation, /\S/);
  assert.deepEqual(r.koblingsversioner, ["1"]);
  // Reproducerbart: samme udtræk igen giver samme hash.
  assert.equal(vurder(s, nu).resultat_sha256, a.resultat_sha256);
  // Øvelse indgår som aktivitet, ikke som evidens.
  const øvelser = log.filter((x) => x.trin === "guided_practice").map((x) => x.attempt);
  for (const id of øvelser) assert.ok(!r.resultat.counted_evidence.includes(id));
  assert.match(ADAPTER, /IKKE PRODUKTIONSAUTORITATIV/);
});

test("E02 manipuleret klientværdi: en øveopgave kan ikke opgraderes til et tjek med metadata", () => {
  const { s } = opsæt();
  const x = besvar(s, "e1", "p1", "practice", at(0, 1), true, { klient: { mode: "check", hints_used: 0, objective_ids: ["andet"] } });
  const row = s._forsøgRå().find((f) => f.id === x.attempt_id);
  assert.equal(row.mode, "practice");
  assert.deepEqual(row.objective_ids, [MÅL]);
  assert.deepEqual(row._klient_ignoreret, ["hints_used", "mode", "objective_ids"]);
  // Serveren afviser også at servere en øveopgave som tjek (L5-triggeren).
  assert.equal(s.server("e1", "p2", "check", at(0, 2)).udfald, "refused_23514");
  // Et udtræk, der er manipuleret efter registreringen, fanges af rundekontrollen.
  const u = s.udtræk();
  u.svarlog[0].mode = "check";
  assert.deepEqual(læs(u, P, at(1, 0)).afvist_uden_mål.map((a) => a.kode), ["runde_modstrid"]);
});

test("E03 ukendt og ugyldig aktivitetstype afvises ved serveringen", () => {
  const { s } = opsæt();
  assert.equal(s.server("e1", "t1", "diagnostic", at(0, 1)).grund, "ukendt_mode", "L5 kan ikke servere diagnostic (kontraktmangel)");
  assert.equal(s.server("e1", "t1", "eksamen", at(0, 1)).udfald, "invalid_request");
  assert.equal(s.server("e1", "t1", "review", at(0, 1)).udfald, "refused_23514", "mode skal svare til opgavens trin");
  assert.equal(s.server("e1", "u1", "check", at(0, 1)).udfald, "refused_23514", "opgave uden trin kan kun serveres som quiz_v1");
});

test("E04 manglende aktivitetstype: NULL served_mode → quiz_v1 → kun påvisning, aldrig mestring", () => {
  const { s } = opsæt();
  for (const [q, d] of [["t1", 0], ["t2", 0.1], ["t3", 3], ["t4", 9], ["t5", 12]]) besvar(s, "e1", q, null, at(d, 1));
  const r = ét(vurder(s, at(20, 0)));
  assert.ok(r.sporbarhed.brugte_rækker.length === 5);
  assert.ok(["øver", "formodet_kendt", "ikke_påvist"].includes(r.resultat.state), r.resultat.state);
  assert.ok(r.resultat.ikke_talt.every((x) => x.rolle === "afledt"));
});

test("E05 genafspilning og submission-konflikt: ét forsøg registreres; et andet svar med samme id afvises", () => {
  const { s } = opsæt();
  const sv = s.server("e1", "t1", "check", at(0, 1));
  assert.equal(s.svar("e1", sv.instance_id, 1, "sub-x", "svar-t1", at(0, 1)).udfald, "recorded");
  assert.equal(s.svar("e1", sv.instance_id, 1, "sub-x", "svar-t1", at(0, 1.5)).udfald, "replay");
  assert.equal(s.svar("e1", sv.instance_id, 1, "sub-x", "andet", at(0, 1.5)).udfald, "submission_conflict");
  assert.equal(s.udtræk().svarlog.length, 1);
});

test("E06 forsinkede svar: lukket eller gammel runde afvises; sen registrering tæller først fra sit tidspunkt", () => {
  const { s } = opsæt();
  const x = besvar(s, "e1", "t1", "check", at(0, 1));
  assert.equal(s.svar("e1", x.instance_id, 1, "sub-sen", "svar-t1", at(0, 2)).udfald, "round_closed");
  assert.equal(s.genåbn("e1", x.instance_id, at(1, 1)).udfald, "reopened");
  assert.equal(s.svar("e1", x.instance_id, 1, "sub-gammel", "svar-t1", at(1, 2)).udfald, "stale_round");
  // Genåbnet runde har ingen served_mode (L5) → quiz_v1.
  assert.equal(s.svar("e1", x.instance_id, 2, "sub-r2", "svar-t1", at(1, 2)).udfald, "recorded");
  assert.equal(s._forsøgRå().at(-1).mode, "quiz_v1");
  const u = s.udtræk();
  u.svarlog.at(-1).created_at = at(5, 0); // registreret sent
  const før = ét(læs(u, P, at(3, 0)));
  assert.ok(!før.sporbarhed.brugte_rækker.includes(u.svarlog.at(-1).id));
});

test("E07 ugyldig opgavepræsentation (K9): efter svaret, før serveringen, gammel runde; to gange er replay", () => {
  const { s } = opsæt();
  const sv = s.server("e1", "t1", "check", at(0, 1));
  assert.equal(s.præsenteret("e1", sv.instance_id, 1, at(0, 0)).udfald, "invalid_request");
  assert.equal(s.præsenteret("e1", sv.instance_id, 1, at(0, 1.1)).udfald, "recorded");
  assert.equal(s.præsenteret("e1", sv.instance_id, 1, at(0, 1.2)).udfald, "replay");
  assert.equal(s.præsenteret("andenelev", sv.instance_id, 1, at(0, 1.2)).udfald, "not_found");
  s.svar("e1", sv.instance_id, 1, "sub-1", "svar-t1", at(0, 1.3));
  assert.equal(s.præsenteret("e1", sv.instance_id, 1, at(0, 1.4)).udfald, "round_closed");
});

test("E08 hjælp registreres af serveren (L3); klientens hints_used ignoreres; et niveau tælles én gang", () => {
  const { s } = opsæt();
  const sv = s.server("e1", "t1", "check", at(0, 1));
  assert.equal(s.hint("e1", sv.instance_id, 1, 1, "h-a", at(0, 1)).udfald, "recorded");
  assert.equal(s.hint("e1", sv.instance_id, 1, 1, "h-b", at(0, 1)).udfald, "already_recorded");
  assert.equal(s.hint("e1", sv.instance_id, 1, 1, "h-a", at(0, 1)).udfald, "replay");
  s.svar("e1", sv.instance_id, 1, "sub-1", "svar-t1", at(0, 1.1), { hints_used: 0 });
  assert.equal(s._forsøgRå()[0].hints_used, 1);
  const r = ét(vurder(s, at(1, 0)));
  assert.deepEqual(r.resultat.excluded.map((e) => e.code), ["assisteret"]);
});

test("E09 G1: en senere ændring af koblingen ændrer ikke betydningen af tidligere svar", () => {
  const { s, sha } = opsæt();
  for (const [q, d] of [["t1", 0], ["t2", 0.1], ["t3", 2], ["t4", 9]]) besvar(s, "e1", q, "check", at(d, 1));
  const før = vurder(s, at(10, 0));
  s.opretMål("maal_2", 1, []);
  // Version 2 flytter t1 til et andet mål og ændrer t2's delmål.
  s.udgivKobling(2, BANK.map((b) => ({ question_id: b.q, question_content_sha256: sha[b.q], objective_id: b.q === "t1" ? "maal_2" : MÅL, ...meta(b.q === "t2" ? "A" : b.sub, b.stærk) })));
  const efter = vurder(s, at(10, 0));
  assert.deepEqual(ét(efter).resultat, ét(før).resultat);
  // Nye serveringer bruger version 2:
  const ny = besvar(s, "e1", "t1", "check", at(11, 1));
  const row = s._forsøgRå().find((f) => f.id === ny.attempt_id);
  assert.deepEqual([row.objective_ids, row.objective_mapping_version], [["maal_2"], 2]);
  assert.deepEqual(s.koblingsversioner().map((k) => k.mapping_version), [1, 2], "gamle versioner bevares (K8.1)");
});

test("E10 G1: flere læringsmål på samme opgave; ukendt kobling giver NULL og ingen evidens", () => {
  const { s, sha } = opsæt();
  // K7 (F05): i streng tilstand skal et mål have en ikke-tom liste af kritiske delkompetencer; et tomt krav antages
  // ikke. maal_2 fik tidligere [] og en post uden delkompetence; testens formål (G1: flere mål på samme opgave) er uændret.
  s.opretMål("maal_2", 4, ["Z"]);
  s.udgivKobling(2, [
    ...BANK.map((b) => ({ question_id: b.q, question_content_sha256: sha[b.q], objective_id: MÅL, ...meta(b.sub, b.stærk) })),
    { question_id: "t1", question_content_sha256: sha.t1, objective_id: "maal_2", ...meta("Z", true) },
  ]);
  besvar(s, "e1", "t1", "check", at(0, 1));
  const ud = vurder(s, at(1, 0));
  assert.deepEqual(ud.resultater.map((r) => r.mål), ["maal_1", "maal_2"]);
  assert.equal(ud.resultater[1].mål_version, 4);
  s.opgaveVersion("ny1", { tekst: "Ny", facit: "x", learning_step: "independent_application" });
  besvar(s, "e1", "ny1", "check", at(0, 2));
  assert.equal(s._forsøgRå().at(-1).objective_ids, null);
  assert.deepEqual(vurder(s, at(1, 0)).afvist_uden_mål.map((a) => a.kode), ["mål_ukendt"]);
});

test("E11 rettelse af fejlagtigt indhold: ny version; gamle svar beholder deres version og kan markeres tvetydige", () => {
  const { s, sha } = opsæt();
  const gammel = besvar(s, "e1", "t1", "check", at(0, 1));
  const nySha = s.opgaveVersion("t1", { tekst: "Opgave t1 (rettet)", facit: "svar-t1", learning_step: "independent_application" });
  assert.notEqual(nySha, sha.t1);
  assert.equal(s._forsøgRå()[0].question_content_sha256, sha.t1);
  const u = s.udtræk();
  // K8a (F18): et opgaveflag i inputtet er en uverificeret påstand. I streng tilstand (udtrækkets tilstand) afvises det
  // og ændrer intet; autoritativ tilbagetrækning sker kun via L2-kataloget (k8a-regression F18). Markeringen som
  // tvetydig demonstreres derfor i udviklingstilstand, hvor den virker som før.
  const flag = [{ question_hash: sha.t1, ambiguous: true, at: at(0, 5) }];
  const streng = læs({ ...u, opgaveflag: flag }, P, at(1, 0));
  assert.deepEqual(streng.resultater, læs(u, P, at(1, 0)).resultater);
  assert.deepEqual(streng.afviste_opgaveflag, [{ question_hash: sha.t1, kode: "opgaveflag_uden_proveniens" }]);
  const r = ét(læs({ ...u, tilstand: "udvikling", opgaveflag: flag }, P, at(1, 0)));
  assert.deepEqual(r.resultat.excluded.map((e) => `${e.attempt_id}:${e.code}`), [`${gammel.attempt_id}:ugyldig_opgave`]);
  // En ny servering bruger den rettede version, som endnu ikke har en koblingspost:
  besvar(s, "e1", "t1", "check", at(2, 1));
  const r2 = ét(vurder(s, at(3, 0)));
  assert.deepEqual(r2.sporbarhed.afvist_af_læsemodellen.map((a) => a.kode), []);
  assert.equal(s._forsøgRå().at(-1).objective_ids, null, "ny indholdsversion uden kobling → intet mål (aldrig gættet)");
});

test("E12 modstridende kobling afvises ved udgivelsen", () => {
  const { s, sha } = opsæt();
  assert.throws(() => s.udgivKobling(2, [
    { question_id: "t1", question_content_sha256: sha.t1, objective_id: MÅL, ...meta("A", true) },
    { question_id: "t1", question_content_sha256: sha.t1, objective_id: MÅL, ...meta("B", true) },
  ]), /modstridende/);
});

test("E13 introduktion (C4/E27): registreret introduktion bruges som eksponering; mangler den, udelukker det ikke mestring", () => {
  const med = opsæt().s, uden = opsæt().s;
  med.introduktion("e1", MÅL, at(0, 0.5));
  for (const s of [med, uden]) for (const [q, d] of [["t1", 0], ["t2", 0.1], ["t3", 2], ["t4", 9]]) besvar(s, "e1", q, "check", at(d, 1));
  // K8a-afslutning: i streng tilstand er eksponeringen uverificeret og afvises (C1 ikke besluttet); den registrerede
  // introduktion bruges som eksponering i udviklingstilstand. C4 gælder i begge: manglende introduktion udelukker ikke.
  const dev = { tilstand: "udvikling" };
  const a = ét(vurder(med, at(10, 0), dev)), b = ét(vurder(uden, at(10, 0), dev));
  assert.equal(a.sporbarhed.eksponeringer, 1);
  assert.equal(b.sporbarhed.eksponeringer, 0);
  assert.equal(a.resultat.state, "mestret");
  assert.equal(b.resultat.state, "mestret");
  const sa = vurder(med, at(10, 0)), sb = vurder(uden, at(10, 0));
  assert.equal(ét(sa).sporbarhed.eksponeringer, 0);
  assert.deepEqual(sa.afviste_eksponeringer, [{ elev: "e1", mål: MÅL, kode: "eksponering_uden_proveniens" }]);
  assert.deepEqual(ét(sa).resultat, ét(sb).resultat, "streng: introduktionen har ingen virkning");
  assert.equal(ét(sa).resultat.state, "mestret");
});

test("E14 afgrænsning: to elever på samme server påvirker ikke hinanden", () => {
  const { s } = opsæt();
  for (const [q, d] of [["t1", 0], ["t2", 0.1], ["t3", 2], ["t4", 9]]) besvar(s, "e1", q, "check", at(d, 1));
  for (const [q, d] of [["t1", 0], ["t2", 0.1]]) besvar(s, "e2", q, "check", at(d, 1), false);
  const ud = vurder(s, at(10, 0));
  assert.equal(ét(ud, "e1").resultat.state, "mestret");
  assert.notEqual(ét(ud, "e2").resultat.state, "mestret");
  assert.ok(ét(ud, "e2").sporbarhed.brugte_rækker.every((id) => !ét(ud, "e1").sporbarhed.brugte_rækker.includes(id)));
});
