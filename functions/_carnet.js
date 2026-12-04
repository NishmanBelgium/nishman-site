/* ==========================================================================
   LE CARNET DE TERRAIN

   Six commerciaux sur la route, une seule mémoire. Chacun ouvre le carnet
   sur son téléphone, voit sa tournée du jour, et note ce qu'il a trouvé.
   Ce qu'il écrit, les autres le voient.

   DEUX CHOIX DE DÉPART, ET LEURS RAISONS.

   1. LE CATALOGUE N'EST PAS DANS LE CODE. Les tournées contiennent le nom
      des clients, ce qu'ils ont acheté, et la liste des salons démarchés.
      Le dépôt de ce site est public : y déposer ces données reviendrait à
      publier le fichier commercial. Elles vivent donc dans la base, et
      n'en sortent que pour quelqu'un qui a donné son code.

   2. PAS DE COMPTE, UN CODE. Les commerciaux n'ont pas de compte sur le
      site et n'en auront pas : un mot de passe oublié un mardi matin sur
      la route, c'est une journée perdue. Un code à six chiffres, donné par
      la direction, ouvre le carnet pour trois mois. Le code identifie
      aussi l'auteur de chaque note — c'est ce qui permet de savoir qui est
      passé où.

   RIEN ICI NE TOUCHE AU RESTE DU SITE. Toutes les tables commencent par
   carnet_, toutes les adresses par /carnet ou /api/carnet. Le catalogue,
   les prix, les commandes et les comptes professionnels ne connaissent pas
   ce fichier et ne le chargent jamais.
   ========================================================================== */

import { nouveauJeton, empreinteJeton } from "./_commun.js";
import * as salons from "./_carnet_salons.js";
import * as nettoyage from "./_carnet_nettoyage.js";
import * as suivi from "./_carnet_suivi.js";
import * as showroom from "./_carnet_showroom.js";
import * as planning from "./_carnet_planning.js";
import * as tournees from "./_carnet_tournees.js";
import * as notifs from "./_carnet_notifs.js";
import * as regions from "./_carnet_regions.js";

/** Trois mois : assez long pour ne jamais gêner, assez court pour qu'un
 *  téléphone perdu finisse par se refermer tout seul. */
const DUREE_JOURS = 90;

let tablesFaites = false;

/** La version du schéma. Chaque refonte ajoute un palier, jamais n'en retire.
 *  Elle est lue une fois par démarrage : les migrations, elles, ne tournent
 *  qu'une seule fois dans la vie de la base, pas à chaque démarrage — sans
 *  ce garde, chaque réveil du serveur relirait tout le journal. */
const VERSION = 10;

/** Ajoute une colonne si elle manque. SQLite n'a pas de « IF NOT EXISTS »
 *  pour les colonnes : l'erreur « duplicate column » veut dire « déjà fait ». */
async function colonne(db, table, definition) {
  try { await db.prepare("ALTER TABLE " + table + " ADD COLUMN " + definition).run(); }
  catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
}

/**
 * Crée les tables au premier appel, puis plus jamais.
 *
 * Le site n'a pas de système de migrations : chaque module crée ce dont il
 * a besoin, en IF NOT EXISTS. On suit la même règle plutôt que d'en
 * inventer une autre pour un seul écran.
 */
export async function tables(db) {
  if (tablesFaites) return;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_membres (" +
      "code TEXT PRIMARY KEY, nom TEXT NOT NULL, secteur TEXT, " +
      "actif INTEGER NOT NULL DEFAULT 1, cree_le TEXT)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_sessions (" +
      "empreinte TEXT PRIMARY KEY, code TEXT NOT NULL, expire_le TEXT NOT NULL)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_catalogue (" +
      "secteur TEXT PRIMARY KEY, titre TEXT, commercial TEXT, " +
      "donnees TEXT NOT NULL, maj TEXT)"
    ),
    /* L'état courant d'un salon : une ligne par salon, écrasée à chaque
     * passage. C'est ce que l'écran affiche. */
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_visites (" +
      "salon TEXT PRIMARY KEY, statut TEXT, note TEXT, relance TEXT, " +
      "par TEXT, le TEXT)"
    ),
    /* L'historique : une ligne par geste, jamais écrasée. Depuis la refonte
     * du 30/11/2026 il ne garde plus seulement les passages chez les salons
     * mais tout ce qui s'écrit : planning, rendez-vous, équipe. */
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_journal (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, salon TEXT NOT NULL, " +
      "statut TEXT, note TEXT, par TEXT, le TEXT)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_ajouts (" +
      "id TEXT PRIMARY KEY, nom TEXT NOT NULL, adresse TEXT, cp TEXT, " +
      "ville TEXT, tel TEXT, secteur TEXT, par TEXT, le TEXT)"
    ),
    db.prepare(
      "CREATE INDEX IF NOT EXISTS carnet_journal_salon ON carnet_journal (salon)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS carnet_version (cle TEXT PRIMARY KEY, valeur INTEGER)"
    ),
  ]);
  const v = await db.prepare("SELECT valeur FROM carnet_version WHERE cle = 'schema'").first();
  if (!v || Number(v.valeur) < VERSION) await migrer(db, v ? Number(v.valeur) : 1);
  tablesFaites = true;
}

