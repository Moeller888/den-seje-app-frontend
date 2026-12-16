// SEC-KEY-01 T1 — the six Edge Functions that move to the new API keys, exercised end to end on the
// isolated stack (D-110) with synthetic users only. Nothing here reaches production; every address is
// @e2e.invalid and every password is derived from this run's id (never printed, never stored).
//
// What this proves IN THE ISOLATED ENVIRONMENT (not in production — see the PR description):
//   authentication   no bearer / a forged bearer → 401 on every function
//   authorisation    the right role is required (super_admin for create-teacher, teacher for
//                    reset-student-password) and a teacher may only act on their OWN pupil
//   isolation        a pupil reads only their own reviewed answers, equips only their own items, and
//                    a smuggled user_id / student_id in the request body is ignored
//   ownership        equip-avatar refuses an item the caller does not own and a non-avatar item
//   privileged ops   create-teacher creates a teacher profile; reset-student-password sets a working
//                    temporary password, forces a reset and writes the audit row; buy-item deducts
//                    coins atomically and refuses double purchase / missing coins / unknown items
//   input            missing or malformed bodies get the existing 4xx answers
//   keys             the functions on _shared/supabase-keys-strict.ts resolved the NEW keys
//                    ("[supabase-keys-strict] source=…" in the functions log), and no function in this
//                    run so far resolved a legacy key ("source=legacy-…" never appears).
// The temporary password reset-student-password returns is only checked by signing in with it; it is
// never logged or attached.
import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assertIsolated, SYNTHETIC_EMAIL_DOMAIN } from "./isolation-guard.mjs";

assertIsolated(process.env);

const SUPA = process.env.ISOLATED_SUPABASE_URL.replace(/\/+$/, "");
const ANON = process.env.ISOLATED_SUPABASE_ANON_KEY;
const SERVICE = process.env.ISOLATED_SUPABASE_SERVICE_KEY;
const RUN = (process.env.GITHUB_RUN_ID || "local") + "-" + (process.env.GITHUB_RUN_ATTEMPT || "1");
const svc = { apikey: SERVICE, authorization: `Bearer ${SERVICE}` };
const json = { "content-type": "application/json" };
const FORGED = "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmb3JnZWQifQ.Zm9yZ2Vk";

test.describe.configure({ mode: "serial" });

const created = [];   // every synthetic Auth user, deleted again in afterAll (pupils first: teacher_id FK)
const users = {};

async function makeUser(request, tag, role, extra = {}) {
  const email = `keys-${tag}-${RUN}@${SYNTHETIC_EMAIL_DOMAIN}`.toLowerCase();
  const password = createHash("sha256").update(`isolated-keys-${tag}:${RUN}`).digest("base64url");
  const res = await request.post(`${SUPA}/auth/v1/admin/users`, { headers: svc, data: { email, password, email_confirm: true } });
  expect(res.status(), "local Auth must create the synthetic user").toBe(200);
  const id = (await res.json()).id;
  created.push({ id, role });
  const profile = await request.post(`${SUPA}/rest/v1/profiles`, {
    headers: { ...svc, ...json, prefer: "return=minimal" },
    data: { id, role, full_name: `Syntetisk nøgletest ${tag}`, equipped_slots: {}, active_theme: "default", ...extra },
  });
  expect(profile.status(), await profile.text()).toBe(201);
  return { id, email, token: await signIn(request, email, password) };
}
async function signIn(request, email, password) {
  const res = await request.post(`${SUPA}/auth/v1/token?grant_type=password`, { headers: { apikey: ANON }, data: { email, password } });
  expect(res.status(), "synthetic sign-in").toBe(200);
  return (await res.json()).access_token;
}
const as = (u) => ({ apikey: ANON, authorization: `Bearer ${u.token}` });
const fn = (request, name, headers, data, method = "post") =>
  request[method](`${SUPA}/functions/v1/${name}`, { headers: { ...json, ...headers }, ...(data === undefined ? {} : { data }) });
