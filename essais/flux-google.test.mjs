/* Le flux que lit Google Shopping. Le 30/12, 17 fiches sont parties avec une image morte
   et Google les a refusées : ce contrôle aurait arrêté la mise en ligne. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const donnees = readFileSync(new URL("../assets/data/boutique.json", import.meta.url), "utf8");
const vrai = globalThis.fetch;
globalThis.fetch = async (u, ...r) => String(u.url || u).endsWith("/assets/data/boutique.json") ? new Response(donnees) : vrai(u, ...r);
const { onRequestGet } = await import("../functions/flux-google.xml.js");
const xml = await (await onRequestGet({ request: new Request("https://nishman.be/flux-google.xml"), env: {}, waitUntil() {} })).text();
const articles = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
const tous = (a, b) => [...a.matchAll(new RegExp(`<g:${b}>([\\s\\S]*?)</g:${b}>`, "g"))].map((m) => m[1]);

test("le flux porte tout le catalogue vendable", () => assert.ok(articles.length > 140, String(articles.length)));
test("chaque image annoncée existe", () => {
  for (const a of articles) for (const u of [...tous(a, "image_link"), ...tous(a, "additional_image_link")])
    assert.ok(existsSync(new URL(".." + new URL(u).pathname, import.meta.url)), u);
});
test("une seule image principale, et jamais répétée en seconde", () => {
  for (const a of articles) {
    const p = tous(a, "image_link"), s = tous(a, "additional_image_link");
    assert.equal(p.length, 1); assert.ok(!s.includes(p[0]), p[0]);
  }
});
test("livraison : délais et seuil offert annoncés pour les trois pays", () => {
  for (const a of articles) {
    const l = tous(a, "shipping"), f = tous(a, "free_shipping_threshold");
    assert.deepEqual(l.map((x) => tous(x, "country")[0]), ["BE", "FR", "LU"]);
    for (const x of l) for (const k of ["min_handling_time", "max_handling_time", "min_transit_time", "max_transit_time"])
      assert.match(tous(x, k)[0] || "", /^\d+$/, k);
    assert.deepEqual(f.map((x) => tous(x, "country")[0]), ["BE", "FR", "LU"]);
    for (const x of f) assert.equal(tous(x, "price_threshold")[0], "29.90 EUR");
  }
});
