/* ==========================================================================
   /api/automatique — la commande automatique du salon connecté.

   GET  → { active, abo }   (voir _automatiques_espace.js)
   POST { action: "quantites" | "jour" | "decaler" | "pause" | "reprendre" | "arreter", ... }
        → même forme que GET, ou une erreur { code } en 400 / 404 / 409.
   ========================================================================== */

import { json, erreur, compteConnecte } from "../_commun.js";
import { ouverte } from "../_automatiques.js";
import { vue, agir } from "../_automatiques_espace.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503, "indisponible");
  const compte = await compteConnecte(request, env.DB);
  if (!compte) return erreur("Connectez-vous.", 401, "session");
  try {
    const v = await vue(env, compte, { request });
    return json({ active: ouverte(), ...v });
  } catch (e) {
    return json({ active: ouverte(), abo: null, souci: "indisponible" });
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503, "indisponible");
  const compte = await compteConnecte(request, env.DB);
  if (!compte) return erreur("Connectez-vous.", 401, "session");
  let corps;
  try { corps = await request.json(); } catch (e) { return erreur("Requête illisible.", 400, "illisible"); }
  try {
    const v = await agir(env, compte, corps, { request });
    return json({ active: ouverte(), ...v });
  } catch (e) {
    if (e && e.statut) return erreur(e.message, e.statut, e.code);
    return erreur("Modification impossible pour le moment.", 503, "indisponible");
  }
}

export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
