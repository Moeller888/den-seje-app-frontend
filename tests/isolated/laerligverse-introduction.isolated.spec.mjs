// PR #664 (owner GO 2026-11-15): the INTRODUCTION CHAIN on the REAL backend of the isolated stack (D-110) — local Auth,
// this commit's Edge Functions (get-next-question, introduction-progress, process-event) and PostgreSQL with the
// replay profile "introduction" (K1 → L3/L5 → K9 → introductions, none applied in production). The workflow serves
// the functions with LAERLIGVERSE_INTRODUCTION=on and LAERLIGVERSE_PRESENTED=on in that lane ONLY — and, since workflow
// step 2 (owner GO 2026-12-01), LAERLIGVERSE_COURSE_PARKING=on (F8, D-384): the lane's schema replays its migration
// 20261124160000. G3 and G6 below therefore assert F8's behaviour; D-383's behaviour with the switch off is proven in
// tests/unit/gnq-course-parking.test.mjs and laerligverse-rollback-matrix-migrations-run (scenario 5).
//
// RUNS ONLY in the introduction lane (REPLAY_PROFILE=introduction, chromium); everywhere else it is skipped with that
// reason — and in that lane tests/isolated/require-complete-run.mjs fails the job if a single test did not run.
//
// The DATABASE is the oracle, never the screen: every step reads introduction_rounds, question_instances,
// question_attempts and student_progress directly with the service key.
//
// THREE FACTS KEPT APART: "shown" (introduction_rounds.presented_at) ≠ "worked" (a question_attempts row) ≠
// "mastered" (what the approved rules derive from answers). The introduction pays nothing and is not evidence.
//
// HONEST LIMIT: the Lærligverse host and game have no SERVER introduction view yet (the archive prototype shows its own
// local intro cards; the bridge has no introduction message). So this is a BROWSER-BASED INTEGRATION / API TEST: the
// pupil signs in through the real login page in the browser, and the test then makes the requests a host will make, over
// HTTP with that sign-in's own session token. It does not test what the pupil sees. Rendering a server introduction
// inside the host is a separate frontend step (F11-B: laerligverse-intro-visible.isolated.spec.mjs). Calls made with
// fetch from inside the login page failed in this lane with "Failed to fetch" (runs 43709089926 and 43711249866).
// F11-A (run 43878328954) established the cause: the TEST's documents — a route.fulfill() stub without a network
// address, then route.abort()'s Chromium error page — tripped Chromium's Local Network Access; not the product.
import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { assertIsolated, SYNTHETIC_EMAIL_DOMAIN } from "./isolation-guard.mjs";

assertIsolated(process.env);

const LANE = process.env.REPLAY_PROFILE === "introduction";
const BASE = process.env.ISOLATED_BASE_URL.replace(/\/+$/, "");
const SUPA = process.env.ISOLATED_SUPABASE_URL.replace(/\/+$/, "");
const ANON = process.env.ISOLATED_SUPABASE_ANON_KEY;
const SERVICE = process.env.ISOLATED_SUPABASE_SERVICE_KEY;
const RUN = (process.env.GITHUB_RUN_ID || "local") + "-" + (process.env.GITHUB_RUN_ATTEMPT || "1");
const svc = { apikey: SERVICE, authorization: `Bearer ${SERVICE}` };
const json = { "content-type": "application/json" };
const INTRO = JSON.parse(readFileSync(new URL("./fixtures/kildekritik-introduction.json", import.meta.url), "utf8"));
const ITEMS = JSON.parse(readFileSync(new URL("./fixtures/kildekritik-questions.json", import.meta.url), "utf8"));
// A SEPARATE test objective: the other isolated specs use the fixture's objective in a sequence and must never meet
// an introduction there. The content is the approved fixture verbatim.
const OBJECTIVE = `${INTRO.learning_objective}_intro_e2e`;
// The reviewed guided-practice item, under this objective. questions has a unique index on the question text, and
// the fixture's own row exists under the fixture's objective, so this copy carries a visibly marked test text.
const SOURCE = ITEMS.find((r) => r.learning_step === "guided_practice");
const PRACTICE = { ...SOURCE, content: { ...SOURCE.content, question: `${SOURCE.content.question} (introduktionsforløb, testkopi)` } };

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) => {
  test.skip(!LANE, "runs only in the isolated introduction lane (REPLAY_PROFILE=introduction); require-complete-run.mjs fails that lane if it does not run");
  test.skip(testInfo.project.name !== "chromium", "backend chain: once per run");
});

test.beforeAll(async ({ request }) => {
  if (!LANE) return;
  // Fail loud if the lane lacks the schema it claims (the workflow checks it too).
  for (const table of ["introduction_rounds", "learning_introductions", "question_hint_requests"]) {
    const r = await request.get(`${SUPA}/rest/v1/${table}?select=*&limit=0`, { headers: svc });
    expect(r.status(), `${table} must exist in the introduction lane: ${await r.text()}`).toBe(200);
  }
  const k9 = await request.get(`${SUPA}/rest/v1/question_instances?select=presented_at&limit=0`, { headers: svc });
  expect(k9.status(), "K9's presented_at must exist").toBe(200);
  const have = await (await request.get(`${SUPA}/rest/v1/learning_introductions?select=id&learning_objective=eq.${OBJECTIVE}`, { headers: svc })).json();
  if (have.length === 0) {
    const ins = await request.post(`${SUPA}/rest/v1/learning_introductions`, {
      headers: { ...svc, ...json, prefer: "return=minimal" }, data: { learning_objective: OBJECTIVE, content: INTRO.content },
    });
    expect(ins.status(), await ins.text()).toBe(201);
  }
  const q = await (await request.get(`${SUPA}/rest/v1/questions?select=id&learning_objective=eq.${OBJECTIVE}`, { headers: svc })).json();
  if (q.length === 0) {
    const ins = await request.post(`${SUPA}/rest/v1/questions`, {
      headers: { ...svc, ...json, prefer: "return=minimal" },
      data: [{
        type: "mc_single", content: PRACTICE.content, difficulty: 500, is_active: true, question_type: "auto",
        learning_objective: OBJECTIVE, answer_format: "mc", answer_type: "short",
        metadata: { domain: OBJECTIVE, concepts: ["kildekritik"], cognitive_skill: "analysis", synthetic: true, fixture: "PR-664", learning_step: "guided_practice" },
        target_grade: 8, difficulty_band: 3,
      }],
    });
    expect(ins.status(), await ins.text()).toBe(201);
  }
});

