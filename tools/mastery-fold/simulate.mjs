// Syntetisk stresstest og foreløbig kalibrering på den RIGTIGE motor (FASE 0.4, DEL 8-9).
// Ikke empirisk validering: elevtyperne er vores antagelser. Ingen elevdata.
//   node tools/mastery-fold/simulate.mjs [udvikling|holdout|alle] [elever]   (standard: alle, 600)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { foldMastery } from "./fold.mjs";
import { attempt as a, input, at, rng, PILOT } from "../../tests/mastery/support/contract.mjs";
import { CONFIGS } from "../../tests/mastery/support/cases-fase04.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const which = process.argv[2] ?? "alle";
const N = Number(process.argv[3] ?? 600);

// Opgavebank: 12 stærke (genkald, g = 0,01) og 12 multiple choice (g = 0,5), skiftevis delmål A og B.
const BANK = [
  ...Array.from({ length: 12 }, (_, i) => ({ id: `S${i}`, kind: "strong", tpl: "s1", sub: i % 2 ? "B" : "A" })),
  ...Array.from({ length: 12 }, (_, i) => ({ id: `M${i}`, kind: "mc", tpl: "m1", sub: i % 2 ? "B" : "A" })),
];

// ------------------------------------------------------------------------------------------- Elevtyper
// p(ctx) = sandsynlighed for korrekt svar uden hjælp. ctx: kind, seen, first (første svar i sessionen), s (sessionsnr.),
// gap (dage siden forrige session), day. `hint` = sandsynlighed for at bruge hjælp. `days` = sessionsdage.
const daily = (n, step = 1) => Array.from({ length: n }, (_, i) => i * step);
const irregular = (rand, n) => { let d = 0; return Array.from({ length: n }, (_, i) => (i === 0 ? 0 : (d += 1 + Math.floor(rand() * 3)))); };
const pk = (strong, mc) => (c) => (c.kind === "strong" ? strong : mc);

export const DEVELOPMENT = [
  { id: "U1_gætter", competent: false, p: pk(0.01, 0.25) },
  { id: "U2_delvis_viden", competent: false, p: pk(0.05, 0.5) },
  { id: "U3_genkender_uden_genkald", competent: false, p: pk(0.15, 0.9) },
  { id: "U4_husker_kun_samme_dag", competent: false, p: (c) => (c.first ? pk(0.2, 0.5)(c) : pk(0.85, 0.9)(c)) },
  { id: "U5_halvt_lært", competent: false, p: pk(0.5, 0.7) },
  { id: "U6_kompetent_slip", competent: true, p: pk(0.85, 0.9) },
  { id: "U7_kompetent", competent: true, p: pk(0.97, 0.98) },
].map((t, i) => ({ ...t, no: i + 1, checks: 3, days: () => daily(10) }));

export const HOLDOUT = [
  { id: "H01_systematisk_gætter", competent: false, checks: 5, days: (r) => irregular(r, 12), p: pk(0.02, 0.25) },
  { id: "H02_hjælpebruger", competent: false, checks: 3, hint: 0.7, p: pk(0.3, 0.6), days: (r) => irregular(r, 12) },
  { id: "H03_kendte_opgaver", competent: false, checks: 3, reuse: 0.5, p: (c) => (c.seen ? 0.95 : pk(0.25, 0.6)(c)), days: (r) => irregular(r, 14) },
  { id: "H04_få_svar", competent: true, checks: 2, p: pk(0.92, 0.95), days: () => daily(10, 7) },
  { id: "H05_langt_fravær", competent: true, checks: 3, absence: [4, 64], p: pk(0.93, 0.95), days: () => [0, 1, 2, 3, 64, 65, 66, 70, 80, 95] },
  { id: "H06_hurtig_glemsel", competent: false, checks: 3, p: (c) => pk(0.9, 0.95)(c) * (c.first ? Math.exp(-c.gap / 1.5) : 1), days: (r) => irregular(r, 12) },
  { id: "H07_kompetent_tilfældige_fejl", competent: true, checks: 3, off: 0.1, p: pk(0.88, 0.92), days: (r) => irregular(r, 12) },
  { id: "H08_langsom_stabil", competent: true, checks: 3, p: (c) => Math.min(0.95, 0.2 + c.s * 0.05), days: () => daily(25) },
  { id: "H09_ustabil", competent: false, checks: 3, p: (c) => c.sessionP, sessionP: (r) => 0.3 + r() * 0.65, days: (r) => irregular(r, 14) },
  { id: "H10_skiftende", competent: false, checks: 3, p: (c) => (c.s % 2 ? 0.35 : 0.95), days: () => daily(14) },
  { id: "H11_kendte_godt_nye_svagt", competent: false, checks: 3, practiceFirst: true, p: (c) => (c.seen ? 0.9 : pk(0.2, 0.55)(c)), days: (r) => irregular(r, 12) },
].map((t, i) => ({ ...t, no: i + 1 }));

