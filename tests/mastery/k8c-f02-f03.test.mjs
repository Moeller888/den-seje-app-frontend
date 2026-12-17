// K8c: regressionstests for F02 (stærk, selvstændig evidens pr. kritisk delkompetence, motor mastery-fold-0.4.0),
// F03 (eksplicit og dateret godkendt faglig versionskompatibilitet, l2-katalog-0.5.0), det kontrollerede motorvalg
// (fold-tidskontrakt-0.2.0, laesemodel-0.6.0) og pilotvejens binding til motoren 0.4.0 (pilotkerne-0.2.0).
// KUN SYNTETISK. Forventningerne er begrundet uafhængigt af implementeringen:
// - F02 (ejerordre K8c, DEL 3): før mestring skal HVER kritisk delkompetence have mindst én gyldig, selvstændig, stærk og
//   korrekt observation i den mestringsbærende mængde. Kravet er nødvendigt, ikke tilstrækkeligt: alle øvrige krav består.
//   Afledt, assisteret, ugyldig, fremtidig, øvelses-, anvendelses- eller ikke-talt evidens opfylder det ikke.
// - Manglende stærk evidens er manglende dokumentation, ikke manglende kompetence: ingen ny tilstand, ingen negativ
//   evidens, eleven forbliver i den tilstand, den øvrige evidens giver (fx klaret_i_dag).
// - Motoren 0.3.0 (fold.mjs) er fastlåst og bevarer sine gamle forventninger (de eksisterende kontrakttests). Motoren 0.4.0
//   har versionsspecifikke forventninger her.
//   node --test tests/mastery/k8c-f02-f03.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { foldMastery as f030, ENGINE_VERSION as V030 } from "../../tools/mastery-fold/fold.mjs";
import { foldMastery as f040, ENGINE_VERSION as V040 } from "../../tools/mastery-fold/fold-0.4.0.mjs";
// F10: pilotvejen er nu bundet til motoren 0.5.0, som bevarer F02 uændret (kun tidsfelterne er ændret).
import { ENGINE_VERSION as V050 } from "../../tools/mastery-fold/fold-0.5.0.mjs";
import { foldMasteryMedTidskontrakt, MOTORER, STANDARDMOTOR, kendtMotor, TIDSKONTRAKT_VERSION } from "../../tools/mastery-fold/fold-tidskontrakt.mjs";
import { læs, sha, KODE } from "../../tools/mastery-fold/laesemodel.mjs";
import { validérKatalog, arv, tilLæsemodelKatalog, fastfrysKobling, l2Grundlag, STEPS, L2_VERSION } from "../../tools/mastery-fold/l2-katalog.mjs";
import { vurdérPilot, PILOTMOTOR, PILOTKONTRAKT, PILOTKERNE_VERSION } from "../../tools/mastery-fold/pilotkerne.mjs";
import { PILOTPROFIL, PARAMETER_SHA256 } from "../../tools/mastery-fold/pilotprofil-0.1.0.mjs";
import { attempt as a, input, at, run, PILOT, DAY, HOUR } from "./support/contract.mjs";
import { cases } from "./support/cases.mjs";
import { extraCases } from "./support/cases-fase04.mjs";
import { caseList as cases05 } from "./support/cases-fase05.mjs";
import { caseList as cases06 } from "./support/cases-fase06.mjs";

const MAPPE = new URL("../../tools/mastery-fold/", import.meta.url);
const filSha = (fil) => createHash("sha256").update(readFileSync(new URL(fil, MAPPE))).digest("hex");

// ------------------------------------------------------------------------------------------- fixtures (som cases.mjs)
const exposure = (d, h) => ({ at: at(d, h), source: "app", content_version: "v1" });
const inp = (atts, x = {}) => input(atts, { exposures: [exposure(0, 0)], ...x });
/** Dag 0 som i kontraktsuiten: A dækkes stærkt (s1), B KUN svagt (m2, gætteloft 0,5); s4 (B, stærk) er øvelse. */
const dayOne = () => [a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }), a("s1", 0, 1), a("m2", 0, 1.2)];
/** Dag 0 med stærk B: s2 (B, stærk) i stedet for m2. */
const dayOneStærk = () => [a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }), a("s1", 0, 1), a("s2", 0, 1.2)];
const NU = at(10, 0);
const begge = (atts, now = NU, x = {}) => [run(f030, inp(atts, x), now), run(f040, inp(atts, x), now)];
const overgange = (r) => r.transitions.map((t) => `${t.from}>${t.to}@${t.at}`);
const uden = (r) => { const { engine_version, ...x } = r; const { delmål_uden_stærk_evidens, ...attr } = x.attributes; return { ...x, attributes: attr }; };
/** Ens bortset fra motorversion og det nye, beskrivende F02-attribut (og evt. utilstrækkelighedsårsager). */
const ens = (r3, r4, msg) => assert.deepEqual(uden(r4), uden(r3), msg);
/** Et C-delmål (tredje kritiske delkompetence) med eget gætteloft. */
const cAtt = (q, day, hour, g, ok = true, x = {}) => a("s5", day, hour, ok, { subgoal_id: "C", guess_ceiling_partial: g, evidence_kind: g <= 0.05 ? "genkaldelse" : "genkendelse", form: g <= 0.05 ? "kort_svar" : "mc", question_id: `q-${q}`, question_hash: `hash-${q}`, attempt_id: `${q}@${day}+${hour}`, ...x });
const ABC = { objective_id: "test_maal", critical_subgoals: ["A", "B", "C"], mapping_version: "v1" };

// =================================================================================================== motoren 0.4.0
test("K8c-M-1 motorversioner: 0.3.0 er fastlåst og uændret; 0.4.0 er en ny, separat fil", () => {
  assert.equal(V030, "mastery-fold-0.3.0");
  assert.equal(V040, "mastery-fold-0.4.0");
  // Låst hash for fold.mjs (fastlåsning fase 0.6 / K7): uændret.
  assert.equal(filSha("./fold.mjs"), KODE.motor_kode_sha256);
  assert.equal(MOTORER[V030].kode_sha256, filSha("./fold.mjs"));
  assert.equal(MOTORER[V040].kode_sha256, filSha("./fold-0.4.0.mjs"));
  assert.notEqual(MOTORER[V030].kode_sha256, MOTORER[V040].kode_sha256);
});

