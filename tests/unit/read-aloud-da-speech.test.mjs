// D-362 / #736 — the Danish speech layer for read-aloud (js/read-aloud/da-speech.js) and its
// integration: canonical request, cache key, Worker SSML, word timings and highlighting.
// Ground truth: the five clips of Azure trial B (23.11.2026), which the owner has listened to and
// approved (tests/fixtures/read-aloud-trial-b.json: locked SSML fragments, keys and Azure's raw word
// boundaries — no audio, no Azure call), and the approved pupil texts (63bb8b97).
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as da from "../../js/read-aloud/da-speech.js";
import {
  canonicalTtsRequest, normalizeTtsText, ttsKey, ttsClipPaths, ttsRequestBody, TTS_BLANK,
} from "../../js/read-aloud/tts-key.js";
import { planTtsRequests } from "../../js/read-aloud/tts-chunks.js";
import { buildSsml, BLANK_BREAK_MS } from "../../worker/azure-tts.js";
import { buildClipMeta, createClipService, validateTtsBody } from "../../worker/clip-service.js";
import { TtsClipCoordinator } from "../../worker/index.js";
import { alignWords, wordIndexAt, highlightIndexAt, HIGHLIGHT_CATCH_UP_MS, createAzureProvider } from "../../js/read-aloud/provider-azure.js";
import { resolveSpeechProfile, SPEECH_PROFILE_ASSIGNMENTS, SPEECH_PROFILE_TARGETS } from "../../js/read-aloud/speech-profiles.js";

const FIXTURE_TEXT = readFileSync(new URL("../fixtures/d362-approved-pilot-rows.json", import.meta.url), "utf8");
const PILOT = JSON.parse(FIXTURE_TEXT);
const TEXTS = PILOT.rows.map((r) => r.content.stimulus.text ?? r.content.stimulus.alt);
const TRIAL_B = JSON.parse(readFileSync(new URL("../fixtures/read-aloud-trial-b.json", import.meta.url), "utf8"));
const clip = (id) => TRIAL_B.clips.find((c) => c.id === id);
const ALL = { include: ["active", "trial", "off"], profile: "kilde-laesepause" };
const SRC = { profile: "kilde" };              // a source (F-07 stimulus "source")
const READ = { profile: "kilde-laesepause" };  // a source approved with sentence pauses (§ 2)
const PROFILES = ["standard", "kilde", "kilde-laesepause"];
// The profile production gives each trial clip (speech-profiles.js; checked against the real texts below).
const PROD_PROFILE = { B1: "kilde", B2: "kilde", B3: "kilde", B4: "kilde-laesepause", B5: "kilde-laesepause" };
const QUESTIONS = PILOT.rows.map((r) => r.content.question);
const say = (text, opts) => da.renderSsml(da.planDanishSpeech(text, opts));
const sha = (s) => createHash("sha256").update(s).digest("hex");

/** What Azure is told to say (tags removed), for readable expectations. */
function spoken(text, opts) {
  return say(text, opts).replace(/<sub alias="([^"]*)">[^<]*<\/sub>/g, "$1").replace(/<phoneme[^>]*>([^<]*)<\/phoneme>/g, "$1")
    .replace(/<break time="(\d+)ms"\/>/g, "‖$1").replace(/&apos;/g, "'").replace(/\s+/g, " ").trim();
}

afterEach(() => { delete globalThis.Audio; });

// ── The displayed text is never changed ─────────────────────────────────────────────────────────
test("plan is lossless: tokens cover the whole text without gaps or overlap; the shown text is the original", () => {
  for (const text of [...TEXTS, "Kong Frederik 7. og 1. og 2. verdenskrig.", "a & b <c> \"d\" 'e'", "sit 30te Aar · den 1ste"]) {
    const plan = da.planDanishSpeech(text, ALL);
    assert.equal(plan.ok, true);
    let at = 0;
    let shown = "";
    for (const t of plan.tokens) {
      assert.equal(t.start, at, "contiguous");
      assert.ok(t.end > t.start);
      shown += t.kind === "text" ? t.text : t.shown;
      at = t.end;
    }
    assert.equal(at, text.normalize("NFC").length);
    assert.equal(shown, text.normalize("NFC"), "shown text = original, character for character");
  }
});

test("the approved pupil texts (63bb8b97) are byte-identical and untouched by the layer", () => {
  assert.equal(PILOT.sourceCommit, "63bb8b9783d12b95840581faabcdd40d488b01ab");
  assert.equal(TRIAL_B.fixtureCommit, PILOT.sourceCommit);
  const before = JSON.stringify(PILOT.rows);
  for (const t of TEXTS) { da.planDanishSpeech(t, ALL); planTtsRequests(t); }
  assert.equal(JSON.stringify(PILOT.rows), before);
  for (const c of TRIAL_B.clips) {
    const source = TEXTS.find((t) => t.normalize("NFC").includes(c.piece.trim()));
    assert.ok(source, c.id + ": the trial piece is part of an approved text");
  }
});

test("deterministic: same input, same plan, same SSML", () => {
  for (const t of TEXTS) assert.equal(say(t), say(t));
});

// ── A. Pronunciation (only documented, approved rules are active) ────────────────────────────────
test("Folkethinget is said as Folketinget; whole words only", () => {
  assert.match(say("Valgret til Folkethinget har"), /<sub alias="Folketinget">Folkethinget<\/sub>/);
  assert.match(say("Folkethingets medlemmer"), /<sub alias="Folketingets">Folkethingets<\/sub>/);
  assert.equal(say("Folketinget"), "Folketinget", "modern spelling: no rule");
  assert.equal(say("Folkethingsvalg"), "Folkethingsvalg", "never inside other words");
});

test("stavnsbåndet and skulle (approved in trial B) use IPA from the da-DK phone set; whole words only", () => {
  assert.match(say("stavnsbåndets ophævelse"), /<phoneme alphabet="ipa" ph="ˈsdɑwʔns\.bɒnʔəðs">stavnsbåndets<\/phoneme>/);
  assert.match(say("Nu skulle kongen"), /<phoneme alphabet="ipa" ph="ˈsgulə">skulle<\/phoneme>/);
  assert.equal(say("skullet"), "skullet");
});

