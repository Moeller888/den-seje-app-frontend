// D-391 F5 — the app uses no Supabase Realtime, and nothing may start using it without a D-391 review.
//
// Realtime would be a pupil-to-pupil channel by construction (Broadcast/Presence carry whatever a client sends), so it
// falls under the permanent ban on pupil free text. Today the repo has no channel, no realtime.messages policy, no
// publication table and no server-side realtime send. This test fails as soon as any of those appears, in:
//   - migrations (comments stripped): a policy on realtime.messages, a change of the supabase_realtime publication,
//     realtime.send / realtime.broadcast_changes;
//   - frontend and edge code: a Realtime channel (.channel( / removeChannel / getChannels).
// The project-level Realtime setting is not in the repo; its required state is documented in D-391 and is an owner action.
// To pass, a change must be reviewed against D-391 and registered in REVIEWED below with the decision number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const rel = (p, root = ROOT) => relative(root, p).split("\\").join("/");

// path → decision that reviewed its Realtime use against D-391. Empty: nothing is approved.
const REVIEWED = Object.freeze({});

const SQL_RULES = [
  [/\bPOLICY\b[^;]*\bON\s+"?realtime"?\."?messages"?/i, "a policy on realtime.messages"],
  [/\bPUBLICATION\s+"?supabase_realtime"?/i, "a change of the supabase_realtime publication"],
  [/\brealtime\.(send|broadcast_changes)\s*\(/i, "a server-side realtime send"],
];
const CODE_RULES = [
  [/\.channel\s*\(/, "a Realtime channel"],
  [/\b(removeChannel|removeAllChannels|getChannels)\s*\(/, "a Realtime channel API"],
];

const stripSql = (s) => s.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
const SKIP_DIRS = new Set(["node_modules", ".git", "tests", "tools", "docs", "dist-cloudflare", "adventure-engine", "test-results",
  "playwright-report", "founder", "log2", "supabase"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p, out); }
    else if (/\.(m?js|html|ts)$/.test(name)) out.push(p);
  }
  return out;
}

export function realtimeFindings(root = ROOT) {
  const found = [];
  const mig = join(root, "supabase", "migrations");
  for (const f of readdirSync(mig).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = stripSql(readFileSync(join(mig, f), "utf8"));
    for (const [re, what] of SQL_RULES) if (re.test(sql)) found.push({ file: "supabase/migrations/" + f, what });
  }
  const code = walk(root);
  const fnDir = join(root, "supabase", "functions");
  try { code.push(...walk(fnDir)); } catch { /* no edge functions */ }
  for (const p of code) {
    const src = readFileSync(p, "utf8");
    for (const [re, what] of CODE_RULES) if (re.test(src)) found.push({ file: rel(p, root), what });
  }
  return found;
}

test("D-391 F5: no Realtime surface exists outside a reviewed decision", () => {
  const open = realtimeFindings().filter((f) => !REVIEWED[f.file]);
  assert.deepEqual(open, [], "Realtime would be a pupil-to-pupil channel: review it against D-391 (docs/decisions/D-391.md, F5) " +
    "and register the file in REVIEWED with its decision before using it");
});

test("D-391 F5: the scanner detects each kind of Realtime surface (and ignores comments)", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const root = mkdtempSync(join(tmpdir(), "d391-rt-"));
  mkdirSync(join(root, "supabase", "migrations"), { recursive: true });
  mkdirSync(join(root, "supabase", "functions", "x"), { recursive: true });
  mkdirSync(join(root, "js"));
  const w = (p, s) => writeFileSync(join(root, p), s);
  w("supabase/migrations/20990101000000_a.sql", "-- CREATE POLICY p ON realtime.messages\nSELECT 1;");
  assert.deepEqual(realtimeFindings(root).filter((f) => f.file.endsWith(".sql")), [], "a SQL comment is not a surface");
  w("supabase/migrations/20990102000000_b.sql", "CREATE POLICY p ON realtime.messages FOR SELECT TO authenticated USING (true);");
  w("supabase/migrations/20990103000000_c.sql", "ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;");
  w("supabase/migrations/20990104000000_d.sql", "SELECT realtime.send('{}'::jsonb, 'e', 'room', false);");
  w("js/chat.js", "supabase.channel('room').on('broadcast', {}, () => {}).subscribe();");
  w("supabase/functions/x/index.ts", "await client.removeChannel(ch);");
  const found = realtimeFindings(root).map((f) => f.file).sort();
  for (const f of ["supabase/migrations/20990102000000_b.sql", "supabase/migrations/20990103000000_c.sql",
    "supabase/migrations/20990104000000_d.sql", "js/chat.js", "supabase/functions/x/index.ts"]) assert.ok(found.includes(f), f);
});
