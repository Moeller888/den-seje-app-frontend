// FASE 0.8 DEL 8: afgrænset forsøg med BETINGET ekstra tjek i P1. KUN SYNTETISK. Kriterier fastlagt før kørslen i
// p1-betinget-kriterier.json (SHA-256 skrives i resultatet). Model 0.6.1; resultaterne blandes ikke med 0.6.0.
//   node tools/mastery-fold/p1-betinget.mjs [--n 150] [--out fil.json]
// Udvælgeren ser kun det, en server kan se: motorens output, sessionen og målets egen tjekhistorik (view.historik).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { simulateLearner, ALL_TYPES, ROUTERS, typeNo, SIM_MODEL_VERSION } from "./sim-model-061.mjs";
import { vælgAktivitet, UDVÆLGER_VERSION } from "./evidens-udvaelger.mjs";
import { medEkstraTjek } from "./p1-undersoegelse.mjs";
import { CONFIGS } from "./configs-fase06.mjs";

const NÅET = ["klaret_i_dag", "formodet_kendt"];

/** Betingelserne B1-B3 ud fra observerbare oplysninger. Returnerer listen af gældende betingelser. */
export function betingelser(view) {
  const h = view.historik ?? [];
  const ud = [];
  if (h.some((x) => x.ok === false)) ud.push("B1_modstrid");
  if (["ingen", "lav"].includes(view.r?.confidence)) ud.push("B2_usikker");
  if (h.filter((x) => x.ok === true).length < 3) ud.push("B3_lav_variation");
  return ud;
}
const passeretEfterSidsteFejl = (h) => { const i = h.map((x) => x.ok).lastIndexOf(false); return h.slice(i + 1).filter((x) => x.ok).length; };
const stærkKind = (view) => (view.tilladt.strong && view.bank.strong > 0 ? "strong" : view.tilladt.mc && view.bank.mc > 0 ? "mc" : null);

/** X3: betinget ekstra tjek i samme session. */
export function x3(view) {
  const base = vælgAktivitet(view);
  if (base.type !== "stop" || !NÅET.includes(view.r?.state)) return base;
  const svar = view.session.filter((x) => x.ok !== undefined);
  if (svar.length >= view.maxSvar || view.session.some((x) => x.type === "ekstra") || (svar.length && !svar.at(-1).ok)) return base;
  const b = betingelser(view), kind = stærkKind(view);
  if (!b.length || !kind) return base;
  return { type: "ekstra", kind, mode: "check", sub: null, grund: `betinget ekstra tjek: ${b.join("+")}`, betingelser: b };
}

/** X4: betinget tjek i en senere session (ved sessionens start, når målet er mestret og intet tjek er forfaldent). */
export function x4(view) {
  const base = vælgAktivitet(view);
  const due = view.r?.attributes?.nyt_tjek_anbefalet === true;
  if (view.session.length || view.r?.state !== "mestret" || due) return base;
  const h = view.historik ?? [];
  const kind = stærkKind(view);
  if (!h.some((x) => x.ok === false) || passeretEfterSidsteFejl(h) >= 3 || !kind) return base;
  return { type: "ekstra", kind, mode: "review", sub: null, grund: "bekræftende tjek i ny session efter modstrid", betingelser: ["B1_modstrid", "efter_fejl<3"] };
}

export const VARIANTER = {
  R2: ROUTERS.R2_tjek_først,
  P1: { select: vælgAktivitet, maxSvar: 4 },
  X1: { select: medEkstraTjek(false), maxSvar: 4 },
  X3: { select: x3, maxSvar: 4 },
  X4: { select: x4, maxSvar: 4 },
};

