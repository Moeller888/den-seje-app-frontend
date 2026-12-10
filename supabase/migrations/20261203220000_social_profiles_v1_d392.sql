-- Social Profiles v1 (D-392) — read-only profile contract for classmates. Obeys D-391 (no student free text).
--
-- WHAT THIS ADDS
--   get_classroom_social_cards()        one batched call: the avatar descriptor of every pupil the caller may
--                                       see in the classroom leaderboard ("Min klasse"). No N+1.
--   get_student_social_profile(uuid)    the whitelisted profile of one pupil the caller may see.
--   social_same_class(uuid,uuid)        internal: THE one social class rule (no EXECUTE for any API role).
--   social_profile_may_view(uuid,uuid)  internal access rule (no EXECUTE for any API role).
--   social_avatar_descriptor(jsonb,jsonb) internal allowlist mapper (no EXECUTE for any API role).
--   social_northstar_known_ids()        internal: the system-defined Northstar wardrobe ids (generated list).
--
-- ACCESS MODEL (does NOT widen any existing boundary)
--   It is exactly the classroom scope that get_classroom_leaderboard already uses, which already returns the
--   classmates' user_id and name:
--   student  — themself, and pupils with the same non-NULL teacher_id (their classmates)
--   teacher  — their own pupils (teacher_id = caller), the same rule as the profiles_select policy
--   super_admin, a pupil without a teacher (except themself), an account without a profile, anyone else — nothing
--   A profile the caller may not see and a profile that does not exist give the SAME error
--   ('profile_not_available'), so the RPC does not reveal whether a pupil exists. The client-supplied id is
--   never an authorisation; the rule is re-evaluated on every call (revoked access takes effect at once,
--   there is no server-side cache).
--
-- WHAT IS RETURNED (explicit allowlist; a new column on profiles never becomes visible by itself)
--   contract 'social-profile/1', profile_ref (the pupil's id, already known to classmates via the classroom
--   leaderboard), is_self, display_name (D-395's administrative name, public.student_display_name — the same
--   rule both leaderboards use; never derived from the e-mail, metadata or a pupil-editable field; fallback
--   'Elev'), avatar (see below), xp, level, prestige_score,
--   class_rank, longest_streak, active title (system-defined id/name/rarity), earned achievements (system
--   catalogue id/label/description/icon, no timestamps).
--   NEVER returned: e-mail, coins, inventory, mastery/bands/placement, wrong answers, error rates, answers,
--   teacher notes, spotlight message, current streak (would expose absence), timestamps, teacher_id.
--
-- AVATAR DESCRIPTOR ('avatar/1') — renderer-independent, built from the authoritative profiles columns
--   identity: only the keys validate_avatar_identity allows for rendering (body_type, skin_tone, hairstyle,
--             hair_color, northstar{outfit,tee,pants,shoes,top,hair}); every value must be a short id
--             (^[A-Za-z0-9_-]{1,40}$) or it is dropped. The wardrobe values outfit/tee/pants/shoes/top must
--             moreover be system-defined ids (social_northstar_known_ids), because on write they are only
--             shape-checked and a hyphenated phrase would otherwise reach classmates. chosen_at and unknown keys are dropped.
--   cosmetics: equipped_slots joined to shop_items in ONE query; only known slots, only items whose
--             slot_type matches the slot, and only image URLs under /assets/ (no scheme, no '..').
--             An arbitrary URL can therefore never reach another pupil.
--   New hairstyles, shop items (cosmetics) and the pupil's other identity choices flow through automatically:
--   their catalogues are the avatar system's own (validate_avatar_identity, shop_items). The one exception is
--   the Northstar wardrobe list above, whose catalogue exists only in js/avatar-layers.js; a drift test fails
--   when a new wardrobe piece is registered there, and until a migration refreshes the list the piece is
--   simply not shown to OTHER pupils (fail-safe).
--
-- READ-ONLY: no INSERT/UPDATE/DELETE anywhere; opening a profile never awards XP, coins or achievements
-- (evaluate_achievements is not called). STABLE functions.
--
-- SECURITY DEFINER is required for the same reason as D-209: classmates' rows in profiles and
-- student_progress are not readable under RLS (own row only), and the name rule is service-only (D-395). REQUIRES
-- D-395 part 1 (20261203200400: the name rule), which sorts before this file. Every function
-- has search_path = '' with every object qualified. NO API role may execute anything after this file (the functions are
-- dark); EXECUTE for authenticated on the two API functions is the separate activation migration 20261203220500.
--
-- STATUS: NOT APPLIED. Apply ONLY via apply_migration with separate owner authorisation after merge
-- (docs/migration-workflow-policy.md, D-110). Never `supabase db push`. Owner decision 2026-12-03: no GO for
-- production migrations at present. The frontend is behind SOCIAL_PROFILES = false and falls back silently
-- to today's leaderboard if the functions are missing.
-- ROLLBACK: DROP FUNCTION public.get_student_social_profile(uuid), public.get_classroom_social_cards(),
--           public.social_avatar_descriptor(jsonb, jsonb), public.social_northstar_known_ids(),
--           public.social_profile_may_view(uuid, uuid), public.social_same_class(uuid, uuid);
--           (nothing else is changed by this file).

