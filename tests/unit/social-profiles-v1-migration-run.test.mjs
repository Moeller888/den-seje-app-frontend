// RUNTIME proof for migration 20261203220000_social_profiles_v1_d392 (Social Profiles v1, D-392; obeys D-391).
// The SQL file is executed UNMODIFIED against a real PostgreSQL (PGlite, in-process — no Docker, no network)
// on a fixture that carries production's profiles RLS policies and grants (same model as
// leaderboard-identity-scope-migration-run.test.mjs). Synthetic users only.
//
// API calls are modelled as PostgREST runs them: session user `authenticator` (NOINHERIT), SET ROLE <role>,
// request.jwt.claims set to the JWT payload.
//
// Fixture: class A (teacher TA, pupils A1, A2, A3), class B (TB, B1), a pupil without a teacher (S0), a
// super_admin (SA), an account without a profile (NP). Every e-mail local part, full_name and coin balance is
// a unique marker so a leak anywhere in a result is found by a text scan.
//
// HONEST LIMITS: PGlite is PostgreSQL 18, production 17.6; PostgREST and JWT signature checks are not in the
// loop. The migration is NOT applied in production (owner decision 2026-12-03: no production migrations).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { calculateLevelFromXP } from "../../js/progression.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIG = (f) => readFileSync(join(ROOT, "supabase", "migrations", f), "utf8").split("\r\n").join("\n");
const FILE = "20261203220000_social_profiles_v1_d392.sql";
// D-395 (the administrative name rule) sorts before D-392 and is required by it.
const D395_FOUNDATION = "20261203200400_student_display_name_foundation_d395.sql"; // D-395 part 1: the name rule and setter
const D395 = "20261203200500_student_display_name_administrative_d395.sql";
// The backend activation: the only file that lets authenticated execute the two API functions.
const ACTIVATE = "20261203220500_social_profiles_v1_activate_d392.sql";

function fnStatement(file, name) {
  const src = MIG(file);
  const start = src.search(new RegExp(String.raw`CREATE OR REPLACE FUNCTION public\.` + name + String.raw`\(`));
  assert.ok(start >= 0, `${name} in ${file}`);
  const tag = /AS\s+(\$[a-z_]*\$)/i.exec(src.slice(start));
  const bodyStart = src.indexOf(tag[1], start) + tag[1].length;
  const bodyEnd = src.indexOf(tag[1], bodyStart);
  return src.slice(start, src.indexOf(";", bodyEnd) + 1);
}

const id = (n) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const TA = id(0xa0), A1 = id(0xa1), A2 = id(0xa2), A3 = id(0xa3);
const TB = id(0xb0), B1 = id(0xb1);
const S0 = id(0xd0), SA = id(0xe0), NP = id(0xf0);
const GHOST = id(0x999); // no such user

const NS = { outfit: "FRI", top: "top-tee-hip-blue", pants: "bottom-skirt-sand", shoes: "shoes-sneakers-beige", hair: "h25d4-grey" };
// Identities as stored. A2 carries hostile content that the validator would refuse today; the descriptor must
// still never pass it through (defence in depth against a future validator regression).
const identities = {
  [A1]: { v: "1", body_type: "neutral", chosen_at: "2026-11-01T10:00:00Z", skin_tone: "dark", hairstyle: "afro", hair_color: "red", northstar: NS },
  [A2]: { v: "1", body_type: "female", hairstyle: "Hej med dig, ring til mig", hair_color: "https://evil.example/x.png",
          bio: "selvskrevet tekst", northstar: { outfit: "K03", top: "du-er-dum", pants: "ring-til-mig-i-frikvarteret", hair: "h99-future-style", note: "fri tekst" } },
  [A3]: {},
  [B1]: { v: "1", body_type: "male", hairstyle: "short" },
  [S0]: { v: "1", body_type: "neutral" },
};
const slots = {
  [A1]: { back: "cape-ok", headwear: "hat-ok", torso: "aura-wrong-slot", face: "evil-url", eyes: "dotdot", neck: "missing-item", bogus: "hat-ok" },
  [A2]: "not-an-object",
};
const pupils = [
  // [id, teacher, prestige, xp, longest, current, coins, marker, title]
  [A1, TA, 90, 450, 12, 0, 7771, "navn-a1", "rare"],
  [A2, TA, 50, 200, 3, 2, 7772, "navn-a2", null],
  [A3, TA, 50, 100, 0, 0, 7773, "navn-a3", null],
  [B1, TB, 100, 500, 5, 5, 7774, "navn-b1", "legend"],
  [S0, null, 0, 5, 0, 0, 7775, "navn-s0", null],
];
const others = [[TA, "teacher", "navn-ta"], [TB, "teacher", "navn-tb"], [SA, "super_admin", "navn-sa"]];
const sq = (v) => `'${String(v).split("'").join("''")}'`;

