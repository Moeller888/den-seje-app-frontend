// Social Profiles (D-392), client side: the contract module re-checks every field before it reaches the DOM, the
// leaderboard markup is unchanged when the feature is off, and the switch is off by default. Obeys D-391.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  normalizeAvatarDescriptor, normalizeSocialProfile, normalizeSocialCards, rendererIdentity, rendererCosmetics,
  isProfileRef, SOCIAL_PROFILE_CONTRACT,
} from "../../js/social-profiles/contract.js";
import { ENABLE_SOCIAL_PROFILES, isSocialProfilesEnabled } from "../../js/social-profiles/config.js";
import { socialNameHtml, loadSocialCards } from "../../js/social-profiles/leaderboard.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000a2";
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const goodAvatar = {
  v: "avatar/1",
  identity: { body_type: "neutral", skin_tone: "dark", hairstyle: "afro", hair_color: "red",
    northstar: { outfit: "FRI", top: "top-tee-hip-blue", pants: "bottom-skirt-sand", shoes: "shoes-sneakers-beige", hair: "h25d4-grey" } },
  cosmetics: [{ slot: "back", item_id: "cape-ok", image_url: "/assets/avatar-northstar-cape/nattekappe-back-v1.png" }],
};
const goodProfile = {
  contract: "social-profile/1", profile_ref: A, is_self: false, display_name: "navn-a1", avatar: goodAvatar,
  xp: 450, level: 5, prestige_score: 90, class_rank: 1, longest_streak: 12,
  title: { id: "rare", name: "Opdageren", rarity: "rare" },
  achievements: [{ id: "first_correct", label: "Første rigtige", description: "Svar rigtigt én gang", icon: "★" }],
};

test("the feature is off by default and has no browser override", () => {
  assert.equal(ENABLE_SOCIAL_PROFILES, false);
  assert.equal(isSocialProfilesEnabled(), false);
  const src = readFileSync(join(ROOT, "js", "social-profiles", "config.js"), "utf8");
  assert.ok(!/localStorage|sessionStorage|location|cookie/.test(src.replace(/\/\/[^\n]*/g, "")), "no override channel");
});

test("a valid profile is kept, field by field, and only the contract's fields exist", () => {
  const p = normalizeSocialProfile(goodProfile);
  assert.deepEqual(Object.keys(p).sort(), ["achievements", "avatar", "classRank", "displayName", "isSelf", "level",
    "longestStreak", "prestigeScore", "profileRef", "title", "xp"]);
  assert.equal(p.displayName, "navn-a1");
  assert.equal(p.level, 5);
  assert.deepEqual(p.title, { id: "rare", name: "Opdageren", rarity: "rare" });
  assert.deepEqual(p.achievements, goodProfile.achievements);
  assert.deepEqual(p.avatar.identity, goodAvatar.identity);
});

test("unknown and forbidden fields from a manipulated reply never survive (mass assignment, free text)", () => {
  const p = normalizeSocialProfile({ ...goodProfile, bio: "Skriv til mig", email: "x@y.dk", coins: 999, status: "hej",
    custom_title: "Kongen", achievements: [{ ...goodProfile.achievements[0], unlocked_at: "2026-01-01", extra: "x" }] });
  const text = JSON.stringify(p);
  for (const bad of ["Skriv", "x@y.dk", "999", "hej", "Kongen", "unlocked_at", "extra"]) assert.ok(!text.includes(bad), bad);
});

test("a reply that does not honour the contract is refused as a whole", () => {
  assert.equal(normalizeSocialProfile(null), null);
  assert.equal(normalizeSocialProfile("x"), null);
  assert.equal(normalizeSocialProfile({ ...goodProfile, contract: "social-profile/2" }), null);
  assert.equal(normalizeSocialProfile({ ...goodProfile, profile_ref: "1 OR 1=1" }), null);
  assert.equal(normalizeSocialProfile({ ...goodProfile, display_name: "" }), null);
  assert.equal(normalizeSocialProfile({ ...goodProfile, display_name: "x".repeat(65) }), null);
  assert.equal(SOCIAL_PROFILE_CONTRACT, "social-profile/1");
});

test("bad numbers, titles and achievements fall back to safe values", () => {
  const p = normalizeSocialProfile({ ...goodProfile, xp: -5, level: 0, class_rank: "1", prestige_score: 1.5,
    longest_streak: null, title: { id: "bad id!", name: "x" },
    achievements: [null, { id: "dup", label: "A" }, { id: "dup", label: "B" }, { id: "nolabel" }, { id: "<b>", label: "x" }] });
  assert.equal(p.xp, 0);
  assert.equal(p.level, 1);
  assert.equal(p.classRank, null);
  assert.equal(p.prestigeScore, 0);
  assert.equal(p.longestStreak, 0);
  assert.equal(p.title, null);
  assert.deepEqual(p.achievements.map((a) => a.id), ["dup"]);
});

