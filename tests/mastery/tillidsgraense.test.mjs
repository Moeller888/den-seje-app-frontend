// FASE 0.9 DEL 9: evidenskædens tillidsgrænse. Regressionstests for læsemodel 0.3.0 i tilstanden "serverautoritativ".
// KUN SYNTETISK. Testserveren er IKKE PRODUKTIONSAUTORITATIV; den leverer et udtræk med serverens egne registreringer
// (runder, instanser, hint-log), som derefter manipuleres.
// Hver test kontrollerer, at netop den ugyldige række er UDELUKKET fra den talte evidens (læsemodellens brugte rækker
// og motorens counted_evidence) og afvist med den forventede kode, og har en positiv kontrol, så testen ikke er tom.
//   node --test tests/mastery/tillidsgraense.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { nyTestserver } from "../../tools/mastery-fold/evidenskaede-testserver.mjs";
import { læs } from "../../tools/mastery-fold/laesemodel.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const MÅL = "maal_1", MÅL2 = "maal_2";
const NU = at(20, 0);
const meta = (sub) => ({ subgoal_id: sub, evidence_kind: "genkaldelse", guess_ceiling_partial: 0.01, form: "kort_svar", difficulty_tier: "kerne", transfer_distance: "ingen", item_valid: true });

/** e1 får tre gyldige tjek (grundlag) + ét ekstra gyldigt tjek x; e2 får sit eget, præsenterede tjek. */
function opsæt() {
  const s = nyTestserver();
  s.opretMål(MÅL, 1, ["A", "B"]);
  s.opretMål(MÅL2, 1, ["A"]);
  const sha = {};
  const bank = [["t1", "independent_application", "A"], ["t2", "independent_application", "B"], ["t3", "independent_application", "A"], ["t4", "independent_application", "B"], ["p1", "guided_practice", "A"]];
  for (const [q, step] of bank) sha[q] = s.opgaveVersion(q, { tekst: `Opgave ${q}`, facit: `svar-${q}`, learning_step: step });
  s.udgivKobling(1, [...bank.map(([q, , sub]) => ({ question_id: q, question_content_sha256: sha[q], objective_id: MÅL, ...meta(sub) })),
    { question_id: "t4", question_content_sha256: sha.t4, objective_id: MÅL2, ...meta("A") }]);
  const svar = (elev, q, mode, nu) => {
    const sv = s.server(elev, q, mode, nu);
    assert.equal(s.præsenteret(elev, sv.instance_id, 1, nu).udfald, "recorded");
    const r = s.svar(elev, sv.instance_id, 1, `sub-${sv.instance_id}`, `svar-${q}`, nu);
    assert.equal(r.udfald, "recorded");
    return { inst: sv.instance_id, id: r.attempt_id };
  };
  svar("e1", "t1", "check", at(0, 1)); svar("e1", "t2", "check", at(0, 2)); svar("e1", "t3", "check", at(2, 1));
  const x = svar("e1", "t4", "check", at(9, 1));
  const p = svar("e1", "p1", "practice", at(9, 2));
  const andenElev = svar("e2", "t3", "check", at(3, 1));
  return { s, x, p, andenElev };
}
const ét = (ud, elev = "e1", mål = MÅL) => ud.resultater.find((r) => r.elev === elev && r.mål === mål);
const række = (u, id) => u.svarlog.find((r) => r.id === id);
/** Fælles påstand: rækken er udelukket, afvist med koden, og den talte evidens er ellers intakt. */
function udelukket(ud, id, kode, { elev = "e1", mål = MÅL } = {}) {
  const alleAfviste = [...ud.afvist_uden_mål, ...ud.resultater.flatMap((r) => r.sporbarhed.afvist_af_læsemodellen.map((a) => ({ ...a, elev: r.elev })))];
  assert.ok(alleAfviste.some((a) => a.kilde_id === id && a.kode === kode), `${id} skal være afvist med ${kode}: ${JSON.stringify(alleAfviste)}`);
  for (const r of ud.resultater) {
    assert.ok(!r.sporbarhed.brugte_rækker.includes(id), `${id} må ikke være brugt (${r.elev}/${r.mål})`);
    assert.ok(!(r.resultat.counted_evidence ?? []).includes(id), `${id} må ikke tælle (${r.elev}/${r.mål})`);
  }
  const r = ét(ud, elev, mål);
  if (r) assert.equal(r.autoritativ, true);
}

test("T00 positiv kontrol: det umanipulerede udtræk er autoritativt, og x tæller som evidens", () => {
  const { s, x } = opsæt();
  const ud = læs(s.udtræk(), P, NU);
  assert.equal(ud.autoritativ, true);
  // K8a-afslutning: i streng tilstand er eksponeringshistorikken ukendt (ingen kontrakt binder eksponeringer; C1).
  assert.deepEqual(ud.kontroller, { rundekontrol: true, eksponering_kendt: false, hjælp_krydstjekket: true });
  const r = ét(ud);
  assert.ok(r.resultat.counted_evidence.includes(x.id));
  assert.equal(r.resultat.state, "mestret");
  assert.deepEqual(ud.afvist_uden_mål, []);
});

test("T01 manipuleret aktivitetstype: øvelse omskrevet til tjek udelukkes (og ville ellers tælle)", () => {
  const { s, p } = opsæt();
  const u = s.udtræk();
  række(u, p.id).mode = "check";
  udelukket(læs(u, P, NU), p.id, "runde_modstrid");
  // Kontrol: uden tillidsgrænsen (udvikling, ingen runder) tæller den manipulerede række som et tjek.
  const { runder, tilstand, ...uden } = u;
  const dev = ét(læs(uden, P, NU));
  assert.equal(dev.autoritativ, false);
  assert.ok(dev.resultat.counted_evidence.includes(p.id), "kontrollen viser, at testen ikke er tom");
});