-- THE ONE SOCIAL CLASS RULE. Are pupils p_a and p_b in the same social class? Every class-scoped part of D-392 (who may see
-- a profile, which cards a pupil gets, the class rank) asks only this function, so changing what a class is (D-392 G8:
-- teacher-controlled groups instead of the shared teacher_id) re-creates this ONE function and nothing else.
-- v1: both are pupils with the same non-NULL teacher_id.
CREATE OR REPLACE FUNCTION public.social_same_class(p_a UUID, p_b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM   public.profiles a
    JOIN   public.profiles b ON b.id = p_b
    WHERE  a.id = p_a
      AND  a.role = 'student' AND b.role = 'student'
      AND  a.teacher_id IS NOT NULL AND a.teacher_id = b.teacher_id
  );
$$;

CREATE OR REPLACE FUNCTION public.social_profile_may_view(p_viewer UUID, p_target UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_viewer IS NULL OR p_target IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM   public.profiles t
      JOIN   public.profiles v ON v.id = p_viewer
      WHERE  t.id = p_target
        AND  t.role = 'student'
        AND  (   (v.role = 'student' AND v.id = t.id)
              OR (v.role = 'student' AND public.social_same_class(v.id, t.id))
              OR (v.role = 'teacher' AND t.teacher_id = v.id))
    )
  END;
$$;

