/* ==========================================================================
   LE RATTRAPAGE DES ÉTIQUETTES — aucune commande ne reste sans étiquette.

   Décidé le 3 décembre 2026 après S00589 (adresse trop longue pour Mondial
   Relay, étiquette jamais créée, découverte par Dilhan) : « si une étiquette
   n'est pas sortie, tu dois trouver une solution et la sortir ».

   Toutes les 3 minutes (horloge : la page « Imprimante NBD » du Dell, qui
   interroge le site toutes les 20 s, et les visiteurs du site), le site
   cherche :
     A. les commandes PAYÉES sur le site depuis le lancement sans suivi sur
        leur bon ;
     B. les bons de sortie VALIDÉS dans Odoo sans suivi.
   Pour chacune il refait l'étiquette par le chemin normal (relais ou
   domicile, mêmes règles), la note sur le bon et l'envoie à l'imprimante.

   Garde-fous :
   - jamais de double étiquette : avant d'en acheter une, on demande à
     SendCloud s'il existe déjà un envoi pour ce numéro de commande ; si oui,
     on reprend ses suivis au lieu d'en créer un autre ;
   - les cas voulus sans étiquette (livraison par NBD, retrait) sont notés
     une fois et laissés tranquilles ;
   - trois échecs sur la même commande = un e-mail à contact@nishman.be, une
     note sur le bon, et on arrête d'acheter (pas de boucle de dépenses).
   ========================================================================== */

import { configure as configureOdoo, appel } from "./_odoo.js";
import { configureSendcloud, appelSendcloud3 } from "./_sendcloud.js";
import { reexpedier } from "./_apres_paiement.js";
import { etiqueterBon } from "./_etiquette_bon.js";
import { ajouterImpression } from "./_impressions.js";
import { noterIncident } from "./_incidents.js";

const DEPUIS_LANCEMENT = "2026-12-03T09:00:00Z"; // avant : traité à la main
const VOLONTAIRE = /NBD|main propre|retrait|enl[eè]vement|déjà|deja|pas un bon|pas encore validé|saisie en devis/i;
const MAX_ESSAIS = 3;

async function tables(db) {
  await db.exec("CREATE TABLE IF NOT EXISTS rattrapage (cle TEXT PRIMARY KEY, statut TEXT, essais INTEGER DEFAULT 0, motif TEXT, le TEXT)");
  await db.exec("CREATE TABLE IF NOT EXISTS vigie (cle TEXT PRIMARY KEY, le TEXT, etat TEXT, detail TEXT)");
}

async function prendre(db, minutes) {
  const maintenant = new Date().toISOString();
  const seuil = new Date(Date.now() - minutes * 60000).toISOString();
  const r = await db.prepare("INSERT INTO vigie (cle, le) VALUES ('rattrapage-etiquettes', ?1) " +
    "ON CONFLICT(cle) DO UPDATE SET le = ?1 WHERE vigie.le < ?2").bind(maintenant, seuil).run();
  return !!(r && r.meta && r.meta.changes);
}

async function lire(db, cle) {
  return await db.prepare("SELECT * FROM rattrapage WHERE cle = ?").bind(cle).first();
}
async function noter(db, cle, statut, motif, plusUn) {
  await db.prepare("INSERT INTO rattrapage (cle, statut, essais, motif, le) VALUES (?1, ?2, ?3, ?4, ?5) " +
    "ON CONFLICT(cle) DO UPDATE SET statut = ?2, essais = rattrapage.essais + ?3, motif = ?4, le = ?5")
    .bind(cle, statut, plusUn ? 1 : 0, String(motif || "").slice(0, 300), new Date().toISOString()).run();
}

/** Un envoi SendCloud existe-t-il déjà pour l'un de ces numéros ? → suivis */
async function envoiExistant(env, numeros) {
  for (const n of numeros.filter(Boolean)) {
    try {
      const d = await appelSendcloud3(env, "/shipments?order_number=" + encodeURIComponent(n), {});
      for (const s of (d && d.data) || []) {
        const colis = (s.parcels || []).filter((p) => !/cancel/i.test(String(p.status && p.status.code)));
        if (colis.length) return { envoiId: s.id, suivis: colis.map((p) => p.tracking_number).filter(Boolean) };
      }
    } catch (e) { /* on ne bloque pas sur une recherche ratée */ }
  }
  return null;
}

