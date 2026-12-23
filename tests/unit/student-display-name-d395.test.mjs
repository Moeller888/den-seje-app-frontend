// D-395 (D-391 F3): the name classmates see is administrative — never the pupil's login e-mail, metadata or any field the pupil
// can write. PGlite (real PostgreSQL) with production's role model for profiles: RLS on, a self-update policy whose column grants
// let a pupil update only current_band/placement_band, table-level INSERT/DELETE grants without policies. Synthetic accounts only.
//
// The ten owner requirements (FORTSÆTTELSESORDRE 2026-12-04, §3) are numbered R1–R10 in the assertions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { NOT_IN_PRODUCTION, APPLIED_IN_PRODUCTION, REPO_AHEAD_OF_PRODUCTION } from "../isolated/schema/replay-plan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (name) => readFileSync(join(ROOT, "supabase", "migrations", name), "utf8");
const NAME = "20261203200500_student_display_name_administrative_d395.sql";
const D395 = read(NAME);
// D-395 part 1 (release phase A): the column, the name rule and the setter; no leaderboard. NAME above is part 2 (phase C).
const FOUNDATION_NAME = "20261203200400_student_display_name_foundation_d395.sql";
const FOUNDATION = read(FOUNDATION_NAME);
const D394 = read("20261203201000_classroom_leaderboard_spotlight_message_own_row_d394.sql");
const SCOPE = read("20261026120000_leaderboard_identity_scope.sql");
const SOCIAL = read("20260519000400_social.sql");

const body = (src, fn, close) => {
  const start = src.indexOf(`FUNCTION public.${fn}()`);
  const from = src.indexOf("DECLARE", start);
  return src.slice(from, src.indexOf(close, from)).replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
};

