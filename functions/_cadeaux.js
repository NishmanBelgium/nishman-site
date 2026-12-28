/* ==========================================================================
   LES LIGNES OFFERTES, D'OÙ QU'ELLES VIENNENT.

   Le site a connu un cadeau par commande (le carton P1 du Black Friday pro,
   _offre_p1.js) ; l'offre de janvier 2027 en pose jusqu'à trois
   (_offre_janvier.js). Ce fichier rassemble les deux pour que la prise de
   commande, le stock et Odoo n'aient qu'une seule façon de les traiter :
   une liste de lignes à 0 €, chacune avec son libellé Odoo et sa note.

   Une ligne offerte porte toujours : ean, nom, parfum, pieces, cartons (1),
   par_carton, prix_unitaire 0, total 0, offert true. Celles de janvier
   portent en plus libelle_odoo, note et operation ; celles du Black Friday
   les reçoivent ici, depuis _offre_p1.js.
   ========================================================================== */

import { libelleOdoo as libelleP1, noteOdoo as noteP1 } from "./_offre_p1.js";

/** Toutes les lignes offertes d'un résultat de calculer(), complétées. */
export function lignesOffertes(resultat) {
  const r = resultat || {};
  const out = [];
  const p1 = r.offre_p1 && r.offre_p1.ligne;
  if (p1) {
    out.push(Object.assign({}, p1, {
      libelle_odoo: p1.libelle_odoo || libelleP1(p1),
      note: p1.note || noteP1(p1),
      operation: p1.operation || "Black Friday pro",
    }));
  }
  const janv = (r.offre_janvier && r.offre_janvier.lignes) || [];
  for (const l of janv) out.push(Object.assign({}, l));
  return out;
}

/**
 * La sélection telle que le stock doit la voir : les pièces offertes sortent
 * du même rayon que celles vendues. Deux cadeaux du même produit (impossible
 * aujourd'hui, mais rien ne l'interdit demain) s'additionnent.
 */
export function selectionAvecCadeaux(selection, lignes) {
  const copie = Object.assign({}, selection || {});
  for (const l of lignes || []) {
    const q = copie[l.ean] || {};
    copie[l.ean] = { u: (Math.floor(Number(q.u) || 0)) + Number(l.pieces || 0), b: Math.floor(Number(q.b) || 0) };
  }
  return copie;
}

/**
 * La rupture vient-elle UNIQUEMENT des cadeaux ? Dans ce cas, refuser la
 * commande en parlant de « références plus disponibles » serait faux : ce
 * que le client paie est là. On lui demande seulement de changer de parfum.
 * Renvoie les lignes offertes en cause, ou null si la rupture vient aussi
 * (ou seulement) de la marchandise payée.
 */
export function cadeauxEnRupture(stock, lignes) {
  if (!stock || !stock.rupture || !lignes || !lignes.length) return null;
  const parEan = new Map();
  for (const l of lignes) parEan.set(l.ean, (parEan.get(l.ean) || 0) + Number(l.pieces || 0));
  const manquants = stock.manquants || [];
  const seulsCadeaux = manquants.every((m) => parEan.has(String(m.ean))
    && Number(m.demande) - parEan.get(String(m.ean)) <= Number(m.restant));
  if (!seulsCadeaux) return null;
  const eans = new Set(manquants.map((m) => String(m.ean)));
  return lignes.filter((l) => eans.has(l.ean));
}

/** La ligne telle que le script Google l'attend : le format du carton
 *  d'Aqua Wax de l'offre MCB, qu'il écrit déjà à 0 € dans Odoo. */
export function ligneScriptCadeau(l) {
  return {
    ean: l.ean,
    name: l.libelle_odoo,
    units: 0,
    boxes: 1,
    boxQty: l.pieces,
    pieces: l.pieces,
    unitPrice: "0.00",
    subtotal: "0.00",
  };
}

/** Une phrase courte pour le journal et la note « à ajouter à la main ». */
export function resumeCadeau(l) {
  return l.pieces + " × " + l.parfum + (l.produit ? " (" + l.produit + ")" : "");
}
