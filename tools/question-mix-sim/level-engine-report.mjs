// Renders the level-engine simulator's JSON results (level-engine-sim.mjs --out <dir>) as readable
// tables (Markdown) and one self-contained HTML page with the level curves (inline SVG, no external
// resources, opens locally).
//
// Usage:  node tools/question-mix-sim/level-engine-report.mjs <results-dir> <out-dir>
//   reads <results-dir>/{baseline,models,banks,sensitivity,holdout}.json (whichever exist)
//   writes <out-dir>/tables.md and <out-dir>/curves.html
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { PROFILES, METRIC_DEFS, MODELS } from "./level-engine-sim.mjs";

const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) { process.stderr.write("usage: level-engine-report.mjs <results-dir> <out-dir>\n"); process.exit(64); }
const load = (n) => (existsSync(`${inDir}/${n}.json`) ? JSON.parse(readFileSync(`${inDir}/${n}.json`, "utf8")) : null);
const fmt = (v) => (v === null || v === undefined ? "–" : typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v));
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(fmt).join(" | ")} |`)].join("\n");
const md = [];

const COLS = [
  ["absErrMedian", "abs(e) median"], ["absErrP90", "abs(e) p90"], ["bias", "bias"], ["convMedian", "konv. median"], ["neverConverged", "aldrig konv."],
  ["swingCells", "udsving"], ["stuckLow", "fast lavt"], ["stuckHigh", "fast højt"], ["collapsedToFloor", "kollaps"],
  ["bigDropsPerPupil", "store fald/elev"], ["correctRate", "rigtige"], ["tooEasy", "for let"], ["fit", "passende"], ["tooHard", "for svær"], ["outsideNear", "uden for nær-tier"], ["repeats", "gentagelser"],
];
const profileTable = (run) => table(["profil", "elever", "svar", ...COLS.map((c) => c[1])],
  Object.entries(run.profiles).filter(([k]) => k !== "E").map(([k, p]) => [`${k} ${PROFILES[k].name}`, p.pupils, p.answers, ...COLS.map((c) => p[c[0]])]));
const guessTable = (runs) => table(["kørsel", "slutniveau median", "slut p90", "slut maks", "maks. stigning p90", "maks. stigning maks", "maks. efter 20 % p90", "> 1.000 ved slut", "slutter over start", "rigtige"],
  runs.filter((r) => r.profiles.E).map((r) => { const e = r.profiles.E; return [r.label, e.finalMedian, e.finalP90, e.finalMax, e.maxGainP90, e.maxGainMax, e.lateMaxP90, e.above1000AtEnd, e.endAboveSeed, e.correctRate]; }));

md.push("## Definitioner (fastlagt før de store kørsler)", "", ...Object.values(METRIC_DEFS).map((d) => `- ${d}`), "",
  "Svarmodeller: " + Object.entries(MODELS).map(([k, m]) => `**${k}** a=${m.a}, slip=${m.slip} (${m.note})`).join("; ") + ".", "");

const base = load("baseline");
if (base) {
  for (const run of base.runs) {
    md.push(`## ${run.label} — ${run.totalPupils} elever, ${run.totalAnswers.toLocaleString("da-DK")} svar, bank ${run.bankSize} opgaver`, "", profileTable(run), "");
    md.push("Gætter (E):", "", guessTable([run]), "");
    const starts = Object.entries(run.profiles).filter(([, p]) => p.byStart);
    if (starts.length) {
      const keys = Object.keys(starts[0][1].byStart);
      md.push("Pr. startniveau (abs(e) median / konvergens median / andel aldrig):", "",
        table(["profil", ...keys.map((k) => `${k} (start ${starts[0][1].byStart[k].seed})`)],
          starts.filter(([k]) => k !== "E").map(([k, p]) => [k, ...keys.map((s) => `${fmt(p.byStart[s].absErrMedian)} / ${fmt(p.byStart[s].convMedian)} / ${fmt(p.byStart[s].neverConverged)}`)])), "");
    }
    const adapt = ["C", "D", "G"].filter((k) => run.profiles[k]);
    md.push("Tilpasning:", "", table(["profil", "middel abs(e) under ændring", "genfinding median", "genfinding p90", "aldrig genfundet"],
      adapt.map((k) => { const p = run.profiles[k]; return [`${k} ${PROFILES[k].name}`, p.lagDuringChange, p.recoverMedian, p.recoverP90, p.neverRecovered]; })), "");
  }
}
const KEY = ["absErrMedian", "bias", "convMedian", "neverConverged", "swingCells", "stuckLow", "collapsedToFloor", "fit", "correctRate"];
const compact = (title, doc) => {
  if (!doc) return;
  md.push(`## ${title} — ${doc.runs.length} konfigurationer, ${doc.pupils} elever/profil, ${doc.length} svar`, "");
  const profs = ["A", "B", "C", "D", "F", "G"];
  for (const k of KEY) {
    md.push(`**${COLS.find((c) => c[0] === k)?.[1] ?? k}**`, "", table(["konfiguration", ...profs], doc.runs.map((r) => [r.label, ...profs.map((p) => r.profiles[p]?.[k])])), "");
  }
  md.push("**Gætter (E)**", "", guessTable(doc.runs), "");
};
compact("Alternative svarmodeller", load("models"));
compact("Opgavebanker", load("banks"));
compact("Parameterfølsomhed (seeds S1)", load("sensitivity"));
compact("Kontrol på nye seeds og scenarier (S2)", load("holdout"));
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/tables.md`, `# Niveaumotor v1 — simulatortabeller (genereret)\n\nGenereret af \`level-engine-report.mjs\` fra JSON-resultaterne. Ikke redigér i hånden.\n\n${md.join("\n")}\n`);

