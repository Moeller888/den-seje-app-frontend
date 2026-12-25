// F10 (C2 løsning B): regressionstests for de tre adskilte tidspunkter i motoren mastery-fold-0.5.0 og pilotvejens
// binding til den (pilotkerne-0.3.0). KUN SYNTETISK. Forventningerne er begrundet uafhængigt af implementeringen:
// - T1 senest_korrekte_observation: seneste gyldige, korrekte faglige observation (tjek, repetition, anvendelse,
//   diagnostik). Ikke dokumentation for selvstændig mestring.
// - T2 senest_korrekte_evidens: seneste gyldige, korrekte, selvstændige og mestringsunderstøttende observation. Efter
//   motorens kontrakt er det rollen "tjek" (mode check eller review): kun den kan indgå i den mestringsbærende mængde.
//   Diagnostik bærer kun via formodet_kendt sammen med et senere tjek og opdaterer ikke T2 alene. Rollen "anvendelse"
//   (mode application) giver efter §6.9 kun transfer og indgår aldrig i mestringsmængden; den opdaterer derfor ikke
//   T2. En opgave af evidenstypen "anvendelse" stillet som tjek har rollen tjek og opdaterer T2 (kategorinavnet
//   udelukker ikke).
// - T3 senest_påvist_mestring: seneste regelbaserede overgang til mestret (også genvundet mestring efter genopfrisk);
//   bevares, når mestringen går tabt; null uden påvist mestring; lærervurdering tæller ikke.
// - evidens_alder_dage beregnes fra T2 og `now` (dage, én decimal); null, når T2 er null.
// - F10 ændrer kun output: ingen faglig beslutning må afvige fra 0.4.0.
//   node --test tests/mastery/f10-tidsfelter.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldMastery as f030 } from "../../tools/mastery-fold/fold.mjs";
import { foldMastery as f040, ENGINE_VERSION as V040 } from "../../tools/mastery-fold/fold-0.4.0.mjs";
import { foldMastery as f050, ENGINE_VERSION as V050 } from "../../tools/mastery-fold/fold-0.5.0.mjs";
import { MOTORER, TIDSKONTRAKT_VERSION } from "../../tools/mastery-fold/fold-tidskontrakt.mjs";
import { læs, KODE } from "../../tools/mastery-fold/laesemodel.mjs";
import { tilLæsemodelKatalog, fastfrysKobling, STEPS } from "../../tools/mastery-fold/l2-katalog.mjs";
import { vurdérPilot, PILOTMOTOR, PILOTKERNE_VERSION } from "../../tools/mastery-fold/pilotkerne.mjs";
import { PILOTPROFIL, PARAMETER_SHA256 } from "../../tools/mastery-fold/pilotprofil-0.1.0.mjs";
import { attempt as a, input, at, run, PILOT, DAY } from "./support/contract.mjs";
import { cases } from "./support/cases.mjs";
import { extraCases } from "./support/cases-fase04.mjs";
import { caseList as cases05 } from "./support/cases-fase05.mjs";
import { caseList as cases06 } from "./support/cases-fase06.mjs";

const MAPPE = new URL("../../tools/mastery-fold/", import.meta.url);
const exposure = (d, h) => ({ at: at(d, h), source: "app", content_version: "v1" });
const inp = (atts, x = {}) => input(atts, { exposures: [exposure(0, 0)], ...x });
const dayOneStærk = () => [a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }), a("s1", 0, 1), a("s2", 0, 1.2)];
const NU = at(10, 0);
const r5 = (atts, now = NU, x = {}) => run(f050, inp(atts, x), now);
const T = (r) => ({ T1: r.attributes.senest_korrekte_observation, T2: r.attributes.senest_korrekte_evidens, T3: r.attributes.senest_påvist_mestring, alder: r.attributes.evidens_alder_dage });
/** Kontraktens enhed: dage med én decimal, regnet fra T2 og det eksplicitte vurderingstidspunkt. */
const alder = (t2, now) => Math.round(((Date.parse(now) - Date.parse(t2)) / DAY) * 10) / 10;

