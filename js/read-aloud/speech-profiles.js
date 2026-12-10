// ── Pædagogiske pauseprofiler: hvem får hvilken profil (D-362 / PR #736) ────────────────────────
// Sprogmotoren (da-speech.js) kender profilerne, men ingen bestemte tekster. Dette modul vælger
// profilen for én oplæsning ud fra metadata, som appen allerede sender med:
//   context.target === "source"  sættes af app.js for en F-07-kildetekst (stimulus "source")
// Alt andet (quizspørgsmål, svarmuligheder, spil, kategorisering …) får "standard": ingen ekstra
// pauser, præcis den rytme, eleverne har i dag.
//
// En kilde får "kilde". En kilde får kun en stærkere profil (fx "kilde-laesepause"), når den står i
// SPEECH_PROFILE_ASSIGNMENTS med SHA-256 af netop den tekst, ejeren har hørt og godkendt. Ændres
// teksten, passer hashen ikke længere, og kilden falder tilbage til "kilde" (aldrig en uprøvet rytme).
//
// Udvidelse til flere opgaveformer: en post uden sha256 gælder hele target'et, fx
//   { target: "source", profile: "kilde-laesepause", evidence: "…" }
// når effekten er afprøvet for alle kilder. Mest specifikke post vinder (sha256 før target).
//
// Modulet er rent og fail-soft: resolveSpeechProfile kaster aldrig og giver "standard" ved fejl.

import { DA_DEFAULT_PROFILE, isSpeechProfile } from "./da-speech.js";

/** Grundprofil pr. target (eksisterende metadata). Et target, der ikke står her, får "standard". */
export const SPEECH_PROFILE_TARGETS = Object.freeze({
  source: "kilde",
});

/**
 * Eksplicitte tildelinger. Hver post er dokumenteret med den lytteprøve, der godkendte den.
 * sha256 = SHA-256 (hex) af kildeteksten i NFC, som den vises (stimulus.text).
 */
export const SPEECH_PROFILE_ASSIGNMENTS = Object.freeze([
  Object.freeze({
    id: "grundloven-1849-paragraf-2",
    target: "source",
    sha256: "f23d50af077b8c4b1261a98703f90f8960e73cb5bd0cae4eb53684085a91c4bd",
    profile: "kilde-laesepause",
    evidence: "Azure-prøve B, klip B4 (§ 2 med sætningspauser), pædagogisk godkendt af ejeren 23.11.2026. Indholdsversion 63bb8b97 (S5, S7).",
  }),
]);

async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Pauseprofilen for én oplæsning.
 * @param {{target?:string}|undefined} context  oplæsningens kontekst (adapters/quiz.js)
 * @param {string} text  den viste tekst
 * @returns {Promise<string>}  et navn fra DA_SPEECH_PROFILES
 */
export async function resolveSpeechProfile(context, text) {
  try {
    const target = context && typeof context === "object" && typeof context.target === "string" ? context.target : null;
    if (target === null || !Object.prototype.hasOwnProperty.call(SPEECH_PROFILE_TARGETS, target)) return DA_DEFAULT_PROFILE;
    let chosen = SPEECH_PROFILE_TARGETS[target];
    const forTarget = SPEECH_PROFILE_ASSIGNMENTS.filter((a) => a.target === target);
    const general = forTarget.find((a) => typeof a.sha256 !== "string");
    if (general) chosen = general.profile;
    if (typeof text === "string" && forTarget.some((a) => typeof a.sha256 === "string")) {
      const hash = await sha256Hex(text.normalize("NFC"));
      const exact = forTarget.find((a) => a.sha256 === hash);
      if (exact) chosen = exact.profile;
    }
    return isSpeechProfile(chosen) ? chosen : DA_DEFAULT_PROFILE;
  } catch (_e) {
    return DA_DEFAULT_PROFILE;
  }
}
