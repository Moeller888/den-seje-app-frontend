// Reserves the next free D-number by creating the annotated tag `d-number/D-NNN` on origin.
//
// ATOMIC: GitHub refuses to create a tag that already exists (a push without --force), so two
// terminals racing for the same number cannot both win — the loser fetches again and tries the next
// number. Nothing is ever overwritten, force-pushed or deleted on the remote.
//
// The candidate is one above the highest number known from: the remote reservation tags, the legacy
// table and the decision files on origin/main.
//
//   node tools/decisions/reserve.mjs --owner <terminal> --task "<short task>" [--dry-run]
//   node tools/decisions/reserve.mjs --help
//
// ARGUMENTS ARE STRICT (T5): exactly --owner <v>, --task <v>, --dry-run and --help, each at most once, values as
// the next argument. Anything else — a typo (--dryrun, --dry_run, -n), an inline value (--dry-run=1, --owner=x), a
// missing or flag-like value (--task --dry-run), a positional argument, `--`, a duplicate — is a usage error that
// is reported BEFORE any git command runs. A malformed command line can therefore never fall through to a reservation.
//
// Exit codes: 0 reserved / dry-run / --help · 1 git or network error · 64 usage error (no git command was run).
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseLegacyRows, fmt, LEGACY_FILE, DECISIONS_DIR } from "./register.mjs";

export const TAG_PREFIX = "d-number/";
const TAG = /^refs\/tags\/d-number\/D-(\d{3,})$/;

export function defaultGit(args) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

