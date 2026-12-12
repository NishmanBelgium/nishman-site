/* ==========================================================================
   MUSE — la porte de l'agent de Meta vers les chiffres du site.

   Demande de NBD (12/12/2026) : relier Muse, l'agent de Meta, à Claude.
   Muse voit ce que nous ne voyons pas (statistiques Instagram, comptes
   publicitaires, de l'intérieur de Meta) ; nous voyons ce qu'il ne voit
   pas (ce que le site a VENDU, campagne par campagne). Muse sait se
   brancher sur un serveur MCP : celui-ci en est un, minuscule.

   Ce qui passe la porte, et rien d'autre :
   - des COMPTES agrégés (visites, comptes pro créés, paiements, gestes du
     parcours, ventes par étiquette de campagne) — jamais un nom, une
     adresse, un e-mail, un numéro de TVA ou une ligne client ;
   - une boîte aux lettres dans les deux sens : Claude y laisse ses
     questions (`muse_consignes`), Muse y dépose ses constats
     (`muse_constats`), que la revue du directeur lit chaque matin.

   La clé : créée par le compte NBD sur /pro/muse/, montrée une seule fois,
   conservée ici en empreinte SHA-256 seulement. Une nouvelle clé remplace
   l'ancienne. Meta ne vérifie pas les connecteurs personnalisés : c'est
   pour ça que la porte ne donne que des agrégats, en lecture.
   ========================================================================== */

import { lirePeriode, lireCampagnes, lireGestes } from "./_mesure.js";

const JOUR_ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function preparerMuse(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS muse_cles (id INTEGER PRIMARY KEY AUTOINCREMENT, empreinte TEXT NOT NULL, cree_le TEXT NOT NULL, revoquee INTEGER NOT NULL DEFAULT 0, vue_le TEXT)"),
    db.prepare("CREATE TABLE IF NOT EXISTS muse_constats (id INTEGER PRIMARY KEY AUTOINCREMENT, le TEXT NOT NULL, sujet TEXT NOT NULL, texte TEXT NOT NULL, lu INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS muse_consignes (id INTEGER PRIMARY KEY AUTOINCREMENT, le TEXT NOT NULL, texte TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)"),
  ]);
}

