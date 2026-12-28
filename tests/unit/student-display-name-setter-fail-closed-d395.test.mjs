// D-395 part 1: set_student_display_name's authorisation must FAIL CLOSED when a value it compares is NULL.
//
// Found 2026-12-20 before production use: the check was `NOT (v_role = 'super_admin' OR (v_role = 'teacher' AND
// v_target_teacher = v_uid))`. In SQL, a comparison with NULL is NULL and NOT NULL is NULL; an IF whose condition is NULL does
// not run its branch, so the call went on to the UPDATE. Callers with no profile or a profile without a role (v_role NULL), and
// any teacher against a pupil without a teacher (v_target_teacher NULL), could set the name of a pupil. Production holds
// accounts without a profile (aggregate, read-only 2026-12-20). The setter is closed for every API role until D-396's opening
// file grants authenticated EXECUTE, so this was not reachable in production; it would have been from the opening.
//
// This file executes part 1 UNMODIFIED on PGlite (real PostgreSQL), opens the setter exactly as the opening file does (EXECUTE
// for authenticated only) and proves the full caller × target matrix, including every NULL case. A mutation test re-inserts the
// old condition and must be caught. It also proves that no creation path names a pupil (owner order 2026-12-20: Auth account and
// profile are created in two non-atomic steps, so the login e-mail is never read): a privileged insert leaves the name NULL,
// also when the address changed in between, and a pupil has no INSERT, upsert, UPDATE or DELETE path. Synthetic accounts only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PART1 = readFileSync(join(ROOT, "supabase", "migrations", "20261203200400_student_display_name_foundation_d395.sql"), "utf8");
const SETTER = "public.set_student_display_name(uuid, text)";

const id = (n) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const T = id(0xa0), U = id(0xb0), SA = id(0xe0);                  // teachers, super_admin
const A1 = id(0xa1), A2 = id(0xa2), B1 = id(0xb1), S0 = id(0xd0);  // pupils; S0 has no teacher
const NP = id(0xf0), NR = id(0xf1), GHOST = id(0x999);            // account without profile, profile with role NULL, no user

// The fixed and the old (fail-open) authorisation condition, as they stand in the file.
const FIXED = `  IF v_target_role IS DISTINCT FROM 'student'
     OR NOT (   v_role IS NOT DISTINCT FROM 'super_admin'
             OR (v_role IS NOT DISTINCT FROM 'teacher' AND v_target_teacher IS NOT DISTINCT FROM v_uid)) THEN`;
const OLD = `  IF v_target_role IS DISTINCT FROM 'student'
     OR NOT (v_role = 'super_admin' OR (v_role = 'teacher' AND v_target_teacher = v_uid)) THEN`;

