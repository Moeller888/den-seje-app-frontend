// FASE 0.7 DEL 6: kontrakt- og regressionstests for den lokale læsemodel. KUN SYNTETISK.
//   node --test tests/mastery/laesemodel.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { læs, kanonisk, AFVISNINGSKODER, LAESEMODEL_VERSION } from "../../tools/mastery-fold/laesemodel.mjs";
import { foldMastery, ENGINE_VERSION } from "../../tools/mastery-fold/fold.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { at, BANK, attempt, input, STATES, EXCLUSION_CODES } from "./support/contract.mjs";

const P = CONFIGS.A_pilot;
const NU = at(30, 0);
const MÅL = "test_maal";

/** Målkatalog (K8) bygget af kontraktens syntetiske opgavebank: én koblingspost pr. opgave og indholdshash. */
const kobling = (ver = "v1", extra = []) => [
  ...Object.entries(BANK).map(([q, b]) => ({ question_id: `q-${q}`, question_content_sha256: `hash-${q}`, ...b, item_valid: true })),
  ...extra,
];
const katalog = (ver = "v1", extra = []) => [{ objective_id: MÅL, mapping_version: ver, critical_subgoals: ["A", "B"], kobling: kobling(ver, extra) }];
const instanser = Object.fromEntries(Object.keys(BANK).map((q) => [`inst-${q}`, { question_id: `q-${q}` }]));
/** Én H5 + K1-række. */
const række = (id, q, day, hour, ok = true, extra = {}) => ({
  id, source: "server", student_id: "elev-1", question_instance_id: `inst-${q}`, submission_id: `sub-${id}`, attempt_no: 1,
  is_repeat: false, grading: "auto", was_correct: ok, answered_at: at(day, hour), created_at: at(day, hour + 0.001),
  mode: "check", hints_used: 0, objective_ids: [MÅL], objective_mapping_version: "v1", question_content_sha256: `hash-${q}`,
  ...extra,
});
const kilde = (svarlog, extra = {}) => ({ svarlog, instanser, målkatalog: katalog(), eksponeringer: [], ...extra });
const INGEN_PÅVISNING = (st) => !["formodet_kendt", "klaret_i_dag", "mestret", "genopfrisk"].includes(st); // "øver" = aktivitet, ikke evidens
const ét = (ud, elev = "elev-1", mål = MÅL) => ud.resultater.find((r) => r.elev === elev && r.mål === mål);
const koder = (r) => r.resultat.excluded.map((e) => `${e.attempt_id}:${e.code}`).sort();

// Et forløb: to stærke tjek dag 0 (A og B), forsinket stærkt tjek dag 2 og et tjek dag 9.
const FORLØB = [række("r1", "s1", 0, 1), række("r2", "s2", 0, 1.1), række("r3", "s3", 2, 1), række("r4", "s4", 9, 1)];

test("L01 gyldige besvarelser: motorens input er præcis kontraktens evidensposter, og resultatet er motorens", () => {
  const ud = læs(kilde(FORLØB), P, NU);
  const r = ét(ud);
  const forventet = foldMastery(input([
    attempt("s1", 0, 1, true, { attempt_id: "r1" }), attempt("s2", 0, 1.1, true, { attempt_id: "r2" }),
    attempt("s3", 2, 1, true, { attempt_id: "r3" }), attempt("s4", 9, 1, true, { attempt_id: "r4" }),
  ]), P, NU);
  assert.deepEqual(r.resultat, forventet);
  assert.equal(r.resultat.state, "mestret");
  assert.deepEqual(r.sporbarhed.brugte_rækker, ["r1", "r2", "r3", "r4"]);
  assert.equal(r.motor, ENGINE_VERSION);
  assert.equal(r.læsemodel, LAESEMODEL_VERSION);
  assert.match(r.input_sha256, /^[0-9a-f]{64}$/);
});

test("L02 reproducerbart: samme rækker i anden rækkefølge giver samme resultat og samme hash", () => {
  const a = læs(kilde(FORLØB), P, NU);
  const b = læs(kilde([...FORLØB].reverse()), P, NU);
  assert.equal(a.resultat_sha256, b.resultat_sha256);
  assert.deepEqual(a, b);
});

