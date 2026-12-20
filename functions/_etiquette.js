/* ==========================================================================
   ÉTIQUETTE — le colis vers le point relais choisi par le client.

   C'est le geste qui a échoué sept fois le 27 octobre, par le connecteur
   SendCloud d'Odoo. Son défaut : sur un envoi en plusieurs colis, il
   recopiait TOUS les articles dans CHAQUE colis tout en déclarant un poids
   partiel. SendCloud refusait l'incohérence et le connecteur annulait les
   étiquettes qu'il venait de créer.

   Ici, trois choix écartent ce défaut par construction.

   UN SEUL COLIS. Une commande de particulier, c'est deux ou trois flacons.
   Il n'y a pas de multi-colis à gérer, donc pas d'incohérence possible
   entre ce qu'on déclare et ce qu'on envoie. Le jour où une commande
   dépassera le poids maximal, on refusera l'étiquette automatique et on le
   dira — plutôt que de bricoler une répartition.

   AUCUN CONTENU DÉCLARÉ. Un envoi à l'intérieur de l'Union n'exige aucun
   détail douanier. On déclare un colis et son poids, pas une liste
   d'articles. C'est précisément cette liste qui faisait tout échouer.

   DEUX TEMPS. On crée d'abord le colis SANS demander l'étiquette, on relit
   ce que SendCloud a enregistré, et on ne demande l'étiquette qu'une fois
   le point relais et le transporteur vérifiés. Un colis sans étiquette ne
   coûte rien ; une étiquette vers la mauvaise adresse coûte le prix de
   l'envoi et celui du litige.
   ========================================================================== */

import { appel } from "./_odoo.js";
import { configureSendcloud, adresseExpediteur, optionsVersPointRelais,
         annoncerEnvoi, suiviDansReponse, pointRelais, pointsRelaisAutour,
         optionsDomicile, annoncerEnvoiDomicile, suivisDansReponse } from "./_sendcloud.js";

/* Poids d'emballage : le carton, le calage, le ruban. Sous-déclarer fait
   refuser le colis au centre de tri, sur-déclarer fait payer la tranche
   au-dessus. Deux cents grammes est une valeur prudente pour un carton de
   boutique. */
const EMBALLAGE_KG = 0.2;

/* Quand Odoo n'a pas de poids pour un article. Un flacon de 150 ml plein
   pèse environ 220 g ; on prend cette valeur plutôt que zéro, parce qu'un
   colis déclaré à zéro est un colis refusé. */
const POIDS_DEFAUT_KG = 0.25;

/* Au-delà, on ne crée plus d'étiquette tout seul : c'est qu'il faut
   plusieurs colis, et c'est un jugement humain. */
const POIDS_MAX_KG = 20;

/**
 * Le poids de la commande, d'après les fiches produits d'Odoo.
 *
 * @returns { kg, estime, detail }  estime = true si au moins un article
 *          n'avait pas de poids renseigné et a dû être approximé.
 */
export async function poidsCommande(env, orderId) {
  const lignes = await appel(env, "sale.order.line", "search_read",
    [[["order_id", "=", orderId]], ["product_id", "product_uom_qty"]], { limit: 200 });

  const ids = [...new Set((lignes || [])
    .map((l) => (Array.isArray(l.product_id) ? l.product_id[0] : l.product_id))
    .filter(Boolean))];
  if (!ids.length) throw new Error("commande sans ligne");

  const produits = await appel(env, "product.product", "read",
    [ids, ["weight", "name", "type"]], {});
  const parId = {};
  for (const p of produits || []) parId[p.id] = p;

  let kg = 0;
  let approximes = 0;
  let articles = 0;

  for (const l of lignes || []) {
    const pid = Array.isArray(l.product_id) ? l.product_id[0] : l.product_id;
    const p = parId[pid];
    if (!p) continue;
    // Les lignes de service — le port, par exemple — ne pèsent rien et
    // n'ont rien à faire dans le poids du colis.
    if (p.type === "service") continue;

    const q = Number(l.product_uom_qty) || 0;
    const unitaire = Number(p.weight) || 0;
    if (unitaire > 0) kg += unitaire * q;
    else { kg += POIDS_DEFAUT_KG * q; approximes += q; }
    articles += q;
  }

  const total = Math.round((kg + EMBALLAGE_KG) * 1000) / 1000;
  return {
    kg: total,
    estime: approximes > 0,
    detail: articles + " article(s), " + (kg).toFixed(3) + " kg de marchandise"
          + " + " + EMBALLAGE_KG + " kg d'emballage"
          + (approximes ? " — dont " + approximes + " article(s) sans poids dans Odoo, "
             + "approximés à " + POIDS_DEFAUT_KG + " kg pièce" : ""),
  };
}

