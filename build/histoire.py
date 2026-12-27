# -*- coding: utf-8 -*-
"""Module Histoire : écrit data/histoire.json (récit, repères datés, population,
hameaux, cartes à lire) et data/balades.json (balades proposées).

Tout le texte est rédigé pour l'application d'après les sources listées dans
`sources` (mairie de Fameck, Bouteiller 1868 via DicoTopo, EHESS/INSEE, DRAC,
Mérimée, Wikipédia…). Rien n'est affirmé sans source ; ce qui reste incertain
est dit dans `incertitudes`.

Usage : python build/histoire.py
"""
import json
import os

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PERIODES = [
 {"id": "prehistoire", "titre": "Avant Fameck : chasseurs, fermes gauloises, éperon barré", "dates": "de −90 000 à la conquête romaine",
  "carte": "lidar", "vue": [6.0885, 49.2975, 15.6],
  "texte": [
   "Les plus anciennes traces humaines trouvées sur le ban remontent au Paléolithique moyen : en 2022, un diagnostic de l'Inrap rue de la Centrale a livré des outils de quartz, de quartzite et de chaille taillés selon la méthode Levallois, dans des couches vieilles de 90 000 à 33 000 ans ; une fouille a suivi au printemps 2024. C'est une découverte rare dans la vallée de la Moselle.",
   "Les fouilles menées avant les lotissements et les zones d'activités dessinent ensuite un terroir habité de longue date : traces du Néolithique final et urnes de l'âge du Bronze à la ZAC Sainte-Agathe, ferme de la fin du premier âge du Fer à la Landerre (puits, silo, greniers), atelier de réduction du fer de la même époque route de Ranguevaux, bâtiments gaulois de La Tène.",
   "Au-dessus de Morlange, dans la forêt communale, un promontoire en fer à cheval a été barré d'une levée de terre pour servir de refuge : c'est l'éperon barré de Fameck. Il n'a jamais été fouillé et n'est pas daté ; la levée, longue d'une centaine de mètres, se lit très bien sur le relief LiDAR (carte « Relief du sol »)."],
  "lieux": [{"nom": "Éperon barré", "site": "fk-eperon-barre"}, {"nom": "Château Renard", "site": "fk-chateau-renard"}]},
 {"id": "antiquite", "titre": "Des fermes près de la voie de Metz à Trèves", "dates": "Ier – IIIe siècle",
  "carte": "carte1950", "vue": [6.118, 49.303, 13.6],
  "texte": [
   "À l'époque romaine, la grande voie de Metz à Trèves passe à l'est du ban, le long de la Moselle ; les champs fouillés à la ZAC Sainte-Agathe étaient découpés perpendiculairement à elle, à 500 m de distance.",
   "Un habitat rural des Ier et IIe siècles a été reconnu à la Landerre (bâtiment sur fondations de pierre, cave drainée), une occupation des IIe-IIIe siècles à la Feltière, et deux tombes à bûcher ont été signalées par l'Inrap."],
  "lieux": []},
 {"id": "mentions", "titre": "855 – 1157 : cinq villages entrent dans les textes", "dates": "haut Moyen Âge",
  "carte": "cassini", "vue": [6.104, 49.298, 12.6],
  "texte": [
   "Rémelange apparaît le premier : une charte de l'empereur Lothaire cite en 855 « fiscum nostrum Rumeliacum », un domaine du fisc impérial. En 959, le cartulaire de l'abbaye de Gorze nomme Budange (Bodingias), Edange (Adingias) et Morlange (Morlingias). Fameck n'est cité qu'en 1157, sous la forme Falmacres, parmi les biens de l'abbaye Saint-Martin-lès-Metz.",
   "Les noms en -ange (-ingen en francique) rappellent des domaines fondés par des chefs de famille germaniques : Bodo pour Budange, Maurilo pour Morlange. Fameck viendrait du nom d'homme Folmar suivi de « curtis » (le domaine) ou de « maceria » (la muraille, Macheren en allemand). En platt, on disait Famesch ou Felmer."],
  "lieux": [{"nom": "Chapelle de Morlange", "site": "w111306380"}]},
 {"id": "ancien-regime", "titre": "Entre Lorraine, Luxembourg et Trois-Évêchés", "dates": "XIIe – XVIIIe siècle",
  "carte": "cassini", "vue": [6.100, 49.300, 12.8],
  "texte": [
   "Le territoire est alors une mosaïque. Fameck appartient à l'abbaye Saint-Martin-lès-Metz et relève de la communauté de Morlange ; le village est « mi-parti » entre la Lorraine (Barrois) et les Trois-Évêchés. Morlange a pour seigneur foncier l'abbé de Gorze, qui y tient un prieuré : sa chapelle Saint-Nicolas, bâtie vers 1186-1188, est détruite en 1266 dans la guerre entre Bar et Luxembourg, relevée en 1610, ruinée de nouveau en 1635-1636 pendant la guerre de Trente Ans.",
   "Budange est un fief à haute, moyenne et basse justice, tenu par une famille d'ancienne chevalerie. Fameck (Velmachren) et Budange figurent aussi dans les dénombrements de la prévôté luxembourgeoise de Thionville : trois feux à Fameck en 1473, un et demi en 1528 — la mesure d'un tout petit village.",
   "À Rémelange, le château est désigné comme tel en 1716 ; l'abbaye prémontrée de Justemont, sur la côte voisine, l'acquiert en 1735. La chapelle Sainte-Anne de Budange est consacrée en 1707, l'église Saint-Martin du vieux Fameck reconstruite en 1775 autour d'un chœur du XVe siècle. La plus ancienne des croix de chemin porte la date de 1622."],
  "lieux": [{"nom": "Église Saint-Martin", "site": "w111306928"}, {"nom": "Chapelle Sainte-Anne", "site": "w111303230"}, {"nom": "Château de Rémelange", "site": "fk-chateau-remelange"}]},
 {"id": "france", "titre": "1659 – 1810 : français, puis une seule commune", "dates": "du traité des Pyrénées à l'Empire",
  "carte": "etatmajor", "vue": [6.104, 49.298, 13.4],
  "texte": [
   "La part luxembourgeoise du territoire, avec la prévôté de Thionville, devient française au traité des Pyrénées (1659). La part barroise suit le sort du duché de Lorraine et de Bar, réuni à la France en 1766.",
   "À la Révolution, Fameck (avec Edange), Budange et Morlange (avec Rémelange) forment trois communes. Un décret impérial du 8 novembre 1810 les réunit en une seule : Charles Plassiart, maire de Morlange, devient le premier maire du Fameck que nous connaissons. En 1817, on compte 361 habitants à Fameck, 331 à Budange, 367 à Morlange."],
  "lieux": []},
 {"id": "xixe", "titre": "XIXe siècle : un pays de vignes et de cerises", "dates": "1810 – 1870",
  "carte": "etatmajor", "vue": [6.104, 49.298, 13.6],
  "texte": [
   "La carte de l'état-major montre un chapelet de petits villages séparés par des champs. Les coteaux portent alors de la vigne : Morlange en compte 25 hectares vers 1850. Sur le cadastre de 1807, Edange est encore totalement isolé de Fameck.",
   "En 1838, la chapelle de Morlange, vendue comme bien national et à l'abandon, est promise à la démolition ; Prosper Mérimée, inspecteur des monuments historiques, fait annuler l'arrêté. Elle est classée (liste de 1846) et restaurée en 1850. La population tourne autour de 1 100 à 1 250 habitants pendant tout le siècle."],
  "lieux": [{"nom": "Chapelle de Morlange", "site": "w111306380"}, {"nom": "Calvaire d'Edange", "site": "fk-tilleul-edange"}]},
 {"id": "annexion", "titre": "1871 – 1918 : Fameck en terre d'Empire", "dates": "l'annexion allemande",
  "carte": "etatmajor", "vue": [6.104, 49.300, 13.2],
  "texte": [
   "Le traité de Francfort (10 mai 1871) fait de Fameck un village allemand du Kreis Diedenhofen. Le nom reste Fameck ; les écarts deviennent Büdingen, Edingen, Morlingen, Ober- et Nieder-Remelingen. En 1886, les sources de Morlange sont captées pour alimenter Thionville.",
   "En 1904, le village fait parler de lui jusqu'au Reichstag : l'inhumation d'un protestant, Karl Stockmann, le 23 janvier, conduit l'évêque de Metz, Mgr Benzler, à frapper le cimetière d'interdit ; la mesure n'est levée que le 14 mai. C'est « l'affaire du cimetière de Fameck ».",
   "Tout autour, la sidérurgie grandit — forges de Wendel à Hayange, hauts-fourneaux Stumm à Uckange (1890) — mais aucune usine, aucune mine ne s'installe sur le ban. Le tramway arrive en 1912 par un embranchement venu de Florange ; pendant la guerre, un transporteur aérien de minerai traverse Budange. Fameck compte 1 296 habitants en 1910."],
  "lieux": []},
 {"id": "entre-deux-guerres", "titre": "1919 – 1945 : la première cité, puis la guerre", "dates": "entre-deux-guerres et Seconde Guerre mondiale",
  "carte": "carte1950", "vue": [6.100, 49.312, 14.2],
  "texte": [
   "Redevenu français, Fameck reste un bourg agricole, « capitale régionale de la cerise ». Mais la maison de Wendel y bâtit dans les années 1930 sa première cité ouvrière, la cité Albert-Bosment, à la limite de Serémange : vingt et un immeubles de six logements, puis une cinquantaine de maisons doubles. La population double, de 1 310 habitants en 1921 à 2 514 en 1936.",
   "Annexé de fait en 1940, le village voit 412 de ses habitants expulsés (128 foyers d'après un état du 29 août 1941). Il est libéré à partir du 10 septembre 1944 par le 1er bataillon du 357e régiment d'infanterie américain (90e division, 3e armée)."],
  "lieux": [{"nom": "Chapelle de la cité Bosment", "site": "w111306485"}]},
 {"id": "ville-nouvelle", "titre": "1948 – 1975 : « la ville aux 5 000 enfants »", "dates": "les Trente Glorieuses",
  "carte": "photo1965", "vue": [6.1045, 49.3055, 14.6],
  "texte": [
   "Tout bascule avec la Sollac, fondée le 13 décembre 1948 à Serémange-Florange : ses laminoirs ont besoin de milliers d'ouvriers, et Fameck a des terres. La cité Oury-Sud sort de terre au début des années 1950, la cité Fillod — des maisons métalliques — en 1953 et 1954. Le dernier tramway circule en septembre 1952.",
   "En 1959 est créée la ZUP de Rémelange, confiée à l'architecte-urbaniste Henri-Jean Calsat : 5 000 logements sont prévus autour de l'ancien hameau. En 1964, environ 3 000 personnes venues de l'étranger s'installent en une seule année. Les agriculteurs, eux, passent de 43 exploitants en 1950 à 20 en 1960.",
   "Les chiffres donnent le vertige : 4 543 habitants en 1954, 7 571 en 1962, 14 034 en 1968, 17 755 en 1975 — le maximum de toute l'histoire de la commune. En 1971, les écoles accueillent 5 262 élèves : Fameck est « la ville aux 5 000 enfants ». Suivent le lycée Saint-Exupéry (1965), le centre social (1967) devenu Cité sociale (1972), l'hôtel de ville (28 octobre 1973).",
   "Comparez les photographies aériennes de 1950-1965 et de 1965-1980 : entre les deux, les vergers de Rémelange ont laissé place aux barres et aux tours."],
  "lieux": [{"nom": "Cité sociale", "site": "fk-cite-sociale"}, {"nom": "Parc municipal et hôtel de ville", "site": "fk-parc-municipal"}]},
 {"id": "renouveau", "titre": "Depuis 1975 : la crise, puis une ville qui se recompose", "dates": "de la crise de la sidérurgie à aujourd'hui",
  "carte": "photo", "vue": [6.104, 49.303, 13.8],
  "texte": [
   "La crise de la sidérurgie lorraine frappe de plein fouet une ville qui loge les ouvriers des usines voisines : Fameck perd environ 3 000 habitants dans les années 1980 et retombe à 12 181 en 2009. En 1984, l'« opération couleur » du plasticien Bernard Lassus s'accompagne de la démolition de 390 des 1 456 appartements concernés. Le haut-fourneau U4 d'Uckange s'éteint en 1991.",
   "La ville se réinvente par la culture et le cadre de vie : le Festival du film arabe naît en 1990 à la Cité sociale, la cité des sports ouvre en 1991, le « Projet vert » balise la forêt en 1995, le parc municipal est aménagé en 2000-2001. Le quartier de Rémelange reste un quartier prioritaire de la politique de la ville.",
   "Depuis 2006, le Domaine de la Forêt (40 hectares, 770 foyers) étend la ville vers Edange et la lisière, et la zone Sainte-Agathe borde l'A30. La population remonte : 14 442 habitants au 1er janvier 2025. Depuis le 1er janvier 2026, Fameck fait partie de Thionville Fensch Agglomération."],
  "lieux": []},
]

