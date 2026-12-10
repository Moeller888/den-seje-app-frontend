// D-110 / D-241: the isolated E2E's docs-only fast path (tests/isolated/scope.mjs). "docs-md" only for
// pure Markdown under docs/; every other change, every doubt and every error → "full". The workflow
// keeps the check `isolated-e2e (run 1)` on both paths and gates every heavy step on the exact value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scopeFor, recheck, planScope, pathsOf, parseNameStatus, DOCS_MD, FULL } from "../isolated/scope.mjs";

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
const fakeGit = ({ parents = `${HEAD} ${BASE} ${PRHEAD}`, nameStatus, nameOnly, fail } = {}) => (args) => {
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

// D-362 / #736: the only two steps of the virtual audio output (exact names).
const AUDIO_STEPS = [
  "Audio — the PulseAudio package cache (production lane)",
  "Audio — a virtual output for the browsers (PulseAudio null sink, production lane)",
];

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
  for (const s of steps) {
    const n = name(s);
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
    // D-362 / #736: the virtual audio output (a PulseAudio null sink) for the browsers of the production lane, whose
    // suite reads texts aloud in Firefox (no sound server on the runner → NS_ERROR_DOM_MEDIA_MEDIASINK_ERR). Exactly
    // these two steps, with exactly the production-lane condition of the suite they serve: no event condition (D-261),
    // no other lane. Skipping them elsewhere never skips a test — the K1 and introduction lanes do not run that suite.
    // Pinned in full by isolated-virtual-audio.test.mjs.
    if (AUDIO_STEPS.includes(n)) {
      assert.ok(s.includes("\n        if: needs.plan.outputs.scope != 'docs-md' && matrix.profile == 'production'\n"), n);
      continue;
    }
    // Workflow-trin 1 (D-385): the aggregate check "isolated-e2e (alle baner)" is its own job after the lanes. Its
    // decision step must run on EVERY path, docs-md included (a docs-only change concludes the lanes success with
    // their steps skipped, and the aggregate must still read the job list) — so it may carry no `if:` at all.
    if (n === "Every required isolated lane must exist and have passed") { assert.doesNotMatch(s, /\n        if:/, n); continue; }
    // Every other step: skipped ONLY for the exact value "docs-md"; any other value runs it.
    assert.match(s, /\n        if: (?:(?:always|failure)\(\) && )?needs\.plan\.outputs\.scope != 'docs-md'\n/, n);
  }
  // D-362 / #736: the audio exception is those two steps, once each, and no other step of the job touches the sound
  // server or its package cache — a third step under another name cannot start it in another lane. (Comment lines are
  // ignored: the explanation above the audio steps belongs to the step before them.)
  for (const audioName of AUDIO_STEPS) assert.equal(steps.filter((s) => name(s) === audioName).length, 1, audioName);
  for (const s of steps) {
    const code = s.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
    if (/virtual-audio|pulseaudio|pw-audio-apt|pactl/i.test(code)) {
      assert.ok(AUDIO_STEPS.includes(name(s)), `only the two audio steps touch the sound server: ${name(s)}`);
    }
  }
  assert.ok(steps.findIndex((s) => name(s).startsWith("Guard —")) < steps.findIndex((s) => name(s).startsWith("Docs-only fast path")));
  // The plan reads the change set from the merge commit (depth 2) — no token, no secret, no extra
  // permission; its scope is computed by scope.mjs alone.
  const plan = wf.slice(wf.indexOf("\n  plan:\n"), wf.indexOf("\n  isolated-e2e:\n"));
  assert.match(plan, /- uses: actions\/checkout@v4\n        with:\n          fetch-depth: 2\n/);
  assert.match(plan, /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.doesNotMatch(plan, /TOKEN|secrets\.|permissions:/);
  assert.match(wf, /run: node tests\/isolated\/scope\.mjs plan/);
  assert.match(wf, /scope: \$\{\{ steps\.scope\.outputs\.scope \}\}/);
});
