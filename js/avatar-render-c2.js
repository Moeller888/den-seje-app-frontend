// ── C2 Avatar Render Pipeline (Section 155G) ──────────────────────────────────
// The SINGLE shared C2 render path. Every surface (avatar.html, hub.html,
// app.js, shop.html, collection.html) MUST mount the C2 avatar through mountC2Avatar() so the
// surfaces can never diverge. Gated by isAvatarV2() at each call site — when the
// flag is OFF, none of this runs and the legacy render is unchanged.
//
// Implements Hair Color Technical Decision v1.0: the hair layer is the only
// INLINE-rendered layer. Its SVG uses fill="var(--hair-base)"/"var(--hair-shadow)";
// this module inlines the SVG and sets those two CSS variables from the identity's
// resolved token pair. All other layers stay <img> (sandboxed, no recolor needed).

import { baseLayersForC2, hairColorTokensFor, C2_LAYER_Z, isAvatarR2, r2StackSrcsFor, R2_STACK_Z, R2_IRIS_DEFAULT, R2_COSMETIC_Z, r2HeadwearTransformFor, r2EyesTransformFor, r2FaceTransformFor, r2FaceZFor, r2RequiresC2Fallback, r2CosmeticRenderable, r2ItemAssetSrcFor, northstarRenderFor, northstarUseAccount, NORTHSTAR_SURFACES, northstarCompose, NORTHSTAR_CANVAS, withoutNorthstarOnly } from "./avatar-layers.js";
import { cdnUrl } from "./cloudinary.js";
import { emitR2RenderObservability } from "./avatar-r2-observability.js";

// In-memory cache of fetched hair SVG text (keyed by src). Hair files are static
// local assets — safe to cache for the session.
const _hairTextCache = new Map();

// Per-element mount generation. Every mountC2Avatar call bumps this; after each
// await the call checks it still owns the element and aborts (without touching the
// DOM) if a newer mount superseded it — so a stale/aborted load can never overwrite
// a newer render (activation-audit F1, race contract §5).
const _mountGen = new WeakMap();

// Preload + decode one image URL off-DOM. Resolves only when the bitmap is fully
// decoded; rejects on HTTP error, decode failure, empty/invalid URL, or a
// zero-width result. This is the atomic gate: the visible R2 stack is only mounted
// once EVERY mandatory layer has resolved here (no partial-R2 flash, F1/§4).
function preloadDecode(url) {
  return new Promise((resolve, reject) => {
    if (typeof url !== "string" || url.length === 0) { reject(new Error("empty url")); return; }
    if (typeof Image === "undefined") { resolve(); return; } // non-DOM env (unit tests) → skip gate
    const img = new Image();
    img.onerror = () => reject(new Error("load error: " + url));
    img.src = url;
    const done = () => {
      if (!img.naturalWidth) { reject(new Error("zero-width: " + url)); return; }
      resolve();
    };
    if (typeof img.decode === "function") {
      img.decode().then(done, () => reject(new Error("decode failed: " + url)));
    } else if (img.complete) {
      done();
    } else {
      img.onload = done;
    }
  });
}

