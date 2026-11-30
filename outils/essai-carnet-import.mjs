/* ==========================================================================
   ESSAI DU CARNET — la porte d'import de Claude.

       node outils/essai-carnet-import.mjs

   - sans la clé de service, la porte n'existe pas (404) ;
   - un salon existant n'est que COMPLÉTÉ : ce que l'équipe a saisi n'est
     jamais écrasé par un import ;
   - « client » gagne sur « prospect », jamais l'inverse ;
   - une relance d'import ne remplace pas un passage noté sur le terrain ;
   - un identifiant douteux est refusé, un lot trop gros aussi.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet-import.js", "_carnet.js");
const imp = modules["api/carnet-import.js"];
const carnet = modules["_carnet.js"];
const CLE = "k".repeat(32);

async function monde() {
  carnet.oublierTables();
  const db = creerD1();
  await carnet.tables(db);
  await db.batch([
    db.prepare("INSERT INTO carnet_salons (id, nom, tel, statut, contact) VALUES ('sa01','Salon A','0470 00 00 01','prospect','Marc (saisi par l''équipe)')"),
    db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('sa01','vu','passé hier','', 'm1', '2026-11-29T10:00:00Z')"),
  ]);
  return { db, env: { DB: db, CLE_VEILLEUR: CLE } };
}
async function envoyer(env, corps, cle) {
  const h = { "content-type": "application/json" };
  if (cle) h["x-cle-veilleur"] = cle;
  const r = await imp.onRequestPost({ request: new Request("https://nishman.be/api/carnet-import", { method: "POST", headers: h, body: JSON.stringify(corps) }), env });
  return { statut: r.status, d: await r.json() };
}

const essais = {
  async sans_cle_pas_de_porte() {
    const { env } = await monde();
    assert.equal((await envoyer(env, { lot: [{ id: "x1", nouveau: true, champs: { nom: "X" } }] })).statut, 404);
    assert.equal((await envoyer(env, { lot: [{ id: "x1", nouveau: true, champs: { nom: "X" } }] }, "mauvaise")).statut, 404);
    assert.equal((await envoyer({ ...env, CLE_VEILLEUR: "court" }, { lot: [] }, "court")).statut, 404, "clé trop courte = pas de porte");
  },

  async creer_et_completer_sans_ecraser() {
    const { db, env } = await monde();
    const r = await envoyer(env, { lot: [
      { id: "crm001", nouveau: true, champs: { nom: "Nouveau Salon", ville: "Mons", etape: "4 - Échantillon laissé", interet: 7, origine: "crm-2026" },
        journal: { le: "2026-08-13", note: "échantillon Gummy", statut: "4 - Échantillon laissé" }, relance: { date: "2026-09-01", note: "repasser" } },
      { id: "sa01", nouveau: false, champs: { contact: "Autre nom", email: "a@b.be", statut: "client", ca12: 250, dernier_achat: "2026-10-19" },
        relance: { date: "2026-12-01", note: "réassort" } },
      { id: "../x", nouveau: true, champs: { nom: "Mauvais" } },
      { id: "fantome", nouveau: false, champs: { nom: "N'existe pas" } },
    ] }, CLE);
    assert.equal(r.statut, 200);
    assert.deepEqual([r.d.crees, r.d.completes, r.d.refuses], [1, 1, 2]);
    const n = await db.prepare("SELECT nom, etape, interet, origine, statut FROM carnet_salons WHERE id = 'crm001'").first();
    assert.deepEqual(n, { nom: "Nouveau Salon", etape: "4 - Échantillon laissé", interet: 7, origine: "crm-2026", statut: "prospect" });
    const a = await db.prepare("SELECT contact, email, statut, ca12 FROM carnet_salons WHERE id = 'sa01'").first();
    assert.deepEqual(a, { contact: "Marc (saisi par l'équipe)", email: "a@b.be", statut: "client", ca12: 250 });
    const v = await db.prepare("SELECT statut, note FROM carnet_visites WHERE salon = 'sa01'").first();
    assert.deepEqual(v, { statut: "vu", note: "passé hier" }, "le passage du terrain reste");
    const vr = await db.prepare("SELECT relance FROM carnet_visites WHERE salon = 'crm001'").first();
    assert.equal(vr.relance, "2026-09-01");
    const h = await db.prepare("SELECT le, note, par FROM carnet_journal WHERE objet_id = 'crm001' AND action = 'historique'").first();
    assert.deepEqual(h, { le: "2026-08-13", note: "échantillon Gummy", par: "claude" });
  },

  async client_ne_redevient_pas_prospect() {
    const { db, env } = await monde();
    await db.prepare("UPDATE carnet_salons SET statut = 'client' WHERE id = 'sa01'").run();
    await envoyer(env, { lot: [{ id: "sa01", nouveau: false, champs: { statut: "prospect" } }] }, CLE);
    assert.equal((await db.prepare("SELECT statut FROM carnet_salons WHERE id = 'sa01'").first()).statut, "client");
  },

  async completer_un_salon_cree_dans_le_meme_lot() {
    const { db, env } = await monde();
    const r = await envoyer(env, { lot: [
      { id: "c1", nouveau: true, champs: { nom: "Créé", ville: "Mons" } },
      { id: "c1", nouveau: false, champs: { email: "x@y.be" } },
    ] }, CLE);
    assert.deepEqual([r.d.crees, r.d.completes, r.d.refuses], [1, 1, 0]);
    assert.equal((await db.prepare("SELECT email FROM carnet_salons WHERE id = 'c1'").first()).email, "x@y.be");
  },

  async lot_trop_gros() {
    const { env } = await monde();
    const lot = Array.from({ length: 101 }, (_, i) => ({ id: "z" + i, nouveau: true, champs: { nom: "Z" } }));
    assert.equal((await envoyer(env, { lot }, CLE)).statut, 400);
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
