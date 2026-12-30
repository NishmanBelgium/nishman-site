/* Le pack Josh Lamonaca (gala + séminaire le 23, formation le 24) dans le catalogue pro : l'affiche du haut, une
   carte en tête de grille, et sa fiche. Le prix et les places viennent du
   serveur (/api/gala). Tout s'efface seul à la clôture, le 22 janvier 2027 au
   soir. Le paiement passe par /gala/reserver/ (voir functions/api/gala-pro.js). */
(function (w) {
  "use strict";
  var FIN = Date.parse("2027-01-22T23:59:00+01:00");
  var T = {"fr": {"sur": "Pack 2 jours · 23 et 24 janvier", "titre": "Pack Josh Lamonaca", "voir": "Voir le programme", "court": "Samedi 23 : gala et séminaire. Dimanche 24 : formation. Le pack comprend les deux entrées.", "elu": "Men's Hairdresser of the Year 2025 et 2026", "j1": "Samedi 23 janvier, 19 h 30 à minuit : gala et séminaire", "j1t": "Soirée de gala et séminaire de Josh Lamonaca. Signature Cut en direct par Chris Barber, Vicki Molitore et Richard Tejada.", "j2": "Dimanche 24 janvier, 10 h à 16 h : formation", "j2t": "Look & Learn VIP avec Josh, en petit groupe : 50 places, pas une de plus.", "lieu": "Showroom Nishman, avenue Léopold III 21, 7134 Binche", "prix": "TTC par personne, entrée du 23 et entrée du 24 comprises (330,58 € HT). Facture fournie.", "places": "Nombre de places", "reserver": "Réserver", "note": "La réservation se paie à part de votre commande de produits. Vos billets nominatifs arrivent par e-mail dès le paiement.", "reste": "{n} places restantes", "complet": "Complet : demandez la liste d'attente", "erreur": "Une erreur est survenue. Réessayez dans un instant.", "cat": "Catalogue professionnel"}, "en": {"sur": "2-day pack · 23 and 24 January", "titre": "Josh Lamonaca pack", "voir": "See the programme", "court": "Saturday 23: gala and seminar. Sunday 24: training. The pack includes both entries.", "elu": "Men's Hairdresser of the Year 2025 and 2026", "j1": "Saturday 23 January, 7:30 pm to midnight: gala and seminar", "j1t": "Gala evening and seminar by Josh Lamonaca. Live Signature Cut by Chris Barber, Vicki Molitore and Richard Tejada.", "j2": "Sunday 24 January, 10 am to 4 pm: training", "j2t": "VIP Look & Learn with Josh, in a small group: 50 places, not one more.", "lieu": "Nishman showroom, avenue Léopold III 21, 7134 Binche, Belgium", "prix": "per person incl. VAT, entry on the 23rd and the 24th included (€330.58 excl. VAT). Invoice provided.", "places": "Number of places", "reserver": "Book", "note": "The booking is paid separately from your product order. Your named tickets arrive by email as soon as you have paid.", "reste": "{n} places left", "complet": "Full: ask for the waiting list", "erreur": "Something went wrong. Please try again in a moment.", "cat": "Professional catalogue"}, "nl": {"sur": "Pack 2 dagen · 23 en 24 januari", "titre": "Pack Josh Lamonaca", "voir": "Bekijk het programma", "court": "Zaterdag 23: gala en seminarie. Zondag 24: opleiding. Het pack bevat beide toegangen.", "elu": "Men's Hairdresser of the Year 2025 en 2026", "j1": "Zaterdag 23 januari, 19.30 uur tot middernacht: gala en seminarie", "j1t": "Gala-avond en seminarie van Josh Lamonaca. Live Signature Cut door Chris Barber, Vicki Molitore en Richard Tejada.", "j2": "Zondag 24 januari, 10 tot 16 uur: opleiding", "j2t": "VIP Look & Learn met Josh, in kleine groep: 50 plaatsen, niet één meer.", "lieu": "Nishman-showroom, avenue Léopold III 21, 7134 Binche", "prix": "per persoon incl. btw, toegang op 23 en 24 januari inbegrepen (€ 330,58 excl. btw). Met factuur.", "places": "Aantal plaatsen", "reserver": "Reserveren", "note": "De reservering wordt apart van je productbestelling betaald. Je tickets op naam komen per e-mail zodra je betaald hebt.", "reste": "nog {n} plaatsen", "complet": "Volzet: vraag de wachtlijst", "erreur": "Er ging iets mis. Probeer het zo meteen opnieuw.", "cat": "Professionele catalogus"}, "de": {"sur": "2-Tage-Paket · 23. und 24. Januar", "titre": "Josh-Lamonaca-Paket", "voir": "Programm ansehen", "court": "Samstag, 23.: Gala und Seminar. Sonntag, 24.: Schulung. Das Paket enthält beide Eintritte.", "elu": "Men's Hairdresser of the Year 2025 und 2026", "j1": "Samstag, 23. Januar, 19:30 bis 24 Uhr: Gala und Seminar", "j1t": "Galaabend und Seminar von Josh Lamonaca. Signature Cut live von Chris Barber, Vicki Molitore und Richard Tejada.", "j2": "Sonntag, 24. Januar, 10 bis 16 Uhr: Schulung", "j2t": "VIP Look & Learn mit Josh in kleiner Gruppe: 50 Plätze, keiner mehr.", "lieu": "Nishman-Showroom, avenue Léopold III 21, 7134 Binche, Belgien", "prix": "pro Person inkl. MwSt., Eintritt am 23. und 24. inbegriffen (330,58 € netto). Mit Rechnung.", "places": "Anzahl Plätze", "reserver": "Buchen", "note": "Die Buchung wird getrennt von der Produktbestellung bezahlt. Die personalisierten Tickets kommen nach der Zahlung per E-Mail.", "reste": "noch {n} Plätze", "complet": "Ausgebucht: Warteliste anfragen", "erreur": "Etwas ist schiefgelaufen. Bitte gleich noch einmal versuchen.", "cat": "Profi-Katalog"}, "tr": {"sur": "2 günlük paket · 23 ve 24 Ocak", "titre": "Josh Lamonaca paketi", "voir": "Programı gör", "court": "23 Ocak Cumartesi: gala ve seminer. 24 Ocak Pazar: eğitim. Paket iki girişi de içerir.", "elu": "Men's Hairdresser of the Year 2025 ve 2026", "j1": "23 Ocak Cumartesi, 19.30 – 24.00: gala ve seminer", "j1t": "Josh Lamonaca'nın gala gecesi ve semineri. Chris Barber, Vicki Molitore ve Richard Tejada ile canlı Signature Cut.", "j2": "24 Ocak Pazar, 10.00 – 16.00: eğitim", "j2t": "Josh ile küçük grupta VIP Look & Learn: yalnızca 50 kişi.", "lieu": "Nishman showroom, avenue Léopold III 21, 7134 Binche, Belçika", "prix": "kişi başı KDV dahil, 23 ve 24 Ocak girişleri dahil (KDV hariç 330,58 €). Fatura verilir.", "places": "Kişi sayısı", "reserver": "Yer ayırt", "note": "Rezervasyon, ürün siparişinizden ayrı ödenir. İsme özel biletler ödemeden sonra e-posta ile gelir.", "reste": "{n} yer kaldı", "complet": "Dolu: bekleme listesi isteyin", "erreur": "Bir sorun oluştu. Lütfen biraz sonra tekrar deneyin.", "cat": "Profesyonel katalog"}};
  var PRIX = 400, LIBRES = null, langue = "fr";
  try { langue = localStorage.getItem("nishman-lang") || "fr"; } catch (e) {}
  var t = T[langue] || T.fr;
  function ouvert() { return Date.now() < FIN; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

  function carte() {
    if (!ouvert()) return "";
    return '<button type="button" class="gala-carte" data-gala><img src="/assets/img/josh-trophee.webp" alt="" width="717" height="500" loading="lazy">' +
      '<span><em>' + esc(t.sur) + '</em><b>' + esc(t.titre) + '</b><i>' + esc(t.court) + '</i><strong>' + PRIX + ' € <small>' + esc(t.prix) + '</small></strong></span></button>';
  }

  function fiche() {
    var corps = document.querySelector("#product-sheet .sheet-body"), n = 1;
    if (!corps) return;
    corps.innerHTML = '<div class="sheet-image gala-image"><img src="/assets/img/josh-bandeau.webp" alt="Josh Lamonaca" width="1080" height="665"></div>' +
      '<p class="sheet-tagline">' + esc(t.sur) + '</p><h2 class="sheet-name">' + esc(t.titre) + '</h2><p class="sheet-meta">' + esc(t.elu) + '</p>' +
      '<div class="gala-prog"><h3>' + esc(t.j1) + '</h3><p>' + esc(t.j1t) + '</p><h3>' + esc(t.j2) + '</h3><p>' + esc(t.j2t) + '</p><p class="gala-lieu">' + esc(t.lieu) + '</p></div>' +
      '<div class="sheet-buy"><p class="gala-prix"><b>' + PRIX + ' €</b> ' + esc(t.prix) + '</p>' +
      (LIBRES != null && LIBRES < 1 ? "" : '<div class="buy-row"><span class="buy-row-label">' + esc(t.places) + '</span><div class="qty-stepper"><button type="button" data-g="-1" aria-label="−">−</button><output class="qty-input">1</output><button type="button" data-g="1" aria-label="+">+</button></div></div>') +
      '<button type="button" class="sheet-confirm" id="gala-ok"></button><p class="gala-note" role="status">' + esc(t.note) + '</p></div>';
    var ok = corps.querySelector("#gala-ok"), out = corps.querySelector("output"), note = corps.querySelector(".gala-note");
    function dire() { ok.textContent = LIBRES != null && LIBRES < 1 ? t.complet : t.reserver + " · " + n * PRIX + " €"; if (out) out.textContent = n; }
    dire();
    corps.querySelectorAll("[data-g]").forEach(function (b) { b.onclick = function () {
      n = Math.max(1, Math.min(10, LIBRES == null ? 10 : LIBRES, n + Number(b.dataset.g))); dire(); }; });
    ok.onclick = function () {
      if (LIBRES != null && LIBRES < 1) { location.href = "/gala/?c=catalogue-pro"; return; }
      ok.disabled = true;
      fetch("/api/gala-pro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n: n, langue: langue }) })
        .then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
        .then(function (x) {
          if (x.d && x.d.url) { location.href = x.d.url; return; }
          /* Sans compte connecté, le formulaire du gala fait le même travail. */
          if (x.s === 401) { location.href = "/gala/?c=catalogue-pro" + (T[langue] && langue !== "fr" ? "&lang=" + (langue === "nl" ? "nl" : "en") : "&lang=fr"); return; }
          throw 0;
        }).catch(function () { ok.disabled = false; note.textContent = t.erreur; });
    };
    document.getElementById("sheet-overlay").hidden = false;
    document.dispatchEvent(new Event("nishman:fiche-ouverte"));
  }

  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-gala]")) fiche(); });
  w.NishmanGala = { carte: carte, ouvrir: fiche };

  var sur = document.querySelector(".bandeau-sur"), titre = document.querySelector(".bandeau-titre"), b = document.querySelector(".bandeau-texte");
  if (ouvert() && b) {
    sur.textContent = t.sur; titre.innerHTML = "Josh<br>Lamonaca";
    var a = document.createElement("button"); a.type = "button"; a.className = "bandeau-bouton"; a.setAttribute("data-gala", ""); a.textContent = t.voir; b.appendChild(a);
    fetch("/api/gala").then(function (r) { return r.json(); }).then(function (d) {
      if (d.formules && d.formules.pack) PRIX = d.formules.pack.prix;
      if (d.places && d.places.pack) LIBRES = Math.min(d.places.pack.libres, d.places.soiree ? d.places.soiree.libres : 99);
    }).catch(function () {});
    try { if (new URLSearchParams(location.search).get("vue") === "josh") fiche(); } catch (e) {}
  }
})(window);
