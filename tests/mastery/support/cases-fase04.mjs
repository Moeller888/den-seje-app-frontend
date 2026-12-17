// FASE 0.4: supplerende testtilfælde. De eksisterende 62 tilfælde i cases.mjs er uændrede.
// Hvert tilfælde her lukker et hul, som mutationsprøven (tools/mastery-fold/mutation.mjs) fandt, eller dækker et krav
// fra ejerordren FASE 0.4 (E25, isolation, lange forløb, konfigurationer, implicit tid). Motor-agnostiske, bortset fra
// X14, der prøver de foreslåede E25-attributter (basis "pilot": kontraktændring afventer ejerens GO).
import assert from "node:assert/strict";
import { attempt as a, input, run, at, PILOT, OBJECTIVE, CONFIDENCE, STATES, HOUR, DAY, rng } from "./contract.mjs";
import { randomHistory } from "./cases.mjs";

export const extraCases = [];
const add = (id, crit, basis, title, fn) => extraCases.push({ id, crit, basis, title, fn });

const is = (r, s) => assert.equal(r.state, s);
const not = (r, ...s) => assert.ok(!s.includes(r.state), `tilstanden må ikke være ${r.state}`);
const atMost = (r, c) => assert.ok(CONFIDENCE.indexOf(r.confidence) <= CONFIDENCE.indexOf(c), `sikkerhed ${r.confidence} er over ${c}`);
const core = (r) => ({ state: r.state, confidence: r.confidence, flags: [...r.flags].sort(), insufficiency: [...r.insufficiency].sort() });
const hasFlag = (r, f) => r.flags.some((x) => x === f || x.startsWith(`${f}:`));
const NEGATIVE_TEXT = /kan ikke|har glemt|dumpet|dårlig|svag elev|ikke god nok|glemt|fejlet elev|svag/i;
const inp = (atts, x = {}) => input(atts, { exposures: [{ at: at(0, 0), source: "app", content_version: "v1" }], ...x });
const review = (q, d, h, ok = true, x = {}) => a(q, d, h, ok, { mode: "review", ...x });
const dayOne = () => [a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }), a("s1", 0, 1), a("m2", 0, 1.2)];
const mastered = () => [...dayOne(), a("s3", 1, 1)];

// Konfigurationer A-D (FASE 0.4 DEL 9). Kun til afprøvning; ingen er godkendt (E8).
export const CONFIGS = {
  A_pilot: PILOT,
  B_stærkt_forsinket: Object.freeze({ ...PILOT, version: "B-stærkt-forsinket", P_DELAYED_REQUIRE_STRONG: true }),
  C_to_forsinkede: Object.freeze({ ...PILOT, version: "C-to-forsinkede", P_DELAYED_CHECKS: 2 }),
  D_differentieret: Object.freeze({ ...PILOT, version: "D-differentieret", P_DELAYED_CHECKS: 2, P_DELAYED_STRONG_WAIVER: true }),
};

add("X01", ["M10"], "kontrakt", "svingende: klaret i dag kræver, at de SENESTE gyldige tjek er korrekte (§5.3.3)", (f) => {
  const seq = [a("s1", 0, 1), a("m2", 0, 2, false), a("s3", 0, 3)];
  not(run(f, inp(seq), at(0, 4)), "klaret_i_dag", "mestret");
  is(run(f, inp([...seq, a("m4", 0, 3.5)]), at(0, 4)), "klaret_i_dag");
});

add("X02", ["M10", "M3"], "kontrakt", "forkert tjek efter klaret i dag giver øver, og mestring kræver en ny klaret i dag", (f) => {
  const h = [...dayOne(), a("m3", 0, 2, false)];
  is(run(f, inp(h), at(0, 3)), "øver");
  not(run(f, inp([...h, a("s3", 1, 1)]), at(1, 2)), "mestret");
});

add("X03", ["M4"], "pilot", "gætteproduktet afgør, når den stærke opgave ligger på grænsen (g = 0,05)", (f) => {
  const g05 = { guess_ceiling_partial: 0.05 };
  const base = [a("s1", 0, 1, true, g05), a("m2", 0, 1.2)];
  const r = run(f, inp([...base, a("m3", 1, 2)]), at(1, 3)); // 0,05 × 0,5 × 0,5 = 0,0125 > 0,01
  not(r, "mestret");
  is(run(f, inp([...base, a("s3", 1, 2, true, g05)]), at(1, 3)), "mestret"); // 0,05 × 0,5 × 0,05 = 0,00125
});

