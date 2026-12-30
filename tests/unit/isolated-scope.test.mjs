// D-110 / D-241: the isolated E2E's docs-only fast path (tests/isolated/scope.mjs). "docs-md" only for
// pure Markdown under docs/; every other change, every doubt and every error → "full". Actions
// optimisation step 1 (owner GO 2026-12-25): a draft pull request gets "draft-deferred" and its lanes FAIL
// (never skipped — a skipped job passes a required check). The workflow keeps the check
// `isolated-e2e (run 1)` on every path and gates every heavy step on the exact values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { scopeFor, recheck, planScope, pathsOf, parseNameStatus, DOCS_MD, FULL, DRAFT_DEFERRED } from "../isolated/scope.mjs";

const f = (filename, status = "modified", previous_filename) => ({ filename, status, ...(previous_filename ? { previous_filename } : {}) });
const scope = (files, expectedCount = files.length) => scopeFor({ files, expectedCount }).scope;

test("pure Markdown under docs/ — added, modified, removed, renamed within docs/ — is docs-md", () => {
  assert.equal(scope([f("docs/ROADMAP.md")]), DOCS_MD);
  assert.equal(scope([f("docs/decisions/D-999.md", "added"), f("docs/old.md", "removed")]), DOCS_MD);
  assert.equal(scope([f("docs/new-name.md", "renamed", "docs/old-name.md")]), DOCS_MD);
  assert.equal(scope([f("docs/Upper.MD")]), DOCS_MD, "extension case-insensitive");
});

test("mixed PRs are full: one non-docs file is enough", () => {
  assert.equal(scope([f("docs/ROADMAP.md"), f("app.js")]), FULL);
  assert.equal(scope([f("docs/ROADMAP.md"), f("tests/unit/x.test.mjs")]), FULL, "unit-only + docs is not docs-only");
  assert.equal(scope([f("docs/ROADMAP.md"), f("tools/avatar/x.mjs")]), FULL, "avatar-tool + docs is not docs-only");
  assert.equal(scope([f("docs/ROADMAP.md"), f("README.md")]), FULL, "Markdown outside docs/");
});

test("workflow, security, migration, function and executable-documentation changes are always full", () => {
  for (const p of [".github/workflows/isolated-e2e.yml", ".github/ci/classify-changes.mjs", ".claude/settings.json",
    "supabase/migrations/20990101000000_x.sql", "supabase/functions/process-event/index.ts", "tests/isolated/scope.mjs",
    "worker/index.js", "package.json", "docs/operations/rollback-danish-question-bank-text.sql", "docs/generate_avatar_spec.py",
    "docs/metadata.schema.json", "docs/Avatar_Creator_Production_Spec_v1.docx", "docs/page.html", "docs/notes.md.sh"]) {
    assert.equal(scope([f(p)]), FULL, p);
    assert.equal(scope([f("docs/ROADMAP.md"), f(p)]), FULL, `docs + ${p}`);
  }
});

test("renames: a move out of docs/, into docs/ from elsewhere, or of a non-Markdown file is full", () => {
  assert.equal(scope([f("app.md", "renamed", "docs/app.md")]), FULL, "moved out of docs/");
  assert.equal(scope([f("docs/app.md", "renamed", "app.js")]), FULL, "app.js renamed into docs/ — its removal matters");
  assert.equal(scope([f("docs/x.md", "renamed", "docs/x.sql")]), FULL, "the old path was not Markdown");
  assert.equal(scope([f("docs/x.md", "renamed")]), FULL, "a rename without its old path");
  assert.deepEqual(pathsOf([f("docs/b.md", "renamed", "docs/a.md")]), ["docs/b.md", "docs/a.md"]);
});

test("deletions count like any change: deleting a non-docs file is full", () => {
  assert.equal(scope([f("docs/x.md", "removed")]), DOCS_MD);
  assert.equal(scope([f("app.js", "removed")]), FULL);
  assert.equal(scope([f("docs/x.md", "removed"), f("supabase/migrations/2026_x.sql", "removed")]), FULL);
});

