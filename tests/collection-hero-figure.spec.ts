// Samling's hero card (collection.html) shows the pupil's current figure: the same drawing as Hub, from the same shared renderer
// (mountC2Avatar), with the stored clothes, hairstyle and equipment. Run in the app's UI with a fictitious pupil (every Supabase call is
// answered here; no real account, nothing written).
//   - The new figure (Northstar) with different hairstyles, capes, wings, Nattekappe and an aura; today's figure (R2 and C2) with its own
//     choices; a slot the new figure does not support. Layer for layer the card equals Hub's figure, and the composed Northstar picture is
//     the same file, byte for byte.
//   - It survives a reload, fits on 390 px and 1280 px, and the page saves nothing.
import { test, expect, Route, Page, Browser } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REF = "tjzbehwfagiwpwodsgwg";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".json": "application/json", ".wav": "audio/wav" };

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

const UID = "00000000-0000-4000-8000-000000000391";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "helt@e.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
function jwt() { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"); return b({ alg: "HS256", typ: "JWT" }) + "." + b({ sub: UID, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 2592000 }) + ".s"; }
const SESSION = { access_token: jwt(), token_type: "bearer", expires_in: 2592000, expires_at: Math.floor(Date.now() / 1000) + 2592000, refresh_token: "f", user: USER };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS" };

const SHOP = [
  { id: "cape-red", name: "Rød Kappe", price: 100, rarity: "common", type: "avatar", image_url: "/assets/avatar/shirt/cape-red.svg", slot_type: "back", layer_order: -1 },
  { id: "galaxy-cape", name: "Galakskappe", price: 750, rarity: "rare", type: "avatar", image_url: "/assets/avatar/shirt/galaxy-cape.svg", slot_type: "back", layer_order: -1 },
  { id: "wings-dragon", name: "Dragevinger", price: 850, rarity: "rare", type: "avatar", image_url: "/assets/avatar/body/wings-dragon.svg", slot_type: "back", layer_order: -1 },
  { id: "cape-nattekappe", name: "Nattekappe", price: 600, rarity: "rare", type: "avatar", image_url: "/assets/avatar-northstar-cape/nattekappe-back-v1.png", slot_type: "back", layer_order: -1 },
  { id: "crown-golden", name: "Guldkrone", price: 500, rarity: "legendary", type: "avatar", image_url: "/assets/avatar/hat/crown-golden.svg", slot_type: "headwear", layer_order: 4 },
  { id: "aura-sky", name: "Himmelaura", price: 50, rarity: "common", type: "avatar", image_url: "/assets/avatar/aura/aura-sky.svg", slot_type: "aura", layer_order: -2 },
];
type Pupil = { identity: any; equipped: Record<string, string>; calls: string[] };
const OLD = { v: 1, body_type: "neutral", skin_tone: "medium", hairstyle: "tousled", hair_color: "brown", chosen_at: "2026-06-01T00:00:00Z" };
const ns = (hair?: string) => ({ ...OLD, northstar: { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", ...(hair ? { hair } : {}) } });
/** Every request that could write (anything but GET/OPTIONS on the API) is recorded. */
function routeFor(pupil: Pupil) {
  return async (r: Route) => {
    const req = r.request();
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    const p = new URL(req.url()).pathname;
    const wo = ((req.headers()["accept"]) || "").includes("vnd.pgrst.object");
    const j = (b: any, status = 200) => r.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(b) });
    if (p.startsWith("/auth/v1/user")) return j(USER);
    if (p.startsWith("/auth/v1/token")) return j(SESSION);
    if (req.method() !== "GET") pupil.calls.push(req.method() + " " + p);
    if (p.startsWith("/rest/v1/rpc/")) return j(null);
    if (p.startsWith("/rest/v1/profiles")) {
      const row = { id: UID, role: "student", name: "H", email: "helt@e.com", equipped_slots: pupil.equipped, active_title: null, active_theme: "default", avatar_gender: "neutral", avatar_identity: pupil.identity, grade: 5, selected_grade: 5, placement_band: 2, current_band: 2, xp: 420, coins: 0 };
      return j(wo ? row : [row]);
    }
    if (p.startsWith("/rest/v1/student_progress")) return j([{ student_id: UID, xp: 420, coins: 0 }]);
    if (p.startsWith("/rest/v1/user_items")) return j(Object.values(pupil.equipped).map((id) => ({ item_id: id })));
    if (p.startsWith("/rest/v1/shop_items")) return j(SHOP);
    return j([]);
  };
}
async function openPage(browser: Browser, pupil: Pupil) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await ctx.route("**://*.supabase.co/**", routeFor(pupil));
  await ctx.addInitScript(([k, s]: [string, any]) => { localStorage.setItem(k, JSON.stringify(s)); }, [`sb-${REF}-auth-token`, SESSION]);
  const page: Page = await ctx.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && m.text().includes("[collection]")) errs.push(m.text()); });
  return { ctx, page, errs };
}
type Figure = { path: string; layers: { kind: string; src: string; z: string; transform: string; clip: string; hair: string }[]; loaded: boolean };
/** The finished figure in an avatar element: every layer bottom-up. The composed Northstar picture is named by the sha256 of its file. */
async function figureIn(page: Page, el: string): Promise<Figure> {
  await expect(page.locator("#" + el + "[data-avatar-rendered='1']")).toBeAttached({ timeout: 45000 });
  return page.evaluate(async (id) => {
    const e = document.getElementById(id)!;
    const name = async (src: string) => {
      if (!src) return "";
      if (!src.startsWith("blob:")) return new URL(src, location.href).pathname;
      const h = await crypto.subtle.digest("SHA-256", await (await fetch(src)).arrayBuffer());
      return "composed:" + Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
    };
    const layers: any[] = [];
    for (const n of Array.from(e.querySelectorAll("[data-c2-layer], .avatar-expr-overlay")) as HTMLElement[]) {
      const img = (n.tagName === "IMG" ? n : n.querySelector("img")) as HTMLImageElement | null;
      layers.push({ kind: n.getAttribute("data-c2-layer") || "expression", src: img ? await name(img.getAttribute("src") || "") : n.querySelector("svg") ? "inline svg" : "", z: n.style.zIndex, transform: n.style.transform, clip: n.style.clipPath,
        hair: n.style.getPropertyValue("--hair-base") + "|" + n.style.backgroundColor });
    }
    const imgs = Array.from(e.querySelectorAll("img")) as HTMLImageElement[];
    return { path: e.dataset.avatarRenderPath as string, layers: layers.sort((a, b) => Number(a.z) - Number(b.z) || (a.kind < b.kind ? -1 : 1)), loaded: imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0) };
  }, el);
}
const open = (page: Page, url: string) => page.goto(`${baseUrl}/${url}`, { waitUntil: "domcontentloaded" });
/** Opening Samling may call only the prestige function it has always called; nothing else may write. */
const ALLOWED = "POST /rest/v1/rpc/recalculate_prestige";

