/* ==========================================================================
   ESSAI DU CARNET — situation et avancement séparés, relances (cahier des
   charges du 4/12/2026, priorité 3 ; décisions de Dilhan du 4/12).

       node outils/essai-carnet-suivi.mjs

   - la situation (prospect, client, ancien client, non intéressé, fermé, à
     vérifier) et l'avancement (7 étapes) sont deux champs ; un client peut
     avoir une relance ;
   - « ancien client » : client sans commande depuis 6 mois, calculé seul ;
   - les anciennes étapes du CRM sont traduites (décision 5) ;
   - une visite avec échantillons / intérêt / showroom proposé fait avancer ;
   - le résultat d'une relance se choisit parmi 6 et part au journal ;
   - seul le propriétaire (ou la direction) agit sur le suivi.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js", "_carnet_suivi.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];
const suivi = modules["_carnet_suivi.js"];

const A = "maaaaaaaaaaaa", B = "mbbbbbbbbbbbb", D = "mdddddddddddd";
const ilYa = (j) => new Date(Date.now() - j * 864e5).toISOString().slice(0, 10);

async function base() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  /* On rejoue la traduction des étapes (palier 10) sur des fiches du palier 9. */
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, secteur, id, poste, actif) VALUES " +
      "('111111','Dir','', ?1, 'direction', 1), ('222222','Alain','', ?2, 'commercial', 1), ('333333','Bruno','', ?3, 'commercial', 1)").bind(D, A, B),
    db.prepare("INSERT INTO carnet_salons (id, nom, statut, etape, dernier_achat, suivi_par, cree_le, maj) VALUES " +
      "('e1','Un','prospect','1 - À contacter',NULL,?1,'2026-11-01','2026-11-01'), " +
      "('e2','Deux','prospect','2 - RDV pris',NULL,?1,'2026-11-01','2026-11-01'), " +
      "('e3','Trois','prospect','3 - Visité',NULL,?1,'2026-11-01','2026-11-01'), " +
      "('e4','Quatre','prospect','4 - Échantillon laissé',NULL,?1,'2026-11-01','2026-11-01'), " +
      "('e5','Cinq','prospect','5 - Intéressé',NULL,?1,'2026-11-01','2026-11-01'), " +
      "('e6','Six','client','6 - 1re commande',?2,?1,'2026-11-01','2026-11-01'), " +
      "('e7','Sept','client','7 - Client récurrent',?3,?1,'2026-11-01','2026-11-01'), " +
      "('e8','Huit','prospect','X - Perdu',NULL,NULL,'2026-11-01','2026-11-01'), " +
      "('e9','Neuf','client','3 - Visité',?2,NULL,'2026-11-01','2026-11-01')").bind(A, ilYa(20), ilYa(250)),
    db.prepare("UPDATE carnet_version SET valeur = 9 WHERE cle = 'schema'"),
  ]);
  carnet.oublierTables();
  await carnet.tables(db);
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
const ligne = (db, id) => db.prepare("SELECT situation, avancement FROM carnet_salons WHERE id = ?1").bind(id).first();
const visite = (db, id) => db.prepare("SELECT statut, relance FROM carnet_visites WHERE salon = ?1").bind(id).first();

