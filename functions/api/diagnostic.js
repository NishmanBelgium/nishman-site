/* ==========================================================================
   DIAGNOSTIC — l'état des trois liaisons du site, en une page.

   Le 26 octobre 2026, les prix ne s'affichaient plus et les devis ne
   partaient plus. La cause était unique — le code interne de Cloudflare ne
   correspondait plus à celui du script Google — mais aucune page ne le
   disait : la boutique annonçait un total vide, le devis « vérifiez votre
   connexion ». Il a fallu interroger les points d'entrée un par un.

   Cette page fait ce travail toute seule, en lecture seule : elle ne crée
   aucun devis, n'écrit rien, ne déclenche aucun envoi.

   Elle est réservée au compte de NBD : l'état de la configuration n'a pas
   à être lisible par un client. Aucun secret n'y figure — seulement la
   longueur du code et la présence d'espaces autour, ce qui suffit à
   repérer un copier-coller malheureux sans révéler la valeur.
   ========================================================================== */

import { json, erreur, compteAdmin } from "../_commun.js";
import { interrogerPortier, codePortier, adressePortier } from "../_portier.js";
import { verifier as verifierTva } from "../_vies.js";
import { configure as configureOdoo, appel as appelOdoo, produitsParEan } from "../_odoo.js";
import { catalogue, donneesPortier, etatFilet, etatSecoursPrix } from "../_tarifs.js";
import { veillerSurLaTva } from "../_veille_tva.js";
import { etatPromo, ELIGIBLES } from "../_promo_bf.js";
import { etatPromo as etatDecembre } from "../_promo_decembre.js";
import { etatSoldes } from "../_promo_soldes.js";
import { PROMO, tauxPremiere, plancherPremiere, remisePourTous, codeReconnu } from "../_calcul.js";
import { etatOffre as etatOffreP1 } from "../_offre_p1.js";
import { etatOffre as etatOffreJanvier } from "../_offre_janvier.js";
/* Le `catalogue` importé plus haut est celui du tunnel professionnel.
   La promotion Black Friday ne concerne que la boutique grand public,
   qui a son propre catalogue — d'où ce second import, nommé. */
import { catalogue as catalogueBoutique } from "../_boutique.js";
import { configureMollie, modeMollie, appelMollie, paiementsAutorises } from "../_mollie.js";
import { configureSendcloud, compteSendcloud } from "../_sendcloud.js";
import { lireIncidents } from "../_incidents.js";
import { etatCachePartage } from "../_stock.js";


function etatBase(db) {
  if (!db) return { ok: false, detail: "La base D1 n'est pas reliée à ce déploiement." };
  return db.prepare("SELECT COUNT(*) AS n FROM comptes").first()
    .then((r) => ({ ok: true, detail: (r && r.n != null ? r.n : "?") + " compte(s) enregistré(s)." }))
    .catch((e) => ({ ok: false, detail: "La base répond mal : " + (e && e.message ? e.message : "erreur") }));
}

async function etatPortier(env) {
  const brut = String((env && env.PORTIER_CODE) || "");
  const code = codePortier(env);

  if (!code) {
    return {
      ok: false,
      detail: "Le code interne (PORTIER_CODE) n'est pas renseigné chez Cloudflare.",
      longueur: 0, espaces_autour: false,
    };
  }

  const info = { longueur: code.length, espaces_autour: brut !== code };
  const appel = await interrogerPortier(env, "action=unlock&callback=p");

  if (appel.etat === "code") {
    return {
      ...info, ok: false,
      detail: "Le script Google a répondu, et a refusé le code interne. "
            + "La valeur de PORTIER_CODE chez Cloudflare et celle de "
            + "CODE_INTERNE dans le script ne sont pas identiques.",
    };
  }
  if (appel.etat !== "ok") {
    return {
      ...info, ok: false,
      detail: "Le script Google n'a pas pu être joint (" + (appel.motif || "cause inconnue") + ").",
    };
  }

  const prix = appel.donnees && appel.donnees.prices;
  const nb = prix ? Object.keys(prix).length : 0;
  if (!nb) {
    return { ...info, ok: false, detail: "Le script a répondu et accepté le code, mais n'a renvoyé aucun prix." };
  }
  return { ...info, ok: true, detail: "Code accepté, " + nb + " tarif(s) reçu(s)." };
}

