/* ==========================================================================
   GALA — les billets nominatifs et les places offertes.

   Une réservation (gala_inscriptions) peut porter plusieurs places. Chaque
   place devient, au paiement vérifié, un BILLET nominatif (gala_billets) :
     — « moi »    : la place de l'acheteur ;
     — « invite » : une personne qui l'accompagne (nom à compléter plus tard
                    si besoin, jusqu'au 20/01) ;
     — « cadeau » : une place offerte. Le destinataire reçoit son invitation
                    au moment choisi : dès le paiement, à une date (par ex.
                    le 24 décembre), ou jamais par nous (l'acheteur la remet
                    lui-même, imprimée ou transférée).

   Ce qui protège un événement « très select » :
     — un billet = un code aléatoire de 128 bits, impossible à deviner ; la
       page du billet ne montre ni e-mail ni téléphone ;
     — à l'entrée, le QR code ouvre la page d'accueil réservée à NBD, qui dit
       qui est la personne et si le billet est déjà passé (double entrée
       signalée en rouge) ;
     — les noms se figent le 20/01 à minuit (après, seul NBD les change) ;
     — les billets ne naissent qu'une fois, après vérification du paiement
       auprès de Mollie, et jamais deux fois pour la même réservation.
   ========================================================================== */

import { appel, configure as configureOdoo } from "./_odoo.js";
import { echapper, textes, nomFormule, LANGUES, LIEU, cadre as cadreGala } from "./_gala.js";

export const CLOTURE_NOMS = "2027-01-20T23:59:00+01:00";
export const ENVOI_MIN_JOURS = 0;
export const ENVOI_MAX = "2027-01-20";

let pret = false;
export async function preparerBillets(db) {
  if (pret || !db) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS gala_billets (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, inscription_id INTEGER NOT NULL, " +
      "rang INTEGER NOT NULL, formule TEXT NOT NULL, type TEXT NOT NULL, " +
      "prenom TEXT, nom TEXT, email TEXT, message TEXT, de_la_part TEXT, " +
      "envoi TEXT, envoi_le TEXT, envoye_le TEXT, statut TEXT NOT NULL DEFAULT 'actif', " +
      "arrive_23 TEXT, arrive_24 TEXT, cree_le TEXT NOT NULL, maj_le TEXT, " +
      "UNIQUE (inscription_id, rang))"
  );
  for (const sql of [
    "ALTER TABLE gala_inscriptions ADD COLUMN billets_prevus TEXT",
    "CREATE INDEX IF NOT EXISTS gala_billets_insc ON gala_billets (inscription_id)",
  ]) { try { await db.exec(sql); } catch (e) { /* déjà là */ } }
  pret = true;
}

export function nomsOuverts() { return Date.now() < Date.parse(CLOTURE_NOMS); }

export function codeBillet() {
  const o = new Uint8Array(16);
  crypto.getRandomValues(o);
  return btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const propre = (v, max) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, max);
const mailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

/**
 * Vérifie et normalise ce que l'acheteur a rempli pour ses n places.
 * Renvoie { places } ou { erreur } (code court, traduit par la page).
 */
export function validerPlan(plan, n, acheteur, aujourdhui = new Date()) {
  const p = Array.isArray(plan) ? plan.slice(0, n) : [];
  while (p.length < n) p.push({ type: p.length === 0 ? "moi" : "invite" });
  const sortie = [];
  let moi = 0;
  const demain = new Date(aujourdhui.getTime() + 864e5).toISOString().slice(0, 10);
  for (let k = 0; k < n; k++) {
    const x = p[k] || {};
    const type = ["moi", "invite", "cadeau"].includes(x.type) ? x.type : "invite";
    const b = { rang: k + 1, type, prenom: "", nom: "", email: "", message: "", de_la_part: "", envoi: null, envoi_le: null };
    if (type === "moi") {
      if (++moi > 1) return { erreur: "moi_deux_fois" };
      b.prenom = acheteur.prenom; b.nom = acheteur.nom; b.email = acheteur.email;
    } else {
      b.prenom = propre(x.prenom, 60); b.nom = propre(x.nom, 80);
      b.email = propre(x.email, 160).toLowerCase();
      if (b.email && !mailOk(b.email)) return { erreur: "email_place", rang: k + 1 };
    }
    if (type === "cadeau") {
      if (!b.prenom || !b.nom) return { erreur: "nom_cadeau", rang: k + 1 };
      b.message = propre(x.message, 300);
      b.de_la_part = propre(x.de_la_part, 80) || (acheteur.prenom + " " + acheteur.nom);
      b.envoi = ["paiement", "date", "main"].includes(x.envoi) ? x.envoi : "paiement";
      if (b.envoi !== "main" && !b.email) return { erreur: "email_cadeau", rang: k + 1 };
      if (b.envoi === "date") {
        const d = String(x.envoi_le || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < demain || d > ENVOI_MAX) return { erreur: "date_cadeau", rang: k + 1 };
        // 8 h du matin, heure de Bruxelles (hiver : UTC+1).
        b.envoi_le = d + "T07:00:00.000Z";
      }
    }
    sortie.push(b);
  }
  return { places: sortie };
}

