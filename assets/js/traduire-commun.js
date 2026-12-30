/* La traduction des textes de la boutique, côté serveur (fiches, familles) comme
   dans le navigateur (commande). Le français affiché sert de clé dans
   traductions.json ; ce qui n'y est pas reste en français. {x} et {y} valent
   n'importe quelle valeur. Aucun prix, aucun calcul ne passe ici. */
const RANG = ["en", "nl", "de", "tr"];
const propre = (s) => String(s).replace(/[\s ]+/g, " ").trim();
export function traducteur(dico, l) {
  const r = RANG.indexOf(l);
  if (r < 0 || !dico) return (s) => s;
  const net = {}, motifs = [];
  for (const k in dico) {
    const c = propre(k);
    if (/\{[xy]\}/.test(c)) motifs.push([new RegExp("^" + c.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{([xy])\}/g, "(?<$1>.+?)") + "$"), dico[k][r]]);
    else net[c] = dico[k][r];
  }
  return function t(s) {
    const c = propre(s);
    if (!c) return s;
    let v = Object.prototype.hasOwnProperty.call(net, c) ? net[c] : null;
    if (v == null) for (const [m, w] of motifs) {
      const x = c.match(m);
      if (x) { v = w.replace(/\{([xy])\}/g, (_, n) => t(x.groups[n])); break; }
    }
    return v == null ? s : (/^\s/.test(s) && !/^[.,]/.test(v) ? " " : "") + v + (/\s$/.test(s) ? " " : "");
  };
}
const lire = (s) => s.replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const ecrire = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/* Une page rendue par le serveur : seulement le corps, jamais les scripts. */
export function traduireHtml(html, t, l) {
  const d = html.indexOf("<body");
  if (d < 0) return html;
  const corps = html.slice(d).replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]+>|[^<]+/g, (m) => {
    if (m[0] !== "<") { const s = lire(m), v = t(s); return v === s ? m : ecrire(v); }
    if (/^<(script|style|!--)/.test(m)) return m;
    return m.replace(/ (aria-label|placeholder|title)="([^"]*)"/g, (a, n, v) => ` ${n}="${ecrire(t(lire(v)))}"`)
      .replace(/ href="(\/boutique\/[^"?#]*)(#[^"]*)?"/g, (a, u, h) => ` href="${u}?l=${l}${h || ""}"`);
  });
  return html.slice(0, d) + corps;
}
