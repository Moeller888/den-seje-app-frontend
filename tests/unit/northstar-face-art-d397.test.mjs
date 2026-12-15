// D-397 — group 1 "Ansigt" on the new figure (Northstar): new drawings of Runde Briller, Heltemaske, Ninja-maske and Pandamaske A, behind
// NORTHSTAR_FACE_ART (on since the opening PR; merged off in f038ffe9).
// The approved front layers and the 29 fringe layers are served byte for byte and bound by sha256 in the fixture. The items keep their
// ids, prices, ownership and equipped choices: no migration, shop_items.image_url still names the old SVG, and today's figure keeps
// drawing it. On the Northstar path, with the drawings on, each face item is drawn INTO the composed figure after the head, with the
// hairstyle's fringe on top of it only (source-atop); a mask (face) under the glasses (eyes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import * as L from "../../js/avatar-layers.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FX = JSON.parse(readFileSync(join(ROOT, "tools/avatar/fixtures/northstar-face-art-d397/approval-face-art-v1.json"), "utf8"));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const pngSize = (buf) => ({ sig: buf.subarray(1, 4).toString("ascii"), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const IDS = ["glasses-round", "hero-mask", "ninja-mask", "panda-mask"];
const ALL_HAIRS = [...Object.keys(L.NORTHSTAR_HAIRS), ...Object.keys(L.NORTHSTAR_HAIRS_NH5B), ...Object.keys(L.NORTHSTAR_HAIRS_NH5C),
  ...Object.keys(L.NORTHSTAR_HAIRS_H25G1), ...Object.keys(L.NORTHSTAR_HAIRS_H25G2), ...Object.keys(L.NORTHSTAR_HAIRS_H25G4)];

// a localStorage stand-in (the opt-in lives there)
const STORE = new Map();
globalThis.localStorage = { getItem: (k) => (STORE.has(k) ? STORE.get(k) : null), setItem: (k, v) => STORE.set(k, String(v)), removeItem: (k) => STORE.delete(k) };

test("the approval: page revision 3, the four front layers, 29 fringe layers and the two manual masks, byte for byte; 0 image calls", () => {
  assert.equal(FX.decision, "D-397");
  assert.equal(FX.imageCalls, 0);
  assert.equal(FX.approvedOn, "2026-12-13");
  assert.equal(FX.approvedPage.sha256, "49324ed7a9240a9eff3b2c6b89e9022d1616eabd60a46252f6b6e5d0aae76012");
  assert.match(FX.ownerText, /Runde Briller, Heltemaske, Ninja-maske og Pandamaske A/);
  assert.deepEqual(FX.items.map((i) => [i.id, i.variant, i.slot]), [["glasses-round", "glasses-a", "eyes"], ["hero-mask", "hero-a", "face"], ["ninja-mask", "ninja-a", "face"], ["panda-mask", "panda-a", "face"]]);
  assert.ok(FX.notChosen.some((s) => /panda-b/.test(s)), "Pandamaske B is not chosen");
  for (const it of FX.items) {
    const buf = readFileSync(join(ROOT, it.layer.file));
    assert.equal(sha(buf), it.layer.sha256, it.id);
    assert.equal(buf.length, it.layer.bytes, it.id);
    assert.deepEqual(pngSize(buf), { sig: "PNG", w: 1024, h: 1536 }, it.id + ": the figure's own canvas");
    assert.ok(readFileSync(join(ROOT, it.legacy.slice(1))).length > 0, it.id + ": today's figure keeps the old picture");
  }
  assert.equal(sha(readFileSync(join(ROOT, "assets/avatar-northstar-face/glasses-round-front-v1.png"))), "31c2f0407abf8415" + FX.items[0].layer.sha256.slice(16));
  assert.equal(FX.items[3].layer.sha256.slice(0, 16), "0ee680924be8f328", "Pandamaske A (the pupil's own eyes)");
  assert.equal(FX.hairFront.length, 29);
  for (const h of FX.hairFront) {
    const buf = readFileSync(join(ROOT, h.file));
    assert.equal(sha(buf), h.sha256, h.hair);
    assert.deepEqual(pngSize(buf), { sig: "PNG", w: 1024, h: 1536 }, h.hair);
  }
  assert.equal(readdirSync(join(ROOT, "assets/avatar-northstar-face/hairfront")).length, 29, "no other files");
  assert.match(FX.hairFront.find((h) => h.hair === "standard").source, /hairfront-std/, "standard hair uses the approved private trial");
  assert.deepEqual(FX.hairFrontNone, ["nh5b-brown", "nh5b-grey"]);
  assert.deepEqual(FX.manualMasks.map((m) => [m.hair, m.box]), [["standard", { x0: 392, x1: 412, y0: 261, y1: 278 }], ["standard", { x0: 612, x1: 645, y0: 226, y1: 262 }]]);
  assert.match(FX.manualMasksTool.sha256, /^[0-9a-f]{64}$/);
  assert.match(FX.sideHair, /bag genstanden/);
});

