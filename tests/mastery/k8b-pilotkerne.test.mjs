// K8b: regressionstests for den isolerede pilotprofil (F19) og den ene lokale pilotvej med håndhævet anvendelsesgrænse
// for blokerende mangler. KUN SYNTETISK. Forventningerne er begrundet uafhængigt af implementeringen:
// - Pilotprofilen er A_pilot: samme EFFEKTIVE parametre (inklusive motorens implicitte standardværdier) og samme
//   motorresultat på alle eksisterende testtilfælde, der bruger A_pilot.
// - En vurdering med en blokerende mangel må ikke kunne bruges som fagligt grundlag; den må heller ikke kunne læses som
//   godkendt via `autoritativ` eller `state` alene. Manglende gyldig evidens er ikke manglende kompetence.
// - De diagnostiske demonstrationer (K8a-F13-4 m.fl.: et manipuleret katalog ændrer motorens resultat i læsemodellen)
//   bevares uændret; her dokumenteres, at pilotvejen afviser anvendelsen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldMastery, readParams } from "../../tools/mastery-fold/fold.mjs";
import { læs, sha, kanonisk, BLOKERENDE_MANGLER, KODE, KODE_AFHÆNGIGHEDER, LAESEMODEL_VERSION } from "../../tools/mastery-fold/laesemodel.mjs";
import { tilLæsemodelKatalog, fastfrysKobling, L2_VERSION, STEPS } from "../../tools/mastery-fold/l2-katalog.mjs";
import { TIDSKONTRAKT_VERSION, MOTORER } from "../../tools/mastery-fold/fold-tidskontrakt.mjs";
import { PILOTPROFIL, PILOTPROFIL_VERSION, PARAMETRE, PARAMETER_SHA256, EKSPERIMENTELLE_NEUTRALE } from "../../tools/mastery-fold/pilotprofil-0.1.0.mjs";
import { vurdérPilot, klassificérMangler, INFORMATIONSMANGLER, PILOT_BLOKERINGER, PILOTKERNE_VERSION, PILOT_KODE, PILOTMOTOR } from "../../tools/mastery-fold/pilotkerne.mjs";
import { at, PILOT } from "./support/contract.mjs";
import { cases } from "./support/cases.mjs";
import { extraCases } from "./support/cases-fase04.mjs";
import { caseList as cases05 } from "./support/cases-fase05.mjs";
import { caseList as cases06 } from "./support/cases-fase06.mjs";

