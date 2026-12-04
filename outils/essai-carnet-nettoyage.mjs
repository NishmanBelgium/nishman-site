/* ==========================================================================
   ESSAI DU CARNET — le nettoyage (cahier des charges du 4/12/2026, priorité 1).

       node outils/essai-carnet-nettoyage.mjs

   - les doublons probables sont PROPOSÉS (même téléphone, même numéro
     d'entreprise, même nom dans la même ville, même adresse), jamais fusionnés
     d'office ; une paire écartée (« pas un doublon ») ne revient pas ;
   - fusionner garde une fiche, range l'autre (motif doublon) et lui rattache
     tout : passage, rendez-vous, historique lisible depuis la fiche gardée,
     champs vides complétés, propriétaire repris si la fiche gardée est libre ;
     jamais deux clients Odoo différents ;
   - la sélection multiple (direction) : attribuer, retirer, exclure ;
   - un salon exclu de la prospection sort de la carte et de « À trier » ;
   - tout cela est réservé à la direction.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];

const A = "maaaaaaaaaaaa", D = "mdddddddddddd";

async function base() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, secteur, id, poste, actif) VALUES " +
      "('111111','Dir','', ?1, 'direction', 1), ('222222','Alain','', ?2, 'commercial', 1)").bind(D, A),
    db.prepare("INSERT INTO carnet_salons (id, nom, adresse, cp, ville, tel, email, statut, lat, lng, odoo_id, bce, origine, suivi_par, cree_le, maj) VALUES " +
      /* même téléphone, écrit autrement */
      "('t1', 'Barber One', 'Rue A 1', '7000', 'Mons', '+32 470 11 22 33', NULL, 'client', 50.4, 3.9, 12, NULL, 'odoo', NULL, '2026-11-01', '2026-11-01'), " +
      "('t2', 'Barber 1', NULL, '7000', 'Mons', '0470/11.22.33', 'b1@ex.be', 'prospect', 50.4, 3.9, NULL, NULL, 'crm-2026', ?1, '2026-11-02', '2026-11-02'), " +
      /* même nom, même ville */
      "('n1', 'Le Salon', 'Rue B 2', '6000', 'Charleroi', NULL, NULL, 'prospect', 50.4, 4.4, NULL, NULL, NULL, NULL, '2026-11-01', '2026-11-01'), " +
      "('n2', 'le salon ', NULL, '6000', 'charleroi', NULL, NULL, 'prospect', 50.4, 4.4, NULL, NULL, 'leads-meta', NULL, '2026-11-02', '2026-11-02'), " +
      /* deux clients Odoo différents, même nom : à ne jamais fusionner */
      "('o1', 'Coiff', NULL, '4000', 'Liège', NULL, NULL, 'client', 50.6, 5.5, 41, NULL, 'odoo', NULL, '2026-11-01', '2026-11-01'), " +
      "('o2', 'Coiff', NULL, '4000', 'Liège', NULL, NULL, 'client', 50.6, 5.5, 42, NULL, 'odoo', NULL, '2026-11-01', '2026-11-01'), " +
      /* seul */
      "('x1', 'Unique', NULL, '1000', 'Bruxelles', '0499', NULL, 'prospect', 50.8, 4.3, NULL, NULL, 'crm-2026', NULL, '2026-11-01', '2026-11-01')").bind(A),
    db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('t2', 'rl', 'rappeler mardi', '2026-12-08', ?1, '2026-12-01T10:00:00Z')").bind(A),
    db.prepare("INSERT INTO carnet_journal (salon, statut, note, par, le, objet, objet_id, action) VALUES ('t2', 'rl', 'rappeler mardi', ?1, '2026-12-01T10:00:00Z', 'salon', 't2', 'visite')").bind(A),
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
const paires = (d) => d.doublons.map((p) => [p.a.id, p.b.id].sort().join("+")).sort();

