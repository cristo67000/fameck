# -*- coding: utf-8 -*-
"""Réseau de voies : graphe d'itinéraire À PIED, À VÉLO et EN VOITURE, points utiles
et itinéraires balisés, depuis OpenStreetMap (extrait Geofabrik de Lorraine).

Trois fichiers précachés :

  data/graphe.bin      graphe compact (gzip) pour le calcul d'itinéraire sur l'appareil
                       (routage.js) : nœuds = carrefours, arêtes = tronçons avec leur
                       tracé, leur nom et leurs attributs par mode de déplacement ;
  data/pieton.json     points utiles : bancs, toilettes, eau, distributeurs, parkings,
                       arceaux et stations de réparation vélo, stations-service, bornes
                       de recharge, aires de covoiturage, tables de pique-nique…
  data/circuits.json   itinéraires balisés (relations OSM route=hiking|foot|bicycle|mtb)
                       qui traversent l'emprise : sentiers de randonnée, véloroutes —
                       tracés précis, exportables en GPX depuis l'application.

Format du graphe (petit-boutiste, tout aligné sur 4 octets, puis gzip) :
  "FKGRP2\\n\\0" · u32 longueur de l'en-tête · en-tête JSON · puis, aux positions
  données par l'en-tête : noeuds Int32[2N] (lon, lat en millionièmes de degré),
  aretesA Uint32[E], aretesB Uint32[E], traces Uint32[E+1] (indices dans `points`),
  attributs Uint16[E], modes Uint16[E], noms Uint16[E], points Int16[2P] (écarts
  successifs depuis A, points intermédiaires seulement).

`attributs` (marche) :
  bits 0-2  classe : 0 piéton (footway, path, pedestrian, cycleway…), 1 escalier,
            2 zone de rencontre, 3 desserte (residential, service, track…),
            4 tertiaire, 5 secondaire, 6 primaire, 7 INTERDIT À PIED
  bits 3-4  revêtement : 0 inconnu, 1 lisse, 2 pavés, 3 non revêtu
  bits 5-6  éclairage : 0 inconnu, 1 éclairé, 2 non éclairé
  bit 7     passage couvert          bit 8   dans un parc, un jardin ou un bois
  bit 9     escalier avec rampe      bit 10  traversée d'une place piétonne
  bit 11    déconseillé en fauteuil (wheelchair=no)

`modes` (vélo, voiture) :
  bits 0-3  route : 0 autoroute, 1 voie express, 2 primaire, 3 secondaire, 4 tertiaire,
            5 route sans classement, 6 rue résidentielle, 7 zone de rencontre,
            8 voie de service, 9 chemin agricole ou forestier, 10 piste cyclable,
            11 sentier / voie piétonne, 12 escalier, 13 bretelle
  bits 4-5  voiture : 0 interdit, 1 double sens, 2 sens unique A→B, 3 sens unique B→A
  bits 6-7  vélo    : idem
  bit 8     aménagement cyclable (piste, bande, voie verte)
  bit 9     sur un itinéraire cyclable balisé     bit 10  sur un sentier balisé
  bits 11-14 vitesse maximale / 10 km/h (0 = inconnue : valeur par défaut de la classe)
  bit 15    giratoire

Usage : python build/reseau.py
"""
import collections
import csv
import gzip
import json
import math
import os
import re
import struct
import sys
import time

import numpy as np
import osmium
import shapely
from shapely.geometry import LineString, Point, Polygon

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PBF = os.path.join(RACINE, "build", "cache", "pbf", "lorraine-latest.osm.pbf")
SORTIE_GRAPHE = os.path.join(RACINE, "data", "graphe.bin")
SORTIE_POINTS = os.path.join(RACINE, "data", "pieton.json")
SORTIE_CIRCUITS = os.path.join(RACINE, "data", "circuits.json")
COVOITURAGE = os.path.join(RACINE, "build", "cache", "gtfs", "covoit.csv")
MARGE = 0.004                      # degrés (~300 à 450 m) autour de l'emprise
LAT0 = 49.30
KX = 111320 * math.cos(math.radians(LAT0))
KY = 111320

