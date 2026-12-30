/* Côté serveur : la langue demandée et les deux fichiers de données.
   Tout le dessin vit dans assets/js/galerie-commun.js, partagé avec le pro. */
import { LANGUES } from "../../assets/js/galerie-commun.js";
export * from "../../assets/js/galerie-commun.js";

export function langueDe(request) {
  const l = String(new URL(request.url).searchParams.get("l") || "").toLowerCase();
  return LANGUES.includes(l) ? l : "fr";
}
/* Deux fichiers lus une fois par instance. Ne lèvent jamais : sans eux, la
   fiche redevient celle d'avant, avec sa seule photo. */
const memoire = {};
async function lire(request, chemin) {
  const m = memoire[chemin];
  if (m && Date.now() < m.fin) return m.v;
  let v = {};
  try { const r = await fetch(new URL(chemin, request.url)); if (r.ok) v = await r.json(); } catch (e) { v = {}; }
  memoire[chemin] = { v, fin: Date.now() + 10 * 60 * 1000 };
  return v;
}
export const traductions = (request) => lire(request, "/assets/data/traductions.json");
export { traducteur, traduireHtml } from "../../assets/js/traduire-commun.js";
export const planches = (request) => lire(request, "/assets/data/planches.json");
export const conseils = async (request) => (await lire(request, "/assets/data/conseils.json")).fiches || {};

