/* ==========================================================================
   MOI — qui est connecté ? Appelé par les pages pour savoir quoi afficher.
   Répond toujours 200 : « personne » est une réponse valable, pas une erreur.
   ========================================================================== */

import { json, compteConnecte, prolongerSiBesoin, estAdresseAdmin } from "../_commun.js";
import { balayerSiDu } from "../_tva_balai.js";
import { veillerSiDu } from "../_vigie.js";
import { relancerSiDu } from "../_relances_comptes.js";
import { tourner as tournerAutomatiques } from "../_automatiques_moteur.js";

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return json({ connecte: false, souci: "base" });

  /* Les numéros de TVA en attente se vérifient en arrière-plan, au plus
   * une fois toutes les trois minutes, quel que soit le visiteur. Rien
   * ici ne retarde la réponse. Voir _tva_balai.js. */
  if (waitUntil) {
    try { waitUntil(balayerSiDu(env).catch(() => {})); } catch (e) { /* tant pis */ }
    /* La commande d'essai de l'heure, si elle est due (voir _vigie.js). */
    try { waitUntil(veillerSiDu(env, request)); } catch (e) { /* tant pis */ }
    /* Les relances des comptes pro sans commande (J0, J+3, J+7), au plus une
     * fois toutes les dix minutes. Interrupteur dans _relances_comptes.js. */
    try { waitUntil(relancerSiDu(env).catch(() => {})); } catch (e) { /* tant pis */ }
    /* Les commandes automatiques du jour, en filet du réveil du matin (le
     * verrou et le passage unique du mois empêchent tout doublon). */
    try { waitUntil(tournerAutomatiques(env).catch(() => {})); } catch (e) { /* tant pis */ }
  }

  const c = await compteConnecte(request, env.DB);
  if (!c) return json({ connecte: false });

  // Chaque passage sur le site repousse l'échéance : quelqu'un qui vient
  // régulièrement ne ressaisit jamais son mot de passe.
  const cookie = await prolongerSiBesoin(env.DB, c);

  return json({
    connecte: true,
    /* Dit à la page si elle doit montrer le lien vers les chiffres. Ne
       donne aucun accès : /api/stats revérifie de son côté, et le dire
       ici n'apprend rien à quelqu'un qui est déjà dans son propre
       compte. */
    admin: estAdresseAdmin(env, c.email),
    compte: {
      email: c.email,
      salon: c.salon,
      prenom: c.prenom,
      nom: c.nom,
      pays: c.pays,
      tva: c.tva,
      siret: c.siret,
      tva_valide: !!c.tva_valide,
      tva_statut: c.tva_statut || "jamais",
      tva_verifiee_le: c.tva_verifiee_le || "",
      tva_motif: c.tva_motif || "",
      telephone: c.telephone,
      adresse: c.adresse,
      code_postal: c.code_postal,
      ville: c.ville,
      client_odoo: !!c.odoo_partner_id,
      depuis: c.cree_le,
    },
  }, 200, cookie ? { "set-cookie": cookie } : {});
}
