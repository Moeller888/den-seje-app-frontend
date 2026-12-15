-- D-394 (D-391 F4): the teacher's spotlight MESSAGE reaches only the pupil it is written to, not the whole class.
--
-- WHY. get_classroom_leaderboard() returns, for every classmate, the label AND the message of the teacher's spotlight
-- (teacher_spotlights). leaderboard.html shows only the label (a badge); the message is a personal note from the teacher to one
-- pupil, which that pupil already reads through get_my_spotlight() on the hub. Sending it to every classmate's browser is data a
-- classmate neither needs nor has a right to (data minimisation; a teacher may write something personal there).
--
-- WHAT. The body is production's definition verbatim (pg_get_functiondef md5 4dabb584259af2bb0d867f310ae7ed8a, read 2026-12-03;
-- identical in meaning to 20260519000400_social.sql), with TWO changes: (1) spotlight_message is the message only on the caller's
-- own row and NULL on every other row; (2) display_name is public.student_display_name() — the administrative name of D-395
-- (20261203200500, which this file requires and sorts after) instead of the login e-mail's local part (D-391 F3). The label is unchanged (the class badge is teacher-chosen recognition, D-391's teacher↔pupil
-- exception). The result columns, their types and order are unchanged, so no client breaks; CREATE OR REPLACE keeps owner and grants.
-- The teacher's own view of messages is get_my_students() (js/teacher.js), which this does not touch.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate authorisation (D-110). Never `supabase db push`.
--
-- ROLLBACK (separate owner authorisation): re-run this function with the lines
--     split_part(u.email, '@', 1)      AS display_name,
--     ts.message                       AS spotlight_message
-- in place of the two changed expressions below (roll back D-394 before D-395).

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
