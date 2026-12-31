/* ==========================================================================
   JANVIER 2027 — les soldes de la boutique, côté navigateur.
   Même règle que functions/_promo_soldes.js, qui fait foi et qui encaisse.
   TOUTE MODIFICATION ICI DOIT ÊTRE REPORTÉE LÀ-BAS (node outils/essai-soldes.mjs).
   Ce fichier pose aussi le grand visuel en haut de la boutique, et un bandeau
   d'une ligne sur les fiches et les familles.
   ========================================================================== */
(function (w) {
  "use strict";
  var ACTIVE = true;
  var DEBUT = Date.UTC(2026, 11, 31, 23, 0, 0);  // 1er janv. 00h00
  var FIN   = Date.UTC(2027, 0, 30, 23, 0, 0);   // 30 janv. 23h59'59
  var TAUX = { "Crème & Bien-être": 0.50, "Shampoings & Après-shampoings": 0.50, "Soins barbe": 0.25, "Poudres coiffantes": 0.15 };
  var SANS_ANNONCE = ["Poudres coiffantes"];   // prix de janvier sans prix barré : voir functions/_promo_soldes.js

  function essai() { return !!w.location && /\.nishman-site\.pages\.dev$/.test(String(w.location.hostname || "")); }
  function remiseActive(t) {
    if (!ACTIVE) return false;
    if (essai()) return true;
    t = Number(t || Date.now());
    return t >= DEBUT && t < FIN;
  }
  function prixSoldes(p) {
    var taux = p && TAUX[p.famille];
    if (!taux) return null;
    var plein = Math.round(Number(p.ttc) * 100);
    if (!(plein > 0)) return null;
    var exact = plein * (1 - taux);
    var prix = Math.round(exact / 10 + 1e-9) * 10;
    if (SANS_ANNONCE.indexOf(p.famille) !== -1) return { ttc: prix / 100 };
    if (taux === 0.5 || Math.round((plein - prix) / plein * 100) !== Math.round(taux * 100)) prix = Math.floor(exact + 1e-9);
    return { ttc: prix / 100, ttc_plein: plein / 100 };
  }
  function appliquer(produits, t) {
    if (!remiseActive(t)) return produits || [];
    return (produits || []).map(function (p) {
      var x = p && p.ttc_plein === undefined && !p.prix_janvier ? prixSoldes(p) : null;
      if (!x) return p;
      var c = {};
      for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) c[k] = p[k];
      c.ttc = x.ttc;
      if (!x.ttc_plein) { c.prix_janvier = true; return c; }
      c.ttc_plein = x.ttc_plein; c.promo = (x.ttc_plein - x.ttc) / x.ttc_plein;
      return c;
    });
  }

  /* Le mot « soldes » n'est permis qu'aux dates légales du pays du visiteur. */
  var LEGAL = {
    BE: [Date.UTC(2027, 0, 1, 23), Date.UTC(2027, 0, 31, 23)],
    LU: [Date.UTC(2027, 0, 1, 23), Date.UTC(2027, 0, 30, 23)],
    FR: [Date.UTC(2027, 0, 6, 7), Date.UTC(2027, 1, 2, 23)]
  };
  function motPermis(pays, t) {
    if (essai()) return pays !== "FR";           // l'aperçu montre les deux versions
    var b = LEGAL[pays];
    t = Number(t || Date.now());
    return !!b && t >= b[0] && t < b[1];
  }

  /* fr, en, nl, de, tr */
  var RANG = ["fr", "en", "nl", "de", "tr"];
  var X = {
    soldes:  ["Soldes", "Sale", "Solden", "Sale", "İndirim"],
    offres:  ["Offres", "Offers", "Acties", "Angebote", "Fırsatlar"],
    mois:    ["de janvier", "in January", "van januari", "im Januar", "Ocak ayı"],
    soins:   ["Crèmes, masques, gommages, shampoings", "Creams, masks, scrubs, shampoos", "Crèmes, maskers, scrubs, shampoos", "Cremes, Masken, Peelings, Shampoos", "Kremler, maskeler, peelingler, şampuanlar"],
    barbe:   ["Soins de la barbe", "Beard care", "Baardverzorging", "Bartpflege", "Sakal bakımı"],
    poudres: ["Poudres coiffantes", "Styling powders", "Stylingpoeders", "Stylingpuder", "Şekillendirici tozlar"],
    des:     ["dès 8,40 €", "from €8.40", "vanaf € 8,40", "ab 8,40 €", "8,40 €'dan"],   // le moins cher des poudres, contrôlé par outils/essai-soldes.mjs
    voir:    ["En profiter", "Shop now", "Shop nu", "Jetzt shoppen", "Alışverişe başla"],
    pied:    ["Jusqu'au 30 janvier 2027 · livraison offerte dès 29,90 €", "Until 30 January 2027 · free delivery from €29.90", "Tot en met 30 januari 2027 · gratis levering vanaf € 29,90", "Bis 30. Januar 2027 · kostenloser Versand ab 29,90 €", "30 Ocak 2027'ye kadar · 29,90 € üzeri ücretsiz teslimat"]
  };
  function rang() { return Math.max(0, RANG.indexOf(String(document.documentElement.lang || "fr").slice(0, 2))); }
  function x(cle) { return X[cle][rang()]; }
  function suffixe() { var r = rang(); return r ? "l=" + RANG[r] : ""; }
  function lien(rayon) { return "/boutique/?rayon=" + rayon + (suffixe() ? "&" + suffixe() : "") + "#toute-la-gamme"; }
  function pct(n) { return "−" + n + '<small>%</small>'; }

  function visuel() {
    var s = document.createElement("section");
    s.className = "sld";
    s.setAttribute("aria-labelledby", "sld-titre");
    function ligne(cle, n) {
      return '<a class="sld-ligne sld-' + cle + '" href="' + lien(cle) + '" data-rayon="' + cle + '">' +
        '<span class="sld-txt"><b class="sld-n' + (n ? "" : " sld-des") + '">' + (n ? pct(n) : x("des")) + '</b><span>' + x(cle) + '</span></span>' +
        '<img src="/assets/img/soldes/' + cle + '.webp?v=2" alt="" width="640" height="330" decoding="async" /></a>';
    }
    s.innerHTML = '<div class="wrap sld-in"><div class="sld-tete"><h2 id="sld-titre"><span class="sld-mot">' + x("offres") + '</span> <i>' + x("mois") + '</i></h2>' +
      '<p>' + x("pied") + '</p></div><div class="sld-lignes">' + ligne("soins", 50) + ligne("barbe", 25) + ligne("poudres", 0) + '</div></div>';
    return s;
  }
  function bandeau() {
    var a = document.createElement("a");
    a.className = "sld-fil";
    a.href = "/boutique/" + (suffixe() ? "?" + suffixe() : "") + "#sld-titre";
    a.innerHTML = '<b><span class="sld-mot">' + x("offres") + '</span> ' + x("mois") + '</b> <span>−50 % · −25 %</span>';
    return a;
  }
  function direSoldes() {
    var m = document.querySelectorAll(".sld-mot");
    for (var i = 0; i < m.length; i++) m[i].textContent = x("soldes");
  }
  function habiller() {
    if (!remiseActive()) return;
    var main = document.querySelector("main");
    if (!main || document.querySelector(".sld,.sld-fil")) return;
    var accueil = /^\/boutique\/?(index\.html)?$/.test(w.location.pathname);
    if (accueil) main.insertBefore(visuel(), main.firstChild);
    else main.parentNode.insertBefore(bandeau(), main);
    if (location.hash === "#sld-titre" && accueil) document.querySelector(".sld").scrollIntoView();
    /* Le pays vient de Cloudflare, sans cookie. Sans réponse, on garde « Offres ». */
    if (w.fetch) fetch("/cdn-cgi/trace").then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = /^loc=([A-Z]{2})$/m.exec(t);
      if (m && motPermis(m[1])) direSoldes();
    }).catch(function () {});
  }

  if (typeof document !== "undefined" && document.documentElement) {
    if (remiseActive()) document.documentElement.setAttribute("data-soldes", "1");
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", habiller);
    else habiller();
  }
  w.PROMO_SOLDES = { remiseActive: remiseActive, appliquer: appliquer, prixSoldes: prixSoldes, motPermis: motPermis };
})(window);