export function kørCelle(typeId, variant, n, S = 14) {
  const type = ALL_TYPES[typeId], R = VARIANTER[variant], params = CONFIGS.E_to_stærke_forsinkede;
  const a = { n: 0, ever: 0, end: 0, answers: 0, fnS: 0, truthS: 0, firstSum: 0, firstN: 0, ekstra: 0, ekstraFejl: 0, udløst: {} };
  for (let i = 0; i < n; i++) {
    let næste = null;
    const sel = R.select ? { ...R, select: (v) => { const act = R.select(v); næste = act.type === "ekstra" ? act : null; return act; } } : R;
    const o = simulateLearner(type, params, sel, 8_000_000 + 1000 * typeNo(typeId) + i, S, {
      trace: (e) => {
        if (e.ev === "answer" && næste) {
          a.ekstra++; if (!e.ok) a.ekstraFejl++;
          for (const b of næste.betingelser ?? ["obligatorisk"]) a.udløst[b] = (a.udløst[b] ?? 0) + 1;
          næste = null;
        }
      },
    });
    a.n++; a.ever += o.ever; a.end += o.end; a.answers += o.answers; a.fnS += o.fnSessions; a.truthS += o.truthSessions;
    if (o.firstSession !== null) { a.firstSum += o.firstSession; a.firstN++; }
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
  const n = Number(arg("--n", 150)), out = arg("--out", null);
  const kritFil = new URL("./p1-betinget-kriterier.json", import.meta.url);
  const krit = JSON.parse(readFileSync(kritFil, "utf8"));
  const kritHash = createHash("sha256").update(readFileSync(kritFil)).digest("hex");
  const T = krit.typer;
  const res = {};
  for (const t of [...T.falsk_sandhed, ...T.kompetente, ...T.langsom_fremgang, ...T.pludselig_fremgang]) for (const v of Object.keys(VARIANTER)) {
    const c = kørCelle(t, v, n);
    res[`${t}|${v}`] = { ...c, everPct: (100 * c.ever) / c.n, everCI: wilson(c.ever, c.n), endPct: (100 * c.end) / c.n, svar: c.answers / c.n, fnPct: c.truthS ? (100 * c.fnS) / c.truthS : null, førsteSession: c.firstN ? c.firstSum / c.firstN : null };
    process.stderr.write(".");
  }
  const pulje = (v) => { let k = 0, m = 0; for (const t of T.falsk_sandhed) { k += res[`${t}|${v}`].ever; m += res[`${t}|${v}`].n; } return { pct: (100 * k) / m, ci: wilson(k, m) }; };
  const vurd = {};
  for (const v of ["X1", "X3", "X4"]) {
    const fP = pulje("P1").pct, fV = pulje(v).pct;
    const K1 = fP - fV >= 3 || (fP > 0 && (fP - fV) / fP >= 0.2);
    let K2 = true, K3 = true, svV = 0, svP = 0;
    for (const t of T.kompetente) {
      const c = res[`${t}|${v}`], p = res[`${t}|P1`], r = res[`${t}|R2`];
      if (c.svar > 1.1 * r.svar) K2 = false;
      svV += c.svar; svP += p.svar;
      if (c.fnPct - p.fnPct > 2) K3 = false;
    }
    if (svV > 1.1 * svP) K2 = false;
    const d8 = res[`D8_langsom_fremgang|${v}`], d8p = res[`D8_langsom_fremgang|P1`];
    const K4 = d8.fnPct - d8p.fnPct <= 3 && d8.førsteSession - d8p.førsteSession <= 1;
    const K5 = res[`M1_lærer_i_spring|${v}`].endPct >= res[`M1_lærer_i_spring|P1`].endPct - 3;
    vurd[v] = { K1, K2, K3, K4, K5, kandidat: K1 && K2 && K3 && K4 && K5, falskPulje: pulje(v), falskPuljeP1: pulje("P1") };
  }
  const resultat = { sim: SIM_MODEL_VERSION, udvælger: UDVÆLGER_VERSION, kriterierSha256: kritHash, n, resultater: res, vurdering: vurd };
  if (out) writeFileSync(out, JSON.stringify(resultat, null, 1));
  console.log(JSON.stringify(vurd));
}
