// D-397 — group 1 "Ansigt" on the new figure: Runde Briller, Heltemaske, Ninja-maske and Pandamaske A, opened to every pupil
// (NORTHSTAR_FACE_ART = true, the opening PR; merged off in f038ffe9), in the app's UI with a fictitious pupil (every Supabase call
// answered here; no real account, nothing written).
//   - No opt-in, even ?northstaransigt=0: an owner already wearing one on the new figure gets the new drawing by default on every surface,
//     with no call at all; today's figure keeps the old picture and never loads the new files.
//   - The remaining tests still set the (now ineffective) browser opt-in; they hold with or without it.
//   - Opt-in (?northstaransigt=1): an existing owner puts each on under Ansigt (equip_item only, never a purchase); the item is drawn INTO the
//     new figure after the head with the hairstyle's fringe on top; outfit and hairstyle unchanged; the same figure on Avatar, Hub, quiz and
//     Samling; a reload keeps it; Fjern takes it off.
//   - All 31 heads × the four items, pixel by pixel through the app's own renderer: nothing outside the item changes, the item shows where
//     no fringe is, the fringe (the head file's own hair) shows over it; glasses over a mask.
//   - Icons in Avatar, Butik and Samling are the approved front layer itself, cropped.
//   - A failing face file: only the face items are left out of that render (figure, clothes, hairstyle kept; ownership and equipment
//     untouched); the next render with the file back draws the item again.
import { test, expect, Route, Page, Browser } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REF = "tjzbehwfagiwpwodsgwg";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".json": "application/json", ".wav": "audio/wav" };
const FX = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "avatar", "fixtures", "northstar-face-art-d397", "approval-face-art-v1.json"), "utf8"));
type Item = { id: string; name: string; slot: string; legacy: string; layer: string };
const ITEMS: Item[] = FX.items.map((i: any) => ({ id: i.id, name: i.name.replace(/ \(.*\)$/, ""), slot: i.slot, legacy: i.legacy, layer: "/" + i.layer.file }));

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

