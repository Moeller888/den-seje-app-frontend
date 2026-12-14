#!/usr/bin/env node
// Ejerskab af branches mellem Claude-sessioner (én skrivende agent pr. branch).
// Dokumentation: docs/operations/agent-coordination.md. Procedurerne står i docs/CLAUDE_WORKFLOW.md §11
// (PR #604); dette værktøj håndhæver dem lokalt: før en agent skriver, committer eller pusher på en branch,
// spørger den `check`/`push-check`, og en anden sessions ejerskab stopper den.
//
// Låsene ligger i ~/.claude/laerlig-claims/<repo>/ — fælles for ALLE kloner og worktrees af samme GitHub-repo
// på samme maskine (trin 1, 2026-11-14), aldrig committet, uden hemmeligheder. Ældre låse i
// <git-common-dir>/laerlig-claims/ læses stadig: en gammel lås, der tilhører en anden session, stopper; en
// gammel og en ny lås med forskellige ejere er en KONFLIKT og stopper også. Intet slettes automatisk. En lås
// overtages ALDRIG automatisk: en gammel lås markeres FORÆLDET, men kun ejeren (eller Christopher, ved at
// slette filen efter afklaring) kan frigive den.
//
// Sessions-id tages fra harnessen (CLAUDE_CODE_SESSION_ID). Et --session, der afviger fra den, afvises: en
// agent kan ikke UFORVARENDE optræde som en anden session. Miljøvariablen er ingen identitetsgaranti — låsene er
// frivillig koordinering, ikke adgangskontrol. Låsen gemmer sessions-id (ikke PID), så en genstartet session med
// ny PID ejer stadig sine låse; `whois` finder den aktuelle PID og navn og genkender genbrugte PID'er på
// processens starttid. `verifyIdentity` (bruges af approvals.mjs) binder sessions-id til processens forfædre.
//
// Værktøjet kører ALDRIG selv `git push`, `git merge` eller andre skrivende git-kommandoer: de skal stå i
// agentens egen kommando, så LÆRLIG-GUARD ser dem. Det læser kun (ls-remote, rev-parse, merge-base, config).
//
// Exitkoder: 0 ok · 1 brugsfejl · 2 ejet af en anden session · 3 ingen lås · 4 mulig dublet-PR ·
//            5 remote har flyttet sig siden den verificerede SHA · 6 ødelagt låsefil ·
//            7 ingen verificeret remote-SHA (kør `verify`) · 8 ALARM efter push: serverens gamle værdi var
//            ikke den verificerede (en anden har ændret branchen i mellemtiden) ·
//            9 KONFLIKT: modstridende låse (ny og gammel placering har forskellige ejere) ·
//            10 MIGRATIONSKOLLISION: en migration, branchen tilføjer, deler version med en anden fil (dette træ
//               eller en hentet origin-branch) · 11 migrationskontrollen kunne ikke gennemføres (git-fejl,
//               ulæselig ref, manglende base) — fejler lukket, aldrig et stille ok ·
//            12 mergevinduet er UDLØBET · 13 mergevinduet er ugyldigt (intet eller selvmodsigende tidsrum,
//               forkert PR, ikke et mergevindue) · 14 låsen er udskiftet med en nyere reservation siden den blev læst
//               (intet skrevet eller slettet) · 15 låseoperationen er optaget (mutex; intet ændret)
//
// Mergevinduer (branchnavne `merge-window/<base>`, fx merge-window/main) er tidsbegrænsede. `claim` registrerer
// åbningstidspunkt og udløbstidspunkt eksplicit (windowOpenedAt/windowExpiresAt), højst WINDOW_MAX_MINUTES
// efter åbningen. Hverken heartbeat eller en fornyet claim flytter udløbet. Et udløbet vindue er fortsat en lås
// (det overtages ikke af nogen), men `window-check` — som mergeværktøjet kalder — accepterer det ikke som
// mergeautorisation. Det frigives af ejeren (eller af Christopher efter afklaring) og reserveres på ny.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync, existsSync, renameSync, linkSync, openSync, writeSync, closeSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir, uptime } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { checkBranch, describeCheck } from "../ci/migration-versions.mjs";

export const EXIT = Object.freeze({
  OK: 0, USAGE: 1, OWNED_BY_OTHER: 2, UNCLAIMED: 3, DUPLICATE: 4, REMOTE_MOVED: 5, BROKEN: 6, NOT_VERIFIED: 7, PUSH_ALERT: 8,
  CONFLICT: 9, MIGRATION_COLLISION: 10, MIGRATION_ERROR: 11, WINDOW_EXPIRED: 12, WINDOW_INVALID: 13,
  LOCK_REPLACED: 14, LOCK_BUSY: 15,
});
export const DEFAULT_STALE_HOURS = 24;
export const WINDOW_MAX_MINUTES = 120;
// Mergevinduets tid måles på maskinens MONOTONE oppetid (os.uptime(): på Windows GetTickCount64-familien — fælles for
// alle processer på maskinen og upåvirket af, at systemuret stilles). Vægur-tidspunkterne (windowOpenedAt/
// windowExpiresAt) står i låsen for mennesker og krydskontrolleres: afviger vægurets forløbne tid fra den monotone
// med mere end WINDOW_CLOCK_TOLERANCE_MS, er uret stillet (frem eller tilbage) — vinduet er ugyldigt. En oppetid, der
// er mindre end ved åbningen, betyder genstart — ugyldigt.
export const WINDOW_CLOCK_TOLERANCE_MS = 2 * 60_000;
export const machineUptime = () => uptime();
// Versionsstempel: hver skrivning af en lås registrerer, HVILKEN claim.mjs der skrev den (sha256 af filen og stien)
// og hvornår (= lastActivity ved skrivningen). En ældre claim.mjs kender ikke feltet; skriver den låsen, bevares det
// gamle stempel, men dets `at` passer ikke længere med lastActivity — så kan whois/list se, at den seneste skrivning
// ikke kom fra en stemplende version. En sletning (release) med en ældre version efterlader intet spor.
let selfWriter = null;
export function writerIdentity() {
  if (selfWriter) return selfWriter;
  const path = fileURLToPath(import.meta.url);
  let sha256 = null;
  try { sha256 = createHash("sha256").update(readFileSync(path)).digest("hex"); } catch { /* ukendt */ }
  selfWriter = { sha256, path };
  return selfWriter;
}
const stampOf = (lastActivity) => ({ ...writerIdentity(), at: lastActivity });
// "ok" | "anden-version" | "uden-stempel" | "seneste-skrivning-uden-stempel"
export function writerState(claim, self = writerIdentity()) {
  const w = claim && claim.writer;
  if (!w || typeof w !== "object") return { state: "uden-stempel" };
  if (w.at !== claim.lastActivity) return { state: "seneste-skrivning-uden-stempel", writer: w };
  if (!self.sha256 || w.sha256 !== self.sha256) return { state: "anden-version", writer: w };
  return { state: "ok", writer: w };
}
export const isWindowBranch = (branch) => typeof branch === "string" && /^merge-window\/[A-Za-z0-9._-]+$/.test(branch);
export const ABSENT = "absent"; // verificeret: branchen findes ikke på remote
const SCHEMA = 1;
const SHA = /^[0-9a-f]{40}$/;

export function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