test("unknown or malformed file information is full", () => {
  assert.equal(scope([f("docs/x.md", "changed")]), FULL, "mode change (e.g. +x)");
  assert.equal(scope([f("docs/x.md", "copied")]), FULL);
  assert.equal(scope([f("docs/x.md", "weird")]), FULL);
  assert.equal(scope([{ status: "modified" }]), FULL, "no filename");
  assert.equal(scope([null]), FULL);
  assert.equal(scope(["docs/x.md"]), FULL, "a bare string is not a file entry");
  for (const p of ["docs/../app.js", "docs//x.md", " docs/x.md", "docs\\x.md", "docs/./x.md"]) assert.equal(scope([f(p)]), FULL, JSON.stringify(p));
});

test("an incomplete or unverifiable list is full", () => {
  assert.equal(scope([]), FULL, "empty");
  assert.equal(scopeFor({}).scope, FULL, "nothing at all");
  assert.equal(scope([f("docs/x.md")], 2), FULL, "GitHub reports more changed files than were listed");
  assert.equal(scopeFor({ files: [f("docs/x.md")] }).scope, FULL, "count unknown");
  assert.equal(scopeFor({ files: [f("docs/x.md")], expectedCount: "1" }).scope, FULL, "count not an integer");
  const many = Array.from({ length: 3000 }, (_, i) => f(`docs/p${i}.md`));
  assert.equal(scope(many), FULL, "at GitHub's 3000-file cap the list may be truncated");
});

// A fake git for the PR merge commit: rev-list answers with HEAD + two parents, diff with the given
// NUL-separated output (and the independent --name-only count).
const NUL = String.fromCharCode(0);
const HEAD = "a".repeat(40), BASE = "b".repeat(40), PRHEAD = "c".repeat(40);
const fakeGit = ({ parents = `${HEAD} ${BASE} ${PRHEAD}`, nameStatus, nameOnly, fail, calls } = {}) => (args) => {
  calls?.push(args);
  if (fail === args[0]) throw new Error("fatal: bad revision 'HEAD^1'");
  if (args[0] === "rev-list") return parents + "\n";
  if (args.includes("--name-status")) return nameStatus;
  if (args.includes("--name-only")) return nameOnly;
  throw new Error("unexpected git call " + args.join(" "));
};
const z = (...parts) => parts.join(NUL) + NUL;

test("git listing: merge commit of the PR head → its exact change set; renames keep both paths", () => {
  assert.deepEqual(parseNameStatus(z("M", "docs/a.md", "R087", "docs/old.md", "docs/new.md", "D", "docs/gone.md", "A", "docs/n.md")), [
    { filename: "docs/a.md", status: "modified" },
    { filename: "docs/new.md", status: "renamed", previous_filename: "docs/old.md" },
    { filename: "docs/gone.md", status: "removed" },
    { filename: "docs/n.md", status: "added" },
  ]);
  assert.deepEqual(parseNameStatus(z("T", "docs/a.md", "C100", "docs/a.md", "docs/b.md", "X", "docs/c.md")).map((f) => f.status),
    ["changed", "copied", "unknown:X"]);
  assert.throws(() => parseNameStatus("R100" + NUL + "docs/old.md" + NUL), /without both paths/);
  assert.deepEqual(parseNameStatus(""), []);
  const git = fakeGit({ nameStatus: z("M", "docs/a.md", "R100", "docs/x.md", "docs/y.md"), nameOnly: z("docs/a.md", "docs/y.md") });
  const r = planScope({ event: "pull_request", headSha: PRHEAD, git });
  assert.equal(r.scope, DOCS_MD);
  assert.equal(r.files.length, 2);
});