test("K8c-M-2 den nøjagtige forskel mellem 0.3.0 og 0.4.0: kun versionen, F02-kravet, F02-utilstrækkelighed og ét attribut", () => {
  const gl = readFileSync(new URL("./fold.mjs", MAPPE), "utf8").split("\n");
  const ny = readFileSync(new URL("./fold-0.4.0.mjs", MAPPE), "utf8").split("\n");
  const fjernet = gl.filter((l) => !ny.includes(l));
  const tilføjet = ny.filter((l) => !gl.includes(l)).filter((l) => !/^\s*\/\//.test(l)); // kodelinjer (ikke kommentarer)
  assert.deepEqual(fjernet, ['export const ENGINE_VERSION = "mastery-fold-0.3.0";']);
  assert.deepEqual(tilføjet.map((l) => l.trim()), [
    'export const ENGINE_VERSION = "mastery-fold-0.4.0";',
    "if (!critical.every((s) => list.some((r) => r.subgoal === s && r.strong))) return false;",
    'const relevantForF02 = state === "mestret" && masteryByRule ? counted',
    ': state === "klaret_i_dag" || state === "formodet_kendt" ? [...baseMap().values(), ...delayed] : validCorrect;',
    "const udenStærk = critical.filter((s) => !relevantForF02.some((r) => r.subgoal === s && r.strong));",
    'else if (udenStærk.length) insufficiency.push("mangler_dækning"); // F02 (0.4.0): kun svagt dækket',
    "delmål_uden_stærk_evidens: udenStærk, // F02 (0.4.0)",
  ]);
});

// =================================================================================================== F02: K7's seks kontrakttilfælde
test("K8c-F02-K1 alle kritiske delkompetencer stærkt dækket: mestret i begge motorer, identisk historik", () => {
  const [r3, r4] = begge([...dayOneStærk(), a("s3", 1, 1)]);
  assert.equal(r4.state, "mestret");
  ens(r3, r4);
  assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, []);
});

test("K8c-F02-K2 B kun svagt dækket (MC 0,5): 0.3.0 mestrer; 0.4.0 ikke; ingen mestringstid, plan, historik eller høj sikkerhed", () => {
  const h = [...dayOne(), a("s3", 1, 1)];
  const [r3, r4] = begge(h);
  assert.equal(r3.state, "mestret", "forudsætning: den gamle motor mestrer (F02-fejlen)");
  assert.equal(r4.state, "klaret_i_dag");
  // Mellemtilstande: samme forløb indtil mestringsovergangen, som 0.4.0 ikke foretager.
  assert.deepEqual(overgange(r4), overgange(r3).slice(0, -1));
  assert.equal(r3.transitions.at(-1).to, "mestret");
  assert.ok(!r4.transitions.some((t) => t.to === "mestret"));
  assert.equal(r4.attributes.tidligere_mestret, false);
  assert.equal(r3.attributes.tidligere_mestret, true);
  // Ingen repetitionsplan: næste tjek er det forsinkede tjek (P_DELAY efter seneste svar), ikke et repetitionsinterval.
  assert.equal(r3.next_due, new Date(Date.parse(at(1, 1)) + 7 * DAY).toISOString());
  assert.equal(r4.next_due, new Date(Date.parse(at(1, 1)) + PILOT.P_DELAY).toISOString());
  assert.notEqual(r4.confidence, "høj");
  // counted_evidence er i klaret_i_dag den mængde, det næste forsinkede tjek vurderes på (motorens eksisterende
  // semantik), ikke en mestringsbærende mængde: tilstanden er ikke mestret, og intet er talt som mestring.
  assert.deepEqual(r4.counted_evidence, ["s1@0+1", "m2@0+1.2", "s3@1+1"]);
  assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, ["B"]);
  assert.ok(r4.insufficiency.includes("mangler_dækning"), "manglende dokumentation, ikke negativ evidens");
  assert.ok(r4.insufficiency.includes("mangler_forsinkelse"));
});

test("K8c-F02-K3 B mangler helt: uændret (klaret_i_dag + mangler_dækning i begge motorer)", () => {
  const [r3, r4] = begge([a("s1", 0, 1), a("s3", 0, 1.2), a("s5", 1, 1)]);
  assert.equal(r3.state, "klaret_i_dag");
  ens(r3, r4);
  assert.ok(r4.insufficiency.includes("mangler_dækning"));
  assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, ["B"]);
});

test("K8c-F02-K4 B stærkt rigtigt og senere stærkt forkert: genopfrisk, uændret", () => {
  const [r3, r4] = begge([...dayOneStærk(), a("s3", 1, 1), a("s6", 3, 1, false)]);
  assert.equal(r3.state, "genopfrisk");
  ens(r3, r4);
});

test("K8c-F02-K5 B dækket af én variantgruppe: mestret, uændret (variantgruppen tælles én gang)", () => {
  const vg = { variant_group: "vB" };
  const [r3, r4] = begge([a("m1", 0, 0.2, false, { mode: "practice" }), a("s1", 0, 1), a("s2", 0, 1.2, true, vg), a("s4", 0, 1.3, true, vg), a("s3", 1, 1)]);
  assert.equal(r4.state, "mestret");
  ens(r3, r4);
  assert.ok(r4.excluded.some((e) => e.attempt_id === "s4@0+1.3" && e.code === "samme_opgave"));
});

test("K8c-F02-K6 B kun afledt eller kun assisteret: uændret, ikke mestret (afledt og assisteret bærer aldrig mestring)", () => {
  for (const b of [a("s2", 0, 1.1, true, { derived: true }), a("s2", 0, 0.9, true, { hints_used: 1 })]) {
    const [r3, r4] = begge([a("m1", 0, 0.2, false, { mode: "practice" }), b, a("s1", 0, 1), a("s3", 0, 1.2), a("s5", 1, 1)].sort((x, y) => x.answered_at.localeCompare(y.answered_at)));
    assert.notEqual(r3.state, "mestret");
    ens(r3, r4);
  }
});

// =================================================================================================== F02: de tolv tilfælde i DEL 6
test("K8c-F02-1..3 alle stærke / kun svage / manglende: se K1-K3; svag A og svag B giver begge delmål uden stærk evidens", () => {
  const [, r4] = begge([a("m1", 0, 1), a("m2", 0, 1.2), a("m3", 1, 1)]);
  assert.notEqual(r4.state, "mestret");
  assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, ["A", "B"]);
});

