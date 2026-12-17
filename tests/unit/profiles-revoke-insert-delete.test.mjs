// 20261215120000_profiles_revoke_insert_delete.sql — defence in depth: anon and authenticated lose INSERT and DELETE on
// public.profiles; everything legitimate keeps working.
//
// PGlite (real PostgreSQL) with production's privilege model for profiles (read-only, 2026-12-15): table ACL anon=ardxt,
// authenticated=ardxt, service_role=arwdDxtm (BYPASSRLS); column UPDATE (current_band, placement_band) to authenticated;
// RLS on with the profiles_select (authenticated) and profiles_self_update policies only; an AFTER INSERT trigger
// (ensure_student_progress). Tests run before and after the file, and with a later permissive INSERT/DELETE policy added
// (the case the file guards against). Synthetic accounts only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { NOT_IN_PRODUCTION } from "../isolated/schema/replay-plan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NAME = "20261215120000_profiles_revoke_insert_delete.sql";
const MIGRATION = readFileSync(join(ROOT, "supabase", "migrations", NAME), "utf8");
const T = "00000000-0000-4000-8000-0000000000a0", A1 = "00000000-0000-4000-8000-0000000000a1";
const NEW = "00000000-0000-4000-8000-0000000000a9", X = "00000000-0000-4000-8000-0000000000ee";

