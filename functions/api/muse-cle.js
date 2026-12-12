/* ==========================================================================
   /api/muse-cle — la clé de Muse, réservée au compte NBD.

   GET  : l'état (une clé existe ? créée quand ? dernière utilisation ?) ;
          jamais la clé elle-même, qui n'est conservée qu'en empreinte.
   POST : crée une nouvelle clé, révoque les précédentes, et la renvoie
          UNE fois. Elle se colle dans la case sécurisée de Muse, jamais
          dans une conversation.
   ========================================================================== */

import { json, erreur, compteAdmin, origineSure } from "../_commun.js";
import { preparerMuse, nouvelleCle, empreinte } from "../_muse.js";

export async function onRequestGet({ request, env }) {
  if (!(await compteAdmin(request, env))) return erreur("Réservé au compte de NBD.", 403, "reserve");
  await preparerMuse(env.DB);
  const c = await env.DB.prepare("SELECT cree_le, vue_le FROM muse_cles WHERE revoquee = 0 ORDER BY id DESC LIMIT 1").first();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM muse_constats WHERE lu = 0").first();
  return json({ cle_active: !!c, cree_le: c ? c.cree_le : null, utilisee_le: c ? c.vue_le : null, constats_non_lus: n ? n.n : 0 });
}

export async function onRequestPost({ request, env }) {
  if (!origineSure(request)) return erreur("Origine refusée.", 403, "origine");
  if (!(await compteAdmin(request, env))) return erreur("Réservé au compte de NBD.", 403, "reserve");
  await preparerMuse(env.DB);
  const cle = nouvelleCle();
  const maintenant = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE muse_cles SET revoquee = 1 WHERE revoquee = 0"),
    env.DB.prepare("INSERT INTO muse_cles (empreinte, cree_le) VALUES (?, ?)").bind(await empreinte(cle), maintenant),
  ]);
  return json({ cle, cree_le: maintenant, adresse: new URL("/api/muse", request.url).toString() });
}
