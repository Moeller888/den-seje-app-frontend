// SEC-KEY-01 — the one entry point for secret scanning with the pinned Gitleaks binary
// ---------------------------------------------------------------------------
//   node tools/security/secret-scan.mjs --range <base-sha>..<head-sha>   commits of one change (CI)
//   node tools/security/secret-scan.mjs --pre-push <remote>              git pre-push hook (stdin)
//   node tools/security/secret-scan.mjs --history --report-dir <dir> [--baseline <file>]
//                                                                         full history, local only
//   node tools/security/secret-scan.mjs --self-test                      planted synthetic secret
//   node tools/security/secret-scan.mjs --candidate <base>..<head> [--repo <dir>]
//                                                                         a merge candidate (CI, trusted copy)
//   node tools/security/secret-scan.mjs --merge-gate --main <sha> --head <sha> [--approve-gate-change-for <head-sha>]
//                                                                         the trusted gate merge-pr.ps1 runs
//
// Why a wrapper and not Gitleaks directly:
//   * it refuses to run anything but the checksum-pinned binary (fetch-gitleaks.mjs);
//   * it always passes --redact=100, so a matched value never reaches a terminal, a CI log or a
//     report — the output names the rule, the file, the line and the commit, never the secret;
//   * every revision it hands to `git log` is validated (hex SHAs, a plain remote name), so a crafted
//     ref cannot smuggle extra `git log` options into Gitleaks' --log-opts;
//   * the full-history report is written ONLY outside the repository, so it can never be committed
//     or published by accident;
//   * inline `gitleaks:allow` comments are ALWAYS ignored (--ignore-gitleaks-allow): a new leak cannot
//     be hidden by a comment in the change that adds it;
//   * the rules come from the .gitleaks.toml NEXT TO THIS SCRIPT, never from the repository being
//     scanned. Run from a trusted checkout (main, or the PR's base commit) the scanner and its rules
//     are therefore out of reach of the change under review (--candidate / --merge-gate).
//
// The trust model, stated plainly: a pull_request workflow runs the PR's own workflow file, so the CI
// check is an early signal, not the gate. The gate is --merge-gate, run by tools/merge/merge-pr.ps1
// from C:/lw/tools-main checked out at EXACTLY the current main: scanner, rules and gate-path list all
// come from that main, and it scans the exact head merge-pr.ps1 is about to merge — every commit AND
// the net change against the merge base (which covers conflict resolutions inside merge commits). A
// change to the gate itself (the paths in GATE_PATHS) is refused unless the owner approves exactly that
// head (merge-pr.ps1 -ApproveSecurityGateChangeForHead <head>); an approval never covers another head.
//
// Scope, stated plainly: CI and the hook scan the commits a change ADDS. The repository's old history
// is scanned once, locally, with --history; its known and already-revoked keys are documented and
// handled outside the repository (see tools/security/README.md). No finding is excepted in here.
// ---------------------------------------------------------------------------

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { randomBytes } from "node:crypto";
import { verifyVendoredGitleaks, VERSION } from "./fetch-gitleaks.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "..", "..");
export const CONFIG = join(REPO, ".gitleaks.toml");

const SHA = /^[0-9a-f]{7,40}$/;
const FULL_SHA = /^[0-9a-f]{40}$/;

/**
 * Paths whose change alters the secret-scan gate itself (scanner, rules, hook, CI wiring, the merge
 * tool and its check list, code ownership). A merge candidate touching any of them needs the owner's
 * explicit approval in merge-pr.ps1.
 */
export const GATE_PATHS = [
  ".gitleaks.toml",
  ".githooks/",
  ".github/workflows/secret-scan.yml",
  ".github/CODEOWNERS",
  "tools/security/",
  "tools/merge/",
];

