/* Traduit dans le navigateur une page écrite en français : la commande, le
   bandeau de consentement, le pied de page. Ne lit et n'écrit que du texte
   affiché : ni prix, ni panier, ni formulaire. En cas de souci, la page reste
   en français. */
(function () {
  "use strict";
  var l = "";
  try { l = (new URLSearchParams(location.search).get("l") || "").toLowerCase(); } catch (e) {}
  if (!l && !document.querySelector("[data-page-fr]")) try { l = localStorage.getItem("nishman-lang") || ""; } catch (e) {}
  if (["en", "nl", "de", "tr"].indexOf(l) < 0) return;
  Promise.all([import("/assets/js/traduire-commun.js?v=1"),
    fetch("/assets/data/traductions.json?v=5").then(function (r) { return r.json(); })]).then(function (o) {
    var t = o[0].traducteur(o[1], l), A = ["placeholder", "aria-label"];
    function noeud(n) {
      if (n.nodeType === 3) {
        var p = n.parentNode && n.parentNode.nodeName;
        if (p === "SCRIPT" || p === "STYLE") return;
        var v = t(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v;
      } else if (n.nodeType === 1) {
        A.forEach(function (a) { var x = n.getAttribute(a); if (x) { var y = t(x); if (y !== x) n.setAttribute(a, y); } });
        for (var c = n.firstChild; c; c = c.nextSibling) noeud(c);
      }
    }
    document.documentElement.lang = l;
    noeud(document.body);
    new MutationObserver(function (L) {
      L.forEach(function (m) { if (m.type === "characterData") noeud(m.target); else m.addedNodes.forEach(noeud); });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }).catch(function () { /* la page reste en français */ });
})();
