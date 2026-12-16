// D-398 — group 2 "Auraer" on the new figure: Ember-aura, Himmel-aura and Guld-aura, behind NORTHSTAR_AURA_ART (off; this browser's
// opt-in ?northstaraura=1), in the app's UI with a fictitious pupil (every Supabase call answered here; no real account, nothing written).
// The account itself (purchase, price, ownership, equip, switch, Fjern, a new login) is checked on the test pupil's account in the
// isolated stack by tests/northstar-aura-account.spec.ts.
//   - Off by default: an owner already wearing one on the new figure keeps today's picture (the old SVG), and the new files are never
//     loaded; today's figure never loads them either, even with the opt-in.
//   - Opt-in: an existing owner puts each on under Effekter (equip_item only, never a purchase), switches straight to the next one and takes
//     it off with Fjern. The aura is ONE layer behind the figure, over the figure's whole box; the composed figure (outfit, hairstyle,
//     face) is pixel for pixel the one without an aura; the same on Avatar, Hub, quiz and Samling; a reload keeps it. Arkane aura keeps
//     its old picture.
//   - Five hairstyle/outfit combinations through the app's own renderer: the new layer behind an unchanged figure.
//   - A failing aura file: the old picture over the whole frame; both failing: only the aura is left out (figure, outfit, hairstyle
//     kept; ownership and equipment untouched); the next render with the files back draws the new aura again.
//   - Icons in Avatar, Butik and Samling are the approved layer itself, cropped; price and buy button as before.
import { test, expect, Route, Page, Browser } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REF = "tjzbehwfagiwpwodsgwg";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".json": "application/json", ".wav": "audio/wav" };
const FX = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "avatar", "fixtures", "northstar-aura-art-d398", "approval-aura-art-v1.json"), "utf8"));
type Item = { id: string; name: string; legacy: string; layer: string };
const ITEMS: Item[] = FX.items.map((i: any) => ({ id: i.id, name: i.name, legacy: i.legacy, layer: "/" + i.layer.file }));
const ARCANE = "/assets/avatar/aura/aura-arcane.svg";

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

const UID = "00000000-0000-4000-8000-000000000398";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "d398@e.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
function jwt() { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"); return b({ alg: "HS256", typ: "JWT" }) + "." + b({ sub: UID, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 2592000 }) + ".s"; }
const SESSION = { access_token: jwt(), token_type: "bearer", expires_in: 2592000, expires_at: Math.floor(Date.now() / 1000) + 2592000, refresh_token: "f", user: USER };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS" };

// the rows as they are in production (read 2026-12-16): ids, prices, slots and image_url unchanged (the old SVG)
const SHOP = [
  { id: "aura-ember", name: "Ember-aura", price: 150, rarity: "common", type: "avatar", image_url: "/assets/avatar/aura/aura-ember.svg", slot_type: "aura", layer_order: -2 },
  { id: "aura-sky", name: "Himmel-aura", price: 350, rarity: "uncommon", type: "avatar", image_url: "/assets/avatar/aura/aura-sky.svg", slot_type: "aura", layer_order: -2 },
  { id: "aura-arcane", name: "Arkane aura", price: 800, rarity: "rare", type: "avatar", image_url: ARCANE, slot_type: "aura", layer_order: -2 },
  { id: "aura-gold", name: "Guld-aura", price: 2500, rarity: "legendary", type: "avatar", image_url: "/assets/avatar/aura/aura-gold.svg", slot_type: "aura", layer_order: -2 },
  { id: "cape-red", name: "Rød Kappe", price: 100, rarity: "common", type: "avatar", image_url: "/assets/avatar/shirt/cape-red.svg", slot_type: "back", layer_order: -1 },
];
const START = { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "h25n2-brown" };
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
    if (p === "/functions/v1/buy-item") { pupil.calls.push("buy:" + body().item_id); return j({ error: "not in this test" }, 400); }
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
      const row = { id: UID, role: "student", name: "D", email: "d398@e.com", equipped_slots: pupil.equipped, active_title: null, active_theme: "default", avatar_gender: "neutral", avatar_identity: identity(pupil), grade: 5, selected_grade: 5, placement_band: 2, current_band: 2, xp: 420, coins: pupil.coins };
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
async function openPage(browser: Browser, pupil: Pupil, optIn = false) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: "reduce" });
  await ctx.route("**://*.supabase.co/**", routeFor(pupil));
  await ctx.addInitScript(([k, s]: [string, any]) => { localStorage.setItem(k, JSON.stringify(s)); }, [`sb-${REF}-auth-token`, SESSION]);
  if (optIn) await ctx.addInitScript(() => { localStorage.setItem("avatar_northstar_aura_art", "1"); });
  const page: Page = await ctx.newPage();
  const errs: string[] = [], warns: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "warning") warns.push(m.text()); });
  return { ctx, page, errs, warns };
}
async function load(page: Page, url: string) {
  if (page.url() === url) await page.reload({ waitUntil: "domcontentloaded" });
  else await page.goto(url, { waitUntil: "domcontentloaded" });
}
const invCard = (page: Page, name: string) => page.locator("#inventoryGrid .item-card").filter({ hasText: name });
const openAvatar = async (page: Page, query = "", name = "Ember-aura") => {
  await load(page, `${baseUrl}/avatar.html${query}#kategori=effekter`);
  await expect(invCard(page, name)).toBeVisible({ timeout: 30000 });
};
type Drawn = { path: string; leftOut: string | null; figure: string; aura: string | null; art: string | null; auras: number; behind: boolean | null; sameBox: boolean | null };
/** What a surface's avatar element draws: its render path, the items it left out, a hash of the composed figure's pixels, the aura layer's
 *  file (and whether it is the new drawing or the reserve), how many aura layers there are, whether the aura lies behind the figure and
 *  over the figure's whole box. */
