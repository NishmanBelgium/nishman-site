/* ==========================================================================
   LE SUIVI COMMERCIAL — cahier des charges du 4 décembre 2026, priorité 3.

   Deux informations séparées, qu'on ne mélange plus :
   - la SITUATION du salon : prospect, client, ancien client, non intéressé,
     fermé, à vérifier. « Client » et « ancien client » se calculent d'après
     Odoo (statut et dernière commande : plus de 6 mois = ancien client,
     décision du 4/12) ; non intéressé, fermé et à vérifier se posent à la
     main (colonne `situation`, vide = calcul automatique) ;
   - l'AVANCEMENT commercial : 7 étapes, du « à prospecter » au rendez-vous
     showroom. Un client peut avoir une relance.

   Les anciennes étapes du CRM d'août (colonne `etape`) sont traduites une
   fois (palier 10) et gardées telles quelles pour l'histoire.
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { texte } from "./_carnet.js";
import { jourDeRelance, peutSuivre, refusProprietaire } from "./_carnet_salons.js";

export const SITUATIONS = {
  prospect: "Prospect", client: "Client", ancien_client: "Ancien client",
  non_interesse: "Non intéressé", ferme: "Fermé", a_verifier: "À vérifier",
};
/** Celles qu'on pose à la main ; les autres se calculent. */
export const SITUATIONS_MANUELLES = ["non_interesse", "ferme", "a_verifier"];

export const AVANCEMENTS = {
  a_prospecter: "À prospecter",
  visite_relance: "Visité — relance à faire",
  relance_attente: "Relancé — en attente",
  interesse: "Intéressé",
  rdv_a_organiser: "RDV showroom à organiser",
  rdv_confirme: "RDV showroom confirmé",
  a_recontacter: "À recontacter plus tard",
};

export const ANCIEN_CLIENT_JOURS = 183;

/** La situation d'une fiche, telle qu'on l'affiche. */
export function situationDe(s, aujourdhui) {
  if (s && SITUATIONS_MANUELLES.includes(s.situation)) return s.situation;
  if (s && s.statut === "client") {
    const seuil = new Date((aujourdhui ? Date.parse(aujourdhui) : Date.now()) - ANCIEN_CLIENT_JOURS * 864e5)
      .toISOString().slice(0, 10);
    return s.dernier_achat && String(s.dernier_achat).slice(0, 10) < seuil ? "ancien_client" : "client";
  }
  return "prospect";
}

/** La même chose en SQL, pour filtrer (alias s). */
export function sqlSituation() {
  return "CASE WHEN s.situation IN ('non_interesse', 'ferme', 'a_verifier') THEN s.situation " +
    "WHEN s.statut = 'client' AND s.dernier_achat IS NOT NULL AND s.dernier_achat < date('now', '-" + ANCIEN_CLIENT_JOURS + " days') THEN 'ancien_client' " +
    "WHEN s.statut = 'client' THEN 'client' ELSE 'prospect' END";
}

/** La traduction des étapes de l'ancien CRM (décision 5 du 4/12). */
export function sqlTraduction() {
  return "UPDATE carnet_salons SET " +
    "avancement = CASE " +
    "WHEN etape LIKE '1 %' THEN 'a_prospecter' WHEN etape LIKE '2 %' THEN 'rdv_confirme' " +
    "WHEN etape LIKE '3 %' OR etape LIKE '4 %' THEN 'visite_relance' WHEN etape LIKE '5 %' THEN 'interesse' " +
    "ELSE avancement END, " +
    "situation = CASE WHEN etape LIKE 'X %' THEN 'non_interesse' ELSE situation END " +
    /* Un client garde parfois une étape de prospection d'avant sa commande :
     * elle est périmée, on ne la traduit pas (15 fiches sur la vraie base). */
    "WHERE etape IS NOT NULL AND avancement IS NULL AND statut <> 'client'";
}

