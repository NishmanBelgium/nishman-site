/* ==========================================================================
   ESSAI DU CARNET — régions, salons confiés, avis, Odoo (1er décembre 2026).

       node outils/essai-carnet-regions.mjs

   - un salon tombe dans la bonne région d'après sa zone et son arrondissement ;
   - ajouter un salon le place grâce au code postal et prévient le
     commercial de la région, pas celui qui ajoute ; une région sans
     commercial prévient la direction ;
   - n'importe quel membre peut confier un salon ; celui à qui on le confie
     est prévenu ; « Mes clients » ne montre que les siens ;
   - un commercial ne voit sur la carte que sa région (et ses salons
     confiés), la direction voit tout ;
   - seule la direction gère l'équipe et les régions ;
   - le rapprochement Odoo retrouve un client par téléphone ou par nom et
     code postal, recopie ses chiffres et ajoute ceux qu'il ne trouve pas.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js", "_carnet_regions.js", "_carnet_odoo.js", "_carnet_salons.js");
const salons = modules["_carnet_salons.js"];
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];
const regions = modules["_carnet_regions.js"];
const odoo = modules["_carnet_odoo.js"];

const DIR = "mdddddddddddd", HO = "maaaaaaaaaaaa", CN = "mbbbbbbbbbbbb", NR = "mcccccccccccc";

async function monde() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_membres (code, nom, id, poste, secteur, actif) VALUES " +
      "('900001','Dir',?1,'direction','S1 Hainaut Ouest',1), ('900002','Ho',?2,'commercial','S1 Hainaut Ouest',1), " +
      "('900003','Cn',?3,'commercial','S2 Charleroi & Namur',1), ('900004','Nr',?4,'commercial','S5 Nord & Pas-de-Calais',1)")
      .bind(DIR, HO, CN, NR),
    db.prepare("INSERT INTO carnet_salons (id, nom, statut, lat, lng, zone, bassin, ville, cp, secteur, tel) VALUES " +
      "('s1','Un','client',50.41,4.16,'BE · Hainaut','Thuin','Binche','7130','S2 Charleroi & Namur','+32 64 11 22 33'), " +
      "('s2','Deux Coiffure','prospect',50.45,3.95,'BE · Hainaut','Mons','Mons','7000','S1 Hainaut Ouest',NULL), " +
      "('s3','Trois','prospect',50.36,3.52,'FR · Nord (59)','Valenciennes','Valenciennes','59300','S5 Nord & Pas-de-Calais',NULL)"),
  ]);
  const env = { DB: db };
  const c = {};
  for (const [qui, code] of [[DIR, "900001"], [HO, "900002"], [CN, "900003"], [NR, "900004"]]) {
    c[qui] = (await post(env, { action: "connexion", code })).cookie;
  }
  return { db, env, c };
}
function requete(methode, corps, cookie, chemin = "/api/carnet") {
  const h = { "content-type": "application/json", origin: "https://nishman.be" };
  if (cookie) h.cookie = cookie;
  return new Request("https://nishman.be" + chemin, { method: methode, headers: h, body: corps ? JSON.stringify(corps) : undefined });
}
async function post(env, corps, cookie) {
  const r = await api.onRequestPost({ request: requete("POST", corps, cookie), env });
  return { statut: r.status, d: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
async function get(env, chemin, cookie) {
  const r = await api.onRequestGet({ request: requete("GET", null, cookie, chemin), env, waitUntil: () => {} });
  return { statut: r.status, d: await r.json() };
}

const essais = {
  regions_de_chaque_zone() {
    assert.equal(regions.regionDe("BE · Hainaut", "Mons"), "S1 Hainaut Ouest");
    assert.equal(regions.regionDe("BE · Hainaut", "Charleroi"), "S2 Charleroi & Namur");
    assert.equal(regions.regionDe("BE · Namur", "Dinant"), "S2 Charleroi & Namur");
    assert.equal(regions.regionDe("FR · Pas-de-Calais (62)", "Lens"), "S5 Nord & Pas-de-Calais");
    assert.equal(regions.regionDe("FR · Val-de-Marne (94)", "Créteil"), "S6 Picardie & Île-de-France");
    assert.equal(regions.regionDe("BE · Limbourg", "Hasselt"), "S7 Flandre");
    assert.equal(regions.regionDe("LU · Luxembourg", "Pétange"), "S3 Liège");
    assert.equal(regions.regionDe("FR · Bas-Rhin (67)", "Strasbourg"), null, "hors régions");
    assert.equal(regions.regionDe(null, null), null);
  },

  async recalcul_sql_rejoint_regionDe() {
    const { db } = await monde();
    await db.prepare("UPDATE carnet_salons SET secteur = 'vieux'").run();
    await db.prepare(regions.sqlRecalcul()).run();
    const r = (await db.prepare("SELECT id, secteur FROM carnet_salons ORDER BY id").all()).results;
    assert.deepEqual(r.map((x) => x.secteur), ["S2 Charleroi & Namur", "S1 Hainaut Ouest", "S5 Nord & Pas-de-Calais"]);
  },

  async ajout_place_et_ne_previent_plus_la_region() {
    const { db, env, c } = await monde();
    /* Code postal déjà connu de la base (7000, Mons) : Hainaut Ouest, comme
     * filtre. Depuis le 4/12/2026 la région ne prévient plus personne :
     * ajouté par la direction sans propriétaire, il attend « À attribuer ». */
    const a = await post(env, { action: "ajout", nom: "Barber Neuf", cp: "7000", ville: "Mons", statut: "client" }, c[DIR]);
    assert.equal(a.statut, 200, JSON.stringify(a.d));
    assert.equal(a.d.region, "S1 Hainaut Ouest");
    assert.deepEqual(a.d.prevenus, []);
    const s = await db.prepare("SELECT zone, bassin, lat, statut, secteur, origine FROM carnet_salons WHERE id = ?1").bind(a.d.id).first();
    assert.equal(s.zone, "BE · Hainaut"); assert.equal(s.bassin, "Mons"); assert.ok(s.lat);
    assert.equal(s.statut, "client"); assert.equal(s.origine, "terrain");
    assert.equal((await get(env, "/api/carnet?partie=etat", c[HO])).d.avis, 0);
    assert.equal((await get(env, "/api/carnet?partie=salons&vue=aattribuer", c[DIR])).d.salons.some((x) => x.id === a.d.id), true);
    /* Pris d'emblée par celui qui l'ajoute : personne à prévenir. */
    const b = await post(env, { action: "ajout", nom: "Autre", cp: "7000", moi: true }, c[HO]);
    assert.deepEqual(b.d.prevenus, []);
    const sb = await db.prepare("SELECT suivi_par FROM carnet_salons WHERE id = ?1").bind(b.d.id).first();
    assert.equal(sb.suivi_par, HO, "« c'est mon client » le confie à celui qui ajoute");
  },

  async ajout_code_postal_inconnu_par_la_table() {
    const { db, env, c } = await monde();
    const table = { zones: ["FR · Somme (80)"], bassins: ["Amiens"], cp: { FR80000: [0, 0, 49.89, 2.29] } };
    const r = await db.prepare("SELECT 1").first(); assert.ok(r);
    const salons = modules["_carnet.js"]; assert.ok(salons);
    const env2 = { ...env, ASSETS: { fetch: async () => new Response(JSON.stringify(table)) } };
    const a = await post(env2, { action: "ajout", nom: "Amiénois", cp: "80000" }, c[NR]);
    assert.equal(a.d.region, "S6 Picardie & Île-de-France");
    assert.equal(a.d.zone, "FR · Somme (80)");
    assert.deepEqual(a.d.prevenus, ["Dir"], "région sans commercial : la direction");
  },

  async confier_previent_et_mes_clients() {
    const { db, env, c } = await monde();
    /* Confier (attribuer) est réservé à la direction depuis le 4/12/2026. */
    assert.equal((await post(env, { action: "salon-suivi", id: "s2", membre_id: CN }, c[HO])).statut, 403);
    assert.equal((await post(env, { action: "salon-suivi", id: "s2", membre_id: CN }, c[DIR])).statut, 200);
    const n = (await get(env, "/api/carnet?partie=notifs", c[CN])).d.notifs;
    assert.equal(n.length, 1); assert.equal(n[0].type, "confie"); assert.equal(n[0].salon_nom, "Deux Coiffure");
    const miens = (await get(env, "/api/carnet?partie=salons&vue=miens", c[CN])).d.salons;
    assert.deepEqual(miens.map((x) => x.id), ["s2"]);
    assert.deepEqual((await get(env, "/api/carnet?partie=salons&vue=miens", c[HO])).d.salons, []);
    await post(env, { action: "avis-lus" }, c[CN]);
    assert.equal((await get(env, "/api/carnet?partie=etat", c[CN])).d.avis, 0);
    const j = await db.prepare("SELECT action, par FROM carnet_journal WHERE objet_id = 's2' AND action = 'attribution'").first();
    assert.deepEqual(j, { action: "attribution", par: DIR });
    assert.equal((await post(env, { action: "salon-suivi", id: "s2", membre_id: "minconnu00000" }, c[DIR])).statut, 400);
  },

  async carte_toutes_regions_et_filtre_au_choix() {
    const { env, c } = await monde();
    /* Depuis le 4/12/2026 tout le monde prospecte partout : un commercial
     * voit toute la carte, et filtre une région s'il le veut. */
    const ho = (await get(env, "/api/carnet?partie=carte", c[HO])).d;
    assert.equal(ho.region, null);
    assert.equal(ho.salons.length, 3);
    const hoR = (await get(env, "/api/carnet?partie=carte&region=" + encodeURIComponent("S1 Hainaut Ouest"), c[HO])).d;
    assert.deepEqual(hoR.salons.map((x) => x.i), ["s2"]);
    const dir = (await get(env, "/api/carnet?partie=carte", c[DIR])).d;
    assert.equal(dir.salons.length, 3, "la direction voit tout");
    const dirR = (await get(env, "/api/carnet?partie=carte&region=" + encodeURIComponent("S5 Nord & Pas-de-Calais"), c[DIR])).d;
    assert.deepEqual(dirR.salons.map((x) => x.i), ["s3"]);
    /* Un salon confié hors de la région filtrée reste sur la carte filtrée. */
    await post(env, { action: "salon-suivi", id: "s3", membre_id: HO }, c[DIR]);
    const ho2 = (await get(env, "/api/carnet?partie=carte&region=" + encodeURIComponent("S1 Hainaut Ouest"), c[HO])).d;
    assert.deepEqual(ho2.salons.map((x) => x.i).sort(), ["s2", "s3"]);
  },

  async plusieurs_regions_par_commercial() {
    const { db, env, c } = await monde();
    const r = await post(env, { action: "equipe-modif", id: CN, secteur: ["S2 Charleroi & Namur", "S1 Hainaut Ouest", "S1 Hainaut Ouest"] }, c[DIR]);
    assert.equal(r.statut, 200);
    const m = await db.prepare("SELECT secteur FROM carnet_membres WHERE id = ?1").bind(CN).first();
    assert.equal(m.secteur, "S2 Charleroi & Namur | S1 Hainaut Ouest", "dédoublonné, dans l'ordre");
    /* Les régions d'un membre restent enregistrées (filtre par défaut à
     * venir), mais n'ouvrent ni ne ferment plus rien. */
    const carte = (await get(env, "/api/carnet?partie=carte", c[CN])).d;
    assert.equal(carte.salons.length, 3);
  },

  async visite_rappel_trois_jours_plus_tard() {
    const { db, env, c } = await monde();
    /* Une visite « vu, à suivre » sans date : rappel 3 jours après. */
    await post(env, { action: "visite", salon: "s2", statut: "vu", note: "échantillon laissé" }, c[HO]);
    const v = await db.prepare("SELECT relance FROM carnet_visites WHERE salon = 's2'").first();
    const attendu = salons.dansDeuxJours(new Date().toISOString().slice(0, 10));
    assert.equal(v.relance, attendu);
    assert.notEqual(new Date(attendu + "T12:00:00Z").getUTCDay(), 0, "jamais un dimanche");
    /* Une date choisie l'emporte ; une commande ou un refus n'en pose pas. */
    await post(env, { action: "visite", salon: "s2", statut: "vu", relance: "2027-01-15" }, c[HO]);
    assert.equal((await db.prepare("SELECT relance FROM carnet_visites WHERE salon = 's2'").first()).relance, "2027-01-15");
    await post(env, { action: "visite", salon: "s2", statut: "cm" }, c[HO]);
    assert.equal((await db.prepare("SELECT relance FROM carnet_visites WHERE salon = 's2'").first()).relance, "");
    /* Un appel « va commander » (le bouton Rappelé) ne se relance pas tout seul. */
    await post(env, { action: "visite", salon: "s2", statut: "vu", canal: "appel" }, c[HO]);
    assert.equal((await db.prepare("SELECT relance FROM carnet_visites WHERE salon = 's2'").first()).relance, "");
    assert.equal(salons.dansDeuxJours("2026-12-03"), "2026-12-07", "jeudi + 3 = dimanche → lundi");
  },

  async clients_sans_commande_a_rappeler() {
    const { db, env, c } = await monde();
    const il = (j) => new Date(Date.now() - j * 864e5).toISOString().slice(0, 10);
    await db.batch([
      db.prepare("UPDATE carnet_salons SET statut = 'client', dernier_achat = ?1, suivi_par = ?2 WHERE id = 's1'").bind(il(60), CN),
      db.prepare("UPDATE carnet_salons SET statut = 'client', dernier_achat = ?1 WHERE id = 's2'").bind(il(10)),
      db.prepare("UPDATE carnet_salons SET statut = 'client', dernier_achat = ?1 WHERE id = 's3'").bind(il(90)),
      /* s3 a été appelé il y a 5 jours : on le laisse tranquille. */
      db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('s3','vu','appel','',?1,?2)")
        .bind(NR, new Date(Date.now() - 5 * 864e5).toISOString()),
    ]);
    const liste = (await get(env, "/api/carnet?partie=salons&vue=arappeler", c[CN])).d.salons;
    assert.deepEqual(liste.map((x) => [x.id, x.motif]), [["s1", "dormant"]]);
    const etat = (await get(env, "/api/carnet?partie=etat", c[CN])).d;
    const r = etat.relances.find((x) => x.salon === "s1");
    assert.ok(r, "dans les rappels du jour"); assert.equal(r.par, CN, "chez celui qui le suit");
    assert.match(r.note, /Pas de commande depuis \d+ jours/);
  },

  async client_dormant_sans_proprietaire_attend_la_direction() {
    const { db, env, c } = await monde();
    const il = (j) => new Date(Date.now() - j * 864e5).toISOString().slice(0, 10);
    /* s2 est en S1 mais n'a pas de propriétaire : il n'est à personne. */
    await db.prepare("UPDATE carnet_salons SET statut = 'client', dernier_achat = ?1 WHERE id = 's2'").bind(il(70)).run();
    const etat = (await get(env, "/api/carnet?partie=etat", c[HO])).d;
    const r = etat.relances.find((x) => x.salon === "s2");
    assert.ok(r, "dans les rappels"); assert.equal(r.par, null, "à personne");
    const aa = (await get(env, "/api/carnet?partie=salons&vue=aattribuer", c[DIR])).d.salons.map((x) => x.id);
    assert.ok(aa.includes("s2"), "dans « À attribuer » chez la direction");
    assert.equal((await get(env, "/api/carnet?partie=salons&vue=aattribuer", c[HO])).statut, 403);
  },

  async retirer_n_importe_quel_salon_avec_un_motif_et_le_remettre() {
    const { db, env, c } = await monde();
    /* s1 est un client, s2 un prospect : les deux se retirent, avec un motif. */
    const r1 = await post(env, { action: "retrait", id: "s2", motif: "ferme" }, c[HO]);
    assert.equal(r1.statut, 200, JSON.stringify(r1.d));
    const r2 = await post(env, { action: "retrait", id: "s1", motif: "pas_interesse" }, c[CN]);
    assert.equal(r2.statut, 200, JSON.stringify(r2.d));
    const l = await db.prepare("SELECT archive_motif, archive_par FROM carnet_salons WHERE id = 's2'").first();
    assert.equal(l.archive_motif, "ferme"); assert.equal(l.archive_par, HO);
    const tous = (await get(env, "/api/carnet?partie=salons", c[DIR])).d.salons.map((x) => x.id);
    assert.ok(!tous.includes("s2") && !tous.includes("s1"), "sortis des listes");
    /* Un motif inconnu est refusé. */
    assert.equal((await post(env, { action: "retrait", id: "s3", motif: "nimporte" }, c[NR])).statut, 400);
    /* La direction voit les retirés, avec qui et pourquoi. */
    const ret = (await get(env, "/api/carnet?partie=salons&vue=retires", c[DIR])).d.salons;
    assert.deepEqual(ret.map((x) => [x.id, x.archive_motif, x.archive_par]).sort(),
      [["s1", "pas_interesse", CN], ["s2", "ferme", HO]]);
    /* Un commercial ne voit pas cette vue. */
    assert.equal((await get(env, "/api/carnet?partie=salons&vue=retires", c[HO])).statut, 403);
    /* Celui qui a retiré peut annuler ; un autre commercial non ; la direction oui. */
    assert.equal((await post(env, { action: "salon-remettre", id: "s2" }, c[CN])).statut, 403);
    assert.equal((await post(env, { action: "salon-remettre", id: "s2" }, c[HO])).statut, 200);
    assert.equal((await post(env, { action: "salon-remettre", id: "s1" }, c[DIR])).statut, 200);
    const apres = (await get(env, "/api/carnet?partie=salons", c[DIR])).d.salons.map((x) => x.id);
    assert.ok(apres.includes("s1") && apres.includes("s2"), "remis dans les listes");
  },

  async a_trier_les_contacts_jamais_travailles() {
    const { db, env, c } = await monde();
    await db.batch([
      db.prepare("UPDATE carnet_salons SET origine = 'leads-meta' WHERE id = 's2'"),
      db.prepare("INSERT INTO carnet_salons (id, nom, statut, secteur, origine, tel) VALUES " +
        "('s4','Quatre','prospect','S1 Hainaut Ouest','crm-2026','0470'), " +
        "('s5','Cinq','prospect','S1 Hainaut Ouest','crm-2026','0471'), " +
        "('s6','Six','prospect','S5 Nord & Pas-de-Calais','crm-2026','0472')"),
      /* s5 a déjà été vu sur le terrain : il est travaillé, pas à trier. */
      db.prepare("INSERT INTO carnet_visites (salon, statut, note, par, le) VALUES ('s5','vu','passé', ?1, '2026-11-20T10:00:00Z')").bind(HO),
    ]);
    const ho = (await get(env, "/api/carnet?partie=salons&vue=atrier", c[HO])).d.salons.map((x) => x.id).sort();
    assert.deepEqual(ho, ["s2", "s4", "s6"], "Ho trie les salons libres de toutes les régions, sans ce qui a déjà été travaillé");
    const dir = (await get(env, "/api/carnet?partie=salons&vue=atrier", c[DIR])).d.salons.map((x) => x.id).sort();
    assert.deepEqual(dir, ["s2", "s4", "s6"], "la direction trie tout");
    /* « Garder » le sort de la pile sans le retirer. */
    assert.equal((await post(env, { action: "salon-garder", id: "s4" }, c[HO])).statut, 200);
    const ho2 = (await get(env, "/api/carnet?partie=salons&vue=atrier", c[HO])).d.salons.map((x) => x.id).sort();
    assert.deepEqual(ho2, ["s2", "s6"]);
    const tous = (await get(env, "/api/carnet?partie=salons", c[HO])).d.salons.map((x) => x.id);
    assert.ok(tous.includes("s4"), "gardé reste dans les listes");
  },

  async odoo_ne_ressuscite_pas_un_salon_retire() {
    const odoo = modules["_carnet_odoo.js"];
    const { db, env, c } = await monde();
    await post(env, { action: "retrait", id: "s1", motif: "doublon" }, c[DIR]);
    /* Odoo connaît ce client sous le même téléphone. */
    const appels = [];
    globalThis.fetch = async (url, init) => {
      const corps = JSON.parse(init.body);
      if (corps.params.service === "common") return new Response(JSON.stringify({ jsonrpc: "2.0", result: 2 }));
      const [modele, methode] = [corps.params.args[3], corps.params.args[4]];
      appels.push(modele + "." + methode);
      let res = [];
      if (modele === "sale.order") res = [{ partner_id: [77, "Un"], date_order: "2026-11-01 10:00:00", amount_untaxed: 100, client_order_ref: "S1" }];
      if (modele === "res.partner") res = [{ id: 77, name: "Un", phone: "+32 64 11 22 33", zip: "7130", country_id: [20, "Belgium"] }];
      return new Response(JSON.stringify({ jsonrpc: "2.0", result: res }), { headers: { "content-type": "application/json" } });
    };
    const envO = { ...env, ODOO_URL: "https://x.odoo.com", ODOO_DB: "x", ODOO_USER: "u", ODOO_KEY: "k" };
    const rel = await odoo.relier(envO, db, { chargerTable: async () => null });
    assert.ok(rel && rel.ok, "le rapprochement a tourné : " + JSON.stringify(rel) + " " + appels.join(","));
    const n = await db.prepare("SELECT count(*) n FROM carnet_salons WHERE archive_le IS NULL AND (id = 'o77' OR odoo_id = 77)").first();
    assert.equal(n.n, 0, "ni recréé sous un autre identifiant, ni sorti de l'archive");
  },

  async seule_la_direction_gere_l_equipe() {
    const { env, c } = await monde();
    assert.equal((await post(env, { action: "equipe-modif", id: HO, secteur: "S2 Charleroi & Namur" }, c[HO])).statut, 403);
    assert.equal((await post(env, { action: "equipe-ajout", nom: "X", poste: "commercial" }, c[HO])).statut, 403);
    assert.equal((await post(env, { action: "odoo-relier" }, c[HO])).statut, 403);
    assert.equal((await post(env, { action: "equipe-modif", id: HO, secteur: "S2 Charleroi & Namur", nom: "Ho", poste: "commercial" }, c[DIR])).statut, 200);
  },

  async odoo_relie_et_ajoute() {
    const { db } = await monde();
    const reponses = {
      "sale.order": [
        { id: 1, partner_id: [11, "Un SRL"], date_order: "2026-11-20 10:00:00", amount_untaxed: 300 },
        { id: 2, partner_id: [11, "Un SRL"], date_order: "2026-10-01 10:00:00", amount_untaxed: 200 },
        { id: 3, partner_id: [12, "DEUX COIFFURE, Mme X"], date_order: "2026-11-02 10:00:00", amount_untaxed: 150 },
        { id: 4, partner_id: [13, "Nouveau Client"], date_order: "2026-11-25 10:00:00", amount_untaxed: 99 },
        { id: 5, partner_id: [14, "Particulier"], date_order: "2026-11-26 10:00:00", amount_untaxed: 20, client_order_ref: "WEB-20261126-X" },
      ],
      "res.partner:commercial": [
        { id: 11, commercial_partner_id: [11, "Un SRL"] },
        { id: 12, commercial_partner_id: [20, "Deux Coiffure"] },
        { id: 13, commercial_partner_id: [13, "Nouveau Client"] },
      ],
      "res.partner:fiche": [
        { id: 11, name: "Un SRL", email: false, phone: "0032 64 11 22 33", street: "Rue 1", zip: "7130", city: "Binche", country_id: [20, "Belgique"] },
        { id: 20, name: "Deux Coiffure", email: "deux@x.be", phone: false, street: false, zip: "7000", city: "Mons", country_id: [20, "Belgique"] },
        { id: 13, name: "Nouveau Client", email: "n@x.fr", phone: false, street: "Rue 9", zip: "59300", city: "Valenciennes", country_id: [75, "France"] },
      ],
    };
    const fetchAvant = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const p = JSON.parse(init.body).params;
      if (p.service === "common") return new Response(JSON.stringify({ result: 7 }));
      const [, , , modele, methode, args] = p.args;
      let r;
      if (modele === "sale.order") r = reponses["sale.order"];
      else if (modele === "res.partner") r = args[1].indexOf("commercial_partner_id") >= 0 ? reponses["res.partner:commercial"] : reponses["res.partner:fiche"];
      return new Response(JSON.stringify({ result: r }));
    };
    try {
      const env = { DB: db, ODOO_URL: "https://odoo.test", ODOO_DB: "d", ODOO_USER: "u", ODOO_KEY: "k" };
      const r = await odoo.relier(env, db, {});
      assert.deepEqual([r.clients_odoo, r.relies, r.crees], [3, 2, 1], JSON.stringify(r));
      const un = await db.prepare("SELECT odoo_id, statut, nb_commandes, dernier_achat, ca12, adresse FROM carnet_salons WHERE id = 's1'").first();
      assert.deepEqual(un, { odoo_id: 11, statut: "client", nb_commandes: 2, dernier_achat: "2026-11-20", ca12: 500, adresse: "Rue 1" });
      const deux = await db.prepare("SELECT odoo_id, statut, email FROM carnet_salons WHERE id = 's2'").first();
      assert.deepEqual(deux, { odoo_id: 20, statut: "client", email: "deux@x.be" }, "par nom et code postal, sur la société");
      const neuf = await db.prepare("SELECT nom, secteur, zone, origine FROM carnet_salons WHERE id = 'o13'").first();
      assert.deepEqual(neuf, { nom: "Nouveau Client", secteur: "S5 Nord & Pas-de-Calais", zone: "FR · Nord (59)", origine: "odoo" });
      assert.equal(await odoo.aRelier(db), false, "pas deux fois en douze heures");
      /* Deuxième passage : rien n'est créé deux fois. */
      await db.prepare("UPDATE carnet_version SET valeur = 0 WHERE cle = 'odoo_relie'").run();
      const r2 = await odoo.relier(env, db, {});
      assert.deepEqual([r2.relies, r2.crees], [3, 0]);
    } finally { globalThis.fetch = fetchAvant; }
  },
};

let ko = 0;
for (const [nom, f] of Object.entries(essais)) {
  try { await f(); console.log("ok   " + nom); }
  catch (e) { ko++; console.log("ÉCHEC " + nom + "\n     " + (e.stack || e).toString().split("\n").slice(0, 4).join("\n     ")); }
}
await nettoyer();
console.log(ko ? ko + " échec(s)" : "tout passe");
process.exit(ko ? 1 : 0);
