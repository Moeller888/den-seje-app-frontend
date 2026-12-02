# Forslag: udgivelse af Lærligvers-værten på Cloudflare (same-origin under laerlig.dk)

Status 2026-12-02: **kun forslag.** Intet er udgivet, og frontend-flaget `ENABLE_LAERLIGVERSE_ENTRY` er slukket. Hver
handling nedenfor kræver ejerens særskilte GO. Udgivelse hører tidligst til udrulningsplanens trin 7
(`docs/operations/laerligverse-rollout-plan.md`), og B12a (værtens bro og `activation_no`) skal være løst først.

## Hvorfor same-origin er førstevalget
Værten skal bruge elevens session. På samme origin som Lærlig (`https://xn--lrlig-sra.dk/laerligverse/`) deler værten
supabase-js' session med resten af platformen. Værten bruger så `supabaseSessionProvider` (findes i
`laerligverse/host/host-core.js`) i stedet for sin egen testlogin. Det giver:
- intet andet login og ingen token over origin-grænser;
- at "Tilbage til Lærlig" og Hub-knappen er almindelige links på samme site;
- at log ud i Lærlig også logger ud i værten.

**Fravalgt:** et separat domæne til værten. Det kræver deling af sessionen på tværs af origins, som er en ny
sikkerhedsflade.

## Spillets origin (skal være et ANDET origin)
Spillet kører i en iframe med `sandbox="allow-scripts allow-same-origin"` og taler kun med værten via
`laerligverse.bridge/3`. Det må **ikke** ligge på samme origin som værten, ellers kunne spillets kode læse sessionen.
Forslag: et eget underdomæne, fx `https://spil.xn--lrlig-sra.dk`, som en separat Workers Static Assets-udgivelse af den
byggede Arkivskab-pakke (`tests/isolated/laerligverse-harness/build-arkivskabet.mjs` viser byggeskridtet). Det kræver DNS og
en Worker-konfiguration (ejerhandling).

## Filer og build
- **Allowlisten** (`tools/cloudflare-build-static.mjs`) får en ny mappe `laerligverse/` med præcis:
  - `index.html` (genereret, se nedenfor), `host-app.js`, `host-core.js`, `host.css`;
  - `bridge/{protocol,service,host,laerlig-service,evidence,learning-sequence,index}.js`.

  Aldrig `bridge/test-service.js` eller `dev/` (testadapteren og de kuraterede kilder). Den eksisterende indholdsscanning
  (forbudte strenge, filtyper og mapper) gælder også her.
- **`index.html` genereres ved build** som `docs.html` og `404.html` i dag. `__LV_CONFIG__` udfyldes med produktionens
  værdier:
  - `backend: "production"` (ny værdi, som bruger `supabaseSessionProvider`);
  - `supabaseUrl` (offentlig) og anon-nøglen (offentlig);
  - `gameOrigin` og `gameUrl`, `subject`, `sequence: true`, `objectiveMap`, `stepContexts`;
  - `returnUrl: "https://xn--lrlig-sra.dk/hub.html"`.

  Ingen hemmeligheder. Byggeskridtet afviser alt andet end de kendte nøgler.
- **Kodeændring i værten** (eget GO): en `production`-gren i `host-app.js`, der bruger den eksisterende session og sender
  eleven til `login.html`, hvis der ingen session er. Den lokale testlogin vises aldrig i produktionen.

## Adgangskontrol (det skjulte Hub-kort er IKKE adgangskontrol)
Direkte adgang til `/laerligverse/` håndteres i tre lag:
1. **Session:** uden gyldig Lærlig-session sender værten eleven til `login.html`. Den opretter ingen session selv.
2. **Serveren:**
   - get-next-question serverer kursusopgaver kun i den serverstyrede sekvens (D-383) bag Edge-flagene `LAERLIGVERSE_*`,
     som er slukket i produktionen indtil trin 7;
   - uden dem svarer serveren med en afvisning, og værten viser "Lærligvers er ikke åbent endnu" i stedet for en fejl;
   - **at en direkte adgang med slukkede flag giver en kontrolleret besked, skal verificeres med en test før udgivelse.**
3. **Pilotgruppe** (ejerbeslutning): skal kun nogle elever have adgang, skal det håndhæves på serveren (fx en tabel
   eller rolle, som get-next-question tjekker). Et frontend-flag eller et skjult kort kan ikke det.

**Sikkerhedshoveder** via en `_headers`-fil i den statiske udgivelse:
- `/laerligverse/*` får samme CSP som i dag (`tools/laerligverse/host-page.mjs` `hostCsp`): `script-src 'self'`,
  `connect-src` = Supabase-origin, `frame-src` = spillets origin, `frame-ancestors 'none'`, `base-uri 'none'`;
- spillets udgivelse får `frame-ancestors` = værtens origin.

## Caching
- `index.html`: `Cache-Control: no-cache` (revalideres altid), så en ny version aldrig blandes med gamle filer længe.
- `host-app.js`, `host-core.js` og `bridge/*.js`: korte maks-aldre (fx 5 min) eller versionerede filnavne.
  - Broen afviser en protokol, den ikke kender.
  - Værtens opdateringsmeddelelse ("Lærligvers er blevet opdateret … Genindlæs") findes allerede til netop
    versionsskift.
- Spillets pakke: indholds-hashede filnavne med lang caching (`immutable`).

## Rollback
- **Værten:** revert af commit'en, der tilføjede `laerligverse/` til allowlisten. Næste udgivelse fjerner stien (404).
  Hub-knappen er allerede skjult, når flaget er slukket.
- **Flaget:** `ENABLE_LAERLIGVERSE_ENTRY = false` i én commit skjuler indgangen uden at fjerne værten.
- **Spillet:** Cloudflares versionshistorik for spillets Worker (rul tilbage til forrige version), eller fjern
  underdomænet.
- **Ingen af delene rører databasen eller Edge.** Elevernes runder ligger på serveren. En åben kursusrunde parkeres, når
  eleven går til den almindelige quiz (F8), så ingen elev blokeres af, at værten forsvinder.

## Login, tilbage-navigation og eksisterende kursusrunder
- **Login:** delt session (same-origin). Log ud i Lærlig gælder også værten; en udløbet session giver
  `session_expired`, som spillet allerede viser på dansk.
- **Tilbage-navigation:**
  - "Tilbage til Lærlig" fører til Hub, og browserens tilbage-knap virker som på andre sider;
  - værten har ingen tilstand, der går tabt, fordi serveren afgør næste trin.
- **Eksisterende kursusrunder:**
  - forlader eleven kurset midt i en opgave, parkerer den almindelige quiz runden (F8);
  - tilbage i Lærligvers genoptager serveren samme runde med nyt `activation_no`;
  - kræver B12a: værten skal sende nummeret.

## Hvad der kræver ejerens GO (i rækkefølge)
1. B12a merget, hvilket kræver T1 (Automatik).
2. Kodeændringen i værten (`production`-gren og kontrolleret "ikke åbent endnu") og testen af direkte adgang.
3. Spillets origin: DNS og Worker.
4. Allowlist, `_headers` og genereret `index.html` som én PR.
5. Beslutning om pilotgruppe og adgang på serveren.
6. Trin 7 i udrulningsplanen, og først derefter `ENABLE_LAERLIGVERSE_ENTRY = true`.
