/* ==========================================================================
   COMMANDE ODOO — créer le devis directement, sans passer par le script.

   Jusqu'ici la commande voyageait vers un script Google qui la recopiait
   dans Odoo, et qui répondait du texte libre qu'il fallait interpréter à
   coups d'expressions régulières. Pour un devis relu avant facturation,
   c'était tenable. Pour une commande payée, non : on ne peut pas encaisser
   sur la foi d'une chaîne de caractères qu'on espère avoir bien lue.

   Ici le site parle à Odoo. Il obtient un identifiant de commande ou une
   erreur — pas un texte à deviner.

   Trois principes tiennent tout ce fichier :

   1. Rien de ce que le navigateur annonce n'arrive jusqu'ici. Les montants
      viennent de calculer(), côté serveur, à partir du catalogue et de la
      table de prix.

   2. La commande est créée en BROUILLON. Elle ne devient une vente qu'au
      paiement confirmé. Un devis de trop se supprime ; une vente de trop
      laisse des traces dans les stocks et la comptabilité.

   3. Ce que nous avons calculé et ce qu'Odoo a enregistré sont comparés
      après coup. Deux systèmes qui calculent chacun de leur côté finissent
      toujours par diverger d'un centime, et c'est le jour où ça arrive
      qu'il faut le savoir — pas trois mois plus tard, sur une relance.
   ========================================================================== */

import { appel, produitsParEan, partenaireParEmail, partenaireParTva } from "./_odoo.js";
import { positionFiscale, nomsPossibles } from "./_fiscal.js";
import { champsOrigine } from "./_utm.js";
import { rangerParDepot } from "./_commun.js";
import { lignesOffertes, resumeCadeau } from "./_cadeaux.js";

/* --- Noms réglables ------------------------------------------------------
   Odoo compare les noms caractère par caractère ; NBD les renomme parfois.
   Comme pour les positions fiscales, les valeurs par défaut sont celles en
   service, et une variable d'environnement permet de suivre un changement
   sans toucher au code. */

export const LIVRAISON_DEFAUT = {
  BE: "LIVRAISON BELGIQUE",
  FR: "LIVRAISON france",
  LU: "LIVRAISON Luxembourg",
};

export function nomLivraison(pays, env) {
  const reglages = {
    BE: (env && env.LIVRAISON_BE) || LIVRAISON_DEFAUT.BE,
    FR: (env && env.LIVRAISON_FR) || LIVRAISON_DEFAUT.FR,
    LU: (env && env.LIVRAISON_LU) || LIVRAISON_DEFAUT.LU,
  };
  return String(reglages[pays] || reglages.BE).trim();
}

/** Une erreur qui porte un code exploitable, pas seulement une phrase. */
export function echec(code, message, detail) {
  const e = new Error(message);
  e.code = code;
  if (detail !== undefined) e.detail = detail;
  return e;
}

/* --- Recherches ---------------------------------------------------------- */

/**
 * Retrouve une fiche par son nom, sans tenir compte de la casse.
 *
 * Odoo, lui, en tient compte : « Livraison Belgique » et « LIVRAISON
 * BELGIQUE » sont deux chaînes différentes pour un domaine `=`. Cette
 * différence avait déjà fait échouer des recherches côté script Google.
 * On cherche donc large, puis on compare nous-mêmes.
 */
export async function parNomInsensible(env, modele, nom, champs) {
  const cible = String(nom || "").trim().toLowerCase();
  if (!cible) return null;
  const r = await appel(env, modele, "search_read",
    [[["name", "ilike", cible]], champs || ["id", "name"]], { limit: 20 });
  for (const f of r || []) {
    if (String(f.name || "").trim().toLowerCase() === cible) return f;
  }
  return null;
}

export async function paysId(env, code) {
  const r = await appel(env, "res.country", "search_read",
    [[["code", "=", String(code || "BE").toUpperCase()]], ["id"]], { limit: 1 });
  return r && r[0] ? r[0].id : null;
}

/* --- Le client ----------------------------------------------------------- */

