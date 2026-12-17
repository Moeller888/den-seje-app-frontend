// Skrivebeskyttet integritetskontrol af et checkpoint fra eval-runner.mjs (FASE 0.6, DEL 9.2 i færdiggørelsesordren).
//   node tools/mastery-fold/checkpoint-kontrol.mjs <fil.checkpoint.jsonl> [--plan NAVN] [--n 600] [--batch 100]
// Exitkode 0 = gyldigt, 1 = ugyldigt (fejlene udskrives), 2 = forkert brug.
//
// Hvorfor et separat værktøj: eval-runner.mjs indgår med sin egen SHA-256 i planens hash og i fastlåsningen af
// ny_evaluering_06. En ændring af runneren ville gøre de påbegyndte checkpoints og låsen ugyldige. Kontrollen køres
// derfor FØR hver genoptagelse, og runneren er uændret. Runnerens egne kontroller (planens hash, dobbelte batches)
// gælder stadig; dette værktøj tilføjer det, runneren ikke afviser:
// - beskadigede linjer midt i filen (kun en afbrudt SIDSTE linje uden linjeskift accepteres og rapporteres),
// - manglende eller ikke-numeriske obligatoriske målefelter,
// - ugyldige batchnumre og forkert antal elever (n) pr. batch,
// - ukendte celler (elevtype, konfiguration, rute eller sæt, der ikke findes),
// - blandede planer eller filversioner (mere end én planHash).
import { readFileSync } from "node:fs";
import { SUM_KEYS } from "./sim-aggregat.mjs";
import { ALL_TYPES, ROUTERS } from "./sim-model.mjs";
import { POLICY_ROUTERS } from "./evidens-udvaelger.mjs";
import { CONFIGS } from "./configs-fase06.mjs";

const ARRAY_KEYS = { wrongShare: 2, inMasteryShare: 2, answersAtFirst: 3, evidenceAtFirst: 3 };
const num = (x) => typeof x === "number" && Number.isFinite(x);

/**
 * Kontrollerer checkpointets tekst. Ren funktion (ingen filadgang), så den kan testes direkte.
 * @returns {{ ok: boolean, fejl: string[], advarsler: string[], linjer: number, planHash: string|null }}
 */
