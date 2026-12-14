// Hukommelsesbegrænset, genoptagelig simulationskørsel (FASE 0.5, DEL 4). KUN SYNTETISK.
//
//   node tools/mastery-fold/eval-runner.mjs <plan> [--out DIR] [--batch 100] [--max-rss-mb 500] [--min-free-mb 700]
//                                                   [--stop-after N]   (kun til test af genoptagelse)
//
// - Sekventiel: én celle og én batch ad gangen, ingen parallelle processer.
// - Løbende aggregering: pr. elev gemmes kun summerbare tal; historikken kasseres straks.
// - Checkpoint: hver færdig batch tilføjes som én linje i <plan>.checkpoint.jsonl. Ved genstart springes færdige batches
//   over. Nøglen (celle, batch) og planens hash forhindrer dobbeltregistrering og blanding af planer.
// - Ressourcegrænse: før hver batch kontrolleres processens RSS og maskinens frie hukommelse. Nås grænsen, stopper
//   kørslen med kode 3, og alle afsluttede batches er bevaret.
// - Resultatet afhænger ikke af batchstørrelse eller afbrydelser: seeds er pr. elev, og summer af heltal er eksakte.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { simulateLearner, TYPES, ROUTERS, SET_TYPES, typeNo } from "./sim-model.mjs";
import { CONFIGS } from "./configs-fase05.mjs";
import { ENGINE_VERSION } from "./fold.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const planName = args[0];
const OUT = opt("--out", join(here, ".sim-out"));
const BATCH = Number(opt("--batch", 100));
const MAX_RSS = Number(opt("--max-rss-mb", 500)) * 2 ** 20;
const MIN_FREE = Number(opt("--min-free-mb", 700)) * 2 ** 20;
const STOP_AFTER = Number(opt("--stop-after", Infinity));

// ----------------------------------------------------------------------------------------------- Planer
const ALL = Object.keys(CONFIGS);
const cells = (set, types, configs, routers, N, S, seedBase) =>
  types.flatMap((t) => configs.flatMap((c) => routers.map((r) => ({ set, type: t, config: c, router: r, N, S, seedBase }))));
const PLANS = {
  // Udvikling: alle konfigurationer, rute R2 (tjek først).
  udvikling: () => cells("udvikling", SET_TYPES.udvikling, ALL, ["R2_tjek_først"], 600, 10, 0),
  // Rækkefølge (DEL 5): glemsomme og kompetente typer under alle ruter.
  rækkefølge: () => cells("rækkefølge", ["D4_korttidshukommelse", "D11_hurtig_glemsel", "D6_kompetent_slip"], ["A_pilot", "C_to_forsinkede", "E_to_stærke_forsinkede", "F_tjek_før_genopfrisk"], Object.keys(ROUTERS), 600, 10, 0),
  // Horisont (DEL 7): vokser fejlagtig mestring med antallet af muligheder?
  horisont: () => [10, 20, 40].flatMap((S) => cells(`horisont-${S}`, ["D1_gætter", "D2_delvis_viden", "D3_genkender", "D5_halvt_lært"], ["A_pilot", "C_to_forsinkede", "E_to_stærke_forsinkede", "F_tjek_før_genopfrisk"], ["R2_tjek_først"], 600, S, 0)),
  // Ny syntetisk evaluering: nye typer og nye seeds. Kriterierne er fastlåst i ny-evaluering-kriterier.json.
  ny_evaluering: () => cells("ny_evaluering", SET_TYPES.ny_evaluering, ALL, ["R2_tjek_først"], 600, 10, 9_000_000),
  // Kun til test af genoptagelse og determinisme.
  selvtest: () => cells("selvtest", ["D4_korttidshukommelse", "D7_kompetent"], ["A_pilot", "F_tjek_før_genopfrisk"], ["R2_tjek_først", "R1_øvelse_først"], 60, 8, 0),
};
if (!PLANS[planName]) { console.error(`ukendt plan: ${planName}. Kendte: ${Object.keys(PLANS).join(", ")}`); process.exit(2); }
const plan = PLANS[planName]();
const planHash = createHash("sha256").update(JSON.stringify({ plan, batch: BATCH, engine: ENGINE_VERSION, configs: plan.map((c) => CONFIGS[c.config]) })).digest("hex").slice(0, 16);
const cellKey = (c) => `${c.set}|${c.type}|${c.config}|${c.router}|S${c.S}`;

// --------------------------------------------------------------------------------------- Checkpoint
mkdirSync(OUT, { recursive: true });
const CP = join(OUT, `${planName}.checkpoint.jsonl`);
const done = new Map(); // `${cell}#${batch}` -> agg
if (existsSync(CP)) {
  for (const line of readFileSync(CP, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; } // en afbrudt sidste linje ignoreres
    if (o.planHash !== planHash) { console.error(`checkpoint tilhører en anden plan (${o.planHash} ≠ ${planHash}). Slet eller flyt ${CP}.`); process.exit(2); }
    done.set(`${o.cell}#${o.batch}`, o.agg);
  }
}

