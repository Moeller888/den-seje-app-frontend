// Natural navigation to Lærligvers from the pupil's Hub (owner GO 2026-12-02).
//
// DEFAULT OFF (docs/157r-feature-flags.md): with ENABLE_LAERLIGVERSE_ENTRY = false the Hub button stays hidden and this
// module does nothing else — no network, no storage, no navigation. Only a reviewed commit turns it on, and only after
// the owner's decisions on pupil access (rollout plan, trin 7) and on publishing the host (not deployed today).
//
// THIS IS NOT ACCESS CONTROL. A hidden button only keeps the way in out of sight. Whoever opens the host's URL directly
// is stopped by the server: the host needs a valid Lærlig session, and get-next-question serves course tasks only
// inside the server sequence, behind the Edge flags LAERLIGVERSE_* (off in production). See
// docs/laerligverse/udgivelse-vaert-forslag.md.
//
// Pure module (no top-level DOM access), so the Node unit suite tests exactly what the Hub runs.

/** The one switch. Changing it is a reviewed commit (no browser override). */
export const ENABLE_LAERLIGVERSE_ENTRY = false;

/**
 * Where the host lives: SAME ORIGIN under laerlig.dk (the proposal's first choice), so the host can use the pupil's
 * existing supabase-js session instead of a sign-in of its own. A path, never an absolute URL to another origin.
 */
export const LAERLIGVERSE_PATH = "/laerligverse/";

export function isLaerligverseEntryEnabled() {
  return ENABLE_LAERLIGVERSE_ENTRY === true;
}

/**
 * Shows and wires the Hub's "Lærligvers" button — only when the flag is on. Fail-soft: a missing button or document
 * changes nothing.
 * @param {{ getElementById(id: string): (HTMLElement | null) } | null | undefined} doc
 * @param {{ enabled?: boolean, navigate?: (path: string) => void }} [opts] `enabled` and `navigate` exist for tests.
 * @returns {boolean} whether the button is shown
 */
export function mountLaerligverseEntry(doc, opts = {}) {
  const enabled = opts.enabled === undefined ? isLaerligverseEntryEnabled() : opts.enabled === true;
  if (!enabled || !doc) return false;
  let btn = null;
  try {
    btn = doc.getElementById("laerligverseBtn");
  } catch (_e) {
    return false;
  }
  if (!btn) return false;
  const navigate = opts.navigate ?? ((path) => { window.location.href = path; });
  btn.onclick = () => navigate(LAERLIGVERSE_PATH);
  btn.style.display = "";
  return true;
}
