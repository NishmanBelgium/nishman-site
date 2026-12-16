/* ==========================================================================
   /api/gala-entree — l'accueil à la porte, réservé au compte NBD.

   Le QR code d'un billet ouvre /pro/gala/entree/?c=code. Un invité qui
   scanne son propre QR tombe sur une page fermée ; le téléphone de
   l'accueil, connecté au compte NBD, voit qui arrive.

   GET ?c=code          : la personne, sa formule, si elle est déjà entrée.
   POST { c, jour }     : marque l'entrée du 23 ou du 24. Une seule fois :
                          un second passage répond « déjà entré à 20 h 14 »,
                          en rouge, avec le nom — c'est la double entrée.
   GET ?liste=1         : tous les billets, pour l'accueil sans réseau et la
                          recherche par nom.
   ========================================================================== */

import { json, erreur, compteAdmin, origineSure } from "../_commun.js";
import { preparerGala, nomFormule } from "../_gala.js";
import { preparerBillets } from "../_gala_billets.js";

const CHAMPS = "b.id, b.code, b.rang, b.formule, b.type, b.prenom, b.nom, b.statut, b.arrive_23, b.arrive_24, b.de_la_part, " +
  "i.prenom AS a_prenom, i.nom AS a_nom, i.statut AS i_statut, i.telephone AS a_tel, i.salon AS a_salon";

function fiche(x) {
  const valide = x.statut === "actif" && x.i_statut === "reserve";
  return {
    id: x.id, code: x.code, rang: x.rang, formule: x.formule, nomFormule: nomFormule("fr", x.formule), type: x.type,
    nom: ((x.prenom || "") + " " + (x.nom || "")).trim(), acheteur: ((x.a_prenom || "") + " " + (x.a_nom || "")).trim(),
    tel: x.a_tel || "", salon: x.a_salon || "", de_la_part: x.de_la_part || "",
    valide, arrive_23: x.arrive_23, arrive_24: x.arrive_24, dimanche: x.formule === "pack",
  };
}

async function garde(request, env) {
  if (!env.DB) return erreur("Service indisponible.", 503);
  if (!(await compteAdmin(request, env))) return erreur("Réservé à l'accueil NISHMAN.", 403, "reserve");
  await preparerGala(env.DB);
  await preparerBillets(env.DB);
  return null;
}

export async function onRequestGet({ request, env }) {
  const g = await garde(request, env); if (g) return g;
  const url = new URL(request.url);
  if (url.searchParams.get("liste")) {
    const r = await env.DB.prepare("SELECT " + CHAMPS + " FROM gala_billets b JOIN gala_inscriptions i ON i.id = b.inscription_id ORDER BY b.nom, b.prenom").all();
    return json({ billets: ((r && r.results) || []).map(fiche) });
  }
  const c = String(url.searchParams.get("c") || "");
  const x = await env.DB.prepare("SELECT " + CHAMPS + " FROM gala_billets b JOIN gala_inscriptions i ON i.id = b.inscription_id WHERE b.code = ?").bind(c).first();
  if (!x) return json({ trouve: false });
  return json({ trouve: true, billet: fiche(x) });
}

export async function onRequestPost({ request, env }) {
  if (!origineSure(request)) return erreur("Origine refusée.", 403, "origine");
  const g = await garde(request, env); if (g) return g;
  let d; try { d = await request.json(); } catch (e) { return erreur("Requête illisible.", 400); }
  const jour = d.jour === "24" ? "24" : "23";
  const col = "arrive_" + jour;
  const x = await env.DB.prepare("SELECT " + CHAMPS + " FROM gala_billets b JOIN gala_inscriptions i ON i.id = b.inscription_id WHERE b.code = ?").bind(String(d.c || "")).first();
  if (!x) return json({ ok: false, raison: "inconnu" });
  const f = fiche(x);
  if (!f.valide) return json({ ok: false, raison: "invalide", billet: f });
  if (jour === "24" && x.formule !== "pack") return json({ ok: false, raison: "pas_dimanche", billet: f });
  const maintenant = new Date().toISOString();
  // La condition « IS NULL » dans l'UPDATE : deux téléphones qui scannent le
  // même billet à la même seconde, un seul gagne.
  const r = await env.DB.prepare("UPDATE gala_billets SET " + col + "=? WHERE id=? AND " + col + " IS NULL").bind(maintenant, x.id).run();
  if (!(r.meta && r.meta.changes)) {
    const apres = await env.DB.prepare("SELECT " + col + " AS le FROM gala_billets WHERE id=?").bind(x.id).first();
    return json({ ok: false, raison: "deja", le: apres && apres.le, billet: f });
  }
  f[col] = maintenant;
  return json({ ok: true, billet: f });
}
