// D-390 — new drawings of Rød Kappe, Galakskappe and Dragevinger on the new figure, opened to every pupil (NORTHSTAR_BACK_ART = true,
// the opening PR; merged off in b21aa80b), in the app's UI with a fictitious pupil (every Supabase call answered here; no real account,
// nothing written). No browser opt-in is set: the new drawing must come by default.
//   - Avatar, Hub and quiz: an existing owner of all three puts each on under Ryg (equip_item only, never a purchase); the new layer is
//     drawn behind the Northstar figure, the outfit and hairstyle unchanged; Fjern takes it off.
//   - Today's figure: unchanged — the old picture, never the new drawing. An owner already wearing an item on the new figure sees the new
//     drawing with no action at all; ?northstarryg=0 cannot turn it off.
//   - Butik, Avatar and Samling cards (icon fix 2026-12-04): on the new figure the card shows the item itself, cropped from the approved layer the
//     figure wears (the whole drawing inside the square, checked pixel by pixel here); on today's figure the old picture; price and Køb
//     unchanged.
//   - Missing files: new file missing → the old picture with its tested placement (the wings as two clipped halves); both missing → only
//     the item is left out, the new figure, outfit and hairstyle stay, and it is logged; the files back → the new drawing again.
import { test, expect, Route, Page, Browser } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REF = "tjzbehwfagiwpwodsgwg";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".json": "application/json", ".wav": "audio/wav" };
const FX = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "avatar", "fixtures", "northstar-back-art-d390", "approval-back-art-v1.json"), "utf8"));
type Item = { id: string; name: string; legacy: string; layer: string; preview: string; reserve: { transform: string; origin: string; clipPath: string | null }[] };
const ITEMS: Item[] = FX.items.map((i: any) => ({ id: i.id, name: i.name, legacy: i.legacy, layer: "/" + i.layer.file, preview: "/" + i.preview.file, reserve: i.reserve }));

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

