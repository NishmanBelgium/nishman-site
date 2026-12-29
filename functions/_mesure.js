/* ==========================================================================
   LA MESURE D'AUDIENCE — compter sans suivre personne.

   NBD veut savoir ce que le site produit : combien de visites, d'où elles
   viennent, quelles pages tiennent, et combien finissent par une commande.
   Ce sont des chiffres de direction, et ils n'exigent pas de savoir QUI
   est venu.

   La différence n'est pas théorique. Un outil de mesure ordinaire pose un
   identifiant sur l'appareil du visiteur pour le reconnaître demain : dès
   cet instant, il faut un bandeau de consentement, une base légale, une
   ligne de plus dans la politique de confidentialité, et une partie des
   visiteurs refusent — ce qui fausse les chiffres qu'on voulait justement
   obtenir.

   Ici, rien n'est posé et rien n'est conservé qui désigne quelqu'un :

   - aucun cookie, aucun identifiant, aucune empreinte d'appareil ;
   - l'adresse IP n'est jamais écrite : Cloudflare nous donne le pays,
     on garde le pays et on jette le reste ;
   - rien n'est stocké ligne à ligne. Chaque visite incrémente un
     compteur déjà agrégé — il n'existe donc aucun journal à recouper,
     même pour nous ;
   - la page d'où vient le visiteur est réduite à son domaine : « google »,
     « instagram ». L'adresse complète, qui peut contenir une recherche
     ou un identifiant, est jetée avant d'arriver en base.

   Ce qui reste est un tableau de comptes. C'est exactement ce dont on a
   besoin pour piloter, et cela tient dans la catégorie des traitements
   dispensés de consentement.
   ========================================================================== */

let tablePrete = false;
let tableEvenements = false;

export async function preparerMesure(db) {
  if (tablePrete || !db) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS visites (" +
      "jour TEXT NOT NULL, " +
      "chemin TEXT NOT NULL, " +
      "pays TEXT NOT NULL, " +
      "source TEXT NOT NULL, " +
      "appareil TEXT NOT NULL, " +
      "vues INTEGER NOT NULL DEFAULT 0, " +
      "sessions INTEGER NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (jour, chemin, pays, source, appareil))"
  );
  try {
    await db.exec("CREATE INDEX IF NOT EXISTS visites_jour ON visites (jour)");
  } catch (e) { /* l'index existe déjà */ }
  tablePrete = true;
}

/* --- Les gestes qu'une page vue ne raconte pas --------------------------- */

/* La porte d'entrée mène à deux endroits. Savoir combien de visiteurs
   partent d'un côté ou de l'autre ne se déduit d'aucune page vue : il
   faudrait relier les pages d'un même visiteur, donc le reconnaître,
   donc poser un identifiant — et reprendre le bandeau de consentement
   qu'on a justement évité.
   
   Un compteur par geste coûte moins cher et ne désigne personne : on
   sait que la porte professionnelle a été poussée trois cents fois, pas
   qui l'a poussée.
   
   Table à part, pour que les visites restent des visites : mêlés aux
   pages vues, ces compteurs gonfleraient les totaux d'audience. */
const GESTES = [
  "porte-pro",        // depuis l'accueil, vers les tarifs professionnels
  "porte-boutique",   // depuis l'accueil, vers la boutique
  "accueil-gala",     // depuis l'accueil, vers l'inscription au gala du 23/01/2027

  /* ── LE TUNNEL PROFESSIONNEL, POSÉ LE 28 NOVEMBRE 2026 ─────────────────
   *
   * Pourquoi maintenant : la campagne de décembre envoie 1 700 € de
   * trafic sur ce tunnel. Jusqu'ici on enregistrait l'arrivée (une page
   * vue) et la commande (« fini » ou « abandon ») — et rien entre les
   * deux. On savait qui achetait, jamais où les autres décrochaient. À
   * 3,76 % de transformation, c'est le reste qui coûte cher.
   *
   * Ils restent des COMPTEURS PAR JOUR, comme les portes : pas
   * d'identifiant, pas de parcours individuel, pas de bandeau de
   * traceurs à ajouter. On saura que le mur du prix a été vu trois cents
   * fois et que douze comptes se sont ouverts ; jamais que c'est le même
   * visiteur. C'est moins précis qu'un pixel, et c'est le prix à payer
   * pour un site qui n'en pose pas. */
  "pro-mur-prix",       // la fenêtre « compte professionnel » s'est ouverte
  "pro-compte-ouvert",  // un compte vient d'être créé
  "pro-compte-echec",   // une création de compte a été refusée
  "pro-panier",         // une première ligne entre dans le panier pro
  "pro-devis",          // une demande de devis part

  /* ── LE VERROU DES PRIX, POSÉ LE 8 DÉCEMBRE 2026 ───────────────────────
   * Combien de visiteurs tombent sur le verrou, et combien l'ouvrent avec
   * un numéro. Si le second reste très bas devant le premier, le verrou
   * fait fuir des professionnels et il faut le revoir. */
  "pro-prix-verrou",    // un visiteur sans accès voit le catalogue verrouillé
  "pro-prix-numero",    // il a ouvert les prix avec un numéro de TVA / SIRET
];

