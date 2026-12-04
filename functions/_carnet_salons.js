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
import { regionDe, lieuDuCp, ecarter } from "./_carnet_regions.js";
import { prevenir } from "./_carnet_notifs.js";
import { sqlSituation, situationDe, SITUATIONS, SITUATIONS_MANUELLES, AVANCEMENTS } from "./_carnet_suivi.js";

export const STATUTS_SALON = ["client", "prospect", "ne_plus", "ferme"];

/** Les étapes du suivi commercial, reprises telles quelles du CRM d'août
 *  2026 que l'équipe connaît. Les étapes 6 et 7 font du salon un client. */
export const ETAPES = [
  "1 - À contacter", "2 - RDV pris", "3 - Visité", "4 - Échantillon laissé",
  "5 - Intéressé", "6 - 1re commande", "7 - Client récurrent", "X - Perdu",
];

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

/**
 * Ajouter un salon ou un client. Nom et code postal suffisent : le code
 * postal donne la zone, l'arrondissement, la place sur la carte et la
 * région — donc qui prévenir. Les commerciaux de la région sont avertis
 * (sauf celui qui ajoute) ; une région sans commercial prévient la
 * direction. « C'est mon client » le confie d'emblée à celui qui l'ajoute.
 *
 * opts.chargerTable : rend la table des codes postaux (servie avec le
 * carnet) ; absente, seuls les codes postaux déjà connus de la base
 * placent le salon.
 */
export async function ajouter(db, corps, par, opts = {}) {
  const nom = texte(corps.nom, 120);
  if (!nom) return { erreur: "Nom manquant.", statut: 400 };
  const id = "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const maintenant = new Date().toISOString();
  const cp = texte(corps.cp, 12).replace(/\s/g, "");
  const pays = /^L-?\d{4}$/i.test(cp) || corps.pays === "LU" ? "LU" : cp.length === 5 ? "FR" : "BE";
  const lieu = await lieuDuCp(db, cp, pays, opts.chargerTable);
  const region = lieu ? regionDe(lieu.zone, lieu.bassin) : (texte(corps.secteur, 60) || null);
  const [lat, lng] = lieu ? ecarter(lieu.lat, lieu.lng, id) : [null, null];
  const statut = corps.statut === "client" ? "client" : "prospect";
  const suiviPar = corps.moi ? par : null;
  const s = {
    nom, adresse: texte(corps.adresse, 160), cp, ville: texte(corps.ville, 80),
    tel: texte(corps.tel, 40), email: texte(corps.email, 120), contact: texte(corps.contact, 120),
    notes: texte(corps.notes, 4000), statut, secteur: region,
  };

  /* Qui prévenir (cahier des charges du 4/12/2026 : plus de régions
   * attribuées) : un salon sans propriétaire va à la direction, qui
   * l'attribue ; celui qu'on prend soi-même ne prévient personne. */
  const membres = await db.prepare(
    "SELECT id, nom, poste, secteur FROM carnet_membres WHERE actif = 1 AND archive_le IS NULL AND id IS NOT NULL"
  ).all();
  const tous = (membres && membres.results) || [];
  const cibles = suiviPar ? [] : tous.filter((m) => m.poste === "direction" && m.id !== par);

  const lignes = [
    db.prepare(
      "INSERT INTO carnet_salons (id, nom, adresse, cp, ville, pays, tel, email, contact, notes, statut, secteur, " +
      "zone, bassin, lat, lng, precision, origine, suivi_par, suivi_le, sources, cree_par, cree_le, maj) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 'terrain', ?18, ?19, ?20, ?21, ?22, ?22)"
    ).bind(id, s.nom, s.adresse, s.cp, s.ville, pays, s.tel || null, s.email || null, s.contact || null,
           s.notes || null, s.statut, s.secteur, lieu ? lieu.zone : null, lieu ? lieu.bassin : null, lat, lng,
           lieu ? lieu.precision : null, suiviPar, suiviPar ? maintenant : null,
           JSON.stringify({ terrain: { le: maintenant, par } }), par, maintenant),
    noter(db, par, "salon", id, "ajout", null, { ...s, suivi_par: suiviPar }),
  ];
  for (const m of cibles) {
    lignes.push(prevenir(db, m.id, "nouveau-salon", id, par,
      (statut === "client" ? "Nouveau client" : "Nouveau salon") + " à attribuer"));
  }
  await db.batch(lignes);
  return { id, region, zone: lieu ? lieu.zone : null, place: !!lieu, prevenus: cibles.map((m) => m.nom) };
}

