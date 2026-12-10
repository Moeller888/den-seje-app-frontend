// Contract guards for repeating questions once a pupil's unserved pool is exhausted.
// Offline, source-only: no network, no database, no production call.
//
// THE PROBLEM THESE GUARD AGAINST
// get_unserved_questions() excludes every question already instanced for a pupil. Once a pupil has
// answered all the questions available at their grade — 490 at grade 7 — it returns nothing and
// the quiz shows "ingen flere spørgsmål" permanently.
//
// THE RISK THE FIX INTRODUCES
// Re-serving an answered question means re-awarding for it. A pupil who has exhausted the pool
// knows every answer, so a full award would be an unbounded XP and coin faucet. These guards pin
// the reduced award and the things a repeat must NOT touch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATION = "supabase/migrations/20261002000000_quiz_repeat_when_pool_exhausted.sql";
const EDGE = "supabase/functions/get-next-question/index.ts";
const sql = () => readFileSync(join(REPO, MIGRATION), "utf8");
// Assertions run against EXECUTABLE SQL: the comments quote the old behaviour and name the things
// this migration must not do, so reading the prose would test the wrong text.
const stmts = () => sql()
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");
const edge = () => readFileSync(join(REPO, EDGE), "utf8");

// ── A model of the award rules ───────────────────────────────────────────────
// Deliberately not the real function: the smallest faithful model of the decision, so the
// difference between a first attempt and a repeat shows as behaviour rather than as a diff.
function award({ correct, repeatCount }) {
  const isRepeat = (repeatCount ?? 0) > 0;
  if (!correct) {
    return { xp: 0, coins: 0, accuracyCounters: false, questProgress: !isRepeat, streak: true };
  }
  return isRepeat
    ? { xp: 2,  coins: 0, accuracyCounters: false, questProgress: false, streak: true }
    : { xp: 10, coins: 5, accuracyCounters: true,  questProgress: true,  streak: true };
}

test("a first correct answer is unchanged: 10 XP, 5 coins, counters, quest progress", () => {
  assert.deepEqual(award({ correct: true, repeatCount: 0 }),
    { xp: 10, coins: 5, accuracyCounters: true, questProgress: true, streak: true });
});

test("a correct repeat earns 2 XP and nothing else", () => {
  const r = award({ correct: true, repeatCount: 1 });
  assert.equal(r.xp, 2);
  assert.equal(r.coins, 0, "coins would make the shop farmable on known answers");
  assert.equal(r.accuracyCounters, false,
    "counters feed the accuracy figure teachers read — re-answers must not inflate it");
  assert.equal(r.questProgress, false, "quest rewards are coins; repeats must not advance them");
});

test("the streak still counts a repeat — it measures showing up", () => {
  assert.equal(award({ correct: true,  repeatCount: 3 }).streak, true);
  assert.equal(award({ correct: false, repeatCount: 3 }).streak, true);
});

test("farming is bounded: repeating all 490 known answers yields XP only, never coins", () => {
  let xp = 0, coins = 0;
  for (let i = 0; i < 490; i++) {
    const r = award({ correct: true, repeatCount: 1 });
    xp += r.xp; coins += r.coins;
  }
  assert.equal(coins, 0, "no coin inflation is possible through repetition");
  assert.equal(xp, 980, "XP accrues at the reduced rate only");
  // The same 490 at the first-attempt rate would have been 4900 XP and 2450 coins.
  assert.ok(xp < 4900);
});

// ── Selection order ──────────────────────────────────────────────────────────

function pickRepeat(instances) {
  // incorrect first, then oldest answer first
  return [...instances]
    .filter((i) => i.answered && i.autoGraded && i.teacherScore == null)
    .sort((a, b) =>
      (a.wasCorrect === false ? 0 : 1) - (b.wasCorrect === false ? 0 : 1) ||
      new Date(a.answeredAt) - new Date(b.answeredAt))[0] ?? null;
}

test("an incorrectly answered question is chosen before a correct one", () => {
  const chosen = pickRepeat([
    { id: "old-correct",   answered: true, autoGraded: true, teacherScore: null, wasCorrect: true,  answeredAt: "2026-01-01" },
    { id: "new-incorrect", answered: true, autoGraded: true, teacherScore: null, wasCorrect: false, answeredAt: "2026-09-01" },
  ]);
  assert.equal(chosen.id, "new-incorrect",
    "pedagogy beats recency: what the pupil got wrong comes first");
});

