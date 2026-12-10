---
time: 2026-12-01T15:44:22Z
session: dda698b8
action: D-389 — 20261201113847_shop_nattekappe_d389.sql (SHA-256 2c9e6d5f7048c2110617a664d1b3afb3346c486f0947ca2f9c46a2c8f856853d) anvendt gennem ét apply_migration-kald med navnet shop_nattekappe_d389; filens indhold ordret fra merge-committen c3ae2092 (merge af #768)
go: Ejerens godkendelse 2026-12-01 i session dda698b8 (merge af #768 med låst head 1ae7e7d9, derefter anvendelse af migration 20261201113847 efter kontrol af, at den ikke var anvendt, og af det forventede udgangspunkt). Godkendelsen omfattede ikke andre migrationer
---

## Skrivninger

- **Én række i `public.shop_items`:**
  - id `cape-nattekappe`, navn »Nattekappe«, pris 600, type `avatar`, sjældenhed `rare`, plads `back`, lagnummer −1;
  - billede `/assets/avatar-northstar-cape/nattekappe-back-v1.png`;
  - `data = {"figure": "northstar", "decision": "D-389"}`.
- **`public.purchase_item(text)` og `public.equip_item(text)`** er erstattet (`CREATE OR REPLACE`). De er ordret de tidligere udgaver plus opslaget af `data->>'figure'` og kontrollen `requires_northstar`. Ejer, `SECURITY DEFINER` og rettigheder er uændrede.
- **Migrationsloggen** fik én række: `20261201154422 shop_nattekappe_d389`.
- **Uændret:** `unequip_item`, triggere, tabeller, rettigheder, flag og secrets. Ingen andre migrationer er anvendt.

**Kaldets tekst** er filens fulde indhold, byte for byte. Filen er den samme i head `1ae7e7d9` og i merge-committen `c3ae2092`.

## Kontrol

**Læsende forhåndskontrol (15:14:56Z):**
- Projektet var `tjzbehwfagiwpwodsgwg`.
- Ledgeren havde ingen post for filen, så migrationen var ikke anvendt.
- `cape-nattekappe` fandtes ikke i `shop_items` (0 rækker).
- Live `purchase_item` havde md5 `50ccc2d6…` og `equip_item` md5 `8be8f548…`. Det er det forventede udgangspunkt, de samme som i `20260513000000` og `20260521000000`.
- Begge var `SECURITY DEFINER` med uændrede rettigheder.

**Kaldet:** ét `apply_migration`, sendt 15:15:22Z gennem guardens godkendelsesdialog. Svaret kom 15:44:23Z og var `{"success":true}`.

**Læsende efterkontrol (15:44:28Z, gentaget 2026-12-02 ~08:35Z):**
- Ledgerposten `20261201154422 shop_nattekappe_d389` findes. Det er den eneste post fra 2026-12-01 og frem.
- Varens række er præcis som ovenfor.
- `purchase_item` har nu md5 `20176c8d483c6cd4a0cb47b02d58a25f` og `equip_item` md5 `a01815c09d809c61b7e3a3a22c27d51a`.
- 0 elever ejer eller bærer kappen.

**Virkning:** ingen for eleverne. Kortet var skjult (`NORTHSTAR_CAPE = false` live), så kun en browser med tilvalget kunne se det. Accepten er bevist ved produktionsprøven med testeleven, se `2026-12-01T1545Z-d389-nattekappe-trial-test-pupil.md`.
