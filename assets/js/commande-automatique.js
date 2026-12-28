/* ==========================================================================
   COMMANDE AUTOMATIQUE — la case, sur la page de commande.

   « Recevoir cette commande automatiquement chaque mois », le jour choisi,
   5 % de remise au franco. Le serveur décide de tout (/api/panier dit si
   c'est ouvert, éligible, déjà en place ; /api/payer le revérifie) : cette
   page ne fait que montrer et transmettre le jour.

   Utilisé par commander.js : NishmanAuto.demande() pour le corps des
   requêtes, NishmanAuto.rendre(d, recalculerEtRendre) après chaque calcul.
   ========================================================================== */
(function () {
  "use strict";
  var LANGS = ["fr", "en", "nl", "de", "tr"];
  var stocke = null;
  try { stocke = localStorage.getItem("nishman-lang"); } catch (e) {}
  var LANG = LANGS.indexOf(stocke) >= 0 ? stocke : "fr";

  var TEXTES = {
    fr: { titre: "Recevoir cette commande automatiquement chaque mois", remise: "5 % de remise",
      jour: "Le", jourSuite: "de chaque mois",
      note: "Sans engagement : modifiable ou arrêtable à tout moment depuis votre espace. Vous êtes prévenu 3 jours avant chaque commande ; le paiement se fait le jour même, sur le moyen utilisé aujourd'hui.",
      manque: "Il manque {m} € HT pour la commande automatique (minimum {s} € HT).",
      existe: "Vous avez déjà une commande automatique.", gerer: "La gérer dans mon espace",
      remiseLib: "Remise commande automatique", payerSeul: "La commande automatique se règle en ligne : le devis par virement n'est pas disponible avec elle." },
    en: { titre: "Receive this order automatically every month", remise: "5% off",
      jour: "On the", jourSuite: "of each month",
      note: "No commitment: change or stop it anytime from your account. You're notified 3 days before each order; payment is taken that day, with the method you use today.",
      manque: "{m} € excl. VAT missing for the automatic order (minimum {s} € excl. VAT).",
      existe: "You already have an automatic order.", gerer: "Manage it in my account",
      remiseLib: "Automatic order discount", payerSeul: "The automatic order is paid online: the bank-transfer quote isn't available with it." },
    nl: { titre: "Deze bestelling elke maand automatisch ontvangen", remise: "5% korting",
      jour: "Op de", jourSuite: "van elke maand",
      note: "Zonder verplichting: altijd aan te passen of te stoppen vanuit uw account. U krijgt 3 dagen vóór elke bestelling bericht; de betaling gebeurt die dag, met het betaalmiddel van vandaag.",
      manque: "Er ontbreekt {m} € excl. btw voor de automatische bestelling (minimum {s} € excl. btw).",
      existe: "U hebt al een automatische bestelling.", gerer: "Beheren in mijn account",
      remiseLib: "Korting automatische bestelling", payerSeul: "De automatische bestelling wordt online betaald: de offerte per overschrijving is er niet mee beschikbaar." },
    de: { titre: "Diese Bestellung jeden Monat automatisch erhalten", remise: "5 % Rabatt",
      jour: "Am", jourSuite: "jedes Monats",
      note: "Ohne Bindung: jederzeit in Ihrem Konto änderbar oder kündbar. Sie werden 3 Tage vor jeder Bestellung benachrichtigt; die Zahlung erfolgt am selben Tag mit dem heute genutzten Zahlungsmittel.",
      manque: "Es fehlen {m} € netto für die automatische Bestellung (mindestens {s} € netto).",
      existe: "Sie haben bereits eine automatische Bestellung.", gerer: "In meinem Konto verwalten",
      remiseLib: "Rabatt automatische Bestellung", payerSeul: "Die automatische Bestellung wird online bezahlt: das Angebot per Überweisung ist damit nicht verfügbar." },
    tr: { titre: "Bu siparişi her ay otomatik olarak al", remise: "%5 indirim",
      jour: "Her ayın", jourSuite: ". günü",
      note: "Taahhüt yok: hesabınızdan istediğiniz zaman değiştirebilir veya durdurabilirsiniz. Her siparişten 3 gün önce haber verilir; ödeme aynı gün, bugün kullandığınız yöntemle alınır.",
      manque: "Otomatik sipariş için KDV hariç {m} € eksik (en az {s} € KDV hariç).",
      existe: "Zaten bir otomatik siparişiniz var.", gerer: "Hesabımda yönet",
      remiseLib: "Otomatik sipariş indirimi", payerSeul: "Otomatik sipariş çevrimiçi ödenir: havale ile teklif bununla kullanılamaz." },
  };
  var T = TEXTES[LANG] || TEXTES.fr;

  var coche = false;
  var jour = Math.min(28, new Date().getDate());

  function nombre(n) { return Number(n || 0).toFixed(2).replace(".", ","); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function demande() { return coche ? { jour: jour } : null; }

  /* Le devis par virement ne crée pas d'abonnement : case cochée, il
     disparaît, et une phrase dit pourquoi. */
  function devisVisible(oui) {
    var b = document.getElementById("cmd-envoyer");
    if (b) b.hidden = !oui;
    var n = document.getElementById("cmd-valid-note");
    if (n) n.hidden = !oui;
  }

  function promoLibre() {
    var champ = document.getElementById("cmd-promo"); if (champ) champ.disabled = false;
    var btn = document.getElementById("cmd-promo-btn"); if (btn) btn.disabled = false;
  }

  function rendre(d, relancer) {
    var zone = document.getElementById("cmd-auto");
    if (!zone) return;
    var a = d && d.automatique;
    var visible = !!(a && a.ouverte && (d.paiement_en_ligne === true || /\.pages\.dev$/.test(location.hostname)));
    zone.hidden = !visible;
    if (!visible) { coche = false; devisVisible(true); promoLibre(); return; }

    if (a.existe) {
      coche = false; devisVisible(true); promoLibre();
      zone.innerHTML = '<p class="auto-existe">' + esc(T.existe) + ' <a href="/pro/compte/#automatique">' + esc(T.gerer) + "</a></p>";
      return;
    }
    if (!a.eligible) coche = false;

    var options = "";
    for (var i = 1; i <= 28; i++) options += '<option value="' + i + '"' + (i === jour ? " selected" : "") + ">" + i + "</option>";

    zone.innerHTML =
      '<label class="auto-case' + (a.eligible ? "" : " auto-off") + '">' +
        '<input type="checkbox" id="auto-coche"' + (coche ? " checked" : "") + (a.eligible ? "" : " disabled") + " />" +
        '<span><strong>' + esc(T.titre) + '</strong> <span class="auto-badge">' + esc(T.remise) + "</span></span>" +
      "</label>" +
      (a.eligible
        ? '<p class="auto-jour"' + (coche ? "" : " hidden") + '>' + esc(T.jour) +
            ' <select id="auto-jour" aria-label="' + esc(T.jour + " … " + T.jourSuite) + '">' + options + "</select> " +
            esc(T.jourSuite) + "</p>" +
          '<p class="auto-note">' + esc(T.note) + "</p>" +
          (coche ? '<p class="auto-note">' + esc(T.payerSeul) + "</p>" : "")
        : '<p class="auto-note">' + esc(T.manque.replace("{m}", nombre(a.manque)).replace("{s}", a.seuil)) + "</p>");

    devisVisible(!coche);
    // Case cochée : ses 5 % remplacent tout code promo, le champ se met en
    // retrait et son message éventuel (code refusé, etc.) n'a plus d'objet.
    var champ = document.getElementById("cmd-promo");
    if (champ) champ.disabled = !!(coche && a.appliquee);
    var btn = document.getElementById("cmd-promo-btn");
    if (btn) btn.disabled = !!(coche && a.appliquee);
    var msg = document.getElementById("cmd-promo-msg");
    if (msg && coche && a.appliquee) msg.hidden = true;

    var c = document.getElementById("auto-coche");
    if (c) c.addEventListener("change", function () { coche = c.checked; relancer(); });
    var s = document.getElementById("auto-jour");
    if (s) s.addEventListener("change", function () { jour = Number(s.value) || 1; });
  }

  window.NishmanAuto = { demande: demande, rendre: rendre, libelleRemise: function () { return T.remiseLib; } };
})();
