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
import { echapper } from "../_boutique.js";

export const LANGUES = ["fr", "en", "nl", "de", "tr"];

const UI = {
  fr: { pot: "Le produit", ouvert: "Ouvert", planche: "La texture", tenue: "Tenue", brillance: "Brillance",
        type: "Type", format: "Format", sur5: "sur 5", emploi: "Comment l'utiliser", choisir: "Laquelle choisir ?",
        ajouter: "Ajouter au panier", ajoute: "au panier.", panier: "Panier", accueil: "Accueil", boutique: "Boutique",
        prix: "Prix particulier, TVA comprise", famille: "Dans la même famille", echelle: "La tenue, de souple à très ferme",
        ruban: "Livraison offerte dès", expedie: "Expédition sous 2 jours ouvrables", pays: "Belgique, France, Luxembourg",
        bientot: "Bientôt disponible.", indispo: "Indisponible pour le moment.", tout: "Voir toute la famille", langue: "Langue" },
  en: { pot: "The product", ouvert: "Open", planche: "The texture", tenue: "Hold", brillance: "Shine",
        type: "Type", format: "Size", sur5: "out of 5", emploi: "How to use", choisir: "Which one to choose?",
        ajouter: "Add to basket", ajoute: "in your basket.", panier: "Basket", accueil: "Home", boutique: "Shop",
        prix: "Retail price, VAT included", famille: "From the same family", echelle: "Hold, from flexible to very firm",
        ruban: "Free delivery from", expedie: "Dispatched within 2 working days", pays: "Belgium, France, Luxembourg",
        bientot: "Coming soon.", indispo: "Currently unavailable.", tout: "See the whole family", langue: "Language" },
  nl: { pot: "Het product", ouvert: "Open", planche: "De textuur", tenue: "Hold", brillance: "Glans",
        type: "Type", format: "Formaat", sur5: "op 5", emploi: "Hoe te gebruiken", choisir: "Welke kiezen?",
        ajouter: "In winkelmandje", ajoute: "in je winkelmandje.", panier: "Mandje", accueil: "Home", boutique: "Shop",
        prix: "Particuliere prijs, btw inbegrepen", famille: "Uit dezelfde reeks", echelle: "Hold, van flexibel tot zeer stevig",
        ruban: "Gratis levering vanaf", expedie: "Verzonden binnen 2 werkdagen", pays: "België, Frankrijk, Luxemburg",
        bientot: "Binnenkort beschikbaar.", indispo: "Momenteel niet beschikbaar.", tout: "Bekijk de hele reeks", langue: "Taal" },
  de: { pot: "Das Produkt", ouvert: "Offen", planche: "Die Textur", tenue: "Halt", brillance: "Glanz",
        type: "Typ", format: "Größe", sur5: "von 5", emploi: "Anwendung", choisir: "Welches passt?",
        ajouter: "In den Warenkorb", ajoute: "im Warenkorb.", panier: "Warenkorb", accueil: "Start", boutique: "Shop",
        prix: "Privatkundenpreis inkl. MwSt.", famille: "Aus derselben Serie", echelle: "Halt, von flexibel bis sehr stark",
        ruban: "Kostenlose Lieferung ab", expedie: "Versand innerhalb von 2 Werktagen", pays: "Belgien, Frankreich, Luxemburg",
        bientot: "Bald verfügbar.", indispo: "Derzeit nicht verfügbar.", tout: "Ganze Serie ansehen", langue: "Sprache" },
  tr: { pot: "Ürün", ouvert: "Açık", planche: "Doku", tenue: "Tutuş", brillance: "Parlaklık",
        type: "Tür", format: "Boyut", sur5: "/ 5", emploi: "Nasıl kullanılır", choisir: "Hangisini seçmeli?",
        ajouter: "Sepete ekle", ajoute: "sepette.", panier: "Sepet", accueil: "Ana sayfa", boutique: "Mağaza",
        prix: "Perakende fiyat, KDV dahil", famille: "Aynı seriden", echelle: "Tutuş, esnekten çok güçlüye",
        ruban: "Ücretsiz teslimat:", expedie: "2 iş günü içinde kargoda", pays: "Belçika, Fransa, Lüksemburg",
        bientot: "Yakında.", indispo: "Şu anda mevcut değil.", tout: "Tüm seriyi gör", langue: "Dil" },
};

export function langueDe(request) {
  const l = String(new URL(request.url).searchParams.get("l") || "").toLowerCase();
  return LANGUES.includes(l) ? l : "fr";
}
export const mots = (l) => UI[l] || UI.fr;

/* Deux fichiers lus une fois par instance. Ne lèvent jamais : sans eux, la
   fiche redevient celle d'avant, avec sa seule photo. */
