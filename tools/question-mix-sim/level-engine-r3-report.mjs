// Round 3 evaluation: applies T1–T11 from reports/level-engine-v1-2026-12-02/R3-KRITERIER.md mechanically
// to suite part files (r3screen / r3holdout). Usage:
//   node tools/question-mix-sim/level-engine-r3-report.mjs --in <dir with part files> --suite r3screen|r3holdout --out <dir>
// Writes <suite>-tables.md and <suite>-verdict.json. Pure reading of simulator output; no simulation here.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const CLASS = Object.freeze({ real: "normal", ample: "normal", uniform: "normal", gap: "hul", multigap: "hul", multigapH: "hul", sparse: "hul", small: "lille", tiny: "nødsti" });
const PROF = ["A", "B", "C", "D", "F", "G", "H"];
const ALL = ["A", "B", "C", "D", "E", "F", "G", "H"];
const fmt = (x) => (x === null || x === undefined ? "–" : typeof x === "number" ? String(Math.round(x * 100) / 100).replace(".", ",") : String(x));

// One scenario run → list of { id, ok, profiles failing, detail }.
export function checkRun(run) {
  const cls = CLASS[run.config.bank];
  const P = run.profiles;
  const out = [];
  const per = (id, profs, pred, show) => {
    const bad = profs.filter((p) => P[p] && !pred(P[p], p));
    out.push({ id, ok: bad.length === 0, bad, detail: bad.map((p) => `${p} ${show(P[p], p)}`).join("; ") });
  };
  const n = cls === "normal";
  per("T1", PROF, (s) => s.collapsedToFloor === 0 && Object.values(s.checkpoints ?? {}).every((c) => c.collapsed === 0),
    (s) => `kollaps ${fmt(s.collapsedToFloor)} / tjekpunkter ${Object.values(s.checkpoints ?? {}).map((c) => fmt(c.collapsed)).join("/")}`);
  per("T2", ALL, (s) => s.frozen <= 0.05, (s) => `frosset ${fmt(s.frozen)}`);
  per("T3", PROF, (s) => s.absErrMedian <= (n ? 2.0 : 3.0), (s) => `abs(e) ${fmt(s.absErrMedian)}`);
  per("T4", ["E"], (s) => s.finalMedian <= 286 && s.above1000AtEnd <= 0.05 && s.lateMaxP90 <= 1000,
    (s) => `slut ${fmt(s.finalMedian)}, > 1.000 ${fmt(s.above1000AtEnd)}, maks. p90 ${fmt(s.lateMaxP90)}`);
  per("T5", PROF, (s) => s.stuckHigh <= 0.10 && (!n || s.bias <= 1.0), (s) => `for højt ${fmt(s.stuckHigh)}, bias ${fmt(s.bias)}`);
  per("T6", PROF, (s) => s.stuckLow <= (n ? 0.10 : 0.20), (s) => `for lavt ${fmt(s.stuckLow)}`);
  per("T7", PROF, (s) => s.extremeHard <= (n ? 0.10 : 0.25), (s) => `ekstremt svære ${fmt(s.extremeHard)}`);
  per("T8", ["C", "D", "G", "H"], (s, p) => (p === "C"
    ? s.trackAbsMedian <= (n ? 1.5 : 2.5) && s.lagAnswers <= (n ? 150 : 250)
    : typeof s.neverRecovered === "number" && s.neverRecovered <= (n ? 0.10 : 0.20)),
  (s, p) => (p === "C" ? `løbende abs(e) ${fmt(s.trackAbsMedian)}, forsinkelse ${fmt(s.lagAnswers)}` : `aldrig genfundet ${fmt(s.neverRecovered)}`));
  per("T9", ALL, (s) => (s.repeatGapMin === null || s.repeatGapMin >= 30) && s.emergencyShare === 0,
    (s) => `min. afstand ${fmt(s.repeatGapMin)}, nødsti ${fmt(s.emergencyShare)}`);
  if (cls !== "lille") per("T10", ALL, (s) => s.newShare >= 0.25, (s) => `nye ${fmt(s.newShare)}`);
  per("T11", ALL, (s) => s.maxServesMax <= 34, (s) => `maks. visninger ${fmt(s.maxServesMax)}`);
  return out;
}

