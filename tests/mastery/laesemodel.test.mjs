// FASE 0.7 DEL 6 / FASE 0.8 DEL 7: kontrakt- og regressionstests for den lokale læsemodel. KUN SYNTETISK.
//   node --test tests/mastery/laesemodel.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { læs, kanonisk, sha, AFVISNINGSKODER, LAESEMODEL_VERSION, INPUTKONTRAKT } from "../../tools/mastery-fold/laesemodel.mjs";
import { foldMastery, ENGINE_VERSION } from "../../tools/mastery-fold/fold.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at, BANK, attempt, input, STATES, EXCLUSION_CODES } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const NU = at(30, 0);
const MÅL = "test_maal";
const INGEN_PÅVISNING = (st) => !["formodet_kendt", "klaret_i_dag", "mestret", "genopfrisk"].includes(st); // "øver" = aktivitet

/** Koblingsposter (K8) af kontraktens syntetiske opgavebank: én post pr. (opgave, indholdshash, mål). */
const poster = (mål = MÅL, extra = []) => [
  ...Object.entries(BANK).map(([q, b]) => ({ question_id: `q-${q}`, question_content_sha256: `hash-${q}`, objective_id: mål, ...b, item_valid: true })),
  ...extra,
];
const katalog = ({ versioner = [{ mapping_version: 1, godkendt: true, poster: poster() }], mål = [{ objective_id: MÅL, objective_version: 1, critical_subgoals: ["A", "B"] }], afledt } = {}) => ({ mål, koblingsversioner: versioner, afledt_kobling: afledt });
const instanser = Object.fromEntries(Object.keys(BANK).map((q) => [`inst-${q}`, { question_id: `q-${q}` }]));
/** Én H5 + K1-række. */
const række = (id, q, day, hour, ok = true, extra = {}) => ({
  id, source: "server", student_id: "elev-1", question_instance_id: `inst-${q}`, submission_id: `sub-${id}`, attempt_no: 1,
  is_repeat: false, grading: "auto", was_correct: ok, answered_at: at(day, hour), created_at: at(day, hour + 0.001),
  mode: "check", hints_used: 0, objective_ids: [MÅL], objective_mapping_version: 1, question_content_sha256: `hash-${q}`,
  ...extra,
});
const kilde = (svarlog, extra = {}) => ({ svarlog, instanser, katalog: katalog(), eksponeringer: [], ...extra });
const ét = (ud, elev = "elev-1", mål = MÅL) => ud.resultater.find((r) => r.elev === elev && r.mål === mål);
const koder = (r) => r.resultat.excluded.map((e) => `${e.attempt_id}:${e.code}`).sort();
const lkoder = (r) => r.sporbarhed.afvist_af_læsemodellen.map((a) => `${a.kilde_id}:${a.kode}`);

// Et forløb: to stærke tjek dag 0 (A og B), forsinket stærkt tjek dag 2 og et tjek dag 9.
const FORLØB = [række("r1", "s1", 0, 1), række("r2", "s2", 0, 1.1), række("r3", "s3", 2, 1), række("r4", "s4", 9, 1)];
const FORVENTET_INPUT = () => input([
  attempt("s1", 0, 1, true, { attempt_id: "r1" }), attempt("s2", 0, 1.1, true, { attempt_id: "r2" }),
  attempt("s3", 2, 1, true, { attempt_id: "r3" }), attempt("s4", 9, 1, true, { attempt_id: "r4" }),
]);

test("L01 gyldige besvarelser: motorens input er kontraktens evidensposter, og resultatet er motorens", () => {
  const r = ét(læs(kilde(FORLØB), P, NU));
  assert.deepEqual(r.resultat, foldMastery({ ...FORVENTET_INPUT(), objective: { objective_id: MÅL, critical_subgoals: ["A", "B"], mapping_version: "1" } }, P, NU));
  assert.equal(r.resultat.state, "mestret");
  assert.deepEqual(r.sporbarhed.brugte_rækker, ["r1", "r2", "r3", "r4"]);
  assert.equal(r.motor, ENGINE_VERSION);
  assert.equal(r.læsemodel, LAESEMODEL_VERSION);
  assert.equal(r.inputkontrakt, INPUTKONTRAKT);
  assert.deepEqual(r.koblingsversioner, ["1"]);
  assert.match(r.input_sha256, /^[0-9a-f]{64}$/);
});

test("L02 reproducerbart: samme rækker i anden rækkefølge giver samme resultat og samme hash", () => {
  const a = læs(kilde(FORLØB), P, NU);
  const b = læs(kilde([...FORLØB].reverse()), P, NU);
  assert.equal(a.resultat_sha256, b.resultat_sha256);
  assert.deepEqual(a, b);
});