test("K8c-F02-4..6 stærk B, der er afledt, assisteret, ugyldig, tvetydig, delvis eller fremtidig, opfylder ikke F02", () => {
  const varianter = {
    afledt: [a("s2", 0, 1.3, true, { derived: true })],
    assisteret: [a("s2", 0, 0.9, true, { hints_used: 2 })],
    ugyldig: [a("s2", 0, 1.3, true, { item_valid: false })],
    fremtidig: [a("s2", 20, 1)],
  };
  for (const [navn, ekstra] of Object.entries(varianter)) {
    const h = [...dayOne(), ...ekstra, a("s3", 1, 1)].sort((x, y) => x.answered_at.localeCompare(y.answered_at));
    const [r3, r4] = begge(h);
    assert.equal(r3.state, "mestret", `${navn}: forudsætning (0.3.0 mestrer på svag B)`);
    assert.equal(r4.state, "klaret_i_dag", navn);
    assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, ["B"], navn);
  }
  // Tvetydig opgave (markering før `now`) og delvis bedømmelse (rettelse) udelukker også den stærke B.
  const h = [...dayOne(), a("s2", 0, 1.3), a("s3", 1, 1)];
  const tvetydig = run(f040, inp(h, { item_flag_changes: [{ question_hash: "hash-s2", ambiguous: true, at: at(2, 0) }] }), NU);
  const delvis = run(f040, inp(h, { grading_corrections: [{ attempt_id: "s2@0+1.3", outcome: "partial", at: at(2, 0) }] }), NU);
  assert.equal(run(f040, inp(h), NU).state, "mestret", "kontrol: med gyldig stærk B mestrer 0.4.0");
  assert.equal(tvetydig.state, "klaret_i_dag");
  assert.equal(delvis.state, "klaret_i_dag");
});

test("K8c-F02-7 samme variantgruppe: et andet svar i gruppen er ikke en ny, selvstændig observation", () => {
  // B's eneste stærke observation er s2 (gruppe vB) i basismængden; s4 i samme gruppe kan ikke genbruges som forsinket tjek.
  const vg = { variant_group: "vB" };
  const h = [a("s1", 0, 1), a("s2", 0, 1.2, true, vg), a("s4", 9, 1, true, vg)];
  const r4 = run(f040, inp(h), NU);
  assert.equal(r4.state, "klaret_i_dag", "gruppen er allerede brugt; intet nyt forsinket tjek");
  // Med en stærk B i en ANDEN gruppe som forsinket tjek mestres målet.
  assert.equal(run(f040, inp([a("s1", 0, 1), a("s2", 0, 1.2, true, vg), a("s4", 9, 1, true, { variant_group: "vB2" })]), NU).state, "mestret");
});

test("K8c-F02-8 stærk B uden for den relevante mængde (øvelse, anvendelse, brudt række) opfylder ikke F02", () => {
  // Øvelse: dayOne har allerede s4 (B, stærk) som øvelse.
  const [r3, r4] = begge([...dayOne(), a("s3", 1, 1)]);
  assert.equal(r3.state, "mestret");
  assert.notEqual(r4.state, "mestret");
  // Anvendelse: a1 (B, gætteloft 0,02) bærer kun transfer, aldrig mestring.
  const [a3, a4] = begge([...dayOne(), a("a1", 0, 1.3, true, { mode: "application" }), a("s3", 1, 1)]);
  assert.equal(a3.state, "mestret");
  assert.equal(a4.state, "klaret_i_dag");
  // Brudt række: s2 (B, stærk) før en fejl, der nulstiller rækken; basismængden er {s1, m2}.
  const [b3, b4] = begge([a("m1", 0, 0.2, false, { mode: "practice" }), a("s2", 0, 0.5), a("m3", 0, 0.6, false), a("s1", 0, 1), a("m2", 0, 1.2), a("s3", 1, 1)]);
  assert.equal(b3.state, "mestret");
  assert.equal(b4.state, "klaret_i_dag");
  assert.deepEqual(b4.attributes.delmål_uden_stærk_evidens, ["B"]);
});

test("K8c-F02-9 et senere forkert svar efter en uberettiget mestring i 0.3.0: ingen genopfrisk og ingen tidligere mestring i 0.4.0", () => {
  const [r3, r4] = begge([...dayOne(), a("s3", 1, 1), a("s5", 3, 1, false)]);
  assert.deepEqual(r3.transitions.slice(-2).map((t) => t.to), ["mestret", "genopfrisk"]);
  assert.equal(r3.attributes.tidligere_mestret, true);
  assert.equal(r4.state, "øver", "fejlen i klaret_i_dag sender tilbage til øver (eksisterende regel)");
  assert.equal(r4.attributes.tidligere_mestret, false);
  assert.ok(!r4.transitions.some((t) => t.to === "mestret" || t.to === "genopfrisk"));
  assert.deepEqual(overgange(r4).slice(0, -1), overgange(r3).slice(0, -2));
});

test("K8c-F02-10 legitim mestring, genopfrisk og genvundet mestring: identisk i begge motorer; den bærende mængde har stærk evidens pr. delmål", () => {
  const h = [...dayOneStærk(), a("s3", 1, 1), a("m5", 3, 1, false), a("s5", 4, 1)];
  const [r3, r4] = begge(h);
  assert.deepEqual(r4.transitions.slice(-3).map((t) => t.to), ["mestret", "genopfrisk", "mestret"]);
  ens(r3, r4);
  assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, []);
  const ids = new Set(r4.counted_evidence);
  assert.ok(ids.has("s2@0+1.2") && ids.has("s1@0+1"), "den oprindeligt validerede stærke evidens bærer stadig");
});

