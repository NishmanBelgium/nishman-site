/* ==========================================================================
   SENDCLOUD — les étiquettes, par l'API, sans passer par Odoo.

   Le connecteur SendCloud d'Odoo est inutilisable pour NBD : dès qu'une
   commande fait plus d'un colis, il recopie la totalité des articles dans
   CHAQUE colis tout en déclarant un poids partiel. SendCloud refuse
   l'incohérence, et le connecteur annule les étiquettes qu'il vient de
   créer. Constaté le 27 octobre 2026 sur sept étiquettes successives.

   On ne construit donc pas sur lui. Le site parlera directement à
   SendCloud, et écrira le numéro de suivi dans Odoo.

   Les deux clés vivent dans les variables secrètes SENDCLOUD_PUBLIC et
   SENDCLOUD_SECRET. Elles ne figurent ni dans le dépôt, ni dans les
   réponses du site.
   ========================================================================== */

const BASE = "https://panel.sendcloud.sc/api/v2";

export function configureSendcloud(env) {
  return !!(String((env && env.SENDCLOUD_PUBLIC) || "").trim()
         && String((env && env.SENDCLOUD_SECRET) || "").trim());
}

function autorisation(env) {
  const pub = String((env && env.SENDCLOUD_PUBLIC) || "").trim();
  const sec = String((env && env.SENDCLOUD_SECRET) || "").trim();
  return "Basic " + btoa(pub + ":" + sec);
}

/**
 * Un appel à SendCloud. L'erreur porte le statut HTTP : 401 distingue
 * « clés refusées » de « SendCloud est en panne », et les deux n'appellent
 * pas la même conduite.
 */
export async function appelSendcloud(env, chemin, options) {
  if (!configureSendcloud(env)) {
    const e = new Error("Les clés SendCloud ne sont pas configurées.");
    e.statut = 0;
    throw e;
  }

  const o = options || {};
  let r;
  try {
    r = await fetch(BASE + chemin, {
      method: o.method || "GET",
      headers: {
        authorization: autorisation(env),
        "content-type": "application/json",
        accept: "application/json",
      },
      body: o.body ? JSON.stringify(o.body) : undefined,
    });
  } catch (e) {
    const err = new Error("SendCloud est injoignable.");
    err.statut = 0;
    throw err;
  }

  const texte = await r.text();
  let donnees = null;
  try { donnees = texte ? JSON.parse(texte) : null; } catch (e) { /* réponse non JSON */ }

  if (!r.ok) {
    const m = donnees && donnees.error ? (donnees.error.message || donnees.error.code) : null;
    const err = new Error(String(m || ("HTTP " + r.status)).slice(0, 300));
    err.statut = r.status;
    throw err;
  }
  return donnees;
}

/** Le compte auquel ces clés donnent accès — de quoi vérifier sans rien créer. */
export async function compteSendcloud(env) {
  const d = await appelSendcloud(env, "/user");
  return (d && d.user) || null;
}

/**
 * La fiche d'un point relais, par son identifiant SendCloud.
 *
 * Elle est demandée à SendCloud et jamais reprise du navigateur. Le
 * sélecteur tourne côté client : son résultat peut être modifié avant de
 * nous parvenir, et une adresse de livraison qu'on accepterait sans la
 * vérifier serait un colis envoyé où quelqu'un d'autre a décidé.
 *
 * L'API des points relais vit sur son propre hôte et sa propre version.
 */
export async function pointRelais(env, id) {
  if (!configureSendcloud(env)) {
    const e = new Error("Les clés SendCloud ne sont pas configurées.");
    e.statut = 0;
    throw e;
  }
  const n = Math.floor(Number(id));
  if (!(n > 0)) throw new Error("identifiant de point relais invalide");

  let r;
  try {
    r = await fetch("https://servicepoints.sendcloud.sc/api/v2/service-points/" + n, {
      headers: {
        authorization: autorisation(env),
        accept: "application/json",
      },
    });
  } catch (e) {
    const err = new Error("SendCloud est injoignable.");
    err.statut = 0;
    throw err;
  }

  const texte = await r.text();
  let d = null;
  try { d = texte ? JSON.parse(texte) : null; } catch (e) { /* réponse non JSON */ }

  if (!r.ok) {
    const err = new Error("Point relais introuvable (HTTP " + r.status + ")");
    err.statut = r.status;
    throw err;
  }
  return d;
}

