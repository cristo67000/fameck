# -*- coding: utf-8 -*-
"""Icônes PWA (icons/icon-*.png) et image d'aperçu.

Motif : le blason de Fameck — sur champ d'azur, la chapelle romane de Morlange
(en blanc) et deux croisettes d'or. Polygones Pillow, sans photo ni police.

Usage : python build/icones.py
"""
import pathlib
from PIL import Image, ImageDraw

RACINE = pathlib.Path(__file__).resolve().parent.parent
DOSSIER = RACINE / "icons"
AZUR = (27, 79, 143, 255)
BLANC = (255, 255, 255, 255)
OR = (245, 191, 66, 255)
OMBRE = (20, 60, 112, 255)


def croisette(d, cx, cy, t):
    e = t * 0.16
    d.rectangle([cx - e, cy - t, cx + e, cy + t * 1.25], fill=OR)
    d.rectangle([cx - t * 0.7, cy - e, cx + t * 0.7, cy + e], fill=OR)


def chapelle(d, cx, base, u):
    """Chapelle vue de face : nef à pignon, clocher à flèche, deux bas-côtés."""
    # bas-côtés
    d.polygon([(cx - 3.3 * u, base), (cx - 3.3 * u, base - 1.9 * u), (cx - 1.5 * u, base - 2.9 * u), (cx - 1.5 * u, base)], fill=BLANC)
    d.polygon([(cx + 3.3 * u, base), (cx + 3.3 * u, base - 1.9 * u), (cx + 1.5 * u, base - 2.9 * u), (cx + 1.5 * u, base)], fill=BLANC)
    # nef et pignon
    d.polygon([(cx - 1.9 * u, base), (cx - 1.9 * u, base - 3.4 * u), (cx, base - 5.2 * u), (cx + 1.9 * u, base - 3.4 * u), (cx + 1.9 * u, base)], fill=BLANC)
    # clocher et flèche
    d.rectangle([cx - 0.75 * u, base - 6.3 * u, cx + 0.75 * u, base - 4.4 * u], fill=BLANC)
    d.polygon([(cx - 0.95 * u, base - 6.3 * u), (cx, base - 8.1 * u), (cx + 0.95 * u, base - 6.3 * u)], fill=BLANC)
    # porte et baies en plein cintre
    d.rectangle([cx - 0.6 * u, base - 1.5 * u, cx + 0.6 * u, base], fill=AZUR)
    d.ellipse([cx - 0.6 * u, base - 2.1 * u, cx + 0.6 * u, base - 0.9 * u], fill=AZUR)
    d.ellipse([cx - 0.42 * u, base - 4.0 * u, cx + 0.42 * u, base - 3.1 * u], fill=AZUR)
    for dx in (-2.45, 2.45):
        d.rounded_rectangle([cx + dx * u - 0.28 * u, base - 1.6 * u, cx + dx * u + 0.28 * u, base - 0.6 * u], radius=0.28 * u, fill=AZUR)
    # terrasse
    d.rounded_rectangle([cx - 4.3 * u, base, cx + 4.3 * u, base + 0.55 * u], radius=0.25 * u, fill=BLANC)


def image(taille, marge_ratio, rayon_coins=None):
    echelle = 4                                     # dessin en grand puis réduction : bords lissés
    T = taille * echelle
    img = Image.new("RGBA", (T, T), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rayon_coins:
        d.rounded_rectangle([0, 0, T - 1, T - 1], radius=rayon_coins * echelle, fill=AZUR)
    else:
        d.rectangle([0, 0, T, T], fill=AZUR)
    utile = T * (1 - 2 * marge_ratio)
    u = utile / 10.5
    cx, base = T / 2, T / 2 + utile * 0.36
    chapelle(d, cx, base, u)
    for dx in (-3.6, 3.6):
        croisette(d, cx + dx * u, base - 6.6 * u, u * 0.85)
    return img.resize((taille, taille), Image.LANCZOS)


def main():
    DOSSIER.mkdir(exist_ok=True)
    image(192, 0.08, rayon_coins=36).save(DOSSIER / "icon-192.png")
    image(512, 0.08, rayon_coins=96).save(DOSSIER / "icon-512.png")
    image(512, 0.2).save(DOSSIER / "icon-maskable-512.png")      # zone sûre des icônes adaptatives
    apercu = Image.new("RGBA", (1200, 630), AZUR)
    motif = image(480, 0.04)
    apercu.alpha_composite(motif, (360, 75))
    apercu.convert("RGB").save(DOSSIER / "apercu-1200x630.png")
    print("Icônes écrites dans", DOSSIER)


if __name__ == "__main__":
    main()