test("L03 manglende metadata overføres som ukendt, aldrig som et gæt (mode, hjælp, opgaveversion)", () => {
  const k = katalog({ versioner: [{ mapping_version: 1, godkendt: true, poster: poster(MÅL, [{ question_id: "q-s3", question_content_sha256: null, objective_id: MÅL, ...BANK.s3, item_valid: true }]) }] });
  const r = ét(læs(kilde([
    række("r1", "s1", 0, 1, true, { mode: null }),
    række("r2", "s2", 0, 1.1, true, { hints_used: null }),
    række("r3", "s3", 0, 1.2, true, { question_content_sha256: null }),
  ], { katalog: k }), P, NU));
  assert.deepEqual(koder(r), ["r1:ukendt_mode", "r2:hints_ukendt", "r3:ukendt_version"]);
  assert.deepEqual(r.mangler, ["hjælp_ukendt", "mode_ukendt", "opgaveversion_ukendt", "rundekontrol_ikke_udført", "hjælp_ikke_krydstjekket"]);
  assert.ok(INGEN_PÅVISNING(r.resultat.state), r.resultat.state);
  assert.deepEqual(r.resultat.counted_evidence, []);
});

test("L04 ukendt hjælp er hverken uassisteret evidens eller en observeret afsløring af svaret (C8)", () => {
  const r = ét(læs(kilde([række("r1", "s1", 0, 1, false, { hints_used: null }), række("r2", "s2", 0, 1.1, true, { hints_used: null })]), P, NU));
  assert.deepEqual(koder(r), ["r1:hints_ukendt", "r2:hints_ukendt"]);
  assert.ok(INGEN_PÅVISNING(r.resultat.state), r.resultat.state);
  assert.deepEqual(r.resultat.counted_evidence, []);
});

test("L05 ukendt eksponeringshistorik markeres, og manglende introduktion udelukker ikke mestring alene (C4)", () => {
  const kendtUden = ét(læs(kilde(FORLØB), P, NU));
  const ukendt = ét(læs(kilde(FORLØB, { eksponering_kendt: false, eksponeringer: [{ student_id: "elev-1", objective_id: MÅL, at: at(0, 0), source: "server" }] }), P, NU));
  assert.equal(kendtUden.resultat.state, "mestret");
  assert.equal(ukendt.resultat.state, "mestret");
  assert.equal(ukendt.sporbarhed.eksponeringer, 0);
  assert.ok(ukendt.mangler.includes("eksponeringshistorik_ukendt"));
  const lokal = ét(læs(kilde(FORLØB, { eksponeringer: [{ student_id: "elev-1", objective_id: MÅL, at: at(0, 0), source: "local" }] }), P, NU));
  assert.equal(lokal.sporbarhed.eksponeringer, 0, "kun serverregistrerede eksponeringer");
});

// G3 (FASE 0.8): K2 G0 = svar før loggen bruges ikke til mestring. De vises som aktivitet og kan foreslå et tjek
// (mulighed A). De får ingen konstruerede metadata og indgår aldrig i motorinputtet.
const AFLEDT = { mapping_version: 7, godkendt: true, poster: Object.keys(BANK).map((q) => ({ question_id: `q-${q}`, objective_ids: [MÅL] })) };
const GAMLE = ["s1", "s2", "s3", "s4", "s5", "s6"].map((q, i) => ({ id: `h${i}`, student_id: "elev-1", question_id: `q-${q}`, answered_at: at(i * 3, 1), was_correct: true }));

test("L06 gamle svar før loggen (K2 G0) er aktivitet og tjekforslag, aldrig evidens", () => {
  const r = ét(læs(kilde([], { gamle_svar: GAMLE, katalog: katalog({ afledt: AFLEDT }) }), P, NU));
  assert.equal(r.resultat.state, "ikke_påvist");
  assert.equal(r.resultat.ingen_evidensposter, true);
  assert.deepEqual(r.gammel_aktivitet, { antal: 6, korrekte: 6, tjek_foreslået: true, kilde_ids: ["h0", "h1", "h2", "h3", "h4", "h5"] });
  assert.equal(r.input_sha256, sha({ objective: { objective_id: MÅL, critical_subgoals: ["A", "B"], mapping_version: "1" }, attempts: [], exposures: [], teacher_judgements: [], item_flag_changes: [], grading_corrections: [] }));
  const ingenAfledt = læs(kilde([], { gamle_svar: GAMLE }), P, NU);
  assert.equal(ingenAfledt.resultater.length, 0, "uden godkendt afledt kobling kan gamle svar ikke henføres til et mål");
  assert.ok(ingenAfledt.afvist_uden_mål.every((a) => a.kode === "mål_ukendt"));
  const efterMestring = ét(læs(kilde(FORLØB, { gamle_svar: GAMLE, katalog: katalog({ afledt: AFLEDT }) }), P, NU));
  assert.equal(efterMestring.gammel_aktivitet.tjek_foreslået, false, "intet forslag, når ny evidens allerede er stærk");
  assert.deepEqual(efterMestring.resultat, ét(læs(kilde(FORLØB), P, NU)).resultat, "gamle svar ændrer aldrig vurderingen");
});

