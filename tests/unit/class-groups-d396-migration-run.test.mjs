// D-396 (D-392 G8) — teacher-controlled class groups (migration 20261203220300). PGlite with the PostgREST role model and
// production's profiles model; synthetic accounts only. The numbers refer to the owner's test requirements (2026-12-04, §6.6).
//
// D-392's own test proves that every class-scoped part of Social Profiles (who may see a profile, which cards are sent, the
// class rank) asks ONLY public.social_same_class. This file proves what the group track puts behind that one rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { NOT_IN_PRODUCTION } from "../isolated/schema/replay-plan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGDIR = join(ROOT, "supabase", "migrations");
const MIG = (f) => readFileSync(join(MIGDIR, f), "utf8").split("\r\n").join("\n");
const FILE = "20261203220300_class_groups_d396.sql";
const D392 = "20261203220000_social_profiles_v1_d392.sql";
const FOUNDATION = "20261203200400_student_display_name_foundation_d395.sql"; // D-395 part 1: the name rule
const D395 = "20261203200500_student_display_name_administrative_d395.sql";     // D-395 part 2: the global name switch
const GLOBAL = "20261203220450_global_leaderboard_social_class_d396.sql";
const ACTIVATE = "20261203220500_social_profiles_v1_activate_d392.sql";
const LEADERBOARD = "20261203220400_classroom_leaderboard_social_class_d396.sql";
const D394 = "20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql";
const OPEN = "20261203220460_student_display_name_open_d396.sql"; // D-396: opening (setter + group-widened name read)

