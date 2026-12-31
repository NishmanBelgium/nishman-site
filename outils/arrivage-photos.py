"""Les cinq références en attente de photo (31/12/2026). Dilhan envoie les siennes ; celles trouvées
chez les distributeurs Nishman sont déjà dans assets/img/products mais ne se publient pas sans son accord.
    python3 outils/arrivage-photos.py attendre   les masque (état par défaut)
    python3 outils/arrivage-photos.py publier    les affiche, et met la vraie photo de la 974 S
Puis : index-catalogue.py, monter les versions, contrôler."""
import json, os, sys
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "data")
CINQ = {"8684736676504", "8684736676511", "8682035082248", "8684736675095", "8682035081357"}
pub = sys.argv[1] == "publier"
for f in ("products.json", "boutique.json"):
    c = os.path.join(R, f); L = json.load(open(c, encoding="utf-8"))
    for p in L:
        if p["ean"] in CINQ:
            p.pop("retire", None)
            if not pub: p["retire"] = True
        if p["ean"] == "8682035081623": p["image"] = "8682035081623-2027%s.webp" % ("c" if pub else "b")
    open(c, "w", encoding="utf-8").write(json.dumps(L, ensure_ascii=False, indent=1) + "\n")
print(sys.argv[1], "fait")
