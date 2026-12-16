/* ==========================================================================
   /api/gala-billets — l'acheteur gère ses places (page /gala/places/).

   La clé est le jeton de l'inscription, qui n'existe que dans ses mails.
   GET ?r=jeton          : ses billets (noms, e-mails, envoi des cadeaux).
   POST { r, id, prenom, nom, email, message, envoi, envoi_le, renvoyer }
                         : compléter ou corriger une place.

   Les règles qui ferment les failles :
     — on ne touche plus aux noms après le 20/01 à minuit (NBD le peut) ;
     — la place « moi » reste celle de l'acheteur ;
     — un billet déjà envoyé qui change de personne (nom ou e-mail) reçoit
       un NOUVEAU code : l'ancien lien, déjà parti chez quelqu'un, ne vaut
       plus rien. Sans ça, une place offerte puis réattribuée ferait entrer
       deux personnes.
   ========================================================================== */

import { json, erreur, freinerIp } from "../_commun.js";
import { preparerGala } from "../_gala.js";
import { preparerBillets, nomsOuverts, codeBillet, envoyerBillet, validerPlan, ENVOI_MAX } from "../_gala_billets.js";

async function inscription(env, r) {
  if (!r || !/^[A-Za-z0-9_-]{16,64}$/.test(r)) return null;
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  return env.DB.prepare("SELECT * FROM gala_inscriptions WHERE jeton = ?").bind(r).first();
}

async function liste(env, i) {
  const r = await env.DB.prepare(
    "SELECT id, rang, code, formule, type, prenom, nom, email, message, de_la_part, envoi, envoi_le, envoye_le, statut, arrive_23 FROM gala_billets WHERE inscription_id = ? ORDER BY rang"
  ).bind(i.id).all();
  return (r && r.results) || [];
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  if (await freinerIp(env.DB, request, "gala-places", 60, 10)) return erreur("Trop de demandes.", 429);
  const i = await inscription(env, String(new URL(request.url).searchParams.get("r") || ""));
  if (!i) return erreur("Lien inconnu.", 404);
  return json({
    prenom: i.prenom, nom: i.nom, langue: i.langue, statut: i.statut, formule: i.formule, places: i.places,
    modifiable: nomsOuverts() && i.statut === "reserve", envoiMax: ENVOI_MAX,
    billets: i.statut === "reserve" ? await liste(env, i) : [],
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  if (await freinerIp(env.DB, request, "gala-places-modif", 40, 10)) return erreur("Trop de demandes.", 429);
  let d; try { d = await request.json(); } catch (e) { return erreur("Requête illisible.", 400); }
  const i = await inscription(env, String(d.r || ""));
  if (!i || i.statut !== "reserve") return erreur("Lien inconnu.", 404);
  if (!nomsOuverts()) return json({ ok: false, erreur: "ferme" }, 409);
  const b = await env.DB.prepare("SELECT * FROM gala_billets WHERE id = ? AND inscription_id = ?").bind(Number(d.id), i.id).first();
  if (!b || b.statut !== "actif") return erreur("Place introuvable.", 404);
  if (b.type === "moi") return json({ ok: false, erreur: "moi" }, 400);
  if (b.arrive_23 || b.arrive_24) return json({ ok: false, erreur: "deja_entre" }, 409);

  // On repasse par la même validation que la réservation.
  const v = validerPlan([{ type: b.type, prenom: d.prenom, nom: d.nom, email: d.email, message: d.message,
    de_la_part: d.de_la_part != null ? d.de_la_part : b.de_la_part,
    // Un cadeau déjà parti n'a plus de date d'envoi à respecter : s'il change
    // de personne, le nouveau billet part tout de suite.
    envoi: b.envoye_le ? "paiement" : (d.envoi || b.envoi), envoi_le: d.envoi_le || (b.envoi_le || "").slice(0, 10) }], 1, i);
  if (v.erreur) return json({ ok: false, erreur: v.erreur }, 400);
  const n = v.places[0];
  const origine = new URL(request.url).origin;
  const maintenant = new Date().toISOString();
  const changePersonne = (n.prenom || "") !== (b.prenom || "") || (n.nom || "") !== (b.nom || "") || (n.email || "") !== (b.email || "");
  const nouveauCode = b.envoye_le && changePersonne;
  const code = nouveauCode ? codeBillet() : b.code;
  const envoye = nouveauCode ? null : b.envoye_le;

  await env.DB.prepare(
    "UPDATE gala_billets SET code=?, prenom=?, nom=?, email=?, message=?, de_la_part=?, envoi=?, envoi_le=?, envoye_le=?, maj_le=? WHERE id=?"
  ).bind(code, n.prenom || null, n.nom || null, n.email || null, n.message || null, n.de_la_part || null,
    b.type === "cadeau" ? n.envoi : null, b.type === "cadeau" ? n.envoi_le : null, envoye, maintenant, b.id).run();

  // Envoi : sur demande (« renvoyer »), ou dès maintenant quand la place a
  // désormais une adresse et qu'elle doit partir sans attendre.
  const apres = await env.DB.prepare("SELECT * FROM gala_billets WHERE id = ?").bind(b.id).first();
  const doitPartir = apres.email && (d.renvoyer || (!apres.envoye_le && (apres.type === "invite" ? apres.email !== i.email : apres.envoi === "paiement")));
  let mail = null;
  if (doitPartir) {
    try {
      await envoyerBillet(env, apres, i, origine);
      await env.DB.prepare("UPDATE gala_billets SET envoye_le=? WHERE id=?").bind(maintenant, b.id).run();
      mail = true;
    } catch (e) { mail = false; }
  }
  return json({ ok: true, mail, nouveauCode: !!nouveauCode, billets: await liste(env, i) });
}
