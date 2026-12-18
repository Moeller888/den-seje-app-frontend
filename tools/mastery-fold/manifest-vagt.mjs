#!/usr/bin/env node
// Manifestvagt for mestringssuiten (CI-leverancen, B10c og DEL 7). Sammenligner gates' manifester og testfiler med en
// betroet reference og gør enhver svækkelsesrisiko synlig. Læser kun (git show); skriver kun et reviewresumé, hvis
// GITHUB_STEP_SUMMARY er sat.
//
// Reference: normalt PR-basen (eller forrige commit på main). Findes et manifest ikke dér, bruges den betroede reference
// fra tests/mastery-ci/manifest-reference.json (skal være en forfader til HEAD), ellers skal manifestet være eksplicit
// markeret som første etablering. En manglende baseline behandles ALDRIG som et tomt, godkendt manifest.
//
// Udfald: BLOKERENDE (exit 1) ved fjernede testfiler eller testidentiteter (en omdøbning tæller som fjernelse plus
// tilføjelse), ændrede TODO-identiteter, ændret motorbinding, kodehash, forventningsbinding, gate eller tidsgrænser, et
// fjernet manifest eller en manglende baseline. KRÆVER REVIEW (exit 0, tydeligt markeret): første etablering, ændrede
// kontrolfiler (wrapper, vagt, workflow, CODEOWNERS, referencefil, forventningsmodul) og advarselssignaler fra testfilerne.
// Vagten kører fra den kode, den kontrollerer; en ændring af vagten selv kan derfor kun opdages, ikke forhindres. Den
// egentlige beskyttelse er en håndhævet Code Owner-review (se CODEOWNERS), som ikke er aktiveret i dag.
//
//   node tools/mastery-fold/manifest-vagt.mjs --reference <git-ref>
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, appendFileSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

export const VAGT_VERSION = "manifest-vagt-0.1.0";
export const KONFIG_STI = "tests/mastery-ci/manifest-reference.json";
const nøgle = (t) => `${t?.fil}\u0000${t?.navn}`;
const pæn = (t) => `${t?.fil}: ${t?.navn}`;

