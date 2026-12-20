// Manifestvagt for mestringssuiten, version 0.3.0 (D-399; reviewfund F-1 og N-1 til N-7). BIBLIOTEK UDEN
// SIDEEFFEKTER: filen gør intet, når den importeres eller køres direkte. Kommandolinjen ligger i manifest-vagt-cli.mjs
// (N-6), og workflowet .github/workflows/mastery-vagt.yml kører den fra basisens egen kopi.
//
// TILLIDSGRÆNSE. Alt, der afgør udfaldet, kommer fra en BETROET BASIS: merge-committens første forælder (main, som
// GitHub har bygget merge-committen på; PR'en kan ikke vælge den). Konfigurationen og godkendelsesregistret læses kun
// fra basis, og vagten køres fra basisens kopi. Indholdet sammenlignes fra git-træerne (N-5): `git ls-tree` på basis og
// på merge-committen, aldrig disken. Usporede lokale filer findes derfor ikke, og der er ingen ignorer-liste: alt sporet
// indhold under de beskyttede stier tæller. Symbolske links og gitlinks kan aldrig godkendes.
//
// GODKENDELSE (N-3). En post i registret binder
//   pr                   PR-nummeret, godkendelsen gælder for (ikke head-SHA: en opdateret PR beholder godkendelsen),
//   basis_fingeraftryk   SHA-256 af HELE den beskyttede mængde i basis uden registret (N-4: ændrer main's beskyttede
//                        indhold sig, er godkendelsen ugyldig, og ejeren skal godkende igen),
//   ændringer            PRÆCIS mængden af ændringer: sti → { før, efter } (SHA-256 eller null for ny/slettet fil).
// Delmængde, overmængde, en anden PR, en anden basis eller en anden hash matcher ikke. Gamle poster kan derfor ikke
// genbruges i en anden PR eller kombineret med andre godkendelser. Restrisiko: inden for SAMME PR-nummer bliver en post
// gyldig igen, hvis main vender tilbage til præcis samme beskyttede indhold (samme reviewsammenhæng).
//
// REGISTERREGLEN (N-2). Registret er undtaget fra indholdsbindingen (ellers skulle det godkende sig selv). En PR, der
// ændrer registret, vurderes efter sin egen regel og får REGISTERÆNDRING (exit 0) kun, hvis
//   * hele PR'ens diff er registret og intet andet (heller ikke uden for de beskyttede stier),
//   * det nye register har gyldigt skema, og hver NY post er gyldig (med et id, der ikke findes i forvejen),
//   * basisens poster står byte-identisk som præfiks (kun tilføjelser), og der er mindst én ny post,
//   * ingen ny post godkender registret selv, og ingen ny post godkender den register-PR, den står i.
// Rapporten viser hver ny post med alle ændringer, så ejeren ser præcis, hvad der godkendes. Den UAFHÆNGIGE godkendelse
// er ejerens merge af register-PR'en: registret er risikoniveau 3 (tools/agents/risk-level.mjs), og kun ejeren merger
// (tools/merge). En agent kan foreslå en post, men aldrig gøre den gyldig.
//
// Udfald og exitkoder (CLI'en):
//   UÆNDRET                  exit 0  ingen beskyttet fil afviger fra basis
//   GODKENDT                 exit 0  afvigelserne matcher præcis én gyldig post for denne PR og denne basis
//   REGISTERÆNDRING          exit 0  en ren registertilføjelse efter registerreglen
//   KRÆVER EJERGODKENDELSE   exit 1  alt andet med afvigelser; rapporten udskriver et godkendelsesforslag
//   INGEN BETROET BASIS      exit 1  basis har ingen gyldig konfiguration, eller commit er ikke en merge-commit
//   UGYLDIG ANVENDELSE       exit 2  forkerte argumenter, eller vagten kører ikke fra basisens kopi
//
// Strukturelle forskelle i manifesterne og advarselssignaler fra testfilerne udskrives som forklaring til ejerens
// review; de afgør ikke udfaldet (det gør indholdssammenligningen).
//
// GRÆNSE (F-1, uændret): under pull_request kører GitHub workflowfilen fra PR'ens merge-commit. En PR kan derfor
// neutralisere selve vagttrinnet. Den ændring er beskyttet (mastery-vagt.yml er i den beskyttede mængde) og niveau 3,
// men stoppes mekanisk først, når agenterne skriver under egne identiteter uden Workflows-tilladelse (D-399).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export const VAGT_VERSION = "manifest-vagt-0.3.0";
export const KONFIG_STI = "tests/mastery-ci/manifest-vagt-konfig.json";
export const KONFIG_SKEMA = "manifest-vagt-konfig-3";
export const REGISTER_SKEMA = "godkendelser-2";
export const VAGTFILER = Object.freeze(["tools/mastery-fold/manifest-vagt.mjs", "tools/mastery-fold/manifest-vagt-cli.mjs"]);
export const VAGT_WORKFLOW = ".github/workflows/mastery-vagt.yml";
const HEX64 = /^[0-9a-f]{64}$/;
const HEX40 = /^[0-9a-f]{40}$/;
const DATO = /^\d{4}-\d{2}-\d{2}$/;
const nøgle = (t) => `${t?.fil}\u0000${t?.navn}`;
const pæn = (t) => `${t?.fil}: ${t?.navn}`;
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// ------------------------------------------------------------------------------------------- forklaring (fra 0.2.0)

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

