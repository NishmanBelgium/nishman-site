#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Reconstruit l'index du catalogue au bas de la boutique.

Pourquoi il existe. Le quadrillage de la boutique est rempli par le
script une fois la page chargée : dans le code source, c'est une case
vide. Un moteur qui ne joue pas le script — et la plupart ne le jouent
pas, ou avec des jours de retard — ne trouve donc aucun lien vers les
fiches. Elles n'étaient atteignables que par le plan du site, ce qui
les fait exister sans jamais leur donner de poids.

Cet index pose les 125 liens en dur, rangés par famille. Il sert aussi
le visiteur qui veut voir d'un coup tout ce qui existe.

Il se régénère : python3 outils/index-catalogue.py
Les repères HTML délimitent la zone réécrite ; tout le reste de la page
n'est jamais touché.
"""
import io
import json
import os
import re
import sys

# La copie du site où se trouve CE script, jamais une autre : le 30/12/2026, un chemin
# écrit en dur a fait trier la copie de production depuis une branche d'essai.
RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = RACINE + "/boutique/index.html"
DONNEES = RACINE + "/assets/data/boutique.json"
DEBUT = "<!-- index-catalogue:début -->"
FIN = "<!-- index-catalogue:fin -->"

# L'ordre d'affichage. Cet index rangeait les familles de la plus fournie
# à la moins fournie, ce qui faisait un troisième classement sur la même
# page : le quadrillage suit l'ordre du fichier, le menu de filtres suit
# le quadrillage, et l'index suivait le nombre de références. Trois ordres
# pour un seul catalogue, c'est ce qui donne l'impression d'une boutique
# mal rangée même quand chaque bloc est juste.
#
# On reprend donc la liste de trier.py, qui est la seule décision d'ordre
# du projet. Elle est importée et non recopiée : deux copies finissent
# toujours par diverger.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from trier import ORDRE_FAMILLES  # noqa: E402


def echapper(t):
    return (str(t).replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


# L'adresse de la page de famille, pour chaque famille du catalogue.
# Ces clés doivent rester identiques à celles de
# functions/boutique/famille/[nom].js : c'est la même liste, écrite deux
# fois parce que l'une est lue par Python et l'autre par le serveur.
# Une famille absente d'ici garde son bloc sans lien, sans rien casser.
FAMILLE_SLUG = {
    "Colognes 400 ml": "colognes",
    "Colognes 100 ml": "colognes-100-ml",
    "Crème & Bien-être": "creme-bien-etre",
    "Mat Wax": "mat-wax",
    "Aqua Wax": "aqua-wax",
    "Gels & Mousses": "gels-mousses",
    "Poudres coiffantes": "poudres-coiffantes",
    "Coloration": "coloration",
    "Shampoings & Après-shampoings": "shampoings-apres-shampoings",
    "Soins barbe": "soins-barbe",
    "Spider": "spider",
    "Consommables": "consommables",
    "Cream Cologne": "cream-cologne",
    "Coffrets": "coffrets",
    "Crèmes & Brillantine": "cremes-coiffantes",
    "Rasage": "rasage",
}


produits = [p for p in json.load(io.open(DONNEES, encoding="utf-8")) if not p.get("retire")]

familles = {}
for p in produits:
    familles.setdefault(p.get("famille") or "Autres", []).append(p)

# Une famille absente de la liste de référence se range à la suite, par
# ordre alphabétique : elle apparaît, elle n'est pas perdue, et sa place
# définitive se décide en l'ajoutant à ORDRE_FAMILLES.
def rang_famille(nom):
    try:
        return (0, ORDRE_FAMILLES.index(nom), "")
    except ValueError:
        return (1, 0, nom)


ordre = sorted(familles.items(), key=lambda kv: rang_famille(kv[0]))

lignes = [DEBUT,
          '<section class="wrap index-cat" aria-labelledby="index-cat-titre">',
          '  <h2 id="index-cat-titre">Tout le catalogue</h2>',
          '  <p class="index-cat-lead">Les %d références NISHMAN, rangées par famille.</p>'
          % len(produits),
          '  <div class="index-cat-cols">']

for nom, liste in ordre:
    # On garde l'ordre du fichier, qui est rangé par numéro de référence
    # depuis outils/trier.py. Un tri alphabétique ici remettait la
    # cologne no:10 entre la no:1 et la no:2, et donnait à cet index un
    # classement différent de celui des deux portails, de la page de
    # famille et du flux — quatre endroits, quatre ordres.
    lignes.append('    <details class="index-cat-fam">')
    lignes.append('      <summary>%s <span>%d</span></summary>'
                  % (echapper(nom), len(liste)))
    lignes.append('      <ul>')
    # Le premier lien de chaque bloc mène à la page de la famille. C'est
    # par là que Google descend : une famille bien placée fait découvrir
    # ses dix ou vingt fiches d'un coup.
    slug_fam = FAMILLE_SLUG.get(nom)
    if slug_fam:
        lignes.append('        <li class="index-cat-tout">'
                      '<a href="/boutique/famille/%s/">Voir toute la famille %s</a></li>'
                      % (slug_fam, echapper(nom)))
    for p in liste:
        etiquette = p.get("nom_court") or p.get("nom") or p["slug"]
        if p.get("volume"):
            etiquette += " — " + str(p["volume"])
        lignes.append('        <li><a href="/boutique/%s/">%s</a></li>'
                      % (echapper(p["slug"]), echapper(etiquette)))
    lignes.append('      </ul>')
    lignes.append('    </details>')

lignes += ['  </div>', '</section>', FIN]
bloc = "\n".join(lignes)

page = io.open(PAGE, encoding="utf-8").read()

if DEBUT in page and FIN in page:
    page = re.sub(re.escape(DEBUT) + r".*?" + re.escape(FIN), lambda _: bloc,
                  page, flags=re.S)
    action = "mis à jour"
else:
    ancre = '<footer class="pied">'
    if ancre not in page:
        raise SystemExit("pied de page introuvable : rien n'a été écrit")
    page = page.replace(ancre, bloc + "\n\n" + ancre, 1)
    action = "inséré"

io.open(PAGE, "w", encoding="utf-8").write(page)
print("Index %s : %d produits, %d familles." % (action, len(produits), len(ordre)))
