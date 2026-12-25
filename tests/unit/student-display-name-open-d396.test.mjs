// D-396 / D-395 (owner orders 2026-12-15): administrative name registration opens ONLY once the class boundary is in force.
// Step by step through the release chain, with synthetic pupils of one teacher in two groups, a pupil without a group,
// another teacher's pupil, a super_admin and unauthorised callers:
//   after D-395 part 1 + part 2 + D-394 (phase A) → after D-396 groups (M4) → after 'Min klasse' (M7) but before 'Alle' (M8)
//   → after M8 but before the opening → after the opening (20261203220460).
// Allowed and refused actions, alternative write paths, group changes, interrupted/refused openings, and mutation tests
// showing that weakening the boundary or the privilege restriction is detected. PGlite (real PostgreSQL); synthetic only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { NOT_IN_PRODUCTION } from "../isolated/schema/replay-plan.mjs";

const MIGDIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "migrations");
const MIG = (f) => readFileSync(join(MIGDIR, f), "utf8").split("\r\n").join("\n");
const PART1 = "20261203200400_student_display_name_foundation_d395.sql";
const PART2 = "20261203200500_student_display_name_administrative_d395.sql";
const D394 = "20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql";
const D392 = "20261203220000_social_profiles_v1_d392.sql";
const M4 = "20261203220300_class_groups_d396.sql";
const M7 = "20261203220400_classroom_leaderboard_social_class_d396.sql";
const M8 = "20261203220450_global_leaderboard_social_class_d396.sql";
const OPEN = "20261203220460_student_display_name_open_d396.sql";
const ACTIVATE = "20261203220500_social_profiles_v1_activate_d392.sql";
const SCOPE = "20261026120000_leaderboard_identity_scope.sql";
const SOCIAL = "20260519000400_social.sql";
const SETTER = "public.set_student_display_name(uuid, text)";

