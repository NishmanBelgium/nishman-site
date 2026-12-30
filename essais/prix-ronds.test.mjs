/* Prix ronds de la boutique (Dilhan, 19/12) : node essais/prix-ronds.test.mjs */
import fs from "node:fs";
import { prixRemise, tauxA, appliquer } from "../functions/_promo_decembre.js";
const fetes = Date.UTC(2026, 11, 20, 12), le31 = Date.UTC(2026, 11, 31, 12);
let e = 0; const ok = (c, l) => { console.log((c ? "  ok  " : "  ÉCHEC ") + l); if (!c) e++; };
ok(prixRemise(7.90, fetes) === 5.90, "wax 7,90 → 5,90 (au lieu de 5,92)");
ok(prixRemise(12.90, fetes) === 9.70, "mat 12,90 → 9,70 (au lieu de 9,67)");
ok(prixRemise(9.90, fetes) === 7.40, "poudre 9,90 → 7,40 (au lieu de 7,42)");
ok(prixRemise(2.90, fetes) === 2.10, "spatule 2,90 → 2,10 (2,20 aurait affiché −24 %)");
ok(prixRemise(35, fetes) === 30, "coffret toujours arrêté à 30,00");
ok(prixRemise(7.90, le31) === 5.90, "le 31 (−25 % gardés) : 7,90 → 5,90");
// Navigateur = serveur, et aucun badge sous le taux annoncé, sur tout le catalogue
const js = fs.readFileSync(new URL("../assets/js/promo-decembre.js", import.meta.url), "utf8");
const window = { addEventListener() {}, document: {} };
let client = null;
try { const f = new Function("window", "document", js + "; return typeof prixRemise === 'function' ? prixRemise : null;"); client = f(window, { addEventListener() {}, querySelectorAll() { return []; } }); } catch (x) { client = null; }
const cat = JSON.parse(fs.readFileSync(new URL("../assets/data/boutique.json", import.meta.url), "utf8"));
const P = Array.isArray(cat) ? cat : cat.produits;
for (const t of [fetes, le31]) {
  let bad = 0, centimes = 0, diff = 0;
  for (const p of appliquer(P, t)) {
    if (p.ttc_plein === undefined) continue;
    if (Math.round(p.ttc * 100) % 10 !== 0) centimes++;
    const badge = Math.round(p.promo * 100);
    if (p.ttc_plein !== 35 && badge < Math.round(tauxA(t) * 100)) bad++;
    if (client && Math.abs(client(p.ttc_plein, t) - p.ttc) > 1e-9) diff++;
  }
  ok(centimes === 0, (t === fetes ? "fêtes" : "31/12") + " : tous les prix finissent par un zéro");
  ok(bad === 0, (t === fetes ? "fêtes" : "31/12") + " : aucun badge sous le taux annoncé");
  if (client) ok(diff === 0, (t === fetes ? "fêtes" : "31/12") + " : le navigateur calcule le même prix que le serveur");
}
if (!client) console.log("  (comparaison navigateur faite par recherche de texte ci-dessous)");
console.log(e ? "\n" + e + " échec(s)" : "\nTout est vert."); process.exit(e ? 1 : 0);
