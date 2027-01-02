/* ==========================================================================
   FLUX GOOGLE — le catalogue grand public tel que Merchant Center le lit.

   Format RSS 2.0 avec l'espace de noms g: de Google. Une seule source : le
   même fichier boutique.json qui compose les fiches produit. C'est
   volontaire — un flux alimenté séparément finit toujours par annoncer un
   prix que la page n'affiche plus, et c'est le refus « prix incohérent ».

   Attributs obligatoires repris de la spécification de Google :
   id, title, description, link, image_link, availability, price, brand.
   condition n'est requis que pour l'occasion ; gtin est fortement
   recommandé quand il existe — et il existe, ce sont vos EAN.
   ========================================================================== */

import { catalogue, echapper, origine } from "./_boutique.js";
import { disponibiliteAnnoncee } from "./_stock.js";
import { REGLES } from "./_calcul_b2c.js";

const TITRE_MAX = 150;
const DESC_MAX = 5000;

// Les pays servis, et ce que coûte le port chez chacun. Le tarif plein d'un
// côté, et le seuil de livraison offerte de l'autre (free_shipping_threshold) :
// une ancienne note disait que Merchant Center ne savait pas l'exprimer, c'est
// faux (support.google.com/merchants/answer/14768922, lu le 2/01/2027).
const PAYS = ["BE", "FR", "LU"];
const PORT = "4.95 EUR";
const FRANCO = REGLES.franco.toFixed(2) + " EUR";
// Jours ouvrables : expédié sous 48 h, puis 3 à 5 jours de transport. Sans ces
// délais, Google classe notre livraison « incomplète » en France.
const DELAIS = { min_handling_time: 1, max_handling_time: 2, min_transit_time: 3, max_transit_time: 5 };

/* Shopping préfère le packshot sur fond blanc ; la photo 2027 passe en seconde
   image. Les références entrées fin décembre n'ont que la photo 2027 : elle est
   alors l'image principale. Oublier une ligne ici = fiche refusée par Google ;
   essais/flux-google.test.mjs vérifie que chaque image existe. */
const SANS_PACKSHOT = new Set([
  "8682035084167", "8682035084174", "8682035084198", "8682035084204", "8682035084211", "8682035084228",
  "8682035084235", "8682035084242", "8682035084860", "8684736676061", "8684736676504", "8684736676511",
  "8684736675095", "8682035082248", "8682035081746", "8682035082392", "8682035082378",
]);

/* Catégories Google, relevées dans la taxonomie officielle
   (taxonomy-with-ids). Une catégorie fausse classe mal l'article ;
   l'absence de catégorie laisse Google deviner. On ne renseigne donc
   que ce dont on est sûr. */
const CAT_FAMILLE = {
  "Mat Wax": 1901,                      // Hair Care > Hair Styling Products
  "Aqua Wax": 1901,
  "Spider": 1901,
  "Gels & Mousses": 1901,
  "Poudres coiffantes": 1901,
  "Crèmes & Brillantine": 1901,
  "Colognes 100 ml": 529,
  "Colognes 400 ml": 529,                      // Shaving & Grooming > Aftershave
  "Cream Cologne": 529,
  "Rasage": 528,                        // Shaving & Grooming
  "Soins barbe": 528,
  "Shampoings & Après-shampoings": 2441, // Hair Care > Shampoo & Conditioner
  "Coloration": 2814,                   // Hair Care > Hair Color
  "Crème & Bien-être": 567,             // Cosmetics > Skin Care
  "Coffrets": 473,                      // Cosmetics
};