// Kun GitHub-adresser accepteres, og alle gyldige former for samme repo giver samme nøgle
// "github.com__<ejer>__<repo>" (GitHub skelner ikke mellem store og små bogstaver):
//   https://[bruger[:kode]@][www.]github.com[:443]/EJER/REPO[.git][/]
//   ssh://[bruger@](github.com|ssh.github.com)[:22|:443]/EJER/REPO[.git][/]
//   [bruger@]github.com:EJER/REPO[.git][/]          (scp-form)
// Alt andet — andre værter, andre porte, ekstra stisegmenter, "github.com:/…", lokale stier, file:// — afvises:
// en tvetydig adresse må aldrig give en anden låsemappe end den rigtige. Brugernavn/kodeord indgår aldrig.
const GH_HOSTS = new Set(["github.com", "www.github.com", "ssh.github.com"]);
export function repoKey(url) {
  const s = String(url ?? "").trim();
  // Fejlbeskeder viser aldrig URL'ens brugernavn/kodeord eller en nøgle afledt af dem.
  const masked = s.replace(/^([a-z][a-z0-9+.-]*:\/\/)?[^@\/]*@/i, "$1***@");
  const fail = (why) => new UsageError(`kan ikke udlede repo fra remote-URL ${JSON.stringify(masked)}: ${why} (kun github.com-adresser accepteres)`);
  let scheme = null, host, port = null, path;
  let m = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@\/]+@)?([^\/:@]+)(?::(\d+))?\/(.*)$/i.exec(s);
  if (m) { [, scheme, host, port, path] = m; scheme = scheme.toLowerCase(); }
  else if ((m = /^(?:[A-Za-z0-9._-]+@)?([A-Za-z0-9.-]+):(.*)$/.exec(s))) { [, host, path] = m; scheme = "scp"; }
  else throw fail("ukendt format");
  host = host.toLowerCase();
  if (!GH_HOSTS.has(host)) throw fail(`værten ${host} er ikke GitHub`);
  const okPort = { https: ["443"], ssh: ["22", "443"], "git+ssh": ["22", "443"], scp: [] }[scheme];
  if (!okPort) throw fail(`protokollen ${scheme} accepteres ikke`);
  if (port !== null && port !== undefined && !okPort.includes(port)) throw fail(`porten ${port} er tvetydig`);
  if (host === "ssh.github.com" && scheme === "https") throw fail("ssh.github.com bruges kun til ssh");
  const p = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(path);
  if (!p || p[2] === "." || p[2] === "..") throw fail("stien skal være præcis EJER/REPO");
  return `github.com__${p[1]}__${p[2]}`.toLowerCase();
}

// Variabler, der flytter låse, sessionsfiler, transskript og register. De findes KUN til tests. Kommandolinjen
// fjerner dem (med en advarsel), så en testkonfiguration aldrig kan forveksles med den rigtige tilstand.
export const TEST_OVERRIDES = Object.freeze(["LAERLIG_CLAIMS_DIR", "LAERLIG_CLAIMS_HOME", "LAERLIG_APPROVALS_DIR", "CLAUDE_PROJECTS_DIR", "CLAUDE_SESSIONS_DIR"]);
export function productionEnv(env, warn = () => {}) {
  const clean = { ...env };
  const hit = TEST_OVERRIDES.filter((k) => clean[k] !== undefined && clean[k] !== "");
  for (const k of TEST_OVERRIDES) delete clean[k];
  if (hit.length) warn(`ADVARSEL: testvariablerne ${hit.join(", ")} ignoreres af kommandolinjen — de må kun bruges af tests`);
  return clean;
}

const home = (env) => env.USERPROFILE || homedir();

// Den fælles mappe for repoet (alle kloner). LAERLIG_CLAIMS_DIR/-HOME overstyrer (KUN tests; se TEST_OVERRIDES).
export function claimsDir({ env = process.env, cwd = process.cwd(), run = git } = {}) {
  if (env.LAERLIG_CLAIMS_DIR) return resolve(env.LAERLIG_CLAIMS_DIR);
  const base = env.LAERLIG_CLAIMS_HOME ? resolve(env.LAERLIG_CLAIMS_HOME) : join(home(env), ".claude", "laerlig-claims");
  return join(base, repoKey(run(["config", "--get", "remote.origin.url"], cwd)));
}

// Den gamle placering (før trin 1): kun den aktuelle klon. Læses, så ældre låse fortsat respekteres.
export function legacyClaimsDir({ env = process.env, cwd = process.cwd(), run = git } = {}) {
  if (env.LAERLIG_CLAIMS_DIR) return null;
  try { return join(resolve(cwd, run(["rev-parse", "--git-common-dir"], cwd)), "laerlig-claims"); } catch { return null; }
}

// Find branchens lås på tværs af ny og gammel placering. Modstridende ejere = KONFLIKT, aldrig et valg.
export function locate(dirs, branch) {
  const shared = readClaim(dirs.shared, branch);
  const legacy = dirs.legacy ? readClaim(dirs.legacy, branch) : null;
  if (shared && legacy && shared.session !== legacy.session) return { conflict: true, shared, legacy };
  if (shared) return { claim: shared, dir: dirs.shared };
  if (legacy) return { claim: legacy, dir: dirs.legacy };
  return { claim: null, dir: dirs.shared };
}

// Sessions-id fra harnessen. Et eksplicit --session skal være det samme.
export function resolveSession(given, env = process.env) {
  const harness = env.CLAUDE_CODE_SESSION_ID;
  if (given && given !== true && harness && given !== harness) {
    throw new UsageError(`--session ${given} afviger fra harnessens CLAUDE_CODE_SESSION_ID (${harness}) — en agent kan ikke optræde som en anden session`);
  }
  const s = (given && given !== true) ? given : harness;
  if (!s) throw new UsageError("intet sessions-id: hverken --session eller CLAUDE_CODE_SESSION_ID");
  return s;
}

const sessionsDirOf = (env) => (env.CLAUDE_SESSIONS_DIR ? resolve(env.CLAUDE_SESSIONS_DIR) : join(home(env), ".claude", "sessions"));

// Proces-tabel: PID → { ppid, start }. `start` er processens starttid som Windows FILETIME (100 ns-enheder),
// samme enhed som Claude Codes `procStart` i sessionsfilen. Hentes én gang pr. kørsel. Uden for Windows kendes
// starttiden ikke (null) — så kan PID-genbrug ikke udelukkes, og identiteten kan ikke bekræftes.
let procCache = null;
export function processTable() {
  if (procCache) return procCache;
  const m = new Map();
  try {
    if (process.platform === "win32") {
      const ps = "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { '' }) }";
      const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30000 });
      for (const line of out.split(/\r?\n/)) {
        const [pid, ppid, start] = line.trim().split(/\s+/);
        if (/^\d+$/.test(pid ?? "") && /^\d+$/.test(ppid ?? "")) m.set(Number(pid), { ppid: Number(ppid), start: /^\d+$/.test(start ?? "") ? start : null });
      }
    } else {
      const out = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      for (const line of out.split("\n")) {
        const [pid, ppid] = line.trim().split(/\s+/);
        if (/^\d+$/.test(pid ?? "") && /^\d+$/.test(ppid ?? "")) m.set(Number(pid), { ppid: Number(ppid), start: null });
      }
    }
  } catch { /* ukendt: tom tabel → intet kan bekræftes */ }
  procCache = m;
  return m;
}

// Samme proces? true/false, eller null når en af starttiderne er ukendt. Tolerance 1 ms (CIM afrunder til µs).
export function sameStart(a, b) {
  if (!/^\d+$/.test(String(a ?? "")) || !/^\d+$/.test(String(b ?? ""))) return null;
  const d = BigInt(a) - BigInt(b);
  return (d < 0n ? -d : d) <= 10_000n;
}
const tableStartOf = (pid) => processTable().get(pid)?.start ?? null;

