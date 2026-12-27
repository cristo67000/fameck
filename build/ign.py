# -*- coding: utf-8 -*-
"""Tuiles IGN (Géoplateforme, service WMTS public sans clé) → paquet PMTiles hors ligne.

Bibliothèque commune à build/topo.py (Plan IGN) et build/histoire_cartes.py
(Cassini, état-major, carte de 1950, photographies aériennes par époque, relief
LiDAR). Le WMTS sert des tuiles de 256 px en Web Mercator (TILEMATRIXSET=PM) ;
on en assemble quatre du niveau z+1 pour faire une tuile de 512 px du niveau z
(même adressage que la carte de Soest : `tileSize: 512` côté MapLibre, 35 % plus
compact que quatre tuiles de 256 px), réencodée en WebP.

Licence des données : Licence Ouverte Etalab 2.0 (IGN), mention « © IGN ».
"""
import concurrent.futures as cf
import hashlib
import io
import json
import math
import os
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

from PIL import Image

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(RACINE, "build", "cache", "ign")
DATA = os.path.join(RACINE, "data")
PMTILES = os.path.join(RACINE, "build", "pmtiles.exe")
UA = "fameck-build/1.0 (carte locale hors ligne)"
WMTS = ("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER={couche}&STYLE={style}"
        "&FORMAT=image/{format}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}")
TAILLE_MORCEAU = 48_000_000


def log(*a):
    print(*a, flush=True)


def tuile_bbox(z, x, y):
    n = 2 ** z
    lon0 = x / n * 360 - 180
    lon1 = (x + 1) / n * 360 - 180
    lat0 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    lat1 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    return lon0, lat0, lon1, lat1


def tuiles_touchant(geom, z):
    """Tuiles du niveau z dont l'emprise touche la géométrie shapely."""
    from shapely.geometry import box
    from shapely.prepared import prep
    prepare = prep(geom)
    lon0, lat0, lon1, lat1 = geom.bounds
    n = 2 ** z

    def tx(lon):
        return int((lon + 180) / 360 * n)

    def ty(lat):
        return int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)

    sortie = []
    for x in range(max(0, tx(lon0)), min(n - 1, tx(lon1)) + 1):
        for y in range(max(0, ty(lat1)), min(n - 1, ty(lat0)) + 1):
            if prepare.intersects(box(*tuile_bbox(z, x, y))):
                sortie.append((z, x, y))
    return sortie


def region(nom):
    """Géométrie shapely d'un fichier build/<nom>.geojson (Feature ou géométrie nue)."""
    from shapely.geometry import shape
    gj = json.load(open(os.path.join(RACINE, "build", nom + ".geojson"), encoding="utf-8"))
    return shape(gj.get("geometry", gj))


def telecharger_256(couche, style, fmt, z, x, y):
    """Octets d'une tuile WMTS de 256 px (cache disque) ; None si le serveur n'en a pas (404)."""
    dossier = os.path.join(CACHE, couche, str(z), str(x))
    ext = "jpg" if fmt == "jpeg" else fmt
    chemin = os.path.join(dossier, "%d.%s" % (y, ext))
    vide = chemin + ".vide"
    if os.path.exists(chemin) and os.path.getsize(chemin) > 0:
        with open(chemin, "rb") as f:
            return f.read()
    if os.path.exists(vide):
        return None
    os.makedirs(dossier, exist_ok=True)
    url = WMTS.format(couche=couche, style=style, format=fmt, z=z, x=x, y=y)
    derniere = None
    for essai in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                ct = r.headers.get("Content-Type", "")
                octets = r.read()
            if not ct.startswith("image/"):
                raise RuntimeError("réponse non image (%s)" % ct)
            with open(chemin, "wb") as f:
                f.write(octets)
            return octets
        except urllib.error.HTTPError as e:
            if e.code == 404:           # hors couverture de la couche
                derniere = e
                if essai >= 1:          # un 404 passager arrive : on confirme une fois
                    open(vide, "w").close()
                    return None
                time.sleep(1.0)
                continue
            derniere = e
            time.sleep(2 * (essai + 1))
        except Exception as e:  # noqa: BLE001 - réseau : on réessaie
            derniere = e
            time.sleep(2 * (essai + 1))
    raise RuntimeError("tuile %s %d/%d/%d : %s" % (couche, z, x, y, derniere))


