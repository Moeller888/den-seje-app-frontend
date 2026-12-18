// Mestringsspecifikationens testsuite (D-277, FASE 0.3 E23). Kør:  node --test tests/mastery/*.test.mjs
//
// FOLDEN FINDES IKKE ENDNU. Uden MASTERY_FOLD_MODULE står hvert testtilfælde som TODO ("afventer implementering").
// TODO er ikke bestået. Mappen ligger uden for tests/unit og indgår derfor ikke i CI.
//   MASTERY_FOLD_MODULE=<sti til modul, der eksporterer foldMastery>   kører tilfældene for alvor
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cases } from "./support/cases.mjs";
// CI-leverancen: versionsspecifikke forventninger for pilotmotoren 0.5.0 (F02). Den historiske motor 0.3.0 berøres ikke.
import { forventningFor, kørMedForventning } from "./support/pilot-forventninger.mjs";

const modulePath = process.env.MASTERY_FOLD_MODULE;
let fold = null;
let motorversion = null;
if (modulePath) {
  const modul = await import(pathToFileURL(resolve(modulePath)).href);
  fold = modul.foldMastery;
  motorversion = modul.ENGINE_VERSION ?? null;
  if (typeof fold !== "function") throw new Error(`${modulePath} eksporterer ikke funktionen foldMastery`);
}

for (const c of cases) {
  const name = `${c.id} [${c.crit.join(",")}] (${c.basis}) ${c.title}`;
  if (!fold) test(name, { todo: "AFVENTER IMPLEMENTERING: mestringsfolden findes ikke" });
  else if (c.basis === "åben") test(name, { todo: "AFVENTER EJERBESLUTNING" }, () => c.fn(fold));
  else {
    const fv = forventningFor(motorversion, c.id);
    test(name, () => (fv ? kørMedForventning(c, fold, fv) : c.fn(fold)));
  }
}
