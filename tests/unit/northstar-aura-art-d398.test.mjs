// D-398 — new drawings of Ember-aura, Himmel-aura and Guld-aura for the new figure (Northstar), behind NORTHSTAR_AURA_ART (off; opt-in
// ?northstaraura=1). The owner-approved still drawings (2026-12-16) are served byte for byte and bound by sha256 in the fixture. The
// items keep their ids, prices, ownership and equipped choices: no migration, shop_items.image_url still names the old SVG, and today's
// figure keeps drawing it; Arkane aura is not part of the group. On the Northstar path, with the drawings on, each aura follows the
// D-390 chain: the new layer → the old picture over the whole frame (reserve) → left out of this render only, the figure kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import * as L from "../../js/avatar-layers.js";
import { northstarCosmeticLayers } from "../../js/avatar-render-c2.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FX = JSON.parse(readFileSync(join(ROOT, "tools/avatar/fixtures/northstar-aura-art-d398/approval-aura-art-v1.json"), "utf8"));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const pngSize = (buf) => ({ sig: buf.subarray(1, 4).toString("ascii"), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const IDS = ["aura-ember", "aura-sky", "aura-gold"];

test("the approved aura layers and previews are served byte for byte (still drawings, 0 image calls)", () => {
  assert.equal(FX.decision, "D-398");
  assert.equal(FX.imageCalls, 0);
  assert.equal(FX.static, true);
  assert.equal(FX.approvedPage.sha256, "e3afeddc3dfb9386f8ea59c7f72983825d9671464672fabba75ec5dc29bd593c");
  assert.deepEqual(FX.items.map((i) => i.id), IDS);
  const want = {
    "aura-ember": "0c3d1af00bbcf88e8641be1324e612737ff811f018d387f944a7fe25f5ffbe1d",
    "aura-sky": "dbb88630ac491767fdd6a6f2f38b361695e627fa0c0e107c64674c0be8ba429e",
    "aura-gold": "593c460c1e9611abc54671ecac556030f65a44ca1b23feaf0dd1e8ff05a8097e",
  };
  for (const it of FX.items) {
    const layer = readFileSync(join(ROOT, it.layer.file));
    assert.equal(sha(layer), it.layer.sha256, it.id);
    assert.equal(sha(layer), want[it.id], it.id + ": the approved file");
    assert.equal(layer.length, it.layer.bytes, it.id);
    assert.deepEqual(pngSize(layer), { sig: "PNG", w: 1024, h: 1536 }, it.id + ": the figure's own canvas");
    const preview = readFileSync(join(ROOT, it.preview.file));
    assert.equal(sha(preview), it.preview.sha256, it.id);
    assert.deepEqual(pngSize(preview), { sig: "PNG", w: 240, h: 360 }, it.id);
    assert.ok(readFileSync(join(ROOT, it.legacy.slice(1))).length > 0, it.id + ": the old picture (today's figure, reserve) is still served");
  }
  // exactly the six approved files in the folder, nothing else
  assert.deepEqual(readdirSync(join(ROOT, "assets/avatar-northstar-aura")).sort(), IDS.flatMap((id) => [id + "-aura-v1.png", id + "-preview-v1.png"]).sort());
});

test("the table matches the fixture: one layer per aura, keyed by item id and matched on the old picture; Arkane aura untouched", () => {
  assert.deepEqual(Object.keys(L.NORTHSTAR_AURA_ITEM_ART), IDS);
  for (const it of FX.items) {
    const a = L.NORTHSTAR_AURA_ITEM_ART[it.id];
    assert.equal(a.id, it.id);
    assert.equal(a.kind, "aura");
    assert.equal(a.legacy, it.legacy);
    assert.equal(a.layer, "/" + it.layer.file);
    assert.equal(a.preview, "/" + it.preview.file);
    assert.deepEqual(a.reserve.map((r) => ({ ...r })), it.reserve, it.id + ": the old picture over the whole frame, as the new figure draws it today");
    assert.deepEqual({ ...a.icon }, it.icon, it.id);
    assert.equal(L.northstarAuraArtFor(it.id), a);
    assert.equal(L.northstarAuraArtForSrc(it.legacy), a);
    assert.equal(L.northstarAuraArtForSrc("https://xn--lrlig-sra.dk" + it.legacy), a, "with an origin");
    assert.equal(L.northstarItemArtFor(it.id), null, it.id + ": not a back item");
    assert.equal(L.northstarFaceArtFor(it.id), null, it.id + ": not a face item");
    assert.equal(L.isNorthstarOnlyItem(it.id), false, it.id + " stays an ordinary item, sold to both figures as before");
  }
  for (const x of ["aura-arcane", "cape-red", "", null, undefined, "toString"]) assert.equal(L.northstarAuraArtFor(x), null, String(x));
  for (const s of ["/assets/avatar/aura/aura-arcane.svg", "/assets/avatar/shirt/cape-red.svg", "", null, "/assets/avatar/aura/aura-sky.svg.png"]) assert.equal(L.northstarAuraArtForSrc(s), null, String(s));
  // the aura slot is still drawn behind the figure on the new figure (the aura z, as today)
  assert.ok(L.NORTHSTAR_SUPPORTED_COSMETIC_SLOTS.includes("aura"));
  assert.ok(L.C2_LAYER_Z.aura < 0 && L.C2_LAYER_Z.aura < L.C2_LAYER_Z.back, "behind the figure and behind a back item");
});

