# Notat: hvordan gentagelser kunne foldes i niveaumotoren (kun dokumentation; ingen migration)

**Status:** analyse, 2026-12-02. Ingen kode, ingen migration, ingen aktivering. Alt nedenfor er en
forudsætningsanalyse for en eventuel senere, særskilt ejerbeslutning. Kilderne er repoets migrationer.

## 1. Sådan virker det i dag (verificeret i koden)

- **Én instansrække pr. (elev, opgave).** En gentagelse genåbner den samme `question_instances`-række
  (`repeat_count = repeat_count + 1`, `answered = false`) og overskriver ved besvarelse `was_correct` og
  `answered_at`. Førstegangssvarets dom findes derefter kun i fold-loggen (hvis det nåede at blive foldet).
- **Fold** (`advance_student_level`, 20261029120000) sker dovent, når `get-next-question` henter niveauet:
  - **Låsning:** `student_subject_level` låses `FOR UPDATE`.
  - **Hvilke svar:** besvarede instanser med `repeat_count = 0` folder, men kun automatisk bedømte, ikke-lange og
    ikke-lærerbedømte (`teacher_score IS NULL`), og kun dem uden en række i `student_level_fold_log`.
  - **Rækkefølge:** `answered_at, id`.
  - **Idempotens:** fold-loggens primærnøgle er `question_instance_id` (`ON CONFLICT DO NOTHING`). Et samtidigt
    kald giver intet ekstra trin.
- **Belønning** (D-211, 20261027120000): et rigtigt førstegangssvar giver 10 XP + 5 mønter. En rigtig gentagelse
  giver 2 XP + 1 mønt og tæller hverken i lærerens nøjagtighedstal eller i quest-fremskridt.
- **Spaced repetition / mastery** er inaktiv i produktionen.

**Konsekvens:** den nuværende identitet "én fold pr. instans" kan ikke rumme mere end ét foldet svar pr. opgave.
Fjernes `repeat_count = 0` blot, ville en gentagelse:

1. ikke blive foldet, fordi instansen allerede har en log-række (PK-konflikt), **eller**
2. hvis den første aldrig blev foldet, blive foldet **som om den var førstegangssvaret**, med gentagelsens dom.

Det er præcis det, ordren forbyder: en gentagelse må ikke registreres som et nyt førstegangssvar.

## 2. Der findes allerede en forsøgsidentitet i repoet, men den er parkeret

H5 (`20261101190000_question_attempts_v2_bootstrap.sql` + `…190100_align_grading.sql`) definerer
`question_attempts` med:

- `UNIQUE (question_instance_id, attempt_no)`: én række pr. runde, hvor `attempt_no = repeat_count + 1`;
- `UNIQUE (student_id, submission_id)`: idempotens pr. indsendelse;
- append-only historik pr. runde (dom, bedømmelsestype, status).

H5 og K1 er **ikke anvendt** i produktionen og er parkeret af ejeren (2026-11-05). Den bindende rækkefølge er
bootstrap → align → D-327 → K1 (D-303).

**Anbefaling:** der skal ikke opfindes en ny forsøgsidentitet. Hvis gentagelser nogensinde skal foldes, bør
fold-loggen nøgles på den eksisterende runde-identitet `(question_instance_id, attempt_no)` fra H5. Det
forudsætter, at H5 først er besluttet og anvendt efter sin egen plan. Det er en særskilt ejerbeslutning og ikke
en del af niveaumotor-sporet.

## 3. Krav, en fremtidig løsning skal opfylde

| Område | Krav | Hvordan (skitse, ikke besluttet) |
|---|---|---|
| Idempotens | Ét fold pr. runde, også ved samtidige kald | Log-PK `(question_instance_id, attempt_no)`. Låsen på `student_subject_level` bevares |
| Ikke ny førstegang | En gentagelse er aldrig runde 1 | `attempt_no` kommer fra H5-rækken, aldrig fra instansen. Runde 1 foldes kun med vægt 1 |
| Vægt | R3-C: rigtig gentagelse 0,25, forkert 0,5 | Gemmes som `weight` og `evidence_before/after` (numerisk) i log-rækken, så niveauet kan genberegnes deterministisk |
| Trinregel | Uændret for runde 1 | `answered` (heltal) bevares som i dag. En ny numerisk evidenstæller bruges kun til trinnet; w = 1 overalt giver præcis dagens resultat (testet i simulatoren) |
| XP og mønter | Uændret | Belønning hører til runden i `process_question_attempt`, ikke til fold. Fold læser kun domme |
| Mastery | Uændret | Inaktiv; en ukendt opgaveversion er aldrig evidens (K1-princippet) |
| Statistik | Lærerens nøjagtighedstal tæller kun runde 1 | Uændret, fordi fold-loggen ikke er kilde til lærerstatistik |
| Svarhistorik | Ingen dom overskrives | Rundens dom ligger i `question_attempts`, append-only. Fold læser derfra, ikke fra instansens seneste `was_correct` |
| Lærergodkendelse | Lærerbedømte og lange svar foldes aldrig | Samme filter som i dag (`teacher_score IS NULL`, ikke `long`) |
| Samtidige svar | To runder af samme opgave kan ikke foldes i forkert rækkefølge | Fold i rækkefølgen `(answered_at, question_instance_id, attempt_no)` under rækkelåsen |
| Eksisterende elever | Deres niveau må ikke springe ved aktivering | Ingen tilbagevirkende fold af historiske gentagelser: de har ingen runde-rækker (H5 har ingen backfill). Kun runder efter aktivering foldes |
| Tilbagerulning | Et flag kan slå det fra uden datatab | Feature-flag i `get-next-question`. Log-rækker for gentagelser ignoreres, når flaget er slået fra, men slettes ikke |

## 4. Rækkefølge for en eventuel senere beslutning (ikke en plan)

1. Produktionskontrollen (K1–K4) viser, om F1 overhovedet forekommer hos rigtige elever.
2. En holdout-bestået simulatorkandidat findes (runde 3 eller senere).
3. Ejerbeslutning om H5 efter sin egen, bindende rækkefølge (D-303).
4. Først derefter: en særskilt migration for fold-loggens nøgle og vægt, med egen test og egen ejergodkendelse (D-110).

Ingen af disse trin er besluttet eller igangsat af dette notat.