test("control words get no rule (no documented error)", () => {
  for (const w of da.DA_CONTROL_WORDS) {
    const plan = da.planDanishSpeech("her står " + w + " i en sætning", ALL);
    assert.ok(plan.tokens.every((t) => t.kind === "text"), w);
  }
  assert.equal(say("Han må ikke, og du skal gå."), "Han må ikke, og du skal gå.");
});

// ── B. Ordinals ─────────────────────────────────────────────────────────────────────────────────
test("daOrdinal 1–99", () => {
  const want = { 1: "første", 2: "anden", 3: "tredje", 4: "fjerde", 7: "syvende", 8: "ottende", 10: "tiende", 19: "nittende",
    20: "tyvende", 21: "enogtyvende", 30: "tredivte", 35: "femogtredivte", 50: "halvtredsindstyvende", 99: "nioghalvfemsindstyvende" };
  for (const [n, w] of Object.entries(want)) assert.equal(da.daOrdinal(Number(n)), w);
  for (const bad of [0, 100, 2.5, NaN]) assert.equal(da.daOrdinal(bad), null);
});

test("regent names: Frederik 7. → Frederik den syvende, without a false sentence pause", () => {
  assert.equal(spoken("Den 5. juni 1849 underskrev kong Frederik 7. en ny grundlov."), "Den 5. juni 1849 underskrev kong Frederik den syvende en ny grundlov.");
  assert.equal(spoken("Christian 4. byggede Rundetårn."), "Christian den fjerde byggede Rundetårn.");
  assert.equal(spoken("Frederik 10. og Christian 10. var konger."), "Frederik den tiende og Christian den tiende var konger.");
  assert.equal(spoken("Han hed Christian 4. Han døde i 1648.", READ), "Han hed Christian den fjerde.‖400 Han døde i 1648.", "a real sentence end keeps its stop");
  assert.equal(spoken("Han hed Christian 4. Han døde i 1648."), "Han hed Christian den fjerde. Han døde i 1648.", "standard: Azure's own stop only");
  assert.equal(spoken("Han hed Christian 4."), "Han hed Christian den fjerde.");
});

test("'30te Aar' is said 'tredivte Aar' (owner 2026-11-23): the shown text stays '30te'", () => {
  const text = "naar han har fyldt sit 30te Aar, medmindre han:";
  assert.equal(say(text), 'naar han har fyldt sit <sub alias="tredivte">30te</sub> Aar, medmindre han:');
  const plan = da.planDanishSpeech(text);
  const token = plan.tokens.find((t) => t.kind === "sub");
  assert.deepEqual([token.shown, token.alias, token.rule], ["30te", "tredivte", "historisk-ordenstal"]);
  assert.equal(text.slice(token.start, token.end), "30te");
});

test("historic ordinal forms: only when the ending belongs to that number's ordinal", () => {
  const yes = [
    ["den 1ste Januar", "den første Januar"], ["hans 2den Hustru", "hans anden Hustru"], ["det 3die Kapitel", "det tredje Kapitel"],
    ["den 3dje Gang", "den tredje Gang"], ["den 4de Juli", "den fjerde Juli"], ["den 5te Juni", "den femte Juni"],
    ["Frederik den 7de", "Frederik den syvende"], ["sit 21de Aar", "sit enogtyvende Aar"], ["sit 25de Aar", "sit femogtyvende Aar"],
    ["sit 30te Aar", "sit tredivte Aar"], ["det 40de Aar", "det fyrretyvende Aar"], ["sit 30te.", "sit tredivte."],
  ];
  for (const [t, want] of yes) assert.equal(spoken(t), want, t);
  assert.equal(da.historicOrdinal(30, "te"), "tredivte");
  assert.equal(da.historicOrdinal(3, "die"), "tredje");
  const no = [
    "3te", "10te", "1de", "2te", "21ste", "1849de", "år 1849de", "1,5te", "3.5te", "A30te", "30tes", "30te5", "30 te", "30tel",
    "kl. 8te", "nr30te", "30Te", "2+2=4te",
  ];
  for (const t of no) {
    const plan = da.planDanishSpeech(t, ALL);
    assert.ok(!plan.tokens.some((tok) => tok.rule === "historisk-ordenstal"), t);
  }
});

test("ordinals in other contexts are trial (never in production) or off", () => {
  const trial = [["1. verdenskrig brød ud.", "første verdenskrig brød ud."], ["Vi går i 8. klasse.", "Vi går i ottende klasse."],
    ["1. og 2. verdenskrig", "første og anden verdenskrig"], ["i det 19. århundrede", "i det nittende århundrede"]];
  for (const [t, want] of trial) {
    assert.equal(spoken(t, ALL), want, t);
    assert.equal(spoken(t), t, "not in production: " + t);
  }
  assert.equal(spoken("5. juni 1849"), "5. juni 1849", "dates: Azure reads them correctly (off)");
});

test("numbers with a full stop without a defined context are left alone", () => {
  for (const t of ["Side 7. Næste side.", "Opgave 3. Svar kort.", "Hans 3. forsøg lykkedes.", "kl. 7.30", "1.000 kr.", "3,5 km",
    "Kapitel 3. Kapitel 4.", "§ 35. Valgret"]) {
    assert.ok(!da.planDanishSpeech(t).tokens.some((tok) => tok.kind === "sub" || tok.kind === "silent"), t);
  }
});

// ── C. Pauses (the values the owner approved in trial B) ────────────────────────────────────────
test("glossary: '=' becomes a pause (not 'lig med'), '·' a clear boundary; the label gets a pause", () => {
  assert.equal(spoken("Indfødsret = dansk statsborgerskab · Fattigvæsenet = offentlig fattighjælp", SRC),
    "Indfødsret ‖300 dansk statsborgerskab ‖450 Fattigvæsenet ‖300 offentlig fattighjælp");
  assert.equal(spoken("Ordforklaringer: lovgivende = som vedtager lovene · i forening = sammen", SRC),
    "Ordforklaringer:‖300 lovgivende ‖300 som vedtager lovene ‖450 i forening ‖300 sammen");
  assert.equal(spoken("Ordforklaringer: lovgivende = som vedtager lovene · i forening = sammen", READ),
    "Ordforklaringer:‖300 lovgivende ‖300 som vedtager lovene ‖450 i forening ‖300 sammen");
  assert.deepEqual(da.DA_PAUSES, { middot: 450, glossEquals: 300, glossLabel: 300, paragraph: 700, line: 250, dash: 250, sentence: 400 });
});

