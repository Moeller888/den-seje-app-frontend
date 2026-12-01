// D-389 — Nattekappe ON THE TEST PUPIL'S ACCOUNT, in the suite's environment (the isolated stack in CI, which replays D-389's migration
// — REPO_AHEAD_OF_PRODUCTION). The card is hidden by default, so the browser opts in with ?northstarkappe=1. Checked through the UI where
// the pupil acts, and in the database through the guarded admin client:
//   today's figure: the explanation and only "Skift figur først", purchase_item refuses (requires_northstar), nothing is bought;
//   a figure switch buys nothing; too few coins (599): refused, nothing changes; 650: bought for 600 (50 left), owned once;
//   a second purchase is refused (already_owned); Udstyr puts it in the back slot, the outfit and hairstyle unchanged; drawn behind the
//   figure on Avatar after a reload and on Avatar, Hub and in the quiz after a new login; Fjern removes it; on today's figure equip_item
//   refuses it. A database without the migration has no such item: the test is then skipped with that reason, and nothing is written
//   (production until the owner authorises the migration). Coins, ownership, equipped slots and the wardrobe choice are restored at the
//   end, also when a step fails.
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
const CAPE = "cape-nattekappe";
const LAYER = "/assets/avatar-northstar-cape/nattekappe-back-v1.png";
const START = { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "h25d5-brown" };

async function signedIn(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await serveCheckoutLogin(page);
  await page.goto(`${PROD}/login.html`, { waitUntil: "domcontentloaded" });
  await page.fill("#email", STUDENT_EMAIL);
  await page.fill("#password", STUDENT_PASS);
  await page.locator("#loginBtn").click();
  await page.waitForURL(`${PROD}/hub.html`, { timeout: 20000 });
  return { ctx, page };
}
/** Through the page's own signed-in client (the pupil's rights): the RPC's error message, or null. Each call is named literally, so the
 *  reviewed-endpoint check (tests/unit/e2e-writes-slot-scoped.test.mjs, D) sees it. */
const purchase = (page: Page) => page.evaluate(async (id) => { const { supabase }: any = await import("/js/supabase.js"); const { error } = await supabase.rpc("purchase_item", { p_item_id: id }); return error ? String(error.message) : null; }, CAPE);
const equip = (page: Page) => page.evaluate(async (id) => { const { supabase }: any = await import("/js/supabase.js"); const { error } = await supabase.rpc("equip_item", { p_item_id: id }); return error ? String(error.message) : null; }, CAPE);
const saveChoice = (page: Page, choice: Record<string, string>) => page.evaluate(async (c) => { const { supabase }: any = await import("/js/supabase.js"); const { error } = await supabase.rpc("set_avatar_northstar", { p_choice: c }); return error ? String(error.message) : null; }, choice);
const myId = (page: Page) => page.evaluate(async () => { const { supabase }: any = await import("/js/supabase.js"); const { data } = await supabase.auth.getUser(); return data.user.id as string; });
const capeExists = (page: Page) => page.evaluate(async (id) => { const { supabase }: any = await import("/js/supabase.js"); const { data, error } = await supabase.from("shop_items").select("id, price, slot_type").eq("id", id).limit(1); if (error) throw new Error(error.message); return data && data[0] ? data[0] : null; }, CAPE);
const capeCard = (page: Page) => page.locator(`.shop-card[data-item-id='${CAPE}']`);
/** A real page load every time: going to the URL the page already shows (only a #fragment) would not reload it, so reload instead. */
async function load(page: Page, url: string) {
  if (page.url() === url) await page.reload({ waitUntil: "domcontentloaded" });
  else await page.goto(url, { waitUntil: "domcontentloaded" });
}
const openShop = async (page: Page, query = "") => {
  await load(page, `${PROD}/shop.html${query}#kategori=ryg`);
  await expect(capeCard(page)).toBeVisible({ timeout: 30000 });
};
const invCard = (page: Page) => page.locator("#inventoryGrid .item-card").filter({ hasText: "Nattekappe" });
const openAvatar = async (page: Page) => {
  await load(page, `${PROD}/avatar.html#kategori=ryg`);
  await expect(invCard(page)).toBeVisible({ timeout: 30000 });
};
async function drawnOn(page: Page, url: string, el: string) {
  if (url) await page.goto(`${PROD}/${url}`, { waitUntil: "domcontentloaded" });
  await expect.poll(() => page.evaluate((id) => { const e = document.getElementById(id); return !!e && !!e.dataset.avatarRenderPath && !!e.querySelector("img[data-c2-layer]"); }, el), { timeout: 30000 }).toBe(true);
  return page.evaluate(([id, layer]) => {
    const e = document.getElementById(id)!;
    const imgs = Array.from(e.querySelectorAll("img")) as HTMLImageElement[];
    const cape = imgs.find((i) => (i.getAttribute("src") || "").includes(layer));
    const base = imgs.find((i) => i.getAttribute("data-c2-layer") === "base");
    const z = (i?: HTMLImageElement) => (i ? Number(getComputedStyle(i).zIndex) : null);
    return { path: e.dataset.avatarRenderPath, cape: !!cape, behind: cape && base ? (z(cape) as number) < (z(base) as number) : null };
  }, [el, LAYER] as [string, string]);
}
const wardrobe = (page: Page) => page.evaluate(async () => { const L: any = await import("/js/avatar-layers.js"); const o = L.northstarOutfitNow(); return o ? [o.top, o.bottom, o.shoes].join("+") + "|" + L.northstarHairNow() : null; });

