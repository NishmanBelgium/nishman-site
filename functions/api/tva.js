/* ==========================================================================
   TVA — vérifier son numéro depuis son compte.

   Le client peut relancer le contrôle lui-même : c'est plus honnête que de
   le laisser deviner pourquoi on lui facture la TVA, et ça évite un appel
   téléphonique quand un numéro vient d'être attribué.
   ========================================================================== */

import { json, erreur, compteConnecte } from "../_commun.js";
import { controlerEtEnregistrer, ouvreDroitAExoneration } from "../_tva.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503, "indisponible");

  const compte = await compteConnecte(request, env.DB);
  if (!compte) return erreur("Connectez-vous.", 401, "session");

  /* Le bouton passe par le relais (1er décembre 2026). Sans lui, il
   * n'interrogeait que la porte directe du registre européen — qui
   * éconduit Cloudflare à chaque fois — et le client lisait « le registre
   * européen n'a pas répondu » quoi qu'il fasse. Le relais prend dix à
   * vingt secondes ; quelqu'un qui clique « Vérifier » les attend. */
  const r = await controlerEtEnregistrer(env.DB, compte, env, env.CLE_VATSENSE
    ? { tentatives: 1, delaiMs: 3000, relais: true,
        cleRelais: String(env.CLE_VATSENSE), delaiRelaisMs: 20000 }
    : undefined);
  let tva = compte.tva || "";
  try {
    const relu = await env.DB.prepare("SELECT tva FROM comptes WHERE id = ?").bind(compte.id).first();
    tva = (relu && relu.tva) || tva;
  } catch (e) { /* on renvoie ce qu'on avait */ }

  return json({
    ok: true,
    statut: r.statut,
    exonere: ouvreDroitAExoneration(compte.pays, r.statut),
    verifie_le: r.verifie_le || "",
    nom: r.nom || "",
    tva,
    // La preuve n'intéresse que nous : on ne la renvoie pas au navigateur.
  });
}

export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
