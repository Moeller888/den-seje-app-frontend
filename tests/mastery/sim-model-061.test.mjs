// FASE 0.7: regressionstests for simulationsmodel 0.6.1 (rettet opgaveudvælgelse). Hver kendt fejl i 0.6.0 vises først
// (negativ kontrol mod den fastlåste, uændrede sim-model.mjs) og derefter rettelsen i sim-model-061.mjs.
// Den mulige uendelige løkke køres i en børneproces med tidsgrænse, så testen aldrig selv kan hænge.
//   node --test tests/mastery/sim-model-061.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as OLD from "../../tools/mastery-fold/sim-model.mjs";
import * as NEW from "../../tools/mastery-fold/sim-model-061.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";
import { POLICY_ROUTERS } from "../../tools/mastery-fold/evidens-udvaelger.mjs";

const A = CONFIGS.A_pilot;
const E = CONFIGS.E_to_stærke_forsinkede;
/** Deterministisk type: kender altid stoffet, ingen sjusk, ingen gæt. Delmål følger opgavenummeret (ulige = B). */
const T = { mode: "session", relearn: 0, relRefresh: 0, slip: { strong: 0, mc: 0 }, guess: { strong: 0, mc: 0 }, help: 0, truth: () => true, pStart: () => 1, days: (r, S) => Array.from({ length: S }, (_, i) => i) };
/** Testrute: beder om `n` stærke tjek i delmål `sub` pr. session. */
const askSub = (sub, n) => ({ select: (v) => (v.session.length < n ? { type: "tjek", kind: "strong", mode: "check", sub, grund: "test" } : { type: "stop", grund: "slut" }), maxSvar: 10 });
const traced = (M, type, params, router, S, opts) => {
  const ev = [];
  const out = M.simulateLearner(type, params, router, 1, S, { ...opts, trace: (e) => ev.push(e) });
  return { out, answers: ev.filter((e) => e.ev === "answer"), none: ev.filter((e) => e.ev === "ingen_opgave") };
};

/** Kører scenariet "genbrug + delmål B, som ikke findes i en bank med én opgave" i en børneproces med tidsgrænse. */
const runChild = (file) => {
  const url = pathToFileURL(resolve(file)).href;
  const cfg = pathToFileURL(resolve("tools/mastery-fold/configs-fase06.mjs")).href;
  const code = `const M = await import(${JSON.stringify(url)}); const { CONFIGS } = await import(${JSON.stringify(cfg)});
const T = { mode: "session", relearn: 0, relRefresh: 0, slip: { strong: 0, mc: 0 }, guess: { strong: 0, mc: 0 }, help: 0, truth: () => true, pStart: () => 1, days: (r, S) => Array.from({ length: S }, (_, i) => i) };
const R = { select: (v) => (v.session.length ? { type: "stop", grund: "slut" } : { type: "tjek", kind: "strong", mode: "check", sub: "B", grund: "test" }), maxSvar: 4 };
const o = M.simulateLearner(T, CONFIGS.A_pilot, R, 1, 3, { bankSize: 1, reuse: true });
console.log(JSON.stringify({ answers: o.answers, noItemStops: o.noItemStops ?? null }));`;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 5000, env });
};

test("S61-01 genbrug + manglende delmål: 0.6.0 hænger (afbrudt af tidsgrænsen); 0.6.1 stopper registreret", () => {
  const old = runChild("tools/mastery-fold/sim-model.mjs");
  assert.ok(old.status === null && (old.signal || old.error?.code === "ETIMEDOUT"), `0.6.0 burde hænge, men endte med ${old.status} ${old.stdout}`);
  const neu = runChild("tools/mastery-fold/sim-model-061.mjs");
  assert.equal(neu.status, 0, neu.stderr);
  // Banken har kun opgave 0 (delmål A). Delmål B findes ikke: tre sessioner, tre registrerede stop, ingen svar.
  assert.deepEqual(JSON.parse(neu.stdout), { answers: 0, noItemStops: 3 });
});

test("S61-02 tom bank med genbrug: 0.6.0 bruger opgave 0 uden for banken; 0.6.1 bruger ingen opgave", () => {
  const old = traced(OLD, T, A, OLD.ROUTERS.R2_tjek_først, 2, { bankSize: 0, reuse: true });
  assert.ok(old.answers.length > 0 && old.answers.every((x) => x.item === 0), "0.6.0 svarer på opgave 0 i en tom bank");
  const neu = traced(NEW, T, A, NEW.ROUTERS.R2_tjek_først, 2, { bankSize: 0, reuse: true });
  assert.equal(neu.out.answers, 0);
  assert.ok(neu.out.noItemStops > 0);
  assert.ok(neu.none.every((e) => e.status === "ingen_opgave_i_banken"));
});

