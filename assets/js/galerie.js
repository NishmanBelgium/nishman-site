/* Les vignettes suivent le doigt, et le doigt suit les vignettes. */
(function () {
  function brancher(racine) { racine.querySelectorAll("[data-galerie]").forEach(function (g) {
    var piste = g.querySelector(".gal-piste"), min = g.querySelectorAll("[data-vue]");
    var doux = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    function marquer(n) { min.forEach(function (b, i) { if (i === n) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); }); }
    min.forEach(function (b, i) { b.addEventListener("click", function () {
      piste.scrollTo({ left: i * piste.clientWidth, behavior: doux ? "smooth" : "auto" }); marquer(i); }); });
    var t; piste.addEventListener("scroll", function () { clearTimeout(t); t = setTimeout(function () {
      marquer(Math.round(piste.scrollLeft / piste.clientWidth)); }, 60); }, { passive: true });
  }); }
  brancher(document);
  window.NishmanBrancherGalerie = brancher;
  /* Bande des derniers posts : construite depuis un fichier de données, pour
     qu'un nouveau post n'oblige jamais à toucher à la page. */
  var josh = document.getElementById("josh");
  if (josh && Date.now() > Date.parse("2027-01-22T23:59:00+01:00")) josh.hidden = true;
  var bande = document.getElementById("mvt");
  if (!bande) return;
  fetch("/assets/data/instagram.json?j=" + new Date().toISOString().slice(0, 10)).then(function (r) { return r.json(); }).then(function (d) {
    var ul = bande.querySelector("ul");
    d.posts.slice(0, 4).forEach(function (p) {
      var li = document.createElement("li"), a = document.createElement("a"), s = document.createElement("span"), m;
      a.href = p.lien; a.target = "_blank"; a.rel = "noopener"; s.textContent = p.titre;
      if (p.video) { m = document.createElement("video"); m.muted = true; m.loop = true; m.playsInline = true; m.preload = "none"; m.poster = p.image; m.dataset.src = p.video; }
      else { m = document.createElement("img"); m.src = p.image; m.alt = ""; m.loading = "lazy"; }
      a.append(m, s); li.append(a); ul.append(li);
    });
    if (ul.children.length) bande.hidden = false;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) {
      var v = e.target;
      if (e.isIntersecting) { if (!v.src) v.src = v.dataset.src; v.play().catch(function () {}); } else v.pause();
    }); }, { threshold: .4 });
    bande.querySelectorAll("video").forEach(function (v) { io.observe(v); });
  }).catch(function () {});
})();
