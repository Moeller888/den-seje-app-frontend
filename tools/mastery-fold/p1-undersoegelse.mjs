// FASE 0.7 DEL 8: afgrænset undersøgelse af P1 (evidensudvælgeren). KUN SYNTETISK. Kriterierne er fastlagt før kørslen
// i p1-undersoegelse-kriterier.json (filens SHA-256 skrives i resultatet).
//   node tools/mastery-fold/p1-undersoegelse.mjs [--n 200] [--out fil.json]
// Bruger sim-model 0.6.1. Den fastlåste udvælger (evidens-udvaelger.mjs) er uændret; varianterne ombryder den.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { simulateLearner, ALL_TYPES, ROUTERS, typeNo, SIM_MODEL_VERSION } from "./sim-model-061.mjs";
import { vælgAktivitet, UDVÆLGER_VERSION } from "./evidens-udvaelger.mjs";
import { CONFIGS } from "./configs-fase06.mjs";

const KRITISKE = ["A", "B"];
const NÅET = ["klaret_i_dag", "formodet_kendt"];

/** Ét ekstra uafhængigt tjek, hvor P1 ellers ville stoppe i klaret_i_dag/formodet_kendt. `målret`: vælg delmål. */
export function medEkstraTjek(målret) {
  return (view) => {
    const st = view.r?.state;
    const base = vælgAktivitet(view);
    if (base.type !== "stop" || !NÅET.includes(st)) return base;
    const svar = view.session.filter((x) => x.ok !== undefined);
    if (svar.length >= view.maxSvar || view.session.some((x) => x.type === "ekstra")) return base;
    if (svar.length && !svar.at(-1).ok) return base; // efter en fejl: ingen ekstra test oven i (læring før test)
    const kind = view.tilladt.strong && view.bank.strong > 0 ? "strong" : view.tilladt.mc && view.bank.mc > 0 ? "mc" : null;
    if (!kind) return base;
    const sub = målret ? svagestDelmål(view.historik ?? []) : null;
    return { type: "ekstra", kind, mode: "check", sub, grund: målret ? `ekstra tjek af mindst undersøgte delmål ${sub}` : "ekstra uafhængigt tjek" };
  };
}

/** Delmålet med færrest selvstændige tjek; lighed: færrest korrekte; derefter rækkefølgen i KRITISKE. */
export function svagestDelmål(historik) {
  const st = Object.fromEntries(KRITISKE.map((s) => [s, { n: 0, ok: 0 }]));
  for (const h of historik) if (st[h.sub]) { st[h.sub].n++; if (h.ok) st[h.sub].ok++; }
  return [...KRITISKE].sort((a, b) => st[a].n - st[b].n || st[a].ok - st[b].ok)[0];
}

export const VARIANTER = {
  R2: ROUTERS.R2_tjek_først,
  P1: { select: vælgAktivitet, maxSvar: 4 },
  X1: { select: medEkstraTjek(false), maxSvar: 4 },
  X2: { select: medEkstraTjek(true), maxSvar: 4 },
};

export function kørCelle(typeId, variant, n, S = 14) {
  const type = ALL_TYPES[typeId], R = VARIANTER[variant], params = CONFIGS.E_to_stærke_forsinkede;
  const a = { n: 0, ever: 0, end: 0, answers: 0, fnS: 0, truthS: 0, fpS: 0, ekstra: 0, ekstraFejl: 0, eleverMedFejletEkstra: 0, kandidatSessioner: 0, efterFejletEkstraMestret: 0 };
  for (let i = 0; i < n; i++) {
    let næsteErEkstra = false, fejletEkstra = false, fejlSession = null, mestretEfterFejl = false;
    const sel = R.select ? { ...R, select: (v) => { const act = R.select(v); næsteErEkstra = act.type === "ekstra"; return act; } } : R;
    const o = simulateLearner(type, params, sel, 7_000_000 + 1000 * typeNo(typeId) + i, S, {
      trace: (e) => {
        if (e.ev === "answer" && næsteErEkstra) { a.ekstra++; if (!e.ok) { a.ekstraFejl++; if (!fejletEkstra) fejlSession = e.s; fejletEkstra = true; } næsteErEkstra = false; }
        if (e.ev === "end") { if (NÅET.includes(e.state) || e.state === "mestret") a.kandidatSessioner++; if (fejlSession !== null && e.s > fejlSession && e.state === "mestret") mestretEfterFejl = true; }
      },
    });
    a.n++; a.ever += o.ever; a.end += o.end; a.answers += o.answers; a.fnS += o.fnSessions; a.truthS += o.truthSessions; a.fpS += o.fpSessions;
    if (fejletEkstra) a.eleverMedFejletEkstra++;
    if (mestretEfterFejl) a.efterFejletEkstraMestret++;
  }
  return a;
}

const wilson = (k, n) => {
  if (!n) return [null, null];
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [((c - h) / d) * 100, ((c + h) / d) * 100].map((x) => Math.round(x * 10) / 10);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const n = Number(arg("--n", 200)), out = arg("--out", null);
  const kritFil = new URL("./p1-undersoegelse-kriterier.json", import.meta.url);
  const krit = JSON.parse(readFileSync(kritFil, "utf8"));
  const kritHash = createHash("sha256").update(readFileSync(kritFil)).digest("hex");
  const typer = [...krit.typer.falsk_sandhed, ...krit.typer.kompetente, ...krit.typer.fremgang];
  const res = {};
  for (const t of typer) for (const v of Object.keys(VARIANTER)) {
    const c = kørCelle(t, v, n);
    res[`${t}|${v}`] = { ...c, everPct: (100 * c.ever) / c.n, everCI: wilson(c.ever, c.n), endPct: (100 * c.end) / c.n, svar: c.answers / c.n, fnPct: c.truthS ? (100 * c.fnS) / c.truthS : null };
    process.stderr.write(".");
  }
  const pulje = (v) => { let k = 0, m = 0; for (const t of krit.typer.falsk_sandhed) { k += res[`${t}|${v}`].ever; m += res[`${t}|${v}`].n; } return { pct: (100 * k) / m, ci: wilson(k, m) }; };
  const vurd = {};
  for (const v of ["X1", "X2"]) {
    const fP = pulje("P1").pct, fV = pulje(v).pct;
    const K1 = fP - fV >= 3 || (fP > 0 && (fP - fV) / fP >= 0.2);
    let svV = 0, svP = 0, K2 = true, K3 = true;
    for (const t of krit.typer.kompetente) {
      const c = res[`${t}|${v}`], p = res[`${t}|P1`], r = res[`${t}|R2`];
      if (c.svar > 1.1 * r.svar) K2 = false;
      svV += c.svar; svP += p.svar;
      if (c.fnPct - p.fnPct > 2) K3 = false;
    }
    if (svV > 1.15 * svP) K2 = false;
    const K4 = res[`M1_lærer_i_spring|${v}`].endPct >= res[`M1_lærer_i_spring|P1`].endPct - 3;
    vurd[v] = { K1, K2, K3, K4, kandidat: K1 && K2 && K3 && K4, falskPulje: pulje(v), falskPuljeP1: pulje("P1") };
  }
  const resultat = { sim: SIM_MODEL_VERSION, udvælger: UDVÆLGER_VERSION, kriterierSha256: kritHash, n, resultater: res, vurdering: vurd };
  if (out) writeFileSync(out, JSON.stringify(resultat, null, 1));
  console.log(JSON.stringify(vurd, null, 1));
}
