// D-389 — Nattekappe in the deployed UI with a fictitious pupil (every Supabase call answered here; no real account, nothing written).
//   - Butik: hidden by default; with this browser's opt-in (?northstarkappe=1) the card shows the fixed picture on the new figure,
//     "Kun til den nye figur", 600 coins and Køb on the new figure — a purchase goes through buy-item; on today's figure the card shows
//     the explanation and only "Skift figur først" (no buy button, no purchase request), which opens Avatar; owned: Ejet.
//   - Avatar under Ryg: on the new figure "Udstyr" puts it on (equip_item) and it is drawn as a back layer behind the Northstar figure on
//     Avatar, Hub and in the quiz, the outfit and hairstyle unchanged (no set_avatar_northstar call); "Fjern" removes it. On today's
//     figure "Udstyr" is off with a note; worn before a switch back it says so, can be removed, and is never drawn on today's figure.
import { test, expect, Route, Page, Browser } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REF = "tjzbehwfagiwpwodsgwg";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".json": "application/json", ".wav": "audio/wav" };
const FX = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "avatar", "fixtures", "northstar-cape-d389", "approval-nattekappe-v1.json"), "utf8"));

let server: http.Server;
let baseUrl: string;
test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    try {
      const p = decodeURIComponent((req.url || "/").split("?")[0]);
      const fp = path.normalize(path.join(ROOT, p === "/" ? "/index.html" : p));
      if (!fp.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      const data = fs.readFileSync(fp);
      res.writeHead(200, { "content-type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    } catch { res.writeHead(404); res.end("nf"); }
  });
  await new Promise<void>((r) => server.listen(0, r));
  baseUrl = `http://localhost:${(server.address() as any).port}`;
});
test.afterAll(async () => { await new Promise<void>((r) => server.close(() => r())); });