REPERES = [
 ["de −90 000 à −33 000", "Outils du Paléolithique moyen, rue de la Centrale (diagnostic Inrap 2022, fouille 2024)."],
 ["VIe – Ve s. av. J.-C.", "Ferme de la Landerre et atelier du fer de la route de Ranguevaux (premier âge du Fer)."],
 ["855", "Rémelange : « fiscum nostrum Rumeliacum », charte de l'empereur Lothaire."],
 ["959", "Budange, Edange et Morlange dans le cartulaire de Gorze."],
 ["1157", "Première mention de Fameck : Falmacres (abbaye Saint-Martin-lès-Metz)."],
 ["1186-1188", "Chapelle Saint-Nicolas de Morlange, prieuré de l'abbaye de Gorze."],
 ["1266", "La chapelle est détruite dans la guerre entre Bar et Luxembourg."],
 ["1473", "Trois feux à Fameck (Velmachren) dans la prévôté luxembourgeoise de Thionville."],
 ["1622", "Croix de Rémelange, la plus ancienne des douze croix de la commune."],
 ["1635-1636", "Guerre de Trente Ans : la chapelle de Morlange est de nouveau ruinée."],
 ["1659", "Traité des Pyrénées : la prévôté de Thionville devient française."],
 ["1671", "Premiers registres paroissiaux."],
 ["1707", "Consécration de la chapelle Sainte-Anne de Budange."],
 ["1735", "L'abbaye de Justemont acquiert le château de Rémelange."],
 ["1775", "Église Saint-Martin du vieux Fameck."],
 ["8 novembre 1810", "Décret impérial : Budange et Morlange-lès-Rémelange sont réunies à Fameck."],
 ["1838-1850", "Mérimée sauve la chapelle de Morlange ; classement (liste de 1846), restauration."],
 ["10 mai 1871", "Traité de Francfort : Fameck devient allemand."],
 ["1886", "Captage des sources de Morlange pour Thionville."],
 ["1904", "« Affaire du cimetière de Fameck », débattue au Reichstag."],
 ["1912", "Tramway : embranchement Florange – Fameck (dernier voyage en septembre 1952)."],
 ["années 1930", "Cité Albert-Bosment (de Wendel), première cité ouvrière."],
 ["1941", "412 habitants expulsés (état du 29 août 1941)."],
 ["10 septembre 1944", "Début de la libération par le 357e régiment d'infanterie américain."],
 ["13 décembre 1948", "Fondation de la Sollac à Serémange-Florange."],
 ["1953-1954", "Cité Fillod ; cité Oury-Sud au début des années 1950."],
 ["8 juillet 1956", "Inauguration de la chapelle Notre-Dame-de-l'Assomption, cité Bosment."],
 ["1959", "Création de la ZUP de Rémelange (5 000 logements prévus, urbaniste H.-J. Calsat)."],
 ["1965", "Lycée Saint-Exupéry."],
 ["1971", "5 262 élèves : « la ville aux 5 000 enfants »."],
 ["28 octobre 1973", "Inauguration de l'hôtel de ville."],
 ["1975", "17 755 habitants : le maximum."],
 ["14 avril 1976", "Centre commercial de la Feltière."],
 ["1984", "Opération couleur de Bernard Lassus ; 390 logements démolis."],
 ["1990", "Premier Festival du film arabe de Fameck."],
 ["1995", "« Projet vert » : sentiers de la forêt communale."],
 ["2000-2001", "Parc municipal."],
 ["2006", "Début du Domaine de la Forêt (40 ha, 770 foyers)."],
 ["2010 et 2012", "Jumelages avec Raiano (Abruzzes) et Schlüchtern (Hesse)."],
 ["1er janvier 2026", "Naissance de Thionville Fensch Agglomération (23 communes)."],
]

