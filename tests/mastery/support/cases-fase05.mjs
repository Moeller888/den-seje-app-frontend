// FASE 0.5: regressionstests for de nye, valgfrie parametre. De 70 + 23 tidligere tilfælde er uændrede.
// Parametrene er HYPOTESER (E8 afventer). Derfor har tilfældene basis "pilot": de prøver, at hypotesen er implementeret
// som beskrevet, ikke at den er godkendt. Undtagelse: Y01 og Y10 (standardværdier og validering) er "kontrakt".
import assert from "node:assert/strict";
import { attempt as a, input, run, at, PILOT, CONFIDENCE, HOUR } from "./contract.mjs";
import { randomHistory } from "./cases.mjs";

export const caseList = [];
const add = (id, crit, basis, title, fn) => caseList.push({ id, crit, basis, title, fn });

const is = (r, s) => assert.equal(r.state, s);
const not = (r, ...s) => assert.ok(!s.includes(r.state), `tilstanden må ikke være ${r.state}`);
const core = (r) => ({ state: r.state, confidence: r.confidence, flags: [...r.flags].sort(), insufficiency: [...r.insufficiency].sort(), counted: r.counted_evidence });
const inp = (atts, x = {}) => input(atts, { exposures: [{ at: at(0, 0), source: "app", content_version: "v1" }], ...x });
const P = (x) => ({ ...PILOT, version: "test-fase05", ...x });
const dayOne = () => [a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }), a("s1", 0, 1), a("m2", 0, 1.2)];

add("Y01", ["M30"], "kontrakt", "de nye parametre med standardværdier giver præcis pilotreglen (baseline bevaret)", (f) => {
  const explicit = P({ version: PILOT.version, P_REPEAT_FAIL_COUNTS: false, P_RETENTION_STRICT: false, P_DELAYED_QUALITY_WAIVER: false, P_DELAYED_MIN_SPACING: PILOT.P_DELAY, P_CONFIDENCE_MODEL: "v1" });
  for (let s = 1; s <= 300; s++) {
    const { atts, now } = randomHistory(s);
    assert.deepEqual(core(run(f, inp(atts), now, explicit)), core(run(f, inp(atts), now, PILOT)), `seed ${s}`);
  }
});

add("Y02", ["M3", "M5"], "pilot", "P_REPEAT_FAIL_COUNTS: et forkert tjek på en genbrugt opgave er modstridende evidens", (f) => {
  const h = [...dayOne(), a("s1", 1, 1, false), a("m3", 1, 1.2), a("s3", 1, 1.4)]; // s1 blev talt på dag 0
  is(run(f, inp(h), at(1, 2)), "mestret"); // pilotreglen: fejlen på s1 udelukkes (samme_opgave), m3 bliver forsinket tjek
  const r = run(f, inp(h), at(1, 2), P({ P_REPEAT_FAIL_COUNTS: true }));
  not(r, "mestret");
  assert.ok(!r.excluded.some((e) => e.attempt_id === h[4].attempt_id), "den forkerte besvarelse må ikke være udelukket");
});

add("Y03", ["M5"], "pilot", "P_REPEAT_FAIL_COUNTS ændrer intet for KORREKTE svar på genbrugte opgaver (§6.3 gælder fortsat)", (f) => {
  const h = [...dayOne(), a("s1", 1, 1)];
  const r = run(f, inp(h), at(1, 2), P({ P_REPEAT_FAIL_COUNTS: true }));
  not(r, "mestret");
  assert.ok(r.excluded.some((e) => e.attempt_id === h[4].attempt_id && e.code === "samme_opgave"));
});

add("Y04", ["M3"], "pilot", "P_RETENTION_STRICT: det forsinkede tjek skal være første besvarelse i målet efter pausen", (f) => {
  const strict = P({ P_RETENTION_STRICT: true });
  const h = [...dayOne(), a("s1", 1, 1), a("s3", 1, 1.2)]; // s1 udelukkes (samme opgave), men eleven så opgaven og feedback
  is(run(f, inp(h), at(1, 2)), "mestret");
  const r = run(f, inp(h), at(1, 2), strict);
  is(r, "klaret_i_dag");
  assert.equal(r.next_due, at(1, 21.2)); // 20 timer efter seneste besvarelse (s3 kl. 1,2)
  is(run(f, inp([...h, a("s5", 2, 1)]), at(2, 2), strict), "mestret");
  const invalid = [...dayOne(), a("m5", 1, 1, true, { item_valid: false }), a("s3", 1, 1.2)]; // ugyldig opgave før tjekket
  is(run(f, inp(invalid), at(1, 2)), "mestret");
  is(run(f, inp(invalid), at(1, 2), strict), "klaret_i_dag");
});

