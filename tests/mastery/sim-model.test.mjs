// FASE 0.6, DEL 2: testsuite for SIMULATIONSMODELLEN (ikke for motoren). Små scenarier med håndberegnede, på forhånd
// kendte resultater. Forventningerne er regnet ud fra modellens beskrevne regler, ikke aflæst af koden, der producerer
// resultaterne. Deterministiske elevtyper (glip 0, gæt 0 eller 1) gør udfaldet uafhængigt af tilfældighedsstrømmen.
//
//   node --test tests/mastery/sim-model.test.mjs
// Negative kontroller: node tools/mastery-fold/sim-mutation.mjs (kører denne fil mod kopier med én bevidst fejl hver).
// SIM_MODEL_MODULE / SIM_AGG_MODULE / SIM_SELECT_MODULE kan pege på en kopi (bruges kun af sim-mutation.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, appendFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deepFreeze } from "./support/contract.mjs";
// B11/F15: eval-runners udfald oversættes eksplicit (exitkode 3 er både planlagt stop og ressourcestop).
import { klassificérRunner, vurdérResultatfil, beskriv } from "../../tools/mastery-fold/runner-udfald.mjs";
import { CONFIGS } from "../../tools/mastery-fold/configs-fase06.mjs";

const load = async (env, def) => import(pathToFileURL(resolve(process.env[env] ?? def)).href);
const M = await load("SIM_MODEL_MODULE", "tools/mastery-fold/sim-model.mjs");
const AG = await load("SIM_AGG_MODULE", "tools/mastery-fold/sim-aggregat.mjs");
const SEL = await load("SIM_SELECT_MODULE", "tools/mastery-fold/evidens-udvaelger.mjs");
const { simulateLearner, ROUTERS, gapSince, decay } = M;
const A = CONFIGS.A_pilot;
const R2 = ROUTERS.R2_tjek_først;

/** Deterministisk elevtype. Glip 0 og gæt 0: kender eleven stoffet, er svaret rigtigt; ellers forkert. Delmålene skifter
 * A, B, A, B efter svarnummer, så dækningen er kendt på forhånd (de tre tjek veksler mellem stærk og MC). */
const det = (o) => ({ mode: "session", relearn: 0, relRefresh: 0, slip: { strong: 0, mc: 0 }, guess: { strong: 0, mc: 0 }, help: 0, alternateSub: true, truth: () => false, pStart: () => 1, days: (r, S) => Array.from({ length: S }, (_, i) => i), ...o });
const fixedDays = (list) => () => list;
const traced = (type, cfg, router, S, opts = {}) => {
  const ev = [];
  const out = simulateLearner(type, cfg, router, 1234, S, { ...opts, trace: (e) => ev.push(e) });
  return { out, ev, sessions: ev.filter((e) => e.ev === "session"), answers: ev.filter((e) => e.ev === "answer"), ends: ev.filter((e) => e.ev === "end") };
};
const okBySession = (answers) => answers.reduce((m, a) => ((m[a.s] ??= []).push(a.ok), m), {});

// ------------------------------------------------------------------------------------- Tid og glemsel
test("SM01 pausen regnes fra seneste kontakt med målet: håndværdier", () => {
  assert.equal(gapSince(null, 5), 99);
  assert.equal(gapSince(3, 7), 4);
  assert.equal(gapSince(7, 7), 0);
});

test("SM02 glemselskurven: exp(-pause/τ), og 0 i første session", () => {
  assert.equal(decay(2)({ s: 0, gap: 0 }), 0);
  assert.ok(Math.abs(decay(2)({ s: 1, gap: 2 }) - Math.exp(-1)) < 1e-12);
  assert.ok(Math.abs(decay(3)({ s: 4, gap: 6 }) - Math.exp(-2)) < 1e-12);
});

