// FASE 0.9 DEL 8: D-277-siden af de fælles G6-kontraktcases. Lærligversets forventede udfald er optaget fra den uændrede
// evidence.ts på origin/main (sha256 i casefilen) med tools/mastery-fold/g6-sammenlign.mjs; dens kode importeres ikke her.
//   node --test tests/mastery/g6-faelles.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { d277Tæller } from "../../tools/mastery-fold/g6-sammenlign.mjs";

const FX = JSON.parse(readFileSync(new URL("./fixtures/g6-faelles-cases.json", import.meta.url), "utf8"));

test("G6a D-277-kæden giver det forventede udfald for hver fælles case", () => {
  for (const c of FX.cases) assert.equal(d277Tæller(c.observation), c.forventet.d277_gyldig_evidens, `${c.id}: ${c.beskrivelse}`);
});

test("G6b uenighederne er præcis de kendte og dokumenterede (en ny uenighed eller en løst konflikt skal opdages)", () => {
  const uenige = FX.cases.filter((c) => c.forventet.d277_gyldig_evidens !== c.forventet.laerligverse_main_eligible).map((c) => c.id);
  assert.deepEqual(uenige, FX.kendte_uenigheder.map((u) => u.id));
  for (const id of uenige) assert.ok(FX.cases.find((c) => c.id === id).laerligverse_grunde.some((g) => /introduktion/.test(g)), `${id}: kun introduktionskonflikten er kendt`);
});

test("G6c enighed om alt andet: øvelse, hjælp, quiz_v1, ukendt mode/hjælp, testadapter, lærerbedømt, K5 og manglende dom", () => {
  for (const id of ["G6-03", "G6-04", "G6-05", "G6-06", "G6-07", "G6-08", "G6-09", "G6-10", "G6-11", "G6-14"]) {
    const c = FX.cases.find((x) => x.id === id);
    assert.equal(c.forventet.d277_gyldig_evidens, false, id);
    assert.equal(c.forventet.laerligverse_main_eligible, false, id);
  }
});
