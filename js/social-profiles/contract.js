// Social Profiles — the client side of the profile contract (D-392). Obeys D-391: no student free text.
//
// The server (migration 20261203220000_social_profiles_v1_d392.sql) already returns an explicit allowlist.
// This module re-checks every field before anything reaches the DOM, so a backend regression can never put
// an unknown field, a URL from elsewhere or a free-text value on another pupil's screen, and so a malformed
// reply can never crash the leaderboard. Unknown fields are DROPPED, never passed through.
//
// Pure module (no DOM, no network): the Node unit suite tests exactly what the browser runs.

export const SOCIAL_PROFILE_CONTRACT = "social-profile/1";
export const AVATAR_DESCRIPTOR_VERSION = "avatar/1";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_ID = /^[A-Za-z0-9_-]{1,40}$/;
const ASSET_URL = /^\/assets\/[A-Za-z0-9_./-]+\.(svg|png|webp)$/;
const IDENTITY_KEYS = Object.freeze(["body_type", "skin_tone", "hairstyle", "hair_color"]);
const NORTHSTAR_KEYS = Object.freeze(["outfit", "tee", "pants", "shoes", "top", "hair"]);
// The renderer's slots (js/avatar-layers.js C2_LAYER_Z); a slot outside this list is dropped.
const SLOTS = Object.freeze(["aura", "back", "body", "torso", "neck", "hair", "headwear", "face", "eyes"]);
const RARITIES = Object.freeze(["common", "uncommon", "rare", "legendary"]);
const MAX_ACHIEVEMENTS = 200;
const MAX_CARDS = 500;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isShortId = (v) => typeof v === "string" && SHORT_ID.test(v);
const nonNegInt = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
// System-defined catalogue text (achievement label, title name): a bounded single line, never HTML-trusted
// (the view always writes it with textContent).
const catalogueText = (v, max) => (typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v) ? v : null);

export function isProfileRef(v) {
  return typeof v === "string" && UUID.test(v);
}

/** An empty descriptor: the renderer draws its default figure. */
export function emptyAvatarDescriptor() {
  return { identity: {}, cosmetics: [] };
}

/**
 * Validates an 'avatar/1' descriptor. Never throws; anything invalid becomes the default figure (fallback,
 * not an error), so one broken avatar can never break the leaderboard.
 * @returns {{ identity: Object, cosmetics: {slot: string, item_id: string, image_url: string}[] }}
 */
export function normalizeAvatarDescriptor(raw) {
  if (!isObj(raw) || raw.v !== AVATAR_DESCRIPTOR_VERSION) return emptyAvatarDescriptor();
  const identity = {};
  const src = isObj(raw.identity) ? raw.identity : {};
  for (const k of IDENTITY_KEYS) if (isShortId(src[k])) identity[k] = src[k];
  if (isObj(src.northstar)) {
    const ns = {};
    for (const k of NORTHSTAR_KEYS) if (isShortId(src.northstar[k])) ns[k] = src.northstar[k];
    if (Object.keys(ns).length > 0) identity.northstar = ns;
  }
  const cosmetics = [];
  const seen = new Set();
  for (const c of Array.isArray(raw.cosmetics) ? raw.cosmetics : []) {
    if (!isObj(c) || SLOTS.indexOf(c.slot) === -1 || seen.has(c.slot)) continue;
    if (!isShortId(c.item_id) && !(typeof c.item_id === "string" && UUID.test(c.item_id))) continue;
    if (typeof c.image_url !== "string" || !ASSET_URL.test(c.image_url) || c.image_url.indexOf("..") !== -1) continue;
    seen.add(c.slot);
    cosmetics.push({ slot: c.slot, item_id: c.item_id, image_url: c.image_url });
  }
  return { identity, cosmetics };
}

/**
 * The identity object the shared renderer (mountC2Avatar) expects — the same shape as profiles.avatar_identity.
 * An empty descriptor gives null, which the renderer treats as "no identity" (its default figure).
 */
export function rendererIdentity(desc) {
  const d = desc && isObj(desc.identity) ? desc.identity : {};
  if (Object.keys(d).length === 0) return null;
  const out = { v: 1, body_type: d.body_type || "neutral" };
  for (const k of ["skin_tone", "hairstyle", "hair_color"]) if (d[k]) out[k] = d[k];
  if (d.northstar) out.northstar = { ...d.northstar };
  return out;
}

/** equipped_slots-shaped map plus an id → image resolver, for c2CosmeticLayers(). */
export function rendererCosmetics(desc) {
  const slots = {};
  const urls = new Map();
  for (const c of desc && Array.isArray(desc.cosmetics) ? desc.cosmetics : []) {
    slots[c.slot] = c.item_id;
    urls.set(c.item_id, c.image_url);
  }
  return { slots, resolve: (id) => urls.get(id) || null };
}

/**
 * get_classroom_social_cards() → Map(profile_ref → descriptor). Malformed entries are skipped.
 */
export function normalizeSocialCards(raw) {
  const out = new Map();
  if (!Array.isArray(raw)) return out;
  for (const card of raw.slice(0, MAX_CARDS)) {
    if (!isObj(card) || !isProfileRef(card.profile_ref) || out.has(card.profile_ref)) continue;
    out.set(card.profile_ref, normalizeAvatarDescriptor(card.avatar));
  }
  return out;
}

/**
 * get_student_social_profile() → a validated profile, or null when the reply does not honour the contract
 * (wrong version, missing id or name). Only the listed fields exist on the result.
 */
export function normalizeSocialProfile(raw) {
  if (!isObj(raw) || raw.contract !== SOCIAL_PROFILE_CONTRACT || !isProfileRef(raw.profile_ref)) return null;
  const name = catalogueText(raw.display_name, 64);
  if (!name) return null;

  let title = null;
  if (isObj(raw.title) && isShortId(raw.title.id) && catalogueText(raw.title.name, 60)) {
    title = { id: raw.title.id, name: raw.title.name, rarity: RARITIES.indexOf(raw.title.rarity) !== -1 ? raw.title.rarity : "common" };
  }

  const achievements = [];
  const seen = new Set();
  for (const a of Array.isArray(raw.achievements) ? raw.achievements.slice(0, MAX_ACHIEVEMENTS) : []) {
    if (!isObj(a) || !isShortId(a.id) || seen.has(a.id)) continue;
    const label = catalogueText(a.label, 80);
    if (!label) continue;
    seen.add(a.id);
    achievements.push({
      id: a.id,
      label,
      description: catalogueText(a.description, 200) || "",
      icon: catalogueText(a.icon, 8) || "★",
    });
  }

  return {
    profileRef: raw.profile_ref,
    isSelf: raw.is_self === true,
    displayName: name,
    avatar: normalizeAvatarDescriptor(raw.avatar),
    xp: nonNegInt(raw.xp) ?? 0,
    level: Number.isInteger(raw.level) && raw.level >= 1 ? raw.level : 1,
    prestigeScore: nonNegInt(raw.prestige_score) ?? 0,
    classRank: Number.isInteger(raw.class_rank) && raw.class_rank >= 1 ? raw.class_rank : null,
    longestStreak: nonNegInt(raw.longest_streak) ?? 0,
    title,
    achievements,
  };
}
