/* ==========================================================================
   BOUTIQUE — le catalogue grand public, lu côté serveur.

   Les fiches produit sont rendues par le serveur, et non plus composées
   dans le navigateur. Google l'exige pour les annonces Shopping : le prix
   doit se trouver dans le HTML livré, pas être ajouté après coup par du
   JavaScript, sinon le robot lit un prix et le client en voit un autre.
   C'est le motif de refus « prix incohérent », et il est automatique.
   ========================================================================== */

import { appliquer as appliquerPromo } from "./_promo_bf.js";
import { appliquer as appliquerDecembre } from "./_promo_decembre.js";
import { appliquer as appliquerSoldes, remiseActive as soldesActifs } from "./_promo_soldes.js";

/* Une seule opération à la fois. Les soldes passent devant pour que l'aperçu les montre avant le 1er janvier. */
const remiser = (liste) => soldesActifs() ? appliquerSoldes(liste) : appliquerDecembre(appliquerPromo(liste));

let cache = null;
let cacheExpire = 0;
const DUREE_MS = 60 * 1000;

export async function catalogue(request) {
  /* LA REMISE EST APPLIQUÉE À LA SORTIE DU CACHE, PAS À L'ENTRÉE.
   *
   * Le cache garde les prix pleins ; la remise est recalculée à chaque
   * appel, en fonction de l'heure. C'est ce qui permet à la promotion de
   * s'allumer et de s'éteindre toute seule à la minute dite, au lieu
   * d'attendre que le cache expire — et surtout ce qui empêche une double
   * remise, puisqu'on ne remise jamais un prix déjà remisé.
   *
   * appliquer() rend une nouvelle liste et ne touche pas au cache. */
  if (cache && Date.now() < cacheExpire) return remiser(cache);
  const r = await fetch(new URL("/assets/data/boutique.json", request.url));
  if (!r.ok) throw new Error("catalogue boutique injoignable");
  /* Les références marquées « retire » sortent de tout ce qui s'affiche :
     la boutique, les pages de famille, le plan du site et le flux Google
     passent tous par ici. Elles restent dans le fichier avec leur EAN,
     leur prix et leurs traductions — c'est une décision commerciale, pas
     une suppression, et elle se défait avec outils/retirer.py.

     Le module de tarification, lui, lit le fichier directement et ne
     filtre pas : un panier déjà constitué doit continuer à calculer son
     montant, sans quoi le client verrait un total et en paierait un
     autre. */
  const tout = await r.json();
  cache = tout.filter((p) => !p.retire);
  cacheExpire = Date.now() + DUREE_MS;
  return remiser(cache);
}

export async function parSlug(request, slug) {
  const liste = await catalogue(request);
  const voulu = String(slug || "").toLowerCase();
  // L'EAN ferme le slug : même si le nom change, l'ancienne adresse retrouve
  // le produit, et on redirige vers la nouvelle plutôt que de rendre un 404.
  const exact = liste.find((p) => p.slug === voulu);
  if (exact) return { produit: exact, exact: true };
  const ean = (voulu.match(/(\d{8,14})$/) || [])[1];
  const parEan = ean ? liste.find((p) => p.ean === ean) : null;
  return parEan ? { produit: parEan, exact: false } : null;
}

export function echapper(t) {
  return String(t == null ? "" : t)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function euros(n) {
  return Number(n).toFixed(2).replace(".", ",") + " €";
}

/* L'adresse publique du site. En préproduction on reste sur l'hôte courant ;
   en production les adresses canoniques doivent pointer sur nishman.be,
   sinon Google indexerait l'adresse de prévisualisation. */
export function origine(request) {
  const u = new URL(request.url);
  if (u.hostname.endsWith(".pages.dev") || u.hostname === "localhost") return u.origin;
  return "https://" + u.hostname;
}
