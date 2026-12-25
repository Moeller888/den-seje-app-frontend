// Hukommelsesbegrænset, genoptagelig simulationskørsel (FASE 0.5, DEL 4; udvidet i FASE 0.6). KUN SYNTETISK.
//
//   node tools/mastery-fold/eval-runner.mjs <plan> [--out DIR] [--batch 100] [--max-rss-mb 500] [--min-free-mb 700]
//                                                   [--stop-after N]   (kun til test af genoptagelse)
//
// - Sekventiel: én celle og én batch ad gangen, ingen parallelle processer.
// - Løbende aggregering: pr. elev gemmes kun summerbare tal; historikken kasseres straks.
// - Checkpoint: hver færdig batch tilføjes som én linje i <plan>.checkpoint.jsonl. Ved genstart springes færdige batches
//   over. Nøglen (celle, batch) og planens hash forhindrer dobbeltregistrering og blanding af planer.
// - FASE 0.6: planens hash omfatter også SHA-256 af alle filer, der kan ændre et resultat (motor, simulationsmodel,
//   udvælger, konfigurationer, aggregering, kontrakt). 0.5-runneren tog kun motorversionen med, så et checkpoint kunne
//   i princippet genoptages med en ændret simulationsmodel. Standardmappen er nu .sim-out-06, så 0.5-filerne aldrig
//   blandes med nye.
// - Ressourcegrænse: før hver batch kontrolleres processens RSS og maskinens frie hukommelse. Nås grænsen, stopper
//   kørslen med kode 3, og alle afsluttede batches er bevaret.
// - Resultatet afhænger ikke af batchstørrelse eller afbrydelser: seeds er pr. elev, og summer af heltal er eksakte.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { simulateLearner, ALL_TYPES, ROUTERS, SET_TYPES, typeNo, SIM_MODEL_VERSION } from "./sim-model.mjs";
import { POLICY_ROUTERS } from "./evidens-udvaelger.mjs";
import { CONFIGS } from "./configs-fase06.mjs";
import { CONFIGS as C05 } from "./configs-fase05.mjs";
import { ENGINE_VERSION } from "./fold.mjs";
import { emptyAgg, addTo, merge, summarize } from "./sim-aggregat.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const planName = args[0];
const OUT = opt("--out", join(here, ".sim-out-06"));
const BATCH = Number(opt("--batch", 100));
const MAX_RSS = Number(opt("--max-rss-mb", 500)) * 2 ** 20;
const MIN_FREE = Number(opt("--min-free-mb", 700)) * 2 ** 20;
const STOP_AFTER = Number(opt("--stop-after", Infinity));

// ----------------------------------------------------------------------------------------------- Planer
const F05 = Object.keys(C05); // A-H fra FASE 0.5, i samme rækkefølge som dengang
const KAND = ["E_to_stærke_forsinkede", "F_tjek_før_genopfrisk", "G_differentieret_kvalitet", "GS_kvalitet_streng_vindue"];
const cells = (set, types, configs, routers, N, S, seedBase, o = null) =>
  types.flatMap((t) => configs.flatMap((c) => routers.map((r) => ({ set, type: t, config: c, router: r, N, S, seedBase, ...(o ? { opts: o } : {}) }))));
const PLANS = {
  // Korrigeret reproduktion af FASE 0.5 (samme celler og seeds; rettet glemselsmodel).
  udvikling_r: () => cells("udvikling_r", SET_TYPES.udvikling, F05, ["R2_tjek_først"], 600, 10, 0),
  ny_evaluering_r: () => cells("ny_evaluering_r", SET_TYPES.ny_evaluering, F05, ["R2_tjek_først"], 600, 10, 9_000_000),
  // DEL 5-7: eksisterende rute (R2), R2 med stærk opgave først efter pausen (R2s) og evidensruten (P1).
  rute: () => cells("rute", ["D1_gætter", "D3_genkender", "D4_korttidshukommelse", "D5_halvt_lært", "D6_kompetent_slip", "D7_kompetent", "D8_langsom_fremgang", "D11_hurtig_glemsel", "N2_middel_glemsel", "N4_nervøs_start", "N6_genlært_via_beslægtet_mål", "Q1_giver_op_efter_fejl"], KAND, ["R2_tjek_først", "R2s_stærk_først", "P1_evidensrute"], 600, 14, 0),
  // DEL 10: sikkerhed v1 mod v2 over 30 sessioner.
  sikkerhed: () => cells("sikkerhed", ["D3_genkender", "D5_halvt_lært", "D6_kompetent_slip", "D7_kompetent", "D8_langsom_fremgang", "D10_ustabil", "D11_hurtig_glemsel", "N5_sjældne_sessioner"], ["E_v1_sikkerhed", "E_to_stærke_forsinkede"], ["P1_evidensrute"], 600, 30, 0),
  // DEL 9: gentagne muligheder over 10, 20 og 40 sessioner.
  muligheder: () => [10, 20, 40].flatMap((S) => cells(`muligheder-${S}`, ["D3_genkender", "D5_halvt_lært", "D10_ustabil", "D6_kompetent_slip", "D8_langsom_fremgang", "N7_plateau_så_fremgang"], ["E_to_stærke_forsinkede", "EW_vindue", "GS_kvalitet_streng_vindue"], ["P1_evidensrute"], 600, S, 0)),
  // DEL 8: lille opgavebank (12 pr. type) med genbrug, så forkerte svar på genbrugte opgaver forekommer.
  genbrug: () => cells("genbrug", ["D3_genkender", "D5_halvt_lært", "D6_kompetent_slip", "D7_kompetent", "D10_ustabil"], ["E_A_fejl_udelukkes", "E_to_stærke_forsinkede", "E_D_samme_fejl_én_gang"], ["R2_tjek_først"], 600, 20, 0, { bankSize: 12, reuse: true }),
  // DEL 11: ny fastlåst evaluering. Typer, seeds og kriterier er fastlagt før kørslen (ny-evaluering-06-kriterier.json).
  ny_evaluering_06: () => cells("ny_evaluering_06", SET_TYPES.ny_evaluering_06, KAND, ["R2_tjek_først", "P1_evidensrute"], 600, 14, 20_000_000),
  // Kun til test af genoptagelse og determinisme.
  selvtest: () => cells("selvtest", ["D4_korttidshukommelse", "D7_kompetent"], ["A_pilot", "F_tjek_før_genopfrisk"], ["R2_tjek_først", "P1_evidensrute"], 60, 8, 0),
};
if (!PLANS[planName]) { console.error(`ukendt plan: ${planName}. Kendte: ${Object.keys(PLANS).join(", ")}`); process.exit(2); }
const plan = PLANS[planName]();
const routerOf = (name) => ROUTERS[name] ?? POLICY_ROUTERS[name] ?? (() => { throw new Error(`ukendt rute: ${name}`); })();
const FILES = ["fold.mjs", "sim-model.mjs", "evidens-udvaelger.mjs", "configs-fase05.mjs", "configs-fase06.mjs", "sim-aggregat.mjs", "eval-runner.mjs", "../../tests/mastery/support/contract.mjs", "../../tests/mastery/support/cases-fase04.mjs"];
const fileHashes = Object.fromEntries(FILES.map((f) => [f, createHash("sha256").update(readFileSync(join(here, f))).digest("hex")]));
const planHash = createHash("sha256").update(JSON.stringify({ plan, batch: BATCH, engine: ENGINE_VERSION, sim: SIM_MODEL_VERSION, files: fileHashes, configs: plan.map((c) => CONFIGS[c.config]) })).digest("hex").slice(0, 16);
const cellKey = (c) => `${c.set}|${c.type}|${c.config}|${c.router}|S${c.S}${c.opts ? `|bank${c.opts.bankSize}` : ""}`;

