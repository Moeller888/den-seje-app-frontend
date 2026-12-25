-- SEC-KEY-01 spor D / P6 — e2e_reset_self() og e2e_whoami(): prod-E2E uden privilegeret nøgle.
--
-- STATUS: NOT_IN_PRODUCTION. Must not be applied without a separate owner GO for exactly this
-- migration (apply_migration, D-110; `supabase db push` is forbidden).
--
-- WHY. Prod E2E in GitHub Actions resets its four test accounts with a privileged key. This file
-- gives each MARKED test account a way to reset ITS OWN test state while logged in as itself, so
-- that the privileged key can later be removed from GitHub (separate steps, separate GO).
--
-- SECURITY MODEL
--   * Only oneself. No user parameter: the target is always the caller (auth.uid()). The pupil→teacher
--     relation is READ from the closed registry, never from the caller.
--   * Two independent sources of the test privilege, both required:
--       1. auth.users.raw_app_meta_data.laerlig_e2e = {"v":1,"slot":<0..3>,"kind":<kind>} EXACTLY
--          (app_metadata is writable only with a privileged key or by the owner, never by the user);
--       2. a row in private.e2e_accounts (user_id, slot, kind, enabled = true), maintained by the
--          owner only. A trigger refuses a row whose account does not carry the matching marker.
--     The JWT's claims are NOT a source: the DB truth is read on every call.
--   * profiles.role must equal the kind's expected role.
--   * No free values: one server-defined fixture, 'baseline' = what the suite's global setup does
--     today (delete own question_instances; set the pupil baseline on own profile), plus restoring
--     teacher_id to the slot's teacher from the registry.
--   * Fail closed: every refusal raises a fixed code before any write; one statement, one transaction.
--     Concurrent calls by the same account are serialised by a row lock on its own profile.
--   * search_path = '' everywhere, fully qualified names, no dynamic SQL.
--
-- LEAST PRIVILEGE (owner requirement: no postgres-owned business logic). Three layers:
--   1. e2e_reset_owner — NOLOGIN, NOINHERIT, NOBYPASSRLS, no attributes. It owns the functions that
--      carry the logic (schema e2e_impl), and holds only: column-level SELECT/UPDATE on the profile
--      columns the fixture writes, SELECT on the registry, INSERT on the audit log, DELETE (and nothing
--      else) on question_instances, and EXECUTE on the three read-only helpers below. Every one of
--      those tables has an RLS policy FOR this role limited to
--      the caller's own rows (and, for profiles SELECT, the registry's accounts). A logic error can therefore not reach another user's data:
--      RLS and the column grants stop it independently of the function body.
--   2. Three postgres-owned, READ-ONLY helpers in the closed schema `private` (SECURITY DEFINER,
--      no write, EXECUTE only for e2e_reset_owner). They exist because the auth schema's USAGE cannot
--      be delegated by the migration role (production: auth USAGE for postgres is not grantable):
--        private.e2e_uid()               = auth.uid()                      (no parameter)
--        private.e2e_marker_self()       = the CALLER's own marker         (no parameter)
--        private.e2e_marker_of(uuid)     = a marker, ONLY for a registered account
--      No postgres-owned code writes data.
--   3. public.e2e_reset_self / public.e2e_whoami are SECURITY INVOKER wrappers (no privilege of their
--      own) so PostgREST exposes them; EXECUTE only for authenticated. The functions with privileges
--      cannot live in public: PostgreSQL requires the new owner of a function to have CREATE on its
--      schema, and CREATE on public must not be given to anyone.
--
-- ROLLBACK (only with its own GO), in this order:
--   DROP FUNCTION IF EXISTS public.e2e_reset_self(text);
--   DROP FUNCTION IF EXISTS public.e2e_whoami();
--   DROP SCHEMA IF EXISTS e2e_impl CASCADE;          -- the three functions owned by e2e_reset_owner
--   DROP POLICY IF EXISTS e2e_reset_owner_delete_own ON public.question_instances;
--   DROP POLICY IF EXISTS e2e_reset_owner_delete_own_guard ON public.question_instances;
--   REVOKE ALL ON public.question_instances FROM e2e_reset_owner;
--   DROP POLICY IF EXISTS e2e_reset_owner_select ON public.profiles;
--   DROP POLICY IF EXISTS e2e_reset_owner_update ON public.profiles;
--   REVOKE ALL ON public.profiles FROM e2e_reset_owner;
--   DROP SCHEMA IF EXISTS private CASCADE;
--   DROP ROLE IF EXISTS e2e_reset_owner;

