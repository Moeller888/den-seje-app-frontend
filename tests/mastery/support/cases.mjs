// Testtilfældene: profilerne S1-S32 og acceptkriterierne M1-M36 (mestringsspecifikation v0.2). Motor-agnostisk.
// basis: "kontrakt" = følger af D-277, L1-kontrakterne eller et ejerkrav
//        "pilot"    = bygger på pilotparametre eller en v0.2-regel, der afventer E8
//        "åben"     = forventningen afventer en ejerbeslutning og tæller aldrig som bestået
import assert from "node:assert/strict";
import { attempt as a, input, run, at, PILOT, OBJECTIVE, CONFIDENCE, STATES, HOUR, DAY, rng, shuffle } from "./contract.mjs";

export const cases = [];
const add = (id, crit, basis, title, fn) => cases.push({ id, crit, basis, title, fn });

const rank = (c) => CONFIDENCE.indexOf(c);
const atMost = (r, c) => assert.ok(rank(r.confidence) <= rank(c), `sikkerhed ${r.confidence} er over ${c}`);
const not = (r, ...states) => assert.ok(!states.includes(r.state), `tilstanden må ikke være ${r.state}`);
const is = (r, state) => assert.equal(r.state, state);
const codes = (r) => r.excluded.map((e) => e.code);
const hasFlag = (r, f) => r.flags.some((x) => x === f || x.startsWith(`${f}:`));
/** Den del af resultatet, der er selve vurderingen (uden spor og udelukkelser). */
const core = (r) => ({ state: r.state, confidence: r.confidence, flags: [...r.flags].sort(), insufficiency: [...r.insufficiency].sort() });
const NEGATIVE_TEXT = /kan ikke|har glemt|dumpet|dårlig|svag elev|ikke god nok/i;

const exposure = (d, h) => ({ at: at(d, h), source: "app", content_version: "v1" });
const inp = (atts, x = {}) => input(atts, { exposures: [exposure(0, 0)], ...x });
const review = (q, d, h, ok = true, x = {}) => a(q, d, h, ok, { mode: "review", ...x });
/** Dag 0: øvelse og to korrekte tjek (ét stærkt), som dækker begge delmål. */
const dayOne = () => [
  a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }),
  a("s1", 0, 1), a("m2", 0, 1.2),
];
/** Historik, der efter specifikationen giver `mestret` på dag 1. */
const mastered = () => [...dayOne(), a("s3", 1, 1)];
const reference = (f, now) => run(f, inp(mastered()), now);

// ------------------------------------------------------------------------------------------ Elevprofiler

add("S01", ["M1", "M2"], "pilot", "mestrer allerede stoffet: påvisning, bekræftelse, retention", (f) => {
  const d0 = [a("s1", 0, 0, true, { mode: "diagnostic" }), a("m2", 0, 0.1, true, { mode: "diagnostic" })];
  let r = run(f, input(d0), at(0, 1));
  is(r, "formodet_kendt");
  assert.equal(r.confidence, "lav");
  const d1 = [...d0, a("s3", 1, 0)];
  r = run(f, input(d1), at(1, 1));
  is(r, "mestret");
  assert.equal(r.confidence, "middel");
  r = run(f, input([...d1, review("m4", 9, 0)]), at(9, 1));
  is(r, "mestret");
  assert.equal(r.confidence, "høj");
});

add("S02", ["M3"], "pilot", "lærer gradvist: øver, klaret i dag, mestret", (f) => {
  is(run(f, inp(dayOne().slice(0, 2)), at(0, 0.5)), "øver");
  is(run(f, inp(dayOne()), at(0, 2)), "klaret_i_dag");
  const r = reference(f, at(1, 2));
  is(r, "mestret");
  assert.equal(r.confidence, "middel");
});

function guessRate(f, seed, runs, pick) {
  const plan = ["s1", "m1", "s2", "m2", "s3", "m3", "s4", "m4", "s5", "m5", "s6", "m6"];
  let hit = 0;
  for (let i = 0; i < runs; i++) {
    const rand = rng(seed + i);
    const atts = [];
    plan.forEach((q, n) => {
      const p = pick(q);
      const roll = rand();
      if (p !== null) atts.push(a(q, Math.floor(n / 2), 1 + (n % 2) * 0.1, roll < p));
    });
    // Mestring på et hvilket som helst tidspunkt i forløbet tæller som falsk mestring.
    for (let d = 1; d < 6; d++) if (run(f, inp(atts), at(d, 3)).state === "mestret") { hit++; break; }
  }
  return hit / runs;
}
add("S03", ["M4"], "pilot", "gætter tilfældigt: falsk mestring under 1 % (300 kørsler, 12 tjek)", (f) => {
  assert.ok(guessRate(f, 300, 300, (q) => (q[0] === "s" ? 0.01 : 0.25)) < PILOT.P_GUESSER_MAX);
});

