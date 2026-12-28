/* ==========================================================================
   COMMANDE AUTOMATIQUE — le premier paiement, qui crée le mandat.

   Le salon coche la case au paiement. Ce premier mois se paie comme
   n'importe quelle commande (Bancontact ou carte), mais chez un « client »
   Mollie et en `sequenceType: "first"` : c'est ce paiement qui enregistre
   son autorisation de prélèvement. Bancontact donne un mandat SEPA
   (directdebit), la carte un mandat carte. Les mois suivants partent sur
   ce mandat sans que le salon ait rien à faire (_automatiques_moteur.js).

   Branché dans api/payer.js (ouverture) et api/mollie-notification.js
   (activation). Tout ce qui décide est ici, pour s'essayer seul.
   ========================================================================== */

import { ouverte, eligible, prochaineDate, aujourdhuiBruxelles, ajouterJours } from "./_automatiques.js";
import { lireParCompte, lireParPremierPaiement, creerEnAttente, activer } from "./_automatiques_db.js";
import { appelMollie } from "./_mollie.js";

/* Ce que le navigateur demande : seulement un jour, borné de 1 à 28. */
export function lireDemande(corps) {
  const a = corps && corps.automatique;
  if (!a || typeof a !== "object") return null;
  const n = Math.floor(Number(a.jour));
  return { jour: Number.isFinite(n) ? Math.min(28, Math.max(1, n)) : 1 };
}

/* null si la demande est recevable, sinon { statut, code, message }.
   `sousTotal` : montant commandé HT avant remise, comme le franco. */
export async function verifierPremier(db, compte, sousTotal, { actif = ouverte() } = {}) {
  if (!actif) {
    return { statut: 400, code: "auto_ferme",
      message: "La commande automatique n'est pas encore ouverte." };
  }
  const e = eligible(sousTotal, compte.pays);
  if (!e.ok) {
    return { statut: 400, code: "auto_franco",
      message: "La commande automatique demande au moins " + e.seuil + " € HT de produits. Il manque "
        + Number(e.manque).toFixed(2).replace(".", ",") + " €." };
  }
  const exist = await lireParCompte(db, compte.id);
  if (exist && (exist.statut === "active" || exist.statut === "pause")) {
    return { statut: 409, code: "auto_existe",
      message: "Vous avez déjà une commande automatique. Modifiez-la depuis votre espace." };
  }
  return null;
}

/* Le client Mollie, puis le paiement « first » sur ce client. `corps` est
   celui que payer.js enverrait pour un paiement ordinaire. */
export async function ouvrirPremier(env, compte, corps) {
  const client = await appelMollie(env, "/customers", {
    method: "POST",
    body: {
      name: String(compte.salon || compte.email || "").slice(0, 100),
      email: compte.email,
      metadata: { compte_id: compte.id },
    },
  });
  if (!client || !client.id) throw new Error("mollie_client");
  const paiement = await appelMollie(env, "/payments", {
    method: "POST",
    body: {
      ...corps,
      customerId: client.id,
      sequenceType: "first",
      metadata: { ...(corps.metadata || {}), automatique: true },
    },
  });
  return { paiement, customerId: client.id };
}

export const PREMIER_DELAI = 20;

export async function noterPremier(db, a) {
  return creerEnAttente(db, a);
}

/* À la notification Mollie d'un paiement payé : si c'est le premier mois
   d'un abonnement, on l'active, avec son mandat et sa première échéance :
   le jour choisi qui tombe au moins 20 jours après ce premier paiement. Un
   salon qui commande le 10 en choisissant le 20 vient d'être livré : son
   premier réassort automatique est le 20 du mois suivant, pas dix jours
   plus tard. Ne lève jamais : la suite du paiement ne doit pas en
   dépendre. */
export async function activerSiPremier(db, paiement, maintenant = Date.now()) {
  try {
    if (!paiement || paiement.status !== "paid") return false;
    const a = await lireParPremierPaiement(db, paiement.id);
    if (!a || a.statut !== "attente_mandat") return false;
    if (!paiement.mandateId) return false;
    await activer(db, a.id, {
      mandate_id: paiement.mandateId,
      mandat_type: paiement.method === "creditcard" ? "creditcard" : "directdebit",
      prochaine: prochaineDate(a.jour, ajouterJours(aujourdhuiBruxelles(maintenant), PREMIER_DELAI), true),
    });
    return true;
  } catch (e) {
    return false;
  }
}
