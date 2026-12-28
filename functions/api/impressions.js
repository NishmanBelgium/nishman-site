/* ==========================================================================
   IMPRESSIONS — l'API de la page /impression/ du PC dédié.
   Voir `_impressions.js` pour le pourquoi.

   GET  ?cle=…&poste=…         la file et l'historique (et « je suis vivant »)
   GET  ?cle=…&doc=ID          le document HTML d'un travail déjà pris
   POST ?cle=…  {id, action}   action = prendre | fait | erreur | relancer | essai

   Le secret (CLE_IMPRESSION) protège des noms et adresses de clients : il
   n'est ni dans le dépôt ni dans la page, la page le garde dans le
   navigateur du PC après la première saisie.
   ========================================================================== */

import { json, erreur } from "../_commun.js";
import { configure as configureOdoo } from "../_odoo.js";
import { listerImpressions, prendreImpression, lireImpression, finirImpression,
  relancerImpression, ajouterImpression } from "../_impressions.js";
import { documentImpression } from "../_bon_preparation.js";
import { rattraperSiDu, rattraper } from "../_rattrapage_etiquettes.js";
import { validerBonsPartisSiDu } from "../_bons_partis.js";

function egal(a, b) {
  const x = String(a || ""), y = String(b || "");
  if (!x || !y || x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

function autorise(request, env) {
  const attendu = String((env && env.CLE_IMPRESSION) || "").trim();
  const recu = new URL(request.url).searchParams.get("cle") || request.headers.get("x-cle") || "";
  return attendu && egal(recu, attendu);
}

export async function onRequestGet(ctx) {
  try { return await lireGet(ctx); }
  catch (e) { return json({ erreur: String((e && e.message) || e), pile: String((e && e.stack) || '').slice(0, 600) }, 503); }
}

async function lireGet({ request, env, waitUntil }) {
  if (!autorise(request, env)) return erreur("Refusé.", 403, "refuse");
  if (!env.DB) return erreur("Base indisponible.", 503, "base");
  const u = new URL(request.url);
  if (u.searchParams.get("peppol")) {
    // Diagnostic Peppol d'un client (voir coffre : regles/facturation-peppol.md).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("peppol")).slice(0, 80);
    const champsP = ["name", "is_company", "parent_id", "vat", "country_id", "company_registry",
      "invoice_sending_method", "invoice_edi_format", "peppol_eas", "peppol_endpoint", "peppol_verification_state"];
    let fiches = [];
    try { fiches = await appel(env, "res.partner", "search_read", [[["name", "ilike", nom]], champsP], { limit: 10 }); }
    catch (e) { fiches = await appel(env, "res.partner", "search_read", [[["name", "ilike", nom]], ["name", "vat", "country_id", "parent_id", "is_company"]], { limit: 10 }); }
    const ids = fiches.map((f) => f.id);
    let factures = [];
    if (ids.length) {
      try { factures = await appel(env, "account.move", "search_read",
        [[["partner_id", "child_of", ids], ["move_type", "in", ["out_invoice", "out_refund"]]],
         ["name", "state", "invoice_date", "amount_total", "is_move_sent", "peppol_move_state", "peppol_message_uuid", "ubl_cii_xml_id"]],
        { limit: 10, order: "id desc" }); }
      catch (e) { factures = [{ erreur: String(e.message || e).slice(0, 300) }]; }
    }
    let societe = null;
    try { const c = await appel(env, "res.company", "search_read", [[], ["name", "account_peppol_proxy_state"]], { limit: 1 }); societe = c && c[0]; } catch (e) { societe = String(e.message || e).slice(0, 200); }
    return json({ fiches, factures, societe });
  }
  if (u.searchParams.get("paiements-factures")) {
    // Diagnostic : paiements rattachés à des factures (état, journal), et journaux de paiement.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const noms = String(u.searchParams.get("paiements-factures")).split(",").map((x) => x.trim()).filter(Boolean).slice(0, 60);
    const fa = await appel(env, "account.move", "search_read", [[["name", "in", noms], ["move_type", "=", "out_invoice"]],
      ["name", "payment_state", "amount_residual", "amount_total", "invoice_payments_widget"]], { limit: 60 });
    const pay = await appel(env, "account.payment", "search_read", [[["invoice_ids", "in", fa.map((x) => x.id)]],
      ["name", "state", "date", "amount", "journal_id", "payment_method_line_id", "memo", "is_reconciled", "is_matched", "outstanding_account_id", "invoice_ids", "move_id"]], { limit: 200 });
    const journaux = await appel(env, "account.journal", "search_read", [[["type", "in", ["bank", "cash", "credit"]]], ["name", "type", "code"]], { limit: 50 });
    return json({ factures: fa.map((x) => ({ name: x.name, id: x.id, payment_state: x.payment_state, reste: x.amount_residual, total: x.amount_total })), paiements: pay, journaux });
  }
  if (u.searchParams.get("lecture")) {
    // Lecture seule générique (diagnostic) : lecture=modele&domaine=[...]&lus=a,b&limite=N&ordre=
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    let dom = []; try { dom = JSON.parse(u.searchParams.get("domaine") || "[]"); } catch (e) { return erreur("domaine JSON invalide", 400, "parametres"); }
    const lus = String(u.searchParams.get("lus") || "display_name").split(",").filter(Boolean);
    const r = await appel(env, String(u.searchParams.get("lecture")), "search_read", [dom, lus],
      { limit: Math.min(500, Number(u.searchParams.get("limite") || 50)), order: u.searchParams.get("ordre") || "id desc" });
    return json({ n: r.length, lignes: r });
  }
  if (u.searchParams.get("enregistrer-paiement")) {
    // Enregistre le paiement du reste dû d'une facture (assistant « Enregistrer un paiement »).
    // journal=ID (défaut 13 Bank), date=AAAA-MM-JJ (défaut date de facture), memo=texte, essai=1.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("enregistrer-paiement")).trim();
    const fa = await appel(env, "account.move", "search_read", [[["name", "=", nom], ["move_type", "=", "out_invoice"], ["state", "=", "posted"]],
      ["name", "invoice_date", "amount_residual", "payment_state", "partner_id"]], { limit: 1 });
    if (!fa.length) return erreur("Facture introuvable.", 404, "facture");
    const f = fa[0];
    if (!["not_paid", "partial"].includes(f.payment_state)) return json({ facture: f, rien: "déjà payée ou en paiement" });
    const journal = Number(u.searchParams.get("journal") || 13);
    const date = String(u.searchParams.get("date") || f.invoice_date).slice(0, 10);
    const memo = String(u.searchParams.get("memo") || f.name).slice(0, 120);
    if (u.searchParams.get("essai")) return json({ essai: true, facture: f, journal, date, memo, montant: f.amount_residual });
    const ctx = { context: { active_model: "account.move", active_ids: [f.id] } };
    const wid = await appel(env, "account.payment.register", "create", [{ journal_id: journal, payment_date: date, communication: memo, amount: f.amount_residual }], ctx);
    await appel(env, "account.payment.register", "action_create_payments", [[wid]], ctx);
    const apres = await appel(env, "account.move", "read", [[f.id], ["name", "payment_state", "amount_residual"]], {});
    await appel(env, "account.move", "message_post", [[f.id]], { body: "Paiement enregistré via l'outil NBD (" + memo + "), confirmé par la direction le " + new Date().toISOString().slice(0, 10) + "." });
    return json({ ok: true, avant: f, apres: apres[0] });
  }
  if (u.searchParams.get("avoir-facture")) {
    // Note de crédit totale d'une facture client, comptabilisée et lettrée avec elle. essai=1 : rien ne change.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("avoir-facture")).trim();
    const motif = String(u.searchParams.get("motif") || "Annulation").slice(0, 200);
    const fa = await appel(env, "account.move", "search_read", [[["name", "=", nom], ["move_type", "=", "out_invoice"], ["state", "=", "posted"]],
      ["name", "amount_total", "amount_residual", "payment_state", "journal_id", "partner_id"]], { limit: 1 });
    if (!fa.length) return erreur("Facture introuvable.", 404, "facture");
    const f = fa[0];
    if (f.payment_state !== "not_paid") return json({ facture: f, refus: "facture déjà (partiellement) payée ou en paiement : à traiter à la main" });
    if (u.searchParams.get("essai")) return json({ essai: true, facture: f, motif });
    const ctx = { context: { active_model: "account.move", active_ids: [f.id] } };
    const wid = await appel(env, "account.move.reversal", "create", [{ move_ids: [[6, 0, [f.id]]], journal_id: f.journal_id[0], reason: motif, date: new Date().toISOString().slice(0, 10) }], ctx);
    const act = await appel(env, "account.move.reversal", "refund_moves", [[wid]], ctx);
    const avoirId = act && act.res_id;
    if (!avoirId) return json({ erreur: "pas de note de crédit renvoyée", act });
    const av = await appel(env, "account.move", "read", [[avoirId], ["state", "name"]], {});
    if (av[0].state === "draft") await appel(env, "account.move", "action_post", [[avoirId]], {});
    const lignes = await appel(env, "account.move.line", "search_read", [[["move_id", "=", avoirId], ["account_id.account_type", "=", "asset_receivable"], ["reconciled", "=", false]], ["id"]], { limit: 5 });
    for (const l of lignes) { try { await appel(env, "account.move", "js_assign_outstanding_line", [[f.id], l.id], {}); } catch (e) { /* vu dans le résultat */ } }
    const apres = await appel(env, "account.move", "read", [[f.id, avoirId], ["name", "state", "payment_state", "amount_residual", "amount_total"]], {});
    return json({ ok: true, apres });
  }
  if (u.searchParams.get("retour-bon")) {
    // Retour en stock complet d'un bon de sortie validé (assistant Retour d'Odoo), puis validation. essai=1 : rien ne change.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("retour-bon")).trim();
    const pk = await appel(env, "stock.picking", "search_read", [[["name", "=", nom], ["state", "=", "done"]], ["name", "origin", "move_ids"]], { limit: 1 });
    if (!pk.length) return erreur("Bon validé introuvable.", 404, "bon");
    const mv = await appel(env, "stock.move", "read", [pk[0].move_ids, ["product_id", "quantity", "product_uom_qty"]], {});
    if (u.searchParams.get("essai")) return json({ essai: true, bon: pk[0], mouvements: mv });
    // L'assistant stock.return.picking n'existe pas dans cette version d'Odoo (vu le 21/12) :
    // on crée le bon de retour à la main, lieux inversés, lié au bon d'origine.
    const p0 = (await appel(env, "stock.picking", "read", [[pk[0].id], ["picking_type_id", "location_id", "location_dest_id", "partner_id"]], {}))[0];
    const ty = (await appel(env, "stock.picking.type", "read", [[p0.picking_type_id[0]], ["return_picking_type_id"]], {}))[0];
    let typeRetour = ty.return_picking_type_id && ty.return_picking_type_id[0];
    if (!typeRetour) { const t = await appel(env, "stock.picking.type", "search_read", [[["code", "=", "incoming"]], ["id"]], { limit: 1 }); typeRetour = t[0] && t[0].id; }
    const src = p0.location_dest_id[0], dst = p0.location_id[0];
    const rid = await appel(env, "stock.picking", "create", [{ picking_type_id: typeRetour, location_id: src, location_dest_id: dst,
      partner_id: p0.partner_id ? p0.partner_id[0] : false, origin: "Retour de " + pk[0].name + (pk[0].origin ? " (" + pk[0].origin + ")" : ""), return_id: pk[0].id,
      move_ids: mv.map((m) => [0, 0, { product_id: m.product_id[0], product_uom_qty: m.quantity, location_id: src, location_dest_id: dst, origin_returned_move_id: m.id }]) }], {});
    await appel(env, "stock.picking", "action_confirm", [[rid]], {});
    const rm = await appel(env, "stock.move", "search_read", [[["picking_id", "=", rid]], ["id", "product_uom_qty"]], {});
    for (const m of rm) await appel(env, "stock.move", "write", [[m.id], { quantity: m.product_uom_qty, picked: true }], {});
    let val = null; try { val = await appel(env, "stock.picking", "button_validate", [[rid]], {}); } catch (e) { val = String(e.message || e).slice(0, 300); }
    const r = await appel(env, "stock.picking", "read", [[rid], ["name", "state", "origin"]], {});
    return json({ ok: true, retour: r[0], validation: val, lignes: rm });
  }
  if (u.searchParams.get("prix-achat")) {
    // Corrige le coût (standard_price) d'articles : prix-achat=id1,id2&valeur=1.10[&essai=1]
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const ids = String(u.searchParams.get("prix-achat")).split(",").map(Number).filter((x) => x > 0).slice(0, 50);
    const v = Number(u.searchParams.get("valeur"));
    if (!ids.length || !(v > 0) || v > 10000) return erreur("ids et valeur > 0 attendus.", 400, "parametres");
    const avant = await appel(env, "product.product", "read", [ids, ["name", "standard_price"]], {});
    if (u.searchParams.get("essai")) return json({ essai: true, avant, valeur: v });
    await appel(env, "product.product", "write", [ids, { standard_price: v }], {});
    const apres = await appel(env, "product.product", "read", [ids, ["name", "standard_price"]], {});
    return json({ ok: true, avant, apres });
  }
  if (u.searchParams.get("prix-lignes")) {
    // Change le prix unitaire de lignes d'un devis (brouillon ou envoyé) : prix-lignes=Sxxxxx&p=ligneId:prix,...[&essai=1]
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("prix-lignes")).trim();
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", nom]], ["state", "amount_untaxed"]], { limit: 1 });
    if (!so.length) return erreur("Commande introuvable.", 404, "commande");
    if (!["draft", "sent"].includes(so[0].state)) return erreur("Seul un devis (brouillon ou envoyé) peut être modifié ici.", 409, "etat");
    const paires = String(u.searchParams.get("p") || "").split(",").map((x) => x.split(":").map(Number)).filter((x) => x[0] > 0 && x[1] >= 0 && x[1] < 10000);
    const lignes = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", so[0].id]], ["id", "product_id", "price_unit", "product_uom_qty"]], { limit: 300 });
    const ids = new Set(lignes.map((l) => l.id));
    if (!paires.length || paires.some(([id]) => !ids.has(id))) return erreur("Lignes absentes de ce devis.", 400, "lignes");
    if (u.searchParams.get("essai")) return json({ essai: true, avant: lignes, nouveaux: paires });
    for (const [id, prix] of paires) await appel(env, "sale.order.line", "write", [[id], { price_unit: prix }], {});
    const apres = await appel(env, "sale.order", "read", [[so[0].id], ["amount_untaxed", "amount_total"]], {});
    return json({ ok: true, avant: so[0].amount_untaxed, apres: apres[0] });
  }
  if (u.searchParams.get("tva-devis")) {
    // Met la TVA belge (21 %, position Domestic) et/ou une remise sur toutes les lignes d'un devis
    // non confirmé (brouillon ou envoyé), à la demande de NBD (26/12, S00923).
    // tva-devis=Sxxxxx[&tva=21][&remise=0][&essai=1]
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("tva-devis")).trim();
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", nom]], ["id", "state", "fiscal_position_id", "amount_untaxed", "amount_tax", "amount_total"]], { limit: 1 });
    if (!so.length) return erreur("Commande introuvable.", 404, "commande");
    if (!["draft", "sent"].includes(so[0].state)) return erreur("Seul un devis (brouillon ou envoyé) peut être modifié ici.", 409, "etat");
    const w = {};
    let pos = null;
    if (u.searchParams.get("tva") === "21") {
      const t = await appel(env, "account.tax", "search_read", [[["type_tax_use", "=", "sale"], ["name", "=", "21%"], ["amount", "=", 21], ["price_include", "=", false]], ["id", "name"]], { limit: 5 });
      const p = await appel(env, "account.fiscal.position", "search_read", [[["name", "=", "Domestic"]], ["id", "name"]], { limit: 1 });
      if (t.length !== 1 || !p.length) return json({ ok: false, motif: "taxe 21 % ou position Domestic introuvable", taxes: t, positions: p });
      w.tax_ids = [[6, 0, [t[0].id]]]; pos = p[0];
    }
    if (u.searchParams.has("remise")) w.discount = Math.min(50, Math.max(0, Number(u.searchParams.get("remise")) || 0));
    if (!Object.keys(w).length) return erreur("tva=21 ou remise attendu", 400, "parametres");
    const lignes = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", so[0].id], ["display_type", "=", false]], ["id", "name", "discount", "tax_ids"]], { limit: 300 });
    if (u.searchParams.get("essai")) return json({ essai: true, avant: so[0], lignes, ecrire: w, position: pos });
    if (pos) await appel(env, "sale.order", "write", [[so[0].id], { fiscal_position_id: pos.id }], {});
    if (lignes.length) await appel(env, "sale.order.line", "write", [lignes.map((l) => l.id), w], {});
    const apres = await appel(env, "sale.order", "read", [[so[0].id], ["fiscal_position_id", "amount_untaxed", "amount_tax", "amount_total"]], {});
    return json({ ok: true, avant: so[0], apres: apres[0] });
  }
  if (u.searchParams.get("rattacher-client")) {
    // Rattache des documents à une fiche client, et la crée si besoin. Aucune donnée client ici :
    // tout arrive par la requête. rattacher-client={json fiche}&commandes=S1,S2&factures=INV/..
    // [&remise=15&intracom=1 pour les devis non confirmés] [&essai=1]
    // Ne touche jamais la fiche de la société (partner 1) et ne rattache que des documents
    // aujourd'hui adressés à la société elle-même (incident du 21/12/2026).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    let fiche = {};
    try { fiche = JSON.parse(u.searchParams.get("rattacher-client")); } catch (e) { return erreur("fiche JSON invalide", 400, "parametres"); }
    const champs = ["name", "vat", "company_registry", "street", "zip", "city", "email", "phone"];
    const vals = { is_company: true };
    for (const k of champs) if (fiche[k]) vals[k] = String(fiche[k]).slice(0, 120);
    if (!vals.name || !vals.vat) return erreur("name et vat requis", 400, "parametres");
    if (fiche.pays) { const c = await appel(env, "res.country", "search_read", [[["code", "=", String(fiche.pays).toUpperCase()]], ["id"]], { limit: 1 }); if (c[0]) vals.country_id = c[0].id; }
    const essai = !!u.searchParams.get("essai");
    const noms = String(u.searchParams.get("commandes") || "").split(",").filter(Boolean).slice(0, 10);
    const facts = String(u.searchParams.get("factures") || "").split(",").filter(Boolean).slice(0, 10);
    const so = noms.length ? await appel(env, "sale.order", "search_read", [[["name", "in", noms]], ["id", "name", "state", "partner_id"]], { limit: 10 }) : [];
    const inv = facts.length ? await appel(env, "account.move", "search_read", [[["name", "in", facts]], ["id", "name", "state", "partner_id", "payment_state"]], { limit: 10 }) : [];
    const existe = await appel(env, "res.partner", "search_read", [[["vat", "=", vals.vat], ["id", "!=", 1]], ["id", "name"]], { limit: 1 });
    const intra = await appel(env, "account.fiscal.position", "search_read", [[["name", "ilike", "intra"]], ["id", "name"]], { limit: 3 });
    if (essai) return json({ essai: true, vals, existe, so, inv, intra });
    const journal = [];
    let pid = existe.length ? existe[0].id : null;
    if (!pid) { pid = await appel(env, "res.partner", "create", [vals], {}); journal.push("fiche créée " + pid); }
    for (const o of so) {
      if (!o.partner_id || o.partner_id[0] !== 1) { journal.push(o.name + " ignorée (pas adressée à la société)"); continue; }
      await appel(env, "sale.order", "write", [[o.id], { partner_id: pid, partner_invoice_id: pid, partner_shipping_id: pid }], {});
      journal.push(o.name + " rattachée");
      if (["draft", "sent"].includes(o.state) && (u.searchParams.get("remise") || u.searchParams.get("intracom"))) {
        const pos = intra[0];
        if (u.searchParams.get("intracom") && pos) await appel(env, "sale.order", "write", [[o.id], { fiscal_position_id: pos.id }], {});
        const lignes = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", o.id], ["display_type", "=", false]], ["id"]], { limit: 300 });
        const w = {};
        if (u.searchParams.get("remise")) w.discount = Math.min(50, Math.max(0, Number(u.searchParams.get("remise")) || 0));
        if (u.searchParams.get("intracom")) w.tax_ids = [[6, 0, [15]]];
        if (lignes.length) await appel(env, "sale.order.line", "write", [lignes.map((l) => l.id), w], {});
        journal.push(o.name + " : " + JSON.stringify(w) + (pos ? " · " + pos.name : ""));
      }
    }
    for (const f of inv) {
      if (!f.partner_id || f.partner_id[0] !== 1 || f.payment_state !== "not_paid") { journal.push(f.name + " ignorée"); continue; }
      await appel(env, "account.move", "button_draft", [[f.id]], {});
      await appel(env, "account.move", "write", [[f.id], { partner_id: pid }], {});
      await appel(env, "account.move", "action_post", [[f.id]], {});
      journal.push(f.name + " rattachée et revalidée");
    }
    const apresSo = so.length ? await appel(env, "sale.order", "read", [so.map((o) => o.id), ["name", "partner_id", "fiscal_position_id", "amount_untaxed", "amount_tax", "amount_total"]], {}) : [];
    const apresInv = inv.length ? await appel(env, "account.move", "read", [inv.map((f) => f.id), ["name", "partner_id", "state", "amount_total", "peppol_move_state"]], {}) : [];
    return json({ ok: true, partenaire: pid, journal, apresSo, apresInv });
  }
  if (u.searchParams.get("renvoyer-factures")) {
    // Renvoie des factures déjà envoyées, par l'assistant « Envoyer » d'Odoo (PDF régénéré),
    // avec une phrase d'explication en tête du message. renvoyer-factures=INV/..,..&message=..[&essai=1]
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const noms = String(u.searchParams.get("renvoyer-factures")).split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
    const msg = String(u.searchParams.get("message") || "").slice(0, 600);
    const fa = await appel(env, "account.move", "search_read", [[["name", "in", noms], ["state", "=", "posted"]], ["id", "name", "partner_id"]], { limit: 20 });
    const res = [];
    for (const f of fa) {
      const ctx = { context: { active_model: "account.move", active_ids: [f.id] } };
      try {
        const wid = await appel(env, "account.move.send.wizard", "create", [{ move_id: f.id }], ctx);
        const w = await appel(env, "account.move.send.wizard", "read", [[wid], ["subject", "body"]], ctx);
        const corps = msg ? "<p>" + msg.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]).replace(/…|\.\.\./g, f.name) + "</p>" + (w[0].body || "") : (w[0].body || "");
        if (u.searchParams.get("essai")) { res.push({ facture: f.name, client: f.partner_id[1], sujet: w[0].subject, debut: corps.slice(0, 400) }); continue; }
        await appel(env, "account.move.send.wizard", "write", [[wid], { body: corps, subject: "Nbd Distribution — Facture corrigée " + f.name }], ctx);
        await appel(env, "account.move.send.wizard", "action_send_and_print", [[wid]], ctx);
        res.push({ facture: f.name, client: f.partner_id[1], ok: true });
      } catch (e) { res.push({ facture: f.name, erreur: String(e.message || e).slice(0, 300) }); }
    }
    return json({ resultats: res, absentes: noms.filter((n) => !fa.some((f) => f.name === n)) });
  }
  if (u.searchParams.get("valider-paiements")) {
    // Passe en « payé » les paiements « en cours » des factures données (bouton Valider d'Odoo).
    // essai=1 : liste sans rien changer.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const noms = String(u.searchParams.get("valider-paiements")).split(",").map((x) => x.trim()).filter(Boolean).slice(0, 60);
    const fa = await appel(env, "account.move", "search_read", [[["name", "in", noms], ["move_type", "=", "out_invoice"], ["state", "=", "posted"]], ["name"]], { limit: 60 });
    const pay = await appel(env, "account.payment", "search_read", [[["invoice_ids", "in", fa.map((x) => x.id)], ["state", "=", "in_process"]], ["name", "amount", "invoice_ids"]], { limit: 200 });
    const resultats = [];
    for (const p of pay) {
      if (u.searchParams.get("essai")) { resultats.push({ paiement: p.name, montant: p.amount, essai: true }); continue; }
      try { await appel(env, "account.payment", "action_validate", [[p.id]], {}); resultats.push({ paiement: p.name, montant: p.amount, ok: true }); }
      catch (e) { resultats.push({ paiement: p.name, erreur: String(e.message || e).slice(0, 300) }); }
    }
    const apres = await appel(env, "account.move", "search_read", [[["id", "in", fa.map((x) => x.id)]], ["name", "payment_state"]], { limit: 60 });
    return json({ resultats, factures: apres });
  }
  if (u.searchParams.get("impayees")) {
    // Factures clients ouvertes (non payées ou partiellement), avec de quoi relancer.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const f = await appel(env, "account.move", "search_read",
      [[["move_type", "=", "out_invoice"], ["state", "=", "posted"], ["payment_state", "in", ["not_paid", "partial", "in_payment"]]],
       ["name", "invoice_date", "invoice_date_due", "partner_id", "amount_total_signed", "amount_residual_signed", "amount_tax_signed", "payment_state", "invoice_origin", "payment_reference"]],
      { limit: 1000, order: "invoice_date asc, name asc" });
    const ids = [...new Set(f.map((x) => x.partner_id && x.partner_id[0]).filter(Boolean))];
    const pa = ids.length ? await appel(env, "res.partner", "read", [ids, ["name", "phone", "email", "city", "zip", "country_id", "vat"]], {}) : [];
    const parId = {}; for (const p of pa) parId[p.id] = p;
    return json({ factures: f.map((x) => ({ ...x, client: parId[x.partner_id && x.partner_id[0]] || null })) });
  }
  if (u.searchParams.get("facturer-sans-sortie")) {
    // Facture une commande déjà livrée hors Odoo, SANS bouger le stock (28/12, S00707 Barber Deal Supply) :
    // confirme le devis, annule le(s) bon(s) de sortie non faits, facture (politique « commandé »), comptabilise.
    // &envoyer=1 : envoie la facture par l'assistant « Envoyer » d'Odoo. &essai=1 : ne change rien.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nom = String(u.searchParams.get("facturer-sans-sortie")).trim();
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", nom]],
      ["id", "name", "state", "partner_id", "invoice_ids", "picking_ids", "amount_untaxed", "amount_total", "fiscal_position_id"]], { limit: 1 });
    if (so.length !== 1) return erreur("Commande introuvable.", 404, "introuvable");
    const o = so[0];
    if (o.invoice_ids.length) return json({ refus: "déjà facturée", commande: o });
    const bons0 = o.picking_ids.length ? await appel(env, "stock.picking", "read", [o.picking_ids, ["name", "state"]], {}) : [];
    if (bons0.some((b) => b.state === "done")) return json({ refus: "un bon est déjà validé : le stock a bougé", bons: bons0 });
    if (u.searchParams.get("essai")) return json({ essai: true, commande: o, bons: bons0 });
    const journal = [];
    if (["draft", "sent"].includes(o.state)) { await appel(env, "sale.order", "action_confirm", [[o.id]], {}); journal.push("confirmée"); }
    const lu = await appel(env, "sale.order", "read", [[o.id], ["picking_ids"]], {});
    const bons = lu[0].picking_ids.length ? await appel(env, "stock.picking", "read", [lu[0].picking_ids, ["name", "state"]], {}) : [];
    const aAnnuler = bons.filter((b) => !["done", "cancel"].includes(b.state)).map((b) => b.id);
    if (aAnnuler.length) { await appel(env, "stock.picking", "action_cancel", [aAnnuler], {}); journal.push("bon(s) annulé(s) : " + bons.filter((b) => aAnnuler.includes(b.id)).map((b) => b.name).join(", ")); }
    const ctx = { context: { active_model: "sale.order", active_id: o.id, active_ids: [o.id] } };
    const w = await appel(env, "sale.advance.payment.inv", "create", [{ advance_payment_method: "delivered" }], ctx);
    await appel(env, "sale.advance.payment.inv", "create_invoices", [[w]], ctx);
    const re = await appel(env, "sale.order", "read", [[o.id], ["invoice_ids"]], {});
    const fids = re[0].invoice_ids;
    if (!fids.length) return json({ erreur: "aucune facture créée", journal });
    const brou = (await appel(env, "account.move", "read", [fids, ["state"]], {})).filter((f) => f.state === "draft").map((f) => f.id);
    if (brou.length) await appel(env, "account.move", "action_post", [brou], {});
    journal.push("facturée et comptabilisée");
    let envoi = null;
    if (u.searchParams.get("envoyer")) {
      try {
        const c2 = { context: { active_model: "account.move", active_ids: [fids[0]] } };
        const sw = await appel(env, "account.move.send.wizard", "create", [{ move_id: fids[0] }], c2);
        await appel(env, "account.move.send.wizard", "action_send_and_print", [[sw]], c2);
        envoi = "envoyée";
      } catch (e) { envoi = "échec envoi : " + String(e.message || e).slice(0, 300); }
    }
    const fa = await appel(env, "account.move", "read", [fids, ["name", "state", "amount_untaxed", "amount_tax", "amount_total", "payment_state", "is_move_sent"]], {});
    const bonsApres = lu[0].picking_ids.length ? await appel(env, "stock.picking", "read", [lu[0].picking_ids, ["name", "state"]], {}) : [];
    return json({ ok: true, journal, factures: fa, bons: bonsApres, envoi });
  }
  if (u.searchParams.get("factures")) {
    // Total facturé depuis une date (factures et avoirs clients comptabilisés).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const depuis = String(u.searchParams.get("factures")).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(depuis)) return erreur("Date AAAA-MM-JJ.", 400, "parametres");
    const lignes = await appel(env, "account.move", "search_read",
      [[["move_type", "in", ["out_invoice", "out_refund"]], ["state", "=", "posted"], ["invoice_date", ">=", depuis]],
       ["name", "move_type", "invoice_date", "partner_id", "amount_untaxed_signed", "amount_tax_signed", "amount_total_signed", "amount_residual_signed", "payment_state", "currency_id"]],
      { limit: 2000, order: "invoice_date asc, name asc" });
    const brouillons = await appel(env, "account.move", "search_count",
      [[["move_type", "in", ["out_invoice", "out_refund"]], ["state", "=", "draft"], ["invoice_date", ">=", depuis]]], {});
    return json({ depuis, brouillons, factures: lignes });
  }
  if (u.searchParams.get("zone")) {
    // Clients d'une localité (code postal ou nom de ville) : fiches, achats.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const z = String(u.searchParams.get("zone")).trim();
    const dom = /^\d{4,5}$/.test(z) ? [["zip", "=", z]] : [["city", "ilike", z]];
    const p = await appel(env, "res.partner", "search_read", [dom, ["id", "name", "street", "zip", "city", "country_id", "phone", "email", "vat", "parent_id", "is_company"]], { limit: 200 });
    const sortie = [];
    for (const q of p || []) {
      const cmd = await appel(env, "sale.order", "search_read", [[["partner_id", "child_of", [q.id]], ["state", "in", ["sale", "done"]]], ["name", "amount_untaxed", "date_order"]], { limit: 100, order: "date_order desc" });
      sortie.push(Object.assign({}, q, { commandes: cmd.length, total_ht: Math.round(cmd.reduce((a, c) => a + (c.amount_untaxed || 0), 0) * 100) / 100,
        derniere: cmd[0] ? String(cmd[0].date_order).slice(0, 10) : null, numeros: cmd.slice(0, 5).map((c) => c.name) }));
    }
    return json({ zone: z, clients: sortie });
  }
  if (u.searchParams.get("clients")) {
    // Un salon a-t-il déjà acheté chez NBD, sous un autre nom ou une autre
    // fiche ? Recherche par TVA, e-mail, téléphone et nom → devis, commandes,
    // factures. Lecture seule.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    let liste = [];
    try { liste = JSON.parse(u.searchParams.get("clients")); } catch (e) { return erreur("liste illisible", 400, "liste"); }
    const sortie = [];
    for (const x of liste.slice(0, 40)) {
      const chiffres = String(x.tel || "").replace(/\D/g, "").slice(-9);
      const dom = ["|", "|", "|", ["vat", "ilike", String(x.tva || "").replace(/\s/g, "") || "§§"],
        ["email", "=ilike", x.email || "§§"], ["phone", "ilike", chiffres.length >= 8 ? chiffres.slice(-8) : "§§"],
        ["name", "ilike", x.nom || "§§"]];
      const p = await appel(env, "res.partner", "search_read", [dom, ["id", "name", "vat", "email", "phone", "commercial_partner_id", "create_date"]], { limit: 10, context: { active_test: false } });
      const ids = [...new Set((p || []).map((q) => (q.commercial_partner_id && q.commercial_partner_id[0]) || q.id))];
      let cmd = [], fac = [];
      if (ids.length) {
        cmd = await appel(env, "sale.order", "search_read", [[["partner_id", "child_of", ids]], ["name", "state", "amount_untaxed", "date_order"]], { limit: 20 });
        fac = await appel(env, "account.move", "search_read", [[["partner_id", "child_of", ids], ["move_type", "=", "out_invoice"], ["state", "=", "posted"]], ["name", "amount_untaxed", "invoice_date"]], { limit: 20 });
      }
      sortie.push({ salon: x.nom, fiches: (p || []).map((q) => q.id + " " + q.name + " (" + (q.vat || "-") + ")"), commandes: cmd, factures: fac });
    }
    return json({ resultats: sortie });
  }
  if (u.searchParams.get("produits")) {
    // Références internes, codes-barres et noms des articles stockés : sert à
    // comparer avec la feuille « Nishman » (ordre de préparation, 02/12).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const p = await appel(env, "product.product", "search_read", [[["type", "=", "consu"]],
      ["id", "default_code", "barcode", "name", "active"]], { limit: 2000 });
    return json({ produits: p });
  }
  const paysDe = String(u.searchParams.get("clients-pays") || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(paysDe)) {
    // Clients qui ont commandé (commandes confirmées), par pays, avec téléphone et
    // dernière commande (16/12 : « les numéros des Français qui ont commandé »).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const cmd = await appel(env, "sale.order", "search_read", [[["state", "=", "sale"]], ["name", "partner_id", "partner_shipping_id", "date_order", "amount_untaxed"]], { limit: 5000, order: "date_order desc" });
    const pids = [...new Set(cmd.map((c) => c.partner_id && c.partner_id[0]).filter(Boolean))];
    const champs = ["name", "phone", "email", "city", "zip", "country_id", "commercial_partner_id", "vat"];
    let parts = [];
    for (let i = 0; i < pids.length; i += 200) parts = parts.concat(await appel(env, "res.partner", "read", [pids.slice(i, i + 200), champs], {}));
    const par = {}; for (const p of parts) par[p.id] = p;
    const res = {};
    for (const c of cmd) {
      const p = par[c.partner_id && c.partner_id[0]]; if (!p) continue;
      const pays = p.country_id ? p.country_id[1] : "";
      const code = { France: "FR", Belgium: "BE", Belgique: "BE", Luxembourg: "LU" }[pays] || pays;
      if (code !== paysDe) continue;
      const k = p.id;
      if (!res[k]) res[k] = { client: p.name, telephone: p.phone || "", email: p.email || "", ville: p.city || "", cp: p.zip || "", tva: p.vat || "", derniere: c.date_order, commandes: 0, total_ht: 0, derniere_ref: c.name };
      res[k].commandes++; res[k].total_ht += Number(c.amount_untaxed || 0);
    }
    const sortie = { pays: paysDe, clients: Object.values(res) };
    if (u.searchParams.get("stocker") && env.DB) {
      // Copie lisible par Claude via l'API D1 (la page tronque les gros résultats).
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS exports (cle TEXT PRIMARY KEY, valeur TEXT, le TEXT)").run();
      await env.DB.prepare("INSERT OR REPLACE INTO exports (cle, valeur, le) VALUES (?, ?, ?)").bind("clients-" + paysDe, JSON.stringify(sortie), new Date().toISOString()).run();
    }
    return json(sortie);
  }
  const sfDe = String(u.searchParams.get("sortie-facture") || "").trim();
  if (/^INV\/\d{4}\/\d+$/.test(sfDe)) {
    // Bon de sortie après coup pour une facture faite sans commande (19/12 :
    // INV/2026/00516 Delannoy Line — le stock n'avait pas bougé). Le suivi du
    // colis est écrit AVANT la validation, sinon le rattrapage achèterait une
    // seconde étiquette pour ce bon. &essai=1 : rien n'est écrit.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const essai = !!u.searchParams.get("essai");
    const suivi = String(u.searchParams.get("suivi") || "").trim().slice(0, 200);
    if (!suivi && !essai) return erreur("suivi requis (sinon le rattrapage referait une étiquette)", 400, "parametres");
    const fa = await appel(env, "account.move", "search_read", [[["name", "=", sfDe]], ["id", "name", "partner_id", "partner_shipping_id", "invoice_origin"]], { limit: 1 });
    if (!fa || !fa[0]) return erreur("Facture introuvable.", 404, "introuvable");
    if (fa[0].invoice_origin) return json({ ok: false, motif: "facture liée à une commande : le bon existe déjà", origine: fa[0].invoice_origin });
    const deja = await appel(env, "stock.picking", "search_read", [[["origin", "=", sfDe], ["state", "!=", "cancel"]], ["id", "name", "state"]], {});
    if (deja.length) return json({ ok: false, motif: "bon déjà créé", deja });
    const partenaire = (fa[0].partner_shipping_id && fa[0].partner_shipping_id[0]) || fa[0].partner_id[0];
    const types = await appel(env, "stock.picking.type", "search_read", [[["code", "=", "outgoing"]], ["id", "name", "default_location_src_id", "default_location_dest_id"]], { limit: 5 });
    if (!types.length) return erreur("pas de type de livraison", 500, "type");
    const ty = types[0];
    const src = ty.default_location_src_id && ty.default_location_src_id[0];
    let dst = ty.default_location_dest_id && ty.default_location_dest_id[0];
    if (!dst) { const c = await appel(env, "stock.location", "search_read", [[["usage", "=", "customer"]], ["id"]], { limit: 1 }); dst = c[0] && c[0].id; }
    if (!src || !dst) return erreur("emplacements introuvables", 500, "lieux");
    const li = await appel(env, "account.move.line", "search_read", [[["move_id", "=", fa[0].id], ["display_type", "=", "product"]], ["product_id", "quantity"]], { limit: 400 });
    const ids = [...new Set(li.filter((l) => l.product_id).map((l) => l.product_id[0]))];
    const pr = ids.length ? await appel(env, "product.product", "read", [ids, ["type", "is_storable", "display_name"]], {}) : [];
    const stockable = {}; for (const p of pr) stockable[p.id] = p.is_storable !== false && p.type !== "service";
    const voulu = {};
    for (const l of li) if (l.product_id && stockable[l.product_id[0]]) voulu[l.product_id[0]] = (voulu[l.product_id[0]] || 0) + Number(l.quantity || 0);
    const lignes = Object.keys(voulu).map(Number).filter((id) => voulu[id] > 0).map((id) => ({ product_id: id, q: voulu[id] }));
    if (essai) return json({ ok: true, essai: true, lignes: lignes.map((l) => ({ produit: (pr.find((p) => p.id === l.product_id) || {}).display_name, q: l.q })) });
    if (!lignes.length) return json({ ok: false, motif: "aucune ligne de marchandise" });
    const pid = await appel(env, "stock.picking", "create", [{ picking_type_id: ty.id, location_id: src, location_dest_id: dst,
      partner_id: partenaire, origin: sfDe, carrier_tracking_ref: suivi,
      move_ids: lignes.map((l) => [0, 0, { product_id: l.product_id, product_uom_qty: l.q, location_id: src, location_dest_id: dst }]) }], {});
    const bonId = Array.isArray(pid) ? pid[0] : pid;
    await appel(env, "stock.picking", "action_confirm", [[bonId]], {});
    await appel(env, "stock.picking", "action_assign", [[bonId]], {});
    const mv = await appel(env, "stock.move", "search_read", [[["picking_id", "=", bonId]], ["id", "product_uom_qty"]], { limit: 500 });
    for (const m of mv) await appel(env, "stock.move", "write", [[m.id], { quantity: m.product_uom_qty, picked: true }], {});
    let r; try { r = await appel(env, "stock.picking", "button_validate", [[bonId]], {}); } catch (e) { r = String(e.message || e).slice(0, 300); }
    try { await appel(env, "stock.picking", "message_post", [[bonId]], { body: "Bon créé après coup : la facture " + sfDe + " avait été faite sans commande, le stock n'avait pas été déduit (demande NBD du 19/12/2026)." }); } catch (e) {}
    const b = await appel(env, "stock.picking", "read", [[bonId], ["name", "state", "carrier_tracking_ref"]], {});
    return json({ ok: b && b[0] && b[0].state === "done", bon: b && b[0], validation: r && r.res_model ? r.res_model : r, lignes });
  }
  const vsDe = String(u.searchParams.get("vers-showroom") || "").trim();
  if (/^S\d{4,}$/.test(vsDe)) {
    // Transfert interne WH/Stock → WH/PRESENTATION à partir des lignes d'un devis,
    // devis gardé comme justificatif (16/12 : S00461, « un carton de chaque »
    // pour les échantillons et les armoires du showroom). &essai=1 : rien n'est écrit.
    // On ne transfère jamais plus que le libre (quantité − réservé) de WH/Stock.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const essai = !!u.searchParams.get("essai");
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", vsDe]], ["id", "name", "state"]], { limit: 1 });
    if (!so || !so[0]) return erreur("Devis introuvable.", 404, "introuvable");
    const deja = await appel(env, "stock.picking", "search_read", [[["origin", "=", vsDe + " showroom"], ["state", "!=", "cancel"]], ["id", "name", "state"]], {});
    if (deja.length) return json({ ok: false, motif: "transfert déjà créé", deja });
    const lieux = await appel(env, "stock.location", "search_read", [[["complete_name", "in", ["WH/Stock", "WH/PRESENTATION"]]], ["id", "complete_name"]], {});
    const src = lieux.find((l) => l.complete_name === "WH/Stock"), dst = lieux.find((l) => l.complete_name === "WH/PRESENTATION");
    if (!src || !dst) return erreur("emplacements introuvables", 500, "lieux");
    const types = await appel(env, "stock.picking.type", "search_read", [[["code", "=", "internal"]], ["id", "name", "warehouse_id"]], { limit: 5 });
    if (!types.length) return erreur("pas de type de transfert interne", 500, "type");
    const lg = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", so[0].id], ["display_type", "=", false], ["is_delivery", "=", false]],
      ["product_id", "product_uom_qty"]], { limit: 400 });
    const voulu = {};
    for (const l of lg) if (l.product_id) voulu[l.product_id[0]] = (voulu[l.product_id[0]] || 0) + Number(l.product_uom_qty || 0);
    const ids = Object.keys(voulu).map(Number);
    const qs = await appel(env, "stock.quant", "search_read", [[["product_id", "in", ids], ["location_id", "=", src.id]], ["product_id", "quantity", "reserved_quantity"]], { limit: 2000 });
    const libre = {};
    for (const q of qs) libre[q.product_id[0]] = (libre[q.product_id[0]] || 0) + Number(q.quantity || 0) - Number(q.reserved_quantity || 0);
    const noms = {}; for (const l of lg) if (l.product_id) noms[l.product_id[0]] = l.product_id[1];
    const lignes = [], courts = [];
    for (const id of ids) {
      const q = Math.max(0, Math.min(voulu[id], Math.floor(libre[id] || 0)));
      if (q < voulu[id]) courts.push({ produit: noms[id], voulu: voulu[id], libre: Math.floor(libre[id] || 0), transfere: q });
      if (q > 0) lignes.push({ product_id: id, q });
    }
    const total = lignes.reduce((t, l) => t + l.q, 0);
    if (essai) return json({ ok: true, essai: true, references: lignes.length, pieces: total, courts });
    const pid = await appel(env, "stock.picking", "create", [{ picking_type_id: types[0].id, location_id: src.id, location_dest_id: dst.id,
      origin: vsDe + " showroom",
      move_ids: lignes.map((l) => [0, 0, { product_id: l.product_id, product_uom_qty: l.q, location_id: src.id, location_dest_id: dst.id }]) }], {});
    const bonId = Array.isArray(pid) ? pid[0] : pid;
    await appel(env, "stock.picking", "action_confirm", [[bonId]], {});
    await appel(env, "stock.picking", "action_assign", [[bonId]], {});
    const mv = await appel(env, "stock.move", "search_read", [[["picking_id", "=", bonId]], ["id", "product_uom_qty", "quantity"]], { limit: 500 });
    for (const m of mv) await appel(env, "stock.move", "write", [[m.id], { quantity: m.product_uom_qty, picked: true }], {});
    const r = await appel(env, "stock.picking", "button_validate", [[bonId]], {});
    const b = await appel(env, "stock.picking", "read", [[bonId], ["name", "state"]], {});
    try { await appel(env, "stock.picking", "message_post", [[bonId]], { body: "Échantillons et armoires du showroom, justificatif : devis " + vsDe + " (demande NBD du 16/12/2026)." }); } catch (e) {}
    return json({ ok: b && b[0] && b[0].state === "done", bon: b && b[0], validation: r && r.res_model ? r.res_model : r, references: lignes.length, pieces: total, courts });
  }
  const annDe = String(u.searchParams.get("annuler-devis") || "").trim();
  if (/^S\d{4,}$/.test(annDe)) {
    // Annule un devis qui n'est pas une vente (16/12 : S00461, justificatif du transfert showroom).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", annDe]], ["id", "state", "picking_ids", "invoice_ids"]], { limit: 1 });
    if (!so || !so[0]) return erreur("Devis introuvable.", 404, "introuvable");
    if (!["draft", "sent"].includes(so[0].state) || so[0].picking_ids.length || so[0].invoice_ids.length) return json({ ok: false, motif: "pas un simple devis", commande: so[0] });
    const note = String(u.searchParams.get("note") || "").slice(0, 300);
    if (note) try { await appel(env, "sale.order", "message_post", [[so[0].id]], { body: note }); } catch (e) {}
    let r; try { r = await appel(env, "sale.order", "action_cancel", [[so[0].id]], {}); } catch (e) { r = String(e.message || e).slice(0, 200); }
    const apres = await appel(env, "sale.order", "read", [[so[0].id], ["state"]], {});
    return json({ ok: apres && apres[0] && apres[0].state === "cancel", etat: apres && apres[0] && apres[0].state, retour: r });
  }
  const invDe = String(u.searchParams.get("inventaire") || "").trim();
  if (/^\d{8,14}$/.test(invDe)) {
    // Écriture d'inventaire sur WH/Stock, à la demande de NBD (15/12 : peigne
    // 052, « il m'en reste 1 seul dans la boîte »). En GET parce que le
    // navigateur intégré ne passe pas les POST ; protégé par la clé ET par
    // `avant` : on n'écrit que si Odoo compte bien ce que l'on croit.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const nv = Number(u.searchParams.get("quantite"));
    const avant = Number(u.searchParams.get("avant"));
    if (!(nv >= 0) || !Number.isFinite(avant)) return erreur("quantite et avant obligatoires", 400, "parametres");
    const pr = await appel(env, "product.product", "search_read", [[["barcode", "=", invDe]], ["id", "name"]], { limit: 1 });
    if (!pr || !pr[0]) return erreur("Article introuvable.", 404, "introuvable");
    const q = await appel(env, "stock.quant", "search_read", [[["product_id", "=", pr[0].id], ["location_id.complete_name", "=", "WH/Stock"]],
      ["id", "quantity", "reserved_quantity"]], { limit: 5 });
    const total = q.reduce((t, x) => t + (Number(x.quantity) || 0), 0);
    if (q.length !== 1 || Math.abs(total - avant) > 0.001) return json({ ok: false, motif: "stock actuel différent", actuel: total, lignes: q.length });
    if (nv < (Number(q[0].reserved_quantity) || 0)) return json({ ok: false, motif: "moins que le réservé", reserve: q[0].reserved_quantity });
    await appel(env, "stock.quant", "write", [[q[0].id], { inventory_quantity: nv }], {});
    const motif = String(u.searchParams.get("motif") || "").trim().slice(0, 60);
    await appel(env, "stock.quant", "action_apply_inventory", [[q[0].id]], motif ? { context: { inventory_name: motif } } : {});
    const apres = await appel(env, "stock.quant", "read", [[q[0].id], ["quantity", "reserved_quantity"]], {});
    return json({ ok: true, produit: pr[0], avant: total, apres: apres && apres[0] });
  }
  const lotDe = String(u.searchParams.get("inventaire-lot") || "").trim();
  if (lotDe) {
    // Inventaire complet en un passage (26/12 : comptage du 24/12, ~110 réfs).
    // Format : REF:avant:nouveau,REF:avant:nouveau… (default_code, WH/Stock).
    // Tout est vérifié AVANT d'écrire : si une seule ligne ne colle pas
    // (stock actuel différent, sous le réservé, réf inconnue), rien n'est écrit.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const lignes = lotDe.split(",").map(x => x.split(":")).map(([r, a, n]) => ({ r, a: Number(a), n: Number(n) }));
    if (!lignes.length || lignes.length > 300 || lignes.some(l => !/^[A-Z]-\d\d$/.test(l.r) || !(l.n >= 0) || !Number.isFinite(l.a)))
      return erreur("format : REF:avant:nouveau,…", 400, "parametres");
    const essai = u.searchParams.get("essai") === "1";
    const motif = String(u.searchParams.get("motif") || "").trim().slice(0, 60);
    const prods = await appel(env, "product.product", "search_read", [[["default_code", "in", lignes.map(l => l.r)]], ["id", "default_code"]], { limit: 400 });
    const pid = Object.fromEntries(prods.map(p => [p.default_code, p.id]));
    const quants = await appel(env, "stock.quant", "search_read", [[["product_id", "in", prods.map(p => p.id)], ["location_id", "=", 5]],
      ["id", "product_id", "quantity", "reserved_quantity"]], { limit: 1000 });
    const parP = {};
    for (const q of quants) (parP[q.product_id[0]] = parP[q.product_id[0]] || []).push(q);
    const refus = [];
    for (const l of lignes) {
      const id = pid[l.r];
      if (!id) { refus.push([l.r, "réf inconnue"]); continue; }
      const qs = parP[id] || [];
      const tot = qs.reduce((t, x) => t + (Number(x.quantity) || 0), 0);
      if (qs.length > 1) refus.push([l.r, "plusieurs lignes de stock"]);
      else if (Math.abs(tot - l.a) > 0.001) refus.push([l.r, "stock actuel " + tot]);
      else if (qs[0] && l.n < (Number(qs[0].reserved_quantity) || 0)) refus.push([l.r, "sous le réservé " + qs[0].reserved_quantity]);
      l.id = id; l.q = qs[0];
    }
    if (refus.length || essai) return json({ ok: !refus.length, essai, refus, n: lignes.length });
    const ids = [];
    for (const l of lignes) {
      if (l.q) { await appel(env, "stock.quant", "write", [[l.q.id], { inventory_quantity: l.n }], {}); ids.push(l.q.id); }
      else ids.push(await appel(env, "stock.quant", "create", [{ product_id: l.id, location_id: 5, inventory_quantity: l.n }], {}));
    }
    await appel(env, "stock.quant", "action_apply_inventory", [ids], motif ? { context: { inventory_name: motif } } : {});
    const apres = await appel(env, "stock.quant", "read", [ids, ["product_id", "quantity"]], {});
    const qa = Object.fromEntries(apres.map(a => [a.product_id[0], Number(a.quantity) || 0]));
    const ko = lignes.filter(l => Math.abs((qa[l.id] || 0) - l.n) > 0.001).map(l => [l.r, qa[l.id]]);
    return json({ ok: !ko.length, n: lignes.length, ecarts_apres: ko });
  }
  const libDe = String(u.searchParams.get("libeller") || "").trim();
  if (/^\d{8,14}$/.test(libDe)) {
    // Donne un motif (« Perte »…) au dernier ajustement d'inventaire d'un
    // article, fait aujourd'hui (15/12 : peigne 052, 5 → 1 = perte).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const texte = String(u.searchParams.get("texte") || "").trim().slice(0, 60);
    if (!texte) return erreur("texte obligatoire", 400, "parametres");
    const pr = await appel(env, "product.product", "search_read", [[["barcode", "=", libDe]], ["id", "name"]], { limit: 1 });
    if (!pr || !pr[0]) return erreur("Article introuvable.", 404, "introuvable");
    const jour = new Date(Date.now() - 36 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
    const mv = await appel(env, "stock.move", "search_read", [[["product_id", "=", pr[0].id], ["state", "=", "done"],
      ["is_inventory", "=", true], ["date", ">=", jour]], ["id", "reference", "product_uom_qty", "location_id", "location_dest_id", "date"]],
      { limit: 1, order: "date desc, id desc" });
    if (!mv || !mv[0]) return json({ ok: false, motif: "aucun ajustement récent" });
    await appel(env, "stock.move", "write", [[mv[0].id], { reference: texte }], {});
    const apres = await appel(env, "stock.move", "read", [[mv[0].id], ["reference", "product_uom_qty", "location_id", "location_dest_id", "date"]], {});
    return json({ ok: true, avant: mv[0], apres: apres && apres[0] });
  }
  const tpDe = String(u.searchParams.get("inviter-tp") || "").trim();
  if (/^S\d{4,}$/.test(tpDe)) {
    // Invitation Trustpilot à la main pour une commande (19/12) — une seule fois par commande.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const { inviterTrustpilot } = await import("../_trustpilot.js");
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", tpDe]], ["id"]], { limit: 1 });
    if (!so || !so[0]) return erreur("Commande introuvable.", 404, "introuvable");
    const journal = [];
    await inviterTrustpilot(env, so[0].id, journal);
    return json({ ok: true, afs: !!env.TRUSTPILOT_AFS, journal });
  }
  const champsDe = String(u.searchParams.get("champs") || "").trim();
  if (/^[a-z_.]{3,40}$/.test(champsDe)) {
    // Liste des champs d'un modèle Odoo (diagnostic, lecture seule).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const f = await appel(env, champsDe, "fields_get", [], { attributes: ["type", "string"] });
    const filtre = String(u.searchParams.get("filtre") || "");
    return json(Object.fromEntries(Object.entries(f || {}).filter(([k]) => !filtre || k.includes(filtre)).map(([k, v]) => [k, v.type + " — " + v.string])));
  }
  const cherche = String(u.searchParams.get("chercher") || "").trim();
  if (/^[\w\/ -]{3,30}$/.test(cherche)) {
    // Retrouve un bon ou une facture par son numéro (19/12 : « 00516 »).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const bons = await appel(env, "stock.picking", "search_read", [[["name", "ilike", cherche]],
      ["id", "name", "state", "origin", "partner_id", "sale_id", "carrier_tracking_ref", "picking_type_code"]], { limit: 10 });
    const factures = await appel(env, "account.move", "search_read", [[["name", "ilike", cherche], ["move_type", "in", ["out_invoice", "out_refund"]]],
      ["id", "name", "state", "invoice_origin", "partner_id", "amount_total", "payment_state", "invoice_date"]], { limit: 10 });
    return json({ bons, factures });
  }
  const suiviBon = Number(u.searchParams.get("suivi-bon") || 0);
  if (suiviBon > 0) {
    // Même chose que le POST « suivi », en GET pour le navigateur intégré
    // (19/12 : colis bpost passés en Mondial Relay à la main).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const suivi = String(u.searchParams.get("suivi") || "").trim().slice(0, 200);
    if (!suivi) return erreur("suivi requis", 400, "parametres");
    await appel(env, "stock.picking", "write", [[suiviBon], { carrier_tracking_ref: suivi, carrier_id: false }], {});
    const detail = String(u.searchParams.get("detail") || "").slice(0, 600);
    if (detail) try { await appel(env, "stock.picking", "message_post", [[suiviBon]], { body: detail }); } catch (e) {}
    const apres = await appel(env, "stock.picking", "read", [[suiviBon], ["name", "carrier_tracking_ref"]], {});
    return json({ ok: true, bon: apres && apres[0] });
  }
  const arcDe = String(u.searchParams.get("archiver") || "").trim();
  if (/^\d{8,14}$/.test(arcDe)) {
    // Archive un article qu'on n'achète plus (18/12 : 2 Phase Conditioner 04
    // et 05). Refuse s'il reste du stock à la vente ou une sortie en cours ;
    // le stock du showroom reste visible dans Odoo (filtre « Archivé »).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const pr = await appel(env, "product.product", "search_read", [[["barcode", "=", arcDe]], ["id", "name", "product_tmpl_id", "active"]], { limit: 1 });
    if (!pr || !pr[0]) return erreur("Article introuvable.", 404, "introuvable");
    const q = await appel(env, "stock.quant", "search_read", [[["product_id", "=", pr[0].id], ["location_id.complete_name", "=", "WH/Stock"], ["quantity", "!=", 0]], ["quantity"]], { limit: 5 });
    const mv = await appel(env, "stock.move", "search_count", [[["product_id", "=", pr[0].id], ["state", "not in", ["done", "cancel"]]]], {});
    if (q.length || mv) return json({ ok: false, motif: "stock à la vente ou mouvement en cours", stock: q, mouvements: mv });
    let r; try { r = await appel(env, "product.template", "write", [[pr[0].product_tmpl_id[0]], { active: false, sale_ok: false, purchase_ok: false }], {}); }
    catch (e) { r = String(e.message || e).slice(0, 300); }
    const apres = await appel(env, "product.template", "read", [[pr[0].product_tmpl_id[0]], ["name", "active", "sale_ok", "purchase_ok"]], { context: { active_test: false } });
    return json({ ok: !!(apres && apres[0] && apres[0].active === false), retour: r, apres: apres && apres[0] });
  }
  const stockDe = String(u.searchParams.get("stock") || "").trim();
  if (/^\d{8,14}$/.test(stockDe)) {
    // Stock d'un article et qui en tient la réservation (15/12 : « qui a les
    // peignes 052 réservés ? »). Quants par emplacement interne, puis les
    // mouvements sortants non terminés avec leur commande et leur client.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const pr = await appel(env, "product.product", "search_read", [[["barcode", "=", stockDe]], ["id", "name", "default_code", "standard_price", "list_price"]], { limit: 1 });
    if (!pr || !pr[0]) return erreur("Article introuvable.", 404, "introuvable");
    const quants = await appel(env, "stock.quant", "search_read", [[["product_id", "=", pr[0].id], ["location_id.usage", "=", "internal"]],
      ["location_id", "quantity", "reserved_quantity"]], { limit: 50 });
    const mouvements = await appel(env, "stock.move", "search_read", [[["product_id", "=", pr[0].id],
      ["state", "not in", ["done", "cancel", "draft"]], ["picking_code", "=", "outgoing"]],
      ["reference", "origin", "partner_id", "product_uom_qty", "quantity", "state", "picking_id", "date"]], { limit: 200, order: "date asc" });
    const bonIds = [...new Set(mouvements.filter((m) => m.picking_id).map((m) => m.picking_id[0]))];
    const bons = bonIds.length ? await appel(env, "stock.picking", "read", [bonIds, ["partner_id", "origin", "state"]], {}) : [];
    const parBon = {}; for (const b of bons) parBon[b.id] = b;
    // Prix d'achat réels : les dernières lignes de commande fournisseur (15/12 :
    // « on achète combien un déodorant ? »).
    let achats = [];
    try { achats = await appel(env, "purchase.order.line", "search_read", [[["product_id", "=", pr[0].id]],
      ["order_id", "partner_id", "product_qty", "price_unit", "currency_id", "date_order", "state"]], { limit: 10, order: "id desc" }); }
    catch (e) { achats = String((e && e.message) || e).slice(0, 160); }
    return json({ produit: pr[0], achats, quants, mouvements: mouvements.map((m) => {
      const b = m.picking_id ? parBon[m.picking_id[0]] : null;
      return Object.assign(m, { client: b && b.partner_id ? b.partner_id[1] : (m.partner_id ? m.partner_id[1] : null),
        commande: (b && b.origin) || m.origin || null, etat_bon: b ? b.state : null });
    }) });
  }
  const nomCommande = String(u.searchParams.get("commande") || "").trim();
  if (/^S\d{4,}$/.test(nomCommande)) {
    // Fiche d'une commande pour une étiquette faite à la main (adresse de
    // livraison, bons, poids) — sans session Odoo ouverte dans un navigateur.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", nomCommande]],
      ["id", "name", "state", "partner_id", "partner_shipping_id", "amount_total", "picking_ids", "note"]], { limit: 1 });
    if (!so || !so[0]) return erreur("Commande introuvable.", 404, "introuvable");
    const adr = await appel(env, "res.partner", "read", [[so[0].partner_shipping_id[0]],
      ["name", "parent_id", "street", "street2", "zip", "city", "country_id", "email", "phone"]], {});
    const bons = so[0].picking_ids.length ? await appel(env, "stock.picking", "read", [so[0].picking_ids,
      ["name", "state", "picking_type_code", "carrier_tracking_ref", "carrier_id", "x_colis"]], {}) : [];
    return json({ commande: so[0], adresse: adr && adr[0], bons });
  }
  const bonId = Number(u.searchParams.get("bon") || 0);
  if (bonId > 0) {
    // Fiche d'un bon pour comprendre pourquoi NBD ne le voit pas dans Odoo
    // (11/12 : WH/OUT/00461-00462, La Boutique du Barber).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const b = await appel(env, "stock.picking", "read", [[bonId], ["name", "state", "picking_type_id", "company_id",
      "location_id", "location_dest_id", "partner_id", "origin", "date_done", "scheduled_date", "create_uid", "write_uid",
      "user_id", "sale_id", "backorder_id", "carrier_tracking_ref"]], {});
    let msgs = [];
    try { msgs = await appel(env, "mail.message", "search_read", [[["model", "=", "stock.picking"], ["res_id", "=", bonId]],
      ["date", "author_id", "body", "message_type", "tracking_value_ids"]], { limit: 20, order: "id desc" }); } catch (e) { msgs = String(e); }
    return json({ bon: b && b[0], messages: msgs });
  }
  const lignesDe = u.searchParams.get("lignes");
  if (lignesDe) {
    // Lignes d'une commande avec EAN, quantité, prix et remise : sert à
    // refaire un devis à l'identique (10/12 : Pietro, S00357 + 3 brosses).
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const { appel } = await import("../_odoo.js");
    const so = await appel(env, "sale.order", "search_read", [[["name", "=", String(lignesDe)]], ["id", "name", "amount_untaxed", "pricelist_id"]], { limit: 1 });
    if (!so || !so[0]) return erreur("Commande introuvable.", 404, "introuvable");
    const lg = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", so[0].id]],
      ["product_id", "name", "product_uom_qty", "price_unit", "discount", "price_subtotal", "display_type", "is_delivery"]], { limit: 400 });
    const ids = [...new Set(lg.filter((l) => l.product_id).map((l) => l.product_id[0]))];
    const pp = ids.length ? await appel(env, "product.product", "read", [ids, ["barcode", "default_code"]], {}) : [];
    const ean = {}; for (const p of pp) ean[p.id] = p.barcode;
    return json({ commande: so[0], lignes: lg.map((l) => Object.assign(l, { ean: l.product_id ? ean[l.product_id[0]] : null })) });
  }
  const controle = Number(u.searchParams.get("controle") || 0);
  if (controle > 0) {
    // Compare la commande (ce que le client a payé) et le bon (ce qu'Odoo
    // fait préparer), ligne par ligne. Sert à vérifier un bon de préparation.
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    const t = await lireImpression(env.DB, controle);
    const { appel } = await import("../_odoo.js");
    const so = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", Number(t.commande_id)]],
      ["product_id", "name", "product_uom_qty", "display_type", "is_delivery"]], { limit: 400 });
    const bons = await appel(env, "stock.picking", "search_read", [[["sale_id", "=", Number(t.commande_id)]],
      ["id", "name", "state", "picking_type_code", "backorder_id"]], { limit: 20 });
    const mv = await appel(env, "stock.move", "search_read", [[["picking_id", "in", bons.map((b) => b.id)]],
      ["picking_id", "product_id", "product_uom_qty", "quantity", "state"]], { limit: 800 });
    return json({ lignes: so, bons, mouvements: mv });
  }
  const doc = Number(u.searchParams.get("doc") || 0);
  if (doc > 0) {
    const t = await lireImpression(env.DB, doc);
    if (!t) return erreur("Travail introuvable.", 404, "introuvable");
    if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
    if (u.searchParams.get("diag")) {
      // Diagnostic : chaque étape à part, pour savoir laquelle casse.
      const etapes = {};
      const essai = async (nom, f) => { const t0 = Date.now(); try { const r = await f(); etapes[nom] = { ok: true, ms: Date.now() - t0, r: String(JSON.stringify(r) || "").slice(0, 200) }; return r; } catch (e) { etapes[nom] = { ok: false, ms: Date.now() - t0, e: String((e && e.stack) || e).slice(0, 600) }; return null; } };
      const { appel } = await import("../_odoo.js");
      const { etiquettesPng } = await import("../_sendcloud.js");
      await essai("odoo", () => appel(env, "stock.picking", "read", [[Number(t.bon_id)], ["name"]], {}));
      if (t.envoi_id) await essai("sendcloud", async () => (await etiquettesPng(env, t.envoi_id)).map((x) => x.png.length));
      await essai("document", async () => (await documentImpression(env, t)).length);
      return json({ travail: t.id, etapes });
    }
    try {
      const html = await documentImpression(env, t);
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    } catch (e) {
      const motif = String((e && e.message) || e).slice(0, 240);
      await finirImpression(env.DB, doc, false, motif);
      return erreur(motif, 503, "document");
    }
  }
  // La page du Dell passe toutes les 20 s : c'est l'horloge du rattrapage
  // des étiquettes manquantes (au plus une passe toutes les 3 minutes).
  if (typeof waitUntil === "function") { try { waitUntil(rattraperSiDu(env)); } catch (e) { /* tant pis */ } }
  if (typeof waitUntil === "function") { try { waitUntil(validerBonsPartisSiDu(env)); } catch (e) { /* tant pis */ } }
  const l = await listerImpressions(env.DB, u.searchParams.get("poste") || "");
  // Version du déploiement : la page du Dell se recharge seule quand elle change.
  l.version = String((env && env.CF_PAGES_COMMIT_SHA) || "").slice(0, 12);
  return json(l);
}

