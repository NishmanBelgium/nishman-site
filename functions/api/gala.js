/* ==========================================================================
   /api/gala — l'inscription au gala du 23 janvier.

   GET            : les places restantes (pour la page).
   GET ?r=jeton   : l'inscription de cette personne (statut, formule) —
                    la page de retour de paiement et le lien du mail s'en
                    servent. Le jeton est le seul moyen de la retrouver.
   POST           : { prenom, nom, email, telephone, langue } — la demande
                    d'informations. Aucun prix sur la page (Dilhan, 16/12) :
                    les formules, les prix et les liens de paiement sont
                    dans le mail (voir /api/gala-payer).
   ========================================================================== */

import { json, erreur, emailValide, freinerIp, texteValide } from "../_commun.js";
import {
  FORMULES, LANGUES, PLACES_MAX_PAR_RESA, preparerGala, placesPrises,
  inscriptionsOuvertes, jetonNeuf, envoyerMail,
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
      "SELECT prenom, nom, formule, places, langue, statut FROM gala_inscriptions WHERE jeton = ?"
    ).bind(r).first();
    if (i) inscription = i;
  }
  return json({ ouvert: inscriptionsOuvertes(), places, formules: FORMULES, maxParResa: PLACES_MAX_PAR_RESA, inscription });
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
  const langue = LANGUES.includes(d.langue) ? d.langue : "fr";
  if (!texteValide(prenom, 1, 60) || !texteValide(nom, 1, 80)) return erreur("Prénom et nom requis.", 400, "nom");
  if (!emailValide(email)) return erreur("Adresse e-mail invalide.", 400, "email");
  if (telephone.replace(/[^0-9]/g, "").length < 8) return erreur("Numéro de téléphone invalide.", 400, "telephone");

  const origine = new URL(request.url).origin;
  const maintenant = new Date().toISOString();

  // Même adresse e-mail déjà inscrite : on la reprend, on ne la dédouble pas.
  let i = await env.DB.prepare(
    "SELECT * FROM gala_inscriptions WHERE email = ? AND statut != 'annule' ORDER BY id DESC LIMIT 1"
  ).bind(email).first();
  if (i) {
    await env.DB.prepare("UPDATE gala_inscriptions SET prenom=?, nom=?, telephone=?, langue=?, maj_le=? WHERE id=?")
      .bind(prenom, nom, telephone, langue, maintenant, i.id).run();
  } else {
    const jeton = jetonNeuf();
    await env.DB.prepare(
      "INSERT INTO gala_inscriptions (jeton, cree_le, prenom, nom, email, telephone, formule, langue, statut, campagne) " +
      "VALUES (?, ?, ?, ?, ?, ?, 'a_definir', ?, 'interesse', ?)"
    ).bind(jeton, maintenant, prenom, nom, email, telephone, langue, nettoie(d.c, 30) || null).run();
    i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(jeton).first();
  }
  i = { ...i, prenom, nom, telephone, langue };
  if (i.statut === "reserve") return json({ ok: true, deja: true, statut: "reserve" });

  // Le mail d'informations part à chaque demande (renvoi si la personne
  // se réinscrit : elle l'a peut-être perdu).
  let mail = true;
  try {
    await envoyerMail(env, i, "infos", origine);
    await env.DB.prepare("UPDATE gala_inscriptions SET mail_infos_le=? WHERE id=?").bind(maintenant, i.id).run();
  } catch (e) { mail = false; }
  /* Le jeton n'est rendu que pour une inscription encore « intéressée » : il ouvre la page de réservation et de
   * paiement (Dilhan, 17/12 : après les coordonnées, on arrive directement sur le paiement). Une inscription réservée
   * ou en liste d'attente ne le rend jamais : quelqu'un qui taperait l'e-mail d'un autre ne doit pas pouvoir gérer
   * ses places. */
  const r = i.statut === "interesse" ? i.jeton : undefined;
  return json({ ok: true, statut: i.statut, mail, r });
}
