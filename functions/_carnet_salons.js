/* ==========================================================================
   LES SALONS DU CARNET — une seule table, une ligne par salon.

   Avant le 30 novembre 2026, un salon vivait à deux endroits : figé dans
   le JSON d'un secteur (les journées de tournée préparées à la main), ou
   dans la table des ajouts du terrain. Impossible d'y attacher autre chose
   qu'une note, et impossible de l'enrichir sans réécrire tout un secteur.

   Désormais tout salon a sa ligne ici, que Claude complète au fil des
   semaines (téléphone, horaires, client Odoo, nouvelles entreprises des
   registres). Chaque information garde sa source et sa date dans la
   colonne `sources`, pour qu'on sache toujours d'où vient un numéro.

   Les journées des secteurs restent le catalogue des tournées : elles
   désignent des salons, elles n'en sont plus la seule copie.

   AUCUN NOM DE SALON NE FIGURE DANS CE FICHIER : le dépôt est public,
   les données vivent dans la base.
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { texte } from "./_carnet.js";

export const STATUTS_SALON = ["client", "prospect", "ne_plus", "ferme"];

/** Le schéma, appelé par la migration du palier 3 (voir _carnet.js). */
export function schema(db) {
  return [
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_salons (" +
      "id TEXT PRIMARY KEY, nom TEXT NOT NULL, adresse TEXT, cp TEXT, ville TEXT, pays TEXT, " +
      "tel TEXT, email TEXT, site TEXT, instagram TEXT, lat REAL, lng REAL, type TEXT, " +
      "statut TEXT NOT NULL DEFAULT 'prospect', odoo_id INTEGER, bce TEXT, google_id TEXT, " +
      "secteur TEXT, sources TEXT, ca12 REAL, avis INTEGER, " +
      "cree_par TEXT, cree_le TEXT, maj TEXT, archive_le TEXT)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_secteur ON carnet_salons (secteur)"),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_cp ON carnet_salons (cp)"),
  ];
}

/**
 * Recopie les arrêts des secteurs et les ajouts du terrain. Peut tourner
 * autant de fois qu'on veut : un salon déjà présent n'est pas touché.
 * Un salon présent dans deux journées n'est copié qu'une fois (le premier
 * secteur rencontré l'emporte, par ordre alphabétique).
 */
export function migrer(db) {
  return [
    db.prepare(
      "INSERT OR IGNORE INTO carnet_salons " +
      "(id, nom, adresse, cp, ville, pays, tel, statut, secteur, ca12, avis, sources, cree_le, maj) " +
      "SELECT json_extract(s.value, '$.i'), json_extract(s.value, '$.n'), json_extract(s.value, '$.a'), " +
      "json_extract(s.value, '$.cp'), json_extract(s.value, '$.v'), " +
      "CASE WHEN length(json_extract(s.value, '$.cp')) = 5 THEN 'FR' ELSE 'BE' END, " +
      "NULLIF(json_extract(s.value, '$.t'), ''), " +
      "CASE WHEN json_extract(s.value, '$.c') = 1 THEN 'client' ELSE 'prospect' END, " +
      "c.secteur, json_extract(s.value, '$.ca'), json_extract(s.value, '$.av'), " +
      "json_object('catalogue', json_object('le', c.maj, 'secteur', c.secteur, 'r', json_extract(s.value, '$.r'))), " +
      "c.maj, c.maj " +
      "FROM (SELECT * FROM carnet_catalogue ORDER BY secteur) c, json_each(c.donnees) j, json_each(j.value, '$.s') s " +
      "WHERE json_extract(s.value, '$.i') IS NOT NULL"
    ),
    db.prepare(
      "INSERT OR IGNORE INTO carnet_salons " +
      "(id, nom, adresse, cp, ville, pays, tel, statut, secteur, sources, cree_par, cree_le, maj) " +
      "SELECT id, nom, adresse, cp, ville, CASE WHEN length(cp) = 5 THEN 'FR' ELSE 'BE' END, " +
      "NULLIF(tel, ''), 'prospect', secteur, json_object('terrain', json_object('le', le)), par, le, le " +
      "FROM carnet_ajouts"
    ),
  ];
}

