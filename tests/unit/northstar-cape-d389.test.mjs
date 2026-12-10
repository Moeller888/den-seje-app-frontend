// D-389 — Nattekappe, the shop's first paid special garment, for the new figure (Northstar) only.
// The approved layer (variant B) is served byte for byte and bound by sha256 in the fixture; the shop preview is derived from it. The
// item is bought, owned, equipped and removed through the shop's existing purchase_item / equip_item / unequip_item and the "back" slot;
// D-389's migration adds the item and lets only a pupil who uses the new figure buy or equip it — every other rule verbatim (PGlite).
// Shown by default since the production trial passed (NORTHSTAR_CAPE = true); today's figure never draws it. 0 image calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { REPO_AHEAD_OF_PRODUCTION, NOT_IN_PRODUCTION, APPLIED_IN_PRODUCTION } from "../isolated/schema/replay-plan.mjs";
import * as L from "../../js/avatar-layers.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FX = JSON.parse(readFileSync(join(ROOT, "tools/avatar/fixtures/northstar-cape-d389/approval-nattekappe-v1.json"), "utf8"));
const MIG = "20261201113847_shop_nattekappe_d389.sql";
const SQL = readFileSync(join(ROOT, "supabase/migrations", MIG), "utf8");
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const pngSize = (buf) => ({ sig: buf.subarray(1, 4).toString("ascii"), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

test("the approved layer is served byte for byte, and the preview is the bound derived picture", () => {
  assert.equal(FX.decision, "D-389");
  assert.equal(FX.variant, "B");
  assert.equal(FX.price, 600);
  assert.deepEqual(FX.item, { id: "cape-nattekappe", name: "Nattekappe", rarity: "rare", slot: "back", figure: "northstar" });
  assert.equal(FX.imageCalls, 0);
  const layer = readFileSync(join(ROOT, FX.layer.file));
  assert.equal(sha(layer), FX.layer.sha256, "the served layer is the approved file");
  assert.equal(sha(layer), "2e943986f9012ba554890c9a8d236e037e357275a8c2a6b0256c51d8fa6f0690");
  assert.equal(layer.length, FX.layer.bytes);
  assert.deepEqual(pngSize(layer), { sig: "PNG", w: 1024, h: 1536 }, "the Northstar canvas, same origin as the figure layers");
  const preview = readFileSync(join(ROOT, FX.preview.file));
  assert.equal(sha(preview), FX.preview.sha256);
  assert.deepEqual(pngSize(preview), { sig: "PNG", w: 240, h: 360 });
  assert.ok(FX.notApproved.some((s) => /variant A/.test(s)) && FX.notApproved.some((s) => /Dragevinger/.test(s)));
});

test("avatar-layers: shown by default, one item for the new figure only, and today's figure never draws it", () => {
  assert.equal(L.NORTHSTAR_CAPE, true, "opened after the migration (20261201154422) and the production trial (2026-12-02) passed");
  assert.equal(L.NORTHSTAR_CAPE_OPT_IN_KEY, "avatar_northstar_cape");
  assert.deepEqual(Object.keys(L.NORTHSTAR_ONLY_ITEMS), ["cape-nattekappe"]);
  assert.equal(L.NORTHSTAR_ONLY_ITEMS["cape-nattekappe"].layer, "/" + FX.layer.file.replace(/^assets/, "assets"));
  assert.equal(L.NORTHSTAR_ONLY_ITEMS["cape-nattekappe"].preview, "/" + FX.preview.file);
  assert.equal(L.isNorthstarOnlyItem("cape-nattekappe"), true);
  for (const id of ["cape-red", "galaxy-cape", "wings-dragon", "", null, undefined, "toString"]) assert.equal(L.isNorthstarOnlyItem(id), false, String(id));
  assert.equal(L.isNorthstarOnlySrc("/assets/avatar-northstar-cape/nattekappe-back-v1.png"), true);
  assert.equal(L.isNorthstarOnlySrc("https://xn--lrlig-sra.dk/assets/avatar-northstar-cape/nattekappe-back-v1.png"), true);
  assert.equal(L.isNorthstarOnlySrc("/assets/avatar/shirt/cape-red.svg"), false);
  const cos = [{ slot: "back", src: "/assets/avatar-northstar-cape/nattekappe-back-v1.png", z: -1 }, { slot: "aura", src: "/assets/avatar/aura/aura-sky.svg", z: -2 }, null];
  assert.deepEqual(L.withoutNorthstarOnly(cos), [{ slot: "aura", src: "/assets/avatar/aura/aura-sky.svg", z: -2 }, null]);
  assert.deepEqual(L.withoutNorthstarOnly(undefined), []);
  // the Northstar figure supports the back slot already: the cape is a back layer there, behind the figure
  assert.ok(L.NORTHSTAR_SUPPORTED_COSMETIC_SLOTS.includes("back"));
  assert.ok(L.C2_LAYER_Z.back < 0, "behind the figure (z 0)");
});

test("the new figure is a stored Northstar choice, exactly as the database checks it", () => {
  assert.equal(L.usesNorthstarFigure({ northstar: { outfit: "FRI", top: "top-tee-hip-cream" } }), true);
  for (const id of [null, undefined, {}, { v: 1 }, { northstar: null }, { northstar: [] }, { northstar: "K07" }, "x", 5]) assert.equal(L.usesNorthstarFigure(id), false, JSON.stringify(id));
});

test("lists and counts include the item for every pupil with the flag on (no localStorage here: no opt-in needed)", () => {
  const items = [{ id: "cape-red" }, { id: "cape-nattekappe" }, { id: "aura-sky" }];
  assert.deepEqual(L.shopItemsShown(items).map((i) => i.id), ["cape-red", "cape-nattekappe", "aura-sky"]);
  assert.deepEqual(L.shopItemsShown(items, new Set(["cape-nattekappe"])).map((i) => i.id), ["cape-red", "cape-nattekappe", "aura-sky"]);
  assert.deepEqual(L.shopItemsShown(null), []);
  assert.equal(L.isNorthstarCapeOn(), true);
  assert.equal(L.applyNorthstarCapeUrlOptIn("?northstarkappe=0"), "0", "parsed; the opt-out removes only a browser's opt-in, not the flag");
  assert.equal(L.isNorthstarCapeOn(), true);
});

test("the off switch still works as before: the shop filter leaves the item out unless the browser opts in or the pupil owns it", () => {
  const src = readFileSync(join(ROOT, "js/avatar-layers.js"), "utf8");
  assert.match(src, /export function isNorthstarCapeOn\(\) \{\n  if \(NORTHSTAR_CAPE\) return true;\n  try \{ return typeof localStorage !== "undefined" && localStorage\.getItem\(NORTHSTAR_CAPE_OPT_IN_KEY\) === "1"; \} catch \(_e\) \{ return false; \}\n\}/);
  assert.match(src, /filter\(\(i\) => !i \|\| !isNorthstarOnlyItem\(i\.id\) \|\| on \|\| owned\.has\(i\.id\)\)/);
});

test("every surface filters through one place: the renderer, and the older direct paths of Avatar, Hub, quiz and Samling", () => {
  const r = readFileSync(join(ROOT, "js/avatar-render-c2.js"), "utf8");
  assert.match(r, /if \(!nsLayers\) cosmetics = withoutNorthstarOnly\(cosmetics\);/);
  assert.ok(r.indexOf("withoutNorthstarOnly(cosmetics)") < r.indexOf("composeR2Layers(identity, cosmetics)"), "before the R2 and C2 paths");
  for (const f of ["avatar.html", "hub.html", "app.js", "collection.html"]) assert.match(readFileSync(join(ROOT, f), "utf8"), /isNorthstarOnlyItem/, f);
  const shop = readFileSync(join(ROOT, "shop.html"), "utf8");
  assert.match(shop, /shopItemsShown\(rawItems/);
  assert.match(shop, /Skift figur f&#248;rst/);
  assert.match(shop, /Kun til den nye figur/);
  assert.doesNotMatch(shop, /K&#248;b alligevel|Køb alligevel/, "no buy button on today's figure");
});

// The function bodies of the earlier files, verbatim.
const fnBody = (sql, name) => { const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(sql); assert.ok(m, name); return m[0]; };
const OLD_PURCHASE = fnBody(readFileSync(join(ROOT, "supabase/migrations/20260513000000_rls_hardening_and_atomic_purchase.sql"), "utf8"), "purchase_item");
const OLD_EQUIP = fnBody(readFileSync(join(ROOT, "supabase/migrations/20260521000000_avatar_slot_system.sql"), "utf8"), "equip_item");
const OLD_UNEQUIP = fnBody(readFileSync(join(ROOT, "supabase/migrations/20260521000000_avatar_slot_system.sql"), "utf8"), "unequip_item");
const CHECK = (what) => `  -- D-389: an item made for the new figure only is ${what} a pupil who uses the new figure.
  IF v_figure = 'northstar' AND NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_user_id AND jsonb_typeof(avatar_identity -> 'northstar') = 'object'
  ) THEN
    RAISE EXCEPTION 'requires_northstar';
  END IF;

`;

test("D-389 migration: the item as approved, and both functions verbatim with only the figure lookup and check added", () => {
  assert.match(SQL, /INSERT INTO public\.shop_items \(id, name, price, type, rarity, slot_type, layer_order, image_url, data\)\nVALUES \('cape-nattekappe', 'Nattekappe', 600, 'avatar', 'rare', 'back', -1,\n\s+'\/assets\/avatar-northstar-cape\/nattekappe-back-v1\.png',\n\s+'\{"figure": "northstar", "decision": "D-389"\}'::jsonb\);/);
  assert.doesNotMatch(SQL, /ON CONFLICT/, "an existing id fails the whole file");
  const purchase = fnBody(SQL, "purchase_item");
  const back = purchase.replace(CHECK("sold only to"), "").replace("  v_figure    TEXT;\n", "")
    .replace("-- Verify item exists and get price (D-389: and the figure it is made for, if any).\n  SELECT price, data->>'figure' INTO v_price, v_figure", "-- Verify item exists and get price.\n  SELECT price INTO v_price");
  assert.equal(back, OLD_PURCHASE, "purchase_item is 20260513000000's body plus the D-389 lines only");
  const equip = fnBody(SQL, "equip_item");
  const eback = equip.replace(CHECK("put on only by"), "").replace("  v_figure  TEXT;\n", "").replace("SELECT slot_type, data->>'figure' INTO v_slot, v_figure", "SELECT slot_type INTO v_slot");
  assert.equal(eback, OLD_EQUIP, "equip_item is 20260521000000's body plus the D-389 lines only");
  const code = SQL.replace(/^\s*--.*$/gm, "");
  assert.doesNotMatch(code, /unequip_item|GRANT|REVOKE|DROP|ALTER|DELETE|UPDATE public\.shop_items/i, "nothing else: unequip_item, grants and tables are untouched");
  assert.equal((code.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 2);
  assert.equal((code.match(/INSERT INTO public\.shop_items/g) || []).length, 1);
});

test("D-389 migration: buying, too few coins, buying again, today's figure, equipping and removing (PGlite)", async () => {
  const pg = new PGlite();
  const A = "00000000-0000-4000-8000-0000000003a1", B = "00000000-0000-4000-8000-0000000003b2", C = "00000000-0000-4000-8000-0000000003c3";
  await pg.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, avatar_identity jsonb NOT NULL DEFAULT '{}'::jsonb, equipped_slots jsonb DEFAULT '{}'::jsonb);
    CREATE TABLE public.shop_items (id text PRIMARY KEY, name text NOT NULL, price integer NOT NULL, type text NOT NULL, data jsonb DEFAULT '{}'::jsonb,
      image_url text, rarity text NOT NULL DEFAULT 'common', slot_type text, layer_order integer);
    CREATE TABLE public.user_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, item_id text NOT NULL REFERENCES public.shop_items(id), created_at timestamp DEFAULT now());
    CREATE TABLE public.student_progress (student_id uuid PRIMARY KEY, coins integer NOT NULL DEFAULT 0);
    INSERT INTO public.shop_items (id, name, price, type, rarity, slot_type, layer_order, image_url) VALUES ('cape-red', 'Rød Kappe', 100, 'avatar', 'common', 'back', -1, '/assets/avatar/shirt/cape-red.svg');
    INSERT INTO public.profiles (id, avatar_identity) VALUES
      ('${A}', '{"v":1,"northstar":{"outfit":"FRI","top":"top-tee-hip-cream","pants":"bottom-capri-lightblue","shoes":"shoes-sneakers-beige","hair":"h25d5-brown"}}'),
      ('${B}', '{"v":1,"body_type":"neutral","hairstyle":"default"}'),
      ('${C}', '{"v":1,"northstar":"K07"}');
    INSERT INTO public.student_progress (student_id, coins) VALUES ('${A}', 599), ('${B}', 1000), ('${C}', 1000);
  `);
  await pg.exec(SQL);
  await pg.exec(OLD_UNEQUIP);
  const as = (uid) => pg.exec(`SELECT set_config('test.uid', '${uid}', false)`);
  const err = async (q) => { try { await pg.query(q); return null; } catch (e) { return String(e.message); } };
  const coins = async (uid) => (await pg.query(`SELECT coins FROM student_progress WHERE student_id = '${uid}'`)).rows[0].coins;
  const owns = async (uid) => (await pg.query(`SELECT item_id FROM user_items WHERE user_id = '${uid}' ORDER BY item_id`)).rows.map((r) => r.item_id);
  const prof = async (uid) => (await pg.query(`SELECT avatar_identity, equipped_slots FROM profiles WHERE id = '${uid}'`)).rows[0];

  const row = (await pg.query(`SELECT * FROM shop_items WHERE id = 'cape-nattekappe'`)).rows[0];
  assert.deepEqual({ ...row }, { id: "cape-nattekappe", name: "Nattekappe", price: 600, type: "avatar", data: { figure: "northstar", decision: "D-389" },
    image_url: "/assets/avatar-northstar-cape/nattekappe-back-v1.png", rarity: "rare", slot_type: "back", layer_order: -1 });

  await as("");
  assert.match(await err(`SELECT purchase_item('cape-nattekappe')`), /not_authenticated/);

  // A uses the new figure: 599 coins are too few, nothing changes; at 650 the cape is bought for 600; a second purchase is refused
  await as(A);
  const before = await prof(A);
  assert.match(await err(`SELECT purchase_item('cape-nattekappe')`), /insufficient_coins/);
  assert.equal(await coins(A), 599); assert.deepEqual(await owns(A), []);
  await pg.query(`UPDATE student_progress SET coins = 650 WHERE student_id = '${A}'`);
  assert.deepEqual((await pg.query(`SELECT purchase_item('cape-nattekappe') AS r`)).rows[0].r, { remaining_coins: 50 });
  assert.equal(await coins(A), 50); assert.deepEqual(await owns(A), ["cape-nattekappe"]);
  assert.match(await err(`SELECT purchase_item('cape-nattekappe')`), /already_owned/);
  assert.equal(await coins(A), 50); assert.deepEqual(await owns(A), ["cape-nattekappe"]);
  // equip and remove through the back slot; the stored outfit and hairstyle are never touched
  assert.deepEqual((await pg.query(`SELECT equip_item('cape-nattekappe') AS r`)).rows[0].r, { slot: "back" });
  assert.deepEqual((await prof(A)).equipped_slots, { back: "cape-nattekappe" });
  assert.deepEqual((await prof(A)).avatar_identity, before.avatar_identity);
  await pg.query(`SELECT unequip_item('back')`);
  assert.deepEqual((await prof(A)).equipped_slots, {});
  assert.deepEqual((await prof(A)).avatar_identity, before.avatar_identity);

  // B uses today's figure: the cape is refused (coins and ownership unchanged); every other item is sold as before
  await as(B);
  assert.match(await err(`SELECT purchase_item('cape-nattekappe')`), /requires_northstar/);
  assert.equal(await coins(B), 1000); assert.deepEqual(await owns(B), []);
  assert.deepEqual((await pg.query(`SELECT purchase_item('cape-red') AS r`)).rows[0].r, { remaining_coins: 900 });
  assert.deepEqual((await pg.query(`SELECT equip_item('cape-red') AS r`)).rows[0].r, { slot: "back" });
  // a figure switch buys nothing: ownership and coins stay as they were
  await pg.query(`UPDATE profiles SET avatar_identity = avatar_identity || '{"northstar":{"outfit":"FRI","top":"top-tee-hip-cream","pants":"bottom-capri-lightblue","shoes":"shoes-sneakers-beige"}}' WHERE id = '${B}'`);
  assert.equal(await coins(B), 900); assert.deepEqual(await owns(B), ["cape-red"]);
  // owned but switched back to today's figure: it cannot be put on there, and the slot keeps what it had
  await pg.query(`INSERT INTO user_items (user_id, item_id) VALUES ('${B}', 'cape-nattekappe')`);
  await pg.query(`UPDATE profiles SET avatar_identity = avatar_identity - 'northstar' WHERE id = '${B}'`);
  assert.match(await err(`SELECT equip_item('cape-nattekappe')`), /requires_northstar/);
  assert.deepEqual((await prof(B)).equipped_slots, { back: "cape-red" });
  // worn on the new figure, then switched back: it stays on and can always be taken off
  await pg.query(`UPDATE profiles SET avatar_identity = avatar_identity || '{"northstar":{"outfit":"FRI","top":"top-tee-hip-cream","pants":"bottom-capri-lightblue","shoes":"shoes-sneakers-beige"}}' WHERE id = '${B}'`);
  await pg.query(`SELECT equip_item('cape-nattekappe')`);
  await pg.query(`UPDATE profiles SET avatar_identity = avatar_identity - 'northstar' WHERE id = '${B}'`);
  assert.deepEqual((await prof(B)).equipped_slots, { back: "cape-nattekappe" });
  await pg.query(`SELECT unequip_item('back')`);
  assert.deepEqual((await prof(B)).equipped_slots, {});

  // C holds a malformed choice (a string): not the new figure
  await as(C);
  assert.match(await err(`SELECT purchase_item('cape-nattekappe')`), /requires_northstar/);
  assert.equal(await coins(C), 1000);
  assert.match(await err(`SELECT equip_item('cape-red')`), /Item not owned/);
  await pg.close();
});

test("replay accounting: the migration is applied in production (20261201154422), in exactly one list", () => {
  assert.equal(APPLIED_IN_PRODUCTION[MIG], "20261201154422");
  assert.ok(!Object.prototype.hasOwnProperty.call(REPO_AHEAD_OF_PRODUCTION, MIG));
  assert.ok(!Object.prototype.hasOwnProperty.call(NOT_IN_PRODUCTION, MIG));
  assert.ok(statSync(join(ROOT, "supabase/migrations", MIG)).size > 0);
});