test("within incorrect answers the oldest comes first", () => {
  const chosen = pickRepeat([
    { id: "recent", answered: true, autoGraded: true, teacherScore: null, wasCorrect: false, answeredAt: "2026-09-01" },
    { id: "oldest", answered: true, autoGraded: true, teacherScore: null, wasCorrect: false, answeredAt: "2026-02-01" },
  ]);
  assert.equal(chosen.id, "oldest");
});

test("teacher-graded and non-auto-graded work is never chosen", () => {
  assert.equal(pickRepeat([
    { id: "graded", answered: true, autoGraded: true,  teacherScore: 3,    wasCorrect: null, answeredAt: "2026-01-01" },
    { id: "long",   answered: true, autoGraded: false, teacherScore: null, wasCorrect: null, answeredAt: "2026-01-01" },
  ]), null, "reopening those would revert a graded answer to ungraded");
});

test("an unanswered question is never chosen as a repeat", () => {
  assert.equal(pickRepeat([
    { id: "open", answered: false, autoGraded: true, teacherScore: null, wasCorrect: null, answeredAt: null },
  ]), null);
});

// ── The migration ────────────────────────────────────────────────────────────

test("repeat_count is added as a non-null counter defaulting to zero", () => {
  assert.match(stmts(),
    /ALTER TABLE public\.question_instances\s*\n\s*ADD COLUMN IF NOT EXISTS repeat_count integer NOT NULL DEFAULT 0;/,
    "a constant default avoids a table rewrite on a live table");
});

test("the repeat RPC is SECURITY DEFINER with the project's pinned search_path", () => {
  const s = stmts();
  const at = s.indexOf("CREATE OR REPLACE FUNCTION public.request_repeat_question");
  assert.ok(at !== -1);
  const block = s.slice(at, s.indexOf("$$;", at));
  assert.match(block, /SECURITY DEFINER/);
  assert.match(block, /SET search_path = public, pg_temp/);
  assert.match(block, /v_uid\s+uuid\s*:=\s*\(SELECT auth\.uid\(\)\)/,
    "the identity must come from the verified JWT, never a parameter");
});

test("EXECUTE on the repeat RPC is closed by default and opened only to authenticated", () => {
  const s = stmts();
  assert.match(s, /REVOKE EXECUTE ON FUNCTION public\.request_repeat_question\(smallint, text\[\]\) FROM PUBLIC;/);
  assert.match(s, /REVOKE EXECUTE ON FUNCTION public\.request_repeat_question\(smallint, text\[\]\) FROM anon;/);
  assert.match(s, /GRANT\s+EXECUTE ON FUNCTION public\.request_repeat_question\(smallint, text\[\]\) TO authenticated;/);
  assert.ok(!/GRANT[^;]*request_repeat_question[^;]*TO\s+(anon|PUBLIC)/i.test(s));
});

test("a repeat is refused while the pupil already has an open question", () => {
  const s = stmts();
  assert.match(s, /IF EXISTS \(\s*\n\s*SELECT 1 FROM public\.question_instances qi\s*\n\s*WHERE qi\.student_id = v_uid AND qi\.answered = false\s*\n\s*\) THEN\s*\n\s*RETURN NULL;/,
    "otherwise the reset would violate idx_one_open_question");
});

test("a repeat is refused while any unserved question remains — verified server-side", () => {
  const s = stmts();
  const at = s.indexOf("Repeats are a last resort");
  // the guard mirrors get_unserved_questions' predicate and returns NULL if anything is left
  assert.match(s, /AND NOT EXISTS \(\s*\n\s*SELECT 1 FROM public\.question_instances qi\s*\n\s*WHERE qi\.student_id = v_uid AND qi\.question_id = q\.id\s*\n\s*\)\s*\n\s*\) THEN\s*\n\s*RETURN NULL;/,
    "a client must not be able to skip straight to repeats");
});

test("the candidate query keeps teacher-owned work out", () => {
  const s = stmts();
  assert.match(s, /AND qi\.teacher_score IS NULL/);
  assert.match(s, /AND q\.answer_format <> 'text'/);
  assert.match(s, /AND coalesce\(q\.answer_type, 'short'\) <> 'long'/);
  assert.match(s, /AND q\.is_active/);
});

test("the candidate order is incorrect-first, then oldest", () => {
  const s = stmts();
  assert.match(s, /ORDER BY\s*\n\s*\(qi\.was_correct IS NOT FALSE\),[\s\S]{0,120}qi\.answered_at ASC NULLS FIRST/,
    "false sorts before true, then oldest answer");
});

