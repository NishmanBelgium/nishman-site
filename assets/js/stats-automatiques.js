/* /pro/stats/ — la section « Commandes automatiques » (administration). */
(function () {
  "use strict";
  var bloc = document.getElementById("st-automatiques");
  var corps = document.getElementById("st-automatiques-corps");
  if (!bloc || !corps) return;
  var STATUTS = { active: "Active", pause: "En pause", attente_mandat: "Premier paiement attendu", arretee: "Arrêtée" };
  var ETAPES = { prevenu: "prévenu (J−3)", en_cours: "en cours", commandee: "commandée, paiement en attente", payee: "payée",
    echouee: "ÉCHEC", sautee: "sautée", plafond: "AU-DELÀ DU PLAFOND — à valider avec le salon" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  fetch("/api/automatiques-liste", { credentials: "same-origin", headers: { accept: "application/json" } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || !d.ok) return;
      bloc.hidden = false;
      if (!d.liste.length) { corps.innerHTML = "<p>Aucune commande automatique pour l'instant.</p>"; return; }
      var h = '<table class="st-table"><thead><tr><th>Salon</th><th>Jour</th><th>Prochaine</th><th>Statut</th><th>Paiement</th><th>Derniers mois</th></tr></thead><tbody>';
      d.liste.forEach(function (a) {
        var p = (a.passages || []).map(function (x) {
          return esc(x.date_prevue) + " : " + esc(ETAPES[x.etape] || x.etape) + (x.odoo_nom ? " (" + esc(x.odoo_nom) + ")" : "") + (x.montant ? " " + esc(x.montant) + " €" : "");
        }).join("<br>");
        h += "<tr><td>" + esc(a.salon || ("compte " + a.compte_id)) + "</td><td>" + esc(a.jour) + "</td><td>" + esc(a.prochaine || "—") +
          "</td><td>" + esc(STATUTS[a.statut] || a.statut) + (a.echecs ? " · " + a.echecs + " échec(s)" : "") +
          "</td><td>" + esc(a.mandat_type === "creditcard" ? "carte" : a.mandat_type ? "prélèvement SEPA" : "—") + "</td><td>" + (p || "—") + "</td></tr>";
      });
      corps.innerHTML = h + "</tbody></table>";
    })
    .catch(function () {});
})();
