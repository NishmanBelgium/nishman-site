/* ==========================================================================
   LE BON DE PRÉPARATION — la feuille qui part à l'imprimante avec les
   étiquettes.

   Ce n'est pas le rapport d'Odoo : celui-ci ne se télécharge qu'avec une
   session ouverte, pas avec la clé d'API du site. On le compose donc ici, à
   partir du bon de livraison, avec ce dont on a besoin pour préparer un
   colis et rien d'autre : la commande, le client, la liste à cocher, le
   nombre de colis, les suivis.

   Rend du HTML : une page A4 pour le bon, puis les étiquettes A6 quatre par
   feuille A4. La page /impression/ l'imprime tel quel.
   ========================================================================== */

import { appel } from "./_odoo.js";
import { etiquettesPng } from "./_sendcloud.js";

const esc = (v) => String(v == null ? "" : v)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function trouverBon(env, t) {
  if (t.bon_id) return Number(t.bon_id);
  if (!t.commande_id) return null;
  const b = await appel(env, "stock.picking", "search_read",
    [[["sale_id", "=", Number(t.commande_id)], ["picking_type_code", "=", "outgoing"], ["state", "!=", "cancel"]],
     ["id"]], { limit: 1, order: "id desc" });
  return (b && b[0] && b[0].id) || null;
}