const essais = {
  async les_anciennes_etapes_sont_traduites() {
    const db = await base();
    const r = Object.fromEntries((await db.prepare("SELECT id, situation, avancement FROM carnet_salons ORDER BY id").all()).results
      .map((x) => [x.id, [x.situation, x.avancement]]));
    assert.deepEqual(r, {
      e1: [null, "a_prospecter"], e2: [null, "rdv_confirme"], e3: [null, "visite_relance"], e4: [null, "visite_relance"],
      e5: [null, "interesse"], e6: [null, null], e7: [null, null], e8: ["non_interesse", null],
      e9: [null, null], // client : son ancienne étape de prospection est périmée
    });
  },

  async ancien_client_apres_six_mois_sans_commande() {
    const db = await base();
    const s6 = await db.prepare("SELECT * FROM carnet_salons WHERE id = 'e6'").first();
    const s7 = await db.prepare("SELECT * FROM carnet_salons WHERE id = 'e7'").first();
    const s1 = await db.prepare("SELECT * FROM carnet_salons WHERE id = 'e1'").first();
    assert.equal(suivi.situationDe(s6), "client");
    assert.equal(suivi.situationDe(s7), "ancien_client");
    assert.equal(suivi.situationDe(s1), "prospect");
    const env = { DB: db };
    const anciens = (await get(env, "/api/carnet?partie=salons&situation=ancien_client", await connecter(env, "111111"))).d.salons.map((x) => x.id);
    assert.deepEqual(anciens, ["e7"]);
  },

  async filtres_combines_client_avec_relance() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    await post(env, { action: "relance-resultat", salon: "e6", resultat: "pas_reponse" }, ca);
    const l = (await get(env, "/api/carnet?partie=salons&situation=client&avancement=relance_attente", ca)).d.salons.map((x) => x.id);
    assert.deepEqual(l, ["e6"], "un client peut être en relance");
  },

  async visite_avec_echantillons_interet_et_showroom_fait_avancer() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    await post(env, { action: "visite", salon: "e1", statut: "vu", echantillon: true }, ca);
    assert.equal((await ligne(db, "e1")).avancement, "visite_relance");
    await post(env, { action: "visite", salon: "e1", statut: "vu", interesse: true }, ca);
    assert.equal((await ligne(db, "e1")).avancement, "interesse");
    await post(env, { action: "visite", salon: "e1", statut: "vu", showroom: true }, ca);
    assert.equal((await ligne(db, "e1")).avancement, "rdv_a_organiser");
    await post(env, { action: "visite", salon: "e1", statut: "vu" }, ca);
    assert.equal((await ligne(db, "e1")).avancement, "rdv_a_organiser", "une simple visite ne fait pas reculer");
    const f = (await get(env, "/api/carnet?partie=salon&id=e7", ca)).d.salon;
    assert.equal(f.situation_vue, "ancien_client", "la fiche montre la situation calculée");
    await post(env, { action: "visite", salon: "e3", statut: "no" }, ca);
    assert.deepEqual(await ligne(db, "e3"), { situation: "non_interesse", avancement: null });
    await post(env, { action: "visite", salon: "e4", statut: "fe" }, ca);
    assert.equal((await ligne(db, "e4")).situation, "ferme");
    const j = await db.prepare("SELECT apres FROM carnet_journal WHERE objet_id = 'e1' AND action = 'visite' ORDER BY id LIMIT 1").first();
    assert.equal(JSON.parse(j.apres).echantillon, true, "les échantillons sont au journal");
  },

  async les_six_resultats_de_relance() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    const r = async (salon, resultat, extra = {}) => {
      const x = await post(env, { action: "relance-resultat", salon, resultat, ...extra }, ca);
      assert.equal(x.statut, 200, resultat + " " + JSON.stringify(x.d));
      return { ...(await ligne(db, salon)), ...(await visite(db, salon)) };
    };
    const pr = await r("e1", "pas_reponse");
    assert.equal(pr.avancement, "relance_attente"); assert.ok(pr.relance > ilYa(0), "relance reposée");
    assert.equal((await r("e2", "interesse")).avancement, "interesse");
    const ce = await r("e3", "commande_envisagee");
    assert.equal(ce.avancement, "interesse"); assert.ok(ce.relance, "on rappelle pour la commande");
    const rs = await r("e4", "rdv_showroom");
    assert.equal(rs.avancement, "rdv_a_organiser"); assert.equal(rs.relance, "");
    const pi = await r("e5", "pas_interesse");
    assert.deepEqual([pi.situation, pi.avancement, pi.relance], ["non_interesse", null, ""]);
    const nr = await r("e1", "nouvelle_relance", { relance: "2027-01-12" });
    assert.deepEqual([nr.avancement, nr.relance], ["relance_attente", "2027-01-12"]);
    assert.equal((await post(env, { action: "relance-resultat", salon: "e1", resultat: "nimporte" }, ca)).statut, 400);
    const j = await db.prepare("SELECT COUNT(*) n FROM carnet_journal WHERE action = 'relance'").first();
    assert.equal(j.n, 6);
  },

  async seul_le_proprietaire_enregistre_une_relance() {
    const db = await base(); const env = { DB: db };
    assert.equal((await post(env, { action: "relance-resultat", salon: "e1", resultat: "interesse" }, await connecter(env, "333333"))).statut, 403);
    assert.equal((await post(env, { action: "relance-resultat", salon: "e1", resultat: "interesse" }, await connecter(env, "111111"))).statut, 200);
  },

  async le_proprietaire_change_situation_et_avancement() {
    const db = await base(); const env = { DB: db };
    const ca = await connecter(env, "222222");
    assert.equal((await post(env, { action: "salon-modif", id: "e1", situation: "a_verifier", avancement: "a_recontacter" }, ca)).statut, 200);
    assert.deepEqual(await ligne(db, "e1"), { situation: "a_verifier", avancement: "a_recontacter" });
    assert.equal((await post(env, { action: "salon-modif", id: "e1", avancement: "a_recontacter" }, await connecter(env, "333333"))).statut, 200, "valeur inchangée : pas un changement de suivi");
    assert.equal((await post(env, { action: "salon-modif", id: "e1", avancement: "interesse" }, await connecter(env, "333333"))).statut, 403);
    assert.equal((await post(env, { action: "salon-modif", id: "e1", situation: "nimporte" }, ca)).statut, 400);
    assert.equal((await post(env, { action: "salon-modif", id: "e1", situation: "" }, ca)).statut, 200, "retour au calcul automatique");
    assert.equal((await ligne(db, "e1")).situation, null);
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
