/* Le numéro qu'un salon français revendique, alors que la France n'en déclare
 * aucun, doit rester lisible par NBD — à l'inscription comme depuis son espace.
 *
 * Vu le 2/12 : O'salon (inscrit par la pub de reciblage) a modifié son profil ;
 * la page profil n'écrivait que le message adressé au client, et le numéro
 * qu'il avait tapé était perdu. Lancer : node outils/essai-motif-fiscal.mjs */
import { motifFiscal } from "../functions/_registre_fr.js";

let faits = 0, rates = 0;
function verifier(nom, condition, detail) {
  faits++; if (!condition) rates++;
  console.log((condition ? "  ok   " : "  ÉCHEC ") + nom + (condition ? "" : "  → " + (detail || "")));
}

verifier("le numéro revendiqué est gardé",
  motifFiscal({ revendique: "FR12345678901", message: "Le registre…" }).includes("FR12345678901"),
  motifFiscal({ revendique: "FR12345678901", message: "Le registre…" }));
verifier("sans numéro revendiqué, le message du registre",
  motifFiscal({ message: "Le registre indique que…" }) === "Le registre indique que…");
verifier("rien du tout : le texte par défaut",
  motifFiscal({}, "numéro modifié depuis l'espace client") === "numéro modifié depuis l'espace client");
verifier("jamais plus de 400 caractères",
  motifFiscal({ message: "x".repeat(900) }).length === 400);

console.log("\n" + (rates ? rates + " vérification(s) en échec sur " + faits + "." : "tout passe (" + faits + ")"));
process.exit(rates ? 1 : 0);
