// RUNTIME + SECURITY proof for migration 20261223010000_e2e_reset_self (SEC-KEY-01 spor D / P6),
// in PGlite (in-process PostgreSQL). Synthetic users only; no network, no production.
//
// The fixture models production as read (read-only catalog, 2026-12-22): Supabase's API roles and
// their default EXECUTE grants in schema public; auth.uid() from request.jwt.claims; auth.users with
// raw_app_meta_data / raw_user_meta_data and no table grant to the API roles; public.profiles with
// production's two policies (profiles_select, profiles_self_update), its table grants and its
// column-level UPDATE grant (only current_band, placement_band), and production's
// validate_avatar_identity trigger body; question_instances, question_attempts (FK NO ACTION, as in
// production) and student_level_fold_log (FK ON DELETE CASCADE).
//
// Cases T-01 … T-17 follow the security test plan (DESIGN-E2E-RESET-SELF-20261222.md §6). T-20:
// every access check of the migration is removed one at a time (mutants) and at least one case must
// fail for each. Not covered here (and therefore NOT claimed): PostgREST schema exposure and the real
// GoTrue updateUser behaviour (T-03/T-08 network halves — isolated stack), T-18/T-19 (the spec/workflow
// PRs of later steps).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FILE = "supabase/migrations/20261223010000_e2e_reset_self.sql";
const MIGRATION = readFileSync(join(ROOT, FILE), "utf8").split("\r\n").join("\n");

// Synthetic ids.
const P0 = "00000000-0000-4000-8000-0000000000a0"; // primary  slot 0
const S0 = "00000000-0000-4000-8000-0000000000b0"; // student2 slot 0
const T0 = "00000000-0000-4000-8000-0000000000c0"; // teacher  slot 0
const O0 = "00000000-0000-4000-8000-0000000000d0"; // owner    slot 0
const P1 = "00000000-0000-4000-8000-0000000000a1"; // primary  slot 1
const O1 = "00000000-0000-4000-8000-0000000000d1"; // owner    slot 1
const P2 = "00000000-0000-4000-8000-0000000000a2"; // primary  slot 2 (registry row disabled)
const O2 = "00000000-0000-4000-8000-0000000000d2"; // owner    slot 2
const R1 = "00000000-0000-4000-8000-0000000000e1"; // real pupil, no marker
const RT = "00000000-0000-4000-8000-0000000000e2"; // real teacher, same full_name as O0
const XU = "00000000-0000-4000-8000-0000000000f1"; // marker only in user_metadata (T-03)
const YU = "00000000-0000-4000-8000-0000000000f2"; // correct app marker, no registry row (T-04)
const Q = "00000000-0000-4000-8000-00000000cafe";

const mk = (slot, kind) => JSON.stringify({ laerlig_e2e: { v: 1, slot, kind } });