async function makePupil(request, label, domains = [OBJECTIVE]) {
  const tag = `${label}-${RUN}`.replace(/[^A-Za-z0-9-]/g, "");
  const email = `intro-${tag}@${SYNTHETIC_EMAIL_DOMAIN}`;
  const password = createHash("sha256").update(`isolated-intro:${tag}`).digest("base64url");
  const created = await request.post(`${SUPA}/auth/v1/admin/users`, { headers: svc, data: { email, password, email_confirm: true } });
  expect(created.status()).toBe(200);
  const id = (await created.json()).id;
  const profile = await request.post(`${SUPA}/rest/v1/profiles`, {
    headers: { ...svc, ...json, prefer: "return=minimal" },
    data: { id, role: "student", full_name: `Syntetisk introduktionselev ${label}`, selected_grade: 8, active_domains: domains, equipped_slots: {}, active_theme: "default" },
  });
  expect(profile.status(), await profile.text()).toBe(201);
  // A known, non-default progression state, so "unchanged" is a real comparison.
  const progress = await request.post(`${SUPA}/rest/v1/student_progress`, {
    headers: { ...svc, ...json, prefer: "resolution=merge-duplicates,return=minimal" },
    data: { student_id: id, xp: 100, coins: 50, mastery_level: 3, current_streak: 2, longest_streak: 5 },
  });
  expect(progress.status(), await progress.text()).toBeLessThan(300);
  return { id, email, password };
}
async function signIn(request, p) {
  const r = await request.post(`${SUPA}/auth/v1/token?grant_type=password`, { headers: { apikey: ANON }, data: { email: p.email, password: p.password } });
  expect(r.status()).toBe(200);
  return (await r.json()).access_token;
}
/** Sign in through the REAL login page; the page after login is not loaded (no app code runs for this pupil). */
async function browserSignIn(page, p) {
  // The navigation login.js starts after sign-in is ABORTED, so the pupil stays on the real login.html of the local
  // build (served from 127.0.0.1). A page fulfilled by the test instead has no network address, and Chromium then
  // refuses its requests to the loopback stack (local network access): run 43709089926, "Failed to fetch".
  let redirected;
  const redirect = new Promise((resolve) => { redirected = resolve; });
  await page.route(/\/(hub|index|teacher|admin|reset-password)\.html/, (route) => {
    redirected(route.request().url());
    return route.abort();
  });
  await page.goto(`${BASE}/login.html`, { waitUntil: "domcontentloaded" });
  const auth = page.waitForResponse((r) => r.url().startsWith(`${SUPA}/auth/v1/token`) && r.request().method() === "POST");
  await page.fill("#email", p.email);
  await page.fill("#password", p.password);
  await page.locator("#loginBtn").click();
  const res = await auth;
  expect(res.status(), "sign-in must be answered by the LOCAL Auth").toBe(200);
  const token = (await res.json()).access_token;
  expect(typeof token).toBe("string");
  // login.js sends a pupil to the Hub; that navigation is aborted above, so no app code runs for this pupil.
  expect(await redirect, "a pupil is sent to the Hub").toMatch(/\/hub\.html/);
  expect(new URL(page.url()).pathname).toMatch(/\/login\.html$/);
  return token;
}
const post = async (request, token, fn, body, headers = {}) => {
  const r = await request.post(`${SUPA}/functions/v1/${fn}`, { headers: { apikey: ANON, authorization: `Bearer ${token}`, ...json, ...headers }, data: body });
  return { status: r.status(), body: await r.json().catch(() => null) };
};
// F12-B: a host that shows introductions sends `introduction_capability: 1` (laerlig-service.ts INTRODUCTION_CAPABILITY);
// the chain below is that host. `bare` is the same request WITHOUT it (an older host, or one without introductions).
const next = (token, extra = {}) => ({ subject: "historie", learning_objective: OBJECTIVE, sequence: true, introduction_capability: 1, ...extra });
const bare = (extra = {}) => ({ subject: "historie", learning_objective: OBJECTIVE, sequence: true, ...extra });

const rows = async (request, path) => {
  const r = await request.get(`${SUPA}/rest/v1/${path}`, { headers: svc });
  const text = await r.text();
  expect(r.status(), `${path}: ${text}`).toBe(200);
  return JSON.parse(text);
};
const rounds = (request, p) => rows(request, `introduction_rounds?select=id,introduction_id,served_at,presented_at,presented_request_id,completed_at,completion_request_id&student_id=eq.${p.id}`);
const instances = (request, p) => rows(request, `question_instances?select=id,answered,repeat_count,presented_at&student_id=eq.${p.id}&order=created_at`);
const attempts = (request, p) => rows(request, `question_attempts?select=question_instance_id,attempt_no,status,xp_awarded,coins_awarded,mode&student_id=eq.${p.id}&order=created_at`);
/** Everything a reward, mastery or level could move — read straight from the database. */
async function rewardState(request, p) {
  return {
    progress: await rows(request, `student_progress?select=*&student_id=eq.${p.id}`),
    subject: await rows(request, `student_subject_level?select=*&student_id=eq.${p.id}`),
    folds: await rows(request, `student_level_fold_log?select=*&student_id=eq.${p.id}`),
    attempts: await attempts(request, p),
    events: await rows(request, `student_events?select=*&student_id=eq.${p.id}`),
  };
}

test("the chain: browser sign-in → introduction served → 'shown' registered once (replay, new id) → completed → first guided-practice task; no reward until an answer", async ({ page, request }) => {
  const p = await makePupil(request, "chain");
  const token = await browserSignIn(page, p);
  const start = await rewardState(request, p);
  const unchanged = async (label) => expect(await rewardState(request, p), `${label}: no XP, coins, mastery, level, attempt or event`).toEqual(start);

  // 1. The server serves the introduction (no task exists yet), with the approved content and no answer key.
  const intro = await post(request, token, "get-next-question", next());
  expect(intro.status, JSON.stringify(intro.body)).toBe(200);
  expect(intro.body).toMatchObject({ step: "introduction", learning_objective: OBJECTIVE, learning_step: "introduction" });
  expect(intro.body.content).toEqual(INTRO.content);
  expect(JSON.stringify(intro.body)).not.toMatch(/"(correct|correct_answer|accepted_answers|options|hints|review_text)"/);
  const roundId = intro.body.introduction_round_id;
  let rs = await rounds(request, p);
  expect(rs).toHaveLength(1);
  expect(rs[0]).toMatchObject({ id: roundId, presented_at: null, completed_at: null });
  expect(await instances(request, p), "an introduction is not a task round").toEqual([]);
  await unchanged("served");

  // 2. A refresh, and a pupil who asks straight for the task: the SAME introduction again, still no task.
  const again = await post(request, token, "get-next-question", next({ learning_step: "guided_practice" }));
  expect(again.body).toMatchObject({ step: "introduction", introduction_round_id: roundId });
  expect(await instances(request, p)).toEqual([]);
  expect(await rounds(request, p)).toHaveLength(1);

  // 3. "Shown" is reported and registered once, in server time.
  const rid = randomUUID();
  const shown = await post(request, token, "introduction-progress", { action: "presented", round_id: roundId, request_id: rid });
  expect(shown.status, JSON.stringify(shown.body)).toBe(200);
  expect(shown.body.outcome).toBe("recorded");
  rs = await rounds(request, p);
  expect(rs[0].presented_request_id).toBe(rid);
  const presentedAt = rs[0].presented_at;
  expect(Date.parse(presentedAt)).toBeGreaterThanOrEqual(Date.parse(rs[0].served_at));
  await unchanged("shown");
  // 4. The SAME report again (a retry after a lost reply): the original time; a NEW id: the time never moves.
  const replay = await post(request, token, "introduction-progress", { action: "presented", round_id: roundId, request_id: rid });
  expect(replay).toEqual({ status: 200, body: { outcome: "replay", at: shown.body.at } });
  const otherId = await post(request, token, "introduction-progress", { action: "presented", round_id: roundId, request_id: randomUUID() });
  expect(otherId).toEqual({ status: 200, body: { outcome: "already_recorded", at: shown.body.at } });
  rs = await rounds(request, p);
  expect(rs).toHaveLength(1);
  expect([rs[0].presented_at, rs[0].presented_request_id]).toEqual([presentedAt, rid]);
  // Shown is not completed: the sequence still serves the introduction.
  expect((await post(request, token, "get-next-question", next())).body.step).toBe("introduction");
  await unchanged("shown again");

  // 5. Completed (and its retry): the sequence may move on — still nothing paid.
  const cid = randomUUID();
  const done = await post(request, token, "introduction-progress", { action: "completed", round_id: roundId, request_id: cid });
  expect(done.status).toBe(200);
  expect(done.body.outcome).toBe("recorded");
  expect(await post(request, token, "introduction-progress", { action: "completed", round_id: roundId, request_id: cid }))
    .toEqual({ status: 200, body: { outcome: "replay", at: done.body.at } });
  rs = await rounds(request, p);
  expect(rs[0].completion_request_id).toBe(cid);
  expect(rs[0].presented_at, "completing never moves the 'shown' time").toBe(presentedAt);
  await unchanged("completed");

  // 6. The server's next step: the first guided-practice task, in practice mode.
  const task = await post(request, token, "get-next-question", next());
  expect(task.status, JSON.stringify(task.body)).toBe(200);
  expect(task.body).toMatchObject({ learning_objective: OBJECTIVE, learning_step: "guided_practice", mode: "practice" });
  expect(task.body.content.question).toBe(PRACTICE.content.question);
  const inst = await instances(request, p);
  expect(inst).toHaveLength(1);
  expect(inst[0]).toMatchObject({ id: task.body.question_instance_id, answered: false, presented_at: null });
  await unchanged("first task served");
  // The task's own "shown" (K9) is not an answer either.
  const taskShown = await post(request, token, "introduction-progress", { action: "presented", question_instance_id: task.body.question_instance_id, round_no: task.body.round_no });
  expect(taskShown.status, JSON.stringify(taskShown.body)).toBe(200);
  expect(taskShown.body.outcome).toBe("recorded");
  expect((await instances(request, p))[0].answered).toBe(false);
  await unchanged("task shown");

  // 7. Only the ANSWER moves progression, by the existing rules: correct pays the server's reward, once.
  const sub = randomUUID();
  const answer = { question_instance_id: task.body.question_instance_id, answer: PRACTICE.content.correct, question_shown_at: Date.now(), round_no: task.body.round_no, submission_id: sub };
  const graded = await post(request, token, "process-event", answer);
  expect(graded.status, JSON.stringify(graded.body)).toBe(200);
  expect(graded.body).toMatchObject({ outcome: "recorded", status: "correct" });
  const at = await attempts(request, p);
  expect(at).toHaveLength(1);
  // LAERLIGVERSE_SERVED_MODE is off in this lane (as everywhere), so under K1 process-event records its constant
  // mode "quiz_v1" — the documented behaviour (migration 20261109120000, HINTS); the introduction changes nothing here.
  expect(at[0]).toMatchObject({ attempt_no: 1, status: "correct", mode: "quiz_v1" });
  expect(at[0].xp_awarded).toBeGreaterThan(0);
  const after = (await rows(request, `student_progress?select=xp,coins&student_id=eq.${p.id}`))[0];
  expect(after.xp - start.progress[0].xp).toBe(at[0].xp_awarded);
  expect(after.coins - start.progress[0].coins).toBe(at[0].coins_awarded);
  // A replayed answer (a retried request) pays nothing again; a late introduction report changes nothing.
  expect((await post(request, token, "process-event", answer)).body.outcome).toBe("replay");
  expect((await post(request, token, "introduction-progress", { action: "presented", round_id: roundId, request_id: rid })).body.outcome).toBe("replay");
  expect(await attempts(request, p)).toHaveLength(1);
  expect((await rows(request, `student_progress?select=xp,coins&student_id=eq.${p.id}`))[0]).toEqual(after);
  expect((await rounds(request, p))[0].presented_at).toBe(presentedAt);
});