// =================================================================================================== motoren 0.5.0
test("F10-M-1 motor 0.5.0 er en ny fil; 0.3.0 og 0.4.0 er uændrede og stadig registrerede", () => {
  assert.equal(V050, "mastery-fold-0.5.0");
  assert.equal(TIDSKONTRAKT_VERSION, "fold-tidskontrakt-0.3.0");
  assert.deepEqual(Object.keys(MOTORER).sort(), ["mastery-fold-0.3.0", "mastery-fold-0.4.0", "mastery-fold-0.5.0"]);
  assert.equal(MOTORER["mastery-fold-0.3.0"].kode_sha256, KODE.motor_kode_sha256);
  assert.equal(MOTORER["mastery-fold-0.4.0"].kode_sha256, "97be22ba700443cbfe778796bbb4acaa6d9cd12eea4ff053299685e2ee5cdc1e", "0.4.0 som committet i K8c");
});

test("F10-M-2 den nøjagtige forskel mellem 0.4.0 og 0.5.0: version, T3-variabel, T2-beregning og fire outputfelter", () => {
  const gl = readFileSync(new URL("./fold-0.4.0.mjs", MAPPE), "utf8").split("\n");
  const ny = readFileSync(new URL("./fold-0.5.0.mjs", MAPPE), "utf8").split("\n");
  const kode = (l) => !/^\s*\/\//.test(l) && l.trim() !== "";
  assert.deepEqual(gl.filter((l) => !ny.includes(l)).filter(kode).map((l) => l.trim()), [
    'export const ENGINE_VERSION = "mastery-fold-0.4.0";',
    "senest_korrekte_evidens: latestEvidenceT === null ? null : iso(latestEvidenceT),",
    "evidens_alder_dage: latestEvidenceT === null ? null : round1((nowT - latestEvidenceT) / 86_400_000),",
  ]);
  assert.deepEqual(ny.filter((l) => !gl.includes(l)).filter(kode).map((l) => l.trim()), [
    'export const ENGINE_VERSION = "mastery-fold-0.5.0";',
    "let ruleMasteryT = null; // F10 (0.5.0): T3",
    "if (byRule) ruleMasteryT = t; // F10 (0.5.0)",
    'const supportT = live.filter((r) => r.correct && roles.get(r.id) === "tjek").reduce((m, r) => (m === null || r.t > m ? r.t : m), null);',
    "senest_korrekte_observation: latestEvidenceT === null ? null : iso(latestEvidenceT), // F10 (0.5.0): T1",
    "senest_korrekte_evidens: supportT === null ? null : iso(supportT), // F10 (0.5.0): T2",
    "senest_påvist_mestring: ruleMasteryT === null ? null : iso(ruleMasteryT), // F10 (0.5.0): T3",
    "evidens_alder_dage: supportT === null ? null : round1((nowT - supportT) / 86_400_000), // F10 (0.5.0): fra T2",
  ]);
});

// =================================================================================================== T1 og T2 (DEL 8, 1-8 og 13-14)
test("F10-1 et gyldigt, selvstændigt tjek opdaterer T1 og T2; evidensalderen regnes fra T2", () => {
  const t = T(r5([a("s1", 0, 1)], at(2, 0)));
  assert.equal(t.T1, at(0, 1));
  assert.equal(t.T2, at(0, 1));
  assert.equal(t.alder, alder(at(0, 1), at(2, 0)));
  // Repetition (mode review) er også rollen tjek.
  assert.equal(T(r5([a("s1", 0, 1), a("s3", 3, 1, true, { mode: "review" })])).T2, at(3, 1));
});

test("F10-2 diagnostik efter et tjek opdaterer T1, men ikke T2 (0.4.0 lod diagnostikken gøre evidensen mere aktuel)", () => {
  const h = [a("s1", 0, 1), a("s3", 5, 1, true, { mode: "diagnostic" })];
  const t = T(r5(h));
  assert.equal(t.T1, at(5, 1));
  assert.equal(t.T2, at(0, 1));
  assert.equal(t.alder, alder(at(0, 1), NU));
  const gammel = run(f040, inp(h), NU).attributes;
  assert.equal(gammel.senest_korrekte_evidens, at(5, 1), "0.4.0 (F10-fejlen): diagnostikken flyttede tidspunktet");
});