const UID = "00000000-0000-4000-8000-000000000397";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "d397@e.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
function jwt() { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"); return b({ alg: "HS256", typ: "JWT" }) + "." + b({ sub: UID, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 2592000 }) + ".s"; }
const SESSION = { access_token: jwt(), token_type: "bearer", expires_in: 2592000, expires_at: Math.floor(Date.now() / 1000) + 2592000, refresh_token: "f", user: USER };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS" };

// the rows as they are in production: ids, prices, slots and image_url unchanged (the old SVG)
const SHOP = [
  { id: "glasses-round", name: "Runde Briller", price: 90, rarity: "common", type: "avatar", image_url: "/assets/avatar/glasses/glasses-round-basic-v1.svg", slot_type: "eyes", layer_order: 6 },
  { id: "ninja-mask", name: "Ninja-maske", price: 300, rarity: "uncommon", type: "avatar", image_url: "/assets/avatar/mask/ninja-mask.svg", slot_type: "face", layer_order: 5 },
  { id: "hero-mask", name: "Heltemaske", price: 350, rarity: "uncommon", type: "avatar", image_url: "/assets/avatar/mask/hero-mask.svg", slot_type: "face", layer_order: 5 },
  { id: "panda-mask", name: "Pandamaske", price: 750, rarity: "rare", type: "avatar", image_url: "/assets/avatar/mask/panda-mask.svg", slot_type: "face", layer_order: 5 },
  { id: "cape-red", name: "Rød Kappe", price: 100, rarity: "common", type: "avatar", image_url: "/assets/avatar/shirt/cape-red.svg", slot_type: "back", layer_order: -1 },
];
for (const it of ITEMS) it.name = SHOP.find((s) => s.id === it.id)!.name;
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
      const row = { id: UID, role: "student", name: "D", email: "d397@e.com", equipped_slots: pupil.equipped, active_title: null, active_theme: "default", avatar_gender: "neutral", avatar_identity: identity(pupil), grade: 5, selected_grade: 5, placement_band: 2, current_band: 2, xp: 420, coins: pupil.coins };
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
  if (optIn) await ctx.addInitScript(() => { localStorage.setItem("avatar_northstar_face_art", "1"); });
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
const openAvatar = async (page: Page, query = "", name = "Runde Briller") => {
  await load(page, `${baseUrl}/avatar.html${query}#kategori=ansigt`);
  await expect(invCard(page, name)).toBeVisible({ timeout: 30000 });
};
type Drawn = { path: string; leftOut: string | null; figure: string; faceImgs: number };
/** What a surface's avatar element draws: its render path, the items it left out, a hash of the composed figure's pixels (the face items
 *  are drawn INTO it), and how many separate layers show a face item (must be 0 on the new figure). */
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
    const faceImgs = Array.from(e.querySelectorAll("img")).filter((i) => /\/assets\/avatar\/(mask|glasses)\/|avatar-northstar-face/.test(i.getAttribute("src") || "")).length;
    return { path: e.dataset.avatarRenderPath as string, leftOut: e.getAttribute("data-northstar-left-out"), figure, faceImgs };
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

test("D-397 on by default: an owner already wearing a face item on the new figure gets the new drawing with no action (even ?northstaransigt=0); today's figure keeps the old picture", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(300000);
  for (const northstar of [{ ...START }, null]) {
    const pupil: Pupil = { northstar, coins: 0, owned: ITEMS.map((i) => i.id), equipped: { face: "panda-mask", eyes: "glasses-round" }, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    const asked: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/assets/avatar-northstar-face/")) asked.push(new URL(r.url()).pathname); });
    await openAvatar(page, "?northstaransigt=0", "Pandamaske");
    expect(await page.evaluate(() => localStorage.getItem("avatar_northstar_face_art")), "no opt-in").toBe(null);
    if (northstar) {
      const first = await drawnOn(page, "", "avatar-preview");
      expect(first).toMatchObject({ path: "northstar", leftOut: null, faceImgs: 0 });
      for (const [url, el] of SURFACES) {
        expect(await drawnOn(page, url, el), url + ": the same figure, with the mask and the glasses drawn in").toEqual(first);
        expect(await outfitOf(page), url).toBe(OUTFIT);
      }
      expect(asked).toEqual(expect.arrayContaining(["/assets/avatar-northstar-face/panda-mask-front-v1.png", "/assets/avatar-northstar-face/glasses-round-front-v1.png", "/assets/avatar-northstar-face/hairfront/head-h25n2-brown-v1.png"]));
      await openAvatar(page, "", "Pandamaske");
      await expect(page.locator("#inventoryGrid .ns-item-icon[data-northstar-icon='panda-mask'] img")).toHaveAttribute("src", "/assets/avatar-northstar-face/panda-mask-front-v1.png");
    } else {
      for (const [url, el] of [["", "avatar-preview"], ...SURFACES] as [string, string][]) {
        expect((await drawnOn(page, url, el)).path, (url || "avatar") + ": today's figure").not.toBe("northstar");
      }
      await openAvatar(page, "", "Pandamaske");
      await expect(page.locator("#inventoryGrid .ns-item-icon")).toHaveCount(0);
      expect(await invCard(page, "Pandamaske").locator("img.item-thumb").evaluate((i: HTMLImageElement) => new URL(i.src).pathname)).toBe("/assets/avatar/mask/panda-mask.svg");
      expect(asked, "today's figure never loads the new files").toEqual([]);
    }
    expect(pupil.calls, "no purchase, no equip, no figure change").toEqual([]);
    expect(pupil.equipped).toEqual({ face: "panda-mask", eyes: "glasses-round" });
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("D-397 opt-in: an owner puts each of the four on without buying; drawn into the new figure, the same on Avatar, Hub, quiz and Samling; reload keeps it; Fjern removes it", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(600000);
  const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: ITEMS.map((i) => i.id), equipped: {}, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil);
  await openAvatar(page, "?northstaransigt=1");
  expect(await page.evaluate(() => localStorage.getItem("avatar_northstar_face_art")), "the URL stores this browser's opt-in").toBe("1");
  const bare = await drawnOn(page, "", "avatar-preview");
  expect(bare).toMatchObject({ path: "northstar", leftOut: null, faceImgs: 0 });
  for (const it of ITEMS) {
    await openAvatar(page);
    expect(await outfitOf(page)).toBe(OUTFIT);
    const ic = await iconOn(page, `#inventoryGrid .ns-item-icon[data-northstar-icon='${it.id}']`);
    expect(ic, it.id + " Avatar card").toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
    await page.locator(`.equip-btn[data-item-id='${it.id}']`).click();
    await expect(invCard(page, it.name).locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    expect(pupil.equipped).toEqual({ [it.slot]: it.id });
    await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).figure, { timeout: 60000 }).not.toBe(bare.figure);
    const on = await drawnOn(page, "", "avatar-preview");
    expect(on, it.id + " on Avatar").toMatchObject({ path: "northstar", leftOut: null, faceImgs: 0 });
    for (const [url, el] of SURFACES) {
      expect(await drawnOn(page, url, el), it.id + " on " + url + ": the very same figure").toEqual(on);
      expect(await outfitOf(page), url).toBe(OUTFIT);
    }
    // a reload keeps it, with nothing saved
    await openAvatar(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(invCard(page, it.name).locator(".unequip-btn")).toBeVisible({ timeout: 30000 });
    expect(await drawnOn(page, "", "avatar-preview"), it.id + " after a reload").toEqual(on);
    await invCard(page, it.name).locator(".unequip-btn").click();
    await expect(page.locator(`.equip-btn[data-item-id='${it.id}']`)).toBeEnabled({ timeout: 15000 });
    expect(pupil.equipped).toEqual({});
    await expect.poll(async () => (await drawnOn(page, "", "avatar-preview")).figure, { timeout: 60000 }).toBe(bare.figure);
    expect(await outfitOf(page)).toBe(OUTFIT);
  }
  expect(pupil.calls).toEqual(ITEMS.flatMap((i) => ["equip:" + i.id, "unequip:" + i.slot]));
  expect(pupil.calls.some((c) => c.startsWith("buy:") || c === "set_avatar_northstar")).toBe(false);
  expect(pupil.owned).toEqual(ITEMS.map((i) => i.id));
  expect(errs).toEqual([]);
  await ctx.close();
});

test("D-397 all 31 heads × the four items, pixel by pixel through the app's renderer: nothing outside the item changes, the fringe stays over it; glasses over a mask", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(900000);
  const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: [], equipped: {}, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil, true);
  await openAvatar(page).catch(() => {});
  await load(page, `${baseUrl}/avatar.html#kategori=ansigt`);
  const res = await page.evaluate(async (items) => {
    const L: any = await import("/js/avatar-layers.js");
    const R: any = await import("/js/avatar-render-c2.js");
    const hairs = [...Object.keys(L.NORTHSTAR_HAIRS), ...Object.keys(L.NORTHSTAR_HAIRS_NH5B), ...Object.keys(L.NORTHSTAR_HAIRS_NH5C), ...Object.keys(L.NORTHSTAR_HAIRS_H25G1), ...Object.keys(L.NORTHSTAR_HAIRS_H25G2), ...Object.keys(L.NORTHSTAR_HAIRS_H25G4)];
    const px = async (src: string) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement("canvas"); c.width = 1024; c.height = 1536; const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(im, 0, 0); return x.getImageData(0, 0, 1024, 1536).data; };
    const render = async (hair: string, cosmetics: any[]) => {
      const el = document.createElement("div"); el.style.cssText = "position:absolute;left:-5000px;width:240px;height:360px"; document.body.appendChild(el);
      const ident = { v: 1, body_type: "neutral", skin_tone: "medium", hairstyle: "tousled", hair_color: "brown", northstar: { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair } };
      const path = await R.mountC2Avatar(el, ident, { cosmetics, surface: "avatar" });
      const base = el.querySelector("img[data-c2-layer='base']") as HTMLImageElement;
      const d = await px(base.src); const left = el.getAttribute("data-northstar-left-out"); el.remove();
      return { path, d, left };
    };
    const lay: Record<string, Uint8ClampedArray> = {};
    for (const it of items) lay[it.id] = await px(it.layer);
    const out: any[] = [];
    for (const hair of hairs) {
      const none = await render(hair, []);
      const fsrc = L.northstarHairFrontSrc(hair), F = fsrc ? await px(fsrc) : null;
      for (const it of items) {
        const r = await render(hair, [{ slot: it.slot, src: it.legacy, z: it.slot === "eyes" ? 55 : 50 }]);
        const I = lay[it.id]; let outside = 0, itemWrong = 0, hairWrong = 0, itemPx = 0, hairPx = 0;
        for (let i = 0; i < 1024 * 1536 * 4; i += 4) {
          const ia = I[i + 3], fa = F ? F[i + 3] : 0, dd = (A: ArrayLike<number>, B: ArrayLike<number>) => Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]), Math.abs(A[i + 3] - B[i + 3]));
          if (ia === 0) { if (dd(r.d, none.d) > 0) outside++; continue; }
          if (ia === 255 && fa === 0) { itemPx++; if (Math.max(Math.abs(r.d[i] - I[i]), Math.abs(r.d[i + 1] - I[i + 1]), Math.abs(r.d[i + 2] - I[i + 2])) > 1) itemWrong++; }
          if (ia === 255 && fa === 255) { hairPx++; if (Math.max(Math.abs(r.d[i] - F![i]), Math.abs(r.d[i + 1] - F![i + 1]), Math.abs(r.d[i + 2] - F![i + 2])) > 1) hairWrong++; }
        }
        out.push({ hair, id: it.id, path: r.path, left: r.left, outside, itemWrong, hairWrong, itemPx, hairPx });
      }
    }
    // glasses together with each mask, on four heads: the glasses' own pixels on top of the mask, the fringe over both
    const both: any[] = [];
    for (const hair of ["standard", "h25n2-brown", "nh5b-grey", "h25n7-grey"]) {
      const F = L.northstarHairFrontSrc(hair) ? await px(L.northstarHairFrontSrc(hair)) : null;
      for (const mask of ["hero-mask", "ninja-mask", "panda-mask"]) {
        const m = items.find((x: any) => x.id === mask), g = items.find((x: any) => x.id === "glasses-round");
        const r = await render(hair, [{ slot: "eyes", src: g.legacy, z: 55 }, { slot: "face", src: m.legacy, z: 50 }]);
        const G = lay["glasses-round"], M = lay[mask]; let glassesOver = 0, wrong = 0;
        for (let i = 0; i < 1024 * 1536 * 4; i += 4) {
          if (G[i + 3] === 255 && M[i + 3] === 255 && (!F || F[i + 3] === 0)) { glassesOver++; if (Math.max(Math.abs(r.d[i] - G[i]), Math.abs(r.d[i + 1] - G[i + 1]), Math.abs(r.d[i + 2] - G[i + 2])) > 1) wrong++; }
        }
        both.push({ hair, mask, path: r.path, left: r.left, glassesOver, wrong });
      }
    }
    return { heads: hairs.length, out, both };
  }, ITEMS);
  expect(res.heads).toBe(31);
  expect(res.out.length).toBe(124);
  for (const r of res.out) {
    expect(r, r.hair + " " + r.id).toMatchObject({ path: "northstar", left: null, outside: 0, itemWrong: 0, hairWrong: 0 });
    expect(r.itemPx, r.hair + " " + r.id + ": the item is visible").toBeGreaterThan(2000);
  }
  // the fringe lies over the item where the hair reaches it (masks over the forehead; never the ninja mask)
  expect(res.out.filter((r: any) => r.id === "panda-mask" && !r.hair.startsWith("nh5b")).every((r: any) => r.hairPx > 0)).toBe(true);
  for (const b of res.both) expect(b, b.hair + " glasses + " + b.mask).toMatchObject({ path: "northstar", left: null, wrong: 0 });
  expect(res.both.every((b: any) => b.glassesOver > 0)).toBe(true);
  expect(errs).toEqual([]);
  await ctx.close();
});

