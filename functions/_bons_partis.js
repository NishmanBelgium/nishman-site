/* ==========================================================================
   LES BONS PARTIS — un colis pris en charge par le transporteur valide son
   bon de sortie dans Odoo.

   Demandé par Dilhan le 10 décembre 2026 : les bons de livraison se créent
   à la confirmation de la commande, mais restent « Prêt » dans Odoo tant
   que quelqu'un ne clique pas sur Valider. La file grossit (30 bons ouverts
   ce soir-là), le stock ne bouge pas, les documents ne partent pas.
   SendCloud sait, lui, quand le colis est parti.

   Toutes les 30 minutes (même horloge que le rattrapage des étiquettes : la
   page « Imprimante NBD » qui interroge le site toutes les 20 s), le site :
     1. lit dans Odoo les bons de sortie prêts qui portent un suivi ;
     2. demande à SendCloud le suivi de chaque colis ;
     3. si TOUS les colis du bon ont un événement du transporteur (déposé,
        en transit, livré…), et que tout le bon est réservé, il le valide.

   Garde-fous :
   - jamais d'achat d'étiquette : le bon porte déjà son suivi, donc la règle
     « Étiquette à la validation du bon » répond « déjà étiqueté » ; et un bon
     dont le transporteur Odoo achèterait à la validation (SendCloud en
     « rate_and_ship ») est laissé de côté ;
   - jamais de reliquat : un bon pas entièrement réservé n'est pas validé ;
     il est noté (table bons_partis, statut « reliquat ») et laissé à NBD ;
   - un bon déjà noté ne reçoit sa note dans Odoo qu'une fois ;
   - ESSAI = true : on journalise ce qu'on ferait, sans rien valider.
   ========================================================================== */

import { configure as configureOdoo, appel } from "./_odoo.js";
import { configureSendcloud, appelSendcloud3 } from "./_sendcloud.js";

export const ESSAI = false; // essai à blanc du 10/12 21 h 58 : 27 bons vus, 20 partis, 7 pas encore, 0 erreur — vérifié sur deux suivis
const MINUTES = 30;

async function tables(db) {
  await db.exec("CREATE TABLE IF NOT EXISTS bons_partis (bon_id INTEGER PRIMARY KEY, nom TEXT, origine TEXT, statut TEXT, motif TEXT, le TEXT)");
  await db.exec("CREATE TABLE IF NOT EXISTS vigie (cle TEXT PRIMARY KEY, le TEXT, etat TEXT, detail TEXT)");
}

async function prendre(db, minutes) {
  const maintenant = new Date().toISOString();
  const seuil = new Date(Date.now() - minutes * 60000).toISOString();
  const r = await db.prepare("INSERT INTO vigie (cle, le) VALUES ('bons-partis', ?1) " +
    "ON CONFLICT(cle) DO UPDATE SET le = ?1 WHERE vigie.le < ?2").bind(maintenant, seuil).run();
  return !!(r && r.meta && r.meta.changes);
}

async function noter(db, b, statut, motif) {
  const avant = await db.prepare("SELECT statut FROM bons_partis WHERE bon_id = ?").bind(b.id).first();
  await db.prepare("INSERT INTO bons_partis (bon_id, nom, origine, statut, motif, le) VALUES (?1, ?2, ?3, ?4, ?5, ?6) " +
    "ON CONFLICT(bon_id) DO UPDATE SET statut = ?4, motif = ?5, le = ?6")
    .bind(b.id, b.name, b.origin || "", statut, String(motif || "").slice(0, 300), new Date().toISOString()).run();
  return avant ? avant.statut : null;
}

/** Les numéros de suivi d'un bon : « a, b » ou « a,b ». */
export function suivisDuBon(ref) {
  return String(ref || "").split(/[,;\s]+/).map((s) => s.trim()).filter((s) => s.length >= 6);
}

/* Ce qui, venu du transporteur, ne prouve PAS que le colis est parti.
 *
 * 15/12/2026 — ERREUR CORRIGÉE : on acceptait n'importe quel événement
 * « carrier ». Or Mondial Relay en envoie un dès la création de l'étiquette,
 * phase « labelled » (« Parcel has been labelled »), et un « Information »
 * de phase « none ». Résultat : les bons Mondial Relay étaient validés
 * vingt minutes après le paiement, colis encore dans l'entrepôt — vu sur
 * S00754 (Benjamin Breton), validé le 13/12 à 15 h 34, jamais déposé. */
const PAS_UN_DEPART = /^$|cancel|annul|label|announc|ready|none|created|registered/i;

