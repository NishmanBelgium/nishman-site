/* ==========================================================================
   /api/pub-collecte — voir `_pub_collecte.js` pour le pourquoi.

   POST ?cle=…  corps {campagnes:[…], termes:[…]}
        Appelé chaque nuit par le script Google Ads. Enregistre les chiffres
        Google, puis relève Meta sur les 7 derniers jours (Meta corrige ses
        chiffres plusieurs jours après coup).
   POST ?cle=…&meta_depuis=AAAA-MM-JJ
        Rattrapage de l'historique Meta (par tranches de 31 jours).
   GET  ?cle=…&depuis=…&jusqua=…
        Le résumé : dépense par mois et par source, part de la marque dans
        Google, date du dernier relevé.

   Le secret CLE_PUB_COLLECTE protège l'écriture et la lecture.
   ========================================================================== */

import { json, erreur } from "../_commun.js";
import { collecterMeta, enregistrerGoogle, resume } from "../_pub_collecte.js";

function egal(a, b) {
  const x = String(a || ""), y = String(b || "");
  if (!x || !y || x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

function autorise(request, env) {
  const attendu = String((env && env.CLE_PUB_COLLECTE) || "").trim();
  const recu = new URL(request.url).searchParams.get("cle") || request.headers.get("x-cle") || "";
  return attendu && egal(recu, attendu);
}

const jourIso = (d) => d.toISOString().slice(0, 10);
const date = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : null;

export async function onRequestPost({ request, env }) {
  if (!autorise(request, env)) return erreur("Accès refusé.", 403);
  const url = new URL(request.url);
  const rendu = {};
  try {
    const corps = await request.json().catch(() => ({}));
    if (Array.isArray(corps.campagnes) || Array.isArray(corps.termes)) rendu.google = await enregistrerGoogle(env, corps);

    const aujourdhui = new Date();
    const depuisDemande = date(url.searchParams.get("meta_depuis"));
    if (depuisDemande) {
      rendu.meta = [];
      let debut = new Date(depuisDemande + "T00:00:00Z");
      while (debut <= aujourdhui && rendu.meta.length < 40) {
        const fin = new Date(Math.min(debut.getTime() + 30 * 86400000, aujourdhui.getTime()));
        rendu.meta.push(await collecterMeta(env, jourIso(debut), jourIso(fin)));
        debut = new Date(fin.getTime() + 86400000);
      }
    } else {
      rendu.meta = await collecterMeta(env, jourIso(new Date(aujourdhui.getTime() - 7 * 86400000)), jourIso(aujourdhui));
    }
    return json({ ok: true, ...rendu });
  } catch (e) {
    return json({ ok: false, erreur: String((e && e.message) || e), ...rendu }, 503); // 503 et non 502 : Cloudflare remplace le corps des 502 (voir api/_middleware.js)
  }
}

export async function onRequestGet({ request, env }) {
  if (!autorise(request, env)) return erreur("Accès refusé.", 403);
  const url = new URL(request.url);
  const jusqua = date(url.searchParams.get("jusqua")) || jourIso(new Date());
  const depuis = date(url.searchParams.get("depuis")) || "2026-08-01";
  try { return json(await resume(env, depuis, jusqua)); }
  catch (e) { return json({ erreur: String((e && e.message) || e) }, 503); }
}