test("L06b quiz_v1 med afledt kobling (K2 G1/G3, K8.3): højst formodet_kendt; forkerte svar er aldrig negative", () => {
  const q = (id, s, d, ok) => række(id, s, d, 1, ok, { mode: "quiz_v1", objective_ids: null, objective_mapping_version: null });
  const ret = ét(læs(kilde([q("q1", "s1", 0, true), q("q2", "s2", 0.1, true), q("q3", "s3", 3, true), q("q4", "s4", 9, true)], { katalog: katalog({ afledt: { ...AFLEDT, mapping_version: 1 } }) }), P, NU));
  assert.equal(ret.resultat.state, "formodet_kendt");
  assert.ok(ret.mangler.includes("afledt_kobling_kun_påvisning"));
  assert.deepEqual(ret.koblingsversioner, ["afledt:1"]);
  const blandet = ét(læs(kilde([...FORLØB, q("q5", "s5", 10, false), q("q6", "s6", 11, false)], { katalog: katalog({ afledt: { ...AFLEDT, mapping_version: 1 } }) }), P, NU));
  assert.equal(blandet.resultat.state, "mestret", "forkerte quiz_v1-svar trækker ikke ned");
  const uGodkendt = læs(kilde([q("q1", "s1", 0, true)], { katalog: katalog({ afledt: { ...AFLEDT, godkendt: false } }) }), P, NU);
  assert.deepEqual(uGodkendt.afvist_uden_mål.map((a) => a.kode), ["mål_ukendt"]);
});

test("L07 dubletter: samme række to gange tælles én gang; samme submission med forskelligt indhold bruges ikke", () => {
  const dub = ét(læs(kilde([...FORLØB, FORLØB[0]]), P, NU));
  assert.deepEqual(koder(dub), ["r1:dublet"]);
  assert.equal(dub.resultat.state, "mestret");
  const konflikt = læs(kilde([...FORLØB, { ...FORLØB[0], id: "r1b", was_correct: false }]), P, NU);
  assert.deepEqual(konflikt.afvist_uden_mål.map((a) => `${a.kilde_id}:${a.kode}`), ["r1:submission_konflikt", "r1b:submission_konflikt"]);
});

test("L07b samme id med modstridende indhold (forskellige submissions) bruges slet ikke (motorens dublet_konflikt)", () => {
  const r = ét(læs(kilde([...FORLØB, { ...FORLØB[0], submission_id: "sub-anden", was_correct: false }]), P, NU));
  assert.deepEqual(koder(r).filter((k) => k.startsWith("r1:")), ["r1:dublet_konflikt", "r1:dublet_konflikt"]);
  assert.ok(!r.resultat.counted_evidence.includes("r1"));
});

test("L08 forsinkede hændelser: en række registreret efter opgørelsestidspunktet tæller ikke; senere gør den", () => {
  const sen = { ...FORLØB[3], created_at: at(31, 0) };
  const før = ét(læs(kilde([...FORLØB.slice(0, 3), sen]), P, NU));
  const efter = ét(læs(kilde([...FORLØB.slice(0, 3), sen]), P, at(32, 0)));
  assert.ok(!før.sporbarhed.brugte_rækker.includes("r4"));
  assert.ok(efter.sporbarhed.brugte_rækker.includes("r4"));
  const iTide = ét(læs(kilde(FORLØB), P, at(32, 0)));
  assert.deepEqual(efter.resultat.transitions, iTide.resultat.transitions, "faglig kronologi følger answered_at");
});