export function gesteValide(brut) {
  const g = String(brut || "").trim().toLowerCase();
  return GESTES.includes(g) ? g : null;
}

export async function preparerEvenements(db) {
  if (tableEvenements || !db) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS evenements (" +
      "jour TEXT NOT NULL, " +
      "geste TEXT NOT NULL, " +
      "n INTEGER NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (jour, geste))"
  );
  tableEvenements = true;
}

export async function noterGeste(db, geste) {
  const g = gesteValide(geste);
  if (!g) return;
  await preparerEvenements(db);
  const jour = new Date().toISOString().slice(0, 10);
  await db.prepare(
    "INSERT INTO evenements (jour, geste, n) VALUES (?, ?, 1) " +
    "ON CONFLICT (jour, geste) DO UPDATE SET n = n + 1"
  ).bind(jour, g).run();
}

/* LA RAISON D'UN REFUS D'INSCRIPTION — ajouté le 10/12/2026.
   « pro-compte-echec » disait combien, jamais pourquoi : le 9/12, 16 refus
   pour 8 comptes ouverts, et impossible de savoir si c'était un numéro de
   TVA rejeté (le formulaire ferme la porte à un vrai salon) ou un champ
   oublié (le visiteur corrige et passe). Le serveur note donc le code du
   refus, sous « refus-<code> ». Ces noms ne passent PAS par /api/mesure :
   seul le serveur les écrit, et seulement depuis cette liste fermée. */
const REFUS_INSCRIPTION = [
  "pays_requis", "prenom_requis", "nom_requis", "societe_requise",
  "adresse_requise", "cp_requis", "ville_requise", "email_invalide",
  "mdp_court", "email_pris", "compte_existe", "trop_tentatives",
  "illisible", "tva_longueur", "identifiant_fr_forme",
];

export async function noterRefusInscription(db, code) {
  const c = REFUS_INSCRIPTION.includes(String(code || "")) ? code : "autre";
  await preparerEvenements(db);
  const jour = new Date().toISOString().slice(0, 10);
  await db.prepare(
    "INSERT INTO evenements (jour, geste, n) VALUES (?, ?, 1) " +
    "ON CONFLICT (jour, geste) DO UPDATE SET n = n + 1"
  ).bind(jour, "refus-" + c).run();
}

export async function lireGestes(db, depuis, jusqua) {
  await preparerEvenements(db);
  const r = await db.prepare(
    "SELECT geste, SUM(n) AS n FROM evenements WHERE jour BETWEEN ? AND ? " +
    "GROUP BY geste"
  ).bind(depuis, jusqua).all();
  const lignes = (r && r.results) || [];
  const par = {};
  for (const g of GESTES) par[g] = 0;
  for (const l of lignes) par[l.geste] = Number(l.n || 0);
  return par;
}

/* --- Normalisation ------------------------------------------------------ */

/* Le chemin, ramené à ce qui a un sens dans un tableau de bord.
 *
 * On coupe la chaîne de requête : elle peut porter une référence de
 * commande ou un terme de recherche, et ni l'un ni l'autre n'a sa place
 * dans un compteur. On borne la longueur, parce qu'une adresse inventée
 * ne doit pas pouvoir gonfler la base. */
export function cheminPropre(brut) {
  let c = String(brut || "/").split("?")[0].split("#")[0];
  if (!c.startsWith("/")) c = "/" + c;
  c = c.replace(/\/{2,}/g, "/");
  if (c.length > 120) c = c.slice(0, 120);
  return c || "/";
}