/* ---------- Le propriétaire d'un salon (cahier des charges du 4/12/2026) ----------
 * Chaque salon a au plus UN propriétaire (colonne suivi_par) : le commercial
 * qui l'a développé. Lui seul — et la direction — note les visites, les
 * relances et l'étape. Les autres consultent la fiche et peuvent corriger
 * ses coordonnées (un numéro faux se signale par celui qui le voit).
 * Les régions ne servent plus qu'à filtrer. */

/** Peut-il gérer le suivi de ce salon ? Libre = oui pour tous. */
export function peutSuivre(salon, membreId, direction) {
  return !!direction || !salon || !salon.suivi_par || salon.suivi_par === membreId;
}

async function nomMembre(db, id) {
  const m = id ? await db.prepare("SELECT nom FROM carnet_membres WHERE id = ?1").bind(id).first() : null;
  return (m && m.nom) || "";
}

/** Le refus à rendre quand le salon est à quelqu'un d'autre. */
export async function refusProprietaire(db, salon) {
  return { erreur: "Ce salon est suivi par " + (await nomMembre(db, salon.suivi_par) || "un autre commercial") +
    ". Tu peux consulter sa fiche ; seule la direction peut le transférer.",
    statut: 403, proprietaire: await nomMembre(db, salon.suivi_par) };
}

async function directions(db, sauf) {
  const r = await db.prepare(
    "SELECT id FROM carnet_membres WHERE actif = 1 AND archive_le IS NULL AND poste = 'direction' AND id IS NOT NULL"
  ).all();
  return ((r && r.results) || []).map((m) => m.id).filter((id) => id !== sauf);
}

/** « Je prends ce salon » : seulement s'il est libre. */
export async function prendre(db, id, par, motif = "prise") {
  const avant = await db.prepare("SELECT id, suivi_par FROM carnet_salons WHERE id = ?1").bind(String(id || "")).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  if (avant.suivi_par === par) return { ok: true, deja: true };
  if (avant.suivi_par) { const r = await refusProprietaire(db, avant); return { ...r, statut: 409 }; }
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET suivi_par = ?2, suivi_le = ?3, maj = ?3 WHERE id = ?1 AND suivi_par IS NULL")
      .bind(avant.id, par, maintenant),
    noter(db, par, "salon", avant.id, "prise", { suivi_par: null }, { suivi_par: par, comment: motif }),
  ]);
  return { ok: true };
}

/** « Rendre ce salon » : le propriétaire le libère, avec un motif ; la
 *  direction est prévenue pour le réattribuer. */
export async function rendreSalon(db, corps, par, direction) {
  const avant = await db.prepare("SELECT id, suivi_par FROM carnet_salons WHERE id = ?1").bind(String(corps.id || "")).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  if (!avant.suivi_par) return { ok: true, deja: true };
  if (!direction && avant.suivi_par !== par) return refusProprietaire(db, avant);
  const motif = texte(corps.motif, 200);
  if (!motif) return { erreur: "Dis en quelques mots pourquoi tu le rends.", statut: 400 };
  const maintenant = new Date().toISOString();
  const lignes = [
    db.prepare("UPDATE carnet_salons SET suivi_par = NULL, suivi_le = NULL, maj = ?2 WHERE id = ?1").bind(avant.id, maintenant),
    noter(db, par, "salon", avant.id, "rendu", { suivi_par: avant.suivi_par }, { suivi_par: null, motif }),
  ];
  for (const d of await directions(db, par)) lignes.push(prevenir(db, d, "rendu", avant.id, par, "Salon rendu, à réattribuer : " + motif));
  await db.batch(lignes);
  return { ok: true };
}

/** Transférer (ou attribuer, ou libérer) : la direction seule. Le journal
 *  garde l'ancien et le nouveau propriétaire ; les deux sont prévenus. */
