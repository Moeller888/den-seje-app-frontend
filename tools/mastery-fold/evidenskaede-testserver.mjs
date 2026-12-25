// IKKE PRODUKTIONSAUTORITATIV. Lokal testadapter for den vertikale, syntetiske evidenskæde (FASE 0.8 DEL 2).
// KUN SYNTETISK. Ingen database, intet netværk, ingen skrivning uden for objektets egen hukommelse.
//
// Den efterligner — uden at erstatte — de eksisterende serverkontrakter, sådan som de står på origin/main 318a746e
// (2026-12-15), så læsemodellen og motoren kan afprøves ende til ende. Hver regel er mærket med sin kilde:
//   H5   supabase/migrations/20261030211428_question_attempts_v2.sql (udfald recorded/replay/round_closed/
//        stale_round/submission_conflict/not_found/invalid_request; UNIQUE (student, submission_id); append-only)
//   K1   20261103110000_l1_k1_attempt_context.sql (mode NOT NULL fra serveren, hints_used 0-3, objective_ids +
//        objective_mapping_version NULL eller udfyldt sammen, question_content_sha256 = rundens served version)
//   L5   20261108043500_laerligverse_served_mode_hint_log.sql (served_mode på runden, ejet af trigger: et andet forslag
//        end quiz_v1 skal være mode for opgavens learning_step, ellers afvisning 23514; genåbning → NULL;
//        NULL → process-event sender quiz_v1) og L3-hintloggen (ét niveau tælles én gang pr. runde)
//   K9   20261109043500_laerligverse_presented_at.sql (presented_at én gang pr. runde, kun mellem servering og svar)
//   STEP supabase/functions/_shared/learning-sequence.ts (STEPS-tabellen, kopieret uændret nedenfor)
//   D382 docs/decisions/D-382.md (introduktionens completed_at = "introduktionsaktiviteten er gennemført")
//   K8   docs/learning-progression-l1-contracts.md §K8 (versioneret kobling; aldrig bagudrettet)
// FORSLAG (ikke en eksisterende kontrakt; markeret G1-FORSLAG): koblingen mellem opgave og læringsmål fryses på runden
// ved serveringen (served_objective_ids + served_mapping_version), ligesom served_mode og served_content_sha256, og
// kopieres uændret til svarrækken. K1 siger i dag "øjebliksbillede på svartidspunktet" (L2), og intet udfylder det.
import { createHash } from "node:crypto";