test("mathematics: '=' and '·' are untouched outside glossaries", () => {
  for (const t of ["2 + 2 = 4", "x = 4", "Areal = længde · bredde", "a · b = c", "3 · 4 = 12", "Svaret er 2 = 2"]) {
    for (const profile of PROFILES) assert.equal(spoken(t, { profile }), t, t + " / " + profile);
  }
  assert.equal(spoken("Ordforklaringer: kvadrat = x · x", SRC), "Ordforklaringer:‖300 kvadrat = x · x");
});

test("line breaks: a pause in lists, none after a full stop; paragraphs without a stop are trial only", () => {
  assert.equal(spoken("medmindre han:\na) uden hjem;\nb) fattig.", SRC), "medmindre han: ‖250 a) uden hjem; ‖250 b) fattig.");
  assert.equal(spoken("Er det rigtigt?\nJa.", SRC), "Er det rigtigt? Ja.", "kilde: Azure's own stop, nothing added");
  assert.equal(spoken("Er det rigtigt?\nJa.", READ), "Er det rigtigt?‖400 Ja.");
  assert.equal(spoken("Overskrift\n\nTekst.", SRC), "Overskrift Tekst.", "paragraph rule not heard in trial B: off in production");
  assert.equal(spoken("Overskrift\n\nTekst.", ALL), "Overskrift ‖700 Tekst.");
});

test("sentence pause (profile kilde-laesepause only): real sentence ends inside the text — never abbreviations, initials, ordinals, dates or the end", () => {
  assert.equal(spoken("Kongen tabte magten. Folket fik valgret. Hvorfor? Fordi! Slut.", READ),
    "Kongen tabte magten.‖400 Folket fik valgret.‖400 Hvorfor?‖400 Fordi!‖400 Slut.");
  assert.equal(spoken("begynder i 1849. 1660: enevælden", READ), "begynder i 1849.‖400 1660: enevælden");
  assert.equal(spoken("Han kom f.eks. Peter så det. H. C. Andersen skrev. Kl. 8 gik vi.", READ),
    "Han kom f.eks. Peter så det.‖400 H. C. Andersen skrev.‖400 Kl. 8 gik vi.");
  assert.equal(spoken("Det koster 3.5 kr. i alt.", READ), "Det koster 3.5 kr. i alt.");
  assert.equal(spoken("Den 5. juni kom han.", READ), "Den 5. juni kom han.");
  assert.equal(say("Kongen tabte magten. Folket.", READ), 'Kongen tabte magten.<break time="400ms"/> Folket.');
  assert.equal(spoken("underskrives – på vej", SRC), "underskrives ‖250 på vej");
  for (const profile of ["standard", "kilde"]) {
    assert.equal(spoken("Kongen tabte magten. Folket fik valgret. Hvorfor? Fordi! Slut.", { profile }),
      "Kongen tabte magten. Folket fik valgret. Hvorfor? Fordi! Slut.", profile + ": no added sentence pause");
  }
});

// ── Pause profiles (owner 2026-11-23: no automatic sentence pauses) ─────────────────────────────
test("profiles: standard adds no pause at all; kilde adds the source pauses; only kilde-laesepause adds sentence pauses", () => {
  assert.deepEqual(Object.keys(da.DA_SPEECH_PROFILES), PROFILES);
  assert.deepEqual([...da.DA_SPEECH_PROFILES.standard], []);
  assert.ok(!da.DA_SPEECH_PROFILES.kilde.includes("sentence"));
  assert.deepEqual([...da.DA_SPEECH_PROFILES["kilde-laesepause"]], [...da.DA_SPEECH_PROFILES.kilde, "sentence"]);
  assert.equal(da.DA_DEFAULT_PROFILE, "standard");
  const busy = "Ordforklaringer: lovgivende = som vedtager lovene · i forening = sammen\nKongen tabte – magten. Folket vandt.\n\nSlut";
  const plan = da.planDanishSpeech(busy, { include: ["active", "trial", "off"] });
  assert.equal(plan.profile, "standard", "no profile given = standard");
  assert.ok(!plan.tokens.some((t) => t.kind === "break"), "standard: no break of any kind");
  for (const profile of PROFILES) {
    for (const rule of da.planDanishSpeech(busy, { profile }).applied) {
      const isPause = da.DA_PROSODY_RULES.some((r) => r.id === rule);
      if (isPause) assert.ok(da.DA_SPEECH_PROFILES[profile].includes(rule), profile + " allows " + rule);
    }
  }
});

test("profiles: an unknown profile is refused everywhere (engine, canonical request, Worker body)", () => {
  for (const bad of ["", "Kilde", "all", "__proto__", "constructor", 1, null]) {
    assert.equal(da.planDanishSpeech("Hej. Med dig.", { profile: bad }).ok, false, String(bad));
    assert.equal(canonicalTtsRequest("Hej. Med dig.", undefined, { profile: bad }).ok, false, String(bad));
    assert.equal(validateTtsBody({ segments: [{ text: "Hej. Med dig.", lang: "da-DK" }], profile: bad }).ok, false, String(bad));
    assert.equal(da.runSpeechPart("da-DK", "Frederik 7. kom.", { profile: bad }), null);
  }
  assert.equal(da.isSpeechProfile("kilde"), true);
  assert.equal(da.isSpeechProfile("toString"), false);
});

test("regression: ordinary quiz questions get no added pause — not even long ones with many sentences", async () => {
  const quiz = [...QUESTIONS,
    "Kongen tabte magten. Folket fik valgret. Hvem vandt? Skriv svaret.",
    "Læs teksten. Hvad betyder ordet?\na) noget\nb) andet",
    "Ordforklaringer: x = y · z = w. Hvad er rigtigt?",
    "Svaret er – måske – 4. Prøv igen.",
    "Bo = må. Hvad betyder det?"];
  for (const q of quiz) {
    const plan = planTtsRequests(q);
    assert.equal(plan.ok, true, q);
    for (const part of plan.parts) {
      for (const run of part.segments) {
        if (typeof run.speech === "string") {
          assert.ok(!/<break /.test(run.speech), "no <break> in a quiz question: " + q.slice(0, 50));
          assert.equal(run.profile, "standard");
        }
      }
      assert.deepEqual(Object.keys(ttsRequestBody(part)), ["segments"], "no profile in the body: " + q.slice(0, 40));
    }
  }
  // A question with no pronunciation case keeps its exact old request and key.
  for (const [i, q] of QUESTIONS.entries()) {
    if (i === 2) continue; // S3's question has "skulle" (an approved pronunciation rule, not rhythm)
    assert.deepEqual(canonicalTtsRequest(q), canonicalTtsRequest(q, undefined, { speech: false }), "Q" + (i + 1));
  }
  const q3 = canonicalTtsRequest(QUESTIONS[2]).value.segments[0];
  assert.equal(da.speechFragment(q3.speech), escapeForSsml(QUESTIONS[2]).replace("skulle", '<phoneme alphabet="ipa" ph="ˈsgulə">skulle</phoneme>'));
});

