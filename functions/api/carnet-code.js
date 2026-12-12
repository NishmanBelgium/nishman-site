/* ==========================================================================
   /api/carnet-code — nouveau code du carnet pour la direction, sans message.

   Le 12/12/2026, Dilhan était déconnecté du carnet partout et avait perdu son
   code. Règle : un code ne passe jamais par une conversation. Cette porte,
   réservée au compte NBD du site (même connexion que /pro/stats/), crée un
   nouveau code pour le membre « direction » et l'affiche une seule fois.
   L'ancien code et ses sessions tombent (même chemin que « Nouveau code »
   dans Plus › Équipe), et le journal du carnet le note.
   ========================================================================== */

import { json, erreur, compteAdmin, origineSure } from "../_commun.js";
import { nouveauCode } from "../_carnet_equipe.js";

export async function onRequestPost({ request, env }) {
  if (!origineSure(request)) return erreur("Origine refusée.", 403, "origine");
  if (!(await compteAdmin(request, env))) return erreur("Réservé au compte de NBD.", 403, "reserve");
  const m = await env.DB.prepare(
    "SELECT id FROM carnet_membres WHERE poste = 'direction' AND actif = 1 ORDER BY nom LIMIT 1").first();
  if (!m) return erreur("Aucun membre « direction » actif dans le carnet.", 404, "direction");
  const r = await nouveauCode(env.DB, m.id, m.id);
  if (r.erreur) return erreur(r.erreur, r.statut || 400);
  return json({ code: r.code });
}

export async function onRequestGet({ request, env }) {
  if (!(await compteAdmin(request, env))) return erreur("Réservé au compte de NBD.", 403, "reserve");
  return json({ ok: true });
}