// ── Curves: small multiples per profile, median level with p10–p90 band against the median θ75 ──────
if (base) {
  const W = 300, H = 170, P = { l: 34, r: 8, t: 22, b: 22 };
  const panel = (pk, pts, length) => {
    const x = (t) => P.l + (t / length) * (W - P.l - P.r);
    const y = (c) => H - P.b - (Math.max(0, Math.min(35, c)) / 35) * (H - P.t - P.b);
    const ok = (v) => v !== null && v !== undefined;
    const band = pts.filter((p) => ok(p.lvP10)).map((p) => `${x(p.t)},${y(p.lvP90)}`).concat(pts.filter((p) => ok(p.lvP10)).reverse().map((p) => `${x(p.t)},${y(p.lvP10)}`)).join(" ");
    const line = (k) => pts.filter((p) => ok(p[k])).map((p) => `${x(p.t)},${y(p[k])}`).join(" ");
    const grid = [0, 10, 20, 30].map((c) => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(c)}" y2="${y(c)}" class="grid"/><text x="${P.l - 4}" y="${y(c) + 3}" class="ax" text-anchor="end">${c}</text>`).join("");
    const hits = pts.map((p) => `<rect x="${x(p.t) - 4}" y="${P.t}" width="8" height="${H - P.t - P.b}" class="hit"><title>svar ${p.t}: niveau median ${fmt(p.lvP50)} celler (p10 ${fmt(p.lvP10)}, p90 ${fmt(p.lvP90)}); θ75 median ${fmt(p.thP50)}</title></rect>`).join("");
    return `<figure><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Profil ${pk}">${grid}
<text x="${P.l}" y="13" class="ttl">${pk} · ${PROFILES[pk].name}</text>
<polygon points="${band}" class="band"/><polyline points="${line("lvP50")}" class="lv"/>${pts.some((p) => ok(p.thP50)) ? `<polyline points="${line("thP50")}" class="th"/>` : ""}
<text x="${W - P.r}" y="${H - 6}" class="ax" text-anchor="end">svar → ${length}</text>${hits}</svg></figure>`;
  };
  const sections = base.runs.map((run) => `<h2>${run.label} — ${run.totalPupils} elever, ${run.totalAnswers.toLocaleString("da-DK")} svar</h2>
<div class="grid">${Object.entries(run.curves).map(([pk, pts]) => panel(pk, pts, run.config.length)).join("")}</div>`).join("\n");
  writeFileSync(`${outDir}/curves.html`, `<!DOCTYPE html><html lang="da"><head><meta charset="utf-8"><title>Niveaumotor v1 — niveaukurver (simulering)</title>
<style>
:root{--s:#fff;--t1:#191919;--t2:#666;--g:#e6e6e6;--c1:#257de0;--c1b:#cce3fd;--c2:#f47230}
@media (prefers-color-scheme:dark){:root{--s:#191919;--t1:#efefef;--t2:#9c9c9c;--g:#383838;--c1:#338ced;--c1b:#0e3d7e;--c2:#e76624}}
body{background:var(--s);color:var(--t1);font:14px system-ui,sans-serif;margin:24px;max-width:1300px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}figure{margin:0}
svg{width:100%;height:auto}.grid line.grid,line.grid{stroke:var(--g);stroke-width:1}.ax{fill:var(--t2);font-size:9px}.ttl{fill:var(--t1);font-size:11px;font-weight:600}
.band{fill:var(--c1b);opacity:.7}.lv{fill:none;stroke:var(--c1);stroke-width:2}.th{fill:none;stroke:var(--c2);stroke-width:2;stroke-dasharray:5 3}
.hit{fill:transparent}.hit:hover{fill:var(--g);opacity:.5}.legend span{margin-right:18px}.sw{display:inline-block;width:18px;height:0;border-top:2px solid;vertical-align:middle;margin-right:6px}
</style></head><body>
<h1>Niveaumotor v1 — niveaukurver (syntetiske elever)</h1>
<p>Y-aksen er celler på skalaen (1 celle = 10.000/35 ≈ 286 niveauer). Simulering under antagelser; <strong>ikke evidens for læringseffekt</strong>. Tal: <code>tables.md</code>. Hold musen over en kurve for værdier.</p>
<p class="legend"><span><i class="sw" style="border-color:var(--c1)"></i>elevens niveau, median (bånd: p10–p90)</span><span><i class="sw" style="border-color:var(--c2);border-top-style:dashed"></i>θ75, median (målet: 75 % rigtige)</span></p>
${sections}
</body></html>
`);
}
process.stdout.write(`wrote ${outDir}/tables.md${base ? " and curves.html" : ""}\n`);
