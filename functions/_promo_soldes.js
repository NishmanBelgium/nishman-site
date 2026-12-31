/* ==========================================================================
   JANVIER 2027 — LES SOLDES DE LA BOUTIQUE : −50 / −25 / −15 %.

   Demande de Dilhan du 30/12/2026 :
     −50 %  crèmes, masques, gommages, shampoings (soins visage et cheveux)
     −25 %  soins de la barbe
     −15 %  poudres coiffantes
   Le reste de la boutique est au prix plein. Le tunnel professionnel ne lit
   jamais ce fichier.

   TOUT SE CALCULE SUR LE PRIX DE BASE (`ttc`), PAS SUR LE PRIX DE DÉCEMBRE.
   Demande de Dilhan du 31/12/2026, 12 h 48 : « tu te bases bien pour 11,90 €
   pour les poudres, moins 15 % ».
     - Soins à −50 % et barbe à −25 % : la remise continue celle de décembre
       (−20, −25, puis −25 ou −50) sans baisser. Le prix barré reste donc le
       prix d'avant décembre, inchangé depuis octobre.
     - Poudres : le prix est bien 11,90 − 15 % = 10,10 €, MAIS SANS PRIX BARRÉ
       NI POURCENTAGE (SANS_ANNONCE). Elles se sont vendues 7,40 à 8,90 € en
       décembre, et 11,90 € n'existe que depuis le 26/12 : barrer 11,90 € serait
       annoncer un faux rabais (prix le plus bas des 30 derniers jours, art.
       VI.18 du CDE en Belgique, L112-1-1 du code de la consommation en France).

   LE MOT « SOLDES » est réservé aux dates légales : du 2 au 30 janvier au
   Luxembourg, du 2 au 31 en Belgique, dès le 6 à 8 h en France (vente en ligne
   comprise). Avant, et pour un pays inconnu, le site dit « Offres de janvier ».

   TOUTE MODIFICATION ICI DOIT ÊTRE REPORTÉE DANS assets/js/promo-soldes.js.
   Contrôle : node outils/essai-soldes.mjs
   ========================================================================== */

export const ACTIVE = true;

/* Bruxelles est à UTC+1 en janvier. */
export const DEBUT = Date.UTC(2026, 11, 31, 23, 0, 0);  // 1er janv. 00h00
export const FIN   = Date.UTC(2027, 0, 30, 23, 0, 0);   // 30 janv. 23h59'59

export const TAUX = {
  "Crème & Bien-être": 0.50,
  "Shampoings & Après-shampoings": 0.50,
  "Soins barbe": 0.25,
  "Poudres coiffantes": 0.15,
};

/* Prix de janvier appliqué, mais jamais présenté comme une réduction. */
export const SANS_ANNONCE = ["Poudres coiffantes"];

export function remiseActive(maintenant) {
  if (!ACTIVE) return false;
  if (globalThis.__ESSAI_SOLDES__ === true) return true;  // adresses de prévisualisation (_middleware.js)
  const t = Number(maintenant || Date.now());
  return t >= DEBUT && t < FIN;
}

/** { ttc, ttc_plein } en euros ({ ttc } seul pour SANS_ANNONCE), ou null si la fiche n'est pas concernée. */
export function prixSoldes(p) {
  const taux = p && TAUX[p.famille];
  if (!taux) return null;
  const plein = Math.round(Number(p.ttc) * 100);
  if (!(plein > 0)) return null;
  const exact = plein * (1 - taux);
  /* Prix ronds (Dilhan, 19/12), sauf si l’arrondi changeait le pourcentage affiché ; à −50 %, la moitié exacte. */
  let prix = Math.round(exact / 10 + 1e-9) * 10;
  if (SANS_ANNONCE.includes(p.famille)) return { ttc: prix / 100 };
  if (taux === 0.5 || Math.round((plein - prix) / plein * 100) !== Math.round(taux * 100)) prix = Math.floor(exact + 1e-9);
  return { ttc: prix / 100, ttc_plein: plein / 100 };
}

export function appliquer(produits, maintenant) {
  if (!remiseActive(maintenant)) return produits;
  return (produits || []).map((p) => {
    if (!p || p.ttc_plein !== undefined || p.prix_janvier) return p;
    const x = prixSoldes(p);
    if (!x) return p;
    return x.ttc_plein ? { ...p, ...x, promo: (x.ttc_plein - x.ttc) / x.ttc_plein } : { ...p, ...x, prix_janvier: true };
  });
}

export function etatSoldes(maintenant) {
  return { operation: "soldes-janvier-2027", active: ACTIVE, remise: remiseActive(maintenant), taux: TAUX,
    debut: new Date(DEBUT).toISOString(), fin: new Date(FIN).toISOString() };
}