export async function transferer(db, corps, par) {
  const avant = await db.prepare("SELECT id, nom, suivi_par FROM carnet_salons WHERE id = ?1").bind(String(corps.id || "")).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  const cible = texte(corps.membre_id, 20) || null;
  if (cible) {
    const m = await db.prepare("SELECT id FROM carnet_membres WHERE id = ?1 AND actif = 1").bind(cible).first();
    if (!m) return { erreur: "Membre inconnu.", statut: 400 };
  }
  if ((avant.suivi_par || null) === cible) return { ok: true };
  const maintenant = new Date().toISOString();
  const lignes = [
    db.prepare("UPDATE carnet_salons SET suivi_par = ?2, suivi_le = ?3, maj = ?3 WHERE id = ?1")
      .bind(avant.id, cible, cible ? maintenant : null),
    noter(db, par, "salon", avant.id, avant.suivi_par ? "transfert" : "attribution",
          { suivi_par: avant.suivi_par || null }, { suivi_par: cible }),
  ];
  if (cible && cible !== par) lignes.push(prevenir(db, cible, "confie", avant.id, par, "Salon qui t'est confié"));
  if (avant.suivi_par && avant.suivi_par !== par && avant.suivi_par !== cible) {
    lignes.push(prevenir(db, avant.suivi_par, "retire", avant.id, par, "Salon transféré à un autre commercial"));
  }
  await db.batch(lignes);
  return { ok: true };
}

/* ---------- Les rappels qui se posent tout seuls ----------
 * 1. Après une visite sur place (« vu, à suivre » ou « à relancer ») sans
 *    date choisie : rappel RELANCE_JOURS plus tard, pour savoir comment la
 *    visite a été reçue, ce qu'ils pensent de l'échantillon, s'ils veulent
 *    commander. Jamais un dimanche : on décale au lundi.
 * 2. Un client sans commande depuis DORMANT_JOURS entre dans les rappels,
 *    sauf si quelqu'un lui a parlé depuis moins de CALME_JOURS.
 * Demandé par Dilhan le 1er décembre 2026 ; les deux seuils sont un choix
 * de Claude, à régler avec elle. */
export const DORMANT_JOURS = 45;
export const CALME_JOURS = 21;

/** Le délai de la relance automatique : 3 jours (cahier des charges du
 *  4/12/2026 ; c'était 2 jours depuis le 1/12). */
export const RELANCE_JOURS = 3;

export function jourDeRelance(jour) {
  const d = new Date(String(jour).slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + RELANCE_JOURS);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** La relance à poser après un passage. canal « appel » : le bouton
 *  Rappelé, qui choisit lui-même sa date (ou n'en veut pas). */
export function relanceApresPassage(statut, relance, canal, aujourdhui) {
  if (relance) return relance;
  if (canal === "appel") return "";
  if (statut === "vu" || statut === "rl") return jourDeRelance(aujourdhui || new Date().toISOString().slice(0, 10));
  return "";
}

/** Les clients sans commande depuis longtemps, que personne n'a appelés
 *  récemment, et dont aucun rappel n'est déjà prévu plus tard. */
export async function dormants(db, limite = 200) {
  const jour = (j) => new Date(Date.now() - j * 864e5).toISOString().slice(0, 10);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const r = await db.prepare(
    "SELECT s.id, s.nom, s.adresse, s.cp, s.ville, s.tel, s.dernier_achat, s.suivi_par, s.secteur, " +
    "CAST(julianday(?3) - julianday(s.dernier_achat) AS INTEGER) AS jours " +
    "FROM carnet_salons s LEFT JOIN carnet_visites v ON v.salon = s.id " +
    "WHERE s.archive_le IS NULL AND s.statut = 'client' AND s.dernier_achat IS NOT NULL AND s.dernier_achat <= ?1 " +
    "AND (v.le IS NULL OR substr(v.le, 1, 10) < ?2) " +
    "AND (v.relance IS NULL OR v.relance = '' OR v.relance <= ?3) " +
    "ORDER BY s.dernier_achat LIMIT " + Math.max(1, Math.min(500, limite))
  ).bind(jour(DORMANT_JOURS), jour(CALME_JOURS), aujourdhui).all();
  return (r && r.results) || [];
}

/* ---------- Le tri (1er décembre 2026) ----------
 * Dilhan : « il y a pas mal de contacts qui ne sont même pas exploitables,
 * ou qu'il ne faut même plus rappeler ». Tout salon se retire d'un geste,
 * avec un motif ; rien ne s'efface — le journal garde tout, et la direction
 * peut remettre un salon retiré par erreur. */
export const MOTIFS_RETRAIT = {
  ferme: "Fermé",
  pas_interesse: "Pas intéressé",
  doublon: "Doublon",
  injoignable: "Injoignable",
  hors_cible: "Pas un salon",
  autre: "Autre",
};

/** « Retirer » range le salon : il sort des listes, son histoire reste. */
export async function archiver(db, id, par, motif, direction) {
  const m = motif ? String(motif) : "";
  if (m && !MOTIFS_RETRAIT[m]) return { erreur: "Motif inconnu.", statut: 400 };
  const avant = await db.prepare("SELECT id, nom, archive_le, suivi_par FROM carnet_salons WHERE id = ?1").bind(String(id)).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  if (!peutSuivre(avant, par, direction)) return refusProprietaire(db, avant);
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET archive_le = ?2, archive_motif = ?3, archive_par = ?4, maj = ?2 WHERE id = ?1")
      .bind(avant.id, maintenant, m || null, par || null),
    noter(db, par, "salon", avant.id, "archiver", { archive_le: avant.archive_le },
          { archive_le: maintenant, motif: m || null }),
  ]);
  return { ok: true };
}