def tuile_512(spec, t):
    """Assemble la tuile 512 px (z, x, y) à partir de quatre tuiles 256 px du niveau z+1.
    Rend les octets WebP, ou None si la couche ne couvre pas du tout la tuile."""
    z, x, y = t
    image = None
    for dx in (0, 1):
        for dy in (0, 1):
            octets = telecharger_256(spec["couche"], spec["style"], spec["format"], z + 1, 2 * x + dx, 2 * y + dy)
            if not octets:
                continue
            try:
                quart = Image.open(io.BytesIO(octets))
                quart = quart.convert("RGBA") if quart.mode in ("P", "LA", "RGBA") else quart.convert("RGB")
            except Exception:  # noqa: BLE001 - tuile illisible : traitée comme absente
                continue
            if image is None:
                image = Image.new("RGB", (512, 512), spec.get("fond", (255, 255, 255)))
            if quart.mode == "RGBA":
                image.paste(quart, (256 * dx, 256 * dy), quart)
            else:
                image.paste(quart, (256 * dx, 256 * dy))
    if image is None:
        return None
    if spec.get("gris"):
        image = image.convert("L").convert("RGB")
    b = io.BytesIO()
    image.save(b, "WEBP", quality=spec.get("qualite", 85), method=6)
    return b.getvalue()


def fabriquer(cle, spec, tuiles, bornes, fils=6):
    """Télécharge, assemble et écrit le paquet `cle` (data/<cle>/<cle>.NNN + data/version.json)."""
    t0 = time.time()
    os.makedirs(DATA, exist_ok=True)
    mbtiles = os.path.join(DATA, cle + ".mbtiles")
    if os.path.exists(mbtiles):
        os.remove(mbtiles)
    db = sqlite3.connect(mbtiles)
    db.executescript("""
        CREATE TABLE metadata (name TEXT, value TEXT);
        CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
        CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
    """)
    total = faits = vides = 0
    zmin = min(t[0] for t in tuiles)
    zmax = max(t[0] for t in tuiles)
    log("%s : %s tuiles de 512 px (niveaux %d → %d)" % (cle, format(len(tuiles), ","), zmin, zmax))
    with cf.ThreadPoolExecutor(max_workers=fils) as pool:
        for (z, x, y), octets in zip(tuiles, pool.map(lambda t: tuile_512(spec, t), tuiles)):
            if octets is None:
                vides += 1
                continue
            db.execute("INSERT INTO tiles VALUES (?,?,?,?)", (z, x, (2 ** z - 1) - y, sqlite3.Binary(octets)))
            total += len(octets)
            faits += 1
            if faits % 200 == 0:
                log("  %s/%s tuiles, %.1f Mo, %.0f s" % (format(faits, ","), format(len(tuiles), ","), total / 1e6, time.time() - t0))
    meta = {"name": spec["nom"], "format": "webp", "type": "baselayer", "version": "1",
            "description": spec.get("description", spec["nom"]), "minzoom": str(zmin), "maxzoom": str(zmax),
            "bounds": ",".join("%.4f" % v for v in bornes), "attribution": spec.get("attribution", "© IGN"), "tilesize": "512"}
    db.executemany("INSERT INTO metadata VALUES (?,?)", meta.items())
    db.commit()
    db.close()
    log("  MBTiles : %s tuiles (%d hors couverture), %.1f Mo" % (format(faits, ","), vides, total / 1e6))

    pm = os.path.join(DATA, cle + ".pmtiles")
    if os.path.exists(pm):
        os.remove(pm)
    subprocess.run([PMTILES, "convert", mbtiles, pm], check=True, capture_output=True)
    os.remove(mbtiles)
    taille = os.path.getsize(pm)
    dossier = os.path.join(DATA, cle)
    os.makedirs(dossier, exist_ok=True)
    for ancien in os.listdir(dossier):
        os.remove(os.path.join(dossier, ancien))
    morceaux = []
    h = hashlib.sha256()
    with open(pm, "rb") as f:
        i = 0
        while True:
            bloc = f.read(TAILLE_MORCEAU)
            if not bloc:
                break
            h.update(bloc)
            nom = "%s.%03d" % (cle, i)
            with open(os.path.join(dossier, nom), "wb") as g:
                g.write(bloc)
            morceaux.append("data/%s/%s" % (cle, nom))
            i += 1
    os.remove(pm)
    chemin_version = os.path.join(DATA, "version.json")
    version = json.load(open(chemin_version, encoding="utf-8")) if os.path.exists(chemin_version) else {"paquets": {}}
    fiche = {
        "nom": spec["nom"], "type": "raster", "format": "webp", "taille_tuile": 512,
        "taille": taille, "taille_morceau": TAILLE_MORCEAU, "morceaux": morceaux, "sha256": h.hexdigest(),
        "zoom_min": zmin, "zoom_max": zmax, "tuiles": faits, "osm": time.strftime("%Y-%m-%d"),
        "bornes": [round(v, 4) for v in bornes], "source": spec.get("source", "IGN, Géoplateforme (Licence Ouverte Etalab 2.0)"),
    }
    fiche.update(spec.get("fiche", {}))
    version["paquets"][cle] = fiche
    json.dump(version, open(chemin_version, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    log("%s : %.1f Mo en %d morceau(x), %.0f s" % (cle, taille / 1e6, len(morceaux), time.time() - t0))
    return fiche
