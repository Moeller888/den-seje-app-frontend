// FASE 0.6: regressionstests for motor 0.3.0's nye parametre (cases-fase06.mjs). Samme regel som mastery-spec.test.mjs: uden MASTERY_FOLD_MODULE
// står hvert tilfælde som TODO ("afventer implementering"), og TODO er ikke bestået.
//   MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs node --test tests/mastery/*.test.mjs
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { caseList } from "./support/cases-fase06.mjs";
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

for (const c of caseList) {
  const name = `${c.id} [${c.crit.join(",")}] (${c.basis}) ${c.title}`;
  if (!fold) test(name, { todo: "AFVENTER IMPLEMENTERING: mestringsfolden findes ikke" });
  else if (c.basis === "åben") test(name, { todo: "AFVENTER EJERBESLUTNING" }, () => c.fn(fold));
  else {
    const fv = forventningFor(motorversion, c.id);
    test(name, () => (fv ? kørMedForventning(c, fold, fv) : c.fn(fold)));
  }
}
