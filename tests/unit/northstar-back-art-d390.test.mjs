// D-390 — new drawings of Rød Kappe, Galakskappe and Dragevinger for the new figure (Northstar), behind NORTHSTAR_BACK_ART (on since the
// opening PR; merged off in b21aa80b).
// The approved variant A layers and their shop previews are served byte for byte and bound by sha256 in the fixture. The items keep
// their ids, prices, ownership and equipped choices: no migration, shop_items.image_url still names the old SVG, and today's figure
// keeps drawing it. On the Northstar path, with the drawings on, each item follows its own chain: the new layer → the old picture with
// its tested placement (reserve) → left out of this render only, the figure kept. Nothing is cached, so a later render tries again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import * as L from "../../js/avatar-layers.js";
import { northstarCosmeticLayers } from "../../js/avatar-render-c2.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FX = JSON.parse(readFileSync(join(ROOT, "tools/avatar/fixtures/northstar-back-art-d390/approval-back-art-v1.json"), "utf8"));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const pngSize = (buf) => ({ sig: buf.subarray(1, 4).toString("ascii"), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const IDS = ["cape-red", "galaxy-cape", "wings-dragon"];

test("the approved layers and shop previews are served byte for byte (variant A of each; Rød Kappe without clasps)", () => {
  assert.equal(FX.decision, "D-390");
  assert.equal(FX.imageCalls, 0);
  assert.equal(FX.approvedPage.sha256, "20148e780cf5e297e09c1a46e2cb23831117942260219258fad51311b6967f1e");
  assert.deepEqual(FX.items.map((i) => [i.id, i.variant]), [["cape-red", "red-a"], ["galaxy-cape", "galaxy-a"], ["wings-dragon", "wings-a"]]);
  assert.ok(FX.notChosen.some((s) => /red-b/.test(s)), "the clasp variant is not chosen");
  for (const it of FX.items) {
    const layer = readFileSync(join(ROOT, it.layer.file));
    assert.equal(sha(layer), it.layer.sha256, it.id);
    assert.equal(layer.length, it.layer.bytes, it.id);
    assert.deepEqual(pngSize(layer), { sig: "PNG", w: 1024, h: 1536 }, it.id + ": the figure's own canvas");
    const preview = readFileSync(join(ROOT, it.preview.file));
    assert.equal(sha(preview), it.preview.sha256, it.id);
    assert.deepEqual(pngSize(preview), { sig: "PNG", w: 240, h: 360 }, it.id);
    assert.ok(readFileSync(join(ROOT, it.legacy.slice(1))).length > 0, it.id + ": the old picture (reserve) is still served");
  }
  assert.equal(sha(readFileSync(join(ROOT, "assets/avatar-northstar-back/cape-red-back-v1.png"))), "83f55fdfd26c2242b246138023068091ea8588c952382db677fa460a0e4c9b62");
  assert.equal(sha(readFileSync(join(ROOT, "assets/avatar-northstar-back/galaxy-cape-back-v1.png"))), "5f9f74c9d3d754f652a0a8d525675093841b45db6b6f8e1f3e45a60d5039124f");
  assert.equal(sha(readFileSync(join(ROOT, "assets/avatar-northstar-back/wings-dragon-back-v1.png"))), "b35c0c84019ff6a8d9091d07c093bd5ac5298e036fbe8fae8ba1c3822ebc27d1");
});

