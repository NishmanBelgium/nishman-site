/* ==========================================================================
   COMMANDE AUTOMATIQUE MENSUELLE — les règles, sans aucun accès réseau.

   Décision du 28/12/2026 (coffre : decisions/2026-12-28-commande-automatique.md,
   go de Dilhan à 12 h 53). Un salon qui commande tous les mois coche, au
   paiement, « Recevoir cette commande automatiquement chaque mois ». Le jour
   choisi, le site refait la commande aux prix du jour, avec 5 % de remise,
   et la prélève sur le mandat créé par son premier paiement.

   Ce fichier ne fait que décider : dates, seuil, nettoyage du panier. Le
   stockage est dans _automatiques_db.js, l'exécution dans
   _automatiques_moteur.js. Séparés pour que les règles s'essaient seules.
   ========================================================================== */

import { PORT } from "./_calcul.js";

/* L'INTERRUPTEUR. false : la case n'apparaît pas au paiement, le moteur ne
   fait rien. Les abonnements déjà enregistrés restent intacts. */
export const ACTIVE = false;

/* Ouverte : l'interrupteur, ou l'aperçu (*.nishman-site.pages.dev, voir
   _middleware.js), où l'on peut voir la case sans qu'aucun paiement réel
   n'y soit possible (PAIEMENTS_REELS n'y est pas posé). */
export function ouverte() {
  return ACTIVE || globalThis.__ESSAI_AUTOMATIQUE__ === true;
}

/* 5 % et pas 3 % : 3 % ne fait changer personne d'habitude (décision 28/12). */
export const REMISE = 0.05;
export const CODE_AUTO = "AUTO5";

/* Mollie plafonne un prélèvement SEPA à 1 000 € (relevé du 28/12/2026,
   méthodes « recurring » du profil). Au-delà, un lien de paiement ce mois-là. */
export const PLAFOND_SEPA = 1000;

/* Le mail de prévenance part trois jours avant : il vaut pré-notification
   SEPA, délai écrit dans les conditions de vente. */
export const PREVENIR_JOURS = 3;

/* La remise passe par le mécanisme des codes à usage unique de calculer() :
   même arrondi qu'Odoo, ligne par ligne, sans rien réécrire. */
export function codeAuto() {
  return { code: CODE_AUTO, taux: REMISE };
}

/* Le franco conditionne la remise : un réassort mensuel, c'est une vraie
   commande, et le port est offert en plus. Montant commandé HT, avant remise,
   comme partout ailleurs (_calcul.js). */
export function eligible(sousTotal, pays) {
  const regle = PORT[pays] || PORT.BE;
  const montant = Number(sousTotal) || 0;
  const manque = Math.max(0, Math.round((regle.seuil - montant) * 100) / 100);
  return { ok: montant >= regle.seuil, seuil: regle.seuil, manque };
}

/* --- Les dates : des chaînes AAAA-MM-JJ, jour civil à Bruxelles ---------- */

const FORMAT_BXL = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit",
});

export function aujourdhuiBruxelles(maintenant = Date.now()) {
  return FORMAT_BXL.format(new Date(maintenant));   // en-CA rend AAAA-MM-JJ
}

function versUtc(date) {
  const [a, m, j] = String(date).split("-").map(Number);
  return Date.UTC(a, m - 1, j);
}
function versChaine(t) {
  return new Date(t).toISOString().slice(0, 10);
}

export function ajouterJours(date, n) {
  return versChaine(versUtc(date) + n * 86400000);
}

/* Le prochain « jour N » du mois après `apres` (ou le même jour si `inclus`).
   N est borné de 1 à 28 : tous les mois ont un 28. */
export function prochaineDate(jour, apres, inclus = false) {
  const n = Math.min(28, Math.max(1, Math.floor(Number(jour) || 1)));
  const [a, m, j] = String(apres).split("-").map(Number);
  if (j < n || (inclus && j === n)) return versChaine(Date.UTC(a, m - 1, n));
  return versChaine(Date.UTC(a, m, n));          // Date.UTC passe à l'année suivante tout seul
}

/* --- Le panier du mois ---------------------------------------------------- */

/* Un produit sorti du catalogue ou en rupture ne bloque pas la commande : il
   en est retiré, et le client le lit dans son mail. `stock` est une table
   EAN → pièces disponibles ; null quand Odoo n'a pas répondu (on n'invente
   pas une rupture). */
export function nettoyerSelection(selection, produits, stock) {
  const parEan = new Map();
  for (const p of produits || []) if (p && p.ean) parEan.set(String(p.ean), p);

  const garde = {};
  const retires = [];
  for (const [ean, q] of Object.entries(selection || {})) {
    const produit = parEan.get(String(ean));
    if (!produit) { retires.push({ ean: String(ean), nom: "", raison: "inconnu" }); continue; }
    const pieces = (Number(q && q.u) || 0) + (Number(q && q.b) || 0) * (Number(produit.box_qty) || 0);
    if (pieces <= 0) continue;
    const dispo = stock && Object.prototype.hasOwnProperty.call(stock, ean) ? Number(stock[ean]) : null;
    if (dispo !== null && dispo < pieces) {
      retires.push({ ean: String(ean), nom: produit.name || "", raison: "rupture" });
      continue;
    }
    garde[ean] = { u: Number(q.u) || 0, b: Number(q.b) || 0 };
  }
  return { selection: garde, retires };
}
