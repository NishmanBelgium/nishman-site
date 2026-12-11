/* ==========================================================================
   DEMANDE DE COMPTE SANS ENTREPRISE — décidé par Dilhan le 11/12/2026.

   « Je bloque les personnes qui ne sont pas encore en entreprise. Je
   voudrais laisser la possibilité de commander juste en leur faisant payer
   la TVA, sous réserve de notre acceptation de création de compte. »

   CE QUI SE PASSE.
   1. La personne coche « Pas encore d'entreprise ? » à l'inscription : pas
      de numéro de TVA ni de SIRET, mais sa situation (salon en ouverture,
      salarié, élève ou apprenti, entreprise en création, autre).
   2. Le compte est créé à l'état « en_attente » : `compteConnecte` et la
      connexion refusent tout compte qui n'est pas « actif », donc aucun prix,
      aucune commande, tant que NBD n'a pas tranché.
   3. NBD reçoit un e-mail sur contact@nishman.be avec un lien signé vers
      /pro/demande : la page montre la demande et deux boutons.
   4. Accepter passe le compte à « actif » et prévient la personne ; refuser
      le passe à « refuse » et la prévient aussi.

   LA TVA. Rien à faire ici : sans numéro vérifié, `tva_valide` vaut 0 et
   le régime est celui du professionnel sans numéro (TVA belge, ou TVA du
   pays du client quand l'OSS est actif — voir _fiscal.js). C'est exactement
   « leur faire payer la TVA ».

   LES E-MAILS partent par Odoo (mail.mail), comme les alertes du rattrapage
   des étiquettes : le script Google n'a pas d'action pour ce message, et il
   n'est pas modifiable d'ici.
   ========================================================================== */

import { configure as configureOdoo, appel } from "./_odoo.js";

export const SITUATIONS = {
  ouverture: "Salon en cours d'ouverture",
  salarie: "Salarié(e) dans un salon",
  eleve: "Élève ou apprenti(e) en coiffure",
  creation: "Entreprise en cours de création",
  autre: "Autre",
};

const enc = new TextEncoder();

/* Signature des liens envoyés à NBD. Clé dérivée du secret du portier,
   comme le cookie d'accès aux prix : pas de nouveau secret à créer. */
async function cle(env) {
  const matiere = "nishman-demande-compte/v1/" + ((env && (env.PORTIER_CODE || env.ODOO_DB)) || "apercu");
  return crypto.subtle.importKey("raw", enc.encode(matiere), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
function hex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }

export async function signerDemande(env, id) {
  return hex(await crypto.subtle.sign("HMAC", await cle(env), enc.encode("demande:" + Number(id))));
}

export async function signatureValide(env, id, sig) {
  const attendue = await signerDemande(env, id);
  const recue = String(sig || "");
  if (recue.length !== attendue.length) return false;
  let d = 0;
  for (let i = 0; i < recue.length; i++) d |= recue.charCodeAt(i) ^ attendue.charCodeAt(i);
  return d === 0;
}

export async function colonnes(db) {
  for (const sql of [
    "ALTER TABLE comptes ADD COLUMN situation TEXT",
    "ALTER TABLE comptes ADD COLUMN demande_decidee_le TEXT",
  ]) { try { await db.exec(sql); } catch (e) { /* déjà là */ } }
}

export function echapper(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function courriel(env, a, sujet, html) {
  if (!configureOdoo(env)) throw new Error("Odoo n'est pas configuré");
  const id = await appel(env, "mail.mail", "create", [{
    subject: sujet,
    email_from: '"Nishman Belgique" <contact@nishman.be>',
    email_to: a,
    body_html: html,
    auto_delete: false,
  }], {});
  await appel(env, "mail.mail", "send", [[id]], {});
}

/** Prévient NBD qu'une demande attend. Ne lève jamais. */
export async function prevenirNBD(env, origine, c) {
  try {
    const sig = await signerDemande(env, c.id);
    const lien = origine + "/pro/demande?id=" + c.id + "&s=" + sig;
    const html =
      "<p><b>Nouvelle demande de compte sans entreprise</b> sur nishman.be.</p>" +
      "<p>" + echapper(c.prenom + " " + c.nom) + " — " + echapper(SITUATIONS[c.situation] || c.situation) + "<br>" +
      (c.salon ? "Salon ou école : " + echapper(c.salon) + "<br>" : "") +
      echapper(c.adresse) + ", " + echapper(c.code_postal) + " " + echapper(c.ville) + " (" + echapper(c.pays) + ")<br>" +
      "Téléphone : " + echapper(c.telephone || "—") + "<br>E-mail : " + echapper(c.email) + "</p>" +
      (c.message ? "<p>Son message : « " + echapper(c.message) + " »</p>" : "") +
      "<p><a href=\"" + lien + "\" style=\"display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;border-radius:6px\">Voir la demande et décider</a></p>" +
      "<p style=\"color:#666;font-size:12px\">Tant que la demande n'est pas acceptée, cette personne ne voit pas les prix et ne peut pas commander. Une fois acceptée, elle commande aux prix pros avec TVA.</p>";
    await courriel(env, "contact@nishman.be", "Demande de compte sans entreprise : " + (c.prenom + " " + c.nom).trim(), html);
    return true;
  } catch (e) { return false; }
}

/** Prévient la personne de la décision. Ne lève jamais. */
export async function prevenirClient(env, origine, c, accepte) {
  try {
    const html = accepte
      ? "<p>Bonjour " + echapper(c.prenom) + ",</p>" +
        "<p>Votre compte professionnel Nishman est ouvert. Vous pouvez vous connecter avec l'adresse et le mot de passe choisis à l'inscription, voir nos tarifs et commander.</p>" +
        "<p>Comme vous n'avez pas encore de numéro d'entreprise, la TVA s'applique à vos commandes. Dès que vous en aurez un, ajoutez-le depuis votre compte.</p>" +
        "<p><a href=\"" + origine + "/pro/connexion/\">Se connecter</a></p><p>L'équipe Nishman Belgique</p>"
      : "<p>Bonjour " + echapper(c.prenom) + ",</p>" +
        "<p>Merci pour votre demande de compte professionnel Nishman. Nous ne pouvons pas y donner suite pour le moment.</p>" +
        "<p>Si votre situation change, ou pour en parler, répondez simplement à cet e-mail.</p><p>L'équipe Nishman Belgique</p>";
    await courriel(env, c.email, accepte ? "Votre compte Nishman est ouvert" : "Votre demande de compte Nishman", html);
    return true;
  } catch (e) { return false; }
}