test("SM03 sessioner uden svar i målet flytter ikke 'seneste kontakt' (fejlen fra FASE 0.5)", () => {
  // Pilotreglen: klaret_i_dag dag 0, mestret ved første tjek dag 1. Derefter ingen svar, før repetitionen er forfalden
  // (dag 8), så sessionerne dag 2 og 3 har ingen kontakt. Pauserne er derfor 99, 1, 1, 2 og 8 (ikke 1, 1, 6).
  const { sessions } = traced(det({ days: fixedDays([0, 1, 2, 3, 9]) }), A, R2, 5);
  assert.deepEqual(sessions.map((s) => s.gap), [99, 1, 1, 2, 8]);
});

test("SM04 glemsel mellem sessioner: trinfunktion giver kendte svar", () => {
  // Kan stoffet efter højst 1 dags pause, ellers ikke. Første session: pause 99 -> kan ikke.
  const t = det({ pStart: (c) => (c.gap <= 1 ? 1 : 0), days: fixedDays([0, 1, 3]) });
  const { sessions, answers } = traced(t, A, ROUTERS.R4_ingen_eksponering, 3); // R4: ingen genopfriskning efter svar
  assert.deepEqual(sessions.map((s) => s.known), [false, true, false]);
  const ok = okBySession(answers);
  assert.deepEqual(ok[0], [false, false, false, false]); // øvelse (genopfrisker, men relearn = 0) + 3 tjek
  assert.deepEqual(ok[1], [true, true, true]);
  assert.deepEqual(ok[2], [false, false, false]);
});

