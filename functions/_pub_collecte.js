/* ==========================================================================
   COLLECTEUR PUB — nos propres chiffres Meta et Google, gardés chez nous.

   Pourquoi : jusqu'ici, on lisait les dépenses pub par Windsor, dont l'essai
   ne garde que 30 jours d'historique. Windsor ne fait qu'appeler les API
   officielles. On fait la même chose ici, gratuitement, et l'historique reste
   dans D1 pour toujours (Meta rend jusqu'à 37 mois d'historique, Google tout).

   - Meta : l'API Marketing (insights), avec le jeton d'un utilisateur système
     « ads_read » posé par Dilhan dans le secret META_ADS_TOKEN.
   - Google : un script Google Ads (outils/google-ads-collecte.js), qui tourne
     chez Google chaque nuit et POSTe ses chiffres ici. Aucun jeton
     développeur Google à demander.

   Tables :
     pub_jour    une ligne par source, jour et campagne
     pub_termes  les termes de recherche Google, par jour
   ========================================================================== */

const META_VERSION = "v22.0";
const META_COMPTE = "act_2124182048535190"; // Nishman - ads (portefeuille « Nishman France Belgique »)

let pret = false;

export async function preparer(db) {
  if (pret) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS pub_jour (" +
      "source TEXT NOT NULL, " +        // meta | google
      "jour TEXT NOT NULL, " +          // AAAA-MM-JJ
      "campagne_id TEXT NOT NULL, " +
      "campagne TEXT, " +
      "depense REAL NOT NULL DEFAULT 0, " +
      "impressions INTEGER NOT NULL DEFAULT 0, " +
      "clics INTEGER NOT NULL DEFAULT 0, " +
      "portee INTEGER, " +              // Meta seulement (non additive)
      "inscriptions REAL, " +           // Meta : complete_registration
      "achats REAL, " +                 // Meta : purchase ; Google : conversions
      "valeur REAL, " +                 // valeur des achats déclarée par la plateforme
      "brut TEXT, " +                   // ce que l'API a rendu, en JSON, pour relire plus tard
      "releve_le TEXT NOT NULL, " +
      "PRIMARY KEY (source, jour, campagne_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS pub_termes (" +
      "jour TEXT NOT NULL, " +
      "campagne TEXT NOT NULL, " +
      "terme TEXT NOT NULL, " +
      "depense REAL NOT NULL DEFAULT 0, " +
      "clics INTEGER NOT NULL DEFAULT 0, " +
      "conversions REAL NOT NULL DEFAULT 0, " +
      "releve_le TEXT NOT NULL, " +
      "PRIMARY KEY (jour, campagne, terme))"),
  ]);
  pret = true;
}

const nombre = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function action(liste, ...types) {
  if (!Array.isArray(liste)) return null;
  let total = 0, vu = false;
  for (const a of liste) if (types.includes(a.action_type)) { total += nombre(a.value); vu = true; }
  return vu ? total : null;
}

async function ecrireParPaquets(db, requetes) {
  for (let i = 0; i < requetes.length; i += 50) await db.batch(requetes.slice(i, i + 50));
}

/* --- Meta ---------------------------------------------------------------- */