async function drawnOn(page: Page, url: string, el: string): Promise<Drawn> {
  if (url) await page.goto(`${baseUrl}/${url}`, { waitUntil: "domcontentloaded" });
  await expect.poll(() => page.evaluate((id) => { const e = document.getElementById(id); return !!e && !!e.dataset.avatarRenderPath && !!e.querySelector("img[data-c2-layer]") && e.hasAttribute("data-avatar-rendered"); }, el), { timeout: 60000 }).toBe(true);
  return page.evaluate(async (id) => {
    const e = document.getElementById(id)!;
    const base = e.querySelector("img[data-c2-layer='base']") as HTMLImageElement | null;
    let figure = "";
    if (base && e.dataset.avatarRenderPath === "northstar") {
      await base.decode().catch(() => {});
      const c = document.createElement("canvas"); c.width = 1024; c.height = 1536; const x = c.getContext("2d")!; x.drawImage(base, 0, 0);
      const d = x.getImageData(0, 0, 1024, 1536).data;
      figure = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", d))).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
    }
    const auras = (Array.from(e.querySelectorAll("img")) as HTMLImageElement[]).filter((i) => /\/assets\/avatar\/aura\/|\/assets\/avatar-northstar-aura\//.test(i.getAttribute("src") || ""));
    const a = auras[0] || null, z = (i: HTMLElement) => Number(getComputedStyle(i).zIndex);
    const rb = base?.getBoundingClientRect(), ra = a?.getBoundingClientRect();
    return { path: e.dataset.avatarRenderPath as string, leftOut: e.getAttribute("data-northstar-left-out"), figure,
      aura: a ? new URL(a.src).pathname : null, art: a ? a.getAttribute("data-northstar-art") : null, auras: auras.length,
      behind: a && base ? z(a) < z(base) : null,
      sameBox: a && rb && ra ? Math.abs(rb.left - ra.left) < 1 && Math.abs(rb.top - ra.top) < 1 && Math.abs(rb.width - ra.width) < 1 && Math.abs(rb.height - ra.height) < 1 : null };
  }, el);
}
const SURFACES: [string, string][] = [["hub.html", "profileAvatar"], ["index.html", "avatar-display"], ["collection.html", "heroAvatar"]];
const outfitOf = (page: Page) => page.evaluate(async () => { const L: any = await import("/js/avatar-layers.js"); const o = L.northstarOutfitNow(); return o ? [o.top, o.bottom, o.shoes].join("+") + "|" + L.northstarHairNow() : null; });
const OUTFIT = "top-tee-hip-cream+bottom-capri-lightblue+shoes-sneakers-beige|h25n2-brown";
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

test("D-398 off by default: an owner wearing an aura on the new figure keeps today's picture and the new files are never loaded; today's figure never loads them, even with the opt-in", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(300000);
  for (const [northstar, optIn] of [[{ ...START }, false], [null, true]] as [Record<string, string> | null, boolean][]) {
    const pupil: Pupil = { northstar, coins: 0, owned: ITEMS.map((i) => i.id), equipped: { aura: "aura-gold" }, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil, optIn);
    const asked: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/assets/avatar-northstar-aura/")) asked.push(new URL(r.url()).pathname); });
    await openAvatar(page, "", "Guld-aura");
    for (const [url, el] of [["", "avatar-preview"], ...SURFACES] as [string, string][]) {
      const d = await drawnOn(page, url, el);
      if (northstar) expect(d, (url || "avatar") + ": the new figure with today's aura picture").toMatchObject({ path: "northstar", leftOut: null, aura: "/assets/avatar/aura/aura-gold.svg", auras: 1, behind: true });
      else expect(d.path, (url || "avatar") + ": today's figure").not.toBe("northstar");
    }
    await openAvatar(page, "", "Guld-aura");
    await expect(page.locator("#inventoryGrid .ns-item-icon[data-northstar-icon^='aura-']")).toHaveCount(0);
    expect(await invCard(page, "Guld-aura").locator("img.item-thumb").evaluate((i: HTMLImageElement) => new URL(i.src).pathname)).toBe("/assets/avatar/aura/aura-gold.svg");
    expect(asked, "the new aura files are never loaded").toEqual([]);
    expect(pupil.calls, "no purchase, no equip, no figure change").toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("D-398 opt-in: an owner puts each aura on without buying, switches straight to the next, and Fjern removes it; one layer behind an unchanged figure, the same on Avatar, Hub, quiz and Samling; reload keeps it; Arkane aura unchanged", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(600000);
  const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: [...ITEMS.map((i) => i.id), "aura-arcane"], equipped: {}, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil);
  await openAvatar(page, "?northstaraura=1");
  expect(await page.evaluate(() => localStorage.getItem("avatar_northstar_aura_art")), "the URL stores this browser's opt-in").toBe("1");
  const bare = await drawnOn(page, "", "avatar-preview");
  expect(bare).toMatchObject({ path: "northstar", leftOut: null, aura: null, auras: 0 });
  for (const it of ITEMS) {
    // the card is the approved layer itself, cropped
    await openAvatar(page);
    const ic = await iconOn(page, `#inventoryGrid .ns-item-icon[data-northstar-icon='${it.id}']`);
    expect(ic, it.id + " Avatar card").toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
    // Udstyr straight over the aura worn before (a switch: one aura slot, replaced)
    await page.locator(`.equip-btn[data-item-id='${it.id}']`).click();
    await expect(invCard(page, it.name).locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    expect(pupil.equipped).toEqual({ aura: it.id });
    await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).aura, { timeout: 60000 }).toBe(it.layer);
    const on = await drawnOn(page, "", "avatar-preview");
    expect(on, it.id + " on Avatar: the new drawing, one layer behind the figure, over its whole box; the figure unchanged").toEqual({ ...bare, aura: it.layer, art: "new", auras: 1, behind: true, sameBox: true });
    for (const [url, el] of SURFACES) {
      expect(await drawnOn(page, url, el), it.id + " on " + url + ": the very same").toEqual(on);
      expect(await outfitOf(page), url).toBe(OUTFIT);
    }
    await openAvatar(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(invCard(page, it.name).locator(".unequip-btn")).toBeVisible({ timeout: 30000 });
    expect(await drawnOn(page, "", "avatar-preview"), it.id + " after a reload").toEqual(on);
  }
  // Arkane aura is not part of the group: today's picture, also with the opt-in
  await page.locator(".equip-btn[data-item-id='aura-arcane']").click();
  await expect(invCard(page, "Arkane aura").locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).aura, { timeout: 60000 }).toBe(ARCANE);
  expect(await drawnOn(page, "", "avatar-preview")).toMatchObject({ path: "northstar", figure: bare.figure, aura: ARCANE, auras: 1, behind: true });
  // Fjern: no aura, the figure exactly as before
  await invCard(page, "Arkane aura").locator(".unequip-btn").click();
  await expect(page.locator(".equip-btn[data-item-id='aura-arcane']")).toBeEnabled({ timeout: 15000 });
  expect(pupil.equipped).toEqual({});
  await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).auras, { timeout: 60000 }).toBe(0);
  expect(await drawnOn(page, "", "avatar-preview")).toEqual(bare);
  expect(await outfitOf(page)).toBe(OUTFIT);
  expect(pupil.calls).toEqual([...ITEMS.map((i) => "equip:" + i.id), "equip:aura-arcane", "unequip:aura"]);
  expect(pupil.owned).toEqual([...ITEMS.map((i) => i.id), "aura-arcane"]);
  expect(errs).toEqual([]);
  await ctx.close();
});