CLASSES_PIED = {
    "footway": 0, "path": 0, "pedestrian": 0, "cycleway": 0, "bridleway": 0, "platform": 0,
    "steps": 1,
    "living_street": 2,
    "residential": 3, "service": 3, "track": 3, "unclassified": 3, "road": 3,
    "tertiary": 4, "tertiary_link": 4,
    "secondary": 5, "secondary_link": 5,
    "primary": 6, "primary_link": 6, "trunk": 6, "trunk_link": 6,
}
ROUTES = {
    "motorway": 0, "trunk": 1, "primary": 2, "primary_link": 2, "secondary": 3, "secondary_link": 3,
    "tertiary": 4, "tertiary_link": 4, "unclassified": 5, "road": 5, "residential": 6, "living_street": 7,
    "service": 8, "track": 9, "cycleway": 10, "path": 11, "footway": 11, "pedestrian": 11, "bridleway": 11,
    "platform": 11, "steps": 12, "motorway_link": 13, "trunk_link": 13,
}
ROUTES_AUTO = {"motorway", "trunk", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link",
               "unclassified", "road", "residential", "living_street", "service", "motorway_link", "trunk_link"}
OUI = ("yes", "designated", "permissive", "destination", "customers", "official")
FERME = ("no", "private", "military", "agricultural", "forestry", "emergency", "delivery", "bus", "psv", "permit")
LISSE = {"asphalt", "paved", "concrete", "paving_stones", "concrete:plates", "concrete:lanes", "metal", "wood", "chipseal", "bricks", "brick"}
PAVES = {"sett", "cobblestone", "unhewn_cobblestone", "cobblestone:flattened"}
NON_REVETU = {"compacted", "fine_gravel", "gravel", "ground", "dirt", "earth", "grass", "sand", "mud", "unpaved",
              "pebblestone", "woodchips", "grass_paver", "rock"}
TYPES_POINTS = ["banc", "toilettes", "eau", "fontaine", "dab", "parking", "velo", "defibrillateur", "boite", "abri", "jeux", "taxi",
                "restaurant", "cafe", "bar", "carburant", "recharge", "covoiturage", "reparation", "piquenique"]
VITESSES_FR = {"FR:urban": 50, "FR:rural": 80, "FR:zone30": 30, "FR:zone20": 20, "FR:motorway": 130, "FR:walk": 10,
               "walk": 10, "FR:living_street": 20}


def log(*a):
    print(*a, flush=True)


def zone():
    gj = json.load(open(os.path.join(RACINE, "build", "emprise.geojson"), encoding="utf-8"))
    xs = [p[0] for p in gj["geometry"]["coordinates"][0]]
    ys = [p[1] for p in gj["geometry"]["coordinates"][0]]
    return (min(xs) - MARGE, min(ys) - MARGE, max(xs) + MARGE, max(ys) + MARGE)


def metres(lon, lat):
    return (lon * KX, lat * KY)


def premier(t, *cles):
    for c in cles:
        v = t.get(c)
        if v:
            return v
    return None


def attributs_pied(t, h):
    """Bits « marche » d'une voie ; classe 7 si elle n'est pas praticable à pied."""
    classe = CLASSES_PIED.get(h)
    pied = t.get("foot")
    interdit = classe is None or pied in ("no", "private", "use_sidepath", "discouraged")
    if not interdit and pied not in OUI:
        if t.get("access") in ("no", "private", "military"):
            interdit = True
        if h in ("trunk", "trunk_link") and t.get("sidewalk") in (None, "no", "none", "separate"):
            interdit = True
        if t.get("motorroad") == "yes":
            interdit = True
    if t.get("indoor") == "yes" or t.get("level") not in (None, "0"):
        interdit = True                               # couloirs intérieurs, niveaux de parking
    a = 7 if interdit else classe
    s = t.get("surface")
    a |= (1 if s in LISSE else 2 if s in PAVES else 3 if s in NON_REVETU else 0) << 3
    lit = t.get("lit")
    a |= (0 if lit is None else 2 if lit in ("no", "disused") else 1) << 5
    if t.get("tunnel") == "building_passage" or t.get("covered") in ("yes", "arcade", "colonnade"):
        a |= 1 << 7
    if h == "steps" and any(t.get(k) in ("yes", "automatic", "separate") for k in ("ramp", "ramp:stroller", "ramp:wheelchair", "ramp:bicycle")):
        a |= 1 << 9
    if t.get("wheelchair") == "no":
        a |= 1 << 11
    return a


def sens_unique(t, h):
    """1 double sens, 2 sens de tracé seulement, 3 sens inverse seulement (règle générale des véhicules)."""
    o = t.get("oneway")
    if o in ("yes", "true", "1"):
        return 2
    if o in ("-1", "reverse"):
        return 3
    if o == "no":
        return 1
    if t.get("junction") in ("roundabout", "circular") or h in ("motorway", "motorway_link"):
        return 2
    return 1


