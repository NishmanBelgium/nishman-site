/* ==========================================================================
   LES AVIS DU CARNET — ce qui attend un membre à sa prochaine ouverture.

   Un salon ajouté dans une région prévient les commerciaux de cette
   région ; un salon qu'on vous confie vous prévient vous. L'avis apparaît
   en tête de l'écran « Aujourd'hui » et reste jusqu'à ce qu'on l'ait vu.

   Pas encore de notification sur le téléphone fermé : il faudrait les
   notifications web, qu'on posera si l'équipe en a besoin.
   ========================================================================== */

export function schema(db) {
  return [
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_notifs (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, membre_id TEXT NOT NULL, type TEXT NOT NULL, " +
      "salon_id TEXT, par TEXT, texte TEXT, cree_le TEXT NOT NULL, lu_le TEXT)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_notifs_membre ON carnet_notifs (membre_id, lu_le)"),
  ];
}

/** Une instruction à glisser dans un batch. */
export function prevenir(db, membreId, type, salonId, par, texte) {
  return db.prepare(
    "INSERT INTO carnet_notifs (membre_id, type, salon_id, par, texte, cree_le) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
  ).bind(membreId, type, salonId || null, par || null, texte || null, new Date().toISOString());
}

/** Les avis d'un membre : les non lus d'abord, puis les 20 derniers lus. */
export async function lire(db, membreId) {
  const r = await db.prepare(
    "SELECT n.id, n.type, n.salon_id, n.par, n.texte, n.cree_le, n.lu_le, " +
    "s.nom AS salon_nom, s.ville AS salon_ville, s.cp AS salon_cp " +
    "FROM carnet_notifs n LEFT JOIN carnet_salons s ON s.id = n.salon_id " +
    "WHERE n.membre_id = ?1 ORDER BY (n.lu_le IS NULL) DESC, n.cree_le DESC LIMIT 40"
  ).bind(membreId).all();
  return (r && r.results) || [];
}

export async function nonLus(db, membreId) {
  const r = await db.prepare(
    "SELECT COUNT(*) AS n FROM carnet_notifs WHERE membre_id = ?1 AND lu_le IS NULL"
  ).bind(membreId).first();
  return r ? Number(r.n) : 0;
}

/** Marque lus les avis donnés (ou tous) — d'un membre seulement. */
export async function marquerLus(db, membreId, ids) {
  const maintenant = new Date().toISOString();
  if (Array.isArray(ids) && ids.length) {
    const propres = ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
    if (!propres.length) return { ok: true };
    await db.prepare(
      "UPDATE carnet_notifs SET lu_le = ?1 WHERE membre_id = ?2 AND lu_le IS NULL AND id IN (" +
      propres.map((_, i) => "?" + (i + 3)).join(", ") + ")"
    ).bind(maintenant, membreId, ...propres).run();
  } else {
    await db.prepare("UPDATE carnet_notifs SET lu_le = ?1 WHERE membre_id = ?2 AND lu_le IS NULL")
      .bind(maintenant, membreId).run();
  }
  return { ok: true };
}
