/* ==========================================================================
   LE PLANNING DU CARNET — qui fait quoi, chaque jour, en trois créneaux.

   Il remplace l'Excel « Planning commerciaux » de novembre 2026 et en
   garde la forme, que l'équipe connaît : trois créneaux par jour
   (9-12, 13-16, 16-19) et sept statuts.

   DÉCIDÉ PAR DILHAN LE 30/11/2026 : chacun remplit son planning, tout le
   monde voit celui de tout le monde. La direction peut corriger celui de
   n'importe qui ; la correction est signée à son nom dans le journal.

   LES JOURS SONT DES DATES, PAS DES INSTANTS. « 2026-12-28 » reste le
   28 décembre quel que soit le fuseau ou l'heure d'été ; on ne passe
   jamais par un Date local pour compter les jours, seulement par l'UTC
   de midi, où aucun changement d'heure ne tombe.

   Les rendez-vous ont une heure (« 10:30 »), un salon de la base ou un
   salon écrit à la main s'il n'y est pas encore, et un objet. Leur
   résultat, s'il porte sur un salon connu, compte comme un passage :
   l'état du salon change et le journal le garde.
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { relanceApresPassage } from "./_carnet_salons.js";
import { texte } from "./_carnet.js";

export const CRENEAUX = [
  { n: 1, libelle: "9h – 12h" },
  { n: 2, libelle: "13h – 16h" },
  { n: 3, libelle: "16h – 19h" },
];

export const STATUTS_DEFAUT = [
  { code: "rdv", libelle: "Rendez-vous", couleur: "#ED9B24", ordre: 1 },
  { code: "route", libelle: "Sur la route", couleur: "#2FAE6A", ordre: 2 },
  { code: "appels", libelle: "Appels", couleur: "#4E8BD6", ordre: 3 },
  { code: "depot", libelle: "Dépôt", couleur: "#9B6BD6", ordre: 4 },
  { code: "admin", libelle: "Administratif", couleur: "#8E8A8B", ordre: 5 },
  { code: "equipe", libelle: "Journée d'équipe", couleur: "#D6C24E", ordre: 6 },
  { code: "conge", libelle: "Congé / Repos", couleur: "#C8553D", ordre: 7 },
];

export const OBJETS_RDV = ["presentation", "livraison", "formation", "relance", "encaissement", "autre"];
const RESULTATS = ["vu", "cm", "rl", "no", "fe"];
const MAX_JOURS = 31;

/** Le schéma, appelé par la migration du palier 4 (voir _carnet.js). */
export function schema(db) {
  return [
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_statuts (" +
      "code TEXT PRIMARY KEY, libelle TEXT NOT NULL, couleur TEXT, ordre INTEGER, archive_le TEXT)"
    ),
    ...STATUTS_DEFAUT.map((s) => db.prepare(
      "INSERT OR IGNORE INTO carnet_statuts (code, libelle, couleur, ordre) VALUES (?1, ?2, ?3, ?4)"
    ).bind(s.code, s.libelle, s.couleur, s.ordre)),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_planning (" +
      "membre_id TEXT NOT NULL, jour TEXT NOT NULL, creneau INTEGER NOT NULL, statut TEXT NOT NULL, " +
      "maj_par TEXT, maj_le TEXT, PRIMARY KEY (membre_id, jour, creneau))"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_planning_jour ON carnet_planning (jour)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_rdv (" +
      "id TEXT PRIMARY KEY, membre_id TEXT NOT NULL, salon_id TEXT, salon_libre TEXT, " +
      "jour TEXT NOT NULL, debut TEXT NOT NULL, fin TEXT, objet TEXT, note TEXT, resultat TEXT, " +
      "cree_par TEXT, cree_le TEXT, maj_le TEXT, archive_le TEXT)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_rdv_jour ON carnet_rdv (jour)"),
  ];
}

/* --- les dates ------------------------------------------------------- */

export function dateValide(j) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(j || ""))) return false;
  const d = new Date(j + "T12:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === j;
}
export function heureValide(h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || "")); }