test("profile policy: only metadata decides — quiz/option/game = standard, a source = kilde, the approved § 2 = kilde-laesepause", async () => {
  const p2 = TEXTS[4];
  assert.equal(await resolveSpeechProfile(undefined, p2), "standard", "no context");
  assert.equal(await resolveSpeechProfile({ subject: "historie" }, p2), "standard", "a question context");
  assert.equal(await resolveSpeechProfile({ target: "question" }, p2), "standard");
  assert.equal(await resolveSpeechProfile({ target: "constructor" }, p2), "standard");
  assert.equal(await resolveSpeechProfile({ target: "source" }, p2), "kilde-laesepause", "§ 2 as heard in trial B (B4)");
  assert.equal(await resolveSpeechProfile({ target: "source" }, TEXTS[6]), "kilde-laesepause", "S7 shows the same § 2");
  assert.equal(await resolveSpeechProfile({ target: "source" }, p2.replace("domstolene.", "domstolene!")), "kilde", "a changed text loses the approval");
  for (const i of [1, 2, 3, 5]) assert.equal(await resolveSpeechProfile({ target: "source" }, TEXTS[i]), "kilde", "S" + (i + 1));
  assert.equal(await resolveSpeechProfile({ target: "source" }, "En helt ny kilde. Med to sætninger."), "kilde", "other sources: no sentence pause");
  assert.equal(await resolveSpeechProfile(null, null), "standard");
  assert.equal(await resolveSpeechProfile({ target: "source" }, 42), "kilde");
  for (const a of SPEECH_PROFILE_ASSIGNMENTS) {
    assert.ok(da.isSpeechProfile(a.profile) && Object.prototype.hasOwnProperty.call(SPEECH_PROFILE_TARGETS, a.target), a.id);
    assert.match(a.sha256, /^[0-9a-f]{64}$/);
    assert.ok(TEXTS.some((t) => sha(t.normalize("NFC")) === a.sha256), a.id + ": the hash is of an approved text");
  }
  // The trial clips' production profiles are the ones the real texts resolve to.
  for (const c of TRIAL_B.clips) {
    const row = PILOT.rows.find((r) => (r.content.stimulus.text ?? r.content.stimulus.alt).normalize("NFC").includes(c.piece.trim()));
    if (row.content.stimulus.kind !== "source") { assert.equal(c.id, "B5"); continue; }
    assert.equal(await resolveSpeechProfile({ target: "source" }, row.content.stimulus.text), PROD_PROFILE[c.id], c.id);
  }
  assert.equal(PILOT.rows[0].content.stimulus.kind, "image", "S1 is an image: its description is not read aloud in the app");
});

test("ordinary short Danish texts are unchanged: same request and same key as before the layer", async () => {
  for (const t of ["Hvad er hovedstaden i Danmark?", "Vælg det rigtige svar.", "Hvilket tal er størst?", "Hvad er 2 + 2?",
    "Skriv ordet: ___", "Han må ikke, og du skal gå."]) {
    const on = canonicalTtsRequest(t);
    const off = canonicalTtsRequest(t, undefined, { speech: false });
    assert.deepEqual(on, off, t);
    assert.deepEqual(Object.keys(on.value.segments[0]), ["lang", "voice", "text"], t);
    assert.equal(await ttsKey(on.value), await ttsKey(off.value));
  }
});

// ── Safety ──────────────────────────────────────────────────────────────────────────────────────
test("SSML injection: all text and attributes are escaped; unsafe alias/IPA/break are refused", () => {
  const out = say('Frederik 7. <break time="20s"/> & </voice><voice name="x"> \'');
  assert.ok(!/<break time="20s"/.test(out));
  assert.ok(!/<\/voice>/.test(out));
  assert.match(out, /&lt;break time=&quot;20s&quot;\/&gt; &amp; &lt;\/voice&gt;/);
  assert.throws(() => da.renderSsml({ ok: true, tokens: [{ kind: "sub", start: 0, end: 1, shown: "x", alias: '"/><audio src="http://x"/>' }] }), /unsafe_alias/);
  assert.throws(() => da.renderSsml({ ok: true, tokens: [{ kind: "phoneme", start: 0, end: 1, shown: "x", ipa: '"/>' }] }), /unsafe_ipa/);
  assert.throws(() => da.renderSsml({ ok: true, tokens: [{ kind: "break", start: 0, end: 1, shown: "·", ms: 99999 }] }), /unsafe_break/);
});

test("the Worker only ever builds SSML from text: a forged speech part is refused before Azure", async () => {
  const bucket = memoryBucket();
  const calls = [];
  const coordinator = new TtsClipCoordinator({}, {});
  coordinator.service = createClipService({ bucket, synthesize: async (c) => { calls.push(c); return { audio: new Uint8Array([1]), words: [] }; } });
  const honest = canonicalTtsRequest("kong Frederik 7. en ny grundlov").value;
  const forged = { ...honest, segments: [{ ...honest.segments[0], speech: 'da-1|<audio src="https://x"/>' }] };
  const forgedKey = await ttsKey(forged);
  const send = (key, canonical) => coordinator.fetch(new Request("https://tts-clip.internal/create", { method: "POST", body: JSON.stringify({ key, canonical }) }));
  assert.equal((await send(forgedKey, forged)).status, 400);
  const noSource = { ...honest, segments: [{ lang: "da-DK", voice: honest.segments[0].voice, text: honest.segments[0].text, speech: honest.segments[0].speech }] };
  assert.equal((await send(await ttsKey(noSource), noSource)).status, 400);
  assert.equal(calls.length, 0, "nothing reached Azure");
  const ok = await send(await ttsKey(honest), honest);
  assert.equal(ok.status, 200);
  assert.equal(calls.length, 1);
  assert.match(buildSsml(calls[0]), /<sub alias="den syvende">7<\/sub>/);
});