test("the table matches the fixture: one back layer per item, keyed by item id and matched on the old picture; reserve = tested placement", () => {
  assert.deepEqual(Object.keys(L.NORTHSTAR_ITEM_ART), IDS);
  for (const it of FX.items) {
    const a = L.NORTHSTAR_ITEM_ART[it.id];
    assert.equal(a.id, it.id);
    assert.equal(a.legacy, it.legacy);
    assert.equal(a.layer, "/" + it.layer.file);
    assert.equal(a.preview, "/" + it.preview.file);
    assert.deepEqual(a.reserve.map((r) => ({ ...r })), it.reserve);
    assert.equal(L.northstarItemArtFor(it.id), a);
    assert.equal(L.northstarItemArtForSrc(it.legacy), a);
    assert.equal(L.northstarItemArtForSrc("https://xn--lrlig-sra.dk" + it.legacy), a, "with an origin");
  }
  // the placements are the fit trial's boxes on the 1024×1536 frame
  const pct = (v, d) => (v / d * 100).toFixed(4) + "%";
  for (const it of FX.items.filter((i) => i.fit.mode === "box")) {
    const f = it.fit;
    assert.equal(it.reserve[0].transform, `translate(${pct(f.x, 1024)}, ${pct(f.y, 1536)}) scale(${(f.w / 1024).toFixed(5)}, ${(f.h / 1536).toFixed(5)})`, it.id);
  }
  const w = FX.items[2].fit;
  assert.equal(FX.items[2].reserve[0].transform, `translate(${pct(w.left.x, 1024)}, ${pct(w.left.y, 1536)}) scale(${(w.left.w / 512).toFixed(5)}, ${(w.left.h / 1536).toFixed(5)})`);
  assert.equal(FX.items[2].reserve[1].transform, `translate(${pct(w.right.x - w.right.w, 1024)}, ${pct(w.right.y, 1536)}) scale(${(w.right.w / 512).toFixed(5)}, ${(w.right.h / 1536).toFixed(5)})`);
  for (const x of ["cape-nattekappe", "aura-sky", "", null, undefined, "toString"]) assert.equal(L.northstarItemArtFor(x), null, String(x));
  for (const s of ["/assets/avatar-northstar-cape/nattekappe-back-v1.png", "/assets/avatar/aura/aura-sky.svg", "", null, "/assets/avatar/shirt/cape-red.svg.png"]) assert.equal(L.northstarItemArtForSrc(s), null, String(s));
});

