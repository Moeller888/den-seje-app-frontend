// Parameterkonfigurationer til FASE 0.5. ALLE ER HYPOTESER (E8 afventer). Ingen er produktionsregler.
// A-D er bevaret uændret fra FASE 0.4 som historisk sammenligningsgrundlag.
import { CONFIGS as F04 } from "../../tests/mastery/support/cases-fase04.mjs";

const H = 3_600_000;
const base = F04.A_pilot;

/** Korrektioner fundet i FASE 0.5 (hypoteser): forkert tjek på genbrugt opgave tæller, og sikkerhedsmodel v2. */
const K = { P_REPEAT_FAIL_COUNTS: true, P_CONFIDENCE_MODEL: "v2" };

export const CONFIGS = {
  ...F04,
  // E: B + C. To forsinkede tjek på forskellige dage; hvert skal være en stærk opgave (lavt gætteloft).
  E0_uden_korrektioner: { ...base, version: "fase05-E0", P_DELAYED_CHECKS: 2, P_DELAYED_REQUIRE_STRONG: true },
  E_to_stærke_forsinkede: { ...base, version: "fase05-E", P_DELAYED_CHECKS: 2, P_DELAYED_REQUIRE_STRONG: true, ...K },
  // F: som E, men det forsinkede tjek skal være første besvarelse i målet efter pausen (før genopfriskning).
  F_tjek_før_genopfrisk: { ...base, version: "fase05-F", P_DELAYED_CHECKS: 2, P_DELAYED_REQUIRE_STRONG: true, P_RETENTION_STRICT: true, ...K },
  // G: antal forsinkede tjek afhænger af basisevidensens kvalitet og variation (1, 2 eller 3).
  G_differentieret_kvalitet: { ...base, version: "fase05-G", P_DELAYED_CHECKS: 2, P_DELAYED_QUALITY_WAIVER: true, ...K },
  // H: konservativ. Som E, men mindst 72 timer mellem de to forsinkede tjek.
  H_lang_adskillelse: { ...base, version: "fase05-H", P_DELAYED_CHECKS: 2, P_DELAYED_REQUIRE_STRONG: true, P_DELAYED_MIN_SPACING: 72 * H, ...K },
};
