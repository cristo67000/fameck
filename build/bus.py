# -*- coding: utf-8 -*-
"""Bus et cars : arrêts, lignes, tracés et HORAIRES hors ligne, depuis les GTFS officiels.

Sources (transport.data.gouv.fr, Licence Ouverte / ODbL selon le jeu) :
  - réseau urbain TeMo'b (SMiTU Thionville-Fensch, exploitant Keolis) : toutes les lignes ;
  - cars interurbains Fluo Grand Est 57 : les lignes ayant au moins un arrêt dans l'emprise.

Produit :
  data/bus.json           horaires compacts (arrêts, lignes, calendrier, motifs de
                          desserte, courses, tracés) lus par bus.js : prochains départs
                          à un arrêt, fiche horaire d'une ligne, itinéraire en bus ;
  data/bus-courses.json   identifiants GTFS des courses (pour appliquer le temps réel
                          GTFS-RT quand il y a du réseau) ;
  data/transports.json    (complété) arrêts et tracés des lignes pour la carte.

`python build/bus.py --telecharger` retélécharge d'abord les GTFS (mise à jour des
horaires) ; sans l'option, les fichiers de build/cache/gtfs/ sont réutilisés.
Le serveur local (build/serveur.py) appelle ce script depuis l'application :
« En ligne › Mettre à jour les horaires ».

Usage : python build/bus.py [--telecharger]
"""
import collections
import csv
import datetime as dt
import io
import json
import math
import os
import sys
import time
import urllib.request
import zipfile

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(RACINE, "build", "cache", "gtfs")
DATA = os.path.join(RACINE, "data")
UA = "fameck-build/1.0 (carte locale hors ligne)"
RESEAUX = [
    {"cle": "temob", "nom": "TeMo'b", "exploitant": "Keolis Thionville Fensch", "fichier": "temob.zip", "tout": True,
     "url": "https://transport.data.gouv.fr/resources/80459/download",
     "page": "https://transport.data.gouv.fr/datasets/offre-de-transport-du-reseau-temob-syndicat-mixte-des-transports-urbains-thionville-fensch",
     "temps_reel": "https://proxy.transport.data.gouv.fr/resource/fluo-temob-thionville-gtfs-rt"},
    {"cle": "fluo57", "nom": "Fluo Grand Est 57", "exploitant": "Région Grand Est", "fichier": "fluo57.zip", "tout": False,
     "url": "https://transport.data.gouv.fr/resources/80427/download",
     "page": "https://transport.data.gouv.fr/datasets/offre-de-transport-du-reseau-fluo-grand-est-moselle-57"},
]
FUSION_M = 45          # un arrêt Fluo à moins de 45 m d'un arrêt TeMo'b est le même lieu
TOLERANCE_TRACE = 4.0  # mètres (simplification des tracés)


def log(*a):
    print(*a, flush=True)


def telecharger():
    os.makedirs(CACHE, exist_ok=True)
    for r in RESEAUX:
        chemin = os.path.join(CACHE, r["fichier"])
        req = urllib.request.Request(r["url"], headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=180) as rep:
            octets = rep.read()
        zipfile.ZipFile(io.BytesIO(octets)).testzip()
        with open(chemin + ".part", "wb") as f:
            f.write(octets)
        os.replace(chemin + ".part", chemin)
        log("  %s : %.1f Mo" % (r["fichier"], len(octets) / 1e6))


def lire(zf, nom):
    if nom not in zf.namelist():
        return iter(())
    return csv.DictReader(io.TextIOWrapper(zf.open(nom), encoding="utf-8-sig"))


def minutes(hms):
    h, m, s = hms.split(":")
    return int(h) * 60 + int(m) + (1 if int(s) >= 30 else 0)


def metres(lon1, lat1, lon2, lat2):
    kx = 111320 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot((lon1 - lon2) * kx, (lat1 - lat2) * 110574)


def simplifier(pts, tol):
    """Douglas-Peucker sur [(lon, lat)] ; tolérance en mètres."""
    if len(pts) < 3:
        return list(pts)
    kx = 111320 * math.cos(math.radians(pts[0][1]))
    xy = [(p[0] * kx, p[1] * 110574) for p in pts]
    garder = [False] * len(pts)
    garder[0] = garder[-1] = True
    pile = [(0, len(pts) - 1)]
    while pile:
        a, b = pile.pop()
        if b <= a + 1:
            continue
        ax, ay = xy[a]
        bx, by = xy[b]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        dmax, imax = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if l2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > dmax:
                dmax, imax = d, i
        if dmax > tol:
            garder[imax] = True
            pile.append((a, imax))
            pile.append((imax, b))
    return [p for p, g in zip(pts, garder) if g]


