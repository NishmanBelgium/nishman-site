/* ==========================================================================
   LE PLAN DU SITE — ce que Google a le droit de connaître.

   Engendré, pas écrit à la main. Cent vingt-cinq fiches produit changent
   au rythme du catalogue, et un plan recopié devient faux au premier
   produit ajouté — c'est le même défaut que le PDF des conditions
   professionnelles, qui a gardé six mois une adresse périmée parce qu'il
   était tenu séparément.

   Les pages de compte, de devis et de caisse n'y figurent pas : elles
   n'ont rien à faire dans un moteur de recherche, et une page de tunnel
   indexée est une page qui sera visitée hors contexte, panier vide, par
   quelqu'un qui n'a rien demandé.
   ========================================================================== */

import { catalogue, origine } from "./_boutique.js";
import { ORDRE } from "./boutique/famille/[nom].js";

/* Les pages fixes, avec l'importance relative qu'on leur donne. La
   fréquence annoncée est indicative : Google s'en sert comme d'un indice,
   pas d'une promesse. */
const PAGES = [
  ["/", 1.0, "weekly"],
  ["/boutique/", 0.9, "daily"],
  ["/produits/", 0.9, "weekly"],
  ["/importateur-officiel/", 0.8, "monthly"],
  ["/grossiste-barbier/", 0.8, "monthly"],
  ["/contact/", 0.6, "monthly"],
  ["/france/", 0.8, "monthly"],
  ["/cire-cheveux-homme/", 0.8, "monthly"],
  ["/poudre-coiffante-homme/", 0.8, "monthly"],
  ["/spray-sel-cheveux/", 0.7, "monthly"],
  ["/liens/", 0.4, "monthly"],
  ["/conditions-de-vente/", 0.3, "yearly"],
  ["/retractation/", 0.3, "yearly"],
  ["/mentions-legales/", 0.3, "yearly"],
  ["/confidentialite/", 0.3, "yearly"],
  ["/cgv/", 0.3, "yearly"],
];

function entree(url, priorite, frequence, date) {
  return "  <url>\n"
    + "    <loc>" + url + "</loc>\n"
    + (date ? "    <lastmod>" + date + "</lastmod>\n" : "")
    + "    <changefreq>" + frequence + "</changefreq>\n"
    + "    <priority>" + priorite.toFixed(1) + "</priority>\n"
    + "  </url>\n";
}

export async function onRequestGet({ request, env }) {
  const base = origine(request);
  const indexable = String((env && env.INDEXER_BOUTIQUE) || "").trim().toLowerCase() === "oui";
  const aujourdhui = new Date().toISOString().slice(0, 10);

  let corps = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';

  /* Une adresse ne figure au plan que si elle est réellement indexable.
   *
   * Règle héritée de la version précédente de ce fichier, et qu'il a
   * fallu réapprendre : lister une page porteuse de « noindex » n'avance
   * à rien et fait remonter semaine après semaine un avertissement
   * « page exclue par noindex » dans Search Console. Tant que les pages
   * portent la balise, le plan se limite à l'accueil.
   *
   * Interrupteur unique côté Cloudflare : INDEXER_BOUTIQUE = oui, le
   * même qui ouvre les fiches produit. Un seul geste le jour de la
   * bascule, au lieu de deux dont on oublierait le second. */
  corps += entree(base + "/", 1.0, "weekly", aujourdhui);

  if (!indexable) {
    corps += "</urlset>\n";
    return new Response(corps, {
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, max-age=0, s-maxage=900",
      },
    });
  }

  for (const [chemin, priorite, frequence] of PAGES) {
    if (chemin === "/") continue;
    corps += entree(base + chemin, priorite, frequence, aujourdhui);
  }

  /* Les pages de famille, avant les fiches.
   *
   * Elles passent devant les produits dans le plan parce qu'elles sont le
   * chemin par lequel Google descend jusqu'aux fiches : une famille bien
   * placée fait découvrir ses dix ou vingt références d'un coup. */
  for (const slug of ORDRE) {
    corps += entree(base + "/boutique/famille/" + slug + "/", 0.85, "weekly", aujourdhui);
  }

  /* Les fiches produit. Celles annoncées « bientôt » sont incluses : la
     page existe, elle est honnête sur la disponibilité, et la retirer du
     plan reviendrait à la faire découvrir plus tard que nécessaire. */
  try {
    for (const p of await catalogue(request)) {
      if (!p || !p.slug) continue;
      corps += entree(base + "/boutique/" + p.slug + "/",
                      p.bientot ? 0.5 : 0.8, "weekly", aujourdhui);
    }
  } catch (e) {
    // Catalogue injoignable : mieux vaut un plan des pages fixes qu'aucun
    // plan du tout. Google reviendra.
  }

  corps += "</urlset>\n";

  return new Response(corps, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600",
    },
  });
}

export async function onRequest() {
  return new Response("Méthode non autorisée.", { status: 405 });
}