type Case = { name: string; identity: any; equipped: Record<string, string>; path?: string; has?: string[]; hasNot?: string[] };
const BACK = (id: string) => `/assets/avatar-northstar-back/${id}-back-v1.png`;
const CASES: Case[] = [
  { name: "new figure, standard hair, no equipment", identity: ns(), equipped: {}, path: "northstar" },
  { name: "new figure, big afro, Rød Kappe", identity: ns("h25n7-grey"), equipped: { back: "cape-red" }, path: "northstar", has: [BACK("cape-red")] },
  { name: "new figure, long braids, Galakskappe", identity: ns("h25d5-brown"), equipped: { back: "galaxy-cape" }, path: "northstar", has: [BACK("galaxy-cape")] },
  { name: "new figure, long straight hair, Dragevinger and an aura", identity: ns("h25n9-brown"), equipped: { back: "wings-dragon", aura: "aura-sky" }, path: "northstar", has: [BACK("wings-dragon"), "/assets/avatar/aura/aura-sky.svg"] },
  { name: "new figure, top knot, Nattekappe", identity: ns("nh5b-grey"), equipped: { back: "cape-nattekappe" }, path: "northstar", has: ["/assets/avatar-northstar-cape/nattekappe-back-v1.png"] },
  { name: "a Northstar pupil wearing a crown keeps today's whole figure, as on Hub", identity: ns("h25d5-brown"), equipped: { headwear: "crown-golden" } },
  { name: "today's figure, medium skin, Dragevinger", identity: OLD, equipped: { back: "wings-dragon" }, has: ["/assets/avatar/body/wings-dragon.svg"], hasNot: [BACK("wings-dragon")] },
  { name: "today's figure, medium skin, crown and Rød Kappe", identity: OLD, equipped: { headwear: "crown-golden", back: "cape-red" }, hasNot: [BACK("cape-red")] },
  { name: "today's figure, dark skin, long black hair, Galakskappe", identity: { ...OLD, body_type: "female", skin_tone: "dark", hairstyle: "long", hair_color: "black" }, equipped: { back: "galaxy-cape" }, path: "c2", has: ["/assets/avatar/shirt/galaxy-cape.svg", "/assets/avatar/expressions/expr-neutral.svg"] },
  { name: "today's figure never draws Nattekappe", identity: OLD, equipped: { back: "cape-nattekappe" }, hasNot: ["/assets/avatar-northstar-cape/nattekappe-back-v1.png"] },
  { name: "a pupil with no stored figure", identity: null, equipped: {} },
];
const seen = new Map<string, string>();
for (const c of CASES) {
  test(`Samling hero card = Hub's figure: ${c.name}`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "UI dedup");
    test.setTimeout(120000);
    const pupil: Pupil = { identity: c.identity, equipped: c.equipped, calls: [] };
    const before = JSON.stringify([pupil.identity, pupil.equipped]);
    const { ctx, page, errs } = await openPage(browser, pupil);
    await open(page, "hub.html");
    const hub = await figureIn(page, "profileAvatar");
    pupil.calls.length = 0;
    await open(page, "collection.html");
    const card = await figureIn(page, "heroAvatar");
    expect(card, "the same figure as Hub, layer for layer").toEqual(hub);
    expect(card.loaded).toBe(true);
    if (c.path) expect(card.path).toBe(c.path); else expect(card.path).not.toBe("northstar");
    const srcs = card.layers.map((l) => l.src);
    for (const s of c.has || []) expect(srcs).toContain(s);
    for (const s of c.hasNot || []) expect(srcs).not.toContain(s);
    if (c.path === "northstar") {
      // the composed picture differs from one hairstyle to the next, so an equal picture cannot be a stuck default
      const pic = srcs.find((s) => s.startsWith("composed:"))!;
      expect(pic).toBeTruthy();
      expect(seen.get(pic), "its own hairstyle").toBeUndefined();
      seen.set(pic, c.name);
    }
    await page.waitForLoadState("networkidle");
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await figureIn(page, "heroAvatar"), "unchanged after a reload").toEqual(hub);
    await page.waitForLoadState("networkidle");
    expect(pupil.calls.filter((x) => x !== ALLOWED), "Samling saves nothing").toEqual([]);
    expect(JSON.stringify([pupil.identity, pupil.equipped])).toBe(before);
    expect(errs).toEqual([]);
    await ctx.close();
  });
}