add("X04", ["M7"], "kontrakt", "genopfrisk ophæves ikke af den opgave, der fejlede, heller ikke efter vinduet", (f) => {
  const h = [...mastered(), review("m4", 9, 0, false), review("m4", 17, 0)];
  is(run(f, inp(h), at(17, 1)), "genopfrisk");
  is(run(f, inp([...h, review("s2", 18, 0)]), at(18, 1)), "mestret");
});

// X05 følger specifikationens R4 og M36. L1-kontrakternes K8.3 (FORSLAG, ikke godkendt) kan læses mildere ("bekræftes
// af et rigtigt check"). Uoverensstemmelsen er forelagt ejeren; derfor basis "pilot", ikke "kontrakt".
add("X05", ["M15"], "pilot", "afledt påvisning (gamle quizsvar) kan ikke bære mestring sammen med ét nyt tjek (R4; K8.3 uafklaret)", (f) => {
  const old = ["s1", "m2"].map((q, i) => a(q, 0, i, true, { mode: "quiz_v1", derived: true }));
  is(run(f, input(old), at(0, 3)), "formodet_kendt");
  not(run(f, input([...old, a("s3", 2, 0)]), at(2, 1)), "mestret");
});

add("X06", ["M9"], "kontrakt", "transfer registreres først efter klaret i dag eller mestret (§6.9)", (f) => {
  const r = run(f, inp([a("a1", 0, 1, true, { mode: "application" })]), at(0, 2));
  assert.equal(r.attributes.transfer_påvist, "nej");
  assert.equal(run(f, inp([...mastered(), a("a2", 3, 0, true, { mode: "application" })]), at(3, 1)).attributes.transfer_påvist, "mellem");
});

add("X07", ["M10"], "pilot", "ustabilitet sænker sikkerheden, også når tilstanden er positiv (§7)", (f) => {
  const r = run(f, inp([...mastered(), review("m4", 9, 0, false), review("s2", 10, 0)]), at(10, 1));
  is(r, "mestret");
  assert.equal(r.confidence, "lav");
});

add("X08", ["M20", "M11"], "kontrakt", "ingen forklaring er negativ, heller ikke ved tilbagegang (A19)", (f) => {
  const histories = [
    [...dayOne(), a("m3", 0, 2, false)],
    [...mastered(), review("m4", 8, 0, false), review("m5", 9, 0, false), review("m6", 10, 0, false)],
    [...mastered(), review("m4", 9, 0, false), review("s2", 10, 0)],
    ["m1", "m3", "m5"].map((q, i) => a(q, 0, 0.5 + i / 10, false, { mode: "practice" })),
  ];
  const results = histories.map((h) => run(f, inp(h), at(11, 0)));
  for (let s = 1; s <= 150; s++) {
    const { atts, now } = randomHistory(s);
    results.push(run(f, inp(atts), now));
  }
  const kinds = new Set();
  for (const r of results) {
    for (const t of r.transitions) {
      kinds.add(`${t.from}>${t.to}`);
      assert.doesNotMatch(t.explanation, NEGATIVE_TEXT, `${t.from}>${t.to}: ${t.explanation}`);
    }
  }
  for (const k of ["klaret_i_dag>øver", "mestret>genopfrisk", "genopfrisk>øver", "genopfrisk>mestret"]) assert.ok(kinds.has(k), `overgangen ${k} blev ikke prøvet`);
});

add("X09", ["M19", "M18"], "kontrakt", "isolation: elever og læringsmål påvirker ikke hinanden", (f) => {
  const A = inp(mastered());
  const B = inp([a("s1", 0, 1, false), a("m2", 0, 2)]);
  const alone = run(f, A, at(1, 2));
  run(f, B, at(1, 2));
  assert.deepEqual(run(f, A, at(1, 2)), alone, "et kald for en anden elev ændrede resultatet");
  const other = mastered().map((x) => ({ ...x, attempt_id: `o-${x.attempt_id}`, objective_id: "andet_maal", answered_at: at(0, 5), outcome: "incorrect" }));
  assert.deepEqual(core(run(f, inp([...mastered(), ...other]), at(1, 2))), core(alone));
});

add("X10", ["M33"], "pilot", "isolation mellem konfigurationer: et kald med én konfiguration påvirker ikke det næste", (f) => {
  const first = run(f, inp(mastered()), at(1, 2));
  for (const p of Object.values(CONFIGS)) run(f, inp(mastered()), at(1, 2), p);
  assert.deepEqual(run(f, inp(mastered()), at(1, 2)), first);
  for (const p of Object.values(CONFIGS)) assert.equal(run(f, inp(mastered()), at(1, 2), p).params_version, p.version);
});