/** Remettre un salon retiré : celui qui l'a retiré, ou la direction. */
export async function remettre(db, id, par, direction) {
  const avant = await db.prepare("SELECT id, archive_le, archive_par FROM carnet_salons WHERE id = ?1").bind(String(id)).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  if (!avant.archive_le) return { ok: true, deja: true };
  if (!direction && avant.archive_par !== par) {
    return { erreur: "Seule la direction remet un salon retiré par quelqu'un d'autre.", statut: 403 };
  }
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET archive_le = NULL, archive_motif = NULL, archive_par = NULL, maj = ?2 WHERE id = ?1")
      .bind(avant.id, maintenant),
    noter(db, par, "salon", avant.id, "remettre", { archive_le: avant.archive_le }, { archive_le: null }),
  ]);
  return { ok: true };
}

/** « Garder » : le contact importé sort de la pile À trier, il reste. */
export async function garder(db, id, par) {
  const avant = await db.prepare("SELECT id FROM carnet_salons WHERE id = ?1").bind(String(id)).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET trie_le = ?2, maj = ?2 WHERE id = ?1").bind(avant.id, maintenant),
    noter(db, par, "salon", avant.id, "garder", null, { trie_le: maintenant }),
  ]);
  return { ok: true };
}

/** L'ancien nom, gardé pour le planning et les essais. */
export const dansDeuxJours = jourDeRelance;

/** Les ajouts du terrain encore en place — le format de l'ancienne page. */
export async function ajoutsTerrain(db) {
  const r = await db.prepare(
    "SELECT id, nom, adresse, cp, ville, tel, secteur, cree_par AS par, cree_le AS le " +
    "FROM carnet_salons WHERE cree_par IS NOT NULL AND archive_le IS NULL ORDER BY cree_le"
  ).all();
  return ((r && r.results) || []).map((a) => ({ ...a, tel: a.tel || "" }));
}

const COLONNES_LISTE =
  "s.id, s.nom, s.adresse, s.cp, s.ville, s.pays, s.tel, s.statut, s.secteur, s.type, s.ca12, s.lat, s.lng, " +
  "s.etape, s.interet, s.origine, s.contact, s.dernier_achat, s.nb_commandes, s.suivi_par, s.zone, s.avancement, " +
  sqlSituation() + " AS situation";

/**
 * Recherche : q (nom, ville, code postal ou téléphone), statut, secteur.
 * Jamais plus de 200 lignes : la base grossira, l'écran d'un téléphone non.
 */