/* Les sources qu'on sait nommer. Tout le reste tombe dans « autre » :
   une liste fermée empêche la table de grossir au rythme des sites qui
   nous citent, et personne ne pilote un commerce à partir de la longue
   traîne des référents. */
const SOURCES = [
  [/google\./i, "google"],
  [/bing\.|duckduckgo\.|ecosia\.|qwant\./i, "autre moteur"],
  [/instagram\./i, "instagram"],
  [/facebook\.|fb\./i, "facebook"],
  [/tiktok\./i, "tiktok"],
  [/youtube\.|youtu\.be/i, "youtube"],
  [/linkedin\./i, "linkedin"],
  [/pinterest\./i, "pinterest"],
  [/mail\.|gmail\.|outlook\.|webmail/i, "courriel"],
];

export function sourcePropre(referent, hoteDuSite) {
  const r = String(referent || "").trim();
  if (!r) return "direct";
  let hote;
  try { hote = new URL(r).hostname.toLowerCase(); } catch (e) { return "direct"; }
  if (!hote) return "direct";
  // Une page du site qui renvoie vers une autre page du site n'est pas
  // une source : c'est de la navigation interne.
  if (hoteDuSite && hote === String(hoteDuSite).toLowerCase()) return "interne";
  for (const [motif, nom] of SOURCES) if (motif.test(hote)) return nom;
  return "autre";
}

/* Trois classes d'appareil, pas davantage. On ne cherche pas à
   reconnaître un modèle — ce serait une empreinte — mais à savoir s'il
   faut soigner l'affichage sur petit écran. */
export function appareilPropre(ua) {
  const u = String(ua || "");
  if (/iPad|Tablet|PlayBook|Silk/i.test(u)) return "tablette";
  if (/Mobi|Android.*Mobile|iPhone|iPod|Windows Phone/i.test(u)) return "mobile";
  return "ordinateur";
}

/* Les robots ne sont pas des visiteurs. Les compter donnerait des
   courbes flatteuses et fausses — et c'est précisément le genre de
   chiffre sur lequel on prend ensuite de mauvaises décisions. */
export function estRobot(ua) {
  return /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|headless|lighthouse|pingdom|gtmetrix/i
    .test(String(ua || ""));
}

