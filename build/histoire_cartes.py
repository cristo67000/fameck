# -*- coding: utf-8 -*-
"""Cartes historiques et photographies aériennes par époque (IGN, Géoplateforme).

Un paquet PMTiles par document, en tuiles de 512 px (voir build/ign.py), pour le
module « Histoire » (histoire.js) : on y voit le village du XVIIIe siècle, les
écarts de Budange, Edange, Morlange et Rémelange, puis la ville nouvelle sortir
de terre entre les photos de 1950-1965 et de 1965-1980.

  cassini     Carte de Cassini (XVIIIe s.)                  emprise, niveaux 8 → 13
  etatmajor   Carte de l'état-major (1820-1866)             emprise, niveaux 9 → 14
  carte1950   Carte IGN au 1:50 000 de 1950                 emprise, niveaux 9 → 14
  photo1950   Photographies aériennes 1950-1965             secteur 11 → 15, commune 16
  photo1965   Photographies aériennes 1965-1980             secteur 11 → 15, commune 16
  photo2000   Photographies aériennes 2000-2005             secteur 11 → 15, commune 16
  photo       Photographies aériennes actuelles             emprise 10 → 14, secteur 15, commune 16
  lidar       Relief du sol LiDAR HD (sous la forêt)        secteur 12 → 15, commune 16

« Secteur » = la commune de Fameck et ~1 km autour.

Usage : python build/histoire_cartes.py [cle …]      (sans argument : tout)
"""
import sys

from shapely.geometry import box

import ign

OUVERTE = "IGN, Géoplateforme (Licence Ouverte Etalab 2.0)"
COUCHES = {
    "cassini": {"nom": "Carte de Cassini (XVIIIe siècle)", "couche": "BNF-IGNF_GEOGRAPHICALGRIDSYSTEMS.CASSINI", "style": "normal", "format": "png",
                "qualite": 84, "fond": (238, 229, 205), "zones": [("emprise", 8, 13)],
                "attribution": "Carte de Cassini © BnF / IGN", "source": "BnF et IGN, carte de Cassini (Géoplateforme)",
                "fiche": {"epoque": "vers 1760-1780"}},
    "etatmajor": {"nom": "Carte de l'état-major (1820-1866)", "couche": "GEOGRAPHICALGRIDSYSTEMS.ETATMAJOR40", "style": "normal", "format": "jpeg",
                  "qualite": 84, "fond": (238, 229, 205), "zones": [("emprise", 9, 14)],
                  "attribution": "Carte de l'état-major © IGN", "source": OUVERTE, "fiche": {"epoque": "1820-1866"}},
    "carte1950": {"nom": "Carte IGN de 1950", "couche": "GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN50.1950", "style": "normal", "format": "jpeg",
                  "qualite": 84, "zones": [("emprise", 9, 14)],
                  "attribution": "Carte de 1950 © IGN", "source": OUVERTE, "fiche": {"epoque": "vers 1950"}},
    "photo1950": {"nom": "Photos aériennes 1950-1965", "couche": "ORTHOIMAGERY.ORTHOPHOTOS.1950-1965", "style": "BDORTHOHISTORIQUE", "format": "png",
                  "qualite": 80, "gris": True, "fond": (120, 120, 120), "zones": [("secteur", 11, 15), ("ville", 16, 16)],
                  "attribution": "Photographies aériennes 1950-1965 © IGN", "source": OUVERTE, "fiche": {"epoque": "1950-1965"}},
    "photo1965": {"nom": "Photos aériennes 1965-1980", "couche": "ORTHOIMAGERY.ORTHOPHOTOS.1965-1980", "style": "BDORTHOHISTORIQUE", "format": "png",
                  "qualite": 80, "gris": True, "fond": (120, 120, 120), "zones": [("secteur", 11, 15), ("ville", 16, 16)],
                  "attribution": "Photographies aériennes 1965-1980 © IGN", "source": OUVERTE, "fiche": {"epoque": "1965-1980"}},
    "photo2000": {"nom": "Photos aériennes 2000-2005", "couche": "ORTHOIMAGERY.ORTHOPHOTOS2000-2005", "style": "normal", "format": "jpeg",
                  "qualite": 80, "zones": [("secteur", 11, 15), ("ville", 16, 16)],
                  "attribution": "Photographies aériennes 2000-2005 © IGN", "source": OUVERTE, "fiche": {"epoque": "2000-2005"}},
    "photo": {"nom": "Photos aériennes actuelles", "couche": "ORTHOIMAGERY.ORTHOPHOTOS", "style": "normal", "format": "jpeg",
              "qualite": 80, "zones": [("emprise", 10, 14), ("secteur", 15, 15), ("ville", 16, 16)],
              "attribution": "Photographies aériennes © IGN", "source": OUVERTE, "fiche": {"epoque": "aujourd'hui"}},
    "lidar": {"nom": "Relief du sol (LiDAR HD)", "couche": "IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW", "style": "normal", "format": "png",
              "qualite": 78, "gris": True, "zones": [("secteur", 12, 15), ("ville", 16, 16)],
              "attribution": "Relief LiDAR HD © IGN", "source": OUVERTE, "fiche": {"epoque": "relevé laser récent"}},
}


def zones():
    ville = ign.region("ville")
    b = ville.bounds
    return {
        "emprise": ign.region("emprise"),
        "secteur": box(b[0] - 0.014, b[1] - 0.009, b[2] + 0.014, b[3] + 0.009),
        "ville": ville.buffer(0.002),
    }


def main():
    z = zones()
    voulues = [a for a in sys.argv[1:] if a in COUCHES] or list(COUCHES)
    for cle in voulues:
        spec = COUCHES[cle]
        tuiles = []
        etendue = None
        for nom, z0, z1 in spec["zones"]:
            g = z[nom]
            etendue = g if etendue is None else etendue.union(g)
            for niveau in range(z0, z1 + 1):
                tuiles.extend(ign.tuiles_touchant(g, niveau))
        tuiles = sorted(set(tuiles))
        spec = dict(spec)
        spec["fiche"] = dict(spec.get("fiche", {}), histoire=True,
                             zoom_max_partout=max(z1 for nom, z0, z1 in spec["zones"] if nom != "ville"))
        ign.fabriquer(cle, spec, tuiles, etendue.bounds)


if __name__ == "__main__":
    sys.exit(main())
