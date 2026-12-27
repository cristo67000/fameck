# -*- coding: utf-8 -*-
"""Carte topographique : Plan IGN (IGN, Géoplateforme) en tuiles hors ligne.

Trois couvertures emboîtées, en tuiles de 512 px (voir build/ign.py) :
  - niveaux 6 → 12 sur tout le département de la MOSELLE (carte d'ensemble :
    routes, villes et villages, forêts, relief estompé) ;
  - niveaux 13 → 15 sur l'EMPRISE détaillée Hayange – Thionville – Guénange –
    Amnéville – Rombas (équivalent 1:10 000 : rues, chemins, lieux-dits,
    courbes de niveau, bâtiments) ;
  - niveau 16 sur la COMMUNE de Fameck (net jusqu'au zoom 17).

Hors de ces couvertures, l'application agrandit la tuile parente (carte.js) puis
laisse voir le fond OpenStreetMap.

Usage : python build/topo.py
"""
import sys

import ign

SPEC = {
    "nom": "Carte topographique (Plan IGN)",
    "couche": "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "style": "normal", "format": "png",
    "qualite": 86,
    "description": "Plan IGN v2 (IGN, Géoplateforme), tuiles 512 px : Moselle, secteur de Fameck, commune",
    "attribution": "© IGN (Licence Ouverte Etalab 2.0)",
    "source": "IGN, Plan IGN v2 (Licence Ouverte Etalab 2.0)",
    "fiche": {"zoom_max_partout": 15, "zoom_max_moselle": 12},
}
Z_MOSELLE = (6, 12)
Z_EMPRISE = (13, 15)
Z_VILLE = 16


def main():
    moselle = ign.region("moselle")
    emprise = ign.region("emprise")
    ville = ign.region("ville").buffer(0.002)
    tuiles = []
    for z in range(Z_MOSELLE[0], Z_MOSELLE[1] + 1):
        tuiles.extend(ign.tuiles_touchant(moselle, z))
    n_moselle = len(tuiles)
    for z in range(Z_EMPRISE[0], Z_EMPRISE[1] + 1):
        tuiles.extend(ign.tuiles_touchant(emprise, z))
    n_emprise = len(tuiles) - n_moselle
    tuiles.extend(ign.tuiles_touchant(ville, Z_VILLE))
    ign.log("Moselle : %d tuiles ; emprise : %d ; commune : %d" % (n_moselle, n_emprise, len(tuiles) - n_moselle - n_emprise))
    ign.fabriquer("topo", SPEC, tuiles, moselle.bounds)


if __name__ == "__main__":
    sys.exit(main())
