// ── Avatar Layer System — Single Source of Truth ──────────────────────────────
// Import from here in avatar.html, shop.html, hub.html, and app.js.
// Never define SLOT_Z, ALL_SLOTS, or rarity constants in those files.

export const SLOTS = {
  aura:     { z: -2, label: "Aura",               emoji: "✨", category: "Effekter" },
  back:     { z: -1, label: "Ryg",                emoji: "🦅", category: "Ryg"    },
  body:     { z:  1, label: "Krop",               emoji: "🦎", category: "Krop"   },
  torso:    { z:  2, label: "Overkrop",           emoji: "👕", category: "Krop"   },
  neck:     { z:  3, label: "Hals",               emoji: "📿", category: "Krop"   },
  hair:     { z:  4, label: "Hår",                emoji: "💈", category: "Hoved"  },
  headwear: { z:  5, label: "Hovedbeklædning",    emoji: "🎩", category: "Hoved"  },
  face:     { z:  6, label: "Ansigt",             emoji: "🎭", category: "Ansigt" },
  eyes:     { z:  7, label: "Briller",            emoji: "👓", category: "Ansigt" },
};

// Ordered slot list — render in this order (lowest z first = rendered behind others)
export const ALL_SLOTS = ["aura", "back", "body", "torso", "neck", "hair", "headwear", "face", "eyes"];

// Flat z-index lookup: slot name → CSS z-index value
export const SLOT_Z      = Object.fromEntries(ALL_SLOTS.map(k => [k, SLOTS[k].z]));
export const SLOT_LABELS = Object.fromEntries(ALL_SLOTS.map(k => [k, SLOTS[k].label]));
export const SLOT_EMOJIS = Object.fromEntries(ALL_SLOTS.map(k => [k, SLOTS[k].emoji]));

// D-363: the category menu over the item cards on Avatar and in Butik — one list, same names and order on both pages. `slots` are the
// shop item slots shown in the category; `wardrobe` is the Northstar wardrobe category (D-359) shown in it on Avatar, or null.
// Every slot in ALL_SLOTS belongs to exactly one category (the former "Krop" slots are under Overdele).
export const ITEM_CATEGORIES = Object.freeze([
  Object.freeze({ key: "overdele",  label: "Overdele",  slots: Object.freeze(["torso", "body", "neck"]), wardrobe: "top" }),
  Object.freeze({ key: "underdele", label: "Underdele", slots: Object.freeze([]),                         wardrobe: "bottom" }),
  Object.freeze({ key: "sko",       label: "Sko",       slots: Object.freeze([]),                         wardrobe: "shoes" }),
  Object.freeze({ key: "hoved",     label: "Hoved",     slots: Object.freeze(["hair", "headwear"]),       wardrobe: null }),
  Object.freeze({ key: "ansigt",    label: "Ansigt",    slots: Object.freeze(["face", "eyes"]),           wardrobe: null }),
  Object.freeze({ key: "ryg",       label: "Ryg",       slots: Object.freeze(["back"]),                   wardrobe: null }),
  Object.freeze({ key: "effekter",  label: "Effekter",  slots: Object.freeze(["aura"]),                   wardrobe: null }),
]);
export const DEFAULT_ITEM_CATEGORY = "overdele";
// The category key of an item slot. An item without a known slot is shown under Effekter, so no owned item can disappear from the menu.
export function itemCategoryForSlot(slot) {
  const c = ITEM_CATEGORIES.find((x) => x.slots.includes(slot));
  return c ? c.key : "effekter";
}

// Rarity system — fixed across all themes (never change per-theme)
export const RARITY_COLORS = {
  common:    "#757575",
  uncommon:  "#388e3c",
  rare:      "#1565c0",
  legendary: "#f57f17",
};

export const RARITY_LABELS = {
  common:    "Almindelig",
  uncommon:  "Ualmindelig",
  rare:      "Sjælden",
  legendary: "Legendarisk",
};

export const RARITY_ICONS = {
  common:    "○",
  uncommon:  "◆",
  rare:      "★",
  legendary: "✦",
};

export const RARITY_ORDER      = ["legendary", "rare", "uncommon", "common"];
export const RARITY_SORT_ORDER = { legendary: 0, rare: 1, uncommon: 2, common: 3 };

// Base body SVG — always rendered at z=0, never replaced by equipment
export const BASE_SRC = "/assets/avatar/base/body.svg";

// ── Avatar identity (Section 152A) ────────────────────────────────────────────
// profiles.avatar_identity shape v1:
//   { v: 1, body_type: 'male'|'female'|'neutral', chosen_at: timestamptz|null }
// Written only via the set_avatar_identity RPC; shape enforced by DB trigger.

export const BODY_TYPES = ["male", "female", "neutral"];

// Section 152E: skin tones. Asset-based — each (body_type × skin_tone) pair maps
// to a concrete SVG. 'medium' is the original tone (existing files, default);
// 'dark' adds the *-dark.svg variants. No runtime color manipulation.
export const SKIN_TONES = ["medium", "dark"];

// Section 152C/152E: per-body-type, per-skin-tone base files. All variants honor
// the locked geometry contract (head cx=80 cy=50 r=30, eyes cx=68/92 cy=47, arm
// rects, equipment anchors) and share the expressions + hair layer. Only the
// skin gradient + skin-shadow color differ between medium and dark.
const BODY_SRCS = {
  neutral: { medium: BASE_SRC,                              dark: "/assets/avatar/base/body-neutral-dark.svg" },
  male:    { medium: "/assets/avatar/base/body-male.svg",   dark: "/assets/avatar/base/body-male-dark.svg"   },
  female:  { medium: "/assets/avatar/base/body-female.svg", dark: "/assets/avatar/base/body-female-dark.svg" },
};

// Resolves the skin tone for an identity. Defensive: null, '{}', garbage, or an
// unknown skin_tone all resolve to 'medium' (the default) — Model B runtime
// fallback, no DB backfill required for existing profiles.
export function skinToneFor(identity) {
  const tone = (identity && typeof identity === "object") ? identity.skin_tone : null;
  if (!SKIN_TONES.includes(tone)) return "medium";
  return tone;
}

// Resolves the base body SVG for an identity. Defensive: null, '{}', garbage,
// or unknown body_type/skin_tone all resolve to the neutral-medium base — a
// broken identity can never produce a broken avatar.
export function baseSrcFor(identity) {
  const bodyType = (identity && typeof identity === "object") ? identity.body_type : null;
  const tone     = skinToneFor(identity);
  const byType   = BODY_TYPES.includes(bodyType) ? BODY_SRCS[bodyType] : BODY_SRCS.neutral;
  return byType?.[tone] ?? BASE_SRC;
}

// ── Identity hair layer (Section 152B/152D) ───────────────────────────────────
// Hair is decoupled from body.svg and the expression SVGs. It renders as an
// identity layer on the reserved hair slot z-level (z=4): above the expression
// overlay (z=0), below headwear (z=5). The hair slot has no shop items — it is
// reserved for identity.
// Section 152D: hairstyle variants. hairSrcFor() resolves per identity.hairstyle.
// Model B: absent hairstyle key → runtime fallback to "default" — no DB backfill.
export const HAIR_SRC = "/assets/avatar/hair/hair-default.svg";

const VALID_HAIRSTYLES = ["default", "braid", "short", "curly", "long", "sidecut", "buzzcut"];
const HAIR_SRCS = {
  "default":  HAIR_SRC,
  "braid":    "/assets/avatar/hair/hair-braid.svg",
  "short":    "/assets/avatar/hair/hair-short.svg",
  "curly":    "/assets/avatar/hair/hair-curly.svg",
  "long":     "/assets/avatar/hair/hair-long.svg",
  "sidecut":  "/assets/avatar/hair/hair-sidecut.svg",
  "buzzcut":  "/assets/avatar/hair/hair-buzzcut.svg",
};

export function hairSrcFor(identity) {
  const hairstyle = (identity && typeof identity === "object") ? identity.hairstyle : null;
  if (!VALID_HAIRSTYLES.includes(hairstyle)) return HAIR_SRC;
  return HAIR_SRCS[hairstyle] ?? HAIR_SRC;
}

// ── Identity hair color (Section 155E) ────────────────────────────────────────
// Hair color is IDENTITY — NOT a shop item, NOT inventory. Stored in
// profiles.avatar_identity.hair_color, written only via the set_avatar_identity
// RPC. Per Hair Color Technical Decision v1.0, hair is the only INLINE-rendered
// layer: its SVG fills reference fill="var(--hair-base)" / "var(--hair-shadow)",
// and the render surface sets those two CSS variables from the token pair
// resolved here. (Render wiring is a later section; 155E ships the data contract
// only.)
export const HAIR_COLORS = [
  "black", "dark_brown", "brown", "light_brown",
  "blonde", "red", "auburn", "fantasy_blue",
];

// First palette (Section 155E). Each color = a {base, shadow} token pair.
// 'shadow' doubles as the hair outline stroke (see the Section 155D hair assets,
// whose strokes use var(--hair-shadow)). Values are locked, flat hex (R1–R5).
export const HAIR_COLOR_TOKENS = {
  black:        { base: "#2B2622", shadow: "#141110" },
  dark_brown:   { base: "#3F2A1B", shadow: "#271A10" },
  brown:        { base: "#5A3D28", shadow: "#3C2818" },
  light_brown:  { base: "#8A5E3B", shadow: "#5F3F26" },
  blonde:       { base: "#C99A5B", shadow: "#9C7038" },
  red:          { base: "#A8442A", shadow: "#732A19" },
  auburn:       { base: "#803A24", shadow: "#561F13" },
  fantasy_blue: { base: "#4A78C8", shadow: "#2F5090" },
};

// Model B default: existing profiles with no hair_color key render 'brown'.
// No DB backfill required.
export const DEFAULT_HAIR_COLOR = "brown";

// Resolves the hair color KEY for an identity. Defensive: null, '{}', garbage,
// or an unknown hair_color all resolve to DEFAULT_HAIR_COLOR — a broken identity
// can never produce a broken render. Mirrors skinToneFor / hairSrcFor.
export function hairColorFor(identity) {
  const c = (identity && typeof identity === "object") ? identity.hair_color : null;
  if (!HAIR_COLORS.includes(c)) return DEFAULT_HAIR_COLOR;
  return c;
}

// Resolves the {base, shadow} token PAIR for an identity. The render surface
// sets --hair-base / --hair-shadow from this. Always returns a valid pair.
export function hairColorTokensFor(identity) {
  return HAIR_COLOR_TOKENS[hairColorFor(identity)] ?? HAIR_COLOR_TOKENS[DEFAULT_HAIR_COLOR];
}

// ── C2 hairstyle alignment (Section 155F) ─────────────────────────────────────
// The C2 render path uses the NEW C2 hairstyle assets (Section 155D). To stay
// backward-compatible, EVERY stored hairstyle value — legacy or C2 — maps to a
// valid C2 asset here; legacy-only keys are aliased to the nearest C2 style.
// No DB backfill: existing profiles keep their legacy value and render via these
// aliases once the C2 render path is wired (a later section).
//
// IMPORTANT: the legacy resolver hairSrcFor() above is UNCHANGED and still drives
// the current live render against the legacy assets. hairSrcForC2() is additive
// and used ONLY by the future C2 render path.
export const C2_HAIRSTYLES = ["short", "tousled", "curly", "long", "ponytail", "buzz", "afro"];
export const DEFAULT_HAIRSTYLE_C2 = "short";

// Union (legacy ∪ C2) → C2 asset path. Legacy keys aliased to the nearest C2 style:
//   default → short · braid → ponytail · sidecut → buzz · buzzcut → buzz
const HAIR_SRCS_C2 = {
  // C2-native
  "short":    "/assets/avatar/hair/hair-short-c2.svg",
  "tousled":  "/assets/avatar/hair/hair-tousled-c2.svg",
  "curly":    "/assets/avatar/hair/hair-curly-c2.svg",
  "long":     "/assets/avatar/hair/hair-long-c2.svg",
  "ponytail": "/assets/avatar/hair/hair-ponytail-c2.svg",
  "buzz":     "/assets/avatar/hair/hair-buzz-c2.svg",
  "afro":     "/assets/avatar/hair/hair-afro-c2.svg",
  // legacy aliases → nearest C2 style
  "default":  "/assets/avatar/hair/hair-short-c2.svg",
  "braid":    "/assets/avatar/hair/hair-ponytail-c2.svg",
  "sidecut":  "/assets/avatar/hair/hair-buzz-c2.svg",
  "buzzcut":  "/assets/avatar/hair/hair-buzz-c2.svg",
};

export const HAIR_SRC_C2_DEFAULT = HAIR_SRCS_C2[DEFAULT_HAIRSTYLE_C2];

// Resolves the C2 hair asset for an identity. Defensive: null, '{}', garbage,
// unknown, or any legacy key all resolve to a valid C2 asset (alias or default).
// Never returns undefined. Mirrors hairSrcFor (legacy) but for the C2 asset set.
export function hairSrcForC2(identity) {
  const hairstyle = (identity && typeof identity === "object") ? identity.hairstyle : null;
  return HAIR_SRCS_C2[hairstyle] ?? HAIR_SRC_C2_DEFAULT;
}

// The identity base of every avatar render: body + hair, z-ascending.
// ALL render surfaces (avatar.html, hub.html, app.js, shop.html) must build
// their layer stack from this helper so the surfaces can never diverge.
export function baseLayersFor(identity) {
  return [
    { src: baseSrcFor(identity), z: 0,            isBase: true  },
    { src: hairSrcFor(identity), z: SLOT_Z.hair,  isBase: false },
  ];
}

// ── Avatar V2 feature flag + C2 render resolvers (Section 155G) ────────────────
// AVATAR_V2 is the master switch for the C2 render pipeline. DEFAULT OFF — the
// legacy render path is the runtime default and is never touched while OFF.
export const AVATAR_V2 = true;

// Runtime check with an optional per-session localStorage override for testing /
// staged rollout WITHOUT a code change: localStorage.setItem('avatar_v2','1').
// Production default stays OFF. Returns false on any error (no localStorage etc.).
export function isAvatarV2() {
  if (AVATAR_V2) return true;
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem("avatar_v2") === "1";
  } catch (_e) {
    return false;
  }
}

// ── Shared upper-body framing flag (D-195) ─────────────────────────────────────
// One framing for every hairstyle and render path on the two small surfaces (quiz
// #avatar-display, hub .profile-avatar): the surface adds AVATAR_FRAMING_CLASS to
// its avatar root and that page's CSS grows every layer box 1.5× about the box's
// top centre and clips below the hips. Layer transforms are relative to their own
// box, so they stay aligned. DEFAULT OFF — while off no class is added and the
// surfaces render exactly as before. Per-browser opt-in for review WITHOUT a code
// change: localStorage.setItem('avatar_framing','upper'). Returns false on any
// error (no localStorage etc.).
export const AVATAR_FRAMING_UPPER = false;
export const AVATAR_FRAMING_CLASS = "avatar-framing-upper";
export function isAvatarFramingUpper() {
  if (AVATAR_FRAMING_UPPER) return true;
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem("avatar_framing") === "upper";
  } catch (_e) {
    return false;
  }
}

// D-196: the framing adapts to what the avatar WEARS. Items in these slots are drawn across the
// whole canvas width (wings 0–100 %) or down to the feet (capes), so ANY shared zoom cuts them
// (D-195 measured up to 72 % of a wing lost at 1.5×). When one of them is equipped the figure keeps
// today's whole-canvas view — nothing of the item is lost; the face simply stays at today's size.
// The decision is per SLOT, never per item, and the figure is never scaled per layer.
export const AVATAR_FRAMING_WIDE_SLOTS = Object.freeze(["back"]);
// Should this surface frame the avatar? The flag (or opt-in) AND no wide-slot item equipped.
// equippedSlots: { slot: itemId } as the surfaces already hold it; anything else counts as empty.
export function avatarFramingOnFor(equippedSlots) {
  if (!isAvatarFramingUpper()) return false;
  const slots = (equippedSlots && typeof equippedSlots === "object") ? equippedSlots : {};
  return !AVATAR_FRAMING_WIDE_SLOTS.some((s) => !!slots[s]);
}

// C2 base bodies — full body_type × skin_tone matrix. Each pair maps to a concrete
// flat C2 SVG honoring the locked C2 geometry contract (head cx=80 cy=50 r=30, eyes
// cx=68/92 cy=47, ears, neck, arm rects, hand anchors). Only the torso/shirt/shorts
// silhouette differs by body type; only the skin tokens differ by skin tone. Mirrors
// the legacy BODY_SRCS shape so the two render paths resolve identity the same way.
const BODY_SRCS_C2 = {
  neutral: { medium: "/assets/avatar/base/body-neutral-medium-c2.svg", dark: "/assets/avatar/base/body-neutral-dark-c2.svg" },
  male:    { medium: "/assets/avatar/base/body-male-medium-c2.svg",    dark: "/assets/avatar/base/body-male-dark-c2.svg"    },
  female:  { medium: "/assets/avatar/base/body-female-medium-c2.svg",  dark: "/assets/avatar/base/body-female-dark-c2.svg"  },
};

// Resolves the C2 base body SVG for an identity. Defensive (mirrors baseSrcFor):
// unknown/missing body_type → neutral, unknown/missing skin_tone → medium (via
// skinToneFor), missing identity → neutral medium. Never returns undefined.
export function baseSrcForC2(identity) {
  const bodyType = (identity && typeof identity === "object") ? identity.body_type : null;
  const tone     = skinToneFor(identity);
  const byType   = BODY_TYPES.includes(bodyType) ? BODY_SRCS_C2[bodyType] : BODY_SRCS_C2.neutral;
  return byType?.[tone] ?? BODY_SRCS_C2.neutral.medium;
}

