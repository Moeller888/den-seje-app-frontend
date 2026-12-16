// D-394 (D-391 F4): get_classroom_leaderboard() sends the teacher's spotlight MESSAGE only on the caller's own row.
//
// 1. The migration's body is the original definition (20260519000400_social.sql, which production runs: md5 read 2026-12-03) with
//    exactly two changes — the spotlight_message expression, and the name from D-395's public.student_display_name. Result columns, types and order are unchanged.
// 2. PGlite with the PostgREST role model: before the migration (production today) a classmate receives another pupil's message;
//    after it, only the pupil it is written to receives it; the label still reaches the class; ranking, names, scope and the
//    "no classroom"/"not authenticated" refusals are unchanged; the teacher's own view (get_my_students) is untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { NOT_IN_PRODUCTION, APPLIED_IN_PRODUCTION, REPO_AHEAD_OF_PRODUCTION } from "../isolated/schema/replay-plan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (name) => readFileSync(join(ROOT, "supabase", "migrations", name), "utf8");
const NAME = "20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql";
const MIGRATION = read(NAME);
const SOCIAL = read("20260519000400_social.sql");

// the plpgsql body between the DECLARE and the final END, whitespace-normalised
const fnBody = (src) => {
  const start = src.indexOf("FUNCTION public.get_classroom_leaderboard()");
  const from = src.indexOf("DECLARE", start);
  const to = src.indexOf("END;\n$", from);
  // line comments dropped first: production's body (pg_get_functiondef) carries none of the source file's comments
  return src.slice(from, to).replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
};
const OLD = "ts.message AS spotlight_message";
const NEW = "CASE WHEN v.student_id = v_uid THEN ts.message END AS spotlight_message";
const OLD_NAME = "split_part(u.email, '@', 1) AS display_name";
const NEW_NAME = "public.student_display_name(v.student_id) AS display_name";
const D395 = read("20261203200500_student_display_name_administrative_d395.sql");
const D395_FOUNDATION = read("20261203200400_student_display_name_foundation_d395.sql");

test("D-394 migration: the original body with only the spotlight_message and display_name expressions changed; same result shape; not applied", () => {
  const was = fnBody(SOCIAL), now = fnBody(MIGRATION);
  assert.equal(was.split(OLD).length, 2, "the original returns the message on every row");
  assert.equal(was.split(OLD_NAME).length, 2, "the original names pupils by their login e-mail");
  assert.equal(now, was.replace(OLD, NEW).replace(OLD_NAME, NEW_NAME), "exactly two expressions change");
  assert.ok("20261203200500_student_display_name_administrative_d395.sql" < NAME, "D-395 (the name rule) sorts before D-394");
  const shape = (s) => (s.match(/RETURNS TABLE\s*\(([\s\S]*?)\)\s*\n/) || [])[1].replace(/\s+/g, " ").replace(/UUID/g, "uuid").replace(/TEXT/g, "text").replace(/BIGINT/g, "bigint").replace(/INTEGER|INT\b/g, "integer").replace(/BOOLEAN/g, "boolean").trim();
  assert.equal(shape(MIGRATION), "player_rank bigint, user_id uuid, display_name text, prestige_score integer, active_title text, title_name text, title_rarity text, xp integer, is_current_user boolean, spotlight_label text, spotlight_message text");
  assert.match(MIGRATION, /md5 4dabb584259af2bb0d867f310ae7ed8a/, "production's definition read before the change");
  assert.ok(NAME in NOT_IN_PRODUCTION && !(NAME in APPLIED_IN_PRODUCTION) && !(NAME in REPO_AHEAD_OF_PRODUCTION));
  assert.doesNotMatch(MIGRATION, /\b(INSERT|UPDATE|DELETE|TRUNCATE|GRANT|REVOKE|ALTER|POLICY)\b/, "nothing but the function");
});

