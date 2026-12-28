// D-395 part 1 (owner orders 2026-12-15): the administrative name setter is CLOSED for every API role until D-396 has put the
// class boundary in force on both leaderboards. Part 1, part 2 and D-394 are applied in phase A, while a pupil still sees the
// names of every pupil with the same teacher — across that teacher's classes. A name a teacher registers must therefore not be
// possible before the class boundary, whatever the order or speed of the migration windows.
//
// This file proves, after each phase-A step (before part 1, after part 1, after part 2, after D-394):
//   - the privilege matrix: no EXECUTE on set_student_display_name for PUBLIC, anon, authenticated, service_role or a role that
//     inherits one of them — with production's DEFAULT PRIVILEGES modelled (read-only, 2026-12-15: every new public function is
//     granted to anon, authenticated and service_role), so a REVOKE that misses a role is caught;
//   - the behaviour: pupil, teacher, super_admin, another teacher, anon and service_role are all refused, and nothing is written;
//   - no other write path to profiles.display_name: no column grant, no INSERT policy, and no function other than the setter
//     (closed) writes the column (owner order 2026-12-20: no creation trigger derives a name from the login e-mail);
//   - what classmates can see in phase A: only 'Elev' (owner decision 2026-12-15: part 1's name read is caller-scoped until
//     the class boundary) — never a registered name and never an e-mail-derived name; a new pupil has no name, so the pupil
//     themself and the own teacher see 'Elev' too until a name is registered.
// Mutation tests: the same checks run against altered copies of part 1 (the old grant restored, one role dropped from the
// REVOKE, the REVOKE removed) and must fail. Synthetic accounts only; PGlite (real PostgreSQL).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (name) => readFileSync(join(ROOT, "supabase", "migrations", name), "utf8");
const PART1 = read("20261203200400_student_display_name_foundation_d395.sql");
const PART2 = read("20261203200500_student_display_name_administrative_d395.sql");
const D394 = read("20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql");
const SCOPE = read("20261026120000_leaderboard_identity_scope.sql");
const SOCIAL = read("20260519000400_social.sql");
const SETTER = "public.set_student_display_name(uuid, text)";

// same teacher T, two classes in reality (A* and C*); another teacher U with B1; super_admin S; NEW1 created by create-student
const T = "00000000-0000-4000-8000-0000000000a0", U = "00000000-0000-4000-8000-0000000000b0", S = "00000000-0000-4000-8000-0000000000c0";
const A1 = "00000000-0000-4000-8000-0000000000a1", A2 = "00000000-0000-4000-8000-0000000000a2";
const C1 = "00000000-0000-4000-8000-0000000000c1", B1 = "00000000-0000-4000-8000-0000000000b1";
const NEW1 = "00000000-0000-4000-8000-0000000000a9";

async function world() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE ROLE inherits_authenticated NOLOGIN IN ROLE authenticated; CREATE ROLE inherits_service NOLOGIN IN ROLE service_role;
    -- production's default privileges for functions in public (pg_default_acl, read-only 2026-12-15)
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, teacher_id uuid, active_title text, current_band text, placement_band text, full_name text);
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, prestige_score integer NOT NULL DEFAULT 0, xp integer NOT NULL DEFAULT 0);
    CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text);
    CREATE TABLE public.teacher_spotlights (teacher_id uuid, student_id uuid, label text, message text, created_at timestamptz DEFAULT now(), PRIMARY KEY (teacher_id, student_id));
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon, service_role;
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated USING (true);
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
    -- production (read-only 2026-12-15): table-level INSERT for anon/authenticated, no INSERT policy; UPDATE only two columns
    GRANT SELECT, INSERT, DELETE ON public.profiles TO authenticated, anon;
    GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
    GRANT ALL ON public.profiles, public.student_progress, public.titles, public.teacher_spotlights TO service_role;
    GRANT SELECT ON auth.users TO service_role;
  `);
  const orig = SOCIAL.slice(SOCIAL.indexOf("CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()"));
  await pg.exec(orig.slice(0, orig.indexOf("$$;") + 3));
  const scope = SCOPE.slice(SCOPE.indexOf("CREATE OR REPLACE FUNCTION public.get_leaderboard()"));
  await pg.exec(scope.slice(0, scope.indexOf("$$;") + 3));
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${T}','laerer@x.dk'),('${U}','laerer2@x.dk'),('${S}','admin@x.dk'),
      ('${A1}','anna@x.dk'),('${A2}','bo.b@x.dk'),('${C1}','carl@x.dk'),('${B1}','dorte@x.dk');
    UPDATE auth.users SET created_at = now() - interval '30 days';
    INSERT INTO public.profiles (id, role, teacher_id) VALUES ('${T}','teacher',NULL),('${U}','teacher',NULL),('${S}','super_admin',NULL),
      ('${A1}','student','${T}'),('${A2}','student','${T}'),('${C1}','student','${T}'),('${B1}','student','${U}');
    INSERT INTO public.student_progress VALUES ('${A1}',100,500),('${A2}',90,400),('${C1}',80,300),('${B1}',300,900);
  `);
  const as = async (who, sql, params = []) => {
    const role = who === "anon" ? "anon" : who === "service" ? "service_role" : "authenticated";
    const sub = who === "anon" || who === "service" ? "" : who;
    await pg.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
    try { return (await pg.query(sql, params)).rows; } finally { await pg.exec("RESET ROLE"); }
  };
  return { pg, as };
}

