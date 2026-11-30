/* ==========================================================================
   ESSAI DU CARNET — la carte et les tournées.

       node outils/essai-carnet-tournees.mjs

   Décidé le 30/11/2026 : les 7 secteurs figés laissent la place à des
   zones (province ou département, puis arrondissement, puis commune) que
   chacun choisit, et à des tournées composées par le carnet, enregistrées
   et visibles par toute l'équipe.

   - la carte rend tous les salons placés, en clés courtes, sans les
     archivés ni ceux qu'on ne démarche plus ;
   - une tournée s'enregistre pour soi (ou par la direction), avec ses
     arrêts dans l'ordre ; elle pose « Sur la route » sur les créneaux
     vides de la journée, jamais sur un créneau déjà rempli ;
   - les tournées d'un jour se lisent par toute l'équipe (pour voir qui
     fait déjà quelle zone) ;
   - l'import accepte la zone, l'arrondissement et la précision.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "api/carnet-import.js", "_carnet.js");
const api = modules["api/carnet.js"];
const imp = modules["api/carnet-import.js"];
const carnet = modules["_carnet.js"];
const A = "maaaaaaaaaaaa", B = "mbbbbbbbbbbbb";

async function monde() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, id, poste) VALUES ('100001','A',?1,'commercial'), ('100002','B',?2,'commercial')").bind(A, B),
    db.prepare("INSERT INTO carnet_salons (id, nom, statut, lat, lng, zone, bassin, ville) VALUES " +
      "('s1','Un','client',50.41,4.16,'BE · Hainaut','Thuin','Binche'), ('s2','Deux','prospect',50.45,3.95,'BE · Hainaut','Mons','Mons'), " +
      "('s3','Trois','ne_plus',50.46,3.96,'BE · Hainaut','Mons','Mons'), ('s4','Quatre','prospect',NULL,NULL,NULL,NULL,'?')"),
    db.prepare("INSERT INTO carnet_salons (id, nom, statut, lat, lng, zone, archive_le) VALUES ('s5','Cinq','prospect',50.4,4.1,'BE · Hainaut','2026-11-01')"),
    db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('s2','rl','x','2026-11-01','claude','2026-10-01T00:00:00Z')"),
  ]);
  const env = { DB: db, CLE_VEILLEUR: "k".repeat(32) };
  const c = {};
  for (const [qui, code] of [[A, "100001"], [B, "100002"]]) c[qui] = (await post(env, { action: "connexion", code })).cookie;
  return { db, env, c };
}
function requete(methode, corps, cookie, chemin = "/api/carnet") {
  const h = { "content-type": "application/json" };
  if (cookie) h.cookie = cookie;
  return new Request("https://nishman.be" + chemin, { method: methode, headers: h, body: corps ? JSON.stringify(corps) : undefined });
}
async function post(env, corps, cookie) {
  const r = await api.onRequestPost({ request: requete("POST", corps, cookie), env });
  return { statut: r.status, d: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
async function get(env, chemin, cookie) {
  const r = await api.onRequestGet({ request: requete("GET", null, cookie, chemin), env });
  return { statut: r.status, d: await r.json() };
}

const essais = {
  async la_carte_rend_les_salons_places() {
    const { env, c } = await monde();
    const d = (await get(env, "/api/carnet?partie=carte", c[A])).d;
    assert.equal(d.ok, true);
    const ids = d.salons.map((s) => s.i).sort();
    assert.deepEqual(ids, ["s1", "s2"], "ni archivé, ni « ne plus démarcher », ni sans position");
    const s2 = d.salons.find((s) => s.i === "s2");
    assert.deepEqual([s2.y, s2.x, s2.z, s2.b, s2.v, s2.s, s2.r], [50.45, 3.95, "BE · Hainaut", "Mons", "Mons", "prospect", "2026-11-01"]);
  },

  async enregistrer_une_tournee_pose_sur_la_route_sur_les_cases_vides() {
    const { db, env, c } = await monde();
    await post(env, { action: "planning", jour: "2026-12-09", creneau: 3, statut: "admin" }, c[A]);
    const r = await post(env, { action: "tournee-enregistrer", jour: "2026-12-09", zones: ["BE · Hainaut / Mons"], depart: "depot", arrets: ["s2", "s1"], km: 42, minutes: 300 }, c[A]);
    assert.equal(r.statut, 200);
    const t = await db.prepare("SELECT membre_id, jour, arrets, zones FROM carnet_tournees WHERE id = ?1").bind(r.d.id).first();
    assert.deepEqual([t.membre_id, t.jour, JSON.parse(t.arrets), JSON.parse(t.zones)], [A, "2026-12-09", ["s2", "s1"], ["BE · Hainaut / Mons"]]);
    const cases = (await db.prepare("SELECT creneau, statut FROM carnet_planning WHERE membre_id = ?1 AND jour = '2026-12-09' ORDER BY creneau").bind(A).all()).results;
    assert.deepEqual(cases, [{ creneau: 1, statut: "route" }, { creneau: 2, statut: "route" }, { creneau: 3, statut: "admin" }]);
    assert.equal((await post(env, { action: "tournee-enregistrer", membre_id: A, jour: "2026-12-09", zones: [], arrets: ["s1"] }, c[B])).statut, 403);
    assert.equal((await post(env, { action: "tournee-enregistrer", jour: "09/12", zones: [], arrets: ["s1"] }, c[A])).statut, 400);
    assert.equal((await post(env, { action: "tournee-enregistrer", jour: "2026-12-09", zones: [], arrets: [] }, c[A])).statut, 400);
  },

  async une_seule_tournee_par_personne_et_par_jour() {
    const { db, env, c } = await monde();
    await post(env, { action: "tournee-enregistrer", jour: "2026-12-10", zones: ["a"], arrets: ["s1"] }, c[A]);
    await post(env, { action: "tournee-enregistrer", jour: "2026-12-10", zones: ["b"], arrets: ["s2", "s1"] }, c[A]);
    const l = (await db.prepare("SELECT zones FROM carnet_tournees WHERE membre_id = ?1 AND jour = '2026-12-10' AND archive_le IS NULL").bind(A).all()).results;
    assert.deepEqual(l.map((x) => JSON.parse(x.zones)), [["b"]], "la nouvelle remplace l'ancienne, archivée");
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM carnet_tournees WHERE membre_id = ?1").bind(A).first()).n, 2);
  },

  async toute_l_equipe_voit_les_tournees_du_jour() {
    const { env, c } = await monde();
    await post(env, { action: "tournee-enregistrer", jour: "2026-12-11", zones: ["BE · Hainaut / Mons"], arrets: ["s2"] }, c[A]);
    const d = (await get(env, "/api/carnet?partie=tournees&du=2026-12-11&au=2026-12-11", c[B])).d;
    assert.equal(d.tournees.length, 1);
    assert.equal(d.tournees[0].membre_id, A);
    assert.deepEqual(d.tournees[0].arrets, ["s2"]);
  },

  async l_import_accepte_zone_bassin_precision() {
    const { db, env } = await monde();
    const r = await imp.onRequestPost({ request: new Request("https://nishman.be/api/carnet-import", {
      method: "POST", headers: { "content-type": "application/json", "x-cle-veilleur": "k".repeat(32) },
      body: JSON.stringify({ lot: [{ id: "s4", nouveau: false, champs: { lat: 50.1, lng: 4.2, zone: "BE · Namur", bassin: "Namur", precision: "ville" } }] }),
    }), env });
    assert.equal(r.status, 200);
    const s = await db.prepare("SELECT lat, lng, zone, bassin, precision FROM carnet_salons WHERE id = 's4'").first();
    assert.deepEqual(s, { lat: 50.1, lng: 4.2, zone: "BE · Namur", bassin: "Namur", precision: "ville" });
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
