"use strict";
/* Traces GPX précises, profils altimétriques, circuits et balades.
 *
 * - GPX : un point par sommet du tracé (coordonnées au millionième de degré,
 *   ≈ 10 cm), segments longs redécoupés tous les 25 m, altitude de chaque point
 *   lue dans le paquet Relief (EU-DEM 25 m) quand il est disponible, étapes en
 *   points de passage. Import d'un fichier GPX (traces, routes) affiché sur la carte.
 * - Profil : dénivelés cumulés et petit graphique d'altitude.
 * - Circuits : balades de Fameck proposées par l'application (data/balades.json,
 *   tracé calculé sur l'appareil le long des chemins OpenStreetMap), sentiers et
 *   itinéraires cyclables balisés (data/circuits.json, relations OpenStreetMap). */
var Traces = (function () {
  var carte = Carte.instance();
  var el = Panneau.element;
  var KY = 111320;
  var COULEURS = { pied: "#c2410c", velo: "#0f766e", vtt: "#4d7c0f", balade: "#be185d" };
  var circuits = null, balades = null, chargement = null;
  var affiche = null;            // { id, nom, genre, traces: [[[lon, lat]…]…], haltes: [...] }
  var CLE_ONGLET = "fameck.circuits";

  function echapper(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function metres(a, b) {
    var kx = KY * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180);
    return Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * KY);
  }
  function longueur(pts) { var d = 0; for (var i = 1; i < pts.length; i++) d += metres(pts[i - 1], pts[i]); return d; }

  /* Points intermédiaires sur les longs segments : la trace reste fidèle au tracé
     (aucun sommet retiré) et le profil d'altitude ne saute pas une côte. */
  function densifier(pts, pas) {
    pas = pas || 25;
    var sortie = [];
    for (var i = 0; i < pts.length; i++) {
      if (i) {
        var d = metres(pts[i - 1], pts[i]), n = Math.floor(d / pas);
        for (var k = 1; k <= n && d / (n + 1) > 3; k++) {
          var t = k / (n + 1);
          sortie.push([+(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t).toFixed(6), +(pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t).toFixed(6)]);
        }
      }
      sortie.push([pts[i][0], pts[i][1]]);
    }
    return sortie;
  }

  /* Altitude de chaque point (m), ou null quand le relief n'est pas disponible. */
  function altitudes(pts) {
    if (!window.Relief || !Relief.altitude) return Promise.resolve(pts.map(function () { return null; }));
    var resultat = new Array(pts.length), i = 0;
    function lot() {
      var fin = Math.min(pts.length, i + 200), attentes = [];
      for (; i < fin; i++) (function (k) { attentes.push(Relief.altitude(pts[k][0], pts[k][1]).then(function (h) { resultat[k] = h === null || h === undefined ? null : Math.round(h * 10) / 10; })); })(i);
      return Promise.all(attentes).then(function () { return i < pts.length ? lot() : resultat; });
    }
    return lot().catch(function () { return pts.map(function () { return null; }); });
  }

  /* { points: [[distance cumulée, altitude]…], dplus, dmoins, min, max } ou null sans relief.
     Les dénivelés sont cumulés sur une altitude lissée (seuil de 3 m) : le modèle
     de terrain à 25 m ferait sinon compter du bruit pour de la montée. */
  function profil(pts) {
    var dense = densifier(pts, 30);
    return altitudes(dense).then(function (alts) {
      var points = [], d = 0, dplus = 0, dmoins = 0, min = Infinity, max = -Infinity, ref = null;
      for (var i = 0; i < dense.length; i++) {
        if (i) d += metres(dense[i - 1], dense[i]);
        var h = alts[i];
        if (h === null) continue;
        points.push([d, h]);
        if (h < min) min = h;
        if (h > max) max = h;
        if (ref === null) ref = h;
        else if (h - ref >= 3) { dplus += h - ref; ref = h; }
        else if (ref - h >= 3) { dmoins += ref - h; ref = h; }
      }
      if (points.length < 2) return null;
      return { points: points, dplus: Math.round(dplus), dmoins: Math.round(dmoins), min: Math.round(min), max: Math.round(max), distance: d };
    });
  }

  function dessinerProfil(p) {
    var L = 320, H = 86, mg = 4, ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + L + " " + H);
    svg.setAttribute("class", "profil");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Profil d'altitude : de " + p.min + " à " + p.max + " mètres, " + p.dplus + " mètres de montée");
    var amplitude = Math.max(20, p.max - p.min), total = p.points[p.points.length - 1][0] || 1;
    function x(d) { return mg + d / total * (L - 2 * mg); }
    function y(h) { return H - 14 - (h - p.min) / amplitude * (H - 26); }
    var chemin = "M" + x(0).toFixed(1) + " " + (H - 14);
    p.points.forEach(function (pt) { chemin += " L" + x(pt[0]).toFixed(1) + " " + y(pt[1]).toFixed(1); });
    chemin += " L" + x(total).toFixed(1) + " " + (H - 14) + " Z";
    var aire = document.createElementNS(ns, "path");
    aire.setAttribute("d", chemin);
    aire.setAttribute("class", "profil-aire");
    svg.appendChild(aire);
    [[mg, H - 3, "start", "0"], [L - mg, H - 3, "end", Navigation.distanceTexte(total)], [mg, 10, "start", p.max + " m"]].forEach(function (t) {
      var texte = document.createElementNS(ns, "text");
      texte.setAttribute("x", t[0]); texte.setAttribute("y", t[1]); texte.setAttribute("text-anchor", t[2]);
      texte.setAttribute("class", "profil-texte");
      texte.textContent = t[3];
      svg.appendChild(texte);
    });
    return svg;
  }

  /* Bloc « dénivelé + profil » ajouté à un volet ; ne montre rien sans relief. */
  function ajouterProfil(conteneur, pts) {
    var bloc = el("div", "bloc-profil");
    conteneur.appendChild(bloc);
    profil(pts).then(function (p) {
      if (!p) { bloc.remove(); return; }
      bloc.appendChild(el("p", "note", "Dénivelé : +" + p.dplus + " m / −" + p.dmoins + " m · altitude de " + p.min + " à " + p.max + " m"));
      bloc.appendChild(dessinerProfil(p));
    }).catch(function () { bloc.remove(); });
    return bloc;
  }

  // ---------- GPX ----------
  /* segments : [[[lon, lat]…]…] ; etapes : [{ nom, lon, lat, description }] facultatif. */
  function gpx(nom, segments, options) {
    var o = options || {};
    var denses = segments.map(function (s) { return densifier(s, 25); });
    return Promise.all(denses.map(altitudes)).then(function (alts) {
      var lons = [], lats = [];
      denses.forEach(function (s) { s.forEach(function (p) { lons.push(p[0]); lats.push(p[1]); }); });
      var g = '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<gpx version="1.1" creator="Fameck — carte locale" xmlns="http://www.topografix.com/GPX/1/1">\n' +
        "<metadata><name>" + echapper(nom) + "</name>" + (o.description ? "<desc>" + echapper(o.description) + "</desc>" : "") +
        "<time>" + new Date().toISOString() + "</time>" +
        '<bounds minlat="' + Math.min.apply(null, lats).toFixed(6) + '" minlon="' + Math.min.apply(null, lons).toFixed(6) +
        '" maxlat="' + Math.max.apply(null, lats).toFixed(6) + '" maxlon="' + Math.max.apply(null, lons).toFixed(6) + '"/></metadata>\n';
      (o.etapes || []).forEach(function (e) {
        g += '<wpt lat="' + e.lat.toFixed(6) + '" lon="' + e.lon.toFixed(6) + '"><name>' + echapper(e.nom) + "</name>" +
          (e.description ? "<desc>" + echapper(e.description) + "</desc>" : "") + "</wpt>\n";
      });
      g += "<trk><name>" + echapper(nom) + "</name>" + (o.type ? "<type>" + echapper(o.type) + "</type>" : "") + "\n";
      denses.forEach(function (s, k) {
        g += "<trkseg>\n";
        s.forEach(function (p, i) {
          var h = alts[k][i];
          g += '<trkpt lat="' + p[1].toFixed(6) + '" lon="' + p[0].toFixed(6) + '">' + (h === null || h === undefined ? "" : "<ele>" + h.toFixed(1) + "</ele>") + "</trkpt>\n";
        });
        g += "</trkseg>\n";
      });
      return g + "</trk>\n</gpx>\n";
    });
  }

  function nomDeFichier(nom) {
    return String(nom || "trace").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).toLowerCase() || "trace";
  }
  function exporter(nom, segments, options) {
    return gpx(nom, segments, options).then(function (contenu) {
      Navigation.telecharger(nomDeFichier(nom) + ".gpx", contenu, "application/gpx+xml");
      var n = (contenu.match(/<trkpt /g) || []).length, avecAltitude = contenu.indexOf("<ele>") !== -1;
      Panneau.message("GPX enregistré : " + n + " points" + (avecAltitude ? ", altitudes comprises" : ""));
    });
  }

  function importer() {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = ".gpx,application/gpx+xml,text/xml";
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      if (!f) return;
      f.text().then(function (texte) {
        var doc = new DOMParser().parseFromString(texte, "application/xml");
        if (doc.getElementsByTagName("parsererror").length) throw new Error("fichier GPX illisible");
        var points = [];
        ["trkpt", "rtept"].forEach(function (balise) {
          if (points.length) return;
          Array.prototype.forEach.call(doc.getElementsByTagName(balise), function (n) {
            var lat = parseFloat(n.getAttribute("lat")), lon = parseFloat(n.getAttribute("lon"));
            if (!isFinite(lat) || !isFinite(lon)) return;
            var ele = n.getElementsByTagName("ele")[0], t = n.getElementsByTagName("time")[0];
            var h = ele ? parseFloat(ele.textContent) : NaN, quand = t ? Date.parse(t.textContent) : NaN;
            points.push([lon, lat, isFinite(h) ? Math.round(h) : null, isFinite(quand) ? quand : null]);
          });
        });
        if (points.length < 2) throw new Error("aucune trace dans ce fichier (seulement des points ?) — les points s'importent depuis Favoris");
        var noms = doc.getElementsByTagName("name");
        var nom = (noms[0] && noms[0].textContent.trim()) || f.name.replace(/\.gpx$/i, "");
        return Navigation.importerTrace(nom, points).then(function (t) {
          Panneau.message("Trace importée : " + Navigation.distanceTexte(t.distance) + ", " + points.length + " points");
          if (Panneau.estOuvert("circuits")) ouvrirPanneau("traces");
        });
      }).catch(function (e) { Panneau.message("Import impossible : " + e.message, 6000); });
    });
    input.click();
  }

  // ---------- données ----------
  function charger() {
    if (circuits && balades) return Promise.resolve();
    if (chargement) return chargement;
    function lire(url, defaut) { return fetch(url).then(function (r) { return r.ok ? r.json() : defaut; }).catch(function () { return defaut; }); }
    chargement = Promise.all([lire("data/circuits.json", { circuits: [] }), lire("data/balades.json", { balades: [] })]).then(function (r) {
      circuits = r[0].circuits || [];
      balades = r[1].balades || [];
      circuits.forEach(function (c) { c.norm = Recherche.normaliser(c.nom); });
    });
    return chargement;
  }

  // ---------- carte ----------
  function geojson() {
    var feats = [];
    if (affiche) {
      affiche.traces.forEach(function (t) {
        feats.push({ type: "Feature", properties: { couleur: affiche.couleur }, geometry: { type: "LineString", coordinates: t } });
      });
      (affiche.haltes || []).forEach(function (h, i) {
        feats.push({ type: "Feature", properties: { couleur: affiche.couleur, n: String(i + 1), nom: h.nom }, geometry: { type: "Point", coordinates: [h.lon, h.lat] } });
      });
    }
    return { type: "FeatureCollection", features: feats };
  }
  function poserCouches(m) {
    if (m.getSource("circuit")) return;
    var avant = m.getLayer("lieux-halo") ? "lieux-halo" : undefined;
    m.addSource("circuit", { type: "geojson", data: geojson() });
    m.addLayer({ id: "circuit-bord", type: "line", source: "circuit", filter: ["==", "$type", "LineString"],
                 layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.85 } }, avant);
    m.addLayer({ id: "circuit-ligne", type: "line", source: "circuit", filter: ["==", "$type", "LineString"],
                 layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "couleur"], "line-width": 4.5 } }, avant);
    m.addLayer({ id: "circuit-haltes", type: "circle", source: "circuit", filter: ["==", "$type", "Point"],
                 paint: { "circle-radius": 10, "circle-color": ["get", "couleur"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } }, avant);
    m.addLayer({ id: "circuit-numeros", type: "symbol", source: "circuit", filter: ["==", "$type", "Point"],
                 layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Medium"], "text-size": 12, "text-allow-overlap": true },
                 paint: { "text-color": "#ffffff" } }, avant);
  }
  Carte.surStyle(poserCouches);
  function redessiner() { var s = carte.getSource("circuit"); if (s) s.setData(geojson()); }
  function cadrer(traces) {
    var lons = [], lats = [];
    traces.forEach(function (t) { t.forEach(function (p) { lons.push(p[0]); lats.push(p[1]); }); });
    if (!lons.length) return;
    carte.fitBounds([[Math.min.apply(null, lons), Math.min.apply(null, lats)], [Math.max.apply(null, lons), Math.max.apply(null, lats)]],
                    { padding: { top: 80, bottom: 100, left: 40, right: window.innerWidth > 640 ? 460 : 40 }, duration: 900, maxZoom: 16 });
  }
  function effacer() { affiche = null; redessiner(); }

  // ---------- balades calculées ----------
  var calculees = {};
  function calculerBalade(b) {
    if (calculees[b.id]) return Promise.resolve(calculees[b.id]);
    if (!window.Routage) return Promise.reject(new Error("calcul d'itinéraire indisponible"));
    var options = b.genre === "velo" ? { mode: "velo", profil: "tranquille" } : { profil: "agreable" };
    var points = b.etapes.map(function (e) { return { lon: e.lon, lat: e.lat, nom: e.nom }; });
    if (b.boucle) points.push(points[0]);
    return Routage.parcours(points, options).then(function (it) {
      it.nomDepart = b.etapes[0].nom;
      it.nomArrivee = b.boucle ? b.etapes[0].nom : b.etapes[b.etapes.length - 1].nom;
      it.titre = b.nom;
      calculees[b.id] = it;
      return it;
    });
  }

  // ---------- volets ----------
  function ligneCircuit(ul, titre, detail, couleur, action) {
    var li = document.createElement("li");
    var pastille = el("span", "pastille");
    pastille.style.background = couleur;
    var texte = el("div", "texte");
    texte.appendChild(el("div", "", titre));
    if (detail) texte.appendChild(el("small", "", detail));
    li.appendChild(pastille);
    li.appendChild(texte);
    li.addEventListener("click", action);
    ul.appendChild(li);
    return li;
  }

  function libelleBalisage(c) {
    var b = c.balisage || "";
    var couleurs = { red: "rouge", blue: "bleu", yellow: "jaune", green: "vert", orange: "orange", white: "blanc", black: "noir" };
    var formes = { circle: "anneau", dot: "disque", bar: "rectangle", rectangle: "rectangle", triangle: "triangle", cross: "croix", diamond: "losange", stripe: "trait", lower: "bande" };
    var m = /^[a-z]*:[a-z]*:([a-z]+)_([a-z]+)/.exec(b);
    if (m && couleurs[m[1]] && formes[m[2]]) return formes[m[2]] + " " + couleurs[m[1]];
    return "";
  }

  function ouvrirCircuit(c) {
    affiche = { id: c.id, nom: c.nom, couleur: COULEURS[c.genre] || COULEURS.pied, traces: c.traces };
    redessiner();
    cadrer(c.traces);
    var genre = c.genre === "velo" ? "Itinéraire cyclable balisé" : c.genre === "vtt" ? "Circuit VTT balisé" : "Sentier balisé";
    var corps = Panneau.ouvrir(c.nom, genre + " · " + String(c.km).replace(".", ",") + " km", "circuits");
    var infos = [];
    var balisage = libelleBalisage(c);
    if (balisage) infos.push("Balisage : " + balisage);
    if (c.operateur) infos.push(c.operateur);
    if (c.de && c.a) infos.push(c.de + " → " + c.a);
    if (c.km_emprise < c.km - 0.3) infos.push(String(c.km_emprise).replace(".", ",") + " km dans le secteur de la carte");
    if (c.morceaux > 1) infos.push("tracé en " + c.morceaux + " morceaux dans OpenStreetMap");
    if (infos.length) corps.appendChild(el("p", "", infos.join(" · ")));
    if (c.description) corps.appendChild(el("p", "description-site", c.description));
    var principal = c.traces[0];
    ajouterProfil(corps, principal);
    var actions = el("div", "actions");
    actions.appendChild(Panneau.bouton("Suivre ce tracé", function () { suivreTrace(c.nom, principal, c.genre === "pied" ? "pedestrian" : "bicycle"); }, "primaire"));
    actions.appendChild(Panneau.bouton("Exporter en GPX", function () { exporter(c.nom, c.traces, { type: genre, description: genre + " — " + c.source }); }));
    actions.appendChild(Panneau.bouton("Aller au départ", function () { Itineraires.vers({ lon: principal[0][0], lat: principal[0][1], nom: "Départ : " + c.nom }); }));
    actions.appendChild(Panneau.bouton("Retirer de la carte", function () { effacer(); ouvrirPanneau(); }));
    corps.appendChild(actions);
    if (c.site && /^https?:\/\//.test(c.site)) {
      var p = el("p", "note", "");
      var a = document.createElement("a");
      a.href = c.site; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Page du circuit";
      p.appendChild(a);
      corps.appendChild(p);
    }
    corps.appendChild(el("p", "note", "Tracé : © les contributeurs OpenStreetMap (" + c.source + "). Le balisage sur le terrain fait foi."));
    var retour = el("div", "actions");
    retour.appendChild(Panneau.bouton("‹ Tous les circuits", function () { ouvrirPanneau(); }, "lien"));
    corps.appendChild(retour);
  }

  /* Suivi guidé d'un tracé tout fait : départ, arrivée, et la ligne à suivre. */
  function suivreTrace(nom, pts, mode) {
    var d = longueur(pts);
    var vitesse = mode === "bicycle" ? 4.3 : 1.3;
    var it = { mode: mode, moteur: "tracé", distance: Math.round(d), duree: Math.round(d / vitesse), geometrie: pts, nomArrivee: nom, nomDepart: "Départ",
               etapes: [{ instruction: "Départ : " + nom, distance: Math.round(d), duree: Math.round(d / vitesse), lon: pts[0][0], lat: pts[0][1], type: "depart", _idx: 0 },
                        { instruction: "Arrivée", distance: 0, duree: 0, lon: pts[pts.length - 1][0], lat: pts[pts.length - 1][1], type: "arrivee", _idx: pts.length - 1 }] };
    effacer();
    Itineraires.suivre(it);
  }

  function ouvrirBalade(b) {
    var corps = Panneau.ouvrir(b.nom, (b.genre === "velo" ? "Balade à vélo" : "Balade à pied") + " proposée par l'application", "circuits");
    corps.appendChild(el("p", "description-site", b.resume));
    var etat = el("p", "note", "Calcul du tracé sur les chemins…");
    corps.appendChild(etat);
    var ol = el("ol", "etapes"), titreEtapes = el("h3", "", "Étapes");
    b.etapes.forEach(function (e, i) {
      var li = el("li", "", "");
      li.appendChild(el("div", "", e.nom));
      if (e.note) li.appendChild(el("small", "", e.note));
      li.addEventListener("click", function () {
        Carte.allerA(e.lon, e.lat, 16.5);
        if (e.site && window.Sites && Sites.ouvrirParId) Sites.ouvrirParId(e.site);
      });
      ol.appendChild(li);
    });
    calculerBalade(b).then(function (it) {
      if (!Panneau.estOuvert("circuits")) return;
      affiche = { id: b.id, nom: b.nom, couleur: COULEURS.balade, traces: [it.geometrie], haltes: b.etapes };
      redessiner();
      cadrer([it.geometrie]);
      function resume(duree) {
        etat.textContent = Navigation.distanceTexte(it.distance) + " · environ " + Navigation.dureeTexte(duree) + (b.genre === "velo" ? " à vélo" : " de marche") +
          (b.boucle ? " · boucle" : "") + (it.mesures && it.mesures.balise > 200 ? " · " + Navigation.distanceTexte(it.mesures.balise) + " sur sentiers balisés" : "");
      }
      resume(it.duree);
      var blocProfil = corps.insertBefore(el("div", "bloc-profil"), titreEtapes);
      profil(it.geometrie).then(function (p) {
        if (!p) { blocProfil.remove(); return; }
        blocProfil.appendChild(el("p", "note", "Dénivelé : +" + p.dplus + " m / −" + p.dmoins + " m · altitude de " + p.min + " à " + p.max + " m"));
        blocProfil.appendChild(dessinerProfil(p));
        // en montée, on marche moins vite : une heure de plus par 400 m de dénivelé (règle des randonneurs)
        resume(it.duree + p.dplus * (b.genre === "velo" ? 4 : 9));
      }).catch(function () { blocProfil.remove(); });
      var actions = el("div", "actions");
      actions.appendChild(Panneau.bouton("Suivre la balade", function () { effacer(); Itineraires.suivre(it); }, "primaire"));
      actions.appendChild(Panneau.bouton("Exporter en GPX", function () {
        exporter(b.nom, [it.geometrie], { type: b.genre === "velo" ? "vélo" : "randonnée", description: b.resume,
                                         etapes: b.etapes.map(function (e) { return { nom: e.nom, lon: e.lon, lat: e.lat, description: e.note }; }) });
      }));
      actions.appendChild(Panneau.bouton("Aller au départ", function () { Itineraires.vers({ lon: b.etapes[0].lon, lat: b.etapes[0].lat, nom: b.etapes[0].nom }); }));
      actions.appendChild(Panneau.bouton("Retirer de la carte", function () { effacer(); ouvrirPanneau(); }));
      corps.insertBefore(actions, titreEtapes);
    }).catch(function (e) { etat.textContent = "Tracé indisponible : " + e.message; });
    corps.appendChild(titreEtapes);
    corps.appendChild(ol);
    corps.appendChild(el("p", "note", "Balade composée pour cette application : aucun balisage propre sur le terrain. Le tracé suit les chemins connus d'OpenStreetMap ; " +
      "en forêt, vérifiez l'état des sentiers (coupes, chasse)." + (b.source ? " " + b.source : "")));
    var retour = el("div", "actions");
    retour.appendChild(Panneau.bouton("‹ Tous les circuits", function () { ouvrirPanneau(); }, "lien"));
    corps.appendChild(retour);
  }

  function ouvrirPanneau(onglet) {
    var corps = Panneau.ouvrir("Circuits et traces GPX", "", "circuits");
    try { onglet = onglet || localStorage.getItem(CLE_ONGLET) || "balades"; } catch (e) { onglet = onglet || "balades"; }
    var contenu = el("div", "");
    var ONGLETS = [["balades", "Balades de Fameck"], ["pied", "Sentiers balisés"], ["velo", "À vélo"], ["traces", "Mes traces"]];
    corps.appendChild(Panneau.choix(ONGLETS, onglet, function (v) {
      try { localStorage.setItem(CLE_ONGLET, v); } catch (e) { /* mode privé */ }
      remplir(v);
    }));
    corps.appendChild(contenu);

    function remplir(quoi) {
      contenu.textContent = "";
      if (quoi === "traces") {
        var actions = el("div", "actions");
        actions.appendChild(Panneau.bouton(Navigation.traceEnCours() ? "Arrêter l'enregistrement" : "Enregistrer ma trace", function () { Navigation.basculerTrace(); remplir("traces"); }, "primaire"));
        actions.appendChild(Panneau.bouton("Importer un fichier GPX", importer));
        contenu.appendChild(actions);
        contenu.appendChild(el("p", "note", "L'enregistrement relève votre position au fil du déplacement (écran allumé) ; la trace s'exporte en GPX avec altitude et heure de chaque point."));
        Navigation.ajouterSectionTraces(contenu);
        return;
      }
      if (quoi === "pied" && window.Modes && Modes.definirSentiers) {
        contenu.appendChild(Panneau.interrupteur("Afficher tous les sentiers balisés sur la carte", Modes.sentiers(), function (v) { Modes.definirSentiers(v, true); },
          "En tirets rouges, avec le mode « à pied ». Décoché, la carte reste dégagée : choisissez un sentier ci-dessous pour ne voir que lui."));
      }
      var ul = el("ul", "liste");
      contenu.appendChild(ul);
      charger().then(function () {
        if (quoi === "balades") {
          balades.forEach(function (b) {
            ligneCircuit(ul, b.nom, (b.genre === "velo" ? "à vélo" : "à pied") + " · " + b.longueur + " · " + b.etapes.length + " étapes", COULEURS.balade, function () { ouvrirBalade(b); });
          });
          if (!balades.length) { var v = el("li", "vide", "Aucune balade."); v.style.cursor = "default"; ul.appendChild(v); }
          contenu.appendChild(el("p", "note", "Tracés calculés sur l'appareil, sans réseau, exportables en GPX précis (un point par sommet du chemin, altitude comprise)."));
          return;
        }
        var centre = carte.getCenter();
        var liste = circuits.filter(function (c) { return quoi === "velo" ? c.genre !== "pied" : c.genre === "pied"; }).map(function (c) {
          var p = c.traces[0][0], b = c.bbox;
          // distance du centre de la carte au rectangle du circuit : les plus proches d'abord
          var dx = Math.max(b[0] - centre.lng, 0, centre.lng - b[2]) * 72600, dy = Math.max(b[1] - centre.lat, 0, centre.lat - b[3]) * KY;
          return { c: c, d: Math.hypot(dx, dy), p: p };
        }).sort(function (a, b) { return a.d - b.d || b.c.km_emprise - a.c.km_emprise; });
        liste.forEach(function (x) {
          var c = x.c, balisage = libelleBalisage(c);
          ligneCircuit(ul, c.nom, String(c.km).replace(".", ",") + " km" + (balisage ? " · " + balisage : "") + (c.boucle ? " · boucle" : "") +
            (x.d > 300 ? " · à " + Navigation.distanceTexte(x.d) : ""), COULEURS[c.genre] || COULEURS.pied, function () { ouvrirCircuit(c); });
        });
        contenu.appendChild(el("p", "note", liste.length + (quoi === "velo" ? " itinéraires cyclables" : " sentiers") + " balisés relevés dans OpenStreetMap, du plus proche du centre de la carte au plus lointain."));
      });
    }
    remplir(onglet);
  }

  // ---------- recherche ----------
  Recherche.enregistrer({
    nom: "circuits", priorite: 14,
    chercher: function (q, max) {
      var n = Recherche.normaliser(q);
      if (n.length < 3) return Promise.resolve([]);
      return charger().then(function () {
        var generique = /^(circuit|circuits|sentier|sentiers|randonnee|randonnees|balade|balades|gpx|rando)$/.test(n);
        var trouves = [];
        balades.forEach(function (b) {
          if (generique || Recherche.normaliser(b.nom).indexOf(n) !== -1) trouves.push({ libelle: b.nom, detail: "Balade · " + b.longueur, type: "circuit", lon: b.etapes[0].lon, lat: b.etapes[0].lat, score: 7,
                                                                                         action: function () { ouvrirBalade(b); } });
        });
        circuits.forEach(function (c) {
          if (c.norm.indexOf(n) !== -1) trouves.push({ libelle: c.nom, detail: (c.genre === "pied" ? "Sentier balisé" : "Itinéraire cyclable") + " · " + String(c.km).replace(".", ",") + " km", type: "circuit",
                                                      lon: c.traces[0][0][0], lat: c.traces[0][0][1], score: 9, action: function () { ouvrirCircuit(c); } });
        });
        return trouves.slice(0, Math.min(max, 4));
      }).catch(function () { return []; });
    }
  });

  return { ouvrirPanneau: ouvrirPanneau, exporter: exporter, gpx: gpx, importer: importer, profil: profil, ajouterProfil: ajouterProfil,
           densifier: densifier, altitudes: altitudes, effacer: effacer, charger: charger,
           balades: function () { return balades || []; }, circuits: function () { return circuits || []; } };
})();