test("on for every pupil (the opening PR): no opt-in needed; ?northstarryg=1 / =0 is still parsed but cannot turn it off", () => {
  assert.equal(L.NORTHSTAR_BACK_ART, true, "the drawings are open to every pupil on the new figure (D-390 opening)");
  assert.equal(L.NORTHSTAR_BACK_ART_OPT_IN_KEY, "avatar_northstar_back_art");
  assert.equal(L.isNorthstarBackArtOn(), true, "on without any stored opt-in (no localStorage here)");
  assert.equal(L.applyNorthstarBackArtUrlOptIn("?northstarryg=1"), "1");
  assert.equal(L.applyNorthstarBackArtUrlOptIn("?northstarryg=0"), "0");
  assert.equal(L.applyNorthstarBackArtUrlOptIn("?x=1"), null);
  assert.equal(L.isNorthstarBackArtOn(), true, "=0 removes only a stored opt-in; the flag still decides");
  const src = readFileSync(join(ROOT, "js/avatar-layers.js"), "utf8");
  assert.match(src, /export function isNorthstarBackArtOn\(\) \{\n  if \(NORTHSTAR_BACK_ART\) return true;\n  try \{ return typeof localStorage !== "undefined" && localStorage\.getItem\(NORTHSTAR_BACK_ART_OPT_IN_KEY\) === "1"; \} catch \(_e\) \{ return false; \}\n\}/);
  // only the Northstar path reads the table: a back cosmetic gets art only with the drawings on; today's paths never see it
  // (D-398 adds the auras as a second branch of the same expression; a back item still gets art only from this table, flag on)
  assert.match(src, /const art = c\.slot === "back" && isNorthstarBackArtOn\(\) \? northstarItemArtForSrc\(c\.src\)\n/);
  const r = readFileSync(join(ROOT, "js/avatar-render-c2.js"), "utf8");
  assert.equal((r.match(/northstarCosmeticLayers\(/g) || []).length, 2, "defined once, called once (the Northstar branch)");
  assert.ok(r.indexOf("northstarCosmeticLayers(ns.cosmetics)") < r.indexOf("composeR2Layers(identity, cosmetics)"));
  assert.doesNotMatch(r.slice(0, r.indexOf('from "./avatar-layers.js"')), /NORTHSTAR_ITEM_ART|northstarItemArtFor|isNorthstarBackArtOn/, "the renderer never looks the table up itself: today's R2/C2 paths draw the old pictures");
});

// A stand-in for the browser's Image: a src in FAIL errors, every other src decodes. Records every src tried.
const FAIL = new Set(), TRIED = [];
class FakeImage {
  set src(v) { this._src = v; TRIED.push(v); }
  get src() { return this._src; }
  get naturalWidth() { return FAIL.has(this._src) ? 0 : 1024; }
  decode() { return FAIL.has(this._src) ? Promise.reject(new Error("nf")) : Promise.resolve(); }
}
const cos = (id) => ({ src: L.NORTHSTAR_ITEM_ART[id].legacy, z: -20, isBase: false, inline: false, marker: "northstar-cosmetic", art: L.NORTHSTAR_ITEM_ART[id] });

test("the failure chain per item: new layer → old picture with its tested placement → only the item left out; then shown again", async () => {
  globalThis.Image = FakeImage;
  try {
    for (const id of IDS) {
      const a = L.NORTHSTAR_ITEM_ART[id];
      // 1. the new layer loads: one layer, the new drawing, behind the figure
      FAIL.clear();
      let r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r.leftOut, []);
      assert.deepEqual(r.layers, [{ src: a.layer, z: -20, isBase: false, inline: false, marker: "northstar-cosmetic", item: id, art: "new" }]);
      // 2. the new file is missing: the old picture with the individually tested placement (two clipped halves for the wings)
      FAIL.add(a.layer);
      r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r.leftOut, []);
      assert.equal(r.layers.length, a.reserve.length);
      r.layers.forEach((l, i) => {
        assert.equal(l.src, a.legacy); assert.equal(l.z, -20); assert.equal(l.art, "reserve"); assert.equal(l.item, id);
        assert.equal(l.transform, a.reserve[i].transform); assert.equal(l.transformOrigin, "0 0"); assert.equal(l.clipPath, a.reserve[i].clipPath);
      });
      // 3. both files are missing: only this item is left out; nothing is thrown (the figure is kept)
      FAIL.add(a.legacy);
      r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r, { layers: [], leftOut: [id] });
      // 4. the files work again: the next render shows the new drawing (nothing cached)
      FAIL.clear();
      r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r.layers.map((l) => [l.src, l.art]), [[a.layer, "new"]]);
    }
    // a cosmetic without a new drawing (the Nattekappe, an aura) stays atomic as before: a failure throws → today's path for the avatar
    const aura = { src: "/assets/avatar/aura/aura-sky.svg", z: -30, isBase: false, inline: false, marker: "northstar-cosmetic" };
    assert.deepEqual((await northstarCosmeticLayers([aura])).layers, [aura]);
    FAIL.add(aura.src);
    await assert.rejects(() => northstarCosmeticLayers([aura]));
    // one item left out does not take the others with it
    FAIL.clear(); FAIL.add(L.NORTHSTAR_ITEM_ART["cape-red"].layer); FAIL.add(L.NORTHSTAR_ITEM_ART["cape-red"].legacy);
    const r = await northstarCosmeticLayers([cos("cape-red"), { ...aura }]);
    assert.deepEqual(r.leftOut, ["cape-red"]);
    assert.deepEqual(r.layers.map((l) => l.src), [aura.src]);
  } finally {
    delete globalThis.Image; FAIL.clear();
  }
});

test("the renderer applies clip-path and names the item; Butik shows the new picture only to a pupil on the new figure with the drawings on", () => {
  const r = readFileSync(join(ROOT, "js/avatar-render-c2.js"), "utf8");
  assert.match(r, /if \(layer\.clipPath\) img\.style\.clipPath = layer\.clipPath;/);
  assert.match(r, /if \(path === "northstar" && nsLeftOut\.length\) rootEl\.setAttribute\("data-northstar-left-out", nsLeftOut\.join\(","\)\);\n  else rootEl\.removeAttribute\("data-northstar-left-out"\);/);
  const shop = readFileSync(join(ROOT, "shop.html"), "utf8");
  assert.match(shop, /\} else if \(usesNewFigure && isNorthstarBackArtOn\(\) && northstarItemArtFor\(item\.id\)\) \{/);
  assert.match(shop, /applyNorthstarBackArtUrlOptIn\(location\.search\);/);
  assert.match(readFileSync(join(ROOT, "avatar.html"), "utf8"), /applyNorthstarBackArtUrlOptIn\(location\.search\);/);
  // no database change: no migration names the new files
  for (const id of IDS) assert.equal(L.isNorthstarOnlyItem(id), false, id + " stays an ordinary item, sold to both figures as before");
});