const rawFn = (request, name, headers, body) =>
  request.post(`${SUPA}/functions/v1/${name}`, { headers: { ...json, ...headers }, data: Buffer.from(body) });
const rows = async (request, path) => {
  const res = await request.get(`${SUPA}/rest/v1/${path}`, { headers: svc });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
};
const profileOf = async (request, id) => (await rows(request, `profiles?select=role,teacher_id,active_avatar,must_reset_password&id=eq.${id}`))[0];
const insert = async (request, table, data) => {
  const res = await request.post(`${SUPA}/rest/v1/${table}`, { headers: { ...svc, ...json, prefer: "return=representation" }, data });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json())[0];
};

let avatarItems = [];
let otherItem = null;

test.beforeAll(async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "backend path: once per run");
  users.admin = await makeUser(request, "admin", "super_admin");
  users.teacherA = await makeUser(request, "teacher-a", "teacher");
  users.teacherB = await makeUser(request, "teacher-b", "teacher");
  users.pupilA = await makeUser(request, "pupil-a", "student", { teacher_id: users.teacherA.id, selected_grade: 7 });
  users.pupilB = await makeUser(request, "pupil-b", "student", { teacher_id: users.teacherB.id, selected_grade: 7 });

  avatarItems = await rows(request, "shop_items?select=id,price&type=eq.avatar&order=price,id&limit=3");
  expect(avatarItems.length, "the catalog must carry at least three avatar items").toBe(3);
  // The isolated catalog carries avatar items only. A synthetic non-avatar item (this run only, removed
  // again in afterAll) exercises equip-avatar's type check.
  otherItem = await insert(request, "shop_items", { id: `keys-theme-${RUN}`, name: "Syntetisk tema (nøgletest)", price: 999999, type: "theme" });
});

test.afterAll(async ({ request }) => {
  if (otherItem) {
    const res = await request.delete(`${SUPA}/rest/v1/shop_items?id=eq.${encodeURIComponent(otherItem.id)}`, { headers: svc });
    expect(res.status(), "cleanup of the synthetic non-avatar item").toBe(204);
  }
  // Pupils first (profiles.teacher_id references the teachers), then everyone else.
  const order = [...created.filter((u) => u.role === "student"), ...created.filter((u) => u.role !== "student")];
  for (const u of order) {
    const res = await request.delete(`${SUPA}/auth/v1/admin/users/${u.id}`, { headers: svc });
    expect([200, 404], `cleanup of a synthetic ${u.role}`).toContain(res.status());
  }
});

// ---- authentication: every function refuses a missing or forged bearer -------------------------
for (const [name, body] of [
  ["get-reviewed-answers", {}],
  ["equip-avatar", { item_id: "x" }],
  ["create-teacher", { email: "x@e2e.invalid", password: "x" }],
  ["reset-student-password", { student_id: "00000000-0000-0000-0000-000000000000" }],
  ["buy-item", { item_id: "x" }],
]) {
  test(`${name}: no bearer and a forged bearer are both 401`, async ({ request }) => {
    expect((await fn(request, name, { apikey: ANON }, body)).status()).toBe(401);
    expect((await fn(request, name, { apikey: ANON, authorization: FORGED }, body)).status()).toBe(401);
  });
}

test("request-password-help: the gateway still requires a JWT (verify_jwt = true), then the contract holds", async ({ request }) => {
  expect((await fn(request, "request-password-help", {}, { email: `nobody-${RUN}@${SYNTHETIC_EMAIL_DOMAIN}` })).status()).toBe(401);
  const anonBearer = { apikey: ANON, authorization: `Bearer ${ANON}` };
  expect((await fn(request, "request-password-help", anonBearer, undefined, "get")).status()).toBe(405);
  const bad = await fn(request, "request-password-help", anonBearer, { email: "not-an-address" });
  expect(bad.status()).toBe(400);
  expect(await bad.json()).toEqual({ ok: false, error: "email required" });
  // An address no account has: the same generic 200 as every valid address, and no mail path.
  const unknown = await fn(request, "request-password-help", anonBearer, { email: `nobody-${RUN}@${SYNTHETIC_EMAIL_DOMAIN}` });
  expect(unknown.status()).toBe(200);
});

