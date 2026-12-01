/* ==========================================================================
   LA VIGIE — le site se surveille lui-même, et prévient.

   1er décembre 2026, jour du lancement de la pub de décembre. Trois pannes
   dans la journée : la remise de 15 % refusée au paiement (de minuit à
   13 h 52), les comptes français sans numéro de TVA lisible, puis un écart
   d'un centime. La première, personne ne l'a vue avant qu'un client
   luxembourgeois appelle Dilhan. Le contrôle programmé de 7 h 12 ne
   joignait même pas le site (une tâche dans le nuage n'en a pas le droit)
   et ne vérifiait que trois réglages d'Odoo.

   La vigie vit DANS le site. Deux gardes :

   1. UNE COMMANDE D'ESSAI PAR HEURE, par pays. Belgique, France avec et
      sans numéro de TVA, Luxembourg ; trois références à demi-centime
      (quantités 1, 3, 5) ; la remise de bienvenue. Créée en brouillon
      dans Odoo sur la fiche de NBD elle-même, comparée au centime, puis
      effacée. C'est exactement ce qu'un salon fait — moins le paiement.
      Elle se déclenche au passage des visiteurs (/api/moi, /api/mesure),
      après leur réponse : le site n'a pas de tâche planifiée, mais il a
      du monde toute la journée. Au plus une fois par heure, verrou en base.

   2. UN VRAI CLIENT BLOQUÉ = UN E-MAIL. Le journal d'incidents existait
      déjà ; il ne sonnait pas. Une panne du serveur ou une page d'erreur
      Cloudflare sur le panier, le paiement, le devis, la boutique ou
      l'inscription envoie un e-mail à contact@nishman.be — une fois par
      heure et par motif, pour ne pas noyer la boîte. Une coupure réseau
      chez le client (« Load failed ») n'alerte pas : ce n'est pas nous.

   Les e-mails partent par Odoo (mail.mail), comme les confirmations de
   commande : aucun service de plus, aucune clé de plus.
   ========================================================================== */

import { configure as configureOdoo, appel as appelOdoo } from "./_odoo.js";
import { calculer } from "./_calcul.js";
import { catalogue as catalogueSite, donneesPortier } from "./_tarifs.js";
import { creerCommandeOdoo } from "./_commande_odoo.js";
import { nettoyerBrouillon } from "./_apres_paiement.js";
import { noterIncident } from "./_incidents.js";
import { estAdresseAdmin } from "./_commun.js";

const ECART_MINUTES = 55;
const ALERTE_MINUTES = 60;
const DESTINATAIRE = "contact@nishman.be";

const PAR_DEFAUT = {
  estAdmin: estAdresseAdmin,
  catalogue: (request) => catalogueSite(request),
  tableDePrix: (env) => donneesPortier(env),
  creerCommande: (env, args) => creerCommandeOdoo(env, args),
  effacer: (env, id) => nettoyerBrouillon(env, id),
  envoyerAlerte: envoyerParOdoo,
};

const NOMS = { BE: "Belgique", FR: "France", LU: "Luxembourg" };

/** Les paniers d'essai : ce qu'un salon de chaque pays fait réellement. */
export function scenarios() {
  return [
    { pays: "BE", tvaValide: true, promo: "FIRST10" },
    { pays: "FR", tvaValide: false, promo: "FIRST10" },
    { pays: "FR", tvaValide: true, promo: "FIRST10" },
    { pays: "LU", tvaValide: false, promo: "FIRST10" },
  ];
}

async function tables(db) {
  await db.exec("CREATE TABLE IF NOT EXISTS vigie (cle TEXT PRIMARY KEY, le TEXT, etat TEXT, detail TEXT)");
}

/** Prend le tour si le dernier date de plus de `minutes`. */
async function prendre(db, cle, minutes) {
  const maintenant = new Date().toISOString();
  const seuil = new Date(Date.now() - minutes * 60000).toISOString();
  const r = await db.prepare(
    "INSERT INTO vigie (cle, le) VALUES (?1, ?2) ON CONFLICT(cle) DO UPDATE SET le = ?2 WHERE vigie.le < ?3"
  ).bind(cle, maintenant, seuil).run();
  return !!(r && r.meta && r.meta.changes);
}