// ------------------------------------------------------------------------------------------- konfiguration og register

/** En relativ sti er gyldig, hvis den er normaliseret, bruger "/", ikke er absolut og ikke går op ad træet. */
export function gyldigRelativSti(p) {
  return typeof p === "string" && p.length > 0 && !p.startsWith("/") && !p.includes("\\") && !p.includes("\u0000") && !/^[A-Za-z]:/.test(p)
    && p.split("/").every((d) => d !== "" && d !== "." && d !== "..");
}
export const iBeskyttet = (p, beskyttet) => beskyttet.some((b) => (b.endsWith("/") ? p.startsWith(b) : p === b));

/** Validerer basisens konfiguration (skema 3). Returnerer { konfig } eller { fejl }. */
export function validérKonfig(k) {
  if (!k || typeof k !== "object" || Array.isArray(k) || k.skema !== KONFIG_SKEMA) return { fejl: `konfigurationen har ikke skema ${KONFIG_SKEMA}` };
  const b = k.beskyttet;
  if (!Array.isArray(b) || !b.length || !b.every((x) => typeof x === "string" && gyldigRelativSti(x.replace(/\/$/, "")))) return { fejl: "beskyttet skal være en ikke-tom liste af relative stier" };
  for (const krævet of [KONFIG_STI, ...VAGTFILER, VAGT_WORKFLOW])
    if (!iBeskyttet(krævet, b)) return { fejl: `${krævet} skal selv være beskyttet` };
  if (!gyldigRelativSti(k.register) || !iBeskyttet(k.register, b)) return { fejl: "register skal være en beskyttet relativ sti" };
  if (Object.hasOwn(k, "ignorer")) return { fejl: "ignorer findes ikke i skema 3 (N-5): alt sporet indhold tæller" };
  const man = k.manifester ?? {};
  if (!man || typeof man !== "object" || Array.isArray(man) || !Object.values(man).every((s) => gyldigRelativSti(s) && iBeskyttet(s, b))) return { fejl: "manifester skal være gate → beskyttet relativ sti" };
  return { konfig: { beskyttet: [...b], register: k.register, manifester: { ...man } } };
}

const gyldigHash = (h) => h === null || (typeof h === "string" && HEX64.test(h));

