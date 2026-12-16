/* ==========================================================================
   GALA DU 23 JANVIER 2027 — inscriptions, réservations, listes.

   Deux formules (Dilhan, 16/12/2026) :
     — « gala » : la soirée du samedi 23/01 (gala + séminaire de Josh
       Lamonaca), 80 € ;
     — « pack » : la soirée du 23 + le Look & Learn VIP de Josh Lamonaca le
       dimanche 24/01, 400 €, 50 places maximum.

   Deux façons de s'inscrire :
     — « je suis intéressé(e) » : la personne laisse ses coordonnées, reçoit
       aussitôt le mail d'informations avec un lien pour réserver. Statut
       « interesse » : c'est la liste en attente.
     — « je réserve » : paiement de l'acompte en ligne (Mollie). Le statut
       passe à « reserve » quand Mollie confirme — et seulement là, après
       vérification du paiement auprès de Mollie (voir gala-notification).

   Une formule complète renvoie en « liste_attente » : on garde la personne,
   on ne lui prend pas d'argent.

   Les textes des mails vivent ici, en trois langues, pour qu'une
   correction du programme se fasse à un seul endroit.
   ========================================================================== */

import { appel, configure as configureOdoo } from "./_odoo.js";

/* --- Ce qui se règle -------------------------------------------------------
 * ACOMPTE : ce que la réservation en ligne encaisse. Réglé au prix complet
 * en attendant la réponse de Dilhan sur le montant de l'acompte (16/12). */
export const FORMULES = {
  gala: { prix: 80, acompte: 80, places: 200 },
  pack: { prix: 400, acompte: 400, places: 50 },
};
/* Le pack compte aussi dans la salle du 23 : la jauge du gala est globale. */
export const JAUGE_SOIREE = 200;
export const CLOTURE = "2027-01-22T23:59:00+01:00";
export const LANGUES = ["fr", "en", "nl"];
export const PLACES_MAX_PAR_RESA = 10;

let pret = false;
export async function preparerGala(db) {
  if (pret || !db) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS gala_inscriptions (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "jeton TEXT NOT NULL UNIQUE, " +
      "cree_le TEXT NOT NULL, " +
      "prenom TEXT NOT NULL, nom TEXT NOT NULL, " +
      "email TEXT NOT NULL, telephone TEXT NOT NULL, " +
      "salon TEXT, ville TEXT, " +
      "formule TEXT NOT NULL, langue TEXT NOT NULL DEFAULT 'fr', " +
      "statut TEXT NOT NULL DEFAULT 'interesse', " +
      "montant REAL, mollie_id TEXT, paye_le TEXT, " +
      "mail_infos_le TEXT, mail_resa_le TEXT, " +
      "campagne TEXT, note TEXT, maj_le TEXT)"
  );
  try { await db.exec("CREATE INDEX IF NOT EXISTS gala_email ON gala_inscriptions (email)"); } catch (e) { /* déjà là */ }
  // Plusieurs places par réservation (Dilhan, 16/12 18 h 02).
  try { await db.exec("ALTER TABLE gala_inscriptions ADD COLUMN places INTEGER NOT NULL DEFAULT 1"); } catch (e) { /* déjà là */ }
  pret = true;
}

/** Places prises : seules les réservations payées comptent. */
export async function placesPrises(db) {
  const r = await db.prepare(
    "SELECT formule, SUM(places) AS n FROM gala_inscriptions WHERE statut = 'reserve' GROUP BY formule"
  ).all();
  const p = { gala: 0, pack: 0 };
  for (const x of (r && r.results) || []) p[x.formule] = x.n;
  return {
    pack: { prises: p.pack, max: FORMULES.pack.places, libres: Math.max(0, FORMULES.pack.places - p.pack) },
    soiree: { prises: p.gala + p.pack, max: JAUGE_SOIREE, libres: Math.max(0, JAUGE_SOIREE - p.gala - p.pack) },
  };
}

export function formuleComplete(places, formule, n = 1) {
  if (formule === "pack") return places.pack.libres < n || places.soiree.libres < n;
  return places.soiree.libres < n;
}