test("D-398 five hairstyle and outfit combinations through the app's renderer: the new aura behind a figure that is pixel for pixel the one without it", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(600000);
  const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: [], equipped: {}, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil, true);
  await load(page, `${baseUrl}/avatar.html#kategori=effekter`);
  const COMBOS = [
    { top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "standard" },
    { top: "top-sweater-ls2-block-stripes", pants: "bottom-skirt-sand", shoes: "shoes-boots-laceup-black", hair: "h25n9-brown" },
    { top: "top-tank-navy", pants: "bottom-trousers-square-olive", shoes: "shoes-ankleboots-brown", hair: "h25n7-grey" },
    { top: "top-tee-hip-cream", pants: "bottom-trousers-square-olive", shoes: "shoes-boots-laceup-black", hair: "nh4-grey" },
    { top: "top-tank-navy", pants: "bottom-skirt-sand", shoes: "shoes-sneakers-beige", hair: "h25v5-brown" },
  ];
  const res = await page.evaluate(async ([items, combos]) => {
    const R: any = await import("/js/avatar-render-c2.js");
    const hash = async (src: string) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement("canvas"); c.width = 1024; c.height = 1536; const x = c.getContext("2d")!; x.drawImage(im, 0, 0); return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", x.getImageData(0, 0, 1024, 1536).data))).slice(0, 12).join(","); };
    const render = async (o: any, cosmetics: any[]) => {
      const el = document.createElement("div"); el.style.cssText = "position:absolute;left:-5000px;width:240px;height:360px"; document.body.appendChild(el);
      const ident = { v: 1, body_type: "neutral", skin_tone: "medium", hairstyle: "tousled", hair_color: "brown", northstar: { outfit: "FRI", ...o } };
      const path = await R.mountC2Avatar(el, ident, { cosmetics, surface: "avatar" });
      const base = el.querySelector("img[data-c2-layer='base']") as HTMLImageElement;
      const aura = el.querySelector("img[data-northstar-item]") as HTMLImageElement | null;
      const out = { path, figure: await hash(base.src), aura: aura ? new URL(aura.src).pathname : null, art: aura?.getAttribute("data-northstar-art") ?? null,
        behind: aura ? Number(aura.style.zIndex) < Number(base.style.zIndex) : null, left: el.getAttribute("data-northstar-left-out") };
      el.remove(); return out;
    };
    const out: any[] = [];
    for (const o of combos) {
      const none = await render(o, []);
      for (const it of items) out.push({ hair: o.hair, id: it.id, none: none.figure, ...(await render(o, [{ slot: "aura", src: it.legacy, z: -30 }])), want: it.layer });
    }
    return out;
  }, [ITEMS, COMBOS] as [Item[], any[]]);
  expect(res.length).toBe(15);
  for (const r of res) {
    expect(r, r.hair + " " + r.id).toMatchObject({ path: "northstar", left: null, aura: r.want, art: "new", behind: true });
    expect(r.figure, r.hair + " " + r.id + ": the figure (outfit, hairstyle, face) is unchanged by the aura").toBe(r.none);
  }
  expect(errs).toEqual([]);
  await ctx.close();
});