const FIXTURE = `
  CREATE ROLE anon NOLOGIN NOINHERIT NOBYPASSRLS;
  CREATE ROLE authenticated NOLOGIN NOINHERIT NOBYPASSRLS;
  CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  -- Supabase: new functions/tables in public are granted to the API roles by default.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text,
    raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb, raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb);
  REVOKE ALL ON auth.users FROM anon, authenticated;

  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE TABLE public.profiles (
    id uuid PRIMARY KEY, role text NOT NULL, full_name text, teacher_id uuid,
    selected_grade smallint, placement_band smallint, current_band smallint, active_domains text[],
    equipped_slots jsonb NOT NULL DEFAULT '{}'::jsonb, avatar_identity jsonb NOT NULL DEFAULT '{}'::jsonb);
  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION public.auth_profile_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public' AS $$ SELECT role FROM profiles WHERE id = auth.uid(); $$;
  CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
    USING ((id = (SELECT auth.uid())) OR ((role = 'student') AND (teacher_id = (SELECT auth.uid()))
           AND ((SELECT public.auth_profile_role()) = 'teacher')));
  CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated
    USING (id = auth.uid()) WITH CHECK ((id = auth.uid()) AND (role = public.auth_profile_role()));
  REVOKE ALL ON public.profiles FROM anon, authenticated;
  GRANT INSERT, SELECT, DELETE, REFERENCES, TRIGGER ON public.profiles TO anon, authenticated;
  GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;

  CREATE FUNCTION public.northstar_catalogue() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$ SELECT '{}'::jsonb $$;
  CREATE FUNCTION public.validate_avatar_identity() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$
  BEGIN
    IF NEW.avatar_identity IS DISTINCT FROM OLD.avatar_identity THEN
      IF NEW.avatar_identity IS NULL OR jsonb_typeof(NEW.avatar_identity) <> 'object' THEN
        RAISE EXCEPTION 'avatar_identity must be a JSON object';
      END IF;
      IF NEW.avatar_identity <> '{}'::jsonb THEN
        IF EXISTS (SELECT 1 FROM jsonb_object_keys(NEW.avatar_identity) AS k
                   WHERE k NOT IN ('v', 'body_type', 'chosen_at', 'hairstyle', 'skin_tone', 'hair_color', 'northstar')) THEN
          RAISE EXCEPTION 'avatar_identity contains unknown keys';
        END IF;
        IF (NEW.avatar_identity->>'v') IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'avatar_identity.v must be 1'; END IF;
        IF (NEW.avatar_identity->>'body_type') IS NULL
           OR (NEW.avatar_identity->>'body_type') NOT IN ('male', 'female', 'neutral') THEN
          RAISE EXCEPTION 'avatar_identity.body_type must be male, female, or neutral';
        END IF;
        IF (NEW.avatar_identity ? 'hairstyle') AND (NEW.avatar_identity->>'hairstyle') NOT IN
             ('default', 'braid', 'short', 'curly', 'long', 'sidecut', 'buzzcut', 'tousled', 'ponytail', 'buzz', 'afro') THEN
          RAISE EXCEPTION 'avatar_identity.hairstyle invalid';
        END IF;
      END IF;
    END IF;
    RETURN NEW;
  END; $f$;
  CREATE TRIGGER validate_avatar_identity BEFORE UPDATE OF avatar_identity ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.validate_avatar_identity();

  CREATE TABLE public.question_instances (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL, question_id uuid NOT NULL, answered boolean NOT NULL DEFAULT false);
  CREATE TABLE public.question_attempts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question_instance_id uuid NOT NULL REFERENCES public.question_instances(id), student_id uuid NOT NULL);
  CREATE TABLE public.student_level_fold_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question_instance_id uuid REFERENCES public.question_instances(id) ON DELETE CASCADE, student_id uuid NOT NULL);
  CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, xp int NOT NULL DEFAULT 0, coins int NOT NULL DEFAULT 0);
  CREATE TABLE public.user_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, item_id text);
  ALTER TABLE public.question_instances ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.question_attempts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.student_level_fold_log ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.user_items ENABLE ROW LEVEL SECURITY;

  INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
    ('${P0}', 'p0@e2e.invalid', '${mk(0, "primary")}', '{}'),
    ('${S0}', 's0@e2e.invalid', '${mk(0, "student2")}', '{}'),
    ('${T0}', 't0@e2e.invalid', '${mk(0, "teacher")}', '{}'),
    ('${O0}', 'o0@e2e.invalid', '${mk(0, "owner")}', '{}'),
    ('${P1}', 'p1@e2e.invalid', '${mk(1, "primary")}', '{}'),
    ('${O1}', 'o1@e2e.invalid', '${mk(1, "owner")}', '{}'),
    ('${P2}', 'p2@e2e.invalid', '${mk(2, "primary")}', '{}'),
    ('${O2}', 'o2@e2e.invalid', '${mk(2, "owner")}', '{}'),
    ('${R1}', 'r1@elev.invalid', '{}', '{}'),
    ('${RT}', 'rt@laerer.invalid', '{}', '{}'),
    ('${XU}', 'x@e2e.invalid', '{}', '${mk(0, "primary")}'),
    ('${YU}', 'y@e2e.invalid', '${mk(3, "primary")}', '{}');
  INSERT INTO public.profiles (id, role, full_name, teacher_id, selected_grade, placement_band) VALUES
    ('${P0}', 'student', 'Test Elev', '${RT}', 5, 1),
    ('${S0}', 'student', 'Test Elev 2', '${T0}', 5, 1),
    ('${T0}', 'teacher', 'Test Lærer', NULL, NULL, NULL),
    ('${O0}', 'teacher', 'Fælles Navn', NULL, NULL, NULL),
    ('${P1}', 'student', 'Test Elev slot 1', '${O1}', 5, 1),
    ('${O1}', 'teacher', 'Ejer slot 1', NULL, NULL, NULL),
    ('${P2}', 'student', 'Test Elev slot 2', '${O2}', 5, 1),
    ('${O2}', 'teacher', 'Ejer slot 2', NULL, NULL, NULL),
    ('${R1}', 'student', 'Rigtig Elev', '${RT}', 4, 3),
    ('${RT}', 'teacher', 'Fælles Navn', NULL, NULL, NULL),
    ('${XU}', 'student', 'X', '${O0}', 5, 1),
    ('${YU}', 'student', 'Y', NULL, 5, 1);
  INSERT INTO public.question_instances (student_id, question_id)
    SELECT u, '${Q}'::uuid FROM unnest(ARRAY['${P0}','${P0}','${S0}','${P1}','${R1}','${R1}','${XU}','${YU}']::uuid[]) AS u;
  INSERT INTO public.student_level_fold_log (question_instance_id, student_id)
    SELECT id, student_id FROM public.question_instances;
  INSERT INTO public.student_progress (student_id, xp, coins)
    SELECT id, 100, 50 FROM public.profiles WHERE role = 'student';
  INSERT INTO public.user_items (user_id, item_id)
    SELECT id, 'cape' FROM public.profiles WHERE role = 'student';
`;

