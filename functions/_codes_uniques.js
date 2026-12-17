/* ==========================================================================
   CODES À USAGE UNIQUE — une remise donnée à UN salon, pour UNE commande.

   Demande de Dilhan, 17 décembre 2026 : Amperentreprise avait passé une très
   grosse première commande sans la remise du mois ; on lui offre −30 % sur
   la suivante, par un code qui ne sert qu'à ce compte et qu'une fois.

   Les règles, dans l'ordre où elles protègent :
     - le code est lié à UN compte : tapé depuis un autre compte, il n'existe
       pas (même réponse qu'un code inconnu — rien n'est révélé) ;
     - il sert UNE fois : la commande qui l'utilise le consomme au moment où
       elle part dans Odoo (payer.js et commander.js). Si le paiement Mollie
       n'aboutit pas, le code reste consommé : on le libère à la main
       (UPDATE codes_uniques SET utilise_le = NULL, commande = NULL) ;
     - il REMPLACE la remise du mois, il ne s'y ajoute pas : −30 %, pas
       −15 % puis −30 % ;
     - il a une date de fin.

   La table se crée d'elle-même au premier appel ; la créer à la main ne
   serait qu'une étape de plus à oublier.
   ========================================================================== */

const TABLE = `CREATE TABLE IF NOT EXISTS codes_uniques (
  code TEXT PRIMARY KEY, compte_id INTEGER NOT NULL, taux REAL NOT NULL,
  expire_le TEXT, cree_le TEXT, cree_par TEXT, note TEXT,
  utilise_le TEXT, commande TEXT)`;

export function normaliser(saisi) {
  return String(saisi || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toUpperCase().replace(/[\s-]/g, "");
}

/** Le code tapé est-il un code unique valable pour CE compte ? → {code, taux} ou null. */
export async function codeUnique(env, compte, saisi) {
  const v = normaliser(saisi);
  if (!v || !compte || !compte.id || !env || !env.DB) return null;
  try {
    await env.DB.prepare(TABLE).run();
    const r = await env.DB.prepare(
      "SELECT code, taux FROM codes_uniques WHERE code = ? AND compte_id = ? " +
      "AND utilise_le IS NULL AND (expire_le IS NULL OR expire_le > ?)"
    ).bind(v, compte.id, new Date().toISOString()).first();
    if (!r) return null;
    const taux = Number(r.taux);
    if (!(taux > 0 && taux < 1)) return null;
    return { code: r.code, taux };
  } catch (e) {
    return null;   // base muette : pas de remise plutôt qu'une remise à l'aveugle
  }
}

/** Consomme le code pour la commande `ref`. Sans effet s'il l'est déjà. */
export async function consommer(env, compte, code, ref) {
  if (!code || !compte || !env || !env.DB) return;
  try {
    await env.DB.prepare(
      "UPDATE codes_uniques SET utilise_le = ?, commande = ? " +
      "WHERE code = ? AND compte_id = ? AND utilise_le IS NULL"
    ).bind(new Date().toISOString(), String(ref || ""), code, compte.id).run();
  } catch (e) { /* journalisé par l'appelant si besoin */ }
}