add("S04", ["M6"], "pilot", "korrekt efter hjælp tæller først, når eleven klarer sig uden hjælp", (f) => {
  const helped = ["s1", "m2", "s4", "m1"].map((q, d) => a(q, d, 1, true, { hints_used: 1 }));
  const r = run(f, inp(helped), at(3, 2));
  not(r, "klaret_i_dag", "mestret", "formodet_kendt");
  assert.equal(r.confidence, "ingen");
  assert.ok(r.insufficiency.includes("kun_assisteret"));
  const d4 = [...helped, a("s3", 4, 1), a("m4", 4, 1.2)];
  is(run(f, inp(d4), at(4, 2)), "klaret_i_dag");
  is(run(f, inp([...d4, a("s2", 5, 2)]), at(5, 3)), "mestret");
});

add("S05", ["M7", "M8"], "pilot", "husker kortsigtet og glemmer: genopfrisk og kortere interval", (f) => {
  const h = [...mastered(), review("m4", 9, 0, false)];
  const r9 = run(f, inp(h), at(9, 1));
  is(r9, "genopfrisk");
  assert.ok(r9.transitions.some((t) => t.to === "mestret"), "historikken skal vise den tidligere mestring");
  const r10 = run(f, inp([...h, review("s2", 10, 0)]), at(10, 1));
  is(r10, "mestret");
  assert.ok(Date.parse(r10.next_due) - Date.parse(at(10, 0)) < PILOT.P_REVIEW_INTERVALS[0]);
});

add("S06", ["M9"], "pilot", "kan overføre: nær transfer registreres", (f) => {
  const r = run(f, inp([...mastered(), a("a1", 3, 0, true, { mode: "application" })]), at(3, 1));
  is(r, "mestret");
  assert.equal(r.attributes.transfer_påvist, "nær");
  assert.ok(hasFlag(r, "klar_til_udfordring"));
});

add("S07", ["M10"], "kontrakt", "svingende præstation: aldrig mestret og aldrig over lav sikkerhed", (f) => {
  const seq = [["s1", true], ["m2", false], ["s3", true], ["m4", false], ["s2", true]].map(([q, ok], d) => a(q, d, 1, ok));
  for (let n = 1; n <= seq.length; n++) {
    const r = run(f, inp(seq.slice(0, n)), at(n - 1, 2));
    not(r, "mestret");
    atMost(r, "lav");
  }
});

add("S08", ["M11"], "kontrakt", "utilstrækkelig evidens giver årsag, ikke dom", (f) => {
  const r = run(f, inp([a("m1", 0, 0.5, true, { mode: "practice" }), a("m3", 0, 1)]), at(0, 2));
  assert.ok(["ikke_påvist", "øver"].includes(r.state));
  assert.ok(r.insufficiency.includes("for_få_opgaver"));
  assert.ok(r.insufficiency.includes("kun_gættelige"));
});

add("S09", ["M12"], "pilot", "længere fravær ændrer sikkerheden, ikke tilstanden", (f) => {
  const r = reference(f, at(60, 0));
  is(r, "mestret");
  assert.ok(hasFlag(r, "repetition_forfalden"));
  assert.equal(r.confidence, "lav");
  const r2 = run(f, inp([...mastered(), review("m4", 61, 0)]), at(61, 1));
  is(r2, "mestret");
  assert.ok(!hasFlag(r2, "repetition_forfalden"));
  assert.ok(Math.abs(r2.attributes.retention_påvist_dage - 60) <= 1);
});

add("S10", ["M5"], "kontrakt", "samme opgave 20 gange giver aldrig mestring (ejerkrav)", (f) => {
  const r = run(f, inp(Array.from({ length: 20 }, (_, i) => a("s1", Math.floor(i / 4), 1 + (i % 4)))), at(6, 0));
  not(r, "mestret", "klaret_i_dag");
  atMost(r, "lav");
  assert.ok(codes(r).includes("samme_opgave"));
});

