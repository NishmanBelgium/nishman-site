/* ==========================================================================
   LA CARTE DU CARNET — où sont les salons, et la tournée du jour.

   Demandé par Dilhan le 30 novembre 2026 : « une carte un peu à la GTA,
   avec les salons pour voir visuellement où ils sont », et une façon
   simple de « sélectionner chaque région qu'on souhaite faire ».

   CE QUE FAIT CET ÉCRAN
   1. La carte sombre de toute la base : chaque salon est un point lumineux
      dont la couleur dit quoi en faire (à rappeler, client, intéressé,
      lead, prospect). On touche un point : sa fiche.
   2. « Préparer ma tournée » : on coche des zones (province, département),
      ou seulement des arrondissements ou des communes ; on choisit le jour,
      le départ et le nombre d'arrêts ; le carnet compose la journée.
   3. La tournée s'enregistre : elle est tracée sur la carte, visible par
      toute l'équipe, et s'ouvre dans Google Maps (par blocs de 9 arrêts,
      la limite de Google) ou dans Waze (arrêt par arrêt, la seule chose
      que Waze sache faire).

   LA COMPOSITION
   Chaque salon de la sélection reçoit une priorité :
     rendez-vous du jour (toujours inclus) > relance due > client sans
     réassort > intéressé ou échantillon laissé > lead jamais rappelé >
     jamais visité > le reste.
   Un salon vu il y a moins de trois semaines, ou qui a dit non, passe son
   tour sauf relance due. Puis on construit la route au plus utile : à
   chaque étape, le prochain arrêt est celui qui rapporte le plus pour le
   moins de kilomètres ; enfin on décroise le trajet (2-opt). Les distances
   sont à vol d'oiseau majorées de 30 % : une estimation, pas un GPS.

   LE FOND DE CARTE
   OpenFreeMap (gratuit, sans clé, usage commercial permis), style « dark »
   repeint au chargement : eau bleu nuit, routes acier, étiquettes discrètes.
   Sans réseau, la carte retombe sur un fond uni : les points restent.
   La bibliothèque (MapLibre GL, licence BSD) est servie par le site.
   ========================================================================== */
"use strict";