function fnStatement(src, name) {
  const start = src.search(new RegExp(String.raw`CREATE OR REPLACE FUNCTION public\.` + name + String.raw`\(`));
  assert.ok(start >= 0, name);
  const tag = src.slice(start).match(/\bAS\s+(\$[A-Za-z0-9_]*\$)/);
  const bodyStart = start + tag.index + tag[0].length;
  return src.slice(start, src.indexOf(tag[1], bodyStart) + tag[1].length) + ";";
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TA = id(1), TB = id(2), SA = id(3);
const A1 = id(11), A2 = id(12), A3 = id(13), NOGROUP = id(15), B1 = id(21);
const PUPILS = [A1, A2, A3, NOGROUP, B1];

async function world() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, teacher_id uuid, selected_grade smallint,
      current_band smallint, placement_band smallint, active_title text);
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, prestige_score integer NOT NULL DEFAULT 0, xp integer NOT NULL DEFAULT 0);
    CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text);
    CREATE TABLE public.teacher_spotlights (teacher_id uuid, student_id uuid, label text, message text, created_at timestamptz DEFAULT now());
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated USING (true);
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
    GRANT SELECT, INSERT, DELETE ON public.profiles TO anon, authenticated;
    GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
    GRANT ALL ON public.profiles, public.student_progress, public.titles, public.teacher_spotlights TO service_role;
    INSERT INTO auth.users (id, email, created_at) VALUES
      ('${TA}','ta@x.dk', now() - interval '30 days'),('${TB}','tb@x.dk', now() - interval '30 days'),('${SA}','sa@x.dk', now() - interval '30 days'),
      ('${A1}','anna.hansen@x.dk', now()),('${A2}','bo@x.dk', now()),('${A3}','carl@x.dk', now()),('${NOGROUP}','dina@x.dk', now()),('${B1}','emil@x.dk', now());
  `);
  // production's leaderboards before D-395
  const social = MIG(SOCIAL).slice(MIG(SOCIAL).indexOf("CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()"));
  await pg.exec(social.slice(0, social.indexOf("$$;") + 3));
  const scope = MIG(SCOPE).slice(MIG(SCOPE).indexOf("CREATE OR REPLACE FUNCTION public.get_leaderboard()"));
  await pg.exec(scope.slice(0, scope.indexOf("$$;") + 3));
  // phase A: D-395 part 1 (whole file), part 2, D-394; pupils created after part 1 get the trigger name
  await pg.exec(MIG(PART1));
  await pg.exec(`INSERT INTO public.profiles (id, role, teacher_id) VALUES ('${TA}','teacher',NULL),('${TB}','teacher',NULL),('${SA}','super_admin',NULL),
      ('${A1}','student','${TA}'),('${A2}','student','${TA}'),('${A3}','student','${TA}'),('${NOGROUP}','student','${TA}'),('${B1}','student','${TB}');
    INSERT INTO public.student_progress VALUES ('${A1}',90,900),('${A2}',80,800),('${A3}',70,700),('${NOGROUP}',60,600),('${B1}',100,1000);`);
  await pg.exec(fnStatement(MIG(PART2), "get_leaderboard"));
  await pg.exec(fnStatement(MIG(D394), "get_classroom_leaderboard"));
  await pg.exec(fnStatement(MIG(D392), "social_same_class")); // D-392's base: v1, the shared teacher
  await pg.exec(`REVOKE ALL ON FUNCTION public.social_same_class(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION public.get_classroom_leaderboard(), public.get_leaderboard() TO authenticated;`);
  const as = async (who, sql, params = []) => {
    const role = who === "anon" ? "anon" : who === "service" ? "service_role" : "authenticated";
    await pg.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${role === "authenticated" ? who : ""}', false);`);
    try { return { ok: true, rows: (await pg.query(sql, params)).rows }; }
    catch (e) { return { ok: false, message: e.message }; }
    finally { await pg.exec("RESET ROLE"); }
  };
  const step = { m4: () => pg.exec(MIG(M4)), m7: () => pg.exec(MIG(M7)), m8: () => pg.exec(MIG(M8)), open: () => pg.exec(MIG(OPEN)) };
  const groups = async () => {
    const g1 = (await as(TA, "SELECT public.create_class_group('7.A') AS g")).rows[0].g;
    const g2 = (await as(TA, "SELECT public.create_class_group('9.B') AS g")).rows[0].g;
    await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2]]);
    await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A3]]);
    return { g1, g2 };
  };
  return { pg, as, step, groups };
}