test("L03 manglende metadata overføres som ukendt, aldrig som et gæt (mode, hjælp, opgaveversion)", () => {
  const ud = læs(kilde([
    række("r1", "s1", 0, 1, true, { mode: null }),
    række("r2", "s2", 0, 1.1, true, { hints_used: null }),
    række("r3", "s3", 0, 1.2, true, { question_content_sha256: null }),
  ], { målkatalog: katalog("v1", [{ question_id: "q-s3", question_content_sha256: null, ...BANK.s3, item_valid: true }]) }), P, NU);
  const r = ét(ud);
  assert.deepEqual(koder(r), ["r1:ukendt_mode", "r2:hints_ukendt", "r3:ukendt_version"]);
  assert.deepEqual(r.mangler, ["hjælp_ukendt", "mode_ukendt", "opgaveversion_ukendt"]);
  assert.ok(INGEN_PÅVISNING(r.resultat.state), r.resultat.state);
  assert.deepEqual(r.resultat.counted_evidence, []);
});

test("L04 ukendt hjælp er hverken uassisteret evidens eller en observeret afsløring af svaret (C8)", () => {
  const ud = læs(kilde([række("r1", "s1", 0, 1, false, { hints_used: null }), række("r2", "s2", 0, 1.1, true, { hints_used: null })]), P, NU);
  const r = ét(ud);
  assert.deepEqual(koder(r), ["r1:hints_ukendt", "r2:hints_ukendt"]);
  assert.ok(!koder(r).some((k) => k.endsWith(":assisteret")));
  assert.ok(INGEN_PÅVISNING(r.resultat.state), r.resultat.state);
  assert.deepEqual(r.resultat.counted_evidence, []);
});

test("L05 ukendt eksponeringshistorik markeres, og manglende introduktion udelukker ikke mestring alene (C4)", () => {
  const kendtUden = ét(læs(kilde(FORLØB), P, NU));
  const ukendt = ét(læs(kilde(FORLØB, { eksponering_kendt: false, eksponeringer: [{ student_id: "elev-1", objective_id: MÅL, at: at(0, 0), source: "server" }] }), P, NU));
  assert.equal(kendtUden.resultat.state, "mestret");
  assert.equal(ukendt.resultat.state, "mestret");
  assert.equal(ukendt.sporbarhed.eksponeringer, 0, "ukendt historik: læsemodellen bruger ingen eksponeringer");
  assert.ok(ukendt.mangler.includes("eksponeringshistorik_ukendt"));
  const lokal = ét(læs(kilde(FORLØB, { eksponeringer: [{ student_id: "elev-1", objective_id: MÅL, at: at(0, 0), source: "local" }] }), P, NU));
  assert.equal(lokal.sporbarhed.eksponeringer, 0, "kun serverregistrerede eksponeringer");
});

// L06 dokumenterer en KONTRAKTMANGEL: gamle quizsvar har ingen registrering af hjælp. Læsemodellen gætter ikke 0, så
// motoren udelukker dem som "hints_ukendt", og den afledte vej (K8: højst formodet_kendt) kan ikke nås med reelle gamle
// data. Det kræver en ejerbeslutning (fx "gamle quizsvar havde ingen hjælpefunktion" som dokumenteret faktum pr. periode).
test("L06 historiske quizsvar er afledte (quiz_v1, derived) og giver aldrig mestring (K8.3, C5); ukendt hjælp gættes ikke", () => {
  const hist = ["s1", "s2", "s3", "s4", "s5", "s6"].map((q, i) => ({ id: `h${i}`, student_id: "elev-1", question_id: `q-${q}`, question_content_sha256: `hash-${q}`, objective_id: MÅL, answered_at: at(i * 3, 1), was_correct: true }));
  const r = ét(læs(kilde([], { historiske_svar: hist }), P, NU));
  assert.ok(INGEN_PÅVISNING(r.resultat.state), r.resultat.state);
  assert.deepEqual(koder(r), hist.map((h) => `${h.id}:hints_ukendt`).sort());
  assert.ok(r.mangler.includes("historiske_quizsvar_kun_afledt"));
  assert.ok(!r.mangler.includes("hjælp_ukendt"), "afledte svar har ingen hjælpeoplysning; det er ikke en mangel ved nye svar");
});

