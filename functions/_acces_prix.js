/* ==========================================================================
   ACCÈS AUX PRIX PROFESSIONNELS — l'entre-deux du 8 décembre 2026.

   LE PROBLÈME. Depuis l'étape 201, /api/prix servait les tarifs au carton à
   tout le monde. Dilhan, le 8/12 : des particuliers tombent sur le catalogue
   professionnel et voient les prix de leur barbier. Mais exiger un compte
   avant le moindre prix ferait fuir le coiffeur qui arrive d'une publicité
   — et ces publicités, c'est 1 046 sessions sur /produits/ du 29/11 au 8/12.

   L'ENTRE-DEUX. Les prix s'affichent tout de suite :
     - à qui est connecté à son compte professionnel ;
     - à qui arrive par un lien destiné aux salons (publicité « comptoir »,
       courriel aux clients, story « pro ») — l'étiquette ?c= du lien ;
     - à qui tape un numéro de TVA ou un SIRET qui tient debout.
   Les deux derniers reçoivent un cookie signé valable 90 jours : on ne
   redemande rien au même appareil.

   CE QUE CE N'EST PAS : un coffre-fort. Quiconque recopie une adresse de
   publicité, ou le numéro de TVA d'un salon trouvé sur Internet, verra les
   prix. Le but est d'écarter le particulier qui passe, pas l'espion décidé
   — un concurrent obtiendrait ces prix en ouvrant un compte, de toute façon.

   Ce fichier n'importe que le registre français, qui n'importe rien : il
   reste testable hors de Cloudflare (outils/essai-acces-prix.mjs).
   ========================================================================== */

import { identifiantFrancais, sirenCoherent } from "./_registre_fr.js";

/* Les étiquettes qui ouvrent les prix : celles qu'on met sur les liens
   publiés POUR LES SALONS. Une étiquette grand public (ads-boutique-*,
   ig-bio, ig-story) ne les ouvre pas : elle mène à /boutique/, et si son
   visiteur clique jusqu'aux prix pro, c'est justement lui qu'on veut
   arrêter. */
/* « recherche-grossiste » : la campagne Recherche de Google Ads destinée aux
   salons (utm_campaign=recherche-grossiste-pro), ajoutée le 10/12/2026 —
   elle avait été oubliée le 8/12, ses visiteurs tombaient sur le verrou. */
/* « ads-pro », « ads-compte », « ads-stock » : les pubs salons lancées le 16/12/2026 au soir (vouvoiement, fêtes,
   −15 % première commande). Oubliées dans cette liste : leurs visiteurs tombaient sur le verrou ou sur la page de
   connexion. Repéré par Dilhan le 17/12 sur Instagram. Même règle que le 10/12 : toute nouvelle étiquette de pub
   salons doit être ajoutée ici AVANT de lancer la pub. */
export const PREFIXES_OUVERTS = ["ads-comptoir", "ads-pro", "ads-compte", "ads-stock", "ads-janv", "ggl-janv", "mail-", "ig-story-pro", "pro-", "recherche-grossiste"];

export function campagneOuvre(c) {
  const t = String(c || "").toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(t)) return false;
  return PREFIXES_OUVERTS.some((p) => t.startsWith(p));
}

/* --------------------------------------------------------------------------
   LE NUMÉRO. On vérifie la clé de contrôle, ce qui suffit à écarter qui
   tape n'importe quoi. Contrairement à l'inscription (où une clé fausse est
   signalée, pas bloquée, pour ne pas perdre une commande un dimanche
   soir), ici on refuse : il n'y a rien à perdre, le visiteur corrige.
   -------------------------------------------------------------------------- */
function beCoherent(n10) {
  // Numéro d'entreprise belge : 10 chiffres, les 2 derniers valent
  // 97 − (les 8 premiers modulo 97).
  if (!/^[01][0-9]{9}$/.test(n10)) return false;
  return 97 - (Number(n10.slice(0, 8)) % 97) === Number(n10.slice(8));
}

function luCoherent(n8) {
  // TVA luxembourgeoise : les 6 premiers chiffres modulo 89 = les 2 derniers.
  if (!/^[0-9]{8}$/.test(n8)) return false;
  return Number(n8.slice(0, 6)) % 89 === Number(n8.slice(6));
}

function cleFrCoherente(cle, siren) {
  // Clé numérique : (12 + 3 × (SIREN mod 97)) mod 97. Les clés
  // alphanumériques (anciennes) ne se recalculent pas simplement : on
  // s'en remet alors au SIREN seul.
  if (!/^[0-9]{2}$/.test(cle)) return true;
  return (12 + 3 * (Number(siren) % 97)) % 97 === Number(cle);
}

const REFUS = "Ce numéro ne semble pas valide. Indiquez votre numéro de TVA "
  + "(BE…, FR…, LU…) ou votre SIRET (14 chiffres).";