/**
 * L'option d'expédition retenue parmi celles que SendCloud propose pour ce
 * point relais et ce poids.
 *
 * Toutes celles qu'il renvoie sont compatibles avec la destination : c'est
 * SendCloud qui l'affirme, pas nous. Il ne reste qu'à choisir, et le choix
 * doit être reproductible — deux colis identiques ne doivent pas partir par
 * deux options différentes, sans quoi une facture transporteur devient
 * impossible à justifier.
 */
export function meilleureOption(options) {
  const liste = (options || []).filter((o) => o && o.code);
  if (!liste.length) {
    throw new Error("aucune option d'expédition vers ce point relais pour ce poids");
  }

  const prix = (o) => {
    // La v3 ne garantit pas de prix dans cette réponse. Quand il y en a un,
    // il décide ; sinon on s'en remet à l'ordre alphabétique du code, qui
    // a le mérite d'être stable.
    const c = o.contract || {};
    const v = o.price || o.total_price || c.price;
    if (v && typeof v === "object") return Number(v.value ?? v.amount ?? NaN);
    return Number(v ?? NaN);
  };

  liste.sort((a, b) => {
    const pa = prix(a), pb = prix(b);
    const a1 = Number.isFinite(pa), b1 = Number.isFinite(pb);
    if (a1 && b1 && pa !== pb) return pa - pb;
    if (a1 !== b1) return a1 ? -1 : 1;
    return String(a.code).localeCompare(String(b.code));
  });

  const choisie = liste[0];
  return {
    code: choisie.code,
    nom: choisie.name || choisie.code,
    transporteur: (choisie.carrier && (choisie.carrier.name || choisie.carrier.code)) || "",
    prix: Number.isFinite(prix(choisie)) ? prix(choisie) : null,
    combien: liste.length,
  };
}

/**
 * Crée l'envoi et obtient l'étiquette.
 *
 * Le destinataire est le CLIENT, pas le point relais : c'est
 * to_service_point qui dévie la livraison. Mettre l'adresse du relais ici
 * donnerait un colis adressé à un commerce, sans nom de destinataire, que
 * personne ne pourrait réclamer.
 */