/** Validerer ét register (tekst). Returnerer { poster, fejl, rå } (rå = null, hvis selve registret er ugyldigt). */
export function læsRegister(tekst, beskyttet, registerSti) {
  const poster = [], fejl = [];
  if (tekst === null || tekst === undefined) return { poster, fejl: ["registret findes ikke"], rå: null };
  let r;
  try { r = JSON.parse(tekst); } catch { return { poster, fejl: ["registret er ikke gyldig JSON"], rå: null }; }
  if (!r || typeof r !== "object" || r.skema !== REGISTER_SKEMA || !Array.isArray(r.godkendelser)) return { poster, fejl: [`registret har ikke skema ${REGISTER_SKEMA}`], rå: null };
  const ider = new Set();
  for (const [i, g] of r.godkendelser.entries()) {
    const navn = typeof g?.id === "string" && g.id.length > 0 ? g.id : `#${i}`;
    const æ = g?.ændringer;
    const ok = typeof g?.id === "string" && g.id.length > 0 && !ider.has(g.id)
      && Number.isSafeInteger(g?.pr) && g.pr > 0
      && typeof g?.basis_fingeraftryk === "string" && HEX64.test(g.basis_fingeraftryk)
      && typeof g?.dato === "string" && DATO.test(g.dato)
      && typeof g?.ejerbeslutning === "string" && g.ejerbeslutning.trim().length >= 10
      && æ && typeof æ === "object" && !Array.isArray(æ) && Object.keys(æ).length > 0
      && Object.entries(æ).every(([p, v]) => gyldigRelativSti(p) && iBeskyttet(p, beskyttet) && p !== registerSti
        && v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).sort().join(",") === "efter,før"
        && gyldigHash(v.før) && gyldigHash(v.efter) && v.før !== v.efter);
    if (!ok) { fejl.push(`godkendelse ${navn} er ugyldig og tæller ikke`); continue; }
    ider.add(g.id);
    poster.push(g);
  }
  return { poster, fejl, rå: r };
}

// ------------------------------------------------------------------------------------------- git (læser kun)

export const git = (repo, args, opts = {}) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"], ...opts });

/** Øjebliksbillede fra et commit-træ: sti → SHA-256 af blobindholdet, "symbolsk_link" eller "gitlink". */
export function øjebliksbillede(repo, commit, beskyttet) {
  const ud = new Map();
  const rå = git(repo, ["ls-tree", "-r", "-z", "--full-tree", commit]).toString("utf8");
  for (const linje of rå.split("\u0000")) {
    if (!linje) continue;
    const tab = linje.indexOf("\t");
    const [mode, type, objekt] = linje.slice(0, tab).split(" ");
    const sti = linje.slice(tab + 1);
    if (!iBeskyttet(sti, beskyttet)) continue;
    if (mode === "120000") ud.set(sti, "symbolsk_link");
    else if (type === "commit") ud.set(sti, "gitlink");
    else ud.set(sti, sha256(git(repo, ["cat-file", "blob", objekt])));
  }
  return ud;
}

/** Filens tekst i et commit, eller null, hvis den ikke findes. */
export function læsFil(repo, commit, sti) {
  try { return git(repo, ["show", `${commit}:${sti}`]).toString("utf8"); } catch { return null; }
}

/** Fingeraftryk af den beskyttede mængde uden registret. */
export function fingeraftryk(billede, registerSti) {
  const linjer = [...billede.entries()].filter(([p]) => p !== registerSti).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, h]) => `${p}\u0000${h}\n`);
  return sha256(linjer.join(""));
}

const ændringsnøgle = (m) => JSON.stringify([...m].sort((a, b) => (a.sti < b.sti ? -1 : a.sti > b.sti ? 1 : 0)).map((a) => [a.sti, a.før, a.efter]));

// ------------------------------------------------------------------------------------------- vurderingen

/**
 * Hele vurderingen. Input: repo, merge-commit (PR'ens merge-commit; basis = første forælder) og PR-nummer.
 * Alt, hvad der afgør udfaldet, læses fra basis (konfiguration, register) eller er indholdshashes fra git-træerne.
 */
