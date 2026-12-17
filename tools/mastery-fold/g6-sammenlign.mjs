#!/usr/bin/env node
// FASE 0.9 DEL 8: kører de fælles G6-cases gennem BEGGE arkitekturer og rapporterer uenighed. Skrivebeskyttet.
// Lærligversets kode ændres ikke og kopieres ikke ind i dette spor: stien til en udtrukket, uændret evidence.ts gives som
// argument, og dens SHA-256 kontrolleres mod casefilen.
//   git show origin/main:adventure-engine/packages/learning-bridge/src/evidence.ts > <scratch>/evidence.ts
//   node tools/mastery-fold/g6-sammenlign.mjs <scratch>/evidence.ts
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { læs } from "./laesemodel.mjs";
import { CONFIGS } from "./configs-fase06.mjs";

const T0 = Date.parse("2026-06-01T08:00:00.000Z");
const at = (d, h = 0) => new Date(T0 + d * 864e5 + h * 36e5).toISOString();

/** D-277-siden: er observationen gyldig selvstændig evidens i læsemodel + motor (uanset om den alene ændrer tilstanden)? */
export function d277Tæller(o) {
  const row = { id: "x", source: o.source, student_id: "e1", question_instance_id: "i1", attempt_no: 1, submission_id: "s1", grading: o.grading,
    was_correct: o.wasCorrect, answered_at: at(0, 1), created_at: at(0, 1), mode: o.mode, hints_used: o.hintsUsed,
    objective_ids: ["maal"], objective_mapping_version: 1, question_content_sha256: "h1" };
  // K8a (F13): koblingsversionen registrerer målversionen ved koblingen.
  const katalog = { mål: [{ objective_id: "maal", objective_version: 1, critical_subgoals: ["A"] }], koblingsversioner: [{ mapping_version: 1, godkendt: true, mål_versioner: { maal: 1 }, poster: [{
    question_id: "q1", question_content_sha256: "h1", objective_id: "maal", subgoal_id: "A", evidence_kind: "genkaldelse", guess_ceiling_partial: 0.01,
    form: "kort_svar", difficulty_tier: "kerne", transfer_distance: "ingen", variant_group: "v1", item_valid: o.evidenceValid === true }] }] };
  // Serverautoritativ tilstand med serverens egen registrering af runden (som et ærligt udtræk ville have).
  // K8a (F07): runden er registreret dækket af L3-hintloggen, og loggen svarer til den observerede hjælp.
  const runder = { "i1#1": { student_id: "e1", presented_at: at(0, 1), served_mode: o.mode === "quiz_v1" ? null : o.mode, served_content_sha256: "h1", objective_ids: ["maal"], objective_mapping_version: 1, hjælp_registrering: "l3_log" } };
  const hintlog = Number.isInteger(o.hintsUsed) && o.hintsUsed > 0 ? Array.from({ length: Math.min(o.hintsUsed, 3) }, (_, i) => ({ student_id: "e1", question_instance_id: "i1", round: 1, hint_level: i + 1 })) : [];
  const ud = læs({ tilstand: "serverautoritativ", runder, hintlog, svarlog: [row], instanser: { i1: { question_id: "q1", student_id: "e1" } }, katalog,
    eksponeringer: o.exposed ? [{ student_id: "e1", objective_id: "maal", at: at(0, 0), source: "server" }] : [] }, CONFIGS.A_pilot, at(1, 0));
  const r = ud.resultater[0];
  if (!r || !r.sporbarhed.brugte_rækker.includes("x")) return false;
  if ((r.resultat.excluded ?? []).some((e) => e.attempt_id === "x")) return false;
  // Gyldig selvstændig evidens = talt, eller gyldig men endnu ikke tilstrækkelig med en selvstændig rolle.
  // (counted_evidence alene er for snævert: ét gyldigt tjek står i ikke_talt med rollen "tjek".)
  return (r.resultat.counted_evidence ?? []).includes("x") || (r.resultat.ikke_talt ?? []).some((u) => u.attempt_id === "x" && ["tjek", "anvendelse"].includes(u.rolle));
}

/** Lærligverse-siden: evidenceEligibility fra den udtrukne, uændrede fil. */
export async function laerligverseEligible(evidenceTs, o) {
  const m = await import(pathToFileURL(evidenceTs).href);
  return m.evidenceEligibility({ kind: "attempt", source: o.source, objective: "maal", at: at(0, 1), instanceId: "i1", roundNo: 1, submissionId: "s1",
    grading: o.grading, wasCorrect: o.wasCorrect, isRepeat: false, mode: o.mode, hintsUsed: o.hintsUsed, situation: null, evidenceValid: o.evidenceValid }, o.exposed);
}

const erHoved = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (erHoved) {
  const sti = process.argv[2];
  const fx = JSON.parse(readFileSync(new URL("../../tests/mastery/fixtures/g6-faelles-cases.json", import.meta.url), "utf8"));
  const h = createHash("sha256").update(readFileSync(sti)).digest("hex");
  if (h !== fx.laerligverse_kilde.sha256) { process.stdout.write(`AFVIST: evidence.ts har sha256 ${h}, forventet ${fx.laerligverse_kilde.sha256}\n`); process.exit(1); }
  const rækker = [];
  for (const c of fx.cases) {
    const d = d277Tæller(c.observation);
    const l = await laerligverseEligible(sti, c.observation);
    rækker.push({ id: c.id, d277: d, laerligverse: l.eligible, uenig: d !== l.eligible, grunde: l.reasons });
  }
  process.stdout.write(JSON.stringify(rækker, null, 1) + "\n");
}
