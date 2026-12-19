/* ==========================================================================
   INVITATION TRUSTPILOT AUTOMATIQUE (19/12/2026, demande NBD)

   Après chaque commande payée sur le site, on écrit à l'adresse
   « Automatic Feedback Service » de Trustpilot (secret TRUSTPILOT_AFS, dans
   Cloudflare — l'adresse n'est pas dans le dépôt public). Le courriel ne va
   QU'À Trustpilot et porte un bloc JSON qui dit à qui envoyer l'invitation.
   C'est Trustpilot qui écrit ensuite au client (7 jours plus tard, réglage
   de la « configuration rapide »), et l'avis porte la mention « Vérifié ».

   Pourquoi pas une copie cachée sur la facture : les mails Odoo (mail.mail)
   n'ont pas de champ BCC, et une copie visible montrerait l'adresse au client.

   Règles Trustpilot : tous les clients sont invités (pas seulement les
   contents), aucune contrepartie. Offre gratuite : 50 invitations par mois,
   au-delà Trustpilot les ignore.

   Ne lève jamais : un avis manqué ne doit pas arrêter une commande.
   ========================================================================== */

import { appel } from "./_odoo.js";

const MARQUEUR = "[trustpilot-invitation]";

export async function inviterTrustpilot(env, orderId, journal) {
  const afs = String((env && env.TRUSTPILOT_AFS) || "").trim();
  if (!afs || !orderId) return;
  try {
    const deja = await appel(env, "mail.message", "search_count", [[["model", "=", "sale.order"],
      ["res_id", "=", Number(orderId)], ["body", "like", "%" + MARQUEUR + "%"]]], {});
    if (deja) return;
    const lu = await appel(env, "sale.order", "read", [[Number(orderId)], ["name", "partner_id"]], {});
    const so = lu && lu[0];
    if (!so || !so.partner_id) return;
    const pa = await appel(env, "res.partner", "read", [[so.partner_id[0]], ["name", "email", "lang"]], {});
    const c = pa && pa[0];
    const email = String((c && c.email) || "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;
    const donnees = {
      recipientEmail: email,
      recipientName: String(c.name || "").slice(0, 120),
      referenceId: so.name,
    };
    const lang = String((c && c.lang) || "").slice(0, 2);
    if (lang) donnees.locale = { fr: "fr-BE", nl: "nl-BE", en: "en-GB", de: "de-DE", tr: "en-GB" }[lang] || "fr-BE";
    const json = JSON.stringify(donnees).replace(/</g, "\\u003c");
    const id = await appel(env, "mail.mail", "create", [{
      subject: "Invitation avis " + so.name,
      email_from: '"Nishman" <contact@nishman.be>',
      email_to: afs,
      body_html: "<p>Commande " + so.name + "</p><script type=\"application/json+trustpilot\">" + json + "</script>",
      auto_delete: true,
    }], {});
    await appel(env, "mail.mail", "send", [[id]], {});
    await appel(env, "sale.order", "message_post", [[Number(orderId)]], {
      body: "Invitation à laisser un avis Trustpilot demandée pour " + email + " (envoyée par Trustpilot 7 jours plus tard). " + MARQUEUR,
      message_type: "comment",
    });
    if (journal) journal.push({ geste: "invitation Trustpilot", ok: true, detail: "demandée pour " + email });
  } catch (e) {
    if (journal) journal.push({ geste: "invitation Trustpilot", ok: false, detail: String((e && e.message) || e).slice(0, 160) });
  }
}
