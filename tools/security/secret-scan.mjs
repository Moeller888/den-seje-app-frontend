// SEC-KEY-01 — the one entry point for secret scanning with the pinned Gitleaks binary
// ---------------------------------------------------------------------------
//   node tools/security/secret-scan.mjs --range <base-sha>..<head-sha>   commits of one change (CI)
//   node tools/security/secret-scan.mjs --pre-push <remote>              git pre-push hook (stdin)
//   node tools/security/secret-scan.mjs --history --report-dir <dir> [--baseline <file>]
//                                                                         full history, local only
//   node tools/security/secret-scan.mjs --self-test                      planted synthetic secret
//
// Why a wrapper and not Gitleaks directly:
//   * it refuses to run anything but the checksum-pinned binary (fetch-gitleaks.mjs);
//   * it always passes --redact=100, so a matched value never reaches a terminal, a CI log or a
//     report — the output names the rule, the file, the line and the commit, never the secret;
//   * every revision it hands to `git log` is validated (hex SHAs, a plain remote name), so a crafted
//     ref cannot smuggle extra `git log` options into Gitleaks' --log-opts;
//   * the full-history report is written ONLY outside the repository, so it can never be committed
//     or published by accident.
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
    const args = ["git", repo, "--log-opts", logOpts, "--config", CONFIG, "--redact=100", "--no-banner",
      "--report-format", "json", "--report-path", report, "--exit-code", "0", "--log-level", "error"];
    if (baseline) args.push("--baseline-path", baseline);
    const r = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function fail(findings, what) {
  console.error(`✖ secret-scan: ${findings.length} possible secret(s) in ${what}:`);
  for (const l of summarize(findings)) console.error(l);
  console.error("  The values are redacted. Remove the secret from the commits (rewrite the unpushed commits),\n" +
    "  and if it was ever real, revoke it at the provider first. A proven false positive can be marked\n" +
    "  on that one line with a `gitleaks:allow` comment, which then shows up in review.");
  process.exit(1);
}

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${(r.stderr || "").trim()}`);
  return r.stdout.trim();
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
    console.log(`✔ secret-scan self-test: planted synthetic token detected (${dirty.map((f) => f.RuleID).join(", ")}), clean commit passed, output redacted`);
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
  console.error("usage: secret-scan.mjs --range <base>..<head> | --pre-push <remote> | --history --report-dir <dir> [--baseline <file>] | --self-test");
  process.exit(2);
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main(process.argv.slice(2)).catch((e) => { console.error("✖ secret-scan failed:", e.message); process.exit(2); });
}