export function paysPropre(code) {
  const p = String(code || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(p) ? p : "??";
}

/* --- Les deux moitiés du site ------------------------------------------- */

/* Le site sert deux clientèles qui n'ont rien à voir : des salons qui
   achètent au carton hors TVA, et des particuliers qui achètent une cire.
   Un chiffre global mélange les deux et ne pilote rien — « 400 visites »
   ne dit pas s'il faut travailler la boutique ou le catalogue.
   
   Le chemin suffit à trancher, et il est déjà en base : rien de nouveau
   n'est collecté pour obtenir cette répartition. Les règles vivent ici,
   une seule fois, et servent aussi bien au JavaScript qu'au SQL — deux
   listes séparées finiraient par diverger, et le tableau de bord
   mentirait sans prévenir. */
const SEGMENTS = [
  ["accueil",  (c) => c === "/",                 "chemin = '/'"],
  ["boutique", (c) => c.startsWith("/boutique"), "chemin LIKE '/boutique%'"],
  ["pro",      (c) => c.startsWith("/produits")
                   || c.startsWith("/pro/")
                   || c === "/pro"
                   || c.startsWith("/devis")
                   || c.startsWith("/commander"),
               "chemin LIKE '/produits%' OR chemin LIKE '/pro/%' OR chemin = '/pro' "
               + "OR chemin LIKE '/devis%' OR chemin LIKE '/commander%'"],
];

/* Tout le reste — contact, mentions légales, conditions de vente — est
   « commun » : ces pages servent les deux clientèles, et les attribuer à
   l'une fausserait sa part. */
export function segmentDe(chemin) {
  const c = String(chemin || "/");
  for (const [nom, teste] of SEGMENTS) if (teste(c)) return nom;
  return "commun";
}

/* La même règle, écrite pour SQLite. Construite à partir de la liste
   ci-dessus : impossible qu'elle s'en écarte. */
export const SQL_SEGMENT =
  "CASE " + SEGMENTS.map(([nom, , sql]) => `WHEN ${sql} THEN '${nom}'`).join(" ")
  + " ELSE 'commun' END";

/* --- Écriture ----------------------------------------------------------- */

/**
 * Enregistre une visite dans le compteur du jour.
 *
 * Une seule écriture, qui crée la ligne ou l'incrémente. Pas de lecture
 * préalable : deux visiteurs simultanés sur la même page ne peuvent pas
 * se perdre l'un l'autre.
 */
export async function noterVisite(db, { chemin, pays, source, appareil, nouvelle }) {
  await preparerMesure(db);
  const jour = new Date().toISOString().slice(0, 10);
  await db.prepare(
    "INSERT INTO visites (jour, chemin, pays, source, appareil, vues, sessions) " +
    "VALUES (?, ?, ?, ?, ?, 1, ?) " +
    "ON CONFLICT (jour, chemin, pays, source, appareil) DO UPDATE SET " +
    "vues = vues + 1, sessions = sessions + excluded.sessions"
  ).bind(jour, chemin, pays, source, appareil, nouvelle ? 1 : 0).run();
}

/* --- Les campagnes ------------------------------------------------------

   D'où vient le visiteur, quand le référent ne le dit pas.

   Instagram n'envoie pas de référent exploitable depuis l'application :
   tout arrive en « direct », et on ne sait plus quel contenu a produit
   quelle visite. La seule façon honnête de le savoir est de le dire
   soi-même dans le lien — nishman.be/produits/?c=ig-reel-mcb — et de
   retenir l'étiquette.

   Ce qu'on garde est une ÉTIQUETTE, pas un identifiant : « ig-bio » est
   partagée par des milliers de visiteurs et ne désigne personne. C'est
   pour cela que cette mesure ne demande aucun consentement, là où un
   pixel publicitaire en exigerait un — et obligerait à réécrire la page
   Confidentialité.

   Table à part : la table des visites a une clé primaire composée, et
   lui ajouter une colonne demanderait de la reconstruire. Une table de
   plus ne coûte rien et ne met rien en péril. */

let tableCampagnes = false;

export async function preparerCampagnes(db) {
  if (tableCampagnes || !db) return;
  await db.exec(
    "CREATE TABLE IF NOT EXISTS campagnes (" +
      "jour TEXT NOT NULL, " +
      "campagne TEXT NOT NULL, " +
      "chemin TEXT NOT NULL, " +
      "vues INTEGER NOT NULL DEFAULT 0, " +
      "sessions INTEGER NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (jour, campagne, chemin))"
  );
  try {
    await db.exec("CREATE INDEX IF NOT EXISTS campagnes_jour ON campagnes (jour)");
  } catch (e) { /* l'index existe déjà */ }
  tableCampagnes = true;
}

/* L'étiquette arrive d'une adresse publique : on la réduit à ce qu'une
   étiquette peut être, et rien d'autre. Minuscules, lettres, chiffres et
   tirets, trente-deux caractères. Tout le reste est refusé — pas corrigé,
   refusé, parce qu'une étiquette approximative fausse un comptage sans
   qu'on s'en aperçoive. */
export function campagnePropre(brut) {
  const s = String(brut || "").trim().toLowerCase();
  if (!s || s.length > 32) return null;
  return /^[a-z0-9][a-z0-9-]*$/.test(s) ? s : null;
}

/* L'IDENTIFIANT DE CLIC de la pub qui a amené l'inscription (gclid de
 * Google, fbclid de Meta). Il sert à une seule chose : renvoyer plus tard
 * à Google et à Meta « ce clic a donné un salon qui commande », pour que
 * leurs algorithmes cherchent des salons qui achètent et non des gens qui
 * s'inscrivent. La page ne l'envoie qu'avec le « oui » aux cookies pub
 * (compte.js). Ici on ne garde qu'une chaîne sage, ou rien. */
const CLIC_OK = /^[A-Za-z0-9_.-]{8,255}$/;
export function clicPropre(brut) {
  const o = brut && typeof brut === "object" ? brut : {};
  const garde = (v) => { const s = String(v || "").trim(); return CLIC_OK.test(s) ? s : null; };
  return { gclid: garde(o.g), fbclid: garde(o.f) };
}

export async function noterClic(db, id, brut) {
  const { gclid, fbclid } = clicPropre(brut);
  if (!gclid && !fbclid) return;
  try { await db.exec("ALTER TABLE comptes ADD COLUMN gclid TEXT"); } catch (e) { /* déjà là */ }
  try { await db.exec("ALTER TABLE comptes ADD COLUMN fbclid TEXT"); } catch (e) { /* déjà là */ }
  try {
    await db.prepare("UPDATE comptes SET gclid = ?, fbclid = ? WHERE id = ?").bind(gclid, fbclid, id).run();
  } catch (e) { /* tant pis pour la mesure, le compte est créé */ }
}

export async function noterCampagne(db, { campagne, chemin, nouvelle }) {
  await preparerCampagnes(db);
  const jour = new Date().toISOString().slice(0, 10);
  await db.prepare(
    "INSERT INTO campagnes (jour, campagne, chemin, vues, sessions) " +
    "VALUES (?, ?, ?, 1, ?) " +
    "ON CONFLICT (jour, campagne, chemin) DO UPDATE SET " +
    "vues = vues + 1, sessions = sessions + excluded.sessions"
  ).bind(jour, campagne, chemin, nouvelle ? 1 : 0).run();
}

/* Ce que chaque campagne a amené, et où elle a déposé les visiteurs.
   Les sessions comptent plus que les vues : une session est une visite,
   une vue n'est qu'une page de plus. */
export async function lireCampagnes(db, depuis, jusqua) {
  await preparerCampagnes(db);
  const un = async (sql) => {
    const r = await db.prepare(sql).bind(depuis, jusqua).all();
    return (r && r.results) || [];
  };
  /* CE QUE LA CAMPAGNE A RAPPORTÉ, et pas seulement amené.
     Ajouté le 27/11/2026. Jusque-là ce tableau ne disait que des visites :
     on pouvait voir qu'une campagne remplissait le site sans jamais savoir
     si elle vendait. Les commandes portent désormais l'étiquette de la
     visite qui les a produites (colonne `campagne` du registre des
     paiements), ce qui permet de poser les deux côte à côte.

     La requête tolère l'absence de la colonne : une base qui n'a pas
     encore reçu l'ALTER TABLE rend simplement une liste vide, et le reste
     du tableau de bord continue de s'afficher. Un tableau de bord qui
     tombe parce qu'une colonne manque est pire qu'un tableau de bord
     incomplet. */
  let rapporte = [];
  try {
    rapporte = await un(
      "SELECT campagne, COUNT(*) AS commandes, " +
      "COALESCE(SUM(CAST(montant AS REAL)), 0) AS chiffre " +
      "FROM paiements WHERE statut = 'paye' AND campagne IS NOT NULL " +
      "AND substr(cree_le, 1, 10) BETWEEN ? AND ? " +
      "GROUP BY campagne ORDER BY chiffre DESC LIMIT 40");
  } catch (e) { rapporte = []; }

  const [parCampagne, parJour, atterrissage] = await Promise.all([
    un("SELECT campagne, SUM(vues) AS vues, SUM(sessions) AS sessions FROM campagnes " +
       "WHERE jour BETWEEN ? AND ? GROUP BY campagne ORDER BY sessions DESC, vues DESC LIMIT 40"),
    un("SELECT jour, SUM(sessions) AS sessions FROM campagnes " +
       "WHERE jour BETWEEN ? AND ? GROUP BY jour ORDER BY jour"),
    un("SELECT campagne, chemin, SUM(sessions) AS sessions FROM campagnes " +
       "WHERE jour BETWEEN ? AND ? GROUP BY campagne, chemin " +
       "ORDER BY sessions DESC LIMIT 60"),
  ]);

  /* On recolle les deux côtés sur l'étiquette. Une campagne qui a amené
     des visites sans commande garde ses zéros : c'est précisément ce
     qu'on veut voir. */
  const gains = new Map(rapporte.map((r) => [r.campagne, r]));
  const enrichi = parCampagne.map((c) => {
    const g = gains.get(c.campagne);
    return {
      ...c,
      commandes: g ? g.commandes : 0,
      chiffre: g ? Math.round(g.chiffre * 100) / 100 : 0,
    };
  });

  return { par_campagne: enrichi, par_jour: parJour, atterrissage };
}

/* --- Lecture ------------------------------------------------------------ */

/* Les noms de segment acceptés. Une liste fermée : le nom arrive d'une
   adresse publique, et il ne doit jamais atteindre le SQL autrement que
   comme une valeur liée. */
export function segmentValide(brut) {
  const s = String(brut || "").trim().toLowerCase();
  return ["accueil", "boutique", "pro", "commun"].includes(s) ? s : null;
}

/* --- Regroupement en mémoire -------------------------------------------- */

/* POURQUOI LE REGROUPEMENT N'EST PLUS FAIT EN SQL — mesuré le 18 novembre 2026.
 *
 * Chaque agrégation `GROUP BY` relisait la totalité des lignes de la
 * fenêtre. Sept agrégations par appel, six appels par chargement du
 * tableau de bord : 42 relectures des mêmes lignes, soit ~124 000 lignes
 * lues pour une base qui en contient 4 841 au total. C'était, et de
 * loin, le premier poste de consommation D1 du site.
 *
 * Une lecture brute de la fenêtre coûte ~1 700 lignes. Le regroupement
 * fait ici, en mémoire, rend exactement les mêmes nombres : les sommes
 * sont des additions d'entiers, pas des approximations. Vérifié sur huit
 * fenêtres et six dimensions, zéro écart (voir
 * `site/correction-a-mesure-2026-11-18.md` dans le coffre).
 *
 * LA SEULE DIFFÉRENCE VISIBLE, et elle est délibérée. Elle touche les
 * DEUX répartitions tronquées : `par_chemin` (25 premiers) et
 * `par_pays` (15 premiers). Quand plusieurs entrées ont le même nombre
 * de vues à la frontière de la coupe, le SQL en gardait un
 * sous-ensemble arbitraire — l'ordre de stockage des lignes, que SQLite
 * ne garantit pas et qui change dès que la table bouge. Ici le départage
 * est explicite (vues décroissantes, puis la clé par ordre
 * alphabétique), donc le classement est reproductible d'un chargement à
 * l'autre, ce que l'ancien ne garantissait pas.
 *
 * Mesuré : les entrées strictement au-dessus du seuil de coupe sont
 * exactement les mêmes qu'avant, et toutes les entrées qui permutent
 * valent exactement le seuil (au plus 4 sur les 8 fenêtres testées).
 * `par_source` et `par_appareil` ne sont pas tronqués : mêmes membres,
 * mêmes valeurs, seul l'ordre de deux ex æquo peut s'inverser.
 *
 * NE PAS « corriger » cette différence en élargissant une limite : ce
 * sont les limites qui définissent ce que la page affiche, et les
 * changer modifierait le tableau de bord pour de vrai. */

/* Regroupe des lignes brutes sur une clé, et trie. `limite` à 0 = tout.
   Le départage par la clé rend le classement stable : sans lui, deux
   chargements de la même page pourraient afficher deux listes. */
function grouper(lignes, cle, limite) {
  const par = new Map();
  for (const l of lignes) {
    const k = l[cle];
    const e = par.get(k) || { [cle]: k, vues: 0, sessions: 0 };
    e.vues += Number(l.vues || 0);
    e.sessions += Number(l.sessions || 0);
    par.set(k, e);
  }
  const sorties = [...par.values()].sort(
    (a, b) => b.vues - a.vues
           || (String(a[cle]) < String(b[cle]) ? -1 : String(a[cle]) > String(b[cle]) ? 1 : 0)
  );
  return limite > 0 ? sorties.slice(0, limite) : sorties;
}

/* Par jour, c'est la chronologie qui compte, pas le classement. */
function grouperParJour(lignes) {
  const par = new Map();
  for (const l of lignes) {
    const e = par.get(l.jour) || { jour: l.jour, vues: 0, sessions: 0 };
    e.vues += Number(l.vues || 0);
    e.sessions += Number(l.sessions || 0);
    par.set(l.jour, e);
  }
  return [...par.values()].sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0));
}