export async function creerEtiquetteRelais(env, { destinataire, relais, poidsKg, reference, pays }) {
  if (!configureSendcloud(env)) throw new Error("clés SendCloud absentes");
  if (!(poidsKg > 0)) throw new Error("poids nul");
  if (poidsKg > POIDS_MAX_KG) {
    throw new Error("colis de " + poidsKg + " kg : au-delà de " + POIDS_MAX_KG
      + " kg il faut plusieurs colis, ce qui demande une décision humaine");
  }

  const expediteur = await adresseExpediteur(env);
  const dest = { ...destinataire, pays, post_number: relais.post_number || "" };

  const options = await optionsVersPointRelais(env, {
    expediteur, destinataire: dest, pointId: relais.id, poidsKg,
  });
  const option = meilleureOption(options);

  const envoi = await annoncerEnvoi(env, {
    expediteur, destinataire: dest, pointId: relais.id,
    poidsKg, code: option.code, reference,
  });

  const retenu = envoi && envoi.to_service_point ? String(envoi.to_service_point.id || "") : "";
  if (retenu && retenu !== String(relais.id)) {
    throw new Error("SendCloud a retenu le point relais " + retenu
      + " au lieu de " + relais.id);
  }

  let { suivi, lien, etiquette } = suiviDansReponse(envoi);
  let remplacement = null;
  let envoiFinal = envoi, optionFinale = option;
  if (!suivi && /^bpost/i.test(String(option.code))) {
    // REPLI (NBD, 20/12/2026) : bpost refusait toutes les étiquettes depuis le
    // 18/12 au soir (incident SendCloud). Plutôt que d'attendre, on envoie au
    // point Mondial Relay le plus proche du point bpost choisi par le client.
    try {
      const bp = await pointRelais(env, relais.id);
      const lat = Number(bp && bp.latitude), lng = Number(bp && bp.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const proches = (await pointsRelaisAutour(env, { pays, latitude: lat, longitude: lng, transporteur: "mondial_relay", rayon: 10000 }))
          .filter((x) => x && x.id && x.is_active !== false)
          .sort((a, b) => Number(a.distance || 0) - Number(b.distance || 0));
        for (const mr of proches.slice(0, 3)) {
          const opts = (await optionsVersPointRelais(env, { expediteur, destinataire: { ...dest, post_number: "" }, pointId: mr.id, poidsKg }))
            .filter((o) => /^mondial_relay/i.test(String(o && o.code)));
          if (!opts.length) continue;
          const opt2 = meilleureOption(opts);
          const env2 = await annoncerEnvoi(env, { expediteur, destinataire: { ...dest, post_number: "" }, pointId: mr.id, poidsKg, code: opt2.code, reference });
          const s2 = suiviDansReponse(env2);
          if (s2.suivi) {
            ({ suivi, lien, etiquette } = s2);
            envoiFinal = env2; optionFinale = opt2;
            remplacement = { de: (bp && bp.name) || String(relais.id), vers: mr.name || String(mr.id),
              adresse: [mr.street, mr.house_number, mr.postal_code, mr.city].filter(Boolean).join(" "), pointId: mr.id };
            break;
          }
        }
      }
    } catch (e) { /* repli impossible : on garde l'erreur d'origine */ }
  }
  if (!suivi) {
    throw new Error("envoi " + ((envoi && envoi.id) || "?") + " créé mais sans numéro de suivi "
      + "— à terminer à la main dans SendCloud");
  }

  return {
    remplacement,
    envoiId: (envoiFinal && envoiFinal.id) || null,
    suivi,
    lien_suivi: lien,
    transporteur: (envoiFinal && envoiFinal.carrier && (envoiFinal.carrier.name || envoiFinal.carrier.code))
                  || optionFinale.transporteur,
    methode: optionFinale.nom,
    prix: optionFinale.prix,
    etiquette_url: etiquette,
    options_proposees: optionFinale.combien,
  };
}

/* ==========================================================================
   LIVRAISON À L'ADRESSE — les commandes professionnelles payées par Mollie.

   Décidé par Dilhan le 2 décembre 2026 : « toutes les commandes payées par
   Mollie, ça crée l'étiquette et le bon pour préparer la commande ».

   - Un colis par tranche de 30 kg (son choix) : 24 kg = 1, 45 kg = 2.
     Le poids est réparti également entre les colis.
   - Deux transporteurs seulement, ceux qu'on utilise à la main : DPD Home
     et bpost @home. Entre les deux, le moins cher au prix réel du jour
     (Sendcloud le calcule pour ces colis précis). Mesuré le 02/12 à 25 kg :
     DPD Home 8,05 € en Belgique, 14,41 € en France, 12,14 € au Luxembourg ;
     bpost @home 10,19 € en Belgique.
   - Jamais de lettre, d'UPS ni de point relais : un pro est livré au salon.
   ========================================================================== */

export const COLIS_DOMICILE_MAX_KG = 30;
const OPTIONS_DOMICILE = ["dpd:home", "bpost:athome-bpack24hpro"];