// every role that must NOT be able to execute the setter, and a check that reports violations instead of throwing
const ROLES = ["anon", "authenticated", "service_role", "inherits_authenticated", "inherits_service"];
async function setterViolations(pg) {
  const v = [];
  const acl = (await pg.query(`SELECT coalesce(proacl::text, 'NULL=default') AS acl FROM pg_proc WHERE oid = '${SETTER}'::regprocedure`)).rows[0].acl;
  if (acl === "NULL=default" || /(^|[{,])=X/.test(acl)) v.push(`PUBLIC holds EXECUTE (${acl})`);
  for (const r of ROLES) {
    const has = (await pg.query(`SELECT has_function_privilege('${r}', '${SETTER}', 'EXECUTE') AS h`)).rows[0].h;
    if (has) v.push(`${r} holds EXECUTE`);
  }
  return v;
}

async function callers(as, pg) {
  // pupil (own name), pupil (classmate), teacher (own pupil), other teacher, super_admin, anon, service_role: all refused
  const tries = [[A1, A1], [A1, A2], [T, A1], [U, A1], [S, A1], ["anon", A1], ["service", A1]];
  for (const [who, target] of tries) {
    await assert.rejects(as(who, `SELECT ${SETTER.replace("(uuid, text)", "")}($1, 'Navn')`, [target]), /permission denied/, `${who} → ${target}`);
  }
  const stored = (await pg.query("SELECT count(*)::int AS c FROM public.profiles WHERE display_name IS NOT NULL AND id <> $1", [NEW1])).rows[0].c;
  assert.equal(stored, 0, "no administrative name was written");
}

async function noOtherWritePath(as, pg) {
  // column grants: no API role may UPDATE display_name
  for (const r of ["anon", "authenticated"]) {
    const has = (await pg.query(`SELECT has_column_privilege('${r}', 'public.profiles', 'display_name', 'UPDATE') AS h`)).rows[0].h;
    assert.equal(has, false, `${r}: no UPDATE on display_name`);
  }
  await assert.rejects(as(A1, "UPDATE public.profiles SET display_name = 'Kongen' WHERE id = $1", [A1]), /permission denied/);
  await assert.rejects(as(T, "UPDATE public.profiles SET display_name = 'X' WHERE id = $1", [A1]), /permission denied/);
  // the table-level INSERT grant also covers the new column; only the absent INSERT policy stops it (see the REVOKE INSERT assessment)
  await assert.rejects(as(A1, "INSERT INTO public.profiles (id, role, display_name) VALUES (gen_random_uuid(), 'student', 'Kongen')"), /row-level security/);
  const insertPolicies = (await pg.query("SELECT count(*)::int AS c FROM pg_policies WHERE tablename = 'profiles' AND cmd IN ('INSERT','ALL')")).rows[0].c;
  assert.equal(insertPolicies, 0, "no INSERT policy on profiles");
  // functions that write the column: exactly the closed setter and the creation trigger
  const writers = (await pg.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosrc ~* 'display_name\\s*:?=' ORDER BY 1`)).rows.map((r) => r.proname);
  assert.deepEqual(writers, ["set_student_display_name"], "no other function writes the name");
}

const names = async (as, uid, fn) =>
  Object.fromEntries((await as(uid, `SELECT * FROM public.${fn}()`)).map((r) => [r.user_id ?? `x${r.player_rank}`, r.display_name]));

test("before part 1: production's state — no column, no setter, the leaderboards show the e-mail local part (F3 open)", async () => {
  const { pg, as } = await world();
  assert.equal((await pg.query("SELECT to_regprocedure('public.set_student_display_name(uuid, text)') AS f")).rows[0].f, null);
  assert.equal((await pg.query("SELECT count(*)::int AS c FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'display_name'")).rows[0].c, 0);
  await pg.exec("GRANT EXECUTE ON FUNCTION public.get_classroom_leaderboard(), public.get_leaderboard() TO authenticated");
  assert.equal((await names(as, A1, "get_classroom_leaderboard"))[C1], "carl", "today: a pupil of the other class is named by e-mail");
  await pg.close();
});

for (const [label, steps] of [
  ["after part 1", [PART1]],
  ["after part 1 + part 2", [PART1, PART2]],
  ["after part 1 + part 2 + D-394", [PART1, PART2, D394]],
]) {
  test(`${label}: the setter is closed for every API role, nothing can register a name, no other write path`, async () => {
    const { pg, as } = await world();
    for (const sql of steps) await pg.exec(sql);
    assert.deepEqual(await setterViolations(pg), [], "privilege matrix");
    await callers(as, pg);
    await noOtherWritePath(as, pg);
    // a pupil created now (create-student: account, then profile — two non-atomic steps) gets NO name from the address
    await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${NEW1}', 'ny.elev@x.dk')`);
    await pg.exec(`INSERT INTO public.profiles (id, role, teacher_id) VALUES ('${NEW1}', 'student', '${T}')`);
    await pg.exec(`INSERT INTO public.student_progress VALUES ('${NEW1}', 70, 200)`);
    assert.equal((await pg.query("SELECT display_name FROM public.profiles WHERE id = $1", [NEW1])).rows[0].display_name, null);
    if (steps.length === 3) {
      // phase A complete: classmates see only 'Elev' — never a registered name, no e-mail-derived name
      await pg.exec(`UPDATE auth.users SET email = 'kongen@x.dk' WHERE id = '${A1}'`);
      const cls = await names(as, A2, "get_classroom_leaderboard");
      assert.equal(cls[A1], "Elev"); assert.equal(cls[C1], "Elev"); assert.equal(cls[NEW1], "Elev", "a new pupil is Elev");
      assert.ok(!Object.values(cls).includes("kongen") && !Object.values(cls).includes("anna"), "no e-mail-derived name of an existing pupil");
      const all = await names(as, A2, "get_leaderboard");
      // the global list returns an id only for the caller's own row, so compare the set of names shown
      assert.deepEqual([...new Set(Object.values(all))].sort(), ["Elev"], "only Elev");
      // a new pupil has no name yet: the pupil themself and the own teacher see the fallback too
      assert.equal((await names(as, NEW1, "get_classroom_leaderboard"))[NEW1], "Elev", "the pupil themself");
      assert.equal((await names(as, T, "get_classroom_leaderboard"))[NEW1], "Elev", "the own teacher");
    }
    await pg.close();
  });
}