/* Les sept répartitions d'un périmètre, à partir des lignes déjà lues.
   Aucun accès à la base ici : c'est ce qui rend les trois périmètres
   gratuits une fois la fenêtre lue. */
function composer(lignes, seg) {
  const retenues = seg ? lignes.filter((l) => segmentDe(l.chemin) === seg) : lignes;
  let vues = 0, sessions = 0;
  for (const l of retenues) {
    vues += Number(l.vues || 0);
    sessions += Number(l.sessions || 0);
  }
  const parSegment = grouper(
    retenues.map((l) => ({ segment: segmentDe(l.chemin), vues: l.vues, sessions: l.sessions })),
    "segment", 0
  );
  return {
    segment: seg || "tout",
    vues,
    sessions,
    par_jour: grouperParJour(retenues),
    par_chemin: grouper(retenues, "chemin", 25),
    par_source: grouper(retenues, "source", 0),
    par_pays: grouper(retenues, "pays", 15),
    par_appareil: grouper(retenues, "appareil", 0),
    par_segment: parSegment,
  };
}

/* Combien de jours une seule lecture brute couvre.
 *
 * POURQUOI DÉCOUPER. La fenêtre peut aller jusqu'à 365 jours
 * (`JOURS_MAX` dans `api/stats.js`), et la page en lit deux : la période
 * et la précédente. Les anciennes agrégations rendaient 25 lignes quelle
 * que soit la fenêtre ; la lecture brute, elle, rend tout. Mesuré le
 * 18 novembre 2026 : 2 662 lignes pour 22 jours d'historique, soit
 * ~121 lignes par jour. À ce rythme, deux ans d'historique feraient
 * ~88 000 lignes dans une seule réponse — l'ordre de grandeur de la
 * limite de taille de réponse de D1. Aujourd'hui le problème n'existe
 * pas ; dans un an il existerait, et il se manifesterait par une page de
 * chiffres qui tombe en panne sans raison apparente.
 *
 * Découper ne change aucun nombre : regrouper des sommes est associatif,
 * et les tranches sont disjointes. Ça ne change pas non plus le nombre
 * de lignes lues — ce sont les mêmes lignes, en plusieurs réponses. */
