/* ==========================================================================
   ESSAI DU CARNET — un propriétaire par salon (cahier des charges du 4/12/2026).

       node outils/essai-carnet-proprietaire.mjs

   Règles vérifiées :
   - seul le propriétaire (et la direction) note visites, relances, étape ;
     un autre commercial consulte et corrige les coordonnées, sans plus ;
   - un salon libre se prend d'un geste, ou en notant la première visite ;
   - « rendre » libère le salon avec un motif et prévient la direction ;
   - seule la direction transfère, et le journal garde l'ancien et le nouveau ;
   - les régions ne limitent plus rien : la carte montre tout à tous ;
   - un salon ajouté sans propriétaire prévient la direction, pas une région ;
   - la relance automatique tombe 3 jours après la visite.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js", "_carnet_salons.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];
const salonsMod = modules["_carnet_salons.js"];

const A = "maaaaaaaaaaaa", B = "mbbbbbbbbbbbb", D = "mdddddddddddd";

async function base() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, secteur, id, poste, actif) VALUES " +
      "('111111','Dir','', ?1, 'direction', 1), ('222222','Alain','S1 Hainaut Ouest', ?2, 'commercial', 1), " +
      "('333333','Bruno','S2 Charleroi & Namur', ?3, 'commercial', 1)").bind(D, A, B),
    db.prepare("INSERT INTO carnet_salons (id, nom, cp, ville, statut, secteur, lat, lng, suivi_par, cree_le, maj) VALUES " +
      "('s-a', 'Salon de A', '7000', 'Mons', 'prospect', 'S1 Hainaut Ouest', 50.45, 3.95, ?1, '2026-11-30', '2026-11-30'), " +
      "('s-libre', 'Salon libre', '6000', 'Charleroi', 'prospect', 'S2 Charleroi & Namur', 50.41, 4.44, NULL, '2026-11-30', '2026-11-30'), " +
      "('s-loin', 'Salon lointain', '4000', 'Liège', 'client', 'S3 Liège', 50.63, 5.57, NULL, '2026-11-30', '2026-11-30')").bind(A),
  ]);
  return db;
}

function requete(methode, corps, cookie, chemin = "/api/carnet") {
  const entetes = { "content-type": "application/json", origin: "https://nishman.be" };
  if (cookie) entetes.cookie = cookie;
  return new Request("https://nishman.be" + chemin, { method: methode, headers: entetes, body: corps ? JSON.stringify(corps) : undefined });
}
async function post(env, corps, cookie) {
  const r = await api.onRequestPost({ request: requete("POST", corps, cookie), env });
  return { statut: r.status, d: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
async function get(env, chemin, cookie) {
  const r = await api.onRequestGet({ request: requete("GET", null, cookie, chemin), env, waitUntil: () => {} });
  return { statut: r.status, d: await r.json() };
}
async function connecter(env, code) {
  const r = await post(env, { action: "connexion", code });
  assert.equal(r.statut, 200, "connexion " + code);
  return r.cookie;
}
const proprio = async (db, id) => (await db.prepare("SELECT suivi_par FROM carnet_salons WHERE id = ?1").bind(id).first()).suivi_par;

const essais = {
  async un_autre_commercial_ne_note_pas_de_visite_chez_le_proprietaire() {
    const db = await base(); const env = { DB: db };
    const cb = await connecter(env, "333333");
    const r = await post(env, { action: "visite", salon: "s-a", statut: "vu", note: "passé" }, cb);
    assert.equal(r.statut, 403);
    assert.equal(r.d.proprietaire, "Alain");
    assert.equal(await db.prepare("SELECT * FROM carnet_visites WHERE salon = 's-a'").first(), null);
  },

  async le_proprietaire_et_la_direction_notent() {
    const db = await base(); const env = { DB: db };
    assert.equal((await post(env, { action: "visite", salon: "s-a", statut: "vu" }, await connecter(env, "222222"))).statut, 200);
    assert.equal((await post(env, { action: "visite", salon: "s-a", statut: "rl" }, await connecter(env, "111111"))).statut, 200);
    assert.equal(await proprio(db, "s-a"), A);
  },

  async une_premiere_visite_sur_un_salon_libre_le_donne_au_commercial() {
    const db = await base(); const env = { DB: db };
    assert.equal((await post(env, { action: "visite", salon: "s-libre", statut: "vu" }, await connecter(env, "333333"))).statut, 200);
    assert.equal(await proprio(db, "s-libre"), B);
    const j = await db.prepare("SELECT action FROM carnet_journal WHERE objet_id = 's-libre' AND action = 'prise'").first();
    assert.ok(j, "la prise est au journal");
  },

  async la_direction_qui_note_ne_prend_pas_le_salon() {
    const db = await base(); const env = { DB: db };
    assert.equal((await post(env, { action: "visite", salon: "s-libre", statut: "vu" }, await connecter(env, "111111"))).statut, 200);
    assert.equal(await proprio(db, "s-libre"), null);
  },

  async prendre_un_salon_libre_oui_un_salon_pris_non() {
    const db = await base(); const env = { DB: db };
    const cb = await connecter(env, "333333");
    assert.equal((await post(env, { action: "salon-prendre", id: "s-libre" }, cb)).statut, 200);
    assert.equal(await proprio(db, "s-libre"), B);
    const r = await post(env, { action: "salon-prendre", id: "s-a" }, cb);
    assert.equal(r.statut, 409);
    assert.equal(await proprio(db, "s-a"), A);
  },

  async rendre_avec_un_motif_previent_la_direction() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    assert.equal((await post(env, { action: "salon-rendre", id: "s-a" }, ca)).statut, 400, "motif obligatoire");
    assert.equal((await post(env, { action: "salon-rendre", id: "s-a", motif: "trop loin" }, await connecter(env, "333333"))).statut, 403);
    assert.equal((await post(env, { action: "salon-rendre", id: "s-a", motif: "trop loin" }, ca)).statut, 200);
    assert.equal(await proprio(db, "s-a"), null);
    const n = await db.prepare("SELECT membre_id, type FROM carnet_notifs WHERE salon_id = 's-a'").first();
    assert.deepEqual(n, { membre_id: D, type: "rendu" });
  },

  async seule_la_direction_transfere_et_le_journal_garde_les_deux_noms() {
    const db = await base(); const env = { DB: db };
    assert.equal((await post(env, { action: "salon-suivi", id: "s-a", membre_id: B }, await connecter(env, "222222"))).statut, 403);
    assert.equal((await post(env, { action: "salon-suivi", id: "s-a", membre_id: B }, await connecter(env, "111111"))).statut, 200);
    assert.equal(await proprio(db, "s-a"), B);
    const j = await db.prepare("SELECT avant, apres FROM carnet_journal WHERE objet_id = 's-a' AND action = 'transfert'").first();
    assert.equal(JSON.parse(j.avant).suivi_par, A);
    assert.equal(JSON.parse(j.apres).suivi_par, B);
    const n = (await db.prepare("SELECT membre_id FROM carnet_notifs WHERE salon_id = 's-a' ORDER BY membre_id").all()).results.map((x) => x.membre_id);
    assert.deepEqual(n, [A, B]);
  },

  async un_autre_corrige_les_coordonnees_mais_pas_le_suivi() {
    const db = await base(); const env = { DB: db };
    const cb = await connecter(env, "333333");
    assert.equal((await post(env, { action: "salon-modif", id: "s-a", tel: "0470 00 00 00" }, cb)).statut, 200);
    assert.equal((await post(env, { action: "salon-modif", id: "s-a", etape: "5 - Intéressé" }, cb)).statut, 403);
    assert.equal((await post(env, { action: "retrait", id: "s-a", motif: "ferme" }, cb)).statut, 403);
    assert.equal((await db.prepare("SELECT tel, etape, archive_le FROM carnet_salons WHERE id = 's-a'").first()).tel, "0470 00 00 00");
  },

  async l_etat_donne_les_proprietaires() {
    const db = await base(); const env = { DB: db };
    const r = await get(env, "/api/carnet?partie=etat", await connecter(env, "333333"));
    assert.equal(r.d.proprietaires["s-a"], A);
    assert.equal(r.d.proprietaires["s-libre"], undefined);
  },

  async la_carte_montre_toutes_les_regions_a_un_commercial() {
    const db = await base(); const env = { DB: db };
    const r = await get(env, "/api/carnet?partie=carte", await connecter(env, "222222"));
    assert.deepEqual(r.d.salons.map((s) => s.id || s.i).sort(), ["s-a", "s-libre", "s-loin"]);
  },

  async un_salon_ajoute_sans_proprietaire_previent_la_direction_seule() {
    const db = await base(); const env = { DB: db };
    const r = await post(env, { action: "ajout", nom: "Nouveau", cp: "7000", ville: "Mons", secteur: "S1 Hainaut Ouest" }, await connecter(env, "333333"));
    assert.equal(r.statut, 200);
    const n = (await db.prepare("SELECT membre_id FROM carnet_notifs WHERE salon_id = ?1").bind(r.d.id).all()).results.map((x) => x.membre_id);
    assert.deepEqual(n, [D]);
  },

  async relance_trois_jours_apres_et_jamais_un_dimanche() {
    assert.equal(salonsMod.relanceApresPassage("vu", "", "", "2026-12-07"), "2026-12-10");   // lundi → jeudi
    assert.equal(salonsMod.relanceApresPassage("rl", "", "", "2026-12-10"), "2026-12-14");   // jeudi → dimanche → lundi
  },
};

let ko = 0;
for (const [nom, f] of Object.entries(essais)) {
  try { await f(); console.log("ok  ", nom); }
  catch (e) { ko++; console.log("ÉCHEC", nom, "—", e.message); }
}
nettoyer();
console.log(ko ? ko + " échec(s)" : "tout passe");
process.exit(ko ? 1 : 0);