/** Ajout depuis le terrain : nom et adresse suffisent, le reste viendra. */
export async function ajouter(db, corps, par) {
  const nom = texte(corps.nom, 120);
  if (!nom) return { erreur: "Nom manquant.", statut: 400 };
  const id = "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const maintenant = new Date().toISOString();
  const s = {
    nom, adresse: texte(corps.adresse, 160), cp: texte(corps.cp, 12), ville: texte(corps.ville, 80),
    tel: texte(corps.tel, 40), secteur: texte(corps.secteur, 60),
  };
  await db.batch([
    db.prepare(
      "INSERT INTO carnet_salons (id, nom, adresse, cp, ville, pays, tel, statut, secteur, sources, cree_par, cree_le, maj) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'prospect', ?8, ?9, ?10, ?11, ?11)"
    ).bind(id, s.nom, s.adresse, s.cp, s.ville, s.cp.length === 5 ? "FR" : "BE", s.tel || null,
           s.secteur, JSON.stringify({ terrain: { le: maintenant, par } }), par, maintenant),
    noter(db, par, "salon", id, "ajout", null, s),
  ]);
  return { id };
}

/** « Retirer » range le salon : il sort des listes, son histoire reste. */
export async function archiver(db, id, par) {
  const avant = await db.prepare("SELECT id, nom, archive_le FROM carnet_salons WHERE id = ?1").bind(String(id)).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET archive_le = ?2, maj = ?2 WHERE id = ?1").bind(avant.id, maintenant),
    noter(db, par, "salon", avant.id, "archiver", { archive_le: avant.archive_le }, { archive_le: maintenant }),
  ]);
  return { ok: true };
}

/** Les ajouts du terrain encore en place — le format de l'ancienne page. */
export async function ajoutsTerrain(db) {
  const r = await db.prepare(
    "SELECT id, nom, adresse, cp, ville, tel, secteur, cree_par AS par, cree_le AS le " +
    "FROM carnet_salons WHERE cree_par IS NOT NULL AND archive_le IS NULL ORDER BY cree_le"
  ).all();
  return ((r && r.results) || []).map((a) => ({ ...a, tel: a.tel || "" }));
}

const COLONNES_LISTE =
  "id, nom, adresse, cp, ville, pays, tel, statut, secteur, type, ca12, lat, lng";

/**
 * Recherche : q (nom, ville, code postal ou téléphone), statut, secteur.
 * Jamais plus de 200 lignes : la base grossira, l'écran d'un téléphone non.
 */
export async function chercher(db, f = {}) {
  const cond = ["archive_le IS NULL"];
  const vals = [];
  const v = (x) => { vals.push(x); return "?" + vals.length; };
  const q = texte(f.q, 80).toLowerCase();
  if (q) {
    const motif = v("%" + q + "%");
    const chiffres = q.replace(/\D/g, "");
    cond.push("(lower(nom) LIKE " + motif + " OR lower(ville) LIKE " + motif + " OR cp LIKE " + motif +
      (chiffres.length >= 4 ? " OR replace(replace(replace(tel, ' ', ''), '.', ''), '/', '') LIKE " + v("%" + chiffres + "%") : "") + ")");
  }
  if (f.statut && STATUTS_SALON.indexOf(f.statut) >= 0) cond.push("statut = " + v(f.statut));
  if (f.secteur) cond.push("secteur = " + v(texte(f.secteur, 60)));
  const limite = Math.max(1, Math.min(200, Number(f.limite) || 50));
  const r = await db.prepare(
    "SELECT " + COLONNES_LISTE + " FROM carnet_salons WHERE " + cond.join(" AND ") +
    " ORDER BY nom LIMIT " + limite
  ).bind(...vals).all();
  return (r && r.results) || [];
}

/** La fiche d'un salon et son histoire. */
export async function fiche(db, id) {
  const s = await db.prepare("SELECT * FROM carnet_salons WHERE id = ?1").bind(String(id || "")).first();
  if (!s) return null;
  const [h, etat] = await Promise.all([
    db.prepare(
      "SELECT id, par, le, action, statut, note, apres FROM carnet_journal " +
      "WHERE objet = 'salon' AND objet_id = ?1 ORDER BY le DESC, id DESC LIMIT 100"
    ).bind(s.id).all(),
    db.prepare("SELECT statut, note, relance, par, le FROM carnet_visites WHERE salon = ?1").bind(s.id).first(),
  ]);
  return {
    salon: { ...s, sources: s.sources ? JSON.parse(s.sources) : {} },
    visite: etat || null,
    historique: ((h && h.results) || []).map((l) => ({ ...l, apres: l.apres ? JSON.parse(l.apres) : null })),
  };
}
