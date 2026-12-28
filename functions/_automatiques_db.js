/* ==========================================================================
   COMMANDE AUTOMATIQUE — le stockage (D1).

   Deux tables :
   - automatiques : une ligne par compte (UNIQUE), ce qu'il reçoit chaque
     mois, quel jour, sur quel mandat Mollie, et où il en est ;
   - automatiques_passages : UNE ligne par abonnement et par mois
     (UNIQUE automatique_id + date_prevue). C'est le garde-fou du double
     passage : le moteur peut être réveillé deux fois le même jour (le
     Worker du matin, puis /api/moi en filet), la commande du mois ne peut
     être prise qu'une fois — voir prendrePassage().

   Statuts d'un abonnement : attente_mandat (premier paiement pas encore
   payé), active, pause, arretee.
   Étapes d'un passage : prevenu (mail J−3), en_cours (J pris), commandee,
   lien_envoye (au-delà du plafond SEPA), payee, echouee, sautee.
   ========================================================================== */

const pretes = new WeakSet();

export async function preparer(db) {
  if (!db || pretes.has(db)) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS automatiques (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "compte_id INTEGER NOT NULL UNIQUE, " +
      "selection TEXT NOT NULL, " +
      "jour INTEGER NOT NULL, " +
      "mode TEXT NOT NULL DEFAULT 'livraison', " +
      "livraison TEXT, " +
      "statut TEXT NOT NULL DEFAULT 'attente_mandat', " +
      "mollie_customer_id TEXT, " +
      "mollie_mandate_id TEXT, " +
      "mandat_type TEXT, " +
      "premier_paiement_id TEXT, " +
      "prochaine TEXT, " +
      "echecs INTEGER NOT NULL DEFAULT 0, " +
      "cree_le TEXT NOT NULL, " +
      "maj_le TEXT NOT NULL)"
  );
  await db.exec(
    "CREATE TABLE IF NOT EXISTS automatiques_passages (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "automatique_id INTEGER NOT NULL, " +
      "date_prevue TEXT NOT NULL, " +
      "etape TEXT NOT NULL, " +
      "odoo_nom TEXT, " +
      "mollie_id TEXT, " +
      "montant TEXT, " +
      "note TEXT, " +
      "cree_le TEXT NOT NULL, " +
      "UNIQUE (automatique_id, date_prevue))"
  );
  // Le paiement d'un mois sait de quel abonnement il vient : la notification
  // Mollie en a besoin pour mettre en pause sur un refus.
  try { await db.exec("ALTER TABLE paiements ADD COLUMN automatique_id INTEGER"); }
  catch (e) { /* colonne déjà présente, ou table pas encore créée */ }
  pretes.add(db);
}

const maintenantIso = () => new Date().toISOString();

export async function lireParCompte(db, compteId) {
  await preparer(db);
  return db.prepare("SELECT * FROM automatiques WHERE compte_id = ?").bind(compteId).first();
}

export async function lireParId(db, id) {
  await preparer(db);
  return db.prepare("SELECT * FROM automatiques WHERE id = ?").bind(id).first();
}

export async function lireParPremierPaiement(db, mollieId) {
  await preparer(db);
  return db.prepare("SELECT * FROM automatiques WHERE premier_paiement_id = ?").bind(mollieId).first();
}

/* Un compte n'a qu'un abonnement. Une ligne en attente (premier paiement
   abandonné) ou arrêtée est remplacée ; une ligne active ou en pause est
   protégée : on ne l'écrase pas par un second paiement. */
export async function creerEnAttente(db, a) {
  await preparer(db);
  const exist = await lireParCompte(db, a.compte_id);
  if (exist && (exist.statut === "active" || exist.statut === "pause")) throw new Error("deja_actif");
  if (exist) await db.prepare("DELETE FROM automatiques WHERE id = ?").bind(exist.id).run();
  const t = maintenantIso();
  await db.prepare(
    "INSERT INTO automatiques (compte_id, selection, jour, mode, livraison, statut, " +
    "mollie_customer_id, premier_paiement_id, cree_le, maj_le) " +
    "VALUES (?, ?, ?, ?, ?, 'attente_mandat', ?, ?, ?, ?)"
  ).bind(
    a.compte_id, JSON.stringify(a.selection || {}), a.jour, a.mode || "livraison",
    a.livraison ? JSON.stringify(a.livraison) : null,
    a.mollie_customer_id || null, a.premier_paiement_id || null, t, t
  ).run();
  return (await lireParCompte(db, a.compte_id)).id;
}