/**
 * Les points relais d'un transporteur autour d'une position (20/12/2026 :
 * repli Mondial Relay quand bpost refuse les étiquettes). Ne lève pas.
 */
export async function pointsRelaisAutour(env, { pays, latitude, longitude, transporteur, rayon }) {
  try {
    if (!configureSendcloud(env)) return [];
    const q = new URLSearchParams({ country: String(pays || "BE").toUpperCase(), carrier: transporteur,
      latitude: String(latitude), longitude: String(longitude), radius: String(rayon || 10000) });
    const r = await fetch("https://servicepoints.sendcloud.sc/api/v2/service-points?" + q.toString(), {
      headers: { authorization: autorisation(env), accept: "application/json" },
    });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d) ? d : [];
  } catch (e) { return []; }
}

/** Les méthodes d'expédition disponibles, pour un pays donné. */
export async function methodesSendcloud(env, pays) {
  const q = pays ? ("?to_country=" + encodeURIComponent(String(pays).toUpperCase())) : "";
  const d = await appelSendcloud(env, "/shipping_methods" + q);
  return (d && Array.isArray(d.shipping_methods)) ? d.shipping_methods : [];
}

/* --------------------------------------------------------------------------
   LES TRANSPORTEURS QUI ONT VRAIMENT DES POINTS RELAIS, PAR PAYS.

   Écrit le 12 novembre 2026, après une commande qu'on n'a pas pu expédier.

   Almir Klica commande depuis Dudelange et choisit, dans le sélecteur de
   la boutique, un point bpost PackUp 24/24 à deux pas de chez lui. Il
   paie. Et l'étiquette n'a jamais pu être créée : le compte SendCloud de
   NBD ne propose AUCUN point relais bpost vers le Luxembourg — seulement
   DPD, Mondial Relay et UPS.

   Le défaut n'est pas dans l'expédition, il est dans le choix : le
   sélecteur ouvrait la carte de TOUS les transporteurs, sans filtre, et
   laissait donc le client choisir un point que la boutique ne savait pas
   servir. Promettre un lieu de retrait qu'on ne peut pas honorer est pire
   qu'une option de moins.

   On demande donc à SendCloud lui-même, pour le pays de destination,
   quelles méthodes acceptent un point relais, et on n'ouvre la carte que
   sur ces transporteurs-là. Rien n'est codé en dur : le jour où NBD
   active bpost au Luxembourg, la carte le proposera d'elle-même.

   En cas d'échec, on rend null et l'appelant n'applique aucun filtre :
   c'est le comportement d'avant, qui marche pour la Belgique et la France.
   Un sélecteur non filtré vaut mieux qu'un client qui ne peut pas commander.
   -------------------------------------------------------------------------- */

const CACHE_TRANSPORTEURS = new Map();
const CACHE_DUREE_MS = 10 * 60 * 1000;

export async function transporteursPointRelais(env, pays) {
  const code = String(pays || "").trim().toUpperCase();
  if (!code || !configureSendcloud(env)) return null;

  const enCache = CACHE_TRANSPORTEURS.get(code);
  if (enCache && Date.now() < enCache.expire) return enCache.liste;

  try {
    const methodes = await methodesSendcloud(env, code);
    const vus = new Set();
    for (const m of methodes) {
      /* « none » veut dire que la méthode ne connaît pas les points relais.
         Les deux autres valeurs — required, optional — en acceptent un. */
      const entree = String((m && m.service_point_input) || "none").toLowerCase();
      if (entree === "none") continue;
      const t = String((m && m.carrier) || "").trim().toLowerCase();
      if (t) vus.add(t);
    }
    /* Aucun transporteur à points relais pour ce pays : on rend une liste
       VIDE, et non null. La nuance compte — vide veut dire « on a demandé
       et il n'y en a pas », et la boutique doit alors cacher l'option
       plutôt que d'ouvrir une carte qui ne mènera nulle part. */
    const liste = Array.from(vus).sort();
    CACHE_TRANSPORTEURS.set(code, { liste, expire: Date.now() + CACHE_DUREE_MS });
    return liste;
  } catch (e) {
    return null;
  }
}

