#!/usr/bin/env node
// Lokal CI-wrapper for mestringssuiten (FASE 0.9 DEL 11; CI-leverancen 0.2.0). Formål: forhindre et falsk grønt resultat.
// Ingen netværk, ingen database. Skriver kun den resultatfil, der eksplicit angives med --resultat.
//
// Kendt fælde: uden korrekt indlæst motor rapporterer `node --test tests/mastery/*.test.mjs` exit 0 med ~100 beståede og
// 105 TODO-tests. Det må aldrig blive godkendt. Derfor afgør wrapperen ALDRIG på exit-kode, antal eller tekst alene, men
// på hver enkelt tests identitet og status mod et versionsstyret manifest:
//   1. MASTERY_FOLD_MODULE er sat og er manifestets modulsti. Filens faktiske SHA-256 er manifestets kodehash. FØRST
//      derefter indlæses modulet, og dets ENGINE_VERSION skal være manifestets (en selvangivet version alene er ikke nok).
//      Er manifestet bundet til et forventningsmodul (pilotgaten), skal dets SHA-256 også passe.
//   2. Testfilerne i testmappen er præcis manifestets filer (ingen forsvundne, ingen ukendte).
//   3. Suiten afvikles af wrapperen selv (node:test `run`, én proces pr. fil, én fil ad gangen) med en tidsgrænse pr. test,
//      pr. fil og for hele kørslen. Ved en tidsgrænse afbrydes filens underproces. Ekstra argumenter afvises.
//   4. Hver forventet test (fil + navn) findes og består. Kun manifestets navngivne TODO-tests (i dag S11b) må være TODO,
//      og de SKAL være TODO. Ingen skip. Ingen ukendte tests. Ingen fejl. Hver fil skal afslutte med en samlet opgørelse.
//
// Gates (eksplicit versioneret konfiguration, ingen fallback mellem dem):
//   --gate historisk  tests/mastery/ci-manifest.json        motor 0.3.0
//   --gate pilot      tests/mastery/ci-manifest-pilot.json  motor 0.5.0 med versionsspecifikke forventninger
//   --gate selvtest   tests/mastery-ci/ci-manifest-selvtest.json  CI-værktøjets egne tests (wrapper, vagt, klassifikation,
//                     workflow, F02-kontrol); motor 0.3.0 er bundet, så miljøet er det samme som i den historiske gate
// --gate er obligatorisk (reviewfund F-11): der findes ingen standardgate.
// --commit skal være den commit, der faktisk er tjekket ud (git rev-parse HEAD i repo-roden; reviewfund F-5).
//
// Udfald og exitkoder (F15):  0 = GODKENDT · 1 = AFVIST · 2 = UGYLDIG ANVENDELSE · 3 = AFBRUDT (tidsgrænse, afbrydelse)
//
//   MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs node tools/mastery-fold/ci-mastery.mjs --gate historisk
//   MASTERY_FOLD_MODULE=tools/mastery-fold/fold-0.5.0.mjs node tools/mastery-fold/ci-mastery.mjs --gate pilot
//   … --resultat <fil> --run-id <id> --commit <sha>     skriver en resultatfil bundet til netop denne kørsel
//   node tools/mastery-fold/ci-mastery.mjs --verificér <fil> --gate <g> --run-id <id> --commit <sha>
//   node tools/mastery-fold/ci-mastery.mjs --vis --gate <g>  (udskriver de fundne testidentiteter; godkender intet; exit 2)
import { run } from "node:test";
import { readFileSync, readdirSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export const CI_VERSION = "ci-mastery-0.3.0";
export const GATES = Object.freeze({
  historisk: "tests/mastery/ci-manifest.json",
  pilot: "tests/mastery/ci-manifest-pilot.json",
  selvtest: "tests/mastery-ci/ci-manifest-selvtest.json",
});
export const EXIT = Object.freeze({ godkendt: 0, afvist: 1, ugyldig: 2, afbrudt: 3 });
/** Fejlkoder, der betyder, at kørslen ikke blev gennemført (ikke en faglig afvisning). */
export const AFBRUDT_KODER = Object.freeze(["test_timeout", "fil_timeout", "kørsel_timeout", "fil_afbrudt", "ufuldstændig_kørsel"]);
const STANDARD_GRÆNSER = Object.freeze({ test_ms: 120_000, fil_ms: 300_000, kørsel_ms: 1_200_000 });
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const filSha = (sti) => sha256(readFileSync(sti));

/** Afvikler testfilerne én ad gangen og returnerer hver tests identitet og status samt afbrydelser. */
async function afvikl(filer, modul, grænser = STANDARD_GRÆNSER, cwd = process.cwd()) {
  const gammel = { m: process.env.MASTERY_FOLD_MODULE, c: process.env.NODE_TEST_CONTEXT };
  delete process.env.NODE_TEST_CONTEXT; // ellers kan børneprocesser tro, de er en del af en anden kørsel
  if (modul === undefined || modul === null) delete process.env.MASTERY_FOLD_MODULE; else process.env.MASTERY_FOLD_MODULE = modul;
  const tests = [];
  const filfejl = [];
  const afbrudt = [];
  const kørsel = AbortSignal.timeout(grænser.kørsel_ms);
  try {
    for (const fil of filer) {
      const navn = basename(fil);
      if (kørsel.aborted) { afbrudt.push({ kode: "kørsel_timeout", detalje: `${navn} blev ikke kørt` }); continue; }
      const filSignal = AbortSignal.timeout(grænser.fil_ms);
      const signal = AbortSignal.any([kørsel, filSignal]);
      let opgørelse = false;
      // Én fil pr. run(): en afbrydelse (signal) afslutter netop denne fils underproces. Underprocessen kører altid i
      // repo-roden, så relative stier (MASTERY_FOLD_MODULE) betyder det samme uanset, hvorfra wrapperen startes.
      const strøm = run({ files: [fil], concurrency: 1, timeout: grænser.test_ms, signal, cwd });
      for await (const h of strøm) {
        if (h.type === "test:summary" && h.data?.file === undefined) { opgørelse = true; continue; }
        if (h.type !== "test:pass" && h.type !== "test:fail") continue;
        const d = h.data ?? {};
        const f = d.file ? basename(d.file) : null;
        const ft = d.details?.error?.failureType;
        // Fejl på filniveau (fx en fil, der kaster ved indlæsning) rapporteres med filstien som navn.
        if (d.file && (d.name === d.file || resolve(d.name ?? "") === resolve(d.file))) {
          if (h.type === "test:fail") { if (ft === "testAborted" || ft === "cancelledByParent") afbrudt.push({ kode: "fil_afbrudt", detalje: f }); else filfejl.push(f); }
          continue;
        }
        if (d.nesting !== 0) continue;
        if (h.type === "test:fail" && ft === "testTimeoutFailure") afbrudt.push({ kode: "test_timeout", detalje: `${f}: ${d.name}` });
        else if (h.type === "test:fail" && (ft === "testAborted" || ft === "cancelledByParent")) afbrudt.push({ kode: "fil_afbrudt", detalje: `${f}: ${d.name}` });
        const status = d.todo !== undefined && d.todo !== false ? "todo" : d.skip !== undefined && d.skip !== false ? "skip" : h.type === "test:pass" ? "pass" : "fail";
        tests.push({ fil: f, navn: d.name, status });
      }
      if (kørsel.aborted) afbrudt.push({ kode: "kørsel_timeout", detalje: navn });
      else if (filSignal.aborted) afbrudt.push({ kode: "fil_timeout", detalje: navn });
      else if (!opgørelse) afbrudt.push({ kode: "ufuldstændig_kørsel", detalje: `${navn}: ingen samlet opgørelse` });
    }
  } finally {
    if (gammel.m === undefined) delete process.env.MASTERY_FOLD_MODULE; else process.env.MASTERY_FOLD_MODULE = gammel.m;
    if (gammel.c !== undefined) process.env.NODE_TEST_CONTEXT = gammel.c;
  }
  return { tests, filfejl, afbrudt };
}

/**
 * @param {object} o
 * @param {string} o.rod        repo-rod
 * @param {object} o.manifest   { gate?, motor: { modul, engine_version, kode_sha256 }, forventninger?: { modul, sha256 },
 *                                testmappe, filer: [..], tests: [{fil, navn}], todo: [{fil, navn, grund}], grænser? }
 * @param {string|undefined} o.modul  værdien af MASTERY_FOLD_MODULE
 * @param {string[]} [o.argv]   ekstra argumenter (skal være tomme)
 * @returns {Promise<{ ok: boolean, status: "godkendt"|"afvist"|"afbrudt", fejl: Array<{kode:string, detalje:string}>, tal: object, version: string, identitet: object }>}
 */
export async function kørCi({ rod, manifest, modul, argv = [] }) {
  const fejl = [];
  const f = (kode, detalje = "") => fejl.push({ kode, detalje: String(detalje) });
  const tal = { forventede: 0, bestået: 0, todo: 0, skip: 0, fejlet: 0, fundet: 0 };
  const identitet = { motor_kode_sha256: null, forventninger_sha256: null };
  const svar = () => {
    const afbrudt = fejl.some((x) => AFBRUDT_KODER.includes(x.kode));
    const status = fejl.length === 0 ? "godkendt" : afbrudt ? "afbrudt" : "afvist";
    return { ok: status === "godkendt", status, fejl, tal, version: CI_VERSION, identitet };
  };
  if (argv.length) { f("ukendt_argument", argv.join(" ")); return svar(); }
  if (!manifest || !manifest.motor || !Array.isArray(manifest.filer) || !Array.isArray(manifest.tests) || !Array.isArray(manifest.todo)) { f("ugyldigt_manifest"); return svar(); }
  if (typeof manifest.motor.kode_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifest.motor.kode_sha256)) { f("manifest_uden_kodehash"); return svar(); }
  const grænser = { ...STANDARD_GRÆNSER, ...(manifest.grænser ?? {}) };
  for (const [k, v] of Object.entries(grænser)) if (!Number.isFinite(v) || v <= 0) { f("ugyldigt_manifest", `grænse ${k}`); return svar(); }

  // 1. Motoren: sti, faktisk kodehash (før indlæsning), derefter eksport og version.
  if (!modul) { f("motor_mangler", "MASTERY_FOLD_MODULE er ikke sat"); return svar(); }
  if (modul !== manifest.motor.modul) f("modulsti_afviger", `${modul} ≠ ${manifest.motor.modul}`);
  const sti = resolve(rod, modul);
  if (!existsSync(sti)) { f("modul_findes_ikke", modul); return svar(); }
  if (fejl.length) return svar();
  identitet.motor_kode_sha256 = filSha(sti);
  if (identitet.motor_kode_sha256 !== manifest.motor.kode_sha256) { f("kodehash_afviger", `${identitet.motor_kode_sha256} ≠ ${manifest.motor.kode_sha256}`); return svar(); }
  if (manifest.forventninger !== undefined) {
    const fsti = typeof manifest.forventninger?.modul === "string" ? resolve(rod, manifest.forventninger.modul) : null;
    if (!fsti || !existsSync(fsti)) { f("forventninger_mangler", manifest.forventninger?.modul); return svar(); }
    identitet.forventninger_sha256 = filSha(fsti);
    if (identitet.forventninger_sha256 !== manifest.forventninger.sha256) { f("forventninger_afviger", `${identitet.forventninger_sha256} ≠ ${manifest.forventninger.sha256}`); return svar(); }
  }
  try {
    const m = await import(pathToFileURL(sti).href);
    if (typeof m.foldMastery !== "function") f("modul_uden_motor", "foldMastery mangler");
    if (m.ENGINE_VERSION !== manifest.motor.engine_version) f("motorversion_afviger", `${m.ENGINE_VERSION} ≠ ${manifest.motor.engine_version}`);
  } catch (e) { f("modul_kan_ikke_indlæses", e?.message); }
  if (fejl.length) return svar();

  // 2. Testfilerne.
  const mappe = join(rod, manifest.testmappe ?? "tests/mastery");
  const fundne = existsSync(mappe) ? readdirSync(mappe).filter((n) => n.endsWith(".test.mjs")).sort(byStr) : [];
  const forventede = [...manifest.filer].sort(byStr);
  for (const n of forventede) if (!fundne.includes(n)) f("manglende_testfil", n);
  for (const n of fundne) if (!forventede.includes(n)) f("ukendt_testfil", n);
  if (!fundne.length) { f("ingen_tests", mappe); return svar(); }

  // 3. Afvikling.
  const { tests, filfejl, afbrudt } = await afvikl(fundne.map((n) => join(mappe, n)), modul, grænser, rod);
  for (const n of filfejl) f("fil_fejlede", n);
  for (const x of afbrudt) f(x.kode, x.detalje);
  tal.fundet = tests.length;
  if (!tests.length) f("ingen_tests", "ingen tests blev afviklet");

  // 4. Identitet og status.
  const nøgle = (t) => `${t.fil}\u0000${t.navn}`;
  const todoNøgler = new Set(manifest.todo.map(nøgle));
  const forventedeNøgler = new Set([...manifest.tests, ...manifest.todo].map(nøgle));
  tal.forventede = forventedeNøgler.size;
  const set = new Map();
  for (const t of tests) {
    if (set.has(nøgle(t))) f("dublet_testnavn", `${t.fil}: ${t.navn}`);
    set.set(nøgle(t), t);
    if (t.status === "pass") tal.bestået++; else if (t.status === "todo") tal.todo++; else if (t.status === "skip") tal.skip++; else tal.fejlet++;
    if (!forventedeNøgler.has(nøgle(t))) f("ukendt_test", `${t.fil}: ${t.navn}`);
    if (t.status === "fail") f("test_fejlet", `${t.fil}: ${t.navn}`);
    if (t.status === "skip") f("uventet_skip", `${t.fil}: ${t.navn}`);
    if (t.status === "todo" && !todoNøgler.has(nøgle(t))) f("uventet_todo", `${t.fil}: ${t.navn}`);
  }
  for (const t of manifest.tests) if (!set.has(nøgle(t))) f("test_forsvundet", `${t.fil}: ${t.navn}`);
  for (const t of manifest.todo) {
    const x = set.get(nøgle(t));
    if (!x) f("test_forsvundet", `${t.fil}: ${t.navn}`);
    else if (x.status !== "todo") f("forventet_todo_mangler", `${t.fil}: ${t.navn} (${t.grund}); opdatér manifestet, når beslutningen er truffet`);
  }
  return svar();
}

