/* ==========================================================================
   LE CARNET ET ODOO — les clients réels et ce qu'ils commandent.

   Jusqu'au 1er décembre 2026, le carnet savait qu'un salon était « client »
   mais pas ce qu'il achetait : aucun salon n'était relié à sa fiche Odoo.
   Ce module fait deux choses :

   1. relier() — au plus deux fois par jour, lit dans Odoo tous les clients
      qui ont une commande confirmée, les retrouve dans le carnet (même
      fiche Odoo, même e-mail, même téléphone, ou même nom au même code
      postal) et y recopie ce qu'Odoo sait mieux que nous : client depuis,
      dernière commande, nombre de commandes, chiffre des douze derniers
      mois. Un client qu'on ne retrouve pas est ajouté au carnet.

   2. ressources() — à l'ouverture d'une fiche, ce qu'un commercial veut
      savoir avant d'appeler : la dernière commande ligne par ligne, ce que
      le salon reprend d'une commande à l'autre, la dernière facture et ce
      qui reste à payer. Gardé six heures, pour ne pas interroger Odoo à
      chaque ouverture.

   Odoo reste la source : le carnet n'y écrit jamais.
   ========================================================================== */

import { appel, configure } from "./_odoo.js";
import { regionDe, lieuDuCp, ecarter } from "./_carnet_regions.js";

const DELAI_RELIER_S = 12 * 3600;
const DELAI_FICHE_MS = 6 * 3600 * 1000;

