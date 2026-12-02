/* ==========================================================================
   LA FILE D'IMPRESSION — ce que l'imprimante du bureau doit sortir.

   Décidé le 2 décembre 2026 : impression automatique GRATUITE. Pas de
   service payant (PrintNode) : le PC dédié du bureau garde ouverte la page
   /impression/ dans Chrome lancé avec --kiosk-printing. Cette page demande
   au site, toutes les 20 secondes, s'il y a un travail ; s'il y en a un,
   elle l'imprime sur l'imprimante par défaut du PC (la Ricoh), sans fenêtre.

   Un travail = une expédition : le bon de préparation (A4) puis les
   étiquettes (A6, quatre par feuille A4). Il naît quand le site crée des
   étiquettes — paiement Mollie ou validation d'un bon Odoo.

   Un travail n'est imprimé qu'une fois : la page le « prend » d'abord, et
   seule celle qui l'a pris l'imprime. Deux fenêtres ouvertes par erreur ne
   doublent donc rien. Un travail pris mais jamais confirmé (PC éteint au
   milieu) redevient disponible après 10 minutes.

   La page signale aussi qu'elle est vivante (`veille`) : si elle se tait,
   c'est que personne n'imprime, et la vigie peut le dire.
   ========================================================================== */

let pret = false;

async function preparer(db) {
  if (pret || !db) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS impressions (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "cree TEXT NOT NULL, " +
      "ref TEXT, " +                 // S00492 WH/OUT/00339
      "commande_id INTEGER, " +      // sale.order, quand on n'a pas le bon
      "bon_id INTEGER, " +           // stock.picking
      "envoi_id TEXT, " +            // envoi SendCloud (v3)
      "origine TEXT, " +             // mollie | bon | manuel
      "statut TEXT NOT NULL DEFAULT 'a_imprimer', " + // a_imprimer | pris | imprime | erreur
      "pris_le TEXT, " +
      "imprime_le TEXT, " +
      "erreur TEXT)"),
    db.prepare("CREATE TABLE IF NOT EXISTS impressions_veille (" +
      "poste TEXT PRIMARY KEY, vu_le TEXT NOT NULL, info TEXT)"),
  ]);
  // Colonne ajoutée le 02/12 : un échec passager (1101 Cloudflare vu sur la
  // première vraie commande) est retenté deux fois avant de rester en erreur.
  try { await db.prepare("ALTER TABLE impressions ADD COLUMN tentatives INTEGER NOT NULL DEFAULT 0").run(); }
  catch (e) { /* déjà là */ }
  pret = true;
}

const maintenant = () => new Date().toISOString();

export async function ajouterImpression(db, { ref, commandeId, bonId, envoiId, origine }) {
  if (!db) return null;
  await preparer(db);
  const r = await db.prepare(
    "INSERT INTO impressions (cree, ref, commande_id, bon_id, envoi_id, origine) VALUES (?,?,?,?,?,?)")
    .bind(maintenant(), String(ref || "").slice(0, 80), commandeId || null, bonId || null,
      envoiId ? String(envoiId) : null, String(origine || "").slice(0, 20)).run();
  return r && r.meta ? r.meta.last_row_id : null;
}

export async function listerImpressions(db, poste) {
  await preparer(db);
  if (poste) {
    await db.prepare("INSERT INTO impressions_veille (poste, vu_le) VALUES (?, ?) " +
      "ON CONFLICT(poste) DO UPDATE SET vu_le = excluded.vu_le").bind(String(poste).slice(0, 40), maintenant()).run();
  }
  // Un travail pris il y a plus de 10 minutes sans confirmation est rendu.
  const limite = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await db.prepare("UPDATE impressions SET statut = 'a_imprimer' WHERE statut = 'pris' AND pris_le < ?").bind(limite).run();
  const a = await db.prepare("SELECT id, cree, ref, origine FROM impressions WHERE statut = 'a_imprimer' ORDER BY id LIMIT 20").all();
  const h = await db.prepare("SELECT id, cree, ref, origine, statut, imprime_le, erreur FROM impressions ORDER BY id DESC LIMIT 15").all();
  return { attente: a.results || [], historique: h.results || [] };
}

/** Prend un travail. Vrai seulement pour la page qui l'a obtenu. */
export async function prendreImpression(db, id) {
  await preparer(db);
  const r = await db.prepare("UPDATE impressions SET statut = 'pris', pris_le = ? WHERE id = ? AND statut = 'a_imprimer'")
    .bind(maintenant(), Number(id)).run();
  return !!(r && r.meta && r.meta.changes === 1);
}

export async function lireImpression(db, id) {
  await preparer(db);
  return await db.prepare("SELECT * FROM impressions WHERE id = ?").bind(Number(id)).first();
}

export async function finirImpression(db, id, ok, erreur) {
  await preparer(db);
  if (ok) {
    await db.prepare("UPDATE impressions SET statut = 'imprime', imprime_le = ?, erreur = NULL WHERE id = ?")
      .bind(maintenant(), Number(id)).run();
    return;
  }
  await db.prepare("UPDATE impressions SET tentatives = tentatives + 1, imprime_le = ?, erreur = ?, " +
    "statut = CASE WHEN tentatives + 1 < 3 THEN 'a_imprimer' ELSE 'erreur' END WHERE id = ?")
    .bind(maintenant(), String(erreur || "").slice(0, 300), Number(id)).run();
}

/** Remet un travail dans la file (bouton « Réimprimer »). */
export async function relancerImpression(db, id) {
  await preparer(db);
  await db.prepare("UPDATE impressions SET statut = 'a_imprimer', erreur = NULL, tentatives = 0 WHERE id = ?").bind(Number(id)).run();
}

export async function derniereVeille(db) {
  await preparer(db);
  return (await db.prepare("SELECT poste, vu_le FROM impressions_veille ORDER BY vu_le DESC LIMIT 1").first()) || null;
}
