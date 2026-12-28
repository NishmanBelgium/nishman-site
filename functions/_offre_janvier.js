/* ==========================================================================
   OFFRE PRO DE JANVIER 2027 — des produits offerts par palier de commande.

   LA RÈGLE, ARRÊTÉE PAR DILHAN LE 26 DÉCEMBRE 2026 (ordre corrigé à 18 h 41,
   decisions/2026-12-26-offres-janvier-2027.md du coffre) :
     - dès 300 € HT : 12 eaux de Cologne 400 ml offertes ;
     - dès 500 € HT : + 12 poudres coiffantes ;
     - dès 700 € HT : + 12 Aqua Wax 150 ml.
   Du 1er janvier 00h00 au 31 janvier 23h59'59, heure de Bruxelles.

   CE QUI EST DÉCIDÉ ICI, ET POURQUOI.
   - Les seuils se lisent sur le montant COMMANDÉ hors TVA, avant remise et
     sans le port, exactement comme le carton P1 du Black Friday
     (_offre_p1.js) : qui a rempli son panier jusqu'au palier l'a gagné.
   - Les cadeaux s'ajoutent TOUT SEULS (demande de Dilhan, plan du 27/12) :
     sans choix du client, le serveur prend le premier parfum de la liste,
     rangée du plus gros stock au plus petit (relevé Odoo du 28/12/2026). Le
     client peut en choisir un autre ; le serveur vérifie qu'il est dans la
     liste.
   - Les 12 pièces d'un cadeau sont du même parfum : une ligne Odoo par
     cadeau, à 0 €, qui sort du stock comme les autres.
   - Les paliers se cumulent : à 700 € HT, trois lignes offertes.

   LE NAVIGATEUR N'ENVOIE QUE DES CODES-BARRES (« cadeau », séparés par des
   virgules). Le produit, la quantité et le prix de chaque ligne offerte sont
   écrits ici. Une requête bricolée ne peut ni changer de produit hors liste,
   ni obtenir un cadeau sous son seuil.

   La même règle est écrite côté navigateur (assets/js/offre-janvier.js)
   pour l'affichage. TOUTE MODIFICATION ICI DOIT Y ÊTRE REPORTÉE.

   L'APERÇU. Sur une adresse de prévisualisation (*.nishman-site.pages.dev),
   _middleware.js pose globalThis.__ESSAI_OFFRE_JANVIER__ : l'offre y est
   ouverte avant le 1er janvier, pour la regarder et la tester. En
   production (nishman.be), seules les dates comptent.
   ========================================================================== */

/* L'INTERRUPTEUR. false : plus de cadeaux ni d'habillage, au prochain
   chargement, sans rien à restaurer. */
export const ACTIVE = true;

// Bruxelles est à UTC+1 en janvier : minuit ici, 23 h la veille en UTC.
export const DEBUT = Date.UTC(2026, 11, 31, 23, 0, 0);  // 1er janv. 2027 00h00
export const FIN   = Date.UTC(2027, 0, 31, 23, 0, 0);   // 31 janv. 2027 23h59'59

export const PIECES = 12;

/* LES LISTES, PAR CODE-BARRES, du plus gros stock au plus petit (Odoo,
   28/12/2026). L'Aqua Wax 10 (270 pièces) est laissée hors de l'offre. */
export const COLOGNES = [
  { ean: "8682035082736", parfum: "N°03 Nesly" },
  { ean: "8682035080176", parfum: "N°05 Volcano" },
  { ean: "8684736674920", parfum: "N°17 Soleil" },
  { ean: "8684736674906", parfum: "N°15 Blackcurrant" },
  { ean: "8682035083733", parfum: "N°10 Amber" },
  { ean: "8682035088141", parfum: "N°02 Storm" },
  { ean: "8684736674937", parfum: "N°18 Vanilla" },
  { ean: "8682035088004", parfum: "N°00 Northern Lights" },
  { ean: "8682035083726", parfum: "N°09 Marine" },
  { ean: "8684736674883", parfum: "N°13 Cedarwood" },
  { ean: "8682035082002", parfum: "N°04 Lemon" },
  { ean: "8682035084556", parfum: "N°12 SpaceX" },
  { ean: "8682035083719", parfum: "N°08 Sun Sense" },
  { ean: "8684736674890", parfum: "N°14 Patchouli" },
  { ean: "8682035083740", parfum: "N°11 Leader" },
  { ean: "8684736676047", parfum: "N°19 Sea Salt" },
  { ean: "8684736674913", parfum: "N°16 Olympic" },
  { ean: "8682035083696", parfum: "N°06 Aqua d'Asil" },
  { ean: "8682035088134", parfum: "N°01 Antarctica" },
  { ean: "8682035083702", parfum: "N°07 Gold One" },
];

export const POUDRES = [
  { ean: "8684736673350", parfum: "Milky" },
  { ean: "8684736670991", parfum: "GumGum P1" },
  { ean: "8684736671011", parfum: "Flaming P1" },
  { ean: "8684736671028", parfum: "Fresh Look P1" },
  { ean: "8684736673572", parfum: "Sea Salt X5" },
  { ean: "8682035088851", parfum: "Light Control P1" },
  { ean: "8684736671004", parfum: "Sport P1" },
];