/** Le poids réparti en colis de 30 kg au plus, arrondi au dixième supérieur. */
export function repartirColis(kg) {
  const total = Math.max(0.1, Number(kg) || 0);
  const n = Math.max(1, Math.ceil(total / COLIS_DOMICILE_MAX_KG));
  const part = Math.ceil((total / n) * 10) / 10;
  return Array.from({ length: n }, () => part);
}

function prixOption(o) {
  const q = Array.isArray(o && o.quotes) ? o.quotes : [];
  let somme = 0, trouve = false;
  for (const x of q) {
    const v = x && x.price && x.price.total && x.price.total.value;
    if (v !== undefined && v !== null && Number.isFinite(Number(v))) { somme += Number(v); trouve = true; }
  }
  return trouve ? Math.round(somme * 100) / 100 : null;
}

export async function creerEtiquetteDomicile(env, { destinataire, pays, poidsKg, reference, nbColis }) {
  if (!configureSendcloud(env)) throw new Error("clés SendCloud absentes");
  if (!(poidsKg > 0)) throw new Error("poids nul");

  // Nombre de colis imposé à la main (champ « Colis » du bon) : il prime sur
  // le calcul, le poids est réparti également entre eux.
  const force = Math.floor(Number(nbColis) || 0);
  const colisKg = force > 0
    ? Array.from({ length: Math.min(force, 20) }, () => Math.ceil((Math.max(0.1, Number(poidsKg) || 0) / Math.min(force, 20)) * 10) / 10)
    : repartirColis(poidsKg);
  const expediteur = await adresseExpediteur(env);
  const dest = { ...destinataire, pays: String(pays || "BE").toUpperCase() };

  const options = (await optionsDomicile(env, { expediteur, destinataire: dest, colisKg }))
    .filter((o) => o && OPTIONS_DOMICILE.includes(String(o.code)));
  if (!options.length) {
    throw new Error("ni DPD Home ni bpost @home ne sont proposés vers " + dest.pays
      + " " + (dest.code_postal || "") + " pour " + colisKg.length + " colis de " + colisKg[0] + " kg");
  }
  options.sort((a, b) => {
    const pa = prixOption(a), pb = prixOption(b);
    if (pa !== null && pb !== null && pa !== pb) return pa - pb;
    if ((pa === null) !== (pb === null)) return pa === null ? 1 : -1;
    return OPTIONS_DOMICILE.indexOf(a.code) - OPTIONS_DOMICILE.indexOf(b.code);
  });
  // REPLI (NBD, 20/12/2026) : si le transporteur le moins cher refuse
  // l'étiquette (bpost en panne du 18 au 20/12), on essaie le suivant. Une
  // annonce refusée n'est pas facturée.
  let choisie = null, envoi = null, suivis = [], premier = null;
  for (const o of options) {
    const e = await annoncerEnvoiDomicile(env, { expediteur, destinataire: dest, colisKg, code: o.code, reference });
    const s2 = suivisDansReponse(e);
    if (!premier) premier = e;
    if (s2.length) { choisie = o; envoi = e; suivis = s2; break; }
  }
  if (!suivis.length) {
    throw new Error("envoi " + ((premier && premier.id) || "?") + " créé mais sans numéro de suivi "
      + "— à terminer à la main dans SendCloud");
  }
  return {
    repli: choisie !== options[0] ? String(options[0].code) + " a refusé, envoyé en " + String(choisie.code) : null,
    envoiId: (envoi && envoi.id) || null,
    suivis,
    colisKg,
    transporteur: (choisie.carrier && (choisie.carrier.name || choisie.carrier.code)) || "",
    methode: choisie.name || choisie.code,
    prix: prixOption(choisie),
  };
}

/**
 * Écrit le numéro de suivi sur le bon de livraison d'Odoo.
 *
 * Sans ça, l'étiquette existe chez SendCloud et Odoo l'ignore : la
 * préparation ne sait pas que le colis est prêt, et le client qui demande
 * où en est sa commande n'obtient rien. C'est exactement l'état dans lequel
 * le connecteur laissait les commandes du 27 — « numéro de suivi : False ».
 */
