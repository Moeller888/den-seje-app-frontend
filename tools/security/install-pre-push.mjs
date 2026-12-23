// SEC-KEY-01 — opt-in installer for the pre-push secret scan
// ---------------------------------------------------------------------------
//   node tools/security/install-pre-push.mjs           install .githooks/pre-push into this clone
//   node tools/security/install-pre-push.mjs --check   report whether it is installed (changes nothing)
//
// It copies the tracked hook into the directory git actually runs hooks from (`git rev-parse
// --git-path hooks`, which honours core.hooksPath and is shared by every worktree of the clone). It
// never changes git config, and it never overwrites a DIFFERENT existing pre-push hook: that one
// belongs to someone, so the installer stops and says so instead.
// ---------------------------------------------------------------------------

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, isAbsolute } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
export const SOURCE = join(REPO, ".githooks", "pre-push");

export function hooksDir(cwd = REPO) {
  const r = spawnSync("git", ["rev-parse", "--git-path", "hooks"], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error("not a git repository: " + (r.stderr || "").trim());
  const p = r.stdout.trim();
  return isAbsolute(p) ? p : resolve(cwd, p);
}

/** "installed" | "absent" | "different" — what is at the hook path compared with the tracked hook. */
export function hookState(target, source = SOURCE) {
  if (!existsSync(target)) return "absent";
  const norm = (s) => s.replace(/\r\n/g, "\n");
  return norm(readFileSync(target, "utf8")) === norm(readFileSync(source, "utf8")) ? "installed" : "different";
}

function main(argv) {
  const target = join(hooksDir(), "pre-push");
  const state = hookState(target);
  if (argv.includes("--check")) {
    console.log(`pre-push secret scan: ${state} (${target})`);
    process.exit(state === "installed" ? 0 : 1);
  }
  if (state === "installed") { console.log("✔ pre-push secret scan is already installed: " + target); return; }
  if (state === "different") {
    console.error("✖ a different pre-push hook already exists: " + target +
      "\n  It is left untouched. Merge the two by hand, or remove that hook yourself, then re-run.");
    process.exit(1);
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, readFileSync(SOURCE, "utf8").replace(/\r\n/g, "\n"));
  try { chmodSync(target, 0o755); } catch { /* Windows: git for Windows runs hooks without the mode bit */ }
  console.log("✔ installed pre-push secret scan: " + target +
    "\n  Needs the pinned scanner once per clone: node tools/security/fetch-gitleaks.mjs");
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try { main(process.argv.slice(2)); } catch (e) { console.error("✖ install-pre-push failed:", e.message); process.exit(2); }
}
