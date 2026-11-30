/* ==========================================================================
   DOUBLURE DE D1 — la base de Cloudflare, en mémoire, pour les essais.

   Les essais du carnet exécutent le vrai code des fonctions contre cette
   doublure. Elle imite ce que le code utilise de D1, et rien de plus :

       db.prepare(sql).bind(...valeurs).first() / .all() / .run()
       db.batch([requêtes préparées])

   SQLite de Node (node:sqlite) parle le même SQL que D1, qui est lui-même
   SQLite : une requête qui passe ici passe en production, à la syntaxe
   près des fonctions propres à Cloudflare, que le carnet n'utilise pas.

   À lancer seul pour vérifier la doublure elle-même :

       node outils/doublure-d1.mjs
   ========================================================================== */

import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

/* D1 numérote ses paramètres ?1, ?2… ; node:sqlite aussi, mais refuse
 * les valeurs undefined et les booléens : on les ramène à ce que D1 en fait. */
function valeur(v) {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
}

class Requete {
  constructor(base, sql, valeurs = []) {
    this.base = base;
    this.sql = sql;
    this.valeurs = valeurs;
  }
  bind(...valeurs) {
    return new Requete(this.base, this.sql, valeurs.map(valeur));
  }
  _stmt() {
    return this.base.prepare(this.sql);
  }
  async first(colonne) {
    const ligne = this._stmt().get(...this.valeurs);
    if (ligne === undefined) return null;
    const objet = { ...ligne };
    return colonne ? objet[colonne] : objet;
  }
  async all() {
    return { results: this._stmt().all(...this.valeurs).map((l) => ({ ...l })), success: true };
  }
  async run() {
    const r = this._stmt().run(...this.valeurs);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  /* Utilisé par batch : exécution synchrone dans la transaction. */
  _executer() {
    const stmt = this._stmt();
    if (/^\s*(select|with)\b/i.test(this.sql)) {
      return { results: stmt.all(...this.valeurs).map((l) => ({ ...l })), success: true };
    }
    const r = stmt.run(...this.valeurs);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function creerD1() {
  const base = new DatabaseSync(":memory:");
  return {
    _base: base,
    prepare(sql) { return new Requete(base, sql); },
    /* D1 exécute un lot en une transaction : tout ou rien. */
    async batch(requetes) {
      base.exec("BEGIN");
      try {
        const res = requetes.map((q) => q._executer());
        base.exec("COMMIT");
        return res;
      } catch (e) {
        base.exec("ROLLBACK");
        throw e;
      }
    },
    async exec(sql) { base.exec(sql); return { count: 1 }; },
  };
}

/* --- essai de la doublure elle-même ------------------------------------ */
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const assert = (await import("node:assert/strict")).default;
  const db = creerD1();
  await db.prepare("CREATE TABLE t (a TEXT PRIMARY KEY, b INTEGER)").run();
  await db.prepare("INSERT INTO t (a, b) VALUES (?1, ?2)").bind("x", 1).run();
  assert.deepEqual(await db.prepare("SELECT * FROM t WHERE a = ?1").bind("x").first(), { a: "x", b: 1 });
  assert.equal(await db.prepare("SELECT * FROM t WHERE a = ?1").bind("z").first(), null);
  await assert.rejects(db.batch([
    db.prepare("INSERT INTO t (a, b) VALUES (?1, ?2)").bind("y", 2),
    db.prepare("INSERT INTO t (a, b) VALUES (?1, ?2)").bind("x", 3),   // doublon : tout est annulé
  ]));
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM t").first()).n, 1);
  console.log("ok — doublure D1");
}

/* --- charger le vrai code des fonctions ---------------------------------
 * Les fichiers de functions/ sont des modules ES nommés .js, sans
 * package.json : Node les lirait comme du CommonJS. On les recopie tels
 * quels dans un dossier temporaire muni d'un package.json « module ».
 * C'est bien le code du dépôt qui tourne, octet pour octet. */
import { cpSync, mkdtempSync, writeFileSync as ecrireFichier, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export async function chargerFonctions(...fichiers) {
  const ici = dirname(fileURLToPath(import.meta.url));
  const dossier = mkdtempSync(join(tmpdir(), "essai-carnet-"));
  cpSync(join(ici, "..", "functions"), dossier, { recursive: true });
  ecrireFichier(join(dossier, "package.json"), '{"type":"module"}');
  const modules = {};
  for (const f of fichiers) modules[f] = await import(pathToFileURL(join(dossier, f)).href);
  return { modules, dossier, nettoyer: () => rmSync(dossier, { recursive: true, force: true }) };
}