/* ==========================================================================
   LA VERSION 3 DE L'API

   Le compte de NBD refuse la création de colis par l'ancienne API :
   « Creating parcels via API v2 is not available for this account. Please
   use API v3. » C'est la chaîne elle-même qui l'a dit, lors de la première
   vraie commande — aucune documentation ne l'annonçait.

   La v3 raisonne en « envois » plutôt qu'en colis, et en « codes d'option
   d'expédition » (mondial_relay:point-relais, par exemple) plutôt qu'en
   identifiants numériques de méthode. Le reste de l'authentification est
   identique.
   ========================================================================== */

const BASE3 = "https://panel.sendcloud.sc/api/v3";

export async function appelSendcloud3(env, chemin, options) {
  if (!configureSendcloud(env)) {
    const e = new Error("Les clés SendCloud ne sont pas configurées.");
    e.statut = 0;
    throw e;
  }
  const o = options || {};
  let r;
  try {
    r = await fetch(BASE3 + chemin, {
      method: o.method || "GET",
      headers: {
        authorization: autorisation(env),
        "content-type": "application/json",
        accept: "application/json",
      },
      body: o.body ? JSON.stringify(o.body) : undefined,
    });
  } catch (e) {
    const err = new Error("SendCloud est injoignable.");
    err.statut = 0;
    throw err;
  }

  const texte = await r.text();
  let donnees = null;
  try { donnees = texte ? JSON.parse(texte) : null; } catch (e) { /* non JSON */ }

  if (!r.ok) {
    // La v3 décrit ses refus dans un tableau « errors ». Les reprendre tels
    // quels vaut mieux qu'un « HTTP 400 » : c'est ce message-là qui nous a
    // appris qu'il fallait passer en v3.
    let motif = "HTTP " + r.status;
    if (donnees && Array.isArray(donnees.errors) && donnees.errors.length) {
      // « Field required » tout seul ne sert à rien : c'est l'endroit qui
      // compte. La v3 le range dans source.pointer ou dans un champ voisin,
      // et on le reprend tel quel plutôt que de deviner lequel.
      motif = donnees.errors.map((e) => {
        const ou = (e.source && (e.source.pointer || e.source.parameter))
                 || e.pointer || e.field || e.parameter || "";
        const quoi = e.detail || e.title || e.code || "erreur";
        return ou ? quoi + " [" + ou + "]" : quoi;
      }).filter(Boolean).join(" | ");
    } else if (donnees && (donnees.detail || donnees.message)) {
      motif = donnees.detail || donnees.message;
    } else if (texte) {
      motif = texte.slice(0, 200);
    }
    const err = new Error(String(motif).slice(0, 300));
    err.statut = r.status;
    throw err;
  }
  return donnees;
}

/**
 * L'adresse d'expéditeur du compte.
 *
 * La v3 l'exige par identifiant. On la demande au compte plutôt que de
 * l'écrire en dur : une adresse change, et une adresse écrite dans le code
 * ne change jamais avec elle. SENDCLOUD_EXPEDITEUR permet de forcer le
 * choix si NBD en enregistre plusieurs.
 */