// ── D-242: the Northstar wardrobe figure (flag/opt-in only) ─────────────────────────────────────────
// Every layer of the plan is loaded and decoded first (atomic: one failure → the caller shows today's
// avatar), then the figure is composed ONCE at the master size 1024×1536 with northstarCompose — the
// item pipeline's own arithmetic — and only the finished picture is scaled for display: layers scaled
// one by one leave light seams at the neck and between sleeve and body (D-242). The layers load from
// the origin, never through cdnUrl: a Cloudinary fetch is cross-origin (an unreadable canvas) and may
// re-encode the lossless layers. One composed picture per outfit and page session.
const _northstarFigures = new Map();
function _loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("load error: " + url));
    img.onload = () => resolve(img);
    img.src = url;
  }).then((img) => (typeof img.decode === "function" ? img.decode().then(() => img) : img));
}
async function _composeNorthstarFigure(plan) {
  const { width: w, height: h } = NORTHSTAR_CANVAS;
  const srcs = [...new Set(plan.flatMap((s) => [s.src, s.cut, s.atop].filter(Boolean)))];   // D-397: atop = a face item's fringe
  const imgs = new Map();
  await Promise.all(srcs.map(async (src) => {
    const img = await _loadImage(src);
    if (img.naturalWidth !== w || img.naturalHeight !== h) throw new Error("not " + w + "×" + h + ": " + src);
    imgs.set(src, img);
  }));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d canvas");
  const keep = new Map(), masks = new Set(plan.map((s) => s.cut).filter(Boolean));
  const pixelsOf = (src) => {
    if (keep.has(src)) return keep.get(src);
    ctx.clearRect(0, 0, w, h); ctx.drawImage(imgs.get(src), 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    if (masks.has(src)) keep.set(src, d);
    return d;
  };
  const out = northstarCompose(plan, pixelsOf, w * h);
  ctx.clearRect(0, 0, w, h); ctx.putImageData(new ImageData(out, w, h), 0, 0);
  const blob = await new Promise((resolve) => cv.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("the composed figure could not be encoded");
  const url = URL.createObjectURL(blob);
  await preloadDecode(url);
  return url;
}
// D-390: the Northstar path's cosmetic layers. A cosmetic without a new drawing loads as before and stays atomic: a failure throws, and
// the WHOLE avatar takes today's path (D-242). One of the three back items (D-390) or the three auras (D-398) with a new drawing (only
// while those drawings are on)
// follows its own chain instead, so a missing file never costs the pupil the new figure: (1) the new layer; (2) if that fails, the old
// picture with its individually tested placement (NORTHSTAR_ITEM_ART.reserve: one layer per placement, transform + clip-path); (3) if
// that fails too, only this item is left out of this render (named in leftOut and logged). Nothing is cached, so the next render tries
// the files again and shows the item as soon as a file loads. Ownership and equipment are never touched.
export async function northstarCosmeticLayers(cosmetics) {
  const parts = [], leftOut = [];
  const plain = (c) => ({ src: c.src, z: c.z, isBase: false, inline: false, marker: c.marker });
  await Promise.all((Array.isArray(cosmetics) ? cosmetics : []).map(async (c, i) => {
    if (!c.art) { await preloadDecode(cdnUrl(c.src)); parts[i] = [plain(c)]; return; }
    const a = c.art;
    try {
      await preloadDecode(cdnUrl(a.layer));
      parts[i] = [{ ...plain(c), src: a.layer, item: a.id, art: "new" }];
      return;
    } catch (_e) {
      try { console.warn(a.kind === "aura" ? "avatar-northstar: new aura layer failed to load → old aura picture (D-398): " + a.id
        : "avatar-northstar: new back layer failed to load → old picture with its tested placement (D-390): " + a.id); } catch (_ee) {}
    }
    try {
      await preloadDecode(cdnUrl(a.legacy));
      parts[i] = a.reserve.map((r) => ({ ...plain(c), src: a.legacy, item: a.id, art: "reserve", transform: r.transform, transformOrigin: r.origin, clipPath: r.clipPath || null }));
      return;
    } catch (_e) {
      try { console.warn("avatar-northstar: old picture failed to load too → item left out of this render, figure kept (" + (a.kind === "aura" ? "D-398" : "D-390") + "): " + a.id); } catch (_ee) {}
    }
    parts[i] = [];
    leftOut.push(a.id);
  }));
  return { layers: parts.flat(), leftOut };
}
function northstarFigureUrl(key, plan) {
  if (!_northstarFigures.has(key)) {
    const p = _composeNorthstarFigure(plan);
    _northstarFigures.set(key, p);
    p.catch(() => _northstarFigures.delete(key));   // a failure is retried on the next mount, never cached
  }
  return _northstarFigures.get(key);
}

async function fetchSvgText(src) {
  if (_hairTextCache.has(src)) return _hairTextCache.get(src);
  const res = await fetch(src);
  if (!res.ok) throw new Error(`C2 hair fetch failed: ${src} (${res.status})`);
  const txt = await res.text();
  _hairTextCache.set(src, txt);
  return txt;
}

// Resolve equipped cosmetics into C2 layer descriptors (Section 159B). Legacy
// slot_type names map straight onto C2_LAYER_Z. `resolveSrc(itemId)` returns the
// asset src, or null/undefined if unknown. Defensive PARITY FALLBACK: a missing /
// invalid item, or a slot not in the C2 z-model, is SKIPPED — that slot simply
// does not render; never throws. Mirrors the legacy "if (!item) return" behaviour.
export function c2CosmeticLayers(equippedSlots, resolveSrc) {
  const out = [];
  const slots = (equippedSlots && typeof equippedSlots === "object") ? Object.keys(equippedSlots) : [];
  for (const slot of slots) {
    const z = C2_LAYER_Z[slot];
    if (z == null) continue;                          // unknown slot → skip
    const itemId = equippedSlots[slot];
    if (!itemId) continue;
    const src = (typeof resolveSrc === "function") ? resolveSrc(itemId) : null;
    if (!src) continue;                               // missing/invalid item → skip
    out.push({ slot, src, z });
  }
  return out;
}

// Pure composition: ordered C2 layer descriptors for an identity + its equipped
// cosmetics. [{ src, z, isBase, inline }] — hair carries inline:true. z-index
// governs paint order, so array order is irrelevant to compositing.
// cosmetics: [{ slot, src, z }] (resolved by the surface via c2CosmeticLayers).
export function composeC2Layers(identity, cosmetics = []) {
  const [base, hair] = baseLayersForC2(identity);
  const cos = (Array.isArray(cosmetics) ? cosmetics : [])
    .filter((c) => c && c.src && typeof c.z === "number")
    .map((c) => ({ src: c.src, z: c.z, isBase: false, inline: false }));
  return [base, ...cos, hair];
}

// 167A Phase-2 (PR C): the DECOMPOSED neutral raster stack. Returns the ordered
// descriptor list, or **null when the complete stack does not resolve** — the caller
// must then fall back to the C2/SVG path (never a partial raster avatar).
// Binding order/blend (integration composite §6): base z0 (normal) · blush z2
// (mix-blend multiply, tone-agnostic) · face z3 (normal) · iris z4 (luminance map
// × R2_IRIS_DEFAULT) · eyes-fixed z4 (normal, ON TOP of the iris — same z, so DOM
// order decides: iris is emitted first, deliberately) · cosmetics (Phase-1 safe
// slots only) · hair z40 (luminance map × the identity's hair token).
export function composeR2Layers(identity, cosmetics = []) {
  // D-082 option B (NO SILENT ITEM LOSS): if ANY equipped cosmetic cannot render on the R2 stack,
  // the stack is refused for the WHOLE avatar so the caller renders the complete C2 path with the
  // item visible. Filtering it out silently would show a paid item on C2 and nothing on R2.
  // Checked BEFORE the stack resolve: the decision depends only on what is equipped.
  // D-090 narrowed WHICH items those are — `armor-knight` now has R2 artwork and renders here — but
  // the guard itself is unchanged and still covers neck/body, any future torso item without R2
  // artwork, and any other unsupported slot.
  if (r2RequiresC2Fallback(cosmetics)) return null;   // unsupported equipped item → C2 fallback
  const s = r2StackSrcsFor(identity);
  if (!s) return null;                                // incomplete stack → C2 fallback
  // R2 cosmetic slot-gate: aura/back (behind-figure, unchanged) + headwear (D-079) + eyes/glasses
  // (D-080) + face/mask (D-081). An unsupported slot (neck/torso/body) can no longer reach this
  // filter — the D-082 guard above already refused the whole R2 stack for it, so the filter here is
  // the defensive floor, never the mechanism that hides an equipped item. headwear gets its dedicated R2 z
  // (above hair) + a wrapper transform re-seating the C2-canvas asset onto the R2 head; the eyes
  // COSMETIC gets its own R2 z (6, above the internal eye stack + blink lid, under the hair) + a wrapper
  // transform re-seating the C2-canvas glasses onto the R2 eye-line; the face COSMETIC (mask) gets a
  // per-item R2 z (r2FaceZFor: default 8 under the hair, panda 41 above the hair) + a per-item wrapper
  // transform re-seating the C2-canvas mask onto the R2 face. eyes/face are DOM-tagged "eyes-cosmetic"/
  // "face-cosmetic" — DISTINCT from the mandatory internal "eyes"/"face" layers so they never collide and
  // the blink/expression engines never touch them. All source SVGs are untouched. aura/back keep their
  // exact prior z + no marker/transform.
  const cos = (Array.isArray(cosmetics) ? cosmetics : [])
    .filter((c) => r2CosmeticRenderable(c))
    .map((c) => {
      const z = R2_COSMETIC_Z[c.slot] ?? c.z;
      const layer = { src: c.src, z, isBase: false, inline: false };
      if (c.slot === "torso") {
        // D-090: the ONLY slot that SWAPS the asset instead of re-seating it. The C2 armour is drawn
        // for the C2 arm pose and covers 0 px of the R2 figure (measured, D-082), so R2 uses its own
        // artwork (D-089) while C2 keeps the SVG — one catalog row, two render-path assets. No
        // transform: the raster is authored on the R2 canvas, so it is already in place.
        // Marked MANDATORY (see _R2_MANDATORY_MARKERS): if this asset fails to load, the WHOLE
        // avatar drops to C2. Dropping only the overlay would be the D-082 defect again — a paid
        // item silently missing — and here it is avoidable, because the C2 path still has the SVG.
        layer.marker = "torso-cosmetic";
        layer.src = r2ItemAssetSrcFor("torso", c.src) || c.src;
      } else if (c.slot === "headwear") {
        layer.marker = "headwear";
        const t = r2HeadwearTransformFor(c.src);
        layer.transform = t.transform;
        layer.transformOrigin = t.origin;
      } else if (c.slot === "eyes") {
        layer.marker = "eyes-cosmetic";
        const t = r2EyesTransformFor(c.src);
        layer.transform = t.transform;
        layer.transformOrigin = t.origin;
      } else if (c.slot === "face") {
        layer.marker = "face-cosmetic";
        layer.z = r2FaceZFor(c.src);   // per-item: panda paints above the hair
        const t = r2FaceTransformFor(c.src);
        layer.transform = t.transform;
        layer.transformOrigin = t.origin;
      }
      return layer;
    });
  return [
    { src: s.base,      z: R2_STACK_Z.base,  isBase: true,  inline: false },
    { src: s.blush,     z: R2_STACK_Z.blush, isBase: false, inline: false, blend: "multiply", marker: "blush" },
    { src: s.face,      z: R2_STACK_Z.face,  isBase: false, inline: false, marker: "face" },
    { src: s.eyesIris,  z: R2_STACK_Z.eyes,  isBase: false, inline: false, tint: "iris", marker: "iris" },
    { src: s.eyesFixed, z: R2_STACK_Z.eyes,  isBase: false, inline: false, marker: "eyes" },
    ...cos,
    { src: s.hair,      z: R2_STACK_Z.hair,  isBase: false, inline: false, tint: "hair", marker: "hair-r2" },
  ];
}

// Feature-detect the tint mechanism (plan §6): CSS mask (confines the token fill to
// the map's alpha) + mix-blend multiply (modulates it by the map's luminance). When
// unsupported, the caller renders the untinted map instead — never fails the render.
function r2TintSupported() {
  try {
    return typeof CSS !== "undefined" && typeof CSS.supports === "function" &&
      CSS.supports("mix-blend-mode", "multiply") &&
      (CSS.supports("mask-image", 'url("x")') || CSS.supports("-webkit-mask-image", 'url("x")'));
  } catch (_e) {
    return false;
  }
}

// The single C2 render path. Mounts base (<img>) + hair (inline <svg>, token-
// recolored) into rootEl. Removes only prior C2 layers ([data-c2-layer]); the
// caller manages the expression overlay and blink layer (same eye anchors as the
// C2 base, so they remain compatible). Async because the inline hair SVG is
// fetched. Defensive: any failure leaves the base rendered (hair simply absent).
//
// layerClass: each surface passes its own layer CSS class (avatar.html
// "avatar-layer", hub "profile-avatar-layer", app.js "quiz-avatar-layer", shop
// "preview-layer") so positioning matches that surface. The data-c2-layer markers
// are used for cleanup/detection regardless of class.
// forceC2: explicit renderer override — the caller demands the WHOLE C2/SVG path
// even when the R2 stack would be active (shop preview fix: a non-R2-safe item
// must render complete-C2 so the item stays visible on its proven C2 anchors,
// never an R2 avatar without the item). Default false → behaviour unchanged.
// Which R2 layers are MANDATORY (whole-stack-atomic unit): the base + the neutral
// stack markers. Safe cosmetic overlays (aura/back) are OPTIONAL — a failure there
// drops only that overlay, never the base to C2 (activation-audit F1 / §3).
// "torso-cosmetic" is the one COSMETIC in the mandatory set (D-090), and the asymmetry is
// deliberate. Every other cosmetic re-seats the SAME asset the C2 path uses, so if it fails to load
// C2 would fail identically — dropping just that overlay is the only sensible response. The R2 torso
// garment is a DIFFERENT file that exists only on the R2 path, so a failure there IS recoverable:
// the complete C2 avatar still shows the armour the student paid for. Dropping it individually would
// reproduce D-082 exactly — an R2 figure standing there without the item it is wearing.
const _R2_MANDATORY_MARKERS = new Set(["base", "blush", "face", "iris", "eyes", "hair-r2", "torso-cosmetic"]);
function _isMandatoryR2(layer) {
  return !!layer && (layer.isBase === true || _R2_MANDATORY_MARKERS.has(layer.marker));
}

// Returns the render path actually mounted: "northstar" (D-242, opt-in) | "r2" | "c2" (also stamped on
// rootEl.dataset.avatarRenderPath), or "aborted" when a newer mount superseded this
// one (DOM left untouched). Callers key the blink profile off the returned path so
// an asset-load fallback never leaves R2 lids on a C2 base.
export async function mountC2Avatar(rootEl, identity, { animate = false, layerClass = "avatar-layer", cosmetics = [], forceC2 = false, surface } = {}) {
  if (!rootEl) return "c2";

  // Race/abort contract (§5): claim this element for this mount generation.
  const myGen = (_mountGen.get(rootEl) || 0) + 1;
  _mountGen.set(rootEl, myGen);
  const isCurrent = () => _mountGen.get(rootEl) === myGen;

  // D-076 pilot observability: track WHY we fall back to C2 (only distinguishable causes).
  // Emitted once centrally before the final return; advisory + fail-soft; never on "aborted".
  let fellBackReason = null;

  // The whole render body runs under one try/catch so an otherwise-UNHANDLED exception is
  // reported as result "render_failed" then RE-THROWN unchanged (identical error/stack/rejection
  // → callers behave exactly as before). Handled C2 fallbacks return "c2" normally and are NOT
  // caught here (they are classified c2_fallback below). Observability never affects the render.
  try {
  // 167A Phase-2 (PR C): use the decomposed raster stack ONLY when AVATAR_R2 is on AND
  // the COMPLETE stack resolves for this identity (U2: neutral × medium only); any
  // missing piece → composeR2Layers returns null → the existing C2/SVG path
  // (byte-for-byte). Default off → C2. forceC2 → always the C2 path.
  // D-242: the Northstar wardrobe figure — only with AVATAR_NORTHSTAR_WARDROBE or this browser's opt-in, a
  // stored K outfit, a quiz/hub/avatar surface and no equipped item outside aura/back. Atomic: the figure and
  // every supported cosmetic must load, or the WHOLE avatar takes today's path below (no item lost silently).
  // The student's stored identity and equipment are only read, never changed.
  let nsLayers = null;
  let nsLeftOut = [];   // D-390: back items left out of this Northstar render because both their files failed; D-397: face items whose files failed
  // D-357: the pupil's own stored choice, on the surfaces that can show the figure; shop previews and forced C2 name no account.
  if (!forceC2 && NORTHSTAR_SURFACES.indexOf(surface) !== -1) northstarUseAccount(identity);
  const ns = forceC2 ? null : northstarRenderFor(surface, cosmetics);
  if (ns) {
    try {
      let url, faceLeftOut = [];
      try {
        url = await northstarFigureUrl(ns.key, ns.plan);
      } catch (e) {
        // D-397: a face item's front layer or its fringe failed to load → the figure without the face items (clothes and hairstyle
        // stay; ownership and equipment untouched); nothing is cached, so the next render tries the files again
        if (!Array.isArray(ns.faceItems) || ns.faceItems.length === 0 || !ns.planWithoutFace) throw e;
        if (!isCurrent()) return "aborted";
        try { console.warn("avatar-northstar: a face layer failed to load → face items left out of this render, figure kept (D-397): " + ns.faceItems.join(",")); } catch (_ee) {}
        url = await northstarFigureUrl(ns.keyWithoutFace, ns.planWithoutFace);
        faceLeftOut = ns.faceItems;
      }
      if (!isCurrent()) return "aborted";
      const nsCos = await northstarCosmeticLayers(ns.cosmetics);   // D-390: per-item chain for the new back drawings
      if (!isCurrent()) return "aborted";
      nsLayers = [{ src: url, z: 0, isBase: true, inline: false, origin: true }, ...nsCos.layers];
      nsLeftOut = [...faceLeftOut, ...nsCos.leftOut];
    } catch (_e) {
      if (!isCurrent()) return "aborted";
      try { console.warn("avatar-northstar: a layer failed to load → today's avatar"); } catch (_ee) {}
      nsLayers = null;
    }
  }

  // D-389: today's figure (R2/C2) never draws an item made for the new figure only (Nattekappe): it is left out, not drawn wrongly.
  // The pupil keeps owning and wearing it; the Northstar path above draws it as a back layer.
  if (!nsLayers) cosmetics = withoutNorthstarOnly(cosmetics);

  let r2Layers = (!nsLayers && !forceC2 && isAvatarR2()) ? composeR2Layers(identity, cosmetics) : null;

  // D-082 option B: distinguish the "equipped item the R2 stack cannot render" fallback from the
  // identity-ineligible one, so the pilot can tell the two apart. Advisory only — the render
  // decision was already made inside composeR2Layers; this just labels it.
  if (!nsLayers && !forceC2 && isAvatarR2() && !r2Layers && r2RequiresC2Fallback(cosmetics)) {
    fellBackReason = "unsupported_cosmetic_equipped";
  }

  // ATOMIC R2 GATE (activation-audit F1 / §3 / §4): before making the R2 stack
  // visible, preload+decode EVERY mandatory layer off-DOM. If any mandatory layer
  // fails (HTTP 4xx/5xx, onerror, decode reject, zero-width, empty URL), drop the
  // WHOLE stack to the complete C2 path — never a partial R2 stack, never a broken
  // base. Optional safe overlays that fail are dropped individually (base survives).
  if (r2Layers) {
    const mandatory = r2Layers.filter(_isMandatoryR2);
    const optional  = r2Layers.filter((l) => !_isMandatoryR2(l));
    try {
      await Promise.all(mandatory.map((l) => preloadDecode(cdnUrl(l.src))));
    } catch (err) {
      // One controlled, non-sensitive warning (§9): reason only, no identity/token.
      try { console.warn("avatar-r2: mandatory layer failed to load → C2 fallback"); } catch (_e) {}
      r2Layers = null; // atomic whole-stack fallback
      fellBackReason = "required_asset_failed"; // D-076 observability reason
    }
    if (!isCurrent()) return "aborted"; // a newer mount took over during preload — do not touch the DOM
    if (r2Layers) {
      // Preload optional overlays; keep only the ones that decoded (individual drop).
      const kept = [];
      await Promise.all(optional.map(async (l) => {
        try { await preloadDecode(cdnUrl(l.src)); kept.push(l); }
        catch (_e) { try { console.warn("avatar-r2: optional overlay dropped (load failed)"); } catch (_ee) {} }
      }));
      if (!isCurrent()) return "aborted";
      r2Layers = r2Layers.filter((l) => _isMandatoryR2(l) || kept.includes(l));
    }
  }

  const layers = nsLayers || r2Layers || composeC2Layers(identity, cosmetics);
  const path = nsLayers ? "northstar" : r2Layers ? "r2" : "c2";
  const tokens = hairColorTokensFor(identity);
  const cls = (kind) => layerClass + (animate ? " layer-fade-in" : "");

  // Remove previously mounted C2 layers (idempotent re-render). Also clear the
  // render-complete signal so a re-render is not mistaken for the finished frame
  // (see markAvatarRendered); it is re-set once the full composite has decoded.
  // Done AFTER the atomic preload so the prior render stays visible until the new
  // complete stack is ready (no blank/partial window, §4).
  rootEl.querySelectorAll("[data-c2-layer]").forEach((n) => n.remove());
  rootEl.removeAttribute("data-avatar-rendered");
  if (rootEl.dataset) rootEl.dataset.avatarRenderPath = path; // real DOM always has dataset; guard for mocks
  // D-390: which items this render left out (both files failed); cleared by the next render that draws them
  if (path === "northstar" && nsLeftOut.length) rootEl.setAttribute("data-northstar-left-out", nsLeftOut.join(","));
  else rootEl.removeAttribute("data-northstar-left-out");
  // D-242: the figure has its own painted face — a C2 expression overlay left by an earlier render is
  // hidden on the Northstar path and shown again when a later render leaves it.
  rootEl.querySelectorAll(".avatar-expr-overlay").forEach((n) => {
    if (path === "northstar") { n.style.display = "none"; n.setAttribute("data-northstar-hidden", "1"); }
    else if (n.getAttribute("data-northstar-hidden")) { n.style.display = ""; n.removeAttribute("data-northstar-hidden"); }
  });

  // R2 only: scope the stack's mix-blend layers (blush/tints) to the avatar composite
  // so they can never blend with the page behind it. Visually inert on its own, and
  // the C2 branch is untouched (no style write on the C2 path).
  if (r2Layers) rootEl.style.isolation = "isolate";

  const tintOk = r2TintSupported();

  for (const layer of layers) {
    if (!isCurrent()) return "aborted"; // superseded mid-build → stop mutating the DOM
    if (layer.inline) {
      const wrap = document.createElement("div");
      wrap.setAttribute("data-c2-layer", "hair");
      wrap.className = cls("hair");
      wrap.style.zIndex = String(layer.z);
      // Token flow: identity.hair_color → {base, shadow} → CSS vars on the wrapper,
      // inherited by the inline hair SVG's fill="var(--hair-base|shadow)".
      wrap.style.setProperty("--hair-base", tokens.base);
      wrap.style.setProperty("--hair-shadow", tokens.shadow);
      try {
        const svgText = await fetchSvgText(layer.src);
        if (!isCurrent()) return "aborted"; // superseded during hair fetch
        wrap.innerHTML = svgText;
        rootEl.appendChild(wrap);
      } catch (_e) {
        // Fail-soft: skip hair, keep the base. Never throw out of render.
      }
    } else if (layer.tint && tintOk) {
      // Phase-2 tinted luminance layer (plan §6): wrapper masked to the map's alpha,
      // background = the tint token, inner <img> (the map) multiplies over it →
      // rendered = map luminance × token, confined to the map's silhouette.
      // Tokens: hair → the identity's existing --hair-base token (155E model,
      // token-faithful default per the integration countersign §3 option a);
      // iris → R2_IRIS_DEFAULT (U1 measured Master-brown; no EYE_COLOR system).
      const src = cdnUrl(layer.src);
      const tintColor = layer.tint === "hair" ? tokens.base : R2_IRIS_DEFAULT;
      const wrap = document.createElement("div");
      wrap.setAttribute("data-c2-layer", layer.marker || "tint");
      wrap.className = cls("tint");
      wrap.style.zIndex = String(layer.z);
      wrap.style.setProperty("--hair-base", tokens.base);
      wrap.style.backgroundColor = tintColor;
      wrap.style.webkitMaskImage = 'url("' + src + '")';
      wrap.style.webkitMaskSize = "100% 100%";
      wrap.style.webkitMaskRepeat = "no-repeat";
      wrap.style.maskImage = 'url("' + src + '")';
      wrap.style.maskSize = "100% 100%";
      wrap.style.maskRepeat = "no-repeat";
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.style.cssText = "display:block;width:100%;height:100%;mix-blend-mode:multiply;";
      wrap.appendChild(img);
      rootEl.appendChild(wrap);
    } else {
      const img = document.createElement("img");
      img.setAttribute("data-c2-layer", layer.marker || (layer.isBase ? "base" : "cosmetic"));
      img.className = cls("base");
      // 157G: optional Cloudinary delivery for RASTER layers. Default-off + raster-only
      // → returns layer.src unchanged today. Fail-soft. A tint layer without tint
      // support lands here too → renders the untinted map (plan §6 fallback).
      img.src = layer.origin ? layer.src : cdnUrl(layer.src);   // D-242: the composed figure is a local blob
      img.alt = "";
      img.style.zIndex = String(layer.z);
      if (layer.blend) img.style.mixBlendMode = layer.blend;   // blush: multiply
      // R2 cosmetic re-seat transform (D-079, headwear): applied to the layer only; source untouched.
      if (layer.transform) {
        img.style.transform = layer.transform;
        img.style.transformOrigin = layer.transformOrigin || "center";
      }
      // D-390: the reserve placement of the old wings is one half of the picture per layer
      if (layer.clipPath) img.style.clipPath = layer.clipPath;
      if (layer.item) { img.setAttribute("data-northstar-item", layer.item); img.setAttribute("data-northstar-art", layer.art || ""); }
      rootEl.appendChild(img);
    }
  }

  // D-076: single central emission, only when the result is final and this mount is current.
  // Never on "aborted"/missing root; the helper is silent for a missing/invalid surface and
  // for a non-opted-in browser. Fail-soft wrapper so it can never affect the returned render.
  // D-242: the opt-in Northstar path reports nothing (it is neither an R2 render nor a C2 fallback).
  if (isCurrent() && path !== "northstar") {
    const result = path === "r2" ? "r2" : "c2_fallback";
    const reason = path === "r2"
      ? "unknown"
      : (fellBackReason || (forceC2 ? "forced_c2" : "identity_ineligible"));
    try { emitR2RenderObservability({ surface, result, reason, root: rootEl }); } catch (_e) {}
  }

  return path;
  } catch (err) {
    // Otherwise-unhandled render exception → advisory render_failed, then RE-THROW the identical
    // error (preserves rejection/stack/caller semantics; see the D-076 audit in the PR). Only the
    // CURRENT mount reports: a superseded/stale mount must neither emit nor consume the root's dedup
    // slot, so a later current mount on the same root can still emit its correct final result.
    if (isCurrent()) {
      try { emitR2RenderObservability({ surface, result: "render_failed", reason: "render_exception", root: rootEl }); } catch (_e) {}
    }
    throw err;
  }
}

// Render-complete signal for deterministic screenshots (golden tests) and any
// consumer that needs the avatar fully painted. Awaits every layer image in
// rootEl — base + cosmetics AND the expression engine's neutral face overlay,
// which is added after mountC2Avatar — to decode, then marks the container.
// Call at the END of a page's avatar render sequence (after the life engines
// have attached their overlay). Fail-soft: never throws out of a render.
export async function markAvatarRendered(rootEl) {
  if (!rootEl) return;
  try {
    const imgs = Array.from(rootEl.querySelectorAll("img"));
    await Promise.all(
      imgs.map((img) =>
        (typeof img.decode === "function" ? img.decode() : Promise.resolve()).catch(() => {})
      )
    );
  } catch (_e) {
    // ignore — mark rendered regardless so waiters never hang on a partial failure
  }
  rootEl.setAttribute("data-avatar-rendered", "1");
}
