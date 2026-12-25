-- D-396 (D-392 G8): teacher-controlled class groups — the social boundary for Social Profiles and future class features.
--
-- WHY. A "class" was every pupil with the same profiles.teacher_id; one teacher in production has 69 pupils across 5 grades.
-- Social Profiles shows more than the leaderboard (avatar, title, trophies, longest streak), so a shared teacher is not a
-- sufficient boundary. selected_grade cannot be one: the pupil sets it (set_student_grade) and it only drives academics.
--
-- WHAT.
--   1. public.class_groups (id, teacher_id, name, created_at, archived_at) — a group belongs to ONE teacher; the name is teacher
--      text (D-391's teacher ↔ pupil exception) validated like D-395's names (public.display_name_is_valid).
--   2. public.class_group_members (group_id, student_id UNIQUE) — a pupil is in at most ONE group for now; opening several later
--      means dropping the UNIQUE, nothing else. A co-teacher table can be added later without touching these.
--      Both tables: RLS on, NO policy, no grant to anon/authenticated — only the functions below read or write them.
--   3. Teacher functions (SECURITY DEFINER, search_path ''): create, rename, archive, set members (one call, a list of the
--      teacher's own pupils), remove members, list own groups, and the roster read for the teacher surface. super_admin may manage any group but not create one for a teacher.
--      A teacher can only place pupils whose teacher_id is that teacher. Every refusal is the same 'forbidden' (no oracle).
--   4. public.social_same_class(a, b) — D-392's ONE social class rule — now: both pupils are members of the same non-archived
--      group, and that group's teacher is still each pupil's teacher. A pupil without a group is in no class (sees only
--      themself in Social Profiles). Nothing academic reads groups: a pupil without a group keeps every learning function.
--   No automatic grouping: after this file every pupil is groupless until their teacher places them. No existing row changes.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate authorisation (D-110), after D-392's base migration and
-- BEFORE its activation (20261203220500). Never with the CLI's push.
-- ROLLBACK (separate owner authorisation): re-run social_same_class from 20261203220000_social_profiles_v1_d392.sql; then DROP the
--   seven functions and the two tables (no pupil data besides the teacher's own grouping).

CREATE TABLE IF NOT EXISTS public.class_groups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name        text NOT NULL CONSTRAINT class_groups_name_valid CHECK (public.display_name_is_valid(name)),
  created_at  timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE INDEX IF NOT EXISTS class_groups_teacher_idx ON public.class_groups (teacher_id);

CREATE TABLE IF NOT EXISTS public.class_group_members (
  group_id   uuid NOT NULL REFERENCES public.class_groups(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, student_id),
  CONSTRAINT class_group_members_one_group UNIQUE (student_id)
);

ALTER TABLE public.class_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_group_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_groups, public.class_group_members FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.class_groups, public.class_group_members TO service_role;

-- caller → role, NULL when unauthenticated or without a profile
CREATE OR REPLACE FUNCTION public.class_group_caller_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()
$function$;

CREATE OR REPLACE FUNCTION public.create_class_group(p_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  IF public.class_group_caller_role() IS DISTINCT FROM 'teacher' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.display_name_is_valid(p_name) THEN RAISE EXCEPTION 'invalid_group_name' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.class_groups (teacher_id, name) VALUES (auth.uid(), p_name) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- the caller may manage this (non-archived) group: its own teacher, or a super_admin
CREATE OR REPLACE FUNCTION public.class_group_managed_by_caller(p_group uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT g.teacher_id FROM public.class_groups g
  WHERE  g.id = p_group AND g.archived_at IS NULL
    AND  (g.teacher_id = auth.uid() OR public.class_group_caller_role() = 'super_admin')
$function$;

CREATE OR REPLACE FUNCTION public.rename_class_group(p_group uuid, p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  IF public.class_group_managed_by_caller(p_group) IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.display_name_is_valid(p_name) THEN RAISE EXCEPTION 'invalid_group_name' USING ERRCODE = '22023'; END IF;
  UPDATE public.class_groups SET name = p_name WHERE id = p_group;
END;
$function$;

CREATE OR REPLACE FUNCTION public.archive_class_group(p_group uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  IF public.class_group_managed_by_caller(p_group) IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.class_group_members WHERE group_id = p_group;   -- members become groupless at once
  UPDATE public.class_groups SET archived_at = now() WHERE id = p_group;
END;
$function$;

-- Move the given pupils into the group (from any other group). All or nothing: every pupil must be the group teacher's own.
CREATE OR REPLACE FUNCTION public.set_class_group_members(p_group uuid, p_students uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_teacher uuid;
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  v_teacher := public.class_group_managed_by_caller(p_group);
  IF v_teacher IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_students IS NULL OR cardinality(p_students) = 0 OR cardinality(p_students) > 500 OR array_position(p_students, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'invalid_students' USING ERRCODE = '22023';
  END IF;
  SELECT count(DISTINCT p.id) INTO v_n
  FROM   public.profiles p
  WHERE  p.id = ANY (p_students) AND p.role = 'student' AND p.teacher_id = v_teacher;
  IF v_n <> cardinality(ARRAY(SELECT DISTINCT unnest(p_students))) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';   -- an unknown id, a teacher, or another teacher's pupil
  END IF;
  INSERT INTO public.class_group_members (group_id, student_id)
  SELECT p_group, s FROM (SELECT DISTINCT unnest(p_students) AS s) x
  ON CONFLICT (student_id) DO UPDATE SET group_id = EXCLUDED.group_id, added_at = now();
  RETURN v_n;
END;
$function$;

-- Make the given pupils groupless. Each must be the caller's own pupil (or the caller a super_admin).
CREATE OR REPLACE FUNCTION public.remove_from_class_group(p_students uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_role text := public.class_group_caller_role();
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  IF v_role IS NULL OR v_role NOT IN ('teacher', 'super_admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_students IS NULL OR cardinality(p_students) = 0 OR cardinality(p_students) > 500 OR array_position(p_students, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'invalid_students' USING ERRCODE = '22023';
  END IF;
  IF v_role = 'teacher' AND EXISTS (
       SELECT 1 FROM (SELECT DISTINCT unnest(p_students) AS s) x
       WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = x.s AND p.role = 'student' AND p.teacher_id = auth.uid())) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.class_group_members WHERE student_id = ANY (p_students);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- The caller's own non-archived groups with their members (ids; the teacher already sees their pupils' names).
CREATE OR REPLACE FUNCTION public.get_my_class_groups()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  IF public.class_group_caller_role() IS DISTINCT FROM 'teacher' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name,
             'members', coalesce((SELECT jsonb_agg(m.student_id ORDER BY m.student_id) FROM public.class_group_members m WHERE m.group_id = g.id), '[]'::jsonb))
           ORDER BY g.created_at, g.id)
    FROM public.class_groups g WHERE g.teacher_id = auth.uid() AND g.archived_at IS NULL), '[]'::jsonb);
END;
$function$;

-- The teacher surface's one read (js/class-groups/): the caller's own non-archived groups with member counts, and EVERY own
-- pupil with the administrative name (D-395; NULL = not registered yet) and group (NULL = groupless). Teacher only. The login
-- identity the teacher already sees comes from get_teacher_visibility; nothing here is new to the teacher.
CREATE OR REPLACE FUNCTION public.get_class_group_roster()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  IF public.class_group_caller_role() IS DISTINCT FROM 'teacher' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'groups', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name,
               'member_count', (SELECT count(*) FROM public.class_group_members m
                                JOIN public.profiles p ON p.id = m.student_id AND p.teacher_id = g.teacher_id AND p.role = 'student'
                                WHERE m.group_id = g.id))
             ORDER BY g.created_at, g.id)
      FROM public.class_groups g WHERE g.teacher_id = auth.uid() AND g.archived_at IS NULL), '[]'::jsonb),
    'students', coalesce((
      SELECT jsonb_agg(jsonb_build_object('student_id', p.id, 'display_name', p.display_name,
               'group_id', (SELECT m.group_id FROM public.class_group_members m
                            JOIN public.class_groups g ON g.id = m.group_id AND g.archived_at IS NULL AND g.teacher_id = auth.uid()
                            WHERE m.student_id = p.id))
             ORDER BY p.id)
      FROM public.profiles p WHERE p.teacher_id = auth.uid() AND p.role = 'student'), '[]'::jsonb));