/** Crée les billets d'une réservation payée. Ne crée jamais deux fois. */
export async function creerBillets(db, i) {
  await preparerBillets(db);
  const deja = await db.prepare("SELECT * FROM gala_billets WHERE inscription_id = ? ORDER BY rang").bind(i.id).all();
  if (deja && deja.results && deja.results.length) return deja.results;
  let plan = [];
  try { plan = JSON.parse(i.billets_prevus || "[]"); } catch (e) { plan = []; }
  const n = Number(i.places) || 1;
  const v = validerPlan(plan, n, i);
  const places = v.places || validerPlan([], n, i).places;
  const maintenant = new Date().toISOString();
  const ops = places.map((b) => db.prepare(
    "INSERT OR IGNORE INTO gala_billets (code, inscription_id, rang, formule, type, prenom, nom, email, message, de_la_part, envoi, envoi_le, cree_le) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(codeBillet(), i.id, b.rang, i.formule, b.type, b.prenom || null, b.nom || null, b.email || null,
    b.message || null, b.de_la_part || null, b.envoi, b.envoi_le, maintenant));
  await db.batch(ops);
  const r = await db.prepare("SELECT * FROM gala_billets WHERE inscription_id = ? ORDER BY rang").bind(i.id).all();
  return (r && r.results) || [];
}

/* --- Les textes des billets ------------------------------------------------ */
const B = {
  fr: {
    sujetBillet: "Votre billet — Gala NISHMAN du 23 janvier",
    sujetCadeau: (de) => de + " vous offre une soirée au Gala NISHMAN",
    sujetRemis: "Votre cadeau a été remis — Gala NISHMAN",
    billetIntro: (de) => de ? "Votre place au Gala NISHMAN vous attend : " + de + " vous y invite." : "Votre place au Gala NISHMAN vous attend.",
    cadeauIntro: (de) => "<b>" + de + "</b> vous offre une place au Gala NISHMAN du samedi 23 janvier 2027.",
    voirBillet: "Voir mon billet",
    voirLe: "Voir le billet",
    votreFormule: "Votre invitation",
    billetNote: "Présentez ce billet (sur votre téléphone ou imprimé) à l'entrée. Il est nominatif.",
    remis: (nom) => "Votre cadeau vient d'être envoyé à " + nom + ".",
    vosBillets: "Vos billets",
    aNommer: "nom à compléter",
    gerer: "Gérer mes places",
    gererNote: "Vous pouvez compléter ou corriger les noms de vos invités jusqu'au 20 janvier.",
    offertA: () => "place offerte",
    envoiPrevu: (d) => "envoi prévu le " + d,
    remiseMain: "à remettre vous-même",
  },
  en: {
    sujetBillet: "Your ticket — NISHMAN Gala on 23 January",
    sujetCadeau: (de) => de + " is treating you to an evening at the NISHMAN Gala",
    sujetRemis: "Your gift has been delivered — NISHMAN Gala",
    billetIntro: (de) => de ? "Your place at the NISHMAN Gala is waiting for you: " + de + " invites you." : "Your place at the NISHMAN Gala is waiting for you.",
    cadeauIntro: (de) => "<b>" + de + "</b> is giving you a place at the NISHMAN Gala on Saturday 23 January 2027.",
    voirBillet: "View my ticket",
    voirLe: "View the ticket",
    votreFormule: "Your invitation",
    billetNote: "Show this ticket (on your phone or printed) at the entrance. It is in your name.",
    remis: (nom) => "Your gift has just been sent to " + nom + ".",
    vosBillets: "Your tickets",
    aNommer: "name to be added",
    gerer: "Manage my places",
    gererNote: "You can add or correct your guests' names until 20 January.",
    offertA: () => "gift place",
    envoiPrevu: (d) => "to be sent on " + d,
    remiseMain: "to hand over yourself",
  },
  nl: {
    sujetBillet: "Uw ticket — NISHMAN Gala op 23 januari",
    sujetCadeau: (de) => de + " trakteert u op een avond op het NISHMAN Gala",
    sujetRemis: "Uw cadeau is bezorgd — NISHMAN Gala",
    billetIntro: (de) => de ? "Uw plaats op het NISHMAN Gala wacht op u: " + de + " nodigt u uit." : "Uw plaats op het NISHMAN Gala wacht op u.",
    cadeauIntro: (de) => "<b>" + de + "</b> schenkt u een plaats op het NISHMAN Gala van zaterdag 23 januari 2027.",
    voirBillet: "Mijn ticket bekijken",
    voirLe: "Ticket bekijken",
    votreFormule: "Uw uitnodiging",
    billetNote: "Toon dit ticket (op uw telefoon of afgedrukt) aan de ingang. Het staat op uw naam.",
    remis: (nom) => "Uw cadeau is zopas verstuurd naar " + nom + ".",
    vosBillets: "Uw tickets",
    aNommer: "naam aan te vullen",
    gerer: "Mijn plaatsen beheren",
    gererNote: "U kunt de namen van uw gasten aanvullen of verbeteren tot 20 januari.",
    offertA: () => "geschonken plaats",
    envoiPrevu: (d) => "verzending op " + d,
    remiseMain: "zelf te overhandigen",
  },
};
export function tb(langue) { return B[LANGUES.includes(langue) ? langue : "fr"]; }