async function world({ migrate, laterPolicy = false }) {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE ROLE authenticator NOINHERIT LOGIN; GRANT anon, authenticated, service_role TO authenticator;
    CREATE ROLE inherits_authenticated NOLOGIN; GRANT authenticated TO inherits_authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, role text, teacher_id uuid,
                                  current_band text, placement_band text, must_reset_password boolean);
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE, xp integer DEFAULT 0);
    CREATE FUNCTION public.ensure_student_progress() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
      BEGIN IF NEW.role = 'student' THEN INSERT INTO public.student_progress (student_id) VALUES (NEW.id) ON CONFLICT DO NOTHING; END IF; RETURN NEW; END $$;
    CREATE TRIGGER trigger_ensure_student_progress AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.ensure_student_progress();
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR teacher_id = auth.uid());
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
    -- production's table privileges (read-only 2026-12-15)
    GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER ON public.profiles TO anon, authenticated;
    GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
    GRANT ALL ON public.profiles, public.student_progress TO service_role;
    GRANT SELECT, INSERT, DELETE ON auth.users TO service_role;
    INSERT INTO auth.users (id, email, created_at) VALUES ('${T}', 't@x.dk', now() - interval '30 days'), ('${A1}', 'a1@x.dk', now() - interval '30 days');
    INSERT INTO public.profiles (id, role, teacher_id) VALUES ('${T}', 'teacher', NULL), ('${A1}', 'student', '${T}');
  `);
  if (migrate) await pg.exec(MIGRATION);
  if (laterPolicy) {
    // the regression the file guards against: someone adds permissive INSERT/DELETE policies later
    await pg.exec(`CREATE POLICY later_insert ON public.profiles FOR INSERT TO authenticated, anon WITH CHECK (true);
                   CREATE POLICY later_delete ON public.profiles FOR DELETE TO authenticated, anon USING (true);`);
  }
  const as = async (role, sub, sql, params = []) => {
    await pg.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
    try { return { ok: true, rows: (await pg.query(sql, params)).rows }; }
    catch (e) { return { ok: false, m: e.message }; }
    finally { await pg.exec("RESET ROLE"); }
  };
  const count = async () => (await pg.query("SELECT count(*)::int AS c FROM public.profiles")).rows[0].c;
  return { pg, as, count };
}

const priv = async (pg, role, p) =>
  (await pg.query("SELECT has_table_privilege($1, 'public.profiles', $2) AS v", [role, p])).rows[0].v;

test("the file: exactly REVOKE INSERT, DELETE from PUBLIC, anon, authenticated; nothing else; listed as not applied", () => {
  const code = MIGRATION.replace(/--[^\n]*/g, "").trim();
  assert.equal(code, "REVOKE INSERT, DELETE ON public.profiles FROM PUBLIC, anon, authenticated;");
  assert.ok(NOT_IN_PRODUCTION[NAME], "listed in NOT_IN_PRODUCTION (merged, not applied)");
});

test("privilege matrix after the file: INSERT/DELETE gone for anon, authenticated and roles inheriting them; the rest kept", async () => {
  const { pg } = await world({ migrate: true });
  for (const role of ["anon", "authenticated", "inherits_authenticated"]) {
    for (const p of ["INSERT", "DELETE"]) assert.equal(await priv(pg, role, p), false, `${role} ${p}`);
    for (const p of ["SELECT", "REFERENCES", "TRIGGER"]) assert.equal(await priv(pg, role, p), true, `${role} keeps ${p}`);
  }
  for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE"]) assert.equal(await priv(pg, "service_role", p), true, `service_role keeps ${p}`);
  const col = async (role, c) => (await pg.query("SELECT has_column_privilege($1, 'public.profiles', $2, 'UPDATE') AS v", [role, c])).rows[0].v;
  assert.equal(await col("authenticated", "current_band"), true);
  assert.equal(await col("authenticated", "placement_band"), true);
  assert.equal(await col("authenticated", "role"), false, "no new UPDATE right");
  const acl = (await pg.query("SELECT array_to_string(relacl, ' | ') AS a FROM pg_class WHERE oid = 'public.profiles'::regclass")).rows[0].a;
  assert.doesNotMatch(acl, /(^|\| )=/, "PUBLIC holds nothing");
  const pol = (await pg.query("SELECT polname FROM pg_policy WHERE polrelid = 'public.profiles'::regclass ORDER BY 1")).rows.map((r) => r.polname);
  assert.deepEqual(pol, ["profiles_select", "profiles_self_update"], "policies untouched");
  assert.equal((await pg.query("SELECT relrowsecurity AS r FROM pg_class WHERE oid = 'public.profiles'::regclass")).rows[0].r, true, "RLS still on");
  await pg.close();
});

for (const [label, opts] of [
  ["before the file (production today)", { migrate: false }],
  ["after the file", { migrate: true }],
  ["after the file, with a later permissive INSERT/DELETE policy", { migrate: true, laterPolicy: true }],
  ["WITHOUT the file, with a later permissive INSERT/DELETE policy (the risk)", { migrate: false, laterPolicy: true }],
]) {
  test(`${label}: legitimate paths work; unauthorised INSERT/DELETE ${opts.laterPolicy && !opts.migrate ? "SUCCEED (risk shown)" : "are refused"}`, async () => {
    const { pg, as, count } = await world(opts);
    const exposed = opts.laterPolicy && !opts.migrate;

    // create-student / create-teacher / reset-student: service key, createUser then the profile insert (+ trigger)
    await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${NEW}', 'ny.elev@x.dk')`);
    const ins = await as("service_role", "", `INSERT INTO public.profiles (id, role, teacher_id, must_reset_password)
      VALUES ($1, 'student', $2, true) ON CONFLICT (id) DO UPDATE SET teacher_id = EXCLUDED.teacher_id RETURNING id`, [NEW, T]);
    assert.ok(ins.ok, ins.m);
    assert.equal((await pg.query("SELECT count(*)::int AS c FROM public.student_progress WHERE student_id = $1", [NEW])).rows[0].c, 1, "AFTER INSERT trigger still runs");
    const tch = await as("service_role", "", "INSERT INTO public.profiles (id, role) VALUES ($1, 'teacher') RETURNING id", [X]);
    // X has no auth user: the FK refuses — same before and after (shows service_role reaches the constraint, not a privilege error)
    assert.equal(tch.ok, false); assert.doesNotMatch(tch.m, /permission denied/);

    // the pupil (app.js): reads the own row, updates current_band; the teacher reads own pupils
    assert.equal((await as("authenticated", NEW, "SELECT id FROM public.profiles WHERE id = $1", [NEW])).rows.length, 1);
    const up = await as("authenticated", NEW, "UPDATE public.profiles SET current_band = '3' WHERE id = $1 RETURNING id", [NEW]);
    assert.ok(up.ok && up.rows.length === 1, up.m);
    assert.equal((await as("authenticated", NEW, "UPDATE public.profiles SET role = 'super_admin' WHERE id = $1", [NEW])).ok, false, "no role change");
    assert.equal((await as("authenticated", T, "SELECT id FROM public.profiles WHERE teacher_id = $1", [T])).rows.length, 2);

    // unauthorised: anon and a signed-in pupil try to create or delete profiles
    const before = await count();
    for (const [role, sub] of [["anon", ""], ["authenticated", NEW], ["inherits_authenticated", NEW]]) {
      const i = await as(role, sub, `INSERT INTO public.profiles (id, role) VALUES ($1, 'super_admin')`, ["00000000-0000-4000-8000-0000000000f1"]);
      const d = await as(role, sub, "DELETE FROM public.profiles WHERE id = $1 RETURNING id", [A1]);
      if (opts.migrate) {
        assert.equal(i.ok, false); assert.match(i.m, /permission denied/, `${role} INSERT: privilege`);
        assert.equal(d.ok, false); assert.match(d.m, /permission denied/, `${role} DELETE: privilege`);
      } else if (!exposed) {
        assert.equal(i.ok, false); assert.match(i.m, /row-level security|foreign key/, `${role} INSERT: today only RLS/FK stops it`);
        assert.ok(d.ok && d.rows.length === 0, `${role} DELETE: today only the missing policy stops it`);
      }
    }
    if (exposed) {
      // every row the caller can SELECT becomes deletable: here the teacher deletes a pupil's profile directly (bypassing
      // every Edge Function check)
      const d = await as("authenticated", T, "DELETE FROM public.profiles WHERE id = $1 RETURNING id", [A1]);
      assert.ok(d.ok && d.rows.length === 1, "without the file, one permissive policy is enough to delete a profile");
    } else {
      assert.equal(await count(), before, "nothing created or deleted");
    }

    // deleting an auth user (service role / Auth) still cascades
    const del = await as("service_role", "", "DELETE FROM auth.users WHERE id = $1 RETURNING id", [NEW]);
    assert.ok(del.ok && del.rows.length === 1, del.m);
    assert.equal((await pg.query("SELECT count(*)::int AS c FROM public.profiles WHERE id = $1", [NEW])).rows[0].c, 0, "cascade still works");
    await pg.close();
  });
}

test("mutation: a REVOKE that misses a role or a privilege is caught by the matrix", async () => {
  for (const [label, sql] of [
    ["authenticated dropped", "REVOKE INSERT, DELETE ON public.profiles FROM PUBLIC, anon;"],
    ["anon dropped", "REVOKE INSERT, DELETE ON public.profiles FROM PUBLIC, authenticated;"],
    ["DELETE dropped", "REVOKE INSERT ON public.profiles FROM PUBLIC, anon, authenticated;"],
  ]) {
    const { pg } = await world({ migrate: false });
    await pg.exec(sql);
    let open = 0;
    for (const role of ["anon", "authenticated"]) for (const p of ["INSERT", "DELETE"]) if (await priv(pg, role, p)) open++;
    assert.ok(open > 0, `${label}: detected`);
    await pg.close();
  }
});
