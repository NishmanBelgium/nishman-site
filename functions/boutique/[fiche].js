/* ==========================================================================
   FICHE PRODUIT — une adresse par référence, rendue par le serveur.

   Google Shopping demande une page d'arrivée par article, et sur cette page
   le prix TTC particulier doit être le plus visible, et déclaré dans les
   données structurées de l'en-tête. Un prix pro peut y figurer, à condition
   d'être visuellement secondaire — c'est ce que fait le lien discret vers
   l'espace professionnel, en bas de la fiche.

   Pas de fenêtre d'accueil ici : une fenêtre qui masque le produit est un
   motif de refus. Le choix professionnel / particulier reste à la porte
   d'entrée du site, où Google n'envoie personne.
   ========================================================================== */

import { parSlug, catalogue, echapper, euros, origine } from "../_boutique.js";
import { ENTETES_SECURITE, CSP_PAGE } from "../_commun.js";
import { REGLES } from "../_calcul_b2c.js";
import { FAMILLES, ODEURS, slugFamille, pied } from "./famille/[nom].js";
import { remiseActive as decembreActif, fetesActives } from "../_promo_decembre.js";
import { remiseActive as soldesActifs } from "../_promo_soldes.js";
import { disponibiliteUnitaire, INDISPONIBLES } from "../_stock.js";
import { galerie, notes, echelle, choixLangue, langueDe, mots, planches, conseils, traductions, traducteur, traduireHtml, ranger, numero } from "./_galerie.js";

/* LA MENTION SOUS LE PRIX NOMME L'OPÉRATION EN COURS, ET SA DATE DE FIN.
 *
 * Elle disait « Black Friday … jusqu'au 30 novembre » en dur. Une fiche
 * remisée en décembre aurait donc annoncé une offre finie et une date
 * passée, sous un prix bien réel : c'est une annonce de réduction fausse,
 * et c'est exactement le genre de détail qu'une opération suivante oublie.
 *
 * Le prix lui-même ne vient pas d'ici : `catalogue()` l'a déjà remisé.
 * Cette fonction ne choisit que le mot. Hors opération, le bloc n'est pas
 * rendu du tout, puisqu'il n'y a pas de `ttc_plein`. */
function operationEnCours() {
  if (soldesActifs()) return "Offre de janvier";
  if (fetesActives()) return "Offre des fêtes";
  return decembreActif() ? "Offre de décembre" : "Black Friday";
}

/* La date de fin suit le palier : −25 % s'arrête le 25 (on revient ensuite
   à −20 % jusqu'au 31). Annoncer « jusqu'au 31 » sous un −25 % serait faux. */
function finOperation() {
  if (soldesActifs()) return "jusqu'au 30 janvier";
  if (fetesActives()) return "jusqu'au 31 décembre";
  return decembreActif() ? "jusqu'au 31 décembre" : "jusqu'au 30 novembre";
}

const DESCRIPTION_MAX = 155;
const VOISINS_MAX = 4;

/* Les autres produits de la même famille.
 *
 * Quatre, pas davantage : une fiche sert à décider d'un produit, pas à
 * en proposer douze. Et on prend les voisins immédiats dans l'ordre de
 * la famille plutôt que les quatre premiers, sans quoi toutes les fiches
 * d'une même famille renverraient vers les mêmes quatre têtes de liste.
 *
 * Le tri compte les chiffres comme des nombres. Sans cela « NO:10 » se
 * range entre « NO:1 » et « NO:2 », et la cologne no:12 se retrouve
 * voisine des no:2 et no:3 au lieu des no:11 et no:16. */
function voisins(liste, p) {
  const meme = liste
    .filter((x) => x.famille === p.famille)
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), "fr", { numeric: true }));
  const i = meme.findIndex((x) => x.ean === p.ean);
  if (i < 0) return meme.slice(0, VOISINS_MAX);
  const avant = meme.slice(0, i);
  const apres = meme.slice(i + 1);
  const pris = [];
  let g = avant.length - 1;
  let d = 0;
  while (pris.length < VOISINS_MAX && (g >= 0 || d < apres.length)) {
    if (d < apres.length) pris.push(apres[d++]);
    if (pris.length < VOISINS_MAX && g >= 0) pris.unshift(avant[g--]);
  }
  return pris;
}

/* Les données structurées, en JSON-LD.
 *
 * La fiche portait déjà un balisage itemprop, correct mais limité : on ne
 * peut pas y loger proprement une politique de retour ou des frais de port
 * sans alourdir le HTML visible. Et surtout, deux descriptions du même
 * produit sur une même page — l'une en itemprop, l'autre en JSON-LD —
 * risquent d'être lues comme deux produits. Une seule source, donc, et
 * c'est celle que Google préfère.
 *
 * Ce qui a été ajouté au passage, et qui manquait :
 *
 * - priceValidUntil, sans quoi Google signale le prix comme périmé. Fixé
 *   à quatre-vingt-dix jours, recalculé à chaque rendu plutôt qu'écrit en
 *   dur : une date gelée finit toujours par passer.
 * - la politique de retour. Quatorze jours, frais de renvoi à la charge
 *   du client : c'est ce que disent les conditions de vente, et c'est ce
 *   que le balisage doit dire aussi.
 * - les frais de port. On annonce le tarif payant, pas la gratuité au-delà
 *   de 29,90 € : il n'existe pas de propriété fiable pour exprimer un
 *   seuil, et il vaut mieux sous-promettre que l'inverse.
 * - le fil d'Ariane, qui fait apparaître « nishman.be › Boutique › produit »
 *   sous le résultat au lieu de l'adresse brute.
 */