// Claude Code skriver én fil pr. kørende session: ~/.claude/sessions/<pid>.json med sessionId, name, status og
// procStart. Matcher på sessions-id (ikke PID): en genstartet session har ny PID og ofte nyt navn, men samme id.
// En PID, der lever, men tilhører en ANDEN proces (starttiden passer ikke), er genbrugt: sessionen kører ikke.
export function findSession(sessionId, { env = process.env, alive = pidAlive, startOf = tableStartOf } = {}) {
  const dir = sessionsDirOf(env);
  if (!existsSync(dir)) return null;
  const found = [];
  for (const f of readdirSync(dir)) {
    if (!/^\d+\.json$/.test(f)) continue;
    let o;
    try { o = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    if (o?.sessionId !== sessionId) continue;
    const live = alive(o.pid);
    const reused = live && sameStart(o.procStart, startOf(o.pid)) === false;
    found.push({ pid: o.pid, name: o.name ?? null, status: o.status ?? null, cwd: o.cwd ?? null, updatedAt: o.updatedAt ?? null, alive: live && !reused, pidReused: reused });
  }
  // Flere filer for samme session (genstart uden oprydning): den levende og nyeste vinder; resten er forældede.
  found.sort((x, y) => Number(y.alive) - Number(x.alive) || (y.updatedAt ?? 0) - (x.updatedAt ?? 0));
  return found.length ? { ...found[0], stalePids: found.slice(1).map((x) => x.pid) } : null;
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// Terminalens shell = forælderprocessen til claude-processen (i VS Code: den PID, der står i terminalfanens tooltip).
// En forælder, der er startet EFTER barnet, er en genbrugt PID og tæller ikke.
export function parentPid(pid, table = processTable()) {
  const me = table.get(Number(pid));
  const parent = me ? table.get(me.ppid) : null;
  if (!me || !parent || me.ppid === Number(pid)) return null;
  if (me.start && parent.start && BigInt(parent.start) > BigInt(me.start)) return null;
  return me.ppid;
}

// Hvilken Claude Code-session kører DENNE proces i? Går op gennem forælderprocesserne til den første, der har en
// sessionsfil, og kræver at filens procStart passer til processens starttid (ingen PID-genbrug). Den session skal
// være den, CLAUDE_CODE_SESSION_ID påstår. Det hæver barren fra "sæt en miljøvariabel" til "forfalsk Claude Codes
// egen sessionsfil" — men det er IKKE en sikkerhedsgrænse: samme Windows-bruger kan skrive den fil.
export function verifyIdentity({ env = process.env, table = processTable(), selfPid = process.pid } = {}) {
  const claimed = env.CLAUDE_CODE_SESSION_ID;
  if (!claimed) return { ok: false, reason: "intet CLAUDE_CODE_SESSION_ID — kør fra en Claude Code-session" };
  const dir = sessionsDirOf(env);
  const files = new Map();
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      try { const o = JSON.parse(readFileSync(join(dir, f), "utf8")); if (Number.isInteger(o?.pid)) files.set(o.pid, o); } catch { /* ulæselig: ignoreres */ }
    }
  }
  let pid = selfPid;
  for (let i = 0; i < 64 && table.has(pid); i++) {
    const f = files.get(pid);
    if (f) {
      if (sameStart(f.procStart, table.get(pid).start) !== true) return { ok: false, reason: `sessionsfilen for PID ${pid} passer ikke til processens starttid (genbrugt PID eller ukendt starttid)` };
      if (f.sessionId !== claimed) return { ok: false, impersonation: true, reason: `processen kører i session ${f.sessionId}, ikke i ${claimed} — en agent kan ikke optræde som en anden session` };
      return { ok: true, session: claimed, pid };
    }
    const next = parentPid(pid, table);
    if (next === null) break;
    pid = next;
  }
  return { ok: false, reason: "ingen Claude Code-session blandt processens forfædre — identiteten kan ikke bekræftes" };
}

// Hvem ejer branchen, og hvor er den session nu? Ændrer intet.
export function whois(dirs, branch, { env = process.env, alive = pidAlive, startOf = tableStartOf, parentOf = (pid) => parentPid(pid), now = Date.now(), staleHours = DEFAULT_STALE_HOURS } = {}) {
  const loc = locate(dirs, branch);
  if (loc.conflict) return { code: EXIT.CONFLICT, text: `KONFLIKT: ${branch} har to ejere — ny placering: ${loc.shared.session}, gammel placering: ${loc.legacy.session}. Stop; Christopher afklarer.` };
  if (!loc.claim) return { code: EXIT.UNCLAIMED, text: `${branch}: ingen lås` };
  const c = loc.claim;
  const s = findSession(c.session, { env, alive, startOf });
  const lines = [describe(c, { now, staleHours })];
  if (!s) {
    lines.push(`Ejersessionen ${c.session} kører ikke (ingen sessionsfil). Låsen er bevaret; den frigives kun af ejeren eller af Christopher efter afklaring.`);
    return { code: EXIT.OK, text: lines.join("\n"), owner: { session: c.session, running: false } };
  }
  const terminal = s.alive ? parentOf(s.pid) : null;
  const gone = s.pidReused ? " (PID GENBRUGT af en anden proces — sessionen kører ikke)" : " (PROCES VÆK — forældet sessionsfil)";
  lines.push(`Ejer nu: ${s.name ?? "(uden navn)"} · session ${c.session} · PID ${s.pid}${s.alive ? "" : gone} · status ${s.status ?? "ukendt"}` +
    (terminal ? ` · terminalens shell-PID ${terminal} (VS Code: hold musen over terminalfanen)` : ""));
  if (s.stalePids.length) lines.push(`Forældede sessionsfiler for samme session (genstart): PID ${s.stalePids.join(", ")}`);
  if (c.sessionName && s.name && c.sessionName !== s.name) lines.push(`Navnet er skiftet siden låsen blev taget: ${c.sessionName} → ${s.name}`);
  return { code: EXIT.OK, text: lines.join("\n"), owner: { session: c.session, running: s.alive, pid: s.pid, name: s.name, terminal } };
}

export class UsageError extends Error {}
// En låsefil, der ikke kan læses som en gyldig lås. Fejler altid lukket: ingen kan skrive på branchen,
// før et menneske har set på filen.
export class BrokenClaimError extends Error {
  constructor(file, why) { super(`ØDELAGT låsefil ${file} (${why}) — ret eller slet den manuelt efter afklaring; den overskrives aldrig automatisk`); this.file = file; }
}

// "ci/run-triage" → "ci__run-triage.json". Afviser navne, der kunne pege uden for mappen.
export function claimFile(dir, branch) {
  if (typeof branch !== "string" || !/^[A-Za-z0-9._\/-]+$/.test(branch) || branch.includes("..")) {
    throw new UsageError(`ugyldigt branchnavn: ${JSON.stringify(branch)}`);
  }
  return join(dir, branch.replaceAll("/", "__") + ".json");
}

function parseClaim(file, text, branch) {
  if (text.trim() === "") throw new BrokenClaimError(file, "tom fil");
  let c;
  try { c = JSON.parse(text); } catch { throw new BrokenClaimError(file, "ikke gyldig JSON"); }
  if (!c || typeof c !== "object" || typeof c.branch !== "string" || typeof c.session !== "string" || !c.session) {
    throw new BrokenClaimError(file, "mangler branch eller session");
  }
  if (branch !== undefined && c.branch !== branch) throw new BrokenClaimError(file, `branch ${JSON.stringify(c.branch)} ≠ ${JSON.stringify(branch)}`);
  return c;
}

export function readClaim(dir, branch) {
  const f = claimFile(dir, branch);
  if (!existsSync(f)) return null;
  return parseClaim(f, readFileSync(f, "utf8"), branch);
}

export function ageHours(claim, now = Date.now()) {
  const t = Date.parse(claim.lastActivity ?? claim.createdAt);
  return Number.isFinite(t) ? (now - t) / 3_600_000 : Infinity;
}

export function describe(claim, { now = Date.now(), staleHours = DEFAULT_STALE_HOURS, uptime: up = machineUptime() } = {}) {
  if (claim.broken) return `${claim.file}: ${claim.error}`;
  const h = ageHours(claim, now);
  const stale = h > staleHours;
  let win = "";
  if (isWindowBranch(claim.branch)) {
    const w = windowState(claim, { now, uptime: up });
    win = w.valid
      ? `, vindue åbnet ${claim.windowOpenedAt}, udløber ${claim.windowExpiresAt} (${w.minutesLeft} min tilbage)`
      : `, VINDUE ${w.expired ? `UDLØBET ${claim.windowExpiresAt}` : `UGYLDIGT (${w.reason})`} — ingen mergeautorisation; frigiv og reservér på ny`;
  }
  const ws = writerState(claim);
  const sha12 = (w) => String(w?.sha256 ?? "ukendt").slice(0, 12);
  win += ws.state === "ok" ? `, skrevet af denne claim.mjs (${sha12(ws.writer)})`
    : ws.state === "anden-version" ? `, SKREVET AF EN ANDEN claim.mjs (${sha12(ws.writer)} fra ${ws.writer.path ?? "ukendt sti"}; denne er ${sha12(writerIdentity())})`
    : ws.state === "seneste-skrivning-uden-stempel" ? `, SENESTE SKRIVNING UDEN VERSIONSSTEMPEL (en ældre claim.mjs; sidste stempel ${sha12(ws.writer)} ved ${ws.writer.at})`
    : ", uden versionsstempel (skrevet af en ældre claim.mjs)";
  return `${claim.branch}: ejet af session ${claim.session} (opgave ${claim.task ?? "—"}, worktree ${claim.worktree ?? "—"}` +
    `${claim.pr ? `, PR #${claim.pr}` : ""}), seneste aktivitet ${claim.lastActivity} (${h.toFixed(1)} t siden)` +
    `, verificeret remote ${claim.verifiedRemote ?? "INGEN"}` + win +
    (stale ? ` — FORÆLDET (> ${staleHours} t): afklar med ejeren eller Christopher; overtages ikke automatisk` : "");
}

