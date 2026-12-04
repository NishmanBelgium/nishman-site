/* ==========================================================================
   ESSAI DU CARNET — la table unique des salons.

       node outils/essai-carnet-salons.mjs

   Jusqu'ici un salon vivait à deux endroits : figé dans le JSON d'un
   secteur, ou dans la table des ajouts du terrain. La refonte les réunit
   dans une seule table, que Claude enrichira ensuite. On vérifie :

   - le compte exact : chaque arrêt des secteurs et chaque ajout devient
     une ligne, ni plus (un salon présent dans deux journées n'est copié
     qu'une fois) ni moins ;
   - la migration peut tourner deux fois sans rien doubler ;
   - une note écrite hors ligne avec l'ancienne page, dans l'ancien format,
     est encore acceptée au retour du réseau ;
   - « retirer » un salon le range, ne l'efface pas.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];

const JOURS_S1 = [
  { t: ["Binche"], km: 4, s: [
    { i: "sa01", n: "Salon A", a: "Rue 1", cp: "7130", v: "Binche", t: "+32 1", av: 10 },
    { i: "sa02", n: "Salon B", a: "Rue 2", cp: "7130", v: "Binche", t: "", c: 1, ca: 366 },
  ] },
  { t: ["La Louvière"], km: 11, s: [
    { i: "sa03", n: "Salon C", a: "Rue 3", cp: "7100", v: "La Louvière", t: "", c: 1, r: 1, ca: 131 },
    { i: "sa01", n: "Salon A", a: "Rue 1", cp: "7130", v: "Binche", t: "+32 1", av: 10 },   // déjà vu
  ] },
];
const JOURS_S2 = [{ t: ["Charleroi"], km: 30, s: [{ i: "sb01", n: "Salon D", a: "Rue 4", cp: "6000", v: "Charleroi", t: "" }] }];

async function base() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, secteur, id, poste) VALUES ('123456','A','S1','maaaaaaaaaaaa','commercial')"),
    db.prepare("INSERT INTO carnet_catalogue (secteur, titre, commercial, donnees, maj) VALUES ('S1','S1','A',?1,'2026-11-14T17:35:26Z')").bind(JSON.stringify(JOURS_S1)),
    db.prepare("INSERT INTO carnet_catalogue (secteur, titre, commercial, donnees, maj) VALUES ('S2','S2','B',?1,'2026-11-14T17:35:27Z')").bind(JSON.stringify(JOURS_S2)),
    db.prepare("INSERT INTO carnet_ajouts (id, nom, adresse, cp, ville, tel, secteur, par, le) VALUES ('akz1','Ajout 1','Rue 9','7000','Mons','0470','S1','maaaaaaaaaaaa','2026-11-20T09:00:00Z')"),
  ]);
  /* La table des salons arrive au palier 3 : on la rejoue sur ces données. */
  await db.prepare("UPDATE carnet_version SET valeur = 2 WHERE cle = 'schema'").run();
  carnet.oublierTables();
  await carnet.tables(db);
  return db;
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
  async compte_exact() {
    const db = await base();
    const r = (await db.prepare("SELECT id, statut, secteur, ca12, cree_par FROM carnet_salons ORDER BY id").all()).results;
    assert.deepEqual(r.map((x) => x.id), ["akz1", "sa01", "sa02", "sa03", "sb01"]);
    const parId = Object.fromEntries(r.map((x) => [x.id, x]));
    assert.equal(parId.sa02.statut, "client");
    assert.equal(parId.sa01.statut, "prospect");
    assert.equal(parId.sa02.ca12, 366);
    assert.equal(parId.sb01.secteur, "S2");
    assert.equal(parId.akz1.cree_par, "maaaaaaaaaaaa");
  },

  async migration_idempotente() {
    const db = await base();
    await db.prepare("UPDATE carnet_version SET valeur = 2 WHERE cle = 'schema'").run();
    carnet.oublierTables();
    await carnet.tables(db);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM carnet_salons").first()).n, 5);
  },

  async ancien_format_visite_accepte() {
    const db = await base(); const env = { DB: db };
    const c = (await post(env, { action: "connexion", code: "123456" })).cookie;
    const r = await post(env, { action: "visite", salon: "sa03", statut: "rl", note: "repasser", relance: "2026-12-08" }, c);
    assert.equal(r.statut, 200);
    const v = await db.prepare("SELECT statut, par FROM carnet_visites WHERE salon = 'sa03'").first();
    assert.deepEqual(v, { statut: "rl", par: "maaaaaaaaaaaa" });
    const j = await db.prepare("SELECT objet, objet_id, action FROM carnet_journal WHERE salon = 'sa03' AND action = 'visite'").first();
    assert.deepEqual(j, { objet: "salon", objet_id: "sa03", action: "visite" });
    const a = await post(env, { action: "ajout", nom: "Nouveau", adresse: "Rue 5", cp: "7000", ville: "Mons", tel: "", secteur: "S1" }, c);
    assert.equal(a.statut, 200);
    const s = await db.prepare("SELECT nom, statut, cree_par FROM carnet_salons WHERE id = ?1").bind(a.d.id).first();
    assert.deepEqual(s, { nom: "Nouveau", statut: "prospect", cree_par: "maaaaaaaaaaaa" });
    const etat = (await get(env, "/api/carnet?partie=etat", c)).d;
    assert.ok(etat.ajouts.some((x) => x.id === a.d.id), "l'ancienne page voit encore ses ajouts");
    assert.deepEqual(etat.relances, [], "relance du 08/12/2026 pas encore due");
    await post(env, { action: "visite", salon: "sa01", statut: "rl", note: "x", relance: "2026-01-02" }, c);
    const e2 = (await get(env, "/api/carnet?partie=etat", c)).d;
    assert.deepEqual(e2.relances.map((x) => [x.salon, x.nom]), [["sa01", "Salon A"]], "relance due, avec le nom");
  },

  async retrait_archive_sans_effacer() {
    const db = await base(); const env = { DB: db };
    const c = (await post(env, { action: "connexion", code: "123456" })).cookie;
    assert.equal((await post(env, { action: "retrait", id: "akz1" }, c)).statut, 200);
    const s = await db.prepare("SELECT nom, archive_le FROM carnet_salons WHERE id = 'akz1'").first();
    assert.equal(s.nom, "Ajout 1");
    assert.ok(s.archive_le, "rangé, pas effacé");
    const etat = (await get(env, "/api/carnet?partie=etat", c)).d;
    assert.ok(!etat.ajouts.some((x) => x.id === "akz1"), "plus dans la liste");
    const j = await db.prepare("SELECT action FROM carnet_journal WHERE objet_id = 'akz1'").first();
    assert.equal(j.action, "archiver");
  },

  async recherche_de_salons() {
    const db = await base(); const env = { DB: db };
    const c = (await post(env, { action: "connexion", code: "123456" })).cookie;
    const r = (await get(env, "/api/carnet?partie=salons&q=binche", c)).d;
    assert.deepEqual(r.salons.map((x) => x.id).sort(), ["sa01", "sa02"]);
    const cl = (await get(env, "/api/carnet?partie=salons&statut=client", c)).d;
    assert.deepEqual(cl.salons.map((x) => x.id).sort(), ["sa02", "sa03"]);
    const f = (await get(env, "/api/carnet?partie=salon&id=sa03", c)).d;
    assert.equal(f.salon.nom, "Salon C");
    assert.ok(Array.isArray(f.historique));
  },

  async fiche_commerciale_et_filtres_de_rappel() {
    const db = await base(); const env = { DB: db };
    const c = (await post(env, { action: "connexion", code: "123456" })).cookie;
    /* Palier 5 : le suivi commercial des anciens CRM vit sur la fiche. */
    await db.prepare("UPDATE carnet_salons SET etape = '5 - Intéressé', interet = 8, contact = 'Paul', origine = 'crm-2026' WHERE id = 'sa01'").run();
    await db.prepare("UPDATE carnet_salons SET origine = 'leads-meta', etape = '1 - À contacter' WHERE id = 'sb01'").run();
    await db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('sa02','rl','x','2026-01-05','claude','2026-01-01T00:00:00Z')").run();
    const ids = async (vue) => (await get(env, "/api/carnet?partie=salons&vue=" + vue, c)).d.salons.map((x) => x.id).sort();
    assert.deepEqual(await ids("interesses"), ["sa01"]);
    assert.deepEqual(await ids("leads"), ["sb01"]);
    assert.deepEqual(await ids("arappeler"), ["sa02"]);
    const r = await post(env, { action: "salon-modif", id: "sa01", etape: "6 - 1re commande", interet: 10, tel: "0470 11 22 33", email: "a@b.be", contact: "Paul D.", notes: "commande au salon" }, c);
    assert.equal(r.statut, 200);
    const s = await db.prepare("SELECT etape, interet, tel, email, contact, notes, statut FROM carnet_salons WHERE id = 'sa01'").first();
    assert.deepEqual(s, { etape: "6 - 1re commande", interet: 10, tel: "0470 11 22 33", email: "a@b.be", contact: "Paul D.", notes: "commande au salon", statut: "client" });
    assert.equal((await post(env, { action: "salon-modif", id: "sa01", etape: "n'importe quoi" }, c)).statut, 400);
    assert.equal((await post(env, { action: "salon-modif", id: "sa01", interet: 14 }, c)).statut, 400);
    const j = await db.prepare("SELECT action, avant, apres FROM carnet_journal WHERE objet_id = 'sa01' AND action = 'modif'").first();
    assert.equal(JSON.parse(j.avant).etape, "5 - Intéressé");
    assert.equal(JSON.parse(j.apres).etape, "6 - 1re commande");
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