add("S11", ["M4"], "kontrakt", "kun multiple choice med delvis viden når aldrig mestring", (f) => {
  assert.equal(guessRate(f, 900, 150, (q) => (q[0] === "m" ? 0.5 : null)), 0);
});
add("S11b", ["M4"], "åben", "delvis viden på alle opgaver (MC 50 %, stærke 5 %): under 1 % (afventer E8)", (f) => {
  assert.ok(guessRate(f, 1500, 300, (q) => (q[0] === "m" ? 0.5 : 0.05)) < PILOT.P_GUESSER_MAX);
});

const misconception = () => ["m1", "m3"].map((q, i) => a(q, 0, 0.1 + i / 10, false, { mode: "practice", misconception_type: "x" }));
add("S12", ["M13"], "kontrakt", "aktiv misopfattelse blokerer mestring", (f) => {
  const r = run(f, inp([...misconception(), a("s1", 0, 1), a("m2", 0, 1.1), a("s3", 1, 1.5)]), at(1, 2));
  not(r, "klaret_i_dag", "mestret");
  assert.ok(hasFlag(r, "misopfattelse"));
});

add("S13", ["M14"], "kontrakt", "hurtig-klikker bedømmes som andre (svartid ignoreres)", (f) => {
  const r = run(f, inp(mastered().map((x) => ({ ...x, presented_interval_ms: 200 }))), at(1, 2));
  is(r, "mestret");
  assert.deepEqual(core(r), core(reference(f, at(1, 2))));
});

add("S14", ["M15"], "kontrakt", "gamle quizsvar: højst formodet kendt og aldrig negativt", (f) => {
  const old = ["s1", "m2", "s3", "m4"].map((q, d) => a(q, d, 1, true, { mode: "quiz_v1", derived: true }));
  assert.ok(["ikke_påvist", "formodet_kendt"].includes(run(f, input(old), at(5, 0)).state));
  const wrong = ["m5", "m6"].map((q, i) => a(q, 3, i, false, { mode: "quiz_v1", derived: true }));
  const r = run(f, inp([...mastered(), ...wrong]), at(5, 0));
  is(r, "mestret");
  assert.deepEqual(core(r), core(reference(f, at(5, 0))));
});

add("S15", ["M16"], "kontrakt", "tvetydig opgave trækkes ud og kan komme tilbage", (f) => {
  const flag = (ambiguous, d) => ({ question_hash: "hash-s3", ambiguous, at: at(d, 0) });
  const r = run(f, inp(mastered(), { item_flag_changes: [flag(true, 2)] }), at(2, 1));
  not(r, "mestret", "genopfrisk");
  assert.ok(codes(r).includes("ugyldig_opgave"));
  is(run(f, inp(mastered(), { item_flag_changes: [flag(true, 2), flag(false, 3)] }), at(3, 1)), "mestret");
});

add("S16", ["M26"], "kontrakt", "læsevanskeligheder: oplæsning og lang svartid ændrer intet", (f) => {
  const atts = mastered().map((x) => ({ ...x, accommodations: ["oplæsning", "ekstra_tid"], presented_interval_ms: 3_000_000 }));
  const r = run(f, inp(atts), at(1, 2));
  is(r, "mestret");
  assert.deepEqual(core(r), core(reference(f, at(1, 2))));
});

add("S17", ["M12", "M27"], "pilot", "stærk elev med lav motivation: få svar er nok, pauser straffes ikke", (f) => {
  const d0 = [a("s1", 0, 1), a("m2", 0, 1.1)];
  is(run(f, input(d0), at(0, 2)), "klaret_i_dag");
  is(run(f, input(d0), at(11, 0)), "klaret_i_dag");
  is(run(f, input([...d0, a("s3", 12, 1)]), at(12, 2)), "mestret");
});

add("S18", ["M7"], "pilot", "hurtig læring, hurtig glemsel: genopfrisk, derefter øvelse, historik bevaret", (f) => {
  const h = [...mastered(), review("m4", 8, 0, false), review("m5", 9, 0, false), review("m6", 10, 0, false)];
  const r = run(f, inp(h), at(10, 1));
  is(r, "øver");
  assert.ok(r.transitions.some((t) => t.to === "mestret"));
});