// ----------------------------------------------------------------------------------------- Én elev
function simulate(type, params, seed) {
  const rand = rng(seed);
  const days = type.days(rand);
  const atts = [];
  const seenAt = new Map();
  let n = 0, checks = 0;
  let r = null, prevDay = null;
  const track = { ever: false, firstSession: null, checksToMastery: null, leftDuringAbsence: false, genopfriskAfter: false, earlyMastery: false, states: [] };
  const used = new Set();
  const pickItem = (kind, day) => {
    const pool = BANK.filter((b) => b.kind === kind);
    if (type.reuse && rand() < type.reuse) {
      const old = pool.filter((b) => seenAt.has(b.id) && day - seenAt.get(b.id) >= 7);
      if (old.length) return old[Math.floor(rand() * old.length)];
    }
    const fresh = pool.filter((b) => !used.has(b.id));
    const list = fresh.length ? fresh : pool;
    return list[Math.floor(rand() * list.length)];
  };
  const answer = (item, day, hour, mode, ctx) => {
    const usesHint = type.hint ? rand() < type.hint : false;
    let p = type.p({ ...ctx, kind: item.kind, seen: seenAt.has(item.id) });
    if (ctx.offDay) p *= 0.55;
    const correct = usesHint ? rand() < 0.9 : rand() < p;
    atts.push(a(item.tpl, day, hour, correct, {
      attempt_id: `e${n++}`, question_id: item.id, question_hash: `h-${item.id}`, subgoal_id: item.sub, mode, hints_used: usesHint ? 1 : 0,
    }));
    seenAt.set(item.id, day);
    used.add(item.id);
  };
  days.forEach((day, s) => {
    const gap = prevDay === null ? 99 : day - prevDay;
    prevDay = day;
    const ctx = { s, gap, day, first: true, offDay: type.off ? rand() < type.off : false, sessionP: type.sessionP ? type.sessionP(rand) : 0 };
    const state = r?.state ?? "ikke_påvist";
    let hour = 1;
    if (state === "mestret" || state === "genopfrisk") {
      // Ruten giver kun repetition, når den er forfalden eller eleven genopfrisker.
      if (state === "genopfrisk" || Date.parse(at(day, 1)) >= Date.parse(r.next_due)) {
        answer(pickItem(rand() < 0.5 ? "strong" : "mc", day), day, hour, "review", ctx);
        checks++;
      }
    } else {
      if (s === 0 || type.practiceFirst) {
        const it = pickItem(rand() < 0.5 ? "strong" : "mc", day);
        answer(it, day, (hour += 0.1), "practice", ctx);
        used.delete(it.id); // en øvet opgave kan senere komme som tjek (kendt opgave)
        ctx.first = false;
      }
      for (let k = 0; k < type.checks; k++) {
        answer(pickItem(k % 2 === 0 ? "strong" : "mc", day), day, (hour += 0.1), "check", ctx);
        ctx.first = false;
        checks++;
      }
    }
    r = foldMastery(input(atts, { exposures: [{ at: at(0, 0), source: "app" }] }), params, at(day, 5));
    track.states.push(r.state);
    if (r.state === "mestret" && !track.ever) {
      track.ever = true;
      track.firstSession = s + 1;
      track.checksToMastery = checks;
      if (type.id === "H08_langsom_stabil" && type.p({ s, kind: "strong" }) < 0.7) track.earlyMastery = true;
    }
    if (track.ever && r.state === "genopfrisk") track.genopfriskAfter = true;
    if (type.absence && day >= type.absence[0] && day < type.absence[1] && track.ever && r.state !== "mestret") track.leftDuringAbsence = true;
  });
  // Fravær: vurder også midt i fraværet (ingen nye svar).
  if (type.absence && track.ever) {
    const mid = foldMastery(input(atts.filter((x) => Date.parse(x.answered_at) <= Date.parse(at(type.absence[0], 0))), { exposures: [{ at: at(0, 0), source: "app" }] }), params, at(Math.floor((type.absence[0] + type.absence[1]) / 2), 0));
    if (track.states[3] === "mestret" && mid.state !== "mestret") track.leftDuringAbsence = true;
  }
  return { ...track, end: r };
}