def polyligne(pts):
    """Encodage « polyline » (précision 5) d'une suite [(lon, lat)]."""
    sortie = []
    plat = plon = 0
    for lon, lat in pts:
        for v, prec in ((round(lat * 1e5), plat), (round(lon * 1e5), plon)):
            d = v - prec
            d = ~(d << 1) if d < 0 else (d << 1)
            while d >= 0x20:
                sortie.append(chr((0x20 | (d & 0x1f)) + 63))
                d >>= 5
            sortie.append(chr(d + 63))
        plat, plon = round(lat * 1e5), round(lon * 1e5)
    return "".join(sortie)


def titre(nom):
    """« RUE DU MOULIN » → « Rue du Moulin » ; les noms déjà en casse mixte sont gardés."""
    nom = " ".join(nom.split())
    if nom.upper() != nom:
        return nom
    petits = {"de", "du", "des", "la", "le", "les", "et", "en", "aux", "au", "sur", "sous", "d", "l", "a", "à"}
    mots = []
    for i, m in enumerate(nom.lower().split(" ")):
        parties = []
        for j, p in enumerate(m.split("-")):
            if (i or j) and p in petits:
                parties.append(p)
            elif "'" in p:
                a, b = p.split("'", 1)
                parties.append((a if a in petits and (i or j) else a.capitalize()) + "'" + b.capitalize())
            else:
                parties.append(p.capitalize())
        mots.append("-".join(parties))
    return " ".join(mots)