test("refusals: another pupil, no session, bad or manipulated requests, a wrong method — nothing registered, nothing paid", async ({ request }) => {
  const a = await makePupil(request, "owner");
  const b = await makePupil(request, "intruder");
  const ta = await signIn(request, a);
  const tb = await signIn(request, b);
  const intro = await post(request, ta, "get-next-question", next());
  expect(intro.body.step).toBe("introduction");
  const roundId = intro.body.introduction_round_id;
  const startA = await rewardState(request, a);
  const startB = await rewardState(request, b);

  // Another pupil's round looks exactly like a missing one, for both actions.
  for (const action of ["presented", "completed"]) {
    expect(await post(request, tb, "introduction-progress", { action, round_id: roundId, request_id: randomUUID() }))
      .toEqual({ status: 404, body: { outcome: "not_found", error: "Not found" } });
  }
  expect((await post(request, ta, "introduction-progress", { action: "presented", round_id: randomUUID(), request_id: randomUUID() })).status).toBe(404);
  // No session, a forged token, the anon key as a session: 401.
  expect((await post(request, "", "introduction-progress", { action: "presented", round_id: roundId, request_id: randomUUID() })).status).toBe(401);
  expect((await post(request, "forged.session.token", "introduction-progress", { action: "completed", round_id: roundId, request_id: randomUUID() })).status).toBe(401);
  expect((await post(request, ANON, "introduction-progress", { action: "completed", round_id: roundId, request_id: randomUUID() })).status).toBe(401);
  // Malformed and manipulated bodies: 400, and no client-supplied pupil, time or reward is ever used.
  for (const [body, reason] of [
    [{ action: "presented", round_id: "not-a-uuid", request_id: randomUUID() }, "invalid_round_id"],
    [{ action: "presented", round_id: roundId }, "invalid_request_id"],
    [{ action: "graded", round_id: roundId, request_id: randomUUID() }, "invalid_action"],
    [{ action: "presented", question_instance_id: randomUUID(), round_no: 0 }, "invalid_round_no"],
    [[], "invalid_body"],
  ]) {
    const r = await post(request, ta, "introduction-progress", body);
    expect(r, JSON.stringify(body)).toEqual({ status: 400, body: { outcome: "invalid_request", reason, error: "Invalid request" } });
  }
  const forged = await post(request, tb, "introduction-progress", {
    action: "presented", round_id: roundId, request_id: randomUUID(), student_id: a.id, presented_at: "2000-01-01T00:00:00Z", xp: 1000, coins: 1000, mastery_level: 10,
  });
  expect(forged.status, "a body field can never name the pupil: B is still B, and A's round is not B's").toBe(404);
  const r = await request.get(`${SUPA}/functions/v1/introduction-progress`, { headers: { apikey: ANON, authorization: `Bearer ${ta}` } });
  expect(r.status()).toBe(405);
  // The client roles cannot touch the tables directly, not even their own rows.
  for (const [method, path, data] of [["get", `introduction_rounds?select=*&student_id=eq.${a.id}`], ["patch", `introduction_rounds?id=eq.${roundId}`, { completed_at: new Date().toISOString() }],
    ["post", "introduction_rounds", { student_id: a.id }], ["get", "learning_introductions?select=content"]]) {
    const res = await request[method](`${SUPA}/rest/v1/${path}`, { headers: { apikey: ANON, authorization: `Bearer ${ta}`, ...json }, ...(data ? { data } : {}) });
    expect(res.status(), `${method} ${path} as the pupil`).toBeGreaterThanOrEqual(400);
  }
  const rpc = await request.post(`${SUPA}/rest/v1/rpc/complete_introduction`, { headers: { apikey: ANON, authorization: `Bearer ${ta}`, ...json }, data: { p_student_id: a.id, p_round_id: roundId, p_request_id: randomUUID() } });
  expect(rpc.status(), "the pupil cannot call the database function directly").toBeGreaterThanOrEqual(400);

  const rs = await rounds(request, a);
  expect(rs).toHaveLength(1);
  expect(rs[0]).toMatchObject({ presented_at: null, completed_at: null });
  expect(await rounds(request, b)).toEqual([]);
  expect(await rewardState(request, a)).toEqual(startA);
  expect(await rewardState(request, b)).toEqual(startB);
});

test("simultaneous requests and a lost connection: one round, one registration, one task instance; a new session resumes the same task", async ({ request }) => {
  const p = await makePupil(request, "race");
  const token = await signIn(request, p);
  const start = await rewardState(request, p);
  // Two tabs ask at once: one introduction round, the same id for both.
  const served = await Promise.all([0, 1, 2, 3].map(() => post(request, token, "get-next-question", next())));
  for (const s of served) expect(s.body.step, JSON.stringify(s.body)).toBe("introduction");
  expect(new Set(served.map((s) => s.body.introduction_round_id)).size).toBe(1);
  const roundId = served[0].body.introduction_round_id;
  expect(await rounds(request, p)).toHaveLength(1);
  // Five copies of the same "shown" report at once (a client retrying while the first is in flight): one write.
  const rid = randomUUID();
  const shown = await Promise.all([0, 1, 2, 3, 4].map(() => post(request, token, "introduction-progress", { action: "presented", round_id: roundId, request_id: rid })));
  for (const s of shown) expect(s.status).toBe(200);
  expect(shown.filter((s) => s.body.outcome === "recorded")).toHaveLength(1);
  expect(shown.filter((s) => s.body.outcome === "replay")).toHaveLength(4);
  expect(new Set(shown.map((s) => s.body.at)).size).toBe(1);
  // "Completed" from two tabs with different ids at once: exactly one recorded.
  const done = await Promise.all([randomUUID(), randomUUID()].map((id) => post(request, token, "introduction-progress", { action: "completed", round_id: roundId, request_id: id })));
  expect(done.map((d) => d.body.outcome).sort()).toEqual(["already_completed", "recorded"]);
  expect(await rewardState(request, p)).toEqual(start);
  // The first task, asked for by four tabs at once: ONE open instance. The contract for a tab that loses the race for
  // idx_one_open_question is an explicit 409 open_question_exists (get-next-question/objective-target.ts), never a
  // second instance and never "exhausted"; its retry gets the winner's instance.
  const tasks = await Promise.all([0, 1, 2, 3].map(() => post(request, token, "get-next-question", next())));
  const won = tasks.filter((t) => t.status === 200);
  for (const t of tasks) {
    if (t.status === 200) expect(t.body, JSON.stringify(t.body)).toMatchObject({ learning_step: "guided_practice", mode: "practice" });
    else expect(t, JSON.stringify(t)).toEqual({ status: 409, body: { error: "open_question_exists" } });
  }
  expect(won.length, "at least one tab gets the task").toBeGreaterThanOrEqual(1);
  expect(new Set(won.map((t) => t.body.question_instance_id)).size, "every winner got the same instance").toBe(1);
  const retry = await post(request, token, "get-next-question", next());
  expect(retry.status).toBe(200);
  expect(retry.body.question_instance_id, "a losing tab's retry gets the same instance").toBe(won[0].body.question_instance_id);
  expect(await instances(request, p)).toHaveLength(1);
  // The connection is lost; the pupil signs in again (a new session): the same task, the same content, no new
  // introduction and no new instance — the server, not the browser, holds the state.
  const fresh = await signIn(request, p);
  const resumed = await post(request, fresh, "get-next-question", next());
  expect(resumed.body).toMatchObject({ question_instance_id: retry.body.question_instance_id, learning_step: "guided_practice", round_no: retry.body.round_no });
  expect(resumed.body.content).toEqual(retry.body.content);
  expect(await instances(request, p)).toHaveLength(1);
  expect(await rounds(request, p)).toHaveLength(1);
  expect(await rewardState(request, p)).toEqual(start);
});

