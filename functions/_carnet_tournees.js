/* ==========================================================================
   LA CARTE ET LES TOURNÉES DU CARNET

   Jusqu'au 30 novembre 2026, une tournée était une journée figée (J1 à
   J12) dans l'un des sept secteurs préparés à la main. Dilhan l'a jugé
   « un peu mal fait » : avec plus de mille salons, chacun doit pouvoir
   choisir où il va — une province ou un département, un arrondissement,
   quelques communes — et laisser le carnet composer la journée.

   La composition se fait sur le téléphone (carnet/js/carte.js), avec les
   salons de la carte. Le serveur, lui :
   - rend la carte : tous les salons placés, en clés courtes pour que mille
     fiches tiennent dans une réponse légère ;
   - enregistre la tournée choisie, visible par toute l'équipe (pour ne pas
     envoyer deux personnes dans la même zone le même jour) ;
   - pose « Sur la route » sur les créneaux VIDES de la journée — un congé
     ou un rendez-vous déjà posé n'est jamais écrasé.

   Une seule tournée vivante par personne et par jour : en enregistrer une
   nouvelle range l'ancienne (archivée, pas effacée).
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { texte } from "./_carnet.js";
import { dateValide } from "./_carnet_planning.js";

export function schema(db) {
  return [
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_tournees (" +
      "id TEXT PRIMARY KEY, membre_id TEXT NOT NULL, jour TEXT NOT NULL, zones TEXT, depart TEXT, " +
      "arrets TEXT NOT NULL, km REAL, minutes INTEGER, cree_par TEXT, cree_le TEXT, archive_le TEXT)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_tournees_jour ON carnet_tournees (jour)"),
  ];
}

/**
 * La carte : clés d'une lettre, parce qu'elle part entière vers chaque
 * téléphone et y reste en cache.
 *   i id · n nom · y lat · x lng · z zone · b arrondissement · v ville
 *   s statut · e étape · t intérêt · r relance due (ou prévue) · p dernier passage
 *   d dernière commande · c client depuis (ca12)
 */
/**
 * f.regions (ou f.region) : ne rendre que ces régions (et les salons confiés à f.membre,
 * où qu'ils soient). Sans région : tout — c'est la vue de la direction et
 * celle d'un commercial à qui aucune région n'est encore attribuée.
 */
export async function carte(db, f = {}) {
  const regions = Array.isArray(f.regions) ? f.regions : (f.region ? [f.region] : []);
  const filtre = regions.length
    ? " AND (s.secteur IN (" + regions.map((_, i) => "?" + (i + 2)).join(", ") + ") OR s.suivi_par = ?1)" : "";
  const req = db.prepare(
    "SELECT s.id, s.nom, s.lat, s.lng, s.zone, s.bassin, s.ville, s.statut, s.etape, s.interet, " +
    "s.adresse, s.cp, s.pays, s.precision, " +
    "s.dernier_achat, s.ca12, s.origine, s.suivi_par, v.relance, v.statut AS passage, v.le AS passe_le, v.par AS passe_par " +
    "FROM carnet_salons s LEFT JOIN carnet_visites v ON v.salon = s.id " +
    "WHERE s.archive_le IS NULL AND s.exclu_le IS NULL AND s.lat IS NOT NULL AND s.lng IS NOT NULL " +
    "AND s.statut NOT IN ('ne_plus', 'ferme')" + filtre
  );
  const r = await (regions.length ? req.bind(f.membre || "-", ...regions) : req).all();
  return ((r && r.results) || []).map((s) => {
    const o = { i: s.id, n: s.nom, y: s.lat, x: s.lng, z: s.zone || "", b: s.bassin || "", v: s.ville || "", s: s.statut };
    /* Les coordonnées du carnet sont celles du code postal ou de la ville
       (precision « cp » ou « ville »), pas celles du salon : Waze et Maps
       menaient au centre de la commune (signalé le 6/12/2026). Tant que la
       position n'est pas vérifiée, la navigation part de l'adresse écrite. */
    if (s.adresse && String(s.adresse).trim()) {
      const pays = { BE: "Belgique", FR: "France", LU: "Luxembourg" }[s.pays] || s.pays || "";
      o.a = [String(s.adresse).trim(), [s.cp, s.ville].filter(Boolean).join(" "), pays].filter(Boolean).join(", ");
      if (!s.precision || s.precision === "cp" || s.precision === "ville") o.q = 1;
    }
    if (s.etape) o.e = s.etape;
    if (s.interet != null) o.t = s.interet;
    if (s.relance) o.r = s.relance;
    if (s.passage) { o.p = s.passage; o.pl = String(s.passe_le || "").slice(0, 10); }
    /* Qui est passé (9/12/2026) : la carte écrit son nom sous le salon. Les
       visites « claude » sont des imports d'anciens fichiers, pas des passages. */
    if (s.passe_par && s.passe_par !== "claude") o.pp = s.passe_par;
    if (s.dernier_achat) o.d = s.dernier_achat;
    if (s.ca12) o.c = Math.round(s.ca12);
    if (s.origine) o.o = s.origine;
    if (s.suivi_par) o.sp = s.suivi_par;
    return o;
  });
}

