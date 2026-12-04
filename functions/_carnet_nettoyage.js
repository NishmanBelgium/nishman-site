/* ==========================================================================
   LE NETTOYAGE DU CARNET — cahier des charges du 4 décembre 2026, priorité 1.

   La base mêle quatre imports (relevé Google, ancien CRM d'août, formulaires
   Meta de l'agence, clients Odoo) : des doublons, des salons fermés, des
   contacts dont on ne sait rien. Trois outils, tous réservés à la direction :

   1. doublons() — PROPOSE les paires probables (même téléphone, même numéro
      d'entreprise, même nom dans la même ville, même adresse). Rien n'est
      fusionné d'office. Une paire écartée (« pas un doublon » : un patron,
      deux salons) est notée et ne revient plus.
   2. fusionner() — garde une fiche, range l'autre (motif « doublon ») et lui
      rattache tout : le passage en cours, les rendez-vous, les champs que la
      fiche gardée n'avait pas, son propriétaire si la gardée est libre.
      L'historique de la fiche rangée reste où il est et se lit depuis la
      fiche gardée (colonne fusionne_dans). Jamais deux clients Odoo
      différents : ce ne sont pas des doublons, ce sont deux sociétés.
   3. lot() — la même action sur une sélection : attribuer, retirer avec un
      motif, exclure de la prospection (ou y remettre).

   Règle de la maison : rien ne s'efface. Tout passe au journal.
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { texte } from "./_carnet.js";
import { transferer, archiver, MOTIFS_RETRAIT } from "./_carnet_salons.js";

/** Le schéma (palier 9, voir _carnet.js). */
export function schema(db) {
  return [
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_pas_doublon (" +
      "a TEXT NOT NULL, b TEXT NOT NULL, par TEXT, le TEXT, PRIMARY KEY (a, b))"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_fusion ON carnet_salons (fusionne_dans)"),
  ];
}

/* ---------- les clés de rapprochement ---------- */

function sansAccents(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
}
function cleNom(s) {
  return sansAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
/** Un téléphone ramené à ses 9 derniers chiffres, indicatif belge ou
 *  français retiré : « +32 470 11 22 33 » et « 0470/11.22.33 » se rejoignent. */
export function cleTel(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (!d) return "";
  d = d.replace(/^00/, "");
  if (/^(32|33|352)\d{8,}$/.test(d)) d = d.replace(/^(32|33|352)/, "");
  d = d.replace(/^0+/, "");
  return d.length >= 8 ? d.slice(-9) : "";
}

const RAISONS = { tel: "même téléphone", bce: "même numéro d'entreprise", nom: "même nom dans la même ville", adresse: "même adresse" };

/**
 * Les paires probables, les plus sûres d'abord (téléphone, numéro
 * d'entreprise, puis nom et adresse). Au plus `limite` paires.
 */
export async function doublons(db, limite = 200) {
  const r = await db.prepare(
    "SELECT id, nom, adresse, cp, ville, tel, email, bce, odoo_id, statut, origine, suivi_par, cree_le " +
    "FROM carnet_salons WHERE archive_le IS NULL"
  ).all();
  const salons = (r && r.results) || [];
  const ecartees = new Set(((await db.prepare("SELECT a, b FROM carnet_pas_doublon").all()).results || [])
    .map((p) => [p.a, p.b].sort().join("|")));

  const groupes = { tel: {}, bce: {}, nom: {}, adresse: {} };
  for (const s of salons) {
    const cles = {
      tel: cleTel(s.tel),
      bce: String(s.bce || "").replace(/\D/g, ""),
      nom: cleNom(s.nom) && cleNom(s.ville) ? cleNom(s.nom) + "|" + cleNom(s.ville) : "",
      adresse: cleNom(s.adresse).length >= 6 && s.cp ? cleNom(s.adresse) + "|" + String(s.cp).replace(/\s/g, "") : "",
    };
    for (const k of Object.keys(cles)) if (cles[k]) (groupes[k][cles[k]] = groupes[k][cles[k]] || []).push(s);
  }

  const paires = new Map();
  for (const k of ["tel", "bce", "nom", "adresse"]) {
    for (const liste of Object.values(groupes[k])) {
      if (liste.length < 2 || liste.length > 8) continue;      // au-delà : un réseau, pas un doublon
      for (let i = 0; i < liste.length; i++) {
        for (let j = i + 1; j < liste.length; j++) {
          const [a, b] = [liste[i], liste[j]].sort((x, y) => String(x.id).localeCompare(String(y.id)));
          const cle = a.id + "|" + b.id;
          if (ecartees.has(cle)) continue;
          const p = paires.get(cle) || { a, b, raisons: [], rang: 9 };
          if (!p.raisons.includes(RAISONS[k])) p.raisons.push(RAISONS[k]);
          p.rang = Math.min(p.rang, ["tel", "bce", "nom", "adresse"].indexOf(k));
          paires.set(cle, p);
        }
      }
    }
  }
  return [...paires.values()]
    .sort((x, y) => x.rang - y.rang || y.raisons.length - x.raisons.length || String(x.a.nom).localeCompare(String(y.a.nom)))
    .slice(0, Math.max(1, Math.min(500, limite)))
    .map((p) => ({
      a: p.a, b: p.b, raison: p.raisons.join(", "),
      fusionnable: !(p.a.odoo_id && p.b.odoo_id && Number(p.a.odoo_id) !== Number(p.b.odoo_id)),
    }));
}

/** « Pas un doublon » : la paire est notée et ne revient plus. */
export async function pasDoublon(db, corps, par) {
  const [a, b] = [texte(corps.a, 80), texte(corps.b, 80)].sort();
  if (!a || !b || a === b) return { erreur: "Deux fiches différentes, s'il te plaît.", statut: 400 };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO carnet_pas_doublon (a, b, par, le) VALUES (?1, ?2, ?3, ?4)").bind(a, b, par, maintenant),
    noter(db, par, "salon", a, "pas-doublon", null, { avec: b }),
  ]);
  return { ok: true };
}