// ── D-383: course items stay out of the ordinary quiz (real stack; the lane replays 20261120150000) ─────────────────
// One objective of its own (no introduction, no other spec uses it) holds ONE course item (metadata.learning_step) and
// ONE ordinary item. The pupil's teacher filter names only this objective, so the ordinary quiz's pool is exactly these
// two — the situation in which, before D-383, the ordinary quiz served, blocked on and reopened the course item.
// What each step would do WITHOUT D-383 is stated at the step; the unit suites prove the same per route
// (gnq-course-items) and per SQL function (course-items-out-of-ordinary-quiz-migration-run).
const D383 = `${INTRO.learning_objective}_d383`;
const D383_COURSE = { ...SOURCE.content, question: `${SOURCE.content.question} (D-383 kursusopgave, testkopi)` };
const D383_ORDINARY = { ...SOURCE.content, question: `${SOURCE.content.question} (D-383 almindelig opgave, testkopi)` };
const WRONG = SOURCE.content.options.find((o) => o !== SOURCE.content.correct);

/** The D-383 objective's two items, inserted once per stack. */
async function d383Items(request) {
  const have = await rows(request, `questions?select=id,metadata&learning_objective=eq.${D383}`);
  if (have.length === 0) {
    const base = { type: "mc_single", difficulty: 500, is_active: true, question_type: "auto", learning_objective: D383, answer_format: "mc", answer_type: "short", target_grade: 8, difficulty_band: 3 };
    const ins = await request.post(`${SUPA}/rest/v1/questions`, {
      headers: { ...svc, ...json, prefer: "return=minimal" },
      data: [
        { ...base, content: D383_COURSE, metadata: { domain: D383, synthetic: true, fixture: "D-383", learning_step: "guided_practice" } },
        { ...base, content: D383_ORDINARY, metadata: { domain: D383, synthetic: true, fixture: "D-383" } },
      ],
    });
    expect(ins.status(), await ins.text()).toBe(201);
  }
  const qs = await rows(request, `questions?select=id,metadata&learning_objective=eq.${D383}`);
  expect(qs).toHaveLength(2);
  return {
    courseId: qs.find((q) => q.metadata && Object.hasOwn(q.metadata, "learning_step")).id,
    ordinaryId: qs.find((q) => !Object.hasOwn(q.metadata ?? {}, "learning_step")).id,
  };
}
/** A pupil whose teacher filter is the D-383 objective only, with the calls the tests make. */
async function d383Pupil(request, label) {
  const p = await makePupil(request, label, [D383]);
  return d383Calls(request, p, await signIn(request, p));
}
/** The calls the D-383 tests make for pupil p with session token `token` (an API sign-in or the browser's own). */
function d383Calls(request, p, token) {
  return {
    p, token,
    byInstance: async () => rows(request, `question_instances?select=id,question_id,answered,repeat_count,user_answer&student_id=eq.${p.id}&order=created_at`),
    answer: async (served, text) => {
      const r = await post(request, token, "process-event", { question_instance_id: served.question_instance_id, answer: text, question_shown_at: Date.now(), round_no: served.round_no, submission_id: randomUUID() });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.outcome).toBe("recorded");
      return r.body;
    },
    ordinary: (subject = "historie") => post(request, token, "get-next-question", { subject }),
    course: (extra = {}) => post(request, token, "get-next-question", { subject: "historie", learning_objective: D383, sequence: true, introduction_capability: 1, ...extra }),
  };
}

test("D-383: the ordinary quiz serves the ordinary item, repeats past an unserved course item, and never reopens a course round; only the sequence serves the course item", async ({ request }) => {
  const { courseId, ordinaryId } = await d383Items(request);
  const { token, byInstance, answer, ordinary } = await d383Pupil(request, "d383");

  // 1. Ordinary request: the ordinary item, never the course item (before D-383: whichever came first).
  const first = await ordinary();
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body.content.question).toBe(D383_ORDINARY.question);
  let inst = await byInstance();
  expect(inst).toHaveLength(1);
  expect(inst[0].question_id).toBe(ordinaryId);
  expect((await answer(first.body, SOURCE.content.correct)).status).toBe("correct");

  // 2. Only the course item is unserved: the ordinary quiz repeats the ordinary item (before D-383: the unserved
  //    course item was "still to serve", so the repeat guard answered no_questions while the TS filter refused it).
  const second = await ordinary();
  expect(second.status, JSON.stringify(second.body)).toBe(200);
  expect(second.body.question_instance_id, "a repeat of the ordinary round").toBe(first.body.question_instance_id);
  expect(second.body.content.question).toBe(D383_ORDINARY.question);
  inst = await byInstance();
  expect(inst).toHaveLength(1);
  expect(inst[0]).toMatchObject({ question_id: ordinaryId, answered: false, repeat_count: 1 });
  await answer(second.body, SOURCE.content.correct);

  // 3. A targeted request WITHOUT the server sequence does not get the course item (before: it did) — 403, nothing
  //    created. Inside the sequence (as the host sends it) the course item of the server's step is served. Answered WRONG.
  const bypass = await post(request, token, "get-next-question", { subject: "historie", learning_objective: D383 });
  expect(bypass.status, JSON.stringify(bypass.body)).toBe(403);
  expect(bypass.body).toEqual({ error: "course_requires_sequence" });
  expect(await byInstance()).toHaveLength(1);
  const course = await post(request, token, "get-next-question", { subject: "historie", learning_objective: D383, sequence: true, introduction_capability: 1 });
  expect(course.status, JSON.stringify(course.body)).toBe(200);
  expect(course.body).toMatchObject({ learning_objective: D383, learning_step: "guided_practice" });
  expect(course.body.content.question).toBe(D383_COURSE.question);
  expect((await answer(course.body, WRONG)).status).toBe("incorrect");
  inst = await byInstance();
  expect(inst).toHaveLength(2);
  const courseRound = inst.find((i) => i.question_id === courseId);
  expect(courseRound).toMatchObject({ answered: true, repeat_count: 0 });

  // 4. Nothing unserved: the ordinary repeat reopens the ORDINARY round (before D-383: the course round — a wrong
  //    answer sorts first). The course round is untouched.
  const third = await ordinary();
  expect(third.status, JSON.stringify(third.body)).toBe(200);
  expect(third.body.question_instance_id).toBe(first.body.question_instance_id);
  expect(third.body.content.question).toBe(D383_ORDINARY.question);
  inst = await byInstance();
  expect(inst.find((i) => i.question_id === ordinaryId)).toMatchObject({ answered: false, repeat_count: 2 });
  expect(inst.find((i) => i.question_id === courseId)).toEqual(courseRound);
});