test("K8c-F02-11 gyldige rettelser: en rettelse, der fjerner den eneste stærke B, fjerner mestringen med tilbagevirkende kraft; en opgradering giver den", () => {
  const h = [...dayOne(), a("s2", 0, 1.3), a("s3", 1, 1), a("m5", 3, 1, false), a("s5", 4, 1)];
  const ret = { grading_corrections: [{ attempt_id: "s2@0+1.3", outcome: "partial", at: at(6, 0) }] };
  // Uden rettelse: legitim mestring, genopfrisk, genvundet mestring.
  assert.deepEqual(run(f040, inp(h), NU).transitions.slice(-3).map((t) => t.to), ["mestret", "genopfrisk", "mestret"]);
  // Med rettelsen (kendt ved NU): s2 er ikke længere gyldig evidens. 0.3.0 mestrer stadig (på svag B); 0.4.0 har aldrig
  // haft en berettiget mestring og genvinder derfor heller ingen via genopfrisk.
  const [r3, r4] = begge(h, NU, ret);
  assert.equal(r3.state, "mestret");
  assert.ok(!r4.transitions.some((t) => t.to === "mestret"), "genopfrisk→mestret kan ikke bygge på ugyldiggjort evidens");
  // Historisk genskabelse FØR rettelsen var kendt: mestret som før.
  assert.equal(run(f040, inp(h, ret), at(5, 0)).state, "mestret");
  // Opgradering: s2 var forkert (fejl i klaret_i_dag → øver); rettet til korrekt → mestret.
  const h2 = [...dayOne(), a("s2", 0, 1.3, false), a("s3", 1, 1)];
  assert.notEqual(run(f040, inp(h2), NU).state, "mestret");
  assert.equal(run(f040, inp(h2, { grading_corrections: [{ attempt_id: "s2@0+1.3", outcome: "correct", at: at(2, 0) }] }), NU).state, "mestret");
});

test("K8c-F02-12 flere kritiske delkompetencer: hver for sig; mestring udskydes til det sidste delmål er stærkt dækket", () => {
  const h = [a("s1", 0, 1), a("s2", 0, 1.1), cAtt("mc1", 0, 1.2, 0.5), a("s3", 1, 1)];
  const [r3, r4] = begge(h, NU, { objective: ABC });
  assert.equal(r3.state, "mestret");
  assert.equal(r4.state, "klaret_i_dag");
  assert.deepEqual(r4.attributes.delmål_uden_stærk_evidens, ["C"]);
  const [, kunA] = begge([a("s1", 0, 1), a("m2", 0, 1.1), cAtt("mc1", 0, 1.2, 0.5), a("s3", 1, 1)], NU, { objective: ABC });
  assert.deepEqual(kunA.attributes.delmål_uden_stærk_evidens, ["B", "C"]);
  // Et stærkt C-tjek senere (forsinket) giver mestring på dette tidspunkt, ikke tidligere.
  const [m3, m4] = begge([...h, cAtt("sc1", 2, 1, 0.01)], NU, { objective: ABC });
  assert.equal(m4.state, "mestret");
  assert.equal(m4.transitions.at(-1).at, at(2, 1));
  assert.equal(m3.transitions.find((t) => t.to === "mestret").at, at(1, 1));
});

// =================================================================================================== F02: alle regelbaserede veje (DEL 4)
test("K8c-F02-V1 første mestring udskydes, ikke annulleres: når den stærke B kommer som forsinket tjek, mestres målet da", () => {
  const h = [...dayOne(), a("s3", 1, 1), a("s2", 2, 1)];
  const [r3, r4] = begge(h);
  assert.equal(r3.transitions.find((t) => t.to === "mestret").at, at(1, 1));
  assert.equal(r4.transitions.find((t) => t.to === "mestret").at, at(2, 1));
  assert.deepEqual(r4.counted_evidence, ["s1@0+1", "m2@0+1.2", "s3@1+1", "s2@2+1"]);
  // Repetitionsplanen regnes fra den berettigede mestring.
  assert.equal(r4.next_due, new Date(Date.parse(at(2, 1)) + 7 * DAY).toISOString());
});

test("K8c-F02-V2 efter diagnostik: diagnostikken har sin hidtidige rolle (basismængde via formodet_kendt), ingen ny", () => {
  const diag = (q, h) => a(q, 0, h, true, { mode: "diagnostic" });
  const [r3, r4] = begge([diag("s1", 1), diag("m2", 1.2), a("s3", 1, 1)]);
  assert.equal(r3.state, "mestret");
  assert.equal(r4.state, "formodet_kendt", "svag diagnostisk B opfylder ikke F02");
  // Stærk diagnostisk B indgik allerede i 0.3.0's mestringsbærende mængde; 0.4.0 er identisk.
  const [s3, s4] = begge([diag("s1", 1), diag("s2", 1.2), a("s3", 1, 1)]);
  assert.equal(s4.state, "mestret");
  ens(s3, s4);
  assert.ok(s3.counted_evidence.includes("s2@0+1.2"));
});

test("K8c-F02-V3 efter forsinket tjek: et stærkt forsinket tjek kan dække B", () => {
  const [r3, r4] = begge([...dayOne(), a("s2", 1, 1)]);
  assert.equal(r4.state, "mestret");
  ens(r3, r4);
});

test("K8c-F02-V4 via anvendelse: anvendelse giver transfer, men aldrig mestring eller F02-dækning", () => {
  const [r3, r4] = begge([...dayOneStærk(), a("s3", 1, 1), a("a1", 2, 1, true, { mode: "application" })]);
  ens(r3, r4);
  assert.equal(r4.attributes.transfer_påvist, "nær");
  assert.ok(!r4.counted_evidence.includes("a1@2+1"));
});

test("K8c-F02-V5 modstridende observationer: stærk B rigtig og forkert i rækken nulstiller som før", () => {
  const [r3, r4] = begge([a("s1", 0, 1), a("s2", 0, 1.1), a("s4", 0, 1.2, false), a("m2", 0, 1.3), a("s3", 0, 1.4), a("s5", 1, 2)]);
  assert.notEqual(r4.state, "mestret", "efter nulstillingen er B kun svagt dækket i rækken (m2)");
  assert.equal(r3.state, "mestret", "forudsætning: 0.3.0 mestrer");
});

test("K8c-F02-V6 lærervurdering: vejen er uændret i motoren og ikke aktiv på pilotvejen (læsemodellen sender ingen lærervurderinger)", () => {
  const tj = { teacher_judgements: [{ at: at(1, 0), state: "mestret", reason: "SYNTETISK" }] };
  const [r3, r4] = begge(dayOne(), NU, tj);
  ens(r3, r4);
  assert.match(readFileSync(new URL("./laesemodel.mjs", MAPPE), "utf8"), /teacher_judgements: \[\],/);
});

