/* ==========================================================================
   ESSAI DU CARNET — l'équipe et les accès.

       node outils/essai-carnet-equipe.mjs

   Ce qu'on vérifie, et pourquoi :

   - LES CODES NE CIRCULENT PLUS. Jusqu'au 30 novembre 2026, l'état du
     carnet renvoyait la liste des membres indexée par leur code : chaque
     membre recevait le code de tous les autres et pouvait écrire en leur
     nom. Toute la traçabilité reposait sur un secret que tout le monde
     avait. Aucune réponse ne doit plus contenir un code, sauf celle qui
     le crée, et une seule fois.
   - COUPER UN ACCÈS LE COUPE VRAIMENT. Une session de 90 jours qui survit
     à la coupure, c'est un ancien employé qui lit encore le fichier.
   - SEULE LA DIRECTION GÈRE L'ÉQUIPE.
   - LA MIGRATION N'OUBLIE PERSONNE : chaque membre existant reçoit un
     identifiant, et les notes signées de son code passent à cet identifiant.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];

/* Une base comme la production avant la refonte (schéma du 14/11). */
async function baseAncienne() {
  carnet.oublierTables();
  const db = creerD1();
  for (const sql of [
    "CREATE TABLE carnet_membres (code TEXT PRIMARY KEY, nom TEXT NOT NULL, secteur TEXT, actif INTEGER NOT NULL DEFAULT 1, cree_le TEXT)",
    "CREATE TABLE carnet_sessions (empreinte TEXT PRIMARY KEY, code TEXT NOT NULL, expire_le TEXT NOT NULL)",
    "CREATE TABLE carnet_catalogue (secteur TEXT PRIMARY KEY, titre TEXT, commercial TEXT, donnees TEXT NOT NULL, maj TEXT)",
    "CREATE TABLE carnet_visites (salon TEXT PRIMARY KEY, statut TEXT, note TEXT, relance TEXT, par TEXT, le TEXT)",
    "CREATE TABLE carnet_journal (id INTEGER PRIMARY KEY AUTOINCREMENT, salon TEXT NOT NULL, statut TEXT, note TEXT, par TEXT, le TEXT)",
    "CREATE TABLE carnet_ajouts (id TEXT PRIMARY KEY, nom TEXT NOT NULL, adresse TEXT, cp TEXT, ville TEXT, tel TEXT, secteur TEXT, par TEXT, le TEXT)",
  ]) await db.prepare(sql).run();
  await db.prepare("INSERT INTO carnet_membres (code, nom, secteur) VALUES ('111111','Direction',''), ('222222','Commercial','S1'), ('333333','Autre','S2')").run();
  await db.prepare("INSERT INTO carnet_journal (salon, statut, note, par, le) VALUES ('s1','vu','a','222222','2026-11-20T10:00:00Z'), ('s2','cm','b','222222','2026-11-21T10:00:00Z')").run();
  await db.prepare("INSERT INTO carnet_visites (salon, statut, note, par, le) VALUES ('s1','vu','a','222222','2026-11-20T10:00:00Z')").run();
  return db;
}