function donneesStructurees(p, base, url, image, nom, desc, dispo) {
  const dans90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

  const produit = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: nom,
    description: resume(desc),
    image: [image],
    sku: p.ean,
    gtin13: p.ean,
    brand: { "@type": "Brand", name: "NISHMAN" },
    offers: {
      "@type": "Offer",
      url: url,
      price: Number(p.ttc).toFixed(2),
      priceCurrency: "EUR",
      priceValidUntil: dans90,
      availability: "https://schema.org/" + dispo,
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: "NBD Distribution SRL" },
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: REGLES.pays,
        returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: 14,
        returnMethod: "https://schema.org/ReturnByMail",
        returnFees: "https://schema.org/ReturnFeesCustomerResponsibility",
      },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: {
          "@type": "MonetaryAmount",
          value: Number(REGLES.port).toFixed(2),
          currency: "EUR",
        },
        shippingDestination: REGLES.pays.map((pays) => ({
          "@type": "DefinedRegion", addressCountry: pays,
        })),
        deliveryTime: {
          "@type": "ShippingDeliveryTime",
          handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 2, unitCode: "DAY" },
          transitTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 5, unitCode: "DAY" },
        },
      },
    },
  };
  if (p.famille) produit.category = p.famille;

  const fil = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Boutique", item: base + "/boutique/" },
      { "@type": "ListItem", position: 2, name: nom, item: url },
    ],
  };

  /* Le chevron fermant doit être neutralisé : « </script> » dans une
     valeur refermerait la balise et le reste de la fiche deviendrait du
     texte. On échappe tous les chevrons ouvrants, ce qui règle la
     question une fois pour toutes. */
  return JSON.stringify([produit, fil]).replace(/</g, "\\u003c");
}

function resume(texte) {
  const t = String(texte || "").replace(/\s+/g, " ").trim();
  if (t.length <= DESCRIPTION_MAX) return t;
  const coupe = t.slice(0, DESCRIPTION_MAX);
  const espace = coupe.lastIndexOf(" ");
  return (espace > 80 ? coupe.slice(0, espace) : coupe).trim() + "…";
}

/* La charge utile de l'évènement « vue de fiche », prête à être insérée
   dans une balise script. JSON.stringify échappe ce qu'il faut pour du
   JavaScript ; reste à neutraliser la seule séquence qui fermerait la
   balise par surprise. */
function donneesVue(p, nom) {
  return JSON.stringify({
    content_type: "product",
    content_ids: [String(p.ean)],
    content_name: nom,
    value: Number(Number(p.ttc).toFixed(2)),
    currency: "EUR",
  }).replace(/</g, "\\u003c");
}

/* ==========================================================================
   LE TITRE ET LA DESCRIPTION DE RECHERCHE

   Ce que les fiches portaient jusqu'ici : « MATTE PASTE ARGAN M1 —
   NISHMAN » comme titre, et la description du produit comme description de
   recherche. Deux défauts, mesurés sur le catalogue du 29 novembre 2026 :

   1. Le titre ne contient aucun mot français. Personne ne tape « matte
      paste argan m1 » sans connaître déjà la référence — et quelqu'un qui
      la connaît déjà nous trouve de toute façon. Les requêtes qui amènent
      un client neuf sont « cire coiffante mate », « poudre volume cheveux »,
      « eau de cologne barbier ». Aucune n'était dans un titre de fiche.

   2. Les descriptions sont partagées entre références sœurs : 125 articles
      pour 87 textes distincts. Dix Aqua Wax portaient mot pour mot la même
      description, huit Mat Wax une autre, huit poudres une troisième. Pour
      Google, dix pages qui se décrivent de façon identique sont dix pages
      dont neuf ne méritent pas d'être montrées.

   Le remède tient en une règle : CE QUI DISTINGUE D'ABORD, CE QUI EST
   COMMUN ENSUITE. Le nom exact et la contenance ouvrent la description, le
   texte de gamme la termine — et c'est la fin qui est coupée à l'affichage,
   pas le début.
   ========================================================================== */

/* Le mot français qui dit ce que l'objet EST. Il manque partout dans les
   noms d'usine, qui sont anglais et techniques. Les libellés reprennent
   ceux des pages de famille, pour que le site tienne un seul vocabulaire —
   « eau de Cologne » et jamais « après-rasage », entre autres. */
const TYPE_FAMILLE = {
  "Mat Wax": "Cire coiffante mate",
  "Aqua Wax": "Cire coiffante à l'eau",
  "Spider": "Cire fibreuse effet toile",
  "Gels & Mousses": "Gel coiffant",
  "Poudres coiffantes": "Poudre coiffante volumatrice",
  "Crèmes & Brillantine": "Crème coiffante",
  "Colognes 400 ml": "Eau de Cologne",
  "Colognes 100 ml": "Eau de Cologne",
  "Cream Cologne": "Cologne crème 2 en 1",
  "Rasage": "Rasage",
  "Soins barbe": "Soin de la barbe",
  "Shampoings & Après-shampoings": "Shampoing",
  "Coloration": "Coloration cheveux",
  "Crème & Bien-être": "Crème de soin",
  "Coffrets": "Coffret",
  "Consommables": "Consommable de salon",
};