const UID = "00000000-0000-4000-8000-000000000389";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "d389@e.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
function jwt() { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"); return b({ alg: "HS256", typ: "JWT" }) + "." + b({ sub: UID, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 2592000 }) + ".s"; }
const SESSION = { access_token: jwt(), token_type: "bearer", expires_in: 2592000, expires_at: Math.floor(Date.now() / 1000) + 2592000, refresh_token: "f", user: USER };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS" };

const CAPE = "cape-nattekappe";
const LAYER = "/" + FX.layer.file, PREVIEW = "/" + FX.preview.file;
const SHOP = [
  { id: "cape-red", name: "Rød Kappe", price: 100, rarity: "common", type: "avatar", image_url: "/assets/avatar/shirt/cape-red.svg", slot_type: "back", layer_order: -1 },
  { id: CAPE, name: "Nattekappe", price: 600, rarity: "rare", type: "avatar", image_url: LAYER, slot_type: "back", layer_order: -1 },
];
const START = { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "h25d5-brown" };
type Pupil = { northstar: Record<string, string> | null; coins: number; owned: string[]; equipped: Record<string, string>; calls: string[] };
const identity = (p: Pupil) => ({ v: 1, body_type: "neutral", skin_tone: "medium", hairstyle: "tousled", hair_color: "brown", chosen_at: "2026-06-01T00:00:00Z", ...(p.northstar ? { northstar: p.northstar } : {}) });
const onNew = (p: Pupil) => !!p.northstar;
function routeFor(pupil: Pupil) {
  return async (r: Route) => {
    const req = r.request();
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    const u = new URL(req.url()), p = u.pathname;
    const wo = ((req.headers()["accept"]) || "").includes("vnd.pgrst.object");
    const j = (b: any, status = 200) => r.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(b) });
    const body = () => { try { return JSON.parse(req.postData() || "{}"); } catch { return {}; } };
    if (p.startsWith("/auth/v1/user")) return j(USER);
    if (p.startsWith("/auth/v1/token")) return j(SESSION);
    if (p.startsWith("/auth/v1/logout")) return r.fulfill({ status: 204, headers: CORS });
    if (p === "/functions/v1/buy-item") {
      const id = body().item_id; pupil.calls.push("buy:" + id);
      const item = SHOP.find((i) => i.id === id);
      if (!item) return j({ error: "Item not found" }, 404);
      if (pupil.owned.includes(id)) return j({ error: "Already owned" }, 400);
      if (id === CAPE && !onNew(pupil)) return j({ error: "Purchase failed" }, 500);
      if (pupil.coins < item.price) return j({ error: "Not enough coins" }, 400);
      pupil.coins -= item.price; pupil.owned.push(id);
      return j({ success: true, remaining_coins: pupil.coins });
    }
    if (p === "/rest/v1/rpc/equip_item") {
      const id = body().p_item_id; pupil.calls.push("equip:" + id);
      if (!pupil.owned.includes(id)) return j({ message: "Item not owned" }, 400);
      if (id === CAPE && !onNew(pupil)) return j({ message: "requires_northstar" }, 400);
      pupil.equipped = { ...pupil.equipped, back: id };
      return j({ slot: "back" });
    }
    if (p === "/rest/v1/rpc/unequip_item") { const s = body().p_slot_type; pupil.calls.push("unequip:" + s); const n = { ...pupil.equipped }; delete n[s]; pupil.equipped = n; return j(null); }
    if (p === "/rest/v1/rpc/set_avatar_northstar") { pupil.calls.push("set_avatar_northstar"); return j(identity(pupil)); }
    if (p.startsWith("/rest/v1/rpc/")) return j(null);
    if (p.startsWith("/rest/v1/profiles")) {
      const row = { id: UID, role: "student", name: "D", email: "d389@e.com", equipped_slots: pupil.equipped, active_title: null, active_theme: "default", avatar_gender: "neutral", avatar_identity: identity(pupil), grade: 5, selected_grade: 5, placement_band: 2, current_band: 2, xp: 420, coins: pupil.coins };
      return j(wo ? row : [row]);
    }
    if (p.startsWith("/rest/v1/student_progress")) return j([{ student_id: UID, xp: 420, coins: pupil.coins }]);
    if (p.startsWith("/rest/v1/user_items")) return j(pupil.owned.map((id) => ({ item_id: id })));
    if (p.startsWith("/rest/v1/shop_items")) {
      const m = /^in\.\((.*)\)$/.exec(u.searchParams.get("id") || "");
      const ids = m ? m[1].split(",").map((s) => s.replace(/"/g, "")) : null;
      return j(ids ? SHOP.filter((i) => ids.includes(i.id)) : SHOP);
    }
    return j([]);
  };
}
async function openPage(browser: Browser, pupil: Pupil) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: "reduce" });
  await ctx.route("**://*.supabase.co/**", routeFor(pupil));
  await ctx.addInitScript(([k, s]: [string, any]) => { localStorage.setItem(k, JSON.stringify(s)); }, [`sb-${REF}-auth-token`, SESSION]);
  const page: Page = await ctx.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, page, errs };
}
const capeCard = (page: Page) => page.locator(`.shop-card[data-item-id='${CAPE}']`);
/** A real page load every time: going to the URL the page already shows (only a #fragment) would not reload it, so reload instead. */
async function load(page: Page, url: string) {
  if (page.url() === url) await page.reload({ waitUntil: "domcontentloaded" });
  else await page.goto(url, { waitUntil: "domcontentloaded" });
}
const openShop = async (page: Page, query = "") => {
  await load(page, `${baseUrl}/shop.html${query}#kategori=ryg`);
  await expect(page.locator(".shop-card[data-item-id='cape-red']")).toBeVisible({ timeout: 30000 });
};
const invCard = (page: Page) => page.locator("#inventoryGrid .item-card").filter({ hasText: "Nattekappe" });
const openAvatar = async (page: Page) => {
  await load(page, `${baseUrl}/avatar.html#kategori=ryg`);
  await expect(invCard(page)).toBeVisible({ timeout: 30000 });
};
/** What a surface's avatar element draws: its render path and whether the cape layer is among its layers (and behind the figure). */
async function drawnOn(page: Page, url: string, el: string) {
  if (url) await page.goto(`${baseUrl}/${url}`, { waitUntil: "domcontentloaded" });
  await expect.poll(() => page.evaluate((id) => { const e = document.getElementById(id); return !!e && !!e.dataset.avatarRenderPath && !!e.querySelector("img[data-c2-layer]"); }, el), { timeout: 30000 }).toBe(true);
  return page.evaluate(([id, layer]) => {
    const e = document.getElementById(id)!;
    const imgs = Array.from(e.querySelectorAll("img")) as HTMLImageElement[];
    const cape = imgs.find((i) => (i.getAttribute("src") || "").includes(layer));
    const base = imgs.find((i) => i.getAttribute("data-c2-layer") === "base");
    const z = (i?: HTMLImageElement) => (i ? Number(getComputedStyle(i).zIndex) : null);
    return { path: e.dataset.avatarRenderPath, cape: !!cape, behind: cape && base ? (z(cape) as number) < (z(base) as number) : null, anyCape: imgs.some((i) => (i.getAttribute("src") || "").includes("avatar-northstar-cape")) };
  }, [el, LAYER] as [string, string]);
}