test("L09 rettelser føres til motoren; fremtidige, ugyldige og løse rettelser afvises synligt", () => {
  const uden = ét(læs(kilde(FORLØB), P, NU));
  const ud = læs(kilde(FORLØB, { rettelser: [
    { attempt_id: "r3", outcome: "incorrect", at: at(3, 0) },
    { attempt_id: "fremmed", outcome: "incorrect", at: at(3, 0) },
    { attempt_id: "r4", outcome: "incorrect", at: at(31, 0) },
    { attempt_id: "r2", outcome: "forkert", at: at(3, 0) },
    { attempt_id: "r2", outcome: "incorrect", at: "2026-06-03T08:00:00" },
  ] }), P, NU);
  const med = ét(ud);
  assert.deepEqual(med.sporbarhed.rettelser, ["r3"]);
  assert.deepEqual(ud.afviste_rettelser.map((a) => `${a.attempt_id}:${a.kode}`), ["fremmed:rettelse_uden_række", "r2:ugyldig_rettelse", "r2:ugyldig_rettelse", "r4:fremtidig_rettelse"]);
  assert.notDeepEqual(med.resultat.counted_evidence, uden.resultat.counted_evidence);
  assert.notEqual(med.input_sha256, uden.input_sha256);
  // En rettelse efter vurderingstidspunktet ændrer intet, før tidspunktet er nået:
  const senere = ét(læs(kilde(FORLØB, { rettelser: [{ attempt_id: "r4", outcome: "incorrect", at: at(31, 0) }] }), P, NU));
  assert.equal(senere.input_sha256, uden.input_sha256);
});

test("L10 opgaveversioner: en ny indholdshash uden koblingspost afvises synligt; den gamle version bruges", () => {
  const ny = ét(læs(kilde([...FORLØB, række("r5", "s5", 10, 1, true, { question_content_sha256: "hash-s5-v2" })]), P, NU));
  assert.deepEqual(lkoder(ny), ["r5:kobling_mangler"]);
  assert.ok(!ny.sporbarhed.brugte_rækker.includes("r5"));
});

test("L11 koblingsversioner (K8): hver række tolkes under sin egen version; en senere version ændrer ikke gamle svar", () => {
  const v2 = { mapping_version: 2, godkendt: true, poster: poster().map((p) => (p.question_id === "q-s1" ? { ...p, subgoal_id: "B" } : p)) };
  const v1 = { mapping_version: 1, godkendt: true, poster: poster() };
  const begge = ét(læs(kilde(FORLØB, { katalog: katalog({ versioner: [v1, v2] }) }), P, NU));
  const kunV1 = ét(læs(kilde(FORLØB), P, NU));
  assert.deepEqual(begge.resultat, kunV1.resultat, "v2 ændrer ikke betydningen af svar registreret under v1");
  const kunV2 = ét(læs(kilde(FORLØB, { katalog: katalog({ versioner: [v2] }) }), P, NU));
  assert.deepEqual(lkoder(kunV2), ["r1:koblingsversion_ukendt", "r2:koblingsversion_ukendt", "r3:koblingsversion_ukendt", "r4:koblingsversion_ukendt"]);
  const ikkeGodkendt = ét(læs(kilde(FORLØB, { katalog: katalog({ versioner: [{ ...v1, godkendt: false }] }) }), P, NU));
  assert.equal(ikkeGodkendt.sporbarhed.brugte_rækker.length, 0);
});

test("L11b modstridende koblingsposter i samme version bruges ikke; ny målversion indgår i hash", () => {
  const v1 = { mapping_version: 1, godkendt: true, poster: [...poster(), { question_id: "q-s1", question_content_sha256: "hash-s1", objective_id: MÅL, ...BANK.s1, subgoal_id: "B", item_valid: true }] };
  const r = ét(læs(kilde(FORLØB, { katalog: katalog({ versioner: [v1] }) }), P, NU));
  assert.deepEqual(lkoder(r), ["r1:kobling_modstrid"]);
  const a = læs(kilde(FORLØB), P, NU);
  const b = læs(kilde(FORLØB, { katalog: katalog({ mål: [{ objective_id: MÅL, objective_version: 2, critical_subgoals: ["A", "B"] }] }) }), P, NU);
  assert.notEqual(a.resultat_sha256, b.resultat_sha256);
  assert.equal(ét(b).mål_version, 2);
});

test("L12 flere elever og læringsmål holdes adskilt; én række kan bære flere mål", () => {
  const k = katalog({ versioner: [{ mapping_version: 1, godkendt: true, poster: [...poster(), ...poster("maal_2")] }], mål: [{ objective_id: MÅL, objective_version: 1, critical_subgoals: ["A", "B"] }, { objective_id: "maal_2", objective_version: 3, critical_subgoals: [] }] });
  const rows = [
    ...FORLØB,
    ...FORLØB.map((r) => ({ ...r, id: `${r.id}-e2`, student_id: "elev-2", submission_id: `${r.submission_id}-e2`, was_correct: false })),
    række("x1", "s1", 1, 1, true, { objective_ids: [MÅL, "maal_2"], submission_id: "sub-x1" }),
  ];
  const ud = læs(kilde(rows, { katalog: k }), P, NU);
  assert.deepEqual(ud.resultater.map((r) => `${r.elev}|${r.mål}`), ["elev-1|maal_2", "elev-1|test_maal", "elev-2|test_maal"]);
  assert.ok(ét(ud, "elev-2").sporbarhed.brugte_rækker.every((id) => id.endsWith("-e2")));
  assert.notEqual(ét(ud, "elev-2").resultat.state, "mestret");
  assert.deepEqual(ét(ud, "elev-1", "maal_2").sporbarhed.brugte_rækker, ["x1"]);
  assert.equal(ét(ud, "elev-1", "maal_2").mål_version, 3);
  // Afgrænsning: elev 2's data ændrer ikke elev 1's resultat.
  assert.deepEqual(ét(ud).resultat, ét(læs(kilde(rows.filter((r) => r.student_id === "elev-1"), { katalog: k }), P, NU)).resultat);
});