test("mutations: the privilege checks fail when part 1's closing is weakened", async () => {
  const REVOKE = `REVOKE ALL ON FUNCTION ${SETTER} FROM authenticated, service_role;`;
  assert.equal(PART1.split(REVOKE).length, 2, "the closing statement is where the mutations expect it");
  const mutants = {
    "old grant restored": PART1 + `\nGRANT EXECUTE ON FUNCTION ${SETTER} TO authenticated, service_role;\n`,
    "service_role dropped from the REVOKE": PART1.replace(REVOKE, () => `REVOKE ALL ON FUNCTION ${SETTER} FROM authenticated;`),
    "authenticated dropped from the REVOKE": PART1.replace(REVOKE, () => `REVOKE ALL ON FUNCTION ${SETTER} FROM service_role;`),
    "closing REVOKE removed": PART1.replace(REVOKE, () => ""),
    "PUBLIC re-granted": PART1 + `\nGRANT EXECUTE ON FUNCTION ${SETTER} TO PUBLIC;\n`,
  };
  for (const [name, src] of Object.entries(mutants)) {
    const { pg, as } = await world();
    await pg.exec(src);
    const v = await setterViolations(pg);
    assert.ok(v.length > 0, `mutation "${name}" must be detected by the privilege matrix`);
    // and the behavioural check fails too for the API roles the mutation reopened
    await assert.rejects(callers(as, pg), undefined, `mutation "${name}" must be detected by the behavioural check`);
    await pg.close();
  }
});