const FIXTURE = `
  CREATE ROLE anon NOLOGIN NOINHERIT NOBYPASSRLS;
  CREATE ROLE authenticated NOLOGIN NOINHERIT NOBYPASSRLS;
  CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  CREATE ROLE authenticator LOGIN NOINHERIT NOSUPERUSER;
  GRANT anon, authenticated, service_role TO authenticator;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_change text, email_change_sent_at timestamptz,
    raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;

  CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, full_name text, teacher_id uuid,
    active_avatar text, equipped_slots jsonb NOT NULL DEFAULT '{}'::jsonb, active_title text,
    placement_band smallint, current_band smallint, avatar_gender text NOT NULL DEFAULT 'neutral',
    avatar_identity jsonb NOT NULL DEFAULT '{}'::jsonb);
  CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, xp int NOT NULL DEFAULT 0,
    coins int NOT NULL DEFAULT 0, correct_answers int NOT NULL DEFAULT 0, mastery_score numeric DEFAULT 1000,
    current_streak int NOT NULL DEFAULT 0, longest_streak int NOT NULL DEFAULT 0,
    last_activity_date date, prestige_score int NOT NULL DEFAULT 0);
  CREATE TABLE public.titles (id text PRIMARY KEY, name text, rarity text, source text, sort_order int);
  INSERT INTO public.titles VALUES ('legend', 'Legenden', 'legendary', 'achievement', 1), ('rare', 'Opdageren', 'rare', 'achievement', 2);
  CREATE TABLE public.achievements (id text PRIMARY KEY, label text, description text, icon text, sort_order int);
  INSERT INTO public.achievements VALUES ('first_correct', 'Første rigtige', 'Svar rigtigt én gang', '★', 1),
    ('streak_7', 'Syv dage', 'Syv dage i træk', '🔥', 6);
  CREATE TABLE public.user_achievements (student_id uuid, achievement_id text, unlocked_at timestamptz DEFAULT now(),
    PRIMARY KEY (student_id, achievement_id));
  INSERT INTO public.user_achievements (student_id, achievement_id) VALUES ('${A1}', 'streak_7'), ('${A1}', 'first_correct'), ('${B1}', 'first_correct');
  CREATE TABLE public.shop_items (id text PRIMARY KEY, name text, price int, type text, image_url text, rarity text, slot_type text);
  INSERT INTO public.shop_items VALUES
    ('cape-ok', 'Nattekappe', 600, 'item', '/assets/avatar-northstar-cape/nattekappe-back-v1.png', 'rare', 'back'),
    ('hat-ok', 'Hat', 50, 'item', '/assets/avatar/hat/hat-blue.svg', 'common', 'headwear'),
    ('aura-wrong-slot', 'Aura', 50, 'item', '/assets/avatar/aura/a.svg', 'common', 'aura'),
    ('evil-url', 'Evil', 50, 'item', 'https://evil.example/face.svg', 'common', 'face'),
    ('dotdot', 'Dots', 50, 'item', '/assets/../secret.svg', 'common', 'eyes');
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

  INSERT INTO auth.users VALUES
    ${[...pupils.map((p) => `('${p[0]}', '${p[7]}@skole.example')`), ...others.map((o) => `('${o[0]}', '${o[2]}@skole.example')`),
       `('${NP}', 'navn-np@skole.example')`].join(",\n    ")};
  INSERT INTO public.profiles (id, role, full_name, teacher_id, active_title, placement_band, current_band, avatar_identity, equipped_slots) VALUES
    ${[...pupils.map((p) => `('${p[0]}', 'student', 'fuldnavn-${p[7]}', ${p[1] ? `'${p[1]}'` : "NULL"}, ${p[8] ? `'${p[8]}'` : "NULL"}, 3, 4,
        ${sq(JSON.stringify(identities[p[0]] ?? {}))}::jsonb, ${sq(JSON.stringify(slots[p[0]] ?? {}))}::jsonb)`),
       ...others.map((o) => `('${o[0]}', '${o[1]}', NULL, NULL, NULL, NULL, NULL, '{}'::jsonb, '{}'::jsonb)`)].join(",\n    ")};
  INSERT INTO public.student_progress (student_id, prestige_score, xp, longest_streak, current_streak, coins, correct_answers) VALUES
    ${pupils.map((p) => `('${p[0]}', ${p[2]}, ${p[3]}, ${p[4]}, ${p[5]}, ${p[6]}, 4242)`).join(",\n    ")};

  -- Production's profiles model (as in the D-209 test): SELECT own row or a teacher's own pupils; UPDATE of
  -- current_band/placement_band only.
  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;
  GRANT SELECT, INSERT ON public.profiles TO anon, authenticated;
  GRANT UPDATE (current_band, placement_band) ON public.profiles TO authenticated;
  GRANT SELECT ON public.student_progress, public.titles, public.achievements, public.user_achievements, public.shop_items TO anon, authenticated;
  CREATE POLICY student_progress_own ON public.student_progress FOR SELECT USING (student_id = auth.uid());
  CREATE POLICY ua_own ON public.user_achievements FOR SELECT USING (student_id = auth.uid());
`;