// ── English and mixed requests ─────────────────────────────────────────────────────────────────
test("English runs get no Danish rules; a mixed request changes only its Danish run", async () => {
  const english = canonicalTtsRequest(undefined, [{ lang: "en-GB", text: "King Frederik 7. says Folkethinget = x · y. Next." }]);
  assert.deepEqual(Object.keys(english.value.segments[0]), ["lang", "voice", "text"]);
  assert.equal(await ttsKey(english.value), await ttsKey(canonicalTtsRequest(undefined, [{ lang: "en-GB", text: "King Frederik 7. says Folkethinget = x · y. Next." }], { speech: false }).value));
  const mixed = canonicalTtsRequest(undefined, [{ lang: "da-DK", text: "Kong Frederik 7. siger" }, { lang: "en-GB", text: "the 7th King. Hello." }]);
  assert.equal(typeof mixed.value.segments[0].speech, "string");
  assert.deepEqual(Object.keys(mixed.value.segments[1]), ["lang", "voice", "text"]);
  const ssml = buildSsml(mixed.value);
  assert.match(ssml, /<voice name="da-DK-ChristelNeural">Kong Frederik <sub alias="den syvende">7<\/sub> siger<\/voice>/);
  assert.match(ssml, /<voice name="en-GB-SoniaNeural">the 7th King\. Hello\.<\/voice>/);
  const words = [{ w: "Kong", t: 0, d: 100 }, { w: "Frederik", t: 100, d: 200 }, { w: "den", t: 300, d: 80 }, { w: "syvende", t: 380, d: 300 },
    { w: "siger", t: 680, d: 200 }, { w: "the", t: 900, d: 60 }, { w: "7th", t: 960, d: 200 }, { w: "King", t: 1160, d: 200 }];
  assert.deepEqual(da.remapRunWords(mixed.value.segments, words).map((w) => w.w), ["Kong", "Frederik", "7", "siger", "the", "7th", "King"]);
});

// ── E. Canonical request, cache keys, backwards compatibility, rollback ─────────────────────────
test("speech text keeps line breaks but normalises to exactly the displayed request text", () => {
  for (const t of [...TEXTS, " a \t b \r\n\r\n\n c \n", "x \ny", "Skriv: ___ og __ her."]) {
    const src = da.speechSourceText(t.normalize("NFC").replace(/_{2,}/gu, " " + TTS_BLANK + " "));
    assert.equal(normalizeTtsText(src), normalizeTtsText(t), JSON.stringify(t).slice(0, 40));
    assert.ok(!/\n{3,}/u.test(src) && !/[^\S\n]{2,}/u.test(src));
  }
});

test("trial B: the key formula is the trial's; § 35 del 2, § 2 and S1 get exactly the clips the owner approved", async () => {
  for (const c of TRIAL_B.clips) {
    const request = canonicalTtsRequest(c.piece);
    assert.equal(request.ok, true, c.id);
    const run = request.value.segments[0];
    assert.equal(run.text, c.text, c.id + ": displayed text unchanged");
    // Same formula as the trial driver: the locked fragment gives the trial key.
    assert.equal(await ttsKey({ ...request.value, segments: [{ ...run, speech: "da-1|" + c.fragment }] }), c.bKey, c.id);
    // Rollback (layer off) gives exactly the key of the original clip (trial A).
    assert.equal(await ttsKey(canonicalTtsRequest(c.piece, undefined, { speech: false }).value), c.aKey, c.id);
  }
  for (const id of ["B1", "B3", "B4", "B5"]) {
    const c = clip(id);
    const request = canonicalTtsRequest(c.piece, undefined, { profile: PROD_PROFILE[id] }).value;
    assert.equal(da.speechFragment(request.segments[0].speech), c.fragment, id);
    assert.equal(await ttsKey(request), c.bKey, id + ": production key = approved trial clip");
  }
});

test("trial B: the one documented difference is '30te' in § 35 del 1; S2 keeps its B rhythm (no sentence pause)", async () => {
  const b2 = clip("B2");
  const prod2 = da.speechFragment(canonicalTtsRequest(b2.piece, undefined, SRC).value.segments[0].speech);
  assert.equal(prod2, b2.fragment.replace("sit 30te Aar", 'sit <sub alias="tredivte">30te</sub> Aar'));
  assert.notEqual(await ttsKey(canonicalTtsRequest(b2.piece, undefined, SRC).value), b2.bKey);
  // S2 del 1: B1 was sent WITHOUT the sentence rule (it was an "experiment" rule, included only for
  // B4 and B5). With profile kilde production = B1 exactly; kilde-laesepause would add 3 untested pauses.
  const b1 = clip("B1");
  assert.deepEqual(b1.include, ["active", "trial"]);
  assert.deepEqual(clip("B4").include, ["active", "experiment"]);
  const prod1 = da.speechFragment(canonicalTtsRequest(b1.piece, undefined, SRC).value.segments[0].speech);
  assert.equal(prod1, b1.fragment);
  assert.ok(!/<break /.test(prod1));
  const untested = da.speechFragment(canonicalTtsRequest(b1.piece, undefined, READ).value.segments[0].speech);
  assert.equal((untested.match(/<break time="400ms"\/>/g) || []).length, 3);
  assert.equal(untested.replace(/<break time="400ms"\/>/g, ""), b1.fragment);
  // S2 del 2 (heard only as A): no pause of any kind; only the approved "skulle" pronunciation.
  const s2 = planTtsRequests(TEXTS[1], undefined, SRC);
  assert.equal(s2.parts.length, 2);
  const del2 = s2.parts[1].segments[0];
  assert.ok(!/<break /.test(del2.speech));
  assert.equal(da.speechFragment(del2.speech).replace(/<phoneme alphabet="ipa" ph="ˈsgulə">skulle<\/phoneme>/g, "skulle"), escapeForSsml(del2.text));
});