export async function activer(db, id, { mandate_id, mandat_type, prochaine }) {
  await changer(db, id, {
    statut: "active", mollie_mandate_id: mandate_id, mandat_type, prochaine, echecs: 0,
  });
}

const CHAMPS = new Set(["selection", "jour", "mode", "livraison", "statut", "mollie_customer_id",
  "mollie_mandate_id", "mandat_type", "prochaine", "echecs"]);

export async function changer(db, id, champs) {
  await preparer(db);
  const cles = Object.keys(champs || {}).filter((k) => CHAMPS.has(k));
  if (!cles.length) return;
  const valeurs = cles.map((k) => {
    const v = champs[k];
    return (k === "selection" || k === "livraison") && v && typeof v === "object" ? JSON.stringify(v) : v;
  });
  await db.prepare(
    "UPDATE automatiques SET " + cles.map((k) => k + " = ?").join(", ") + ", maj_le = ? WHERE id = ?"
  ).bind(...valeurs, maintenantIso(), id).run();
}

export async function dues(db, date) {
  await preparer(db);
  const r = await db.prepare(
    "SELECT * FROM automatiques WHERE statut = 'active' AND prochaine = ? ORDER BY id"
  ).bind(date).all();
  return (r && r.results) || [];
}

export async function toutes(db) {
  await preparer(db);
  const r = await db.prepare("SELECT * FROM automatiques ORDER BY statut, prochaine").all();
  return (r && r.results) || [];
}

/* J−3 : la ligne du mois naît « prevenu ». false si elle existe déjà. */
export async function reserverPassage(db, automatiqueId, datePrevue, etape = "prevenu") {
  await preparer(db);
  const r = await db.prepare(
    "INSERT OR IGNORE INTO automatiques_passages (automatique_id, date_prevue, etape, cree_le) VALUES (?, ?, ?, ?)"
  ).bind(automatiqueId, datePrevue, etape, maintenantIso()).run();
  return !!(r && r.meta && r.meta.changes);
}

/* J : la commande du mois se prend en UNE requête — insertion si le J−3 n'a
   pas eu lieu, passage de « prevenu » à « en_cours » sinon. Deux réveils
   simultanés : SQLite sérialise les écritures, un seul obtient changes = 1. */
export async function prendrePassage(db, automatiqueId, datePrevue) {
  await preparer(db);
  const r = await db.prepare(
    "INSERT INTO automatiques_passages (automatique_id, date_prevue, etape, cree_le) VALUES (?, ?, 'en_cours', ?) " +
    "ON CONFLICT (automatique_id, date_prevue) DO UPDATE SET etape = 'en_cours' " +
    "WHERE automatiques_passages.etape = 'prevenu'"
  ).bind(automatiqueId, datePrevue, maintenantIso()).run();
  return !!(r && r.meta && r.meta.changes);
}

const CHAMPS_PASSAGE = new Set(["etape", "odoo_nom", "mollie_id", "montant", "note"]);

export async function majPassage(db, automatiqueId, datePrevue, champs) {
  await preparer(db);
  const cles = Object.keys(champs || {}).filter((k) => CHAMPS_PASSAGE.has(k));
  if (!cles.length) return;
  await db.prepare(
    "UPDATE automatiques_passages SET " + cles.map((k) => k + " = ?").join(", ") +
    " WHERE automatique_id = ? AND date_prevue = ?"
  ).bind(...cles.map((k) => champs[k]), automatiqueId, datePrevue).run();
}

export async function passages(db, automatiqueId, limite = 12) {
  await preparer(db);
  const r = await db.prepare(
    "SELECT * FROM automatiques_passages WHERE automatique_id = ? ORDER BY date_prevue DESC LIMIT ?"
  ).bind(automatiqueId, limite).all();
  return (r && r.results) || [];
}

/* La vue d'administration (/pro/stats/) : seulement le nom du salon, pas
   ses identifiants de paiement ; la table des comptes n'est lue que pour
   cette colonne. */
export async function listeAdmin(db) {
  await preparer(db);
  const r = await db.prepare(
    "SELECT a.id, a.compte_id, a.jour, a.statut, a.prochaine, a.mandat_type, a.echecs, a.cree_le, c.salon " +
    "FROM automatiques a LEFT JOIN comptes c ON c.id = a.compte_id ORDER BY a.statut, a.prochaine"
  ).all();
  const lignes = (r && r.results) || [];
  for (const l of lignes) {
    const p = await db.prepare(
      "SELECT date_prevue, etape, odoo_nom, montant, note FROM automatiques_passages WHERE automatique_id = ? ORDER BY date_prevue DESC LIMIT 3"
    ).bind(l.id).all();
    l.passages = (p && p.results) || [];
  }
  return lignes;
}