// =================================================================================================== motorsammenligning (DEL 13)
// Den versionsspecifikke forventning for 0.4.0 er FASTLÅST efter undersøgelse (k8c-rapport.md §10): 63 tilfælde (B), hvor
// 0.3.0 mestrer på en mængde uden stærk evidens for mindst én kritisk delkompetence, og 0.4.0 enten ikke mestrer eller
// mestrer senere. Hvert B-kald kontrolleres desuden selvstændigt nedenfor (ikke kun ved klassifikationen). C-kald
// afviger kun i utilstrækkelighedsårsager (F02's mangler_dækning). D (uforklaret) skal være tom.
const B_TILFÆLDE = ("cases:S01 cases:S02 cases:S05 cases:S06 cases:S09 cases:S13 cases:S14 cases:S15 cases:S16 cases:S17 cases:S18 cases:S19 cases:S21 "
  + "cases:S23 cases:S24 cases:S26 cases:S32 cases:G01 cases:G05 cases:G06 cases:G07 cases:G08 cases:G14 cases:G15 cases:G18 cases:P01 cases:P02 "
  + "cases:P03 cases:P04 cases:P05 cases:P06 cases:P07 cases:P08 cases:P09 cases:P10 cases:P11 fase04:X03 fase04:X04 fase04:X06 fase04:X07 fase04:X08 "
  + "fase04:X09 fase04:X10 fase04:X13 fase04:X14 fase04:X15 fase04:X16 fase04:X18 fase04:X23 fase05:Y01 fase05:Y02 fase05:Y04 fase05:Y05 fase05:Y06 "
  + "fase05:Y07 fase05:Y08 fase05:Y11 fase05:Y13 fase05:Y14 fase06:Y15 fase06:Y18 fase06:Y19 fase06:Y20").split(" ");

test("K8c-S-1 0.3.0 mod 0.4.0 på alle eksisterende tilfælde: kun F02-forklarede forskelle (D = ∅), B-mængden er den fastlåste", () => {
  const J = JSON.stringify;
  const kat = { A: 0, B: 0, C: 0, D: 0 };
  const bIds = new Set(), dIds = [];
  for (const [liste, cs] of [["cases", cases], ["fase04", extraCases], ["fase05", cases05], ["fase06", cases06]]) for (const c of cs) {
    const f = (inp, p, now) => {
      const r3 = f030(inp, p, now), r4 = f040(inp, p, now);
      if (r3?.error || r4?.error) { assert.deepEqual(r4, r3); kat.A++; return r3; }
      assert.equal(r4.engine_version, V040);
      if (J(uden(r3)) === J(uden(r4))) { kat.A++; return r3; }
      // Uden kritiske delkompetencer er F02 tomt: motorerne skal da være identiske.
      const tom = { ...inp, objective: { ...inp.objective, critical_subgoals: [] } };
      if (J(uden(f030(tom, p, now))) !== J(uden(f040(tom, p, now)))) { kat.D++; dIds.push(`${liste}:${c.id}`); return r3; }
      const ta = r3.transitions, tb = r4.transitions;
      let i = 0;
      while (i < ta.length && i < tb.length && J(ta[i]) === J(tb[i])) i++;
      const senere = i < tb.length && tb[i].to === "mestret" && Date.parse(tb[i].at) > Date.parse(ta[i].at);
      if (i < ta.length && ta[i].to === "mestret" && (!(i < tb.length && tb[i].to === "mestret") || senere)) {
        // Selvstændig kontrol: 0.3.0's mestringsbærende mængde ved den første afvigende mestring mangler en stærk
        // observation for mindst én kritisk delkompetence (opgjort direkte fra inputtets gætteloft).
        // Historikken til og med mestringen, med den viden (rettelser, markeringer) motoren har ved `now`.
        const tT = Date.parse(ta[i].at);
        const til = (l, f) => (Array.isArray(l) ? l.filter((x) => Date.parse(x?.[f]) <= tT) : l);
        const før = f030({ ...inp, attempts: til(inp.attempts, "answered_at"), teacher_judgements: til(inp.teacher_judgements, "at") }, p, now);
        const poster = new Map(inp.attempts.map((x) => [x.attempt_id, x]));
        const stærk = (x) => typeof x?.guess_ceiling_partial === "number" && x.guess_ceiling_partial <= (p.P_STRONG_GUESS ?? 0.05);
        const kritiske = inp.objective.critical_subgoals;
        const mangler = kritiske.filter((s) => !før.counted_evidence.some((id) => poster.get(id)?.subgoal_id === s && stærk(poster.get(id))));
        assert.ok(før.state === "mestret" && mangler.length > 0, `${liste}:${c.id}: B uden F02-begrundelse`);
        kat.B++; bIds.add(`${liste}:${c.id}`);
      } else if (J({ ...uden(r3), insufficiency: 0 }) === J({ ...uden(r4), insufficiency: 0 })) {
        assert.ok(r4.insufficiency.includes("mangler_dækning") && !r3.insufficiency.includes("mangler_dækning"), `${liste}:${c.id}: C uden F02`);
        kat.C++;
      } else { kat.D++; dIds.push(`${liste}:${c.id}`); }
      return r3;
    };
    try { c.fn(f); } catch (e) { if (c.basis !== "åben") throw e; }
  }
  assert.deepEqual(dIds, [], "uforklarede forskelle");
  assert.deepEqual([...bIds].sort(), [...B_TILFÆLDE].sort());
  assert.ok(kat.A > 0 && kat.C > 0);
});

// =================================================================================================== motorvalg (DEL 7)
const KILDE_MIN = () => ({ tilstand: "udvikling", svarlog: [], instanser: {}, runder: {}, hintlog: [], eksponeringer: [] });

test("K8c-E-1 registret er statisk og frosset; kun kendte versionsstrenge accepteres, aldrig en funktion", () => {
  assert.equal(TIDSKONTRAKT_VERSION, "fold-tidskontrakt-0.3.0"); // F10: + motoren 0.5.0
  assert.ok(Object.isFrozen(MOTORER));
  assert.deepEqual(Object.keys(MOTORER).sort(), [V030, V040, V050]);
  assert.equal(STANDARDMOTOR, V030);
  for (const v of [V030, V040, V050]) assert.equal(kendtMotor(v), true);
  for (const v of [f040, () => ({}), "mastery-fold-0.6.0", "__proto__", "constructor", "toString", null, undefined, { version: V040 }, ["mastery-fold-0.4.0"]]) {
    assert.equal(kendtMotor(v), false, String(v));
    if (v !== undefined) assert.deepEqual(foldMasteryMedTidskontrakt(inp(dayOne()), PILOT, NU, v).error, "ukendt_motor");
  }
  assert.throws(() => { MOTORER[V040] = { kode_sha256: "x" }; });
});

