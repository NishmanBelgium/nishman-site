/* ==========================================================================
   COMMANDE AUTOMATIQUE — ce que le salon voit et change dans son espace.

   vue()  : son abonnement, chiffré au prix du jour (ce qu'il paierait si
            la commande partait aujourd'hui), avec la remise si le franco
            est atteint.
   agir() : quantités, jour, décaler d'un mois, pause, reprise, arrêt.

   Une date d'échéance n'est jamais posée à moins de 3 jours : le mail de
   prévenance (J−3, pré-notification SEPA) doit pouvoir partir.
   Branché par api/automatique.js, qui s'occupe de la session.
   ========================================================================== */

import { calculer } from "./_calcul.js";
import { catalogue, tableDePrix } from "./_tarifs.js";
import {
  eligible, codeAuto, nettoyerSelection, prochaineDate, aujourdhuiBruxelles, ajouterJours, PREVENIR_JOURS,
} from "./_automatiques.js";
import { lireParCompte, changer } from "./_automatiques_db.js";

function depsReelles(env, request) {
  const origine = request ? new URL(request.url).origin : "https://nishman.be";
  return { produits: () => catalogue(new Request(origine + "/")), prix: () => tableDePrix(env) };
}

function refus(statut, code, message) {
  const e = new Error(message);
  e.statut = statut; e.code = code;
  return e;
}

function chiffrer(selection, compte, produits, prix, maintenant) {
  const net = nettoyerSelection(selection, produits, null);
  const base = {
    selection: net.selection, produits, prix, pays: compte.pays, tvaValide: !!compte.tva_valide,
    mode: "livraison", promo: "", dejaCommande: true, cadeau: "", maintenant,
  };
  let r = calculer(base);
  const e = eligible(r.sous_total, compte.pays);
  if (e.ok) r = calculer({ ...base, codeUnique: codeAuto() });
  return { r, e, retires: net.retires };
}

function forme(a, chiffre) {
  const { r, e, retires } = chiffre;
  return {
    statut: a.statut, jour: a.jour, prochaine: a.prochaine, mandat: a.mandat_type || "",
    lignes: r.lignes.map((l) => ({ ean: l.ean, nom: l.nom, unites: l.unites, cartons: l.cartons,
      par_carton: l.par_carton, pieces: l.pieces, prix_unitaire: l.prix_unitaire, total: l.total })),
    sous_total: r.sous_total, remise: r.remise, total_ht: r.marchandise, port: r.port, tva: r.tva, total: r.total,
    eligible: e.ok, seuil: e.seuil, manque: e.manque, retires,
  };
}

export async function vue(env, compte, { deps = null, request = null, maintenant = Date.now() } = {}) {
  const a = await lireParCompte(env.DB, compte.id);
  if (!a || a.statut === "attente_mandat") return { abo: null };
  const d = deps || depsReelles(env, request);
  const [produits, prix] = await Promise.all([d.produits(), d.prix()]);
  let sel = {};
  try { sel = JSON.parse(a.selection || "{}"); } catch (x) { sel = {}; }
  return { abo: forme(a, chiffrer(sel, compte, produits, prix, maintenant)) };
}

/* La première date possible : au moins PREVENIR_JOURS jours après aujourd'hui. */
function apresPrevenance(jour, maintenant) {
  return prochaineDate(jour, ajouterJours(aujourdhuiBruxelles(maintenant), PREVENIR_JOURS - 1));
}

export async function agir(env, compte, corps, { deps = null, request = null, maintenant = Date.now() } = {}) {
  const db = env.DB;
  const a = await lireParCompte(db, compte.id);
  if (!a || a.statut === "arretee") throw refus(404, "aucune", "Aucune commande automatique en cours.");
  const action = String((corps && corps.action) || "");
  const enCours = a.statut === "active" || a.statut === "pause";

  if (action === "arreter") {
    await changer(db, a.id, { statut: "arretee" });
  } else if (!enCours) {
    throw refus(409, "attente", "Votre commande automatique attend encore son premier paiement.");
  } else if (action === "pause") {
    await changer(db, a.id, { statut: "pause" });
  } else if (action === "reprendre") {
    await changer(db, a.id, { statut: "active", echecs: 0, prochaine: apresPrevenance(a.jour, maintenant) });
  } else if (action === "decaler") {
    await changer(db, a.id, { prochaine: prochaineDate(a.jour, a.prochaine || aujourdhuiBruxelles(maintenant)) });
  } else if (action === "jour") {
    const n = Math.min(28, Math.max(1, Math.floor(Number(corps.jour) || 0)));
    if (!Number(corps.jour)) throw refus(400, "jour", "Choisissez un jour entre 1 et 28.");
    await changer(db, a.id, { jour: n, prochaine: apresPrevenance(n, maintenant) });
  } else if (action === "quantites") {
    const d = deps || depsReelles(env, request);
    const [produits, prix] = await Promise.all([d.produits(), d.prix()]);
    const brut = corps && typeof corps.selection === "object" && !Array.isArray(corps.selection) ? corps.selection : {};
    const propre = {};
    for (const [ean, q] of Object.entries(brut)) {
      const u = Math.max(0, Math.floor(Number(q && q.u) || 0));
      const b = Math.max(0, Math.floor(Number(q && q.b) || 0));
      if (u || b) propre[ean] = { u, b };
    }
    const net = nettoyerSelection(propre, produits, null).selection;
    const c = chiffrer(net, compte, produits, prix, maintenant);
    if (!c.e.ok) {
      throw refus(400, "auto_franco", "La commande automatique demande au moins " + c.e.seuil +
        " € HT de produits. Il manque " + Number(c.e.manque).toFixed(2).replace(".", ",") + " €.");
    }
    await changer(db, a.id, { selection: net });
  } else {
    throw refus(400, "action", "Action inconnue.");
  }
  return vue(env, compte, { deps, request, maintenant });
}