-- The system-defined Northstar wardrobe ids (generated by tools/social-profiles/northstar-ids.mjs from
-- js/avatar-layers.js; tests/unit/social-profiles-northstar-ids.test.mjs keeps them equal). A wardrobe value
-- outside this list is never passed to another pupil (D-391): the shape check on write alone would let a
-- hyphenated phrase through.
CREATE OR REPLACE FUNCTION public.social_northstar_known_ids()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT ARRAY[
    'AB1-BOOT-LIGHTSAND', 'AB1-BOOT-ORIGINAL', 'FRI', 'K01', 'K02', 'K03',
    'K04', 'K05', 'K06', 'K07', 'K08', 'K09',
    'K10', 'K11', 'K12', 'K13', 'K14', 'K15',
    'K16', 'K17', 'K18', 'K19', 'LS2-BLOCK-STRIPES', 'LS2-BRETON-STRIPE',
    'LS2-BURGUNDY-PIQUE', 'LS2-DENIM-TWILL', 'LS2-FOREST-MELANGE', 'LS2-GREEN-CHECK', 'LS2-HEATHER', 'LS2-HEATHER-FOX',
    'LS2-HEATHER-TEAPOT', 'LS2-LIGHTDENIM-SHIELD', 'LS2-MINT-TEAPOT', 'LS2-MUSTARD-DOTS', 'LS2-MUSTARD-SLUB', 'LS2-NAVY',
    'LS2-NAVY-FOX', 'LS2-NAVY-TEAPOT', 'LS2-SAND-FOX', 'SV1-V5-BURGUNDYGUM', 'SV1-V5-CHALK', 'SV1-V5-CHARCOAL',
    'SV1-V5-NAVYWHITE', 'TEE-BLOCK-STRIPES', 'TEE-BRETON-STRIPE', 'TEE-BURGUNDY-PIQUE', 'TEE-DENIM-TWILL', 'TEE-FOREST-MELANGE',
    'TEE-GREEN-CHECK', 'TEE-LIGHTDENIM-SHIELD', 'TEE-MINT-TEAPOT', 'TEE-MUSTARD-DOTS', 'TEE-MUSTARD-SLUB', 'TEE-SAND-FOX',
    'TK-BLOCK-STRIPES', 'TK-BRETON-STRIPE', 'TK-BURGUNDY-PIQUE', 'TK-DENIM-TWILL', 'TK-FOREST-MELANGE', 'TK-GREEN-CHECK',
    'TK-HEATHER', 'TK-HEATHER-FOX', 'TK-HEATHER-TEAPOT', 'TK-LIGHTDENIM-SHIELD', 'TK-MINT-TEAPOT', 'TK-MUSTARD-DOTS',
    'TK-MUSTARD-SLUB', 'TK-NAVY', 'TK-NAVY-FOX', 'TK-NAVY-TEAPOT', 'TK-SAND-FOX', 'TP-FOX-CRM',
    'TP-FOX-FOR', 'TP-FOX-HTH', 'TP-FOX-NAV', 'TP-SHD-COR', 'TP-SHD-CRM', 'TP-SHD-FOR',
    'TP-SHD-HTH', 'TP-SHD-MUS', 'TP-SHD-NAV', 'TP-TEA-COR', 'TP-TEA-CRM', 'TP-TEA-FOR',
    'TP-TEA-HTH', 'TP-TEA-MUS', 'TP-TEA-NAV', 'TS-NAV', 'TS-SND', 'bottom-capri-lightblue',
    'bottom-shorts-navy', 'bottom-skirt-sand', 'bottom-trousers-square-navy', 'bottom-trousers-square-olive', 'bottom-trousers-square-sand', 'shoes-ankleboots-ab1-lightsand',
    'shoes-ankleboots-ab1-original', 'shoes-ankleboots-brown', 'shoes-boots-laceup-black', 'shoes-sneakers-beige', 'shoes-sneakers-low-sv1-burgundygum', 'shoes-sneakers-low-sv1-chalk',
    'shoes-sneakers-low-sv1-charcoal', 'shoes-sneakers-low-sv1-navywhite', 'shoes-sneakers-white', 'top-sweater-ls2-block-stripes', 'top-sweater-ls2-breton-stripe', 'top-sweater-ls2-burgundy-pique',
    'top-sweater-ls2-denim-twill', 'top-sweater-ls2-forest-melange', 'top-sweater-ls2-green-check', 'top-sweater-ls2-heather', 'top-sweater-ls2-heather-fox', 'top-sweater-ls2-heather-teapot',
    'top-sweater-ls2-lightdenim-shield', 'top-sweater-ls2-mint-teapot', 'top-sweater-ls2-mustard-dots', 'top-sweater-ls2-mustard-slub', 'top-sweater-ls2-navy', 'top-sweater-ls2-navy-fox',
    'top-sweater-ls2-navy-teapot', 'top-sweater-ls2-sand-fox', 'top-tank-block-stripes', 'top-tank-breton-stripe', 'top-tank-burgundy-pique', 'top-tank-denim-twill',
    'top-tank-forest-melange', 'top-tank-green-check', 'top-tank-heather', 'top-tank-heather-fox', 'top-tank-heather-teapot', 'top-tank-lightdenim-shield',
    'top-tank-mint-teapot', 'top-tank-mustard-dots', 'top-tank-mustard-slub', 'top-tank-navy', 'top-tank-navy-fox', 'top-tank-navy-teapot',
    'top-tank-sand-fox', 'top-tee-hip-block-stripes', 'top-tee-hip-blue', 'top-tee-hip-breton-stripe', 'top-tee-hip-burgundy-pique', 'top-tee-hip-cream',
    'top-tee-hip-denim-twill', 'top-tee-hip-forest-melange', 'top-tee-hip-green-check', 'top-tee-hip-lightdenim-shield', 'top-tee-hip-mint-teapot', 'top-tee-hip-mustard-dots',
    'top-tee-hip-mustard-slub', 'top-tee-hip-print-fox-cream', 'top-tee-hip-print-fox-forest', 'top-tee-hip-print-fox-heather', 'top-tee-hip-print-fox-navy', 'top-tee-hip-print-shield-coral',
    'top-tee-hip-print-shield-cream', 'top-tee-hip-print-shield-forest', 'top-tee-hip-print-shield-heather', 'top-tee-hip-print-shield-mustard', 'top-tee-hip-print-shield-navy', 'top-tee-hip-print-teapot-coral',
    'top-tee-hip-print-teapot-cream', 'top-tee-hip-print-teapot-forest', 'top-tee-hip-print-teapot-heather', 'top-tee-hip-print-teapot-mustard', 'top-tee-hip-print-teapot-navy', 'top-tee-hip-sand-fox'
  ]::text[];