function fnStatement(file, name) {
  const src = MIG(file);
  const start = src.search(new RegExp(String.raw`CREATE OR REPLACE FUNCTION public\.` + name + String.raw`\(`));
  assert.ok(start >= 0, `${name} in ${file}`);
  const tag = src.slice(start).match(/\bAS\s+(\$[A-Za-z0-9_]*\$)/);
  const bodyStart = start + tag.index + tag[0].length;
  const end = src.indexOf(tag[1], bodyStart) + tag[1].length;
  return src.slice(start, end) + ";";
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TA = id(1), TB = id(2), SA = id(3);
const A1 = id(11), A2 = id(12), A3 = id(13), A4 = id(14), B1 = id(21), NOGROUP = id(15), UNKNOWN = id(99);

async function world() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN NOINHERIT; CREATE ROLE authenticated NOLOGIN NOINHERIT; CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, teacher_id uuid, selected_grade smallint,
      current_band smallint, placement_band smallint, display_name text);
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY profiles_self_select ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
    GRANT SELECT, INSERT ON public.profiles TO anon, authenticated;
    GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
    GRANT ALL ON public.profiles TO service_role;
    INSERT INTO auth.users (id) SELECT unnest(ARRAY['${TA}','${TB}','${SA}','${A1}','${A2}','${A3}','${A4}','${B1}','${NOGROUP}']::uuid[]);
    INSERT INTO public.profiles (id, role, teacher_id, selected_grade) VALUES
      ('${TA}','teacher',NULL,NULL),('${TB}','teacher',NULL,NULL),('${SA}','super_admin',NULL,NULL),
      ('${A1}','student','${TA}',7),('${A2}','student','${TA}',7),('${A3}','student','${TA}',9),('${A4}','student','${TA}',9),
      ('${NOGROUP}','student','${TA}',7),('${B1}','student','${TB}',7);
  `);
  await pg.exec(fnStatement(FOUNDATION, "display_name_is_valid"));
  await pg.exec(fnStatement(D392, "social_same_class"));   // v1: the shared teacher
  const v1 = async (a, b) => (await pg.query("SELECT public.social_same_class($1, $2) AS s", [a, b])).rows[0].s;
  assert.equal(await v1(A1, A3), true, "before G8: every pupil of the same teacher is one 'class'");
  await pg.exec(MIG(FILE));
  const as = async (uid, sql, params = []) => {
    await pg.exec(`SET ROLE ${uid === "anon" ? "anon" : "authenticated"}; SELECT set_config('request.jwt.claim.sub', '${uid && uid !== "anon" ? uid : ""}', false);`);
    try { return { ok: true, rows: (await pg.query(sql, params)).rows }; }
    catch (e) { return { ok: false, message: e.message, code: e.code }; }
    finally { await pg.exec("RESET ROLE"); }
  };
  const same = async (a, b) => (await pg.query("SELECT public.social_same_class($1, $2) AS s", [a, b])).rows[0].s;
  const forbidden = (r) => { assert.equal(r.ok, false, "expected refusal"); assert.match(r.message, /forbidden|permission denied|row-level security/); };
  return { pg, as, same, forbidden };
}

test("G8 static: not applied, after D-392's base and before its activation; only groups and the class rule; nothing academic reads groups", () => {
  assert.ok(Object.keys(NOT_IN_PRODUCTION).includes(FILE), "listed in NOT_IN_PRODUCTION");
  assert.ok(D392 < FILE && FILE < ACTIVATE, "sorts after the base migration and before the activation");
  const sql = MIG(FILE).replace(/--[^\n]*/g, "");
  assert.doesNotMatch(sql, /\b(UPDATE|INSERT INTO|DELETE FROM)\s+public\.profiles\b/i, "no change to pupil profiles");
  assert.doesNotMatch(sql, /selected_grade/i, "the pupil-chosen grade decides nothing social");
  assert.doesNotMatch(sql, /get_leaderboard|get_classroom_leaderboard/, "the leaderboards (incl. the anonymous global one, 9) are untouched");
  // 8: no other migration reads the group tables — a pupil without a group keeps every academic function
  // The opening of name registration (20261203220460) is the one exception: it CHECKS the live catalogue (to_regclass and
  // social_same_class's definition) before it opens anything. It reads no group row and is no academic function.
  const OPENING = "20261203220460_student_display_name_open_d396.sql";
  for (const f of readdirSync(MIGDIR).filter((n) => n.endsWith(".sql") && n !== FILE && n !== OPENING)) {
    assert.doesNotMatch(MIG(f).replace(/--[^\n]*/g, ""), /class_group/, `${f} must not depend on class groups`);
  }
  assert.doesNotMatch(MIG(OPENING).replace(/--[^\n]*/g, ""), /\b(FROM|JOIN)\s+public\.class_group/i, "the opening reads no group row");
});

test("G8 runtime: same group sees, other group of the same teacher does not, moving and archiving revoke at once (1, 2, 6, 7)", async () => {
  const { pg, as, same, forbidden } = await world();
  const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
  const g2 = (await as(TA, "SELECT public.create_class_group('9.B') AS g")).rows[0].g;
  assert.ok((await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[]) AS n", [g1, [A1, A2]])).ok);
  assert.ok((await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[]) AS n", [g2, [A3, A4]])).ok);
  assert.equal(await same(A1, A2), true, "1: same group");
  assert.equal(await same(A1, A3), false, "2: same teacher, other group");
  assert.equal(await same(NOGROUP, A1), false, "a pupil without a group is in no class");
  assert.equal(await same(NOGROUP, NOGROUP), false, "… not even with themself (D-392 lets a pupil see their own profile separately)");
  // 6 + 7: moving A2 to the other group takes effect on the very next evaluation — there is no server-side cache
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A2]]);
  assert.equal(await same(A1, A2), false, "6: the earlier access is revoked");
  assert.equal(await same(A2, A3), true);
  // removing and archiving make pupils groupless at once
  await as(TA, "SELECT public.remove_from_class_group($1::uuid[])", [[A3]]);
  assert.equal(await same(A2, A3), false);
  await as(TA, "SELECT public.archive_class_group($1)", [g2]);
  assert.equal(await same(A2, A4), false, "an archived group is no class");
  // defence in depth: even memberships written past the functions (service role) into an archived group form no class
  await pg.query("INSERT INTO public.class_group_members (group_id, student_id) VALUES ($1, $2), ($1, $3)", [g2, A2, A4]);
  assert.equal(await same(A2, A4), false, "the rule itself ignores archived groups");
  await pg.query("DELETE FROM public.class_group_members WHERE group_id = $1", [g2]);
  forbidden(await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A2]]));
  assert.deepEqual((await as(TA, "SELECT public.get_my_class_groups() AS g")).rows[0].g.map((x) => x.name), ["7.A"]);
  // a pupil who moves to another teacher leaves the old group's class even before anyone edits the group
  await pg.exec(`UPDATE public.profiles SET teacher_id = '${TB}' WHERE id = '${A1}'`);
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [NOGROUP]]);
  assert.equal(await same(A1, NOGROUP), false, "the group's teacher must still be each pupil's teacher");
  await pg.close();
});

test("G8 runtime: pupils cannot change membership; selected_grade changes nothing; other teachers are refused (3, 4, 5)", async () => {
  const { pg, as, same, forbidden } = await world();
  const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2]]);
  // 3: no direct table access and no function for a pupil, not even with a manipulated id
  forbidden(await as(A3, "INSERT INTO public.class_group_members (group_id, student_id) VALUES ($1, $2)", [g1, A3]));
  forbidden(await as(A3, "SELECT * FROM public.class_group_members"));
  forbidden(await as(A3, "SELECT * FROM public.class_groups"));
  forbidden(await as(A3, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A3]]));
  forbidden(await as(A1, "SELECT public.remove_from_class_group($1::uuid[])", [[A2]]));
  forbidden(await as(A1, "SELECT public.create_class_group('Hej allesammen')"));
  forbidden(await as(A1, "SELECT public.rename_class_group($1, 'Kongerne')", [g1]));
  forbidden(await as(A1, "SELECT public.get_my_class_groups()"));
  forbidden(await as("anon", "SELECT public.get_my_class_groups()"));
  forbidden(await as(A1, "SELECT public.social_same_class($1, $2)", [A1, A2]));
  assert.equal(await same(A3, A1), false);
  // 4: the pupil-chosen grade decides nothing social
  await pg.exec(`UPDATE public.profiles SET selected_grade = 7 WHERE id = '${A3}'`);
  assert.equal(await same(A3, A1), false, "same grade, still no class");
  await pg.exec(`UPDATE public.profiles SET selected_grade = 9 WHERE id = '${A2}'`);
  assert.equal(await same(A1, A2), true, "different grade, still the same class");
  // 5: another teacher can neither manage, read, nor fill this group, nor place another teacher's pupils
  forbidden(await as(TB, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [B1]]));
  forbidden(await as(TB, "SELECT public.rename_class_group($1, 'X')", [g1]));
  forbidden(await as(TB, "SELECT public.archive_class_group($1)", [g1]));
  forbidden(await as(TB, "SELECT public.remove_from_class_group($1::uuid[])", [[A1]]));
  assert.deepEqual((await as(TB, "SELECT public.get_my_class_groups() AS g")).rows[0].g, [], "TB sees none of TA's groups");
  const gb = (await as(TB, "SELECT public.create_class_group('8.C') AS g")).rows[0].g;
  forbidden(await as(TB, "SELECT public.set_class_group_members($1, $2::uuid[])", [gb, [A1]]));
  forbidden(await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A3, B1]]));
  assert.equal(await same(A1, A3), false, "all or nothing: A3 was not placed either");
  forbidden(await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [UNKNOWN]]));
  forbidden(await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [TB]]));
  forbidden(await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [UNKNOWN, [A3]]));
  // a super_admin may manage any group, but every pupil must still be that group's teacher's own
  assert.ok((await as(SA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A3]])).ok);
  forbidden(await as(SA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [B1]]));
  forbidden(await as(SA, "SELECT public.create_class_group('X')"));
  await pg.close();
});

test("G8 runtime: group names are validated teacher text, never pupil text (10, D-391)", async () => {
  const { pg, as } = await world();
  for (const bad of ["", " 7.A", "7.A ", "7  A", "https://x.dk", "a@b", "7.A\nhej", "<b>", "😀", "x".repeat(33)]) {
    const r = await as(TA, "SELECT public.create_class_group($1)", [bad]);
    assert.equal(r.ok, false, JSON.stringify(bad)); assert.match(r.message, /invalid_group_name/);
  }
  const g = (await as(TA, "SELECT public.create_class_group('Åbo Ø-hold') AS g")).rows[0].g;
  const r = await as(TA, "SELECT public.rename_class_group($1, 'https://x')", [g]);
  assert.match(r.message, /invalid_group_name/);
  await pg.exec("SET ROLE service_role");
  await assert.rejects(pg.query("UPDATE public.class_groups SET name = 'https://x' WHERE id = $1", [g]), /class_groups_name_valid/, "the CHECK binds the service role too");
  await pg.exec("RESET ROLE");
  await pg.close();
});

test("teacher surface read: own groups with counts and EVERY own pupil (name or NULL, group or NULL); nobody else (§4, §5)", async () => {
  const { pg, as, forbidden } = await world();
  await pg.exec(`UPDATE public.profiles SET display_name = 'Anna H' WHERE id = '${A1}'`);
  const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
  const g2 = (await as(TA, "SELECT public.create_class_group('9.B') AS g")).rows[0].g;
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2]]);
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A3]]);
  const r = (await as(TA, "SELECT public.get_class_group_roster() AS r")).rows[0].r;
  assert.deepEqual(r.groups.map((g) => [g.name, Number(g.member_count)]), [["7.A", 2], ["9.B", 1]]);
  const byId = Object.fromEntries(r.students.map((x) => [x.student_id, x]));
  assert.deepEqual(Object.keys(byId).sort(), [A1, A2, A3, A4, NOGROUP].sort(), "every own pupil, grouped or not; no other teacher's pupil");
  assert.equal(byId[A1].display_name, "Anna H");
  assert.equal(byId[A2].display_name, null, "a missing administrative name is NULL — the surface marks it, it never invents one");
  assert.equal(byId[A1].group_id, g1);
  assert.equal(byId[NOGROUP].group_id, null);
  // an archived group disappears from the roster and its members show as groupless
  await as(TA, "SELECT public.archive_class_group($1)", [g2]);
  const r2 = (await as(TA, "SELECT public.get_class_group_roster() AS r")).rows[0].r;
  assert.deepEqual(r2.groups.map((g) => g.name), ["7.A"]);
  assert.equal(r2.students.find((x) => x.student_id === A3).group_id, null);
  // another teacher sees none of it; pupils, a super_admin and anon get no roster
  const rb = (await as(TB, "SELECT public.get_class_group_roster() AS r")).rows[0].r;
  assert.deepEqual(rb.groups, []);
  assert.deepEqual(rb.students.map((x) => x.student_id), [B1]);
  forbidden(await as(A1, "SELECT public.get_class_group_roster()"));
  forbidden(await as(SA, "SELECT public.get_class_group_roster()"));
  forbidden(await as("anon", "SELECT public.get_class_group_roster()"));
  await pg.close();
});

test("§7.16: group administration writes ONLY the two group tables — no XP, mastery, avatar, streak or profile row changes", async () => {
  const sql = MIG(FILE).replace(/--[^\n]*/g, "");
  const targets = [...sql.matchAll(/\b(?:INSERT INTO|UPDATE|DELETE FROM)\s+(public\.[a-z_]+)/gi)].map((m) => m[1]);
  assert.ok(targets.length > 0);
  assert.deepEqual([...new Set(targets)].sort(), ["public.class_group_members", "public.class_groups"]);
  const { pg, as } = await world();
  const snap = async () => JSON.stringify((await pg.query("SELECT * FROM public.profiles ORDER BY id")).rows);
  const before = await snap();
  const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
  const g2 = (await as(TA, "SELECT public.create_class_group('7.B') AS g")).rows[0].g;
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2, A3]]);
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A2]]);
  await as(TA, "SELECT public.remove_from_class_group($1::uuid[])", [[A3]]);
  await as(TA, "SELECT public.rename_class_group($1, '7.C')", [g1]);
  await as(TA, "SELECT public.archive_class_group($1)", [g2]);
  assert.equal(await snap(), before, "profiles (teacher, grade, bands, name) are byte-identical after every operation");
  await pg.close();
});

test("'Min klasse' (20261203220400) follows the social class: same group only, groupless = own row, teacher unchanged (§6, 11–14)", async () => {
  const { pg, as } = await world();
  assert.ok(Object.keys(NOT_IN_PRODUCTION).includes(LEADERBOARD), "listed in NOT_IN_PRODUCTION");
  assert.ok(FILE < LEADERBOARD && LEADERBOARD < ACTIVATE, "after D-396, before the activation");
  // the leaderboard's world: progress, titles, spotlights and D-395's name rule
  await pg.exec(`
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, prestige_score integer NOT NULL DEFAULT 0, xp integer NOT NULL DEFAULT 0);
    ALTER TABLE public.profiles ADD COLUMN active_title text;
    CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text);
    CREATE TABLE public.teacher_spotlights (teacher_id uuid, student_id uuid, label text, message text);
    INSERT INTO public.student_progress (student_id, prestige_score, xp)
      SELECT id, 10, 100 FROM public.profiles WHERE role = 'student';`);
  await pg.exec(fnStatement(FOUNDATION, "student_display_name"));
  await pg.exec(MIG(LEADERBOARD));
  // the only change against D-394's reviewed body is the classroom filter
  const strip = (f) => fnStatement(f, "get_classroom_leaderboard").replace(/\s+/g, " ");
  assert.equal(strip(LEADERBOARD).replace(" AND (v_role = 'teacher' OR id = v_uid OR public.social_same_class(v_uid, id))", ""), strip(D394));
  await pg.exec("GRANT EXECUTE ON FUNCTION public.get_classroom_leaderboard() TO authenticated");
  const board = async (uid) => (await as(uid, "SELECT user_id FROM public.get_classroom_leaderboard()")).rows.map((x) => x.user_id).sort();
  const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
  const g2 = (await as(TA, "SELECT public.create_class_group('9.B') AS g")).rows[0].g;
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2]]);
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A3, A4]]);
  assert.deepEqual(await board(A1), [A1, A2].sort(), "11: the other group of the same teacher is not in 'Min klasse'");
  assert.deepEqual(await board(NOGROUP), [NOGROUP], "12: a pupil without a group sees only their own row");
  assert.deepEqual(await board(TA), [A1, A2, A3, A4, NOGROUP].sort(), "the teacher still ranks every own pupil");
  await pg.exec(`UPDATE public.profiles SET selected_grade = 7 WHERE id = '${A3}'`);
  assert.deepEqual(await board(A1), [A1, A2].sort(), "10: the pupil-chosen grade widens nothing");
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A2]]);
  assert.deepEqual(await board(A1), [A1], "13: moving B to another group removes B at the next request");
  assert.deepEqual(await board(A2), [A2, A3, A4].sort());
  await as(TA, "SELECT public.remove_from_class_group($1::uuid[])", [[A3]]);
  assert.deepEqual(await board(A2), [A2, A4].sort(), "14: removing from a group revokes at once");
  assert.deepEqual(await board(A3), [A3]);
  await pg.close();
});

// ── The global leaderboard ("Alle", 20261203220450) asks the same social class rule (follow-up order 2026-12-09, §3.4) ─────────
test("'Alle' (20261203220450) names only the caller's social class; ranks, anonymity and the teacher view are unchanged (§3.4 1–10)", async () => {
  const { pg, as } = await world();
  assert.ok(Object.keys(NOT_IN_PRODUCTION).includes(GLOBAL), "listed in NOT_IN_PRODUCTION");
  assert.ok(D395 < FILE && FILE < GLOBAL && GLOBAL < ACTIVATE, "after D-395 part 2 and D-396, before the activation");
  const code = (f) => MIG(f).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.deepEqual(code(GLOBAL).match(/CREATE OR REPLACE FUNCTION public\.\w+/g), ["CREATE OR REPLACE FUNCTION public.get_leaderboard"]);
  assert.doesNotMatch(code(GLOBAL), /\b(ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|GRANT|REVOKE|POLICY|TRIGGER)\b/, "the function only");
  assert.doesNotMatch(code(GLOBAL), /class_group/, "no second class rule: the file asks social_same_class, never the group tables");
  // the only change against D-395 part 2's reviewed body is who counts as a classmate
  const strip = (f) => fnStatement(f, "get_leaderboard").replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  assert.equal(
    strip(GLOBAL).replace("(v_role = 'student' AND public.social_same_class(v_uid, c.id))",
                          "(v_role = 'student' AND v_teacher_id IS NOT NULL AND c.teacher_id = v_teacher_id)"),
    strip(D395), "exactly one expression changes");

  await pg.exec(`
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, prestige_score integer NOT NULL DEFAULT 0, xp integer NOT NULL DEFAULT 0);
    ALTER TABLE public.profiles ADD COLUMN active_title text;
    CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text);
    INSERT INTO public.titles VALUES ('t1', 'Opdageren', 'rare');
    UPDATE public.profiles SET active_title = 't1' WHERE id = '${A3}';
    INSERT INTO public.student_progress (student_id, prestige_score, xp) VALUES
      ('${A1}', 90, 900), ('${A2}', 80, 800), ('${A3}', 70, 700), ('${A4}', 60, 600), ('${NOGROUP}', 50, 500), ('${B1}', 100, 1000);
    UPDATE public.profiles SET display_name = 'Navn ' || right(id::text, 2) WHERE role = 'student';`);
  await pg.exec(fnStatement(FOUNDATION, "student_display_name"));
  await pg.exec(fnStatement(D395, "get_leaderboard"));
  await pg.exec("GRANT EXECUTE ON FUNCTION public.get_leaderboard() TO authenticated");
  const rows = async (uid) => (await as(uid, "SELECT * FROM public.get_leaderboard()")).rows;
  const shape = (r) => r.map((x) => [x.player_rank, x.prestige_score, x.xp, x.title_name, x.is_current_user].join("|"));
  const before = { A1: await rows(A1), TA: await rows(TA) };

  const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
  const g2 = (await as(TA, "SELECT public.create_class_group('9.B') AS g")).rows[0].g;
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2]]);
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A3, A4]]);
  // before the switch the global list lists the other group of the same teacher; D-395 part 1's caller-scoped name read
  // (owner decision 2026-12-15) already shows it only as 'Elev', and the own teacher keeps the name
  assert.equal((await rows(A1)).find((x) => x.prestige_score === 70).display_name, "Elev");
  assert.ok((await rows(TA)).some((x) => x.display_name === "Navn 13"));

  await pg.exec(MIG(GLOBAL));
  const named = async (uid) => (await rows(uid)).filter((x) => x.display_name !== "Elev").map((x) => x.display_name).sort();
  assert.deepEqual(await named(A1), ["Navn 11"], "after 'Alle', before the opening: only the own name");
  // the opening's group-widened name read (its fail-closed preconditions are tested in student-display-name-open-d396)
  await pg.exec(fnStatement(OPEN, "student_display_name"));
  assert.deepEqual(await named(A1), ["Navn 11", "Navn 12"], "1: same social class sees approved names; 2: the other group of the same teacher does not");
  assert.deepEqual(await named(B1), ["Navn 21"], "3: another teacher's pupils see no name");
  assert.deepEqual(await named(NOGROUP), ["Navn 15"], "6: a pupil without a group identifies nobody");
  // 7: ranking, scores, titles and the caller's own row are unchanged; only names went
  assert.deepEqual(shape(await rows(A1)), shape(before.A1), "7: the ranking is computed exactly as before");
  // 8: no identifier of anybody else — user_id only on the caller's own row, and no other id column at all
  for (const uid of [A1, NOGROUP, B1]) {
    const r = await rows(uid);
    assert.deepEqual(r.filter((x) => x.user_id !== null).map((x) => x.user_id), [uid], "8: only the caller's own id");
    assert.deepEqual(Object.keys(r[0]).sort(), ["active_title", "display_name", "is_current_user", "player_rank", "prestige_score", "title_name", "title_rarity", "user_id", "xp"]);
  }
  // 4: the pupil-chosen grade widens nothing
  await pg.exec(`UPDATE public.profiles SET selected_grade = 9 WHERE id = '${A1}'`);
  assert.deepEqual(await named(A1), ["Navn 11", "Navn 12"], "4: selected_grade changes no social access");
  // 5: a move revokes at the next request; the new group is visible at once
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A2]]);
  assert.deepEqual(await named(A1), ["Navn 11"], "5: moving A2 away removes the name at the next call");
  assert.deepEqual(await named(A2), ["Navn 12", "Navn 13", "Navn 14"]);
  await as(TA, "SELECT public.remove_from_class_group($1::uuid[])", [[A4]]);
  assert.deepEqual(await named(A2), ["Navn 12", "Navn 13"], "5: removal revokes at once");
  // 9: a teacher still sees every own pupil by name, whatever the group, and nobody else's
  assert.deepEqual(await named(TA), ["Navn 11", "Navn 12", "Navn 13", "Navn 14", "Navn 15"], "9: the teacher view is unchanged");
  assert.deepEqual(shape(await rows(TA)), shape(before.TA));
  assert.deepEqual(await named(TB), ["Navn 21"]);
  // 10: the profile rule is untouched by this file (it is social_same_class itself, proven above and in D-392's tests)
  assert.equal((await pg.query("SELECT public.social_same_class($1, $2) AS s", [A1, A3])).rows[0].s, false);
  // anon is still refused
  const anon = await as("anon", "SELECT * FROM public.get_leaderboard()");
  assert.equal(anon.ok, false);
  await pg.close();
});

test("the NEWEST definition of every pupil-facing leaderboard asks social_same_class (no later file may re-open the teacher_id rule)", () => {
  const files = readdirSync(MIGDIR).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  for (const [fn, rule] of [["get_leaderboard", /public\.social_same_class\(v_uid, c\.id\)/], ["get_classroom_leaderboard", /public\.social_same_class\(v_uid, id\)/]]) {
    const newest = files.filter((f) => new RegExp(String.raw`CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.` + fn + String.raw`\s*\(\s*\)`).test(MIG(f).replace(/--[^\n]*/g, ""))).pop();
    assert.ok(newest, fn);
    assert.match(fnStatement(newest, fn), rule, `${fn}: newest definition (${newest}) uses the one social class rule`);
  }
});
