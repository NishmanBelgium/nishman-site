/* Les guides et la page France : rien de mort, rien de doublé, rien de périmé. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const PAGES = ["cire-cheveux-homme", "poudre-coiffante-homme", "spray-sel-cheveux", "france"];
const lire = (s) => readFileSync(new URL(`../${s}/index.html`, import.meta.url), "utf8");
const slugs = new Set(JSON.parse(readFileSync(new URL("../assets/data/boutique.json", import.meta.url), "utf8")).map((p) => p.slug));
const familles = readFileSync(new URL("../functions/boutique/famille/[nom].js", import.meta.url), "utf8");

test("titres et descriptions distincts, un seul H1, canonique juste", () => {
  const vus = new Set();
  for (const s of PAGES) {
    const t = lire(s);
    const titre = t.match(/<title>([^<]+)/)[1], desc = t.match(/name="description" content="([^"]+)/)[1];
    assert.ok(!vus.has(titre) && !vus.has(desc), s); vus.add(titre); vus.add(desc);
    assert.equal((t.match(/<h1/g) || []).length, 1, s);
    assert.ok(t.includes(`rel="canonical" href="https://nishman.be/${s}/"`), s);
  }
});
test("chaque lien interne mène quelque part", () => {
  for (const s of PAGES) for (const [, h] of lire(s).matchAll(/href="(\/[^"#?]*)"/g)) {
    let m;
    if ((m = h.match(/^\/boutique\/famille\/([^/]+)\/$/))) assert.ok(familles.includes(`"${m[1]}": {`), `${s} → ${h}`);
    else if ((m = h.match(/^\/boutique\/([^/]+)\/$/))) assert.ok(slugs.has(m[1]), `${s} → ${h}`);
    else if (h.endsWith("/") && h !== "/") assert.ok(existsSync(new URL(`..${h}index.html`, import.meta.url)), `${s} → ${h}`);
  }
});
test("chaque image existe", () => {
  for (const s of PAGES) for (const [, h] of lire(s).matchAll(/src="(\/assets\/img\/[^"?]+)/g))
    assert.ok(existsSync(new URL(`..${h}`, import.meta.url)), `${s} → ${h}`);
});
test("données structurées lisibles, et aucun prix écrit en dur", () => {
  for (const s of PAGES) {
    const t = lire(s);
    const ld = JSON.parse(t.match(/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.ok(ld.some((x) => x["@type"] === "FAQPage"), s);
    const montants = [...t.matchAll(/(\d+(?:,\d+)?)\s€/g)].map((m) => m[1]).filter((m) => !["29,90", "500"].includes(m));
    assert.deepEqual(montants, [], s);
  }
});
test("les pages sont au plan du site", () => {
  const plan = readFileSync(new URL("../functions/sitemap.xml.js", import.meta.url), "utf8");
  for (const s of PAGES) assert.ok(plan.includes(`"/${s}/"`), s);
});
test("aucun guide ne pousse un produit sous alerte", () => {
  for (const s of PAGES) for (const ean of ["8682035088455", "8682035084655"]) assert.ok(!lire(s).includes(ean), `${s} → ${ean}`);
});
