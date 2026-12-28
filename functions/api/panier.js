/* ==========================================================================
   PANIER — ce que coûte réellement une sélection.

   Le navigateur envoie des références et des quantités. Il ne décide ni des
   prix, ni de la remise, ni du port, ni de la TVA : c'est ici que tout est
   recalculé, à partir du catalogue, de la table de prix et du compte.

   C'est la pièce sur laquelle viendront se brancher la page de commande et
   le paiement : le montant débité sera celui que ce point d'entrée a rendu,
   jamais celui qu'un navigateur aura annoncé.
   ========================================================================== */

import { json, erreur, compteConnecte } from "../_commun.js";
import { noterParcours } from "../_parcours.js";
import { codeUnique } from "../_codes_uniques.js";
import { ouverte as autoOuverte, eligible as autoEligible, codeAuto } from "../_automatiques.js";
import { lireDemande as demandeAuto } from "../_automatiques_paiement.js";
import { lireParCompte as aboDuCompte } from "../_automatiques_db.js";
import { calculer, plancherPremiere } from "../_calcul.js";
import { catalogue, tableDePrix } from "../_tarifs.js";
import { controlerSiBesoin } from "../_tva.js";
import { configure as configureOdoo, aDejaCommande } from "../_odoo.js";
import { configureMollie, paiementsAutorises } from "../_mollie.js";

const PAYS_CONNUS = { BE: 1, FR: 1, LU: 1 };

export async function onRequestPost({ request, env }) {
  let corps;
  try { corps = await request.json(); }
  catch (e) { return erreur("Requête illisible.", 400, "illisible"); }

  const selection = (corps && corps.selection) || {};
  if (typeof selection !== "object" || Array.isArray(selection)) {
    return erreur("Requête illisible.", 400, "illisible");
  }

  // Le compte donne le pays et la validité du numéro de TVA : deux choses
  // qu'un visiteur ne peut pas s'attribuer lui-même. Sans session, on
  // calcule quand même — pour afficher un panier — mais on le dit.
  const compte = env.DB ? await compteConnecte(request, env.DB) : null;

  const pays = compte ? compte.pays : (PAYS_CONNUS[corps.pays] ? corps.pays : null);

  // Le contrôle VIES, refait ici quand il date — jamais à chaque appel. Le
  // panier doit afficher le régime qui s'appliquera réellement : un numéro
  // radié depuis le dernier contrôle ferait autrement apparaître un total
  // hors taxe que la commande corrigerait à la hausse au dernier moment.
  let tvaValide = false;
  let tvaStatut = "";
  if (compte) {
    try {
      const t = await controlerSiBesoin(env.DB, compte, env);
      tvaValide = t.valide;
      tvaStatut = t.statut;
    } catch (e) {
      tvaValide = !!compte.tva_valide;      // le registre muet ne dégrade rien
      tvaStatut = compte.tva_statut || "";
    }
  }

  let produits, prix;
  try {
    [produits, prix] = await Promise.all([catalogue(request), tableDePrix(env)]);
  } catch (e) {
    return json({ ok: false, raison: "indisponible", souci: String(e.message || e) });
  }

  // Le code de bienvenue est réservé à la première commande. On ne pose la
  // question à Odoo que si le client a effectivement saisi un code : inutile
  // d'ajouter un aller-retour à chaque recalcul de panier.
  //
  // Si Odoo ne répond pas, on considère le client comme déjà client, donc
  // sans remise. C'est le sens prudent : une remise accordée à tort part
  // en commande et ne se reprend pas, alors qu'une remise refusée à tort
  // se répare par un mot au service commercial.
  let dejaCommande = false;
  if (compte && String(corps.promo || "").trim()) {
    try {
      dejaCommande = await aDejaCommande(env, compte.odoo_partner_id, plancherPremiere());
    } catch (e) {
      dejaCommande = true;
    }
  }

  const base = {
    selection, produits, prix,
    pays: pays || "BE",
    tvaValide,
    mode: corps.mode === "retrait" ? "retrait" : "livraison",
    promo: corps.promo,
    dejaCommande,
    cadeau: corps.cadeau,
  };
  let resultat = calculer({ ...base, codeUnique: compte ? await codeUnique(env, compte, corps.promo) : null });

  /* La commande automatique (_automatiques.js) : case cochée, franco atteint
     → 5 % à la place de tout code, exactement comme payer.js le fera. */
  let automatique = null;
  if (compte && autoOuverte()) {
    const demande = demandeAuto(corps);
    const e = autoEligible(resultat.sous_total, pays || "BE");
    let existe = null;
    try { const a = await aboDuCompte(env.DB, compte.id); existe = a && (a.statut === "active" || a.statut === "pause") ? a.statut : null; }
    catch (x) { /* sans table, pas d'abonnement */ }
    const appliquee = !!(demande && e.ok && !existe);
    if (appliquee) resultat = calculer({ ...base, promo: "", codeUnique: codeAuto() });
    automatique = { ouverte: true, demandee: !!demande, eligible: e.ok, seuil: e.seuil, manque: e.manque,
      appliquee, existe };
  }

  /* Où en est ce salon de son achat (voir _parcours.js). */
  if (compte && resultat.lignes.length) {
    await noterParcours(env.DB, compte.id, "panier", {
      lignes: resultat.lignes.length,
      pieces: resultat.lignes.reduce((n, l) => n + l.pieces, 0),
      montant: resultat.marchandise, total: resultat.total,
    });
  }

  return json({
    ok: true,
    connecte: !!compte,
    // L'identité telle qu'elle figurera sur le devis. Ce sont les données du
    // compte lui-même, renvoyées à sa propre session : la page de commande
    // les affiche pour que le client vérifie avant de valider.
    compte: compte ? {
      societe: compte.salon || "",
      prenom: compte.prenom || "",
      nom: compte.nom || "",
      email: compte.email || "",
      telephone: compte.telephone || "",
      adresse: compte.adresse || "",
      code_postal: compte.code_postal || "",
      ville: compte.ville || "",
      tva: compte.tva || compte.siret || "",
    } : null,
    // Sans session, le pays est une hypothèse : le montant affiché est
    // indicatif et la page doit le dire. Avec session, il fait foi.
    pays_certain: !!compte,
    pays: pays || "BE",
    // Le bouton « payer » ne doit apparaître que si toute la chaîne derrière
    // lui peut effectivement tourner : Mollie pour encaisser, Odoo pour
    // enregistrer la commande avant d'encaisser. Une seule des deux
    // manquante, et le client repart sur le devis par virement — qui, lui,
    // fonctionne. Un bouton de paiement qui échoue au clic coûte plus cher
    // qu'un bouton absent.
    paiement_en_ligne: configureMollie(env) && paiementsAutorises(env) && configureOdoo(env),
    automatique,
    tva_statut: tvaStatut,
    ...resultat,
  });
}


export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