add("S19", ["M27"], "pilot", "langsom læring, stabil mestring: ender lige så højt som andre", (f) => {
  const slow = Array.from({ length: 10 }, (_, d) => a(d % 2 ? "m5" : "m6", d, 1, false, { mode: "practice" }));
  const h = [...slow, a("m1", 11, 1, false), a("s1", 20, 1), a("m2", 20, 1.2), a("s3", 21, 2), review("m4", 30, 2), review("s2", 60, 2)];
  const r = run(f, inp(h), at(60, 3));
  is(r, "mestret");
  assert.equal(r.confidence, "høj");
});

add("S20", ["M4"], "kontrakt", "genkendelse uden genkaldelse giver ikke mestring", (f) => {
  const h = ["m1", "s2", "m3", "s4", "m5", "s6"].map((q, d) => a(q, d, 1, q[0] === "m"));
  for (let d = 0; d < 6; d++) not(run(f, inp(h), at(d, 2)), "mestret");
});

add("S21", ["M9"], "kontrakt", "ét transfersvar alene er ikke mestring, og fejlet transfer sænker aldrig", (f) => {
  not(run(f, inp([a("a1", 0, 1, true, { mode: "application" })]), at(2, 0)), "mestret");
  is(run(f, inp([...mastered(), a("a1", 3, 0, false, { mode: "application" })]), at(3, 1)), "mestret");
});

add("S22", ["M11"], "kontrakt", "meget begrænset evidens: intet svar og ét svar", (f) => {
  const r0 = run(f, input([]), at(0, 0));
  is(r0, "ikke_påvist");
  assert.equal(r0.confidence, "ingen");
  assert.deepEqual(r0.insufficiency, ["ingen_evidens"]);
  const r1 = run(f, input([a("s1", 0, 1)]), at(30, 0));
  not(r1, "mestret", "klaret_i_dag", "genopfrisk");
  atMost(r1, "lav");
});

add("S23", ["M28"], "kontrakt", "rettet bedømmelse: som hvis svaret var bedømt rigtigt fra start", (f) => {
  const ID = "s3@1+1";
  const correction = (outcome) => ({ grading_corrections: [{ attempt_id: ID, outcome, at: at(2, 0) }] });
  const wrong = mastered().map((x) => (x.attempt_id === ID ? { ...x, outcome: "incorrect" } : x));
  not(run(f, inp(wrong), at(1, 2)), "mestret");
  const fixed = run(f, inp(wrong, correction("correct")), at(2, 1));
  is(fixed, "mestret");
  assert.deepEqual(core(fixed), core(reference(f, at(2, 1))));
  not(run(f, inp(mastered(), correction("incorrect")), at(2, 1)), "mestret");
});

add("S24", ["M29"], "kontrakt", "dublerede hændelser tælles én gang", (f) => {
  const r = run(f, inp([...mastered(), ...mastered()]), at(1, 2));
  is(r, "mestret");
  assert.deepEqual(core(r), core(reference(f, at(1, 2))));
  assert.ok(codes(r).includes("dublet"));
});

add("S25", ["M29"], "kontrakt", "samme id med modstridende indhold bruges slet ikke", (f) => {
  const h = mastered();
  const r = run(f, inp([...h, { ...h.at(-1), outcome: "incorrect" }]), at(1, 2));
  not(r, "mestret");
  assert.ok(codes(r).includes("dublet_konflikt"));
});

add("S26", ["M30"], "kontrakt", "forsinket ankomne hændelser giver samme resultat", (f) => {
  const h = mastered();
  const r = run(f, inp([h[4], h[0], h[3], h[1], h[2]]), at(1, 2));
  is(r, "mestret");
  assert.deepEqual(r, reference(f, at(1, 2)));
});

add("S27", ["M30"], "kontrakt", "hændelser efter now påvirker ikke resultatet", (f) => {
  const r = reference(f, at(0, 2));
  is(r, "klaret_i_dag");
  assert.ok(codes(r).includes("fremtidig"));
});

add("S28", ["M31"], "kontrakt", "ukendt opgaveversion er aldrig mestringsevidens (K1)", (f) => {
  const r = run(f, inp(mastered().map((x) => ({ ...x, question_hash: null }))), at(1, 2));
  not(r, "mestret", "klaret_i_dag");
  assert.ok(codes(r).includes("ukendt_version"));
});