test("K8c-E-2 tidskontrakten kører den valgte motor; standard er 0.3.0; tidskontrollen gælder for begge", () => {
  const h = inp([...dayOne(), a("s3", 1, 1)]);
  assert.equal(foldMasteryMedTidskontrakt(h, PILOT, NU).engine_version, V030);
  assert.equal(foldMasteryMedTidskontrakt(h, PILOT, NU).state, "mestret");
  assert.equal(foldMasteryMedTidskontrakt(h, PILOT, NU, V040).engine_version, V040);
  assert.equal(foldMasteryMedTidskontrakt(h, PILOT, NU, V040).state, "klaret_i_dag");
  for (const v of [V030, V040]) assert.equal(foldMasteryMedTidskontrakt(h, PILOT, "2026-06-11T08:00:00", v).error, "tid_uden_zone");
});

test("K8c-E-3 læsemodellen: motoren vælges kun ved versionsstreng i kaldet, ikke i inputtet; rapporterer den kørte motor", () => {
  assert.equal(læs(KILDE_MIN(), PILOT, NU, { motor: f040 }).fejl, "ukendt_motor");
  assert.equal(læs(KILDE_MIN(), PILOT, NU, { motor: "mastery-fold-9.9.9" }).fejl, "ukendt_motor");
  const std = læs(KILDE_MIN(), PILOT, NU);
  assert.equal(std.motor, V030);
  assert.equal(std.motor_kode_sha256, MOTORER[V030].kode_sha256);
  const ny = læs(KILDE_MIN(), PILOT, NU, { motor: V040 });
  assert.equal(ny.motor, V040);
  assert.equal(ny.motor_kode_sha256, MOTORER[V040].kode_sha256);
  // Et motorfelt i inputtet ignoreres (inputtet kan ikke vælge motor).
  assert.equal(læs({ ...KILDE_MIN(), motor: V040 }, PILOT, NU).motor, V030);
});

// =================================================================================================== pilotvejen (DEL 7-8)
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
const PNU = at(30, 0);
// Identifikation dækkes kun af id_m1 (multiple choice, gætteloft 0,25) i den mestringsbærende mængde.
const SVAG_ID = [["id_m1", 0], ["va_a1", 0], ["be_a1", 0], ["re_2", 2], ["re_3", 3]];
const pilotKat = () => tilLæsemodelKatalog(DEMO, KM, 1).katalog;

test("K8c-P-1 pilotvejen kører den bundne pilotmotor (F02) og rapporterer dens version og kodehash; kalderen kan ikke vælge motor", () => {
  // F10: pilotkerne-0.3.0 er bundet til 0.5.0 (F02 uændret fra 0.4.0). Påstandene gælder den bundne motor.
  assert.equal(PILOTKERNE_VERSION, "pilotkerne-0.3.0");
  assert.equal(PILOTMOTOR, V050);
  const kilde = { ...l2Forløb(DEMO, SVAG_ID), katalog: pilotKat() };
  const v = vurdérPilot({ ...kilde, motor: V030 }, PNU, { motor: V030 }).vurderinger[0];
  assert.equal(v.anvendelig, true);
  assert.equal(v.faglig_tilstand.engine_version, V050);
  assert.equal(v.spor.motor.version, V050);
  assert.equal(v.spor.motor.kode_sha256, MOTORER[V050].kode_sha256);
  // F02 på pilotvejen: 0.3.0 (reproduktionsvejen, uden for pilotkernen) mestrer på svag identifikation; pilotvejen ikke.
  const rep = læs({ ...kilde }, PILOTPROFIL.parametre, PNU, { motor: V030 }).resultater.find((r) => r.elev === "e1" && r.mål === KM);
  assert.equal(rep.resultat.state, "mestret", "forudsætning: den historiske motor mestrer");
  assert.notEqual(v.faglig_tilstand.state, "mestret");
  assert.deepEqual(v.faglig_tilstand.attributes.delmål_uden_stærk_evidens, ["identifikation"]);
});

test("K8c-P-2 profil og pilotkontrakt: parametrene er uændrede; kun pilotkontraktens versionsmetadata er ny", () => {
  assert.equal(PARAMETER_SHA256, "06c9b44b41c8cf1edaa3be4c17bcd3d1b706b650298ad73fa615ff8b2908ae32");
  assert.equal(PILOTPROFIL.version, "pilotprofil-0.1.0");
  // F10: pilotkerne-0.3.0 bundet til motoren 0.5.0.
  assert.deepEqual(PILOTKONTRAKT, { pilotkerne: "pilotkerne-0.3.0", motor: V050, pilotprofil: "pilotprofil-0.1.0", parameter_sha256: PARAMETER_SHA256 });
  const v = vurdérPilot({ ...l2Forløb(DEMO, SVAG_ID), katalog: pilotKat() }, PNU).vurderinger[0];
  assert.equal(v.spor.pilotkontrakt_sha256, sha(PILOTKONTRAKT));
  assert.equal(v.spor.pilotprofil.parameter_sha256, PARAMETER_SHA256);
  assert.equal(v.faglig_tilstand.params_version, PILOTPROFIL.parametre.version);
});

// =================================================================================================== F03 (DEL 9-12)
const kopi = () => structuredClone(DEMO);
const koder = (k) => validérKatalog(k).fejl.map((f) => f.kode);
const IDS = DEMO.mål[0].delkompetencer.map((d) => d.id); // begrundelse? identifikation, valg, begrundelse
const alleUændret = (ids = IDS) => Object.fromEntries(ids.map((id) => [id, "uændret"]));
const GODK = "2026-05-31T00:00:00Z";
/** v2 af målet med ændringstype, delkompetencer og kompatibilitetserklæring (null = ingen erklæring). */
function v2(type, { delkompetencer, kompatibilitet = { delkompetencer: alleUændret(), godkendt: true, godkendt_at: GODK }, ekstra = {}, fra = 1, version = 2, k = kopi() } = {}) {
  const forrige = k.mål.find((m) => m.version === fra);
  k.mål.push({ ...structuredClone(forrige), version, ...(delkompetencer ? { delkompetencer } : {}),
    ændring: { fra_version: fra, type, begrundelse: `SYNTETISK ${type}`, godkendt: true, ...(kompatibilitet ? { kompatibilitet } : {}), ...ekstra } });
  return k;
}
const ny = (id) => ({ id, kritisk: true, beskrivelse: "SYNTETISK ny delkompetence" });