$$;

CREATE OR REPLACE FUNCTION public.social_avatar_descriptor(p_identity JSONB, p_slots JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ident AS (
    SELECT CASE WHEN jsonb_typeof(p_identity) = 'object' THEN p_identity ELSE '{}'::jsonb END AS j
  ),
  top_keys AS (
    SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) AS j
    FROM   ident, jsonb_each(ident.j) e
    WHERE  e.key IN ('body_type', 'skin_tone', 'hairstyle', 'hair_color')
      AND  jsonb_typeof(e.value) = 'string'
      AND  (e.value #>> '{}') ~ '^[A-Za-z0-9_-]{1,40}$'
  ),
  ns AS (
    SELECT jsonb_object_agg(e.key, e.value) AS j
    FROM   ident, jsonb_each(CASE WHEN jsonb_typeof(ident.j -> 'northstar') = 'object'
                                  THEN ident.j -> 'northstar' ELSE '{}'::jsonb END) e
    WHERE  jsonb_typeof(e.value) = 'string'
      AND  (   (e.key IN ('outfit', 'tee', 'pants', 'shoes', 'top')
                AND (e.value #>> '{}') = ANY (public.social_northstar_known_ids()))
            -- hair is already checked against its fixed list by validate_avatar_identity on every write
            OR (e.key = 'hair' AND (e.value #>> '{}') ~ '^[A-Za-z0-9-]{1,40}$'))
  ),
  slots AS (
    SELECT e.key AS slot, e.value #>> '{}' AS item_id
    FROM   jsonb_each(CASE WHEN jsonb_typeof(p_slots) = 'object' THEN p_slots ELSE '{}'::jsonb END) e
    WHERE  e.key IN ('aura', 'back', 'body', 'torso', 'neck', 'hair', 'headwear', 'face', 'eyes')
      AND  jsonb_typeof(e.value) = 'string'
  ),
  cos AS (
    SELECT coalesce(jsonb_agg(jsonb_build_object('slot', s.slot, 'item_id', si.id, 'image_url', si.image_url)
                              ORDER BY s.slot), '[]'::jsonb) AS j
    FROM   slots s
    JOIN   public.shop_items si ON si.id = s.item_id AND si.slot_type = s.slot
    WHERE  si.image_url ~ '^/assets/[A-Za-z0-9_./-]+\.(svg|png|webp)$'
      AND  position('..' IN si.image_url) = 0
  )
  SELECT jsonb_build_object(
    'v', 'avatar/1',
    'identity', CASE WHEN (SELECT j FROM ns) IS NULL THEN (SELECT j FROM top_keys)
                     ELSE (SELECT j FROM top_keys) || jsonb_build_object('northstar', (SELECT j FROM ns)) END,
    'cosmetics', (SELECT j FROM cos)
  );
$$;

CREATE OR REPLACE FUNCTION public.get_classroom_social_cards()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_role       TEXT;
  v_result     JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT p.role INTO v_role
  FROM   public.profiles p
  WHERE  p.id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'profile_ref', c.id,
           'avatar',      public.social_avatar_descriptor(c.avatar_identity, c.equipped_slots)
         ) ORDER BY c.id), '[]'::jsonb)
  INTO   v_result
  FROM   (
    SELECT t.id, t.avatar_identity, t.equipped_slots
    FROM   public.profiles t
    WHERE  t.role = 'student'
      AND  (   t.id = v_uid AND v_role = 'student'
            OR (v_role = 'student' AND public.social_same_class(v_uid, t.id))
            OR (v_role = 'teacher' AND t.teacher_id = v_uid))
    ORDER BY t.id
    LIMIT 500
  ) c;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_student_social_profile(p_profile_ref UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid       UUID := auth.uid();
  v_target    public.profiles%ROWTYPE;
  v_xp        INTEGER;
  v_prestige  INTEGER;
  v_longest   INTEGER;
  v_rank      BIGINT;
  v_name      TEXT;
  v_title     JSONB;
  v_ach       JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.social_profile_may_view(v_uid, p_profile_ref) THEN
    -- Same answer for "does not exist" and "not allowed": no existence oracle.
    RAISE EXCEPTION 'profile_not_available' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target FROM public.profiles p WHERE p.id = p_profile_ref;

  SELECT sp.xp, sp.prestige_score, sp.longest_streak
  INTO   v_xp, v_prestige, v_longest
  FROM   public.student_progress sp
  WHERE  sp.student_id = p_profile_ref;

  -- Class rank as get_classroom_leaderboard ranks (prestige, then xp), among the pupils of the target's social class
  -- (social_same_class; a pupil without a class has no rank). Only the target's own rank is returned.
  SELECT r.rnk INTO v_rank
  FROM (
    SELECT sp.student_id, RANK() OVER (ORDER BY sp.prestige_score DESC, sp.xp DESC) AS rnk
    FROM   public.student_progress sp
    WHERE  public.social_same_class(p_profile_ref, sp.student_id)
  ) r
  WHERE r.student_id = p_profile_ref;

  -- D-395: the one administrative name rule (never the login e-mail, metadata or a pupil-editable field).
  v_name := public.student_display_name(p_profile_ref);

  SELECT jsonb_build_object('id', t.id, 'name', t.name, 'rarity', t.rarity)
  INTO   v_title
  FROM   public.titles t
  WHERE  t.id = v_target.active_title;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'label', a.label,
                                               'description', a.description, 'icon', a.icon)
                            ORDER BY a.sort_order, a.id), '[]'::jsonb)
  INTO   v_ach
  FROM   public.user_achievements ua
  JOIN   public.achievements a ON a.id = ua.achievement_id
  WHERE  ua.student_id = p_profile_ref;

  RETURN jsonb_build_object(
    'contract',       'social-profile/1',
    'profile_ref',    p_profile_ref,
    'is_self',        (p_profile_ref = v_uid),
    'display_name',   coalesce(v_name, 'Elev'),
    'avatar',         public.social_avatar_descriptor(v_target.avatar_identity, v_target.equipped_slots),
    'xp',             coalesce(v_xp, 0),
    'level',          public.calculate_level_from_xp(coalesce(v_xp, 0)),
    'prestige_score', coalesce(v_prestige, 0),
    'class_rank',     v_rank,
    'longest_streak', coalesce(v_longest, 0),
    'title',          v_title,
    'achievements',   v_ach
  );
END;
$$;

REVOKE ALL ON FUNCTION public.social_same_class(UUID, UUID)             FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.social_profile_may_view(UUID, UUID)       FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.social_avatar_descriptor(JSONB, JSONB)     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.social_northstar_known_ids()               FROM PUBLIC, anon, authenticated, service_role;
-- DARK until activation: no API role may execute the two API functions after this file. Applying it exposes nothing, even
-- though the functions exist; the frontend treats the refusal as "no social profiles" and shows today's leaderboard.
-- EXECUTE for authenticated is granted ONLY by 20261203220500_social_profiles_v1_activate_d392.sql — the backend activation,
-- applied with its own owner GO when the release gates in docs/decisions/D-392.md are met.
REVOKE ALL ON FUNCTION public.get_classroom_social_cards()               FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_student_social_profile(UUID)           FROM PUBLIC, anon, authenticated, service_role;
