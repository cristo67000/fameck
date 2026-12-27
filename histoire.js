"use strict";
/* Histoire de Fameck et de son développement, en texte et en cartes.
 *
 * - Récit en dix périodes, repères datés, hameaux, population (data/histoire.json,
 *   rédigé d'après les sources citées — build/histoire.py).
 * - Cartes d'époque posées sur la carte : Cassini (XVIIIe s.), état-major
 *   (1820-1866), carte de 1950, photographies aériennes 1950-1965, 1965-1980,
 *   2000-2005 et actuelles, relief LiDAR. Une frise permet de passer de l'une à
 *   l'autre, un curseur de transparence de comparer avec la carte d'aujourd'hui.
 *   Revenir à la carte actuelle se fait d'un geste, où qu'on soit : bouton
 *   « Carte actuelle » du bandeau posé sur la carte, bouton en tête du volet,
 *   premier bouton de la frise, touche Échap, ou simple changement de fond.
 *   Chaque document est un paquet hors ligne (build/histoire_cartes.py) ; hors du
 *   secteur de Fameck, les tuiles viennent de l'IGN quand il y a du réseau.
 * - Étapes du développement : repères colorés par époque (villages d'origine,
 *   cités ouvrières, ville nouvelle, quartiers récents).
 * - Courbe de la population de 1793 à aujourd'hui. */