test("D-389: Nattekappe is bought, owned, put on and taken off on the test pupil's account — only with the new figure — and drawn behind the figure on Avatar, Hub and in the quiz", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "UI dedup");
  test.setTimeout(420000);
  let { ctx, page } = await signedIn(browser);
  const item = await capeExists(page);
  if (!item) { await ctx.close(); test.skip(true, "this database has no D-389 migration (no shop item " + CAPE + "); nothing written"); return; }
  expect(item).toEqual({ id: CAPE, price: 600, slot_type: "back" });
  const admin: any = createE2EAdminClient();
  const id = await myId(page);
  const read = async () => {
    const [{ data: p }, { data: s }, { data: u }] = await Promise.all([
      admin.from("profiles").select("equipped_slots, avatar_identity").eq("id", id).maybeSingle(),
      admin.from("student_progress").select("coins").eq("student_id", id).maybeSingle(),
      admin.from("user_items").select("item_id").eq("user_id", id).eq("item_id", CAPE),
    ]);
    return { coins: s?.coins as number, owned: (u || []).length, equipped: p?.equipped_slots || {}, northstar: p?.avatar_identity?.northstar ?? null };
  };
  const setCoins = async (n: number) => { const { error } = await admin.from("student_progress").update({ coins: n }).eq("student_id", id); expect(error).toBe(null); };
  const original = await read();
  expect(original.owned, "the test pupil does not own the cape before the test").toBe(0);
  try {
    // today's figure: no stored choice
    expect(await saveChoice(page, {})).toBe(null);
    await setCoins(1000);
    await openShop(page, "?northstarkappe=1");
    await expect(capeCard(page).locator(".ns-only-note")).toContainText("kan kun ses på den nye figur");
    await expect(capeCard(page).locator(".buy-btn")).toHaveCount(0);
    await expect(capeCard(page).locator("[data-action='goto-figure']")).toHaveText("Skift figur først");
    expect(await purchase(page)).toMatch(/requires_northstar/);
    expect(await read()).toMatchObject({ coins: 1000, owned: 0 });
    // a figure switch (the wardrobe's own save) buys nothing
    expect(await saveChoice(page, START)).toBe(null);
    expect(await read()).toMatchObject({ coins: 1000, owned: 0, northstar: START });

    // too few coins: refused through the shop, nothing changes
    await setCoins(599);
    await openShop(page);
    await capeCard(page).locator(".buy-btn").click();
    await expect(page.locator("text=Ikke nok mønter!")).toBeVisible({ timeout: 15000 });
    expect(await read()).toMatchObject({ coins: 599, owned: 0 });

    // enough: bought once for 600 through the shop (buy-item → purchase_item)
    await setCoins(650);
    await openShop(page);
    await capeCard(page).locator(".buy-btn").click();
    await expect(capeCard(page).locator(".bought-success")).toBeVisible({ timeout: 20000 });
    expect(await read()).toMatchObject({ coins: 50, owned: 1 });
    // a second purchase is refused, and the shop shows it as owned
    expect(await purchase(page)).toMatch(/already_owned/);
    expect(await read()).toMatchObject({ coins: 50, owned: 1 });
    await openShop(page);
    await expect(capeCard(page).locator(".owned-indicator")).toBeVisible();

    // Udstyr on Avatar: in the back slot, the outfit and hairstyle unchanged, drawn behind the figure; kept after a reload
    await openAvatar(page);
    const worn = await wardrobe(page);
    expect(worn).toBe("top-tee-hip-cream+bottom-capri-lightblue+shoes-sneakers-beige|h25d5-brown");
    await invCard(page).locator(".equip-btn").click();
    await expect(invCard(page).locator(".unequip-btn")).toBeVisible({ timeout: 15000 });
    expect(await read()).toMatchObject({ owned: 1, equipped: { ...original.equipped, back: CAPE }, northstar: START });
    await openAvatar(page);
    expect(await drawnOn(page, "", "avatar-preview")).toEqual({ path: "northstar", cape: true, behind: true });
    expect(await wardrobe(page)).toBe(worn);

    // a new login in a fresh browser: Avatar, Hub and the quiz draw the same figure with the cape behind it
    await ctx.close();
    ({ ctx, page } = await signedIn(browser));
    for (const [url, el] of [["avatar.html", "avatar-preview"], ["hub.html", "profileAvatar"], ["index.html", "avatar-display"]]) {
      expect(await drawnOn(page, url, el), url).toEqual({ path: "northstar", cape: true, behind: true });
      expect(await wardrobe(page), url).toBe(worn);
    }

    // Fjern takes it off; the outfit and hairstyle stay
    await openAvatar(page);
    await invCard(page).locator(".unequip-btn").click();
    await expect(invCard(page).locator(".equip-btn")).toBeEnabled({ timeout: 15000 });
    const after = await read();
    expect(after.equipped.back).toBeUndefined();
    expect(after).toMatchObject({ owned: 1, northstar: START });
    expect((await drawnOn(page, "", "avatar-preview")).cape).toBe(false);

    // back on today's figure: equip_item refuses it, and nothing is put on
    expect(await saveChoice(page, {})).toBe(null);
    expect(await equip(page)).toMatch(/requires_northstar/);
    expect((await read()).equipped.back).toBeUndefined();
  } finally {
    // restore: no cape owned, the original coins, equipped slots and wardrobe choice
    await admin.from("user_items").delete().eq("user_id", id).eq("item_id", CAPE);
    await admin.from("student_progress").update({ coins: original.coins }).eq("student_id", id);
    await admin.from("profiles").update({ equipped_slots: original.equipped }).eq("id", id);
    await saveChoice(page, original.northstar || {}).catch(() => null);
    await ctx.close();
  }
  const end = await (async () => { const [{ data: s }, { data: u }] = await Promise.all([
    admin.from("student_progress").select("coins").eq("student_id", id).maybeSingle(),
    admin.from("user_items").select("item_id").eq("user_id", id).eq("item_id", CAPE)]); return { coins: s?.coins, owned: (u || []).length }; })();
  expect(end, "restored").toEqual({ coins: original.coins, owned: 0 });
});