// `git ls-remote --tags origin 'd-number/*'` output → highest number (peeled ^{} lines ignored).
export function highestTag(lsRemoteOutput) {
  let max = 0;
  for (const line of String(lsRemoteOutput).split("\n")) {
    const ref = line.split("\t")[1];
    const m = ref && TAG.exec(ref.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function highestOnMain(git) {
  let max = 0;
  const ps = git(["show", `origin/main:${LEGACY_FILE}`]);
  if (ps.status !== 0) throw new Error(`cannot read ${LEGACY_FILE} on origin/main`);
  for (const r of parseLegacyRows(ps.stdout)) max = Math.max(max, r.n);
  const ls = git(["ls-tree", "--name-only", `origin/main:${DECISIONS_DIR}`]);
  if (ls.status === 0) {
    for (const f of ls.stdout.split("\n")) {
      const m = /^D-(\d{3,})\.md$/.exec(f.trim());
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return max;
}

export function tagMessage({ d, owner, task, date }) {
  return `${d} reserved\n\nowner: ${owner}\ntask: ${task}\nreserved-by: ${owner} via tools/decisions/reserve.mjs\nreserved-at: ${date} (UTC)\n`;
}

// Returns { d, attempts } or throws. `git` is injectable for tests.
export function reserve({ owner, task, git = defaultGit, maxAttempts = 5, dryRun = false, now = new Date() }) {
  if (!owner || !/^[\w.-]{1,64}$/.test(owner)) throw new Error("--owner must be a short terminal name ([A-Za-z0-9_.-])");
  if (!task || task.length > 300 || /[\r\n]/.test(task)) throw new Error("--task must be one line, at most 300 characters");
  const date = now.toISOString().slice(0, 10);
  let floor = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const f = git(["fetch", "--quiet", "origin", "main"]);
    if (f.status !== 0) throw new Error("git fetch origin main failed: " + f.stderr.trim());
    const ls = git(["ls-remote", "--tags", "origin", `${TAG_PREFIX}*`]);
    if (ls.status !== 0) throw new Error("git ls-remote failed: " + ls.stderr.trim());
    const candidate = Math.max(highestTag(ls.stdout), highestOnMain(git), floor) + 1;
    const d = fmt(candidate);
    const tag = `${TAG_PREFIX}${d}`;
    if (dryRun) return { d, attempts: attempt, dryRun: true };
    const t = git(["tag", "-a", tag, "origin/main", "-m", tagMessage({ d, owner, task, date })]);
    if (t.status !== 0) throw new Error(`git tag ${tag} failed: ${t.stderr.trim()}`);
    const p = git(["push", "origin", `refs/tags/${tag}`]);
    if (p.status === 0) {
      const v = git(["ls-remote", "--tags", "origin", tag]);
      if (v.status !== 0 || !v.stdout.includes(`refs/tags/${tag}`)) throw new Error(`pushed ${tag} but cannot see it on origin — check before using it`);
      return { d, attempts: attempt };
    }
    // Someone else won this number: drop OUR local tag only, then try the next one.
    git(["tag", "-d", tag]);
    floor = candidate;
  }
  throw new Error(`no D-number reserved after ${maxAttempts} attempts`);
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────
export const EXIT = Object.freeze({ OK: 0, GIT: 1, USAGE: 64 });

export const USAGE = `usage: node tools/decisions/reserve.mjs --owner <terminal> --task "<short task>" [--dry-run]
       node tools/decisions/reserve.mjs --help

  --owner <terminal>  short terminal name: [A-Za-z0-9_.-], at most 64 characters
  --task "<text>"     one line, at most 300 characters
  --dry-run           show the next free number; reads only, reserves nothing
  --help              show this text

examples:
  node tools/decisions/reserve.mjs --owner den-seje-app-47 --task "D-register: my decision" --dry-run
  node tools/decisions/reserve.mjs --owner den-seje-app-47 --task "D-register: my decision"

exit codes: 0 reserved / dry run / help · 1 git or network error · 64 usage error (no git command was run)`;

export class UsageError extends Error {}

const OPTIONS = { owner: { type: "string" }, task: { type: "string" }, "dry-run": { type: "boolean" }, help: { type: "boolean" } };
const OWNER_RE = /^[\w.-]{1,64}$/; // same rule as reserve(); checked here too so a bad value is a usage error (exit 64)

// argv (without node and script) → { help, owner, task, dryRun } or throws UsageError. Never guesses, never
// corrects a typo, never falls back to a default that writes.
export function parseCli(argv) {
  if (!Array.isArray(argv) || argv.some((a) => typeof a !== "string")) throw new UsageError("arguments must be a list of strings");
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, strict: true, allowPositionals: false, tokens: true });
  } catch (e) {
    const code = e?.code;
    const m = /'([^' ]+)/.exec(String(e?.message ?? ""));
    const name = m ? m[1] : "?";
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") throw new UsageError(`unknown option '${name}' (typos and aliases are not accepted)`);
    if (code === "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL") throw new UsageError(`unexpected argument '${name}' (this command takes no positional arguments)`);
    if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      if (/does not take an argument/.test(e.message)) throw new UsageError(`option '${name}' takes no value`);
      throw new UsageError(`option '${name}' needs a value as the next argument, and the value may not start with '-'`);
    }
    throw new UsageError(String(e?.message ?? e));
  }
  const seen = new Set();
  for (const t of parsed.tokens) {
    if (t.kind === "option-terminator") throw new UsageError("unexpected argument '--' (this command takes no positional arguments)");
    if (t.kind !== "option") throw new UsageError(`unexpected argument '${t.value ?? "?"}'`);
    if (t.rawName !== `--${t.name}`) throw new UsageError(`unknown option '${t.rawName}' (only long options are accepted)`);
    if (t.inlineValue) throw new UsageError(`option '--${t.name}' must be written as '--${t.name}${OPTIONS[t.name].type === "string" ? " <value>" : ""}' without '='`);
    if (seen.has(t.name)) throw new UsageError(`option '--${t.name}' is given more than once`);
    seen.add(t.name);
  }
  const v = parsed.values;
  if (v.help) {
    if (argv.length !== 1) throw new UsageError("option '--help' must be used alone");
    return { help: true, owner: null, task: null, dryRun: false };
  }
  const owner = typeof v.owner === "string" ? v.owner : null;
  const task = typeof v.task === "string" ? v.task : null;
  if (owner === null || owner === "") throw new UsageError("option '--owner <terminal>' is required");
  if (task === null || task === "") throw new UsageError("option '--task <text>' is required");
  if (!OWNER_RE.test(owner)) throw new UsageError("option '--owner' must be a short terminal name ([A-Za-z0-9_.-], at most 64 characters)");
  if (task.length > 300 || /[\r\n]/.test(task)) throw new UsageError("option '--task' must be one line, at most 300 characters");
  return { help: false, owner, task, dryRun: v["dry-run"] === true };
}

// The whole CLI. Returns the exit code; `git`, `out`, `err` and `now` are injectable for tests.
export function main(argv, { git = defaultGit, out = (s) => console.log(s), err = (s) => console.error(s), now = new Date() } = {}) {
  let cli;
  try {
    cli = parseCli(argv);
  } catch (e) {
    err("reserve: " + (e instanceof UsageError ? e.message : String(e?.message ?? e)));
    err(USAGE);
    return EXIT.USAGE;
  }
  if (cli.help) { out(USAGE); return EXIT.OK; }
  try {
    const r = reserve({ owner: cli.owner, task: cli.task, dryRun: cli.dryRun, git, now });
    out(r.dryRun ? `next free: ${r.d} (dry run, nothing reserved)` : `reserved ${r.d} (tag ${TAG_PREFIX}${r.d}) — write docs/decisions/${r.d}.md`);
    return EXIT.OK;
  } catch (e) {
    err("reserve: " + String(e?.message ?? e));
    return EXIT.GIT;
  }
}

const invoked = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invoked) process.exit(main(process.argv.slice(2)));
