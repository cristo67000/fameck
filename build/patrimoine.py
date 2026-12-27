# -*- coding: utf-8 -*-
"""Écrit build/patrimoine.json : patrimoine de Fameck relevé à la main, sources citées.

Les positions tirées d'une image (relief LiDAR de l'éperon barré, plan de Rémelange)
sont converties ici depuis leurs pixels. build/sites.py fusionne ensuite ces fiches
dans data/sites.json.

Usage : python build/patrimoine.py
"""
import json, math, os
RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def px(z, x0, y0, p):
    n = 2 ** z
    X, Y = x0 + p[0] / 256.0, y0 + p[1] / 256.0
    return [round(X / n * 360 - 180, 6), round(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / n)))), 6)]

L = lambda p: px(17, 67750, 44845, p)       # mosaïque LiDAR autour de l'éperon
R = lambda p: px(18, 135516, 89681, p)      # plan de Rémelange

MAIRIE = "https://www.villedefameck.fr/"
PAROISSE = "https://metz.catholique.fr/sites-paroissiaux/frederic-ozanam/notre-paroisse-fozanam/"
eperon = L((705, 548))
chateau = R((400, 410))

sites = [
 {"id": "chapelle-morlange", "osm": "w111306380", "cat": "culte", "nom": "Chapelle Saint-Nicolas de Morlange",
  "epoque": "XIIe siècle (1186-1188) ; nef refaite au XIXe siècle", "protection": "Classée monument historique (liste de 1846), notice Mérimée PA00106759",
  "description": "Ancienne église d'un prieuré de l'abbaye de Gorze, en pierre de Jaumont, sur un plan en croix latine. Citée en 1188, elle est détruite en 1266 pendant la guerre entre le comte de Bar et le comte de Luxembourg, relevée en 1610, de nouveau ruinée en 1635-1636 ; sa nef sert de logement et d'écurie à partir de 1684. Vendue comme bien national, elle échappe à la démolition en 1838 grâce à Prosper Mérimée, est classée et restaurée en 1850. Le portail de l'enclos, à trois piliers, porte les armes de l'abbé de Gorze ; un sarcophage y a été mis au jour en 1939. Le culte dominical y a été célébré jusqu'en 1972. C'est elle qui figure sur le blason de Fameck.",
  "pratique": "Ouverte par l'association « Morlange et sa chapelle » certains dimanches de la belle saison (à vérifier auprès de la mairie, 03 82 88 22 22). Fête de la Saint-Roch les 15 et 16 août.",
  "sources": ["https://www.pop.culture.gouv.fr/notice/merimee/PA00106759", "https://www.villedefameck.fr/La-chapelle-Saint-Nicolas-de-Morlange.DB.htm", PAROISSE]},
 {"id": "eglise-saint-martin", "osm": "w111306928", "cat": "culte", "nom": "Église Saint-Martin (Vieux Fameck)",
  "epoque": "1775 ; chœur du XVe siècle",
  "description": "Église-grange lorraine datée de 1775, dont le chœur carré remonte au XVe siècle ; un ossuaire est accolé à son flanc et l'ancien cimetière l'entoure. La paroisse dépendait de l'abbaye Saint-Martin-lès-Metz. Deux pierres gravées sont prises dans le mur extérieur : l'une porte « Den 19 Februar 1633 », l'autre, datée de 1647, « Icy est la séparation de la cure ».",
  "sources": ["https://www.villedefameck.fr/L-eglise-Saint-Martin-du-Vieux-Fameck.AB.htm", PAROISSE, "https://fr.wikipedia.org/wiki/Fameck"]},
 {"id": "chapelle-sainte-anne", "osm": "w111303230", "cat": "culte", "nom": "Chapelle Sainte-Anne de Budange",
  "epoque": "consacrée en 1707",
  "description": "Chapelle isolée à 450 m à l'est du hameau de Budange, consacrée en 1707 par Mgr du Cambout de Coislin, évêque de Metz ; la date de sa construction n'est pas connue (une date de 1838, parfois citée, correspondrait à une restauration). La tradition veut qu'on ait trouvé là une statue de sainte Anne dans un buisson ; les pierres viendraient de la carrière du Justemont. Des offices réguliers y ont été dits jusqu'en 1963 ; une messe y est encore célébrée le dimanche qui suit le 26 juillet.",
  "sources": ["https://www.villedefameck.fr/La-chapelle-Sainte-Anne-de-Budange.z.htm", PAROISSE]},
 {"id": "chapelle-bosment", "osm": "w111306485", "cat": "culte", "nom": "Chapelle Notre-Dame-de-l'Assomption (cité Bosment)",
  "epoque": "inaugurée le 8 juillet 1956",
  "description": "Chapelle à ossature métallique de type Fillod, construite pour la cité ouvrière Albert-Bosment (cité de Wendel des années 1930, à cheval sur Fameck et Serémange-Erzange) et inaugurée le 8 juillet 1956. Elle est aujourd'hui désacralisée.",
  "sources": [PAROISSE, "https://www.villedefameck.fr/Quartiers.m.htm"]},
 {"id": "chapelle-remelange", "osm": "w111308641", "cat": "culte", "nom": "Chapelle de Rémelange",
  "epoque": "années 1960",
  "description": "Chapelle à structure métallique élevée au moment où la ville nouvelle sortait de terre autour de l'ancien hameau de Rémelange.",
  "sources": [PAROISSE, "https://fr.wikipedia.org/wiki/Rémelange"]},
 {"id": "chateau-remelange", "cat": "chateau", "nom": "Château de Rémelange", "lon": chateau[0], "lat": chateau[1],
  "epoque": "XVIe-XVIIe siècle", "precision": "Position approximative : ancien ensemble de la rue du Château. Propriété privée, ne se visite pas.",
  "description": "Quadrilatère massif flanqué de deux tours carrées, aux fenêtres à meneaux, dit aussi « château des Moines ». Ses origines sont mal connues ; il est désigné comme château en 1716 (famille Kilbourg), passe en 1735 à l'abbaye prémontrée de Justemont, puis à la famille de Wendel après 1918. Racheté par un particulier en 1969, il a été en partie converti en logements. La légende lui prête des Templiers et un souterrain vers le prieuré de Morlange. Le général Henry y vécut. Des fresques de Greg Gawra ornent les abords.",
  "sources": ["https://www.villedefameck.fr/Le-chateau-de-Remelange.FB.htm", "https://fr.wikipedia.org/wiki/Rémelange"]},
 {"id": "eperon-barre", "cat": "archeologie", "nom": "Éperon barré de Fameck", "lon": eperon[0], "lat": eperon[1],
  "epoque": "protohistoire probable — site non daté par l'archéologie",
  "precision": "Forêt communale, parcelle 10. Le panneau municipal se trouve au bout est de la levée (N 49° 17,833' – E 6° 05,329'). Tracé de la levée relevé pour cette application sur le relief LiDAR HD de l'IGN : c'est une lecture du terrain, pas un relevé archéologique.",
  "description": "Promontoire naturel en fer à cheval dominant l'ancien village de Morlange, entre deux ravins. On ne pouvait y accéder que par le plateau, au sud : ce côté a été barré d'une levée de terre et d'un fossé pour faire du promontoire un refuge. La levée, longue d'environ 100 m, se lit très bien sur le relief LiDAR (module Histoire › Relief du sol) et de larges tranchées se voient encore sur place. Le site n'a pas été fouillé et n'est pas protégé ; le panneau du sentier rappelle seulement que les éperons barrés apparaissent à la fin du Néolithique et servent surtout de l'âge du Fer au haut Moyen Âge. Les fouilles préventives menées en contrebas (la Landerre, route de Ranguevaux) ont livré des fermes et des ateliers de la fin du premier âge du Fer. À ne pas confondre avec l'éperon barré du bois des Chênes, à Hayange, inscrit monument historique.",
  "trace": [L(p) for p in [(578, 644), (600, 648), (640, 652), (680, 655), (715, 650), (745, 636)]],
  "trace_nom": "Levée de barrage (lecture du relief LiDAR)",
  "sources": ["http://cities.reseaudesvilles.fr/cities/99/documents/ez4loen70y7cxal.pdf", "https://www.culture.gouv.fr/Regions/Drac-Grand-Est", "https://www.visorando.com/randonnee-circuit-du-renard-au-dessus-de-fameck/"]},
 {"id": "chateau-renard", "cat": "ruines", "nom": "Château Renard", "lon": 6.08553, "lat": 49.29562,
  "epoque": "indéterminée", "precision": "Forêt communale, parcelle 7 — coordonnées du panneau municipal (N 49° 17,737' – E 6° 05,132').",
  "description": "Quelques vieilles pierres, à la pointe d'un petit promontoire, rappellent le château « supposé » du comte de Morlange. La légende raconte que le comte, cruel, fut changé en renard par l'ermite du Justemont ; elle a inspiré le roman pour la jeunesse « Le Renard de Morlange ». Rien n'établit qu'un château se soit dressé ici.",
  "sources": ["http://cities.reseaudesvilles.fr/cities/99/documents/56oc0ypb9nk38us.pdf"]},
 {"id": "point-culminant", "cat": "point_de_vue", "nom": "Point culminant de Fameck (362 m)", "lon": 6.08650, "lat": 49.29074,
  "precision": "Forêt communale, parcelle 22 ; borne géodésique scellée (362,35 m).",
  "description": "Le point le plus haut de la commune, sur le plateau boisé : près de 200 m au-dessus de la vallée (le ban descend à 167 m). Une borne y est scellée.",
  "sources": ["http://cities.reseaudesvilles.fr/cities/99/documents/cah5whcmkgyl7es.pdf"]},
 {"id": "lavoir-morlange", "cat": "lavoir", "nom": "Lavoir de Morlange", "lon": 6.08731, "lat": 49.30606,
  "description": "Chaque hameau avait son lavoir ; celui de Morlange, alimenté par les sources de la côte, a été réaménagé en 1989. Les sources de Morlange ont été captées dès 1886 pour alimenter Thionville.",
  "sources": ["https://www.villedefameck.fr/Les-lavoirs.CB.htm"]},
 {"id": "lavoir-budange", "cat": "lavoir", "nom": "Lavoir de Budange", "lon": 6.11571, "lat": 49.28626,
  "precision": "Position de la BD TOPO de l'IGN.",
  "description": "Lavoir du hameau de Budange, conservé avec ceux de Morlange et d'Edange. Une fontaine se trouve à deux pas, place Émile-Hacquard.",
  "sources": ["https://www.villedefameck.fr/Les-lavoirs.CB.htm"]},
 {"id": "tilleul-edange", "cat": "attraction", "nom": "Square du Tilleul et calvaire d'Edange", "lon": 6.10475, "lat": 49.29209,
  "epoque": "calvaire du XVIIIe siècle",
  "description": "Au cœur du hameau d'Edange, un calvaire du XVIIIe siècle voisine avec le tilleul replanté en 1994 à l'emplacement d'un arbre légendaire abattu en 1946. Edange a gardé un lavoir d'aspect ancien. Sur le cadastre de 1807, le hameau est encore totalement séparé de Fameck.",
  "sources": ["https://www.villedefameck.fr/Les-croix-calvaires-et-bildstocks.EB.htm", "https://www.villedefameck.fr/Quartiers.m.htm"]},
 {"id": "croix-1622", "cat": "croix", "nom": "Croix de 1622 (Rémelange)", "lon": 6.10888, "lat": 49.30678,
  "epoque": "1622", "precision": "Position approximative : la mairie la situe « place d'Épinal », au cœur de Rémelange, près du parc municipal ; à repérer sur place.",
  "description": "La plus ancienne des douze croix, calvaires et bildstocks que compte la commune (cinq à Fameck, une à Edange, trois à Rémelange, trois à Morlange). Les bildstocks, petits oratoires sur colonne, sont typiques de la Lorraine germanophone.",
  "sources": ["https://www.villedefameck.fr/Les-croix-calvaires-et-bildstocks.EB.htm"]},
 {"id": "etang-saint-hubert", "cat": "parc", "nom": "Étang Saint-Hubert", "lon": 6.13476, "lat": 49.29053,
  "description": "Étang de pêche d'1,5 ha et aire de loisirs à la lisière du bois de Saint-Hubert, route d'Uckange, à Budange.",
  "sources": ["https://www.villedefameck.fr/"]},
 {"id": "sources-foret", "cat": "attraction", "nom": "Source de l'Oubli et source du Mal au Ventre", "lon": 6.09310, "lat": 49.28250,
  "precision": "Toponymes et positions de la BD TOPO de l'IGN.",
  "description": "Deux sources voisines, au pied de la côte boisée entre Edange et Budange, dont la carte de l'IGN a gardé les noms.",
  "sources": ["https://geoservices.ign.fr/bdtopo"]},
 {"id": "cite-sociale", "cat": "centre_culturel", "nom": "Cité sociale — Festival du film arabe", "lon": 6.10542, "lat": 49.30638,
  "epoque": "centre social de 1967, Cité sociale en 1972 ; festival depuis 1990",
  "description": "Centre socioculturel né avec la ville nouvelle. C'est ici qu'a été créé en 1990, par Mario Giubilei, Denis Darroy et René Cahen, le Festival du film arabe de Fameck – Val de Fensch, qui réunit chaque mois d'octobre une centaine de projections et environ 15 000 spectateurs.",
  "site": "https://www.festival-fameck.com/",
  "sources": ["https://fr.wikipedia.org/wiki/Festival_du_film_arabe_de_Fameck"]},
 {"id": "parc-municipal", "cat": "parc", "nom": "Parc municipal", "lon": 6.10425, "lat": 49.30364,
  "epoque": "2000-2001",
  "description": "Parc aménagé en 2000-2001 face à l'hôtel de ville (inauguré le 28 octobre 1973), au centre de la ville nouvelle.",
  "sources": ["https://www.villedefameck.fr/Histoire.j.htm"]},
 {"id": "eperon-hayange", "cat": "archeologie", "nom": "Éperon barré du bois des Chênes (Hayange)", "lon": 6.0469, "lat": 49.3283,
  "epoque": "âge du Fer", "protection": "Inscrit monument historique le 24 décembre 1991, notice Mérimée PA00107047",
  "precision": "Position à 500 m près : les sources divergent (ici, celle du toponyme « Bois des Chênes » de l'IGN).",
  "description": "Site fortifié de l'âge du Fer : fossé, rempart de terre à parement de pierres sèches et chemin de ceinture. C'est l'éperon barré protégé de la vallée de la Fensch — celui de Fameck, lui, ne l'est pas.",
  "sources": ["https://pop.culture.gouv.fr/notice/merimee/PA00107047"]},
]
json.dump({"note": "Patrimoine de Fameck relevé pour l'application à partir des sources citées (mairie, paroisse, Mérimée, IGN) ; fusionné dans data/sites.json par build/sites.py.",
           "sites": sites},
          open(os.path.join(RACINE, "build", "patrimoine.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(sites), "fiches ; éperon", eperon, "château", chateau, "levée", [L(p) for p in [(578, 644), (745, 636)]])