test("D-395 migration: get_leaderboard is production's body with only the name changed; not applied; no e-mail read for names", () => {
  const was = body(SCOPE, "get_leaderboard", "END;\n$$"), now = body(D395, "get_leaderboard", "END;\n$$");
  const OLD = "THEN split_part(u.email, '@', 1)", NEW = "THEN public.student_display_name(v.student_id)";
  assert.equal(was.split(OLD).length, 2);
  assert.equal(now, was.replace(OLD, NEW), "exactly one expression changes");
  assert.ok(NAME in NOT_IN_PRODUCTION && !(NAME in APPLIED_IN_PRODUCTION) && !(NAME in REPO_AHEAD_OF_PRODUCTION));
  for (const [label, src] of [["get_leaderboard", D395.slice(D395.indexOf("FUNCTION public.get_leaderboard()"))], ["get_classroom_leaderboard", D394]]) {
    const exec = src.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    assert.doesNotMatch(exec, /split_part\(u\.email/, `${label} no longer names pupils by e-mail`);
    assert.doesNotMatch(exec, /meta_data|user_metadata|full_name/, `${label} reads no metadata or self-describing field`);
  }
  for (const sql of [FOUNDATION, D395]) assert.doesNotMatch(sql, /CREATE POLICY|GRANT (UPDATE|INSERT)/i, "no write path is opened");
});

test("D-395 is split in two: part 1 (phase A) changes no leaderboard; part 2 (phase C) only re-creates get_leaderboard", () => {
  const code = (sql) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.ok(FOUNDATION_NAME < NAME, "part 1 sorts before part 2");
  assert.ok(FOUNDATION_NAME in NOT_IN_PRODUCTION && !(FOUNDATION_NAME in APPLIED_IN_PRODUCTION) && !(FOUNDATION_NAME in REPO_AHEAD_OF_PRODUCTION));
  assert.doesNotMatch(code(FOUNDATION), /get_leaderboard|get_classroom_leaderboard/, "part 1 touches no leaderboard");
  assert.doesNotMatch(code(FOUNDATION), /teacher_spotlights/, "part 1 names no spotlight table (the D-394 ordering guard stays as it is)");
  assert.deepEqual(code(FOUNDATION).match(/CREATE OR REPLACE FUNCTION public\.\w+/g).map((x) => x.split(".")[1]),
    ["display_name_is_valid", "student_display_name", "profiles_set_initial_display_name", "set_student_display_name"]);
  assert.deepEqual(code(D395).match(/CREATE OR REPLACE FUNCTION public\.\w+/g), ["CREATE OR REPLACE FUNCTION public.get_leaderboard"]);
  assert.doesNotMatch(code(D395), /\b(ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|GRANT|REVOKE|POLICY|TRIGGER)\b/, "part 2 is the function only");
});

const T = "00000000-0000-4000-8000-0000000000a0", U = "00000000-0000-4000-8000-0000000000b0", S = "00000000-0000-4000-8000-0000000000c0";
const A1 = "00000000-0000-4000-8000-0000000000a1", A2 = "00000000-0000-4000-8000-0000000000a2", A3 = "00000000-0000-4000-8000-0000000000a3";
const B1 = "00000000-0000-4000-8000-0000000000b1", NEW1 = "00000000-0000-4000-8000-0000000000a9", UNKNOWN = "00000000-0000-4000-8000-0000000000ff";

// The effect of D-396's opening file (in #791), which gives teachers and super_admins EXECUTE only after verifying that both
// leaderboards really follow the class boundary. Its verification is tested where it lives (#791); here only its grant is modelled.
// Part 1 itself closes the setter for every API role: student-display-name-setter-closed-d395.test.mjs.
const GRANT_AFTER_CLASS_BOUNDARY = "GRANT EXECUTE ON FUNCTION public.set_student_display_name(uuid, text) TO authenticated;";

async function world({ phase = "C", foundation = FOUNDATION } = {}) {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_change text DEFAULT '', email_change_sent_at timestamptz,
                             raw_user_meta_data jsonb DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, teacher_id uuid, active_title text, current_band text, placement_band text, full_name text);
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, prestige_score integer NOT NULL DEFAULT 0, xp integer NOT NULL DEFAULT 0);
    CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text);
    CREATE TABLE public.teacher_spotlights (teacher_id uuid, student_id uuid, label text, message text, created_at timestamptz DEFAULT now(), PRIMARY KEY (teacher_id, student_id));
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon, service_role;
    -- production's write model for profiles
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY profiles_self_select ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
    GRANT SELECT, INSERT, DELETE ON public.profiles TO authenticated, anon;
    GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
    GRANT ALL ON public.profiles, public.student_progress, public.titles, public.teacher_spotlights TO service_role;
    GRANT SELECT, UPDATE ON auth.users TO service_role;
  `);
  // production's leaderboards before D-395 (the classroom one from the original file; the global one from D-209's scope fix)
  const orig = SOCIAL.slice(SOCIAL.indexOf("CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()"));
  await pg.exec(orig.slice(0, orig.indexOf("$$;") + 3));
  const scope = SCOPE.slice(SCOPE.indexOf("CREATE OR REPLACE FUNCTION public.get_leaderboard()"));
  await pg.exec(scope.slice(0, scope.indexOf("$$;") + 3));
  await pg.exec("GRANT EXECUTE ON FUNCTION public.get_classroom_leaderboard(), public.get_leaderboard() TO authenticated");
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${T}','laerer@x.dk'),('${U}','laerer2@x.dk'),('${S}','admin@x.dk'),
      ('${A1}','anna@skole.dk'),('${A2}','bo.b@skole.dk'),('${B1}','cia@skole.dk');
    -- A3 asked Auth for an e-mail change before D-395
    INSERT INTO auth.users (id, email, email_change, email_change_sent_at) VALUES ('${A3}','dan@skole.dk','ny@x.dk', now());
    -- every existing account is old: created long before D-395
    UPDATE auth.users SET created_at = now() - interval '30 days';
    INSERT INTO public.profiles (id, role, teacher_id) VALUES ('${T}','teacher',NULL),('${U}','teacher',NULL),('${S}','super_admin',NULL),
      ('${A1}','student','${T}'),('${A2}','student','${T}'),('${A3}','student','${T}'),('${B1}','student','${U}');
    INSERT INTO public.student_progress VALUES ('${A1}',100,500),('${A2}',90,400),('${A3}',80,300),('${B1}',300,900);
  `);
  await pg.exec(foundation);
  if (phase === "C") { await pg.exec(D395); await pg.exec(D394); }
  const as = async (uid, sql, params = []) => {
    await pg.exec(`SET ROLE ${uid === "anon" ? "anon" : "authenticated"}; SELECT set_config('request.jwt.claim.sub', '${uid && uid !== "anon" ? uid : ""}', false);`);
    try { return (await pg.query(sql, params)).rows; } finally { await pg.exec("RESET ROLE"); }
  };
  const service = async (sql, params = []) => {
    await pg.exec("SET ROLE service_role"); try { return (await pg.query(sql, params)).rows; } finally { await pg.exec("RESET ROLE"); }
  };
  const names = async (uid, fn = "get_classroom_leaderboard") =>
    Object.fromEntries((await as(uid, `SELECT * FROM public.${fn}()`)).map((r) => [r.user_id ?? `anon:${r.player_rank}`, r.display_name]));
  const stored = async (id) => (await pg.query("SELECT display_name FROM public.profiles WHERE id = $1", [id])).rows[0]?.display_name ?? null;
  return { pg, as, service, names, stored };
}