/* Le transporteur à inscrire sur le bon de livraison.
 *
 * Un seul, pour toutes les commandes de la boutique : « Point relais ».
 * Ce n'est pas un raccourci, c'est la vérité commerciale — le client
 * achète une livraison en point relais à 4,95 €, et c'est ce mode-là que
 * le bon doit porter. Lequel de bpost, DPD ou Mondial Relay la réalise
 * dépend du commerce qu'il a choisi, et NBD a demandé que le travail
 * interne ne change pas d'un transporteur à l'autre.
 *
 * Le réseau réel n'est pas perdu pour autant : il est écrit dans le fil
 * de discussion du bon, juste en dessous, avec le coût et le suivi.
 *
 * On cherche par nom plutôt que par identifiant : un identifiant en dur
 * se tait le jour où la fiche change, un nom introuvable se signale. */
const TRANSPORTEUR_DEFAUT = "Point relais";
let transporteurCache = null;

async function transporteurRelais(env) {
  if (transporteurCache !== null) return transporteurCache;
  const voulu = String((env && env.ODOO_TRANSPORTEUR_RELAIS) || TRANSPORTEUR_DEFAUT).trim();
  try {
    const r = await appel(env, "delivery.carrier", "search_read",
      [[["name", "=ilike", voulu]], ["id", "name"]], { limit: 2 });
    // Deux transporteurs du même nom : on n'en choisit aucun plutôt que
    // d'en désigner un au hasard.
    transporteurCache = (r && r.length === 1) ? r[0].id : 0;
  } catch (e) {
    transporteurCache = 0;
  }
  return transporteurCache;
}

export async function noterSuiviDansOdoo(env, orderId, suivi, detail, opts) {
  const bons = await appel(env, "stock.picking", "search_read",
    [[["sale_id", "=", orderId], ["state", "not in", ["cancel"]]], ["id", "name", "state"]],
    { limit: 5 });
  if (!bons || !bons.length) return { ok: false, motif: "aucun bon de livraison" };

  const cible = bons[0];
  const champs = { carrier_tracking_ref: suivi };
  if (opts && opts.domicile) {
    // Livraison à l'adresse : l'étiquette est faite. Aucun transporteur
    // relié à Sendcloud sur le bon, sinon « Valider » rachèterait une
    // étiquette (S00479, 1er décembre 2026).
    champs.carrier_id = false;
  } else {
    const transporteur = await transporteurRelais(env);
    if (transporteur) champs.carrier_id = transporteur;
  }

  try {
    await appel(env, "stock.picking", "write", [[cible.id], champs], {});
  } catch (e) {
    /* Le transporteur est un confort, le suivi ne l'est pas : si Odoo
     * refuse l'écriture groupée — fiche archivée, règle de validation —
     * on réessaie avec le seul champ qui compte vraiment. */
    try {
      await appel(env, "stock.picking", "write",
        [[cible.id], { carrier_tracking_ref: suivi }], {});
    } catch (e2) {
      return { ok: false, motif: "écriture refusée : " + String(e2 && e2.message).slice(0, 160) };
    }
  }

  // Et une trace lisible dans le fil de discussion, pour NBD.
  try {
    await appel(env, "stock.picking", "message_post",
      [[cible.id]], { body: String(detail || "").slice(0, 1000) });
  } catch (e) { /* la trace est un confort, pas une obligation */ }

  return { ok: true, bon: cible.name, bonId: cible.id };
}


