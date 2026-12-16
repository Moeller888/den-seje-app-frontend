// Tidskontrakt for mestringsmotoren (K7, F08 i review af PR #804). KUN SYNTETISK. Ingen database, intet netværk.
//
// Problem: fold.mjs fortolker tidspunkter med Date.parse. Et tidspunkt uden tidszone ("2026-06-01T10:00:00") læses
// derfor i maskinens lokale tidszone, og samme input kan give forskelligt resultat på to maskiner (C7).
//
// fold.mjs er fastlåst (fase 0.6: fastlaasning-ny-evaluering-06.txt) og ændres ikke; dens hash og ENGINE_VERSION er
// uændrede, så historiske evalueringer kan genskabes. Rettelsen er i stedet denne versionerede indgang: den afviser
// ethvert tidspunkt uden eksplicit tidszone eller med en ugyldig tidszone FØR motoren kaldes, og kalder derefter
// motoren uændret. Med eksplicit zone er Date.parse uafhængig af maskinens tidszone, og motoren regner kun med
// absolutte millisekunder (P_DELAY osv.), så sommer- og vintertid påvirker ikke resultatet.
//
// Læsemodellen (laesemodel.mjs) håndhæver allerede samme krav (`tid_uden_zone`) for alle felter, den sender videre.
// Enhver anden, direkte brug af motoren i en integration skal gå gennem denne indgang.
import { foldMastery, ENGINE_VERSION } from "./fold.mjs";

export const TIDSKONTRAKT_VERSION = "fold-tidskontrakt-0.1.0";
export { ENGINE_VERSION };

// ISO 8601 med obligatorisk zone: Z eller ±HH:MM. Sekunder og brøkdele er valgfrie (som i læsemodellen).
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * @returns {"ok"|"tid_uden_zone"|"ugyldig_tidszone"|"ugyldig_tid"}
 */
export function kontrollérTid(s) {
  if (typeof s !== "string") return "ugyldig_tid";
  const m = ISO.exec(s);
  if (!m) return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s) || /^\d{4}-\d{2}-\d{2}$/.test(s) ? "tid_uden_zone" : (/[+-]\d{1,2}(:?\d{2})?$|[A-Za-z]{2,}$/.test(s) ? "ugyldig_tidszone" : "ugyldig_tid");
  const [, y, mo, d, h, mi, se = "00", zone, , oh, om] = m;
  if (zone !== "Z" && (Number(oh) > 14 || Number(om) > 59 || (Number(oh) === 14 && Number(om) > 0))) return "ugyldig_tidszone";
  // Kalendergyldighed: ingen stiltiende overløb (fx 30. februar eller 24:00).
  const u = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se)));
  if (u.getUTCFullYear() !== Number(y) || u.getUTCMonth() !== Number(mo) - 1 || u.getUTCDate() !== Number(d)
    || u.getUTCHours() !== Number(h) || u.getUTCMinutes() !== Number(mi) || u.getUTCSeconds() !== Number(se)) return "ugyldig_tid";
  return Number.isFinite(Date.parse(s)) ? "ok" : "ugyldig_tid";
}

const arr = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Alle tidsfelter, motoren læser (fold.mjs: parseTime-kald). */
function tidsfelter(input, now) {
  const ud = [["now", now]];
  const felt = (liste, navn, f) => arr(input?.[liste]).forEach((x, i) => { if (isObj(x) && x[f] !== undefined && x[f] !== null) ud.push([`${navn}[${i}].${f}`, x[f]]); });
  felt("attempts", "attempts", "answered_at");
  felt("exposures", "exposures", "at");
  felt("grading_corrections", "grading_corrections", "at");
  felt("item_flag_changes", "item_flag_changes", "at");
  felt("teacher_judgements", "teacher_judgements", "at");
  return ud;
}

/**
 * Som foldMastery, men et tidspunkt uden eller med ugyldig tidszone giver en eksplicit fejl i stedet for et resultat,
 * der afhænger af maskinens tidszone. Manglende tidspunkter (null/undefined) håndteres som før af motoren.
 * @returns {object} motorens resultat, eller { error, felter: [{ felt, kode }], tidskontrakt }
 */
export function foldMasteryMedTidskontrakt(input, params, now) {
  const fejl = [];
  for (const [felt, v] of tidsfelter(input, now)) {
    const k = kontrollérTid(v);
    if (k !== "ok") fejl.push({ felt, kode: k });
  }
  if (fejl.length) {
    const error = fejl.some((x) => x.kode === "tid_uden_zone") ? "tid_uden_zone" : fejl.some((x) => x.kode === "ugyldig_tidszone") ? "ugyldig_tidszone" : "ugyldig_tid";
    return { error, felter: fejl, tidskontrakt: TIDSKONTRAKT_VERSION };
  }
  return foldMastery(input, params, now);
}