/** Remet le drapeau à zéro : pour les essais, qui changent de base. */
export function oublierTables() { tablesFaites = false; }

async function migrer(db, depuis) {
  if (depuis < 2) {
    /* PALIER 2 — 30/11/2026 : le membre a un identifiant qui n'est pas son
     * code. Le code ouvre la porte ; il ne signe plus rien et ne quitte
     * plus jamais le serveur. Les signatures existantes (le code) sont
     * réécrites en identifiant. */
    await colonne(db, "carnet_membres", "id TEXT");
    await colonne(db, "carnet_membres", "poste TEXT");
    await colonne(db, "carnet_membres", "couleur TEXT");
    await colonne(db, "carnet_membres", "email TEXT");
    await colonne(db, "carnet_membres", "domicile TEXT");
    await colonne(db, "carnet_membres", "archive_le TEXT");
    await colonne(db, "carnet_journal", "objet TEXT");
    await colonne(db, "carnet_journal", "objet_id TEXT");
    await colonne(db, "carnet_journal", "action TEXT");
    await colonne(db, "carnet_journal", "avant TEXT");
    await colonne(db, "carnet_journal", "apres TEXT");
    const versId = (t) => db.prepare(
      "UPDATE " + t + " SET par = (SELECT m.id FROM carnet_membres m WHERE m.code = " + t + ".par) " +
      "WHERE par IN (SELECT code FROM carnet_membres)"
    );
    await db.batch([
      db.prepare("UPDATE carnet_membres SET id = 'm' || lower(hex(randomblob(6))) WHERE id IS NULL"),
      db.prepare("UPDATE carnet_membres SET poste = 'commercial' WHERE poste IS NULL"),
      db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS carnet_membres_id ON carnet_membres (id)"),
      versId("carnet_journal"),
      versId("carnet_visites"),
      versId("carnet_ajouts"),
      db.prepare(
        "UPDATE carnet_journal SET objet = 'salon', objet_id = salon, action = 'visite' WHERE objet IS NULL"
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS carnet_journal_objet ON carnet_journal (objet, objet_id)"),
      db.prepare("CREATE INDEX IF NOT EXISTS carnet_journal_le ON carnet_journal (le)"),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 2) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 2"
      ),
    ]);
  }
  if (depuis < 3) {
    /* PALIER 3 — 30/11/2026 : une seule table de salons. Les arrêts des
     * secteurs et les ajouts du terrain y sont recopiés ; les anciennes
     * tables restent en place, intactes, comme filet. */
    await db.batch([
      ...salons.schema(db),
      ...salons.migrer(db),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 3) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 3"
      ),
    ]);
  }
  if (depuis < 4) {
    /* PALIER 4 — 30/11/2026 : le planning de l'équipe et les rendez-vous. */
    await db.batch([
      ...planning.schema(db),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 4) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 4"
      ),
    ]);
  }
  if (depuis < 5) {
    /* PALIER 5 — 30/11/2026 : le suivi commercial des anciens CRM (fichier
     * interne d'août, formulaires Meta de l'agence, clients dormants d'Odoo)
     * vit sur la fiche du salon : où on en est avec lui, son intérêt, qui
     * est le contact, d'où on le connaît. */
    for (const def of ["contact TEXT", "interet REAL", "etape TEXT", "marques TEXT", "notes TEXT",
                       "origine TEXT", "commercial TEXT", "dernier_achat TEXT", "nb_commandes INTEGER"]) {
      await colonne(db, "carnet_salons", def);
    }
    await db.batch([
      db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_origine ON carnet_salons (origine)"),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 5) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 5"
      ),
    ]);
  }
  if (depuis < 6) {
    /* PALIER 6 — 30/11/2026 : la carte et les tournées. Chaque salon a une
     * zone (province ou département), un arrondissement et la précision de
     * sa position (code postal, ville ou adresse). */
    for (const def of ["zone TEXT", "bassin TEXT", "precision TEXT"]) await colonne(db, "carnet_salons", def);
    await db.batch([
      ...tournees.schema(db),
      db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_zone ON carnet_salons (zone, bassin)"),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 6) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 6"
      ),
    ]);
  }
  if (depuis < 7) {
    /* PALIER 7 — 1er décembre 2026 : chaque salon a sa région (d'après sa
     * zone, voir _carnet_regions.js) et peut être confié à un membre ; les
     * membres reçoivent des avis (nouveau salon dans leur région, salon
     * confié) ; la fiche garde en mémoire ce qu'Odoo dit du client. */
    for (const def of ["suivi_par TEXT", "suivi_le TEXT"]) await colonne(db, "carnet_salons", def);
    await db.batch([
      ...notifs.schema(db),
      db.prepare(
        "CREATE TABLE IF NOT EXISTS carnet_odoo (" +
        "salon_id TEXT PRIMARY KEY, donnees TEXT NOT NULL, maj TEXT NOT NULL)"
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_suivi ON carnet_salons (suivi_par)"),
      db.prepare(regions.sqlRecalcul()),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 7) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 7"
      ),
    ]);
  }
  if (depuis < 8) {
    /* PALIER 8 — 1er décembre 2026 : le tri. Un salon retiré garde qui l'a
     * retiré et pourquoi (fermé, pas intéressé, doublon…), et peut être
     * remis. Un contact importé qu'on décide de garder sort de la pile
     * « À trier » (trie_le). */
    for (const def of ["archive_motif TEXT", "archive_par TEXT", "trie_le TEXT"]) await colonne(db, "carnet_salons", def);
    await db.batch([
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 8) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 8"
      ),
    ]);
  }
  if (depuis < 9) {
    /* PALIER 9 — 4 décembre 2026 (cahier des charges, priorités 1 et 2) :
     * un salon peut être exclu de la prospection (il sort de la carte et du
     * tri, sans quitter la base) ; une fiche fusionnée garde vers quelle
     * fiche elle a été rattachée ; les paires « pas un doublon » sont notées. */
    for (const def of ["exclu_le TEXT", "exclu_par TEXT", "fusionne_dans TEXT"]) await colonne(db, "carnet_salons", def);
    await db.batch([
      ...nettoyage.schema(db),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 9) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 9"
      ),
    ]);
  }
  if (depuis < 10) {
    /* PALIER 10 — 4 décembre 2026 (cahier des charges, priorités 3 et 4) :
     * la situation et l'avancement commercial deviennent deux colonnes ; les
     * étapes de l'ancien CRM sont traduites (elles restent dans `etape`) ;
     * le showroom a sa table. */
    for (const def of ["situation TEXT", "avancement TEXT"]) await colonne(db, "carnet_salons", def);
    await db.batch([
      db.prepare(suivi.sqlTraduction()),
      ...showroom.schema(db),
      db.prepare("CREATE INDEX IF NOT EXISTS carnet_salons_avancement ON carnet_salons (avancement)"),
      db.prepare(
        "INSERT INTO carnet_version (cle, valeur) VALUES ('schema', 10) " +
        "ON CONFLICT(cle) DO UPDATE SET valeur = 10"
      ),
    ]);
  }
}

