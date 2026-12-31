#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Range les deux catalogues : par famille, puis par numéro.

Pourquoi trier le FICHIER et non l'affichage. Les deux portails, les
pages de famille, l'index du catalogue et le flux Google lisent tous le
même fichier et en respectent l'ordre — c'est écrit noir sur blanc dans
catalog.js : « sans requête, l'ordre du catalogue reste celui que vous
avez choisi ». Trier à l'affichage aurait donc voulu dire écrire le même
tri à quatre endroits, en JavaScript côté client, en JavaScript côté
serveur, en Python, et une fois de plus pour le flux — avec la certitude
qu'un jour trois seraient corrigés et pas le quatrième. Trier la source
règle les quatre d'un coup, et ne rajoute pas une ligne de code dans le
site.

La règle. Les familles gardent l'ordre qu'elles ont aujourd'hui : c'est
un ordre choisi, pas un hasard, et le menu des deux portails le suit.
À l'intérieur d'une famille, on range sur le premier nombre trouvé dans
le nom — « COLOGNE NO:00 » avant « NO:1 », « NO:2 » avant « NO:10 », ce
que l'ordre alphabétique ne fait pas. À nombre égal, ou sans nombre, on
retombe sur l'ordre alphabétique, et les références sans nombre passent
en fin de famille.

Usage :
    python3 outils/trier.py              range les deux fichiers
    python3 outils/trier.py --montrer    affiche l'ordre sans rien écrire

À relancer après tout ajout de références, puis régénérer l'index :
    python3 outils/index-catalogue.py
