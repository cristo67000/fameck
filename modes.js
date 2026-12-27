"use strict";
/* Modes de déplacement : à pied, à vélo, en voiture, en bus.
 *
 * Quatre pastilles en haut de la carte. Chacune allume ou éteint ce qui sert à ce
 * mode — l'affichage est donc facultatif, et plusieurs modes peuvent être montrés
 * ensemble :
 *   à pied      chemins, escaliers, bancs, points d'eau, abris, tables de
 *               pique-nique, aires de jeux — et, EN OPTION, tous les sentiers
 *               balisés (ils couvraient la carte de tirets rouges : par défaut,
 *               un circuit ne s'affiche que choisi dans le volet « Circuits ») ;
 *   à vélo      pistes, bandes et voies vertes, itinéraires cyclables balisés,
 *               arceaux, stations de réparation ;
 *   en voiture  parkings, stations-service, bornes de recharge, aires de
 *               covoiturage, flèches des sens uniques ;
 *   en bus      arrêts et tracés des lignes, prochains départs au toucher.
 * Les réseaux affichés (sentiers balisés, aménagements cyclables, sens uniques)
 * sont tirés du graphe d'itinéraire (routage.js) : aucune donnée en double.
 * Allumer un mode en fait aussi le mode par défaut du calcul d'itinéraire. */
