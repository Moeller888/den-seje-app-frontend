// Negative kontroller af simulationsmodellens testsuite (FASE 0.6, DEL 2). Kopierer modellen, aggregeringen eller
// udvælgeren, indsætter ÉN bevidst fejl pr. kopi, kører tests/mastery/sim-model.test.mjs mod kopien og sletter kopien.
// Originalerne ændres aldrig.   node tools/mastery-fold/sim-mutation.mjs
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { klassificérMutant } from "./mutationsklasse.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
// [navn, fil, miljøvariabel, søgetekst, erstatning]
const MUTANTS = [
  ["pause_fra_seneste_session", "sim-model.mjs", "SIM_MODEL_MODULE", "const gap = gapSince(lastContact, day);", "const gap = gapSince(prevDay, day);"],
  ["pause_off_by_one", "sim-model.mjs", "SIM_MODEL_MODULE", "(lastContact === null ? 99 : day - lastContact)", "(lastContact === null ? 99 : day - lastContact + 1)"],
  ["glemsel_uden_første_session", "sim-model.mjs", "SIM_MODEL_MODULE", "(c.s === 0 ? 0 : Math.exp(-c.gap / tau))", "Math.exp(-c.gap / tau)"],
  ["ingen_feedback_genopfriskning", "sim-model.mjs", "SIM_MODEL_MODULE", "if (!router.noFeedback || mode === \"practice\") refresh();", ""],
  ["feedback_også_uden_feedback", "sim-model.mjs", "SIM_MODEL_MODULE", "if (!router.noFeedback || mode === \"practice\") refresh();", "refresh();"],
  ["beslægtet_mål_ignoreres", "sim-model.mjs", "SIM_MODEL_MODULE", "if (type.relRefresh && (router.pre === null || router.select)) refresh(type.relRefresh);", ""],
  ["øvelse_genopfrisker_ikke", "sim-model.mjs", "SIM_MODEL_MODULE", "if (router.pre === \"practice\") answer(rand() < 0.5 ? \"strong\" : \"mc\", \"practice\");", "if (router.pre === \"practice\") { const kk = known; answer(rand() < 0.5 ? \"strong\" : \"mc\", \"practice\"); known = kk; }"],
  ["glemsel_i_session", "sim-model.mjs", "SIM_MODEL_MODULE", "      firstAnswer = false;\n      lastContact = day;", "      firstAnswer = false;\n      lastContact = day;\n      if (type.mode === \"session\" && rand() < 0.5) known = false;"],
  ["tom_bank_genbruger_stille", "sim-model.mjs", "SIM_MODEL_MODULE", "if (!opts.reuse) throw new Error(\"opgavebanken er opbrugt\");", ""],
  ["genbrug_tælles_ikke", "sim-model.mjs", "SIM_MODEL_MODULE", "      x.bankReuse++;\n", ""],
  ["opgaver_genbruges", "sim-model.mjs", "SIM_MODEL_MODULE", "if (!used[kind].has(i) && (!sub || (i % 2 ? \"B\" : \"A\") === sub)) { used[kind].add(i); return i; }", "if (!sub || (i % 2 ? \"B\" : \"A\") === sub) { used[kind].add(i); return i; }"],
  ["fp_tæller_sande", "sim-model.mjs", "SIM_MODEL_MODULE", "if (m && !truth) x.fp++;", "if (m) x.fp++;"],
  ["fn_tæller_ikke", "sim-model.mjs", "SIM_MODEL_MODULE", "if (!m && truth) x.fn++;", ""],
  ["for_tidlig_forskudt", "sim-model.mjs", "SIM_MODEL_MODULE", "premature: firstAt !== null && !type.truth(firstAt - 1) ? 1 : 0,", "premature: firstAt !== null && !type.truth(firstAt) ? 1 : 0,"],
  ["korrektion_off_by_one", "sim-model.mjs", "SIM_MODEL_MODULE", "correctionLag += s - openSince;", "correctionLag += s - openSince + 1;"],
  ["overgang_tælles_hver_session", "sim-model.mjs", "SIM_MODEL_MODULE", "if (m && openSince === null) { entries++; openSince = s; }", "if (m) { entries++; if (openSince === null) openSince = s; }"],
  ["horisont_ignoreres", "sim-model.mjs", "SIM_MODEL_MODULE", "const days = type.days(rand, S);", "const days = type.days(rand, 10);"],
  ["svar_til_første_efter_session", "sim-model.mjs", "SIM_MODEL_MODULE", "if (m && firstAt === null) { firstAt = s + 1;", "if (m && firstAt === null) { firstAt = s + 2;"],
  ["udvælger_ser_latent", "sim-model.mjs", "SIM_MODEL_MODULE", "const act = router.select({ r, session,", "const act = router.select({ known, r, session,"],
  ["agg_dropper_felt", "sim-aggregat.mjs", "SIM_AGG_MODULE", "for (const k of SUM_KEYS) a[k] += b[k] ?? 0;", "for (const k of SUM_KEYS) if (k !== \"fnSessions\") a[k] += b[k] ?? 0;"],
  ["agg_histogram_overskrives", "sim-aggregat.mjs", "SIM_AGG_MODULE", "a.firstHist[s] = (a.firstHist[s] ?? 0) + v;", "a.firstHist[s] = v;"],
  ["wilson_z_forkert", "sim-aggregat.mjs", "SIM_AGG_MODULE", "const z = 1.96,", "const z = 1.645,"],
  ["median_øvre", "sim-aggregat.mjs", "SIM_AGG_MODULE", "if (acc >= tot / 2) return s;", "if (acc > tot / 2) return s;"],
  ["fp_andel_af_alle", "sim-aggregat.mjs", "SIM_AGG_MODULE", "falsk_positiv_andel_af_ikke_sande_sessioner: ratio(agg.fpSessions, falseS),", "falsk_positiv_andel_af_ikke_sande_sessioner: ratio(agg.fpSessions, agg.sessions),"],
  ["udvælger_ingen_retention_først", "evidens-udvaelger.mjs", "SIM_SELECT_MODULE", "if (svar.length === 0 && due && [", "if (false && ["],
  ["udvælger_ingen_frustrationsgrænse", "evidens-udvaelger.mjs", "SIM_SELECT_MODULE", "if (svar.length >= 2 && !svar.at(-1).ok && !svar.at(-2).ok) {", "if (false) {"],
  ["udvælger_ignorerer_niveau", "evidens-udvaelger.mjs", "SIM_SELECT_MODULE", "if (kind === \"strong\" && !view.tilladt.strong)", "if (false)"],
  ["udvælger_ignorerer_delmål", "evidens-udvaelger.mjs", "SIM_SELECT_MODULE", "mangler[0] ?? null, \"tjek\"", "null, \"tjek\""],
];