test("L13 modstridende observationer: forkerte svar efter mestring føres uændret til motoren", () => {
  const fejl = [række("r6", "s5", 12, 1, false), række("r7", "s6", 12, 1.1, false), række("r8", "s1", 12, 1.2, false)];
  const r = ét(læs(kilde([...FORLØB, ...fejl]), P, NU));
  const direkte = foldMastery({ ...input([
    ...FORVENTET_INPUT().attempts,
    attempt("s5", 12, 1, false, { attempt_id: "r6" }), attempt("s6", 12, 1.1, false, { attempt_id: "r7" }), attempt("s1", 12, 1.2, false, { attempt_id: "r8" }),
  ]), objective: { objective_id: MÅL, critical_subgoals: ["A", "B"], mapping_version: "1" } }, P, NU);
  assert.deepEqual(r.resultat, direkte);
  assert.ok(STATES.includes(r.resultat.state));
});

test("L14 kilde og tid: testadapter/lokale rækker og tider uden tidszone afvises; intet gættes", () => {
  const ud = læs(kilde([...FORLØB, række("t1", "s5", 1, 1, true, { source: "testadapter" }), { ...række("t2", "s6", 1, 1), answered_at: "2026-06-02T09:00:00" }, række("t3", "s5", 1, 2, true, { objective_ids: null, objective_mapping_version: null })]), P, NU);
  assert.deepEqual(ud.afvist_uden_mål.map((a) => `${a.kilde_id}:${a.kode}`), ["t1:kilde_ikke_server", "t2:tid_uden_zone", "t3:mål_ukendt"]);
  assert.equal(læs(kilde(FORLØB), P, "2026-07-01T08:00:00").fejl, "ugyldig_now");
});

test("L15 robusthed: tomme, manglende og misdannede input giver et defineret svar, aldrig en undtagelse", () => {
  for (const k of [undefined, null, {}, { svarlog: null }, { svarlog: [null, 7, "x", {}] }, { svarlog: FORLØB }, { svarlog: FORLØB, instanser: null, katalog: { mål: [null, {}], koblingsversioner: [null, { poster: 3 }] } }, { svarlog: FORLØB, katalog: 5, runder: [], rettelser: "x", gamle_svar: [null] }]) {
    const ud = læs(k, P, NU);
    assert.ok(Array.isArray(ud.resultater));
    assert.match(ud.resultat_sha256, /^[0-9a-f]{64}$/);
  }
});

test("L16 alle koder er dokumenterede og adskilt fra motorens koder", () => {
  for (const k of Object.keys(AFVISNINGSKODER)) assert.ok(!EXCLUSION_CODES.includes(k), k);
  const ud = læs(kilde([...FORLØB, række("t1", "s5", 1, 1, true, { source: "local" })], { katalog: katalog({ versioner: [] }), runder: {} }), P, NU);
  for (const a of [...ud.afvist_uden_mål, ...ud.resultater.flatMap((r) => r.sporbarhed.afvist_af_læsemodellen)]) assert.ok(a.kode in AFVISNINGSKODER, a.kode);
});