test("avatar descriptor: free text, foreign URLs, path tricks and unknown slots are dropped; empty → default figure", () => {
  const d = normalizeAvatarDescriptor({
    v: "avatar/1",
    identity: { body_type: "neutral", hairstyle: "hej med dig", bio: "x", northstar: { top: "du er dum", note: "x", hair: "h25d4-grey" } },
    cosmetics: [
      { slot: "face", item_id: "evil", image_url: "https://evil.example/a.svg" },
      { slot: "eyes", item_id: "dots", image_url: "/assets/../secret.svg" },
      { slot: "wings", item_id: "w", image_url: "/assets/a.svg" },
      { slot: "back", item_id: "ok", image_url: "/assets/avatar/back/ok.svg" },
      { slot: "back", item_id: "second", image_url: "/assets/avatar/back/2.svg" },
      { slot: "neck", item_id: "js", image_url: "javascript:alert(1)" },
    ],
  });
  assert.deepEqual(d.identity, { body_type: "neutral", northstar: { hair: "h25d4-grey" } });
  assert.deepEqual(d.cosmetics, [{ slot: "back", item_id: "ok", image_url: "/assets/avatar/back/ok.svg" }]);
  assert.deepEqual(normalizeAvatarDescriptor({ v: "avatar/2", identity: { body_type: "male" } }), { identity: {}, cosmetics: [] });
  assert.equal(rendererIdentity(normalizeAvatarDescriptor(null)), null, "renderer default figure");
});

test("renderer input has the shape of profiles.avatar_identity / equipped_slots (the shared renderer, no parallel model)", () => {
  const d = normalizeAvatarDescriptor(goodAvatar);
  assert.deepEqual(rendererIdentity(d), { v: 1, ...goodAvatar.identity });
  const { slots, resolve } = rendererCosmetics(d);
  assert.deepEqual(slots, { back: "cape-ok" });
  assert.equal(resolve("cape-ok"), "/assets/avatar-northstar-cape/nattekappe-back-v1.png");
  assert.equal(resolve("other"), null);
});

test("cards: valid entries become a map; malformed and duplicate entries are skipped", () => {
  const m = normalizeSocialCards([{ profile_ref: A, avatar: goodAvatar }, { profile_ref: A, avatar: null },
    { profile_ref: "nope", avatar: goodAvatar }, null, { profile_ref: B }]);
  assert.deepEqual([...m.keys()], [A, B]);
  assert.deepEqual(m.get(B), { identity: {}, cosmetics: [] });
  assert.equal(normalizeSocialCards({ a: 1 }).size, 0);
  assert.ok(isProfileRef(A) && !isProfileRef("x"));
});

test("leaderboard markup: unchanged without cards; one escaped button with the avatar before the name with cards", () => {
  const entry = { user_id: A, display_name: "<b>navn</b>" };
  const nameHtml = esc(entry.display_name);
  assert.equal(socialNameHtml(entry, null, esc, nameHtml), nameHtml, "feature off → today's markup");
  assert.equal(socialNameHtml({ user_id: null, display_name: "Elev" }, new Map([[A, {}]]), esc, "Elev"), "Elev", "no id → not clickable");
  const html = socialNameHtml(entry, new Map([[A, { identity: {}, cosmetics: [] }]]), esc, nameHtml);
  assert.match(html, /^<button type="button" class="sp-open sp-open--row" data-profile-ref="00000000-0000-4000-8000-0000000000a1" aria-label="Se profil: &lt;b&gt;navn&lt;\/b&gt;">/);
  assert.ok(html.indexOf("sp-thumb") < html.indexOf("sp-open-name"), "avatar before name");
  assert.equal((html.match(/<button/g) || []).length, 1, "one click target");
  assert.ok(!html.includes("<b>"), "name stays escaped");
});

test("loadSocialCards asks nothing when off or on the 'Alle' tab, and fails soft to null", async () => {
  let calls = 0;
  const rpc = async () => { calls++; return { data: [], error: null }; };
  assert.equal(await loadSocialCards(rpc, { enabled: false, classMode: true }), null);
  assert.equal(await loadSocialCards(rpc, { enabled: true, classMode: false }), null);
  assert.equal(calls, 0);
  assert.equal(await loadSocialCards(async () => ({ data: null, error: { message: "function does not exist" } }), { enabled: true, classMode: true }), null);
  assert.equal(await loadSocialCards(async () => { throw new Error("net"); }, { enabled: true, classMode: true }), null);
  const m = await loadSocialCards(async () => ({ data: [{ profile_ref: A, avatar: goodAvatar }], error: null }), { enabled: true, classMode: true });
  assert.equal(m.size, 1);
});

test("the profile view writes server values with textContent only (no innerHTML)", () => {
  for (const f of ["profile-view.js", "avatar-view.js"]) {
    const src = readFileSync(join(ROOT, "js", "social-profiles", f), "utf8").replace(/\/\/[^\n]*/g, "");
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src), `${f} builds DOM nodes only`);
  }
});