// Testkørslerne startes i et rent miljø: arves NODE_TEST_CONTEXT (værktøjet startet inde fra en anden `node --test`),
// rapporterer en fejlende testfil exitkode 0, og alle mutanter ville se forkert ud. Fast reporter, så udfaldet kan læses.
const cleanEnv = (extra = {}) => { const e = { ...process.env, ...extra }; delete e.NODE_TEST_CONTEXT; return e; };
const TEST_ARGS = ["--test", "--test-reporter=spec", "tests/mastery/sim-model.test.mjs"];
// Basiskørslen skal være grøn; ellers ville enhver mutant fejlagtigt se "fanget" ud.
const base = spawnSync(process.execPath, TEST_ARGS, { cwd: root, encoding: "utf8", env: cleanEnv() });
if (base.status !== 0 || !/^ℹ fail 0$/m.test(base.stdout)) { console.error("basiskørslen af sim-model.test.mjs fejler; mutationsprøven er ugyldig"); process.exit(2); }
// FASE 0.6 (færdiggørelse, DEL 9.1) og reviewfund F-8: klassifikationen er den fælles i mutationsklasse.mjs
// (klassificérMutant). Kun klasse A tælles som fanget, D som overlevende. Klasse E er UGYLDIG (kopien kan ikke
// indlæses, eller kørslen fejlede uden assertion-fejl) eller AFBRUDT (signal, ressourcestop, timeout); E tælles ikke.
let caught = 0;
const survivors = [], invalid = [], aborted = [];
for (const [name, file, env, find, repl] of MUTANTS) {
  const src = readFileSync(join(here, file), "utf8");
  const count = src.split(find).length - 1;
  if (count !== 1) { console.error(`${name}: søgeteksten findes ${count} gange`); process.exit(2); }
  const copy = join(here, `.sim-mutant-${file}`);
  writeFileSync(copy, src.replace(find, repl));
  try {
    const load = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(copy).href)});`], { cwd: root, encoding: "utf8", env: cleanEnv() });
    const r = load.status === 0 ? spawnSync(process.execPath, TEST_ARGS, { cwd: root, encoding: "utf8", env: cleanEnv({ [env]: copy }) }) : null;
    const output = r ? `${r.stdout ?? ""}\n${r.stderr ?? ""}` : "";
    const fejlede = r ? /^ℹ fail [1-9]/m.test(r.stdout ?? "") : false;
    const assertion = fejlede && /AssertionError/.test(r.stdout ?? "");
    const k = klassificérMutant({ basisGrøn: true, indlæst: load.status === 0, status: r ? (r.error ? null : r.status) : 0, signal: r?.signal ?? null, output,
      assertionFejl: assertion ? 1 : 0, andreFejl: fejlede && !assertion ? 1 : 0 });
    if (k.klasse === "A") { caught++; console.log(`fanget    ${name}`); }
    else if (k.klasse === "D") { survivors.push(name); console.log(`OVERLEVET ${name}`); }
    else if (load.status !== 0 || /uden assertion-fejl|uden fejlede tests/.test(k.grund)) { invalid.push(name); console.log(`UGYLDIG   ${name} (${load.status !== 0 ? "kopien kan ikke indlæses" : k.grund})`); }
    else { aborted.push(name); console.log(`AFBRUDT   ${name} (${k.grund})`); }
  } finally {
    rmSync(copy, { force: true });
  }
}
const valid = MUTANTS.length - invalid.length - aborted.length;
console.log(`\n${caught} af ${valid} gyldige mutanter fanget (${valid ? ((100 * caught) / valid).toFixed(1) : "–"} %). Overlevende: ${survivors.join(", ") || "ingen"}. Ugyldige: ${invalid.join(", ") || "ingen"}. Afbrudte: ${aborted.join(", ") || "ingen"}.`);
process.exit(invalid.length || aborted.length ? 2 : survivors.length ? 1 : 0);