async function alerter(env, cle, bonId, motif) {
  try { await noterIncident(env.DB, { etape: "expedition", cause: "serveur", detail: cle + " : ÉTIQUETTE TOUJOURS PAS CRÉÉE — " + motif }); } catch (e) {}
  if (bonId) {
    try { await appel(env, "stock.picking", "message_post", [[bonId]], { body: "ÉTIQUETTE NON CRÉÉE après 3 essais automatiques : " + motif + ". Claude est prévenu." }); } catch (e) {}
  }
  try {
    const id = await appel(env, "mail.mail", "create", [{
      subject: "⚠ Étiquette impossible à créer : " + cle,
      email_from: '"Vigie nishman.be" <contact@nishman.be>', email_to: "contact@nishman.be",
      body_html: "<p>Le site a essayé 3 fois de créer l'étiquette de <b>" + cle + "</b> sans y arriver.</p><p>Motif : " +
        String(motif).replace(/[<>&]/g, "") + "</p><p>Claude est chargé de la régler ; en attendant, elle peut être faite à la main dans SendCloud.</p>",
      auto_delete: false }], {});
    await appel(env, "mail.mail", "send", [[id]], {});
  } catch (e) {}
}

// Panne du transporteur (bpost, 18/12 au soir : « problème de connexion avec
// le serveur du transporteur », envoi créé sans suivi) : ce n'est pas la
// commande qui est en cause. On réessaie toutes les 30 min pendant 48 h au
// lieu d'abandonner au 3e essai ; l'alerte ne part qu'au bout de 48 h.
const PANNE = /connexion|sans num[ée]ro de suivi|ANNOUNCEMENT_FAILED|timeout|indisponible|unavailable/i;
const PANNE_PAUSE_MIN = 30, PANNE_MAX_H = 48;

async function traiterEchec(env, cle, nom, bonId, motif) {
  const avant = await lire(env.DB, cle);
  if (PANNE.test(String(motif || ""))) {
    const debut = avant && avant.statut === "panne_transporteur" && /^\d{4}-/.test(String(avant.motif || "").slice(0, 24))
      ? Date.parse(String(avant.motif).slice(0, 24)) : Date.now();
    if (Date.now() - debut < PANNE_MAX_H * 3600000) {
      await noter(env.DB, cle, "panne_transporteur", new Date(debut).toISOString() + " " + motif, false);
      return;
    }
  }
  const essais = ((avant && avant.essais) || 0) + 1;
  await noter(env.DB, cle, essais >= MAX_ESSAIS ? "alerte" : "a_refaire", motif, true);
  if (essais === MAX_ESSAIS) await alerter(env, nom, bonId, motif);
}

const GRACE_MIN = 10;