/* ==========================================================================
   L'AVERTISSEMENT « PLUSIEURS COLIS »

   Le 5 novembre 2026, la commande de Studio 621 est partie avec une seule
   étiquette pour 22,78 kg. Ce n'est pas un réglage qui manquait : le
   connecteur SendCloud d'Odoo ne SAIT PAS faire plusieurs colis — il
   recopie tous les articles dans chacun en déclarant un poids partiel,
   SendCloud refuse l'incohérence, et il annule les étiquettes qu'il vient
   de créer. Constaté le 27 octobre sur sept étiquettes successives.

   Tant que le site ne prend pas entièrement la main sur les étiquettes
   des livraisons à l'adresse, la seconde étiquette se crée à la main. Ce
   qui manquait vraiment, c'est de le SAVOIR avant de valider le
   transport, au lieu de s'en apercevoir l'étiquette imprimée.

   D'où cette note, écrite au même endroit que les autres avertissements
   du site — le champ « note » de la commande, celui qui porte déjà
   « Demande web … » et « ECART DE PORT … », et qui se lit sur le devis
   imprimé pour préparer la commande.

   Le seuil vient de NBD : vingt kilos par colis, porté à TRENTE le
   2 décembre 2026 (« 1 colis par tranche de 30 kg »), le même que celui des
   étiquettes automatiques — sinon la note et l'étiquette se contrediraient.
   ========================================================================== */

export const COLIS_MAX_KG = 30;

/** Combien de colis pour ce poids. Jamais moins d'un. */
export function colisNecessaires(kg) {
  const p = Number(kg) || 0;
  return Math.max(1, Math.ceil(p / COLIS_MAX_KG));
}

/* Le repère qui évite d'écrire deux fois la même chose : une commande
 * peut repasser ici (reprise d'une chaîne interrompue, devis relu), et
 * trois avertissements empilés ne valent pas mieux qu'un. */
const MARQUE = "PLUSIEURS COLIS";

/**
 * Pose l'avertissement sur la commande si elle dépasse le seuil.
 *
 * Ne lève jamais : une commande qui s'enregistre sans son avertissement
 * reste une commande ; une commande refusée parce que l'avertissement n'a
 * pas pu s'écrire serait une vente perdue.
 *
 * @returns { pose, kg, colis, motif }
 */
export async function avertirSiPlusieursColis(env, orderId) {
  try {
    const poids = await poidsCommande(env, orderId);
    const colis = colisNecessaires(poids.kg);
    if (colis < 2) return { pose: false, kg: poids.kg, colis: 1, motif: "sous le seuil" };

    const lu = await appel(env, "sale.order", "read", [[orderId], ["note"]], {});
    const avant = String((lu && lu[0] && lu[0].note) || "");
    if (avant.indexOf(MARQUE) >= 0) {
      return { pose: false, kg: poids.kg, colis, motif: "déjà averti" };
    }

    const texte = MARQUE + " : " + poids.kg + " kg"
      + (poids.estime ? " (poids partiellement estimé)" : "")
      + " — prévoir " + colis + " colis de " + COLIS_MAX_KG + " kg maximum. "
      + "Les étiquettes se créent seules : au paiement Mollie, ou à la "
      + "validation du bon (champ « Colis » du bon pour imposer un autre nombre).";

    // Le champ est en HTML, et il porte déjà du texte : on ajoute, on ne
    // remplace pas.
    const apres = avant.trim()
      ? avant + "<p>" + texte + "</p>"
      : "<p>" + texte + "</p>";

    await appel(env, "sale.order", "write", [[orderId], { note: apres }], {});
    return { pose: true, kg: poids.kg, colis, motif: "" };
  } catch (e) {
    return { pose: false, kg: 0, colis: 0, motif: String((e && e.message) || e).slice(0, 160) };
  }
}

/**
 * Même chose, mais à partir du NUMÉRO de la commande.
 *
 * Les devis et les commandes « à payer par virement » ne sont pas créés
 * par le site : ils passent par le script Google, qui ne rend que le
 * numéro (« S00169 »). On retrouve donc la commande par son nom.
 */
export async function avertirSiPlusieursColisParNom(env, nom) {
  const propre = String(nom || "").trim();
  if (!/^S\d{4,}$/.test(propre)) return { pose: false, motif: "numéro inexploitable" };
  try {
    const r = await appel(env, "sale.order", "search_read",
      [[["name", "=", propre]], ["id"]], { limit: 1 });
    if (!r || !r[0]) return { pose: false, motif: "commande introuvable" };
    return await avertirSiPlusieursColis(env, r[0].id);
  } catch (e) {
    return { pose: false, motif: String((e && e.message) || e).slice(0, 160) };
  }
}