// ------------------------------------------------------------------------------------------- Resultatfiler (F15)
/** Skriver resultatfilen atomisk (midlertidig fil + omdøbning), så en halvt skrevet fil aldrig kan læses. */
function skrivAtomisk(sti, obj) {
  const tmp = `${sti}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(obj, null, 1) + "\n");
  renameSync(tmp, sti);
}
/** De identiteter, en resultatfil bindes til: gate, manifest, motor, forventninger og wrapper. */
export function kørselsidentitet(rod, gate) {
  const mSti = join(rod, GATES[gate]);
  const manifest = JSON.parse(readFileSync(mSti, "utf8"));
  return {
    gate, ci_version: CI_VERSION, ci_kode_sha256: filSha(fileURLToPath(import.meta.url)),
    manifest_sti: GATES[gate], manifest_sha256: filSha(mSti), motor_kode_sha256: manifest.motor?.kode_sha256 ?? null,
    forventninger_sha256: manifest.forventninger?.sha256 ?? null,
  };
}
/**
 * Kontrollerer en resultatfil mod den aktuelle kørsel. Godkender kun, hvis filen tilhører netop denne kørsel (run-id og
 * commit), alle identiteter svarer til de aktuelle filer, og kørslen sluttede som godkendt og fuldstændig.
 */
export function verificérResultat({ rod, sti, gate, runId, commit }) {
  const fejl = [];
  let r = null;
  if (!existsSync(sti)) return { ok: false, fejl: ["resultatfil_mangler"] };
  try { r = JSON.parse(readFileSync(sti, "utf8")); } catch { return { ok: false, fejl: ["resultatfil_ugyldig"] }; }
  if (r?.run_id !== runId) fejl.push("run_id_afviger");
  if (r?.commit !== commit) fejl.push("commit_afviger");
  const nu = kørselsidentitet(rod, gate);
  for (const k of Object.keys(nu)) if (r?.[k] !== nu[k]) fejl.push(`${k}_afviger`);
  if (r?.status !== "godkendt") fejl.push(`status_${r?.status ?? "mangler"}`);
  if (r?.afsluttet !== true) fejl.push("ikke_afsluttet");
  return { ok: fejl.length === 0, fejl };
}

// ------------------------------------------------------------------------------------------- Kommandolinje
export function parseArgs(argv) {
  const o = { gate: undefined, resultat: undefined, runId: undefined, commit: undefined, verificér: undefined, vis: false, ukendte: [] };
  const værdi = new Set(["--gate", "--resultat", "--run-id", "--commit", "--verificér"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--vis") { o.vis = true; continue; }
    if (værdi.has(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) { o.ukendte.push(`${a} (mangler værdi)`); continue; }
      i++;
      if (a === "--gate") o.gate = v; else if (a === "--resultat") o.resultat = v; else if (a === "--run-id") o.runId = v;
      else if (a === "--commit") o.commit = v; else o.verificér = v;
      continue;
    }
    o.ukendte.push(a);
  }
  return o;
}

/** Den commit, der er tjekket ud i repo-roden, eller null (ingen git, intet repo). */
export function udtjekketCommit(rod) {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: rod, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
}

const erHoved = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (erHoved) {
  const rod = resolve(fileURLToPath(new URL("../..", import.meta.url)));
  const a = parseArgs(process.argv.slice(2));
  const ugyldig = (t) => { process.stdout.write(`${CI_VERSION}: UGYLDIG ANVENDELSE – ${t}\n`); process.exitCode = EXIT.ugyldig; };
  const gate = a.gate;
  const head = a.commit !== undefined ? udtjekketCommit(rod) : null;
  if (a.ukendte.length) ugyldig(`ukendt_argument: ${a.ukendte.join(" ")}`);
  else if (gate === undefined) ugyldig(`--gate er obligatorisk (kendte: ${Object.keys(GATES).join(", ")})`);
  else if (a.commit !== undefined && head !== a.commit) ugyldig(`commit_afviger: --commit ${a.commit} er ikke den udtjekkede commit (${head ?? "ingen git"})`);
  else if (!Object.hasOwn(GATES, gate)) ugyldig(`ukendt gate: ${gate} (kendte: ${Object.keys(GATES).join(", ")})`);
  else if (a.verificér !== undefined) {
    if (!a.runId || !a.commit || a.resultat !== undefined || a.vis) ugyldig("--verificér kræver --run-id og --commit og tager ikke --resultat eller --vis");
    else {
      const v = verificérResultat({ rod, sti: resolve(a.verificér), gate, runId: a.runId, commit: a.commit });
      process.stdout.write(`${CI_VERSION}: resultatfil ${v.ok ? "GYLDIG" : "AFVIST"} (${gate})${v.ok ? "" : ": " + v.fejl.join(", ")}\n`);
      process.exitCode = v.ok ? EXIT.godkendt : EXIT.afvist;
    }
  } else if (a.vis) {
    const manifest = JSON.parse(readFileSync(join(rod, GATES[gate]), "utf8"));
    const mappe = join(rod, manifest.testmappe);
    const r = await afvikl(readdirSync(mappe).filter((n) => n.endsWith(".test.mjs")).sort(byStr).map((n) => join(mappe, n)), process.env.MASTERY_FOLD_MODULE, STANDARD_GRÆNSER, rod);
    process.stdout.write(JSON.stringify(r, null, 1) + "\n");
    process.exitCode = EXIT.ugyldig; // --vis er aldrig et godkendt resultat
  } else if (a.resultat !== undefined && (!a.runId || !a.commit)) ugyldig("--resultat kræver --run-id og --commit");
  else if (a.resultat === undefined && (a.runId || a.commit)) ugyldig("--run-id og --commit bruges kun med --resultat eller --verificér");
  else {
    const resultatSti = a.resultat === undefined ? null : resolve(a.resultat);
    const id = resultatSti ? { run_id: a.runId, commit: a.commit, ...kørselsidentitet(rod, gate), startet: new Date().toISOString() } : null;
    // Resultatfilen overskrives FØR kørslen med status "startet": en tidligere godkendt fil kan aldrig stå tilbage.
    if (resultatSti) skrivAtomisk(resultatSti, { ...id, status: "startet", afsluttet: false });
    let r;
    try {
      const manifest = JSON.parse(readFileSync(join(rod, GATES[gate]), "utf8"));
      r = await kørCi({ rod, manifest, modul: process.env.MASTERY_FOLD_MODULE, argv: [] });
    } catch (e) {
      r = { ok: false, status: "afbrudt", fejl: [{ kode: "wrapperfejl", detalje: String(e?.message ?? e) }], tal: {}, version: CI_VERSION, identitet: {} };
    }
    const etiket = r.status === "godkendt" ? "GODKENDT" : r.status === "afbrudt" ? "AFBRUDT" : "AFVIST";
    process.stdout.write(`${CI_VERSION} [${gate}]: ${etiket} – forventede ${r.tal.forventede}, fundet ${r.tal.fundet}, bestået ${r.tal.bestået}, todo ${r.tal.todo}, skip ${r.tal.skip}, fejlet ${r.tal.fejlet}\n`);
    for (const x of r.fejl.slice(0, 50)) process.stdout.write(`  ${x.kode}: ${x.detalje}\n`);
    if (r.fejl.length > 50) process.stdout.write(`  … ${r.fejl.length - 50} flere\n`);
    if (resultatSti) skrivAtomisk(resultatSti, { ...id, status: r.status, afsluttet: true, sluttet: new Date().toISOString(), tal: r.tal, fejl: r.fejl, identitet_målt: r.identitet });
    process.exitCode = EXIT[r.status];
  }
}