// ---- get-reviewed-answers: own rows only --------------------------------------------------------
test("get-reviewed-answers: a pupil gets their own reviewed answers and never another pupil's", async ({ request }) => {
  // Two questions: question_instances is unique per (student_id, question_id).
  const qs = await rows(request, "questions?select=id,difficulty&is_active=eq.true&order=id&limit=2");
  expect(qs.length, "the isolated seed must carry two active questions").toBe(2);
  const [q, q2] = qs;
  const base = { question_id: q.id, correct_answer: "x", difficulty_at_time: q.difficulty, mastery_snapshot: q.difficulty,
    answered: true, user_answer: "svar", teacher_score: 7, teacher_feedback: "fint", reviewed_at: new Date().toISOString() };
  const own = await insert(request, "question_instances", { ...base, student_id: users.pupilA.id });
  const foreign = await insert(request, "question_instances", { ...base, student_id: users.pupilB.id });
  const unreviewed = await insert(request, "question_instances", { ...base, question_id: q2.id, difficulty_at_time: q2.difficulty, mastery_snapshot: q2.difficulty, student_id: users.pupilA.id, teacher_score: null, reviewed_at: null });

  // The body carries pupil B's id: the function must ignore it (it reads user.id from the token).
  const res = await fn(request, "get-reviewed-answers", as(users.pupilA), { student_id: users.pupilB.id });
  expect(res.status(), await res.text()).toBe(200);
  const ids = ((await res.json()).data ?? []).map((r) => r.id);
  expect(ids).toContain(own.id);
  expect(ids).not.toContain(foreign.id);
  expect(ids).not.toContain(unreviewed.id);

  const resB = await fn(request, "get-reviewed-answers", as(users.pupilB), {});
  const idsB = ((await resB.json()).data ?? []).map((r) => r.id);
  expect(idsB).toEqual([foreign.id]);
});

// ---- equip-avatar: ownership and isolation ------------------------------------------------------
test("equip-avatar: equips an owned avatar item for the caller only", async ({ request }) => {
  const [mine, , theirs] = avatarItems;
  await insert(request, "user_items", { user_id: users.pupilA.id, item_id: mine.id });
  await insert(request, "user_items", { user_id: users.pupilB.id, item_id: theirs.id });
  const before = await profileOf(request, users.pupilB.id);

  // A smuggled user_id must not redirect the write.
  const ok = await fn(request, "equip-avatar", as(users.pupilA), { item_id: mine.id, user_id: users.pupilB.id });
  expect(ok.status(), await ok.text()).toBe(200);
  expect(await ok.json()).toEqual({ success: true, active_avatar: mine.id });
  expect((await profileOf(request, users.pupilA.id)).active_avatar).toBe(mine.id);
  expect((await profileOf(request, users.pupilB.id)).active_avatar).toBe(before.active_avatar);
});

test("equip-avatar: refuses an item the caller does not own, another pupil's item, and a non-avatar item", async ({ request }) => {
  const [mine, notOwned, theirs] = avatarItems;
  const notMine = await fn(request, "equip-avatar", as(users.pupilA), { item_id: notOwned.id });
  expect(notMine.status()).toBe(400);
  expect(await notMine.json()).toEqual({ error: "Item not owned" });
  const someoneElses = await fn(request, "equip-avatar", as(users.pupilA), { item_id: theirs.id });
  expect(someoneElses.status()).toBe(400);
  expect(await someoneElses.json()).toEqual({ error: "Item not owned" });

  await insert(request, "user_items", { user_id: users.pupilA.id, item_id: otherItem.id });
  const wrongType = await fn(request, "equip-avatar", as(users.pupilA), { item_id: otherItem.id });
  expect(wrongType.status()).toBe(400);
  expect(await wrongType.json()).toEqual({ error: "Not an avatar item" });
  expect((await profileOf(request, users.pupilA.id)).active_avatar, "a refused call changes nothing").toBe(mine.id);
});