// ── D-383 G3 with F8 (D-384): the whole journey of a pupil who leaves a course in the middle of a task ─────────────
// This lane serves the functions with LAERLIGVERSE_COURSE_PARKING=on (isolated-e2e.yml, the introduction lane only;
// pinned by tests/unit/replay-test-profiles.test.mjs), so leaving the course PARKS the open course round instead of
// D-383's "course_round_open". THE BEHAVIOUR WITH THE SWITCH OFF (D-383: the ordinary quiz answers course_round_open
// in every subject, the round untouched, the course resumes it) is proven where every Edge version meets every database
// state: tests/unit/gnq-course-parking.test.mjs ("parking OFF — exactly D-383", every route) and
// laerligverse-rollback-matrix-migrations-run scenario 5 (flags off: course_round_open, real PostgreSQL 17 in CI).
//
// FRONTEND, EDGE AND DATABASE. The pupil signs in on the real login page and does the ORDINARY quiz in the real quiz
// page (index.html + app.js): the page's own get-next-question call is the one that parks the course round, and the
// pupil answers by clicking the option. The COURSE side is the host's requests, made over HTTP with that browser
// sign-in's session token (the host has no view of a D-383 course item; see the HONEST LIMIT at the top). The database
// is the oracle at every step. The quiz page's NEXT request (it moves on 2.5 s after an answer) is aborted in the
// browser, as when the pupil closes the tab: otherwise it would open a new ordinary round before the pupil is back in
// the course, and the resume would rightly answer other_active.
const F8_COLUMNS = ["parked_at", "parked_objective", "next_review_at", "activation_no"];
const withoutF8 = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !F8_COLUMNS.includes(k)));
test("D-383 G3 + F8 (D-384): leaving the course parks the SAME round; the ordinary quiz in the real page goes on; back in the course the round resumes with its progress and hints, a stale answer is refused, a valid one counts once", async ({ page, request }) => {
  const { courseId, ordinaryId } = await d383Items(request);
  const p = await makePupil(request, "d384-journey", [D383]);
  const token = await browserSignIn(page, p);
  const { byInstance, course } = d383Calls(request, p, token);
  const fullRow = async (id) => {
    const r = await rows(request, `question_instances?select=*&id=eq.${id}&student_id=eq.${p.id}`);
    expect(r, `instance ${id}`).toHaveLength(1);
    return r[0];
  };
  const hintsOf = (id) => rows(request, `question_hint_requests?select=*&question_instance_id=eq.${id}&order=hint_level`);
  const answerBody = (served, text, extra = {}) => ({ question_instance_id: served.question_instance_id, answer: text, question_shown_at: Date.now(), round_no: served.round_no, submission_id: randomUUID(), ...extra });

  // 1. The pupil starts a course round (the server's first step) in the course.
  const start = await rewardState(request, p);
  const opened = await course();
  expect(opened.status, JSON.stringify(opened.body)).toBe(200);
  expect(opened.body).toMatchObject({ learning_objective: D383, learning_step: "guided_practice" });
  expect(opened.body.content.question).toBe(D383_COURSE.question);
  const roundId = opened.body.question_instance_id;

  // 2. Its identity, progress and state, as the database holds them: one hint level asked for through the server's
  //    own hint function (request_question_hint, service role, the call request-hint makes), and the full row.
  const hint = await request.post(`${SUPA}/rest/v1/rpc/request_question_hint`, {
    headers: { ...svc, ...json },
    data: { p_student_id: p.id, p_question_instance_id: roundId, p_round_no: opened.body.round_no, p_level: 1, p_request_id: randomUUID() },
  });
  expect(hint.status(), await hint.text()).toBe(200);
  expect((await hint.json()).outcome).toBe("recorded");
  const hints = await hintsOf(roundId);
  expect(hints).toHaveLength(1);
  const before = await fullRow(roundId);
  expect(before).toMatchObject({ question_id: courseId, answered: false, repeat_count: 0, user_answer: null, parked_at: null, parked_objective: null, activation_no: 0 });
  expect(await byInstance()).toHaveLength(1);

  // 3. The pupil leaves the course and opens the ordinary quiz in the real page. Only the page's FIRST
  //    get-next-question reaches the server (see above); the CORS preflight always passes.
  await page.unrouteAll({ behavior: "wait" }); // browserSignIn held the pupil on login.html; the quiz page may load now
  let inFlight = 0; // the page's requests to the local stack that have not finished yet
  page.on("request", (r) => { if (r.url().startsWith(SUPA)) inFlight += 1; });
  for (const ev of ["requestfinished", "requestfailed"]) page.on(ev, (r) => { if (r.url().startsWith(SUPA)) inFlight -= 1; });
  let served = 0;
  await page.route(`${SUPA}/functions/v1/get-next-question`, (route) => {
    if (route.request().method() !== "POST") return route.continue();
    served += 1;
    return served === 1 ? route.continue() : route.abort();
  });
  const firstQuestion = page.waitForResponse((r) => r.url() === `${SUPA}/functions/v1/get-next-question` && r.request().method() === "POST");
  await page.goto(`${BASE}/index.html`, { waitUntil: "domcontentloaded" });
  // A new pupil is offered the avatar choice first; "Vælg senere" writes nothing (app.js, Section 152C).
  const later = page.locator("#identity-later-btn");
  const ready = page.locator('#question[data-state="ready"]');
  await expect(later.or(ready)).toBeVisible({ timeout: 15_000 });
  if (await later.isVisible()) await later.click();
  await expect(ready).toBeVisible({ timeout: 15_000 });
  const pageQuestion = await (await firstQuestion).json();

  // 4. An ORDINARY task — not the course task — on the screen and in the response.
  await expect(page.locator("#question")).toContainText(D383_ORDINARY.question);
  expect(pageQuestion.content.question).toBe(D383_ORDINARY.question);
  expect(pageQuestion.question_instance_id).not.toBe(roundId);
  const ordinaryRow = await fullRow(pageQuestion.question_instance_id);
  expect(ordinaryRow).toMatchObject({ question_id: ordinaryId, answered: false, parked_at: null });

  // 5. The course round is PARKED: the same row, unanswered, nothing else changed.
  const parked = await fullRow(roundId);
  expect(parked).toMatchObject({ id: roundId, answered: false, parked_objective: D383, next_review_at: "infinity", activation_no: 0 });
  expect(parked.parked_at, "parked_at is set").not.toBeNull();
  expect(withoutF8(parked), "the parked round keeps everything it was served with").toEqual(withoutF8(before));
  expect(await hintsOf(roundId)).toEqual(hints);
  expect(await byInstance()).toHaveLength(2);
  //    The course tab is still open: its answer to the PARKED round is refused, nothing written or paid.
  const whileParked = await post(request, token, "process-event", answerBody(opened.body, SOURCE.content.correct));
  expect(whileParked, "an answer to a parked round").toEqual({ status: 409, body: { outcome: "round_parked", error: "Round parked" } });
  expect(await fullRow(roundId)).toEqual(parked);
  expect(await rewardState(request, p), "nothing paid for the parked round").toEqual(start);

  // 6. The pupil answers the ordinary task in the page (the right option).
  const graded = page.waitForResponse((r) => r.url() === `${SUPA}/functions/v1/process-event` && r.request().method() === "POST");
  // app.js reads the pupil's progress after a graded answer, AFTER sending its fire-and-forget achievement calls.
  const progressRead = page.waitForResponse((r) => r.url().startsWith(`${SUPA}/rest/v1/student_progress`) && r.request().method() === "GET");
  await page.locator("#options").getByRole("button", { name: SOURCE.content.correct, exact: true }).click();
  expect((await graded).status(), "the page's answer is graded").toBe(200);
  await progressRead;
  // Every request the page has sent has finished, so the state read below is final; then the pupil closes the tab.
  await expect.poll(() => inFlight, { message: "the quiz page's requests to the stack have finished" }).toBe(0);
  await page.close();
  expect(await fullRow(pageQuestion.question_instance_id)).toMatchObject({ answered: true });
  const afterOrdinary = await rewardState(request, p);
  expect(afterOrdinary.progress[0].xp, "the ordinary answer is paid by the existing rules").toBeGreaterThan(start.progress[0].xp);
  expect(await fullRow(roundId), "the parked round is untouched by the ordinary answer").toEqual(parked);

  // 7–9. Back in the course: the ORIGINAL round resumes — the same id, round number, step and content, its hints and
  //      every column it was served with — as a new ACTIVATION (activation_no 0 → 1, D-384).
  const resumed = await course();
  expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
  expect(resumed.body).toMatchObject({ question_instance_id: roundId, round_no: opened.body.round_no, learning_objective: D383, learning_step: "guided_practice", activation_no: 1 });
  expect(resumed.body.content).toEqual(opened.body.content);
  const active = await fullRow(roundId);
  expect(active).toMatchObject({ answered: false, parked_at: null, parked_objective: null, activation_no: 1 });
  expect(active.next_review_at).not.toBe("infinity");
  expect(withoutF8(active), "progress, presentation and snapshot kept").toEqual(withoutF8(before));
  expect(await hintsOf(roundId), "the hint asked for before leaving is still the round's").toEqual(hints);
  expect(await byInstance()).toHaveLength(2);
  expect(await rewardState(request, p), "leaving and resuming pays nothing").toEqual(afterOrdinary);

  // 10. A STALE answer — from the tab that showed the round before it was parked (no activation, or activation 0) —
  //     is refused before any answer function runs: no answer, no progress, no XP, no reward.
  for (const stale of [{}, { activation_no: 0 }]) {
    const r = await post(request, token, "process-event", answerBody(opened.body, SOURCE.content.correct, stale));
    expect(r, `stale ${JSON.stringify(stale)}`).toEqual({ status: 409, body: { outcome: "stale_activation", error: "Stale activation" } });
  }
  expect(await fullRow(roundId), "a stale answer changes nothing").toEqual(active);
  expect(await rewardState(request, p), "a stale answer pays nothing").toEqual(afterOrdinary);

  // 11. A valid answer in the current activation is recorded — once. Sending it again changes nothing.
  const validBody = answerBody(resumed.body, SOURCE.content.correct, { activation_no: 1 });
  const valid = await post(request, token, "process-event", validBody);
  expect(valid.status, JSON.stringify(valid.body)).toBe(200);
  expect(valid.body).toMatchObject({ outcome: "recorded", status: "correct" });
  const answered = await fullRow(roundId);
  expect(answered).toMatchObject({ answered: true, parked_at: null, activation_no: 1 });
  const paidOnce = await rewardState(request, p);
  expect(paidOnce, "the course answer is recorded and paid by the existing rules (as in the F12-B test)").not.toEqual(afterOrdinary);
  const again = await post(request, token, "process-event", validBody);
  expect(again.status, `the same answer again: ${JSON.stringify(again.body)}`).toBeLessThan(500);
  expect(await fullRow(roundId), "the same answer again changes nothing").toEqual(answered);
  expect(await rewardState(request, p), "the same answer again pays nothing").toEqual(paidOnce);
  expect(await byInstance()).toHaveLength(2);
});

