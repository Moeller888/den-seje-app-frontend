// ── Dansk sproglag til oplæsning (D-362 / PR #736) ───────────────────────────────────────────────
// ÉN autoritativ definition af, hvordan en dansk tekst skal SIGES. Den viste tekst ændres aldrig:
// laget laver en "taleplan" — en liste af tokens, der hver peger på et udsnit [start, end) af den
// viste tekst — og planen omsættes til SSML ét sted (renderSsml). Browseren, Workeren og
// klipgeneratoren bruger netop dette modul via tts-key.js, så reglerne aldrig findes to steder.
//
//   tekst (vist, uændret) ──planDanishSpeech──► tokens ──renderSsml──► SSML-fragment til <voice>
//                                                  └──remapWordBoundaries──► ordtider med VIST tekst
//
// Token-typer:
//   { kind:"text",    start, end, text }            læses som den står
//   { kind:"sub",     start, end, shown, alias }    vis `shown`, sig `alias`   (<sub alias>)
//   { kind:"phoneme", start, end, shown, ipa }      vis `shown`, sig IPA        (<phoneme alphabet="ipa">)
//   { kind:"break",   start, end, ms, shown }       erstatter et tegn (fx "·") eller et linjeskift med en pause
//   { kind:"silent",  start, end, shown }           vises, men siges ikke (fx punktummet i "Frederik 7.")
//
// Regler har en status:
//   "active" = i produktion: regler, som ejeren har hørt og godkendt i Azure-prøve B (23.11.2026),
//              og den kontekstafhængige ordenstalsregel for "30te Aar" (ejerens rettelse samme dag).
//   "trial"  = forslag uden lytteprøve; aldrig i produktion.
//   "off"    = kontroltilfælde: Azure klarer det i dag.
// Modulet er rent: ingen netværk, ingen tid, ingen tilfældighed. Samme input → samme output.
//
// Tilbagerulning: DA_SPEECH_ENABLED = false giver præcis de gamle anmodninger og nøgler (prøve A),
// så de klip, der allerede ligger i cachen, bruges igen uden nye Azure-kald.

/** Hovedafbryder for sproglaget (browser, Worker og generator læser samme værdi). */
export const DA_SPEECH_ENABLED = true;

export const DA_SPEECH_VERSION = "da-1";

// ── A. Udtaleordbog ───────────────────────────────────────────────────────────────────────────────
// Hver post: hel-ords-match (aldrig bogstaverstatning inde i andre ord), dokumentation og status.
// IPA bruger Microsofts da-DK-fonemsæt (speech-ssml-phonetic-sets#da-dk): ɑ w ʔ ɒ ð ə osv.
export const DA_LEXICON = Object.freeze([
  {
    id: "folkething",
    // Historisk stavemåde af samme ord: "th" er stumt h (Folkething = Folketing). Udtales som det moderne ord.
    pattern: /(?<!\p{L})([Ff])olkething(et|ets|s)?(?!\p{L})/gu,
    kind: "sub",
    say: (m) => m[1] + "olketing" + (m[2] || ""),
    status: "active",
    evidence: "Ejer 2026-11-20, § 35 del 1: læst som 'Folkehinget'. Azure-ord 'Folkethinget' @588 ms.",
  },
  {
    id: "stavnsbaand",
    // DDO: stavns- [ˈsdɑwˀns-], bånd [ˈbʌnˀ]. Azures da-DK-sæt har ikke ʌ; nærmeste er ɒ ("ånd").
    pattern: /(?<!\p{L})([Ss])tavnsbånd(ets|et|s)?(?!\p{L})/gu,
    kind: "phoneme",
    say: (m) => "ˈsdɑwʔns.bɒnʔ" + ({ et: "əð", ets: "əðs", s: "s" }[m[2]] || ""),
    status: "active",
    evidence: "Ejer 2026-11-20, S1: læst som 'stævnsbåndet'. DDO [ˈsdɑwˀns-]. Godkendt ved lytning i Azure-prøve B (B5, 2026-11-23).",
  },
  {
    id: "skulle",
    // DDO: skulle [ˈsgulə] (eller [ˈsgu]). Ejeren hørte "skuje" (palataliseret l).
    pattern: /(?<!\p{L})([Ss])kulle(?!\p{L})/gu,
    kind: "phoneme",
    say: () => "ˈsgulə",
    status: "active",
    evidence: "Ejer 2026-11-20, S2 del 1: 'skulle' læst som 'skuje'. Godkendt ved lytning i Azure-prøve B (B1, 2026-11-23).",
  },
]);