add("X11", ["M18", "M36"], "kontrakt", "meget lange forløb (5.000 hændelser): deterministisk, ingen undtagelse, invarianten holder", (f) => {
  const rand = rng(4242);
  const Q = ["s1", "s2", "s3", "s4", "s5", "s6", "m1", "m2", "m3", "m4", "m5", "m6", "a1", "a2"];
  const modes = ["check", "review", "practice", "application", "diagnostic"];
  const atts = Array.from({ length: 5000 }, (_, i) =>
    a(Q[Math.floor(rand() * Q.length)], Math.floor(i / 20), (i % 20) * 0.3, rand() < 0.75, { attempt_id: `L${i}`, mode: modes[Math.floor(rand() * modes.length)] }));
  const now = at(260, 0);
  const r = run(f, inp(atts), now);
  assert.equal(JSON.stringify(run(f, inp(atts), now)), JSON.stringify(r));
  if (r.state === "mestret") {
    const counted = atts.filter((x) => r.counted_evidence.includes(x.attempt_id));
    assert.ok(new Set(counted.map((x) => x.question_hash)).size >= 3);
    assert.ok(counted.every((x) => x.hints_used === 0 && x.mode !== "practice" && x.mode !== "quiz_v1"));
  }
});

add("X12", ["M11", "M22"], "kontrakt", "tomme og manglende evidensforløb giver ikke påvist uden dom", (f) => {
  for (const attempts of [[], null, undefined, {}, "x"]) {
    const r = run(f, { ...input([]), attempts }, at(0, 0));
    is(r, "ikke_påvist");
    assert.equal(r.confidence, "ingen");
    assert.deepEqual(r.insufficiency, ["ingen_evidens"]);
  }
});

add("X13", ["M18"], "kontrakt", "ingen implicit systemtid: resultatet er det samme, uanset hvad uret viser", (f) => {
  const ref = run(f, inp(mastered()), at(9, 0));
  const orig = Date.now;
  Date.now = () => { throw new Error("motoren læste systemuret"); };
  try {
    assert.deepEqual(run(f, inp(mastered()), at(9, 0)), ref);
  } finally {
    Date.now = orig;
  }
});

add("X14", ["M12"], "pilot", "E25: fravær nedjusterer ikke mestring; tidligere mestring, aktualitet og behov for nyt tjek vises særskilt", (f) => {
  const r = run(f, inp(mastered()), at(60, 0));
  is(r, "mestret");
  assert.equal(r.attributes.tidligere_mestret, true);
  assert.equal(r.attributes.nyt_tjek_anbefalet, true);
  assert.ok(Math.abs(r.attributes.evidens_alder_dage - 59) <= 1);
  const fresh = run(f, inp(mastered()), at(1, 2));
  assert.equal(fresh.attributes.nyt_tjek_anbefalet, false);
  const lost = run(f, inp([...mastered(), review("m4", 61, 0, false)]), at(61, 1));
  is(lost, "genopfrisk"); // først faktisk evidens for tab flytter tilstanden
  assert.equal(lost.attributes.tidligere_mestret, true);
});

add("X15", ["M33"], "pilot", "konfiguration C: to forsinkede tjek på forskellige dage", (f) => {
  const C = CONFIGS.C_to_forsinkede;
  is(run(f, inp(mastered()), at(1, 2), C), "klaret_i_dag");
  not(run(f, inp([...mastered(), a("m3", 1, 5)]), at(1, 6), C), "mestret"); // samme dag som første forsinkede
  is(run(f, inp([...mastered(), a("m3", 2, 2)]), at(2, 3), C), "mestret");
});

add("X16", ["M33"], "pilot", "konfiguration B og D: den forsinkede opgaves styrke", (f) => {
  const late = (q) => [...dayOne(), a(q, 1, 1)];
  not(run(f, inp(late("m3")), at(1, 2), CONFIGS.B_stærkt_forsinket), "mestret");
  is(run(f, inp(late("s3")), at(1, 2), CONFIGS.B_stærkt_forsinket), "mestret");
  is(run(f, inp(late("s3")), at(1, 2), CONFIGS.D_differentieret), "mestret"); // stærk: ét forsinket tjek er nok
  not(run(f, inp(late("m3")), at(1, 2), CONFIGS.D_differentieret), "mestret"); // svag: et til kræves
  is(run(f, inp([...late("m3"), a("s5", 2, 2)]), at(2, 3), CONFIGS.D_differentieret), "mestret");
});

