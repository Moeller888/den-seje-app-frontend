// FASE 0.8 DEL 9: tests for den isolerede prototype "vurderingssikkerhed med fremgangspunkt". KUN SYNTETISK.
// Prototypen er IKKE standard; motoren er uændret. Testene beskriver adfærd, ikke empiriske sandsynligheder.
//   node --test tests/mastery/sikkerhed-fremgang.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sikkerhedMedFremgang } from "../../tools/mastery-fold/sikkerhed-fremgang.mjs";
import { foldMastery } from "../../tools/mastery-fold/fold.mjs";
import { attempt, input, at, PILOT } from "./support/contract.mjs";

const vurder = (atts, nowDay) => {
  const inp = input(atts);
  const out = foldMastery(inp, PILOT, at(nowDay, 0));
  return { s: sikkerhedMedFremgang(inp, out, PILOT, at(nowDay, 0)), motor: out };
};
const ok = (q, d, h = 1, x = {}) => attempt(q, d, h, true, x);
const fejl = (q, d, h = 1, x = {}) => attempt(q, d, h, false, x);

test("F01 kompetent fra begyndelsen: fremgangspunkt ved start og høj sikkerhed efter retention", () => {
  const { s } = vurder([ok("s1", 0), ok("s2", 0, 1.1), ok("s3", 2), ok("s4", 9)], 10);
  assert.equal(s.fremgangspunkt, at(0, 1));
  assert.equal(s.sikkerhed, "høj");
});

test("F02 langsom fremgang: tidlige fejl bevares og sænker kun midlertidigt; høj kan nås", () => {
  const tidlig = [fejl("s1", 0), fejl("s2", 1), fejl("s3", 2)];
  const kort = vurder([...tidlig, ok("s4", 4), ok("s5", 5), ok("s6", 12)], 13).s;
  assert.equal(kort.fremgangspunkt, at(4, 1));
  assert.equal(kort.sikkerhed, "middel", kort.begrundelse.join("; "));
  assert.equal(kort.historik.filter((h) => !h.korrekt).length, 3, "fejlene er bevaret i historikken");
  const lang = vurder([...tidlig, ok("s4", 4), ok("s5", 5), ok("s6", 12), ok("s1", 20, 1, { attempt_id: "s1-sen" })], 21).s;
  assert.equal(lang.sikkerhed, "høj");
});

test("F03 pludselig reel fremgang: mange fejl, derefter en fuldført serie → nyt fremgangspunkt", () => {
  const atts = [0, 1, 2, 3, 4, 5].map((d) => fejl(d % 2 ? "s2" : "s1", d, 1, { attempt_id: `f${d}` }));
  const r = vurder([...atts, ok("s3", 7), ok("s4", 8), ok("s5", 15), ok("s6", 23)], 24).s;
  assert.equal(r.fremgangspunkt, at(7, 1));
  assert.equal(r.sikkerhed, "høj");
});

test("F04 midlertidig succes: fejl efter fremgangspunktet uden genopretning giver lav", () => {
  const r = vurder([ok("s1", 0), ok("s2", 1), fejl("s3", 3), fejl("s4", 4)], 5).s;
  assert.equal(r.fremgangspunkt, at(0, 1));
  assert.equal(r.sikkerhed, "lav");
});

test("F05 tilbagevendende misopfattelse: bryder fremgangen (lav); en ny serie giver højst middel, aldrig høj", () => {
  const grund = [fejl("s1", 0, 1, { misconception_type: "fortegn" }), ok("s2", 2), ok("s3", 3), ok("s4", 10), fejl("s5", 12, 1, { misconception_type: "fortegn" })];
  const brudt = vurder(grund, 12.5).s;
  assert.equal(brudt.sikkerhed, "lav");
  assert.ok(brudt.begrundelse.some((b) => /misopfattelsen "fortegn" vendte tilbage/.test(b)));
  const ny = vurder([...grund, ok("s6", 13), ok("s1", 20, 1, { attempt_id: "s1b" }), ok("s3", 28, 1, { attempt_id: "s3b" })], 29).s;
  assert.equal(ny.fremgangspunkt, at(13, 1), "ny fremgang efter bruddet");
  assert.equal(ny.sikkerhed, "middel");
  assert.equal(ny.historik.filter((h) => !h.korrekt).length, 2, "misopfattelserne er bevaret");
});

