/* ==========================================================================
   PAYER PUBLIC — la commande d'un particulier, puis son paiement.

   Même ordre que côté professionnel, et pour la même raison : la commande
   est créée dans Odoo AVANT que le client n'arrive chez Mollie. Un paiement
   reçu sans commande en face ne se rattrape qu'à la main, en cherchant qui
   a payé quoi à partir d'un montant et d'une heure. Un brouillon sans
   paiement se supprime tout seul.

   Pas de session, pas de compte : c'est une boutique grand public. Mais
   l'absence de compte ne donne aucun droit supplémentaire au navigateur.
   Il envoie des codes-barres, des quantités, une adresse et un point
   relais ; tous les montants sont recalculés ici.

   Le point relais mérite une attention particulière : son identifiant
   vient du sélecteur SendCloud, donc du navigateur. On ne le croit pas sur
   parole — on redemande la fiche du point à SendCloud avec notre clé
   secrète, et c'est cette fiche-là qui part dans Odoo et sur l'étiquette.
   Sans ça, un identifiant bricolé enverrait le colis n'importe où.
   ========================================================================== */

import { freinerIp, json, erreur, texteValide } from "../_commun.js";
import { campagnePropre } from "../_mesure.js";
import { catalogue } from "../_boutique.js";
import { calculerB2C, paysValideB2C } from "../_calcul_b2c.js";
import { limiterAuStock } from "../_stock.js";
import { configure as configureOdoo, appel as appelOdoo } from "../_odoo.js";
import { creerCommandeB2C } from "../_commande_b2c.js";
import { origineDuCorps } from "../_utm.js";
import { configureMollie, modeMollie, appelMollie, paiementsAutorises } from "../_mollie.js";
import { configureSendcloud, pointRelais } from "../_sendcloud.js";
import { enregistrer } from "../_paiements.js";

/**
 * La référence d'une commande boutique.
 *
 * Elle est plus longue que celle des professionnels, et ce n'est pas
 * cosmétique. Un professionnel consulte ses commandes connecté à son
 * compte ; un particulier n'a pas de compte, et cette référence est la
 * SEULE chose qui lui donne accès à l'état de sa commande. Elle doit donc
 * être impossible à deviner : dix caractères tirés au hasard par le
 * générateur cryptographique, soit de quoi décourager toute tentative de
 * parcourir les commandes des autres.
 *
 * Math.random() ne conviendrait pas : il est prévisible par construction.
 */
function reference() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const lettres = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // sans I, O, 0, 1
  const octets = new Uint8Array(10);
  crypto.getRandomValues(octets);
  let alea = "";
  for (const o of octets) alea += lettres[o % lettres.length];
  return "WEB-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + alea;
}

function montantMollie(n) {
  return (Math.round(Number(n) * 100) / 100).toFixed(2);
}

const EMAIL = /^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/;

/* Le format du code postal, par pays.
 *
 * Il était vérifié en longueur seulement — « bbn » passait. SendCloud le
 * refusait tout au bout de la chaîne, après le paiement, quand le client
 * était déjà parti et ne pouvait plus rien corriger. Un format faux doit
 * être refusé devant le client, pendant qu'il a encore son clavier. */
const CODES_POSTAUX = {
  BE: /^[1-9]\d{3}$/,
  LU: /^L?-?\d{4}$/i,
  FR: /^\d{5}$/,
};

