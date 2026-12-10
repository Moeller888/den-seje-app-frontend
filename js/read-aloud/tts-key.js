// ── Read-aloud clip identity (157P) ──────────────────────────────────────────
// ONE definition of "which clip is this", shared by the browser provider, the Cloudflare
// Worker (worker/) and the offline generator (tools/read-aloud/). All three build the same
// canonical request and hash it the same way, so Edge, Chrome, Firefox and Safari ask for
// the same URL and receive the same cached file.
//
// The key covers: normalised text per language run, the run languages, the voice names,
// the audio format and TTS_CACHE_VERSION. Changing any of them yields a new key (= a new
// file); a shipped clip is never overwritten. Bump TTS_CACHE_VERSION to re-voice everything.
//
// Danish speech layer (D-362 / #736, js/read-aloud/da-speech.js): a da-DK run whose speech plan
// changes how it is said (pronunciation, pauses) carries two extra fields:
//   source  the run text with its line breaks kept (what the plan is computed from)
//   speech  "da-1|<SSML fragment>" — part of the key, so a changed rule yields a new clip
//   profile the pause profile the plan was made with (da-speech.js DA_SPEECH_PROFILES). It is not
//           hashed on its own: it only matters through the fragment, which it shapes.
// A run whose plan changes nothing has neither field: its request, key and cached clip are exactly
// as before. The displayed text (`text`) is never changed.

import { DA_DEFAULT_PROFILE, DA_SPEECH_ENABLED, isSpeechProfile, runSpeechPart, speechSourceText } from "./da-speech.js";

export const TTS_CACHE_VERSION = 1;

/** Azure Neural voice per supported language run. The only voices production plays. */
export const TTS_VOICES = Object.freeze({
  "da-DK": "da-DK-ChristelNeural",
  "en-GB": "en-GB-SoniaNeural",
});

export const TTS_FORMAT = "audio-24khz-48kbitrate-mono-mp3";

/** Input limits, enforced identically in the browser and the Worker. */
export const TTS_LIMITS = Object.freeze({ maxChars: 800, maxSegments: 24 });

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;

/**
 * A gap-fill blank ("You ___ my friend") is read as a pause, never as "underscore underscore".
 * Two or more underscores become this marker; the Worker's SSML turns it into a <break>.
 * Because the marker is part of the normalised text, every blank text gets a new key, so a
 * clip cached before this rule (which said "underscore") is never served again.
 */
export const TTS_BLANK = "…";

/** NFC, blanks → TTS_BLANK, whitespace collapsed to single spaces, trimmed. Non-strings become "". */
export function normalizeTtsText(value) {
  if (typeof value !== "string") return "";
  return value.normalize("NFC").replace(/_{2,}/gu, " " + TTS_BLANK + " ").replace(/\s+/gu, " ").trim();
}

/** Like normalizeTtsText, but line breaks are kept (the speech layer reads list and paragraph structure). */
function speechSource(value) {
  if (typeof value !== "string") return "";
  return speechSourceText(value.normalize("NFC").replace(/_{2,}/gu, " " + TTS_BLANK + " "));
}

/**
 * Build the canonical synthesis request. Adjacent runs of the same language are merged so
 * the voice only switches where the language does.
 * @param {string} text
 * @param {{text:string, lang:string}[]} [segments]
 * @param {{speech?:boolean, profile?:string}} [options]  speech: the Danish speech layer (default
 *        DA_SPEECH_ENABLED); profile: the pause profile (default "standard" = no added pauses)
 * @returns {{ok:true, value:{v:number, format:string,
 *            segments:{lang:string, voice:string, text:string, source?:string, speech?:string, profile?:string}[]}}
 *          | {ok:false, error:string}}
 */
