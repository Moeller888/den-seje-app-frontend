// Natural navigation between the ordinary quiz and Lærligvers (owner GO 2026-12-02): a permanent "Tilbage til Lærlig"
// link in the host, and a "Lærligvers" button in the pupil's Hub behind a DEFAULT-OFF frontend flag.
// What this proves: the flag is off, nothing is shown or wired while it is off, the host's back link appears exactly when
// a (validated) return URL is configured, and the Hub only wires the button for pupils. What it does NOT prove: that the
// host is published (it is not), or access control — a hidden button is none; the server is (see the module's header).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ENABLE_LAERLIGVERSE_ENTRY, LAERLIGVERSE_PATH, isLaerligverseEntryEnabled, mountLaerligverseEntry } from "../../js/laerligverse-entry.js";
import { applyReturnLink } from "../../laerligverse/host/host-core.js";
import { flagSnapshot } from "../../js/flags.js";
import { RUNTIME_HTML, ROOT_FILES, ASSET_DIRS } from "../../tools/cloudflare-build-static.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const fakeButton = () => ({ style: { display: "none" }, onclick: null });
const fakeDoc = (btn) => ({ getElementById: (id) => (id === "laerligverseBtn" ? btn : null) });

test("the flag is OFF by default, with no browser override, and the snapshot says so", () => {
  assert.equal(ENABLE_LAERLIGVERSE_ENTRY, false);
  assert.equal(isLaerligverseEntryEnabled(), false);
  assert.deepEqual(flagSnapshot().laerligverse_entry, { default_on: false, active: false });
  const src = read("js/laerligverse-entry.js");
  assert.doesNotMatch(src, /localStorage|sessionStorage|location\.search|URLSearchParams/, "no override path");
});

test("flag off: the Hub button stays hidden and unwired", () => {
  const btn = fakeButton();
  assert.equal(mountLaerligverseEntry(fakeDoc(btn)), false);
  assert.deepEqual(btn, fakeButton());
});

test("flag on (test only): the button is shown and leads to the SAME-ORIGIN path, nothing else", () => {
  const btn = fakeButton();
  const went = [];
  assert.equal(mountLaerligverseEntry(fakeDoc(btn), { enabled: true, navigate: (p) => went.push(p) }), true);
  assert.equal(btn.style.display, "");
  btn.onclick();
  assert.deepEqual(went, ["/laerligverse/"]);
  assert.equal(LAERLIGVERSE_PATH, "/laerligverse/");
  assert.match(LAERLIGVERSE_PATH, /^\/[a-z]+\/$/, "a path on this origin, never another origin");
});

test("fail-soft: no document, no button or a throwing document changes nothing", () => {
  assert.equal(mountLaerligverseEntry(null, { enabled: true }), false);
  assert.equal(mountLaerligverseEntry(fakeDoc(null), { enabled: true }), false);
  assert.equal(mountLaerligverseEntry({ getElementById() { throw new Error("x"); } }, { enabled: true }), false);
});

test("the Hub: the button is in the menu, hidden in the markup, and wired only for pupils, fail-soft", () => {
  const hub = read("hub.html");
  assert.match(hub, /<button id="laerligverseBtn" style="display:none">🗄️ Lærligvers<\/button>/);
  assert.match(hub, /import \{ mountLaerligverseEntry \} from "\.\/js\/laerligverse-entry\.js";/);
  assert.match(hub, /if \(\(profileResult\.data\?\.role \?\? null\) === "student"\) \{\n\s+try \{ mountLaerligverseEntry\(document\); \} catch \(_e\) \{/);
  assert.equal(hub.split("laerligverseBtn").length - 1, 1, "only the markup names the button; the module wires it");
});

test("the host: 'Tilbage til Lærlig' is in the header, hidden until a return URL is configured", () => {
  const html = read("laerligverse/host/index.html");
  assert.match(html, /<header class="lv-head">[\s\S]*<a id="lv-back" class="lv-button-link" href="#" hidden>Tilbage til Lærlig<\/a>\s*<\/header>/);
  const app = read("laerligverse/host/host-app.js");
  assert.match(app, /applyReturnLink\(\/\*\* @type \{HTMLAnchorElement\} \*\/ \(\$\("lv-back"\)\), config\?\.returnUrl\);/);
  // readConfig validates returnUrl BEFORE it can reach the link: http(s) and an allowed origin only.
  assert.match(app, /if \(c\.returnUrl !== undefined && c\.returnUrl !== null\) \{[\s\S]*assertOrigin\(u\.origin\);[\s\S]*u\.protocol !== "https:" && u\.protocol !== "http:"/);
});

test("applyReturnLink: shown with a URL, hidden without, never with a non-string", () => {
  const el = { hidden: true, href: "#" };
  assert.equal(applyReturnLink(el, "https://xn--lrlig-sra.dk/hub.html"), true);
  assert.deepEqual(el, { hidden: false, href: "https://xn--lrlig-sra.dk/hub.html" });
  for (const v of [undefined, null, "", 42, {}]) {
    const e = { hidden: false, href: "x" };
    assert.equal(applyReturnLink(e, v), false, JSON.stringify(v));
    assert.equal(e.hidden, true);
  }
  assert.equal(applyReturnLink(null, "https://x.test/"), false);
});

test("the host is still NOT published: laerligverse/ is not in the deploy allowlist; the new module is (it is Hub code)", () => {
  const all = [...RUNTIME_HTML, ...ROOT_FILES, ...ASSET_DIRS.map((d) => d.dir)].map((p) => String(p).replace(/\\/g, "/"));
  assert.ok(!all.some((p) => p.startsWith("laerligverse")), "the host is not deployed");
  const js = ASSET_DIRS.find((d) => d.dir === "js");
  assert.ok(js && js.extensions.includes(".js"), "js/*.js (and with it js/laerligverse-entry.js, which hub.html imports) ships with the Hub");
});
