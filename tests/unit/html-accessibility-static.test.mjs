// T13 — static accessibility checks of the markup of every page that is deployed (RUNTIME_HTML).
// ---------------------------------------------------------------------------------------------
// WHAT IS CHECKED (in the HTML files as shipped, before any JavaScript runs):
//   • <html lang="da">, a non-empty <title>                                   (WCAG 3.1.1, 2.4.2)
//   • a viewport meta that does not block zooming                              (1.4.4, 1.4.10)
//   • every visible button and link has an accessible name                     (4.1.2, 2.4.4)
//   • every <img> has an alt attribute (alt="" is allowed for decoration)      (1.1.1)
//   • every form field has a label, aria-label or aria-labelledby —
//     a placeholder alone does NOT count: it disappears while typing           (1.3.1, 3.3.2)
//   • every dialog has an accessible name                                      (4.1.2)
//   • no positive tabindex (it breaks the natural keyboard order)              (2.4.3)
//   • a <main> landmark — recorded as a baseline, see KNOWN_NO_MAIN            (best practice, 2.4.1)
// Elements hidden from everyone (`hidden`, `aria-hidden="true"`, inline `display:none`) are skipped.
//
// WHAT IS NOT CHECKED. Everything JavaScript builds at runtime (the quiz, the shop, the teacher
// tables, toasts), focus visibility, keyboard traps, reading order, colour contrast (see
// theme-contrast.test.mjs) and how a screen reader actually announces anything. Passing this test
// is NOT evidence that a page is accessible; manual testing with keyboard and screen reader is
// still required.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { RUNTIME_HTML } from "../../tools/cloudflare-build-static.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<style\b[\s\S]*?<\/style>/gi, "");
function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
}
const hasBool = (tag, name) => new RegExp(`\\s${name}(\\s|=|>|/)`, "i").test(tag);
const textOf = (html) => html.replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, "x").trim();
const hiddenFromAll = (tag) => hasBool(tag, "hidden") || attr(tag, "aria-hidden") === "true" || /display\s*:\s*none/i.test(attr(tag, "style") ?? "");
const named = (tag) => Boolean((attr(tag, "aria-label") ?? "").trim() || (attr(tag, "aria-labelledby") ?? "").trim() || (attr(tag, "title") ?? "").trim());
const imgWithAlt = (html) => /<img\b[^>]*\salt\s*=\s*["'][^"']*\S[^"']*["']/i.test(html);
const ident = (tag, fallback) => attr(tag, "id") ?? attr(tag, "name") ?? attr(tag, "class") ?? fallback;

export function findings(raw) {
  const h = strip(raw);
  const f = [];
  const htmlTag = h.match(/<html\b[^>]*>/i)?.[0] ?? "";
  if (attr(htmlTag, "lang") !== "da") f.push("lang");
  if (!/<title>[^<]*\S[^<]*<\/title>/i.test(h)) f.push("title");
  const vp = h.match(/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/i)?.[0];
  if (!vp) f.push("viewport");
  else if (/user-scalable\s*=\s*(no|0)\b|maximum-scale\s*=\s*1(\.0+)?\b/i.test(attr(vp, "content") ?? "")) f.push("viewport-blocks-zoom");
  for (const m of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const tag = `<button${m[1]}>`;
    if (!hiddenFromAll(tag) && !textOf(m[2]) && !named(tag) && !imgWithAlt(m[2])) f.push(`button-name:${ident(tag, "?")}`);
  }
  for (const m of h.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const tag = `<a${m[1]}>`;
    if (!hiddenFromAll(tag) && !textOf(m[2]) && !named(tag) && !imgWithAlt(m[2])) f.push(`link-name:${attr(tag, "href") ?? "?"}`);
  }
  for (const m of h.matchAll(/<img\b[^>]*>/gi)) if (attr(m[0], "alt") === null) f.push(`img-alt:${ident(m[0], attr(m[0], "src") ?? "?")}`);
  for (const m of h.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
    const tag = m[0];
    const type = (attr(tag, "type") ?? "").toLowerCase();
    if (["hidden", "submit", "button", "reset", "image"].includes(type) || hiddenFromAll(tag)) continue;
    const id = attr(tag, "id");
    const forLabel = id !== null && new RegExp(`<label\\b[^>]*\\sfor\\s*=\\s*["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i").test(h);
    const before = h.slice(0, m.index);
    const wrapped = before.lastIndexOf("<label") > before.lastIndexOf("</label>");
    if (!named(tag) && !forLabel && !wrapped) f.push(`field-label:${ident(tag, type || m[1])}`);
  }
  for (const m of h.matchAll(/<dialog\b[^>]*>|<[a-z][a-z0-9-]*\b[^>]*\srole\s*=\s*["'](?:alert)?dialog["'][^>]*>/gi)) {
    if (!named(m[0])) f.push(`dialog-name:${ident(m[0], "?")}`);
  }
  for (const m of h.matchAll(/<[a-z][a-z0-9-]*\b[^>]*\stabindex\s*=\s*["']?([0-9]+)/gi)) if (Number(m[1]) > 0) f.push(`tabindex-positive:${m[1]}`);
  if (!/<main\b/i.test(h)) f.push("main");
  return f;
}

// Baseline 2026-12-13 (main c153deab): pages that ship without a <main> landmark. Adding one changes
// the page structure, so it is left to a separate, deliberate change. The list must stay exact:
// a new page without <main> fails, and a page that gains one must be removed from the list.
const KNOWN_NO_MAIN = [
  "achievements.html", "admin.html", "avatar.html", "docs.html", "hub.html", "index.html", "leaderboard.html",
  "spil.html", "stabel.html", "husk.html", "naal.html", "kloeft.html", "hop.html", "brud.html", "slope.html",
  "reset-password.html", "shop.html", "student-detail.html", "teacher.html", "themes.html",
];

const PAGES = RUNTIME_HTML.map((p) => ({ page: p, f: findings(readFileSync(join(REPO, p), "utf8")) }));

test("every deployed page is checked", () => {
  assert.equal(PAGES.length, RUNTIME_HTML.length);
  assert.ok(PAGES.length >= 31);
});

test("no deployed page has a static accessibility finding", () => {
  const bad = PAGES.flatMap(({ page, f }) => f.filter((x) => x !== "main").map((x) => `${page}: ${x}`));
  assert.deepEqual(bad, []);
});

test("<main> landmark: only the recorded baseline lacks it", () => {
  const now = PAGES.filter(({ f }) => f.includes("main")).map(({ page }) => page);
  assert.deepEqual(now.filter((p) => !KNOWN_NO_MAIN.includes(p)), [], "a new page without <main>");
  assert.deepEqual(KNOWN_NO_MAIN.filter((p) => !now.includes(p)), [], "these pages have <main> now — remove them from KNOWN_NO_MAIN");
});

test("the checker itself catches each kind of finding and accepts the valid forms", () => {
  const bad = `<!doctype html><html><head><meta name="viewport" content="width=device-width, maximum-scale=1"></head><body>
    <button></button><a href="/x"></a><img src="a.png"><input id="e" placeholder="E-mail">
    <div role="dialog"></div><span tabindex="2">x</span></body></html>`;
  assert.deepEqual(findings(bad).map((x) => x.split(":")[0]).sort(),
    ["button-name", "dialog-name", "field-label", "img-alt", "lang", "link-name", "main", "tabindex-positive", "title", "viewport-blocks-zoom"]);
  const good = `<!doctype html><html lang="da"><head><title>T</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body><main><button aria-label="Luk"></button><button style="display:none"></button><a href="/x">Videre</a>
    <img src="a.png" alt=""><label for="e">E-mail</label><input id="e"><label>Navn <input name="n"></label>
    <input aria-label="Søg"><dialog aria-labelledby="t"></dialog><span tabindex="0">x</span></main></body></html>`;
  assert.deepEqual(findings(good), []);
});
