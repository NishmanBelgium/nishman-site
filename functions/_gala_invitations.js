/* ==========================================================================
   GALA — les invitations personnelles (Dilhan, 19/12).

   Une vingtaine ou une trentaine de personnes reçoivent de NBD un PDF
   d'invitation. Chaque PDF porte SON lien (et son QR code) :
   nishman.be/gala/invitation/?i=<code>.

   Ce que fait ce lien :
     — la personne confirme sa présence (coordonnées), seule ou avec un
       accompagnant ; la place est OFFERTE (rien à payer) ;
     — la confirmation crée une réservation « reserve » de formule A
       (soirée du samedi 23), campagne « invitation », montant 0 : elle
       entre dans la liste globale et compte dans la jauge de 200 ;
     — les billets nominatifs naissent comme pour une réservation payée
       (même porte, même QR, même liste de la porte) ;
     — elle peut aussi décliner.

   Ce qui protège :
     — le code est aléatoire (128 bits) : impossible à deviner ;
     — un lien ne sert qu'une fois : une seconde confirmation est refusée
       (le passage se fait par un UPDATE conditionnel sur le statut) ;
     — un lien transféré ne fait entrer personne de plus : la place et
       l'éventuel accompagnant sont tout ce que l'invitation ouvre.
   ========================================================================== */

import { appel, configure as configureOdoo } from "./_odoo.js";
import { LANGUES, LIEU, echapper, textes, cadre as cadreGala } from "./_gala.js";

let pret = false;
export async function preparerInvitations(db) {
  if (pret || !db) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS gala_invitations (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, " +
      "prenom TEXT NOT NULL, nom TEXT NOT NULL, societe TEXT, " +
      "langue TEXT NOT NULL DEFAULT 'fr', accompagnant INTEGER NOT NULL DEFAULT 1, " +
      "statut TEXT NOT NULL DEFAULT 'envoyee', " +
      "email TEXT, telephone TEXT, inscription_id INTEGER, " +
      "cree_le TEXT NOT NULL, vue_le TEXT, repondu_le TEXT, maj_le TEXT, note TEXT)"
  );
  pret = true;
}

export function codeInvitation() {
  const o = new Uint8Array(16);
  crypto.getRandomValues(o);
  return btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const propre = (v, max) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, max);

/** Crée une invitation et rend son code. */
export async function creerInvitation(db, { prenom, nom, societe, langue, accompagnant = 1 }) {
  await preparerInvitations(db);
  const p = propre(prenom, 60), n = propre(nom, 80);
  if (!p || !n) throw new Error("Prénom et nom requis");
  const code = codeInvitation();
  await db.prepare(
    "INSERT INTO gala_invitations (code, prenom, nom, societe, langue, accompagnant, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(code, p, n, propre(societe, 120) || null, LANGUES.includes(langue) ? langue : "fr", accompagnant ? 1 : 0, new Date().toISOString()).run();
  return code;
}

/* --- Le mail de confirmation ---------------------------------------------- */
const I = {
  fr: {
    sujet: "Votre présence est confirmée — Gala NISHMAN du 23 janvier",
    merci: "Merci, votre présence est confirmée. Nous sommes très heureux de vous accueillir.",
    merciDeux: "Merci, votre présence et celle de votre accompagnant(e) sont confirmées. Nous sommes très heureux de vous accueillir.",
    offerte: "Votre invitation",
    offerteTexte: "Soirée de gala et séminaire de Josh Lamonaca — samedi 23 janvier 2027. Place offerte par NBD Distribution.",
  },
  en: {
    sujet: "Your attendance is confirmed — NISHMAN Gala on 23 January",
    merci: "Thank you, your attendance is confirmed. We look forward to welcoming you.",
    merciDeux: "Thank you, your attendance and your guest's are confirmed. We look forward to welcoming you.",
    offerte: "Your invitation",
    offerteTexte: "Gala evening and Josh Lamonaca seminar — Saturday 23 January 2027. Complimentary place offered by NBD Distribution.",
  },
  nl: {
    sujet: "Uw aanwezigheid is bevestigd — NISHMAN Gala op 23 januari",
    merci: "Bedankt, uw aanwezigheid is bevestigd. We verwelkomen u graag.",
    merciDeux: "Bedankt, uw aanwezigheid en die van uw gast zijn bevestigd. We verwelkomen u graag.",
    offerte: "Uw uitnodiging",
    offerteTexte: "Gala-avond en seminarie van Josh Lamonaca — zaterdag 23 januari 2027. Plaats aangeboden door NBD Distribution.",
  },
};
export function ti(langue) { return I[LANGUES.includes(langue) ? langue : "fr"]; }

/** Corps du mail : la confirmation, les billets, le programme, le lieu. */
export function corpsConfirmation(i, listeBilletsHtml) {
  const t = textes(i.langue), x = ti(i.langue);
  const prog = '<ul style="padding-left:18px;line-height:1.6">' + t.PROGRAMME.slice(0, 1).concat(t.PROGRAMME.slice(2)).map((l) => "<li>" + echapper(l) + "</li>").join("") + "</ul>";
  return cadreGala(
    "<p>" + echapper(t.bonjour(i.prenom)) + "</p>" +
    "<p><b>" + echapper((Number(i.places) || 1) > 1 ? x.merciDeux : x.merci) + "</b></p>" +
    "<p><b>" + x.offerte + " :</b> " + echapper(x.offerteTexte) + "</p>" +
    listeBilletsHtml +
    '<h3 style="margin:22px 0 6px">' + t.programmeTitre + "</h3>" + prog +
    "<p><b>" + t.lieu + " :</b> " + echapper(LIEU) + "</p><p>" + echapper(t.TENUE) + "</p>",
    t
  );
}

export async function envoyerConfirmation(env, i, listeBilletsHtml) {
  if (!configureOdoo(env)) throw new Error("Odoo n'est pas configuré");
  const id = await appel(env, "mail.mail", "create", [{
    subject: ti(i.langue).sujet,
    email_from: '"NISHMAN" <contact@nishman.be>',
    email_to: i.email,
    body_html: corpsConfirmation(i, listeBilletsHtml),
    auto_delete: false,
  }], {});
  await appel(env, "mail.mail", "send", [[id]], {});
}