/** Forskellen mellem to manifester (reference → nu). Ren funktion. */
export function sammenlign(ref, nu) {
  const blok = [], info = [];
  const B = (kode, detalje) => blok.push({ kode, detalje }), I = (kode, detalje) => info.push({ kode, detalje });
  const rT = new Map((ref.tests ?? []).map((t) => [nøgle(t), t])), nT = new Map((nu.tests ?? []).map((t) => [nøgle(t), t]));
  const fjernet = [...rT.keys()].filter((k) => !nT.has(k)).map((k) => rT.get(k));
  const tilføjet = [...nT.keys()].filter((k) => !rT.has(k)).map((k) => nT.get(k));
  for (const f of (ref.filer ?? []).filter((x) => !(nu.filer ?? []).includes(x))) B("testfil_fjernet", f);
  for (const t of fjernet) B("test_fjernet", pæn(t));
  for (const t of fjernet) for (const u of tilføjet.filter((x) => x.fil === t.fil && x.navn.split(" ")[0] === t.navn.split(" ")[0]))
    B("mulig_omdøbning", `${pæn(t)}  →  ${u.navn} (behandles som fjernelse + tilføjelse, indtil sammenhængen er dokumenteret)`);
  for (const t of tilføjet) I("test_tilføjet", pæn(t));
  for (const f of (nu.filer ?? []).filter((x) => !(ref.filer ?? []).includes(x))) I("testfil_tilføjet", f);
  const rTodo = new Map((ref.todo ?? []).map((t) => [nøgle(t), t])), nTodo = new Map((nu.todo ?? []).map((t) => [nøgle(t), t]));
  for (const [k, t] of rTodo) if (!nTodo.has(k)) B("todo_fjernet", `${pæn(t)} (kræver henvisning til en ejerbeslutning)`);
  for (const [k, t] of nTodo) {
    if (!rTodo.has(k)) B("todo_tilføjet", `${pæn(t)} (kræver henvisning til en ejerbeslutning)`);
    else if (rTodo.get(k).grund !== t.grund) B("todo_grund_ændret", pæn(t));
  }
  if ((ref.testmappe ?? null) !== (nu.testmappe ?? null)) B("testmappe_ændret", `${ref.testmappe} → ${nu.testmappe}`);
  const rm = ref.motor ?? {}, nm = nu.motor ?? {};
  if (rm.modul !== nm.modul || rm.engine_version !== nm.engine_version) B("motorbinding_ændret", `${rm.modul} ${rm.engine_version} → ${nm.modul} ${nm.engine_version}`);
  if (rm.kode_sha256 !== nm.kode_sha256) {
    if (rm.kode_sha256 === undefined && typeof nm.kode_sha256 === "string") I("kodehash_tilføjet", `${nm.kode_sha256} (skærpelse: motoren bindes nu også til sin faktiske kode)`);
    else B("kodehash_ændret", `${rm.kode_sha256} → ${nm.kode_sha256}`);
  }
  const rf = JSON.stringify(ref.forventninger ?? null), nf = JSON.stringify(nu.forventninger ?? null);
  if (rf !== nf) B("forventningsbinding_ændret", `${rf} → ${nf}`);
  if (ref.gate !== nu.gate) {
    if (ref.gate === undefined) I("gate_tilføjet", nu.gate); else B("gate_ændret", `${ref.gate} → ${nu.gate}`);
  }
  if (JSON.stringify(ref.grænser ?? null) !== JSON.stringify(nu.grænser ?? null)) B("grænser_ændret", `${JSON.stringify(ref.grænser ?? null)} → ${JSON.stringify(nu.grænser ?? null)}`);
  return { blok, info };
}