test("D-394 runtime (PGlite): a classmate no longer receives another pupil's message; the pupil and the label are unaffected", async () => {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_change text DEFAULT '', email_change_sent_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, teacher_id uuid, active_title text);
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, prestige_score integer NOT NULL DEFAULT 0, xp integer NOT NULL DEFAULT 0);
    CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text);
    CREATE TABLE public.teacher_spotlights (teacher_id uuid, student_id uuid, label text, message text, created_at timestamptz DEFAULT now(), PRIMARY KEY (teacher_id, student_id));
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
  `);
  // the original definition as production runs it: the function only (the file also creates tables we model above)
  const orig = SOCIAL.slice(SOCIAL.indexOf("CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()"));
  await pg.exec(orig.slice(0, orig.indexOf("$$;") + 3));
  await pg.exec("GRANT EXECUTE ON FUNCTION public.get_classroom_leaderboard() TO authenticated");
  const T = "00000000-0000-4000-8000-0000000000a0", U = "00000000-0000-4000-8000-0000000000b0";
  const A1 = "00000000-0000-4000-8000-0000000000a1", A2 = "00000000-0000-4000-8000-0000000000a2", B1 = "00000000-0000-4000-8000-0000000000b1";
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${T}','laerer@x.dk'),('${U}','laerer2@x.dk'),('${A1}','anna@x.dk'),('${A2}','bo@x.dk'),('${B1}','cia@x.dk');
    INSERT INTO public.profiles VALUES ('${T}','teacher',NULL,NULL),('${U}','teacher',NULL,NULL),('${A1}','student','${T}','t1'),('${A2}','student','${T}',NULL),('${B1}','student','${U}',NULL);
    INSERT INTO public.student_progress VALUES ('${A1}',100,500),('${A2}',90,400),('${B1}',300,900);
    INSERT INTO public.titles VALUES ('t1','Opdageren','rare');
    INSERT INTO public.teacher_spotlights (teacher_id, student_id, label, message) VALUES
      ('${T}','${A1}','Ugens indsats','Personlig note til Anna'),('${T}','${A2}','Flot arbejde','Personlig note til Bo'),('${U}','${B1}','Ugens indsats','Note til Cia');
  `);
  const as = async (uid) => {
    await pg.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
    try { return (await pg.query("SELECT * FROM public.get_classroom_leaderboard()")).rows; }
    finally { await pg.exec("RESET ROLE"); }
  };
  const byId = (rows) => Object.fromEntries(rows.map((r) => [r.user_id, r]));

  // production today: Anna receives Bo's personal note
  let rows = byId(await as(A1));
  assert.equal(rows[A2].spotlight_message, "Personlig note til Bo", "the leak D-394 closes (production today)");
  const before = await as(A1);

  await pg.exec(D395_FOUNDATION); // D-395 part 1: the column and the name rule
  await pg.exec(D395);   // the administrative name D-394 reads (no backfill: until the teacher registers it, 'Elev')
  await pg.exec(MIGRATION);
  rows = byId(await as(A1));
  assert.equal(rows[A1].display_name, "Elev", "before the teacher registers names, the safe fallback — never the e-mail");
  // the teacher registers the names pupils had (as set_student_display_name would; service role here)
  await pg.exec(`UPDATE public.profiles SET display_name = 'anna' WHERE id = '${A1}'; UPDATE public.profiles SET display_name = 'bo' WHERE id = '${A2}';`);
  rows = byId(await as(A1));
  assert.equal(rows[A1].spotlight_message, "Personlig note til Anna", "the pupil still receives their own message");
  assert.equal(rows[A2].spotlight_message, null, "a classmate's message is no longer sent");
  assert.equal(rows[A2].spotlight_label, "Flot arbejde", "the class badge (label) is unchanged");
  assert.equal(rows[B1], undefined, "another class is still out of scope");
  const after = await as(A1);
  const strip = (rs) => rs.map(({ spotlight_message, ...r }) => r);
  // D-395 part 1's caller-scoped name read (owner decision 2026-12-15): before the class boundary a classmate's registered
  // name is 'Elev'; the own row keeps the name
  const classmateFallback = (rs) => rs.map((r) => (r.user_id === A1 ? r : { ...r, display_name: "Elev" }));
  assert.deepEqual(strip(after), strip(classmateFallback(before)), "rank, own name, prestige, xp, titles and labels are identical; classmates 'Elev'");
  assert.equal(byId(await as(T))[A2].display_name, "bo", "the own teacher sees the registered name");
  assert.deepEqual(Object.keys(after[0]), Object.keys(before[0]), "same columns in the same order");

  rows = byId(await as(A2));
  assert.equal(rows[A2].spotlight_message, "Personlig note til Bo");
  assert.equal(rows[A1].spotlight_message, null);
  rows = byId(await as(T));
  assert.ok(Object.values(rows).every((r) => r.spotlight_message === null), "the teacher reads messages in get_my_students, not here");
  await assert.rejects(as(null), /not_authenticated/);
  await pg.close();
});