test("D-395 phase A (part 1 only): the leaderboards are production's; names registered now appear exactly when part 2 is applied", async () => {
  const { pg, as, names, stored } = await world({ phase: "A" });
  // phase A changes nothing a pupil sees: both leaderboards still run production's definitions
  let n = await names(A1);
  assert.equal(n[A1], "anna"); assert.equal(n[A2], "bo.b");
  assert.equal((await names(A1, "get_leaderboard"))[A1], "anna");
  // owner order 2026-12-15: part 1 grants the setter to service_role ONLY — no teacher or super_admin can register a name
  // while the name circle is still the whole teacher (across classes); not dependent on the order or speed of the windows
  await assert.rejects(as(T, "SELECT public.set_student_display_name($1, 'Anna K.')", [A1]), /permission denied/, "teacher: no EXECUTE before the class boundary");
  await assert.rejects(as(S, "SELECT public.set_student_display_name($1, 'Anna K.')", [A1]), /permission denied/, "super_admin: no EXECUTE either");
  assert.equal(await stored(A1), null);
  await pg.exec(GRANT_AFTER_CLASS_BOUNDARY);
  // phase B: the teacher registers names; still nothing pupil-facing reads them
  await as(T, "SELECT public.set_student_display_name($1, 'Anna K.')", [A1]);
  await as(T, "SELECT public.set_student_display_name($1, 'Bo')", [A2]);
  assert.equal(await stored(A1), "Anna K.");
  n = await names(A1);
  assert.equal(n[A1], "anna", "phase B: the classroom leaderboard is unchanged");
  assert.equal((await names(A1, "get_leaderboard"))[A1], "anna", "phase B: the global leaderboard is unchanged");
  // the readiness count the owner reads before phase C: pupils without a registered name
  const missing = (await pg.query("SELECT count(*)::int AS c FROM public.profiles WHERE role = 'student' AND display_name IS NULL")).rows[0].c;
  assert.equal(missing, 2, "A3 and B1 are not registered yet");
  // phase C: the switch shows the registered names at once to those part 1 lets read them — the pupil themself and the own
  // teacher; before the class boundary every other pupil sees 'Elev' (owner decision 2026-12-15, caller-scoped fallback)
  await pg.exec(D395); await pg.exec(D394);
  n = await names(A1);
  assert.equal(n[A1], "Anna K."); assert.equal(n[A2], "Elev", "a classmate's name is not shown before the class boundary"); assert.equal(n[A3], "Elev");
  assert.equal((await names(A1, "get_leaderboard"))[A1], "Anna K.");
  n = await names(T);
  assert.equal(n[A1], "Anna K."); assert.equal(n[A2], "Bo"); assert.equal(n[A3], "Elev", "the own teacher sees registered names");
  await pg.close();
});