test("the table matches the fixture: one front layer per item, keyed by item id, matched on the old picture; icons cropped from it", () => {
  assert.deepEqual(Object.keys(L.NORTHSTAR_FACE_ITEM_ART), IDS);
  for (const it of FX.items) {
    const a = L.NORTHSTAR_FACE_ITEM_ART[it.id];
    assert.equal(a.id, it.id); assert.equal(a.slot, it.slot); assert.equal(a.legacy, it.legacy); assert.equal(a.layer, "/" + it.layer.file);
    assert.deepEqual({ ...a.icon }, { x: it.icon.x, y: it.icon.y, side: it.icon.side });
    assert.equal(L.northstarFaceArtFor(it.id), a);
    assert.equal(L.northstarFaceArtForSrc(it.legacy), a);
    assert.equal(L.northstarFaceArtForSrc("https://xn--lrlig-sra.dk" + it.legacy), a, "with an origin");
    // the icon box holds the whole drawing
    const b = it.layer.bbox, half = it.icon.side / 2;
    assert.ok(it.icon.x - half <= b.x0 && it.icon.x + half >= b.x1 && it.icon.y - half <= b.y0 && it.icon.y + half >= b.y1, it.id);
  }
  for (const x of ["cape-red", "aura-sky", "hat-blue", "", null, undefined, "toString"]) assert.equal(L.northstarFaceArtFor(x), null, String(x));
  for (const s of ["/assets/avatar/hat/hat-blue.svg", "/assets/avatar/shirt/cape-red.svg", "", null, "/assets/avatar/mask/panda-mask.svg.png"]) assert.equal(L.northstarFaceArtForSrc(s), null, String(s));
  assert.deepEqual([...L.NORTHSTAR_FACE_SLOTS], ["face", "eyes"], "a mask is drawn under the glasses");
});

test("every one of the 31 heads has its fringe: 29 files, the top knot a bare forehead; anything else none", () => {
  assert.equal(ALL_HAIRS.length, 31);
  for (const h of ALL_HAIRS) {
    const f = L.northstarHairFrontSrc(h);
    if (h.startsWith("nh5b-")) { assert.equal(f, "", h); continue; }
    assert.equal(f, "/assets/avatar-northstar-face/hairfront/head-" + h + "-v1.png", h);
    assert.ok(existsSync(join(ROOT, f.slice(1))), h);
  }
  for (const h of [null, undefined, "", "toString", "nh9-blue"]) assert.equal(L.northstarHairFrontSrc(h), null, String(h));
});