var Modes = (function () {
  var carte = Carte.instance();
  var CLE = "fameck.modes";
  var LISTE = [
    { id: "pied", nom: "À pied", emoji: "🚶", itineraire: "pedestrian", aide: "Chemins, escaliers, bancs, points d'eau, abris, pique-nique, jeux. Sentiers balisés en option (volet Circuits)." },
    { id: "velo", nom: "À vélo", emoji: "🚲", itineraire: "bicycle", aide: "Pistes, bandes, voies vertes, itinéraires balisés, arceaux, stations de réparation." },
    { id: "voiture", nom: "En voiture", emoji: "🚗", itineraire: "auto", aide: "Parkings, stations-service, bornes de recharge, covoiturage, sens uniques." },
    { id: "bus", nom: "En bus", emoji: "🚌", itineraire: "bus", aide: "Arrêts et lignes TeMo'b et Fluo, prochains départs au toucher d'un arrêt." }
  ];
  var etat = (function () {
    // `sentiers` n'est pas un mode : c'est l'option « tous les sentiers balisés » du mode à pied
    var defaut = { pied: true, velo: false, voiture: false, bus: true, sentiers: false };
    try { return Object.assign(defaut, JSON.parse(localStorage.getItem(CLE) || "{}")); } catch (e) { return defaut; }
  })();
  var ecouteurs = [];
  var reseaux = {};            // mode → GeoJSON tiré du graphe

  function actif(id) { return !!etat[id]; }
  function actifs() { return LISTE.filter(function (m) { return etat[m.id]; }).map(function (m) { return m.id; }); }
  function surChangement(fn) { ecouteurs.push(fn); }

  function definir(id, valeur, silencieux) {
    if (etat[id] === !!valeur) return;
    etat[id] = !!valeur;
    try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch (e) { /* mode privé */ }
    majPastilles();
    appliquer();
    var m = LISTE.filter(function (x) { return x.id === id; })[0];
    if (valeur && window.Itineraires && Itineraires.definirMode) Itineraires.definirMode(m.itineraire);
    if (!silencieux) Panneau.message(m.emoji + " " + m.nom + (valeur ? " : affiché — " + m.aide : " : masqué"), valeur ? 5000 : 2500);
    ecouteurs.forEach(function (fn) { try { fn(id, !!valeur); } catch (e) { console.error(e); } });
  }

  /* Option du mode à pied : montrer tous les sentiers balisés. L'allumer allume
     aussi le mode à pied, sans quoi rien ne changerait à l'écran. */
  function sentiers() { return !!etat.sentiers; }
  function definirSentiers(valeur, silencieux) {
    if (etat.sentiers === !!valeur) return;
    etat.sentiers = !!valeur;
    try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch (e) { /* mode privé */ }
    if (valeur && !etat.pied) definir("pied", true, true);
    appliquer();
    if (!silencieux) Panneau.message(valeur ? "Sentiers balisés affichés (tirets rouges)" : "Sentiers balisés masqués", 3000);
  }

  // ---------- pastilles ----------
  var barre = document.getElementById("chips");
  var groupe = document.createElement("div");
  groupe.id = "modes";
  groupe.setAttribute("role", "group");
  groupe.setAttribute("aria-label", "Modes de déplacement affichés sur la carte");
  var boutons = {};
  LISTE.forEach(function (m) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "chip chip-mode";
    b.dataset.mode = m.id;
    var e = document.createElement("span");
    e.className = "emoji";
    e.setAttribute("aria-hidden", "true");
    e.textContent = m.emoji;
    var t = document.createElement("span");
    t.className = "libelle";
    t.textContent = m.nom;
    b.appendChild(e);
    b.appendChild(t);
    b.title = m.nom + " — " + m.aide;
    b.addEventListener("click", function () { definir(m.id, !etat[m.id]); });
    boutons[m.id] = b;
    groupe.appendChild(b);
  });
  if (barre) barre.appendChild(groupe);
  function majPastilles() {
    LISTE.forEach(function (m) {
      boutons[m.id].setAttribute("aria-pressed", etat[m.id] ? "true" : "false");
      boutons[m.id].setAttribute("aria-label", m.nom + (etat[m.id] ? " : affiché. Masquer." : " : masqué. Afficher."));
    });
  }
  majPastilles();

  // ---------- couches tirées du graphe ----------
  var COUCHES = {
    pied: ["modes-balises-bord", "modes-balises"],
    velo: ["modes-velo-bord", "modes-velo-piste", "modes-velo-bande", "modes-velo-balise"],
    voiture: ["modes-sens"]
  };
  function poserCouches(m) {
    if (!m.hasImage("fleche-sens")) {
      var c = document.createElement("canvas");
      c.width = c.height = 32;
      var g = c.getContext("2d");
      g.strokeStyle = "#7c3aed"; g.lineWidth = 4; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(5, 16); g.lineTo(26, 16); g.moveTo(18, 8); g.lineTo(26, 16); g.lineTo(18, 24); g.stroke();
      m.addImage("fleche-sens", g.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
    }
    if (m.getSource("modes-pied")) { appliquer(); return; }
    var avant = m.getLayer("reperes-modules") ? "reperes-modules" : undefined;
    var vide = { type: "FeatureCollection", features: [] };
    ["pied", "velo", "voiture"].forEach(function (id) { m.addSource("modes-" + id, { type: "geojson", data: reseaux[id] || vide }); });
    var large = ["interpolate", ["linear"], ["zoom"], 11, 1.4, 14, 2.6, 17, 4.5];
    // sentiers balisés : liseré blanc + tirets rouges, comme une marque de peinture
    m.addLayer({ id: "modes-balises-bord", type: "line", source: "modes-pied", minzoom: 12, layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
                 paint: { "line-color": "#ffffff", "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.6, 14, 4.6, 17, 7] } }, avant);
    m.addLayer({ id: "modes-balises", type: "line", source: "modes-pied", minzoom: 12, layout: { visibility: "none", "line-join": "round" },
                 paint: { "line-color": "#dc2626", "line-width": large, "line-dasharray": [2.2, 1.4] } }, avant);
    // vélo : piste ou voie verte en trait plein, bande cyclable en tirets, simple balisage en pointillé
    m.addLayer({ id: "modes-velo-bord", type: "line", source: "modes-velo", minzoom: 11, layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
                 paint: { "line-color": "#ffffff", "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.6, 14, 4.6, 17, 7] } }, avant);
    m.addLayer({ id: "modes-velo-piste", type: "line", source: "modes-velo", minzoom: 11, filter: ["==", ["get", "genre"], "piste"],
                 layout: { visibility: "none", "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#0f766e", "line-width": large } }, avant);
    m.addLayer({ id: "modes-velo-bande", type: "line", source: "modes-velo", minzoom: 12, filter: ["==", ["get", "genre"], "bande"],
                 layout: { visibility: "none", "line-join": "round" }, paint: { "line-color": "#0f766e", "line-width": large, "line-dasharray": [2.5, 1.2] } }, avant);
    m.addLayer({ id: "modes-velo-balise", type: "line", source: "modes-velo", minzoom: 12, filter: ["==", ["get", "genre"], "balise"],
                 layout: { visibility: "none", "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#14b8a6", "line-width": large, "line-dasharray": [0.4, 1.6] } }, avant);
    // voiture : une flèche tous les 90 px le long des rues à sens unique
    m.addLayer({ id: "modes-sens", type: "symbol", source: "modes-voiture", minzoom: 15,
                 layout: { visibility: "none", "symbol-placement": "line", "symbol-spacing": 90, "icon-image": "fleche-sens",
                           "icon-size": ["interpolate", ["linear"], ["zoom"], 15, 0.7, 18, 1.1], "icon-allow-overlap": true, "icon-rotation-alignment": "map" } }, avant);
    appliquer();
    chargerReseaux();
  }
  Carte.surStyle(poserCouches);

  function chargerReseaux() {
    if (!window.Routage) return;
    var voulus = ["pied", "velo", "voiture"].filter(function (id) { return etat[id] && !reseaux[id] && (id !== "pied" || etat.sentiers); });
    if (!voulus.length) return;
    Routage.charger().then(function () {
      voulus.forEach(function (id) {
        if (!reseaux[id]) reseaux[id] = Routage.reseau(id);
        var s = carte.getSource("modes-" + id);
        if (s) s.setData(reseaux[id]);
      });
    }).catch(function (e) { console.warn("réseau des modes :", e.message); });
  }

  function appliquer() {
    Object.keys(COUCHES).forEach(function (id) {
      COUCHES[id].forEach(function (couche) {
        var visible = etat[id] && (id !== "pied" || etat.sentiers);      // sentiers balisés : seulement si l'option est cochée
        if (carte.getLayer(couche)) carte.setLayoutProperty(couche, "visibility", visible ? "visible" : "none");
      });
    });
    chargerReseaux();
    if (window.Pieton && Pieton.appliquerReglages) Pieton.appliquerReglages();
    if (window.Transports && Transports.appliquerReglages) Transports.appliquerReglages();
  }

  /* Interrupteurs des quatre modes, pour le menu « Plus » et les réglages. */
  function ajouterReglages(corps) {
    LISTE.forEach(function (m) {
      corps.appendChild(Panneau.interrupteur(m.emoji + " " + m.nom, etat[m.id], function (v) { definir(m.id, v, true); }, m.aide));
      if (m.id === "pied") {
        var option = Panneau.interrupteur("Sentiers balisés sur la carte", etat.sentiers, function (v) {
          definirSentiers(v, true);
          // l'option a pu allumer le mode à pied : son interrupteur, juste au-dessus, suit
          var casePied = option.previousElementSibling && option.previousElementSibling.querySelector("input");
          if (casePied) casePied.checked = etat.pied;
        }, "Tous les circuits de randonnée balisés, en tirets rouges. Sans l'option, un circuit s'affiche quand on le choisit dans « Circuits ».");
        option.classList.add("sous-option");
        corps.appendChild(option);
      }
    });
  }

  /* Légende des tracés, affichée dans le menu « Plus ». */
  function legende() {
    var el = Panneau.element, ul = el("ul", "legende");
    [["trait balise", "Sentier balisé (option du mode à pied)"], ["trait piste", "Piste cyclable, voie verte"], ["trait bande", "Bande cyclable"],
     ["trait veloroute", "Itinéraire cyclable balisé sur route"], ["trait sens", "Rue à sens unique (en voiture, zoom fort)"],
     ["trait commune", "Limite de la commune de Fameck"], ["trait secteur", "Secteur détaillé : itinéraires et carte au 1:10 000"]].forEach(function (l) {
      var li = el("li", "", "");
      li.appendChild(el("span", l[0], ""));
      li.appendChild(document.createTextNode(l[1]));
      ul.appendChild(li);
    });
    return ul;
  }

  return { actif: actif, actifs: actifs, definir: definir, surChangement: surChangement, liste: LISTE, appliquer: appliquer,
           sentiers: sentiers, definirSentiers: definirSentiers,
           ajouterReglages: ajouterReglages, legende: legende };
})();