add("S29", ["M22"], "kontrakt", "manglende tidspunkt kan ikke opfylde en tidsregel", (f) => {
  const r = run(f, inp([...dayOne(), a("s3", 1, 1, true, { answered_at: null })]), at(5, 0));
  is(r, "klaret_i_dag");
  assert.ok(codes(r).includes("ingen_tid"));
});

add("S30", ["M32"], "kontrakt", "lærervurdering gælder, sletter intet, og ny evidens tæller igen", (f) => {
  const j = { teacher_judgements: [{ at: at(0, 5), state: "mestret", reason: "mundtlig prøve" }] };
  const r = run(f, inp(dayOne(), j), at(0, 6));
  is(r, "mestret");
  atMost(r, "middel");
  is(run(f, inp([...dayOne(), review("m4", 3, 0, false)], j), at(3, 1)), "genopfrisk");
});

add("S31", ["M3"], "kontrakt", "terperi: ti korrekte på én time er ikke mestring", (f) => {
  const h = ["s1", "m1", "s2", "m2", "s3", "m3", "s4", "m4", "s5", "m5"].map((q, i) => a(q, 0, 1 + i * 0.1));
  const r = run(f, inp(h), at(0, 3));
  is(r, "klaret_i_dag");
  assert.ok(r.insufficiency.includes("mangler_forsinkelse"));
});

add("S32", ["M1"], "kontrakt", "forkert diagnostik er aldrig negativ, heller ikke efter undervisning", (f) => {
  const diag = [a("m5", 0, 3, false, { mode: "diagnostic" }), a("m6", 2, 0, false, { mode: "diagnostic" })];
  is(run(f, inp(diag), at(3, 0)), "ikke_påvist");
  is(run(f, inp([...mastered(), a("m6", 3, 0, false, { mode: "diagnostic" })]), at(3, 1)), "mestret");
});

// ------------------------------------------------------------------------------- Regler og grænsetilfælde

add("G01", ["M3"], "pilot", "forsinkelse: lige under grænsen er ikke nok, lige over er nok", (f) => {
  const reached = 1.2; // klaret_i_dag nås ved det andet tjek på dag 0
  not(run(f, inp([...dayOne(), a("s3", 0, reached + 19.99)]), at(2, 0)), "mestret");
  is(run(f, inp([...dayOne(), a("s3", 0, reached + 20.01)]), at(2, 0)), "mestret");
});

add("G02", ["M3"], "pilot", "ny øvelse nulstiller forsinkelsesuret", (f) => {
  not(run(f, inp([...dayOne(), a("m5", 1, 0.5, true, { mode: "practice" }), a("s3", 1, 1)]), at(1, 2)), "mestret");
});

add("G03", ["M2"], "kontrakt", "påvisning kan ikke bekræftes med den samme opgave", (f) => {
  const d0 = [a("s1", 0, 0, true, { mode: "diagnostic" }), a("m2", 0, 0.1, true, { mode: "diagnostic" })];
  not(run(f, input([...d0, a("s1", 1, 1)]), at(1, 2)), "mestret");
});

add("G04", ["M23"], "kontrakt", "mestring kræver dækning af kritiske delmål", (f) => {
  const r = run(f, inp([a("s1", 0, 1), a("m1", 0, 1.1), a("s3", 1, 1)]), at(1, 2));
  not(r, "mestret");
  assert.ok(r.insufficiency.includes("mangler_dækning"));
});

add("G05", ["M25"], "kontrakt", "sandt/falsk og lille match par er hverken positiv eller negativ evidens", (f) => {
  const forms = ["tf1", "tf2", "mp3"];
  for (const ok of [true, false]) {
    const r = run(f, inp([...mastered(), ...forms.map((q, i) => a(q, 2, i, ok))]), at(3, 0));
    is(r, "mestret");
    assert.equal(codes(r).filter((c) => c === "gættelig_form").length, 3);
  }
  not(run(f, inp([a("tf1", 0, 1), a("tf2", 0, 1.1), a("mp3", 1, 2)]), at(1, 3)), "klaret_i_dag", "mestret");
});

add("G06", ["M17"], "kontrakt", "delvise svar er hverken positiv eller negativ evidens", (f) => {
  const r = run(f, inp([...mastered(), review("m4", 4, 0, "partial")]), at(4, 1));
  is(r, "mestret");
  assert.ok(codes(r).includes("delvis"));
});