test("Samling hero card: the figure keeps its 2:3 box inside the card on small and large screens, and the rest of the card is unchanged", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(120000);
  for (const identity of [ns("h25n7-grey"), OLD]) for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    const pupil: Pupil = { identity, equipped: { back: "wings-dragon" }, calls: [] };
    const { ctx, page, errs } = await openPage(browser, pupil);
    await page.setViewportSize(vp);
    await open(page, "collection.html");
    expect((await figureIn(page, "heroAvatar")).loaded).toBe(true);
    const m = await page.evaluate(() => {
      const card = document.querySelector(".hero-card")!.getBoundingClientRect(), el = document.getElementById("heroAvatar")!;
      const box = el.getBoundingClientRect();
      const out = (Array.from(el.querySelectorAll("[data-c2-layer]:not([style*='transform'])")) as HTMLElement[]).filter((n) => { const r = n.getBoundingClientRect(); return r.left < card.left || r.right > card.right || r.top < card.top || r.bottom > card.bottom; }).length;
      return { w: Math.round(box.width), h: Math.round(box.height), out, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, behind: Number((el.querySelector("img[src*='wings-dragon']") as HTMLElement).style.zIndex) < 0 };
    });
    expect(m).toEqual({ w: 120, h: 180, out: 0, overflow: 0, behind: true });
    await expect(page.locator("#heroLevel")).not.toHaveText("—");
    await expect(page.locator("#heroAvatarWrap")).toHaveAttribute("data-rarity", "rare");
    await expect(page.locator("#heroOverview .hero-overview-title")).toContainText("Samling");
    expect(errs).toEqual([]);
    await ctx.close();
  }
});

test("Samling hero card: a Northstar file that fails to load gives today's whole figure, and the rest of the page still works", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(120000);
  const pupil: Pupil = { identity: ns("h25d5-brown"), equipped: { back: "cape-red" }, calls: [] };
  const { ctx, page, errs } = await openPage(browser, pupil);
  await page.route("**/assets/avatar-northstar-hair/**", (r) => r.fulfill({ status: 404, body: "nf" }));
  await open(page, "collection.html");
  const card = await figureIn(page, "heroAvatar");
  expect(card.path).not.toBe("northstar");
  expect(card.loaded).toBe(true);
  await expect(page.locator("#cosmeticsBody .coll-item").first()).toBeVisible();
  expect(errs).toEqual([]);
  await ctx.close();
});