POPULATION = [[1793, 305], [1800, 275], [1806, 349], [1821, 1011], [1836, 1168], [1841, 1268], [1861, 1175], [1866, 1170], [1871, 1109], [1875, 1083],
              [1880, 1066], [1885, 1149], [1890, 1176], [1895, 1122], [1900, 1206], [1905, 1254], [1910, 1296], [1921, 1310], [1926, 1514], [1931, 1954],
              [1936, 2514], [1946, 2961], [1954, 4543], [1962, 7571], [1968, 14034], [1975, 17755], [1982, 14942], [1990, 13922], [1999, 12635],
              [2006, 12441], [2009, 12181], [2012, 13656], [2015, 13814], [2018, 14243], [2020, 14829], [2023, 14788], [2025, 14442]]

HAMEAUX = [
 {"nom": "Vieux Fameck", "lon": 6.11136, "lat": 49.29802, "mention": "Falmacres, 1157",
  "texte": "Le village d'origine, groupé autour de l'église Saint-Martin (1775, chœur du XVe siècle) et de la rue des Ducs-de-Bar, où subsistent des fermes lorraines des XVIIIe et XIXe siècles avec leurs escaliers de cave extérieurs. Formes anciennes : Faumacres (1186), Famequm (1188), Velmachren (1473), Famecq (1749). Platt : Famesch, Felmer."},
 {"nom": "Rémelange", "lon": 6.10505, "lat": 49.30847, "mention": "Rumeliacum, 855",
  "texte": "Le plus anciennement cité : un domaine du fisc impérial en 855. Haute et Basse Rémelange dépendaient de la mairie de Morlange. Son château, tenu par les Kilbourg en 1716, passe à l'abbaye de Justemont en 1735 puis aux de Wendel. C'est autour de ce hameau qu'a été bâtie la ville nouvelle à partir de 1959. Platt : Remléngen."},
 {"nom": "Morlange", "lon": 6.08533, "lat": 49.30693, "mention": "Morlingias, 959",
  "texte": "Village-rue au pied de la côte, longtemps chef-lieu : sa mairie regroupait en 1689 Morlange, les deux Rémelange, Edange et la rue vers la côte de Fameck. Prieuré de l'abbaye de Gorze, chapelle Saint-Nicolas classée, lavoir, 25 hectares de vignes vers 1850. Commune (Morlange-lès-Rémelange) jusqu'au décret de 1810. Platt : Murléngen."},
 {"nom": "Edange", "lon": 6.10475, "lat": 49.29217, "mention": "Adingias, 959",
  "texte": "Hameau uni à Fameck dès la Révolution, encore totalement isolé sur le cadastre de 1807. Calvaire du XVIIIe siècle, lavoir, et un tilleul légendaire abattu en 1946 puis replanté en 1994. Allemand Edingen, platt Edéngen."},
 {"nom": "Budange", "lon": 6.11681, "lat": 49.28685, "mention": "Bodingias, 959",
  "texte": "« Budange-sous-Justemont », village groupé au pied de la côte, ancien fief à haute justice ; un linteau y porte la date de 1576. Chapelle Sainte-Anne (consacrée en 1707), école de 1901, lavoir, étang Saint-Hubert. Commune jusqu'au décret de 1810. Platt : Biddéngen."},
]

