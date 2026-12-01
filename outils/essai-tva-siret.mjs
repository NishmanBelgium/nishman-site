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
    tva_verifiee_le TEXT, tva_preuve TEXT, tva_nom TEXT, tva_motif TEXT)`);
  return {
    sql,
    exec(q) { sql.exec(q); return Promise.resolve(); },
    prepare(q) {
      let v = [];
      const api = {
        bind(...x) { v = x.map((y) => (y === undefined ? null : y)); return api; },
        run() { sql.prepare(q).run(...v); return Promise.resolve({ success: true }); },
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
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("recherche-entreprises")) {
    appelsRegistre++;
    return { ok: registreFr.status === 200, status: registreFr.status,
             headers: { get: () => null },
             json: async () => registreFr.corps, text: async () => JSON.stringify(registreFr.corps) };
  }
  appelsVies.push(u + " " + String((init && init.body) || ""));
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
  const c = poser(db, { id: 4, pays: "FR", siret: "38323622100065", tva_statut: "a_corriger",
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

console.log("\n" + (rates ? rates + " vérification(s) en échec sur " + faits + "." : "tout passe (" + faits + ")"));
process.exit(rates ? 1 : 0);