test("browser and Worker agree on every key: the POST body recreates the same request (long texts in parts, every profile)", async () => {
  for (const t of [...TEXTS, ...QUESTIONS]) for (const profile of PROFILES) {
    const plan = planTtsRequests(t, undefined, { profile });
    assert.equal(plan.ok, true);
    for (const part of plan.parts) {
      const body = ttsRequestBody(part);
      const speechRun = part.segments.find((r) => typeof r.speech === "string");
      assert.equal(body.profile, speechRun && profile !== "standard" ? profile : undefined);
      const checked = validateTtsBody(JSON.parse(JSON.stringify(body)));
      assert.equal(checked.ok, true);
      assert.deepEqual(checked.value, part);
      assert.equal(await ttsKey(checked.value), await ttsKey(part));
      for (const run of part.segments) if (typeof run.speech !== "string") assert.equal(body.segments[part.segments.indexOf(run)].text, run.text);
    }
  }
});

test("long sources are still split into parts of at most 800 displayed characters, in reading order", () => {
  const p35 = TEXTS.find((t) => t.includes("Folkethinget"));
  const plan = planTtsRequests(p35, undefined, SRC);
  assert.equal(plan.parts.length, 2);
  assert.ok(plan.parts.every((p) => p.segments.reduce((n, r) => n + r.text.length, 0) <= 800));
  assert.equal(plan.parts.map((p) => p.segments.map((r) => r.text).join(" ")).join(" "), normalizeTtsText(p35));
  assert.ok(plan.parts.every((p) => typeof p.segments[0].speech === "string"));
  assert.deepEqual(plan.parts.map((p) => ttsRequestBody(p).segments[0].text.includes("\n")), [true, false], "del 1 keeps its list lines");
});

test("which approved sources change key in production (their real profile); S1 is an image and is not read aloud", async () => {
  const changed = [];
  for (const [i, row] of PILOT.rows.entries()) {
    const st = row.content.stimulus;
    if (st.kind !== "source") continue;
    const profile = await resolveSpeechProfile({ target: "source" }, st.text);
    if (planTtsRequests(st.text, undefined, { profile }).parts.some((p) => p.segments.some((r) => typeof r.speech === "string"))) changed.push("S" + (i + 1));
  }
  assert.deepEqual(changed, ["S2", "S3", "S4", "S5", "S6", "S7"]);
});

test("rollback switch: the layer is on, and switching it off restores every old request exactly", () => {
  assert.equal(da.DA_SPEECH_ENABLED, true);
  for (const t of TEXTS) for (const profile of PROFILES) {
    for (const piece of planTtsRequests(t, undefined, { profile }).parts) {
      const off = canonicalTtsRequest(undefined, ttsRequestBody(piece).segments, { speech: false, profile });
      assert.ok(off.value.segments.every((r) => Object.keys(r).join() === "lang,voice,text"));
      assert.deepEqual(off.value.segments.map((r) => r.text), piece.segments.map((r) => r.text));
    }
  }
});

// ── Worker SSML and metadata ────────────────────────────────────────────────────────────────────
test("Worker SSML: the speech fragment inside <voice>; blanks are still the fixed pause; plain runs as before", () => {
  const c = clip("B3");
  const request = canonicalTtsRequest(c.piece, undefined, SRC).value;
  assert.equal(buildSsml(request), '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="da-DK"><voice name="da-DK-ChristelNeural">' + c.fragment + "</voice></speak>");
  const blank = canonicalTtsRequest("Frederik 7. skrev ___ i 1849.").value;
  assert.match(buildSsml(blank), new RegExp('<sub alias="den syvende">7</sub> skrev <break time="' + BLANK_BREAK_MS + 'ms"/> i 1849\\.'));
  const plain = canonicalTtsRequest("Skriv ___ her.").value;
  assert.equal(buildSsml(plain), '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="da-DK"><voice name="da-DK-ChristelNeural">Skriv <break time="600ms"/> her.</voice></speak>');
});

test("word timings: Azure's real trial-B boundaries map back to the displayed text (no word lost)", () => {
  for (const c of TRIAL_B.clips) {
    const request = canonicalTtsRequest(c.piece, undefined, { profile: PROD_PROFILE[c.id] }).value;
    const meta = buildClipMeta("k", request, { audio: new Uint8Array(3), words: c.azureWords }, "2026-11-23T00:00:00.000Z");
    assert.deepEqual(meta.words, c.words, c.id + ": same mapping as in the approved trial");
    assert.equal(meta.speech, "da-1");
    assert.equal(meta.text, c.text);
    assert.equal(alignWords(meta.text, meta.words).length, meta.words.length, c.id + ": every word found in the shown text");
  }
  const b1 = clip("B1");
  assert.ok(b1.azureWords.some((w) => w.w === "syvende") && !b1.azureWords.some((w) => w.w === "7"), "Azure said 'den syvende'");
  const naive = alignWords(b1.text, b1.azureWords);
  assert.ok(naive.length < b1.azureWords.length, "without the mapping, '7' would not be highlighted");
  const mapped = alignWords(b1.text, buildClipMeta("k", canonicalTtsRequest(b1.piece, undefined, SRC).value, { audio: new Uint8Array(1), words: b1.azureWords }, "x").words);
  assert.ok(mapped.some((w) => b1.text.substr(w.charIndex, w.charLength) === "7"));
});

test("word timings: '30te' is highlighted whether Azure reports 'tredivte' or '30te'", () => {
  const b2 = clip("B2");
  const request = canonicalTtsRequest(b2.piece, undefined, SRC).value;
  const asAlias = b2.azureWords.map((w) => (w.w === "30te" ? { ...w, w: "tredivte" } : w));
  for (const words of [b2.azureWords, asAlias]) {
    const meta = buildClipMeta("k", request, { audio: new Uint8Array(1), words }, "x");
    assert.deepEqual(meta.words.map((w) => w.w), b2.words.map((w) => w.w));
    const tl = alignWords(meta.text, meta.words);
    assert.ok(tl.some((w) => meta.text.substr(w.charIndex, w.charLength) === "30te"));
  }
});

test("metadata of a clip without the layer has exactly the old fields", () => {
  const request = canonicalTtsRequest("Hej").value;
  const meta = buildClipMeta("k", request, { audio: new Uint8Array(2), words: [{ w: "Hej", t: 0, d: 10 }] }, "x");
  assert.deepEqual(Object.keys(meta), ["v", "key", "audio", "format", "segments", "text", "words", "approxDurationMs", "bytes", "createdAt"]);
});