export async function chercher(db, f = {}) {
  const cond = [f.vue === "retires" ? "s.archive_le IS NOT NULL" : "s.archive_le IS NULL"];
  const vals = [];
  const v = (x) => { vals.push(x); return "?" + vals.length; };
  let jointure = "";
  let extra = "";
  let ordre = "s.nom";
  const q = texte(f.q, 80).toLowerCase();
  if (q) {
    const motif = v("%" + q + "%");
    const chiffres = q.replace(/\D/g, "");
    cond.push("(lower(s.nom) LIKE " + motif + " OR lower(s.ville) LIKE " + motif + " OR s.cp LIKE " + motif +
      " OR lower(s.contact) LIKE " + motif +
      (chiffres.length >= 4 ? " OR replace(replace(replace(s.tel, ' ', ''), '.', ''), '/', '') LIKE " + v("%" + chiffres + "%") : "") + ")");
  }
  if (f.statut && STATUTS_SALON.indexOf(f.statut) >= 0) cond.push("s.statut = " + v(f.statut));
  if (f.secteur) cond.push("s.secteur = " + v(texte(f.secteur, 60)));
  if (f.region) cond.push("s.secteur = " + v(texte(f.region, 60)));
  /* Les fiches à compléter. */
  const MANQUES = {
    tel: "(s.tel IS NULL OR s.tel = '')",
    position: "s.lat IS NULL",
    proprietaire: "s.suivi_par IS NULL",
    etape: "s.avancement IS NULL AND s.statut <> 'client' AND (s.situation IS NULL OR s.situation = 'a_verifier')",
  };
  if (f.manque && MANQUES[f.manque]) cond.push(MANQUES[f.manque]);
  /* Situation et avancement se combinent (un client peut être en relance). */
  if (f.situation && SITUATIONS[f.situation]) cond.push(sqlSituation() + " = " + v(f.situation));
  if (f.avancement && AVANCEMENTS[f.avancement]) cond.push("s.avancement = " + v(f.avancement));
  /* Les vues de rappel. */
  if (f.vue === "arappeler") {
    /* Les rappels dus, puis les clients sans commande depuis longtemps. */
    const aujourdhui = v(new Date().toISOString().slice(0, 10));
    const seuil = v(new Date(Date.now() - DORMANT_JOURS * 864e5).toISOString().slice(0, 10));
    const calme = v(new Date(Date.now() - CALME_JOURS * 864e5).toISOString().slice(0, 10));
    jointure = " LEFT JOIN carnet_visites rv ON rv.salon = s.id";
    const due = "(rv.relance <> '' AND rv.relance IS NOT NULL AND rv.relance <= " + aujourdhui + ")";
    const dort = "(s.statut = 'client' AND s.dernier_achat IS NOT NULL AND s.dernier_achat <= " + seuil +
      " AND (rv.le IS NULL OR substr(rv.le, 1, 10) < " + calme + ")" +
      " AND (rv.relance IS NULL OR rv.relance = '' OR rv.relance <= " + aujourdhui + "))";
    cond.push("(" + due + " OR " + dort + ")");
    extra = ", CASE WHEN " + due + " THEN 'relance' ELSE 'dormant' END AS motif";
    ordre = "CASE WHEN " + due + " THEN 0 ELSE 1 END, rv.relance, s.dernier_achat";
  } else if (f.vue === "interesses") {
    cond.push("s.statut = 'prospect' AND (s.avancement IN ('interesse', 'rdv_a_organiser', 'rdv_confirme') OR s.interet >= 7)");
    ordre = "s.interet DESC, s.nom";
  } else if (f.vue === "miens") {
    /* Les salons qu'on m'a confiés : d'abord ceux à rappeler, puis les
     * clients dont la dernière commande est la plus ancienne. */
    cond.push("s.suivi_par = " + v(texte(f.membre, 20) || "-"));
    jointure = " LEFT JOIN carnet_visites rv ON rv.salon = s.id";
    ordre = "CASE WHEN rv.relance IS NOT NULL AND rv.relance <> '' AND rv.relance <= " +
      v(new Date().toISOString().slice(0, 10)) + " THEN 0 ELSE 1 END, rv.relance, " +
      "CASE WHEN s.statut = 'client' THEN 0 ELSE 1 END, s.dernier_achat, s.nom";
  } else if (f.vue === "leads") {
    cond.push("s.origine = 'leads-meta' AND s.statut <> 'client'");
  } else if (f.vue === "atrier") {
    /* Les contacts IMPORTÉS (anciens CRM, leads de la pub) que personne n'a
     * jamais travaillés : aucune note, aucun passage, pas encore gardés.
     * Un commercial trie sa région ; la direction trie tout. */
    cond.push("s.origine IN ('crm-2026', 'leads-meta') AND s.statut <> 'client' AND s.trie_le IS NULL AND s.exclu_le IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM carnet_visites tv WHERE tv.salon = s.id)");
    if (f.libresOuMiens) cond.push("(s.suivi_par IS NULL OR s.suivi_par = " + v(texte(f.membre, 20) || "-") + ")");
    ordre = "s.origine, s.secteur, s.nom";
  } else if (f.vue === "aattribuer") {
    /* Direction : les clients sans propriétaire, les plus gros d'abord. */
    cond.push("s.statut = 'client' AND s.suivi_par IS NULL");
    ordre = "s.ca12 DESC, s.dernier_achat DESC, s.nom";
  } else if (f.vue === "retires") {
    extra = ", s.archive_le, s.archive_motif, s.archive_par";
    ordre = "s.archive_le DESC";
  }
  const limite = Math.max(1, Math.min(200, Number(f.limite) || 50));
  const r = await db.prepare(
    "SELECT " + COLONNES_LISTE + (jointure ? ", rv.relance, rv.note AS relance_note" : "") + extra + " FROM carnet_salons s" + jointure +
    " WHERE " + cond.join(" AND ") + " ORDER BY " + ordre + " LIMIT " + limite
  ).bind(...vals).all();
  return (r && r.results) || [];
}