test("on for every pupil (the opening PR): no opt-in needed; ?northstaransigt=1 / =0 is still parsed but cannot turn it off; icons", () => {
  assert.equal(L.NORTHSTAR_FACE_ART, true, "the drawings are open to every pupil on the new figure (D-397 opening)");
  assert.equal(L.NORTHSTAR_FACE_ART_OPT_IN_KEY, "avatar_northstar_face_art");
  STORE.clear();
  assert.equal(L.isNorthstarFaceArtOn(), true, "on without any stored opt-in");
  assert.equal(L.applyNorthstarFaceArtUrlOptIn("?northstaransigt=1"), "1");
  assert.equal(L.isNorthstarFaceArtOn(), true);
  for (const it of FX.items) {
    const ic = L.northstarItemIconFor(it.id), pct = (v) => +(v * 100).toFixed(4) + "%";
    assert.equal(ic.src, "/" + it.layer.file, it.id + ": the icon is the very layer the figure wears");
    assert.equal(ic.width, pct(1024 / it.icon.side)); assert.equal(ic.left, pct(0.5 - it.icon.x / it.icon.side)); assert.equal(ic.top, pct(0.5 - it.icon.y / it.icon.side));
  }
  assert.equal(L.northstarItemIconFor("cape-red").src, "/assets/avatar-northstar-back/cape-red-back-v1.png", "the back items are unchanged");
  assert.equal(L.applyNorthstarFaceArtUrlOptIn("?x=1"), null);
  assert.equal(L.isNorthstarFaceArtOn(), true);
  assert.equal(L.applyNorthstarFaceArtUrlOptIn("?northstaransigt=0"), "0");
  assert.equal(L.isNorthstarFaceArtOn(), true, "=0 removes only a stored opt-in; the flag still decides");
  assert.equal(STORE.has("avatar_northstar_face_art"), false);
  for (const id of IDS) assert.ok(L.northstarItemIconFor(id), id + ": an icon without any opt-in");
  const src = readFileSync(join(ROOT, "js/avatar-layers.js"), "utf8");
  assert.match(src, /export function isNorthstarFaceArtOn\(\) \{\n  if \(NORTHSTAR_FACE_ART\) return true;/, "rollback = the flag false");
});

const cosOf = (id, z = 50) => ({ src: L.NORTHSTAR_FACE_ITEM_ART[id].legacy, z, slot: L.NORTHSTAR_FACE_ITEM_ART[id].slot, isBase: false, inline: false });
const account = (hair) => L.northstarUseAccount({ v: 1, body_type: "neutral", northstar: { outfit: "FRI", top: "top-tee-hip-cream", pants: "bottom-capri-lightblue", shoes: "shoes-sneakers-beige", ...(hair ? { hair } : {}) } });

test("on without opt-in: an owner on the new figure wearing a face item gets it drawn into the figure; without one the figure is as before", () => {
  STORE.clear();
  account("standard");
  for (const id of IDS) assert.deepEqual(L.northstarRenderFor("avatar", [cosOf(id)]).faceItems, [id], id);
  const plain = L.northstarRenderFor("avatar", []);
  assert.ok(plain && plain.plan, "without a face item: the figure as before");
  assert.deepEqual(plain.faceItems, []);
  assert.equal(plain.key, "FRI+top-tee-hip-cream+bottom-capri-lightblue+shoes-sneakers-beige+hair:standard", "the figure key is unchanged");
});

test("on: every head × every item — the item drawn after the head with its own fringe on top; key names it; back/aura untouched", () => {
  STORE.clear(); STORE.set("avatar_northstar_face_art", "1");
  const back = { src: "/assets/avatar/shirt/cape-red.svg", z: -20, slot: "back", isBase: false, inline: false };
  for (const hair of ALL_HAIRS) {
    account(hair);
    const base = L.northstarRenderFor("avatar", []);
    for (const id of IDS) {
      for (const surface of ["avatar", "hub", "quiz", "collection"]) {
        const r = L.northstarRenderFor(surface, [cosOf(id), back]);
        assert.ok(r, hair + " " + id + " " + surface);
        const head = r.plan.findIndex((s) => s.src === L.northstarHeadSrc(hair));
        const step = r.plan[head + 1];
        assert.deepEqual(step, { op: "draw", src: L.NORTHSTAR_FACE_ITEM_ART[id].layer, atop: L.northstarHairFrontSrc(hair) || null, item: id }, hair + " " + id);
        assert.ok(r.plan.slice(head + 2).every((s) => s.op === "shade"), "only the skin shadows after it");
        assert.equal(r.key, base.key + "+face:" + id);
        assert.deepEqual(r.faceItems, [id]);
        assert.equal(r.keyWithoutFace, base.key);
        assert.deepEqual(r.planWithoutFace, base.plan, "the fallback is the figure without the face item");
        assert.deepEqual(r.cosmetics.map((c) => c.src), [back.src], "the back item stays a separate layer behind the figure");
        assert.equal(r.hair, hair);
      }
    }
  }
});

test("glasses and a mask together: the mask first, the glasses on top, each with the fringe on top of it; order of equipping irrelevant", () => {
  STORE.clear(); STORE.set("avatar_northstar_face_art", "1");
  account("h25n2-brown");
  for (const mask of ["hero-mask", "ninja-mask", "panda-mask"]) {
    const a = L.northstarRenderFor("avatar", [cosOf("glasses-round", 55), cosOf(mask)]);
    const b = L.northstarRenderFor("avatar", [cosOf(mask), cosOf("glasses-round", 55)]);
    assert.deepEqual(a.plan, b.plan); assert.equal(a.key, b.key);
    const items = a.plan.filter((s) => s.item).map((s) => [s.item, s.atop]);
    assert.deepEqual(items, [[mask, "/assets/avatar-northstar-face/hairfront/head-h25n2-brown-v1.png"], ["glasses-round", "/assets/avatar-northstar-face/hairfront/head-h25n2-brown-v1.png"]]);
    assert.match(a.key, new RegExp("\\+face:" + mask + ",glasses-round$"));
    assert.deepEqual(a.faceItems, [mask, "glasses-round"]);
  }
});

test("on, but not drawable: another head slot (hat, torso), a wrong slot, or no hairstyle → today's behaviour for the whole avatar", () => {
  STORE.clear(); STORE.set("avatar_northstar_face_art", "1");
  account("standard");
  assert.equal(L.northstarRenderFor("avatar", [cosOf("panda-mask"), { src: "/assets/avatar/hat/hat-blue.svg", z: 45, slot: "headwear" }]), null, "a hat is not drawn on the new figure yet");
  assert.equal(L.northstarRenderFor("avatar", [{ src: "/assets/avatar/shirt/armor-knight.svg", z: 20, slot: "torso" }]), null);
  assert.equal(L.northstarRenderFor("avatar", [{ ...cosOf("panda-mask"), slot: "eyes" }]), null, "the slot must match the item");
  assert.equal(L.northstarRenderFor("avatar", [{ src: "/assets/avatar/mask/other.svg", z: 50, slot: "face" }]), null, "an unknown face item");
  assert.equal(L.northstarRenderFor("shop", [cosOf("panda-mask")]), null, "only the figure's surfaces");
  account("nh5b-grey");
  const r = L.northstarRenderFor("avatar", [cosOf("panda-mask")]);
  assert.equal(r.plan.find((s) => s.item).atop, null, "the top knot has a bare forehead: the item alone");
});

test("compose: the fringe is drawn over the item only where the item is (source-atop), then over the figure; nothing else changes", () => {
  // 4 pixels: figure everywhere; item on pixels 1–3 (opaque, half, opaque); fringe on pixels 0, 2 and 3 (opaque, opaque, half)
  const px = (arr) => new Uint8ClampedArray(arr.flat());
  const FIG = px([[200, 150, 100, 255], [200, 150, 100, 255], [200, 150, 100, 255], [200, 150, 100, 255]]);
  const ITEM = px([[0, 0, 0, 0], [10, 20, 30, 255], [10, 20, 30, 128], [10, 20, 30, 255]]);
  const HAIR = px([[90, 50, 20, 255], [0, 0, 0, 0], [90, 50, 20, 255], [90, 50, 20, 128]]);
  const map = { fig: FIG, item: ITEM, hair: HAIR };
  const out = L.northstarCompose([{ op: "draw", src: "fig", figure: true }, { op: "draw", src: "item", atop: "hair", item: "x" }], (s) => map[s], 4);
  assert.deepEqual([...out.slice(0, 4)], [200, 150, 100, 255], "fringe outside the item: the figure is unchanged");
  assert.deepEqual([...out.slice(4, 8)], [10, 20, 30, 255], "item without fringe");
  const a = 128 / 255; const exp = [90, 50, 20].map((h, c) => Math.round(h * a + [200, 150, 100][c] * (1 - a)));
  assert.deepEqual([...out.slice(8, 11)], exp, "a half-transparent item edge: the fringe colour at the item's alpha");
  const t = 128 / 255; assert.deepEqual([...out.slice(12, 15)], [90, 50, 20].map((h, c) => Math.round(h * t + [10, 20, 30][c] * (1 - t))));
  // without atop the arithmetic is exactly as before
  const old = L.northstarCompose([{ op: "draw", src: "fig", figure: true }, { op: "draw", src: "item" }], (s) => map[s], 4);
  assert.deepEqual([...old.slice(4, 8)], [10, 20, 30, 255]);
});

test("the renderer: atop layers load with the plan; a face file failure → figure without the face items, named, retried next render", () => {
  const r = readFileSync(join(ROOT, "js/avatar-render-c2.js"), "utf8");
  assert.match(r, /const srcs = \[\.\.\.new Set\(plan\.flatMap\(\(s\) => \[s\.src, s\.cut, s\.atop\]\.filter\(Boolean\)\)\)\];/);
  assert.match(r, /url = await northstarFigureUrl\(ns\.keyWithoutFace, ns\.planWithoutFace\);\n        faceLeftOut = ns\.faceItems;/);
  assert.match(r, /nsLeftOut = \[\.\.\.faceLeftOut, \.\.\.nsCos\.leftOut\];/);
  assert.match(r, /p\.catch\(\(\) => _northstarFigures\.delete\(key\)\);/, "a failed figure is never cached");
  assert.doesNotMatch(r.slice(0, r.indexOf('from "./avatar-layers.js"')), /NORTHSTAR_FACE_ITEM_ART|northstarFaceArtFor/, "today's R2/C2 paths never see the table");
  const shop = readFileSync(join(ROOT, "shop.html"), "utf8"), av = readFileSync(join(ROOT, "avatar.html"), "utf8");
  assert.match(shop, /\} else if \(usesNewFigure && isNorthstarFaceArtOn\(\) && northstarFaceArtFor\(item\.id\)\) \{/);
  for (const s of [shop, av]) assert.match(s, /applyNorthstarFaceArtUrlOptIn\(location\.search\);/);
  // no database change: no migration names the new files or the decision
  for (const f of readdirSync(join(ROOT, "supabase/migrations"))) assert.doesNotMatch(readFileSync(join(ROOT, "supabase/migrations", f), "utf8"), /avatar-northstar-face|D-397/, f);
});
