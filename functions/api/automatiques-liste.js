/* /api/automatiques-liste — les commandes automatiques, pour l'administration
   seulement (/pro/stats/). Répond 404 à tout autre compte, comme stats.js. */
import { json, erreur, compteAdmin } from "../_commun.js";
import { listeAdmin } from "../_automatiques_db.js";

export async function onRequestGet({ request, env }) {
  const compte = await compteAdmin(request, env);
  if (!compte) return erreur("Page réservée.", 404, "reservee");
  try { return json({ ok: true, liste: await listeAdmin(env.DB) }); }
  catch (e) { return json({ ok: false, liste: [] }); }
}