"""
import io
import json
import os
import re
import sys

# La copie du site où se trouve CE script, jamais une autre : le 30/12/2026, un chemin
# écrit en dur a fait trier la copie de production depuis une branche d'essai.
RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCES = [
    ("Boutique (particuliers)", RACINE + "/assets/data/boutique.json", "famille", "nom"),
    ("Catalogue pro (salons)", RACINE + "/assets/data/products.json", "category", "name"),
]

SANS_NOMBRE = 10 ** 6

# L'ORDRE DES FAMILLES, et pourquoi celui-là.
#
# Avant ce lot, les familles sortaient dans l'ordre où elles tombaient
# dans le fichier : alphabétique côté boutique, et côté pro les Coffrets
# arrivaient carrément en tête. Un salon qui ouvre le catalogue voyait
# donc cinq coffrets avant la première cire. Les coffrets sont une
# référence d'appoint, pas un produit de réassort — les mettre en
# vitrine donne une fausse idée de la maison.
#
# L'ordre retenu suit le métier plutôt que l'alphabet : d'abord ce qu'un
# barbier rachète toutes les semaines (le coiffage), puis ce qui vient
# après la coupe, puis le soin, puis l'entretien du salon, et en dernier
# les coffrets. Les deux portails partagent cette liste même si leurs
# familles ne se recouvrent pas exactement : chacun y pioche les siennes.
#
# Pour changer l'ordre : modifier cette liste, relancer `trier.py`,
# régénérer l'index. Rien d'autre à toucher.
ORDRE_FAMILLES = [
    # Le coiffage : le cœur du réassort
    "Mat Wax",
    "Aqua Wax",
    "Spider",
    "Poudres coiffantes",
    "Crèmes & Brillantine",
    "Gels & Mousses",
    # Après la coupe : la signature d'un barbershop
    "Colognes 400 ml",
    "Colognes 100 ml",
    "Cream Cologne",
    # Le soin
    "Soins barbe",
    "Rasage",
    "Shampoings & Après-shampoings",
    "Coloration",
    "Crème & Bien-être",
    # L'équipement et l'entretien du salon
    "Peignes & Brosses",
    "Consommables",
    # L'appoint, en dernier
    "Coffrets",
]

# L'ORDRE À LA MAIN, à l'intérieur des familles (demande de Dilhan, 31/12/2026 :
# « que tout soit dans l'ordre vraiment le plus logique »). Ce qui sert ensemble
# se suit : le shampoing, puis l'après-shampoing, puis le masque ; les teintes de
# la plus foncée à la plus claire ; le grand format avant le format voyage.
# Chaque repère est la fin du code-barres. Une référence absente d'ici se range
# à la fin de sa famille selon la règle du numéro, et le script le signale.
# Les familles absentes d'ici (Spider, Colognes, Cream Cologne) sont
# déjà dans le bon ordre avec la règle du numéro et le champ « rang ».
ORDRE_MAIN = {
    "Mat Wax": "81074 86437 81050 81081 81098 81326 85072 85089 88165 85096 87991 70960 73671 "
               "84686 84632 84709 84716",                       # M1 à M12, puis les testeurs
    "Aqua Wax": "88455 88158 88462 88479 88486 88493 88509 88516 72636 73336 87984 "
                "84655 84662 84679",                            # 01 à 10, Milky, B4, puis les 30 ml
    "Poudres coiffantes": "71011 71028 70991 88851 71004 73350 84518 73572 71387 71691 72810",  # ordre donné par Dilhan le 31/12/2026
    "Crèmes & Brillantine": "88523 66826 73305 73176 87502",    # crèmes, boucles, brillantine
    "Gels & Mousses": "85799 73657 84815 80183 86444 85850 81616 89964 80978 80589 74470",  # mousses, sprays, gels
    "Soins barbe": "76160 83153 89971 83160 71523 74357 75231 82361 84648 80152 80169 70113 70120",  # laver, soigner, coiffer, parfumer, combler
    "Rasage": "88875 88899 73473 89254 81722 73664 74036 74029 74012 75095 82967 82968 82966 76358 83054 83641",  # gels, mousses, rasoirs, après
    "Shampoings & Après-shampoings": "71813 71820 71837 88912 83504 80084 80473 88233 88240 71523 82248 80688 80701 84143 66949",
    "Coloration": "82910 85775 72278 72285 73947 73954 81739 81760 81753 81746 81784 82408 82392 82385 82378 72841 72858 72865 73329",
    "Crème & Bien-être": "88943 86024 86017 84525 84532 84549 88561 80800 83955 80794 89292",  # nettoyer, gommer, masques, crèmes
    "Peignes & Brosses": "83405 81371 81647 81654 81661 81388 73824 82989 75224 75217 83351 83368 83375 83382 83399 "
                         "81364 81630 81333 81999 81340 84303 84297 83337 81357 81623",  # peignes, brosses, fondu, barbe, cou
    "Consommables": "71262 71231 71224 71040 86314 66277 66628 66635 74074 75255 89100 70441",  # capes, cols, épilation, tondeuse
    "Coffrets": "84846 84839 73589",
}
RANG_MAIN = {f: {e: i for i, e in enumerate(l.split())} for f, l in ORDRE_MAIN.items()}

# Boutique seulement : la Milk Mousse garde la famille « Soins barbe » (c'est elle
# qui fixe son taux de soldes), mais se range juste après les biphasés.
SUIT = {"8684736671523": "8682035088240"}

# Un nombre, et ce qui le suit immédiatement. Le second groupe sert à
# reconnaître ce qui n'est PAS un numéro de référence.
NOMBRE = re.compile(r"(\d+)\s*([A-Za-zÀ-ÿ%]*)")

# Les unités de contenance et de conditionnement. Sans ce filtre, « CURL
# CREAM 400 ML » se range sur 400 et « HAIR REMOVAL SPATULA (100 PCS) »
# sur 100 — autrement dit sur leur volume, ce qui ne range rien.
UNITES = {"ml", "l", "cl", "g", "gr", "kg", "cm", "mm", "pcs", "pc",
          "pieces", "adet", "%"}

# « 2in1 », « 5 en 1 » : le chiffre dit combien de produits en un, pas
# lequel. On efface la formule entière avant de chercher — sauter le
# seul premier chiffre laisserait le « 1 » de « 2in1 » se faire passer
# pour un numéro de référence.
FORMULE = re.compile(r"\d+\s*(?:in|en)\s*\d+", re.I)

# Les dimensions : « (130X150) » est la taille d'une cape, pas son
# numéro. Effacée pour la même raison que la formule.
DIMENSION = re.compile(r"\d+\s*x\s*\d+", re.I)


def numero(nom):
    """Le numéro de référence porté par le nom, s'il y en a un.

    « 13 - COLOGNE CEDARWOOD » donne 13, « COLOGNE NO:00 NORTHERN
    LIGHTS » donne 0, « MATTE PASTE ARGAN M1 100 ML » donne 1.

    Sont ignorés les nombres qui ne numérotent rien : ceux suivis d'une
    unité (400 ML, 100 PCS, 450 GR), ceux des formules « 2in1 », où le
    chiffre dit combien de produits en un et non lequel, et ceux des
    dimensions « 130X150 ». Un nom sans numéro passe en fin de famille,
    rangé alphabétiquement.
    """
    propre = DIMENSION.sub(" ", FORMULE.sub(" ", nom or ""))
    for m in NOMBRE.finditer(propre):
        if m.group(2).lower() in UNITES:
            continue
        return int(m.group(1))
    return SANS_NOMBRE


def ranger(produits, champ_famille, champ_nom):
    # L'ordre des familles suit ORDRE_FAMILLES quand la famille y figure.
    # Celles qui n'y sont pas gardent leur ordre d'apparition, à la suite :
    # une famille ajoutée demain n'est pas perdue, elle atterrit en fin de
    # liste et attend qu'on lui donne sa place.
    inconnues = []
    for p in produits:
        f = p.get(champ_famille) or ""
        if f not in ORDRE_FAMILLES and f not in inconnues:
            inconnues.append(f)
    rang = {f: i for i, f in enumerate(ORDRE_FAMILLES)}
    for i, f in enumerate(inconnues):
        rang[f] = len(ORDRE_FAMILLES) + i

    def cle(p):
        nom = p.get(champ_nom) or ""
        # « rang » permet d'épingler une référence là où la règle se
        # trompe. Les numéros de deux gammes peuvent entrer en
        # collision dans une même famille : la LOTION N.1 porte le
        # numéro 1, comme la CREAM + COLOGNE 2in1 01, et se glissait
        # entre la 01 et la 02 en coupant la série en deux. Aucune règle
        # automatique ne devinait ça ; un champ facultatif, si.
        pointe = p.get("rang")
        main_ = RANG_MAIN.get(p.get(champ_famille) or "", {})
        place = main_.get(str(p.get("ean") or "")[-5:], len(main_))
        if main_ and place == len(main_) and not (p.get("retire") or p.get("hidden")):
            print("  à placer dans ORDRE_MAIN :", p.get("ean"), nom)
        return (rang[p.get(champ_famille) or ""], place,
                numero(nom) if pointe is None else int(pointe),
                nom.casefold())

    liste = sorted(produits, key=cle)
    for ean, apres in SUIT.items():
        ici = next((p for p in liste if p.get("ean") == ean), None)
        la = next((p for p in liste if p.get("ean") == apres), None)
        if ici and la and ici.get(champ_famille) != la.get(champ_famille):
            liste.remove(ici)
            liste.insert(liste.index(la) + 1, ici)
    return liste


def main(montrer):
    for titre, chemin, champ_famille, champ_nom in SOURCES:
        produits = json.load(io.open(chemin, encoding="utf-8"))
        range_ = ranger(produits, champ_famille, champ_nom)
        bouge = sum(1 for a, b in zip(produits, range_) if a is not b)

        if montrer:
            print("==", titre)
            famille = None
            for p in range_:
                f = p.get(champ_famille)
                if f != famille:
                    famille = f
                    print("  --", f)
                print("     %-5s %s" % (
                    "" if numero(p.get(champ_nom)) == SANS_NOMBRE else numero(p.get(champ_nom)),
                    p.get(champ_nom)))
            continue

        with io.open(chemin, "w", encoding="utf-8") as f:
            json.dump(range_, f, ensure_ascii=False, indent=1)
            f.write("\n")
        print("%-26s %d référence(s), %d déplacée(s)" % (titre, len(range_), bouge))


if __name__ == "__main__":
    main("--montrer" in sys.argv[1:])