test("F10-3/13 ren diagnostik giver T2 = null og evidensalder null (ikke 0); intet svar giver alle tidsfelter null", () => {
  const r = r5([a("s1", 0, 1, true, { mode: "diagnostic" }), a("s2", 0, 1.2, true, { mode: "diagnostic" })]);
  assert.equal(r.state, "formodet_kendt", "diagnostikkens legitime rolle er uændret");
  assert.deepEqual(T(r), { T1: at(0, 1.2), T2: null, T3: null, alder: null });
  assert.deepEqual(T(r5([])), { T1: null, T2: null, T3: null, alder: null });
  // Kun øvelse: ingen mestringsunderstøttende evidens.
  assert.equal(T(r5([a("s1", 0, 1, true, { mode: "practice" })])).T2, null);
});

test("F10-4/5/7/8 afledt, assisteret, ugyldig, fremtidig og samme opgave opdaterer hverken T1 eller T2", () => {
  const base = [a("s1", 0, 1)];
  const varianter = {
    afledt: a("s2", 3, 1, true, { derived: true }),
    quiz_v1: a("s2", 3, 1, true, { mode: "quiz_v1" }),
    assisteret: a("s2", 3, 1, true, { hints_used: 1 }),
    ugyldig: a("s2", 3, 1, true, { item_valid: false }),
    delvis: a("s2", 3, 1, "partial"),
    fremtidig: a("s2", 20, 1),
    samme_opgave: a("s1", 3, 1),
  };
  for (const [navn, x] of Object.entries(varianter)) {
    const t = T(r5([...base, x]));
    assert.equal(t.T2, at(0, 1), navn);
    assert.equal(t.T1, at(0, 1), navn);
  }
});

test("F10-6 ukendt hjælp (hints_used null) udelukker observationen; på pilotvejen følges K8a/K8b", () => {
  assert.equal(T(r5([a("s1", 0, 1), a("s2", 3, 1, true, { hints_used: null })])).T2, at(0, 1));
});

test("F10-7 tilbagevirkende rettelse og tvetydighedsmarkering: kun den viden, der er kendt ved vurderingstidspunktet", () => {
  const h = [a("s1", 0, 1), a("s2", 3, 1)];
  const flag = { item_flag_changes: [{ question_hash: "hash-s2", ambiguous: true, at: at(5, 0) }] };
  assert.equal(T(r5(h, NU, flag)).T2, at(0, 1), "markeret tvetydig ved NU: ingen uberettiget aktualitet");
  assert.equal(T(r5(h, at(4, 0), flag)).T2, at(3, 1), "historisk genskabelse før markeringen");
  const fejl = [a("s1", 0, 1), a("s2", 3, 1, false)];
  const ret = { grading_corrections: [{ attempt_id: "s2@3+1", outcome: "correct", at: at(5, 0) }] };
  assert.equal(T(r5(fejl, at(4, 0), ret)).T2, at(0, 1), "rettelsen er ikke kendt endnu");
  assert.equal(T(r5(fejl, NU, ret)).T2, at(3, 1), "godkendt rettelse: som hvis svaret var rigtigt fra start");
  const nedgrad = { grading_corrections: [{ attempt_id: "s2@3+1", outcome: "incorrect", at: at(5, 0) }] };
  assert.equal(T(r5(h, NU, nedgrad)).T2, at(0, 1));
});

test("F10-8 fremtidige observationer påvirker ikke en historisk vurdering", () => {
  const h = [a("s1", 0, 1), a("s2", 3, 1), a("s3", 8, 1)];
  assert.deepEqual(T(r5(h, at(5, 0))), T(r5(h.slice(0, 2), at(5, 0))));
  assert.equal(T(r5(h, at(5, 0))).T2, at(3, 1));
});

