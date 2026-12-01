/* ==========================================================================
   L'ÉQUIPE DU CARNET — qui entre, avec quel code, et qui le décide.

   La direction ajoute une personne, lui donne un poste, et reçoit un code
   à six chiffres qu'elle lui transmet de vive voix ou par message. Ce code
   n'est montré QU'UNE FOIS, à la création ; ensuite on n'en voit plus que
   l'existence. Un code perdu ne se relit pas, il se remplace — et le
   remplacer ferme toutes les sessions ouvertes avec l'ancien.

   Couper un accès ferme aussi ses sessions sur le champ : sans cela, un
   téléphone resté connecté continuerait de lire le fichier commercial
   pendant trois mois.

   Rien ne s'efface : une personne qui part est coupée, ses notes restent
   signées de son nom.
   ========================================================================== */

import { noter } from "./_carnet_journal.js";
import { joindreRegions } from "./_carnet_regions.js";
import { texte } from "./_carnet.js";

export const POSTES = ["commercial", "depot", "bureau", "direction"];

/** Un code à six chiffres que personne n'a. */
export async function genererCode(db) {
  for (let essai = 0; essai < 50; essai++) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
    const code = String(n).padStart(6, "0");
    const pris = await db.prepare("SELECT 1 AS x FROM carnet_membres WHERE code = ?1").bind(code).first();
    if (!pris) return code;
  }
  throw new Error("Impossible de trouver un code libre.");
}

function nouvelId() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return "m" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function champs(corps) {
  const c = {};
  if ("nom" in corps) c.nom = texte(corps.nom, 80);
  if ("poste" in corps) c.poste = POSTES.indexOf(String(corps.poste)) >= 0 ? String(corps.poste) : "commercial";
  if ("secteur" in corps) c.secteur = joindreRegions(corps.secteur);
  if ("couleur" in corps) c.couleur = /^#[0-9a-fA-F]{6}$/.test(String(corps.couleur || "")) ? String(corps.couleur) : "";
  if ("email" in corps) c.email = texte(corps.email, 120);
  if ("domicile" in corps) c.domicile = texte(corps.domicile, 200);
  return c;
}

/** La liste vue par la direction. Jamais le code. */
export async function liste(db) {
  const r = await db.prepare(
    "SELECT id, nom, poste, secteur, couleur, email, domicile, actif, cree_le, archive_le " +
    "FROM carnet_membres ORDER BY actif DESC, nom"
  ).all();
  return ((r && r.results) || []).map((m) => ({ ...m, actif: Number(m.actif) === 1 }));
}

async function lireMembre(db, id) {
  return db.prepare(
    "SELECT id, nom, poste, secteur, couleur, email, domicile, actif, code FROM carnet_membres WHERE id = ?1"
  ).bind(String(id || "")).first();
}
function sansCode(m) { if (!m) return m; const { code, ...reste } = m; return reste; }

export async function ajouter(db, corps, par) {
  const c = champs(corps);
  if (!c.nom) return { erreur: "Nom manquant.", statut: 400 };
  const id = nouvelId();
  const code = await genererCode(db);
  const maintenant = new Date().toISOString();
  const apres = { id, nom: c.nom, poste: c.poste || "commercial", secteur: c.secteur || "",
                  couleur: c.couleur || "", email: c.email || "", domicile: c.domicile || "" };
  await db.batch([
    db.prepare(
      "INSERT INTO carnet_membres (code, nom, secteur, actif, cree_le, id, poste, couleur, email, domicile) " +
      "VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7, ?8, ?9)"
    ).bind(code, apres.nom, apres.secteur, maintenant, id, apres.poste, apres.couleur, apres.email, apres.domicile),
    noter(db, par, "membre", id, "ajout", null, apres),
  ]);
  return { id, code };
}

export async function modifier(db, corps, par) {
  const avant = await lireMembre(db, corps.id);
  if (!avant) return { erreur: "Membre inconnu.", statut: 404 };
  const c = champs(corps);
  const cles = Object.keys(c).filter((k) => k !== "nom" || c.nom);
  if (!cles.length) return { ok: true };
  const sets = cles.map((k, i) => k + " = ?" + (i + 2));
  await db.batch([
    db.prepare("UPDATE carnet_membres SET " + sets.join(", ") + " WHERE id = ?1")
      .bind(avant.id, ...cles.map((k) => c[k])),
    noter(db, par, "membre", avant.id, "modif", sansCode(avant), { ...sansCode(avant), ...c }),
  ]);
  return { ok: true };
}

export async function couper(db, id, par) {
  const m = await lireMembre(db, id);
  if (!m) return { erreur: "Membre inconnu.", statut: 404 };
  await db.batch([
    db.prepare("UPDATE carnet_membres SET actif = 0 WHERE id = ?1").bind(m.id),
    db.prepare("DELETE FROM carnet_sessions WHERE code = ?1").bind(m.code),
    noter(db, par, "membre", m.id, "couper", { actif: true }, { actif: false }),
  ]);
  return { ok: true };
}

export async function reactiver(db, id, par) {
  const m = await lireMembre(db, id);
  if (!m) return { erreur: "Membre inconnu.", statut: 404 };
  await db.batch([
    db.prepare("UPDATE carnet_membres SET actif = 1, archive_le = NULL WHERE id = ?1").bind(m.id),
    noter(db, par, "membre", m.id, "reactiver", { actif: false }, { actif: true }),
  ]);
  return { ok: true };
}

export async function nouveauCode(db, id, par) {
  const m = await lireMembre(db, id);
  if (!m) return { erreur: "Membre inconnu.", statut: 404 };
  const code = await genererCode(db);
  await db.batch([
    db.prepare("DELETE FROM carnet_sessions WHERE code = ?1").bind(m.code),
    db.prepare("UPDATE carnet_membres SET code = ?2 WHERE id = ?1").bind(m.id, code),
    noter(db, par, "membre", m.id, "nouveau-code", null, null),
  ]);
  return { code };
}