add("X17", ["M22"], "kontrakt", "ugyldige parametre og ugyldigt vurderingstidspunkt giver kontrolleret fejl", (f) => {
  for (const p of [null, {}, { ...PILOT, P_DELAY: "20" }, { ...PILOT, version: "" }, { ...PILOT, P_REVIEW_INTERVALS: [] }]) {
    assert.equal(run(f, inp(mastered()), at(1, 2), p).error, "ugyldige_parametre");
  }
  for (const now of [null, "", "i morgen", 5]) assert.equal(run(f, inp(mastered()), now).error, "ugyldig_tid");
});

add("X18", ["M28", "M30"], "kontrakt", "replay: en rettelse efter vurderingstidspunktet bruges ikke", (f) => {
  const wrong = mastered().map((x) => (x.attempt_id === "s3@1+1" ? { ...x, outcome: "incorrect" } : x));
  const corr = { grading_corrections: [{ attempt_id: "s3@1+1", outcome: "correct", at: at(5, 0) }] };
  not(run(f, inp(wrong, corr), at(2, 0)), "mestret");
  is(run(f, inp(wrong, corr), at(5, 1)), "mestret");
});

add("X19", ["M30"], "kontrakt", "samme tidspunkt: rækkefølgen afgøres deterministisk, ikke af modtagelsen", (f) => {
  const same = [a("s1", 0, 1, true, { attempt_id: "b" }), a("m2", 0, 1, false, { attempt_id: "a" }), a("m4", 0, 1, true, { attempt_id: "c" })];
  const r1 = run(f, inp(same), at(0, 2));
  assert.deepEqual(run(f, inp([same[2], same[0], same[1]]), at(0, 2)), r1);
});

add("X20", ["M22"], "kontrakt", "manglende aktivitetstype gættes ikke: posten udelukkes og flytter intet", (f) => {
  const r = run(f, input([a("s1", 0, 1, true, { mode: undefined }), a("m2", 0, 1.2, true, { mode: null })]), at(0, 2));
  is(r, "ikke_påvist");
  assert.ok(r.excluded.every((e) => e.code === "ukendt_mode"));
});

add("X21", ["M6"], "kontrakt", "manglende hjælpeoplysning er ikke dokumenteret selvstændighed", (f) => {
  const h = [...dayOne(), a("s3", 1, 1)].map((x) => { const y = { ...x }; delete y.hints_used; return y; });
  const r = run(f, inp(h), at(1, 2));
  not(r, "klaret_i_dag", "mestret");
  assert.ok(r.excluded.some((e) => e.code === "hints_ukendt"));
});

add("X22", ["M4", "M32"], "kontrakt", "mestring kræver en stærk opgave, også når læreren har sat klaret i dag (§6.5)", (f) => {
  const weak = { guess_ceiling_partial: 0.1 }; // 0,1 × 0,1 × 0,1 = 0,001: gætteproduktet alene ville tillade det
  const j = { teacher_judgements: [{ at: at(0, 3), state: "klaret_i_dag", reason: "mundtligt" }] };
  const h = [a("m1", 0, 1, true, weak), a("m2", 0, 2, true, weak), a("m3", 1, 4, true, weak)];
  not(run(f, inp(h, j), at(1, 5)), "mestret");
});

add("X23", ["M5"], "kontrakt", "en opgave tæller højst én gang som forskellig opgave i hele historikken, også efter vinduet (§6.3)", (f) => {
  const h = [...dayOne(), a("m3", 0, 2, false), a("s1", 8, 1), a("m2", 8, 1.2)];
  not(run(f, inp(h), at(8, 2)), "klaret_i_dag", "mestret"); // kendte opgaver igen efter 8 dage
  is(run(f, inp([...h, a("s3", 8, 1.4), a("m4", 8, 1.6)]), at(8, 2)), "klaret_i_dag"); // nye opgaver
  is(run(f, inp([...h, a("s3", 8, 1.4), a("m4", 8, 1.6), a("m1", 9, 3)]), at(9, 4)), "mestret"); // m1 var kun øvet, aldrig talt: må tælle
  not(run(f, inp([...h, a("s3", 8, 1.4), a("m4", 8, 1.6), a("m2", 9, 3)]), at(9, 4)), "mestret"); // m2 var talt på dag 0
  is(run(f, inp([...h, a("s3", 8, 1.4), a("m4", 8, 1.6), a("m5", 9, 3)]), at(9, 4)), "mestret");
});
