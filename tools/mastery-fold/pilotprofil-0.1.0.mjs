// K8b (F19): den isolerede, versionerede pilotprofil for den lokale pilotvej. KUN SYNTETISK og lokalt; E8 er ikke
// godkendt, så tallene er stadig pilotparametre (hypoteser), ikke godkendte tærskler.
//
// - Uafhængig af testkode og historiske simulationskonfigurationer: filen importerer kun node:crypto.
// - Samme værdier som A_pilot (tests/mastery/support/contract.mjs PILOT, "pilot-0.2"). Ingen ændrede tærskler, ingen
//   parameteroptimering. Overensstemmelsen bevises i tests/mastery/k8b-pilotkerne.test.mjs, også på motorens
//   eksisterende testtilfælde.
// - Den EFFEKTIVE profil står eksplicit: også motorens implicitte standardværdier (readParams i fold.mjs, låst). Derfor
//   afhænger profilen ikke af, at en fremtidig motor bevarer sine standardværdier, og ingen eksperimentel
//   motorparameter kan blive aktiv uden en ny profilversion.
// - Beskyttet mod utilsigtet ændring: dybt frossen, og indholdet kontrolleres ved indlæsning mod en fast hash. Enhver
//   ændring kræver en ny fil med ny version (denne fil ændres aldrig; historiske versioner bevares).
// - P_GUESSER_MAX er en del af A_pilot (kontrakten), men læses ikke af motoren 0.3.0. Den bevares for overensstemmelse.
import { createHash } from "node:crypto";

export const PILOTPROFIL_VERSION = "pilotprofil-0.1.0";

const H = 3_600_000;
const D = 24 * H;

/** Kanonisk JSON (sorterede nøgler); samme form som læsemodellens `kanonisk`, så hashen kan genfindes i outputtet. */
const kanonisk = (v) => (Array.isArray(v) ? `[${v.map(kanonisk).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${kanonisk(v[k])}`).join(",")}}`
    : JSON.stringify(v ?? null));
const sha = (v) => createHash("sha256").update(kanonisk(v)).digest("hex");
const dybFrys = (v) => { if (v && typeof v === "object") { for (const x of Object.values(v)) dybFrys(x); Object.freeze(v); } return v; };

/** Den fulde, effektive parameterprofil. `version` er motorens parameterversion (uændret "pilot-0.2" som A_pilot). */
export const PARAMETRE = dybFrys({
  version: "pilot-0.2",
  // A_pilot (kontrakten):
  P_DELAY: 20 * H,
  P_MIN_DISTINCT_ITEMS: 2,
  P_STRONG_GUESS: 0.05,
  P_SET_GUESS_MAX: 0.01,
  P_DIAG_ITEMS: 2,
  P_SAME_ITEM_WINDOW: 7 * D,
  P_REVIEW_INTERVALS: [7 * D, 30 * D, 90 * D],
  P_REVIEW_SHRINK: 0.5,
  P_OVERDUE: 14 * D,
  P_RETENTION_HIGH: 7 * D,
  P_STABILITY_WINDOW: 3,
  P_REFRESH_FAILS: 2,
  P_HELP_FAILS: 3,
  P_GUESSER_MAX: 0.01,
  // Motorens standardværdier (readParams), gjort eksplicitte. Alle eksperimentelle hypoteser (FASE 0.4–0.6) er fra.
  P_DELAYED_CHECKS: 1,
  P_DELAYED_REQUIRE_STRONG: false,
  P_DELAYED_STRONG_WAIVER: false,
  P_REPEAT_FAIL_COUNTS: false,
  P_RETENTION_STRICT: false,
  P_DELAYED_QUALITY_WAIVER: false,
  P_DELAYED_MIN_SPACING: 20 * H,
  P_CONFIDENCE_MODEL: "v1",
  P_REPEAT_FAIL_DEDUP: false,
  P_MASTERY_RECENT_WINDOW: 0,
  P_MASTERY_RECENT_MIN: 0,
});

/** De eksperimentelle motorparametre og deres neutrale (pilotregel-)værdi. Ingen af dem må være aktive i profilen. */
export const EKSPERIMENTELLE_NEUTRALE = dybFrys({
  P_DELAYED_CHECKS: 1, P_DELAYED_REQUIRE_STRONG: false, P_DELAYED_STRONG_WAIVER: false, P_REPEAT_FAIL_COUNTS: false,
  P_RETENTION_STRICT: false, P_DELAYED_QUALITY_WAIVER: false, P_DELAYED_MIN_SPACING: 20 * H, P_CONFIDENCE_MODEL: "v1",
  P_REPEAT_FAIL_DEDUP: false, P_MASTERY_RECENT_WINDOW: 0, P_MASTERY_RECENT_MIN: 0,
});

/** Reproducerbar parameterhash (kanonisk JSON, sha256). Den er også læsemodellens `parametre_sha256` på pilotvejen. */
export const PARAMETER_SHA256 = "06c9b44b41c8cf1edaa3be4c17bcd3d1b706b650298ad73fa615ff8b2908ae32";

// Fail-closed kontrol ved indlæsning: profilen bruges aldrig, hvis indholdet afviger fra den versionerede hash, eller
// hvis en eksperimentel parameter ikke har sin neutrale værdi.
if (sha(PARAMETRE) !== PARAMETER_SHA256) throw new Error(`${PILOTPROFIL_VERSION}: parameterhashen afviger; profilen er ændret`);
for (const [k, v] of Object.entries(EKSPERIMENTELLE_NEUTRALE)) {
  if (kanonisk(PARAMETRE[k]) !== kanonisk(v)) throw new Error(`${PILOTPROFIL_VERSION}: eksperimentel parameter ${k} er aktiv`);
}

export const PILOTPROFIL = dybFrys({ version: PILOTPROFIL_VERSION, parametre: PARAMETRE, parameter_sha256: PARAMETER_SHA256 });