-- ── The owner role ─────────────────────────────────────────────────────────────────────────────
CREATE ROLE e2e_reset_owner NOLOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- The migration role (postgres, as for every migration in this project) may SET ROLE to it —
-- PostgreSQL requires that to hand a function over to it — and never inherits its rights.
-- The role is NAMED on purpose: `GRANT <role> TO CURRENT_USER` crashes the backend (signal 11) on
-- Supabase's Postgres image 17.6.1.106 (found on the isolated stack, 2026-12-23); `TO postgres` does not.
GRANT e2e_reset_owner TO postgres WITH INHERIT FALSE, SET TRUE;

-- ── Closed schema: registry, audit log, helpers ────────────────────────────────────────────────
CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO e2e_reset_owner;

CREATE TABLE private.e2e_accounts (
  user_id    uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  slot       integer     NOT NULL CHECK (slot BETWEEN 0 AND 3),
  kind       text        NOT NULL CHECK (kind IN ('primary', 'teacher', 'student2', 'owner')),
  enabled    boolean     NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slot, kind)
);
ALTER TABLE private.e2e_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.e2e_accounts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.e2e_accounts FROM PUBLIC;

CREATE TABLE private.e2e_reset_log (
  id      bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid        NOT NULL,
  fixture text        NOT NULL,
  at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.e2e_reset_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.e2e_reset_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.e2e_reset_log FROM PUBLIC;

-- The migration role owns both tables and maintains the registry (owner SQL). FORCE RLS applies to
-- the table owner too, so the owner's own maintenance needs an explicit policy.
CREATE POLICY e2e_accounts_maintainer ON private.e2e_accounts TO postgres USING (true) WITH CHECK (true);
CREATE POLICY e2e_reset_log_maintainer ON private.e2e_reset_log TO postgres USING (true) WITH CHECK (true);

-- Registry rows only for accounts that ALREADY carry the exact marker for the same slot and kind.
CREATE FUNCTION private.e2e_accounts_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_marker jsonb;
BEGIN
  SELECT u.raw_app_meta_data -> 'laerlig_e2e' INTO v_marker FROM auth.users u WHERE u.id = NEW.user_id;
  -- Type first, in its own IF: jsonb_object_keys is only ever reached for an object.
  IF v_marker IS NULL OR jsonb_typeof(v_marker) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH' USING ERRCODE = '23514';
  END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_marker) AS k) IS DISTINCT FROM ARRAY['kind', 'slot', 'v']
     OR (v_marker -> 'v') IS DISTINCT FROM '1'::jsonb
     OR (v_marker -> 'slot') IS DISTINCT FROM to_jsonb(NEW.slot)
     OR (v_marker -> 'kind') IS DISTINCT FROM to_jsonb(NEW.kind) THEN
    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.e2e_accounts_check() FROM PUBLIC;
CREATE TRIGGER e2e_accounts_marker_check
  BEFORE INSERT OR UPDATE ON private.e2e_accounts
  FOR EACH ROW EXECUTE FUNCTION private.e2e_accounts_check();

CREATE FUNCTION private.e2e_uid() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT auth.uid() $$;

CREATE FUNCTION private.e2e_marker_self() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT u.raw_app_meta_data -> 'laerlig_e2e' FROM auth.users u WHERE u.id = auth.uid() $$;