/** n jours à partir de `jour`, en dates. Midi UTC : aucun changement d'heure n'y tombe. */
export function joursDe(jour, n) {
  const base = Date.parse(jour + "T12:00:00Z");
  return Array.from({ length: n }, (_, i) => new Date(base + i * 864e5).toISOString().slice(0, 10));
}
function ecart(du, au) {
  return Math.round((Date.parse(au + "T12:00:00Z") - Date.parse(du + "T12:00:00Z")) / 864e5);
}

/* --- lecture ---------------------------------------------------------- */

export async function lire(db, du, au) {
  if (!dateValide(du) || !dateValide(au)) return { erreur: "Dates invalides.", statut: 400 };
  const n = ecart(du, au);
  if (n < 0 || n >= MAX_JOURS) return { erreur: "Trente et un jours au plus.", statut: 400 };
  const [statuts, cases, rdv] = await Promise.all([
    db.prepare("SELECT code, libelle, couleur, ordre FROM carnet_statuts WHERE archive_le IS NULL ORDER BY ordre").all(),
    db.prepare(
      "SELECT membre_id, jour, creneau, statut, maj_par, maj_le FROM carnet_planning WHERE jour BETWEEN ?1 AND ?2"
    ).bind(du, au).all(),
    db.prepare(
      "SELECT r.id, r.membre_id, r.salon_id, r.salon_libre, r.jour, r.debut, r.fin, r.objet, r.note, " +
      "r.resultat, r.cree_par, s.nom AS salon_nom, s.adresse AS salon_adresse, s.cp AS salon_cp, " +
      "s.ville AS salon_ville, s.tel AS salon_tel " +
      "FROM carnet_rdv r LEFT JOIN carnet_salons s ON s.id = r.salon_id " +
      "WHERE r.jour BETWEEN ?1 AND ?2 AND r.archive_le IS NULL ORDER BY r.jour, r.debut"
    ).bind(du, au).all(),
  ]);
  return {
    du, au, creneaux: CRENEAUX,
    statuts: (statuts && statuts.results) || [],
    cases: (cases && cases.results) || [],
    rdv: (rdv && rdv.results) || [],
  };
}

/* --- écriture --------------------------------------------------------- */

/** Pour qui écrit-on ? Soi-même, ou n'importe qui si on est de la direction. */
function cible(corps, membre, direction) {
  const pour = corps.membre_id ? String(corps.membre_id) : membre.id;
  if (pour !== membre.id && !direction) return null;
  return pour;
}

async function statutConnu(db, code) {
  return !!(await db.prepare("SELECT 1 AS x FROM carnet_statuts WHERE code = ?1 AND archive_le IS NULL").bind(code).first());
}

/** Poser (ou vider, avec statut « ») une case du planning. */
export async function poser(db, corps, membre, direction) {
  const pour = cible(corps, membre, direction);
  if (!pour) return { erreur: "Ce planning n'est pas le tien.", statut: 403 };
  const jour = String(corps.jour || "");
  const creneau = Number(corps.creneau);
  const statut = String(corps.statut || "");
  if (!dateValide(jour)) return { erreur: "Jour invalide.", statut: 400 };
  if (!CRENEAUX.some((c) => c.n === creneau)) return { erreur: "Créneau invalide.", statut: 400 };
  if (statut && !(await statutConnu(db, statut))) return { erreur: "Statut inconnu.", statut: 400 };
  const avant = await db.prepare(
    "SELECT statut FROM carnet_planning WHERE membre_id = ?1 AND jour = ?2 AND creneau = ?3"
  ).bind(pour, jour, creneau).first();
  const maintenant = new Date().toISOString();
  const ecrire = statut
    ? db.prepare(
        "INSERT INTO carnet_planning (membre_id, jour, creneau, statut, maj_par, maj_le) VALUES (?1, ?2, ?3, ?4, ?5, ?6) " +
        "ON CONFLICT(membre_id, jour, creneau) DO UPDATE SET statut = excluded.statut, " +
        "maj_par = excluded.maj_par, maj_le = excluded.maj_le"
      ).bind(pour, jour, creneau, statut, membre.id, maintenant)
    : db.prepare("DELETE FROM carnet_planning WHERE membre_id = ?1 AND jour = ?2 AND creneau = ?3").bind(pour, jour, creneau);
  await db.batch([
    ecrire,
    noter(db, membre.id, "planning", pour + "/" + jour + "/" + creneau, statut ? "statut" : "vider",
      avant ? { statut: avant.statut } : null, statut ? { statut } : null),
  ]);
  return { ok: true };
}

