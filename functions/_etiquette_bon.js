/* ==========================================================================
   ÉTIQUETTE À LA VALIDATION D'UN BON — les commandes saisies à la main.

   Décidé par Dilhan le 2 décembre 2026 : les devis confirmés à la main
   (virement, espèces) gardent le geste habituel — « Valider » sur le bon de
   livraison — mais l'étiquette est faite par le site, plus par le
   connecteur Sendcloud d'Odoo, qui ne sait pas faire plusieurs colis
   (S00492, 62 kg, bloqué) et achetait sur un bon validé par erreur
   (S00479).

   Odoo prévient le site par une règle automatique (« Send Webhook
   Notification ») quand un bon sortant passe à « Fait ». Le site relit
   TOUT dans Odoo : le message ne porte que l'identifiant du bon, et il
   n'est cru que s'il porte le bon secret.

   Mêmes règles que pour Mollie (`_etiquette.js`) : 1 colis par 30 kg sauf
   si le champ « Colis » du bon (x_colis) en impose un autre nombre, DPD
   Home ou bpost @home au prix réel le plus bas, suivi écrit sur le bon.

   DÉCISION DU 11/12/2026 (Dilhan) — remplace la règle du 2/12 pour les
   devis : « toutes les commandes rentrées sous forme de devis, même une fois
   le bon validé, je ne veux pas que tu me crées des étiquettes. » Seules les
   commandes PAYÉES SUR LE SITE (une ligne `paiements` au statut « paye »)
   reçoivent une étiquette automatique. Cause : S00678 (LeCoiffeur, 8/12) et
   S00617 (Dzz Barber, 10/12) ont reçu des étiquettes DPD à la validation de
   leur bon alors que NBD ne voulait pas les envoyer ainsi ; il a fallu les
   annuler à la main. Une étiquette pour un devis se demande désormais à
   Claude (création manuelle SendCloud + action « ajouter » à l'impression).
   Si la base D1 ne répond pas, on ne crée rien : mieux vaut une étiquette
   à faire à la main qu'une étiquette achetée pour rien.

   Pas d'étiquette quand :
   - la commande n'a pas été payée sur le site (devis, bon sans commande) ;
   - le bon a déjà un numéro de suivi (commande Mollie, étiquette à la main) ;
   - le transporteur du bon ou le mode de la fiche dit NBD, main propre,
     retrait ou enlèvement ;
   - la commande porte « RETRAIT SUR PLACE » dans sa note ;
   - le bon n'est pas un bon de sortie validé.
   ========================================================================== */

import { appel } from "./_odoo.js";
import { creerEtiquetteDomicile, noterSuiviDansOdoo } from "./_etiquette.js";
import { configureSendcloud, decouperRue } from "./_sendcloud.js";
import { ajouterImpression } from "./_impressions.js";
import { reexpedier } from "./_apres_paiement.js";

const LIVRE_PAR_NBD = /\bnbd\b|main propre|retrait|enl[eè]vement/i;
const EMBALLAGE_KG = 0.2;
const POIDS_DEFAUT_KG = 0.25;

/** Le poids réel du bon : ses propres lignes, pas toute la commande
 *  (un reliquat ne contient qu'une partie des articles). */
async function poidsBon(env, pickingId) {
  const mv = await appel(env, "stock.move", "search_read",
    [[["picking_id", "=", pickingId], ["state", "!=", "cancel"]],
     ["product_id", "quantity", "product_uom_qty"]], { limit: 400 });
  const ids = [...new Set((mv || []).map((m) => m.product_id && m.product_id[0]).filter(Boolean))];
  if (!ids.length) throw new Error("bon sans article");
  const pr = await appel(env, "product.product", "read", [ids, ["weight", "type"]], {});
  const parId = {};
  for (const p of pr || []) parId[p.id] = p;
  let kg = 0, n = 0, estimes = 0;
  for (const m of mv || []) {
    const p = parId[m.product_id[0]];
    if (!p || p.type === "service") continue;
    const q = Number(m.quantity) || Number(m.product_uom_qty) || 0;
    const w = Number(p.weight) || 0;
    if (w > 0) kg += w * q; else { kg += POIDS_DEFAUT_KG * q; estimes += q; }
    n += q;
  }
  return { kg: Math.round((kg + EMBALLAGE_KG) * 1000) / 1000, articles: n, estimes };
}


/**
 * Crée les étiquettes d'un bon de sortie validé.
 * @returns { fait, motif, suivi }
 */
