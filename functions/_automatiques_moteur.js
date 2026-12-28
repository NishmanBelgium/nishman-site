/* ==========================================================================
   COMMANDE AUTOMATIQUE — le moteur du jour.

   Réveillé chaque matin (Worker nishman-reveil → /api/automatiques-reveil),
   et en filet par /api/moi. Deux passes :

   1. J−3 : mail de prévenance, au prix du jour, avec ce qui sera retiré
      (rupture, produit sorti du catalogue). Il vaut pré-notification SEPA.
   2. J   : la commande est recalculée (prix du jour, stock du jour, 5 % si
      le franco est encore atteint), créée en devis dans Odoo, et payée par
      un paiement Mollie « recurring » sur le mandat. Le paiement rejoint
      ensuite EXACTEMENT le circuit d'une commande en ligne : à la
      notification « paid », confirmation, facture, étiquette, expédition.
      Un prélèvement SEPA est confirmé par Mollie en un à deux jours
      ouvrables : c'est seulement alors que le colis part. Rien n'est
      expédié avant que l'argent soit là.

   Garde-fous : un verrou de 10 minutes pour la passe entière, et pour
   chaque commande prendrePassage() — une ligne par mois, prise une fois.

   Toutes les dépendances extérieures (catalogue, prix, stock, Odoo,
   Mollie, mail) passent par `deps`, pour que les essais les remplacent.
   ========================================================================== */

import { calculer } from "./_calcul.js";
import { catalogue, tableDePrix } from "./_tarifs.js";
import { stockVendable } from "./_stock.js";
import { appel as appelOdoo, configure as configureOdoo } from "./_odoo.js";
import { creerCommandeOdoo } from "./_commande_odoo.js";
import { appelMollie, configureMollie, paiementsAutorises } from "./_mollie.js";
import { enregistrer } from "./_paiements.js";
import {
  ouverte, eligible, codeAuto, nettoyerSelection, prochaineDate, aujourdhuiBruxelles,
  ajouterJours, PREVENIR_JOURS, PLAFOND_SEPA,
} from "./_automatiques.js";
import {
  preparer, dues, lireParId, changer, reserverPassage, prendrePassage, majPassage,
} from "./_automatiques_db.js";

const VERROU_MS = 10 * 60 * 1000;
const COLONNES_COMPTE = "id, email, salon, pays, prenom, nom, telephone, adresse, code_postal, ville, " +
  "tva, odoo_partner_id, tva_valide, tva_statut, tva_preuve";

/* --- Les dépendances réelles ------------------------------------------- */

function origineDe(env) {
  return String((env && env.ORIGINE) || "https://nishman.be").replace(/\/$/, "");
}

export function depsReelles(env) {
  const origine = origineDe(env);
  return {
    produits: () => catalogue(new Request(origine + "/")),
    prix: () => tableDePrix(env),
    stock: (eans) => stockVendable(env, eans),
    compte: (id) => env.DB.prepare("SELECT " + COLONNES_COMPTE + " FROM comptes WHERE id = ?").bind(id).first(),
    creerCommande: (o) => creerCommandeOdoo(env, o),
    supprimerCommande: (id) => appelOdoo(env, "sale.order", "unlink", [[id]], {}),
    mollie: (chemin, o) => appelMollie(env, chemin, o),
    mail: async ({ to, sujet, html }) => {
      const id = await appelOdoo(env, "mail.mail", "create", [{
        subject: sujet, email_from: '"NISHMAN" <contact@nishman.be>', reply_to: "contact@nishman.be",
        email_to: to, body_html: html, auto_delete: false,
      }], {});
      await appelOdoo(env, "mail.mail", "send", [[id]], {});
    },
  };
}

/* --- Le verrou ------------------------------------------------------------ */

async function prendreVerrou(db, maintenant) {
  await db.exec("CREATE TABLE IF NOT EXISTS automatiques_verrou (id INTEGER PRIMARY KEY, jusqua INTEGER NOT NULL)");
  await db.prepare("INSERT OR IGNORE INTO automatiques_verrou (id, jusqua) VALUES (1, 0)").run();
  const r = await db.prepare("UPDATE automatiques_verrou SET jusqua = ? WHERE id = 1 AND jusqua < ?")
    .bind(maintenant + VERROU_MS, maintenant).run();
  return !!(r && r.meta && r.meta.changes);
}
async function rendreVerrou(db) {
  try { await db.prepare("UPDATE automatiques_verrou SET jusqua = 0 WHERE id = 1").run(); } catch (e) {}
}

/* --- Le calcul du mois ------------------------------------------------------ */

