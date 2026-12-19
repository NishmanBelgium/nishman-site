/* ==========================================================================
   BANDEAU TRUSTPILOT EN BAS DU SITE (19/12/2026, demande NBD)

   Posé en haut du pied de page de toute page qui en a un. Il renvoie vers
   la page publique des avis nishman.be sur Trustpilot.

   Volontairement sans note ni nombre d'avis : un chiffre écrit à la main
   vieillit et deviendrait trompeur. La note en direct viendra avec le
   widget officiel (TrustBox), qui demande l'identifiant du compte
   Trustpilot de NBD.
   ========================================================================== */
(function () {
  "use strict";
  var URL_AVIS = "https://www.trustpilot.com/review/nishman.be";
  var TEXTES = {
    fr: "Voir les avis de nos clients sur", nl: "Bekijk de reviews van onze klanten op",
    en: "See what our customers say on", de: "Lesen Sie die Bewertungen unserer Kunden auf",
    tr: "Müşterilerimizin yorumlarını görün:"
  };

  function poser() {
    var pied = document.querySelector("footer");
    if (!pied || document.getElementById("tp-bandeau")) return;
    var l = null;
    try { l = localStorage.getItem("nishman-lang"); } catch (e) {}
    if (!l) l = String(document.documentElement.lang || "fr").slice(0, 2);
    var texte = TEXTES[l] || TEXTES.fr;

    if (!document.getElementById("tp-bandeau-style")) {
      var s = document.createElement("style");
      s.id = "tp-bandeau-style";
      s.textContent =
        "#tp-bandeau{display:flex;justify-content:center;padding:14px 16px;border-bottom:1px solid rgba(127,127,127,.25)}" +
        "#tp-bandeau a{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;text-decoration:none;color:inherit;font-size:14px;font-weight:600}" +
        "#tp-bandeau a:hover .tp-b-nom{text-decoration:underline}" +
        "#tp-bandeau .tp-b-nom{font-weight:800;letter-spacing:.01em}" +
        "#tp-bandeau .tp-b-nom b{color:#00b67a;font-size:18px}";
      document.head.appendChild(s);
    }

    var div = document.createElement("div");
    div.id = "tp-bandeau";
    var a = document.createElement("a");
    a.href = URL_AVIS;
    a.target = "_blank";
    a.rel = "noopener";
    a.innerHTML = '<span class="tp-b-texte"></span>' +
      '<span class="tp-b-nom"><b>★</b> Trustpilot</span>';
    a.querySelector(".tp-b-texte").textContent = texte;
    div.appendChild(a);
    pied.insertBefore(div, pied.firstChild);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", poser); else poser();
})();