/**
 * La commande d'essai de l'heure, si elle est due. Ne lève jamais.
 * Rend { fait, echecs[], details[] }.
 */
export async function veillerSiDu(env, request, deps = PAR_DEFAUT) {
  try {
    if (!env || !env.DB || !configureOdoo(env)) return { fait: false, pourquoi: "config" };
    const db = env.DB;
    await tables(db);
    if (!(await prendre(db, "essai", ECART_MINUTES))) return { fait: false, pourquoi: "trop_tot" };

    const r = await db.prepare(
      "SELECT * FROM comptes WHERE etat = 'actif' AND odoo_partner_id IS NOT NULL ORDER BY id"
    ).all();
    const admin = ((r && r.results) || []).find((c) => deps.estAdmin(env, c.email));
    if (!admin) return { fait: false, pourquoi: "pas_de_compte_nbd" };

    const [produits, grille] = await Promise.all([deps.catalogue(request), deps.tableDePrix(env)]);
    const prix = (grille && grille.prices) || {};
    /* La grille de prix figée : le site sert sa copie de secours depuis
     * plus de trois heures, donc le portier (le script Google qui tient
     * les prix) ne répond plus. Les clients voient des prix, mais plus
     * les bons si la grille change. C'était le seul travail utile de la
     * veille horaire des tarifs, qui dépendait du PC (1/12/2026). */
    const figee = grille && grille.source === "secours" && Number(grille.age_s) > 3 * 3600
      ? [{ scenario: "Grille de prix", motif: "figée depuis " + Math.round(Number(grille.age_s) / 3600) +
           " h : le portier (script Google des prix) ne répond plus, le site sert sa copie de secours" }]
      : [];
    const tarifes = produits
      .filter((p) => p && /^\d+$/.test(String(p.ean || "")) && prix[p.ean] > 0)
      .sort((a, b) => prix[a.ean] - prix[b.ean])
      .slice(0, 3);
    if (tarifes.length < 1) return finir(db, deps, env, [{ scenario: "catalogue", motif: "aucune référence tarifée" }], []);
    const selection = {};
    tarifes.forEach((p, i) => { selection[p.ean] = { u: [1, 3, 5][i], b: 0 }; });

    const echecs = [...figee], details = [];
    for (const s of scenarios()) {
      const nom = NOMS[s.pays] + (s.pays === "FR" ? (s.tvaValide ? " (avec n° de TVA)" : " (sans n° de TVA)") : "");
      const compte = { ...admin, pays: s.pays, tva_valide: s.tvaValide ? 1 : 0 };
      const resultat = calculer({ selection, produits, prix, pays: s.pays, tvaValide: s.tvaValide,
                                  mode: "retrait", promo: s.promo, dejaCommande: false });
      let commande = null;
      try {
        commande = await deps.creerCommande(env, { compte, resultat, livraison: null, ref: "VIGIE-SITE",
                                                   nom: "VIGIE-" + s.pays + (s.tvaValide ? "-TVA" : ""),
                                                   tva: { statut: s.tvaValide ? "valide" : "", preuve: "" } });
        if (commande.ecart !== 0 && commande.ecart !== null) {
          echecs.push({ scenario: nom, motif: "écart de " + commande.ecart + " € entre le site et Odoo (site " +
                        resultat.total + " € TTC)" });
        } else {
          details.push(nom + " : " + resultat.total + " € TTC, au centime");
        }
      } catch (e) {
        echecs.push({ scenario: nom, motif: (e && e.code ? "[" + e.code + "] " : "") + String((e && e.message) || e).slice(0, 160) });
      } finally {
        if (commande && commande.id) {
          try {
            const x = await deps.effacer(env, commande.id);
            if (!x || !x.fait) echecs.push({ scenario: nom, motif: "devis d'essai " + (commande.nom || commande.id) + " RESTÉ dans Odoo" });
          } catch (e) {
            echecs.push({ scenario: nom, motif: "devis d'essai " + (commande.nom || commande.id) + " RESTÉ dans Odoo" });
          }
        }
      }
    }
    return finir(db, deps, env, echecs, details);
  } catch (e) {
    return { fait: false, pourquoi: "exception", detail: String((e && e.message) || e).slice(0, 200) };
  }
}