export async function documentImpression(env, t) {
  const pages = [];
  const bonId = await trouverBon(env, t);

  if (bonId) {
    const lu = await appel(env, "stock.picking", "read", [[bonId],
      ["name", "origin", "partner_id", "scheduled_date", "carrier_tracking_ref", "x_colis", "state", "sale_id"]], {});
    const b = (lu && lu[0]) || {};
    let client = {};
    if (b.partner_id) {
      const f = await appel(env, "res.partner", "read", [[b.partner_id[0]],
        ["name", "street", "street2", "zip", "city", "country_id", "phone"]], {});
      client = (f && f[0]) || {};
    }
    let note = "";
    if (b.sale_id) {
      const so = await appel(env, "sale.order", "read", [[b.sale_id[0]], ["note"]], {});
      note = String((so && so[0] && so[0].note) || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    }
    const mv = await appel(env, "stock.move", "search_read",
      [[["picking_id", "=", bonId], ["state", "!=", "cancel"]], ["product_id", "product_uom_qty", "quantity"]], { limit: 400 });
    const ids = [...new Set((mv || []).map((m) => m.product_id && m.product_id[0]).filter(Boolean))];
    const pr = ids.length ? await appel(env, "product.product", "read", [ids, ["default_code", "name", "type"]], {}) : [];
    const parId = {};
    for (const p of pr || []) parId[p.id] = p;
    const lignes = (mv || [])
      .map((m) => ({ p: parId[m.product_id[0]] || {}, q: Number(m.product_uom_qty) || Number(m.quantity) || 0 }))
      .filter((l) => l.p.type !== "service")
      .sort((a, b2) => String(a.p.default_code || a.p.name).localeCompare(String(b2.p.default_code || b2.p.name)));
    const total = lignes.reduce((s, l) => s + l.q, 0);
    const suivis = String(b.carrier_tracking_ref || "").split(/[,\s]+/).filter(Boolean);

    pages.push(`<section class="page bon">
<header><div><h1>Bon de préparation</h1><p class="ref">${esc(b.origin || "")} · ${esc(b.name || "")}</p></div>
<div class="date">Imprimé le ${esc(new Date().toLocaleString("fr-BE", { timeZone: "Europe/Brussels" }))}</div></header>
<div class="client"><strong>${esc(client.name || "")}</strong><br>${esc(client.street || "")}${client.street2 ? "<br>" + esc(client.street2) : ""}<br>
${esc(client.zip || "")} ${esc(client.city || "")}${client.country_id ? " — " + esc(client.country_id[1]) : ""}${client.phone ? "<br>" + esc(client.phone) : ""}</div>
${note ? `<p class="note">Note : ${esc(note.slice(0, 400))}</p>` : ""}
<table><thead><tr><th class="ok">✓</th><th>Réf.</th><th>Article</th><th class="q">Qté</th></tr></thead><tbody>
${lignes.map((l) => `<tr><td class="ok">☐</td><td>${esc(l.p.default_code || "")}</td><td>${esc(l.p.name || "")}</td><td class="q">${esc(l.q)}</td></tr>`).join("\n")}
</tbody><tfoot><tr><td></td><td></td><td>Total articles</td><td class="q">${esc(total)}</td></tr></tfoot></table>
<p class="colis"><strong>${suivis.length || "?"} colis</strong>${suivis.length ? " — suivis : " + suivis.map(esc).join(", ") : ""}</p>
<p class="pied">Coller une étiquette par colis. Dépôt au point DPD / bpost indiqué sur l'étiquette.</p>
</section>`);
  } else {
    // Pas de bon : facture faite directement, sans commande (19/12, INV/2026/00516
    // Delannoy Line). On prépare d'après les lignes de la facture.
    const m = String(t.ref || "").match(/INV\/\d{4}\/\d+/);
    if (m) {
      const fa = await appel(env, "account.move", "search_read", [[["name", "=", m[0]]],
        ["id", "name", "partner_id", "partner_shipping_id"]], { limit: 1 });
      if (fa && fa[0]) {
        const f = fa[0];
        const pid = (f.partner_shipping_id && f.partner_shipping_id[0]) || (f.partner_id && f.partner_id[0]);
        const cl = pid ? await appel(env, "res.partner", "read", [[pid], ["name", "street", "street2", "zip", "city", "country_id", "phone"]], {}) : [];
        const client = (cl && cl[0]) || {};
        const li = await appel(env, "account.move.line", "search_read", [[["move_id", "=", f.id], ["display_type", "=", "product"]],
          ["product_id", "name", "quantity"]], { limit: 400 });
        const ids = [...new Set((li || []).map((l) => l.product_id && l.product_id[0]).filter(Boolean))];
        const pr = ids.length ? await appel(env, "product.product", "read", [ids, ["default_code", "name", "type"]], {}) : [];
        const parId = {};
        for (const p of pr || []) parId[p.id] = p;
        const lignes = (li || []).map((l) => ({ p: (l.product_id && parId[l.product_id[0]]) || { name: l.name }, q: Number(l.quantity) || 0 }))
          .filter((l) => l.p.type !== "service")
          .sort((a, b2) => String(a.p.default_code || a.p.name).localeCompare(String(b2.p.default_code || b2.p.name)));
        const total = lignes.reduce((s, l) => s + l.q, 0);
        pages.push(`<section class="page bon">
<header><div><h1>Bon de préparation</h1><p class="ref">${esc(f.name)} · facture sans bon de sortie</p></div>
<div class="date">Imprimé le ${esc(new Date().toLocaleString("fr-BE", { timeZone: "Europe/Brussels" }))}</div></header>
<div class="client"><strong>${esc(client.name || "")}</strong><br>${esc(client.street || "")}${client.street2 ? "<br>" + esc(client.street2) : ""}<br>
${esc(client.zip || "")} ${esc(client.city || "")}${client.country_id ? " — " + esc(client.country_id[1]) : ""}${client.phone ? "<br>" + esc(client.phone) : ""}</div>
<p class="note">Attention : cette facture n'a pas de commande ni de bon de sortie dans Odoo — le stock n'a pas été déduit.</p>
<table><thead><tr><th class="ok">✓</th><th>Réf.</th><th>Article</th><th class="q">Qté</th></tr></thead><tbody>
${lignes.map((l) => `<tr><td class="ok">☐</td><td>${esc(l.p.default_code || "")}</td><td>${esc(l.p.name || "")}</td><td class="q">${esc(l.q)}</td></tr>`).join("\n")}
</tbody><tfoot><tr><td></td><td></td><td>Total articles</td><td class="q">${esc(total)}</td></tr></tfoot></table>
<p class="pied">Coller une étiquette par colis. Dépôt au point DPD / bpost indiqué sur l'étiquette.</p>
</section>`);
      }
    }
  }

  if (t.envoi_id) {
    const etiq = await etiquettesPng(env, t.envoi_id);
    for (let i = 0; i < etiq.length; i += 4) {
      const groupe = etiq.slice(i, i + 4);
      pages.push(`<section class="page etiquettes">${groupe.map((e) =>
        `<img alt="Étiquette ${esc(e.suivi)}" src="data:${esc(e.type.split(";")[0])};base64,${e.png}">`).join("")}</section>`);
    }
  }

  if (!pages.length) throw new Error("rien à imprimer (ni bon ni envoi)");
  return pages.join("\n");
}
