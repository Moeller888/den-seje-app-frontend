-- Social Profiles v1 (D-392) — BACKEND ACTIVATION. The only change: EXECUTE on the two read-only API functions for authenticated.
--
-- 20261203220000_social_profiles_v1_d392.sql creates the functions DARK (no API role may execute them), so that migration can be
-- applied without exposing anything to pupils. This file is the step that lets a signed-in user call them; until it is applied,
-- a direct call is refused and the frontend shows today's leaderboard, whatever its flag says.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate ACTIVATION authorisation (D-110), when every release
-- gate in docs/decisions/D-392.md is met (incl. G8 class isolation verified), together with or just before the reviewed commit
-- that sets ENABLE_SOCIAL_PROFILES = true. Never with the CLI's push.
-- ROLLBACK / DEACTIVATION (separate owner authorisation): REVOKE EXECUTE on the same two functions FROM authenticated.

GRANT EXECUTE ON FUNCTION public.get_classroom_social_cards()            TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_social_profile(UUID)        TO authenticated;