const UID = "00000000-0000-4000-8000-000000000390";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "d390@e.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
function jwt() { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"); return b({ alg: "HS256", typ: "JWT" }) + "." + b({ sub: UID, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 2592000 }) + ".s"; }
const SESSION = { access_token: jwt(), token_type: "bearer", expires_in: 2592000, expires_at: Math.floor(Date.now() / 1000) + 2592000, refresh_token: "f", user: USER };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS" };

// the rows as they are in production: ids, prices and image_url unchanged (the old SVG)
const SHOP = [
  { id: "cape-red", name: "Rød Kappe", price: 100, rarity: "common", type: "avatar", image_url: "/assets/avatar/shirt/cape-red.svg", slot_type: "back", layer_order: -1 },
  { id: "galaxy-cape", name: "Galakskappe", price: 750, rarity: "rare", type: "avatar", image_url: "/assets/avatar/shirt/galaxy-cape.svg", slot_type: "back", layer_order: -1 },
  { id: "wings-dragon", name: "Dragevinger", price: 850, rarity: "rare", type: "avatar", image_url: "/assets/avatar/body/wings-dragon.svg", slot_type: "back", layer_order: -1 },
  { id: "aura-sky", name: "Himmelaura", price: 50, rarity: "common", type: "avatar", image_url: "/assets/avatar/aura/aura-sky.svg", slot_type: "aura", layer_order: -2 },
];
const START = { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "h25d5-brown" };
type Pupil = { northstar: Record<string, string> | null; coins: number; owned: string[]; equipped: Record<string, string>; calls: string[] };
const identity = (p: Pupil) => ({ v: 1, body_type: "neutral", skin_tone: "medium", hairstyle: "tousled", hair_color: "brown", chosen_at: "2026-06-01T00:00:00Z", ...(p.northstar ? { northstar: p.northstar } : {}) });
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
      if (pupil.coins < item.price) return j({ error: "Not enough coins" }, 400);
      pupil.coins -= item.price; pupil.owned.push(id);
      return j({ success: true, remaining_coins: pupil.coins });
    }
    if (p === "/rest/v1/rpc/equip_item") {
      const id = body().p_item_id; pupil.calls.push("equip:" + id);
      if (!pupil.owned.includes(id)) return j({ message: "Item not owned" }, 400);
      const slot = SHOP.find((i) => i.id === id)!.slot_type;
      pupil.equipped = { ...pupil.equipped, [slot]: id };
      return j({ slot });
    }
    if (p === "/rest/v1/rpc/unequip_item") { const s = body().p_slot_type; pupil.calls.push("unequip:" + s); const n = { ...pupil.equipped }; delete n[s]; pupil.equipped = n; return j(null); }
    if (p === "/rest/v1/rpc/set_avatar_northstar") { pupil.calls.push("set_avatar_northstar"); return j(identity(pupil)); }
    if (p.startsWith("/rest/v1/rpc/")) return j(null);
    if (p.startsWith("/rest/v1/profiles")) {
      const row = { id: UID, role: "student", name: "D", email: "d390@e.com", equipped_slots: pupil.equipped, active_title: null, active_theme: "default", avatar_gender: "neutral", avatar_identity: identity(pupil), grade: 5, selected_grade: 5, placement_band: 2, current_band: 2, xp: 420, coins: pupil.coins };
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
  const errs: string[] = [], warns: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "warning") warns.push(m.text()); });
  return { ctx, page, errs, warns };
}
/** A real page load every time: going to the URL the page already shows (only a #fragment) would not reload it, so reload instead. */
async function load(page: Page, url: string) {
  if (page.url() === url) await page.reload({ waitUntil: "domcontentloaded" });
  else await page.goto(url, { waitUntil: "domcontentloaded" });
}
const invCard = (page: Page, name: string) => page.locator("#inventoryGrid .item-card").filter({ hasText: name });
const openAvatar = async (page: Page, query = "", name = "Rød Kappe") => {
  await load(page, `${baseUrl}/avatar.html${query}#kategori=ryg`);
  await expect(invCard(page, name)).toBeVisible({ timeout: 30000 });
};
/** The browser serialises a transform's numbers in its own way (0.57520 → 0.5752): compare the numbers, not their spelling. */
const num = (s: string) => s.replace(/-?\d+(\.\d+)?/g, (n) => String(parseFloat(n)));
type Drawn = { path: string; leftOut: string | null; back: { src: string; item: string | null; art: string | null; behind: boolean; transform: string; origin: string; clip: string }[] };
/** What a surface's avatar element draws: its render path, the items it left out, and every back-item layer (old or new) with its placement. */
async function drawnOn(page: Page, url: string, el: string): Promise<Drawn> {
  if (url) await page.goto(`${baseUrl}/${url}`, { waitUntil: "domcontentloaded" });
  await expect.poll(() => page.evaluate((id) => { const e = document.getElementById(id); return !!e && !!e.dataset.avatarRenderPath && !!e.querySelector("img[data-c2-layer]"); }, el), { timeout: 30000 }).toBe(true);
  return page.evaluate((id) => {
    const e = document.getElementById(id)!;
    const imgs = Array.from(e.querySelectorAll("img")) as HTMLImageElement[];
    const base = imgs.find((i) => i.getAttribute("data-c2-layer") === "base");
    const z = (i: HTMLImageElement) => Number(getComputedStyle(i).zIndex);
    const back = imgs.filter((i) => /\/assets\/avatar-northstar-back\/|cape-red\.svg|galaxy-cape\.svg|wings-dragon\.svg/.test(i.getAttribute("src") || ""));
    return {
      path: e.dataset.avatarRenderPath as string,
      leftOut: e.getAttribute("data-northstar-left-out"),
      back: back.map((i) => ({ src: new URL(i.getAttribute("src") || "", location.href).pathname, item: i.getAttribute("data-northstar-item"), art: i.getAttribute("data-northstar-art"),
        behind: !!base && z(i) < z(base), transform: i.style.transform, origin: i.style.transformOrigin, clip: i.style.clipPath })),
    };
  }, el);
}
const SURFACES: [string, string][] = [["hub.html", "profileAvatar"], ["index.html", "avatar-display"]];
const outfitOf = (page: Page) => page.evaluate(async () => { const L: any = await import("/js/avatar-layers.js"); const o = L.northstarOutfitNow(); return o ? [o.top, o.bottom, o.shoes].join("+") + "|" + L.northstarHairNow() : null; });
const OUTFIT = "top-tee-hip-cream+bottom-capri-lightblue+shoes-sneakers-beige|h25d5-brown";
/** Icon fix (2026-12-04): an item card's icon on the new figure. Returns its picture (pathname) and whether the WHOLE drawing — every
 *  pixel with alpha > 0 of the approved layer, found here on a canvas — lies inside the square box as the card shows it (so the icon is
 *  the item itself, only cropped and scaled). */