const MAPPE = new URL("../../tools/mastery-fold/", import.meta.url);
const kildetekst = (fil) => readFileSync(new URL(fil, MAPPE), "utf8");
const importer = (fil) => [...kildetekst(fil).matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
const HEX = /^[0-9a-f]{64}$/;

// L2-forløb (samme konstruktion som i K8a-regression): et serverforløb på demonstrationskataloget.
const DEMO = JSON.parse(readFileSync(new URL("l2-demo/kildekritik_ophav.json", MAPPE), "utf8"));
const KM = "kildekritik_ophav";
function l2Forløb(k, svar) {
  const svarlog = [], instanser = {}, runder = {};
  for (const [i, [q, dag, ok = true]] of svar.entries()) {
    const ov = k.opgaver.find((o) => o.question_id === q).versioner[0];
    const t = at(dag, 1 + i * 0.01);
    const snap = fastfrysKobling(k, q, ov.sha, t);
    const inst = `inst-${i}`;
    const mode = STEPS[ov.learning_step];
    instanser[inst] = { question_id: q, student_id: "e1" };
    runder[`${inst}#1`] = { student_id: "e1", presented_at: t, served_mode: mode, served_content_sha256: ov.sha, objective_ids: snap.objective_ids, objective_mapping_version: snap.objective_mapping_version, hjælp_registrering: "l3_log" };
    svarlog.push({ id: `a${i}`, source: "server", student_id: "e1", question_instance_id: inst, attempt_no: 1, submission_id: `s${i}`, grading: "auto", was_correct: ok,
      answered_at: t, created_at: t, mode, hints_used: 0, objective_ids: snap.objective_ids, objective_mapping_version: snap.objective_mapping_version, question_content_sha256: ov.sha });
  }
  return { tilstand: "serverautoritativ", svarlog, instanser, runder, hintlog: [], eksponeringer: [] };
}
const l2Kat = (k = DEMO, opt = {}) => tilLæsemodelKatalog(k, KM, 1, opt).katalog;
const NU = at(30, 0);
// S1: mestret. S2: mestret, derefter et forkert, selvstændigt repetitionstjek dag 12 (dokumenteret: genopfrisk).
const S1 = [["id_a1", 0], ["va_a1", 0], ["be_a1", 0], ["be_b1", 1, false], ["re_1", 2], ["re_2", 9], ["re_3", 10]];
const S2 = [["id_a1", 0], ["va_a1", 0], ["be_a1", 0], ["re_1", 2], ["re_2", 9], ["be_b1", 12, false]];
const sidsteRunde = (k) => `${k.svarlog.at(-1).question_instance_id}#1`;
const udenRegistrering = (k, rd = sidsteRunde(k)) => ({ ...k, runder: { ...k.runder, [rd]: (({ hjælp_registrering, ...x }) => x)(k.runder[rd]) } });
const v1 = (ud) => { assert.equal(ud.vurderinger.length, 1); return ud.vurderinger[0]; };
const koder = (bs) => bs.map((b) => b.kode);
const trækTilbage = (k, q, tilbagetrækning) => { const v = k.opgaver.find((o) => o.question_id === q).versioner[0]; v.status = "tilbagetrukket"; v.tilbagetrækning = tilbagetrækning; return k; };
/** Søger rekursivt efter en nøgle (fx "state" eller "autoritativ") i et output. */
const harNøgle = (v, n) => (Array.isArray(v) ? v.some((x) => harNøgle(x, n)) : v && typeof v === "object" ? Object.keys(v).some((k) => k === n || harNøgle(v[k], n)) : false);

// =================================================================================================== F19: pilotprofilen
test("K8b-P-1 pilotprofilen har præcis A_pilots effektive parametre, inklusive motorens implicitte standardværdier", () => {
  assert.equal(PILOTPROFIL_VERSION, "pilotprofil-0.1.0");
  // Hver eksplicit A_pilot-værdi er uændret ...
  for (const [k, v] of Object.entries(PILOT)) assert.deepEqual(PARAMETRE[k], v, k);
  // ... og den fulde effektive profil (efter motorens readParams) er identisk. Profilen er et fikspunkt: alt er eksplicit.
  assert.equal(kanonisk(readParams(PARAMETRE)), kanonisk(readParams(PILOT)));
  assert.equal(kanonisk(readParams(PARAMETRE)), kanonisk(PARAMETRE));
  const ekstra = Object.keys(PARAMETRE).filter((k) => !(k in PILOT)).sort();
  assert.deepEqual(ekstra, Object.keys(EKSPERIMENTELLE_NEUTRALE).sort(), "kun motorens standardværdier er tilføjet");
  for (const [k, v] of Object.entries(EKSPERIMENTELLE_NEUTRALE)) assert.deepEqual(PARAMETRE[k], v, `${k} er ikke aktiveret`);
  // Reproducerbar parameterhash, fastlåst her og lig læsemodellens parametre_sha256 for profilen.
  assert.equal(PARAMETER_SHA256, "06c9b44b41c8cf1edaa3be4c17bcd3d1b706b650298ad73fa615ff8b2908ae32");
  assert.equal(sha(PARAMETRE), PARAMETER_SHA256);
  assert.equal(PILOTPROFIL.parameter_sha256, PARAMETER_SHA256);
});

test("K8b-P-2 funktionel overensstemmelse: motoren giver identisk resultat med pilotprofilen og A_pilot på alle eksisterende tilfælde", () => {
  let sammenlignet = 0;
  const afvigelser = [];
  const f = (inp, params, now) => {
    const r = foldMastery(inp, params, now);
    if (params === PILOT) {
      sammenlignet++;
      const p = foldMastery(inp, PARAMETRE, now);
      if (kanonisk(p) !== kanonisk(r)) afvigelser.push(now);
    }
    return r;
  };
  for (const c of [...cases, ...extraCases, ...cases05, ...cases06]) {
    try { c.fn(f); } catch (e) { if (c.basis !== "åben") throw e; } // åbne tilfælde (S11b) er TODO; sammenligningen sker før deres påstand
  }
  assert.deepEqual(afvigelser, []);
  assert.ok(sammenlignet > 500, `antal sammenlignede motorkald: ${sammenlignet}`);
  // Også gennem læsemodellen: kun parameterhashen (og de hashes, der omfatter den) afviger.
  const kilde = { ...l2Forløb(DEMO, S1), katalog: l2Kat() };
  const uden = (ud) => JSON.parse(JSON.stringify(ud, (k, v) => (["parametre_sha256", "grundlag_sha256", "resultat_sha256"].includes(k) ? undefined : v)));
  const a = læs(kilde, PILOT, NU), p = læs(kilde, PARAMETRE, NU);
  assert.deepEqual(uden(p), uden(a));
  assert.equal(p.parametre_sha256, PARAMETER_SHA256);
});

test("K8b-P-3 pilotprofilen er uafhængig af testkode og historiske simulationskonfigurationer", () => {
  assert.deepEqual(importer("pilotprofil-0.1.0.mjs"), ["node:crypto"]);
  const tekst = kildetekst("pilotprofil-0.1.0.mjs");
  assert.ok(!/\bimport\s*\(/.test(tekst), "ingen dynamisk import");
  assert.ok(!/tests\/|configs-fase|sim-model|cases/.test(tekst.split("\n").filter((l) => /^\s*import\b/.test(l)).join("\n")));
});

test("K8b-P-4 pilotprofilen kan ikke ændres utilsigtet: dybt frossen, og en ændret fil indlæses ikke", async () => {
  assert.ok(Object.isFrozen(PILOTPROFIL) && Object.isFrozen(PARAMETRE) && Object.isFrozen(PARAMETRE.P_REVIEW_INTERVALS));
  assert.throws(() => { PARAMETRE.P_DELAY = 1; }, TypeError);
  assert.throws(() => { PARAMETRE.P_REVIEW_INTERVALS.push(1); }, TypeError);
  assert.throws(() => { PARAMETRE.P_RETENTION_STRICT = true; }, TypeError);
  const indlæs = (tekst) => import(`data:text/javascript;base64,${Buffer.from(tekst).toString("base64")}`);
  const orig = kildetekst("pilotprofil-0.1.0.mjs");
  assert.ok((await indlæs(orig)).PARAMETER_SHA256 === PARAMETER_SHA256, "kontrol: den uændrede fil indlæses");
  // En ændret tærskel uden ny hash: afvises ved indlæsning.
  await assert.rejects(indlæs(orig.replace("P_MIN_DISTINCT_ITEMS: 2,", "P_MIN_DISTINCT_ITEMS: 1,")), /parameterhashen afviger/);
  // En aktiveret eksperimentel parameter, selv med en tilpasset hash: afvises.
  const eksp = { ...structuredClone(PARAMETRE), P_RETENTION_STRICT: true };
  const ændret = orig.replace("P_RETENTION_STRICT: false,\n  P_DELAYED_QUALITY", "P_RETENTION_STRICT: true,\n  P_DELAYED_QUALITY").replace(PARAMETER_SHA256, sha(eksp));
  assert.notEqual(ændret, orig);
  await assert.rejects(indlæs(ændret), /eksperimentel parameter P_RETENTION_STRICT er aktiv/);
});

// =================================================================================================== Pilotvejen
test("K8b-V-1 pilotkernens importgraf: kun de godkendte komponenter, motoren kun gennem tidskontrakten, ingen testkode", () => {
  const set = new Set(), kø = ["pilotkerne.mjs"], kanter = [], eksterne = new Set();
  while (kø.length) {
    const f = kø.shift();
    if (set.has(f)) continue;
    set.add(f);
    assert.ok(!/\bimport\s*\(/.test(kildetekst(f)), `${f}: ingen dynamisk import`);
    for (const i of importer(f)) {
      if (i.startsWith("./")) { kanter.push(`${f}->${i.slice(2)}`); kø.push(i.slice(2)); } else eksterne.add(i);
    }
  }
  // K8c: tidskontrakten registrerer også motoren 0.4.0 (pilotvejens motor); begge motorer nås kun gennem tidskontrakten.
  // F10: + motoren 0.5.0 (pilotvejens motor), kun gennem tidskontrakten.
  assert.deepEqual([...set].sort(), ["fold-0.4.0.mjs", "fold-0.5.0.mjs", "fold-tidskontrakt.mjs", "fold.mjs", "l2-katalog.mjs", "laesemodel.mjs", "pilotkerne.mjs", "pilotprofil-0.1.0.mjs"]);
  assert.deepEqual(kanter.filter((k) => k.endsWith("->fold.mjs")), ["fold-tidskontrakt.mjs->fold.mjs"], "motoren nås kun gennem tidskontrakten");
  assert.deepEqual(kanter.filter((k) => k.endsWith("->fold-0.4.0.mjs")), ["fold-tidskontrakt.mjs->fold-0.4.0.mjs"], "motoren 0.4.0 nås kun gennem tidskontrakten");
  assert.deepEqual(kanter.filter((k) => k.endsWith("->fold-0.5.0.mjs")), ["fold-tidskontrakt.mjs->fold-0.5.0.mjs"], "motoren 0.5.0 nås kun gennem tidskontrakten");
  assert.deepEqual([...eksterne].sort(), ["node:crypto", "node:fs"], "ingen sti uden for værktøjsmappen (ingen tests/, ingen historiske konfigurationer)");
  // Pilotvejen tager hverken parametre eller tilstand fra kalderen.
  assert.equal(vurdérPilot.length, 2);
});

test("K8b-V-2 gyldigt lokalt evidensgrundlag giver en anvendelig vurdering med fuld sporbarhed; A, B, C og D er adskilte", () => {
  const kilde = { ...l2Forløb(DEMO, S1), katalog: l2Kat() };
  const ud = vurdérPilot(kilde, NU);
  assert.equal(ud.pilotkerne, PILOTKERNE_VERSION);
  assert.equal(ud.motor_kørt, true);
  const v = v1(ud);
  assert.equal(v.anvendelig, true); // B
  assert.equal(v.faglig_tilstand.state, "mestret"); // A
  assert.equal(ud.proveniens.serververificeret, false); // C: lokal validering er ikke serverproveniens
  assert.equal(ud.empirisk_valideret, false); // D: E8 er ikke godkendt
  assert.equal(harNøgle(ud, "autoritativ"), false, "pilotoutputtet har intet autoritativ-felt, der kan forveksles med godkendelse");
  // Ukendt eksponeringshistorik står som ukendt og som begrænsning (dokumenterer ikke retention uden genopfriskning).
  assert.deepEqual(v.informationsmangler.map((x) => x.kode), ["eksponeringshistorik_ukendt"]);
  assert.match(v.informationsmangler[0].forklaring, /retention uden genopfriskning/);
  // Sporbarhed (DEL 7): versioner og kodehashes for alle komponenter, katalog, profil, grundlag og tidspunkt.
  const s = v.spor;
  assert.deepEqual([s.motor.version, s.læsemodel.version, s.tidskontrakt.version, s.l2.version, s.pilotprofil.version, s.pilotkerne.version],
    [PILOTMOTOR, LAESEMODEL_VERSION, TIDSKONTRAKT_VERSION, L2_VERSION, PILOTPROFIL_VERSION, PILOTKERNE_VERSION]);
  // K8c: pilotvejen kører motoren 0.4.0; versionen og kodehashen er den kørte motors (ikke standardmotorens).
  assert.equal(PILOTMOTOR, "mastery-fold-0.5.0"); // F10: pilotkerne-0.3.0 er bundet til 0.5.0
  assert.equal(v.faglig_tilstand.engine_version, PILOTMOTOR);
  assert.equal(s.motor.kode_sha256, MOTORER[PILOTMOTOR].kode_sha256);
  assert.notEqual(s.motor.kode_sha256, KODE.motor_kode_sha256);
  assert.equal(s.læsemodel.kode_sha256, KODE.læsemodel_kode_sha256);
  assert.equal(s.tidskontrakt.kode_sha256, KODE_AFHÆNGIGHEDER.tidskontrakt_kode_sha256);
  assert.equal(s.l2.kode_sha256, KODE_AFHÆNGIGHEDER.l2_kode_sha256);
  assert.equal(s.pilotprofil.kode_sha256, PILOT_KODE.pilotprofil_kode_sha256);
  assert.equal(s.pilotkerne.kode_sha256, PILOT_KODE.pilotkerne_kode_sha256);
  for (const h of [s.motor.kode_sha256, s.læsemodel.kode_sha256, s.tidskontrakt.kode_sha256, s.l2.kode_sha256, s.pilotprofil.kode_sha256, s.pilotkerne.kode_sha256,
    s.katalog.katalog_sha256, s.læsemodel_grundlag_sha256, s.input_sha256, v.pilot_grundlag_sha256]) assert.match(h, HEX);
  assert.equal(s.pilotprofil.parameter_sha256, PARAMETER_SHA256);
  assert.equal(s.katalog.l2_version, L2_VERSION);
  assert.equal(s.katalog.mål_version, 1);
  assert.deepEqual(s.katalog.arv, { 1: { mål_version: 1, arv: "fuld" } });
  assert.equal(s.vurderingstidspunkt, NU);
  assert.equal(v.pilot_grundlag_sha256, sha(s));
  // Deterministisk og uforanderlig.
  assert.deepEqual(vurdérPilot({ ...l2Forløb(DEMO, S1), katalog: l2Kat() }, NU), ud);
  assert.ok(Object.isFrozen(v.faglig_tilstand));
});

test("K8b-V-3 uverificeret katalog: ingen anvendelig vurdering, og motoren og svarloggen nås aldrig", () => {
  const forløb = l2Forløb(DEMO, S1);
  const ægte = l2Kat();
  const ændret = l2Kat(); ændret.koblingsversioner[0].poster.forEach((p) => { p.guess_ceiling_partial = 1; });
  const manipuleret = structuredClone(ægte); manipuleret.koblingsversioner[0].poster.find((p) => p.question_id === "be_b1").item_valid = false;
  const tilfælde = {
    kopi: structuredClone(ægte), json_kopi: JSON.parse(JSON.stringify(ægte)), ændret_efter_indgangen: ændret, manipuleret_kopi: manipuleret,
    intet_katalog: undefined, tomt: {}, ugyldigt_l2: tilLæsemodelKatalog(trækTilbage(structuredClone(DEMO), "be_b1", { årsag: "SYNTETISK" }), KM, 1).katalog,
  };
  for (const [navn, katalog] of Object.entries(tilfælde)) {
    let læst = 0;
    const kilde = { ...forløb, katalog };
    const { svarlog } = kilde;
    Object.defineProperty(kilde, "svarlog", { enumerable: true, get: () => { læst++; return svarlog; } });
    const ud = vurdérPilot(kilde, NU);
    assert.equal(ud.motor_kørt, false, navn);
    assert.equal(læst, 0, `${navn}: svarloggen læses ikke før katalogkontrollen`);
    assert.deepEqual(ud.vurderinger, [], navn);
    assert.deepEqual(koder(ud.blokeringer), ["katalog_uverificeret"], navn);
    assert.equal(ud.katalog.verificeret, false, navn);
    assert.equal(harNøgle(ud, "state"), false, `${navn}: ingen faglig tilstand`);
  }
  // Diagnostisk demonstration bevares: i udviklingstilstand ændrer det manipulerede katalog motorens resultat.
  const dev = (k) => læs({ ...forløb, tilstand: "udvikling", katalog: k }, PARAMETRE, NU).resultater[0];
  assert.notDeepEqual(dev(manipuleret).resultat, dev(ægte).resultat, "kontrol: kataloget ville have ændret vurderingen");
  assert.equal(dev(manipuleret).autoritativ, false);
});

test("K8b-V-4 et katalog fra et uforeneligt grundlagstidspunkt afvises; et foreneligt grundlag virker", () => {
  const k = trækTilbage(structuredClone(DEMO), "be_b1", { årsag: "SYNTETISK", at: at(15, 0) });
  const kilde = l2Forløb(DEMO, S1); // alle svar senest dag 10
  const ud = vurdérPilot({ ...kilde, katalog: l2Kat(k) }, at(14, 0)); // aktuelt grundlag (dag 15 kendt) brugt dag 14
  assert.equal(ud.motor_kørt, false);
  assert.deepEqual(ud.katalog, { verificeret: false, grund: "grundlag_uforeneligt" });
  assert.deepEqual(koder(ud.blokeringer), ["katalog_uverificeret"]);
  for (const [opt, nu] of [[{ grundlag_at: at(14, 0) }, at(14, 0)], [{}, at(30, 0)]]) {
    const ok = vurdérPilot({ ...kilde, katalog: l2Kat(k, opt) }, nu);
    assert.equal(v1(ok).anvendelig, true, JSON.stringify(opt));
  }
});

test("K8b-V-5 ukendt eller modstridende negativ evidens kan ikke give en anvendelig, kunstigt forbedret vurdering", () => {
  const kilde = { ...l2Forløb(DEMO, S2), katalog: l2Kat() };
  const rd = sidsteRunde(kilde);
  const A = kilde;
  const B = udenRegistrering(kilde);
  const C = { ...kilde, hintlog: [{ student_id: "e1", question_instance_id: rd.split("#")[0], round: 1, hint_level: 2 }] };
  const { hintlog, ...D } = kilde;
  const a = v1(vurdérPilot(A, NU));
  assert.equal(a.anvendelig, true);
  assert.equal(a.faglig_tilstand.state, "genopfrisk", "forudsætning: den dokumenterede negative observation tæller");
  // Tidligere anvendelig vurdering (dag 11, før det forkerte svar) som historik.
  const tidligere = vurdérPilot(A, at(11, 0));
  assert.equal(v1(tidligere).faglig_tilstand.state, "mestret");
  for (const [navn, k, kontrol] of [["B ukendt dækning", B, "mestret"], ["C modstrid", C, "mestret"], ["D uden hint-log", D, "øver"]]) {
    // Kontrol: uden håndhævelsen er læsemodellens resultat i B og C forbedret (mestret i stedet for genopfrisk). I D er al
    // hjælp ukendt, så også den positive evidens falder bort (øver); vurderingen er stadig ikke anvendelig.
    assert.equal(læs(k, PARAMETRE, NU).resultater[0].resultat.state, kontrol, `${navn}: kontrol`);
    const v = v1(vurdérPilot(k, NU, { tidligere }));
    assert.equal(v.anvendelig, false, navn);
    assert.ok(koder(v.blokeringer).includes("negativ_evidens_hjælp_ukendt"), navn);
    assert.equal(v.faglig_tilstand, null, navn);
    assert.equal(v.progression, "uændret", navn);
    // Den tidligere gyldige vurdering bevares som historik og fremstilles ikke som aktuel.
    assert.deepEqual(v.historik, { aktuel: false, vurderingstidspunkt: at(11, 0), pilot_grundlag_sha256: v1(tidligere).pilot_grundlag_sha256, faglig_tilstand: v1(tidligere).faglig_tilstand }, navn);
  }
  // Et korrekt svar med ukendt hjælp fjerner kun positiv evidens (konservativt) og blokerer ikke.
  const s1 = { ...l2Forløb(DEMO, S1), katalog: l2Kat() };
  const ok = v1(vurdérPilot(udenRegistrering(s1), NU));
  assert.equal(ok.anvendelig, true);
  assert.ok(ok.informationsmangler.some((x) => x.kode === "hjælp_dækning_ukendt"));
  assert.notEqual(ok.faglig_tilstand.state, "mestret", "den ukendte, korrekte række tæller ikke som evidens");
});

test("K8b-V-6 en blokerende mangel kan ikke ignoreres ved alene at læse autoritativ eller state", () => {
  const B = udenRegistrering({ ...l2Forløb(DEMO, S2), katalog: l2Kat() });
  // Kontrol: læsemodellen alene siger autoritativ og mestret, og manglen skal læses separat.
  const r = læs(B, PARAMETRE, NU).resultater[0];
  assert.equal(r.autoritativ, true);
  assert.equal(r.resultat.state, "mestret");
  assert.ok(r.mangler.includes("negativ_evidens_hjælp_ukendt"));
  // Pilotvejen: hverken autoritativ eller en aktuel state findes på den blokerede vurdering.
  const ud = vurdérPilot(B, NU);
  const v = v1(ud);
  assert.equal(v.state, undefined);
  assert.equal(v.autoritativ, undefined);
  assert.equal(v.faglig_tilstand?.state, undefined);
  assert.equal(harNøgle(ud, "autoritativ"), false);
  assert.equal(harNøgle(v, "state"), false, "uden historik indeholder den blokerede vurdering ingen tilstand");
  assert.equal(v.anvendelig, false);
});

test("K8b-V-7 manglende gyldig evidens giver ingen faglig tilstand (ikke ikke_påvist som anvendelig vurdering)", () => {
  const kilde = { ...l2Forløb(DEMO, S1), katalog: l2Kat() };
  // Alle rækker peger på en indholdsversion, koblingen ikke kender (kobling_mangler): ingen gyldig evidens for målet.
  const x = "f".repeat(64);
  const k = { ...kilde, svarlog: kilde.svarlog.map((r) => ({ ...r, question_content_sha256: x })), runder: Object.fromEntries(Object.entries(kilde.runder).map(([n, rd]) => [n, { ...rd, served_content_sha256: x }])) };
  assert.equal(læs(k, PARAMETRE, NU).resultater[0].resultat.state, "ikke_påvist", "kontrol: læsemodellen giver ikke_påvist");
  const v = v1(vurdérPilot(k, NU));
  assert.equal(v.anvendelig, false);
  assert.deepEqual(koder(v.blokeringer), ["ingen_gyldig_evidens"]);
  assert.equal(v.faglig_tilstand, null);
  assert.ok(v.sporbarhed.afvist_af_læsemodellen.every((a) => a.kode === "kobling_mangler"));
});

test("K8b-V-8 klassifikation: kun kendte informationsmangler er ikke-blokerende; ukendte koder blokerer (fail-closed)", () => {
  assert.deepEqual(Object.keys(INFORMATIONSMANGLER).sort(), ["afledt_kobling_kun_påvisning", "eksponeringshistorik_ukendt", "hjælp_dækning_ukendt", "hjælp_ikke_krydstjekket", "hjælp_ikke_observeret_quiz_v1", "hjælp_ukendt"]);
  for (const k of Object.keys(BLOKERENDE_MANGLER)) assert.ok(!(k in INFORMATIONSMANGLER) && k in PILOT_BLOKERINGER, k);
  const c = klassificérMangler(["eksponeringshistorik_ukendt", "negativ_evidens_hjælp_ukendt", "katalog_uverificeret", "ny_alvorlig_kode", "mode_ukendt", "hjælp_ukendt", "ny_alvorlig_kode"]);
  assert.deepEqual(c.information.map((x) => x.kode), ["eksponeringshistorik_ukendt", "hjælp_ukendt"]);
  assert.deepEqual(c.blokerende.map((x) => [x.kode, x.klasse]), [["katalog_uverificeret", "blokerende_mangel"], ["mode_ukendt", "uklassificeret_mangel"],
    ["negativ_evidens_hjælp_ukendt", "blokerende_mangel"], ["ny_alvorlig_kode", "uklassificeret_mangel"]]);
  assert.deepEqual(klassificérMangler(undefined), { blokerende: [], information: [] });
  assert.deepEqual(klassificérMangler([]), { blokerende: [], information: [] });
  // Informationsmangler alene blokerer ikke.
  assert.deepEqual(klassificérMangler(Object.keys(INFORMATIONSMANGLER)).blokerende, []);
});

test("K8b-V-9 kombinationer af flere samtidige mangler", () => {
  // 1. Uverificeret katalog + ukendt negativ evidens + eksponering: katalogkontrollen blokerer før motoren.
  const s2 = l2Forløb(DEMO, S2);
  const kombi = udenRegistrering({ ...s2, katalog: structuredClone(l2Kat()), eksponeringer: [{ student_id: "e1", objective_id: KM, at: at(11, 0), source: "server" }] });
  const u1 = vurdérPilot(kombi, NU);
  assert.equal(u1.motor_kørt, false);
  assert.deepEqual(koder(u1.blokeringer), ["katalog_uverificeret"]);
  // 2. Verificeret katalog + ukendt negativ evidens + eksponering + ingen hint-log: blokeret; informationsmanglerne står.
  const { hintlog, ...udenLog } = { ...s2, katalog: l2Kat(), eksponeringer: [{ student_id: "e1", objective_id: KM, at: at(11, 0), source: "server" }] };
  const u2 = vurdérPilot(udenLog, NU);
  const v = v1(u2);
  assert.equal(v.anvendelig, false);
  assert.deepEqual(koder(v.blokeringer), ["negativ_evidens_hjælp_ukendt"]);
  assert.deepEqual(v.informationsmangler.map((x) => x.kode).sort(), ["eksponeringshistorik_ukendt", "hjælp_dækning_ukendt", "hjælp_ikke_krydstjekket", "hjælp_ukendt"]);
  assert.equal(u2.afvisninger.afviste_eksponeringer.length, 1);
  // 3. Flere elever: én blokeret, én anvendelig; blokeringen smitter ikke, og den anvendelige ændres ikke.
  const e2 = l2Forløb(DEMO, S1);
  const omdøb = (k, e) => ({
    svarlog: k.svarlog.map((r) => ({ ...r, id: `${e}-${r.id}`, student_id: e, submission_id: `${e}-${r.submission_id}`, question_instance_id: `${e}-${r.question_instance_id}` })),
    instanser: Object.fromEntries(Object.entries(k.instanser).map(([n, i]) => [`${e}-${n}`, { ...i, student_id: e }])),
    runder: Object.fromEntries(Object.entries(k.runder).map(([n, r]) => [`${e}-${n}`, { ...r, student_id: e }])),
  });
  const b = udenRegistrering(s2), c2 = omdøb(e2, "e2");
  const begge = { ...s2, svarlog: [...b.svarlog, ...c2.svarlog], instanser: { ...b.instanser, ...c2.instanser }, runder: { ...b.runder, ...c2.runder }, katalog: l2Kat() };
  const u3 = vurdérPilot(begge, NU);
  assert.deepEqual(u3.vurderinger.map((x) => [x.elev, x.anvendelig]), [["e1", false], ["e2", true]]);
  assert.equal(u3.vurderinger[1].faglig_tilstand.state, "mestret");
});

test("K8b-V-10 udviklingstilstanden demonstrerer fortsat syntetiske scenarier, men er ikke pilotvejen", () => {
  const kilde = { ...l2Forløb(DEMO, S1), katalog: structuredClone(l2Kat()) };
  const dev = læs({ ...kilde, tilstand: "udvikling" }, PARAMETRE, NU);
  assert.equal(dev.autoritativ, false);
  assert.equal(dev.resultater[0].resultat.state, "mestret", "et direkte katalog kan stadig demonstreres");
  assert.equal(vurdérPilot({ ...kilde, tilstand: "udvikling" }, NU).fejl, "udviklingstilstand_er_ikke_pilotvej");
  assert.equal(vurdérPilot({ ...kilde, tilstand: "noget_andet" }, NU).fejl, "udviklingstilstand_er_ikke_pilotvej");
  assert.equal(vurdérPilot(null, NU).fejl, "ugyldig_kilde");
});

test("K8b-V-11 pilotvejen bruger tidskontrakten og pilotprofilen; parametre i inputtet bruges ikke", () => {
  const kilde = { ...l2Forløb(DEMO, S1), katalog: l2Kat() };
  for (const nu of ["2026-02-30T00:00:00Z", "2026-07-01T08:00:00", "2026-07-01T08:00:00+25:00", null]) {
    const ud = vurdérPilot(kilde, nu);
    assert.equal(ud.fejl, "ugyldig_now", String(nu));
    assert.equal(ud.motor_kørt, false);
    assert.deepEqual(ud.vurderinger, []);
  }
  // Eksperimentelle parametre i inputtet når ikke motoren: feltet afvises af tillidsgrænsen, og profilens hash bruges.
  const med = vurdérPilot({ ...kilde, params: { ...PARAMETRE, P_RETENTION_STRICT: true }, parametre: { P_DELAY: 0 } }, NU);
  assert.deepEqual(med.afvisninger.afviste_inputklasser.map((x) => x.felt), ["parametre", "params"]);
  assert.deepEqual(v1(med).faglig_tilstand, v1(vurdérPilot(kilde, NU)).faglig_tilstand);
  assert.equal(v1(med).spor.pilotprofil.parameter_sha256, PARAMETER_SHA256);
  assert.equal(v1(med).spor.tidskontrakt.version, TIDSKONTRAKT_VERSION);
});

test("K8b-V-12 historik er kun historik: den påvirker ikke anvendelighed eller faglig tilstand og fremstilles aldrig som aktuel", () => {
  const kilde = { ...l2Forløb(DEMO, S2), katalog: l2Kat() };
  const B = udenRegistrering(kilde);
  // En "tidligere" vurdering efter vurderingstidspunktet er ikke historik.
  const senere = vurdérPilot(kilde, at(40, 0));
  assert.equal(v1(vurdérPilot(B, NU, { tidligere: senere })).historik, null);
  // En anvendelig vurdering er uafhængig af historik (også selvangiven "historik").
  const falsk = { vurderinger: [{ elev: "e1", mål: KM, anvendelig: true, faglig_tilstand: { state: "mestret" }, spor: { vurderingstidspunkt: at(1, 0) } }] };
  assert.deepEqual(vurdérPilot(kilde, NU, { tidligere: falsk }), vurdérPilot(kilde, NU));
  const blokeret = v1(vurdérPilot(B, NU, { tidligere: falsk }));
  assert.equal(blokeret.anvendelig, false);
  assert.equal(blokeret.faglig_tilstand, null);
  assert.equal(blokeret.historik.aktuel, false);
  // Ved et uverificeret katalog bevares den tidligere vurdering som historik på øverste niveau.
  const tidligere = vurdérPilot(kilde, at(11, 0));
  const uv = vurdérPilot({ ...kilde, katalog: structuredClone(kilde.katalog) }, NU, { tidligere });
  assert.deepEqual(uv.historik.map((h) => [h.elev, h.mål, h.aktuel, h.faglig_tilstand.state]), [["e1", KM, false, "mestret"]]);
  assert.deepEqual(uv.vurderinger, []);
});

test("K8b-V-13 et katalog, der ændrer sig mellem forkontrollen og læsemodellen, giver ingen anvendelig vurdering (pilotvejens betingelser kontrolleres på resultatet)", () => {
  const kilde = l2Forløb(DEMO, S2);
  const katalog = l2Kat();
  const p = katalog.koblingsversioner[0].poster.find((x) => x.question_id === "be_b1");
  let n = 0;
  Object.defineProperty(p, "item_valid", { enumerable: true, get: () => n++ % 2 === 0 }); // 1. læsning: uændret; 2.: ændret
  const ud = vurdérPilot({ ...kilde, katalog }, NU);
  assert.equal(ud.motor_kørt, true, "forudsætning: forkontrollen så det uændrede katalog");
  const v = v1(ud);
  assert.equal(v.anvendelig, false);
  assert.deepEqual(koder(v.blokeringer).sort(), ["katalog_uverificeret", "pilotvej_brudt"]);
  assert.equal(v.faglig_tilstand, null);
});