/* Quelques articles démentent leur famille. On ne corrige que ce qu'on sait
   lire dans le nom : inventer un type est pire que d'en rester au type de
   la famille. */
const TYPE_NOM = [
  [/CONDITIONER|APRES[- ]SHAMPOING|APRÈS[- ]SHAMPOING/i, "Après-shampoing"],
  [/\bMOUSSE\b|\bFOAM\b/i, "Mousse coiffante"],
  [/\bSPRAY\b.*\bCOLOGNE\b|\bCOLOGNE\b.*\bSPRAY\b/i, "Eau de Cologne en spray"],
  [/\bBEARD OIL\b|HUILE.*BARBE/i, "Huile à barbe"],
  [/\bSHAVING\b|\bRASOIR\b|MOUSSE À RASER/i, "Rasage"],
  [/\bCAPE\b/i, "Cape de coupe"],
  [/NETTOYANT TONDEUSE|CLIPPER|SHAVER CLEANER/i, "Entretien de tondeuse"],
  [/EASY WAX|CIRE DURE/i, "Cire d'épilation"],
];

export function typeProduit(p) {
  const nom = String(p.nom_court || p.nom || "");
  for (const [motif, mot] of TYPE_NOM) if (motif.test(nom)) return mot;
  return TYPE_FAMILLE[p.famille] || "";
}

/* La contenance, écrite comme on l'écrit en français : « 150 ml », pas
   « 150 ML ». Les contenances qui ne sont pas une mesure — « COFFRET 5
   PIÈCES » — sont rendues telles quelles en casse normale. */
export function contenance(volume) {
  const v = String(volume || "").trim();
  if (!v) return "";
  const m = /^(\d+(?:[.,]\d+)?)\s*(ml|l|cl|g|gr|kg)$/i.exec(v);
  if (m) return m[1].replace(",", ".") + " " + m[2].toLowerCase().replace("gr", "g");
  return v.charAt(0) + v.slice(1).toLowerCase();
}

/* Google n'affiche qu'une soixantaine de caractères d'un titre, et réécrit
   ceux qu'il juge trop longs. On construit donc du plus utile au moins
   utile, et on laisse tomber par la fin plutôt que de couper un mot au
   milieu : d'abord le type français et la marque, qui portent la requête,
   puis le nom exact, qui porte la reconnaissance, puis la contenance. */
const TITRE_CONFORT = 62;

/* Les noms d'usine sont en capitales. Dans une page, la feuille de style
   décide ; dans un résultat de recherche, les capitales partent telles
   quelles et Google réécrit volontiers un titre qu'il juge criard. On les
   adoucit donc, avec trois réserves :

   - tout ce qui porte un chiffre reste intact : M1, 5+, NO:00, 5in1,
     P5+ sont des références, pas des mots ;
   - les mots d'une ou deux lettres restent intacts : ce sont des sigles
     (BG) ou des signes (&, +), et « Bg » ne veut rien dire ;
   - les particules françaises redescendent en minuscules dès qu'elles ne
     sont pas en tête, sans quoi « EAU DE COLOGNE » donnerait « Eau De
     Cologne » et « HUILE À BARBE » donnerait « Huile À Barbe ».

   Relevé sur le catalogue du 29 novembre : les seuls mots courts sont WAX,
   GEL, SEA, ONE, EAU, OIL, GUM, WEB, SUN, NEZ, DE, À, NO, BG — aucun n'est
   un sigle qui aurait besoin de ses capitales, sauf les deux derniers. */
const PARTICULES = new Set([
  "de", "des", "du", "d'", "à", "a", "au", "aux", "et", "en",
  "la", "le", "les", "un", "une", "pour", "sur", "par",
]);

function casseDouce(texte) {
  return String(texte || "").split(" ").map((mot, i) => {
    if (!mot) return mot;
    if (/\d/.test(mot)) return mot;
    if (!/\p{L}/u.test(mot)) return mot;
    const bas = mot.toLowerCase();
    if (i > 0 && PARTICULES.has(bas)) return bas;
    if (mot.length <= 2) return mot;
    /* On met en capitale la première LETTRE, pas le premier caractère :
       « (KERATIN » commence par une parenthèse, et « ( ».toUpperCase()
       ne fait rien — le mot repartait alors tout en minuscules. */
    const j = mot.search(/\p{L}/u);
    return mot.slice(0, j) + mot.charAt(j).toUpperCase() + mot.slice(j + 1).toLowerCase();
  }).join(" ");
}

