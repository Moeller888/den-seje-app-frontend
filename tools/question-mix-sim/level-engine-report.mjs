// Renders the level-engine simulator's JSON results (level-engine-sim.mjs --out <dir>) as readable
// tables (Markdown) and one self-contained HTML page with the level curves (inline SVG, no external
// resources, opens locally).
//
// Usage:  node tools/question-mix-sim/level-engine-report.mjs <results-dir> <out-dir>
//   reads <results-dir>/{baseline,models,banks,sensitivity,f1,banksize,holdout}.json (whichever exist)
//   writes <out-dir>/tables.md, <out-dir>/curves.html and <out-dir>/counts.json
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

// ── F1/F3 round (2026-12-02): one row per configuration, means over the non-guesser profiles ───────
const avg = (xs) => { const v = xs.filter((x) => typeof x === "number" && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const nonGuess = (r) => Object.entries(r.profiles).filter(([k]) => k !== "E").map(([, p]) => p);
const cp = (r, T, k) => avg(nonGuess(r).map((p) => p.checkpoints?.[T]?.[k]));
const policyTable = (doc) => table(["konfiguration", "kollaps", "abs(e) median", "A stærk abs(e)", "B udfordret abs(e)", "passende", "ekstremt svær", "nye opgaver", "gent.-afstand middel / min",
  "kollaps @200 / @500 / @1000", "passende sidste 100 @1000", "E gætter: slut median / maks. stigning p90 / serveret niveau middel"],
  doc.runs.map((r) => { const ps = nonGuess(r), e = r.profiles.E ?? {};
    return [r.label, avg(ps.map((p) => p.collapsedToFloor)), avg(ps.map((p) => p.absErrMedian)), r.profiles.A?.absErrMedian, r.profiles.B?.absErrMedian,
      avg(ps.map((p) => p.fit)), avg(ps.map((p) => p.extremeHard)), avg(ps.map((p) => p.newShare)),
      `${fmt(avg(ps.map((p) => p.repeatGapMean)))} / ${fmt(Math.min(...ps.map((p) => p.repeatGapMin ?? Infinity)) === Infinity ? null : Math.min(...ps.map((p) => p.repeatGapMin ?? Infinity)))}`,
      `${fmt(cp(r, 200, "collapsed"))} / ${fmt(cp(r, 500, "collapsed"))} / ${fmt(cp(r, 1000, "collapsed"))}`, cp(r, 1000, "fitLast100"),
      `${fmt(e.finalMedian)} / ${fmt(e.maxGainP90)} / ${fmt(e.servedLevelMean)}`]; }));
const f1 = load("f1");
if (f1) md.push(`## F1-alternativer (seeds S1) — ${f1.runs.length} konfigurationer, ${f1.pupils} elever/profil, ${f1.length} svar`, "",
  "Middel over profilerne A, B, C, D, F, G, H (gætteren E vises for sig). \"kollaps\" = andel elever på niveau ≤ 143 ved slut, mens θ75 ≥ 1.000.", "", policyTable(f1), "");
const bs = load("banksize");
if (bs) md.push(`## Bankstørrelse: indhold alene vs. motorændring — ${bs.runs.length} konfigurationer`, "", "real+N = den rigtige bankform, hver af de 35 celler fyldt op til mindst N opgaver.", "", policyTable(bs), "");
const sens = load("sensitivity");
if (sens) {
  md.push(`## F3 / trinregel-følsomhed (seeds S1) — ${sens.runs.length} konfigurationer, ${sens.pupils} elever/profil, ${sens.length} svar`, "",
    table(["konfiguration", "konv. median (A/B/C/H)", "aldrig konv. (middel)", "abs(e) median (middel)", "udsving (middel)", "store fald/elev (middel)", "H sen fremgang: genfinding median / aldrig", "G retur: genfinding median / aldrig", "D tilbagegang: abs(e) under ændring", "kollaps", "E slut median / maks. stigning p90"],
      sens.runs.map((r) => { const p = r.profiles, ps = nonGuess(r);
        return [r.label, ["A", "B", "C", "H"].map((k) => fmt(p[k]?.convMedian)).join(" / "), avg(ps.map((x) => x.neverConverged)), avg(ps.map((x) => x.absErrMedian)), avg(ps.map((x) => x.swingCells)), avg(ps.map((x) => x.bigDropsPerPupil)),
          `${fmt(p.H?.recoverMedian)} / ${fmt(p.H?.neverRecovered)}`, `${fmt(p.G?.recoverMedian)} / ${fmt(p.G?.neverRecovered)}`, p.D?.lagDuringChange, avg(ps.map((x) => x.collapsedToFloor)),
          `${fmt(p.E?.finalMedian)} / ${fmt(p.E?.maxGainP90)}`]; })), "");
  const starts = sens.runs.filter((r) => r.profiles.A?.byStart);
  if (starts.length) {
    const keys = Object.keys(starts[0].profiles.A.byStart);
    md.push("F3 pr. startniveau, profil A (fagligt stærk): konvergens median / andel aldrig", "",
      table(["konfiguration", ...keys.map((k) => `${k} (start ${starts[0].profiles.A.byStart[k].seed})`)],
        starts.map((r) => [r.label, ...keys.map((k) => `${fmt(r.profiles.A.byStart[k].convMedian)} / ${fmt(r.profiles.A.byStart[k].neverConverged)}`)])), "");
  }
}
const ho = load("holdout");
if (ho) {
  const pol = { ...ho, runs: ho.runs.filter((r) => !r.config.params) };
  const par = ho.runs.filter((r) => r.config.params);
  md.push(`## Kontrol på nye seeds (S2), andre svarmodeller og banker — ${ho.runs.length} konfigurationer`, "", "F1-politikker:", "", policyTable(pol), "");
  if (par.length) md.push("F3-kandidater:", "", table(["konfiguration", "konv. median (A/B/C/H)", "aldrig konv. (middel)", "abs(e) median (middel)", "udsving (middel)", "store fald/elev", "E slut median / maks. stigning p90"],
    par.map((r) => { const p = r.profiles, ps = nonGuess(r); return [r.label, ["A", "B", "C", "H"].map((k) => fmt(p[k]?.convMedian)).join(" / "), avg(ps.map((x) => x.neverConverged)),
      avg(ps.map((x) => x.absErrMedian)), avg(ps.map((x) => x.swingCells)), avg(ps.map((x) => x.bigDropsPerPupil)), `${fmt(p.E?.finalMedian)} / ${fmt(p.E?.maxGainP90)}`]; })), "");
}

// ── Holdout verdict for the locked round-2 candidate: K1–K10 exactly as in FASTLAAS-R2-HOLDOUT.md ──────
const CAND = "R2: D R1 g30 fold ≤ 2 + gentagelser foldes", BASE = "baseline (v1)";
const SCEN = { H1: "real · M3 · S2", H2: "uniform · M4 · S2", H3: "gap · M2 · S2", H4: "real · M1 + hukommelse 0,5 · S2" };
const NE = ["A", "B", "C", "D", "F", "G", "H"];
let verdict = null;
if (ho) {
  const get = (pol, sc) => ho.runs.find((r) => r.label === `${pol} · ${SCEN[sc]}`) ?? null;
  const checks = [];
  const chk = (k, sc, ok, detail) => checks.push({ k, scenario: sc, ok: !!ok, detail });
  for (const sc of Object.keys(SCEN)) {
    const c = get(CAND, sc), b = get(BASE, sc);
    if (!c || !b) { chk("data", sc, false, "konfiguration mangler"); continue; }
    const P = c.profiles, Q = b.profiles, main = sc !== "H3";
    const m = (run, key, ps = NE) => avg(ps.map((p) => run.profiles[p]?.[key]));
    const bad = (pred) => NE.filter((p) => !pred(P[p], Q[p], p));
    let x;
    x = bad((p) => p.collapsedToFloor <= 0.05);
    chk("K1", sc, x.length === 0 && m(c, "collapsedToFloor") <= 0.02, `middel ${fmt(m(c, "collapsedToFloor"))} (baseline ${fmt(m(b, "collapsedToFloor"))})${x.length ? "; > 0,05: " + x.join(",") : ""}`);
    if (main) { x = bad((p) => p.absErrMedian <= 2.0); chk("K2", sc, m(c, "absErrMedian") <= 1.0 && x.length === 0, `middel ${fmt(m(c, "absErrMedian"))} (baseline ${fmt(m(b, "absErrMedian"))})${x.length ? "; > 2: " + x.map((p) => `${p} ${fmt(P[p].absErrMedian)}`).join(", ") : ""}`); }
    else chk("K2", sc, m(c, "absErrMedian") <= m(b, "absErrMedian"), `middel ${fmt(m(c, "absErrMedian"))} vs baseline ${fmt(m(b, "absErrMedian"))}`);
    if (main) chk("K3", sc, P.A.absErrMedian <= 1.0 && P.A.stuckLow <= 0.10, `A abs(e) ${fmt(P.A.absErrMedian)}, fast lavt ${fmt(P.A.stuckLow)}`);
    else chk("K3", sc, P.A.stuckLow <= Q.A.stuckLow + 0.10, `A fast lavt ${fmt(P.A.stuckLow)} vs baseline ${fmt(Q.A.stuckLow)}`);
    if (main) { x = ["C", "D", "G", "H"].filter((p) => !(typeof P[p]?.neverRecovered === "number" && P[p].neverRecovered <= 0.10)); chk("K4", sc, x.length === 0, ["C", "D", "G", "H"].map((p) => `${p} ${fmt(P[p]?.neverRecovered)}`).join(", ")); }
    const e = P.E;
    chk("K5", sc, e.finalMedian <= 286 && e.above1000AtEnd <= 0.05 && e.lateMaxP90 <= 1000, `slut median ${fmt(e.finalMedian)}, > 1.000 ${fmt(e.above1000AtEnd)}, maks. efter 20 % p90 ${fmt(e.lateMaxP90)} (baseline ${fmt(Q.E.finalMedian)} / ${fmt(Q.E.above1000AtEnd)} / ${fmt(Q.E.lateMaxP90)})`);
    const all = Object.keys(P);
    if (main) chk("K6", sc, m(c, "newShare", all) >= 0.25, `nye opgaver ${fmt(m(c, "newShare", all))}`);
    x = all.filter((p) => !(P[p].maxServesMax === null || P[p].maxServesMax <= 34));
    chk("K7", sc, x.length === 0, `maks. visninger: ${all.map((p) => `${p} ${fmt(P[p].maxServesMedian)}/${fmt(P[p].maxServesMax)}`).join(", ")}`);
    x = all.filter((p) => !(P[p].repeatGapMin === null || P[p].repeatGapMin >= 30));
    chk("K8", sc, x.length === 0, `min. afstand: ${all.map((p) => `${p} ${fmt(P[p].repeatGapMin)}`).join(", ")}`);
    x = bad((p, q) => (main ? p.stuckLow <= 0.10 && p.stuckHigh <= 0.10 : p.stuckLow <= q.stuckLow + 0.10 && p.stuckHigh <= q.stuckHigh + 0.10));
    chk("K9", sc, x.length === 0, x.length ? x.map((p) => `${p} lavt ${fmt(P[p].stuckLow)} højt ${fmt(P[p].stuckHigh)} (baseline ${fmt(Q[p].stuckLow)}/${fmt(Q[p].stuckHigh)})`).join("; ") : "ingen over grænsen");
    if (main) { x = bad((p) => p.extremeHard <= 0.25); chk("K10", sc, m(c, "extremeHard") <= m(b, "extremeHard") && x.length === 0, `middel ${fmt(m(c, "extremeHard"))} vs baseline ${fmt(m(b, "extremeHard"))}${x.length ? "; > 0,25: " + x.map((p) => `${p} ${fmt(P[p].extremeHard)}`).join(", ") : ""}`); }
  }
  verdict = { candidate: CAND, passed: checks.length > 0 && checks.every((c) => c.ok), failed: checks.filter((c) => !c.ok), checks };
  md.push(`## Holdout-dom for runde 2-kandidaten (K1–K10 som fastlåst i FASTLAAS-R2-HOLDOUT.md)`, "",
    `**${verdict.passed ? "BESTÅET" : "IKKE BESTÅET"}**: ${checks.filter((c) => c.ok).length} af ${checks.length} kontroller bestået.`, "",
    table(["kriterium", "scenarie", "bestået", "detaljer"], checks.map((c) => [c.k, `${c.scenario} ${SCEN[c.scenario] ?? ""}`, c.ok ? "ja" : "**NEJ**", c.detail])), "");
  // Per profile and scenario: baseline vs candidate (a good mean must not hide a bad profile).
  const PCOLS = [["collapsedToFloor", "kollaps"], ["absErrMedian", "abs(e) med."], ["absErrP90", "abs(e) p90"], ["convMedian", "konv. med."], ["fit", "passende"], ["extremeHard", "ekstremt svær"],
    ["newShare", "nye"], ["repeatGapMin", "min. afstand"], ["maxServesMax", "maks. visn."], ["stuckLow", "fast lavt"], ["stuckHigh", "fast højt"], ["neverRecovered", "aldrig genfundet"]];
  for (const sc of Object.keys(SCEN)) {
    const c = get(CAND, sc), b = get(BASE, sc);
    if (!c || !b) continue;
    md.push(`### ${sc} ${SCEN[sc]}: baseline → kandidat pr. profil`, "",
      table(["profil", ...PCOLS.map((x) => x[1])], NE.map((p) => [`${p} ${PROFILES[p].name}`, ...PCOLS.map(([k]) => `${fmt(b.profiles[p]?.[k])} → ${fmt(c.profiles[p]?.[k])}`)])), "",
      `E gætter: slutniveau median ${fmt(b.profiles.E.finalMedian)} → ${fmt(c.profiles.E.finalMedian)}; maks. efter 20 % p90 ${fmt(b.profiles.E.lateMaxP90)} → ${fmt(c.profiles.E.lateMaxP90)}; > 1.000 ved slut ${fmt(b.profiles.E.above1000AtEnd)} → ${fmt(c.profiles.E.above1000AtEnd)}; rigtige ${fmt(b.profiles.E.correctRate)} → ${fmt(c.profiles.E.correctRate)}; nye opgaver ${fmt(b.profiles.E.newShare)} → ${fmt(c.profiles.E.newShare)}.`, "");
  }
}

// Machine-readable counts: every configuration once (a suite's runs are disjoint; cached parts are the same runs).
const counts = { suites: {}, totalPupils: 0, totalAnswers: 0 };
for (const n of ["smoke", "baseline", "models", "banks", "sensitivity", "f1", "banksize", "holdout"]) {
  const d = load(n); if (!d) continue;
  const c = { configs: d.runs.length, pupils: d.runs.reduce((a, r) => a + r.totalPupils, 0), answers: d.runs.reduce((a, r) => a + r.totalAnswers, 0), simVersion: d.simVersion };
  counts.suites[n] = c; counts.totalPupils += c.pupils; counts.totalAnswers += c.answers;
}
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
writeFileSync(`${outDir}/counts.json`, JSON.stringify(counts, null, 1) + "\n");
if (verdict) writeFileSync(`${outDir}/holdout-verdict.json`, JSON.stringify(verdict, null, 1) + "\n");
process.stdout.write(`wrote ${outDir}/tables.md, counts.json${base ? " and curves.html" : ""}\n`);
