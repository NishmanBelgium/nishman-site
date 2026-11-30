/* ==========================================================================
   /api/carnet-import — la porte par laquelle Claude remplit la base salons.

   Claude prépare hors du site (jamais dans ce dépôt public) des lots de
   salons : anciens CRM, clients Odoo, nouvelles entreprises des registres,
   fiches enrichies. Il les dépose dans le Drive de NBD ; le veilleur
   (Google Apps Script) les lit et les envoie ici, avec la clé de service.

   Aucune session humaine n'ouvre cette porte, et aucun humain n'en a
   besoin : sans la clé « x-cle-veilleur », la réponse est 404.

   Chaque élément du lot :
     { id, nouveau, champs: {…}, relance: { date, note }, journal: { le, note, statut } }

   - nouveau = true  : le salon est créé (son id vient du lot) ;
   - nouveau = false : le salon existe ; on ne REMPLIT que les cases vides.
     Une information saisie par l'équipe n'est jamais écrasée par un import.
   - relance : posée seulement si le salon n'a pas déjà un état de visite —
     un passage noté sur le terrain vaut plus qu'une vieille relance de CRM.
   - journal : une ligne « import », signée « claude », datée du jour où
     l'information a été notée à l'époque quand on le sait.
   ========================================================================== */

import { json } from "../_commun.js";
import { cleDeService } from "../_cle_service.js";
import { tables, texte } from "../_carnet.js";
import { STATUTS_SALON, ETAPES } from "../_carnet_salons.js";
import { noter } from "../_carnet_journal.js";

const MAX_LOT = 100;
const CHAMPS = {
  nom: 120, adresse: 160, cp: 12, ville: 80, pays: 2, tel: 40, email: 120, site: 200, instagram: 120,
  type: 40, secteur: 60, contact: 120, marques: 200, notes: 4000, origine: 40, commercial: 80,
  dernier_achat: 10, bce: 20, zone: 80, bassin: 80, precision: 10,
};
const NOMBRES = { ca12: [0, 1e7], interet: [0, 10], nb_commandes: [0, 1e5], lat: [-90, 90], lng: [-180, 180], odoo_id: [0, 1e9] };

function nettoyer(champs) {
  const c = {};
  for (const [k, max] of Object.entries(CHAMPS)) {
    if (champs[k] != null && String(champs[k]).trim() !== "") c[k] = texte(champs[k], max);
  }
  for (const [k, [min, max]] of Object.entries(NOMBRES)) {
    const n = Number(champs[k]);
    if (champs[k] != null && champs[k] !== "" && isFinite(n) && n >= min && n <= max) c[k] = n;
  }
  if (champs.statut && STATUTS_SALON.indexOf(String(champs.statut)) >= 0) c.statut = String(champs.statut);
  if (champs.etape && ETAPES.indexOf(String(champs.etape)) >= 0) c.etape = String(champs.etape);
  return c;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function onRequestPost({ request, env }) {
  if (!cleDeService(request, env)) return json({ ok: false }, 404);
  if (!env.DB) return json({ ok: false, raison: "base" }, 503);
  await tables(env.DB);
  let corps;
  try { corps = await request.json(); } catch (e) { return json({ ok: false, raison: "corps" }, 400); }
  const lot = Array.isArray(corps && corps.lot) ? corps.lot : null;
  if (!lot || !lot.length || lot.length > MAX_LOT) return json({ ok: false, raison: "lot", max: MAX_LOT }, 400);

  const db = env.DB;
  const maintenant = new Date().toISOString();
  let crees = 0, completes = 0, relances = 0, refuses = 0;
  const ops = [];
  /* Un salon créé plus haut dans le même lot n'est pas encore en base au
   * moment où l'on traite la suite : on s'en souvient ici. (Manqué au
   * premier import du 30/11 : 5 compléments refusés pour cette raison.) */
  const creesIci = new Set();
  for (const el of lot) {
    const id = texte(el && el.id, 80);
    const c = nettoyer((el && el.champs) || {});
    if (!id || !/^[a-z0-9_-]+$/i.test(id)) { refuses++; continue; }
    const existe = creesIci.has(id) || await db.prepare("SELECT id FROM carnet_salons WHERE id = ?1").bind(id).first();
    if (el.nouveau && !existe) {
      if (!c.nom) { refuses++; continue; }
      const cles = Object.keys(c);
      ops.push(db.prepare(
        "INSERT INTO carnet_salons (id, " + cles.join(", ") + ", statut, sources, cree_le, maj) VALUES (?1, " +
        cles.map((_, i) => "?" + (i + 2)).join(", ") + ", ?" + (cles.length + 2) + ", ?" + (cles.length + 3) +
        ", ?" + (cles.length + 4) + ", ?" + (cles.length + 4) + ")"
      ).bind(id, ...cles.map((k) => c[k]), c.statut || "prospect",
             JSON.stringify({ import: { le: maintenant, origine: c.origine || "" } }), maintenant));
      ops.push(noter(db, "claude", "salon", id, "import", null, c, { le: maintenant }));
      creesIci.add(id);
      crees++;
    } else if (existe) {
      /* On ne remplit que le vide. Le statut « client » gagne toujours sur
       * « prospect » : un import Odoo qui sait qu'il a commandé a raison. */
      const cles = Object.keys(c).filter((k) => k !== "statut");
      if (cles.length) {
        ops.push(db.prepare(
          "UPDATE carnet_salons SET " + cles.map((k, i) => k + " = COALESCE(NULLIF(" + k + ", ''), ?" + (i + 2) + ")").join(", ") +
          ", maj = ?" + (cles.length + 2) + " WHERE id = ?1"
        ).bind(id, ...cles.map((k) => c[k]), maintenant));
      }
      if (c.statut === "client") ops.push(db.prepare("UPDATE carnet_salons SET statut = 'client' WHERE id = ?1 AND statut = 'prospect'").bind(id));
      ops.push(noter(db, "claude", "salon", id, "import", null, c, { le: maintenant }));
      completes++;
    } else { refuses++; continue; }

    if (el.journal && (el.journal.note || el.journal.statut)) {
      const le = DATE.test(String(el.journal.le || "").slice(0, 10)) ? String(el.journal.le) : maintenant;
      ops.push(noter(db, "claude", "salon", id, "historique", null, null,
        { le, note: texte(el.journal.note, 2000), statut: texte(el.journal.statut, 40) }));
    }
    if (el.relance && DATE.test(String(el.relance.date || ""))) {
      ops.push(db.prepare(
        "INSERT OR IGNORE INTO carnet_visites (salon, statut, note, relance, par, le) VALUES (?1, 'rl', ?2, ?3, 'claude', ?4)"
      ).bind(id, texte(el.relance.note, 2000), el.relance.date, maintenant));
      relances++;
    }
  }
  if (ops.length) await db.batch(ops);
  return json({ ok: true, crees, completes, relances, refuses });
}

export async function onRequest() {
  return json({ ok: false }, 404);
}