/** Deux numéros de TVA désignent-ils la même entreprise ? Une fiche sans
 *  numéro ne contredit rien. */
function memeTva(tvaFiche, tvaCompte) {
  const n = (v) => String(v || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().replace(/^[A-Z]{2}/, "");
  const a = n(tvaFiche), b = n(tvaCompte);
  return !a || (!!b && a === b);
}

/**
 * La fiche client dans Odoo : retrouvée, ou créée.
 *
 * On cherche d'abord par numéro de TVA, puis par e-mail. L'ordre compte :
 * un salon change d'adresse de messagerie plus souvent que de numéro
 * d'entreprise, et c'est le numéro qui engage la facturation.
 *
 * Si deux fiches portent le même numéro, partenaireParTva() ne rapproche
 * rien — mieux vaut créer un doublon visible que facturer au mauvais
 * client.
 */
export async function trouverOuCreerPartenaire(env, compte) {
  // 0) Le compte est déjà rattaché à une fiche : c'est elle, et elle seule.
  //
  //    À CONDITION QU'ELLE EXISTE ENCORE. Ce rattachement était suivi les
  //    yeux fermés : la lecture du nom pouvait échouer, et on rendait quand
  //    même l'identifiant mort. La commande partait alors chez Odoo avec un
  //    partner_id qui ne désigne plus rien, et échouait — une vente payée
  //    perdue, pour une raison illisible.
  //
  //    Ce n'est pas théorique : le 18 novembre, six fiches en double ont
  //    été fusionnées, et Odoo SUPPRIME la fiche absorbée au lieu de
  //    l'archiver. Six identifiants sont donc morts d'un coup. Et ça se
  //    reproduira, parce que NBD fusionne ses doublons à la main dans Odoo
  //    sans que le site en sache rien.
  //
  //    Un rattachement perdu n'est pas une panne : il se refait tout seul
  //    par l'adresse e-mail, juste en dessous. On ne rend donc l'identifiant
  //    que si la fiche répond.
  if (compte.odoo_partner_id) {
    let nomLie = null;
    try {
      const l = await appel(env, "res.partner", "read", [[compte.odoo_partner_id], ["name"]], {});
      if (l && l[0]) nomLie = String(l[0].name || "");
    } catch (e) { nomLie = null; }
    if (nomLie !== null) return { id: compte.odoo_partner_id, cree: false, nom: nomLie };
    /* La fiche n'existe plus — fusionnée ou supprimée. On continue par
       l'e-mail, et le rattachement se réécrira sur la fiche retrouvée. */
  }

  // 1) Sinon, l'adresse e-mail — à condition que la fiche ne porte pas un
  //    AUTRE numéro de TVA. Le numéro de TVA seul ne suffit plus : il est
  //    public, et l'inscription ne le vérifie pas. Le retrouver par lui
  //    revenait à laisser n'importe qui commander, et se faire facturer,
  //    au nom d'un salon existant. Une fiche en double est un désagrément
  //    que NBD fusionne en deux clics ; une commande au nom d'autrui est un
  //    litige.
  let fiche = null;
  if (compte.email) {
    try { fiche = await partenaireParEmail(env, compte.email); } catch (e) { /* on créera */ }
  }
  if (fiche && fiche.id && memeTva(fiche.vat, compte.tva)) {
    return { id: fiche.id, cree: false, nom: fiche.name || "" };
  }

  const nom = String(compte.salon || "").trim()
    || [compte.prenom, compte.nom].filter(Boolean).join(" ").trim()
    || String(compte.email || "").trim();
  if (!nom) throw echec("client_sans_nom", "Impossible d'identifier le client.");

  const valeurs = {
    name: nom,
    is_company: true,
    email: String(compte.email || "").trim() || false,
    phone: String(compte.telephone || "").trim() || false,
    street: String(compte.adresse || "").trim() || false,
    zip: String(compte.code_postal || "").trim() || false,
    city: String(compte.ville || "").trim() || false,
    vat: String(compte.tva || "").trim() || false,
  };

  const pid = await paysId(env, compte.pays);
  if (pid) valeurs.country_id = pid;

  /* UN NUMÉRO DE TVA MAL FORMÉ NE DOIT PAS COÛTER LA VENTE.
   *
   * Trouvé le 26 novembre 2026. Odoo contrôle le format du numéro de TVA
   * à la création de la fiche et REFUSE tout net :
   *
   *   « Le numéro VAT [BE8687667677] pour partenaire [sjsjjks] ne semble
   *     pas valide. Note : le format attendu est BE0477472701 »
   *
   * L'inscription, elle, ne contrôle pas le format : elle interroge le
   * registre européen et se contente de noter « invalide » quand il ne
   * reconnaît pas le numéro. Le compte est donc créé, le salon remplit
   * son panier, arrive au paiement — et se heurte à un mur, à chaque
   * tentative, sans jamais savoir pourquoi. Le message qu'il reçoit dit
   * « votre commande n'a pas pu être enregistrée », ce qui est vrai et
   * parfaitement inutile.
   *
   * Une faute de frappe dans un champ administratif ne doit pas interdire
   * d'acheter. On réessaie donc sans le numéro : la fiche naît sans TVA,
   * la commande part au régime national — ce qui est précisément le
   * traitement correct d'un numéro non vérifié — et la vente a lieu.
   *
   * On ne duplique pas la règle de format d'Odoo de notre côté : Odoo en
   * est l'autorité, et une seconde table de règles finirait par diverger.
   * On lui demande, et on s'adapte à sa réponse.
   *
   * Le numéro n'est pas perdu pour autant : il reste sur le compte du
   * site, et rattraperApresVente() liste déjà les ventes dont la TVA est
   * à régulariser. */
  let id = null;
  try {
    id = await appel(env, "res.partner", "create", [valeurs], {});
  } catch (e) {
    const dit = String((e && e.message) || e || "");
    const refusTva = valeurs.vat && /vat|tva/i.test(dit) && /valide|valid/i.test(dit);
    if (!refusTva) throw e;

    const sansTva = { ...valeurs, vat: false };
    sansTva.comment = "Numéro de TVA refusé par Odoo à la création depuis le site : "
      + String(compte.tva || "").trim()
      + ". La fiche a été créée sans, pour ne pas bloquer la commande. À corriger.";
    id = await appel(env, "res.partner", "create", [sansTva], {});
    if (!id) throw echec("client_non_cree", "Odoo n'a pas créé la fiche client.");
    return { id, cree: true, nom, tva_refusee: String(compte.tva || "").trim() };
  }
  if (!id) throw echec("client_non_cree", "Odoo n'a pas créé la fiche client.");
  return { id, cree: true, nom };
}

/* --------------------------------------------------------------------------
   LA FICHE NAÎT CONFORME — le trou par lequel la gangrène revenait.

   Le site pose depuis le 11 novembre la position fiscale sur la COMMANDE.
   C'est ce qu'il faut pour que la commande soit juste, et ça l'est.

   Mais une fiche client fraîchement créée n'en portait aucune. Elle était
   donc laissée au calcul automatique d'Odoo — le même calcul qui, depuis
   le 11 novembre, applique « OSS B2C France » à 20 % à des clients qui ont
   un numéro parfaitement valide, et la bonne position à d'autres, sans
   qu'on ait su dire pourquoi.

   Tant que personne ne facture hors du site, ça ne se voit pas. Le jour où
   NBD crée une facture à la main depuis cette fiche — un réassort au
   téléphone, un avoir, une commande de salon — Odoo redevine, et peut se
   tromper. Les 229 fiches existantes ont reçu leur position à la main le
   18 novembre ; sans ces quelques lignes, la 230e serait repartie sans.

   Elle n'est posée QUE sur une fiche que le site vient de créer. Une fiche
   qui existait déjà peut porter un réglage voulu par NBD, et le chemin
   d'une commande n'est pas le bon endroit pour le défaire.

   Un échec ici n'arrête rien : la commande, elle, porte sa position. On ne
   refuse pas une vente payée parce qu'un champ de confort n'a pas pris.
   -------------------------------------------------------------------------- */
export async function ficheNeeConforme(env, client, positionId) {
  if (!client || !client.cree || !client.id || !positionId) return false;
  try {
    await appel(env, "res.partner", "write",
      [[client.id], { property_account_position_id: positionId }], {});
    return true;
  } catch (e) {
    return false;
  }
}

/* --- La commande --------------------------------------------------------- */

/**
 * Crée le devis dans Odoo et rend de quoi le retrouver.
 *
 * @returns { id, nom, montant_odoo, ecart }
 *   ecart : la différence entre notre total hors taxes et celui qu'Odoo a
 *   calculé. Zéro attendu ; non nul, c'est un signal, pas un détail.
 */
export async function creerCommandeOdoo(env, { compte, resultat, livraison, ref, tva, origine, nom: nomDonne }) {
  if (!resultat || !Array.isArray(resultat.lignes) || !resultat.lignes.length) {
    throw echec("panier_vide", "Aucune ligne à enregistrer.");
  }

  // 1) Le client.
  const client = await trouverOuCreerPartenaire(env, compte);

  // 2) Les produits. Une référence inconnue arrête tout : une commande
  //    amputée d'une ligne est pire qu'une commande refusée, parce que
  //    personne ne s'en aperçoit avant la livraison.
  const eans = resultat.lignes.map((l) => l.ean);
  //    Le carton offert du Black Friday pro est cherché avec les autres,
  //    mais il n'arrête rien : une commande payante ne se refuse pas parce
  //    qu'un cadeau est introuvable. Il manquerait alors au devis, et la
  //    note interne le dit en toutes lettres pour que NBD l'ajoute.
  //    Depuis janvier 2027, il peut y avoir plusieurs lignes offertes
  //    (_cadeaux.js) : chacune suit cette même règle.
  const offerts = lignesOffertes(resultat);
  const aChercher = eans.concat(offerts.map((o) => o.ean).filter((e) => !eans.includes(e)));
  const produits = await produitsParEan(env, aChercher);
  const manquants = eans.filter((e) => !produits[e]);
  if (manquants.length) {
    throw echec("produits_inconnus",
      "Certaines références n'existent pas dans Odoo.", manquants);
  }
  const cadeaux = offerts.filter((o) => produits[o.ean]);
  const perdus = offerts.filter((o) => !produits[o.ean]);
  const cadeauPerdu = perdus.length > 0;

  // 3) Les lignes, RANGÉES DANS L'ORDRE DU DÉPÔT.
  //
  //    Le navigateur envoie le panier dans l'ordre où le client a cliqué,
  //    ce qui n'a aucun sens une fois au dépôt : on repasse trois fois
  //    devant le même rayon. On range donc les lignes sur la référence
  //    interne Odoo (A-11, B-01…) avant de les écrire, et la commande, le
  //    bon de livraison et la facture en héritent tous les trois.
  //
  //    Le tri est fait ici et non dans _calcul.js parce que c'est ici
  //    qu'on connaît les références : le catalogue du site ne les porte
  //    pas. Un produit sans référence interne finit en fin de liste
  //    plutôt qu'au milieu du parcours.
  //
  //    La remise FIRST10 est uniforme : on la porte sur chaque ligne
  //    plutôt qu'en ligne négative, pour qu'Odoo affiche un devis lisible
  //    par le client et exploitable par la comptabilité.
  /* LE TAUX VIENT DU CALCUL, PLUS JAMAIS D'UN NOMBRE ÉCRIT ICI.
   *
   * Le 1er décembre 2026 à minuit, `tauxPremiere` est passée de 10 % à
   * 15 % (remise ouverte à tous) et ce « 10 » est resté. Le site affichait
   * et facturait −15 %, Odoo enregistrait −10 % : un écart de 5 % du
   * panier, que payer.js refuse — à juste titre. CHAQUE commande
   * professionnelle avec FIRST10 a été bloquée pendant treize heures.
   *
   * `promo_taux` est le taux que le client a lu sur son récapitulatif.
   * C'est celui-là, et aucun autre, qui doit partir dans Odoo. */
  const tauxRemise = resultat.promo ? Math.round(Number(resultat.promo_taux) * 100) : 0;
  //    Le carton offert est rangé AVEC les autres : il se prend dans le
  //    même rayon (C-01 à C-05), sur le même parcours. Il se distingue par
  //    son prix à zéro et par son libellé, qui dit « OFFERT » sur le devis,
  //    le bon de livraison et la facture. Ligne de stock ordinaire, il sort
  //    du stock à la validation du bon de livraison, comme le reste.
  const rangees = rangerParDepot(
    cadeaux.length ? resultat.lignes.concat(cadeaux) : resultat.lignes,
    (l) => produits[l.ean].ref,
    (l) => produits[l.ean].nom || l.nom);
  //    « sequence » est posée explicitement plutôt que laissée à Odoo :
  //    sans elle, l'affichage retombe sur l'ordre des identifiants, qui
  //    suit l'ordre d'écriture aujourd'hui mais n'est garanti nulle part.
  //    Dix par dix, pour pouvoir intercaler une ligne à la main sans tout
  //    renuméroter.
  const lignes = rangees.map((l, i) => [0, 0, l.offert
    ? {
        sequence: (i + 1) * 10,
        product_id: produits[l.ean].id,
        product_uom_qty: l.pieces,
        price_unit: 0,
        discount: 0,
        name: l.libelle_odoo,
      }
    : {
        sequence: (i + 1) * 10,
        product_id: produits[l.ean].id,
        product_uom_qty: l.pieces,
        price_unit: l.prix_unitaire,
        discount: tauxRemise,
      }]);

  // 4) Le port, s'il y en a. On emprunte le produit du mode de livraison
  //    pour que la ligne tombe dans le même compte comptable que les ports
  //    saisis à la main dans Odoo.
  let carrierId = null;
  if (resultat.port > 0 && !resultat.retrait) {
    const mode = await parNomInsensible(env, "delivery.carrier",
      nomLivraison(compte.pays, env), ["id", "name", "product_id"]);
    if (!mode) {
      throw echec("livraison_introuvable",
        "Le mode de livraison n'a pas été trouvé dans Odoo.",
        nomLivraison(compte.pays, env));
    }
    carrierId = mode.id;
    const produitPort = Array.isArray(mode.product_id) ? mode.product_id[0] : mode.product_id;
    if (!produitPort) {
      throw echec("livraison_sans_produit",
        "Le mode de livraison n'a pas de produit associé dans Odoo.", mode.name);
    }
    lignes.push([0, 0, {
      product_id: produitPort,
      product_uom_qty: 1,
      price_unit: resultat.port,
      discount: 0,
    }]);
  }

  // 5) Le régime fiscal, arrêté par le site. Odoo doit facturer ce que le
  //    client a lu, pas le redéduire avec ses propres règles.
  const nomPosition = positionFiscale(resultat.regime, env, compte.pays);
  let positionId = null;
  if (nomPosition) {
    let fp = null;
    for (const candidat of nomsPossibles(resultat.regime, env, compte.pays)) {
      fp = await parNomInsensible(env, "account.fiscal.position", candidat);
      if (fp) break;
    }
    if (!fp) {
      // Dire ce qu'on cherchait ne suffit pas : il faut dire ce qu'Odoo
      // propose. Sans cela, on reste devant une liste qui contient
      // visiblement le bon nom et une erreur qui jure le contraire.
      let disponibles = [];
      try {
        const toutes = await appel(env, "account.fiscal.position", "search_read",
          [[], ["id", "name"]], { limit: 50 });
        disponibles = (toutes || []).map((f) => f.name);
      } catch (e) { disponibles = ["lecture impossible : " + String(e && e.message).slice(0, 120)]; }
      throw echec("position_introuvable",
        "La position fiscale n'a pas été trouvée dans Odoo.",
        { cherchees: nomsPossibles(resultat.regime, env, compte.pays), vues_par_le_site: disponibles });
    }
    positionId = fp.id;
  }

  // 5 bis) La fiche, si le site vient de la créer, reçoit la même position
  //        que la commande. Voir la note longue au-dessus.
  await ficheNeeConforme(env, client, positionId);

  // 6) La création, en brouillon.
  const valeurs = {
    partner_id: client.id,
    order_line: lignes,
    client_order_ref: String(ref || "").slice(0, 60) || false,
  };
  if (positionId) valeurs.fiscal_position_id = positionId;
  /* Un nom donné (la commande d'essai de la vigie) : Odoo ne consomme
   * alors pas de numéro de devis. Sans cela, quatre essais par heure
   * feraient sauter la numérotation de près de cent numéros par jour. */
  if (nomDonne) valeurs.name = String(nomDonne).slice(0, 60);
  if (carrierId) valeurs.carrier_id = carrierId;

  // D'où vient ce client. Posé ici, à la création, parce qu'une commande
  // déjà enregistrée n'est plus jamais rouverte pour y ajouter une
  // étiquette. Si l'origine est inconnue ou si Odoo refuse les
  // étiquettes, l'objet est vide et la commande part sans elles.
  Object.assign(valeurs, await champsOrigine(env, origine));

  const note = noteInterne({ resultat, livraison, tva, cadeaux, perdus });
  if (note) valeurs.note = note;

  const id = await appel(env, "sale.order", "create", [valeurs], {});
  if (!id) throw echec("commande_non_creee", "Odoo n'a pas créé la commande.");

  // 7) La vérification. Ce qu'Odoo a enregistré doit correspondre à ce que
  //    nous avons annoncé au client.
  let nom = "", montantOdoo = null, ecart = null;
  try {
    const relu = await appel(env, "sale.order", "read",
      [[id], ["name", "amount_untaxed", "amount_total"]], {});
    if (relu && relu[0]) {
      nom = relu[0].name || "";
      montantOdoo = relu[0].amount_untaxed;
      const notre = Math.round((resultat.marchandise + resultat.port) * 100) / 100;
      ecart = Math.round((montantOdoo - notre) * 100) / 100;
      // Le TTC aussi : c'est lui que Mollie débite. Un HT juste avec une
      // TVA différente (position fiscale mal appliquée) donnerait une
      // facture qui ne se solde jamais. Odoo arrondit la taxe globalement,
      // comme _calcul.js : les deux doivent tomber au centime.
      const ttcOdoo = Number(relu[0].amount_total);
      const ttcNotre = Math.round(Number(resultat.total) * 100) / 100;
      if (ecart === 0 && Number.isFinite(ttcOdoo) && Number.isFinite(ttcNotre)) {
        ecart = Math.round((ttcOdoo - ttcNotre) * 100) / 100;
      }
    }
  } catch (e) { /* la commande existe ; la relecture est un contrôle, pas une condition */ }

  return { id, nom, client, montant_odoo: montantOdoo, ecart, cadeau_perdu: cadeauPerdu };
}

/**
 * Le carton offert est-il bien dans le devis que le script Google a créé ?
 *
 * Le chemin « devis par virement » passe par le script, qui écrit lui-même
 * les lignes dans Odoo. Il a déjà posé des cadeaux à 0 € (le carton
 * d'Aqua Wax de l'offre MCB), mais toujours sur une fiche à part, jamais
 * achetée en même temps. Ici, le client peut acheter six Sport P1 ET
 * recevoir douze Sport P1 : deux lignes pour un même code-barres, ce que
 * le script n'a jamais reçu. Plutôt que de parier sur sa façon de faire,
 * on relit le devis et on le remet d'aplomb si besoin :
 *
 *   - une ligne à 0 € de 12 pièces existe          → rien à faire ;
 *   - les 12 pièces ont été fondues dans la ligne
 *     payante (6 + 12 = 18 au prix normal)          → on la ramène à 6 ;
 *   - la ligne offerte a reçu le prix du catalogue  → on la retire ;
 *   - et dans ces deux cas, ou si elle manque, on écrit la ligne à 0 €.
 *
 * Un devis déjà confirmé n'est jamais touché : on le signale.
 */
export async function assurerCadeauDansDevis(env, nomDevis, offert, resultat) {
  const cmds = await appel(env, "sale.order", "search_read",
    [[["name", "=", String(nomDevis || "")]], ["id", "state"]], { limit: 1 });
  const cmd = cmds && cmds[0];
  if (!cmd) return { ok: false, motif: "devis " + nomDevis + " introuvable" };

  const fiches = await produitsParEan(env, [offert.ean]);
  const fiche = fiches[offert.ean];
  if (!fiche) return { ok: false, motif: "fiche " + offert.ean + " introuvable" };

  const lignes = (await appel(env, "sale.order.line", "search_read",
    [[["order_id", "=", cmd.id], ["product_id", "=", fiche.id]],
     ["id", "product_uom_qty", "price_unit"]], {})) || [];

  const pieces = Number(offert.pieces);
  const vendues = (resultat.lignes || [])
    .filter((l) => l.ean === offert.ean)
    .reduce((s, l) => s + Number(l.pieces || 0), 0);

  if (lignes.some((l) => Number(l.price_unit) === 0 && Number(l.product_uom_qty) === pieces)) {
    return { ok: true, repare: false, id: cmd.id };
  }

  if (cmd.state !== "draft" && cmd.state !== "sent") {
    return { ok: false, motif: "devis " + nomDevis + " déjà confirmé, ligne offerte absente" };
  }

  const ops = [];
  const payantes = lignes.filter((l) => Number(l.price_unit) > 0);
  const fondue = payantes.find((l) => Number(l.product_uom_qty) === vendues + pieces);
  if (fondue) {
    ops.push(vendues > 0 ? [1, fondue.id, { product_uom_qty: vendues }] : [2, fondue.id, 0]);
  } else {
    const facturee = payantes.find((l) => Number(l.product_uom_qty) === pieces
      && payantes.filter((x) => x.id !== l.id)
                 .reduce((s, x) => s + Number(x.product_uom_qty), 0) === vendues);
    if (facturee) ops.push([2, facturee.id, 0]);
  }
  ops.push([0, 0, {
    product_id: fiche.id,
    product_uom_qty: pieces,
    price_unit: 0,
    discount: 0,
    name: offert.libelle_odoo,
  }]);

  await appel(env, "sale.order", "write", [[cmd.id], { order_line: ops }], {});
  return { ok: true, repare: true, id: cmd.id, operations: ops.length };
}

/**
 * La note portée sur le devis : l'adresse de livraison quand elle diffère,
 * et la preuve de contrôle du numéro de TVA. Ce sont les deux choses qu'on
 * regrette de ne pas trouver quand on rouvre une commande six mois après.
 */
function noteInterne({ resultat, livraison, tva, cadeaux, perdus }) {
  const bouts = [];
  for (const c of cadeaux || []) bouts.push(c.note);
  for (const o of perdus || []) {
    bouts.push("À AJOUTER À LA MAIN : " + resumeCadeau(o) + " offertes (" + o.operation
      + ") — la fiche " + o.ean + " est introuvable dans Odoo.");
  }
  if (livraison) {
    bouts.push("Livraison : " + [
      livraison.nom, livraison.adresse,
      livraison.code_postal + " " + livraison.ville, livraison.pays,
    ].filter(Boolean).join(", "));
  }
  if (resultat && resultat.retrait) bouts.push("Retrait sur place.");
  if (resultat && resultat.promo) bouts.push("Code promo " + resultat.promo + " (-" + Math.round(Number(resultat.promo_taux || 0.10) * 100) + " %).");
  if (tva && tva.statut) {
    bouts.push("Contrôle TVA : " + tva.statut
      + (tva.preuve ? " (n° de consultation " + tva.preuve + ")" : ""));
  }
  return bouts.join("\n");
}