test("equip-avatar: a missing item_id or a malformed body is 400, also when authenticated", async ({ request }) => {
  const missing = await fn(request, "equip-avatar", as(users.pupilA), {});
  expect(missing.status()).toBe(400);
  expect(await missing.json()).toEqual({ error: "Missing item_id" });
  const malformed = await rawFn(request, "equip-avatar", as(users.pupilA), "{not json");
  expect(malformed.status()).toBe(400);
});

// ---- buy-item: atomic purchase, refusals --------------------------------------------------------
test("buy-item: buys with the caller's own coins and refuses double purchase, missing coins and unknown items", async ({ request }) => {
  const item = avatarItems[1];
  const setCoins = async (id, coins) => {
    // The progress row comes from the profiles trigger (as in production); create it only if missing.
    if ((await rows(request, `student_progress?select=student_id&student_id=eq.${id}`)).length === 0) {
      await insert(request, "student_progress", { student_id: id });
    }
    const res = await request.patch(`${SUPA}/rest/v1/student_progress?student_id=eq.${id}`, { headers: { ...svc, ...json, prefer: "return=minimal" }, data: { coins } });
    expect(res.status(), await res.text()).toBe(204);
  };
  const coinsOf = async (id) => (await rows(request, `student_progress?select=coins&student_id=eq.${id}`))[0]?.coins;
  await setCoins(users.pupilA.id, item.price + 5);
  await setCoins(users.pupilB.id, 0);

  const bought = await fn(request, "buy-item", as(users.pupilA), { item_id: item.id });
  expect(bought.status(), await bought.text()).toBe(200);
  expect((await bought.json()).success).toBe(true);
  expect(await coinsOf(users.pupilA.id)).toBe(5);
  expect((await rows(request, `user_items?select=id&user_id=eq.${users.pupilA.id}&item_id=eq.${item.id}`)).length).toBe(1);
  expect((await rows(request, `user_items?select=id&user_id=eq.${users.pupilB.id}&item_id=eq.${item.id}`)).length, "no effect on another pupil").toBe(0);

  const again = await fn(request, "buy-item", as(users.pupilA), { item_id: item.id });
  expect(again.status()).toBe(400);
  expect(await again.json()).toEqual({ error: "Already owned" });
  expect(await coinsOf(users.pupilA.id), "a refused purchase costs nothing").toBe(5);

  const broke = await fn(request, "buy-item", as(users.pupilB), { item_id: item.id });
  expect(broke.status()).toBe(400);
  expect(await broke.json()).toEqual({ error: "Not enough coins" });

  const unknown = await fn(request, "buy-item", as(users.pupilA), { item_id: `no-such-item-${RUN}` });
  expect(unknown.status()).toBe(404);
  expect((await fn(request, "buy-item", as(users.pupilA), {})).status()).toBe(400);
});

