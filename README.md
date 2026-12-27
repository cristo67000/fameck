# Fameck — la ville et ses environs, même sans réseau

Application cartographique de **Fameck (Moselle)** construite sur le socle de l'application
Soest : carte détaillée, déplacements à pied, à vélo, en voiture et en bus, patrimoine,
histoire de la ville en texte et en cartes, traces GPX. **Tout tourne sans internet** ; le
réseau, quand il est là, n'ajoute que des informations du moment.

**En ligne : <https://cristo67000.github.io/fameck/>** — à ouvrir dans Chrome (Android) ou
Safari (iPhone), puis « Ajouter à l'écran d'accueil » ; le bouton du réseau, en haut, ouvre
« Cartes hors ligne » pour télécharger les paquets et s'en servir sans réseau.

## Lancer l'application sur l'ordinateur

Double-cliquer sur **`Lancer Fameck.bat`** : un petit serveur local démarre et le navigateur
s'ouvre sur <http://localhost:8163/>. Laisser la fenêtre noire ouverte pendant l'utilisation.

À la main : `python build/serveur.py 8163 --ouvrir` (Python 3 suffit, aucun module à
installer). Pour consulter l'application depuis un téléphone du même Wi-Fi :
`python build/serveur.py 8163 --reseau`, puis ouvrir l'adresse affichée.

## Ce qu'elle contient

**Cartes** — trois échelles emboîtées, toutes sur le disque (217 Mo) :

| Zone | Définition |
|---|---|
| Commune de Fameck | Plan IGN net jusqu'au zoom 17, photos aériennes et cartes anciennes |
| Secteur Hayange – Thionville – Guénange – Amnéville – Rombas (19 × 22 km) | Plan IGN au 1:10 000, fond OpenStreetMap au zoom 15, adresses, bâtiments 3D, itinéraires |
| Département de la Moselle | Plan IGN au 1:50 000, fond OpenStreetMap au zoom 12, contour du département |

Trois fonds au choix (bouton en haut à droite, ou menu Plus) : **Plan IGN**, **OpenStreetMap**,
**photo aérienne**. Bouton de cadrage : Fameck → secteur → Moselle.

