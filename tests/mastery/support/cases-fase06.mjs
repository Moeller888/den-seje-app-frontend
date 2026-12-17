// FASE 0.6: tests for motor 0.3.0's nye, valgfrie parametre. Basis "kontrakt": standardværdier og validering.
// Basis "pilot": de prøver, at en hypotese er implementeret som beskrevet, ikke at den er godkendt (E8, DEL 8, DEL 9).
import assert from "node:assert/strict";
import { attempt as a, input, run, at, PILOT } from "./contract.mjs";
import { randomHistory } from "./cases.mjs";

export const caseList = [];
const add = (id, crit, basis, title, fn) => caseList.push({ id, crit, basis, title, fn });

const is = (r, s) => assert.equal(r.state, s);
const core = (r) => ({ state: r.state, confidence: r.confidence, flags: [...r.flags].sort(), insufficiency: [...r.insufficiency].sort(), counted: r.counted_evidence });
const inp = (atts, x = {}) => input(atts, { exposures: [{ at: at(0, 0), source: "app", content_version: "v1" }], ...x });
const P = (x) => ({ ...PILOT, version: "test-fase06", ...x });
const dayOne = () => [a("m1", 0, 0.2, false, { mode: "practice" }), a("s4", 0, 0.3, true, { mode: "practice" }), a("s1", 0, 1), a("m2", 0, 1.2)];
const excl = (r, att) => r.excluded.find((e) => e.attempt_id === att.attempt_id)?.code ?? null;
const extraItem = (name, day, hour, ok = true) => a("s5", day, hour, ok, { question_id: `q-${name}`, question_hash: `hash-${name}` });

add("Y15", ["M30"], "kontrakt", "de nye parametre i 0.3.0 med standardværdier giver præcis pilotreglen", (f) => {
  const explicit = P({ version: PILOT.version, P_REPEAT_FAIL_DEDUP: false, P_MASTERY_RECENT_WINDOW: 0, P_MASTERY_RECENT_MIN: 0 });
  for (let s = 1; s <= 300; s++) {
    const { atts, now } = randomHistory(s);
    assert.deepEqual(core(run(f, inp(atts), now, explicit)), core(run(f, inp(atts), now, PILOT)), `seed ${s}`);
  }
});

add("Y16", ["M30"], "kontrakt", "ugyldige værdier af de nye parametre afvises eksplicit", (f) => {
  const h = dayOne();
  for (const bad of [
    { P_REPEAT_FAIL_DEDUP: true }, // dedup uden P_REPEAT_FAIL_COUNTS er meningsløst
    { P_REPEAT_FAIL_COUNTS: true, P_REPEAT_FAIL_DEDUP: "ja" },
    { P_MASTERY_RECENT_WINDOW: 51 }, { P_MASTERY_RECENT_WINDOW: 2.5 }, { P_MASTERY_RECENT_WINDOW: -1 },
    { P_MASTERY_RECENT_MIN: 1.5 }, { P_MASTERY_RECENT_MIN: -0.1 }, { P_MASTERY_RECENT_MIN: Number.NaN },
  ]) assert.deepEqual(f(inp(h), P(bad), at(0, 2)), { error: "ugyldige_parametre" }, JSON.stringify(bad));
});

add("Y17", ["M3", "M5"], "pilot", "P_REPEAT_FAIL_DEDUP: samme fejl på samme opgave igen tæller ikke som ny observation; fejl efter korrekt tæller", (f) => {
  const w1 = a("s1", 1, 1, false), w2 = a("s1", 1, 1.2, false);
  const h = [...dayOne(), w1, w2]; // s1 var korrekt på dag 0
  const only = run(f, inp(h), at(1, 2), P({ P_REPEAT_FAIL_COUNTS: true }));
  assert.equal(excl(only, w1), null);
  assert.equal(excl(only, w2), null, "uden dedup tæller begge fejl");
  const dd = run(f, inp(h), at(1, 2), P({ P_REPEAT_FAIL_COUNTS: true, P_REPEAT_FAIL_DEDUP: true }));
  assert.equal(excl(dd, w1), null, "fejl efter et korrekt svar er modstridende evidens og tæller");
  assert.equal(excl(dd, w2), "samme_opgave", "fejl efter fejl på samme opgave er ikke en uafhængig observation");
});

add("Y18", ["M3"], "pilot", "P_REPEAT_FAIL_DEDUP: gentagelser af samme fejl får ikke uforholdsmæssig vægt i genopfrisk", (f) => {
  const h = [...dayOne(), a("m3", 1, 1), a("s1", 2, 1, false), a("s1", 2, 1.2, false), a("s1", 2, 1.4, false)];
  is(run(f, inp(h.slice(0, 5)), at(1, 2), P({ P_REPEAT_FAIL_COUNTS: true })), "mestret");
  is(run(f, inp(h), at(2, 2), P({ P_REPEAT_FAIL_COUNTS: true })), "øver"); // tre fejl på én opgave: tilbage til øver
  is(run(f, inp(h), at(2, 2), P({ P_REPEAT_FAIL_COUNTS: true, P_REPEAT_FAIL_DEDUP: true })), "genopfrisk"); // én observation
});

add("Y19", ["M5", "M8"], "pilot", "P_MASTERY_RECENT_WINDOW: tidligere fejl blokerer mestring, men glider ud af vinduet, så reel læring anerkendes", (f) => {
  const fails = ["s2", "s3", "s5", "s6"].map((q, i) => a(q, 0, 0.5 + i * 0.05, false));
  const h1 = [...fails, ...dayOne(), a("m3", 1, 1)];
  const W = P({ P_MASTERY_RECENT_WINDOW: 8, P_MASTERY_RECENT_MIN: 0.75 });
  is(run(f, inp(h1), at(1, 2)), "mestret"); // pilotreglen ser kun den seneste række
  is(run(f, inp(h1), at(1, 2), W), "klaret_i_dag"); // 3 af 7 seneste tjek korrekte
  const h2 = [...h1, a("m4", 2, 1), a("m5", 2, 1.2), a("m6", 2, 1.4)];
  is(run(f, inp(h2), at(2, 2), W), "klaret_i_dag");
  const h3 = [...h2, extraItem("x1", 3, 1)];
  is(run(f, inp(h3), at(3, 2), W), "mestret"); // 7 af 8 seneste korrekte: de gamle fejl er gledet ud
});

add("Y20", ["M30"], "pilot", "P_MASTERY_RECENT_WINDOW ændrer intet for en ren historik", (f) => {
  const h = [...dayOne(), a("m3", 1, 1)];
  const W = P({ P_MASTERY_RECENT_WINDOW: 8, P_MASTERY_RECENT_MIN: 0.75 });
  assert.deepEqual(core(run(f, inp(h), at(1, 2), W)), core(run(f, inp(h), at(1, 2))));
});
