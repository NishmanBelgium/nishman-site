/* ==========================================================================
   /api/gala-payer?r=jeton&f=gala|pack&n=places — le paiement de la réservation.

   Pas de page de prix sur le site (Dilhan, 16/12) : le lien du mail ouvre
   directement le paiement Mollie de la formule choisie. Si la formule est
   complète, la personne passe en liste d'attente et arrive sur la page de
   retour qui le lui dit. Le statut « reserve » ne vient que de
   /api/gala-notification, après vérification auprès de Mollie.
   ========================================================================== */

import { configureMollie, appelMollie } from "../_mollie.js";
import { FORMULES, PLACES_MAX_PAR_RESA, preparerGala, placesPrises, formuleComplete, inscriptionsOuvertes, envoyerMail } from "../_gala.js";

function vers(url) { return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } }); }

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origine = url.origin;
  const r = String(url.searchParams.get("r") || "");
  const f = url.searchParams.get("f") === "pack" ? "pack" : url.searchParams.get("f") === "gala" ? "gala" : "";
  const n = Math.max(1, Math.min(PLACES_MAX_PAR_RESA, parseInt(url.searchParams.get("n") || "1", 10) || 1));
  if (!env.DB || !r || !f) return vers(origine + "/gala/");
  await preparerGala(env.DB);
  const i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(r).first();
  if (!i || i.statut === "annule") return vers(origine + "/gala/");
  const retour = origine + "/gala/merci/?r=" + encodeURIComponent(r) + "&lang=" + (i.langue || "fr");
  if (i.statut === "reserve" || !inscriptionsOuvertes()) return vers(retour);

  const maintenant = new Date().toISOString();
  const places = await placesPrises(env.DB);
  if (formuleComplete(places, f, 1)) {
    await env.DB.prepare("UPDATE gala_inscriptions SET statut='liste_attente', formule=?, places=?, maj_le=? WHERE id=?").bind(f, n, maintenant, i.id).run();
    try { await envoyerMail(env, { ...i, formule: f, places: n }, "attente", origine); } catch (e) { /* la liste garde la personne */ }
    return vers(retour);
  }
  // Moins de places libres que demandé : retour au choix, qui affiche le maximum.
  if (formuleComplete(places, f, n)) return vers(origine + "/gala/reserver/?r=" + encodeURIComponent(r) + "&f=" + f + "&lang=" + (i.langue || "fr") + "&trop=1");
  if (!configureMollie(env)) return vers(retour);

  const montant = FORMULES[f].acompte * n;
  let p;
  try {
    p = await appelMollie(env, "/payments", {
      method: "POST",
      body: {
        amount: { currency: "EUR", value: montant.toFixed(2) },
        description: "NISHMAN Gala 23/01 — " + n + " × " + (f === "pack" ? "Pack gala + Look & Learn" : "Formule A gala"),
        redirectUrl: retour,
        webhookUrl: origine + "/api/gala-notification",
        locale: i.langue === "nl" ? "nl_BE" : i.langue === "en" ? "en_GB" : "fr_BE",
        metadata: { gala: r, formule: f, places: n },
      },
    });
  } catch (e) { return vers(retour); }
  await env.DB.prepare("UPDATE gala_inscriptions SET statut='paiement', formule=?, places=?, mollie_id=?, montant=?, maj_le=? WHERE id=?")
    .bind(f, n, p.id, montant, maintenant, i.id).run();
  const lien = p && p._links && p._links.checkout && p._links.checkout.href;
  return vers(lien || retour);
}
