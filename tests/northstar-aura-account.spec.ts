// D-398 — Ember-aura and Himmel-aura ON THE TEST PUPIL'S ACCOUNT, in the suite's environment (the isolated stack in CI). The new aura
// drawings are off by default (NORTHSTAR_AURA_ART = false), so this browser opts in (localStorage avatar_northstar_aura_art = "1", what
// ?northstaraura=1 stores). Checked through the UI where the pupil acts, and in the database through the guarded admin client:
//   the prices and items are unchanged (150 / 350 / 2500, slot aura); too few coins (149): refused, nothing changes; 520: Ember-aura
//   bought for 150 and Himmel-aura for 350 (20 left), each owned once, the cards showing the new drawing; Udstyr puts Ember-aura in the
//   aura slot, the outfit and hairstyle unchanged, the new layer drawn behind the figure; Udstyr on Himmel-aura switches (one aura slot);
//   kept after a reload and after a new login on Avatar, Hub, the quiz and Samling; Fjern removes it; on today's figure the same aura is
//   the old picture. Coins, ownership, equipped slots and the wardrobe choice are restored at the end, also when a step fails. Only
//   Ember-aura and Himmel-aura are bought and removed again; an aura the pupil already owns (the seed's aura-gold) is left untouched.
import { test, expect, Page, BrowserContext, Browser } from "@playwright/test";
import * as dotenv from "dotenv";
import { fileURLToPath } from "url";
import * as path from "path";
import { PROD, serveCheckoutLogin } from "./helpers.js";
import { createE2EAdminClient } from "./e2e-admin.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const STUDENT_EMAIL = process.env.TEST_STUDENT_EMAIL!;
const STUDENT_PASS  = process.env.TEST_STUDENT_PASSWORD!;
const AURAS = ["aura-ember", "aura-sky", "aura-gold"];
// the two this test buys; the seeded test pupil already owns aura-gold (tests/isolated/seed/primary-account.mjs, OWNED_ITEM_ID) and keeps it
const BOUGHT = ["aura-ember", "aura-sky"];
const NEW = (id: string) => `/assets/avatar-northstar-aura/${id}-aura-v1.png`;
const OLD = (id: string) => `/assets/avatar/aura/${id}.svg`;
const START = { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "h25v5-brown" };

async function signedIn(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  await ctx.addInitScript(() => { localStorage.setItem("avatar_northstar_aura_art", "1"); });   // this browser's opt-in (D-398 is off by default)
  const page = await ctx.newPage();
  await serveCheckoutLogin(page);
  await page.goto(`${PROD}/login.html`, { waitUntil: "domcontentloaded" });
  await page.fill("#email", STUDENT_EMAIL);
  await page.fill("#password", STUDENT_PASS);
  await page.locator("#loginBtn").click();
  await page.waitForURL(`${PROD}/hub.html`, { timeout: 20000 });
  return { ctx, page };
}
/** Through the page's own signed-in client (the pupil's rights). Each call is named literally, so the reviewed-endpoint check
 *  (tests/unit/e2e-writes-slot-scoped.test.mjs, D) sees it. */