test("the reset clears the previous attempt and bumps the counter", () => {
  const s = stmts();
  const at = s.indexOf("UPDATE public.question_instances");
  const block = s.slice(at, s.indexOf(";", s.indexOf("IF NOT FOUND", at)));
  for (const clause of [
    /answered\s+= false/, /user_answer\s+= NULL/, /was_correct\s+= NULL/,
    /answered_at\s+= NULL/, /next_review_at = now\(\)/, /repeat_count\s+= repeat_count \+ 1/,
  ]) assert.match(block, clause);
  assert.match(block, /AND answered = true;/,
    "a lost race must not double-bump the counter");
  assert.match(s, /IF NOT FOUND THEN\s*\n\s*RETURN NULL;/);
});

test("process_question_attempt keeps its idempotency guard", () => {
  const s = stmts();
  assert.match(s, /IF v_instance\.answered = true THEN[\s\S]{0,400}RETURN json_build_object/,
    "an already answered instance must return the previous result and award nothing");
  assert.match(s, /GET DIAGNOSTICS v_rows_updated = ROW_COUNT;/);
  assert.match(s, /IF v_rows_updated = 0 THEN[\s\S]{0,300}RETURN json_build_object/,
    "a concurrent scorer must not be double-awarded");
  assert.match(s, /WHERE id\s+= v_instance\.id\s*\n\s*AND answered = false;/);
});

test("the reduced award is driven by repeat_count, not an implicit marker", () => {
  const s = stmts();
  assert.match(s, /v_is_repeat\s*:=\s*coalesce\(v_instance\.repeat_count, 0\) > 0;/,
    "an implicit marker such as answered_at could be cleared, silently restoring the full award");
  assert.match(s, /IF v_is_repeat THEN[\s\S]{0,400}v_xp\s*:=\s*2;/);
  assert.match(s, /v_xp\s+:=\s*10;[\s\S]{0,80}v_coins := 5;/);
});

test("a repeat updates xp only — no coins, no accuracy counters", () => {
  const s = stmts();
  const at = s.indexOf("IF v_is_repeat THEN", s.indexOf("IF v_correct THEN"));
  const repeatBranch = s.slice(at, s.indexOf("ELSE", at));
  assert.match(repeatBranch, /SET xp = COALESCE\(xp, 0\) \+ v_xp/);
  assert.ok(!/coins/.test(repeatBranch), "a repeat must not award coins");
  assert.ok(!/correct_answers/.test(repeatBranch),
    "a repeat must not move the counters teachers read as accuracy");
});

test("quest progress is skipped for repeats, streak is not", () => {
  const s = stmts();
  assert.match(s, /PERFORM public\.update_streak\(p_student_id\);/);
  assert.match(s, /IF NOT v_is_repeat THEN[\s\S]{0,600}update_quest_progress_for_answer[\s\S]{0,400}update_weekly_quest_progress_for_answer[\s\S]{0,200}END IF;/,
    "quest rewards are coins, so repeats must not advance them");
  // the streak call must sit outside that guard
  const streakAt = s.indexOf("update_streak");
  const guardAt = s.indexOf("IF NOT v_is_repeat THEN");
  assert.ok(streakAt < guardAt, "the streak is updated for every answer, repeat or not");
});

test("the text-answer path is untouched", () => {
  const s = stmts();
  assert.match(s, /IF v_instance\.answer_format = 'text' THEN[\s\S]{0,400}RETURN json_build_object\('status', 'pending', 'correct_answer', null\);/,
    "teacher-graded submissions must still go to the pending path unchanged");
});

test("no RLS policy, table, index, view or data change", () => {
  const s = stmts();
  for (const stmt of ["CREATE POLICY", "DROP POLICY", "ALTER POLICY", "CREATE TABLE",
                      "DROP TABLE", "CREATE INDEX", "DROP INDEX", "CREATE VIEW", "DROP VIEW",
                      "INSERT INTO", "TRUNCATE"]) {
    assert.ok(!s.includes(stmt), `the migration must not contain ${stmt.trim()}`);
  }
  // The single DELETE is the fagskift release carried over from 20261001100000, inside that
  // function — never a data fix at migration level.
  const deletes = [...s.matchAll(/DELETE FROM/g)];
  assert.equal(deletes.length, 1, "exactly one DELETE, the one inside the release function");
  const relAt = s.indexOf("CREATE OR REPLACE FUNCTION public.release_open_question_outside");
  assert.ok(relAt !== -1 && deletes[0].index > relAt && deletes[0].index < s.indexOf("$function$;", relAt),
    "the DELETE must sit inside release_open_question_outside");
  // the only UPDATE statements are inside the two functions, against question_instances
  // and student_progress — never a bulk data fix.
  assert.ok(!/UPDATE public\.question_instances\s+SET[^;]*WHERE student_id = v_uid;\s*$/m.test(s));
  assert.ok(!s.includes("get_unserved_questions"), "the existing selection RPC stays untouched");
});