/* Les champs qu'une fiche gardée reprend de l'autre quand elle ne les a pas. */
const A_COMPLETER = ["adresse", "cp", "ville", "pays", "tel", "email", "site", "instagram", "contact", "marques",
  "odoo_id", "bce", "google_id", "lat", "lng", "zone", "bassin", "precision", "secteur",
  "dernier_achat", "nb_commandes", "ca12", "etape", "interet", "type", "commercial"];
const vide = (x) => x === null || x === undefined || x === "";

/** Fusionner deux fiches : `garder` reste, `retirer` est rangée et rattachée. */
export async function fusionner(db, corps, par) {
  const idG = texte(corps.garder, 80), idR = texte(corps.retirer, 80);
  if (!idG || !idR || idG === idR) return { erreur: "Choisis la fiche à garder et celle à ranger.", statut: 400 };
  const [g, r] = await Promise.all([
    db.prepare("SELECT * FROM carnet_salons WHERE id = ?1").bind(idG).first(),
    db.prepare("SELECT * FROM carnet_salons WHERE id = ?1").bind(idR).first(),
  ]);
  if (!g || !r) return { erreur: "Fiche introuvable.", statut: 404 };
  if (g.archive_le || r.archive_le) return { erreur: "Une des deux fiches est déjà rangée.", statut: 409 };
  if (g.odoo_id && r.odoo_id && Number(g.odoo_id) !== Number(r.odoo_id)) {
    return { erreur: "Ce sont deux clients différents dans Odoo : on ne les fusionne pas.", statut: 409 };
  }

  const c = {};
  for (const k of A_COMPLETER) if (vide(g[k]) && !vide(r[k])) c[k] = r[k];
  if (!vide(r.notes)) c.notes = vide(g.notes) ? r.notes : g.notes + "\n— repris de la fiche fusionnée : " + r.notes;
  if (r.statut === "client" && g.statut !== "client") c.statut = "client";
  if (!g.suivi_par && r.suivi_par) { c.suivi_par = r.suivi_par; c.suivi_le = r.suivi_le || new Date().toISOString(); }

  const maintenant = new Date().toISOString();
  const [vG, vR] = await Promise.all([
    db.prepare("SELECT salon FROM carnet_visites WHERE salon = ?1").bind(idG).first(),
    db.prepare("SELECT salon FROM carnet_visites WHERE salon = ?1").bind(idR).first(),
  ]);
  const cles = Object.keys(c);
  const lignes = [];
  if (cles.length) {
    lignes.push(db.prepare("UPDATE carnet_salons SET " + cles.map((k, i) => k + " = ?" + (i + 2)).join(", ") +
      ", maj = ?" + (cles.length + 2) + " WHERE id = ?1").bind(idG, ...cles.map((k) => c[k]), maintenant));
  }
  /* Le passage en cours suit la fiche gardée, si elle n'en a pas. */
  if (vR && !vG) lignes.push(db.prepare("UPDATE carnet_visites SET salon = ?2 WHERE salon = ?1").bind(idR, idG));
  lignes.push(db.prepare("UPDATE carnet_rdv SET salon_id = ?2 WHERE salon_id = ?1").bind(idR, idG));
  lignes.push(db.prepare(
    "UPDATE carnet_salons SET archive_le = ?2, archive_motif = 'doublon', archive_par = ?3, fusionne_dans = ?4, maj = ?2 WHERE id = ?1"
  ).bind(idR, maintenant, par, idG));
  lignes.push(noter(db, par, "salon", idG, "fusion", Object.fromEntries(cles.map((k) => [k, g[k] === undefined ? null : g[k]])),
    { ...c, fusionne: idR, nom_fusionne: r.nom }));
  lignes.push(noter(db, par, "salon", idR, "fusion", { archive_le: null }, { fusionne_dans: idG, archive_motif: "doublon" }));
  await db.batch(lignes);
  return { ok: true, complete: cles };
}

