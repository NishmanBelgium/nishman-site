/* ==========================================================================
   DÉCEMBRE 2026 — la même règle, côté navigateur.

   POURQUOI CE FICHIER EXISTE EN DOUBLE. Exactement la raison écrite en
   tête de `assets/js/promo-bf.js` : le catalogue boutique a deux lecteurs.
   Le serveur rend les fiches produit, calcule le panier et encaisse ; le
   navigateur télécharge `boutique.json` pour dessiner la grille. Si les
   deux ne remisent pas de la même façon, le client lit un prix et en paie
   un autre.

   LE SERVEUR FAIT FOI. Ce fichier ne sert qu'à l'affichage : même modifié
   depuis la console, le panier est recalculé côté serveur et le paiement
   porte le vrai prix. Et le diagnostic compare les deux — c'est le prix de
   cette duplication, et il est payé.

   TOUTE MODIFICATION ICI DOIT ÊTRE REPORTÉE DANS functions/_promo_decembre.js.

   L'HABILLAGE RÉUTILISE LES CLASSES `bf-*` de `assets/css/promo-bf.css`.
   Elles ne sont pas réservées au Black Friday : seules deux règles de cette
   feuille sont portées par `[data-bf]`, et `[data-dec]` y a été ajouté.
   Dupliquer 150 lignes de CSS pour changer trois mots aurait créé une
   deuxième feuille à maintenir, et une divergence de plus à surveiller.
   ========================================================================== */