QUARTIERS = [  # le développement de la ville, étape par étape (points repères)
 {"nom": "Vieux Fameck", "epoque": "origines", "quand": "cité en 1157", "lon": 6.11136, "lat": 49.29802},
 {"nom": "Rémelange", "epoque": "origines", "quand": "cité en 855", "lon": 6.10505, "lat": 49.30847},
 {"nom": "Morlange", "epoque": "origines", "quand": "cité en 959", "lon": 6.08533, "lat": 49.30693},
 {"nom": "Edange", "epoque": "origines", "quand": "cité en 959", "lon": 6.10475, "lat": 49.29217},
 {"nom": "Budange", "epoque": "origines", "quand": "cité en 959", "lon": 6.11681, "lat": 49.28685},
 {"nom": "Cité Bosment", "epoque": "cites", "quand": "années 1930", "lon": 6.0990, "lat": 49.3142},
 {"nom": "Cité Oury-Sud", "epoque": "cites", "quand": "début des années 1950", "lon": 6.116535, "lat": 49.31735},
 {"nom": "ZUP de Rémelange", "epoque": "zup", "quand": "à partir de 1959", "lon": 6.1040, "lat": 49.3062},
 {"nom": "Lycée Saint-Exupéry", "epoque": "zup", "quand": "1965", "lon": 6.111307, "lat": 49.305974},
 {"nom": "Hôtel de ville", "epoque": "zup", "quand": "1973", "lon": 6.102543, "lat": 49.304502},
 {"nom": "La Feltière", "epoque": "recent", "quand": "centre commercial, 1976", "lon": 6.121796, "lat": 49.302928},
 {"nom": "Cité des sports", "epoque": "recent", "quand": "1991", "lon": 6.11045, "lat": 49.305678},
 {"nom": "Domaine de la Forêt", "epoque": "xxie", "quand": "à partir de 2006", "lon": 6.0976, "lat": 49.2998},
 {"nom": "ZAC Sainte-Agathe", "epoque": "xxie", "quand": "années 2000", "lon": 6.1190, "lat": 49.3105},
]