async function iconOn(page: Page, box: string) {
  const el = page.locator(box);
  await expect(el).toBeVisible({ timeout: 30000 });
  await expect.poll(() => el.locator("img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth), { timeout: 30000 }).toBe(1024);
  return el.evaluate((b: HTMLElement) => {
    const i = b.querySelector("img") as HTMLImageElement, c = document.createElement("canvas");
    c.width = 1024; c.height = 1536; const x = c.getContext("2d")!; x.drawImage(i, 0, 0);
    const d = x.getImageData(0, 0, 1024, 1536).data; let x0 = 1024, x1 = -1, y0 = 1536, y1 = -1;
    for (let y = 0; y < 1536; y++) for (let k = 0; k < 1024; k++) if (d[(y * 1024 + k) * 4 + 3] > 0) { if (k < x0) x0 = k; if (k > x1) x1 = k; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const br = b.getBoundingClientRect(), ir = i.getBoundingClientRect(), s = ir.width / 1024;
    const L = ir.left - br.left + x0 * s, R = ir.left - br.left + (x1 + 1) * s, T = ir.top - br.top + y0 * s, B = ir.top - br.top + (y1 + 1) * s;
    return { src: new URL(i.src).pathname, square: Math.abs(br.width - br.height) < 1, inside: L >= -0.5 && T >= -0.5 && R <= br.width + 0.5 && B <= br.height + 0.5,
      fill: +(Math.max(R - L, B - T) / br.width).toFixed(2), aspect: +((ir.height / ir.width) / 1.5).toFixed(3) };
  });
}

test("D-390 Avatar, Hub and quiz: an owner puts each of the three on without buying again; the new drawing is drawn behind the new figure, outfit kept; Fjern removes it", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(420000);
  const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: ITEMS.map((i) => i.id), equipped: {}, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil);
  await openAvatar(page);
  expect(await page.evaluate(() => localStorage.getItem("avatar_northstar_back_art")), "no opt-in: the flag alone").toBe(null);
  for (const it of ITEMS) {
    await openAvatar(page);
    expect(await outfitOf(page)).toBe(OUTFIT);
    // the card's icon is the item itself: the approved layer the figure wears, only cropped and scaled (icon fix)
    const ic = await iconOn(page, `#inventoryGrid .ns-item-icon[data-northstar-icon='${it.id}']`);
    expect(ic, it.id + " Avatar card").toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
    expect(ic.fill, it.id + " fills the card").toBeGreaterThan(0.9);
    await page.locator(`.equip-btn[data-item-id='${it.id}']`).click();
    await expect(invCard(page, it.name).locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    expect(pupil.equipped).toEqual({ back: it.id });
    const want: Drawn = { path: "northstar", leftOut: null, back: [{ src: it.layer, item: it.id, art: "new", behind: true, transform: "", origin: "", clip: "" }] };
    await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).back.map((b) => b.art).join(), { timeout: 30000 }).toBe("new");
    expect(await drawnOn(page, "", "avatar-preview"), it.id + " on Avatar").toEqual(want);
    expect(await outfitOf(page)).toBe(OUTFIT);
    for (const [url, el] of SURFACES) {
      expect(await drawnOn(page, url, el), it.id + " on " + url).toEqual(want);
      expect(await outfitOf(page), url).toBe(OUTFIT);
    }
    await openAvatar(page);
    await invCard(page, it.name).locator(".unequip-btn").click();
    await expect(page.locator(`.equip-btn[data-item-id='${it.id}']`)).toBeEnabled({ timeout: 15000 });
    expect(pupil.equipped).toEqual({});
    await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).back.length, { timeout: 30000 }).toBe(0);
    expect(await outfitOf(page)).toBe(OUTFIT);
  }
  expect(pupil.calls).toEqual(ITEMS.flatMap((i) => ["equip:" + i.id, "unequip:back"]));
  expect(pupil.calls.some((c) => c.startsWith("buy:") || c === "set_avatar_northstar")).toBe(false);
  expect(pupil.owned).toEqual(ITEMS.map((i) => i.id));
  expect(pupil.coins).toBe(0);
  expect(errs).toEqual([]);
  await ctx.close();
});

