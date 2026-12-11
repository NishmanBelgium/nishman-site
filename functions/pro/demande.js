/* ==========================================================================
   /pro/demande — NBD accepte ou refuse une demande de compte
   « sans entreprise ». Voir _demande_compte.js.

   GET  ?id=&s=   la page de la demande, avec deux boutons (lien de l'e-mail).
   POST id, s, decision=accepter|refuser   (formulaire de cette même page)

   Le lien est signé : sans la signature, rien ne s'affiche. La décision se
   prend en POST, jamais en GET : les messageries ouvrent parfois les liens
   d'un e-mail toutes seules pour les vérifier, et un GET qui décide aurait
   accepté des comptes sans que personne n'ait cliqué.
   ========================================================================== */

import { SITUATIONS, signatureValide, colonnes, echapper, prevenirClient } from "../_demande_compte.js";

function page(titre, corps, statut = 200) {
  const html = "<!DOCTYPE html><html lang=\"fr\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\">" +
    "<title>" + echapper(titre) + "</title><style>" +
    "body{font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:32px auto;padding:0 18px;color:#111;line-height:1.5}" +
    "h1{font-size:22px}.carte{border:1px solid #ddd;border-radius:10px;padding:16px 18px;margin:16px 0}" +
    "dt{color:#666;font-size:13px;margin-top:8px}dd{margin:0}" +
    "button{font-size:16px;padding:12px 20px;border-radius:8px;border:0;cursor:pointer;margin:6px 8px 0 0}" +
    ".ok{background:#111;color:#fff}.non{background:#eee;color:#111}.etat{font-weight:600}" +
    "</style></head><body>" + corps + "</body></html>";
  return new Response(html, { status: statut, headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "x-frame-options": "DENY", "referrer-policy": "no-referrer" } });
}

async function lire(env, id) {
  await colonnes(env.DB);
  return await env.DB.prepare(
    "SELECT id, email, salon, prenom, nom, pays, telephone, adresse, code_postal, ville, etat, situation, cree_le, demande_decidee_le " +
    "FROM comptes WHERE id = ?").bind(Number(id)).first();
}

function fiche(c) {
  const etat = { en_attente: "En attente de ta décision", actif: "Acceptée — compte ouvert", refuse: "Refusée" }[c.etat] || c.etat;
  return "<div class=\"carte\"><dl>" +
    "<dt>Personne</dt><dd>" + echapper(c.prenom + " " + c.nom) + "</dd>" +
    "<dt>Situation</dt><dd>" + echapper(SITUATIONS[c.situation] || c.situation || "—") + "</dd>" +
    "<dt>Salon ou école</dt><dd>" + echapper(c.salon) + "</dd>" +
    "<dt>Adresse</dt><dd>" + echapper(c.adresse + ", " + c.code_postal + " " + c.ville + " (" + c.pays + ")") + "</dd>" +
    "<dt>Téléphone</dt><dd><a href=\"tel:" + echapper(c.telephone || "") + "\">" + echapper(c.telephone || "—") + "</a></dd>" +
    "<dt>E-mail</dt><dd>" + echapper(c.email) + "</dd>" +
    "<dt>Demande</dt><dd>" + echapper(String(c.cree_le || "").slice(0, 10)) + "</dd>" +
    "<dt>État</dt><dd class=\"etat\">" + echapper(etat) + "</dd>" +
    "</dl></div>";
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return page("Erreur", "<p>Base indisponible.</p>", 503);
  const u = new URL(request.url);
  const id = Number(u.searchParams.get("id") || 0);
  const s = u.searchParams.get("s") || "";
  if (!(id > 0) || !(await signatureValide(env, id, s))) return page("Lien invalide", "<h1>Lien invalide</h1>", 403);
  const c = await lire(env, id);
  if (!c || !c.situation) return page("Introuvable", "<h1>Cette demande n'existe plus</h1><p>Le compte a été supprimé (par exemple une demande de test). Il n'y a rien à faire.</p>", 404);

  const boutons = c.etat === "en_attente"
    ? "<form method=\"post\"><input type=\"hidden\" name=\"id\" value=\"" + id + "\"><input type=\"hidden\" name=\"s\" value=\"" + echapper(s) + "\">" +
      "<button class=\"ok\" name=\"decision\" value=\"accepter\">Accepter : il commande avec TVA</button>" +
      "<button class=\"non\" name=\"decision\" value=\"refuser\">Refuser</button></form>" +
      "<p style=\"color:#666;font-size:13px\">La personne reçoit un e-mail dans les deux cas.</p>"
    : "<p>Cette demande a déjà été traitée" + (c.demande_decidee_le ? " le " + echapper(String(c.demande_decidee_le).slice(0, 10)) : "") + ".</p>";
  return page("Demande de compte", "<h1>Demande de compte sans entreprise</h1>" + fiche(c) + boutons);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return page("Erreur", "<p>Base indisponible.</p>", 503);
  let f;
  try { f = await request.formData(); } catch (e) { return page("Erreur", "<p>Requête illisible.</p>", 400); }
  const id = Number(f.get("id") || 0);
  const s = String(f.get("s") || "");
  const decision = String(f.get("decision") || "");
  if (!(id > 0) || !(await signatureValide(env, id, s))) return page("Lien invalide", "<h1>Lien invalide</h1>", 403);
  if (decision !== "accepter" && decision !== "refuser") return page("Erreur", "<p>Décision inconnue.</p>", 400);

  const c = await lire(env, id);
  if (!c || !c.situation) return page("Introuvable", "<h1>Cette demande n'existe plus</h1><p>Le compte a été supprimé (par exemple une demande de test). Il n'y a rien à faire.</p>", 404);
  if (c.etat !== "en_attente") {
    return page("Déjà traitée", "<h1>Déjà traitée</h1>" + fiche(c));
  }
  const accepte = decision === "accepter";
  // Le WHERE sur l'état empêche deux clics de décider deux fois.
  const r = await env.DB.prepare("UPDATE comptes SET etat = ?, demande_decidee_le = ? WHERE id = ? AND etat = 'en_attente'")
    .bind(accepte ? "actif" : "refuse", new Date().toISOString(), id).run();
  if (!(r && r.meta && r.meta.changes)) return page("Déjà traitée", "<h1>Déjà traitée</h1>");

  const prevenu = await prevenirClient(env, new URL(request.url).origin, c, accepte);
  const apres = await lire(env, id);
  return page(accepte ? "Compte ouvert" : "Demande refusée",
    "<h1>" + (accepte ? "Compte ouvert" : "Demande refusée") + "</h1>" + fiche(apres) +
    "<p>" + (prevenu ? "La personne a reçu un e-mail." : "<b>L'e-mail à la personne n'est pas parti</b> : préviens-la par téléphone.") + "</p>");
}

export async function onRequest() {
  return new Response("Méthode non autorisée.", { status: 405 });
}
