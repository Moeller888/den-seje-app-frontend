// D-359 (performance): northstarApprovedOutfits asks the shoe and top gates tens of thousands of times when a page opens. Each gate asks
// whether one combination is on an approved list (up to 1441 strings). Scanning the list for every question blocked the main thread
// ~7 s in WebKit on avatar.html (Optimering's finding 2026-12-14). These tests pin the fix so it cannot fall back, and pin that it
// changes nothing but the speed:
//   1. No gate scans a large array while the wardrobe is built (counted, not timed, so the test is deterministic on any machine).
//   2. Every gate answers exactly as a plain linear scan of the same exported list does, over the whole choice space.
//   3. The lookup cannot go stale: every list it is built from is frozen, so its content can never change after the lookup is made.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../../js/avatar-layers.js";

const LISTS = ["NORTHSTAR_SV1_SHOE_COMBOS", "NORTHSTAR_AB1_BOOT_COMBOS", "NORTHSTAR_LS2_COMBOS", "NORTHSTAR_TANK_COMBOS", "NORTHSTAR_KIT_TOP_COMBOS"];
const has = (obj, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(obj, k);

test("D-359 perf: building the wardrobe scans no large array (the approved lists are looked up, never searched)", async () => {
  // A fresh module instance (own query), so the wardrobe and its lookups are built inside this test, not taken from a cache.
  const M = await import("../../js/avatar-layers.js?d359-lookup-guard");
  const BIG = 64, scans = new Map();
  const orig = { indexOf: Array.prototype.indexOf, includes: Array.prototype.includes, lastIndexOf: Array.prototype.lastIndexOf };
  for (const name of Object.keys(orig)) {
    Array.prototype[name] = function (...args) {
      if (this.length > BIG) scans.set(name + "@" + this.length, (scans.get(name + "@" + this.length) || 0) + 1);
      return orig[name].apply(this, args);
    };
  }
  let size;
  try {
    size = M.northstarApprovedOutfits().size;
    // the gates themselves, asked directly, look up as well
    M.northstarShoeAllowed("K01", null, null, Object.keys(M.NORTHSTAR_SHOE_CHOICES)[0]);
    M.northstarSweaterAllowed("K01", null, null, null, Object.keys(M.NORTHSTAR_KIT_TOPS)[0]);
  } finally {
    for (const name of Object.keys(orig)) Array.prototype[name] = orig[name];
  }
  assert.equal(size, 2745, "the same 2745 approved outfits");
  assert.deepEqual([...scans.entries()], [], "a linear search of a list longer than " + BIG + " entries while building the wardrobe");
});

test("D-359 perf: every shoe and top gate answers exactly as a linear scan of its approved list, over the whole choice space", () => {
  const shoeList = (s) => (has(L.NORTHSTAR_SV1_SHOES, s) ? L.NORTHSTAR_SV1_SHOE_COMBOS : has(L.NORTHSTAR_AB1_BOOTS, s) ? L.NORTHSTAR_AB1_BOOT_COMBOS : null);
  const topList = (w) => (has(L.NORTHSTAR_LS2_SWEATERS, w) ? L.NORTHSTAR_LS2_COMBOS : has(L.NORTHSTAR_TANKS, w) ? L.NORTHSTAR_TANK_COMBOS
    : has(L.NORTHSTAR_KIT_TOPS, w) ? L.NORTHSTAR_KIT_TOP_COMBOS : null);
  const K = [...Object.keys(L.NORTHSTAR_OUTFITS), "K99", null], T = [null, ...Object.keys(L.NORTHSTAR_PRINT_TEES), "bogus"];
  const P = [null, ...Object.keys(L.NORTHSTAR_SOLID_PANTS), "bogus"], S = [null, ...Object.keys(L.NORTHSTAR_SHOE_CHOICES), "bogus"];
  const W = [null, ...Object.keys(L.NORTHSTAR_SELECTABLE_TOPS), "bogus"];
  let asked = 0, yes = 0;
  for (const k of K) for (const t of T) for (const p of P) {
    const beforeShoe = L.northstarOutfitFor(k, t, p, null, null);   // the outfit after the tee and the trousers
    for (const s of S) {
      const sl = shoeList(s);
      const shoeRef = !!beforeShoe && !!sl && sl.includes(beforeShoe.top + "+" + beforeShoe.bottom + "+" + L.NORTHSTAR_SHOE_CHOICES[s].item);
      assert.equal(L.northstarShoeAllowed(k, t, p, s), shoeRef, `shoe ${k} ${t} ${p} ${s}`);
      asked++; if (shoeRef) yes++;
      const beforeTop = L.northstarOutfitFor(k, t, p, s, null);   // the outfit after the shoe
      for (const w of W) {
        const tl = topList(w);
        const topRef = !!beforeTop && !!tl && tl.includes(L.NORTHSTAR_SELECTABLE_TOPS[w].item + "+" + beforeTop.bottom + "+" + beforeTop.shoes);
        if (L.northstarSweaterAllowed(k, t, p, s, w) !== topRef) assert.fail(`top ${k} ${t} ${p} ${s} ${w}: expected ${topRef}`);
        asked++; if (topRef) yes++;
      }
    }
  }
  assert.ok(asked > 100000 && yes > 1000, `the whole space was asked (${asked} questions, ${yes} approved)`);
});

test("D-359 perf: the lookup cannot go stale: each approved list is a frozen array of strings", () => {
  for (const name of LISTS) {
    const list = L[name];
    assert.ok(Array.isArray(list) && list.length > 0, name);
    assert.ok(Object.isFrozen(list), `${name} is frozen, so the lookup built from it always holds exactly its content`);
    assert.ok(list.every((x) => typeof x === "string"), `${name}: strings only`);
    assert.throws(() => { "use strict"; list.push("x"); }, TypeError, `${name} cannot grow`);
  }
});