add("Y05", ["M3"], "pilot", "P_DELAYED_MIN_SPACING: to forsinkede tjek skal ligge mindst den angivne tid fra hinanden", (f) => {
  const p = P({ P_DELAYED_CHECKS: 2, P_DELAYED_MIN_SPACING: 72 * HOUR });
  const h = [...dayOne(), a("s3", 1, 1), a("s5", 2, 1)];
  not(run(f, inp(h), at(2, 2), p), "mestret"); // 24 timer imellem
  is(run(f, inp(h), at(2, 2), P({ P_DELAYED_CHECKS: 2 })), "mestret"); // uden kravet
  is(run(f, inp([...h, a("s6", 4, 1)]), at(4, 2), p), "mestret"); // 72 timer efter det første
});

add("Y06", ["M4"], "pilot", "P_DELAYED_QUALITY_WAIVER: antal forsinkede tjek følger basisevidensens kvalitet (1, 2 eller 3)", (f) => {
  const p = P({ P_DELAYED_CHECKS: 2, P_DELAYED_QUALITY_WAIVER: true });
  const high = [a("s1", 0, 1), a("s2", 0, 1.2)]; // to stærke, to delmål: høj kvalitet
  is(run(f, inp([...high, a("s3", 1, 1)]), at(1, 2), p), "mestret");
  not(run(f, inp([...high, a("m3", 1, 1)]), at(1, 2), p), "mestret"); // svagt første forsinkede tjek: 2 kræves
  const mid = [a("s1", 0, 1), a("m2", 0, 1.2)]; // én stærk, men variation: middel
  not(run(f, inp([...mid, a("s3", 1, 1)]), at(1, 2), p), "mestret");
  is(run(f, inp([...mid, a("s3", 1, 1), a("s5", 2, 1)]), at(2, 2), p), "mestret");
  const weak = { guess_ceiling_partial: 0.1 };
  const low = [a("s1", 0, 1), a("s3", 0, 1.2, true, weak)]; // én stærk, samme delmål og evidenstype: lav
  not(run(f, inp([...low, a("s5", 1, 1), a("s2", 2, 1)]), at(2, 2), p), "mestret");
  is(run(f, inp([...low, a("s5", 1, 1), a("s2", 2, 1), a("s4", 3, 1)]), at(3, 2), p), "mestret");
});

add("Y07", ["M17"], "pilot", "sikkerhedsmodel v2: fejl før mestringen forhindrer 'høj' (v1 ser kun de seneste 3)", (f) => {
  const v2 = P({ P_CONFIDENCE_MODEL: "v2" });
  const shaky = [a("s1", 0, 1, false), a("m1", 0, 1.1, false), a("s2", 0, 1.2), a("m2", 0, 1.3), a("s3", 1, 1), a("s4", 8, 1, true, { mode: "review" })];
  const r1 = run(f, inp(shaky), at(8, 2));
  is(r1, "mestret");
  assert.equal(r1.confidence, "høj");
  assert.equal(run(f, inp(shaky), at(8, 2), v2).confidence, "middel");
  const clean = [a("s1", 0, 1), a("m2", 0, 1.2), a("s3", 1, 1), a("s4", 8, 1, true, { mode: "review" })];
  assert.equal(run(f, inp(clean), at(8, 2), v2).confidence, "høj");
});

add("Y08", ["M17"], "pilot", "sikkerhedsmodel v2 giver aldrig højere sikkerhed end v1 og ændrer aldrig tilstanden", (f) => {
  const v2 = P({ P_CONFIDENCE_MODEL: "v2" });
  for (let s = 1; s <= 300; s++) {
    const { atts, now } = randomHistory(s);
    const r1 = run(f, inp(atts), now), r2 = run(f, inp(atts), now, v2);
    assert.equal(r2.state, r1.state, `seed ${s}`);
    assert.ok(CONFIDENCE.indexOf(r2.confidence) <= CONFIDENCE.indexOf(r1.confidence), `seed ${s}: ${r2.confidence} > ${r1.confidence}`);
  }
});