async function privilegeViolations(pg, allowed = []) {
  const v = [];
  const acl = (await pg.query(`SELECT coalesce(proacl::text, 'NULL') AS a FROM pg_proc WHERE oid = '${SETTER}'::regprocedure`)).rows[0].a;
  if (acl === "NULL" || /(^|[{,])=X/.test(acl)) v.push(`PUBLIC (${acl})`);
  for (const r of ["anon", "authenticated", "service_role"]) {
    const has = (await pg.query(`SELECT has_function_privilege('${r}', '${SETTER}', 'EXECUTE') AS h`)).rows[0].h;
    if (has !== allowed.includes(r)) v.push(`${r} ${has ? "holds" : "lacks"} EXECUTE`);
  }
  return v;
}

const setName = (as, who, pupil, name) => as(who, "SELECT public.set_student_display_name($1, $2) AS r", [pupil, name]);

async function assertClosed(pg, as, label) {
  assert.deepEqual(await privilegeViolations(pg), [], `${label}: privilege matrix`);
  for (const who of [TA, TB, SA, A1, "anon", "service"]) {
    const r = await setName(as, who, A1, "Navn");
    assert.equal(r.ok, false, `${label}: ${who} refused`);
    assert.match(r.message, /permission denied/, `${label}: ${who}`);
  }
}

async function writers(pg) {
  return (await pg.query(`SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~* 'display_name\\s*:?=' ORDER BY 1`))
    .rows.map((r) => r.proname);
}

// every name a caller can see on either leaderboard, by pupil (the global list gives ids only for the own row, so names)
async function seen(as, who) {
  const cls = (await as(who, "SELECT user_id, display_name FROM public.get_classroom_leaderboard()")).rows;
  const all = (await as(who, "SELECT display_name FROM public.get_leaderboard()")).rows;
  return { cls: Object.fromEntries(cls.map((r) => [r.user_id, r.display_name])), names: new Set([...cls, ...all].map((r) => r.display_name)) };
}

test("order and accounting: the opening sorts after M7 and M8 and before the activation; it is listed as not in production", () => {
  assert.ok(M7 < OPEN && M8 < OPEN && OPEN < ACTIVATE);
  assert.ok(Object.keys(NOT_IN_PRODUCTION).includes(OPEN));
});

test("step by step: closed after phase A, after M4, after M7, after M8; opened only by the opening file", async () => {
  const { pg, as, step, groups } = await world();
  await assertClosed(pg, as, "phase A");
  await step.m4();
  await assertClosed(pg, as, "after M4");
  assert.deepEqual(await writers(pg), ["profiles_set_initial_display_name", "set_student_display_name"], "M4 adds no other name writer");
  const { g2 } = await groups();
  // the teacher panel's group actions never touch the name
  const before = (await pg.query("SELECT id, display_name FROM public.profiles ORDER BY id")).rows;
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g2, [A3, NOGROUP]]);
  await as(TA, "SELECT public.remove_from_class_group($1::uuid[])", [[NOGROUP]]);
  assert.deepEqual((await pg.query("SELECT id, display_name FROM public.profiles ORDER BY id")).rows, before);
  await step.m7();
  await assertClosed(pg, as, "after M7, before M8");
  await step.m8();
  await assertClosed(pg, as, "after M8, before opening");
  // owner decision 2026-12-15 (D-395 part 1's caller-scoped fallback): before the opening even a pupil in the SAME group sees
  // 'Elev' for a stored name (trigger or administrative); the own teacher sees it
  await pg.exec(`UPDATE public.profiles SET display_name = 'Anna H' WHERE id = '${A1}'`);
  assert.equal((await seen(as, A2)).cls[A1], "Elev", "same group, before the opening: 'Elev'");
  assert.ok(!(await seen(as, A2)).names.has("Anna H"), "same group, before the opening: the name is on neither leaderboard");
  assert.equal((await seen(as, TA)).cls[A1], "Anna H", "the own teacher keeps the name before the opening");
  await step.open();
  assert.deepEqual(await privilegeViolations(pg, ["authenticated"]), [], "after opening: exactly authenticated");
  assert.equal((await seen(as, A2)).cls[A1], "Anna H", "same group, after the opening: the name");
  assert.ok(!(await seen(as, A3)).names.has("Anna H"), "other group, after the opening: still not");
  await pg.close();
});

test("after the opening: who may register, and who sees the name (same group, other group, no group, other teacher)", async () => {
  const { pg, as, step, groups } = await world();
  await step.m4(); const { g1, g2 } = await groups(); await step.m7(); await step.m8(); await step.open();
  // allowed
  assert.equal((await setName(as, TA, A1, "Anna H")).ok, true, "own teacher");
  assert.equal((await setName(as, SA, B1, "Emil")).ok, true, "super_admin");
  // refused inside the function
  for (const [who, pupil] of [[A1, A1], [A1, A2], [TB, A1], [TA, B1], [TA, TB], [TA, id(99)]]) {
    const r = await setName(as, who, pupil, "X");
    assert.equal(r.ok, false); assert.match(r.message, /forbidden/, `${who} → ${pupil}`);
  }
  for (const who of ["anon", "service"]) assert.match((await setName(as, who, A1, "X")).message, /permission denied/);
  assert.equal((await pg.query("SELECT display_name FROM public.profiles WHERE id = $1", [A1])).rows[0].display_name, "Anna H");
  // visibility
  assert.equal((await seen(as, A2)).cls[A1], "Anna H", "same group sees the name");
  assert.ok(!(await seen(as, A3)).names.has("Anna H"), "the other group of the same teacher never sees it");
  assert.ok(!(await seen(as, NOGROUP)).names.has("Anna H"), "a pupil without a group never sees it");
  assert.ok(!(await seen(as, B1)).names.has("Anna H"), "another teacher's pupil never sees it");
  assert.deepEqual([...(await seen(as, NOGROUP)).names].filter((n) => n !== "Elev").sort(), ["dina"], "groupless: only the own name");
  assert.equal((await seen(as, TA)).cls[A1], "Anna H", "the own teacher sees it");
  // group changes take effect at once
  await as(TA, "SELECT public.set_class_group_members($1, $2::uuid[])", [g1, [A1, A2, A3]]);
  assert.equal((await seen(as, A3)).cls[A1], "Anna H", "moved into the group: sees it");
  await as(TA, "SELECT public.remove_from_class_group($1::uuid[])", [[A3]]);
  assert.ok(!(await seen(as, A3)).names.has("Anna H"), "removed: no longer sees it");
  await as(TA, "SELECT public.archive_class_group($1)", [g1]);
  assert.ok(!(await seen(as, A2)).names.has("Anna H"), "archived group: no longer a class");
  assert.ok(g2);
  await pg.close();
});