export async function collecterMeta(env, depuis, jusqua) {
  const jeton = String(env.META_ADS_TOKEN || "").trim();
  if (!jeton) return { source: "meta", lignes: 0, note: "META_ADS_TOKEN absent : rien relevé" };
  const params = new URLSearchParams({
    level: "campaign",
    time_increment: "1",
    time_range: JSON.stringify({ since: depuis, until: jusqua }),
    fields: "campaign_id,campaign_name,spend,impressions,clicks,reach,actions,action_values",
    limit: "500",
  });
  let url = `https://graph.facebook.com/${META_VERSION}/${META_COMPTE}/insights?${params}`;
  const lignes = [];
  for (let page = 0; url && page < 40; page++) {
    // Le jeton part dans l'en-tête, jamais dans une adresse qui pourrait être journalisée.
    const r = await fetch(url, { headers: { authorization: `Bearer ${jeton}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error("Meta : " + ((j.error && j.error.message) || r.status));
    for (const d of j.data || []) lignes.push(d);
    url = j.paging && j.paging.next ? j.paging.next.replace(/([?&])access_token=[^&]*&?/, "$1") : null;
  }
  const maintenant = new Date().toISOString();
  const db = env.DB;
  await preparer(db);
  await ecrireParPaquets(db, lignes.map((d) => db.prepare(
    "INSERT OR REPLACE INTO pub_jour (source, jour, campagne_id, campagne, depense, impressions, clics, portee, " +
    "inscriptions, achats, valeur, brut, releve_le) VALUES ('meta', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
    d.date_start, String(d.campaign_id), d.campaign_name || null,
    nombre(d.spend), Math.round(nombre(d.impressions)), Math.round(nombre(d.clicks)),
    d.reach != null ? Math.round(nombre(d.reach)) : null,
    action(d.actions, "complete_registration", "offsite_conversion.fb_pixel_complete_registration"),
    action(d.actions, "purchase", "offsite_conversion.fb_pixel_purchase"),
    action(d.action_values, "purchase", "offsite_conversion.fb_pixel_purchase"),
    JSON.stringify({ actions: d.actions || [], action_values: d.action_values || [] }).slice(0, 8000),
    maintenant)));
  return { source: "meta", lignes: lignes.length, depuis, jusqua };
}

/* --- Google (reçu du script Google Ads) ---------------------------------- */

export async function enregistrerGoogle(env, corps) {
  const db = env.DB;
  await preparer(db);
  const maintenant = new Date().toISOString();
  const jour = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : null;
  const campagnes = (Array.isArray(corps.campagnes) ? corps.campagnes : []).filter((c) => jour(c.jour) && c.campagne_id);
  const termes = (Array.isArray(corps.termes) ? corps.termes : []).filter((t) => jour(t.jour) && t.terme);
  await ecrireParPaquets(db, campagnes.map((c) => db.prepare(
    "INSERT OR REPLACE INTO pub_jour (source, jour, campagne_id, campagne, depense, impressions, clics, portee, " +
    "inscriptions, achats, valeur, brut, releve_le) VALUES ('google', ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?)").bind(
    c.jour, String(c.campagne_id), String(c.campagne || "").slice(0, 200),
    nombre(c.depense), Math.round(nombre(c.impressions)), Math.round(nombre(c.clics)),
    nombre(c.conversions), nombre(c.valeur), maintenant)));
  await ecrireParPaquets(db, termes.map((t) => db.prepare(
    "INSERT OR REPLACE INTO pub_termes (jour, campagne, terme, depense, clics, conversions, releve_le) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?)").bind(
    t.jour, String(t.campagne || "").slice(0, 200), String(t.terme).slice(0, 300),
    nombre(t.depense), Math.round(nombre(t.clics)), nombre(t.conversions), maintenant)));
  return { source: "google", campagnes: campagnes.length, termes: termes.length };
}

/* --- Lecture -------------------------------------------------------------- */

// Une recherche « de marque » est une recherche de gens qui nous connaissent déjà.
// Fautes de frappe vues dans les termes réels de décembre 2026 : nish man, nichman, nosh man.
const MARQUE = "(lower(terme) LIKE '%nish%' OR lower(terme) LIKE '%nich%' OR lower(terme) LIKE '%nosh man%')";

export async function resume(env, depuis, jusqua) {
  const db = env.DB;
  await preparer(db);
  const parMois = await db.prepare(
    "SELECT substr(jour,1,7) mois, source, ROUND(SUM(depense),2) depense, SUM(clics) clics, " +
    "ROUND(SUM(inscriptions),1) inscriptions, ROUND(SUM(achats),1) achats FROM pub_jour " +
    "WHERE jour BETWEEN ? AND ? GROUP BY 1,2 ORDER BY 1,2").bind(depuis, jusqua).all();
  const marque = await db.prepare(
    `SELECT CASE WHEN ${MARQUE} THEN 'marque' ELSE 'hors marque' END type, ROUND(SUM(depense),2) depense, ` +
    "SUM(clics) clics, ROUND(SUM(conversions),1) conversions FROM pub_termes WHERE jour BETWEEN ? AND ? GROUP BY 1")
    .bind(depuis, jusqua).all();
  const dernier = await db.prepare("SELECT source, MAX(jour) jour, MAX(releve_le) releve_le FROM pub_jour GROUP BY 1").all();
  return { depuis, jusqua, par_mois: parMois.results, google_marque: marque.results, dernier_releve: dernier.results };
}