export function vurdér({ repo, mergeCommit, prNummer }) {
  const res = { status: null, basis: null, fingeraftryk: null, afvigelser: [], godkendelse: null, nyePoster: [], fejl: [], forslag: null, forklaring: [] };
  if (typeof mergeCommit !== "string" || !HEX40.test(mergeCommit) || !Number.isSafeInteger(prNummer) || prNummer <= 0) {
    res.status = "INGEN BETROET BASIS"; res.fejl.push("ugyldig merge-commit eller ugyldigt PR-nummer"); return res;
  }
  const forældre = git(repo, ["rev-list", "--parents", "-n", "1", mergeCommit]).toString().trim().split(" ").slice(1);
  if (forældre.length !== 2) { res.status = "INGEN BETROET BASIS"; res.fejl.push("commit er ikke GitHubs merge-commit (præcis to forældre)"); return res; }
  const basis = forældre[0];
  res.basis = basis;
  let k;
  try { k = validérKonfig(JSON.parse(læsFil(repo, basis, KONFIG_STI) ?? "null")); } catch { k = { fejl: "konfigurationen er ikke gyldig JSON" }; }
  if (k.fejl) { res.status = "INGEN BETROET BASIS"; res.fejl.push(`basis: ${k.fejl}`); return res; }
  const { beskyttet, register, manifester } = k.konfig;
  const bB = øjebliksbillede(repo, basis, beskyttet), bP = øjebliksbillede(repo, mergeCommit, beskyttet);
  res.fingeraftryk = fingeraftryk(bB, register);
  for (const p of [...new Set([...bB.keys(), ...bP.keys()])].sort()) {
    const før = bB.get(p) ?? null, efter = bP.get(p) ?? null;
    if (før === efter && før !== "symbolsk_link" && før !== "gitlink") continue;
    res.afvigelser.push({ sti: p, før, efter });
  }
  const læsBasis = (s) => læsFil(repo, basis, s), læsPr = (s) => læsFil(repo, mergeCommit, s);
  forklar(res, manifester, læsBasis, læsPr);
  const regÆndret = res.afvigelser.some((a) => a.sti === register);
  const øvrige = res.afvigelser.filter((a) => a.sti !== register);
  const baseReg = læsRegister(læsBasis(register), beskyttet, register);
  res.fejl.push(...baseReg.fejl.map((f) => `basisregister: ${f}`));

  if (regÆndret) {
    // Registerreglen (N-2): registret skal stå helt alene i hele diffen, også uden for de beskyttede stier.
    const hele = git(repo, ["diff", "--name-only", "--no-renames", "-z", basis, mergeCommit]).toString("utf8").split("\u0000").filter(Boolean);
    const kræv = (t) => { res.status = "KRÆVER EJERGODKENDELSE"; res.fejl.push(t); return res; };
    if (hele.length !== 1 || hele[0] !== register) return kræv(`en registerændring skal stå alene; diffen rører også: ${hele.filter((x) => x !== register).join(", ")}`);
    const nyt = læsRegister(læsPr(register), beskyttet, register);
    if (!nyt.rå) { res.fejl.push(...nyt.fejl.map((f) => `nyt register: ${f}`)); return kræv("det nye register er ugyldigt"); }
    const gamle = baseReg.rå?.godkendelser ?? [];
    const prefiksOk = gamle.length <= nyt.rå.godkendelser.length && gamle.every((g, i) => JSON.stringify(g) === JSON.stringify(nyt.rå.godkendelser[i]));
    if (!prefiksOk) return kræv("registret må kun tilføjes til: eksisterende poster er ændret, flyttet eller slettet");
    res.nyePoster = nyt.rå.godkendelser.slice(gamle.length);
    if (!res.nyePoster.length) return kræv("registret er ændret uden nye poster");
    // Kun de NYE poster valideres strengt (mod basisens nuværende konfiguration). Gamle poster står byte-identisk som
    // præfiks; er en gammel post blevet ugyldig (fx fordi konfigurationen siden er indsnævret), tæller den blot ikke som
    // godkendelse, men den låser ikke registret (reviewfund V-1).
    const kunNye = læsRegister(JSON.stringify({ skema: REGISTER_SKEMA, godkendelser: res.nyePoster }), beskyttet, register);
    const gamleIder = new Set(gamle.map((g) => g?.id).filter((x) => typeof x === "string"));
    const dublet = res.nyePoster.filter((g) => gamleIder.has(g?.id)).map((g) => g.id);
    if (kunNye.fejl.length || dublet.length) {
      res.fejl.push(...kunNye.fejl.map((f) => `nyt register: ${f}`), ...dublet.map((id) => `nyt register: id ${id} findes allerede`));
      return kræv("det nye register er ugyldigt");
    }
    const egen = res.nyePoster.filter((g) => g.pr === prNummer);
    if (egen.length) return kræv(`en registerpost kan ikke godkende den register-PR, den står i (#${prNummer}): ${egen.map((g) => g.id).join(", ")}`);
    res.status = "REGISTERÆNDRING";
    return res;
  }
  if (!øvrige.length) { res.status = "UÆNDRET"; return res; }
  const uGodkendelig = øvrige.filter((a) => [a.før, a.efter].some((h) => h === "symbolsk_link" || h === "gitlink"));
  const ønsket = ændringsnøgle(øvrige);
  const match = uGodkendelig.length ? undefined : baseReg.poster.find((g) => g.pr === prNummer && g.basis_fingeraftryk === res.fingeraftryk
    && ændringsnøgle(Object.entries(g.ændringer).map(([sti, v]) => ({ sti, før: v.før, efter: v.efter }))) === ønsket);
  if (match) { res.status = "GODKENDT"; res.godkendelse = match.id; return res; }
  res.status = "KRÆVER EJERGODKENDELSE";
  if (uGodkendelig.length) res.fejl.push(`kan aldrig godkendes (symbolsk link eller gitlink): ${uGodkendelig.map((a) => a.sti).join(", ")}`);
  else res.forslag = { pr: prNummer, basis_fingeraftryk: res.fingeraftryk, ændringer: Object.fromEntries(øvrige.map((a) => [a.sti, { før: a.før, efter: a.efter }])) };
  return res;
}