function bouton(lien, texte) {
  return '<p style="margin:22px 0"><a href="' + lien + '" style="display:inline-block;padding:13px 22px;background:#101010;color:#fff;text-decoration:none;font-weight:bold;letter-spacing:.04em">' + echapper(texte) + "</a></p>";
}
const cadre = (contenu, langue) => cadreGala(contenu, textes(langue));
const dateLisible = (iso, langue) => {
  try { return new Date(iso).toLocaleDateString(langue === "nl" ? "nl-BE" : langue === "en" ? "en-GB" : "fr-BE", { day: "numeric", month: "long", timeZone: "Europe/Brussels" }); }
  catch (e) { return String(iso).slice(0, 10); }
};

/** Le bloc « vos billets » du mail de l'acheteur : une ligne par place. */
export function listeBillets(billets, i, origine) {
  const x = tb(i.langue), lang = i.langue || "fr";
  const lignes = billets.map((b) => {
    const nom = (b.prenom || b.nom) ? echapper(((b.prenom || "") + " " + (b.nom || "")).trim()) : "<i>" + x.aNommer + "</i>";
    let precision = "";
    if (b.type === "cadeau") {
      precision = " — " + echapper(x.offertA("")).trim() + (b.envoi === "date" ? " (" + x.envoiPrevu(dateLisible(b.envoi_le, lang)) + ")" : b.envoi === "main" ? " (" + x.remiseMain + ")" : "");
    }
    const lien = origine + "/gala/billet/?c=" + encodeURIComponent(b.code) + "&lang=" + lang;
    return "<li>" + nom + precision + ' · <a href="' + lien + '">' + x.voirLe + "</a></li>";
  }).join("");
  const gerer = origine + "/gala/places/?r=" + encodeURIComponent(i.jeton) + "&lang=" + lang;
  return '<h3 style="margin:22px 0 6px">' + x.vosBillets + "</h3>" +
    '<ul style="padding-left:18px;line-height:1.8">' + lignes + "</ul>" +
    bouton(gerer, x.gerer) + '<p style="color:#666;font-size:13px">' + x.gererNote + "</p>";
}

async function mail(env, a, sujet, html) {
  if (!configureOdoo(env)) throw new Error("Odoo n'est pas configuré");
  const id = await appel(env, "mail.mail", "create", [{
    subject: sujet, email_from: '"NISHMAN" <contact@nishman.be>', email_to: a, body_html: html, auto_delete: false,
  }], {});
  await appel(env, "mail.mail", "send", [[id]], {});
}

/** Le billet envoyé à un invité ou à la personne qui reçoit un cadeau. */
export async function envoyerBillet(env, b, i, origine) {
  const x = tb(i.langue), t = textes(i.langue);
  const lien = origine + "/gala/billet/?c=" + encodeURIComponent(b.code) + "&lang=" + i.langue;
  const prog = '<ul style="padding-left:18px;line-height:1.6">' + t.PROGRAMME.map((l) => "<li>" + echapper(l) + "</li>").join("") + "</ul>";
  let corps, sujet;
  if (b.type === "cadeau") {
    sujet = x.sujetCadeau(b.de_la_part || (i.prenom + " " + i.nom));
    corps = "<p>" + echapper(t.bonjour(b.prenom || "")) + "</p><p>" + x.cadeauIntro(echapper(b.de_la_part || (i.prenom + " " + i.nom))) + "</p>" +
      (b.message ? '<blockquote style="margin:18px 0;padding:12px 16px;border-left:3px solid #ED9B24;background:#faf7f2;font-style:italic">' + echapper(b.message) + "</blockquote>" : "");
  } else {
    sujet = x.sujetBillet;
    corps = "<p>" + echapper(t.bonjour(b.prenom || "")) + "</p><p>" + echapper(x.billetIntro(b.type === "invite" ? i.prenom + " " + i.nom : "")) + "</p>";
  }
  // Le billet d'abord : c'est ce que la personne vient chercher.
  corps += "<p><b>" + x.votreFormule + " :</b> " + echapper(nomFormule(i.langue, b.formule)) + "</p>" +
    bouton(lien, x.voirBillet) + '<p style="color:#666;font-size:13px">' + x.billetNote + "</p>" +
    '<h3 style="margin:22px 0 6px">' + t.programmeTitre + "</h3>" + prog +
    "<p><b>" + t.lieu + " :</b> " + echapper(LIEU) + "</p><p>" + echapper(t.TENUE) + "</p>";
  await mail(env, b.email, sujet, cadre(corps, i.langue));
}

