/* ==========================================================================
   /api/gala-billet?c=code — ce qu'affiche la page d'un billet.

   Le code est le seul moyen d'ouvrir un billet (128 bits, impossible à
   deviner). La réponse ne porte ni e-mail ni téléphone : une personne qui
   reçoit une place offerte voit son nom, sa formule et le programme, rien
   de l'acheteur sauf le nom qu'il a choisi de signer et son message.
   ========================================================================== */

import { json, erreur, freinerIp } from "../_commun.js";
import { preparerGala, nomFormule, textes, LIEU } from "../_gala.js";
import { preparerBillets, billetPublic } from "../_gala_billets.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  const c = String(new URL(request.url).searchParams.get("c") || "").slice(0, 40);
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(c)) return erreur("Billet introuvable.", 404);
  // Un code se devine pas, mais on ne laisse pas essayer en rafale.
  if (await freinerIp(env.DB, request, "gala-billet", 60, 10)) return erreur("Trop de demandes, réessayez dans quelques minutes.", 429);
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  const b = await env.DB.prepare("SELECT * FROM gala_billets WHERE code = ?").bind(c).first();
  if (!b) return erreur("Billet introuvable.", 404);
  const i = await env.DB.prepare("SELECT statut, langue FROM gala_inscriptions WHERE id = ?").bind(b.inscription_id).first();
  if (!i) return erreur("Billet introuvable.", 404);
  const p = billetPublic(b, i);
  const t = textes(i.langue);
  return json({ ...p, code: c, nomFormule: nomFormule(i.langue, b.formule), programme: t.PROGRAMME, lieu: LIEU, tenue: t.TENUE });
}