/** Kontroltilfælde: ord vi BEVIDST ikke retter (ingen dokumenteret fejl). Bruges af testene. */
export const DA_CONTROL_WORDS = Object.freeze([
  "skal", "må", "Huusstand", "Indfødsret", "Fattigvæsenet", "Raadigheden", "naar", "staaer", "foregaaer",
  "havt", "eet Aar", "Rigsdag", "Rigsdagen", "Enevælde", "enevælden",
]);

// ── B. Ordenstal ──────────────────────────────────────────────────────────────────────────────────
const ORD_1_19 = ["", "første", "anden", "tredje", "fjerde", "femte", "sjette", "syvende", "ottende", "niende", "tiende",
  "ellevte", "tolvte", "trettende", "fjortende", "femtende", "sekstende", "syttende", "attende", "nittende"];
const ORD_TENS = { 20: "tyvende", 30: "tredivte", 40: "fyrretyvende", 50: "halvtredsindstyvende", 60: "tresindstyvende",
  70: "halvfjerdsindstyvende", 80: "firsindstyvende", 90: "halvfemsindstyvende" };
const UNITS = ["", "en", "to", "tre", "fire", "fem", "seks", "syv", "otte", "ni"];

/** Dansk ordenstal for 1–99 ("første" … "nioghalvfemsindstyvende"); null udenfor. */
export function daOrdinal(n) {
  if (!Number.isInteger(n) || n < 1 || n > 99) return null;
  if (n < 20) return ORD_1_19[n];
  const tens = n - (n % 10);
  return n % 10 === 0 ? ORD_TENS[tens] : UNITS[n % 10] + "og" + ORD_TENS[tens];
}

/** Historiske stavemåder af et ordenstal, når de afviger fra den moderne ("3die" = tredie = tredje). */
const ORD_HISTORIC = Object.freeze({ 3: ["tredie"] });

/**
 * Er "<tal><endelse>" en historisk ordenstalsform? Endelsen skal være slutningen af netop dette tals
 * ordenstal ("30te" → tredivte, "1ste" → første, "2den" → anden, "3die" → tredie, "4de" → fjerde,
 * "21de" → enogtyvende). Derfor læses "3te", "10te" eller "1de" ikke som ordenstal.
 * @returns {string|null} det moderne ordenstal, der skal siges
 */
export function historicOrdinal(n, suffix) {
  const word = daOrdinal(n);
  if (!word || typeof suffix !== "string" || suffix.length < 2) return null;
  const forms = [word, ...(ORD_HISTORIC[n] || [])];
  return forms.some((form) => form.length > suffix.length && form.endsWith(suffix)) ? word : null;
}

// Regentnavne (afgrænset liste, så "side 7." eller "Opgave 3." aldrig bliver "den syvende").
const REGENTS = "Christian|Frederik|Christoffer|Erik|Valdemar|Knud|Oluf|Margrethe|Harald|Svend|Gorm|Abel|Magnus|Haakon|Håkon|Olav|Gustav|Karl|Ludvig|Louis|Henrik|Henry|Edward|Elizabeth|Elisabeth|George|Richard|Peter|Katarina|Johan|Napoleon|Pius|Benedikt|Leo";
// Navneord, hvor "N." er et ordenstal ("8. klasse", "19. århundrede", "3. plads").
const ORDINAL_NOUNS = "klasse|klassetrin|årgang|århundrede|årtusinde|plads|sal|etage|kapitel|afsnit|gang|time|lektion|runde|halvleg|vers|udgave|division|verdenskrig";
const MONTHS = "januar|februar|marts|april|maj|juni|juli|august|september|oktober|november|december";

