/* ==========================================================================
   LES RELANCES AUTOMATIQUES DES COMPTES PRO SANS COMMANDE (plan de janvier 2027)

   Le constat du 27/12/2026 : sur les comptes pro ouverts par la pub en
   décembre, 15 % seulement ont commandé, et personne ne les relançait après
   l'inscription. Le plan fixe un parcours identique pour chaque nouveau
   compte :
     - J0  : un mail de bienvenue (prix ouverts, comment commander, offre du mois) ;
     - J+1 : un WhatsApp personnel du commercial (humain : liste d'appels) ;
     - J+3 : un mail de rappel de l'offre ;
     - J+7 : un mail « une question avant votre première commande ? », et l'appel
             du commercial (humain : liste d'appels).
   Ce fichier fait les trois mails. Les deux gestes humains restent à l'équipe.

   L'INTERRUPTEUR EST À false : rien ne part tant que Dilhan n'a pas dit « go »
   (plan d'attaque de janvier). Le passer à true est la seule chose à changer.

   COMME LE BALAI DE TVA (_tva_balai.js) : le site n'a pas de tâche planifiée,
   il a du passage. /api/moi appelle relancerSiDu() en arrière-plan ; un
   verrou en base limite à un passage toutes les dix minutes, trois mails au
   plus par passage. Personne n'attend.

   CE QUI N'EST JAMAIS RELANCÉ :
   - un compte qui a commandé, par le site (paiement, devis) ou autrement
     (commande confirmée dans Odoo : un commercial a pu la prendre au
     téléphone). Odoo est relu juste avant chaque envoi ;
   - un compte créé avant DEPART : les comptes plus anciens ont leur propre
     mail, préparé à la main et envoyé une seule fois sur l'accord de Dilhan ;
   - un compte qui a répondu STOP (comptes.relances_stop = 1) ;
   - un compte de test ou interne (nishman, nbd).
   Chaque étape part une seule fois (table relances_comptes, clé compte + étape).
   ========================================================================== */

import { appel, configure as configureOdoo } from "./_odoo.js";
import { offreOuverte as offreJanvierOuverte } from "./_offre_janvier.js";

export const ACTIVE = false;

// Seuls les comptes créés à partir de ce moment entrent dans le parcours.
export const DEPART = "2026-12-31T23:00:00.000Z";   // 1er janvier 2027, 00h00 à Bruxelles

const ECART_MINUTES = 10;
const MAX_PAR_PASSAGE = 3;
const HEURE = 3600 * 1000;

export const ETAPES = [
  { cle: "j0", apres: 0.25 * HEURE, jusqua: 48 * HEURE },
  { cle: "j3", apres: 72 * HEURE,   jusqua: 6 * 24 * HEURE },
  { cle: "j7", apres: 168 * HEURE,  jusqua: 12 * 24 * HEURE },
];