CARTES = [
 {"cle": "cassini", "titre": "Carte de Cassini", "date": "vers 1760-1780", "annee": 1770,
  "lecture": "La première carte générale du royaume. Les villages sont des pictogrammes, le relief des hachures : repérez les villages, encore bien séparés, les bois de la côte et le Justemont. Échelle d'origine : 1/86 400 — inutile de trop zoomer."},
 {"cle": "etatmajor", "titre": "Carte de l'état-major", "date": "levée entre 1820 et 1866", "annee": 1840,
  "lecture": "La France d'avant le chemin de fer et les usines. Les maisons sont en rouge : de petits villages au milieu des champs. Ni cité, ni route moderne ; Thionville est encore une place forte derrière ses remparts."},
 {"cle": "carte1950", "titre": "Carte IGN de 1950", "date": "vers 1950", "annee": 1950,
  "lecture": "À la veille du grand chantier : les usines occupent les vallées de la Fensch et de la Moselle, la route nationale traverse le ban, et entre Rémelange et le vieux Fameck s'étendent encore des vergers."},
 {"cle": "photo1950", "titre": "Photos aériennes 1950-1965", "date": "prises de vue de 1950 à 1965", "annee": 1958,
  "lecture": "Vue du ciel avant la ZUP : les parcelles en lanières, les cerisiers alignés, les premières cités. Zoomez sur Rémelange — le hameau est encore entouré de champs."},
 {"cle": "photo1965", "titre": "Photos aériennes 1965-1980", "date": "prises de vue de 1965 à 1980", "annee": 1972,
  "lecture": "La ville nouvelle est sortie de terre : barres, tours, écoles, lycée. La population a quadruplé en vingt ans. Faites glisser la transparence pour comparer avec aujourd'hui."},
 {"cle": "photo2000", "titre": "Photos aériennes 2000-2005", "date": "prises de vue de 2000 à 2005", "annee": 2002,
  "lecture": "Après la crise et les démolitions de 1984 : le parc municipal vient d'être aménagé, l'A30 file au nord, le Domaine de la Forêt n'existe pas encore."},
 {"cle": "photo", "titre": "Photos aériennes actuelles", "date": "dernières prises de vue de l'IGN", "annee": 2024,
  "lecture": "Le Fameck d'aujourd'hui : Domaine de la Forêt vers Edange, zone Sainte-Agathe le long de l'autoroute, forêt communale sur la côte."},
 {"cle": "lidar", "titre": "Relief du sol (LiDAR HD)", "date": "relevé laser aérien de l'IGN", "annee": 2025,
  "lecture": "Le sol sans les arbres ni les maisons. Dans la forêt, au-dessus de Morlange, la levée de terre de l'éperon barré apparaît comme un trait net en travers du promontoire ; on devine aussi d'anciens chemins creux, des carrières et les talus des cultures disparues."},
]

