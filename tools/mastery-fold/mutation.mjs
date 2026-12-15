// Mutationsprøve af testsuiten (FASE 0.4, DEL 7). Lokal kontrol: kopierer motoren, indsætter ÉN bevidst fejl pr.
// kopi, kører alle testtilfælde mod kopien og sletter kopierne igen. Motoren selv ændres aldrig.
//   node tools/mastery-fold/mutation.mjs [--extra] [--fase05] [--fase06]   (--extra: FASE 0.4-tests; --fase05: også FASE 0.5-tests
//   og -mutanter). Motor 0.2.0: to søgetekster er tilpasset de ændrede linjer (samme fejl som i FASE 0.4).
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cases } from "../../tests/mastery/support/cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "fold.mjs"), "utf8");
const withExtra = process.argv.includes("--extra");
const extra = withExtra ? (await import("../../tests/mastery/support/cases-fase04.mjs")).extraCases : [];
const withF05 = process.argv.includes("--fase05");
const f05 = withF05 ? (await import("../../tests/mastery/support/cases-fase05.mjs")).caseList : [];
const withF06 = process.argv.includes("--fase06");
const f06 = withF06 ? (await import("../../tests/mastery/support/cases-fase06.mjs")).caseList : [];
const all = [...cases.filter((c) => c.basis !== "åben"), ...extra, ...f05, ...f06];
// Verificeret ækvivalente mutanter (kan ikke fanges af nogen test). Se rapporten FASE 0.5 §10 for begrundelsen.
const EQUIVALENT = new Set(["misopfattelse_ignoreres"]);