test("D-398 a failing aura file: the old picture over the whole frame; both failing: only the aura is left out (figure, outfit and hairstyle kept); with the files back the new aura is drawn again", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(420000);
  const it = ITEMS[0];
  // the reference figure without an aura, in its own context
  const ref: Pupil = { northstar: { ...START }, coins: 0, owned: [it.id], equipped: {}, calls: [] };
  const r0 = await openPage(browser, ref, true);
  await openAvatar(r0.page);
  const bare = await drawnOn(r0.page, "", "avatar-preview");
  await r0.ctx.close();
  // a fresh context (empty browser cache) in which the files fail from the very first request
  const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: [it.id], equipped: { aura: it.id }, calls: [] };
  const { ctx, page, errs, warns } = await openPage(browser, pupil, true);
  let refused = 0;
  const refuse = (r: Route) => { refused++; return r.fulfill({ status: 404, body: "nf" }); };
  await ctx.route("**" + it.layer, refuse);
  for (const [url, el] of [["avatar.html#kategori=effekter", "avatar-preview"], ...SURFACES] as [string, string][]) {
    expect(await drawnOn(page, url, el), "new file failing on " + url).toEqual({ ...bare, aura: it.legacy, art: "reserve", auras: 1, behind: true, sameBox: true });
  }
  expect(warns.some((w) => /new aura layer failed to load → old aura picture \(D-398\): aura-ember/.test(w))).toBe(true);
  expect(refused, "the new file was really requested and refused").toBeGreaterThan(0);
  await ctx.route("**" + it.legacy, refuse);
  for (const [url, el] of [["avatar.html#kategori=effekter", "avatar-preview"], ...SURFACES] as [string, string][]) {
    expect(await drawnOn(page, url, el), "both failing on " + url).toEqual({ ...bare, leftOut: it.id });
    expect(await outfitOf(page)).toBe(OUTFIT);
  }
  expect(warns.some((w) => /item left out of this render, figure kept \(D-398\): aura-ember/.test(w))).toBe(true);
  await ctx.unroute("**" + it.layer); await ctx.unroute("**" + it.legacy);
  for (const [url, el] of [["avatar.html#kategori=effekter", "avatar-preview"], ...SURFACES] as [string, string][]) {
    expect(await drawnOn(page, url, el), "back on " + url).toEqual({ ...bare, aura: it.layer, art: "new", auras: 1, behind: true, sameBox: true });
  }
  expect(pupil.calls, "nothing was bought, equipped or removed").toEqual([]);
  expect(pupil.owned).toEqual([it.id]);
  expect(pupil.equipped).toEqual({ aura: it.id });
  expect(errs).toEqual([]);
  await ctx.close();
});

