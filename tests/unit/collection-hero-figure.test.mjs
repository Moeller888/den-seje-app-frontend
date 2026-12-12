// Samling's hero card (collection.html) draws the pupil's current figure through the shared renderer (mountC2Avatar), as Avatar and Hub
// do. The browser test tests/collection-hero-figure.spec.ts compares the drawn figures; this one binds the wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as L from "../../js/avatar-layers.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAGE = readFileSync(join(ROOT, "collection.html"), "utf8");
const NS = { northstar: { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", hair: "h25d5-brown" } };
const back = { slot: "back", src: "/assets/avatar/body/wings-dragon.svg", z: L.C2_LAYER_Z.back };

test("the new figure is drawn on the collection surface exactly as on Hub, with the stored outfit, hairstyle and back item", () => {
  L.northstarUseAccount(NS);
  const hub = L.northstarRenderFor("hub", [back]);
  assert.equal(hub.hair, "h25d5-brown");
  assert.deepEqual(L.northstarRenderFor("collection", [back]), hub);
  assert.equal(L.northstarRenderFor("shop", [back]), null, "shop previews keep today's path");
});

test("a pupil without a Northstar choice, or with an item the new figure cannot wear, keeps today's figure", () => {
  L.northstarUseAccount({ body_type: "neutral" });
  assert.equal(L.northstarRenderFor("collection", []), null);
  L.northstarUseAccount(NS);
  assert.equal(L.northstarRenderFor("collection", [{ slot: "headwear", src: "/x.svg", z: 45 }]), null);
});

test("the card mounts the shared renderer with the stored identity and equipment, and the page saves nothing", () => {
  assert.match(PAGE, /const avatarIdentity = profileResult\.data\?\.avatar_identity \?\? null;/);
  assert.match(PAGE, /mountC2Avatar\(heroEl, avatarIdentity, \{ cosmetics, surface: "collection" \}\)/);
  assert.match(PAGE, /c2CosmeticLayers\(equippedSlots, id => allShopItems\.find\(i => i\.id === id\)\?\.image_url\)/);
  assert.match(PAGE, /renderHeroFigure\(\)\.catch\(/, "a failed drawing is reported");
  // the old paper doll is left only for the rollback with AVATAR_V2 off
  assert.equal(PAGE.split("buildAvatar(").length - 1, 2, "its definition and one call");
  assert.match(PAGE, /if \(!isAvatarV2\(\)\) \{\n\s+buildAvatar\(heroEl, equippedSlots\);\n\s+return;/);
  assert.doesNotMatch(PAGE, /\.(insert|update|upsert|delete)\(/);
  assert.deepEqual([...PAGE.matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]), ["recalculate_prestige"]);
});