const saveChoice = (page: Page, choice: Record<string, string>) => page.evaluate(async (c) => { const { supabase }: any = await import("/js/supabase.js"); const { error } = await supabase.rpc("set_avatar_northstar", { p_choice: c }); return error ? String(error.message) : null; }, choice);
const myId = (page: Page) => page.evaluate(async () => { const { supabase }: any = await import("/js/supabase.js"); const { data } = await supabase.auth.getUser(); return data.user.id as string; });
const auraRows = (page: Page) => page.evaluate(async (ids) => { const { supabase }: any = await import("/js/supabase.js"); const { data, error } = await supabase.from("shop_items").select("id, price, slot_type, image_url").in("id", ids).order("price"); if (error) throw new Error(error.message); return data || []; }, AURAS);
const shopCard = (page: Page, id: string) => page.locator(`.shop-card[data-item-id='${id}']`);
async function load(page: Page, url: string) {
  if (page.url() === url) await page.reload({ waitUntil: "domcontentloaded" });
  else await page.goto(url, { waitUntil: "domcontentloaded" });
}
const openShop = async (page: Page) => {
  await load(page, `${PROD}/shop.html#kategori=effekter`);
  await expect(shopCard(page, "aura-ember")).toBeVisible({ timeout: 30000 });
};
const invCard = (page: Page, name: string) => page.locator("#inventoryGrid .item-card").filter({ hasText: name });
const openAvatar = async (page: Page) => {
  await load(page, `${PROD}/avatar.html#kategori=effekter`);
  await expect(invCard(page, "Ember-aura")).toBeVisible({ timeout: 30000 });
};
async function drawnOn(page: Page, url: string, el: string) {
  if (url) await page.goto(`${PROD}/${url}`, { waitUntil: "domcontentloaded" });
  await expect.poll(() => page.evaluate((id) => { const e = document.getElementById(id); return !!e && !!e.dataset.avatarRenderPath && !!e.querySelector("img[data-c2-layer]") && e.hasAttribute("data-avatar-rendered"); }, el), { timeout: 30000 }).toBe(true);
  return page.evaluate((id) => {
    const e = document.getElementById(id)!;
    const imgs = Array.from(e.querySelectorAll("img")) as HTMLImageElement[];
    const aura = imgs.find((i) => /\/assets\/avatar\/aura\/|\/assets\/avatar-northstar-aura\//.test(i.getAttribute("src") || ""));
    const base = imgs.find((i) => i.getAttribute("data-c2-layer") === "base");
    const z = (i?: HTMLImageElement) => (i ? Number(getComputedStyle(i).zIndex) : null);
    return { path: e.dataset.avatarRenderPath, aura: aura ? new URL(aura.src).pathname : null, behind: aura && base ? (z(aura) as number) < (z(base) as number) : null };
  }, el);
}
const wardrobe = (page: Page) => page.evaluate(async () => { const L: any = await import("/js/avatar-layers.js"); const o = L.northstarOutfitNow(); return o ? [o.top, o.bottom, o.shoes].join("+") + "|" + L.northstarHairNow() : null; });
const WORN = "top-tee-hip-cream+bottom-capri-lightblue+shoes-sneakers-beige|h25v5-brown";

test("D-398: Ember-aura and Himmel-aura are bought, owned, put on, switched and taken off on the test pupil's account, drawn as the new drawing behind the new figure on Avatar, Hub, the quiz and Samling; today's figure keeps the old picture", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(480000);
  let { ctx, page } = await signedIn(browser);
  const rows = await auraRows(page);
  if (rows.length !== 3) { await ctx.close(); test.skip(true, "this database has no aura shop items (migration 20260524000001); nothing written"); return; }
  expect(rows, "ids, prices, slot and image_url unchanged").toEqual(AURAS.map((id, i) => ({ id, price: [150, 350, 2500][i], slot_type: "aura", image_url: OLD(id) })));
  const admin: any = createE2EAdminClient();
  const id = await myId(page);
  const read = async () => {
    const [{ data: p }, { data: s }, { data: u }] = await Promise.all([
      admin.from("profiles").select("equipped_slots, avatar_identity").eq("id", id).maybeSingle(),
      admin.from("student_progress").select("coins").eq("student_id", id).maybeSingle(),
      admin.from("user_items").select("item_id").eq("user_id", id).in("item_id", BOUGHT),
    ]);
    return { coins: s?.coins as number, owned: (u || []).map((r: any) => r.item_id).sort(), equipped: p?.equipped_slots || {}, northstar: p?.avatar_identity?.northstar ?? null };
  };
  const setCoins = async (n: number) => { const { error } = await admin.from("student_progress").update({ coins: n }).eq("student_id", id); expect(error).toBe(null); };
  const original = await read();
  expect(original.owned, "the test pupil owns neither Ember-aura nor Himmel-aura before the test").toEqual([]);
  try {
    expect(await saveChoice(page, START)).toBe(null);

    // too few coins: refused through the shop, nothing changes
    await setCoins(149);
    await openShop(page);
    await expect(shopCard(page, "aura-ember").locator(".price-tag")).toContainText("150");
    await shopCard(page, "aura-ember").locator(".buy-btn").click();
    await expect(page.locator("text=Ikke nok mønter!")).toBeVisible({ timeout: 15000 });
    expect(await read()).toMatchObject({ coins: 149, owned: [] });

    // enough: bought once each through the shop (buy-item → purchase_item), the cards showing the new drawing
    await setCoins(520);
    await openShop(page);
    await expect(shopCard(page, "aura-ember").locator(".ns-item-icon img")).toHaveAttribute("src", NEW("aura-ember"));
    await shopCard(page, "aura-ember").locator(".buy-btn").click();
    await expect(shopCard(page, "aura-ember").locator(".bought-success")).toBeVisible({ timeout: 20000 });
    expect(await read()).toMatchObject({ coins: 370, owned: ["aura-ember"] });
    await openShop(page);
    await expect(shopCard(page, "aura-sky").locator(".price-tag")).toContainText("350");
    await shopCard(page, "aura-sky").locator(".buy-btn").click();
    await expect(shopCard(page, "aura-sky").locator(".bought-success")).toBeVisible({ timeout: 20000 });
    expect(await read()).toMatchObject({ coins: 20, owned: ["aura-ember", "aura-sky"] });
    await openShop(page);
    await expect(shopCard(page, "aura-sky").locator(".owned-indicator")).toBeVisible();

    // Udstyr on Avatar: the aura slot, the outfit and hairstyle unchanged, the new drawing behind the figure
    await openAvatar(page);
    expect(await wardrobe(page)).toBe(WORN);
    await expect(page.locator("#inventoryGrid .ns-item-icon[data-northstar-icon='aura-ember'] img")).toHaveAttribute("src", NEW("aura-ember"));
    await page.locator(".equip-btn[data-item-id='aura-ember']").click();
    await expect(invCard(page, "Ember-aura").locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    expect(await read()).toMatchObject({ equipped: { ...original.equipped, aura: "aura-ember" }, northstar: START });
    await openAvatar(page);
    expect(await drawnOn(page, "", "avatar-preview")).toEqual({ path: "northstar", aura: NEW("aura-ember"), behind: true });
    // a switch: Udstyr on Himmel-aura replaces it (one aura slot)
    await page.locator(".equip-btn[data-item-id='aura-sky']").click();
    await expect(invCard(page, "Himmel-aura").locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    expect((await read()).equipped.aura).toBe("aura-sky");
    await openAvatar(page);
    expect(await drawnOn(page, "", "avatar-preview"), "after a reload").toEqual({ path: "northstar", aura: NEW("aura-sky"), behind: true });
    expect(await wardrobe(page)).toBe(WORN);

    // a new login in a fresh browser: Avatar, Hub, the quiz and Samling draw the same figure with the new aura behind it
    await ctx.close();
    ({ ctx, page } = await signedIn(browser));
    for (const [url, el] of [["avatar.html", "avatar-preview"], ["hub.html", "profileAvatar"], ["index.html", "avatar-display"], ["collection.html", "heroAvatar"]]) {
      expect(await drawnOn(page, url, el), url).toEqual({ path: "northstar", aura: NEW("aura-sky"), behind: true });
      expect(await wardrobe(page), url).toBe(WORN);
    }

    // Fjern takes it off; the outfit and hairstyle stay
    await openAvatar(page);
    await invCard(page, "Himmel-aura").locator(".unequip-btn").click();
    await expect(page.locator(".equip-btn[data-item-id='aura-sky']")).toBeEnabled({ timeout: 15000 });
    const after = await read();
    expect(after.equipped.aura).toBeUndefined();
    expect(after).toMatchObject({ owned: ["aura-ember", "aura-sky"], northstar: START });
    expect((await drawnOn(page, "", "avatar-preview")).aura).toBe(null);

    // today's figure: the same aura put on is the old picture (today's figure keeps its auras)
    expect(await saveChoice(page, {})).toBe(null);
    await openAvatar(page);
    await page.locator(".equip-btn[data-item-id='aura-sky']").click();
    await expect(invCard(page, "Himmel-aura").locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    await openAvatar(page);
    const today = await drawnOn(page, "", "avatar-preview");
    expect(today.path).not.toBe("northstar");
    expect(today.aura).toBe(OLD("aura-sky"));
  } finally {
    // restore: neither of the two bought ones owned, the original coins, equipped slots and wardrobe choice
    await admin.from("user_items").delete().eq("user_id", id).in("item_id", BOUGHT);
    await admin.from("student_progress").update({ coins: original.coins }).eq("student_id", id);
    await admin.from("profiles").update({ equipped_slots: original.equipped }).eq("id", id);
    await saveChoice(page, original.northstar || {}).catch(() => null);
    await ctx.close();
  }
  const end = await (async () => { const [{ data: s }, { data: u }] = await Promise.all([
    admin.from("student_progress").select("coins").eq("student_id", id).maybeSingle(),
    admin.from("user_items").select("item_id").eq("user_id", id).in("item_id", BOUGHT)]); return { coins: s?.coins, owned: (u || []).length }; })();
  expect(end, "restored").toEqual({ coins: original.coins, owned: 0 });
});