END;
$function$;

-- D-392's ONE social class rule, now group-based.
CREATE OR REPLACE FUNCTION public.social_same_class(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM   public.class_group_members ma
    JOIN   public.class_group_members mb ON mb.group_id = ma.group_id
    JOIN   public.class_groups g         ON g.id = ma.group_id AND g.archived_at IS NULL
    JOIN   public.profiles a             ON a.id = ma.student_id
    JOIN   public.profiles b             ON b.id = mb.student_id
    WHERE  ma.student_id = p_a AND mb.student_id = p_b
      AND  a.role = 'student' AND b.role = 'student'
      AND  a.teacher_id = g.teacher_id AND b.teacher_id = g.teacher_id
  );
$function$;

REVOKE ALL ON FUNCTION public.social_same_class(uuid, uuid), public.class_group_caller_role(),
  public.class_group_managed_by_caller(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_class_group(text), public.rename_class_group(uuid, text), public.archive_class_group(uuid),
  public.set_class_group_members(uuid, uuid[]), public.remove_from_class_group(uuid[]), public.get_my_class_groups() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_class_group(text), public.rename_class_group(uuid, text), public.archive_class_group(uuid),
  public.set_class_group_members(uuid, uuid[]), public.remove_from_class_group(uuid[]), public.get_my_class_groups() TO authenticated;
REVOKE ALL ON FUNCTION public.get_class_group_roster() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_class_group_roster() TO authenticated;
