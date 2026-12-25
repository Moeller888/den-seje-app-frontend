-- D-396 / D-395: OPENING of administrative name registration — only once the class boundary is really in force.
--
-- WHY. D-395 part 1 (20261203200400) creates set_student_display_name CLOSED for every API role (owner orders 2026-12-15):
-- a name a teacher registers must never be visible outside the pupil's class, whatever order or speed the windows are
-- applied in. This file is the ONLY place that opens it, and it opens it only when the class boundary is in force.
--
-- WHAT, in one transaction (apply_migration runs a migration atomically: a refusal or an interruption leaves nothing):
--   1. Preconditions on the LIVE catalogue, not on the migration ledger. It refuses unless:
--      - social_same_class is the group rule (D-396, 20261203220300): it reads class_group_members and class_groups;
--      - the live get_classroom_leaderboard ('Min klasse', 20261203220400) and get_leaderboard ('Alle', 20261203220450)
--        both restrict pupils by social_same_class;
--      - no API role (PUBLIC, anon, authenticated, service_role) can execute social_same_class;
--      - no API role can execute set_student_display_name yet (if one can, the superseded D-395 part 1 is live: stop).
--   2. The one name read, public.student_display_name, is WIDENED by exactly one case. Part 1 already returns the name only
--      to the pupil, the own teacher and a super_admin ('Elev' to everyone else — owner decision 2026-12-15); this file adds
--      pupils in the same class group. The boundary lives in the name read, so it holds for every caller of the name —
--      both leaderboards, the social profile (20261203220000) and any later function — and not only for the two
--      leaderboards checked in 1: a pupil's administrative name is returned only to the pupil, the pupil's own teacher,
--      a super_admin, and pupils social_same_class puts in the same (non-archived) group. Everyone else gets 'Elev'.
--      A pupil without a group therefore sees no other pupil's name; a group change or an archived group takes effect
--      at once, because social_same_class reads the live membership.
--   3. GRANT EXECUTE on set_student_display_name to authenticated ONLY. The function itself admits only a super_admin or
--      the pupil's own teacher (unchanged since part 1); a pupil, another teacher, an unknown id get 'forbidden'.
--      service_role stays closed: the function authorises on auth.uid(), which is NULL for service_role.
--   4. Post-check in the same transaction: exactly authenticated (plus the owner) can execute the setter.
--
-- WRITE PATHS of profiles.display_name after this file: set_student_display_name (opened here, teacher/super_admin only)
-- and the creation trigger profiles_set_initial_display_name (part 1). No column UPDATE grant, no INSERT policy, no other
-- function (D-396's group functions, including the teacher panel's bulk approval, call set_student_display_name per pupil).
--
-- ORDER. After 20261203220400 and 20261203220450, before D-392's activation 20261203220500. Not applied in production;
-- applying it needs its own owner GO (D-110: apply_migration only).
--
-- ROLLBACK (separate owner authorisation): REVOKE ALL ON FUNCTION public.set_student_display_name(uuid, text) FROM
-- authenticated; — that closes registration again — and, to hide names from classmates again, re-create part 1's
-- caller-scoped student_display_name (pupil, own teacher, super_admin). Never an ungated name read.

DO $preconditions$
DECLARE
  v_same  text;
  v_class text;
  v_all   text;
  v_role  text;
BEGIN
  IF to_regprocedure('public.social_same_class(uuid, uuid)') IS NULL
     OR to_regprocedure('public.get_classroom_leaderboard()') IS NULL
     OR to_regprocedure('public.get_leaderboard()') IS NULL
     OR to_regprocedure('public.set_student_display_name(uuid, text)') IS NULL
     OR to_regprocedure('public.student_display_name(uuid)') IS NULL
     OR to_regclass('public.class_group_members') IS NULL THEN
    RAISE EXCEPTION 'd396_open_refused: a required function or table is missing';
  END IF;

  v_same  := pg_get_functiondef('public.social_same_class(uuid, uuid)'::regprocedure);
  v_class := pg_get_functiondef('public.get_classroom_leaderboard()'::regprocedure);
  v_all   := pg_get_functiondef('public.get_leaderboard()'::regprocedure);

  IF v_same !~ 'public\.class_group_members' OR v_same !~ 'public\.class_groups' OR v_same !~ 'archived_at IS NULL' THEN
    RAISE EXCEPTION 'd396_open_refused: social_same_class is not the class-group rule';
  END IF;
  IF v_class !~ 'public\.social_same_class\(v_uid, id\)' THEN
    RAISE EXCEPTION 'd396_open_refused: get_classroom_leaderboard does not restrict pupils to their class group';
  END IF;
  IF v_all !~ 'public\.social_same_class\(v_uid, c\.id\)' THEN
    RAISE EXCEPTION 'd396_open_refused: get_leaderboard does not restrict pupils to their class group';
  END IF;

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_function_privilege(v_role, 'public.social_same_class(uuid, uuid)', 'EXECUTE') THEN
      RAISE EXCEPTION 'd396_open_refused: % can execute social_same_class', v_role;
    END IF;
    IF has_function_privilege(v_role, 'public.set_student_display_name(uuid, text)', 'EXECUTE') THEN
      RAISE EXCEPTION 'd396_open_refused: % can already execute set_student_display_name (superseded D-395 part 1 is live)', v_role;
    END IF;
  END LOOP;
END
$preconditions$;

CREATE OR REPLACE FUNCTION public.student_display_name(p_student uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE((
    SELECT p.display_name
    FROM   public.profiles p
    WHERE  p.id = p_student
      AND  p.role = 'student'
      AND  (   p.id = auth.uid()
            OR EXISTS (SELECT 1 FROM public.profiles c
                       WHERE  c.id = auth.uid()
                         AND  (c.role = 'super_admin' OR (c.role = 'teacher' AND p.teacher_id = c.id)))
            OR public.social_same_class(auth.uid(), p.id))
  ), 'Elev')
$function$;

REVOKE ALL ON FUNCTION public.student_display_name(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_display_name(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.set_student_display_name(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_student_display_name(uuid, text) TO authenticated;

DO $postcheck$
BEGIN
  IF has_function_privilege('anon', 'public.set_student_display_name(uuid, text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.set_student_display_name(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.set_student_display_name(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'd396_open_refused: set_student_display_name privileges are not exactly authenticated';
  END IF;
END
$postcheck$;