(function (w) {
  "use strict";

  var ACTIVE = true;
  var TAUX = 0.20;

  // Bruxelles est à UTC+1 en décembre : minuit ici, 23 h la veille en UTC.
  var DEBUT = Date.UTC(2026, 10, 30, 23, 0, 0);  // 1er déc. 00h00
  var FIN   = Date.UTC(2026, 11, 31, 23, 0, 0);  // 31 déc. 23h59'59

  /* Les fêtes : −25 % du 16 déc. 22 h au 30 déc. 23 h 59 (prolongé le 19/12), puis −20 % le 31.
     Miroir exact de TAUX_FETES / FETES_DEBUT / FETES_FIN côté serveur. */
  var TAUX_FETES = 0.25;
  var FETES_DEBUT = Date.UTC(2026, 11, 16, 21, 0, 0);  // 16 déc. 22h00
  var FETES_FIN   = Date.UTC(2026, 11, 31, 23, 0, 0);  // 31 déc. 23h59'59, miroir du serveur. Avant : 30 déc. (prolongé le 19/12)

  function tauxA(t) {
    t = Number(t || Date.now());
    return (t >= FETES_DEBUT && t < FETES_FIN) ? TAUX_FETES : TAUX;
  }
  function fetes(t) {
    t = Number(t || Date.now());
    return remiseActive(t) && t >= FETES_DEBUT && t < FETES_FIN;
  }

  /* Toute la boutique est éligible — décision de NBD du 27 novembre 2026.
     Pas de liste d'EAN ici, contrairement au Black Friday : une référence
     ajoutée en décembre doit être remisée comme les autres, sinon la
     boutique annonce « −20 % sur tout le site » avec un produit au prix
     plein au milieu. Voir functions/_promo_decembre.js, qui fait foi. */

  /* Prix arrêté par NBD : les coffrets à 35,00 € passent à 30,00 € (un
     prix rond) et non à 28,00 €. Tout autre prix plein suit la règle
     générale, −20 % au centime inférieur. */
  var PRIX_ARRETES = { 3500: 30 };

  /* Prix ronds (Dilhan, 19/12) : arrondi aux 10 centimes les plus proches, vers le bas si l'arrondi vers le haut
     ferait afficher un badge plus faible que le taux annoncé. Miroir exact de functions/_promo_decembre.js. */
  function prixRemise(ttc, t) {
    var plein = Math.round(Number(ttc) * 100);
    var arrete = PRIX_ARRETES[plein];
    if (arrete !== undefined) return arrete;
    var taux = tauxA(t);
    var exact = plein * (1 - taux);
    var dizaines = Math.round(exact / 10 + 1e-9);
    if (Math.round((plein - dizaines * 10) / plein * 100) < Math.round(taux * 100)) dizaines = Math.floor(exact / 10 + 1e-9);
    return dizaines / 10;
  }

  function remiseActive(t) {
    t = Number(t || Date.now());
    return ACTIVE && t >= DEBUT && t < FIN;
  }

  /* L'habillage suit exactement la remise : pas d'avant-première. */
  function habillageActif(t) { return remiseActive(t) && !(w.PROMO_SOLDES && w.PROMO_SOLDES.remiseActive(t)); }

  function estEligible() { return true; }

  /* Rend une nouvelle liste, comme côté serveur : remiser en place
     remiserait deux fois si la fonction était rappelée. Une fiche qui
     porte déjà `ttc_plein` est laissée telle quelle — c'est ce qui rend
     l'enchaînement avec le Black Friday inoffensif. */
  function appliquer(produits, t) {
    if (!remiseActive(t)) return produits || [];
    var out = [];
    for (var i = 0; i < (produits || []).length; i++) {
      var p = produits[i];
      if (!p || p.ttc_plein !== undefined || !(Number(p.ttc) > 0)) { out.push(p); continue; }
      var plein = Number(p.ttc);
      var remise = prixRemise(plein, t);
      if (!(remise > 0) || remise >= plein) { out.push(p); continue; }
      var copie = {};
      for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) copie[k] = p[k];
      copie.ttc = remise;
      copie.ttc_plein = plein;
      /* Le taux réellement obtenu sur CETTE fiche, pas celui de
         l'opération : le badge afficherait sinon « −20 % » sur un coffret
         remisé de 14 %. Voir functions/_promo_decembre.js. */
      copie.promo = (plein - remise) / plein;
      out.push(copie);
    }
    return out;
  }

  /* ── L'HABILLAGE ────────────────────────────────────────────────────────
   *
   * Posé par le script plutôt qu'écrit dans chaque page : la boutique, les
   * seize pages de famille et les 125 fiches produit le reçoivent d'un
   * seul endroit, et le 31 décembre il disparaît de toutes d'un coup.
   *
   * La cible est la page des coffrets : ce sont eux que NBD met en avant
   * ce mois-ci. Ils sont partis à 64 pièces en novembre sans aucune
   * publicité, et à 30 € ronds ils sont le cadeau tout fait de décembre.
   */
  /* Les coffrets sont indisponibles depuis le 15/12 : le bouton mène à la
     boutique entière, plus à leur page. */
  var NL = false;
  try { NL = /^nl/i.test(navigator.language || "") || /[?&]lang=nl\b/.test(location.search); } catch (e) { /* fr */ }

  /* LES DATES LIMITES POUR RECEVOIR AVANT LE 25, MESURÉES ET NON SUPPOSÉES.
     Délais Sendcloud du 15/11 au 16/12/2026, départ de Belgique : France
     ~89-91 h (DPD, Mondial Relay), Belgique 42 h (bpost) à 64 h (Mondial
     Relay), Luxembourg 42 h. Avec un dépôt le jour ouvrable suivant la
     commande : Belgique et Luxembourg jusqu'au dimanche 20/12, France
     jusqu'au jeudi 17/12. Une date passée disparaît d'elle-même : on
     n'affiche jamais une promesse qu'on ne peut plus tenir. */
  var LIM_FR = Date.UTC(2026, 11, 17, 23, 0, 0);  // fin du jeu. 17/12
  var LIM_BE = Date.UTC(2026, 11, 20, 23, 0, 0);  // fin du dim. 20/12
  function livraisonFr() {
    var t = Date.now();
    if (t < LIM_FR) return "Reçu avant le 25/12 : commandez avant le 20/12 en Belgique et au Luxembourg, avant le 17/12 en France · livraison offerte dès 29,90 €";
    if (t < LIM_BE) return "Reçu avant le 25/12 en Belgique et au Luxembourg pour toute commande avant le 20/12 · livraison offerte dès 29,90 €";
    return "Expédié sous 48 h · livraison offerte dès 29,90 €";
  }
  function livraisonNl() {
    var t = Date.now();
    if (t < LIM_BE) return "Besteld vóór 20/12 in België of Luxemburg? Ontvangen vóór 25/12 · gratis levering vanaf € 29,90";
    return "Verzonden binnen 48 uur · gratis levering vanaf € 29,90";
  }

  function textes() {
    var f = fetes();
    if (NL) return {
      titre: f ? 'Aanbod voor de <span class="bf-or">feestdagen</span>' : 'Aanbod van <span class="bf-or">december</span>',
      taux: f ? "−25" : "−20",
      sous: "op de hele Nishman-shop",
      dates: f ? "Tot en met 31 december 2026" : "Tot en met 31 december 2026",
      bouton: "Ontdek de shop",
      livraison: f ? livraisonNl() : "Gratis levering vanaf € 29,90",
      ticker: f ? "FEESTDAGEN   −25 % OP DE HELE SHOP   " : "DECEMBER   −20 % OP DE HELE SHOP   ",
      aria: "Aanbod"
    };
    return {
      titre: f ? 'Offre des <span class="bf-or">Fêtes</span>' : 'Offre de <span class="bf-or">Décembre</span>',
      taux: f ? "−25" : "−20",
      sous: "sur toute la boutique Nishman",
      dates: f ? "Jusqu'au 31 décembre 2026" : "Jusqu'au 31 décembre 2026",
      bouton: f ? "J'en profite" : "Voir la boutique",
      livraison: f ? livraisonFr() : "Toute la gamme · Livraison offerte dès 29,90 €",
      ticker: f ? "LES FÊTES   −25 % SUR TOUT LE SITE   " : "DÉCEMBRE   −20 % SUR TOUT LE SITE   ",
      aria: f ? "Offre des fêtes" : "Offre de décembre"
    };
  }
  var CIBLE = "/boutique/";

  if (habillageActif()) {
    try { document.documentElement.setAttribute("data-dec", "1"); } catch (e) { /* sans importance */ }
  }

  function ticker(classe) {
    var t = textes().ticker;
    return '<div class="bf-ticker ' + classe + '" aria-hidden="true">' +
      new Array(7).join(t) + "</div>";
  }

  /* Le même garde-fou que pour le Black Friday : une bannière déjà posée
     n'est jamais doublée. Les deux opérations ne se chevauchent pas, mais
     les deux scripts visent le même emplacement. */
  function dejaPose(selecteur) { return !!document.querySelector(selecteur); }

  function banniere() {
    var x = textes();
    var s = document.createElement("section");
    s.className = "bf-banniere";
    s.setAttribute("aria-label", x.aria);
    s.innerHTML =
      ticker("bf-ticker-haut") +
      '<h2>' + x.titre + '</h2>' +
      '<div class="bf-taux">' + x.taux + '<sup>%</sup></div>' +
      '<p class="bf-sous">' + x.sous + "</p>" +
      '<p class="bf-dates">' + x.dates + "</p>" +
      '<a class="bf-bouton" href="' + CIBLE + '">' + x.bouton + '</a>' +
      '<p class="bf-livraison">' + x.livraison + '</p>' +
      ticker("bf-ticker-bas");
    return s;
  }

  /* Le pop-up ne revient pas à chaque page : on note sa fermeture et on
   * laisse passer 24 heures. Clé distincte de celle du Black Friday, pour
   * que quelqu'un qui avait fermé l'offre de novembre voie celle-ci.
   *
   * Le stockage peut être refusé (navigation privée, cookies bloqués) :
   * dans ce cas on n'affiche rien plutôt qu'à chaque page. */
  var CLE = fetes() ? "fetes2026-vu" : "dec2026-vu";
  var REPOS = 24 * 60 * 60 * 1000;

  function dejaVu() {
    try {
      var v = Number(w.localStorage.getItem(CLE));
      return !!(v && Date.now() - v < REPOS);
    } catch (e) { return false; }
  }

  function noterVu() {
    try { w.localStorage.setItem(CLE, String(Date.now())); } catch (e) { /* tant pis */ }
  }

  function popup() {
    var x = textes();
    var d = document.createElement("div");
    d.className = "bf-pop";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-modal", "true");
    d.setAttribute("aria-label", x.aria);
    d.innerHTML =
      '<div class="bf-pop-carte">' +
        ticker("bf-ticker-haut") +
        '<button class="bf-pop-fermer" type="button" aria-label="Fermer">×</button>' +
        '<h2>' + x.titre + '</h2>' +
        '<div class="bf-taux">' + x.taux + '<sup>%</sup></div>' +
        '<p class="bf-sous">' + x.sous + "</p>" +
        '<p class="bf-dates">' + x.dates + "</p>" +
        '<p class="bf-livraison">' + x.livraison + '</p>' +
        '<a class="bf-bouton" href="' + CIBLE + '">' + x.bouton + '</a>' +
      "</div>";

    function fermer() { noterVu(); if (d.parentNode) d.parentNode.removeChild(d); }
    d.querySelector(".bf-pop-fermer").addEventListener("click", fermer);
    d.querySelector(".bf-bouton").addEventListener("click", noterVu);
    // Un clic à côté ferme aussi, et la touche Échap : un pop-up dont on
    // ne sort qu'en visant une croix de 40 px est un pop-up subi.
    d.addEventListener("click", function (e) { if (e.target === d) fermer(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.key === "Esc") fermer();
    });
    return d;
  }

  function habiller() {
    if (!habillageActif()) return;
    var main = document.querySelector("main");
    if (main && !dejaPose(".bf-banniere")) {
      main.insertBefore(banniere(), main.firstChild);
    }
    if (!dejaVu() && !dejaPose(".bf-pop")) {
      document.body.appendChild(popup());
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", habiller);
  } else {
    habiller();
  }

  w.PROMO_DECEMBRE = {
    ACTIVE: ACTIVE,
    TAUX: TAUX,
    tauxA: tauxA,
    fetes: fetes,
    habillageActif: habillageActif,
    remiseActive: remiseActive,
    estEligible: estEligible,
    appliquer: appliquer,
    prixRemise: prixRemise
  };
})(window);