def main():
    t0 = time.time()
    if "--telecharger" in sys.argv:
        log("Téléchargement des GTFS…")
        telecharger()
    emprise = json.load(open(os.path.join(DATA, "emprise.json"), encoding="utf-8"))["bbox"]

    def dans(lon, lat):
        return emprise[0] <= lon <= emprise[2] and emprise[1] <= lat <= emprise[3]

    arrets = []            # [nom, lon, lat, reseau]
    lignes = []            # [ref, nom, couleur, couleur_texte, reseau]
    services = []          # [masque, debut, fin, plus[], moins[]]
    motifs = []            # dict
    traces = []            # polylignes encodées
    courses_ids = []       # par motif : [trip_id…] (réseaux avec temps réel)
    sources = []
    lignes_carte = []      # pour transports.json
    refs_par_arret = collections.defaultdict(set)
    debut_validite, fin_validite = "99999999", "00000000"

    for reseau in RESEAUX:
        chemin = os.path.join(CACHE, reseau["fichier"])
        if not os.path.exists(chemin):
            log("GTFS absent :", chemin, "(lancer avec --telecharger)")
            return 1
        zf = zipfile.ZipFile(chemin)
        info = next(iter(lire(zf, "feed_info.txt")), {})
        sources.append({"reseau": reseau["nom"], "exploitant": reseau["exploitant"], "page": reseau["page"],
                        "version": info.get("feed_version", ""), "debut": info.get("feed_start_date", ""), "fin": info.get("feed_end_date", ""),
                        "temps_reel": reseau.get("temps_reel", "")})
        debut_validite = min(debut_validite, info.get("feed_start_date") or debut_validite)
        fin_validite = max(fin_validite, info.get("feed_end_date") or fin_validite)

        # --- arrêts : on raisonne à la station (location_type=1), pas au poteau
        stops = {s["stop_id"]: s for s in lire(zf, "stops.txt")}
        station_de = {}
        for sid, s in stops.items():
            parent = s.get("parent_station") or ""
            station_de[sid] = parent if parent in stops else sid

        # --- lignes et courses retenues
        routes = {r["route_id"]: r for r in lire(zf, "routes.txt")}
        trips = {t["trip_id"]: t for t in lire(zf, "trips.txt")}
        horaires = collections.defaultdict(list)    # trip_id -> [(seq, stop_id, arr, dep)]
        for r in lire(zf, "stop_times.txt"):
            if not r["departure_time"] and not r["arrival_time"]:
                continue
            horaires[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], minutes(r["arrival_time"] or r["departure_time"]),
                                           minutes(r["departure_time"] or r["arrival_time"])))
        if not reseau["tout"]:
            routes_utiles = set()
            for tid, hs in horaires.items():
                for _, sid, _, _ in hs:
                    s = stops.get(sid)
                    if s and dans(float(s["stop_lon"]), float(s["stop_lat"])):
                        routes_utiles.add(trips[tid]["route_id"])
                        break
            trips = {tid: t for tid, t in trips.items() if t["route_id"] in routes_utiles}
            log("  %s : %d lignes sur %d touchent l'emprise" % (reseau["nom"], len(routes_utiles), len(routes)))

        # --- stations utilisées → index global (fusion avec un arrêt déjà connu tout proche)
        index_station = {}

        def station(sid):
            st = station_de.get(sid, sid)
            if st in index_station:
                return index_station[st]
            s = stops[st]
            lon, lat = float(s["stop_lon"]), float(s["stop_lat"])
            nom = titre(s["stop_name"])
            if "," in nom and reseau["cle"] != "temob":
                nom = nom
            trouve = None
            if arrets and reseau["cle"] != RESEAUX[0]["cle"]:
                for i, a in enumerate(arrets):
                    if abs(a[1] - lon) < 0.001 and abs(a[2] - lat) < 0.001 and metres(a[1], a[2], lon, lat) < FUSION_M:
                        trouve = i
                        break
            if trouve is None:
                trouve = len(arrets)
                arrets.append([nom, round(lon, 6), round(lat, 6), reseau["cle"]])
            index_station[st] = trouve
            return trouve

        # --- calendrier
        index_service = {}
        cal = {c["service_id"]: c for c in lire(zf, "calendar.txt")}
        exceptions = collections.defaultdict(lambda: ([], []))
        for c in lire(zf, "calendar_dates.txt"):
            exceptions[c["service_id"]][0 if c["exception_type"] == "1" else 1].append(int(c["date"]))

        def service(sid):
            if sid in index_service:
                return index_service[sid]
            c = cal.get(sid)
            masque = 0
            debut = fin = 0
            if c:
                for bit, jour in enumerate(("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")):
                    if c[jour] == "1":
                        masque |= 1 << bit
                debut, fin = int(c["start_date"]), int(c["end_date"])
            plus, moins = exceptions.get(sid, ([], []))
            index_service[sid] = len(services)
            services.append([masque, debut, fin, sorted(plus), sorted(m for m in moins if debut <= m <= fin)])
            return index_service[sid]

        # --- tracés (shapes) des courses retenues
        formes_utiles = set(t.get("shape_id") for t in trips.values() if t.get("shape_id"))
        formes = collections.defaultdict(list)
        for p in lire(zf, "shapes.txt"):
            if p["shape_id"] in formes_utiles:
                formes[p["shape_id"]].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lon"]), float(p["shape_pt_lat"])))
        index_trace = {}

        def trace(shape_id):
            if not shape_id or shape_id not in formes:
                return -1, None
            if shape_id not in index_trace:
                pts = [(lon, lat) for _, lon, lat in sorted(formes[shape_id])]
                pts = simplifier(pts, TOLERANCE_TRACE)
                index_trace[shape_id] = (len(traces), pts)
                traces.append(polyligne(pts))
            return index_trace[shape_id]

        # --- lignes
        index_ligne = {}

        def ligne(route_id):
            if route_id not in index_ligne:
                r = routes[route_id]
                nom = " ".join((r.get("route_long_name") or "").replace("<->", "↔").replace(" - ", " ↔ ").replace("->", "→").split())
                index_ligne[route_id] = len(lignes)
                lignes.append([r.get("route_short_name") or route_id, nom, "#" + (r.get("route_color") or "b45309"),
                               "#" + (r.get("route_text_color") or "ffffff"), reseau["cle"]])
            return index_ligne[route_id]

        # --- motifs de desserte et courses
        par_motif = {}
        n_courses = 0
        for tid, t in trips.items():
            hs = sorted(horaires.get(tid, ()))
            if len(hs) < 2:
                continue
            suite = []
            for _, sid, arr, dep in hs:
                if sid not in stops:
                    continue
                a = station(sid)
                if suite and suite[-1][0] == a:
                    suite[-1] = (a, suite[-1][1], dep)
                    continue
                suite.append((a, arr, dep))
            if len(suite) < 2:
                continue
            li = ligne(t["route_id"])
            cle = (li, t.get("direction_id") or "0", titre(t.get("trip_headsign") or ""), tuple(s[0] for s in suite))
            m = par_motif.get(cle)
            if m is None:
                it, pts = trace(t.get("shape_id"))
                m = {"l": li, "s": int(t.get("direction_id") or 0), "v": cle[2], "a": list(cle[3]), "p": [], "c": [], "t": it, "_ids": [], "_profils": {}, "_pts": pts}
                par_motif[cle] = m
            d0 = suite[0][2]
            profil = tuple(s[2] - d0 for s in suite)
            ip = m["_profils"].get(profil)
            if ip is None:
                ip = len(m["p"])
                m["_profils"][profil] = ip
                m["p"].append(list(profil))
            m["c"].append((d0, service(t["service_id"]), ip, tid))
            n_courses += 1
            for a in cle[3]:
                refs_par_arret[a].add(lignes[li][0])

        for m in par_motif.values():
            m["c"].sort()
            ids = [c[3] for c in m["c"]]
            m["c"] = [[c[0], c[1], c[2]] for c in m["c"]]
            # position de chaque arrêt le long du tracé (indice de sommet, croissant)
            if m["_pts"]:
                pts = m["_pts"]
                k, rangs = 0, []
                for a in m["a"]:
                    lon, lat = arrets[a][1], arrets[a][2]
                    meilleur, dmin = k, 1e12
                    for i in range(k, len(pts)):
                        d = metres(lon, lat, pts[i][0], pts[i][1])
                        if d < dmin:
                            meilleur, dmin = i, d
                        if d > dmin + 1500 and dmin < 120:
                            break
                    k = meilleur
                    rangs.append(k)
                m["k"] = rangs
            del m["_profils"], m["_pts"], m["_ids"]
            motifs.append(m)
            courses_ids.append(ids if reseau.get("temps_reel") else [])

        # --- tracés pour la carte : par ligne, les formes qui couvrent du terrain nouveau
        formes_par_ligne = collections.defaultdict(collections.Counter)
        for t in trips.values():
            if t.get("shape_id") in index_trace:
                formes_par_ligne[t["route_id"]][t["shape_id"]] += 1
        for route_id, compte in formes_par_ligne.items():
            vues, lignes_geo = set(), []
            for shape_id, _ in sorted(compte.items(), key=lambda kv: -len(index_trace[kv[0]][1])):
                pts = index_trace[shape_id][1]
                cases = set()
                for i in range(1, len(pts)):
                    n = max(1, int(metres(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) / 25))
                    for j in range(n + 1):
                        lon = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * j / n
                        lat = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * j / n
                        cases.add((int(lon / 0.0005), int(lat / 0.00035)))
                if not lignes_geo or len(cases - vues) > 0.08 * len(cases):
                    lignes_geo.append([[round(p[0], 5), round(p[1], 5)] for p in simplifier(pts, 8.0)])
                    vues |= cases
            li = index_ligne[route_id]
            lignes_carte.append({"id": "%s-%s" % (reseau["cle"], route_id), "ref": lignes[li][0], "nom": lignes[li][1], "type": "bus",
                                 "couleur": lignes[li][2], "op": reseau["nom"] + " (" + reseau["exploitant"] + ")",
                                 "de": "", "a": "", "traces": lignes_geo, "reseau": reseau["cle"]})
        log("  %s : %d lignes, %d motifs, %d courses, %d tracés" % (reseau["nom"], len(index_ligne), len(par_motif), n_courses, len(index_trace)))

    def cle_ref(r):
        chiffres = "".join(c for c in r if c.isdigit())
        return (0 if r[:1].isdigit() else 1, r.rstrip("0123456789"), int(chiffres) if chiffres else 0, r)

    bus = {
        "maj": dt.date.today().isoformat(),
        "valide": [debut_validite, fin_validite],
        "sources": sources,
        "arrets": arrets,
        "lignes": lignes,
        "services": services,
        "motifs": motifs,
        "traces": traces,
    }
    with open(os.path.join(DATA, "bus.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(bus, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(DATA, "bus-courses.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(courses_ids, f, ensure_ascii=False, separators=(",", ":"))

    # --- carte : arrêts et lignes ajoutés à transports.json (les trains viennent d'OpenStreetMap)
    chemin_t = os.path.join(DATA, "transports.json")
    t = json.load(open(chemin_t, encoding="utf-8")) if os.path.exists(chemin_t) else {"arrets": [], "lignes": []}
    t["arrets"] = [a for a in t["arrets"] if a[3] != "bus"]
    t["lignes"] = [l for l in t["lignes"] if l["type"] != "bus"]
    t["premier_bus"] = len(t["arrets"])       # arrêt de bus n° i de bus.json = arrets[premier_bus + i]
    for i, a in enumerate(arrets):
        t["arrets"].append([a[0], a[1], a[2], "bus", sorted(refs_par_arret.get(i, ()), key=cle_ref)])
    t["lignes"].extend(lignes_carte)
    t["bus"] = {"maj": bus["maj"], "valide": bus["valide"]}
    with open(chemin_t, "w", encoding="utf-8", newline="\n") as f:
        json.dump(t, f, ensure_ascii=False, separators=(",", ":"))

    log("Bus : %d arrêts, %d lignes, %d motifs, %d courses, %d services, %d tracés" % (
        len(arrets), len(lignes), len(motifs), sum(len(m["c"]) for m in motifs), len(services), len(traces)))
    log("  data/bus.json %.0f Ko, data/bus-courses.json %.0f Ko, data/transports.json %.0f Ko (%.0f s)" % (
        os.path.getsize(os.path.join(DATA, "bus.json")) / 1e3, os.path.getsize(os.path.join(DATA, "bus-courses.json")) / 1e3,
        os.path.getsize(chemin_t) / 1e3, time.time() - t0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
