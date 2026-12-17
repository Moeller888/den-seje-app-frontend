// Isoleret prototype for evidensudvælgelse (FASE 0.6, DEL 5-6). KUN SYNTETISK. Ikke forbundet med elevplatformen.
//
// vælgAktivitet(view) -> { type, kind, mode, sub, grund } eller { type: "stop", grund }.
// - Ren funktion. Ser KUN det, en server kan se: mestringsmotorens output, sessionens egne hændelser, opgavebankens
//   beholdning og niveaumotorens begrænsning. Den ser aldrig elevens latente tilstand (simulationens `known`).
// - Den vælger aktivitetens FORMÅL og opgavetype. Sværhedsgraden er niveaumotorens ansvar: `view.tilladt` er
//   niveaumotorens begrænsning som input (fx at anvendelsesopgaver ikke er tilladt endnu). Ingen konkurrerende niveaumotor.
// - Læring går forud for test: feedback gives altid straks (simulationen), efter en fejl kommer øvelse før nye tjek,
//   og efter to fejl i træk stopper tjek i målet for sessionen.
// - "Retention først" (DEL 6, hypotese): er et forsinket tjek forfaldent, er sessionens FØRSTE opgave i målet et
//   selvstændigt tjek på en stærk, ny opgave, før enhver genopfriskning. Derefter feedback og genopfriskning.

export const UDVÆLGER_VERSION = "evidens-udvaelger-0.1";

const KRITISKE = ["A", "B"]; // den syntetiske opgavebanks delmål (OBJECTIVE.critical_subgoals)

/**
 * @param {object} view
 * @param {object|null} view.r          mestringsmotorens seneste output (null før første svar)
 * @param {Array<{type:string, ok?:boolean, kind?:string}>} view.session  sessionens aktiviteter i målet indtil nu
 * @param {number} view.maxSvar        arbejdsbelastning: højst så mange besvarelser i målet pr. session
 * @param {{strong:boolean, mc:boolean, app:boolean}} view.tilladt  niveaumotorens begrænsning
 * @param {{strong:number, mc:number, app:number}} view.bank          ubrugte opgaver pr. type
 */
export function vælgAktivitet(view) {
  const r = view.r;
  const st = r?.state ?? "ikke_påvist";
  const due = r?.attributes?.nyt_tjek_anbefalet === true;
  const log = view.session;
  const svar = log.filter((x) => x.ok !== undefined);
  const sidste = svar.at(-1);
  if (svar.length >= view.maxSvar) return stop("arbejdsbelastning");
  if (svar.length >= 2 && !svar.at(-1).ok && !svar.at(-2).ok) {
    return sidste.type === "øvelse" ? stop("frustration: to fejl i træk") : øvelse("støtte efter to fejl");
  }
  if ((r?.flags ?? []).some((f) => f.startsWith("misopfattelse:"))) {
    return log.some((x) => x.type === "misopfattelse") ? stop("misopfattelse afklares næste gang") : { ...øvelse("afklaring af misopfattelse"), type: "misopfattelse" };
  }

  // Retention først: første opgave i målet, når et forsinket tjek eller en repetition er forfalden.
  if (svar.length === 0 && due && ["klaret_i_dag", "formodet_kendt", "mestret", "genopfrisk"].includes(st)) {
    return tjek(view, st === "mestret" || st === "genopfrisk" ? "review" : "check", "strong", null, "retentionstjek", "retentionstjek før genopfriskning");
  }
  if (st === "ikke_påvist" && !r && !log.some((x) => x.type === "introduktion")) return { type: "introduktion", grund: "intet forløb endnu" };

  if (st === "mestret") {
    if (sidste && !sidste.ok) return øvelse("genlæring efter fejl");
    if (!due && r.attributes.transfer_påvist === "nej" && view.tilladt.app && view.bank.app > 0 && !log.some((x) => x.type === "transfer")) {
      return { type: "transfer", kind: "app", mode: "application", sub: null, grund: "mestret uden transfer" };
    }
    return stop("intet behov for mere evidens nu");
  }
  if (st === "genopfrisk") {
    // Fejl ved repetition: genlæring nu, nyt selvstændigt tjek først ved næste session (ikke lige efter forklaringen).
    if (!log.some((x) => x.type === "øvelse")) return øvelse("genlæring efter fejlet repetition");
    return stop("nyt retentionstjek næste session");
  }
  if (st === "klaret_i_dag" || st === "formodet_kendt") {
    return stop(due ? "forsinket tjek taget; næste kræver ny pause" : "afventer forsinkelse");
  }
  // øver / ikke_påvist: byg basisevidens.
  if (sidste && !sidste.ok && sidste.type !== "øvelse") return øvelse("øvelse med feedback efter fejl");
  const tjekISession = log.filter((x) => x.type === "tjek").length;
  if (tjekISession >= 3) return stop("højst tre tjek pr. session");
  if (svar.length === 0 && log.some((x) => x.type === "introduktion")) return øvelse("øvelse efter introduktion");
  const dækket = new Set(r?.attributes?.dækkede_delmål ?? []);
  const mangler = KRITISKE.filter((s) => !dækket.has(s));
  const sidsteTjek = log.filter((x) => x.type === "tjek").at(-1);
  // Stærk først (lavt gætteloft); derefter skift mellem stærk og MC for variation i evidenstyper.
  const kind = !sidsteTjek || sidsteTjek.kind === "mc" || (r?.insufficiency ?? []).includes("kun_gættelige") ? "strong" : "mc";
  return tjek(view, "check", kind, mangler[0] ?? null, "tjek", mangler.length ? `evidens for manglende delmål ${mangler[0]}` : "basisevidens");
}

function stop(grund) { return { type: "stop", grund }; }
function øvelse(grund) { return { type: "øvelse", kind: "mc", mode: "practice", sub: null, grund }; }
function tjek(view, mode, ønsket, sub, type, grund) {
  let kind = ønsket;
  let note = "";
  if (kind === "strong" && !view.tilladt.strong) { kind = "mc"; note = " (niveaubegrænsning: MC i stedet)"; }
  if (view.bank[kind] <= 0) {
    const anden = kind === "strong" ? "mc" : "strong";
    if (view.bank[anden] > 0 && view.tilladt[anden]) { kind = anden; note += " (opgavebanken mangler varianter)"; }
    else return stop("opgavebanken mangler varianter");
  }
  return { type, kind, mode, sub, grund: grund + note };
}

/** Ruter til simulationen. `select` får kun serverens synsfelt. */
export const POLICY_ROUTERS = {
  P1_evidensrute: { select: vælgAktivitet, maxSvar: 4 },
};