SOURCES = [
 ["Ville de Fameck — histoire, quartiers, patrimoine", "https://www.villedefameck.fr/Histoire.j.htm"],
 ["Livret municipal « Fameck à travers le temps » (2018)", "http://cities.reseaudesvilles.fr/cities/99/documents/r7ncawxbnkcw.pdf"],
 ["Panneaux de la forêt communale : éperon barré, Château Renard", "http://cities.reseaudesvilles.fr/cities/99/documents/ez4loen70y7cxal.pdf"],
 ["Dictionnaire topographique de la Moselle (Bouteiller, 1868) — DicoTopo", "https://dicotopo.cths.fr/places/P01369073"],
 ["Population : EHESS (Cassini) et INSEE", "http://cassini.ehess.fr/fr/html/ficheb601.html?select_resultat=13461"],
 ["INSEE — populations de référence, commune de Fameck", "https://www.insee.fr/fr/statistiques/2011101?geo=COM-57206"],
 ["Base Mérimée — église de Morlange (PA00106759)", "https://www.pop.culture.gouv.fr/notice/merimee/PA00106759"],
 ["Bilans scientifiques de la DRAC Lorraine (fouilles 2002-2008)", "https://www.culture.gouv.fr/Regions/Drac-Grand-Est"],
 ["Bulletin de la Société préhistorique française, 2024 — Paléolithique de Fameck", "https://prehistoire.org/offres/doc_inline_src/515/BSPF_2024_4_2e_partie_DR_Pracht-Mendel.pdf"],
 ["Wikipédia — Fameck", "https://fr.wikipedia.org/wiki/Fameck"],
 ["Wikipédia — Festival du film arabe de Fameck", "https://fr.wikipedia.org/wiki/Festival_du_film_arabe_de_Fameck"],
 ["Cartes anciennes et photographies aériennes : IGN, Géoplateforme (Licence Ouverte)", "https://remonterletemps.ign.fr/"],
]

INCERTITUDES = [
 "L'éperon barré n'a jamais été fouillé : aucune datation archéologique n'est publiée. Le panneau municipal ne donne que la chronologie générale de ce type de site.",
 "Rémelange : rattaché à Fameck dès 1790-1794 selon certaines sources, annexe de Morlange jusqu'au décret de 1810 selon Bouteiller et la mairie (version retenue ici).",
 "Chapelle de Morlange : XIe siècle pour la base Mérimée, 1186-1188 pour la mairie ; le lieu est cité dès 959.",
 "Château de Rémelange : XVIe-XVIIe siècle selon les sources, sans notice officielle ; Templiers et souterrain relèvent de la légende.",
 "ZUP : création en 1959 d'après la mairie ; seul l'objectif de 5 000 logements est connu, pas le nombre construit.",
 "Avant 1810, les chiffres de population ne couvrent que Fameck et Edange (Budange : 296 habitants en 1806 ; Morlange-lès-Rémelange : 368).",
]