(function () {
  const CLE_CARTE = "carnet.carte";
  const CLE_CHOIX = "carnet.tournee.choix";
  const STYLE = "https://tiles.openfreemap.org/styles/dark";
  const DEPOT = { nom: "Dépôt", y: 50.4044, x: 4.1772 };
  const COULEURS = {
    rappel: "#FF3B3B", client: "#ED9B24", interesse: "#F5D547", lead: "#3FD0E0", visite: "#F2F5F8", prospect: "#8C96A3", tournee: "#ED9B24",
  };
  /* « Visités » (9/12/2026, signalé par Dilhan) : un salon où quelqu'un est
   * passé sans suite restait gris, comme un salon jamais vu — les visites du
   * samedi semblaient perdues alors qu'elles étaient bien enregistrées. */
  const LIBELLES = {
    rappel: "À rappeler", client: "Clients", interesse: "Intéressés", lead: "Leads", visite: "Visités", prospect: "Jamais visités",
  };
  /* LA COULEUR DE CHAQUE COMMERCIAL (8/12/2026, demande de Dilhan) : un salon
   * qui a un propriétaire prend sa couleur sur la carte, et la bulle dit
   * « Client de … ». La couleur vient de l'équipe (Plus › Équipe) ; si deux
   * personnes ont la même, ou aucune, on en prend une libre dans la palette,
   * pour que chacun reste reconnaissable. Le halo garde la couleur de la
   * situation : un rappel dû continue de clignoter en rouge. */
  const PALETTE_EQUIPE = ["#4E8BD6", "#2FAE6A", "#C86BFA", "#FF7A59", "#F06292", "#9CCC65", "#B39DDB", "#A1887F", "#E0E0E0", "#26A69A"];
  /* Trop sombre sur le fond nuit : on ne la verrait pas. */
  function tropSombre(c) { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 90; }
  let couleursCache = null;
  function couleursEquipe() {
    if (couleursCache) return couleursCache;
    const prises = new Set(Object.values(COULEURS).map((c) => c.toLowerCase()));
    const res = {};
    const ids = Object.keys(etat.membres || {}).filter((id) => etat.membres[id].actif && etat.membres[id].poste !== "depot").sort();
    for (const id of ids) {
      const c = String(etat.membres[id].couleur || "").toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(c) && !prises.has(c) && !tropSombre(c)) { res[id] = c; prises.add(c); }
    }
    let k = 0;
    for (const id of ids) {
      if (res[id]) continue;
      while (k < PALETTE_EQUIPE.length && prises.has(PALETTE_EQUIPE[k].toLowerCase())) k++;
      res[id] = PALETTE_EQUIPE[k % PALETTE_EQUIPE.length]; prises.add(res[id].toLowerCase()); k++;
    }
    couleursCache = res;
    return res;
  }
  function proprioDe(s) {
    if (!s || !s.sp) return null;
    const m = (etat.membres || {})[s.sp];
    return m ? { id: s.sp, nom: m.nom, couleur: couleursEquipe()[s.sp] || "#8C96A3" } : null;
  }
  /* Qui a vu ce salon en dernier (les imports ne comptent pas : le serveur
   * ne les envoie pas). */
  function visiteurDe(s) {
    if (!s || !s.pp) return null;
    const m = (etat.membres || {})[s.pp];
    return m ? { id: s.pp, nom: m.nom, couleur: couleursEquipe()[s.pp] || "#C9D1DA" } : null;
  }
  /* Le nom écrit sous le point : le propriétaire s'il y en a un, sinon celui
   * qui est passé. */
  function personneDe(s) { return proprioDe(s) || visiteurDe(s); }
  const RAISONS = {
    rdv: "Rendez-vous", rappel: "Relance due", reassort: "Client sans réassort", interesse: "Intéressé",
    lead: "Lead à rappeler", neuf: "Jamais visité", client: "Client", prospect: "Prospect",
  };

  let maplibre = null;          // le module, chargé à la première ouverture
  let carte = null;             // la carte MapLibre
  let salons = lire(CLE_CARTE, null);   // { heure, salons: [...] }
  let parId = {};
  let filtres = { rappel: true, client: true, interesse: true, lead: true, visite: true, prospect: true };
  let choix = lire(CLE_CHOIX, { zones: [], jour: "", depart: "depot", arrets: 10 });
  let proposition = null;       // { arrets: [...], km, minutes }
  let tourneesDuJour = [];      // les tournées enregistrées du jour affiché
  let maPosition = null;
  let marqueurs = [];
  let etat3 = "repos";
  /* Vrai entre le chargement d'un style et le suivant : c'est là qu'on peut
   * toucher aux couches. isStyleLoaded() ne convient pas : il redevient faux
   * à chaque mise à jour d'une source, et les points ne se dessinaient plus. */
  let stylePret = false;          // repos | zones | reglages | proposition
  let panneau = null;

  /* ---------- outils ---------- */
  function jourLocal(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function km(a, b) {
    const r = Math.PI / 180;
    const h = Math.sin((b.y - a.y) * r / 2) ** 2 + Math.cos(a.y * r) * Math.cos(b.y * r) * Math.sin((b.x - a.x) * r / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h)) * 1.3;
  }
  /* Le propriétaire (4/12/2026) : chacun voit tout, mais ne démarche que
   * ses salons et les salons libres ; la direction, tout. */
  let filtreProprio = lire("carnet.carte.proprio", "");
  function aMoiOuLibre(s) { return !s.sp || s.sp === etat.moi.id || !!etat.moi.direction; }
  function passeProprio(s) {
    if (!filtreProprio) return true;
    if (filtreProprio === "libres") return !s.sp;
    if (filtreProprio === "miens") return s.sp === etat.moi.id;
    return s.sp === filtreProprio;
  }
  function choixProprio(p) {
    const s = document.createElement("select");
    const opts = [["", "Tous les salons"], ["miens", "Mes salons"], ["libres", "Salons libres (non attribués)"]];
    for (const id of Object.keys(etat.membres || {})) {
      const m = etat.membres[id];
      if (m.actif && id !== etat.moi.id) opts.push([id, "Salons de " + m.nom]);
    }
    for (const [v, t] of opts) {
      const o = document.createElement("option"); o.value = v; o.textContent = t;
      if (v === filtreProprio) o.selected = true; s.appendChild(o);
    }
    s.addEventListener("change", () => { filtreProprio = s.value; ecrire("carnet.carte.proprio", filtreProprio); dessinerPoints(); });
    p.appendChild(s);
  }
  function categorie(s, jour) {
    jour = jour || jourLocal();
    if (s.r && s.r <= jour) return "rappel";
    if (s.s === "client") return "client";
    if (s.o === "leads-meta" && (!s.e || /^1 /.test(s.e))) return "lead";
    if ((s.t != null && s.t >= 7) || /^(2|4|5) /.test(s.e || "")) return "interesse";
    if (s.p) return "visite";
    return "prospect";
  }
  function indexer() {
    parId = {};
    for (const s of (salons && salons.salons) || []) parId[s.i] = s;
  }
  function el2(tag, classe, texte) { return el(tag, classe, texte); }
  function champ(libelle, input) {
    const f = document.createDocumentFragment();
    f.appendChild(el("label", "ch", libelle)); f.appendChild(input); return f;
  }
  /* p.a : l'adresse écrite ; p.q : les coordonnées ne sont que celles du
     code postal ou de la ville. Dans ce cas on navigue vers l'adresse. */
  function etape(p) { return p.a && p.q ? encodeURIComponent(p.a) : p.y.toFixed(5) + "," + p.x.toFixed(5); }
  function lienMaps(points) {
    return "https://www.google.com/maps/dir/" + points.map(etape).join("/");
  }
  function lienWaze(p) {
    if (p.a && p.q) return "https://waze.com/ul?q=" + encodeURIComponent(p.a) + "&navigate=yes";
    return "https://waze.com/ul?ll=" + p.y.toFixed(5) + "," + p.x.toFixed(5) + "&navigate=yes";
  }

  /* ---------- les données ---------- */
  /* Chacun choisit la région à regarder, ou tout (4/12/2026). */
  let regionVue = lire("carnet.carte.region", "");
  let regionsConnues = null;
  async function chargerSalons(forcer) {
    if (salons && !forcer && salons.pour === regionVue && Date.now() - Date.parse(salons.heure || 0) < 5 * 60e3) { indexer(); return; }
    try {
      const r = await fetch(API + "?partie=carte" + (regionVue ? "&region=" + encodeURIComponent(regionVue) : ""),
        { headers: { accept: "application/json" } });
      const d = await r.json();
      if (d.ok) { salons = { heure: d.heure, salons: d.salons, region: d.region, pour: regionVue }; ecrire(CLE_CARTE, salons); }
    } catch (e) { /* hors réseau : le cache */ }
    indexer();
  }
  async function choixRegion(p) {
    const s = document.createElement("select");
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "Toutes les régions"; s.appendChild(o0);
    if (!regionsConnues) {
      try { regionsConnues = ((await (await fetch(API + "?partie=catalogue")).json()).secteurs || []).map((x) => x.secteur); }
      catch (e) { regionsConnues = []; }
    }
    for (const r of regionsConnues) {
      const o = document.createElement("option"); o.value = r; o.textContent = window.nomRegion(r);
      if (r === regionVue) o.selected = true; s.appendChild(o);
    }
    s.addEventListener("change", async () => {
      regionVue = s.value; ecrire("carnet.carte.region", regionVue); choix.zones = [];
      await chargerSalons(true); dessinerPoints(); dessinerPanneau();
    });
    p.appendChild(s);
  }
  async function chargerTournees(jour) {
    try {
      const r = await fetch(API + "?partie=tournees&du=" + jour + "&au=" + jour);
      const d = await r.json();
      if (d.ok) tourneesDuJour = d.tournees || [];
    } catch (e) {}
  }
  async function rdvDuJour(jour) {
    try {
      const r = await fetch(API + "?partie=planning&du=" + jour + "&au=" + jour);
      const d = await r.json();
      return d.ok ? d.rdv.filter((x) => x.membre_id === etat.moi.id && x.salon_id) : [];
    } catch (e) { return []; }
  }

  /* ---------- les zones : province ou département > arrondissement > commune ---------- */
  function arbre() {
    const a = {};
    const jour = choix.jour || jourLocal();
    for (const s of (salons && salons.salons) || []) {
      const z = s.z || "Sans zone", b = s.b || "—", v = s.v || "—";
      const Z = a[z] ||= { n: 0, rappel: 0, client: 0, bassins: {} };
      const B = Z.bassins[b] ||= { n: 0, rappel: 0, client: 0, communes: {} };
      const V = B.communes[v] ||= { n: 0, rappel: 0, client: 0 };
      const c = categorie(s, jour);
      for (const o of [Z, B, V]) { o.n++; if (c === "rappel") o.rappel++; if (s.s === "client") o.client++; }
    }
    return a;
  }
  /* Une clé de sélection : « zone », « zone / arrondissement » ou « zone / arrondissement / commune ». */
  function dansLaSelection(s) {
    const z = s.z || "Sans zone", b = s.b || "—", v = s.v || "—";
    return choix.zones.some((k) => k === z || k === z + " / " + b || k === z + " / " + b + " / " + v);
  }
  function basculer(cle) {
    const i = choix.zones.indexOf(cle);
    if (i >= 0) choix.zones.splice(i, 1);
    else {
      /* Cocher un niveau retire ses enfants déjà cochés (et inversement) : pas de double compte. */
      choix.zones = choix.zones.filter((k) => !k.startsWith(cle + " / ") && !cle.startsWith(k + " / "));
      choix.zones.push(cle);
    }
    ecrire(CLE_CHOIX, choix);
    dessinerPoints();
  }

  /* ---------- la composition ---------- */
  function priorite(s, jour, rdvIds) {
    if (rdvIds.has(s.i)) return { p: 1000, raison: "rdv" };
    const due = s.r && s.r <= jour;
    const recent = s.pl && (Date.parse(jour) - Date.parse(s.pl)) / 864e5 < 21;
    if (!due && (s.p === "no" || s.p === "fe")) return null;
    if (!due && recent && s.p !== "rl") return null;
    if (due) return { p: 300 + Math.min(60, (Date.parse(jour) - Date.parse(s.r)) / 864e5), raison: "rappel" };
    if (s.s === "client") {
      const age = s.d ? (Date.parse(jour) - Date.parse(s.d)) / 864e5 : 999;
      return age > 35 ? { p: 220 + Math.min(80, age / 3), raison: "reassort" } : { p: 40, raison: "client" };
    }
    if ((s.t != null && s.t >= 7) || /^(2|4|5) /.test(s.e || "")) return { p: 160 + (s.t || 5) * 4, raison: "interesse" };
    if (s.o === "leads-meta" && (!s.e || /^1 /.test(s.e))) return { p: 140, raison: "lead" };
    if (!s.p) return { p: 90, raison: "neuf" };
    return { p: 30, raison: "prospect" };
  }

  function composer(depart, n, jour, rdvIds) {
    const cand = [];
    for (const s of (salons && salons.salons) || []) {
      if (!rdvIds.has(s.i) && !dansLaSelection(s)) continue;
      /* Les salons d'un autre commercial ne se démarchent pas (4/12/2026). */
      if (!rdvIds.has(s.i) && !aMoiOuLibre(s)) continue;
      const p = priorite(s, jour, rdvIds);
      if (p) cand.push({ s, p: p.p, raison: p.raison });
    }
    if (!cand.length) return null;
    /* Glouton : le meilleur rapport priorité / kilomètres, en partant du départ. */
    const route = [];
    let ici = depart;
    const reste = cand.slice();
    while (route.length < n && reste.length) {
      let meilleur = -1, score = -Infinity;
      for (let i = 0; i < reste.length; i++) {
        const c = reste[i];
        const d = km(ici, c.s);
        const sc = c.p - 6 * d + (c.raison === "rdv" ? 5000 : 0);
        if (sc > score) { score = sc; meilleur = i; }
      }
      const c = reste.splice(meilleur, 1)[0];
      route.push(c);
      ici = c.s;
    }
    deuxOpt(depart, route);
    let total = 0;
    let p = depart;
    for (const c of route) { total += km(p, c.s); p = c.s; }
    const retour = km(p, depart);
    return { arrets: route, km: Math.round(total + retour), minutes: Math.round((total + retour) / 45 * 60 + route.length * 20) };
  }
  /* Décroiser le trajet : on retourne un tronçon tant que ça raccourcit. */
  function deuxOpt(depart, route) {
    const pts = [depart].concat(route.map((c) => c.s));
    let mieux = true, tours = 0;
    while (mieux && tours++ < 50) {
      mieux = false;
      for (let i = 1; i < pts.length - 1; i++) {
        for (let k = i + 1; k < pts.length; k++) {
          const a = pts[i - 1], b = pts[i], c = pts[k], d = pts[k + 1] || depart;
          if (km(a, c) + km(b, d) < km(a, b) + km(c, d) - 0.01) {
            const seg = pts.slice(i, k + 1).reverse();
            pts.splice(i, seg.length, ...seg);
            const segR = route.slice(i - 1, k).reverse();
            route.splice(i - 1, segR.length, ...segR);
            mieux = true;
          }
        }
      }
    }
  }

  /* ---------- la carte ---------- */
  async function chargerBibliotheque() {
    if (maplibre) return maplibre;
    if (!document.getElementById("css-maplibre")) {
      const l = document.createElement("link");
      l.id = "css-maplibre"; l.rel = "stylesheet"; l.href = "/carnet/vendor/maplibre-gl.css";
      document.head.appendChild(l);
    }
    const m = await import("/carnet/vendor/maplibre-gl.mjs");
    maplibre = m.default || m;
    return maplibre;
  }

  const FOND_UNI = { version: 8, sources: {}, layers: [{ id: "fond", type: "background", paint: { "background-color": "#0b0f14" } }] };

  /** Repeint le style sombre façon GTA : eau bleu nuit, routes acier, peu d'étiquettes. */
  function repeindre(m) {
    const style = m.getStyle();
    for (const c of style.layers) {
      const id = c.id.toLowerCase();
      try {
        if (c.type === "background") m.setPaintProperty(c.id, "background-color", "#0b1016");
        else if (c.type === "fill" && /water/.test(id)) m.setPaintProperty(c.id, "fill-color", "#0c2034");
        else if (c.type === "fill" && /park|wood|forest|grass|landcover/.test(id)) m.setPaintProperty(c.id, "fill-color", "#0f1a16");
        else if (c.type === "fill" && /building/.test(id)) { m.setPaintProperty(c.id, "fill-color", "#151c25"); }
        else if (c.type === "fill") m.setPaintProperty(c.id, "fill-color", "#0e141b");
        else if (c.type === "line" && /water|river|stream/.test(id)) m.setPaintProperty(c.id, "line-color", "#0f2a44");
        else if (c.type === "line" && /motorway|trunk/.test(id)) m.setPaintProperty(c.id, "line-color", "#5b6b80");
        else if (c.type === "line" && /primary|secondary/.test(id)) m.setPaintProperty(c.id, "line-color", "#3c4858");
        else if (c.type === "line" && /highway|road|street|tertiary|minor|service|path/.test(id)) m.setPaintProperty(c.id, "line-color", "#262f3b");
        else if (c.type === "line" && /boundary|admin/.test(id)) m.setPaintProperty(c.id, "line-color", "#3a3550");
        else if (c.type === "symbol") {
          if (/poi|shield|transit|airport|housenumber/.test(id)) m.setLayoutProperty(c.id, "visibility", "none");
          else { m.setPaintProperty(c.id, "text-color", "#8f9bab"); m.setPaintProperty(c.id, "text-halo-color", "#0b1016"); }
        }
      } catch (e) { /* une couche qui ne se laisse pas repeindre : tant pis, elle garde sa couleur */ }
    }
  }

  async function ouvrirCarte() {
    const zone = $("carte");
    if (carte || !zone) return;
    let m;
    try { m = await chargerBibliotheque(); }
    catch (e) { zone.appendChild(el2("div", "vide", "La carte n'a pas pu se charger. Les tournées restent disponibles ci-dessous.")); return; }
    const centre = maPosition || { y: 50.45, x: 4.1 };
    carte = new m.Map({
      container: zone, style: FOND_UNI, center: [centre.x, centre.y], zoom: 8.2,
      attributionControl: { compact: true, customAttribution: "© OpenStreetMap · OpenFreeMap" },
      dragRotate: false, pitchWithRotate: false,
    });
    carte.touchZoomRotate.disableRotation();
    carte.on("load", async () => {
      stylePret = true;
      ajouterCouches();
      dessinerPoints();
      tracerTournee();
      /* Le vrai fond de carte : chargé ensuite, pour que les points s'affichent tout de suite. */
      try {
        const r = await fetch(STYLE);
        if (r.ok) {
          const style = await r.json();
          stylePret = false;
          carte.once("style.load", () => { stylePret = true; repeindre(carte); ajouterCouches(); dessinerPoints(); tracerTournee(); });
          carte.setStyle(style, { diff: false });
        }
      } catch (e) { /* hors réseau : fond uni */ }
    });
    carte.on("click", "points-coeur", (e) => {
      const f = e.features && e.features[0];
      if (f) bulle(f.properties.i, e.lngLat);
    });
    carte.on("mouseenter", "points-coeur", () => { carte.getCanvas().style.cursor = "pointer"; });
    carte.on("mouseleave", "points-coeur", () => { carte.getCanvas().style.cursor = ""; });
    pulser();
  }

  function ajouterCouches() {
    if (!carte.getSource("salons")) carte.addSource("salons", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    if (!carte.getSource("route")) carte.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const couleur = ["match", ["get", "c"], "rappel", COULEURS.rappel, "client", COULEURS.client, "interesse", COULEURS.interesse,
      "lead", COULEURS.lead, "visite", COULEURS.visite, COULEURS.prospect];
    if (!carte.getLayer("route-halo")) carte.addLayer({ id: "route-halo", type: "line", source: "route",
      paint: { "line-color": COULEURS.tournee, "line-width": 10, "line-blur": 8, "line-opacity": 0.45 }, layout: { "line-cap": "round", "line-join": "round" } });
    if (!carte.getLayer("route-trait")) carte.addLayer({ id: "route-trait", type: "line", source: "route",
      paint: { "line-color": "#FFC46B", "line-width": 2.5, "line-dasharray": [2, 1.2] }, layout: { "line-cap": "round", "line-join": "round" } });
    if (!carte.getLayer("points-halo")) carte.addLayer({ id: "points-halo", type: "circle", source: "salons",
      paint: { "circle-color": couleur, "circle-blur": 1, "circle-opacity": ["case", ["get", "sel"], 0.55, 0.25],
               "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 6, 12, 14] } });
    const coeur = ["case", ["has", "pc"], ["get", "pc"], couleur];
    if (!carte.getLayer("points-coeur")) carte.addLayer({ id: "points-coeur", type: "circle", source: "salons",
      paint: { "circle-color": coeur, "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 2.2, 12, 5.5],
               "circle-stroke-color": ["case", ["has", "pc"], "#ffffff", "#05080c"], "circle-stroke-width": ["case", ["has", "pc"], 1.4, 1], "circle-opacity": ["case", ["get", "sel"], 1, 0.75] } });
    /* Le prénom du commercial sous le point, dès qu'on zoome sur une ville.
     * Seulement si le fond de carte sait écrire (sans réseau, le fond uni
     * n'a pas de polices : on garde alors les points seuls). */
    let polices = false;
    try { polices = !!(carte.getStyle() && carte.getStyle().glyphs); } catch (e) {}
    if (polices && !carte.getLayer("points-nom")) carte.addLayer({ id: "points-nom", type: "symbol", source: "salons", minzoom: 10.5,
      filter: ["has", "nm"],
      layout: { "text-field": ["get", "nm"], "text-font": ["Noto Sans Regular"], "text-size": 10.5,
                "text-offset": [0, 0.95], "text-anchor": "top", "text-optional": true, "text-padding": 1 },
      paint: { "text-color": ["case", ["has", "pc"], ["get", "pc"], "#C9D1DA"], "text-halo-color": "#05080c", "text-halo-width": 1.4 } });
  }

  function dessinerPoints() {
    if (!carte || !stylePret || !carte.getSource("salons")) return;
    const jour = choix.jour || jourLocal();
    const sel = choix.zones.length > 0;
    const f = [];
    for (const s of (salons && salons.salons) || []) {
      const c = categorie(s, jour);
      if (!filtres[c]) continue;
      if (!passeProprio(s)) continue;
      const pr = personneDe(s);
      const props = { i: s.i, c, sel: !sel || dansLaSelection(s) };
      if (pr) { props.pc = pr.couleur; props.nm = pr.nom; }
      f.push({ type: "Feature", geometry: { type: "Point", coordinates: [s.x, s.y] }, properties: props });
    }
    carte.getSource("salons").setData({ type: "FeatureCollection", features: f });
  }

  /* Les rappels respirent, comme un objectif sur la carte. */
  function pulser() {
    let t0 = performance.now();
    function pas(t) {
      if (!carte) return;
      if (stylePret && carte.getLayer("points-halo") && !document.hidden && vue3Active()) {
        const k = 1 + 0.35 * Math.sin((t - t0) / 420);
        carte.setPaintProperty("points-halo", "circle-radius",
          ["interpolate", ["linear"], ["zoom"], 6, ["case", ["==", ["get", "c"], "rappel"], 7 * k, 6], 12, ["case", ["==", ["get", "c"], "rappel"], 17 * k, 14]]);
      }
      setTimeout(() => requestAnimationFrame(pas), 90);
    }
    requestAnimationFrame(pas);
  }
  function vue3Active() { const v = $("v-tour"); return v && v.classList.contains("active"); }

  function tracerTournee() {
    for (const m of marqueurs) m.remove();
    marqueurs = [];
    if (!carte || !stylePret || !carte.getSource("route")) return;
    const arrets = proposition ? proposition.arrets.map((c) => c.s) : tourneeEnregistree().map((i) => parId[i]).filter(Boolean);
    if (!arrets.length) { carte.getSource("route").setData({ type: "FeatureCollection", features: [] }); return; }
    const depart = pointDeDepart();
    const ligne = [depart].concat(arrets).map((p) => [p.x, p.y]);
    carte.getSource("route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: ligne } });
    arrets.forEach((s, n) => {
      const d = el2("div", "repere", String(n + 1));
      d.addEventListener("click", (e) => { e.stopPropagation(); bulle(s.i, { lng: s.x, lat: s.y }); });
      marqueurs.push(new maplibre.Marker({ element: d }).setLngLat([s.x, s.y]).addTo(carte));
    });
    const dep = el2("div", "repere depart", "D");
    marqueurs.push(new maplibre.Marker({ element: dep }).setLngLat([depart.x, depart.y]).addTo(carte));
    cadrer(ligne);
  }
  function cadrer(coords) {
    if (!carte || !coords.length) return;
    let o = coords[0][0], e = o, s = coords[0][1], n = s;
    for (const [x, y] of coords) { o = Math.min(o, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    const large = window.matchMedia("(min-width: 900px)").matches;
    carte.fitBounds([[o, s], [e, n]], { padding: large ? { top: 60, bottom: 60, left: 420, right: 60 } : { top: 70, bottom: 300, left: 40, right: 40 }, maxZoom: 13, duration: 700 });
  }
  function tourneeEnregistree() {
    const t = tourneesDuJour.find((x) => x.membre_id === etat.moi.id);
    return t ? t.arrets : [];
  }
  function pointDeDepart() {
    if (choix.depart === "moi" && maPosition) return maPosition;
    return DEPOT;
  }

  function bulle(id, lngLat) {
    const s = parId[id];
    if (!s || !carte) return;
    const d = el2("div", "bulle");
    d.appendChild(el2("b", null, s.n));
    const pr = proprioDe(s);
    const qui = el2("div", "qui", pr ? (s.s === "client" ? "Client de " : "Suivi par ") + pr.nom
                                     : (s.s === "client" ? "Client sans commercial attitré" : "Libre — personne ne le suit"));
    if (pr) qui.style.setProperty("--c", pr.couleur);
    d.appendChild(qui);
    if (s.pl) {
      const vi = visiteurDe(s);
      const [a, m, j] = s.pl.split("-");
      d.appendChild(el2("div", "d", "Dernier passage le " + j + "/" + m + (vi ? " par " + vi.nom : "") + (s.p ? " · " + (LIB[s.p] || s.p) : "")));
    }
    d.appendChild(el2("div", "d", [s.v, RAISONS[(priorite(s, choix.jour || jourLocal(), new Set()) || {}).raison] || "", s.c ? s.c + " € HT" : ""].filter(Boolean).join(" · ")));
    const rang = el2("div", "rang");
    const f = el2("button", null, "Fiche");
    f.addEventListener("click", () => ouvrirSalon(id));
    rang.appendChild(f);
    if (proposition && !proposition.arrets.some((c) => c.s.i === id)) {
      const a = el2("button", null, "+ Tournée");
      a.addEventListener("click", () => { ajouterArret(id); popup.remove(); });
      rang.appendChild(a);
    }
    d.appendChild(rang);
    const popup = new maplibre.Popup({ closeButton: false, maxWidth: "260px", className: "popup-gta" }).setLngLat(lngLat).setDOMContent(d).addTo(carte);
  }

  async function ouvrirSalon(id) {
    try {
      const r = await fetch(API + "?partie=salon&id=" + encodeURIComponent(id));
      const d = await r.json();
      if (!d.ok) return;
      const s = d.salon;
      ouvrirFiche({ i: s.id, n: s.nom, a: s.adresse, cp: s.cp, v: s.ville, t: s.tel || "", c: s.statut === "client" ? 1 : 0,
                    ca: s.ca12, q: adr(s.adresse, s.cp, s.ville) || (s.lat + "," + s.lng) });
    } catch (e) {}
  }

  /* ---------- le panneau ---------- */
  function dessinerPanneau() {
    const p = $("tour-panneau");
    if (!p) return;
    p.textContent = "";
    const poignee = el2("button", "poignee-tour");
    poignee.setAttribute("aria-label", "Replier ou déplier le panneau");
    poignee.addEventListener("click", () => p.classList.toggle("replie"));
    p.appendChild(poignee);
    if (etat3 !== "repos") p.classList.remove("replie");
    if (etat3 === "repos") panneauRepos(p);
    else if (etat3 === "zones") panneauZones(p);
    else if (etat3 === "reglages") panneauReglages(p);
    else if (etat3 === "proposition") panneauProposition(p);
  }

  function panneauRepos(p) {
    const jour = jourLocal();
    const mienne = tourneeEnregistree();
    if (mienne.length) {
      p.appendChild(el2("div", "tete-tour", "Ma tournée d'aujourd'hui"));
      const t = tourneesDuJour.find((x) => x.membre_id === etat.moi.id);
      p.appendChild(el2("div", "sous-titre", mienne.length + " arrêts" + (t && t.km ? " · ≈ " + t.km + " km" : "") + (t && t.minutes ? " · ≈ " + Math.floor(t.minutes / 60) + " h " + String(t.minutes % 60).padStart(2, "0") : "")));
      listeArrets(p, mienne.map((i) => parId[i]).filter(Boolean).map((s) => ({ s, raison: null })), false);
      boutonsNavigation(p, mienne.map((i) => parId[i]).filter(Boolean));
    }
    /* Depuis le 4/12/2026 chacun prospecte partout : la région et le
     * propriétaire ne sont que des filtres. */
    choixRegion(p);
    choixProprio(p);
    const b = el2("button", "bouton", mienne.length ? "Préparer une autre tournée" : "Préparer ma tournée");
    b.addEventListener("click", () => { etat3 = "zones"; if (!choix.jour) choix.jour = jour; dessinerPanneau(); });
    p.appendChild(b);
    const autres = tourneesDuJour.filter((x) => x.membre_id !== etat.moi.id);
    if (autres.length) {
      p.appendChild(el2("div", "tete-tour petit", "L'équipe sur la route aujourd'hui"));
      for (const t of autres) p.appendChild(el2("div", "h-l", nomDe(t.membre_id) + " — " + (t.zones || []).map((z) => z.split(" / ").pop()).join(", ") + " · " + t.arrets.length + " arrêts"));
    }
    legende(p);
  }

  function legende(p) {
    const l = el2("div", "legende-carte");
    for (const c of Object.keys(LIBELLES)) {
      const b = el2("button", filtres[c] ? "on" : "", LIBELLES[c]);
      b.style.setProperty("--c", COULEURS[c]);
      b.addEventListener("click", () => { filtres[c] = !filtres[c]; b.className = filtres[c] ? "on" : ""; dessinerPoints(); });
      l.appendChild(b);
    }
    p.appendChild(l);
    const cs = couleursEquipe();
    const ids = Object.keys(cs);
    if (ids.length) {
      const e = el2("div", "legende-carte equipe");
      for (const id of ids) {
        const b = el2("button", filtreProprio === id ? "on" : "", etat.membres[id].nom);
        b.style.setProperty("--c", cs[id]);
        b.title = "Ne montrer que les salons de " + etat.membres[id].nom;
        b.addEventListener("click", () => {
          filtreProprio = filtreProprio === id ? "" : id;
          ecrire("carnet.carte.proprio", filtreProprio);
          for (const x of e.children) x.className = "";
          if (filtreProprio) b.className = "on";
          dessinerPoints();
        });
        e.appendChild(b);
      }
      p.appendChild(e);
    }
  }

  function panneauZones(p) {
    p.appendChild(el2("div", "tete-tour", "Où vas-tu ?"));
    p.appendChild(el2("div", "sous-titre", "Coche une province, un arrondissement ou des communes. Rouge : rappels dus · orange : clients."));
    const q = document.createElement("input");
    q.type = "search"; q.placeholder = "Chercher une commune, un arrondissement…";
    p.appendChild(q);
    const liste = el2("div", "arbre");
    const a = arbre();
    /* En un geste : toute la région affichée. */
    if (salons && (salons.region || regionVue)) {
      const tout = el2("button", "bouton leger", "Toute la région " + window.nomRegion(salons.region || regionVue));
      tout.addEventListener("click", () => { choix.zones = Object.keys(a); panneauZonesRafraichir(); });
      p.appendChild(tout);
    }
    p.appendChild(liste);
    const ouverts = new Set(choix.zones.map((k) => k.split(" / ")[0]));
    function ligne(cle, nom, o, niveau, enfants) {
      const coche = choix.zones.indexOf(cle) >= 0;
      const parentCoche = choix.zones.some((k) => cle.startsWith(k + " / "));
      const r = el2("div", "noeud n" + niveau + (coche || parentCoche ? " coche" : ""));
      const c = el2("button", "case-zone", coche || parentCoche ? "✓" : "");
      c.addEventListener("click", () => { basculer(cle); panneauZonesRafraichir(); });
      r.appendChild(c);
      const t = el2("button", "nom-zone", nom);
      t.addEventListener("click", () => {
        if (enfants) { if (ouverts.has(cle)) ouverts.delete(cle); else ouverts.add(cle); remplir(); }
        else { basculer(cle); panneauZonesRafraichir(); }
      });
      r.appendChild(t);
      const cpt = el2("span", "compte");
      cpt.appendChild(document.createTextNode(String(o.n)));
      if (o.rappel) { const x = el2("i", "r", " " + o.rappel); cpt.appendChild(x); }
      if (o.client) { const x = el2("i", "c", " " + o.client); cpt.appendChild(x); }
      r.appendChild(cpt);
      if (enfants) r.appendChild(el2("span", "fleche-zone", ouverts.has(cle) ? "▾" : "▸"));
      return r;
    }
    function remplir() {
      liste.textContent = "";
      const terme = (q.value || "").trim().toLowerCase();
      const zones = Object.keys(a).sort((x, y) => a[y].n - a[x].n);
      for (const z of zones) {
        const Z = a[z];
        const bassins = Object.keys(Z.bassins).sort((x, y) => Z.bassins[y].n - Z.bassins[x].n);
        if (terme) {
          for (const b of bassins) for (const v of Object.keys(Z.bassins[b].communes)) {
            if ((v + " " + b).toLowerCase().includes(terme)) liste.appendChild(ligne(z + " / " + b + " / " + v, v + " — " + b, Z.bassins[b].communes[v], 2, false));
          }
          continue;
        }
        liste.appendChild(ligne(z, z.replace(/^(BE|FR|LU) · /, ""), Z, 0, true));
        const pays = (z.match(/^(BE|FR|LU) · /) || [])[1];
        if (pays) liste.lastChild.querySelector(".nom-zone").prepend(el2("small", "pays", pays));
        if (!ouverts.has(z)) continue;
        for (const b of bassins) {
          const B = Z.bassins[b];
          liste.appendChild(ligne(z + " / " + b, b, B, 1, true));
          if (!ouverts.has(z + " / " + b)) continue;
          for (const v of Object.keys(B.communes).sort((x, y) => B.communes[y].n - B.communes[x].n)) {
            liste.appendChild(ligne(z + " / " + b + " / " + v, v, B.communes[v], 2, false));
          }
        }
      }
    }
    function panneauZonesRafraichir() {
      remplir();
      pied.firstChild.textContent = choix.zones.length ? compteSelection() + " salons dans ta sélection" : "Rien de coché";
      cadrerSelection();
    }
    q.addEventListener("input", remplir);
    remplir();
    const pied = el2("div", "pied-tour");
    pied.appendChild(el2("span", null, choix.zones.length ? compteSelection() + " salons dans ta sélection" : "Rien de coché"));
    const suite = el2("button", "bouton", "Continuer");
    suite.addEventListener("click", () => { if (!choix.zones.length) return; etat3 = "reglages"; dessinerPanneau(); });
    const retour = el2("button", "bouton leger", "Annuler");
    retour.addEventListener("click", () => { etat3 = "repos"; proposition = null; tracerTournee(); dessinerPanneau(); });
    pied.appendChild(suite); pied.appendChild(retour);
    p.appendChild(pied);
  }
  function compteSelection() { return ((salons && salons.salons) || []).filter(dansLaSelection).length; }
  function cadrerSelection() {
    const pts = ((salons && salons.salons) || []).filter(dansLaSelection).map((s) => [s.x, s.y]);
    if (pts.length) cadrer(pts);
  }

  function panneauReglages(p) {
    p.appendChild(el2("div", "tete-tour", "Ta journée"));
    p.appendChild(el2("div", "sous-titre", choix.zones.map((z) => z.split(" / ").pop().replace(/^(BE|FR|LU) · /, "")).join(" · ")));
    const jour = document.createElement("input");
    jour.type = "date"; jour.value = choix.jour || jourLocal();
    jour.addEventListener("change", () => { choix.jour = jour.value; ecrire(CLE_CHOIX, choix); dessinerPoints(); });
    p.appendChild(champ("Jour", jour));
    p.appendChild(el2("label", "ch", "Départ"));
    p.appendChild(segment([["depot", "Dépôt"], ["moi", "Ma position"]], choix.depart, async (v) => {
      if (v === "moi") await localiser();
      choix.depart = v; ecrire(CLE_CHOIX, choix);
    }));
    p.appendChild(el2("label", "ch", "Nombre d'arrêts"));
    p.appendChild(segment([[6, "6"], [8, "8"], [10, "10"], [12, "12"], [15, "15"]], choix.arrets, (v) => { choix.arrets = v; ecrire(CLE_CHOIX, choix); }));
    const msg = el2("div", "msg");
    p.appendChild(msg);
    const go = el2("button", "bouton", "Composer la tournée");
    go.addEventListener("click", async () => {
      choix.jour = jour.value || jourLocal();
      go.disabled = true; go.textContent = "Je compose…";
      const rdv = await rdvDuJour(choix.jour);
      await chargerTournees(choix.jour);
      const prop = composer(pointDeDepart(), Number(choix.arrets) || 10, choix.jour, new Set(rdv.map((x) => x.salon_id)));
      go.disabled = false; go.textContent = "Composer la tournée";
      if (!prop) { msg.textContent = "Aucun salon à voir dans cette sélection (tous vus récemment, ou sans position)."; msg.className = "msg ko"; return; }
      proposition = prop;
      etat3 = "proposition"; dessinerPanneau(); tracerTournee();
    });
    p.appendChild(go);
    const retour = el2("button", "bouton leger", "Changer de zones");
    retour.addEventListener("click", () => { etat3 = "zones"; dessinerPanneau(); });
    p.appendChild(retour);
  }
  function segment(options, valeur, quand) {
    const s = el2("div", "segment");
    for (const [v, t] of options) {
      const b = el2("button", String(v) === String(valeur) ? "on" : "", t);
      b.addEventListener("click", async () => { for (const o of s.children) o.className = ""; b.className = "on"; await quand(v); });
      s.appendChild(b);
    }
    return s;
  }
  function localiser() {
    return new Promise((ok) => {
      if (!navigator.geolocation) return ok(null);
      navigator.geolocation.getCurrentPosition((pos) => {
        maPosition = { nom: "Ma position", y: pos.coords.latitude, x: pos.coords.longitude };
        ok(maPosition);
      }, () => ok(null), { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    });
  }

  function panneauProposition(p) {
    const pr = proposition;
    p.appendChild(el2("div", "tete-tour", "Ta tournée · " + new Date(choix.jour + "T12:00:00Z").toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })));
    p.appendChild(el2("div", "sous-titre", pr.arrets.length + " arrêts · ≈ " + pr.km + " km · ≈ " + Math.floor(pr.minutes / 60) + " h " + String(pr.minutes % 60).padStart(2, "0") + " (20 min par arrêt)"));
    const zonesChoisies = new Set(choix.zones.map((z) => z.split(" / ").slice(0, 2).join(" / ")));
    const conflits = tourneesDuJour.filter((t) => t.membre_id !== etat.moi.id && (t.zones || []).some((z) => zonesChoisies.has(z.split(" / ").slice(0, 2).join(" / "))));
    for (const t of conflits) p.appendChild(el2("div", "bandeau", nomDe(t.membre_id) + " a déjà prévu cette zone ce jour-là (" + t.arrets.length + " arrêts)."));
    listeArrets(p, pr.arrets, true);
    const msg = el2("div", "msg");
    p.appendChild(msg);
    const ok = el2("button", "bouton", "Enregistrer la tournée");
    ok.addEventListener("click", async () => {
      ok.disabled = true;
      const corps = { action: "tournee-enregistrer", jour: choix.jour, zones: choix.zones.slice(), depart: choix.depart,
                      arrets: pr.arrets.map((c) => c.s.i), km: pr.km, minutes: pr.minutes };
      let r;
      try { r = await poster(corps); } catch (e) { enfiler(corps); r = { ok: true, attente: true }; }
      ok.disabled = false;
      if (!r.ok) { msg.textContent = (r.d && (r.d.erreur || r.d.message)) || "Pas enregistré."; msg.className = "msg ko"; return; }
      await chargerTournees(jourLocal());
      if (choix.jour === jourLocal()) { proposition = null; etat3 = "repos"; }
      else { msg.textContent = "Enregistrée pour le " + choix.jour.split("-").reverse().join("/") + ". Elle est dans le planning."; msg.className = "msg ok"; }
      dessinerPanneau(); tracerTournee();
      if (window.apresSynchro) window.apresSynchro();
    });
    p.appendChild(ok);
    boutonsNavigation(p, pr.arrets.map((c) => c.s));
    const refaire = el2("button", "bouton leger", "Recomposer");
    refaire.addEventListener("click", () => { etat3 = "reglages"; proposition = null; tracerTournee(); dessinerPanneau(); });
    p.appendChild(refaire);
  }

  function listeArrets(p, arrets, modifiable) {
    const l = el2("div", "arrets");
    arrets.forEach((c, n) => {
      const r = el2("div", "arret");
      r.appendChild(el2("span", "num-arret", String(n + 1)));
      const g = el2("button", "g");
      g.appendChild(el2("div", "t", c.s.n));
      const det = [c.s.v, c.raison ? RAISONS[c.raison] : (c.s.p ? "noté : " + (LIB[c.s.p] || c.s.p) : "")].filter(Boolean).join(" · ");
      g.appendChild(el2("div", "d", det));
      g.addEventListener("click", () => ouvrirSalon(c.s.i));
      r.appendChild(g);
      const w = el2("a", "waze", "Waze");
      w.href = lienWaze(c.s); w.target = "_blank"; w.rel = "noopener";
      r.appendChild(w);
      if (modifiable) {
        const x = el2("button", "retirer", "✕");
        x.title = "Retirer de la tournée";
        x.addEventListener("click", () => { proposition.arrets.splice(n, 1); recalculer(); dessinerPanneau(); tracerTournee(); });
        r.appendChild(x);
      }
      l.appendChild(r);
    });
    p.appendChild(l);
  }
  function recalculer() {
    const dep = pointDeDepart();
    deuxOpt(dep, proposition.arrets);
    let t = 0, prec = dep;
    for (const c of proposition.arrets) { t += km(prec, c.s); prec = c.s; }
    t += km(prec, dep);
    proposition.km = Math.round(t);
    proposition.minutes = Math.round(t / 45 * 60 + proposition.arrets.length * 20);
  }
  function ajouterArret(id) {
    const s = parId[id];
    if (!s || !proposition) return;
    proposition.arrets.push({ s, p: 0, raison: (priorite(s, choix.jour, new Set()) || {}).raison || "prospect" });
    recalculer(); dessinerPanneau(); tracerTournee();
  }
  function boutonsNavigation(p, arrets) {
    if (!arrets.length) return;
    const dep = pointDeDepart();
    const blocs = [];
    for (let i = 0; i < arrets.length; i += 9) blocs.push(arrets.slice(i, i + 9));
    const r = el2("div", "rang-nav");
    blocs.forEach((b, i) => {
      const depart = i === 0 ? dep : blocs[i - 1][blocs[i - 1].length - 1];
      const a = el2("a", "bouton leger", blocs.length > 1 ? "Maps · étapes " + (i * 9 + 1) + "–" + (i * 9 + b.length) : "Ouvrir dans Google Maps");
      a.href = lienMaps([depart].concat(b)); a.target = "_blank"; a.rel = "noopener";
      r.appendChild(a);
    });
    p.appendChild(r);
  }

  /* ---------- l'écran ---------- */
  async function montrerTournee() {
    const v = $("v-tour");
    if (!v.dataset.carte) {
      v.dataset.carte = "1";
      const ancien = $("tour-ancien");
      if (ancien) ancien.classList.add("cache");
      const zone = el2("div", "carte-zone"); zone.id = "carte";
      const pan = el2("section", "tour-panneau"); pan.id = "tour-panneau";
      const loc = el2("button", "bouton-loc", "◎");
      loc.title = "Me localiser";
      loc.addEventListener("click", async () => {
        const p = await localiser();
        if (p && carte) {
          carte.flyTo({ center: [p.x, p.y], zoom: 11.5, duration: 800 });
          const d = el2("div", "moi-point");
          marqueurs.push(new maplibre.Marker({ element: d }).setLngLat([p.x, p.y]).addTo(carte));
        }
      });
      v.appendChild(zone); v.appendChild(loc); v.appendChild(pan);
    }
    await chargerSalons(false);
    await chargerTournees(jourLocal());
    dessinerPanneau();
    await ouvrirCarte();
    if (carte) { carte.resize(); dessinerPoints(); tracerTournee(); }
    chargerSalons(true).then(() => { dessinerPoints(); if (etat3 === "repos") dessinerPanneau(); });
  }

  window.montrerTournee = montrerTournee;
  window.__carte = () => carte;
  window.carteRafraichir = () => { if (carte) { dessinerPoints(); tracerTournee(); } };
})();
