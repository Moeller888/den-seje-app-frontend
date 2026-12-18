// CI-leverancen B11/F09/F15/DEL 10: eval-runners udfald og mutationsklasserne (rene funktioner).
//   node --test tests/mastery-ci/klassifikation.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { klassificérRunner, vurdérResultatfil, beskriv } from "../../tools/mastery-fold/runner-udfald.mjs";
import { klassificérMutant } from "../../tools/mastery-fold/mutationsklasse.mjs";

test("K01 eval-runner: exitkode 3 er aldrig én bestemt hændelse; teksten afgør planlagt stop eller ressourcestop", () => {
  assert.equal(klassificérRunner({ status: 0 }), "fuldført");
  assert.equal(klassificérRunner({ status: 2, stderr: "ukendt plan" }), "ugyldigt_input");
  assert.equal(klassificérRunner({ status: 3, stderr: "stoppet efter 3 batches (--stop-after). Afsluttede batches er bevaret." }), "planlagt_stop");
  assert.equal(klassificérRunner({ status: 3, stderr: "RESSOURCEGRÆNSE: rss 10 MB (grænse 500), fri 1 MB (grænse 700)." }), "ressourcestop");
  assert.equal(klassificérRunner({ status: 3, stderr: "" }), "ukendt");
  assert.equal(klassificérRunner({ status: 3, stderr: "RESSOURCEGRÆNSE: x\nstoppet efter 1 batches (--stop-after)" }), "ukendt");
  assert.equal(klassificérRunner({ status: null, signal: "SIGKILL" }), "afbrudt");
  assert.equal(klassificérRunner({ status: 0, error: new Error("ETIMEDOUT") }), "afbrudt");
  assert.equal(klassificérRunner({ status: 1, stderr: "TypeError" }), "ukendt");
  assert.equal(klassificérRunner(), "afbrudt");
  assert.match(beskriv("ressourcestop", "a\nRESSOURCEGRÆNSE: z"), /AFBRUDT: RESSOURCEGRÆNSE, ikke en faglig fejl/);
});

test("K02 resultatfilen er kun brugbar ved fuldført kørsel og kun, hvis den er skrevet af netop denne kørsel", () => {
  const dir = mkdtempSync(join(tmpdir(), "runner-udfald-"));
  const sti = join(dir, "r.json");
  try {
    writeFileSync(sti, JSON.stringify({ planHash: "p1" }));
    const gammel = new Date(Date.now() - 60_000);
    utimesSync(sti, gammel, gammel);
    const start = Date.now() - 1000;
    assert.deepEqual(vurdérResultatfil({ udfald: "ressourcestop", sti, startetMs: start }), { brugbar: false, grund: "udfald_ressourcestop" });
    assert.deepEqual(vurdérResultatfil({ udfald: "planlagt_stop", sti, startetMs: start }), { brugbar: false, grund: "udfald_planlagt_stop" });
    assert.deepEqual(vurdérResultatfil({ udfald: "fuldført", sti, startetMs: start }), { brugbar: false, grund: "resultatfil_forældet" });
    writeFileSync(sti, JSON.stringify({ planHash: "p1" }));
    assert.deepEqual(vurdérResultatfil({ udfald: "fuldført", sti, startetMs: start }), { brugbar: true, grund: null });
    assert.equal(vurdérResultatfil({ udfald: "fuldført", sti, startetMs: start, planHash: "p2" }).grund, "planhash_afviger");
    writeFileSync(sti, "{");
    assert.equal(vurdérResultatfil({ udfald: "fuldført", sti, startetMs: start }).grund, "resultatfil_ugyldig");
    writeFileSync(sti, "{}");
    assert.equal(vurdérResultatfil({ udfald: "fuldført", sti, startetMs: start }).grund, "resultatfil_uden_planhash");
    assert.equal(vurdérResultatfil({ udfald: "fuldført", sti: join(dir, "x.json"), startetMs: start }).grund, "resultatfil_mangler");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("K03 mutationsklasser A–E: kun en assertion-fejl efter grøn basis er 'fanget'; alt afbrudt eller ugyldigt er E", () => {
  const ok = { basisGrøn: true, indlæst: true };
  assert.equal(klassificérMutant({ ...ok, status: 1, assertionFejl: 2 }).klasse, "A");
  assert.equal(klassificérMutant({ ...ok, status: 1, assertionFejl: 1, kunStrukturel: true }).klasse, "B");
  assert.equal(klassificérMutant({ ...ok, status: 0, ækvivalensbegrundelse: "rollekortet indeholder kun gyldige poster" }).klasse, "C");
  assert.equal(klassificérMutant({ ...ok, status: 0, ækvivalensbegrundelse: "  " }).klasse, "D");
  assert.equal(klassificérMutant({ ...ok, status: 0 }).klasse, "D");
  for (const [k, forventet] of [
    [{ ...ok, basisGrøn: false, status: 1, assertionFejl: 1 }, "basiskørslen er ikke grøn"],
    [{ ...ok, indlæst: false, status: 1, assertionFejl: 1 }, "kopien kan ikke indlæses"],
    [{ ...ok, status: null, signal: "SIGTERM" }, "afbrudt"],
    [{ ...ok, status: 1, assertionFejl: 1, output: "AFBRUDT: RESSOURCEGRÆNSE" }, "ressource"],
    [{ ...ok, status: 1, assertionFejl: 1, output: "kodehash_afviger: x" }, "kodehash"],
    [{ ...ok, status: 1, assertionFejl: 1, output: "SyntaxError: Unexpected token" }, "syntaks"],
    [{ ...ok, status: 1, assertionFejl: 1, output: "Error [ERR_MODULE_NOT_FOUND]" }, "modul"],
    [{ ...ok, status: 1, assertionFejl: 1, output: "failureType: 'testTimeoutFailure'" }, "timeout"],
    [{ ...ok, status: 1, andreFejl: 3 }, "uden assertion-fejl"],
    [{ ...ok, status: 1 }, "uden fejlede tests"],
  ]) {
    const r = klassificérMutant(k);
    assert.equal(r.klasse, "E", JSON.stringify(k));
    assert.match(r.grund, new RegExp(forventet));
  }
});