// ── Highlighting of very short words ("at" in § 35) ─────────────────────────────────────────────
/** Words shown by a 50 ms ticker over a timeline, as the provider's highlighter emits them. */
function shownSequence(timeline, pick, { phase = 0, step = 50, end } = {}) {
  const out = [];
  let last = -1;
  const stop = end ?? timeline[timeline.length - 1].t + 500;
  for (let ms = phase; ms <= stop; ms += step) {
    const index = pick(timeline, ms, last);
    if (index === last || index < 0) continue;
    last = index;
    out.push(index);
  }
  return out;
}

test("highlighting: the 25 ms 'at' in 'ikke at betale' is no longer skipped (A and B timings, every tick phase, 1× and 2×)", () => {
  const b3 = clip("B3");
  for (const [label, words] of [["A", b3.aWords], ["B", b3.words]]) {
    const timeline = alignWords(b3.text, words);
    const at = timeline.findIndex((w, i) => b3.text.substr(w.charIndex, w.charLength) === "at" && b3.text.substr(timeline[i - 1].charIndex, 4) === "ikke");
    assert.ok(at > 0 && timeline[at].d <= 25, label + ": the short word exists");
    let oldMissed = 0;
    for (const step of [50, 100]) { // 1× and 2× (media ms per 50 ms tick)
      for (let phase = 0; phase < step; phase += 5) {
        const seq = shownSequence(timeline, highlightIndexAt, { phase, step });
        assert.deepEqual(seq, timeline.map((_, i) => i), `${label} step ${step} phase ${phase}: every word, in order`);
        if (!shownSequence(timeline, (tl, ms) => wordIndexAt(tl, ms), { phase, step }).includes(at)) oldMissed += 1;
      }
    }
    assert.ok(oldMissed > 0, label + ": documents the old behaviour (skipped at some phases)");
  }
});

test("highlighting: a seek jumps straight to the current word; the catch-up never runs ahead of the audio", () => {
  const timeline = [{ t: 0 }, { t: 100 }, { t: 125 }, { t: 400 }, { t: 2000 }, { t: 2100 }].map((w, i) => ({ charIndex: i * 2, charLength: 1, d: 25, ...w }));
  assert.equal(highlightIndexAt(timeline, 140, 0), 1, "the passed short word first");
  assert.equal(highlightIndexAt(timeline, 190, 1), 2);
  assert.equal(highlightIndexAt(timeline, 2150, 1), 5, "seek: no crawl through old words");
  assert.equal(highlightIndexAt(timeline, -5, -1), -1);
  assert.equal(highlightIndexAt(timeline, 10, -1), 0);
  for (let ms = 0; ms < 2300; ms += 7) for (let last = -1; last < timeline.length; last++) {
    const i = highlightIndexAt(timeline, ms, last);
    assert.ok(i <= wordIndexAt(timeline, ms), "never a word that has not started");
  }
  assert.equal(HIGHLIGHT_CATCH_UP_MS, 250);
});

test("provider: a short word passed between two ticks still gets its highlight", async () => {
  const created = [];
  globalThis.Audio = function (src) {
    this.src = src; this.paused = true; this.currentTime = 0; this.listeners = {};
    this.addEventListener = (name, fn) => { (this.listeners[name] ||= []).push(fn); };
    this.emit = (name) => { for (const fn of this.listeners[name] || []) fn(); };
    this.removeAttribute = () => {};
    this.pause = () => { this.paused = true; };
    this.play = () => { this.paused = false; this.emit("playing"); return Promise.resolve(); };
    created.push(this);
  };
  const fetchImpl = async (url) => {
    const key = String(url).match(/([0-9a-f]{64})/)[1];
    return new Response(JSON.stringify({ key, audio: ttsClipPaths(key).audio, words: [
      { w: "ikke", t: 0, d: 213 }, { w: "at", t: 213, d: 25 }, { w: "betale", t: 238, d: 375 },
    ] }), { status: 200 });
  };
  const provider = createAzureProvider({ fetchImpl, getAccessToken: async () => "tok" });
  const boundaries = [];
  try {
    assert.equal(await provider.speak({ text: "ikke at betale", onBoundary: (b) => boundaries.push(b) }), true);
    created[0].currentTime = 0.26; created[0].emit("timeupdate");
    created[0].currentTime = 0.31; created[0].emit("timeupdate");
    assert.deepEqual(boundaries, [{ charIndex: 0, charLength: 4 }, { charIndex: 5, charLength: 2 }, { charIndex: 8, charLength: 6 }]);
  } finally {
    provider.stop();
  }
});

test("provider: a miss POSTs the speech text (line breaks kept), and the Worker's key matches", async () => {
  const created = [];
  globalThis.Audio = function (src) {
    this.src = src; this.paused = true; this.currentTime = 0; this.listeners = {};
    this.addEventListener = (name, fn) => { (this.listeners[name] ||= []).push(fn); };
    this.emit = () => {};
    this.removeAttribute = () => {};
    this.pause = () => { this.paused = true; };
    this.play = () => { this.paused = false; return Promise.resolve(); };
    created.push(this);
  };
  const posts = [];
  const fetchImpl = async (url, init) => {
    if (String(url).endsWith(".json")) return new Response("nf", { status: 404 });
    posts.push(JSON.parse(init.body));
    const checked = validateTtsBody(JSON.parse(init.body));
    const key = await ttsKey(checked.value);
    return new Response(JSON.stringify({ key, audio: ttsClipPaths(key).audio, words: [] }), { status: 200 });
  };
  const provider = createAzureProvider({ fetchImpl, getAccessToken: async () => "tok" });
  const text = "medmindre han:\na) uden hjem;\nb) fattig. Frederik 7. skrev.";
  try {
    assert.equal(await provider.speak({ text }), true, "the Worker's key equals the browser's key (validMeta)");
    assert.deepEqual(posts, [{ segments: [{ text, lang: "da-DK" }] }], "standard: no profile field (the body an old Worker understands)");
    assert.equal(await provider.speak({ text: "Kongen tabte. Folket vandt.", speechProfile: "kilde-laesepause" }), true, "profile: keys still agree");
    assert.deepEqual(posts[1], { segments: [{ text: "Kongen tabte. Folket vandt.", lang: "da-DK" }], profile: "kilde-laesepause" });
    assert.equal(await provider.speak({ text: "Kongen tabte. Folket vandt.", speechProfile: "kilde" }), true, "kilde: nothing to change, plain request");
    assert.deepEqual(posts[2], { segments: [{ text: "Kongen tabte. Folket vandt.", lang: "da-DK" }] });
    assert.equal(provider.canSpeak({ text: "Hej", speechProfile: "ukendt" }), false, "an unknown profile is never voiced");
  } finally {
    provider.stop();
  }
});

