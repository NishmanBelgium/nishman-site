/* ==========================================================================
   ESSAI — LA REMISE TOMBE AU CENTIME SUR ODOO.

   Les attendus ci-dessous ne sont pas calculés : ils ont été LUS dans Odoo
   le 1er décembre 2026 vers 15 h 40, sur des devis d'essai créés puis
   effacés (client Tiger barber, position « OSS B2C France », remise 15 %).

   Ce qu'ils montrent : la société est en « round_globally ». Odoo affiche
   chaque ligne arrondie (1 × 3,50 à −15 % = 2,98), mais le total hors
   taxes est l'arrondi de la SOMME EXACTE des lignes (2,975 + 8,925 =
   11,90), pas la somme des lignes arrondies (11,91). Le site arrondissait
   ligne par ligne depuis le 1/12 à 13 h 52 : un centime d'écart, et
   payer.js refusait la commande. Tiger barber, 14 h 27.
   ========================================================================== */

import { calculer } from "../functions/_calcul.js";

let faits = 0, rates = 0;
function verifier(nom, condition, detail) {
  faits++;
  if (condition) { console.log("  ok   " + nom); return; }
  rates++;
  console.log("  ÉCHEC " + nom + (detail ? "\n         " + detail : ""));
}

const DECEMBRE = new Date("2026-12-10T12:00:00Z");

function panier(items) {
  const produits = [], prix = {}, selection = {};
  items.forEach(([q, pu], i) => {
    const ean = String(8680000000000 + i);
    produits.push({ ean, name: "P" + i, box_qty: 0 });
    prix[ean] = pu;
    selection[ean] = { u: q };
  });
  return { produits, prix, selection };
}

function calc(items, pays, tvaValide) {
  return calculer({ ...panier(items), pays, tvaValide, mode: "retrait", promo: "FIRST10",
                    dejaCommande: false, maintenant: DECEMBRE });
}

console.log("Relevé dans Odoo : deux lignes à demi-centime");
{
  const r = calc([[1, 3.5], [1, 10.5]], "FR", false);
  verifier("hors taxes 11,90 comme Odoo (et non 11,91)", r.marchandise === 11.9, r.marchandise);
  verifier("TVA 20 % : 2,38", r.tva === 2.38, r.tva);
  verifier("total 14,28", r.total === 14.28, r.total);
}

console.log("\nRelevé dans Odoo : douze lignes, France 20 % et Belgique 21 %");
{
  const items = [[1, 3.5], [1, 10.5], [3, 3.5], [5, 3.5], [1, 2.9], [7, 4.75], [1, 12.9],
                 [1, 6.9], [1, 8.4], [3, 10.5], [1, 1.5], [1, 5.5]];
  const fr = calc(items, "FR", false);
  verifier("hors taxes 123,12", fr.marchandise === 123.12, fr.marchandise);
  verifier("TVA France 24,62", fr.tva === 24.62, fr.tva);
  verifier("total France 147,74", fr.total === 147.74, fr.total);
  const be = calc(items, "BE", false);
  verifier("TVA Belgique 25,86", be.tva === 25.86, be.tva);
  verifier("total Belgique 148,98", be.total === 148.98, be.total);
}

console.log("\nRelevé dans Odoo : paniers sans demi-centime");
{
  const r = calc([[12, 3.5], [6, 10.5], [24, 2.9]], "FR", false);
  verifier("148,41 / 29,68 / 178,09", r.marchandise === 148.41 && r.tva === 29.68 && r.total === 178.09,
    [r.marchandise, r.tva, r.total].join(" / "));
  const s = calc([[6, 6.9], [12, 4.75], [3, 12.9]], "FR", false);
  verifier("116,54 / 23,31 / 139,85", s.marchandise === 116.54 && s.tva === 23.31 && s.total === 139.85,
    [s.marchandise, s.tva, s.total].join(" / "));
}

console.log("\nLa remise affichée reste la différence avec le prix plein");
{
  const r = calc([[1, 3.5], [1, 10.5]], "FR", false);
  verifier("remise 2,10 sur 14,00", r.remise === 2.1 && r.sous_total === 14, r.remise + " / " + r.sous_total);
}

console.log("\n" + (rates ? rates + " vérification(s) en échec sur " + faits + "." : "tout passe (" + faits + ")"));
process.exit(rates ? 1 : 0);