test("F10-14 anvendelse: mode application giver T1 (og transfer), ikke T2; evidenstypen anvendelse stillet som tjek giver T2", () => {
  const h = [...dayOneStærk(), a("s3", 1, 1), a("a1", 4, 1, true, { mode: "application" })];
  const r = r5(h);
  assert.equal(r.attributes.transfer_påvist, "nær");
  assert.equal(T(r).T1, at(4, 1));
  assert.equal(T(r).T2, at(1, 1));
  const somTjek = r5([...dayOneStærk(), a("s3", 1, 1), a("a1", 4, 1, true, { mode: "check" })]);
  assert.equal(T(somTjek).T2, at(4, 1), "kategorinavnet udelukker ikke; rollen afgør");
});

// =================================================================================================== T3 (DEL 8, 9-12)
test("F10-9/10 første gyldige mestring sætter T3; et korrekt svar under mestret omskriver den ikke", () => {
  const m = [...dayOneStærk(), a("s3", 1, 1)];
  assert.equal(T(r5(m)).T3, at(1, 1));
  const r = r5([...m, a("s5", 3, 1)]);
  assert.equal(r.state, "mestret");
  assert.equal(T(r).T3, at(1, 1));
  assert.equal(T(r).T2, at(3, 1));
});

test("F10-11 genvundet mestring efter genopfrisk sætter T3 til genvindingen; tabt mestring bevarer T3", () => {
  const m = [...dayOneStærk(), a("s3", 1, 1)];
  const genvundet = r5([...m, a("m5", 3, 1, false), a("s5", 4, 1)]);
  assert.deepEqual(genvundet.transitions.slice(-2).map((t) => t.to), ["genopfrisk", "mestret"]);
  assert.equal(T(genvundet).T3, at(4, 1));
  const igen = r5([...m, a("m5", 3, 1, false)]);
  assert.equal(igen.state, "genopfrisk");
  assert.equal(T(igen).T3, at(1, 1), "historisk mestring slettes ikke af genopfrisk");
  const tabt = r5([...m, a("m5", 3, 1, false), a("m6", 4, 1, false), a("m3", 5, 1, false)]);
  assert.equal(tabt.state, "øver");
  assert.equal(tabt.attributes.tidligere_mestret, true);
  assert.equal(T(tabt).T3, at(1, 1));
  // Evidensens alder sletter heller ikke historisk mestring.
  assert.equal(T(r5(m, at(400, 0))).T3, at(1, 1));
});

test("F10-12 ingen påvist mestring giver T3 = null (også F02-blokeret mestring og lærervurdering)", () => {
  const svagB = [a("m1", 0, 0.2, false, { mode: "practice" }), a("s1", 0, 1), a("m2", 0, 1.2), a("s3", 1, 1)];
  const r = r5(svagB);
  assert.equal(r.state, "klaret_i_dag");
  assert.equal(T(r).T3, null);
  assert.equal(T(r).T2, at(1, 1));
  const lærer = r5([a("s1", 0, 1)], NU, { teacher_judgements: [{ at: at(1, 0), state: "mestret", reason: "SYNTETISK" }] });
  assert.equal(lærer.state, "mestret");
  assert.equal(T(lærer).T3, null, "lærervurdering er ikke regelbaseret påvist mestring (H4)");
});

// =================================================================================================== historisk genskabelse (DEL 8, 15)
test("F10-15 genskabelse med 0.3.0 og 0.4.0 er uændret: gammel feltbetydning og ingen nye felter", () => {
  const h = [a("s1", 0, 1), a("s3", 5, 1, true, { mode: "diagnostic" })];
  for (const f of [f030, f040]) {
    const at4 = run(f, inp(h), NU).attributes;
    assert.equal(at4.senest_korrekte_evidens, at(5, 1));
    assert.equal(at4.evidens_alder_dage, alder(at(5, 1), NU));
    assert.ok(!("senest_korrekte_observation" in at4) && !("senest_påvist_mestring" in at4));
  }
  const kilde = { tilstand: "udvikling", svarlog: [], instanser: {}, runder: {}, hintlog: [], eksponeringer: [] };
  assert.equal(læs(kilde, PILOT, NU, { motor: V040 }).motor, V040);
  assert.equal(læs(kilde, PILOT, NU).motor, "mastery-fold-0.3.0");
});

