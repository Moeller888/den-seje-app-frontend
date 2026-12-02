-- D-389: Nattekappe — the shop's first paid special garment, for the new figure (Northstar) only.
--
-- 1. One shop item, bought, owned, equipped and removed through the shop's existing tables and functions (shop_items, user_items,
--    purchase_item, equip_item, unequip_item) in the existing "back" slot:
--      id 'cape-nattekappe', name 'Nattekappe', price 600 (owner, 2026-12-01), rarity 'rare', type 'avatar', slot 'back', layer -1,
--      image_url /assets/avatar-northstar-cape/nattekappe-back-v1.png (the owner-approved variant B layer, byte for byte, bound by sha256
--      in tools/avatar/fixtures/northstar-cape-d389/approval-nattekappe-v1.json), data {"figure": "northstar", "decision": "D-389"}.
-- 2. purchase_item and equip_item: an item whose data.figure is 'northstar' can be bought and put on only by a pupil who uses the new
--    figure (avatar_identity->'northstar' is a JSON object, as js/avatar-layers.js usesNorthstarFigure); otherwise 'requires_northstar'
--    and nothing changes. Every other item and every other rule is unchanged: both bodies are copied verbatim from 20260513000000
--    (purchase_item) and 20260521000000 (equip_item), which are also production's definitions today (pg_get_functiondef md5
--    50ccc2d6d7e3f5ca9a1b65a5a879991c and 8be8f548d018f88bdcba71362c7d59c8, read 2026-12-01); only the figure lookup and check are added.
--    CREATE OR REPLACE keeps owner, SECURITY DEFINER and grants. unequip_item is unchanged: a pupil can always take it off.
--
-- Hidden in the frontend by default (NORTHSTAR_CAPE = false): only a browser that opts in (?northstarkappe=1) shows the card. A figure
-- switch never buys anything: only purchase_item writes user_items. NOT applied in production (D-110: apply_migration only with the
-- owner's separate authorisation for this file).
--
-- The INSERT fails if the id exists already (primary key): then nothing in this file is applied.
--
-- ROLLBACK: restore purchase_item from 20260513000000 and equip_item from 20260521000000. Keep the row while anyone owns the cape
-- (user_items rows reference its id); remove it only when no one does:
--   DELETE FROM public.shop_items s WHERE s.id = 'cape-nattekappe'
--     AND NOT EXISTS (SELECT 1 FROM public.user_items u WHERE u.item_id = s.id);

INSERT INTO public.shop_items (id, name, price, type, rarity, slot_type, layer_order, image_url, data)
VALUES ('cape-nattekappe', 'Nattekappe', 600, 'avatar', 'rare', 'back', -1,
        '/assets/avatar-northstar-cape/nattekappe-back-v1.png',
        '{"figure": "northstar", "decision": "D-389"}'::jsonb);

CREATE OR REPLACE FUNCTION public.purchase_item(p_item_id TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   UUID    := auth.uid();
  v_price     INTEGER;
  v_figure    TEXT;
  v_remaining INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  -- Verify item exists and get price (D-389: and the figure it is made for, if any).
  SELECT price, data->>'figure' INTO v_price, v_figure
  FROM public.shop_items
  WHERE id = p_item_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found';
  END IF;

  -- Verify not already owned.
  IF EXISTS (
    SELECT 1 FROM public.user_items
    WHERE user_id = v_user_id AND item_id = p_item_id
  ) THEN
    RAISE EXCEPTION 'already_owned';
  END IF;

  -- D-389: an item made for the new figure only is sold only to a pupil who uses the new figure.
  IF v_figure = 'northstar' AND NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_user_id AND jsonb_typeof(avatar_identity -> 'northstar') = 'object'
  ) THEN
    RAISE EXCEPTION 'requires_northstar';
  END IF;

  -- Atomic decrement: WHERE coins >= v_price is the overdraft guard.
  -- If the student has insufficient coins OR no student_progress row,
  -- no row is updated and RETURNING INTO leaves v_remaining as NULL.
  UPDATE public.student_progress
  SET coins = coins - v_price
  WHERE student_id = v_user_id
    AND coins >= v_price
  RETURNING coins INTO v_remaining;

  IF v_remaining IS NULL THEN
    RAISE EXCEPTION 'insufficient_coins';
  END IF;

  -- Insert ownership record in the same transaction.
  INSERT INTO public.user_items (user_id, item_id)
  VALUES (v_user_id, p_item_id);

  RETURN json_build_object('remaining_coins', v_remaining);
END;
$$;

CREATE OR REPLACE FUNCTION public.equip_item(p_item_id TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_slot    TEXT;
  v_figure  TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_items
    WHERE user_id = v_user_id AND item_id = p_item_id
  ) THEN
    RAISE EXCEPTION 'Item not owned';
  END IF;

  SELECT slot_type, data->>'figure' INTO v_slot, v_figure
  FROM public.shop_items
  WHERE id = p_item_id;

  IF v_slot IS NULL THEN
    RAISE EXCEPTION 'Item has no slot';
  END IF;

  -- D-389: an item made for the new figure only is put on only by a pupil who uses the new figure.
  IF v_figure = 'northstar' AND NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_user_id AND jsonb_typeof(avatar_identity -> 'northstar') = 'object'
  ) THEN
    RAISE EXCEPTION 'requires_northstar';
  END IF;

  UPDATE public.profiles
  SET equipped_slots = COALESCE(equipped_slots, '{}'::jsonb) || jsonb_build_object(v_slot, p_item_id)
  WHERE id = v_user_id;

  RETURN json_build_object('slot', v_slot);
END;
$$;
