/* ==========================================================================
   OFFRE PRO DE JANVIER 2027 — côté navigateur : la jauge des trois paliers
   dans le panier du catalogue, le bandeau du catalogue, et ce que la page de
   commande montre des produits offerts.

   CE FICHIER NE DÉCIDE RIEN. Le serveur fait foi (functions/_offre_janvier.js) :
   il recalcule les seuils, choisit le parfum par défaut, vérifie les choix et
   écrit seul les lignes à 0 €. Ce qui est écrit ici ne sert qu'à l'affichage
   — mais les deux doivent dire la même chose. TOUTE MODIFICATION ICI DOIT
   ÊTRE REPORTÉE CÔTÉ SERVEUR (seuils, dates, listes et leur ordre).

   Tout s'éteint seul le 31 janvier 2027 à 23h59'59. Sur une adresse de
   prévisualisation (*.nishman-site.pages.dev), l'offre est ouverte en avance
   pour être regardée, comme côté serveur.
   ========================================================================== */

(function (w) {
  "use strict";

  var ACTIVE = true;
  var DEBUT = Date.UTC(2026, 11, 31, 23, 0, 0);  // 1er janv. 2027 00h00, Bruxelles
  var FIN   = Date.UTC(2027, 0, 31, 23, 0, 0);   // 31 janv. 2027 23h59'59
  var PIECES = 12;
  var IMAGES = "/assets/img/products/";
  var CLE_CHOIX = "nishman_cadeaux_janvier";

  // Même ordre que le serveur : le premier est le parfum offert par défaut.
  var PALIERS = [
    { seuil: 300, cle: "cologne", liste: [
      ["8682035082736", "N°03 Nesly"], ["8682035080176", "N°05 Volcano"], ["8684736674920", "N°17 Soleil"],
      ["8684736674906", "N°15 Blackcurrant"], ["8682035083733", "N°10 Amber"], ["8682035088141", "N°02 Storm"],
      ["8684736674937", "N°18 Vanilla"], ["8682035088004", "N°00 Northern Lights"], ["8682035083726", "N°09 Marine"],
      ["8684736674883", "N°13 Cedarwood"], ["8682035082002", "N°04 Lemon"], ["8682035084556", "N°12 SpaceX"],
      ["8682035083719", "N°08 Sun Sense"], ["8684736674890", "N°14 Patchouli"], ["8682035083740", "N°11 Leader"],
      ["8684736676047", "N°19 Sea Salt"], ["8684736674913", "N°16 Olympic"], ["8682035083696", "N°06 Aqua d'Asil"],
      ["8682035088134", "N°01 Antarctica"], ["8682035083702", "N°07 Gold One"] ] },
    { seuil: 500, cle: "poudre", liste: [
      ["8684736673350", "Milky"], ["8684736670991", "GumGum P1"], ["8684736671011", "Flaming P1"],
      ["8684736671028", "Fresh Look P1"], ["8684736673572", "Sea Salt X5"], ["8682035088851", "Light Control P1"],
      ["8684736671004", "Sport P1"] ] },
    { seuil: 700, cle: "aqua", liste: [
      ["8682035088158", "02 Sport"], ["8682035088455", "01 GumGum"], ["8682035088516", "09 Cola"],
      ["8682035088493", "06 Mystic Gummy"], ["8682035088509", "07 Gold One"], ["8682035088486", "05 Keratin"],
      ["8682035088462", "03 Flaming"], ["8684736673336", "Milky"], ["8682035088479", "04 Rugby"] ] },
  ];

  var T = {
    fr: {
      produit: { cologne: "eaux de Cologne", poudre: "poudres coiffantes", aqua: "Aqua Wax" },
      titre: "Offre pro de janvier",
      bandeau: "Janvier : jusqu'à 36 produits offerts sur votre commande",
      paliers: "Dès 300 € HT : 12 eaux de Cologne · dès 500 € : + 12 poudres coiffantes · dès 700 € : + 12 Aqua Wax",
      ajoutes: "Ajoutés automatiquement à votre commande, parfum au choix.",
      manque: function (m, n, p) { return "Plus que " + m + " HT pour recevoir " + n + " " + p + " offertes"; },
      gagne: function (n, p, parfum) { return n + " " + p + " offertes · " + parfum; },
      tout: "Les trois cadeaux de janvier sont gagnés",
      changer: "Changer le parfum",
      choisir: function (p) { return "Parfum de vos " + PIECES + " " + p + " offertes :"; },
      ligne: "Offert — offre pro de janvier",
      offert: "Offert",
      completer: "Compléter mon panier",
      stock: "Ce parfum n'est plus disponible en quantité suffisante : choisissez-en un autre.",
    },
    nl: {
      produit: { cologne: "eau de colognes", poudre: "stylingpoeders", aqua: "Aqua Wax" },
      titre: "Pro-actie januari",
      bandeau: "Januari: tot 36 gratis producten bij uw bestelling",
      paliers: "Vanaf € 300 excl. btw: 12 eau de colognes · vanaf € 500: + 12 stylingpoeders · vanaf € 700: + 12 Aqua Wax",
      ajoutes: "Automatisch toegevoegd aan uw bestelling, geur naar keuze.",
      manque: function (m, n, p) { return "Nog " + m + " excl. btw voor " + n + " gratis " + p; },
      gagne: function (n, p, parfum) { return n + " gratis " + p + " · " + parfum; },
      tout: "De drie geschenken van januari zijn binnen",
      changer: "Geur wijzigen",
      choisir: function (p) { return "Geur van uw " + PIECES + " gratis " + p + ":"; },
      ligne: "Gratis — pro-actie januari",
      offert: "Gratis",
      completer: "Mijn mandje aanvullen",
      stock: "Deze geur is niet meer voldoende beschikbaar: kies een andere.",
    },
    en: {
      produit: { cologne: "colognes", poudre: "styling powders", aqua: "Aqua Wax" },
      titre: "January pro offer",
      bandeau: "January: up to 36 free products with your order",
      paliers: "From €300 excl. VAT: 12 colognes · from €500: + 12 styling powders · from €700: + 12 Aqua Wax",
      ajoutes: "Added to your order automatically, scent of your choice.",
      manque: function (m, n, p) { return "Only " + m + " excl. VAT left to get " + n + " free " + p; },
      gagne: function (n, p, parfum) { return n + " free " + p + " · " + parfum; },
      tout: "All three January gifts unlocked",
      changer: "Change scent",
      choisir: function (p) { return "Scent of your " + PIECES + " free " + p + ":"; },
      ligne: "Free — January pro offer",
      offert: "Free",
      completer: "Add to my basket",
      stock: "This scent is no longer available in sufficient quantity: please pick another.",
    },
  };

  function langue() {
    var l = "";
    try { l = w.localStorage.getItem("nishman-lang") || ""; } catch (e) { /* stockage refusé */ }
    if (!T[l]) l = String(document.documentElement.lang || "fr").slice(0, 2).toLowerCase();
    return T[l] ? l : (l === "de" || l === "tr" ? "en" : "fr");
  }
  function t() { return T[langue()]; }

  function essai() { return /\.nishman-site\.pages\.dev$/.test(String(w.location.hostname || "")); }
  function ouverte() {
    if (!ACTIVE) return false;
    if (essai()) return true;
    var n = Date.now();
    return n >= DEBUT && n < FIN;
  }

  function echapper(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function euros(n) { return Number(n).toFixed(2).replace(".", ",") + " €"; }

  function palier(cle) { for (var i = 0; i < PALIERS.length; i++) if (PALIERS[i].cle === cle) return PALIERS[i]; return null; }
  function dansListe(p, ean) { for (var i = 0; i < p.liste.length; i++) if (p.liste[i][0] === ean) return p.liste[i]; return null; }

  var memoire = {};
  function lire() {
    var o = {};
    try { o = JSON.parse(w.localStorage.getItem(CLE_CHOIX) || "{}") || {}; } catch (e) { o = {}; }
    for (var k in memoire) if (Object.prototype.hasOwnProperty.call(memoire, k)) o[k] = memoire[k];
    return o;
  }
  /** Le parfum retenu pour un palier : le choix du client, sinon le premier de la liste. */
  function retenu(p) {
    var c = lire()[p.cle];
    return dansListe(p, c) || p.liste[0];
  }
  /** Ce que la commande envoie au serveur : les choix explicites, séparés par des virgules. */
  function choix() {
    var o = lire(), out = [];
    PALIERS.forEach(function (p) { if (dansListe(p, o[p.cle])) out.push(o[p.cle]); });
    return out.join(",");
  }
  var abonnes = [];
  function retenir(cle, ean) {
    var p = palier(cle);
    if (!p || !dansListe(p, ean)) return;
    var o = lire(); o[cle] = ean; memoire[cle] = ean;
    try { w.localStorage.setItem(CLE_CHOIX, JSON.stringify(o)); } catch (e) { /* navigation privée */ }
    abonnes.forEach(function (f) { try { f(); } catch (e) { /* un abonné ne casse pas les autres */ } });
  }
  function oublier() {
    memoire = {};
    try { w.localStorage.removeItem(CLE_CHOIX); } catch (e) { /* rien */ }
  }

  /* La jauge : trois crans (300, 500, 700), remplie jusqu'au total HT. */
  function jauge(total) {
    var max = 700, part = Math.max(3, Math.min(100, Math.round((total / max) * 100)));
    return '<span class="janv-jauge" aria-hidden="true"><span class="janv-jauge-plein" style="width:' + part + '%"></span>'
      + PALIERS.map(function (p) {
          return '<span class="janv-cran' + (total >= p.seuil ? " est-atteint" : "") + '" style="left:'
            + Math.round((p.seuil / max) * 100) + '%"><span>' + p.seuil + "</span></span>";
        }).join("") + "</span>";
  }

  /**
   * Le bloc du tiroir de sélection du catalogue, posé sous le total HT.
   * Il dit ce qui est gagné et ce qui manque pour le palier suivant.
   */
  function poserDansTiroir(liste, total) {
    if (!liste || !ouverte() || !(total > 0)) return;
    var x = t(), gagnes = [], prochain = null;
    PALIERS.forEach(function (p) {
      if (total >= p.seuil) gagnes.push(p);
      else if (!prochain) prochain = p;
    });
    var html = '<div class="janv-tiroir">'
      + '<span class="janv-titre">' + echapper(x.titre) + "</span>"
      + jauge(total)
      + (prochain
          ? '<span class="janv-manque">' + echapper(x.manque(euros(prochain.seuil - total), PIECES, x.produit[prochain.cle])) + "</span>"
          : '<span class="janv-manque est-fini">' + echapper(x.tout) + "</span>")
      + gagnes.map(function (p) {
          var r = retenu(p);
          return '<span class="janv-gagne"><img src="' + IMAGES + r[0] + '.webp" alt="" width="32" height="32" loading="lazy" />'
            + "<span>" + echapper(x.gagne(PIECES, x.produit[p.cle], r[1])) + '</span><span class="janv-zero">0,00 €</span></span>';
        }).join("")
      + "</div>";
    liste.insertAdjacentHTML("beforeend", html);
  }

  /* ── Le bandeau du catalogue ───────────────────────────────────────── */

  function bandeau() {
    var x = t();
    var s = document.createElement("section");
    s.className = "janv-bandeau";
    s.setAttribute("aria-label", x.titre);
    s.innerHTML = '<p class="janv-bandeau-sur">' + echapper(x.titre) + "</p>"
      + '<p class="janv-bandeau-titre">' + echapper(x.bandeau) + "</p>"
      + '<p class="janv-bandeau-paliers">' + echapper(x.paliers) + "</p>"
      + '<p class="janv-bandeau-note">' + echapper(x.ajoutes) + "</p>";
    return s;
  }

  function habiller() {
    if (!ouverte()) return;
    document.querySelectorAll("[data-janvier]").forEach(function (hote) {
      if (hote.getAttribute("data-janvier") === "catalogue" && !hote.firstChild) hote.appendChild(bandeau());
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", habiller);
  else habiller();

  w.NishmanJanvier = {
    PALIERS: PALIERS,
    PIECES: PIECES,
    ouverte: ouverte,
    choix: choix,
    retenir: retenir,
    oublier: oublier,
    surChoix: function (f) { if (typeof f === "function") abonnes.push(f); },
    poserDansTiroir: poserDansTiroir,
    textes: t,
    image: function (ean) { return IMAGES + ean + ".webp"; },
    echapper: echapper,
  };
})(window);