test("only the three intended functions are defined", () => {
  const fns = [...stmts().matchAll(/FUNCTION public\.(\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(fns)].sort(),
    ["process_question_attempt", "release_open_question_outside", "request_repeat_question"]);
});

// ── Fagskift (release_open_question_outside) ─────────────────────────────────
// A reopened repeat is answered = false with user_answer NULL — exactly what the fagskift release
// deletes. Deleted, the question would count as unserved and come back as a first attempt with
// the full award. These pin that a repeat is closed again instead, and nothing else changes.

const releaseBlock = () => {
  const s = stmts();
  const at = s.indexOf("CREATE OR REPLACE FUNCTION public.release_open_question_outside");
  assert.ok(at !== -1, "the release function is redefined here");
  return s.slice(at, s.indexOf("$function$;", at));
};

test("fagskift closes an open repeat instead of deleting it", () => {
  const b = releaseBlock();
  const upd = b.slice(b.indexOf("UPDATE public.question_instances"), b.indexOf("GET DIAGNOSTICS v_closed"));
  assert.match(upd, /SET\s+answered\s+= true,\s*\n\s*answered_at = now\(\)/);
  assert.match(upd, /AND\s+qi\.repeat_count > 0/, "only repeats are closed");
  assert.ok(!/repeat_count\s*=/.test(upd.slice(0, upd.indexOf("FROM"))),
    "closing must not reset repeat_count — that would restore the full award");
  assert.match(upd, /AND\s+qi\.answered\s+= false/);
  assert.match(upd, /AND\s+qi\.user_answer IS NULL/);
});

test("fagskift still deletes a fresh open question, and only a fresh one", () => {
  const b = releaseBlock();
  const del = b.slice(b.indexOf("DELETE FROM public.question_instances"), b.indexOf("GET DIAGNOSTICS v_deleted"));
  assert.match(del, /AND\s+qi\.repeat_count = 0/, "a repeat must never reach the DELETE");
  assert.match(del, /AND\s+qi\.answered\s+= false/);
  assert.match(del, /AND\s+qi\.user_answer IS NULL/);
});

test("both release paths keep 20261001100000's subject and ownership predicate", () => {
  const b = releaseBlock();
  const subject = /AND\s+\(q\.learning_objective IS NULL OR NOT \(q\.learning_objective = ANY \(p_domains\)\)\);/g;
  assert.equal([...b.matchAll(subject)].length, 2, "UPDATE and DELETE use the same subject test");
  assert.equal([...b.matchAll(/AND\s+qi\.student_id\s+= v_user_id/g)].length, 2,
    "both paths are limited to the caller's own rows");
});

test("the release function keeps its contract from 20261001100000", () => {
  const b = releaseBlock();
  assert.match(b, /RETURNS integer/);
  assert.match(b, /SECURITY DEFINER/);
  assert.match(b, /SET search_path TO 'public'/);
  assert.match(b, /v_user_id UUID := auth\.uid\(\);/);
  assert.match(b, /RAISE EXCEPTION 'not_authenticated'/);
  assert.match(b, /RAISE EXCEPTION 'invalid_domains'/);
  assert.match(b, /RETURN v_closed \+ v_deleted;/, "still the number of rows released");
  const s = stmts();
  assert.match(s, /REVOKE ALL ON FUNCTION public\.release_open_question_outside\(text\[\]\) FROM PUBLIC;/);
  assert.match(s, /REVOKE ALL ON FUNCTION public\.release_open_question_outside\(text\[\]\) FROM anon;/);
  assert.match(s, /GRANT EXECUTE ON FUNCTION public\.release_open_question_outside\(text\[\]\) TO authenticated;/);
});

// Later migrations that use these objects' names without redefining them. Each entry names the file
// and why; it is checked below to define none of the four objects this migration owns.
const REVIEWED_LATER_REPEAT_USERS = {
  "20261016160000_answer_keys_server_side_rpcs.sql":
    "adds request_repeat_question_for_student, a backend-only copy of the repeat selection for a " +
    "verified student id (E2). It reads and bumps repeat_count exactly as request_repeat_question " +
    "does, and redefines neither request_repeat_question, process_question_attempt nor " +
    "release_open_question_outside — the award stays this migration's.",
  "20261019150000_question_format_mix.sql":
    "adds request_repeat_question_servable_for_student, the body of request_repeat_question_for_student " +
    "with one change: 'exhausted' and 'may be repeated' are judged on servable formats " +
    "(question_is_servable). It reads and bumps repeat_count exactly as before, keeps every guard (one open " +
    "instance, scope, auto-graded only, never teacher-graded), and redefines neither request_repeat_question, " +
    "process_question_attempt nor release_open_question_outside — the award stays this migration's.",
  "20261029120000_difficulty_scale_b.sql":
    "adds request_repeat_level_question_for_student, #351's request_repeat_question_servable_for_student " +
    "over the level engine's pool (active, levelled, servable questions in the given domains; no grade " +
    "ceiling). It reads and bumps repeat_count exactly as before and keeps every guard (one open instance, " +
    "auto-graded only, never teacher-graded, lost race → NULL). advance_student_level only READS " +
    "repeat_count (first answers only). It redefines neither request_repeat_question, " +
    "process_question_attempt nor release_open_question_outside, and alters no table — the award stays " +
    "this migration's.",
  "20261029150000_teacher_stats_from_answers.sql":
    "reads repeat_count only to leave repeats out of the teacher's first-attempt statistics " +
    "(get_teacher_visibility, get_student_overview). It defines and calls none of the repeat functions " +
    "and writes nothing.",
  "20261030211428_question_attempts_v2.sql":
    "adds the attempt log (D-266, H5) and NEW functions process_question_attempt_v2 / process_text_answer_v2, " +
    "which copy the award rules of process_question_attempt (D-211) and process_text_answer unchanged and are " +
    "called by nothing until a separately approved activation. It redefines none of this migration's functions " +
    "(its precondition only checks their md5). Its question_instances changes are pinned below: " +
    "UNIQUE (id, student_id), and the round guard trigger, which only enforces what every request_repeat_* " +
    "already does (reopen = answered true -> false with repeat_count + 1).",
  "20261101190000_question_attempts_v2_bootstrap.sql":
    "H5 integration: on a database without H5 it EXECUTEs 20261030211428's sections 1–6 byte for byte " +
    "(proven in question-attempts-v2-bootstrap.test.mjs); on one with H5 it only verifies them. It " +
    "redefines none of this migration's functions (its state check only reads their md5) and carries " +
    "exactly the same two question_instances statements as 20261030211428, pinned below.",
  "20261101190100_question_attempts_v2_align_grading.sql":
    "H5 integration: re-creates only process_question_attempt_v2 (D-280's alias rule); it redefines none " +
    "of this migration's functions and does not touch question_instances.",
  "20261103110000_l1_k1_attempt_context.sql":
    "L1 K1: adds six columns to question_attempts and re-creates only process_question_attempt_v2 and " +
    "process_text_answer_v2 with two more parameters (mode, hints) whose bodies are the previous ones plus " +
    "K1's lines (proven in l1-k1-attempt-context-migration-run.test.mjs: same outcomes, amounts, streak and " +
    "quests). It redefines none of this migration's functions. Its two question_instances statements " +
    "(D-334, pinned below) add the delivered-version columns served_snapshot / served_content_sha256 / " +
    "served_at and the trigger question_instances_served_snapshot, which only sets or preserves those three " +
    "columns: it never changes answered, repeat_count, correct_answer or any other column, so every repeat " +
    "rule of this migration (reopen, award, close) is untouched (l1-k1-attempt-context-migration-run proves " +
    "the outcomes, amounts, streak and quests unchanged with and without a snapshot).",
  "20261108043500_laerligverse_served_mode_hint_log.sql":
    "Lærligverse L5 + L3 (not applied): redefines none of this migration's functions. Its two question_instances " +
    "statements (pinned below) add served_mode and the trigger question_instances_served_mode, which only sets, " +
    "keeps or clears served_mode (NULL on a reopen): it never changes answered, repeat_count, correct_answer or any " +
    "other column, so every repeat rule (reopen, award, close) is untouched. Its attempt wrappers only CALL K1's " +
    "_v2 unchanged, and request_question_hint reads repeat_count to name the current round (laerligverse-l3-l5-" +
    "attempt-wrapper-run proves request_repeat_question_for_student still reopens and the repeat round pays as before).",
  "20261109043500_laerligverse_presented_at.sql":
    "Lærligverse K9 prototype (not applied): redefines none of this migration's functions. Its two question_instances " +
    "statements (pinned below) add presented_at and the trigger question_instances_presented_at, which only sets, keeps " +
    "or clears presented_at (NULL on a reopen): it never changes answered, repeat_count, correct_answer or any other " +
    "column. mark_presented reads repeat_count only to name the current round and writes only presented_at " +
    "(laerligverse-k9-presented-migration-run).",
  "20261109120000_laerligverse_course_progress_read.sql":
    "Lærligverse F10-B2 (not applied): the read RPC get_course_progress only READS repeat_count, to know " +
    "that a legacy instance without attempt 1 in the H5 log has had its first answer overwritten (its first " +
    "answer is then reported as unknown, never guessed). It defines and calls none of the repeat functions, " +
    "writes nothing and does not touch question_instances' structure.",
};

// The only question_instances statements a reviewed later user may contain, each exactly once.
const H5_QUESTION_INSTANCES_STATEMENTS = [
  "ALTER TABLE public.question_instances\n  ADD CONSTRAINT question_instances_id_student_id_key UNIQUE (id, student_id);",
  "CREATE TRIGGER question_instances_round_guard\n  BEFORE UPDATE OF answered, repeat_count ON public.question_instances\n" +
    "  FOR EACH ROW EXECUTE FUNCTION public.question_instances_round_guard();",
];
const REVIEWED_QUESTION_INSTANCES_CHANGES = {
  "20261030211428_question_attempts_v2.sql": H5_QUESTION_INSTANCES_STATEMENTS,
  "20261101190000_question_attempts_v2_bootstrap.sql": H5_QUESTION_INSTANCES_STATEMENTS,
  // L1 K1 (D-334): the delivered-version columns and the trigger that owns them.
  "20261103110000_l1_k1_attempt_context.sql": [
    [
      "ALTER TABLE public.question_instances",
      "    ADD COLUMN served_snapshot jsonb,",
      "    ADD COLUMN served_content_sha256 text",
      "      CONSTRAINT question_instances_served_sha256_check CHECK (served_content_sha256 ~ '^[0-9a-f]{64}$'),",
      "    ADD COLUMN served_at timestamptz,",
      "    ADD CONSTRAINT question_instances_served_all_or_none_check",
      "      CHECK ((served_snapshot IS NULL) = (served_content_sha256 IS NULL)",
      "         AND (served_snapshot IS NULL) = (served_at IS NULL))",
    ].join("\n"),
    [
      "CREATE TRIGGER question_instances_served_snapshot",
      "  BEFORE INSERT OR UPDATE ON public.question_instances",
      "  FOR EACH ROW EXECUTE FUNCTION public.question_instances_served_snapshot()",
    ].join("\n"),
  ],
  // Lærligverse L5: served_mode and the trigger that owns it.
  "20261108043500_laerligverse_served_mode_hint_log.sql": [
    [
      "ALTER TABLE public.question_instances",
      "    ADD COLUMN served_mode text",
      "      CONSTRAINT question_instances_served_mode_check",
      "      CHECK (served_mode IN ('quiz_v1', 'practice', 'check', 'review', 'application'))",
    ].join("\n"),
    [
      "CREATE TRIGGER question_instances_served_mode",
      "  BEFORE INSERT OR UPDATE ON public.question_instances",
      "  FOR EACH ROW EXECUTE FUNCTION public.question_instances_served_mode()",
    ].join("\n"),
  ],
  // Lærligverse K9 prototype: presented_at and the trigger that owns it.
  "20261109043500_laerligverse_presented_at.sql": [
    "ALTER TABLE public.question_instances ADD COLUMN presented_at timestamptz",
    [
      "CREATE TRIGGER question_instances_presented_at",
      "  BEFORE INSERT OR UPDATE ON public.question_instances",
      "  FOR EACH ROW EXECUTE FUNCTION public.question_instances_presented_at()",
    ].join("\n"),
  ],
};

test("reviewed later repeat users redefine none of this migration's functions", () => {
  const dir = join(REPO, "supabase", "migrations");
  assert.deepEqual(Object.keys(REVIEWED_LATER_REPEAT_USERS),
    ["20261016160000_answer_keys_server_side_rpcs.sql", "20261019150000_question_format_mix.sql",
      "20261029120000_difficulty_scale_b.sql", "20261029150000_teacher_stats_from_answers.sql",
      "20261030211428_question_attempts_v2.sql", "20261101190000_question_attempts_v2_bootstrap.sql",
      "20261101190100_question_attempts_v2_align_grading.sql", "20261103110000_l1_k1_attempt_context.sql",
      "20261108043500_laerligverse_served_mode_hint_log.sql",
      "20261109043500_laerligverse_presented_at.sql",
      "20261109120000_laerligverse_course_progress_read.sql"],
    "adding an exception is a reviewed decision — extend this list deliberately, never by pattern");
  for (const [name, reason] of Object.entries(REVIEWED_LATER_REPEAT_USERS)) {
    assert.ok(typeof reason === "string" && reason.length > 0, `${name} must state why it is safe`);
    let body = readFileSync(join(dir, name), "utf8").split(/\r?\n/).filter((l) => !l.trim().startsWith("--")).join("\n");
    for (const allowed of REVIEWED_QUESTION_INSTANCES_CHANGES[name] ?? []) {
      assert.equal(body.split(allowed).length - 1, 1, `${name}: the reviewed statement occurs exactly once: ${allowed}`);
      body = body.replace(allowed, "");
    }
    assert.equal(/CREATE\s+(OR\s+REPLACE\s+)?TRIGGER[^;]*\bON\s+(public\.)?question_instances\b/i.test(body), false,
      `${name}: no trigger on question_instances beyond the reviewed statements`);
    assert.equal(
      /CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+public\.(process_question_attempt|request_repeat_question|release_open_question_outside)\s*\(/i.test(body),
      false, `${name} must not redefine a function this migration owns`);
    assert.equal(/ALTER\s+TABLE[^;]*question_instances/i.test(body), false, `${name} must not alter question_instances`);
  }
});

test("the reviewed spelling migration is the only later definition of the repeat award function", () => {
  const dir = join(REPO, "supabase", "migrations");
  // Privilege and property statements (REVOKE/GRANT … ON FUNCTION, ALTER FUNCTION) do not redefine
  // these objects, so a later lockdown migration must not count as overriding this one.
  const executable = (body) => body
    .split(/\r?\n/).filter((l) => !l.trim().startsWith("--")).join("\n")
    .replace(/^\s*(GRANT|REVOKE|ALTER\s+FUNCTION)\b[^;]*;/gim, "");
  const touching = readdirSync(dir)
    .filter((n) => /^\d{14}_.*\.sql$/.test(n))
    .filter((n) => /process_question_attempt|request_repeat_question|repeat_count|release_open_question_outside/i.test(
      executable(readFileSync(join(dir, n), "utf8"))))
    .filter((n) => !Object.hasOwn(REVIEWED_LATER_REPEAT_USERS, n))
    .sort();
  assert.ok(touching.includes("20261001100000_release_open_question_outside.sql"),
    "the fagskift migration this one overrides must be in the tree");
  assert.ok(touching.includes("20261002000000_quiz_repeat_when_pool_exhausted.sql"));
  // The spelling runtime suite proves every changed answer on repeats and pins the rest
  // of the complete function byte-for-byte, including all reward and idempotency logic.
  // D-211 (owner decision 2026-10-26) changes ONLY the repeat award to 1 coin + 2 XP; its runtime
  // suite (repeat-answer-coin-reward-migration-run) proves that and pins everything else.
  // D-280 part 1 changes ONLY the alias count (two or more reviewed versions) and, after a reopen,
  // sets an MC key to content.correct; part 2 only names these functions in its guard. The runtime
  // suite (mc-length-cue-top10-migration-run) proves the rewards, the repeat amount and the reopen
  // order unchanged.
  // D-290 G1 changes ONLY the three grading lines of process_question_attempt (normalisation of the
  // answer and the key). Its runtime suite (grading-meaningful-characters-migration-run) proves the
  // body is D-280's byte for byte outside those lines — rewards, repeat award, reopen, lock and CAS
  // included — and that first and repeat answers pay exactly as before.
  // D-316 redefines release_open_question_outside with ONE added condition in both statements: the
  // caller's open round is also released when its question is inactive. The two paths stay this
  // migration's: a round-1 instance is deleted; a reopened repeat is CLOSED with repeat_count kept, so it
  // can never be served again as a first attempt with the full award. It writes no reward. Its runtime
  // suites (release-open-rounds-inactive-migration-run, -pg) prove both paths, the untouched rows and the
  // rollback to this migration's exact body (md5 7b7693b3…).
  // D-383 adds ONE condition, NOT question_is_course_item(q.metadata), to both the "nothing unserved remains" guard
  // and the reopen selection of the three backend repeat functions; everything else is D-280's body byte for byte
  // (the reopen, repeat_count + 1, the lost-race NULL, the MC re-key). It writes no reward and does not touch
  // process_question_attempt. It re-creates release_open_question_outside as D-316's body with ONE narrowing: an ACTIVE
  // course round is never released (both the round-1 DELETE and the repeat CLOSE keep D-316's paths for every other
  // round, an inactive course round included), so no released round can come back as a first attempt. Its runtime suite
  // (course-items-out-of-ordinary-quiz-migration-run) proves the bodies' diff, that a course round is never reopened
  // and that an ordinary repeat is reopened as before.
  // D-384 / F8 (20261124160000, not applied) re-creates the same four functions as D-383's bodies with ONLY marked lines
  // added: in the three request_repeat_* guards "no unanswered round" ONE condition, AND qi.parked_at IS NULL (a parked
  // course round does not block repeats); in release_open_question_outside's two statements an inactive parked round is
  // released exactly as before and also clears parked_at/parked_objective. The reopen (answered true → false,
  // repeat_count + 1, the lost-race NULL, the MC re-key), the award and process_question_attempt are untouched. Its
  // runtime suite (course-round-parking-migration-run, "bodies: D-383's four bodies plus ONLY the marked lines") proves
  // the diff; "repeats: a parked course round no longer blocks…" and "resume … answered once, paid once" prove the rest.
  assert.deepEqual(touching.filter(n => n > "20261002000000_quiz_repeat_when_pool_exhausted.sql"),
    ["20261018143726_fix_danish_question_bank_text.sql",
     "20261027120000_repeat_answer_coin_reward.sql",
     "20261031194600_mc_length_cue_answer_paths.sql",
     "20261031194700_mc_length_cue_top10.sql",
     "20261101150000_grading_meaningful_characters.sql",
     "20261102100000_release_open_rounds_on_inactive_questions.sql",
     "20261120150000_course_items_out_of_ordinary_quiz.sql",
     "20261124160000_course_round_parking.sql"]);
});

test("the migration version is not shared with any other migration", () => {
  const dir = join(REPO, "supabase", "migrations");
  const version = "20261002000000";
  const same = readdirSync(dir).filter((n) => n.startsWith(`${version}_`));
  assert.deepEqual(same, ["20261002000000_quiz_repeat_when_pool_exhausted.sql"],
    "two files with one version collide in the migration ledger");
});

// ── The Edge Function ────────────────────────────────────────────────────────

test("the repeat step runs after due questions and after new questions", () => {
  const s = edge();
  const due    = s.indexOf("1. DUE QUESTIONS");
  const fresh  = s.indexOf("2. NEW QUESTIONS");
  const repeat = s.indexOf("3. REPEAT");
  // The pool-exhausted answer is the LAST no_questions in the file. D-383 adds an earlier, different one in the due
  // step ({ step: "no_questions", reason: "course_round_open" }: an open course round, not an empty pool).
  const none   = s.lastIndexOf('step: "no_questions"');
  const courseOpen = s.indexOf('{ step: "no_questions", reason: "course_round_open" }');
  assert.ok(courseOpen !== -1 && due < courseOpen && courseOpen < fresh, "the D-383 answer belongs to the due step");
  assert.ok(due !== -1 && fresh !== -1 && repeat !== -1 && none !== -1);
  assert.ok(due < fresh && fresh < repeat && repeat < none,
    "a repeat is the last resort, reached only when nothing else can be served");
});

test("the Edge Function only attempts a repeat when nothing was inserted", () => {
  const s = edge();
  assert.match(s, /if \(!inserted\) \{[\s\S]{0,600}request_repeat_question/,
    "the repeat path must be gated on the new-question path having failed");
  // Since 20261016160000 the repeat runs through request_repeat_question_for_student (backend only),
  // for the verified student, with the scope get-next-question derived from the profile (./scope.ts).
  assert.match(s, /\{ p_student_id: student_id, p_grade: selectedGrade, p_domains: subjectDomains \}/,
    "the same grade and subject scope as the unserved query, for the verified student");
  assert.ok(!/request_repeat_question",\s*\{[^}]*activeDomains/.test(s),
    "the teacher filter alone ignores the chosen subject — a historie pupil could get English");
});

test("the fagskift release still runs before the due step", () => {
  const s = edge();
  const release = s.indexOf('"release_open_question_outside"');
  const due     = s.indexOf("1. DUE QUESTIONS");
  assert.ok(release !== -1 && due !== -1 && release < due,
    "a repeat from the other subject must be closed before the due step could serve it");
});

test("the repeat response is marked, and errors are not swallowed", () => {
  const s = edge();
  assert.match(s, /is_repeat: true/, "the client can tell a repeat from a fresh question");
  assert.match(s, /if \(repeatError\) throw repeatError;/);
  assert.match(s, /if \(repeatFetchError\) throw repeatFetchError;/);
});

test("the embedded question is normalised for both shapes, and the row is null-checked", () => {
  const s = edge();
  assert.match(s, /Array\.isArray\(embedded\) \? embedded\[0\] : embedded/,
    "PostgREST returns a to-one embed as an object while supabase-js types it as an array");
  assert.match(s, /Array\.isArray\(repeatRows\) && repeatRows\.length > 0/,
    "arrays are not data — length must be checked before [0]");
  assert.match(s, /if \(repeatRow\) \{/);
  assert.match(s, /rq && rq\.is_active !== false/,
    "an inactive question must never be re-served");
});
