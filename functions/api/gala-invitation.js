/* ==========================================================================
   /api/gala-invitation — la réponse à une invitation personnelle.

   GET  ?i=code : l'invitation (prénom, nom, langue, accompagnant permis,
                  statut) ; si elle est confirmée, les billets.
   POST { i, reponse: "oui" | "non", prenom, nom, email, telephone,
          plus: { prenom, nom, email } | null }
        « oui » : réservation offerte + billets + mail ; « non » : déclinée.
   Voir functions/_gala_invitations.js pour le pourquoi.
   ========================================================================== */

import { json, erreur, emailValide, freinerIp, texteValide } from "../_commun.js";
import { preparerGala, placesPrises, inscriptionsOuvertes, jetonNeuf } from "../_gala.js";
import { preparerBillets, apresPaiement, listeBillets } from "../_gala_billets.js";
import { preparerInvitations, envoyerConfirmation } from "../_gala_invitations.js";

const net = (v, max) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, max);
const codeOk = (c) => /^[A-Za-z0-9_-]{16,40}$/.test(c);

async function billetsDe(db, inscriptionId) {
  if (!inscriptionId) return [];
  const r = await db.prepare(
    "SELECT b.code, b.prenom, b.nom, b.rang FROM gala_billets b JOIN gala_inscriptions i ON i.id = b.inscription_id " +
    "WHERE b.inscription_id = ? AND b.statut = 'actif' AND i.statut = 'reserve' ORDER BY b.rang"
  ).bind(inscriptionId).all();
  return (r && r.results) || [];
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  await preparerInvitations(env.DB);
  const c = new URL(request.url).searchParams.get("i") || "";
  if (!codeOk(c)) return erreur("Invitation introuvable.", 404, "introuvable");
  const v = await env.DB.prepare("SELECT * FROM gala_invitations WHERE code = ?").bind(c).first();
  if (!v || v.statut === "annulee") return erreur("Invitation introuvable.", 404, "introuvable");
  if (!v.vue_le) await env.DB.prepare("UPDATE gala_invitations SET vue_le=? WHERE id=?").bind(new Date().toISOString(), v.id).run();
  const billets = v.statut === "confirmee" ? await billetsDe(env.DB, v.inscription_id) : [];
  // Une réservation annulée par NBD depuis /pro/gala/ : l'invitation n'est plus confirmée.
  const statut = v.statut === "confirmee" && !billets.length ? "annulee_nbd" : v.statut;
  return json({
    prenom: v.prenom, nom: v.nom, langue: v.langue, accompagnant: !!v.accompagnant,
    statut, ouvert: inscriptionsOuvertes(), billets,
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  await preparerInvitations(env.DB);
  if (await freinerIp(env.DB, request, "gala-invitation", 15, 15)) return erreur("Trop d'essais. Réessayez dans un quart d'heure.", 429, "frein");
  let d; try { d = await request.json(); } catch (e) { return erreur("Requête illisible.", 400); }
  const c = net(d.i, 40);
  if (!codeOk(c)) return erreur("Invitation introuvable.", 404, "introuvable");
  const v = await env.DB.prepare("SELECT * FROM gala_invitations WHERE code = ?").bind(c).first();
  if (!v || v.statut === "annulee") return erreur("Invitation introuvable.", 404, "introuvable");
  if (v.statut === "confirmee") return erreur("Cette invitation est déjà confirmée.", 409, "deja");
  if (!inscriptionsOuvertes()) return erreur("Les réponses sont closes.", 410, "clos");
  const maintenant = new Date().toISOString();

  if (d.reponse === "non") {
    await env.DB.prepare("UPDATE gala_invitations SET statut='declinee', repondu_le=?, maj_le=? WHERE id=? AND statut != 'confirmee'")
      .bind(maintenant, maintenant, v.id).run();
    return json({ ok: true, statut: "declinee" });
  }
  if (d.reponse !== "oui") return erreur("Réponse inconnue.", 400);

  const prenom = net(d.prenom, 60) || v.prenom, nom = net(d.nom, 80) || v.nom;
  const email = net(d.email, 160).toLowerCase(), telephone = net(d.telephone, 30);
  if (!texteValide(prenom, 1, 60) || !texteValide(nom, 1, 80)) return erreur("Prénom et nom requis.", 400, "nom");
  if (!emailValide(email)) return erreur("Adresse e-mail invalide.", 400, "email");
  if (telephone.replace(/[^0-9]/g, "").length < 8) return erreur("Numéro de téléphone invalide.", 400, "telephone");

  let plus = null;
  if (d.plus && v.accompagnant) {
    const pp = net(d.plus.prenom, 60), pn = net(d.plus.nom, 80), pe = net(d.plus.email, 160).toLowerCase();
    if (!pp || !pn) return erreur("Prénom et nom de votre accompagnant(e) requis.", 400, "plus_nom");
    if (pe && !emailValide(pe)) return erreur("E-mail de votre accompagnant(e) invalide.", 400, "plus_email");
    plus = { type: "invite", prenom: pp, nom: pn, email: pe };
  }
  const n = plus ? 2 : 1;
  const places = await placesPrises(env.DB);
  if (places.soiree.libres < n) return erreur("La soirée est complète.", 409, "complet");

  // Le lien ne sert qu'une fois : on le prend avant de créer quoi que ce soit.
  const prise = await env.DB.prepare(
    "UPDATE gala_invitations SET statut='confirmation', maj_le=? WHERE id=? AND statut IN ('envoyee','declinee')"
  ).bind(maintenant, v.id).run();
  if (!prise.meta || !prise.meta.changes) return erreur("Cette invitation est déjà confirmée.", 409, "deja");

  const jeton = jetonNeuf();
  const plan = [{ type: "moi" }].concat(plus ? [plus] : []);
  try {
    await env.DB.prepare(
      "INSERT INTO gala_inscriptions (jeton, cree_le, prenom, nom, email, telephone, salon, formule, langue, statut, montant, paye_le, campagne, note, places, billets_prevus) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'gala', ?, 'reserve', 0, ?, 'invitation', ?, ?, ?)"
    ).bind(jeton, maintenant, prenom, nom, email, telephone, v.societe || null, v.langue, maintenant,
      "Invitation personnelle n° " + v.id + " (place offerte)", n, JSON.stringify(plan)).run();
  } catch (e) {
    await env.DB.prepare("UPDATE gala_invitations SET statut='envoyee', maj_le=? WHERE id=?").bind(maintenant, v.id).run();
    return erreur("La confirmation n'a pas pu être enregistrée. Réessayez.", 500);
  }
  const i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(jeton).first();
  await env.DB.prepare(
    "UPDATE gala_invitations SET statut='confirmee', inscription_id=?, email=?, telephone=?, repondu_le=?, maj_le=? WHERE id=?"
  ).bind(i.id, email, telephone, maintenant, maintenant, v.id).run();

  const origine = new URL(request.url).origin;
  let billets = [], mail = true;
  try {
    billets = await apresPaiement(env, i, origine);
  } catch (e) { /* le passage régulier recrée les billets */ }
  try {
    await envoyerConfirmation(env, i, billets.length ? listeBillets(billets, i, origine) : "");
    await env.DB.prepare("UPDATE gala_inscriptions SET mail_resa_le=? WHERE id=?").bind(maintenant, i.id).run();
  } catch (e) { mail = false; }
  return json({ ok: true, statut: "confirmee", mail, billets: billets.map((b) => ({ code: b.code, prenom: b.prenom, nom: b.nom, rang: b.rang })) });
}