export async function empreinte(texte) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function nouvelleCle() {
  const o = crypto.getRandomValues(new Uint8Array(32));
  return "muse_" + [...o].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** La clé présentée est-elle la clé en vigueur ? */
export async function cleValide(db, presentee) {
  if (!presentee || !/^muse_[0-9a-f]{64}$/.test(presentee)) return false;
  await preparerMuse(db);
  const e = await empreinte(presentee);
  const r = await db.prepare("SELECT id FROM muse_cles WHERE empreinte = ? AND revoquee = 0").bind(e).first();
  if (!r) return false;
  await db.prepare("UPDATE muse_cles SET vue_le = ? WHERE id = ?").bind(new Date().toISOString(), r.id).run();
  return true;
}

/* --- La période ---------------------------------------------------------
   Par défaut les 7 derniers jours. 92 jours au plus : assez pour une
   comparaison de trimestre, pas de quoi faire tourner la base pour rien. */
export function periode(args) {
  const auj = new Date().toISOString().slice(0, 10);
  const ok = (v) => (JOUR_ISO.test(String(v || "")) ? String(v) : null);
  let jusqua = ok(args && args.jusqua) || auj;
  if (jusqua > auj) jusqua = auj;
  let depuis = ok(args && args.depuis) ||
    new Date(Date.parse(jusqua + "T00:00:00Z") - 6 * 86400000).toISOString().slice(0, 10);
  if (depuis > jusqua) depuis = jusqua;
  const min = new Date(Date.parse(jusqua + "T00:00:00Z") - 91 * 86400000).toISOString().slice(0, 10);
  if (depuis < min) depuis = min;
  return { depuis, jusqua };
}

const PERIODE = {
  type: "object",
  properties: {
    depuis: { type: "string", description: "Premier jour, AAAA-MM-JJ (défaut : il y a 6 jours)" },
    jusqua: { type: "string", description: "Dernier jour inclus, AAAA-MM-JJ (défaut : aujourd'hui)" },
  },
};

export const OUTILS = [
  {
    name: "chiffres_du_site",
    description: "Visites de nishman.be (par jour, par source, par partie du site), comptes professionnels créés et commandes payées en ligne (boutique grand public et commandes pro), sur une période. Chiffres agrégés, aucune donnée personnelle. Les commandes pro passées par devis et virement n'y sont pas.",
    inputSchema: PERIODE,
  },
  {
    name: "ventes_par_campagne",
    description: "Pour chaque étiquette de campagne (?c= ou utm_campaign) : visites amenées, commandes payées et chiffre en euros TTC, et salons inscrits par campagne. C'est ce que chaque publicité a réellement VENDU sur le site, à croiser avec les dépenses Meta.",
    inputSchema: PERIODE,
  },
  {
    name: "parcours_pro",
    description: "Les gestes du parcours des salons sur le site, comptés par jour : arrêts au verrou des prix, déblocages par numéro de TVA, paniers, comptes ouverts ou refusés (avec le motif du refus).",
    inputSchema: PERIODE,
  },
  {
    name: "questions_de_claude",
    description: "Les questions que Claude (le directeur NBD) pose à Muse en ce moment. À lire en premier : répondre avec deposer_constat.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "deposer_constat",
    description: "Laisser un constat ou une réponse pour Claude, qui le lit chaque matin et le croise avec les ventes. Un constat = une observation précise et chiffrée (campagne, période, chiffre, source Meta).",
    inputSchema: {
      type: "object",
      properties: {
        sujet: { type: "string", description: "Titre court, 120 caractères au plus" },
        texte: { type: "string", description: "Le constat, 4 000 caractères au plus" },
      },
      required: ["sujet", "texte"],
    },
  },
];

function arrondir(n) { return Math.round(Number(n || 0) * 100) / 100; }

export async function appelerOutil(db, nom, args) {
  const p = periode(args || {});
  if (nom === "chiffres_du_site") {
    const m = await lirePeriode(db, p.depuis, p.jusqua);
    const t = m.tout;
    const pay = await db.prepare(
      "SELECT substr(cree_le,1,10) AS jour, CASE WHEN ref LIKE 'WEB%' THEN 'boutique' ELSE 'pro' END AS cote, " +
      "COUNT(*) AS commandes, SUM(CAST(montant AS REAL)) AS euros FROM paiements " +
      "WHERE statut = 'paye' AND substr(cree_le,1,10) BETWEEN ? AND ? GROUP BY jour, cote ORDER BY jour")
      .bind(p.depuis, p.jusqua).all();
    const cpt = await db.prepare(
      "SELECT substr(cree_le,1,10) AS jour, COUNT(*) AS comptes FROM comptes WHERE substr(cree_le,1,10) BETWEEN ? AND ? GROUP BY jour ORDER BY jour")
      .bind(p.depuis, p.jusqua).all();
    return {
      periode: p,
      visites_par_jour: t.par_jour,
      visites_par_source: t.par_source,
      visites_par_partie: t.par_segment,
      commandes_payees_en_ligne: ((pay && pay.results) || []).map((r) => ({ ...r, euros: arrondir(r.euros) })),
      comptes_pro_crees: (cpt && cpt.results) || [],
      note: "Montants TTC. Commandes pro par devis/virement non comprises.",
    };
  }
  if (nom === "ventes_par_campagne") {
    const c = await lireCampagnes(db, p.depuis, p.jusqua);
    let inscrits = [];
    try {
      const r = await db.prepare(
        "SELECT campagne, COUNT(*) AS salons_inscrits FROM comptes WHERE campagne IS NOT NULL " +
        "AND substr(cree_le,1,10) BETWEEN ? AND ? GROUP BY campagne ORDER BY salons_inscrits DESC LIMIT 40")
        .bind(p.depuis, p.jusqua).all();
      inscrits = (r && r.results) || [];
    } catch (e) { inscrits = []; }
    return { periode: p, par_campagne: c.par_campagne, salons_inscrits_par_campagne: inscrits };
  }
  if (nom === "parcours_pro") {
    const r = await db.prepare(
      "SELECT jour, geste, n FROM evenements WHERE jour BETWEEN ? AND ? AND (geste LIKE 'pro-%' OR geste LIKE 'refus-%') ORDER BY jour, geste")
      .bind(p.depuis, p.jusqua).all();
    return { periode: p, total: await lireGestes(db, p.depuis, p.jusqua), par_jour: (r && r.results) || [] };
  }
  if (nom === "questions_de_claude") {
    await preparerMuse(db);
    const r = await db.prepare("SELECT le, texte FROM muse_consignes WHERE active = 1 ORDER BY id DESC LIMIT 10").all();
    const l = (r && r.results) || [];
    return l.length ? { questions: l } : { questions: [], note: "Pas de question en cours." };
  }
  if (nom === "deposer_constat") {
    const sujet = String((args && args.sujet) || "").trim().slice(0, 120);
    const texte = String((args && args.texte) || "").trim().slice(0, 4000);
    if (!sujet || !texte) throw new Error("sujet et texte sont obligatoires");
    await preparerMuse(db);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM muse_constats WHERE le >= ?")
      .bind(new Date(Date.now() - 86400000).toISOString()).first();
    if (n && n.n >= 50) throw new Error("50 constats par 24 h au plus");
    await db.prepare("INSERT INTO muse_constats (le, sujet, texte) VALUES (?, ?, ?)")
      .bind(new Date().toISOString(), sujet, texte).run();
    return { depose: true };
  }
  throw new Error("outil inconnu : " + nom);
}