/** Les coordonnées du client, vérifiées une à une. */
function lireClient(brut) {
  const c = {
    email: String((brut && brut.email) || "").trim().toLowerCase(),
    prenom: String((brut && brut.prenom) || "").trim(),
    nom: String((brut && brut.nom) || "").trim(),
    telephone: String((brut && brut.telephone) || "").trim(),
    adresse: String((brut && brut.adresse) || "").trim(),
    code_postal: String((brut && brut.code_postal) || "").trim(),
    ville: String((brut && brut.ville) || "").trim(),
    pays: String((brut && brut.pays) || "").trim().toUpperCase(),
  };
  if (!EMAIL.test(c.email) || c.email.length > 120) throw new Error("email");
  if (!texteValide(c.prenom, 2, 60)) throw new Error("prenom");
  if (!texteValide(c.nom, 2, 60)) throw new Error("nom");
  if (!texteValide(c.adresse, 4, 200)) throw new Error("adresse");
  if (!texteValide(c.code_postal, 3, 12)) throw new Error("code_postal");
  if (!texteValide(c.ville, 2, 80)) throw new Error("ville");
  // OBLIGATOIRE depuis le 7/12/2026 : Mondial Relay refuse l'étiquette sans
  // numéro valable (S00632 : « 2 » saisi, payé, aucune étiquette possible).
  // Au moins 9 chiffres (un mobile belge fait 9 chiffres sans le 0 initial).
  const chiffresTel = c.telephone.replace(/\D/g, "");
  if (c.telephone.length > 30 || chiffresTel.length < 9 || chiffresTel.length > 15) throw new Error("telephone");
  if (!paysValideB2C(c.pays)) throw new Error("pays");

  const forme = CODES_POSTAUX[c.pays];
  const cp = c.code_postal.replace(/\s+/g, "").toUpperCase();
  if (forme && !forme.test(cp)) throw new Error("code_postal_format");
  c.code_postal = cp.replace(/^L-?/, "");   // le Luxembourg s'écrit L-1611 ou 1611

  return c;
}