test("T02 manipuleret læringsmål: rækken flyttet til et andet mål udelukkes for begge mål", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  række(u, x.id).objective_ids = [MÅL2];
  const ud = læs(u, P, NU);
  udelukket(ud, x.id, "runde_modstrid");
  assert.equal(ét(ud, "e1", MÅL2), undefined, "intet resultat for det manipulerede mål");
});

test("T03 forkert elev: en række omskrevet til en anden elev udelukkes for begge elever", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  række(u, x.id).student_id = "e2";
  udelukket(læs(u, P, NU), x.id, "forkert_elev", { elev: "e2" });
});

test("T04 forkert serverrunde: en runde, serveren ikke har registreret, udelukkes", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  række(u, x.id).attempt_no = 2;
  udelukket(læs(u, P, NU), x.id, "runde_ukendt");
});

test("T05 ukendt opgaveversion udelukkes i serverautoritativ tilstand", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  række(u, x.id).question_content_sha256 = null;
  udelukket(læs(u, P, NU), x.id, "opgaveversion_ukendt");
});

test("T06 manglende rundekontrol: serverautoritativ tilstand giver ingen resultater; udvikling er markeret ikke-autoritativ", () => {
  const { s } = opsæt();
  const { runder, ...u } = s.udtræk();
  const ud = læs(u, P, NU);
  assert.equal(ud.fejl, "rundekontrol_påkrævet");
  assert.deepEqual(ud.resultater, []);
  const dev = læs({ ...u, tilstand: "udvikling" }, P, NU);
  assert.equal(dev.autoritativ, false);
  assert.ok(dev.resultater.every((r) => r.autoritativ === false && r.mangler.includes("rundekontrol_ikke_udført")));
  assert.equal(læs({ ...u, tilstand: "produktion" }, P, NU).fejl, "ukendt_tilstand");
});

test("T07 genbrug af en anden elevs præsentation og runde udelukkes", () => {
  const { s, x, andenElev } = opsæt();
  const u = s.udtræk();
  række(u, x.id).question_instance_id = andenElev.inst;
  række(u, x.id).attempt_no = 1;
  udelukket(læs(u, P, NU), x.id, "forkert_elev");
});

test("T08 præsentation registreret efter svaret udelukkes (K9)", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  u.runder[`${række(u, x.id).question_instance_id}#1`].presented_at = at(9, 5);
  udelukket(læs(u, P, NU), x.id, "præsentation_modstrid");
});

test("T09 manipuleret hjælp: hints_used sænket under serverens L3-log udelukkes", () => {
  const { s } = opsæt();
  const sv = s.server("e1", "t1", "check", at(10, 1));
  s.præsenteret("e1", sv.instance_id, 1, at(10, 1));
  assert.equal(s.hint("e1", sv.instance_id, 1, 1, "req-h", at(10, 1)).udfald, "recorded");
  const id = s.svar("e1", sv.instance_id, 1, "sub-h", "svar-t1", at(10, 1)).attempt_id;
  const u = s.udtræk();
  assert.equal(række(u, id).hints_used, 1);
  const ærlig = ét(læs(u, P, NU));
  assert.ok(ærlig.sporbarhed.brugte_rækker.includes(id), "positiv kontrol: rækken bruges (og motoren gør den assisteret)");
  assert.ok(!ærlig.resultat.counted_evidence.includes(id));
  række(u, id).hints_used = 0;
  udelukket(læs(u, P, NU), id, "hjælp_modstrid");
});

test("T10 dublerede og modstridende hændelser: identisk dublet tæller én gang; modstrid tæller slet ikke", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  const dublet = { ...række(u, x.id) };
  const enGang = ét(læs({ ...u, svarlog: [...u.svarlog, dublet] }, P, NU));
  assert.equal(enGang.resultat.counted_evidence.filter((i) => i === x.id).length, 1);
  const modstrid = { ...række(u, x.id), was_correct: false, submission_id: "sub-andet" };
  const r = ét(læs({ ...u, svarlog: [...u.svarlog, modstrid] }, P, NU));
  assert.ok(!r.resultat.counted_evidence.includes(x.id), "samme id med forskelligt indhold tæller ikke");
  assert.ok(r.resultat.excluded.some((e) => e.attempt_id === x.id && e.code === "dublet_konflikt"));
  const sammeSub = { ...række(u, x.id), id: "att-ny", was_correct: false };
  udelukket(læs({ ...u, svarlog: [...u.svarlog, sammeSub] }, P, NU), x.id, "submission_konflikt");
});

test("T11 manglende serverautoritet: en række fra klienten udelukkes, uanset indhold", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  række(u, x.id).source = "client";
  udelukket(læs(u, P, NU), x.id, "kilde_ikke_server");
});

test("T12 manglende binding: instans uden registreret elev udelukkes (proveniens_mangler)", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  delete u.instanser[række(u, x.id).question_instance_id].student_id;
  udelukket(læs(u, P, NU), x.id, "proveniens_mangler");
});

test("T13 lærerbedømt række er ikke evidens i serverautoritativ tilstand, før H4/G7 er besluttet", () => {
  const { s, x } = opsæt();
  const u = s.udtræk();
  række(u, x.id).grading = "teacher";
  udelukket(læs(u, P, NU), x.id, "bedømmelse_ikke_endelig");
});
