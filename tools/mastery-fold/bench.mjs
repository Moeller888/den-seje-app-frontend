// Lokal performancemåling (FASE 0.4, DEL 10). Syntetiske forløb; ingen elevdata.
//   node --expose-gc tools/mastery-fold/bench.mjs
import { foldMastery } from "./fold.mjs";
import { attempt as a, input, at, PILOT, rng } from "../../tests/mastery/support/contract.mjs";

const Q = ["s1", "s2", "s3", "s4", "s5", "s6", "m1", "m2", "m3", "m4", "m5", "m6", "a1", "a2"];
const MODES = ["check", "check", "review", "practice", "application", "diagnostic"];

/** Forløb med n hændelser. `distinct` = antal forskellige opgaver (realistisk: en opgavebank pr. mål). */
function history(n, seed, distinct = 200) {
  const rand = rng(seed);
  const atts = [];
  for (let i = 0; i < n; i++) {
    const q = Q[Math.floor(rand() * Q.length)];
    const id = Math.floor(rand() * distinct);
    atts.push(a(q, Math.floor(i / 25), (i % 25) * 0.2, rand() < 0.8, {
      attempt_id: `b${i}`, question_hash: `h${id}`, mode: MODES[Math.floor(rand() * MODES.length)],
    }));
  }
  return { inp: input(atts, { exposures: [{ at: at(0, 0), source: "app" }] }), now: at(Math.ceil(n / 25) + 1, 0) };
}

const median = (xs) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
const rows = [];
for (const n of [10, 100, 1_000, 10_000, 100_000, 1_000_000]) {
  const { inp, now } = history(n, n);
  const reps = n >= 1_000_000 ? 3 : n >= 100_000 ? 5 : n >= 10_000 ? 15 : 60;
  foldMastery(inp, PILOT, now); // opvarmning
  const times = [];
  let heap = 0;
  let out = null;
  for (let r = 0; r < reps; r++) {
    globalThis.gc?.();
    const h0 = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    out = foldMastery(inp, PILOT, now);
    times.push(performance.now() - t0);
    heap = Math.max(heap, process.memoryUsage().heapUsed - h0);
  }
  const same = JSON.stringify(foldMastery(inp, PILOT, now)) === JSON.stringify(out);
  const ms = median(times);
  rows.push({ n, ms, perEvent: (ms * 1000) / n, heapMB: heap / 2 ** 20, same, state: out.state, outKB: JSON.stringify(out).length / 1024 });
}
console.log("hændelser  median ms   µs/hændelse  ekstra heap MB  output KB  reproducerbar  tilstand");
for (const r of rows) {
  console.log(`${String(r.n).padStart(9)}  ${r.ms.toFixed(3).padStart(9)}  ${r.perEvent.toFixed(2).padStart(11)}  ${r.heapMB.toFixed(1).padStart(14)}  ${r.outKB.toFixed(0).padStart(9)}  ${String(r.same).padStart(13)}  ${r.state}`);
}
// Følsomhed for antal forskellige opgaver (rækken og basismængden vokser med dem).
console.log("\n10.000 hændelser, varierende antal forskellige opgaver:");
for (const d of [5, 50, 500, 5_000]) {
  const { inp, now } = history(10_000, 7, d);
  foldMastery(inp, PILOT, now);
  const times = Array.from({ length: 9 }, () => { const t0 = performance.now(); foldMastery(inp, PILOT, now); return performance.now() - t0; });
  console.log(`  ${String(d).padStart(5)} opgaver: ${median(times).toFixed(2)} ms`);
}