test("D-397 a failing face file: only the face items are left out (figure, outfit and hairstyle kept, nothing changed); with the file back the item is drawn again", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(420000);
  for (const failing of ["/assets/avatar-northstar-face/panda-mask-front-v1.png", "/assets/avatar-northstar-face/hairfront/head-h25n2-brown-v1.png"]) {
    // the reference figures, without and with the mask, in their own browser context
    const ref: Pupil = { northstar: { ...START }, coins: 0, owned: ["panda-mask"], equipped: {}, calls: [] };
    const r0 = await openPage(browser, ref, true);
    await openAvatar(r0.page, "", "Pandamaske");
    const bare = await drawnOn(r0.page, "", "avatar-preview");
    ref.equipped = { face: "panda-mask" };
    await r0.page.reload({ waitUntil: "domcontentloaded" });
    await expect(invCard(r0.page, "Pandamaske").locator(".unequip-btn")).toBeVisible({ timeout: 30000 });
    const on = await drawnOn(r0.page, "", "avatar-preview");
    expect(on.figure).not.toBe(bare.figure);
    expect(r0.errs).toEqual([]);
    await r0.ctx.close();
    // a fresh context (empty browser cache) in which the file fails from the very first request: the new figure without the item,
    // named and logged; owned and worn as before
    const pupil: Pupil = { northstar: { ...START }, coins: 0, owned: ["panda-mask"], equipped: { face: "panda-mask" }, calls: [] };
    const { ctx, page, errs, warns } = await openPage(browser, pupil, true);
    let refused = 0;
    await ctx.route("**" + failing, (r) => { refused++; return r.fulfill({ status: 404, body: "nf" }); });
    for (const [url, el] of [["avatar.html#kategori=ansigt", "avatar-preview"], ...SURFACES] as [string, string][]) {
      const d = await drawnOn(page, url, el);
      expect(d, failing + " on " + url).toEqual({ path: "northstar", leftOut: "panda-mask", figure: bare.figure, faceImgs: 0 });
      expect(await outfitOf(page)).toBe(OUTFIT);
    }
    expect(warns.some((w) => /face items left out of this render, figure kept \(D-397\): panda-mask/.test(w))).toBe(true);
    expect(refused, "the failing file was really requested and refused").toBeGreaterThan(0);
    // the file is back: the next render draws the item again
    await ctx.unroute("**" + failing);
    for (const [url, el] of [["avatar.html#kategori=ansigt", "avatar-preview"], ...SURFACES] as [string, string][]) {
      expect(await drawnOn(page, url, el), "back on " + url).toEqual(on);
    }
    expect(pupil.calls, "nothing was bought, equipped or removed").toEqual([]);
    expect(pupil.owned).toEqual(["panda-mask"]);
    expect(pupil.equipped).toEqual({ face: "panda-mask" });
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("D-397 icons: Butik and Samling show the approved front layer itself on the new figure (opt-in); today's figure keeps the old picture", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(300000);
  for (const fig of ["new", "old"] as const) {
    const pupil: Pupil = { northstar: fig === "new" ? { ...START } : null, coins: 0, owned: ["glasses-round", "panda-mask"], equipped: {}, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil, true);
    await load(page, `${baseUrl}/shop.html#kategori=ansigt`);
    const card = (id: string) => page.locator(`.shop-card[data-item-id='${id}']`);
    await expect(card("panda-mask")).toBeVisible({ timeout: 30000 });
    for (const it of ITEMS) {
      if (fig === "new") {
        const ic = await iconOn(page, `.shop-card[data-item-id='${it.id}'] .ns-item-icon`);
        expect(ic, it.id + " Butik").toMatchObject({ src: it.layer, square: true, inside: true, aspect: 1 });
        expect(ic.fill).toBeGreaterThan(0.9);
      } else {
        await expect(card(it.id).locator(".ns-item-icon")).toHaveCount(0);
      }
    }
    await expect(card("ninja-mask").locator(".price-tag")).toContainText("300");
    await load(page, `${baseUrl}/collection.html`);
    for (const it of ITEMS) {
      const cell = page.locator("#cosmeticsBody .coll-item").filter({ has: page.locator(`[data-northstar-icon='${it.id}'], img[src='${it.legacy}']`) });
      await expect(cell).toHaveCount(1, { timeout: 30000 });
      if (fig === "new") {
        const ic = await iconOn(page, `#cosmeticsBody [data-northstar-icon='${it.id}']`);
        expect(ic, it.id + " Samling").toMatchObject({ src: it.layer, inside: true, aspect: 1 });
      } else await expect(cell.locator(".ns-item-icon")).toHaveCount(0);
    }
    expect(pupil.calls).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }
});