def vitesse(t):
    v = t.get("maxspeed")
    if not v:
        return 0
    if v in VITESSES_FR:
        return VITESSES_FR[v]
    m = re.match(r"^(\d{1,3})", v)
    return int(m.group(1)) if m else 0


def attributs_modes(t, h, balise_velo, balise_pied):
    """Bits « vélo / voiture » d'une voie."""
    m = ROUTES.get(h, 11)
    sens = sens_unique(t, h)
    # --- voiture
    auto = 0
    if h in ROUTES_AUTO:
        acces = premier(t, "motorcar", "motor_vehicle", "vehicle", "access")
        if acces not in FERME and t.get("area") != "yes":
            auto = sens
    elif h == "track" and premier(t, "motorcar", "motor_vehicle") in OUI:
        auto = sens
    # --- vélo
    velo = 0
    b = t.get("bicycle")
    if h in ("motorway", "motorway_link", "steps"):
        velo = 0
    elif b in ("no", "dismount", "use_sidepath", "private"):
        velo = 0
    elif h in ("trunk", "trunk_link") and (t.get("motorroad") == "yes" or b not in OUI):
        velo = 0                                      # voies express : interdites sauf mention contraire
    elif h in ("footway", "platform", "bridleway") and b not in OUI:
        velo = 0
    elif b not in OUI and premier(t, "vehicle", "access") in ("no", "private", "military"):
        velo = 0
    else:
        velo = sens
        if sens != 1:
            contresens = (t.get("oneway:bicycle") == "no" or (t.get("cycleway") or "").startswith("opposite")
                          or (t.get("cycleway:left") or "").startswith("opposite") or (t.get("cycleway:right") or "").startswith("opposite")
                          or t.get("cycleway:both") in ("lane", "track"))
            if contresens and t.get("junction") not in ("roundabout", "circular"):
                velo = 1
        if h in ("path", "track", "pedestrian") and t.get("oneway") is None:
            velo = 1
    m |= auto << 4
    m |= velo << 6
    amenage = (h == "cycleway" or b == "designated"
               or any((t.get(k) or "") in ("lane", "track", "opposite_lane", "opposite_track", "share_busway", "shared_lane")
                      for k in ("cycleway", "cycleway:left", "cycleway:right", "cycleway:both")))
    if amenage and velo:
        m |= 1 << 8
    if balise_velo and velo:
        m |= 1 << 9
    if balise_pied:
        m |= 1 << 10
    v = vitesse(t)
    m |= min(15, round(v / 10)) << 11
    if t.get("junction") in ("roundabout", "circular"):
        m |= 1 << 15
    return m


def point_detail(t):
    """(type, propriétés) d'un objet utile en chemin, ou None."""
    am = t.get("amenity")
    p = {}

    def copier(*cles):
        for c in cles:
            if t.get(c):
                p[c.replace(":", "_")] = t.get(c)[:120]

    if am == "bench":
        return ("banc", p)
    if am == "toilets":
        if t.get("access") in ("private", "no"):
            return None
        copier("fee", "wheelchair", "opening_hours", "changing_table", "name", "access")
        return ("toilettes", p)
    if am == "drinking_water":
        return ("eau", p)
    if am == "fountain":
        copier("name", "drinking_water")
        return ("fontaine", p)
    if am == "atm" or (am == "bank" and t.get("atm") == "yes"):
        copier("operator", "brand", "name", "opening_hours", "wheelchair")
        return ("dab", p)
    if am == "car_pooling" or (am == "parking" and (t.get("carpool") in ("yes", "designated") or t.get("park_ride") in ("yes", "bus", "train"))):
        copier("name", "capacity", "fee", "park_ride", "operator")
        return ("covoiturage", p)
    if am == "parking":
        if t.get("access") in ("private", "no", "permit", "residents", "delivery", "employees"):
            return None
        copier("name", "capacity", "fee", "parking", "capacity:disabled", "maxstay", "opening_hours", "access")
        return ("parking", p)
    if am == "bicycle_parking":
        if t.get("access") in ("private", "no"):
            return None
        copier("capacity", "covered", "bicycle_parking")
        return ("velo", p)
    if am == "bicycle_repair_station" or am == "bicycle_rental":
        copier("name", "operator", "opening_hours", "service:bicycle:pump", "service:bicycle:tools")
        if am == "bicycle_rental":
            p["location"] = "yes"
        return ("reparation", p)
    if am == "fuel":
        copier("name", "brand", "operator", "opening_hours", "fuel:diesel", "fuel:e10", "fuel:e85", "fuel:lpg", "self_service", "payment:credit_cards")
        return ("carburant", p)
    if am == "charging_station":
        if t.get("access") in ("private", "no"):
            return None
        copier("name", "operator", "network", "capacity", "fee", "opening_hours", "socket:type2", "socket:type2_combo", "socket:chademo", "socket:type2:output", "socket:type2_combo:output", "authentication:none")
        return ("recharge", p)
    if t.get("emergency") == "defibrillator":
        copier("defibrillator:location", "opening_hours", "indoor", "access", "operator")
        return ("defibrillateur", p)
    if am == "post_box":
        copier("collection_times", "operator")
        return ("boite", p)
    if am == "shelter" and t.get("shelter_type") not in ("public_transport",):
        copier("shelter_type", "name")
        return ("abri", p)
    if t.get("leisure") == "playground":
        if t.get("access") in ("private", "no"):
            return None
        copier("name")
        return ("jeux", p)
    if t.get("tourism") == "picnic_site" or t.get("leisure") == "picnic_table":
        copier("name", "covered", "fireplace")
        return ("piquenique", p)
    if am == "taxi":
        copier("name", "phone")
        return ("taxi", p)
    # Où manger, boire, se réchauffer : seulement les établissements nommés
    genre = ("restaurant" if am in ("restaurant", "fast_food", "food_court")
             else "cafe" if am in ("cafe", "ice_cream") or t.get("shop") in ("bakery", "pastry", "confectionery")
             else "bar" if am in ("pub", "bar", "biergarten") else None)
    if genre and t.get("name"):
        copier("name", "cuisine", "opening_hours", "phone", "wheelchair", "outdoor_seating", "diet:vegetarian", "addr:street", "addr:housenumber")
        site = t.get("website") or t.get("contact:website")
        if site and site.startswith("http"):
            p["website"] = site[:160]
        if not p.get("phone") and t.get("contact:phone"):
            p["phone"] = t.get("contact:phone")[:40]
        return (genre, p)
    return None