/** The changed paths that belong to the gate (exact file, or anything under a directory entry). */
export function gatePathsTouched(changed) {
  const out = [];
  for (const raw of Array.isArray(changed) ? changed : []) {
    const p = String(raw ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
    if (p === "") continue;
    if (GATE_PATHS.some((g) => (g.endsWith("/") ? p.startsWith(g) : p === g))) out.push(p);
  }
  return [...new Set(out)].sort();
}
const ZERO = /^0{40}$/;
const REMOTE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** "<base>..<head>" with two hex SHAs → the validated pair; anything else throws. */
export function parseRange(range) {
  const m = /^([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})$/.exec(String(range ?? ""));
  if (!m) throw new Error("--range must be <base-sha>..<head-sha> (hex SHAs only)");
  if (ZERO.test(m[1])) throw new Error("--range has no base (all-zero SHA); refusing to guess what to scan");
  return { base: m[1], head: m[2] };
}

/**
 * The git-log revision arguments for each ref of a `git push`, from the hook's stdin lines
 * "<local ref> <local sha> <remote ref> <remote sha>". A deleted ref adds nothing to scan; a new ref
 * scans what no remote-tracking branch of that remote already has; an update scans remote..local.
 */
export function pushRanges(stdinText, remote) {
  if (!REMOTE.test(String(remote ?? ""))) throw new Error("pre-push: invalid remote name");
  const out = [];
  for (const raw of String(stdinText ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const parts = line.split(/\s+/);
    if (parts.length !== 4) throw new Error("pre-push: unexpected input line (expected 4 fields)");
    const [, localSha, , remoteSha] = parts;
    if (!/^[0-9a-f]{40}$/.test(localSha) || !/^[0-9a-f]{40}$/.test(remoteSha)) throw new Error("pre-push: SHAs must be 40 hex characters");
    if (ZERO.test(localSha)) continue; // ref deletion: nothing new is pushed
    out.push(ZERO.test(remoteSha) ? `${localSha} --not --remotes=${remote}` : `${remoteSha}..${localSha}`);
  }
  return out;
}

/** True when `p` lies inside the repository (where a report must never be written). */
export function isInsideRepo(p, repo = REPO) {
  const rel = relative(resolve(repo), resolve(p));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** One line per finding: rule, file:line, commit — never Secret, Match or the line's text. */
export function summarize(findings) {
  return (Array.isArray(findings) ? findings : []).map((f) =>
    `  ${String(f?.RuleID ?? "?")}  ${String(f?.File ?? "?")}:${Number.isInteger(f?.StartLine) ? f.StartLine : "?"}  commit ${String(f?.Commit ?? "").slice(0, 12) || "?"}`);
}

function binaryOrExit() {
  const v = verifyVendoredGitleaks();
  if (!v.ok) {
    console.error(`✖ secret-scan: Gitleaks ${VERSION} is not available as the pinned binary (${v.reason}).\n  ${v.how ?? ""}`);
    process.exit(2);
  }
  return v.path;
}

/** Run Gitleaks over the given git-log options; returns the parsed (redacted) findings. Fails closed. */
export function scanLog(bin, repo, logOpts, { baseline, reportPath } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "secret-scan-"));
  const report = reportPath ?? join(dir, "report.json");
  try {
    const args = ["git", repo, "--log-opts", logOpts, ...commonArgs(report)];
    if (baseline) args.push("--baseline-path", baseline);
    const r = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return readReport(r, report);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Flags every Gitleaks run gets: the rules next to this script, full redaction, inline allows IGNORED. */
export function commonArgs(report) {
  return ["--config", CONFIG, "--redact=100", "--ignore-gitleaks-allow", "--no-banner",
    "--report-format", "json", "--report-path", report, "--exit-code", "0", "--log-level", "error"];
}

/** Run Gitleaks over text on stdin (the net diff of a candidate); returns the redacted findings. */
export function scanText(bin, text) {
  const dir = mkdtempSync(join(tmpdir(), "secret-scan-"));
  const report = join(dir, "report.json");
  try {
    const r = spawnSync(bin, ["stdin", ...commonArgs(report)], { input: text, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return readReport(r, report);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Parse a finished Gitleaks run's report. Fails closed on a start error, a bad exit or an unredacted finding. */
function readReport(r, report) {
  if (r.error) throw new Error("could not start Gitleaks: " + r.error.message);
  if (r.status !== 0) {
    // Gitleaks' own error text is about git/config problems, not findings (exit-code 0 above), and is
    // printed redacted; it is shown so a missing commit or a bad range is visible, not swallowed.
    throw new Error(`Gitleaks exited ${r.status}: ${(r.stderr || r.stdout || "").trim().slice(0, 2000)}`);
  }
  if (!existsSync(report)) throw new Error("Gitleaks wrote no report");
  const parsed = JSON.parse(readFileSync(report, "utf8"));
  if (!Array.isArray(parsed)) throw new Error("Gitleaks report is not a JSON array");
  for (const f of parsed) {
    if (f?.Secret !== "REDACTED") throw new Error("Gitleaks report is not redacted — refusing to continue");
  }
  return parsed;
}

/**
 * A merge candidate: every commit of <base>..<head> in `repo`, plus the net change from their merge
 * base to <head> (that diff includes what a merge commit's conflict resolution introduced, which the
 * per-commit log does not show). Rules always come from this script's own checkout.
 */
export function scanCandidate(bin, repo, base, head) {
  if (!FULL_SHA.test(base) || !FULL_SHA.test(head)) throw new Error("candidate: base and head must be full 40-hex SHAs");
  for (const s of [base, head]) git(["cat-file", "-e", `${s}^{commit}`], repo);
  const mergeBase = git(["merge-base", base, head], repo);
  if (!FULL_SHA.test(mergeBase)) throw new Error("candidate: no merge base");
  const commits = scanLog(bin, repo, `${mergeBase}..${head}`);
  const diff = gitRaw(["diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U0", mergeBase, head], repo);
  const net = scanText(bin, diff);
  const changed = git(["diff", "--name-only", "--no-renames", mergeBase, head], repo).split(/\r?\n/).filter(Boolean);
  return { mergeBase, commits, net, gatePaths: gatePathsTouched(changed) };
}

function fail(findings, what) {
  console.error(`✖ secret-scan: ${findings.length} possible secret(s) in ${what}:`);
  for (const l of summarize(findings)) console.error(l);
  console.error("  The values are redacted. Remove the secret from the commits (rewrite the unpushed commits),\n" +
    "  and if it was ever real, revoke it at the provider first. Inline `gitleaks:allow` comments are\n" +
    "  ignored by design; a proven false positive is the owner's decision (tools/security/README.md).");
  process.exit(1);
}

function gitRaw(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${(r.stderr || "").trim()}`);
  return r.stdout;
}

function git(args, cwd) {
  return gitRaw(args, cwd).trim();
}

// ── self-test: a synthetic, never-real token must be found, a clean commit must pass ────────────
export function selfTest(bin) {
  const dir = mkdtempSync(join(tmpdir(), "secret-scan-selftest-"));
  try {
    const env = ["-c", "user.name=secret-scan self-test", "-c", "user.email=self-test@example.invalid", "-c", "init.defaultBranch=main"];
    git([...env, "init", "-q"], dir);
    writeFileSync(join(dir, "clean.txt"), "nothing to see here\n");
    git(["add", "clean.txt"], dir);
    git([...env, "commit", "-q", "-m", "clean"], dir);
    const c1 = git(["rev-parse", "HEAD"], dir);
    // Built at runtime so this file never contains the shape itself. The value is random and has never
    // been issued by GitHub; it exists only in this temporary repository and is deleted below.
    const alnum = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const body = Array.from(randomBytes(36), (b) => alnum[b % alnum.length]).join("");
    const planted = ["gh", "p_", body].join("");
    writeFileSync(join(dir, "config.js"), `const githubToken = "${planted}";\n`);
    git(["add", "config.js"], dir);
    git([...env, "commit", "-q", "-m", "planted"], dir);
    const c2 = git(["rev-parse", "HEAD"], dir);

    const clean = scanLog(bin, dir, c1);
    if (clean.length !== 0) throw new Error(`self-test: the clean commit produced ${clean.length} finding(s)`);
    const dirty = scanLog(bin, dir, `${c1}..${c2}`);
    if (!dirty.some((f) => f.File === "config.js" && f.Commit === c2)) throw new Error("self-test: the planted token was NOT detected");
    const printed = summarize(dirty).join("\n");
    if (printed.includes(body)) throw new Error("self-test: the summary revealed the planted value");

    // ── negative tests: a change must not be able to switch its own scan off ──────────────────
    const commit = (msg) => { git(["add", "-A"], dir); git([...env, "commit", "-q", "-m", msg], dir); return git(["rev-parse", "HEAD"], dir); };
    const token = () => ["gh", "p_", Array.from(randomBytes(36), (b) => alnum[b % alnum.length]).join("")].join("");

    // N1: an inline `gitleaks:allow` on the leaking line hides nothing.
    git(["checkout", "-q", "-b", "n1", c1], dir);
    writeFileSync(join(dir, "allow.js"), `const t = "${token()}"; // gitleaks:allow\n`);
    const n1 = commit("inline allow");
    if (!scanLog(bin, dir, `${c1}..${n1}`).some((f) => f.File === "allow.js")) throw new Error("self-test N1: a `gitleaks:allow` comment hid a planted token");

    // N2: the change ships its own .gitleaks.toml that allowlists the leaking file — the scanner's rules apply.
    git(["checkout", "-q", "-b", "n2", c1], dir);
    writeFileSync(join(dir, ".gitleaks.toml"), '[extend]\nuseDefault = true\n[allowlist]\npaths = [ \'\'\'leak\\.js\'\'\' ]\n');
    writeFileSync(join(dir, "leak.js"), `const t = "${token()}";\n`);
    const n2 = commit("own config with allowlist");
    const c2n = scanCandidate(bin, dir, c1, n2);
    if (!c2n.commits.some((f) => f.File === "leak.js")) throw new Error("self-test N2: the change's own .gitleaks.toml weakened its scan");
    if (!c2n.gatePaths.includes(".gitleaks.toml")) throw new Error("self-test N2: a change to .gitleaks.toml was not reported as a gate change");

    // N3: a token that only a merge commit's conflict resolution introduces is caught by the net change.
    git(["checkout", "-q", "-b", "n3a", c1], dir);
    writeFileSync(join(dir, "conf.txt"), "value = a\n");
    commit("side a");
    git(["checkout", "-q", "-b", "n3b", c1], dir);
    writeFileSync(join(dir, "conf.txt"), "value = b\n");
    commit("side b");
    spawnSync("git", [...env, "merge", "-q", "--no-edit", "n3a"], { cwd: dir, encoding: "utf8" }); // conflicts on purpose
    writeFileSync(join(dir, "conf.txt"), `const githubToken = "${token()}";\n`);
    const n3 = commit("resolve the conflict with a token");
    if (git(["rev-list", "--parents", "-n", "1", n3], dir).split(" ").length !== 3) throw new Error("self-test N3: setup did not produce a merge commit");
    const c3n = scanCandidate(bin, dir, c1, n3);
    if (!c3n.net.length) throw new Error("self-test N3: a token added only by a merge resolution was NOT detected in the net change");

    // N4: changing the scanner itself is reported as a gate change.
    if (gatePathsTouched(["tools/security/secret-scan.mjs", "docs/x.md"]).join() !== "tools/security/secret-scan.mjs") throw new Error("self-test N4: a scanner change was not reported as a gate change");

    console.log(`✔ secret-scan self-test: planted synthetic token detected (${dirty.map((f) => f.RuleID).join(", ")}), clean commit passed, output redacted; ` +
      "N1 inline allow ignored, N2 the change's own config cannot weaken its scan, N3 merge-resolution leak caught in the net change, N4 gate change reported");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

async function main(argv) {
  if (argv.includes("--self-test")) {
    selfTest(binaryOrExit());
    return;
  }
  if (argv.includes("--candidate")) {
    const { base, head } = parseRange(argValue(argv, "--candidate"));
    const repoArg = argValue(argv, "--repo");
    const repo = repoArg ? resolve(repoArg) : REPO;
    if (!existsSync(join(repo, ".git"))) throw new Error("--repo must be a git checkout");
    const bin = binaryOrExit();
    const c = scanCandidate(bin, repo, base, head);
    console.log(`secret-scan: rules from ${CONFIG} (this scanner's checkout, not the candidate)`);
    if (c.gatePaths.length) console.log(`  note: the candidate changes the secret-scan gate itself: ${c.gatePaths.join(", ")} (merge-pr.ps1 needs -ApproveSecurityGateChangeForHead <head>)`);
    const all = [...c.commits, ...c.net];
    if (all.length) fail(all, `candidate ${base.slice(0, 12)}..${head.slice(0, 12)} (commits + net change)`);
    console.log(`✔ secret-scan: no secrets in candidate ${base.slice(0, 12)}..${head.slice(0, 12)}, commits and net change (Gitleaks ${VERSION}, pinned)`);
    return;
  }
  if (argv.includes("--merge-gate")) {
    const main = argValue(argv, "--main");
    const head = argValue(argv, "--head");
    if (!FULL_SHA.test(main ?? "") || !FULL_SHA.test(head ?? "")) throw new Error("--merge-gate needs --main <40 hex> --head <40 hex>");
    // The candidate's commits, fetched by SHA into this (trusted) checkout. Read-only towards GitHub.
    git(["fetch", "--quiet", "--no-tags", "origin", main, head], REPO);
    // Trust: this checkout must be EXACTLY the main merge-pr.ps1 verified on GitHub (not an older main, which
    // could carry older rules or an older gate), with the gate files untouched locally.
    const here = git(["rev-parse", "HEAD"], REPO);
    if (here !== main) throw new Error(`merge-gate: this checkout (${here.slice(0, 12)}) is not the current main ${main.slice(0, 12)}; update C:/lw/tools-main to main (git pull --ff-only) and run again`);
    const dirty = git(["status", "--porcelain", "--untracked-files=all", "--", ...GATE_PATHS], REPO);
    if (dirty !== "") throw new Error("merge-gate: local changes in the gate's own files; refusing to trust this checkout");
    // An approval of a gate change is bound to ONE head: it cannot be reused for another PR or a later push.
    const approvedFor = argValue(argv, "--approve-gate-change-for");
    if (approvedFor !== undefined && approvedFor !== head) throw new Error(`merge-gate: the gate-change approval names ${String(approvedFor).slice(0, 12)}, not the candidate ${head.slice(0, 12)}`);
    const bin = binaryOrExit();
    const c = scanCandidate(bin, REPO, main, head);
    const all = [...c.commits, ...c.net];
    if (all.length) fail(all, `merge candidate ${head.slice(0, 12)} (commits + net change against ${c.mergeBase.slice(0, 12)})`);
    if (c.gatePaths.length && approvedFor !== head) {
      console.error(`✖ merge-gate: the candidate changes the secret-scan gate itself:\n  ${c.gatePaths.join("\n  ")}\n` +
        "  This needs the owner's explicit approval for exactly this head: merge-pr.ps1 -ApproveSecurityGateChangeForHead <head>.");
      process.exit(3);
    }
    const note = c.gatePaths.length ? `; gate change APPROVED by the owner: ${c.gatePaths.join(", ")}` : "";
    console.log(`✔ merge-gate: no secrets in ${head.slice(0, 12)} (commits + net change against ${c.mergeBase.slice(0, 12)}; scanner and rules from main ${here.slice(0, 12)})${note}`);
    return;
  }
  if (argv.includes("--range")) {
    const { base, head } = parseRange(argValue(argv, "--range"));
    const bin = binaryOrExit();
    const findings = scanLog(bin, REPO, `${base}..${head}`);
    if (findings.length) fail(findings, `${base.slice(0, 12)}..${head.slice(0, 12)}`);
    console.log(`✔ secret-scan: no secrets in ${base.slice(0, 12)}..${head.slice(0, 12)} (Gitleaks ${VERSION}, pinned)`);
    return;
  }
  if (argv.includes("--pre-push")) {
    const remote = argValue(argv, "--pre-push");
    const ranges = pushRanges(await readStdin(), remote);
    if (ranges.length === 0) return;
    const bin = binaryOrExit();
    const all = [];
    for (const r of ranges) all.push(...scanLog(bin, REPO, r));
    if (all.length) fail(all, "the commits being pushed");
    console.log(`✔ secret-scan (pre-push): no secrets in ${ranges.length} pushed ref(s)`);
    return;
  }
  if (argv.includes("--history")) {
    const reportDir = argValue(argv, "--report-dir");
    const baseline = argValue(argv, "--baseline");
    if (!reportDir) throw new Error("--history needs --report-dir <directory outside the repository>");
    if (isInsideRepo(reportDir)) throw new Error("--report-dir must be OUTSIDE the repository (reports are never committed)");
    if (baseline && isInsideRepo(baseline)) throw new Error("--baseline must be OUTSIDE the repository (exceptions are documented locally)");
    mkdirSync(reportDir, { recursive: true });
    const reportPath = join(resolve(reportDir), `gitleaks-history-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    const bin = binaryOrExit();
    const findings = scanLog(bin, REPO, "--all", { baseline, reportPath });
    console.log(`secret-scan --history: ${findings.length} finding(s) not in the baseline; redacted report: ${reportPath}`);
    for (const l of summarize(findings)) console.log(l);
    if (findings.length) process.exit(1);
    return;
  }
  console.error("usage: secret-scan.mjs --range <base>..<head> | --candidate <base>..<head> [--repo <dir>] | --merge-gate --main <sha> --head <sha> [--approve-gate-change-for <head-sha>] | --pre-push <remote> | --history --report-dir <dir> [--baseline <file>] | --self-test");
  process.exit(2);
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main(process.argv.slice(2)).catch((e) => { console.error("✖ secret-scan failed:", e.message); process.exit(2); });
}