test("defence in depth: a later broader leaderboard still shows 'Elev' outside the group (the boundary lives in the name read)", async () => {
  const { pg, as, step, groups } = await world();
  await step.m4(); await groups(); await step.m7(); await step.m8(); await step.open();
  await setName(as, TA, A1, "Anna H");
  // a later migration re-creates both leaderboards with the old teacher-wide circle
  await pg.exec(fnStatement(MIG(PART2), "get_leaderboard"));
  await pg.exec(fnStatement(MIG(D394), "get_classroom_leaderboard"));
  const a3 = await seen(as, A3);
  assert.ok(A1 in a3.cls, "the broader list does list A1 to A3 …");
  assert.equal(a3.cls[A1], "Elev", "… but only as 'Elev'");
  assert.ok(!a3.names.has("Anna H"));
  // service_role cannot read names around the boundary either
  assert.equal((await as("service", "SELECT public.student_display_name($1) AS n", [A1])).ok, false);
  await pg.close();
});

test("fail-closed: the opening refuses, atomically, in every incomplete or tampered state", async () => {
  const cases = {
    "before M4 (social_same_class is the teacher rule)": async (w) => {},
    "after M4 only": async (w) => { await w.step.m4(); },
    "after M7, before M8": async (w) => { await w.step.m4(); await w.step.m7(); },
    "M8 applied, then 'Min klasse' reverted": async (w) => { await w.step.m4(); await w.step.m7(); await w.step.m8(); await w.pg.exec(fnStatement(MIG(D394), "get_classroom_leaderboard")); },
    "M4 applied, then social_same_class reverted to the teacher rule": async (w) => { await w.step.m4(); await w.step.m7(); await w.step.m8(); await w.pg.exec(fnStatement(MIG(D392), "social_same_class")); },
    "social_same_class executable by authenticated": async (w) => { await w.step.m4(); await w.step.m7(); await w.step.m8(); await w.pg.exec("GRANT EXECUTE ON FUNCTION public.social_same_class(uuid, uuid) TO authenticated"); },
    "superseded part 1 live (setter already granted)": async (w) => { await w.step.m4(); await w.step.m7(); await w.step.m8(); await w.pg.exec(`GRANT EXECUTE ON FUNCTION ${SETTER} TO authenticated, service_role`); },
  };
  for (const [label, prepare] of Object.entries(cases)) {
    const w = await world();
    await prepare(w);
    const fnBefore = (await w.pg.query("SELECT pg_get_functiondef('public.student_display_name(uuid)'::regprocedure) AS d")).rows[0].d;
    const aclBefore = (await w.pg.query(`SELECT proacl::text AS a FROM pg_proc WHERE oid = '${SETTER}'::regprocedure`)).rows[0].a;
    await assert.rejects(w.step.open(), /d396_open_refused/, label);
    assert.equal((await w.pg.query("SELECT pg_get_functiondef('public.student_display_name(uuid)'::regprocedure) AS d")).rows[0].d, fnBefore, `${label}: name read unchanged`);
    assert.equal((await w.pg.query(`SELECT proacl::text AS a FROM pg_proc WHERE oid = '${SETTER}'::regprocedure`)).rows[0].a, aclBefore, `${label}: grants unchanged`);
    await w.pg.close();
  }
});