export function evaluate(runs) {
  const byPolicy = new Map();
  for (const run of runs) {
    const [policy, ...rest] = run.label.split(" · ");
    const scen = rest.join(" · ");
    if (!byPolicy.has(policy)) byPolicy.set(policy, []);
    byPolicy.get(policy).push({ scen, cls: CLASS[run.config.bank], run, checks: CLASS[run.config.bank] === "nødsti" ? [] : checkRun(run) });
  }
  const verdict = {};
  for (const [policy, list] of byPolicy) {
    const graded = list.filter((x) => x.cls !== "nødsti");
    const fails = graded.flatMap((x) => x.checks.filter((c) => !c.ok).map((c) => ({ scenario: x.scen, check: c.id, profiles: c.bad, detail: c.detail })));
    const total = graded.reduce((a, x) => a + x.checks.length, 0);
    verdict[policy] = { scenarios: graded.length, checks: total, passed: total - fails.length, pass: graded.length > 0 && fails.length === 0, fails };
  }
  return { byPolicy, verdict };
}

const COLS = [["collapsedToFloor", "kollaps"], ["frozen", "frosset"], ["absErrMedian", "abs(e)"], ["bias", "bias"], ["stuckLow", "lavt"], ["stuckHigh", "højt"],
  ["extremeHard", "ekstr."], ["fit", "passende"], ["newShare", "nye"], ["repeatGapMin", "min.afst."], ["maxServesMax", "maks.vis."], ["emergencyShare", "nødsti"], ["meanFoldWeight", "vægt"]];

export function tables({ byPolicy, verdict }, suite) {
  const md = [`# ${suite}: tabeller og mekanisk dom (T1–T11, R3-KRITERIER.md)`, "",
    "Genereret af `level-engine-r3-report.mjs` fra partfilerne. Én tabel pr. politik × scenarie; E er gætteren (slut/maks. i egne kolonner).", ""];
  md.push("## Dom pr. politik", "", "| Politik | Scenarier | Krav bestået | Dom |", "|---|---|---|---|");
  for (const [p, v] of Object.entries(verdict)) md.push(`| ${p} | ${v.scenarios} | ${v.passed}/${v.checks} | ${p.startsWith("baseline") ? "reference" : v.pass ? "**består**" : "**består ikke**"} |`);
  md.push("");
  for (const [p, v] of Object.entries(verdict)) if (!p.startsWith("baseline") && v.fails.length) {
    md.push(`### Fejl: ${p}`, "", "| Scenarie | Krav | Profiler | Værdier |", "|---|---|---|---|");
    for (const f of v.fails) md.push(`| ${f.scenario} | ${f.check} | ${f.profiles.join(", ")} | ${f.detail} |`);
    md.push("");
  }
  for (const [p, list] of byPolicy) for (const x of list) {
    md.push(`## ${p} · ${x.scen} (${x.cls})`, "", `| Profil | ${COLS.map((c) => c[1]).join(" | ")} | C løb./forsink. | E slut/>1000/maks.p90 |`, `|---|${COLS.map(() => "---").join("|")}|---|---|`);
    for (const k of ALL) {
      const s = x.run.profiles[k];
      if (!s) continue;
      md.push(`| ${k} | ${COLS.map(([c]) => fmt(s[c])).join(" | ")} | ${k === "C" ? `${fmt(s.trackAbsMedian)} / ${fmt(s.lagAnswers)}` : ""} | ${k === "E" ? `${fmt(s.finalMedian)} / ${fmt(s.above1000AtEnd)} / ${fmt(s.lateMaxP90)}` : ""} |`);
    }
    md.push("");
  }
  return md.join("\n") + "\n";
}

function cli(argv) {
  const arg = (n) => { const i = argv.indexOf(`--${n}`); if (i < 0 || !argv[i + 1]) throw new Error(`level-r3-report: --${n} is required`); return argv[i + 1]; };
  const dir = arg("in"), suite = arg("suite"), out = arg("out");
  if (!["r3screen", "r3holdout"].includes(suite)) throw new Error("level-r3-report: unknown suite");
  const files = readdirSync(dir).filter((f) => f.startsWith(`${suite}.part-`) && f.endsWith(".json")).sort();
  if (files.length === 0) throw new Error("level-r3-report: no part files");
  const runs = files.map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
  const ev = evaluate(runs);
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/${suite}-tables.md`, tables(ev, suite));
  writeFileSync(`${out}/${suite}-verdict.json`, JSON.stringify({ suite, parts: files.length, simVersion: [...new Set(runs.map((r) => r.simVersion))], verdict: ev.verdict }, null, 1) + "\n");
  for (const [p, v] of Object.entries(ev.verdict)) process.stdout.write(`${p}: ${v.passed}/${v.checks}${v.pass ? " BESTÅR" : ""}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { cli(process.argv.slice(2)); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(64); }
}
