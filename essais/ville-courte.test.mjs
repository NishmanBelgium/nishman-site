import test from "node:test";
import assert from "node:assert/strict";
import { villeCourte } from "../functions/_sendcloud.js";
test("une ville tient en 30 caractères sans perdre son nom", () => {
  assert.equal(villeCourte("Molenbeek-Saint-Jean/Sint-Jans-Molenbeek"), "Molenbeek-Saint-Jean");
  assert.equal(villeCourte("Mons"), "Mons");
  assert.equal(villeCourte("Ixelles/Elsene"), "Ixelles/Elsene");
  assert.equal(villeCourte("Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson").length <= 30, true);
  assert.equal(villeCourte(null), "");
});