/* Sans accents ni casse, pour comparer un type à un nom. */
function nu(t) {
  return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/* Répéter le type quand le nom le dit déjà donnait « Coffret NISHMAN
   COFFRET SOIN BARBE — Coffret 5 pièces ». */
function typeUtile(p, nom) {
  const type = typeProduit(p);
  if (!type) return "";
  const premier = nu(type).split(" ")[0];
  return premier && nu(nom).includes(premier) ? "" : type;
}

export function titreSeo(p) {
  const nom = casseDouce(p.nom_court || p.nom || "");
  const type = typeUtile(p, nom);
  const vol = contenance(p.volume);
  const enTete = type ? type + " NISHMAN" : "NISHMAN";

  const complet = [enTete, nom, vol && "— " + vol].filter(Boolean).join(" ");
  if (complet.length <= TITRE_CONFORT) return complet;

  const sansVolume = [enTete, nom].filter(Boolean).join(" ");
  if (sansVolume.length <= TITRE_CONFORT) return sansVolume;

  /* Le nom seul reste préférable à un type tronqué : c'est lui que tape
     quelqu'un qui cherche cette référence précise. */
  const court = nom + " — NISHMAN";
  return court.length <= 70 ? court : nom;
}

/* La description de recherche. Ce qui distingue en tête, le texte de gamme
   ensuite. Le nom court est unique sur les 125 articles — vérifié — donc
   deux fiches sœurs ne peuvent plus se présenter de la même façon. */
export function descriptionSeo(p, desc, odeur) {
  const nom = casseDouce(p.nom_court || p.nom || "");
  const vol = contenance(p.volume);

  const tete = [nom, vol].filter(Boolean).join(", ") + ".";
  const parfum = odeur ? " Inspiré par " + odeur.toLowerCase() + "." : "";
  const corps = String(desc || "").replace(/\s+/g, " ").trim();

  return resume([tete + parfum, corps].filter(Boolean).join(" "));
}

/* --- Le catalogue produit de l'usine ------------------------------------
 *
 * Mode d'emploi, pyramide olfactive et précautions, traduits du document
 * « NISHMAN Ürün Bilgileri Kataloğu » reçu le 29 novembre 2026. Ce fichier
 * ne contient AUCUNE composition : le document source est compilé à partir
 * des visuels produit et n'est pas une liste INCI. Une composition ne peut
 * venir que de l'emballage réel ou du dossier d'information produit.
 *
 * Seules les références appariées avec certitude y figurent. Un mode
 * d'emploi posé sur le mauvais produit est pire que pas de mode d'emploi,
 * et certains portent une précaution d'emploi.
 *
 * Le chargement ne lève jamais : une fiche doit sortir même si ce fichier
 * manque. Elle ressemblera alors à ce qu'elle était avant. */
let usineCache = null;
let usineExpire = 0;

async function fichesUsine(request) {
  if (usineCache && Date.now() < usineExpire) return usineCache;
  try {
    const r = await fetch(new URL("/assets/data/fiches-usine.json", request.url));
    if (!r.ok) throw new Error("fiches usine injoignables");
    const tout = await r.json();
    usineCache = (tout && tout.fiches) || {};
  } catch (e) {
    usineCache = {};
  }
  usineExpire = Date.now() + 10 * 60 * 1000;
  return usineCache;
}

function page(p, base, indexable, autres, enStock, usine, extra = {}) {
  const l = extra.l || "fr";
  const u = mots(l);
  const pl = extra.pl || {};
  const planche = (pl.produits || {})[String(p.ean)];
  const t = extra.t || ((x) => x);
  const conseil = extra.conseil && t(extra.conseil.accroche) !== extra.conseil.accroche || l === "fr" ? extra.conseil : null;
  const suf = l === "fr" ? "" : "?l=" + l;
  const url = base + "/boutique/" + p.slug + "/";
  const slugFam = slugFamille(p.famille);
  const fam = slugFam ? FAMILLES[slugFam] : null;
  const lienFam = slugFam ? "/boutique/famille/" + slugFam + "/" : "/boutique/";
  const odeur = ODEURS[String(p.ean)];
  const image = base + "/assets/img/products/" + p.image;
  const nom = p.nom_court || p.nom;
  const desc = p["desc_" + l] || p.desc_fr || "";
  /* La disponibilité annoncée doit être la MÊME que celle du flux Google :
     Google lit la page d'arrivée pour vérifier le flux, et refuse l'article
     quand les deux se contredisent. Les deux passent donc par `_stock.js`.
     `enStock` vaut null quand le relevé n'a rien donné — on annonce alors
     « en stock », comme avant, plutôt que d'inventer une rupture. */
  const dispo = p.bientot ? "PreOrder" : (enStock === false ? "OutOfStock" : "InStock");
  const titre = titreSeo(p);
  const descSeo = descriptionSeo(p, desc, odeur);

  return `<!doctype html>
<html lang="${l}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${echapper(titre)}</title>
<meta name="description" content="${echapper(descSeo)}" />
<link rel="canonical" href="${echapper(url)}" />${indexable ? "" : `
<!-- Pas encore indexable : les fiches n'ouvrent à Google qu'une fois le flux,
     la porte d'entrée et le plan du site en place. Interrupteur côté
     Cloudflare : variable INDEXER_BOUTIQUE = oui. -->
<meta name="robots" content="noindex, nofollow" />`}
<meta property="og:type" content="product" />
<meta property="og:site_name" content="Nishman — NBD Distribution Belgium" />
<meta property="og:title" content="${echapper(titre)}" />
<meta property="og:description" content="${echapper(descSeo)}" />
<meta property="og:image" content="${echapper(image)}" />
<meta property="og:url" content="${echapper(url)}" />
<meta property="og:locale" content="fr_BE" />
<meta name="twitter:card" content="summary_large_image" />
<meta property="product:price:amount" content="${Number(p.ttc).toFixed(2)}" />
<meta property="product:price:currency" content="EUR" />
<meta property="product:availability" content="${dispo === "InStock" ? "in stock" : "out of stock"}" />
<script type="application/ld+json">${donneesStructurees(p, base, url, image, nom, desc, dispo)}</script>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet"
  href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Manrope:wght@400;500;600;700&display=swap" />
<link rel="stylesheet" href="/assets/css/base.css?v=355" />
<link rel="stylesheet" href="/assets/css/boutique.css?v=453" />
<link rel="stylesheet" href="/assets/css/consentement.css?v=359" />
<link rel="stylesheet" href="/assets/css/promo-bf.css?v=418" />
<link rel="stylesheet" href="/assets/css/promo-soldes.css?v=3" />
<link rel="stylesheet" href="/assets/css/galerie.css?v=8" />
<style>
  .fiche-page { max-width: 1040px; margin: 0 auto; padding: 24px 16px 72px;
                display: grid; gap: 32px; grid-template-columns: 1fr; }
  @media (min-width: 820px) { .fiche-page { grid-template-columns: 1fr 1fr; gap: 48px; align-items: start; } }
  .fiche-visuel { background: #F7F7F7; border-radius: 16px; overflow: hidden; }
  .fiche-visuel img { width: 100%; height: auto; display: block; }
  .fiche-fam { text-transform: uppercase; letter-spacing: .08em; font-size: .75rem;
               color: #8a8070; margin-bottom: 8px; }
  .fiche-titre { font-family: "Space Grotesk", system-ui, sans-serif; font-weight: 700;
                 font-size: clamp(1.5rem, 4vw, 2.1rem); line-height: 1.15; margin: 0 0 4px; }
  .fiche-volume { color: #8a8070; margin-bottom: 18px; }
  .fiche-prix { font-family: "Space Grotesk", system-ui, sans-serif; font-weight: 700;
                font-size: 2rem; line-height: 1.1; }
  .fiche-prix-note { font-size: .8rem; color: #8a8070; margin-top: 2px; }
  .fiche-achat { display: flex; gap: 10px; align-items: center; margin: 20px 0 24px; flex-wrap: wrap; }
  .fiche-qte { display: inline-flex; align-items: center; border: 1px solid #ddd6c4;
               border-radius: 10px; overflow: hidden; }
  .fiche-qte button { border: 0; background: none; font: inherit; font-size: 1.1rem;
                      width: 38px; height: 44px; cursor: pointer; }
  .fiche-qte span { min-width: 34px; text-align: center; font-variant-numeric: tabular-nums; }
  .fiche-texte { line-height: 1.65; white-space: pre-line; }
  .fiche-pro { margin-top: 28px; padding-top: 16px; border-top: 1px solid #e6e0d2;
               font-size: .85rem; color: #8a8070; }
  .fiche-pro a { color: #8a8070; }
  .fiche-dispo { font-size: .85rem; color: #8a8070; margin-top: 10px; }

  .fiche-fil { font-size: .8rem; color: #8a8070; margin-bottom: 12px; }
  .fiche-fil a { color: #8a8070; text-decoration: none; }
  .fiche-fil a:hover { color: var(--encre); text-decoration: underline; }
  .fiche-fil span { margin: 0 7px; color: #c3bbab; }

  .fiche-bloc { margin-top: 26px; }
  .fiche-bloc h2 { font-family: var(--titre); font-weight: 800; font-stretch: 86%;
                   text-transform: uppercase; letter-spacing: .06em; font-size: .78rem;
                   color: #8a8070; margin: 0 0 8px; }
  .fiche-bloc p { margin: 0; line-height: 1.55; }
  .fiche-pyramide { margin: 0; display: grid; grid-template-columns: auto 1fr;
                    gap: 4px 14px; align-items: baseline; }
  .fiche-pyramide dt { font-family: var(--titre); font-weight: 700; font-size: .7rem;
                       text-transform: uppercase; letter-spacing: .06em; color: #8a8070;
                       white-space: nowrap; }
  .fiche-pyramide dd { margin: 0; }
  .fiche-precautions { margin-top: 24px; font-size: .82rem; line-height: 1.5; color: #6b6355; }
  .fiche-precautions b { color: #4a443a; }
  .fiche-odeur { display: flex; gap: 14px; align-items: center; margin-top: 22px;
                 padding: 12px; border-radius: 12px; background: #0b0b0c; }
  .fiche-odeur img { width: 76px; height: 76px; border-radius: 8px; object-fit: cover;
                     flex: 0 0 auto; display: block; }
  .fiche-odeur b { display: block; font-family: var(--titre); font-weight: 700; font-size: .625rem;
                   letter-spacing: .26em; text-transform: uppercase; color: var(--orange);
                   margin-bottom: 5px; }
  .fiche-odeur span { display: block; font-family: var(--titre); font-weight: 800; font-stretch: 86%;
                      font-size: .95rem; line-height: 1.25; text-transform: uppercase; color: #fff; }

  .fiche-suite { border-top: 1px solid var(--gris); padding: var(--e7) 0 var(--e8); }
  .fiche-suite h2 { font-size: var(--t-sous); margin: 0 0 var(--e5); }
  .fiche-voisins { display: grid; gap: var(--e4); grid-template-columns: 1fr 1fr; }
  @media (min-width: 720px) { .fiche-voisins { grid-template-columns: repeat(4, 1fr); } }
  .voisin { display: block; text-decoration: none; color: inherit; }
  .voisin-img { display: grid; place-items: center; aspect-ratio: 1/1; overflow: hidden;
                background: #F7F7F7; border-radius: var(--r-objet);
                transition: background .22s ease; }
  .voisin-img img { max-width: 100%; max-height: 100%; width: auto; height: auto;
                    object-fit: contain; }
  .voisin-nom { display: block; font-family: var(--titre); font-stretch: 86%; font-weight: 700;
                font-size: .8125rem; line-height: 1.25; margin: var(--e3) 0 2px; }
  .voisin-prix { display: block; font-size: .8125rem; color: var(--encre-douce); }
  .fiche-suite-tout { margin: var(--e5) 0 0; font-size: var(--t-petit); }
  .fiche-suite-tout a { color: var(--orange-fonce); font-weight: 600; }
</style>
</head>
<body>

<div class="ruban">
  ${u.ruban} <b>${euros(REGLES.franco)}</b> · ${u.expedie} · ${u.pays}
</div>

<header class="bar">
  <div class="wrap bar-in">
    <a class="logo" href="/boutique/${suf}" aria-label="Nishman, accueil"><img src="/assets/img/nishman.svg" alt="Nishman" width="188" height="100" /></a>
    <div class="bar-sp"></div>
    <a class="pill" href="/"><span class="long">${u.accueil}</span><span class="court">${u.accueil}</span></a>
    <a class="pill pill-gold" href="/boutique/${suf}#panier">${u.panier}</a>
  </div>
</header>

<main class="fiche-page">
  ${galerie(p, pl, l)}

  <div class="fiche-corps">
    <!-- Les données que Google lit sont désormais en JSON-LD, dans
         l'en-tête. Elles y sont complètes — politique de retour, frais de
         port, fil d'Ariane — là où le balisage itemprop obligeait à les
         faire entrer dans le HTML visible, au prix de blocs cachés qui
         décalaient la mise en page. -->

    <!-- Le fil d'Ariane était déclaré à Google depuis le lot 318, mais
         invisible à l'écran : le visiteur arrivé d'une recherche n'avait
         qu'un « ← Toute la boutique » qui le renvoyait aux 125
         références. Il voit maintenant sa famille, et peut y monter. -->
    <div class="fiche-tete"><nav class="fiche-fil" aria-label="Fil d'Ariane">
      <a href="/boutique/${suf}">${u.boutique}</a>
      <span aria-hidden="true">›</span>
      <a href="${echapper(lienFam)}">${echapper(fam ? fam.nom : p.famille || "Catalogue")}</a>
    </nav>${choixLangue(l, p.slug)}</div>
    <h1 class="fiche-titre">${echapper(nom)}</h1>
    <div class="fiche-volume">${echapper(p.volume || "")}</div>
${extra.autreTaille ? `    <div class="tailles"><span aria-current="true">${echapper(contenance(p.volume))}</span><a href="/boutique/${echapper(extra.autreTaille.slug)}/${suf}">${echapper(contenance(extra.autreTaille.volume))} · ${euros(extra.autreTaille.ttc)}</a></div>` : ""}

    <div>
      <div class="fiche-prix">${p.ttc_plein
        ? `<s class="prix-plein">${euros(p.ttc_plein)}</s> <span class="prix-promo">${euros(p.ttc)}</span>`
        : euros(p.ttc)}</div>
      <div class="fiche-prix-note">${p.ttc_plein
        ? `${operationEnCours()} · −${Math.round(p.promo * 100)} % ${finOperation()} · ${soldesActifs() ? "prix de base" : "prix de référence"} ${euros(p.ttc_plein)}`
        : u.prix}</div>
    </div>

    ${p.bientot
      ? `<div class="fiche-dispo">${u.bientot}</div>`
      : INDISPONIBLES.has(String(p.ean)) ? `<div class="fiche-dispo">${u.indispo}</div>`
      : `<div class="fiche-achat">
      <div class="fiche-qte">
        <button type="button" id="moins" aria-label="Retirer un article">−</button>
        <span id="qte">1</span>
        <button type="button" id="plus" aria-label="Ajouter un article">+</button>
      </div>
      <button class="pill pill-gold" id="ajouter" data-ean="${echapper(p.ean)}">${u.ajouter}</button>
      <span class="fiche-dispo" id="ajout-msg" hidden>Ajouté au panier.</span>
    </div>`}

    ${conseil ? `<p class="fiche-accroche">${echapper(conseil.accroche)}</p>` : `<div class="fiche-texte">${echapper(desc)}</div>`}
    ${notes(planche, l)}
${conseil ? `
    <div class="fiche-bloc"><h2>${u.emploi}</h2><p>${echapper(conseil.emploi)}</p></div>
    <div class="fiche-bloc"><h2>${echapper(conseil.titre)}</h2><p>${echapper(conseil.texte)}</p></div>
    <div class="fiche-bloc"><h2>${u.choisir}</h2><p>${echapper(conseil.choisir)}</p></div>` : ""}
    ${echelle(p, extra.famille || [], pl, l)}
${!conseil && usine && usine.mode_emploi ? `
    <!-- Le mode d'emploi vient du catalogue produit de l'usine, traduit.
         C'est la question que les salons posaient le plus souvent, et à
         laquelle la fiche ne répondait pas. -->
    <div class="fiche-bloc">
      <h2>Mode d'emploi</h2>
      <p>${echapper(usine.mode_emploi)}</p>
    </div>` : ""}
${usine && usine.notes ? `
    <div class="fiche-bloc">
      <h2>La fragrance</h2>
      <dl class="fiche-pyramide">${Object.keys(usine.notes).map((etage) => `
        <dt>${echapper(etage)}</dt><dd>${echapper(usine.notes[etage].map(t).join(", "))}</dd>`).join("")}
      </dl>
    </div>` : ""}
${odeur ? `
    <!-- L'inspiration de la fragrance, avec la matière qui la porte.
         C'est le même couple image + mot que sur la page de famille :
         le visiteur qui a cliqué depuis la famille retrouve exactement
         ce qui l'a fait cliquer. -->
    <div class="fiche-odeur">
      <img src="/assets/img/odeurs/${echapper(p.ean)}.webp" alt="" aria-hidden="true"
           width="512" height="512" loading="lazy" decoding="async" />
      <div><b>Inspiré par</b><span>${echapper(odeur)}</span></div>
    </div>` : ""}

${usine && usine.precautions ? `
    <p class="fiche-precautions"><b>Précautions d'emploi.</b> ${echapper(usine.precautions)}</p>` : ""}

    ${`<p class="fiche-pro">Vous êtes coiffeur ou barbier ?
      <a href="/">Le catalogue professionnel passe par l'accueil</a> — vente
      au carton, facture et livraison.</p>`}
  </div>
</main>
${autres.length ? `
<!-- Les voisins de rayon. Une fiche sans sortie latérale oblige le
     visiteur à revenir en arrière pour comparer, et beaucoup ne
     reviennent pas. -->
<section class="fiche-suite" aria-labelledby="fiche-suite-titre">
  <div class="wrap">
    <h2 id="fiche-suite-titre">${u.famille}</h2>
    <div class="fiche-voisins fiche-gamme">
      ${autres.map((v) => `<a class="voisin" href="/boutique/${echapper(v.slug)}/${suf}">
        <span class="voisin-img"><img src="/assets/img/products/${echapper(v.image)}"
              alt="${echapper(v.nom)}" width="600" height="600" loading="lazy" decoding="async" /></span>
        <span class="voisin-nom">${echapper(v.nom_court || v.nom)}</span>
        <span class="voisin-prix">${v.bientot ? u.bientot
          : (v.ttc_plein ? `<s>${euros(v.ttc_plein)}</s> ${euros(v.ttc)}` : euros(v.ttc))}</span>
      </a>`).join("\n      ")}
    </div>
    <p class="fiche-suite-tout"><a href="${echapper(lienFam)}">${u.tout} ${echapper(t(fam ? fam.nom : p.famille || ""))} →</a></p>
  </div>
</section>` : ""}

${pied()}

${p.bientot || INDISPONIBLES.has(String(p.ean)) ? "" : `<div class="achat-colle" id="achat-colle" hidden>
  <span><b>${echapper(nom)}</b><em>${euros(p.ttc)}</em></span>
  <button type="button" class="pill pill-gold" id="ajouter-colle">${u.ajouter}</button>
</div>`}
<script>
(function () {
  /* La barre d'achat suit le lecteur dès que le vrai bouton sort de l'écran.
     Elle clique sur LUI : une seule logique de panier, jamais deux. */
  var vrai = document.getElementById("ajouter"), colle = document.getElementById("achat-colle");
  if (!vrai || !colle) return;
  /* Au défilement et non par observateur : un saut rapide par-dessus le bouton
     ne déclenche aucun croisement, et la barre ne serait jamais apparue. */
  function voir() { colle.hidden = vrai.getBoundingClientRect().bottom > 70; }
  addEventListener("scroll", voir, { passive: true }); addEventListener("resize", voir); voir();
  document.getElementById("ajouter-colle").addEventListener("click", function () {
    vrai.click(); this.textContent = "✓"; var b = this; setTimeout(function () { b.textContent = ${JSON.stringify(u.ajouter)}; }, 1400); });
})();
(function () {
  var qte = 1;
  var vue = document.getElementById("qte");
  var bouton = document.getElementById("ajouter");
  if (!bouton) return;
  function afficher() { vue.textContent = qte; }
  document.getElementById("plus").addEventListener("click", function () { qte++; afficher(); });
  document.getElementById("moins").addEventListener("click", function () {
    if (qte > 1) { qte--; afficher(); } });
  bouton.addEventListener("click", function () {
    var ean = bouton.getAttribute("data-ean");
    var panier = {};
    try { panier = JSON.parse(sessionStorage.getItem("nishman-panier") || "{}") || {}; }
    catch (e) { panier = {}; }
    panier[ean] = (panier[ean] || 0) + qte;
    try { sessionStorage.setItem("nishman-panier", JSON.stringify(panier)); } catch (e) {}
    var msg = document.getElementById("ajout-msg");
    if (msg) { msg.hidden = false; msg.textContent = ${l === "fr" ? `qte + " ajouté" + (qte > 1 ? "s" : "") + " au panier."` : `qte + " " + ${JSON.stringify(u.ajoute)}`}; }
  });
})();
</script>
<script src="/assets/js/galerie.js?v=2" defer></script>${l === "fr" ? "" : `
<script src="/assets/js/traduire-page.js?v=4" defer></script>`}
<script src="/assets/js/promo-bf.js?v=423"></script>
<script src="/assets/js/promo-soldes.js?v=5"></script>
<script src="/assets/js/promo-decembre.js?v=422"></script>
<script src="/assets/js/mesure.js?v=391" defer></script>
<script src="/assets/js/consentement.js?v=394" defer></script>
<script>
/* La vue de fiche, pour la mesure publicitaire. Elle attend que le
   module de consentement soit chargé — « defer » garantit l'ordre, mais
   pas que le visiteur ait déjà répondu : si ce n'est pas le cas, le
   module ignore l'appel, et c'est exactement ce qu'on veut.

   Les données passent par JSON.stringify et non par echapper() : cette
   dernière protège du HTML, pas du JavaScript. Un nom comme « AQUA
   D'ASIL » en ressortirait avec son apostrophe transformée en entité,
   visible telle quelle dans le rapport Meta. */
window.addEventListener("load", function () {
  if (!window.nishmanConsentement) return;
  window.nishmanConsentement.evenement("ViewContent", ${donneesVue(p, nom)});
});
</script>
</body>
</html>`;
}

/* Les adresses de /boutique/ qui ne sont PAS des fiches produit.
 *
 * Cette fonction répond à tout ce qui ressemble à /boutique/quelque-chose/,
 * y compris aux vraies pages posées à côté d'elle. Chez Cloudflare, une
 * fonction passe avant un fichier statique : /boutique/commander/ tombait
 * donc ici, ne correspondait à aucun produit, et repartait vers la
 * boutique. Le tunnel de commande était inatteignable, et rien dans son
 * code ne pouvait le laisser deviner.
 *
 * On rend donc la main au fichier statique pour ces adresses-là. Toute
 * page ajoutée plus tard sous /boutique/ devra figurer dans cette liste —
 * c'est le prix d'une fonction qui attrape un chemin entier.
 */
const PAGES_RESERVEES = new Set(["commander"]);

export async function onRequestGet({ request, params, env, waitUntil }) {
  const demande = String(params.fiche || "").toLowerCase();
  if (PAGES_RESERVEES.has(demande)) {
    // env.ASSETS sert le fichier statique correspondant. S'il manquait, on
    // préfère un 404 franc à une redirection silencieuse vers la boutique :
    // une page qui disparaît sans rien dire est le défaut qu'on vient de
    // corriger.
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Page introuvable.", { status: 404 });
  }

  const base = origine(request);

  /* Lancé AVANT le catalogue, et attendu tout à la fin.
   *
   * Mesuré en production le 29 novembre : enchaîné après le catalogue, ce
   * second fichier ajoutait une centaine de millisecondes à chaque fiche
   * enrichie — 85 ms sans, 200 ms avec. Le cache de dix minutes ne sert à
   * rien ici : les instances Cloudflare sont nombreuses et froides, chacune
   * refait la lecture. Les deux fichiers ne dépendent pas l'un de l'autre,
   * donc les deux attentes se recouvrent et la seconde devient gratuite. */
  const usinePromesse = fichesUsine(request);
  const l = langueDe(request);
  const enrichi = Promise.all([planches(request), conseils(request), l === "fr" ? null : traductions(request)]);

  let trouve;
  try { trouve = await parSlug(request, params.fiche); }
  catch (e) { return new Response("Boutique momentanément indisponible.", { status: 503 }); }

  if (!trouve) {
    return new Response(null, { status: 302, headers: { location: "/boutique/" } });
  }
  if (!trouve.exact) {
    return new Response(null, {
      status: 301,
      headers: { location: "/boutique/" + trouve.produit.slug + "/" + new URL(request.url).search },
    });
  }

  const indexable = String((env && env.INDEXER_BOUTIQUE) || "").trim().toLowerCase() === "oui";

  /* Les voisins de rayon sont un agrément, pas la fiche. Si le catalogue
     ne répond pas, la fiche sort quand même : un prix et un bouton
     d'achat valent mieux qu'une page d'erreur. */
  let autres = [], famille = [];
  try {
    const liste = await catalogue(request);
    famille = ranger(liste.filter((x) => x.famille === trouve.produit.famille));
    autres = famille.filter((x) => x.ean !== trouve.produit.ean);
  } catch (e) { autres = []; }

  /* Ne lève jamais : `disponibiliteUnitaire` rend null plutôt que d'échouer.
     Une fiche doit sortir même si Odoo ne répond pas. */
  const enStock = await disponibiliteUnitaire(env, trouve.produit.ean, waitUntil);

  const usine = (await usinePromesse)[String(trouve.produit.ean)] || null;
  const [pl, tousConseils, dico] = await enrichi;
  const t = traducteur(dico, l);
  /* La même eau de Cologne dans l'autre taille : les petites et les grandes ont
     chacune leur gamme, ce lien évite qu'elles s'ignorent. */
  let autreTaille = null;
  if (/^Colognes /.test(trouve.produit.famille) && numero(trouve.produit).code) {
    try { autreTaille = (await catalogue(request)).find((x) => /^Colognes /.test(x.famille) && x.famille !== trouve.produit.famille
      && numero(x).code === numero(trouve.produit).code) || null; } catch (e) { /* un agrément */ }
  }
  const extra = { l, t, pl, famille, autreTaille, conseil: tousConseils[String(trouve.produit.ean)] || null };

  const html = page(trouve.produit, base, indexable, autres, enStock, usine, extra);
  return new Response(l === "fr" ? html : traduireHtml(html, t, l), {
    headers: {
      // _headers ne s'applique pas aux pages produites par une fonction.
      ...ENTETES_SECURITE,
      "content-security-policy": CSP_PAGE,
      "content-type": "text/html; charset=utf-8",
      // Un prix doit correspondre au flux Google au centime près : une page
      // gardée une heure en cache afficherait l'ancien prix après une
      // modification, et c'est exactement le motif de refus qu'on cherche à
      // éviter. Le navigateur revérifie à chaque visite, le cache de
      // Cloudflare ne garde la page qu'une minute, et peut servir une version
      // d'au plus dix minutes pendant qu'il la rafraîchit.
      "cache-control": "public, max-age=0, s-maxage=60, stale-while-revalidate=600",
    },
  });
}
