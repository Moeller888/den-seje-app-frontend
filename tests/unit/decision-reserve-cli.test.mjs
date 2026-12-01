// T5: the CLI of tools/decisions/reserve.mjs must reject every malformed argument BEFORE any git call.
//
// A typo such as `--dryrun` used to fall through to a real reservation (annotated tag + push to origin).
// Every case runs `main()` with an injected git recorder: no git command is executed, nothing is pushed.
//
//   1. malformed arguments → exit 64, a message naming the problem and the correct syntax, 0 git calls
//   2. --help → exit 0, 0 git calls, examples
//   3. valid documented calls keep working: --dry-run only reads, a reservation tags and pushes exactly once
//   4. the parser is structural (node:util parseArgs, strict), never a text filter
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { main, parseCli, EXIT, USAGE } from "../../tools/decisions/reserve.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// A synthetic origin that answers every read and accepts every write. It only records the calls.
function recorder() {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    const cmd = args[0];
    if (cmd === "show") return { status: 0, stdout: "", stderr: "" };
    if (cmd === "ls-tree") return { status: 0, stdout: "D-300.md\n", stderr: "" };
    if (cmd === "ls-remote" && args.length > 3 && !String(args[3]).includes("*")) return { status: 0, stdout: `x\trefs/tags/${args[3]}\n`, stderr: "" };
    if (cmd === "ls-remote") return { status: 0, stdout: "x\trefs/tags/d-number/D-301\n", stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  };
  return { git, calls };
}
const WRITES = new Set(["tag", "push"]);
const READS = new Set(["fetch", "ls-remote", "show", "ls-tree"]);

function run(argv) {
  const { git, calls } = recorder();
  const out = []; const err = [];
  const code = main(argv, { git, out: (s) => out.push(s), err: (s) => err.push(s), now: new Date("2026-12-01T00:00:00Z") });
  return { code, calls, out: out.join("\n"), err: err.join("\n") };
}

const OK = ["--owner", "t", "--task", "x"];

// ── 1. malformed arguments: exit 64, no git call at all ─────────────────────────────────────
const BAD = [
  ["typo --dryrun", [...OK, "--dryrun"], /--dryrun/],
  ["typo --dry_run", [...OK, "--dry_run"], /--dry_run/],
  ["--dry-run=1 (a switch takes no value)", [...OK, "--dry-run=1"], /--dry-run/],
  ["--dry-run=true", [...OK, "--dry-run=true"], /--dry-run/],
  ["--dry-run= (empty inline value)", [...OK, "--dry-run="], /--dry-run/],
  ["-n (not a documented alias)", [...OK, "-n"], /-n/],
  ["-h (not a documented alias)", ["-h"], /-h/],
  ["unknown option --force", [...OK, "--force"], /--force/],
  ["unknown option --yes", [...OK, "--yes"], /--yes/],
  ["prefix of an option is not expanded (--own)", ["--own", "t", "--task", "x"], /--own/],
  ["wrong case (--Dry-Run)", [...OK, "--Dry-Run"], /--Dry-Run/],
  ["single-dash long option (-dry-run)", [...OK, "-dry-run"], /-d|-dry-run/],
  ["extra positional argument", [...OK, "--dry-run", "ekstra"], /ekstra/],
  ["positional before options", ["reserve", ...OK], /reserve/],
  ["argument terminator --", [...OK, "--", "--dry-run"], /--/],
  ["--task without a value (end of line)", ["--owner", "t", "--task"], /--task/],
  ["--task followed by another flag", ["--owner", "t", "--task", "--dry-run"], /--task/],
  ["--owner followed by another flag", ["--owner", "--task", "x"], /--owner/],
  ["--task given an inline flag (--task=--dry-run)", ["--owner", "t", "--task=--dry-run"], /--task/],
  ["--owner=t inline form (not documented)", ["--owner=t", "--task", "x"], /--owner/],
  ["--task empty string", ["--owner", "t", "--task", ""], /--task/],
  ["--owner missing", ["--task", "x"], /--owner/],
  ["--task missing", ["--owner", "t"], /--task/],
  ["no arguments at all", [], /--owner/],
  ["duplicate --owner", ["--owner", "a", "--owner", "b", "--task", "x"], /--owner.*more than once|more than once.*--owner/],
  ["duplicate --task", ["--owner", "t", "--task", "x", "--task", "y"], /--task.*more than once|more than once.*--task/],
  ["duplicate --dry-run", [...OK, "--dry-run", "--dry-run"], /--dry-run.*more than once|more than once.*--dry-run/],
  ["--help combined with other arguments", ["--help", ...OK], /--help/],
  ["invalid owner (rejected by the CLI, not after git)", ["--owner", "bad name;", "--task", "x"], /--owner/],
  ["task with a line break", ["--owner", "t", "--task", "a\nb"], /--task/],
  ["task longer than 300 characters", ["--owner", "t", "--task", "x".repeat(301)], /--task/],
];
for (const [name, argv, re] of BAD) {
  test(`rejected: ${name} → exit 64, 0 git calls`, () => {
    const r = run(argv);
    assert.equal(r.code, EXIT.USAGE, `exit ${r.code}; err=${r.err}`);
    assert.equal(r.calls.length, 0, `git was called: ${JSON.stringify(r.calls)}`);
    assert.match(r.err, re, r.err);
    assert.match(r.err, /usage: node tools\/decisions\/reserve\.mjs --owner <terminal> --task "<short task>" \[--dry-run\]/i, "message shows the correct syntax");
    assert.equal(r.out, "", "nothing on stdout for a usage error");
  });
}