/** Forklaring til review: manifestforskelle og testfilsignaler. Afgør aldrig udfaldet. */
function forklar(res, manifester, læsBasis, læsPr) {
  for (const [gate, sti] of Object.entries(manifester)) {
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
    if ([a.før, a.efter].some((h) => h === "symbolsk_link" || h === "gitlink")) { res.forklaring.push({ kode: "link_eller_gitlink", detalje: `${a.sti} (kan aldrig godkendes)` }); continue; }
    if (/\.mjs$/.test(a.sti)) for (const x of testfilSignaler(a.sti, a.før === null ? null : læsBasis(a.sti), a.efter === null ? null : læsPr(a.sti))) res.forklaring.push(x);
  }
}

export const EXIT = Object.freeze({ "UÆNDRET": 0, "GODKENDT": 0, "REGISTERÆNDRING": 0, "KRÆVER EJERGODKENDELSE": 1, "INGEN BETROET BASIS": 1 });

/**
 * Udskriften (også til GITHUB_STEP_SUMMARY). Første linje er statuslinjen, som workflowet kræver. Hver linje renses for
 * kontroltegn (også linjeskift), så tekst fra PR'en (fx et testnavn i et manifest) aldrig kan danne en ekstra linje, der
 * ligner statuslinjen.
 */
export function rapport(v) {
  const l = [`${VAGT_VERSION}: ${v.status}`];
  if (v.basis) l.push(`  basis ${v.basis}, fingeraftryk ${v.fingeraftryk ?? "-"}`);
  for (const f of v.fejl) l.push(`  ${f}`);
  for (const a of v.afvigelser) l.push(`  afvigelse: ${a.sti} ${a.før ?? "(ny)"} → ${a.efter ?? "(slettet)"}`);
  if (v.godkendelse) l.push(`  godkendt af registerpost ${v.godkendelse}`);
  for (const g of v.nyePoster) {
    l.push(`  NY GODKENDELSE ${g.id} for PR #${g.pr} (${g.dato}, ${g.ejerbeslutning}); basis ${g.basis_fingeraftryk}`);
    for (const [s, x] of Object.entries(g.ændringer)) l.push(`    ${s}: ${x.før ?? "(ny)"} → ${x.efter ?? "(slettes)"}`);
  }
  if (v.forslag) l.push("  Godkendelsesforslag (gyldigt først, når ejeren har merget det i en særskilt register-PR):", "  " + JSON.stringify(v.forslag));
  if (v.forklaring?.length) { l.push(`  Forklaring til review (${v.forklaring.length}):`); for (const x of v.forklaring) l.push(`    ${x.kode}: ${x.detalje}`); }
  return l.map((s) => String(s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, "\u2423"));
}