export async function lire(db, du, au) {
  if (!dateValide(du) || !dateValide(au)) return { erreur: "Dates invalides.", statut: 400 };
  const r = await db.prepare(
    "SELECT id, membre_id, jour, zones, depart, arrets, km, minutes, cree_par, cree_le FROM carnet_tournees " +
    "WHERE jour BETWEEN ?1 AND ?2 AND archive_le IS NULL ORDER BY jour"
  ).bind(du, au).all();
  return {
    tournees: ((r && r.results) || []).map((t) => ({
      ...t, zones: JSON.parse(t.zones || "[]"), arrets: JSON.parse(t.arrets || "[]"),
    })),
  };
}

export async function enregistrer(db, corps, membre, direction) {
  const pour = corps.membre_id ? String(corps.membre_id) : membre.id;
  if (pour !== membre.id && !direction) return { erreur: "Cette tournée n'est pas la tienne.", statut: 403 };
  const jour = String(corps.jour || "");
  if (!dateValide(jour)) return { erreur: "Jour invalide.", statut: 400 };
  const arrets = Array.isArray(corps.arrets) ? corps.arrets.map((a) => texte(a, 80)).filter(Boolean).slice(0, 40) : [];
  if (!arrets.length) return { erreur: "Une tournée sans arrêt ?", statut: 400 };
  const zones = Array.isArray(corps.zones) ? corps.zones.map((z) => texte(z, 120)).filter(Boolean).slice(0, 30) : [];
  const depart = texte(corps.depart, 40);
  const km = isFinite(Number(corps.km)) ? Math.max(0, Math.min(2000, Number(corps.km))) : null;
  const minutes = isFinite(Number(corps.minutes)) ? Math.max(0, Math.min(1440, Math.round(Number(corps.minutes)))) : null;

  const anciennes = (await db.prepare(
    "SELECT id FROM carnet_tournees WHERE membre_id = ?1 AND jour = ?2 AND archive_le IS NULL"
  ).bind(pour, jour).all()).results || [];
  const id = "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const maintenant = new Date().toISOString();
  const lot = anciennes.map((t) => db.prepare("UPDATE carnet_tournees SET archive_le = ?2 WHERE id = ?1").bind(t.id, maintenant));
  lot.push(db.prepare(
    "INSERT INTO carnet_tournees (id, membre_id, jour, zones, depart, arrets, km, minutes, cree_par, cree_le) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"
  ).bind(id, pour, jour, JSON.stringify(zones), depart, JSON.stringify(arrets), km, minutes, membre.id, maintenant));
  /* « Sur la route » sur les créneaux vides de la journée, et seulement eux. */
  for (const n of [1, 2, 3]) {
    lot.push(db.prepare(
      "INSERT OR IGNORE INTO carnet_planning (membre_id, jour, creneau, statut, maj_par, maj_le) VALUES (?1, ?2, ?3, 'route', ?4, ?5)"
    ).bind(pour, jour, n, membre.id, maintenant));
  }
  lot.push(noter(db, membre.id, "tournee", id, "enregistrer", anciennes.length ? { remplace: anciennes.map((t) => t.id) } : null,
    { membre_id: pour, jour, zones, arrets: arrets.length, km, minutes }));
  await db.batch(lot);
  return { id };
}

export async function archiver(db, corps, membre, direction) {
  const t = await db.prepare("SELECT id, membre_id FROM carnet_tournees WHERE id = ?1").bind(String(corps.id || "")).first();
  if (!t) return { erreur: "Tournée inconnue.", statut: 404 };
  if (t.membre_id !== membre.id && !direction) return { erreur: "Cette tournée n'est pas la tienne.", statut: 403 };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_tournees SET archive_le = ?2 WHERE id = ?1").bind(t.id, maintenant),
    noter(db, membre.id, "tournee", t.id, "archiver", null, { archive_le: maintenant }),
  ]);
  return { ok: true };
}
