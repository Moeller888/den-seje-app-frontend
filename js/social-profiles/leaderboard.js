// Social Profiles on the leaderboard's "Min klasse" tab (D-392).
//
// FLOW
//   1. loadSocialCards(rpc, { enabled, classMode }) — ONE batched call, get_classroom_social_cards(), next to the
//      classroom leaderboard request. Flag off, "Alle" tab, or any error → null, and the page renders exactly as
//      today (fail-soft: a missing or failing function never breaks the leaderboard).
//   2. socialNameHtml(entry, cards, escapeHtml, nameHtml) — for a row whose pupil has a card, the avatar and the
//      name become ONE button (one click target, keyboard-focusable, no competing actions).
//   3. wireSocialLeaderboard(root, cards, rpc) — draws the thumbnails lazily and opens the shared profile view.
//
// The "Alle" tab is deliberately untouched: there, classmates' rows carry no id (D-209), so nothing can be opened,
// and pupils of other classes stay pseudonymous.
import { normalizeSocialCards, isProfileRef } from "./contract.js";
import { renderSocialAvatarWhenVisible } from "./avatar-view.js";
import { openSocialProfile } from "./profile-view.js";

/** @returns {Promise<Map<string, object> | null>} */
export async function loadSocialCards(rpc, { enabled = false, classMode = false } = {}) {
  if (!enabled || !classMode || typeof rpc !== "function") return null;
  try {
    const { data, error } = await rpc("get_classroom_social_cards");
    if (error) {
      try { console.warn("social-profiles: cards unavailable → plain leaderboard", error.message); } catch (_e) {}
      return null;
    }
    return normalizeSocialCards(data);
  } catch (err) {
    try { console.warn("social-profiles: cards failed → plain leaderboard", err && err.message); } catch (_e) {}
    return null;
  }
}

/**
 * The name cell of one row. Without a card for the row's pupil it returns `nameHtml` unchanged (today's markup).
 * `nameHtml` is the page's already-escaped name markup (name + "dig" badge); the profile reference is a validated
 * UUID, so the attribute is safe.
 */
export function socialNameHtml(entry, cards, escapeHtml, nameHtml, { size = "row" } = {}) {
  const ref = entry ? entry.user_id : null;
  if (!cards || !isProfileRef(ref) || !cards.has(ref)) return nameHtml;
  const label = `Se profil: ${escapeHtml(entry.display_name ?? "")}`;
  return `<button type="button" class="sp-open sp-open--${size === "podium" ? "podium" : "row"}" data-profile-ref="${ref}" aria-label="${label}">` +
    `<span class="sp-thumb" aria-hidden="true"><span class="sp-thumb-stage"></span></span>` +
    `<span class="sp-open-name">${nameHtml}</span>` +
  `</button>`;
}

/**
 * Draws every thumbnail under `root` lazily and opens the profile on click (one delegated listener per root).
 */
export function wireSocialLeaderboard(root, cards, rpc) {
  if (!root) return;
  root.__spCards = cards || null;   // the CURRENT cards; a reload replaces them, a refusal removes one
  if (!cards) return;
  for (const btn of root.querySelectorAll("button.sp-open[data-profile-ref]")) {
    const ref = btn.getAttribute("data-profile-ref");
    const stage = btn.querySelector(".sp-thumb-stage");
    if (stage && cards.has(ref)) renderSocialAvatarWhenVisible(stage, cards.get(ref));
  }
  if (root.dataset.spWired === "1") return;
  root.dataset.spWired = "1";
  root.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest("button.sp-open[data-profile-ref]") : null;
    if (!btn || !root.contains(btn)) return;
    openSocialProfile(btn.getAttribute("data-profile-ref"), {
      rpc, opener: btn, doc: root.ownerDocument, onUnavailable: (ref) => forgetSocialCard(root, ref),
    });
  });
}

/**
 * The server refused `ref` (access withdrawn since the cards were loaded): drop its card and turn every button for it back
 * into the plain name, so the stale avatar is neither shown nor clickable. The next load asks the server again anyway.
 */
export function forgetSocialCard(root, ref) {
  if (!root) return;
  if (root.__spCards && typeof root.__spCards.delete === "function") root.__spCards.delete(ref);
  for (const btn of root.querySelectorAll("button.sp-open[data-profile-ref]")) {
    if (btn.getAttribute("data-profile-ref") !== ref) continue;
    const name = btn.querySelector(".sp-open-name");
    const frag = root.ownerDocument.createDocumentFragment();
    if (name) while (name.firstChild) frag.appendChild(name.firstChild);
    btn.replaceWith(frag);
  }
}
