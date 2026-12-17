// Social Profiles — the reusable pupil profile view (D-392). Obeys D-391: it shows only system-defined values
// and the administratively registered name; there is no text input anywhere in it.
//
// One component for every entry point (leaderboard today; the pupil's own profile, achievement lists and
// Lærligverse later): openSocialProfile(profileRef, { rpc, opener }). It opens a native modal <dialog>, so the
// page underneath keeps its scroll position and state; Esc, the close button and a click on the backdrop close
// it, and focus returns to the element that opened it.
//
// READ-ONLY: one call to get_student_social_profile. Opening a profile never awards anything.
// Every value is written with textContent; nothing from the server is ever parsed as HTML.
import { getXPProgressInLevel } from "../progression.js";
import { normalizeSocialProfile, isProfileRef } from "./contract.js";
import { renderSocialAvatar } from "./avatar-view.js";

const RARITY_ICONS = { legendary: "✦", rare: "★", uncommon: "◆", common: "○" };
const NOT_AVAILABLE = "Profilen er ikke tilgængelig.";
const LOAD_FAILED = "Kunne ikke hente profilen. Prøv igen.";

let _dialog = null;
let _opener = null;
let _requestId = 0;
let _current = null;          // { ref, rpc, onUnavailable } of the profile this dialog was opened for; null when closed
let _visibilityWired = false;

function el(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
}

function ensureDialog(doc) {
  if (_dialog && _dialog.isConnected) return _dialog;
  const d = el(doc, "dialog", "sp-dialog");
  d.id = "socialProfileDialog";
  d.setAttribute("aria-labelledby", "spName");

  const close = el(doc, "button", "sp-close", "✕");
  close.type = "button";
  close.id = "spClose";
  close.setAttribute("aria-label", "Luk profil");
  close.addEventListener("click", () => closeSocialProfile());

  const state = el(doc, "div", "sp-state");
  state.id = "spState";
  state.setAttribute("aria-live", "polite");
  const retry = el(doc, "button", "sp-retry", "Prøv igen");
  retry.type = "button";
  retry.id = "spRetry";
  retry.hidden = true;

  const body = el(doc, "div", "sp-body");
  body.id = "spBody";
  body.hidden = true;

  d.append(close, state, retry, body);
  // A click on the backdrop (the dialog element itself, outside its content box) closes it.
  d.addEventListener("click", (e) => { if (e.target === d) closeSocialProfile(); });
  d.addEventListener("close", () => {
    _requestId += 1; // late replies after closing are ignored
    _current = null;
    const o = _opener;
    _opener = null;
    if (o && typeof o.focus === "function" && o.isConnected) o.focus();
  });
  doc.body.appendChild(d);
  _dialog = d;
  return d;
}

function showState(d, text, canRetry) {
  const state = d.querySelector("#spState");
  state.textContent = text;
  state.hidden = false;
  state.classList.toggle("sp-state--error", !!canRetry || text === NOT_AVAILABLE);
  d.querySelector("#spRetry").hidden = !canRetry;
  // Hidden is not enough: the previous profile is REMOVED, so no earlier data stays in the page while loading or refused.
  const body = d.querySelector("#spBody");
  body.hidden = true;
  body.replaceChildren();
  delete body.dataset.profileRef;
}

function stat(doc, label, value) {
  const wrap = el(doc, "div", "sp-stat");
  wrap.append(el(doc, "dt", "sp-stat-label", label), el(doc, "dd", "sp-stat-value", value));
  return wrap;
}

function renderProfile(d, p) {
  const doc = d.ownerDocument;
  const body = d.querySelector("#spBody");
  body.replaceChildren();
  body.dataset.profileRef = p.profileRef;

  const frame = el(doc, "div", "sp-avatar-frame");
  const stage = el(doc, "div", "sp-avatar-stage");
  stage.setAttribute("role", "img");
  stage.setAttribute("aria-label", `${p.displayName}s avatar`);
  frame.appendChild(stage);

  const name = el(doc, "h2", "sp-name", p.displayName);
  name.id = "spName";
  if (p.isSelf) name.appendChild(el(doc, "span", "you-badge", "dig"));

  const sub = el(doc, "div", "sp-sub");
  if (p.title) {
    const chip = el(doc, "span", `title-chip title-chip--${p.title.rarity}`);
    chip.append(el(doc, "span", "title-chip-rarity-icon", RARITY_ICONS[p.title.rarity] || "○"), el(doc, "span", null, p.title.name));
    chip.firstChild.setAttribute("aria-hidden", "true");
    sub.appendChild(chip);
  }
  // One source for level and bar: the same function the hub and the leaderboard use (js/progression.js).
  const xp = getXPProgressInLevel(p.xp);
  sub.appendChild(el(doc, "span", "sp-level", `Niveau ${xp.level}`));
  const bar = el(doc, "div", "sp-xp");
  const track = el(doc, "div", "sp-xp-track");
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", "XP mod næste niveau");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", String(xp.xpRequiredForLevel));
  track.setAttribute("aria-valuenow", String(xp.xpIntoLevel));
  const fill = el(doc, "div", "sp-xp-fill");
  fill.style.width = `${Math.round(Math.max(0, Math.min(1, xp.progress)) * 100)}%`;
  track.appendChild(fill);
  bar.append(track, el(doc, "div", "sp-xp-text", `${xp.xpIntoLevel} / ${xp.xpRequiredForLevel} XP til niveau ${xp.level + 1} · ${p.xp} XP i alt`));

  const stats = el(doc, "dl", "sp-stats");
  stats.append(
    stat(doc, "Placering i klassen", p.classRank ? `#${p.classRank}` : "—"),
    stat(doc, "Prestige", p.prestigeScore),
    stat(doc, "Længste stime", `${p.longestStreak} ${p.longestStreak === 1 ? "dag" : "dage"}`),
  );

  const shelf = el(doc, "section", "sp-trophies");
  shelf.setAttribute("aria-labelledby", "spTrophyHeading");
  const h = el(doc, "h3", "sp-section-title", "Trofæskab");
  h.id = "spTrophyHeading";
  shelf.appendChild(h);
  if (p.achievements.length === 0) {
    shelf.appendChild(el(doc, "p", "sp-empty", "Ingen præstationer endnu."));
  } else {
    const list = el(doc, "ul", "sp-trophy-list");
    for (const a of p.achievements) {
      const li = el(doc, "li", "sp-trophy");
      li.dataset.achievementId = a.id;
      const icon = el(doc, "span", "sp-trophy-icon", a.icon);
      icon.setAttribute("aria-hidden", "true");
      li.append(icon, el(doc, "span", "sp-trophy-label", a.label));
      if (a.description) li.title = a.description;
      list.appendChild(li);
    }
    shelf.appendChild(list);
  }

  body.append(frame, name, sub, bar, stats, shelf);
  d.querySelector("#spState").hidden = true;
  d.querySelector("#spRetry").hidden = true;
  body.hidden = false;
  renderSocialAvatar(stage, p.avatar);
}

