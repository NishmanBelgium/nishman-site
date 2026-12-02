/* ==========================================================================
   ÉTIQUETTE-BON — Odoo prévient le site qu'un bon de sortie vient d'être
   validé. Voir `_etiquette_bon.js` pour le pourquoi.

   Appelé par la règle automatique Odoo « Étiquette à la validation du
   bon », avec le secret dans l'adresse (?cle=…), seul moyen qu'offre le
   webhook d'Odoo. Le secret vit dans la variable CLE_ETIQUETTE_BON ; il
   n'est ni dans le dépôt ni dans les réponses.

   On répond tout de suite (202) et on travaille ensuite (waitUntil) :
   Odoo n'attend qu'une seconde, et la création d'étiquettes en prend
   plusieurs. Un échec part au journal des incidents (étape « expedition »)
   ET dans le fil du bon, pour que NBD le voie là où elle travaille.
   ========================================================================== */

import { json, erreur } from "../_commun.js";
import { noterIncident } from "../_incidents.js";
import { configure as configureOdoo, appel } from "../_odoo.js";
import { etiqueterBon } from "../_etiquette_bon.js";

function egal(a, b) {
  const x = String(a || ""), y = String(b || "");
  if (!x || !y || x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

export async function onRequestPost({ request, env, waitUntil }) {
  const attendu = String((env && env.CLE_ETIQUETTE_BON) || "").trim();
  const recu = new URL(request.url).searchParams.get("cle") || request.headers.get("x-cle") || "";
  if (!attendu || !egal(recu, attendu)) return erreur("Refusé.", 403, "refuse");
  if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 500, "odoo");

  let corps = {};
  try { corps = await request.json(); } catch (e) { /* corps vide toléré */ }
  const id = Number(corps._id || corps.id || (corps.record && corps.record.id) || 0);
  if (!(id > 0)) return erreur("Identifiant de bon manquant.", 400, "id");

  const travail = (async () => {
    try {
      const r = await etiqueterBon(env, id);
      // Une validation sans étiquette laisse sa raison dans le fil du bon :
      // NBD voit pourquoi rien n'a été acheté, sans ouvrir autre chose.
      if (!r.fait && !/pas un bon de sortie|pas encore validé|introuvable/.test(r.motif)) {
        try {
          await appel(env, "stock.picking", "message_post", [[id]],
            { body: "Pas d'étiquette créée par le site : " + r.motif + "." });
        } catch (e) { /* trace facultative */ }
      }
      if (!r.fait && env.DB) {
        // Les non-étiquetages attendus (déjà suivi, NBD, retrait) ne sont
        // pas des incidents : on ne note que les vrais refus.
        if (/introuvable|sans article|sans adresse/.test(r.motif)) {
          await noterIncident(env.DB, { etape: "expedition", cause: "serveur",
            detail: "bon " + id + " : " + r.motif });
        }
      }
    } catch (e) {
      const motif = String((e && e.message) || e).slice(0, 240);
      try {
        await noterIncident(env.DB, { etape: "expedition", cause: "serveur",
          detail: "bon " + id + " : ÉTIQUETTE NON CRÉÉE — " + motif });
      } catch (e2) { /* journal indisponible */ }
      try {
        await appel(env, "stock.picking", "message_post", [[id]],
          { body: "ÉTIQUETTE NON CRÉÉE par le site : " + motif + ". À faire à la main dans SendCloud." });
      } catch (e3) { /* Odoo indisponible */ }
    }
  })();

  if (typeof waitUntil === "function") { waitUntil(travail); return json({ ok: true, recu: id }, 202); }
  await travail;
  return json({ ok: true, recu: id }, 200);
}

export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
