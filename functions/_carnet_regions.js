/* ==========================================================================
   LES RÉGIONS DU CARNET — qui couvre quoi.

   Une région est ce que la direction attribue à un commercial (Plus →
   Équipe). Elle se définit par des zones (province ou département) et,
   pour le Hainaut coupé en deux, par des arrondissements. Un salon tombe
   dans une région d'après sa zone et son arrondissement, tirés de son code
   postal : c'est ce qui décide quel commercial est prévenu quand un salon
   est ajouté, et ce qu'il voit sur sa carte.

   Les clés restent celles du catalogue (« S1 Hainaut Ouest »…) parce que les
   fiches des membres et les anciens salons les portent déjà ; l'écran
   n'affiche que le nom de la région.

   Décidé le 1er décembre 2026 (Claude, carte blanche de Dilhan), à revoir
   avec elle : le Luxembourg (pays) et la province de Luxembourg sont
   rattachés à « Liège » ; les départements français hors Nord, Pas-de-Calais,
   Picardie et Île-de-France ne sont dans aucune région et reviennent à la
   direction.
   ========================================================================== */

/** [région, zone, arrondissements (null = toute la zone)] */
const REGLES = [
  ["S1 Hainaut Ouest", "BE · Hainaut", ["Mons", "Soignies", "Ath", "Mouscron", "Tournai"]],
  ["S2 Charleroi & Namur", "BE · Hainaut", ["Charleroi", "Thuin"]],
  ["S2 Charleroi & Namur", "BE · Namur", null],
  ["S3 Liège", "BE · Liège", null],
  ["S3 Liège", "BE · Luxembourg belge", null],
  ["S3 Liège", "LU · Luxembourg", null],
  ["S4 Bruxelles & Brabant", "BE · Bruxelles", null],
  ["S4 Bruxelles & Brabant", "BE · Brabant wallon", null],
  ["S4 Bruxelles & Brabant", "BE · Brabant flamand", null],
  ["S5 Nord & Pas-de-Calais", "FR · Nord (59)", null],
  ["S5 Nord & Pas-de-Calais", "FR · Pas-de-Calais (62)", null],
  ["S7 Flandre", "BE · Anvers", null],
  ["S7 Flandre", "BE · Flandre-Occidentale", null],
  ["S7 Flandre", "BE · Flandre-Orientale", null],
  ["S7 Flandre", "BE · Limbourg", null],
];
for (const d of ["02", "60", "80", "75", "77", "78", "91", "92", "93", "94", "95"]) {
  REGLES.push(["S6 Picardie & Île-de-France", null, null, d]);
}

/** Les régions d'un membre. Depuis le 1/12/2026 un commercial peut en
 *  couvrir plusieurs : la colonne `secteur` les garde séparées par « | »
 *  (« S1 Hainaut Ouest | S2 Charleroi & Namur »), ce qui laisse lisibles
 *  les fiches et le journal écrits avant. */
export function regionsDuMembre(secteur) {
  return String(secteur || "").split("|").map((x) => x.trim()).filter(Boolean);
}
export function joindreRegions(liste) {
  const l = (Array.isArray(liste) ? liste : String(liste || "").split("|"))
    .map((x) => String(x || "").trim().slice(0, 60)).filter(Boolean);
  return [...new Set(l)].slice(0, 7).join(" | ");
}

/** La région d'un salon, ou null quand il n'appartient à aucune. */
export function regionDe(zone, bassin) {
  if (!zone) return null;
  const dep = (/\((\d{2}|2[AB])\)$/.exec(zone) || [])[1];
  for (const [region, z, bassins, d] of REGLES) {
    if (d) { if (dep === d) return region; continue; }
    if (z !== zone) continue;
    if (!bassins || bassins.indexOf(bassin) >= 0) return region;
  }
  return null;
}

/** Les règles, pour l'écran (la carte présélectionne les zones d'une région). */
export function regles() {
  return REGLES.map(([region, zone, bassins, dep]) => ({ region, zone, bassins, dep: dep || null }));
}

/**
 * Où tombe un code postal : d'abord un salon déjà placé au même code postal
 * (la base connaît déjà 1 000 salons), sinon la table GeoNames servie avec
 * le carnet (/carnet/donnees/cp.json, 25 895 codes BE, FR, LU).
 * Rend { zone, bassin, lat, lng, precision } ou null.
 */
export async function lieuDuCp(db, cp, pays, chargerTable) {
  cp = String(cp || "").replace(/\s/g, "").replace(/^L-/i, "");
  if (!/^\d{4,5}$/.test(cp)) return null;
  pays = pays || (cp.length === 5 ? "FR" : "BE");
  const voisin = await db.prepare(
    "SELECT zone, bassin, lat, lng FROM carnet_salons WHERE cp = ?1 AND zone IS NOT NULL AND lat IS NOT NULL LIMIT 1"
  ).bind(cp).first();
  if (voisin) return { zone: voisin.zone, bassin: voisin.bassin, lat: voisin.lat, lng: voisin.lng, precision: "cp" };
  if (!chargerTable) return null;
  try {
    const t = await chargerTable();
    const l = t && t.cp && (t.cp[pays + cp] || (pays === "BE" && t.cp["LU" + cp]));
    if (!l) return null;
    return { zone: t.zones[l[0]], bassin: t.bassins[l[1]], lat: l[2], lng: l[3], precision: "cp" };
  } catch (e) { return null; }
}

/** L'écart stable de quelques centaines de mètres, comme à l'import du 30/11 :
 *  deux salons du même code postal ne se superposent pas sur la carte. */
export function ecarter(lat, lng, graine) {
  let h = 0;
  for (const c of String(graine)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const angle = (h % 360) * Math.PI / 180;
  const metres = 150 + (h >>> 9) % 400;
  return [lat + (metres / 111320) * Math.cos(angle),
          lng + (metres / (111320 * Math.cos(lat * Math.PI / 180))) * Math.sin(angle)];
}

/** La phrase SQL qui recalcule la région de tous les salons placés. */
export function sqlRecalcul() {
  const cas = [];
  for (const [region, zone, bassins, dep] of REGLES) {
    const r = "'" + region.replace(/'/g, "''") + "'";
    if (dep) { cas.push("WHEN zone LIKE '%(" + dep + ")' THEN " + r); continue; }
    const z = "zone = '" + zone.replace(/'/g, "''") + "'";
    const b = bassins ? " AND bassin IN (" + bassins.map((x) => "'" + x.replace(/'/g, "''") + "'").join(", ") + ")" : "";
    cas.push("WHEN " + z + b + " THEN " + r);
  }
  return "UPDATE carnet_salons SET secteur = CASE " + cas.join(" ") + " ELSE NULL END WHERE zone IS NOT NULL";
}