**Modes de déplacement** — quatre pastilles en haut de la carte ; chacune allume ou éteint ce
qui sert à ce mode (l'affichage est donc facultatif, plusieurs modes peuvent se cumuler) :

- 🚶 **à pied** : chemins, escaliers, bancs, points d'eau, abris, pique-nique ; les sentiers
  balisés sont une option (menu Plus, ou volet Circuits), sinon un circuit ne s'affiche que
  lorsqu'on le choisit ;
- 🚲 **à vélo** : pistes, bandes, voies vertes, itinéraires balisés, arceaux, réparation ;
- 🚗 **en voiture** : parkings, stations-service, bornes de recharge, covoiturage, sens uniques ;
- 🚌 **en bus** : arrêts et lignes TeMo'b et Fluo 57, prochains départs au toucher d'un arrêt.

**Itinéraires sans réseau** dans tout le secteur : à pied (court ou agréable, sans escaliers…),
à vélo (tranquille ou direct), en voiture (le plus rapide, sens uniques et giratoires), en bus
(horaires officiels, jusqu'à deux correspondances, marche comprise). Profil d'altitude,
dénivelé, guidage pas à pas avec recalcul.

**Traces GPX précises** : export de tout itinéraire, circuit ou balade (un point par sommet du
chemin, coordonnées au millionième de degré, altitude de chaque point, étapes en points de
passage) ; import d'un fichier GPX ; enregistrement de sa propre trace.

**Patrimoine** (962 lieux, dont 185 croix et calvaires) : chapelle Saint-Nicolas de Morlange
(classée), église Saint-Martin, chapelles Sainte-Anne, de Rémelange et de la cité Bosment,
château de Rémelange, **éperon barré** de la forêt communale (avec sa levée de terre relevée
sur le relief LiDAR), Château Renard, lavoirs, croix de 1622… Chaque fiche du patrimoine de
Fameck cite ses sources.

**Circuits** : six balades composées pour l'application (éperon barré, tour des chapelles et
des hameaux, Morlange, boucles à vélo), 45 sentiers et 24 itinéraires cyclables balisés.

**Histoire** (bouton du bas) : récit en dix périodes, 40 dates, les cinq villages d'origine,
courbe de la population de 1793 à 2025, et **huit cartes d'époque** superposables à la carte
d'aujourd'hui avec curseur de transparence : Cassini (XVIIIe s.), état-major (1820-1866), carte
de 1950, photos aériennes 1950-1965, 1965-1980, 2000-2005 et actuelles, relief LiDAR. Le
bouton « Carte actuelle » posé sur la carte (ou la touche Échap) ramène à aujourd'hui.

## Ce qu'internet ajoute (facultatif)

Menu **Plus › En ligne** : météo à Fameck, temps réel des bus TeMo'b, **mise à jour des
horaires** (sur l'ordinateur : retélécharge les horaires officiels et refabrique les fichiers ;
la version en ligne les reçoit à chaque publication), recherche dans
Wikipédia, recherche web, liens officiels (mairie, TeMo'b, Fluo, TER…). Quand il y a du
réseau, le Plan IGN, les photos et les cartes anciennes se complètent aussi d'eux-mêmes hors
des zones embarquées (réglage « Compléter les cartes par le réseau »).

Rien d'autre ne sort de la machine : ni compte, ni mesure d'audience, ni position.

## Mettre à jour les données

```
python build/bus.py --telecharger   # horaires de bus (ou bouton « Mettre à jour les horaires »)
```

Reconstruction complète (Python 3.11 avec `shapely`, `numpy`, `Pillow`, `osmium` ; extrait
Geofabrik `lorraine-latest.osm.pbf` dans `build/cache/pbf/` ; `build/pmtiles.exe`). Les scripts
qui écrivent `data/version.json` se lancent l'un après l'autre :

```
python build/emprise.py          # commune, secteur, Moselle
python build/tuiles.py           # fonds vectoriels Protomaps
python build/topo.py             # Plan IGN
python build/relief.py           # altitudes
python build/adresses.py         # Base Adresse Nationale
python build/volumes.py          # bâtiments 3D
python build/histoire_cartes.py  # cartes anciennes, photos, LiDAR
python build/reseau.py           # graphe d'itinéraires, points utiles, circuits balisés
python build/transports.py       # gares et voies ferrées
python build/bus.py              # bus : arrêts, lignes, horaires
python build/patrimoine.py       # fiches rédigées du patrimoine de Fameck
python build/sites.py            # patrimoine et lieux publics (fusionne build/patrimoine.json)
python build/histoire.py         # récit historique et balades
python build/icones.py && python build/manifeste.py
```

Vérifications : `node build/test_routage.mjs` (19 contrôles sur le vrai réseau),
`node build/test_bus.mjs` (12 contrôles sur les vrais horaires), `node build/test_contrastes.mjs`.

## Limites à connaître

- Les itinéraires ignorent les interdictions de tourner et l'état du trafic ; les durées en
  voiture sont indicatives.
- Les horaires de bus embarqués valent du 23 décembre 2026 au 29 août 2027 ; au-delà, les
  mettre à jour. Le temps réel ne couvre que TeMo'b.
- L'éperon barré de Fameck n'a jamais été fouillé : sa datation n'est pas connue, et le tracé
  de sa levée est une lecture du relief LiDAR, pas un relevé archéologique.
- Les positions du château de Rémelange et de la croix de 1622 sont approximatives (indiqué
  dans leurs fiches). Les croix de l'IGN n'ont ni nom ni date.
- Hors du secteur détaillé et sans réseau, la carte n'est nette que jusqu'au zoom 13.

## Sources et licences

- Plan IGN, photographies aériennes, cartes anciennes, LiDAR HD, BD TOPO, limites :
  © IGN, Géoplateforme, Licence Ouverte Etalab 2.0. Carte de Cassini : BnF et IGN.
- Fond vectoriel, réseau de voies, sentiers, lieux : © les contributeurs OpenStreetMap (ODbL) ;
  tuiles Protomaps, extrait Geofabrik.
- Adresses : Base Adresse Nationale (Licence Ouverte).
- Bus : horaires TeMo'b et Fluo Grand Est 57, transport.data.gouv.fr.
- Histoire et patrimoine : Ville de Fameck, paroisse, base Mérimée, Dictionnaire topographique
  de la Moselle (Bouteiller, 1868), bilans de la DRAC, EHESS, INSEE, Wikipédia (CC BY-SA) ;
  photos Wikimedia Commons créditées dans chaque fiche.
- Relief : Terrain Tiles (EU-DEM, Copernicus). Météo : Open-Meteo.
- MapLibre GL JS, PMTiles, Protomaps Basemaps (BSD) ; police Noto Sans (OFL).