// [navn, ejerens kategori (DEL 7) eller "regel", søgetekst, erstatning]
export const MUTANTS = [
  ["ignorerer_hints", "DEL7", "if (h > 0) return { rec, code: \"assisteret\" };", ""],
  ["ukendte_hints_som_0", "DEL7", "if (h === null || h === undefined) return { rec, code: \"hints_ukendt\" };", ""],
  ["tæller_dubletter", "DEL7", "for (let i = 1; i < g.n; i++) excluded.push({ attempt_id: id, code: \"dublet\" });\n    const r = classify(g.x, ctx);",
    "for (let i = 1; i < g.n; i++) excluded.push({ attempt_id: id, code: \"dublet\" });\n    for (let i = 1; i < g.n; i++) { const d = classify(g.x, ctx); if (d.rec) { d.rec.id = `${id}#${i}`; d.rec.code = d.code ?? null; recs.push(d.rec); } }\n    const r = classify(g.x, ctx);"],
  ["konflikt_bruger_første", "regel", "if (g.conflict) {", "if (false) {"],
  ["samme_opgave_tæller", "DEL7", "if (role && role !== \"øvelse\" && !repeatFail && seen !== undefined && rec.t - seen < P.P_SAME_ITEM_WINDOW) {", "if (false) {"],
  ["opgave_tæller_igen_efter_vindue", "regel", "if (everCounted.has(rec.key)) return false;\n    everCounted.add(rec.key);\n    map.set", "map.set"],
  ["varianter_tæller_hver", "regel", "key: str(x.variant_group) ? `v:${x.variant_group}` : `h:${x.question_hash}`,", "key: `h:${x.question_hash}`,"],
  ["arbejdsniveau_er_mestring", "DEL7", "const critical = [", "if ((input.working_level ?? 0) > 5000) return { state: \"mestret\", confidence: \"høj\", flags: [], attributes: {}, counted_evidence: [], excluded: [], ikke_talt: [], insufficiency: [], transitions: [], next_due: null, explanation: \"x\", params_version: P.version };\n  const critical = ["],
  ["ignorerer_modstridende", "DEL7", "if (!rec.correct) {\n        resetProgress();\n        move(\"øver\", rec.t, rec.id, TEXT.tilbage_øver);\n        continue;\n      }", "if (!rec.correct) continue;"],
  ["række_brydes_ikke", "regel", "if (!rec.correct) {\n        streak = new Map();\n        continue;\n      }", "if (!rec.correct) continue;"],
  ["ingen_forsinkelse", "DEL7", "if (rec.t - anchor < P.P_DELAY) return false;", ""],
  ["forsinkelse_fra_første_svar", "regel", "const anchor = Math.max(reachedAt, lastActivity, delayed.length ? delayed.at(-1).t : -Infinity, P.P_RETENTION_STRICT ? answerAnchor : -Infinity);", "const anchor = Math.min(...[...baseMap().values()].map((r) => r.t));"],
  ["øvelse_nulstiller_ikke", "regel", "    if (role === \"øvelse\") {\n      lastActivity = Math.max(lastActivity, rec.t);", "    if (role === \"øvelse\") {"],
  ["ingen_stærk_opgave", "regel", "if (!list.some((r) => r.strong)) return false;", ""],
  ["intet_gætteprodukt", "regel", "if (list.reduce((p, r) => p * r.g, 1) > P.P_SET_GUESS_MAX) return false;", ""],
  ["ingen_dækning", "regel", "if (!critical.every((s) => subs.has(s))) return false;", ""],
  ["klaret_uden_stærk", "regel", "if (streak.size >= P.P_MIN_DISTINCT_ITEMS && [...streak.values()].some((r) => r.strong) && activeMisc.size === 0) {", "if (streak.size >= P.P_MIN_DISTINCT_ITEMS && activeMisc.size === 0) {"],
  ["klaret_på_én_opgave", "regel", "if (streak.size >= P.P_MIN_DISTINCT_ITEMS && [...streak.values()].some((r) => r.strong) && activeMisc.size === 0) {", "if (streak.size >= 1 && [...streak.values()].some((r) => r.strong) && activeMisc.size === 0) {"],
  ["misopfattelse_ignoreres", "regel", "if (activeMisc.size > 0) return false;\n    if (!list", "if (!list"],
  ["fravær_nedjusterer", "DEL7", "if (overdue) flags.push(\"repetition_forfalden\");", "if (overdue) { flags.push(\"repetition_forfalden\"); state = \"genopfrisk\"; }"],
  ["fravær_ingen_sikkerhedsændring", "regel", "if (overdue && CONF.indexOf(conf) > 1) conf = CONF[CONF.indexOf(conf) - 1];", ""],
  ["fejlet_repetition_ignoreres", "DEL7", "        failedKey = rec.key;", "        continue;\n        failedKey = rec.key;"],
  ["høj_uden_retention", "DEL7", "} else conf = retained && kinds.size", "} else conf = kinds.size"],
  ["intet_kortere_interval", "regel", "interval = (interval ?? P.P_REVIEW_INTERVALS[0]) * P.P_REVIEW_SHRINK;\n        nextDue = rec.t;", "nextDue = rec.t;"],
  ["genopfrisk_samme_opgave", "regel", "if (rec.key !== failedKey) {", "if (true) {"],
  ["genopfrisk_aldrig_øver", "regel", "if (refreshFails >= P.P_REFRESH_FAILS) {", "if (false) {"],
  ["implicit_systemtid", "DEL7", "const nowT = parseTime(now);", "const nowT = Date.now();"],
  ["diagnostik_negativ", "regel", "if (!rec.correct) continue; // forkert diagnostik", "if (!rec.correct) { if (state !== \"ikke_påvist\") move(\"øver\", rec.t, rec.id, \"x\"); continue; } //"],
  ["afledt_bærer_mestring", "regel", "viaDiag = false; // afledt", "viaDiag = true; diagSet = derivedSet; // afledt"],
  ["holdt_tilbage_tæller", "regel", "if (x.held_out === true) return { code: \"holdt_tilbage\" };", ""],
  ["andet_mål_tæller", "regel", "if (x.objective_id !== objectiveId) return { code: \"andet_mål\" };", ""],
  ["fremtid_tæller", "regel", "if (t > nowT) return { code: \"fremtidig\" };", ""],
  ["ukendt_version_tæller", "regel", "if (!str(x.question_hash)) return { code: \"ukendt_version\" };", "if (!str(x.question_hash)) x = { ...x, question_hash: \"ukendt\" };"],
  ["rettelser_ignoreres", "regel", "const outcome = corrections.get(x.attempt_id)?.outcome ?? x.outcome;", "const outcome = x.outcome;"],
  ["tvetydighed_ignoreres", "regel", " || ambiguous.get(x.question_hash) === true", ""],
  ["delvis_som_forkert", "regel", "if (outcome === \"partial\") return { rec, code: \"delvis\" };", "if (outcome === \"partial\") { return { rec: { ...rec, correct: false } }; }"],
  ["gættelig_form_tæller", "regel", "if (guessable && x.mode !== \"practice\") return { rec, code: \"gættelig_form\" };", ""],
  ["ukendt_gætteloft_er_0", "regel", "? x.guess_ceiling_partial : 1; // R10", "? x.guess_ceiling_partial : 0; // R10"],
  ["transfer_før_klaret", "regel", "if (rec.correct && (state === \"mestret\" || state === \"klaret_i_dag\") && TRANSFER_RANK", "if (rec.correct && TRANSFER_RANK"],
  ["fejlet_transfer_sænker", "regel", "    if (role === \"anvendelse\") {", "    if (role === \"anvendelse\" && !rec.correct && state === \"mestret\") { move(\"genopfrisk\", rec.t, rec.id, \"x\"); continue; }\n    if (role === \"anvendelse\") {"],
  ["lærervurdering_ignoreres", "regel", "      const from = state;\n      move(ev.state", "      continue;\n      const from = state;\n      move(ev.state"],
  ["lærer_giver_høj", "regel", "if (teacherActive && CONF.indexOf(conf) > 2) conf = \"middel\";", "if (teacherActive) conf = \"høj\";"],
  ["ustabilitet_ignoreres", "regel", "if (conf !== \"ingen\" && !stability.every(Boolean)) conf = \"lav\";", ""],
  ["inputrækkefølge", "regel", "events.sort((a, b) => a.t - b.t || a.o - b.o || byStr(a.id, b.id));", ""],
  ["ingen_tid_bruges", "regel", "const t = parseTime(x.answered_at);\n  if (t === null) return { code: \"ingen_tid\" };", "const t = parseTime(x.answered_at) ?? nowT;"],
  ["hjælpeflag_mangler", "regel", "if (helpFlag) flags.push(\"brug_for_hjælp\");", ""],
  ["hårdkodet_forsinkelse", "regel", "if (rec.t - anchor < P.P_DELAY) return false;", "if (rec.t - anchor < 20 * 3_600_000) return false;"],
  ["muterer_input", "regel", "const groups = new Map();", "if (Array.isArray(input.attempts)) input.attempts.length;\n  try { input.objective.x = 1; } catch { throw new Error(\"muteret\"); }\n  const groups = new Map();"],
  ["ingen_evidens_ved_tom", "regel", "if (!relevant) insufficiency.push(\"ingen_evidens\");", "if (!relevant) insufficiency.push(\"for_få_opgaver\");"],
  ["for_få_opgaver_mangler", "regel", "if (keys.size < P.P_MIN_DISTINCT_ITEMS) insufficiency.push(\"for_få_opgaver\");", ""],
  ["negativ_forklaring", "regel", "  tilbage_øver: \"Et senere tjek var forkert.", "  tilbage_øver: \"Eleven kan ikke målet."],
];
// FASE 0.5 (DEL 10): rækkefølge, retention før/efter genopfriskning, sikkerhed, dækning, hjælp, gentagne muligheder.
const F05_MUTANTS = [
  ["streng_retention_ignoreres", "F05", "P.P_RETENTION_STRICT ? answerAnchor : -Infinity);\n    if (rec.t - anchor", "-Infinity);\n    if (rec.t - anchor"],
  ["streng_retention_egen_tid", "F05", "answerAnchor = lastAnswer;\n    lastAnswer = Math.max(lastAnswer, rec.t);", "lastAnswer = Math.max(lastAnswer, rec.t);\n    answerAnchor = lastAnswer;"],
  ["eksponering_nulstiller_ikke", "F05", "if (ev.kind === \"exposure\") {\n      lastActivity = Math.max(lastActivity, ev.t);", "if (ev.kind === \"exposure\") {"],
  ["hjælp_nulstiller_ikke", "F05", "if (rec.code === \"assisteret\" || rec.code === \"hints_ukendt\") {\n        lastActivity = Math.max(lastActivity, rec.t);", "if (rec.code === \"assisteret\" || rec.code === \"hints_ukendt\") {"],
  ["genbrugt_fejl_ignoreres", "F05", "const repeatFail = P.P_REPEAT_FAIL_COUNTS && role === \"tjek\" && !rec.correct && !(P.P_REPEAT_FAIL_DEDUP && wrongBefore);", "const repeatFail = false;"],
  ["genbrugt_korrekt_tæller", "F05", "const repeatFail = P.P_REPEAT_FAIL_COUNTS && role === \"tjek\" && !rec.correct && !(P.P_REPEAT_FAIL_DEDUP && wrongBefore);", "const repeatFail = P.P_REPEAT_FAIL_COUNTS && role === \"tjek\" && !(P.P_REPEAT_FAIL_DEDUP && wrongBefore);"],
  ["afstand_ignoreres", "F05", "if (delayed.length && rec.t - delayed.at(-1).t < P.P_DELAYED_MIN_SPACING) return false;", ""],
  ["kvalitet_altid_ét_tjek", "F05", "if (q === 2 && firstDelayed.strong) return 1;", "return 1;"],
  ["kvalitet_lav_som_middel", "F05", "return q === 0 ? Math.min(5, P.P_DELAYED_CHECKS + 1) : P.P_DELAYED_CHECKS;", "return P.P_DELAYED_CHECKS;"],
  ["v2_ser_kun_seneste_3", "F05", "const recent = outcomes.slice(-2 * P.P_STABILITY_WINDOW);", "const recent = outcomes.slice(-P.P_STABILITY_WINDOW);"],
  ["v2_ignorerer_dage", "F05", "strongItems >= 2 && days >= 3 &&", "strongItems >= 2 &&"],
  ["v2_ignorerer_stærke", "F05", "strongItems >= 2 && days >= 3 &&", "days >= 3 &&"],
  ["v2_høj_uden_retention", "F05", "conf = retained && kinds.size >= 2 && strongItems", "conf = kinds.size >= 2 && strongItems"],
  ["dækning_ignoreres", "F05", "if (!critical.every((s) => subs.has(s))) return false;", ""],
  ["mangler_dækning_rapporteres_ikke", "F05", "insufficiency.push(\"mangler_dækning\")", "void 0"],
];
if (withF05) MUTANTS.push(...F05_MUTANTS);
// FASE 0.6 (motor 0.3.0): samme fejl på samme opgave (DEL 8 D) og vindue for modstridende evidens (DEL 9).
const F06_MUTANTS = [
  ["dedup_ignoreres", "F06", " && !(P.P_REPEAT_FAIL_DEDUP && wrongBefore);", ";"],
  ["dedup_også_efter_korrekt", "F06", "!(P.P_REPEAT_FAIL_DEDUP && wrongBefore);", "!P.P_REPEAT_FAIL_DEDUP;"],
  ["dedup_validering_mangler", "F06", "if (typeof dedup !== \"boolean\" || (dedup && !repeatFail)) return null;", ""],
  ["vindue_ignoreres", "F06", "if (P.P_MASTERY_RECENT_WINDOW > 0) {", "if (false) {"],
  ["vindue_hele_historikken", "F06", "const recent = outcomes.slice(-P.P_MASTERY_RECENT_WINDOW);", "const recent = outcomes;"],
  ["vindue_validering_mangler", "F06", "if (!Number.isInteger(recentWin) || recentWin < 0 || recentWin > 50) return null;", ""],
];
if (withF06) MUTANTS.push(...F06_MUTANTS);

