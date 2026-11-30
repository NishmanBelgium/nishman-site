/* ==========================================================================
   LE JOURNAL DU CARNET — qui a fait quoi, quand, et sur quoi.

   Dilhan l'a demandé en ces termes le 30 novembre 2026 : « que chaque
   session puisse retracer les actions de chacun ». Une ligne par geste,
   jamais modifiée, jamais effacée. Une correction ajoute une ligne ; elle
   n'en réécrit pas une.

   Chaque ligne dit :
     par       l'identifiant du membre (jamais son code)
     objet     salon | planning | rdv | membre
     objet_id  ce qui a été touché
     action    visite, ajout, modif, statut, couper, …
     avant     l'état d'avant, en JSON, quand il y en avait un
     apres     l'état d'après, en JSON

   Les colonnes salon, statut et note restent remplies pour les passages
   chez les salons : ce sont celles du premier carnet, et l'historique d'une
   fiche salon les lit encore.
   ========================================================================== */

function enJson(v) {
  if (v == null) return null;
  try { return JSON.stringify(v); } catch (e) { return null; }
}

/**
 * La requête préparée qui ajoute une ligne au journal — à placer dans le
 * même lot (db.batch) que l'écriture qu'elle raconte, pour que l'une
 * n'existe jamais sans l'autre.
 */
export function noter(db, par, objet, objetId, action, avant, apres, extra = {}) {
  return db.prepare(
    "INSERT INTO carnet_journal (salon, statut, note, par, le, objet, objet_id, action, avant, apres) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"
  ).bind(
    objet === "salon" ? String(objetId) : "",
    extra.statut == null ? null : String(extra.statut),
    extra.note == null ? null : String(extra.note),
    par, extra.le || new Date().toISOString(),
    objet, objetId == null ? null : String(objetId), action,
    enJson(avant), enJson(apres)
  );
}

const LIMITE_DEFAUT = 100;
const LIMITE_MAX = 500;

/**
 * Lire le journal, du plus récent au plus ancien.
 * filtres : { depuis (ISO), membre (id), objet, objetId, limite }
 */
export async function lire(db, filtres = {}) {
  const cond = [];
  const vals = [];
  const ajouter = (sql, v) => { vals.push(v); cond.push(sql.replace("?", "?" + vals.length)); };
  if (filtres.depuis) ajouter("j.le >= ?", String(filtres.depuis));
  if (filtres.membre) ajouter("j.par = ?", String(filtres.membre));
  if (filtres.objet) ajouter("j.objet = ?", String(filtres.objet));
  if (filtres.objetId) ajouter("j.objet_id = ?", String(filtres.objetId));
  if (!filtres.voirAcces) cond.push("(j.objet IS NULL OR j.objet <> 'membre')");
  let limite = Number(filtres.limite) || LIMITE_DEFAUT;
  limite = Math.max(1, Math.min(LIMITE_MAX, Math.floor(limite)));
  const r = await db.prepare(
    /* Le nom du salon est joint pour que le fil se lise sans deviner un
     * identifiant ; la table des salons peut ne pas exister encore pendant
     * la toute première migration, d'où la jointure externe. */
    "SELECT j.id, j.par, j.le, j.objet, j.objet_id, j.action, j.statut, j.note, j.avant, j.apres, " +
    "s.nom AS salon_nom FROM carnet_journal j " +
    "LEFT JOIN carnet_salons s ON j.objet = 'salon' AND s.id = j.objet_id" +
    (cond.length ? " WHERE " + cond.join(" AND ") : "") +
    " ORDER BY j.le DESC, j.id DESC LIMIT " + limite
  ).bind(...vals).all();
  return ((r && r.results) || []).map((l) => ({
    ...l,
    avant: l.avant ? JSON.parse(l.avant) : null,
    apres: l.apres ? JSON.parse(l.apres) : null,
  }));
}