const REGISTRY = `
  INSERT INTO private.e2e_accounts (user_id, slot, kind, enabled) VALUES
    ('${P0}', 0, 'primary', true), ('${S0}', 0, 'student2', true), ('${T0}', 0, 'teacher', true),
    ('${O0}', 0, 'owner', true), ('${P1}', 1, 'primary', true), ('${O1}', 1, 'owner', true),
    ('${P2}', 2, 'primary', false), ('${O2}', 2, 'owner', true);
`;

async function freshDb(migrationSql) {
  const db = new PGlite();
  await db.exec(FIXTURE);
  await db.exec(migrationSql);
  await db.exec(REGISTRY);
  return db;
}

async function as(db, role, sub, sql, params = []) {
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [sub ? JSON.stringify({ sub, role }) : ""]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claims', '', false)");
  }
}
async function errOf(promise) {
  try { await promise; return null; } catch (e) { return String(e?.message ?? e); }
}
const reset = (db, sub, fixture = "baseline", role = "authenticated") =>
  as(db, role, sub, "SELECT public.e2e_reset_self($1) AS r", [fixture]);
const whoami = (db, sub) => as(db, "authenticated", sub, "SELECT public.e2e_whoami() AS r");
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const logCount = async (db) => Number((await one(db, "SELECT count(*)::int AS n FROM private.e2e_reset_log")).n);

// Fingerprint of every row in the touched tables that does NOT belong to `exceptId`.
async function othersHash(db, exceptId) {
  const r = await one(db, `SELECT md5(concat_ws('|',
      (SELECT string_agg(row(p.*)::text, ',' ORDER BY p.id) FROM public.profiles p WHERE p.id <> $1),
      (SELECT string_agg(row(q.*)::text, ',' ORDER BY q.id) FROM public.question_instances q WHERE q.student_id <> $1),
      (SELECT string_agg(row(f.*)::text, ',' ORDER BY f.id) FROM public.student_level_fold_log f WHERE f.student_id <> $1),
      (SELECT string_agg(row(a.*)::text, ',' ORDER BY a.id) FROM public.question_attempts a),
      (SELECT string_agg(row(s.*)::text, ',' ORDER BY s.student_id) FROM public.student_progress s),
      (SELECT string_agg(row(i.*)::text, ',' ORDER BY i.id) FROM public.user_items i),
      (SELECT string_agg(row(e.*)::text, ',' ORDER BY e.user_id) FROM private.e2e_accounts e),
      (SELECT string_agg(row(u.*)::text, ',' ORDER BY u.id) FROM auth.users u))) AS h`, [exceptId]);
  return r.h;
}
async function ownHash(db, id) {
  const r = await one(db, `SELECT md5(concat_ws('|',
      (SELECT row(p.*)::text FROM public.profiles p WHERE p.id = $1),
      (SELECT string_agg(row(q.*)::text, ',' ORDER BY q.id) FROM public.question_instances q WHERE q.student_id = $1))) AS h`, [id]);
  return r.h;
}
const setMarker = (db, id, json) => db.query("UPDATE auth.users SET raw_app_meta_data = $2::jsonb WHERE id = $1", [id, json]);