// ── C2 layer z-model (Section 159B) ───────────────────────────────────────────
// Deterministic, collision-free z for the full C2 render stack. Legacy cosmetic
// slots keep their RELATIVE order (aura<back<base<body<torso<neck<hair<headwear<
// face<eyes) but are spread out so they never collide with the C2 base /
// expression / hair / blink layers. Expression is set to z=3 by the surfaces; the
// blink engine keeps its own z=5 (unchanged). Both sit on the head only, below
// hair and above the base — so cosmetics on the torso never interact with them.
//   Collisions resolved vs the legacy SLOT_Z (where headwear==blink==5,
//   body==1==near expr): here headwear=45, blink=5, body=10, expr=3 — all unique.
export const C2_BASE_Z = 0;
export const C2_HAIR_Z = 40;
export const C2_LAYER_Z = {
  aura:     -30,
  back:     -20,
  body:      10,
  torso:     20,
  neck:      30,
  hair:      40,
  headwear:  45,
  face:      50,
  eyes:      55,
};

// The C2 identity base: body (img) + hair (INLINE, token-recolored), positioned
// per the C2 z-model. Blink (engine z=5) and expression (surface z=3) sit between.
export function baseLayersForC2(identity) {
  return [
    { src: baseSrcForC2(identity), z: C2_BASE_Z, isBase: true,  inline: false },
    { src: hairSrcForC2(identity), z: C2_HAIR_Z, isBase: false, inline: true  },
  ];
}

// ── North Star Master raster (167A) — r2 resolvers + manifest ─────────────────
// Step 1 scaffold (docs/167a-master-asset-raster-wiring-plan.md §I.1) + step 3a wiring:
// the r2 manifest + resolvers live ALONGSIDE the existing C2/SVG resolvers (unchanged).
// Phase-1 (D-040 "Master-as-is") is active: `R2_MANIFEST.base` holds the baked base as a
// **temporary PNG preview** (WebP = production target). The render (mountC2Avatar) consults
// these ONLY when `AVATAR_R2` is true — the default since D-101. A browser opted out with
// `localStorage.avatar_r2 = "0"`, or any identity the manifest does not cover, still takes the
// untouched C2/SVG path, byte-for-byte.
//
// Guardrail (docs/167a-architecture-preservation-report.md): 167A is an ASSET migration.
// This block adds resolvers + a manifest; identity model, z-model, engines, render entry
// point and existing public interfaces are untouched.

// Master raster render switch — DEFAULT ON since D-101 (2026-08-08). The owner ended the 167A
// pilot by decision and accepted the current R2 build after a manual check; the remaining §9
// exposure was WAIVED, not passed (docs/167a-phase1-pilot-rollout.md §16). R2 is now the default
// render for every browser; no opt-in is required.
//
// ROLLBACK, two levels, both without a database or user-record change:
//   1. PER BROWSER  — `localStorage.avatar_r2 = "0"` → that browser renders C2. Survives reloads;
//                     clear the key to return to the default.
//   2. GLOBAL       — set `AVATAR_R2 = false` below and redeploy → every browser renders C2,
//                     including ones carrying a stale key (see below).
//
// KEY SEMANTICS ARE DELIBERATELY ASYMMETRIC. Only the exact string "0" is honoured, and only ever
// to force C2. The legacy Phase-1 pilot value "1" is now INERT: it falls through to the default
// like any other value. That is what makes the global rollback absolute — a pilot browser cannot
// pin itself to R2 while the flag says C2 (activation contract: no stale local state may hold a
// user on an outdated variant). Missing, empty, malformed or unreadable storage also falls
// through to the default, so the choice is deterministic and this never throws.
//
// This switch decides ELIGIBILITY only. `isAvatarR2ActiveFor()` still requires the complete
// manifest stack to resolve, and `mountC2Avatar` still runs the D-062 atomic asset gate — an
// unsupported identity (anything but neutral × medium) or a failed mandatory layer renders the
// complete C2 avatar exactly as before.
export const AVATAR_R2 = true;
export function isAvatarR2() {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem("avatar_r2") === "0") return false;
  } catch (_e) {
    // storage blocked/unavailable → fall through to the default; never throw
  }
  return AVATAR_R2;
}

// Served raster root + canonical served dimensions (ADR-163D: 1024×1536 master → 512×768).
export const R2_BASE_PATH = "/assets/avatar-r2";
export const R2_SERVED = { width: 512, height: 768 };

// Manifest — logical layer key → produced asset `{ v: version, ext: "webp"|"png" }`
// (a bare number is shorthand for `{ v, ext:"webp" }`). Populating an entry makes the
// matching resolver return a path — consumed by the render ONLY when `AVATAR_R2` is on.
// Naming per §C: body-{body_type}-{skin_tone}-vN · face-{expression}-vN ·
// face-blush-multiply-vN (separate multiply component, PL-B) ·
// eyes-{set}-{iris|fixed}-vN · eyelid-{skin_tone}-vN · hair-northstar-vN.
//
// PHASE-1 (D-040) PREVIEW: the base entry stays the **baked Phase-1 PNG** (`ext:"png"`,
// the deterministic alpha-cut of the Master) — today's render reads ONLY this entry.
// The Phase-2 NEUTRAL layer entries below (face/blush/eyes/hair, registered 2026-07-18
// per the countersigned promotion worksheet docs/167a-phase2-gate3-neutral-asset-
// promotion.md) resolve to the promoted WebP files but have NO consumer yet: the
// Phase-2 decomposed stack switch is the separately gated wiring step (PR C), which
// also bumps the base entry to the decomposed v2 WebP. Until then nothing loads them.
// Only body_type "neutral" × skin_tone "medium" is supported by the raster set (U2);
// every other identity stays on the C2/SVG path by resolver-null fallback.
export const R2_MANIFEST = {
  version:  5,
  base:     { "neutral-medium": 2 }, // body-neutral-medium-v2.webp — the DECOMPOSED D-057 base (no
                                     // face/eyes/hair). The Phase-1 baked v1 PNG stays on disk as the
                                     // historical/rollback asset but is no longer referenced (D-018).
  // face expressions (z3). "neutral" is the ONLY key the render resolves today (faceSrcForR2 is
  // called solely with "neutral"). The four owner-approved D-042 expression layers — proud v1,
  // curious v1, focused v2, determined v2 (docs/167a-phase2-gate3-expression-asset-promotion.md,
  // owner visual sign-off 2026-07-24) — are registered here but DORMANT: no code path requests
  // them, so they change no active behaviour until the separately gated expression-wiring step.
  // focused v1 / determined v1 were OWNER_REJECTED and are NOT promoted or registered.
  face:     { "neutral": 1, "proud": 1, "curious": 1, "focused": 2, "determined": 2 }, // face/face-{expr}-v{n}.webp (z3)
  blush:    { "multiply": 1 },    // face/face-blush-multiply-v1.webp (z2, mix-blend multiply)
  eyesIris: { "neutral": 1 },     // eyes/eyes-neutral-iris-v1.webp (z4, multiply × iris token)
  eyesFixed:{ "neutral": 1 },     // eyes/eyes-neutral-fixed-v1.webp (z4)
  eyelid:   {},                   // Option A countersigned: CSS-ellipse lid — no raster asset
  // Keyed by the identity's hairstyle, plus "northstar" — the generic hair every R2 render used
  // before any per-style asset existed, and still the fallback for a style with no asset of its
  // own (see hairSrcForR2). "afro" is the first per-style R2 asset: owner-approved at real render
  // scale 2026-08-29, produced by the runtime-asset path (downscaleHalf → cwebp -lossless -exact
  // -z 9), decoded byte-identical to its 512×768 reference.
  // "short" is the second, owner-approved at real render scale 2026-08-31 (D-119) on the same
  // path. This registration is LIVE, not dormant: `AVATAR_R2` is true (default ON since D-101),
  // so on deploy a student whose stored `hairstyle` is exactly "short" renders this asset on the
  // next load. The five styles that still have no asset keep resolving to `northstar`, the
  // hairstyle picker stays hidden on the R2 path (avatar.html's hairstyleShapesSupported() reads
  // the render path, never this manifest), and no stored identity is changed by adding a key.
  hair:     { "northstar": 1, "afro": 1, "short": 1 }, // hair/hair-{key}-v{n}.webp (z40, multiply × hair token)
  // COSMETIC garments keyed by the CATALOG ITEM (D-090). Unlike every entry above — which is part of
  // the mandatory figure — this registers a shop item's R2-SPECIFIC artwork: torso/armor-knight-r2-v1
  // .webp, the Ridderdragt re-authored for the R2 silhouette (A2, accepted D-088; promoted D-089,
  // sha 78ca7bf5…). The C2 path keeps using the existing /assets/avatar/shirt/armor-knight.svg, so
  // this is a PER-RENDER-PATH asset on the SAME `shop_items` row: same item id, same purchase, same
  // ownership, no catalog or database change (D-084 §7c).
  // A torso item that is NOT registered here has no R2 artwork and therefore still forces the whole
  // avatar to C2 via D-083 — the registration IS the renderability contract.
  torso:    { "armor-knight": 1 },// torso/armor-knight-r2-v1.webp (z1, above base, far below hair)
};

// Normalise a manifest entry → { v, ext } or null. WebP is the default/production
// format; "png" is a temporary Phase-1 preview fallback (no image dep needed to ship it).
function r2Entry(e) {
  if (typeof e === "number" && e > 0) return { v: e, ext: "webp" };
  if (e && typeof e === "object" && typeof e.v === "number" && e.v > 0) {
    return { v: e.v, ext: e.ext === "png" ? "png" : "webp" };
  }
  return null;
}

function r2Path(slot, name, entry) {
  return R2_BASE_PATH + "/" + slot + "/" + name + "-v" + entry.v + "." + entry.ext;
}

// Resolvers — mirror the C2 resolvers for the raster set. Each returns an r2 path ONLY
// when the manifest registers a produced asset, else null (→ C2/SVG fallback). Never throw.
export function baseSrcForR2(identity) {
  const bodyType = BODY_TYPES.includes(identity && identity.body_type) ? identity.body_type : "neutral";
  const tone = skinToneFor(identity);
  const key = bodyType + "-" + tone;
  const e = r2Entry(R2_MANIFEST.base[key]);
  return e ? r2Path("base", "body-" + key, e) : null;
}

export function faceSrcForR2(expression) {
  const key = (typeof expression === "string" && expression.length > 0) ? expression : "neutral";
  const e = r2Entry(R2_MANIFEST.face[key]);
  return e ? r2Path("face", "face-" + key, e) : null;
}

export function eyesSrcForR2(set) {
  const key = (typeof set === "string" && set.length > 0) ? set : "neutral";
  const ie = r2Entry(R2_MANIFEST.eyesIris[key]);
  const fe = r2Entry(R2_MANIFEST.eyesFixed[key]);
  const iris  = ie ? r2Path("eyes", "eyes-" + key + "-iris", ie) : null;
  const fixed = fe ? r2Path("eyes", "eyes-" + key + "-fixed", fe) : null;
  return (iris || fixed) ? { iris, fixed } : null;
}

export function eyelidSrcForR2(identity) {
  const tone = skinToneFor(identity);
  const e = r2Entry(R2_MANIFEST.eyelid[tone]);
  return e ? r2Path("eyelid", "eyelid-" + tone, e) : null;
}

// Blush is a SEPARATE multiply component (PL-B countersign): tone-agnostic per-channel
// factors, rendered with mix-blend-mode:multiply between base (z0) and face (z3).
// Lives in the face/ folder per the promotion worksheet (U4 naming decision).
export function blushSrcForR2() {
  const e = r2Entry(R2_MANIFEST.blush["multiply"]);
  return e ? r2Path("face", "face-blush-multiply", e) : null;
}

// The R2 hair the identity's style resolves to, or the generic `northstar` when that style has no
// asset of its own. Mirrors hairSrcForC2's shape: a table lookup with a default, defensive about a
// null or non-object identity.
//
// WHY northstar AND NOT null. Hair is a MANDATORY layer, so returning null drops the WHOLE avatar
// to C2 (r2StackSrcsFor). With one per-style asset registered that would take every student whose
// hairstyle is not `afro` off the R2 path entirely — a rollback of D-101 delivered by a resolver.
// Falling back to northstar keeps today's render exactly as it is for those students and changes
// the picture only for the style that actually has artwork. Once all seven styles are produced,
// switching this fallback to null is the honest end state and a separate decision.
//
// hasOwnProperty, not a bare lookup: `hairstyle` comes from the database, and a value like
// "constructor" would otherwise resolve to an inherited property rather than a registered asset.
export const R2_HAIR_FALLBACK = "northstar";

export function hairSrcForR2(identity) {
  const hairstyle = (identity && typeof identity === "object") ? identity.hairstyle : null;
  const key = (typeof hairstyle === "string" &&
               Object.prototype.hasOwnProperty.call(R2_MANIFEST.hair, hairstyle) &&
               r2Entry(R2_MANIFEST.hair[hairstyle]))
    ? hairstyle
    : R2_HAIR_FALLBACK;
  const e = r2Entry(R2_MANIFEST.hair[key]);
  return e ? r2Path("hair", "hair-" + key, e) : null;
}

// Torso GARMENT resolver (D-090). Keyed by the catalog item's stable asset basename — the same key
// the headwear/eyes/face transform overrides use — so no new identifier is introduced anywhere.
// Returns the R2-specific artwork ONLY for a registered item, else null. Null is meaningful here:
// it is what makes an unregistered torso item fall the whole avatar to C2 (D-083) instead of
// rendering an R2 figure with the garment missing.
export function torsoSrcForR2(itemKey) {
  const key = (typeof itemKey === "string" && itemKey.length > 0) ? itemKey : null;
  if (!key) return null;
  const e = r2Entry(R2_MANIFEST.torso[key]);
  return e ? r2Path("torso", key + "-r2", e) : null;
}

// Whether a Phase-1 raster BASE is available (base alone; face/eyes/hair are baked into
// the Master-as-is base). Used by the step-3a render branch.
export function hasR2BaseFor(identity) {
  return !!baseSrcForR2(identity);
}

// ── Phase-2 decomposed neutral stack (PR C) ───────────────────────────────────
// Binding z-order and blend modes per the countersigned integration composite
// (docs/167a-phase2-gate3-integration-composite.md §6): base 0 · blush 2 (multiply)
// · face 3 · eyes 4 (iris multiply × token, fixed on top) · hair 40 (multiply × token).
export const R2_STACK_Z = { base: 0, blush: 2, face: 3, eyes: 4, hair: 40 };

// U1 (countersigned promotion worksheet §4): the measured Master-brown default iris
// token — the ONLY iris tint in the neutral MVP. NOT a user-selectable EYE_COLOR
// system and NOT a persisted identity field; adopting one is a separate owner decision.
export const R2_IRIS_DEFAULT = "#A34A0F";

// Resolves the COMPLETE decomposed neutral stack for an identity, or null if any
// mandatory piece is missing — the render must never show a partial stack (whole
// stack or C2 fallback). U2: only the exact manifest key `neutral-medium` resolves
// (explicit male/female/dark identities miss the manifest and fall back to C2);
// absent/invalid fields default to neutral/medium, mirroring the C2 defaults.
export function r2StackSrcsFor(identity) {
  const base  = baseSrcForR2(identity);
  const blush = blushSrcForR2();
  const face  = faceSrcForR2("neutral");
  const eyes  = eyesSrcForR2("neutral");
  const hair  = hairSrcForR2(identity);
  if (!base || !blush || !face || !eyes || !eyes.iris || !eyes.fixed || !hair) return null;
  return { base, blush, face, eyesIris: eyes.iris, eyesFixed: eyes.fixed, hair };
}

// Whether the raster stack is the ACTIVE render for this identity (AVATAR_R2 on AND
// the complete decomposed stack resolves). Engine gate anchor: the face is the raster
// face layer, so SVG overlays must not render on top. The C2/SVG path (this = false)
// is unchanged, and is still what an unsupported identity or an opted-out browser renders.
export function isAvatarR2ActiveFor(identity) {
  return isAvatarR2() && !!r2StackSrcsFor(identity);
}

// Granular engine gate (PR C, blink completed by PR D):
//   - expression overlay: OFF on R2 (the neutral raster face is in the stack;
//     raster expression swaps are the future D-042 track), ON on C2 (unchanged).
//   - blink: ON everywhere since PR D — on the active R2 stack with the
//     countersigned Option-A profile, on C2 with the unchanged C2 profile.
//     Which profile applies is decided by blinkConfigFor() below.
export function r2ExpressionOverlayAllowedFor(identity) {
  return !isAvatarR2ActiveFor(identity);
}
export function r2BlinkAllowedFor(identity) {
  return true; // PR D: blink allowed on both paths; profile chosen via blinkConfigFor()
}

// PR D: the SINGLE blink decision for every surface (app.js, hub.html,
// avatar.html). Returns { allowed, mode, skinTone } for BlinkEngine:
//   new BlinkEngine(el, cfg.skinTone, { mode: cfg.mode })   — at init
//   blinkEngine.setProfile(cfg)                              — on re-render
// mode follows the ACTUALLY active render path for the identity
// (isAvatarR2ActiveFor = flag/opt-in AND the complete stack resolves), never the
// raw flag alone — an unsupported identity that falls back to the C2 render
// blinks with the C2 profile, and a missing manifest entry does the same.
// Surfaces must not duplicate R2 geometry or fills; those live in
// BLINK_PROFILES (js/avatar-blink-engine.js).
// r2ActiveOverride (optional boolean): the ACTUAL render path outcome from
// mountC2Avatar (which returns "r2"/"c2" after its atomic asset-load gate). When
// provided it decides the mode, so an asset-load fallback (manifest resolves but a
// mandatory layer failed to load → C2) never leaves R2 lids on a C2 base
// (activation-audit F1). Omitted → the manifest-based isAvatarR2ActiveFor (unchanged
// default; correct at init and for unsupported identities).
export function blinkConfigFor(identity, r2ActiveOverride) {
  const r2Active = typeof r2ActiveOverride === "boolean"
    ? r2ActiveOverride
    : isAvatarR2ActiveFor(identity);
  return {
    allowed: r2BlinkAllowedFor(identity),
    mode: r2Active ? "r2" : "c2",
    skinTone: skinToneFor(identity),
  };
}