BALADES = [
 {"id": "eperon", "nom": "L'éperon barré et le Château Renard", "genre": "pied", "longueur": "3,5 km", "boucle": True,
  "resume": "Depuis le Domaine de la Forêt, montée dans la forêt communale jusqu'au promontoire barré d'une levée de terre, puis au « Château Renard » de la légende du comte de Morlange. Dénivelé d'une centaine de mètres, chemins forestiers.",
  "source": "Itinéraire inspiré du « Circuit du Renard » décrit par des randonneurs.",
  "etapes": [
   {"nom": "Rue Guy-de-Maupassant (départ)", "lon": 6.097611, "lat": 49.299775, "note": "Entrée de la forêt au bout du Domaine de la Forêt."},
   {"nom": "Éperon barré", "lon": 6.08893, "lat": 49.29735, "note": "Panneau au bout de la levée de terre ; le promontoire s'avance vers le nord.", "site": "fk-eperon-barre"},
   {"nom": "Château Renard", "lon": 6.08553, "lat": 49.29562, "note": "Quelques vieilles pierres et une légende.", "site": "fk-chateau-renard"}]},
 {"id": "sommet", "nom": "Le toit de Fameck : éperon, Château Renard, point culminant", "genre": "pied", "longueur": "5,7 km", "boucle": True,
  "resume": "La grande boucle de la forêt communale : l'éperon barré, le Château Renard, puis le plateau jusqu'à la borne du point culminant (362 m), retour par Edange et son calvaire.",
  "etapes": [
   {"nom": "Rue Guy-de-Maupassant (départ)", "lon": 6.097611, "lat": 49.299775},
   {"nom": "Éperon barré", "lon": 6.08893, "lat": 49.29735, "site": "fk-eperon-barre"},
   {"nom": "Château Renard", "lon": 6.08553, "lat": 49.29562, "site": "fk-chateau-renard"},
   {"nom": "Point culminant (362 m)", "lon": 6.08650, "lat": 49.29074, "note": "Borne scellée sur le plateau.", "site": "fk-point-culminant"},
   {"nom": "Square du Tilleul, Edange", "lon": 6.10475, "lat": 49.29209, "note": "Calvaire du XVIIIe siècle.", "site": "fk-tilleul-edange"}]},
 {"id": "chapelles", "nom": "Chapelles, croix et hameaux de Fameck", "genre": "pied", "longueur": "11,6 km", "boucle": True,
  "resume": "Le tour des cinq villages d'origine : l'église-grange du vieux Fameck, le calvaire d'Edange, le lavoir et la chapelle Sainte-Anne de Budange, puis Rémelange (chapelle, château, croix de 1622) et Morlange, sa chapelle romane classée et son lavoir.",
  "etapes": [
   {"nom": "Église Saint-Martin, vieux Fameck (départ)", "lon": 6.11136, "lat": 49.29802, "note": "1775, chœur du XVe siècle.", "site": "w111306928"},
   {"nom": "Square du Tilleul, Edange", "lon": 6.10475, "lat": 49.29209, "note": "Calvaire du XVIIIe siècle.", "site": "fk-tilleul-edange"},
   {"nom": "Lavoir de Budange", "lon": 6.11571, "lat": 49.28626, "site": "fk-lavoir-budange"},
   {"nom": "Chapelle Sainte-Anne", "lon": 6.12336, "lat": 49.28760, "note": "Consacrée en 1707.", "site": "w111303230"},
   {"nom": "Parc municipal", "lon": 6.10425, "lat": 49.30364, "note": "Hôtel de ville de 1973.", "site": "fk-parc-municipal"},
   {"nom": "Chapelle de Rémelange", "lon": 6.10909, "lat": 49.30693, "site": "w111308641"},
   {"nom": "Château de Rémelange", "lon": 6.105051, "lat": 49.30847, "note": "Propriété privée : se regarde de la rue.", "site": "fk-chateau-remelange"},
   {"nom": "Chapelle Saint-Nicolas de Morlange", "lon": 6.08533, "lat": 49.30693, "note": "Classée monument historique.", "site": "w111306380"},
   {"nom": "Lavoir de Morlange", "lon": 6.08731, "lat": 49.30606, "site": "fk-lavoir-morlange"}]},
 {"id": "morlange", "nom": "Morlange : la chapelle romane et le lavoir", "genre": "pied", "longueur": "1,1 km", "boucle": True,
  "resume": "Courte promenade dans le village-rue de Morlange : le parc et son théâtre de plein air, le lavoir, la chapelle Saint-Nicolas sauvée par Mérimée, le bildstock devant son enclos.",
  "etapes": [
   {"nom": "Parc de Morlange (départ)", "lon": 6.09072, "lat": 49.30689},
   {"nom": "Lavoir de Morlange", "lon": 6.08731, "lat": 49.30606, "site": "fk-lavoir-morlange"},
   {"nom": "Chapelle Saint-Nicolas", "lon": 6.08533, "lat": 49.30693, "site": "w111306380"}]},
 {"id": "velo-hameaux", "nom": "Le tour des hameaux à vélo", "genre": "velo", "longueur": "11,2 km", "boucle": True,
  "resume": "Budange, Edange, le vieux Fameck, Rémelange et Morlange par les rues calmes et les pistes : toute l'histoire de la commune en une heure de selle, avec une vraie côte vers Morlange.",
  "etapes": [
   {"nom": "Hôtel de ville (départ)", "lon": 6.102543, "lat": 49.304502},
   {"nom": "Église Saint-Martin, vieux Fameck", "lon": 6.11136, "lat": 49.29802, "site": "w111306928"},
   {"nom": "Chapelle Sainte-Anne de Budange", "lon": 6.12336, "lat": 49.28760, "site": "w111303230"},
   {"nom": "Square du Tilleul, Edange", "lon": 6.10475, "lat": 49.29209, "site": "fk-tilleul-edange"},
   {"nom": "Chapelle Saint-Nicolas de Morlange", "lon": 6.08533, "lat": 49.30693, "site": "w111306380"},
   {"nom": "Château de Rémelange", "lon": 6.105051, "lat": 49.30847, "site": "fk-chateau-remelange"}]},
 {"id": "velo-u4", "nom": "De Fameck au haut-fourneau U4 et à la Moselle", "genre": "velo", "longueur": "11,7 km aller-retour", "boucle": True,
  "resume": "Par la Feltière jusqu'à Uckange : le haut-fourneau U4, dernier témoin de l'usine fondée en 1890 et éteinte en 1991, puis la gare et la véloroute de la Moselle (La Voie Bleue).",
  "etapes": [
   {"nom": "Hôtel de ville (départ)", "lon": 6.102543, "lat": 49.304502},
   {"nom": "Parc du haut-fourneau U4", "lon": 6.1569, "lat": 49.3063, "note": "Monument historique ; jardin des Traces."},
   {"nom": "Gare d'Uckange", "lon": 6.15631, "lat": 49.30335, "note": "TER Metz – Thionville – Luxembourg."}]},
]