async function preparerMois(a, ctx) {
  const compte = await ctx.deps.compte(a.compte_id);
  if (!compte) return null;
  let selection = {};
  try { selection = JSON.parse(a.selection || "{}"); } catch (e) { selection = {}; }
  let stock = null;
  try { stock = await ctx.deps.stock(Object.keys(selection)); } catch (e) { stock = null; }
  const net = nettoyerSelection(selection, ctx.produits, stock);
  const tvaValide = !!compte.tva_valide;
  const base = {
    selection: net.selection, produits: ctx.produits, prix: ctx.prix, pays: compte.pays,
    tvaValide, mode: a.mode === "retrait" ? "retrait" : "livraison", promo: "", dejaCommande: true,
    cadeau: "", maintenant: ctx.maintenant,
  };
  let resultat = calculer(base);
  // La remise suit la règle du franco, recalculée APRÈS retrait des ruptures.
  if (eligible(resultat.sous_total, compte.pays).ok) resultat = calculer({ ...base, codeUnique: codeAuto() });
  return { compte, resultat, retires: net.retires, tva: { valide: tvaValide, statut: compte.tva_statut || "", preuve: compte.tva_preuve || "" } };
}

/* --- Les mails ---------------------------------------------------------- */

const euros = (n) => Number(n || 0).toFixed(2).replace(".", ",") + " €";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dateLongue = (d) => new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
  .format(new Date(d + "T00:00:00Z"));

function enveloppe(compte, corps) {
  const bonjour = compte.prenom ? "Bonjour " + esc(compte.prenom) + "," : "Bonjour,";
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#101010;max-width:560px">' +
    "<p>" + bonjour + "</p>" + corps +
    '<p>Une question ? Répondez simplement à ce mail.</p><p>L\'équipe NISHMAN<br>' +
    '<span style="color:#8e8a8b;font-size:13px">NBD Distribution — importateur officiel NISHMAN pour la Belgique, la France et le Luxembourg</span></p></div>';
}

function tableau(resultat) {
  let h = '<table style="border-collapse:collapse;width:100%;font-size:14px">';
  for (const l of resultat.lignes) {
    h += '<tr><td style="padding:6px 0;border-bottom:1px solid #eee">' + esc(l.nom) + "</td>" +
      '<td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">' + l.pieces + " pièces</td>" +
      '<td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">' + euros(l.total) + "</td></tr>";
  }
  h += "</table>";
  h += '<p style="margin:12px 0 0">Sous-total HT : ' + euros(resultat.sous_total);
  if (resultat.remise > 0) {
    h += "<br>Remise commande automatique (5 %) : − " + euros(resultat.remise) +
      "<br>Total HT après remise : " + euros(resultat.marchandise);
  }
  h += "<br>Livraison : " + (resultat.port > 0 ? euros(resultat.port) : "offerte") +
    "<br><strong>Total TTC : " + euros(resultat.total) + "</strong></p>";
  return h;
}

function retiresHtml(retires) {
  if (!retires || !retires.length) return "";
  const noms = retires.map((r) => esc(r.nom || r.ean));
  return '<p style="color:#8e4a00">Retiré ce mois-ci, faute de stock : ' + noms.join(", ") + ".</p>";
}

const LIEN = (ctx) => origineDe(ctx.env) + "/pro/compte/#automatique";

export const MAILS = {
  prevenance: (ctx, p, date) => ({
    sujet: "Votre commande automatique du " + dateLongue(date),
    html: enveloppe(p.compte,
      "<p>Votre commande automatique NISHMAN sera passée le <strong>" + dateLongue(date) + "</strong>, aux prix du jour, " +
      "et le montant sera prélevé ce jour-là sur le moyen de paiement enregistré. Le colis part dès le paiement confirmé.</p>" +
      tableau(p.resultat) + retiresHtml(p.retires) +
      '<p>Vous pouvez la modifier, la décaler d\'un mois ou l\'arrêter jusqu\'à la veille : <a href="' + LIEN(ctx) + '">mon espace</a>.</p>'),
  }),
  sautee: (ctx, p, date) => ({
    sujet: "Commande automatique du " + dateLongue(date) + " : rien à envoyer ce mois-ci",
    html: enveloppe(p.compte,
      "<p>Aucun des produits de votre commande automatique n'est disponible aujourd'hui. Nous n'avons rien commandé ni prélevé ce mois-ci ; " +
      "votre commande automatique reste en place pour le mois prochain.</p>" + retiresHtml(p.retires) +
      '<p><a href="' + LIEN(ctx) + '">Modifier ma commande automatique</a></p>'),
  }),
  plafond: (ctx, p, date) => ({
    sujet: "Commande automatique du " + dateLongue(date) + " : notre équipe vous contacte",
    html: enveloppe(p.compte,
      "<p>Ce mois-ci, votre commande automatique (" + euros(p.resultat.total) + " TTC) dépasse le montant qu'un prélèvement " +
      "peut couvrir (" + euros(PLAFOND_SEPA) + "). Rien n'a été prélevé : notre équipe vous contacte aujourd'hui pour la valider avec vous.</p>" +
      tableau(p.resultat)),
  }),
  retires: (ctx, p, date) => ({
    sujet: "Votre commande automatique du " + dateLongue(date) + " est passée",
    html: enveloppe(p.compte,
      "<p>Votre commande automatique du <strong>" + dateLongue(date) + "</strong> est passée. " +
      "Un produit n'était plus disponible aujourd'hui : il a été retiré, et rien n'est facturé pour lui.</p>" +
      retiresHtml(p.retires) + tableau(p.resultat)),
  }),
  echec: (ctx, p) => ({
    sujet: "Votre commande automatique est en pause",
    html: enveloppe(p.compte,
      "<p>Le paiement de votre commande automatique n'a pas pu aboutir. Elle est en pause : rien d'autre ne sera prélevé. " +
      "Notre équipe vous contacte pour la reprendre.</p>" +
      '<p>Vous pouvez aussi la reprendre vous-même depuis <a href="' + LIEN(ctx) + '">votre espace</a>.</p>'),
  }),
};