CREATE FUNCTION private.e2e_marker_of(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT u.raw_app_meta_data -> 'laerlig_e2e'
        FROM auth.users u JOIN private.e2e_accounts a ON a.user_id = u.id
       WHERE u.id = p_user $$;

REVOKE ALL ON FUNCTION private.e2e_uid() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.e2e_marker_self() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.e2e_marker_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.e2e_uid() TO e2e_reset_owner;
GRANT EXECUTE ON FUNCTION private.e2e_marker_self() TO e2e_reset_owner;
GRANT EXECUTE ON FUNCTION private.e2e_marker_of(uuid) TO e2e_reset_owner;

-- ── The owner role's data rights: column grants + RLS limited to the caller ────────────────────
GRANT SELECT ON TABLE private.e2e_accounts TO e2e_reset_owner;
CREATE POLICY e2e_reset_owner_read ON private.e2e_accounts FOR SELECT TO e2e_reset_owner USING (true);
GRANT INSERT (user_id, fixture) ON TABLE private.e2e_reset_log TO e2e_reset_owner;
CREATE POLICY e2e_reset_owner_append ON private.e2e_reset_log FOR INSERT TO e2e_reset_owner
  WITH CHECK (user_id = private.e2e_uid());

GRANT SELECT (id, role) ON TABLE public.profiles TO e2e_reset_owner;
GRANT UPDATE (selected_grade, placement_band, current_band, active_domains, avatar_identity, teacher_id)
  ON TABLE public.profiles TO e2e_reset_owner;
CREATE POLICY e2e_reset_owner_select ON public.profiles FOR SELECT TO e2e_reset_owner
  USING (id = private.e2e_uid() OR id IN (SELECT a.user_id FROM private.e2e_accounts a));
CREATE POLICY e2e_reset_owner_update ON public.profiles FOR UPDATE TO e2e_reset_owner
  USING (id = private.e2e_uid()) WITH CHECK (id = private.e2e_uid());

-- question_instances: DELETE and NOTHING else — no SELECT on any column, no INSERT/UPDATE. Without a
-- SELECT privilege the role cannot run a DELETE that reads the table (WHERE, RETURNING, USING or a
-- sub-select are refused with "permission denied"), so it gains no read of any row or column and no
-- delete-as-oracle. Its only possible statement is `DELETE FROM public.question_instances WHERE true`
-- (a constant condition that reads no column, so it needs no SELECT; the WHERE itself is required
-- because Supabase preloads pg-safeupdate for PostgREST's login role, which refuses a DELETE without
-- WHERE — found on the isolated real stack 2026-12-25), and which rows that reaches is decided by RLS alone, through TWO independent policies that both
-- limit it to the caller's own rows: a PERMISSIVE one (without it nothing is deletable) and a
-- RESTRICTIVE one (ANDed with every permissive policy, so it still holds if a permissive policy for
-- this role were ever loosened). Both name e2e_reset_owner only, so no other role's access changes;
-- RLS is enabled on the table and the role has NOBYPASSRLS and does not own it. The table's triggers
-- fire on INSERT/UPDATE only, so no trigger runs with this role's rights. Reviewed in
-- tests/unit/question-instances-read-scope.test.mjs (REVIEWED_LATER_DELETE_ONLY).
GRANT DELETE ON TABLE public.question_instances TO e2e_reset_owner;
CREATE POLICY e2e_reset_owner_delete_own ON public.question_instances AS PERMISSIVE FOR DELETE TO e2e_reset_owner
  USING (student_id = private.e2e_uid());
CREATE POLICY e2e_reset_owner_delete_own_guard ON public.question_instances AS RESTRICTIVE FOR DELETE TO e2e_reset_owner
  USING (student_id = private.e2e_uid());

-- ── The logic: schema owned by the migration role, functions handed over to e2e_reset_owner ─────
-- The owner role gets CREATE on e2e_impl only for the ownership transfer (PostgreSQL requires the new
-- owner to have CREATE on the schema) and loses it again below: it ends up owning the three
-- functions and nothing else — not the schema, no CREATE anywhere.
CREATE SCHEMA e2e_impl;
REVOKE ALL ON SCHEMA e2e_impl FROM PUBLIC;
GRANT USAGE ON SCHEMA e2e_impl TO e2e_reset_owner, authenticated;

CREATE FUNCTION e2e_impl.caller(OUT user_id uuid, OUT slot integer, OUT kind text)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_uid    uuid := private.e2e_uid();
  v_marker jsonb;
  v_role   text;
BEGIN
  user_id := NULL; slot := NULL; kind := NULL;
  IF v_uid IS NULL THEN RETURN; END IF;

  v_marker := private.e2e_marker_self();
  IF v_marker IS NULL OR jsonb_typeof(v_marker) IS DISTINCT FROM 'object' THEN
    RETURN;
  END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_marker) AS k) IS DISTINCT FROM ARRAY['kind', 'slot', 'v'] THEN
    RETURN;
  END IF;
  IF (v_marker -> 'v') IS DISTINCT FROM '1'::jsonb THEN
    RETURN;
  END IF;
  -- Explicit type check of slot/kind. Defence in depth: the exact jsonb equality with the registry row
  -- below would refuse a wrong type as well (documented equivalent mutant, with proof, in the tests).
  IF jsonb_typeof(v_marker -> 'slot') IS DISTINCT FROM 'number'
     OR jsonb_typeof(v_marker -> 'kind') IS DISTINCT FROM 'string' THEN
    RETURN;
  END IF;

  SELECT a.slot, a.kind INTO slot, kind
    FROM private.e2e_accounts a
   WHERE a.user_id = v_uid
     AND a.enabled
     AND to_jsonb(a.slot) = v_marker -> 'slot'
     AND to_jsonb(a.kind) = v_marker -> 'kind';
  IF kind IS NULL THEN slot := NULL; RETURN; END IF;

  SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_uid;
  IF v_role IS DISTINCT FROM (CASE kind WHEN 'primary' THEN 'student' WHEN 'student2' THEN 'student'
                                        WHEN 'teacher' THEN 'teacher' WHEN 'owner' THEN 'teacher' END) THEN
    slot := NULL; kind := NULL; RETURN;
  END IF;

  user_id := v_uid;
