/* ==========================================================================
   LE PARCOURS D'ACHAT D'UN COMPTE PRO — où chaque salon en est.

   1er décembre 2026, jour de lancement de la pub. Dilhan : « les clients
   ouvrent des paniers grâce à la pub, mais les ventes ne se clôturent
   pas ; est-ce qu'on sait ce qui ne clôture pas ? ». On ne le savait pas.
   Le site comptait des gestes par jour (_mesure.js), sans identifiant, et
   s'arrêtait au catalogue : les pages pro — compte, commande, devis — ne
   comptaient rien. Quarante paniers commencés, trois payés, et rien
   entre les deux.

   Ici, un salon CONNECTÉ à son compte — un client professionnel qui s'est
   inscrit chez nous — a une ligne : l'état de son achat en cours. C'est ce
   qu'un commercial noterait au comptoir : il a pris trois références,
   il est allé jusqu'au paiement, il s'est arrêté là. Aucun visiteur
   anonyme n'y entre, rien ne part chez un tiers.

   Étapes : panier → paiement (lien Mollie ouvert) | devis → payé ;
   abandon (paiement expiré ou annulé) ; bloqué (le site a refusé, avec
   son motif : stock, écart, Odoo, Mollie…).
   ========================================================================== */

const ETAPES = ["panier", "paiement", "devis", "paye", "abandon", "bloque"];
const FINIES = ["paye", "devis"];

const pretes = new WeakSet();
async function table(db) {
  if (pretes.has(db)) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS parcours_pro (" +
    "compte_id INTEGER PRIMARY KEY, debut TEXT, maj TEXT, etape TEXT, motif TEXT, " +
    "lignes INTEGER, pieces INTEGER, montant REAL, total REAL, vues INTEGER DEFAULT 0)"
  );
  pretes.add(db);
}

/**
 * Note où en est le compte. Ne lève jamais : le parcours est un relevé,
 * pas une condition de vente.
 */
export async function noterParcours(db, compteId, etape, d = {}) {
  try {
    const id = Number(compteId);
    if (!db || !id || id <= 0 || !ETAPES.includes(etape)) return;
    await table(db);
    const maintenant = new Date().toISOString();
    const avant = await db.prepare("SELECT etape, debut, vues FROM parcours_pro WHERE compte_id = ?1").bind(id).first();
    /* Un achat terminé (payé, devis envoyé) : le panier suivant est un
     * nouveau parcours. */
    const neuf = !avant || (etape === "panier" && FINIES.includes(avant.etape));
    /* L'expiration d'un ANCIEN lien de paiement peut arriver après le
     * paiement du nouveau (R-Factory, 1/12 : payé 18 h 48, ancien lien
     * expiré annoncé 18 h 54). Un achat payé ne redevient jamais « abandon » :
     * seul un nouveau panier rouvre le parcours. */
    if (avant && avant.etape === "paye" && etape === "abandon") return;
    const num = (x) => (x === undefined || x === null || x === "" || !Number.isFinite(Number(x))) ? null : Number(x);
    if (neuf) {
      await db.prepare(
        "INSERT INTO parcours_pro (compte_id, debut, maj, etape, motif, lignes, pieces, montant, total, vues) " +
        "VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) " +
        "ON CONFLICT(compte_id) DO UPDATE SET debut = ?2, maj = ?2, etape = ?3, motif = ?4, lignes = ?5, " +
        "pieces = ?6, montant = ?7, total = ?8, vues = ?9"
      ).bind(id, maintenant, etape, d.motif ? String(d.motif).slice(0, 80) : null,
             num(d.lignes), num(d.pieces), num(d.montant), num(d.total), etape === "panier" ? 1 : 0).run();
      return;
    }
    await db.prepare(
      "UPDATE parcours_pro SET maj = ?2, etape = ?3, motif = ?4, " +
      "lignes = COALESCE(?5, lignes), pieces = COALESCE(?6, pieces), montant = COALESCE(?7, montant), " +
      "total = COALESCE(?8, total), vues = vues + ?9 WHERE compte_id = ?1"
    ).bind(id, maintenant, etape, d.motif ? String(d.motif).slice(0, 80) : null,
           num(d.lignes), num(d.pieces), num(d.montant), num(d.total), etape === "panier" ? 1 : 0).run();
  } catch (e) { /* un relevé perdu */ }
}

/** Les achats commencés et pas conclus : de quoi relancer. */
export async function parcoursOuverts(db, depuis) {
  await table(db);
  const r = await db.prepare(
    "SELECT * FROM parcours_pro WHERE etape IN ('panier', 'paiement', 'abandon', 'bloque') " +
    (depuis ? "AND maj >= ?1 " : "") + "ORDER BY maj DESC LIMIT 500"
  ).bind(...(depuis ? [depuis] : [])).all();
  return (r && r.results) || [];
}
