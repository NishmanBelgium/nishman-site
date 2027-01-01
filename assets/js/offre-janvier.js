/* ==========================================================================
   OFFRE PRO DE JANVIER 2027 — côté navigateur : une barre de progression
   par palier (bandeau du catalogue, barre flottante, panier) et ce que la page de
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
      ajoutes: "Choisissez une sorte par palier : vos 12 pièces s'ajoutent toutes seules à la commande.",
      manque: function (m, n, p) { return "Plus que " + m + " HT pour recevoir " + n + " " + p + " offertes"; },
      gagne: function (n, p, parfum) { return n + " " + p + " offertes · " + parfum; },
      tout: "Les trois cadeaux de janvier sont gagnés",
      changer: "Changer le parfum",
      choisir: function (p) { return "Parfum de vos " + PIECES + " " + p + " offertes :"; },
      ligne: "Offert — offre pro de janvier",
      offert: "Offert",
      seuil: function (n) { return "Dès " + n + " € HT"; },
      reste: function (m) { return "encore " + m; },
      sorte: "Votre sorte",
      epuise: "épuisé",
      completer: "Compléter mon panier",
      stock: "Ce parfum n'est plus disponible en quantité suffisante : choisissez-en un autre.",
    },
    nl: {
      produit: { cologne: "eau de colognes", poudre: "stylingpoeders", aqua: "Aqua Wax" },
      titre: "Pro-actie januari",
      bandeau: "Januari: tot 36 gratis producten bij uw bestelling",
      paliers: "Vanaf € 300 excl. btw: 12 eau de colognes · vanaf € 500: + 12 stylingpoeders · vanaf € 700: + 12 Aqua Wax",
      ajoutes: "Kies één soort per drempel: uw 12 stuks worden automatisch aan de bestelling toegevoegd.",
      manque: function (m, n, p) { return "Nog " + m + " excl. btw voor " + n + " gratis " + p; },
      gagne: function (n, p, parfum) { return n + " gratis " + p + " · " + parfum; },
      tout: "De drie geschenken van januari zijn binnen",
      changer: "Geur wijzigen",
      choisir: function (p) { return "Geur van uw " + PIECES + " gratis " + p + ":"; },
      ligne: "Gratis — pro-actie januari",
      offert: "Gratis",
      seuil: function (n) { return "Vanaf € " + n + " excl. btw"; },
      reste: function (m) { return "nog " + m; },
      sorte: "Uw soort",
      epuise: "uitverkocht",
      completer: "Mijn mandje aanvullen",
      stock: "Deze geur is niet meer voldoende beschikbaar: kies een andere.",
    },
    en: {
      produit: { cologne: "colognes", poudre: "styling powders", aqua: "Aqua Wax" },
      titre: "January pro offer",
      bandeau: "January: up to 36 free products with your order",
      paliers: "From €300 excl. VAT: 12 colognes · from €500: + 12 styling powders · from €700: + 12 Aqua Wax",
      ajoutes: "Pick one variety per tier: your 12 pieces are added to the order automatically.",
      manque: function (m, n, p) { return "Only " + m + " excl. VAT left to get " + n + " free " + p; },
      gagne: function (n, p, parfum) { return n + " free " + p + " · " + parfum; },
      tout: "All three January gifts unlocked",
      changer: "Change scent",
      choisir: function (p) { return "Scent of your " + PIECES + " free " + p + ":"; },
      ligne: "Free — January pro offer",
      offert: "Free",
      seuil: function (n) { return "From €" + n + " excl. VAT"; },
      reste: function (m) { return m + " to go"; },
      sorte: "Your pick",
      epuise: "sold out",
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

  /* Une barre par palier (demande de Dilhan, 1/01/2027) : la première se remplit
     de 0 à 300 € HT, la deuxième de 300 à 500, la troisième de 500 à 700. Ce que
     le palier offre est écrit à côté de sa barre, avec la photo du produit.
     `total` null (prix verrouillés, panier vide) : les barres restent vides. */
  function part(i, total) {
    var bas = i ? PALIERS[i - 1].seuil : 0, haut = PALIERS[i].seuil;
    return Math.max(0, Math.min(1, ((Number(total) || 0) - bas) / (haut - bas)));
  }
  function barre(i, total) {
    // Jamais pleine avant le seuil exact : 99 % au plus.
    var p = part(i, total), l = p >= 1 ? 100 : Math.min(99, Math.round(p * 100));
    return '<span class="janv-barre"><span style="width:' + l + '%"></span></span>';
  }
  function prochainDe(total) {
    for (var i = 0; i < PALIERS.length; i++) if ((Number(total) || 0) < PALIERS[i].seuil) return PALIERS[i];
    return null;
  }
  /* Une seule sorte par palier : un menu, rien d'autre. Le choix est gardé et
     repris tel quel à la commande ; le serveur vérifie encore le stock. */
  var dispo = function () { return true; };
  function menu(p) {
    var x = t(), r = retenu(p);
    return '<label class="janv-choix"><span class="janv-choix-lib">' + echapper(x.sorte) + "</span>"
      + '<select data-janv-choix="' + p.cle + '" aria-label="' + echapper(x.choisir(x.produit[p.cle])) + '">'
      + p.liste.map(function (l) {
          var ok = dispo(l[0]);
          return '<option value="' + l[0] + '"' + (l[0] === r[0] ? " selected" : "") + (ok ? "" : " disabled") + ">"
            + echapper(l[1] + (ok ? "" : " — " + x.epuise)) + "</option>";
        }).join("") + "</select></label>";
  }
  document.addEventListener("change", function (e) {
    var s = e.target && e.target.getAttribute && e.target.getAttribute("data-janv-choix");
    if (!s) return;
    retenir(s, e.target.value);
    maj(dernier);
  });
  function etapes(total, avecMenu) {
    var x = t(), suivant = prochainDe(total);
    return '<span class="janv-etapes">' + PALIERS.map(function (p, i) {
      var atteint = (Number(total) || 0) >= p.seuil;
      return '<span class="janv-etape' + (atteint ? " est-atteinte" : (total > 0 && p === suivant ? " est-en-cours" : "")) + '">'
        + '<img src="' + IMAGES + retenu(p)[0] + '.webp" alt="" width="40" height="40" loading="lazy" />'
        + '<span class="janv-etape-txt"><b>' + echapper(x.seuil(p.seuil)) + "</b>"
        + "<span>" + (i ? "+ " : "") + PIECES + " " + echapper(x.produit[p.cle]) + "</span></span>"
        + barre(i, total)
        + (avecMenu ? menu(p) : "")
        + '<span class="janv-etape-etat">' + echapper(atteint ? x.offert : (total > 0 ? x.reste(euros(p.seuil - total)) : "")) + "</span>"
        + "</span>";
    }).join("") + "</span>";
  }
  function phrase(total) {
    var x = t(), p = prochainDe(total);
    return p ? x.manque(euros(p.seuil - total), PIECES, x.produit[p.cle]) : x.tout;
  }
  /** La bande de la barre flottante : trois barres fines et ce qui manque. */
  function bande(total) {
    if (!ouverte() || !(total > 0)) return "";
    return '<span class="janv-bande"><span class="janv-bande-barres" aria-hidden="true">'
      + PALIERS.map(function (p, i) { return barre(i, total); }).join("") + "</span>"
      + '<span class="janv-bande-txt">' + echapper(phrase(total)) + "</span></span>";
  }
  /** Le panier a changé : le bandeau du catalogue suit. */
  function maj(total) {
    dernier = total;
    document.querySelectorAll(".janv-bandeau .janv-suivi").forEach(function (h) { h.innerHTML = suivi(total); });
  }
  var dernier = null;
  function suivi(total) {
    return etapes(total, true) + (total > 0 && !prochainDe(total) ? '<span class="janv-manque est-fini">' + echapper(t().tout) + "</span>" : "");
  }

  /**
   * Le bloc du tiroir de sélection du catalogue, posé sous le total HT.
   * Il dit ce qui est gagné et ce qui manque pour le palier suivant.
   */
  function poserDansTiroir(liste, total) {
    if (!liste || !ouverte() || !(total > 0)) return;
    var x = t();
    var html = '<div class="janv-tiroir">'
      + '<span class="janv-titre">' + echapper(x.titre) + "</span>"
      + suivi(total)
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
      + '<div class="janv-suivi" aria-live="polite">' + suivi(dernier) + "</div>"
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
    bande: bande,
    maj: maj,
    surStock: function (f) { if (typeof f === "function") dispo = f; },
    etapes: etapes,
    textes: t,
    image: function (ean) { return IMAGES + ean + ".webp"; },
    echapper: echapper,
  };
})(window);
