// tools/merge/merge-pr.ps1 — the owner's reusable SHA-locked merge preflight.
//
// Every case runs the REAL script in Windows PowerShell 5.1 and/or PowerShell 7 against a simulated gh client
// (tests/unit/fixtures/merge-pr/fake-gh.ps1). Nothing connects to GitHub. The fake logs the exact argv of every
// call, so the tests prove what reaches the merge command — not only that the dry-run prints the right text.
// The PR-number regression this guards against: `$Pr = 740` was overwritten by `$pr = ConvertFrom-Json …`
// (PowerShell variable names are case-insensitive) and gh pr merge received an object.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..");
const SCRIPT = join(ROOT, "tools", "merge", "merge-pr.ps1");
const FAKE = join(ROOT, "tests", "unit", "fixtures", "merge-pr", "fake-gh.ps1");
const FAKE_WINDOW = join(ROOT, "tests", "unit", "fixtures", "merge-pr", "fake-window.ps1");
const CLAIM = join(ROOT, "tools", "agents", "claim.mjs");
const CHECKS = JSON.parse(readFileSync(join(ROOT, "tools", "merge", "expected-checks.json"), "utf8")).checks;

const REPO = "Moeller888/den-seje-app-frontend";
const HEAD = "1a".repeat(20);
const MAIN = "2b".repeat(20);
const MC = "3c".repeat(20);
const OTHER = "4d".repeat(20);

function available(shell) {
  const r = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-Command", "exit 0"], { encoding: "utf8" });
  return r.status === 0;
}
const SHELLS = (process.platform === "win32" ? ["powershell.exe", "pwsh"] : ["pwsh"]).filter(available);

test("a PowerShell is present where CI requires it", { skip: !process.env.CI }, () => {
  assert.ok(SHELLS.length > 0, "CI must run these tests: no pwsh/powershell found on the runner");
});

function scenario(patch = {}) {
  const runs = Object.entries(CHECKS).map(([name, conclusion], i) => ({ id: i + 1, name, status: "completed", conclusion }));
  const base = {
    repo: REPO,
    mainShas: [MAIN],
    prView: {
      number: 741, state: "OPEN", isDraft: false, headRefOid: HEAD, headRefName: "ci/some-branch", baseRefName: "main",
      isCrossRepository: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "",
    },
    checkRuns: { total_count: runs.length, check_runs: runs },
    repoSettings: { allow_merge_commit: true, delete_branch_on_merge: false },
    mergeExit: 0,
    prAfter: { number: 741, state: "MERGED", mergeCommit: { oid: MC } },
    mergeCommit: { sha: MC, parents: [{ sha: MAIN }, { sha: HEAD }] },
    branch: { commit: { sha: HEAD } },
    failKeys: [],
    windowExits: [0],
  };
  return typeof patch === "function" ? (patch(base), base) : { ...base, ...patch };
}

function run(shell, sc, { pr = "741", head = HEAD, main = MAIN, merge = false, extra = [], script = SCRIPT, windowScript = CLAIM, testMode = "simulerede-klienter", gh = FAKE, windowCommand = FAKE_WINDOW, envExtra = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "merge-pr-"));
  try {
    const scFile = join(dir, "scenario.json");
    const log = join(dir, "calls.log");
    const wlog = join(dir, "window.log");
    writeFileSync(scFile, JSON.stringify(sc));
    const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script,
      "-PrNumber", pr, "-ExpectedHead", head, "-ExpectedMain", main, "-GhCommand", gh,
      "-WindowCommand", windowCommand, "-WindowScript", windowScript, ...extra];
    if (merge) args.push("-Merge");
    const elog = join(dir, "env.json");
    const env = { ...process.env, FAKE_GH_SCENARIO: scFile, FAKE_GH_LOG: log, FAKE_WINDOW_LOG: wlog, FAKE_GH_ENV_LOG: elog, ...envExtra };
    delete env.LAERLIG_MERGE_PR_TEST_MODE;
    if (testMode !== null) env.LAERLIG_MERGE_PR_TEST_MODE = testMode;
    const r = spawnSync(shell, args, { encoding: "utf8", env });
    const lines = (f) => existsSync(f)
      ? readFileSync(f, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l.replace(/^﻿/, "")))
      : [];
    const envSeen = existsSync(elog) ? JSON.parse(readFileSync(elog, "utf8").replace(/^﻿/, "")) : null;
    return { status: r.status, out: `${r.stdout}\n${r.stderr}`, calls: lines(log), windowCalls: lines(wlog), envSeen };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const isMerge = (c) => c[0] === "pr" && c[1] === "merge";