export function inscriptionsOuvertes() {
  return Date.now() < Date.parse(CLOTURE);
}

export function jetonNeuf() {
  const o = new Uint8Array(18);
  crypto.getRandomValues(o);
  return btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function echapper(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* --- Les textes -------------------------------------------------------------
 * Le programme détaillé de la soirée arrive (Dilhan, 16/12) : il s'ajoute
 * dans PROGRAMME, rien d'autre à toucher. */
export const LIEU = "Showroom NISHMAN — Avenue Léopold III 21, 7134 Binche (Belgique)";

const T = {
  fr: {
    nomFormule: { gala: "Soirée de gala + séminaire de Josh Lamonaca (samedi 23 janvier)", pack: "Pack complet : gala du 23 janvier + Look & Learn VIP de Josh Lamonaca (dimanche 24 janvier)" },
    PROGRAMME: [
      "Samedi 23 janvier 2027, de 19 h 30 à minuit — soirée de gala et séminaire de Josh Lamonaca.",
      "Dimanche 24 janvier 2027, de 10 h à 16 h — Look & Learn VIP de Josh Lamonaca (pack complet, 50 places).",
      "Le programme détaillé de la soirée vous sera envoyé par e-mail 10 jours avant l'événement.",
    ],
    sujetInfos: "Gala NISHMAN du 23 janvier — toutes les informations",
    TENUE: "Tenue : précisée prochainement.",
    paiementTitre: "Réserver votre place",
    paiementTexte: "Votre place est réservée dès réception du paiement. Choisissez votre formule ; vous pourrez réserver plusieurs places en une fois :",
    payer: { gala: "Réserver la formule A — 80 € par personne", pack: "Réserver le pack complet — 400 € par personne" },
    detailFormule: { gala: "Formule A — soirée de gala et séminaire de Josh Lamonaca (samedi 23 janvier) : 80 €", pack: "Pack complet — gala du 23 janvier + Look & Learn VIP de Josh Lamonaca (dimanche 24 janvier, 50 places) : 400 €" },
    programmeTitre: "Programme",
    sujetResa: "Votre place est réservée — Gala NISHMAN du 23 janvier",
    sujetAttente: "Gala NISHMAN — vous êtes sur liste d'attente",
    bonjour: (p) => "Bonjour " + p + ",",
    merciInteret: "Merci pour votre intérêt pour le gala NISHMAN. Voici les informations de la soirée.",
    merciResa: "Votre paiement est bien reçu : votre place est réservée.",
    merciResaPlus: (n) => "Votre paiement est bien reçu : vos " + n + " places sont réservées.",
    attente: "Les places de cette formule sont toutes réservées. Vous êtes sur liste d'attente : nous vous écrivons dès qu'une place se libère.",
    formule: "Formule choisie",
    nbPlaces: "Nombre de places",
    montant: "Montant réglé",
    lieu: "Lieu",
    reserver: "Réserver ma place",
    reserverTexte: "Les places sont attribuées dans l'ordre des réservations payées.",
    signature: "L'équipe NISHMAN — NBD Distribution, importateur officiel Belgique · France · Luxembourg",
  },
  en: {
    nomFormule: { gala: "Gala evening + Josh Lamonaca seminar (Saturday 23 January)", pack: "Full pack: gala on 23 January + Josh Lamonaca VIP Look & Learn (Sunday 24 January)" },
    PROGRAMME: [
      "Saturday 23 January 2027, 7:30 pm to midnight — gala evening and Josh Lamonaca seminar.",
      "Sunday 24 January 2027, 10 am to 4 pm — Josh Lamonaca VIP Look & Learn (full pack, 50 places).",
      "The detailed programme of the evening will be emailed to you 10 days before the event.",
    ],
    sujetInfos: "NISHMAN Gala on 23 January — all the details",
    TENUE: "Dress code: to be confirmed shortly.",
    paiementTitre: "Book your place",
    paiementTexte: "Your place is booked as soon as we receive your payment. Choose your option; you can book several places at once:",
    payer: { gala: "Book option A — €80 per person", pack: "Book the full pack — €400 per person" },
    detailFormule: { gala: "Option A — gala evening and Josh Lamonaca seminar (Saturday 23 January): €80", pack: "Full pack — gala on 23 January + Josh Lamonaca VIP Look & Learn (Sunday 24 January, 50 places): €400" },
    programmeTitre: "Programme",
    sujetResa: "Your place is booked — NISHMAN Gala on 23 January",
    sujetAttente: "NISHMAN Gala — you are on the waiting list",
    bonjour: (p) => "Hello " + p + ",",
    merciInteret: "Thank you for your interest in the NISHMAN gala. Here are the details of the evening.",
    merciResa: "We have received your payment: your place is booked.",
    merciResaPlus: (n) => "We have received your payment: your " + n + " places are booked.",
    attente: "All places for this option are booked. You are on the waiting list: we will write to you as soon as a place becomes available.",
    formule: "Your option",
    nbPlaces: "Number of places",
    montant: "Amount paid",
    lieu: "Venue",
    reserver: "Book my place",
    reserverTexte: "Places are allocated in the order paid bookings are received.",
    signature: "The NISHMAN team — NBD Distribution, official importer Belgium · France · Luxembourg",
  },
  nl: {
    nomFormule: { gala: "Gala-avond + seminarie van Josh Lamonaca (zaterdag 23 januari)", pack: "Volledig pakket: gala op 23 januari + VIP Look & Learn van Josh Lamonaca (zondag 24 januari)" },
    PROGRAMME: [
      "Zaterdag 23 januari 2027, van 19.30 uur tot middernacht — gala-avond en seminarie van Josh Lamonaca.",
      "Zondag 24 januari 2027, van 10 tot 16 uur — VIP Look & Learn van Josh Lamonaca (volledig pakket, 50 plaatsen).",
      "Het gedetailleerde programma van de avond ontvangt u per e-mail 10 dagen voor het evenement.",
    ],
    sujetInfos: "NISHMAN Gala op 23 januari — alle informatie",
    TENUE: "Dresscode: volgt binnenkort.",
    paiementTitre: "Uw plaats reserveren",
    paiementTexte: "Uw plaats is gereserveerd zodra we uw betaling ontvangen. Kies uw formule; u kunt meerdere plaatsen tegelijk reserveren:",
    payer: { gala: "Formule A reserveren — € 80 per persoon", pack: "Volledig pakket reserveren — € 400 per persoon" },
    detailFormule: { gala: "Formule A — gala-avond en seminarie van Josh Lamonaca (zaterdag 23 januari): € 80", pack: "Volledig pakket — gala op 23 januari + VIP Look & Learn van Josh Lamonaca (zondag 24 januari, 50 plaatsen): € 400" },
    programmeTitre: "Programma",
    sujetResa: "Uw plaats is gereserveerd — NISHMAN Gala op 23 januari",
    sujetAttente: "NISHMAN Gala — u staat op de wachtlijst",
    bonjour: (p) => "Beste " + p + ",",
    merciInteret: "Bedankt voor uw interesse in het NISHMAN-gala. Hier vindt u de informatie over de avond.",
    merciResa: "Uw betaling is goed ontvangen: uw plaats is gereserveerd.",
    merciResaPlus: (n) => "Uw betaling is goed ontvangen: uw " + n + " plaatsen zijn gereserveerd.",
    attente: "Alle plaatsen voor deze formule zijn gereserveerd. U staat op de wachtlijst: we laten het u weten zodra er een plaats vrijkomt.",
    formule: "Gekozen formule",
    nbPlaces: "Aantal plaatsen",
    montant: "Betaald bedrag",
    lieu: "Locatie",
    reserver: "Mijn plaats reserveren",
    reserverTexte: "De plaatsen worden toegekend in de volgorde van de betaalde reservaties.",
    signature: "Het NISHMAN-team — NBD Distribution, officiële invoerder België · Frankrijk · Luxemburg",
  },
};

export function textes(langue) { return T[LANGUES.includes(langue) ? langue : "fr"]; }
export function nomFormule(langue, formule) { return textes(langue).nomFormule[formule] || "—"; }

export function cadre(contenu, t) {
  return '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111">' +
    '<div style="background:#101010;padding:22px 24px;text-align:center">' +
    '<img src="https://nishman.be/assets/img/logo-3-pays-blanc.png" alt="NISHMAN" width="150" style="display:inline-block">' +
    '<div style="height:3px;background:#ED9B24;margin:18px auto 0;width:64px"></div></div>' +
    '<div style="padding:24px">' + contenu +
    '<p style="color:#666;font-size:12px;margin-top:28px">' + echapper(t.signature) + '<br>contact@nishman.be · nishman.be</p></div></div>';
}

/** Le corps d'un mail, selon ce qu'il annonce. */
export function corpsMail(type, i, origine, extra = "") {
  const t = textes(i.langue);
  const prog = '<ul style="padding-left:18px;line-height:1.6">' + t.PROGRAMME.map((l) => "<li>" + echapper(l) + "</li>").join("") + "</ul>";
  const lieu = "<p><b>" + t.lieu + " :</b> " + echapper(LIEU) + "</p>";
  const formule = "<p><b>" + t.formule + " :</b> " + echapper(nomFormule(i.langue, i.formule)) + "</p>";
  let milieu = "";
  if (type === "infos") {
    const bouton = (f) => {
      const lien = origine + "/gala/reserver/?r=" + encodeURIComponent(i.jeton) + "&f=" + f + "&lang=" + (i.langue || "fr");
      return '<p style="margin:10px 0"><a href="' + lien + '" style="display:inline-block;padding:13px 20px;background:#101010;color:#fff;text-decoration:none;font-weight:bold;letter-spacing:.03em">' + echapper(t.payer[f]) + "</a></p>";
    };
    milieu = "<p>" + t.merciInteret + "</p>" +
      "<h3 style=\"margin:22px 0 6px\">" + t.programmeTitre + "</h3>" + prog + lieu +
      "<p>" + echapper(t.TENUE) + "</p>" +
      "<h3 style=\"margin:22px 0 6px\">" + t.paiementTitre + "</h3>" +
      "<p>" + t.paiementTexte + "</p>" +
      '<ul style="padding-left:18px;line-height:1.6"><li>' + echapper(t.detailFormule.gala) + "</li><li>" + echapper(t.detailFormule.pack) + "</li></ul>" +
      bouton("gala") + bouton("pack") +
      '<p style="color:#666;font-size:13px">' + t.reserverTexte + "</p>";
  } else if (type === "resa") {
    const n = Number(i.places) || 1;
    milieu = "<p><b>" + (n > 1 ? t.merciResaPlus(n) : t.merciResa) + "</b></p>" + formule +
      "<p><b>" + t.nbPlaces + " :</b> " + (Number(i.places) || 1) + "</p>" +
      "<p><b>" + t.montant + " :</b> " + Number(i.montant || 0).toFixed(2).replace(".", ",") + " €</p>" + extra + "<h3 style=\"margin:22px 0 6px\">" + t.programmeTitre + "</h3>" + prog + lieu;
  } else {
    milieu = "<p>" + t.attente + "</p>" + formule + prog + lieu;
  }
  return cadre("<p>" + echapper(t.bonjour(i.prenom)) + "</p>" + milieu, t);
}

export function sujetMail(type, langue) {
  const t = textes(langue);
  return type === "infos" ? t.sujetInfos : type === "resa" ? t.sujetResa : t.sujetAttente;
}

/** Envoie par Odoo (mail.mail), comme les autres mails du site. Lève en cas d'échec. */
export async function envoyerMail(env, i, type, origine, extra = "") {
  if (!configureOdoo(env)) throw new Error("Odoo n'est pas configuré");
  const id = await appel(env, "mail.mail", "create", [{
    subject: sujetMail(type, i.langue),
    email_from: '"NISHMAN" <contact@nishman.be>',
    email_to: i.email,
    body_html: corpsMail(type, i, origine, extra),
    auto_delete: false,
  }], {});
  await appel(env, "mail.mail", "send", [[id]], {});
}
