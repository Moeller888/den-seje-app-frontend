#!/usr/bin/env node
// Manifestvagt for mestringssuiten (CI-leverancen B10c; reviewfund F-1, version 0.2.0).
//
// TILLIDSGRÆNSE. Reglerne, vagten kontrollerer efter, kommer fra en BETROET BASIS, aldrig fra den ændring, der
// kontrolleres:
//   * Vagten køres fra basisens egen kopi (`node <basis>/tools/mastery-fold/manifest-vagt.mjs --basis <basis> --pr <pr>`)
//     og nægter at køre, hvis den selv ligger et andet sted. En PR, der ændrer vagten, ændrer altså ikke den vagt, der
//     kontrollerer den; ændringen er blot en beskyttet ændring, som kræver ejergodkendelse.
//   * Konfigurationen (beskyttede stier, manifester, register) og godkendelsesregistret læses KUN fra basis. PR'en kan
//     hverken vælge reference, markere "første etablering" eller godkende sig selv: der findes ingen af delene i PR'en.
//   * Hele indholdet af de beskyttede stier (tests, cases, assertions, kontrakter, forventninger, fixtures, motorer,
//     wrapper, vagt, konfiguration, register og workflow) sammenlignes fil for fil (SHA-256 af bytes) med basis. Enhver
//     tilføjet, ændret eller slettet fil kræver ejergodkendelse, uanset hvor lille ændringen er.
//   * Har basis ingen gyldig vagtkonfiguration (første etablering), er udfaldet INGEN BETROET BASIS (exit 1). Første
//     etablering kan ikke selvgodkendes; den godkendes ved ejerens bevidste merge.
//
// Udfald og exitkoder:
//   UÆNDRET                  exit 0  ingen beskyttet fil afviger fra basis
//   GODKENDT                 exit 0  hver afvigelse er godkendt i basisens register med præcis den nye filhash
//   KRÆVER EJERGODKENDELSE   exit 1  mindst én afvigelse er ikke godkendt (vises aldrig som godkendt)
//   INGEN BETROET BASIS      exit 1  basis har ingen gyldig vagtkonfiguration (fx første etablering)
//   UGYLDIG ANVENDELSE       exit 2  forkerte argumenter, eller vagten kører ikke fra basis
//
// Godkendelsesproces for en legitim ændring (registret: tests/mastery-ci/godkendelser.json):
//   1. Ændrings-PR'en viser KRÆVER EJERGODKENDELSE og udskriver de nye filhashes som et godkendelsesforslag.
//   2. Ejeren beslutter. Godkendelsen er en tilføjelse til registret i en særskilt PR, der kun ændrer registret. Den er
//      selv en beskyttet ændring (rød) og bliver først gyldig, når ejeren merger den til basis (main).
//   3. Ændrings-PR'en køres igen og er GODKENDT, fordi basis nu indeholder godkendelsen af netop disse filhashes.
//
// Grænse: vagten er lokal teknisk beskyttelse. Under `pull_request` kører GitHub workflow-filen fra PR'ens
// merge-commit, så en PR kan ændre selve workflowet. Reel håndhævelse kræver betroet CI-konfiguration og GitHubs
// regelsæt (krævede check); det er ikke etableret.
//
// Strukturelle forskelle i manifesterne og advarselssignaler fra testfilerne udskrives som forklaring til ejerens
// review; de afgør ikke udfaldet (det gør indholdssammenligningen).
import { readFileSync, readdirSync, lstatSync, appendFileSync, existsSync } from "node:fs";
import { resolve, join, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export const VAGT_VERSION = "manifest-vagt-0.2.0";
export const KONFIG_STI = "tests/mastery-ci/manifest-vagt-konfig.json";
export const KONFIG_SKEMA = "manifest-vagt-konfig-2";
export const REGISTER_SKEMA = "godkendelser-1";
const HEX64 = /^[0-9a-f]{64}$/;
const DATO = /^\d{4}-\d{2}-\d{2}$/;
const nøgle = (t) => `${t?.fil}\u0000${t?.navn}`;
const pæn = (t) => `${t?.fil}: ${t?.navn}`;
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Forskellen mellem to manifester (basis → PR). Ren funktion; bruges som forklaring. */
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
/** Advarselssignaler for én testfil (basis → PR). Antallet af assertions er kun et signal, ikke et bevis. */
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

/** En relativ sti er gyldig, hvis den er normaliseret, bruger "/", ikke er absolut og ikke går op ad træet. */
export function gyldigRelativSti(p) {
  return typeof p === "string" && p.length > 0 && !p.startsWith("/") && !p.includes("\\") && !p.includes("\u0000") && !/^[A-Za-z]:/.test(p)
    && p.split("/").every((d) => d !== "" && d !== "." && d !== "..");
}
const iBeskyttet = (p, beskyttet) => beskyttet.some((b) => (b.endsWith("/") ? p.startsWith(b) : p === b));

/** Validerer basisens konfiguration. Returnerer { konfig } eller { fejl }. */
export function validérKonfig(k) {
  if (!k || typeof k !== "object" || k.skema !== KONFIG_SKEMA) return { fejl: `konfigurationen har ikke skema ${KONFIG_SKEMA}` };
  const b = k.beskyttet;
  if (!Array.isArray(b) || !b.length || !b.every((x) => typeof x === "string" && gyldigRelativSti(x.replace(/\/$/, "")))) return { fejl: "beskyttet skal være en ikke-tom liste af relative stier" };
  if (!iBeskyttet(KONFIG_STI, b)) return { fejl: `konfigurationen skal selv være beskyttet (${KONFIG_STI})` };
  if (!iBeskyttet("tools/mastery-fold/manifest-vagt.mjs", b)) return { fejl: "vagten skal selv være beskyttet" };
  if (!gyldigRelativSti(k.register) || !iBeskyttet(k.register, b)) return { fejl: "register skal være en beskyttet relativ sti" };
  const ign = k.ignorer ?? [];
  if (!Array.isArray(ign) || !ign.every((x) => typeof x === "string" && gyldigRelativSti(x) && !b.includes(x))) return { fejl: "ignorer skal være en liste af stipræfikser" };
  const man = k.manifester ?? {};
  if (typeof man !== "object" || Array.isArray(man) || !Object.values(man).every((s) => gyldigRelativSti(s) && iBeskyttet(s, b))) return { fejl: "manifester skal være gate → beskyttet relativ sti" };
  return { konfig: { beskyttet: [...b], register: k.register, ignorer: [...ign], manifester: { ...man } } };
}

/** Validerer godkendelsesregistret (fra basis). Ugyldige poster tæller ikke som godkendelser og rapporteres. */
export function læsRegister(tekst, beskyttet) {
  const poster = [], fejl = [];
  if (tekst === null || tekst === undefined) return { poster, fejl: ["registret findes ikke i basis"] };
  let r;
  try { r = JSON.parse(tekst); } catch { return { poster, fejl: ["registret er ikke gyldig JSON"] }; }
  if (!r || r.skema !== REGISTER_SKEMA || !Array.isArray(r.godkendelser)) return { poster, fejl: [`registret har ikke skema ${REGISTER_SKEMA}`] };
  const ider = new Set();
  for (const [i, g] of r.godkendelser.entries()) {
    const navn = typeof g?.id === "string" ? g.id : `#${i}`;
    const filer = g?.filer;
    const ok = typeof g?.id === "string" && g.id.length > 0 && !ider.has(g.id) && typeof g?.dato === "string" && DATO.test(g.dato)
      && typeof g?.ejerbeslutning === "string" && g.ejerbeslutning.trim().length >= 10
      && filer && typeof filer === "object" && !Array.isArray(filer) && Object.keys(filer).length > 0
      && Object.entries(filer).every(([p, h]) => gyldigRelativSti(p) && iBeskyttet(p, beskyttet) && (h === null || (typeof h === "string" && HEX64.test(h))));
    if (!ok) { fejl.push(`godkendelse ${navn} er ugyldig og tæller ikke`); continue; }
    ider.add(g.id);
    poster.push({ id: g.id, filer: { ...filer } });
  }
  return { poster, fejl };
}

/**
 * Øjebliksbillede af de beskyttede stier: relativ sti → SHA-256 (eller "symbolsk_link"). Læser kun. `ignorer` er
 * stipræfikser fra basisens konfiguration (lokale, uversionerede simulationsfiler).
 */
export function øjebliksbillede(rod, beskyttet, ignorer = []) {
  const ud = new Map();
  const ignoreret = (rel) => ignorer.some((p) => rel.startsWith(p));
  const tilføj = (rel) => {
    if (ignoreret(rel)) return;
    let st;
    try { st = lstatSync(join(rod, ...rel.split("/"))); } catch { return; }
    if (st.isSymbolicLink()) { ud.set(rel, "symbolsk_link"); return; }
    if (st.isDirectory()) { for (const n of readdirSync(join(rod, ...rel.split("/"))).sort()) tilføj(`${rel}/${n}`); return; }
    if (st.isFile()) ud.set(rel, sha256(readFileSync(join(rod, ...rel.split("/")))));
  };
  for (const b of beskyttet) tilføj(b.replace(/\/$/, ""));
  return ud;
}

/**
 * Hele vurderingen. Ren funktion af basisens konfiguration og register samt de to øjebliksbilleder; `læsBasis` og
 * `læsPr` (sti → tekst eller null) bruges kun til forklaringen (manifester og testfilsignaler).
 */
export function vurdér({ konfigTekst, registerTekst, basis, pr, læsBasis = () => null, læsPr = () => null }) {
  const res = { status: null, afvigelser: [], godkendt: [], ikkeGodkendt: [], registerfejl: [], forklaring: [], konfigfejl: null };
  let k;
  try { k = validérKonfig(JSON.parse(konfigTekst ?? "null")); } catch { k = { fejl: "konfigurationen er ikke gyldig JSON" }; }
  if (k.fejl) { res.status = "INGEN BETROET BASIS"; res.konfigfejl = k.fejl; return res; }
  const { poster, fejl } = læsRegister(registerTekst, k.konfig.beskyttet);
  res.registerfejl = fejl;
  const stier = [...new Set([...basis.keys(), ...pr.keys()])].sort();
  for (const p of stier) {
    const før = basis.has(p) ? basis.get(p) : null, efter = pr.has(p) ? pr.get(p) : null;
    if (før === efter && før !== "symbolsk_link") continue;
    const art = før === null ? "tilføjet" : efter === null ? "slettet" : "ændret";
    const a = { sti: p, art, før, efter };
    res.afvigelser.push(a);
    const g = efter === "symbolsk_link" ? undefined : poster.find((x) => Object.hasOwn(x.filer, p) && x.filer[p] === efter);
    if (g) res.godkendt.push({ ...a, godkendelse: g.id }); else res.ikkeGodkendt.push(a);
  }
  for (const [gate, sti] of Object.entries(k.konfig.manifester)) {
    const b = læsBasis(sti), n = læsPr(sti);
    if (b === n) continue;
    if (n === null) { res.forklaring.push({ kode: "manifest_fjernet", detalje: `[${gate}] ${sti}` }); continue; }
    if (b === null) { res.forklaring.push({ kode: "manifest_nyt", detalje: `[${gate}] ${sti}` }); continue; }
    try {
      const d = sammenlign(JSON.parse(b), JSON.parse(n));
      for (const x of [...d.blok, ...d.info]) res.forklaring.push({ ...x, detalje: `[${gate}] ${x.detalje}` });
    } catch { res.forklaring.push({ kode: "manifest_ugyldigt", detalje: `[${gate}] ${sti}` }); }
  }
  for (const a of res.afvigelser) {
    if (a.efter === "symbolsk_link" || a.før === "symbolsk_link") { res.forklaring.push({ kode: "symbolsk_link", detalje: `${a.sti} (kan ikke godkendes)` }); continue; }
    if (/\.mjs$/.test(a.sti)) for (const x of testfilSignaler(a.sti, a.før === null ? null : læsBasis(a.sti), a.efter === null ? null : læsPr(a.sti))) res.forklaring.push(x);
  }
  res.status = res.ikkeGodkendt.length ? "KRÆVER EJERGODKENDELSE" : res.afvigelser.length ? "GODKENDT" : "UÆNDRET";
  return res;
}

export const EXIT = Object.freeze({ "UÆNDRET": 0, "GODKENDT": 0, "KRÆVER EJERGODKENDELSE": 1, "INGEN BETROET BASIS": 1 });

/** Udskriften (også til GITHUB_STEP_SUMMARY). */
export function rapport(v) {
  const l = [`${VAGT_VERSION}: ${v.status}`];
  if (v.konfigfejl) l.push(`  basis: ${v.konfigfejl}`, "  Første etablering kan ikke selvgodkendes; den godkendes ved ejerens bevidste merge.");
  for (const f of v.registerfejl) l.push(`  register: ${f}`);
  if (v.godkendt.length) { l.push(`Godkendt i basisens register (${v.godkendt.length}):`); for (const a of v.godkendt) l.push(`  ${a.art}: ${a.sti} [${a.godkendelse}]`); }
  if (v.ikkeGodkendt.length) {
    l.push(`KRÆVER EJERGODKENDELSE (${v.ikkeGodkendt.length}):`);
    for (const a of v.ikkeGodkendt) l.push(`  ${a.art}: ${a.sti}${a.efter ? ` → ${a.efter}` : ""}`);
    l.push("Godkendelsesforslag (gyldigt først, når ejeren har merget det til basisens register):");
    l.push("  " + JSON.stringify({ filer: Object.fromEntries(v.ikkeGodkendt.filter((a) => a.efter !== "symbolsk_link").map((a) => [a.sti, a.efter])) }));
  }
  if (v.forklaring.length) { l.push(`Forklaring til review (${v.forklaring.length}):`); for (const x of v.forklaring) l.push(`  ${x.kode}: ${x.detalje}`); }
  return l;
}

const erHoved = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (erHoved) {
  const a = process.argv.slice(2);
  const ugyldig = (t) => { process.stdout.write(`${VAGT_VERSION}: UGYLDIG ANVENDELSE – ${t}\n`); process.exitCode = 2; };
  const i = (f) => { const j = a.indexOf(f); return j >= 0 && a[j + 1] && !a[j + 1].startsWith("--") ? a[j + 1] : null; };
  const basisRod = i("--basis") ? resolve(i("--basis")) : null, prRod = i("--pr") ? resolve(i("--pr")) : null;
  const rel = basisRod ? relative(basisRod, fileURLToPath(import.meta.url)) : "";
  if (a.length !== 4 || !basisRod || !prRod) ugyldig("brug: node <basis>/tools/mastery-fold/manifest-vagt.mjs --basis <basis-mappe> --pr <pr-mappe>");
  else if (!existsSync(basisRod) || !existsSync(prRod)) ugyldig("basis- eller PR-mappen findes ikke");
  else if (basisRod === prRod) ugyldig("basis og PR skal være forskellige mapper");
  else if (rel.startsWith("..") || isAbsolute(rel) || rel.split(sep).join("/") !== "tools/mastery-fold/manifest-vagt.mjs") ugyldig("vagten skal køres fra basisens egen kopi (<basis>/tools/mastery-fold/manifest-vagt.mjs), aldrig fra PR'en");
  else {
    const læs = (rod) => (s) => { const p = join(rod, ...s.split("/")); try { return lstatSync(p).isFile() ? readFileSync(p, "utf8") : null; } catch { return null; } };
    const læsBasis = læs(basisRod), læsPr = læs(prRod);
    const konfigTekst = læsBasis(KONFIG_STI);
    let k; try { k = validérKonfig(JSON.parse(konfigTekst ?? "null")); } catch { k = { fejl: "ugyldig" }; }
    const v = k.fejl
      ? vurdér({ konfigTekst, registerTekst: null, basis: new Map(), pr: new Map() })
      : vurdér({ konfigTekst, registerTekst: læsBasis(k.konfig.register), basis: øjebliksbillede(basisRod, k.konfig.beskyttet, k.konfig.ignorer),
        pr: øjebliksbillede(prRod, k.konfig.beskyttet, k.konfig.ignorer), læsBasis, læsPr });
    const linjer = rapport(v);
    process.stdout.write(linjer.join("\n") + "\n");
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Manifestvagt\n\n```\n" + linjer.join("\n") + "\n```\n");
    process.exitCode = EXIT[v.status];
  }
}