test("Worker: a profile is rebuilt from the body, never trusted from the message; unknown profiles are refused", async () => {
  const bucket = memoryBucket();
  const calls = [];
  const coordinator = new TtsClipCoordinator({}, {});
  coordinator.service = createClipService({ bucket, synthesize: async (c) => { calls.push(c); return { audio: new Uint8Array([1]), words: [] }; } });
  const send = (key, canonical) => coordinator.fetch(new Request("https://tts-clip.internal/create", { method: "POST", body: JSON.stringify({ key, canonical }) }));
  const read = canonicalTtsRequest(TEXTS[4], undefined, READ).value;
  assert.equal(read.segments[0].profile, "kilde-laesepause");
  const swapped = { ...read, segments: [{ ...read.segments[0], profile: "standard" }] };
  assert.equal((await send(await ttsKey(swapped), swapped)).status, 400, "profile and fragment disagree");
  const unknown = { ...read, segments: [{ ...read.segments[0], profile: "alt" }] };
  assert.equal((await send(await ttsKey(unknown), unknown)).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await send(await ttsKey(read), read)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal((buildSsml(calls[0]).match(/<break time="400ms"\/>/g) || []).length, 3, "§ 2: the three approved sentence pauses (B4)");
  assert.equal(await ttsKey(calls[0]), clip("B4").bKey, "§ 2 = the approved trial-B clip");
});

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────
function escapeForSsml(text) {
  return da.escapeXml(normalizeTtsText(text));
}

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) { const v = objects.get(key); return v === undefined ? null : { text: async () => v }; },
    async put(key, value) { objects.set(key, typeof value === "string" ? value : "bin"); },
  };
}

test("fixture integrity: trial-B fixture is the locked list (5 clips, unique keys)", () => {
  assert.equal(TRIAL_B.clips.length, 5);
  assert.equal(new Set(TRIAL_B.clips.map((c) => c.bKey)).size, 5);
  for (const c of TRIAL_B.clips) assert.match(sha(c.fragment), /^[0-9a-f]{64}$/);
});

// ── The app's player: the profile follows the existing metadata (adapters/quiz.js) ───────────────
test("player: a source sends its approved profile; a quiz question sends none (end to end, fake DOM and network)", async () => {
  const { attachReadAloudControl, stopReadAloud } = await import("../../js/read-aloud/adapters/quiz.js");
  class El {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.textContent = ""; this.value = ""; this.disabled = false;
      this.classList = { add() {}, remove() {} }; }
    appendChild(c) { this.children.push(c); return c; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    find(cls) { if (this.className === cls) return this; for (const c of this.children) { const x = c.find && c.find(cls); if (x) return x; } return null; }
  }
  const posts = [];
  const saved = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  globalThis.document = { createElement: (t) => new El(t), createTextNode: (t) => ({ text: t }) };
  globalThis.window = { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) } } };
  globalThis.Audio = function (src) {
    this.src = src; this.paused = true; this.currentTime = 0;
    this.addEventListener = () => {}; this.removeAttribute = () => {}; this.pause = () => { this.paused = true; };
    this.play = () => { this.paused = false; return Promise.resolve(); };
  };
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith(".json")) return new Response("nf", { status: 404 });
    const body = JSON.parse(init.body);
    posts.push(body);
    const key = await ttsKey(validateTtsBody(body).value);
    return new Response(JSON.stringify({ key, audio: ttsClipPaths(key).audio, words: [] }), { status: 200 });
  };
  const play = async (text, context) => {
    const box = new El("blockquote");
    attachReadAloudControl(box, text, context);
    const toggle = box.find("read-aloud-btn read-aloud-toggle");
    assert.ok(toggle, "the player rendered");
    toggle.listeners.click();
    for (let i = 0; i < 50 && posts.length < want; i++) await new Promise((r) => setTimeout(r, 2));
  };
  let want = 0;
  try {
    want = 1; await play(TEXTS[4], { subject: "historie", target: "source" });           // § 2 as a source
    want = 2; await play(QUESTIONS[4] + " Frederik 7. kom.", { subject: "historie" });   // a quiz question
    want = 3; await play(TEXTS[1], { subject: "historie", target: "source" });           // S2 as a source
    const by = (start) => posts.find((p) => p.segments[0].text.startsWith(start));
    posts[0] = by("§ 2:"); posts[1] = by(QUESTIONS[4].slice(0, 20)); posts[2] = by("Den 5. juni");
    assert.ok(posts[0] && posts[1] && posts[2]);
    assert.equal(posts[0].profile, "kilde-laesepause");
    assert.equal((buildSsml(validateTtsBody(posts[0]).value).match(/<break time="400ms"\/>/g) || []).length, 3);
    assert.equal(await ttsKey(validateTtsBody(posts[0]).value), clip("B4").bKey, "§ 2 = the approved B4 clip");
    assert.equal(posts[1].profile, undefined, "a quiz question: no profile");
    assert.ok(!/<break /.test(buildSsml(validateTtsBody(posts[1]).value)), "a quiz question: no added pause");
    assert.equal(posts[2].profile, "kilde", "S2: kilde (no sentence pause)");
    assert.ok(!/<break /.test(buildSsml(validateTtsBody(posts[2]).value)), "S2 del 1: no pause, as heard in B1");
    assert.equal(await ttsKey(validateTtsBody(posts[2]).value), clip("B1").bKey, "S2 del 1 = the approved B1 clip");
  } finally {
    stopReadAloud();
    globalThis.document = saved.document; globalThis.window = saved.window; globalThis.fetch = saved.fetch;
    if (saved.document === undefined) delete globalThis.document;
    if (saved.window === undefined) delete globalThis.window;
  }
});