// Mergevinduets tilstand ud fra låsens EGNE felter. Fejler lukket: et manglende, ulæseligt eller selvmodsigende
// tidsrum er ugyldigt, aldrig "uden udløb". Ændrer intet.
export function windowState(claim, { now = Date.now(), uptime: up = machineUptime() } = {}) {
  const bad = (reason) => ({ valid: false, expired: false, reason });
  if (!claim || !isWindowBranch(claim.branch)) return bad("ikke et mergevindue");
  const opened = Date.parse(claim.windowOpenedAt ?? "");
  const expires = Date.parse(claim.windowExpiresAt ?? "");
  if (!Number.isFinite(opened) || !Number.isFinite(expires)) return bad("intet registreret åbnings- og udløbstidspunkt (lås fra før tidsgrænsen)");
  if (expires <= opened) return bad("udløbet ligger ikke efter åbningen");
  if (expires - opened > WINDOW_MAX_MINUTES * 60_000) return bad(`tidsrummet er længere end ${WINDOW_MAX_MINUTES} min`);
  // windowPr skrives kun ved oprettelsen. Ældre versioner af værktøjet kan ændre `pr` (claim/heartbeat --pr) uden
  // at kende vinduet; en sådan ændring gør vinduet ugyldigt i stedet for at flytte autorisationen til en anden PR.
  if (!/^[1-9][0-9]{0,6}$/.test(String(claim.windowPr ?? ""))) return bad("intet registreret PR-nummer for vinduet (lås fra før tidsgrænsen)");
  if (String(claim.pr ?? "") !== String(claim.windowPr)) return bad(`PR-feltet er ændret efter reservationen (reserveret til #${claim.windowPr}, nu #${claim.pr ?? "—"})`);
  // Monoton tid (se WINDOW_CLOCK_TOLERANCE_MS). Udløbet afgøres af den monotone tid; vægurets tid kan aldrig
  // forlænge vinduet, kun gøre det ugyldigt eller udløbe det tidligere.
  const upOpen = claim.windowUptimeAtOpen;
  if (typeof upOpen !== "number" || !Number.isFinite(upOpen) || upOpen < 0) return bad("ingen monoton åbningstid registreret (lås fra før den monotone kontrol)");
  if (typeof up !== "number" || !Number.isFinite(up) || up < 0) return bad("maskinens monotone oppetid kan ikke læses");
  const mono = (up - upOpen) * 1000;
  if (mono < 0) return bad("maskinen er genstartet siden reservationen (oppetiden er mindre end ved åbningen)");
  const duration = expires - opened;
  if (mono >= duration) return { valid: false, expired: true, reason: `udløbet efter ${Math.floor(duration / 60_000)} min monoton tid (vægur: ${claim.windowExpiresAt})` };
  const wall = now - opened;
  if (Math.abs(wall - mono) > WINDOW_CLOCK_TOLERANCE_MS) {
    return bad(`systemuret er stillet ${wall < mono ? "tilbage" : "frem"} siden reservationen (vægur ${Math.round(wall / 60_000)} min, monoton tid ${Math.round(mono / 60_000)} min)`);
  }
  if (now >= expires) return { valid: false, expired: true, reason: `udløbet ${claim.windowExpiresAt}` };
  return { valid: true, expired: false, minutesLeft: Math.floor((duration - mono) / 60_000) };
}

// Mergeværktøjets kontrol: er der et GYLDIGT vindue for netop denne PR? Kræver ingen session (ejeren kører
// mergeværktøjet uden for Claude Code) og skriver intet.
export function windowCheck(dirs, { branch, pr }, { now = Date.now(), uptime: up = machineUptime() } = {}) {
  if (!isWindowBranch(branch)) return { code: EXIT.WINDOW_INVALID, reason: `${branch} er ikke et mergevindue (merge-window/<base>)` };
  if (!/^[1-9][0-9]{0,6}$/.test(String(pr ?? ""))) return { code: EXIT.USAGE, reason: "--pr skal være et positivt heltal" };
  const loc = locate(dirs, branch);
  if (loc.conflict) return { code: EXIT.CONFLICT, reason: `KONFLIKT: to ejere (${loc.shared.session} / ${loc.legacy.session})` };
  if (!loc.claim) return { code: EXIT.UNCLAIMED, reason: `${branch}: intet mergevindue er reserveret` };
  const c = loc.claim;
  const w = windowState(c, { now, uptime: up });
  if (w.expired) return { code: EXIT.WINDOW_EXPIRED, claim: c, reason: `mergevinduet ${w.reason} — ikke gyldigt som mergeautorisation` };
  if (!w.valid) return { code: EXIT.WINDOW_INVALID, claim: c, reason: `mergevinduet er ugyldigt: ${w.reason}` };
  if (String(c.windowPr) !== String(pr)) return { code: EXIT.WINDOW_INVALID, claim: c, reason: `mergevinduet er reserveret til PR #${c.windowPr}, ikke #${pr}` };
  return { code: EXIT.OK, claim: c, reason: `gyldigt mergevindue for PR #${pr}: åbnet ${c.windowOpenedAt}, udløber ${c.windowExpiresAt} (${w.minutesLeft} min tilbage)` };
}

