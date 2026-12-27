# -*- coding: utf-8 -*-
"""Serveur local de l'application Fameck.

Sert les fichiers de l'application sur cet ordinateur, avec les requêtes Range
(HTTP 206) dont PMTiles a besoin pour lire les cartes par plages d'octets : rien
ne sort de la machine. Une seule action passe par internet, et seulement quand
on la demande dans l'application (Plus › En ligne › Mettre à jour les horaires) :

    POST /api/maj-horaires   retélécharge les horaires officiels des bus (GTFS
                             TeMo'b et Fluo 57) et refabrique data/bus.json ;
    GET  /api/etat           dit que ce serveur sait le faire.

N'écoute que sur 127.0.0.1 et ::1 (cet ordinateur seulement). Pour consulter
l'application depuis un téléphone du même réseau Wi-Fi : --reseau.

Usage : python build/serveur.py [port] [--reseau] [--ouvrir]
"""
import json
import os
import re
import socket
import subprocess
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


VERROU_MAJ = threading.Lock()


class RangeHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):     # une console lisible : seulement les erreurs
        if args and str(args[1] if len(args) > 1 else "").startswith(("4", "5")):
            super().log_message(format, *args)

    def repondre_json(self, code, objet):
        corps = json.dumps(objet, ensure_ascii=False).encode("utf-8")
        self.range = None
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def meme_origine(self):
        """Refuse une demande venue d'une autre page web que l'application elle-même."""
        origine = self.headers.get("Origin")
        if not origine:
            return True
        hote = self.headers.get("Host", "")
        return origine.split("://", 1)[-1] == hote

    def do_POST(self):
        if self.path.split("?")[0].rstrip("/").endswith("/api/maj-horaires"):
            if not self.meme_origine():
                return self.repondre_json(403, {"ok": False, "erreur": "demande refusée (autre origine)"})
            if not VERROU_MAJ.acquire(blocking=False):
                return self.repondre_json(409, {"ok": False, "erreur": "une mise à jour est déjà en cours"})
            try:
                r = subprocess.run([sys.executable, os.path.join(RACINE, "build", "bus.py"), "--telecharger"], capture_output=True, text=True,
                                   encoding="utf-8", errors="replace", timeout=600, env=dict(os.environ, PYTHONUTF8="1"))
                lignes = [l.strip() for l in (r.stdout + r.stderr).splitlines() if l.strip()]
                if r.returncode != 0:
                    return self.repondre_json(500, {"ok": False, "erreur": (lignes[-1] if lignes else "échec du script")[:300]})
                resume = next((l for l in lignes if l.startswith("Bus :")), "")
                return self.repondre_json(200, {"ok": True, "resume": resume})
            except Exception as e:  # noqa: BLE001
                return self.repondre_json(500, {"ok": False, "erreur": str(e)[:300]})
            finally:
                VERROU_MAJ.release()
        self.send_error(404, "Inconnu")

    def do_GET(self):
        if self.path.split("?")[0].rstrip("/").endswith("/api/etat"):
            return self.repondre_json(200, {"local": True, "maj_horaires": True})
        return super().do_GET()

    def send_head(self):
        self.range = None
        entete = self.headers.get("Range")
        if entete:
            m = re.match(r"bytes=(\d+)-(\d*)$", entete.strip())
            if m:
                debut = int(m.group(1))
                fin = int(m.group(2)) if m.group(2) else None
                self.range = (debut, fin)

        chemin = self.translate_path(self.path)
        if self.range is None or os.path.isdir(chemin):
            return super().send_head()

        try:
            f = open(chemin, "rb")
        except OSError:
            self.send_error(404, "Fichier introuvable")
            return None

        taille = os.fstat(f.fileno()).st_size
        debut, fin = self.range
        if fin is None or fin >= taille:
            fin = taille - 1
        if debut >= taille:
            f.close()
            self.send_error(416, "Plage non satisfaisable")
            return None

        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(chemin))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {debut}-{fin}/{taille}")
        self.send_header("Content-Length", str(fin - debut + 1))
        self.end_headers()
        f.seek(debut)
        self.longueur_restante = fin - debut + 1
        return f

    def copyfile(self, source, sortie):
        if self.range is None:
            return super().copyfile(source, sortie)
        restant = self.longueur_restante
        while restant > 0:
            bloc = source.read(min(65536, restant))
            if not bloc:
                break
            sortie.write(bloc)
            restant -= len(bloc)

    def end_headers(self):
        if self.range is None:
            self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    arguments = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(arguments[0]) if arguments else 8163
    reseau = "--reseau" in sys.argv
    handler = partial(RangeHandler, directory=RACINE)
    adresse = "http://localhost:%d/" % port
    print("Fameck — application locale")
    print("  Adresse : %s" % adresse)
    print("  Dossier : %s" % RACINE)
    # « localhost » se résout en ::1 dans certains navigateurs : on écoute en IPv4 et, si possible, en IPv6.
    try:
        class ServeurV6(ThreadingHTTPServer):
            address_family = socket.AF_INET6
        v6 = ServeurV6(("::" if reseau else "::1", port), handler)
        threading.Thread(target=v6.serve_forever, daemon=True).start()
    except OSError as e:
        print("  (pas d'écoute IPv6 :", e, ")")
    try:
        serveur = ThreadingHTTPServer(("0.0.0.0" if reseau else "127.0.0.1", port), handler)
    except OSError as e:
        print("  Le port %d est déjà pris (%s) : l'application tourne peut-être déjà. Ouvrez %s" % (port, e, adresse))
        if "--ouvrir" in sys.argv:
            webbrowser.open(adresse)
        return 1
    if reseau:
        try:
            ip = socket.gethostbyname(socket.gethostname())
            print("  Depuis un autre appareil du même réseau : http://%s:%d/" % (ip, port))
        except OSError:
            pass
    else:
        print("  Accessible depuis cet ordinateur seulement (ajouter --reseau pour le Wi-Fi).")
    print("  Laissez cette fenêtre ouverte ; Ctrl+C pour arrêter.")
    if "--ouvrir" in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(adresse)).start()
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")
    return 0


if __name__ == "__main__":
    main()