async function envoyer(ctx, type, p, date) {
  try {
    const m = MAILS[type](ctx, p, date);
    await ctx.deps.mail({ to: p.compte.email, sujet: m.sujet, html: m.html });
  } catch (e) { /* un mail perdu ne doit pas arrêter la passe */ }
}

function reference(date) {
  return "AUTO-" + date.replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 5).toUpperCase();
}

/* --- La passe ------------------------------------------------------------- */

export async function tourner(env, { maintenant = Date.now(), essai = false, actif = ouverte(), deps = null } = {}) {
  if (!actif) return { fait: false, pourquoi: "inactif" };
  const db = env && env.DB;
  if (!db) return { fait: false, pourquoi: "base" };
  if (!deps && !(configureOdoo(env) && configureMollie(env))) return { fait: false, pourquoi: "configuration" };
  // Le même cran d'arrêt que payer.js : une clé « live_ » ne suffit pas,
  // il faut PAIEMENTS_REELS posé à « oui » (voir _mollie.js).
  if (!deps && !paiementsAutorises(env)) return { fait: false, pourquoi: "paiements" };
  await preparer(db);
  if (!(await prendreVerrou(db, maintenant))) return { fait: false, pourquoi: "verrou" };

  const bilan = { fait: true, prevenus: 0, commandes: 0, plafonds: 0, echecs: 0, sautes: 0 };
  const ctx = { env, maintenant, essai, deps: deps || depsReelles(env), produits: null, prix: null };
  try {
    const aujourdhui = aujourdhuiBruxelles(maintenant);
    const aPrevenir = await dues(db, ajouterJours(aujourdhui, PREVENIR_JOURS));
    const aCommander = await dues(db, aujourdhui);
    if (!aPrevenir.length && !aCommander.length) return bilan;
    [ctx.produits, ctx.prix] = await Promise.all([ctx.deps.produits(), ctx.deps.prix()]);

    for (const a of aPrevenir) {
      if (!(await reserverPassage(db, a.id, a.prochaine, "prevenu"))) continue;
      const p = await preparerMois(a, ctx);
      if (p) { await envoyer(ctx, "prevenance", p, a.prochaine); bilan.prevenus++; }
    }

    for (const ligne of aCommander) {
      if (!(await prendrePassage(db, ligne.id, aujourdhui))) continue;
      const a = await lireParId(db, ligne.id);   // relue : arrêtée ou décalée entre-temps ?
      if (!a || a.statut !== "active" || a.prochaine !== aujourdhui) {
        await majPassage(db, ligne.id, aujourdhui, { etape: "sautee", note: "modifiée avant le jour J" });
        continue;
      }
      await commanderMois(a, aujourdhui, ctx, bilan);
    }
    return bilan;
  } catch (e) {
    return { ...bilan, fait: false, pourquoi: String((e && e.message) || e).slice(0, 160) };
  } finally {
    await rendreVerrou(db);
  }
}

