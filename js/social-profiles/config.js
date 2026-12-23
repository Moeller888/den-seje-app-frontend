// Social Profiles switch (D-392).
//
// DEFAULT OFF (docs/157r-feature-flags.md). With ENABLE_SOCIAL_PROFILES = false the leaderboard is exactly
// today's: no extra request, no avatars, nothing clickable. Only a reviewed commit turns it on, and only after
// migration 20261203220000_social_profiles_v1_d392.sql has been applied with the owner's separate GO
// (owner decision 2026-12-03: no production migrations at present). No browser override.
//
// THIS IS NOT ACCESS CONTROL. Who may see which profile is decided by the server on every call
// (get_classroom_social_cards / get_student_social_profile); this switch only decides whether the page asks.
// If the flag is on but the functions are missing or fail, the leaderboard silently stays as today.

/** The one switch. Changing it is a reviewed commit. */
export const ENABLE_SOCIAL_PROFILES = false;

export function isSocialProfilesEnabled() {
  return ENABLE_SOCIAL_PROFILES === true;
}