/** Er punktummet i [i] en sætningsafslutning? (stort bogstav, tal eller tekstslut efter mellemrum) */
function periodEndsSentence(text, i) {
  const rest = text.slice(i + 1);
  if (/^\s*$/u.test(rest)) return true;
  return /^\s+[\p{Lu}\d"'«(§]/u.test(rest);
}

export const DA_ORDINAL_RULES = Object.freeze([
  {
    id: "regent",
    pattern: new RegExp("(?<!\\p{L})(?:" + REGENTS + ")\\s+(\\d{1,2})\\.(?!\\d)", "gu"),
    status: "active",
    evidence: "Ejer 2026-11-20, S2 del 1: 'Frederik 7.' læst 'Frederik syv' + pause (Azure: '7' + 220 ms stilhed).",
    alias: (n) => "den " + daOrdinal(n),
  },
  {
    id: "verdenskrig-par",
    pattern: /(?<!\d)([12])\.\s+og\s+([12])\.(?=\s+verdenskrig)/gu,
    status: "trial",
    evidence: "Generel regel (ejerens eksempel). Ingen målt fejl endnu.",
    pair: true,
  },
  {
    id: "navneord",
    pattern: new RegExp("(?<!\\d)(\\d{1,2})\\.(?=\\s+(?:" + ORDINAL_NOUNS + ")(?!\\p{L}))", "gu"),
    status: "trial",
    evidence: "Generel regel (ejerens eksempler: 1. verdenskrig, 8. klasse, 19. århundrede, 3. plads).",
    alias: (n) => daOrdinal(n),
  },
  {
    id: "dato",
    pattern: new RegExp("(?<!\\d)(\\d{1,2})\\.(?=\\s+(?:" + MONTHS + ")(?!\\p{L}))", "gu"),
    status: "off",
    evidence: "Kontrol: Azure læste '5. juni 1849' korrekt som ét udtryk uden ekstra pause (S1, S2).",
    alias: (n) => daOrdinal(n),
  },
  {
    id: "historisk-ordenstal",
    // Tal og endelse skrevet sammen ("30te", "1ste", "2den", "3die", "4de"). Aldrig inde i et ord, i et
    // større tal ("1849de"), i et decimaltal ("1,5te") eller efter et punktum; endelsen kontrolleres
    // mod tallet (historicOrdinal), så kun ægte ordenstalsformer omfattes.
    pattern: /(?<![\p{L}\p{N}.,])(\d{1,2})(ste|den|die|dje|de|te|en)(?![\p{L}\p{N}])/gu,
    status: "active",
    evidence: "Ejer 2026-11-23, § 35 del 1: '30te Aar' læst som '30 te år' (A og B: ét Azure-ord '30te' på 525–538 ms). Korrekt: 'tredivte år'.",
    historic: true,
  },
]);

// ── C. Tegnsætning og pædagogiske pauser ──────────────────────────────────────────────────────────
// Målt i referencelyden (A): punktum 1.040–1.180 ms, komma 260–550 ms, semikolon 225–470 ms,
// kolon 80–430 ms, "·" 0–160 ms, tankestreg 0 ms, linjeskift = intet (normaliseret væk).
// Værdierne er dem, ejeren hørte og godkendte i Azure-prøve B. En <break> lægges OVEN I Azures egen
// pause (målt +250–400 ms); værdierne er derfor ikke de samlede pauser.
export const DA_PAUSES = Object.freeze({
  middot: 450,          // "·" mellem ordforklaringer: Azure 0–160 ms → tydelig grænse mellem begreber
  glossEquals: 300,     // "=" i en ordforklaring: begreb ‹pause› forklaring (i stedet for "lig med")
  glossLabel: 300,      // efter "Ordforklaringer:" (Azure ~125–360 ms)
  paragraph: 700,       // tomt linjeskift, når forrige afsnit IKKE slutter med . ! ? (ellers allerede ~1,1 s)
  line: 250,            // enkelt linjeskift (punktopstilling), når forrige linje ikke slutter med . ! ?
  dash: 250,            // " – " tankestreg: Azure 0 ms
  sentence: 400,        // ekstra tænkepause efter . ! ? ved sætningsslut inde i teksten (B: 1,31–1,44 s i alt)
});

// Ord, hvor et punktum IKKE afslutter sætningen (samme idé som tts-chunks.js' ABBREVIATIONS).
const DA_ABBREVIATIONS = new Set(["f.eks", "fx", "bl.a", "dvs", "jf", "ca", "nr", "kr", "pkt", "stk", "mv", "evt", "hhv",
  "iflg", "ifm", "inkl", "ekskl", "kl", "osv", "mht", "pga", "ift", "tlf", "e.g", "i.e", "mr", "mrs", "ms", "dr", "vs", "etc"]);

export const DA_PROSODY_RULES = Object.freeze([
  { id: "middot", status: "active", evidence: "Ejer: ordforklaringer for hurtige / intet ophold. Målt 0–160 ms ved '·'." },
  { id: "gloss-equals", status: "active", evidence: "Azure læser '=' højt som eget ord (~350 ms) og limede 'Bo = må' sammen til ét ord på 1,6 s (ejer: 'Må' som M-Å)." },
  { id: "gloss-label", status: "active", evidence: "Ejer: ordforklaringer læses for hurtigt." },
  { id: "paragraph", status: "trial", evidence: "Afsnitsskift uden punktum forsvinder i normaliseringen. Ikke hørt i Azure-prøve B (ingen af kilderne har det)." },
  { id: "line", status: "active", evidence: "Linjeskift i punktopstillinger (a)–d)) forsvinder i normaliseringen. Godkendt i Azure-prøve B (B2)." },
  { id: "dash", status: "active", evidence: "Målt 0 ms ved ' – ' (S1). Godkendt i Azure-prøve B (B5)." },
  { id: "sentence", status: "active", evidence: "Ejer 2026-11-20: for lidt ophold ved punktummer (§ 2, § 35 del 2); målt 0 ms ved '1849. 1660:' (S1). Godkendt i Azure-prøve B (B4 § 2, B5 S1) — kun dér. Ejer 2026-11-23: må IKKE gælde alle tekster; kun profilen \"kilde-laesepause\"." },
]);

// ── Pædagogiske pauseprofiler ─────────────────────────────────────────────────────────────────────
// Udtalereglerne (A og B) gælder al dansk tekst. Pauserne (C) er rytme og gælder KUN, hvor en profil
// tillader dem — og stadig kun regler med status "active". Profilen vælges uden for motoren
// (js/read-aloud/speech-profiles.js) ud fra eksisterende metadata; motoren kender ingen bestemte tekster.
//   standard          quizspørgsmål, svarmuligheder, spil: ingen ekstra pauser (rytmen som før)
//   kilde             kildetekster (F-07 stimulus "source"): ordforklaringer, linjeskift, tankestreg
//   kilde-laesepause  som "kilde" + den ekstra sætningspause; kun for kilder, hvor ejeren har hørt
//                     og godkendt den (Azure-prøve B)
const SOURCE_PAUSES = ["middot", "gloss-equals", "gloss-label", "paragraph", "line", "dash"];
export const DA_SPEECH_PROFILES = Object.freeze({
  standard: Object.freeze([]),
  kilde: Object.freeze([...SOURCE_PAUSES]),
  "kilde-laesepause": Object.freeze([...SOURCE_PAUSES, "sentence"]),
});
export const DA_DEFAULT_PROFILE = "standard";

/** Er værdien navnet på en kendt profil? */
export function isSpeechProfile(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DA_SPEECH_PROFILES, value);
}