async function world(part1 = PART1) {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    -- production's default privileges for functions in public (pg_default_acl, read-only 2026-12-15)
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, teacher_id uuid, current_band text, placement_band text);
    CREATE FUNCTION public.auth_profile_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
      AS $$ SELECT role FROM public.profiles WHERE id = auth.uid() $$;
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon, service_role;
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    -- production's two policies (read-only 2026-12-20); no INSERT, DELETE or ALL policy
    CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
      USING ((id = (SELECT auth.uid())) OR ((role = 'student') AND (teacher_id = (SELECT auth.uid())) AND ((SELECT public.auth_profile_role()) = 'teacher')));
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated
      USING (id = auth.uid()) WITH CHECK ((id = auth.uid()) AND (role = public.auth_profile_role()));
    -- production's table ACL: anon/authenticated SELECT, INSERT, DELETE, REFERENCES, TRIGGER; UPDATE only two columns
    GRANT SELECT, INSERT, DELETE, REFERENCES, TRIGGER ON public.profiles TO authenticated, anon;
    GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
    GRANT ALL ON public.profiles TO service_role;
    INSERT INTO auth.users (id, email, created_at) VALUES
      ('${T}','laerer@x.dk', now() - interval '30 days'), ('${U}','laerer2@x.dk', now() - interval '30 days'),
      ('${SA}','admin@x.dk', now() - interval '30 days'), ('${A1}','anna@x.dk', now() - interval '30 days'),
      ('${A2}','bo@x.dk', now() - interval '30 days'), ('${B1}','dorte@x.dk', now() - interval '30 days'),
      ('${S0}','sif@x.dk', now() - interval '30 days'), ('${NP}','uden.profil@x.dk', now() - interval '30 days'),
      ('${NR}','rolle.null@x.dk', now() - interval '30 days');
    INSERT INTO public.profiles (id, role, teacher_id) VALUES ('${T}','teacher',NULL), ('${U}','teacher',NULL), ('${SA}','super_admin',NULL),
      ('${A1}','student','${T}'), ('${A2}','student','${T}'), ('${B1}','student','${U}'), ('${S0}','student',NULL), ('${NR}',NULL,NULL);
  `);
  await pg.exec(part1);
  // the opening, exactly as 20261203220460_student_display_name_open_d396.sql grants it: authenticated only
  await pg.exec(`REVOKE ALL ON FUNCTION ${SETTER} FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION ${SETTER} TO authenticated;`);
  const as = async (who, sql, params = []) => {
    const role = who === "anon" ? "anon" : who === "service" ? "service_role" : "authenticated";
    const sub = who === "anon" || who === "service" || who === "nosub" ? "" : who;
    await pg.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
    try { return (await pg.query(sql, params)).rows; } finally { await pg.exec("RESET ROLE"); }
  };
  const nameOf = async (who) => (await pg.query("SELECT display_name FROM public.profiles WHERE id = $1", [who])).rows[0]?.display_name ?? null;
  return { pg, as, nameOf };
}

// caller × target pairs the setter must refuse with 'forbidden' — the first five are the NULL cases
const REFUSED = [
  ["account without a profile (v_role NULL) → pupil with a teacher", NP, A1],
  ["profile with role NULL (v_role NULL) → pupil with a teacher", NR, A1],
  ["teacher → pupil without a teacher (v_target_teacher NULL)", T, S0],
  ["other teacher → pupil without a teacher (v_target_teacher NULL)", U, S0],
  ["account without a profile → pupil without a teacher (both NULL)", NP, S0],
  ["pupil → classmate", A1, A2],
  ["pupil → themself", A1, A1],
  ["pupil → pupil without a teacher", A1, S0],
  ["other teacher → another teacher's pupil", U, A1],
  ["teacher → unknown id", T, GHOST],
  ["teacher → a teacher (target not a pupil)", T, U],
  ["teacher → profile with role NULL", T, NR],
];

async function refusals({ as, nameOf }) {
  const opened = [];
  for (const [label, caller, target] of REFUSED) {
    const before = await nameOf(target);
    try {
      await as(caller, `SELECT public.set_student_display_name($1, 'Selvvalgt')`, [target]);
      opened.push(`${label}: call succeeded, name now ${JSON.stringify(await nameOf(target))}`);
    } catch (e) {
      if (!/forbidden/.test(e.message)) opened.push(`${label}: refused for the wrong reason (${e.message})`);
      else if ((await nameOf(target)) !== before) opened.push(`${label}: refused but the name changed`);
    }
  }
  return opened;
}

test("part 1 still holds the fixed condition verbatim (the tests below pin it), and not the old one", () => {
  assert.equal(PART1.split(FIXED).length, 2, "the fail-closed condition is in the file exactly once");
  assert.equal(PART1.split(OLD).length, 1, "the fail-open condition is gone");
});

test("set_student_display_name refuses every unauthorised caller × target, including all NULL cases, and writes nothing", async () => {
  const w = await world();
  assert.deepEqual(await refusals(w), []);
  await w.pg.close();
});

test("set_student_display_name still lets the own teacher and a super_admin set a name, and refuses no-user/anon/service_role", async () => {
  const { pg, as, nameOf } = await world();
  await as(T, `SELECT public.set_student_display_name($1, 'Anna A')`, [A1]);
  assert.equal(await nameOf(A1), "Anna A", "own teacher → own pupil");
  await as(SA, `SELECT public.set_student_display_name($1, 'Dorte D')`, [B1]);
  assert.equal(await nameOf(B1), "Dorte D", "super_admin → any pupil");
  await as(SA, `SELECT public.set_student_display_name($1, 'Sif S')`, [S0]);
  assert.equal(await nameOf(S0), "Sif S", "super_admin → pupil without a teacher");
  await as(T, `SELECT public.set_student_display_name($1, NULL)`, [A1]);
  assert.equal(await nameOf(A1), null, "the own teacher can clear the name");
  await assert.rejects(as(T, `SELECT public.set_student_display_name($1, '  to  mellemrum ')`, [A2]), /invalid_display_name/);
  await assert.rejects(as("nosub", `SELECT public.set_student_display_name($1, 'X')`, [A2]), /not_authenticated/);
  await assert.rejects(as("anon", `SELECT public.set_student_display_name($1, 'X')`, [A2]), /permission denied/);
  await assert.rejects(as("service", `SELECT public.set_student_display_name($1, 'X')`, [A2]), /permission denied/);
  assert.equal(await nameOf(A2), null);
  await pg.close();
});

test("mutation: the old fail-open condition is caught — exactly the NULL cases are let through", async () => {
  const w = await world(PART1.replace(FIXED, () => OLD));
  const opened = await refusals(w);
  assert.deepEqual(opened.map((x) => x.split(":")[0]), REFUSED.slice(0, 5).map((x) => x[0]), "the five NULL cases, and only those");
  await w.pg.close();
});

test("no creation path names a pupil: a privileged insert leaves the name NULL; a pupil has no INSERT, upsert, UPDATE or DELETE path", async () => {
  const { pg, as, nameOf } = await world();
  const SELF = id(0xc4), NEW = id(0xc1), GAP = id(0xc2);
  assert.equal((await pg.query("SELECT count(*)::int AS c FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND NOT tgisinternal")).rows[0].c, 0,
    "no trigger on profiles");
  // an account created just now without a profile: the pupil cannot create, upsert, rename or delete a profile
  await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${SELF}', 'selv.valgt@x.dk')`);
  await assert.rejects(as(SELF, "INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2)", [SELF, T]), /row-level security/);
  await assert.rejects(as(SELF, "INSERT INTO public.profiles (id, role, teacher_id, display_name) VALUES ($1, 'student', $2, 'Kongen')", [SELF, T]), /row-level security/);
  await assert.rejects(as(A2, `INSERT INTO public.profiles (id, role, teacher_id, display_name) VALUES ($1, 'student', $2, 'Kongen')
                               ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name`, [A2, T]));
  await assert.rejects(as(A2, "UPDATE public.profiles SET display_name = 'Kongen' WHERE id = $1", [A2]), /permission denied/);
  assert.deepEqual(await as(A2, "DELETE FROM public.profiles WHERE id = $1 RETURNING id", [A2]), [], "no DELETE policy");
  assert.equal(await nameOf(A2), null);
  assert.equal((await pg.query("SELECT count(*)::int AS c FROM public.profiles WHERE id = $1", [SELF])).rows[0].c, 0);
  // the privileged creation path (create-student: account, then the profile upsert) sets no name
  await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${NEW}', 'ny.elev@x.dk')`);
  await as("service", "INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2) ON CONFLICT (id) DO UPDATE SET teacher_id = EXCLUDED.teacher_id", [NEW, T]);
  assert.equal(await nameOf(NEW), null);
  // the non-atomic gap: the address changes after the account and before the profile — still no name
  await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${GAP}', 'laererens.valg@x.dk')`);
  await pg.exec(`UPDATE auth.users SET email = 'elevens.valg@x.dk' WHERE id = '${GAP}'`);
  await as("service", "INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2)", [GAP, T]);
  assert.equal(await nameOf(GAP), null);
  await pg.close();
});
