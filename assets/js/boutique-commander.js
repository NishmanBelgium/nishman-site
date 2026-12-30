/* ==========================================================================
   BOUTIQUE — le tunnel de commande d'un particulier.

   Règle de ce fichier, la même que côté professionnel : il n'additionne
   rien. Pas un prix, pas un port, pas une TVA. Chaque montant affiché
   vient de /api/panier-public, et le montant débité vient de
   /api/payer-public. La page ne fait que montrer et transmettre.

   Le point relais passe par le sélecteur hébergé de SendCloud, qui s'ouvre
   dans un cadre par-dessus la page. Il nous rend un identifiant ; cet
   identifiant est renvoyé au serveur, qui redemande la fiche du point à
   SendCloud avec sa propre clé. Ce que ce fichier reçoit sert à l'affichage,
   jamais à décider où va le colis.
   ========================================================================== */

(function () {
  "use strict";

  var CLE_PANIER = "nishman-panier";

  var panier = {};
  var CALCUL = null;
  var RELAIS_CLE = "";
  var RELAIS_DISPO = false;

  /* Les transporteurs qui ont des points relais vers le pays choisi, tels
     que SendCloud les déclare. null = on n'a pas pu savoir, et on n'ose
     alors aucun filtre ; [] = il n'y en a aucun, et proposer la carte
     serait mentir au client. Voir la note dans _sendcloud.js. */
  var RELAIS_TRANSPORTEURS = null;
  var relais = null;        // le point choisi, tel que le sélecteur l'a rendu
  var envoiEnCours = false;

  function $(id) { return document.getElementById(id); }
  function montrer(id, oui) { var e = $(id); if (e) e.hidden = !oui; }
  function euros(n) { return Number(n).toFixed(2).replace(".", ",") + " €"; }
  function echappe(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function val(id) { var e = $(id); return e ? String(e.value || "").trim() : ""; }

  function lirePanier() {
    try {
      var b = sessionStorage.getItem(CLE_PANIER);
      return b ? (JSON.parse(b) || {}) : {};
    } catch (e) { return {}; }
  }
  function viderPanier() {
    try { sessionStorage.removeItem(CLE_PANIER); } catch (e) {}
  }

  function pays() { var e = $("bc-pays"); return e ? e.value : "BE"; }

  /* --- Les montants, demandés au serveur ------------------------------ */

  var enCours = 0;
  function recalculer() {
    var mien = ++enCours;
    return fetch("/api/panier-public", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: panier, pays: pays() })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (mien !== enCours) return null;
        if (!d || d.ok !== true) return null;
        CALCUL = d;
        if (d.relais) {
          RELAIS_DISPO = d.relais.disponible === true;
          RELAIS_CLE = d.relais.cle || "";
          RELAIS_TRANSPORTEURS = Array.isArray(d.relais.transporteurs)
            ? d.relais.transporteurs : null;
          /* Le pays a pu changer depuis le dernier choix : un point retenu
             pour la Belgique n'a rien à faire dans une commande au
             Luxembourg. On le relâche plutôt que de l'emporter. */
          if (relais && RELAIS_TRANSPORTEURS && !RELAIS_TRANSPORTEURS.length) {
            relais = null;
            afficherRelais();
          }
        }
        return d;
      })
      .catch(function () { return null; });
  }

  function dessiner() {
    if (!CALCUL) return;

    /* CE QUI A DISPARU DU PANIER SE DIT.
     *
     * Le serveur retire du panier ce qu'il ne peut pas vendre : une
     * référence épuisée dans Odoo, une référence absente du catalogue. Il
     * le dit dans sa réponse — `epuises` — mais cette page ne le lisait
     * pas. Le client voyait donc son panier se vider tout seul entre la
     * boutique et la commande, sans un mot, et écrivait pour demander
     * comment faire. C'est arrivé le 15 novembre 2026.
     *
     * Un panier qui se vide sans explication est pire qu'un produit
     * épuisé : le premier fait fuir, le second fait changer d'article. */
    var mot = "";
    var retires = (CALCUL.epuises || []).length;
    if (retires) {
      mot += '<p class="bc-alerte">' + (retires > 1
        ? retires + " articles ne sont plus disponibles et ont été retirés de votre panier."
        : "Un article n'est plus disponible et a été retiré de votre panier.") + '</p>';
    }
    if (!(CALCUL.lignes || []).length) {
      mot += '<p class="bc-alerte">Votre panier est vide. Si vous veniez d\'y mettre des produits, '
           + 'c\'est qu\'ils ne sont plus disponibles — écrivez-nous à contact@nishman.be, '
           + 'nous vous répondons le jour même.</p>';
    }

    $("bc-lignes").innerHTML = mot + (CALCUL.lignes || []).map(function (l) {
      return '' +
        '<div class="bc-ligne">' +
          '<div class="bc-ligne-img"><img src="/assets/img/products/' + echappe(l.image) +
            '" alt="" loading="lazy" /></div>' +
          '<div class="bc-ligne-txt">' +
            '<p class="bc-ligne-nom">' + echappe(l.nom_court || l.nom) + '</p>' +
            '<p class="bc-ligne-q">' + l.quantite + ' × ' + euros(l.prix_unitaire) + '</p>' +
          '</div>' +
          '<div class="bc-ligne-tot">' + euros(l.total) + '</div>' +
        '</div>';
    }).join("");

    $("bc-sous").textContent = euros(CALCUL.sous_total);
    $("bc-port").textContent = CALCUL.port_offert ? "Offerte" : euros(CALCUL.port);
    $("bc-port").className = CALCUL.port_offert ? "bc-offert" : "";
    $("bc-total").textContent = euros(CALCUL.total);
    $("bc-tva-lab").textContent = "dont TVA " + Math.round(CALCUL.taux_tva * 100) + " %";
    $("bc-tva").textContent = euros(CALCUL.tva);

    // La jauge : combien il manque pour la livraison offerte. C'est une
    // information, pas une pression — elle disparaît dès que le seuil est
    // franchi.
    var reste = CALCUL.port_manque;
    montrer("bc-jauge-zone", reste > 0);
    if (reste > 0) {
      var part = Math.min(100, (CALCUL.sous_total / CALCUL.port_franco) * 100);
      $("bc-jauge-barre").style.width = part.toFixed(1) + "%";
      $("bc-jauge-txt").innerHTML = "Plus que <b>" + euros(reste) + "</b> pour la livraison offerte.";
    }

    // Le sélecteur de points relais ne peut pas fonctionner sans la clé
    // publique. Si elle manque, on le dit plutôt que d'ouvrir une fenêtre
    // vide au client.
    if (!RELAIS_DISPO) {
      var s = $("bc-relais-souci");
      s.textContent = "La livraison en point relais est momentanément indisponible. "
                    + "Réessayez dans quelques minutes ou contactez-nous.";
      s.hidden = false;
      $("bc-choisir-relais").disabled = true;
    } else if (RELAIS_TRANSPORTEURS && !RELAIS_TRANSPORTEURS.length) {
      /* Aucun transporteur ne dessert de point relais vers ce pays. On le
         dit maintenant, à l'écran, plutôt que de laisser le client choisir
         un lieu de retrait qu'on ne pourrait pas honorer après paiement. */
      var sp = $("bc-relais-souci");
      sp.textContent = "La livraison en point relais n'est pas disponible vers ce pays. "
                     + "Choisissez la livraison à domicile.";
      sp.hidden = false;
      $("bc-choisir-relais").disabled = true;
    } else {
      $("bc-relais-souci").hidden = true;
      $("bc-choisir-relais").disabled = false;
    }
  }

  /* --- Le point relais ------------------------------------------------- */

  function ouvrirSelecteur() {
    if (!RELAIS_DISPO || !RELAIS_CLE) return;
    if (!window.sendcloud || !window.sendcloud.servicePoints) {
      afficherSouci("Le sélecteur de points relais n'a pas pu se charger. "
                  + "Vérifiez votre connexion et réessayez.");
      return;
    }
    afficherSouci("");

    // On centre la recherche sur la commune déjà saisie quand on l'a : le
    // client n'a pas à retaper son code postal.
    var config = {
      apiKey: RELAIS_CLE,
      country: pays(),
      language: { en: "en-us", nl: "nl-nl", de: "de-de", tr: "en-us" }[document.documentElement.lang] || "fr-fr"
    };

    /* LE FILTRE QUI MANQUAIT. Sans lui, la carte montrait les points de
       TOUS les transporteurs, y compris ceux que le compte SendCloud ne
       sait pas servir vers ce pays — un point bpost au Luxembourg, par
       exemple. Le client choisissait, payait, et l'étiquette ne pouvait
       plus être créée. On n'ouvre donc la carte que sur les transporteurs
       dont SendCloud dit lui-même qu'ils acceptent un point relais vers
       cette destination. Liste inconnue : pas de filtre, comme avant.

       MAIS le sélecteur ne connaît pas tous les noms que l'API des
       méthodes d'envoi emploie. Relevé le 15 novembre 2026, en France
       comme en Belgique : demander « ups » à la carte fait échouer la
       recherche entière — « Une erreur s'est produite de notre côté » — et
       le client ne voit AUCUN point, pas même ceux de DPD ou de Mondial
       Relay qui l'entourent. Un transporteur de trop fermait donc la
       boutique à tout le monde. On retire ceux qu'on a vus casser la
       carte ; s'il ne reste rien, on n'envoie pas de filtre du tout,
       parce qu'une carte trop large vaut mieux qu'une carte vide. */
    var CASSENT_LA_CARTE = ["ups"];
    var utilisables = (RELAIS_TRANSPORTEURS || []).filter(function (t) {
      return CASSENT_LA_CARTE.indexOf(String(t).toLowerCase()) === -1;
    });

    /* ON NE MONTRE QUE LES MOINS CHERS — relevé sur la facture SendCloud
       du 16 novembre 2026, hors TVA, pour un service identique rendu au
       client : même type de point relais, même délai.

         vers la France    Mondial Relay 9,04 €   contre DPD Shop 13,03 €
         en Belgique       Mondial Relay 3,89 €   contre DPD Shop  6,81 €

       Le port encaissé est de 4,09 € HT, et il est offert dès 29,90 €.
       Chaque colis parti chez DPD coûtait donc 4 € de trop, sans que le
       client y gagne quoi que ce soit. Sur cent commandes françaises,
       400 € jetés.

       MAIS DPD RESTE EN FILET. Si un jour ni Mondial Relay ni bpost ne
       répondent pour ce pays, on retombe sur la liste entière plutôt que
       de n'afficher aucun point : une carte vide, c'est la boutique
       fermée, et on a déjà donné du 12 au 15 novembre. Un colis à 13 €
       vaut mieux qu'une vente perdue. */
    var MOINS_CHERS = ["mondial_relay", "bpost"];
    var economiques = utilisables.filter(function (t) {
      return MOINS_CHERS.indexOf(String(t).toLowerCase()) !== -1;
    });
    var retenus = economiques.length ? economiques : utilisables;

    if (RELAIS_TRANSPORTEURS && retenus.length) {
      config.carriers = retenus.join(",");
    }

    /* Le code postal et la commune, et RIEN DE PLUS. Avec la rue en plus,
       le sélecteur cherche la ligne entière chez son géocodeur, qui répond
       « Nous n'avons pas trouvé cette adresse » dès que la voie n'est pas
       écrite exactement comme il l'attend. Le client en déduit qu'il n'y a
       pas de point relais chez lui, alors qu'il y en a quatre à deux
       kilomètres. Le code postal, lui, ne se trompe jamais. */
    if (val("bc-cp")) config.postalCode = val("bc-cp");
    if (val("bc-ville")) config.city = val("bc-ville");

    window.sendcloud.servicePoints.open(config, function (point) {
      relais = point;
      afficherRelais();
    }, function (erreurs) {
      // « Closed » veut dire que le client a refermé sans choisir : ce
      // n'est pas une panne, et il ne faut surtout pas lui afficher une
      // erreur pour ça.
      var liste = [].concat(erreurs || []);
      if (liste.indexOf("Closed") >= 0) return;
      afficherSouci("Le choix du point relais n'a pas abouti. Réessayez.");
    });
  }

  function afficherSouci(m) {
    var s = $("bc-relais-souci");
    s.textContent = m || "";
    s.hidden = !m;
  }

  var JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

  function afficherRelais() {
    if (!relais) { montrer("bc-relais-choisi", false); return; }
    $("bc-relais-nom").textContent = relais.name || "Point relais";
    $("bc-relais-adr").textContent =
      [[relais.street, relais.house_number].filter(Boolean).join(" "),
       [relais.postal_code, relais.city].filter(Boolean).join(" ")]
        .filter(Boolean).join(" · ");

    // Les horaires du jour, quand SendCloud les donne : c'est la première
    // chose qu'on regarde avant de choisir un point relais.
    var h = $("bc-relais-h");
    var t = relais.formatted_opening_times;
    if (t) {
      var jour = (new Date().getDay() + 6) % 7;      // 0 = lundi chez SendCloud
      var plages = t[String(jour)] || [];
      h.textContent = plages.length
        ? JOURS[jour] + " : " + plages.join(", ")
        : JOURS[jour] + " : fermé";
      h.hidden = false;
    } else { h.hidden = true; }

    montrer("bc-relais-choisi", true);
    $("bc-choisir-relais").hidden = true;
    afficherSouci("");
    // Le reproche affiché plus haut n'a plus lieu d'être : laisser
    // « choisissez votre point relais » sous un point relais choisi donne
    // l'impression que la page n'a pas compris.
    var e = $("bc-erreur");
    if (e && /point relais|pickup point|afhaalpunt|Paketshop|[Tt]eslim nokta/i.test(e.textContent)) { e.textContent = ""; e.hidden = true; }
  }

  /* --- Le paiement ----------------------------------------------------- */

  var MESSAGES = {
    email: "Vérifiez votre adresse e-mail.",
    prenom: "Indiquez votre prénom.",
    nom: "Indiquez votre nom.",
    adresse: "Indiquez votre rue et votre numéro.",
    code_postal: "Indiquez votre code postal.",
    code_postal_format: "Ce code postal ne correspond pas au pays choisi. "
      + "Quatre chiffres en Belgique et au Luxembourg, cinq en France.",
    ville: "Indiquez votre ville.",
    telephone: "Indiquez un numéro de téléphone complet : le transporteur vous envoie le code du casier ou du point relais par SMS.",
    pays: "Nous livrons en Belgique, en France et au Luxembourg.",
    cgv: "Acceptez les conditions de vente pour continuer.",
    relais: "Choisissez votre point relais.",
    relais_inconnu: "Ce point relais n'est plus disponible. Choisissez-en un autre.",
    relais_pays: "Le point relais choisi n'est pas dans votre pays de livraison.",
    vide: "Votre panier est vide.",
    mollie: "Le paiement en ligne est momentanément indisponible.",
    sendcloud: "La livraison est momentanément indisponible.",
    reseau: "Connexion interrompue. Votre panier est conservé : réessayez.",
    serveur: "Notre serveur n'a pas répondu correctement. Rien ne vous a été débité et votre panier est conservé : réessayez dans un instant. L'incident a été enregistré de notre côté."
  };

  function erreurPage(m) {
    var e = $("bc-erreur");
    e.textContent = m || "";
    e.hidden = !m;
    if (m) e.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function payer() {
    if (envoiEnCours) return;
    erreurPage("");

    if (!$("bc-cgv").checked) { erreurPage(MESSAGES.cgv); return; }
    if (!relais || !relais.id) { erreurPage(MESSAGES.relais); return; }

    var corps = {
      selection: panier,
      cgv: true,
      client: {
        email: val("bc-email"),
        prenom: val("bc-prenom"),
        nom: val("bc-nom"),
        telephone: val("bc-tel"),
        adresse: val("bc-adresse"),
        code_postal: val("bc-cp"),
        ville: val("bc-ville"),
        pays: pays()
      },
      relais: { id: relais.id }
    };

    /* D'où vient cet acheteur — retenu à son arrivée par mesure.js, écrit
       ensuite sur la commande dans Odoo. Même code que côté
       professionnel, même raison : mesurer ce qu'une campagne rapporte en
       euros plutôt qu'en clics. */
    try {
      var venu = (typeof window.nishmanOrigine === "function")
        ? window.nishmanOrigine() : null;
      if (!venu) {
        var brut = sessionStorage.getItem("nishman-origine");
        venu = brut ? JSON.parse(brut) : null;
      }
      if (venu) corps.origine = venu;
    } catch (e) { /* sans origine, la commande part quand même */ }

    envoiEnCours = true;
    var b = $("bc-payer");
    b.disabled = true;
    b.textContent = "Ouverture du paiement…";

    /* Le serveur peut répondre autre chose que du JSON — page d'erreur
     * Cloudflare, dépassement de délai, fonction plantée. Dans ce cas
     * r.json() lève, et le client lisait « Connexion interrompue » alors
     * que sa connexion allait très bien. On lit le texte d'abord, on
     * tranche ensuite, et on nous le fait savoir. */
    /* L'étiquette de campagne de la visite, retenue par mesure.js.
       Elle part avec la commande pour que le tableau de bord puisse
       dire ce qu'une campagne a rapporté, et pas seulement combien de
       visites elle a amenées. Absente, elle ne part pas. */
    try {
      var etiquette = sessionStorage.getItem("nishman-c");
      if (etiquette) corps.campagne = etiquette;
    } catch (e) { /* stockage indisponible : on commande sans étiquette */ }

    var statutRecu = 0;
    fetch("/api/payer-public", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps)
    })
      .then(function (r) { statutRecu = r.status; return r.text(); })
      .then(function (texte) {
        var d = null;
        try { d = JSON.parse(texte); } catch (e) { d = null; }
        if (!d || typeof d !== "object") {
          /* Le titre, le code « Error 1xxx » et le Ray ID d'une page
           * d'erreur Cloudflare, plutôt que son en-tête HTML (1/12/2026). */
          var titreE = (texte.match(/<title>([^<]{0,160})/i) || [])[1] || "";
          var codeE = (texte.match(/Error\s*(?:code)?\s*:?\s*(\d{3,4})/i) || [])[1] || "";
          var rayE = (texte.match(/Ray ID:?\s*(?:<[^>]+>\s*)*([0-9a-f]{12,20})/i) || [])[1] || "";
          signaler("boutique", "reponse-illisible", statutRecu,
            (titreE || codeE || rayE)
              ? "page HTML · " + [titreE.trim(), codeE && "Error " + codeE, rayE && "Ray " + rayE].filter(Boolean).join(" · ")
              : texte.slice(0, 300));
          envoiEnCours = false;
          b.disabled = false;
          b.textContent = "Payer ma commande";
          erreurPage(MESSAGES.serveur || MESSAGES.reseau);
          return;
        }
        if (d.ok !== true || !d.paiement_url) {
          /* UN REFUS LISIBLE SE NOTE AUSSI — voir commander.js, même date.
             Depuis que les échecs répondent 503, leur corps n'est plus
             remplacé par la page de Cloudflare : le motif arrive enfin, et
             sans cette ligne le registre l'oublierait aussitôt. Seulement
             les 5xx : un panier vide ou un relais non choisi sont des 4xx
             et n'ont rien à y faire. */
          if (statutRecu >= 500) {
            signaler("boutique", "serveur", statutRecu,
              "motif=" + String((d.motif || d.code || "?")).slice(0, 60)
              + " · " + String(d.message || d.erreur || "").slice(0, 160)
              + (d.detail ? " · " + String(d.detail).slice(0, 80) : ""));
          }
          envoiEnCours = false;
          b.disabled = false;
          b.textContent = "Payer ma commande";
          var code = (d && (d.code || d.motif)) || "";
          erreurPage(MESSAGES[code] || (d && d.message) || (d && d.erreur) || MESSAGES.reseau);
          return;
        }
        // Le bouton reste verrouillé : on quitte la page. Le rouvrir
        // laisserait un instant où un second clic créerait un second
        // paiement.
        //
        // Le panier n'est PAS vidé ici. Le client part chez sa banque et
        // peut renoncer : s'il revient les mains vides, il doit retrouver
        // sa sélection. C'est la page de retour qui le videra, et seulement
        // sur un paiement reçu.
        window.location.href = d.paiement_url;
      })
      .catch(function (e) {
        signaler("boutique", "reseau", statutRecu, (e && e.message) || "fetch");
        envoiEnCours = false;
        b.disabled = false;
        b.textContent = "Payer ma commande";
        erreurPage(MESSAGES.reseau);
      });
  }

  /* Signaler un échec de commande. Écrit ailleurs que dans la console du
   * client : c'est la seule façon de savoir qu'une vente s'est perdue. */
  function signaler(etape, cause, statut, detail) {
    try {
      fetch("/api/incident", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          etape: etape, cause: cause,
          statut: statut || 0, detail: detail || ""
        }),
        keepalive: true
      }).catch(function () { /* un incident perdu, jamais une page cassée */ });
    } catch (e) { /* idem */ }
  }

  /* --- Le retour de chez la banque ------------------------------------- */

  var RELANCES = [1200, 1800, 2500, 3000, 4000, 5000, 6000, 8000, 10000];
  function dormir(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function peindre(o) {
    var ic = $("bc-retour-icone");
    ic.innerHTML = o.icone;
    ic.className = "bc-pastille" + (o.classe ? " " + o.classe : "");
    $("bc-retour-titre").textContent = o.titre || "";
    $("bc-retour-texte").textContent = o.texte || "";
    var d = $("bc-retour-detail");
    d.textContent = o.detail || "";
    d.hidden = !o.detail;
    montrer("bc-retour-reprendre", !!o.reprendre);
    montrer("bc-retour", true);
  }

  async function suivre(ref) {
    montrer("bc-attente", false);
    peindre({
      icone: "&#8230;", classe: "attente",
      titre: "Nous vérifions votre paiement",
      texte: "Quelques secondes : nous interrogeons votre banque. Ne fermez pas cette page."
    });

    for (var essai = 0; essai <= RELANCES.length; essai++) {
      if (essai > 0) await dormir(RELANCES[essai - 1]);

      var d = null, http = 0;
      try {
        var r = await fetch("/api/paiement-public?ref=" + encodeURIComponent(ref)
                            + "&t=" + Date.now(), { cache: "no-store" });
        http = r.status;
        d = await r.json();
      } catch (e) { d = null; }

      if (http === 404) {
        peindre({
          icone: "!", classe: "souci",
          titre: "Commande introuvable",
          texte: "Nous ne retrouvons pas cette commande. Si vous avez été débité, "
               + "écrivez-nous avec la référence " + ref + " et nous la retrouvons."
        });
        return;
      }
      if (!d || d.ok !== true) continue;

      if (d.traite === true) {
        viderPanier();
        if (window.NishmanAvis) window.NishmanAvis.proposer(ref, { public: true });
        peindre({
          icone: "&#10003;",
          titre: "Merci, c'est payé",
          texte: "Commande " + (d.commande || d.ref)
               + ". Votre preuve d'achat part par e-mail.",
          detail: "Nous préparons votre colis. Vous recevrez le numéro de suivi dès "
                + "qu'il partira vers votre point relais."
        });
        return;
      }

      if (d.perdu === true) {
        peindre({
          icone: "!", classe: "souci",
          titre: "Paiement non abouti",
          texte: "Rien ne vous a été débité. Votre panier est conservé : vous pouvez "
               + "reprendre votre commande.",
          reprendre: Object.keys(panier).length > 0
        });
        return;
      }

      if (d.statut === "paye") {
        mesurerAchat(d);
        viderPanier();
        if (window.NishmanAvis) window.NishmanAvis.proposer(ref, { public: true });
        peindre({
          icone: "&#10003;",
          titre: "Merci, c'est payé",
          texte: "Votre paiement est enregistré. Nous finalisons votre commande…"
        });
      }
    }

    var fin = null;
    try {
      var rf = await fetch("/api/paiement-public?ref=" + encodeURIComponent(ref)
                           + "&t=" + Date.now(), { cache: "no-store" });
      fin = await rf.json();
    } catch (e) {}

    if (fin && fin.statut === "paye") {
      mesurerAchat(fin);
      viderPanier();
      if (window.NishmanAvis) window.NishmanAvis.proposer(ref, { public: true });
      peindre({
        icone: "&#10003;",
        titre: "Merci, c'est payé",
        texte: "Votre paiement est bien reçu. La confirmation vous parvient par e-mail "
             + "dans quelques minutes."
      });
    } else {
      peindre({
        icone: "&#8230;", classe: "attente",
        titre: "Confirmation en attente",
        texte: "Nous n'avons pas encore reçu la confirmation de votre banque. Elle peut "
             + "prendre quelques minutes. Ne payez pas une seconde fois : nous vous "
             + "écrivons dès qu'elle arrive."
      });
    }
  }

  /* Le montant envoyé à la mesure est celui du SERVEUR, jamais un total
     recalculé dans le navigateur : c'est la même règle que pour le
     paiement lui-même, et pour la même raison — un chiffre venu de la
     page n'engage personne. */
  function mesurerAchat(d) {
    if (!d || !window.nishmanConsentement) return;
    window.nishmanConsentement.achatUneFois(d.ref, {
      value: Number(d.montant) || 0,
      currency: d.devise || "EUR",
      content_type: "product",
    });
  }

  /* --- Mise en route ---------------------------------------------------- */

  function brancher() {
    $("bc-choisir-relais").addEventListener("click", ouvrirSelecteur);
    $("bc-relais-changer").addEventListener("click", function () {
      relais = null;
      montrer("bc-relais-choisi", false);
      $("bc-choisir-relais").hidden = false;
      ouvrirSelecteur();
    });
    $("bc-payer").addEventListener("click", payer);

    // Changer de pays change le point relais possible : on repart à zéro
    // plutôt que de laisser un point belge sur une adresse française.
    $("bc-pays").addEventListener("change", function () {
      if (relais) {
        relais = null;
        montrer("bc-relais-choisi", false);
        $("bc-choisir-relais").hidden = false;
        afficherSouci("Vous avez changé de pays : choisissez à nouveau votre point relais.");
      }
      recalculer().then(function (d) { if (d) dessiner(); });
    });
  }

  async function demarrer() {
    panier = lirePanier();

    var ref = String(new URLSearchParams(window.location.search).get("retour") || "").trim();
    if (ref) {
      await suivre(ref);
      var rep = $("bc-retour-reprendre");
      if (rep) rep.addEventListener("click", function () {
        window.location.href = "/boutique/commander/";
      });
      return;
    }

    if (!Object.keys(panier).length) {
      montrer("bc-attente", false);
      montrer("bc-vide", true);
      return;
    }

    var d = await recalculer();
    montrer("bc-attente", false);

    if (!d || !d.lignes || !d.lignes.length) { montrer("bc-vide", true); return; }

    dessiner();
    montrer("bc-tunnel", true);
    brancher();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", demarrer);
  } else {
    demarrer();
  }
})();