export async function rattraper(env) {
  const db = env.DB;
  const bilan = { faits: [], ignores: [], echecs: [] };
  if (!db || !configureOdoo(env) || !configureSendcloud(env)) return bilan;
  await tables(db);

  // A. Commandes payées sur le site.
  const payees = await db.prepare("SELECT * FROM paiements WHERE statut = 'paye' AND odoo_order_id IS NOT NULL AND cree_le >= ? ORDER BY cree_le")
    .bind(DEPUIS_LANCEMENT).all();
  const commandesDuSite = new Set();
  for (const p of (payees.results || [])) {
    commandesDuSite.add(Number(p.odoo_order_id));
    const cle = "cmd:" + p.odoo_order_id;
    const etat = await lire(db, cle);
    if (etat && /fait|ignore|alerte/.test(etat.statut)) continue;
    if (etat && etat.statut === "panne_transporteur" && Date.now() - Date.parse(etat.le) < PANNE_PAUSE_MIN * 60000) continue;
    // DÉLAI DE GRÂCE (S00623, 5/12) : payée à 19 h 05, la commande avait son
    // étiquette en route par le paiement quand le rattrapage est passé trois
    // secondes plus tard. Le bon n'avait pas encore de suivi, SendCloud pas
    // encore d'envoi : le rattrapage en a acheté un second. 6 étiquettes au
    // lieu de 3. On ne rattrape donc qu'une commande dont le paiement est
    // calme depuis GRACE_MIN minutes : le chemin normal a fini, ou a échoué.
    const dernier = Math.max(Date.parse(p.cree_le || 0) || 0, Date.parse(p.vu_le || 0) || 0);
    if (Date.now() - dernier < GRACE_MIN * 60000) continue;
    try {
      const bons = await appel(env, "stock.picking", "search_read",
        [[["sale_id", "=", Number(p.odoo_order_id)], ["picking_type_code", "=", "outgoing"], ["state", "!=", "cancel"]],
         ["id", "name", "carrier_tracking_ref"]], { limit: 5 });
      if (!bons.length) continue; // bon pas encore créé : on repassera
      if (bons.some((b) => b.carrier_tracking_ref)) { await noter(db, cle, "fait", "suivi présent"); continue; }
      const existe = await envoiExistant(env, [p.ref, p.odoo_nom]);
      if (existe && existe.suivis.length) {
        await appel(env, "stock.picking", "write", [[bons[0].id], { carrier_tracking_ref: existe.suivis.join(", ") }], {});
        await ajouterImpression(db, { ref: (p.ref || "") + " " + bons[0].name, bonId: bons[0].id, envoiId: existe.envoiId, origine: "rattrapage" });
        await noter(db, cle, "fait", "envoi SendCloud existant repris");
        bilan.faits.push(p.odoo_nom + " (envoi existant)");
        continue;
      }
      const r = await reexpedier(env, p);
      if (r.suivi) { await noter(db, cle, "fait", "étiquette " + r.suivi); bilan.faits.push(p.odoo_nom + " " + r.suivi); continue; }
      const motif = r.journal.map((l) => l.detail || "").join(" ; ") || "aucune étiquette";
      if (VOLONTAIRE.test(motif)) { await noter(db, cle, "ignore", motif); bilan.ignores.push(p.odoo_nom); }
      else { await traiterEchec(env, cle, p.odoo_nom || cle, bons[0].id, motif); bilan.echecs.push(p.odoo_nom + " : " + motif); }
    } catch (e) {
      await traiterEchec(env, cle, p.odoo_nom || cle, null, String((e && e.message) || e).slice(0, 240));
      bilan.echecs.push(p.odoo_nom + " : " + String((e && e.message) || e).slice(0, 120));
    }
  }

  // B. Bons de sortie validés dans Odoo, sans suivi.
  const bons = await appel(env, "stock.picking", "search_read",
    [[["picking_type_code", "=", "outgoing"], ["state", "=", "done"], ["carrier_tracking_ref", "=", false],
      ["date_done", ">=", DEPUIS_LANCEMENT.replace("T", " ").replace("Z", "")]],
     ["id", "name", "origin", "sale_id", "date_done"]], { limit: 40 });
  for (const b of bons || []) {
    if (b.sale_id && commandesDuSite.has(b.sale_id[0])) continue; // traité en A
    // Même délai de grâce : la règle Odoo de validation est peut-être en train
    // de créer l'étiquette de ce bon.
    if (b.date_done && Date.now() - Date.parse(String(b.date_done).replace(" ", "T") + "Z") < GRACE_MIN * 60000) continue;
    const cle = "bon:" + b.id;
    const etat = await lire(db, cle);
    if (etat && /fait|ignore|alerte/.test(etat.statut)) continue;
    if (etat && etat.statut === "panne_transporteur" && Date.now() - Date.parse(etat.le) < PANNE_PAUSE_MIN * 60000) continue;
    try {
      const existe = await envoiExistant(env, [(b.origin ? b.origin + " " : "") + b.name, b.origin]);
      if (existe && existe.suivis.length) {
        await appel(env, "stock.picking", "write", [[b.id], { carrier_tracking_ref: existe.suivis.join(", "), carrier_id: false }], {});
        await noter(db, cle, "fait", "envoi SendCloud existant repris");
        bilan.faits.push(b.name + " (envoi existant)");
        continue;
      }
      const r = await etiqueterBon(env, b.id);
      if (r.fait) { await noter(db, cle, "fait", "étiquette " + r.suivi); bilan.faits.push(b.name + " " + r.suivi); }
      else if (VOLONTAIRE.test(r.motif)) { await noter(db, cle, "ignore", r.motif); bilan.ignores.push(b.name); }
      else { await traiterEchec(env, cle, b.name, b.id, r.motif); bilan.echecs.push(b.name + " : " + r.motif); }
    } catch (e) {
      await traiterEchec(env, cle, b.name, b.id, String((e && e.message) || e).slice(0, 240));
      bilan.echecs.push(b.name + " : " + String((e && e.message) || e).slice(0, 120));
    }
  }
  return bilan;
}

/** Au plus une passe toutes les 3 minutes. Ne lève jamais. */
export async function rattraperSiDu(env) {
  try {
    if (!env.DB) return null;
    await tables(env.DB);
    if (!(await prendre(env.DB, 3))) return null;
    return await rattraper(env);
  } catch (e) { return null; }
}