/**
 * Recopier une semaine sur une autre : seules les cases VIDES de la
 * semaine cible sont remplies. Un congé déjà posé n'est jamais écrasé
 * par la semaine type.
 */
export async function recopier(db, corps, membre, direction) {
  const pour = cible(corps, membre, direction);
  if (!pour) return { erreur: "Ce planning n'est pas le tien.", statut: 403 };
  const du = String(corps.du || ""), vers = String(corps.vers || "");
  if (!dateValide(du) || !dateValide(vers)) return { erreur: "Dates invalides.", statut: 400 };
  const source = joursDe(du, 7), cibleJours = joursDe(vers, 7);
  const [src, deja] = await Promise.all([
    db.prepare("SELECT jour, creneau, statut FROM carnet_planning WHERE membre_id = ?1 AND jour BETWEEN ?2 AND ?3")
      .bind(pour, source[0], source[6]).all(),
    db.prepare("SELECT jour, creneau FROM carnet_planning WHERE membre_id = ?1 AND jour BETWEEN ?2 AND ?3")
      .bind(pour, cibleJours[0], cibleJours[6]).all(),
  ]);
  const occupe = new Set(((deja && deja.results) || []).map((l) => l.jour + "/" + l.creneau));
  const maintenant = new Date().toISOString();
  const lot = [];
  for (const l of (src && src.results) || []) {
    const jour = cibleJours[source.indexOf(l.jour)];
    if (!jour || occupe.has(jour + "/" + l.creneau)) continue;
    lot.push(db.prepare(
      "INSERT INTO carnet_planning (membre_id, jour, creneau, statut, maj_par, maj_le) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
    ).bind(pour, jour, l.creneau, l.statut, membre.id, maintenant));
  }
  if (lot.length) {
    lot.push(noter(db, membre.id, "planning", pour + "/" + vers, "recopier", { du }, { vers, cases: lot.length }));
    await db.batch(lot);
  }
  return { copiees: Math.max(0, lot.length - 1) };
}

function champsRdv(corps) {
  const c = {};
  if ("salon_id" in corps) c.salon_id = corps.salon_id ? texte(corps.salon_id, 80) : null;
  if ("salon_libre" in corps) c.salon_libre = texte(corps.salon_libre, 200) || null;
  if ("jour" in corps) c.jour = String(corps.jour || "");
  if ("debut" in corps) c.debut = String(corps.debut || "");
  if ("fin" in corps) c.fin = corps.fin ? String(corps.fin) : null;
  if ("objet" in corps) c.objet = OBJETS_RDV.indexOf(String(corps.objet)) >= 0 ? String(corps.objet) : "autre";
  if ("note" in corps) c.note = texte(corps.note, 2000);
  return c;
}
function rdvInvalide(r) {
  if (!dateValide(r.jour)) return "Jour invalide.";
  if (!heureValide(r.debut)) return "Heure de début invalide.";
  if (r.fin && (!heureValide(r.fin) || r.fin <= r.debut)) return "Heure de fin invalide.";
  if (!r.salon_id && !r.salon_libre) return "Quel salon ?";
  return "";
}

