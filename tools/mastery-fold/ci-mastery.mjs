#!/usr/bin/env node
// Lokal CI-wrapper for mestringssuiten (FASE 0.9 DEL 11). Formål: forhindre et falsk grønt resultat.
// Ingen netværk, ingen database, ingen skrivning. Ændrer ingen GitHub Actions-workflow.
//
// Kendt fælde: uden korrekt indlæst motor rapporterer `node --test tests/mastery/*.test.mjs` exit 0 med ~100 beståede og
// 105 TODO-tests. Det må aldrig blive godkendt. Derfor afgør wrapperen ALDRIG på exit-kode, antal eller tekst alene, men
// på hver enkelt tests identitet og status mod et versionsstyret manifest:
//   1. MASTERY_FOLD_MODULE er sat, peger på manifestets modul, findes, kan indlæses og har manifestets ENGINE_VERSION.
//   2. Testfilerne i tests/mastery er præcis manifestets filer (ingen forsvundne, ingen ukendte).
//   3. Suiten afvikles af wrapperen selv (node:test `run`, én proces pr. fil); ekstra argumenter afvises.
//   4. Hver forventet test (fil + navn) findes og består. Kun de navngivne, forventede TODO-tests (i dag S11b, en afventende
//      ejerbeslutning) må være TODO, og de SKAL være TODO. Ingen skip. Ingen ukendte tests. Ingen fejl.
//
//   MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs node tools/mastery-fold/ci-mastery.mjs
//   node tools/mastery-fold/ci-mastery.mjs --vis     (udskriver de fundne testidentiteter; godkender intet)
import { run } from "node:test";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

export const CI_VERSION = "ci-mastery-0.1.0";
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Afvikler testfilerne og returnerer hver tests identitet og status. */
async function afvikl(filer, modul) {
  const gammel = { m: process.env.MASTERY_FOLD_MODULE, c: process.env.NODE_TEST_CONTEXT };
  delete process.env.NODE_TEST_CONTEXT; // ellers kan børneprocesser tro, de er en del af en anden kørsel
  if (modul === undefined) delete process.env.MASTERY_FOLD_MODULE; else process.env.MASTERY_FOLD_MODULE = modul;
  const tests = [];
  const filfejl = [];
  try {
    const strøm = run({ files: filer, concurrency: 1 });
    for await (const h of strøm) {
      if (h.type !== "test:pass" && h.type !== "test:fail") continue;
      const d = h.data ?? {};
      const fil = d.file ? basename(d.file) : null;
      // Fejl på filniveau (fx en fil, der kaster ved indlæsning) rapporteres med filstien som navn.
      if (d.file && (d.name === d.file || resolve(d.name ?? "") === resolve(d.file))) { if (h.type === "test:fail") filfejl.push(fil); continue; }
      if (d.nesting !== 0) continue;
      const status = d.todo !== undefined && d.todo !== false ? "todo" : d.skip !== undefined && d.skip !== false ? "skip" : h.type === "test:pass" ? "pass" : "fail";
      tests.push({ fil, navn: d.name, status });
    }
  } finally {
    if (gammel.m === undefined) delete process.env.MASTERY_FOLD_MODULE; else process.env.MASTERY_FOLD_MODULE = gammel.m;
    if (gammel.c !== undefined) process.env.NODE_TEST_CONTEXT = gammel.c;
  }
  return { tests, filfejl };
}

/**
 * @param {object} o
 * @param {string} o.rod        repo-rod
 * @param {object} o.manifest   { motor: { modul, engine_version }, testmappe, filer: [..], tests: [{fil, navn}], todo: [{fil, navn, grund}] }
 * @param {string|undefined} o.modul  værdien af MASTERY_FOLD_MODULE
 * @param {string[]} [o.argv]   ekstra argumenter (skal være tomme)
 * @returns {Promise<{ ok: boolean, fejl: Array<{kode:string, detalje:string}>, tal: object, version: string }>}
 */
export async function kørCi({ rod, manifest, modul, argv = [] }) {
  const fejl = [];
  const f = (kode, detalje = "") => fejl.push({ kode, detalje: String(detalje) });
  const tal = { forventede: 0, bestået: 0, todo: 0, skip: 0, fejlet: 0, fundet: 0 };
  const svar = () => ({ ok: fejl.length === 0, fejl, tal, version: CI_VERSION });
  if (argv.length) { f("ukendt_argument", argv.join(" ")); return svar(); }
  if (!manifest || !manifest.motor || !Array.isArray(manifest.filer) || !Array.isArray(manifest.tests) || !Array.isArray(manifest.todo)) { f("ugyldigt_manifest"); return svar(); }

  // 1. Motoren.
  if (!modul) { f("motor_mangler", "MASTERY_FOLD_MODULE er ikke sat"); return svar(); }
  if (modul !== manifest.motor.modul) f("modulsti_afviger", `${modul} ≠ ${manifest.motor.modul}`);
  const sti = resolve(rod, modul);
  if (!existsSync(sti)) { f("modul_findes_ikke", modul); return svar(); }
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
  const { tests, filfejl } = await afvikl(fundne.map((n) => join(mappe, n)), modul);
  for (const n of filfejl) f("fil_fejlede", n);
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

const erHoved = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (erHoved) {
  const rod = resolve(fileURLToPath(new URL("../..", import.meta.url)));
  const manifest = JSON.parse(readFileSync(join(rod, "tests/mastery/ci-manifest.json"), "utf8"));
  const argv = process.argv.slice(2);
  if (argv[0] === "--vis") {
    const mappe = join(rod, manifest.testmappe);
    const r = await afvikl(readdirSync(mappe).filter((n) => n.endsWith(".test.mjs")).sort(byStr).map((n) => join(mappe, n)), process.env.MASTERY_FOLD_MODULE);
    process.stdout.write(JSON.stringify(r, null, 1) + "\n");
    process.exitCode = 2; // --vis er aldrig et godkendt resultat
  } else {
    const r = await kørCi({ rod, manifest, modul: process.env.MASTERY_FOLD_MODULE, argv });
    process.stdout.write(`${CI_VERSION}: ${r.ok ? "GODKENDT" : "AFVIST"} – forventede ${r.tal.forventede}, fundet ${r.tal.fundet}, bestået ${r.tal.bestået}, todo ${r.tal.todo}, skip ${r.tal.skip}, fejlet ${r.tal.fejlet}\n`);
    for (const x of r.fejl.slice(0, 50)) process.stdout.write(`  ${x.kode}: ${x.detalje}\n`);
    if (r.fejl.length > 50) process.stdout.write(`  … ${r.fejl.length - 50} flere\n`);
    process.exitCode = r.ok ? 0 : 1;
  }
}