test("SM05 ingen glemsel inden for en session: 'kender' går aldrig fra ja til nej i samme session", () => {
  for (const [tn, t] of Object.entries(M.TYPES)) {
    for (const rt of ["R2_tjek_først", "R1_øvelse_først"]) {
      const { answers } = traced(t, CONFIGS.E_to_stærke_forsinkede, ROUTERS[rt], 12);
      if (t.mode !== "session") continue;
      const bySession = answers.reduce((m, a) => ((m[a.s] ??= []).push(a.known), m), {});
      for (const [s, ks] of Object.entries(bySession)) {
        const first = t.subgoalOnly ? -1 : ks.indexOf(true);
        if (first >= 0) assert.ok(ks.slice(first).every(Boolean), `${tn} ${rt} session ${s}: ${ks}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------- Genlæring
test("SM06 genlæring efter øvelse (R1): øvelsen er forkert, de tre tjek bagefter er rigtige", () => {
  const t = det({ pStart: () => 0, relearn: 1 });
  const ok = okBySession(traced(t, A, ROUTERS.R1_øvelse_først, 2).answers);
  assert.deepEqual(ok[1], [false, true, true, true]);
});

test("SM07 genlæring efter feedback (R2): første tjek forkert, resten rigtige; uden feedback (R4) alle forkerte", () => {
  const t = det({ pStart: () => 0, relearn: 1 });
  assert.deepEqual(okBySession(traced(t, A, R2, 2).answers)[1], [false, true, true]);
  assert.deepEqual(okBySession(traced(t, A, ROUTERS.R4_ingen_eksponering, 2).answers)[1], [false, false, false]);
});

test("SM08 genlæring via beslægtet mål: usynlig genopfriskning før første svar", () => {
  const withRel = det({ pStart: () => 0, relRefresh: 1 });
  const without = det({ pStart: () => 0, relRefresh: 0 });
  assert.deepEqual(okBySession(traced(withRel, A, R2, 2).answers)[1], [true, true, true]);
  assert.deepEqual(okBySession(traced(without, A, R2, 2).answers)[1], [false, false, false]);
});

// ------------------------------------------------------------------------------------- Opgavebanken
test("SM09 banken: ingen opgave genbruges i standardbanken (200 pr. type)", () => {
  const { answers } = traced(M.TYPES.D5_halvt_lært, CONFIGS.F_tjek_før_genopfrisk, R2, 30);
  const ids = answers.map((a) => `${a.kind}${a.item}`);
  assert.equal(new Set(ids).size, ids.length);
});

test("SM10 banken: tom bank uden genbrug er en fejl, ikke stille genbrug", () => {
  assert.throws(() => simulateLearner(det({ pStart: () => 0 }), A, R2, 1, 10, { bankSize: 2 }), /opgavebanken er opbrugt/);
});

test("SM11 banken: med genbrug tælles hvert genbrugte valg præcis én gang", () => {
  const { out, answers } = traced(det({ pStart: () => 0 }), A, R2, 6, { bankSize: 2, reuse: true });
  const perKind = answers.reduce((m, a) => ((m[a.kind] = (m[a.kind] ?? 0) + 1), m), {});
  const expected = Object.values(perKind).reduce((s, k) => s + Math.max(0, k - 2), 0);
  assert.equal(out.bankReuse, expected);
  assert.ok(expected > 0);
});

// ------------------------------------------------------------------------------------- Latent tilstand
test("SM12 latent tilstand: svar-tilstand og ét-delmål-elev", () => {
  const always = det({ mode: "answer", pAnswer: () => 1 });
  assert.ok(traced(always, A, R2, 3).answers.every((a) => a.known && a.ok));
  const onlyA = det({ subgoalOnly: "A" });
  const ans = traced(onlyA, A, R2, 3).answers;
  assert.ok(ans.every((a) => a.sub === "A"), "ét-delmål-eleven får kun registreret delmål A");
});

// --------------------------------------------------------------------------- Resultatmål (håndberegnet)
test("SM13 falsk positiv mestring og tid til mestring for en elev, der altid svarer rigtigt, men ikke bør mestres", () => {
  // Pilotreglen: session 0: øvelse + 3 tjek -> klaret_i_dag. Session 1: første tjek er forsinket -> mestret.
  // Repetitionen forfalder 7 dage efter (dag 8, kl. 1,1). Vurderingen ved slutningen af session 8 (kl. 5) ser den som
  // forfalden, så session 9 tager én repetition. Mestret fra session 1 til 9: 9 af 10 sessioner.
  const { out } = traced(det({ truth: () => false }), A, R2, 10);
  assert.equal(out.ever, 1);
  assert.equal(out.firstSession, 2); // 1-baseret
  assert.equal(out.answersAtFirst, 7); // 4 + 3
  assert.equal(out.answers, 8); // + 1 repetition
  assert.equal(out.reviews, 1);
  assert.equal(out.premature, 1);
  assert.equal(out.unjustEntries, 1);
  assert.equal(out.uncorrected, 1);
  assert.equal(out.fpSessions, 9);
  assert.equal(out.fnSessions, 0);
  assert.equal(out.truthSessions, 0);
  assert.equal(out.inMasteryShare, 0.9);
  assert.equal(out.wrongShare, 0.9);
});

test("SM14 falsk negativ: en elev, der bør mestres, men altid laver fejl", () => {
  const { out } = traced(det({ truth: () => true, slip: { strong: 1, mc: 1 } }), A, R2, 6);
  assert.equal(out.ever, 0);
  assert.equal(out.fnSessions, 6);
  assert.equal(out.truthSessions, 6);
  assert.equal(out.fpSessions, 0);
  assert.equal(out.firstSession, null);
});

test("SM15 uberettiget overgang og tid til korrektion: mestret i session 1, korrigeret ved repetitionen i session 9", () => {
  // Kan stoffet i session 0-2, derefter aldrig. Den fejlede repetition i session 9 giver genopfrisk.
  const t = det({ mode: "answer", pAnswer: (c) => (c.s <= 2 ? 1 : 0) });
  const { out } = traced(t, A, R2, 10);
  assert.equal(out.unjustEntries, 1);
  assert.equal(out.corrected, 1);
  assert.equal(out.correctionLag, 8);
  assert.equal(out.uncorrected, 0);
  assert.equal(out.exits, 1);
});

test("SM16 for tidlig mestring for en kompetent elev (sand fra session 3) og varighed", () => {
  const { out } = traced(det({ truth: (s) => s >= 3 }), A, R2, 10);
  assert.equal(out.firstSession, 2);
  assert.equal(out.premature, 1); // mestret i session 1, sand fra session 3
  assert.equal(out.fpSessions, 2); // session 1 og 2
  assert.equal(out.truthSessions, 7);
  assert.equal(out.fnSessions, 0);
});

test("SM17 tidshorisonten: antal sessioner følger S (og typens minimum)", () => {
  assert.equal(traced(det({}), A, R2, 7).out.sessions, 7);
  assert.equal(simulateLearner(M.TYPES.D8_langsom_fremgang, A, R2, 5, 10).sessions, 15);
  assert.equal(simulateLearner(M.TYPES.D8_langsom_fremgang, A, R2, 5, 20).sessions, 20);
});

// ------------------------------------------------------------------------------------------ Aggregering
const learner = (o) => ({ n: 1, ever: 0, end: 0, endHøj: 0, firstSession: null, answersAtFirst: null, evidenceAtFirst: null, answers: 0, reviews: 0, unjustEntries: 0, correctionLag: 0, corrected: 0, uncorrected: 0, wrongShare: 0, inMasteryShare: 0, sessions: 10, premature: 0, fpSessions: 0, fnSessions: 0, truthSessions: 0, ...o });

test("SM18 aggregering: summer, histogram og andele er håndberegnede", () => {
  const xs = [
    learner({ ever: 1, firstSession: 2, answersAtFirst: 7, evidenceAtFirst: 4, answers: 8, fpSessions: 9, wrongShare: 0.9 }),
    learner({ ever: 1, firstSession: 4, answersAtFirst: 13, evidenceAtFirst: 5, answers: 20, truthSessions: 7, fnSessions: 3, wrongShare: 0.3 }),
    learner({ answers: 30, truthSessions: 10, fnSessions: 10, wrongShare: 1 }),
  ];
  const agg = xs.reduce((g, x) => AG.addTo(g, x), AG.emptyAgg());
  assert.equal(agg.n, 3);
  assert.equal(agg.ever, 2);
  assert.deepEqual(agg.firstHist, { 2: 1, 4: 1 });
  assert.deepEqual(agg.answersAtFirst, [2, 20, 7 * 7 + 13 * 13]);
  const s = AG.summarize(agg);
  assert.equal(s.gns_svar_i_alt, 58 / 3);
  assert.equal(s.gns_svar_til_første_mestring, 10);
  assert.equal(s.median_session_første_mestring, 2);
  // 30 sessioner i alt, 17 sande: FP-andel 9/13, FN-andel 13/17.
  assert.equal(s.falsk_positiv_andel_af_ikke_sande_sessioner, 9 / 13);
  assert.equal(s.falsk_negativ_andel_af_sande_sessioner, 13 / 17);
  assert.ok(Math.abs(s.andel_tid_forkert_vurdering - 2.2 / 3) < 1e-12);
});

test("SM19 aggregering: sammenlægning af batches er uafhængig af opdeling og rækkefølge", () => {
  const xs = Array.from({ length: 9 }, (_, i) => learner({ ever: i % 2, firstSession: i % 2 ? 2 + (i % 3) : null, /* samme værdi i flere batches */ answersAtFirst: i % 2 ? i + 3 : null, evidenceAtFirst: i % 2 ? 4 : null, answers: i, fnSessions: i % 3, truthSessions: 3 }));
  const all = xs.reduce((g, x) => AG.addTo(g, x), AG.emptyAgg());
  const parts = [xs.slice(0, 2), xs.slice(2, 7), xs.slice(7)].map((p) => p.reduce((g, x) => AG.addTo(g, x), AG.emptyAgg()));
  const merged = [parts[2], parts[0], parts[1]].reduce((g, p) => AG.merge(g, p), AG.emptyAgg());
  assert.deepEqual(merged, all);
  assert.deepEqual(all.firstHist, { 2: 1, 3: 2, 4: 1 }); // i = 1, 3, 5, 7 giver 3, 2, 4, 3
});

test("SM20 Wilson-interval og median: kendte værdier", () => {
  const w = AG.wilson(5, 10);
  assert.equal(w.p, 0.5);
  assert.ok(Math.abs(w.lo - 0.2366) < 1e-4 && Math.abs(w.hi - 0.7634) < 1e-4);
  assert.equal(AG.wilson(0, 10).lo, 0);
  assert.equal(AG.wilson(0, 0), null);
  assert.equal(AG.median({ 1: 1, 2: 1, 3: 1 }), 2);
  assert.equal(AG.median({ 5: 3, 1: 1 }), 5);
  assert.equal(AG.median({}), null);
});

// ---------------------------------------------------------------------------- Reproducerbarhed
test("SM21 samme seed giver samme elev; seeds giver ikke alle samme forløb", () => {
  const t = M.TYPES.D5_halvt_lært;
  const a = simulateLearner(t, A, R2, 42, 12);
  assert.deepEqual(simulateLearner(t, A, R2, 42, 12), a);
  const outs = new Set(Array.from({ length: 10 }, (_, i) => JSON.stringify(simulateLearner(t, A, R2, 43 + i, 12))));
  assert.ok(outs.size > 1, "ti forskellige seeds gav ti identiske forløb");
});

test("SM22 checkpoint: afbrudt + genoptaget = fuld kørsel = anden batchstørrelse; fremmed og dobbelt linje afvises", () => {
  const runner = resolve("tools/mastery-fold/eval-runner.mjs");
  const dir = mkdtempSync(join(tmpdir(), "sim-cp-"));
  const run = (out, ...x) => spawnSync(process.execPath, [runner, "selvtest", "--out", join(dir, out), ...x], { encoding: "utf8" });
  // B11: hvert udfald kræves eksplicit; en ressourceafbrydelse fejler testen med en tydelig AFBRUDT-tekst, aldrig som bestået.
  const forvent = (r, udfald, besked) => assert.equal(klassificérRunner(r), udfald, `${besked ?? udfald}: ${beskriv(klassificérRunner(r), r.stderr)}`);
  const a = run("a");
  assert.equal(a.status, 0, beskriv(klassificérRunner(a), a.stderr));
  forvent(a, "fuldført");
  const b1 = run("b", "--stop-after", "3");
  assert.equal(b1.status, 3);
  forvent(b1, "planlagt_stop", "--stop-after er et planlagt stop, ikke et ressourcestop");
  const b2 = run("b");
  assert.equal(b2.status, 0, beskriv(klassificérRunner(b2), b2.stderr));
  const c = run("c", "--batch", "7");
  assert.equal(c.status, 0, beskriv(klassificérRunner(c), c.stderr));
  const res = (d) => JSON.parse(readFileSync(join(dir, d, "selvtest.resultat.json"), "utf8")).resultater;
  assert.deepEqual(res("b"), res("a"));
  assert.deepEqual(res("c"), res("a"));
  const cp = join(dir, "b", "selvtest.checkpoint.jsonl");
  const first = readFileSync(cp, "utf8").split("\n")[0];
  appendFileSync(cp, first + "\n");
  const bd = run("b");
  assert.equal(bd.status, 2, "dobbelt batch skal afvises");
  forvent(bd, "ugyldigt_input");
  appendFileSync(join(dir, "c", "selvtest.checkpoint.jsonl"), JSON.stringify({ planHash: "fremmed", cell: "x", batch: 0, agg: {} }) + "\n");
  const cf = run("c", "--batch", "7");
  assert.equal(cf.status, 2, "fremmed plan skal afvises");
  forvent(cf, "ugyldigt_input");
});

test("SM22b ressourcestop fremtvunget deterministisk: AFBRUDT, ikke fuldført; et gammelt resultat kan ikke godkende kørslen; genoptagelse giver fuld kørsel", () => {
  // B11 (i teknisk review kaldt "SM23"; id'et SM23 er allerede udvælgertesten nedenfor). Stoppet fremtvinges med en
  // fri-hukommelsesgrænse, ingen maskine opfylder (--min-free-mb 100000000), så maskinens hukommelse aldrig udtømmes.
  const runner = resolve("tools/mastery-fold/eval-runner.mjs");
  const dir = mkdtempSync(join(tmpdir(), "sim-rs-"));
  const run = (...x) => spawnSync(process.execPath, [runner, "selvtest", "--out", dir, ...x], { encoding: "utf8" });
  const resultat = join(dir, "selvtest.resultat.json");
  const ref = run();
  assert.equal(klassificérRunner(ref), "fuldført", beskriv(klassificérRunner(ref), ref.stderr));
  const før = JSON.parse(readFileSync(resultat, "utf8"));
  // Ny mappe med et delvist checkpoint (2 batches) og et tidligere gyldigt resultat, der ligger tilbage.
  const linjer = readFileSync(join(dir, "selvtest.checkpoint.jsonl"), "utf8").split("\n").filter(Boolean);
  const delvis = linjer.slice(0, 2).join("\n") + "\n";
  const dir2 = mkdtempSync(join(tmpdir(), "sim-rs2-"));
  const run2 = (...x) => spawnSync(process.execPath, [runner, "selvtest", "--out", dir2, ...x], { encoding: "utf8" });
  appendFileSync(join(dir2, "selvtest.checkpoint.jsonl"), delvis);
  appendFileSync(join(dir2, "selvtest.resultat.json"), JSON.stringify(før)); // forældet, tidligere gyldigt resultat
  const startet2 = statSync(join(dir2, "selvtest.resultat.json")).mtimeMs + 1; // kørslen starter efter det gamle resultat
  const rs = run2("--min-free-mb", "100000000");
  assert.equal(rs.status, 3);
  assert.equal(klassificérRunner(rs), "ressourcestop", beskriv(klassificérRunner(rs), rs.stderr));
  assert.match(rs.stderr, /RESSOURCEGRÆNSE/);
  const v = vurdérResultatfil({ udfald: klassificérRunner(rs), sti: join(dir2, "selvtest.resultat.json"), startetMs: startet2 });
  assert.deepEqual(v, { brugbar: false, grund: "udfald_ressourcestop" });
  // Selv hvis udfaldet fejlagtigt blev læst som fuldført, er filen forældet i forhold til kørslens start.
  assert.equal(vurdérResultatfil({ udfald: "fuldført", sti: join(dir2, "selvtest.resultat.json"), startetMs: startet2 }).grund, "resultatfil_forældet");
  assert.equal(readFileSync(join(dir2, "selvtest.checkpoint.jsonl"), "utf8"), delvis, "ressourcestoppet bevarer checkpointet uændret");
  // Genoptagelse med de normale grænser giver præcis den fulde kørsel.
  const start3 = Date.now();
  const gen = run2();
  assert.equal(klassificérRunner(gen), "fuldført", beskriv(klassificérRunner(gen), gen.stderr));
  assert.equal(vurdérResultatfil({ udfald: "fuldført", sti: join(dir2, "selvtest.resultat.json"), startetMs: start3, planHash: før.planHash }).brugbar, true);
  assert.deepEqual(JSON.parse(readFileSync(join(dir2, "selvtest.resultat.json"), "utf8")).resultater, før.resultater);
});

// ---------------------------------------------------------------------------- Evidensudvælgeren
const view = (o) => deepFreeze({ r: null, session: [], maxSvar: 4, tilladt: { strong: true, mc: true, app: true }, bank: { strong: 10, mc: 10, app: 10 }, ...o });
const rOf = (state, { attributes = {}, ...x } = {}) => ({ state, flags: [], insufficiency: [], ...x, attributes: { nyt_tjek_anbefalet: false, dækkede_delmål: [], transfer_påvist: "nej", ...attributes } });

test("SM23 udvælgeren: retention før genopfriskning, når et forsinket tjek er forfaldent", () => {
  const act = SEL.vælgAktivitet(view({ r: rOf("klaret_i_dag", { attributes: { nyt_tjek_anbefalet: true } }) }));
  assert.equal(act.type, "retentionstjek");
  assert.equal(act.kind, "strong");
  assert.equal(act.mode, "check");
  const rep = SEL.vælgAktivitet(view({ r: rOf("mestret", { attributes: { nyt_tjek_anbefalet: true } }) }));
  assert.equal(rep.mode, "review");
});

test("SM24 udvælgeren: læring før test, frustration, arbejdsbelastning", () => {
  const afterWrong = SEL.vælgAktivitet(view({ r: rOf("øver"), session: [{ type: "tjek", kind: "strong", ok: false }] }));
  assert.equal(afterWrong.type, "øvelse");
  const twoWrong = SEL.vælgAktivitet(view({ r: rOf("øver"), session: [{ type: "tjek", ok: false }, { type: "øvelse", ok: false }] }));
  assert.equal(twoWrong.type, "stop");
  assert.match(twoWrong.grund, /frustration/);
  const full = SEL.vælgAktivitet(view({ r: rOf("øver"), maxSvar: 2, session: [{ type: "tjek", ok: true }, { type: "tjek", ok: true }] }));
  assert.equal(full.type, "stop");
  const waiting = SEL.vælgAktivitet(view({ r: rOf("klaret_i_dag") }));
  assert.equal(waiting.type, "stop", "ingen unødvendige tjek, før forsinkelsen er gået");
});

test("SM25 udvælgeren: manglende delmål, opgavebank og niveaumotorens begrænsning", () => {
  const miss = SEL.vælgAktivitet(view({ r: rOf("øver", { attributes: { dækkede_delmål: ["A"] } }) }));
  assert.equal(miss.sub, "B");
  const noStrong = SEL.vælgAktivitet(view({ r: rOf("øver"), bank: { strong: 0, mc: 5, app: 0 } }));
  assert.equal(noStrong.kind, "mc");
  assert.match(noStrong.grund, /opgavebanken/);
  const empty = SEL.vælgAktivitet(view({ r: rOf("øver"), bank: { strong: 0, mc: 0, app: 0 } }));
  assert.equal(empty.type, "stop");
  const level = SEL.vælgAktivitet(view({ r: rOf("øver"), tilladt: { strong: false, mc: true, app: false } }));
  assert.equal(level.kind, "mc");
  assert.match(level.grund, /niveau/);
  const noApp = SEL.vælgAktivitet(view({ r: rOf("mestret"), tilladt: { strong: true, mc: true, app: false } }));
  assert.equal(noApp.type, "stop", "transfer kun, når niveaumotoren tillader det");
  const mis = SEL.vælgAktivitet(view({ r: rOf("øver", { flags: ["misopfattelse:fortegn"] }) }));
  assert.equal(mis.type, "misopfattelse");
});

test("SM26 udvælgeren er ren og ser ikke elevens latente tilstand", () => {
  const v = view({ r: rOf("øver", { attributes: { dækkede_delmål: ["B"] } }), session: [{ type: "tjek", kind: "strong", ok: true }] });
  assert.deepEqual(SEL.vælgAktivitet(v), SEL.vælgAktivitet(v)); // frosset input: en mutation ville kaste
  const seen = [];
  simulateLearner(M.TYPES.D7_kompetent, CONFIGS.F_tjek_før_genopfrisk, { select: (x) => { seen.push(Object.keys(x).sort().join(",")); return SEL.vælgAktivitet(x); }, maxSvar: 4 }, 9, 6);
  assert.ok(seen.length > 0);
  for (const k of seen) assert.equal(k, "bank,maxSvar,r,session,tilladt");
});

// ------------------------------------------------------------------- Regression mod den rettede 0.5-model
// Elever beregnet med den rettede FASE 0.5-model (fase-0.6/resultater/sim-model-0.5-rettet.mjs). De gamle ruter skal
// give præcis de samme tal i 0.6-modellen (fuld kontrol af 4.410 elever: se rapporten fase 0.6 §2).
const GOLD = JSON.parse(readFileSync(new URL("./support/sim-gold-0.5r.json", import.meta.url), "utf8"));
test("SM27 regression: de gamle ruter giver samme tal som den rettede 0.5-model", () => {
  for (const g of GOLD) {
    const x = simulateLearner(M.TYPES[g.type], CONFIGS[g.config], ROUTERS[g.router], g.seed, g.S);
    for (const [k, v] of Object.entries(g.out)) assert.deepEqual(x[k], v, `${g.type} ${g.config} ${g.router} ${g.seed}: ${k}`);
  }
});
