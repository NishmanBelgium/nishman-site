#!/usr/bin/env python3
"""Fabrique les guides et la page France à partir du vrai catalogue.

Pourquoi un générateur : chaque produit cité est retrouvé par son EAN dans
assets/data/boutique.json. Une fiche retirée ou renommée fait échouer la
fabrication au lieu de laisser un lien mort. Aucun prix n'est écrit ici :
les soldes et les hausses rendraient la page fausse.

Lancer : python3 outils/guides-google.py   (écrit cire-cheveux-homme/,
poudre-coiffante-homme/, spray-sel-cheveux/, france/)
"""
import html, json, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
B = {p["ean"]: p for p in json.load(open(R / "assets/data/boutique.json"))}
SITE = "https://nishman.be"
e = html.escape

def lien(ean, texte):
    return f'<a href="/boutique/{B[ean]["slug"]}/">{texte}</a>'

def cartes(liste):
    s = '<ul class="guide-choix">'
    for envie, ean, nom, trait in liste:
        p = B[ean]
        s += (f'<li class="guide-carte"><a href="/boutique/{p["slug"]}/"><img src="/assets/img/products/{p["image"]}" alt="{e(nom)}" '
              f'width="900" height="900" loading="lazy" decoding="async" /><span><span class="envie">{e(envie)}</span><b>{e(nom)}</b>'
              f'<span class="trait">{e(trait)}</span></span></a></li>')
    return s + "</ul>"

def faq_html(faq):
    return "<h2>Questions fréquentes</h2>" + "".join(f"<h3>{e(q)}</h3><p>{r}</p>" for q, r in faq)

def nu(t):
    import re
    return html.unescape(re.sub(r"<[^>]+>", "", t))

PIED = '''<footer class="pied">
  <div class="wrap">
    <div class="pied-cols">
      <div>
        <h3>Nos guides</h3>
        <a href="/cire-cheveux-homme/">Choisir sa cire cheveux</a>
        <a href="/poudre-coiffante-homme/">Choisir sa poudre coiffante</a>
        <a href="/spray-sel-cheveux/">Le spray au sel de mer</a>
        <a href="/france/">NISHMAN en France</a>
      </div>
      <div>
        <h3>Acheter</h3>
        <a href="/boutique/">Boutique en ligne</a>
        <a href="/grossiste-barbier/">Salons et barbershops</a>
        <a href="/importateur-officiel/">Importateur officiel</a>
        <a href="/conditions-de-vente/">Conditions générales de vente</a>
      </div>
      <div>
        <h3>NBD Distribution SRL</h3>
        <p>Siège social : Rue de la Poire d'Or 26, 7033 Mons<br />Showroom : Avenue Léopold III 21, 7134 Binche</p>
        <p>TVA BE 0817.750.283</p>
        <a href="mailto:contact@nishman.be">contact@nishman.be</a>
        <a href="/mentions-legales/">Mentions légales</a>
        <a href="/confidentialite/">Politique de confidentialité</a>
        <a href="#" data-cons-rouvrir>Gérer mes cookies</a>
      </div>
    </div>
    <div class="pied-bas">Importateur officiel NISHMAN pour la Belgique, la France et le Luxembourg.</div>
  </div>
</footer>'''