test("F06 tilfældig sjuskefejl: én fejl efter fremgang opklares af senere tidsadskilte korrekte svar", () => {
  const før = vurder([ok("s1", 0), ok("s2", 1), ok("s3", 9), fejl("s4", 10)], 10.5).s;
  assert.equal(før.sikkerhed, "middel");
  const efter = vurder([ok("s1", 0), ok("s2", 1), ok("s3", 9), fejl("s4", 10), ok("s5", 11), ok("s6", 18)], 19).s;
  assert.equal(efter.sikkerhed, "høj");
});

test("F07 længere fravær: sikkerheden falder ét trin, men fremgangspunkt og historik bevares", () => {
  const atts = [ok("s1", 0), ok("s2", 1), ok("s3", 9)];
  const nu = vurder(atts, 10).s, senere = vurder(atts, 120).s;
  assert.equal(nu.sikkerhed, "høj");
  assert.equal(senere.sikkerhed, "middel");
  assert.equal(senere.fremgangspunkt, nu.fremgangspunkt);
  assert.deepEqual(senere.historik, nu.historik);
});

test("F08 reel glemsel: nye fejl efter lang tid sænker sikkerheden til lav", () => {
  const r = vurder([ok("s1", 0), ok("s2", 1), ok("s3", 9), fejl("s4", 70), fejl("s5", 71)], 72).s;
  assert.equal(r.sikkerhed, "lav");
});

test("F09 ikke-cirkulær: fremgangspunktet afhænger ikke af motorens tilstand, kun af observationer", () => {
  const atts = [ok("s1", 0), ok("s2", 0, 1.1)]; // samme dag: motoren kan sige klaret_i_dag, men ingen serie er fuldført
  const { s, motor } = vurder(atts, 0.5);
  assert.equal(motor.state, "klaret_i_dag");
  assert.equal(s.fremgangspunkt, null);
  // Samme observationer med en falsk motortilstand giver samme svar (tilstanden bruges ikke).
  assert.deepEqual(sikkerhedMedFremgang(input(atts), { ...motor, state: "mestret", confidence: "høj" }, PILOT, at(0.5, 0)), s);
  const src = readFileSync(new URL("../../tools/mastery-fold/sikkerhed-fremgang.mjs", import.meta.url), "utf8").replace(/^\/\/.*$/gm, "");
  assert.doesNotMatch(src, /output\??\.(state|confidence|transitions)/);
});

test("F10 gætter: kun korrekte multiple choice-svar giver intet fremgangspunkt", () => {
  const r = vurder([ok("m1", 0), ok("m2", 1), ok("m3", 9), ok("m4", 20)], 21).s;
  assert.equal(r.fremgangspunkt, null);
  assert.equal(r.sikkerhed, "lav");
});

test("F11 ugyldige observationer (hjælp, øvelse, afledte) tæller hverken for eller imod", () => {
  const base = [ok("s1", 0), ok("s2", 1), ok("s3", 9)];
  const støj = [fejl("s4", 10, 1, { hints_used: 1 }), fejl("s5", 10, 2, { mode: "practice" }), fejl("s6", 10, 3, { mode: "quiz_v1", derived: true }), fejl("s1", 10, 4, { attempt_id: "afl1", derived: true }), fejl("s2", 10, 5, { attempt_id: "afl2", derived: true })];
  assert.deepEqual(vurder([...base, ...støj], 11).s.sikkerhed, vurder(base, 11).s.sikkerhed);
});