test("L07 dubletter: samme række to gange tælles én gang; samme submission med forskelligt indhold bruges ikke", () => {
  const dub = ét(læs(kilde([...FORLØB, FORLØB[0]]), P, NU));
  assert.deepEqual(koder(dub), ["r1:dublet"]);
  assert.equal(dub.resultat.state, "mestret");
  const konflikt = læs(kilde([...FORLØB, { ...FORLØB[0], id: "r1b", was_correct: false }]), P, NU);
  assert.deepEqual(konflikt.afvist_uden_mål.map((a) => `${a.kilde_id}:${a.kode}`), ["r1:submission_konflikt", "r1b:submission_konflikt"]);
  assert.ok(!ét(konflikt).sporbarhed.brugte_rækker.includes("r1"));
});

test("L08 forsinkede hændelser: en række registreret efter opgørelsestidspunktet tæller ikke; senere gør den", () => {
  const sen = { ...FORLØB[3], created_at: at(31, 0) };
  const før = ét(læs(kilde([...FORLØB.slice(0, 3), sen]), P, NU));
  const efter = ét(læs(kilde([...FORLØB.slice(0, 3), sen]), P, at(32, 0)));
  assert.ok(!før.sporbarhed.brugte_rækker.includes("r4"));
  assert.ok(efter.sporbarhed.brugte_rækker.includes("r4"));
  // Faglig kronologi følger answered_at, ikke modtagelsestidspunktet:
  const iTide = ét(læs(kilde(FORLØB), P, at(32, 0)));
  assert.equal(efter.resultat.state, iTide.resultat.state);
  assert.deepEqual(efter.resultat.transitions, iTide.resultat.transitions);
});

test("L09 rettelser (fx lærerens genbedømmelse) føres til motoren og ændrer udfaldet", () => {
  const uden = ét(læs(kilde(FORLØB), P, NU));
  const med = ét(læs(kilde(FORLØB, { rettelser: [{ attempt_id: "r3", outcome: "incorrect", at: at(3, 0) }, { attempt_id: "fremmed", outcome: "incorrect", at: at(3, 0) }] }), P, NU));
  assert.equal(med.sporbarhed.rettelser, 1, "kun rettelser til egne rækker");
  assert.notDeepEqual(med.resultat.counted_evidence, uden.resultat.counted_evidence);
  assert.notEqual(med.input_sha256, uden.input_sha256);
});

test("L10 opgaveversioner: en ny indholdshash uden koblingspost afvises synligt; den gamle version bruges", () => {
  const ny = ét(læs(kilde([...FORLØB, række("r5", "s5", 10, 1, true, { question_content_sha256: "hash-s5-v2" })]), P, NU));
  assert.deepEqual(ny.sporbarhed.afvist_af_læsemodellen, [{ kilde_id: "r5", kode: "kobling_mangler" }]);
  assert.ok(!ny.sporbarhed.brugte_rækker.includes("r5"));
});

test("L11 læringsmålsversioner: rækker koblet under en anden version tæller ikke under den nye (K8: aldrig bagudrettet)", () => {
  const r = ét(læs(kilde(FORLØB, { målkatalog: katalog("v2") }), P, NU));
  assert.deepEqual(r.sporbarhed.afvist_af_læsemodellen.map((a) => a.kode), Array(4).fill("anden_koblingsversion"));
  assert.equal(r.resultat.state, "ikke_påvist");
  assert.equal(r.koblingsversion, "v2");
});

test("L12 flere elever og læringsmål holdes adskilt; én række kan bære flere mål", () => {
  const kat = [...katalog(), { objective_id: "maal_2", mapping_version: "v1", critical_subgoals: [], kobling: kobling() }];
  const rows = [
    ...FORLØB,
    ...FORLØB.map((r) => ({ ...r, id: `${r.id}-e2`, student_id: "elev-2", submission_id: `${r.submission_id}-e2`, was_correct: false })),
    række("x1", "s1", 1, 1, true, { objective_ids: [MÅL, "maal_2"], submission_id: "sub-x1" }),
  ];
  const ud = læs(kilde(rows, { målkatalog: kat }), P, NU);
  assert.deepEqual(ud.resultater.map((r) => `${r.elev}|${r.mål}`), ["elev-1|maal_2", "elev-1|test_maal", "elev-2|test_maal"]);
  assert.ok(ét(ud, "elev-2").sporbarhed.brugte_rækker.every((id) => id.endsWith("-e2")));
  assert.notEqual(ét(ud, "elev-2").resultat.state, "mestret");
  assert.deepEqual(ét(ud, "elev-1", "maal_2").sporbarhed.brugte_rækker, ["x1"]);
  assert.ok(ét(ud, "elev-1").sporbarhed.brugte_rækker.includes("x1"));
});

