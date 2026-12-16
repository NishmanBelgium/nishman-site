/* ==========================================================================
   /api/gala-payer — le paiement de la réservation.

   POST { r, f, n, plan } : la page /gala/reserver/ envoie la formule, le
   nombre de places et, place par place, à qui elle est destinée (pour soi,
   un invité, une place offerte). Le plan est vérifié ici, gardé sur
   l'inscription, et ne devient des billets qu'après le paiement vérifié
   (/api/gala-notification). Réponse : { url } du paiement Mollie.
   GET ?r&f&n : l'ancien lien direct des premiers mails — même paiement,
   places nommées plus tard.

   Pas de page de prix sur le site (Dilhan, 16/12). Si la formule est
   complète, la personne passe en liste d'attente. Le statut « reserve » ne
   vient que de /api/gala-notification, après vérification auprès de Mollie.
   ========================================================================== */

import { configureMollie, appelMollie } from "../_mollie.js";
import { json, freinerIp } from "../_commun.js";
import { FORMULES, PLACES_MAX_PAR_RESA, preparerGala, placesPrises, formuleComplete, inscriptionsOuvertes, envoyerMail } from "../_gala.js";
import { preparerBillets, validerPlan } from "../_gala_billets.js";

function vers(url) { return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } }); }

async function lancer(env, origine, r, f, n, plan) {
  if (!env.DB || !r || !f) return { erreur: "lien" };
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  const i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(r).first();
  if (!i || i.statut === "annule") return { erreur: "lien" };
  const retour = origine + "/gala/merci/?r=" + encodeURIComponent(r) + "&lang=" + (i.langue || "fr");
  if (i.statut === "reserve" || !inscriptionsOuvertes()) return { url: retour };

  let prevus = null;
  if (plan) {
    const v = validerPlan(plan, n, i);
    if (v.erreur) return { erreur: v.erreur, rang: v.rang };
    prevus = JSON.stringify(v.places);
  }

  const maintenant = new Date().toISOString();
  const places = await placesPrises(env.DB);
  if (formuleComplete(places, f, 1)) {
    await env.DB.prepare("UPDATE gala_inscriptions SET statut='liste_attente', formule=?, places=?, billets_prevus=?, maj_le=? WHERE id=?").bind(f, n, prevus, maintenant, i.id).run();
    try { await envoyerMail(env, { ...i, formule: f, places: n }, "attente", origine); } catch (e) { /* la liste garde la personne */ }
    return { url: retour, attente: true };
  }
  if (formuleComplete(places, f, n)) return { erreur: "trop", url: origine + "/gala/reserver/?r=" + encodeURIComponent(r) + "&f=" + f + "&lang=" + (i.langue || "fr") + "&trop=1" };
  if (!configureMollie(env)) return { erreur: "paiement" };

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
  } catch (e) { return { erreur: "paiement" }; }
  await env.DB.prepare("UPDATE gala_inscriptions SET statut='paiement', formule=?, places=?, billets_prevus=?, mollie_id=?, montant=?, maj_le=? WHERE id=?")
    .bind(f, n, prevus, p.id, montant, maintenant, i.id).run();
  const lien = p && p._links && p._links.checkout && p._links.checkout.href;
  return lien ? { url: lien } : { erreur: "paiement" };
}

const formuleDe = (v) => (v === "pack" ? "pack" : v === "gala" ? "gala" : "");
const nombre = (v) => Math.max(1, Math.min(PLACES_MAX_PAR_RESA, parseInt(v || "1", 10) || 1));

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const r = String(url.searchParams.get("r") || "");
  const res = await lancer(env, url.origin, r, formuleDe(url.searchParams.get("f")), nombre(url.searchParams.get("n")), null);
  return vers(res.url || url.origin + "/gala/");
}

export async function onRequestPost({ request, env }) {
  const origine = new URL(request.url).origin;
  if (env.DB) {
    try { if (await freinerIp(env.DB, request, "gala-payer", 20, 15)) return json({ erreur: "frein" }, 429); } catch (e) { /* on laisse passer */ }
  }
  let b = {};
  try { b = await request.json(); } catch (e) { return json({ erreur: "lien" }, 400); }
  const res = await lancer(env, origine, String(b.r || "").slice(0, 64), formuleDe(b.f), nombre(b.n), Array.isArray(b.plan) ? b.plan : []);
  return json(res, res.erreur && !res.url ? 400 : 200);
}