class Relations(osmium.SimpleHandler):
    """Première lecture : relations d'itinéraires balisés (marche, vélo)."""

    def __init__(self):
        super().__init__()
        self.routes = {}                         # id -> {tags, ways}
        self.ways_pied = set()
        self.ways_velo = set()

    def relation(self, r):
        t = r.tags
        if t.get("type") != "route":
            return
        genre = t.get("route")
        if genre not in ("hiking", "foot", "walking", "bicycle", "mtb"):
            return
        ways = [m.ref for m in r.members if m.type == "w"]
        if not ways:
            return
        self.routes[r.id] = {"genre": "velo" if genre in ("bicycle", "mtb") else "pied", "vtt": genre == "mtb",
                             "tags": {k: t.get(k) for k in ("name", "ref", "network", "operator", "osmc:symbol", "distance", "from", "to",
                                                            "description", "website", "symbol", "roundtrip", "colour") if t.get(k)},
                             "ways": ways}
        (self.ways_velo if genre in ("bicycle", "mtb") else self.ways_pied).update(ways)


class Lecture(osmium.SimpleHandler):
    def __init__(self, z, rel):
        super().__init__()
        self.z = z
        self.rel = rel
        self.voulus = rel.ways_pied | rel.ways_velo
        self.geoms = {}        # way id -> coords (chemins membres d'un itinéraire balisé, proches de l'emprise)
        self.voies = []        # (noeuds, coords, attributs, modes, nom, surface_pietonne)
        self.verts = []        # polygones (mètres) : parcs, jardins, bois
        self.points = []       # [type, lon, lat, props]

    def dans(self, lon, lat):
        z = self.z
        return z[0] <= lon <= z[2] and z[1] <= lat <= z[3]

    def node(self, n):
        if len(n.tags) == 0:
            return
        lon, lat = n.location.lon, n.location.lat
        if not self.dans(lon, lat):
            return
        d = point_detail(n.tags)
        if d:
            self.points.append([d[0], round(lon, 6), round(lat, 6), d[1]])

    def way(self, w):
        t = w.tags
        if len(t) == 0:
            return
        try:
            coords = [(n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        if len(coords) < 2:
            return
        z = self.z
        if w.id in self.voulus and any(z[0] - 0.03 <= x <= z[2] + 0.03 and z[1] - 0.03 <= y <= z[3] + 0.03 for x, y in coords):
            self.geoms[w.id] = [(round(x, 6), round(y, 6)) for x, y in coords]
        if not any(self.dans(x, y) for x, y in coords):
            return
        ferme = w.is_closed() and len(coords) >= 4
        h = t.get("highway")
        if h:
            if h in ROUTES:
                a = attributs_pied(t, h)
                m = attributs_modes(t, h, w.id in self.rel.ways_velo, w.id in self.rel.ways_pied)
                if (a & 7) != 7 or (m >> 4) & 15:
                    surface = ferme and t.get("area") == "yes" and h in ("pedestrian", "footway", "path", "living_street")
                    nom = t.get("name", "") or t.get("ref", "")
                    self.voies.append(([n.ref for n in w.nodes], coords, a, m, nom, surface))
            return
        if ferme and (t.get("leisure") in ("park", "garden", "nature_reserve") or t.get("landuse") in ("forest", "village_green", "recreation_ground", "meadow")
                      or t.get("natural") in ("wood", "scrub")):
            p = Polygon([metres(x, y) for x, y in coords])
            if p.is_valid and p.area > 400:
                self.verts.append(p)
        if ferme:
            d = point_detail(t)
            if d:
                lon = sum(c[0] for c in coords[:-1]) / (len(coords) - 1)
                lat = sum(c[1] for c in coords[:-1]) / (len(coords) - 1)
                if self.dans(lon, lat):
                    self.points.append([d[0], round(lon, 6), round(lat, 6), d[1]])


def construire_aretes(voies):
    """Découpe les chemins aux carrefours. Rend (coords par nœud OSM, arêtes)."""
    occurrences = collections.Counter()
    position = {}
    for noeuds, coords, *_ in voies:
        for i, (nid, c) in enumerate(zip(noeuds, coords)):
            occurrences[nid] += 2 if i in (0, len(noeuds) - 1) else 1
            position[nid] = c
    aretes = []   # [a, b, [coords intermédiaires], attributs, modes, nom]

    def ajouter(ids, pts, attr, modes, nom):
        if len(ids) < 2:
            return
        if ids[0] == ids[-1]:
            if len(ids) < 4:
                return
            m = len(ids) // 2             # boucle sur un seul carrefour : coupée en deux
            ajouter(ids[:m + 1], pts[:m + 1], attr, modes, nom)
            ajouter(ids[m:], pts[m:], attr, modes, nom)
            return
        aretes.append([ids[0], ids[-1], pts[1:-1], attr, modes, nom])

    for noeuds, coords, attr, modes, nom, _ in voies:
        debut = 0
        for i in range(1, len(noeuds)):
            if occurrences[noeuds[i]] >= 2 or i == len(noeuds) - 1:
                ajouter(noeuds[debut:i + 1], coords[debut:i + 1], attr, modes, nom)
                debut = i

    # Places piétonnes : OSM n'en donne que le pourtour. On relie entre elles les
    # entrées (nœuds partagés avec une autre voie) quand la ligne droite reste
    # dans la place, pour qu'un itinéraire la traverse au lieu de la contourner.
    traversees = 0
    for noeuds, coords, attr, modes, nom, surface in voies:
        if not surface or (attr & 7) == 7:
            continue
        poly = Polygon([metres(x, y) for x, y in coords])
        if not poly.is_valid or poly.area < 60:
            continue
        large = poly.buffer(0.4)
        entrees = [(nid, c) for nid, c in list(zip(noeuds, coords))[:-1] if occurrences[nid] >= 3][:40]
        for i in range(len(entrees)):
            for j in range(i + 1, len(entrees)):
                (na, ca), (nb, cb) = entrees[i], entrees[j]
                ligne = LineString([metres(*ca), metres(*cb)])
                if ligne.length < 4 or not large.covers(ligne):
                    continue
                if poly.exterior.distance(ligne.interpolate(0.5, normalized=True)) < 1.0:
                    continue                 # longe le bord : le pourtour suffit
                aretes.append([na, nb, [], (attr & ~7) | (1 << 10), 11 | (1 << 6), nom])
                traversees += 1
    return position, aretes, traversees


def composantes(aretes, garde):
    """Plus grande composante connexe du sous-graphe des arêtes vérifiant `garde` : ensemble d'indices."""
    parent = {}

    def racine(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    choisies = [i for i, e in enumerate(aretes) if garde(e)]
    for i in choisies:
        ra, rb = racine(aretes[i][0]), racine(aretes[i][1])
        if ra != rb:
            parent[ra] = rb
    tailles = collections.Counter(racine(aretes[i][0]) for i in choisies)
    if not tailles:
        return set(), 0
    principale = tailles.most_common(1)[0][0]
    dedans = set(i for i in choisies if racine(aretes[i][0]) == principale)
    return dedans, len(choisies) - len(dedans)


def marquer_verts(position, aretes, verts):
    if not verts:
        return
    arbre = shapely.STRtree(verts)
    milieux = []
    for a, b, inter, *_ in aretes:
        pts = [position[a]] + inter + [position[b]]
        m = pts[len(pts) // 2] if len(pts) > 2 else ((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2)
        milieux.append(Point(metres(*m)))
    for i in set(arbre.query(milieux, predicate="within")[0].tolist()):
        aretes[i][3] |= 1 << 8


def ecrire_graphe(position, aretes, date_osm, z):
    index = {}
    for a, b, *_ in aretes:
        for n in (a, b):
            if n not in index:
                index[n] = len(index)
    N, E = len(index), len(aretes)
    noeuds = np.zeros(2 * N, dtype="<i4")
    for nid, i in index.items():
        lon, lat = position[nid]
        noeuds[2 * i] = round(lon * 1e6)
        noeuds[2 * i + 1] = round(lat * 1e6)
    noms = [""]
    rang_nom = {"": 0}
    A = np.zeros(E, dtype="<u4")
    B = np.zeros(E, dtype="<u4")
    traces = np.zeros(E + 1, dtype="<u4")
    attributs = np.zeros(E, dtype="<u2")
    modes = np.zeros(E, dtype="<u2")
    idx_noms = np.zeros(E, dtype="<u2")
    points = []
    km = collections.Counter()
    for e, (a, b, inter, attr, mode, nom) in enumerate(aretes):
        A[e], B[e] = index[a], index[b]
        attributs[e] = attr
        modes[e] = mode
        if nom not in rang_nom:
            rang_nom[nom] = len(noms)
            noms.append(nom)
        idx_noms[e] = rang_nom[nom]
        traces[e] = len(points) // 2
        x0, y0 = round(position[a][0] * 1e6), round(position[a][1] * 1e6)
        for lon, lat in inter:
            x, y = round(lon * 1e6), round(lat * 1e6)
            dx, dy = x - x0, y - y0
            pas = max(1, math.ceil(max(abs(dx), abs(dy)) / 32000))   # un écart doit tenir sur 16 bits
            for k in range(1, pas + 1):
                px, py = x0 + round(dx * k / pas), y0 + round(dy * k / pas)
                points.extend((px - (x0 + round(dx * (k - 1) / pas)), py - (y0 + round(dy * (k - 1) / pas))))
            x0, y0 = x, y
        pts = [position[a]] + inter + [position[b]]
        l = sum(math.hypot((pts[i][0] - pts[i - 1][0]) * KX, (pts[i][1] - pts[i - 1][1]) * KY) for i in range(1, len(pts)))
        km["total"] += l
        if (attr & 7) != 7:
            km["pied"] += l
        if (mode >> 6) & 3:
            km["velo"] += l
        if (mode >> 4) & 3:
            km["voiture"] += l
        if mode & (1 << 8):
            km["amenagement cyclable"] += l
        if mode & (1 << 10):
            km["sentier balise"] += l
    traces[E] = len(points) // 2
    if len(noms) > 65535:
        sys.exit("Trop de noms de rues pour un index sur 16 bits")
    points = np.array(points, dtype="<i2")

    blocs = [("noeuds", noeuds), ("aretesA", A), ("aretesB", B), ("traces", traces), ("attributs", attributs), ("modes", modes),
             ("noms", idx_noms), ("points", points)]
    entete = {
        "format": "FKGRP2", "date": date_osm, "zone": [round(v, 5) for v in z],
        "noeuds": N, "aretes": E, "points": int(len(points) // 2), "noms": noms,
        "blocs": {},
    }

    def assembler():
        brut = json.dumps(entete, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        brut += b" " * ((4 - (8 + 4 + len(brut)) % 4) % 4)
        return b"FKGRP2\n\0" + struct.pack("<I", len(brut)) + brut

    # trois tours : les positions dépendent de la longueur de l'en-tête, qui les contient
    for _ in range(3):
        pos = len(assembler())
        for nom, tab in blocs:
            entete["blocs"][nom] = [pos, int(tab.size)]
            pos += tab.nbytes + (4 - tab.nbytes % 4) % 4
    corps = bytearray(assembler())
    for nom, tab in blocs:
        assert len(corps) == entete["blocs"][nom][0], nom
        corps += tab.tobytes()
        corps += b"\0" * ((4 - len(corps) % 4) % 4)
    compresse = gzip.compress(bytes(corps), compresslevel=9, mtime=0)
    with open(SORTIE_GRAPHE, "wb") as f:
        f.write(compresse)
    return {"noeuds": N, "aretes": E, "points": len(points) // 2, "noms": len(noms) - 1,
            "brut": len(corps), "gzip": len(compresse), "km": {k: round(v / 1000) for k, v in km.items()}}


def date_extrait():
    try:
        h = osmium.io.Reader(PBF).header()
        t = h.get("osmosis_replication_timestamp") or h.get("timestamp") or ""
        if t:
            return t[:10]
    except Exception:  # noqa: BLE001
        pass
    return time.strftime("%Y-%m-%d", time.localtime(os.path.getmtime(PBF)))


def longueur_m(pts):
    return sum(math.hypot((pts[i][0] - pts[i - 1][0]) * KX, (pts[i][1] - pts[i - 1][1]) * KY) for i in range(1, len(pts)))


def chainer(segments):
    """Assemble des chemins bout à bout en lignes aussi longues que possible."""
    restants = [list(s) for s in segments if len(s) >= 2]
    lignes = []
    while restants:
        ligne = restants.pop(0)
        avance = True
        while avance:
            avance = False
            for i, s in enumerate(restants):
                if ligne[-1] == s[0]:
                    ligne.extend(s[1:])
                elif ligne[-1] == s[-1]:
                    ligne.extend(reversed(s[:-1]))
                elif ligne[0] == s[-1]:
                    ligne = s[:-1] + ligne
                elif ligne[0] == s[0]:
                    ligne = list(reversed(s))[:-1] + ligne
                else:
                    continue
                restants.pop(i)
                avance = True
                break
        lignes.append(ligne)
    return lignes


def circuits(rel, geoms, z):
    """Itinéraires balisés dont une part notable passe dans l'emprise."""
    sortie = []
    for rid, r in rel.routes.items():
        segments = [geoms[w] for w in r["ways"] if w in geoms]
        if not segments:
            continue
        lignes = chainer(segments)
        total = sum(longueur_m(l) for l in lignes)
        dedans = 0.0
        for l in lignes:
            for i in range(1, len(l)):
                mx, my = (l[i][0] + l[i - 1][0]) / 2, (l[i][1] + l[i - 1][1]) / 2
                if z[0] <= mx <= z[2] and z[1] <= my <= z[3]:
                    dedans += math.hypot((l[i][0] - l[i - 1][0]) * KX, (l[i][1] - l[i - 1][1]) * KY)
        if dedans < 800:
            continue
        t = r["tags"]
        nom = t.get("name") or t.get("ref") or ""
        if not nom:
            continue
        lignes.sort(key=lambda l: -longueur_m(l))
        xs = [p[0] for l in lignes for p in l]
        ys = [p[1] for l in lignes for p in l]
        boucle = len(lignes) == 1 and lignes[0][0] == lignes[0][-1]
        sortie.append({
            "id": "osm-%d" % rid, "nom": nom, "ref": t.get("ref", ""), "genre": "vtt" if r["vtt"] else r["genre"],
            "reseau": t.get("network", ""), "operateur": t.get("operator", ""), "balisage": t.get("osmc:symbol", "") or t.get("symbol", ""),
            "couleur": t.get("colour", ""), "de": t.get("from", ""), "a": t.get("to", ""), "description": t.get("description", ""),
            "site": t.get("website", ""), "km": round(total / 1000, 1), "km_emprise": round(dedans / 1000, 1),
            "boucle": bool(boucle or t.get("roundtrip") == "yes"), "morceaux": len(lignes),
            "bbox": [min(xs), min(ys), max(xs), max(ys)],
            "traces": [[[p[0], p[1]] for p in l] for l in lignes],
            "source": "OpenStreetMap, relation %d" % rid,
        })
    sortie.sort(key=lambda c: (c["genre"], -c["km_emprise"]))
    return sortie


def covoiturage():
    """Aires de covoiturage du Val de Fensch (data.gouv.fr), en plus de celles d'OSM."""
    pts = []
    if not os.path.exists(COVOITURAGE):
        return pts
    with open(COVOITURAGE, encoding="utf-8-sig", errors="replace") as f:
        echantillon = f.read()
    sep = ";" if echantillon.count(";") > echantillon.count(",") else ","
    for r in csv.DictReader(echantillon.splitlines(), delimiter=sep):
        try:
            lon = float((r.get("Xlong") or r.get("xlong") or r.get("lon") or "").replace(",", "."))
            lat = float((r.get("Ylat") or r.get("ylat") or r.get("lat") or "").replace(",", "."))
        except ValueError:
            continue
        p = {"name": (r.get("nom_lieu") or "Aire de covoiturage").strip()}
        if r.get("nbre_pl"):
            p["capacity"] = r["nbre_pl"].strip()
        if r.get("ad_lieu"):
            p["addr_street"] = r["ad_lieu"].strip()
        p["operator"] = "Val de Fensch (data.gouv.fr)"
        pts.append(["covoiturage", round(lon, 6), round(lat, 6), p])
    return pts


def main():
    if not os.path.exists(PBF):
        log("Extrait Geofabrik absent :", PBF)
        return 1
    z = zone()
    t0 = time.time()
    rel = Relations()
    rel.apply_file(PBF)
    log("Relations : %d itinéraires balisés (%d chemins à pied, %d à vélo), %.0f s" % (
        len(rel.routes), len(rel.ways_pied), len(rel.ways_velo), time.time() - t0))
    lecture = Lecture(z, rel)
    lecture.apply_file(PBF, locations=True)
    log("Lecture : %d voies, %d espaces verts, %d points (%.0f s)" % (
        len(lecture.voies), len(lecture.verts), len(lecture.points), time.time() - t0))

    position, aretes, traversees = construire_aretes(lecture.voies)
    # Par mode, seule la plus grande composante connexe est gardée : un îlot coupé du
    # reste (cour privée, tronçon isolé) ferait échouer le calcul au lieu de le servir.
    pied, e_pied = composantes(aretes, lambda e: (e[3] & 7) != 7)
    velo, e_velo = composantes(aretes, lambda e: (e[4] >> 6) & 3)
    auto, e_auto = composantes(aretes, lambda e: (e[4] >> 4) & 3)
    gardees = []
    for i, e in enumerate(aretes):
        if i not in pied:
            e[3] |= 7
        if i not in velo:
            e[4] &= ~(3 << 6) & 0xFFFF
        if i not in auto:
            e[4] &= ~(3 << 4) & 0xFFFF
        if (e[3] & 7) != 7 or (e[4] >> 4) & 15:
            gardees.append(e)
    aretes = gardees
    marquer_verts(position, aretes, lecture.verts)
    date_osm = date_extrait()
    stats = ecrire_graphe(position, aretes, date_osm, z)
    log("Graphe : %(noeuds)d nœuds, %(aretes)d arêtes, %(points)d points de tracé, %(noms)d noms" % stats)
    log("         km par mode :", stats["km"])
    log("         %d traversées de places ; hors réseau principal : %d arêtes à pied, %d à vélo, %d en voiture" % (traversees, e_pied, e_velo, e_auto))
    log("         %s : %.2f Mo brut, %.2f Mo gzip" % (os.path.relpath(SORTIE_GRAPHE, RACINE), stats["brut"] / 1e6, stats["gzip"] / 1e6))

    tous = lecture.points + covoiturage()
    compte = collections.Counter(p[0] for p in tous)
    points = sorted(tous, key=lambda p: (TYPES_POINTS.index(p[0]), p[2], p[1]))
    sortie = {
        "date": date_osm,
        "types": TYPES_POINTS,
        "points": [[TYPES_POINTS.index(p[0]), p[1], p[2]] + ([p[3]] if p[3] else []) for p in points],
        "remparts": [],
    }
    with open(SORTIE_POINTS, "w", encoding="utf-8", newline="\n") as f:
        json.dump(sortie, f, ensure_ascii=False, separators=(",", ":"))
    log("Points : %s" % ", ".join("%d %s" % (compte[t], t) for t in TYPES_POINTS))
    log("         %s : %.0f Ko" % (os.path.relpath(SORTIE_POINTS, RACINE), os.path.getsize(SORTIE_POINTS) / 1e3))

    cs = circuits(rel, lecture.geoms, z)
    with open(SORTIE_CIRCUITS, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"date": date_osm, "circuits": cs}, f, ensure_ascii=False, separators=(",", ":"))
    log("Itinéraires balisés : %d (%s), %s : %.0f Ko" % (
        len(cs), ", ".join("%d %s" % (n, g) for g, n in collections.Counter(c["genre"] for c in cs).items()),
        os.path.relpath(SORTIE_CIRCUITS, RACINE), os.path.getsize(SORTIE_CIRCUITS) / 1e3))
    for c in cs:
        log("   [%s] %s — %s km (dont %s dans l'emprise) %s %s" % (c["genre"], c["nom"], c["km"], c["km_emprise"], c["reseau"], c["balisage"][:40]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