test("D-390 today's figure is unchanged (the old picture, never the new drawing); an owner already wearing it on the new figure gets the new drawing by default", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(300000);
  for (const it of ITEMS) {
    // today's figure, drawings on: the old picture as today, full frame, no new file requested
    const old: Pupil = { northstar: null, coins: 0, owned: [it.id], equipped: { back: it.id }, calls: [] };
    const o = await openPage(browser, old);
    const asked: string[] = [];
    o.page.on("request", (r) => { if (r.url().includes("/assets/avatar-northstar-back/")) asked.push(r.url()); });
    await openAvatar(o.page, "", it.name);
    for (const [url, el] of [["", "avatar-preview"], ...SURFACES] as [string, string][]) {
      const d = await drawnOn(o.page, url, el);
      expect(d.path, url || "avatar").not.toBe("northstar");
      expect(d.back.map((b) => [b.src, b.art, b.transform, b.clip]), url || "avatar").toEqual([[it.legacy, null, "", ""]]);
    }
    await openAvatar(o.page, "", it.name);
    expect(await invCard(o.page, it.name).locator("img.item-thumb").evaluate((i: HTMLImageElement) => new URL(i.src).pathname), "today's card keeps the old picture").toBe(it.legacy);
    await expect(o.page.locator("#inventoryGrid .ns-item-icon")).toHaveCount(0);
    expect(asked, "today's figure never loads the new drawing").toEqual([]);
    expect(o.errs).toEqual([]);
    await o.ctx.close();
    // an existing owner already wearing it on the new figure, no opt-in, and even ?northstarryg=0: the new drawing on every surface,
    // with no call at all (no purchase, no equip, no figure change)
    const owner: Pupil = { northstar: { ...START }, coins: 0, owned: [it.id], equipped: { back: it.id }, calls: [] };
    const f = await openPage(browser, owner);
    await openAvatar(f.page, "?northstarryg=0", it.name);
    expect(await f.page.evaluate(() => localStorage.getItem("avatar_northstar_back_art"))).toBe(null);
    const want: Drawn = { path: "northstar", leftOut: null, back: [{ src: it.layer, item: it.id, art: "new", behind: true, transform: "", origin: "", clip: "" }] };
    for (const [url, el] of [["", "avatar-preview"], ...SURFACES] as [string, string][]) {
      expect(await drawnOn(f.page, url, el), it.id + " by default on " + (url || "avatar")).toEqual(want);
      expect(await outfitOf(f.page), url || "avatar").toBe(OUTFIT);
    }
    expect(owner.calls).toEqual([]);
    expect(owner.owned).toEqual([it.id]);
    expect(owner.equipped).toEqual({ back: it.id });
    expect(f.errs).toEqual([]);
    await f.ctx.close();
  }
});