export async function onRequestPost(ctx) {
  const { request, env } = ctx;
  const attendre = (p) => { try { ctx.waitUntil(p); } catch (e) { /* tant pis */ } };
  let corps;
  try { corps = await request.json(); }
  catch (e) { return erreur("Requête illisible.", 400, "illisible"); }

  if (!env.DB) return erreur("Service indisponible.", 503, "indisponible");

  /* Une commande anonyme écrit dans la comptabilité de NBD.
   *
   * Chaque appel qui aboutit crée dans Odoo une fiche client, une adresse
   * de livraison et un devis, interroge Sendcloud et ouvre un paiement
   * Mollie. Rien ne l'empêchait de recommencer indéfiniment : avec une
   * adresse différente à chaque tour, on remplissait le carnet d'adresses
   * d'Odoo jusqu'à le rendre inexploitable. Les devis d'un paiement
   * abandonné sont nettoyés, les fiches non.
   *
   * Dix commandes par heure et par connexion : un client qui se trompe et
   * recommence n'est jamais gêné, un robot s'arrête ici plutôt que dans
   * votre comptabilité. */
  if (await freinerIp(env.DB, request, "commande", 10, 60)) {
    return erreur("Trop de commandes depuis cette connexion. Réessayez plus tard.",
                  429, "trop_tentatives");
  }
  if (!configureOdoo(env)) return erreur("Service de commande indisponible.", 503, "odoo");
  if (!configureMollie(env) || !paiementsAutorises(env)) {
    return erreur("Le paiement en ligne n'est pas disponible.", 503, "mollie");
  }

  if (corps.cgv !== true) return erreur("Acceptez les conditions de vente.", 400, "cgv");

  let client;
  try { client = lireClient(corps.client); }
  catch (e) { return erreur("Vos coordonnées sont incomplètes.", 400, String(e.message)); }

  const selection = (corps && corps.selection) || {};
  if (typeof selection !== "object" || Array.isArray(selection) || !Object.keys(selection).length) {
    return erreur("Votre panier est vide.", 400, "vide");
  }

  let produits;
  try { produits = await catalogue(request); }
  catch (e) { return erreur("Boutique momentanément indisponible.", 503, "catalogue"); }

  // Le stock, avant tout calcul de montant.
  //
  // On ne fait pas confiance au panier : il a pu être composé il y a une
  // heure, ou modifié. Et surtout, on ne refuse pas en silence — un client
  // qui voit son total changer sans explication abandonne. On lui dit ce
  // qui a bougé et on le laisse décider, plutôt que de débiter une
  // commande qu'on ne pourra pas servir.
  // Si la LECTURE échoue — et non le stock lui-même — on laisse passer.
  // Raisonnement : une panne d'Odoo bloque de toute façon la création de la
  // commande deux étapes plus loin, donc refuser ici n'ajoute aucune
  // protection. Le cas qui resterait est Odoo joignable mais la lecture du
  // stock cassée : refuser arrêterait alors toute la boutique pour un
  // défaut qui, lui, ne fait que ramener au comportement d'avant.
  // La raison est enregistrée sur le paiement : un défaut muet est un
  // défaut qu'on découvre trois semaines plus tard.
  let stock = { selection, rupture: false, retires: [], reduits: [] };
  let stockNonVerifie = null;
  try {
    stock = await limiterAuStock(env, selection, { attendre: attendre });
  } catch (e) {
    stockNonVerifie = String((e && e.message) || e).slice(0, 160);
  }
  if (stock.rupture) {
    const noms = {};
    for (const p of produits || []) if (p && p.ean) noms[String(p.ean)] = p.nom_court || p.nom || "";
    return json({
      ok: false, motif: "stock",
      message: stock.retires.length && !Object.keys(stock.selection).length
        ? "Les articles de votre panier ne sont plus disponibles."
        : "Votre panier a changé : certains articles ne sont plus disponibles en quantité suffisante.",
      epuises: stock.retires.map((e) => ({ ean: e, nom: noms[e] || "" })),
      reduits: stock.reduits.map((r) => ({ ean: r.ean, nom: noms[r.ean] || "", restant: r.servi })),
    }, 409);
  }

  const resultat = calculerB2C({ selection: stock.selection, produits, pays: client.pays });
  if (!resultat.lignes.length) return erreur("Aucun produit reconnu.", 400, "vide");
  if (!(resultat.total > 0)) return erreur("Le montant à payer est nul.", 400, "montant");

  // Le point relais. Obligatoire dès qu'il y a quelque chose à expédier, et
  // vérifié auprès de SendCloud plutôt que cru sur parole.
  let relais = null;
  const relaisId = Number((corps.relais && corps.relais.id) || 0);
  if (!relaisId) return erreur("Choisissez un point relais.", 400, "relais");
  if (!configureSendcloud(env)) {
    return erreur("La livraison est momentanément indisponible.", 503, "sendcloud");
  }
  try {
    const p = await pointRelais(env, relaisId);
    if (!p || !p.id) throw new Error("introuvable");
    relais = {
      id: p.id,
      nom: p.name || "",
      rue: p.street || "",
      numero: p.house_number || "",
      code_postal: p.postal_code || "",
      ville: p.city || "",
      pays: String(p.country || client.pays).toUpperCase(),
      transporteur: p.carrier || "",
    };
  } catch (e) {
    return erreur("Ce point relais n'est plus disponible. Choisissez-en un autre.",
                  400, "relais_inconnu");
  }

  // Un point relais dans un autre pays que l'adresse de facturation n'est
  // pas forcément une fraude — on vit près d'une frontière — mais c'est
  // assez inhabituel pour mériter d'être bloqué plutôt que découvert au
  // moment de coller l'étiquette.
  if (relais.pays && relais.pays !== client.pays) {
    return erreur("Le point relais choisi n'est pas dans votre pays de livraison.",
                  400, "relais_pays");
  }

  const ref = reference();

  /* POURQUOI 503 ET NON 502, sur tous les échecs qui suivent.
   *
   * Corrigé le 26 novembre 2026. **Cloudflare remplace le corps d'une
   * réponse 502 par sa propre page d'erreur**, donc le motif que ces
   * réponses prennent soin de nommer n'arrivait ni à la cliente ni au
   * journal d'incidents — qui n'a gardé que « <!DOCTYPE html> <!--[if lt
   * IE 7]> … », 294 caractères, vingt-trois fois rien que les 25 et
   * 26 novembre.
   *
   * Ce chemin-là a refusé dix clientes françaises en six jours, pour une
   * position fiscale renommée dans Odoo. Le code criait juste ; personne
   * ne l'entendait.
   *
   * 503 traverse intact. Ne pas revenir à 502 sans avoir relu
   * site/incidents.md dans le coffre. */

  // 1) La commande, en brouillon.
  let commande;
  try {
    commande = await creerCommandeB2C(env, {
      client, relais, resultat, ref, origine: origineDuCorps(corps),
    });
  } catch (e) {
    return json({
      ok: false, motif: (e && e.code) || "odoo", ref,
      message: "Votre commande n'a pas pu être enregistrée. Rien ne vous a été débité.",
    }, 503);
  }

  // Odoo doit annoncer exactement ce que le client a lu. Un centime d'écart
  // et c'est une facture qui ne se soldera jamais : on arrête.
  if (commande.ecart !== null && commande.ecart !== 0) {
    try { await appelOdoo(env, "sale.order", "unlink", [[commande.id]], {}); } catch (e) {}
    return json({
      ok: false, motif: "ecart", ref,
      message: "Votre commande n'a pas pu être validée. Rien ne vous a été débité.",
    }, 503);
  }

  // 2) Le paiement.
  const origine = new URL(request.url).origin;
  const valeur = montantMollie(resultat.total);
  let paiement;
  try {
    paiement = await appelMollie(env, "/payments", {
      method: "POST",
      body: {
        amount: { currency: "EUR", value: valeur },
        description: "NISHMAN " + (commande.nom || ref),
        redirectUrl: origine + "/boutique/commander/?retour=" + encodeURIComponent(ref),
        webhookUrl: origine + "/api/mollie-notification",
        metadata: { ref, odoo_order_id: commande.id, boutique: 1 },
      },
    });
  } catch (e) {
    try { await appelOdoo(env, "sale.order", "unlink", [[commande.id]], {}); } catch (e2) {}
    return json({
      ok: false, motif: "mollie", ref,
      message: "Le paiement n'a pas pu être ouvert. Rien ne vous a été débité.",
    }, 503);
  }

  const lien = paiement && paiement._links && paiement._links.checkout && paiement._links.checkout.href;
  if (!paiement || !paiement.id || !lien) {
    try { await appelOdoo(env, "sale.order", "unlink", [[commande.id]], {}); } catch (e) {}
    return json({
      ok: false, motif: "mollie_incomplet", ref,
      message: "Le paiement n'a pas pu être ouvert. Rien ne vous a été débité.",
    }, 503);
  }

  // 3) Le lien entre les deux, AVANT d'envoyer payer.
  //
  //    Le registre des paiements veut un compte_id : il n'y en a pas ici,
  //    et c'est 0 qui tient ce rôle. Une commande boutique n'appartient à
  //    aucun compte du site, et le suivi se fait par la référence, qui ne
  //    quitte jamais le navigateur du client.
  try {
    await enregistrer(env.DB, {
      mollie_id: paiement.id,
      ref,
      compte_id: 0,
      odoo_order_id: commande.id,
      odoo_nom: commande.nom || "",
      montant: valeur,
      devise: "EUR",
      relais_id: relais.id,
      campagne: campagnePropre(corps.campagne),
      // L'adresse saisie au moment de la commande. C'est elle qui ira sur
      // le colis, et pas celle de la fiche Odoo : quand un client a déjà
      // commandé il y a six mois, sa fiche porte l'adresse d'alors, et le
      // colis partirait là-bas.
      client,
    });
  } catch (e) {
    return json({
      ok: false, motif: "registre", ref,
      message: "Votre commande n'a pas pu être enregistrée. Rien ne vous a été débité.",
    }, 503);
  }

  return json({
    ok: true,
    ref,
    commande: commande.nom || "",
    paiement_url: lien,
    mode_mollie: modeMollie(env),
    total: resultat.total,
  });
}

export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