async function freshDb() {
  const db = new PGlite();
  await db.exec(FIXTURE);
  await db.exec(fnStatement("20260603074307_profiles_self_update_policy.sql", "auth_profile_role"));
  await db.exec(fnStatement("20260518000300_achievements.sql", "calculate_level_from_xp"));
  await db.exec(`GRANT EXECUTE ON FUNCTION public.auth_profile_role() TO PUBLIC;
    CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
      USING (id = (SELECT auth.uid()) OR (role = 'student' AND teacher_id = (SELECT auth.uid())
             AND (SELECT public.auth_profile_role()) = 'teacher'));
    CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated
      USING (id = auth.uid()) WITH CHECK (id = auth.uid() AND role = public.auth_profile_role());`);
  await db.exec(MIG(D395_FOUNDATION));
  await db.exec(MIG(D395));
  // D-395 derives no name for existing pupils (they show "Elev"). Registration through set_student_display_name is CLOSED
  // for every API role until D-396's opening (20261203220460, owner orders 2026-12-15): a teacher or super_admin is refused
  // here. The names Social Profiles is released into are therefore seeded as fixture data; the opening itself, and who may
  // register after it, is tested in student-display-name-open-d396.test.mjs.
  for (const p of pupils) {
    const r = await api(db, user(p[1] ?? SA), `SELECT public.set_student_display_name('${p[0]}', '${p[7]}')`);
    assert.ok(!r.ok && /permission denied/.test(r.message), `naming ${p[7]} before the opening is refused: ${r.message}`);
    await db.query("UPDATE public.profiles SET display_name = $2 WHERE id = $1", [p[0], p[7]]);
  }
  return db;
}