test("listing errors and non-PR events are full; the plan never throws", () => {
  const ok = { nameStatus: z("M", "docs/a.md"), nameOnly: z("docs/a.md") };
  const plan = (o, headSha = PRHEAD, event = "pull_request") => planScope({ event, headSha, git: fakeGit({ ...ok, ...o }) }).scope;
  assert.equal(plan({}), DOCS_MD, "control: the same PR is docs-md when everything checks out");
  assert.equal(plan({ parents: `${HEAD} ${BASE}` }), FULL, "HEAD is not a merge commit");
  assert.equal(plan({}, "d".repeat(40)), FULL, "the merge commit is not of this PR's head");
  assert.equal(plan({}, ""), FULL, "PR head unknown");
  assert.equal(plan({ fail: "diff" }), FULL, "git diff fails");
  assert.equal(plan({ fail: "rev-list" }), FULL, "git rev-list fails");
  assert.equal(plan({ nameOnly: z("docs/a.md", "app.js") }), FULL, "independent count disagrees (a path went missing in parsing)");
  assert.equal(plan({ nameStatus: "R100" + NUL + "docs/a.md" + NUL }), FULL, "truncated record");
  assert.equal(plan({}, PRHEAD, "push"), FULL);
  assert.equal(plan({}, PRHEAD, "workflow_dispatch"), FULL);
  assert.equal(plan({}, PRHEAD, null), FULL, "no event");
});

test("the fast-path re-check refuses anything but a valid docs-md list (red, never green)", () => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64");
  assert.equal(recheck(b64([f("docs/a.md")])).ok, true);
  assert.equal(recheck(b64([f("docs/a.md"), f("app.js")])).ok, false);
  assert.equal(recheck(b64([])).ok, false);
  assert.equal(recheck("").ok, false);
  assert.equal(recheck("%%%not-base64%%%").ok, false);
  assert.equal(recheck(Buffer.from("{").toString("base64")).ok, false);
});

test("step 1: a draft pull request is draft-deferred — only the exact string \"true\", only for pull_request, before anything else", () => {
  const calls = [];
  const code = { nameStatus: z("M", "app.js"), nameOnly: z("app.js"), calls };
  const docs = { nameStatus: z("M", "docs/a.md"), nameOnly: z("docs/a.md") };
  const plan = (draft, o = code, event = "pull_request") => planScope({ event, headSha: PRHEAD, git: fakeGit(o), draft });
  const d = plan("true");
  assert.equal(d.scope, DRAFT_DEFERRED);
  assert.deepEqual(d.files, []);
  assert.equal(calls.length, 0, "a draft needs no change list");
  assert.equal(plan("true", docs).scope, DRAFT_DEFERRED, "a docs-only draft is deferred too: a draft is never green");
  for (const v of ["false", "", undefined, null, "TRUE", "True", " true", "1", true]) {
    assert.equal(plan(v).scope, FULL, `draft=${JSON.stringify(v)} → the normal path (code → full)`);
    assert.equal(plan(v, docs).scope, DOCS_MD, `draft=${JSON.stringify(v)} → the normal path (docs → docs-md, D-241 unchanged)`);
  }
  assert.equal(plan("true", code, "push").scope, FULL, "push is always full");
  assert.equal(plan("true", code, "workflow_dispatch").scope, FULL, "dispatch is always full");
  // The fast-path re-check never accepts a deferred plan's empty list.
  assert.equal(recheck("").ok, false);
});