test("D-398 icons: Butik and Samling show the approved aura layer itself on the new figure (opt-in), price and buy button as before; today's figure keeps the old picture", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(300000);
  for (const fig of ["new", "old"] as const) {
    const pupil: Pupil = { northstar: fig === "new" ? { ...START } : null, coins: 0, owned: ["aura-ember", "aura-gold"], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil, true);
    await load(page, `${baseUrl}/shop.html#kategori=effekter`);
    const card = (id: string) => page.locator(`.shop-card[data-item-id='${id}']`);
    await expect(card("aura-sky")).toBeVisible({ timeout: 30000 });
    for (const it of ITEMS) {
      if (fig === "new") {
        const ic = await iconOn(page, `.shop-card[data-item-id='${it.id}'] .ns-item-icon`);
        expect(ic, it.id + " Butik").toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
        expect(ic.fill).toBeGreaterThan(0.9);
      } else {
        await expect(card(it.id).locator(".ns-item-icon")).toHaveCount(0);
      }
    }
    await expect(card("aura-arcane").locator(".ns-item-icon")).toHaveCount(0);
    // price and buy button as before (the purchase itself is the account spec's)
    await expect(card("aura-sky").locator(".price-tag")).toContainText("350");
    await card("aura-sky").locator(".buy-btn").click();
    await expect.poll(() => pupil.calls.slice()).toEqual(["buy:aura-sky"]);
    await load(page, `${baseUrl}/collection.html`);
    for (const it of ITEMS) {
      const cell = page.locator("#cosmeticsBody .coll-item").filter({ has: page.locator(`[data-northstar-icon='${it.id}'], img[src='${it.legacy}']`) });
      await expect(cell).toHaveCount(1, { timeout: 30000 });
      if (fig === "new") {
        const ic = await iconOn(page, `#cosmeticsBody [data-northstar-icon='${it.id}']`);
        expect(ic, it.id + " Samling").toMatchObject({ src: it.layer, inside: true, aspect: 1 });
      } else await expect(cell.locator(".ns-item-icon")).toHaveCount(0);
    }
    expect(pupil.calls).toEqual(["buy:aura-sky"]);
    expect(pupil.owned).toEqual(["aura-ember", "aura-gold"]);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});
