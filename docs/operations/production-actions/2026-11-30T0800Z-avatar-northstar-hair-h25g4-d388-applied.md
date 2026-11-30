---
time: 2026-11-30T08:00:40Z
session: dda698b8
action: D-388 — 20261126154317_avatar_northstar_hair_h25g4_d388.sql (SHA-256 dbd15736c5caaf1991627379a2262d739f211f1d856b6a2f624e462193c87349) anvendt gennem ét apply_migration-kald med navnet avatar_northstar_hair_h25g4_d388; filens indhold ordret fra merge-committen 28da8526 (merge af #762)
go: Ejerens godkendelse 2026-11-30 i session dda698b8 ("Jeg godkender derefter anvendelse af migration 20261126154317. Kontrollér, at den ikke allerede er anvendt, at produktionens valideringsfunktion matcher det forventede udgangspunkt, og at ændringen kun udvider hårlisten og fejlteksten. Stop ved uventede forskelle."). Godkendelsen omfattede ikke andre migrationer
---

## Skrivninger

- `public.validate_avatar_identity()` er erstattet (`CREATE OR REPLACE`).
  - `northstar.hair` må nu også være én af de seks værdier `h25v5-grey`, `h25v5-brown`, `h25d5-grey`, `h25d5-brown`, `h25d4-grey` og `h25d4-brown`, og fejlteksten nævner dem.
  - Alle andre regler er ordret som `20261125113412` (D-387).
- Migrationsloggen fik én række, `20261130080040 avatar_northstar_hair_h25g4_d388`.
- Ingen rækker, andre funktioner, triggere, rettigheder, flag eller secrets er ændret. Ingen andre migrationer er anvendt.

**Kaldets tekst** er filens fulde indhold, byte for byte, inklusive de indledende kommentarer.

## Kontrol

**Kontrol af indholdet før kaldet:**
- Filen på main (`28da8526`) er byte for byte den samme som i den godkendte head `2b75ca3e` og på disken (SHA-256 ovenfor).
- `diff` mod D-387's `20261125113412` (uden kommentarlinjer) viser kun to linjer: hårlisten og fejlteksten. Begge steder er præcis de seks nye værdier tilføjet til sidst. Migrationen udvider altså kun de tilladte hårvalg og fejlteksten, som D-388 beskriver.

**Læsende forhåndskontrol umiddelbart før kaldet:**
- Projektet var `tjzbehwfagiwpwodsgwg`.
- Ledgeren havde ingen post for filen (0 rækker), så migrationen var ikke anvendt.
- Den seneste post var `20261130074958 m5_b_storage_backup_read_policy` fra backup-sporet (M5 DEL B), anvendt kort forinden i en anden session. Den rører hverken avatarfunktionerne eller triggeren. Avatarfunktionens fingeraftryk var uændret, så der var ingen uventet forskel for D-388.
- Live `validate_avatar_identity` havde md5 `635d2535ec73ff22ff319036081ecdea`, D-387's udgave og det forventede udgangspunkt.
- `set_avatar_northstar(p_choice jsonb)` havde md5 `43ae34bde9bd2d5d48170c5ef8724d20`.
- Én trigger kaldte `validate_avatar_identity` (`validate_avatar_identity`, aktiv, definitionens md5 `7fc2762705f7b9f4ae855ba16cdcce6c`).
- 0 profiler havde en G4-frisure.

**Kaldet:** ét `apply_migration`. Svaret var `{"success":true}`.

**Læsende efterkontrol:**
- Ledgerposten `20261130080040 avatar_northstar_hair_h25g4_d388` findes og er den seneste.
- Funktionsdefinitionen har md5 `96f4b21e5d3db1c51b0ae2aeeaf493b5`, og alle seks nye værdier står i listen sammen med de tidligere.
- Definitionen er byte for byte filens funktion (linje 20–90). Den eneste forskel er sætningens afsluttende semikolon, som `pg_get_functiondef` ikke medtager. Uden det har filens funktion samme md5.
- Uændret:
  - `set_avatar_northstar(p_choice jsonb)` (md5 `43ae34bde9bd2d5d48170c5ef8724d20`);
  - den ene trigger (md5 `7fc2762705f7b9f4ae855ba16cdcce6c`).
- 0 profiler havde en G4-frisure.

**Virkning:** ingen for eleverne. Kortene var skjult (`NORTHSTAR_HAIR_H25G4 = false` live), så kun en browser med tilvalget kunne vælge G4. Accepten er bevist ved produktionsprøven med testeleven, se `2026-11-30T0801Z-d388-g4-trial-test-pupil.md`.