// G5 uses an objective with ONLY course items (guided practice and transfer): a targeted request without the sequence
// then has nothing it may serve. (With an ordinary item in the objective it legitimately gets that one, D-329 — the
// first CI run on 4c18c63b showed exactly that with the D-383 objective; the refusal there is proven in step 3 of the
// D-383 test, once the ordinary item is used up.)
const G5_OBJ = `${INTRO.learning_objective}_d383_course_only`;
test("D-383 G5: skipping ahead by API is refused — no sequence, a false sequence, a later step or a manipulated objective: no instance, no reward", async ({ request }) => {
  const have = await rows(request, `questions?select=id&learning_objective=eq.${G5_OBJ}`);
  if (have.length === 0) {
    const base = { type: "mc_single", difficulty: 500, is_active: true, question_type: "auto", learning_objective: G5_OBJ, answer_format: "mc", answer_type: "short", target_grade: 8, difficulty_band: 3 };
    const ins = await request.post(`${SUPA}/rest/v1/questions`, {
      headers: { ...svc, ...json, prefer: "return=minimal" },
      data: ["guided_practice", "transfer"].map((step) => ({ ...base, content: { ...SOURCE.content, question: `${SOURCE.content.question} (D-383 G5 ${step}, testkopi)` }, metadata: { domain: G5_OBJ, synthetic: true, fixture: "D-383-G5", learning_step: step } })),
    });
    expect(ins.status(), await ins.text()).toBe(201);
  }
  const p = await makePupil(request, "d383-skip", [G5_OBJ]);
  const token = await signIn(request, p);
  const byInstance = async () => rows(request, `question_instances?select=id&student_id=eq.${p.id}`);
  const start = await rewardState(request, p);
  const ask = (data) => post(request, token, "get-next-question", { subject: "historie", ...data });
  const refusals = [
    [{ learning_objective: G5_OBJ }, 403, { error: "course_requires_sequence" }],
    [{ learning_objective: G5_OBJ, sequence: false }, 403, { error: "course_requires_sequence" }],
    [{ learning_objective: G5_OBJ, sequence: "true" }, 403, { error: "course_requires_sequence" }],
    [{ learning_objective: G5_OBJ, learning_step: "transfer" }, 403, { error: "course_requires_sequence" }],
    [{ learning_objective: G5_OBJ, sequence: true, introduction_capability: 1, learning_step: "transfer" }, 409, { error: "learning_step_not_current" }],
    [{ learning_objective: G5_OBJ, sequence: true, introduction_capability: 1, learning_step: "revisit" }, 409, { error: "learning_step_not_current" }],
    [{ learning_objective: G5_OBJ, sequence: true, introduction_capability: 2 }, 400, { error: "invalid_introduction_capability" }],
    [{ learning_objective: OBJECTIVE, sequence: true, introduction_capability: 1 }, 403, { error: "learning_objective_not_allowed" }],
  ];
  for (const [data, status, body] of refusals) {
    const r = await ask(data);
    expect(r.status, `${JSON.stringify(data)}: ${JSON.stringify(r.body)}`).toBe(status);
    expect(r.body).toEqual(body);
  }
  expect(await byInstance(), "no instance").toEqual([]);
  expect(await rewardState(request, p), "no reward").toEqual(start);
  // The legitimate request still works: the server's first step, and its item.
  const ok = await ask({ learning_objective: G5_OBJ, sequence: true, introduction_capability: 1 });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  expect(ok.body.learning_step).toBe("guided_practice");
  expect(ok.body.content.question).toContain("G5 guided_practice");
});

// G6 (two tabs). Note, a finding outside D-383 that the first CI runs showed: an ORDINARY open round in a domain outside
// the history domains (here the D-383 objective; in production D-362's pilot_* domains) is released by the next
// ordinary request (D-316's subject-switch release) and the same question is served again as a NEW instance — no answer
// is lost, but the instance id changes. G6 therefore asserts what D-383 promises: one open round, nothing paid, and an
// open COURSE round is never lost or replaced, whatever the tabs ask at the same time.
// With F8 (this lane: LAERLIGVERSE_COURSE_PARKING=on) an ordinary tab PARKS the open course round and goes on with an
// ordinary task, and a course tab resumes it when no other round is active — so which tab wins a wave is a race, and
// the test asserts what holds whatever the order: at most one ACTIVE open round (idx_one_open_question, now "active"),
// at most one parked round of the course, the course round is never lost, replaced or answered, an ordinary tab is
// never handed the course task, a course tab that is handed it gets the SAME instance, and nothing is paid. With the
// switch OFF (every ordinary tab: course_round_open; every course tab: the same round) see gnq-course-parking and the
// rollback matrix (scenarios 2/5) — the D-383 assertions of this test before workflow step 2 (owner GO 2026-12-01).
test("D-383 G6 + F8 (D-384): two tabs, ordinary quiz and course at once — at most one active round, the course round parked or active but never lost, nothing paid", async ({ request }) => {
  await d383Items(request);
  const openRounds = (p) => rows(request, `question_instances?select=id,question_id,answered,parked_at,parked_objective,activation_no&student_id=eq.${p.id}&answered=eq.false&order=created_at`);
  // (a) A fresh pupil, a mixed concurrent wave: exactly one ACTIVE open round, at most one parked, nothing paid.
  const fresh = await d383Pupil(request, "d383-tabs");
  const freshStart = await rewardState(request, fresh.p);
  const wave = await Promise.all([fresh.ordinary(), fresh.course(), fresh.ordinary(), fresh.course()]);
  for (const r of wave) expect([200, 409], JSON.stringify(r.body)).toContain(r.status);
  const open = await openRounds(fresh.p);
  expect(open.filter((i) => i.parked_at === null), "idx_one_open_question: exactly one ACTIVE open round").toHaveLength(1);
  expect(open.filter((i) => i.parked_at !== null).length, "idx_one_parked_course_round: at most one parked").toBeLessThanOrEqual(1);
  expect(await rewardState(request, fresh.p)).toEqual(freshStart);

  // (b) A pupil with an open COURSE round; two waves of mixed tabs.
  const { courseId } = await d383Items(request);
  const tabs = await d383Pupil(request, "d383-tabs-course");
  const opened = await tabs.course();
  expect(opened.status, JSON.stringify(opened.body)).toBe(200);
  const roundId = opened.body.question_instance_id;
  const round = (await tabs.byInstance())[0];
  expect(round).toMatchObject({ id: roundId, question_id: courseId, answered: false });
  const start = await rewardState(request, tabs.p);
  for (let w = 0; w < 2; w++) {
    const answers = await Promise.all([tabs.ordinary(), tabs.course(), tabs.ordinary(), tabs.course()]);
    answers.forEach((r, i) => {
      const label = `wave ${w} tab ${i}: ${JSON.stringify(r.body)}`;
      expect([200, 409], label).toContain(r.status);
      if (r.status !== 200 || r.body?.step === "no_questions") return;
      if (i % 2 === 0) expect(r.body.content?.question, `${label} — an ordinary tab never gets the course task`).not.toBe(D383_COURSE.question);
      if (r.body.content?.question === D383_COURSE.question) expect(r.body.question_instance_id, `${label} — the course task is the SAME round`).toBe(roundId);
    });
    const all = await tabs.byInstance();
    const courseRows = all.filter((i) => i.question_id === courseId);
    expect(courseRows, `wave ${w}: one course round, the same instance, never answered`).toEqual([{ ...round, answered: false }]);
    const open = await openRounds(tabs.p);
    expect(open.filter((i) => i.parked_at === null).length, `wave ${w}: at most one ACTIVE open round`).toBeLessThanOrEqual(1);
    const parkedRows = open.filter((i) => i.parked_at !== null);
    expect(parkedRows.length, `wave ${w}: at most one parked round`).toBeLessThanOrEqual(1);
    for (const r of parkedRows) expect(r, `wave ${w}: only the course round is parked, under its course`).toMatchObject({ id: roundId, parked_objective: D383 });
    expect(open.map((i) => i.id), `wave ${w}: the course round is open (active or parked)`).toContain(roundId);
  }
  expect(await rewardState(request, tabs.p), "nothing paid").toEqual(start);
});