add("G07", ["M6"], "kontrakt", "ukendte hints er hverken positiv eller negativ evidens", (f) => {
  const r = run(f, inp([...dayOne(), a("s3", 1, 1, true, { hints_used: null })]), at(1, 2));
  not(r, "mestret");
  assert.ok(codes(r).includes("hints_ukendt"));
  is(run(f, inp([...mastered(), review("m4", 3, 0, false, { hints_used: null })]), at(3, 1)), "mestret");
});

add("G08", ["M24"], "kontrakt", "holdt-tilbage-opgaver påvirker aldrig folden", (f) => {
  for (const ok of [true, false]) {
    const r = run(f, inp([...mastered(), a("m4", 3, 0, ok, { held_out: true })]), at(3, 1));
    is(r, "mestret");
    assert.deepEqual(core(r), core(reference(f, at(3, 1))));
    assert.ok(codes(r).includes("holdt_tilbage"));
  }
});

add("G09", ["M19"], "kontrakt", "evidens fra et andet mål påvirker aldrig målet", (f) => {
  const r = run(f, inp(mastered().map((x) => ({ ...x, objective_id: "andet" }))), at(1, 2));
  assert.ok(["ikke_påvist", "øver"].includes(r.state));
  assert.equal(r.excluded.length, 5);
  assert.ok(codes(r).every((c) => c === "andet_mål"));
});

add("G10", ["M13"], "kontrakt", "misopfattelse ophæves af korrekt svar på samme misopfattelse", (f) => {
  const r = run(f, inp([...misconception(), a("s1", 0, 1, true, { misconception_type: "x" }), a("m2", 0, 1.1)]), at(0, 2));
  is(r, "klaret_i_dag");
  assert.ok(!hasFlag(r, "misopfattelse"));
});

add("G11", ["M27"], "kontrakt", "tre øvelsesfejl giver hjælpeflag og ingen negativ tilstand", (f) => {
  const r = run(f, inp(["m1", "m3", "m5"].map((q, i) => a(q, 0, 0.5 + i / 10, false, { mode: "practice" }))), at(0, 2));
  is(r, "øver");
  assert.ok(hasFlag(r, "brug_for_hjælp"));
});

add("G12", ["M5"], "kontrakt", "næsten-identiske varianter tæller som én opgave", (f) => {
  const r = run(f, inp([a("s1", 0, 1), a("s2", 0, 1.1), a("s3", 1, 2)].map((x) => ({ ...x, variant_group: "v" }))), at(1, 3));
  not(r, "klaret_i_dag", "mestret");
  atMost(r, "lav");
});

add("G13", ["M23"], "pilot", "manglende gætteloft behandles konservativt", (f) => {
  not(run(f, inp(mastered().map((x) => ({ ...x, guess_ceiling_partial: null }))), at(1, 2)), "klaret_i_dag", "mestret");
});

add("G14", ["M33"], "pilot", "parametrene læses fra konfigurationen", (f) => {
  const strict = { ...PILOT, version: "pilot-0.2-streng", P_DELAY: 60 * HOUR };
  const r = run(f, inp(mastered()), at(1, 2), strict);
  not(r, "mestret");
  assert.equal(r.params_version, strict.version);
  assert.equal(reference(f, at(1, 2)).params_version, PILOT.version);
});

add("G15", ["M20", "M11"], "kontrakt", "hver overgang er forklaret uden negativ omtale", (f) => {
  const r = run(f, inp([...mastered(), review("m4", 8, 0, false)]), at(8, 1));
  assert.ok(r.transitions.length >= 3);
  assert.equal(r.transitions.at(-1).to, r.state);
  for (let i = 1; i < r.transitions.length; i++) assert.equal(r.transitions[i].from, r.transitions[i - 1].to);
  for (const t of r.transitions) assert.doesNotMatch(t.explanation, NEGATIVE_TEXT);
});

add("G16", ["M22"], "kontrakt", "manglende mål giver eksplicit fejl, ikke en tilstand", (f) => {
  for (const o of [null, {}, { objective_id: "" }]) assert.equal(run(f, { ...input([]), objective: o }, at(0, 0)).error, "mangler_mål");
});