export async function onRequestPost({ request, env }) {
  if (!autorise(request, env)) return erreur("Refusé.", 403, "refuse");
  if (!env.DB) return erreur("Base indisponible.", 503, "base");
  let c = {};
  try { c = await request.json(); } catch (e) { /* vide */ }
  const id = Number(c.id || 0);
  switch (c.action) {
    case "prendre": return json({ pris: id > 0 && await prendreImpression(env.DB, id) });
    case "fait": await finirImpression(env.DB, id, true); return json({ ok: true });
    case "erreur": await finirImpression(env.DB, id, false, c.motif); return json({ ok: true });
    case "relancer": await relancerImpression(env.DB, id); return json({ ok: true });
    case "suivi": {
      // Étiquettes faites à la main (SendCloud) : on note les suivis sur le
      // bon, et on retire le transporteur — sinon « Valider » ferait créer
      // d'autres étiquettes par la règle Odoo, ou par le connecteur.
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel } = await import("../_odoo.js");
      const bonId = Number(c.bonId || 0);
      const suivi = String(c.suivi || "").slice(0, 900);
      // effacer=true : retire le suivi d'un envoi annulé (S00648, 7/12).
      if (!(bonId > 0) || (!suivi && !c.effacer)) return erreur("bonId et suivi requis.", 400, "parametres");
      await appel(env, "stock.picking", "write", [[bonId], { carrier_tracking_ref: c.effacer ? false : suivi, carrier_id: false }], {});
      if (c.detail) await appel(env, "stock.picking", "message_post", [[bonId]], { body: String(c.detail).slice(0, 1500) });
      return json({ ok: true });
    }
    case "lignes-references": {
      // Après une renumérotation : les lignes des devis gardent dans leur
      // description le « [ancienne réf] » copié à leur création. On le
      // remplace par la référence actuelle, sur les devis et commandes pas
      // encore livrés. essai=true : ne fait que compter.
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel } = await import("../_odoo.js");
      const lignes = await appel(env, "sale.order.line", "search_read", [[
        ["order_id.state", "in", ["draft", "sent", "sale"]], ["display_type", "=", false],
        ["product_id", "!=", false], ["name", "=like", "[%"], ["qty_delivered", "=", 0]],
        ["id", "order_id", "name", "product_id"]], { limit: 3000 });
      const ids = [...new Set(lignes.map((l) => l.product_id[0]))];
      const pr = ids.length ? await appel(env, "product.product", "read", [ids, ["default_code"]], {}) : [];
      const ref = {}; for (const p of pr) ref[p.id] = p.default_code || "";
      const aFaire = [];
      for (const l of lignes) {
        const m = String(l.name).match(/^\[([^\]]+)\]\s*/);
        const nouv = ref[l.product_id[0]];
        if (m && nouv && m[1] !== nouv) aFaire.push({ id: l.id, cmd: l.order_id[1], av: m[1], ap: nouv, name: "[" + nouv + "] " + String(l.name).slice(m[0].length) });
      }
      if (!c.essai) for (const x of aFaire) await appel(env, "sale.order.line", "write", [[x.id], { name: x.name }], {});
      return json({ ok: true, lignes: aFaire.length, commandes: [...new Set(aFaire.map((x) => x.cmd))], exemples: aFaire.slice(0, 8).map((x) => x.cmd + " " + x.av + "→" + x.ap), fait: !c.essai });
    }
    case "references": {
      // Renumérotation des références internes (nouveau trajet de
      // préparation, 02/12). N'écrit QUE default_code, rien d'autre.
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel } = await import("../_odoo.js");
      const liste = Array.isArray(c.liste) ? c.liste.slice(0, 300) : [];
      const faits = [];
      for (const x of liste) {
        const id = Number(x && x.id), ref = String((x && x.ref) || "").slice(0, 40);
        if (!(id > 0) || !ref) continue;
        await appel(env, "product.product", "write", [[id], { default_code: ref }], {});
        faits.push(id);
      }
      return json({ ok: true, faits: faits.length });
    }
    case "reexpedier": {
      // Reprend l'étiquette d'une commande payée sur le site (après un échec).
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const ref = String(c.ref || "");
      const p = await env.DB.prepare("SELECT * FROM paiements WHERE (ref = ? OR odoo_nom = ?) AND statut = 'paye' LIMIT 1").bind(ref, ref).first();
      if (!p) return erreur("Paiement introuvable.", 404, "introuvable");
      const { reexpedier } = await import("../_apres_paiement.js");
      const r = await reexpedier(env, p);
      return json({ ok: !!r.suivi, suivi: r.suivi, journal: r.journal });
    }
    case "rattraper": {
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      return json(await rattraper(env));
    }
    case "recreer-devis": {
      // Refaire en brouillon un devis effacé d'Odoo (5/12 : S00615 de Dzz
      // barber), à partir des lignes que le portier a notées dans la feuille
      // « Devis nishman ». Copie le client, la position fiscale et la liste
      // de prix d'une commande modèle du même client. N'ENVOIE RIEN.
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel, produitsParEan } = await import("../_odoo.js");
      const lignes = Array.isArray(c.lignes) ? c.lignes.slice(0, 200) : [];
      if (!lignes.length || !(c.modele || c.client)) return erreur("modele (ou client) et lignes requis.", 400, "parametres");
      let mod;
      if (c.modele) {
        mod = await appel(env, "sale.order", "search_read", [[["name", "=", String(c.modele)]],
          ["partner_id", "partner_invoice_id", "partner_shipping_id", "fiscal_position_id", "pricelist_id"]], { limit: 1 });
        if (!mod || !mod[0]) return erreur("Commande modèle introuvable.", 404, "introuvable");
      } else {
        // Nouveau client (12/12 : QUEEN BARBER, devis CMD-20261211-H63
        // refusé par le portier, fiche jamais créée). On cherche d'abord
        // par numéro de TVA, puis par e-mail, avant de créer.
        const k = c.client || {};
        const vat = String(k.vat || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
        let pid = null;
        if (vat) { const f = await appel(env, "res.partner", "search", [[["vat", "=", vat]]], { limit: 1 }); if (f && f[0]) pid = f[0]; }
        if (!pid && k.email) { const f = await appel(env, "res.partner", "search", [[["email", "=ilike", String(k.email)]]], { limit: 1 }); if (f && f[0]) pid = f[0]; }
        if (!pid) {
          const pays = await appel(env, "res.country", "search", [[["code", "=", String(k.country || "BE").toUpperCase()]]], { limit: 1 });
          const vals = { name: String(k.name || "").slice(0, 120), is_company: true, email: k.email || false,
            phone: k.phone || false, street: k.street || false, zip: k.zip || false, city: k.city || false,
            country_id: pays && pays[0] ? pays[0] : false };
          if (!vals.name) return erreur("client.name requis.", 400, "parametres");
          if (c.essai) return json({ ok: true, essai: true, creerait: vals, vat });
          pid = await appel(env, "res.partner", "create", [vals], {});
          if (Array.isArray(pid)) pid = pid[0];
          // La TVA à part : un numéro refusé par la vérification d'Odoo ne
          // doit pas empêcher la fiche d'exister.
          if (vat) { try { await appel(env, "res.partner", "write", [[pid], { vat }], {}); } catch (e) { /* on garde la fiche */ } }
        }
        mod = [{ partner_id: [pid], partner_invoice_id: [pid], partner_shipping_id: [pid], fiscal_position_id: false, pricelist_id: false }];
      }
      const pr = await produitsParEan(env, lignes.map((l) => l.ean));
      const manquants = lignes.filter((l) => !pr[l.ean]).map((l) => l.ean);
      if (manquants.length) return json({ ok: false, manquants });
      const rang = (l) => String((pr[l.ean] || {}).ref || "~");
      const triees = lignes.slice().sort((a, b) => rang(a).localeCompare(rang(b), "fr", { numeric: true }));
      const m = mod[0];
      const valeurs = {
        partner_id: m.partner_id[0], partner_invoice_id: m.partner_invoice_id[0],
        partner_shipping_id: m.partner_shipping_id[0],
        client_order_ref: String(c.ref || "").slice(0, 60) || false,
        note: String(c.note || "").slice(0, 1500) || false,
        // Sans pu : Odoo applique la liste de prix du client (devis neuf, 9/12).
        order_line: triees.map((l) => [0, 0, Object.assign({ product_id: pr[l.ean].id,
          product_uom_qty: Number(l.q) },
          l.pu != null ? { price_unit: Number(l.pu) } : {},
          c.remise ? { discount: Number(c.remise) } : {})]),
      };
      if (m.fiscal_position_id) valeurs.fiscal_position_id = m.fiscal_position_id[0];
      if (m.pricelist_id) valeurs.pricelist_id = m.pricelist_id[0];
      if (c.essai) return json({ ok: true, essai: true, lignes: triees.length });
      const nouv = await appel(env, "sale.order", "create", [valeurs], {});
      const id = Array.isArray(nouv) ? nouv[0] : nouv;
      // Les prix saisis priment : on les réécrit si la liste de prix les a recalculés.
      const ecrites = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", id]], ["id", "product_id", "price_unit"]], {});
      const voulu = {}; for (const l of triees) if (l.pu != null) voulu[pr[l.ean].id] = Number(l.pu);
      for (const l of ecrites) if (voulu[l.product_id[0]] !== undefined && Math.abs(l.price_unit - voulu[l.product_id[0]]) > 0.001)
        await appel(env, "sale.order.line", "write", [[l.id], { price_unit: voulu[l.product_id[0]] }], {});
      if (c.message) await appel(env, "sale.order", "message_post", [[id]], { body: String(c.message).slice(0, 1500) });
      const so = await appel(env, "sale.order", "read", [[id], ["name", "state", "amount_untaxed", "amount_tax", "amount_total", "pricelist_id"]], {});
      const lg = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", id]], ["product_id", "product_uom_qty", "price_unit", "discount", "price_subtotal"]], {});
      return json({ ok: true, commande: so && so[0], lignes: lg });
    }
    case "peppol-fiche": {
      // Prépare une fiche client belge pour Peppol (coffre : regles/facturation-peppol.md).
      // Pays BE si absent, adresse Peppol 0208:<n° BCE> tirée du n° de TVA,
      // méthode d'envoi Peppol, format UBL BIS 3, puis vérification Odoo.
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel } = await import("../_odoo.js");
      const pid = Number(c.partnerId || 0);
      if (!(pid > 0)) return erreur("partnerId requis.", 400, "parametres");
      const f = (await appel(env, "res.partner", "read", [[pid], ["name", "vat", "country_id"]], {}))[0];
      const bce = String((f && f.vat) || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!/^BE[01]\d{9}$/.test(bce)) return erreur("Pas de n° de TVA belge sur la fiche.", 400, "tva");
      const vals = { peppol_eas: "0208", peppol_endpoint: bce.slice(2), invoice_sending_method: "peppol", invoice_edi_format: "ubl_bis3" };
      if (!f.country_id) {
        const be = await appel(env, "res.country", "search_read", [[["code", "=", "BE"]], ["id"]], { limit: 1 });
        vals.country_id = be[0].id;
      }
      if (c.essai) return json({ ok: true, essai: true, fiche: f, vals });
      await appel(env, "res.partner", "write", [[pid], vals], {});
      let verif = null;
      try { await appel(env, "res.partner", "button_account_peppol_check_partner_endpoint", [[pid]], {}); }
      catch (e) { verif = String(e.message || e).slice(0, 300); }
      const apres = (await appel(env, "res.partner", "read", [[pid], ["country_id", "peppol_eas", "peppol_endpoint", "invoice_sending_method", "invoice_edi_format", "peppol_verification_state"]], {}))[0];
      return json({ ok: true, avant: f, apres, verif });
    }
    case "prix-lignes": {
      // Réécrit le prix unitaire des lignes d'un DEVIS (brouillon ou envoyé),
      // par code-barres : { commande: "S00707", prix: { "<ean>": 1.5, ... } }.
      // Sert à appliquer le tarif distributeur (Odoo n'a aucune liste de prix).
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel } = await import("../_odoo.js");
      const so = await appel(env, "sale.order", "search_read", [[["name", "=", String(c.commande || "")]], ["id", "state"]], { limit: 1 });
      if (!so || !so[0]) return erreur("Commande introuvable.", 404, "introuvable");
      if (!/^(draft|sent)$/.test(so[0].state)) return erreur("Seul un devis se modifie ici (état " + so[0].state + ").", 409, "etat");
      const lignes = await appel(env, "sale.order.line", "search_read", [[["order_id", "=", so[0].id], ["display_type", "=", false]], ["id", "product_id", "price_unit"]], {});
      const prods = await appel(env, "product.product", "read", [lignes.map((l) => l.product_id[0]), ["barcode"]], {});
      const ean = {}; for (const p of prods) ean[p.id] = p.barcode;
      const prix = c.prix || {}; const faits = []; const sans = [];
      for (const l of lignes) {
        const v = prix[ean[l.product_id[0]]];
        if (v == null) { sans.push(l.product_id[1]); continue; }
        // `remise` (en %) : la remise par ligne que pose le site (code promo).
        if (!c.essai) await appel(env, "sale.order.line", "write", [[l.id], { price_unit: Number(v), discount: Number(c.remise) || 0 }], {});
        faits.push(l.product_id[1] + " : " + l.price_unit + " → " + v);
      }
      // trier=true : lignes rangées dans l'ordre de préparation, c.-à-d. par
      // référence interne (B-01, B-02 … Z-30), comme les rayons (13/12, S00755).
      let ordre = null;
      if (c.trier && !c.essai) {
        const refs = await appel(env, "product.product", "read", [lignes.map((l) => l.product_id[0]), ["default_code"]], {});
        const ref = {}; for (const p of refs) ref[p.id] = String(p.default_code || "~");
        const triees = lignes.slice().sort((a, b) => ref[a.product_id[0]].localeCompare(ref[b.product_id[0]], "fr", { numeric: true }));
        let seq = 10;
        for (const l of triees) { await appel(env, "sale.order.line", "write", [[l.id], { sequence: seq }], {}); seq += 10; }
        ordre = triees.map((l) => ref[l.product_id[0]]);
      }
      if (c.message && !c.essai) await appel(env, "sale.order", "message_post", [[so[0].id]], { body: String(c.message).slice(0, 1500) });
      const t = (await appel(env, "sale.order", "read", [[so[0].id], ["amount_untaxed", "amount_total"]], {}))[0];
      return json({ ok: true, essai: !!c.essai, faits, sans, total: t, ordre });
    }
    case "prix-produit": {
      // Change le prix pro catalogue d'un article dans Odoo (list_price), par
      // EAN : { ean, prix, avant?, essai? }. `avant` = le prix qu'on croit
      // en place ; s'il ne correspond pas, on n'écrit rien (10/12 : spray 05).
      // Le site relit les prix Odoo toutes les 10 min (_tarifs.js).
      if (!configureOdoo(env)) return erreur("Odoo n'est pas configuré.", 503, "odoo");
      const { appel } = await import("../_odoo.js");
      const p = await appel(env, "product.product", "search_read", [[["barcode", "=", String(c.ean || "")]], ["id", "name", "list_price", "product_tmpl_id"]], { limit: 2 });
      if (!p || p.length !== 1) return erreur("Article introuvable ou ambigu.", 404, "introuvable");
      const nv = Number(c.prix);
      if (!(nv > 0)) return erreur("Prix invalide.", 400, "parametres");
      if (c.avant != null && Math.abs(p[0].list_price - Number(c.avant)) > 0.005)
        return json({ ok: false, motif: "prix actuel différent", actuel: p[0].list_price, article: p[0].name });
      if (!c.essai) await appel(env, "product.template", "write", [[p[0].product_tmpl_id[0]], { list_price: nv }], {});
      const ap = (await appel(env, "product.product", "read", [[p[0].id], ["list_price"]], {}))[0];
      return json({ ok: true, essai: !!c.essai, article: p[0].name, avant: p[0].list_price, apres: ap.list_price });
    }
    case "ajouter": {
      // Réimpression ou impression d'un bon précis, par sa référence Odoo.
      const nouvel = await ajouterImpression(env.DB, { ref: c.ref, bonId: Number(c.bonId) || null,
        envoiId: c.envoiId || null, commandeId: Number(c.commandeId) || null, origine: "manuel" });
      return json({ ok: true, id: nouvel });
    }
    default: return erreur("Action inconnue.", 400, "action");
  }
}

export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
