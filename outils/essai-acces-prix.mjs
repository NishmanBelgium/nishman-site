/* ==========================================================================
   ESSAI — l'accès aux prix professionnels (functions/_acces_prix.js).

   Ce qui doit tenir :
     - les numéros réels passent (NBD elle-même, des SIRET/TVA connus) ;
     - une faute de frappe est refusée (clé de contrôle) ;
     - seules les étiquettes « salons » ouvrent les prix ;
     - le cookie se vérifie, expire, et ne se fabrique pas sans la clé.

   node outils/essai-acces-prix.mjs
   ========================================================================== */

import {
  numeroPro, campagneOuvre, jetonAcces, jetonValide, lireCookie,
  cookieAcces, NOM_COOKIE_PRIX,
} from "../functions/_acces_prix.js";

let faits = 0, rates = 0;
function verifier(nom, condition, detail) {
  faits++;
  if (condition) { console.log("  ok   " + nom); return; }
  rates++;
  console.log("  ÉCHEC " + nom + (detail ? "\n         " + detail : ""));
}

console.log("Numéros acceptés");
for (const [saisie, pays] of [
  ["BE0817750283", "BE"],            // NBD Distribution, sur chaque facture
  ["be 0817.750.283", "BE"],
  ["0817750283", "BE"],
  ["BE 817 750 283", "BE"],          // ancien format à 9 chiffres
  ["LU26375245", "LU"],              // Amazon EU Sàrl, numéro public
  ["FR 40 303 265 045", "FR"],       // exemple officiel de la DGFiP
  ["303265045", "FR"],               // le SIREN seul
  ["30326504500029", "FR"],          // un SIRET bâti sur ce SIREN (Luhn juste)
  ["NL123456789B01", "NL"],
]) {
  const r = numeroPro(saisie);
  verifier(saisie + " → " + pays, r.ok && r.pays === pays, JSON.stringify(r));
}

console.log("Numéros refusés");
for (const saisie of [
  "", "bonjour", "12345", "BE0817750284", "0817750282",
  "LU26375246", "FR41303265045", "303265046", "30326504500020",
  "DE123456789",
]) {
  const r = numeroPro(saisie);
  verifier(JSON.stringify(saisie) + " refusé", !r.ok && !!r.message, JSON.stringify(r));
}

console.log("Étiquettes de campagne");
for (const c of ["ads-comptoir-fr", "ads-comptoir-retarget", "ADS-COMPTOIR-NL", "mail-decembre", "ig-story-pro", "pro-salon-mcb", "recherche-grossiste-pro"]) {
  verifier(c + " ouvre", campagneOuvre(c));
}
for (const c of ["ads-boutique-fr", "ig-bio", "ig-story", "fb-bio", "shopping-catalogue", "", null, "ads-comptoir<script>", "x".repeat(40)]) {
  verifier(JSON.stringify(c) + " n'ouvre pas", !campagneOuvre(c));
}

console.log("Cookie signé");
const env = { PORTIER_CODE: "secret-de-test" };
const autre = { PORTIER_CODE: "autre-secret" };
const j = await jetonAcces(env);
verifier("un jeton frais est valide", await jetonValide(env, j));
verifier("refusé avec une autre clé", !(await jetonValide(autre, j)));
verifier("refusé une fois échu", !(await jetonValide(env, j, Date.now() + 91 * 86400 * 1000)));
verifier("encore valide à 89 jours", await jetonValide(env, j, Date.now() + 89 * 86400 * 1000));
const [v, ech, sig] = j.split(".");
verifier("échéance repoussée à la main : refusé", !(await jetonValide(env, `${v}.${Number(ech) + 86400}.${sig}`)));
verifier("signature tronquée : refusé", !(await jetonValide(env, j.slice(0, -1))));
verifier("rien : refusé", !(await jetonValide(env, null)));

const c = await cookieAcces(env);
verifier("cookie HttpOnly, Secure, 90 jours", /HttpOnly/.test(c) && /Secure/.test(c) && /Max-Age=7776000/.test(c), c);
const req = { headers: new Map([["cookie", "a=1; " + c.split(";")[0] + "; b=2"]]) };
verifier("le cookie se relit parmi d'autres", lireCookie(req, NOM_COOKIE_PRIX) === j);

console.log(`\n${faits - rates}/${faits} vérifications passées`);
process.exit(rates ? 1 : 0);