// Icon fix (2026-12-04): on the new figure the item cards show the item itself, cropped from the approved layer the figure wears.
// The measured bounding boxes of the drawings (alpha >= 1, on the approved 1024×1536 layers) must lie inside each square crop.
const ICON_BOX = { "cape-red": [289, 734, 444, 1132], "galaxy-cape": [227, 795, 385, 1096], "wings-dragon": [181, 842, 220, 716] };
test("icon fix: each icon is the approved layer itself, only cropped and scaled — a square around the whole drawing", () => {
  assert.deepEqual(Object.keys(L.NORTHSTAR_ITEM_ICON_CROP).sort(), [...IDS].sort());
  for (const id of IDS) {
    const c = L.NORTHSTAR_ITEM_ICON_CROP[id], [x0, x1, y0, y1] = ICON_BOX[id], i = L.northstarItemIconFor(id);
    assert.equal(i.src, L.NORTHSTAR_ITEM_ART[id].layer, id + ": the very file the figure wears (no other picture)");
    assert.equal(i.src, "/" + FX.items.find((it) => it.id === id).layer.file, id + ": the approved, sha256-bound layer");
    assert.ok(c.x - c.side / 2 <= x0 && c.x + c.side / 2 >= x1 + 1 && c.y - c.side / 2 <= y0 && c.y + c.side / 2 >= y1 + 1, id + ": the whole drawing is inside the crop");
    assert.ok(c.side <= Math.max(x1 - x0 + 1, y1 - y0 + 1) * 1.1, id + ": the item fills the card (no more than 10 % air)");
    const n = (s) => parseFloat(s) / 100;   // the percentages map the crop square onto the card box
    assert.ok(Math.abs(n(i.width) - 1024 / c.side) < 1e-6 && Math.abs(n(i.left) - (0.5 - c.x / c.side)) < 1e-6 && Math.abs(n(i.top) - (0.5 - c.y / c.side)) < 1e-6, id);
  }
  for (const x of ["cape-nattekappe", "aura-sky", "", null, undefined, "toString"]) assert.equal(L.northstarItemIconFor(x), null, String(x));
  // the cards: Avatar and Butik use it on the new figure only (drawings on); today's figure keeps the old picture
  const av = readFileSync(join(ROOT, "avatar.html"), "utf8"), shop = readFileSync(join(ROOT, "shop.html"), "utf8");
  assert.match(av, /const nsIcon   = onNew && \(isNorthstarBackArtOn\(\) \|\| isNorthstarAuraArtOn\(\)\) \? northstarItemIconFor\(item\.id\) : null;/);   // D-398 adds the auras
  assert.match(shop, /const icon = northstarItemIconFor\(item\.id\);/);
  assert.doesNotMatch(shop, /northstarItemArtFor\(item\.id\)\.preview/, "Butik no longer shows the fixed figure picture for the three");
  // Samling (collection.html) uses the same icon function on the new figure; it learns the figure from the profile row it already reads
  const coll = readFileSync(join(ROOT, "collection.html"), "utf8");
  assert.match(coll, /select\("equipped_slots, active_title, avatar_identity"\)/);
  assert.match(coll, /const onNewFigure    = usesNorthstarFigure\(profileResult\.data\?\.avatar_identity \?\? null\);/);
  assert.match(coll, /const nsIcon = onNewFigure && \(isNorthstarBackArtOn\(\) \|\| isNorthstarAuraArtOn\(\)\) \? northstarItemIconFor\(item\.id\) : null;/);   // D-398 adds the auras
});
