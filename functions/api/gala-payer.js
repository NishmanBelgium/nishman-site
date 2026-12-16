/* ==========================================================================
   /api/gala-payer?r=jeton&f=gala|pack — le bouton « Réserver » du mail.

   Pas de page de prix sur le site (Dilhan, 16/12) : le lien du mail ouvre
   directement le paiement Mollie de la formule choisie. Si la formule est
   complète, la personne passe en liste d'attente et arrive sur la page de
   retour qui le lui dit. Le statut « reserve » ne vient que de
   /api/gala-notification, après vérification auprès de Mollie.
   ========================================================================== */

import { configureMollie, appelMollie } from "../_mollie.js";
import { FORMULES, preparerGala, placesPrises, formuleComplete, inscriptionsOuvertes, envoyerMail } from "../_gala.js";

function vers(url) { return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } }); }

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origine = url.origin;
  const r = String(url.searchParams.get("r") || "");
  const f = url.searchParams.get("f") === "pack" ? "pack" : url.searchParams.get("f") === "gala" ? "gala" : "";
  if (!env.DB || !r || !f) return vers(origine + "/gala/");
  await preparerGala(env.DB);
  const i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(r).first();
  if (!i || i.statut === "annule") return vers(origine + "/gala/");
  const retour = origine + "/gala/merci/?r=" + encodeURIComponent(r) + "&lang=" + (i.langue || "fr");
  if (i.statut === "reserve" || !inscriptionsOuvertes()) return vers(retour);

  const maintenant = new Date().toISOString();
  if (formuleComplete(await placesPrises(env.DB), f)) {
    await env.DB.prepare("UPDATE gala_inscriptions SET statut='liste_attente', formule=?, maj_le=? WHERE id=?").bind(f, maintenant, i.id).run();
    try { await envoyerMail(env, { ...i, formule: f }, "attente", origine); } catch (e) { /* la liste garde la personne */ }
    return vers(retour);
  }
  if (!configureMollie(env)) return vers(retour);

  const montant = FORMULES[f].acompte;
  let p;
  try {
    p = await appelMollie(env, "/payments", {
      method: "POST",
      body: {
        amount: { currency: "EUR", value: montant.toFixed(2) },
        description: "NISHMAN Gala 23/01 — " + (f === "pack" ? "Pack gala + Look & Learn" : "Formule A gala"),
        redirectUrl: retour,
        webhookUrl: origine + "/api/gala-notification",
        locale: i.langue === "nl" ? "nl_BE" : i.langue === "en" ? "en_GB" : "fr_BE",
        metadata: { gala: r, formule: f },
      },
    });
  } catch (e) { return vers(retour); }
  await env.DB.prepare("UPDATE gala_inscriptions SET statut='paiement', formule=?, mollie_id=?, montant=?, maj_le=? WHERE id=?")
    .bind(f, p.id, montant, maintenant, i.id).run();
  const lien = p && p._links && p._links.checkout && p._links.checkout.href;
  return vers(lien || retour);
}