const tmpName = (file) => `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;

// Opdatering af en EKSISTERENDE lås: skriv hele indholdet til en midlertidig fil og omdøb den. En læser ser
// enten den gamle eller den nye fil, aldrig en halv.
// Windows: rename fejler med EPERM/EACCES/EBUSY, mens en læser (check, whois, window-check — uden mutex) har målfilen
// åben et øjeblik. Kort, begrænset genforsøg; lykkes det ikke, fejler operationen synligt, og den midlertidige fil
// fjernes (låsen er uændret).
function replaceClaim(file, obj) {
  const tmp = tmpName(file);
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n", "utf8");
  for (let i = 0; ; i++) {
    try { renameSync(tmp, file); return; } catch (e) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(e.code) || i >= 40) { try { unlinkSync(tmp); } catch { /* væk */ } throw e; }
      pause(25);
    }
  }
}

const FIELDS = ["task", "purpose", "worktree", "pr", "status", "next", "blockedBy", "needsApproval", "tests", "sessionName"];

// ── Fælles serialisering af alle skrivende låseoperationer ───────────────────────────────────────────────────
// claim, heartbeat, release, verify og after-push på samme branch kører én ad gangen på hele maskinen: hver tager
// først mutex-filen "<lås>.mutex", som oprettes eksklusivt (O_CREAT|O_EXCL — atomisk på tværs af processer) og
// fjernes igen bagefter. Inden for mutexen er "læs → kontrollér → skriv/slet" ét skridt for alle operationer i
// denne version: en frigivelse kan ikke slette en reservation, der er oprettet imens, og et heartbeat kan ikke
// overskrive en nyere reservation. Låsestien fremstår aldrig ledig, mens en lås findes (release sletter direkte,
// uden midlertidig omdøbning). Læsere (check, whois, list, window-check) tager ingen mutex: skrivninger er atomiske
// (link/rename). Fejler lukket: er mutexen optaget længere end timeoutMs, stopper operationen med LOCK_BUSY og
// skriver intet. En mutex efterladt af et nedbrud overtages ALDRIG automatisk; den fjernes manuelt efter afklaring
// (fejlteksten viser holderen). Ældre versioner af claim.mjs kender ikke mutexen — se overgangsproceduren.
export const MUTEX_TIMEOUT_MS = 3000;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const mutexFile = (dir, branch) => `${claimFile(dir, branch)}.mutex`;

export function serialize(dir, branch, fn, { timeoutMs = MUTEX_TIMEOUT_MS, inside, holder = "" } = {}) {
  mkdirSync(dir, { recursive: true });
  const m = mutexFile(dir, branch);
  const start = Date.now();
  let fd = null;
  for (;;) {
    try { fd = openSync(m, "wx"); break; } catch (e) {
      // Windows: en mutex, der netop er ved at blive slettet ("delete pending"), giver EPERM/EACCES/EBUSY i stedet
      // for EEXIST — den er stadig optaget.
      if (!["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
      if (Date.now() - start >= timeoutMs) {
        let who = "ukendt";
        try { who = readFileSync(m, "utf8").trim() || "tom fil"; } catch { /* forsvundet imens */ }
        return { code: EXIT.LOCK_BUSY, claim: null,
          reason: `låseoperationen på ${branch} er optaget (${m}: ${who}) — intet ændret; prøv igen om lidt. Ligger filen tilbage efter et nedbrud, fjernes den manuelt efter afklaring` };
      }
      pause(25);
    }
  }
  try {
    try { writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), holder })); } finally { closeSync(fd); }
    if (inside) inside();
    return fn();
  } finally {
    try { unlinkSync(m); } catch { /* allerede væk */ }
  }
}

// Opretter låsen atomisk MED indhold: den midlertidige fil skrives færdig og linkes derefter til det
// endelige navn (link fejler med EEXIST, hvis låsen findes). Et nedbrud før linket efterlader kun en .tmp-fil
// — aldrig en tom lås. Findes låsen: samme session = fornyelse, anden session = afvisning.
// Mergevinduer: åbning = oprettelsen, udløb = åbning + windowMinutes (standard og maksimum WINDOW_MAX_MINUTES).
// Tidspunkterne, den monotone åbningstid og windowPr skrives kun her, ved oprettelsen; en fornyet claim eller et
// heartbeat rører dem aldrig.
export function windowMinutesOf(branch, value) {
  if (!isWindowBranch(branch)) {
    if (value !== undefined) throw new UsageError("--window-minutes gælder kun mergevinduer (merge-window/<base>)");
    return null;
  }
  if (value === undefined) return WINDOW_MAX_MINUTES;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > WINDOW_MAX_MINUTES) throw new UsageError(`--window-minutes skal være et heltal fra 1 til ${WINDOW_MAX_MINUTES}; observeret ${JSON.stringify(value)}`);
  return n;
}

export function claim(dir, { branch, session, windowMinutes, ...rest }, { now = Date.now(), uptime: up = machineUptime(), mutex } = {}) {
  if (!session) throw new UsageError("--session mangler");
  const minutes = windowMinutesOf(branch, windowMinutes);
  if (isWindowBranch(branch) && !/^[1-9][0-9]{0,6}$/.test(String(rest.pr ?? ""))) throw new UsageError("et mergevindue kræver --pr <nummer>");
  if (minutes !== null && (typeof up !== "number" || !Number.isFinite(up) || up < 0)) throw new UsageError("maskinens monotone oppetid kan ikke læses — mergevinduet reserveres ikke");
  const f = claimFile(dir, branch);
  return serialize(dir, branch, () => {
    const stamp = new Date(now).toISOString();
    const fresh = { schema: SCHEMA, branch, session, createdAt: stamp, lastActivity: stamp, writer: stampOf(stamp) };
    for (const k of FIELDS) if (rest[k] !== undefined) fresh[k] = rest[k];
    if (minutes !== null) {
      fresh.pr = String(rest.pr);
      fresh.windowPr = String(rest.pr);
      fresh.windowOpenedAt = stamp;
      fresh.windowExpiresAt = new Date(now + minutes * 60_000).toISOString();
      fresh.windowUptimeAtOpen = up;
    }
    const tmp = tmpName(f);
    writeFileSync(tmp, JSON.stringify(fresh, null, 2) + "\n", "utf8");
    try {
      linkSync(tmp, f);
      return { code: EXIT.OK, claim: fresh, created: true };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    } finally {
      try { unlinkSync(tmp); } catch { /* allerede væk */ }
    }
    const existing = readClaim(dir, branch);
    if (existing.session !== session) return { code: EXIT.OWNED_BY_OTHER, claim: existing };
    if (isWindowBranch(branch)) {
      // Samme session: tidsrummet bevares. Et udløbet eller ugyldigt vindue fornyes ikke — det frigives og
      // reserveres på ny, så åbningen altid er et eksplicit, nyt tidspunkt. En anden PR kræver også en ny reservation.
      const w = windowState(existing, { now, uptime: up });
      if (!w.valid) return { code: w.expired ? EXIT.WINDOW_EXPIRED : EXIT.WINDOW_INVALID, claim: existing };
      if (String(existing.windowPr) !== String(rest.pr)) return { code: EXIT.WINDOW_INVALID, claim: existing };
    }
    return update(dir, f, existing, rest, now);
  }, { ...mutex, holder: `claim ${session}` });
}

// Skriver en ny version af en lås, men kun hvis det stadig er PRÆCIS den lås, kalderen har læst (samme session og
// samme createdAt). Kaldes inden for serialize(); en ældre claim.mjs uden mutex kan stadig skrive imellem — så
// opdages en udskiftning her (LOCK_REPLACED), en ny ejer (OWNED_BY_OTHER) eller en forsvundet lås (UNCLAIMED).
export function update(dir, file, current, fields, now, extra = {}) {
  const iso = new Date(now).toISOString();
  const next = { ...current, ...extra, lastActivity: iso, writer: stampOf(iso) };
  for (const k of FIELDS) if (fields[k] !== undefined) next[k] = fields[k];
  const again = readClaim(dir, current.branch);
  if (!again || again.session !== current.session) {
    return { code: again ? EXIT.OWNED_BY_OTHER : EXIT.UNCLAIMED, claim: again };
  }
  if (again.createdAt !== current.createdAt) {
    return { code: EXIT.LOCK_REPLACED, claim: again, reason: "låsen er udskiftet med en nyere reservation siden den blev læst — intet skrevet" };
  }
  replaceClaim(file, next);
  return { code: EXIT.OK, claim: next, created: false };
}

export function check(dir, { branch, session }) {
  const c = readClaim(dir, branch);
  if (!c) return { code: EXIT.UNCLAIMED, claim: null };
  return { code: c.session === session ? EXIT.OK : EXIT.OWNED_BY_OTHER, claim: c };
}

export function heartbeat(dir, { branch, session, ...rest }, { now = Date.now(), mutex } = {}) {
  return serialize(dir, branch, () => {
    const r = check(dir, { branch, session });
    if (r.code !== EXIT.OK) return r;
    // Et heartbeat på et mergevindue forlænger aldrig udløbet (update rører ikke window-felterne) og kan ikke
    // flytte vinduet til en anden PR.
    if (isWindowBranch(branch) && rest.pr !== undefined && String(rest.pr) !== String(r.claim.windowPr ?? r.claim.pr ?? "")) {
      return { code: EXIT.WINDOW_INVALID, claim: r.claim };
    }
    return update(dir, claimFile(dir, branch), r.claim, rest, now);
  }, { ...mutex, holder: `heartbeat ${session}` });
}

// Frigivelse: kontrol og sletning sker inden for mutexen, så det er den lås, der netop er kontrolleret, der
// slettes — aldrig en reservation, som en anden operation i denne version har lagt imellem. Ingen midlertidig
// omdøbning: låsestien fremstår ikke ledig undervejs. `expectCreatedAt` (valgfri) sletter kun netop den reservation.
export function release(dir, { branch, session, expectCreatedAt }, { mutex } = {}) {
  return serialize(dir, branch, () => {
    const r = check(dir, { branch, session });
    if (r.code !== EXIT.OK) return r;
    if (expectCreatedAt !== undefined && r.claim.createdAt !== expectCreatedAt) {
      return { code: EXIT.LOCK_REPLACED, claim: r.claim, reason: `låsen er en anden reservation (oprettet ${r.claim.createdAt}, forventet ${expectCreatedAt}) — intet slettet` };
    }
    unlinkSync(claimFile(dir, branch));
    return { code: EXIT.OK, claim: r.claim };
  }, { ...mutex, holder: `release ${session}` });
}

// Alle låse. En ødelagt fil ødelægger ikke oversigten: den vises som { broken: true, file, error }.
export function list(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => {
    const file = join(dir, f);
    try { return parseClaim(file, readFileSync(file, "utf8")); } catch (e) {
      return { broken: true, file, error: e instanceof BrokenClaimError ? e.message : `ØDELAGT låsefil ${file} (${e.message})` };
    }
  });
}

// Overgang fra gamle låse (V6): en gammel lås i DENNE klons .git er usynlig for andre kloner. `migrate-legacy`
// KOPIERER hver gammel lås til den fælles mappe med SAMME ejer, så andre kloner ser den. Der slettes, flyttes og
// overtages intet: den gamle fil bliver liggende, en eksisterende fælles lås overskrives aldrig (atomisk
// oprettelse), og en fælles lås med en anden ejer rapporteres som KONFLIKT. Gamle låse i kloner, hvor ingen kører
// kommandoen, kan værktøjet ikke se — det er dokumenteret.
export function migrateLegacy(dirs, { now = Date.now() } = {}) {
  if (!dirs.legacy) return [];
  const out = [];
  for (const c of list(dirs.legacy)) {
    if (c.broken) { out.push({ file: c.file, status: "ødelagt", detail: c.error }); continue; }
    try {
      const shared = readClaim(dirs.shared, c.branch);
      if (shared) { out.push({ branch: c.branch, status: shared.session === c.session ? "findes allerede" : "KONFLIKT", detail: `fælles: ${shared.session}, gammel: ${c.session}` }); continue; }
      mkdirSync(dirs.shared, { recursive: true });
      const f = claimFile(dirs.shared, c.branch);
      const copy = { ...c, mirroredFrom: claimFile(dirs.legacy, c.branch), mirroredAt: new Date(now).toISOString() };
      const tmp = tmpName(f);
      writeFileSync(tmp, JSON.stringify(copy, null, 2) + "\n", "utf8");
      try { linkSync(tmp, f); out.push({ branch: c.branch, status: "kopieret", detail: `ejer ${c.session}` }); }
      catch (e) {
        if (e.code !== "EEXIST") throw e;
        const now2 = readClaim(dirs.shared, c.branch);
        out.push({ branch: c.branch, status: now2?.session === c.session ? "findes allerede" : "KONFLIKT", detail: `fælles: ${now2?.session}, gammel: ${c.session}` });
      } finally { try { unlinkSync(tmp); } catch { /* væk */ } }
    } catch (e) {
      out.push({ branch: c.branch, status: "ødelagt", detail: e.message });
    }
  }
  return out;
}

export function remoteHead({ cwd, branch, remote = "origin", run = git }) {
  const line = run(["ls-remote", remote, `refs/heads/${branch}`], cwd);
  const sha = line ? line.split(/\s+/)[0] : null;
  if (sha !== null && !SHA.test(sha)) throw new Error(`uventet svar fra git ls-remote: ${JSON.stringify(line.slice(0, 80))}`);
  return sha ?? ABSENT;
}

// Agenten har hentet og gennemgået remote-HEAD (eller konstateret, at branchen ikke findes) og registrerer
// den SHA, den har set. Det er en bevidst handling: en ny fremmed commit kræver et nyt `verify`.
export function verify(dir, { cwd, branch, session, remote = "origin", run = git }, { now = Date.now() } = {}) {
  const r = check(dir, { branch, session });
  if (r.code !== EXIT.OK) return r;
  const seen = remoteHead({ cwd, branch, remote, run });
  // Netværkskaldet ligger uden for mutexen; skrivningen inden for den (update afviser en udskiftet lås).
  const w = serialize(dir, branch, () => update(dir, claimFile(dir, branch), r.claim, {}, now, { verifiedRemote: seen }), { holder: `verify ${session}` });
  return { ...w, remoteSha: seen };
}

// Migrationsversioner (fjerde krav i push-check). Samme regel og samme kode som tools/ci/migration-versions.mjs:
// de migrationer, HEAD tilføjer i forhold til <remote>/main, må ikke dele version med en anden fil i træet eller
// på en hentet origin-branch. En branch uden supabase/migrations, eller uden tilføjede migrationer, læser ingen
// refs. En git-fejl eller en ulæselig ref er MIGRATION_ERROR (fejler lukket). Et øjebliksbillede af hentede refs,
// IKKE en reservation: to sessioner, der vælger samme version, før nogen har pushet, ser ikke hinanden.
export function migrationGate({ cwd, branch, remote = "origin", run = git }) {
  const r = checkBranch({ base: `${remote}/main`, head: "HEAD", self: branch, run: (args) => run(args, cwd), skipWithoutMigrations: true });
  if (r.code === 0) return null;
  const detail = describeCheck(r).join(" · ");
  if (r.code === 1) return { code: EXIT.MIGRATION_COLLISION, migrations: r, reason: `migrationskollision — vælg en ubrugt version og omdøb: ${detail}` };
  return { code: EXIT.MIGRATION_ERROR, migrations: r, reason: `migrationskontrollen kunne ikke gennemføres (${r.summary}) — hent (git fetch --prune ${remote}) og prøv igen; intet push: ${detail}` };
}

// Lige før push. Fire krav, alle skal holde:
//   1) ejerskab;  2) en verificeret remote-SHA findes, og remote er PRÆCIS den nu (ikke blot en forfader:
//   en tilbagerulning eller en fremmed commit, som agenten har trukket ind lokalt, ændrer remote-HEAD og
//   stoppes her);  3) den verificerede SHA er indeholdt i HEAD, så en almindelig push er en fast-forward;
//   4) migrationsversionerne er unikke (migrationGate) — også for en ny branch.
export function pushCheck(dir, { cwd, branch, session, remote = "origin", run = git }) {
  const own = check(dir, { branch, session });
  if (own.code !== EXIT.OK) return { ...own, reason: own.claim ? "ejet af en anden session" : "ingen lås" };
  const verified = own.claim.verifiedRemote;
  if (!verified) return { code: EXIT.NOT_VERIFIED, reason: "ingen verificeret remote-SHA i låsen — hent, gennemgå og kør `verify` først" };
  const now = remoteHead({ cwd, branch, remote, run });
  const head = run(["rev-parse", "HEAD"], cwd);
  if (now !== verified) {
    return { code: EXIT.REMOTE_MOVED, remoteSha: now, head,
      reason: `remote er ${now}, verificeret var ${verified} — en anden har pushet eller rullet tilbage; stop, gennemgå forskellen, ingen force` };
  }
  if (now !== ABSENT && now !== head) {
    try { run(["merge-base", "--is-ancestor", now, head], cwd); } catch {
      return { code: EXIT.REMOTE_MOVED, remoteSha: now, head, reason: `verificeret remote ${now} er ikke indeholdt i HEAD ${head} — en almindelig push ville blive afvist; ingen force` };
    }
  }
  const mig = migrationGate({ cwd, branch, remote, run });
  if (mig) return { ...mig, remoteSha: now, head };
  if (now === ABSENT) return { code: EXIT.OK, remoteSha: now, head, reason: "ny branch på remote (verificeret fraværende)" };
  return { code: EXIT.OK, remoteSha: now, head, reason: "remote uændret siden verificering, fast-forward" };
}

// `git push --porcelain` skriver "<flag>\t<from>:<to>\t<gammel>..<ny>" (eller "[new branch]"). Den gamle
// værdi er SERVERENS — det eneste bevis for, hvad remote var i selve push-øjeblikket.
export function parsePorcelain(text, branch) {
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^(.)\t[^\t]*:refs\/heads\/(\S+)\t(.*)$/.exec(line);
    if (!m || m[2] !== branch) continue;
    if (m[1] === "!") return { rejected: true, summary: m[3] };
    if (m[1] === "*" || /\[new branch\]/.test(m[3])) return { old: ABSENT };
    const r = /^([0-9a-f]{7,40})\.\.\.?([0-9a-f]{7,40})/.exec(m[3]);
    if (r) return { old: r[1], forced: m[1] === "+" };
    if (m[1] === "=") return { old: "up-to-date" };
  }
  return null;
}

// Efter agentens egen `git push --porcelain` (uden force). Fanger det, et lokalt preflight ikke kan: at
// remote blev ændret MELLEM push-check og push. En almindelig push afvises af serveren, hvis den ville
// miste commits; den accepteres dog, hvis en anden har rullet branchen tilbage til en forfader af HEAD.
// Dét afsløres her — bagefter, ikke forhindret (se dokumentationen om serverhåndhævet beskyttelse).
export function afterPush(dir, { cwd, branch, session, porcelain, remote = "origin", run = git }, { now = Date.now() } = {}) {
  const own = check(dir, { branch, session });
  if (own.code !== EXIT.OK) return { ...own, reason: "ejerskab mangler" };
  const p = parsePorcelain(porcelain, branch);
  if (!p) return { code: EXIT.USAGE, reason: "fandt ingen linje for branchen i push-outputtet (brug `git push --porcelain`)" };
  if (p.rejected) return { code: EXIT.REMOTE_MOVED, reason: `push afvist af serveren: ${p.summary}` };
  if (p.forced) return { code: EXIT.PUSH_ALERT, reason: "push var en FORCE-opdatering — må aldrig ske; rapportér til ejeren" };
  const verified = own.claim.verifiedRemote;
  const head = run(["rev-parse", "HEAD"], cwd);
  if (p.old !== "up-to-date" && !(p.old === verified || (SHA.test(verified ?? "") && verified.startsWith(p.old)))) {
    return { code: EXIT.PUSH_ALERT, reason: `ALARM: serverens gamle værdi var ${p.old}, verificeret var ${verified ?? "INGEN"} — branchen blev ændret mellem kontrol og push; gennemgå historikken og rapportér` };
  }
  const nowRemote = remoteHead({ cwd, branch, remote, run });
  if (nowRemote !== head) return { code: EXIT.REMOTE_MOVED, reason: `remote er ${nowRemote}, ikke HEAD ${head} efter push` };
  const w = serialize(dir, branch, () => update(dir, claimFile(dir, branch), own.claim, {}, now, { verifiedRemote: head }), { holder: `after-push ${session}` });
  return w.code === EXIT.OK ? { ...w, reason: `push bekræftet; verificeret remote = ${head}` }
    : { ...w, reason: w.reason ?? `push bekræftet, men låsen kunne ikke opdateres (exit ${w.code}) — kør verify` };
}

const STOP = new Set(["og", "i", "på", "til", "af", "for", "med", "the", "a", "of", "to", "and", "in", "fix", "feat", "docs", "test", "ci", "chore", "ops"]);
export function words(s) {
  return new Set(String(s).toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)));
}
export function similarity(a, b) {
  const A = words(a), B = words(b);
  if (A.size === 0 || B.size === 0) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

// Mulige dubletter blandt åbne PR'er: samme branch, eller ≥ threshold af de meningsbærende ord i titel+branch.
export function findDuplicates(prs, { title = "", branch = "", threshold = 0.6 } = {}) {
  const probe = `${title} ${branch.replaceAll(/[\/_-]/g, " ")}`;
  return prs
    .map((p) => ({ ...p, score: p.headRefName === branch ? 1 : similarity(probe, `${p.title} ${String(p.headRefName).replaceAll(/[\/_-]/g, " ")}`) }))
    .filter((p) => p.score >= threshold)
    .sort((x, y) => y.score - x.score);
}

export function handover({ cwd, branch, claimInfo, run = git }) {
  const head = run(["rev-parse", "HEAD"], cwd);
  const base = run(["merge-base", "HEAD", "origin/main"], cwd);
  const files = run(["diff", "--name-status", `${base}..HEAD`], cwd);
  const dirty = run(["status", "--porcelain"], cwd);
  let remote = "";
  try { remote = run(["ls-remote", "origin", `refs/heads/${branch}`], cwd).split(/\s+/)[0] ?? ""; } catch { remote = "(ukendt)"; }
  return [
    `## Overdragelse: ${branch}`,
    "",
    `- **Ejerskab:** ${claimInfo ?? "ingen lås registreret"}`,
    `- **Sidste verificerede SHA (lokal HEAD):** ${head}`,
    `- **Remote-HEAD:** ${remote || "ikke pushet"}`,
    `- **Grundlag (merge-base med origin/main):** ${base}`,
    `- **Arbejdstræ:** ${dirty ? `${dirty.split("\n").length} ikke-committede ændringer` : "rent"} (${cwd})`,
    "",
    "### Ændrede filer mod grundlaget",
    "```",
    files || "(ingen)",
    "```",
    "",
    "### Udfyldes af den afleverende agent",
    "- **Opgave og formål:** ",
    "- **Tests (lokalt / CI / simuleret / PGlite / rigtig PostgreSQL / ikke testet):** ",
    "- **Åbne fejl:** ",
    "- **Risici:** ",
    "- **Næste sikre handling:** ",
    "- **Godkendelsesstatus (hvilke GO'er er givet, hvilke mangler):** ",
    "",
  ].join("\n");
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const o = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) throw new UsageError(`uventet argument: ${a}`);
    const k = a.slice(2);
    const v = rest[i + 1];
    if (v === undefined || v.startsWith("--")) { o[k] = true; } else { o[k] = v; i++; }
  }
  return { cmd, o };
}

