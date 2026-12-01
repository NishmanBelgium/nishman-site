/* ==========================================================================
   ESSAI — LE PARCOURS D'ACHAT D'UN COMPTE PRO.

   1er décembre 2026, Dilhan : « les clients ouvrent des paniers grâce à la
   pub, mais les ventes ne se clôturent pas — est-ce que tu arrives à savoir
   ce qui ne clôture pas ? ». Le site ne le savait pas : il comptait des
   gestes par jour, sans savoir QUI s'arrêtait OÙ. Les pages pro (compte,
   commande, devis) ne comptaient même rien.

   Pour un compte connecté — un salon qui s'est inscrit chez nous — le site
   garde désormais où il en est de son achat en cours : panier, paiement
   ouvert, devis, payé, abandonné, ou bloqué (et par quoi).
   ========================================================================== */

import { DatabaseSync } from "node:sqlite";
import { noterParcours, parcoursOuverts } from "../functions/_parcours.js";

let faits = 0, rates = 0;
function verifier(nom, condition, detail) {
  faits++;
  if (condition) { console.log("  ok   " + nom); return; }
  rates++;
  console.log("  ÉCHEC " + nom + (detail ? "\n         " + detail : ""));
}

function baseD1() {
  const sql = new DatabaseSync(":memory:");
  return {
    sql,
    exec(q) { sql.exec(q); return Promise.resolve(); },
    prepare(q) {
      let v = [];
      const api = {
        bind(...x) { v = x.map((y) => (y === undefined ? null : y)); return api; },
        run() { const r = sql.prepare(q).run(...v); return Promise.resolve({ success: true, meta: { changes: Number(r.changes) } }); },
        all() { return Promise.resolve({ results: sql.prepare(q).all(...v) }); },
        first() { return Promise.resolve(sql.prepare(q).get(...v) || null); },
      };
      return api;
    },
  };
}
const lire = (db, id) => db.sql.prepare("SELECT * FROM parcours_pro WHERE compte_id = ?").get(id);

console.log("Un salon remplit son panier puis ouvre le paiement");
{
  const db = baseD1();
  await noterParcours(db, 7, "panier", { lignes: 3, pieces: 36, montant: 120.5, total: 145.81 });
  await noterParcours(db, 7, "panier", { lignes: 4, pieces: 48, montant: 160, total: 193.6 });
  let l = lire(db, 7);
  verifier("le panier garde son dernier état", l.etape === "panier" && l.lignes === 4 && l.total === 193.6, JSON.stringify(l));
  verifier("le premier passage est retenu", !!l.debut && l.vues === 2, JSON.stringify(l));
  await noterParcours(db, 7, "paiement", { total: 193.6 });
  l = lire(db, 7);
  verifier("l'étape avance au paiement, le panier reste", l.etape === "paiement" && l.lignes === 4, JSON.stringify(l));
}

console.log("\nUn blocage dit par quoi");
{
  const db = baseD1();
  await noterParcours(db, 8, "panier", { lignes: 2, total: 50 });
  await noterParcours(db, 8, "bloque", { motif: "ecart" });
  const l = lire(db, 8);
  verifier("étape « bloqué », motif gardé", l.etape === "bloque" && l.motif === "ecart", JSON.stringify(l));
  verifier("le panier reste lisible", l.lignes === 2 && l.total === 50);
}

console.log("\nPayé, puis un nouveau panier repart de zéro");
{
  const db = baseD1();
  await noterParcours(db, 9, "panier", { lignes: 1, total: 20 });
  await noterParcours(db, 9, "paye", {});
  const avant = lire(db, 9).debut;
  await new Promise((r) => setTimeout(r, 5));
  await noterParcours(db, 9, "panier", { lignes: 5, total: 300 });
  const l = lire(db, 9);
  verifier("un achat fini ouvre un nouveau parcours", l.etape === "panier" && l.debut !== avant && l.vues === 1 && !l.motif,
    JSON.stringify(l));
}

console.log("\nL'expiration d'un ANCIEN lien arrive après le paiement du nouveau (R-Factory, 1/12)");
{
  /* Vu en production le 1er décembre : R-Factory ouvre un paiement à 18 h 37,
   * le laisse, en rouvre un à 18 h 48 et paie. Mollie annonce l'expiration
   * du premier à 18 h 54 : le salon passait « abandon » alors qu'il avait payé. */
  const db = baseD1();
  await noterParcours(db, 7, "panier", { lignes: 11, total: 93.53 });
  await noterParcours(db, 7, "paiement", { total: 93.53 });
  await noterParcours(db, 7, "paiement", { total: 93.53 });
  await noterParcours(db, 7, "paye", {});
  await noterParcours(db, 7, "abandon", { motif: "expire" });
  const l = lire(db, 7);
  verifier("un abandon tardif n'efface pas un achat payé", l.etape === "paye", JSON.stringify(l));
  await noterParcours(db, 7, "panier", { lignes: 1, total: 10 });
  verifier("le panier suivant repart quand même", lire(db, 7).etape === "panier");
}

console.log("\nLes paniers ouverts, pour la relance");
{
  const db = baseD1();
  await noterParcours(db, 1, "panier", { lignes: 2, total: 80 });
  await noterParcours(db, 2, "paiement", { total: 150 });
  await noterParcours(db, 3, "paye", {});
  await noterParcours(db, 4, "devis", {});
  await noterParcours(db, 5, "abandon", {});
  const ids = (await parcoursOuverts(db)).map((x) => x.compte_id).sort();
  verifier("panier, paiement et abandon sont ouverts ; payé et devis non", JSON.stringify(ids) === "[1,2,5]", JSON.stringify(ids));
}

console.log("\nUn visiteur sans compte, ou une étape inconnue : rien");
{
  const db = baseD1();
  await parcoursOuverts(db);
  await noterParcours(db, null, "panier", { lignes: 1 });
  await noterParcours(db, 3, "nimporte", {});
  const n = db.sql.prepare("SELECT count(*) n FROM parcours_pro").get();
  verifier("rien n'est écrit", n.n === 0, JSON.stringify(n));
}

console.log("\n" + (rates ? rates + " vérification(s) en échec sur " + faits + "." : "tout passe (" + faits + ")"));
process.exit(rates ? 1 : 0);