export async function etiqueterBon(env, pickingId) {
  const lus = await appel(env, "stock.picking", "read", [[Number(pickingId)],
    ["name", "state", "picking_type_code", "partner_id", "sale_id", "carrier_id",
     "carrier_tracking_ref", "x_colis", "origin"]], {});
  const b = lus && lus[0];
  if (!b) return { fait: false, motif: "bon introuvable" };
  if (b.picking_type_code !== "outgoing") return { fait: false, motif: "pas un bon de sortie" };
  if (b.state !== "done") return { fait: false, motif: "bon pas encore validé (" + b.state + ")" };
  if (b.carrier_tracking_ref) return { fait: false, motif: "déjà étiqueté (" + b.carrier_tracking_ref + ")" };
  if (b.carrier_id && LIVRE_PAR_NBD.test(String(b.carrier_id[1] || ""))) {
    return { fait: false, motif: "livraison assurée par NBD (« " + b.carrier_id[1] + " »)" };
  }
  if (!b.partner_id) return { fait: false, motif: "bon sans adresse" };

  // Commande payée sur le site : on reprend SES données (point relais
  // choisi, adresse saisie). Sans ça, une commande en point relais partirait
  // à domicile chez DPD (S00589, 03/12).
  // Décision du 11/12 : seule une commande payée sur le site s'étiquette.
  const DEVIS = { fait: false, motif: "commande saisie en devis : pas d'étiquette automatique (décision NBD du 11/12)" };
  if (!b.sale_id || !env.DB) return DEVIS;
  let p = null;
  try {
    p = await env.DB.prepare("SELECT * FROM paiements WHERE odoo_order_id = ? AND statut = 'paye' ORDER BY cree_le DESC LIMIT 1")
      .bind(b.sale_id[0]).first();
  } catch (e) { p = null; }
  if (!p) return DEVIS;
  {
    const r = await reexpedier(env, p);
    if (r.suivi) return { fait: true, motif: "", suivi: r.suivi, colis: null, prix: null, via: "paiement" };
    return { fait: false, motif: "commande du site : " + (r.journal.map((l) => l.detail || "").join(" ; ") || "pas d'étiquette") };
  }

  // ---- Inatteignable depuis le 11/12 (voir l'en-tête) : chemin des devis
  // étiquetés à domicile, gardé tel quel si la décision s'inverse. ----
  if (b.sale_id) {
    const so = await appel(env, "sale.order", "read", [[b.sale_id[0]], ["note"]], {});
    const note = String((so && so[0] && so[0].note) || "").replace(/<[^>]+>/g, " ");
    if (/retrait sur place/i.test(note)) return { fait: false, motif: "retrait sur place" };
  }

  const f = await appel(env, "res.partner", "read", [[b.partner_id[0]],
    ["name", "commercial_company_name", "parent_id", "street", "street2", "zip", "city",
     "country_id", "email", "phone", "property_delivery_carrier_id"]], {});
  const c = (f && f[0]) || {};
  if (c.property_delivery_carrier_id && LIVRE_PAR_NBD.test(String(c.property_delivery_carrier_id[1] || ""))) {
    return { fait: false, motif: "livraison assurée par NBD (fiche client)" };
  }
  if (!configureSendcloud(env)) throw new Error("clés SendCloud absentes");
  if (!c.country_id) throw new Error("adresse sans pays sur la fiche « " + (c.name || "") + " »");
  if (!c.zip || !c.city || !c.street) throw new Error("adresse incomplète sur la fiche « " + (c.name || "") + " »");
  const pc = await appel(env, "res.country", "read", [[c.country_id[0]], ["code"]], {});
  const pays = (pc && pc[0] && pc[0].code) || "";
  if (!["BE", "FR", "LU"].includes(pays)) throw new Error("pays " + pays + " hors BE/FR/LU : étiquette à faire à la main");

  const poids = await poidsBon(env, b.id);
  const rue = decouperRue(c.street);
  const ref = (b.origin ? b.origin + " " : "") + b.name;
  const etiquette = await creerEtiquetteDomicile(env, {
    destinataire: {
      nom: String(c.name || c.commercial_company_name || "").trim(),
      adresse: rue.adresse, numero: rue.numero,
      code_postal: c.zip, ville: c.city,
      email: c.email || "", telephone: c.phone || "",
    },
    pays, poidsKg: poids.kg, reference: ref, nbColis: b.x_colis,
  });

  const suivi = etiquette.suivis.join(", ");
  const detail = "Étiquette(s) créée(s) par le site à la validation du bon.\n"
    + "Transporteur : " + etiquette.transporteur + " — " + etiquette.methode + "\n"
    + "Colis : " + etiquette.colisKg.length + " × " + etiquette.colisKg[0] + " kg"
    + (Number(b.x_colis) > 0 ? " (nombre imposé sur le bon)" : " (1 colis par tranche de 30 kg)")
    + " — poids du bon " + poids.kg + " kg"
    + (poids.estimes ? ", dont " + poids.estimes + " article(s) sans poids estimés à 0,25 kg" : "") + "\n"
    + "Coût transport : " + (etiquette.prix !== null ? etiquette.prix + " €" : "—") + "\n"
    + "Suivi : " + suivi + "\n"
    + "Une étiquette en trop s'annule gratuitement le jour même dans SendCloud.";

  // Écrit directement sur CE bon (et pas « le premier bon de la commande ») :
  // un reliquat a son propre bon.
  try {
    await appel(env, "stock.picking", "write", [[b.id], { carrier_tracking_ref: suivi, carrier_id: false }], {});
  } catch (e) {
    await appel(env, "stock.picking", "write", [[b.id], { carrier_tracking_ref: suivi }], {});
  }
  try { await appel(env, "stock.picking", "message_post", [[b.id]], { body: detail }); } catch (e) { /* trace facultative */ }

  try {
    await ajouterImpression(env.DB, { ref, bonId: b.id, commandeId: b.sale_id ? b.sale_id[0] : null,
      envoiId: etiquette.envoiId, origine: "bon" });
  } catch (e) { /* l'étiquette existe ; l'impression se relance à la main */ }

  return { fait: true, motif: "", suivi, colis: etiquette.colisKg.length, prix: etiquette.prix };
}

/** Pour les tests : la logique d'adresse. */
export { decouperRue };
