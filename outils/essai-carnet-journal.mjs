/* ==========================================================================
   ESSAI DU CARNET — le journal.

       node outils/essai-carnet-journal.mjs

   Le journal est la mémoire de « qui a fait quoi ». Une migration qui en
   perdrait une ligne effacerait une visite que personne ne pourra refaire.
   On vérifie que les 108 lignes de la production (le 30/11/2026) passent
   toutes, que la signature devient un identifiant, et que les filtres et
   la limite tiennent.
   ========================================================================== */

import assert from "node:assert/strict";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const { modules, nettoyer } = await chargerFonctions("api/carnet.js", "_carnet.js", "_carnet_journal.js");
const api = modules["api/carnet.js"];
const carnet = modules["_carnet.js"];
const journal = modules["_carnet_journal.js"];

async function baseAvec108() {
  carnet.oublierTables();
  const db = creerD1();
  for (const sql of [
    "CREATE TABLE carnet_membres (code TEXT PRIMARY KEY, nom TEXT NOT NULL, secteur TEXT, actif INTEGER NOT NULL DEFAULT 1, cree_le TEXT)",
    "CREATE TABLE carnet_journal (id INTEGER PRIMARY KEY AUTOINCREMENT, salon TEXT NOT NULL, statut TEXT, note TEXT, par TEXT, le TEXT)",
  ]) await db.prepare(sql).run();
  await db.prepare("INSERT INTO carnet_membres (code, nom) VALUES ('100001','A'), ('100002','B')").run();
  const lignes = [];
  for (let i = 0; i < 108; i++) {
    lignes.push(db.prepare("INSERT INTO carnet_journal (salon, statut, note, par, le) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind("s" + (i % 40), "vu", "note " + i, i < 106 ? "100002" : "100001",
            new Date(Date.UTC(2026, 10, 14) + i * 3600e3).toISOString()));
  }
  await db.batch(lignes);
  await carnet.tables(db);
  return db;
}

const essais = {
  async les_108_lignes_survivent() {
    const db = await baseAvec108();
    const n = await db.prepare("SELECT COUNT(*) n FROM carnet_journal").first();
    assert.equal(n.n, 108);
    const s = await db.prepare("SELECT COUNT(*) n FROM carnet_journal WHERE objet = 'salon' AND action = 'visite' AND objet_id = salon").first();
    assert.equal(s.n, 108);
    const notes = await db.prepare("SELECT COUNT(DISTINCT note) n FROM carnet_journal").first();
    assert.equal(notes.n, 108, "aucune note écrasée");
  },

  async par_devient_un_id() {
    const db = await baseAvec108();
    const ids = Object.fromEntries((await db.prepare("SELECT code, id FROM carnet_membres").all()).results.map((m) => [m.code, m.id]));
    const r = (await db.prepare("SELECT par, COUNT(*) n FROM carnet_journal GROUP BY par ORDER BY n DESC").all()).results;
    assert.deepEqual(r, [{ par: ids["100002"], n: 106 }, { par: ids["100001"], n: 2 }]);
  },

  async migration_ne_tourne_qu_une_fois() {
    const db = await baseAvec108();
    carnet.oublierTables();
    await carnet.tables(db);
    const r = (await db.prepare("SELECT COUNT(*) n FROM carnet_journal").first()).n;
    assert.equal(r, 108);
    const v = await db.prepare("SELECT valeur FROM carnet_version WHERE cle = 'schema'").first();
    assert.ok(Number(v.valeur) >= 2);
  },

  async filtre_par_membre() {
    const db = await baseAvec108();
    const idA = (await db.prepare("SELECT id FROM carnet_membres WHERE code = '100001'").first()).id;
    const l = await journal.lire(db, { membre: idA, limite: 500 });
    assert.equal(l.length, 2);
    assert.ok(l.every((x) => x.par === idA));
    assert.ok(l[0].le > l[1].le, "du plus récent au plus ancien");
  },

  async limite_respectee() {
    const db = await baseAvec108();
    assert.equal((await journal.lire(db, {})).length, 100, "100 par défaut");
    assert.equal((await journal.lire(db, { limite: 5000 })).length, 108, "plafond 500, ici 108");
    assert.equal((await journal.lire(db, { limite: -3 })).length, 1);
  },

  async les_gestes_d_acces_sont_reserves() {
    const db = await baseAvec108();
    await db.batch([journal.noter(db, "mx", "membre", "my", "couper", { actif: true }, { actif: false })]);
    assert.equal((await journal.lire(db, { objet: "membre" })).length, 0, "invisible sans la direction");
    const d = await journal.lire(db, { objet: "membre", voirAcces: true });
    assert.equal(d.length, 1);
    assert.deepEqual(d[0].avant, { actif: true });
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