async function etatVies(env) {
  const nous = String(env.TVA_NBD || "BE0817750283").trim();
  const r = await verifierTva(nous, "BE", nous);
  if (r.statut === "valide") return { ok: true, detail: "Le registre européen répond et confirme " + nous + "." };
  if (r.statut === "indisponible") {
    return { ok: false, detail: "Le registre européen n'a pas répondu (" + (r.motif || "cause inconnue")
           + "). Les clients français et luxembourgeois gardent leur exonération acquise ; "
           + "les nouveaux comptes sont facturés avec TVA jusqu'au rétablissement." };
  }
  return { ok: false, detail: "Réponse inattendue du registre européen pour notre propre numéro (" + r.statut + ")." };
}

/**
 * Odoo en direct. C'est par ce chemin que passeront les commandes payées,
 * sans le détour par le script Google : il doit répondre avant qu'on s'y
 * appuie. Lecture seule — un comptage de fiches, rien de plus.
 */
async function etatOdoo(env) {
  if (!configureOdoo(env)) {
    return { ok: false, detail: "Les identifiants Odoo ne sont pas tous renseignés chez Cloudflare "
           + "(ODOO_URL, ODOO_DB, ODOO_USER, ODOO_KEY)." };
  }
  try {
    const n = await appelOdoo(env, "res.partner", "search_count", [[["is_company", "=", true]]], {});
    return { ok: true, detail: "Odoo répond en direct : " + n + " société(s) au carnet d'adresses." };
  } catch (e) {
    return { ok: false, detail: "Odoo n'a pas répondu correctement : " + String(e && e.message || "erreur").slice(0, 200) };
  }
}

/**
 * Mollie. On ne montre jamais la clé — seulement sa longueur, la présence
 * d'espaces autour (le copier-coller malheureux), et surtout le monde dans
 * lequel elle nous place. Le contrôle est une simple lecture des moyens de
 * paiement : aucun paiement n'est créé.
 */
async function etatMollie(env) {
  const brut = String((env && env.MOLLIE_KEY) || "");
  const cle = brut.trim();
  const mode = modeMollie(env);

  if (!configureMollie(env)) {
    return { ok: false, mode: "absente", longueur: 0, espaces_autour: false,
             detail: "La clé Mollie (MOLLIE_KEY) n'est pas renseignée chez Cloudflare." };
  }

  const info = { mode, longueur: cle.length, espaces_autour: brut !== cle,
                 paiements_reels_autorises: paiementsAutorises(env) && mode === "reel" };

  if (mode === "inconnu") {
    return { ...info, ok: false,
             detail: "La valeur enregistrée ne ressemble pas à une clé Mollie : "
                   + "elle devrait commencer par « test_ » ou « live_ »." };
  }

  try {
    const r = await appelMollie(env, "/methods");
    const moyens = (r && r._embedded && Array.isArray(r._embedded.methods)) ? r._embedded.methods : [];
    const noms = moyens.map((m) => m && m.description).filter(Boolean);

    // Une clé réelle sans feu vert : Mollie répond, mais le site refusera
    // d'ouvrir un paiement. Le dire ici évite de chercher ailleurs pourquoi
    // le bouton n'apparaît pas.
    const bloque = mode === "reel" && !paiementsAutorises(env);
    return { ...info, ok: !bloque, moyens: noms,
             detail: "Mollie accepte la clé. " + moyens.length + " moyen(s) de paiement actif(s)"
                   + (noms.length ? " : " + noms.join(", ") : "") + "."
                   + (bloque
                      ? " MAIS les paiements réels ne sont pas autorisés : la variable "
                        + "PAIEMENTS_REELS n'est pas à « oui » chez Cloudflare. Le bouton "
                        + "« Payer maintenant » ne s'affiche pas, et le devis par virement "
                        + "reste proposé. C'est le cran d'arrêt voulu : tant qu'il est en "
                        + "place, aucune erreur de clé ne peut débiter un client."
                      : "") };
  } catch (e) {
    if (e && e.statut === 401) {
      return { ...info, ok: false, detail: "Mollie refuse cette clé. Vérifiez qu'elle a été copiée en entier." };
    }
    return { ...info, ok: false,
             detail: "Mollie n'a pas pu être interrogé : " + String(e && e.message || "erreur").slice(0, 200) };
  }
}