// --------------------------------------------------------------------------------------- Checkpoint
mkdirSync(OUT, { recursive: true });
const CP = join(OUT, `${planName}.checkpoint.jsonl`);
const done = new Map(); // `${cell}#${batch}` -> agg
if (existsSync(CP)) {
  for (const line of readFileSync(CP, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; } // en afbrudt sidste linje ignoreres
    if (o.planHash !== planHash) { console.error(`checkpoint tilhører en anden plan eller andre filversioner (${o.planHash} ≠ ${planHash}). Flyt ${CP}.`); process.exit(2); }
    if (done.has(`${o.cell}#${o.batch}`)) { console.error(`dobbelt batch i checkpoint: ${o.cell}#${o.batch}`); process.exit(2); }
    done.set(`${o.cell}#${o.batch}`, o.agg);
  }
}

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
    for (let i = b * BATCH; i < hi; i++) addTo(agg, simulateLearner(ALL_TYPES[c.type], CONFIGS[c.config], routerOf(c.router), c.seedBase + 100_000 * typeNo(c.type) + i, c.S, c.opts ?? {}));
    appendFileSync(CP, JSON.stringify({ planHash, cell: key, batch: b, agg }) + "\n");
    done.set(`${key}#${b}`, agg);
    batchesRun++;
  }
}

// ------------------------------------------------------------------------------------------- Resultat
const results = {};
for (const c of plan) {
  const key = cellKey(c);
  const agg = emptyAgg();
  for (let b = 0; b * BATCH < c.N; b++) merge(agg, done.get(`${key}#${b}`));
  results[key] = { ...c, ...summarize(agg) };
}
const out = { plan: planName, planHash, engine: ENGINE_VERSION, sim: SIM_MODEL_VERSION, files: fileHashes, batch: BATCH, sekunder: Math.round((Date.now() - t0) / 1000), maxRSS_MB: Math.round(process.resourceUsage().maxRSS / 1024), resultater: results };
writeFileSync(join(OUT, `${planName}.resultat.json`), JSON.stringify(out, null, 1));
const pct = (w) => (w ? `${(100 * w.p).toFixed(1)} [${(100 * w.lo).toFixed(1)}–${(100 * w.hi).toFixed(1)}]` : "–");
console.log(`plan ${planName} · hash ${planHash} · motor ${ENGINE_VERSION} · ${SIM_MODEL_VERSION} · ${out.sekunder} s · maxRSS ${out.maxRSS_MB} MB`);
console.log("celle | nogensinde mestret % [95 % MC-interval] | ved slut | høj ved slut | median session | svar i alt | tjek | FP-sessioner | FN-sessioner");
const p1 = (v) => (v === null ? "–" : `${(100 * v).toFixed(1)} %`);
for (const [k, v] of Object.entries(results)) {
  console.log(`${k} | ${pct(v.nogensinde_mestret)} | ${pct(v.mestret_ved_slut)} | ${pct(v.høj_ved_slut)} | ${v.median_session_første_mestring ?? "–"} | ${v.gns_svar_i_alt.toFixed(1)} | ${v.gns_tjek.toFixed(1)} | ${p1(v.falsk_positiv_andel_af_ikke_sande_sessioner)} | ${p1(v.falsk_negativ_andel_af_sande_sessioner)}`);
}