// Quelques articles ne suivent pas leur famille : une eau de cologne
// n'est pas un après-rasage, une crème pour boucles n'est pas un soin
// du visage, et les consommables de salon n'ont rien de cosmétique.
const CAT_NOM = [
  [/EAU DE COLOGNE|^PARFUM /i, 479],    // Cosmetics > Perfume & Cologne
  [/BOUCLES|CHEVEUX/i, 486],            // Hair Care
  [/CIRE DURE|EASY WAX/i, 4508],        // Shaving & Grooming > Hair Removal > Depilatories
  [/SPATULES/i, 4507],                  // Shaving & Grooming > Hair Removal
  [/NETTOYANT TONDEUSE/i, 6842],        // Hair Clipper & Trimmer Accessories
];

function categorie(p) {
  const nom = String(p.nom_court || p.nom || "");
  for (const [motif, id] of CAT_NOM) if (motif.test(nom)) return id;
  return CAT_FAMILLE[p.famille] || 0;
}

// Le chiffre de contrôle d'un EAN : un code invalide fait refuser l'article.
// Plutôt que d'envoyer un identifiant faux, on l'omet pour cet article-là.
function gtinValide(ean) {
  const e = String(ean || "");
  if (!/^\d+$/.test(e) || ![8, 12, 13, 14].includes(e.length)) return false;
  const corps = e.slice(0, -1).split("").map(Number);
  const somme = corps.reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === Number(e.slice(-1));
}

function couper(t, max) {
  const s = String(t || "").replace(/\s+/g, " ").trim();
  return s.length <= max ? s : s.slice(0, max - 1).trim() + "…";
}

/* Le prix à l'unité de mesure.
 *
 * Google le réclame pour les produits vendus au volume ou au poids, et
 * Merchant Center signale son absence sur chaque référence. Ce n'est pas
 * qu'un avertissement : en Belgique comme en France, le prix au litre ou
 * au kilo doit être affiché à côté du prix de vente pour ce type de
 * produits, et une annonce Shopping qui l'omet part avec un handicap.
 *
 * La base est fixée à 100 — 100 ml, 100 g — parce que c'est l'unité de
 * comparaison usuelle en parfumerie et en cosmétique. Une cologne de
 * 400 ml à 9,90 € s'affiche donc à 2,48 € les 100 ml.
 *
 * Les coffrets, les boîtes de 24 et les références sans contenance ne
 * reçoivent rien : il n'y a pas de volume à rapporter, et inventer une
 * unité serait pire que de se taire.
 */
const MESURE = /^\s*(\d+(?:[.,]\d+)?)\s*(ml|l|cl|g|gr)\s*$/i;

function unitaire(volume) {
  const m = MESURE.exec(String(volume || ""));
  if (!m) return null;
  const valeur = m[1].replace(",", ".");
  const u = m[2].toLowerCase();
  const unite = u === "gr" ? "g" : u;
  const base = unite === "g" ? "100 g" : unite === "ml" ? "100 ml" : null;
  if (!base) return null;
  return { mesure: valeur + " " + unite, base: base };
}