function requete(methode, corps, cookie, chemin = "/api/carnet") {
  const entetes = { "content-type": "application/json" };
  if (cookie) entetes.cookie = cookie;
  return new Request("https://nishman.be" + chemin, {
    method: methode, headers: entetes, body: corps ? JSON.stringify(corps) : undefined,
  });
}
async function post(env, corps, cookie) {
  const r = await api.onRequestPost({ request: requete("POST", corps, cookie), env });
  return { statut: r.status, texte: await r.clone().text(), d: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
async function get(env, chemin, cookie) {
  const r = await api.onRequestGet({ request: requete("GET", null, cookie, chemin), env });
  return { statut: r.status, texte: await r.clone().text(), d: await r.json() };
}
async function connecter(env, code) {
  const r = await post(env, { action: "connexion", code });
  assert.equal(r.statut, 200, "connexion " + code);
  return r.cookie;
}

const essais = {
  async migration_donne_un_id_a_chaque_membre_existant() {
    const env = { DB: await baseAncienne() };
    const c = await connecter(env, "222222");
    await get(env, "/api/carnet?partie=etat", c);
    const m = (await env.DB.prepare("SELECT id, code FROM carnet_membres ORDER BY code").all()).results;
    assert.equal(m.length, 3);
    for (const x of m) assert.match(x.id, /^m[0-9a-f]{12}$/);
    const j = (await env.DB.prepare("SELECT DISTINCT par FROM carnet_journal").all()).results;
    assert.deepEqual(j.map((x) => x.par), [m[1].id], "les notes signées 222222 passent à son identifiant");
    const v = await env.DB.prepare("SELECT par FROM carnet_visites").first();
    assert.equal(v.par, m[1].id);
  },

  async aucune_reponse_ne_contient_de_code() {
    const env = { DB: await baseAncienne() };
    const cd = await connecter(env, "111111");
    await env.DB.prepare("UPDATE carnet_membres SET poste = 'direction' WHERE code = '111111'").run();
    const cc = await connecter(env, "222222");
    const textes = [
      (await get(env, "/api/carnet?partie=etat", cc)).texte,
      (await get(env, "/api/carnet?partie=etat", cd)).texte,
      (await get(env, "/api/carnet?partie=equipe", cd)).texte,
      (await get(env, "/api/carnet?partie=journal", cd)).texte,
    ];
    for (const t of textes) for (const code of ["111111", "222222", "333333"]) {
      assert.ok(!t.includes(code), "le code " + code + " apparaît dans : " + t.slice(0, 200));
    }
  },

  async seule_la_direction_gere_l_equipe() {
    const env = { DB: await baseAncienne() };
    const cc = await connecter(env, "222222");
    for (const action of ["equipe-ajout", "equipe-modif", "equipe-couper", "equipe-reactiver", "equipe-nouveau-code"]) {
      const r = await post(env, { action, nom: "X", id: "m000000000000" }, cc);
      assert.equal(r.statut, 403, action);
    }
    assert.equal((await get(env, "/api/carnet?partie=equipe", cc)).statut, 403);
  },

  async code_unique_a_6_chiffres() {
    const env = { DB: await baseAncienne() };
    await connecter(env, "111111");
    await env.DB.prepare("UPDATE carnet_membres SET poste = 'direction' WHERE code = '111111'").run();
    const cd = await connecter(env, "111111");
    const codes = new Set();
    for (let i = 0; i < 20; i++) {
      const r = await post(env, { action: "equipe-ajout", nom: "Nouveau " + i, poste: "depot" }, cd);
      assert.equal(r.statut, 200, r.texte);
      assert.match(r.d.code, /^\d{6}$/);
      assert.match(r.d.id, /^m[0-9a-f]{12}$/);
      assert.ok(!["111111", "222222", "333333"].includes(r.d.code));
      codes.add(r.d.code);
    }
    assert.equal(codes.size, 20);
    const liste = (await get(env, "/api/carnet?partie=equipe", cd)).d.equipe;
    assert.equal(liste.length, 23);
    const j = await env.DB.prepare("SELECT COUNT(*) n FROM carnet_journal WHERE objet = 'membre' AND action = 'ajout'").first();
    assert.equal(j.n, 20, "chaque ajout est au journal");
  },

  async couper_ferme_les_sessions() {
    const env = { DB: await baseAncienne() };
    await connecter(env, "111111");
    await env.DB.prepare("UPDATE carnet_membres SET poste = 'direction' WHERE code = '111111'").run();
    const cd = await connecter(env, "111111");
    const cc = await connecter(env, "222222");
    assert.equal((await get(env, "/api/carnet?partie=etat", cc)).statut, 200);
    const id = (await env.DB.prepare("SELECT id FROM carnet_membres WHERE code = '222222'").first()).id;
    assert.equal((await post(env, { action: "equipe-couper", id }, cd)).statut, 200);
    assert.equal((await get(env, "/api/carnet?partie=etat", cc)).statut, 401, "session coupée");
    assert.equal((await post(env, { action: "connexion", code: "222222" })).statut, 401, "code refusé");
    assert.equal((await post(env, { action: "equipe-reactiver", id }, cd)).statut, 200);
    const n = await post(env, { action: "equipe-nouveau-code", id }, cd);
    assert.match(n.d.code, /^\d{6}$/);
    assert.equal((await post(env, { action: "connexion", code: "222222" })).statut, 401, "ancien code mort");
    assert.equal((await post(env, { action: "connexion", code: n.d.code })).statut, 200, "nouveau code vivant");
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