async function finir(db, deps, env, echecs, details) {
  const etat = echecs.length ? "alerte" : "ok";
  const texte = echecs.length
    ? echecs.map((x) => x.scenario + " — " + x.motif).join(" ; ")
    : details.join(" ; ");
  try {
    await db.prepare("UPDATE vigie SET etat = ?2, detail = ?3 WHERE cle = ?1").bind("essai", etat, texte.slice(0, 1000)).run();
  } catch (e) { /* l'état se réécrit au prochain tour */ }
  if (echecs.length) {
    try {
      await noterIncident(db, { etape: "vigie", cause: "serveur", statut: 0, detail: texte.slice(0, 300) });
    } catch (e) { /* le journal peut manquer, l'alerte part quand même */ }
    if (await prendre(db, "alerte:vigie", ALERTE_MINUTES)) {
      const pays = [...new Set(echecs.map((x) => x.scenario))].join(", ");
      await deps.envoyerAlerte(env,
        "ALERTE nishman.be — la commande d'essai échoue : " + pays,
        "La commande d'essai que le site passe chaque heure vient d'échouer.\n\n" +
        echecs.map((x) => "• " + x.scenario + " : " + x.motif).join("\n") +
        "\n\nUn vrai client dans ce cas ne peut probablement pas commander en ce moment. " +
        "Le détail est dans le journal des incidents du site (/api/incidents?jours=1, compte NBD).");
    }
  }
  return { fait: true, etat, echecs, details };
}

/* ---------- Les vrais clients bloqués ---------- */

const ETAPES_GRAVES = ["panier", "paiement", "devis", "boutique", "inscription", "compte"];

/** Un incident remonté par un client : alerte si c'est nous, une fois par heure et par motif. */
export async function alerterSiGrave(env, info, deps = PAR_DEFAUT) {
  try {
    if (!env || !env.DB || !info) return false;
    const etape = String(info.etape || "");
    const cause = String(info.cause || "");
    const statut = Number(info.statut) || 0;
    if (!ETAPES_GRAVES.includes(etape)) return false;
    const grave = (cause === "serveur" && statut >= 500) || (cause === "reponse-illisible" && statut >= 500);
    if (!grave) return false;
    await tables(env.DB);
    /* Le point d'entrée des incidents est public : le motif est ramené à
     * une liste fermée, sinon n'importe qui ferait partir un e-mail par
     * motif inventé. */
    const brut = (String(info.detail || "").match(/motif=([a-z_]+)/) || [])[1] || "";
    const motif = ["ecart", "registre", "odoo", "mollie", "mollie_incomplet", "stock", "cadeau_stock",
                   "position_introuvable", "produits_inconnus", "livraison_introuvable"].includes(brut) ? brut
      : /Worker threw exception|Error 1\d{3}/i.test(String(info.detail || "")) ? "cloudflare" : "autre";
    if (!(await prendre(env.DB, "alerte:" + etape + ":" + motif, ALERTE_MINUTES))) return false;
    await deps.envoyerAlerte(env,
      "ALERTE nishman.be — un client bloqué (" + etape + ", " + motif + ")",
      "Un client vient d'échouer à l'étape « " + etape + " »" + (info.pays ? " (" + info.pays + ")" : "") + ".\n\n" +
      "Ce qu'il a reçu : " + String(info.detail || "").slice(0, 300) + "\n\n" +
      "Une seule alerte par heure pour ce motif. Le détail : /api/incidents?jours=1 (compte NBD).");
    return true;
  } catch (e) { return false; }
}

async function envoyerParOdoo(env, sujet, texte) {
  if (!configureOdoo(env)) return;
  const html = "<div style=\"font-family:Arial,sans-serif;font-size:14px\">" +
    String(texte).split("\n").map((l) => l.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c])).join("<br>") +
    "</div>";
  const id = await appelOdoo(env, "mail.mail", "create", [{
    subject: sujet, email_from: '"Vigie nishman.be" <contact@nishman.be>',
    email_to: DESTINATAIRE, body_html: html, auto_delete: false,
  }], {});
  await appelOdoo(env, "mail.mail", "send", [[id]], {});
}
