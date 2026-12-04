/* ==========================================================================
   LE SHOWROOM — cahier des charges du 4 décembre 2026, priorité 4.

   Une rubrique à part du planning des commerciaux. Version simple décidée par
   Dilhan le 4/12 : toute l'équipe pose un rendez-vous ; la personne qui reçoit
   le client est facultative (« à définir ») et se choisit plus tard.

   Règles du cahier :
   - le commercial qui a développé le salon en reste propriétaire, même si
     quelqu'un d'autre le reçoit et conclut ;
   - le résultat (commande, commande à venir, à recontacter, pas de suite)
     fait avancer le salon, et le journal note le propriétaire pour que la
     conversion lui soit comptée.
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { texte } from "./_carnet.js";
import { dateValide, heureValide } from "./_carnet_planning.js";

export const RESULTATS_SHOWROOM = {
  commande: ["Commande réalisée", null, null],
  a_venir: ["Intéressé, commande à venir", "interesse", null],
  a_recontacter: ["À recontacter", "a_recontacter", null],
  pas_de_suite: ["Pas de suite", null, "non_interesse"],
};

export function schema(db) {
  return [
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_showroom (" +
      "id TEXT PRIMARY KEY, salon_id TEXT, salon_libre TEXT, jour TEXT NOT NULL, debut TEXT NOT NULL, fin TEXT, " +
      "accueil_id TEXT, note TEXT, venu INTEGER, resultat TEXT, " +
      "cree_par TEXT, cree_le TEXT, maj_le TEXT, archive_le TEXT)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_showroom_jour ON carnet_showroom (jour)"),
  ];
}

async function membreActif(db, id) {
  return !!(await db.prepare("SELECT id FROM carnet_membres WHERE id = ?1 AND actif = 1").bind(id).first());
}

/** Les rendez-vous d'une période, avec le salon et son propriétaire. */
export async function lire(db, du, au) {
  if (!dateValide(du) || !dateValide(au)) return { erreur: "Période invalide.", statut: 400 };
  const r = await db.prepare(
    "SELECT r.id, r.salon_id, r.salon_libre, r.jour, r.debut, r.fin, r.accueil_id, r.note, r.venu, r.resultat, r.cree_par, " +
    "s.nom AS salon_nom, s.adresse AS salon_adresse, s.cp AS salon_cp, s.ville AS salon_ville, s.tel AS salon_tel, " +
    "s.suivi_par AS proprietaire " +
    "FROM carnet_showroom r LEFT JOIN carnet_salons s ON s.id = r.salon_id " +
    "WHERE r.archive_le IS NULL AND r.jour BETWEEN ?1 AND ?2 ORDER BY r.jour, r.debut"
  ).bind(du, au).all();
  return { rdv: (r && r.results) || [] };
}

/** Poser un rendez-vous : n'importe quel membre. */
export async function ajouter(db, corps, membre) {
  const salonId = texte(corps.salon_id, 80) || null;
  const libre = texte(corps.salon_libre, 120) || null;
  if (!salonId && !libre) return { erreur: "Quel salon vient ?", statut: 400 };
  if (!dateValide(corps.jour) || !heureValide(corps.debut)) return { erreur: "Date ou heure invalide.", statut: 400 };
  const accueil = texte(corps.accueil_id, 20) || null;
  if (accueil && !(await membreActif(db, accueil))) return { erreur: "Membre inconnu.", statut: 400 };
  if (salonId && !(await db.prepare("SELECT id FROM carnet_salons WHERE id = ?1").bind(salonId).first())) {
    return { erreur: "Salon inconnu.", statut: 404 };
  }
  const id = "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const maintenant = new Date().toISOString();
  const r = { salon_id: salonId, salon_libre: salonId ? null : libre, jour: corps.jour, debut: corps.debut,
              fin: heureValide(corps.fin) ? corps.fin : null, accueil_id: accueil, note: texte(corps.note, 2000) };
  const lignes = [
    db.prepare(
      "INSERT INTO carnet_showroom (id, salon_id, salon_libre, jour, debut, fin, accueil_id, note, cree_par, cree_le, maj_le) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)"
    ).bind(id, r.salon_id, r.salon_libre, r.jour, r.debut, r.fin, r.accueil_id, r.note, membre.id, maintenant),
    noter(db, membre.id, "showroom", id, "ajout", null, r),
  ];
  if (salonId) {
    lignes.push(db.prepare("UPDATE carnet_salons SET avancement = 'rdv_confirme', maj = ?2 WHERE id = ?1").bind(salonId, maintenant));
    lignes.push(noter(db, membre.id, "salon", salonId, "showroom-rdv", null, { jour: r.jour, debut: r.debut, rdv: id }));
  }
  await db.batch(lignes);
  return { id };
}