// ---- create-teacher: super_admin only -----------------------------------------------------------
test("create-teacher: only a super_admin may create a teacher, and the body is validated", async ({ request }) => {
  const newTeacher = () => ({ email: `keys-new-teacher-${Math.random().toString(36).slice(2, 8)}-${RUN}@${SYNTHETIC_EMAIL_DOMAIN}`.toLowerCase(),
    password: createHash("sha256").update(`isolated-keys-new:${RUN}:${Math.random()}`).digest("base64url") });
  expect((await fn(request, "create-teacher", as(users.teacherA), newTeacher())).status()).toBe(403);
  expect((await fn(request, "create-teacher", as(users.pupilA), newTeacher())).status()).toBe(403);
  expect((await fn(request, "create-teacher", as(users.admin), { email: "" })).status()).toBe(400);

  const body = newTeacher();
  const ok = await fn(request, "create-teacher", as(users.admin), body);
  expect(ok.status(), await ok.text()).toBe(200);
  expect(await ok.json()).toEqual({ success: true });
  const listed = await request.get(`${SUPA}/auth/v1/admin/users?per_page=1000`, { headers: svc });
  const user = ((await listed.json()).users ?? []).find((u) => u.email === body.email);
  expect(user, "the new teacher exists in Auth").toBeTruthy();
  created.push({ id: user.id, role: "teacher" });
  expect((await profileOf(request, user.id)).role).toBe("teacher");
});

// ---- reset-student-password: own pupil only ----------------------------------------------------
test("reset-student-password: a teacher resets only their own pupil, and the reset works", async ({ request }) => {
  expect((await fn(request, "reset-student-password", as(users.teacherB), { student_id: users.pupilA.id })).status(), "another teacher's pupil").toBe(403);
  expect((await fn(request, "reset-student-password", as(users.pupilA), { student_id: users.pupilA.id })).status(), "a pupil").toBe(403);
  expect((await fn(request, "reset-student-password", as(users.teacherA), { student_id: users.teacherB.id })).status(), "not a pupil").toBe(403);
  expect((await fn(request, "reset-student-password", as(users.teacherA), {})).status()).toBe(400);
  expect((await rawFn(request, "reset-student-password", as(users.teacherA), "{not json")).status()).toBe(400);
  expect((await profileOf(request, users.pupilA.id)).must_reset_password, "refusals change nothing").toBe(false);

  const ok = await fn(request, "reset-student-password", as(users.teacherA), { student_id: users.pupilA.id });
  expect(ok.status()).toBe(200);
  const result = await ok.json();
  expect(result.success).toBe(true);
  expect(typeof result.temporary_password === "string" && result.temporary_password.length === 10, "a 10-character temporary password").toBe(true);
  const login = await request.post(`${SUPA}/auth/v1/token?grant_type=password`, {
    headers: { apikey: ANON }, data: { email: users.pupilA.email, password: result.temporary_password },
  });
  expect(login.status(), "the temporary password signs the pupil in").toBe(200);
  expect((await profileOf(request, users.pupilA.id)).must_reset_password).toBe(true);
  const audit = await rows(request, `teacher_password_resets?select=teacher_id&student_id=eq.${users.pupilA.id}`);
  expect(audit).toEqual([{ teacher_id: users.teacherA.id }]);
});

// ---- keys: new keys only, never a legacy one ---------------------------------------------------
test("keys: the strict functions resolved the new keys, and no function in this run used a legacy key", async () => {
  const runnerTemp = process.env.RUNNER_TEMP;
  if (!runnerTemp) {
    // In CI the evidence is mandatory: a missing log is a failure, never a skip.
    if (process.env.CI) throw new Error("CI without RUNNER_TEMP: the key evidence cannot be read");
    test.skip(true, "outside CI there is no functions log ($RUNNER_TEMP/functions.log)");
  }
  const logPath = join(runnerTemp, "functions.log");
  expect(existsSync(logPath), "the isolated workflow writes the functions log").toBe(true);
  let log = "";
  for (let i = 0; i < 20; i++) {
    log = readFileSync(logPath, "utf8");
    if (log.includes("[supabase-keys-strict] source=secret-keys") && log.includes("[supabase-keys-strict] source=publishable-keys")) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  expect(log, "a strict function resolved SUPABASE_SECRET_KEYS").toContain("[supabase-keys-strict] source=secret-keys");
  expect(log, "a strict function resolved SUPABASE_PUBLISHABLE_KEYS").toContain("[supabase-keys-strict] source=publishable-keys");
  expect(/source=legacy-/.test(log), "no function may have resolved a legacy key").toBe(false);
});
