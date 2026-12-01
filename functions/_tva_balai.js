/* ==========================================================================
   LE BALAI DE TVA — les comptes en attente se vérifient tout seuls.

   1er décembre 2026, le jour du lancement de la pub. Des salons français
   lisaient « le registre n'a pas répondu » sur leur compte et appliquaient
   eux-mêmes le conseil affiché : réessayer. Rien ne réessayait pour eux.
   Le relais (VATsense) obtient pourtant la réponse en dix à vingt
   secondes ; il n'était appelé qu'à l'inscription, et à la main par NBD.

   Le site n'a pas de tâche planifiée. Il a mieux : du passage, toute la
   journée. Chaque ouverture d'une page pro (/api/moi) regarde si un
   balayage est dû — au plus un toutes les trois minutes, verrou en base —
   et, si oui, vérifie en arrière-plan les deux comptes en attente les plus
   récents, par le relais. Le client qui a ouvert la page n'attend rien :
   tout se passe après sa réponse (waitUntil).

   Ce qu'il ne prend pas : les comptes déjà tranchés — exonérés, en
   franchise (« sans_numero »), entreprise cessée (« a_corriger »), ou
   démentis avec preuve (« invalide »). Et un compte vérifié il y a moins de
   dix minutes attend son tour.
   ========================================================================== */

import { controlerEtEnregistrer } from "./_tva.js";

const ECART_MINUTES = 3;
const REPOS_MINUTES = 10;

export async function balayerSiDu(env, max = 2) {
  if (!env || !env.DB || !env.CLE_VATSENSE) return { fait: false, pourquoi: "sans_cle" };
  const db = env.DB;

  try {
    await db.exec("CREATE TABLE IF NOT EXISTS tva_balai (cle TEXT PRIMARY KEY, le TEXT)");
  } catch (e) { /* déjà là */ }

  /* Le verrou : une seule écriture gagne, les autres repartent. */
  const maintenant = new Date().toISOString();
  const seuil = new Date(Date.now() - ECART_MINUTES * 60000).toISOString();
  const pris = await db.prepare(
    "INSERT INTO tva_balai (cle, le) VALUES ('dernier', ?1) " +
    "ON CONFLICT(cle) DO UPDATE SET le = ?1 WHERE tva_balai.le < ?2"
  ).bind(maintenant, seuil).run();
  if (!pris || !pris.meta || !pris.meta.changes) return { fait: false, pourquoi: "trop_tot" };

  const repos = new Date(Date.now() - REPOS_MINUTES * 60000).toISOString();
  const r = await db.prepare(
    "SELECT id, email, salon, pays, tva, siret, tva_valide, tva_statut, " +
    "       tva_verifiee_le, tva_preuve, tva_nom, tva_motif " +
    "  FROM comptes " +
    " WHERE pays IN ('FR','LU') " +
    "   AND COALESCE(NULLIF(TRIM(tva),''), NULLIF(TRIM(siret),'')) IS NOT NULL " +
    "   AND COALESCE(tva_valide, 0) = 0 " +
    "   AND COALESCE(tva_statut,'') NOT IN ('sans_numero','a_corriger','invalide') " +
    "   AND COALESCE(etat,'actif') = 'actif' " +
    "   AND COALESCE(tva_verifiee_le,'') < ?1 " +
    " ORDER BY cree_le DESC LIMIT ?2"
  ).bind(repos, Math.max(1, Math.min(3, max))).all();

  const faits = [];
  for (const c of (r && r.results) || []) {
    try {
      const v = await controlerEtEnregistrer(db, c, env,
        { tentatives: 1, delaiMs: 3000, relais: true,
          cleRelais: String(env.CLE_VATSENSE), delaiRelaisMs: 12000 });
      faits.push({ id: c.id, statut: v && v.statut });
    } catch (e) {
      faits.push({ id: c.id, statut: "erreur" });
    }
  }
  return { fait: true, faits };
}