test("D-395 runtime: no name from today's e-mail, write protection, e-mail and metadata independence, administrative changes", async () => {
  const { pg, as, service, names, stored } = await world();

  // R8 / transition: no backfill — today's address of an existing account is not a trustworthy source (it may have been
  // changed by the pupil), so every existing pupil shows the safe fallback until the teacher registers the name
  for (const id of [A1, A2, A3, B1]) assert.equal(await stored(id), null, "no name derived for an existing account");
  let n = await names(A1);
  assert.equal(n[A1], "Elev"); assert.equal(n[A2], "Elev"); assert.equal(n[A3], "Elev", "R8: safe system fallback");
  assert.equal((await names(A1, "get_leaderboard"))[A1], "Elev");
  // no teacher or super_admin can register a name before D-396's grant file (owner order 2026-12-15)
  await assert.rejects(as(T, "SELECT public.set_student_display_name($1, 'anna')", [A1]), /permission denied/);
  await assert.rejects(as(S, "SELECT public.set_student_display_name($1, 'anna')", [A1]), /permission denied/);
  await pg.exec(GRANT_AFTER_CLASS_BOUNDARY);
  // the teacher registers the names (R5 is proven in full below)
  await as(T, "SELECT public.set_student_display_name($1, 'anna')", [A1]);
  await as(T, "SELECT public.set_student_display_name($1, 'bo.b')", [A2]);
  n = await names(A1);
  assert.equal(n[A1], "anna"); assert.equal(n[A2], "Elev"); assert.equal(n[A3], "Elev");
  n = await names(T);
  assert.equal(n[A1], "anna"); assert.equal(n[A2], "bo.b"); assert.equal(n[A3], "Elev");

  // R1: the pupil cannot change their own name — not by UPDATE (column grant) and not by the setter
  await assert.rejects(as(A1, "UPDATE public.profiles SET display_name = 'Kongen' WHERE id = $1", [A1]), /permission denied/);
  await assert.rejects(as(A1, "SELECT public.set_student_display_name($1, 'Kongen')", [A1]), /forbidden/);
  await assert.rejects(as(A1, "INSERT INTO public.profiles (id, role, display_name) VALUES ($1, 'student', 'Kongen')", [UNKNOWN]), /row-level security|permission denied/);
  // R2: nor another pupil's
  await assert.rejects(as(A1, "UPDATE public.profiles SET display_name = 'X' WHERE id = $1", [A2]), /permission denied/);
  await assert.rejects(as(A1, "SELECT public.set_student_display_name($1, 'X')", [A2]), /forbidden/);
  assert.equal(await stored(A1), "anna"); assert.equal(await stored(A2), "bo.b");

  // R3: a changed login e-mail does not change the social name; R4: nor do metadata
  await pg.exec(`UPDATE auth.users SET email = 'hej-alle-sammen@x.dk' WHERE id = '${A1}'`);
  await pg.exec(`UPDATE auth.users SET raw_user_meta_data = '{"name":"Kongen","full_name":"Kongen","display_name":"Kongen"}' WHERE id = '${A2}'`);
  n = await names(T);
  assert.equal(n[A1], "anna"); assert.equal(n[A2], "bo.b");
  assert.equal((await names(A1))[A1], "anna"); assert.equal((await names(A2))[A2], "bo.b");
  // the only self-writable profile columns change nothing either
  await as(A1, "UPDATE public.profiles SET current_band = 'b', placement_band = 'b' WHERE id = $1", [A1]);
  assert.equal(await stored(A1), "anna");

  // R5: the pupil's own teacher and a super_admin can set it; another teacher gets the same refusal as an unknown id
  assert.deepEqual((await as(T, "SELECT public.set_student_display_name($1, 'Anna K.') AS r", [A1]))[0].r, { ok: true, display_name: "Anna K." });
  assert.deepEqual((await as(S, "SELECT public.set_student_display_name($1, 'Dan') AS r", [A3]))[0].r, { ok: true, display_name: "Dan" });
  await assert.rejects(as(U, "SELECT public.set_student_display_name($1, 'X')", [A1]), /forbidden/, "another class's teacher");
  await assert.rejects(as(T, "SELECT public.set_student_display_name($1, 'X')", [UNKNOWN]), /forbidden/, "same error: no existence oracle");
  await assert.rejects(as(T, "SELECT public.set_student_display_name($1, 'X')", [T]), /forbidden/, "only pupils have a social name");
  // validation: system-safe names only (teacher text, still no URLs, symbols, line breaks or padding)
  for (const bad of ["", " Anna", "Anna ", "A  B", "https://x.dk", "a@b", "Anna\nBo", "<b>", "😀", "x".repeat(33), "Æ".repeat(33)]) {
    await assert.rejects(as(T, "SELECT public.set_student_display_name($1, $2)", [A2, bad]), /invalid_display_name/, JSON.stringify(bad));
  }
  assert.equal(await stored(A2), "bo.b");
  for (const ok of ["Åse Ø-Æblegård", "Bo_2", "x".repeat(32)]) assert.equal((await as(T, "SELECT public.set_student_display_name($1, $2) AS r", [A2, ok]))[0].r.display_name, ok);
  // clearing returns to the fallback; the CHECK also binds the service role
  assert.equal((await as(T, "SELECT public.set_student_display_name($1, NULL) AS r", [A2]))[0].r.display_name, "Elev");
  await assert.rejects(service("UPDATE public.profiles SET display_name = 'https://x' WHERE id = $1", [A2]), /profiles_display_name_valid/);

  // R7: the classroom and the global leaderboard show the same name
  n = await names(A1);
  const g = await names(A1, "get_leaderboard");
  assert.equal(n[A1], "Anna K."); assert.equal(g[A1], "Anna K.");
  assert.equal(n[A3], "Elev", "a classmate's administrative name: 'Elev' before the class boundary");
  const tc = await names(T); const tg = await names(T, "get_leaderboard");
  assert.equal(tc[A3], "Dan"); assert.ok(Object.values(tg).includes("Dan"), "the own teacher: both leaderboards show it");
  assert.ok(!Object.values(g).includes("Dan"), "a classmate: the global list does not show it either");
  // R11: caller-scoped fallback (owner decision 2026-12-15) — another teacher, a call without a user and the service role
  // never get a name; a super_admin does
  assert.equal((await names(U)).hasOwnProperty(A1), false, "another teacher's classroom does not list A1");
  assert.equal((await service("SELECT public.student_display_name($1) AS n", [A1]))[0].n, "Elev", "no user: fallback");
  await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${U}', false)`);
  assert.equal((await pg.query("SELECT public.student_display_name($1) AS n", [A1])).rows[0].n, "Elev", "another teacher: fallback");
  await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${S}', false)`);
  assert.equal((await pg.query("SELECT public.student_display_name($1) AS n", [A1])).rows[0].n, "Anna K.", "super_admin: the name");
  await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${B1}', false)`);
  assert.equal((await pg.query("SELECT public.student_display_name($1) AS n", [A1])).rows[0].n, "Elev", "another class's pupil: fallback");
  await pg.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`);

  // R10: the global list stays anonymous outside the class (no id, the fallback name), including for the other class
  const global = await as(A1, "SELECT * FROM public.get_leaderboard()");
  const other = global.find((r) => r.prestige_score === 300);
  assert.equal(other.user_id, null); assert.equal(other.display_name, "Elev");

  // R9: no oracle — anon and pupils cannot read names through the helper or the setter
  await assert.rejects(as(A1, "SELECT public.student_display_name($1)", [B1]), /permission denied/);
  await assert.rejects(as("anon", "SELECT public.student_display_name($1)", [B1]), /permission denied/);
  await assert.rejects(as("anon", "SELECT public.set_student_display_name($1, 'X')", [B1]), /permission denied/);
  assert.equal((await as(A1, "SELECT display_name FROM public.profiles")).length, 1, "a pupil reads only their own profile row");
  await pg.close();
});

test("D-395 runtime: account creation sets the name once from the administrator's address; login data is untouched (R6)", async () => {
  const { pg, service, stored, names } = await world();
  // create-student: auth.admin.createUser, then the service-role profile upsert — no change to that Edge Function
  await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${NEW1}', 'eva@skole.dk')`);
  await service("INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2) ON CONFLICT (id) DO UPDATE SET teacher_id = EXCLUDED.teacher_id", [NEW1, T]);
  assert.equal(await stored(NEW1), "eva");
  await service("INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2) ON CONFLICT (id) DO UPDATE SET teacher_id = EXCLUDED.teacher_id", [NEW1, T]);
  assert.equal(await stored(NEW1), "eva", "a repeated upsert does not re-derive the name");
  await pg.exec(`UPDATE auth.users SET email = 'noget-andet@x.dk' WHERE id = '${NEW1}'`);
  assert.equal((await names(A1))[NEW1], undefined, "no progress row yet: not ranked");
  assert.equal(await stored(NEW1), "eva", "R3 again for a new account");
  // the trigger's name of a NEW pupil follows the same caller-scoped fallback (owner decision 2026-12-15): classmates see 'Elev'
  await service("INSERT INTO public.student_progress VALUES ($1, 50, 50)", [NEW1]);
  assert.equal((await names(A1))[NEW1], "Elev", "classroom: a classmate does not see the trigger's name");
  assert.equal((await names(A1, "get_leaderboard"))[NEW1], undefined, "global: no id outside the own row");
  assert.ok(!Object.values(await names(A1, "get_leaderboard")).includes("eva"), "global: the trigger's name is nowhere");
  assert.equal((await names(NEW1))[NEW1], "eva", "the pupil themself sees it");
  assert.equal((await names(T))[NEW1], "eva", "the own teacher sees it");
  // an address whose local part is not a valid name gives the fallback, never a mangled name
  const X = "00000000-0000-4000-8000-0000000000a8";
  await pg.exec(`INSERT INTO auth.users (id, email) VALUES ('${X}', 'a+b%c@skole.dk')`);
  await service("INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2)", [X, T]);
  assert.equal(await stored(X), null);
  // a profile (re-)inserted for an OLD account never reads its address — it may have been changed since creation
  const OLD = "00000000-0000-4000-8000-0000000000f9";
  await pg.exec(`INSERT INTO auth.users (id, email, created_at) VALUES ('${OLD}', 'kongen@x.dk', now() - interval '2 days')`);
  await service("INSERT INTO public.profiles (id, role, teacher_id) VALUES ($1, 'student', $2)", [OLD, T]);
  assert.equal(await stored(OLD), null, "only the creation moment is trusted");
  // teachers and admins get no social name; their login e-mail rows are untouched by the migration
  assert.equal(await stored(T), null);
  assert.equal((await pg.query(`SELECT email FROM auth.users WHERE id = '${A1}'`)).rows[0].email, "anna@skole.dk");
  await pg.close();
});