test("D-390 Butik: on the new figure the three cards show the new picture with price and Køb unchanged; today's figure keeps the old paper doll", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(240000);
  const card = (page: Page, id: string) => page.locator(`.shop-card[data-item-id='${id}']`);
  const openShop = async (page: Page, query = "") => {
    await load(page, `${baseUrl}/shop.html${query}#kategori=ryg`);
    await expect(card(page, "cape-red")).toBeVisible({ timeout: 30000 });
  };
  {
    const pupil: Pupil = { northstar: { ...START }, coins: 1000, owned: ["galaxy-cape"], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    await openShop(page);
    for (const it of ITEMS) {
      // the item itself, cropped from the approved layer (icon fix) — not a picture of a figure
      const ic = await iconOn(page, `.shop-card[data-item-id='${it.id}'] .ns-item-icon`);
      expect(ic, it.id + " Butik card").toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
      expect(ic.fill, it.id + " fills the card").toBeGreaterThan(0.9);
      await expect(card(page, it.id).locator("img.ns-only-preview")).toHaveCount(0);
      await expect(card(page, it.id).locator(".ns-only-badge")).toHaveCount(0);
      await expect(card(page, it.id).locator("[data-action='goto-figure']")).toHaveCount(0);
    }
    await expect(card(page, "cape-red").locator(".price-tag")).toContainText("100");
    await expect(card(page, "wings-dragon").locator(".price-tag")).toContainText("850");
    await expect(card(page, "galaxy-cape").locator(".owned-indicator")).toBeVisible();
    await card(page, "cape-red").locator(".buy-btn").click();
    await expect(card(page, "cape-red").locator(".bought-success")).toBeVisible({ timeout: 15000 });
    expect(pupil.calls).toEqual(["buy:cape-red"]);
    expect(pupil.coins).toBe(900);
    // other items keep today's paper doll
    await expect(card(page, "aura-sky").locator("img.ns-only-preview, .ns-item-icon")).toHaveCount(0);
    expect(errs).toEqual([]);
    await ctx.close();
  }
  {
    // today's figure: the old paper doll with the old picture; the new picture is never shown
    const pupil: Pupil = { northstar: null, coins: 1000, owned: [], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    await openShop(page);
    for (const it of ITEMS) {
      await expect(card(page, it.id).locator("img.ns-only-preview, .ns-item-icon")).toHaveCount(0);
      await expect.poll(() => card(page, it.id).locator("img").evaluateAll((ims, s) => ims.some((i) => (i.getAttribute("src") || "").endsWith(s)), it.legacy), { timeout: 30000 }).toBe(true);
      await expect(card(page, it.id).locator(".buy-btn")).toBeVisible();
    }
    expect(errs).toEqual([]);
    await ctx.close();
  }
  {
    // ?northstarryg=0 cannot turn the drawings off: the new figure still sees the new pictures
    const pupil: Pupil = { northstar: { ...START }, coins: 1000, owned: [], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    await openShop(page, "?northstarryg=0");
    for (const it of ITEMS) await expect(card(page, it.id).locator(".ns-item-icon img")).toHaveAttribute("src", it.layer);
    expect(pupil.calls).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("D-390 Samling: on the new figure the three show the item itself from the approved layer, owned and not owned, small and large screens; today's figure keeps the old paper doll", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(240000);
  // owns Rød Kappe (worn) and Dragevinger; does not own Galakskappe
  for (const fig of ["new", "old"] as const) {
    const pupil: Pupil = { northstar: fig === "new" ? { ...START } : null, coins: 0, owned: ["cape-red", "wings-dragon"], equipped: { back: "cape-red" }, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    const asked: string[] = [];
    page.on("request", (q) => { const p = new URL(q.url()).pathname; if (p.startsWith("/assets/avatar-northstar-back/")) asked.push(p); });
    for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(vp);
      await load(page, `${baseUrl}/collection.html`);
      const cell = (id: string) => page.locator("#cosmeticsBody .coll-item").filter({ has: page.locator(`[data-northstar-icon='${id}'], img[src='${SHOP.find((i) => i.id === id)!.image_url}']`) });
      for (const it of ITEMS) {
        const owned = pupil.owned.includes(it.id), where = `${fig} ${vp.width}px ${it.id}`;
        if (fig === "new") {
          const ic = await iconOn(page, `#cosmeticsBody .ns-item-icon[data-northstar-icon='${it.id}']`);
          expect(ic, where).toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
          expect(ic.fill, where + " fills the card").toBeGreaterThan(0.9);
          await expect(cell(it.id).locator("img.coll-preview-layer"), where + ": no paper doll").toHaveCount(0);
        } else {
          await expect(cell(it.id).locator(".ns-item-icon"), where).toHaveCount(0);
          const srcs = await cell(it.id).locator("img.coll-preview-layer").evaluateAll((a) => a.map((i) => new URL((i as HTMLImageElement).src).pathname));
          expect(srcs[1], where + ": the old picture on the paper doll").toBe(it.legacy);
        }
        // ownership is shown as before: the name for an owned item, the locked silhouette for one not owned
        await expect(cell(it.id), where).toHaveClass(owned ? /^coll-item$/ : /coll-item--locked/);
        await expect(cell(it.id).locator(".coll-item-name"), where).toHaveText(owned ? it.name : "???");
      }
      if (fig === "new") {
        const op = await page.locator("#cosmeticsBody .ns-item-icon[data-northstar-icon='galaxy-cape']").evaluate((e) => getComputedStyle(e).opacity);
        expect(+op, "not owned: the faint locked silhouette").toBeLessThan(0.2);
      }
      await expect(page.locator("#cosmeticsBody .ns-item-icon"), "only the three").toHaveCount(fig === "new" ? 3 : 0);
    }
    if (fig === "old") expect(asked, "today's figure never loads the new drawing").toEqual([]);
    expect(pupil.calls, "Samling only reads").toEqual([]);
    expect(pupil.owned).toEqual(["cape-red", "wings-dragon"]);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("D-390 missing files: new file missing → the old picture with its tested placement; both missing → only the item left out, figure kept, logged; files back → the new drawing", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(420000);
  for (const it of ITEMS) {
    const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: [it.id], equipped: { back: it.id }, calls: [] };
    const { ctx, page, errs, warns } = await openPage(browser, pupil);
    await openAvatar(page, "", it.name);
    const missing = new Set<string>();
    await page.route("**/assets/**", (r) => (missing.has(new URL(r.request().url()).pathname) ? r.fulfill({ status: 404, body: "nf" }) : r.fallback()));

    // 1. the new file is missing: the old picture with its individually tested placement, on every surface
    missing.add(it.layer);
    const reserve: Drawn = { path: "northstar", leftOut: null, back: it.reserve.map((r) => ({ src: it.legacy, item: it.id, art: "reserve", behind: true, transform: num(r.transform), origin: "0px 0px", clip: (r.clipPath || "").replace(/(^|[ (])0(?=[ )])/g, "$10px") })) };
    await openAvatar(page, "", it.name);
    expect(await drawnOn(page, "", "avatar-preview"), it.id + " reserve on Avatar").toEqual(reserve);
    for (const [url, el] of SURFACES) expect(await drawnOn(page, url, el), it.id + " reserve on " + url).toEqual(reserve);
    expect(warns.some((w) => w.includes("new back layer failed to load") && w.includes(it.id))).toBe(true);

    // 2. the old picture is missing too: only the item is left out; the new figure, outfit and hairstyle stay; logged
    missing.add(it.legacy);
    const without: Drawn = { path: "northstar", leftOut: it.id, back: [] };
    await openAvatar(page, "", it.name);
    expect(await drawnOn(page, "", "avatar-preview"), it.id + " both missing on Avatar").toEqual(without);
    expect(await outfitOf(page)).toBe(OUTFIT);
    for (const [url, el] of SURFACES) {
      expect(await drawnOn(page, url, el), it.id + " both missing on " + url).toEqual(without);
      expect(await outfitOf(page), url).toBe(OUTFIT);
    }
    expect(warns.some((w) => w.includes("old picture failed to load too") && w.includes(it.id))).toBe(true);
    // ownership and equipment untouched: the card still says worn, and nothing was sent
    await openAvatar(page, "", it.name);
    await expect(invCard(page, it.name).locator(".unequip-btn")).toBeVisible();
    expect(pupil.equipped).toEqual({ back: it.id });
    expect(pupil.owned).toEqual([it.id]);

    // 3. the files work again: the next render shows the new drawing (nothing cached)
    missing.clear();
    const back: Drawn = { path: "northstar", leftOut: null, back: [{ src: it.layer, item: it.id, art: "new", behind: true, transform: "", origin: "", clip: "" }] };
    await openAvatar(page, "", it.name);
    expect(await drawnOn(page, "", "avatar-preview"), it.id + " back on Avatar").toEqual(back);
    for (const [url, el] of SURFACES) expect(await drawnOn(page, url, el), it.id + " back on " + url).toEqual(back);
    expect(pupil.calls).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});