/** Après le paiement vérifié : les billets et tous les envois immédiats. */
export async function apresPaiement(env, i, origine) {
  const billets = await creerBillets(env.DB, i);
  const maintenant = new Date().toISOString();
  for (const b of billets) {
    const immediat = (b.type === "invite" && b.email && b.email !== i.email) || (b.type === "cadeau" && b.envoi === "paiement");
    if (!immediat || b.envoye_le) continue;
    try {
      await envoyerBillet(env, b, i, origine);
      await env.DB.prepare("UPDATE gala_billets SET envoye_le=? WHERE id=? AND envoye_le IS NULL").bind(maintenant, b.id).run();
      b.envoye_le = maintenant;
    } catch (e) { /* repris par le passage régulier */ }
  }
  return billets;
}

/**
 * Le passage régulier (appelé par /api/sante, toutes les 5 minutes) :
 * les cadeaux dont la date d'envoi est arrivée, et les envois immédiats qui
 * auraient échoué. Ne lève jamais.
 */
export async function envoyerCadeauxDus(env, origine = "https://nishman.be") {
  try {
    if (!env || !env.DB) return 0;
    await preparerBillets(env.DB);
    const maintenant = new Date().toISOString();
    // Une réservation payée sans billets (notification interrompue) : on les crée.
    const orphelines = await env.DB.prepare(
      "SELECT i.* FROM gala_inscriptions i WHERE i.statut = 'reserve' AND NOT EXISTS (SELECT 1 FROM gala_billets b WHERE b.inscription_id = i.id) LIMIT 5"
    ).all();
    for (const i of (orphelines && orphelines.results) || []) { try { await creerBillets(env.DB, i); } catch (e) { /* prochain passage */ } }
    const r = await env.DB.prepare(
      "SELECT b.*, i.prenom AS a_prenom, i.nom AS a_nom, i.email AS a_email, i.langue AS a_langue " +
      "FROM gala_billets b JOIN gala_inscriptions i ON i.id = b.inscription_id " +
      "WHERE b.statut = 'actif' AND b.envoye_le IS NULL AND b.email IS NOT NULL AND i.statut = 'reserve' " +
      "AND ((b.type = 'cadeau' AND (b.envoi = 'paiement' OR (b.envoi = 'date' AND b.envoi_le <= ?))) " +
      "  OR (b.type = 'invite' AND b.email != i.email)) LIMIT 20"
    ).bind(maintenant).all();
    let n = 0;
    for (const b of (r && r.results) || []) {
      const i = { prenom: b.a_prenom, nom: b.a_nom, email: b.a_email, langue: b.a_langue };
      try {
        await envoyerBillet(env, b, i, origine);
        await env.DB.prepare("UPDATE gala_billets SET envoye_le=? WHERE id=? AND envoye_le IS NULL").bind(maintenant, b.id).run();
        n++;
        if (b.type === "cadeau" && b.envoi === "date") {
          try { await mail(env, i.email, tb(i.langue).sujetRemis, cadre("<p>" + echapper(textes(i.langue).bonjour(i.prenom)) + "</p><p>" + echapper(tb(i.langue).remis(b.prenom + " " + b.nom)) + "</p>", i.langue)); } catch (e) { /* le cadeau est parti, c'est l'essentiel */ }
        }
      } catch (e) { /* on réessaiera au prochain passage */ }
    }
    return n;
  } catch (e) { return 0; }
}

/** Ce qu'une page de billet peut montrer : jamais l'e-mail ni le téléphone. */
export function billetPublic(b, i) {
  return {
    prenom: b.prenom || "", nom: b.nom || "", formule: b.formule, type: b.type,
    de_la_part: b.type === "cadeau" ? (b.de_la_part || "") : "", message: b.type === "cadeau" ? (b.message || "") : "",
    statut: b.statut === "actif" && i.statut === "reserve" ? "valide" : "invalide", langue: i.langue, rang: b.rang,
  };
}