async function commanderMois(a, date, ctx, bilan) {
  const db = ctx.env.DB;
  const suivante = prochaineDate(a.jour, date);
  const p = await preparerMois(a, ctx);
  if (!p) {
    await majPassage(db, a.id, date, { etape: "echouee", note: "compte introuvable" });
    await changer(db, a.id, { statut: "pause" });
    bilan.echecs++; return;
  }

  if (!p.resultat.lignes.length) {
    await majPassage(db, a.id, date, { etape: "sautee", note: "aucun produit disponible" });
    await changer(db, a.id, { prochaine: suivante });
    await envoyer(ctx, "sautee", p, date);
    bilan.sautes++; return;
  }

  const valeur = (Math.round(Number(p.resultat.total) * 100) / 100).toFixed(2);
  if (a.mandat_type !== "creditcard" && Number(p.resultat.total) > PLAFOND_SEPA) {
    await majPassage(db, a.id, date, { etape: "plafond", montant: valeur, note: "au-delà du plafond SEPA : à valider par l'équipe" });
    await changer(db, a.id, { prochaine: suivante });
    await envoyer(ctx, "plafond", p, date);
    bilan.plafonds++; return;
  }

  let livraison = null;
  try { livraison = a.livraison ? JSON.parse(a.livraison) : null; } catch (e) { livraison = null; }
  const ref = reference(date);
  let commande;
  try {
    commande = await ctx.deps.creerCommande({ compte: p.compte, resultat: p.resultat, livraison, ref, tva: p.tva, origine: null });
  } catch (e) {
    await echecCreation(a, date, p, ctx, "Odoo : " + String((e && e.message) || e).slice(0, 120));
    bilan.echecs++; return;
  }
  if (commande.ecart !== null && commande.ecart !== undefined && commande.ecart !== 0) {
    try { await ctx.deps.supprimerCommande(commande.id); } catch (e) {}
    await echecCreation(a, date, p, ctx, "écart de montant avec Odoo");
    bilan.echecs++; return;
  }

  let paiement;
  try {
    paiement = await ctx.deps.mollie("/payments", {
      method: "POST",
      body: {
        amount: { currency: "EUR", value: valeur },
        description: "NISHMAN " + (commande.nom || ref) + " (commande automatique)",
        webhookUrl: origineDe(ctx.env) + "/api/mollie-notification",
        customerId: a.mollie_customer_id,
        mandateId: a.mollie_mandate_id,
        sequenceType: "recurring",
        metadata: { ref, odoo_order_id: commande.id, compte_id: a.compte_id, automatique_id: a.id },
      },
    });
    if (!paiement || !paiement.id) throw new Error("paiement incomplet");
  } catch (e) {
    try { await ctx.deps.supprimerCommande(commande.id); } catch (e2) {}
    await echecCreation(a, date, p, ctx, "Mollie : " + String((e && e.message) || e).slice(0, 120));
    bilan.echecs++; return;
  }

  await enregistrer(db, {
    mollie_id: paiement.id, ref, compte_id: a.compte_id, odoo_order_id: commande.id,
    odoo_nom: commande.nom || "", montant: valeur, devise: "EUR", campagne: "commande-automatique",
  });
  await db.prepare("UPDATE paiements SET automatique_id = ? WHERE mollie_id = ?").bind(a.id, paiement.id).run();
  await majPassage(db, a.id, date, { etape: "commandee", odoo_nom: commande.nom || "", mollie_id: paiement.id, montant: valeur });
  await changer(db, a.id, { prochaine: suivante });
  if (p.retires.length) await envoyer(ctx, "retires", p, date);
  bilan.commandes++;
}

async function echecCreation(a, date, p, ctx, note) {
  const db = ctx.env.DB;
  await majPassage(db, a.id, date, { etape: "echouee", note });
  await changer(db, a.id, { statut: "pause", echecs: (Number(a.echecs) || 0) + 1, prochaine: prochaineDate(a.jour, date) });
  await envoyer(ctx, "echec", p, date);
}

/* À la notification Mollie d'un paiement de commande automatique.
   `notre` : l'état traduit par mollie-notification (paye, echoue, expire,
   annule). Ne lève jamais : la suite habituelle du paiement continue. */
export async function apresPaiementAuto(env, db, enregistre, notre, { deps = null, maintenant = Date.now() } = {}) {
  try {
    const id = Number(enregistre && enregistre.automatique_id);
    if (!id) return false;
    const a = await lireParId(db, id);
    if (!a) return false;
    const r = await db.prepare("SELECT date_prevue FROM automatiques_passages WHERE automatique_id = ? AND mollie_id = ?")
      .bind(id, enregistre.mollie_id).first();
    const date = r && r.date_prevue;
    if (notre === "paye") {
      if (date) await majPassage(db, id, date, { etape: "payee" });
      return true;
    }
    if (notre === "echoue" || notre === "expire" || notre === "annule") {
      if (date) await majPassage(db, id, date, { etape: "echouee", note: "prélèvement " + notre });
      await changer(db, id, { statut: "pause", echecs: (Number(a.echecs) || 0) + 1 });
      const ctx = { env, maintenant, deps: deps || depsReelles(env) };
      const compte = await ctx.deps.compte(a.compte_id);
      if (compte) await envoyer(ctx, "echec", { compte }, date);
      return true;
    }
    return false;
  } catch (e) {
    return false;
  }
}