// ── D-383 follow-up (problem 3): course items are filtered BEFORE the candidate limit (real PostgREST + PostgreSQL) ─────
// One objective of its own holds 60 course items of the step TRANSFER (more than the classic route's LIMIT 50), then
// 3 ordinary items and ONE guided-practice item. Before 20261123100000 the limit was filled with transfer items: the
// ordinary quiz saw only course items (withheld) and answered "no questions", and a new pupil's sequence (the server's
// first step is guided practice) saw no guided-practice item and answered "step exhausted". This lane replays the
// migration; PostgREST must resolve the named p_course_scope against the new default parameter.
const LIMIT_OBJ = `${INTRO.learning_objective}_d383_limit`;
test("D-383 follow-up: 60 course items ahead hide neither the 3 ordinary items nor the one item of the server's step", async ({ request }) => {
  const have = await rows(request, `questions?select=id&learning_objective=eq.${LIMIT_OBJ}`);
  if (have.length === 0) {
    const base = { type: "mc_single", difficulty: 500, is_active: true, question_type: "auto", learning_objective: LIMIT_OBJ, answer_format: "mc", answer_type: "short", target_grade: 8, difficulty_band: 3 };
    const item = (label, metadata) => ({ ...base, content: { ...SOURCE.content, question: `${SOURCE.content.question} (D-383 grænse: ${label}, testkopi)` }, metadata: { domain: LIMIT_OBJ, synthetic: true, fixture: "D-383-limit", ...metadata } });
    const data = [
      ...Array.from({ length: 60 }, (_, i) => item(`overførsel ${i + 1}`, { learning_step: "transfer" })),
      ...Array.from({ length: 3 }, (_, i) => item(`almindelig ${i + 1}`, {})),
      item("øvelse", { learning_step: "guided_practice" }),
    ];
    const ins = await request.post(`${SUPA}/rest/v1/questions`, { headers: { ...svc, ...json, prefer: "return=minimal" }, data });
    expect(ins.status(), await ins.text()).toBe(201);
  }
  expect(await rows(request, `questions?select=id&learning_objective=eq.${LIMIT_OBJ}`)).toHaveLength(64);

  // The ordinary quiz, three times: each time an ordinary item — never "no questions", never a course item.
  const a = await makePupil(request, "d383-limit", [LIMIT_OBJ]);
  const ta = await signIn(request, a);
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const r = await post(request, ta, "get-next-question", { subject: "historie" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.content?.question ?? "", JSON.stringify(r.body)).toContain("almindelig");
    seen.add(r.body.content.question);
    const g = await post(request, ta, "process-event", { question_instance_id: r.body.question_instance_id, answer: SOURCE.content.correct, question_shown_at: Date.now(), round_no: r.body.round_no, submission_id: randomUUID() });
    expect(g.status, JSON.stringify(g.body)).toBe(200);
  }
  expect(seen.size, "three different ordinary items").toBe(3);

  // A new pupil in the sequence: the server's first step is guided practice — the one such item, behind 60 others.
  const b = await makePupil(request, "d383-limit-step", [LIMIT_OBJ]);
  const tb = await signIn(request, b);
  const step = await post(request, tb, "get-next-question", { subject: "historie", learning_objective: LIMIT_OBJ, sequence: true, introduction_capability: 1 });
  expect(step.status, JSON.stringify(step.body)).toBe(200);
  expect(step.body).toMatchObject({ learning_objective: LIMIT_OBJ, learning_step: "guided_practice" });
  expect(step.body.content.question).toContain("øvelse");
});

// ── D-383 follow-up through REAL PostgREST: both new signatures resolve by named arguments, at the limits ───────────
// The unit test course-scope-candidate-limit-gnq-pg.test.mjs drives the real handler on every route (classic, v2,
// level, level+mix) with a stand-in for supabase-js; this lane cannot switch QUESTION_MIX_ENGINE or LEVEL_ENGINE (they are
// set in the workflow), so here the two changed RPCs are called DIRECTLY through PostgREST as the backend calls them
// (service key): the 5-argument v2 window as well as the classic one, with and without p_course_scope. 100 course items
// of one step sit ahead of 3 ordinary items and one item of another step (more than the classic LIMIT 50 and the v2
// window of 20 per group).
const PGRST_OBJ = `${INTRO.learning_objective}_d383_postgrest`;
test("D-383 follow-up via PostgREST: p_course_scope resolves on both candidate RPCs and filters before LIMIT 50 / 20 per group", async ({ request }) => {
  const have = await rows(request, `questions?select=id&learning_objective=eq.${PGRST_OBJ}`);
  if (have.length === 0) {
    const base = { type: "mc_single", difficulty: 500, is_active: true, question_type: "auto", learning_objective: PGRST_OBJ, answer_format: "mc", answer_type: "short", target_grade: 8, difficulty_band: 3 };
    const item = (label, metadata) => ({ ...base, content: { ...SOURCE.content, question: `${SOURCE.content.question} (D-383 PostgREST: ${label}, testkopi)` }, metadata: { domain: PGRST_OBJ, synthetic: true, fixture: "D-383-postgrest", ...metadata } });
    const data = [
      ...Array.from({ length: 100 }, (_, i) => item(`overførsel ${i + 1}`, { learning_step: "transfer" })),
      ...Array.from({ length: 3 }, (_, i) => item(`almindelig ${i + 1}`, {})),
      item("øvelse", { learning_step: "guided_practice" }),
    ];
    const ins = await request.post(`${SUPA}/rest/v1/questions`, { headers: { ...svc, ...json, prefer: "return=minimal" }, data });
    expect(ins.status(), await ins.text()).toBe(201);
  }
  const all = await rows(request, `questions?select=id,metadata&learning_objective=eq.${PGRST_OBJ}`);
  expect(all).toHaveLength(104);
  const ordinary = all.filter((r) => !Object.prototype.hasOwnProperty.call(r.metadata ?? {}, "learning_step")).map((r) => r.id).sort();
  const guided = all.filter((r) => r.metadata?.learning_step === "guided_practice").map((r) => r.id);
  expect(ordinary).toHaveLength(3);
  expect(guided).toHaveLength(1);
  const pupil = randomUUID(); // no rounds: the NOT EXISTS excludes nothing
  const rpc = async (fn, args) => {
    const r = await request.post(`${SUPA}/rest/v1/rpc/${fn}`, { headers: { ...svc, ...json }, data: args });
    expect(r.status(), `${fn} ${JSON.stringify(args)}: ${await r.text()}`).toBe(200);
    return (await r.json()).map((x) => x.id);
  };
  const classic = { p_student_id: pupil, p_grade: 8, p_domains: [PGRST_OBJ] };
  const window = { ...classic, p_per_group: 20 };
  for (const [fn, args, cap] of [["get_unserved_questions_for_student", classic, 50], ["get_question_candidates_for_student", window, 20]]) {
    // Without the argument: PostgREST resolves the new function with its DEFAULT NULL — today's rows, the limit full.
    expect(await rpc(fn, args), `${fn} without p_course_scope`).toHaveLength(cap);
    // 'none': the ordinary quiz — every ordinary item although 100 course items come first; no course item.
    expect((await rpc(fn, { ...args, p_course_scope: "none" })).sort(), `${fn} 'none'`).toEqual(ordinary);
    // A step id: only that step's items — the one guided-practice item behind the 100 transfer items.
    expect(await rpc(fn, { ...args, p_course_scope: "guided_practice" }), `${fn} 'guided_practice'`).toEqual(guided);
    // The transfer step itself still meets the limit (the limit is unchanged, only applied after the filter).
    expect(await rpc(fn, { ...args, p_course_scope: "transfer" }), `${fn} 'transfer'`).toHaveLength(cap);
  }
});