// Owner decision 2026-12-15: until the class boundary, part 1's name read is caller-scoped. Mutation: the earlier ungated
// rule (the stored name to every caller) must be caught by the same check the runtime tests make.
test("D-395 mutation: an ungated name read in part 1 is detected (classmate would see the name)", async () => {
  const GATED = FOUNDATION.slice(FOUNDATION.indexOf("CREATE OR REPLACE FUNCTION public.student_display_name"));
  const body = GATED.slice(0, GATED.indexOf("$function$;") + 11);
  assert.match(body, /p\.id = auth\.uid\(\)/, "part 1's name read is gated on the caller");
  assert.match(body, /c\.role = 'teacher' AND p\.teacher_id = c\.id/, "own teacher only");
  const UNGATED = FOUNDATION.replace(body, () => `CREATE OR REPLACE FUNCTION public.student_display_name(p_student uuid)
RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT COALESCE((SELECT p.display_name FROM public.profiles p WHERE p.id = p_student), 'Elev')
$function$;`);
  assert.notEqual(UNGATED, FOUNDATION);
  for (const [foundation, leaks] of [[FOUNDATION, false], [UNGATED, true]]) {
    const { pg, names } = await world({ foundation });
    await pg.exec(`UPDATE public.profiles SET display_name = 'bo.b' WHERE id = '${A2}'`);
    assert.equal((await names(A1))[A2] === "bo.b", leaks, leaks ? "mutant: the classmate sees the name" : "gated: 'Elev'");
    await pg.close();
  }
});

