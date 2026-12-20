// T34 / M26 — WCAG 2.2 AA contrast of the colour tokens in css/theme.css, for all ten themes.
// ---------------------------------------------------------------------------------------------
// WHAT IS CHECKED. Only the foreground/background pairs the app actually paints, each with the
// threshold of its WCAG criterion — not one universal number:
//   • TEXT  (1.4.3, 4.5:1): normal-size text. None of the pairs below is large text (≥ 24 px, or
//            ≥ 18.66 px bold) everywhere it is used, so the 3:1 large-text limit is not applied.
//   • UI    (1.4.11, 3:1): graphical objects that carry meaning (the XP bar fill against its track,
//            the "equipped" ring against the item card).
// Disabled and purely decorative colours (--text-faint for disabled controls, rarity glows) are
// exempt under WCAG and deliberately not listed.
//
// WHAT IS NOT CHECKED. Colours hard-coded outside theme.css, the landing/login/forside palettes
// (they are not themed), focus outlines (browser default on most controls), and anything that is
// only known after rendering (opacity, gradients, images behind text). Passing this test is NOT
// evidence that the app is accessible; it is a regression guard for the theme tokens.
//
// KNOWN_BELOW lists the pairs that fall short TODAY (baseline measured on main c153deab,
// 2026-12-13). The test fails if a pair that is not listed falls short (a regression) AND if a
// listed pair now passes (the list must be shortened, so it never claims more debt than exists).
// Changing the colours themselves is a design decision for the owner, not part of this test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(join(HERE, "..", "..", "css", "theme.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const THEMES = ["default", "ice", "inferno", "void", "forest", "sakura", "aurora", "pearl", "meadow", "rose-gold"];

// theme name → { token: raw value }, following theme.css's own rule: every theme block overrides
// only what it changes and inherits the rest from :root / [data-theme="default"].
const blocks = {};
for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const names = [...m[1].matchAll(/\[data-theme="([a-z-]+)"\]/g)].map((x) => x[1]);
  if (/:root\b/.test(m[1])) names.push("default");
  for (const n of new Set(names)) {
    blocks[n] ??= {};
    for (const d of m[2].matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) blocks[n][d[1]] = d[2].trim();
  }
}

function resolve(theme, token, depth = 0) {
  if (depth > 8) throw new Error(`var() cycle at --${token} in ${theme}`);
  const raw = blocks[theme]?.[token] ?? blocks.default?.[token];
  if (raw === undefined) throw new Error(`--${token} is not defined for theme ${theme}`);
  const ref = raw.match(/^var\(--([a-z0-9-]+)\)$/);
  return ref ? resolve(theme, ref[1], depth + 1) : raw;
}

function rgb(value, where) {
  const m = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) throw new Error(`${where}: "${value}" is not an opaque hex colour; contrast cannot be computed statically`);
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

// WCAG 2.x relative luminance and contrast ratio.
const channel = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5, UI = 3;
// [foreground, background, threshold, where it is painted]
const PAIRS = [
  ["text-main", "bg-main", TEXT, "body text"],
  ["text-main", "bg-panel", TEXT, "panel text"],
  ["text-main", "bg-card", TEXT, "item/shop card text"],
  ["text-main", "btn-bg-hover", TEXT, "answer option, hovered (index.html #options button)"],
  ["text-dim", "bg-main", TEXT, "secondary text"],
  ["text-dim", "bg-panel", TEXT, "secondary text in panels"],
  ["text-dim", "btn-bg", TEXT, "answer option / button label (index.html #options button, .back-btn)"],
  ["text-label", "bg-main", TEXT, "section headers"],
  ["text-label", "bg-panel", TEXT, "panel titles"],
  ["text-muted", "bg-main", TEXT, "sub-labels"],
  ["text-muted", "bg-panel", TEXT, "slot names, sub-labels in panels"],
  ["link", "bg-main", TEXT, "navigation links"],
  ["link", "bg-panel", TEXT, "links in panels"],
  ["link-hover", "bg-main", TEXT, "navigation links, hovered"],
  ["success-text", "bg-panel", TEXT, "success / equipped labels"],
  ["error-bright", "bg-panel", TEXT, "error text"],
  ["info-text", "bg-panel", TEXT, "info / secondary action labels"],
  ["coin", "bg-panel", TEXT, "coin display"],
  ["toast-success-text", "toast-success-bg", TEXT, ".dsj-toast--success"],
  ["toast-error-text", "toast-error-bg", TEXT, ".dsj-toast--error"],
  ["toast-info-text", "toast-info-bg", TEXT, ".dsj-toast--info"],
  ["toast-uncommon-text", "toast-uncommon-bg", TEXT, ".dsj-toast--uncommon"],
  ["toast-rare-text", "toast-rare-bg", TEXT, ".dsj-toast--rare"],
  ["toast-legendary-text", "toast-legendary-bg", TEXT, ".dsj-toast--legendary"],
  ["unequip-text", "unequip-bg", TEXT, "avatar.html unequip button (12 px bold)"],
  ["avatar-cta-text", "avatar-cta-bg", TEXT, "shop.html avatar button"],
  ["avatar-cta-text-hover", "avatar-cta-bg-hover", TEXT, "shop.html avatar button, hovered"],
  ["logout-text", "logout-bg", TEXT, "hub.html logout button"],
  ["logout-text-hover", "logout-bg-hover", TEXT, "hub.html logout button, hovered"],
  ["synergy-text", "synergy-bg", TEXT, "avatar.html synergy badge"],
  ["success", "xp-track", UI, "XP bar fill against its track"],
  ["border-equipped", "bg-card", UI, "equipped ring on an item card"],
];