async function charger(db, id) {
  return db.prepare("SELECT * FROM carnet_showroom WHERE id = ?1 AND archive_le IS NULL").bind(texte(id, 40)).first();
}

/** Déplacer, changer la personne d'accueil ou la note : n'importe quel membre. */
export async function modifier(db, corps, membre) {
  const avant = await charger(db, corps.id);
  if (!avant) return { erreur: "Rendez-vous introuvable.", statut: 404 };
  const c = {};
  if ("jour" in corps) { if (!dateValide(corps.jour)) return { erreur: "Date invalide.", statut: 400 }; c.jour = corps.jour; }
  if ("debut" in corps) { if (!heureValide(corps.debut)) return { erreur: "Heure invalide.", statut: 400 }; c.debut = corps.debut; }
  if ("accueil_id" in corps) {
    const a = texte(corps.accueil_id, 20) || null;
    if (a && !(await membreActif(db, a))) return { erreur: "Membre inconnu.", statut: 400 };
    c.accueil_id = a;
  }
  if ("note" in corps) c.note = texte(corps.note, 2000);
  const cles = Object.keys(c);
  if (!cles.length) return { ok: true };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_showroom SET " + cles.map((k, i) => k + " = ?" + (i + 2)).join(", ") +
      ", maj_le = ?" + (cles.length + 2) + " WHERE id = ?1").bind(avant.id, ...cles.map((k) => c[k]), maintenant),
    noter(db, membre.id, "showroom", avant.id, "modif", Object.fromEntries(cles.map((k) => [k, avant[k]])), c),
  ]);
  return { ok: true };
}

/** Venu ou non, et le résultat. Le salon avance ; la conversion reste au propriétaire. */
export async function resultat(db, corps, membre) {
  const r = await charger(db, corps.id);
  if (!r) return { erreur: "Rendez-vous introuvable.", statut: 404 };
  const venu = corps.venu === true || corps.venu === 1 || corps.venu === "1";
  const res = venu ? String(corps.resultat || "") : "";
  if (venu && !RESULTATS_SHOWROOM[res]) return { erreur: "Résultat inconnu.", statut: 400 };
  const note = texte(corps.note, 2000);
  const maintenant = new Date().toISOString();
  const lignes = [
    db.prepare("UPDATE carnet_showroom SET venu = ?2, resultat = ?3, note = CASE WHEN ?4 = '' THEN note ELSE ?4 END, maj_le = ?5 WHERE id = ?1")
      .bind(r.id, venu ? 1 : 0, res || null, note, maintenant),
    noter(db, membre.id, "showroom", r.id, "resultat", { venu: r.venu, resultat: r.resultat }, { venu, resultat: res || null, note }),
  ];
  if (r.salon_id) {
    const s = await db.prepare("SELECT suivi_par FROM carnet_salons WHERE id = ?1").bind(r.salon_id).first();
    const [, avancement, situation] = venu ? RESULTATS_SHOWROOM[res] : [null, "rdv_a_organiser", null];
    lignes.push(db.prepare("UPDATE carnet_salons SET avancement = ?2" + (situation ? ", situation = ?4" : "") + ", maj = ?3 WHERE id = ?1")
      .bind(...(situation ? [r.salon_id, avancement, maintenant, situation] : [r.salon_id, avancement, maintenant])));
    lignes.push(noter(db, membre.id, "salon", r.salon_id, "showroom", null,
      { rdv: r.id, venu, resultat: res || null, note, proprietaire: (s && s.suivi_par) || null }));
  }
  await db.batch(lignes);
  return { ok: true };
}

/** Annuler : le rendez-vous est rangé, sa trace reste. */
export async function annuler(db, corps, membre) {
  const r = await charger(db, corps.id);
  if (!r) return { erreur: "Rendez-vous introuvable.", statut: 404 };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_showroom SET archive_le = ?2, maj_le = ?2 WHERE id = ?1").bind(r.id, maintenant),
    noter(db, membre.id, "showroom", r.id, "annuler", null, { archive_le: maintenant }),
  ]);
  return { ok: true };
}
