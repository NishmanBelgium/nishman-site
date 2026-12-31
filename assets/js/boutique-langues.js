/* La boutique en cinq langues. Le français reste écrit dans la page et sert de
   clé : un mot absent d'ici s'affiche en français, jamais en blanc.
   Le choix est partagé avec le catalogue pro (nishman-lang) et l'adresse ?l=. */
(function () {
  "use strict";
  var LISTE = ["fr", "en", "nl", "de", "tr"];
  var T = {
 "Nouvel arrivage": ["New arrivals", "Nieuw binnen", "Neu eingetroffen", "Yeni gelenler"],
 "Les coffrets sont de retour, avec de nouvelles Colognes et de nouvelles teintes.": ["The gift sets are back, along with new colognes and new shades.", "De geschenksets zijn terug, samen met nieuwe eaux de cologne en nieuwe tinten.", "Die Geschenksets sind zurück, dazu neue Eaux de Cologne und neue Farbtöne.", "Hediye setleri geri döndü; yeni kolonyalar ve yeni tonlar da geldi."],
 "Voir tout l'arrivage": ["See all new arrivals", "Alle nieuwigheden bekijken", "Alle Neuheiten ansehen", "Tüm yenileri gör"],
 "De retour": ["Back in stock", "Terug", "Wieder da", "Yeniden stokta"],
 "Nouveau": ["New", "Nieuw", "Neu", "Yeni"],
 "Vous cherchez quoi ?": [
  "What are you looking for?",
  "Wat zoek je?",
  "Was suchst du?",
  "Ne arıyorsunuz?"
 ],
 "Voir tous les produits": [
  "See all products",
  "Alle producten bekijken",
  "Alle Produkte ansehen",
  "Tüm ürünleri gör"
 ],
 "Coiffage": [
  "Hair styling",
  "Haarstyling",
  "Haarstyling",
  "Saç şekillendirme"
 ],
 "Soin des cheveux": [
  "Hair care",
  "Haarverzorging",
  "Haarpflege",
  "Saç bakımı"
 ],
 "Rasage": [
  "Shaving",
  "Scheren",
  "Rasur",
  "Tıraş"
 ],
 "Eaux de Cologne": [
  "Colognes",
  "Eau de cologne",
  "Eau de Cologne",
  "Kolonyalar"
 ],
 "Soin du visage": [
  "Skin care",
  "Gezichtsverzorging",
  "Gesichtspflege",
  "Cilt bakımı"
 ],
 "Barbe et moustache": [
  "Beard & moustache",
  "Baard en snor",
  "Bart & Schnurrbart",
  "Sakal ve bıyık"
 ],
 "Coloration": [
  "Hair colour",
  "Haarkleuring",
  "Haarfarbe",
  "Saç boyası"
 ],
 "Men's Hairdresser of the Year 2025 et 2026. Au showroom Nishman en janvier : gala et séminaire le samedi 23, formation en petit groupe le dimanche 24.": [
  "Men's Hairdresser of the Year 2025 and 2026. At the Nishman showroom in January: gala and seminar on Saturday 23, small-group training on Sunday 24.",
  "Men's Hairdresser of the Year 2025 en 2026. In de Nishman-showroom in januari: gala en seminarie op zaterdag 23, opleiding in kleine groep op zondag 24.",
  "Men's Hairdresser of the Year 2025 und 2026. Im Nishman-Showroom im Januar: Gala und Seminar am Samstag, 23., Schulung in kleiner Gruppe am Sonntag, 24.",
  "Men's Hairdresser of the Year 2025 ve 2026. Ocak ayında Nishman showroom'da: 23 Cumartesi gala ve seminer, 24 Pazar küçük grupla eğitim."
 ],
 "Voir le programme et réserver": [
  "See the programme and book",
  "Bekijk het programma en reserveer",
  "Programm ansehen und buchen",
  "Programı gör ve yer ayırt"
 ],
 "Le grooming NISHMAN, directement chez vous.": [
  "NISHMAN grooming, straight to your door.",
  "NISHMAN-grooming, rechtstreeks bij je thuis.",
  "NISHMAN-Grooming, direkt zu dir nach Hause.",
  "NISHMAN bakım ürünleri, doğrudan evinize."
 ],
 "Importateur officiel pour la Belgique, la France et le Luxembourg. Les produits que votre barbier utilise, aux mêmes formules, livrés chez vous.": [
  "Official importer for Belgium, France and Luxembourg. The products your barber uses, same formulas, delivered to you.",
  "Officiële invoerder voor België, Frankrijk en Luxemburg. De producten die je barbier gebruikt, dezelfde formules, bij je thuis geleverd.",
  "Offizieller Importeur für Belgien, Frankreich und Luxemburg. Die Produkte deines Barbers, gleiche Formeln, zu dir geliefert.",
  "Belçika, Fransa ve Lüksemburg resmi ithalatçısı. Berberinizin kullandığı ürünler, aynı formüllerle, kapınızda."
 ],
 "Nishman en mouvement": [
  "Nishman in motion",
  "Nishman in beweging",
  "Nishman in Bewegung",
  "Hareket halinde Nishman"
 ],
 "@nishman.be.fr sur Instagram": [
  "@nishman.be.fr on Instagram",
  "@nishman.be.fr op Instagram",
  "@nishman.be.fr auf Instagram",
  "Instagram'da @nishman.be.fr"
 ],
 "Découvrir toute la gamme": [
  "Discover the whole range",
  "Ontdek het hele gamma",
  "Die ganze Produktreihe",
  "Tüm seriyi keşfet"
 ],
 "Toutes les références. Cherchez un produit par son nom, ou choisissez une catégorie.": [
  "Every product. Search by name, or choose a category.",
  "Alle producten. Zoek op naam of kies een categorie.",
  "Alle Produkte. Suche nach Namen oder wähle eine Kategorie.",
  "Tüm ürünler. Adıyla arayın veya bir kategori seçin."
 ],
 "Rendu mat": ["Matte finish", "Matte finish", "Mattes Finish", "Mat görünüm"],
 "Effet brillant": ["Shiny finish", "Glanzend effect", "Glanzeffekt", "Parlak görünüm"],
 "Sprays, mousses et crèmes": ["Sprays, foams and creams", "Sprays, mousses en crèmes", "Sprays, Schaum und Cremes", "Sprey, köpük ve kremler"],
 "Mon panier": [
  "My basket",
  "Mijn winkelmandje",
  "Mein Warenkorb",
  "Sepetim"
 ],
 "Trier": [
  "Sort",
  "Sorteren",
  "Sortieren",
  "Sırala"
 ],
 "Par famille": [
  "By family",
  "Per reeks",
  "Nach Serie",
  "Seriye göre"
 ],
 "Prix croissant": [
  "Price: low to high",
  "Prijs oplopend",
  "Preis aufsteigend",
  "Artan fiyat"
 ],
 "Prix décroissant": [
  "Price: high to low",
  "Prijs aflopend",
  "Preis absteigend",
  "Azalan fiyat"
 ],
 "Nom A → Z": [
  "Name A → Z",
  "Naam A → Z",
  "Name A → Z",
  "Ad A → Z"
 ],
 "Accueil": [
  "Home",
  "Home",
  "Start",
  "Ana sayfa"
 ],
 "Panier": [
  "Basket",
  "Mandje",
  "Warenkorb",
  "Sepet"
 ],
 "Livraison offerte dès": [
  "Free delivery from",
  "Gratis levering vanaf",
  "Kostenlose Lieferung ab",
  "Ücretsiz teslimat:"
 ],
 "Expédition sous 2 jours ouvrables": [
  "Dispatched within 2 working days",
  "Verzonden binnen 2 werkdagen",
  "Versand innerhalb von 2 Werktagen",
  "2 iş günü içinde kargoda"
 ],
 "Belgique, France, Luxembourg": [
  "Belgium, France, Luxembourg",
  "België, Frankrijk, Luxemburg",
  "Belgien, Frankreich, Luxemburg",
  "Belçika, Fransa, Lüksemburg"
 ],
 "Tout": [
  "All",
  "Alles",
  "Alle",
  "Tümü"
 ],
 "Poudres coiffantes": [
  "Styling powders",
  "Stylingpoeders",
  "Stylingpuder",
  "Şekillendirici pudralar"
 ],
 "Gels & Mousses": [
  "Gels & Foams",
  "Gels & Mousses",
  "Gele & Schäume",
  "Jöleler & Köpükler"
 ],
 "Soins barbe": [
  "Beard care",
  "Baardverzorging",
  "Bartpflege",
  "Sakal bakımı"
 ],
 "Shampoings & Après-shampoings": [
  "Shampoo & Conditioner",
  "Shampoo & Conditioner",
  "Shampoo & Conditioner",
  "Şampuan & Saç kremi"
 ],
 "Crème & Bien-être": [
  "Creams & Wellbeing",
  "Crèmes & Welzijn",
  "Cremes & Wohlbefinden",
  "Kremler & Bakım"
 ],
 "Consommables": [
  "Consumables",
  "Verbruiksartikelen",
  "Verbrauchsmaterial",
  "Sarf malzemeleri"
 ],
 "Coffrets": [
  "Gift sets",
  "Geschenksets",
  "Geschenksets",
  "Hediye setleri"
 ],
 "Bientôt": [
  "Soon",
  "Binnenkort",
  "Bald",
  "Yakında"
 ],
 "Épuisé": [
  "Sold out",
  "Uitverkocht",
  "Ausverkauft",
  "Tükendi"
 ],
 "Bientôt disponible": [
  "Coming soon",
  "Binnenkort beschikbaar",
  "Bald verfügbar",
  "Yakında"
 ],
 "Ajouter au panier": [
  "Add to basket",
  "In winkelmandje",
  "In den Warenkorb",
  "Sepete ekle"
 ],
 "Aucun produit ne correspond.": [
  "No matching products.",
  "Geen producten gevonden.",
  "Keine passenden Produkte.",
  "Eşleşen ürün yok."
 ],
 "1 produit": [
  "1 product",
  "1 product",
  "1 Produkt",
  "1 ürün"
 ],
 "{n} produits": [
  "{n} products",
  "{n} producten",
  "{n} Produkte",
  "{n} ürün"
 ],
 "Voir le dernier produit": [
  "See the last product",
  "Bekijk het laatste product",
  "Letztes Produkt ansehen",
  "Son ürünü gör"
 ],
 "Voir les {n} suivants": [
  "Show {n} more",
  "Toon {n} meer",
  "{n} weitere anzeigen",
  "{n} ürün daha göster"
 ],
 "Voir tout le catalogue": [
  "See the full catalogue",
  "Bekijk de hele catalogus",
  "Ganzen Katalog ansehen",
  "Tüm kataloğu gör"
 ],
 "Votre panier est vide.": [
  "Your basket is empty.",
  "Je winkelmandje is leeg.",
  "Dein Warenkorb ist leer.",
  "Sepetiniz boş."
 ],
 "l'unité": [
  "each",
  "per stuk",
  "pro Stück",
  "adet"
 ],
 "Sous-total": [
  "Subtotal",
  "Subtotaal",
  "Zwischensumme",
  "Ara toplam"
 ],
 "Livraison": [
  "Delivery",
  "Levering",
  "Lieferung",
  "Teslimat"
 ],
 "Offerte": [
  "Free",
  "Gratis",
  "Kostenlos",
  "Ücretsiz"
 ],
 "Plus que": [
  "Only",
  "Nog",
  "Nur noch",
  "Ücretsiz teslimat için"
 ],
 "pour la livraison offerte.": [
  "to go for free delivery.",
  "voor gratis levering.",
  "bis zur kostenlosen Lieferung.",
  "kaldı."
 ],
 "Total": [
  "Total",
  "Totaal",
  "Gesamt",
  "Toplam"
 ],
 "dont TVA": [
  "incl. VAT",
  "waarvan btw",
  "inkl. MwSt.",
  "KDV dahil"
 ],
 "Commander avec obligation de paiement": [
  "Order with obligation to pay",
  "Bestelling met betalingsverplichting",
  "Zahlungspflichtig bestellen",
  "Ödeme yükümlülüğüyle sipariş ver"
 ],
 "Paiement sécurisé Bancontact et carte bancaire.": [
  "Secure payment by Bancontact and bank card.",
  "Veilig betalen met Bancontact en bankkaart.",
  "Sichere Zahlung mit Bancontact und Karte.",
  "Bancontact ve kartla güvenli ödeme."
 ],
 "Retour sous 14 jours": [
  "14-day returns",
  "14 dagen retour",
  "14 Tage Rückgabe",
  "14 gün iade"
 ],
 "Chercher…": [
  "Search…",
  "Zoeken…",
  "Suchen…",
  "Ara…"
 ],
 "Chercher une cire, une cologne, une poudre…": [
  "Search for a wax, a cologne, a powder…",
  "Zoek een wax, een cologne, een poeder…",
  "Suche Wachs, Cologne, Puder…",
  "Wax, kolonya, pudra ara…"
 ],
 "Nous n'avons rien trouvé pour": [
  "We found nothing for",
  "Niets gevonden voor",
  "Nichts gefunden für",
  "Sonuç bulunamadı:"
 ],
 "Catalogue momentanément indisponible.": [
  "Catalogue temporarily unavailable.",
  "Catalogus tijdelijk niet beschikbaar.",
  "Katalog vorübergehend nicht verfügbar.",
  "Katalog geçici olarak kullanılamıyor."
 ],
 "Colognes 400 ml": [
  "Colognes 400 ml",
  "Eau de cologne 400 ml",
  "Eau de Cologne 400 ml",
  "Kolonyalar 400 ml"
 ],
 "Colognes 100 ml": [
  "Colognes 100 ml",
  "Eau de cologne 100 ml",
  "Eau de Cologne 100 ml",
  "Kolonyalar 100 ml"
 ],
 "Crèmes & Brillantine": [
  "Creams & Brilliantine",
  "Crèmes & Brillantine",
  "Cremes & Brillantine",
  "Kremler & Briyantin"
 ]
};
  var l = "", q = "";
  try { q = (new URLSearchParams(location.search).get("l") || "").toLowerCase(); } catch (e) {}
  try { l = localStorage.getItem("nishman-lang") || ""; } catch (e) {}
  if (LISTE.indexOf(q) >= 0) { l = q; try { localStorage.setItem("nishman-lang", q); } catch (e) {} }
  if (LISTE.indexOf(l) < 0) l = "fr";
  var L = window.NishmanL = function (fr, n) {
    var v = l !== "fr" && T[fr] ? T[fr][LISTE.indexOf(l) - 1] : fr;
    return n == null ? v : v.replace("{n}", n);
  };
  L.langue = l;
  L.suffixe = l === "fr" ? "" : "?l=" + l;
  document.documentElement.lang = l;
  if (l !== "fr") document.querySelectorAll("[data-l]").forEach(function (e) {
    var cle = e.textContent.replace(/\s+/g, " ").trim(); if (T[cle]) e.textContent = L(cle);
  });
  var s = document.getElementById("lang-choix");
  if (s) { s.value = l.toUpperCase(); s.addEventListener("change", function () {
    var u = new URL(location.href), v = s.value.toLowerCase();
    try { localStorage.setItem("nishman-lang", v); } catch (e) {}
    if (v === "fr") u.searchParams.delete("l"); else u.searchParams.set("l", v);
    if (u.href === location.href) location.reload(); else location.href = u.href; }); }
})();