const essais = {
  async les_doublons_sont_proposes_avec_leur_raison() {
    const db = await base(); const env = { DB: db };
    const r = await get(env, "/api/carnet?partie=doublons", await connecter(env, "111111"));
    assert.equal(r.statut, 200);
    assert.deepEqual(paires(r.d), ["n1+n2", "o1+o2", "t1+t2"]);
    const t = r.d.doublons.find((p) => [p.a.id, p.b.id].includes("t1"));
    assert.match(t.raison, /téléphone/);
    const o = r.d.doublons.find((p) => [p.a.id, p.b.id].includes("o1"));
    assert.equal(o.fusionnable, false, "deux clients Odoo différents");
    assert.equal((await get(env, "/api/carnet?partie=doublons", await connecter(env, "222222"))).statut, 403);
  },

  async une_paire_ecartee_ne_revient_pas() {
    const db = await base(); const env = { DB: db };
    const cd = await connecter(env, "111111");
    assert.equal((await post(env, { action: "pas-doublon", a: "o2", b: "o1" }, cd)).statut, 200);
    assert.deepEqual(paires((await get(env, "/api/carnet?partie=doublons", cd)).d), ["n1+n2", "t1+t2"]);
  },

  async fusionner_rattache_tout_a_la_fiche_gardee() {
    const db = await base(); const env = { DB: db };
    const cd = await connecter(env, "111111");
    const r = await post(env, { action: "salon-fusion", garder: "t1", retirer: "t2" }, cd);
    assert.equal(r.statut, 200, JSON.stringify(r.d));
    const t2 = await db.prepare("SELECT archive_le, archive_motif, fusionne_dans FROM carnet_salons WHERE id = 't2'").first();
    assert.ok(t2.archive_le); assert.equal(t2.archive_motif, "doublon"); assert.equal(t2.fusionne_dans, "t1");
    const t1 = await db.prepare("SELECT email, suivi_par, odoo_id, adresse FROM carnet_salons WHERE id = 't1'").first();
    assert.deepEqual(t1, { email: "b1@ex.be", suivi_par: A, odoo_id: 12, adresse: "Rue A 1" }, "champs vides complétés, rien d'écrasé, propriétaire repris");
    const v = await db.prepare("SELECT note, relance FROM carnet_visites WHERE salon = 't1'").first();
    assert.deepEqual(v, { note: "rappeler mardi", relance: "2026-12-08" }, "le passage suit");
    const f = (await get(env, "/api/carnet?partie=salon&id=t1", cd)).d;
    assert.ok(f.historique.some((h) => h.note === "rappeler mardi"), "l'historique de la fiche rangée se lit depuis la gardée");
    assert.ok(f.historique.some((h) => h.action === "fusion"), "la fusion est au journal");
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM carnet_salons").first().then((x) => x.n), 7, "rien n'est effacé");
  },

  async jamais_deux_clients_odoo_differents() {
    const db = await base(); const env = { DB: db };
    const r = await post(env, { action: "salon-fusion", garder: "o1", retirer: "o2" }, await connecter(env, "111111"));
    assert.equal(r.statut, 409);
    assert.equal((await db.prepare("SELECT archive_le FROM carnet_salons WHERE id = 'o2'").first()).archive_le, null);
  },

  async la_fusion_est_reservee_a_la_direction() {
    const db = await base(); const env = { DB: db };
    assert.equal((await post(env, { action: "salon-fusion", garder: "n1", retirer: "n2" }, await connecter(env, "222222"))).statut, 403);
  },

  async selection_multiple_attribuer_retirer_exclure() {
    const db = await base(); const env = { DB: db };
    const cd = await connecter(env, "111111");
    const r1 = await post(env, { action: "salons-lot", ids: ["n1", "n2", "x1"], op: "attribuer", membre_id: A }, cd);
    assert.equal(r1.statut, 200, JSON.stringify(r1.d)); assert.equal(r1.d.faits, 3);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM carnet_salons WHERE suivi_par = ?1").bind(A).first()).n, 4);
    const r2 = await post(env, { action: "salons-lot", ids: ["n2"], op: "retirer", motif: "ferme" }, cd);
    assert.equal(r2.d.faits, 1);
    assert.equal((await db.prepare("SELECT archive_motif FROM carnet_salons WHERE id = 'n2'").first()).archive_motif, "ferme");
    const r3 = await post(env, { action: "salons-lot", ids: ["x1"], op: "exclure" }, cd);
    assert.equal(r3.d.faits, 1);
    assert.equal((await post(env, { action: "salons-lot", ids: ["x1"], op: "exclure" }, await connecter(env, "222222"))).statut, 403);
  },

  async un_salon_exclu_sort_de_la_carte_et_du_tri() {
    const db = await base(); const env = { DB: db };
    const cd = await connecter(env, "111111");
    await post(env, { action: "salons-lot", ids: ["x1"], op: "exclure" }, cd);
    const carte = (await get(env, "/api/carnet?partie=carte", cd)).d.salons.map((s) => s.i);
    assert.ok(!carte.includes("x1"));
    const tri = (await get(env, "/api/carnet?partie=salons&vue=atrier", cd)).d.salons.map((s) => s.id);
    assert.ok(!tri.includes("x1"));
    const tous = (await get(env, "/api/carnet?partie=salons&q=unique", cd)).d.salons.map((s) => s.id);
    assert.ok(tous.includes("x1"), "on le retrouve toujours en cherchant");
    await post(env, { action: "salons-lot", ids: ["x1"], op: "inclure" }, cd);
    assert.ok((await get(env, "/api/carnet?partie=carte", cd)).d.salons.some((s) => s.i === "x1"));
  },

  async filtres_a_completer() {
    const db = await base(); const env = { DB: db };
    const cd = await connecter(env, "111111");
    const sansTel = (await get(env, "/api/carnet?partie=salons&manque=tel", cd)).d.salons.map((s) => s.id).sort();
    assert.deepEqual(sansTel, ["n1", "n2", "o1", "o2"]);
    const libres = (await get(env, "/api/carnet?partie=salons&manque=proprietaire", cd)).d.salons.map((s) => s.id);
    assert.ok(!libres.includes("t2"));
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
