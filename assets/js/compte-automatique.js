/* ==========================================================================
   ESPACE CLIENT — « Ma commande automatique » (voir _automatiques_espace.js).
   Bloc en tête de l'aperçu, ancre #automatique (lien des mails J−3).
   Chaque geste part tout de suite au serveur, qui recalcule et répond :
   la page ne garde aucun état qu'elle aurait inventé.
   ========================================================================== */
(function () {
  "use strict";
  var LANGS = ["fr", "en", "nl", "de", "tr"];
  var stocke = null;
  try { stocke = localStorage.getItem("nishman-lang"); } catch (e) {}
  var LANG = LANGS.indexOf(stocke) >= 0 ? stocke : "fr";
  var LOCALE = { fr: "fr-BE", en: "en-GB", nl: "nl-BE", de: "de-DE", tr: "tr-TR" }[LANG];

  var TX = {
    fr: { titre: "Ma commande automatique", active: "Active", pause: "En pause", prochaine: "Prochaine commande",
      jour: "Le", jourSuite: "de chaque mois", cartons: "cartons", carton: "carton", pieces: "pièces",
      retirer: "Retirer", totalHt: "Total HT après remise de 5 %", totalHtSans: "Total HT", total: "Total TTC",
      decaler: "Décaler d'un mois", mettrePause: "Mettre en pause", reprendre: "Reprendre", arreter: "Arrêter",
      confirmer: "Confirmer l'arrêt", annuler: "Annuler", arretee: "Votre commande automatique est arrêtée.",
      pauseNote: "Rien ne sera commandé ni prélevé tant qu'elle est en pause.",
      note: "Vous êtes prévenu par mail 3 jours avant. Modifiable jusqu'à la veille.",
      manque: "Sous {s} € HT, la remise de 5 % ne s'applique pas.", erreur: "La modification n'a pas pu être enregistrée." },
    en: { titre: "My automatic order", active: "Active", pause: "Paused", prochaine: "Next order",
      jour: "On the", jourSuite: "of each month", cartons: "boxes", carton: "box", pieces: "pieces",
      retirer: "Remove", totalHt: "Total excl. VAT after 5% off", totalHtSans: "Total excl. VAT", total: "Total incl. VAT",
      decaler: "Postpone one month", mettrePause: "Pause", reprendre: "Resume", arreter: "Stop",
      confirmer: "Confirm stop", annuler: "Cancel", arretee: "Your automatic order is stopped.",
      pauseNote: "Nothing will be ordered or charged while it is paused.",
      note: "You're notified by email 3 days before. Changeable until the day before.",
      manque: "Below {s} € excl. VAT, the 5% discount doesn't apply.", erreur: "The change could not be saved." },
    nl: { titre: "Mijn automatische bestelling", active: "Actief", pause: "Gepauzeerd", prochaine: "Volgende bestelling",
      jour: "Op de", jourSuite: "van elke maand", cartons: "dozen", carton: "doos", pieces: "stuks",
      retirer: "Verwijderen", totalHt: "Totaal excl. btw na 5% korting", totalHtSans: "Totaal excl. btw", total: "Totaal incl. btw",
      decaler: "Een maand uitstellen", mettrePause: "Pauzeren", reprendre: "Hervatten", arreter: "Stoppen",
      confirmer: "Stoppen bevestigen", annuler: "Annuleren", arretee: "Uw automatische bestelling is gestopt.",
      pauseNote: "Zolang ze gepauzeerd is, wordt niets besteld of afgeschreven.",
      note: "U krijgt 3 dagen vooraf een e-mail. Aan te passen tot de dag ervoor.",
      manque: "Onder {s} € excl. btw geldt de 5% korting niet.", erreur: "De wijziging kon niet worden opgeslagen." },
    de: { titre: "Meine automatische Bestellung", active: "Aktiv", pause: "Pausiert", prochaine: "Nächste Bestellung",
      jour: "Am", jourSuite: "jedes Monats", cartons: "Kartons", carton: "Karton", pieces: "Stück",
      retirer: "Entfernen", totalHt: "Netto nach 5 % Rabatt", totalHtSans: "Netto", total: "Brutto",
      decaler: "Um einen Monat verschieben", mettrePause: "Pausieren", reprendre: "Fortsetzen", arreter: "Beenden",
      confirmer: "Beenden bestätigen", annuler: "Abbrechen", arretee: "Ihre automatische Bestellung ist beendet.",
      pauseNote: "Solange sie pausiert ist, wird nichts bestellt oder abgebucht.",
      note: "Sie werden 3 Tage vorher per E-Mail benachrichtigt. Bis zum Vortag änderbar.",
      manque: "Unter {s} € netto gilt der Rabatt von 5 % nicht.", erreur: "Die Änderung konnte nicht gespeichert werden." },
    tr: { titre: "Otomatik siparişim", active: "Aktif", pause: "Duraklatıldı", prochaine: "Sonraki sipariş",
      jour: "Her ayın", jourSuite: ". günü", cartons: "koli", carton: "koli", pieces: "adet",
      retirer: "Kaldır", totalHt: "%5 indirim sonrası KDV hariç", totalHtSans: "KDV hariç toplam", total: "KDV dahil toplam",
      decaler: "Bir ay ertele", mettrePause: "Duraklat", reprendre: "Devam et", arreter: "Durdur",
      confirmer: "Durdurmayı onayla", annuler: "Vazgeç", arretee: "Otomatik siparişiniz durduruldu.",
      pauseNote: "Duraklatıldığı sürece hiçbir şey sipariş edilmez veya çekilmez.",
      note: "3 gün önce e-posta ile bilgilendirilirsiniz. Bir gün öncesine kadar değiştirilebilir.",
      manque: "{s} € KDV hariç altında %5 indirim uygulanmaz.", erreur: "Değişiklik kaydedilemedi." },
  };
  var T = TX[LANG] || TX.fr;

  var bloc = document.getElementById("bloc-auto");
  var zone = document.getElementById("auto");
  if (!bloc || !zone) return;
  var abo = null, enCours = false, confirmerArret = false;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function euros(n) { return Number(n || 0).toFixed(2).replace(".", ",") + " €"; }
  function dateLongue(d) {
    try { return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z")); }
    catch (e) { return d; }
  }

  function selectionActuelle() {
    var s = {};
    (abo.lignes || []).forEach(function (l) { s[l.ean] = { u: l.unites, b: l.cartons }; });
    return s;
  }

  function quantite(l) {
    if (l.cartons > 0) return l.cartons + " " + (l.cartons > 1 ? T.cartons : T.carton) + (l.unites ? " + " + l.unites : "") + " · " + l.pieces + " " + T.pieces;
    return l.pieces + " " + T.pieces;
  }

  function rendre(erreur) {
    if (!abo || abo.statut === "arretee") {
      bloc.hidden = !abo;
      if (abo) zone.innerHTML = '<p class="auto-vide">' + esc(T.arretee) + "</p>";
      return;
    }
    bloc.hidden = false;
    var pause = abo.statut === "pause";
    var options = "";
    for (var i = 1; i <= 28; i++) options += '<option value="' + i + '"' + (i === abo.jour ? " selected" : "") + ">" + i + "</option>";
    var h = '<p class="auto-etat"><span class="auto-pastille ' + (pause ? "pause" : "active") + '">' + esc(pause ? T.pause : T.active) + "</span>";
    if (!pause) h += " " + esc(T.prochaine) + " : <strong>" + esc(dateLongue(abo.prochaine)) + "</strong>";
    h += "</p>";
    h += '<p class="auto-jour-espace">' + esc(T.jour) + ' <select id="auto-esp-jour">' + options + "</select> " + esc(T.jourSuite) + "</p>";
    h += '<ul class="auto-lignes">';
    (abo.lignes || []).forEach(function (l) {
      h += '<li><span class="auto-nom">' + esc(l.nom) + "<small>" + esc(quantite(l)) + "</small></span>" +
        '<span class="auto-qte"><button type="button" data-moins="' + esc(l.ean) + '" aria-label="−">−</button>' +
        '<button type="button" data-plus="' + esc(l.ean) + '" aria-label="+">+</button>' +
        '<button type="button" class="auto-retirer" data-retirer="' + esc(l.ean) + '" aria-label="' + esc(T.retirer) + '">×</button></span>' +
        '<span class="auto-montant">' + euros(l.total) + "</span></li>";
    });
    h += "</ul>";
    h += '<dl class="auto-totaux"><div><dt>' + esc(abo.remise > 0 ? T.totalHt : T.totalHtSans) + "</dt><dd>" + euros(abo.total_ht) + "</dd></div>" +
      "<div><dt>" + esc(T.total) + "</dt><dd>" + euros(abo.total) + "</dd></div></dl>";
    if (!abo.eligible) h += '<p class="auto-alerte">' + esc(T.manque.replace("{s}", abo.seuil)) + "</p>";
    h += '<p class="auto-note-espace">' + esc(pause ? T.pauseNote : T.note) + "</p>";
    if (erreur) h += '<p class="auto-alerte" role="alert">' + esc(erreur) + "</p>";
    h += '<div class="auto-actions">';
    if (confirmerArret) {
      h += '<button type="button" class="bouton-plein bouton-court" data-action="arreter">' + esc(T.confirmer) + "</button>" +
        '<button type="button" class="lien-sobre" data-annuler>' + esc(T.annuler) + "</button>";
    } else {
      if (!pause) h += '<button type="button" class="pill-claire" data-action="decaler">' + esc(T.decaler) + "</button>";
      h += '<button type="button" class="pill-claire" data-action="' + (pause ? "reprendre" : "pause") + '">' + esc(pause ? T.reprendre : T.mettrePause) + "</button>" +
        '<button type="button" class="lien-sobre" data-arreter>' + esc(T.arreter) + "</button>";
    }
    h += "</div>";
    zone.innerHTML = h;
  }

  function envoyer(corps) {
    if (enCours) return;
    enCours = true;
    zone.classList.add("auto-attente");
    fetch("/api/automatique", { method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(corps) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) {
        enCours = false; zone.classList.remove("auto-attente"); confirmerArret = false;
        if (x.ok && x.d) { abo = x.d.abo; rendre(); }
        else rendre((x.d && (x.d.message || x.d.erreur)) || T.erreur);
      })
      .catch(function () { enCours = false; zone.classList.remove("auto-attente"); rendre(T.erreur); });
  }

  zone.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b || !abo) return;
    if (b.hasAttribute("data-arreter")) { confirmerArret = true; rendre(); return; }
    if (b.hasAttribute("data-annuler")) { confirmerArret = false; rendre(); return; }
    var act = b.getAttribute("data-action");
    if (act) { envoyer({ action: act }); return; }
    var sel = selectionActuelle();
    var ean = b.getAttribute("data-plus") || b.getAttribute("data-moins") || b.getAttribute("data-retirer");
    if (!ean || !sel[ean]) return;
    var q = sel[ean], pas = b.hasAttribute("data-plus") ? 1 : -1;
    if (b.hasAttribute("data-retirer")) delete sel[ean];
    else if (q.b > 0) q.b = Math.max(0, q.b + pas);
    else q.u = Math.max(0, q.u + pas);
    envoyer({ action: "quantites", selection: sel });
  });
  zone.addEventListener("change", function (e) {
    if (e.target && e.target.id === "auto-esp-jour") envoyer({ action: "jour", jour: Number(e.target.value) });
  });

  fetch("/api/automatique", { headers: { accept: "application/json" }, credentials: "same-origin" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d) return;
      abo = d.abo; rendre();
      if (abo && location.hash === "#automatique") setTimeout(function () { bloc.scrollIntoView({ behavior: "smooth", block: "start" }); }, 300);
    })
    .catch(function () {});
})();
