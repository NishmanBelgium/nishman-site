/* ==========================================================================
   /api/gala — l'inscription au gala du 23 janvier.

   GET            : les places restantes (pour la page).
   GET ?r=jeton   : l'inscription de cette personne (statut, formule) —
                    la page de retour de paiement et le lien du mail s'en
                    servent. Le jeton est le seul moyen de la retrouver.
   POST           : { prenom, nom, email, telephone, salon?, ville?,
                      formule: "gala"|"pack", langue, action: "interet"|"reserver",
                      r?: jeton d'une inscription existante }
   ========================================================================== */

import { json, erreur, emailValide, freinerIp, texteValide } from "../_commun.js";
import { configureMollie, appelMollie } from "../_mollie.js";
import {
  FORMULES, LANGUES, preparerGala, placesPrises, formuleComplete,
  inscriptionsOuvertes, jetonNeuf, envoyerMail, nomFormule,
} from "../_gala.js";

function nettoie(v, max) { return String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, max); }

export async function onRequestGet({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  await preparerGala(env.DB);
  const url = new URL(request.url);
  const places = await placesPrises(env.DB);
  const r = url.searchParams.get("r");
  let inscription = null;
  if (r) {
    const i = await env.DB.prepare(
      "SELECT prenom, nom, email, telephone, salon, ville, formule, langue, statut FROM gala_inscriptions WHERE jeton = ?"
    ).bind(r).first();
    if (i) inscription = i;
  }
  return json({ ouvert: inscriptionsOuvertes(), places, formules: FORMULES, inscription });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  await preparerGala(env.DB);
  if (!inscriptionsOuvertes()) return erreur("Les inscriptions sont closes.", 410, "clos");
  if (await freinerIp(env.DB, request, "gala", 12, 15)) return erreur("Trop d'essais. Réessayez dans un quart d'heure.", 429, "frein");

  let d;
  try { d = await request.json(); } catch (e) { return erreur("Requête illisible.", 400); }
  const prenom = nettoie(d.prenom, 60), nom = nettoie(d.nom, 80);
  const email = nettoie(d.email, 160).toLowerCase(), telephone = nettoie(d.telephone, 30);
  const salon = nettoie(d.salon, 120), ville = nettoie(d.ville, 80);
  const formule = d.formule === "pack" ? "pack" : d.formule === "gala" ? "gala" : "";
  const langue = LANGUES.includes(d.langue) ? d.langue : "fr";
  const action = d.action === "reserver" ? "reserver" : "interet";

  if (!texteValide(prenom, 1, 60) || !texteValide(nom, 1, 80)) return erreur("Prénom et nom requis.", 400, "nom");
  if (!emailValide(email)) return erreur("Adresse e-mail invalide.", 400, "email");
  if (telephone.replace(/[^0-9]/g, "").length < 8) return erreur("Numéro de téléphone invalide.", 400, "telephone");
  if (!formule) return erreur("Choisissez une formule.", 400, "formule");

  const origine = new URL(request.url).origin;
  const maintenant = new Date().toISOString();

  // Une personne déjà inscrite (même jeton, ou même e-mail et même formule,
  // pas encore réservée) est reprise au lieu d'être dédoublée.
  let i = null;
  if (d.r) i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(String(d.r)).first();
  if (!i) i = await env.DB.prepare(
    "SELECT * FROM gala_inscriptions WHERE email = ? AND formule = ? AND statut != 'annule' ORDER BY id DESC LIMIT 1"
  ).bind(email, formule).first();
  if (i && i.statut === "reserve") {
    return json({ ok: true, deja: true, statut: "reserve", jeton: i.jeton });
  }

  const campagne = nettoie(d.c, 30) || null;
  if (i) {
    await env.DB.prepare(
      "UPDATE gala_inscriptions SET prenom=?, nom=?, email=?, telephone=?, salon=?, ville=?, formule=?, langue=?, maj_le=? WHERE id=?"
    ).bind(prenom, nom, email, telephone, salon || null, ville || null, formule, langue, maintenant, i.id).run();
  } else {
    const jeton = jetonNeuf();
    await env.DB.prepare(
      "INSERT INTO gala_inscriptions (jeton, cree_le, prenom, nom, email, telephone, salon, ville, formule, langue, statut, campagne) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'interesse', ?)"
    ).bind(jeton, maintenant, prenom, nom, email, telephone, salon || null, ville || null, formule, langue, campagne).run();
    i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(jeton).first();
  }
  i = { ...i, prenom, nom, email, telephone, formule, langue };

  const places = await placesPrises(env.DB);
  const complet = formuleComplete(places, formule);

  // Formule complète : liste d'attente, pas d'argent.
  if (complet) {
    await env.DB.prepare("UPDATE gala_inscriptions SET statut='liste_attente', maj_le=? WHERE id=?").bind(maintenant, i.id).run();
    try { await envoyerMail(env, i, "attente", origine); } catch (e) { /* la liste garde la personne */ }
    return json({ ok: true, statut: "liste_attente", jeton: i.jeton });
  }

  if (action === "interet") {
    let mail = true;
    if (!i.mail_infos_le) {
      try {
        await envoyerMail(env, i, "infos", origine);
        await env.DB.prepare("UPDATE gala_inscriptions SET mail_infos_le=? WHERE id=?").bind(maintenant, i.id).run();
      } catch (e) { mail = false; }
    }
    return json({ ok: true, statut: i.statut === "paiement" ? "paiement" : "interesse", jeton: i.jeton, mail });
  }

  // Réserver : paiement Mollie de l'acompte.
  if (!configureMollie(env)) return erreur("Le paiement en ligne n'est pas disponible pour le moment. Votre demande est enregistrée.", 503, "mollie");
  const montant = FORMULES[formule].acompte;
  let paiement;
  try {
    paiement = await appelMollie(env, "/payments", {
      method: "POST",
      body: {
        amount: { currency: "EUR", value: montant.toFixed(2) },
        description: "NISHMAN Gala 23/01 — " + (formule === "pack" ? "Pack gala + Look & Learn" : "Gala"),
        redirectUrl: origine + "/gala/merci/?r=" + encodeURIComponent(i.jeton) + "&lang=" + langue,
        webhookUrl: origine + "/api/gala-notification",
        locale: langue === "nl" ? "nl_BE" : langue === "en" ? "en_GB" : "fr_BE",
        metadata: { gala: i.jeton, formule },
      },
    });
  } catch (e) {
    return json({ ok: false, message: "Le paiement n'a pas pu être ouvert. Votre demande est enregistrée ; réessayez dans un instant." }, 503);
  }
  const lien = paiement && paiement._links && paiement._links.checkout && paiement._links.checkout.href;
  await env.DB.prepare("UPDATE gala_inscriptions SET statut='paiement', mollie_id=?, montant=?, maj_le=? WHERE id=?")
    .bind(paiement.id, montant, maintenant, i.id).run();
  return json({ ok: true, statut: "paiement", paiement: lien, jeton: i.jeton, formule: nomFormule(langue, formule) });
}
