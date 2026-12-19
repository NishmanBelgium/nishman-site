/* ==========================================================================
   /api/gala-admin — la gestion des inscriptions, réservée au compte NBD.

   GET              : toutes les inscriptions + les places.
   GET ?export=csv  : le fichier pour Excel (séparateur ;, UTF-8 avec BOM).
   POST { id, geste } : geste = "reserve" (paiement reçu hors ligne :
                    virement, espèces), "interesse" (remettre en attente),
                    "annule", "mail" (renvoyer le mail d'infos ou de
                    réservation selon le statut), "billet" (corriger le nom
                    ou l'e-mail d'une place, sans limite de date ; un billet
                    déjà envoyé reçoit un nouveau code).
   ========================================================================== */

import { json, erreur, compteAdmin, origineSure } from "../_commun.js";
import { FORMULES, preparerGala, placesPrises, envoyerMail, nomFormule } from "../_gala.js";
import { preparerBillets, apresPaiement, listeBillets, creerBillets, codeBillet, envoyerBillet } from "../_gala_billets.js";
import { preparerInvitations, envoyerConfirmation } from "../_gala_invitations.js";

const LIB = { reserve: "Réservé", paiement: "Paiement en cours", interesse: "En attente (intéressé)", liste_attente: "Liste d'attente (complet)", annule: "Annulé" };

export async function onRequestGet({ request, env }) {
  if (!(await compteAdmin(request, env))) return erreur("Réservé au compte de NBD.", 403, "reserve");
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  const r = await env.DB.prepare(
    "SELECT id, cree_le, prenom, nom, email, telephone, salon, ville, formule, places, langue, statut, montant, paye_le, mail_infos_le, mail_resa_le, campagne, note FROM gala_inscriptions ORDER BY id DESC"
  ).all();
  const lignes = (r && r.results) || [];
  if (new URL(request.url).searchParams.get("export") === "billets") {
    // La liste de la porte, une ligne par personne attendue.
    const rb = await env.DB.prepare(
      "SELECT b.prenom, b.nom, b.email, b.type, b.formule, b.statut, b.arrive_23, b.arrive_24, i.prenom AS a_prenom, i.nom AS a_nom, i.telephone, i.statut AS i_statut " +
      "FROM gala_billets b JOIN gala_inscriptions i ON i.id = b.inscription_id ORDER BY b.nom, b.prenom").all();
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const tete = ["Prénom", "Nom", "E-mail", "Place", "Formule", "Dimanche 24", "Réservé par", "Téléphone de l'acheteur", "Valide", "Entré le 23", "Entré le 24"];
    const TYPE = { moi: "Acheteur", invite: "Invité", cadeau: "Offerte" };
    const corps = ((rb && rb.results) || []).map((x) => [x.prenom, x.nom, x.email, TYPE[x.type] || x.type, x.formule === "pack" ? "Pack" : "Formule A", x.formule === "pack" ? "Oui" : "Non",
      (x.a_prenom || "") + " " + (x.a_nom || ""), x.telephone, x.statut === "actif" && x.i_statut === "reserve" ? "Oui" : "NON", (x.arrive_23 || "").slice(11, 16), (x.arrive_24 || "").slice(11, 16)].map(q).join(";"));
    return new Response("\uFEFF" + [tete.map(q).join(";")].concat(corps).join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="gala-23-janvier-liste-porte.csv"', "cache-control": "no-store" },
    });
  }
  if (new URL(request.url).searchParams.get("export") === "csv") {
    const tete = ["Statut", "Formule", "Places", "Prénom", "Nom", "E-mail", "Téléphone", "Salon", "Ville", "Langue", "Montant payé", "Payé le", "Inscrit le"];
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const corps = lignes.map((x) => [LIB[x.statut] || x.statut, x.campagne === "invitation" ? "Invité (offert)" : x.formule === "pack" ? "Pack 400 €" : x.formule === "gala" ? "Formule A 80 €" : "À choisir", x.places || 1, x.prenom, x.nom, x.email, x.telephone, x.salon, x.ville, x.langue,
      x.montant != null && x.statut === "reserve" ? String(x.montant).replace(".", ",") : "", (x.paye_le || "").slice(0, 16).replace("T", " "), (x.cree_le || "").slice(0, 16).replace("T", " ")].map(q).join(";"));
    return new Response("﻿" + [tete.map(q).join(";")].concat(corps).join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="gala-23-janvier-inscriptions.csv"', "cache-control": "no-store" },
    });
  }
  const encaisse = lignes.filter((x) => x.statut === "reserve").reduce((a, x) => a + Number(x.montant || 0), 0);
  const rb = await env.DB.prepare("SELECT id, inscription_id, rang, code, type, prenom, nom, email, envoi, envoi_le, envoye_le, statut, arrive_23, arrive_24 FROM gala_billets ORDER BY inscription_id, rang").all();
  const billets = (rb && rb.results) || [];
  await preparerInvitations(env.DB);
  const ri = await env.DB.prepare("SELECT id, prenom, nom, societe, langue, accompagnant, statut, email, inscription_id, cree_le, vue_le, repondu_le FROM gala_invitations ORDER BY nom, prenom").all();
  return json({ places: await placesPrises(env.DB), formules: FORMULES, encaisse, lignes, billets, invitations: (ri && ri.results) || [] });
}

