# -*- coding: utf-8 -*-
"""Emprises de la carte de Fameck.

Trois niveaux, du plus détaillé au plus large :
  - la COMMUNE de Fameck (contour officiel, geo.api.gouv.fr) : carte topographique
    au niveau le plus fin, cartes historiques ;
  - l'EMPRISE détaillée : rectangle allant de Hayange (ouest) à Guénange (est) et
    de Thionville (nord) à Amnéville et Rombas (sud) — fond vectoriel au zoom 15,
    Plan IGN au 1:10 000, adresses, transports, itinéraires hors ligne ;
  - le département de la MOSELLE (contour ADMIN EXPRESS, Géoplateforme IGN) :
    carte d'ensemble.

Écrit build/emprise.geojson, build/ville.geojson, build/moselle.geojson (régions
passées aux scripts de fabrication) et data/emprise.json, data/commune.json,
data/moselle.json (contours affichés par l'application).

Usage : python build/emprise.py
"""
import json
import os
import urllib.parse
import urllib.request

from shapely.geometry import mapping, shape

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = "fameck-build/1.0 (carte locale hors ligne)"
CENTRE = (6.1086, 49.2992)                  # Fameck, centre ancien (lon, lat)
BBOX = [5.985, 49.21, 6.255, 49.405]        # Hayange – Thionville – Guénange – Amnéville – Rombas
INSEE = "57206"
VILLES = [  # repères de l'emprise détaillée (nom, lon, lat)
    ["Fameck", 6.1086, 49.2992], ["Hayange", 6.0625, 49.3297], ["Thionville", 6.1683, 49.3579],
    ["Guénange", 6.2053, 49.2994], ["Amnéville", 6.1425, 49.2603], ["Rombas", 6.0950, 49.2503],
    ["Florange", 6.1200, 49.3219], ["Uckange", 6.1497, 49.3036], ["Yutz", 6.1890, 49.3550],
    ["Hagondange", 6.1667, 49.2531],
]


def lire(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.loads(r.read().decode("utf-8"))


def arrondir(geom, n=5):
    def tour(c):
        if isinstance(c[0], (int, float)):
            return [round(c[0], n), round(c[1], n)]
        return [tour(x) for x in c]
    return {"type": geom["type"], "coordinates": tour(geom["coordinates"])}


def main():
    os.makedirs(os.path.join(RACINE, "data"), exist_ok=True)
    b = BBOX
    contour = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]
    with open(os.path.join(RACINE, "build", "emprise.geojson"), "w", encoding="utf-8") as f:
        json.dump({"type": "Feature", "properties": {"nom": "Fameck et environs"},
                   "geometry": {"type": "Polygon", "coordinates": [contour]}}, f)
    with open(os.path.join(RACINE, "data", "emprise.json"), "w", encoding="utf-8") as f:
        json.dump({"bbox": b, "contour": contour, "centre": list(CENTRE), "villes": VILLES}, f, ensure_ascii=False)
    print("Emprise détaillée :", b)

    # Commune de Fameck
    c = lire("https://geo.api.gouv.fr/communes/%s?fields=nom,code,codesPostaux,population,surface,centre,contour,mairie&format=json&geometry=contour" % INSEE)
    geom = c["contour"]
    with open(os.path.join(RACINE, "build", "ville.geojson"), "w", encoding="utf-8") as f:
        json.dump(geom, f)
    with open(os.path.join(RACINE, "data", "commune.json"), "w", encoding="utf-8") as f:
        json.dump({"nom": c["nom"], "insee": c["code"], "codes_postaux": c["codesPostaux"], "population": c.get("population"),
                   "surface_ha": c.get("surface"), "mairie": c["mairie"]["coordinates"], "centre": c["centre"]["coordinates"],
                   "bbox": [round(v, 5) for v in shape(geom).bounds], "contour": arrondir(geom),
                   "source": "geo.api.gouv.fr (découpage administratif, Licence Ouverte)"}, f, ensure_ascii=False)
    print("Commune : %s, %s hab., %.2f km²" % (c["nom"], c.get("population"), (c.get("surface") or 0) / 100))

    # Département de la Moselle
    q = urllib.parse.urlencode({"SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature",
                                "TYPENAMES": "ADMINEXPRESS-COG-CARTO.LATEST:departement",
                                "CQL_FILTER": "code_insee='57'", "outputFormat": "application/json"})
    d = lire("https://data.geopf.fr/wfs/ows?" + q)
    g = shape(d["features"][0]["geometry"])
    with open(os.path.join(RACINE, "build", "moselle.geojson"), "w", encoding="utf-8") as f:
        json.dump({"type": "Feature", "properties": {"nom": "Moselle"}, "geometry": mapping(g.buffer(0.02).simplify(0.005))}, f)
    simple = g.simplify(0.0008)
    with open(os.path.join(RACINE, "data", "moselle.json"), "w", encoding="utf-8") as f:
        json.dump({"nom": "Moselle", "code": "57", "bbox": [round(v, 4) for v in g.bounds],
                   "contour": arrondir(mapping(simple), 4),
                   "source": "IGN ADMIN EXPRESS (Licence Ouverte Etalab 2.0)"}, f, ensure_ascii=False)
    print("Moselle : bbox", [round(v, 3) for v in g.bounds], "-", os.path.getsize(os.path.join(RACINE, "data", "moselle.json")) // 1024, "Ko")


if __name__ == "__main__":
    main()
