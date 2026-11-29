/* ==========================================================================
   LES TITRES ET DESCRIPTIONS DE RECHERCHE — essai de non-régression

   Le défaut que cet essai empêche de revenir : deux fiches qui se
   présentent à Google de la même façon. Au 29 novembre 2026, dix Aqua Wax
   portaient mot pour mot la même description, et aucun titre ne contenait
   un mot français.

   Il n'y a rien à installer. Node seul suffit — c'est volontaire, le dépôt
   n'a aucune dépendance et cet essai ne doit pas en introduire une :

       node --test

   Lancé à la racine du dépôt, sans argument : Node trouve seul les
   fichiers `*.test.mjs`. (`node --test essais/` échoue en Node 22 — il
   cherche un module nommé « essais » ; c'est la forme sans argument qui
   marche.)

   L'essai lit le VRAI catalogue. Si une référence ajoutée demain casse une
   règle, l'essai le dit avant la mise en ligne.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { titreSeo, descriptionSeo, contenance, typeProduit }
  from "../functions/boutique/[fiche].js";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const brut = JSON.parse(readFileSync(join(racine, "assets/data/boutique.json"), "utf8"));
const catalogue = Array.isArray(brut) ? brut : Object.values(brut).find(Array.isArray);

/* Google n'affiche qu'une soixantaine de caractères et réécrit les titres
   qu'il juge trop longs. Soixante-dix est la limite au-delà de laquelle on
   est sûr d'être coupé. */
const TITRE_LIMITE = 70;

test("le catalogue est bien chargé", () => {
  assert.ok(Array.isArray(catalogue), "boutique.json doit contenir un tableau");
  assert.ok(catalogue.length > 100, "le catalogue paraît tronqué : " + catalogue.length);
});

test("chaque fiche a un titre de recherche unique", () => {
  const vus = new Map();
  for (const p of catalogue) {
    const t = titreSeo(p);
    assert.ok(t && t.length > 10, "titre vide ou trop court pour " + p.ean + " : " + t);
    if (vus.has(t)) {
      assert.fail("titre partagé par " + vus.get(t) + " et " + p.ean + " : " + t);
    }
    vus.set(t, p.ean);
  }
});

test("chaque fiche a une description de recherche unique", () => {
  const vus = new Map();
  for (const p of catalogue) {
    const d = descriptionSeo(p, p.desc_fr || "", null);
    assert.ok(d && d.length > 30, "description trop courte pour " + p.ean);
    if (vus.has(d)) {
      assert.fail("description partagée par " + vus.get(d) + " et " + p.ean);
    }
    vus.set(d, p.ean);
  }
});

test("aucun titre ne dépasse la longueur affichée par Google", () => {
  for (const p of catalogue) {
    const t = titreSeo(p);
    assert.ok(t.length <= TITRE_LIMITE,
      t.length + " caractères pour " + p.ean + " : " + t);
  }
});

test("la description commence par ce qui distingue la référence", () => {
  /* C'est tout l'intérêt du dispositif : la fin d'une description est
     coupée à l'affichage, donc le texte de gamme — partagé — doit être à
     la fin, et le nom exact au début. */
  for (const p of catalogue.slice(0, 40)) {
    const d = descriptionSeo(p, p.desc_fr || "", null);
    const premier = (p.nom_court || p.nom || "").split(" ")[0].toLowerCase();
    assert.ok(d.toLowerCase().startsWith(premier),
      "la description de " + p.ean + " ne commence pas par son nom : " + d.slice(0, 60));
  }
});

test("les codes de référence gardent leurs capitales", () => {
  /* « M1 » ne doit pas devenir « M1 » en minuscules, ni « 5+ » perdre son
     signe. On vérifie sur les références qui en portent vraiment. */
  for (const p of catalogue) {
    const nom = p.nom_court || p.nom || "";
    const codes = nom.split(" ").filter((m) => /^[A-Z]+\d/.test(m));
    const t = titreSeo(p);
    for (const c of codes) {
      assert.ok(t.includes(c) || t.length >= 60,
        "le code " + c + " a disparu du titre de " + p.ean + " : " + t);
    }
  }
});

test("la contenance est écrite en français", () => {
  assert.equal(contenance("150 ML"), "150 ml");
  assert.equal(contenance("20 Gr"), "20 g");
  assert.equal(contenance("400 ML"), "400 ml");
  assert.equal(contenance(""), "");
  assert.equal(contenance("COFFRET 5 PIÈCES"), "Coffret 5 pièces");
});

test("chaque famille du catalogue sait dire ce qu'elle est", () => {
  /* Une famille ajoutée sans son mot français donnerait des titres sans
     aucun terme de recherche — le défaut même qu'on corrige ici. */
  const sansType = new Set();
  for (const p of catalogue) if (!typeProduit(p)) sansType.add(p.famille);
  assert.deepEqual([...sansType], [],
    "familles sans type français : " + [...sansType].join(", "));
});