export async function onRequestPost({ request, env }) {
  if (!origineSure(request)) return erreur("Origine refusée.", 403, "origine");
  if (!(await compteAdmin(request, env))) return erreur("Réservé au compte de NBD.", 403, "reserve");
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  let d; try { d = await request.json(); } catch (e) { return erreur("Requête illisible.", 400); }
  const i = await env.DB.prepare("SELECT * FROM gala_inscriptions WHERE id = ?").bind(Number(d.id)).first();
  if (!i) return erreur("Inscription introuvable.", 404);
  const maintenant = new Date().toISOString();
  const origine = new URL(request.url).origin;

  if (d.geste === "reserve") {
    const montant = d.montant != null && d.montant !== "" ? Number(String(d.montant).replace(",", ".")) : (FORMULES[i.formule] ? FORMULES[i.formule].acompte * (Number(i.places) || 1) : 0);
    await env.DB.prepare("UPDATE gala_inscriptions SET statut='reserve', montant=?, paye_le=?, note=?, maj_le=? WHERE id=?")
      .bind(montant, maintenant, "Réservé à la main (paiement hors ligne)", maintenant, i.id).run();
    let mail = true, extra = "";
    try {
      await env.DB.prepare("UPDATE gala_billets SET statut='actif' WHERE inscription_id=? AND statut='annule'").bind(i.id).run();
      const billets = await apresPaiement(env, { ...i, statut: "reserve" }, origine);
      extra = listeBillets(billets, i, origine);
    } catch (e) { /* le passage régulier recrée les billets */ }
    try { await envoyerMail(env, { ...i, montant }, "resa", origine, extra); await env.DB.prepare("UPDATE gala_inscriptions SET mail_resa_le=? WHERE id=?").bind(maintenant, i.id).run(); } catch (e) { mail = false; }
    return json({ ok: true, mail });
  }
  if (d.geste === "interesse" || d.geste === "annule") {
    await env.DB.prepare("UPDATE gala_inscriptions SET statut=?, maj_le=? WHERE id=?").bind(d.geste, maintenant, i.id).run();
    // Une réservation qui n'en est plus une : ses billets ne font plus entrer personne.
    await env.DB.prepare("UPDATE gala_billets SET statut='annule', maj_le=? WHERE inscription_id=?").bind(maintenant, i.id).run();
    return json({ ok: true });
  }
  if (d.geste === "mail") {
    const type = i.statut === "reserve" ? "resa" : i.statut === "liste_attente" ? "attente" : "infos";
    let extra = "";
    if (type === "resa") { try { extra = listeBillets(await creerBillets(env.DB, i), i, origine); } catch (e) { /* sans la liste */ } }
    try {
      // Un invité (place offerte) reçoit sa confirmation, pas un mail de paiement à 0 €.
      if (type === "resa" && i.campagne === "invitation") await envoyerConfirmation(env, i, extra);
      else await envoyerMail(env, i, type, origine, extra);
    } catch (e) { return json({ ok: false, message: "Le mail n'est pas parti : " + String(e.message || e).slice(0, 120) }, 502); }
    await env.DB.prepare("UPDATE gala_inscriptions SET " + (type === "resa" ? "mail_resa_le" : "mail_infos_le") + "=? WHERE id=?").bind(maintenant, i.id).run();
    return json({ ok: true, type, formule: nomFormule("fr", i.formule) });
  }
  if (d.geste === "billet") {
    const b = await env.DB.prepare("SELECT * FROM gala_billets WHERE id = ? AND inscription_id = ?").bind(Number(d.billet_id), i.id).first();
    if (!b) return erreur("Place introuvable.", 404);
    const net = (v, m) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, m);
    const prenom = net(d.prenom, 60), nom = net(d.nom, 80), email = net(d.email, 160).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return erreur("E-mail invalide.", 400);
    const change = prenom !== (b.prenom || "") || nom !== (b.nom || "") || email !== (b.email || "");
    const neuf = b.envoye_le && change;
    await env.DB.prepare("UPDATE gala_billets SET code=?, prenom=?, nom=?, email=?, envoye_le=?, maj_le=? WHERE id=?")
      .bind(neuf ? codeBillet() : b.code, prenom || null, nom || null, email || null, neuf ? null : b.envoye_le, maintenant, b.id).run();
    let mail = null;
    if (d.renvoyer && email) {
      const apres = await env.DB.prepare("SELECT * FROM gala_billets WHERE id = ?").bind(b.id).first();
      try { await envoyerBillet(env, apres, i, origine); await env.DB.prepare("UPDATE gala_billets SET envoye_le=? WHERE id=?").bind(maintenant, b.id).run(); mail = true; } catch (e) { mail = false; }
    }
    return json({ ok: true, mail, nouveauCode: !!neuf });
  }
  return erreur("Geste inconnu.", 400);
}
