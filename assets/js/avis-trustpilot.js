/* ==========================================================================
   INVITATION TRUSTPILOT EN FIN DE COMMANDE (19/12/2026, demande NBD)

   Une fenêtre s'ouvre une fois le paiement confirmé, une seule fois par
   commande, et propose de laisser un avis sur la page Trustpilot publique.

   Règles Trustpilot respectées (guidelines for businesses) :
   - montrée à TOUS les clients, pas seulement aux contents ;
   - texte neutre, aucune contrepartie (pas de réduction, pas de cadeau) ;
   - on ne demande pas de note particulière.
   ========================================================================== */
(function () {
  "use strict";

  var URL_AVIS = "https://www.trustpilot.com/evaluate/nishman.be";
  var CLE = "nishman-avis-tp";
  var DELAI_MS = 2000;

  var TEXTES = {
    fr: { titre: "Merci pour votre commande !", pro: "Votre avis aide d'autres barbiers à nous découvrir.",
          public: "Votre avis aide d'autres clients à nous découvrir.", bouton: "Laisser un avis sur Trustpilot",
          plusTard: "Plus tard", fermer: "Fermer" },
    nl: { titre: "Bedankt voor uw bestelling!", pro: "Uw review helpt andere barbiers ons te ontdekken.",
          public: "Uw review helpt andere klanten ons te ontdekken.", bouton: "Laat een review achter op Trustpilot",
          plusTard: "Later", fermer: "Sluiten" },
    en: { titre: "Thank you for your order!", pro: "Your review helps other barbers discover us.",
          public: "Your review helps other customers discover us.", bouton: "Leave a review on Trustpilot",
          plusTard: "Maybe later", fermer: "Close" },
    de: { titre: "Vielen Dank für Ihre Bestellung!", pro: "Ihre Bewertung hilft anderen Barbieren, uns zu entdecken.",
          public: "Ihre Bewertung hilft anderen Kunden, uns zu entdecken.", bouton: "Bewertung auf Trustpilot abgeben",
          plusTard: "Später", fermer: "Schließen" },
    tr: { titre: "Siparişiniz için teşekkürler!", pro: "Yorumunuz diğer berberlerin bizi keşfetmesine yardımcı olur.",
          public: "Yorumunuz diğer müşterilerin bizi keşfetmesine yardımcı olur.", bouton: "Trustpilot'ta yorum bırakın",
          plusTard: "Daha sonra", fermer: "Kapat" }
  };

  function langue() {
    var l = null;
    try { l = localStorage.getItem("nishman-lang"); } catch (e) {}
    if (!l) l = String(document.documentElement.lang || "fr").slice(0, 2);
    return TEXTES[l] ? l : "fr";
  }

  // Une seule fois par commande, même si la page de retour se recharge.
  var vuesSession = {};
  function dejaVue(ref) {
    if (vuesSession[ref]) return true;
    try { return (JSON.parse(localStorage.getItem(CLE) || "[]") || []).indexOf(ref) >= 0; } catch (e) { return false; }
  }
  function noterVue(ref) {
    vuesSession[ref] = true;
    try {
      var l = JSON.parse(localStorage.getItem(CLE) || "[]") || [];
      l.push(ref);
      localStorage.setItem(CLE, JSON.stringify(l.slice(-30)));
    } catch (e) {}
  }

  function style() {
    if (document.getElementById("avis-tp-style")) return;
    var s = document.createElement("style");
    s.id = "avis-tp-style";
    s.textContent =
      ".avis-tp-fond{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;opacity:0;transition:opacity .25s}" +
      ".avis-tp-fond.ouvert{opacity:1}" +
      ".avis-tp{position:relative;background:#fff;color:#191919;border-radius:14px;max-width:380px;width:100%;padding:28px 24px 20px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35);font-family:inherit}" +
      ".avis-tp-etoiles{display:flex;justify-content:center;gap:4px;margin-bottom:6px}" +
      ".avis-tp-etoiles span{width:26px;height:26px;background:#00b67a;color:#fff;font-size:18px;line-height:26px;border-radius:2px}" +
      ".avis-tp-marque{font-weight:700;font-size:14px;letter-spacing:.02em;margin-bottom:14px}" +
      ".avis-tp h2{font-size:20px;margin:0 0 8px}" +
      ".avis-tp p{font-size:15px;line-height:1.45;margin:0 0 20px;color:#444}" +
      ".avis-tp-cta{display:block;background:#00b67a;color:#fff;text-decoration:none;font-weight:700;padding:13px 16px;border-radius:8px;font-size:15px}" +
      ".avis-tp-cta:hover{background:#009966}" +
      ".avis-tp-tard{background:none;border:0;color:#666;margin-top:12px;font-size:14px;cursor:pointer;text-decoration:underline;font-family:inherit}" +
      ".avis-tp-x{position:absolute;top:8px;right:10px;background:none;border:0;font-size:22px;line-height:1;color:#888;cursor:pointer}";
    document.head.appendChild(s);
  }

  function ouvrir(ref, options) {
    var T = TEXTES[langue()];
    var publicCible = !!(options && options.public);
    style();
    var fond = document.createElement("div");
    fond.className = "avis-tp-fond";
    fond.setAttribute("role", "dialog");
    fond.setAttribute("aria-modal", "true");
    fond.setAttribute("aria-labelledby", "avis-tp-titre");
    fond.innerHTML =
      '<div class="avis-tp">' +
      '<button type="button" class="avis-tp-x" aria-label="' + T.fermer + '">&times;</button>' +
      '<div class="avis-tp-etoiles" aria-hidden="true"><span>★</span><span>★</span><span>★</span><span>★</span><span>★</span></div>' +
      '<div class="avis-tp-marque">Trustpilot</div>' +
      '<h2 id="avis-tp-titre"></h2><p></p>' +
      '<a class="avis-tp-cta" target="_blank" rel="noopener"></a>' +
      '<button type="button" class="avis-tp-tard"></button>' +
      "</div>";
    fond.querySelector("h2").textContent = T.titre;
    fond.querySelector("p").textContent = publicCible ? T.public : T.pro;
    var cta = fond.querySelector(".avis-tp-cta");
    cta.textContent = T.bouton;
    cta.href = URL_AVIS;
    fond.querySelector(".avis-tp-tard").textContent = T.plusTard;

    function fermer() {
      document.removeEventListener("keydown", surTouche);
      fond.classList.remove("ouvert");
      setTimeout(function () { if (fond.parentNode) fond.parentNode.removeChild(fond); }, 250);
    }
    function surTouche(e) { if (e.key === "Escape") fermer(); }
    fond.querySelector(".avis-tp-x").addEventListener("click", fermer);
    fond.querySelector(".avis-tp-tard").addEventListener("click", fermer);
    cta.addEventListener("click", function () { setTimeout(fermer, 300); });
    fond.addEventListener("click", function (e) { if (e.target === fond) fermer(); });
    document.addEventListener("keydown", surTouche);

    document.body.appendChild(fond);
    requestAnimationFrame(function () { fond.classList.add("ouvert"); });
    cta.focus();
  }

  // Lien de simulation (19/12, pour NBD) : ?test-avis=1 sur la page de
  // commande affiche la fenêtre sans commande, à chaque chargement.
  try {
    if (new URLSearchParams(window.location.search).has("test-avis")) {
      var pub = /boutique/.test(window.location.pathname);
      var go = function () { setTimeout(function () { ouvrir("simulation", { public: pub }); }, DELAI_MS); };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
    }
  } catch (e) {}

  window.NishmanAvis = {
    /** À appeler quand le paiement est confirmé. Sans effet la 2e fois. */
    proposer: function (ref, options) {
      ref = String(ref || "").trim();
      if (!ref || dejaVue(ref)) return;
      noterVue(ref);
      setTimeout(function () { ouvrir(ref, options); }, DELAI_MS);
    }
  };
})();