export async function ajouterRdv(db, corps, membre, direction) {
  const pour = cible(corps, membre, direction);
  if (!pour) return { erreur: "Ce planning n'est pas le tien.", statut: 403 };
  const r = { salon_id: null, salon_libre: null, fin: null, objet: "autre", note: "", ...champsRdv(corps) };
  const faute = rdvInvalide(r);
  if (faute) return { erreur: faute, statut: 400 };
  const id = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare(
      "INSERT INTO carnet_rdv (id, membre_id, salon_id, salon_libre, jour, debut, fin, objet, note, cree_par, cree_le, maj_le) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)"
    ).bind(id, pour, r.salon_id, r.salon_libre, r.jour, r.debut, r.fin, r.objet, r.note, membre.id, maintenant),
    noter(db, membre.id, "rdv", id, "ajout", null, { membre_id: pour, ...r }),
  ]);
  return { id };
}

async function rdvAccessible(db, id, membre, direction) {
  const r = await db.prepare("SELECT * FROM carnet_rdv WHERE id = ?1").bind(String(id || "")).first();
  if (!r) return { erreur: "Rendez-vous inconnu.", statut: 404 };
  if (r.membre_id !== membre.id && !direction) return { erreur: "Ce rendez-vous n'est pas le tien.", statut: 403 };
  return { r };
}

export async function modifierRdv(db, corps, membre, direction) {
  const { r: avant, erreur, statut } = await rdvAccessible(db, corps.id, membre, direction);
  if (erreur) return { erreur, statut };
  const c = champsRdv(corps);
  const apres = { ...avant, ...c };
  const faute = rdvInvalide(apres);
  if (faute) return { erreur: faute, statut: 400 };
  const cles = Object.keys(c);
  if (!cles.length) return { ok: true };
  await db.batch([
    db.prepare("UPDATE carnet_rdv SET " + cles.map((k, i) => k + " = ?" + (i + 2)).join(", ") +
      ", maj_le = ?" + (cles.length + 2) + " WHERE id = ?1")
      .bind(avant.id, ...cles.map((k) => c[k]), new Date().toISOString()),
    noter(db, membre.id, "rdv", avant.id, "modif",
      Object.fromEntries(cles.map((k) => [k, avant[k]])), c),
  ]);
  return { ok: true };
}

export async function resultatRdv(db, corps, membre, direction) {
  const { r, erreur, statut } = await rdvAccessible(db, corps.id, membre, direction);
  if (erreur) return { erreur, statut };
  const resultat = String(corps.resultat || "");
  if (RESULTATS.indexOf(resultat) < 0) return { erreur: "Résultat inconnu.", statut: 400 };
  const note = texte(corps.note, 2000);
  /* Sans date choisie, une visite « vu » ou « à relancer » se rappelle 48 h après. */
  const relance = relanceApresPassage(resultat, dateValide(corps.relance) ? corps.relance : "", "", corps.jour || r.jour);
  const maintenant = new Date().toISOString();
  const lot = [
    db.prepare("UPDATE carnet_rdv SET resultat = ?2, note = CASE WHEN ?3 = '' THEN note ELSE ?3 END, maj_le = ?4 WHERE id = ?1")
      .bind(r.id, resultat, note, maintenant),
    noter(db, membre.id, "rdv", r.id, "resultat", { resultat: r.resultat }, { resultat, note }),
  ];
  if (r.salon_id) {
    lot.push(
      db.prepare(
        "INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES (?1, ?2, ?3, ?4, ?5, ?6) " +
        "ON CONFLICT(salon) DO UPDATE SET statut = excluded.statut, note = excluded.note, " +
        "relance = excluded.relance, par = excluded.par, le = excluded.le"
      ).bind(r.salon_id, resultat, note, relance, membre.id, maintenant),
      noter(db, membre.id, "salon", r.salon_id, "visite", null, { statut: resultat, note, relance, rdv: r.id },
        { statut: resultat, note, le: maintenant }),
    );
  }
  await db.batch(lot);
  return { ok: true };
}

export async function archiverRdv(db, corps, membre, direction) {
  const { r, erreur, statut } = await rdvAccessible(db, corps.id, membre, direction);
  if (erreur) return { erreur, statut };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_rdv SET archive_le = ?2, maj_le = ?2 WHERE id = ?1").bind(r.id, maintenant),
    noter(db, membre.id, "rdv", r.id, "archiver", null, { archive_le: maintenant }),
  ]);
  return { ok: true };
}