function article(p, base, dispo) {
  const nom = p.nom_court || p.nom;
  const titre = couper(["NISHMAN", nom, p.volume].filter(Boolean).join(" "), TITRE_MAX);
  const lien = base + "/boutique/" + p.slug + "/";
  const photo = base + "/assets/img/products/" + p.image;
  const image = SANS_PACKSHOT.has(String(p.ean)) ? photo : photo.replace("-2027b", "");

  const lignes = [
    "<g:id>" + echapper(p.ean) + "</g:id>",
    "<g:title>" + echapper(titre) + "</g:title>",
    "<g:description>" + echapper(couper(p.desc_fr, DESC_MAX)) + "</g:description>",
    "<g:link>" + echapper(lien) + "</g:link>",
    "<g:image_link>" + echapper(image) + "</g:image_link>",
    ...(photo !== image ? ["<g:additional_image_link>" + echapper(photo) + "</g:additional_image_link>"] : []),
    "<g:availability>" + (dispo === false ? "out_of_stock" : "in_stock") + "</g:availability>",
    "<g:price>" + Number(p.ttc).toFixed(2) + " EUR</g:price>",
    "<g:brand>NISHMAN</g:brand>",
    "<g:condition>new</g:condition>",
  ];
  if (gtinValide(p.ean)) lignes.push("<g:gtin>" + echapper(p.ean) + "</g:gtin>");

  const u = unitaire(p.volume);
  if (u) {
    lignes.push("<g:unit_pricing_measure>" + u.mesure + "</g:unit_pricing_measure>");
    lignes.push("<g:unit_pricing_base_measure>" + u.base + "</g:unit_pricing_base_measure>");
  }

  if (p.famille) lignes.push("<g:product_type>" + echapper(p.famille) + "</g:product_type>");

  const cat = categorie(p);
  if (cat) lignes.push("<g:google_product_category>" + cat + "</g:google_product_category>");

  for (const pays of PAYS) {
    lignes.push(
      "<g:shipping>\n        <g:country>" + pays + "</g:country>" +
      "\n        <g:service>Point relais</g:service>" +
      "\n        <g:price>" + PORT + "</g:price>" +
      Object.entries(DELAIS).map(([k, v]) => `\n        <g:${k}>${v}</g:${k}>`).join("") +
      "\n      </g:shipping>",
      "<g:free_shipping_threshold>\n        <g:country>" + pays + "</g:country>" +
      "\n        <g:price_threshold>" + FRANCO + "</g:price_threshold>\n      </g:free_shipping_threshold>"
    );
  }

  return "<item>\n      " + lignes.join("\n      ") + "\n    </item>";
}

export async function onRequestGet({ request, env, waitUntil }) {
  const base = origine(request);
  let liste;
  try { liste = await catalogue(request); }
  catch (e) { return new Response("Catalogue indisponible.", { status: 503 }); }

  // Un article « bientôt » ne peut pas être mis au panier : le site le
  // refuse. L'annoncer enverrait l'acheteur sur une page où il ne peut
  // rien faire — et « preorder » sans date de mise en vente est de toute
  // façon refusé par Merchant Center. Il reste visible sur la boutique ;
  // il n'entre dans le flux que le jour où on peut l'acheter.
  const vendables = liste.filter((p) => p && p.ean && p.ttc > 0 && !p.bientot);

  /* La disponibilité réelle, et ce qu'on fait quand on ne l'a pas.
   *
   * Jusqu'ici ce flux écrivait « in_stock » en dur pour tout le monde.
   * Annoncer en Shopping un article qu'on ne peut pas livrer, c'est payer
   * un clic pour une déception, puis un avertissement Merchant Center.
   *
   * Quand le relevé n'est pas digne de confiance, `disponibiliteAnnoncee`
   * rend null et on retombe exactement sur l'ancien comportement : tout en
   * stock. La raison est écrite en commentaire dans le flux lui-même —
   * Google les ignore, un humain qui ouvre l'adresse les lit. Un repli
   * silencieux est un repli qu'on ne corrige jamais. */
  const { table: stock, raison } = await disponibiliteAnnoncee(
    env, vendables.map((p) => p.ean), waitUntil
  );
  const dispoDe = (p) => (stock ? (stock[p.ean] || 0) > 0 : null);
  const note = stock
    ? "<!-- disponibilité : relevé Odoo du " + new Date().toISOString() + " -->"
    : "<!-- disponibilité : tout annoncé en stock, " + echapper(raison) + " -->";

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>NISHMAN — Boutique officielle</title>
    <link>${echapper(base)}/boutique/</link>
    <description>Cires, colognes, poudres et soins barbe NISHMAN. Importateur officiel pour la Belgique, la France et le Luxembourg.</description>
    ${note}
    ${vendables.map((p) => article(p, base, dispoDe(p))).join("\n    ")}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      // Merchant Center relit le flux une fois par jour : un quart d'heure
      // de cache suffit, et garantit qu'un prix corrigé le matin part dans
      // la lecture du soir.
      "cache-control": "public, max-age=0, s-maxage=900",
    },
  });
}