const ASSERT = /\bassert\.[A-Za-z]+\(/g;
const ASSERT_LINJE = /\bassert\.[A-Za-z]+\(/;
const antal = (s, re) => (s.match(re) ?? []).length;
/** Advarselssignaler for én testfil (reference → nu). Antallet af assertions er kun et signal, ikke et bevis. */
export function testfilSignaler(sti, ref, nu) {
  const s = [];
  if (ref === null) return nu === null ? s : [{ kode: "testfil_ny", detalje: sti }];
  if (nu === null) return [{ kode: "testfil_slettet", detalje: sti }];
  if (ref === nu) return s;
  s.push({ kode: "testfil_ændret", detalje: sti });
  const a = antal(ref, ASSERT), b = antal(nu, ASSERT);
  if (b < a) s.push({ kode: "færre_assertions", detalje: `${sti}: ${a} → ${b}` });
  const rLin = new Set(ref.split("\n")), nLin = new Set(nu.split("\n"));
  const fjernedeAssert = [...rLin].filter((l) => !nLin.has(l) && ASSERT_LINJE.test(l)).length;
  if (fjernedeAssert) s.push({ kode: "assertionlinjer_ændret_eller_fjernet", detalje: `${sti}: ${fjernedeAssert} linjer (læs diffen: svagere påstand, udvidede udfald?)` });
  const nye = [...nLin].filter((l) => !rLin.has(l));
  if (nye.some((l) => /\bskip\s*:|\.skip\(|\btodo\s*:|\.todo\(/.test(l))) s.push({ kode: "skip_eller_todo_tilføjet", detalje: sti });
  if (nye.some((l) => /\bif\s*\(.*\)\s*(return|continue)\b/.test(l))) s.push({ kode: "ny_tidlig_udgang", detalje: `${sti} (kan springe assertions over)` });
  if (nye.some((l) => /catch\s*(\(|\{)/.test(l))) s.push({ kode: "ny_catch", detalje: `${sti} (kan skjule en assertion-fejl)` });
  const gold = (x) => [...x.matchAll(/const\s+GOLD[A-Z_]*\s*=\s*"([0-9a-f]{16,})"/g)].map((m) => m[1]).join(",");
  if (gold(ref) !== gold(nu)) s.push({ kode: "golden_hash_ændret", detalje: sti });
  if (/\/support\//.test(sti)) s.push({ kode: "fixture_eller_forventning_ændret", detalje: `${sti} (genskaber fixturet stadig den oprindelige fejl?)` });
  return s;
}

/**
 * Hele vurderingen. `læsRef(sti)` og `læsNu(sti)` returnerer filens tekst eller null; `læsBetroet(sti)` læser fra den
 * betroede reference (eller er null). Ren funktion af disse; CLI'en nedenfor leverer git og filsystem.
 */
export function vurdér({ konfig, læsRef, læsNu, læsBetroet = null, testfiler = [] }) {
  const blok = [], review = [], info = [], kilder = {};
  if (!konfig || typeof konfig.manifester !== "object") return { blok: [{ kode: "ugyldig_konfiguration", detalje: KONFIG_STI }], review, info, kilder };
  for (const [gate, m] of Object.entries(konfig.manifester)) {
    const nuTxt = læsNu(m.sti), refTxt = læsRef(m.sti);
    if (nuTxt === null) { blok.push({ kode: refTxt === null ? "manifest_mangler" : "manifest_fjernet", detalje: m.sti }); continue; }
    let nu;
    try { nu = JSON.parse(nuTxt); } catch { blok.push({ kode: "manifest_ugyldigt", detalje: m.sti }); continue; }
    let refManifest = null, kilde = null;
    if (refTxt !== null) { refManifest = refTxt; kilde = "reference (PR-base)"; }
    else if (m.betroet_reference && læsBetroet) {
      const b = læsBetroet(m.sti);
      if (b === null) { blok.push({ kode: "betroet_reference_mangler", detalje: `${m.sti} @ ${m.betroet_reference}` }); continue; }
      refManifest = b; kilde = `betroet reference ${m.betroet_reference} (referencen har ikke manifestet)`;
    } else if (m.første_etablering === true) {
      kilder[gate] = "første etablering";
      review.push({ kode: "første_etablering", detalje: `${m.sti}: ${(nu.tests?.length ?? 0) + (nu.todo?.length ?? 0)} forventede tests, motor ${nu.motor?.engine_version} (${nu.motor?.kode_sha256}); godkendes gennem review` });
      continue;
    } else { blok.push({ kode: "baseline_mangler", detalje: `${m.sti} findes ikke i referencen, og ingen betroet reference eller første etablering er angivet` }); continue; }
    kilder[gate] = kilde;
    let ref;
    try { ref = JSON.parse(refManifest); } catch { blok.push({ kode: "reference_ugyldig", detalje: m.sti }); continue; }
    const d = sammenlign(ref, nu);
    for (const x of d.blok) blok.push({ ...x, detalje: `[${gate}] ${x.detalje}` });
    for (const x of d.info) info.push({ ...x, detalje: `[${gate}] ${x.detalje}` });
  }
  for (const k of konfig.kontrolfiler ?? []) {
    const r = læsRef(k), n = læsNu(k);
    if (r === null && n !== null) review.push({ kode: "kontrolfil_ny", detalje: k });
    else if (r !== null && n === null) review.push({ kode: "kontrolfil_slettet", detalje: k });
    else if (r !== null && r !== n) review.push({ kode: "kontrolfil_ændret", detalje: k });
  }
  for (const t of testfiler) for (const x of testfilSignaler(t, læsRef(t), læsNu(t))) review.push(x);
  return { blok, review, info, kilder };
}

function gitShow(rod, ref, sti) {
  try { return execFileSync("git", ["show", `${ref}:${sti}`], { cwd: rod, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 2 ** 20 }); } catch { return null; }
}
function gitOk(rod, args) {
  try { execFileSync("git", args, { cwd: rod, stdio: "ignore" }); return true; } catch { return false; }
}
function testfilerI(rod, mapper) {
  const ud = [];
  const gå = (rel) => {
    const abs = join(rod, rel);
    if (!existsSync(abs)) return;
    for (const n of readdirSync(abs).sort()) {
      const r = `${rel}/${n}`;
      if (statSync(join(rod, r)).isDirectory()) { if (n !== "fixtures") gå(r); }
      else if (/\.(test\.)?mjs$/.test(n)) ud.push(r);
    }
  };
  for (const m of mapper) gå(m);
  return ud;
}

const erHoved = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (erHoved) {
  const rod = resolve(fileURLToPath(new URL("../..", import.meta.url)));
  const a = process.argv.slice(2);
  const ugyldig = (t) => { process.stdout.write(`${VAGT_VERSION}: UGYLDIG ANVENDELSE – ${t}\n`); process.exitCode = 2; };
  if (a.length !== 2 || a[0] !== "--reference" || !a[1] || a[1].startsWith("-")) ugyldig("brug: --reference <git-ref>");
  else if (!gitOk(rod, ["rev-parse", "--verify", "--quiet", `${a[1]}^{commit}`])) ugyldig(`referencen ${a[1]} findes ikke (hent hele historikken, fx fetch-depth: 0)`);
  else {
    const ref = a[1];
    const læsNu = (s) => { const p = join(rod, s); return existsSync(p) ? readFileSync(p, "utf8") : null; };
    const konfigTxt = læsNu(KONFIG_STI);
    let konfig = null;
    try { konfig = JSON.parse(konfigTxt); } catch { konfig = null; }
    const betroede = new Set(Object.values(konfig?.manifester ?? {}).map((m) => m.betroet_reference).filter(Boolean));
    const ugyldigeBetroede = [...betroede].filter((b) => !gitOk(rod, ["merge-base", "--is-ancestor", b, "HEAD"]));
    if (ugyldigeBetroede.length) ugyldig(`betroet reference er ikke en forfader til HEAD: ${ugyldigeBetroede.join(", ")}`);
    else {
      const læsBetroet = (s) => { const m = Object.values(konfig.manifester).find((x) => x.sti === s); return m?.betroet_reference ? gitShow(rod, m.betroet_reference, s) : null; };
      const testfiler = [...new Set([...testfilerI(rod, konfig?.testmapper ?? []), ...(konfig?.testmapper ?? []).flatMap((m) => {
        const ud = []; // filer, der kun findes i referencen (slettede)
        try { for (const l of execFileSync("git", ["ls-tree", "-r", "--name-only", ref, "--", m], { cwd: rod, encoding: "utf8" }).split("\n")) if (/\.(test\.)?mjs$/.test(l) && !l.includes("/fixtures/")) ud.push(l); } catch { /* referencen har ikke mappen */ }
        return ud;
      })])].sort();
      const v = vurdér({ konfig, læsRef: (s) => gitShow(rod, ref, s), læsNu, læsBetroet, testfiler });
      const linjer = [`${VAGT_VERSION}: ${v.blok.length ? "BLOKERENDE" : v.review.length ? "KRÆVER REVIEW" : "UÆNDRET"} (reference ${ref})`];
      for (const [g, k] of Object.entries(v.kilder)) linjer.push(`  kilde [${g}]: ${k}`);
      for (const [titel, liste] of [["BLOKERENDE", v.blok], ["KRÆVER REVIEW", v.review], ["Info", v.info]]) {
        if (!liste.length) continue;
        linjer.push(`${titel} (${liste.length}):`);
        for (const x of liste) linjer.push(`  ${x.kode}: ${x.detalje}`);
      }
      process.stdout.write(linjer.join("\n") + "\n");
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Manifestvagt\n\n```\n" + linjer.join("\n") + "\n```\n");
      process.exitCode = v.blok.length ? 1 : 0;
    }
  }
}