add("G17", ["M3"], "pilot", "forsinkelse måles også fra klaret i dag, selv om øvelsen er gammel", (f) => {
  const h = [a("m6", 0, 0, true, { mode: "practice" }), a("s1", 3, 1), a("m2", 3, 1.1), a("s3", 3, 1.2)];
  is(run(f, inp(h), at(3, 2)), "klaret_i_dag");
});

add("G18", ["M34"], "kontrakt", "hver post kan spores: talt eller udelukket med kode", (f) => {
  const h = [...mastered(), a("m5", 2, 0, true, { hints_used: 2 }), a("m6", 2, 1, "ungraded")];
  const r = run(f, inp(h), at(3, 0));
  const known = new Set(h.map((x) => x.attempt_id));
  for (const id of r.counted_evidence) assert.ok(known.has(id));
  for (const e of r.excluded) assert.ok(known.has(e.attempt_id));
  for (const id of ["s1@0+1", "m2@0+1.2", "s3@1+1"]) assert.ok(r.counted_evidence.includes(id), `${id} bærer mestringen`);
  assert.equal(r.excluded.find((e) => e.attempt_id === "m5@2+0")?.code, "assisteret");
  assert.equal(r.excluded.find((e) => e.attempt_id === "m6@2+1")?.code, "ikke_bedømt");
});

// --------------------------------------------------------------------- Egenskabs- og metamorfe tests (seedet)

const Q = ["s1", "s2", "s3", "s4", "s5", "m1", "m2", "m3", "m4", "m5", "a1"];
const MODES = ["check", "check", "check", "review", "practice", "diagnostic", "application", "quiz_v1"];

export function randomHistory(seed) {
  const rand = rng(seed);
  const pick = (l) => l[Math.floor(rand() * l.length)];
  const n = 1 + Math.floor(rand() * 14);
  const atts = [];
  let h = 0;
  for (let i = 0; i < n; i++) {
    h += 0.05 + rand() * (rand() < 0.4 ? 40 : 1);
    atts.push(a(pick(Q), 0, Number(h.toFixed(3)), rand() < 0.7, {
      attempt_id: `x${String(i).padStart(2, "0")}`, mode: pick(MODES), hints_used: rand() < 0.15 ? 1 : 0,
    }));
  }
  return { atts, now: at(0, Number((h + 1).toFixed(3))), rand };
}
const each = (n, fn) => {
  for (let s = 1; s <= n; s++) {
    try { fn(randomHistory(s), s); } catch (e) { e.message = `[seed ${s}] ${e.message}`; throw e; }
  }
};
/** Uden ankeret kunne en fold, der altid svarer ikke_påvist, bestå relationerne uden indhold. */
const anchor = (f) => is(reference(f, at(1, 2)), "mestret");
const prop = (id, crit, title, fn) => add(id, crit, "kontrakt", title, (f) => { anchor(f); fn(f); });