/** STEP: kopi af STEPS (learning-sequence.ts på origin/main). Ændres kun sammen med kilden. */
export const STEPS = Object.freeze({
  guided_practice: { mode: "practice", mayBecomeEvidence: false },
  revision: { mode: "practice", mayBecomeEvidence: false },
  independent_application: { mode: "check", mayBecomeEvidence: true },
  transfer: { mode: "application", mayBecomeEvidence: true },
  revisit: { mode: "review", mayBecomeEvidence: true },
});
/** L5: served_mode CHECK. (K1's mode tillader også 'diagnostic'; L5 kan ikke servere den: en kontraktmangel.) */
export const SERVED_MODES = Object.freeze(["quiz_v1", "practice", "check", "review", "application"]);
// 0.2.0 (K8a): en koblingsversion registrerer ved udgivelsen den målversion, hvert mål havde (K8: versioneret kobling;
// F13), og runden registrerer, at L3-hintloggen dækker den (`hjælp_registrering: "l3_log"`, FORSLAG; F07).
export const ADAPTER = "evidenskaede-testserver-0.2.0 (IKKE PRODUKTIONSAUTORITATIV)";

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const t = (s) => { if (typeof s !== "string" || !ISO.test(s)) throw new Error(`tid uden tidszone: ${s}`); return Date.parse(s); };
const sha = (s) => createHash("sha256").update(s).digest("hex");
const kanon = (v) => (Array.isArray(v) ? `[${v.map(kanon).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${kanon(v[k])}`).join(",")}}` : JSON.stringify(v ?? null));

export function nyTestserver() {
  const mål = new Map(); // objective_id → { objective_version, critical_subgoals }
  const opgaver = new Map(); // question_id → { versioner: [{ sha, tekst, facit, learning_step }] }
  const koblinger = []; // K8.1: { mapping_version, godkendt, sha256, poster }
  let aktivKobling = null;
  const instanser = new Map(); // instance_id → { student, question_id, round, answered, served_mode, served_sha, served_at, presented_at, obj, ver }
  const runder = {}; // `${inst}#${round}` → serverens registrering af runden (L5/K1/G1-FORSLAG)
  const forsøg = []; // H5 question_attempts (append-only)
  const hints = []; // L3 question_hint_requests
  const introduktioner = []; // D382
  const rettelser = []; // append-only (G7: findes ikke i H5; prototype)
  let seq = 0;

  return {
    // --------------------------------------------------------------------------- katalog (G1-prototype)
    opretMål(objective_id, objective_version, critical_subgoals) { mål.set(objective_id, { objective_id, objective_version, critical_subgoals: [...critical_subgoals] }); },
    /** Ny indholdsversion af en opgave (en rettelse er altid en ny version; den gamle bevares). */
    opgaveVersion(question_id, { tekst, facit, learning_step = null }) {
      if (learning_step !== null && !STEPS[learning_step]) throw new Error(`ukendt learning_step: ${learning_step}`);
      const o = opgaver.get(question_id) ?? { versioner: [] };
      const v = { sha: sha(`${question_id}\u0000${tekst}`), tekst, facit, learning_step };
      o.versioner.push(v);
      opgaver.set(question_id, o);
      return v.sha;
    },
    /** K8.1: udgiv en koblingsversion. Modstridende poster afvises ved udgivelsen; gamle versioner slettes aldrig. */
    udgivKobling(mapping_version, poster) {
      if (koblinger.some((k) => k.mapping_version === mapping_version)) throw new Error("koblingsversionen findes allerede");
      const seen = new Map();
      for (const p of poster) {
        const k = `${p.question_id}\u0000${p.question_content_sha256}\u0000${p.objective_id}`;
        if (seen.has(k) && seen.get(k) !== kanon(p)) throw new Error(`modstridende koblingspost: ${k}`);
        seen.set(k, kanon(p));
        if (!mål.has(p.objective_id)) throw new Error(`ukendt mål: ${p.objective_id}`);
      }
      // K8/F13: målversionen ved koblingen registreres sammen med koblingsversionen (ændres ikke senere).
      const mål_versioner = Object.fromEntries([...new Set(poster.map((p) => p.objective_id))].sort().map((o) => [o, mål.get(o).objective_version]));
      const v = { mapping_version, godkendt: true, mål_versioner, sha256: sha(kanon(poster)), poster: poster.map((p) => ({ ...p })) };
      koblinger.push(v);
      aktivKobling = v;
      return v.sha256;
    },

    // --------------------------------------------------------------------------- serverens handlinger
    /** D382: introduktionen er gennemført (ikke: mestring). */
    introduktion(student, objective_id, nu) { t(nu); introduktioner.push({ student_id: student, objective_id, at: nu, source: "server" }); },
    /**
     * Servering af en ny runde. `forslag` er det, sekvensen/udvælgeren foreslår (aldrig klienten).
     * L5: et forslag ≠ quiz_v1 skal være mode for opgavens learning_step; ellers afvisning (23514).
     */
    server(student, question_id, forslag, nu) {
      t(nu);
      const o = opgaver.get(question_id);
      if (!o) return { udfald: "not_found" };
      const v = o.versioner.at(-1);
      if (forslag !== null && !SERVED_MODES.includes(forslag)) return { udfald: "invalid_request", grund: "ukendt_mode" };
      if (forslag !== null && forslag !== "quiz_v1" && (!v.learning_step || STEPS[v.learning_step].mode !== forslag)) return { udfald: "refused_23514", grund: "mode_passer_ikke_til_learning_step" };
      const id = `inst-${++seq}`;
      // G1-FORSLAG: målkoblingen fryses ved serveringen fra den aktive, godkendte koblingsversion.
      const objIds = aktivKobling ? [...new Set(aktivKobling.poster.filter((p) => p.question_id === question_id && p.question_content_sha256 === v.sha).map((p) => p.objective_id))].sort() : [];
      const inst = { id, student, question_id, round: 1, answered: false, served_mode: forslag === "quiz_v1" ? null : forslag, served_sha: v.sha, served_at: nu, presented_at: null, obj: objIds.length ? objIds : null, ver: objIds.length ? aktivKobling.mapping_version : null };
      instanser.set(id, inst);
      this._registrérRunde(inst);
      return { udfald: "served", instance_id: id, round: 1, tekst: v.tekst };
    },
    _registrérRunde(inst) {
      // F07 (FORSLAG): runden registreres som dækket af L3-hintloggen (testserverens eneste hjælpefunktion er hint()).
      runder[`${inst.id}#${inst.round}`] = { student_id: inst.student, presented_at: null, served_mode: inst.served_mode, served_content_sha256: inst.served_sha, objective_ids: inst.obj, objective_mapping_version: inst.ver, hjælp_registrering: "l3_log" };
    },
    /** Genåbning (gentagelse): ny runde; L5: served_mode NULL, K9: presented_at NULL. */
    genåbn(student, instance_id, nu) {
      t(nu);
      const i = instanser.get(instance_id);
      if (!i || i.student !== student || !i.answered) return { udfald: "invalid_request" };
      Object.assign(i, { round: i.round + 1, answered: false, served_mode: null, presented_at: null, served_at: nu });
      this._registrérRunde(i);
      return { udfald: "reopened", round: i.round };
    },
    /** K9 mark_presented. */
    præsenteret(student, instance_id, round, nu) {
      const i = instanser.get(instance_id);
      if (!i || i.student !== student) return { udfald: "not_found" };
      if (round !== i.round) return { udfald: round > i.round ? "invalid_request" : "stale_round" };
      if (i.answered) return { udfald: "round_closed" };
      if (i.presented_at) return { udfald: "replay", presented_at: i.presented_at };
      if (t(nu) < t(i.served_at)) return { udfald: "invalid_request" };
      i.presented_at = nu;
      runder[`${i.id}#${i.round}`].presented_at = nu;
      return { udfald: "recorded", presented_at: nu };
    },
    /** L3 request_question_hint. */
    hint(student, instance_id, round, level, request_id, nu) {
      t(nu);
      const i = instanser.get(instance_id);
      if (!i || i.student !== student) return { udfald: "not_found" };
      if (round !== i.round) return { udfald: "stale_round" };
      if (i.answered) return { udfald: "round_closed" };
      const same = hints.find((h) => h.student_id === student && h.request_id === request_id);
      if (same) return same.instance === instance_id && same.round === round && same.level === level ? { udfald: "replay" } : { udfald: "request_conflict" };
      if (hints.some((h) => h.instance === instance_id && h.round === round && h.level === level)) return { udfald: "already_recorded" };
      hints.push({ student_id: student, instance: instance_id, round, level, request_id, at: nu });
      return { udfald: "recorded" };
    },
    /**
     * H5 process_question_attempt_v2 + K1. `klient` (mode, hints, mål) ignoreres helt (Grundregel).
     * @returns {{udfald:string, attempt_id?:string}}
     */
    svar(student, instance_id, round, submission_id, svar, nu, klient = {}) {
      t(nu);
      if (typeof submission_id !== "string" || !submission_id) return { udfald: "invalid_request" };
      const tidligere = forsøg.find((f) => f.student_id === student && f.submission_id === submission_id);
      if (tidligere) {
        return tidligere.question_instance_id === instance_id && tidligere.attempt_no === round && tidligere._svar === svar
          ? { udfald: "replay", attempt_id: tidligere.id } : { udfald: "submission_conflict" };
      }
      const i = instanser.get(instance_id);
      if (!i || i.student !== student) return { udfald: "not_found" };
      if (round !== i.round) return { udfald: round > i.round ? "invalid_request" : "stale_round" };
      if (i.answered) return { udfald: "round_closed" };
      const v = opgaver.get(i.question_id).versioner.find((x) => x.sha === i.served_sha);
      const brugteHints = hints.filter((h) => h.instance === instance_id && h.round === round).length;
      const row = {
        id: `att-${++seq}`, source: "server", student_id: student, question_instance_id: instance_id, attempt_no: round,
        submission_id, grading: "auto", status: "graded", was_correct: svar === v.facit, is_repeat: round > 1,
        answered_at: nu, created_at: nu,
        mode: i.served_mode ?? "quiz_v1", hints_used: Math.min(brugteHints, 3),
        objective_ids: i.obj, objective_mapping_version: i.ver, question_content_sha256: i.served_sha,
        _svar: svar, _klient_ignoreret: Object.keys(klient).sort(),
      };
      forsøg.push(row);
      i.answered = true;
      return { udfald: "recorded", attempt_id: row.id, korrekt: row.was_correct };
    },
    /** Rettelse af en bedømmelse (append-only; G7: i dag overskrives teacher_score; dette er et forslag). */
    ret(attempt_id, outcome, nu) { t(nu); rettelser.push({ attempt_id, outcome, at: nu }); },

    // --------------------------------------------------------------------------- udtræk (det læsemodellen ser)
    udtræk() {
      return structuredClone({
        tilstand: "serverautoritativ", // testserverens udtræk har rundekontrol og binding; adapteren er stadig ikke produktion
        svarlog: forsøg.map(({ _svar, _klient_ignoreret, ...r }) => r),
        instanser: Object.fromEntries([...instanser.values()].map((i) => [i.id, { question_id: i.question_id, student_id: i.student }])),
        runder,
        katalog: {
          mål: [...mål.values()],
          koblingsversioner: koblinger.map((k) => ({ mapping_version: k.mapping_version, godkendt: k.godkendt, mål_versioner: k.mål_versioner, poster: k.poster })),
        },
        eksponeringer: introduktioner,
        rettelser,
        hintlog: hints.map((h) => ({ student_id: h.student_id, question_instance_id: h.instance, round: h.round, hint_level: h.level })),
      });
    },
    koblingsversioner: () => koblinger.map((k) => ({ mapping_version: k.mapping_version, sha256: k.sha256 })),
    _forsøgRå: () => forsøg.map((f) => ({ ...f })),
  };
}

/** Bro fra udvælgerens formål (evidens-udvaelger) til serverens learning_step (STEP). Introduktion er D382, ikke et trin. */
export const FORMÅL_TIL_TRIN = Object.freeze({
  øvelse: "guided_practice", tjek: "independent_application", retentionstjek: "revisit", transfer: "transfer",
  misopfattelse: "guided_practice",
});
