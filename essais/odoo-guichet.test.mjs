/* Le guichet Odoo ne doit jamais se refermer pour de bon.
 *
 * Reproduit la panne 1101 : deux requêtes prennent les deux guichets puis
 * sont abandonnées par le runtime (client parti) — leur `finally` ne passe
 * jamais. Avant le correctif, toute requête suivante de la même instance
 * attendait un guichet qui ne revenait jamais ; Cloudflare la tuait aussitôt
 * (« Worker threw exception »). Après : elle passe en quelques secondes. */
import assert from "node:assert/strict";

let pendues = 0;
globalThis.fetch = async (_url, init) => {
  const corps = JSON.parse(init.body);
  if (corps.params.method === "login") return new Response(JSON.stringify({ result: 7 }));
  const modele = corps.params.args[3];
  if (modele === "pendu") { pendues++; return new Promise(() => {}); }  // requête abandonnée
  return new Response(JSON.stringify({ result: "ok" }));
};

const { appel } = await import("../functions/_odoo.js?" + Date.now());
const env = { ODOO_URL: "https://odoo.test", ODOO_DB: "db", ODOO_USER: "u", ODOO_KEY: "k" };

appel(env, "pendu", "read", []);       // ne finira jamais
appel(env, "pendu", "read", []);       // ne finira jamais
await new Promise((r) => setTimeout(r, 50));
assert.equal(pendues, 2, "les deux guichets sont pris");

const debut = Date.now();
const r = await Promise.race([
  appel(env, "res.partner", "read", []),
  new Promise((_, non) => setTimeout(() => non(new Error("bloqué : le guichet ne revient jamais")), 12000)),
]);
assert.equal(r, "ok");
console.log("guichet repris après", Date.now() - debut, "ms");
process.exit(0);
