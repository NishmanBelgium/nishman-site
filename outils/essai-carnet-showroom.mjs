/* ==========================================================================
   ESSAI DU CARNET — la rubrique Showroom (cahier des charges du 4/12/2026,
   priorité 4, version simple décidée par Dilhan le 4/12 : toute l'équipe
   peut poser un rendez-vous, et qui reçoit le client reste « à définir »
   jusqu'à ce que quelqu'un s'en charge).

       node outils/essai-carnet-showroom.mjs

   - n'importe quel membre pose, modifie, annule un rendez-vous showroom ;
   - le rendez-vous montre le propriétaire du salon ; la personne d'accueil
     est facultative et ne devient jamais propriétaire ;
   - venu ou non, puis le résultat (commande, commande à venir, à recontacter,
     pas de suite) ; le résultat fait avancer le salon et part au journal,
     signé du propriétaire pour la conversion.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];

const A = "maaaaaaaaaaaa", B = "mbbbbbbbbbbbb", D = "mdddddddddddd";

async function base() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, secteur, id, poste, actif) VALUES " +
      "('111111','Dir','', ?1, 'direction', 1), ('222222','Alain','', ?2, 'commercial', 1), ('333333','Bruno','', ?3, 'depot', 1)").bind(D, A, B),
    db.prepare("INSERT INTO carnet_salons (id, nom, statut, suivi_par, avancement, cree_le, maj) VALUES " +
      "('s1','Salon Un','prospect',?1,'rdv_a_organiser','2026-11-01','2026-11-01')").bind(A),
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
async function connecter(env, code) { return (await post(env, { action: "connexion", code })).cookie; }
const salon = (db) => db.prepare("SELECT suivi_par, avancement, situation FROM carnet_salons WHERE id = 's1'").first();

const essais = {
  async tout_le_monde_pose_un_rendez_vous_et_l_accueil_reste_a_definir() {
    const db = await base(); const env = { DB: db };
    const cb = await connecter(env, "333333");          // un membre du dépôt, pas le propriétaire
    const r = await post(env, { action: "showroom-ajout", salon_id: "s1", jour: "2026-12-10", debut: "14:00", note: "veut voir les Cologne" }, cb);
    assert.equal(r.statut, 200, JSON.stringify(r.d));
    const l = (await get(env, "/api/carnet?partie=showroom&du=2026-12-01&au=2026-12-31", cb)).d.rdv;
    assert.equal(l.length, 1);
    assert.equal(l[0].salon_nom, "Salon Un");
    assert.equal(l[0].proprietaire, A, "le propriétaire du salon est montré");
    assert.equal(l[0].accueil_id, null, "à définir");
    assert.equal((await salon(db)).avancement, "rdv_confirme", "un rendez-vous posé confirme l'avancement");
  },

  async un_salon_ecrit_a_la_main_est_accepte() {
    const db = await base(); const env = { DB: db };
    const r = await post(env, { action: "showroom-ajout", salon_libre: "Barber de passage", jour: "2026-12-11", debut: "10:30" }, await connecter(env, "222222"));
    assert.equal(r.statut, 200);
    assert.equal((await post(env, { action: "showroom-ajout", jour: "2026-12-11", debut: "10:30" }, await connecter(env, "222222"))).statut, 400, "il faut un salon");
    assert.equal((await post(env, { action: "showroom-ajout", salon_libre: "X", jour: "2026-13-11", debut: "10:30" }, await connecter(env, "222222"))).statut, 400, "date fausse");
  },

  async quelqu_un_prend_l_accueil_sans_devenir_proprietaire() {
    const db = await base(); const env = { DB: db };
    const cb = await connecter(env, "333333");
    const id = (await post(env, { action: "showroom-ajout", salon_id: "s1", jour: "2026-12-10", debut: "14:00" }, cb)).d.id;
    assert.equal((await post(env, { action: "showroom-modif", id, accueil_id: B }, cb)).statut, 200);
    const l = (await get(env, "/api/carnet?partie=showroom&du=2026-12-01&au=2026-12-31", cb)).d.rdv;
    assert.equal(l[0].accueil_id, B);
    assert.equal((await salon(db)).suivi_par, A, "le propriétaire ne change pas");
    assert.equal((await post(env, { action: "showroom-modif", id, debut: "15:30", jour: "2026-12-12" }, cb)).statut, 200);
  },

  async venu_et_resultat_font_avancer_le_salon() {
    const db = await base(); const env = { DB: db };
    const cb = await connecter(env, "333333");
    const id = (await post(env, { action: "showroom-ajout", salon_id: "s1", jour: "2026-12-10", debut: "14:00" }, cb)).d.id;
    assert.equal((await post(env, { action: "showroom-resultat", id, venu: true, resultat: "nimporte" }, cb)).statut, 400);
    assert.equal((await post(env, { action: "showroom-resultat", id, venu: true, resultat: "a_recontacter", note: "revient en janvier" }, cb)).statut, 200);
    assert.equal((await salon(db)).avancement, "a_recontacter");
    assert.equal((await post(env, { action: "showroom-resultat", id, venu: true, resultat: "commande" }, cb)).statut, 200);
    const s = await salon(db);
    assert.equal(s.avancement, null); assert.equal(s.suivi_par, A);
    const j = await db.prepare("SELECT par, apres FROM carnet_journal WHERE objet = 'salon' AND objet_id = 's1' AND action = 'showroom' ORDER BY id DESC").first();
    assert.equal(j.par, B, "signé par qui a reçu");
    assert.equal(JSON.parse(j.apres).proprietaire, A, "la conversion revient au propriétaire");
    assert.equal(JSON.parse(j.apres).resultat, "commande");
  },

  async pas_venu() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    const id = (await post(env, { action: "showroom-ajout", salon_id: "s1", jour: "2026-12-10", debut: "14:00" }, ca)).d.id;
    assert.equal((await post(env, { action: "showroom-resultat", id, venu: false }, ca)).statut, 200);
    assert.equal((await salon(db)).avancement, "rdv_a_organiser", "à réorganiser");
  },

  async annuler_garde_la_trace() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    const id = (await post(env, { action: "showroom-ajout", salon_id: "s1", jour: "2026-12-10", debut: "14:00" }, ca)).d.id;
    assert.equal((await post(env, { action: "showroom-annuler", id }, ca)).statut, 200);
    assert.equal((await get(env, "/api/carnet?partie=showroom&du=2026-12-01&au=2026-12-31", ca)).d.rdv.length, 0);
    assert.ok((await db.prepare("SELECT archive_le FROM carnet_showroom WHERE id = ?1").bind(id).first()).archive_le);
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