export const AQUA_WAX = [
  { ean: "8682035088158", parfum: "02 Sport" },
  { ean: "8682035088455", parfum: "01 GumGum" },
  { ean: "8682035088516", parfum: "09 Cola" },
  { ean: "8682035088493", parfum: "06 Mystic Gummy" },
  { ean: "8682035088509", parfum: "07 Gold One" },
  { ean: "8682035088486", parfum: "05 Keratin" },
  { ean: "8682035088462", parfum: "03 Flaming" },
  { ean: "8684736673336", parfum: "Milky" },
  { ean: "8682035088479", parfum: "04 Rugby" },
];

export const PALIERS = [
  { seuil: 300, cle: "cologne", produit: "eaux de Cologne 400 ml", liste: COLOGNES },
  { seuil: 500, cle: "poudre",  produit: "poudres coiffantes",     liste: POUDRES },
  { seuil: 700, cle: "aqua",    produit: "Aqua Wax 150 ml",        liste: AQUA_WAX },
];

const sou = (n) => Math.round(Number(n) * 100) / 100;

export function offreOuverte(maintenant) {
  if (!ACTIVE) return false;
  if (globalThis.__ESSAI_OFFRE_JANVIER__ === true) return true;
  const t = Number(maintenant || Date.now());
  return t >= DEBUT && t < FIN;
}

/** Les codes-barres envoyés par le navigateur : « a,b,c », un tableau, ou rien. */
export function lireChoix(choix) {
  if (Array.isArray(choix)) return choix.map((x) => String(x || "").trim()).filter(Boolean);
  return String(choix || "").split(",").map((x) => x.trim()).filter(Boolean);
}

export function libelleOdoo(ligne) {
  return ligne.nom + " — OFFERT (offre pro de janvier : " + PIECES + " " + ligne.produit
    + " dès " + ligne.seuil + " € HT)";
}

export function noteOdoo(ligne) {
  return "Offre pro de janvier : " + PIECES + " × " + ligne.parfum + " (" + ligne.produit
    + ") offertes, commande ≥ " + ligne.seuil + " € HT.";
}

/**
 * Où en est la commande par rapport à l'offre.
 *
 * @param sousTotal  le montant HT commandé, avant remise (calculer())
 * @param choix      les codes-barres envoyés par le navigateur, tels quels
 * @param produits   le catalogue, pour le nom exact de chaque produit offert
 * @returns un objet toujours présent, même offre fermée.
 */
export function evaluerOffre(sousTotal, choix, produits, maintenant) {
  const ouverte = offreOuverte(maintenant);
  const montant = sou(sousTotal || 0);
  const demandes = lireChoix(choix);

  const paliers = PALIERS.map((p) => {
    const atteint = ouverte && montant >= p.seuil;
    const permis = new Set(p.liste.map((x) => x.ean));
    const choisi = demandes.find((e) => permis.has(e)) || "";
    const retenu = atteint ? (p.liste.find((x) => x.ean === choisi) || p.liste[0]) : null;
    let ligne = null;
    if (retenu) {
      const fiche = (produits || []).find((x) => x && String(x.ean) === retenu.ean);
      ligne = {
        ean: retenu.ean,
        nom: (fiche && fiche.name) || retenu.parfum,
        parfum: retenu.parfum,
        produit: p.produit,
        seuil: p.seuil,
        palier: p.cle,
        unites: 0,
        cartons: 1,
        par_carton: PIECES,
        pieces: PIECES,
        prix_unitaire: 0,
        total: 0,
        offert: true,
        auto: !choisi,
      };
      ligne.libelle_odoo = libelleOdoo(ligne);
      ligne.note = noteOdoo(ligne);
      ligne.operation = "Offre pro de janvier";
    }
    return {
      seuil: p.seuil, cle: p.cle, produit: p.produit, pieces: PIECES,
      atteint, choix: retenu ? retenu.ean : "", ligne,
      parfums: p.liste.map((x) => ({ ean: x.ean, parfum: x.parfum })),
    };
  });

  const prochain = ouverte ? paliers.find((p) => !p.atteint) : null;
  return {
    ouverte,
    debut: new Date(DEBUT).toISOString(),
    fin: new Date(FIN).toISOString(),
    montant,
    paliers,
    lignes: paliers.map((p) => p.ligne).filter(Boolean),
    prochain: prochain
      ? { seuil: prochain.seuil, produit: prochain.produit, pieces: PIECES, manque: sou(prochain.seuil - montant) }
      : null,
  };
}

/** Pour /api/diagnostic. */
export function etatOffre(maintenant) {
  return {
    active: ACTIVE,
    ouverte: offreOuverte(maintenant),
    essai: globalThis.__ESSAI_OFFRE_JANVIER__ === true,
    paliers: PALIERS.map((p) => p.seuil + " € HT : " + PIECES + " " + p.produit + " (" + p.liste.length + " parfums)"),
    debut: new Date(DEBUT).toISOString(),
    fin: new Date(FIN).toISOString(),
  };
}