/**
 * @returns {{ok:true, pays:string, forme:string, siren?:string}
 *          |{ok:false, message:string}}
 */
export function numeroPro(saisie) {
  const brut = String(saisie || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (brut.length < 8) return { ok: false, message: REFUS };

  // Belgique : BE + 10 chiffres, ou 10 chiffres nus (0… ou 1…).
  let m = brut.match(/^(?:BE)?([01][0-9]{9})$/);
  if (m) return beCoherent(m[1]) ? { ok: true, pays: "BE", forme: "tva" } : { ok: false, message: REFUS };
  // Ancien format belge à 9 chiffres, saisi avec BE : on ajoute le 0.
  m = brut.match(/^BE([0-9]{9})$/);
  if (m) return beCoherent("0" + m[1]) ? { ok: true, pays: "BE", forme: "tva" } : { ok: false, message: REFUS };

  // Luxembourg : LU + 8 chiffres (le préfixe est exigé, 8 chiffres nus
  // seraient ambigus).
  m = brut.match(/^LU([0-9]{8})$/);
  if (m) return luCoherent(m[1]) ? { ok: true, pays: "LU", forme: "tva" } : { ok: false, message: REFUS };

  // Pays-Bas : forme seulement (des salons néerlandophones nous lisent).
  if (/^NL[0-9]{9}B[0-9]{2}$/.test(brut)) return { ok: true, pays: "NL", forme: "tva" };

  // France : TVA, SIREN ou SIRET — la lecture est celle de l'inscription.
  const fr = identifiantFrancais(brut);
  if (!fr.erreur && fr.coherent) {
    if (fr.tva_saisie && !cleFrCoherente(fr.tva_saisie.slice(2, 4), fr.siren)) {
      return { ok: false, message: REFUS };
    }
    return { ok: true, pays: "FR", forme: fr.siret ? "siret" : (fr.tva_saisie ? "tva" : "siren"),
             siren: fr.siren };
  }
  return { ok: false, message: REFUS };
}

// Réexporté pour l'essai : la clé du SIREN est celle de l'inscription.
export { sirenCoherent };

/* --------------------------------------------------------------------------
   LE COOKIE. « v1.<échéance en secondes>.<signature> », signé HMAC-SHA256.
   Il ne contient rien sur la personne — pas le numéro saisi, pas
   d'identifiant : seulement « cet appareil a le droit de voir les prix
   jusqu'à telle date ».

   La clé de signature est DÉRIVÉE du secret du portier (PORTIER_CODE), qui
   ne quitte jamais Cloudflare : pas de nouveau secret à créer ni à perdre.
   Sur un aperçu sans ce secret, une valeur de repli fait l'affaire — un
   cookie d'aperçu ne vaut rien en production, puisque la clé diffère.
   -------------------------------------------------------------------------- */
export const NOM_COOKIE_PRIX = "nishman_prix";
export const DUREE_ACCES_JOURS = 90;

const enc = new TextEncoder();

async function cleSignature(env) {
  const matiere = "nishman-acces-prix/v1/" + ((env && (env.PORTIER_CODE || env.ODOO_DB)) || "apercu");
  return crypto.subtle.importKey("raw", enc.encode(matiere),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signer(env, texte) {
  return hex(await crypto.subtle.sign("HMAC", await cleSignature(env), enc.encode(texte)));
}

export async function jetonAcces(env, maintenantMs) {
  const echeance = Math.floor((maintenantMs || Date.now()) / 1000) + DUREE_ACCES_JOURS * 86400;
  const corps = "v1." + echeance;
  return corps + "." + (await signer(env, corps));
}

export async function jetonValide(env, jeton, maintenantMs) {
  const m = String(jeton || "").match(/^v1\.([0-9]{9,11})\.([0-9a-f]{64})$/);
  if (!m) return false;
  if (Number(m[1]) * 1000 < (maintenantMs || Date.now())) return false;
  const attendu = await signer(env, "v1." + m[1]);
  // Comparaison à temps constant.
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= attendu.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0;
}

export function lireCookie(request, nom) {
  const brut = (request && request.headers && request.headers.get("cookie")) || "";
  for (const morceau of brut.split(";")) {
    const i = morceau.indexOf("=");
    if (i < 0) continue;
    if (morceau.slice(0, i).trim() === nom) return morceau.slice(i + 1).trim();
  }
  return null;
}

export async function accesAccorde(request, env) {
  return jetonValide(env, lireCookie(request, NOM_COOKIE_PRIX));
}

export async function cookieAcces(env) {
  return NOM_COOKIE_PRIX + "=" + (await jetonAcces(env))
    + "; Path=/; Max-Age=" + DUREE_ACCES_JOURS * 86400
    + "; HttpOnly; Secure; SameSite=Lax";
}