/**
 * Le poids des produits dans Odoo.
 *
 * Il décide de la tranche tarifaire du transporteur, donc du prix payé et
 * de l'acceptation du colis au centre de tri. Un poids absent n'empêche pas
 * d'expédier — le site approxime — mais une approximation systématique finit
 * par coûter une tranche de trop sur chaque envoi.
 */
async function etatPoids(env, request) {
  if (!configureOdoo(env)) {
    return { ok: false, detail: "Odoo n'est pas configuré : poids non vérifiables." };
  }
  let produits;
  try { produits = await catalogue(request); }
  catch (e) { return { ok: false, detail: "Catalogue illisible." }; }
  const codes = [...new Set((produits || [])
    .map((p) => String((p && p.ean) || "").trim())
    .filter((e) => /^\d{8,14}$/.test(e)))];
  if (!codes.length) return { ok: true, detail: "Aucune référence à vérifier." };

  let avec = 0, sans = [];
  const PAQUET = 100;
  try {
    for (let i = 0; i < codes.length; i += PAQUET) {
      const lot = codes.slice(i, i + PAQUET);
      const r = await appelOdoo(env, "product.product", "search_read",
        [[["barcode", "in", lot]], ["barcode", "name", "weight"]], { limit: lot.length });
      for (const p of r || []) {
        if (Number(p.weight) > 0) avec++;
        else sans.push(p.name);
      }
    }
  } catch (e) {
    // L'appelant rattrape déjà ce contrôle, mais il le fait avec un
    // message générique. Ici on sait que c'est Odoo qui a refusé — un
    // « 429, trop de requêtes » suffit — et le dire fait gagner le
    // quart d'heure qu'il a fallu ce 5 novembre pour le comprendre.
    return { ok: false, detail: "Odoo n'a pas répondu : "
      + String((e && e.message) || "erreur").slice(0, 160) };
  }
  const total = avec + sans.length;
  return {
    ok: sans.length === 0,
    renseignes: avec, total,
    sans_poids: sans.slice(0, 12),
    detail: sans.length === 0
      ? "Les " + total + " références ont un poids dans Odoo."
      : avec + " références sur " + total + " ont un poids. Les " + sans.length
        + " autres partiront avec un poids approximé à 250 g la pièce, ce qui peut "
        + "faire payer une tranche de transport de trop.",
  };
}

/**
 * La correspondance entre les références VENDABLES du site et les fiches
 * produits d'Odoo, par code-barres.
 *
 * On compare le catalogue, pas la feuille de prix : une référence tarifée
 * mais retirée du site ne sera jamais commandée, et la signaler ne ferait
 * que du bruit. Ce qui compte, c'est que tout ce qu'un client peut mettre
 * au panier puisse devenir une ligne de commande chez vous.
 *
 * La boutique grand public est un sous-ensemble du catalogue professionnel ;
 * vérifier le catalogue couvre donc les deux.
 */
async function etatProduits(env, request) {
  if (!configureOdoo(env)) return { ok: false, detail: "Odoo n'est pas configuré : comparaison impossible." };

  let produits;
  try { produits = await catalogue(request); }
  catch (e) { return { ok: false, detail: "Catalogue illisible : " + String(e && e.message || "erreur") }; }

  // Les coffrets et packs portent une référence interne (« NISH-PACK-… »)
  // et non un EAN : ils ne sont pas censés avoir de code-barres Odoo.
  const eans = (produits || [])
    .map((p) => String((p && p.ean) || "").trim())
    .filter((e) => /^\d{8,14}$/.test(e));
  if (!eans.length) return { ok: false, detail: "Aucune référence à code-barres dans le catalogue." };

  let table;
  try { table = await produitsParEan(env, eans); }
  catch (e) { return { ok: false, detail: "Odoo n'a pas répondu : " + String(e && e.message || "erreur").slice(0, 200) }; }

  const inconnus = eans.filter((e) => !table[e]);
  const reconnus = eans.length - inconnus.length;

  return {
    ok: inconnus.length === 0,
    total: eans.length,
    reconnus,
    // Les dix premières manquantes suffisent à comprendre : s'il y en a
    // cent, le problème est de nature, pas de détail.
    sans_correspondance: inconnus.slice(0, 10),
    detail: inconnus.length === 0
      ? "Les " + eans.length + " références vendables ont leur code-barres dans Odoo."
      : reconnus + " référence(s) sur " + eans.length + " reconnues. "
        + inconnus.length + " n'ont pas de code-barres correspondant dans Odoo : "
        + "elles ne pourront pas devenir des lignes de commande.",
  };
}