function normal(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function chiffres(t) { const d = String(t || "").replace(/\D/g, ""); return d.length >= 8 ? d.slice(-9) : ""; }

/** Faut-il relier maintenant ? (au plus toutes les 12 heures) */
export async function aRelier(db) {
  const r = await db.prepare("SELECT valeur FROM carnet_version WHERE cle = 'odoo_relie'").first();
  return !r || (Date.now() / 1000 - Number(r.valeur)) > DELAI_RELIER_S;
}

export async function relier(env, db, opts = {}) {
  if (!configure(env)) return { erreur: "Odoo non configuré.", statut: 503 };
  /* On pose l'heure tout de suite : deux ouvertures simultanées du carnet
   * ne doivent pas lancer deux rapprochements. */
  await db.prepare(
    "INSERT INTO carnet_version (cle, valeur) VALUES ('odoo_relie', ?1) ON CONFLICT(cle) DO UPDATE SET valeur = ?1"
  ).bind(Math.floor(Date.now() / 1000)).run();

  const toutes = await appel(env, "sale.order", "search_read",
    [[["state", "in", ["sale", "done"]]], ["partner_id", "date_order", "amount_untaxed", "client_order_ref"]], { limit: 5000 });
  if (!Array.isArray(toutes)) return { erreur: "Odoo illisible.", statut: 502 };
  /* Les commandes de la boutique grand public (référence WEB-) sont celles de
   * particuliers : elles ne font pas d'un acheteur un salon. Au 1/12/2026 :
   * 33 sur 283. */
  const commandes = toutes.filter((c) => !/^WEB-/.test(String(c.client_order_ref || "")));
  const idsContacts = [...new Set(commandes.map((c) => c.partner_id && c.partner_id[0]).filter(Boolean))];
  const contacts = idsContacts.length ? await appel(env, "res.partner", "read",
    [idsContacts, ["commercial_partner_id"]], {}) : [];
  const versSociete = {};
  for (const p of contacts || []) versSociete[p.id] = (p.commercial_partner_id && p.commercial_partner_id[0]) || p.id;

  const ilYA1An = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const stats = {};
  for (const c of commandes) {
    const pid = versSociete[c.partner_id[0]] || c.partner_id[0];
    const s = stats[pid] || (stats[pid] = { n: 0, dernier: "", premier: "", ca12: 0 });
    const d = String(c.date_order || "").slice(0, 10);
    s.n++;
    if (d > s.dernier) s.dernier = d;
    if (!s.premier || d < s.premier) s.premier = d;
    if (d >= ilYA1An) s.ca12 += Number(c.amount_untaxed) || 0;
  }
  const ids = Object.keys(stats).map(Number);
  const partenaires = ids.length ? await appel(env, "res.partner", "read",
    [ids, ["name", "email", "phone", "street", "zip", "city", "country_id", "vat"]], {}) : [];

  /* Les salons RETIRÉS comptent aussi pour le rapprochement : un client
   * qu'on a retiré (fermé, doublon…) ne doit ni sortir de l'archive, ni
   * revenir sous un autre identifiant (1er décembre 2026). Il est relié en
   * silence et reste retiré. */
  const r = await db.prepare(
    "SELECT id, nom, cp, tel, email, odoo_id, archive_le FROM carnet_salons"
  ).all();
  const salons = (r && r.results) || [];
  const parOdoo = new Map(), parEmail = new Map(), parTel = new Map(), parNom = new Map();
  for (const s of salons) {
    if (s.odoo_id) parOdoo.set(Number(s.odoo_id), s);
    if (s.email) parEmail.set(String(s.email).toLowerCase().trim(), s);
    const t = chiffres(s.tel); if (t) parTel.set(t, s);
    parNom.set(normal(s.nom) + "|" + String(s.cp || "").trim(), s);
  }

  const maintenant = new Date().toISOString();
  const lignes = [];
  const pris = new Set();
  let relies = 0, crees = 0;
  for (const p of partenaires || []) {
    const st = stats[p.id];
    const s = parOdoo.get(p.id)
      || (p.email && parEmail.get(String(p.email).toLowerCase().trim()))
      || (chiffres(p.phone) && parTel.get(chiffres(p.phone)))
      || parNom.get(normal(p.name) + "|" + String(p.zip || "").trim());
    if (s && s.archive_le) { pris.add(s.id); continue; }
    if (s && !pris.has(s.id)) {
      pris.add(s.id);
      relies++;
      lignes.push(db.prepare(
        "UPDATE carnet_salons SET odoo_id = ?2, statut = 'client', dernier_achat = ?3, nb_commandes = ?4, ca12 = ?5, " +
        "email = COALESCE(NULLIF(email, ''), ?6), tel = COALESCE(NULLIF(tel, ''), ?7), " +
        "adresse = COALESCE(NULLIF(adresse, ''), ?8), maj = ?9 WHERE id = ?1"
      ).bind(s.id, p.id, st.dernier, st.n, Math.round(st.ca12 * 100) / 100, p.email || null, p.phone || null,
             p.street || null, maintenant));
      continue;
    }
    /* Un client d'Odoo que le carnet ne connaît pas : on l'ajoute. */
    const pays = p.country_id && /Luxemb/i.test(p.country_id[1]) ? "LU"
      : p.country_id && /France/i.test(p.country_id[1]) ? "FR" : "BE";
    const lieu = await lieuDuCp(db, p.zip, pays, opts.chargerTable);
    const id = "o" + p.id;
    const [lat, lng] = lieu ? ecarter(lieu.lat, lieu.lng, id) : [null, null];
    crees++;
    lignes.push(db.prepare(
      "INSERT OR IGNORE INTO carnet_salons (id, nom, adresse, cp, ville, pays, tel, email, statut, odoo_id, " +
      "dernier_achat, nb_commandes, ca12, zone, bassin, lat, lng, precision, secteur, origine, sources, cree_le, maj) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'client', ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, 'odoo', ?19, ?20, ?20)"
    ).bind(id, String(p.name || "Client Odoo").slice(0, 120), p.street || null, p.zip || null, p.city || null, pays,
           p.phone || null, p.email || null, p.id, st.dernier, st.n, Math.round(st.ca12 * 100) / 100,
           lieu ? lieu.zone : null, lieu ? lieu.bassin : null, lat, lng, lieu ? "cp" : null,
           lieu ? regionDe(lieu.zone, lieu.bassin) : null,
           JSON.stringify({ odoo: { le: maintenant, partenaire: p.id } }), maintenant));
  }
  for (let i = 0; i < lignes.length; i += 50) await db.batch(lignes.slice(i, i + 50));
  return { ok: true, clients_odoo: ids.length, relies, crees };
}

/** Ce qu'Odoo sait d'un client, pour la fiche (gardé six heures). */
export async function ressources(env, db, salon) {
  if (!salon || !salon.odoo_id || !configure(env)) return null;
  const cache = await db.prepare("SELECT donnees, maj FROM carnet_odoo WHERE salon_id = ?1").bind(salon.id).first();
  if (cache && Date.now() - Date.parse(cache.maj) < DELAI_FICHE_MS) return JSON.parse(cache.donnees);

  const pid = Number(salon.odoo_id);
  const [cmds, factures] = await Promise.all([
    appel(env, "sale.order", "search_read",
      [[["partner_id", "child_of", pid], ["state", "in", ["sale", "done"]]],
       ["id", "name", "date_order", "amount_untaxed", "amount_total", "delivery_status"]],
      { limit: 20, order: "date_order desc" }),
    appel(env, "account.move", "search_read",
      [[["partner_id", "child_of", pid], ["move_type", "=", "out_invoice"], ["state", "=", "posted"]],
       ["name", "invoice_date", "invoice_date_due", "payment_state", "amount_total", "amount_residual"]],
      { limit: 10, order: "invoice_date desc" }),
  ]);
  const commandes = Array.isArray(cmds) ? cmds : [];
  const lignes = commandes.length ? await appel(env, "sale.order.line", "search_read",
    [[["order_id", "in", commandes.map((c) => c.id)], ["display_type", "=", false]],
     ["order_id", "product_id", "product_uom_qty", "price_unit"]], { limit: 1000 }) : [];

  const parProduit = {};
  for (const l of Array.isArray(lignes) ? lignes : []) {
    if (!l.product_id) continue;
    const nom = String(l.product_id[1]).replace(/^\[[^\]]*\]\s*/, "");
    if (/livraison|frais de port|shipping/i.test(nom)) continue;
    const p = parProduit[nom] || (parProduit[nom] = { p: nom, q: 0, fois: new Set() });
    p.q += Number(l.product_uom_qty) || 0;
    p.fois.add(l.order_id[0]);
  }
  const habitudes = Object.values(parProduit)
    .map((x) => ({ p: x.p, q: x.q, fois: x.fois.size }))
    .sort((a, b) => b.fois - a.fois || b.q - a.q).slice(0, 8);
  const derniere = commandes[0] || null;
  const lignesDerniere = derniere ? (lignes || []).filter((l) => l.order_id && l.order_id[0] === derniere.id && l.product_id)
    .map((l) => ({ p: String(l.product_id[1]).replace(/^\[[^\]]*\]\s*/, ""), q: Number(l.product_uom_qty) || 0 }))
    .filter((l) => !/livraison|frais de port|shipping/i.test(l.p)) : [];
  const fs = Array.isArray(factures) ? factures : [];
  const donnees = {
    maj: new Date().toISOString(),
    commandes: commandes.slice(0, 6).map((c) => ({ n: c.name, d: String(c.date_order || "").slice(0, 10), ht: c.amount_untaxed })),
    nb_commandes: commandes.length,
    derniere: derniere ? { n: derniere.name, d: String(derniere.date_order || "").slice(0, 10),
                           ht: derniere.amount_untaxed, lignes: lignesDerniere } : null,
    habitudes,
    factures: fs.slice(0, 3).map((f) => ({ n: f.name, d: f.invoice_date, ttc: f.amount_total,
                                           reste: f.amount_residual, etat: f.payment_state })),
    reste_du: Math.round(fs.filter((f) => f.payment_state === "not_paid" || f.payment_state === "partial")
      .reduce((s, f) => s + (Number(f.amount_residual) || 0), 0) * 100) / 100,
  };
  await db.prepare(
    "INSERT INTO carnet_odoo (salon_id, donnees, maj) VALUES (?1, ?2, ?3) " +
    "ON CONFLICT(salon_id) DO UPDATE SET donnees = excluded.donnees, maj = excluded.maj"
  ).bind(salon.id, JSON.stringify(donnees), donnees.maj).run();
  return donnees;
}
