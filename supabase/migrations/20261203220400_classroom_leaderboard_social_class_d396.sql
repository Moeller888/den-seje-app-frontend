-- D-396 (D-392 G8): the leaderboard's "Min klasse" follows the pupil's SOCIAL class — the same rule as Social Profiles.
--
-- WHY. With D-396, Social Profiles (cards, profile access, class rank) asks only public.social_same_class(a, b): pupils on the same
-- non-archived teacher-made group. get_classroom_leaderboard() still ranked every pupil with the same teacher_id, so a pupil
-- would see a classmate's row (name, rank, XP, title) on "Min klasse" without being allowed to open that classmate's profile,
-- and a teacher's 69 pupils across 5 grades would still be one "class". One boundary for everything social.
--
-- WHAT. The body is D-394's (20261203201000, itself production's body with the spotlight message on the own row only and D-395's
-- administrative name) with ONE change: for a PUPIL the classroom is the pupil themself plus the pupils social_same_class says
-- are in the same class. A pupil without a group therefore sees only their own row (the page shows a neutral note, never an
-- error). The TEACHER branch is unchanged (a teacher still ranks all own pupils). Result columns, types and order are
-- unchanged, so no client breaks; CREATE OR REPLACE keeps owner and grants. The global "Alle" list (get_leaderboard) is
-- untouched. Ranks are computed inside the visible class, as before.
--
-- WHEN. NOT APPLIED. This is a user-facing change: before teachers have placed their pupils on groups, every pupil's "Min
-- klasse" would show only themself. Apply it ONLY via apply_migration with the owner's separate authorisation (D-110), in the
-- Social Profiles ACTIVATION window — after D-396 (20261203220300) and after the teachers have placed their pupils, together
-- with 20261203220500. Never with the CLI's push.
--
-- ROLLBACK (separate owner authorisation): re-run get_classroom_leaderboard from 20261203201000.

CREATE OR REPLACE FUNCTION public.get_classroom_leaderboard()
 RETURNS TABLE(player_rank bigint, user_id uuid, display_name text, prestige_score integer, active_title text, title_name text, title_rarity text, xp integer, is_current_user boolean, spotlight_label text, spotlight_message text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid        UUID := auth.uid();
  v_teacher_id UUID;
  v_role       TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT role, teacher_id INTO v_role, v_teacher_id
  FROM   public.profiles
  WHERE  id = v_uid;

  IF v_role = 'teacher' THEN
    v_teacher_id := v_uid;
  END IF;

  IF v_teacher_id IS NULL THEN
    RAISE EXCEPTION 'no_classroom';
  END IF;

  RETURN QUERY
  WITH classroom AS (
    SELECT id FROM public.profiles
    WHERE  teacher_id = v_teacher_id AND role = 'student'
      AND  (v_role = 'teacher' OR id = v_uid OR public.social_same_class(v_uid, id))
  ),
  all_ranked AS (
    SELECT
      sp.student_id,
      sp.prestige_score,
      sp.xp,
      p.active_title,
      RANK() OVER (ORDER BY sp.prestige_score DESC, sp.xp DESC) AS rnk
    FROM   public.student_progress sp
    JOIN   public.profiles p ON p.id = sp.student_id
    WHERE  sp.student_id IN (SELECT id FROM classroom)
  ),
  visible AS (
    SELECT * FROM all_ranked WHERE rnk <= 50
    UNION
    SELECT * FROM all_ranked WHERE student_id = v_uid AND rnk > 50
  )
  SELECT
    v.rnk,
    v.student_id                     AS user_id,
    public.student_display_name(v.student_id) AS display_name,
    v.prestige_score,
    v.active_title,
    t.name                           AS title_name,
    t.rarity                         AS title_rarity,
    v.xp,
    (v.student_id = v_uid)           AS is_current_user,
    ts.label                         AS spotlight_label,
    CASE WHEN v.student_id = v_uid THEN ts.message END AS spotlight_message
  FROM   visible v
  JOIN   auth.users u ON u.id = v.student_id
  LEFT JOIN public.titles t
         ON t.id = v.active_title
  LEFT JOIN public.teacher_spotlights ts
         ON ts.student_id = v.student_id
        AND ts.teacher_id = v_teacher_id
  ORDER BY v.rnk ASC;
END;
$function$;