test("repository guard: no later file may re-open the setter or un-gate the name read", () => {
  const files = readdirSync(MIGDIR).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  const code = (f) => MIG(f).replace(/--[^\n]*/g, "");
  const granting = files.filter((f) => /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.set_student_display_name/i.test(code(f)));
  assert.deepEqual(granting, [OPEN], "only the opening grants EXECUTE on the setter");
  const newestRead = files.filter((f) => /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.student_display_name\s*\(/.test(code(f))).pop();
  assert.equal(newestRead, OPEN, "the newest name read is the gated one");
  assert.match(fnStatement(MIG(newestRead), "student_display_name"), /public\.social_same_class\(auth\.uid\(\), p\.id\)/);
  const newestSetter = files.filter((f) => /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.set_student_display_name\s*\(/.test(code(f))).pop();
  assert.match(fnStatement(MIG(newestSetter), "set_student_display_name"), /v_role = 'super_admin' OR \(v_role = 'teacher' AND v_target_teacher = v_uid\)/);
  // the gate is only as narrow as social_same_class: its newest definition must stay D-396's group rule
  const newestSame = files.filter((f) => /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.social_same_class\s*\(/.test(code(f))).pop();
  const same = fnStatement(MIG(newestSame), "social_same_class");
  assert.match(same, /public\.class_group_members/, `${newestSame}: social_same_class is the group rule`);
  assert.match(same, /archived_at IS NULL/, `${newestSame}: archived groups do not count`);
});

test("mutations: weakening the opening file is detected", async () => {
  const src = MIG(OPEN);
  const GATE = "            OR public.social_same_class(auth.uid(), p.id))";
  const CHECK_ALL = "  IF v_all !~ 'public\\.social_same_class\\(v_uid, c\\.id\\)' THEN";
  const GRANT = `GRANT EXECUTE ON FUNCTION ${SETTER} TO authenticated;`;
  for (const anchor of [GATE, CHECK_ALL, GRANT]) assert.equal(src.split(anchor).length, 2, `anchor present once: ${anchor.trim()}`);
  const run = async (mutant, after) => {
    const w = await world();
    await w.step.m4(); await w.groups(); await w.step.m7();
    if (after !== "skip m8") await w.step.m8();
    try { await w.pg.exec(mutant); } catch (e) { await w.pg.close(); return { refused: true }; }
    return { w };
  };
  // 1. the gate removed: the name escapes the group through a broader list
  {
    const { w } = await run(src.replace(GATE, () => "            OR true)"));
    await setName(w.as, TA, A1, "Anna H");
    await w.pg.exec(fnStatement(MIG(D394), "get_classroom_leaderboard"));
    assert.equal((await seen(w.as, A3)).cls[A1], "Anna H", "without the gate the defence test would fail");
    await w.pg.close();
  }
  // 2. the 'Alle' check removed: the opening no longer refuses before M8
  {
    const r = await run(src.replace(CHECK_ALL, () => "  IF false THEN"), "skip m8");
    assert.ok(!r.refused, "without the check the fail-closed test would fail");
    await r.w.pg.close();
  }
  // 3. service_role added to the grant: the privilege matrix catches it (the post-check refuses it inside the file)
  {
    const r = await run(src.replace(GRANT, () => `GRANT EXECUTE ON FUNCTION ${SETTER} TO authenticated, service_role;`));
    assert.ok(r.refused, "the file's own post-check refuses a wider grant");
  }
  // 4. the post-check and the grant both widened: the test's privilege matrix catches it
  {
    const wide = src.replace(GRANT, () => `GRANT EXECUTE ON FUNCTION ${SETTER} TO authenticated, service_role;`).replace(/DO \$postcheck\$[\s\S]*\$postcheck\$;/, "");
    const { w } = await run(wide);
    assert.ok((await privilegeViolations(w.pg, ["authenticated"])).length > 0);
    await w.pg.close();
  }
});
