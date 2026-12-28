/* ==========================================================================
   /api/automatiques-reveil — le réveil quotidien des commandes automatiques.

   Appelé chaque matin par le Worker « nishman-reveil » (déclencheur cron),
   et par /api/moi en filet. Public et sans secret, volontairement : il ne
   peut rien faire d'autre que le travail dû ce jour-là, une seule fois
   (verrou + passage unique du mois, _automatiques_moteur.js), et il ne
   rend que des nombres — jamais un nom, un mail ou un montant de client.
   ========================================================================== */

import { tourner } from "../_automatiques_moteur.js";

const CLES = ["fait", "pourquoi", "prevenus", "commandes", "plafonds", "echecs", "sautes"];

export async function onRequestGet({ env }) {
  let bilan;
  try { bilan = await tourner(env || {}); }
  catch (e) { bilan = { fait: false, pourquoi: "erreur" }; }
  const propre = {};
  for (const k of CLES) if (bilan && bilan[k] !== undefined) propre[k] = bilan[k];
  return new Response(JSON.stringify(propre), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
