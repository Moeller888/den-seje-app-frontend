// Social Profiles v1 (D-392) — the pupil's journey on leaderboard.html in a real browser: "Min klasse" shows each
// classmate's actual avatar; avatar or name opens the shared profile view; Esc/close returns to the list with the
// scroll position and focus intact. Obeys D-391: nothing in the view accepts text.
// ---------------------------------------------------------------------------------------------------
// SELF-SERVED, ZERO BACKEND. A local http.Server serves this checkout. The Supabase client module (esm.sh) is
// replaced by FAKE_CLIENT; every request that would leave localhost is aborted and recorded in offHost, which each
// test asserts empty. RPCs go to SERVER, a model of the backend CONTRACT in this Node process. The real SQL —
// classroom scope, allowlist, no existence oracle, read-only — is proven against PostgreSQL in
// tests/unit/social-profiles-v1-migration-run.test.mjs.
//
// THE SWITCH: production ships ENABLE_SOCIAL_PROFILES = false. Tests that need the feature serve
// js/social-profiles/config.js with the constant set to true (the only file that differs); one test serves the
// real file and proves the page is exactly today's leaderboard.
import { test, expect, type Page } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".wav": "audio/wav", ".json": "application/json",
};

let server: http.Server;
let baseUrl: string;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const p = decodeURIComponent((req.url || "/").split("?")[0]);
    try {
      const fp = path.normalize(path.join(ROOT, p));
      if (!fp.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      const data = fs.readFileSync(fp);
      res.writeHead(200, { "content-type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
      res.end("<h1>404</h1>");
    }
  });
  await new Promise<void>((r) => server.listen(0, r));
  baseUrl = `http://localhost:${(server.address() as any).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

// ── the backend model ─────────────────────────────────────────────────────────────────────────────

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const TA = id(0xa0), TB = id(0xb0);
const ME = id(0xa1), NS = id(0xa2), PLAIN = id(0xa3), BROKEN = id(0xa4), B1 = id(0xb1);
const FILL = Array.from({ length: 12 }, (_, i) => id(0x100 + i));

type Pupil = { id: string; teacher: string; name: string; prestige: number; xp: number; avatar: any; title?: any; ach?: any[] };

const AV = (identity: any, cosmetics: any[] = []) => ({ v: "avatar/1", identity, cosmetics });
const PUPILS: Pupil[] = [
  { id: NS, teacher: TA, name: "navn-ns", prestige: 120, xp: 900,
    avatar: AV({ body_type: "neutral", skin_tone: "dark", northstar: { outfit: "K01", hair: "standard" } }),
    title: { id: "rare", name: "Opdageren", rarity: "rare" },
    ach: [{ id: "first_correct", label: "Første rigtige", description: "Svar rigtigt én gang", icon: "★" },
          { id: "streak_7", label: "Syv dage i træk", description: "Øv dig syv dage i træk", icon: "🔥" }] },
  { id: ME, teacher: TA, name: "navn-mig", prestige: 100, xp: 450, avatar: AV({ body_type: "neutral", hairstyle: "curly", hair_color: "red" }) },
  { id: PLAIN, teacher: TA, name: "navn-plain", prestige: 80, xp: 300, avatar: AV({}) },
  { id: BROKEN, teacher: TA, name: "navn-broken", prestige: 60, xp: 200,
    avatar: AV({ body_type: "female", hairstyle: "long" }, [{ slot: "headwear", item_id: "gone", image_url: "/assets/avatar/hat/does-not-exist.svg" }]) },
  ...FILL.map((f, i) => ({ id: f, teacher: TA, name: `navn-f${i}`, prestige: 50 - i, xp: 100, avatar: AV({}) })),
  { id: B1, teacher: TB, name: "navn-b1", prestige: 500, xp: 5000, avatar: AV({ body_type: "male" }) },
];

// Same rule as calculate_level_from_xp / js/progression.js.
const levelOf = (xp: number) => { let l = 1, r = xp; while (r >= 50 + (l - 1) * 25) { r -= 50 + (l - 1) * 25; l++; } return l; };

class Server {
  student = ME;
  calls: { fn: string; args: any }[] = [];
  failRpc = new Set<string>();
  failOnce = new Set<string>();
  revoked = new Set<string>();

  classmates() {
    const me = PUPILS.find((p) => p.id === this.student)!;
    return PUPILS.filter((p) => p.teacher === me.teacher && !this.revoked.has(p.id));
  }
  ranked(list: Pupil[]) {
    const s = [...list].sort((a, b) => b.prestige - a.prestige || b.xp - a.xp);
    return s.map((p, i) => ({ p, rank: i + 1 }));
  }
  handle(fn: string, args: any): any {
    this.calls.push({ fn, args });
    if (this.failRpc.has(fn)) return { error: { message: `function public.${fn} does not exist` } };
    if (this.failOnce.has(fn)) { this.failOnce.delete(fn); return { error: { message: "network" } }; }
    switch (fn) {
      case "get_classroom_leaderboard":
        return { data: this.ranked(this.classmates()).map(({ p, rank }) => ({
          player_rank: rank, user_id: p.id, display_name: p.name, prestige_score: p.prestige, active_title: p.title?.id ?? null,
          title_name: p.title?.name ?? null, title_rarity: p.title?.rarity ?? null, xp: p.xp, is_current_user: p.id === this.student,
          spotlight_label: null, spotlight_message: null })) };
      case "get_weekly_activity":
        return { data: [] };
      case "get_leaderboard": {
        const mates = new Set(this.classmates().map((p) => p.id));
        return { data: this.ranked(PUPILS).map(({ p, rank }) => ({
          player_rank: rank, user_id: p.id === this.student ? p.id : null, display_name: mates.has(p.id) ? p.name : "Elev",
          prestige_score: p.prestige, active_title: null, title_name: null, title_rarity: null, xp: p.xp, is_current_user: p.id === this.student })) };
      }
      case "get_classroom_social_cards":
        return { data: this.classmates().map((p) => ({ profile_ref: p.id, avatar: p.avatar })) };
      case "get_student_social_profile": {
        const ref = args?.p_profile_ref;
        const p = this.classmates().find((x) => x.id === ref);
        if (!p) return { error: { message: "profile_not_available" } };
        const rank = this.ranked(this.classmates()).find((r) => r.p.id === p.id)!.rank;
        return { data: { contract: "social-profile/1", profile_ref: p.id, is_self: p.id === this.student, display_name: p.name,
          avatar: p.avatar, xp: p.xp, level: levelOf(p.xp), prestige_score: p.prestige, class_rank: rank, longest_streak: 7,
          title: p.title ?? null, achievements: p.ach ?? [] } };
      }
      default:
        return { error: { message: `unexpected rpc ${fn}` } };
    }
  }
}

// ── the fake Supabase client (replaces https://esm.sh/@supabase/supabase-js@2) ────────────────────
const FAKE_CLIENT = String.raw`
const srv = (fn, args) => window.__srv(fn, JSON.parse(JSON.stringify(args ?? {})));
function builder(table) {
  const chain = {};
  for (const op of ["select", "eq", "neq", "in", "is", "not", "gte", "lte", "gt", "lt", "order", "limit", "range", "match", "or", "filter"]) {
    chain[op] = () => chain;
  }
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.single = chain.maybeSingle;
  chain.then = (res, rej) => Promise.resolve({ data: [], error: null, count: 0 }).then(res, rej);
  return chain;
}
export function createClient() {
  const session = { user: { id: window.__STUDENT }, access_token: "fake" };
  return {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({ error: null }),
    },
    from: (table) => builder(table),
    rpc: async (fn, args) => {
      const r = await srv(fn, args);
      return r.error ? { data: null, error: r.error } : { data: r.data, error: null };
    },
    functions: { invoke: async () => ({ data: null, error: { message: "unknown function" } }) },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
  };
}
`;

const CONFIG_ON = fs.readFileSync(path.join(ROOT, "js", "social-profiles", "config.js"), "utf8")
  .replace("export const ENABLE_SOCIAL_PROFILES = false;", "export const ENABLE_SOCIAL_PROFILES = true;");

async function setup(page: Page, srv: Server, { featureOn = true } = {}) {
  const offHost: string[] = [];
  const errors: string[] = [];
  expect(CONFIG_ON).toContain("ENABLE_SOCIAL_PROFILES = true;");
  await page.exposeBinding("__srv", (_src, fn: string, args: any) => srv.handle(fn, args));
  await page.addInitScript((sid) => { (window as any).__STUDENT = sid; }, srv.student);
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (featureOn && u.startsWith(baseUrl + "/js/social-profiles/config.js")) {
      return route.fulfill({ status: 200, headers: { "content-type": "text/javascript; charset=utf-8" }, body: CONFIG_ON });
    }
    if (u.startsWith(baseUrl) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    if (u.startsWith("https://esm.sh/@supabase/supabase-js")) {
      return route.fulfill({ status: 200, headers: { "content-type": "text/javascript; charset=utf-8" }, body: FAKE_CLIENT });
    }
    offHost.push(u);
    return route.abort();
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  return { offHost, errors };
}

const blocked = (offHost: string[]) => offHost.filter((u) => !/fonts\.(googleapis|gstatic)\.com/.test(u));
const READ_ONLY_RPCS = ["get_classroom_leaderboard", "get_weekly_activity", "get_leaderboard", "get_classroom_social_cards", "get_student_social_profile"];
const openBtn = (page: Page, ref: string) => page.locator(`button.sp-open[data-profile-ref="${ref}"]`);
const dialog = (page: Page) => page.locator("dialog#socialProfileDialog");

async function openClassTab(page: Page) {
  await page.goto(baseUrl + "/leaderboard.html");
  await expect(page.locator("#mainContent")).toBeVisible({ timeout: 15000 });
  await page.locator("#modeClass").click();
  await expect(page.locator("#rankListHeader")).toHaveText("Klassens rangliste");
  await expect(page.locator("#loadingState")).toBeHidden();
}

// ── Scenarie A ──────────────────────────────────────────────────────────────────────────────────────

test("A: 'Min klasse' shows each classmate's own avatar; avatar or name opens the right profile; Esc returns with scroll and focus kept", async ({ page }) => {
  test.setTimeout(60_000);
  const srv = new Server();
  const { offHost, errors } = await setup(page, srv);
  await openClassTab(page);

  // One batched avatar request for the whole class, next to the leaderboard request.
  expect(srv.calls.filter((c) => c.fn === "get_classroom_social_cards")).toHaveLength(1);
  // Every classmate row is one button; the other class never appears.
  for (const p of PUPILS.filter((x) => x.teacher === TA)) await expect(openBtn(page, p.id)).toHaveCount(1);
  await expect(page.locator(`[data-profile-ref="${B1}"]`)).toHaveCount(0);
  await expect(page.locator("button.sp-open")).toHaveCount(PUPILS.filter((x) => x.teacher === TA).length);

  // The avatars are drawn by the shared renderer: the Northstar outfit as the Northstar figure, others today's path.
  await expect(openBtn(page, NS).locator(".sp-thumb-stage")).toHaveAttribute("data-social-avatar", "northstar", { timeout: 20000 });
  await expect(openBtn(page, PLAIN).locator(".sp-thumb-stage")).toHaveAttribute("data-social-avatar", /^(r2|c2)$/, { timeout: 20000 });

  // Scroll to a row far down, open it with the keyboard, close with Esc.
  const far = openBtn(page, FILL[10]);
  await far.scrollIntoViewIfNeeded();
  await expect(far.locator(".sp-thumb-stage")).toHaveAttribute("data-social-avatar", /^(northstar|r2|c2)$/, { timeout: 20000 });
  const scrollBefore = await page.evaluate(() => window.scrollY);
  expect(scrollBefore).toBeGreaterThan(0);
  await far.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("#spName")).toHaveText("navn-f10");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(far).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

  // Click the podium avatar of the top pupil: the right profile, its title and trophies.
  await page.evaluate(() => window.scrollTo(0, 0));
  await openBtn(page, NS).locator(".sp-thumb").click();
  await expect(dialog(page).locator("#spName")).toHaveText("navn-ns");
  // The modal is centred (the page resets every margin, which once pinned it to the top left).
  const box = (await dialog(page).boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(Math.abs(box.x + box.width / 2 - vw / 2)).toBeLessThan(4);
  // The avatar stage keeps the renderer's 2:3 canvas, centred, with headroom inside the frame: a layer that reaches the canvas
  // top (a crown, tall hair) never meets the frame's edge, and nothing is stretched (D-392, visual review 2026-12-04).
  const geo = await dialog(page).locator(".sp-avatar-frame").evaluate((frame) => {
    const f = frame.getBoundingClientRect(), s = frame.querySelector(".sp-avatar-stage")!.getBoundingClientRect();
    return { ratio: s.width / s.height, top: s.top - f.top, bottom: f.bottom - s.bottom, left: s.left - f.left, right: f.right - s.right };
  });
  expect(Math.abs(geo.ratio - 2 / 3)).toBeLessThan(0.01);
  expect(geo.top).toBeGreaterThanOrEqual(16);
  expect(geo.bottom).toBeGreaterThanOrEqual(6);
  expect(Math.abs(geo.left - geo.right)).toBeLessThan(2);
  expect(Math.min(geo.left, geo.right)).toBeGreaterThan(0);
  await expect(dialog(page)).toContainText("Opdageren");
  await expect(dialog(page)).toContainText("Niveau 8"); // 900 XP, the same level the podium shows
  await expect(openBtn(page, NS).locator("xpath=ancestor::div[contains(@class,'podium-card')]")).toContainText("Niveau 8");
  await expect(dialog(page).locator(".sp-trophy")).toHaveCount(2);
  await expect(dialog(page).locator(".sp-avatar-stage")).toHaveAttribute("data-social-avatar", "northstar", { timeout: 20000 });
  // No input of any kind in the profile view (D-391).
  await expect(dialog(page).locator("input, textarea, [contenteditable]")).toHaveCount(0);
  await dialog(page).locator("#spClose").click();
  await expect(dialog(page)).toBeHidden();
  await expect(openBtn(page, NS)).toBeFocused();

  // Read-only (scenarie C): only the read RPCs were called; no reward, no write.
  expect(srv.calls.map((c) => c.fn).filter((f) => !READ_ONLY_RPCS.includes(f))).toEqual([]);
  expect(srv.calls.filter((c) => c.fn === "get_student_social_profile").map((c) => c.args.p_profile_ref)).toEqual([FILL[10], NS]);
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

// ── Scenarie D / G: access the server refuses ───────────────────────────────────────────────────────

test("D/G: a profile the server refuses (relation revoked after the list loaded) shows no data, only 'ikke tilgængelig'", async ({ page }) => {
  const srv = new Server();
  const { offHost, errors } = await setup(page, srv);
  await openClassTab(page);
  srv.revoked.add(PLAIN);
  await openBtn(page, PLAIN).click();
  await expect(dialog(page).locator("#spState")).toHaveText("Profilen er ikke tilgængelig.");
  await expect(dialog(page).locator("#spBody")).toBeHidden();
  await expect(dialog(page)).not.toContainText("navn-plain");
  await expect(dialog(page).locator("#spRetry")).toBeHidden();
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

// ── G8 test requirement 7 (D-396): a group change reaches the client without stale profiles ───────────
// The server model's `revoked` set stands for "the teacher moved B to another group": the real rule (social_same_class,
// get_classroom_leaderboard of 20261203220400) is proven against PostgreSQL in tests/unit/class-groups-d396-migration-run.

// Every thumbnail in the viewport has finished drawing (the renderer sets data-social-avatar when done). Navigating away
// while one is still fetching makes WebKit report the cancelled fetch as a page error, which is not what G8-7 tests.
async function thumbnailsSettled(page: Page) {
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll(".sp-thumb-stage")].filter((s) => {
    const r = s.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && !s.hasAttribute("data-social-avatar");
  }).length), { timeout: 20000 }).toBe(0);
}

test("G8-7: after the teacher moves B, A's next open is refused, nothing of B's profile stays in the page, and reload / back / repeat never restore it", async ({ page }) => {
  test.setTimeout(60_000);
  const srv = new Server();
  const { offHost, errors } = await setup(page, srv);
  await openClassTab(page);

  // 1–2: same group — A opens B
  await openBtn(page, PLAIN).click();
  await expect(dialog(page).locator("#spName")).toHaveText("navn-plain");
  // the profile is still open when the teacher moves B: what is on screen is the snapshot of that open (no live push)
  srv.revoked.add(PLAIN);
  await dialog(page).locator("#spClose").click();
  await expect(dialog(page)).toBeHidden();

  // 3–6: A tries again — the server refuses, the client shows no earlier data and drops B's card
  await openBtn(page, PLAIN).click();
  await expect(dialog(page).locator("#spState")).toHaveText("Profilen er ikke tilgængelig.");
  await expect(dialog(page).locator("#spBody")).toBeHidden();
  await expect(dialog(page).locator("#spBody")).toBeEmpty();
  await expect(dialog(page)).not.toContainText("navn-plain");
  await expect(dialog(page).locator("#spRetry")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(openBtn(page, PLAIN)).toHaveCount(0);                       // no stale avatar, nothing to click
  await expect(openBtn(page, NS)).toHaveCount(1);                          // the rest of the class is untouched
  const asked = srv.calls.filter((c) => c.fn === "get_student_social_profile" && c.args.p_profile_ref === PLAIN).length;
  expect(asked).toBe(2);                                                   // every open asked the server; no client cache

  // 7: the next relevant update (switching tabs re-reads the class) no longer lists B at all
  await page.locator("#modeGlobal").click();
  await expect(page.locator("#rankListHeader")).toHaveText("Rangliste");
  await page.locator("#modeClass").click();
  await expect(page.locator("#rankListHeader")).toHaveText("Klassens rangliste");
  await expect(page.locator("#loadingState")).toBeHidden();
  await expect(page.locator("#mainContent")).not.toContainText("navn-plain");
  await expect(openBtn(page, NS)).toHaveCount(1);

  // 8: refresh, back navigation and a repeated request do not restore it
  await thumbnailsSettled(page);
  await page.reload();
  await expect(page.locator("#mainContent")).toBeVisible({ timeout: 15000 });
  await page.locator("#modeClass").click();
  await expect(page.locator("#loadingState")).toBeHidden();
  await expect(page.locator("#mainContent")).not.toContainText("navn-plain");
  const cardsBefore = srv.calls.filter((c) => c.fn === "get_classroom_social_cards").length;
  await thumbnailsSettled(page);
  await page.goto(baseUrl + "/__away-from-the-leaderboard");   // a local page without requests
  await page.goBack();
  await expect(page.locator("#mainContent")).toBeVisible({ timeout: 15000 });
  if ((await page.locator("#modeClass").getAttribute("aria-selected")) !== "true") await page.locator("#modeClass").click();
  await expect(page.locator("#rankListHeader")).toHaveText("Klassens rangliste");
  await expect(page.locator("#loadingState")).toBeHidden();
  expect(srv.calls.filter((c) => c.fn === "get_classroom_social_cards").length).toBeGreaterThan(cardsBefore); // re-read, not restored
  await expect(page.locator("#mainContent")).not.toContainText("navn-plain");
  await expect(openBtn(page, PLAIN)).toHaveCount(0);
  await thumbnailsSettled(page);
  const repeat = await page.evaluate(async (ref) => (window as any).__srv("get_student_social_profile", { p_profile_ref: ref }), PLAIN);
  expect(repeat.error?.message).toBe("profile_not_available");
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

test("G8: a pupil alone in 'Min klasse' (no group yet) gets a neutral note, not an error", async ({ page }) => {
  const srv = new Server();
  srv.student = B1;                                                         // TB has only B1
  const { offHost, errors } = await setup(page, srv);
  await openClassTab(page);
  await expect(page.locator("#classSoloNote")).toBeVisible();
  await expect(page.locator("#classSoloNote")).toHaveText("Her ser du dine klassekammerater, når din lærer har sat klassen op.");
  await expect(page.locator("#errorState")).toBeHidden();
  await page.locator("#modeGlobal").click();
  await expect(page.locator("#rankListHeader")).toHaveText("Rangliste");
  await expect(page.locator("#classSoloNote")).toBeHidden();
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

// ── Scenarie E: broken avatar and failing calls ─────────────────────────────────────────────────────

test("E: a missing avatar asset falls back for that pupil only; the rest of the leaderboard works", async ({ page }) => {
  const srv = new Server();
  const { offHost, errors } = await setup(page, srv);
  await openClassTab(page);
  await expect(openBtn(page, BROKEN).locator(".sp-thumb-stage")).toHaveAttribute("data-social-avatar", /^(r2|c2|failed)$/, { timeout: 20000 });
  await expect(openBtn(page, ME).locator(".sp-thumb-stage")).toHaveAttribute("data-social-avatar", /^(r2|c2)$/, { timeout: 20000 });
  await openBtn(page, BROKEN).click();
  await expect(dialog(page).locator("#spName")).toHaveText("navn-broken");
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

test("E: if the profile call fails, the view says so and 'Prøv igen' recovers", async ({ page }) => {
  const srv = new Server();
  const { errors } = await setup(page, srv);
  await openClassTab(page);
  srv.failOnce.add("get_student_social_profile");
  await openBtn(page, ME).click();
  await expect(dialog(page).locator("#spState")).toHaveText("Kunne ikke hente profilen. Prøv igen.");
  await dialog(page).locator("#spRetry").click();
  await expect(dialog(page).locator("#spName")).toContainText("navn-mig");
  await expect(dialog(page).locator("#spName .you-badge")).toHaveText("dig");
  expect(errors).toEqual([]);
});

test("E: if the avatar function is missing (migration not applied), the leaderboard is today's — no buttons, no error", async ({ page }) => {
  const srv = new Server();
  srv.failRpc.add("get_classroom_social_cards");
  const { offHost, errors } = await setup(page, srv);
  await openClassTab(page);
  await expect(page.locator(".rank-row").first()).toBeVisible();
  await expect(page.locator("button.sp-open")).toHaveCount(0);
  await expect(page.locator("#errorState")).toBeHidden();
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

// ── The switch and the "Alle" tab ───────────────────────────────────────────────────────────────────

test("flag off (the shipped config): no extra request, nothing clickable — exactly today's leaderboard", async ({ page }) => {
  const srv = new Server();
  const { offHost, errors } = await setup(page, srv, { featureOn: false });
  await openClassTab(page);
  await expect(page.locator(".rank-row").first()).toBeVisible();
  await expect(page.locator("button.sp-open, .sp-thumb")).toHaveCount(0);
  expect(srv.calls.map((c) => c.fn).filter((f) => f.includes("social"))).toEqual([]);
  expect(blocked(offHost)).toEqual([]);
  expect(errors).toEqual([]);
});

test("'Alle' tab: pupils of other classes stay pseudonymous and nothing opens a profile", async ({ page }) => {
  const srv = new Server();
  const { errors } = await setup(page, srv);
  await page.goto(baseUrl + "/leaderboard.html");
  await expect(page.locator("#mainContent")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".podium-card").first()).toBeVisible();
  await expect(page.locator("button.sp-open")).toHaveCount(0);
  expect(srv.calls.map((c) => c.fn).filter((f) => f.includes("social"))).toEqual([]);
  expect(errors).toEqual([]);
});