export function canonicalTtsRequest(text, segments, options) {
  try {
    if (typeof text !== "string" && !Array.isArray(segments)) return { ok: false, error: "missing_text" };
    if (typeof text === "string" && CONTROL_CHARS.test(text)) return { ok: false, error: "invalid_text" };
    const profile = options && options.profile !== undefined ? options.profile : DA_DEFAULT_PROFILE;
    if (!isSpeechProfile(profile)) return { ok: false, error: "invalid_profile" };
    const source = Array.isArray(segments) && segments.length > 0
      ? segments
      : [{ text, lang: "da-DK" }];
    if (source.length > TTS_LIMITS.maxSegments) return { ok: false, error: "too_many_segments" };

    const runs = [];
    for (const segment of source) {
      if (!segment || typeof segment !== "object") return { ok: false, error: "invalid_segment" };
      if (typeof segment.text !== "string" || CONTROL_CHARS.test(segment.text)) return { ok: false, error: "invalid_text" };
      const lang = typeof segment.lang === "string" ? segment.lang : "";
      if (!Object.prototype.hasOwnProperty.call(TTS_VOICES, lang)) return { ok: false, error: "unsupported_language" };
      const runText = normalizeTtsText(segment.text);
      if (!runText) continue;
      const runSource = speechSource(segment.text);
      const last = runs.length > 0 ? runs[runs.length - 1] : null;
      if (last && last.lang === lang) { last.text = last.text + " " + runText; last.source = last.source + " " + runSource; }
      else runs.push({ lang, voice: TTS_VOICES[lang], text: runText, source: runSource });
    }
    if (runs.length === 0) return { ok: false, error: "empty_text" };
    const chars = runs.reduce((sum, run) => sum + run.text.length, 0);
    if (chars > TTS_LIMITS.maxChars) return { ok: false, error: "text_too_long" };
    const enabled = options && typeof options.speech === "boolean" ? options.speech : DA_SPEECH_ENABLED;
    const out = runs.map((run) => {
      const speech = runSpeechPart(run.lang, run.source, { enabled, profile });
      return speech === null
        ? { lang: run.lang, voice: run.voice, text: run.text }
        : { lang: run.lang, voice: run.voice, text: run.text, source: run.source, speech, profile };
    });
    return { ok: true, value: { v: TTS_CACHE_VERSION, format: TTS_FORMAT, segments: out } };
  } catch (_e) {
    return { ok: false, error: "invalid_request" };
  }
}

/** Plain text of a canonical request (runs joined by a space). */
export function canonicalText(canonical) {
  const runs = canonical && Array.isArray(canonical.segments) ? canonical.segments : [];
  return runs.map((run) => run.text).join(" ");
}

/**
 * The request body that recreates exactly this canonical request in the Worker (POST /api/tts).
 * A run with a speech part sends its speech text (line breaks kept); every other run sends its
 * normalised text, as it always has. A pause profile other than "standard" is sent as `profile`;
 * without it the Worker uses "standard", so a body from before the profiles means what it meant.
 */
export function ttsRequestBody(canonical) {
  const runs = canonical && Array.isArray(canonical.segments) ? canonical.segments : [];
  const segments = runs.map((run) => ({ text: typeof run.speech === "string" ? run.source : run.text, lang: run.lang }));
  const profiled = runs.find((run) => typeof run.speech === "string" && run.profile !== undefined && run.profile !== DA_DEFAULT_PROFILE);
  return profiled ? { segments, profile: profiled.profile } : { segments };
}

/**
 * SHA-256 (hex) of the canonical request. Field order is fixed here, not taken from the input.
 * Without a speech part the hashed value is exactly the one used since 157P (same keys, same
 * cached clips); with one, the per-run speech parts are added (the formula of Azure trial B).
 * @returns {Promise<string>}
 */
export async function ttsKey(canonical) {
  const runs = canonical.segments;
  const withSpeech = runs.some((run) => typeof run.speech === "string");
  const stable = JSON.stringify({
    v: canonical.v,
    format: canonical.format,
    segments: runs.map((run) => [run.lang, run.voice, run.text]),
    ...(withSpeech ? { speech: runs.map((run) => (typeof run.speech === "string" ? run.speech : null)) } : {}),
  });
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const TTS_KEY_PATTERN = /^[0-9a-f]{64}$/u;

/** Public, immutable paths of one clip. Same for every browser. */
export function ttsClipPaths(key) {
  const base = "/tts/v" + TTS_CACHE_VERSION + "/" + key;
  return { audio: base + ".mp3", meta: base + ".json" };
}

/** R2 object names of one clip (the public path without the leading slash). */
export function ttsObjectKeys(key) {
  const paths = ttsClipPaths(key);
  return { audio: paths.audio.slice(1), meta: paths.meta.slice(1) };
}
