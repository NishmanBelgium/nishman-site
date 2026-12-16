/* ==========================================================================
   /api/gala-notification — Mollie prévient qu'un paiement du gala a bougé.

   Même règle que pour les commandes : la notification n'est pas une
   preuve. On rappelle Mollie avec notre clé, on compare le montant à
   l'acompte attendu, et seulement alors l'inscription passe « reserve ».
   Le passage ne se fait qu'une fois (condition sur le statut dans l'UPDATE).
   On répond toujours 200.
   ========================================================================== */

import { configureMollie, appelMollie } from "../_mollie.js";
import { FORMULES, preparerGala, envoyerMail } from "../_gala.js";
import { preparerBillets, apresPaiement, listeBillets } from "../_gala_billets.js";

function ok() { return new Response("ok", { status: 200, headers: { "content-type": "text/plain" } }); }

export async function onRequestPost({ request, env }) {
  if (!env.DB || !configureMollie(env)) return ok();
  await preparerGala(env.DB);
  let id = "";
  try {
    const type = String(request.headers.get("content-type") || "");
    if (type.indexOf("application/json") >= 0) id = String(((await request.json()) || {}).id || "");
    else id = String((await request.formData()).get("id") || "");
  } catch (e) { return ok(); }
  if (!/^tr_[A-Za-z0-9]+$/.test(id)) return ok();

  let p;
  try { p = await appelMollie(env, "/payments/" + id); } catch (e) { return ok(); }
  const jeton = p && p.metadata && p.metadata.gala;
  if (!jeton) return ok();

  const i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(jeton).first();
  if (!i) return ok();
  const maintenant = new Date().toISOString();

  if (p.status === "paid") {
    const attendu = FORMULES[i.formule] ? FORMULES[i.formule].acompte * (Number(i.places) || 1) : null;
    const recu = Number(p.amount && p.amount.value);
    if (attendu == null || Math.abs(recu - attendu) > 0.005) {
      await env.DB.prepare("UPDATE gala_inscriptions SET note=?, maj_le=? WHERE id=?")
        .bind("Montant Mollie " + recu + " ≠ attendu " + attendu + " (" + id + ")", maintenant, i.id).run();
      return ok();
    }
    const r = await env.DB.prepare(
      "UPDATE gala_inscriptions SET statut='reserve', paye_le=?, montant=?, mollie_id=?, maj_le=? WHERE id=? AND statut != 'reserve'"
    ).bind(maintenant, recu, id, maintenant, i.id).run();
    if (r.meta && r.meta.changes) {
      const origine = new URL(request.url).origin;
      // Les billets nominatifs naissent ici, une seule fois ; les invités et
      // les cadeaux « dès le paiement » reçoivent le leur tout de suite.
      let extra = "";
      try {
        await preparerBillets(env.DB);
        const billets = await apresPaiement(env, { ...i, statut: "reserve" }, origine);
        extra = listeBillets(billets, i, origine);
      } catch (e) { /* le passage régulier recrée ce qui manque */ }
      try {
        await envoyerMail(env, { ...i, montant: recu }, "resa", origine, extra);
        await env.DB.prepare("UPDATE gala_inscriptions SET mail_resa_le=? WHERE id=?").bind(maintenant, i.id).run();
      } catch (e) { /* la réservation tient ; le mail se renvoie depuis la page de gestion */ }
    }
  } else if (["canceled", "expired", "failed"].includes(p.status) && i.statut === "paiement" && i.mollie_id === id) {
    // Paiement abandonné : la personne revient dans la liste en attente.
    await env.DB.prepare("UPDATE gala_inscriptions SET statut='interesse', maj_le=? WHERE id=?").bind(maintenant, i.id).run();
  }
  return ok();
}