// 167A Phase-1 cosmetic slot-gate. On the raster baked base, only cosmetics that render
// BEHIND the figure and are anchor-independent are shown. Head/face/eye items
// (headwear/face/eyes) float on the legacy anchors, and clothing (torso/body/neck) clashes
// with the baked outfit — both are GATED until the Phase-2 anchor revision. This filters
// the RASTER render only (composeR2Layers); the C2/SVG cosmetic path is unchanged. Slot
// names + z are unchanged (no z-model/anchor/shop/ownership change).
export const R2_PHASE1_SAFE_SLOTS = ["aura", "back"];
export function isR2Phase1SafeSlot(slot) {
  return R2_PHASE1_SAFE_SLOTS.indexOf(slot) !== -1;
}

// ── R2 runtime cosmetic support (Phase-2 anchor revision — ADDITIVE) ──────────
// Which cosmetic slots render on the R2 raster stack, their R2-specific z, and the wrapper transform
// that re-seats a C2-canvas asset (viewBox "0 0 160 240") onto the R2 figure. The source asset files
// are NEVER modified. This is DISTINCT from R2_PHASE1_SAFE_SLOTS (aura/back — behind the figure,
// anchor-independent, no transform), which is left byte-functionally UNCHANGED.
// Still GATED (no R2 z / transform here): neck, torso, body.
export const R2_SUPPORTED_COSMETIC_SLOTS = ["aura", "back", "headwear", "eyes", "face", "torso"];
export function isR2SupportedCosmeticSlot(slot) {
  return R2_SUPPORTED_COSMETIC_SLOTS.indexOf(slot) !== -1;
}

// ── D-090: slots whose R2 support is PER ITEM, not per slot ──────────────────
// aura/back/headwear/eyes/face re-seat the SAME C2 asset onto the R2 figure, so slot support implies
// item support: if the C2 asset exists, the R2 layer exists. `torso` is the first slot where that is
// false. The C2 armour is drawn for the C2 arm pose and lands on 0 px of the R2 figure (measured,
// D-082), so an R2 torso item needs its OWN artwork — and only `armor-knight` has any.
// Therefore support for this slot is decided by the manifest, item by item. A second torso item
// added to the shop tomorrow would have no R2 artwork and MUST keep falling back to C2 rather than
// rendering an R2 avatar in its underwear.
export const R2_ITEM_ASSET_SLOTS = ["torso"];
export function r2SlotNeedsItemAsset(slot) {
  return R2_ITEM_ASSET_SLOTS.indexOf(slot) !== -1;
}
// The R2-specific src for a cosmetic, or null when the slot re-seats the C2 asset instead.
export function r2ItemAssetSrcFor(slot, c2Src) {
  if (slot === "torso") return torsoSrcForR2(r2CosmeticBasename(c2Src));
  return null;
}
// Can THIS cosmetic entry render on the R2 stack? Slot support first, then — for the item-asset
// slots — the existence of registered R2 artwork for this exact item.
export function r2CosmeticRenderable(c) {
  if (!c || !c.src || typeof c.z !== "number") return false;   // renders on NEITHER path
  if (!isR2SupportedCosmeticSlot(c.slot)) return false;
  if (r2SlotNeedsItemAsset(c.slot)) return !!r2ItemAssetSrcFor(c.slot, c.src);
  return true;
}

// ── D-082 option B: NO SILENT ITEM LOSS on the R2 stack ──────────────────────
// An equipped cosmetic in a slot the R2 stack cannot render (neck/torso/body) used to be filtered
// out of composeR2Layers with NO fallback: a student who bought and equipped the Ridderdragt (the
// only live `torso` item, 300 coins) saw it on C2 and NOTHING on R2 — no layer, no warning. The
// audit (docs/167a-r2-cosmetic-slot-completion-audit.md, D-082) measured that this item cannot be
// re-seated by the wrapper-transform mechanism that carried headwear/eyes/face (all six arm-side
// elements land on 0 px of R2 figure), so wiring the slot is art production, not a config change.
// Until that art exists, the whole avatar renders C2 while such an item is equipped: the student
// always sees what they paid for, on the proven C2 anchors. Same reasoning as D-077 (shop previews).
//
// Renderability is judged with the SAME criteria composeR2Layers applies to a cosmetic entry
// (`src` present + numeric `z` — what c2CosmeticLayers already validated), so a malformed entry,
// which would not render on the C2 path either, never forces the avatar off R2.
// Returns the DISTINCT unsupported slots present, in encounter order (never throws; [] for junk).
export function r2UnrenderableCosmeticSlots(cosmetics) {
  const list = Array.isArray(cosmetics) ? cosmetics : [];
  const out = [];
  for (const c of list) {
    if (!c || !c.src || typeof c.z !== "number") continue;  // not renderable on EITHER path → ignore
    if (r2CosmeticRenderable(c)) continue;                  // supported → renders on the R2 stack
    if (out.indexOf(c.slot) === -1) out.push(c.slot);
  }
  return out;
}
// True when the WHOLE avatar must fall back to C2 because at least one equipped cosmetic cannot
// render on the R2 stack. Deterministic, pure, no side effects.
export function r2RequiresC2Fallback(cosmetics) {
  return r2UnrenderableCosmeticSlots(cosmetics).length > 0;
}
// R2 z per supported slot. aura/back keep their existing behind-base z (== C2_LAYER_Z, both < base 0,
// so they paint behind the R2 base exactly as before). headwear sits ABOVE the R2 hair
// (R2_STACK_Z.hair = 40). The eyes COSMETIC (glasses) sits at 6 — ABOVE the internal R2 eye stack
// (iris/eyes-fixed z4) and the blink lids (z5), but BELOW the hair (40, so the fringe covers the upper
// rim/temples) and below headwear (45). The face COSMETIC (mask) default sits at 8 — above the eyes
// cosmetic and the internal eye stack + blink lids, under the hair — but a full-face mask (panda) gets a
// per-item z ABOVE the hair (see R2_FACE_Z_OVERRIDES). Each cosmetic is DOM-tagged with its OWN distinct
// marker ("eyes-cosmetic" / "face-cosmetic", see composeR2Layers) so it never collides with the
// mandatory internal "eyes"/"face" layers and the blink/expression engines never touch it.
// The torso GARMENT sits at 1: immediately above the R2 base (0) — it replaces the base tee's pixels
// and its A1 mask is measured against that exact silhouette — and below every face-area layer
// (blush 2, face 3, eyes 4, blink 5, eyes-cosmetic 6, face-cosmetic 8) and far below hair 40 /
// headwear 45, per the D-084 §5 contract "above base, below hair". Nothing else paints on the body,
// so 1 is unambiguous rather than merely available.
export const R2_COSMETIC_Z = { aura: C2_LAYER_Z.aura, back: C2_LAYER_Z.back, headwear: 45, eyes: 6, face: 8, torso: 1 };
// Wrapper CSS transform (+ origin) mapping a C2-canvas headwear asset onto the R2 head. Applied to the
// cosmetic layer only (source SVG untouched). A STANDARD transform for all hats, with version-controlled
// per-item overrides keyed by the STABLE asset basename (e.g. "pirate-hat"). Calibrated against all five
// current headwear items (crown-golden/silver, hat-blue, pirate-hat, bow-yellow).
export const R2_HEADWEAR_TRANSFORM_ORIGIN = "50% 0%";
// CALIBRATED (all five current items reviewed on the R2 avatar surface): the C2-canvas hats align
// NATIVELY on the R2 head (same North Star head anchor), so the standard transform is identity. The
// mechanism is retained so a future hat that needs re-seating is a per-item, version-controlled config
// change (add an entry to R2_HEADWEAR_TRANSFORM_OVERRIDES keyed by asset basename) — never an asset edit.
export const R2_HEADWEAR_TRANSFORM_DEFAULT = "translateY(0%) scale(1)";
export const R2_HEADWEAR_TRANSFORM_OVERRIDES = {
  // e.g. "pirate-hat": "translateY(-4%) scale(1.05)"  — none needed for the current five.
};
// "/assets/avatar/hat/pirate-hat.svg" → "pirate-hat"
export function r2CosmeticBasename(src) {
  if (typeof src !== "string") return "";
  const file = src.split("/").pop() || "";
  return file.replace(/\.[a-z0-9]+$/i, "");
}
export function r2HeadwearTransformFor(src) {
  const key = r2CosmeticBasename(src);
  return {
    transform: R2_HEADWEAR_TRANSFORM_OVERRIDES[key] ?? R2_HEADWEAR_TRANSFORM_DEFAULT,
    origin: R2_HEADWEAR_TRANSFORM_ORIGIN,
  };
}

// Wrapper CSS transform (+ origin) re-seating a C2-canvas eyes/glasses asset (authored on the C2
// eye-line cy≈46–47 in the 160×240 canvas) onto the R2 figure's eye-line (measured cy≈57, iris
// centroids ~(66,57)/(91,57), spacing ≈24.7). Applied to the cosmetic layer only — the source SVG is
// untouched. transform-origin is CENTER (uniform scale about the face centre keeps both lenses on both
// eyes). The STANDARD transform is the pure vertical re-seat a correctly-proportioned front-glasses
// asset needs (C2 cy≈46 → R2 cy≈57 ≈ +4.4% of the 240-tall canvas); a version-controlled per-item
// OVERRIDE keyed by the stable asset basename handles items whose lens size/spacing also differ.
export const R2_EYES_TRANSFORM_ORIGIN = "center";
export const R2_EYES_TRANSFORM_DEFAULT = "translateY(4.4%)";
// The ONLY live eyes catalog item is "Runde Briller" (id `glasses-round`), and since migration
// 20260623000000_bind_glasses_round_basic_svg.sql its image_url is the front-only 164Z asset
// `/assets/avatar/glasses/glasses-round-basic-v1.svg` (asset-basename `glasses-round-basic-v1`). That
// asset's lens spacing (≈24) already matches the R2 eyes (≈24.7), so it needs ONLY the standard
// vertical C2→R2 eye-line re-seat (translateY(4.4%)) — NO scale. Reviewed on the R2 figure: both pupils
// centred in the lenses, reads as round glasses, the fringe covers the upper rim naturally. The
// per-item override table stays as the mechanism for a FUTURE asset whose lens size/spacing differs;
// it is currently EMPTY (the live asset uses the default). Never key it on the legacy
// `glasses-round.svg`, which the catalog no longer serves.
export const R2_EYES_TRANSFORM_OVERRIDES = {
  // e.g. "some-future-wide-glasses": "translateY(1%) scale(0.88)" — none needed for the current item.
};
export function r2EyesTransformFor(src) {
  const key = r2CosmeticBasename(src);
  return {
    transform: R2_EYES_TRANSFORM_OVERRIDES[key] ?? R2_EYES_TRANSFORM_DEFAULT,
    origin: R2_EYES_TRANSFORM_ORIGIN,
  };
}

// Wrapper CSS transform (+ origin) re-seating a C2-canvas face/mask asset onto the R2 face. The three
// live masks are HETEROGENEOUS (authored on the higher C2 face): `ninja-mask` covers the lower face
// (mouth), `hero-mask` is an eye-domino, `panda-mask` is a full-face replacement — so each gets its own
// per-item transform (there is no single sensible standard; the DEFAULT is only a fallback re-seat for a
// future asset). transform-origin CENTER. The source SVGs are NEVER modified. Calibrated on the R2
// figure at avatar/hub/quiz sizes (ninja cloth over the mouth with eyes visible above; hero domino on
// the eye-line; panda full face covered).
export const R2_FACE_TRANSFORM_ORIGIN = "center";
export const R2_FACE_TRANSFORM_DEFAULT = "translateY(5%)";
export const R2_FACE_TRANSFORM_OVERRIDES = {
  "ninja-mask": "translateY(6.5%)",
  "hero-mask": "translateY(5%)",
  "panda-mask": "translateY(6%) scale(1.1)",
};
export function r2FaceTransformFor(src) {
  const key = r2CosmeticBasename(src);
  return {
    transform: R2_FACE_TRANSFORM_OVERRIDES[key] ?? R2_FACE_TRANSFORM_DEFAULT,
    origin: R2_FACE_TRANSFORM_ORIGIN,
  };
}
// Per-item z for the face COSMETIC. Default `R2_COSMETIC_Z.face` (8: above the eye stack + blink + glasses,
// UNDER the hair — for masks that leave the head silhouette, e.g. lower-face ninja, eye-domino hero). A
// full-face mask that REPLACES the whole face (panda, with its own ears/eyes/nose/mouth) must paint ABOVE
// the hair (41: over hair 40, still under headwear 45 so a hat sits on top). Keyed by asset basename.
export const R2_FACE_Z_OVERRIDES = {
  "panda-mask": 41,
};
export function r2FaceZFor(src) {
  const key = r2CosmeticBasename(src);
  return R2_FACE_Z_OVERRIDES[key] ?? R2_COSMETIC_Z.face;
}

// Shop-preview render decision. PILOT POLICY — FORCE_ALL_SHOP_PREVIEWS_TO_C2:
// EVERY shop product-card preview renders the WHOLE C2 stack — always "c2", for every slot,
// regardless of the R2 opt-in. The caller pairs this with mountC2Avatar's forceC2, so the item
// always shows on its proven C2 anchors and no card ever renders the R2 stack.
//
// Why: the grid previously rendered aura/back cards on the R2 stack while every other slot
// (headwear/face/body/…) rendered C2, so the shop grid visibly mixed two avatar styles card-to-card
// and looked unfinished. Forcing all cards to C2 keeps the grid consistent (no per-card R2 during the
// pilot). This is a SHOP-PREVIEW-ONLY policy: it does NOT touch the R2 runtime,
// isAvatarR2()/isAvatarR2ActiveFor(), the manifest, or the avatar/hub/quiz render paths — those still
// use R2 under the opt-in. `slot` is kept in the signature for the caller; `isR2Phase1SafeSlot` (used by
// the R2 runtime cosmetic gate) is unchanged.
export function shopPreviewModeFor(slot) {
  return "c2";
}

// Whether a full Phase-2 raster stack (base + hair) is available. True for the supported
// neutral identity since the 2026-07-18 manifest registration, but NOT consumed by any
// render path yet — the Phase-2 stack switch (PR C) is the separately gated wiring step.
export function hasR2StackFor(identity) {
  return !!(baseSrcForR2(identity) && hairSrcForR2(identity));
}