const mergeCalls = (r) => r.calls.filter(isMerge);
const EXPECTED_MERGE_ARGV = ["pr", "merge", "741", "--repo", REPO, "--merge", "--match-head-commit", HEAD];

function stopsBeforeMerge(r, text) {
  assert.equal(r.status, 1, r.out);
  assert.equal(mergeCalls(r).length, 0, "nothing may reach gh pr merge");
  assert.match(r.out, /STOP: .*Intet er merget\./);
  if (text) assert.ok(r.out.includes(text), `expected «${text}» in:\n${r.out}`);
}

test("the script source never names a variable that collides with -PrNumber's old short form ($pr/$Pr)", () => {
  const src = readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(src, /\$pr\b/i);
  assert.match(src, /\$mergeArgs = @\('pr', 'merge', \$PrNumber,/);
});

for (const shell of SHELLS) {
  test(`[${shell}] dry-run: every check passes, only read-only calls, merge argv shown but not sent`, () => {
    const r = run(shell, scenario());
    assert.equal(r.status, 0, r.out);
    assert.equal(mergeCalls(r).length, 0);
    for (const c of r.calls) {
      assert.ok((c[0] === "pr" && c[1] === "view") || c[0] === "api", `unexpected call ${c.join(" ")}`);
      assert.ok(!c.some((a) => /^(-X|--method|-f|-F|--field|--raw-field|--input)$/.test(a)), `not a GET: ${c.join(" ")}`);
    }
    assert.ok(r.out.includes(`DRY-RUN BESTOD`), r.out);
    assert.ok(r.out.includes(EXPECTED_MERGE_ARGV.join(" ")), r.out);
  });

  test(`[${shell}] merge: the numeric PR number and the full head SHA reach gh pr merge, after the last main check`, () => {
    const r = run(shell, scenario(), { merge: true });
    assert.equal(r.status, 0, r.out);
    const m = mergeCalls(r);
    assert.equal(m.length, 1);
    assert.deepEqual(m[0], EXPECTED_MERGE_ARGV);
    assert.match(m[0][2], /^[1-9][0-9]*$/);
    const idx = r.calls.findIndex(isMerge);
    const mainBefore = r.calls.slice(0, idx).filter((c) => c[0] === "api" && c[1] === `repos/${REPO}/commits/main`);
    assert.equal(mainBefore.length, 2, "main is read at preflight and again immediately before the merge");
    assert.deepEqual(r.calls[idx - 1], ["api", `repos/${REPO}/commits/main`], "the merge follows the final main check directly");
    assert.ok(r.out.includes(`FÆRDIG: PR #741 merget med merge commit ${MC}`), r.out);
  });

  test(`[${shell}] wrong HEAD stops with expected and observed values`, () => {
    stopsBeforeMerge(run(shell, scenario((s) => { s.prView.headRefOid = OTHER; }), { merge: true }),
      `AFVIG PR head SHA: forventet '${HEAD}', observeret '${OTHER}'`);
  });

  test(`[${shell}] changed main stops — at preflight and between preflight and merge`, () => {
    stopsBeforeMerge(run(shell, scenario({ mainShas: [OTHER] }), { merge: true }), `AFVIG main SHA: forventet '${MAIN}', observeret '${OTHER}'`);
    const r = run(shell, scenario({ mainShas: [MAIN, OTHER] }), { merge: true });
    stopsBeforeMerge(r, `AFVIG main uændret lige før merge: forventet '${MAIN}', observeret '${OTHER}'`);
  });

  test(`[${shell}] missing, failing, pending, duplicate and unexpected checks all stop`, () => {
    stopsBeforeMerge(run(shell, scenario((s) => { s.checkRuns.check_runs = s.checkRuns.check_runs.filter((c) => c.name !== "unit"); s.checkRuns.total_count--; }), { merge: true }),
      "AFVIG check 'unit' antal kørsler: forventet '1', observeret '0'");
    stopsBeforeMerge(run(shell, scenario((s) => { s.checkRuns.check_runs[3].conclusion = "failure"; }), { merge: true }),
      `AFVIG check '${s4()}' conclusion: forventet 'success', observeret 'failure'`);
    stopsBeforeMerge(run(shell, scenario((s) => { s.checkRuns.check_runs[3].status = "in_progress"; s.checkRuns.check_runs[3].conclusion = null; }), { merge: true }),
      `AFVIG check '${s4()}' status: forventet 'completed', observeret 'in_progress'`);
    stopsBeforeMerge(run(shell, scenario((s) => { s.checkRuns.check_runs.push({ ...s.checkRuns.check_runs[0], id: 99 }); s.checkRuns.total_count++; }), { merge: true }),
      "AFVIG check 'classify' antal kørsler: forventet '1', observeret '2'");
    stopsBeforeMerge(run(shell, scenario((s) => { s.checkRuns.check_runs.push({ id: 98, name: "deploy-anything", status: "completed", conclusion: "success" }); s.checkRuns.total_count++; }), { merge: true }),
      "AFVIG uventede checks: forventet '(ingen)', observeret 'deploy-anything'");
    stopsBeforeMerge(run(shell, scenario((s) => { s.checkRuns.total_count = 130; }), { merge: true }),
      "AFVIG check-runs i alt ifølge GitHub (ingen ekstra side)");
  });

  test(`[${shell}] wrong PR number from GitHub stops; malformed arguments stop before any call`, () => {
    stopsBeforeMerge(run(shell, scenario((s) => { s.prView.number = 742; }), { merge: true }), "AFVIG PR nummer: forventet '741', observeret '742'");
    for (const [opt, value] of [["pr", "741abc"], ["pr", "7.5"], ["pr", "0741"], ["pr", " 741"], ["pr", "-741"], ["head", HEAD.toUpperCase()], ["head", HEAD.slice(0, 12)], ["main", ""]]) {
      const r = run(shell, scenario(), { merge: true, [opt]: value });
      assert.equal(r.status, 2, `${opt}=${JSON.stringify(value)}: ${r.out}`);
      assert.equal(r.calls.length, 0, `${opt}=${JSON.stringify(value)} must not call gh at all`);
    }
  });

  test(`[${shell}] failing GitHub calls stop before the merge`, () => {
    for (const k of ["prView", "main", "checkRuns", "repoSettings"]) {
      stopsBeforeMerge(run(shell, scenario({ failKeys: [k] }), { merge: true }), "(exitkode): forventet '0', observeret '1'");
    }
  });

  test(`[${shell}] PR state, review and repository settings are enforced`, () => {
    for (const [patch, text] of [
      [(s) => { s.prView.isDraft = true; }, "AFVIG PR isDraft: forventet 'False', observeret 'True'"],
      [(s) => { s.prView.mergeStateStatus = "BLOCKED"; }, "AFVIG PR mergeStateStatus: forventet 'CLEAN', observeret 'BLOCKED'"],
      [(s) => { s.prView.reviewDecision = "CHANGES_REQUESTED"; }, "AFVIG PR reviewDecision"],
      [(s) => { s.prView.baseRefName = "feat/other"; }, "AFVIG PR base: forventet 'main', observeret 'feat/other'"],
      [(s) => { s.prView.isCrossRepository = true; }, "AFVIG PR isCrossRepository"],
      [(s) => { s.repoSettings.delete_branch_on_merge = true; }, "AFVIG repo delete_branch_on_merge: forventet 'False', observeret 'True'"],
      [(s) => { s.repoSettings.allow_merge_commit = false; }, "AFVIG repo allow_merge_commit: forventet 'True', observeret 'False'"],
    ]) stopsBeforeMerge(run(shell, scenario(patch), { merge: true }), text);
  });

  test(`[${shell}] merge window: checked for this PR at preflight and again right before the merge call`, () => {
    const r = run(shell, scenario(), { merge: true });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.windowCalls.length, 2, r.out);
    for (const c of r.windowCalls) assert.deepEqual(c, [CLAIM, "window-check", "--branch", "merge-window/main", "--pr", "741"]);
    assert.ok(r.out.includes("OK    mergevindue = exitkode 0"), r.out);
    assert.ok(r.out.includes("OK    mergevindue stadig gyldigt lige før merge"), r.out);
    const dry = run(shell, scenario());
    assert.equal(dry.status, 0, dry.out);
    assert.equal(dry.windowCalls.length, 2, "the dry-run runs the same final check as a merge (step 5), then stops");
    assert.equal(mergeCalls(dry).length, 0);
  });

  test(`[${shell}] merge window: missing, expired, invalid or another PR's window stops before the merge`, () => {
    for (const code of [3, 12, 13, 6, 9, 1]) {
      const r = run(shell, scenario({ windowExits: [code] }), { merge: true });
      stopsBeforeMerge(r, `AFVIG mergevindue: forventet 'gyldigt vindue på merge-window/main for PR #741 (exitkode 0)', observeret 'exitkode ${code}`);
    }
  });

  test(`[${shell}] merge window that expires during the preflight stops after the last main check, with no merge call`, () => {
    const r = run(shell, scenario({ windowExits: [0, 12] }), { merge: true });
    stopsBeforeMerge(r, "AFVIG mergevindue stadig gyldigt lige før merge");
    assert.ok(r.out.includes("STOP: mergevinduet er ikke længere gyldigt. Intet er merget."), r.out);
    assert.equal(r.windowCalls.length, 2);
  });

  test(`[${shell}] the window check cannot be skipped: a missing window tool stops before any GitHub call`, () => {
    const r = run(shell, scenario(), { merge: true, windowScript: join(ROOT, "does-not-exist.mjs") });
    assert.equal(r.status, 2, r.out);
    assert.equal(r.calls.length, 0);
    assert.ok(r.out.includes("mergevinduets værktøj findes ikke"), r.out);
  });

  test(`[${shell}] the test harness cannot be used outside test mode: any simulated client without it stops before any call`, () => {
    for (const testMode of [null, "", "1", "true", "SIMULEREDE-KLIENTER"]) {
      const r = run(shell, scenario(), { merge: true, testMode });
      assert.equal(r.status, 2, `${JSON.stringify(testMode)}: ${r.out}`);
      assert.equal(r.calls.length, 0, "no gh call");
      assert.equal(r.windowCalls.length, 0, "no window call");
      assert.ok(r.out.includes("testparametre uden testtilstand"), r.out);
    }
    // One override at a time is enough to stop: the fake window alone, with the real gh and the real claim.mjs.
    const onlyWindow = run(shell, scenario(), { merge: true, testMode: null, gh: "gh" });
    assert.equal(onlyWindow.status, 2, onlyWindow.out);
    assert.ok(onlyWindow.out.includes(`WindowCommand '${FAKE_WINDOW}'`), onlyWindow.out);
    assert.ok(!onlyWindow.out.includes("GhCommand"), "gh is at its default here");
    const r = run(shell, scenario(), { merge: true });
    assert.ok(r.out.includes("TESTTILSTAND: simulerede klienter"), "test mode is announced");
  });

  test(`[${shell}] test mode never mixes clients: both must be marked simulated clients, and gh loses its login`, () => {
    // A real gh together with the simulated window, in test mode: refused before any call.
    const mixed = run(shell, scenario(), { merge: true, gh: "gh" });
    assert.equal(mixed.status, 2, mixed.out);
    assert.ok(mixed.out.includes("kræver simulerede klienter for BÅDE gh og vindueskontrollen"), mixed.out);
    assert.equal(mixed.calls.length + mixed.windowCalls.length, 0);
    // A script without the marker (a copy of the fake with the marker removed) is not a simulated client.
    const dir = mkdtempSync(join(tmpdir(), "merge-pr-unmarked-"));
    try {
      const unmarked = join(dir, "gh-uden-markoer.ps1");
      writeFileSync(unmarked, readFileSync(FAKE, "utf8").replace("# LAERLIG-SIMULERET-KLIENT", "# (ingen markør)"));
      const r = run(shell, scenario(), { merge: true, gh: unmarked });
      assert.equal(r.status, 2, r.out);
      assert.equal(r.calls.length, 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    // Test mode set, but the real clients: a real merge is never run in test mode.
    const real = run(shell, scenario(), { merge: true, gh: "gh", windowCommand: "node" });
    assert.equal(real.status, 2, real.out);
    assert.ok(real.out.includes("en rigtig merge køres aldrig i testtilstand"), real.out);
    // In test mode the simulated gh sees no login: an isolated, non-existent config dir and no tokens.
    const iso = run(shell, scenario(), { envExtra: { GH_TOKEN: "ghp_should_not_pass", GITHUB_TOKEN: "x" } });
    assert.equal(iso.status, 0, iso.out);
    assert.ok(iso.envSeen, "the fake recorded its environment");
    assert.match(iso.envSeen.GH_CONFIG_DIR, /merge-pr-testtilstand-uden-login-[0-9a-f]{32}$/);
    assert.ok(!existsSync(iso.envSeen.GH_CONFIG_DIR), "the config dir does not exist (no login there)");
    assert.equal(iso.envSeen.GH_TOKEN, false);
    assert.equal(iso.envSeen.GITHUB_TOKEN, false);
  });

  test(`[${shell}] a failing merge call exits 3; deviating merge parents or a deleted branch exit 4`, () => {
    const failed = run(shell, scenario({ mergeExit: 1 }), { merge: true });
    assert.equal(failed.status, 3, failed.out);
    assert.equal(mergeCalls(failed).length, 1);
    const moved = run(shell, scenario((s) => { s.mergeCommit.parents = [{ sha: OTHER }, { sha: HEAD }]; }), { merge: true });
    assert.equal(moved.status, 4, moved.out);
    assert.ok(moved.out.includes(`AFVIG efter: forælder 1 (main): forventet '${MAIN}', observeret '${OTHER}'`), moved.out);
    const squash = run(shell, scenario((s) => { s.mergeCommit.parents = [{ sha: MAIN }]; }), { merge: true });
    assert.equal(squash.status, 4, squash.out);
    assert.ok(squash.out.includes("AFVIG efter: antal forældre: forventet '2', observeret '1'"), squash.out);
    const gone = run(shell, scenario({ failKeys: ["branch"] }), { merge: true });
    assert.equal(gone.status, 4, gone.out);
    assert.ok(gone.out.includes("AFVIG efter: branch bevaret på head"), gone.out);
  });
}

for (const shell of SHELLS) {
  test(`[${shell}] negative control: the #740 bug (the PR object instead of its number) is caught by the argv check`, () => {
    const dir = mkdtempSync(join(tmpdir(), "merge-pr-mut-"));
    try {
      const src = readFileSync(SCRIPT, "utf8");
      const mutated = src.replace("$mergeArgs = @('pr', 'merge', $PrNumber,", "$mergeArgs = @('pr', 'merge', $prView,");
      assert.notEqual(mutated, src, "the mutation must apply");
      const copy = join(dir, "merge-pr.ps1");
      writeFileSync(copy, mutated);
      const r = run(shell, scenario(), { merge: true, script: copy, extra: ["-ExpectedChecksFile", join(ROOT, "tools", "merge", "expected-checks.json")] });
      const m = mergeCalls(r);
      assert.equal(m.length, 1, r.out);
      assert.notDeepEqual(m[0], EXPECTED_MERGE_ARGV, "the argv assertion distinguishes the bug");
      assert.doesNotMatch(m[0][2], /^[1-9][0-9]*$/, `the mutated script sent ${JSON.stringify(m[0][2])}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

function s4() { return Object.keys(CHECKS)[3]; }

// ── 3b: the main-side secret gate (SEC-KEY-01) ───────────────────────────────────────────────────────
const FAKE_GATE = join(ROOT, "tests", "unit", "fixtures", "merge-pr", "fake-gate.ps1");
function runGate(shell, gateExit, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "merge-pr-gate-"));
  try {
    const glog = join(dir, "gate.log");
    const r = run(shell, scenario(), { ...opts, extra: ["-SecretGateCommand", FAKE_GATE, ...(opts.extra ?? [])], envExtra: { FAKE_GATE_LOG: glog, FAKE_GATE_EXIT: String(gateExit) } });
    const gateCalls = existsSync(glog)
      ? readFileSync(glog, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l.replace(/^\uFEFF/, "")))
      : [];
    return { ...r, gateCalls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const GATE_SCRIPT = join(ROOT, "tools", "security", "secret-scan.mjs");

for (const shell of SHELLS) {
  test(`[${shell}] secret gate: runs once with main and the exact head, and a green gate lets the merge through`, () => {
    const r = runGate(shell, 0, { merge: true });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.gateCalls, [[GATE_SCRIPT, "--merge-gate", "--main", MAIN, "--head", HEAD]]);
    assert.equal(mergeCalls(r).length, 1);
    assert.ok(r.out.includes("OK    hemmelighedsport (main-scanner på head)"), r.out);
  });

  test(`[${shell}] secret gate: a finding (1), an unapproved gate change (3) or a broken gate (2) stops before any merge`, () => {
    for (const code of [1, 3, 2]) {
      const r = runGate(shell, code, { merge: true });
      stopsBeforeMerge(r, "AFVIG hemmelighedsport (main-scanner på head)");
    }
  });

  test(`[${shell}] secret gate: the approval names exactly this head and is passed on as --approve-gate-change-for <head>`, () => {
    const r = runGate(shell, 0, { extra: ["-ApproveSecurityGateChangeForHead", HEAD] });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.gateCalls, [[GATE_SCRIPT, "--merge-gate", "--main", MAIN, "--head", HEAD, "--approve-gate-change-for", HEAD]]);
    const plain = runGate(shell, 0);
    assert.deepEqual(plain.gateCalls, [[GATE_SCRIPT, "--merge-gate", "--main", MAIN, "--head", HEAD]], "no approval unless named");
  });

  test(`[${shell}] secret gate: an approval for another head, or a malformed one, is refused before any call`, () => {
    for (const bad of [OTHER, HEAD.toUpperCase(), HEAD.slice(0, 12), "ja"]) {
      const r = runGate(shell, 0, { merge: true, extra: ["-ApproveSecurityGateChangeForHead", bad] });
      assert.equal(r.status, 2, r.out);
      assert.equal(r.calls.length, 0, "no gh call");
      assert.equal(r.gateCalls.length, 0, "the gate is not even started");
      assert.ok(r.out.includes("ApproveSecurityGateChangeForHead skal være præcis ExpectedHead"), r.out);
    }
  });

  test(`[${shell}] secret gate: a simulated gate outside test mode, or an unmarked gate in test mode, is refused before any call`, () => {
    const outside = run(shell, scenario(), { testMode: null, gh: "gh", windowCommand: "node", extra: ["-SecretGateCommand", FAKE_GATE] });
    assert.equal(outside.status, 2, outside.out);
    assert.ok(outside.out.includes(`SecretGateCommand '${FAKE_GATE}'`), outside.out);
    const dir = mkdtempSync(join(tmpdir(), "merge-pr-gate-unmarked-"));
    try {
      const unmarked = join(dir, "gate.ps1");
      writeFileSync(unmarked, readFileSync(FAKE_GATE, "utf8").replace("# LAERLIG-SIMULERET-KLIENT", "# (ingen markør)"));
      const r = run(shell, scenario(), { extra: ["-SecretGateCommand", unmarked] });
      assert.equal(r.status, 2, r.out);
      assert.equal(r.calls.length, 0, "no gh call before the arguments are valid");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test(`[${shell}] secret gate: test mode without a simulated gate says so out loud`, () => {
    const r = run(shell, scenario());
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.includes("SPRUNGET  hemmelighedsport (kun testtilstand)"), r.out);
  });
}