const USAGE = `Brug: node tools/agents/claim.mjs <kommando> [--flag værdi]
  (--session er valgfri: harnessens CLAUDE_CODE_SESSION_ID bruges; et afvigende --session afvises)
  claim       --branch B --task ID --purpose "…" [--worktree W] [--pr N] [--status …] [--next …]
              (merge-window/<base>: --pr kræves; [--window-minutes 1-120], standard 120; udløbet forlænges aldrig)
  window-check --branch merge-window/<base> --pr N   (0 = gyldigt vindue for PR N; 3 = intet, 12 = udløbet,
              13 = ugyldigt/anden PR; kræver ingen session og skriver intet — bruges af tools/merge/merge-pr.ps1)
  check       --branch B            (0 = din, 2 = en andens, 3 = ingen lås, 6 = ødelagt, 9 = konflikt)
  heartbeat   --branch B [--status …] [--next …] [--tests …]
  verify      --branch B [--remote origin]   (registrér den remote-HEAD, du har gennemgået)
  push-check  --branch B [--remote origin]   (0 = push uden force; 5/7/9/10/11 = stop)
  after-push  --branch B --porcelain-file F  (output fra din egen git push --porcelain; 8 = ALARM)
  release     --branch B [--expect-created <createdAt>]   (kun netop den reservation; 14 = en anden; 15 = optaget)
  whois      --branch B                     (hvem ejer branchen, kører sessionen, hvilken terminal)
  migrate-legacy                             (kopiér denne klons gamle låse til den fælles mappe; sletter intet)
  list        [--stale-hours N]
  dupes       --title "…" [--branch B] [--prs-json fil]
  handover    --branch B`;