/**
 * SendCloud. Le site ira chercher les étiquettes lui-même, le connecteur
 * d'Odoo s'étant montré inutilisable sur les envois à plusieurs colis. Ce
 * contrôle lit le compte : aucune étiquette n'est créée, rien n'est
 * facturé.
 */
async function etatSendcloud(env) {
  if (!configureSendcloud(env)) {
    return { ok: false, configure: false,
             detail: "Les clés SendCloud (SENDCLOUD_PUBLIC et SENDCLOUD_SECRET) ne sont pas "
                   + "renseignées chez Cloudflare. Les étiquettes resteront à créer à la main." };
  }
  try {
    const u = await compteSendcloud(env);
    const nom = (u && (u.company_name || u.username)) || "compte inconnu";
    return { ok: true, configure: true, compte: nom,
             detail: "SendCloud accepte les clés — compte « " + nom + " »." };
  } catch (e) {
    if (e && e.statut === 401) {
      return { ok: false, configure: true,
               detail: "SendCloud refuse ces clés. Vérifiez qu'elles ont été copiées en entier "
                     + "et qu'il s'agit bien de la clé publique et de la clé secrète." };
    }
    return { ok: false, configure: true,
             detail: "SendCloud n'a pas pu être interrogé : "
                   + String(e && e.message || "erreur").slice(0, 200) };
  }
}

/* Une page de diagnostic ne doit JAMAIS tomber en panne.
 *
 * Le 5 novembre 2026, elle a répondu 500 pendant une dizaine de minutes :
 * Cloudflare rendait sa page « Error 1101 » et l'exception restait dans
 * ses journaux, invisible d'ici. La page dont le métier est de dire ce
 * qui ne va pas était le seul endroit du site incapable de le dire.
 *
 * Elle rend désormais son erreur en clair, en JSON. Une erreur lisible
 * vaut toujours mieux qu'une page blanche. */
export async function onRequestGet(contexte) {
  try {
    return await rapport(contexte);
  } catch (e) {
    return json({
      ok: false,
      tout_va_bien: false,
      resume: "La page de diagnostic a elle-même échoué.",
      panne: String((e && e.message) || e).slice(0, 400),
      ou: String((e && e.stack) || "").split("\n").slice(0, 4).join(" | ").slice(0, 600),
      date: new Date().toISOString(),
    }, 200);
  }
}