END;
$$;
REVOKE ALL ON FUNCTION e2e_impl.caller() FROM PUBLIC;

CREATE FUNCTION e2e_impl.whoami() RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM e2e_impl.caller();
  IF c.user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  RETURN jsonb_build_object('ok', true, 'kind', c.kind, 'slot', c.slot);
END;
$$;
REVOKE ALL ON FUNCTION e2e_impl.whoami() FROM PUBLIC;

CREATE FUNCTION e2e_impl.reset_self(p_fixture text) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c              record;
  v_teacher_id   uuid;
  v_teacher_kind text;
BEGIN
  -- 4.2.1 session
  IF private.e2e_uid() IS NULL THEN
    RAISE EXCEPTION 'E2E_NO_SESSION' USING ERRCODE = '42501';
  END IF;
  -- 4.2.2–4.2.4 marker + registry + role
  SELECT * INTO c FROM e2e_impl.caller();
  IF c.user_id IS NULL OR c.user_id IS DISTINCT FROM private.e2e_uid() THEN
    RAISE EXCEPTION 'E2E_NOT_A_TEST_ACCOUNT' USING ERRCODE = '42501';
  END IF;
  -- 4.2.5 fixed fixture list (compared as a value; never interpolated)
  IF p_fixture IS NULL OR p_fixture NOT IN ('baseline') THEN
    RAISE EXCEPTION 'E2E_UNKNOWN_FIXTURE' USING ERRCODE = '22023';
  END IF;

  -- Serialise concurrent calls by the same account: the second waits here until the first commits.
  PERFORM 1 FROM public.profiles p WHERE p.id = c.user_id FOR UPDATE;

  IF p_fixture = 'baseline' THEN
    IF c.kind NOT IN ('primary', 'student2') THEN
      RAISE EXCEPTION 'E2E_FIXTURE_NOT_FOR_KIND' USING ERRCODE = '22023';
    END IF;

    -- The slot's teacher (primary → owner, student2 → teacher), from the closed registry only, and
    -- only if that teacher is itself a valid marked teacher account.
    v_teacher_kind := CASE c.kind WHEN 'primary' THEN 'owner' ELSE 'teacher' END;
    SELECT a.user_id INTO v_teacher_id
      FROM private.e2e_accounts a
      JOIN public.profiles p ON p.id = a.user_id
     WHERE a.slot = c.slot
       AND a.kind = v_teacher_kind
       AND a.enabled
       AND p.role = 'teacher'
       AND private.e2e_marker_of(a.user_id)
           = jsonb_build_object('v', 1, 'slot', c.slot, 'kind', v_teacher_kind);
    IF v_teacher_id IS NULL THEN
      RAISE EXCEPTION 'E2E_SLOT_TEACHER_MISSING' USING ERRCODE = '42501';
    END IF;

    -- No row filter on purpose: the role has no SELECT on the table, so it cannot filter. The two RLS
    -- policies above limit this statement to the caller's own rows (proven in T-22/T-23). `WHERE true`
    -- reads no column; it only satisfies pg-safeupdate, which Supabase preloads for PostgREST's role.
    DELETE FROM public.question_instances WHERE true;

    UPDATE public.profiles p
       SET selected_grade  = 9,
           placement_band  = 2,
           current_band    = NULL,
           active_domains  = NULL,
           avatar_identity = jsonb_build_object(
             'v', 1,
             'body_type', 'neutral',
             'hairstyle', 'default',
             'chosen_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
           teacher_id      = v_teacher_id
     WHERE p.id = c.user_id;
  END IF;

  INSERT INTO private.e2e_reset_log (user_id, fixture) VALUES (c.user_id, p_fixture);

  RETURN jsonb_build_object('ok', true, 'fixture', p_fixture, 'kind', c.kind, 'slot', c.slot);
END;
$$;
REVOKE ALL ON FUNCTION e2e_impl.reset_self(text) FROM PUBLIC;

-- Rights first (only the owner may change them, and after the transfer that is no longer this
-- role); ALTER OWNER keeps the ACL, with the new owner as grantor (asserted by the tests).
REVOKE ALL ON FUNCTION e2e_impl.caller() FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION e2e_impl.reset_self(text) TO authenticated;
GRANT EXECUTE ON FUNCTION e2e_impl.whoami() TO authenticated;
GRANT CREATE ON SCHEMA e2e_impl TO e2e_reset_owner;
ALTER FUNCTION e2e_impl.caller() OWNER TO e2e_reset_owner;
ALTER FUNCTION e2e_impl.whoami() OWNER TO e2e_reset_owner;
ALTER FUNCTION e2e_impl.reset_self(text) OWNER TO e2e_reset_owner;
REVOKE CREATE ON SCHEMA e2e_impl FROM e2e_reset_owner;

-- ── PostgREST surface: invoker wrappers with no privilege of their own ─────────────────────────
CREATE FUNCTION public.e2e_reset_self(p_fixture text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN RETURN e2e_impl.reset_self(p_fixture); END; $$;

CREATE FUNCTION public.e2e_whoami() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$ BEGIN RETURN e2e_impl.whoami(); END; $$;

REVOKE ALL ON FUNCTION public.e2e_reset_self(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.e2e_reset_self(text) FROM anon, service_role;
GRANT EXECUTE ON FUNCTION public.e2e_reset_self(text) TO authenticated;
REVOKE ALL ON FUNCTION public.e2e_whoami() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.e2e_whoami() FROM anon, service_role;
GRANT EXECUTE ON FUNCTION public.e2e_whoami() TO authenticated;
