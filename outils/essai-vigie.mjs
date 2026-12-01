/* ==========================================================================
   ESSAI — LA VIGIE DU SITE.

   1er décembre 2026 : la remise de 15 % a bloqué toutes les commandes pro
   avec code de minuit à 13 h 52, et personne ne l'a su avant qu'un client
   luxembourgeois appelle. Le contrôle programmé de 7 h 12 ne joignait même
   pas le site. La vigie vit DANS le site : chaque heure, une vraie commande
   d'essai par pays, avec la remise, vérifiée au centime dans Odoo puis
   effacée ; et une alerte par e-mail dès qu'un vrai client est bloqué.
   ========================================================================== */

import { DatabaseSync } from "node:sqlite";
import { veillerSiDu, alerterSiGrave, scenarios } from "../functions/_vigie.js";

let faits = 0, rates = 0;
function verifier(nom, condition, detail) {
  faits++;
  if (condition) { console.log("  ok   " + nom); return; }
  rates++;
  console.log("  ÉCHEC " + nom + (detail ? "\n         " + detail : ""));
}

function baseD1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE comptes (id INTEGER PRIMARY KEY, email TEXT, email_cle TEXT, pays TEXT, tva_valide INTEGER, " +
           "odoo_partner_id INTEGER, etat TEXT, salon TEXT)");
  sql.exec("INSERT INTO comptes VALUES (1,'contact@nishman.be','contact@nishman.be','BE',1,77,'actif','NBD')");
  sql.exec("CREATE TABLE incidents (id INTEGER PRIMARY KEY AUTOINCREMENT, quand TEXT, etape TEXT, cause TEXT, " +
           "statut INTEGER, compte_id INTEGER, pays TEXT, appareil TEXT, detail TEXT)");
  return {
    sql,
    exec(q) { sql.exec(q); return Promise.resolve(); },
    prepare(q) {
      let v = [];
      const api = {
        bind(...x) { v = x.map((y) => (y === undefined ? null : y)); return api; },
        run() { const r = sql.prepare(q).run(...v); return Promise.resolve({ success: true, meta: { changes: Number(r.changes) } }); },
        all() { return Promise.resolve({ results: sql.prepare(q).all(...v) }); },
        first() { return Promise.resolve(sql.prepare(q).get(...v) || null); },
      };
      return api;
    },
  };
}

const PRODUITS = [{ ean: "1", name: "A", box_qty: 12 }, { ean: "2", name: "B", box_qty: 12 }, { ean: "3", name: "C", box_qty: 12 }];
const PRIX = { 1: 3.5, 2: 10.5, 3: 2.9 };

function dependances(ecartPar, grille) {
  const vu = { creees: [], effacees: [], mails: [] };
  return {
    vu,
    estAdmin: (env, email) => email === "contact@nishman.be",
    catalogue: async () => PRODUITS,
    tableDePrix: async () => grille || { prices: PRIX, source: "portier" },
    creerCommande: async (env, { compte, resultat }) => {
      vu.creees.push(compte.pays + (compte.tva_valide ? "+tva" : ""));
      return { id: 100 + vu.creees.length, nom: "S9" + vu.creees.length, ecart: (ecartPar && ecartPar[compte.pays]) || 0, montant_odoo: resultat.marchandise };
    },
    effacer: async (env, id) => { vu.effacees.push(id); return { fait: true, motif: "effacé" }; },
    envoyerAlerte: async (env, sujet, texte) => { vu.mails.push(sujet); },
  };
}
const ENV = { ODOO_URL: "x", ODOO_DB: "x", ODOO_USER: "x", ODOO_KEY: "x" };

console.log("Les paniers d'essai");
{
  const s = scenarios(new Date("2026-12-10T12:00:00Z"));
  verifier("trois pays, et la France des deux côtés (avec et sans numéro)",
    JSON.stringify(s.map((x) => x.pays + (x.tvaValide ? "+tva" : ""))) === JSON.stringify(["BE+tva", "FR", "FR+tva", "LU"]),
    JSON.stringify(s));
  verifier("tous avec la remise", s.every((x) => x.promo === "FIRST10"));
}

