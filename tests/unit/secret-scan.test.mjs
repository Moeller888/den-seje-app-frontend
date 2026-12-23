// SEC-KEY-01 — the secret-scan tooling (offline: no network; the real scanner only if it is vendored).
//
// Covers tools/security/fetch-gitleaks.mjs (pins, archive readers, verify-before-stage),
// tools/security/secret-scan.mjs (range and pre-push parsing that cannot inject git-log options,
// report location, redacted summaries), the opt-in hook installer, and the shape of the CI check.
// Every token-shaped value is built at runtime, so this file itself never contains one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { gzipSync, deflateRawSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PINS, VERSION, pinFor, releaseUrl, sha256, verifyVendoredGitleaks,
  extractTarGzEntry, extractZipEntry, verifiedExecutableFromArchive,
} from "../../tools/security/fetch-gitleaks.mjs";
import { parseRange, pushRanges, isInsideRepo, summarize, selfTest, commonArgs, gatePathsTouched, CONFIG } from "../../tools/security/secret-scan.mjs";
import { hookState } from "../../tools/security/install-pre-push.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => readFileSync(join(REPO, rel), "utf8");
const Z = "0".repeat(40);
const A = "a".repeat(40);
const B = "b".repeat(40);

// ── synthetic archives ────────────────────────────────────────────────────────────────────────
function tarGz(entries) {
  const blocks = [];
  for (const [name, data] of entries) {
    const h = Buffer.alloc(512);
    h.write(name, 0, "utf8");
    h.write("0000644\0", 100);
    h.write("0000000\0", 108);
    h.write("0000000\0", 116);
    h.write(data.length.toString(8).padStart(11, "0") + "\0", 124);
    h.write("00000000000\0", 136);
    h.write("        ", 148);
    h.write("0", 156);
    h.write("ustar\0", 257);
    h.write("00", 263);
    let sum = 0; for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

function zip(entries) {
  const locals = []; const centrals = []; let off = 0;
  for (const [name, data] of entries) {
    const comp = deflateRawSync(data); const nb = Buffer.from(name, "utf8");
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, comp); centrals.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const fakeExe = Buffer.from("synthetic scanner bytes, not a real binary\n".repeat(50));
const pinOf = (asset, archive, entry) => ({ asset, archiveSha256: sha256(archive), archiveBytes: archive.length, entry,
  exeSha256: sha256(fakeExe), exeBytes: fakeExe.length, out: entry });

// ── fetch-gitleaks: pins and verify-before-stage ─────────────────────────────────────────────────
test("the pins cover linux-x64 (CI) and win32-x64 (owner), with full SHA-256 values and sizes", () => {
  assert.equal(VERSION, "8.30.1");
  assert.deepEqual(Object.keys(PINS).sort(), ["linux-x64", "win32-x64"]);
  for (const pin of Object.values(PINS)) {
    assert.match(pin.archiveSha256, /^[0-9a-f]{64}$/);
    assert.match(pin.exeSha256, /^[0-9a-f]{64}$/);
    assert.ok(pin.archiveBytes > 1_000_000 && pin.exeBytes > 1_000_000);
    assert.ok(pin.asset.startsWith(`gitleaks_${VERSION}_`));
    assert.equal(releaseUrl(pin), `https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/${pin.asset}`);
  }
  assert.equal(PINS["linux-x64"].archiveSha256, "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb");
  assert.equal(PINS["win32-x64"].archiveSha256, "d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e");
  assert.equal(pinFor("darwin", "arm64"), null, "an unsupported platform gets no pin, not a guess");
  assert.ok(Object.isFrozen(PINS) && Object.isFrozen(PINS["linux-x64"]));
});

test("tar.gz and zip readers return the named entry and refuse a missing one", () => {
  const tgz = tarGz([["LICENSE", Buffer.from("x")], ["gitleaks", fakeExe]]);
  assert.deepEqual(extractTarGzEntry(tgz, "gitleaks"), fakeExe);
  assert.throws(() => extractTarGzEntry(tgz, "other"), /not found/);
  const z = zip([["README.md", Buffer.from("y")], ["gitleaks.exe", fakeExe]]);
  assert.deepEqual(extractZipEntry(z, "gitleaks.exe"), fakeExe);
  assert.throws(() => extractZipEntry(z, "gitleaks"), /not found/);
});

test("an archive or an executable that does not match its pin is refused before anything is staged", () => {
  const tgz = tarGz([["gitleaks", fakeExe]]);
  const pin = pinOf("gitleaks_test_linux_x64.tar.gz", tgz, "gitleaks");
  assert.deepEqual(verifiedExecutableFromArchive(tgz, pin), fakeExe, "positive control: the pinned pair passes");
  const tampered = Buffer.from(tgz); tampered[tampered.length - 1] ^= 1;
  assert.throws(() => verifiedExecutableFromArchive(tampered, pin), /refusing to extract/);
  assert.throws(() => verifiedExecutableFromArchive(tgz, { ...pin, exeSha256: "0".repeat(64) }), /refusing to install/);
  assert.throws(() => verifiedExecutableFromArchive(tgz, { ...pin, exeBytes: pin.exeBytes + 1 }), /refusing to install/);
  const z = zip([["gitleaks.exe", fakeExe]]);
  assert.deepEqual(verifiedExecutableFromArchive(z, pinOf("gitleaks_test_windows_x64.zip", z, "gitleaks.exe")), fakeExe);
});

test("verifyVendoredGitleaks reports missing and mismatched binaries instead of throwing", () => {
  const dir = mkdtempSync(join(tmpdir(), "glk-verify-"));
  try {
    const pin = PINS["linux-x64"];
    assert.equal(verifyVendoredGitleaks(join(dir, "nope"), pin).reason, "missing");
    writeFileSync(join(dir, "gitleaks"), "not the pinned binary");
    const r = verifyVendoredGitleaks(join(dir, "gitleaks"), pin);
    assert.equal(r.ok, false); assert.equal(r.reason, "checksum-mismatch");
    assert.equal(verifyVendoredGitleaks(undefined, null).reason, "unsupported-platform");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── secret-scan: inputs that reach git log are validated ─────────────────────────────────────────
test("--range accepts only <hex>..<hex> and never an option", () => {
  assert.deepEqual(parseRange(`${A}..${B}`), { base: A, head: B });
  assert.deepEqual(parseRange("abc1234..def5678"), { base: "abc1234", head: "def5678" });
  for (const bad of ["", "main..HEAD", `${A}...${B}`, `${A}..${B} --all`, `--all`, `${A}..--output=x`, `${A}`, `${Z}..${B}`]) {
    assert.throws(() => parseRange(bad), Error, `must refuse: ${JSON.stringify(bad)}`);
  }
});

test("pre-push input maps update, new branch and deletion to the right git-log revisions", () => {
  const stdin = [
    `refs/heads/feat ${B} refs/heads/feat ${A}`,
    `refs/heads/new ${B} refs/heads/new ${Z}`,
    `(delete) ${Z} refs/heads/gone ${A}`,
    "",
  ].join("\n");
  assert.deepEqual(pushRanges(stdin, "origin"), [`${A}..${B}`, `${B} --not --remotes=origin`]);
  assert.deepEqual(pushRanges("", "origin"), []);
  assert.deepEqual(pushRanges(`refs/heads/x ${B} refs/heads/x ${A}\r\n`, "origin"), [`${A}..${B}`], "CRLF input");
});

test("pre-push refuses option-shaped remotes, short or non-hex SHAs and malformed lines", () => {
  const ok = `refs/heads/x ${B} refs/heads/x ${A}`;
  for (const remote of ["--upload-pack=x", "-x", "", "a b", "origin;rm", undefined]) {
    assert.throws(() => pushRanges(ok, remote), /invalid remote/, `remote ${JSON.stringify(remote)}`);
  }
  assert.throws(() => pushRanges(`refs/heads/x abc refs/heads/x ${A}`, "origin"), /40 hex/);
  assert.throws(() => pushRanges(`refs/heads/x --all refs/heads/x ${A}`, "origin"), /40 hex/);
  assert.throws(() => pushRanges(`refs/heads/x ${B}`, "origin"), /4 fields/);
});

test("a history report can only be written outside the repository", () => {
  assert.equal(isInsideRepo(REPO), true);
  assert.equal(isInsideRepo(join(REPO, "reports")), true);
  assert.equal(isInsideRepo(join(REPO, "..", "elsewhere")), false);
  assert.equal(isInsideRepo(tmpdir()), false);
});

test("the finding summary names rule, file, line and commit — never Secret, Match or line text", () => {
  const value = ["s", "k", "_", "live", "_", "x".repeat(24)].join("");
  const findings = [{ RuleID: "generic-api-key", File: "a/b.js", StartLine: 7, Commit: B, Secret: value, Match: `key = "${value}"`, Line: value }];
  const out = summarize(findings).join("\n");
  assert.equal(out.includes(value), false);
  assert.match(out, /generic-api-key {2}a\/b\.js:7 {2}commit b{12}/);
  assert.deepEqual(summarize(null), []);
  assert.match(summarize([{}])[0], /\?/);
});

// ── configuration and CI shape ───────────────────────────────────────────────────────────────────
test(".gitleaks.toml keeps the default rules and excepts nothing", () => {
  const cfg = read(".gitleaks.toml");
  assert.match(cfg, /^\[extend\]\s*\nuseDefault = true$/m);
  const active = cfg.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.equal(/allowlist|paths\s*=|stopwords|regexTarget|\[\[allowlists\]\]/i.test(active), false, "no allowlist of any kind");
  assert.match(active, /id = "supabase-secret-key"/);
});

test("the secret-scan workflow runs on every PR and main push, holds no credential and uploads nothing", () => {
  const wf = read(".github/workflows/secret-scan.yml");
  assert.match(wf, /^on:\n {2}pull_request:\n {2}push:\n {4}branches: \[ main \]$/m);
  assert.equal(/paths(-ignore)?:/.test(wf), false, "no path filter: every change is scanned");
  assert.match(wf, /^permissions:\n {2}contents: read\n\n/m, "read-only contents, nothing else");
  assert.equal(/secrets\.|github\.token|GITHUB_TOKEN|vars\.|upload-artifact|pull_request_target/.test(wf), false);
  assert.match(wf, /fetch-depth: 0/);
  assert.match(wf, /persist-credentials: false/);
  assert.match(wf, /^ {2}secret-scan:\n {4}name: secret-scan$/m);
  const runs = [...wf.matchAll(/^\s+run: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(runs, [
    "|",
    'node "$SCANNER/tools/security/fetch-gitleaks.mjs"',
    'node "$SCANNER/tools/security/secret-scan.mjs" --self-test',
    'node "$SCANNER/tools/security/secret-scan.mjs" --candidate "$BASE_SHA..$HEAD_SHA" --repo "$GITHUB_WORKSPACE"',
  ]);
});

test("CI takes the scanner and its rules from the BASE commit, and the change's copy only when the base has none", () => {
  const wf = read(".github/workflows/secret-scan.yml");
  assert.match(wf, /git cat-file -e "\$BASE_SHA:tools\/security\/secret-scan\.mjs"/);
  assert.match(wf, /git worktree add --detach "\$RUNNER_TEMP\/trusted" "\$BASE_SHA"/);
  assert.match(wf, /echo "SCANNER=\$RUNNER_TEMP\/trusted" >> "\$GITHUB_ENV"/);
  // The fallback to the change's own copy is the bootstrap case only, and it is announced.
  assert.match(wf, /::warning::the base commit has no secret scanner yet \(bootstrap\)/);
  assert.match(wf, /case "\$BASE_SHA" in \(\*\[!0-9a-f\]\*\|""\) echo "::error::base SHA is not hex"; exit 1;; esac/);
  assert.equal(/pull_request_target|workflow_run/.test(wf), false, "no privileged trigger");
});

test("every Gitleaks run ignores inline allows, redacts fully and uses the rules NEXT TO THE SCANNER", () => {
  const args = commonArgs("/tmp/r.json");
  assert.ok(args.includes("--ignore-gitleaks-allow"), "an inline gitleaks:allow must not hide a finding");
  assert.ok(args.includes("--redact=100"));
  assert.equal(args[args.indexOf("--config") + 1], CONFIG);
  assert.equal(CONFIG, join(REPO, ".gitleaks.toml"), "the scanner's own checkout, never the scanned repository");
  const src = read("tools/security/secret-scan.mjs");
  assert.equal((src.match(/\.\.\.commonArgs\(report\)/g) || []).length, 2, "both the git and the stdin scan use the common flags");
  assert.equal(/"--config",\s*(?!\s|CONFIG)/.test(src), false, "no other --config source");
});

test("gate paths: the scanner, its rules, the hook, the CI file, CODEOWNERS and the merge tool count; docs do not", () => {
  assert.deepEqual(gatePathsTouched([
    ".gitleaks.toml", ".githooks/pre-push", ".github/workflows/secret-scan.yml", ".github/CODEOWNERS",
    "tools/security/secret-scan.mjs", "tools/merge/expected-checks.json", "tools\\security\\x.mjs", "./tools/merge/merge-pr.ps1",
  ]), [
    ".githooks/pre-push", ".github/CODEOWNERS", ".github/workflows/secret-scan.yml", ".gitleaks.toml",
    "tools/merge/expected-checks.json", "tools/merge/merge-pr.ps1", "tools/security/secret-scan.mjs", "tools/security/x.mjs",
  ]);
  assert.deepEqual(gatePathsTouched(["docs/x.md", "tools/securityx/a", ".gitleaks.toml.bak", ".github/workflows/playwright.yml", "", null]), []);
  assert.deepEqual(gatePathsTouched(undefined), []);
});

test("the merge gate: full SHAs only, trusted checkout only, gate changes need the owner's flag", () => {
  const src = read("tools/security/secret-scan.mjs");
  assert.match(src, /--merge-gate needs --main <40 hex> --head <40 hex>/);
  assert.match(src, /if \(here !== main\) throw new Error\(`merge-gate: this checkout/, "exactly the current main, not an older one");
  assert.equal(/--is-ancestor/.test(src), false, "an older main is not trusted");
  assert.match(src, /if \(approvedFor !== undefined && approvedFor !== head\) throw/, "an approval is bound to one head");
  assert.match(src, /if \(c\.gatePaths\.length && approvedFor !== head\) \{[\s\S]{0,400}process\.exit\(3\)/);
  assert.match(src, /"status", "--porcelain", "--untracked-files=all", "--", \.\.\.GATE_PATHS/);
  // The candidate is scanned commit by commit AND as its net change against the merge base.
  assert.match(src, /const commits = scanLog\(bin, repo, `\$\{mergeBase\}\.\.\$\{head\}`\);/);
  assert.match(src, /const net = scanText\(bin, diff\);/);
});

test("merge-pr.ps1 runs the main-side secret gate before merging and skips it only in test mode", () => {
  const ps = read("tools/merge/merge-pr.ps1");
  assert.match(ps, /\$gateArgs = @\(\$SecretGateScript, '--merge-gate', '--main', \$ExpectedMain, '--head', \$ExpectedHead\)/);
  assert.match(ps, /if \(\$ApproveSecurityGateChangeForHead -ne ''\) \{ \$gateArgs \+= @\('--approve-gate-change-for', \$ApproveSecurityGateChangeForHead\) \}/);
  assert.match(ps, /\$ApproveSecurityGateChangeForHead -cne \$ExpectedHead/);
  assert.equal(/\[switch\]\$ApproveSecurityGateChange/.test(ps), false, "no blanket approval switch");
  assert.match(ps, /\$defaultSecretGateScript = Join-Path \(Split-Path -Parent \$PSScriptRoot\) \(Join-Path 'security' 'secret-scan\.mjs'\)/);
  // $runSecretGate is set to $false in exactly one place: inside the test-mode branch, and only without a simulated gate.
  const offs = [...ps.matchAll(/\$runSecretGate = \$false/g)];
  assert.equal(offs.length, 1);
  const before = ps.slice(0, offs[0].index);
  assert.ok(before.lastIndexOf("if (-not $secretGateOverridden) {") > before.lastIndexOf("$env:LAERLIG_MERGE_PR_TEST_MODE -cne 'simulerede-klienter'"));
  // The gate runs before the decision to merge.
  assert.ok(ps.indexOf("── 3b. Hemmelighedsporten") < ps.indexOf("── 6. Merge"));
  assert.ok(ps.indexOf("── 3b. Hemmelighedsporten") < ps.indexOf("if ($failures.Count -gt 0) {"));
});

test("secret-scan is a required check of the manual merge procedure", () => {
  const { checks } = JSON.parse(read("tools/merge/expected-checks.json"));
  assert.equal(checks["secret-scan"], "success");
});

test("the vendored scanner is gitignored and the hook is a thin LF wrapper around the scanner", () => {
  assert.match(read(".gitignore"), /^tools\/security\/vendor\/$/m);
  const hook = read(".githooks/pre-push");
  assert.equal(hook.includes("\r"), false, "LF only, or sh on Linux/macOS fails");
  assert.match(hook, /^#!\/bin\/sh\n/);
  assert.match(hook, /exec node "\$root\/tools\/security\/secret-scan\.mjs" --pre-push "\$1"/);
});

test("the installer tells absent, installed and a foreign hook apart", () => {
  const dir = mkdtempSync(join(tmpdir(), "glk-hook-"));
  try {
    const src = join(REPO, ".githooks", "pre-push");
    const target = join(dir, "pre-push");
    assert.equal(hookState(target, src), "absent");
    writeFileSync(target, read(".githooks/pre-push").replace(/\n/g, "\r\n"));
    assert.equal(hookState(target, src), "installed", "line endings alone do not make it foreign");
    writeFileSync(target, "#!/bin/sh\necho someone else's hook\n");
    assert.equal(hookState(target, src), "different");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── the real scanner, when this clone has it ─────────────────────────────────────────────────────
const vendored = verifyVendoredGitleaks();
test("with the pinned scanner: a planted token is found, output stays redacted, and N1–N4 cannot switch the scan off", { skip: vendored.ok ? false : `pinned Gitleaks not vendored here (${vendored.reason}); the secret-scan workflow runs this self-test itself` }, () => {
  assert.ok(existsSync(vendored.path));
  selfTest(vendored.path);
});
