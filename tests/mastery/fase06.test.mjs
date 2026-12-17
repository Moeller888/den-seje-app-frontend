// FASE 0.6: regressionstests for motor 0.3.0's nye parametre (cases-fase06.mjs). Samme regel som mastery-spec.test.mjs: uden MASTERY_FOLD_MODULE
// står hvert tilfælde som TODO ("afventer implementering"), og TODO er ikke bestået.
//   MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs node --test tests/mastery/*.test.mjs
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { caseList } from "./support/cases-fase06.mjs";

const modulePath = process.env.MASTERY_FOLD_MODULE;
let fold = null;
if (modulePath) {
  fold = (await import(pathToFileURL(resolve(modulePath)).href)).foldMastery;
  if (typeof fold !== "function") throw new Error(`${modulePath} eksporterer ikke funktionen foldMastery`);
}

for (const c of caseList) {
  const name = `${c.id} [${c.crit.join(",")}] (${c.basis}) ${c.title}`;
  if (!fold) test(name, { todo: "AFVENTER IMPLEMENTERING: mestringsfolden findes ikke" });
  else if (c.basis === "åben") test(name, { todo: "AFVENTER EJERBESLUTNING" }, () => c.fn(fold));
  else test(name, () => c.fn(fold));
}
