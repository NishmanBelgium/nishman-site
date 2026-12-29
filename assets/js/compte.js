/* ==========================================================================
   COMPTE — le navigateur côté client : formulaires, session, espace.
   Un seul fichier sert les quatre pages de l'espace professionnel ; chacune
   n'active que ce qui la concerne, selon les éléments présents dans son HTML.

   Les textes ne sont pas écrits ici : ils viennent de compte-langues.js,
   chargé juste avant. Ce fichier ne contient que de la logique.
   ========================================================================== */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };

  /* ── langue ───────────────────────────────────────────────────────── */

  var LANGS = ["fr", "en", "nl", "de", "tr"];
  var CLE_LANGUE = "nishman-lang";

  var LANG = (function () {
    try {
      var l = localStorage.getItem(CLE_LANGUE);
      if (LANGS.indexOf(l) !== -1) return l;
    } catch (x) {}
    return "fr";
  })();

  var TOUT = window.NISHMAN_LANGUES || {};
  var T = TOUT[LANG] || TOUT.fr || {};
  var FR = TOUT.fr || {};

  // Une clé oubliée dans une langue retombe sur le français plutôt que sur
  // du vide : une page incomplète reste lisible.
  function t(cle) {
    if (T[cle] != null) return T[cle];
    if (FR[cle] != null) return FR[cle];
    return "";
  }

  // Une page peut renvoyer ici avec ?retour=/devis/ : on y retourne après
  // la connexion. On n'accepte qu'un chemin de ce site — « //ailleurs.com »
  // ressemble à un chemin mais mène dehors.
  function retourSur() {
    // On laisse le navigateur résoudre l'adresse, puis on vérifie qu'elle
    // reste chez nous : « /\ailleurs.com » ou « /%09/ailleurs.com »
    // passaient le filtre précédent et menaient sur un autre site.
    try {
      var r = new URLSearchParams(location.search).get("retour") || "";
      if (!r || r.charAt(0) !== "/") return "";
      var u = new URL(r, location.origin);
      if (u.origin === location.origin) return u.pathname + u.search + u.hash;
    } catch (x) {}
    return "";
  }

  function remplir(texte, valeurs) {
    return String(texte).replace(/\{(\w+)\}/g, function (tout, cle) {
      return valeurs && valeurs[cle] != null ? valeurs[cle] : tout;
    });
  }

  // Le serveur renvoie son message en français ET un code. On préfère la
  // traduction ; faute de code connu, le message français passe quand même,
  // ce qui vaut toujours mieux qu'un écran muet.
  function messageServeur(donnees, parDefaut) {
    if (!donnees) return parDefaut || "";
    var table = T.erreurs || FR.erreurs || {};
    var texte = table[donnees.code];
    if (texte) return remplir(texte, donnees);
    return donnees.erreur || donnees.message || parDefaut || "";
  }

  /* ── application des textes au HTML ───────────────────────────────── */

  function appliquerLangue() {
    document.documentElement.setAttribute("lang", LANG);

    var noeuds = document.querySelectorAll("[data-t]");
    for (var i = 0; i < noeuds.length; i++) {
      var texte = t(noeuds[i].getAttribute("data-t"));
      if (texte) noeuds[i].textContent = texte;
    }
    // Quelques textes contiennent un retour à la ligne volontaire.
    var html = document.querySelectorAll("[data-t-html]");
    for (var j = 0; j < html.length; j++) {
      var h = t(html[j].getAttribute("data-t-html"));
      if (h) html[j].innerHTML = h;
    }
    var aria = document.querySelectorAll("[data-t-aria]");
    for (var a = 0; a < aria.length; a++) {
      var et = t(aria[a].getAttribute("data-t-aria"));
      if (et) aria[a].setAttribute("aria-label", et);
    }
    var metas = document.querySelectorAll("meta[data-t-contenu]");
    for (var k = 0; k < metas.length; k++) {
      var c = t(metas[k].getAttribute("data-t-contenu"));
      if (c) metas[k].setAttribute("content", c);
    }
  }

  function brancherChoixLangue() {
    var boutons = document.querySelectorAll("[data-langue]");
    for (var i = 0; i < boutons.length; i++) {
      var b = boutons[i];
      b.setAttribute("aria-pressed", String(b.getAttribute("data-langue") === LANG));
      b.addEventListener("click", function () {
        var choisie = this.getAttribute("data-langue");
        if (choisie === LANG) return;
        try { localStorage.setItem(CLE_LANGUE, choisie); } catch (x) {}
        // Une partie des textes est posée par ce script au chargement :
        // on recharge plutôt que de tout repeindre à la main.
        location.reload();
      });
    }
  }

  appliquerLangue();
  brancherChoixLangue();

  /* ── outils ───────────────────────────────────────────────────────── */

  function echappe(txt) {
    return String(txt == null ? "" : txt)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function euros(n) {
    if (n == null || isNaN(n)) return "—";
    return Number(n).toFixed(2).replace(".", ",") + " €";
  }

  function dateCourte(iso) {
    if (!iso) return "—";
    var d = new Date(String(iso).replace(" ", "T"));
    if (isNaN(d)) return String(iso).slice(0, 10);
    try {
      return d.toLocaleDateString(t("locale") || "fr-BE",
        { day: "2-digit", month: "short", year: "numeric" });
    } catch (x) {
      return String(iso).slice(0, 10);
    }
  }

  function envoyer(url, corps) {
    return fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(corps),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        return { ok: r.ok, statut: r.status, donnees: d };
      });
    });
  }

  // Ce que l'on demande dépend du pays. En France, le champ accepte le
  // SIRET, le SIREN ou le numéro de TVA : c'est le registre des
  // entreprises qui tranche ensuite, côté serveur. Le site ne reconstitue
  // plus le numéro à partir du SIREN — voir la note dans _commun.js, à
  // l'endroit où vivait tvaDepuisSiret().
  function modelesIdentifiant() {
    return {
      BE: { label: t("id_BE_label"), aide: t("id_BE_aide") },
      FR: { label: t("id_FR_label"), aide: t("id_FR_aide") },
      LU: { label: t("id_LU_label"), aide: t("id_LU_aide") },
    };
  }

  function nomsPays() {
    return { BE: t("pays_BE"), FR: t("pays_FR"), LU: t("pays_LU") };
  }

  /* ── page de connexion ────────────────────────────────────────────── */

  var formConnexion = $("#form-connexion");

  if (formConnexion) {
    // Une session encore valable rend ce formulaire inutile : on emmène
    // directement la personne sur son compte. Sans ce contrôle, quelqu'un
    // de déjà connecté voyait un écran de connexion et en concluait,
    // à juste titre, que le site l'avait oublié.
    // La carte reste masquée le temps de la réponse, sinon le formulaire
    // apparaît une fraction de seconde avant de disparaître.
    var carte = document.querySelector(".carte-compte");
    if (carte && location.search.indexOf("creer") === -1) {
      carte.style.visibility = "hidden";
      fetch("/api/moi", {
        headers: { accept: "application/json" },
        credentials: "same-origin",
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.connecte) { location.replace(retourSur() || "/pro/compte/"); return; }
          carte.style.visibility = "";
        })
        .catch(function () { carte.style.visibility = ""; });
    }

    var formInscription = $("#form-inscription");
    var onglConnexion = $("#t-connexion");
    var onglInscription = $("#t-inscription");
    var message = $("#message");

    function dire(texte, genre) {
      message.textContent = texte;
      message.className = "message on " + (genre || "erreur");
    }
    function taire() { message.className = "message"; }

    function montrer(quoi) {
      var inscrire = quoi === "inscription";
      formConnexion.hidden = inscrire;
      formInscription.hidden = !inscrire;
      onglConnexion.setAttribute("aria-selected", String(!inscrire));
      onglInscription.setAttribute("aria-selected", String(inscrire));
      taire();
    }

    onglConnexion.addEventListener("click", function () { montrer("connexion"); });
    onglInscription.addEventListener("click", function () { montrer("inscription"); });

    // Un lien vers /pro/connexion/?creer ouvre directement le formulaire
    // de création : pratique pour les invitations envoyées par e-mail.
    if (location.search.indexOf("creer") !== -1) montrer("inscription");

    formConnexion.addEventListener("submit", function (e) {
      e.preventDefault();
      taire();
      var bouton = $("#b-connexion");
      bouton.disabled = true;
      bouton.textContent = t("b_connexion_cours");

      function rendreBouton() {
        bouton.disabled = false;
        bouton.textContent = t("b_connexion");
      }

      envoyer("/api/connexion", {
        email: $("#c-email").value.trim(),
        motdepasse: $("#c-mdp").value,
      }).then(function (r) {
        if (r.ok) { location.href = retourSur() || "/pro/compte/"; return; }
        dire(messageServeur(r.donnees, t("echec_connexion")));
        rendreBouton();
      }).catch(function () {
        dire(t("serveur"));
        rendreBouton();
      });
    });

    var IDENTIFIANT = modelesIdentifiant();
    var selPays = $("#i-pays");
    var blocInscription = $("#bloc-inscription");

    function majPays() {
      var modele = IDENTIFIANT[selPays.value];
      blocInscription.hidden = !modele;
      if (!modele) return;
      $("#l-identifiant").textContent = modele.label;
      $("#aide-identifiant").textContent = modele.aide;
    }

    selPays.addEventListener("change", majPays);
    majPays();

    /* « Pas encore d'entreprise ? » (11/12/2026) : la demande part sans
       numéro, NBD l'accepte ou non, et le compte commande ensuite avec TVA. */
    var SANS = false;
    var champIdentifiant = $("#i-identifiant") ? $("#i-identifiant").closest(".champ") : null;
    var blocSans = $("#bloc-sans-entreprise");
    var pSans = $("#p-sans-entreprise");
    function majSans() {
      if (!blocSans) return;
      blocSans.hidden = !SANS;
      if (pSans) pSans.hidden = SANS;
      if (champIdentifiant) champIdentifiant.hidden = SANS;
      var lSoc = document.querySelector("label[for='i-societe']");
      if (lSoc) lSoc.textContent = SANS ? t("l_lieu_sans_entreprise") : t("l_societe");
      var b = $("#b-inscription");
      if (b && !b.disabled) b.textContent = SANS ? t("b_demande") : t("b_inscription");
    }
    if ($("#lien-sans-entreprise")) $("#lien-sans-entreprise").addEventListener("click", function (e) { e.preventDefault(); SANS = true; majSans(); });
    if ($("#lien-avec-entreprise")) $("#lien-avec-entreprise").addEventListener("click", function (e) { e.preventDefault(); SANS = false; majSans(); });

    formInscription.addEventListener("submit", function (e) {
      e.preventDefault();
      taire();

      if (!selPays.value) { dire(t("pays_dabord")); return; }

      var bouton = $("#b-inscription");
      bouton.disabled = true;
      bouton.textContent = t("b_inscription_cours");

      function rendreBouton() {
        bouton.disabled = false;
        bouton.textContent = SANS ? t("b_demande") : t("b_inscription");
      }

      if (SANS) {
        if (!$("#i-situation").value) { dire(t("situation_dabord")); rendreBouton(); return; }
        envoyer("/api/inscription", {
          sans_entreprise: true,
          pays: selPays.value,
          situation: $("#i-situation").value,
          message: $("#i-message").value.trim(),
          societe: $("#i-societe").value.trim(),
          prenom: $("#i-prenom").value.trim(),
          nom: $("#i-nom").value.trim(),
          telephone: $("#i-tel").value.trim(),
          adresse: $("#i-adresse").value.trim(),
          code_postal: $("#i-cp").value.trim(),
          ville: $("#i-ville").value.trim(),
          email: $("#i-email").value.trim(),
          motdepasse: $("#i-mdp").value,
          connu: ($("#i-connu") || {}).value || "",
          campagne: (function () { try { return sessionStorage.getItem("nishman-c") || ""; } catch (e) { return ""; } })(),
          clic: (function () { try { return window.nishmanClic ? window.nishmanClic() : null; } catch (e) { return null; } })(),
        }).then(function (r) {
          if (r.ok) {
            try { if (window.nishmanGeste) window.nishmanGeste("pro-demande-sans-entreprise"); } catch (x) {}
            formInscription.hidden = true;
            dire(t("demande_envoyee"), "succes");
            try { window.scrollTo(0, 0); } catch (x) {}
            return;
          }
          dire(messageServeur(r.donnees, t("echec_inscription")));
          rendreBouton();
        }).catch(function () { dire(t("serveur")); rendreBouton(); });
        return;
      }

      envoyer("/api/inscription", {
        pays: selPays.value,
        societe: $("#i-societe").value.trim(),
        identifiant: $("#i-identifiant").value.trim(),
        prenom: $("#i-prenom").value.trim(),
        nom: $("#i-nom").value.trim(),
        telephone: $("#i-tel").value.trim(),
        adresse: $("#i-adresse").value.trim(),
        code_postal: $("#i-cp").value.trim(),
        ville: $("#i-ville").value.trim(),
        email: $("#i-email").value.trim(),
        motdepasse: $("#i-mdp").value,
        // L'étiquette de la pub qui a amené ce salon, retenue par mesure.js
        // le temps de la visite. Posée sur son compte, elle suit ensuite
        // toutes ses commandes : c'est ce qui dit ce qu'une campagne a
        // rapporté en salons et en euros, pas seulement en clics.
        // « Comment nous avez-vous connus ? » : facultatif, une seule valeur de la liste.
        connu: ($("#i-connu") || {}).value || "",
        campagne: (function () { try { return sessionStorage.getItem("nishman-c") || ""; } catch (e) { return ""; } })(),
          clic: (function () { try { return window.nishmanClic ? window.nishmanClic() : null; } catch (e) { return null; } })(),
      }).then(function (r) {
        if (r.ok) {
          // Un numéro douteux ne bloque pas l'inscription, mais on ne le passe
          // pas sous silence : il repart avec l'inscrit sur sa page de compte.
          // On transmet le code, pas la phrase : la page de compte le rendra
          // dans la langue qui y est choisie.
          if (r.donnees.avertissement) {
            try {
              sessionStorage.setItem("nishman-avis", JSON.stringify({
                code: r.donnees.avertissement_code || "",
                texte: r.donnees.avertissement,
              }));
            } catch (x) {}
          }

          /* Ce que le registre des entreprises a répondu, porté jusqu'à la
             page de compte. C'est la pièce qui manquait le plus : un
             coiffeur en franchise en base découvrait la TVA sur sa facture
             sans jamais avoir été prévenu. Un fait normal s'affiche en
             « info », une saisie à corriger en « erreur ». */
          if (r.donnees.message_fiscal) {
            try {
              sessionStorage.setItem("nishman-avis", JSON.stringify({
                code: "",
                texte: r.donnees.message_fiscal,
                ton: r.donnees.statut_fiscal === "a_corriger" ? "erreur" : "info",
              }));
            } catch (x) {}
          }

          // La mesure publicitaire se fait sur la page suivante, pas ici.
          // Un évènement émis juste avant une redirection part dans une
          // requête que le navigateur annule en changeant de page : il
          // serait perdu une fois sur deux, et le coût d'acquisition
          // paraîtrait deux fois meilleur qu'il ne l'est. On dépose donc
          // de quoi l'émettre, et la page de compte s'en charge.
          try {
            var cpt = r.donnees.compte || {};
            sessionStorage.setItem("nishman-inscrit", JSON.stringify({
              cle: cpt.email || String(Date.now()),
              statut: cpt.tva_statut || "jamais",
              pays: cpt.pays || "",
            }));
          } catch (x) {}

          /* Un compte de plus. Compteur du jour, rien d'autre : ni qui,
             ni d'où. C'est la seule marche du tunnel professionnel qu'on
             ne pouvait pas déduire d'une page vue, et c'est celle qui
             décide de tout le reste — un salon qui n'ouvre pas de compte
             ne verra jamais un prix. */
          try { if (window.nishmanGeste) window.nishmanGeste("pro-compte-ouvert"); } catch (x) {}

          location.href = retourSur() || "/pro/compte/";
          return;
        }
        /* Un refus compte autant qu'une réussite. Si le mur rejette des
           salons réels — numéro de TVA mal saisi, pays non couvert — il
           faut que ça se voie dans le tableau de bord, et pas seulement
           dans la frustration de quelqu'un qu'on ne reverra pas. */
        try { if (window.nishmanGeste) window.nishmanGeste("pro-compte-echec"); } catch (x) {}
        dire(messageServeur(r.donnees, t("echec_inscription")));
        rendreBouton();
      }).catch(function () {
        dire(t("serveur"));
        rendreBouton();
      });
    });
  }

  /* ── mot de passe oublié : demande du lien ────────────────────────── */

  var formOubli = $("#form-oubli");

  if (formOubli) {
    var msgOubli = $("#message");

    formOubli.addEventListener("submit", function (e) {
      e.preventDefault();
      msgOubli.className = "message";
      var b = $("#b-oubli");
      b.disabled = true;
      b.textContent = t("b_oubli_cours");

      envoyer("/api/oubli", { email: $("#o-email").value.trim() })
        .then(function (r) {
          b.disabled = false;
          b.textContent = t("b_oubli");
          if (!r.ok) {
            msgOubli.textContent = messageServeur(r.donnees, t("echec_envoi"));
            msgOubli.className = "message on erreur";
            return;
          }
          // Le message est le même que l'adresse existe ou non : le serveur
          // ne dit pas qui est client, et la page ne le trahit pas non plus.
          msgOubli.textContent = messageServeur(r.donnees);
          msgOubli.className = "message on succes";
          formOubli.hidden = true;
        })
        .catch(function () {
          b.disabled = false;
          b.textContent = t("b_oubli");
          msgOubli.textContent = t("serveur");
          msgOubli.className = "message on erreur";
        });
    });
  }

  /* ── mot de passe oublié : nouveau mot de passe ───────────────────── */

  var formReinit = $("#form-reinit");

  if (formReinit) {
    var msgReinit = $("#message");
    var jeton = new URLSearchParams(location.search).get("j") || "";

    if (!jeton) {
      msgReinit.textContent = t("lien_incomplet_page");
      msgReinit.className = "message on erreur";
      formReinit.hidden = true;
    }

    formReinit.addEventListener("submit", function (e) {
      e.preventDefault();
      msgReinit.className = "message";

      var mdp = $("#r-mdp").value;
      if (mdp !== $("#r-confirme").value) {
        msgReinit.textContent = t("mdp_differents");
        msgReinit.className = "message on erreur";
        return;
      }

      var b = $("#b-reinit");
      b.disabled = true;
      b.textContent = t("b_enregistrer_cours");

      envoyer("/api/reinitialiser", { jeton: jeton, motdepasse: mdp })
        .then(function (r) {
          if (r.ok) {
            msgReinit.textContent = t("mdp_enregistre");
            msgReinit.className = "message on succes";
            formReinit.hidden = true;
            setTimeout(function () { location.href = "/pro/connexion/"; }, 2500);
            return;
          }
          b.disabled = false;
          b.textContent = t("b_enregistrer");
          msgReinit.textContent = messageServeur(r.donnees, t("echec_enregistrement"));
          msgReinit.className = "message on erreur";
        })
        .catch(function () {
          b.disabled = false;
          b.textContent = t("b_enregistrer");
          msgReinit.textContent = t("serveur");
          msgReinit.className = "message on erreur";
        });
    });
  }

  /* ── espace du compte ─────────────────────────────────────────────── */

  var espace = $("#espace");

  if (espace) {
    var MOI = null;
    var PAYS = nomsPays();
    var MODELES = modelesIdentifiant();

    fetch("/api/moi", { headers: { accept: "application/json" }, credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.connecte) { location.href = "/pro/connexion/"; return; }
        MOI = d.compte;
        /* Le lien vers les chiffres, pour le seul compte d'administration.
           Il n'ouvre aucun accès — /api/stats revérifie de son côté — il
           évite seulement d'avoir à retenir une adresse. */
        var chiffres = $("#lien-chiffres");
        if (chiffres && d.admin) chiffres.hidden = false;
        remplirEntete();
        remplirApercu();
        remplirProfil();
        espace.hidden = false;
        chargerCommandes();
      })
      .catch(function () { location.href = "/pro/connexion/"; });

    /* ---- navigation entre les vues ---- */

    var onglets = $("#onglets-espace");
    onglets.addEventListener("click", function (e) {
      var b = e.target.closest("[data-vue]");
      if (!b) return;
      montrerVue(b.dataset.vue);
    });

    function montrerVue(quelle) {
      var bs = onglets.querySelectorAll("[data-vue]");
      for (var i = 0; i < bs.length; i++) {
        bs[i].setAttribute("aria-selected", String(bs[i].dataset.vue === quelle));
      }
      var vues = espace.querySelectorAll("section.vue");
      for (var j = 0; j < vues.length; j++) {
        vues[j].hidden = vues[j].dataset.vue !== quelle;
      }
      // L'ancre dans l'adresse permet de revenir sur la même vue après
      // un rechargement, et de donner un lien direct à quelqu'un.
      try { history.replaceState(null, "", "#" + quelle); } catch (x) {}
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    var depart = (location.hash || "").replace("#", "");
    if (depart && espace.querySelector('section.vue[data-vue="' + depart + '"]')) {
      montrerVue(depart);
    }

    /* ---- en-tête et aperçu ---- */

    function remplirEntete() {
      $("#nom-salon").textContent = MOI.salon;
      $("#mail-compte").textContent = MOI.email;

      // Un avertissement déposé à l'inscription est montré une fois, ici.
      try {
        var brut = sessionStorage.getItem("nishman-avis");
        if (brut) {
          sessionStorage.removeItem("nishman-avis");
          var avis;
          try { avis = JSON.parse(brut); } catch (y) { avis = { texte: brut }; }
          dire($("#msg-profil"), messageServeur({
            code: avis.code, erreur: avis.texte,
          }), avis.ton || "erreur");
          montrerVue("coordonnees");
        }
      } catch (x) {}

      // Le compte vient d'être créé : c'est le moment de le signaler à la
      // mesure publicitaire, si et seulement si le visiteur l'a acceptée.
      // Rien n'est mis en file d'attente : un inscrit qui a refusé n'est
      // pas compté, et il ne le sera pas davantage plus tard.
      try {
        var neuf = sessionStorage.getItem("nishman-inscrit");
        if (neuf) {
          sessionStorage.removeItem("nishman-inscrit");
          var i = JSON.parse(neuf);
          if (window.nishmanConsentement) {
            window.nishmanConsentement.compteProUneFois(i.cle, i.statut,
              { country: i.pays || "" });
          }
        }
      } catch (x) {}
    }

    function remplirApercu() {
      var c = MOI;
      var etiquette = c.tva_valide
        ? ' <span class="etiquette vert">' + echappe(t("etiq_verifie")) + "</span>"
        : ' <span class="etiquette gris">' + echappe(t("etiq_a_verifier")) + "</span>";

      var html =
        paire(t("a_societe"), echappe(c.salon)) +
        paire(t("a_responsable"),
              echappe([c.prenom, c.nom].filter(Boolean).join(" ")) || "—") +
        paire(t("a_pays"), echappe(PAYS[c.pays] || c.pays || "—"));

      if (c.siret) html += paire(t("a_siret"), echappe(c.siret));
      html += paire(t("a_tva"), c.tva
        ? echappe(c.tva) + etiquette
        : '<span class="etiquette gris">' + echappe(t("etiq_a_renseigner")) + "</span>");

      var adresse = [c.adresse, [c.code_postal, c.ville].filter(Boolean).join(" ")]
        .filter(Boolean).join(", ");
      html += paire(t("a_adresse"), echappe(adresse) || "—") +
              paire(t("a_tel"), echappe(c.telephone) || "—") +
              paire(t("a_email"), echappe(c.email)) +
              paire(t("a_cree"), dateCourte(c.depuis));

      $("#infos").innerHTML = html;
    }

    function paire(terme, valeur) {
      return '<div class="paire"><dt>' + echappe(terme) + "</dt><dd>" + valeur + "</dd></div>";
    }

    /* ---- messages ---- */

    function dire(zone, texte, genre) {
      zone.textContent = texte;
      zone.className = "message on " + (genre || "erreur");
    }
    function taire(zone) { zone.className = "message"; }

    /* ---- coordonnées ---- */

    var formProfil = $("#form-profil");
    var selPaysProfil = $("#p-pays");

    function remplirProfil() {
      selPaysProfil.value = MOI.pays || "BE";
      $("#p-societe").value = MOI.salon || "";
      /* En France, le champ accepte le SIRET ou le numéro de TVA. On y
         remet ce que le compte porte réellement : le SIRET s'il en a un,
         sinon son numéro — un compte créé en tapant le numéro n'a pas de
         SIRET, et lui présenter un champ vide le pousserait à ressaisir,
         donc à se tromper. */
      $("#p-identifiant").value = MOI.pays === "FR" ? (MOI.siret || MOI.tva || "")
                                                    : (MOI.tva || "").replace(/^[A-Z]{2}/, "");
      $("#p-prenom").value = MOI.prenom || "";
      $("#p-nom").value = MOI.nom || "";
      $("#p-tel").value = MOI.telephone || "";
      $("#p-adresse").value = MOI.adresse || "";
      $("#p-cp").value = MOI.code_postal || "";
      $("#p-ville").value = MOI.ville || "";
      majPaysProfil();
      rendreEtatTva(null);
    }

    function majPaysProfil() {
      var modele = MODELES[selPaysProfil.value] || MODELES.BE;
      $("#p-l-identifiant").textContent = modele.label;
      $("#p-aide-identifiant").textContent = modele.aide;
    }

    /* ── Statut du numéro au registre européen ───────────────────────
       C'est lui qui décide de l'autoliquidation. Le client doit pouvoir
       le lire et le relancer sans nous appeler : une saturation du
       registre dure quelques secondes, un coup de téléphone bien plus. */

    function rendreEtatTva(etat) {
      var zone = $("#tva-etat");
      if (!zone) return;

      var statut = (etat && etat.statut) || MOI.tva_statut || "jamais";
      var pays = MOI.pays || "BE";
      var numero = MOI.tva || MOI.siret || "";

      // Sans numéro, il n'y a rien à vérifier.
      if (!numero) { zone.hidden = true; return; }
      zone.hidden = false;

      var couleurs = { valide: "vert", valide_sans_preuve: "vert", valide_manuel: "vert",
                       invalide: "rouge", a_corriger: "rouge",
                       indisponible: "orange", a_verifier: "orange",
                       jamais: "gris", sans_numero: "gris" };
      var pastille = $("#tva-pastille");
      pastille.className = "tva-pastille " + (couleurs[statut] || "gris");
      $("#tva-texte").textContent = t("tva_" + statut) || t("tva_jamais");

      // Ce que ça change concrètement pour ses commandes.
      var detail = $("#tva-detail");
      var phrase;
      if (pays === "BE") phrase = t("tva_national");
      else if (statut === "valide" || statut === "valide_sans_preuve" || statut === "valide_manuel") phrase = t("tva_exonere");
      else phrase = t("tva_avec_tva");

      if (statut === "indisponible") phrase += " " + t("tva_retenter");
      else if ((statut === "invalide" || statut === "sans_numero") && pays !== "BE") phrase += " " + t("tva_demander");

      var quand = (etat && etat.verifie_le) || MOI.tva_verifiee_le || "";
      if (quand) {
        try {
          phrase += " — " + t("tva_le") + " " +
                    new Date(quand).toLocaleDateString(LANG === "fr" ? "fr-BE" : LANG);
        } catch (x) {}
      }
      detail.textContent = phrase;
      detail.hidden = false;
    }

    var boutonTva = $("#tva-verifier");
    if (boutonTva) {
      boutonTva.addEventListener("click", function () {
        var libelle = boutonTva.textContent;
        boutonTva.disabled = true;
        boutonTva.textContent = t("tva_encours");

        fetch("/api/tva", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (d && d.ok) {
              MOI.tva_statut = d.statut;
              MOI.tva_valide = !!d.exonere;
              if (d.tva) MOI.tva = d.tva;
              MOI.tva_verifiee_le = d.verifie_le || "";
              rendreEtatTva(d);
              remplirApercu();
            }
          })
          .catch(function () { /* le bouton revient, le client réessaie */ })
          .then(function () {
            boutonTva.disabled = false;
            boutonTva.textContent = libelle;
          });
      });
    }
    selPaysProfil.addEventListener("change", majPaysProfil);

    $("#b-profil-annuler").addEventListener("click", function () {
      remplirProfil();
      taire($("#msg-profil"));
    });

    formProfil.addEventListener("submit", function (e) {
      e.preventDefault();
      var zone = $("#msg-profil");
      taire(zone);
      var b = $("#b-profil");
      b.disabled = true;
      b.textContent = t("b_enregistrer_cours");

      envoyer("/api/profil", {
        pays: selPaysProfil.value,
        societe: $("#p-societe").value.trim(),
        identifiant: $("#p-identifiant").value.trim(),
        prenom: $("#p-prenom").value.trim(),
        nom: $("#p-nom").value.trim(),
        telephone: $("#p-tel").value.trim(),
        adresse: $("#p-adresse").value.trim(),
        code_postal: $("#p-cp").value.trim(),
        ville: $("#p-ville").value.trim(),
      }).then(function (r) {
        b.disabled = false;
        b.textContent = t("b_enregistrer");
        if (!r.ok) {
          dire(zone, messageServeur(r.donnees, t("echec_enregistrement")));
          return;
        }

        /* Trois issues, trois tons. Le message du registre passe devant
           l'avertissement de cohérence : quand la France a répondu, ce
           qu'elle dit vaut mieux qu'un contrôle de clé. Et « votre
           entreprise n'a pas de numéro intracommunautaire » n'est pas un
           échec d'enregistrement : les coordonnées, elles, sont bien
           enregistrées. */
        var fiscal = r.donnees.message_fiscal || "";
        var avis = r.donnees.avertissement
          ? messageServeur({ code: r.donnees.avertissement_code,
                             erreur: r.donnees.avertissement })
          : "";
        if (fiscal) {
          dire(zone, fiscal, r.donnees.statut_fiscal === "a_corriger" ? "erreur" : "info");
        } else {
          dire(zone, avis || t("profil_ok"), avis ? "erreur" : "succes");
        }

        // On relit le compte plutôt que de recopier ce qu'on vient d'envoyer :
        // c'est le serveur qui a le dernier mot — notamment sur le numéro de
        // TVA, que le registre des entreprises peut avoir corrigé.
        return fetch("/api/moi", { headers: { accept: "application/json" }, credentials: "same-origin" })
          .then(function (x) { return x.json(); })
          .then(function (d) {
            if (d.connecte) { MOI = d.compte; remplirEntete(); remplirApercu(); remplirProfil(); }
          });
      }).catch(function () {
        b.disabled = false;
        b.textContent = t("b_enregistrer");
        dire(zone, t("serveur"));
      });
    });

    /* ---- adresse de connexion ---- */

    $("#form-email").addEventListener("submit", function (e) {
      e.preventDefault();
      var zone = $("#msg-email");
      taire(zone);
      var b = $("#b-email");
      b.disabled = true;
      b.textContent = t("b_changement_cours");

      envoyer("/api/email", {
        email: $("#e-email").value.trim(),
        motdepasse: $("#e-mdp").value,
      }).then(function (r) {
        b.disabled = false;
        b.textContent = t("b_changer_email");
        if (!r.ok) {
          dire(zone, messageServeur(r.donnees, t("echec_changement")));
          return;
        }
        MOI.email = r.donnees.email;
        remplirEntete();
        remplirApercu();
        $("#e-email").value = "";
        $("#e-mdp").value = "";
        dire(zone, remplir(t("email_ok"), { email: r.donnees.email }), "succes");
      }).catch(function () {
        b.disabled = false;
        b.textContent = t("b_changer_email");
        dire(zone, t("serveur"));
      });
    });

    /* ---- mot de passe ---- */

    $("#form-mdp").addEventListener("submit", function (e) {
      e.preventDefault();
      var zone = $("#msg-mdp");
      taire(zone);

      var nouveau = $("#m-nouveau").value;
      if (nouveau !== $("#m-confirme").value) {
        dire(zone, t("mdp_differents_nouveaux"));
        return;
      }

      var b = $("#b-mdp");
      b.disabled = true;
      b.textContent = t("b_changement_cours");

      envoyer("/api/motdepasse", {
        actuel: $("#m-actuel").value,
        nouveau: nouveau,
      }).then(function (r) {
        b.disabled = false;
        b.textContent = t("b_changer_mdp");
        if (!r.ok) {
          dire(zone, messageServeur(r.donnees, t("echec_changement")));
          return;
        }
        $("#m-actuel").value = "";
        $("#m-nouveau").value = "";
        $("#m-confirme").value = "";
        dire(zone, t("mdp_change"), "succes");
      }).catch(function () {
        b.disabled = false;
        b.textContent = t("b_changer_mdp");
        dire(zone, t("serveur"));
      });
    });

    /* ---- commandes ---- */

    function chargerCommandes() {
      var zone = $("#commandes");
      fetch("/api/commandes", { headers: { accept: "application/json" }, credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d.pret)     { zone.innerHTML = vide(t("cmd_pas_prete")); return; }
          if (d.inconnu)   { zone.innerHTML = vide(t("cmd_inconnu"));   return; }
          if (!d.commandes.length) { zone.innerHTML = vide(t("cmd_vide")); return; }
          zone.innerHTML = tableau(d.commandes);
          poserDernieres(d.commandes);
        })
        .catch(function () { zone.innerHTML = vide(t("cmd_echec")); });
    }

    /* Les trois dernières commandes, en tête de l'aperçu (28/12/2026) :
       l'historique existait, mais au quatrième onglet, où personne ne le
       trouvait. Une ligne par commande, lisible sur téléphone, avec
       « Commander à nouveau » ; un clic sur la référence ouvre son détail
       dans l'onglet « Mes commandes ». Les devis non confirmés et les
       commandes annulées ne sont pas des achats : ils restent dans la
       liste complète, pas ici. */
    function poserDernieres(commandes) {
      var bloc = $("#bloc-dernieres"), zone = $("#dernieres");
      if (!bloc || !zone) return;
      var achats = [];
      for (var i = 0; i < commandes.length && achats.length < 3; i++) {
        var c = commandes[i];
        if (c.id != null && (c.etat_code === "sale" || c.etat_code === "done")) achats.push(c);
      }
      if (!achats.length) { bloc.hidden = true; return; }
      var html = '<ul class="dernieres">';
      for (var j = 0; j < achats.length; j++) {
        var a = achats[j];
        html += "<li>" +
          '<button type="button" class="d-voir d-ref" data-ouvrir="' + echappe(a.id) + '">' +
            "<strong>" + echappe(a.reference) + "</strong>" +
            "<span>" + dateCourte(a.date) + "</span></button>" +
          '<span class="d-total">' + euros(a.total_ht) + "</span>" +
          '<button type="button" class="bouton-plein bouton-court" data-recommander-vite="' + echappe(a.id) + '">' +
            echappe(t("det_recommander")) + "</button>" +
          "</li>";
      }
      zone.innerHTML = html + "</ul>";
      bloc.hidden = false;
    }

    espace.addEventListener("click", function (e) {
      var vite = e.target.closest("#dernieres [data-recommander-vite]");
      if (vite) { recommanderVite(vite); return; }
      var ouvrir = e.target.closest("#dernieres [data-ouvrir]");
      if (ouvrir) {
        montrerVue("commandes");
        var tr = zoneCmd.querySelector('tr.cmd-ouvrable[data-id="' + ouvrir.getAttribute("data-ouvrir") + '"]');
        if (tr && tr.getAttribute("aria-expanded") !== "true") basculerDetail(tr);
        return;
      }
      var aller = e.target.closest("[data-aller]");
      if (aller) montrerVue(aller.getAttribute("data-aller"));
    });

    // Ces trois messages contiennent un <br /> voulu : ils viennent de la
    // table des langues, pas d'une saisie, et ne sont donc pas échappés.
    function vide(texte) { return '<p class="vide">' + texte + "</p>"; }

    function tableau(lignes) {
      var html = '<table class="table-cmd"><thead><tr>' +
        "<th>" + echappe(t("t_reference")) + "</th>" +
        "<th>" + echappe(t("t_date")) + "</th>" +
        "<th>" + echappe(t("t_etat")) + "</th>" +
        '<th class="nombre">' + echappe(t("t_total")) + "</th>" +
        "<th></th>" +
        "</tr></thead><tbody>";

      for (var i = 0; i < lignes.length; i++) {
        var c = lignes[i];
        // L'état arrive d'Odoo sous forme de code ; le texte français qui
        // l'accompagne ne sert que si la langue ne connaît pas ce code.
        var etat = (T.etats || {})[c.etat_code] || c.etat || "";
        var ouvrable = c.id != null;

        html += "<tr" +
          (ouvrable
            ? ' class="cmd-ouvrable" data-id="' + echappe(c.id) + '"' +
              ' tabindex="0" role="button" aria-expanded="false"' +
              ' title="' + echappe(t("det_voir")) + '"'
            : "") +
          // Sur téléphone, la colonne date disparaît et la date passe sous
          // la référence : sinon le bouton sortait de l'écran (vu le 28/12).
          "><td>" + echappe(c.reference) +
            '<span class="date-mobile">' + dateCourte(c.date) + "</span></td>" +
          "<td>" + dateCourte(c.date) + "</td>" +
          "<td>" + echappe(etat) + "</td>" +
          '<td class="nombre">' + euros(c.total_ht) + "</td>" +
          // Recommander en un clic, sans déplier le détail (plan de janvier 2027).
          "<td>" + (ouvrable
            ? '<button type="button" class="bouton-plein bouton-court" data-recommander-vite="' + echappe(c.id) + '">'
              + echappe(t("det_recommander")) + "</button>"
            : "") + "</td></tr>";

        if (ouvrable) {
          html += '<tr class="cmd-detail" data-detail="' + echappe(c.id) +
                  '" hidden><td colspan="5"></td></tr>';
        }
      }
      return html + "</tbody></table>";
    }

    /* ---- le détail d'une commande ---- */

    // La zone, elle, ne change jamais : on écoute sur elle plutôt que sur
    // des lignes qui sont réécrites à chaque chargement.
    var zoneCmd = $("#commandes");

    zoneCmd.addEventListener("click", function (e) {
      var vite = e.target.closest("[data-recommander-vite]");
      if (vite) { e.stopPropagation(); recommanderVite(vite); return; }
      var tr = e.target.closest("tr.cmd-ouvrable");
      if (tr) basculerDetail(tr);
    });

    /* Un clic sur « Commander à nouveau » dans la liste : le panier est
       rempli avec la commande (cadeaux à 0 € exceptés), puis on ouvre la
       page de commande. Rien ne part sans que le client valide. */
    function recommanderVite(bouton) {
      var id = bouton.getAttribute("data-recommander-vite");
      bouton.disabled = true;
      fetch("/api/commande?id=" + encodeURIComponent(id), { headers: { accept: "application/json" }, credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.pret || !d.lignes || !d.lignes.length) { bouton.disabled = false; return; }
          var zone = document.createElement("p");
          recommander(d.lignes, zone);
          if (/succes/.test(zone.className)) window.location.href = "/commander/";
          else { bouton.disabled = false; bouton.title = zone.textContent; }
        })
        .catch(function () { bouton.disabled = false; });
    }

    // Une ligne qui se déplie à la souris doit se déplier au clavier.
    zoneCmd.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
      var tr = e.target.closest ? e.target.closest("tr.cmd-ouvrable") : null;
      if (!tr) return;
      e.preventDefault();
      basculerDetail(tr);
    });

    function basculerDetail(tr) {
      var id = tr.getAttribute("data-id");
      var det = zoneCmd.querySelector('tr.cmd-detail[data-detail="' + id + '"]');
      if (!det) return;

      if (!det.hidden) {
        det.hidden = true;
        tr.setAttribute("aria-expanded", "false");
        return;
      }
      det.hidden = false;
      tr.setAttribute("aria-expanded", "true");

      // Une commande déjà lue ne se redemande pas : son contenu ne bouge plus.
      if (det.getAttribute("data-charge")) return;

      var cellule = det.firstElementChild;
      cellule.innerHTML = note(t("det_chargement"));

      fetch("/api/commande?id=" + encodeURIComponent(id), {
        headers: { accept: "application/json" },
        credentials: "same-origin",
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.pret || !d.lignes) {
            cellule.innerHTML = note(messageServeur(d, t("det_echec")));
            return;
          }
          if (!d.lignes.length) {
            cellule.innerHTML = note(t("det_vide"));
            return;
          }
          cellule.innerHTML = detail(d.lignes) + boutonRecommander(d.lignes);
          det.setAttribute("data-charge", "1");
          var b = cellule.querySelector("[data-recommander]");
          if (b) {
            b.addEventListener("click", function () {
              recommander(d.lignes, cellule.querySelector(".det-suite"));
            });
          }
        })
        .catch(function () { cellule.innerHTML = note(t("det_echec")); });
    }

    function note(texte) {
      return '<p class="det-note">' + echappe(texte) + "</p>";
    }

    /* ---- commander à nouveau ---- */

    // Le panier vit dans le navigateur, sous la même clé que le catalogue.
    var CLE_PANIER = "nishman_selection_v1";

    function boutonRecommander(lignes) {
      var utiles = lignes.filter(function (l) { return l.ean; }).length;
      if (!utiles) return "";
      return '<div class="det-action">' +
        '<button type="button" class="bouton-plein bouton-court" data-recommander>' +
          echappe(t("det_recommander")) + "</button>" +
        '<p class="det-suite" role="status"></p>' +
      "</div>";
    }

    // On AJOUTE à la sélection en cours, on ne la remplace pas : écraser le
    // panier de quelqu'un qui a déjà composé sa commande serait brutal, et
    // rien ne part sans qu'il valide ensuite son devis.
    function recommander(lignes, zone) {
      var panier = {};
      try { panier = JSON.parse(localStorage.getItem(CLE_PANIER)) || {}; }
      catch (x) { panier = {}; }

      var ajoutes = 0, ignores = 0;
      for (var i = 0; i < lignes.length; i++) {
        var l = lignes[i];
        var qte = Math.round(Number(l.quantite) || 0);
        if (!l.ean || qte <= 0) { ignores++; continue; }
        // Une ligne à 0 € est un cadeau (carton P1, produits offerts de
        // janvier) : la remettre au panier la ferait payer. Le cadeau, lui,
        // revient tout seul si la nouvelle commande atteint son palier.
        if (Number(l.prix_unitaire) === 0) continue;
        var actuel = panier[l.ean] || { u: 0, b: 0 };
        if (typeof actuel === "number") actuel = { u: actuel, b: 0 };
        // Les quantités reviennent d'Odoo en pièces : on les remet à l'unité,
        // charge au client de repasser en cartons s'il le préfère.
        actuel.u = (actuel.u || 0) + qte;
        panier[l.ean] = actuel;
        ajoutes++;
      }

      if (!ajoutes) { suite(zone, t("det_recommander_rien"), "erreur"); return; }
      try { localStorage.setItem(CLE_PANIER, JSON.stringify(panier)); }
      catch (x) { suite(zone, t("det_recommander_echec"), "erreur"); return; }

      // Le français ne dit pas « 1 produits ajoutés » : on distingue.
      var texte = ajoutes === 1
        ? t("det_recommander_ok_un")
        : remplir(t("det_recommander_ok"), { n: ajoutes });
      if (ignores) {
        texte += " " + (ignores === 1
          ? t("det_recommander_ignores_un")
          : remplir(t("det_recommander_ignores"), { n: ignores }));
      }
      suite(zone, texte, "succes",
        ' <a href="/devis/">' + echappe(t("det_voir_panier")) + "</a>");
    }

    function suite(zone, texte, genre, apres) {
      if (!zone) return;
      zone.innerHTML = echappe(texte) + (apres || "");
      zone.className = "det-suite on " + genre;
    }

    // Deux décimales au plus, et pas de « 2,00 » là où « 2 » suffit.
    function nombre(n) {
      if (n == null || isNaN(n)) return "—";
      return String(Math.round(Number(n) * 100) / 100).replace(".", ",");
    }

    function detail(lignes) {
      var html = '<table class="table-det"><thead><tr>' +
        "<th>" + echappe(t("det_produit")) + "</th>" +
        '<th class="nombre">' + echappe(t("det_quantite")) + "</th>" +
        '<th class="nombre">' + echappe(t("det_pu")) + "</th>" +
        '<th class="nombre">' + echappe(t("det_remise")) + "</th>" +
        '<th class="nombre">' + echappe(t("det_total")) + "</th>" +
        "</tr></thead><tbody>";

      for (var i = 0; i < lignes.length; i++) {
        var l = lignes[i];
        html += "<tr><td>" + echappe(l.designation) + "</td>" +
          '<td class="nombre">' + nombre(l.quantite) + "</td>" +
          '<td class="nombre">' + euros(l.prix_unitaire) + "</td>" +
          '<td class="nombre">' + (l.remise ? nombre(l.remise) + " %" : "—") + "</td>" +
          '<td class="nombre">' + euros(l.total) + "</td></tr>";
      }
      return html + "</tbody></table>";
    }

    $("#b-deconnexion").addEventListener("click", function () {
      fetch("/api/deconnexion", { method: "POST", credentials: "same-origin" })
        .then(function () { location.href = "/"; })
        .catch(function () { location.href = "/"; });
    });
  }
})();