const dir = join(here, ".mutants");
mkdirSync(dir, { recursive: true });
const outcome = (c, f) => {
  try {
    c.fn(f);
    return "bestået";
  } catch (e) {
    return e?.code === "ERR_ASSERTION" ? "fejlet" : "kastede";
  }
};
// FASE 0.6 (færdiggørelse, DEL 9.1): basiskørslen mod den UMUTEREDE motor skal være grøn; ellers ville enhver mutant se
// "fanget" ud. En mutant, der ikke kan indlæses (syntaksfejl, manglende afhængighed), er UGYLDIG og tælles ikke som
// fanget. Mutanter, der kun fanges ved et kast (ingen assertion), vises for sig (KUNKAST).
const results = [];
let baseOk = false;
try {
  const baseFile = join(dir, "_basis.mjs");
  writeFileSync(baseFile, source);
  const baseFold = (await import(pathToFileURL(baseFile).href)).foldMastery;
  const baseFails = typeof baseFold === "function" ? all.filter((c) => outcome(c, baseFold) !== "bestået").map((c) => c.id) : ["foldMastery mangler"];
  if (baseFails.length) console.error(`basiskørslen fejler (${baseFails.join(" ")}); mutationsprøven er ugyldig`);
  else baseOk = true;
  for (const [name, cat, from, to] of baseOk ? MUTANTS : []) {
    const n = source.split(from).length - 1;
    if (n !== 1) throw new Error(`${name}: søgeteksten findes ${n} gange`);
    const file = join(dir, `${name}.mjs`);
    writeFileSync(file, source.replace(from, to));
    let fold = null;
    try { fold = (await import(pathToFileURL(file).href)).foldMastery; } catch { fold = null; }
    if (typeof fold !== "function") { results.push({ name, cat, invalid: true, killed: false, killers: [], assertKillers: [] }); continue; }
    const out = all.map((c) => [c.id, outcome(c, fold)]);
    const killers = out.filter(([, o]) => o !== "bestået").map(([id]) => id);
    const assertKillers = out.filter(([, o]) => o === "fejlet").map(([id]) => id);
    results.push({ name, cat, invalid: false, killed: killers.length > 0, killers, assertKillers });
  }
} finally {
  rmSync(dir, { recursive: true, force: true }); // midlertidige fejl fjernes igen
}
if (!baseOk) process.exit(2);
const invalid = results.filter((r) => r.invalid);
const valid = results.filter((r) => !r.invalid);
const survived = valid.filter((r) => !r.killed);
const label = (r) => (r.invalid ? "UGYLDIG" : !r.killed ? "OVERLEV" : r.assertKillers.length ? "FANGET " : "KUNKAST");
for (const r of results) console.log(`${label(r)}  ${r.cat.padEnd(5)} ${r.name.padEnd(30)} ${r.killers.length} tests: ${r.killers.slice(0, 8).join(" ")}${r.killers.length > 8 ? " …" : ""}`);
console.log(`\nBasiskørsel grøn (${all.length} tests). Ugyldige mutanter (tælles ikke): ${invalid.length}${invalid.length ? `: ${invalid.map((r) => r.name).join(", ")}` : ""}. Kun fanget ved kast: ${valid.filter((r) => r.killed && !r.assertKillers.length).length}.`);
console.log(`${valid.length} gyldige mutanter, ${valid.length - survived.length} fanget, ${survived.length} overlevede${survived.length ? `: ${survived.map((r) => r.name).join(", ")}` : ""}. Tests: ${all.length}.`);
const eq = valid.filter((r) => EQUIVALENT.has(r.name));
const nonEq = valid.filter((r) => !EQUIVALENT.has(r.name));
console.log(`Rå mutationsscore: ${(100 * (valid.length - survived.length) / valid.length).toFixed(1)} %. Uden ${eq.length} verificeret ækvivalent(e): ${(100 * nonEq.filter((r) => r.killed).length / nonEq.length).toFixed(1)} % (${nonEq.filter((r) => r.killed).length}/${nonEq.length}).`);
if (process.argv.includes("--json")) writeFileSync(process.argv.at(-1), JSON.stringify(results, null, 1));
if (invalid.length) process.exitCode = 2; // en mutationsliste med ugyldige mutanter er selv defekt