export function kontrollér(tekst, { plan = null, N = 600, batch = 100 } = {}) {
  const fejl = [], advarsler = [];
  const linjer = tekst.split("\n");
  const sidsteAfbrudt = !tekst.endsWith("\n") && tekst.length > 0;
  const hashes = new Set(), set = new Set();
  let gyldige = 0;
  linjer.forEach((linje, idx) => {
    if (!linje.trim()) return;
    const nr = idx + 1, sidste = idx === linjer.length - 1;
    let o;
    try { o = JSON.parse(linje); } catch {
      if (sidste && sidsteAfbrudt) advarsler.push(`linje ${nr}: afbrudt sidste linje (ufuldstændig skrivning); runneren kører den batch igen`);
      else fejl.push(`linje ${nr}: beskadiget post (ikke gyldig JSON) midt i checkpointet`);
      return;
    }
    if (typeof o !== "object" || o === null) { fejl.push(`linje ${nr}: posten er ikke et objekt`); return; }
    if (typeof o.planHash !== "string" || !/^[0-9a-f]{16}$/.test(o.planHash)) fejl.push(`linje ${nr}: planHash mangler eller er ugyldig`);
    else hashes.add(o.planHash);
    // Celle: sæt|type|konfiguration|rute|S<n>[|bank<n>]
    const dele = typeof o.cell === "string" ? o.cell.split("|") : [];
    if (dele.length < 5 || dele.length > 6) { fejl.push(`linje ${nr}: ukendt celleformat: ${o.cell}`); return; }
    const [sæt, type, konfig, rute, s, bank] = dele;
    if (plan && sæt !== plan && !sæt.startsWith(`${plan}-`)) fejl.push(`linje ${nr}: cellen tilhører sættet ${sæt}, ikke planen ${plan}`);
    if (!ALL_TYPES[type]) fejl.push(`linje ${nr}: ukendt elevtype ${type}`);
    if (!CONFIGS[konfig]) fejl.push(`linje ${nr}: ukendt konfiguration ${konfig}`);
    if (!ROUTERS[rute] && !POLICY_ROUTERS[rute]) fejl.push(`linje ${nr}: ukendt rute ${rute}`);
    if (!/^S[1-9]\d*$/.test(s)) fejl.push(`linje ${nr}: ugyldigt sessionsantal ${s}`);
    if (bank !== undefined && !/^bank\d+$/.test(bank)) fejl.push(`linje ${nr}: ugyldig bankangivelse ${bank}`);
    // Batch
    const antalBatches = Math.ceil(N / batch);
    if (!Number.isInteger(o.batch) || o.batch < 0 || o.batch >= antalBatches) { fejl.push(`linje ${nr}: ugyldigt batchnummer ${o.batch} (gyldigt 0-${antalBatches - 1})`); return; }
    const nøgle = `${o.cell}#${o.batch}`;
    if (set.has(nøgle)) fejl.push(`linje ${nr}: dobbelt batch ${nøgle}`);
    set.add(nøgle);
    // Målefelter
    const a = o.agg;
    if (typeof a !== "object" || a === null) { fejl.push(`linje ${nr}: agg mangler`); return; }
    const mangler = SUM_KEYS.filter((k) => !num(a[k]));
    if (mangler.length) fejl.push(`linje ${nr}: obligatoriske målefelter mangler eller er ikke tal: ${mangler.join(", ")}`);
    for (const [k, len] of Object.entries(ARRAY_KEYS)) if (!Array.isArray(a[k]) || a[k].length !== len || !a[k].every(num)) fejl.push(`linje ${nr}: feltet ${k} er beskadiget`);
    if (typeof a.firstHist !== "object" || a.firstHist === null || !Object.values(a.firstHist).every((v) => Number.isInteger(v) && v >= 0)) fejl.push(`linje ${nr}: feltet firstHist er beskadiget`);
    const forventetN = Math.min(N, (o.batch + 1) * batch) - o.batch * batch;
    if (num(a.n) && a.n !== forventetN) fejl.push(`linje ${nr}: forkert antal observationer n=${a.n} (forventet ${forventetN})`);
    if (num(a.n) && num(a.ever) && (a.ever < 0 || a.ever > a.n)) fejl.push(`linje ${nr}: ever=${a.ever} ligger uden for 0-${a.n}`);
    gyldige++;
  });
  if (hashes.size > 1) fejl.push(`checkpointet blander ${hashes.size} planer eller filversioner: ${[...hashes].join(", ")}`);
  return { ok: fejl.length === 0, fejl, advarsler, linjer: gyldige, planHash: hashes.size === 1 ? [...hashes][0] : null };
}

if (process.argv[1]?.endsWith("checkpoint-kontrol.mjs")) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  if (!args[0] || args[0].startsWith("--")) { console.error("brug: checkpoint-kontrol.mjs <fil.checkpoint.jsonl> [--plan NAVN] [--n 600] [--batch 100]"); process.exit(2); }
  const r = kontrollér(readFileSync(args[0], "utf8"), { plan: opt("--plan", null), N: Number(opt("--n", 600)), batch: Number(opt("--batch", 100)) });
  for (const a of r.advarsler) console.log(`advarsel: ${a}`);
  for (const f of r.fejl.slice(0, 50)) console.log(`FEJL: ${f}`);
  console.log(`${r.ok ? "GYLDIGT" : "UGYLDIGT"} · ${r.linjer} gyldige poster · planHash ${r.planHash ?? "–"} · ${r.fejl.length} fejl · ${r.advarsler.length} advarsler`);
  process.exit(r.ok ? 0 : 1);
}
