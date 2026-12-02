---
time: 2026-12-01T15:45:15Z
session: dda698b8
action: D-389 — én afgrænset produktionsprøve af Nattekappe med projektets testelev (kontoen bag `TEST_STUDENT_EMAIL`, id 9e540ffa-5eff-4f64-b19b-d4705d5b80c6) og butikkens eget tilvalg `?northstarkappe=1` i testbrowseren alene, mod den levende kode i Chromium. Ejeren satte saldoen mellem browserfaserne med gennemgåede SQL-stykker; gendannelsen blev kørt gennem en ejergodkendt engangsundtagelse i Lærlig-guarden
go: Ejerens godkendelse 2026-12-01 i session dda698b8 (afgrænset produktionsprøve via ?northstarkappe=1 af køb til 600, for lille saldo, dobbeltkøb, Udstyr og Fjern, bevaret tøj og hår, genindlæsning og nyt login, Avatar, Hub og quiz og den gamle figur; testkontoens saldo, ejerskab, udstyr og avatarvalg gendannes, ingen andre elever ændres). 2026-12-02 godkendte ejeren den manuelle SQL-vej, et nyt forsøg fra et nyt udgangspunkt, gendannelse til 53 471 mønter med dagens belønning bevaret, og en snæver guardundtagelse til netop gendannelsens SQL med dialog og logning
---

## Skrivninger

Kun testelevens egne rækker er ændret, og alle er gendannet bagefter.

- **`student_progress.coins`:**
  - SQL-stykker kørt af ejeren i Supabase SQL-editoren;
  - købet gennem butikken (`buy-item`);
  - dagens daglige belønning (se forsøg 1);
  - gendannelsen.
- **`user_items`:** én række for `cape-nattekappe`, købt i fase B og slettet ved gendannelsen.
- **`profiles.equipped_slots`:** gennem `equip_item` og `unequip_item` med elevens egen session. Sat til `{}` ved gendannelsen.
- **`profiles.avatar_identity`:** gennem `set_avatar_northstar` med elevens egen session. Sat til den registrerede værdi ved gendannelsen.
- **`daily_login_rewards`:** Hub hentede dagens belønning ved et login 2026-12-02. Rækken blev bevaret efter ejerens valg.

Ingen andre konti, tabeller, funktioner, flag eller secrets er ændret. `NORTHSTAR_CAPE` var `false` live under hele prøven.

Hvert SQL-stykke var én transaktion, der kun rammede testkontoens id og `cape-nattekappe`. Det kontrollerede rolle, saldo, ejerskab, udstyr, avatarvalg og belønningsrækken samt et fingeraftryk af kontoens 9 andre varer. Hver ændring skulle ramme præcis det forventede antal rækker, og ved en uventet tilstand stoppede stykket uden ændringer. Stykkerne blev afprøvet lokalt i PGlite, også i afbrydelsestilfælde, før de blev kørt.

Browserfaserne kørte i en lokal Playwright-fil uden for repositoryet. Filen læste kontoen fra den lokale `.env` uden at udskrive den og kørte i Chromium med én worker og 0 genforsøg.

## Forløb

| Tid (UTC) | Trin | Resultat |
|---|---|---|
| 2026-12-01 15:45:15 | Registrering, kun læsning | saldo 53 431; kappe ikke ejet; 9 andre varer (md5 `5ed18b79…`); `equipped_slots` `{}`; `avatar_identity` `{"v":1,"body_type":"neutral","chosen_at":"2026-10-30T14:55:59.182Z","hairstyle":"default","skin_tone":"medium"}` (dagens figur, render-sti `r2`) |
| 2026-12-01 15:46:12 | Saldoændring via `execute_sql` | **Blokeret af Lærlig-guarden** (kun læsning tilladt). Intet ændret. Ejeren valgte den manuelle vej |
| 2026-12-02 før 07:50:35 | Ejerens SQL 1, første forsøg | Fejlede (`22P02`): et linjeskift blev indsat i en lang JSON-linje ved indsætning. Transaktionen blev rullet tilbage, intet ændret. Stykkerne blev skrevet om med korte linjer og `jsonb_build_object` |
| 2026-12-02 før 07:55:46 | Ejerens SQL 1 | saldo 53 431 → 599 |
| 2026-12-02 07:56:08 | Fase A, forsøg 1 | **Stoppet.** Login lander på Hub, og Hub hentede dagens belønning (+40) lige efter den første saldoaflæsning. Saldoen blev 639, og belønningsrækken blev 2026-12-02/767. Nået: kortet var skjult uden tilvalg; butikken viste forklaringen og »Skift figur først«; `purchase_item` blev afvist med `requires_northstar` |
| 2026-12-02 før 08:03:04 | Ejerens gendannelse (tilpasset SQL 3) | saldo 639 → 53 471 (ejerens valg: dagens belønning bevares); udstyr og avatarvalg sat til det registrerede |
| 2026-12-02 08:05 | Nyt udgangspunkt, læst | saldo 53 471; kappe ikke ejet; `{}`; registreret avatarvalg; 9 varer; belønning 2026-12-02/767 |
| 2026-12-02 før 08:14:35 | Ejerens SQL 1 | saldo 53 471 → 599 |
| 2026-12-02 08:14:57 | Fase A | **Bestod**, se nedenfor |
| 2026-12-02 før 08:19:50 | Ejerens SQL 2 | saldo 599 → 53 471 |
| 2026-12-02 08:20:09 | Fase B | **Bestod**, se nedenfor |
| 2026-12-02 08:29:13 | Gendannelse (SQL 3) via `execute_sql` gennem guardens engangsundtagelse | Ejeren godkendte i dialogen. Guardens log viser `ASK` med SQL'ens sha256 `2df88381…bd13158` |
| 2026-12-02 08:30:53 | Kontrol V | **Bestod**, se nedenfor |