// ── The security cases. Each returns normally on PASS and throws on FAIL. ─────────────────────────
const CASES = [
  ["T-01 anon kan ikke kalde; authenticated uden sub giver E2E_NO_SESSION", async (db) => {
    const before = await ownHash(db, P0);
    const e1 = await errOf(reset(db, null, "baseline", "anon"));
    assert.match(e1 ?? "", /permission denied/);
    const e2 = await errOf(reset(db, null));
    assert.match(e2 ?? "", /E2E_NO_SESSION/);
    assert.equal(await ownHash(db, P0), before);
  }],
  ["T-02 almindelig elev uden markør afvises uden skrivning", async (db) => {
    const before = await ownHash(db, R1); const n = await logCount(db);
    assert.match(await errOf(reset(db, R1)) ?? "", /E2E_NOT_A_TEST_ACCOUNT/);
    assert.equal(await ownHash(db, R1), before); assert.equal(await logCount(db), n);
  }],
  ["T-03 markør i user_metadata tæller ikke; auth.users kan ikke skrives af brugeren", async (db) => {
    assert.match(await errOf(reset(db, XU)) ?? "", /E2E_NOT_A_TEST_ACCOUNT/);
    const e = await errOf(as(db, "authenticated", XU,
      `UPDATE auth.users SET raw_app_meta_data = '${mk(0, "primary")}'::jsonb WHERE id = '${XU}'`));
    assert.match(e ?? "", /permission denied/);
  }],
  ["T-04 korrekt app-markør uden registerrække afvises; registeret kræver markør", async (db) => {
    assert.match(await errOf(reset(db, YU)) ?? "", /E2E_NOT_A_TEST_ACCOUNT/);
    assert.match(await errOf(db.query(`INSERT INTO private.e2e_accounts (user_id, slot, kind) VALUES ('${R1}', 3, 'primary')`)) ?? "",
      /E2E_REGISTRY_MARKER_MISMATCH/);
    assert.match(await errOf(db.query(`INSERT INTO private.e2e_accounts (user_id, slot, kind) VALUES ('${YU}', 2, 'student2')`)) ?? "",
      /E2E_REGISTRY_MARKER_MISMATCH|duplicate key/);
    // Empty object, scalar and JSON null: always the fixed code, never a stray Postgres error.
    for (const bad of [{ laerlig_e2e: {} }, { laerlig_e2e: "x" }, { laerlig_e2e: null }, { laerlig_e2e: [1] }]) {
      await setMarker(db, R1, JSON.stringify(bad));
      assert.match(await errOf(db.query(`INSERT INTO private.e2e_accounts (user_id, slot, kind) VALUES ('${R1}', 3, 'teacher')`)) ?? "",
        /E2E_REGISTRY_MARKER_MISMATCH/, JSON.stringify(bad));
    }
    await setMarker(db, R1, "{}");
  }],
  ["T-05 registerrække med enabled=false afvises", async (db) => {
    assert.match(await errOf(reset(db, P2)) ?? "", /E2E_NOT_A_TEST_ACCOUNT/);
  }],
  ["T-06 markør ændret efter registrering (ekstra nøgle, v, slot, kind, tom) afvises", async (db) => {
    const good = mk(1, "primary");
    const variants = [
      { laerlig_e2e: { v: 1, slot: 1, kind: "primary", admin: true } },
      { laerlig_e2e: { v: 2, slot: 1, kind: "primary" } },
      { laerlig_e2e: { v: 1, slot: "1", kind: "primary" } },
      { laerlig_e2e: { v: 1, slot: 0, kind: "primary" } },
      { laerlig_e2e: { v: 1, slot: 1, kind: "teacher" } },
      { laerlig_e2e: {} },
      { laerlig_e2e: null },
      { laerlig_e2e: "primary" },
      { laerlig_e2e: [1, 1, "primary"] },
      {},
    ];
    try {
      for (const v of variants) {
        await setMarker(db, P1, JSON.stringify(v));
        assert.match(await errOf(reset(db, P1)) ?? "", /E2E_NOT_A_TEST_ACCOUNT/, JSON.stringify(v));
        assert.deepEqual((await whoami(db, P1)).rows[0].r, { ok: false }, JSON.stringify(v));
      }
    } finally { await setMarker(db, P1, good); }
  }],
  ["T-07 profiles.role passer ikke til kind afvises", async (db) => {
    await db.query(`UPDATE public.profiles SET role = 'teacher' WHERE id = '${P1}'`);
    try { assert.match(await errOf(reset(db, P1)) ?? "", /E2E_NOT_A_TEST_ACCOUNT/); }
    finally { await db.query(`UPDATE public.profiles SET role = 'student' WHERE id = '${P1}'`); }
  }],
  ["T-08 authenticated/anon/service_role kan ikke tilgå private.* eller e2e_caller", async (db) => {
    for (const role of ["authenticated", "anon", "service_role"]) {
      for (const sql of [
        "SELECT * FROM private.e2e_accounts",
        "SELECT * FROM private.e2e_reset_log",
        `INSERT INTO private.e2e_accounts (user_id, slot, kind) VALUES ('${YU}', 3, 'primary')`,
        "SELECT * FROM private.e2e_caller()",
      ]) {
        assert.match(await errOf(as(db, role, P0, sql)) ?? "", /permission denied/, `${role}: ${sql}`);
      }
    }
  }],
  ["T-09 brugeren kan ikke selv ændre role, teacher_id eller app_metadata direkte", async (db) => {
    for (const sql of [
      `UPDATE public.profiles SET role = 'super_admin' WHERE id = '${P0}'`,
      `UPDATE public.profiles SET teacher_id = '${RT}' WHERE id = '${P0}'`,
      `UPDATE auth.users SET raw_app_meta_data = '{}'::jsonb WHERE id = '${P0}'`,
    ]) assert.match(await errOf(as(db, "authenticated", P0, sql)) ?? "", /permission denied/, sql);
  }],
  ["T-10 ukendt og SQL-agtig fixture afvises uden skrivning", async (db) => {
    const before = await ownHash(db, P0); const n = await logCount(db);
    for (const f of ["baseline; DROP TABLE public.profiles; --", "BASELINE", "", "avatar-default", null]) {
      assert.match(await errOf(reset(db, P0, f)) ?? "", /E2E_UNKNOWN_FIXTURE/, String(f));
    }
    assert.equal(await ownHash(db, P0), before); assert.equal(await logCount(db), n);
    assert.ok(await one(db, "SELECT to_regclass('public.profiles') IS NOT NULL AS ok").then((r) => r.ok));
  }],
  ["T-11 nulstilling af P0 ændrer ingen andres rækker (og P0's egne ændres)", async (db) => {
    const others = await othersHash(db, P0);
    const own = await ownHash(db, P0);
    const r = (await reset(db, P0)).rows[0].r;
    assert.deepEqual(r, { ok: true, fixture: "baseline", kind: "primary", slot: 0 });
    assert.equal(await othersHash(db, P0), others);
    assert.notEqual(await ownHash(db, P0), own);
  }],
  ["T-12 teacher_id sættes til slot-læreren fra registeret, aldrig en anden lærer", async (db) => {
    await db.query(`UPDATE public.profiles SET teacher_id = '${RT}' WHERE id IN ('${P0}', '${S0}')`);
    await reset(db, P0); await reset(db, S0);
    assert.equal((await one(db, `SELECT teacher_id FROM public.profiles WHERE id = '${P0}'`)).teacher_id, O0);
    assert.equal((await one(db, `SELECT teacher_id FROM public.profiles WHERE id = '${S0}'`)).teacher_id, T0);
    // Slot teacher no longer valid (marker removed) → refused, nothing written.
    await setMarker(db, O1, "{}");
    try {
      const before = await ownHash(db, P1);
      assert.match(await errOf(reset(db, P1)) ?? "", /E2E_SLOT_TEACHER_MISSING/);
      assert.equal(await ownHash(db, P1), before);
    } finally { await setMarker(db, O1, mk(1, "owner")); }
    // Slot teacher disabled → refused.
    await db.query(`UPDATE private.e2e_accounts SET enabled = false WHERE user_id = '${O1}'`);
    try { assert.match(await errOf(reset(db, P1)) ?? "", /E2E_SLOT_TEACHER_MISSING/); }
    finally { await db.query(`UPDATE private.e2e_accounts SET enabled = true WHERE user_id = '${O1}'`); }
  }],
  ["T-13 fixture-værdier er faste og idempotente; coins/XP/genstande røres ikke", async (db) => {
    const sp = await one(db, `SELECT xp, coins FROM public.student_progress WHERE student_id = '${P0}'`);
    const items = await one(db, `SELECT count(*)::int AS n FROM public.user_items WHERE user_id = '${P0}'`);
    await reset(db, P0);
    const a = await one(db, `SELECT selected_grade, placement_band, current_band, active_domains, teacher_id, role,
        avatar_identity - 'chosen_at' AS ident, avatar_identity ->> 'chosen_at' AS chosen FROM public.profiles WHERE id = '${P0}'`);
    await reset(db, P0);
    const b = await one(db, `SELECT selected_grade, placement_band, current_band, active_domains, teacher_id, role,
        avatar_identity - 'chosen_at' AS ident FROM public.profiles WHERE id = '${P0}'`);
    const { chosen, ...a2 } = a;
    assert.deepEqual(a2, b);
    assert.deepEqual(b, { selected_grade: 9, placement_band: 2, current_band: null, active_domains: null,
      teacher_id: O0, role: "student", ident: { v: 1, body_type: "neutral", hairstyle: "default" } });
    assert.match(chosen, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal((await one(db, `SELECT count(*)::int AS n FROM public.question_instances WHERE student_id = '${P0}'`)).n, 0);
    assert.deepEqual(await one(db, `SELECT xp, coins FROM public.student_progress WHERE student_id = '${P0}'`), sp);
    assert.deepEqual(await one(db, `SELECT count(*)::int AS n FROM public.user_items WHERE user_id = '${P0}'`), items);
  }],
  ["T-13b lærer-konti kan ikke bruge elev-fixturen", async (db) => {
    const n = await logCount(db);
    for (const id of [T0, O0]) assert.match(await errOf(reset(db, id)) ?? "", /E2E_FIXTURE_NOT_FOR_KIND/);
    assert.equal(await logCount(db), n);
  }],
  ["T-14 funktionernes attributter og rettigheder", async (db) => {
    const rows = (await db.query(`SELECT p.oid::regprocedure::text AS f, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) AS owner
        FROM pg_proc p WHERE p.oid IN ('public.e2e_reset_self(text)'::regprocedure, 'public.e2e_whoami()'::regprocedure)
        ORDER BY 1`)).rows;
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.equal(r.prosecdef, true, r.f);
      assert.deepEqual(r.proconfig, ['search_path=""'], r.f);
      assert.equal(r.owner, (await one(db, "SELECT current_user AS u")).u, r.f);
    }
    for (const f of ["public.e2e_reset_self(text)", "public.e2e_whoami()"]) {
      assert.equal((await one(db, `SELECT has_function_privilege('anon', '${f}', 'EXECUTE') AS x`)).x, false, f);
      assert.equal((await one(db, `SELECT has_function_privilege('service_role', '${f}', 'EXECUTE') AS x`)).x, false, f);
      assert.equal((await one(db, `SELECT has_function_privilege('authenticated', '${f}', 'EXECUTE') AS x`)).x, true, f);
      const acl = (await one(db, `SELECT coalesce(proacl::text, '') AS a FROM pg_proc WHERE oid = '${f}'::regprocedure`)).a;
      assert.doesNotMatch(acl, /[{,]=X/, `${f}: PUBLIC must not have EXECUTE (${acl})`);
    }
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal((await one(db, `SELECT has_schema_privilege('${role}', 'private', 'USAGE') AS x`)).x, false, role);
      for (const t of ["private.e2e_accounts", "private.e2e_reset_log"]) {
        for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
          assert.equal((await one(db, `SELECT has_table_privilege('${role}', '${t}', '${priv}') AS x`)).x, false, `${role} ${priv} ${t}`);
        }
      }
      for (const f of ["private.e2e_caller()", "private.e2e_accounts_check()"]) {
        assert.equal((await one(db, `SELECT has_function_privilege('${role}', '${f}', 'EXECUTE') AS x`)).x, false, `${role} ${f}`);
      }
    }
    const src = (await one(db, "SELECT prosrc FROM pg_proc WHERE oid = 'public.e2e_reset_self(text)'::regprocedure")).prosrc;
    assert.doesNotMatch(src, /\bEXECUTE\b|format\s*\(/i, "no dynamic SQL");
  }],
  ["T-15 e2e_whoami for ikke-markeret bruger giver kun {ok:false}; for testkonto kun kind/slot", async (db) => {
    for (const id of [R1, XU, YU, P2]) assert.deepEqual((await whoami(db, id)).rows[0].r, { ok: false }, id);
    assert.deepEqual((await whoami(db, S0)).rows[0].r, { ok: true, kind: "student2", slot: 0 });
    assert.deepEqual((await whoami(db, null)).rows[0].r, { ok: false });
  }],
  ["T-16 fejl midt i nulstillingen ruller hele kaldet tilbage", async (db) => {
    // Own fixture row: earlier cases may already have reset S0's question_instances.
    await db.query(`INSERT INTO public.question_instances (student_id, question_id) VALUES ('${S0}', '${Q}')`);
    const seeded = await db.query(`INSERT INTO public.question_attempts (question_instance_id, student_id)
        SELECT id, student_id FROM public.question_instances WHERE student_id = '${S0}' LIMIT 1 RETURNING id`);
    assert.equal(seeded.rows.length, 1, "T-16 needs one attempt row");
    try {
      await db.query(`UPDATE public.profiles SET selected_grade = 3 WHERE id = '${S0}'`);
      const before = await ownHash(db, S0); const n = await logCount(db);
      assert.match(await errOf(reset(db, S0)) ?? "", /foreign key/);
      assert.equal(await ownHash(db, S0), before);
      assert.equal(await logCount(db), n);
    } finally { await db.query(`DELETE FROM public.question_attempts WHERE student_id = '${S0}'`); }
  }],
  ["T-17 præcis én logrække pr. vellykket kald og ingen ved afvisning", async (db) => {
    const n = await logCount(db);
    await errOf(reset(db, R1)); await errOf(reset(db, P0, "x"));
    assert.equal(await logCount(db), n);
    await reset(db, P0);
    assert.equal(await logCount(db), n + 1);
    const last = await one(db, "SELECT user_id, fixture FROM private.e2e_reset_log ORDER BY id DESC LIMIT 1");
    assert.deepEqual(last, { user_id: P0, fixture: "baseline" });
  }],
];