def page(slug, titre, desc, h1, reponse, boutons, corps, faq, image, nom_fil, langue_og="fr_FR", ld_plus=()):
    url = f"{SITE}/{slug}/"
    assert len(titre) <= 62, (slug, len(titre))
    assert 90 <= len(desc) <= 160, (slug, len(desc))
    ld = [{"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Accueil", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": nom_fil, "item": url}]},
          {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": nu(r)}} for q, r in faq]}, *ld_plus]
    b = "".join(f'<a href="{u}"{" class=\"fort\"" if i == 0 else ""}>{e(t)}</a>' for i, (t, u) in enumerate(boutons))
    t = f'''<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>{e(titre)}</title>
<meta name="description" content="{e(desc)}" />
<link rel="canonical" href="{url}" />
<link rel="icon" type="image/png" sizes="32x32" href="/assets/img/favicon-32.png" />
<link rel="apple-touch-icon" href="/assets/pwa/icon-192.png?v=205" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="NISHMAN — importateur officiel" />
<meta property="og:url" content="{url}" />
<meta property="og:title" content="{e(titre)}" />
<meta property="og:description" content="{e(desc)}" />
<meta property="og:image" content="{SITE}/assets/img/products/{B[image]["image"]}" />
<meta property="og:locale" content="{langue_og}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Manrope:wght@400;500;600;700&display=swap" />
<link rel="stylesheet" href="/assets/css/base.css?v=355" />
<link rel="stylesheet" href="/assets/css/boutique.css?v=453" />
<link rel="stylesheet" href="/assets/css/guide.css?v=1" />
<link rel="stylesheet" href="/assets/css/consentement.css?v=359" />
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
</head>
<body>
<div class="ruban">Livraison offerte dès 29,90 € · Expédié sous 48 h · Belgique, France, Luxembourg</div>
<header class="bar"><div class="wrap bar-in">
  <a class="logo" href="/" aria-label="Nishman, accueil"><img src="/assets/img/nishman.svg" alt="Nishman" /></a>
  <div class="bar-sp"></div>
  <a class="pill pill-gold" href="/boutique/">Boutique</a>
</div></header>
<section class="guide-tete"><div class="wrap">
  <p class="guide-fil"><a href="/">Accueil</a> › {e(nom_fil)}</p>
  <h1>{h1}</h1>
  <p class="guide-reponse">{reponse}</p>
  <p class="guide-boutons">{b}</p>
</div></section>
<main class="doc">
{corps}
{faq_html(faq)}
</main>
{PIED}
<script src="/assets/js/mesure.js?v=436" defer></script>
<script src="/assets/js/consentement.js?v=395" defer></script>
</body>
</html>
'''
    # Espaces insécables du français, dans le texte seulement (jamais dans les balises).
    import re
    tete, corps_page = t.split("<body>", 1)
    corps_page = re.sub(r">([^<]+)<", lambda m: ">" + re.sub(r" ([:;?!€»])", "\u00a0\\1", m.group(1)).replace("« ", "«\u00a0") + "<", corps_page)
    t = tete + "<body>" + corps_page
    d = R / slug; d.mkdir(exist_ok=True); (d / "index.html").write_text(t, encoding="utf-8")
    print(slug, len(nu(corps + faq_html(faq)).split()), "mots")

M1, M2, M3, M4, M5 = "8682035081074", "8682035086437", "8682035081050", "8682035081081", "8682035081098"
M6, M7, M8, M9, M12 = "8682035081326", "8682035085072", "8682035085089", "8682035085096", "8684736673671"
# Jamais l'Aqua Wax 01 Gumgum (8682035088455) ici : dossier de sécurité ouvert,
# « produit rappelé » chez Google (coffre, produits/alerte-dbp-aqua-wax-01-gumgum.md).
A5, A7, S1, S6 = "8682035088486", "8682035088509", "8682035088547", "8682035083672"
LIGHT, ULTRA, GUM, X5, X1, TEXT = "8682035088851", "8682035084518", "8684736670991", "8684736673572", "8684736671387", "8684736672810"
SPRAY, MOUSSE, GEL = "8682035084815", "8684736673657", "8682035089964"

# ------------------------------------------------------------------ cire
page("cire-cheveux-homme",
  "Cire cheveux homme : laquelle choisir ? Le guide NISHMAN",
  "Mate, brillante, argile ou fibreuse : choisissez votre cire cheveux homme selon vos cheveux et l'effet voulu, avec les tenues notées sur 5.",
  "Cire cheveux homme : laquelle choisir ?",
  "Pour un rendu mat et naturel de tous les jours, prenez une pâte mate comme la M1. Pour un effet brillant qui part au shampoing, une cire à l'eau. "
  "Pour épaissir et séparer les mèches, une cire Spider. Cheveux fins : restez sur une tenue souple, comme la M7.",
  [("Voir les cires mates", "/boutique/famille/mat-wax/"), ("Voir les cires à l'eau", "/boutique/famille/aqua-wax/")],
  "<h2>Trouvez la vôtre selon l'effet voulu</h2>" + cartes([
    ("Mat, tous les jours", M1, "Matte Paste Argan M1", "Tenue 4 sur 5, aucune brillance. La plus polyvalente."),
    ("Cheveux fins", M7, "Matte Wax M7", "Tenue 3 sur 5. Sépare sans bloquer ni alourdir le mouvement."),
    ("Une forme qui ne bouge plus", M4, "Matte Finish M4", "Tenue 5 sur 5, aucune brillance. La plus ferme de la gamme."),
    ("Cheveux épais ou indisciplinés", M5, "Fibre Matte Look M5", "Tenue 5 sur 5. Ses fibres accrochent les mèches entre elles."),
    ("Coiffé-décoiffé", M3, "Matte Paste M3", "Tenue souple. Casse la forme et donne du relief."),
    ("Coupe courte texturée", M2, "Matte Clay M2", "Argile à la kératine, tenue 5 sur 5. Épaissit le cheveu."),
    ("Effet brillant", A5, "Aqua Wax 05 Keratin", "Cire à l'eau, tenue forte et brillance intense."),
    ("Mèches séparées, effet toile", S1, "Spider Wax S1 Black Widow", "Cire fibreuse, tenue forte et flexible."),
  ]) + f'''
<h2>Cire, pâte, argile, cire à l'eau : les différences</h2>
<div class="guide-defile"><table class="guide-table"><thead><tr><th>Type</th><th>Fini</th><th>Pour qui</th><th>Chez NISHMAN</th></tr></thead><tbody>
<tr><td>Pâte mate</td><td>Mat</td><td>La plupart des coupes, cheveux normaux</td><td>{lien(M1,"M1")}, {lien(M3,"M3")}, {lien(M7,"M7")}</td></tr>
<tr><td>Argile</td><td>Mat et sec</td><td>Coupes courtes, envie d'épaisseur</td><td>{lien(M2,"M2")}</td></tr>
<tr><td>Cire fibreuse</td><td>Mat</td><td>Cheveux épais, texture marquée</td><td>{lien(M5,"M5")}, {lien(M9,"M9")}, {lien(M12,"M12 au sel de mer")}</td></tr>
<tr><td>Crème coiffante</td><td>Brillance naturelle</td><td>Style classique et soigné</td><td>{lien(M8,"M8")}</td></tr>
<tr><td>Cire à l'eau</td><td>Brillant</td><td>Coiffures plaquées, raies, effet net</td><td>{lien(A5,"Aqua Wax 05")}, {lien(A7,"07 Gold One")}</td></tr>
<tr><td>Cire Spider</td><td>Légèrement brillant</td><td>Mèches séparées, matière visible</td><td>{lien(S1,"S1")}, {lien(S6,"S6 kératine")}</td></tr>
</tbody></table></div>

<h2>Selon vos cheveux</h2>
<h3>Cheveux fins</h3>
<p>Une cire trop grasse ou trop lourde les plaque. Prenez peu de produit, mat, avec une tenue de 3 sur 5 : la {lien(M7,"M7")}. Pour gagner du volume à la racine, ajoutez une <a href="/poudre-coiffante-homme/">poudre coiffante</a>.</p>
<h3>Cheveux épais ou raides</h3>
<p>Il faut de l'accroche. La {lien(M5,"M5")} et la {lien(M9,"M9")} contiennent des fibres qui lient les mèches entre elles. Pour figer une forme nette, passez à la {lien(M4,"M4")}.</p>
<h3>Cheveux ondulés ou mi-longs</h3>
<p>Évitez de tout bloquer. Une cire souple comme la {lien(M6,"M6")} se retravaille avec les doigts jusqu'au soir. Un <a href="/spray-sel-cheveux/">spray au sel de mer</a> posé avant donne de la matière.</p>

<h2>Bien mettre sa cire, en quatre gestes</h2>
<ol>
<li>Séchez vos cheveux. Sur cheveux mouillés, une cire mate perd de sa tenue et de son fini.</li>
<li>Prélevez une noisette du bout du doigt. On peut toujours en rajouter.</li>
<li>Chauffez-la entre les paumes jusqu'à ce qu'elle disparaisse presque.</li>
<li>Partez de la racine et de l'arrière, puis finissez par l'avant. C'est l'ordre qui évite le paquet de cire sur la frange.</li>
</ol>
<p>Les cires à l'eau et les Spider s'utilisent aussi sur cheveux humides. Pour une Spider, étirez le produit entre vos mains avant de coiffer : les fils se forment à ce moment-là.</p>

<h2>Cire ou poudre ?</h2>
<p>La cire dessine et tient. La poudre décolle la racine et donne du volume. Beaucoup de barbeurs utilisent les deux : la poudre d'abord, un peu de cire sur les pointes ensuite. Notre <a href="/poudre-coiffante-homme/">guide de la poudre coiffante</a> explique comment la doser.</p>
''',
  [("Quelle est la meilleure cire cheveux pour homme ?", f"Celle qui correspond à l'effet que vous cherchez. Pour commencer, la {lien(M1,'M1')} convient au plus grand nombre : mate, tenue 4 sur 5, facile à doser."),
   ("Quelle cire pour un effet mat ?", f"Une pâte ou une argile. Chez NISHMAN, la {lien(M1,'M1')} et la {lien(M4,'M4')} ne laissent aucune brillance. La M4 est la plus ferme."),
   ("Comment enlever la cire des cheveux ?", "Les cires à l'eau se rincent en un shampoing. Pour une cire mate très ferme, massez le shampoing sur cheveux à peine humides avant de rincer."),
   ("Combien de cire faut-il mettre ?", "Une noisette suffit pour des cheveux courts. Si vos mains laissent des traces blanches ou collantes, il y en a trop."),
   ("Où acheter de la cire NISHMAN ?", "Sur la <a href=\"/boutique/\">boutique de l'importateur officiel</a>, à l'unité et sans compte. Nous expédions sous 48 h en Belgique, en France et au Luxembourg.")],
  M1, "Cire cheveux homme")

# ---------------------------------------------------------------- poudre
page("poudre-coiffante-homme",
  "Poudre coiffante homme : la choisir et bien l'utiliser",
  "Comment utiliser une poudre coiffante pour homme, laquelle choisir selon vos cheveux et l'effet voulu, et les erreurs qui font retomber le volume.",
  "Poudre coiffante homme : laquelle choisir et comment l'utiliser",
  "Une poudre coiffante se met sur cheveux secs, à la racine, en toute petite quantité : elle décolle le cheveu et donne du volume avec un fini mat. "
  "Pour commencer, prenez la P1 Light Control, légère et invisible. Pour l'effet plage, la X5 Sea Salt.",
  [("Voir les poudres coiffantes", "/boutique/famille/poudres-coiffantes/"), ("Comparer avec les cires", "/cire-cheveux-homme/")],
  "<h2>Quelle poudre choisir ?</h2>" + cartes([
    ("Pour commencer", LIGHT, "Poudre Light Control P1", "Volume immédiat, légère et invisible."),
    ("Un fini plus travaillé", ULTRA, "Poudre Ultra Hold P5+", "Volume et texture mate, pour structurer davantage."),
    ("Effet retour de plage", X5, "Poudre Sea Salt X5", "Décolle les racines, effet plage, matifiante."),
    ("Avec un parfum", GUM, "Poudre Gumgum P1", "Le volume de la P1, parfum chewing-gum."),
    ("Grand format 30 g", X1, "Poudre Barber Styling X1", "Fini mat, tenue légère qui laisse le cheveu mobile."),
    ("Texture à la racine", TEXT, "Poudre Hair Texture 27 g", "Volume immédiat, fini mat naturel."),
  ]) + f'''
<h2>Comment utiliser une poudre coiffante</h2>
<ol>
<li>Partez de cheveux <strong>parfaitement secs</strong>. L'humidité transforme la poudre en pâte et tue le volume.</li>
<li>Agitez légèrement le flacon.</li>
<li>Soulevez une mèche et posez deux ou trois pressions à la racine, pas sur les longueurs.</li>
<li>Massez du bout des doigts en remontant. Le volume apparaît tout de suite.</li>
<li>Donnez la forme aux doigts. Pour raviver la coiffure dans la journée, massez à nouveau, sans rajouter de produit.</li>
</ol>

<h2>Les erreurs qui font retomber le volume</h2>
<ul>
<li><strong>Trop de poudre.</strong> Les cheveux deviennent rêches et difficiles à recoiffer.</li>
<li><strong>Verser au sommet du crâne.</strong> La poudre se pose sur le dessus et se voit. Il faut ouvrir la mèche.</li>
<li><strong>Passer le peigne après.</strong> Il écrase la racine que vous venez de décoller. Finissez aux doigts.</li>
</ul>

<h2>Selon vos cheveux</h2>
<h3>Cheveux fins ou plats</h3>
<p>C'est là qu'une poudre fait la plus grande différence, car elle n'apporte aucun gras. Commencez avec la {lien(LIGHT,"Light Control P1")}.</p>
<h3>Cheveux épais</h3>
<p>La poudre seule ne suffit pas toujours. Mettez-la à la racine, puis travaillez les pointes avec une <a href="/cire-cheveux-homme/">cire mate</a> comme la {lien(M5,"M5")}.</p>
<h3>Cheveux bouclés ou ondulés</h3>
<p>Posez la poudre uniquement à la racine pour ne pas casser la boucle, ou préférez un <a href="/spray-sel-cheveux/">spray au sel de mer</a>.</p>

<h2>Poudre, cire ou spray au sel ?</h2>
<div class="guide-defile"><table class="guide-table"><thead><tr><th></th><th>Poudre</th><th>Cire</th><th>Spray au sel</th></tr></thead><tbody>
<tr><td>Ce qu'elle fait</td><td>Décolle la racine</td><td>Dessine et tient</td><td>Donne de la matière</td></tr>
<tr><td>Cheveux</td><td>Secs</td><td>Secs, parfois humides</td><td>Humides ou secs</td></tr>
<tr><td>Fini</td><td>Mat</td><td>Mat ou brillant</td><td>Naturel</td></tr>
</tbody></table></div>
''',
  [("Comment utiliser une poudre coiffante pour homme ?", "Sur cheveux secs, deux ou trois pressions à la racine, puis massez du bout des doigts en remontant. Coiffez aux doigts, sans peigne."),
   ("Quelle est la meilleure poudre coiffante ?", f"Pour débuter, une poudre légère comme la {lien(LIGHT,'P1 Light Control')}. Pour structurer davantage, la {lien(ULTRA,'P5+ Ultra Hold')}."),
   ("Combien de temps dure un flacon ?", "Tout dépend de la dose. Deux ou trois pressions suffisent pour des cheveux courts : si vous en voyez sur vos épaules, vous en mettez trop."),
   ("Peut-on mélanger poudre et cire ?", "Oui, dans cet ordre : la poudre à la racine d'abord, puis un peu de cire sur les pointes."),
   ("Comment enlever la poudre coiffante ?", "Brossez vos cheveux à sec, puis lavez-les avec votre shampoing habituel.")],
  LIGHT, "Poudre coiffante homme")

# ------------------------------------------------------------------ sel
page("spray-sel-cheveux",
  "Spray au sel de mer pour cheveux homme : mode d'emploi",
  "Le spray au sel de mer (sea salt spray) donne du volume et un effet plage. Comment l'utiliser, sur quels cheveux, et avec quelle cire ou poudre.",
  "Spray au sel de mer : l'effet plage, mode d'emploi",
  "Le spray au sel de mer, ou sea salt spray, donne du volume, de la matière et des ondulations naturelles sans effet figé. "
  "Vaporisez-le sur cheveux humides, froissez avec les doigts et laissez sécher.",
  [("Voir le Sea Salt Spray 01", "/boutique/" + B[SPRAY]["slug"] + "/"), ("Voir gels et mousses", "/boutique/famille/gels-mousses/")],
  "<h2>La gamme au sel de mer</h2>" + cartes([
    ("Le spray", SPRAY, "Sea Salt Spray 01, 200 ml", "À la kératine et à l'aloe vera. Pour les cheveux fins et plats."),
    ("En mousse", MOUSSE, "Sea Salt Foam Wax", "Volume naturel, sans alourdir."),
    ("En poudre", X5, "Poudre Sea Salt X5", "L'effet plage à la racine, sur cheveux secs."),
    ("En cire", M12, "Matte Wax M12 Sea Salt", "Cire fibreuse, tenue forte, fini mat et sec."),
    ("En gel", GEL, "Gel Sea Salt", "Aspect ébouriffé, pour cheveux mi-longs."),
  ]) + f'''
<h2>Comment utiliser un spray au sel</h2>
<ol>
<li>Essorez vos cheveux à la serviette : ils doivent être humides, pas trempés.</li>
<li>Agitez bien le flacon, puis vaporisez à une vingtaine de centimètres, surtout à la racine.</li>
<li>Froissez les longueurs dans vos mains.</li>
<li>Laissez sécher à l'air, ou au sèche-cheveux à faible vitesse pour plus de volume.</li>
</ol>
<p>Sur cheveux secs, quelques pressions suffisent à réveiller la coiffure de la veille.</p>

<h2>Pour quels cheveux ?</h2>
<p>Le spray est fait pour les cheveux <strong>fins et plats</strong> qui manquent de matière, et pour les cheveux <strong>ondulés</strong> dont on veut garder le mouvement. Sur une coupe très courte, une <a href="/poudre-coiffante-homme/">poudre coiffante</a> sera plus efficace.</p>

<h2>Avant ou après la cire ?</h2>
<p>Avant. Le spray prépare la matière, la cire fixe ensuite les mèches que vous voulez marquer. Pour rester dans le même esprit, prenez la {lien(M12,"M12 au sel de mer")}. Pour les autres effets, lisez notre <a href="/cire-cheveux-homme/">guide des cires</a>.</p>
''',
  [("À quoi sert un spray au sel pour les cheveux ?", "À donner du volume, de la texture et des ondulations naturelles, comme après une journée à la mer."),
   ("Faut-il mettre le spray au sel sur cheveux mouillés ou secs ?", "Les deux fonctionnent. Sur cheveux humides, l'effet est plus marqué et plus naturel. Sur cheveux secs, il sert surtout de retouche."),
   ("Peut-on mettre du spray au sel tous les jours ?", "Oui si vos cheveux le supportent bien. S'ils deviennent secs, espacez les utilisations et gardez un après-shampoing au lavage."),
   ("Spray au sel ou poudre coiffante ?", "Le spray pour la matière et le mouvement, la poudre pour soulever la racine sur cheveux secs.")],
  SPRAY, "Spray au sel de mer")

# --------------------------------------------------------------- france
ORG = {"@context": "https://schema.org", "@type": "OnlineStore", "name": "NISHMAN — NBD Distribution SRL", "url": SITE + "/",
       "email": "contact@nishman.be", "telephone": "+32489970087", "vatID": "BE0817750283", "image": SITE + "/assets/img/share.png",
       "address": {"@type": "PostalAddress", "streetAddress": "Avenue Léopold III 21", "postalCode": "7134", "addressLocality": "Binche", "addressCountry": "BE"},
       "areaServed": [{"@type": "Country", "name": "France"}, {"@type": "Country", "name": "Belgique"}, {"@type": "Country", "name": "Luxembourg"}],
       "brand": {"@type": "Brand", "name": "NISHMAN"}}
page("france",
  "NISHMAN France : boutique de l'importateur officiel",
  "Achetez NISHMAN en France auprès de l'importateur officiel : cires, poudres coiffantes et eaux de Cologne. Livraison offerte dès 29,90 €.",
  "NISHMAN France : achetez chez l'importateur officiel",
  "NBD Distribution importe officiellement NISHMAN en France, en Belgique et au Luxembourg. Cires, poudres coiffantes, eaux de Cologne et soins de la barbe "
  "arrivent directement de l'usine et partent de notre dépôt sous 48 h, partout en France.",
  [("Acheter à l'unité", "/boutique/"), ("Je suis un salon", "/produits/"), ("WhatsApp", "https://wa.me/32489970087"), ("Instagram", "https://www.instagram.com/nishman.be.fr/")],
  "<h2>Les produits NISHMAN les plus demandés</h2>" + cartes([
    ("Cire mate", M1, "Matte Paste Argan M1", "Tenue 4 sur 5, sans brillance."),
    ("Cire à l'eau", A7, "Aqua Wax 07 Gold One", "Fini brillant, part en un shampoing."),
    ("Cire Spider", S1, "Spider Wax S1 Black Widow", "Fils façon toile d'araignée."),
    ("Poudre coiffante", LIGHT, "Poudre Light Control P1", "Volume immédiat à la racine."),
    ("Spray au sel", SPRAY, "Sea Salt Spray 01", "Volume et texture, effet plage."),
    ("Eau de Cologne", "8682035088004", "Cologne N°00 Northern Lights", "La touche finale du barbershop."),
  ]) + '''
<p>Vous hésitez ? Lisez <a href="/cire-cheveux-homme/">quelle cire choisir</a> ou <a href="/poudre-coiffante-homme/">comment utiliser une poudre coiffante</a>.</p>

<h2>Livraison en France</h2>
<ul>
<li>Commande expédiée sous 48 h.</li>
<li>Livraison en point relais offerte dès 29,90 € d'achat.</li>
<li>Produits à l'unité, sans créer de compte.</li>
</ul>

<h2>Comment savoir si un produit NISHMAN vient du réseau officiel ?</h2>
<p>La marque se trouve aussi chez des vendeurs en ligne qui ne font pas partie de notre réseau. Pour la marchandise que nous importons, nous connaissons le lot, la date de fabrication et le circuit de transport, et nous avons la documentation de sécurité du fabricant. Pour un produit acheté ailleurs, nous ne pouvons apporter ni garantie ni service après-vente.</p>
<p>Un doute sur un flacon ? <a href="mailto:contact@nishman.be">Envoyez-nous une photo du lot</a> : nous vous dirons s'il vient de chez nous.</p>

<h2>Salons de coiffure et barbershops</h2>
<p>Ouvrez un compte professionnel pour voir vos prix salon et commander au carton, à toute heure. Le port est offert à partir de 500 € HT en France. Nos commerciaux se déplacent dans le nord et l'est du pays, et le showroom reçoit sur rendez-vous, sept jours sur sept.</p>
<p><a href="/grossiste-barbier/">Nos conditions pour les salons</a> · <a href="/importateur-officiel/">Notre rôle d'importateur officiel</a></p>
''',
  [("Où acheter NISHMAN en France ?", "Sur la <a href=\"/boutique/\">boutique en ligne</a> de NBD Distribution, l'importateur officiel pour la France, la Belgique et le Luxembourg, ou chez votre barbeur s'il travaille avec la marque."),
   ("NISHMAN est une marque de quel pays ?", "NISHMAN est une marque turque de coiffage et de soin pour hommes, fabriquée par ASIL Group à Istanbul."),
   ("Nish Man ou NISHMAN ?", "C'est la même marque. Elle s'écrit NISHMAN, en un seul mot."),
   ("Quels sont les délais ?", "Nous expédions sous 48 h. Comptez ensuite en général quatre à cinq jours pour le transport."),
   ("Peut-on devenir salon revendeur ?", "Oui. <a href=\"/produits/\">Ouvrez un compte professionnel</a> avec votre SIRET ou votre numéro de TVA.")],
  M1, "NISHMAN en France", ld_plus=(ORG,))