var Histoire = (function () {
  var carte = Carte.instance();
  var el = Panneau.element;
  var CLE = "fameck.histoire";
  var EPOQUES = {
    origines: ["Villages d'origine (IXe – XIIe s.)", "#7c2d12"],
    cites: ["Cités ouvrières (1930 – 1955)", "#b45309"],
    zup: ["Ville nouvelle (1959 – 1975)", "#be123c"],
    recent: ["Équipements (1976 – 2000)", "#6d28d9"],
    xxie: ["Quartiers du XXIe siècle", "#0f766e"]
  };
  var donnees = null, chargement = null;
  var etat = (function () {
    var defaut = { carte: null, opacite: 1, quartiers: false, onglet: "recit" };
    try { var e = Object.assign(defaut, JSON.parse(localStorage.getItem(CLE) || "{}")); e.carte = null; return e; } catch (x) { return defaut; }
  })();
  function sauver() { try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch (e) { /* mode privé */ } }

  function charger() {
    if (donnees) return Promise.resolve(donnees);
    if (chargement) return chargement;
    chargement = fetch("data/histoire.json").then(function (r) {
      if (!r.ok) throw new Error("histoire.json : HTTP " + r.status);
      return r.json();
    }).then(function (d) { donnees = d; return d; }).catch(function (e) { chargement = null; throw e; });
    return chargement;
  }
  function carteDe(cle) { return donnees ? donnees.cartes.filter(function (c) { return c.cle === cle; })[0] : null; }

  // ---------- couches ----------
  function geojsonQuartiers() {
    if (!donnees || !etat.quartiers) return { type: "FeatureCollection", features: [] };
    return { type: "FeatureCollection", features: donnees.quartiers.map(function (q) {
      return { type: "Feature", properties: { nom: q.nom, quand: q.quand, couleur: (EPOQUES[q.epoque] || EPOQUES.recent)[1], texte: q.nom + "\n" + q.quand },
               geometry: { type: "Point", coordinates: [q.lon, q.lat] } };
    }) };
  }

  /* La carte d'époque se glisse au-dessus du fond (Plan IGN compris), sous les
     transports, les lieux et la position. Rejoué après chaque changement de style. */
  var dernierFond = Carte.reglage("fond");
  function poserCouches(m) {
    var avant = m.getLayer("emprise-contour") ? "emprise-contour" : (m.getLayer("reperes-modules") ? "reperes-modules" : undefined);
    /* Choisir un fond (Plan IGN, OpenStreetMap, photo) pendant qu'une carte d'époque
       est affichée, c'est demander la carte d'aujourd'hui : on quitte l'époque. */
    var fond = Carte.reglage("fond");
    if (fond !== dernierFond) {
      dernierFond = fond;
      if (etat.carte) { etat.carte = null; majBandeau(); majAvis(); Panneau.message("Carte actuelle"); }
    }
    if (etat.carte && Carte.rasters[etat.carte]) {
      var id = "histoire-" + etat.carte;
      if (!m.getSource(id)) {
        m.addSource(id, { type: "raster", tiles: ["fameck://" + etat.carte + "/{z}/{x}/{y}"], tileSize: 512, minzoom: 6, maxzoom: Carte.rasters[etat.carte].zmax,
                          attribution: (carteDe(etat.carte) ? carteDe(etat.carte).titre : "Carte ancienne") + " © <a href=\"https://www.ign.fr\">IGN</a>" });
      }
      if (!m.getLayer("histoire-carte")) {
        m.addLayer({ id: "histoire-carte", type: "raster", source: id, paint: { "raster-opacity": etat.opacite, "raster-fade-duration": 200 } }, avant);
      }
    }
    if (!m.getSource("histoire-quartiers")) {
      m.addSource("histoire-quartiers", { type: "geojson", data: geojsonQuartiers() });
      m.addLayer({ id: "histoire-quartiers-points", type: "circle", source: "histoire-quartiers",
                   paint: { "circle-radius": 9, "circle-color": ["get", "couleur"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
      m.addLayer({ id: "histoire-quartiers-noms", type: "symbol", source: "histoire-quartiers",
                   layout: { "text-field": ["get", "texte"], "text-font": ["Noto Sans Medium"], "text-size": 12.5, "text-offset": [0, 1.1], "text-anchor": "top",
                             "text-max-width": 9, "text-allow-overlap": false, "text-optional": true },
                   paint: { "text-color": ["get", "couleur"], "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    }
  }
  Carte.surStyle(poserCouches);

  function retirerCarte() {
    if (carte.getLayer("histoire-carte")) carte.removeLayer("histoire-carte");
    Object.keys(Carte.rasters).forEach(function (cle) { if (carte.getSource("histoire-" + cle)) carte.removeSource("histoire-" + cle); });
  }

  /* Affiche le document `cle` (null : revenir à la carte d'aujourd'hui). */
  function montrer(cle) {
    retirerCarte();
    etat.carte = cle && Carte.rasters[cle] ? cle : null;
    poserCouches(carte);
    majBandeau();
    majAvis();
    if (etat.carte) annoncerCouverture(etat.carte);
  }
  /* Retour à la carte d'aujourd'hui : même endroit, même zoom, pour comparer. */
  function revenir() {
    if (!etat.carte) return;
    montrer(null);
    Panneau.message("Carte actuelle");
    if (Panneau.estOuvert("histoire") && etat.onglet === "cartes") ouvrirPanneau("cartes");
  }
  function definirOpacite(v) {
    etat.opacite = v;
    sauver();
    if (carte.getLayer("histoire-carte")) carte.setPaintProperty("histoire-carte", "raster-opacity", v);
  }
  function montrerQuartiers(v) {
    etat.quartiers = !!v;
    sauver();
    var s = carte.getSource("histoire-quartiers");
    if (s) s.setData(geojsonQuartiers());
  }

  /* Un mot quand la vue sort de ce que le paquet couvre et qu'il n'y a pas de réseau. */
  var dejaAnnonce = {};
  function annoncerCouverture(cle) {
    Stockage.version().then(function (v) {
      var p = v.paquets[cle];
      if (!p || !p.bornes || dejaAnnonce[cle]) return;
      var c = carte.getCenter(), b = p.bornes;
      if ((c.lng < b[0] || c.lng > b[2] || c.lat < b[1] || c.lat > b[3]) && navigator.onLine === false) {
        dejaAnnonce[cle] = true;
        Panneau.message("Sans réseau, ce document ne couvre que le secteur de Fameck : bouton « Voir Fameck ».", 6000);
      }
    }).catch(function () {});
  }

  // ---------- bandeau sur la carte : document affiché, transparence, retour à aujourd'hui ----------
  var bandeau = document.createElement("div");
  bandeau.id = "bandeau-histoire";
  bandeau.hidden = true;
  bandeau.setAttribute("role", "group");
  bandeau.setAttribute("aria-label", "Carte d'époque affichée");
  var bTitre = document.createElement("button");
  bTitre.type = "button";
  bTitre.className = "titre";
  bTitre.addEventListener("click", function () { ouvrirPanneau("cartes"); });
  var bPrec = document.createElement("button"), bSuiv = document.createElement("button"), bFermer = document.createElement("button");
  [[bPrec, "‹", "Document plus ancien", -1], [bSuiv, "›", "Document plus récent", 1]].forEach(function (x) {
    x[0].type = "button"; x[0].textContent = x[1]; x[0].title = x[2]; x[0].setAttribute("aria-label", x[2]);
    x[0].addEventListener("click", function () { voisine(x[3]); });
  });
  /* Le retour est un bouton qui dit ce qu'il fait : une croix laissait croire
     qu'on ne refermait que le bandeau. */
  bFermer.type = "button"; bFermer.className = "retour"; bFermer.title = "Revenir à la carte actuelle (touche Échap)";
  bFermer.appendChild(document.createTextNode("↩ Carte actuelle"));
  bFermer.addEventListener("click", revenir);
  var curseur = document.createElement("input");
  curseur.type = "range"; curseur.min = "0"; curseur.max = "100"; curseur.step = "5";
  curseur.setAttribute("aria-label", "Transparence de la carte d'époque");
  curseur.addEventListener("input", function () { definirOpacite(+curseur.value / 100); });
  var rangEpoque = document.createElement("div"), rangRetour = document.createElement("div");
  rangEpoque.className = "rang epoque";
  rangRetour.className = "rang";
  [bPrec, bTitre, bSuiv].forEach(function (x) { rangEpoque.appendChild(x); });
  [curseur, bFermer].forEach(function (x) { rangRetour.appendChild(x); });
  bandeau.appendChild(rangEpoque);
  bandeau.appendChild(rangRetour);
  document.body.appendChild(bandeau);
  /* Échap ramène à la carte actuelle quand aucun volet n'est ouvert (sinon Échap ferme le volet). */
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape" || !etat.carte || Panneau.estOuvert() || document.body.classList.contains("recherche-ouverte")) return;
    revenir();
  });

  /* Avis en tête du volet Histoire, quel que soit l'onglet : quelle carte d'époque
     est affichée, et le bouton pour revenir à la carte actuelle. */
  var avis = null;
  function majAvis() {
    if (!avis || !document.contains(avis)) return;
    var c = etat.carte && carteDe(etat.carte);
    avis.textContent = "";
    avis.hidden = !c;
    if (!c) return;
    avis.appendChild(el("span", "", "Sur la carte : " + c.titre + " (" + c.date + ")"));
    avis.appendChild(Panneau.bouton("↩ Revenir à la carte actuelle", revenir, "primaire"));
  }
  function majBandeau() {
    var c = etat.carte && carteDe(etat.carte);
    bandeau.hidden = !c;
    document.body.classList.toggle("histoire-active", !!c);
    if (!c) return;
    bTitre.textContent = c.titre + " · " + c.date;
    curseur.value = String(Math.round(etat.opacite * 100));
    if (donnees) {
      var rang = donnees.cartes.map(function (x) { return x.cle; }).indexOf(etat.carte);
      bPrec.disabled = rang === 0;
      bSuiv.disabled = rang === donnees.cartes.length - 1;
    }
  }
  function voisine(sens) {
    if (!donnees) return;
    var cles = donnees.cartes.map(function (c) { return c.cle; }), i = cles.indexOf(etat.carte);
    var j = Math.max(0, Math.min(cles.length - 1, i + sens));
    if (j !== i) { montrer(cles[j]); if (Panneau.estOuvert("histoire") && etat.onglet === "cartes") ouvrirPanneau("cartes"); }
    bPrec.disabled = j === 0;
    bSuiv.disabled = j === cles.length - 1;
  }

  // ---------- population ----------
  function graphique(pop) {
    var L = 340, H = 190, mg = { g: 38, d: 8, h: 14, b: 22 }, ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + L + " " + H);
    svg.setAttribute("class", "graphique-population");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Population de Fameck de " + pop[0][0] + " à " + pop[pop.length - 1][0] + " : maximum de 17 755 habitants en 1975");
    var a0 = 1790, a1 = 2030, max = 18000;
    function x(a) { return mg.g + (a - a0) / (a1 - a0) * (L - mg.g - mg.d); }
    function y(p) { return H - mg.b - p / max * (H - mg.h - mg.b); }
    function noeud(nom, attrs, texte) {
      var n = document.createElementNS(ns, nom);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (texte !== undefined) n.textContent = texte;
      svg.appendChild(n);
      return n;
    }
    // périodes d'annexion, en fond
    [[1871, 1918], [1940, 1944]].forEach(function (p) { noeud("rect", { x: x(p[0]), y: mg.h, width: x(p[1]) - x(p[0]), height: H - mg.h - mg.b, "class": "gp-annexion" }); });
    [0, 5000, 10000, 15000].forEach(function (p) {
      noeud("line", { x1: mg.g, x2: L - mg.d, y1: y(p), y2: y(p), "class": "gp-grille" });
      noeud("text", { x: mg.g - 4, y: y(p) + 3.5, "text-anchor": "end", "class": "gp-texte" }, p ? String(p / 1000) + " 000" : "0");
    });
    [1800, 1850, 1900, 1950, 2000].forEach(function (a) { noeud("text", { x: x(a), y: H - 6, "text-anchor": "middle", "class": "gp-texte" }, String(a)); });
    var chemin = "", aire = "M" + x(pop[0][0]).toFixed(1) + " " + y(0).toFixed(1);
    pop.forEach(function (p, i) { chemin += (i ? " L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); aire += " L" + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); });
    aire += " L" + x(pop[pop.length - 1][0]).toFixed(1) + " " + y(0).toFixed(1) + " Z";
    noeud("path", { d: aire, "class": "gp-aire" });
    noeud("path", { d: chemin, "class": "gp-ligne" });
    [[1810, "1810 : trois communes réunies", "start"], [1959, "1959 : ZUP", "end"], [1975, "1975 : 17 755", "middle"]].forEach(function (r) {
      var p = pop.filter(function (q) { return q[0] >= r[0]; })[0];
      var haut = r[0] === 1975 ? y(p[1]) - 6 : r[0] === 1959 ? mg.h + 22 : mg.h + 8;      // étiquettes décalées : elles ne se chevauchent pas
      noeud("line", { x1: x(r[0]), x2: x(r[0]), y1: y(p[1]) - 3, y2: r[0] === 1975 ? y(p[1]) - 3 : haut, "class": "gp-repere" });
      noeud("text", { x: x(r[0]) + (r[2] === "start" ? 3 : r[2] === "end" ? -3 : 0), y: haut, "text-anchor": r[2], "class": "gp-etiquette" }, r[1]);
    });
    return svg;
  }

  // ---------- volet ----------
  function lienLieu(l) {
    return Panneau.bouton("📍 " + l.nom, function () {
      if (l.site && window.Sites) Sites.ouvrirParId(l.site);
      else if (l.lon) { Carte.allerA(l.lon, l.lat, 15.5); Carte.marquer(l.lon, l.lat); }
    }, "lien");
  }

  function ouvrirPanneau(onglet) {
    charger().then(function (d) {
      if (onglet) { etat.onglet = onglet; sauver(); }
      var corps = Panneau.ouvrir("Histoire de Fameck", d.titre, "histoire");
      var contenu = el("div", "histoire");
      avis = el("div", "avis-epoque");
      avis.setAttribute("role", "status");
      corps.appendChild(avis);
      majAvis();
      corps.appendChild(Panneau.choix([["recit", "Récit"], ["cartes", "Cartes"], ["reperes", "Dates"], ["population", "Population"], ["hameaux", "Hameaux"]], etat.onglet,
        function (v) { etat.onglet = v; sauver(); remplir(v); }));
      corps.appendChild(contenu);

      function remplir(quoi) {
        contenu.textContent = "";
        if (quoi === "recit") {
          contenu.appendChild(el("p", "chapeau", d.intro));
          d.periodes.forEach(function (p) {
            var bloc = document.createElement("details");
            bloc.className = "periode";
            var titre = document.createElement("summary");
            titre.appendChild(el("span", "periode-titre", p.titre));
            titre.appendChild(el("small", "", p.dates));
            bloc.appendChild(titre);
            p.texte.forEach(function (t) { bloc.appendChild(el("p", "", t)); });
            var actions = el("div", "actions");
            var c = carteDe(p.carte);
            if (c) {
              actions.appendChild(Panneau.bouton("Voir sur « " + c.titre + " »", function () {
                montrer(p.carte);
                carte.flyTo({ center: [p.vue[0], p.vue[1]], zoom: Math.min(p.vue[2], Carte.rasters[p.carte].zmax + 1.4), duration: 1200 });
              }, "primaire"));
            }
            (p.lieux || []).forEach(function (l) { actions.appendChild(lienLieu(l)); });
            if (actions.childNodes.length) bloc.appendChild(actions);
            contenu.appendChild(bloc);
          });
          contenu.appendChild(el("h3", "", "Fameck en bref"));
          var ul = el("ul", "fiche-identite");
          [["Habitants", "14 442 au 1er janvier 2025 (INSEE) — " + d.identite.gentile], ["Superficie", d.identite.superficie + ", altitude " + d.identite.altitude],
           ["Cours d'eau", d.identite.cours_d_eau], ["Blason", d.identite.blason], ["Intercommunalité", d.identite.intercommunalite],
           ["Jumelages", d.identite.jumelages], ["Sobriquets", d.identite.sobriquets]].forEach(function (l) {
            var li = el("li", "", "");
            li.appendChild(el("b", "", l[0] + " : "));
            li.appendChild(document.createTextNode(l[1]));
            ul.appendChild(li);
          });
          contenu.appendChild(ul);
          contenu.appendChild(el("h3", "", "Quelques noms"));
          var up = el("ul", "fiche-identite");
          d.personnalites.forEach(function (p) { var li = el("li", "", ""); li.appendChild(el("b", "", p[0])); li.appendChild(document.createTextNode(" — " + p[1])); up.appendChild(li); });
          contenu.appendChild(up);
          contenu.appendChild(el("h3", "", "Ce qui reste incertain"));
          var ui = el("ul", "fiche-identite");
          d.incertitudes.forEach(function (t) { ui.appendChild(el("li", "", t)); });
          contenu.appendChild(ui);
          contenu.appendChild(el("h3", "", "Sources"));
          var us = el("ul", "fiche-identite sources");
          d.sources.forEach(function (s) {
            var li = el("li", "", ""), a = document.createElement("a");
            a.href = s[1]; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = s[0];
            li.appendChild(a);
            us.appendChild(li);
          });
          contenu.appendChild(us);
          contenu.appendChild(el("p", "note", "Texte rédigé pour cette application d'après ces sources, sans rien y ajouter. Les liens demandent du réseau."));
        } else if (quoi === "cartes") {
          contenu.appendChild(el("p", "chapeau", "Choisissez une époque : le document se pose sur la carte, à l'endroit exact. Le curseur le rend transparent pour comparer avec aujourd'hui."));
          var frise = el("div", "frise");
          frise.setAttribute("role", "group");
          frise.setAttribute("aria-label", "Époques");
          // « Aujourd'hui » en premier : toujours visible, sans faire défiler la frise
          var aujourdhui = Panneau.bouton("", function () { montrer(null); remplir("cartes"); }, "aujourdhui");
          aujourdhui.appendChild(el("b", "", "Aujourd'hui"));
          aujourdhui.appendChild(el("small", "", "Carte actuelle"));
          aujourdhui.setAttribute("aria-pressed", etat.carte ? "false" : "true");
          frise.appendChild(aujourdhui);
          var choisie = null;
          d.cartes.forEach(function (c) {
            var b = Panneau.bouton("", function () { montrer(c.cle); remplir("cartes"); });
            b.appendChild(el("b", "", c.cle === "lidar" ? "Relief" : String(c.annee)));
            b.appendChild(el("small", "", c.titre.replace("Photos aériennes", "Photos").replace(" (LiDAR HD)", "")));
            b.setAttribute("aria-pressed", etat.carte === c.cle ? "true" : "false");
            if (etat.carte === c.cle) choisie = b;
            frise.appendChild(b);
          });
          contenu.appendChild(frise);
          // l'époque affichée doit être en vue dans la frise, sans faire bouger le volet
          if (choisie) frise.scrollLeft = Math.max(0, choisie.offsetLeft - frise.clientWidth / 2 + choisie.offsetWidth / 2);
          var c = etat.carte && carteDe(etat.carte);
          if (c) {
            contenu.appendChild(el("h3", "", c.titre + " — " + c.date));
            contenu.appendChild(el("p", "", c.lecture));
            var reglage = el("label", "transparence", "Transparence ");
            var r = document.createElement("input");
            r.type = "range"; r.min = "0"; r.max = "100"; r.step = "5"; r.value = String(Math.round(etat.opacite * 100));
            r.addEventListener("input", function () { definirOpacite(+r.value / 100); curseur.value = r.value; });
            reglage.appendChild(r);
            contenu.appendChild(reglage);
            var infos = el("p", "note", "");
            contenu.appendChild(infos);
            Stockage.version().then(function (v) {
              var p = v.paquets[c.cle];
              if (p) infos.textContent = "Paquet hors ligne de " + Math.round(p.taille / 1e5) / 10 + " Mo" + (c.cle === "cassini" || c.cle === "etatmajor" || c.cle === "carte1950" ? ", de Hayange à Guénange et de Thionville à Rombas" : ", sur Fameck et un kilomètre autour") +
                " ; ailleurs, les tuiles viennent de l'IGN quand il y a du réseau.";
            }).catch(function () {});
          } else {
            contenu.appendChild(el("p", "", "La carte actuelle est affichée. Huit documents remontent le temps, de la carte de Cassini au relief laser qui montre le sol sous la forêt. Pour revenir ensuite : « Aujourd'hui », ou le bouton « Carte actuelle » posé sur la carte."));
          }
          var vues = el("div", "actions");
          vues.appendChild(Panneau.bouton("Voir Fameck", function () { Carte.cadrer("commune"); }, "primaire"));
          vues.appendChild(Panneau.bouton("Rémelange", function () { carte.flyTo({ center: [6.1045, 49.3058], zoom: 15.2, duration: 1000 }); }));
          vues.appendChild(Panneau.bouton("Vieux Fameck", function () { carte.flyTo({ center: [6.1108, 49.2978], zoom: 15.4, duration: 1000 }); }));
          vues.appendChild(Panneau.bouton("Morlange", function () { carte.flyTo({ center: [6.0868, 49.3066], zoom: 15.4, duration: 1000 }); }));
          vues.appendChild(Panneau.bouton("Éperon barré", function () { montrer("lidar"); remplir("cartes"); carte.flyTo({ center: [6.0885, 49.2975], zoom: 16, duration: 1200 }); }));
          contenu.appendChild(vues);
          contenu.appendChild(el("h3", "", "Les étapes du développement"));
          contenu.appendChild(Panneau.interrupteur("Montrer les quartiers par époque", etat.quartiers, function (v) { montrerQuartiers(v); if (v) Carte.cadrer("commune"); },
            "Des cinq villages d'origine aux quartiers du XXIe siècle : un repère coloré par étape de la croissance de la ville."));
          var legende = el("ul", "legende");
          Object.keys(EPOQUES).forEach(function (k) {
            var li = el("li", "", ""), p = el("span", "pastille", "");
            p.style.background = EPOQUES[k][1];
            li.appendChild(p);
            li.appendChild(document.createTextNode(EPOQUES[k][0]));
            legende.appendChild(li);
          });
          contenu.appendChild(legende);
          contenu.appendChild(el("p", "note", "Documents : IGN (Géoplateforme, Licence Ouverte Etalab 2.0) ; carte de Cassini : BnF et IGN. Les paquets se gèrent dans Plus › Cartes hors ligne."));
        } else if (quoi === "reperes") {
          var ol = el("ol", "chronologie");
          d.reperes.forEach(function (r) {
            var li = el("li", "", "");
            li.appendChild(el("b", "", r[0]));
            li.appendChild(el("span", "", r[1]));
            ol.appendChild(li);
          });
          contenu.appendChild(ol);
        } else if (quoi === "population") {
          contenu.appendChild(el("p", "chapeau", "De 305 habitants en 1793 à 17 755 en 1975 : la population a été multipliée par six entre 1946 et 1975."));
          contenu.appendChild(graphique(d.population));
          contenu.appendChild(el("p", "note", "En grisé, les deux annexions allemandes (1871-1918, 1940-1944). Avant 1810, les chiffres ne comptent que Fameck et Edange : Budange et Morlange-lès-Rémelange étaient des communes."));
          var table = el("table", "table-population");
          var corpsTable = document.createElement("tbody");
          for (var i = 0; i < d.population.length; i += 3) {
            var tr = document.createElement("tr");
            for (var k = i; k < i + 3; k++) {
              var p = d.population[k];
              tr.appendChild(el("th", "", p ? String(p[0]) : ""));
              tr.appendChild(el("td", "", p ? p[1].toLocaleString("fr-FR") : ""));
            }
            corpsTable.appendChild(tr);
          }
          table.appendChild(corpsTable);
          contenu.appendChild(table);
          contenu.appendChild(el("p", "note", "Sources : EHESS (base Cassini) jusqu'en 1962, INSEE ensuite ; dernier chiffre : population municipale au 1er janvier 2025."));
        } else if (quoi === "hameaux") {
          contenu.appendChild(el("p", "chapeau", "Fameck est née de la réunion de cinq villages ; chacun garde son église ou sa chapelle, son lavoir, ses croix."));
          d.hameaux.forEach(function (h) {
            var bloc = el("div", "hameau");
            bloc.appendChild(el("h3", "", h.nom));
            bloc.appendChild(el("p", "note", "Première mention : " + h.mention));
            bloc.appendChild(el("p", "", h.texte));
            var actions = el("div", "actions");
            actions.appendChild(Panneau.bouton("Voir sur la carte", function () { Carte.allerA(h.lon, h.lat, 15.5); Carte.marquer(h.lon, h.lat); }));
            actions.appendChild(Panneau.bouton("Sur la carte d'état-major", function () { montrer("etatmajor"); carte.flyTo({ center: [h.lon, h.lat], zoom: 15, duration: 1000 }); }));
            bloc.appendChild(actions);
            contenu.appendChild(bloc);
          });
        }
      }
      remplir(etat.onglet);
    }).catch(function (e) { Panneau.message("Histoire indisponible : " + e.message); });
  }

  var bouton = document.getElementById("chip-histoire");
  if (bouton) { bouton.hidden = false; bouton.addEventListener("click", function () { ouvrirPanneau(); }); }
  charger().then(function () {
    var s = carte.getSource("histoire-quartiers");
    if (s) s.setData(geojsonQuartiers());
  }).catch(function () {});

  // ---------- recherche : « histoire », « cassini », « 1950 »… ----------
  Recherche.enregistrer({
    nom: "histoire", priorite: 13,
    chercher: function (q) {
      var n = Recherche.normaliser(q);
      if (n.length < 4) return Promise.resolve([]);
      return charger().then(function (d) {
        var sortie = [];
        if (/^(histoire|historique|passe|autrefois|jadis)/.test(n)) sortie.push({ libelle: "Histoire de Fameck", detail: "Récit, cartes d'époque, population", type: "histoire", lon: 6.1086, lat: 49.2992, score: 5, action: function () { ouvrirPanneau("recit"); } });
        d.cartes.forEach(function (c) {
          if (Recherche.normaliser(c.titre + " " + c.date + " carte ancienne").indexOf(n) !== -1) {
            sortie.push({ libelle: c.titre, detail: "Carte d'époque · " + c.date, type: "histoire", lon: 6.1086, lat: 49.2992, score: 8, action: function () { montrer(c.cle); ouvrirPanneau("cartes"); } });
          }
        });
        return sortie.slice(0, 3);
      }).catch(function () { return []; });
    }
  });

  return { ouvrirPanneau: ouvrirPanneau, montrer: montrer, revenir: revenir, charger: charger, carteAffichee: function () { return etat.carte; } };
})();