async function runCases(migrationSql) {
  const db = await freshDb(migrationSql);
  const failed = [];
  try {
    for (const [name, fn] of CASES) {
      try { await fn(db); } catch (e) { failed.push(`${name}: ${String(e?.message ?? e).split("\n")[0]}`); }
    }
  } finally { await db.close(); }
  return failed;
}

test("migrationen: alle sikkerhedstests T-01 … T-17 består", async () => {
  const failed = await runCases(MIGRATION);
  assert.deepEqual(failed, []);
});

// T-20: remove each access check, one at a time. Every mutant must be killed by at least one case.
const MUTANTS = [
  ["4.2.1 session-check", "IF auth.uid() IS NULL THEN\n    RAISE EXCEPTION 'E2E_NO_SESSION'", "IF false THEN\n    RAISE EXCEPTION 'E2E_NO_SESSION'"],
  ["4.2.2 markørens type", "  IF v_marker IS NULL OR jsonb_typeof(v_marker) IS DISTINCT FROM 'object' THEN\n    RETURN;", "  IF v_marker IS NULL THEN\n    RETURN;"],
  ["4.2.2 markørens nøglesæt", "IS DISTINCT FROM ARRAY['kind', 'slot', 'v'] THEN\n    RETURN;", "IS NULL AND false THEN\n    RETURN;"],
  ["4.2.2 markørens version", "  IF (v_marker -> 'v') IS DISTINCT FROM '1'::jsonb THEN\n    RETURN;", "  IF false THEN\n    RETURN;"],
  ["4.2.3 registeret: enabled", "     AND a.enabled\n     AND to_jsonb(a.slot)", "     AND to_jsonb(a.slot)"],
  ["4.2.3 registeret: slot = markør", "     AND to_jsonb(a.slot) = v_marker -> 'slot'\n", ""],
  ["4.2.3 registeret: kind = markør", "     AND to_jsonb(a.kind) = v_marker -> 'kind';", "     ;"],
  ["4.2.4 rollekontrol", "IF v_role IS DISTINCT FROM (CASE kind", "IF false AND v_role IS DISTINCT FROM (CASE kind"],
  ["4.2.5 fast fixture-liste", "IF p_fixture IS NULL OR p_fixture NOT IN ('baseline') THEN", "IF false THEN"],
  ["4.3 kun egne question_instances", "DELETE FROM public.question_instances qi WHERE qi.student_id = c.user_id;", "DELETE FROM public.question_instances qi;"],
  ["4.3 kun egen profil", "     WHERE p.id = c.user_id;\n  END IF;", "     WHERE true;\n  END IF;"],
  ["4.4 slot-lærerens markør", "       AND u.raw_app_meta_data -> 'laerlig_e2e'\n           = jsonb_build_object('v', 1, 'slot', c.slot, 'kind', v_teacher_kind);", "       AND true;"],
  ["4.4 slot-lærer aktiv", "     WHERE a.slot = c.slot\n       AND a.kind = v_teacher_kind\n       AND a.enabled\n", "     WHERE a.slot = c.slot\n       AND a.kind = v_teacher_kind\n"],
  ["kind-begrænsning af fixture", "IF c.kind NOT IN ('primary', 'student2') THEN", "IF false THEN"],
  ["registertriggerens typekontrol", "  IF v_marker IS NULL OR jsonb_typeof(v_marker) IS DISTINCT FROM 'object' THEN\n    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH'", "  IF false THEN\n    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH'"],
  ["registertriggerens indholdskontrol", "     OR (v_marker -> 'kind') IS DISTINCT FROM to_jsonb(NEW.kind) THEN\n    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH' USING ERRCODE = '23514';", "     OR (v_marker -> 'kind') IS DISTINCT FROM to_jsonb(NEW.kind) THEN\n    NULL;"],
  ["anon-revoke", "REVOKE ALL ON FUNCTION public.e2e_reset_self(text) FROM anon, service_role;", "REVOKE ALL ON FUNCTION public.e2e_reset_self(text) FROM service_role;"],
  ["schema-revoke", "REVOKE ALL ON SCHEMA private FROM anon, authenticated, service_role;", "GRANT USAGE ON SCHEMA private TO authenticated;"],
  ["tabel-revoke", "REVOKE ALL ON TABLE private.e2e_accounts FROM anon, authenticated, service_role;", "GRANT USAGE ON SCHEMA private TO authenticated; GRANT ALL ON TABLE private.e2e_accounts TO authenticated;"],
  ["search_path", "LANGUAGE plpgsql\nVOLATILE\nSECURITY DEFINER\nSET search_path = ''", "LANGUAGE plpgsql\nVOLATILE\nSECURITY DEFINER\nSET search_path = public"],
  ["revisionsspor", "  INSERT INTO private.e2e_reset_log (user_id, fixture) VALUES (c.user_id, p_fixture);\n", ""],
];

for (const [name, from, to] of MUTANTS) {
  test(`T-20 mutant dræbes: ${name}`, async () => {
    const n = MIGRATION.split(from).length - 1;
    assert.equal(n, 1, `mutantens kildetekst skal findes præcis én gang (${n})`);
    const failed = await runCases(MIGRATION.replace(from, to));
    assert.ok(failed.length > 0, "ingen sikkerhedstest fejlede for denne mutant");
  });
}