const MATHY = /[\d+\-*/^<>≤≥±×÷√]/u;
/** Et ordforklaringspunkt: "begreb = forklaring" med ord (≥ 2 bogstaver) på begge sider og intet matematisk. */
function isGlossItem(item) {
  const parts = item.split(/\s=\s/u);
  if (parts.length !== 2 || MATHY.test(item)) return false;
  return parts.every((p) => /\p{L}{2,}/u.test(p));
}

/**
 * Ordforklaringsområder:
 *  1) fra "Ordforklaring(er):" til afsnittets slutning (\n\n) eller tekstslut, og
 *  2) en linje med mindst to "·"-adskilte punkter, der ALLE har formen "begreb = forklaring".
 * Kun her bliver "=" og "·" til pauser; i matematik ("2 + 2 = 4", "længde · bredde") ændres intet.
 */
function glossRegions(text) {
  const out = [];
  for (const m of text.matchAll(/(?<!\p{L})Ordforklaring(?:er)?:/gu)) {
    const from = m.index;
    const para = text.indexOf("\n\n", from);
    out.push({ label: [from, from + m[0].length], start: from + m[0].length, end: para < 0 ? text.length : para });
  }
  let lineStart = 0;
  for (const line of text.split("\n")) {
    const items = line.split(/\s·\s/u);
    const start = lineStart;
    const end = lineStart + line.length;
    if (items.length >= 2 && items.every(isGlossItem) && !out.some((r) => start < r.end && r.start < end)) {
      out.push({ label: null, start, end });
    }
    lineStart += line.length + 1;
  }
  return out;
}

