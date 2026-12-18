// Mutationsklassifikation (CI-leverancen, DEL 10 og F09). Én fælles definition for mutationsværktøjerne.
//   A  adfærdsmæssigt fanget: kopien kan indlæses, basiskørslen var grøn, og mindst én test fejlede på en assertion.
//   B  strukturelt fanget: kun en strukturel kontrol (fx en diff-lås eller kildetekstkontrol) fangede mutanten.
//   C  dokumenteret ækvivalent: ingen adfærdsforskel efter en dokumenteret analyse (angives eksplicit, aldrig udledt).
//   D  overlevende, ikke-ækvivalent: testkørslen bestod.
//   E  ugyldig eller afbrudt: syntaks-, import- eller modulfejl, forkert kodehash, timeout, signal, ressourcestop, forkert
//      testmiljø eller en rød basiskørsel. E tæller hverken som fanget eller som overlevende.
// En fejlet testkørsel tæller kun som A, hvis fejlen er en assertion-fejl. Alt andet er E.
export const MUTATIONSKLASSE_VERSION = "mutationsklasse-0.1.0";
export const KLASSER = Object.freeze({ A: "adfærdsmæssigt fanget", B: "strukturelt fanget", C: "dokumenteret ækvivalent", D: "overlevende, ikke-ækvivalent", E: "ugyldig eller afbrudt" });

const AFBRUDT_TEKST = /RESSOURCEGRÆNSE|AFBRUDT: RESSOURCEGRÆNSE|ERR_TEST_FAILURE.*cancelledByParent|testTimeoutFailure|test timed out|kodehash_afviger|ERR_MODULE_NOT_FOUND|SyntaxError|Cannot find module|ERR_UNKNOWN_FILE_EXTENSION/;

/**
 * @param {object} k
 * @param {boolean} k.basisGrøn        den umuterede basiskørsel bestod (ellers er alle resultater ugyldige)
 * @param {boolean} k.indlæst          mutantkopien kunne indlæses
 * @param {number|null} k.status       testkørslens exitkode (null = signal/afbrudt)
 * @param {string|null} [k.signal]
 * @param {string} [k.output]          testkørslens samlede stdout + stderr
 * @param {number} [k.assertionFejl]   antal tests, der fejlede med AssertionError (fra en struktureret reporter)
 * @param {number} [k.andreFejl]       antal tests, der fejlede af andre grunde
 * @param {boolean} [k.kunStrukturel]  kun en strukturel kontrol fejlede (klasse B)
 * @param {string|null} [k.ækvivalensbegrundelse]  dokumenteret begrundelse for ækvivalens (klasse C)
 * @returns {{ klasse: "A"|"B"|"C"|"D"|"E", grund: string }}
 */
export function klassificérMutant({ basisGrøn, indlæst, status, signal = null, output = "", assertionFejl = 0, andreFejl = 0, kunStrukturel = false, ækvivalensbegrundelse = null }) {
  if (basisGrøn !== true) return { klasse: "E", grund: "basiskørslen er ikke grøn" };
  if (indlæst !== true) return { klasse: "E", grund: "kopien kan ikke indlæses" };
  if (status === null || status === undefined || signal) return { klasse: "E", grund: `afbrudt (${signal ?? "ingen exitkode"})` };
  if (AFBRUDT_TEKST.test(String(output))) return { klasse: "E", grund: "afbrudt eller ugyldigt miljø (ressource, timeout, modul, syntaks eller kodehash)" };
  if (status === 0) {
    if (typeof ækvivalensbegrundelse === "string" && ækvivalensbegrundelse.trim().length > 0) return { klasse: "C", grund: ækvivalensbegrundelse.trim() };
    return { klasse: "D", grund: "testkørslen bestod" };
  }
  if (andreFejl > 0 && assertionFejl === 0) return { klasse: "E", grund: "testkørslen fejlede uden assertion-fejl" };
  if (assertionFejl > 0) return kunStrukturel ? { klasse: "B", grund: "kun strukturel kontrol" } : { klasse: "A", grund: `${assertionFejl} assertion-fejl` };
  return { klasse: "E", grund: "testkørslen fejlede uden fejlede tests" };
}