/**
 * Corriger ou compléter une fiche, par n'importe quel membre : l'équipe
 * connaît le terrain mieux que les registres. Chaque changement est au
 * journal, avec l'avant et l'après. Passer à l'étape 6 ou 7 fait du salon
 * un client.
 */
export async function modifier(db, corps, par, direction) {
  const avant = await db.prepare("SELECT * FROM carnet_salons WHERE id = ?1").bind(String(corps.id || "")).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  /* Les coordonnées se corrigent par tous ; le suivi, par son propriétaire. */
  const suivi = ["etape", "interet", "statut", "situation", "avancement"].some((k) => k in corps && corps[k] !== undefined &&
    String(corps[k] == null ? "" : corps[k]) !== String(avant[k] == null ? "" : (k === "interet" ? Math.round(avant[k]) : avant[k])));
  if (suivi && !peutSuivre(avant, par, direction)) return refusProprietaire(db, avant);
  const c = {};
  for (const [k, max] of [["nom", 120], ["adresse", 160], ["cp", 12], ["ville", 80], ["tel", 40], ["email", 120],
                           ["site", 200], ["instagram", 120], ["contact", 120], ["marques", 200], ["notes", 4000]]) {
    if (k in corps) c[k] = texte(corps[k], max);
  }
  if ("nom" in c && !c.nom) delete c.nom;
  if ("etape" in corps) {
    if (corps.etape && ETAPES.indexOf(String(corps.etape)) < 0) return { erreur: "Étape inconnue.", statut: 400 };
    c.etape = corps.etape ? String(corps.etape) : null;
    if (c.etape && /^[67] /.test(c.etape)) c.statut = "client";
  }
  if ("interet" in corps) {
    const n = corps.interet === "" || corps.interet == null ? null : Number(corps.interet);
    if (n != null && (!isFinite(n) || n < 0 || n > 10)) return { erreur: "Intérêt de 0 à 10.", statut: 400 };
    c.interet = n;
  }
  if ("statut" in corps && STATUTS_SALON.indexOf(String(corps.statut)) >= 0) c.statut = String(corps.statut);
  /* Situation posée à la main (vide = calcul automatique) et avancement. */
  if ("situation" in corps) {
    const x = corps.situation ? String(corps.situation) : "";
    if (x && !SITUATIONS_MANUELLES.includes(x)) return { erreur: "Situation inconnue.", statut: 400 };
    c.situation = x || null;
  }
  if ("avancement" in corps) {
    const x = corps.avancement ? String(corps.avancement) : "";
    if (x && !AVANCEMENTS[x]) return { erreur: "Avancement inconnu.", statut: 400 };
    c.avancement = x || null;
  }
  const cles = Object.keys(c);
  if (!cles.length) return { ok: true };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET " + cles.map((k, i) => k + " = ?" + (i + 2)).join(", ") +
      ", maj = ?" + (cles.length + 2) + " WHERE id = ?1").bind(avant.id, ...cles.map((k) => c[k]), maintenant),
    noter(db, par, "salon", avant.id, "modif", Object.fromEntries(cles.map((k) => [k, avant[k]])), c),
  ]);
  return { ok: true };
}

/** La fiche d'un salon et son histoire. */
export async function fiche(db, id) {
  const s = await db.prepare("SELECT * FROM carnet_salons WHERE id = ?1").bind(String(id || "")).first();
  if (!s) return null;
  /* L'historique d'une fiche comprend celui des fiches qu'on y a fusionnées. */
  const [h, etat] = await Promise.all([
    db.prepare(
      "SELECT id, par, le, action, statut, note, apres FROM carnet_journal " +
      "WHERE objet = 'salon' AND (objet_id = ?1 OR objet_id IN (SELECT id FROM carnet_salons WHERE fusionne_dans = ?1)) " +
      "ORDER BY le DESC, id DESC LIMIT 100"
    ).bind(s.id).all(),
    db.prepare("SELECT statut, note, relance, par, le FROM carnet_visites WHERE salon = ?1").bind(s.id).first(),
  ]);
  return {
    salon: { ...s, situation_vue: situationDe(s), sources: s.sources ? JSON.parse(s.sources) : {} },
    visite: etat || null,
    historique: ((h && h.results) || []).map((l) => ({ ...l, apres: l.apres ? JSON.parse(l.apres) : null })),
  };
}