async function migrated() {
  const db = await freshDb();
  await db.exec(MIG(FILE));
  await db.exec(MIG(ACTIVATE));
  return db;
}

const q = (s) => s.split("'").join("''");
async function api(db, claims, sql) {
  try {
    await db.exec(`SET SESSION AUTHORIZATION authenticator;
      SELECT set_config('request.jwt.claims', '${q(JSON.stringify(claims))}', false),
             set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false);
      SET ROLE ${claims.role};`);
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (e) {
    return { ok: false, code: e.code, message: e.message };
  } finally {
    await db.exec(`RESET ROLE; SET SESSION AUTHORIZATION postgres;
      SELECT set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false);`);
  }
}

const ANON = { role: "anon" };
const SERVICE = { role: "service_role" };
const NO_SUB = { role: "authenticated" };
const user = (sub) => ({ role: "authenticated", sub, is_anonymous: false });
const refused = (r, code, re) => { assert.equal(r.ok, false, "expected refusal"); if (code) assert.equal(r.code, code, r.message); if (re) assert.match(r.message, re); };
const PROFILE = (ref) => `SELECT public.get_student_social_profile(${ref === null ? "NULL" : `'${ref}'`}) AS p`;
const CARDS = "SELECT public.get_classroom_social_cards() AS c";

async function profile(db, viewer, target) {
  const r = await api(db, user(viewer), PROFILE(target));
  return r.ok ? { ok: true, p: r.rows[0].p } : r;
}
async function cards(db, viewer) {
  const r = await api(db, user(viewer), CARDS);
  assert.ok(r.ok, r.message);
  return r.rows[0].c;
}

const PROFILE_KEYS = ["achievements", "avatar", "class_rank", "contract", "display_name", "is_self", "level",
  "longest_streak", "prestige_score", "profile_ref", "title", "xp"].sort();

// Everything that must never reach another user.
function assertNoSensitive(value, label) {
  const text = JSON.stringify(value);
  for (const bad of ["@skole.example", "fuldnavn-", "7771", "7772", "7773", "7774", "7775", "4242", "mastery",
    "coins", "current_streak", "band", "unlocked_at", "teacher_id", "chosen_at", "email", "full_name"]) {
    assert.ok(!text.includes(bad), `${label}: '${bad}' leaked: ${text}`);
  }
}

// ── 1–3, 6, 20: authorisation ───────────────────────────────────────────────────────────────────
test("a pupil sees a classmate's profile (1)", async () => {
  const db = await migrated();
  const r = await profile(db, A2, A1);
  assert.ok(r.ok, r.message);
  // D-395 part 1's caller-scoped name read (owner decision 2026-12-15): before D-396's class boundary and opening
  // (20261203220460) a classmate sees 'Elev'; the name itself reaches the pupil and the own teacher
  assert.equal(r.p.display_name, "Elev", "a classmate: 'Elev' before the class boundary");
  assert.equal(r.p.is_self, false);
  assert.equal(r.p.profile_ref, A1);
  assert.equal((await profile(db, A1, A1)).p.display_name, "navn-a1", "the pupil themself");
  assert.equal((await profile(db, TA, A1)).p.display_name, "navn-a1", "the own teacher");
});

test("a pupil cannot see a pupil of another class, and the answer equals a non-existent pupil's (2, 3, 6, 20)", async () => {
  const db = await migrated();
  const other = await profile(db, A1, B1);
  const ghost = await profile(db, A1, GHOST);
  const teacher = await profile(db, A1, TA);
  for (const r of [other, ghost, teacher]) refused(r, "42501", /profile_not_available/);
  assert.equal(other.message, ghost.message, "no existence oracle");
  refused(await profile(db, A1, null), "42501", /profile_not_available/);
});

test("anon and service_role have no EXECUTE; authenticated without a subject is refused (4)", async () => {
  const db = await migrated();
  for (const who of [ANON, SERVICE]) {
    refused(await api(db, who, PROFILE(A1)), "42501", /permission denied/);
    refused(await api(db, who, CARDS), "42501", /permission denied/);
  }
  refused(await api(db, NO_SUB, PROFILE(A1)), "42501", /not_authenticated/);
  refused(await api(db, NO_SUB, CARDS), "42501", /not_authenticated/);
});

test("teacher: own pupils only; super_admin, a pupil without a teacher and an account without a profile: nobody else", async () => {
  const db = await migrated();
  assert.ok((await profile(db, TA, A1)).ok);
  refused(await profile(db, TA, B1), "42501", /profile_not_available/);
  refused(await profile(db, SA, A1), "42501", /profile_not_available/);
  refused(await profile(db, S0, A1), "42501", /profile_not_available/);
  assert.ok((await profile(db, S0, S0)).ok, "a pupil without a teacher still sees themself");
  refused(await profile(db, NP, A1), "42501", /profile_not_available/);
  refused(await api(db, user(NP), CARDS), "42501", /forbidden/);
});

test("revoked relation takes effect on the next call (19, G)", async () => {
  const db = await migrated();
  assert.ok((await profile(db, A2, A1)).ok);
  assert.ok((await cards(db, A2)).some((c) => c.profile_ref === A1));
  await db.exec(`UPDATE public.profiles SET teacher_id = '${TB}' WHERE id = '${A1}'`);
  refused(await profile(db, A2, A1), "42501", /profile_not_available/);
  assert.ok(!(await cards(db, A2)).some((c) => c.profile_ref === A1));
  assert.ok((await profile(db, B1, A1)).ok, "the new classmates now see A1");
});

// ── 9, 15, 16: the response is an explicit allowlist ────────────────────────────────────────────
test("the profile carries exactly the contract's keys and no sensitive data (9)", async () => {
  const db = await migrated();
  for (const [viewer, target] of [[A2, A1], [TA, A2], [A1, A1], [A1, A3], [S0, S0]]) {
    const r = await profile(db, viewer, target);
    assert.ok(r.ok, r.message);
    assert.deepEqual(Object.keys(r.p).sort(), PROFILE_KEYS, `${viewer}→${target}`);
    assert.equal(r.p.contract, "social-profile/1");
    assertNoSensitive(r.p, `${viewer}→${target}`);
  }
});

test("profile values come from the authoritative sources", async () => {
  const r = await profile(await migrated(), A2, A1);
  assert.equal(r.p.xp, 450);
  assert.equal(r.p.level, calculateLevelFromXP(450), "same level as the frontend (js/progression.js)");
  assert.equal(r.p.level, 5);
  assert.equal(r.p.prestige_score, 90);
  assert.equal(r.p.class_rank, 1);
  assert.equal(r.p.longest_streak, 12);
  assert.deepEqual(r.p.title, { id: "rare", name: "Opdageren", rarity: "rare" });
  assert.deepEqual(r.p.achievements.map((a) => a.id), ["first_correct", "streak_7"], "catalogue order, earned only");
  assert.deepEqual(Object.keys(r.p.achievements[0]).sort(), ["description", "icon", "id", "label"]);
  const tie = await profile(await migrated(), A1, A3);
  assert.equal(tie.p.class_rank, 3);
  assert.equal(tie.p.title, null);
  assert.deepEqual(tie.p.achievements, []);
  const lone = await profile(await migrated(), S0, S0);
  assert.equal(lone.p.class_rank, null, "no class → no class rank");
});

// ── 13, 16, E: avatar descriptor ────────────────────────────────────────────────────────────────
test("avatar descriptor: allowlisted identity keys, short ids only, safe cosmetics only (13, 16)", async () => {
  const db = await migrated();
  const a1 = (await profile(db, A2, A1)).p.avatar;
  assert.equal(a1.v, "avatar/1");
  assert.deepEqual(a1.identity, { body_type: "neutral", skin_tone: "dark", hairstyle: "afro", hair_color: "red", northstar: NS });
  assert.deepEqual(a1.cosmetics, [
    { slot: "back", item_id: "cape-ok", image_url: "/assets/avatar-northstar-cape/nattekappe-back-v1.png" },
    { slot: "headwear", item_id: "hat-ok", image_url: "/assets/avatar/hat/hat-blue.svg" },
  ], "wrong slot, external URL, '..', missing item and unknown slot are dropped");

  const a2 = (await profile(db, A1, A2)).p.avatar;
  assert.deepEqual(a2.identity, { body_type: "female", northstar: { outfit: "K03", hair: "h99-future-style" } },
    "free text, URLs, unknown keys and shape-valid phrases in the wardrobe fields never pass; a hair id (list-checked on write) does");
  assert.deepEqual(a2.cosmetics, [], "malformed equipped_slots → no cosmetics");
  const text = JSON.stringify(a2);
  for (const bad of ["Hej", "evil", "selvskrevet", "fri tekst", "bio", "note", "du-er-dum", "ring-til"]) assert.ok(!text.includes(bad), bad);

  const a3 = (await profile(db, A1, A3)).p.avatar;
  assert.deepEqual(a3, { v: "avatar/1", identity: {}, cosmetics: [] }, "empty identity → renderer default");
});

// ── cards: one batched call, classroom scope ────────────────────────────────────────────────────
test("classroom cards: one entry per visible pupil, only the classroom, same descriptor as the profile", async () => {
  const db = await migrated();
  const c = await cards(db, A2);
  assert.deepEqual(c.map((x) => x.profile_ref).sort(), [A1, A2, A3].sort());
  for (const card of c) assert.deepEqual(Object.keys(card).sort(), ["avatar", "profile_ref"]);
  assert.deepEqual(c.find((x) => x.profile_ref === A1).avatar, (await profile(db, A2, A1)).p.avatar);
  assertNoSensitive(c, "cards");
  assert.deepEqual((await cards(db, TA)).map((x) => x.profile_ref).sort(), [A1, A2, A3].sort());
  assert.deepEqual((await cards(db, S0)).map((x) => x.profile_ref), [S0]);
  assert.deepEqual(await cards(db, SA), []);
  assert.ok(!JSON.stringify(await cards(db, B1)).includes(A1));
});

// ── 17, 5: direct table access is unchanged; no write path ─────────────────────────────────────
test("direct reads and writes stay as restricted as before the migration (5, 17)", async () => {
  const db = await migrated();
  const rows = await api(db, user(A2), `SELECT id FROM public.profiles`);
  assert.deepEqual(rows.rows.map((r) => r.id), [A2], "RLS still own row only");
  const prog = await api(db, user(A2), `SELECT student_id FROM public.student_progress`);
  assert.deepEqual(prog.rows.map((r) => r.student_id), [A2]);
  refused(await api(db, user(A2), `UPDATE public.profiles SET full_name = 'hack' WHERE id = '${A2}'`), "42501");
  refused(await api(db, user(A2), `UPDATE public.profiles SET avatar_identity = '{}' WHERE id = '${A1}'`), "42501");
  refused(await api(db, user(A2), `UPDATE public.profiles SET active_title = 'legend' WHERE id = '${A2}'`), "42501");
});

test("internal helpers are not callable by any API role", async () => {
  const db = await migrated();
  for (const who of [ANON, SERVICE, user(A1)]) {
    refused(await api(db, who, `SELECT public.social_profile_may_view('${A1}', '${B1}')`), "42501", /permission denied/);
    refused(await api(db, who, `SELECT public.social_same_class('${A1}', '${A2}')`), "42501", /permission denied/);
    refused(await api(db, who, `SELECT public.social_avatar_descriptor('{}', '{}')`), "42501", /permission denied/);
    refused(await api(db, who, `SELECT public.social_northstar_known_ids()`), "42501", /permission denied/);
  }
});

// ── 21, C: reading never mutates ────────────────────────────────────────────────────────────────
test("opening profiles and cards changes nothing (21)", async () => {
  const db = await migrated();
  const snap = async () => JSON.stringify((await db.query(`SELECT
    (SELECT jsonb_agg(sp ORDER BY student_id) FROM public.student_progress sp) AS sp,
    (SELECT jsonb_agg(ua ORDER BY student_id, achievement_id) FROM public.user_achievements ua) AS ua,
    (SELECT jsonb_agg(p ORDER BY id) FROM public.profiles p) AS p`)).rows[0]);
  const before = await snap();
  for (let i = 0; i < 3; i++) {
    await profile(db, A2, A1); await profile(db, A1, A1); await cards(db, A2); await profile(db, TA, A3);
  }
  assert.equal(await snap(), before);
  const vol = await db.query(`SELECT proname, provolatile, prosecdef, proconfig FROM pg_proc
    WHERE proname IN ('get_student_social_profile', 'get_classroom_social_cards', 'social_profile_may_view', 'social_avatar_descriptor', 'social_same_class')
      AND pronamespace = 'public'::regnamespace
    ORDER BY proname`);
  assert.equal(vol.rows.length, 5);
  for (const f of vol.rows) {
    assert.equal(f.provolatile, "s", `${f.proname} is STABLE`);
    assert.equal(f.prosecdef, true);
    assert.deepEqual(f.proconfig, ['search_path=""'], `${f.proname} search_path`);
  }
});

// ── D-391: the migration adds no write path and accepts no text from a client ──────────────────
test("D-391: the migration contains no data-modifying statement and its API functions take no text input (10–12, 14, F)", () => {
  const sql = MIG(FILE).replace(/--[^\n]*/g, "");
  assert.ok(!/\b(INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+POLICY|ALTER\s+POLICY|GRANT\s+(SELECT|INSERT|UPDATE|DELETE))/i.test(sql),
    "no table write, policy or table grant");
  assert.ok(!/\bGRANT\b/i.test(sql), "the base migration grants nothing: the functions are dark until the activation file");
  const act = MIG(ACTIVATE).replace(/--[^\n]*/g, "").trim();
  const granted = [...act.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\(([^)]*)\)\s+TO\s+authenticated/gi)];
  assert.deepEqual(granted.map((m) => m[1]).sort(), ["get_classroom_social_cards", "get_student_social_profile"]);
  assert.equal(act.split(";").filter((x) => x.trim()).length, 2, "the activation file holds exactly the two grants");
  for (const m of granted) assert.ok(!/text|varchar|char|json/i.test(m[2]), `${m[1]} takes no free-text/JSON argument`);
});

