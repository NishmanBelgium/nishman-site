/* ==========================================================================
   LES ÉCRANS DU CARNET — Aujourd'hui, Planning, Salons, Plus.

   Ajoutés le 30 novembre 2026, quand le carnet de tournée est devenu le
   logiciel interne de toute l'équipe. La tournée, elle, reste dans la
   page (index.html), telle que Dylan l'utilise depuis le 14 novembre :
   on ne casse pas ce qui sert.

   Ce fichier se sert des outils de la page : $, el, lire, ecrire, poster,
   enfiler, etat, noms, adr, jolieDate, ouvrir, fermerTout, ouvrirFiche,
   API. Il est chargé après elle (defer).

   Mêmes principes que la tournée :
   - on affiche d'abord, on envoie ensuite ; sans réseau, le geste attend
     dans la file du téléphone et part au retour du réseau ;
   - chaque écran s'ouvre avec le dernier état connu, puis se rafraîchit ;
   - tout ce qui vient de la base s'écrit en textContent, jamais en HTML.
   ========================================================================== */
"use strict";

(function () {
  const CLE_VUE = "carnet.vue";
  const CLE_PLAN = "carnet.plan.";
  const CRENEAUX = [
    { n: 1, libelle: "9h – 12h", court: "Matin" },
    { n: 2, libelle: "13h – 16h", court: "Après-midi" },
    { n: 3, libelle: "16h – 19h", court: "Fin de journée" },
  ];
  const STATUTS_SECOURS = [
    { code: "rdv", libelle: "Rendez-vous", couleur: "#ED9B24" },
    { code: "route", libelle: "Sur la route", couleur: "#2FAE6A" },
    { code: "appels", libelle: "Appels", couleur: "#4E8BD6" },
    { code: "depot", libelle: "Dépôt", couleur: "#9B6BD6" },
    { code: "admin", libelle: "Administratif", couleur: "#8E8A8B" },
    { code: "equipe", libelle: "Journée d'équipe", couleur: "#D6C24E" },
    { code: "conge", libelle: "Congé / Repos", couleur: "#C8553D" },
  ];
  const OBJETS = [
    ["presentation", "Présentation"], ["livraison", "Livraison"], ["formation", "Formation"],
    ["relance", "Relance"], ["encaissement", "Encaissement"], ["autre", "Autre"],
  ];
  const RESULTATS = [
    ["cm", "Commande"], ["vu", "Vu, à suivre"], ["rl", "À relancer"], ["no", "Pas intéressé"], ["fe", "Fermé / parti"],
  ];
  const ETAPES = ["1 - À contacter", "2 - RDV pris", "3 - Visité", "4 - Échantillon laissé",
    "5 - Intéressé", "6 - 1re commande", "7 - Client récurrent", "X - Perdu"];
  /* Situation et avancement : deux informations séparées (4/12/2026). */
  const SITUATIONS = { prospect: "Prospect", client: "Client", ancien_client: "Ancien client",
    non_interesse: "Non intéressé", ferme: "Fermé", a_verifier: "À vérifier" };
  const AVANCEMENTS = { a_prospecter: "À prospecter", visite_relance: "Visité, relance à faire",
    relance_attente: "Relancé, en attente", interesse: "Intéressé", rdv_a_organiser: "RDV showroom à organiser",
    rdv_confirme: "RDV showroom confirmé", a_recontacter: "À recontacter plus tard" };
  const RESULTATS_SHOWROOM = [["commande", "Commande réalisée"], ["a_venir", "Intéressé, commande à venir"],
    ["a_recontacter", "À recontacter"], ["pas_de_suite", "Pas de suite"]];
  const ORIGINES = {
    "crm-2026": "CRM interne d'août 2026", "leads-meta": "Formulaire Meta (agence Advertise)",
    "odoo-dormant": "Client Odoo sans réassort", "terrain": "Ajouté sur le terrain",
  };
  const POSTES = [["commercial", "Commercial"], ["depot", "Dépôt"], ["bureau", "Bureau"], ["direction", "Direction"]];

  let vue = lire(CLE_VUE, "v-auj");
  let lundi = lundiDe(localISO());
  let jourChoisi = jourSemaine(localISO());
  let plan = null;                 // { du, au, statuts, cases, rdv }
  let modePlan = "equipe";         // « equipe » ou « showroom » (4/12/2026)
  let showroom = null;             // { du, rdv }
  let equipeDirection = null;

  /* ---------- les dates : des chaînes AAAA-MM-JJ, jamais des instants ---------- */
  function localISO(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function plus(iso, n) {
    return new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  }
  function jourSemaine(iso) { return (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7; }   // lundi = 0
  function lundiDe(iso) { return plus(iso, -jourSemaine(iso)); }
  function libJour(iso, long) {
    return new Date(iso + "T12:00:00Z").toLocaleDateString("fr-BE",
      long ? { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }
           : { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }
  function uneHeureApres(hhmm) {
    const h = Math.min(23, Number(hhmm.slice(0, 2)) + 1);
    return String(h).padStart(2, "0") + hhmm.slice(2);
  }
  function creneauMaintenant() {
    const h = new Date().getHours();
    return h < 13 ? 1 : h < 16 ? 2 : 3;
  }

  /* ---------- petites aides ---------- */
  const moi = () => (etat && etat.moi) || {};
  const estDirection = () => !!moi().direction;
  function membresActifs() {
    const m = (etat && etat.membres) || {};
    return Object.keys(m)
      .filter((id) => typeof m[id] === "object" && m[id].actif !== false)
      .sort((a, b) => (a === moi().id ? -1 : b === moi().id ? 1 : nomDe(a).localeCompare(nomDe(b), "fr")));
  }
  function statuts() { return (plan && plan.statuts && plan.statuts.length) ? plan.statuts : STATUTS_SECOURS; }
  function statutDe(code) { return statuts().find((s) => s.code === code); }
  function caseDe(membreId, jour, n) {
    return plan && plan.cases.find((c) => c.membre_id === membreId && c.jour === jour && Number(c.creneau) === n);
  }
  function rdvDe(membreId, jour) {
    return ((plan && plan.rdv) || []).filter((r) => r.membre_id === membreId && r.jour === jour)
      .sort((a, b) => a.debut.localeCompare(b.debut));
  }
  function nomSalonRdv(r) { return r.salon_nom || r.salon_libre || "Salon"; }
  function adresseRdv(r) { return r.salon_nom ? adr(r.salon_adresse, r.salon_cp, r.salon_ville) : (r.salon_libre || ""); }
  function bouton(texte, classe, action) {
    const b = el("button", classe || "bouton", texte);
    b.addEventListener("click", action);
    return b;
  }
  function lien(texte, href) {
    const a = el("a", null, texte); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a;
  }
  function champ(libelle, input) {
    const f = document.createDocumentFragment();
    const l = el("label", "ch", libelle); f.appendChild(l); f.appendChild(input); return f;
  }
  function entree(type, valeur, attrs) {
    const i = document.createElement(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") i.type = type;
    if (valeur != null) i.value = valeur;
    for (const k in attrs || {}) i.setAttribute(k, attrs[k]);
    return i;
  }
  function liste(options, valeur) {
    const s = document.createElement("select");
    for (const [v, t] of options) {
      const o = document.createElement("option"); o.value = v; o.textContent = t;
      if (v === valeur) o.selected = true; s.appendChild(o);
    }
    return s;
  }
  /** Les régions d'un membre : des cases à cocher, plusieurs possibles,
   *  remplies depuis le catalogue. Aucun nom de personne n'y figure. */
  function listeRegions(valeur) {
    const choisies = String(valeur || "").split("|").map((x) => x.trim()).filter(Boolean);
    const boite = document.createElement("div");
    boite.className = "choix-regions";
    const ajouter = (v) => {
      const l = document.createElement("label");
      const c = document.createElement("input"); c.type = "checkbox"; c.value = v; c.checked = choisies.indexOf(v) >= 0;
      l.appendChild(c); l.appendChild(document.createTextNode(window.nomRegion(v)));
      boite.appendChild(l);
    };
    for (const v of choisies) ajouter(v);
    fetch("/api/carnet?partie=catalogue").then((r) => r.json()).then((d) => {
      for (const x of (d.secteurs || [])) if (choisies.indexOf(x.secteur) < 0) ajouter(x.secteur);
    }).catch(() => {});
    boite.valeurs = () => [...boite.querySelectorAll("input:checked")].map((c) => c.value);
    return boite;
  }
  /** Construit la feuille générique et l'ouvre. */
  function feuille(titre, sous, contenu) {
    const f = $("gen");
    f.textContent = "";
    f.appendChild(el("div", "poignee"));
    f.appendChild(el("h3", null, titre));
    if (sous) f.appendChild(el("div", "sous", sous));
    for (const c of contenu) if (c) f.appendChild(c);
    f.appendChild(bouton("Fermer", "secondaire", fermerTout));
    ouvrir("gen");
    return f;
  }
  /** Un geste qui part tout de suite, ou attend le réseau. */
  async function envoyer(action) {
    try {
      const r = await poster(action);
      if (!r.ok && r.statut >= 500) { enfiler(action); return { ok: true, attente: true }; }
      return r;
    } catch (e) {
      if (e && e.message === "session") return { ok: false };
      enfiler(action);
      return { ok: true, attente: true };
    }
  }

  /* ---------- le planning en mémoire ---------- */
  async function chargerPlan(du, au, silencieux) {
    const cle = CLE_PLAN + du + "." + au;
    const cache = lire(cle, null);
    if (cache && (!plan || plan.du !== du || plan.au !== au)) { plan = cache; dessinerVue(); }
    try {
      const r = await fetch(API + "?partie=planning&du=" + du + "&au=" + au, { headers: { accept: "application/json" } });
      const d = await r.json();
      if (d.ok) {
        plan = d; ecrire(cle, d);
        if (!silencieux || vue === "v-auj" || vue === "v-plan") dessinerVue();
      }
    } catch (e) { /* hors réseau : on garde le cache */ }
  }
  /** La fenêtre utile : la semaine affichée, ou cette semaine et la suivante. */
  function fenetre() {
    if (vue === "v-plan") return [lundi, plus(lundi, 6)];
    const l = lundiDe(localISO());
    return [l, plus(l, 13)];
  }
  function rafraichirPlan(silencieux) { const [du, au] = fenetre(); return chargerPlan(du, au, silencieux); }

  /* ---------- les onglets ---------- */
  function montrer(id) {
    if (id === "v-tour" && moi().poste === "depot") id = "v-auj";
    vue = id; ecrire(CLE_VUE, id);
    for (const v of document.querySelectorAll(".vue")) v.classList.toggle("active", v.id === id);
    for (const b of document.querySelectorAll("#onglets button")) b.setAttribute("aria-current", b.dataset.v === id ? "true" : "false");
    const s = $(id);
    $("h-secteur").textContent = s ? s.dataset.titre : "";
    document.body.classList.toggle("en-tournee", id === "v-tour");
    if (id === "v-tour" && window.montrerTournee) window.montrerTournee();
    window.scrollTo(0, 0);
    dessinerVue();
    if (id === "v-auj" || id === "v-plan") rafraichirPlan(true);
  }
  for (const b of document.querySelectorAll("#onglets button")) b.addEventListener("click", () => montrer(b.dataset.v));

  function dessinerVue() {
    if (!etat || !etat.moi) return;
    $("o-tour").classList.toggle("cache", moi().poste === "depot");
    if ($(vue)) $("h-secteur").textContent = $(vue).dataset.titre;
    if (vue === "v-auj") dessinerAujourdhui();
    else if (vue === "v-plan") dessinerPlanning();
    else if (vue === "v-salons") dessinerSalons();
    else if (vue === "v-plus") dessinerPlus();
  }

  /* =================================================================
     AUJOURD'HUI
     ================================================================= */
  function dessinerAujourdhui() {
    const v = $("v-auj");
    v.textContent = "";
    const ajd = localISO();
    const m = moi();

    const tete = el("div", "bloc");
    tete.appendChild(el("div", "titre-jour", "Bonjour " + String(m.nom || "").split(" ")[0]));
    tete.appendChild(el("div", "sous-titre", libJour(ajd, true) +
      (m.secteur ? " · " + window.nomRegion(m.secteur) : "")));
    v.appendChild(tete);

    /* Les avis : nouveaux salons dans ma région, salons qu'on m'a confiés. */
    if (etat.avis > 0) {
      const ba = el("div", "bloc avis");
      ba.appendChild(el("h2", null, etat.avis > 1 ? etat.avis + " nouveautés pour toi" : "1 nouveauté pour toi"));
      const zone = el("div"); ba.appendChild(zone);
      v.appendChild(ba);
      chargerAvis(zone);
    }

    /* La semaine prochaine vide, dès le vendredi. */
    const js = new Date().getDay();
    if (plan && (js === 5 || js === 6 || js === 0)) {
      const l2 = plus(lundiDe(ajd), 7);
      const vide = !plan.cases.some((c) => c.membre_id === m.id && c.jour >= l2 && c.jour <= plus(l2, 6));
      if (vide && plan.au >= plus(l2, 6)) {
        const b = el("div", "bandeau", "Ta semaine prochaine est encore vide. Pose-la en une minute : ");
        const a = el("a", null, "ouvrir le planning"); a.href = "#";
        a.addEventListener("click", (e) => { e.preventDefault(); lundi = l2; jourChoisi = 0; montrer("v-plan"); });
        b.appendChild(a); v.appendChild(b);
      }
    }

    /* Ma journée */
    const b1 = el("div", "bloc");
    b1.appendChild(el("h2", null, "Ma journée"));
    const cr = el("div", "creneaux");
    for (const c of CRENEAUX) {
      const k = caseDe(m.id, ajd, c.n);
      const st = k && statutDe(k.statut);
      const t = el("button", "creneau");
      if (st) { t.style.background = st.couleur; t.style.color = "#101010"; t.style.borderColor = st.couleur; }
      t.appendChild(el("span", "h", c.libelle));
      t.appendChild(el("span", "s", st ? st.libelle : "À poser"));
      t.addEventListener("click", () => choisirStatut(m.id, ajd, c.n));
      cr.appendChild(t);
    }
    b1.appendChild(cr);
    v.appendChild(b1);

    /* Mes rendez-vous */
    const b2 = el("div", "bloc");
    const mesRdv = rdvDe(m.id, ajd);
    b2.appendChild(el("h2", null, "Mes rendez-vous"));
    if (!plan) b2.appendChild(el("div", "vide", "Chargement…"));
    else if (!mesRdv.length) b2.appendChild(el("div", "sous-titre", "Aucun rendez-vous aujourd'hui."));
    for (const r of mesRdv) b2.appendChild(ligneRdv(r));
    b2.appendChild(bouton("+ Rendez-vous", "bouton", () => ouvrirRdv({ jour: ajd })));
    v.appendChild(b2);

    /* Relances */
    const toutes = (etat.relances || []);
    const miennes = toutes.filter((r) => r.par === m.id);
    const b3 = el("div", "bloc");
    b3.appendChild(el("h2", null, "Mes relances"));
    const h = b3.lastChild;
    if (toutes.length > miennes.length) {
      const a = el("a", null, (toutes.length - miennes.length) + " à rappeler pour l'équipe ›");
      a.href = "#"; a.style.cssText = "margin-left:8px;font-family:Manrope;font-style:normal;font-weight:600;text-transform:none;font-size:12px;color:var(--orange)";
      a.addEventListener("click", (e) => { e.preventDefault(); filtreSalons = "arappeler"; delete $("v-salons").dataset.pret; montrer("v-salons"); });
      h.appendChild(a);
    }
    if (!miennes.length) b3.appendChild(el("div", "sous-titre", "Aucune relance due."));
    for (const r of miennes.slice(0, 30)) {
      const l = el("button", "ligne");
      l.appendChild(el("span", "heure", r.relance.slice(8, 10) + "/" + r.relance.slice(5, 7)));
      const g = el("div", "g");
      g.appendChild(el("div", "t", r.nom));
      g.appendChild(el("div", "d", [adr(r.adresse, r.cp, r.ville), r.note].filter(Boolean).join(" — ")));
      l.appendChild(g);
      l.addEventListener("click", () => ouvrirFiche(versArret({ id: r.salon, nom: r.nom, adresse: r.adresse, cp: r.cp, ville: r.ville, tel: r.tel })));
      b3.appendChild(avecRappel(l, { id: r.salon, nom: r.nom, tel: r.tel }));
    }
    v.appendChild(b3);

    /* L'équipe maintenant */
    const b4 = el("div", "bloc");
    b4.appendChild(el("h2", null, "L'équipe maintenant"));
    const g = el("div", "equipe-now");
    const n = creneauMaintenant();
    const hm = new Date().toTimeString().slice(0, 5);
    for (const id of membresActifs()) {
      if (id === m.id) continue;
      const k = caseDe(id, ajd, n);
      const st = k && statutDe(k.statut);
      const enRdv = rdvDe(id, ajd).find((r) => r.debut <= hm && hm < (r.fin || uneHeureApres(r.debut)));
      const p = el("div", "p");
      const pt = el("span", "point"); if (st) pt.style.background = st.couleur;
      p.appendChild(pt);
      p.appendChild(el("span", null, nomDe(id) + " · " + (enRdv ? "RDV " + nomSalonRdv(enRdv) : st ? st.libelle : "—")));
      g.appendChild(p);
    }
    b4.appendChild(g);
    v.appendChild(b4);
  }

  /* ---------- « Rappelé » : sortir un salon de la liste en un geste ----------
   * Une ligne de rappel porte son bouton. Le résultat de l'appel s'écrit comme
   * un passage (journal, fiche) ; la relance est effacée, ou reportée à la
   * date choisie : dans les deux cas le salon quitte la liste du jour. */
  /* Les 6 résultats d'une relance (cahier des charges du 4/12/2026) :
   * [code, libellé, jours avant de rappeler (0 = pas de rappel)]. */
  const ISSUES = [
    ["pas_reponse", "Pas de réponse", 3],
    ["interesse", "Intéressé", 0],
    ["commande_envisagee", "Commande envisagée", 3],
    ["rdv_showroom", "Veut venir au showroom", 0],
    ["pas_interesse", "Pas intéressé", 0],
    ["nouvelle_relance", "Rappeler plus tard", 7],
  ];
  /* ---------- Le tri : retirer d'un geste, avec un motif, et pouvoir annuler ---------- */
  const MOTIFS = { ferme: "Fermé", pas_interesse: "Pas intéressé", doublon: "Doublon",
                   injoignable: "Injoignable", hors_cible: "Pas un salon", autre: "Autre" };
  /** Les motifs en boutons ; un appui retire le salon. */
  function choixMotif(salon, apres) {
    const grille = el("div", "statuts motifs");
    for (const [code, lib] of Object.entries(MOTIFS)) {
      const b = el("button", null, lib);
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        const x = await envoyer({ action: "retrait", id: salon.id, motif: code });
        if (!x.ok) return alerte(x);
        delete noms[salon.id];
        etat.relances = (etat.relances || []).filter((r) => r.salon !== salon.id);
        annonceRetrait(salon);
        if (apres) apres();
      });
      grille.appendChild(b);
    }
    return grille;
  }
  /** « Retiré — Annuler » pendant dix secondes. */
  function annonceRetrait(salon) {
    let barre = document.getElementById("annonce-retrait");
    if (barre) barre.remove();
    barre = el("div", "annonce"); barre.id = "annonce-retrait";
    barre.appendChild(el("span", null, salon.nom + " retiré de la liste."));
    const b = el("button", null, "Annuler");
    b.addEventListener("click", async () => {
      const x = await envoyer({ action: "salon-remettre", id: salon.id });
      barre.remove();
      if (!x.ok) return alerte(x);
      if (window.salonsAChanger) window.salonsAChanger();
    });
    barre.appendChild(b);
    document.body.appendChild(barre);
    setTimeout(() => barre.remove(), 10000);
  }
  /** Une ligne de la pile « À trier » : Garder, ou Retirer (avec motif). */
  function avecTri(ligneEl, salon) {
    const r = el("div", "rang-rappel rang-tri");
    r.appendChild(ligneEl);
    if (salon.tel) {
      const t = el("a", "bouton-rappel tel", "☎"); t.href = "tel:" + String(salon.tel).replace(/\s/g, "");
      t.title = "Appeler"; r.appendChild(t);
    }
    const garder = el("button", "bouton-rappel", "Garder");
    garder.addEventListener("click", async (e) => {
      e.stopPropagation();
      const x = await envoyer({ action: "salon-garder", id: salon.id });
      if (!x.ok) return alerte(x);
      r.remove();
    });
    const retirer = el("button", "bouton-rappel retirer-tri", "Retirer");
    retirer.addEventListener("click", (e) => {
      e.stopPropagation();
      const deja = r.querySelector(".motifs");
      if (deja) { deja.remove(); return; }
      r.appendChild(choixMotif(salon, () => r.remove()));
    });
    r.appendChild(garder); r.appendChild(retirer);
    return r;
  }

  function avecRappel(ligneEl, salon, apres) {
    const r = el("div", "rang-rappel");
    r.appendChild(ligneEl);
    if (salon.tel) {
      const t = el("a", "bouton-rappel tel", "☎"); t.href = "tel:" + String(salon.tel).replace(/\s/g, "");
      t.title = "Appeler"; r.appendChild(t);
    }
    const b = el("button", "bouton-rappel", "Rappelé");
    b.addEventListener("click", (e) => { e.stopPropagation(); ficheRappel(salon, apres); });
    r.appendChild(b);
    return r;
  }
  function ficheRappel(salon, apres) {
    let issue = ISSUES[0];
    const grille = el("div", "statuts");
    const date = entree("date", "");
    const libDate = el("label", "ch", "Rappeler le");
    const note = entree("textarea", "", { placeholder: "Ce qu'il a dit, ce qu'il va commander…" });
    const majDate = () => {
      const montrer = issue[2] > 0;
      date.classList.toggle("cache", !montrer); libDate.classList.toggle("cache", !montrer);
      if (montrer && !date.value) date.value = plus(localISO(), issue[2]);
      if (!montrer) date.value = "";
    };
    for (const x of ISSUES) {
      const b = el("button", null, x[1]);
      b.setAttribute("aria-pressed", x === issue ? "true" : "false");
      b.addEventListener("click", () => {
        issue = x; date.value = "";
        for (const o of grille.children) o.setAttribute("aria-pressed", "false");
        b.setAttribute("aria-pressed", "true"); majDate();
      });
      grille.appendChild(b);
    }
    majDate();
    const msg = el("div", "msg");
    const ok = bouton("Enregistrer", "valider", async () => {
      const x = await envoyer({ action: "relance-resultat", salon: salon.id, resultat: issue[0], note: note.value.trim(), relance: issue[2] > 0 ? date.value : "" });
      if (!x.ok) { if (x.statut === 403) return alerte(x); msg.textContent = "Pas enregistré."; msg.className = "msg ko"; return; }
      const relance = (x.d && x.d.relance) || "";
      etat.relances = (etat.relances || []).filter((r) => r.salon !== salon.id);
      if (relance) etat.relances.push({ salon: salon.id, relance, par: moi().id });
      fermerTout(); dessinerVue();
      delete $("v-salons").dataset.pret;
      if (apres) apres();
      if (issue[0] === "rdv_showroom") setTimeout(() => ouvrirShowroom({ salon }), 250);
    });
    feuille("Rappelé : " + salon.nom, "Tout reste dans son historique.",
      [el("label", "ch", "Résultat de l'appel"), grille, libDate, date, champ("Note", note), msg, ok]);
  }

  async function chargerAvis(zone) {
    try {
      const d = await (await fetch(API + "?partie=notifs")).json();
      if (!d.ok) return;
      zone.textContent = "";
      const nonLus = d.notifs.filter((n) => !n.lu_le);
      for (const n of nonLus.slice(0, 15)) {
        const l = el("button", "ligne");
        const g = el("div", "g");
        g.appendChild(el("div", "t", (n.salon_nom || "Salon") + (n.salon_ville ? " · " + n.salon_ville : "")));
        g.appendChild(el("div", "d", [n.texte, n.par && n.par !== moi().id ? "par " + nomDe(n.par) : "", jolieDate(n.cree_le)].filter(Boolean).join(" · ")));
        l.appendChild(g);
        if (n.salon_id) l.addEventListener("click", () => ouvrirFiche({ i: n.salon_id, n: n.salon_nom || "Salon", cp: n.salon_cp, v: n.salon_ville, q: adr("", n.salon_cp, n.salon_ville) }));
        zone.appendChild(l);
      }
      zone.appendChild(bouton("C'est vu", "bouton leger", async () => {
        etat.avis = 0; badgeAvis(); dessinerVue();
        try { await poster({ action: "avis-lus", ids: nonLus.map((n) => n.id) }); } catch (e) {}
      }));
    } catch (e) { zone.textContent = ""; zone.appendChild(el("div", "sous-titre", "Les nouveautés se lisent avec du réseau.")); }
  }
  function badgeAvis() {
    const b = document.querySelector('#onglets button[data-v="v-auj"]');
    if (!b) return;
    let x = b.querySelector(".badge-avis");
    if (etat && etat.avis > 0) {
      if (!x) { x = el("span", "badge-avis"); b.appendChild(x); }
      x.textContent = String(etat.avis);
    } else if (x) x.remove();
  }

  function ligneRdv(r, avecNom) {
    const l = el("button", "ligne");
    l.appendChild(el("span", "heure", r.debut));
    const g = el("div", "g");
    g.appendChild(el("div", "t", (avecNom ? nomDe(r.membre_id) + " · " : "") + nomSalonRdv(r)));
    const objet = (OBJETS.find((o) => o[0] === r.objet) || [, ""])[1];
    const res = r.resultat ? (RESULTATS.find((x) => x[0] === r.resultat) || [, ""])[1] : "";
    g.appendChild(el("div", "d", [adresseRdv(r), objet, res && "✓ " + res].filter(Boolean).join(" · ")));
    l.appendChild(g);
    l.addEventListener("click", () => ficheRdv(r));
    return l;
  }

  /* =================================================================
     PLANNING
     ================================================================= */
  function large() { return window.matchMedia("(min-width: 900px)").matches; }

  function dessinerPlanning() {
    const v = $("v-plan");
    v.textContent = "";
    const nav = el("div", "semaine-nav");
    nav.appendChild(bouton("‹", "fleche", () => { lundi = plus(lundi, -7); rafraichirPlan(); dessinerPlanning(); }));
    const court = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });
    nav.appendChild(el("div", "lib", court(lundi) + " – " + court(plus(lundi, 6))));
    if (lundi !== lundiDe(localISO())) {
      nav.appendChild(bouton("Auj.", "fleche", () => { lundi = lundiDe(localISO()); jourChoisi = jourSemaine(localISO()); rafraichirPlan(); dessinerPlanning(); }));
    }
    nav.appendChild(bouton("›", "fleche", () => { lundi = plus(lundi, 7); rafraichirPlan(); dessinerPlanning(); }));
    v.appendChild(nav);
    const bascule = el("div", "puces bascule-plan");
    for (const [code, lib] of [["equipe", "Équipe"], ["showroom", "Showroom"]]) {
      const b = el("button", null, lib);
      b.setAttribute("aria-current", code === modePlan ? "true" : "false");
      b.addEventListener("click", () => { modePlan = code; dessinerPlanning(); });
      bascule.appendChild(b);
    }
    v.appendChild(bascule);
    if (modePlan === "showroom") return dessinerShowroom(v);

    const jours = Array.from({ length: 7 }, (_, i) => plus(lundi, i));
    const pret = plan && plan.du === lundi;
    if (!pret) { v.appendChild(el("div", "vide", "Chargement de la semaine…")); return; }

    if (large()) v.appendChild(tableSemaine(jours));
    else {
      const puces = el("div", "puces");
      jours.forEach((j, i) => {
        const b = el("button", null, libJour(j));
        b.setAttribute("aria-current", i === jourChoisi ? "true" : "false");
        b.addEventListener("click", () => { jourChoisi = i; dessinerPlanning(); });
        puces.appendChild(b);
      });
      v.appendChild(puces);
      const jour = jours[jourChoisi] || jours[0];
      for (const id of membresActifs()) v.appendChild(blocMembreJour(id, jour));
    }

    const leg = el("div", "legende");
    for (const s of statuts()) { const x = el("span", null, s.libelle); x.style.background = s.couleur; leg.appendChild(x); }
    v.appendChild(leg);

    const actions = el("div", "bloc");
    actions.appendChild(bouton("+ Rendez-vous", "bouton", () => ouvrirRdv({ jour: large() ? localISO() : jours[jourChoisi] })));
    actions.appendChild(bouton("Recopier ma semaine précédente", "bouton leger", recopierSemaine));
    v.appendChild(actions);
  }

  function boutonCase(id, jour, n, court) {
    const k = caseDe(id, jour, n);
    const st = k && statutDe(k.statut);
    const b = el("button", "case" + (st ? " pleine" : ""), st ? st.libelle : (court ? "" : CRENEAUX[n - 1].court));
    if (st) { b.style.background = st.couleur; b.style.borderColor = st.couleur; }
    b.title = nomDe(id) + " · " + libJour(jour) + " · " + CRENEAUX[n - 1].libelle + (k ? " · posé par " + nomDe(k.maj_par) : "");
    const modifiable = id === moi().id || estDirection();
    if (modifiable) b.addEventListener("click", () => choisirStatut(id, jour, n));
    else b.style.cursor = "default";
    return b;
  }

  function blocMembreJour(id, jour) {
    const m = etat.membres[id] || {};
    const b = el("div", "membre-jour");
    const n = el("div", "n");
    const pt = el("span", "point"); if (m.couleur) pt.style.background = m.couleur;
    n.appendChild(pt);
    n.appendChild(el("span", null, nomDe(id) + (id === moi().id ? " (moi)" : "")));
    const poste = POSTES.find((p) => p[0] === m.poste);
    if (poste) n.appendChild(el("small", null, poste[1]));
    b.appendChild(n);
    const c = el("div", "cases");
    for (const cr of CRENEAUX) c.appendChild(boutonCase(id, jour, cr.n));
    b.appendChild(c);
    for (const r of rdvDe(id, jour)) {
      const x = el("div", "rdv-mini");
      x.appendChild(el("b", null, r.debut));
      x.appendChild(el("span", null, nomSalonRdv(r)));
      x.style.cursor = "pointer";
      x.addEventListener("click", () => ficheRdv(r));
      b.appendChild(x);
    }
    return b;
  }

  function tableSemaine(jours) {
    const boite = el("div", "table-sem");
    const t = el("table");
    const h = el("tr");
    h.appendChild(el("th", "nom", ""));
    for (const j of jours) { const th = el("th", "jour" + (j === localISO() ? " auj" : ""), libJour(j)); th.colSpan = 3; h.appendChild(th); }
    t.appendChild(h);
    for (const id of membresActifs()) {
      const tr = el("tr");
      tr.appendChild(el("td", "nom", nomDe(id)));
      for (const j of jours) for (const cr of CRENEAUX) {
        const td = el("td");
        const b = boutonCase(id, j, cr.n, true);
        const rd = rdvDe(id, j).filter((r) => {
          const h = Number(r.debut.slice(0, 2));
          return cr.n === 1 ? h < 13 : cr.n === 2 ? h >= 13 && h < 16 : h >= 16;
        });
        if (rd.length) {
          b.appendChild(el("div", null, rd.map((r) => r.debut + " " + nomSalonRdv(r)).join(" · ")));
          b.style.fontWeight = "600";
        }
        td.appendChild(b); tr.appendChild(td);
      }
      t.appendChild(tr);
    }
    boite.appendChild(t);
    return boite;
  }

  function choisirStatut(membreId, jour, n) {
    const k = caseDe(membreId, jour, n);
    const grille = el("div", "choix-statut");
    for (const s of statuts()) {
      const b = el("button", null, s.libelle);
      b.style.background = s.couleur;
      if (k && k.statut === s.code) b.style.outline = "3px solid #fff";
      b.addEventListener("click", () => poserCase(membreId, jour, n, s.code));
      grille.appendChild(b);
    }
    feuille(nomDe(membreId) + " · " + libJour(jour), CRENEAUX[n - 1].libelle +
      (k ? " — posé par " + nomDe(k.maj_par) + ", " + jolieDate(k.maj_le) : ""),
      [grille, k ? bouton("Vider ce créneau", "secondaire", () => poserCase(membreId, jour, n, "")) : null]);
  }

  async function poserCase(membreId, jour, n, statut) {
    fermerTout();
    if (plan) {
      plan.cases = plan.cases.filter((c) => !(c.membre_id === membreId && c.jour === jour && Number(c.creneau) === n));
      if (statut) plan.cases.push({ membre_id: membreId, jour, creneau: n, statut, maj_par: moi().id, maj_le: new Date().toISOString() });
      dessinerVue();
    }
    const r = await envoyer({ action: "planning", membre_id: membreId, jour, creneau: n, statut });
    if (!r.ok) alerte(r);
    else if (!r.attente) rafraichirPlan(true);
  }

  async function recopierSemaine() {
    const r = await envoyer({ action: "planning-recopier", du: plus(lundi, -7), vers: lundi });
    if (!r.ok) return alerte(r);
    await rafraichirPlan();
    const n = r.d && r.d.copiees;
    feuille("Semaine recopiée", n == null ? "Elle partira dès que le réseau revient."
      : n ? n + " créneau(x) posé(s). Ce qui était déjà rempli n'a pas bougé." : "Rien à recopier : la semaine précédente est vide, ou celle-ci est déjà pleine.", []);
  }

  function alerte(r) {
    const msg = (r && r.d && (r.d.message || r.d.erreur)) || "Le geste n'est pas passé.";
    feuille("Pas enregistré", msg, []);
  }
  window.alerteCarnet = alerte;

  /* =================================================================
     RENDEZ-VOUS
     ================================================================= */
  function ouvrirRdv(pref) {
    pref = pref || {};
    let salon = pref.salon || null;   // { id, nom, adresse, cp, ville }
    const jour = entree("date", pref.jour || localISO());
    const debut = entree("time", "10:00", { step: "300" });
    const fin = entree("time", "", { step: "300" });
    const recherche = entree("text", salon ? salon.nom : "", { placeholder: "Nom, ville ou code postal", autocomplete: "off" });
    const choix = el("div", "resultats");
    const objet = liste(OBJETS, "presentation");
    const note = entree("textarea", "", { placeholder: "Ce qu'on vient présenter, qui on voit…" });
    const qui = estDirection() ? liste(membresActifs().map((id) => [id, nomDe(id)]), pref.membre_id || moi().id) : null;
    const msg = el("div", "msg");
    let minuterie = null;

    recherche.addEventListener("input", () => {
      salon = null;
      clearTimeout(minuterie);
      minuterie = setTimeout(async () => {
        choix.textContent = "";
        const q = recherche.value.trim();
        if (q.length < 2) return;
        const res = await chercherSalons(q, "");
        for (const s of res.slice(0, 8)) {
          const l = el("button", "ligne");
          const g = el("div", "g");
          g.appendChild(el("div", "t", s.nom));
          g.appendChild(el("div", "d", adr(s.adresse, s.cp, s.ville)));
          l.appendChild(g);
          l.addEventListener("click", () => { salon = s; recherche.value = s.nom; choix.textContent = ""; });
          choix.appendChild(l);
        }
        if (!res.length) choix.appendChild(el("div", "sous-titre", "Pas dans la base : le nom tapé sera gardé tel quel."));
      }, 300);
    });

    const ok = bouton("Placer le rendez-vous", "valider", async () => {
      const action = {
        action: "rdv-ajout", jour: jour.value, debut: debut.value, fin: fin.value || "",
        objet: objet.value, note: note.value,
        salon_id: salon ? salon.id : "", salon_libre: salon ? "" : recherche.value.trim(),
      };
      if (qui) action.membre_id = qui.value;
      if (!action.salon_id && !action.salon_libre) { msg.textContent = "Quel salon ?"; msg.className = "msg ko"; return; }
      ok.disabled = true;
      const r = await envoyer(action);
      ok.disabled = false;
      if (!r.ok) { msg.textContent = (r.d && (r.d.erreur || r.d.message)) || "Pas enregistré."; msg.className = "msg ko"; return; }
      if (plan) {
        plan.rdv.push({ id: (r.d && r.d.id) || "tmp" + Date.now(), membre_id: action.membre_id || moi().id,
          salon_id: action.salon_id || null, salon_libre: action.salon_libre || null,
          salon_nom: salon ? salon.nom : null, salon_adresse: salon ? salon.adresse : null,
          salon_cp: salon ? salon.cp : null, salon_ville: salon ? salon.ville : null, salon_tel: salon ? salon.tel : null,
          jour: action.jour, debut: action.debut, fin: action.fin, objet: action.objet, note: action.note });
      }
      fermerTout(); dessinerVue();
      if (!r.attente) rafraichirPlan(true);
    });

    const heures = el("div", "rang");
    const d1 = el("div"); d1.appendChild(champ("Début", debut));
    const d2 = el("div"); d2.appendChild(champ("Fin (facultatif)", fin));
    heures.appendChild(d1); heures.appendChild(d2);
    feuille("Nouveau rendez-vous", "Visible par toute l'équipe dans le planning.", [
      qui ? champ("Pour", qui) : null,
      champ("Salon", recherche), choix,
      champ("Jour", jour), heures,
      champ("Objet", objet), champ("Note", note), msg, ok,
    ]);
  }

  /* =================================================================
     SHOWROOM (cahier des charges du 4/12/2026, version simple)
     Toute l'équipe pose un rendez-vous ; qui reçoit reste « à définir »
     tant que personne ne s'en charge. Le salon garde son propriétaire.
     ================================================================= */
  async function chargerShowroom() {
    const du = lundi, au = plus(lundi, 6);
    try {
      const d = await (await fetch(API + "?partie=showroom&du=" + du + "&au=" + au)).json();
      if (d.ok) { showroom = { du, rdv: d.rdv }; if (vue === "v-plan" && modePlan === "showroom") dessinerPlanning(); }
    } catch (e) {}
  }
  function dessinerShowroom(v) {
    if (!showroom || showroom.du !== lundi) {
      v.appendChild(el("div", "vide", "Chargement du showroom…"));
      chargerShowroom();
      return;
    }
    const jours = Array.from({ length: 7 }, (_, i) => plus(lundi, i));
    let rien = true;
    const zone = el("div", "resultats");
    v.appendChild(zone);
    for (const j of jours) {
      const du_jour = showroom.rdv.filter((r) => r.jour === j);
      if (!du_jour.length) continue;
      rien = false;
      zone.appendChild(el("div", "sous-titre jour-showroom", libJour(j, true)));
      for (const r of du_jour) {
        const l = el("button", "ligne");
        const pt = el("span", "point");
        pt.style.background = r.venu === 0 ? "#3a3a3a" : r.resultat ? "var(--orange)" : "#555";
        l.appendChild(pt);
        const g = el("div", "g");
        g.appendChild(el("div", "t", r.debut + " · " + nomSalonRdv(r)));
        g.appendChild(el("div", "d", [
          r.proprietaire ? "salon de " + nomDe(r.proprietaire) : r.salon_id ? "salon sans propriétaire" : "",
          "accueil : " + (r.accueil_id ? nomDe(r.accueil_id) : "à définir"),
          r.venu === 0 ? "pas venu" : r.resultat ? (RESULTATS_SHOWROOM.find((x) => x[0] === r.resultat) || [, r.resultat])[1] : "",
        ].filter(Boolean).join(" · ")));
        l.appendChild(g);
        l.addEventListener("click", () => ficheShowroom(r));
        zone.appendChild(l);
      }
    }
    if (rien) zone.appendChild(el("div", "vide", "Aucun rendez-vous au showroom cette semaine."));
    const actions = el("div", "bloc");
    actions.appendChild(bouton("+ Rendez-vous showroom", "bouton", () => ouvrirShowroom({ jour: jours[jourChoisi] || localISO() })));
    v.appendChild(actions);
  }
  function listeAccueil(valeur) {
    return liste([["", "À définir"]].concat(membresActifs().map((id) => [id, nomDe(id)])), valeur || "");
  }
  function ouvrirShowroom(pref) {
    pref = pref || {};
    let salon = pref.salon || null;
    const jour = entree("date", pref.jour || localISO());
    const debut = entree("time", "14:00", { step: "300" });
    const recherche = entree("text", salon ? salon.nom : "", { placeholder: "Nom, ville ou code postal", autocomplete: "off" });
    const choix = el("div", "resultats");
    const accueil = listeAccueil("");
    const note = entree("textarea", "", { placeholder: "Ce qu'il veut voir, qui vient…" });
    const msg = el("div", "msg");
    let minuterie = null;
    recherche.addEventListener("input", () => {
      salon = null;
      clearTimeout(minuterie);
      minuterie = setTimeout(async () => {
        choix.textContent = "";
        const q = recherche.value.trim();
        if (q.length < 2) return;
        const res = await chercherSalons(q, "");
        for (const s of res.slice(0, 8)) {
          const l = el("button", "ligne");
          const g = el("div", "g");
          g.appendChild(el("div", "t", s.nom));
          g.appendChild(el("div", "d", [adr(s.adresse, s.cp, s.ville), s.suivi_par ? "salon de " + nomDe(s.suivi_par) : ""].filter(Boolean).join(" · ")));
          l.appendChild(g);
          l.addEventListener("click", () => { salon = s; recherche.value = s.nom; choix.textContent = ""; });
          choix.appendChild(l);
        }
        if (!res.length) choix.appendChild(el("div", "sous-titre", "Pas dans la base : le nom tapé sera gardé tel quel."));
      }, 300);
    });
    const ok = bouton("Poser le rendez-vous", "valider", async () => {
      const action = { action: "showroom-ajout", jour: jour.value, debut: debut.value, accueil_id: accueil.value, note: note.value,
        salon_id: salon ? salon.id : "", salon_libre: salon ? "" : recherche.value.trim() };
      if (!action.salon_id && !action.salon_libre) { msg.textContent = "Quel salon vient ?"; msg.className = "msg ko"; return; }
      ok.disabled = true;
      const r = await envoyer(action);
      ok.disabled = false;
      if (!r.ok) { msg.textContent = (r.d && (r.d.erreur || r.d.message)) || "Pas enregistré."; msg.className = "msg ko"; return; }
      showroom = null; modePlan = "showroom";
      fermerTout();
      if (vue === "v-plan") dessinerPlanning();
    });
    feuille("Rendez-vous au showroom", "Visible par toute l'équipe. Qui reçoit peut rester à définir.", [
      champ("Salon", recherche), choix, champ("Jour", jour), champ("Heure", debut),
      champ("Qui reçoit", accueil), champ("Note", note), msg, ok,
    ]);
  }
  function ficheShowroom(r) {
    const contenu = [];
    const rapide = el("div", "rapide");
    if (r.salon_tel) { const a = el("a", null, "Appeler"); a.href = "tel:" + r.salon_tel.replace(/\s/g, ""); rapide.appendChild(a); }
    if (r.salon_id) rapide.appendChild(bouton("Fiche du salon", "bouton leger", () => {
      fermerTout();
      setTimeout(() => ouvrirFiche({ i: r.salon_id, n: r.salon_nom, a: r.salon_adresse, cp: r.salon_cp, v: r.salon_ville, t: r.salon_tel || "",
        q: adr(r.salon_adresse, r.salon_cp, r.salon_ville) }), 250);
    }));
    contenu.push(rapide);
    if (r.note) contenu.push(el("div", "note", r.note));
    const accueil = listeAccueil(r.accueil_id);
    accueil.addEventListener("change", async () => {
      const x = await envoyer({ action: "showroom-modif", id: r.id, accueil_id: accueil.value });
      if (!x.ok) return alerte(x);
      r.accueil_id = accueil.value || null;
    });
    contenu.push(champ("Qui reçoit", accueil));
    /* Venu ou pas, puis le résultat. */
    let venu = r.venu == null ? null : r.venu === 1, res = r.resultat || "";
    const grilleVenu = el("div", "statuts");
    const grilleRes = el("div", "statuts");
    const majRes = () => grilleRes.classList.toggle("cache", venu !== true);
    for (const [val, lib] of [[true, "Venu"], [false, "Pas venu"]]) {
      const b = el("button", null, lib);
      b.setAttribute("aria-pressed", venu === val ? "true" : "false");
      b.addEventListener("click", () => {
        venu = val;
        for (const o of grilleVenu.children) o.setAttribute("aria-pressed", "false");
        b.setAttribute("aria-pressed", "true"); majRes();
      });
      grilleVenu.appendChild(b);
    }
    for (const [code, lib] of RESULTATS_SHOWROOM) {
      const b = el("button", null, lib);
      b.setAttribute("aria-pressed", code === res ? "true" : "false");
      b.addEventListener("click", () => {
        res = code;
        for (const o of grilleRes.children) o.setAttribute("aria-pressed", "false");
        b.setAttribute("aria-pressed", "true");
      });
      grilleRes.appendChild(b);
    }
    majRes();
    const note = entree("textarea", "", { placeholder: "Ce qu'il a pris, ce qu'il veut…" });
    const msg = el("div", "msg");
    contenu.push(el("label", "ch", "Comment ça s'est passé"), grilleVenu, grilleRes, champ("Note", note), msg);
    contenu.push(bouton("Enregistrer", "valider", async () => {
      if (venu === null) { msg.textContent = "Venu ou pas venu ?"; msg.className = "msg ko"; return; }
      if (venu && !res) { msg.textContent = "Choisis un résultat."; msg.className = "msg ko"; return; }
      const x = await envoyer({ action: "showroom-resultat", id: r.id, venu, resultat: venu ? res : "", note: note.value });
      if (!x.ok) return alerte(x);
      showroom = null; fermerTout(); if (vue === "v-plan") dessinerPlanning();
    }));
    /* Déplacer, annuler. */
    const jour = entree("date", r.jour), heure = entree("time", r.debut, { step: "300" });
    const rang = el("div", "rang");
    const d1 = el("div"); d1.appendChild(champ("Jour", jour));
    const d2 = el("div"); d2.appendChild(champ("Heure", heure));
    rang.appendChild(d1); rang.appendChild(d2);
    contenu.push(el("label", "ch", "Déplacer"), rang, bouton("Déplacer", "bouton leger", async () => {
      const x = await envoyer({ action: "showroom-modif", id: r.id, jour: jour.value, debut: heure.value });
      if (!x.ok) return alerte(x);
      showroom = null; fermerTout(); if (vue === "v-plan") dessinerPlanning();
    }));
    let confirmer = false;
    const annuler = bouton("Annuler ce rendez-vous", "secondaire", async () => {
      if (!confirmer) { confirmer = true; annuler.textContent = "Confirmer l'annulation"; return; }
      const x = await envoyer({ action: "showroom-annuler", id: r.id });
      if (!x.ok) return alerte(x);
      showroom = null; fermerTout(); if (vue === "v-plan") dessinerPlanning();
    });
    contenu.push(annuler);
    feuille(r.debut + " · " + nomSalonRdv(r), "Showroom · " + libJour(r.jour, true) +
      (r.proprietaire ? " · salon de " + nomDe(r.proprietaire) : ""), contenu);
  }

  function ficheRdv(r) {
    const modifiable = r.membre_id === moi().id || estDirection();
    const contenu = [];
    const rapide = el("div", "rapide");
    const ou = adresseRdv(r);
    if (r.salon_tel) { const a = el("a", null, "Appeler"); a.href = "tel:" + r.salon_tel.replace(/\s/g, ""); rapide.appendChild(a); }
    if (ou) {
      rapide.appendChild(lien("Itinéraire", "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(ou)));
      rapide.appendChild(lien("Waze", "https://waze.com/ul?navigate=yes&q=" + encodeURIComponent(ou)));
    }
    contenu.push(rapide);
    if (r.note) contenu.push(el("div", "note", r.note));
    if (modifiable) {
      let choisi = r.resultat || "";
      const grille = el("div", "statuts");
      for (const [code, lib] of RESULTATS) {
        const b = el("button", null, lib);
        b.setAttribute("aria-pressed", code === choisi ? "true" : "false");
        b.addEventListener("click", () => {
          choisi = code;
          for (const o of grille.children) o.setAttribute("aria-pressed", "false");
          b.setAttribute("aria-pressed", "true");
        });
        grille.appendChild(b);
      }
      const note = entree("textarea", "", { placeholder: "Ce qui s'est dit, ce qu'il a pris…" });
      const relance = entree("date", "");
      const msg = el("div", "msg");
      contenu.push(el("label", "ch", "Comment ça s'est passé"), grille, champ("Note", note), champ("Rappeler le (vide : 2 jours après)", relance), msg);
      contenu.push(bouton("Enregistrer le résultat", "valider", async () => {
        if (!choisi) { msg.textContent = "Choisis un résultat."; msg.className = "msg ko"; return; }
        const x = await envoyer({ action: "rdv-resultat", id: r.id, resultat: choisi, note: note.value, relance: relance.value });
        if (!x.ok) return alerte(x);
        r.resultat = choisi; fermerTout(); dessinerVue(); if (!x.attente) { rafraichirPlan(true); synchro(true); }
      }));
      let confirmer = false;
      const annuler = bouton("Annuler ce rendez-vous", "secondaire", async () => {
        if (!confirmer) { confirmer = true; annuler.textContent = "Confirmer l'annulation"; return; }
        const x = await envoyer({ action: "rdv-archiver", id: r.id });
        if (!x.ok) return alerte(x);
        if (plan) plan.rdv = plan.rdv.filter((y) => y.id !== r.id);
        fermerTout(); dessinerVue();
      });
      contenu.push(annuler);
    }
    feuille(r.debut + (r.fin ? "–" + r.fin : "") + " · " + nomSalonRdv(r),
      nomDe(r.membre_id) + " · " + libJour(r.jour, true) + (ou ? " · " + ou : ""), contenu);
  }

  /* =================================================================
     SALONS
     ================================================================= */
  let filtreSalons = "";
  let termeSalons = "";

  const VUES_SALONS = ["arappeler", "interesses", "leads", "miens", "atrier", "retires", "aattribuer"];
  const MANQUES = [["", "À compléter…"], ["tel", "Sans téléphone"], ["position", "Pas sur la carte"],
                   ["proprietaire", "Sans propriétaire"], ["etape", "Sans avancement"]];
  let manqueSalons = "", situationSalons = "", avancementSalons = "";
  async function chercherSalons(q, filtre) {
    const param = (!filtre ? "" : VUES_SALONS.indexOf(filtre) >= 0 ? "&vue=" + filtre : "&statut=" + filtre) +
      (manqueSalons ? "&manque=" + manqueSalons : "") +
      (situationSalons ? "&situation=" + situationSalons : "") + (avancementSalons ? "&avancement=" + avancementSalons : "");
    try {
      const r = await fetch(API + "?partie=salons&limite=200&q=" + encodeURIComponent(q || "") + param);
      const d = await r.json();
      if (d.ok) return d.salons;
    } catch (e) {}
    /* Hors réseau : ce que le téléphone connaît déjà. */
    const t = String(q || "").toLowerCase();
    return Object.values(noms).filter((s) => !t || (s.n + " " + (s.v || "") + " " + (s.cp || "")).toLowerCase().includes(t))
      .slice(0, 100).map((s) => ({ id: s.i, nom: s.n, adresse: s.a, cp: s.cp, ville: s.v, tel: s.t, statut: s.c ? "client" : "prospect", ca12: s.ca }));
  }
  /** Une ligne de la base, au format des arrêts de la tournée (fiche existante). */
  function versArret(s) {
    return { i: s.id, n: s.nom, a: s.adresse, cp: s.cp, v: s.ville, t: s.tel || "", c: s.statut === "client" ? 1 : 0, ca: s.ca12,
             q: adr(s.adresse, s.cp, s.ville) };
  }

  function dessinerSalons() {
    const v = $("v-salons");
    if (v.dataset.pret) return;      // l'écran garde sa recherche
    v.dataset.pret = "1";
    v.textContent = "";
    const boite = el("div", "recherche");
    const q = entree("search", termeSalons, { placeholder: "Nom, ville, code postal ou téléphone", autocomplete: "off" });
    boite.appendChild(q);
    v.appendChild(boite);
    const puces = el("div", "puces");
    const chips = [["miens", "Mes salons"], ["", "Tous"], ["arappeler", "À rappeler"], ["atrier", "À trier"], ["interesses", "Intéressés"], ["leads", "Leads"],
                   ["client", "Clients"], ["prospect", "Prospects"], ["ne_plus", "Ne plus démarcher"]];
    if (estDirection()) chips.splice(1, 0, ["aattribuer", "À attribuer"], ["doublons", "Doublons"]);
    if (estDirection()) chips.push(["retires", "Retirés"]);
    for (const [code, lib] of chips) {
      const b = el("button", null, lib);
      b.setAttribute("aria-current", code === filtreSalons ? "true" : "false");
      b.addEventListener("click", () => {
        filtreSalons = code;
        for (const o of puces.children) o.setAttribute("aria-current", "false");
        b.setAttribute("aria-current", "true");
        lancer();
      });
      puces.appendChild(b);
    }
    v.appendChild(puces);
    /* Les fiches à compléter, et la sélection multiple de la direction. */
    const outils = el("div", "outils-salons");
    const manque = liste(MANQUES, manqueSalons);
    manque.addEventListener("change", () => { manqueSalons = manque.value; lancer(); });
    outils.appendChild(manque);
    const sit = liste([["", "Situation…"]].concat(Object.entries(SITUATIONS)), situationSalons);
    sit.addEventListener("change", () => { situationSalons = sit.value; lancer(); });
    const ava = liste([["", "Avancement…"]].concat(Object.entries(AVANCEMENTS)), avancementSalons);
    ava.addEventListener("change", () => { avancementSalons = ava.value; lancer(); });
    outils.appendChild(sit); outils.appendChild(ava);
    let selection = null;            // null : pas en mode sélection ; sinon Set d'identifiants
    if (estDirection()) {
      outils.appendChild(bouton("Sélectionner", "bouton leger", () => {
        selection = selection ? null : new Set(); lancer();
      }));
    }
    v.appendChild(outils);
    const res = el("div", "resultats");
    v.appendChild(res);
    const barre = el("div", "barre-lot cache");
    v.appendChild(barre);
    function dessinerBarre(liste) {
      barre.textContent = "";
      barre.classList.toggle("cache", !selection);
      if (!selection) return;
      barre.appendChild(el("b", null, selection.size + " choisi" + (selection.size > 1 ? "s" : "")));
      barre.appendChild(bouton("Tout", "bouton leger", () => { for (const x of liste) selection.add(x.id); lancer(); }));
      const qui = membresActifs();
      const choixM = (() => { const c = document.createElement("select");
        for (const [v2, t] of [["", "Attribuer à…"], ["-", "Personne (libre)"]].concat(qui.map((id) => [id, nomDe(id)]))) {
          const o = document.createElement("option"); o.value = v2; o.textContent = t; c.appendChild(o); }
        return c; })();
      choixM.addEventListener("change", () => { if (choixM.value) lotEnvoyer({ op: "attribuer", membre_id: choixM.value === "-" ? "" : choixM.value }); });
      barre.appendChild(choixM);
      const choixR = document.createElement("select");
      for (const [v2, t] of [["", "Retirer…"]].concat(Object.entries(MOTIFS))) {
        const o = document.createElement("option"); o.value = v2; o.textContent = t; choixR.appendChild(o); }
      choixR.addEventListener("change", () => { if (choixR.value) lotEnvoyer({ op: "retirer", motif: choixR.value }); });
      barre.appendChild(choixR);
      barre.appendChild(bouton("Exclure de la prospection", "bouton leger", () => lotEnvoyer({ op: "exclure" })));
    }
    async function lotEnvoyer(o) {
      if (!selection || !selection.size) return;
      const x = await envoyer({ action: "salons-lot", ids: [...selection], ...o });
      if (!x.ok) return alerte(x);
      const d = x.d || {};
      feuille("C'est fait", (d.faits || 0) + " salon" + ((d.faits || 0) > 1 ? "s" : "") + " traité" + ((d.faits || 0) > 1 ? "s" : "") +
        ((d.erreurs || []).length ? " · " + d.erreurs.length + " refusé(s)" : "") + ". Tout est au journal.", []);
      selection = new Set();
      if (window.redessinerCarte) window.redessinerCarte();
      synchro(true);
      lancer();
    }
    v.insertBefore(bouton("+ Ajouter un salon ou un client", "bouton", () => window.ouvrirAjout()), boite);
    window.salonsAChanger = () => { if (vue === "v-salons") lancer(); };
    let minuterie = null;
    async function lancer() {
      res.textContent = "";
      res.appendChild(el("div", "sous-titre", "Recherche…"));
      if (filtreSalons === "doublons") { barre.classList.add("cache"); return dessinerDoublons(res); }
      const liste = await chercherSalons(termeSalons, filtreSalons);
      res.textContent = "";
      dessinerBarre(liste);
      if (filtreSalons === "aattribuer" && liste.length) res.appendChild(el("div", "sous-titre",
        liste.length + (liste.length >= 200 ? "+" : "") + " clients sans propriétaire, les plus gros d'abord. Ouvre la fiche, ou « Sélectionner » pour en attribuer plusieurs."));
      if (filtreSalons === "atrier" && liste.length) res.appendChild(el("div", "sous-titre",
        liste.length + (liste.length >= 200 ? "+" : "") + " contacts importés que personne n'a encore travaillés. " +
        "Garde ceux qui valent un appel, retire les autres."));
      if (!liste.length) res.appendChild(el("div", "vide", filtreSalons === "miens"
        ? "Aucun salon à toi pour l'instant. Ouvre la fiche d'un salon libre et appuie sur « Je prends ce salon »."
        : filtreSalons === "atrier" ? "Rien à trier : tout a été vu." : "Aucun salon trouvé."));
      for (const s of liste) {
        const l = el("button", "ligne");
        const pt = el("span", "point");
        pt.style.background = s.statut === "client" ? "var(--orange)" : s.statut === "ne_plus" || s.statut === "ferme" ? "#3a3a3a" : "#555";
        l.appendChild(pt);
        const g = el("div", "g");
        g.appendChild(el("div", "t", s.nom));
        g.appendChild(el("div", "d", [
          s.relance ? (s.relance <= localISO() ? "à rappeler depuis le " : "à rappeler le ") + s.relance.slice(8, 10) + "/" + s.relance.slice(5, 7) : "",
          s.dernier_achat ? "dernière commande " + s.dernier_achat.split("-").reverse().join("/") : "",
          s.suivi_par && filtreSalons !== "miens" ? "à " + nomDe(s.suivi_par) : "",
          adr(s.adresse, s.cp, s.ville),
          s.statut === "client" ? (s.ca12 ? "Client · " + Math.round(s.ca12) + " €" : "Client") : "",
          s.situation && s.situation !== "client" && s.situation !== "prospect" ? SITUATIONS[s.situation] : "",
          s.avancement ? AVANCEMENTS[s.avancement] : "",
          s.interet != null && s.statut !== "client" ? "intérêt " + s.interet + "/10" : "",
          s.contact || "",
          filtreSalons === "retires" ? "retiré" + (s.archive_motif ? " — " + (MOTIFS[s.archive_motif] || s.archive_motif) : "") +
            (s.archive_par ? " par " + nomDe(s.archive_par) : "") + (s.archive_le ? " le " + jolieDate(s.archive_le) : "") : "",
        ].filter(Boolean).join(" · ")));
        l.appendChild(g);
        if (filtreSalons === "retires") {
          const r = el("div", "rang-rappel"); r.appendChild(l);
          const b = el("button", "bouton-rappel", "Remettre");
          b.addEventListener("click", async (e) => {
            e.stopPropagation();
            const x = await envoyer({ action: "salon-remettre", id: s.id });
            if (!x.ok) return alerte(x);
            r.remove();
          });
          r.appendChild(b); res.appendChild(r);
          continue;
        }
        if (selection) {
          /* Mode sélection : un appui coche, la fiche ne s'ouvre pas. */
          const coche = el("span", "coche-lot", selection.has(s.id) ? "✓" : "");
          l.insertBefore(coche, l.firstChild);
          l.classList.toggle("choisi", selection.has(s.id));
          l.addEventListener("click", () => {
            if (selection.has(s.id)) selection.delete(s.id); else selection.add(s.id);
            coche.textContent = selection.has(s.id) ? "✓" : ""; l.classList.toggle("choisi", selection.has(s.id));
            dessinerBarre(liste);
          });
          res.appendChild(l);
          continue;
        }
        l.addEventListener("click", () => ouvrirFiche(versArret(s)));
        if (filtreSalons === "atrier") { res.appendChild(avecTri(l, s)); continue; }
        res.appendChild((s.relance && s.relance <= localISO()) || s.motif === "dormant" ? avecRappel(l, { id: s.id, nom: s.nom, tel: s.tel }, () => lancer()) : l);
      }
    }
    q.addEventListener("input", () => { termeSalons = q.value; clearTimeout(minuterie); minuterie = setTimeout(lancer, 300); });
    lancer();
  }

  /* Les doublons probables (direction) : on garde une fiche, l'autre est
   * rangée et lui rattache tout ; ou « pas un doublon », et la paire ne
   * revient plus. Rien n'est fusionné sans un appui. */
  async function dessinerDoublons(res) {
    let d;
    try { d = await (await fetch(API + "?partie=doublons")).json(); } catch (e) { d = null; }
    res.textContent = "";
    if (!d || !d.ok) { res.appendChild(el("div", "vide", "Les doublons se lisent avec du réseau.")); return; }
    if (!d.doublons.length) { res.appendChild(el("div", "vide", "Aucun doublon probable. La base est propre.")); return; }
    res.appendChild(el("div", "sous-titre", d.doublons.length + (d.doublons.length > 1 ? " paires" : " paire") + " à regarder. Garde la fiche la plus complète : " +
      "l'autre est rangée, et ses notes, son passage et ses rendez-vous la suivent."));
    for (const p of d.doublons) {
      const bloc = el("div", "paire");
      bloc.appendChild(el("div", "raison", p.raison));
      const deux = el("div", "deux");
      for (const x of [p.a, p.b]) {
        const c = el("div", "fiche-courte");
        c.appendChild(el("b", null, x.nom));
        c.appendChild(el("div", "d", [adr(x.adresse, x.cp, x.ville), x.tel, x.email,
          x.statut === "client" ? "Client" : "Prospect", ORIGINES[x.origine] || x.origine || "",
          x.suivi_par ? "à " + nomDe(x.suivi_par) : "", x.odoo_id ? "Odoo n° " + x.odoo_id : ""].filter(Boolean).join(" · ")));
        deux.appendChild(c);
      }
      bloc.appendChild(deux);
      const act = el("div", "actions-paire");
      const fini = (txt) => { act.textContent = ""; act.appendChild(el("div", "msg ok", txt)); };
      if (p.fusionnable) {
        for (const [garder, ranger, lib] of [[p.a, p.b, "Garder la 1re"], [p.b, p.a, "Garder la 2e"]]) {
          act.appendChild(bouton(lib, "bouton leger", async () => {
            const x = await envoyer({ action: "salon-fusion", garder: garder.id, retirer: ranger.id });
            if (!x.ok) return alerte(x);
            fini("Fusionné : « " + garder.nom + " » gardée.");
          }));
        }
      } else act.appendChild(el("div", "sous-titre", "Deux clients différents dans Odoo : pas de fusion."));
      act.appendChild(bouton("Pas un doublon", "bouton leger", async () => {
        const x = await envoyer({ action: "pas-doublon", a: p.a.id, b: p.b.id });
        if (!x.ok) return alerte(x);
        fini("Noté : cette paire ne reviendra plus.");
      }));
      bloc.appendChild(act);
      res.appendChild(bloc);
    }
  }

  /* La fiche d'un salon (dans la page) reçoit son histoire complète et le
   * bouton « Prendre rendez-vous ici ». */
  window.apresFiche = async function (s) {
    $("fi-rdv").onclick = () => {
      fermerTout();
      setTimeout(() => ouvrirRdv({ salon: { id: s.i, nom: s.n, adresse: s.a, cp: s.cp, ville: s.v, tel: s.t } }), 250);
    };
    let sr = $("fi-showroom");
    if (!sr) {
      sr = el("button", "secondaire", "Rendez-vous au showroom"); sr.id = "fi-showroom";
      $("fi-rdv").insertAdjacentElement("afterend", sr);
    }
    sr.onclick = () => {
      fermerTout();
      setTimeout(() => ouvrirShowroom({ salon: { id: s.i, nom: s.n, adresse: s.a, cp: s.cp, ville: s.v, tel: s.t } }), 250);
    };
    let infos = $("fi-infos");
    if (!infos) {
      infos = el("div", "histo"); infos.id = "fi-infos";
      sr.insertAdjacentElement("afterend", infos);
    }
    infos.textContent = "";
    if (!s.i || String(s.i).startsWith("tmp")) return;
    try {
      const r = await fetch(API + "?partie=salon&id=" + encodeURIComponent(s.i));
      const d = await r.json();
      if (!d.ok || !courant || courant.i !== s.i) return;
      const f = d.salon;
      const lignes = [
        ["Contact", f.contact], ["Téléphone", f.tel], ["E-mail", f.email],
        ["Situation", SITUATIONS[f.situation_vue]], ["Avancement", AVANCEMENTS[f.avancement]],
        ["Intérêt", f.interet != null ? f.interet + "/10" : ""],
        ["Marques utilisées", f.marques], ["Dernière commande", f.dernier_achat ? f.dernier_achat.split("-").reverse().join("/") + (f.nb_commandes ? " (" + f.nb_commandes + " commande" + (f.nb_commandes > 1 ? "s" : "") + ")" : "") : ""],
        ["Chiffre déjà fait", f.ca12 ? Math.round(f.ca12) + " € HT" : ""],
        ["Connu par", ORIGINES[f.origine] || f.origine], ["Suivi à l'époque par", f.commercial],
      ].filter((x) => x[1]);
      for (const [k, v] of lignes) {
        const p = el("div", "h-l"); p.appendChild(el("small", null, k)); p.appendChild(document.createTextNode(String(v))); infos.appendChild(p);
      }
      if (f.notes) { const p = el("div", "h-l"); p.appendChild(el("small", null, "Notes")); p.appendChild(document.createTextNode(f.notes)); infos.appendChild(p); }
      if (f.email) {
        const a = el("a", null, "Écrire un e-mail"); a.href = "mailto:" + f.email;
        a.style.cssText = "display:block;margin:6px 0;color:var(--orange)"; infos.appendChild(a);
      }
      /* Le propriétaire (cahier des charges du 4/12/2026) : un salon libre se
       * prend d'un geste ; le sien se rend avec un motif ; seule la direction
       * attribue et transfère. Le salon d'un autre se consulte. */
      const peut = !f.suivi_par || f.suivi_par === moi().id || estDirection();
      const suivi = el("div", "suivi");
      const lab = el("small", null, "Propriétaire"); lab.style.cssText = "color:var(--gris);min-width:74px";
      suivi.appendChild(lab);
      const rouvrir = () => { fermerTout(); delete $("v-salons").dataset.pret; setTimeout(() => ouvrirFiche(s), 250); };
      const noterProprio = (id) => {
        etat.proprietaires = etat.proprietaires || {};
        if (id) etat.proprietaires[f.id] = id; else delete etat.proprietaires[f.id];
        if (window.redessinerCarte) window.redessinerCarte();
      };
      if (estDirection()) {
        const choix = liste([["", "Personne (libre)"]].concat(membresActifs().map((id) => [id, nomDe(id) + (id === moi().id ? " (moi)" : "")])), f.suivi_par || "");
        choix.addEventListener("change", async () => {
          const x = await envoyer({ action: "salon-suivi", id: f.id, membre_id: choix.value });
          if (!x.ok) return alerte(x);
          f.suivi_par = choix.value || null; noterProprio(f.suivi_par);
          delete $("v-salons").dataset.pret;
        });
        suivi.appendChild(choix);
      } else if (!f.suivi_par) {
        suivi.appendChild(el("span", null, "Libre"));
        suivi.appendChild(bouton("Je prends ce salon", "bouton leger", async () => {
          const x = await envoyer({ action: "salon-prendre", id: f.id });
          if (!x.ok) return alerte(x);
          noterProprio(moi().id); rouvrir();
        }));
      } else if (f.suivi_par === moi().id) {
        suivi.appendChild(el("span", null, "À moi"));
        suivi.appendChild(bouton("Rendre…", "bouton leger", () => {
          fermerTout();
          setTimeout(() => {
            const motif = entree("textarea", "", { placeholder: "Pourquoi ? (trop loin, pas mon type de salon…)" });
            const msg = el("div", "msg");
            feuille("Rendre " + f.nom, "Le salon redevient libre et la direction est prévenue pour le réattribuer.", [
              champ("Motif", motif), msg,
              bouton("Rendre le salon", "valider", async () => {
                if (!motif.value.trim()) { msg.textContent = "Dis en quelques mots pourquoi."; msg.className = "msg ko"; return; }
                const x = await envoyer({ action: "salon-rendre", id: f.id, motif: motif.value.trim() });
                if (!x.ok) return alerte(x);
                noterProprio(null); fermerTout(); delete $("v-salons").dataset.pret;
                if (vue === "v-salons") dessinerSalons();
              }),
            ]);
          }, 250);
        }));
      } else {
        suivi.appendChild(el("span", null, nomDe(f.suivi_par)));
      }
      infos.insertBefore(suivi, infos.firstChild);
      if (f.odoo_id) {
        const res = el("div", "ressources");
        res.appendChild(el("div", "sous-titre", "Ce qu'il commande : lecture d'Odoo…"));
        infos.appendChild(res);
        chargerRessources(f, res);
      }
      infos.appendChild(bouton("Modifier la fiche", "secondaire", () => { fermerTout(); setTimeout(() => modifierSalon(f, peut), 250); }));
      /* Retirer de la liste : le propriétaire, un salon libre, ou la direction. */
      const zoneRetrait = el("div", "retrait");
      if (!peut) zoneRetrait.classList.add("cache");
      const bRetirer = bouton("Retirer de la liste…", "secondaire", () => {
        if (zoneRetrait.querySelector(".motifs")) return;
        zoneRetrait.appendChild(el("div", "sous-titre", "Pourquoi ? (on peut toujours le remettre)"));
        zoneRetrait.appendChild(choixMotif({ id: f.id, nom: f.nom }, () => {
          fermerTout();
          if (window.salonsAChanger) window.salonsAChanger();
          if (window.redessinerCarte) window.redessinerCarte();
        }));
      });
      zoneRetrait.appendChild(bRetirer);
      infos.appendChild(zoneRetrait);
      const h = $("fi-histo");
      h.textContent = "";
      if (!d.historique.length) { h.appendChild(el("p", null, "Aucun passage noté pour l'instant.")); }
      for (const l of d.historique.slice(0, 20)) {
        const p = el("div", "h-l");
        const LIB_ACTIONS = { ajout: "Ajouté à la base", archiver: "Retiré de la liste", remettre: "Remis dans la liste", garder: "Gardé au tri",
          prise: "Pris en main", rendu: "Rendu", transfert: "Transféré", attribution: "Attribué", suivi: "Confié",
          fusion: "Fusionné avec un doublon", exclure: "Exclu de la prospection", inclure: "Remis en prospection", modif: "Fiche modifiée" };
        const qui = l.apres && "suivi_par" in l.apres ? (l.apres.suivi_par ? " → " + nomDe(l.apres.suivi_par) : " → libre") : "";
        const lib = (l.action === "visite" ? (LIB[l.statut] || "Note") : (LIB_ACTIONS[l.action] || l.action)) + qui +
          (l.action === "rendu" && l.apres && l.apres.motif ? " (" + l.apres.motif + ")" : "");
        p.appendChild(document.createTextNode(lib + (l.note ? " — " + l.note : "")));
        p.appendChild(el("small", null, nomDe(l.par) + " · " + jolieDate(l.le)));
        h.appendChild(p);
      }
      h.classList.remove("cache");
    } catch (e) {}
  };

  /* Ce qu'Odoo sait du client : de quoi appeler avec tout en tête. */
  async function chargerRessources(f, zone) {
    const euros = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString("fr-BE", { minimumFractionDigits: 2 }) + " €";
    const date = (d) => d ? String(d).slice(0, 10).split("-").reverse().join("/") : "";
    try {
      const d = await (await fetch(API + "?partie=salon-odoo&id=" + encodeURIComponent(f.id))).json();
      if (!courant || courant.i !== f.id) return;
      zone.textContent = "";
      const o = d.odoo;
      if (!o) { zone.appendChild(el("div", "sous-titre", "Odoo ne répond pas pour l'instant.")); return; }
      const ligne = (g, dr) => { const l = el("div", "r-l"); l.appendChild(el("span", null, g)); l.appendChild(el("b", null, dr)); return l; };
      if (o.derniere) {
        zone.appendChild(el("div", "r-t", "Dernière commande · " + date(o.derniere.d) + " · " + euros(o.derniere.ht) + " HT"));
        for (const l of o.derniere.lignes.slice(0, 12)) zone.appendChild(ligne(l.p, "× " + l.q));
      }
      if (o.habitudes && o.habitudes.length) {
        zone.appendChild(el("div", "r-t", "Ce qu'il reprend (" + o.nb_commandes + " commande" + (o.nb_commandes > 1 ? "s" : "") + ")"));
        for (const h of o.habitudes) zone.appendChild(ligne(h.p, h.fois + "× · " + h.q + " pcs"));
      }
      if (o.factures && o.factures.length) {
        const f0 = o.factures[0];
        const etats = { paid: "payée", in_payment: "payée", not_paid: "à payer", partial: "partiellement payée", reversed: "annulée" };
        zone.appendChild(el("div", "r-t", "Dernière facture"));
        zone.appendChild(ligne(f0.n + " · " + date(f0.d), euros(f0.ttc) + " · " + (etats[f0.etat] || f0.etat)));
        if (o.reste_du > 0) zone.appendChild(ligne("Reste à payer selon Odoo", euros(o.reste_du)));
      }
      zone.appendChild(el("div", "sous-titre", "Lu dans Odoo le " + jolieDate(o.maj)));
    } catch (e) { zone.textContent = ""; zone.appendChild(el("div", "sous-titre", "Odoo se lit avec du réseau.")); }
  }

  function modifierSalon(f, peut) {
    if (peut === undefined) peut = true;
    const champs = {};
    const ajouter = (k, lib, type, val) => { champs[k] = entree(type, val == null ? "" : val); return champ(lib, champs[k]); };
    const situation = liste([["", "Automatique (d'après Odoo)"], ["a_verifier", "À vérifier"], ["non_interesse", "Non intéressé"], ["ferme", "Fermé"]],
      ["a_verifier", "non_interesse", "ferme"].includes(f.situation) ? f.situation : "");
    const avancement = liste([["", "—"]].concat(Object.entries(AVANCEMENTS)), f.avancement || "");
    const interet = liste([["", "—"]].concat(Array.from({ length: 11 }, (_, i) => [String(i), i + "/10"])), f.interet != null ? String(Math.round(f.interet)) : "");
    const msg = el("div", "msg");
    const ok = bouton("Enregistrer", "valider", async () => {
      const corps = peut ? { action: "salon-modif", id: f.id, situation: situation.value, avancement: avancement.value, interet: interet.value } : { action: "salon-modif", id: f.id };
      for (const k in champs) corps[k] = champs[k].value;
      const r = await envoyer(corps);
      if (!r.ok) { msg.textContent = (r.d && (r.d.erreur || r.d.message)) || "Pas enregistré."; msg.className = "msg ko"; return; }
      fermerTout();
      if (noms[f.id]) { noms[f.id].n = corps.nom || noms[f.id].n; noms[f.id].t = corps.tel; }
      delete $("v-salons").dataset.pret; if (vue === "v-salons") dessinerSalons();
    });
    feuille("Modifier : " + f.nom, peut ? "Chaque changement est signé à ton nom dans le journal."
      : "Tu peux corriger les coordonnées. Le suivi reste à " + nomDe(f.suivi_par) + ".", [
      peut ? champ("Situation", situation) : null, peut ? champ("Avancement", avancement) : null, peut ? champ("Intérêt", interet) : null,
      ajouter("contact", "Contact (qui décide)", "text", f.contact),
      ajouter("tel", "Téléphone", "tel", f.tel), ajouter("email", "E-mail", "email", f.email),
      ajouter("nom", "Nom du salon", "text", f.nom), ajouter("adresse", "Adresse", "text", f.adresse),
      ajouter("cp", "Code postal", "text", f.cp), ajouter("ville", "Ville", "text", f.ville),
      ajouter("marques", "Marques utilisées", "text", f.marques), ajouter("instagram", "Instagram", "text", f.instagram),
      ajouter("notes", "Notes", "textarea", f.notes),
      msg, ok,
    ]);
  }

  /* =================================================================
     PLUS : moi, journal, équipe
     ================================================================= */
  function dessinerPlus() {
    const v = $("v-plus");
    v.textContent = "";
    const m = moi();
    const b = el("div", "bloc");
    b.appendChild(el("div", "titre-jour", m.nom || ""));
    const poste = POSTES.find((p) => p[0] === m.poste);
    b.appendChild(el("div", "sous-titre", (poste ? poste[1] : "") + (m.secteur ? " · " + window.nomRegion(m.secteur) : "") + " · tout ce que tu écris est signé à ton nom."));
    b.appendChild(bouton("Actualiser", "bouton leger", () => { synchro(false); rafraichirPlan(); }));
    v.appendChild(b);

    if (estDirection()) {
      const e = el("div", "bloc");
      e.appendChild(el("h2", null, "L'équipe"));
      const zone = el("div");
      e.appendChild(zone);
      e.appendChild(bouton("+ Ajouter une personne", "bouton", ouvrirAjoutMembre));
      v.appendChild(e);
      chargerEquipe(zone);
    }

    const j = el("div", "bloc");
    j.appendChild(el("h2", null, "Le journal"));
    const fil = el("div");
    j.appendChild(fil);
    v.appendChild(j);
    chargerJournal(fil);

    const pied = el("div", "bloc");
    pied.appendChild(bouton("Se déconnecter", "bouton leger", () => $("me-sortir").click()));
    pied.appendChild(el("div", "sous-titre", "Carnet interne NBD Distribution · version " + V));
    v.appendChild(pied);
  }

  function phrase(l) {
    const qui = nomDe(l.par);
    const a = l.apres || {}, av = l.avant || {};
    if (l.objet === "salon") {
      const s = l.salon_nom || "un salon";
      if (l.action === "visite") return qui + " — " + (LIB[l.statut] || "note") + " chez " + s + (l.note ? " : « " + l.note + " »" : "");
      if (l.action === "ajout") return qui + " a ajouté " + (a.nom || s);
      if (l.action === "archiver") return qui + " a retiré " + s + " de la liste";
    }
    if (l.objet === "planning") {
      const [mid, jour, cr] = String(l.objet_id || "").split("/");
      if (l.action === "recopier") return qui + " a recopié une semaine sur celle du " + libJour(a.vers || jour);
      const st = a.statut ? (statutDe(a.statut) || {}).libelle || a.statut : "vide";
      const pour = mid && mid !== l.par ? " pour " + nomDe(mid) : "";
      return qui + " a posé « " + st + " »" + pour + " · " + (jour ? libJour(jour) : "") + (cr ? " · " + CRENEAUX[Number(cr) - 1].libelle : "");
    }
    if (l.objet === "rdv") {
      if (l.action === "ajout") return qui + " a placé un rendez-vous " + (a.jour ? libJour(a.jour) : "") + " à " + (a.debut || "") + (a.salon_libre ? " · " + a.salon_libre : "");
      if (l.action === "resultat") return qui + " a noté le résultat d'un rendez-vous : " + ((RESULTATS.find((x) => x[0] === a.resultat) || [, a.resultat])[1]);
      if (l.action === "archiver") return qui + " a annulé un rendez-vous";
      if (l.action === "modif") return qui + " a déplacé ou modifié un rendez-vous";
    }
    if (l.objet === "membre") {
      const cible = nomDe(l.objet_id);
      const libs = { ajout: "a ajouté " + (a.nom || cible), modif: "a modifié la fiche de " + cible, couper: "a coupé l'accès de " + cible,
                     reactiver: "a réactivé " + cible, "nouveau-code": "a donné un nouveau code à " + cible };
      return qui + " " + (libs[l.action] || l.action);
    }
    return qui + " · " + (l.action || "");
  }

  async function chargerJournal(zone, limite) {
    zone.textContent = "";
    zone.appendChild(el("div", "sous-titre", "Chargement…"));
    try {
      const r = await fetch(API + "?partie=journal&limite=" + (limite || 40));
      const d = await r.json();
      zone.textContent = "";
      if (!d.ok) return;
      for (const l of d.journal) {
        const p = el("div", "h-l");
        p.appendChild(document.createTextNode(phrase(l)));
        p.appendChild(el("small", null, jolieDate(l.le)));
        zone.appendChild(p);
      }
      if (!limite && d.journal.length >= 40) zone.appendChild(bouton("Voir plus", "bouton leger", () => chargerJournal(zone, 200)));
    } catch (e) {
      zone.textContent = "";
      zone.appendChild(el("div", "sous-titre", "Le journal se lit avec du réseau."));
    }
  }

  async function chargerEquipe(zone) {
    try {
      const r = await fetch(API + "?partie=equipe");
      const d = await r.json();
      if (!d.ok) return;
      equipeDirection = d.equipe;
      zone.textContent = "";
      for (const m of d.equipe) {
        const l = el("button", "ligne");
        const pt = el("span", "point"); if (m.couleur) pt.style.background = m.couleur; if (!m.actif) pt.style.background = "#3a2e2e";
        l.appendChild(pt);
        const g = el("div", "g");
        g.appendChild(el("div", "t", m.nom + (m.actif ? "" : " — accès coupé")));
        g.appendChild(el("div", "d", [(POSTES.find((p) => p[0] === m.poste) || [, m.poste])[1], m.secteur ? window.nomRegion(m.secteur) : ""].filter(Boolean).join(" · ")));
        l.appendChild(g);
        if (!m.actif) l.style.opacity = .6;
        l.addEventListener("click", () => ficheMembre(m, zone));
        zone.appendChild(l);
      }
    } catch (e) {}
  }

  function montrerCode(nom, code) {
    const c = el("div", "code-montre", code);
    const copier = bouton("Copier le code", "bouton leger", async () => {
      try { await navigator.clipboard.writeText(code); copier.textContent = "Copié"; } catch (e) {}
    });
    feuille("Le code de " + nom, "Donne-le-lui de vive voix ou par message. Il ne sera plus jamais affiché : s'il est perdu, on en refait un.", [c, copier]);
  }

  function ouvrirAjoutMembre() {
    const nom = entree("text", "", { autocomplete: "off" });
    const poste = liste(POSTES, "commercial");
    const secteur = listeRegions("");
    const msg = el("div", "msg");
    const ok = bouton("Créer l'accès", "valider", async () => {
      if (!nom.value.trim()) { msg.textContent = "Il faut un nom."; msg.className = "msg ko"; return; }
      ok.disabled = true;
      try {
        const r = await poster({ action: "equipe-ajout", nom: nom.value.trim(), poste: poste.value, secteur: secteur.valeurs() });
        ok.disabled = false;
        if (!r.ok) { msg.textContent = (r.d && (r.d.erreur || r.d.message)) || "Pas créé."; msg.className = "msg ko"; return; }
        montrerCode(nom.value.trim(), r.d.code);
        synchro(true);
      } catch (e) { ok.disabled = false; msg.textContent = "Il faut du réseau pour créer un accès."; msg.className = "msg ko"; }
    });
    feuille("Ajouter une personne", "Un code à six chiffres lui sera créé.", [champ("Prénom ou nom", nom), champ("Poste", poste), champ("Régions (facultatif, plusieurs possibles)", secteur), msg, ok]);
  }

  function ficheMembre(m, zone) {
    const nom = entree("text", m.nom);
    const poste = liste(POSTES, m.poste || "commercial");
    const secteur = listeRegions(m.secteur || "");
    const couleur = entree("color", m.couleur || "#ED9B24");
    const email = entree("email", m.email || "", { autocomplete: "off" });
    const msg = el("div", "msg");
    const gestes = async (action) => {
      try {
        const r = await poster({ action, id: m.id });
        if (!r.ok) { msg.textContent = (r.d && (r.d.erreur || r.d.message)) || "Pas passé."; msg.className = "msg ko"; return null; }
        return r;
      } catch (e) { msg.textContent = "Il faut du réseau."; msg.className = "msg ko"; return null; }
    };
    const enregistrer = bouton("Enregistrer", "valider", async () => {
      try {
        const r = await poster({ action: "equipe-modif", id: m.id, nom: nom.value.trim(), poste: poste.value,
          secteur: secteur.valeurs(), couleur: couleur.value, email: email.value.trim() });
        if (!r.ok) { msg.textContent = "Pas enregistré."; msg.className = "msg ko"; return; }
        fermerTout(); synchro(true); chargerEquipe(zone);
      } catch (e) { msg.textContent = "Il faut du réseau."; msg.className = "msg ko"; }
    });
    let confirmer = "";
    const code = bouton("Lui donner un nouveau code", "secondaire", async () => {
      if (confirmer !== "code") { confirmer = "code"; code.textContent = "Confirmer : l'ancien code ne marchera plus"; return; }
      const r = await gestes("equipe-nouveau-code");
      if (r) montrerCode(m.nom, r.d.code);
    });
    const acces = bouton(m.actif ? "Couper son accès" : "Réactiver son accès", "secondaire", async () => {
      if (m.actif && confirmer !== "couper") { confirmer = "couper"; acces.textContent = "Confirmer : ses téléphones sont déconnectés"; return; }
      const r = await gestes(m.actif ? "equipe-couper" : "equipe-reactiver");
      if (r) { fermerTout(); synchro(true); chargerEquipe(zone); }
    });
    feuille(m.nom, m.actif ? "Accès ouvert" : "Accès coupé — ses notes restent signées de son nom.", [
      champ("Nom", nom), champ("Poste", poste), champ("Régions", secteur), champ("Couleur dans le planning", couleur),
      champ("E-mail (rappels, facultatif)", email), msg, enregistrer, code, acces,
    ]);
  }

  /* =================================================================
     LE DÉMARRAGE
     ================================================================= */
  /* Un autre membre s'est connecté sur ce téléphone : on repart de l'écran
   * « Aujourd'hui », sans rien garder affiché de la personne d'avant. */
  let dernierMoi = null;
  window.apresSynchro = function () {
    const id = moi().id;
    if (id && dernierMoi && id !== dernierMoi) {
      plan = null; equipeDirection = null;
      delete $("v-salons").dataset.pret;
      dernierMoi = id; montrer("v-auj"); return;
    }
    if (id) dernierMoi = id;
    badgeAvis();
    dessinerVue();
  };
  window.addEventListener("resize", () => { if (vue === "v-plan") dessinerPlanning(); });

  function lancer() {
    if (!etat || !etat.moi) { setTimeout(lancer, 300); return; }
    montrer(vue);
  }
  lancer();
})();