/** Le transporteur a-t-il le colis ? Un vrai mouvement de sa part suffit. */
export function colisParti(suivi) {
  const d = (suivi && suivi.data) || suivi || {};
  const ev = Array.isArray(d.events) ? d.events : [];
  return ev.some((e) => e && e.event_type === "carrier" && !PAS_UN_DEPART.test(String(e.phase || "")));
}

async function suiviSendcloud(env, numero) {
  return await appelSendcloud3(env, "/parcels/tracking/" + encodeURIComponent(numero), {});
}

export async function validerBonsPartis(env, opts) {
  const essai = !!((opts && opts.essai) || ESSAI);
  if (!configureOdoo(env) || !configureSendcloud(env) || !env.DB) return { fait: false, motif: "configuration" };
  await tables(env.DB);

  const transporteurs = await appel(env, "delivery.carrier", "search_read",
    [[], ["id", "delivery_type", "integration_level"]], {});
  const achete = new Set(transporteurs
    .filter((t) => t.delivery_type === "sendcloud" && t.integration_level !== "rate").map((t) => t.id));

  const bons = await appel(env, "stock.picking", "search_read",
    [[["picking_type_code", "=", "outgoing"], ["state", "=", "assigned"], ["carrier_tracking_ref", "!=", false]],
     ["id", "name", "origin", "carrier_tracking_ref", "carrier_id", "move_ids"]], { limit: 80 });

  const bilan = { essai, vus: bons.length, valides: [], aValider: [], pasPartis: 0, reliquats: [], erreurs: [] };
  for (const b of bons) {
    try {
      if (b.carrier_id && achete.has(b.carrier_id[0])) { await noter(env.DB, b, "ignore", "transporteur qui achète à la validation"); continue; }
      const nums = suivisDuBon(b.carrier_tracking_ref);
      if (!nums.length) continue;
      let partis = 0;
      for (const n of nums) {
        try { if (colisParti(await suiviSendcloud(env, n))) partis++; }
        catch (e) { bilan.erreurs.push(b.name + " " + n + " : " + String((e && e.message) || e).slice(0, 120)); }
      }
      if (partis < nums.length) { bilan.pasPartis++; continue; }

      const mv = await appel(env, "stock.move", "read", [b.move_ids, ["product_uom_qty", "quantity", "state"]], {});
      const manque = mv.filter((m) => m.state !== "cancel" && Number(m.quantity || 0) + 1e-9 < Number(m.product_uom_qty || 0));
      if (manque.length) {
        const avant = await noter(env.DB, b, "reliquat", manque.length + " ligne(s) pas entièrement réservée(s)");
        bilan.reliquats.push(b.name);
        if (!essai && avant !== "reliquat") {
          try {
            await appel(env, "stock.picking", "message_post", [[b.id]], { body:
              "Colis remis au transporteur (SendCloud), mais le bon n'est pas validé : " + manque.length +
              " ligne(s) ne sont pas entièrement réservées. Valider créerait un reliquat — à régler à la main." });
          } catch (e) { /* note facultative */ }
        }
        continue;
      }

      if (essai) { bilan.aValider.push(b.name); await noter(env.DB, b, "essai", "serait validé"); continue; }
      const r = await appel(env, "stock.picking", "button_validate", [[b.id]], {});
      if (r === true || r === null || r === undefined || (r && r.type === "ir.actions.act_window_close")) {
        bilan.valides.push(b.name);
        await noter(env.DB, b, "valide", "colis parti (" + nums.join(", ") + ")");
      } else {
        // Odoo a ouvert un assistant (reliquat, SMS…) : on n'insiste pas.
        await noter(env.DB, b, "assistant", "Odoo demande une confirmation : " + String((r && r.res_model) || "?"));
        bilan.erreurs.push(b.name + " : assistant " + String((r && r.res_model) || "?"));
      }
    } catch (e) {
      bilan.erreurs.push(b.name + " : " + String((e && e.message) || e).slice(0, 160));
    }
  }
  try {
    await env.DB.prepare("UPDATE vigie SET etat = ?1, detail = ?2 WHERE cle = 'bons-partis'")
      .bind(bilan.erreurs.length ? "erreurs" : "ok", JSON.stringify(bilan).slice(0, 1500)).run();
  } catch (e) { /* journal facultatif */ }
  return bilan;
}

/** Au plus une passe toutes les 30 minutes. Ne lève jamais. */
export async function validerBonsPartisSiDu(env) {
  try {
    if (!env.DB) return null;
    await tables(env.DB);
    if (!(await prendre(env.DB, MINUTES))) return null;
    return await validerBonsPartis(env);
  } catch (e) { return null; }
}