test("a manipulated call with extra or non-uuid input is refused (14, 15, 16)", async () => {
  const db = await migrated();
  refused(await api(db, user(A1), `SELECT public.get_student_social_profile('Hej, skriv til mig')`), "22P02");
  refused(await api(db, user(A1), `SELECT public.get_student_social_profile('${A2}', 'bio')`), "42883");
  refused(await api(db, user(A1), `SELECT public.get_classroom_social_cards('fri tekst')`), "42883");
});

// ── D-391 F3 / D-395: the profile's name is the administrative one, never the login e-mail or metadata ──────────────
test("F3: a changed login e-mail or metadata does not change the name classmates see; an administrative name change does", async () => {
  const db = await migrated();
  await db.exec(`UPDATE auth.users SET email = 'hej-skriv-til-mig@skole.example',
    raw_user_meta_data = '{"name":"fri tekst","full_name":"fri tekst","display_name":"fri tekst"}'::jsonb WHERE id = '${A1}'`);
  // classmates see 'Elev' before the class boundary (D-395 part 1); the pupil and the own teacher read the administrative value
  let r = await profile(db, A2, A1);
  assert.ok(r.ok, r.message);
  assert.equal(r.p.display_name, "Elev", "a classmate: neither the e-mail, the metadata nor the name");
  r = await profile(db, TA, A1);
  assert.equal(r.p.display_name, "navn-a1", "the name stays the administrative value");
  // before D-396's opening the teacher cannot register a name (closed for every API role); the administrative change the
  // opened setter makes is modelled as the stored value it writes (who may write it after the opening: student-display-name-open-d396)
  const set = await api(db, user(TA), `SELECT public.set_student_display_name('${A1}', 'Alma') AS r`);
  assert.ok(!set.ok && /permission denied/.test(set.message), "registration is closed before the opening");
  await db.query("UPDATE public.profiles SET display_name = 'Alma' WHERE id = $1", [A1]);
  r = await profile(db, A1, A1);
  assert.equal(r.p.display_name, "Alma", "the profile reads the same rule the leaderboards read");
  assert.equal((await profile(db, A2, A1)).p.display_name, "Elev", "still 'Elev' to a classmate");
  await db.exec(`UPDATE public.profiles SET display_name = NULL WHERE id = '${A1}'`);
  r = await profile(db, A1, A1);
  assert.equal(r.p.display_name, "Elev", "the system fallback");
  const body = MIG(FILE).replace(/--[^\n]*/g, "");
  assert.ok(!/split_part|raw_user_meta_data|user_metadata|full_name|auth.users/i.test(body), "D-392 reads no e-mail, metadata or full_name");
  await db.close();
});