**Den daglige belønning:** fra forsøg 2 ventede prøvefilen efter hvert login og hvert Hub-besøg på Hubs kald til `claim_daily_reward`. Svaret skulle være `already_claimed`, og belønningsrækken (2026-12-02/767) og saldoen blev kontrolleret, før prøven gik videre. Alle tre SQL-stykker krævede samme belønningsrække og ændrede den ikke.

## Kontrol

**Fase A bestod (saldo 599):**
- Uden tilvalg var kappen skjult: 17 kort, intet kappekort.
- Med tilvalg viste butikken forklaringen, kun »Skift figur først« og 600 på dagens figur.
- `purchase_item` blev afvist med `requires_northstar`, og intet blev købt.
- Figurskiftet til den nye figur (K07, `h25d5-brown`) købte intet.
- Butikkens købsknap gav »Ikke nok mønter!«, og saldo og ejerskab var uændrede.

**Fase B bestod (saldo 53 471):**
- Købet gennem butikken lykkedes: saldo 52 871 og ét ejerskab.
- Gentaget køb blev afvist med `already_owned`, og butikken viste »Ejet« efter genindlæsning.
- »Udstyr« gav `{"back":"cape-nattekappe"}`. Tøj og frisure var uændrede.
- Efter genindlæsning blev kappen tegnet bag den nye figur.
- Et nyt login i en frisk browser uden tilvalg tegnede den nye figur med kappen bag sig og samme tøj på Avatar, Hub og i quizzen. Efter Hub-besøget var belønningssvaret `already_claimed` og saldoen 52 871.
- »Fjern« gav `{}`.
- Tilbage på dagens figur var »Udstyr« slået fra med »Skift til den nye figur for at bære Nattekappe.«, og `equip_item` blev afvist med `requires_northstar`.

**Gendannelse og kontrol V:**

Læst i databasen efter gendannelsen og igen efter kontrol V:

| | Værdi |
|---|---|
| Saldo | 53 471 |
| Kappe ejet | 0 |
| `equipped_slots` | `{}` |
| `avatar_identity` | lig den registrerede |
| Kontoens varer | 9, md5 `5ed18b79…` |
| Belønningsrække | 2026-12-02/767 |
| Ejere / bærere af kappen i alt | 0 / 0 |

Kontrol V i browseren gav samme tilstand efter login, efter genindlæsning og efter et nyt login. Hvert belønningskald svarede `already_claimed`, og dagens avatar blev tegnet med render-sti `r2`.

**Guardundtagelsen** var en engangsundtagelse, som ejeren installerede manuelt efter guardens egen procedure. Den gjaldt kun for præcis gendannelsens SQL (sha256-bundet), kun for projektet `tjzbehwfagiwpwodsgwg` og kun til 2026-12-03 00:00Z, og den gik til ejerens Yes/No-dialog med logning. Ejeren meldte den fjernet 08:33:37Z. Guarden er læst igen og er version 2.0.0 (sha256 `bf081357…`), og guardloggen skriver version 2.0.0 fra 08:33:22Z. Backuppen ligger i `%USERPROFILE%\.claude\backups\2026-12-02-d389-guard\`.

**Saldoen** er nu 53 471 mod de registrerede 53 431 i første forsøg. Forskellen er dagens daglige belønning på 40, som ejeren valgte at bevare.