test("step 1: the plan command line reads DRAFT from the environment and writes scope=draft-deferred", () => {
  const dir = mkdtempSync(join(tmpdir(), "scope-cli-"));
  try {
    const out = join(dir, "github_output");
    const script = new URL("../isolated/scope.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
    const run = (draft) => spawnSync(process.execPath, [script, "plan"], { encoding: "utf8", env: { PATH: process.env.PATH, EVENT: "pull_request", HEAD_SHA: "c".repeat(40), DRAFT: draft, GITHUB_OUTPUT: out } });
    const r = run("true");
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(out, "utf8"), /^scope=draft-deferred\nfiles_b64=\n$/);
    assert.match(r.stdout, /isolated scope: draft-deferred/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("workflow: the check runs on both paths, only the exact value skips, the guard still runs first", () => {
  const wf = readFileSync(new URL("../../.github/workflows/isolated-e2e.yml", import.meta.url), "utf8");
  const job = wf.slice(wf.indexOf("\n  isolated-e2e:\n"));
  // No job-level `if:` — the matrix job (and so the check name) exists on every pull request.
  assert.doesNotMatch(job.slice(0, job.indexOf("    steps:")), /\n    if:/);
  // F10-B2: the production-mirror entries keep the exact name "isolated-e2e (run N)"; only the one
  // K1-lane entry (matrix.profile == 'k1') gets the suffix ", K1-testprofil".
  // PR #664: the introduction-lane entry (matrix.profile == 'introduction') gets ", introduktion-testprofil".
  assert.match(job, /name: isolated-e2e \(run \$\{\{ matrix\.run \}\}\$\{\{ matrix\.profile == 'k1' && ', K1-testprofil' \|\| matrix\.profile == 'introduction' && ', introduktion-testprofil' \|\| '' \}\}\)/);
  const steps = job.split("\n      - ").slice(1);
  const name = (s) => (s.match(/^(?:name|uses): (.*)/) ?? [])[1] ?? "";
  // Step 1: the draft step comes RIGHT AFTER the guard (the guard stays the first step that runs anything), runs only
  // for the exact value, and fails. Nothing may run past its failure except the always()/failure() steps.
  const DRAFT_STEP = "Draft PR — full isolated E2E deferred until the first push after ready for review (fails closed, never green)";
  const di = steps.findIndex((s) => name(s) === DRAFT_STEP);
  assert.ok(di > 0 && name(steps[di - 1]).startsWith("Guard —"), "the draft step directly follows the guard");
  assert.ok(steps.slice(0, di).every((s) => /^(?:uses: actions\/(?:checkout|setup-node)@|name: Guard —)/.test(s)), "before it: only checkout, setup-node and the guard");
  assert.match(steps[di], /\n        if: needs\.plan\.outputs\.scope == 'draft-deferred'\n/);
  assert.match(steps[di], /\n          exit 1\n/);
  assert.equal(steps.filter((s) => s.includes("draft-deferred")).length, 1, "only the draft step reads the value");
  assert.doesNotMatch(job, /continue-on-error|cancelled\(\)|!failure|success\(\) \|\|/, "no step may run past the draft step's failure");
  for (const s of steps) {
    const n = name(s);
    if (n === DRAFT_STEP) continue;
    if (/^actions\/(checkout|setup-node)@/.test(n) || n.startsWith("Guard —")) { assert.doesNotMatch(s, /\n        if:/, n); continue; }
    if (n.startsWith("Docs-only fast path")) { assert.match(s, /\n        if: needs\.plan\.outputs\.scope == 'docs-md'\n/); continue; }
    // D-261: the one step that writes main's Playwright cache — skipped on docs-md like the rest, and
    // additionally only on a miss of a push to main. Not a check: skipping it never skips a test.
    if (n === "Save Playwright browser and apt cache") {
      assert.ok(s.includes("\n        if: needs.plan.outputs.scope != 'docs-md' && steps.pwcache.outputs.cache-hit != 'true' && github.event_name == 'push' && github.ref == 'refs/heads/main'\n"), n);
      continue;
    }
    // F10-B2 K1 lane / PR #664 introduction lane: the frontend suite runs in every production-mirror entry and is
    // skipped ONLY in the test-profile entries (which run the isolated specs). Nothing else may skip.
    if (n === "Existing Playwright suite against the isolated stack") {
      assert.ok(s.includes("\n        if: needs.plan.outputs.scope != 'docs-md' && matrix.profile == 'production'\n"), n);
      continue;
    }
    // PR #664: the introduction chain runs ONLY in the introduction lane (and must run completely there).
    // F11-B: likewise the visible introduction (real browser, three engines), ONLY in the introduction lane.
    // F11-C: and the real Arkivskabet game — its build and its E2E — ONLY in the introduction lane.
    if (n === "Introduction E2E — the chain must run completely (introduction lane)" || n === "Visible introduction E2E — Chromium, Firefox and WebKit (introduction lane)"
      || n === "Real Arkivskabet game — build it for the isolated F3 host (introduction lane)" || n === "Real Arkivskabet E2E — the actual game, bridge/3, Chromium, Firefox and WebKit (introduction lane)") {
      assert.ok(s.includes("\n        if: needs.plan.outputs.scope != 'docs-md' && matrix.profile == 'introduction'\n"), n);
      continue;
    }

    // A4: the provisioning check against the local stack runs in every production-mirror entry, after the
    // suite (its slots 1–3 never touch the suite's slot-0 accounts). Pinned in full by ci-e2e-prod-provision.
    if (n === "Provisioning (A4) against the isolated stack — dry-run, apply, refusal, resumption") {
      assert.ok(s.includes("\n        if: needs.plan.outputs.scope != 'docs-md' && matrix.profile == 'production'\n"), n);
      continue;
    }
    // Workflow-trin 1 (D-385): the aggregate check "isolated-e2e (alle baner)" is its own job after the lanes. Its
    // decision step must run on EVERY path, docs-md included (a docs-only change concludes the lanes success with
    // their steps skipped, and the aggregate must still read the job list) — so it may carry no `if:` at all.
    if (n === "Every required isolated lane must exist and have passed") { assert.doesNotMatch(s, /\n        if:/, n); continue; }
    // Every other step: skipped ONLY for the exact value "docs-md"; any other value runs it (and after the draft
    // step's failure, GitHub's implicit success() skips every one without always()/failure()).
    assert.match(s, /\n        if: (?:(?:always|failure)\(\) && )?needs\.plan\.outputs\.scope != 'docs-md'\n/, n);
  }
  // The always()/failure() steps that do run on a draft only report, upload or stop — and cannot fail the run green.
  for (const s of steps.filter((x) => /\n        if: (?:always|failure)\(\)/.test(x))) {
    assert.match(name(s), /^(?:Diagnostics \(on failure\)|Upload report|Stop local Supabase)$/, name(s));
    // …and they can only report, upload or stop: no install, no test runner, no script in their `run:`.
    const body = s.includes("\n        run:") ? s.slice(s.indexOf("\n        run:")) : "";
    assert.doesNotMatch(body, /\b(?:npm|npx|node|playwright|pnpm|deno)\b/, name(s));
    assert.ok(body !== "" || /\n        uses: actions\/upload-artifact@v4\n/.test(s), `${name(s)}: either a short run or the upload action`);
  }
  assert.ok(steps.findIndex((s) => name(s).startsWith("Guard —")) < steps.findIndex((s) => name(s).startsWith("Docs-only fast path")));
  // The plan reads the change set from the merge commit (depth 2) — no token, no secret, no extra
  // permission; its scope is computed by scope.mjs alone.
  const plan = wf.slice(wf.indexOf("\n  plan:\n"), wf.indexOf("\n  isolated-e2e:\n"));
  assert.match(plan, /- uses: actions\/checkout@v4\n        with:\n          fetch-depth: 2\n/);
  assert.match(plan, /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(plan, /\n          DRAFT: \$\{\{ github\.event\.pull_request\.draft \}\}\n/);
  // Step 1: the full run comes from the first push after "ready for review", NEVER from the ready_for_review event:
  // that event starts a second run on the same head, every check of this workflow then exists twice, and
  // tools/merge/merge-pr.ps1 refuses a head with two check runs of one name (observed on #813). The default types stay.
  const on = wf.slice(wf.indexOf("\non:\n"), wf.indexOf("\npermissions:"));
  assert.match(on, /\n  pull_request:\n    branches: \[ main \]\n  push:/);
  const onCode = on.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n"); // comments may explain the rule
  assert.doesNotMatch(onCode, /\btypes:|ready_for_review|converted_to_draft/);
  // ...and the merge tool keeps its duplicate refusal (the reason this workflow must not add a same-head event).
  const mergeTool = readFileSync(new URL("../../tools/merge/merge-pr.ps1", import.meta.url), "utf8");
  assert.ok(mergeTool.includes("if ($hits.Count -ne 1) { Test-Value \"check '$name' antal kørsler\" 1 $hits.Count; continue }"), "merge-pr.ps1: præcis én kørsel pr. checknavn");
  assert.doesNotMatch(plan, /TOKEN|secrets\.|permissions:/);
  assert.match(wf, /run: node tests\/isolated\/scope\.mjs plan/);
  assert.match(wf, /scope: \$\{\{ steps\.scope\.outputs\.scope \}\}/);
});
