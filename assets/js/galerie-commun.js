/* ==========================================================================
   LA GALERIE D'UNE FICHE : le pot, le pot ouvert, la planche annotée.

   La planche reprend la texture photographiée par l'usine, mais ses légendes
   sont du vrai texte : elles changent de langue avec la page, restent nettes
   à tous les zooms et se lisent au lecteur d'écran. La contenance affichée
   vient de NOTRE catalogue — les planches de la marque annoncent parfois un
   format que nous ne vendons pas.

   Le premier visuel reste notre packshot : ses couleurs sont celles du pot
   réel. Les photos de la marque tirent plusieurs couvercles vers une autre
   teinte (relevé du 30/12/2026).
   ========================================================================== */
/* Partagé : la fiche de la boutique (Function Cloudflare) et la fiche du
   catalogue pro (navigateur, import dynamique) dessinent la MÊME galerie. */
export function echapper(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export const LANGUES = ["fr", "en", "nl", "de", "tr"];

const UI = {
  fr: { pot: "Le produit", boite: "La boîte", ouvert: "Ouvert", planche: "La texture", tenue: "Tenue", brillance: "Brillance",
        type: "Type", format: "Format", sur5: "sur 5", emploi: "Comment l'utiliser", choisir: "Laquelle choisir ?",
        ajouter: "Ajouter au panier", ajoute: "au panier.", panier: "Panier", accueil: "Accueil", boutique: "Boutique",
        prix: "Prix particulier, TVA comprise", famille: "Dans la même famille", echelle: "Toute la gamme, dans l'ordre",
        ruban: "Livraison offerte dès", expedie: "Expédition sous 2 jours ouvrables", pays: "Belgique, France, Luxembourg",
        bientot: "Bientôt disponible.", indispo: "Indisponible pour le moment.", tout: "Voir toute la famille", langue: "Langue" },
  en: { pot: "The product", boite: "The box", ouvert: "Open", planche: "The texture", tenue: "Hold", brillance: "Shine",
        type: "Type", format: "Size", sur5: "out of 5", emploi: "How to use", choisir: "Which one to choose?",
        ajouter: "Add to basket", ajoute: "in your basket.", panier: "Basket", accueil: "Home", boutique: "Shop",
        prix: "Retail price, VAT included", famille: "From the same family", echelle: "The whole range, in order",
        ruban: "Free delivery from", expedie: "Dispatched within 2 working days", pays: "Belgium, France, Luxembourg",
        bientot: "Coming soon.", indispo: "Currently unavailable.", tout: "See the whole family", langue: "Language" },
  nl: { pot: "Het product", boite: "De doos", ouvert: "Open", planche: "De textuur", tenue: "Hold", brillance: "Glans",
        type: "Type", format: "Formaat", sur5: "op 5", emploi: "Hoe te gebruiken", choisir: "Welke kiezen?",
        ajouter: "In winkelmandje", ajoute: "in je winkelmandje.", panier: "Mandje", accueil: "Home", boutique: "Shop",
        prix: "Particuliere prijs, btw inbegrepen", famille: "Uit dezelfde reeks", echelle: "De hele reeks, op volgorde",
        ruban: "Gratis levering vanaf", expedie: "Verzonden binnen 2 werkdagen", pays: "België, Frankrijk, Luxemburg",
        bientot: "Binnenkort beschikbaar.", indispo: "Momenteel niet beschikbaar.", tout: "Bekijk de hele reeks", langue: "Taal" },
  de: { pot: "Das Produkt", boite: "Die Box", ouvert: "Offen", planche: "Die Textur", tenue: "Halt", brillance: "Glanz",
        type: "Typ", format: "Größe", sur5: "von 5", emploi: "Anwendung", choisir: "Welches passt?",
        ajouter: "In den Warenkorb", ajoute: "im Warenkorb.", panier: "Warenkorb", accueil: "Start", boutique: "Shop",
        prix: "Privatkundenpreis inkl. MwSt.", famille: "Aus derselben Serie", echelle: "Die ganze Serie, der Reihe nach",
        ruban: "Kostenlose Lieferung ab", expedie: "Versand innerhalb von 2 Werktagen", pays: "Belgien, Frankreich, Luxemburg",
        bientot: "Bald verfügbar.", indispo: "Derzeit nicht verfügbar.", tout: "Ganze Serie ansehen", langue: "Sprache" },
  tr: { pot: "Ürün", boite: "Kutu", ouvert: "Açık", planche: "Doku", tenue: "Tutuş", brillance: "Parlaklık",
        type: "Tür", format: "Boyut", sur5: "/ 5", emploi: "Nasıl kullanılır", choisir: "Hangisini seçmeli?",
        ajouter: "Sepete ekle", ajoute: "sepette.", panier: "Sepet", accueil: "Ana sayfa", boutique: "Mağaza",
        prix: "Perakende fiyat, KDV dahil", famille: "Aynı seriden", echelle: "Tüm seri, sırayla",
        ruban: "Ücretsiz teslimat:", expedie: "2 iş günü içinde kargoda", pays: "Belçika, Fransa, Lüksemburg",
        bientot: "Yakında.", indispo: "Şu anda mevcut değil.", tout: "Tüm seriyi gör", langue: "Dil" },
};

export const mots = (l) => UI[l] || UI.fr;

function mot(pl, cle, l) {
  const v = (pl.mots || {})[cle];
  return v ? v[LANGUES.indexOf(l)] || v[0] : "";
}

export function points(n) {
  let s = "";
  for (let i = 1; i <= 5; i++) s += `<i${i <= n ? ' class="on"' : ""}></i>`;
  return `<span class="pts" aria-hidden="true">${s}</span>`;
}

/* Le nom court sans son bavardage : « MATTE PASTE ARGAN M1 » donne M1 en
   grand et le reste en dessous. Sans code reconnaissable, le nom entier. */
function titrePlanche(p) {
  const n = String(p.nom_court || p.nom || p.name);
  const m = n.match(/\b(M\d{1,2}|S\d|B4|C3|P1|P5\+?|X\d)(?=\s|$)/);
  if (!m) return { code: "", reste: n };
  return { code: m[1], reste: n.replace(m[0], "").replace(/\s+/g, " ").trim() };
}

export function galerie(p, pl, l) {
  const f = (pl.produits || {})[String(p.ean)];
  const u = mots(l);
  const vues = [{ cle: "pot", nom: u.pot, img: `/assets/img/products/${p.image}`,
    html: `<img src="/assets/img/products/${echapper(p.image)}" alt="${echapper(p.nom || p.name)}" width="800" height="800" fetchpriority="high" />` }];
  // Les autres vues de la marque : pot ouvert, boîte. Même décor, même taille.
  for (const v of (f && f.v) || []) vues.push({ cle: v, nom: u[v], img: `/assets/img/vues/${p.ean}-${v}.webp?v=2`,
    html: `<img src="/assets/img/vues/${echapper(p.ean)}-${v}.webp?v=2" alt="${echapper(p.nom_court || p.nom || p.name)} — ${echapper(u[v])}" width="800" height="800" loading="lazy" decoding="async" />` });
  if (f && f.t) {
    const [g, h, s, b] = f.t.map((c) => mot(pl, c, l));
    const t = titrePlanche(p);
    vues.push({ cle: "planche", nom: u.planche, img: `/assets/img/matiere/${f.m}.webp?v=2`,
      html: `<div class="planche">
        <img class="pl-logo" src="/assets/img/nishman.svg" alt="" width="188" height="100" />
        <img class="pl-mat" src="/assets/img/matiere/${echapper(f.m)}.webp?v=2" alt="" width="580" height="300" loading="lazy" decoding="async" />
        <p class="pl-g">${echapper(g)}</p>
        <p class="pl-h"><b>${echapper(h)}</b><span>${echapper(s)}</span></p>
        <p class="pl-b">${echapper(b)}</p>
        <div class="pl-pied">
          <strong class="${t.code ? "" : "pl-long"}">${t.code ? echapper(t.code) + "<br />" : ""}<small>${echapper(t.reste)}</small></strong>
          <dl>
            ${f.n ? `<dt>${echapper(u.tenue)}</dt><dd>${points(f.n[0])}</dd><dt>${echapper(u.brillance)}</dt><dd>${points(f.n[1])}</dd>` : ""}
            ${p.volume && String(p.volume).length < 15 ? `<dt>${echapper(u.format)}</dt><dd>${echapper(p.volume)}</dd>` : ""}
          </dl>
        </div>
      </div>` });
  }
  if (vues.length === 1) return `<div class="fiche-visuel">${vues[0].html}</div>`;
  return `<div class="gal" data-galerie>
    <div class="gal-piste" tabindex="0" role="group" aria-label="${echapper(p.nom_court || p.nom || p.name)}">
      ${vues.map((v, i) => `<figure class="gal-vue gal-${v.cle}" id="vue-${i}">${v.html}</figure>`).join("\n      ")}
    </div>
    <div class="gal-min">
      ${vues.map((v, i) => `<button type="button" data-vue="${i}"${i ? "" : ' aria-current="true"'}><img src="${echapper(v.img)}" alt="" width="120" height="120" loading="lazy" /><span>${echapper(v.nom)}</span></button>`).join("\n      ")}
    </div>
  </div>`;
}

export function notes(f, l) {
  if (!f || !f.n) return "";
  const u = mots(l);
  return `<ul class="fiche-notes">
      <li><span>${echapper(u.tenue)}</span>${points(f.n[0])}<b>${f.n[0]} ${echapper(u.sur5)}</b></li>
      <li><span>${echapper(u.brillance)}</span>${points(f.n[1])}<b>${f.n[1]} ${echapper(u.sur5)}</b></li>
    </ul>`;
}

/* L'ORDRE D'UNE GAMME : M1, M2, M3… et jamais l'ordre du fichier.
   Le rang dit la série (M, puis 08, puis C3), le numéro range dedans. */
export function numero(p) {
  const n = String(p.nom_court || p.nom || p.name || "").toUpperCase();
  let m = n.match(/\b([MSPXBCW])(\d{1,2})(\+?)(?=\s|$|\b)/);
  if (m) return { code: m[1] + m[2] + m[3], serie: "MSPXBCW".indexOf(m[1]), num: +m[2] };
  m = n.match(/(?:NO[:.]?\s*|N[°.]\s*|\bWAX\s+|\bCOLOGNE\s+(?:NO[:.]?\s*)?|2IN1\s+|\bPHASE CONDITIONER\s+|^(?=\d+\s*-))(\d{1,2})(?=\s|$|-)/);
  if (m) return { code: String(+m[1]).padStart(2, "0"), serie: 3.5, num: +m[1] };
  return { code: "", serie: 99, num: 0 };
}
export function ranger(liste) {
  const milli = (p) => parseInt(p.volume, 10) || 0;
  const nom = (p) => String(p.nom_court || p.nom || p.name || "");
  return liste.slice().sort((a, b) => {
    const x = numero(a), y = numero(b);
    return x.serie - y.serie || x.num - y.num || milli(b) - milli(a) || nom(a).localeCompare(nom(b), "fr", { numeric: true });
  });
}

/* La gamme entière, dans l'ordre, sur chaque fiche. La tenue n'est montrée
   que si la marque l'imprime : une note devinée ferait choisir le mauvais pot. */
export function echelle(p, liste, pl, l) {
  const rang = ranger(liste || []);
  if (rang.length < 2) return "";
  const u = mots(l), suf = l === "fr" ? "" : "?l=" + l;
  const lignes = rang.map((x) => {
    const f = (pl.produits || {})[String(x.ean)];
    const code = numero(x).code;
    const nom = String(x.nom_court || x.nom);
    const doublon = rang.some((o) => o !== x && numero(o).code === code && code && o.volume !== x.volume);
    const dit = f && (f.n || x.famille === "Mat Wax") ? mot(pl, f.t[0], l) : nom.replace(new RegExp("\\b" + code.replace("+", "\\+") + "(?=\\s|$)"), "").replace(/^[\s-]+|\s+(?=\s)/g, "").trim() || nom;
    return `<li><a href="/boutique/${echapper(x.slug)}/${suf}"${x.ean === p.ean ? ' aria-current="page"' : ""}><b>${echapper(code)}</b><span>${echapper(dit)}${doublon && x.volume ? ` <em>${echapper(x.volume)}</em>` : ""}</span>${f && f.n ? points(f.n[0]) : ""}</a></li>`;
  }).join("");
  const corps = `<h2>${echapper(u.echelle)} <em>${rang.length}</em></h2>`;
  return rang.length > 14
    ? `<details class="fiche-bloc ech"><summary>${corps}</summary><ul>${lignes}</ul></details>`
    : `<div class="fiche-bloc ech">${corps}<ul>${lignes}</ul></div>`;
}

export function choixLangue(l, slug) {
  return `<nav class="langs" aria-label="${echapper(mots(l).langue)}">${LANGUES.map((x) =>
    `<a href="/boutique/${echapper(slug)}/${x === "fr" ? "" : "?l=" + x}" lang="${x}"${x === l ? ' aria-current="true"' : ""}>${x.toUpperCase()}</a>`).join("")}</nav>`;
}
