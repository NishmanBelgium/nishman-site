/* ==========================================================================
   /api/gala-pro — réserver le pack Josh Lamonaca (23 : gala et séminaire ; 24 : formation) depuis le catalogue.

   POST, compte professionnel connecté. On reprend ses coordonnées pour qu'il
   n'ait rien à retaper, et on rend l'adresse de la page de réservation
   existante (/gala/reserver/) : même paiement, mêmes billets, même jauge de
   50 places que partout ailleurs.

   POURQUOI PAS UNE LIGNE DU PANIER. Dans une commande de produits, 400 €
   déclencheraient le port offert et les cadeaux de janvier, un code de
   remise s'y appliquerait, et un salon français serait facturé sans TVA
   alors qu'une entrée à un événement se taxe là où il a lieu. Les billets
   nominatifs et la jauge n'y seraient pas tenus non plus.
   ========================================================================== */
import { json, erreur, compteConnecte, freinerIp } from "../_commun.js";
import { preparerGala, inscriptionsOuvertes, jetonNeuf, LANGUES } from "../_gala.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503, "indisponible");
  const c = await compteConnecte(request, env.DB);
  if (!c) return erreur("Connectez-vous.", 401, "session");
  if (!inscriptionsOuvertes()) return erreur("Les inscriptions sont closes.", 410, "clos");
  if (await freinerIp(env.DB, request, "gala-pro", 20, 15)) return erreur("Réessayez dans un quart d'heure.", 429, "frein");
  await preparerGala(env.DB);

  let d = {};
  try { d = await request.json(); } catch (e) { /* tout a une valeur par défaut */ }
  const langue = LANGUES.includes(d.langue) ? d.langue : (d.langue === "de" || d.langue === "tr" ? "en" : "fr");
  const n = Math.max(1, Math.min(10, parseInt(d.n, 10) || 1));
  const maintenant = new Date().toISOString();

  /* L'e-mail est celui de la session : pas de risque d'ouvrir la réservation
     d'un autre. Une réservation déjà payée reste intacte : on en ouvre une
     nouvelle, pour des places supplémentaires. */
  let i = await env.DB.prepare(
    "SELECT jeton FROM gala_inscriptions WHERE email = ? AND statut IN ('interesse','paiement') ORDER BY id DESC LIMIT 1"
  ).bind(String(c.email).toLowerCase()).first();
  if (!i) {
    i = { jeton: jetonNeuf() };
    await env.DB.prepare(
      "INSERT INTO gala_inscriptions (jeton, cree_le, prenom, nom, email, telephone, salon, ville, formule, langue, statut, campagne) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pack', ?, 'interesse', 'catalogue-pro')"
    ).bind(i.jeton, maintenant, c.prenom || c.salon || "", c.nom || "", String(c.email).toLowerCase(),
      c.telephone || "", c.salon || null, c.ville || null, langue).run();
  }
  return json({ ok: true, url: "/gala/reserver/?r=" + encodeURIComponent(i.jeton) + "&f=pack&n=" + n + "&lang=" + langue });
}
export async function onRequest() { return erreur("Méthode non autorisée.", 405, "methode"); }