let expediteurCache = null;
export async function adresseExpediteur(env) {
  if (expediteurCache) return expediteurCache;

  const d = await appelSendcloud(env, "/user/addresses/sender");
  const liste = (d && d.sender_addresses) || [];
  if (!liste.length) throw new Error("aucune adresse d'expéditeur dans le compte SendCloud");

  const force = Number(String((env && env.SENDCLOUD_EXPEDITEUR) || "").trim());
  const choisie = (force > 0 && liste.find((x) => x.id === force)) || liste[0];

  // On garde le pays et le code postal, pas seulement l'identifiant : le
  // calcul des options d'expédition part de l'origine réelle, et la v3
  // refuse la demande sans pays de départ.
  expediteurCache = {
    id: choisie.id,
    pays: String(choisie.country || "BE").toUpperCase(),
    code_postal: String(choisie.postal_code || ""),
    ville: String(choisie.city || ""),
    nom: choisie.company_name || choisie.contact_name || "",
  };
  return expediteurCache;
}

/**
 * Les options d'expédition possibles vers un point relais précis, pour un
 * poids précis.
 *
 * Demander les options POUR CE POINT et CE POIDS est ce qui rend l'envoi
 * sûr : tout ce que SendCloud renvoie ici est, par construction, compatible
 * avec la destination. On ne devine rien.
 */
export async function optionsVersPointRelais(env, { expediteur, destinataire, pointId, poidsKg }) {
  const corps = {
    // Pour CHERCHER les options, la v3 veut l'adresse décrite — pays et
    // code postal — et refuse qu'on y joigne l'identifiant : « Provide
    // either sender_address_id or address fields, not both ». Au moment
    // d'ANNONCER l'envoi, c'est l'inverse : l'identifiant seul.
    from_address: {
      country_code: expediteur.pays,
      postal_code: expediteur.code_postal,
    },
    to_address: adresseV3(destinataire),
    to_service_point: { id: String(pointId) },
    parcels: [{ weight: { value: Number(poidsKg).toFixed(3), unit: "kg" } }],
  };
  const d = await appelSendcloud3(env, "/shipping-options", { method: "POST", body: corps });
  const liste = (d && Array.isArray(d.data)) ? d.data : [];
  return liste;
}

/* Mondial Relay refuse plus de 32 caractères pour « rue + numéro »
   (S00589, 03/12 : « 1235, corniche des serres de kla madone », 36). On
   coupe à un espace et le reste part en ligne 2, au lieu de perdre
   l'étiquette. 32 vaut pour tous les transporteurs utilisés. */
const RUE_MAX = 32;
function couperRue(rue, numero) {
  let l1 = String(rue || "").replace(/\s+/g, " ").trim();
  const num = String(numero || "").trim();
  const place = RUE_MAX - (num ? num.length + 1 : 0);
  if (l1.length <= place) return { l1, l2: "" };
  let coupe = l1.lastIndexOf(" ", place);
  if (coupe < 8) coupe = place;
  return { l1: l1.slice(0, coupe).trim(), l2: l1.slice(coupe).trim().slice(0, 75) };
}

/* Une seule façon de séparer la rue et le numéro, pour les trois chemins
   (paiement domicile, paiement relais, bon validé dans Odoo).
   S00599, 03/12 : « 35 rue du moulin, 35 » — la rue commence ET finit par
   un nombre ; l'ancien découpage prenait « 35 rue du moulin » pour le
   numéro, SendCloud le refusait (« at most 8 characters ») et l'étiquette
   n'est jamais sortie. Règle : un nombre en tête l'emporte ; le même
   nombre répété en fin est retiré. */
const NUM = "\\d+[A-Za-z]?(?:[\\/-]\\d+[A-Za-z]?)?";
export function decouperRue(rue) {
  const r = String(rue || "").replace(/\s+/g, " ").trim();
  const tete = r.match(new RegExp(`^(${NUM}(?:\\s?(?:bis|ter))?)[\\s,]+(.+)$`, "i"));
  if (tete) {
    let reste = tete[2].trim();
    const fin = reste.match(new RegExp(`^(.*?)[\\s,]+(${NUM})$`));
    if (fin && fin[2] === tete[1]) reste = fin[1].trim();
    return { adresse: reste, numero: tete[1] };
  }
  const fin = r.match(new RegExp(`^(.*?)[\\s,]+(${NUM})$`));
  if (fin && fin[1]) return { adresse: fin[1].trim(), numero: fin[2] };
  return { adresse: r, numero: "n/a" };
}

