/* ==========================================================================
   /api/muse — serveur MCP (HTTP « streamable », réponses JSON) pour Muse.

   Protocole : JSON-RPC 2.0, une requête POST par message. On répond en
   JSON simple (le transport l'autorise) : initialize, tools/list,
   tools/call, ping ; les notifications reçoivent 202 sans corps.
   Authentification : en-tête Authorization: Bearer <clé>. La clé se crée
   sur /pro/muse/ (compte NBD). Voir functions/_muse.js.
   ========================================================================== */

import { cleValide, OUTILS, appelerOutil } from "../_muse.js";

const VERSION_PROTOCOLE = "2025-06-18";

function reponse(corps, statut = 200) {
  return new Response(corps === null ? null : JSON.stringify(corps), {
    status: statut,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

const rpcErreur = (id, code, message) => ({ jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } });

async function traiter(env, msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcErreur(msg && msg.id, -32600, "requête invalide");
  const id = msg.id;
  if (id === undefined) return null; // notification
  switch (msg.method) {
    case "initialize":
      return { jsonrpc: "2.0", id, result: {
        protocolVersion: (msg.params && msg.params.protocolVersion) || VERSION_PROTOCOLE,
        capabilities: { tools: {} },
        serverInfo: { name: "nishman-chiffres", version: "1.0.0" },
        instructions: "Chiffres agrégés de nishman.be (NBD Distribution, importateur officiel NISHMAN pour la Belgique, la France et le Luxembourg). Lis d'abord questions_de_claude. Croise ventes_par_campagne avec les dépenses des comptes publicitaires Meta, puis dépose tes constats avec deposer_constat : Claude les lit chaque matin.",
      } };
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: OUTILS } };
    case "tools/call": {
      const nom = msg.params && msg.params.name;
      if (!OUTILS.some((o) => o.name === nom)) return rpcErreur(id, -32602, "outil inconnu");
      try {
        const r = await appelerOutil(env.DB, nom, (msg.params && msg.params.arguments) || {});
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r } };
      } catch (e) {
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(e && e.message || e) }], isError: true } };
      }
    }
    default:
      return rpcErreur(id, -32601, "méthode inconnue : " + msg.method);
  }
}

export async function onRequestPost({ request, env }) {
  const auth = request.headers.get("authorization") || "";
  const cle = auth.replace(/^Bearer\s+/i, "").trim();
  if (!(await cleValide(env.DB, cle))) {
    return new Response(JSON.stringify({ erreur: "clé absente ou invalide" }), {
      status: 401, headers: { "content-type": "application/json", "www-authenticate": 'Bearer realm="nishman-muse"' } });
  }
  let corps;
  try { corps = await request.json(); } catch (e) { return reponse(rpcErreur(null, -32700, "JSON illisible"), 400); }
  if (Array.isArray(corps)) {
    const r = (await Promise.all(corps.map((m) => traiter(env, m)))).filter(Boolean);
    return r.length ? reponse(r) : reponse(null, 202);
  }
  const r = await traiter(env, corps);
  return r ? reponse(r) : reponse(null, 202);
}

export async function onRequestGet() {
  return new Response(JSON.stringify({ erreur: "serveur MCP : POST seulement" }), {
    status: 405, headers: { "content-type": "application/json", allow: "POST" } });
}
