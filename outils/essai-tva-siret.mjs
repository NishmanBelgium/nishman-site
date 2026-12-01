/* ==========================================================================
   ESSAI — UN SIRET NE PART JAMAIS AU REGISTRE EUROPÉEN.

   Relevé le 1er décembre 2026 : 33 comptes français portaient « Numéro
   inconnu du registre européen » alors que la France les connaît très bien.
   27 sont en franchise en base (aucun numéro de TVA, et c'est normal), 6 ont
   un vrai numéro que le site n'avait pas su lire à l'inscription.

   Le mécanisme : un compte « sans_numero » ou « a_corriger » n'avait pas de
   durée de validité ; au premier panier, controlerSiBesoin le revérifiait et
   controlerEtEnregistrer envoyait… le SIRET au VIES, qui répond « inconnu »
   en 40 ms. Le compte passait « invalide ». Voir site/incidents.md.
   ========================================================================== */

import { DatabaseSync } from "node:sqlite";

let faits = 0, rates = 0;
function verifier(nom, condition, detail) {
  faits++;
  if (condition) { console.log("  ok   " + nom); return; }
  rates++;
  console.log("  ÉCHEC " + nom + (detail ? "\n         " + detail : ""));
}

function baseD1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE comptes (
    id INTEGER PRIMARY KEY, email TEXT, salon TEXT, pays TEXT,
    tva TEXT, siret TEXT, tva_valide INTEGER DEFAULT 0, tva_statut TEXT,
    tva_verifiee_le TEXT, tva_preuve TEXT, tva_nom TEXT, tva_motif TEXT,
    etat TEXT, cree_le TEXT)`);
  return {
    sql,
    exec(q) { sql.exec(q); return Promise.resolve(); },
    prepare(q) {
      let v = [];
      const api = {
        bind(...x) { v = x.map((y) => (y === undefined ? null : y)); return api; },
        run() { const x = sql.prepare(q).run(...v); return Promise.resolve({ success: true, meta: { changes: Number(x.changes) } }); },
        all() { return Promise.resolve({ results: sql.prepare(q).all(...v) }); },
        first() { return Promise.resolve(sql.prepare(q).get(...v) || null); },
      };
      return api;
    },
  };
}

/* Deux services simulés, reconnus à leur adresse. */
let registreFr = null;          // { status, corps }
let appelsVies = [];
let appelsRegistre = 0;
let relaisValides = new Set();   // numéros que le relais confirme
let appelsRelais = [];
let viesRefuse = false;           // la porte directe éconduit Cloudflare
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("vatsense")) {
    const n = decodeURIComponent((u.match(/vat_number=([^&]+)/) || [])[1] || "");
    appelsRelais.push(n);
    const ok = relaisValides.has(n);
    const corps = { success: true, data: { valid: ok, consultation_number: ok ? "WAPITEST" : "",
                    company: { company_name: ok ? "ROBERT SGARRA" : "---" } } };
    return { ok: true, status: 200, headers: { get: () => null },
             json: async () => corps, text: async () => JSON.stringify(corps) };
  }
  if (u.includes("recherche-entreprises")) {
    appelsRegistre++;
    return { ok: registreFr.status === 200, status: registreFr.status,
             headers: { get: () => null },
             json: async () => registreFr.corps, text: async () => JSON.stringify(registreFr.corps) };
  }
  appelsVies.push(u + " " + String((init && init.body) || ""));
  if (viesRefuse) {
    const refus = { actionSucceed: false, errorWrappers: [{ error: "MS_MAX_CONCURRENT_REQ" }] };
    return { ok: true, status: 200, headers: { get: () => null },
             json: async () => refus, text: async () => JSON.stringify(refus) };
  }
  const corps = { valid: true, name: "ROBERT SGARRA", address: "RUE",
                  requestIdentifier: "WAPIAAAATEST", requestDate: "2026-12-01T12:00:00Z" };
  return { ok: true, status: 200, headers: { get: () => null },
           json: async () => corps, text: async () => JSON.stringify(corps) };
};

const AVEC_TVA = { status: 200, corps: { results: [{ siren: "383236221", nom_complet: "ROBERT SGARRA",
  etat_administratif: "A", tva: ["FR73383236221"], siege: { adresse: "DORE-L'EGLISE" } }] } };
const SANS_TVA = { status: 200, corps: { results: [{ siren: "827651258", nom_complet: "SALON X",
  etat_administratif: "A", tva: null, siege: {} }] } };
const EN_PANNE = { status: 503, corps: {} };
const TROP = { status: 429, corps: {} };

const { controlerEtEnregistrer, controlerSiBesoin } = await import("../functions/_tva.js");
const ENV = { TVA_NBD: "BE0817750283" };
const ilYa = (min) => new Date(Date.now() - min * 60000).toISOString();

function poser(db, c) {
  db.sql.prepare("INSERT INTO comptes (id, pays, tva, siret, tva_valide, tva_statut, tva_verifiee_le, tva_motif) " +
    "VALUES (?,?,?,?,?,?,?,?)").run(c.id, c.pays, c.tva || null, c.siret || null, 0,
    c.tva_statut || null, c.tva_verifiee_le || null, c.tva_motif || null);
  return c;
}
const lire = (db, id) => db.sql.prepare("SELECT * FROM comptes WHERE id = ?").get(id);
const siretAuVies = () => appelsVies.some((a) => /\d{14}/.test(a));

console.log("Un salon en franchise en base, au panier");
{
  const db = baseD1(); appelsVies = []; appelsRegistre = 0; registreFr = SANS_TVA;
  const c = poser(db, { id: 1, pays: "FR", siret: "82765125800036", tva_statut: "sans_numero",
                        tva_verifiee_le: ilYa(60) });
  await controlerSiBesoin(db, c, ENV);
  verifier("le SIRET ne part pas au registre européen", !siretAuVies(), appelsVies.join(" / "));
  verifier("il reste « sans_numero » — pas « invalide »", lire(db, 1).tva_statut === "sans_numero",
    lire(db, 1).tva_statut);
}

console.log("\nUn compte français sans numéro lu, que la France connaît");
{
  const db = baseD1(); appelsVies = []; appelsRegistre = 0; registreFr = AVEC_TVA;
  const c = poser(db, { id: 2, pays: "FR", siret: "38323622100065", tva_statut: "a_corriger",
                        tva_verifiee_le: ilYa(60) });
  const r = await controlerEtEnregistrer(db, c, ENV);
  const l = lire(db, 2);
  verifier("le registre français est interrogé", appelsRegistre >= 1);
  verifier("le numéro déclaré par la France est enregistré", l.tva === "FR73383236221", l.tva);
  verifier("c'est ce numéro qui part au registre européen, pas le SIRET",
    !siretAuVies() && appelsVies.some((a) => a.includes("383236221")), appelsVies.join(" / "));
  verifier("et sa réponse fait le statut", r.statut === "valide" && l.tva_statut === "valide", r.statut + " / " + l.tva_statut);
}

console.log("\nLe même, déjà marqué « invalide » à tort");
{
  const db = baseD1(); appelsVies = []; registreFr = SANS_TVA;
  const c = poser(db, { id: 3, pays: "FR", siret: "82765125800036", tva_statut: "invalide",
                        tva_motif: "inconnu_du_registre", tva_verifiee_le: ilYa(2000) });
  await controlerSiBesoin(db, c, ENV);
  const l = lire(db, 3);
  verifier("il redevient « sans_numero »", l.tva_statut === "sans_numero", l.tva_statut);
  verifier("sans appel au registre européen", appelsVies.length === 0, appelsVies.join(" / "));
}

console.log("\nLe registre français en panne");
{
  const db = baseD1(); appelsVies = []; registreFr = EN_PANNE;
  const c = poser(db, { id: 4, pays: "FR", siret: "38323622100065", tva_statut: "jamais",
                        tva_verifiee_le: ilYa(60) });
  const r = await controlerEtEnregistrer(db, c, ENV);
  const l = lire(db, 4);
  verifier("le compte est « indisponible » (on redemandera), pas « invalide »",
    l.tva_statut === "indisponible" && r.statut === "indisponible", l.tva_statut);
  verifier("rien n'est parti au registre européen", appelsVies.length === 0);
}

console.log("\nUn numéro FR déjà en base suit le chemin habituel");
{
  const db = baseD1(); appelsVies = []; appelsRegistre = 0; registreFr = AVEC_TVA;
  const c = poser(db, { id: 5, pays: "FR", tva: "FR73383236221", siret: "38323622100065",
                        tva_statut: "jamais" });
  await controlerEtEnregistrer(db, c, ENV);
  verifier("pas de détour par le registre français", appelsRegistre === 0);
  verifier("le numéro part au registre européen", appelsVies.some((a) => a.includes("383236221")));
}

console.log("\nÀ l'inscription, le registre français en panne");
{
  const { resoudreFrance } = await import("../functions/_registre_fr.js");
  registreFr = EN_PANNE;
  const f = await resoudreFrance("383 236 221 00065");
  verifier("le compte part « indisponible », pour être redemandé — pas « a_corriger »",
    f.statut === "indisponible", f.statut);
  verifier("le SIRET est gardé", f.siret === "38323622100065", f.siret);
  registreFr = SANS_TVA;
  verifier("une vraie franchise reste « sans_numero »",
    (await resoudreFrance("82765125800036")).statut === "sans_numero");
}

console.log("\nUne franchise connue, et le registre français qui répond 429");
{
  const db = baseD1(); appelsVies = []; registreFr = TROP;
  const c = poser(db, { id: 6, pays: "FR", siret: "51375789800038", tva_statut: "sans_numero",
                        tva_verifiee_le: ilYa(31 * 24 * 60) });
  await controlerEtEnregistrer(db, c, ENV);
  verifier("un registre muet n'efface pas une réponse déjà donnée",
    lire(db, 6).tva_statut === "sans_numero", lire(db, 6).tva_statut);
}

console.log("\nRegistre français en 429 : le numéro candidat, confirmé par le relais");
{
  const db = baseD1(); appelsVies = []; appelsRelais = []; registreFr = TROP; viesRefuse = true;
  relaisValides = new Set(["FR73383236221"]);
  const c = poser(db, { id: 7, pays: "FR", siret: "38323622100065", tva_statut: "indisponible",
                        tva_verifiee_le: ilYa(60) });
  const r = await controlerEtEnregistrer(db, c, ENV, { tentatives: 1, delaiMs: 50, relais: true,
    cleRelais: "x", delaiRelaisMs: 1000 });
  const l = lire(db, 7);
  verifier("le relais reçoit le numéro calculé depuis le SIREN", appelsRelais.includes("FR73383236221"),
    appelsRelais.join(","));
  verifier("confirmé : le numéro est enregistré et le compte exonéré",
    l.tva === "FR73383236221" && l.tva_statut === "valide" && r.valide === true, JSON.stringify(l));
}

console.log("\nLe numéro candidat que le registre européen ne confirme pas");
{
  const db = baseD1(); appelsRelais = []; registreFr = TROP; viesRefuse = true;
  relaisValides = new Set();
  const c = poser(db, { id: 8, pays: "FR", siret: "38323622100065", tva_statut: "indisponible",
                        tva_verifiee_le: ilYa(60) });
  await controlerEtEnregistrer(db, c, ENV, { tentatives: 1, delaiMs: 50, relais: true,
    cleRelais: "x", delaiRelaisMs: 1000 });
  const l = lire(db, 8);
  verifier("le numéro calculé n'est JAMAIS écrit sans confirmation", !l.tva, l.tva);
  verifier("le compte reste à redemander, ni exonéré ni « invalide »",
    l.tva_statut === "indisponible" && !l.tva_valide, l.tva_statut);
  viesRefuse = false;
}

console.log("\nLe balai : les comptes en attente se vérifient sans personne");
{
  const { balayerSiDu } = await import("../functions/_tva_balai.js");
  const db = baseD1(); appelsRelais = []; registreFr = AVEC_TVA; viesRefuse = true;
  relaisValides = new Set(["FR73383236221"]);
  db.sql.exec("INSERT INTO comptes (id, pays, siret, tva_statut, cree_le) VALUES " +
    "(10,'FR','38323622100065','indisponible','2026-12-01T13:00:00Z')," +
    "(11,'FR','82765125800036','sans_numero','2026-12-01T13:10:00Z')," +
    "(12,'BE','0123456789','jamais','2026-12-01T13:20:00Z')");
  const env = { ...ENV, DB: db, CLE_VATSENSE: "x" };
  const a = await balayerSiDu(env);
  const b = await balayerSiDu(env);
  verifier("le premier passage balaie", a.fait === true, JSON.stringify(a));
  verifier("un second passage dans la foulée ne fait rien", b.fait === false, JSON.stringify(b));
  verifier("seul le compte en attente est pris — ni la franchise, ni le belge",
    JSON.stringify(a.faits.map((x) => x.id)) === "[10]", JSON.stringify(a.faits));
  verifier("il est confirmé et exonéré", lire(db, 10).tva_statut === "valide" && lire(db, 10).tva === "FR73383236221",
    JSON.stringify(lire(db, 10)));
  verifier("sans clé de relais, le balai ne fait rien", (await balayerSiDu({ DB: db })).fait === false);
  viesRefuse = false;
}

console.log("\n" + (rates ? rates + " vérification(s) en échec sur " + faits + "." : "tout passe (" + faits + ")"));
process.exit(rates ? 1 : 0);
