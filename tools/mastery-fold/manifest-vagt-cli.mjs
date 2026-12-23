// Kommandolinje til manifestvagt 0.3.0 (D-399; reviewfund N-6). FEJLER LUKKET: exitkoden er 1 fra første linje og
// sættes først til vurderingens kode, når en vurdering er fuldført. Ingen hovedmodul-kontrol og ingen anden funktion:
// filen gør kun én ting, når den køres.
//
//   node <basis-kopi>/tools/mastery-fold/manifest-vagt-cli.mjs --repo <pr-checkout> --merge-commit <40 hex> --pr-nummer <n>
//
// Kontrollerer, at både denne fil og biblioteket er byte-identiske med basisens versioner (merge-committens første
// forælder). En PR kan derfor ikke få sin egen kopi af vagten til at dømme: workflowet henter begge filer fra basis, og
// en afvigelse er UGYLDIG ANVENDELSE (exit 2).
// Exitkoder: 0 UÆNDRET/GODKENDT/REGISTERÆNDRING · 1 KRÆVER EJERGODKENDELSE/INGEN BETROET BASIS/fejl · 2 ugyldig anvendelse.
process.exitCode = 1;
import { readFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { vurdér, rapport, EXIT, VAGT_VERSION, VAGTFILER, git, sha256 } from "./manifest-vagt.mjs";

const a = process.argv.slice(2);
const FLAG = ["--repo", "--merge-commit", "--pr-nummer"];
const arg = (f) => { const j = a.indexOf(f); return j >= 0 && j % 2 === 0 && a[j + 1] !== undefined && !a[j + 1].startsWith("--") ? a[j + 1] : null; };
const ugyldig = (t) => { process.stdout.write(`${VAGT_VERSION}: UGYLDIG ANVENDELSE – ${t}\n`); process.exitCode = 2; };
const repo = arg("--repo"), mc = arg("--merge-commit"), nrTekst = arg("--pr-nummer");
const nr = /^[1-9][0-9]{0,8}$/.test(nrTekst ?? "") ? Number(nrTekst) : NaN;
if (a.length !== 6 || FLAG.some((f) => a.filter((x) => x === f).length !== 1) || !repo || !mc || !/^[0-9a-f]{40}$/.test(mc) || !Number.isSafeInteger(nr)) {
  ugyldig("brug: --repo <mappe> --merge-commit <40 hex> --pr-nummer <n>");
} else {
  try {
    const basis = git(repo, ["rev-parse", "--verify", "--quiet", `${mc}^1`]).toString().trim();
    const her = dirname(fileURLToPath(import.meta.url));
    const fremmed = VAGTFILER.filter((sti) => {
      let b;
      try { b = git(repo, ["show", `${basis}:${sti}`]); } catch { return true; }
      return sha256(b) !== sha256(readFileSync(join(her, sti.split("/").at(-1))));
    });
    if (fremmed.length) ugyldig(`vagten skal køres fra basisens egen kopi; afviger fra basis ${basis}: ${fremmed.join(", ")}`);
    else {
      const v = vurdér({ repo, mergeCommit: mc, prNummer: nr });
      const linjer = rapport(v);
      process.stdout.write(linjer.join("\n") + "\n");
      // Backticks erstattes i opsummeringen, så PR-styret tekst ikke kan lukke kodeblokken (reviewfund M-c).
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Manifestvagt\n\n```\n" + linjer.map((l) => l.replace(/`/g, "\u02cb")).join("\n") + "\n```\n");
      process.exitCode = EXIT[v.status] ?? 1;
    }
  } catch (e) {
    // Ingen statuslinje: workflowet kræver statuslinjen, og exitkoden forbliver 1.
    process.stdout.write(`manifest-vagt FEJL (ingen vurdering): ${String(e?.message ?? e).split("\n")[0]}\n`);
    process.exitCode = 1;
  }
}