// =================================================================================================== sammenligning 0.4.0 / 0.5.0 (DEL 9)
test("F10-S-1 0.4.0 mod 0.5.0 på alle eksisterende tilfælde: kun tidsfelter og evidensalder afviger; ingen faglig beslutning", () => {
  const J = JSON.stringify;
  // Tilfældene bruges kun som inputkilde. Deres egne påstande gælder den historiske motor 0.3.0; folden returnerer
  // derfor 0.3.0's resultat til tilfældet, så alle dets kald gennemløbes. Sammenligningen 0.4.0/0.5.0 sker før og
  // bruger begge motorers faktiske output; intet output erstattes i sammenligningen.
  const kat = { kald: 0, ens: 0, kun_T2_og_alder: 0 };
  const andet = [];
  for (const [liste, cs] of [["cases", cases], ["fase04", extraCases], ["fase05", cases05], ["fase06", cases06]]) for (const c of cs) {
    const f = (i, p, now) => {
      const r4 = f040(i, p, now), r5x = f050(i, p, now);
      const r3 = f030(i, p, now);
      kat.kald++;
      if (r4?.error || r5x?.error) { assert.deepEqual(r5x, r4); return r3; }
      assert.equal(r5x.engine_version, V050);
      const { senest_korrekte_evidens: e4, evidens_alder_dage: a4, ...rest4 } = r4.attributes;
      const { senest_korrekte_observation: t1, senest_korrekte_evidens: t2, senest_påvist_mestring: t3, evidens_alder_dage: a5, ...rest5 } = r5x.attributes;
      // Alle faglige beslutninger og øvrige felter er identiske.
      if (J({ ...r4, engine_version: 0, attributes: rest4 }) !== J({ ...r5x, engine_version: 0, attributes: rest5 })) andet.push(`${liste}:${c.id}`);
      // T1 er 0.4.0's tidspunkt (samme beregning, nyt navn).
      assert.equal(t1, e4, `${liste}:${c.id}: T1`);
      // T2 er højst T1; evidensalderen følger T2 (null ved null).
      assert.ok(t2 === null || (t1 !== null && Date.parse(t2) <= Date.parse(t1)), `${liste}:${c.id}: T2 > T1`);
      assert.equal(a5, t2 === null ? null : alder(t2, now), `${liste}:${c.id}: alder`);
      // T3 er en faktisk overgang til mestret (eller null uden en sådan).
      if (t3 !== null) assert.ok(r5x.transitions.some((t) => t.to === "mestret" && t.at === t3), `${liste}:${c.id}: T3`);
      if (!r5x.transitions.some((t) => t.to === "mestret")) assert.equal(t3, null);
      if (t2 === e4) kat.ens++; else kat.kun_T2_og_alder++;
      return r3;
    };
    try { c.fn(f); } catch (e) { if (c.basis !== "åben") throw e; }
  }
  assert.deepEqual(andet, [], "faglige forskelle uden for F10-mandatet");
  assert.ok(kat.ens > 0 && kat.kun_T2_og_alder > 0);
});

// =================================================================================================== pilotvejen (DEL 7, 11, 16)
const DEMO = JSON.parse(readFileSync(new URL("l2-demo/kildekritik_ophav.json", MAPPE), "utf8"));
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
const S1 = [["id_a1", 0], ["va_a1", 0], ["be_a1", 0], ["be_b1", 1, false], ["re_1", 2], ["re_2", 9], ["re_3", 10]];
const S2 = [["id_a1", 0], ["va_a1", 0], ["be_a1", 0], ["re_1", 2], ["re_2", 9], ["be_b1", 12, false]];
const PNU = at(30, 0);
const kat = () => tilLæsemodelKatalog(DEMO, KM, 1).katalog;
const sidsteTjek = (kilde) => kilde.svarlog.filter((r) => r.was_correct && ["check", "review"].includes(r.mode)).at(-1).answered_at;

