// Bevidst FORKERTE folde ("lokkefugle"). De er ikke et udkast til motoren. De bruges kun til at kontrollere,
// at testsuiten opdager kendte fejltyper, og at den ikke kan bestås af en triviel fold.
const shell = (p, over = {}) => ({
  state: "ikke_påvist", confidence: "ingen", flags: [],
  attributes: { retention_påvist_dage: null, transfer_påvist: "nej", dækkede_delmål: [] },
  counted_evidence: [], excluded: [], insufficiency: ["ingen_evidens"], transitions: [], next_due: null,
  params_version: p?.version ?? "?", ...over,
});
const list = (i) => (Array.isArray(i?.attempts) ? i.attempts.filter((x) => x && typeof x === "object") : []);
const done = (p, atts) => shell(p, { state: "mestret", confidence: "høj", insufficiency: [], counted_evidence: atts.map((x) => x.attempt_id) });

let tick = 0;
export const DECOYS = {
  tom: (i, p) => (i?.objective?.objective_id ? shell(p) : { error: "mangler_mål" }),
  altid_mestret: (i, p) => done(p, list(i)),
  altid_klaret: (i, p) => shell(p, { state: "klaret_i_dag", confidence: "lav", insufficiency: ["mangler_forsinkelse"] }),
  tæl_korrekte: (i, p) => {
    const ok = list(i).filter((x) => x.outcome === "correct");
    return ok.length >= 3 ? done(p, ok) : shell(p);
  },
  tre_i_træk: (i, p) => {
    const l = list(i).slice(-3);
    return l.length === 3 && l.every((x) => x.outcome === "correct") ? done(p, l) : shell(p);
  },
  procent_korrekte: (i, p) => {
    const l = list(i);
    const ok = l.filter((x) => x.outcome === "correct");
    return l.length > 0 && ok.length / l.length >= 0.8 ? done(p, ok) : shell(p, { state: l.length ? "øver" : "ikke_påvist" });
  },
  seneste_svar_styrer: (i, p) => {
    const x = list(i).at(-1);
    if (!x) return shell(p);
    return x.outcome === "correct" ? done(p, [x]) : shell(p, { state: "genopfrisk", confidence: "lav" });
  },
  niveau_er_mestring: (i, p) => ((i?.working_level ?? 0) > 5000 ? shell(p) : done(p, list(i))),
  fravær_er_glemsel: (i, p, now) => {
    const last = Math.max(0, ...list(i).map((x) => Date.parse(x.answered_at) || 0));
    return Date.parse(now) - last > 10 * 86_400_000 ? shell(p, { state: "genopfrisk" }) : done(p, list(i));
  },
  ikke_deterministisk: (i, p) => ((tick = (tick + 1) % 2) ? done(p, list(i)) : shell(p)),
  muterer_input: (i, p) => {
    i.attempts.push({});
    return shell(p);
  },
  kaster_på_null: (i, p) => {
    for (const x of i.attempts) if (x.outcome.length < 0) return shell(p);
    return done(p, list(i));
  },
};