console.log("\nTout va bien");
{
  const db = baseD1(); const d = dependances();
  const r = await veillerSiDu({ ...ENV, DB: db }, new Request("https://nishman.be/api/moi"), d);
  verifier("le passage a lieu", r.fait === true, JSON.stringify(r));
  verifier("une commande par scénario, toutes effacées",
    d.vu.creees.length === 4 && d.vu.effacees.length === 4, JSON.stringify(d.vu));
  verifier("aucune alerte", d.vu.mails.length === 0);
  const again = await veillerSiDu({ ...ENV, DB: db }, new Request("https://nishman.be/api/moi"), d);
  verifier("un second passage dans l'heure ne fait rien", again.fait === false && d.vu.creees.length === 4, JSON.stringify(again));
}

console.log("\nUn écart en France");
{
  const db = baseD1(); const d = dependances({ FR: 0.01 });
  const r = await veillerSiDu({ ...ENV, DB: db }, new Request("https://nishman.be/api/moi"), d);
  verifier("le passage le voit", r.fait && r.echecs.length >= 1, JSON.stringify(r));
  verifier("le devis d'essai est effacé quand même", d.vu.effacees.length === 4, JSON.stringify(d.vu));
  verifier("une alerte part, une seule", d.vu.mails.length === 1 && /France|FR/.test(d.vu.mails[0]), JSON.stringify(d.vu.mails));
  const inc = db.sql.prepare("SELECT etape, detail FROM incidents").all();
  verifier("et l'incident est au journal", inc.length >= 1 && inc[0].etape === "vigie", JSON.stringify(inc));
}

console.log("\nLa grille de prix figée");
{
  const db = baseD1(); const d = dependances(null, { prices: PRIX, source: "secours", age_s: 5 * 3600 });
  const r = await veillerSiDu({ ...ENV, DB: db }, new Request("https://nishman.be/api/moi"), d);
  verifier("une copie de secours de plus de 3 h est une alerte", r.echecs.some((x) => /figée/.test(x.motif)), JSON.stringify(r));
  const db2 = baseD1(); const d2 = dependances(null, { prices: PRIX, source: "secours", age_s: 600 });
  const r2 = await veillerSiDu({ ...ENV, DB: db2 }, new Request("https://nishman.be/api/moi"), d2);
  verifier("une copie de 10 minutes (démarrage à froid) n'en est pas une", r2.echecs.length === 0, JSON.stringify(r2));
}

console.log("\nUn vrai client bloqué");
{
  const db = baseD1(); const d = dependances();
  const env = { ...ENV, DB: db };
  await alerterSiGrave(env, { etape: "paiement", cause: "serveur", statut: 503, pays: "LU", detail: "motif=ecart · Votre commande…" }, d);
  await alerterSiGrave(env, { etape: "paiement", cause: "serveur", statut: 503, pays: "LU", detail: "motif=ecart · Votre commande…" }, d);
  verifier("alerte au premier, silence au second dans l'heure (même motif)", d.vu.mails.length === 1, JSON.stringify(d.vu.mails));
  await alerterSiGrave(env, { etape: "panier", cause: "reseau", statut: 0, detail: "Load failed" }, d);
  verifier("une coupure réseau du client n'alerte pas", d.vu.mails.length === 1, JSON.stringify(d.vu.mails));
  await alerterSiGrave(env, { etape: "boutique", cause: "reponse-illisible", statut: 500, detail: "page HTML · Worker threw exception" }, d);
  verifier("une page d'erreur Cloudflare alerte", d.vu.mails.length === 2, JSON.stringify(d.vu.mails));
}

console.log("\n" + (rates ? rates + " vérification(s) en échec sur " + faits + "." : "tout passe (" + faits + ")"));
process.exit(rates ? 1 : 0);