const JOURS_PAR_TRANCHE = 62;

/* Les bornes des tranches d'une fenêtre, en jours ISO. */
function tranches(depuis, jusqua) {
  const t = [];
  const unJour = 86400000;
  let d = Date.parse(depuis + "T00:00:00Z");
  const fin = Date.parse(jusqua + "T00:00:00Z");
  if (!Number.isFinite(d) || !Number.isFinite(fin) || fin < d) return [[depuis, jusqua]];
  while (d <= fin) {
    const f = Math.min(d + (JOURS_PAR_TRANCHE - 1) * unJour, fin);
    t.push([new Date(d).toISOString().slice(0, 10), new Date(f).toISOString().slice(0, 10)]);
    d = f + unJour;
  }
  return t;
}

/* Les lignes brutes d'une fenêtre, en autant de lectures que nécessaire. */
async function lireLignes(db, depuis, jusqua) {
  await preparerMesure(db);
  const parts = tranches(depuis, jusqua);
  const lots = await Promise.all(parts.map(async ([d, f]) => {
    const r = await db.prepare(
      "SELECT jour, chemin, pays, source, appareil, vues, sessions FROM visites " +
      "WHERE jour BETWEEN ? AND ?"
    ).bind(d, f).all();
    return (r && r.results) || [];
  }));
  return lots.flat();
}

/** Une période lue UNE fois, et les trois périmètres qui en découlent.
 *
 * C'est la porte à utiliser quand on veut plusieurs périmètres de la
 * même fenêtre : la lecture brute est faite une seule fois, et les
 * découpages coûtent zéro ligne de plus. */
export async function lirePeriode(db, depuis, jusqua) {
  const lignes = await lireLignes(db, depuis, jusqua);
  return {
    tout: composer(lignes, null),
    boutique: composer(lignes, "boutique"),
    pro: composer(lignes, "pro"),
  };
}

/** Les totaux d'une période, et le détail par dimension.
 *
 * Avec un segment, tout est restreint à cette moitié du site. Sans, on
 * lit l'ensemble et la répartition par segment vient en plus.
 *
 * Garde la même signature et le même objet de retour qu'avant la
 * correction du 18 novembre : les appelants n'ont rien à changer. Pour
 * plusieurs périmètres d'une même fenêtre, préférer `lirePeriode`, qui
 * ne lit qu'une fois. */
export async function lireMesure(db, depuis, jusqua, segment) {
  return composer(await lireLignes(db, depuis, jusqua), segmentValide(segment));
}