test("off by default; only this browser's opt-in (?northstaraura=1, =0 removes it) turns it on; never throws", () => {
  assert.equal(L.NORTHSTAR_AURA_ART, false, "integration only: the owner tries it before an opening PR");
  assert.equal(L.NORTHSTAR_AURA_ART_OPT_IN_KEY, "avatar_northstar_aura_art");
  assert.equal(L.isNorthstarAuraArtOn(), false, "no localStorage here");
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    assert.equal(L.applyNorthstarAuraArtUrlOptIn("?x=1"), null); assert.equal(L.isNorthstarAuraArtOn(), false);
    assert.equal(L.applyNorthstarAuraArtUrlOptIn("?northstaraura=1"), "1"); assert.equal(L.isNorthstarAuraArtOn(), true);
    assert.equal(L.applyNorthstarAuraArtUrlOptIn("?northstaraura=0"), "0"); assert.equal(L.isNorthstarAuraArtOn(), false);
    globalThis.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    assert.equal(L.isNorthstarAuraArtOn(), false); assert.equal(L.applyNorthstarAuraArtUrlOptIn("?northstaraura=1"), "1");
  } finally { delete globalThis.localStorage; }
  const src = readFileSync(join(ROOT, "js/avatar-layers.js"), "utf8");
  // only the Northstar path reads the table: an aura cosmetic gets art only with the aura drawings on; today's paths never see it
  assert.match(src, /: c\.slot === "aura" && isNorthstarAuraArtOn\(\) \? northstarAuraArtForSrc\(c\.src\) : null;/);
  const r = readFileSync(join(ROOT, "js/avatar-render-c2.js"), "utf8");
  assert.doesNotMatch(r.slice(0, r.indexOf('from "./avatar-layers.js"')), /NORTHSTAR_AURA_ITEM_ART|northstarAuraArtFor|isNorthstarAuraArtOn/, "the renderer never looks the table up itself");
});

// A stand-in for the browser's Image: a src in FAIL errors, every other src decodes.
const FAIL = new Set();
class FakeImage {
  set src(v) { this._src = v; }
  get src() { return this._src; }
  get naturalWidth() { return FAIL.has(this._src) ? 0 : 1024; }
  decode() { return FAIL.has(this._src) ? Promise.reject(new Error("nf")) : Promise.resolve(); }
}
const cos = (id) => ({ src: L.NORTHSTAR_AURA_ITEM_ART[id].legacy, z: L.C2_LAYER_Z.aura, isBase: false, inline: false, marker: "northstar-cosmetic", art: L.NORTHSTAR_AURA_ITEM_ART[id] });