// ── Backend activation is its own step: the base migration alone exposes nothing (D-392 G9) ─────────────────────
test("G9: after the base migration alone, no signed-in user can call the API functions; the activation file is what opens them", async () => {
  const db = await freshDb();
  await db.exec(MIG(FILE));
  refused(await api(db, user(A2), PROFILE(A1)), "42501", /permission denied/);
  refused(await api(db, user(A2), CARDS), "42501", /permission denied/);
  refused(await api(db, user(TA), PROFILE(A1)), "42501", /permission denied/);
  await db.exec(MIG(ACTIVATE));
  const r = await profile(db, A2, A1);
  assert.ok(r.ok, r.message);
  await db.close();
});

// ── G8 seam: every class-scoped part asks ONE rule, so teacher-controlled groups replace one function ─────────────
test("G8 seam: replacing social_same_class alone changes who sees whom, which cards are sent and the class rank", async () => {
  const db = await migrated();
  // a stricter class rule (what G8's group track installs): only A1 and A2 form a class; A3 is alone
  await db.exec(`CREATE OR REPLACE FUNCTION public.social_same_class(p_a uuid, p_b uuid) RETURNS boolean LANGUAGE sql STABLE
    SECURITY DEFINER SET search_path = '' AS $$ SELECT (p_a = p_b AND p_a IN ('${A1}', '${A2}'))
      OR (p_a IN ('${A1}', '${A2}') AND p_b IN ('${A1}', '${A2}')) $$;`);
  assert.ok((await profile(db, A2, A1)).ok, "same group: visible");
  refused(await profile(db, A3, A1), "42501", /profile_not_available/);
  refused(await profile(db, A1, A3), "42501", /profile_not_available/);
  assert.ok((await profile(db, A3, A3)).ok, "a pupil without a class still sees themself");
  const refs = (c) => c.map((x) => x.profile_ref).sort();
  const c3 = await cards(db, A3);
  assert.deepEqual(refs(c3), [A3], "cards follow the rule: only themself");
  const c1 = await cards(db, A1);
  assert.deepEqual(refs(c1), [A1, A2].sort());
  assert.equal((await profile(db, A3, A3)).p.class_rank, null, "no class, no rank");
  assert.equal((await profile(db, TA, A3)).ok, true, "the teacher still sees every own pupil");
  await db.close();
});
