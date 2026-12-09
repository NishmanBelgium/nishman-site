/* ==========================================================================
   SERVEUR D'ESSAI DU CARNET — la page et son API, en local, sur une base
   en mémoire. Rien ne touche la production ni la préproduction.

       node outils/serveur-carnet.mjs            → http://localhost:8787/carnet/

   Codes d'essai : 900001 (direction), 900002 (commercial), 900003 (dépôt),
   900004 (un autre commercial, propriétaire de « Barbier Essai Deux »).
   Aucun salon réel : trois salons inventés, dans un secteur inventé.
   ========================================================================== */

import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { creerD1, chargerFonctions } from "./doublure-d1.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = join(ICI, "..");
const PORT = Number(process.env.PORT || 8787);

const { modules } = await chargerFonctions("api/carnet.js", "_carnet.js", "_carnet_regions.js");
const api = modules["api/carnet.js"];
const db = creerD1();
await modules["_carnet.js"].tables(db);
const JOURS = [{ t: ["Ville-Essai"], km: 5, s: [
  { i: "se01", n: "Salon Essai Un", a: "Rue de l'Essai 1", cp: "7000", v: "Mons", t: "+32 470 00 00 01" },
  { i: "se02", n: "Barbier Essai Deux", a: "Rue de l'Essai 2", cp: "7000", v: "Mons", t: "", c: 1, ca: 250 },
  { i: "se03", n: "Coiffure Essai Trois", a: "Rue de l'Essai 3", cp: "7000", v: "Mons", t: "" },
] }];
await db.batch([
  db.prepare("INSERT INTO carnet_membres (code, nom, secteur, actif, id, poste, couleur) VALUES " +
    "('900001','Direction Essai','',1,'m000000000001','direction','#ED9B24'), " +
    "('900002','Commercial Essai','S1 Hainaut Ouest',1,'m000000000002','commercial','#2FAE6A'), " +
    "('900003','Dépôt Essai','',1,'m000000000003','depot','#9B6BD6')"),
  db.prepare("INSERT INTO carnet_catalogue (secteur, titre, commercial, donnees, maj) VALUES ('S9 Région Essai','S9 Région Essai','Commercial Essai',?1,'2026-11-30T00:00:00Z')").bind(JSON.stringify(JOURS)),
  db.prepare("INSERT INTO carnet_catalogue (secteur, titre, commercial, donnees, maj) VALUES ('S1 Hainaut Ouest','S1 Hainaut Ouest','',?1,'2026-11-30T00:00:00Z')").bind(JSON.stringify([])),
]);
await db.prepare("UPDATE carnet_version SET valeur = 2 WHERE cle = 'schema'").run();
modules["_carnet.js"].oublierTables();
await modules["_carnet.js"].tables(db);
await db.batch([
  db.prepare("UPDATE carnet_salons SET etape = '5 - Intéressé', interet = 8, contact = 'Contact Essai', origine = 'crm-2026', notes = 'Note d''essai du CRM' WHERE id = 'se03'"),
  db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('se01','rl','rappeler','2026-11-01','claude','2026-10-01T00:00:00Z')"),
]);
await db.batch([
  db.prepare("UPDATE carnet_salons SET lat = 50.4545, lng = 3.9520, zone = 'BE · Hainaut', bassin = 'Mons', precision = 'cp' WHERE id = 'se01'"),
  db.prepare("UPDATE carnet_salons SET lat = 50.4560, lng = 3.9600, zone = 'BE · Hainaut', bassin = 'Mons', precision = 'cp' WHERE id = 'se02'"),
  db.prepare("UPDATE carnet_salons SET lat = 50.4100, lng = 4.1700, zone = 'BE · Hainaut', bassin = 'Thuin', ville = 'Binche', precision = 'cp' WHERE id = 'se03'"),
  db.prepare("INSERT INTO carnet_salons (id, nom, ville, lat, lng, zone, bassin, statut, origine, etape) VALUES " +
    "('se04','Lead Essai Quatre','Charleroi',50.411,4.444,'BE · Hainaut','Charleroi','prospect','leads-meta','1 - À contacter'), " +
    "('se05','Salon Essai Cinq','Namur',50.465,4.867,'BE · Namur','Namur','prospect',NULL,NULL), " +
    "('se06','Client Essai Six','Valenciennes',50.357,3.523,'FR · Nord (59)','Valenciennes','client',NULL,'7 - Client récurrent'), " +
    "('se07','Import Essai Sept','Mons',50.452,3.950,'BE · Hainaut','Mons','prospect','crm-2026',NULL), " +
    "('se08','Import Essai Huit','Mons',50.453,3.951,'BE · Hainaut','Mons','prospect','leads-meta',NULL)"),
]);
await db.prepare(modules["_carnet_regions.js"].sqlRecalcul()).run();
await db.prepare("UPDATE carnet_salons SET dernier_achat = '2026-09-01', nb_commandes = 2 WHERE id = 'se06'").run();
/* Le propriétaire (4/12/2026) : un autre commercial possède se02 ; se09 est
 * un doublon de se01 (même téléphone, écrit autrement). */
await db.batch([
  db.prepare("INSERT INTO carnet_membres (code, nom, secteur, actif, id, poste, couleur) VALUES " +
    "('900004','Autre Commercial','',1,'m000000000004','commercial','#3FA7E0')"),
  db.prepare("UPDATE carnet_salons SET suivi_par = 'm000000000004', suivi_le = '2026-12-01' WHERE id = 'se02'"),
  db.prepare("INSERT INTO carnet_salons (id, nom, cp, ville, tel, lat, lng, zone, bassin, statut, origine) VALUES " +
    "('se09','Salon Essai 1','7000','Mons','0470/00.00.01',50.4547,3.9522,'BE · Hainaut','Mons','prospect','crm-2026')"),
]);
/* « Visités » (9/12/2026) : se05 a été vu par le commercial d'essai, sans suite. */
await db.prepare("INSERT INTO carnet_visites (salon, statut, note, relance, par, le) VALUES ('se05','vu','','', 'm000000000002','2026-12-05T10:00:00Z')").run();
const { readFile } = await import("node:fs/promises");
const env = { DB: db, ASSETS: { fetch: async (r) => new Response(await readFile(new URL("../carnet/donnees/cp.json", import.meta.url))) } };

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png" };

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost:" + PORT);
  try {
    if (url.pathname === "/api/carnet") {
      const morceaux = [];
      for await (const m of req) morceaux.push(m);
      const corps = Buffer.concat(morceaux);
      const request = new Request(url.href, { method: req.method, headers: req.headers, body: req.method === "POST" ? corps : undefined });
      const r = req.method === "POST" ? await api.onRequestPost({ request, env }) : await api.onRequestGet({ request, env, waitUntil: () => {} });
      const entetes = {};
      r.headers.forEach((v, k) => { entetes[k] = v; });
      /* En local, http : on retire « Secure » pour que le cookie tienne. */
      if (entetes["set-cookie"]) entetes["set-cookie"] = entetes["set-cookie"].replace("; Secure", "");
      res.writeHead(r.status, entetes);
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    let chemin = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const fichier = join(RACINE, chemin);
    if (!fichier.startsWith(RACINE) || !existsSync(fichier)) { res.writeHead(404); res.end("introuvable"); return; }
    res.writeHead(200, { "content-type": TYPES[extname(fichier)] || "application/octet-stream" });
    res.end(readFileSync(fichier));
  } catch (e) {
    res.writeHead(500); res.end(String(e && e.stack));
  }
}).listen(PORT, () => console.log("carnet d'essai : http://localhost:" + PORT + "/carnet/"));