/** Punktet (mellem "·", linjeskift eller områdets start) som tegnet på position `at` i `body` hører til. */
function itemAround(body, at) {
  const from = Math.max(body.lastIndexOf("·", at), body.lastIndexOf("\n", at)) + 1;
  const ends = [body.indexOf("·", at + 1), body.indexOf("\n", at + 1), body.length].filter((x) => x >= 0);
  return body.slice(from, Math.min(...ends));
}

/**
 * Taleplan for én dansk tekst-run.
 * @param {string} text  run-teksten (NFC). Linjeskift (\n, \n\n) bevares som struktur.
 * @param {{include?:("active"|"trial"|"off")[], glossEqualsMode?:"pause"|"betyder", profile?:string}} [options]
 *        include: hvilke statusser der slås til (standard: kun "active").
 *        profile: pauseprofil (DA_SPEECH_PROFILES; standard: "standard" = ingen ekstra pauser).
 * @returns {{ok:true, version:string, tokens:object[], applied:string[]} | {ok:false, error:string}}
 */
export function planDanishSpeech(text, options) {
  try {
    if (typeof text !== "string") return { ok: false, error: "invalid_text" };
    const opts = options && typeof options === "object" ? options : {};
    const include = new Set(Array.isArray(opts.include) && opts.include.length ? opts.include : ["active"]);
    const on = (rule) => include.has(rule.status);
    const glossMode = opts.glossEqualsMode === "betyder" ? "betyder" : "pause";
    const profile = opts.profile === undefined ? DA_DEFAULT_PROFILE : opts.profile;
    if (!isSpeechProfile(profile)) return { ok: false, error: "invalid_profile" };
    const allowedPauses = new Set(DA_SPEECH_PROFILES[profile]);
    const src = text.normalize("NFC");
    const marks = []; // {start,end, token, rule}
    const claim = (start, end, token, rule) => {
      if (start < 0 || end > src.length || start >= end) return;
      if (marks.some((m) => start < m.end && m.start < end)) return; // første regel vinder; aldrig overlap
      marks.push({ start, end, token: { ...token, start, end, shown: src.slice(start, end) }, rule });
    };

    // B. ordenstal (før ordbogen, så "Frederik 7." aldrig deles af andre regler)
    for (const rule of DA_ORDINAL_RULES) {
      if (!on(rule)) continue;
      rule.pattern.lastIndex = 0;
      for (const m of src.matchAll(rule.pattern)) {
        if (rule.pair) {
          const first = m.index + m[0].indexOf(m[1]);
          const second = m.index + m[0].lastIndexOf(m[2] + ".");
          claim(first, first + m[1].length, { kind: "sub", alias: daOrdinal(Number(m[1])) }, rule.id);
          claim(first + m[1].length, first + m[1].length + 1, { kind: "silent" }, rule.id);
          claim(second, second + m[2].length, { kind: "sub", alias: daOrdinal(Number(m[2])) }, rule.id);
          claim(second + m[2].length, second + m[2].length + 1, { kind: "silent" }, rule.id);
          continue;
        }
        const n = Number(m[1]);
        if (rule.historic) {
          const word = historicOrdinal(n, m[2]);
          if (word) claim(m.index, m.index + m[0].length, { kind: "sub", alias: word }, rule.id);
          continue;
        }
        if (!daOrdinal(n)) continue;
        const numAt = m.index + m[0].lastIndexOf(m[1]);
        const numEnd = numAt + m[1].length;
        claim(numAt, numEnd, { kind: "sub", alias: rule.alias(n) }, rule.id);
        const dot = numAt + m[1].length;
        if (src.charAt(dot) === "." && !periodEndsSentence(src, dot)) {
          claim(dot, dot + 1, { kind: "silent" }, rule.id); // "7." midt i sætningen: punktummet er ikke et stop
        }
      }
    }
    // A. udtaleordbog
    for (const entry of DA_LEXICON) {
      if (!on(entry)) continue;
      entry.pattern.lastIndex = 0;
      for (const m of src.matchAll(entry.pattern)) {
        const token = entry.kind === "sub" ? { kind: "sub", alias: entry.say(m) } : { kind: "phoneme", ipa: entry.say(m) };
        claim(m.index, m.index + m[0].length, token, entry.id);
      }
    }
    // C. pauser
    const prosodyOn = (id) => allowedPauses.has(id) && on(DA_PROSODY_RULES.find((r) => r.id === id));
    for (const region of glossRegions(src)) {
      if (region.label && prosodyOn("gloss-label")) claim(region.label[1] - 1, region.label[1], { kind: "break", ms: DA_PAUSES.glossLabel, keepChar: true }, "gloss-label");
      const body = src.slice(region.start, region.end);
      if (prosodyOn("middot")) {
        for (const m of body.matchAll(/\s·\s/gu)) {
          const dot = m.index + m[0].indexOf("·");
          const left = itemAround(body, dot - 1).trim();
          const right = itemAround(body, dot + 1).trim();
          if (!isGlossItem(left) || !isGlossItem(right)) continue; // "·" i et regneudtryk: urørt
          const at = region.start + dot;
          claim(at, at + 1, { kind: "break", ms: DA_PAUSES.middot }, "middot");
        }
      }
      if (prosodyOn("gloss-equals")) {
        for (const m of body.matchAll(/\s=\s/gu)) {
          if (!isGlossItem(itemAround(body, m.index + 1).replace(/^\s+|\s+$/gu, ""))) continue; // matematik: urørt
          const at = region.start + m.index + m[0].indexOf("=");
          if (glossMode === "betyder") claim(at, at + 1, { kind: "sub", alias: "betyder" }, "gloss-equals");
          else claim(at, at + 1, { kind: "break", ms: DA_PAUSES.glossEquals }, "gloss-equals");
        }
      }
    }
    if (prosodyOn("sentence")) {
      for (const m of src.matchAll(/[.!?](?=\s)/gu)) {
        const i = m.index;
        if (/^\s*$/u.test(src.slice(i + 1))) continue;          // tekstslut: klippet slutter alligevel
        if (!periodEndsSentence(src, i)) continue;               // "den 5. juni", "7. en": ikke et stop
        if (m[0] === ".") {
          const word = (/([\p{L}.]+)$/u.exec(src.slice(Math.max(0, i - 24), i)) || [])[1] || "";
          if (DA_ABBREVIATIONS.has(word.toLocaleLowerCase("da-DK")) || /^\p{L}$/u.test(word)) continue; // forkortelse, initial
        }
        claim(i, i + 1, { kind: "break", ms: DA_PAUSES.sentence, keepChar: true }, "sentence");
      }
    }
    if (prosodyOn("dash")) for (const m of src.matchAll(/\s[–—]\s/gu)) { const at = m.index + 1; claim(at, at + 1, { kind: "break", ms: DA_PAUSES.dash }, "dash"); }
    for (const m of src.matchAll(/[^\S\n]*\n(?:[^\S\n]*\n)*[^\S\n]*/gu)) {
      const para = (m[0].match(/\n/g) || []).length >= 2;
      const id = para ? "paragraph" : "line";
      if (!prosodyOn(id)) continue;
      const before = src.slice(0, m.index).trimEnd();
      const endsSentence = /[.!?…]["'»”’)]*$/u.test(before);
      if (endsSentence) continue; // Azure holder allerede ~1,1 s efter et punktum: ingen fordobling
      claim(m.index, m.index + m[0].length, { kind: "break", ms: para ? DA_PAUSES.paragraph : DA_PAUSES.line }, id);
    }

    // Saml tokens i tekstrækkefølge; huller er almindelig tekst.
    marks.sort((a, b) => a.start - b.start);
    const tokens = [];
    let at = 0;
    for (const m of marks) {
      if (m.start > at) tokens.push({ kind: "text", start: at, end: m.start, text: src.slice(at, m.start) });
      tokens.push({ ...m.token, rule: m.rule });
      at = m.end;
    }
    if (at < src.length) tokens.push({ kind: "text", start: at, end: src.length, text: src.slice(at) });
    return { ok: true, version: DA_SPEECH_VERSION, profile, tokens, applied: [...new Set(marks.map((m) => m.rule))].sort() };
  } catch (_e) {
    return { ok: false, error: "plan_failed" };
  }
}

// ── SSML (sikker konstruktion) ────────────────────────────────────────────────────────────────────
export function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
const IPA_SAFE = /^[\p{L}\p{M}ˈˌːˑ.ʔ‿ ]+$/u;   // kun fonemtegn; alt andet afvises
const ALIAS_SAFE = /^[\p{L}\p{N} .,'-]+$/u;

/** SSML-fragment (indhold til ét <voice>) for en taleplan. Al tekst og alle attributter er XML-escapede. */
export function renderSsml(plan) {
  if (!plan || plan.ok !== true || !Array.isArray(plan.tokens)) throw new Error("invalid_plan");
  let out = "";
  for (const t of plan.tokens) {
    if (t.kind === "text") out += escapeXml(t.text.replace(/\s+/gu, " "));
    else if (t.kind === "sub") {
      if (!ALIAS_SAFE.test(t.alias)) throw new Error("unsafe_alias");
      out += '<sub alias="' + escapeXml(t.alias) + '">' + escapeXml(t.shown) + "</sub>";
    } else if (t.kind === "phoneme") {
      if (!IPA_SAFE.test(t.ipa)) throw new Error("unsafe_ipa");
      out += '<phoneme alphabet="ipa" ph="' + escapeXml(t.ipa) + '">' + escapeXml(t.shown) + "</phoneme>";
    } else if (t.kind === "break") {
      if (!Number.isInteger(t.ms) || t.ms < 0 || t.ms > 2000) throw new Error("unsafe_break");
      out += (t.keepChar ? escapeXml(t.shown) : " ") + '<break time="' + t.ms + 'ms"/>' + " ";
    } else if (t.kind === "silent") {
      out += "";
    } else throw new Error("unknown_token");
  }
  return out.replace(/ {2,}/g, " ").trim();
}

/** Er planen identisk med at læse teksten rå? (så bevares den gamle cachenøgle uændret) */
export function isPlainPlan(plan) {
  return !!plan && plan.ok === true && plan.tokens.every((t) => t.kind === "text");
}

/**
 * Nøglebidrag til tts-key: null for en ren plan (uændret nøgle), ellers versionsmærket + det
 * renderede SSML-fragment. En regelændring, der ikke ændrer en teksts fragment, ændrer heller ikke
 * dens nøgle; en der gør, giver altid en ny nøgle (gammel lyd kan aldrig blive genbrugt forkert).
 */
export function speechKeyPart(plan) {
  return isPlainPlan(plan) ? null : DA_SPEECH_VERSION + "|" + renderSsml(plan);
}

/**
 * Planer for en hel kanonisk anmodning: KUN da-DK-runs får danske regler; alle andre sprog (en-GB …)
 * læses præcis som i dag (ren plan → uændret nøgle og SSML).
 * @param {{lang:string, text:string}[]} runs
 */
export function planRuns(runs, options) {
  return (Array.isArray(runs) ? runs : []).map((run) => {
    if (!run || typeof run.text !== "string") return { ok: false, error: "invalid_run" };
    if (run.lang !== "da-DK") return { ok: true, version: DA_SPEECH_VERSION, tokens: [{ kind: "text", start: 0, end: run.text.length, text: run.text }], applied: [] };
    return planDanishSpeech(run.text, options);
  });
}

// ── D. Ordtider tilbage til den viste tekst ───────────────────────────────────────────────────────
/**
 * Azure rapporterer ordgrænser for det, der SIGES. For sub/phoneme-tokens omskrives de til den
 * VISTE tekst ("den", "syvende" → "7"), så elevens fremhævning peger på originalen. Fungerer
 * både hvis Azure rapporterer alias-ordene og hvis den rapporterer den oprindelige tekst.
 * @param {object} plan
 * @param {{w:string,t:number,d:number}[]} words
 * @returns {{w:string,t:number,d:number}[]}
 */
export function remapWordBoundaries(plan, words) {
  if (!plan || plan.ok !== true || !Array.isArray(words)) return Array.isArray(words) ? words.slice() : [];
  // Talt tekst med kort over hvilket token hver position tilhører.
  let spoken = "";
  const owner = [];
  plan.tokens.forEach((t, i) => {
    const s = t.kind === "text" ? t.text.replace(/\s+/gu, " ") : t.kind === "sub" ? t.alias : t.kind === "phoneme" ? t.shown : " ";
    for (let k = 0; k < s.length; k++) owner.push(i);
    spoken += s;
  });
  const lowerSpoken = spoken.toLocaleLowerCase("da-DK");
  const out = [];
  let cursor = 0;
  let lastSub = -1;
  for (const word of words) {
    if (!word || typeof word.w !== "string" || !word.w) continue;
    let at = spoken.indexOf(word.w, cursor);
    if (at < 0) at = lowerSpoken.indexOf(word.w.toLocaleLowerCase("da-DK"), cursor);
    if (at < 0) {
      // Azure rapporterede måske den VISTE tekst for et sub-token ("7"): find næste sub med den visning.
      const ti = plan.tokens.findIndex((t, i) => i > lastSub && t.kind === "sub" && t.shown === word.w && owner.indexOf(i) >= cursor);
      if (ti >= 0) { lastSub = ti; cursor = owner.lastIndexOf(ti) + 1; out.push({ ...word }); continue; }
      out.push({ ...word }); // ukendt: lad den passere uændret (providerens alignWords springer den over)
      continue;
    }
    cursor = at + word.w.length;
    const ti = owner[at];
    const tok = plan.tokens[ti];
    if (tok && (tok.kind === "sub" || tok.kind === "phoneme")) {
      if (ti === lastSub && out.length) { // næste ord i samme alias: forlæng det forrige
        const prev = out[out.length - 1];
        prev.d = Math.max(prev.d, word.t + word.d - prev.t);
        continue;
      }
      lastSub = ti;
      out.push({ w: tok.shown, t: word.t, d: word.d });
      continue;
    }
    out.push({ ...word });
  }
  return out;
}

// ── E. Kobling til den kanoniske anmodning (tts-key.js) ───────────────────────────────────────────
/**
 * Taletekst: som normalizeTtsText, men linjeskift bevares som struktur (højst ét tomt linjeskift),
 * fordi reglerne for punktopstillinger og afsnit har brug for dem. Vandret mellemrum samles til ét.
 * Invariant: normalizeTtsText(speechSourceText(x)) === normalizeTtsText(x).
 * @param {string} value  allerede NFC og med blanke markeret (tts-key.js gør det før kaldet)
 */
export function speechSourceText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[^\S\n]+/gu, " ").replace(/ ?\n ?/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
}

/**
 * Nøglebidrag for én sprog-run i produktionen: null, når sproglaget er slået fra, runnen ikke er
 * dansk, eller planen er ren (så er anmodning og nøgle præcis som før). Ellers versionsmærket +
 * SSML-fragmentet (se speechKeyPart). Kaster aldrig.
 * @param {string} lang
 * @param {string} source  speechSourceText(...) for runnen
 * @param {{enabled?:boolean, profile?:string}} [options]  profile: pauseprofil (standard: "standard")
 * @returns {string|null}
 */
export function runSpeechPart(lang, source, options) {
  try {
    const enabled = options && typeof options.enabled === "boolean" ? options.enabled : DA_SPEECH_ENABLED;
    if (!enabled || lang !== "da-DK" || typeof source !== "string" || source.length === 0) return null;
    const profile = options && options.profile !== undefined ? options.profile : DA_DEFAULT_PROFILE;
    if (!isSpeechProfile(profile)) return null;
    const plan = planDanishSpeech(source, { profile });
    return plan.ok ? speechKeyPart(plan) : null;
  } catch (_e) {
    return null;
  }
}

/** SSML-fragmentet i et nøglebidrag (uden versionsmærket). */
export function speechFragment(part) {
  if (typeof part !== "string") return null;
  const at = part.indexOf("|");
  return at > 0 ? part.slice(at + 1) : null;
}

/**
 * Ordtider for en hel kanonisk anmodning tilbage til den VISTE tekst. Runs med sproglag får deres
 * plan genberegnet fra taleteksten (deterministisk); de øvrige er almindelig tekst. Passer planen
 * ikke til nøglebidraget, returneres Azures ord uændret (fremhævningen springer så kun de ord over).
 * @param {{lang:string, text:string, source?:string, speech?:string, profile?:string}[]} runs
 * @param {{w:string,t:number,d:number}[]} words
 */
export function remapRunWords(runs, words) {
  const list = Array.isArray(words) ? words : [];
  try {
    const items = Array.isArray(runs) ? runs : [];
    if (!items.some((run) => run && typeof run.speech === "string")) return list.slice();
    const tokens = [];
    for (const run of items) {
      if (tokens.length) tokens.push({ kind: "text", text: " " });
      if (run && typeof run.speech === "string") {
        const plan = planDanishSpeech(run.source, { profile: run.profile === undefined ? DA_DEFAULT_PROFILE : run.profile });
        if (!plan.ok || speechKeyPart(plan) !== run.speech) return list.slice();
        tokens.push(...plan.tokens);
      } else {
        tokens.push({ kind: "text", text: run && typeof run.text === "string" ? run.text : "" });
      }
    }
    return remapWordBoundaries({ ok: true, tokens }, list);
  } catch (_e) {
    return list.slice();
  }
}