add("Y09", ["M3"], "pilot", "øvelse lige før et tjek genstarter uret i alle konfigurationer (retention efter genopfriskning tæller ikke)", (f) => {
  const h = [...dayOne(), a("m5", 1, 0.8, true, { mode: "practice" }), a("s3", 1, 1)];
  for (const p of [PILOT, P({ P_DELAYED_CHECKS: 2, P_DELAYED_REQUIRE_STRONG: true, P_RETENTION_STRICT: true, P_REPEAT_FAIL_COUNTS: true })]) {
    not(run(f, inp(h), at(1, 2), p), "mestret");
  }
});

add("Y10", ["M30"], "kontrakt", "ugyldige værdier for de nye parametre giver en kontrolleret fejl", (f) => {
  for (const bad of [{ P_RETENTION_STRICT: "ja" }, { P_REPEAT_FAIL_COUNTS: 1 }, { P_DELAYED_MIN_SPACING: PILOT.P_DELAY - 1 }, { P_DELAYED_MIN_SPACING: Infinity },
    { P_CONFIDENCE_MODEL: "v3" }, { P_DELAYED_QUALITY_WAIVER: true, P_DELAYED_STRONG_WAIVER: true }]) {
    assert.deepEqual(f(inp([a("s1", 0, 1)]), P(bad), at(0, 2)), { error: "ugyldige_parametre" }, JSON.stringify(bad));
  }
});

// Tilføjet efter mutationsprøven FASE 0.5: fire overlevende mutanter, som ikke er ækvivalente.
add("Y11", ["M3"], "kontrakt", "en registreret eksponering lige før et tjek genstarter uret (spec R3)", (f) => {
  const h = [...dayOne(), a("s3", 1, 1)];
  is(run(f, inp(h), at(1, 2)), "mestret");
  const exp = { exposures: [{ at: at(0, 0), source: "app", content_version: "v1" }, { at: at(1, 0.9), source: "app", content_version: "v1" }] };
  not(run(f, input(h, exp), at(1, 2)), "mestret");
});

add("Y12", ["M3"], "kontrakt", "hjælp (også ukendt hjælp) lige før et tjek genstarter uret (spec R3)", (f) => {
  for (const x of [{ hints_used: 1 }, { hints_used: null }]) {
    const h = [...dayOne(), a("m5", 1, 0.9, true, x), a("s3", 1, 1)];
    not(run(f, inp(h), at(1, 2)), "mestret");
  }
});

add("Y13", ["M17"], "pilot", "sikkerhedsmodel v2: 'høj' kræver evidens på mindst 3 forskellige dage", (f) => {
  const v2 = P({ P_CONFIDENCE_MODEL: "v2" });
  const early = { exposures: [{ at: at(0, -8), source: "app", content_version: "v1" }] };
  // Basis kl. 00:30 og forsinket tjek kl. 21:48 samme (UTC-)dag, repetition 8 dage senere: kun 2 dage.
  const h = [a("s1", 0, -7.5), a("m2", 0, -7.3), a("s3", 0, 13.8), a("s4", 9, 0, true, { mode: "review" })];
  const r1 = run(f, input(h, early), at(9, 1));
  is(r1, "mestret");
  assert.equal(r1.confidence, "høj");
  assert.equal(run(f, input(h, early), at(9, 1), v2).confidence, "middel");
});

add("Y14", ["M17"], "pilot", "sikkerhedsmodel v2: 'høj' kræver mindst 2 forskellige stærke opgaver", (f) => {
  const v2 = P({ P_CONFIDENCE_MODEL: "v2" });
  const h = [a("s1", 0, 1), a("m2", 0, 1.2), a("m3", 1, 1), a("m4", 8, 1, true, { mode: "review" })];
  const r1 = run(f, inp(h), at(8, 2));
  is(r1, "mestret");
  assert.equal(r1.confidence, "høj");
  assert.equal(run(f, inp(h), at(8, 2), v2).confidence, "middel");
});