// ── D-242: Northstar wardrobe on the private base figure C — OFF by default ───────────────────────
// A separate figure, not a variant of R2: C's head, eyes and proportions differ from the R2 Master v1
// stack (measured, D-242), so no R2 face/eye/hair/blink layer and no calibrated head item is reused.
// The figure is composed from full-resolution layers (assets/avatar-northstar/, lossless WebP
// 1024×1536, owner-authorised exception to D-127 §2) on ONE canvas before any display scaling: layers
// scaled one by one leave light seams at the neck and between sleeve and body (measured, D-242).
// Only the 19 ready K outfits of the D-239/D-240 review can be chosen; the three known-faulty
// combinations and every untested combination are not part of this integration. The choice lives in
// this browser only (localStorage) — no database, catalog, purchase or ownership change.
// Opt-in on one browser: localStorage.setItem("avatar_northstar", "1") (or avatar.html?northstar=1),
// then pick an outfit in the panel on avatar.html.
// D-357 (owner, 2026-11-06): the flag is ON, so every pupil is offered the wardrobe on avatar.html and chooses freely; nobody is moved
// without choosing ("Nuværende avatar" stays the default). Rollback: set the flag to false and redeploy; every pupil is back on today's
// path, and the stored choices stay unread in the database. The choice lives on the pupil's account (avatar_identity.northstar, written
// only by the set_avatar_northstar RPC), not in the browser, so pupils sharing a school computer never see each other's outfit.
export const AVATAR_NORTHSTAR_WARDROBE = true;
export const NORTHSTAR_OPT_IN_KEY = "avatar_northstar";
export const NORTHSTAR_OUTFIT_KEY = "avatar_northstar_outfit";
export const NORTHSTAR_BASE_PATH = "/assets/avatar-northstar";
export const NORTHSTAR_CANVAS = Object.freeze({ width: 1024, height: 1536 });
// The surfaces that show the figure; every other caller (shop previews, tests) keeps today's path.
// "collection" is the hero card at the top of Samling (collection.html).
// "social" (D-392): another pupil's avatar on the leaderboard / social profile, drawn from the server's
// allowlisted descriptor (js/social-profiles/), so classmates see the same figure the pupil sees.
export const NORTHSTAR_SURFACES = Object.freeze(["quiz", "hub", "avatar", "collection", "social"]);
// aura and back paint behind the figure; every other equipped slot makes the WHOLE avatar keep
// today's path (no silent item loss, as D-082).
export const NORTHSTAR_SUPPORTED_COSMETIC_SLOTS = Object.freeze(["aura", "back"]);
// D-389: Nattekappe — the shop's first paid special garment, drawn for the new figure (Northstar) only: one back layer behind the figure,
// the owner-approved variant B byte for byte (bound by sha256 in tools/avatar/fixtures/northstar-cape-d389/approval-nattekappe-v1.json).
// Bought, owned, equipped and removed through the shop's existing purchase_item / equip_item / unequip_item and the "back" slot; the
// database lets only a pupil who uses the new figure buy or equip it (D-389's migration, applied in production 2026-12-01 as
// 20261201154422). SHOWN by default since the production trial passed (NORTHSTAR_CAPE = true). OFF (false): the shop shows its card only
// in a browser that opts in (localStorage avatar_northstar_cape = "1", or shop.html?northstarkappe=1; =0 removes it). An owned cape is
// always listed in Avatar, and an equipped cape is drawn on the Northstar figure whatever the flag. Today's figure (C2/R2) never draws it
// (withoutNorthstarOnly).
export const NORTHSTAR_CAPE = true;
export const NORTHSTAR_CAPE_OPT_IN_KEY = "avatar_northstar_cape";
export const NORTHSTAR_ONLY_BASE_PATH = "/assets/avatar-northstar-cape";
export const NORTHSTAR_ONLY_ITEMS = Object.freeze({
  "cape-nattekappe": Object.freeze({ layer: NORTHSTAR_ONLY_BASE_PATH + "/nattekappe-back-v1.png", preview: NORTHSTAR_ONLY_BASE_PATH + "/nattekappe-preview-v1.png" }),
});
// True for a shop item id that is drawn for the new figure only.
export function isNorthstarOnlyItem(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_ONLY_ITEMS, id);
}
// True for a layer src of such an item (as the surfaces resolve it from shop_items.image_url, with or without an origin).
export function isNorthstarOnlySrc(src) {
  return typeof src === "string" && src.indexOf(NORTHSTAR_ONLY_BASE_PATH + "/") !== -1;
}
// The cosmetics today's figure (C2/R2) may draw: every layer except those drawn for the new figure only. Never throws.
export function withoutNorthstarOnly(cosmetics) {
  return (Array.isArray(cosmetics) ? cosmetics : []).filter((c) => !(c && isNorthstarOnlySrc(c.src)));
}
// Does this stored identity use the new figure? (a stored Northstar choice; "Brug min nuværende avatar" removes it). The database's check
// in purchase_item / equip_item is the same: avatar_identity->'northstar' is a JSON object.
export function usesNorthstarFigure(identity) {
  const c = identity && typeof identity === "object" ? identity.northstar : null;
  return !!c && typeof c === "object" && !Array.isArray(c);
}
// The cape's shop card: the flag, or this browser's explicit opt-in. Never throws.
export function isNorthstarCapeOn() {
  if (NORTHSTAR_CAPE) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_CAPE_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// The shop items a page may list or count (Butik, Hub's and Samling's collection totals): an item for the new figure only is left out
// while its card is hidden (flag off, no opt-in), unless the pupil owns it. ownedIds: a Set of owned item ids (or nothing). Never throws.
export function shopItemsShown(items, ownedIds) {
  const owned = ownedIds instanceof Set ? ownedIds : new Set();
  const on = isNorthstarCapeOn();
  return (Array.isArray(items) ? items : []).filter((i) => !i || !isNorthstarOnlyItem(i.id) || on || owned.has(i.id));
}
// ?northstarkappe=1 stores this browser's opt-in, =0 removes it; anything else leaves it. Never throws.
export function applyNorthstarCapeUrlOptIn(search) {
  let v = null;
  try { v = new URLSearchParams(search || "").get("northstarkappe"); } catch (_e) { v = null; }
  try {
    if (typeof localStorage === "undefined") return v;
    if (v === "1") localStorage.setItem(NORTHSTAR_CAPE_OPT_IN_KEY, "1");
    else if (v === "0") localStorage.removeItem(NORTHSTAR_CAPE_OPT_IN_KEY);
  } catch (_e) { /* storage blocked: no opt-in */ }
  return v;
}
// D-390: new drawings of three existing back items for the new figure (Northstar) — Rød Kappe, Galakskappe and Dragevinger — the
// owner-approved variant A of each (Rød Kappe without clasps), byte for byte, bound by sha256 in
// tools/avatar/fixtures/northstar-back-art-d390/approval-back-art-v1.json. One back layer per item. Nothing in the database changes:
// the item ids, prices, ownership and equipped choices stay as they are, and shop_items.image_url still names the old SVG, so today's
// figure (C2/R2) keeps drawing the old pictures unchanged. Only the Northstar path swaps the src, matched on that old image_url.
// ON for every pupil since the D-390 opening PR (NORTHSTAR_BACK_ART = true; merged off in b21aa80b): every owner on the new figure gets
// the new drawing without buying again. The browser opt-in (localStorage avatar_northstar_back_art = "1", or ?northstarryg=1; =0 removes
// it) is kept but has no effect while the flag is on. On: the new layer; if it fails to load, the old picture with its individually
// tested placement (reserve, D-390); if that fails too, only this item is left out for this render (the figure, clothes and hairstyle
// stay; ownership and equipment are untouched; logged), and the next render tries again. Rollback: false (the Northstar path then draws
// exactly what it drew before D-390; no data to change).
export const NORTHSTAR_BACK_ART = true;
export const NORTHSTAR_BACK_ART_OPT_IN_KEY = "avatar_northstar_back_art";
export const NORTHSTAR_BACK_ART_BASE_PATH = "/assets/avatar-northstar-back";
const _NBA = (id, legacy, reserve) => Object.freeze({
  id, legacy,
  layer: NORTHSTAR_BACK_ART_BASE_PATH + "/" + id + "-back-v1.png",
  preview: NORTHSTAR_BACK_ART_BASE_PATH + "/" + id + "-preview-v1.png",
  reserve: Object.freeze(reserve.map((r) => Object.freeze(r))),
});
// reserve: the old picture as one or more layers on the figure's 1024×1536 frame, each with the placement from the private fit trial
// (2026-12-03): translate = box x/y as a share of the frame, scale = box size / picture size, origin top-left; the wings are two
// halves of the same picture, each clipped to its half (clip-path), placed one by one.
export const NORTHSTAR_ITEM_ART = Object.freeze({
  "cape-red": _NBA("cape-red", "/assets/avatar/shirt/cape-red.svg", [
    { transform: "translate(21.2891%, 0.9766%) scale(0.57520, 0.77148)", origin: "0 0", clipPath: null },
  ]),
  "galaxy-cape": _NBA("galaxy-cape", "/assets/avatar/shirt/galaxy-cape.svg", [
    { transform: "translate(21.2891%, 4.6875%) scale(0.57813, 0.66406)", origin: "0 0", clipPath: null },
  ]),
  "wings-dragon": _NBA("wings-dragon", "/assets/avatar/body/wings-dragon.svg", [
    { transform: "translate(20.8984%, 1.9531%) scale(0.62500, 0.62500)", origin: "0 0", clipPath: "inset(0 50% 0 0)" },
    { transform: "translate(16.6016%, 1.9531%) scale(0.62500, 0.62500)", origin: "0 0", clipPath: "inset(0 0 0 50%)" },
  ]),
});
// The new drawings: the flag, or this browser's explicit opt-in. Never throws.
export function isNorthstarBackArtOn() {
  if (NORTHSTAR_BACK_ART) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_BACK_ART_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// ?northstarryg=1 stores this browser's opt-in, =0 removes it; anything else leaves it. Never throws.
export function applyNorthstarBackArtUrlOptIn(search) {
  let v = null;
  try { v = new URLSearchParams(search || "").get("northstarryg"); } catch (_e) { v = null; }
  try {
    if (typeof localStorage === "undefined") return v;
    if (v === "1") localStorage.setItem(NORTHSTAR_BACK_ART_OPT_IN_KEY, "1");
    else if (v === "0") localStorage.removeItem(NORTHSTAR_BACK_ART_OPT_IN_KEY);
  } catch (_e) { /* storage blocked: no opt-in */ }
  return v;
}
// The entry for a shop item id with a new drawing, or null.
export function northstarItemArtFor(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_ITEM_ART, id) ? NORTHSTAR_ITEM_ART[id] : null;
}
// The entry whose old picture is this layer src (as the surfaces resolve it from shop_items.image_url, with or without an origin), or null.
export function northstarItemArtForSrc(src) {
  if (typeof src !== "string" || src.length === 0) return null;
  let p = src;
  try { p = new URL(src, "http://x").pathname; } catch (_e) { p = src; }
  for (const id of Object.keys(NORTHSTAR_ITEM_ART)) if (NORTHSTAR_ITEM_ART[id].legacy === p) return NORTHSTAR_ITEM_ART[id];
  return null;
}
// D-390 icon fix (2026-12-04): on the new figure the item card (Avatar and Butik) shows the item itself, drawn from its approved back
// layer — the very file the figure wears — only cropped and scaled: a square around the drawing (centre x/y and side in the layer's
// 1024×1536 frame; the drawing's measured bounding box plus 8 % air). No new picture, no other shape or colour. Today's figure keeps
// its cards (the old picture). Measured bounding boxes (alpha ≥ 1): cape-red x 289–734 y 444–1132; galaxy-cape x 227–795 y 385–1096;
// wings-dragon x 181–842 y 220–716.
export const NORTHSTAR_ITEM_ICON_CROP = Object.freeze({
  "cape-red":     Object.freeze({ x: 512, y: 788, side: 748 }),
  "galaxy-cape":  Object.freeze({ x: 512, y: 741, side: 772 }),
  "wings-dragon": Object.freeze({ x: 512, y: 468, side: 716 }),
});
// The icon for a shop item id on the new figure: the approved layer and its placement in a SQUARE box, as percentages of the box
// (so one rule fits the 88 px Avatar card and the Butik card on small and large screens). Null for any other id.
export function northstarItemIconFor(id) {
  const pct = (v) => +(v * 100).toFixed(4) + "%";
  const face = isNorthstarFaceArtOn() ? northstarFaceArtFor(id) : null;   // D-397: the face items, from their approved front layer
  if (face) { const c = face.icon; return Object.freeze({ id, src: face.layer, width: pct(1024 / c.side), left: pct(0.5 - c.x / c.side), top: pct(0.5 - c.y / c.side) }); }
  const aura = isNorthstarAuraArtOn() ? northstarAuraArtFor(id) : null;   // D-398: the auras, from their approved layer
  if (aura) { const c = aura.icon; return Object.freeze({ id, src: aura.layer, width: pct(1024 / c.side), left: pct(0.5 - c.x / c.side), top: pct(0.5 - c.y / c.side) }); }
  const art = northstarItemArtFor(id);
  if (!art || !Object.prototype.hasOwnProperty.call(NORTHSTAR_ITEM_ICON_CROP, id)) return null;
  const c = NORTHSTAR_ITEM_ICON_CROP[id];
  return Object.freeze({ id, src: art.layer, width: pct(1024 / c.side), left: pct(0.5 - c.x / c.side), top: pct(0.5 - c.y / c.side) });
}
// D-397: group 1 "Ansigt" — new drawings of Runde Briller, Heltemaske, Ninja-maske and Pandamaske A (the pupil's own eyes) for the new
// figure (Northstar), approved by the owner 2026-12-13 exactly as shown on the private assessment page (revision 3), byte for byte, bound by
// sha256 in tools/avatar/fixtures/northstar-face-art-d397/approval-face-art-v1.json. Each is a FRONT layer over the head, drawn INTO the
// composed figure after the head: the item, then the hairstyle's own fringe (assets/avatar-northstar-face/hairfront/, cut from the
// published head files, which stay unchanged) drawn only where the item is (source-atop), so the hair in front of the face stays in front
// and nothing outside the item changes. Temple side hair that the bare-forehead head also has lies behind the item. Several items: face
// (a mask) first, then eyes (the glasses), each with the fringe on top. Nothing in the database changes: the item ids, prices,
// ownership and equipped choices stay as they are, and shop_items.image_url still names the old SVG, so today's figure (C2/R2) keeps
// drawing the old pictures unchanged; only the Northstar path swaps the picture, matched on that old image_url. Icons in Avatar, Butik
// and Samling are crops of the same approved layer (northstarItemIconFor). ON for every pupil since the D-397 opening PR
// (NORTHSTAR_FACE_ART = true; merged off in f038ffe9): every owner on the new figure gets the new drawing without buying again. The
// browser opt-in (localStorage avatar_northstar_face_art = "1", or ?northstaransigt=1; =0 removes it) is kept but has no effect while the
// flag is on. On: if a face layer or its fringe fails to load,
// only the face items are left out of this render (the figure, clothes and hairstyle stay; ownership and equipment are untouched;
// logged; data-northstar-left-out), and the next render tries again. A hairstyle without a fringe file (only the top knot, which has a
// bare forehead) draws the item alone; an unknown head (hair choice off) keeps today's behaviour. Rollback: false (a pupil on the new
// figure wearing one of the four then takes today's path again; no data to change).
export const NORTHSTAR_FACE_ART = true;
export const NORTHSTAR_FACE_ART_OPT_IN_KEY = "avatar_northstar_face_art";
export const NORTHSTAR_FACE_ART_BASE_PATH = "/assets/avatar-northstar-face";
// The draw order of the face slots on the figure: a mask under the glasses.
export const NORTHSTAR_FACE_SLOTS = Object.freeze(["face", "eyes"]);
const _NFA = (id, slot, legacy, icon) => Object.freeze({ id, slot, legacy, layer: NORTHSTAR_FACE_ART_BASE_PATH + "/" + id + "-front-v1.png", icon: Object.freeze(icon) });
// icon: a square around the drawing (centre x/y and side in the 1024×1536 frame; the measured bounding box plus 8 % air, as D-390)
export const NORTHSTAR_FACE_ITEM_ART = Object.freeze({
  "glasses-round": _NFA("glasses-round", "eyes", "/assets/avatar/glasses/glasses-round-basic-v1.svg", { x: 509, y: 317, side: 270 }),
  "hero-mask":     _NFA("hero-mask", "face", "/assets/avatar/mask/hero-mask.svg", { x: 511, y: 307, side: 310 }),
  "ninja-mask":    _NFA("ninja-mask", "face", "/assets/avatar/mask/ninja-mask.svg", { x: 546, y: 394, side: 339 }),
  "panda-mask":    _NFA("panda-mask", "face", "/assets/avatar/mask/panda-mask.svg", { x: 512, y: 330, side: 303 }),
});
// The hairstyles whose head has no fringe over the forehead (the top knot): the item is drawn without a fringe layer.
export const NORTHSTAR_HAIRS_WITHOUT_FRINGE = Object.freeze(["nh5b-grey", "nh5b-brown"]);
// The new face drawings: the flag, or this browser's explicit opt-in. Never throws.
export function isNorthstarFaceArtOn() {
  if (NORTHSTAR_FACE_ART) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_FACE_ART_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// ?northstaransigt=1 stores this browser's opt-in, =0 removes it; anything else leaves it. Never throws.
export function applyNorthstarFaceArtUrlOptIn(search) {
  let v = null;
  try { v = new URLSearchParams(search || "").get("northstaransigt"); } catch (_e) { v = null; }
  try {
    if (typeof localStorage === "undefined") return v;
    if (v === "1") localStorage.setItem(NORTHSTAR_FACE_ART_OPT_IN_KEY, "1");
    else if (v === "0") localStorage.removeItem(NORTHSTAR_FACE_ART_OPT_IN_KEY);
  } catch (_e) { /* storage blocked: no opt-in */ }
  return v;
}
// The face entry for a shop item id, or null.
export function northstarFaceArtFor(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_FACE_ITEM_ART, id) ? NORTHSTAR_FACE_ITEM_ART[id] : null;
}
// The face entry whose old picture is this layer src (with or without an origin), or null.
export function northstarFaceArtForSrc(src) {
  if (typeof src !== "string" || src.length === 0) return null;
  let p = src;
  try { p = new URL(src, "http://x").pathname; } catch (_e) { p = src; }
  for (const id of Object.keys(NORTHSTAR_FACE_ITEM_ART)) if (NORTHSTAR_FACE_ITEM_ART[id].legacy === p) return NORTHSTAR_FACE_ITEM_ART[id];
  return null;
}
// The fringe layer of a hairstyle: its file; "" for a hairstyle with a bare forehead; null for anything else (no approved fringe).
export function northstarHairFrontSrc(hair) {
  if (typeof hair !== "string") return null;
  if (NORTHSTAR_HAIRS_WITHOUT_FRINGE.indexOf(hair) !== -1) return "";
  return _nsIsHair(hair) ? NORTHSTAR_FACE_ART_BASE_PATH + "/hairfront/head-" + hair + "-v1.png" : null;
}
// D-398: group 2 "Auraer" — new drawings of Ember-aura, Himmel-aura and Guld-aura for the new figure (Northstar), approved by the owner
// 2026-12-16 exactly as shown on the private assessment page (still drawings), byte for byte, bound by sha256 in
// tools/avatar/fixtures/northstar-aura-art-d398/approval-aura-art-v1.json. Each is ONE layer on the figure's 1024×1536 frame, drawn
// BEHIND the figure (the aura z, as today), so it never covers the face. Nothing in the database changes: the item ids, prices, ownership
// and equipped choices stay as they are, and shop_items.image_url still names the old SVG, so today's figure (C2/R2) keeps drawing the old
// auras unchanged; Arkane aura keeps its picture everywhere. Only the Northstar path swaps the src, matched on that old image_url, so
// owners get the new drawing without buying again. OFF by default (NORTHSTAR_AURA_ART = false) until the owner has tried it: this
// browser's opt-in is localStorage avatar_northstar_aura_art = "1" (or ?northstaraura=1; =0 removes it). The same chain as the back items
// (D-390): the new layer; if it fails to load, the old picture over the whole frame (where the new figure draws it today); if that
// fails too, only the aura is left out of this render (the figure, clothes and hairstyle stay; logged), and the next render tries again.
// Rollback: false (the Northstar path then draws exactly what it drew before D-398; no data to change).
export const NORTHSTAR_AURA_ART = false;
export const NORTHSTAR_AURA_ART_OPT_IN_KEY = "avatar_northstar_aura_art";
export const NORTHSTAR_AURA_ART_BASE_PATH = "/assets/avatar-northstar-aura";
const _NAA = (id, icon) => Object.freeze({
  id, kind: "aura", legacy: "/assets/avatar/aura/" + id + ".svg",
  layer: NORTHSTAR_AURA_ART_BASE_PATH + "/" + id + "-aura-v1.png",
  preview: NORTHSTAR_AURA_ART_BASE_PATH + "/" + id + "-preview-v1.png",
  // reserve: the old picture over the whole frame, untransformed — exactly how the new figure draws the old aura today
  reserve: Object.freeze([Object.freeze({ transform: null, origin: null, clipPath: null })]),
  // icon: a square around the drawing (centre x/y and side in the 1024×1536 frame; the measured bounding box plus 8 % air, as D-390)
  icon: Object.freeze(icon),
});
export const NORTHSTAR_AURA_ITEM_ART = Object.freeze({
  "aura-ember": _NAA("aura-ember", { x: 512, y: 975, side: 1204 }),
  "aura-sky":   _NAA("aura-sky", { x: 514, y: 782, side: 1554 }),
  "aura-gold":  _NAA("aura-gold", { x: 512, y: 770, side: 1647 }),
});
// The new aura drawings: the flag, or this browser's explicit opt-in. Never throws.
export function isNorthstarAuraArtOn() {
  if (NORTHSTAR_AURA_ART) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_AURA_ART_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// ?northstaraura=1 stores this browser's opt-in, =0 removes it; anything else leaves it. Never throws.
export function applyNorthstarAuraArtUrlOptIn(search) {
  let v = null;
  try { v = new URLSearchParams(search || "").get("northstaraura"); } catch (_e) { v = null; }
  try {
    if (typeof localStorage === "undefined") return v;
    if (v === "1") localStorage.setItem(NORTHSTAR_AURA_ART_OPT_IN_KEY, "1");
    else if (v === "0") localStorage.removeItem(NORTHSTAR_AURA_ART_OPT_IN_KEY);
  } catch (_e) { /* storage blocked: no opt-in */ }
  return v;
}
// The aura entry for a shop item id, or null.
export function northstarAuraArtFor(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_AURA_ITEM_ART, id) ? NORTHSTAR_AURA_ITEM_ART[id] : null;
}
// The aura entry whose old picture is this layer src (with or without an origin), or null.
export function northstarAuraArtForSrc(src) {
  if (typeof src !== "string" || src.length === 0) return null;
  let p = src;
  try { p = new URL(src, "http://x").pathname; } catch (_e) { p = src; }
  for (const id of Object.keys(NORTHSTAR_AURA_ITEM_ART)) if (NORTHSTAR_AURA_ITEM_ART[id].legacy === p) return NORTHSTAR_AURA_ITEM_ART[id];
  return null;
}
// The figure's own layers (C's body with an empty torso, forearms and hands, the head).
export const NORTHSTAR_FIGURE = Object.freeze({ body: "figure-body-v1.webp", arms: "figure-arms-v1.webp", head: "figure-head-v1.webp" });
// D-274/D-275: the 16 owner-approved print tees (D-274's approval file; TP-FOX-COR and TP-FOX-MUS are not approved). Each is the
// cream tee's cut with a chest print: the same layers, and the cream tee's own published skin shadow (shadowsOf).
export const NORTHSTAR_PRINT_TEE_BASE = "top-tee-hip-cream";
const _PT = (motif, colour, label) => Object.freeze({ item: "top-tee-hip-print-" + motif + "-" + colour, label });
export const NORTHSTAR_PRINT_TEES = Object.freeze({
  "TP-TEA-CRM": _PT("teapot", "cream", "Tekande · creme"),
  "TP-TEA-HTH": _PT("teapot", "heather", "Tekande · grå"),
  "TP-TEA-NAV": _PT("teapot", "navy", "Tekande · navy"),
  "TP-TEA-COR": _PT("teapot", "coral", "Tekande · koral"),
  "TP-TEA-FOR": _PT("teapot", "forest", "Tekande · skovgrøn"),
  "TP-TEA-MUS": _PT("teapot", "mustard", "Tekande · sennep"),
  "TP-SHD-CRM": _PT("shield", "cream", "Skjold · creme"),
  "TP-SHD-HTH": _PT("shield", "heather", "Skjold · grå"),
  "TP-SHD-NAV": _PT("shield", "navy", "Skjold · navy"),
  "TP-SHD-COR": _PT("shield", "coral", "Skjold · koral"),
  "TP-SHD-FOR": _PT("shield", "forest", "Skjold · skovgrøn"),
  "TP-SHD-MUS": _PT("shield", "mustard", "Skjold · sennep"),
  "TP-FOX-CRM": _PT("fox", "cream", "Ræv · creme"),
  "TP-FOX-HTH": _PT("fox", "heather", "Ræv · grå"),
  "TP-FOX-NAV": _PT("fox", "navy", "Ræv · navy"),
  "TP-FOX-FOR": _PT("fox", "forest", "Ræv · skovgrøn"),
});
// D-281/D-283: the 2 owner-approved solid trousers (D-281's approval file). Each is the olive trousers' cut (trousers-square) in a
// solid colour through pants-master-v2: the same layer, and the olive trousers' own published skin shadow (shadowsOf).
export const NORTHSTAR_SOLID_PANTS_BASE = "bottom-trousers-square-olive";
const _SP = (colour, label) => Object.freeze({ item: "bottom-trousers-square-" + colour, label });
export const NORTHSTAR_SOLID_PANTS = Object.freeze({
  "TS-NAV": _SP("navy", "Lige bukser · navy"),
  "TS-SND": _SP("sand", "Lige bukser · sand"),
});
// The tops and shoes D-281 checked the trousers with (outfit check and runtime equivalence): a pair outside these is never offered.
export const NORTHSTAR_SOLID_PANTS_CHECKED = Object.freeze({
  tops: Object.freeze(["top-tee-hip-blue", "top-tee-hip-cream", ...Object.values(NORTHSTAR_PRINT_TEES).map((t) => t.item)]),
  shoes: Object.freeze(["shoes-sneakers-white", "shoes-ankleboots-brown", "shoes-sneakers-beige", "shoes-boots-laceup-black"]),
});
// D-305/D-308: the 4 owner-approved SV1-V5 shoes (D-305's approval file). Each is the low sneaker cut through shoe master v5, closed
// footwear with its own covering mask, and the beige sneakers' own published skin shadow (shadowsOf). The owner approved 21 concrete
// combinations, not the shoes in general: a shoe is shown ONLY where the whole effective outfit (after the print tee and the trousers)
// is one of NORTHSTAR_SV1_SHOE_COMBOS; anywhere else the outfit keeps its own shoes. D-314: the owner approved D-312's 305 candidates
// (sv1-shoe-tee-owner-approval-v1.json) — the blue tee and the 16 print tees — so the list holds 21 + 305 = 326.
export const NORTHSTAR_SV1_SHOE_BASE = "shoes-sneakers-beige";
const _SH = (colour, label) => Object.freeze({ item: "shoes-sneakers-low-sv1-" + colour, label });
export const NORTHSTAR_SV1_SHOES = Object.freeze({
  "SV1-V5-CHALK": _SH("chalk", "Lave sneakers · kridt"),
  "SV1-V5-CHARCOAL": _SH("charcoal", "Lave sneakers · koks"),
  "SV1-V5-NAVYWHITE": _SH("navywhite", "Lave sneakers · navy/hvid"),
  "SV1-V5-BURGUNDYGUM": _SH("burgundygum", "Lave sneakers · bordeaux/gummi"),
});
const _SC = (top, shoe, bottoms) => bottoms.map((b) => top + "+bottom-" + b + "+" + NORTHSTAR_SV1_SHOES[shoe].item);
const _SIX = ["skirt-sand", "shorts-navy", "capri-lightblue", "trousers-square-olive", "trousers-square-navy", "trousers-square-sand"];
const _LONG = ["trousers-square-olive", "trousers-square-navy", "trousers-square-sand"];
// Per top, the bottoms each shoe is approved with: chalk, navy/white and burgundy/gum with every bottom the top was checked with;
// charcoal never with long trousers (COMBO-2 at leg/shoe, held out — a separate owner decision).
const _ST = (top, bottoms) => [
  ..._SC(top, "SV1-V5-CHALK", bottoms), ..._SC(top, "SV1-V5-NAVYWHITE", bottoms), ..._SC(top, "SV1-V5-BURGUNDYGUM", bottoms),
  ..._SC(top, "SV1-V5-CHARCOAL", bottoms.filter((b) => _LONG.indexOf(b) === -1)),
];
// The 326 approved combinations (top+bottom+shoes): D-305's 21 (cream tee, sv1-v5-owner-approval-v1.json) and D-314's 305 (blue tee
// over shorts, capri and the three long trousers — the blue tee + skirt is a known fault; each print tee over skirt, shorts, capri and
// the navy and sand trousers — sv1-shoe-tee-owner-approval-v1.json).
export const NORTHSTAR_SV1_SHOE_COMBOS = Object.freeze([
  ..._ST("top-tee-hip-cream", _SIX),
  ..._ST("top-tee-hip-blue", _SIX.filter((b) => b !== "skirt-sand")),
  ...Object.values(NORTHSTAR_PRINT_TEES).flatMap((t) => _ST(t.item, ["skirt-sand", "shorts-navy", "capri-lightblue", "trousers-square-navy", "trousers-square-sand"])),
]);
// D-326/D-331: the 2 owner-approved AB-1 ankle boots (D-326's approval file ab1-boot-owner-approval-v1.json). Each is the ankle-boot cut
// (contract v3) through shoe master v5, closed footwear with its own covering mask, and the published ankle boots' own skin shadow
// (shadowsOf). The owner allowed them for exactly the 180 combinations D-326 mapped — every outfit the opt-in can reach — and nowhere
// else: a boot is shown ONLY where the whole effective outfit (after the print tee and the trousers) is one of NORTHSTAR_AB1_BOOT_COMBOS.
export const NORTHSTAR_AB1_BOOT_BASE = "shoes-ankleboots-brown";
const _AB = (variant, label) => Object.freeze({ item: "shoes-ankleboots-ab1-" + variant, label });
export const NORTHSTAR_AB1_BOOTS = Object.freeze({
  "AB1-BOOT-ORIGINAL": _AB("original", "Ankelstøvler · original brun"),
  "AB1-BOOT-LIGHTSAND": _AB("lightsand", "Ankelstøvler · lys sand"),
});
const _BC = (top, bottoms) => Object.values(NORTHSTAR_AB1_BOOTS).flatMap((b) => bottoms.map((x) => top + "+bottom-" + x + "+" + b.item));
const _FIVE = ["skirt-sand", "shorts-navy", "capri-lightblue", "trousers-square-navy", "trousers-square-sand"];
// The 180 combinations (top+bottom+shoes): 90 effective outfits x 2 boots — the cream tee and each of the 16 print tees over the skirt,
// shorts, capri and the navy and sand trousers; the blue tee over shorts, capri and the olive, navy and sand trousers. 10 of them (the
// cream tee) were shown to the owner in D-325; the other 170 were checked technically in D-326 (R1.checkOutfit, runtime byte-identical).
export const NORTHSTAR_AB1_BOOT_COMBOS = Object.freeze([
  ..._BC("top-tee-hip-cream", _FIVE),
  ..._BC("top-tee-hip-blue", ["shorts-navy", "capri-lightblue", "trousers-square-olive", "trousers-square-navy", "trousers-square-sand"]),
  ...Object.values(NORTHSTAR_PRINT_TEES).flatMap((t) => _BC(t.item, _FIVE)),
]);
// The opt-in's shoe choice: the 4 SV1-V5 shoes and the 2 AB-1 boots, each checked against its own approved list.
export const NORTHSTAR_SHOE_CHOICES = Object.freeze({ ...NORTHSTAR_SV1_SHOES, ...NORTHSTAR_AB1_BOOTS });
// The approved-combination lists are frozen arrays of strings, so whether a combination is on one is asked of a Set built once per list:
// the same answer as list.indexOf(combo) !== -1, without scanning up to 1441 strings for every combination the wardrobe tries (D-359's
// northstarApprovedOutfits asks this tens of thousands of times when a page opens).
const _nsCombos = new WeakMap();
function _nsApprovedCombo(list, combo) {
  let set = _nsCombos.get(list);
  if (!set) { set = new Set(list); _nsCombos.set(list, set); }
  return set.has(combo);
}
function _nsShoeList(shoe) {
  if (typeof shoe !== "string") return null;
  if (Object.prototype.hasOwnProperty.call(NORTHSTAR_SV1_SHOES, shoe)) return NORTHSTAR_SV1_SHOE_COMBOS;
  if (Object.prototype.hasOwnProperty.call(NORTHSTAR_AB1_BOOTS, shoe)) return NORTHSTAR_AB1_BOOT_COMBOS;
  return null;
}
// D-336/D-337: the 6 owner-approved sweaters (D-336's approval file ls2-owner-approval-v1.json; D-335 v3). One cut (top-sweater-ls2):
// its skin shadow is published once (shadowsOf) and so is its HIP SEAM, a small layer of the cut's own outline drawn BEHIND the bottom
// (after the shoes, before the bottom's first draw) — a bottom narrower than C at the hip leaves it visible and closed, a wider one
// covers it; the sweater's body and rib are drawn in front as any top. The owner approved 30 concrete combinations with the beige
// sneakers (D-336) and 240 with the other shoes (D-339/D-340): a sweater replaces the top ONLY where the whole effective outfit (after the print tee, the trousers and the shoe) with this
// sweater is one of NORTHSTAR_LS2_COMBOS; anywhere else the outfit keeps its own top and the stored choice stays untouched.
export const NORTHSTAR_LS2_BASE = "top-sweater-ls2";
export const NORTHSTAR_LS2_HIP_SEAM = "top-sweater-ls2-hip-seam-v1.webp";
const _SW = (slug, label) => Object.freeze({ item: "top-sweater-ls2-" + slug, label });
export const NORTHSTAR_LS2_SWEATERS = Object.freeze({
  "LS2-HEATHER": _SW("heather", "Sweater · lyng"),
  "LS2-HEATHER-TEAPOT": _SW("heather-teapot", "Sweater · lyng · tekande"),
  "LS2-HEATHER-FOX": _SW("heather-fox", "Sweater · lyng · ræv"),
  "LS2-NAVY": _SW("navy", "Sweater · navy"),
  "LS2-NAVY-TEAPOT": _SW("navy-teapot", "Sweater · navy · tekande"),
  "LS2-NAVY-FOX": _SW("navy-fox", "Sweater · navy · ræv"),
});
// The approved combinations (top+bottom+shoes), per shoe the bottoms each sweater is approved with: D-336's 30 with the beige sneakers
// (ls2-owner-approval-v1.json) and D-340's 240 with the other shoes (ls2-shoe-owner-approval-v1.json) — 270. The navy shorts are never
// on it, and the charcoal SV1 sneakers only with the skirt and capri. 264 are reachable with today's outfits; the 6 with olive trousers
// and the beige sneakers are not (olive is only worn with other shoes).
const _LS2_FIVE = ["skirt-sand", "capri-lightblue", "trousers-square-olive", "trousers-square-navy", "trousers-square-sand"];
const _LS2_SHOES = Object.freeze({
  "shoes-sneakers-beige": _LS2_FIVE,
  "shoes-ankleboots-ab1-lightsand": _LS2_FIVE, "shoes-ankleboots-ab1-original": _LS2_FIVE,
  "shoes-ankleboots-brown": ["capri-lightblue", "trousers-square-olive", "trousers-square-navy", "trousers-square-sand"],
  "shoes-boots-laceup-black": ["skirt-sand", "capri-lightblue", "trousers-square-navy", "trousers-square-sand"],
  "shoes-sneakers-low-sv1-burgundygum": _LS2_FIVE, "shoes-sneakers-low-sv1-chalk": _LS2_FIVE, "shoes-sneakers-low-sv1-navywhite": _LS2_FIVE,
  "shoes-sneakers-low-sv1-charcoal": ["skirt-sand", "capri-lightblue"],
  "shoes-sneakers-white": _LS2_FIVE,
});
export const NORTHSTAR_LS2_COMBOS = Object.freeze(Object.values(NORTHSTAR_LS2_SWEATERS).flatMap((sw) =>
  Object.entries(_LS2_SHOES).flatMap(([shoes, bottoms]) => bottoms.map((b) => sw.item + "+bottom-" + b + "+" + shoes))));
// D-345/D-348: the 6 owner-approved tank tops (D-348's approval file tank-owner-approval-v1.json; cut tank-v3). One cut (top-tank): its
// skin shadow (body only) and its HEM JUNCTION are published once and drawn as the sweater's hip seam is (hipSeam: after the shoes,
// before the bottom); a tank has a body layer and no sleeves. The owner approved 264 concrete combinations: each tank over the 44 pairs
// (bottom, shoes) a tee was approved with — the sweater's pairs without the olive trousers with the beige sneakers, never the shorts.
export const NORTHSTAR_TANK_BASE = "top-tank";
export const NORTHSTAR_TANK_HEM_JUNCTION = "top-tank-hem-junction-v1.webp";
const _TK = (slug, label) => Object.freeze({ item: "top-tank-" + slug, label });
export const NORTHSTAR_TANKS = Object.freeze({
  "TK-HEATHER": _TK("heather", "Tanktop · lyng"),
  "TK-HEATHER-TEAPOT": _TK("heather-teapot", "Tanktop · lyng · tekande"),
  "TK-HEATHER-FOX": _TK("heather-fox", "Tanktop · lyng · ræv"),
  "TK-NAVY": _TK("navy", "Tanktop · navy"),
  "TK-NAVY-TEAPOT": _TK("navy-teapot", "Tanktop · navy · tekande"),
  "TK-NAVY-FOX": _TK("navy-fox", "Tanktop · navy · ræv"),
});
const _TANK_SHOES = Object.freeze({ ..._LS2_SHOES, "shoes-sneakers-beige": ["skirt-sand", "capri-lightblue", "trousers-square-navy", "trousers-square-sand"] });
export const NORTHSTAR_TANK_COMBOS = Object.freeze(Object.values(NORTHSTAR_TANKS).flatMap((tk) =>
  Object.entries(_TANK_SHOES).flatMap(([shoes, bottoms]) => bottoms.map((b) => tk.item + "+bottom-" + b + "+" + shoes))));
// The opt-in's top choice (one stored value, avatar_northstar_sweater): the 6 sweaters and the 6 tank tops, each checked against its own
// approved list; at most one replaces the outfit's own tee.
export const NORTHSTAR_TOP_CHOICES = Object.freeze({ ...NORTHSTAR_LS2_SWEATERS, ...NORTHSTAR_TANKS });
// D-355: D-354's 33 owner-approved candidates (production-trial-owner-approval-d354.json; R01–R11 on tee-hip-v2, sweater-long-v3 and
// tank-v5 — never the planet R12) as top choices on the same stored choice. The owner approved the 55 layer files, the 1441 combinations
// and the tees' D-349 split on 2026-11-06 (kit-tops-owner-approval-d355.json; manifest extension D-355). Each joins its cut's family and reuses its published shared
// files: the tee the cream tee's skin shadow (its layers split as the tees' since D-349), the sweater the LS2 shadow and hip seam, the
// tank the tank's shadow and hem junction. Each is offered over its cut's current pairs only, no bottom or shoe added: the tee the 43 the
// cream and print tees are shown with, the sweater the sweaters' 45 without the one no outfit can show (olive trousers with the beige
// sneakers: the approved sweaters' list keeps it, this proposal does not), the tank the tank tops' 44 — 11 x (43 + 44 + 44) = 1441, all
// selectable in the panel.
const _KIT_DESIGNS = Object.freeze({ "forest-melange": "skovgrøn melange", "burgundy-pique": "bordeaux piqué", "mustard-slub": "sennep slub", "denim-twill": "denimblå twill",
  "breton-stripe": "bretonsk stribe", "block-stripes": "blokstriber", "green-check": "grøn tern", "mustard-dots": "sennepsprikker",
  "mint-teapot": "mint · tekande", "lightdenim-shield": "lys denim · skjold", "sand-fox": "sand · ræv" });
const _KIT_FAMILIES = Object.freeze([["TEE", "top-tee-hip", "T-shirt"], ["LS2", NORTHSTAR_LS2_BASE, "Sweater"], ["TK", NORTHSTAR_TANK_BASE, "Tanktop"]]);
export const NORTHSTAR_KIT_TOPS = Object.freeze(Object.fromEntries(_KIT_FAMILIES.flatMap(([p, base, kind]) => Object.entries(_KIT_DESIGNS).map(([slug, name]) =>
  [p + "-" + slug.toUpperCase(), Object.freeze({ item: base + "-" + slug, label: kind + " · " + name, family: base })]))));
const _KIT_TEE_FIVE = ["skirt-sand", "shorts-navy", "capri-lightblue", "trousers-square-navy", "trousers-square-sand"];
const _KIT_TEE_SHOES = Object.freeze({
  "shoes-sneakers-beige": _KIT_TEE_FIVE, "shoes-ankleboots-ab1-lightsand": _KIT_TEE_FIVE, "shoes-ankleboots-ab1-original": _KIT_TEE_FIVE, "shoes-boots-laceup-black": _KIT_TEE_FIVE,
  "shoes-sneakers-low-sv1-burgundygum": _KIT_TEE_FIVE, "shoes-sneakers-low-sv1-chalk": _KIT_TEE_FIVE, "shoes-sneakers-low-sv1-navywhite": _KIT_TEE_FIVE,
  "shoes-sneakers-low-sv1-charcoal": ["skirt-sand", "shorts-navy", "capri-lightblue"], "shoes-sneakers-white": _KIT_TEE_FIVE,
});
const _KIT_LS2_SHOES = Object.freeze({ ..._LS2_SHOES, "shoes-sneakers-beige": _LS2_FIVE.filter((b) => b !== "trousers-square-olive") });
const _KIT_PAIRS = Object.freeze({ "top-tee-hip": _KIT_TEE_SHOES, [NORTHSTAR_LS2_BASE]: _KIT_LS2_SHOES, [NORTHSTAR_TANK_BASE]: _TANK_SHOES });
export const NORTHSTAR_KIT_TOP_COMBOS = Object.freeze(Object.values(NORTHSTAR_KIT_TOPS).flatMap((t) =>
  Object.entries(_KIT_PAIRS[t.family]).flatMap(([shoes, bottoms]) => bottoms.map((b) => t.item + "+bottom-" + b + "+" + shoes))));
// Every top the stored choice can name: the approved sweaters and tank tops and (D-355) the 33.
export const NORTHSTAR_SELECTABLE_TOPS = Object.freeze({ ...NORTHSTAR_TOP_CHOICES, ...NORTHSTAR_KIT_TOPS });
function _nsTopList(top) {
  if (typeof top !== "string") return null;
  if (Object.prototype.hasOwnProperty.call(NORTHSTAR_LS2_SWEATERS, top)) return NORTHSTAR_LS2_COMBOS;
  if (Object.prototype.hasOwnProperty.call(NORTHSTAR_TANKS, top)) return NORTHSTAR_TANK_COMBOS;
  if (Object.prototype.hasOwnProperty.call(NORTHSTAR_KIT_TOPS, top)) return NORTHSTAR_KIT_TOP_COMBOS;
  return null;
}
// D-355: a top of the 33 is an item of its cut's family (the same layers, shadows and hip seam or hem junction as that family's tops).
const _KIT_ITEM = Object.freeze({
  "top-tee-hip": Object.freeze({ category: "top", layers: ["top-body", "sleeves"], shadows: ["body", "arms"], shadowsOf: NORTHSTAR_PRINT_TEE_BASE }),
  [NORTHSTAR_LS2_BASE]: Object.freeze({ category: "top", layers: ["top-body", "sleeves"], shadows: ["body", "arms"], shadowsOf: NORTHSTAR_LS2_BASE, hipSeam: NORTHSTAR_LS2_HIP_SEAM }),
  [NORTHSTAR_TANK_BASE]: Object.freeze({ category: "top", layers: ["top-body"], shadows: ["body"], shadowsOf: NORTHSTAR_TANK_BASE, hipSeam: NORTHSTAR_TANK_HEM_JUNCTION }),
});
// D-370: the two fit repairs of the free wardrobe (the blue tee's stray hem lines, and skin above a white sneaker's collar under long
// trousers). Published with the owner's approval (2026-11-09): the four layer files are in assets/avatar-northstar (hashes in
// layer-fixes-staging-v1.json), so all 3,780 outfits are drawn and none is refused. False draws the earlier files and refuses D-242's three.
export const NORTHSTAR_LAYER_FIXES = true;
const _NS_BLUE_TEE_LAYERS = NORTHSTAR_LAYER_FIXES ? { layerRev: 3, hipSeam: "top-tee-hip-blue-hip-cover-v1.webp" } : { layerRev: 2 };   // the hem lines moved behind the bottom
const _NS_UNDER_LONG_HEM = Object.freeze({ "shoes-sneakers-white": "shoes-sneakers-white-under-long-hem-v1.webp" });   // a closed collar under a long hem
const _nsLongHem = (bottom) => typeof bottom === "string" && bottom.startsWith("bottom-trousers-square-");
// The ten items: their layers and their skin-shadow parts (multiply; on C's body, on C's arms); then the print tees, the trousers,
// the SV1-V5 shoes, the AB-1 boots and the sweaters (with their hip seam). layerRev 2 on the tees: D-349's layer files (U-343-1).
export const NORTHSTAR_ITEMS = Object.freeze({
  "top-tee-hip-cream":            { category: "top",    layers: ["top-body", "sleeves"], shadows: ["body", "arms"], layerRev: 2 },
  "top-tee-hip-blue":             { category: "top",    layers: ["top-body", "sleeves"], shadows: ["arms"], ..._NS_BLUE_TEE_LAYERS },
  "bottom-skirt-sand":            { category: "bottom", layers: ["pants"],               shadows: ["body", "arms"] },
  "bottom-shorts-navy":           { category: "bottom", layers: ["pants"],               shadows: ["body"] },
  "bottom-capri-lightblue":       { category: "bottom", layers: ["pants"],               shadows: ["body"] },
  "bottom-trousers-square-olive": { category: "bottom", layers: ["pants"],               shadows: ["body"] },
  "shoes-sneakers-beige":         { category: "shoes",  layers: ["shoes"],               shadows: ["body"], closed: true },
  "shoes-boots-laceup-black":     { category: "shoes",  layers: ["shoes"],               shadows: ["body"], closed: true },
  "shoes-sneakers-white":         { category: "shoes",  layers: ["shoes"],               shadows: ["body"], closed: true },
  "shoes-ankleboots-brown":       { category: "shoes",  layers: ["shoes"],               shadows: ["body"], closed: true },
  ...Object.fromEntries(Object.values(NORTHSTAR_PRINT_TEES).map((t) => [t.item, Object.freeze({ category: "top", layers: ["top-body", "sleeves"], shadows: ["body", "arms"], shadowsOf: NORTHSTAR_PRINT_TEE_BASE, layerRev: 2 })])),
  ...Object.fromEntries(Object.values(NORTHSTAR_SOLID_PANTS).map((p) => [p.item, Object.freeze({ category: "bottom", layers: ["pants"], shadows: ["body"], shadowsOf: NORTHSTAR_SOLID_PANTS_BASE })])),
  ...Object.fromEntries(Object.values(NORTHSTAR_SV1_SHOES).map((s) => [s.item, Object.freeze({ category: "shoes", layers: ["shoes"], shadows: ["body"], closed: true, shadowsOf: NORTHSTAR_SV1_SHOE_BASE })])),
  ...Object.fromEntries(Object.values(NORTHSTAR_AB1_BOOTS).map((b) => [b.item, Object.freeze({ category: "shoes", layers: ["shoes"], shadows: ["body"], closed: true, shadowsOf: NORTHSTAR_AB1_BOOT_BASE })])),
  ...Object.fromEntries(Object.values(NORTHSTAR_LS2_SWEATERS).map((sw) => [sw.item, Object.freeze({ category: "top", layers: ["top-body", "sleeves"], shadows: ["body", "arms"], shadowsOf: NORTHSTAR_LS2_BASE, hipSeam: NORTHSTAR_LS2_HIP_SEAM })])),
  ...Object.fromEntries(Object.values(NORTHSTAR_TANKS).map((tk) => [tk.item, Object.freeze({ category: "top", layers: ["top-body"], shadows: ["body"], shadowsOf: NORTHSTAR_TANK_BASE, hipSeam: NORTHSTAR_TANK_HEM_JUNCTION })])),
  ...Object.fromEntries(Object.values(NORTHSTAR_KIT_TOPS).map((t) => [t.item, _KIT_ITEM[t.family]])),
});
// The 19 ready outfits (technically OK, no open finding; the assistant's review found them fit as a
// visual prototype and the owner approved the prototype's overall look — not production).
const _NS = (top, bottom, shoes) => Object.freeze({ top: "top-" + top, bottom: "bottom-" + bottom, shoes: "shoes-" + shoes });
export const NORTHSTAR_OUTFITS = Object.freeze({
  K01: _NS("tee-hip-cream", "skirt-sand", "sneakers-beige"),
  K02: _NS("tee-hip-cream", "skirt-sand", "boots-laceup-black"),
  K03: _NS("tee-hip-cream", "skirt-sand", "sneakers-white"),
  K04: _NS("tee-hip-cream", "shorts-navy", "sneakers-beige"),
  K05: _NS("tee-hip-cream", "shorts-navy", "boots-laceup-black"),
  K06: _NS("tee-hip-cream", "shorts-navy", "sneakers-white"),
  K07: _NS("tee-hip-cream", "capri-lightblue", "sneakers-beige"),
  K08: _NS("tee-hip-cream", "capri-lightblue", "boots-laceup-black"),
  K09: _NS("tee-hip-cream", "capri-lightblue", "sneakers-white"),
  K10: _NS("tee-hip-blue", "shorts-navy", "sneakers-beige"),
  K11: _NS("tee-hip-blue", "shorts-navy", "boots-laceup-black"),
  K12: _NS("tee-hip-blue", "shorts-navy", "sneakers-white"),
  K13: _NS("tee-hip-blue", "capri-lightblue", "sneakers-beige"),
  K14: _NS("tee-hip-blue", "capri-lightblue", "boots-laceup-black"),
  K15: _NS("tee-hip-blue", "capri-lightblue", "sneakers-white"),
  K16: _NS("tee-hip-blue", "shorts-navy", "ankleboots-brown"),
  K17: _NS("tee-hip-blue", "trousers-square-olive", "sneakers-white"),
  K18: _NS("tee-hip-blue", "trousers-square-olive", "ankleboots-brown"),
  K19: _NS("tee-hip-blue", "capri-lightblue", "ankleboots-brown"),
});
// Known fault (a double edge at the right hip): never rendered, whatever is stored.
export const NORTHSTAR_KNOWN_FAULTY = Object.freeze(NORTHSTAR_LAYER_FIXES ? [] : [
  "top-tee-hip-blue+bottom-skirt-sand+shoes-sneakers-beige",
  "top-tee-hip-blue+bottom-skirt-sand+shoes-boots-laceup-black",
  "top-tee-hip-blue+bottom-skirt-sand+shoes-sneakers-white",
]);

// D-357: the signed-in pupil's stored choice. undefined until a surface has named an account (northstarUseAccount); from then on, with
// the flag on, the five choice keys are read from the account and never from this browser.
const _NS_ACCOUNT_FIELDS = Object.freeze({ avatar_northstar_outfit: "outfit", avatar_northstar_tee: "tee", avatar_northstar_pants: "pants", avatar_northstar_shoes: "shoes", avatar_northstar_sweater: "top" });
let _nsAccount;
// Names the account whose choice applies. A missing or malformed identity is an account with no choice: today's avatar, never a stored
// outfit of whoever used this browser before.
export function northstarUseAccount(identity) {
  const c = identity && typeof identity === "object" ? identity.northstar : null;
  _nsAccount = c && typeof c === "object" && !Array.isArray(c) ? c : {};
}
// D-366: a copy of the named account's stored choice ({} when none, or before an account is named), so the wardrobe can show the last
// saved outfit again when a later save fails.
export function northstarAccountChoice() {
  return _nsAccount && typeof _nsAccount === "object" ? { ..._nsAccount } : {};
}
function _nsStorage(key) {
  if (AVATAR_NORTHSTAR_WARDROBE && _nsAccount !== undefined && Object.prototype.hasOwnProperty.call(_NS_ACCOUNT_FIELDS, key)) {
    const v = _nsAccount[_NS_ACCOUNT_FIELDS[key]];
    return typeof v === "string" ? v : null;
  }
  try { return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null; } catch (_e) { return null; }
}
// The flag, or this browser's explicit opt-in. Never throws.
export function isNorthstarWardrobeOn() {
  if (AVATAR_NORTHSTAR_WARDROBE) return true;
  return _nsStorage(NORTHSTAR_OPT_IN_KEY) === "1";
}
// The outfit stored in this browser, or null for anything that is not one of the 19 K numbers.
export function northstarSelectedOutfit() {
  const k = _nsStorage(NORTHSTAR_OUTFIT_KEY);
  return typeof k === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_OUTFITS, k) ? k : null;
}
// D-275: the print tee stored in this browser — one of the 16 approved IDs, or null.
export const NORTHSTAR_TEE_KEY = "avatar_northstar_tee";
export function northstarSelectedTee() {
  const t = _nsStorage(NORTHSTAR_TEE_KEY);
  return typeof t === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_PRINT_TEES, t) ? t : null;
}
// A print tee replaces the top only of an outfit whose top is the cream tee (K01–K09): the partners the cut was checked with.
export function northstarTeeAllowed(key) {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_OUTFITS, key) && NORTHSTAR_OUTFITS[key].top === NORTHSTAR_PRINT_TEE_BASE;
}
// D-283: the solid trousers stored in this browser — one of the 2 approved IDs, or null.
export const NORTHSTAR_PANTS_KEY = "avatar_northstar_pants";
export function northstarSelectedPants() {
  const p = _nsStorage(NORTHSTAR_PANTS_KEY);
  return typeof p === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_SOLID_PANTS, p) ? p : null;
}
// The trousers replace the bottom only where the outfit's top (after an allowed print tee) and shoes are a checked pair.
export function northstarPantsAllowed(key, tee) {
  const o = _nsWithTee(key, tee);
  return !!o && NORTHSTAR_SOLID_PANTS_CHECKED.tops.indexOf(o.top) !== -1 && NORTHSTAR_SOLID_PANTS_CHECKED.shoes.indexOf(o.shoes) !== -1;
}
function _nsWithTee(key, tee) {
  if (typeof key !== "string" || !Object.prototype.hasOwnProperty.call(NORTHSTAR_OUTFITS, key)) return null;
  const o = NORTHSTAR_OUTFITS[key];
  if (typeof tee === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_PRINT_TEES, tee) && northstarTeeAllowed(key)) return Object.freeze({ ...o, top: NORTHSTAR_PRINT_TEES[tee].item });
  return o;
}
// The outfit actually shown for a K number, a stored print tee and stored trousers (each ignored where it is not allowed), or null.
// Without an allowed choice it is the K outfit itself, so removing the choice returns to the outfit's own top and bottom.
// D-337: an allowed sweater (5th argument) replaces the top last, on the outfit after the tee, the trousers and the shoe.
export function northstarOutfitFor(key, tee, pants, shoe, sweater) {
  const o = _nsWithShoe(key, tee, pants, shoe);
  if (!o) return null;
  if (_nsSweaterFits(o, sweater)) return Object.freeze({ ...o, top: NORTHSTAR_SELECTABLE_TOPS[sweater].item });
  return o;
}
function _nsWithShoe(key, tee, pants, shoe) {
  const o = _nsWithPants(key, tee, pants);
  if (!o) return null;
  if (northstarShoeAllowed(key, tee, pants, shoe)) return Object.freeze({ ...o, shoes: NORTHSTAR_SHOE_CHOICES[shoe].item });
  return o;
}
function _nsSweaterFits(o, sweater) {
  const list = _nsTopList(sweater);
  if (!o || !list) return false;
  return _nsApprovedCombo(list, NORTHSTAR_SELECTABLE_TOPS[sweater].item + "+" + o.bottom + "+" + o.shoes);
}
// D-337: the sweater stored in this browser — one of the 6 approved IDs or (D-348) the 6 approved tank top IDs or (D-355) one of the 33,
// or null.
export const NORTHSTAR_SWEATER_KEY = "avatar_northstar_sweater";
export function northstarSelectedSweater() {
  const s = _nsStorage(NORTHSTAR_SWEATER_KEY);
  return typeof s === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_SELECTABLE_TOPS, s) ? s : null;
}
// A sweater (or a tank top) replaces the top only where the WHOLE effective outfit — the K outfit after an allowed print tee, allowed
// trousers and an allowed shoe, with this top — is one of its approved combinations (NORTHSTAR_LS2_COMBOS or NORTHSTAR_TANK_COMBOS).
export function northstarSweaterAllowed(key, tee, pants, shoe, sweater) {
  return _nsSweaterFits(_nsWithShoe(key, tee, pants, shoe), sweater);
}
function _nsWithPants(key, tee, pants) {
  const o = _nsWithTee(key, tee);
  if (!o) return null;
  if (typeof pants === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_SOLID_PANTS, pants) && northstarPantsAllowed(key, tee)) return Object.freeze({ ...o, bottom: NORTHSTAR_SOLID_PANTS[pants].item });
  return o;
}
// D-308: the shoes stored in this browser — one of the 4 approved SV1-V5 IDs or (D-331) the 2 approved AB-1 boot IDs, or null.
export const NORTHSTAR_SHOES_KEY = "avatar_northstar_shoes";
export function northstarSelectedShoe() {
  const s = _nsStorage(NORTHSTAR_SHOES_KEY);
  return typeof s === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_SHOE_CHOICES, s) ? s : null;
}
// A shoe replaces the outfit's shoes only where the WHOLE effective outfit — the K outfit after an allowed print tee and allowed
// trousers, with this shoe — is one of that shoe's approved combinations (NORTHSTAR_SV1_SHOE_COMBOS or NORTHSTAR_AB1_BOOT_COMBOS).
export function northstarShoeAllowed(key, tee, pants, shoe) {
  const list = _nsShoeList(shoe);
  if (!list) return false;
  const o = _nsWithPants(key, tee, pants);
  return !!o && _nsApprovedCombo(list, o.top + "+" + o.bottom + "+" + NORTHSTAR_SHOE_CHOICES[shoe].item);
}
const _nsSrc = (file) => NORTHSTAR_BASE_PATH + "/" + file;
// The ordered canvas plan for one K outfit, or null when it is not a complete, ready outfit (top AND
// bottom are mandatory — C's body layer has an empty torso). "draw" steps are the stack, bottom first
// (figure: C's own layer; cut: what the closed shoe hides of C, cut out before drawing); "shade" steps
// are the items' skin shadows, applied after the stack in item order (top, bottom, shoes).
export function northstarCanvasPlan(key) {
  const o = typeof key === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_OUTFITS, key) ? NORTHSTAR_OUTFITS[key] : null;
  return o ? northstarPlanFor(o) : null;
}
// D-244: the same plan for any outfit { top, bottom, shoes } over an item table of the NORTHSTAR_ITEMS shape (category, layers,
// shadows, closed) and a layer directory — what the batch export checks its layers with. Null for an incomplete outfit or a
// known-faulty combination.
export function northstarPlanFor(o, itemTable = NORTHSTAR_ITEMS, basePath = NORTHSTAR_BASE_PATH) {
  if (!o || typeof o !== "object") return null;
  const _nsSrc = (file) => basePath + "/" + file;
  const ids = [o.top, o.bottom, o.shoes], items = ids.map((id) => (typeof id === "string" && Object.prototype.hasOwnProperty.call(itemTable, id) ? itemTable[id] : null));
  if (items.some((it) => !it)) return null;
  if (items[0].category !== "top" || items[1].category !== "bottom" || items[2].category !== "shoes") return null;
  if (NORTHSTAR_KNOWN_FAULTY.indexOf(ids.join("+")) !== -1) return null;
  const cut = items[2].closed ? _nsSrc("hide-" + o.shoes + "-v1.webp") : null;
  const figure = (file) => ({ op: "draw", src: _nsSrc(file), figure: true, cut });
  // D-349: an item's layer files carry its layerRev (default 1), so a repaired layer set is a new file version, never new bytes under an
  // old name; the 18 tees set 2 (their re-split top-body and sleeve layers, U-343-1), their shadows stay v1
  const layer = (id, l) => ({ op: "draw", src: _nsSrc(id + "-" + l + "-v" + (itemTable[id].layerRev || 1) + ".webp") });
  return [
    figure(NORTHSTAR_FIGURE.body),
    ...items[2].layers.map((l) => layer(o.shoes, l)),
    ...(NORTHSTAR_LAYER_FIXES && _nsLongHem(o.bottom) && Object.prototype.hasOwnProperty.call(_NS_UNDER_LONG_HEM, o.shoes) ? [{ op: "draw", src: _nsSrc(_NS_UNDER_LONG_HEM[o.shoes]) }] : []),   // D-370
    ...(items[0].hipSeam ? [{ op: "draw", src: _nsSrc(items[0].hipSeam) }] : []),   // D-337: a sweater's hip seam (D-348: a tank's hem junction), behind the bottom
    ...items[1].layers.map((l) => layer(o.bottom, l)),
    ...items[0].layers.filter((l) => l !== "sleeves").map((l) => layer(o.top, l)),
    figure(NORTHSTAR_FIGURE.arms),
    ...items[0].layers.filter((l) => l === "sleeves").map((l) => layer(o.top, l)),   // a sleeveless top has none
    { op: "draw", src: _nsSrc(NORTHSTAR_FIGURE.head) },
    ...ids.flatMap((id, k) => items[k].shadows.map((part) => ({ op: "shade", src: _nsSrc((items[k].shadowsOf || id) + "-shadow-" + part + "-v1.webp") }))),
  ];
}
// Executes a plan on straight-alpha RGBA pixel arrays of n pixels (pixelsOf(src) → Uint8ClampedArray),
// with the item pipeline's own arithmetic (D-242): the draws accumulate premultiplied and are rounded
// once (overStack); a figure layer loses every pixel its cut mask covers; then each shadow multiplies
// the composite where C's body or arms is the topmost layer with alpha ≥ 128 (applyShadow, D-214). The
// same function runs in the browser and in the build tool's equivalence check. Pure; never throws for
// a well-formed plan.
export function northstarCompose(plan, pixelsOf, n) {
  const acc = new Float64Array(n * 4), top = new Uint8Array(n);   // top: 1 = C's own layer, 2 = an item or the head
  for (const step of plan) {
    if (step.op !== "draw") continue;
    const L = pixelsOf(step.src), M = step.cut ? pixelsOf(step.cut) : null, mark = step.figure ? 1 : 2;
    // D-397: atop = a layer drawn over this one only where this one is (canvas source-atop): the hairstyle's fringe over a face item
    const T = step.atop ? pixelsOf(step.atop) : null;
    for (let i = 0; i < n; i++) {
      const j = i * 4; let a8 = L[j + 3];
      if (M && M[j + 3]) a8 = 0;
      if (!a8) continue;
      const a = a8 / 255;
      if (T && T[j + 3]) { const t = T[j + 3] / 255; for (let c = 0; c < 3; c++) acc[j + c] = (T[j + c] * t + L[j + c] * (1 - t)) * a + acc[j + c] * (1 - a); }
      else for (let c = 0; c < 3; c++) acc[j + c] = L[j + c] * a + acc[j + c] * (1 - a);
      acc[j + 3] = a + acc[j + 3] * (1 - a);
      if (a8 >= 128) top[i] = mark;
    }
  }
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { const j = i * 4, a = acc[j + 3]; out[j + 3] = Math.round(a * 255); if (a) for (let c = 0; c < 3; c++) out[j + c] = Math.round(acc[j + c] / a); }
  for (const step of plan) {
    if (step.op !== "shade") continue;
    const S = pixelsOf(step.src);
    for (let i = 0; i < n; i++) {
      const j = i * 4, a = S[j + 3]; if (!a || top[i] !== 1) continue;
      for (let c = 0; c < 3; c++) out[j + c] = Math.round(out[j + c] * (1 - a / 255 + (a / 255) * S[j + c] / 255));
    }
  }
  return out;
}
// D-359: the wardrobe of single parts. Every outfit the approved lists reach, found through the very gates the renderer uses, so a part
// can never be shown in a combination that was not approved. Each outfit keeps the simplest stored choice that draws it, so the account
// format (D-357) is unchanged and no migration is needed. Built once per page.
export const NORTHSTAR_START_OUTFIT = "K07";
let _nsApproved = null;
export function northstarApprovedOutfits() {
  if (_nsApproved) return _nsApproved;
  const map = new Map();
  const tees = [null, ...Object.keys(NORTHSTAR_PRINT_TEES)], pants = [null, ...Object.keys(NORTHSTAR_SOLID_PANTS)];
  const shoes = [null, ...Object.keys(NORTHSTAR_SHOE_CHOICES)], tops = [null, ...Object.keys(NORTHSTAR_SELECTABLE_TOPS)];   // D-355: and the 33
  for (const k of Object.keys(NORTHSTAR_OUTFITS)) for (const t of tees) {
    if (t && !northstarTeeAllowed(k)) continue;
    for (const p of pants) {
      if (p && !northstarPantsAllowed(k, t)) continue;
      for (const s of shoes) {
        if (s && !northstarShoeAllowed(k, t, p, s)) continue;
        for (const w of tops) {
          if (w && !northstarSweaterAllowed(k, t, p, s, w)) continue;
          const o = northstarOutfitFor(k, t, p, s, w), id = o.top + "+" + o.bottom + "+" + o.shoes;
          if (map.has(id) || !northstarPlanFor(o)) continue;
          const choice = { outfit: k };
          if (t) choice.tee = t;
          if (p) choice.pants = p;
          if (s) choice.shoes = s;
          if (w) choice.top = w;
          map.set(id, Object.freeze({ top: o.top, bottom: o.bottom, shoes: o.shoes, choice: Object.freeze(choice) }));
        }
      }
    }
  }
  _nsApproved = map;
  return map;
}
// The single parts of the approved outfits, in catalogue order: { item, category }.
export function northstarPieces() {
  const used = new Set();
  for (const o of northstarApprovedOutfits().values()) { used.add(o.top); used.add(o.bottom); used.add(o.shoes); }
  return Object.keys(NORTHSTAR_ITEMS).filter((id) => used.has(id)).map((id) => Object.freeze({ item: id, category: NORTHSTAR_ITEMS[id].category }));
}
// D-370: a free choice holds the three parts directly: { outfit: "FRI", top, pants, shoes } with item ids (set_avatar_northstar's existing
// format: only these keys, short ids, so no migration). Older choices with a K number keep reading exactly as before.
export const NORTHSTAR_FREE = "FRI";
function _nsFree() {
  if (!AVATAR_NORTHSTAR_WARDROBE || !_nsAccount || _nsAccount.outfit !== NORTHSTAR_FREE) return null;
  const is = (id, category) => typeof id === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_ITEMS, id) && NORTHSTAR_ITEMS[id].category === category;
  const { top, pants, shoes } = _nsAccount;
  return is(top, "top") && is(pants, "bottom") && is(shoes, "shoes") ? Object.freeze({ top, bottom: pants, shoes }) : null;
}
// What the pupil wears now, or null while on today's avatar.
export function northstarOutfitNow() {
  const free = _nsFree();
  if (free) return free;
  const k = northstarSelectedOutfit();
  return k ? northstarOutfitFor(k, northstarSelectedTee(), northstarSelectedPants(), northstarSelectedShoe(), northstarSelectedSweater()) : null;
}
// Puts one part on. D-370 (replaces D-367's approved-list check and D-359's start-outfit search): exactly the chosen part changes, with the
// two parts the pupil wears; on today's avatar (no outfit yet), with the two other parts of the start outfit. The result is saved as the
// three parts ({ outfit: "FRI", top, pants, shoes }). Only a combination the renderer will not draw is refused ({ refused: true, category }):
// the three NORTHSTAR_KNOWN_FAULTY outfits, until the layer fixes are published. Deterministic. Null for an unknown part.
export function northstarFitPiece(item) {
  const it = typeof item === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_ITEMS, item) ? NORTHSTAR_ITEMS[item] : null;
  if (!it) return null;
  const from = northstarOutfitNow() || NORTHSTAR_OUTFITS[NORTHSTAR_START_OUTFIT];
  const o = { top: from.top, bottom: from.bottom, shoes: from.shoes, [it.category]: item };
  if (!northstarPlanFor(o)) return Object.freeze({ refused: true, category: it.category });
  const hair = _nsChosenHair();   // D-373: a chosen hairstyle stays when a part changes
  return Object.freeze({ top: o.top, bottom: o.bottom, shoes: o.shoes, choice: Object.freeze({ outfit: NORTHSTAR_FREE, top: o.top, pants: o.bottom, shoes: o.shoes, ...(hair ? { hair } : {}) }), changed: Object.freeze([]) });
}
// D-373: the hair choice on the figure — one shared head base with three hairstyles (assets/avatar-northstar-hair/, rebuilt by
// tools/avatar/build-northstar-hair-heads-d373.mjs). ON by default since D-374: every figure stands on the shared base, and a stored
// choice without a hairstyle (every avatar saved before D-374) gets the standard hair. OFF (false): the figure keeps today's head
// (figure-head-v1.webp) and the wardrobe shows no hair; a browser can then opt in for testing: localStorage avatar_northstar_hair = "1"
// (or avatar.html?northstarhair=1; =0 removes it). The hairstyle is saved with the outfit (avatar_identity.northstar.hair through
// set_avatar_northstar); the database accepts the key through D-373's migration (applied in production 2026-11-13, 20261113053515).
export const NORTHSTAR_HAIR_CHOICE = true;
export const NORTHSTAR_HAIR_OPT_IN_KEY = "avatar_northstar_hair";
export const NORTHSTAR_HAIR_BASE_PATH = "/assets/avatar-northstar-hair";
export const NORTHSTAR_HAIR_DEFAULT = "standard";
export const NORTHSTAR_HAIRS = Object.freeze({
  standard: Object.freeze({ file: "head-standard-v1.webp", label: "Standardhår" }),
  "nh4-grey": Object.freeze({ file: "head-nh4-grey-v1.webp", label: "Kort pjusket hår · gråt" }),
  "nh4-brown": Object.freeze({ file: "head-nh4-brown-v1.webp", label: "Kort pjusket hår · brunt" }),
});
// D-377: the top knot (D-375 NH-5B, excepted by D-376) in neutral grey and Northstar's brown, two more heads on the same shared base
// (the files are byte for byte D-376's bound WebP heads). Its two cards are SHOWN by default since D-378 (NORTHSTAR_HAIR_NH5B = true),
// last under Hoved. OFF (false): the cards are hidden, and only a browser that opts in shows them: localStorage
// avatar_northstar_hair_nh5b = "1" (or avatar.html?northstarnh5b=1; =0 removes it). A stored top knot is drawn on every surface
// whatever the flag (Avatar, Hub, quiz). The database accepts the two values through D-377's migration (applied in production
// 2026-11-15, 20261115131725).
export const NORTHSTAR_HAIR_NH5B = true;
export const NORTHSTAR_HAIR_NH5B_OPT_IN_KEY = "avatar_northstar_hair_nh5b";
export const NORTHSTAR_HAIRS_NH5B = Object.freeze({
  "nh5b-grey": Object.freeze({ file: "head-nh5b-grey-v1.webp", label: "Topknude · gråt" }),
  "nh5b-brown": Object.freeze({ file: "head-nh5b-brown-v1.webp", label: "Topknude · brunt" }),
});
// D-381: the nape locks (D-379 NH-5C, V2 excepted by D-380) in neutral grey and Northstar's brown, two more heads on the same shared base
// (the files are byte for byte D-380's bound WebP heads). Its two cards are SHOWN by default since the owner approved the try-out
// (D-381, NORTHSTAR_HAIR_NH5C = true), last under Hoved after the top knot. OFF (false): the cards are hidden, and only a browser that
// opts in shows them: localStorage avatar_northstar_hair_nh5c = "1" (or avatar.html?northstarnh5c=1; =0 removes it). A stored
// nape-lock head is drawn on every surface whatever the flag (Avatar, Hub, quiz). The database accepts the two values through D-381's
// migration (applied in production 2026-11-18, 20261118135103).
export const NORTHSTAR_HAIR_NH5C = true;
export const NORTHSTAR_HAIR_NH5C_OPT_IN_KEY = "avatar_northstar_hair_nh5c";
export const NORTHSTAR_HAIRS_NH5C = Object.freeze({
  "nh5c-grey": Object.freeze({ file: "head-nh5c-grey-v1.webp", label: "Nakkelokker · gråt" }),
  "nh5c-brown": Object.freeze({ file: "head-nh5c-brown-v1.webp", label: "Nakkelokker · brunt" }),
});
// D-386: HAIR-25 group 1 — six hairstyles approved by the owner 2026-11-24 in neutral grey and Northstar's brown, exactly as shown on the
// private assessment page; twelve more heads on the same shared base (lossless WebP of the approved head PNGs, bound by sha256 in
// tools/avatar/fixtures/northstar-hair-d386/approval-h25g1-v1.json). Their twelve cards are SHOWN by default since the production trial
// passed (D-386, NORTHSTAR_HAIR_H25G1 = true), last under Hoved after the nape locks, free like every other hairstyle. OFF (false): the
// cards are hidden, and only a browser that opts in shows them: localStorage avatar_northstar_hair_h25g1 = "1" (or
// avatar.html?northstarh25=1; =0 removes it). A stored group-1 head is drawn on every surface whatever the flag (Avatar, Hub, quiz). The
// database accepts the twelve values through D-386's migration (applied in production 2026-11-24, 20261124160706).
export const NORTHSTAR_HAIR_H25G1 = true;
export const NORTHSTAR_HAIR_H25G1_OPT_IN_KEY = "avatar_northstar_hair_h25g1";
export const NORTHSTAR_HAIRS_H25G1 = Object.freeze({
  "h25n2-grey": Object.freeze({ file: "head-h25n2-grey-v1.webp", label: "Page med pandehår · gråt" }),
  "h25n2-brown": Object.freeze({ file: "head-h25n2-brown-v1.webp", label: "Page med pandehår · brunt" }),
  "h25n3-grey": Object.freeze({ file: "head-h25n3-grey-v1.webp", label: "Bølget skulderhår · gråt" }),
  "h25n3-brown": Object.freeze({ file: "head-h25n3-brown-v1.webp", label: "Bølget skulderhår · brunt" }),
  "h25n6-grey": Object.freeze({ file: "head-h25n6-grey-v1.webp", label: "Lav hestehale · gråt" }),
  "h25n6-brown": Object.freeze({ file: "head-h25n6-brown-v1.webp", label: "Lav hestehale · brunt" }),
  "h25n7-grey": Object.freeze({ file: "head-h25n7-grey-v1.webp", label: "Stor afro · gråt" }),
  "h25n7-brown": Object.freeze({ file: "head-h25n7-brown-v1.webp", label: "Stor afro · brunt" }),
  "h25v2-grey": Object.freeze({ file: "head-h25v2-grey-v1.webp", label: "Tætte krøller · gråt" }),
  "h25v2-brown": Object.freeze({ file: "head-h25v2-brown-v1.webp", label: "Tætte krøller · brunt" }),
  "h25n5-grey": Object.freeze({ file: "head-h25n5-grey-v1.webp", label: "To fletninger · gråt" }),
  "h25n5-brown": Object.freeze({ file: "head-h25n5-brown-v1.webp", label: "To fletninger · brunt" }),
});
// D-387: HAIR-25 group 2 — three hairstyles approved by the owner 2026-11-25 in neutral grey and Northstar's brown, exactly as shown on
// the private assessment page (vurdering-v2.html); six more heads on the same shared base (lossless WebP of the approved head PNGs,
// bound by sha256 in tools/avatar/fixtures/northstar-hair-d387/approval-h25g2-v1.json). Their six cards are SHOWN by default since the
// production trial passed (D-387, NORTHSTAR_HAIR_H25G2 = true), last under Hoved after group 1, free like every other hairstyle. OFF
// (false): the cards are hidden, and only a browser that opts in shows them: localStorage avatar_northstar_hair_h25g2 = "1" (or
// avatar.html?northstarh25g2=1; =0 removes it). A stored group-2 head is drawn on every surface whatever the flag (Avatar, Hub, quiz).
// The database accepts the six values through D-387's migration (applied in production 2026-11-25, 20261125194022).
export const NORTHSTAR_HAIR_H25G2 = true;
export const NORTHSTAR_HAIR_H25G2_OPT_IN_KEY = "avatar_northstar_hair_h25g2";
export const NORTHSTAR_HAIRS_H25G2 = Object.freeze({
  "h25d1-grey": Object.freeze({ file: "head-h25d1-grey-v1.webp", label: "Korte krøller · gråt" }),
  "h25d1-brown": Object.freeze({ file: "head-h25d1-brown-v1.webp", label: "Korte krøller · brunt" }),
  "h25v1-grey": Object.freeze({ file: "head-h25v1-grey-v1.webp", label: "Glat sideskilning · gråt" }),
  "h25v1-brown": Object.freeze({ file: "head-h25v1-brown-v1.webp", label: "Glat sideskilning · brunt" }),
  "h25n9-grey": Object.freeze({ file: "head-h25n9-grey-v1.webp", label: "Langt glat hår · gråt" }),
  "h25n9-brown": Object.freeze({ file: "head-h25n9-brown-v1.webp", label: "Langt glat hår · brunt" }),
});
// D-388: HAIR-25 trial G4 — three hairstyles (V5H-2, D5-2, D4-1) approved by the owner 2026-11-26 in neutral grey and Northstar's brown,
// exactly as shown on the private G4 assessment page (vurdering.html); six more heads on the same shared base (lossless WebP of the
// approved head PNGs, bound by sha256 in tools/avatar/fixtures/northstar-hair-d388/approval-h25g4-v1.json). V5H is a separate private
// recipe variant of V5 (documented in the fixture). Their six cards are SHOWN by default since the production trial passed (D-388,
// NORTHSTAR_HAIR_H25G4 = true), last under Hoved after group 2, free like every other hairstyle. OFF (false): the cards are hidden, and
// only a browser that opts in shows them: localStorage avatar_northstar_hair_h25g4 = "1" (or avatar.html?northstarh25g4=1; =0 removes
// it). A stored G4 head is drawn on every surface whatever the flag (Avatar, Hub, quiz). The database accepts the six values through
// D-388's migration (applied in production 2026-11-30, 20261130080040).
export const NORTHSTAR_HAIR_H25G4 = true;
export const NORTHSTAR_HAIR_H25G4_OPT_IN_KEY = "avatar_northstar_hair_h25g4";
export const NORTHSTAR_HAIRS_H25G4 = Object.freeze({
  "h25v5-grey": Object.freeze({ file: "head-h25v5-grey-v1.webp", label: "Sidefletning · gråt" }),
  "h25v5-brown": Object.freeze({ file: "head-h25v5-brown-v1.webp", label: "Sidefletning · brunt" }),
  "h25d5-grey": Object.freeze({ file: "head-h25d5-grey-v1.webp", label: "Lange fletninger · gråt" }),
  "h25d5-brown": Object.freeze({ file: "head-h25d5-brown-v1.webp", label: "Lange fletninger · brunt" }),
  "h25d4-grey": Object.freeze({ file: "head-h25d4-grey-v1.webp", label: "Høj hestehale · gråt" }),
  "h25d4-brown": Object.freeze({ file: "head-h25d4-brown-v1.webp", label: "Høj hestehale · brunt" }),
});
// The item category (ITEM_CATEGORIES) the hairstyles are shown under.
export const NORTHSTAR_HAIR_ITEM_CATEGORY = "hoved";
// The flag, or this browser's explicit opt-in. Never throws.
export function isNorthstarHairOn() {
  if (NORTHSTAR_HAIR_CHOICE) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_HAIR_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// D-377: the top knot's cards — with the hair choice on, its flag or this browser's explicit opt-in. Never throws.
export function isNorthstarHairNh5bOn() {
  if (!isNorthstarHairOn()) return false;
  if (NORTHSTAR_HAIR_NH5B) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_HAIR_NH5B_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// D-381: the nape locks' cards — with the hair choice on, their flag or this browser's explicit opt-in. Never throws.
export function isNorthstarHairNh5cOn() {
  if (!isNorthstarHairOn()) return false;
  if (NORTHSTAR_HAIR_NH5C) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_HAIR_NH5C_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// D-386: group 1's cards — with the hair choice on, their flag or this browser's explicit opt-in. Never throws.
export function isNorthstarHairH25g1On() {
  if (!isNorthstarHairOn()) return false;
  if (NORTHSTAR_HAIR_H25G1) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_HAIR_H25G1_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// D-387: group 2's cards — with the hair choice on, their flag or this browser's explicit opt-in. Never throws.
export function isNorthstarHairH25g2On() {
  if (!isNorthstarHairOn()) return false;
  if (NORTHSTAR_HAIR_H25G2) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_HAIR_H25G2_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
// D-388: G4's cards — with the hair choice on, their flag or this browser's explicit opt-in. Never throws.
export function isNorthstarHairH25g4On() {
  if (!isNorthstarHairOn()) return false;
  if (NORTHSTAR_HAIR_H25G4) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(NORTHSTAR_HAIR_H25G4_OPT_IN_KEY) === "1"; } catch (_e) { return false; }
}
const _nsOwn = (o, h) => typeof h === "string" && Object.prototype.hasOwnProperty.call(o, h);
// A known hairstyle's entry (D-373's three, D-377's top knot, D-381's nape locks, D-386's group 1, D-387's group 2, then D-388's G4), or
// null.
const _nsHairEntry = (h) => (_nsOwn(NORTHSTAR_HAIRS, h) ? NORTHSTAR_HAIRS[h] : _nsOwn(NORTHSTAR_HAIRS_NH5B, h) ? NORTHSTAR_HAIRS_NH5B[h] : _nsOwn(NORTHSTAR_HAIRS_NH5C, h) ? NORTHSTAR_HAIRS_NH5C[h] : _nsOwn(NORTHSTAR_HAIRS_H25G1, h) ? NORTHSTAR_HAIRS_H25G1[h] : _nsOwn(NORTHSTAR_HAIRS_H25G2, h) ? NORTHSTAR_HAIRS_H25G2[h] : _nsOwn(NORTHSTAR_HAIRS_H25G4, h) ? NORTHSTAR_HAIRS_H25G4[h] : null);
const _nsIsHair = (h) => _nsHairEntry(h) !== null;
// The hairstyles the wardrobe offers now: D-373's three, the top knot while its cards are on, the nape locks while theirs are,
// D-386's group 1 while theirs are, D-387's group 2 while theirs are, and D-388's G4 (last) while theirs are.
export function northstarSelectableHairs() {
  const nh5b = isNorthstarHairNh5bOn(), nh5c = isNorthstarHairNh5cOn(), g1 = isNorthstarHairH25g1On(), g2 = isNorthstarHairH25g2On(), g4 = isNorthstarHairH25g4On();
  if (!nh5b && !nh5c && !g1 && !g2 && !g4) return NORTHSTAR_HAIRS;
  return Object.freeze({ ...NORTHSTAR_HAIRS, ...(nh5b ? NORTHSTAR_HAIRS_NH5B : {}), ...(nh5c ? NORTHSTAR_HAIRS_NH5C : {}), ...(g1 ? NORTHSTAR_HAIRS_H25G1 : {}), ...(g2 ? NORTHSTAR_HAIRS_H25G2 : {}), ...(g4 ? NORTHSTAR_HAIRS_H25G4 : {}) });
}
// The hairstyle the named account has explicitly chosen, or null (also while the hair choice is off).
function _nsChosenHair() {
  return isNorthstarHairOn() && _nsAccount && _nsIsHair(_nsAccount.hair) ? _nsAccount.hair : null;
}
// The hairstyle the figure wears now: the chosen one, else the standard hair; null while the hair choice is off.
export function northstarHairNow() {
  if (!isNorthstarHairOn()) return null;
  return _nsChosenHair() || NORTHSTAR_HAIR_DEFAULT;
}
// The head layer of a hairstyle; today's head for anything else.
export function northstarHeadSrc(hair) {
  return _nsIsHair(hair) ? NORTHSTAR_HAIR_BASE_PATH + "/" + _nsHairEntry(hair).file : _nsSrc(NORTHSTAR_FIGURE.head);
}
// Puts a hairstyle on: the outfit worn now (on today's avatar, the start outfit) stays, saved as the three parts with the hairstyle.
// Null while the hair choice is off, for an unknown hairstyle, or for the top knot, the nape locks, group 1, group 2 or G4 while their
// cards are off (D-377, D-381, D-386, D-387, D-388).
export function northstarFitHair(hair) {
  if (!isNorthstarHairOn() || !_nsOwn(northstarSelectableHairs(), hair)) return null;
  const o = northstarOutfitNow() || NORTHSTAR_OUTFITS[NORTHSTAR_START_OUTFIT];
  return Object.freeze({ top: o.top, bottom: o.bottom, shoes: o.shoes, hair, choice: Object.freeze({ outfit: NORTHSTAR_FREE, top: o.top, pants: o.bottom, shoes: o.shoes, hair }) });
}
// A plan with the head of a hairstyle in place of today's head (the plan itself when the hair choice is off).
function _nsWithHair(plan, hair) {
  if (!plan || !hair) return plan;
  const today = _nsSrc(NORTHSTAR_FIGURE.head), head = northstarHeadSrc(hair);
  return plan.map((s) => (s.op === "draw" && s.src === today ? { ...s, src: head } : s));
}
// The layers of one part, for its picture in the wardrobe.
export function northstarPieceLayers(item) {
  const it = typeof item === "string" && Object.prototype.hasOwnProperty.call(NORTHSTAR_ITEMS, item) ? NORTHSTAR_ITEMS[item] : null;
  return it ? it.layers.map((l) => NORTHSTAR_BASE_PATH + "/" + item + "-" + l + "-v" + (it.layerRev || 1) + ".webp") : [];
}
// What mountC2Avatar shows on the Northstar path, or null for today's path: the flag/opt-in is off,
// the surface is not one of NORTHSTAR_SURFACES, no valid K outfit is stored, or an equipped cosmetic
// sits in a slot the figure does not support. Supported cosmetics keep their src and C2 z.
// A supported cosmetic as a Northstar layer (its src and C2 z). D-390: with the new drawings on, a back item that has one also carries
// art = { id, layer, legacy, reserve } — the render tries the new layer, then the old picture placed (reserve), then leaves only it out.
// D-398: the same for the three auras with a new drawing (while the aura drawings are on).
function _nsCosmetic(c) {
  const out = { src: c.src, z: C2_LAYER_Z[c.slot] ?? c.z, isBase: false, inline: false, marker: "northstar-cosmetic" };
  const art = c.slot === "back" && isNorthstarBackArtOn() ? northstarItemArtForSrc(c.src)
    : c.slot === "aura" && isNorthstarAuraArtOn() ? northstarAuraArtForSrc(c.src) : null;   // D-398: the three auras, same chain
  if (art) out.art = art;
  return out;
}
// D-397: an equipped face item the figure can draw now — { art, fringe } — or null (then the whole avatar keeps today's path, as before):
// the new face drawings are on, the cosmetic's old picture is one of the four, its slot matches, and the hairstyle has an approved fringe
// layer (or a bare forehead).
function _nsFaceItem(c, hair) {
  if (!isNorthstarFaceArtOn() || NORTHSTAR_FACE_SLOTS.indexOf(c.slot) === -1) return null;
  const art = northstarFaceArtForSrc(c.src), fringe = northstarHairFrontSrc(hair);
  if (!art || art.slot !== c.slot || fringe === null) return null;
  return { art, fringe };
}
// D-397: the plan with the face items drawn after the head (face before eyes), each with the fringe on top of it only (atop), and the key
// suffix that names them. faces: [{ art, fringe }].
function _nsWithFace(plan, faces) {
  if (!plan || !faces.length) return { plan, key: "", ids: [] };
  const sorted = faces.slice().sort((a, b) => NORTHSTAR_FACE_SLOTS.indexOf(a.art.slot) - NORTHSTAR_FACE_SLOTS.indexOf(b.art.slot) || (a.art.id < b.art.id ? -1 : 1));
  const steps = sorted.map((f) => ({ op: "draw", src: f.art.layer, atop: f.fringe || null, item: f.art.id }));
  const headAt = plan.findIndex((s) => s.op === "draw" && !s.figure && (s.src.indexOf(NORTHSTAR_HAIR_BASE_PATH + "/") === 0 || s.src === _nsSrc(NORTHSTAR_FIGURE.head)));
  if (headAt === -1) return { plan: null, key: "", ids: [] };
  const ids = sorted.map((f) => f.art.id);
  return { plan: [...plan.slice(0, headAt + 1), ...steps, ...plan.slice(headAt + 1)], key: "+face:" + ids.join(","), ids };
}
// The cosmetics of one render split into the Northstar layers (aura/back), the face items drawn into the figure, or null when an equipped
// item cannot be drawn on the new figure.
function _nsSplitCosmetics(cosmetics, hair) {
  const out = [], faces = [];
  for (const c of Array.isArray(cosmetics) ? cosmetics : []) {
    if (!c || !c.src || typeof c.z !== "number") continue;   // renders on no path → ignored, as on R2
    if (NORTHSTAR_SUPPORTED_COSMETIC_SLOTS.indexOf(c.slot) !== -1) { out.push(_nsCosmetic(c)); continue; }
    const f = _nsFaceItem(c, hair);
    if (!f) return null;
    faces.push(f);
  }
  return { out, faces };
}
// The render with the face items (D-397): plan and key with them, and the plan and key without them, which the render falls back to when
// a face file fails to load (only the face items are then left out; faceItems names them).
function _nsRender(base, baseKey, plan, hair, split) {
  const f = _nsWithFace(plan, split.faces);
  if (!f.plan) return null;
  return { ...base, key: baseKey + f.key, plan: f.plan, cosmetics: split.out, faceItems: f.ids, keyWithoutFace: baseKey, planWithoutFace: plan };
}
export function northstarRenderFor(surface, cosmetics) {
  if (!isNorthstarWardrobeOn()) return null;
  if (_nsAccount === undefined && _nsStorage(NORTHSTAR_OPT_IN_KEY) !== "1") return null;   // D-357: no account named → a browser's choice still needs its opt-in
  if (NORTHSTAR_SURFACES.indexOf(surface) === -1) return null;
  const hair = northstarHairNow(), hairKey = hair ? "+hair:" + hair : "";   // D-373: the hairstyle's head, and a figure key that names it
  const free = _nsFree();
  if (free) {
    const plan = _nsWithHair(northstarPlanFor(free), hair);
    if (!plan) return null;
    const split = _nsSplitCosmetics(cosmetics, hair);
    if (!split) return null;
    return _nsRender({ outfit: NORTHSTAR_FREE, tee: null, pants: null, shoe: null, sweater: null, hair }, NORTHSTAR_FREE + "+" + free.top + "+" + free.bottom + "+" + free.shoes + hairKey, plan, hair, split);
  }
  const outfitKey = northstarSelectedOutfit(), base = northstarOutfitFor(outfitKey, northstarSelectedTee(), northstarSelectedPants(), northstarSelectedShoe());
  const outfit = northstarOutfitFor(outfitKey, northstarSelectedTee(), northstarSelectedPants(), northstarSelectedShoe(), northstarSelectedSweater());
  const plan = outfit ? _nsWithHair(northstarPlanFor(outfit), hair) : null;
  if (!plan) return null;
  // the figure cache is keyed by what is drawn: "K01", "K01+TP-TEA-CRM" with an allowed print tee, "K01+TP-TEA-CRM+TS-NAV" or
  // "K01+TS-NAV" with allowed trousers, "K01+TS-NAV+SV1-V5-CHALK" or "K04+SV1-V5-CHARCOAL" with an allowed shoe
  // a sweater replaces whatever top the tee choice gave, so a replaced tee is not named (the key names what is drawn)
  const sweater = outfit.top !== base.top ? northstarSelectedSweater() : null, tee = !sweater && base.top !== NORTHSTAR_OUTFITS[outfitKey].top ? northstarSelectedTee() : null;
  const pants = base.bottom !== NORTHSTAR_OUTFITS[outfitKey].bottom ? northstarSelectedPants() : null, shoe = base.shoes !== NORTHSTAR_OUTFITS[outfitKey].shoes ? northstarSelectedShoe() : null;
  const key = outfitKey + (tee ? "+" + tee : "") + (pants ? "+" + pants : "") + (shoe ? "+" + shoe : "") + (sweater ? "+" + sweater : "") + hairKey;
  const split = _nsSplitCosmetics(cosmetics, hair);
  if (!split) return null;
  return _nsRender({ outfit: outfitKey, tee, pants, shoe, sweater, hair }, key, plan, hair, split);
}