// Every pupil-facing function that returns a classmate's name must keep using the one D-395 rule. A later migration that
// re-creates one of them (CREATE OR REPLACE) and goes back to the e-mail, metadata or full_name fails here.
// When a new pupil-facing name source is added (Lærligverset …), add it to this list: name → its exact argument list, so an
// overload with other arguments is never mistaken for it.
const NAME_CONSUMERS = {
  get_leaderboard: String.raw`\(\s*\)`,
  get_classroom_leaderboard: String.raw`\(\s*\)`,
  get_student_social_profile: String.raw`\(\s*p_profile_ref\s+UUID\s*\)`,   // D-392
};
test("D-395 drift: the NEWEST definition of every pupil-facing name source uses student_display_name, never the e-mail", () => {
  const files = readdirSync(join(ROOT, "supabase", "migrations")).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  for (const [fn, args] of Object.entries(NAME_CONSUMERS)) {
    const head = new RegExp(String.raw`CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.` + fn + String.raw`\s*` + args, "i");
    let newest = null;
    for (const f of files) {
      const sql = read(f).replace(/--[^\n]*/g, "");
      const m = sql.match(head);
      if (!m) continue;
      const rest = sql.slice(m.index);
      const tag = rest.match(/\bAS\s+(\$[A-Za-z0-9_]*\$)/);
      const end = tag ? rest.indexOf(tag[1], tag.index + tag[0].length) : -1;
      newest = { f, body: end > 0 ? rest.slice(0, end) : rest };
    }
    assert.ok(newest, fn + " is defined");
    assert.ok(newest.f >= NAME, `${fn}: newest definition (${newest.f}) is D-395 or later`);
    assert.match(newest.body, /public\.student_display_name\(/, `${fn} (${newest.f}) uses the D-395 name rule`);
    assert.doesNotMatch(newest.body, /split_part\s*\(|raw_user_meta_data|user_metadata|full_name/i, `${fn} (${newest.f}) reads no e-mail/metadata/full_name`);
  }
});
