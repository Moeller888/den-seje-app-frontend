// Parameterkonfigurationer til FASE 0.6. ALLE ER HYPOTESER (E8 afventer). Ingen er produktionsregler.
// FASE 0.5's konfigurationer (A-H) er bevaret uændret som historisk sammenligningsgrundlag.
import { CONFIGS as F05 } from "./configs-fase05.mjs";

const W = { P_MASTERY_RECENT_WINDOW: 8, P_MASTERY_RECENT_MIN: 0.75 }; // DEL 9: højst 2 fejl blandt de seneste 8 gyldige tjek

export const CONFIGS = {
  ...F05,
  // Den ene begrundede kombination (DEL 7): G's lettere krav (1-3 forsinkede tjek efter evidensens kvalitet) +
  // retention før genopfriskning (F) + vindue for modstridende evidens (DEL 9). Spørgsmålet: kan en bedre rute og
  // strengere evidens erstatte et højt fast antal forsinkede tjek?
  GS_kvalitet_streng_vindue: { ...F05.G_differentieret_kvalitet, version: "fase06-GS", P_RETENTION_STRICT: true, ...W },
  // Kun til delanalyser (ikke konkurrerende kandidater):
  E_v1_sikkerhed: { ...F05.E_to_stærke_forsinkede, version: "fase06-E-v1", P_CONFIDENCE_MODEL: "v1" }, // DEL 10
  EW_vindue: { ...F05.E_to_stærke_forsinkede, version: "fase06-EW", ...W }, // DEL 9
  E_A_fejl_udelukkes: { ...F05.E_to_stærke_forsinkede, version: "fase06-E-A", P_REPEAT_FAIL_COUNTS: false }, // DEL 8 A
  E_D_samme_fejl_én_gang: { ...F05.E_to_stærke_forsinkede, version: "fase06-E-D", P_REPEAT_FAIL_DEDUP: true }, // DEL 8 D
};