async function load(d, profileRef, rpc, onUnavailable) {
  const myId = ++_requestId;
  showState(d, "Henter profil…", false);
  let reply;
  try {
    reply = await rpc("get_student_social_profile", { p_profile_ref: profileRef });
  } catch (_e) {
    reply = { data: null, error: { message: "network" } };
  }
  if (myId !== _requestId) return; // closed or superseded
  const err = reply && reply.error;
  if (err) {
    const msg = String(err.message || "");
    const gone = msg.indexOf("profile_not_available") !== -1;
    showState(d, gone ? NOT_AVAILABLE : LOAD_FAILED, !gone);
    // The server has withdrawn access (e.g. a group change, D-396): the opener drops what it still shows for this pupil.
    if (gone && typeof onUnavailable === "function") {
      try { onUnavailable(profileRef); } catch (_e) {}
    }
    return;
  }
  const profile = normalizeSocialProfile(reply ? reply.data : null);
  if (!profile || profile.profileRef !== profileRef) {
    showState(d, LOAD_FAILED, true);
    return;
  }
  renderProfile(d, profile);
}

// When the tab becomes visible again, a profile that is ON SCREEN is asked for once more (one call; no polling, no
// Realtime). Only a refusal changes anything: the profile is removed and the opener drops its card, so access withdrawn
// while the tab was in the background is not shown again. A fresh reply replaces the snapshot; a network failure keeps
// what the pupil had already seen (nothing new is disclosed by keeping it). Nothing happens while a load is in flight
// or when the dialog shows a state instead of a profile.
async function revalidate(d) {
  const cur = _current;
  const body = d.querySelector("#spBody");
  if (!cur || !d.open || body.dataset.profileRef !== cur.ref) return;
  const myId = ++_requestId;
  let reply;
  try {
    reply = await cur.rpc("get_student_social_profile", { p_profile_ref: cur.ref });
  } catch (_e) {
    return;
  }
  if (myId !== _requestId || _current !== cur) return; // closed, reopened or superseded meanwhile
  const err = reply && reply.error;
  if (err) {
    if (String(err.message || "").indexOf("profile_not_available") === -1) return;
    showState(d, NOT_AVAILABLE, false);
    if (typeof cur.onUnavailable === "function") {
      try { cur.onUnavailable(cur.ref); } catch (_e) {}
    }
    return;
  }
  const profile = normalizeSocialProfile(reply ? reply.data : null);
  if (profile && profile.profileRef === cur.ref) renderProfile(d, profile);
}

function wireVisibility(doc) {
  if (_visibilityWired) return;
  _visibilityWired = true;
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible" && _dialog) revalidate(_dialog);
  });
}

/**
 * Opens the profile of `profileRef`. `rpc(fn, args)` must resolve to `{ data, error }` (supabase.rpc).
 * `onUnavailable(profileRef)` is called when the server refuses the profile, so the caller can drop its own copy (card).
 * Returns false (and opens nothing) for an invalid reference.
 *
 * NO CLIENT CACHE: every open (and every retry) asks the server again and the previous profile is hidden before the
 * reply arrives. A profile already on screen is the snapshot of that open; it is not refreshed live (no Realtime).
 */
export function openSocialProfile(profileRef, { rpc, opener, onUnavailable, doc = globalThis.document } = {}) {
  if (!doc || !isProfileRef(profileRef) || typeof rpc !== "function") return false;
  const d = ensureDialog(doc);
  wireVisibility(doc);
  _current = { ref: profileRef, rpc, onUnavailable };
  _opener = opener || doc.activeElement || null;
  d.querySelector("#spRetry").onclick = () => load(d, profileRef, rpc, onUnavailable);
  if (!d.open) {
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }
  d.querySelector("#spClose").focus();
  load(d, profileRef, rpc, onUnavailable);
  return true;
}

export function closeSocialProfile() {
  if (!_dialog) return;
  if (typeof _dialog.close === "function" && _dialog.open) _dialog.close();
  else if (_dialog.hasAttribute("open")) {
    _dialog.removeAttribute("open");
    _dialog.dispatchEvent(new Event("close"));
  }
}
