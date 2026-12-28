/* ==========================================================================
   COMMANDER — le tunnel de commande.

   Règle unique de ce fichier : il n'additionne rien. Pas un prix, pas un
   port, pas une TVA. Chaque montant affiché vient de /api/panier, et le
   montant engagé vient de /api/commander. La page ne fait que montrer et
   transmettre.

   C'est volontairement moins « réactif » qu'un calcul local — chaque
   changement de mode coûte un aller-retour — mais c'est la seule façon
   d'avoir la certitude que ce que le client lit est ce qu'il paiera.
   ========================================================================== */

(function () {
  "use strict";

  const SEL_KEY = "nishman_selection_v1";
  const SEL_KEYS_FALLBACK = ["nishman-selection", "nishman_selection"];
  const LANG_KEY = "nishman-lang";
  const LANGS = ["fr", "en", "nl", "de", "tr"];

  const stocke = (() => { try { return localStorage.getItem(LANG_KEY); } catch (e) { return null; } })();
  const LANG = LANGS.includes(stocke) ? stocke : "fr";

  const DICOS = window.NISHMAN_CMD_LANGUES || {};
  const T = DICOS[LANG] || DICOS.fr || {};
  const FR = DICOS.fr || {};

  /** Un texte, avec repli sur le français puis sur la clé. */
  function t(cle) {
    if (T[cle] !== undefined) return T[cle];
    if (FR[cle] !== undefined) return FR[cle];
    return "";
  }

  function $(id) { return document.getElementById(id); }
  function montrer(id, oui) { const e = $(id); if (e) e.hidden = !oui; }

  function euros(v) {
    return Number(v).toFixed(2).replace(".", ",") + " €";
  }

  function echapper(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* --- Le panier, tel que le catalogue l'a laissé --------------------- */

  function lirePanier() {
    const cles = [SEL_KEY].concat(SEL_KEYS_FALLBACK);
    for (const k of cles) {
      try {
        const brut = localStorage.getItem(k);
        if (!brut) continue;
        const d = JSON.parse(brut);
        if (d && typeof d === "object" && Object.keys(d).length) return d;
      } catch (e) { /* clé illisible : on essaie la suivante */ }
    }
    return {};
  }

  function viderPanier() {
    [SEL_KEY].concat(SEL_KEYS_FALLBACK).forEach((k) => {
      try { localStorage.removeItem(k); } catch (e) {}
    });
    // Le parfum offert suit le panier : la prochaine commande le redemande.
    if (window.NishmanP1) window.NishmanP1.oublier();
    if (window.NishmanJanvier) window.NishmanJanvier.oublier();
  }

  /* --- Black Friday pro : le carton de 12 poudres P1 offert ------------ */

  /* Le parfum retenu, tel que le catalogue ou cette page l'ont noté. Le
     serveur le vérifie et décide seul si la ligne offerte existe. */
  function choixP1() {
    return window.NishmanP1 ? window.NishmanP1.choix() : "";
  }

  function P1() { return window.NishmanP1 ? window.NishmanP1.textes() : null; }

  /* --- Offre pro de janvier 2027 : jusqu'à trois lignes offertes -------- */

  function JV() { return window.NishmanJanvier || null; }

  /* Ce qui part au serveur dans « cadeau » : le parfum P1 (Black Friday,
     fermé depuis le 30/11) et les parfums choisis pour janvier, séparés par
     des virgules. Sans choix, le serveur prend lui-même le parfum par défaut. */
  function choixCadeaux() {
    return [choixP1(), JV() ? JV().choix() : ""].filter(Boolean).join(",");
  }

  /* --- État de la page ------------------------------------------------ */

  let panier = {};
  let dernier = null;       // le dernier calcul rendu par le serveur
  let promoAppliquee = "";
  let envoiEnCours = false;
  // Quand le paiement en ligne est disponible, le devis par virement passe
  // au second plan : il reste offert, mais ce n'est plus l'issue par défaut.
  let modeDevisSecondaire = false;

  function mode() {
    const choisi = document.querySelector('input[name="cmd-mode"]:checked');
    return choisi && choisi.value === "retrait" ? "retrait" : "livraison";
  }

  function memeAdresse() {
    const c = $("cmd-meme-adresse");
    return !c || c.checked;
  }

  function adresseSaisie() {
    return {
      nom: ($("liv-nom") || {}).value || "",
      adresse: ($("liv-adresse") || {}).value || "",
      code_postal: ($("liv-cp") || {}).value || "",
      ville: ($("liv-ville") || {}).value || "",
      pays: ($("liv-pays") || {}).value || "BE",
    };
  }

  /* --- Les textes statiques ------------------------------------------- */

  function appliquerLangue() {
    document.documentElement.lang = LANG;
    document.querySelectorAll("[data-t]").forEach((el) => {
      const v = t(el.getAttribute("data-t"));
      if (typeof v === "string" && v) el.textContent = v;
    });
    document.querySelectorAll("[data-t-html]").forEach((el) => {
      const cle = el.getAttribute("data-t-html");
      const v = t(cle + "_html") || t(cle);
      if (typeof v === "string" && v) el.innerHTML = v;
    });
  }

  /* --- Parler au serveur, et savoir quoi dire quand ça rate ------------ */

  /* Pourquoi ce détour plutôt qu'un fetch direct.
   *
   * Le 5 novembre 2026, une cliente a envoyé la photo de son écran :
   * « Connexion interrompue. Votre panier est conservé : réessayez. »
   * Ce message s'affichait dans deux situations opposées — sa connexion
   * avait lâché, ou notre serveur avait renvoyé autre chose que du JSON.
   * Le premier cas ne nous regarde pas, le second est entièrement le
   * nôtre, et rien ne permettait de les distinguer. Ni pour elle, ni
   * pour nous : le site ne gardait aucune trace de l'échec.
   *
   * Ces deux fonctions règlent les deux moitiés du problème : dire au
   * client ce qui s'est réellement passé, et nous le faire savoir. */

  function signaler(etape, cause, statut, detail) {
    try {
      fetch("/api/incident", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etape, cause, statut: statut || 0, detail: detail || "" }),
        // La page part souvent juste après (vers la banque, ou en
        // rechargement rageur) : keepalive laisse le signalement finir.
        keepalive: true,
      }).catch(function () { /* un incident perdu, jamais une page cassée */ });
    } catch (e) { /* idem */ }
  }

  /**
   * Envoie une demande et rend { d, cause }.
   *   d      les données, si le serveur a répondu du JSON
   *   cause  "reseau" ou "reponse-illisible" quand il n'y en a pas
   */
  /* Au-delà de ces durées, la requête est perdue et mieux vaut le dire.
   *
   * Cloudflare coupe la connexion de son côté aux alentours de la
   * centaine de secondes, et rend alors une page d'erreur en HTML. Le
   * client aura donc patienté une minute et demie devant un écran figé
   * pour recevoir un message trompeur. Autant trancher plus tôt, nous-
   * mêmes, avec un message juste.
   *
   * Le recalcul du panier ne fait que lire : on peut être expéditif. La
   * commande et le paiement écrivent dans Odoo, alors on leur laisse de
   * la marge — couper trop tôt une requête qui allait aboutir inviterait
   * le client à recommencer, et à commander deux fois. */
  const DELAIS = { panier: 20000, devis: 40000, paiement: 40000 };

  async function demander(url, corps, etape) {
    const stop = typeof AbortController === "function" ? new AbortController() : null;
    let coupe = false;
    const minuteur = stop ? setTimeout(function () {
      coupe = true;
      stop.abort();
    }, DELAIS[etape] || 40000) : null;

    let r;
    try {
      r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
        signal: stop ? stop.signal : undefined,
      });
    } catch (e) {
      if (minuteur) clearTimeout(minuteur);
      if (coupe) {
        signaler(etape, "delai", 0, "abandon après " + ((DELAIS[etape] || 40000) / 1000) + " s");
        return { d: null, cause: "delai" };
      }
      // La requête n'est jamais partie, ou jamais revenue.
      signaler(etape, "reseau", 0, (e && e.message) || "fetch");
      return { d: null, cause: "reseau" };
    }
    if (minuteur) clearTimeout(minuteur);

    let texte = "";
    try { texte = await r.text(); }
    catch (e) {
      signaler(etape, "reseau", r.status, "lecture interrompue");
      return { d: null, cause: "reseau" };
    }

    let d = null;
    try { d = JSON.parse(texte); } catch (e) { d = null; }

    if (!d || typeof d !== "object") {
      // Le serveur a répondu, mais pas du JSON : page d'erreur Cloudflare,
      // dépassement de délai, fonction plantée. C'est chez nous.
      /* Les 300 premiers caractères d'une page d'erreur Cloudflare sont
       * son en-tête HTML : on ne savait pas QUELLE erreur (1er décembre
       * 2026). On garde son titre, son code « Error 1xxx » et son Ray ID. */
      const titre = (texte.match(/<title>([^<]{0,160})/i) || [])[1] || "";
      const code = (texte.match(/Error\s*(?:code)?\s*:?\s*(\d{3,4})/i) || [])[1] || "";
      const ray = (texte.match(/Ray ID:?\s*(?:<[^>]+>\s*)*([0-9a-f]{12,20})/i) || [])[1] || "";
      const lisible = titre || code || ray
        ? ("page HTML · " + [titre.trim(), code && "Error " + code, ray && "Ray " + ray].filter(Boolean).join(" · "))
        : texte.slice(0, 300);
      signaler(etape, "reponse-illisible", r.status, lisible);
      return { d: null, cause: "reponse-illisible" };
    }

    /* UN REFUS LISIBLE SE NOTE AUSSI — le trou ouvert le 26 novembre 2026.
     *
     * Jusqu'au passage des échecs en 503, le corps d'une réponse d'erreur
     * était remplacé par la page de Cloudflare : illisible, donc noté
     * ci-dessus. Le motif est redevenu lisible le jour même — et c'est à
     * ce moment précis que le registre a cessé d'enregistrer quoi que ce
     * soit, puisque cette branche-là ne signalait rien.
     *
     * On aurait troqué un journal plein de pages d'erreur contre un
     * journal vide. Or le motif est justement ce qu'on cherchait depuis
     * six jours : c'est maintenant qu'il faut le garder.
     *
     * Seulement les 5xx : le serveur dit qu'il n'y arrive pas. Un panier
     * vide, des conditions non cochées, une rupture de stock ou une
     * session expirée sont des 4xx, et remplir le registre avec ça
     * noierait les vraies pannes. */
    if (r.status >= 500 && d.ok !== true) {
      signaler(etape, "serveur", r.status,
        "motif=" + String((d.motif || d.code || "?")).slice(0, 60)
        + " · " + String(d.message || d.erreur || "").slice(0, 160)
        + (d.detail ? " · " + String(d.detail).slice(0, 80) : ""));
    }

    return { d: d, cause: "" };
  }

  /** Le message à montrer quand demander() n'a rien rapporté. */
  function messageEchec(cause) {
    const err = t("erreurs") || {};
    if (cause === "reponse-illisible") return err.serveur || err.reseau;
    if (cause === "delai") return err.delai || err.serveur || err.reseau;
    return err.reseau;
  }

  /* --- Le calcul, demandé au serveur ---------------------------------- */

  async function recalculer() {
    const corps = {
      selection: panier,
      mode: mode(),
      promo: promoAppliquee,
      langue: LANG,
      cadeau: choixCadeaux(),
    };
    const auto = window.NishmanAuto && window.NishmanAuto.demande();
    if (auto) corps.automatique = auto;

    const rep = await demander("/api/panier", corps, "panier");
    const d = rep.d;
    if (!d) { afficherErreur(messageEchec(rep.cause)); return null; }

    if (d.ok !== true) {
      afficherErreur((t("erreurs") || {}).tarifs || "");
      return null;
    }

    dernier = d;
    return d;
  }

  /* --- L'affichage ---------------------------------------------------- */

  function rendreIdentite(d) {
    const c = d.compte || {};
    const morceaux = [
      c.societe || "",
      [c.prenom, c.nom].filter(Boolean).join(" "),
      c.email || "",
      [c.adresse, [c.code_postal, c.ville].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      c.tva || "",
    ].filter(Boolean);
    const el = $("cmd-ident");
    if (el) el.innerHTML = morceaux.map(echapper).join("<br />");

    const fact = $("cmd-adresse-facture");
    if (fact) {
      fact.innerHTML = [c.adresse, [c.code_postal, c.ville].filter(Boolean).join(" ")]
        .filter(Boolean).map(echapper).join("<br />");
    }
  }

  function rendreLignes(d) {
    const corps = $("cmd-lignes");
    if (!corps) return;
    corps.innerHTML = (d.lignes || []).map((l) => {
      const detail = l.cartons
        ? l.unites
          ? l.unites + " + " + l.cartons + " × " + l.par_carton
          : l.cartons + " × " + l.par_carton
        : String(l.unites);
      return "<tr>"
        + '<td>' + echapper(l.nom) + '<small class="cmd-detail">' + echapper(detail) + "</small></td>"
        + '<td class="num">' + l.pieces + "</td>"
        + '<td class="num">' + euros(l.prix_unitaire) + "</td>"
        + '<td class="num">' + euros(l.total) + "</td>"
        + "</tr>";
    }).join("") + ligneOffreP1(d) + lignesOffreJanvier(d);

    const n = (d.ignorees || []).length;
    const el = $("cmd-ecartees");
    if (el) {
      el.hidden = !n;
      if (n) el.textContent = t("ecartees")(n);
    }
  }

  function rendreTotaux(d) {
    const txt = (id, v) => { const e = $(id); if (e) e.textContent = v; };

    txt("tot-sous", euros(d.sous_total));

    montrer("row-remise", d.remise > 0);
    if (d.remise > 0) {
      txt("lab-remise", d.automatique && d.automatique.appliquee && window.NishmanAuto
        ? window.NishmanAuto.libelleRemise() + " (−5 %)"
        : t("tot_remise") + (d.promo ? " (" + d.promo + ")" : ""));
      txt("tot-remise", "− " + euros(d.remise));
    }

    txt("tot-port", d.retrait ? euros(0) : (d.port > 0 ? euros(d.port) : t("port_offert")));
    txt("lab-port", d.retrait ? t("recep_retrait") : t("tot_port"));

    txt("lab-tva", t("tva_label") + (d.taux_tva ? " " + Math.round(d.taux_tva * 100) + " %" : ""));
    txt("tot-tva", euros(d.tva));
    txt("tot-total", euros(d.total));

    // Ce qui manque pour le franco de port : une information, pas un blocage.
    const manque = $("cmd-port-manque");
    if (manque) {
      const afficher = !d.retrait && d.port > 0 && d.port_manque > 0;
      manque.hidden = !afficher;
      if (afficher) {
        manque.textContent = t("port_manque")(
          Number(d.port_manque).toFixed(2).replace(".", ","), d.port_seuil);
      }
    }

    const regle = $("cmd-port-regle");
    if (regle && d.port_seuil) {
      const forfait = d.port > 0 ? d.port : (d.pays === "BE" ? 10 : 15);
      regle.textContent = t("port_regle")(d.port_seuil, forfait);
    }

    const reg = $("cmd-regime");
    if (reg) {
      if (d.regime === "intracom") { reg.hidden = false; reg.textContent = t("regime_intracom"); }
      else if (d.regime === "intracom_sans_tva") { reg.hidden = false; reg.textContent = t("regime_sans_tva"); }
      else reg.hidden = true;
    }
  }

  /* La ligne offerte, telle que le SERVEUR l'a validée : elle n'apparaît
     que s'il l'a renvoyée, jamais sur la seule foi du choix local. */
  function ligneOffreP1(d) {
    const o = d && d.offre_p1;
    const x = P1();
    if (!o || !o.ligne || !x) return "";
    const l = o.ligne;
    return '<tr class="bfp-ligne">'
      + '<td><span class="bfp-ligne-nom"><img src="' + window.NishmanP1.image(l.ean) + '" alt="" />'
      + "<span>" + echapper(l.nom) + '<br /><span class="bfp-ligne-tag">' + echapper(x.cmdLigne) + "</span></span></span></td>"
      + '<td class="num">' + l.pieces + "</td>"
      + '<td class="num">' + euros(0) + "</td>"
      + '<td class="num bfp-offert">' + echapper(x.cmdOffert) + "</td>"
      + "</tr>";
  }

  /* Le bloc du carton offert : faire choisir le parfum quand le seuil est
     atteint, dire ce qu'il manque sinon. Rien quand l'offre est fermée. */
  function rendreOffreP1(d) {
    const zone = $("cmd-p1");
    if (!zone) return;
    const o = d && d.offre_p1;
    const x = P1();
    if (!o || !o.ouverte || !x) { zone.hidden = true; zone.innerHTML = ""; return; }

    zone.hidden = false;
    zone.classList.remove("est-en-defaut");
    if (!o.atteinte) {
      zone.innerHTML = '<p class="bfp-cmd-manque">'
        + echapper(x.cmdManque(Number(o.manque).toFixed(2).replace(".", ",") + " €"))
        + ' <a href="/produits/">' + echapper(x.cmdCompleter) + "</a></p>";
      return;
    }

    const choisi = o.choix || "";
    zone.innerHTML =
      '<p class="bfp-cmd-titre">' + echapper(x.cmdTitre).replace(/^Black Friday (pro|Pro)/, "Black Friday <span>$1</span>") + "</p>"
      + '<p class="bfp-cmd-sous">' + echapper(x.cmdChoix) + "</p>"
      + '<div class="bfp-parfums" role="radiogroup" aria-label="' + echapper(x.cmdChoix) + '">'
      + (o.parfums || []).map((p) => {
          const vu = window.NishmanP1.poudre(p.ean) || {};
          return '<button type="button" role="radio" aria-checked="' + (p.ean === choisi) + '"'
            + ' class="bfp-parfum' + (p.ean === choisi ? " est-choisi" : "") + '" data-ean="' + echapper(p.ean) + '"'
            + ' style="--teinte:' + (vu.teinte || "#ED9B24") + '">'
            + '<img class="bfp-parfum-img" src="' + window.NishmanP1.image(p.ean) + '" alt="" />'
            + '<span class="bfp-parfum-nom">' + echapper(p.parfum) + "</span></button>";
        }).join("")
      + "</div>"
      + '<p class="bfp-cmd-erreur" id="cmd-p1-erreur" hidden></p>';

    zone.querySelectorAll(".bfp-parfum").forEach((b) => {
      b.addEventListener("click", async () => {
        if (envoiEnCours) return;
        window.NishmanP1.retenir(b.getAttribute("data-ean"));
        const r = await recalculer();
        if (r) rendre(r);
      });
    });
  }

  /* Les lignes offertes de janvier, telles que le SERVEUR les a validées. */
  function lignesOffreJanvier(d) {
    const o = d && d.offre_janvier;
    const j = JV();
    if (!o || !o.lignes || !o.lignes.length || !j) return "";
    const x = j.textes();
    return o.lignes.map((l) => '<tr class="janv-ligne">'
      + '<td><span class="janv-ligne-nom"><img src="' + j.image(l.ean) + '" alt="" />'
      + "<span>" + echapper(l.nom) + '<br /><span class="janv-ligne-tag">' + echapper(x.ligne) + "</span></span></span></td>"
      + '<td class="num">' + l.pieces + "</td>"
      + '<td class="num">' + euros(0) + "</td>"
      + '<td class="num janv-offert">' + echapper(x.offert) + "</td>"
      + "</tr>").join("");
  }

  /* Le bloc de janvier : la jauge des trois paliers, ce qui manque, et le
     choix du parfum de chaque cadeau gagné (déjà ajouté par défaut). */
  function rendreOffreJanvier(d, erreur) {
    const zone = $("cmd-janvier");
    if (!zone) return;
    const o = d && d.offre_janvier;
    const j = JV();
    if (!o || !o.ouverte || !j) { zone.hidden = true; zone.innerHTML = ""; return; }
    const x = j.textes();
    const montant = Number(o.montant || 0);
    const max = 700;
    const jauge = '<span class="janv-jauge" aria-hidden="true"><span class="janv-jauge-plein" style="width:'
      + Math.max(3, Math.min(100, Math.round((montant / max) * 100))) + '%"></span>'
      + (o.paliers || []).map((p) => '<span class="janv-cran' + (p.atteint ? " est-atteint" : "") + '" style="left:'
        + Math.round((p.seuil / max) * 100) + '%"><span>' + p.seuil + "</span></span>").join("") + "</span>";
    const manque = o.prochain
      ? '<p class="janv-cmd-manque">' + echapper(x.manque(euros(o.prochain.manque), o.prochain.pieces, x.produit[(o.paliers.find((p) => p.seuil === o.prochain.seuil) || {}).cle] || o.prochain.produit))
        + ' <a href="/produits/">' + echapper(x.completer) + "</a></p>"
      : '<p class="janv-cmd-manque">' + echapper(x.tout) + "</p>";
    const blocs = (o.paliers || []).filter((p) => p.atteint).map((p) => '<div class="janv-cmd-palier">'
      + "<p>" + echapper(x.choisir(x.produit[p.cle] || p.produit)) + "</p>"
      + '<div class="janv-parfums" role="radiogroup">'
      + (p.parfums || []).map((f) => '<button type="button" role="radio" aria-checked="' + (f.ean === p.choix) + '"'
        + ' class="janv-parfum' + (f.ean === p.choix ? " est-choisi" : "") + '" data-cle="' + echapper(p.cle) + '" data-ean="' + echapper(f.ean) + '">'
        + '<img src="' + j.image(f.ean) + '" alt="" loading="lazy" /><span>' + echapper(f.parfum) + "</span></button>").join("")
      + "</div></div>").join("");
    zone.hidden = false;
    zone.classList.toggle("est-en-defaut", !!erreur);
    zone.innerHTML = '<p class="janv-cmd-titre">' + echapper(x.titre) + "</p>" + jauge + manque + blocs
      + (erreur ? '<p class="janv-cmd-erreur">' + echapper(erreur) + "</p>" : "");
    zone.querySelectorAll(".janv-parfum").forEach((b) => {
      b.addEventListener("click", async () => {
        if (envoiEnCours) return;
        j.retenir(b.getAttribute("data-cle"), b.getAttribute("data-ean"));
        const r = await recalculer();
        if (r) rendre(r);
      });
    });
  }

  /* Un parfum offert manque en stock : on le dit dans le bloc de janvier. */
  function janvierEnDefaut() {
    const j = JV();
    if (!j || !dernier || !dernier.offre_janvier || !dernier.offre_janvier.ouverte) return false;
    rendreOffreJanvier(dernier, j.textes().stock);
    const zone = $("cmd-janvier");
    if (zone) zone.scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
  }

  /** Avant d'envoyer : le seuil est atteint mais aucun parfum n'est choisi. */
  function p1AChoisir(message) {
    const o = dernier && dernier.offre_p1;
    if (!message && !(o && o.ouverte && o.a_choisir)) return false;
    const zone = $("cmd-p1");
    const x = P1();
    if (zone) {
      zone.classList.add("est-en-defaut");
      const e = $("cmd-p1-erreur");
      if (e && x) { e.textContent = message || x.cmdErreurChoix; e.hidden = false; }
      zone.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    return true;
  }

  function rendre(d) {
    rendreIdentite(d);
    rendreLignes(d);
    rendreOffreP1(d);
    rendreOffreJanvier(d);
    rendreTotaux(d);
    montrer("cmd-livraison-zone", !d.retrait);
    if (window.NishmanAuto) {
      window.NishmanAuto.rendre(d, async () => { const r = await recalculer(); if (r) rendre(r); });
    }
  }

  function afficherErreur(message) {
    const el = $("cmd-erreur");
    if (!el) return;
    if (!message) { el.hidden = true; return; }
    el.textContent = message;
    el.hidden = false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* --- L'envoi -------------------------------------------------------- */

  /** Ce que les deux issues — devis et paiement — envoient au serveur. */
  function etiquetteDeCampagne() {
  /* L'étiquette de campagne de la visite, telle que mesure.js l'a retenue.
     Elle voyage avec la commande pour que le tableau de bord puisse dire
     non seulement combien de visites une campagne a amenées, mais combien
     d'euros elle a rapportés. Absente, c'est null et rien ne change. */
    try { return sessionStorage.getItem("nishman-c") || null; } catch (e) { return null; }
  }

  function corpsCommande() {
    const enLivraison = mode() === "livraison";
    const corps = {
      selection: panier,
      mode: mode(),
      promo: promoAppliquee,
      langue: LANG,
      cgv: true,
      cadeau: choixCadeaux(),
    };
    const auto = window.NishmanAuto && window.NishmanAuto.demande();
    if (auto) corps.automatique = auto;
    if (enLivraison) {
      if (memeAdresse()) corps.livraison_identique = true;
      else corps.livraison = adresseSaisie();
    }
    const venu = origineDeLaVisite();
    if (venu) corps.origine = venu;
    const etiquette = etiquetteDeCampagne();
    if (etiquette) corps.campagne = etiquette;
    return corps;
  }

  /* D'où vient ce client. Retenu à son arrivée sur le site par mesure.js,
     relu ici pour être écrit sur la commande dans Odoo — c'est ce qui
     permettra de dire ce qu'une campagne a rapporté en euros, et pas
     seulement en clics. La page de commande ne charge pas toujours
     mesure.js, d'où la lecture directe du stockage en secours. */
  function origineDeLaVisite() {
    try {
      if (typeof window.nishmanOrigine === "function") {
        const o = window.nishmanOrigine();
        if (o) return o;
      }
      const brut = sessionStorage.getItem("nishman-origine");
      return brut ? JSON.parse(brut) : null;
    } catch (e) {
      return null;
    }
  }

  /** Les deux boutons se tiennent par la main : l'un travaille, l'autre attend. */
  function verrouiller(oui, lequel, libelle) {
    envoiEnCours = oui;
    [["cmd-envoyer", "valid_cta"], ["cmd-payer", "pay_cta"]].forEach(([id, cle]) => {
      const b = $(id);
      if (!b) return;
      b.disabled = oui;
      if (id === lequel) b.textContent = oui ? libelle : t(cle);
      else if (!oui) b.textContent = modeDevisSecondaire && id === "cmd-envoyer"
        ? t("valid_cta_alt") : t(cle);
    });
  }

  /**
   * Payer maintenant.
   *
   * Le panier n'est PAS vidé ici. Le client part chez sa banque et peut
   * renoncer : s'il revient les mains vides, il doit retrouver sa sélection
   * plutôt qu'un panier effacé par une commande qu'il n'a pas passée. C'est
   * la page de retour qui le videra, et seulement sur un paiement reçu.
   */
  async function payer() {
    if (envoiEnCours) return;
    afficherErreur("");

    const err = t("erreurs") || {};
    if (p1AChoisir()) return;
    if (!$("cmd-cgv") || !$("cmd-cgv").checked) { afficherErreur(err.cgv); return; }

    verrouiller(true, "cmd-payer", t("pay_envoi"));

    const rep = await demander("/api/payer", corpsCommande(), "paiement");
    const d = rep.d;

    if (!d) { verrouiller(false); afficherErreur(messageEchec(rep.cause)); return; }

    if (d.ok !== true || !d.paiement_url) {
      verrouiller(false);
      const code = d.code || d.motif || "";
      if (code === "cadeau_stock" && janvierEnDefaut()) return;
      if (code === "cadeau_stock" && P1()) { p1AChoisir(P1().cmdStock); return; }
      afficherErreur(err[code] || d.message || d.erreur || err.refus);
      if (code === "session") renvoyerVersConnexion();
      return;
    }

    // Le bouton reste verrouillé : on quitte la page. Le déverrouiller
    // laisserait un instant où un second clic créerait un second paiement.
    window.location.href = d.paiement_url;
  }

  function renvoyerVersConnexion(retour) {
    const cible = retour || "/commander/";
    const lien = $("cmd-vers-connexion");
    if (lien) lien.href = "/pro/connexion/?retour=" + encodeURIComponent(cible);
    const inscr = $("cmd-vers-inscription");
    if (inscr) inscr.href = "/pro/connexion/?mode=inscription&retour=" + encodeURIComponent(cible);
    montrer("cmd-tunnel", false);
    montrer("cmd-retour", false);
    montrer("cmd-connexion", true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function envoyer() {
    if (envoiEnCours) return;
    afficherErreur("");

    const err = t("erreurs") || {};

    if (p1AChoisir()) return;
    if (!$("cmd-cgv") || !$("cmd-cgv").checked) { afficherErreur(err.cgv); return; }

    const corps = corpsCommande();

    verrouiller(true, "cmd-envoyer", t("valid_envoi"));

    const rep = await demander("/api/commander", corps, "devis");
    const d = rep.d;

    verrouiller(false);

    if (!d) { afficherErreur(messageEchec(rep.cause)); return; }

    if (d.ok !== true) {
      // Un code connu donne un message traduit ; sinon on reprend celui du
      // serveur, qui est déjà en français et lisible.
      const code = d.code || d.motif || "";
      if (code === "cadeau_stock" && janvierEnDefaut()) return;
      if (code === "cadeau_stock" && P1()) { p1AChoisir(P1().cmdStock); return; }
      afficherErreur(err[code] || d.message || d.erreur || err.refus);
      // Session perdue en route : le panier reste, on renvoie se connecter.
      if (code === "session") renvoyerVersConnexion();
      return;
    }

    // Enregistrée : le panier n'a plus de raison d'être.
    viderPanier();
    if (window.NishmanAvis && d.ref) window.NishmanAvis.proposer(d.ref);
    const texte = $("cmd-fini-texte");
    const offert = d.offre_p1 && d.offre_p1.ligne && P1()
      ? " " + P1().cmdFini(d.offre_p1.ligne.parfum) : "";
    if (texte) texte.textContent = t("fini_texte")(d.ref, d.email || "") + offert;
    montrer("cmd-fini-partiel", !!d.partiel);
    if (d.partiel) {
      const p = $("cmd-fini-partiel");
      if (p) p.textContent = t("fini_partiel");
    }
    montrer("cmd-tunnel", false);
    montrer("cmd-fini", true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* --- Le retour de chez la banque ------------------------------------ */

  /* Le rythme des relances, en millisecondes. Serré au début — la chaîne
     aboutit souvent en deux ou trois secondes — puis de plus en plus
     espacé : au-delà d'une minute, ce n'est plus une question d'attente,
     c'est qu'il se passe autre chose, et insister n'y changera rien.

     Chaque appel n'est pas qu'une lecture : le serveur y reprend la suite
     si elle s'est arrêtée. Regarder où en est sa commande la fait donc
     avancer, ce qui est exactement ce qu'on veut d'une page de retour. */
  const RELANCES = [1200, 1800, 2500, 3000, 4000, 5000, 6000, 8000, 10000];

  function dormir(ms) { return new Promise((r) => setTimeout(r, ms)); }

  function peindreRetour({ icone, classe, titre, texte, detail, reprendre, actions }) {
    const ic = $("cmd-retour-icone");
    if (ic) {
      ic.innerHTML = icone;
      ic.className = "done-check cmd-retour-icone" + (classe ? " " + classe : "");
    }
    const ti = $("cmd-retour-titre");
    if (ti) ti.textContent = titre || "";
    const tx = $("cmd-retour-texte");
    if (tx) tx.textContent = texte || "";

    const de = $("cmd-retour-detail");
    if (de) { de.textContent = detail || ""; de.hidden = !detail; }

    montrer("cmd-retour-reprendre", !!reprendre);
    montrer("cmd-retour-actions", !!actions);
    montrer("cmd-retour", true);
  }

  /**
   * Suit un paiement jusqu'à ce qu'on sache quoi en dire.
   *
   * Règle de conduite : on n'annonce JAMAIS un encaissement que le serveur
   * n'a pas confirmé. La page de redirection de Mollie n'est pas une preuve
   * de paiement — le client peut y arriver après avoir renoncé — et le
   * navigateur n'a aucun moyen de savoir. Tant que le serveur dit « en
   * attente », la page dit « en attente ».
   *
   * Et dans ce cas-là, elle ne propose pas de recommencer. Un paiement en
   * cours d'acheminement qu'on repaie, c'est un client débité deux fois pour
   * une seule commande : le pire résultat possible. On préfère un client qui
   * attend un instant à un client remboursé la semaine suivante.
   */
  async function suivreRetour(ref) {
    montrer("cmd-attente", false);

    peindreRetour({
      icone: "&#8230;", classe: "attente",
      titre: t("ret_attente_titre"),
      texte: t("ret_attente_texte"),
    });

    for (let essai = 0; essai <= RELANCES.length; essai++) {
      if (essai > 0) await dormir(RELANCES[essai - 1]);

      let d = null, statutHttp = 0;
      try {
        const r = await fetch("/api/paiement?ref=" + encodeURIComponent(ref)
                              + "&t=" + Date.now(), { cache: "no-store" });
        statutHttp = r.status;
        d = await r.json();
      } catch (e) { d = null; }

      // Session expirée pendant le détour par la banque. Le paiement, lui,
      // a peut-être abouti : on ne touche pas au panier et on fait
      // reconnecter en gardant la référence, pour reprendre ce suivi-ci.
      if (statutHttp === 401) {
        renvoyerVersConnexion("/commander/?retour=" + encodeURIComponent(ref));
        return;
      }

      if (statutHttp === 404) {
        peindreRetour({
          icone: "!", classe: "souci",
          titre: t("ret_inconnu_titre"),
          texte: t("ret_inconnu_texte"),
          actions: true,
        });
        return;
      }

      if (!d || d.ok !== true) continue;   // panne passagère : on relance

      // Payé et traité : c'est fini, et on peut le dire sans réserve.
      if (d.traite === true) {
        viderPanier();
        if (window.NishmanAvis) window.NishmanAvis.proposer(ref);
        peindreRetour({
          icone: "&#10003;",
          titre: t("ret_ok_titre"),
          texte: t("ret_ok_texte")(d.devis || d.ref, d.facture || ""),
          detail: t("ret_ok_expedition"),
          actions: true,
        });
        return;
      }

      // Perdu : annulé, expiré ou refusé. Le panier est intact, le devis a
      // été retiré côté Odoo, et la commande peut être reprise telle quelle.
      if (d.perdu === true) {
        peindreRetour({
          icone: "!", classe: "souci",
          titre: t("ret_perdu_titre"),
          texte: t("ret_perdu_texte"),
          reprendre: Object.keys(panier).length > 0,
          actions: true,
        });
        return;
      }

      // Payé, la suite n'est pas terminée. On vide le panier — l'argent est
      // encaissé, la commande existe — et on continue à suivre.
      if (d.statut === "paye") {
        viderPanier();
        if (window.NishmanAvis) window.NishmanAvis.proposer(ref);
        peindreRetour({
          icone: "&#10003;",
          titre: t("ret_ok_titre"),
          texte: t("ret_encours_texte"),
        });
      }
    }

    // Les relances sont épuisées. Deux issues, et aucune n'est un échec.
    let dernierEtat = null;
    try {
      const r = await fetch("/api/paiement?ref=" + encodeURIComponent(ref)
                            + "&t=" + Date.now(), { cache: "no-store" });
      dernierEtat = await r.json();
    } catch (e) { /* on tranchera sans */ }

    if (dernierEtat && dernierEtat.statut === "paye") {
      viderPanier();
      if (window.NishmanAvis) window.NishmanAvis.proposer(ref);
      peindreRetour({
        icone: "&#10003;",
        titre: t("ret_ok_titre"),
        texte: t("ret_lent_texte"),
        actions: true,
      });
    } else {
      peindreRetour({
        icone: "&#8230;", classe: "attente",
        titre: t("ret_incertain_titre"),
        texte: t("ret_incertain_texte"),
        actions: true,
      });
    }
  }

  /* --- Le code promo -------------------------------------------------- */

  async function appliquerPromo() {
    const saisi = (($("cmd-promo") || {}).value || "").trim();
    promoAppliquee = saisi;
    const d = await recalculer();
    if (!d) return;
    rendre(d);

    const msg = $("cmd-promo-msg");
    if (!msg) return;
    if (!saisi) { msg.hidden = true; return; }
    msg.hidden = false;
    // Trois réponses possibles, et l'une d'elles n'est pas un refus du
    // code : le compte a déjà commandé, et le code est réservé à la
    // première. Le dire évite au client de croire que son code est mauvais
    // — et lui évite d'écrire au service commercial pour le demander.
    //
    // Le motif est lu plutôt que supposé : c'est aujourd'hui le seul, mais
    // un deuxième code viendra peut-être avec ses conditions.
    if (d.promo) msg.textContent = t("promo_ok")(d.promo);
    else if (d.promo_refusee) {
      // Deux motifs depuis le 27/11/2026 : « deja_client » hors opération,
      // « deja_servi » pendant décembre, où la remise est ouverte à tous
      // mais une seule fois chacun. Un motif inconnu retombe sur l'ancien
      // message plutôt que sur rien.
      const cle = d.promo_motif === "deja_servi"
        ? "promo_deja_servi" : "promo_deja_client";
      msg.textContent = t(cle)(d.promo_refusee);
    } else msg.textContent = t("promo_non");
  }

  /* --- Mise en route -------------------------------------------------- */

  function brancher() {
    document.querySelectorAll('input[name="cmd-mode"]').forEach((r) => {
      r.addEventListener("change", async () => {
        const d = await recalculer();
        if (d) rendre(d);
      });
    });

    const meme = $("cmd-meme-adresse");
    if (meme) {
      meme.addEventListener("change", () => {
        montrer("cmd-autre-adresse", !meme.checked);
      });
    }

    const bp = $("cmd-promo-btn");
    if (bp) bp.addEventListener("click", appliquerPromo);

    const champPromo = $("cmd-promo");
    if (champPromo) {
      champPromo.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); appliquerPromo(); }
      });
    }

    const envoi = $("cmd-envoyer");
    if (envoi) envoi.addEventListener("click", envoyer);

    const pay = $("cmd-payer");
    if (pay) pay.addEventListener("click", payer);
  }

  /**
   * Met en place les deux issues selon ce que le serveur dit savoir faire.
   *
   * Le bouton de paiement n'existe que si /api/panier annonce la chaîne en
   * service. Une page qui propose de payer et échoue au clic est pire
   * qu'une page qui ne le propose pas : le client a déjà décidé d'acheter
   * quand il découvre la panne.
   */
  function installerPaiement(d) {
    modeDevisSecondaire = d && d.paiement_en_ligne === true;
    montrer("cmd-pay", modeDevisSecondaire);
    if (!modeDevisSecondaire) return;

    // Le devis cesse d'être un bouton : il devient un lien discret, sous
    // la note. Deux pastilles de même taille séparées par un « OU »
    // donnaient à croire qu'il fallait choisir entre deux manières
    // d'acheter, alors que l'une est le chemin normal et l'autre une
    // facilité pour les salons qui paient par virement.
    const ou = document.querySelector(".cmd-pay-ou");
    if (ou) ou.hidden = true;

    const devis = $("cmd-envoyer");
    if (devis) {
      devis.className = "cmd-devis-lien";
      devis.textContent = t("valid_cta_alt");
    }
    const note = $("cmd-valid-note");
    if (note) note.textContent = t("valid_note_alt");
  }

  async function demarrer() {
    appliquerLangue();
    panier = lirePanier();

    // Retour de chez la banque. Ce cas passe avant tout le reste : le
    // panier n'y est pas le sujet, et le tunnel n'a rien à faire là.
    const refRetour = String(new URLSearchParams(window.location.search).get("retour") || "").trim();
    if (refRetour) {
      montrer("cmd-attente", false);
      await suivreRetour(refRetour);
      const reprendre = $("cmd-retour-reprendre");
      if (reprendre) {
        reprendre.addEventListener("click", () => { window.location.href = "/commander/"; });
      }
      return;
    }

    if (!Object.keys(panier).length) {
      montrer("cmd-attente", false);
      montrer("cmd-vide", true);
      return;
    }

    const d = await recalculer();
    montrer("cmd-attente", false);

    if (!d) { montrer("cmd-vide", true); return; }

    // Pas de session : on garde le panier et on envoie se connecter, avec le
    // retour vers cette page pour ne pas perdre le fil.
    if (!d.connecte) {
      const lien = $("cmd-vers-connexion");
      if (lien) lien.href = "/pro/connexion/?retour=" + encodeURIComponent("/commander/");
      const inscr = $("cmd-vers-inscription");
      if (inscr) inscr.href = "/pro/connexion/?mode=inscription&retour=" + encodeURIComponent("/commander/");
      montrer("cmd-connexion", true);
      return;
    }

    if (!d.lignes || !d.lignes.length) { montrer("cmd-vide", true); return; }

    rendre(d);
    installerPaiement(d);
    montrer("cmd-tunnel", true);
    brancher();

    /* DÉCEMBRE : LA REMISE ANNONCÉE S'APPLIQUE SANS QU'ON AIT À LA TAPER.
       La publicité et la page grossiste promettent « −15 % sur votre
       commande » sans parler de code ; le code n'était donné que dans le
       mailing. Du 1er au 3/12, une seule commande pro sur onze l'a tapé —
       dont une commande de 4 088 € venue de la publicité Google (relevé le
       3/12). On met donc DECEMBRE15 dans le champ et on l'applique, pendant
       l'opération seulement (mêmes bornes que tauxPremiere côté serveur).
       Le serveur reste seul juge : un salon déjà servi en décembre lit
       pourquoi la remise ne s'applique pas, et rien n'est faussé. */
    const champ = $("cmd-promo");
    const t0 = Date.now();
    const enDecembre = t0 >= Date.UTC(2026, 10, 30, 23, 0, 0) && t0 < Date.UTC(2026, 11, 31, 23, 0, 0);
    if (enDecembre && champ && !champ.value && !(d.promo)) {
      champ.value = "DECEMBRE15";
      await appliquerPromo();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", demarrer);
  } else {
    demarrer();
  }
})();