test("K8c-F03-1 B: uden kompatibilitetserklæring, uden godkendelse eller med godkendelse efter grundlaget: ingen arv", () => {
  assert.equal(validérKatalog(v2("B", { kompatibilitet: null })).ok, true, "en B uden erklæring er gyldig, men arver ikke");
  assert.equal(arv(v2("B", { kompatibilitet: null }), KM, 1, 2).arv, "ingen");
  assert.equal(arv(v2("B", { kompatibilitet: { delkompetencer: alleUændret(), godkendt: false } }), KM, 1, 2).arv, "ingen");
  const k = v2("B");
  assert.equal(validérKatalog(k).ok, true);
  assert.equal(arv(k, KM, 1, 2).arv, "fuld");
  // Godkendelse efter vurderingstidspunktet: ingen arv på det tidspunkt; fuld arv derefter.
  assert.equal(arv(k, KM, 1, 2, Date.parse(GODK) - 1).arv, "ingen");
  assert.equal(arv(k, KM, 1, 2, Date.parse(GODK)).arv, "fuld");
  // Godkendt uden gyldig godkendelsestid: valideringsfejl.
  for (const godkendt_at of [undefined, "2026-05-31", "2026-05-31T00:00:00", "ikke en tid"]) {
    assert.ok(koder(v2("B", { kompatibilitet: { delkompetencer: alleUændret(), godkendt: true, godkendt_at } })).includes("kompatibilitet_uden_godkendelsestid"), String(godkendt_at));
  }
  // En godkendelse af målversionen (ændring.godkendt) er ikke en godkendelse af kompatibiliteten.
  assert.equal(v2("B", { kompatibilitet: null }).mål[1].ændring.godkendt, true);
});

test("K8c-F03-2 B, der erklærer eller indebærer en faglig ændring, er ugyldig (det er D)", () => {
  assert.ok(koder(v2("B", { kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "ændret_betydning" }, godkendt: true, godkendt_at: GODK } })).includes("b_med_ændret_kompatibilitet"));
  const k = v2("B", { delkompetencer: DEMO.mål[0].delkompetencer.map((d) => (d.id === "valg" ? { ...d, kritisk: false } : d)) });
  assert.ok(koder(k).includes("b_ændrer_kritikalitet"));
  assert.ok(koder(v2("B", { kompatibilitet: { delkompetencer: { identifikation: "uændret" }, godkendt: true, godkendt_at: GODK } })).includes("ugyldig_kompatibilitet"), "ufuldstændig erklæring");
  assert.ok(koder(v2("B", { kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "måske" }, godkendt: true, godkendt_at: GODK } })).includes("ugyldig_kompatibilitet"));
});

test("K8c-F03-3 A1: uændret indhold arver fuldt uden erklæring; ændret indhold mærket A1 og A1 med erklæret ændring er ugyldige", () => {
  const k = v2("A1", { kompatibilitet: null });
  assert.equal(validérKatalog(k).ok, true);
  assert.equal(arv(k, KM, 1, 2).arv, "fuld");
  const ændret = v2("A1", { kompatibilitet: null });
  ændret.mål[1].definition = `${ændret.mål[1].definition} SYNTETISK ændring`;
  assert.ok(koder(ændret).includes("a1_ændrer_fagligt_indhold"));
  assert.ok(koder(v2("A1", { kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "ændret_betydning" }, godkendt: true, godkendt_at: GODK } })).includes("a1_med_ændret_kompatibilitet"));
});

test("K8c-F03-4 C: ingen arv, heller ikke med en godkendt erklæring om uændrede delkompetencer", () => {
  const k = v2("C");
  assert.equal(validérKatalog(k).ok, true);
  assert.equal(arv(k, KM, 1, 2).arv, "ingen");
});

test("K8c-F03-5 D: samme id med ændret betydning, tilføjet, fjernet og kombineret; kun 'uændret' arves; mestring arves aldrig", () => {
  // Samme id, ændret betydning (ingen id-ændring): gyldig D; valg arves ikke.
  const betydning = v2("D", { kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "ændret_betydning" }, godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_ændret_betydning: ["valg"] } });
  assert.deepEqual(koder(betydning), []);
  assert.deepEqual(arv(betydning, KM, 1, 2), { arv: "delvis", delkompetencer: ["begrundelse", "identifikation"], kæde: ["v2:D"], grund: 'D: kun delkompetencer med godkendt kompatibilitet "uændret" arves' });
  // Tilføjet.
  const tilf = v2("D", { delkompetencer: [...DEMO.mål[0].delkompetencer, ny("vurdering")], kompatibilitet: { delkompetencer: { ...alleUændret(), vurdering: "tilføjet" }, godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_tilføjet: ["vurdering"] } });
  assert.deepEqual(koder(tilf), []);
  assert.deepEqual(arv(tilf, KM, 1, 2).delkompetencer, [...IDS].sort());
  // Fjernet.
  const fjern = v2("D", { delkompetencer: DEMO.mål[0].delkompetencer.filter((d) => d.id !== "valg"), kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "fjernet" }, godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_fjernet: ["valg"] } });
  assert.deepEqual(koder(fjern), []);
  assert.deepEqual(arv(fjern, KM, 1, 2).delkompetencer, ["begrundelse", "identifikation"]);
  // Kombineret: tilføjet + fjernet + ændret betydning + ukendt.
  const komb = v2("D", { delkompetencer: [...DEMO.mål[0].delkompetencer.filter((d) => d.id !== "valg"), ny("vurdering")],
    kompatibilitet: { delkompetencer: { identifikation: "ukendt", valg: "fjernet", begrundelse: "ændret_betydning", vurdering: "tilføjet" }, godkendt: true, godkendt_at: GODK },
    ekstra: { delkompetencer_tilføjet: ["vurdering"], delkompetencer_fjernet: ["valg"], delkompetencer_ændret_betydning: ["begrundelse"] } });
  assert.deepEqual(koder(komb), []);
  assert.deepEqual(arv(komb, KM, 1, 2), { arv: "ingen", delkompetencer: [], kæde: ["v2:D"], grund: 'D: kun delkompetencer med godkendt kompatibilitet "uændret" arves' });
  // D uden godkendt erklæring: ingen arv.
  assert.equal(arv(v2("D", { kompatibilitet: null, ekstra: { delkompetencer_ændret_betydning: ["valg"] } }), KM, 1, 2).arv, "ingen");
  // Modstrid mellem erklæring og versioner/lister er en valideringsfejl.
  assert.ok(koder(v2("D", { kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "tilføjet" }, godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_ændret_betydning: ["valg"] } })).includes("kompatibilitet_modstrid"));
  assert.ok(koder(v2("D", { kompatibilitet: { delkompetencer: alleUændret(), godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_ændret_betydning: ["valg"] } })).includes("kompatibilitet_modstrid"));
  assert.ok(koder(v2("D", { kompatibilitet: { delkompetencer: alleUændret(), godkendt: true, godkendt_at: GODK } })).includes("d_uden_delkompetenceændring"));
});