test("L17 isolation: kun motoren, node:crypto og skrivebeskyttet node:fs til kodehashen (ingen database, netværk eller filskrivning)", () => {
  const src = readFileSync(new URL("../../tools/mastery-fold/laesemodel.mjs", import.meta.url), "utf8");
  const imports = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort();
  // K8a (F08/F13): motoren nås kun gennem tidskontrakten, og arv kontrolleres mod L2's validerede indgang. Ingen af de
  // to importerer andet end den låste motor (tidskontrakten) eller intet (L2); se k8a-regression F08-1.
  assert.deepEqual(imports, ["./fold-tidskontrakt.mjs", "./l2-katalog.mjs", "node:crypto", "node:fs"]);
  assert.match(src, /^import \{ readFileSync \} from "node:fs";$/m, "kun readFileSync");
  assert.doesNotMatch(src.replace(/^\/\/.*$/gm, ""), /supabase|fetch\(|XMLHttpRequest|writeFile|process\.env/i);
});

// ------------------------------------------------------------------------------- FASE 0.8 (DEL 4 og 7)
const runderFor = (rows, over = {}) => Object.fromEntries(rows.map((r) => [`${r.question_instance_id}#${r.attempt_no}`, {
  served_mode: r.mode === "quiz_v1" ? null : r.mode, served_content_sha256: r.question_content_sha256 ?? null,
  objective_ids: r.objective_ids ?? null, objective_mapping_version: r.objective_mapping_version ?? null, ...(over[r.id] ?? {}),
}]));

test("L19 rundekontrol: mode skal være serverens served_mode (NULL → quiz_v1); modstrid og ukendt runde afvises", () => {
  const ok = ét(læs(kilde(FORLØB, { runder: runderFor(FORLØB) }), P, NU));
  assert.equal(ok.resultat.state, "mestret");
  assert.ok(!ok.mangler.includes("rundekontrol_ikke_udført"));
  // Runden blev serveret som øvelse, men rækken siger check: en opgradering afvises.
  const opgraderet = ét(læs(kilde(FORLØB, { runder: runderFor(FORLØB, { r3: { served_mode: "practice" } }) }), P, NU));
  assert.ok(!opgraderet.sporbarhed.brugte_rækker.includes("r3"), "en klient kan ikke opgradere øvelse til tjek");
  const ud = læs(kilde(FORLØB, { runder: runderFor(FORLØB, { r3: { served_mode: "practice" }, r4: { served_mode: null } }) }), P, NU);
  assert.deepEqual(ud.afvist_uden_mål.map((a) => `${a.kilde_id}:${a.kode}`), ["r3:runde_modstrid", "r4:runde_modstrid"]);
  const ukendt = læs(kilde(FORLØB, { runder: runderFor(FORLØB.slice(1)) }), P, NU);
  assert.deepEqual(ukendt.afvist_uden_mål.map((a) => `${a.kilde_id}:${a.kode}`), ["r1:runde_ukendt"]);
  const version = læs(kilde(FORLØB, { runder: runderFor(FORLØB, { r2: { served_content_sha256: "hash-andet" } }) }), P, NU);
  assert.deepEqual(version.afvist_uden_mål.map((a) => a.kode), ["runde_modstrid"]);
});

test("L20 resultat-hash: omfatter parametre, motor-, læsemodel-, kontrakt-, mål- og koblingsversion, evidens, rettelser og tidspunkt", () => {
  const base = læs(kilde(FORLØB), P, NU);
  const varianter = [
    læs(kilde(FORLØB), CONFIGS.E_to_stærke_forsinkede, NU),
    læs(kilde(FORLØB), P, at(30, 1)),
    læs(kilde(FORLØB.slice(0, 3)), P, NU),
    læs(kilde(FORLØB, { rettelser: [{ attempt_id: "r4", outcome: "incorrect", at: at(10, 0) }] }), P, NU),
    læs(kilde(FORLØB, { katalog: katalog({ mål: [{ objective_id: MÅL, objective_version: 2, critical_subgoals: ["A", "B"] }] }) }), P, NU),
    læs(kilde(FORLØB, { runder: runderFor(FORLØB) }), P, NU),
  ];
  const h = new Set([base.resultat_sha256, ...varianter.map((v) => v.resultat_sha256)]);
  assert.equal(h.size, 1 + varianter.length);
  assert.notEqual(base.parametre_sha256, varianter[0].parametre_sha256);
  for (const f of ["motor", "læsemodel", "inputkontrakt", "parametre_sha256", "now"]) assert.ok(f in base, f);
});

test("L21 dataminimering: felter uden betydning for resultatet ændrer hverken input- eller resultat-hash", () => {
  const base = læs(kilde(FORLØB), P, NU);
  const støj = FORLØB.map((r, i) => ({ ...r, submission_id: `andet-${i}`, created_at: at(29, i), server_interval_ms: 9000, user_answer: "fritekst", xp_awarded: 10, coins_awarded: 5, is_repeat: true }));
  const ud = læs(kilde(støj), P, NU);
  assert.equal(ét(ud).input_sha256, ét(base).input_sha256);
  assert.equal(ud.resultat_sha256, base.resultat_sha256);
  // Motorinputtet indeholder ingen elev-id, intet svar og ingen belønning.
  const tekst = kanonisk(ét(ud).resultat) + ét(ud).input_sha256;
  assert.doesNotMatch(tekst, /elev-1|fritekst/);
});

test("L21b submission_id og created_at er ikke generelt irrelevante: grænsetilfælde ændrer udvælgelse og hash", () => {
  // L21 viser kun, at felterne er irrelevante, NÅR udvælgelsen er uændret. Her er de tilfælde, hvor de betyder noget.
  const base = læs(kilde(FORLØB), P, NU);
  // created_at efter opgørelsestidspunktet: rækken var ikke registreret endnu og bruges ikke.
  const sen = læs(kilde(FORLØB.map((r) => (r.id === "r4" ? { ...r, created_at: at(31, 0) } : r))), P, NU);
  assert.ok(!ét(sen).sporbarhed.brugte_rækker.includes("r4"));
  assert.deepEqual(sen.afvist_uden_mål.map((x) => `${x.kilde_id}:${x.kode}`), ["r4:endnu_ikke_modtaget"]);
  assert.notEqual(sen.resultat_sha256, base.resultat_sha256);
  assert.notEqual(ét(sen).input_sha256, ét(base).input_sha256);
  // Samme created_at lige før og lige efter now: kun grænsen afgør.
  const lige = læs(kilde(FORLØB.map((r) => (r.id === "r4" ? { ...r, created_at: NU } : r))), P, NU);
  assert.ok(ét(lige).sporbarhed.brugte_rækker.includes("r4"), "created_at = now er registreret");
  // submission_id: to forskellige rækker med samme (elev, submission_id) er en konflikt; ingen af dem bruges.
  const konflikt = læs(kilde([...FORLØB, række("r9", "s5", 10, 1, false, { submission_id: "sub-r4" })]), P, NU);
  assert.deepEqual(konflikt.afvist_uden_mål.map((x) => `${x.kilde_id}:${x.kode}`), ["r4:submission_konflikt", "r9:submission_konflikt"]);
  assert.notEqual(konflikt.resultat_sha256, base.resultat_sha256);
  // Samme submission_id hos to forskellige elever er ikke en konflikt (H5: UNIQUE (student_id, submission_id)).
  const toElever = læs(kilde([...FORLØB, række("r9", "s5", 10, 1, false, { submission_id: "sub-r4", student_id: "elev-2" })]), P, NU);
  assert.deepEqual(toElever.afvist_uden_mål, []);
  assert.equal(ét(toElever).input_sha256, ét(base).input_sha256, "elev-1 er upåvirket af elev-2");
});

test("L23 tre hashes: motorinput, vurderingsgrundlag og udfald skelner hver sin ændring", () => {
  const base = ét(læs(kilde(FORLØB), P, NU));
  for (const f of ["input_sha256", "grundlag_sha256", "udfald_sha256"]) assert.match(base[f], /^[0-9a-f]{64}$/);
  // (a) Rundekontrol slået til: samme motorinput og udfald, men et andet vurderingsgrundlag.
  const medKontrol = ét(læs(kilde(FORLØB, { runder: runderFor(FORLØB) }), P, NU));
  assert.equal(medKontrol.input_sha256, base.input_sha256);
  assert.equal(medKontrol.udfald_sha256, base.udfald_sha256);
  assert.notEqual(medKontrol.grundlag_sha256, base.grundlag_sha256);
  // (b) En afvist ekstra række: samme motorinput, andet grundlag (afvisningen er en del af sporet).
  const afvist = ét(læs(kilde([...FORLØB, række("t9", "s5", 10, 1, true, { objective_mapping_version: 99 })]), P, NU));
  assert.equal(afvist.input_sha256, base.input_sha256);
  assert.notEqual(afvist.grundlag_sha256, base.grundlag_sha256);
  // (c) Et senere opgørelsestidspunkt med samme tilstand: samme input, andet grundlag; udfaldet kan ændre sig (alder).
  const senere = ét(læs(kilde(FORLØB), P, at(31, 0)));
  assert.equal(senere.input_sha256, base.input_sha256);
  assert.notEqual(senere.grundlag_sha256, base.grundlag_sha256);
  // (d) Kodehashes er en del af grundlaget og af det samlede resultat.
  const ud = læs(kilde(FORLØB), P, NU);
  assert.match(ud.motor_kode_sha256, /^[0-9a-f]{64}$/);
  assert.match(ud.læsemodel_kode_sha256, /^[0-9a-f]{64}$/);
  // (e) Grundlaget indeholder ingen elev-id.
  assert.doesNotMatch(JSON.stringify(base.sporbarhed) + base.grundlag_sha256, /elev-1/);
});

test("L22 deterministisk replay: samme log, versioner og tidspunkt giver samme hash; rækkefølge og dubletter ændrer intet", () => {
  const rows = [...FORLØB, række("r5", "s5", 10, 1, false), FORLØB[1]];
  const a = læs(kilde(rows, { runder: runderFor(rows) }), P, NU);
  const b = læs(kilde([...rows].reverse(), { runder: runderFor(rows) }), P, NU);
  assert.equal(a.resultat_sha256, b.resultat_sha256);
});

test("L18 regression: fast samlet scenarie giver uændret resultat-hash (ændres kun bevidst med ny version)", () => {
  const rows = [...FORLØB, række("r5", "s5", 10, 1, true, { hints_used: null }), række("r6", "s6", 11, 1, false, { mode: null })];
  const ud = læs(kilde(rows, { rettelser: [{ attempt_id: "r2", outcome: "correct", at: at(1, 0) }] }), P, NU);
  const r = ét(ud);
  assert.equal(r.resultat.state, "mestret");
  assert.equal(kanonisk(r.sporbarhed.brugte_rækker), kanonisk(["r1", "r2", "r3", "r4", "r5", "r6"]));
  // 0.3.0: resultat_sha256 og grundlag_sha256 omfatter kodehashes og ændres derfor ved enhver kodeændring (bevidst).
  // Regressionen låser derfor det funktionelle output uden kodehashes.
  // K8a-afslutning: også tidskontraktens og L2's kodehashes står nu i outputtet og holdes uden for låsen (samme princip).
  const { resultat_sha256, motor_kode_sha256, læsemodel_kode_sha256, tidskontrakt_kode_sha256, l2_kode_sha256, ...funktionelt } = ud;
  assert.match(tidskontrakt_kode_sha256, /^[0-9a-f]{64}$/);
  assert.match(l2_kode_sha256, /^[0-9a-f]{64}$/);
  funktionelt.resultater = funktionelt.resultater.map(({ grundlag_sha256, ...x }) => x);
  assert.equal(sha(funktionelt), GOLD);
});
// laesemodel-0.1.0: b2160d35…c508; 0.2.0: c83ba2af…1d67 (samlet hash). Fastlagt for 0.3.0 ved første kørsel
// 2026-12-15 (mastery-fold-0.3.0, A_pilot), funktionelt output uden kodehashes: 73f9664a…9416.
// 0.4.0 (K7, 2026-12-16): KUN versionsteksten "laesemodel-0.4.0" i outputtet er ændret. Bevist ved at sætte
// versionsteksten tilbage til "laesemodel-0.3.0" i 0.4.0-outputtet: hashen er da præcis 73f9664a…9416. Scenariet er i
// tilstanden "udvikling", hvor rettelser stadig må demonstreres; K7's ændringer gælder den strenge tilstand.
// 0.4.0: eb89d864…d629b.
// 0.5.0 (K8a, 2026-12-16): KUN versionsteksten og fire nye, tomme eller beskrivende felter er ændret: tidskontrakt
// ("fold-tidskontrakt-0.1.0"), katalog_proveniens ("uverificeret"), afviste_opgaveflag ([]) og afviste_inputklasser ([]).
// Bevist ved at fjerne de fire felter og sætte versionsteksten til "laesemodel-0.4.0": hashen er da præcis eb89d864…d629b.
// Scenariet er i tilstanden "udvikling"; K8a's afvisninger (F07, F13, F18) gælder den strenge tilstand.
// 0.5.0 før K8a-afslutningen: 2368fc56…f100d.
// K8a-afslutning (2026-12-17, stadig 0.5.0, ucommittet): KUN ét nyt, tomt felt i det funktionelle output
// (afviste_eksponeringer: []); de to nye kodehashes holdes uden for låsen ovenfor. Bevist ved at fjerne feltet: hashen er
// da præcis 2368fc56…f100d. Scenariet er stadig "udvikling", hvor eksponeringer, katalog og hjælp behandles som før.
// 0.5.0 efter K8a-afslutningen: 5c55673e…c470b.
// 0.6.0 (K8c, 2026-12-17, ucommittet): KUN to versionstekster i det funktionelle output er ændret: læsemodel
// ("laesemodel-0.6.0") og tidskontrakt ("fold-tidskontrakt-0.2.0"). Motoren er standardmotoren mastery-fold-0.3.0
// (uændret). Bevist ved at sætte de to tekster tilbage til "laesemodel-0.5.0" og "fold-tidskontrakt-0.1.0": hashen er da
// præcis 5c55673e…c470b. Pilotvejens motor 0.4.0 (F02) bruges kun, når den vælges eksplicit.
// 0.6.0 (K8c): 1c38d07c…ddbb.
// F10 (2026-12-17, ucommittet; læsemodellen er uændret 0.6.0): KUN tidskontraktens versionstekst er ændret
// ("fold-tidskontrakt-0.3.0", register med motoren 0.5.0). Scenariet bruger standardmotoren 0.3.0, hvis tidsfelter er
// uændrede. Bevist ved at sætte teksten tilbage til "fold-tidskontrakt-0.2.0": hashen er da præcis 1c38d07c…ddbb.
const GOLD = "ecae8cc5f0e09ad93f7bcf4d139b1a79ca371cb8b873072e1a2f7d01eddc3538";