function echapper(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const SITE = "https://nishman.be";
const BOUTON = (lien, texte) =>
  '<p style="margin:22px 0"><a href="' + lien + '" style="display:inline-block;padding:13px 22px;background:#101010;color:#fff;'
  + 'text-decoration:none;border-radius:6px;font-weight:700">' + echapper(texte) + "</a></p>";

function paliers() {
  return '<p style="margin:0 0 6px"><b>En janvier, sur votre commande HT :</b></p>'
    + '<ul style="margin:0 0 12px;padding-left:18px;line-height:1.6">'
    + "<li>dès 300 € : 12 eaux de Cologne offertes ;</li>"
    + "<li>dès 500 € : + 12 poudres coiffantes ;</li>"
    + "<li>dès 700 € : + 12 Aqua Wax.</li></ul>"
    + '<p style="margin:0 0 12px">Les produits offerts s\'ajoutent tout seuls à votre commande, et vous choisissez le parfum.</p>';
}

function pied() {
  return '<p style="margin:26px 0 0;color:#777;font-size:12px;line-height:1.6">NISHMAN · importateur officiel pour la Belgique, '
    + "la France et le Luxembourg · NBD Distribution SRL. Expédié sous 48 h. Livraison offerte dès 300 € HT en Belgique, "
    + (Date.now() < Date.UTC(2027, 0, 31, 23) ? "en France et au Luxembourg en janvier" : "dès 500 € HT en France et au Luxembourg") + ".<br>Vous recevez ce message parce que vous avez ouvert un compte professionnel "
    + "sur nishman.be. Pour ne plus en recevoir, répondez simplement « STOP ».</p>";
}

function enveloppe(html) {
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#101010;max-width:560px;line-height:1.55">'
    + '<div style="border-bottom:3px solid #ED9B24;padding-bottom:10px;margin-bottom:18px;font-weight:900;letter-spacing:.08em">NISHMAN</div>'
    + html + pied() + "</div>";
}

/** Le sujet et le corps de chaque étape. Le bloc de l'offre n'apparaît que pendant l'offre. */
export function message(etape, compte, maintenant) {
  const p = compte.prenom ? echapper(compte.prenom) : "";
  const bonjour = "<p>Bonjour" + (p ? " " + p : "") + ",</p>";
  const offre = offreJanvierOuverte(maintenant);
  const lien = SITE + "/produits/?c=mail-relance-" + etape;
  if (etape === "j0") {
    return {
      sujet: "Bienvenue chez NISHMAN : vos prix salon sont ouverts",
      html: enveloppe(bonjour
        + "<p>Votre compte professionnel est prêt" + (compte.salon ? " pour <b>" + echapper(compte.salon) + "</b>" : "")
        + ". Vous voyez maintenant les prix salon de toute la gamme NISHMAN, et vous commandez vous-même, sans devis.</p>"
        + (offre ? paliers() : "")
        + BOUTON(lien, "Voir le catalogue et commander")
        + "<p>Une question sur un produit ou une quantité ? Répondez à ce mail, nous vous répondons le jour même.</p>"
        + "<p>L'équipe NISHMAN</p>"),
    };
  }
  if (etape === "j3") {
    return {
      sujet: offre ? "Vos 12 eaux de Cologne offertes vous attendent" : "Votre catalogue NISHMAN aux prix salon",
      html: enveloppe(bonjour
        + "<p>Vous avez ouvert votre compte pro il y a quelques jours. Votre première commande se passe en ligne en deux minutes, "
        + "et nous l'expédions sous 48 h depuis notre stock.</p>"
        + (offre ? paliers() : "")
        + BOUTON(lien, "Passer ma première commande")
        + "<p>L'équipe NISHMAN</p>"),
    };
  }
  return {
    sujet: "Une question avant votre première commande ?",
    html: enveloppe(bonjour
      + "<p>Nous voyons que vous n'avez pas encore commandé. Il vous manque peut-être une information : les quantités par carton, "
      + "un parfum, un délai, les conditions de livraison ?</p>"
      + "<p>Répondez à ce mail avec votre question, ou indiquez-nous un moment pour vous appeler : un membre de l'équipe vous "
      + "rappelle.</p>"
      + (offre ? paliers() : "")
      + BOUTON(lien, "Voir le catalogue")
      + "<p>L'équipe NISHMAN</p>"),
  };
}

async function tables(db) {
  try {
    await db.exec("CREATE TABLE IF NOT EXISTS relances_comptes (compte_id INTEGER, etape TEXT, envoye_le TEXT, mail_id INTEGER, "
      + "PRIMARY KEY (compte_id, etape))");
  } catch (e) { /* déjà là */ }
  try { await db.exec("CREATE TABLE IF NOT EXISTS relances_verrou (cle TEXT PRIMARY KEY, le TEXT)"); } catch (e) { /* déjà là */ }
  try { await db.exec("ALTER TABLE comptes ADD COLUMN relances_stop INTEGER"); } catch (e) { /* déjà là */ }
}

/** A-t-il déjà commandé ? Le site d'abord (sans appel), Odoo ensuite. */
async function aCommande(env, compte, { odoo = true } = {}) {
  const db = env.DB;
  const site = await db.prepare(
    "SELECT (SELECT COUNT(*) FROM paiements WHERE compte_id = ?1 AND statut = 'paye') + "
    + "(SELECT COUNT(*) FROM parcours_pro WHERE compte_id = ?1 AND etape IN ('devis','paye')) AS n"
  ).bind(compte.id).first().catch(() => null);
  if (site && Number(site.n) > 0) return true;
  if (!compte.odoo_partner_id || !odoo) return false;
  const n = await appel(env, "sale.order", "search_count",
    [[["partner_id", "child_of", Number(compte.odoo_partner_id)], ["state", "in", ["sale", "done"]]]], {});
  return Number(n) > 0;
}

/**
 * Le passage : au plus un toutes les dix minutes, trois mails au plus.
 * Ne lève jamais. `force` sert aux essais (relance même interrupteur fermé,
 * sans rien envoyer : `essai: true` rend seulement ce qui partirait).
 */
export async function relancerSiDu(env, { essai = false, maintenant = Date.now() } = {}) {
  if (!ACTIVE && !essai) return { fait: false, pourquoi: "inactif" };
  if (!env || !env.DB) return { fait: false, pourquoi: "base" };
  if (!essai && !configureOdoo(env)) return { fait: false, pourquoi: "odoo" };
  const db = env.DB;
  try {
    await tables(db);
    if (!essai) {
      const seuil = new Date(maintenant - ECART_MINUTES * 60000).toISOString();
      const pris = await db.prepare(
        "INSERT INTO relances_verrou (cle, le) VALUES ('dernier', ?1) ON CONFLICT(cle) DO UPDATE SET le = ?1 WHERE le < ?2"
      ).bind(new Date(maintenant).toISOString(), seuil).run();
      if (!pris.meta || !pris.meta.changes) return { fait: false, pourquoi: "verrou" };
    }

    const candidats = (await db.prepare(
      "SELECT id, email, salon, prenom, pays, cree_le, odoo_partner_id FROM comptes "
      + "WHERE cree_le >= ?1 AND COALESCE(etat, 'actif') = 'actif' AND COALESCE(relances_stop, 0) = 0 "
      + "AND lower(email) NOT LIKE '%nishman%' AND lower(email) NOT LIKE '%nbd%' "
      + "ORDER BY cree_le LIMIT 200"
    ).bind(DEPART).all()).results || [];

    const prevus = [];
    for (const c of candidats) {
      const age = maintenant - Date.parse(c.cree_le);
      for (const e of ETAPES) {
        if (age < e.apres || age > e.jusqua) continue;
        const deja = await db.prepare("SELECT 1 FROM relances_comptes WHERE compte_id = ?1 AND etape = ?2")
          .bind(c.id, e.cle).first();
        if (!deja) prevus.push({ compte: c, etape: e.cle });
      }
    }

    const faits = [];
    for (const p of prevus) {
      if (faits.length >= MAX_PAR_PASSAGE) break;
      if (essai) {
        if (!(await aCommande(env, p.compte, { odoo: false }))) {
          faits.push({ compte_id: p.compte.id, etape: p.etape, sujet: message(p.etape, p.compte, maintenant).sujet });
        }
        continue;
      }
      let commande = true;
      try { commande = await aCommande(env, p.compte); } catch (e) { commande = true; }   // Odoo muet : on ne relance pas à l'aveugle
      if (commande) {
        await db.prepare("INSERT OR IGNORE INTO relances_comptes (compte_id, etape, envoye_le, mail_id) VALUES (?1, ?2, ?3, NULL)")
          .bind(p.compte.id, p.etape, "commande:" + new Date(maintenant).toISOString()).run();
        continue;
      }
      const m = message(p.etape, p.compte, maintenant);
      const id = await appel(env, "mail.mail", "create", [{
        subject: m.sujet,
        email_from: '"NISHMAN" <contact@nishman.be>',
        reply_to: "contact@nishman.be",
        email_to: p.compte.email,
        body_html: m.html,
        auto_delete: false,
      }], {});
      await appel(env, "mail.mail", "send", [[id]], {});
      await db.prepare("INSERT OR IGNORE INTO relances_comptes (compte_id, etape, envoye_le, mail_id) VALUES (?1, ?2, ?3, ?4)")
        .bind(p.compte.id, p.etape, new Date(maintenant).toISOString(), id).run();
      faits.push({ compte_id: p.compte.id, etape: p.etape, mail_id: id });
    }
    return { fait: true, prevus: prevus.length, faits };
  } catch (e) {
    return { fait: false, pourquoi: String((e && e.message) || e).slice(0, 160) };
  }
}