test("the failure chain per aura: new layer → old picture over the whole frame → only the aura left out; then shown again", async () => {
  globalThis.Image = FakeImage;
  const warn = console.warn, warned = []; console.warn = (m) => warned.push(String(m));
  try {
    const z = L.C2_LAYER_Z.aura;
    for (const id of IDS) {
      const a = L.NORTHSTAR_AURA_ITEM_ART[id];
      FAIL.clear();
      let r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r, { layers: [{ src: a.layer, z, isBase: false, inline: false, marker: "northstar-cosmetic", item: id, art: "new" }], leftOut: [] });
      FAIL.add(a.layer);
      r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r.leftOut, []);
      assert.deepEqual(r.layers, [{ src: a.legacy, z, isBase: false, inline: false, marker: "northstar-cosmetic", item: id, art: "reserve", transform: null, transformOrigin: null, clipPath: null }]);
      FAIL.add(a.legacy);
      r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r, { layers: [], leftOut: [id] });
      FAIL.clear();
      r = await northstarCosmeticLayers([cos(id)]);
      assert.deepEqual(r.layers.map((l) => [l.src, l.art]), [[a.layer, "new"]]);
    }
    assert.ok(warned.some((m) => /new aura layer failed to load → old aura picture \(D-398\): aura-ember/.test(m)));
    assert.ok(warned.some((m) => /item left out of this render, figure kept \(D-398\): aura-gold/.test(m)));
    // an aura left out does not take a back item with it, and Arkane aura (no new drawing) stays atomic as before
    FAIL.clear(); FAIL.add(L.NORTHSTAR_AURA_ITEM_ART["aura-sky"].layer); FAIL.add(L.NORTHSTAR_AURA_ITEM_ART["aura-sky"].legacy);
    const cape = { src: L.NORTHSTAR_ITEM_ART["cape-red"].legacy, z: -20, isBase: false, inline: false, marker: "northstar-cosmetic", art: L.NORTHSTAR_ITEM_ART["cape-red"] };
    const r = await northstarCosmeticLayers([cos("aura-sky"), cape]);
    assert.deepEqual(r.leftOut, ["aura-sky"]);
    assert.deepEqual(r.layers.map((l) => l.src), [L.NORTHSTAR_ITEM_ART["cape-red"].layer]);
    const arcane = { src: "/assets/avatar/aura/aura-arcane.svg", z, isBase: false, inline: false, marker: "northstar-cosmetic" };
    FAIL.clear(); FAIL.add(arcane.src);
    await assert.rejects(() => northstarCosmeticLayers([arcane]));
  } finally {
    delete globalThis.Image; FAIL.clear(); console.warn = warn;
  }
});

test("icons: each aura card is the approved layer itself, only cropped and scaled — a square around the whole drawing", () => {
  const store = new Map([[L.NORTHSTAR_AURA_ART_OPT_IN_KEY, "1"]]);
  for (const id of IDS) assert.equal(L.northstarItemIconFor(id), null, id + ": no icon while the aura drawings are off (today's card)");
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: () => {}, removeItem: () => {} };
  try {
    for (const it of FX.items) {
      const c = L.NORTHSTAR_AURA_ITEM_ART[it.id].icon, b = it.bbox, i = L.northstarItemIconFor(it.id);
      assert.equal(i.src, "/" + it.layer.file, it.id + ": the very file the figure wears (no other picture)");
      assert.ok(c.x - c.side / 2 <= b.x0 && c.x + c.side / 2 >= b.x1 + 1 && c.y - c.side / 2 <= b.y0 && c.y + c.side / 2 >= b.y1 + 1, it.id + ": the whole drawing is inside the crop");
      assert.ok(c.side <= Math.max(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1) * 1.1, it.id + ": no more than 10 % air");
      const n = (s) => parseFloat(s) / 100;
      assert.ok(Math.abs(n(i.width) - 1024 / c.side) < 1e-6 && Math.abs(n(i.left) - (0.5 - c.x / c.side)) < 1e-6 && Math.abs(n(i.top) - (0.5 - c.y / c.side)) < 1e-6, it.id);
    }
    assert.equal(L.northstarItemIconFor("aura-arcane"), null, "Arkane aura keeps today's card");
    assert.equal(L.northstarItemIconFor("cape-red").src, L.NORTHSTAR_ITEM_ART["cape-red"].layer, "the back icons are unchanged");
  } finally { delete globalThis.localStorage; }
  // the cards: Avatar, Butik and Samling use the icon on the new figure only, with the aura drawings on; the opt-in is read on Avatar and Butik
  const av = readFileSync(join(ROOT, "avatar.html"), "utf8"), shop = readFileSync(join(ROOT, "shop.html"), "utf8"), coll = readFileSync(join(ROOT, "collection.html"), "utf8");
  assert.match(av, /const nsIcon   = onNew && \(isNorthstarBackArtOn\(\) \|\| isNorthstarAuraArtOn\(\)\) \? northstarItemIconFor\(item\.id\) : null;/);
  assert.match(coll, /const nsIcon = onNewFigure && \(isNorthstarBackArtOn\(\) \|\| isNorthstarAuraArtOn\(\)\) \? northstarItemIconFor\(item\.id\) : null;/);
  assert.match(shop, /\} else if \(usesNewFigure && isNorthstarAuraArtOn\(\) && northstarAuraArtFor\(item\.id\)\) \{/);
  for (const page of [av, shop]) assert.match(page, /applyNorthstarAuraArtUrlOptIn\(location\.search\);/);
  // no database change: no migration names the new files
  const mig = readdirSync(join(ROOT, "supabase/migrations")).map((f) => readFileSync(join(ROOT, "supabase/migrations", f), "utf8")).join("\n");
  assert.doesNotMatch(mig, /avatar-northstar-aura/);
});
