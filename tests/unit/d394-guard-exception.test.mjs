// The D-394 exception to the teacher_spotlights ordering guard is narrow: exact name, exact bytes, and only a
// read-only SECURITY DEFINER re-definition of get_classroom_leaderboard(). See tests/support/d394-guard-exception.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { D394_FILE, isReviewedD394, onlyReviewedLeaderboardRead, D396_LEADERBOARD_FILE, isReviewedLeaderboardRedefinition } from "../support/d394-guard-exception.mjs";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "migrations");
const REAL = readFileSync(join(DIR, D394_FILE), "utf8");
const fn = (extra = "") => "CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()\nRETURNS TABLE (x text)\n" +
  "LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''\nAS $function$\nBEGIN\n  RETURN QUERY SELECT ts.message FROM public.teacher_spotlights ts;\nEND;\n$function$;\n" + extra;

test("the shipped D-394 file is the reviewed one and is exempt", () => {
  assert.equal(isReviewedD394(DIR, D394_FILE), true);
  assert.equal(onlyReviewedLeaderboardRead(REAL), true);
});

test("the exemption needs the exact name and the exact bytes", () => {
  const d = mkdtempSync(join(tmpdir(), "d394-"));
  writeFileSync(join(d, "20991231000000_copy.sql"), REAL);
  assert.equal(isReviewedD394(d, "20991231000000_copy.sql"), false, "a copy under another name is not exempt");
  writeFileSync(join(d, D394_FILE), REAL + "\n-- edited\n");
  assert.equal(isReviewedD394(d, D394_FILE), false, "any edit voids the exemption");
});

test("the narrowing rule: only a SECURITY DEFINER re-definition of the leaderboard, nothing that widens access", () => {
  assert.equal(onlyReviewedLeaderboardRead(fn()), true);
  for (const extra of [
    "CREATE POLICY p ON public.teacher_spotlights FOR SELECT TO authenticated USING (true);",
    "GRANT SELECT ON public.teacher_spotlights TO authenticated;",
    "REVOKE ALL ON public.teacher_spotlights FROM service_role;",
    "ALTER TABLE public.teacher_spotlights DISABLE ROW LEVEL SECURITY;",
    "SELECT 1;",
  ]) assert.equal(onlyReviewedLeaderboardRead(fn(extra)), false, extra);
  assert.equal(onlyReviewedLeaderboardRead(fn().replace("SECURITY DEFINER", "SECURITY INVOKER")), false, "invoker reads would need a policy");
  assert.equal(onlyReviewedLeaderboardRead(fn().replace("get_classroom_leaderboard", "get_everything")), false, "another function");
  assert.equal(onlyReviewedLeaderboardRead(fn().replace("SELECT ts.message", "DELETE FROM public.teacher_spotlights; SELECT ts.message")), false, "a write inside the body");
});

test("D-396's leaderboard re-definition is the second reviewed entry, under the same conditions", () => {
  assert.equal(isReviewedLeaderboardRedefinition(DIR, D396_LEADERBOARD_FILE), true);
  assert.equal(isReviewedLeaderboardRedefinition(DIR, D394_FILE), true);
  assert.equal(isReviewedD394(DIR, D396_LEADERBOARD_FILE), false, "the D-394 entry does not cover it");
  const real = readFileSync(join(DIR, D396_LEADERBOARD_FILE), "utf8");
  assert.equal(onlyReviewedLeaderboardRead(real), true);
  const d = mkdtempSync(join(tmpdir(), "d396-"));
  writeFileSync(join(d, D396_LEADERBOARD_FILE), real + "\n-- edited\n");
  assert.equal(isReviewedLeaderboardRedefinition(d, D396_LEADERBOARD_FILE), false, "any edit voids the exemption");
  writeFileSync(join(d, "20991231000000_copy.sql"), real);
  assert.equal(isReviewedLeaderboardRedefinition(d, "20991231000000_copy.sql"), false, "a copy under another name is not exempt");
});
