// The ONE reviewed exception the teacher_spotlights ordering guard makes for D-394
// (20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql).
//
// tests/unit/teacher-spotlights-read-scope.test.mjs asserts that the read-scope migration sorts after every
// migration that names teacher_spotlights, so no later file can quietly re-open the table. D-394 sorts later and
// names the table, but only to READ it inside the SECURITY DEFINER function get_classroom_leaderboard() — the
// read path that guard's own header requires ("every legitimate read goes through a SECURITY DEFINER RPC") — and
// it NARROWS what that function returns (the message only on the pupil's own row). It is exempt only while ALL hold:
//   1. it is exactly this file name;
//   2. the file is byte-identical to the reviewed version (SHA-256 recorded in docs/decisions/D-394.md);
//   3. its executable SQL is exactly one statement, a CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()
//      that is SECURITY DEFINER, and it holds no POLICY, GRANT, REVOKE, ALTER, DROP, INSERT, UPDATE, DELETE or
//      TRUNCATE anywhere.
// Any edit voids (2); a copy under another name fails (1). (3) is checked separately so the rule itself is
// testable (tests/unit/d394-guard-exception.test.mjs). This is not a rule that functions reading the table are safe.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { executableStatements } from "./d237-guard-exception.mjs";

export const D394_FILE = "20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql";
export const D394_SHA256 = "a1227893e2f166d08ad4ae80cf71421b9680211c5a90945d75d9f47f38819eff";

const FORBIDDEN = /\b(POLICY|GRANT|REVOKE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE)\b/i;

/** Executable SQL without -- comment lines, whitespace collapsed (dollar-quoted body included). */
function executable(sql) {
  return sql.split(/\r?\n/).filter((l) => !l.trim().startsWith("--")).join("\n").replace(/\s+/g, " ").trim();
}

/** Whether SQL is only the reviewed read-only re-definition of get_classroom_leaderboard(). */
export function onlyReviewedLeaderboardRead(sql) {
  const body = executable(sql);
  if (FORBIDDEN.test(body)) return false;
  // The function body contains ';' inside its dollar quotes, so count statements outside them.
  const outside = body.replace(/\$([A-Za-z0-9_]*)\$[\s\S]*?\$\1\$/g, "$$BODY$$");
  const statements = executableStatements(outside);
  return statements.length === 1
    && /^CREATE OR REPLACE FUNCTION public\.get_classroom_leaderboard\(\) /i.test(statements[0])
    && /\bSECURITY DEFINER\b/i.test(statements[0]);
}

/** Whether the migration `name` in `dir` is the reviewed D-394 file that the ordering guard exempts. */
export function isReviewedD394(dir, name) {
  if (name !== D394_FILE) return false;
  const bytes = readFileSync(join(dir, name));
  if (createHash("sha256").update(bytes).digest("hex") !== D394_SHA256) return false;
  return onlyReviewedLeaderboardRead(bytes.toString("utf8"));
}

// The SAME kind of exception, reviewed separately, for D-396's re-definition of get_classroom_leaderboard() (a pupil's
// "Min klasse" becomes the pupil plus social_same_class; teacher branch and spotlight join unchanged — it only NARROWS).
// Same three conditions; its SHA-256 is recorded in docs/decisions/D-396.md. The list is closed: a new file needs its own entry.
export const D396_LEADERBOARD_FILE = "20261203220400_classroom_leaderboard_social_class_d396.sql";
export const D396_LEADERBOARD_SHA256 = "ee35da5e8a9efa437ddc071dea3569e69e28613cb016065f352b13ba5f991b7f";

/** Whether `name` is one of the reviewed leaderboard re-definitions (D-394 or D-396) the ordering guard exempts. */
export function isReviewedLeaderboardRedefinition(dir, name) {
  if (isReviewedD394(dir, name)) return true;
  if (name !== D396_LEADERBOARD_FILE) return false;
  const bytes = readFileSync(join(dir, name));
  if (createHash("sha256").update(bytes).digest("hex") !== D396_LEADERBOARD_SHA256) return false;
  return onlyReviewedLeaderboardRead(bytes.toString("utf8"));
}