/** Exclure de la prospection : le salon sort de la carte et du tri, mais
 *  reste dans la base et se retrouve en cherchant. */
async function exclure(db, id, par, oui) {
  const avant = await db.prepare("SELECT id, exclu_le FROM carnet_salons WHERE id = ?1").bind(id).first();
  if (!avant) return { erreur: "Salon inconnu.", statut: 404 };
  if (!!avant.exclu_le === oui) return { ok: true };
  const maintenant = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE carnet_salons SET exclu_le = ?2, exclu_par = ?3, maj = ?4 WHERE id = ?1")
      .bind(id, oui ? maintenant : null, oui ? par : null, maintenant),
    noter(db, par, "salon", id, oui ? "exclure" : "inclure", { exclu_le: avant.exclu_le || null }, { exclu_le: oui ? maintenant : null }),
  ]);
  return { ok: true };
}

const MAX_LOT = 200;

/** La même action sur une sélection de salons (direction). */
export async function lot(db, corps, par) {
  const ids = Array.isArray(corps.ids) ? [...new Set(corps.ids.map((x) => texte(x, 80)).filter(Boolean))] : [];
  if (!ids.length) return { erreur: "Aucun salon choisi.", statut: 400 };
  if (ids.length > MAX_LOT) return { erreur: "Pas plus de " + MAX_LOT + " salons à la fois.", statut: 400 };
  const op = String(corps.op || "");
  let geste;
  if (op === "attribuer") geste = (id) => transferer(db, { id, membre_id: corps.membre_id || "" }, par);
  else if (op === "retirer") {
    if (!MOTIFS_RETRAIT[String(corps.motif || "")]) return { erreur: "Motif inconnu.", statut: 400 };
    geste = (id) => archiver(db, id, par, corps.motif, true);
  } else if (op === "exclure") geste = (id) => exclure(db, id, par, true);
  else if (op === "inclure") geste = (id) => exclure(db, id, par, false);
  else return { erreur: "Action inconnue.", statut: 400 };
  let faits = 0;
  const erreurs = [];
  for (const id of ids) {
    const r = await geste(id);
    if (r && r.erreur) erreurs.push({ id, erreur: r.erreur }); else faits++;
  }
  return { faits, erreurs };
}