export async function main(argv = process.argv.slice(2), { env = process.env, cwd = process.cwd(), out = console.log, err = console.error, alive, parentOf, startOf } = {}) {
  let parsed;
  try { parsed = parseArgs(argv); } catch (e) { err(e.message); err(USAGE); return EXIT.USAGE; }
  const { cmd, o } = parsed;
  const staleHours = o["stale-hours"] ? Number(o["stale-hours"]) : DEFAULT_STALE_HOURS;
  const need = (...ks) => { for (const k of ks) if (!o[k] || o[k] === true) throw new UsageError(`--${k} mangler`); };
  const dirs = () => ({ shared: claimsDir({ env, cwd }), legacy: legacyClaimsDir({ env, cwd }) });
  // Find den mappe, hvor branchens lås ligger. En konflikt mellem ny og gammel placering stopper altid.
  const target = (d, branch) => {
    const loc = locate(d, branch);
    if (loc.conflict) {
      err(`${cmd}: KONFLIKT — ${branch} har to ejere: ny placering ${loc.shared.session}, gammel placering ${loc.legacy.session}. Stop; Christopher afklarer.`);
      return null;
    }
    return loc;
  };
  try {
    switch (cmd) {
      case "claim": case "check": case "heartbeat": case "release": {
        need("branch");
        if (cmd === "claim") need("task", "purpose");
        const session = resolveSession(o.session, env);
        const d = dirs();
        const loc = target(d, o.branch);
        if (!loc) return EXIT.CONFLICT;
        const args = { branch: o.branch, session, task: o.task, purpose: o.purpose, worktree: o.worktree ?? (cmd === "claim" ? cwd : undefined),
          pr: o.pr, status: o.status, next: o.next, tests: o.tests };
        if (o["window-minutes"] !== undefined && cmd !== "claim") throw new UsageError("--window-minutes gælder kun claim (et vindues udløb flyttes aldrig)");
        if (cmd === "claim" && o["window-minutes"] !== undefined) args.windowMinutes = o["window-minutes"];
        if (o["expect-created"] !== undefined) {
          if (cmd !== "release" || o["expect-created"] === true) throw new UsageError("--expect-created <createdAt> gælder kun release");
          args.expectCreatedAt = o["expect-created"];
        }
        let r;
        if (cmd === "claim") {
          // En lås i den gamle placering, der tilhører en anden, stopper — der skrives intet nyt.
          if (loc.claim && loc.claim.session !== session) r = { code: EXIT.OWNED_BY_OTHER, claim: loc.claim };
          else {
            const s = findSession(session, { env, alive: alive ?? pidAlive, startOf: startOf ?? tableStartOf });
            r = claim(d.shared, { ...args, ...(s?.name ? { sessionName: s.name } : {}) });
            if (r.code === EXIT.OK && s?.name && r.claim.sessionName !== s.name) r = serialize(d.shared, o.branch, () => update(d.shared, claimFile(d.shared, o.branch), r.claim, {}, Date.now(), { sessionName: s.name }), { holder: `claim ${session}` });
          }
        } else if (cmd === "release") {
          r = release(loc.dir, args);
          // En gammel lås fra samme session frigives også; en andens røres ikke.
          if (r.code === EXIT.OK && d.legacy && loc.dir !== d.legacy) {
            const old = readClaim(d.legacy, o.branch);
            if (old && old.session === session) release(d.legacy, args);
          }
        } else {
          r = cmd === "check" ? check(loc.dir, args) : heartbeat(loc.dir, args);
        }
        if (r.code === EXIT.OK) out(`${cmd}: ok — ${describe(r.claim, { staleHours })}`);
        else if (r.reason) err(`${cmd}: STOP — ${r.reason}${r.claim ? ` · ${describe(r.claim, { staleHours })}` : ""}`);
        else if (r.code === EXIT.UNCLAIMED) err(`${cmd}: ingen lås på ${o.branch} — kør 'claim' før du skriver`);
        else if (r.code === EXIT.WINDOW_EXPIRED || r.code === EXIT.WINDOW_INVALID) {
          err(`${cmd}: STOP — ${describe(r.claim, { staleHours })}` +
            (r.code === EXIT.WINDOW_INVALID && cmd !== "release" ? ` (vinduet er reserveret til PR #${r.claim.pr ?? "—"}; en anden PR kræver frigivelse og ny reservation)` : ""));
        }
        else err(`${cmd}: STOP — ${describe(r.claim, { staleHours })}`);
        return r.code;
      }
      case "window-check": {
        need("branch", "pr");
        const r = windowCheck(dirs(), { branch: o.branch, pr: o.pr });
        (r.code === EXIT.OK ? out : err)(`window-check: ${r.code === EXIT.OK ? "ok" : "STOP"} — ${r.reason}`);
        return r.code;
      }
      case "verify": case "push-check": case "after-push": {
        need("branch");
        if (cmd === "after-push") need("porcelain-file");
        const session = resolveSession(o.session, env);
        const loc = target(dirs(), o.branch);
        if (!loc) return EXIT.CONFLICT;
        const base = { cwd, branch: o.branch, session, remote: o.remote ?? "origin" };
        if (cmd === "verify") {
          const r = verify(loc.dir, base);
          if (r.code === EXIT.OK) out(`verify: ok — verificeret remote ${r.remoteSha}`);
          else err(r.claim ? `verify: STOP — ${describe(r.claim, { staleHours })}` : `verify: ingen lås på ${o.branch}`);
          return r.code;
        }
        const r = cmd === "push-check" ? pushCheck(loc.dir, base) : afterPush(loc.dir, { ...base, porcelain: readFileSync(o["porcelain-file"], "utf8") });
        (r.code === EXIT.OK ? out : err)(`${cmd}: ${r.code === EXIT.OK ? "ok" : "STOP"} — ${r.reason}`);
        return r.code;
      }
      case "whois": {
        need("branch");
        const r = whois(dirs(), o.branch, { env, alive: alive ?? pidAlive, startOf: startOf ?? tableStartOf, parentOf: parentOf ?? ((pid) => parentPid(pid)), staleHours });
        (r.code === EXIT.OK ? out : err)(r.text);
        return r.code;
      }
      case "migrate-legacy": {
        const res = migrateLegacy(dirs());
        if (res.length === 0) out("migrate-legacy: ingen gamle låse i denne klon");
        for (const x of res) (x.status === "kopieret" || x.status === "findes allerede" ? out : err)(`migrate-legacy: ${x.branch ?? x.file}: ${x.status} — ${x.detail}`);
        if (res.some((x) => x.status === "KONFLIKT")) return EXIT.CONFLICT;
        return res.some((x) => x.status === "ødelagt") ? EXIT.BROKEN : EXIT.OK;
      }
      case "list": {
        const d = dirs();
        const all = [...list(d.shared), ...(d.legacy ? list(d.legacy).map((c) => (c.broken ? c : { ...c, legacy: true })) : [])];
        if (all.length === 0) out("ingen låse");
        for (const c of all) (c.broken ? err : out)(`${c.legacy ? "[gammel placering] " : ""}${describe(c, { staleHours })}`);
        return all.some((c) => c.broken) ? EXIT.BROKEN : EXIT.OK;
      }
      case "dupes": {
        need("title");
        const prs = o["prs-json"]
          ? JSON.parse(readFileSync(o["prs-json"], "utf8"))
          : JSON.parse(execFileSync("gh", ["pr", "list", "--state", "open", "--limit", "300", "--json", "number,title,headRefName"], { cwd, encoding: "utf8" }));
        const hits = findDuplicates(prs, { title: o.title, branch: typeof o.branch === "string" ? o.branch : "" });
        if (hits.length === 0) { out("dupes: ingen sandsynlige dubletter blandt åbne PR'er"); return EXIT.OK; }
        err("dupes: STOP — mulige dubletter (luk eller overtag dem ikke; rapportér):");
        for (const h of hits) err(`  #${h.number} ${h.headRefName} — ${h.title} (lighed ${h.score.toFixed(2)})`);
        return EXIT.DUPLICATE;
      }
      case "handover": {
        need("branch");
        let info = null;
        try {
          const loc = locate(dirs(), o.branch);
          info = loc.conflict ? `KONFLIKT: ${loc.shared.session} / ${loc.legacy.session}` : loc.claim ? describe(loc.claim, { staleHours }) : null;
        } catch (e) { info = e.message; }
        out(handover({ cwd, branch: o.branch, claimInfo: info }));
        return EXIT.OK;
      }
      default:
        err(USAGE);
        return EXIT.USAGE;
    }
  } catch (e) {
    if (e instanceof BrokenClaimError) { err(`${cmd}: STOP — ${e.message}`); return EXIT.BROKEN; }
    err(e instanceof UsageError ? e.message : `fejl: ${e.message}`);
    if (e instanceof UsageError) err(USAGE);
    return EXIT.USAGE;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), { env: productionEnv(process.env, console.error) });
}
