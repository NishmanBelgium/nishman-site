/* ==========================================================================
   JANVIER 2027 — LES SOLDES DE LA BOUTIQUE : −50 / −25 / −15 %.

   Demande de Dilhan du 30/12/2026 :
     −50 %  crèmes, masques, gommages, shampoings (soins visage et cheveux)
     −25 %  soins de la barbe
     −15 %  poudres coiffantes
   Le reste de la boutique est au prix plein. Le tunnel professionnel ne lit
   jamais ce fichier.

   LE PRIX DE RÉFÉRENCE N'EST PAS LE MÊME PARTOUT, ET C'EST VOULU.
   Une réduction s'annonce sur le prix le plus bas des 30 derniers jours, et
   décembre était à −20 puis −25 %.
     - Soins à −50 % : la remise augmente sans interruption (−20, −25, −50),
       la référence reste donc le prix d'avant décembre (`ttc`, inchangé
       depuis octobre).
     - Barbe et poudres : −25 et −15 % ne dépassent pas décembre. La référence
       est le prix le plus bas pratiqué en décembre, écrit ici en centimes.
       « −15 % » sur 11,90 € aurait donné 10,10 € : plus cher que la veille.
   Une fiche de ces deux familles absente de REFERENCES reste au prix plein :
   une nouveauté n'a pas de prix de décembre, donc pas de réduction à annoncer.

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

/* Prix le plus bas pratiqué du 2 au 31 décembre 2026, en centimes. */
export const REFERENCES = {
  "8684736674357": 740, // HUILE À BARBE 30 ML GOLD ONE
  "8684736675231": 1040, // HUILE À BARBE
  "8682035089971": 740, // MOUSSE SANS RINÇAGE BARBE
  "8684736670113": 670, // CRAYON & BROSSE BARBE NOIR
  "8684736670120": 670, // CRAYON & BROSSE BARBE BRUN
  "8682035080152": 1120, // PARFUM ADONIS (ALCOHOL FREE)
  "8682035080169": 1120, // PARFUM GENIUS (ALCOHOL FREE)
  "8684736671387": 820, // BARBER STYLING POWDER X1
  "8684736671011": 740, // POUDRE FLAMING P1
  "8684736671028": 740, // POUDRE FRESH LOOK P1
  "8684736670991": 740, // POUDRE GUMGUM P1
  "8682035088851": 740, // POUDRE LIGHT CONTROL P1
  "8684736671004": 740, // POUDRE SPORT P1
  "8684736671691": 970, // POWDER STYLING WAX X1
  "8684736673572": 820, // POUDRE SEA SALT X5
  "8682035084518": 740, // POUDRE ULTRA HOLD P5+
  "8684736672810": 820, // HAIR TEXTURE POWDER WAX
  "8684736673350": 740, // POUDRE MILKY
};

export function remiseActive(maintenant) {
  if (!ACTIVE) return false;
  if (globalThis.__ESSAI_SOLDES__ === true) return true;  // adresses de prévisualisation (_middleware.js)
  const t = Number(maintenant || Date.now());
  return t >= DEBUT && t < FIN;
}

/** { ttc, ttc_plein } en euros, ou null si la fiche n'est pas en promotion. */
export function prixSoldes(p) {
  const taux = p && TAUX[p.famille];
  if (!taux) return null;
  const plein = taux === 0.5 ? Math.round(Number(p.ttc) * 100) : REFERENCES[String(p.ean)];
  if (!(plein > 0)) return null;
  const exact = plein * (1 - taux);
  /* Prix ronds (Dilhan, 19/12), sauf si l’arrondi changeait le pourcentage affiché ; à −50 %, la moitié exacte. */
  let prix = Math.round(exact / 10 + 1e-9) * 10;
  if (taux === 0.5 || Math.round((plein - prix) / plein * 100) !== Math.round(taux * 100)) prix = Math.floor(exact + 1e-9);
  return { ttc: prix / 100, ttc_plein: plein / 100 };
}

export function appliquer(produits, maintenant) {
  if (!remiseActive(maintenant)) return produits;
  return (produits || []).map((p) => {
    if (!p || p.ttc_plein !== undefined) return p;
    const x = prixSoldes(p);
    return x ? { ...p, ...x, promo: (x.ttc_plein - x.ttc) / x.ttc_plein } : p;
  });
}

export function etatSoldes(maintenant) {
  return { operation: "soldes-janvier-2027", active: ACTIVE, remise: remiseActive(maintenant), taux: TAUX,
    debut: new Date(DEBUT).toISOString(), fin: new Date(FIN).toISOString() };
}