test("S61-03 udtømt delmål uden genbrug: 0.6.0 skifter tavst til A; 0.6.1 registrerer 'delmål_udtømt' og stopper", () => {
  const old = traced(OLD, T, A, askSub("B", 2), 1, { bankSize: 2 });
  assert.deepEqual(old.answers.map((x) => [x.item, x.sub]), [[1, "B"], [0, "A"]], "0.6.0: andet svar er i delmål A, uden registrering");
  const neu = traced(NEW, T, A, askSub("B", 2), 1, { bankSize: 2 });
  assert.deepEqual(neu.answers.map((x) => [x.item, x.sub]), [[1, "B"]]);
  assert.equal(neu.out.subgoalExhausted, 1);
  assert.deepEqual(neu.none.map((e) => [e.sub, e.status]), [["B", "delmål_udtømt"]]);
});

test("S61-04 opbrugt bank uden genbrug: 0.6.0 kaster og stopper hele kørslen; 0.6.1 stopper aktiviteten deterministisk", () => {
  assert.throws(() => OLD.simulateLearner({ ...T, pStart: () => 0 }, A, OLD.ROUTERS.R2_tjek_først, 1, 10, { bankSize: 2 }), /opgavebanken er opbrugt/);
  const a = NEW.simulateLearner({ ...T, pStart: () => 0 }, A, NEW.ROUTERS.R2_tjek_først, 1, 10, { bankSize: 2 });
  const b = NEW.simulateLearner({ ...T, pStart: () => 0 }, A, NEW.ROUTERS.R2_tjek_først, 1, 10, { bankSize: 2 });
  assert.deepEqual(a, b);
  assert.equal(a.answers, 4); // 2 stærke + 2 MC, derefter ingen gyldige opgaver
  assert.ok(a.noItemStops > 0);
});

test("S61-05 genbrug med delmål: genbrugte opgaver er altid i det ønskede delmål", () => {
  const neu = traced(NEW, T, A, askSub("B", 3), 4, { bankSize: 4, reuse: true });
  assert.equal(neu.answers.length, 12);
  assert.ok(neu.answers.every((x) => x.sub === "B"));
  assert.ok(neu.out.bankReuse > 0);
  assert.equal(neu.out.subgoalExhausted, 0);
});

test("S61-06 regression: uden udtømning er 0.6.1 elev for elev identisk med 0.6.0 (alle 0.6.0-felter)", () => {
  const cases = [];
  for (const t of ["D3_genkender", "D5_halvt_lært", "D6_kompetent_slip", "D8_langsom_fremgang", "N2_middel_glemsel"])
    for (const [rn, R0, R1] of [["R2", OLD.ROUTERS.R2_tjek_først, NEW.ROUTERS.R2_tjek_først], ["R2s", OLD.ROUTERS.R2s_stærk_først, NEW.ROUTERS.R2s_stærk_først], ["P1", POLICY_ROUTERS.P1_evidensrute, POLICY_ROUTERS.P1_evidensrute]])
      for (let i = 0; i < 4; i++) cases.push([t, rn, R0, R1, 100_000 * OLD.typeNo(t) + i, {}]);
  for (const t of ["D5_halvt_lært", "D10_ustabil"]) for (let i = 0; i < 4; i++) cases.push([t, "R2-genbrug", OLD.ROUTERS.R2_tjek_først, NEW.ROUTERS.R2_tjek_først, 100_000 * OLD.typeNo(t) + i, { bankSize: 12, reuse: true }]);
  for (const [t, rn, R0, R1, seed, opts] of cases) {
    const o = OLD.simulateLearner(OLD.ALL_TYPES[t], E, R0, seed, 14, opts);
    const n = NEW.simulateLearner(NEW.ALL_TYPES[t], E, R1, seed, 14, opts);
    const { noItemStops, subgoalExhausted, ...rest } = n;
    assert.deepEqual(rest, o, `${t} ${rn} seed ${seed}`);
    assert.equal(noItemStops + subgoalExhausted, 0);
  }
});

test("S61-07 udvælgeren får målets historik (delmål og udfald), som en server kan se", () => {
  const seen = [];
  const R = { select: (v) => { seen.push(v.historik.map((h) => h.sub + (h.ok ? "+" : "-")).join("")); return v.session.length < 2 ? { type: "tjek", kind: "strong", mode: "check", sub: v.session.length ? "A" : "B", grund: "t" } : { type: "stop", grund: "slut" }; }, maxSvar: 4 };
  NEW.simulateLearner(T, A, R, 1, 2, {});
  assert.deepEqual(seen, ["", "B+", "B+A+", "B+A+", "B+A+B+", "B+A+B+A+"]);
});

test("S61-08 versionerne er adskilte; den fastlåste model er uændret", () => {
  assert.equal(OLD.SIM_MODEL_VERSION, "sim-model-0.6.0");
  assert.equal(NEW.SIM_MODEL_VERSION, "sim-model-0.6.1");
});