test("K8c-F03-6 blandede opgaver: én opgave kan ikke kobles til to delkompetencer; arv sker pr. post, og den ændrede delkompetences poster falder bort", () => {
  // L2 tillader ikke, at samme opgave(version) i samme mål kobles til to delkompetencer (konservativt: aldrig arv for begge).
  const k = kopi();
  const p = k.koblingsversioner[0].poster.find((x) => x.subgoal_id === "valg");
  k.koblingsversioner[0].poster.push({ ...p, subgoal_id: "begrundelse" });
  assert.ok(koder(k).includes("modstridende_post"));
  // D med ændret betydning for valg: valg-poster arves ikke; identifikation og begrundelse arves.
  const d = v2("D", { kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "ændret_betydning" }, godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_ændret_betydning: ["valg"] } });
  const { katalog } = tilLæsemodelKatalog(d, KM, 2);
  const subs = new Set(katalog.koblingsversioner.flatMap((kv) => kv.poster.map((x) => x.subgoal_id)));
  assert.ok(!subs.has("valg") && subs.has("identifikation") && subs.has("begrundelse"));
});

test("K8c-F03-7 kæder: hvert trin kræver sin egen godkendelse; ukendt kompatibilitet bliver aldrig fuld arv gennem en kæde", () => {
  const k2 = v2("B");
  const ukendtTrin = v2("B", { k: structuredClone(k2), fra: 2, version: 3, kompatibilitet: null });
  assert.equal(arv(ukendtTrin, KM, 1, 3).arv, "ingen");
  assert.equal(arv(ukendtTrin, KM, 2, 3).arv, "ingen");
  assert.equal(arv(ukendtTrin, KM, 1, 2).arv, "fuld");
  const godkendt = v2("B", { k: structuredClone(k2), fra: 2, version: 3 });
  assert.equal(arv(godkendt, KM, 1, 3).arv, "fuld");
  const medD = v2("D", { k: structuredClone(k2), fra: 2, version: 3, kompatibilitet: { delkompetencer: { ...alleUændret(), valg: "ukendt" }, godkendt: true, godkendt_at: GODK }, ekstra: { delkompetencer_ændret_betydning: [] } });
  assert.deepEqual(arv(medD, KM, 1, 3).delkompetencer, ["begrundelse", "identifikation"]);
  // Senere godkendt trin: før godkendelsen ingen arv gennem kæden.
  const sen = v2("B", { k: structuredClone(k2), fra: 2, version: 3, kompatibilitet: { delkompetencer: alleUændret(), godkendt: true, godkendt_at: "2026-06-15T00:00:00Z" } });
  assert.equal(arv(sen, KM, 1, 3, Date.parse("2026-06-10T00:00:00Z")).arv, "ingen");
  assert.equal(arv(sen, KM, 1, 3, Date.parse("2026-06-16T00:00:00Z")).arv, "fuld");
});

test("K8c-F03-8 genskabelse før og efter godkendelsen: grundlagstidspunktet afgør arven, og godkendelsen er en dateret kataloghændelse", () => {
  const k = v2("B", { kompatibilitet: { delkompetencer: alleUændret(), godkendt: true, godkendt_at: "2026-06-15T00:00:00Z" } });
  const før = tilLæsemodelKatalog(k, KM, 2, { grundlag_at: "2026-06-10T00:00:00Z" }).katalog;
  const efter = tilLæsemodelKatalog(k, KM, 2, { grundlag_at: "2026-06-16T00:00:00Z" }).katalog;
  const v1poster = (kat) => kat.koblingsversioner.flatMap((kv) => kv.poster).length;
  assert.equal(v1poster(før), 0, "før godkendelsen arves v1-koblingen ikke");
  assert.ok(v1poster(efter) > 0, "efter godkendelsen arves v1-koblingen fuldt");
  // Et katalog produceret før godkendelsen kan ikke bruges til en vurdering efter den (forældet arveafgørelse):
  // godkendelsen er en dateret kataloghændelse mellem grundlag og vurdering.
  assert.equal(l2Grundlag(før, "2026-06-12T00:00:00Z").ok, true);
  assert.equal(l2Grundlag(før, "2026-06-16T00:00:00Z").grund, "grundlag_uforeneligt");
  assert.equal(l2Grundlag(efter, "2026-06-20T00:00:00Z").ok, true);
  assert.equal(L2_VERSION, "l2-katalog-0.5.0");
});

// =================================================================================================== historisk genskabelse (DEL 11)
test("K8c-H-1 genskabelse med 0.3.0 er uændret; en 0.4.0-genberegning er markeret som en anden motor (ikke en identisk genskabelse)", () => {
  const kilde = { ...l2Forløb(DEMO, SVAG_ID), katalog: pilotKat() };
  const gammel = læs(kilde, PILOTPROFIL.parametre, PNU, { motor: V030 });
  const igen = læs(kilde, PILOTPROFIL.parametre, PNU, { motor: V030 });
  const genberegnet = læs(kilde, PILOTPROFIL.parametre, PNU, { motor: V040 });
  assert.equal(sha(gammel), sha(igen), "genskabelse er deterministisk");
  assert.equal(gammel.motor, V030);
  assert.equal(genberegnet.motor, V040);
  const g = gammel.resultater.find((r) => r.elev === "e1" && r.mål === KM);
  const n = genberegnet.resultater.find((r) => r.elev === "e1" && r.mål === KM);
  assert.notEqual(g.grundlag_sha256, n.grundlag_sha256, "vurderingsgrundlaget binder motorens kodehash");
  assert.equal(g.resultat.engine_version, V030);
  assert.equal(n.resultat.engine_version, V040);
});