function runSet(types, base) {
  const out = {};
  for (const t of types) {
    out[t.id] = {};
    for (const [cname, params] of Object.entries(CONFIGS)) {
      const runs = Array.from({ length: N }, (_, i) => simulate(t, params, base + 1000 * t.no + i));
      const ever = runs.filter((x) => x.ever);
      const med = (xs) => (xs.length ? [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)] : null);
      out[t.id][cname] = {
        nogensinde_mestret: ever.length / N,
        mestret_ved_horisont: runs.filter((x) => x.end.state === "mestret").length / N,
        høj_ved_horisont: runs.filter((x) => x.end.state === "mestret" && x.end.confidence === "høj").length / N,
        median_sessioner_til_mestret: med(ever.map((x) => x.firstSession)),
        median_tjek_til_mestret: med(ever.map((x) => x.checksToMastery)),
        genopfrisk_efter_mestring: ever.length ? ever.filter((x) => x.genopfriskAfter).length / ever.length : null,
        forlod_mestret_under_fravær: runs.filter((x) => x.leftDuringAbsence).length / N,
        mestret_for_tidligt: runs.filter((x) => x.earlyMastery).length / N,
      };
    }
  }
  return out;
}

const fmt = (x) => (x === null ? "  –  " : typeof x === "number" && x <= 1 && !Number.isInteger(x) ? `${(x * 100).toFixed(1)}%`.padStart(6) : String(x).padStart(6));
function print(title, res) {
  console.log(`\n=== ${title} (${N} elever pr. celle) ===`);
  console.log("type".padEnd(32) + Object.keys(CONFIGS).map((c) => c.padStart(22)).join(""));
  for (const [t, row] of Object.entries(res)) {
    const line = (k) => Object.values(row).map((v) => fmt(v[k]).padStart(22)).join("");
    console.log(`${t.padEnd(32)}${line("nogensinde_mestret")}   nogensinde mestret`);
    console.log(`${"".padEnd(32)}${line("median_sessioner_til_mestret")}   median sessioner`);
    console.log(`${"".padEnd(32)}${line("høj_ved_horisont")}   høj ved horisont`);
    console.log(`${"".padEnd(32)}${line("genopfrisk_efter_mestring")}   genopfrisk efter mestring`);
  }
}

const result = { genereret: "lokal kørsel", elever: N, konfigurationer: Object.fromEntries(Object.entries(CONFIGS).map(([k, v]) => [k, v.version])) };
if (which !== "holdout") print("UDVIKLINGSSCENARIER", (result.udvikling = runSet(DEVELOPMENT, 0)));
if (which !== "udvikling") {
  result.holdout = runSet(HOLDOUT, 5_000_000);
  print("HOLDOUT-SCENARIER", result.holdout);
  const crit = JSON.parse(readFileSync(join(here, "holdout-kriterier.json"), "utf8")).kriterier;
  const key = { "andel nogensinde mestret": "nogensinde_mestret", "andel mestret ved horisont": "mestret_ved_horisont", "andel, der forlader mestret under fraværet": "forlod_mestret_under_fravær", "andel mestret, før sand sandsynlighed >= 0.7": "mestret_for_tidligt", "andel med sikkerhed høj ved horisont": "høj_ved_horisont" };
  console.log("\n=== Forhåndsfastsatte holdout-kriterier ===");
  result.kriterier = [];
  for (const c of crit) {
    const [op, lim] = c.grænse.split(" ");
    const row = Object.entries(result.holdout[c.type]).map(([cn, v]) => {
      const x = v[key[c.mål]];
      const ok = op === "<=" ? x <= Number(lim) : op === ">=" ? x >= Number(lim) : x === Number(lim);
      return `${cn}:${ok ? "OPFYLDT" : "IKKE"}(${fmt(x).trim()})`;
    });
    result.kriterier.push({ ...c, resultat: row });
    console.log(`${c.type.padEnd(30)} ${c.mål} ${c.grænse}\n    ${row.join("  ")}`);
  }
}
writeFileSync(join(here, `sim-resultat-${which}.json`), JSON.stringify(result, null, 1));
void PILOT;