test("D-389 Butik: hidden by default; opted in, the new figure buys it for 600 through buy-item; today's figure sees the explanation and only »Skift figur først«", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(240000);
  {
    // hidden by default: no card, the shop otherwise as before
    const pupil: Pupil = { northstar: { ...START }, coins: 1000, owned: [], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    await openShop(page);
    await expect(capeCard(page)).toHaveCount(0);
    // this browser opts in: the card with the fixed picture on the new figure, the badge, 600 and Køb
    await openShop(page, "?northstarkappe=1");
    expect(await page.evaluate(() => localStorage.getItem("avatar_northstar_cape"))).toBe("1");
    const card = capeCard(page);
    await expect(card).toBeVisible();
    await expect(card.locator("img.ns-only-preview")).toHaveAttribute("src", PREVIEW);
    expect(await card.locator("img.ns-only-preview").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(240);
    await expect(card.locator(".ns-only-badge")).toHaveText("Kun til den nye figur");
    await expect(card.locator(".price-tag")).toContainText("600");
    await expect(card.locator(".rarity-badge")).toHaveText("Sjælden");
    await expect(card.locator("[data-action='goto-figure']")).toHaveCount(0);
    await card.locator(".buy-btn").click();
    await expect(card.locator(".bought-success")).toBeVisible({ timeout: 15000 });
    expect(pupil.calls).toEqual(["buy:" + CAPE]);
    expect(pupil.coins).toBe(400);
    expect(pupil.owned).toEqual([CAPE]);
    // a second visit: owned
    await openShop(page);
    await expect(capeCard(page).locator(".owned-indicator")).toBeVisible();
    await expect(capeCard(page).locator(".buy-btn")).toHaveCount(0);
    // =0 removes the opt-in; an owned cape stays listed for its owner
    await openShop(page, "?northstarkappe=0");
    expect(await page.evaluate(() => localStorage.getItem("avatar_northstar_cape"))).toBe(null);
    await expect(capeCard(page)).toHaveCount(1);
    expect(errs).toEqual([]);
    await ctx.close();
  }
  {
    // today's figure: the explanation and only "Skift figur først"; no buy button and no purchase request; the link opens Avatar
    const pupil: Pupil = { northstar: null, coins: 1000, owned: [], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    await openShop(page, "?northstarkappe=1");
    const card = capeCard(page);
    await expect(card).toBeVisible();
    await expect(card.locator(".ns-only-badge")).toHaveText("Kun til den nye figur");
    await expect(card.locator(".ns-only-note")).toHaveText("Nattekappe kan kun ses på den nye figur. Du bruger den gamle figur nu. Du kan skifte gratis under Avatar.");
    await expect(card.locator(".buy-btn")).toHaveCount(0);
    await expect(card.locator("button")).toHaveCount(1);
    await expect(card.locator("[data-action='goto-figure']")).toHaveText("Skift figur først");
    // other items are sold to today's figure as before
    await expect(page.locator(".shop-card[data-item-id='cape-red'] .buy-btn")).toBeVisible();
    await card.locator("[data-action='goto-figure']").click();
    await page.waitForURL(/\/avatar\.html#kategori=overdele$/, { timeout: 15000 });
    expect(pupil.calls).toEqual([]);
    expect(pupil.owned).toEqual([]);
    expect(pupil.coins).toBe(1000);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("D-389 Avatar under Ryg: on the new figure Udstyr puts it on behind the figure on Avatar, Hub and in the quiz, outfit and hairstyle unchanged, Fjern removes it; on today's figure it cannot be put on and is never drawn", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(300000);
  const pupil: Pupil = { northstar: { ...START }, coins: 400, owned: [CAPE], equipped: {}, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil);
  await openAvatar(page);
  const card = invCard(page);
  await expect(card.locator("img.item-thumb")).toHaveAttribute("src", PREVIEW);
  await expect(card.locator(".ns-only-note")).toHaveCount(0);
  const outfit = () => page.evaluate(async () => { const L: any = await import("/js/avatar-layers.js"); const o = L.northstarOutfitNow(); return o ? [o.top, o.bottom, o.shoes].join("+") + "|" + L.northstarHairNow() : null; });
  const before = await outfit();
  expect(before).toBe("top-tee-hip-cream+bottom-capri-lightblue+shoes-sneakers-beige|h25d5-brown");
  await card.locator(".equip-btn").click();
  await expect(card.locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
  expect(pupil.equipped).toEqual({ back: CAPE });
  await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).cape, { timeout: 30000 }).toBe(true);
  expect(await drawnOn(page, "", "avatar-preview")).toEqual({ path: "northstar", cape: true, behind: true, anyCape: true });
  expect(await outfit()).toBe(before);
  // after a reload, and on Hub and in the quiz: the same figure with the cape behind it
  await openAvatar(page);
  expect(await drawnOn(page, "", "avatar-preview")).toEqual({ path: "northstar", cape: true, behind: true, anyCape: true });
  expect(await outfit()).toBe(before);
  for (const [url, el] of [["hub.html", "profileAvatar"], ["index.html", "avatar-display"]]) {
    expect(await drawnOn(page, url, el), url).toEqual({ path: "northstar", cape: true, behind: true, anyCape: true });
    expect(await outfit(), url).toBe(before);
  }
  // Fjern takes it off; the outfit and hairstyle stay
  await openAvatar(page);
  await invCard(page).locator(".unequip-btn").click();
  await expect(invCard(page).locator(".equip-btn")).toBeEnabled({ timeout: 15000 });
  expect(pupil.equipped).toEqual({});
  await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).anyCape, { timeout: 30000 }).toBe(false);
  expect(await outfit()).toBe(before);
  expect(pupil.calls).toEqual(["equip:" + CAPE, "unequip:back"]);
  expect(errs).toEqual([]);
  await ctx.close();

  // today's figure, owned and not worn: Udstyr is off with a note; nothing is sent
  {
    const p2: Pupil = { northstar: null, coins: 0, owned: [CAPE], equipped: {}, calls: [] };
    const o = await openPage(browser, p2);
    await openAvatar(o.page);
    const c = invCard(o.page);
    await expect(c.locator(".ns-only-note")).toHaveText("Skift til den nye figur for at bære Nattekappe.");
    await expect(c.locator(".equip-btn")).toBeDisabled();
    expect(p2.calls).toEqual([]);
    expect(o.errs).toEqual([]);
    await o.ctx.close();
  }
  // today's figure, worn from before a switch back: it says so and can be removed, and no surface draws it
  {
    const p3: Pupil = { northstar: null, coins: 0, owned: [CAPE], equipped: { back: CAPE }, calls: [] };
    const o = await openPage(browser, p3);
    await openAvatar(o.page);
    const c = invCard(o.page);
    await expect(c.locator(".equipped-label")).toHaveText("✓ Båret – vises kun på den nye figur");
    await expect(c.locator(".unequip-btn")).toBeVisible();
    const a = await drawnOn(o.page, "", "avatar-preview");
    expect(a.path).not.toBe("northstar");
    expect(a.anyCape, "today's figure never draws the cape").toBe(false);
    for (const [url, el] of [["hub.html", "profileAvatar"], ["index.html", "avatar-display"]]) {
      const s = await drawnOn(o.page, url, el);
      expect(s.path, url).not.toBe("northstar");
      expect(s.anyCape, url).toBe(false);
    }
    await openAvatar(o.page);
    await invCard(o.page).locator(".unequip-btn").click();
    await expect(invCard(o.page).locator(".equip-btn")).toBeDisabled({ timeout: 15000 });
    expect(p3.equipped).toEqual({});
    expect(p3.calls).toEqual(["unequip:back"]);
    expect(o.errs).toEqual([]);
    await o.ctx.close();
  }
});
