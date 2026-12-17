// Social Profiles — draws another pupil's avatar from a validated 'avatar/1' descriptor (D-392).
//
// No parallel avatar system: this calls the ONE shared renderer (mountC2Avatar, js/avatar-render-c2.js) with
// the same identity/cosmetics shape the pupil's own hub uses, on the surface "social" (js/avatar-layers.js
// NORTHSTAR_SURFACES), so a classmate sees the same figure the pupil sees. New hairstyles and items that the
// avatar system supports are therefore drawn without any code here.
//
// COST CONTROL (leaderboard with many rows):
//   - lazy: a thumbnail is drawn only when it scrolls near the viewport (IntersectionObserver);
//   - serial: one render at a time (the Northstar figure is composed on a canvas — bounded CPU, and the
//     renderer's per-page figure cache makes equal outfits cheap);
//   - assets are the static, browser-cached files the avatar system already serves; no per-item request to
//     the database and no AI call.
// FALLBACK: any failure leaves the neutral placeholder in place; one broken avatar never affects other rows.
import { mountC2Avatar, c2CosmeticLayers } from "../avatar-render-c2.js";
import { rendererIdentity, rendererCosmetics } from "./contract.js";

const LAYER_CLASS = "sp-avatar-layer";
const STATIC_FACE = "/assets/avatar/expressions/expr-neutral.svg";

let _chain = Promise.resolve();

/**
 * Renders a descriptor into `stage` (an element whose children become absolutely positioned layers).
 * Serialised with every other social render on the page. Never throws.
 * @returns {Promise<string>} the render path ("northstar" | "r2" | "c2" | "aborted" | "failed")
 */
export function renderSocialAvatar(stage, descriptor) {
  const job = _chain.then(async () => {
    if (!stage || !stage.isConnected) return "aborted";
    try {
      const { slots, resolve } = rendererCosmetics(descriptor);
      const cosmetics = c2CosmeticLayers(slots, resolve);
      const path = await mountC2Avatar(stage, rendererIdentity(descriptor), {
        layerClass: LAYER_CLASS, cosmetics, surface: "social",
      });
      // The C2 base is faceless (the expression engine owns the face on the pupil's own pages); a static
      // view adds the neutral face like the shop previews do. R2 and Northstar carry their own face.
      if (path === "c2") {
        const face = stage.ownerDocument.createElement("img");
        face.className = LAYER_CLASS;
        face.src = STATIC_FACE;
        face.alt = "";
        face.style.zIndex = "3";
        stage.appendChild(face);
      }
      if (path !== "aborted") stage.dataset.socialAvatar = path;
      return path;
    } catch (err) {
      try { console.warn("social-profiles: avatar render failed → placeholder", err && err.message); } catch (_e) {}
      stage.dataset.socialAvatar = "failed";
      return "failed";
    }
  });
  _chain = job.catch(() => "failed");
  return job;
}

/**
 * Draws `descriptor` into `stage` once it comes near the viewport. Without IntersectionObserver it draws at once.
 */
export function renderSocialAvatarWhenVisible(stage, descriptor) {
  const win = stage && stage.ownerDocument ? stage.ownerDocument.defaultView : null;
  if (!win || typeof win.IntersectionObserver !== "function") {
    renderSocialAvatar(stage, descriptor);
    return;
  }
  const io = new win.IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.disconnect();
      renderSocialAvatar(stage, descriptor);
      return;
    }
  }, { rootMargin: "200px 0px" });
  io.observe(stage);
}
