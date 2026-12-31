/* Le serveur et le navigateur annoncent-ils le même prix, à toutes les dates ? node outils/essai-soldes.mjs */
import { readFileSync } from "node:fs";
import * as S from "../functions/_promo_soldes.js";
import * as D from "../functions/_promo_decembre.js";
const P = JSON.parse(readFileSync(new URL("../assets/data/boutique.json", import.meta.url))).filter((p) => !p.retire);
const w = { location: { hostname: "nishman.be" } };
new Function("window", "document", readFileSync(new URL("../assets/js/promo-soldes.js", import.meta.url), "utf8"))(w, undefined);
const N = w.PROMO_SOLDES; let ko = 0;
const dire = (ok, t) => { if (!ok) { ko++; console.log("KO", t); } };
const T = (s) => Date.parse(s);
for (const [d, n] of [["2026-12-31T23:59:59+01:00", 0], ["2027-01-01T00:00:00+01:00", 39], ["2027-01-15T12:00:00+01:00", 39], ["2027-01-30T23:59:59+01:00", 39], ["2027-01-31T00:00:00+01:00", 0]]) {
  const a = S.appliquer(P, T(d)), b = N.appliquer(P, T(d));
  dire(JSON.stringify(a) === JSON.stringify(b), d + " serveur et navigateur différents");
  const r = a.filter((p) => p.ttc_plein); dire(r.length === n, d + " : " + r.length + " fiches remisées, attendu " + n);
  dire(!(D.remiseActive(T(d)) && S.remiseActive(T(d))), d + " deux opérations ensemble");
}
const J = S.appliquer(P, T("2027-01-15")), base = (p) => P.find((x) => x.ean === p.ean).ttc;
for (const p of J) if (p.ttc_plein) {
  dire(Math.round(p.promo * 100) === S.tauxDe(p) * 100, p.nom + " badge " + p.promo);
  dire(p.ttc_plein === base(p), p.nom + " : la référence n'est pas le prix de base");
  if (p.famille !== "Poudres coiffantes") dire(p.ttc <= D.prixRemise(base(p), T("2026-12-30")), p.nom + " plus cher qu'en décembre");
}
/* Poudres : toutes les 20 g de la gamme P et X5 à 11,90 → 10,10 €. */
for (const p of J) if ((p.famille === "Poudres coiffantes" && !/ X1$/.test(p.nom_court))) dire(p.ttc_plein === 11.9 && p.ttc === 10.1, p.nom_court + " " + p.ttc_plein + " → " + p.ttc);
/* Pas de prix bizarre : les centimes finissent par 0 ou 5 (Dilhan, 31/12). */
for (const p of J) dire([0, 5].includes(Math.round(p.ttc * 100) % 10), p.nom + " " + p.ttc);
dire(J.filter((p) => S.TAUX_FICHE[p.ean] && p.ttc_plein).length === 3, "sachets et masque Inca");
for (const e of ["8682035082361", "8684736676160", "8682035082248"]) { const p = J.find((x) => x.ean === e); dire(p && !p.ttc_plein, e + " : nouveauté, pas de prix barré"); }
dire(JSON.stringify(S.appliquer(J, T("2027-01-15"))) === JSON.stringify(J), "appliquer deux fois change un prix");
for (const [pays, d, v] of [["BE", "2027-01-01T12:00:00+01:00", false], ["BE", "2027-01-02T00:00:00+01:00", true], ["FR", "2027-01-05T12:00:00+01:00", false], ["FR", "2027-01-06T08:00:00+01:00", true], ["LU", "2027-01-31T00:00:00+01:00", false], ["CH", "2027-01-10", false]])
  dire(N.motPermis(pays, T(d)) === v, "mot soldes " + pays + " " + d);
console.log(ko ? ko + " KO" : "tout est bon"); process.exit(ko ? 1 : 0);