export function cookieCarnet(jeton) {
  const secondes = DUREE_JOURS * 24 * 3600;
  return "carnet=" + jeton + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + secondes;
}

export function cookieCarnetEfface() {
  return "carnet=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

function lireCarnet(requete) {
  const brut = requete.headers.get("cookie") || "";
  for (const part of brut.split(";")) {
    const [cle, ...reste] = part.trim().split("=");
    if (cle === "carnet") return reste.join("=");
  }
  return "";
}

/** Ouvre une session pour ce code et rend le jeton à poser en cookie. */
export async function ouvrir(db, code) {
  const jeton = nouveauJeton();
  const empreinte = await empreinteJeton(jeton);
  const expire = new Date(Date.now() + DUREE_JOURS * 86400000).toISOString();
  await db.prepare(
    "INSERT OR REPLACE INTO carnet_sessions (empreinte, code, expire_le) VALUES (?1, ?2, ?3)"
  ).bind(empreinte, code, expire).run();
  return jeton;
}

/**
 * Le membre connecté, ou null.
 *
 * Le jeton n'est pas stocké tel quel : on garde son empreinte, pour qu'une
 * copie de la base ne donne pas les sessions en clair. Même principe que
 * les sessions du site.
 */
export async function membreConnecte(requete, db) {
  const jeton = lireCarnet(requete);
  if (!jeton) return null;
  const empreinte = await empreinteJeton(jeton);
  const ligne = await db.prepare(
    "SELECT m.id AS id, m.nom AS nom, m.secteur AS secteur, m.poste AS poste, " +
    "m.couleur AS couleur, s.expire_le AS expire_le " +
    "FROM carnet_sessions s JOIN carnet_membres m ON m.code = s.code " +
    "WHERE s.empreinte = ?1 AND m.actif = 1 AND m.archive_le IS NULL"
  ).bind(empreinte).first();
  if (!ligne) return null;
  if (new Date(ligne.expire_le).getTime() < Date.now()) {
    await db.prepare("DELETE FROM carnet_sessions WHERE empreinte = ?1").bind(empreinte).run();
    return null;
  }
  /* Jamais le code : il ouvre la porte, il ne circule pas. */
  return { id: ligne.id, nom: ligne.nom, secteur: ligne.secteur, poste: ligne.poste || "commercial",
           couleur: ligne.couleur || "", direction: ligne.poste === "direction" };
}

export async function fermer(db, requete) {
  const jeton = lireCarnet(requete);
  if (!jeton) return;
  const empreinte = await empreinteJeton(jeton);
  await db.prepare("DELETE FROM carnet_sessions WHERE empreinte = ?1").bind(empreinte).run();
}

/** Texte accepté : borné, débarrassé des espaces de bord. */
export function texte(v, max) {
  const s = String(v == null ? "" : v).trim();
  return s.length > max ? s.slice(0, max) : s;
}
