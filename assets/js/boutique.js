/* ==========================================================================
   NISHMAN — boutique grand public
   Catalogue, fiche produit et panier. Prix affichés TTC, comme l'exige la
   vente aux particuliers.
   ========================================================================== */
(function () {
  "use strict";

  // Réglages commerciaux. Ils ne sont PLUS écrits ici : le serveur les
  // donne, et c'est lui qui les appliquera au moment d'encaisser. Deux
  // copies d'une même règle finissent toujours par diverger — ce fichier
  // affichait encore 4,90 € et un franco à 49 € quand le serveur était
  // passé à 4,95 € et 29,90 €. Une seule source, et le problème disparaît.
  //
  // Les valeurs ci-dessous ne servent qu'à l'instant où la page vient de
  // s'ouvrir et où la réponse du serveur n'est pas encore arrivée.
  var PORT = 4.95;
  var FRANCO = 29.90;
  var TVA = 0.21;
  var RELAIS = { disponible: false, cle: "" };

  var PRODUITS = [];
  var STOCK = null;      // { ean: pièces vendables } — renseigné par le serveur
  var panier = {};         // ean -> quantité
  var L = window.NishmanL || function (x, n) { return n == null ? x : x.replace("{n}", n); };
  var langue = L.langue || "fr", SUF = L.suffixe || "";

  // Les rayons, dans l'ordre voulu par Dilhan (30/12/2026). Un rayon réunit des
  // familles ; `plus` y ajoute des fiches rangées ailleurs (un shampoing colorant
  // sert aussi à la barbe), `sauf` en retire. `dans` fait d'un rayon une
  // sous-catégorie. Une même fiche peut figurer dans deux rayons.
  var GELS = ["8682035085850", "8682035081616", "8682035080978", "8682035080589", "8684736674470", "8682035089964"];
  var MILK_MOUSSE = ["8684736671523"], SHAMPOINGS_COLORANTS = ["8684736672278", "8684736672285"];
  // L'arrivage du 31/12/2026, dans l'ordre où la page d'accueil le montre (Dilhan : les coffrets d'abord).
  var RETOURS = ["8682035084846", "8682035084839", "8684736673589"];
  var NOUVEAUTES = ["8684736676467", "8684736676474", "8682035082392", "8682035082378", "8682035081746",
    "8682035084167", "8682035084174", "8682035084198", "8682035084204", "8682035084211", "8682035084228",
    "8682035084235", "8682035084242", "8682035084860", "8684736675064", "8684736676061", "8684736676504", "8684736676511",
    "8682035082361", "8684736676160", "8684736675095", "8682035089964", "8684736670960", "8682035082385", "8684736672841", "8684736673329", "8682035082248"];
  var ARRIVAGE = RETOURS.concat(NOUVEAUTES);
  var RAYONS = {
    coiffage:   { nom: "Coiffage", fam: ["Mat Wax", "Aqua Wax", "Spider", "Poudres coiffantes", "Gels & Mousses", "Crèmes & Brillantine"], plus: MILK_MOUSSE },
    mat:        { nom: "Rendu mat", dans: "coiffage", fam: ["Mat Wax"] },
    brillant:   { nom: "Effet brillant", dans: "coiffage", fam: ["Aqua Wax", "Spider"], plus: GELS },
    poudres:    { nom: "Poudres coiffantes", dans: "coiffage", fam: ["Poudres coiffantes"] },
    sprays:     { nom: "Sprays, mousses et crèmes", dans: "coiffage", fam: ["Gels & Mousses", "Crèmes & Brillantine"], plus: MILK_MOUSSE, sauf: GELS, vignette: "8682035084815" },
    cheveux:    { nom: "Soin des cheveux", fam: ["Shampoings & Après-shampoings"], plus: MILK_MOUSSE },
    barbe:      { nom: "Barbe et moustache", fam: ["Soins barbe"], plus: SHAMPOINGS_COLORANTS },
    rasage:     { nom: "Rasage", fam: ["Rasage", "Cream Cologne"] },
    colognes:   { nom: "Eaux de Cologne", fam: ["Colognes 400 ml", "Colognes 100 ml"] },
    visage:     { nom: "Soin du visage", fam: ["Crème & Bien-être"] },
    coloration: { nom: "Coloration", fam: ["Coloration"] },
    consommables: { nom: "Consommables", fam: ["Consommables"] },
    coffrets:   { nom: "Coffrets", fam: ["Coffrets"] },
    arrivage:   { nom: "Nouvel arrivage", cache: true, fam: [], plus: ARRIVAGE },   // lien de la section d'accueil, jamais dans le menu
    soins:      { nom: "Soins", cache: true, fam: ["Crème & Bien-être", "Shampoings & Après-shampoings"] }   // lien des soldes de janvier, jamais dans le menu
  };
  function duRayon(cle) {
    var r = RAYONS[cle];
    return PRODUITS.filter(function (p) {
      if (r.sauf && r.sauf.indexOf(p.ean) !== -1) return false;
      return r.fam.indexOf(p.famille) !== -1 || (r.plus && r.plus.indexOf(p.ean) !== -1);
    });
  }

  // L'état de la vitrine. Il remplace l'ancienne variable FAMILLE : avec
  // 125 références et seize familles, le filtre seul ne suffisait pas —
  // un visiteur qui vient chercher « flaming » devait faire défiler
  // cent vingt vignettes avant de la trouver.
  var PAR_PAGE = 24;
  var ETAT = { famille: "Tout", rayon: "", q: "", tri: "defaut", vus: PAR_PAGE };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function euros(n) {
    return n.toFixed(2).replace(".", ",") + " €";
  }

  function echappe(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function texte(p, champ) {
    return p[champ + "_" + langue] || p[champ + "_fr"] || "";
  }

  // ── les règles, demandées au serveur ────────────────────────────────────
  // Un panier vide suffit : on ne veut que les réglages et la clé publique
  // du sélecteur de points relais.
  fetch("/api/panier-public", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ selection: {} })
  })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d || d.ok !== true) return;
      if (d.regles) {
        PORT = d.regles.port;
        FRANCO = d.regles.franco;
        var ruban = $("#ruban-franco");
        if (ruban) ruban.textContent = euros(FRANCO);
      }
      if (typeof d.taux_tva === "number") TVA = d.taux_tva;
      if (d.relais) RELAIS = d.relais;
      // Le stock réel, pour que la grille ne propose pas ce qui n'existe
      // plus. Il arrive souvent après le premier dessin : on redessine.
      if (d.stock) { STOCK = d.stock; if (PRODUITS.length) { dessinerGrille(); dessinerArrivage(); } }
      majPanier();
    })
    .catch(function () { /* on garde les valeurs de secours */ });

  // ── chargement ──────────────────────────────────────────────────────────
  fetch("/assets/data/boutique.json?v=381")
    .then(function (r) { return r.json(); })
    .then(function (d) {
      d = d.filter(function (p) { return !p.retire; });   // comme functions/_boutique.js
      /* La remise en cours, appliquée dès la lecture : la grille, la
       * fiche et le panier affiché descendent tous de PRODUITS, donc une
       * seule application ici suffit. Le serveur refait le même calcul de
       * son côté et c'est lui qui encaisse — voir assets/js/promo-bf.js.
       *
       * Les deux opérations sont enchaînées dans le même ordre que côté
       * serveur (functions/_boutique.js) : Black Friday puis décembre.
       * Elles ne se chevauchent jamais — le Black Friday s'éteint à
       * l'instant où décembre commence — et la seconde laisse de toute
       * façon intacte une fiche qui porte déjà `ttc_plein`. Un script
       * absent ne casse rien : la liste passe telle quelle. */
      var S = window.PROMO_SOLDES;   // janvier 2027 : passe devant, comme dans functions/_boutique.js
      PRODUITS = S && S.remiseActive() ? S.appliquer(d) : (window.PROMO_BF ? window.PROMO_BF.appliquer(d) : d);
      if (window.PROMO_DECEMBRE && !(S && S.remiseActive())) PRODUITS = window.PROMO_DECEMBRE.appliquer(PRODUITS);
      lirePanier();
      dessinerFiltres();
      dessinerArrivage();
      brancherOutils();
      majPanier();
    })
    .catch(function () {
      $("#grille").innerHTML =
        '<p style="grid-column:1/-1;color:#a4a4a9">' + L("Catalogue momentanément indisponible.") + '</p>';
    });

  // ── filtres ─────────────────────────────────────────────────────────────
  function dessinerFiltres() {
    $("#filtres").innerHTML = '<button class="chip" data-rayon="" data-sur-place>' + L("Tout") + "</button>" +
      Object.keys(RAYONS).filter(function (c) { return !RAYONS[c].dans && !RAYONS[c].cache; }).map(function (c) {
        return '<button class="chip" data-sur-place data-rayon="' + c + '">' + echappe(L(RAYONS[c].nom)) + "</button>";
      }).join("");
  }

  // Les sous-catégories du rayon ouvert : une vignette par usage, avec un vrai
  // produit dessus. Un rayon sans sous-catégorie n'en montre pas.
  function dessinerSous() {
    var zone = $("#sous-rayons"); if (!zone) return;
    var pere = ETAT.rayon && (RAYONS[ETAT.rayon].dans || ETAT.rayon);
    var sous = pere && !ETAT.q ? Object.keys(RAYONS).filter(function (c) { return RAYONS[c].dans === pere; }) : [];
    zone.hidden = !sous.length;
    zone.innerHTML = sous.map(function (c) {
      var liste = duRayon(c), v = RAYONS[c].vignette, p = liste.filter(function (x) { return x.ean === v; })[0] || liste[0];
      return '<button type="button" class="sous-rayon" data-sur-place data-rayon="' + (c === ETAT.rayon ? pere : c) +
        '" aria-pressed="' + (c === ETAT.rayon) + '">' +
        (p ? '<img src="/assets/img/products/' + echappe(p.image) + '" alt="" width="72" height="72" loading="lazy" />' : "") +
        "<span><b>" + echappe(L(RAYONS[c].nom)) + "</b><i>" + L("{n} produits", liste.length) + "</i></span></button>";
    }).join("");
  }

  // ── recherche et tri ────────────────────────────────────────────────────

  // On compare sur du texte mis à plat : sans accents, sans casse, sans
  // ponctuation. « crème » trouve « creme », « après-shampoing » trouve
  // « apres shampoing ». C'est la seule façon d'avoir une recherche qui
  // ne punit pas la manière dont les gens tapent.
  function aplatir(s) {
    var t = String(s == null ? "" : s);
    if (t.normalize) t = t.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  // L'index est calculé une fois par produit, pas à chaque frappe.
  function index(p) {
    if (p._i == null) {
      p._i = aplatir([p.nom, p.nom_court, p.famille, p.volume, p.ean].join(" "));
    }
    return p._i;
  }

  // Tous les mots tapés doivent être présents, dans n'importe quel ordre :
  // « wax mat » et « mat wax » donnent le même résultat.
  function correspond(p, mots) {
    var t = index(p);
    for (var i = 0; i < mots.length; i++) if (t.indexOf(mots[i]) === -1) return false;
    return true;
  }

  function selection() {
    var liste = ETAT.rayon ? duRayon(ETAT.rayon)
              : ETAT.famille === "Tout" ? PRODUITS.slice()
              : PRODUITS.filter(function (p) { return p.famille === ETAT.famille; });

    var mots = aplatir(ETAT.q).split(" ").filter(Boolean);
    if (mots.length) liste = liste.filter(function (p) { return correspond(p, mots); });

    if (ETAT.tri === "prix-bas")       liste.sort(function (a, b) { return a.ttc - b.ttc; });
    else if (ETAT.tri === "prix-haut") liste.sort(function (a, b) { return b.ttc - a.ttc; });
    else if (ETAT.tri === "nom")       liste.sort(function (a, b) {
      return (a.nom_court || a.nom).localeCompare(b.nom_court || b.nom, "fr");
    });
    else if (ETAT.rayon === "arrivage") liste.sort(function (a, b) { return ARRIVAGE.indexOf(a.ean) - ARRIVAGE.indexOf(b.ean); });
    // « defaut » : l'ordre du catalogue, qui regroupe déjà par famille.

    return liste;
  }

  function brancherOutils() {
    var champ = $("#bq-q"), vider = $("#bq-vider"), tri = $("#bq-tri"), plus = $("#bq-plus");

    // Un lien de campagne peut arriver avec sa recherche déjà écrite :
    // nishman.be/boutique/?q=flaming envoie directement sur la bonne cire.
    // On la lit, on ne l'écrit jamais.
    try {
      var q0 = new URLSearchParams(location.search).get("q");
      if (q0) { ETAT.q = String(q0).slice(0, 60); if (champ) champ.value = ETAT.q; }
    } catch (err) { /* vieux navigateur : on part du catalogue entier */ }

    if (champ) {
      // L'invite longue apprend ce qu'on peut chercher — « une cire, une
      // cologne, une poudre » — mais sur un téléphone le champ partage sa
      // ligne avec le menu de tri et il ne reste qu'une quinzaine de
      // caractères : l'invite se coupait au milieu d'un mot, « Chercher
      // une ci… », ce qui donne l'air d'une page inachevée. En dessous du
      // même point de rupture que la feuille de style, on en met une
      // courte. Le seuil est relu à chaque rotation de l'écran.
      var INVITE_LONGUE = L("Chercher une cire, une cologne, une poudre…");
      var INVITE_COURTE = L("Chercher…");
      var ajusterInvite = function () {
        var etroit = window.matchMedia("(max-width: 620px)").matches;
        champ.setAttribute("placeholder", etroit ? INVITE_COURTE : INVITE_LONGUE);
      };
      ajusterInvite();
      window.addEventListener("resize", ajusterInvite);

      // Un léger délai : redessiner cent vignettes à chaque lettre fait
      // sauter le clavier sur un téléphone.
      var minuteurQ = null;
      champ.addEventListener("input", function () {
        clearTimeout(minuteurQ);
        minuteurQ = setTimeout(function () {
          ETAT.q = champ.value;
          ETAT.vus = PAR_PAGE;
          dessinerGrille();
        }, 140);
      });
      champ.addEventListener("search", function () {
        ETAT.q = champ.value; ETAT.vus = PAR_PAGE; dessinerGrille();
      });
    }

    if (vider) vider.addEventListener("click", function () {
      ETAT.q = ""; ETAT.vus = PAR_PAGE;
      if (champ) { champ.value = ""; champ.focus(); }
      dessinerGrille();
    });

    if (tri) tri.addEventListener("change", function () {
      ETAT.tri = tri.value; ETAT.vus = PAR_PAGE; dessinerGrille();
    });

    if (plus) plus.addEventListener("click", function () {
      // On repère la dernière carte avant d'agrandir : après le dessin, on
      // y ramène le focus, sinon le lecteur d'écran repart du haut de la
      // page et l'utilisateur perd sa place.
      var avant = $$(".carte", $("#grille")).length;
      ETAT.vus += PAR_PAGE;
      dessinerGrille();
      var cartes = $$(".carte .carte-lien", $("#grille"));
      if (cartes[avant]) cartes[avant].focus({ preventScroll: true });
    });

    // Les rayons : la page filtre et descend sur les produits. Sans script, le
    // lien ouvre la même vue par son adresse.
    try { var r0 = new URLSearchParams(location.search).get("rayon"); if (RAYONS[r0]) ETAT.rayon = r0; } catch (err) {}
    document.addEventListener("click", function (e) {
      var a = e.target.closest("[data-rayon]"); if (!a) return;
      e.preventDefault();
      ETAT.rayon = RAYONS[a.dataset.rayon] ? a.dataset.rayon : ""; ETAT.famille = "Tout"; ETAT.q = ""; ETAT.vus = PAR_PAGE;
      if (champ) champ.value = "";
      marquerPuces(); dessinerGrille();
      if (a.hasAttribute("data-sur-place")) {
        var haut = document.querySelector(".filtres");
        if (haut.getBoundingClientRect().top < 80) document.getElementById("toute-la-gamme").scrollIntoView();
        return;
      }
      var doux = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("toute-la-gamme").scrollIntoView({ behavior: doux ? "smooth" : "auto" });
    });
    var total = document.getElementById("rayon-total"); if (total) total.textContent = PRODUITS.length;
    marquerPuces();
    dessinerGrille();
    if (ETAT.rayon && location.hash === "#toute-la-gamme") document.getElementById("toute-la-gamme").scrollIntoView();
  }

  function marquerPuces() {
    var pere = ETAT.rayon ? (RAYONS[ETAT.rayon].dans || ETAT.rayon) : "";
    $$(".chip").forEach(function (c) { c.setAttribute("aria-pressed", c.dataset.rayon === pere); });
  }

  // Le stock vendable par code-barres, tel que le serveur l'applique.
  // Tant qu'il vaut null on n'invente rien : on affiche le catalogue, et
  // c'est le serveur qui refusera si besoin.
  function epuise(p) {
    if (p.bientot) return true;
    if (!STOCK) return false;
    return (STOCK[String(p.ean)] || 0) <= 0;
  }

  // Montrée seulement une fois le stock connu : on n'annonce pas un retour qu'on n'a pas vérifié.
  function dessinerArrivage() {
    var s = $("#arrivage"); if (!s || !PRODUITS.length) return;
    if (!STOCK && !/\.pages\.dev$/.test(location.hostname)) return;   // l'aperçu n'a pas de stock : on y montre la section quand même
    var liste = ARRIVAGE.map(function (e) { return PRODUITS.filter(function (p) { return p.ean === e; })[0]; })
      .filter(function (p) { return p && !epuise(p); }).slice(0, 8);
    s.hidden = !liste.length;
    $("#arrivage-liste").innerHTML = liste.map(function (p) {
      return carte(p, RETOURS.indexOf(p.ean) !== -1 ? L("De retour") : L("Nouveau"));
    }).join("");
  }

  function carte(p, mot) {
    var hs = epuise(p);
    return '' +
      '<article class="carte' + (hs ? " indispo" : "") + '" data-ean="' + p.ean + '">' +
        '<a class="carte-lien" href="/boutique/' + echappe(p.slug || p.ean) + '/' + SUF + '">' +
        '<div class="carte-img">' +
          (hs ? '<span class="bientot">' + (p.bientot ? L("Bientôt") : L("Épuisé")) + "</span>" : "") +
          (mot && !hs ? '<span class="badge-arr">' + mot + "</span>" : "") +
          (p.promo ? '<span class="badge-bf">−' + Math.round(p.promo * 100) + " %</span>" : "") +
          '<img src="/assets/img/products/' + echappe(p.image) +
          '" alt="' + echappe(p.nom) + '" loading="lazy" width="900" height="900" /></div>' +
        '<div class="carte-fam">' + echappe(L(p.famille)) + "</div>" +
        '<h3 class="carte-nom">' + echappe(p.nom_court || p.nom) + "</h3>" +
        '<div class="carte-vol">' + echappe(p.volume) + "</div>" +
        "</a>" +
        '<div class="carte-bas">' +
          '<span class="prix">' +
            (p.ttc_plein ? '<s class="prix-plein">' + euros(p.ttc_plein) + "</s> " : "") +
            '<span class="prix-du' + (p.ttc_plein ? " prix-promo" : "") + '">' + euros(p.ttc) + "</span>" +
          "</span>" +
          (hs
            ? '<button class="carte-add" disabled aria-label="' +
              (p.bientot ? L("Bientôt disponible") : L("Épuisé")) + '">+</button>'
            : '<button class="carte-add" data-add="' + p.ean + '" ' +
              'aria-label="' + L("Ajouter au panier") + '">+</button>') +
        "</div>" +
      "</article>";
  }

  function dessinerGrille() {
    var liste = selection();
    var visibles = liste.slice(0, ETAT.vus);
    var reste = liste.length - visibles.length;

    dessinerSous();
    var champ = $("#bq-q"), vider = $("#bq-vider");
    if (vider) vider.hidden = !(champ && champ.value);

    // Le compte n'a d'intérêt que quand on a filtré : l'afficher sur le
    // catalogue entier, c'est répéter ce que la page dit déjà plus bas.
    var compte = $("#bq-compte");
    if (compte) {
      var filtre = ETAT.q || ETAT.rayon || ETAT.famille !== "Tout";
      compte.textContent = !filtre ? ""
        : liste.length === 0 ? L("Aucun produit ne correspond.")
        : liste.length === 1 ? L("1 produit")
        : L("{n} produits", liste.length);
    }

    if (!liste.length) {
      $("#grille").innerHTML =
        '<div class="bq-rien">' +
          "<p>" + L("Nous n'avons rien trouvé pour") + " <b>" + echappe(ETAT.q || ETAT.famille) + "</b>.</p>" +
          (langue === "fr" ? '<p class="bq-rien-aide">Essayez un mot plus court — « wax », « cologne », ' +
            "« poudre », « barbe » — ou parcourez tout le catalogue.</p>" : "") +
          '<button type="button" class="bq-plus" id="bq-tout">' + L("Voir tout le catalogue") + '</button>' +
        "</div>";
    } else {
      $("#grille").innerHTML = visibles.map(function (p) { return carte(p); }).join("");
    }

    var plus = $("#bq-plus");
    if (plus) {
      plus.hidden = reste <= 0;
      plus.textContent = reste <= 0 ? ""
        : reste === 1 ? L("Voir le dernier produit")
        : L("Voir les {n} suivants", Math.min(reste, PAR_PAGE));
    }
  }

  // Le bouton de secours du cas « rien trouvé » : il remet la vitrine à zéro.
  document.addEventListener("click", function (e) {
    if (!e.target.closest("#bq-tout")) return;
    ETAT.q = ""; ETAT.rayon = ""; ETAT.famille = "Tout"; ETAT.vus = PAR_PAGE;
    var champ = $("#bq-q");
    if (champ) champ.value = "";
    marquerPuces(); dessinerGrille();
  });

  // ── interactions sur la grille ──────────────────────────────────────────
  document.addEventListener("click", function (e) {
    var add = e.target.closest("[data-add]");
    if (add) {
      e.stopPropagation();
      ajouter(add.dataset.add, 1);
      return;
    }
    // La carte est désormais un lien : le navigateur fait le travail.
  });

  // ── panier ──────────────────────────────────────────────────────────────
  function lirePanier() {
    try {
      var b = sessionStorage.getItem("nishman-panier");
      if (b) panier = JSON.parse(b) || {};
    } catch (err) { panier = {}; }
  }
  function ecrirePanier() {
    // Le panier survit à un rechargement, sans jamais quitter l'appareil.
    try { sessionStorage.setItem("nishman-panier", JSON.stringify(panier)); } catch (err) {}
  }

  function ajouter(ean, n) {
    var fiche = PRODUITS.filter(function (x) { return x.ean === ean; })[0];
    if (n > 0 && fiche && fiche.bientot) { toast(L("Bientôt disponible")); return; }
    panier[ean] = Math.max(0, (panier[ean] || 0) + n);
    if (!panier[ean]) delete panier[ean];
    ecrirePanier();
    majPanier();
    // Un ajout ouvre le tiroir. Le petit message seul obligeait à rouvrir
    // le panier pour vérifier que l'article y était ; voir la ligne
    // apparaître est la seule confirmation qui ne laisse aucun doute.
    if (n > 0) ouvrirPanier(true);

    /* La mesure publicitaire, si et seulement si le visiteur l'a
       acceptée. Le module s'en charge : ici on dit seulement ce qui
       vient de se passer. */
    if (n > 0 && fiche && window.nishmanConsentement) {
      window.nishmanConsentement.evenement("AddToCart", {
        content_type: "product",
        content_ids: [ean],
        content_name: fiche.nom_court || fiche.nom || "",
        value: Number(fiche.ttc) * n,
        currency: "EUR",
      });
    }
  }

  function lignes() {
    return Object.keys(panier).map(function (ean) {
      var p = PRODUITS.filter(function (x) { return x.ean === ean; })[0];
      return p ? { p: p, q: panier[ean], total: p.ttc * panier[ean] } : null;
    }).filter(Boolean);
  }

  // Le dernier calcul rendu par le serveur. Tant qu'il n'est pas arrivé,
  // l'affichage reste sur une estimation locale — mais c'est toujours la
  // réponse du serveur qui finit par s'afficher, et c'est elle qui sera
  // débitée.
  var CALCUL = null;
  var enCours = 0;

  function demanderCalcul() {
    var mien = ++enCours;
    fetch("/api/panier-public", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: panier })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (mien !== enCours) return;        // une demande plus récente a gagné
        if (!d || d.ok !== true) return;
        CALCUL = d;
        if (d.relais) RELAIS = d.relais;
        dessinerPanier();
      })
      .catch(function () { /* l'estimation locale reste à l'écran */ });
  }

  function majPanier() {
    // Le dernier calcul du serveur porte sur le panier d'AVANT. Le garder
    // à l'écran le temps que la nouvelle réponse arrive, c'est afficher un
    // sous-total périmé pendant une demi-seconde — c'est exactement ce qui
    // donnait l'impression que l'article n'était pas arrivé.
    //
    // On l'oublie donc tout de suite. L'estimation locale prend le relais,
    // et depuis que le serveur calcule lui aussi à partir du prix TTC
    // affiché, les deux tombent sur le même centime : le chiffre ne saute
    // plus quand la réponse arrive, il se confirme.
    CALCUL = null;
    dessinerPanier();
    demanderCalcul();
  }

  function dessinerPanier() {
    var LIG = lignes();
    var articles = LIG.reduce(function (s, l) { return s + l.q; }, 0);
    var sous = CALCUL ? CALCUL.sous_total : LIG.reduce(function (s, l) { return s + l.total; }, 0);
    var port = CALCUL ? CALCUL.port : ((sous === 0 || sous >= FRANCO) ? 0 : PORT);

    $("#compteur").textContent = articles;
    $("#compteur").style.display = articles ? "grid" : "none";

    if (!LIG.length) {
      $("#panier-corps").innerHTML =
        '<p class="vide">' + L("Votre panier est vide.") + '</p>';
    } else {
      $("#panier-corps").innerHTML = LIG.map(function (l) {
        return '' +
          '<div class="ligne">' +
            '<div class="ligne-img"><img src="/assets/img/products/' + echappe(l.p.image) +
              '" alt="" loading="lazy" /></div>' +
            '<div class="ligne-txt">' +
              '<div class="ligne-nom">' + echappe(l.p.nom_court || l.p.nom) + "</div>" +
              '<div class="ligne-pu">' +
                (l.p.ttc_plein ? '<s>' + euros(l.p.ttc_plein) + "</s> " : "") +
                euros(l.p.ttc) + " " + L("l'unité") + "</div>" +
              '<div class="compte">' +
                '<button data-moins="' + l.p.ean + '" aria-label="Retirer un">−</button>' +
                "<span>" + l.q + "</span>" +
                '<button data-plus="' + l.p.ean + '" aria-label="Ajouter un">+</button>' +
              "</div>" +
            "</div>" +
            '<div class="ligne-tot">' + euros(l.total) + "</div>" +
          "</div>";
      }).join("");
    }

    var pied = '' +
      '<div class="tot-l"><span>' + L("Sous-total") + '</span><span>' + euros(sous) + "</span></div>" +
      '<div class="tot-l"><span>' + L("Livraison") + '</span><span' + (port === 0 && sous > 0 ? ' class="offert"' : "") +
        ">" + (sous === 0 ? "—" : (port === 0 ? L("Offerte") : euros(port))) + "</span></div>";

    if (sous > 0 && sous < FRANCO) {
      var reste = FRANCO - sous;
      pied += '<div class="jauge"><i style="width:' +
              Math.min(100, (sous / FRANCO) * 100).toFixed(1) + '%"></i></div>' +
              '<div class="jauge-txt">' + L("Plus que") + ' <b>' + euros(reste) +
              "</b> " + L("pour la livraison offerte.") + "</div>";
    }

    var total = CALCUL ? CALCUL.total : (sous + port);
    pied += '<div class="tot-l grand"><span>' + L("Total") + '</span><span>' + euros(total) + "</span></div>" +
            '<div class="tot-l" style="color:#a4a4a9;font-size:12.5px">' +
              "<span>" + L("dont TVA") + " " + Math.round(TVA * 100) + " %</span><span>" +
              euros(CALCUL ? CALCUL.tva : (total - total / (1 + TVA))) + "</span></div>" +
            '<button class="payer"' + (sous ? "" : " disabled") + ' id="payer">' +
              L("Commander avec obligation de paiement") + "</button>" +
            '<p class="rassure">' + L("Paiement sécurisé Bancontact et carte bancaire.") + '<br>' +
              L("Expédition sous 2 jours ouvrables") + " · " + L("Retour sous 14 jours") + "</p>";

    $("#panier-pied").innerHTML = pied;
  }

  document.addEventListener("click", function (e) {
    var m = e.target.closest("[data-moins]"), p = e.target.closest("[data-plus]");
    if (m) ajouter(m.dataset.moins, -1);
    if (p) ajouter(p.dataset.plus, 1);
    if (e.target.id === "payer") {
      // Le panier voyage dans le stockage du navigateur ; la page de
      // commande le relit et redemande les montants au serveur.
      window.location.href = "/boutique/commander/";
    }
  });

  // ── ouverture et fermeture des panneaux ─────────────────────────────────
  function ouvrirPanier(ouvert) {
    $("#panier").classList.toggle("on", ouvert);
    $("#voile").classList.toggle("on", ouvert);
  }
  $("#btn-panier").addEventListener("click", function () { ouvrirPanier(true); });
  $("#fermer-panier").addEventListener("click", function () { ouvrirPanier(false); });
  $("#voile").addEventListener("click", function () { ouvrirPanier(false); });
  if (location.hash === "#panier") ouvrirPanier(true);

  // La fiche produit a sa propre page depuis l'étape 218 : plus de fenêtre.

  document.addEventListener("keydown", function (e) {
    // fermerFiche() a disparu à l'étape 218, quand la fiche produit est
    // devenue une vraie page — mais l'appel était resté. Échap levait donc
    // une erreur AVANT de fermer le panier : la touche ne servait plus à rien.
    if (e.key === "Escape") ouvrirPanier(false);
  });

  // ── toast ───────────────────────────────────────────────────────────────
  var minuteur = null;
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(minuteur);
    minuteur = setTimeout(function () { t.classList.remove("on"); }, 2000);
  }
})();