/* SendCloud refuse un numéro de plus de 8 caractères : plutôt que de
   perdre l'étiquette, le numéro trop long repart dans la ligne de rue. */
const NUMERO_MAX = 8;

export function villeCourte(v) {
  let t = String(v || "").trim();
  if (t.length > 30) t = t.split(/\s*[\/(]\s*| - /)[0].trim() || t;
  return t.slice(0, 30).trim();
}

function adresseV3(d) {
  let numero = String(d.numero || "").trim();
  let rue = d.adresse;
  if (numero.length > NUMERO_MAX) {
    rue = `${numero} ${rue || ""}`.trim();
    const court = numero.match(/^\d{1,6}[A-Za-z]?/);
    numero = court ? court[0] : "n/a";
    if (court) rue = rue.slice(court[0].length).trim();
  }
  const r = couperRue(rue, numero);
  const a = {
    /* 35 et non 75 : plusieurs transporteurs (bpost, DPD) refusent un nom plus
       long, et l'annonce échoue en entier (S00735, 12/12/2026 : 36 caractères). */
    name: String(d.nom || "").trim().slice(0, 35).trim(),
    address_line_1: r.l1,
    house_number: numero.slice(0, NUMERO_MAX),
    postal_code: String(d.code_postal || "").slice(0, 20),
    /* Mondial Relay et bpost refusent une ville de plus de 30 caractères (S00970, 30/12/2026 :
       « Molenbeek-Saint-Jean/Sint-Jans-Molenbeek »). Une commune bilingue garde son premier nom. */
    city: villeCourte(d.ville),
    country_code: String(d.pays || "BE").toUpperCase(),
  };
  if (r.l2) a.address_line_2 = r.l2;
  if (d.email) a.email = String(d.email);
  if (d.telephone) a.phone_number = String(d.telephone);
  if (d.post_number) a.po_box = String(d.post_number);
  return a;
}

/**
 * Crée l'envoi et l'annonce au transporteur — c'est ce geste qui produit
 * l'étiquette et le numéro de suivi.
 */
export async function annoncerEnvoi(env, { expediteur, destinataire, pointId, poidsKg, code, reference }) {
  const corps = {
    from_address: { sender_address_id: Number(expediteur.id) },
    to_address: adresseV3(destinataire),
    to_service_point: { id: String(pointId) },
    ship_with: {
      type: "shipping_option_code",
      properties: { shipping_option_code: String(code) },
    },
    parcels: [{ weight: { value: Number(poidsKg).toFixed(3), unit: "kg" } }],
  };
  if (reference) corps.order_number = String(reference).slice(0, 50);

  const d = await appelSendcloud3(env, "/shipments/announce", { method: "POST", body: corps });
  return (d && d.data) || d;
}

/* --- Livraison à l'adresse du client (les commandes professionnelles) ---- */

/**
 * Les options d'expédition À DOMICILE pour cette destination et ces colis,
 * avec leur prix réel (calculate_quotes). Une option par entrée ; le prix
 * couvre l'ensemble des colis de l'envoi.
 */
export async function optionsDomicile(env, { expediteur, destinataire, colisKg }) {
  const corps = {
    from_address: { country_code: expediteur.pays, postal_code: expediteur.code_postal },
    to_address: {
      country_code: String(destinataire.pays || "BE").toUpperCase(),
      postal_code: String(destinataire.code_postal || "").slice(0, 12),
    },
    functionalities: { last_mile: "home_delivery" },
    parcels: colisKg.map((kg) => ({ weight: { value: Number(kg).toFixed(3), unit: "kg" } })),
    calculate_quotes: true,
  };
  const d = await appelSendcloud3(env, "/shipping-options", { method: "POST", body: corps });
  return (d && Array.isArray(d.data)) ? d.data : [];
}

/**
 * Crée et annonce un envoi à domicile, en un ou plusieurs colis (multicollo :
 * tous partent ensemble vers la même adresse, chacun avec son étiquette).
 */
export async function annoncerEnvoiDomicile(env, { expediteur, destinataire, colisKg, code, reference }) {
  const corps = {
    from_address: { sender_address_id: Number(expediteur.id) },
    to_address: adresseV3(destinataire),
    ship_with: {
      type: "shipping_option_code",
      properties: { shipping_option_code: String(code) },
    },
    parcels: colisKg.map((kg) => ({ weight: { value: Number(kg).toFixed(3), unit: "kg" } })),
  };
  if (reference) corps.order_number = String(reference).slice(0, 50);
  const d = await appelSendcloud3(env, "/shipments/announce", { method: "POST", body: corps });
  return (d && d.data) || d;
}

/** Tous les numéros de suivi d'un envoi multicolis, dans l'ordre des colis. */
export function suivisDansReponse(d) {
  const colis = (d && Array.isArray(d.parcels)) ? d.parcels : [];
  const liste = colis.map((c) => String(
    c.tracking_number || (c.tracking && c.tracking.number) || "")).filter(Boolean);
  if (!liste.length) {
    const un = suiviDansReponse(d).suivi;
    if (un) liste.push(un);
  }
  return liste;
}

/**
 * Retrouve le numéro de suivi dans la réponse, quel que soit l'endroit où
 * la v3 le range.
 *
 * La documentation ne nomme pas ce champ, et une réponse qu'on n'arrive pas
 * à lire vaut un envoi perdu : on cherche donc aux endroits plausibles
 * plutôt que de parier sur un seul.
 */
export function suiviDansReponse(d) {
  if (!d) return { suivi: "", lien: "", etiquette: "" };
  const colis = Array.isArray(d.parcels) ? d.parcels : [];
  const premier = colis[0] || {};
  const suivi = d.tracking_number || premier.tracking_number
             || (d.tracking && d.tracking.number) || "";
  const lien = d.tracking_url || premier.tracking_url
            || (d.tracking && d.tracking.url) || "";
  const etiquette = (d.label && (d.label.url || d.label.href))
                 || (premier.label && (premier.label.url || premier.label.href))
                 || (d.documents && Array.isArray(d.documents) && d.documents[0]
                     && (d.documents[0].url || d.documents[0].href))
                 || "";
  return { suivi: String(suivi || ""), lien: String(lien || ""), etiquette: String(etiquette || "") };
}

/**
 * Les étiquettes d'un envoi, en images PNG A6 à 300 dpi, prêtes à imprimer.
 *
 * Du PNG et pas du PDF : la page d'impression du PC dédié les pose telles
 * quelles dans une feuille HTML (4 étiquettes A6 par A4), sans lecteur PDF.
 * Un PDF dans un cadre ne s'imprime pas en silence de façon fiable.
 * @returns [{ parcelId, suivi, png: base64 }]
 */
export async function etiquettesPng(env, envoiId) {
  const d = await appelSendcloud3(env, "/shipments/" + encodeURIComponent(envoiId), {});
  const colis = (d && d.data && d.data.parcels) || [];
  if (!colis.length) throw new Error("envoi " + envoiId + " sans colis chez SendCloud");
  const sortie = [];
  for (const c of colis) {
    const r = await fetch(BASE3 + "/parcels/" + c.id + "/documents/label?paper_size=A6&dpi=300", {
      headers: { authorization: autorisation(env), accept: "image/png" },
    });
    if (!r.ok) throw new Error("étiquette du colis " + c.id + " : HTTP " + r.status);
    const octets = new Uint8Array(await r.arrayBuffer());
    let bin = "";
    for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
    sortie.push({ parcelId: c.id, suivi: c.tracking_number || "", type: r.headers.get("content-type") || "image/png", png: btoa(bin) });
  }
  return sortie;
}