// Baseline 2026-12-13 (main c153deab). theme:foreground/background
const KNOWN_BELOW = [
  "default:text-label/bg-main" /* 3.53 */, "default:text-label/bg-panel" /* 3.21 */, "default:text-muted/bg-main" /* 2.65 */, "default:text-muted/bg-panel" /* 2.41 */,
  "ice:text-label/bg-main" /* 4.04 */, "ice:text-label/bg-panel" /* 3.65 */, "ice:text-muted/bg-main" /* 2.46 */, "ice:text-muted/bg-panel" /* 2.22 */,
  "inferno:text-label/bg-main" /* 4.30 */, "inferno:text-label/bg-panel" /* 3.95 */, "inferno:text-muted/bg-main" /* 3.12 */, "inferno:text-muted/bg-panel" /* 2.87 */, "inferno:logout-text/logout-bg" /* 4.36 */,
  "void:text-label/bg-main" /* 3.93 */, "void:text-label/bg-panel" /* 3.81 */, "void:text-muted/bg-main" /* 3.04 */, "void:text-muted/bg-panel" /* 2.94 */, "void:logout-text/logout-bg" /* 2.97 */,
  "forest:text-label/bg-main" /* 3.68 */, "forest:text-label/bg-panel" /* 3.39 */, "forest:text-muted/bg-main" /* 2.21 */, "forest:text-muted/bg-panel" /* 2.04 */,
  "sakura:text-label/bg-main" /* 3.81 */, "sakura:text-label/bg-panel" /* 3.55 */, "sakura:text-muted/bg-main" /* 2.02 */, "sakura:text-muted/bg-panel" /* 1.88 */, "sakura:logout-text/logout-bg" /* 3.79 */,
  "aurora:text-label/bg-main" /* 3.63 */, "aurora:text-label/bg-panel" /* 3.39 */, "aurora:text-muted/bg-main" /* 2.19 */, "aurora:text-muted/bg-panel" /* 2.04 */, "aurora:logout-text/logout-bg" /* 3.55 */,
  "pearl:logout-text/logout-bg" /* 3.39 */, "pearl:success/xp-track" /* 2.50 */, "pearl:border-equipped/bg-card" /* 2.34 */,
  "meadow:text-label/bg-panel" /* 4.18 */, "meadow:text-muted/bg-main" /* 3.22 */, "meadow:text-muted/bg-panel" /* 2.84 */, "meadow:error-bright/bg-panel" /* 4.49 */,
  "rose-gold:text-muted/bg-main" /* 2.72 */, "rose-gold:text-muted/bg-panel" /* 2.56 */, "rose-gold:logout-text/logout-bg" /* 3.97 */,
];

function measure() {
  const rows = [];
  for (const theme of THEMES) for (const [fg, bg, min, where] of PAIRS) {
    const ratio = contrast(rgb(resolve(theme, fg), `${theme} --${fg}`), rgb(resolve(theme, bg), `${theme} --${bg}`));
    rows.push({ key: `${theme}:${fg}/${bg}`, ratio, min, where });
  }
  return rows;
}

test("theme.css defines exactly the ten known themes", () => {
  assert.deepEqual(Object.keys(blocks).sort(), [...THEMES].sort());
});

test("the contrast formula matches WCAG's reference values", () => {
  assert.equal(contrast([0, 0, 0], [255, 255, 255]).toFixed(2), "21.00");
  assert.equal(contrast([255, 255, 255], [255, 255, 255]).toFixed(2), "1.00");
  assert.equal(contrast([0x76, 0x76, 0x76], [255, 255, 255]).toFixed(2), "4.54"); // #767676: smallest grey passing 4.5:1 on white
});

test("every listed pair resolves to an opaque colour in every theme", () => {
  assert.equal(measure().length, THEMES.length * PAIRS.length);
});

test("no theme pair falls below its WCAG 2.2 AA threshold, except the recorded baseline", () => {
  const below = measure().filter((r) => r.ratio < r.min);
  const now = below.map((r) => r.key);
  const regressions = below.filter((r) => !KNOWN_BELOW.includes(r.key));
  const fixed = KNOWN_BELOW.filter((k) => !now.includes(k));
  assert.deepEqual(regressions.map((r) => `${r.key} ${r.ratio.toFixed(2)}:1 < ${r.min}:1 (${r.where})`), [],
    "new contrast failures — fix the colour or, if the owner accepts it, record it in KNOWN_BELOW");
  assert.deepEqual(fixed, [], "these pairs pass now — remove them from KNOWN_BELOW");
});