// ── F12-B: the introduction capability against the REAL get-next-question and PostgreSQL ──────────────────────────
// A request WITHOUT `introduction_capability` (an older host, or one that does not show introductions) never creates a
// round for an introduction it cannot show and never gets a task instead of a required one; an invalid value is a 400
// with no side effect; an OPEN task round is finished first, and answering it is no exemption.
test("F12-B: without the capability a required introduction is 'introduction_required' — no round, no task, no write; an invalid value is a 400; repeated asking changes nothing", async ({ request }) => {
  const p = await makePupil(request, "f12b-cap");
  const token = await signIn(request, p);
  const start = await rewardState(request, p);
  const nothing = async (label) => {
    expect(await rounds(request, p), `${label}: no introduction round`).toEqual([]);
    expect(await instances(request, p), `${label}: no task instance`).toEqual([]);
    expect(await rewardState(request, p), `${label}: nothing paid or recorded`).toEqual(start);
  };
  // A new pupil, an active introduction: introduction_required — also when the pupil names the task step itself.
  for (const body of [bare(), bare({ learning_step: "guided_practice" })]) {
    const r = await post(request, token, "get-next-question", body);
    expect(r, JSON.stringify(body)).toEqual({ status: 200, body: { step: "introduction_required", learning_objective: OBJECTIVE } });
  }
  // Four tabs asking at once without the capability: still nothing.
  const many = await Promise.all([0, 1, 2, 3].map(() => post(request, token, "get-next-question", bare())));
  for (const r of many) expect(r.body).toEqual({ step: "introduction_required", learning_objective: OBJECTIVE });
  await nothing("asked without the capability");
  // Invalid values: refused before anything is read or written.
  for (const value of [0, 2, "1", true, null, [1], { v: 1 }]) {
    const r = await post(request, token, "get-next-question", next(undefined, { introduction_capability: value }));
    expect(r, JSON.stringify(value)).toEqual({ status: 400, body: { error: "invalid_introduction_capability" } });
  }
  await nothing("invalid capability");

  // The capable host: the introduction (one round). A bare request afterwards: still required, the round untouched.
  const intro = await post(request, token, "get-next-question", next());
  expect(intro.body.step, JSON.stringify(intro.body)).toBe("introduction");
  const [round] = await rounds(request, p);
  expect(round).toMatchObject({ id: intro.body.introduction_round_id, presented_at: null, completed_at: null });
  expect((await post(request, token, "get-next-question", bare())).body).toEqual({ step: "introduction_required", learning_objective: OBJECTIVE });
  expect(await rounds(request, p), "an open round is neither changed nor duplicated by a bare request").toEqual([round]);

  // Completed by the capable host: now NOT required — a bare request gets the sequence's first task, as before.
  const shown = await post(request, token, "introduction-progress", { action: "presented", round_id: round.id, request_id: randomUUID() });
  expect(shown.body.outcome).toBe("recorded");
  const done = await post(request, token, "introduction-progress", { action: "completed", round_id: round.id, request_id: randomUUID() });
  expect(done.body.outcome).toBe("recorded");
  const task = await post(request, token, "get-next-question", bare());
  expect(task.status, JSON.stringify(task.body)).toBe(200);
  expect(task.body).toMatchObject({ learning_objective: OBJECTIVE, learning_step: "guided_practice", mode: "practice" });
  expect(await instances(request, p)).toHaveLength(1);
  expect(await rounds(request, p)).toHaveLength(1);
  expect(await rewardState(request, p), "the introduction paid nothing").toEqual(start);
});

test("F12-B: an OPEN task round of the objective is resumed before an introduction that appears mid-journey — with or without the capability; once answered, the introduction is required (no exemption)", async ({ request }) => {
  // Its own objective: a task is served while it has NO introduction, then an introduction is activated (as when
  // introductions are switched on while pupils are working).
  const objective = `${OBJECTIVE}_f12b_open`;
  const item = { ...PRACTICE, content: { ...PRACTICE.content, question: `${SOURCE.content.question} (F12-B åben opgave, testkopi)` } };
  const q = await (await request.get(`${SUPA}/rest/v1/questions?select=id&learning_objective=eq.${objective}`, { headers: svc })).json();
  if (q.length === 0) {
    const ins = await request.post(`${SUPA}/rest/v1/questions`, {
      headers: { ...svc, ...json, prefer: "return=minimal" },
      data: [{
        type: "mc_single", content: item.content, difficulty: 500, is_active: true, question_type: "auto",
        learning_objective: objective, answer_format: "mc", answer_type: "short",
        metadata: { domain: objective, concepts: ["kildekritik"], cognitive_skill: "analysis", synthetic: true, fixture: "F12-B", learning_step: "guided_practice" },
        target_grade: 8, difficulty_band: 3,
      }],
    });
    expect(ins.status(), await ins.text()).toBe(201);
  }
  const have = await (await request.get(`${SUPA}/rest/v1/learning_introductions?select=id&learning_objective=eq.${objective}`, { headers: svc })).json();
  expect(have, "this objective starts WITHOUT an introduction").toEqual([]);
  const p = await makePupil(request, "f12b-open", [objective]);
  const token = await signIn(request, p);
  const start = await rewardState(request, p);
  const ask = (extra = {}) => ({ subject: "historie", learning_objective: objective, sequence: true, ...extra });
  const roundsOf = () => rows(request, `introduction_rounds?select=id&student_id=eq.${p.id}`);

  const first = await post(request, token, "get-next-question", ask({ introduction_capability: 1 }));
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body).toMatchObject({ learning_objective: objective, learning_step: "guided_practice" });
  const open = first.body.question_instance_id;
  // The introduction appears mid-journey.
  const ins = await request.post(`${SUPA}/rest/v1/learning_introductions`, { headers: { ...svc, ...json, prefer: "return=minimal" }, data: { learning_objective: objective, content: INTRO.content } });
  expect(ins.status(), await ins.text()).toBe(201);

  for (const body of [ask({ introduction_capability: 1 }), ask()]) {
    const r = await post(request, token, "get-next-question", body);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.question_instance_id, `${JSON.stringify(body)}: the SAME open task, not the introduction`).toBe(open);
  }
  expect(await roundsOf(), "no introduction round in the middle of a task").toEqual([]);
  expect(await instances(request, p)).toHaveLength(1);

  // The pupil answers the open task (the existing rules pay for it) …
  const graded = await post(request, token, "process-event", { question_instance_id: open, answer: item.content.correct, question_shown_at: Date.now(), round_no: first.body.round_no, submission_id: randomUUID() });
  expect(graded.status, JSON.stringify(graded.body)).toBe(200);
  const paid = await rewardState(request, p);
  // … and is NOT exempt: the next step is introduction_required (bare) / the introduction (capable), nothing more paid.
  expect((await post(request, token, "get-next-question", ask())).body).toEqual({ step: "introduction_required", learning_objective: objective });
  expect(await roundsOf()).toEqual([]);
  const intro = await post(request, token, "get-next-question", ask({ introduction_capability: 1 }));
  expect(intro.body.step, JSON.stringify(intro.body)).toBe("introduction");
  expect(await roundsOf()).toHaveLength(1);
  expect(await instances(request, p)).toHaveLength(1);
  expect(await rewardState(request, p), "the introduction pays nothing").toEqual(paid);
  expect(paid).not.toEqual(start);
});
