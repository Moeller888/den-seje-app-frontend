// Oversættelse af eval-runner.mjs' udfald (CI-leverancen: B11, F09, F15). eval-runner.mjs er historisk låst og ændres ikke.
// Runnerens egne exitkoder er tvetydige:
//   0  fuldført (resultatfilen er skrevet)
//   2  ugyldigt input: ukendt plan, checkpoint fra en anden plan, dobbelt batch
//   3  BÅDE planlagt stop (--stop-after; kan genoptages) OG ressourcestop (RESSOURCEGRÆNSE; kan også genoptages)
//   1  uventet undtagelse (Node standard)
//   null + signal: processen blev afbrudt udefra
// Udfaldet afgøres derfor af exitkode OG runnerens egen stderr-tekst. En exitkode 3 antages aldrig at betyde én bestemt
// hændelse. Kun "fuldført" kan bruges som et resultat, og kun hvis resultatfilen er skrevet af netop denne kørsel.
import { existsSync, statSync, readFileSync } from "node:fs";

export const RUNNER_UDFALD_VERSION = "runner-udfald-0.1.0";
export const UDFALD = Object.freeze(["fuldført", "planlagt_stop", "ressourcestop", "ugyldigt_input", "afbrudt", "ukendt"]);

/** Klassificerer én kørsel af eval-runner ud fra spawnSync-resultatet ({ status, signal, stderr, error }). */
export function klassificérRunner({ status, signal = null, stderr = "", error = undefined } = {}) {
  const tekst = typeof stderr === "string" ? stderr : "";
  if (error || status === null || status === undefined || signal) return "afbrudt";
  if (status === 0) return "fuldført";
  if (status === 2) return "ugyldigt_input";
  if (status === 3) {
    const ressource = /RESSOURCEGRÆNSE:/.test(tekst), planlagt = /stoppet efter \d+ batches \(--stop-after\)/.test(tekst);
    if (ressource && !planlagt) return "ressourcestop";
    if (planlagt && !ressource) return "planlagt_stop";
    return "ukendt"; // begge eller ingen af teksterne: tvetydigt, aldrig et brugbart resultat
  }
  return "ukendt";
}

/**
 * Er kørslens resultatfil brugbar? Kun ved udfaldet "fuldført", når filen findes, er ændret efter kørslens start
 * (`startetMs`), kan læses og har en planHash. En ældre fil fra en tidligere kørsel afvises altid.
 */
export function vurdérResultatfil({ udfald, sti, startetMs, planHash = undefined }) {
  if (udfald !== "fuldført") return { brugbar: false, grund: `udfald_${udfald}` };
  if (!existsSync(sti)) return { brugbar: false, grund: "resultatfil_mangler" };
  if (statSync(sti).mtimeMs < startetMs) return { brugbar: false, grund: "resultatfil_forældet" };
  let r;
  try { r = JSON.parse(readFileSync(sti, "utf8")); } catch { return { brugbar: false, grund: "resultatfil_ugyldig" }; }
  if (typeof r?.planHash !== "string") return { brugbar: false, grund: "resultatfil_uden_planhash" };
  if (planHash !== undefined && r.planHash !== planHash) return { brugbar: false, grund: "planhash_afviger" };
  return { brugbar: true, grund: null };
}

/** En læsbar forklaring til en assertion, så en ressourceafbrydelse aldrig forveksles med en faglig fejl. */
export const beskriv = (udfald, stderr = "") =>
  `eval-runner: ${udfald}${udfald === "ressourcestop" ? " (AFBRUDT: RESSOURCEGRÆNSE, ikke en faglig fejl)" : ""}${stderr ? ` – ${String(stderr).trim().split("\n").at(-1)}` : ""}`;