test("L13 modstridende observationer: forkerte svar efter mestring føres uændret til motoren", () => {
  const fejl = [række("r6", "s5", 12, 1, false), række("r7", "s6", 12, 1.1, false), række("r8", "s1", 12, 1.2, false, { submission_id: "sub-r8" })];
  const r = ét(læs(kilde([...FORLØB, ...fejl]), P, NU));
  const direkte = foldMastery(input([
    ...FORLØB.map((x, i) => attempt(["s1", "s2", "s3", "s4"][i], [0, 0, 2, 9][i], [1, 1.1, 1, 1][i], true, { attempt_id: x.id })),
    attempt("s5", 12, 1, false, { attempt_id: "r6" }), attempt("s6", 12, 1.1, false, { attempt_id: "r7" }), attempt("s1", 12, 1.2, false, { attempt_id: "r8" }),
  ]), P, NU);
  assert.deepEqual(r.resultat, direkte);
  assert.ok(STATES.includes(r.resultat.state));
});

test("L14 kilde og tid: testadapter/lokale rækker og tider uden tidszone afvises; intet gættes", () => {
  const ud = læs(kilde([...FORLØB, række("t1", "s5", 1, 1, true, { source: "testadapter" }), { ...række("t2", "s6", 1, 1), answered_at: "2026-06-02T09:00:00" }, række("t3", "s5", 1, 2, true, { objective_ids: null })]), P, NU);
  assert.deepEqual(ud.afvist_uden_mål.map((a) => `${a.kilde_id}:${a.kode}`), ["t1:kilde_ikke_server", "t2:tid_uden_zone", "t3:mål_ukendt"]);
  assert.equal(læs(kilde(FORLØB), P, "2026-07-01T08:00:00").fejl, "ugyldig_now");
});

test("L15 robusthed: tomme, manglende og misdannede input giver et defineret svar, aldrig en undtagelse", () => {
  for (const k of [undefined, null, {}, { svarlog: null }, { svarlog: [null, 7, "x", {}] }, { svarlog: FORLØB }, { svarlog: FORLØB, instanser: null, målkatalog: [null, {}] }]) {
    const ud = læs(k, P, NU);
    assert.ok(Array.isArray(ud.resultater));
    assert.match(ud.resultat_sha256, /^[0-9a-f]{64}$/);
  }
});

test("L16 alle koder er dokumenterede og adskilt fra motorens koder", () => {
  for (const k of Object.keys(AFVISNINGSKODER)) assert.ok(!EXCLUSION_CODES.includes(k), k);
  const ud = læs(kilde([...FORLØB, række("t1", "s5", 1, 1, true, { source: "local" })], { målkatalog: katalog("v2") }), P, NU);
  for (const a of [...ud.afvist_uden_mål, ...ud.resultater.flatMap((r) => r.sporbarhed.afvist_af_læsemodellen)]) assert.ok(a.kode in AFVISNINGSKODER, a.kode);
});

test("L17 isolation: modulet importerer kun motoren og node:crypto (ingen database, netværk eller filskrivning)", () => {
  const src = readFileSync(new URL("../../tools/mastery-fold/laesemodel.mjs", import.meta.url), "utf8");
  const imports = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ["./fold.mjs", "node:crypto"]);
  assert.doesNotMatch(src.replace(/^\/\/.*$/gm, ""), /supabase|fetch\(|XMLHttpRequest|writeFile|process\.env/i);
});

test("L18 regression: fast samlet scenarie giver uændret resultat-hash (ændres kun bevidst med ny version)", () => {
  const rows = [...FORLØB, række("r5", "s5", 10, 1, true, { hints_used: null }), række("r6", "s6", 11, 1, false, { mode: null })];
  const ud = læs(kilde(rows, { rettelser: [{ attempt_id: "r2", outcome: "correct", at: at(1, 0) }] }), P, NU);
  const r = ét(ud);
  assert.equal(r.resultat.state, "mestret");
  assert.equal(kanonisk(r.sporbarhed.brugte_rækker), kanonisk(["r1", "r2", "r3", "r4", "r5", "r6"]));
  assert.equal(ud.resultat_sha256, GOLD);
});
// Fastlagt ved første kørsel 2026-12-15 (laesemodel-0.1.0, mastery-fold-0.3.0, A_pilot).
const GOLD = "b2160d35b0ccdf5db3194facf823e8e866a743deda83766d7da39759d754c508";