/**
 * Ce qu'une visite change au suivi : appelé par l'action « visite ».
 * Rend les colonnes à mettre à jour (rien si rien ne change).
 */
const RANG = { a_prospecter: 0, visite_relance: 1, relance_attente: 1, a_recontacter: 1, interesse: 2, rdv_a_organiser: 3, rdv_confirme: 4 };
export function apresVisite(statut, corps, relance, actuel) {
  if (statut === "no") return { situation: "non_interesse", avancement: null };
  if (statut === "fe") return { situation: "ferme", avancement: null };
  if (statut === "cm") return { avancement: null };
  /* Une visite fait avancer, jamais reculer : passer voir un salon déjà
   * « intéressé » ne le renvoie pas en « relance à faire ». */
  const vise = corps.showroom ? "rdv_a_organiser" : corps.interesse ? "interesse"
    : (statut === "vu" || statut === "rl" || corps.echantillon || relance) ? "visite_relance" : null;
  if (!vise) return {};
  return (RANG[actuel] ?? -1) < RANG[vise] ? { avancement: vise } : {};
}

/* Les 6 résultats d'une relance (cahier des charges) :
 * [libellé, avancement, situation, relance par défaut (jours, 0 = aucune), statut de passage] */
export const RESULTATS_RELANCE = {
  pas_reponse: ["Pas de réponse", "relance_attente", null, 3, "rl"],
  interesse: ["Intéressé", "interesse", null, 0, "vu"],
  commande_envisagee: ["Commande envisagée", "interesse", null, 3, "vu"],
  rdv_showroom: ["Rendez-vous showroom souhaité", "rdv_a_organiser", null, 0, "vu"],
  pas_interesse: ["Pas intéressé", null, "non_interesse", 0, "no"],
  nouvelle_relance: ["Nouvelle relance nécessaire", "relance_attente", null, 3, "rl"],
};

/** Enregistrer le résultat d'une relance : le propriétaire ou la direction. */
export async function resultatRelance(db, corps, membre, direction) {
  const id = texte(corps.salon, 80);
  const s = await db.prepare("SELECT id, suivi_par FROM carnet_salons WHERE id = ?1").bind(id).first();
  if (!s) return { erreur: "Salon inconnu.", statut: 404 };
  if (!peutSuivre(s, membre.id, direction)) return refusProprietaire(db, s);
  const def = RESULTATS_RELANCE[String(corps.resultat || "")];
  if (!def) return { erreur: "Résultat inconnu.", statut: 400 };
  const [libelle, avancement, situation, jours, passage] = def;
  const choisie = /^\d{4}-\d{2}-\d{2}$/.test(String(corps.relance || "")) ? String(corps.relance) : "";
  const relance = choisie || (jours ? jourDeRelance(new Date().toISOString().slice(0, 10)) : "");
  const note = ["Relance : " + libelle.toLowerCase(), texte(corps.note, 1500)].filter(Boolean).join(". ");
  const maintenant = new Date().toISOString();
  const maj = { avancement };
  if (situation) maj.situation = situation;
  await db.batch([
    db.prepare("UPDATE carnet_salons SET avancement = ?2" + (situation ? ", situation = ?4" : "") + ", maj = ?3 WHERE id = ?1")
      .bind(...(situation ? [s.id, avancement, maintenant, situation] : [s.id, avancement, maintenant])),
    db.prepare(
      "INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES (?1, ?2, ?3, ?4, ?5, ?6) " +
      "ON CONFLICT(salon) DO UPDATE SET statut = excluded.statut, note = excluded.note, relance = excluded.relance, " +
      "par = excluded.par, le = excluded.le"
    ).bind(s.id, passage, note, relance, membre.id, maintenant),
    noter(db, membre.id, "salon", s.id, "relance", null, { resultat: corps.resultat, note, relance, ...maj }),
  ]);
  return { ok: true, relance, avancement };
}