const memoire = {};
async function lire(request, chemin) {
  const m = memoire[chemin];
  if (m && Date.now() < m.fin) return m.v;
  let v = {};
  try { const r = await fetch(new URL(chemin, request.url)); if (r.ok) v = await r.json(); } catch (e) { v = {}; }
  memoire[chemin] = { v, fin: Date.now() + 10 * 60 * 1000 };
  return v;
}
export const planches = (request) => lire(request, "/assets/data/planches.json");
export const conseils = async (request) => (await lire(request, "/assets/data/conseils.json")).fiches || {};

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
  const n = String(p.nom_court || p.nom);
  const m = n.match(/\b(M\d{1,2}|S\d|B4|C3|P1|P5\+?|X\d)\b/);
  if (!m) return { code: "", reste: n };
  return { code: m[1], reste: n.replace(m[0], "").replace(/\s+/g, " ").trim() };
}

export function galerie(p, pl, l) {
  const f = (pl.produits || {})[String(p.ean)];
  const u = mots(l);
  const vues = [{ cle: "pot", nom: u.pot, img: `/assets/img/products/${p.image}`,
    html: `<img src="/assets/img/products/${echapper(p.image)}" alt="${echapper(p.nom)}" width="900" height="900" fetchpriority="high" />` }];
  if (f && f.pot) vues.push({ cle: "ouvert", nom: u.ouvert, img: `/assets/img/pots-ouverts/${p.ean}.webp`,
    html: `<img src="/assets/img/pots-ouverts/${echapper(p.ean)}.webp" alt="${echapper(p.nom_court || p.nom)} — ${echapper(u.ouvert)}" width="726" height="726" loading="lazy" decoding="async" />` });
  if (f) {
    const [g, h, s, b] = f.t.map((c) => mot(pl, c, l));
    const t = titrePlanche(p);
    vues.push({ cle: "planche", nom: u.planche, img: `/assets/img/matiere/${f.m}.webp`,
      html: `<div class="planche">
        <img class="pl-logo" src="/assets/img/nishman.svg" alt="" width="188" height="100" />
        <img class="pl-mat" src="/assets/img/matiere/${echapper(f.m)}.webp" alt="" width="580" height="300" loading="lazy" decoding="async" />
        <p class="pl-g">${echapper(g)}</p>
        <p class="pl-h"><b>${echapper(h)}</b><span>${echapper(s)}</span></p>
        <p class="pl-b">${echapper(b)}</p>
        <div class="pl-pied">
          <strong class="${t.code ? "" : "pl-long"}">${t.code ? echapper(t.code) + "<br />" : ""}<small>${echapper(t.reste)}</small></strong>
          <dl>
            ${f.n ? `<dt>${echapper(u.tenue)}</dt><dd>${points(f.n[0])}</dd><dt>${echapper(u.brillance)}</dt><dd>${points(f.n[1])}</dd>` : ""}
            ${p.volume ? `<dt>${echapper(u.format)}</dt><dd>${echapper(p.volume)}</dd>` : ""}
          </dl>
        </div>
      </div>` });
  }
  if (vues.length === 1) return `<div class="fiche-visuel">${vues[0].html}</div>`;
  return `<div class="gal" data-galerie>
    <div class="gal-piste" tabindex="0" role="group" aria-label="${echapper(p.nom_court || p.nom)}">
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

/* L'échelle de tenue : seulement les produits dont la note est imprimée par
   la marque. Une note devinée ferait choisir le mauvais pot. */
export function echelle(p, liste, pl, l) {
  const moi = (pl.produits || {})[String(p.ean)];
  if (!moi || !moi.n) return "";
  const u = mots(l);
  const suf = l === "fr" ? "" : "?l=" + l;
  const rang = liste.map((x) => ({ x, f: pl.produits[String(x.ean)] })).filter((o) => o.f && o.f.n)
    .sort((a, b) => a.f.n[0] - b.f.n[0]);
  return `<div class="fiche-bloc ech"><h2>${echapper(u.echelle)}</h2><ul>${rang.map(({ x, f }) => {
    const c = titrePlanche(x).code || x.nom_court;
    const ici = x.ean === p.ean;
    return `<li><a href="/boutique/${echapper(x.slug)}/${suf}"${ici ? ' aria-current="page"' : ""}><b>${echapper(c)}</b><span>${echapper(mot(pl, f.t[0], l))}</span>${points(f.n[0])}</a></li>`;
  }).join("")}</ul></div>`;
}

export function choixLangue(l, slug) {
  return `<nav class="langs" aria-label="${echapper(mots(l).langue)}">${LANGUES.map((x) =>
    `<a href="/boutique/${echapper(slug)}/${x === "fr" ? "" : "?l=" + x}" lang="${x}"${x === l ? ' aria-current="true"' : ""}>${x.toUpperCase()}</a>`).join("")}</nav>`;
}