// --------------------------------------------------------------------------------------- Aggregering
const SUM_KEYS = ["n", "ever", "end", "endHøj", "answers", "reviews", "unjustEntries", "correctionLag", "corrected", "uncorrected", "premature", "sessions"];
const emptyAgg = () => ({ ...Object.fromEntries(SUM_KEYS.map((k) => [k, 0])), wrongShare: [0, 0], inMasteryShare: [0, 0], firstHist: {}, answersAtFirst: [0, 0, 0], evidenceAtFirst: [0, 0, 0] });
const addTo = (agg, x) => {
  for (const k of SUM_KEYS) agg[k] += x[k];
  for (const k of ["wrongShare", "inMasteryShare"]) { agg[k][0] += x[k]; agg[k][1] += x[k] * x[k]; }
  if (x.firstSession !== null) {
    agg.firstHist[x.firstSession] = (agg.firstHist[x.firstSession] ?? 0) + 1;
    for (const k of ["answersAtFirst", "evidenceAtFirst"]) { agg[k][0] += 1; agg[k][1] += x[k]; agg[k][2] += x[k] * x[k]; }
  }
};
const merge = (a, b) => {
  for (const k of SUM_KEYS) a[k] += b[k];
  for (const k of ["wrongShare", "inMasteryShare"]) { a[k][0] += b[k][0]; a[k][1] += b[k][1]; }
  for (const [s, v] of Object.entries(b.firstHist)) a.firstHist[s] = (a.firstHist[s] ?? 0) + v;
  for (const k of ["answersAtFirst", "evidenceAtFirst"]) for (let i = 0; i < 3; i++) a[k][i] += b[k][i];
  return a;
};

// --------------------------------------------------------------------------------------------- Kørsel
let batchesRun = 0;
const t0 = Date.now();
for (const c of plan) {
  const key = cellKey(c);
  for (let b = 0; b * BATCH < c.N; b++) {
    if (done.has(`${key}#${b}`)) continue;
    if (batchesRun >= STOP_AFTER) { console.error(`stoppet efter ${batchesRun} batches (--stop-after). Afsluttede batches er bevaret.`); process.exit(3); }
    const rss = process.memoryUsage().rss, free = freemem();
    if (rss > MAX_RSS || free < MIN_FREE) {
      console.error(`RESSOURCEGRÆNSE: rss ${(rss / 2 ** 20) | 0} MB (grænse ${(MAX_RSS / 2 ** 20) | 0}), fri ${(free / 2 ** 20) | 0} MB (grænse ${(MIN_FREE / 2 ** 20) | 0}). Kørslen stoppes; ${done.size} batches er bevaret i ${CP}.`);
      process.exit(3);
    }
    const agg = emptyAgg();
    const hi = Math.min(c.N, (b + 1) * BATCH);
    for (let i = b * BATCH; i < hi; i++) addTo(agg, simulateLearner(TYPES[c.type], CONFIGS[c.config], ROUTERS[c.router], c.seedBase + 100_000 * typeNo(c.type) + i, c.S));
    appendFileSync(CP, JSON.stringify({ planHash, cell: key, batch: b, agg }) + "\n");
    done.set(`${key}#${b}`, agg);
    batchesRun++;
  }
}

// ------------------------------------------------------------------------------------------- Resultat
const wilson = (k, n) => {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, ctr = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { p, lo: Math.max(0, ctr - h), hi: Math.min(1, ctr + h) };
};
const median = (hist) => {
  const tot = Object.values(hist).reduce((s, v) => s + v, 0);
  if (!tot) return null;
  let acc = 0;
  for (const s of Object.keys(hist).map(Number).sort((x, y) => x - y)) { acc += hist[s]; if (acc >= tot / 2) return s; }
  return null;
};
const results = {};
for (const c of plan) {
  const key = cellKey(c);
  const agg = emptyAgg();
  for (let b = 0; b * BATCH < c.N; b++) merge(agg, done.get(`${key}#${b}`));
  const n = agg.n;
  results[key] = {
    ...c,
    nogensinde_mestret: wilson(agg.ever, n),
    mestret_ved_slut: wilson(agg.end, n),
    høj_ved_slut: wilson(agg.endHøj, n),
    for_tidlig_mestring: wilson(agg.premature, n),
    median_session_første_mestring: median(agg.firstHist),
    gns_svar_til_første_mestring: agg.answersAtFirst[0] ? agg.answersAtFirst[1] / agg.answersAtFirst[0] : null,
    gns_talt_evidens_ved_første: agg.evidenceAtFirst[0] ? agg.evidenceAtFirst[1] / agg.evidenceAtFirst[0] : null,
    gns_svar_i_alt: agg.answers / n,
    gns_repetitioner: agg.reviews / n,
    uberettigede_overgange_pr_elev: agg.unjustEntries / n,
    gns_sessioner_til_korrektion: agg.corrected ? agg.correctionLag / agg.corrected : null,
    andel_ukorrigerede_ved_slut: wilson(agg.uncorrected, n),
    andel_tid_forkert_vurdering: agg.wrongShare[0] / n,
    andel_tid_mestret: agg.inMasteryShare[0] / n,
  };
}
const out = { plan: planName, planHash, engine: ENGINE_VERSION, batch: BATCH, sekunder: Math.round((Date.now() - t0) / 1000), maxRSS_MB: Math.round(process.resourceUsage().maxRSS / 1024), resultater: results };
writeFileSync(join(OUT, `${planName}.resultat.json`), JSON.stringify(out, null, 1));
const pct = (w) => (w ? `${(100 * w.p).toFixed(1)} [${(100 * w.lo).toFixed(1)}–${(100 * w.hi).toFixed(1)}]` : "–");
console.log(`plan ${planName} · hash ${planHash} · motor ${ENGINE_VERSION} · ${out.sekunder} s · maxRSS ${out.maxRSS_MB} MB`);
console.log("celle | nogensinde mestret % [95 % MC-interval] | ved slut | høj ved slut | median session | svar til første | tid forkert");
for (const [k, v] of Object.entries(results)) {
  console.log(`${k} | ${pct(v.nogensinde_mestret)} | ${pct(v.mestret_ved_slut)} | ${pct(v.høj_ved_slut)} | ${v.median_session_første_mestring ?? "–"} | ${v.gns_svar_til_første_mestring?.toFixed(1) ?? "–"} | ${(100 * v.andel_tid_forkert_vurdering).toFixed(1)} %`);
}