test("EXIT codes are the documented ones (0 ok/dry-run · 1 git/network · 64 usage)", () => {
  assert.deepEqual(EXIT, { OK: 0, GIT: 1, USAGE: 64 });
  const head = readFileSync(join(ROOT, "tools/decisions/reserve.mjs"), "utf8").split("\n").slice(0, 30).join("\n");
  assert.match(head, /0\s.*dry-run/i); assert.match(head, /\b1\b.*git/i); assert.match(head, /\b64\b.*usage/i);
});

// ── 2. --help ───────────────────────────────────────────────────────────────────────────────
test("--help → exit 0, 0 git calls, shows examples", () => {
  const r = run(["--help"]);
  assert.equal(r.code, EXIT.OK); assert.equal(r.calls.length, 0);
  assert.match(r.out, /--dry-run/); assert.match(r.out, /example/i); assert.equal(r.out, USAGE);
});

// ── 3. documented, valid calls are unchanged ────────────────────────────────────────────────
test("valid --dry-run (at the end) only reads", () => {
  const r = run([...OK, "--dry-run"]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.ok(r.calls.length > 0);
  for (const c of r.calls) assert.ok(READS.has(c[0]) && !WRITES.has(c[0]), JSON.stringify(c));
  assert.match(r.out, /next free: D-302 \(dry run, nothing reserved\)/);
});
test("valid --dry-run in any position only reads", () => {
  for (const argv of [["--dry-run", ...OK], ["--owner", "t", "--dry-run", "--task", "x"], ["--task", "x", "--owner", "t", "--dry-run"]]) {
    const r = run(argv);
    assert.equal(r.code, EXIT.OK, `${argv.join(" ")}: ${r.err}`);
    assert.equal(r.calls.filter((c) => WRITES.has(c[0])).length, 0, argv.join(" "));
  }
});
test("valid reservation (documented form) tags and pushes exactly once, unchanged", () => {
  const r = run(["--owner", "den-seje-app-47", "--task", "T5 test: æøå bevares"]);
  assert.equal(r.code, EXIT.OK, r.err);
  const tags = r.calls.filter((c) => c[0] === "tag"); const pushes = r.calls.filter((c) => c[0] === "push");
  assert.equal(tags.length, 1); assert.equal(pushes.length, 1);
  assert.deepEqual(tags[0].slice(0, 4), ["tag", "-a", "d-number/D-302", "origin/main"]);
  assert.match(tags[0][5], /task: T5 test: æøå bevares/);
  assert.deepEqual(pushes[0], ["push", "origin", "refs/tags/d-number/D-302"]);
  assert.match(r.out, /reserved D-302 \(tag d-number\/D-302\)/);
});
test("a task text that merely contains dashes or spaces is still accepted", () => {
  const r = run(["--owner", "t", "--task", "fix x -- y --dry-run inside text", "--dry-run"]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(r.calls.filter((c) => WRITES.has(c[0])).length, 0);
});
test("a git failure is exit 1 (not 64) and reports the error", () => {
  const out = []; const err = [];
  const code = main([...OK, "--dry-run"], { git: () => ({ status: 128, stdout: "", stderr: "network down" }), out: (s) => out.push(s), err: (s) => err.push(s) });
  assert.equal(code, EXIT.GIT); assert.match(err.join("\n"), /network down/);
});

// ── 4. structural parser ────────────────────────────────────────────────────────────────────
test("parseCli returns a plain, fully-specified result for valid input", () => {
  assert.deepEqual(parseCli(["--owner", "t", "--task", "x"]), { help: false, owner: "t", task: "x", dryRun: false });
  assert.deepEqual(parseCli(["--owner", "t", "--task", "x", "--dry-run"]), { help: false, owner: "t", task: "x", dryRun: true });
  assert.deepEqual(parseCli(["--help"]), { help: true, owner: null, task: null, dryRun: false });
});
test("the CLI uses node:util parseArgs in strict mode and no ad-hoc includes()/indexOf() flag reading", () => {
  const src = readFileSync(join(ROOT, "tools/decisions/reserve.mjs"), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.match(src, /from "node:util"/);
  assert.match(src, /strict:\s*true/);
  assert.match(src, /allowPositionals:\s*false/);
  assert.doesNotMatch(src, /args\.includes\(|args\.indexOf\(/);
});