prop("P01", ["M18"], "determinisme: samme input giver byte-identisk resultat", (f) => {
  each(60, ({ atts, now }) => assert.equal(JSON.stringify(run(f, inp(atts), now)), JSON.stringify(run(f, inp(atts), now))));
});
prop("P02", ["M30"], "rækkefølgen af input er ligegyldig", (f) => {
  each(60, ({ atts, now, rand }) => assert.deepEqual(run(f, inp(shuffle(atts, rand)), now), run(f, inp(atts), now)));
});
prop("P03", ["M29"], "idempotens: gentagne leverancer ændrer ikke vurderingen", (f) => {
  each(60, ({ atts, now }) => assert.deepEqual(core(run(f, inp([...atts, ...atts, atts[0]]), now)), core(run(f, inp(atts), now))));
});
prop("P04", ["M14", "M21", "M26"], "niveau, XP, svartid og hjælpemidler ændrer intet", (f) => {
  each(60, ({ atts, now, rand }) => {
    const noisy = atts.map((x) => ({ ...x, presented_interval_ms: rand() < 0.5 ? null : rand() * 1e7, accommodations: ["oplæsning"] }));
    assert.deepEqual(core(run(f, { ...inp(noisy), working_level: 9000, xp: 1e6, coins: 5 }, now)), core(run(f, inp(atts), now)));
  });
});
prop("P05", ["M1", "M15"], "forkerte diagnostiske svar og quizsvar ændrer aldrig tilstanden", (f) => {
  each(60, ({ atts, now }) => {
    const last = Date.parse(now) - 60_000;
    const extra = ["diagnostic", "quiz_v1"].map((mode, i) =>
      a("m6", 0, 0, false, { attempt_id: `y${i}`, mode, answered_at: new Date(last + i).toISOString() }));
    assert.equal(run(f, inp([...atts, ...extra]), now).state, run(f, inp(atts), now).state);
  });
});
prop("P06", ["M30"], "replay til tidspunkt t svarer til kun at kende hændelserne til og med t", (f) => {
  each(60, ({ atts }) => {
    const mid = atts[Math.floor(atts.length / 2)].answered_at;
    const known = atts.filter((x) => Date.parse(x.answered_at) <= Date.parse(mid));
    assert.deepEqual(core(run(f, inp(atts), mid)), core(run(f, inp(known), mid)));
  });
});
prop("P07", ["M35"], "tidsforskydning af hele forløbet ændrer ikke vurderingen", (f) => {
  const shift = (t) => new Date(Date.parse(t) + 14 * DAY).toISOString();
  each(60, ({ atts, now }) => {
    const moved = input(atts.map((x) => ({ ...x, answered_at: shift(x.answered_at) })), { exposures: [{ ...exposure(0, 0), at: shift(at(0, 0)) }] });
    assert.deepEqual(core(run(f, moved, shift(now))), core(run(f, inp(atts), now)));
  });
});
prop("P08", ["M27"], "monotoni: ét ekstra korrekt, gyldigt tjek sænker aldrig en påvist tilstand", (f) => {
  each(60, ({ atts, now }) => {
    const before = run(f, inp(atts), now).state;
    const after = run(f, inp([...atts, a("s6", 0, 0, true, { attempt_id: "z", answered_at: now })]), now);
    if (before === "mestret") is(after, "mestret");
    if (before === "klaret_i_dag" || before === "formodet_kendt") not(after, "ikke_påvist", "øver", "genopfrisk");
  });
});
prop("P09", ["M5"], "vilkårligt mange svar på én opgave giver aldrig mestring (1-60 svar, op til 120 dage)", (f) => {
  for (let s = 1; s <= 40; s++) {
    const rand = rng(s);
    const atts = Array.from({ length: 1 + Math.floor(rand() * 60) }, (_, i) =>
      a("s1", Math.floor(rand() * 120), rand() * 8, true, { attempt_id: `r${i}`, mode: rand() < 0.5 ? "check" : "review" }));
    const r = run(f, inp(atts), at(121, 0));
    not(r, "mestret", "klaret_i_dag");
    atMost(r, "lav");
  }
});
prop("P10", ["M22"], "ugyldige input giver aldrig undtagelse eller mestring", (f) => {
  const junk = [null, undefined, 0, "", "x", [], {}, NaN, -1, true, { attempt_id: null }, { attempt_id: "j", answered_at: "ikke-en-dato" }];
  for (let s = 1; s <= 80; s++) {
    const rand = rng(s);
    const j = () => junk[Math.floor(rand() * junk.length)];
    const atts = Array.from({ length: 8 }, (_, i) => {
      if (rand() < 0.4) return j();
      const x = a("s1", 0, i, true, { attempt_id: `k${i}` });
      const keys = Object.keys(x);
      x[keys[Math.floor(rand() * keys.length)]] = j();
      return x;
    });
    const broken = { objective: OBJECTIVE, attempts: rand() < 0.1 ? j() : atts, exposures: j(), teacher_judgements: j(), item_flag_changes: j(), grading_corrections: j() };
    const r = run(f, broken, at(1, 0));
    assert.ok(STATES.includes(r.state));
    not(r, "mestret");
  }
});
prop("P11", ["M36"], "invariant: mestret hviler altid på gyldig evidens fra flere opgaver og dage", (f) => {
  each(150, ({ atts, now }) => {
    const r = run(f, inp(atts), now);
    if (r.state !== "mestret") return;
    const counted = atts.filter((x) => r.counted_evidence.includes(x.attempt_id));
    assert.ok(new Set(counted.map((x) => x.question_hash)).size >= 3);
    assert.ok(counted.every((x) => x.hints_used === 0 && x.mode !== "practice" && x.mode !== "quiz_v1"));
    const t = counted.map((x) => Date.parse(x.answered_at));
    assert.ok(Math.max(...t) - Math.min(...t) >= PILOT.P_DELAY);
  });
});