test("F10-P-1 pilotvejen er statisk bundet til 0.5.0 med uændrede parametre; tidsfelterne følger den kørte motor", () => {
  assert.equal(PILOTKERNE_VERSION, "pilotkerne-0.3.0");
  assert.equal(PILOTMOTOR, V050);
  assert.equal(PARAMETER_SHA256, "06c9b44b41c8cf1edaa3be4c17bcd3d1b706b650298ad73fa615ff8b2908ae32");
  const kilde = { ...l2Forløb(DEMO, S1), katalog: kat() };
  const v = vurdérPilot({ ...kilde, motor: V040 }, PNU, { motor: V040 }).vurderinger[0];
  assert.equal(v.anvendelig, true);
  assert.equal(v.spor.motor.version, V050);
  assert.equal(v.spor.motor.kode_sha256, MOTORER[V050].kode_sha256);
  const t = T(v.faglig_tilstand);
  assert.equal(t.T2, sidsteTjek(kilde));
  assert.equal(t.alder, alder(t.T2, PNU));
  assert.ok(v.faglig_tilstand.transitions.some((x) => x.to === "mestret" && x.at === t.T3));
});

test("F10-16 anvendelsesgrænsen bevares: en blokeret vurdering har ingen faglig tilstand og dermed ingen evidensalder", () => {
  const kilde = { ...l2Forløb(DEMO, S2), katalog: kat() };
  const rd = `${kilde.svarlog.at(-1).question_instance_id}#1`;
  const uden = { ...kilde, runder: { ...kilde.runder, [rd]: (({ hjælp_registrering, ...x }) => x)(kilde.runder[rd]) } };
  const v = vurdérPilot(uden, PNU).vurderinger[0];
  assert.equal(v.anvendelig, false);
  assert.ok(v.blokeringer.some((b) => b.kode === "negativ_evidens_hjælp_ukendt"));
  assert.equal(v.faglig_tilstand, null);
  assert.equal(JSON.stringify(v).includes("evidens_alder_dage"), false, "ingen tilsyneladende godkendt evidensalder");
  // Uverificeret katalog: blokeret før motoren.
  const u = vurdérPilot({ ...l2Forløb(DEMO, S1), katalog: structuredClone(kat()) }, PNU);
  assert.equal(u.motor_kørt, false);
  assert.equal(JSON.stringify(u).includes("evidens_alder_dage"), false);
});

test("F10-6/7 pilot: ukendt hjælp på et korrekt svar og en tilbagetrukket opgaveversion giver ingen uberettiget aktualitet", () => {
  const kilde = { ...l2Forløb(DEMO, S1), katalog: kat() };
  const rd = `${kilde.svarlog.at(-1).question_instance_id}#1`;
  const uden = { ...kilde, runder: { ...kilde.runder, [rd]: (({ hjælp_registrering, ...x }) => x)(kilde.runder[rd]) } };
  const v = vurdérPilot(uden, PNU).vurderinger[0];
  assert.equal(v.anvendelig, true);
  assert.ok(Date.parse(T(v.faglig_tilstand).T2) < Date.parse(kilde.svarlog.at(-1).answered_at), "det sidste svar (ukendt hjælp) giver ikke aktualitet");
  // Opgaveversionen for det sidste svar trækkes tilbage (L2, dateret før vurderingen).
  const k = structuredClone(DEMO);
  const ov = k.opgaver.find((o) => o.question_id === "re_3").versioner[0];
  ov.status = "tilbagetrukket"; ov.tilbagetrækning = { årsag: "SYNTETISK", at: at(20, 0) };
  const w = vurdérPilot({ ...l2Forløb(DEMO, S1), katalog: tilLæsemodelKatalog(k, KM, 1).katalog }, PNU).vurderinger[0];
  assert.equal(w.anvendelig, true);
  assert.ok(Date.parse(T(w.faglig_tilstand).T2) < Date.parse(kilde.svarlog.at(-1).answered_at), "tilbagetrukket evidens giver ikke aktualitet");
});