async function rapport({ request, env }) {
  const compte = await compteAdmin(request, env);
  if (!compte) return erreur("Page réservée.", 404, "reservee");

  const impossible = (e) => ({ ok: false, detail: "Contrôle impossible : " + (e && e.message) });

  const [base, portier, vies, odoo, mollie, produits, sendcloud, poids] = await Promise.all([
    etatBase(env.DB),
    etatPortier(env).catch(impossible),
    etatVies(env).catch(impossible),
    etatOdoo(env).catch(impossible),
    etatMollie(env).catch(impossible),
    etatProduits(env, request).catch(impossible),
    etatSendcloud(env).catch(impossible),
    etatPoids(env, request).catch(impossible),
  ]);

  const liaisons = {
    base_de_donnees: base,
    script_google: portier,
    registre_tva: vies,
    odoo_direct: odoo,
    mollie: mollie,
    produits_odoo: produits,
    sendcloud: sendcloud,
    poids_produits: poids,
  };

  // Ce que la panne empêche concrètement, dit en clair.
  const consequences = [];
  if (!base.ok) consequences.push("Personne ne peut se connecter ni commander.");
  if (!portier.ok) {
    consequences.push("Les prix ne s'affichent pas : le panier montre un total vide.");
    consequences.push("Les devis et les commandes ne partent pas dans Odoo.");
  }
  if (!vies.ok) consequences.push("Les nouveaux clients FR et LU sont facturés avec TVA au lieu de l'exonération.");
  if (!odoo.ok) consequences.push("Le site ne peut pas créer de commande directement dans Odoo.");
  if (!mollie.ok) consequences.push("Aucun paiement en ligne ne peut être encaissé.");
  if (!produits.ok) consequences.push("Certaines références ne pourront pas être portées sur une commande Odoo.");
  if (!sendcloud.ok) consequences.push("Les étiquettes d'expédition devront être créées à la main.");
  if (!poids.ok && poids.total) {
    consequences.push("Certains colis partiront avec un poids approximé : le transporteur "
      + "peut facturer une tranche de plus que nécessaire.");
  }

  // Un avertissement, pas une panne : la clé réelle fonctionne parfaitement,
  // mais elle déplace de l'argent. Tant que la chaîne n'est pas éprouvée de
  // bout en bout, elle n'a rien à faire là.
  const alertes = [];
  if (mollie.mode === "reel" && !mollie.paiements_reels_autorises) {
    alertes.push("La clé Mollie installée est la clé RÉELLE, mais PAIEMENTS_REELS n'est pas à "
      + "« oui » : le site n'encaissera rien. Si c'est voulu, remettez la clé de test. Si vous "
      + "ouvrez vraiment les paiements, posez PAIEMENTS_REELS = oui chez Cloudflare et "
      + "redéployez — et faites d'abord un achat réel de votre côté pour vérifier toute la chaîne.");
  }
  /* LA CLÉ RÉELLE N'EST PLUS UNE ALERTE. Retirée le 18 novembre 2026.
   *
   * Cette alerte datait de la période d'essai : elle demandait de remettre
   * la clé de test « tant que la chaîne n'a pas été éprouvée ». La chaîne
   * est éprouvée — des paiements Mollie réels sont encaissés depuis le
   * 6 novembre. L'alerte réclamait donc de casser la boutique.
   *
   * Et surtout : elle ne pouvait plus JAMAIS s'éteindre. Une liste
   * d'alertes qui n'est jamais vide cesse d'être lue, et le jour où une
   * vraie alerte s'y ajoute, personne ne la voit. C'est la même faute que
   * la veille TVA qui criait au loup sur des commandes justes, le même
   * jour, et c'est ce qui a laissé une commande payée dormir treize jours
   * le 27 octobre.
   *
   * L'information n'est pas perdue : le bloc « mollie » de cette réponse
   * dit son mode et si les paiements réels sont autorisés. Le cas
   * dangereux — clé réelle SANS feu vert, donc boutique qui n'encaisse
   * rien — reste alerté juste au-dessus. */

  const tout = base.ok && portier.ok && vies.ok && odoo.ok && mollie.ok && produits.ok && sendcloud.ok;

  /* LES ÉCHECS DE COMMANDE RÉCENTS.
   *
   * Les sept contrôles ci-dessus disent comment va le site MAINTENANT.
   * Ils étaient tous au vert le 5 novembre, une heure après qu'une
   * cliente eut été bloquée au paiement — et ils ne pouvaient rien en
   * dire. Une panne transitoire ne se rattrape pas en interrogeant
   * l'instant présent : il faut que quelqu'un ait écrit ce qui s'est
   * passé au moment où ça s'est passé. C'est ce que le navigateur fait
   * désormais, et c'est ce qu'on relit ici.
   *
   * La liste est courte à dessein : vingt lignes se lisent, deux cents
   * ne se lisent pas. */
  // L'état du relevé de stock partagé : s'il ne s'écrit pas, le site
  // recalcule tout en permanence en paraissant fonctionner.
  let cacheStock = null;
  try { cacheStock = await etatCachePartage(env.DB); }
  catch (e) { cacheStock = { ok: false, detail: "illisible" }; }

  /* L'état du filet de secours des tarifs. Sans copie exploitable, la
     prochaine panne du script Google reviderait le catalogue de ses prix
     — c'est arrivé les 11 et 12 novembre 2026. Un filet qu'on ne regarde
     pas est un filet dont on ne sait pas qu'il est troué. */
  let secoursPrix = null;
  try { secoursPrix = await etatSecoursPrix(env.DB); }
  catch (e) { secoursPrix = { ok: false, detail: "illisible" }; }

  /* Les fiches publiées qu'aucun prix ne couvre.
   *
   * C'est le défaut le plus silencieux du site : la fiche s'affiche,
   * l'article est en stock, et le bouton ne s'arme jamais parce que la
   * commande écarte toute référence sans prix. Depuis que le filet Odoo
   * existe, ce compte doit rester à zéro — s'il remonte, c'est qu'Odoo
   * ne répond plus ET que le portier n'a pas été mis à jour. */
  let sansPrix = { lisible: false, detail: "non vérifié" };
  try {
    const [produits, tarifs] = await Promise.all([
      catalogue(request), donneesPortier(env),
    ]);
    const manquants = (produits || [])
      .filter((p) => p && p.ean && tarifs.prices[String(p.ean)] === undefined)
      .map((p) => String(p.ean) + " " + String(p.name || "").slice(0, 44));
    const filet = etatFilet();
    sansPrix = {
      lisible: true,
      nombre: manquants.length,
      lignes: manquants.slice(0, 20),
      comblees_par_odoo: filet.ajoutes,
      souci_filet: filet.souci,
    };
    if (manquants.length) {
      consequences.push(manquants.length + " fiche(s) publiée(s) sans prix : elles "
        + "s'affichent au catalogue mais ne peuvent pas être commandées. "
        + "Voir « fiches_sans_prix ».");
    }
  } catch (e) {
    sansPrix = { lisible: false, detail: String((e && e.message) || "illisible").slice(0, 160) };
  }

  /* LA VEILLE TVA. Ajoutée le 10 novembre 2026, après deux commandes
   * belges sorties à 0 % sans qu'aucun signal ne s'allume. Elle ne regarde
   * pas le site : elle regarde Odoo, y compris les commandes saisies à la
   * main, parce que c'est là que l'erreur se produit et que c'est la seule
   * place d'où on la voit. Voir _veille_tva.js. */
  let tva = { lisible: false, examinees: 0, anomalies: [], non_evaluees: [], detail: "non exécutée" };
  try { tva = await veillerSurLaTva(env); }
  catch (e) { tva = { lisible: false, examinees: 0, anomalies: [], non_evaluees: [], detail: String((e && e.message) || "illisible").slice(0, 160) }; }

  /* Une position fiscale que la veille ne sait pas juger. Ça s'alerte, parce
   * qu'une commande non jugée se lit sinon comme une commande saine — et
   * c'est exactement ce qui a laissé passer S00304. Le cas arrive quand on
   * ouvre un nouveau pays à l'OSS sans mettre tauxAttendu() à jour. */
  if (tva.lisible && tva.non_evaluees && tva.non_evaluees.length) {
    const posns = [...new Set(tva.non_evaluees.map((n) => n.position))];
    alertes.push(tva.non_evaluees.length + " pièce(s) que la veille TVA ne sait pas juger : "
      + "position(s) « " + posns.join(" », « ") + " » inconnue(s) du contrôle. "
      + "Voir « veille_tva.non_evaluees ».");
    consequences.push("Ces pièces ne sont ni validées ni signalées : personne ne les "
      + "regarde. Il faut apprendre le taux attendu de ces positions à tauxAttendu() "
      + "dans _veille_tva.js.");
  }

  if (tva.lisible && tva.anomalies.length) {
    const du = tva.anomalies.reduce((s, a) => s + (a.tva_en_jeu > 0 ? a.tva_en_jeu : 0), 0);
    const fact = tva.anomalies.filter((a) => a.piece !== "bon").length;
    alertes.push(tva.anomalies.length + " pièce(s) dont la TVA ne tient pas debout"
      + (fact ? ", dont " + fact + " déjà comptabilisée(s)" : "")
      + (du > 0 ? ", et " + du.toFixed(2) + " € de TVA manquante" : "")
      + ". Voir « veille_tva ».");
    consequences.push("Une TVA mal posée se répare à la main : il faut décider qui a "
      + "raison avant d'écrire. Une facture comptabilisée relève du comptable — note de "
      + "crédit et refacturation ; un bon non encore facturé se corrige directement, et "
      + "c'est le seul moment où ça ne coûte rien.");
  }

  /* LA PROMOTION BLACK FRIDAY, ET SES DEUX PIÈGES.
   *
   * 1) La règle est écrite deux fois — serveur et navigateur — parce que
   *    le catalogue a deux lecteurs. Le serveur fait foi, mais si le
   *    navigateur affichait un autre prix, le client lirait un montant et
   *    en paierait un autre. On compare donc les deux fichiers.
   *
   * 2) Les 20 références éligibles sont nommées une par une, volontairement.
   *    Si NBD ajoute une eau de Cologne (les numéros 20 et 21 ne sont pas
   *    encore importés), elle n'entrera pas dans la promotion toute seule.
   *    Mieux vaut qu'on le dise que de la remiser ou de l'oublier en
   *    silence. */
  let promo = { lisible: false, detail: "non exécutée" };
  try {
    promo = etatPromo();
    const tous = await catalogueBoutique(request);
    const famille = (tous || []).filter((p) => p && p.famille === "Colognes 400 ml");
    const jeu = new Set(ELIGIBLES);
    const horsPromo = famille.filter((p) => !jeu.has(String(p.ean)));
    const disparues = ELIGIBLES.filter(
      (e) => !famille.some((p) => String(p.ean) === e));
    const remisees = (tous || []).filter((p) => p && p.ttc_plein);

    promo = {
      ...promo, lisible: true,
      famille_colognes: famille.length,
      fiches_remisees: remisees.length,
      colognes_hors_promotion: horsPromo.map((p) => p.nom),
      eligibles_absentes_du_catalogue: disparues,
    };

    if (promo.remise && remisees.length !== ELIGIBLES.length) {
      alertes.push("La remise Black Friday est active mais porte sur "
        + remisees.length + " fiche(s) au lieu de " + ELIGIBLES.length
        + ". Voir « black_friday ».");
    }
    if (horsPromo.length) {
      consequences.push(horsPromo.length + " eau(x) de Cologne du catalogue ne sont pas "
        + "dans la liste des éligibles : elles resteront au prix plein. "
        + "Voir « black_friday ».");
    }
  } catch (e) {
    promo = { lisible: false, detail: String((e && e.message) || "illisible").slice(0, 160) };
  }

  /* L'OPÉRATION DE DÉCEMBRE : −20 % SUR TOUTE LA BOUTIQUE.
   *
   * Elle n'énumère pas ses éligibles — la décision de NBD est « tout le
   * site » — donc le contrôle s'inverse par rapport au Black Friday : ici
   * c'est une fiche AU PRIX PLEIN qui est l'anomalie. Une boutique qui
   * annonce « −20 % sur tout » avec un produit non remisé au milieu est
   * une annonce fausse, et c'est invisible en lisant le code : ça ne se
   * voit qu'en comptant les fiches rendues.
   *
   * Les trois coffrets sont vérifiés à part : leur prix est arrêté à
   * 30,00 € et non calculé, donc une faute de recopie dans la table des
   * prix arrêtés ne se verrait nulle part ailleurs. */
  let decembre = { lisible: false, detail: "non exécutée" };
  try {
    decembre = etatDecembre();
    const tous = await catalogueBoutique(request);
    const pleines = (tous || []).filter((p) => p && p.ttc_plein === undefined);
    const coffrets = (tous || []).filter((p) => p && p.famille === "Coffrets");
    const coffretsHorsPrix = coffrets
      .filter((p) => decembre.remise && Math.round(Number(p.ttc) * 100) !== 3000)
      .map((p) => `${p.nom} à ${Number(p.ttc).toFixed(2)} €`);

    decembre = {
      ...decembre, lisible: true,
      fiches_au_catalogue: (tous || []).length,
      fiches_au_prix_plein: pleines.length,
      exemples_au_prix_plein: pleines.slice(0, 8).map((p) => p.nom),
      coffrets: coffrets.length,
      coffrets_hors_prix_arrete: coffretsHorsPrix,
    };

    if (decembre.remise && pleines.length) {
      alertes.push("L'offre de décembre est active mais " + pleines.length
        + " fiche(s) de la boutique restent au prix plein, alors que l'offre "
        + "porte sur tout le site. Voir « decembre ».");
    }
    if (coffretsHorsPrix.length) {
      alertes.push("Coffret(s) hors du prix arrêté de 30,00 € : "
        + coffretsHorsPrix.join(", ") + ". Voir « decembre ».");
    }
  } catch (e) {
    decembre = { lisible: false, detail: String((e && e.message) || "illisible").slice(0, 160) };
  }

  let incidents = [];
  let incidentsSouci = "";
  try { incidents = await lireIncidents(env.DB, 20); }
  catch (e) { incidentsSouci = String((e && e.message) || "illisible"); }

  if (incidents.length) {
    consequences.push(incidents.length + " échec(s) de commande enregistré(s) récemment. "
      + "Voir « echecs_de_commande » : chaque ligne porte l'heure, l'étape et le compte, "
      + "ce qui permet de rappeler le client au lieu d'attendre qu'il se manifeste.");
  }

  return json({
    ok: true,
    tout_va_bien: tout,
    resume: tout
      ? "Les sept contrôles du site répondent normalement." + (poids.ok ? "" : " Un point d\u0027attention tout de même : " + poids.detail)
      : "Un contrôle au moins ne passe pas. Voir le détail ci-dessous.",
    liaisons: liaisons,
    consequences: consequences,
    alertes: alertes,
    releve_de_stock_partage: cacheStock,
    filet_de_secours_des_tarifs: secoursPrix,
    fiches_sans_prix: sansPrix,
    veille_tva: tva,
    black_friday: promo,
    soldes: etatSoldes(),
    // L'offre de décembre : −20 % sur toute la boutique, 1er→31 décembre.
    decembre: decembre,
    // Black Friday pro : le carton de 12 poudres P1 offert dès 300 € HT.
    black_friday_pro: etatOffreP1(),
    offre_janvier: etatOffreJanvier(),
    /* LE CODE FIRST10, TEL QUE LE SERVEUR LE VOIT MAINTENANT.
       Quatre fichiers du navigateur répètent cette règle pour l'afficher
       (quote.js, catalog.js, commander-langues.js, commander.js) et le
       serveur est seul juge. Ce bloc est le point de comparaison : si une
       page annonce autre chose que ce qui est écrit ici, c'est la page qui
       a tort. `plancher` est la date à partir de laquelle une commande
       confirmée consomme l'offre — `null` veut dire « toute la vie du
       compte », c'est-à-dire la remise de bienvenue classique. */
    code_premiere_commande: {
      code: PROMO.code,
      // Les autres noms acceptés, vérifiés en les soumettant à la vraie
      // fonction plutôt qu'en recopiant une liste qui pourrait dériver.
      noms_acceptes: ["FIRST10", "DECEMBRE15"].filter(codeReconnu),
      taux: tauxPremiere(),
      taux_hors_operation: PROMO.taux,
      ouverte_a_tous: remisePourTous(),
      plancher: plancherPremiere(),
      a_verifier_dans_les_pages: [
        "assets/js/quote.js (PROMO_DEBUT, promoTaux, POUR_TOUS)",
        "assets/js/catalog.js (OFFRE_DEBUT, offreEnCours, offreDec)",
      ],
    },
    echecs_de_commande: incidentsSouci
      ? { lisible: false, detail: incidentsSouci }
      : { lisible: true, nombre: incidents.length, lignes: incidents },
    // Les NOMS des variables que ce déploiement reçoit réellement. Jamais
    // les valeurs. Quand une variable est bien posée chez Cloudflare mais
    // que le site jure ne pas la voir, c'est la seule façon de trancher
    // entre « mal nommée », « mauvais environnement » et « pas déployée ».
    variables_vues: Object.keys(env || {}).sort(),
    adresse_du_script: adressePortier(env).replace(/\/[^/]{12,}\/exec$/, "/…/exec"),
    date: new Date().toISOString(),
  });
}

export async function onRequest() {
  return erreur("Méthode non autorisée.", 405, "methode");
}
