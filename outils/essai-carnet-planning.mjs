/* ==========================================================================
   ESSAI DU CARNET — le planning et les rendez-vous.

       node outils/essai-carnet-planning.mjs

   Décidé par Dilhan le 30/11/2026 : chacun remplit son planning, tout le
   monde voit celui de tout le monde. La direction peut corriger, et sa
   correction est signée à son nom. On vérifie :

   - on ne touche qu'à son propre planning (sauf la direction) ;
   - deux personnes qui changent la même case en même temps : la dernière
     gagne, et les deux gestes sont au journal ;
   - une semaine à cheval sur deux années (28/12/2026 → 03/01/2027) a bien
     ses sept jours — les jours sont des dates, jamais des instants ;
   - « recopier la semaine dernière » remplit les cases vides sans écraser
     ce qui est déjà posé ;
   - un rendez-vous chez un salon pas encore dans la base est accepté ;
   - le résultat d'un rendez-vous chez un salon connu compte comme un
     passage (état du salon + journal).
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js", "_carnet_planning.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];
const planning = modules["_carnet_planning.js"];

const A = "maaaaaaaaaaaa", B = "mbbbbbbbbbbbb", D = "mdddddddddddd";

async function monde() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, id, poste) VALUES ('100001','A',?1,'commercial'), ('100002','B',?2,'depot'), ('100003','D',?3,'direction')").bind(A, B, D),
    db.prepare("INSERT INTO carnet_salons (id, nom, statut) VALUES ('sa01','Salon A','prospect')"),
  ]);
  const env = { DB: db };
  const c = {};
  for (const [qui, code] of [[A, "100001"], [B, "100002"], [D, "100003"]]) c[qui] = (await post(env, { action: "connexion", code })).cookie;
  return { db, env, c };
}

function requete(methode, corps, cookie, chemin = "/api/carnet") {
  const entetes = { "content-type": "application/json" };
  if (cookie) entetes.cookie = cookie;
  return new Request("https://nishman.be" + chemin, { method: methode, headers: entetes, body: corps ? JSON.stringify(corps) : undefined });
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
  async on_ne_touche_que_son_planning() {
    const { env, c } = await monde();
    assert.equal((await post(env, { action: "planning", jour: "2026-12-07", creneau: 1, statut: "rdv" }, c[A])).statut, 200);
    assert.equal((await post(env, { action: "planning", membre_id: B, jour: "2026-12-07", creneau: 1, statut: "route" }, c[A])).statut, 403);
    assert.equal((await post(env, { action: "planning", jour: "2026-12-07", creneau: 4, statut: "rdv" }, c[A])).statut, 400, "créneau 1 à 3");
    assert.equal((await post(env, { action: "planning", jour: "2026-12-07", creneau: 2, statut: "inconnu" }, c[A])).statut, 400);
    assert.equal((await post(env, { action: "planning", jour: "07/12/2026", creneau: 2, statut: "rdv" }, c[A])).statut, 400);
  },

  async direction_modifie_et_signe() {
    const { db, env, c } = await monde();
    assert.equal((await post(env, { action: "planning", membre_id: A, jour: "2026-12-07", creneau: 2, statut: "conge" }, c[D])).statut, 200);
    const l = await db.prepare("SELECT statut, maj_par FROM carnet_planning WHERE membre_id = ?1").bind(A).first();
    assert.deepEqual(l, { statut: "conge", maj_par: D });
  },

  async ecritures_concurrentes_derniere_gagne_deux_au_journal() {
    const { db, env, c } = await monde();
    await Promise.all([
      post(env, { action: "planning", membre_id: A, jour: "2026-12-08", creneau: 1, statut: "route" }, c[A]),
      post(env, { action: "planning", membre_id: A, jour: "2026-12-08", creneau: 1, statut: "appels" }, c[D]),
    ]);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM carnet_planning WHERE membre_id = ?1 AND jour = '2026-12-08'").bind(A).first()).n, 1);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM carnet_journal WHERE objet = 'planning'").first()).n, 2);
  },

  async semaine_du_28_12_2026() {
    assert.deepEqual(planning.joursDe("2026-12-28", 7),
      ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    assert.deepEqual(planning.joursDe("2027-03-28", 2), ["2027-03-28", "2027-03-29"], "changement d'heure");
    const { env, c } = await monde();
    await post(env, { action: "planning", jour: "2027-01-03", creneau: 3, statut: "conge" }, c[A]);
    const r = (await get(env, "/api/carnet?partie=planning&du=2026-12-28&au=2027-01-03", c[B])).d;
    assert.equal(r.cases.length, 1);
    assert.equal(r.statuts.length, 7);
    assert.equal((await get(env, "/api/carnet?partie=planning&du=2026-12-01&au=2027-02-01", c[B])).statut, 400, "31 jours au plus");
  },

  async recopier_semaine() {
    const { db, env, c } = await monde();
    await post(env, { action: "planning", jour: "2026-12-07", creneau: 1, statut: "rdv" }, c[A]);
    await post(env, { action: "planning", jour: "2026-12-08", creneau: 2, statut: "route" }, c[A]);
    await post(env, { action: "planning", jour: "2026-12-15", creneau: 2, statut: "conge" }, c[A]);   // déjà posé
    const r = await post(env, { action: "planning-recopier", du: "2026-12-07", vers: "2026-12-14" }, c[A]);
    assert.equal(r.statut, 200);
    assert.equal(r.d.copiees, 1);
    const l = (await db.prepare("SELECT jour, creneau, statut FROM carnet_planning WHERE membre_id = ?1 AND jour >= '2026-12-14' ORDER BY jour").bind(A).all()).results;
    assert.deepEqual(l, [{ jour: "2026-12-14", creneau: 1, statut: "rdv" }, { jour: "2026-12-15", creneau: 2, statut: "conge" }]);
  },

  async rdv_sans_salon_connu_accepte_salon_libre() {
    const { db, env, c } = await monde();
    const r = await post(env, { action: "rdv-ajout", jour: "2026-12-09", debut: "10:30", fin: "11:00", salon_libre: "Barber X, Mons", objet: "presentation" }, c[A]);
    assert.equal(r.statut, 200);
    const l = await db.prepare("SELECT membre_id, salon_id, salon_libre, debut FROM carnet_rdv WHERE id = ?1").bind(r.d.id).first();
    assert.deepEqual(l, { membre_id: A, salon_id: null, salon_libre: "Barber X, Mons", debut: "10:30" });
    assert.equal((await post(env, { action: "rdv-ajout", jour: "2026-12-09", debut: "10:30", objet: "presentation" }, c[A])).statut, 400, "il faut un salon");
    assert.equal((await post(env, { action: "rdv-ajout", jour: "2026-12-09", debut: "25:00", salon_libre: "X" }, c[A])).statut, 400);
    assert.equal((await post(env, { action: "rdv-archiver", id: r.d.id }, c[B])).statut, 403, "pas le sien");
    assert.equal((await post(env, { action: "rdv-archiver", id: r.d.id }, c[A])).statut, 200);
    const p = (await get(env, "/api/carnet?partie=planning&du=2026-12-07&au=2026-12-13", c[A])).d;
    assert.equal(p.rdv.length, 0, "un rendez-vous archivé n'apparaît plus");
  },

  async resultat_d_un_rdv_compte_comme_passage() {
    const { db, env, c } = await monde();
    const r = await post(env, { action: "rdv-ajout", jour: "2026-12-09", debut: "14:00", salon_id: "sa01", objet: "presentation" }, c[A]);
    assert.equal((await post(env, { action: "rdv-resultat", id: r.d.id, resultat: "cm", note: "a pris 2 cartons" }, c[A])).statut, 200);
    const v = await db.prepare("SELECT statut, note, par FROM carnet_visites WHERE salon = 'sa01'").first();
    assert.deepEqual(v, { statut: "cm", note: "a pris 2 cartons", par: A });
    const j = (await db.prepare("SELECT objet, action FROM carnet_journal WHERE objet_id IN ('sa01', ?1) ORDER BY id").bind(r.d.id).all()).results;
    assert.deepEqual(j.map((x) => x.objet + ":" + x.action), ["rdv:ajout", "rdv:resultat", "salon:visite"]);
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