def main():
    os.makedirs(os.path.join(RACINE, "data"), exist_ok=True)
    histoire = {
        "titre": "Fameck, des cinq villages à la ville nouvelle",
        "intro": "Douze siècles pour cinq villages de vignerons et de laboureurs ; vingt ans pour une ville. L'histoire de Fameck se lit sur les cartes : faites défiler les époques.",
        "periodes": PERIODES, "reperes": REPERES, "population": POPULATION, "hameaux": HAMEAUX, "quartiers": QUARTIERS, "cartes": CARTES,
        "identite": {
            "blason": "D'azur à l'église romane en tau renversé, terrassée d'argent, accostée en chef de deux croisettes recroisetées au pied fiché d'or (1960). L'église est la chapelle de Morlange ; les croisettes rappellent le Barrois.",
            "gentile": "Fameckois, Fameckoises", "superficie": "12,45 km²", "altitude": "de 167 à 363 m", "code_postal": "57290",
            "cours_d_eau": "Le Kribsbach (ou Krebsbach, « ruisseau aux écrevisses »), affluent de la Fensch, en grande partie souterrain, et le ruisseau du Moulin de Brouck. La Fensch elle-même ne traverse pas Fameck.",
            "intercommunalite": "Thionville Fensch Agglomération (depuis le 1er janvier 2026)",
            "jumelages": "Raiano (Abruzzes, 2010) et Schlüchtern (Hesse, 2012)",
            "sobriquets": "« les noillons », « les talons wéraux »"},
        "personnalites": [
            ["Charles Plassiart", "premier maire de la commune réunie, en 1810"],
            ["Albert Bosment", "directeur général des mines et usines de Wendel de 1883 à 1933 ; la première cité porte son nom"],
            ["Léon Schlesser", "maire de 1931 à 1954 (avec les interruptions de la guerre)"],
            ["Henri-Jean Calsat", "architecte-urbaniste de la ZUP de Rémelange (1957-1969)"],
            ["Roger Claude", "maire de 1969 à 1989"],
            ["Mario Giubilei (1941-2016)", "prêtre-ouvrier, cofondateur du Festival du film arabe"],
            ["René Kaës", "psychanalyste, né à Fameck en 1936"],
            ["Grégoire Gawra", "peintre des fresques de Budange et de Rémelange"],
            ["Michel Liebgott", "maire depuis 1989, député de 1997 à 2017"]],
        "incertitudes": INCERTITUDES, "sources": SOURCES,
    }
    with open(os.path.join(RACINE, "data", "histoire.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(histoire, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(RACINE, "data", "balades.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"balades": BALADES}, f, ensure_ascii=False, separators=(",", ":"))
    print("data/histoire.json : %d périodes, %d repères, %d cartes — %.0f Ko" % (len(PERIODES), len(REPERES), len(CARTES), os.path.getsize(os.path.join(RACINE, "data", "histoire.json")) / 1e3))
    print("data/balades.json : %d balades" % len(BALADES))


if __name__ == "__main__":
    main()
