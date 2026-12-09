/* ==========================================================================
   ACCÈS AUX PRIX — un professionnel sans compte montre son numéro.

   POST { numero } → { ok: true } et un cookie de 90 jours, ou
                     { ok: false, message } à afficher tel quel.

   La clé de contrôle suffit pour la Belgique, le Luxembourg et les
   Pays-Bas. Pour la France on interroge en plus le registre national
   (recherche-entreprises, quelques centaines de millisecondes) : un SIREN
   inconnu ou une entreprise fermée est refusé. Si le registre ne répond
   pas, la clé de contrôle fait foi — on ne bloque pas un coiffeur pour
   une panne qui n'est pas la sienne.

   RIEN N'EST ENREGISTRÉ. Le numéro saisi n'est ni stocké ni journalisé :
   il sert à ouvrir la porte, pas à ficher qui l'a ouverte. Le compteur du
   jour (« pro-prix-numero ») est posé par la page, sans identifiant.
   Voir functions/_acces_prix.js pour le pourquoi de l'ensemble.
   ========================================================================== */

import { json } from "../_commun.js";
import { numeroPro, cookieAcces } from "../_acces_prix.js";
import { chercherEntreprise } from "../_registre_fr.js";

export async function onRequestPost({ request, env }) {
  let corps = {};
  try { corps = await request.json(); } catch (e) { /* corps vide */ }

  const lu = numeroPro(corps && corps.numero);
  if (!lu.ok) return json({ ok: false, code: "forme", message: lu.message });

  let nom = null;
  if (lu.pays === "FR" && lu.siren) {
    let reg = null;
    try { reg = await chercherEntreprise(lu.siren); } catch (e) { reg = null; }
    if (reg && reg.etat === "inconnu") {
      return json({ ok: false, code: "inconnu", message: "Ce numéro est inconnu du registre des entreprises. "
        + "Vérifiez-le, ou créez un compte professionnel." });
    }
    if (reg && reg.etat === "trouve" && reg.actif === false) {
      return json({ ok: false, code: "ferme", message: "Le registre indique que cette entreprise est fermée. "
        + "Si c'est une erreur, écrivez-nous à contact@nishman.be." });
    }
    if (reg && reg.etat === "trouve" && reg.nom) nom = String(reg.nom).slice(0, 80);
  }

  return json({ ok: true, pays: lu.pays, nom }, 200, { "set-cookie": await cookieAcces(env) });
}

export async function onRequest() {
  return json({ ok: false, raison: "methode" }, 405);
}
