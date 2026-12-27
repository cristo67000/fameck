"use strict";
/* Bus et cars : horaires hors ligne, temps réel en ligne, itinéraire en bus.
 *
 * data/bus.json (build/bus.py) reprend les horaires officiels publiés en données
 * ouvertes : réseau urbain TeMo'b (Thionville – Fensch) et cars Fluo Grand Est 57.
 *   arrets   [nom, lon, lat, reseau]                       (une entrée par arrêt, pas par poteau)
 *   lignes   [ref, nom, couleur, couleurTexte, reseau]
 *   services [masque de jours, début, fin, dates ajoutées, dates retirées]   (AAAAMMJJ)
 *   motifs   { l: ligne, s: sens, v: direction, a: [arrêts], p: [[minutes depuis le
 *              départ…]…], c: [[départ en minutes, service, profil]…], t: tracé, k: [sommets] }
 *   traces   polylignes encodées (précision 5)
 *
 * - Prochains départs à un arrêt : calculés sur l'appareil pour le jour et l'heure ;
 *   quand il y a du réseau, les retards annoncés (GTFS-RT TeMo'b) s'y ajoutent.
 * - Itinéraire en bus : algorithme RAPTOR (au plus deux correspondances), marche
 *   d'approche et de correspondance comprise, tracé exact des lignes.
 * Les heures sont celles de Paris ; une course de 24:10 appartient au jour de service
 * de la veille. */
var Bus = (function () {
  var el = Panneau.element;
  var URL_TEMPS_REEL = "https://proxy.transport.data.gouv.fr/resource/fluo-temob-thionville-gtfs-rt";
  var MARCHE_M_MIN = 62;          // mètres par minute à vol d'oiseau (4,7 km/h avec 25 % de détours)
  var RAYON_ACCES = 1100;         // m : arrêts envisagés autour du départ et de l'arrivée
  var RAYON_CORRESPONDANCE = 280; // m : changement d'arrêt à pied
  var CORRESPONDANCE_MIN = 2;     // minutes de battement à chaque montée après la première
  var d = null, chargement = null, ids = null, chargementIds = null;
  var tempsReel = { quand: 0, retards: null, promesse: null };   // retards : { "motif:course": [[rang d'arrêt GTFS, secondes]…] }

  // ---------- données ----------
  function charger() {
    if (d) return Promise.resolve(d);
    if (chargement) return chargement;
    chargement = fetch("data/bus.json").then(function (r) {
      if (!r.ok) throw new Error("bus.json : HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      j.parArret = j.arrets.map(function () { return []; });
      j.motifs.forEach(function (m, im) { m.a.forEach(function (a, r) { j.parArret[a].push([im, r]); }); });
      // grille de voisinage pour les correspondances à pied et l'accès
      j.grille = new Map();
      j.arrets.forEach(function (a, i) {
        var cle = Math.floor(a[1] / 0.004) + ":" + Math.floor(a[2] / 0.003), l = j.grille.get(cle);
        if (l) l.push(i); else j.grille.set(cle, [i]);
      });
      j.voisins = null;
      j.tracesDecodees = {};
      d = j;
      return j;
    }).catch(function (e) { chargement = null; throw e; });
    return chargement;
  }

  function metres(lon1, lat1, lon2, lat2) {
    var kx = 111320 * Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
    return Math.hypot((lon1 - lon2) * kx, (lat1 - lat2) * 110574);
  }
  function arretsAutour(lon, lat, rayon) {
    var cx = Math.floor(lon / 0.004), cy = Math.floor(lat / 0.003), n = Math.ceil(rayon / 290) + 1, trouves = [];
    for (var x = cx - n; x <= cx + n; x++) {
      for (var y = cy - n; y <= cy + n; y++) {
        (d.grille.get(x + ":" + y) || []).forEach(function (i) {
          var a = d.arrets[i], dist = metres(lon, lat, a[1], a[2]);
          if (dist <= rayon) trouves.push([i, dist]);
        });
      }
    }
    return trouves.sort(function (a, b) { return a[1] - b[1]; });
  }
  function voisins() {
    if (d.voisins) return d.voisins;
    d.voisins = d.arrets.map(function (a, i) {
      return arretsAutour(a[1], a[2], RAYON_CORRESPONDANCE).filter(function (v) { return v[0] !== i; })
        .map(function (v) { return [v[0], Math.max(1, Math.ceil(v[1] / MARCHE_M_MIN))]; });
    });
    return d.voisins;
  }

  function decoderTrace(i) {
    if (i < 0 || !d.traces[i]) return null;
    if (d.tracesDecodees[i]) return d.tracesDecodees[i];
    var s = d.traces[i], pts = [], k = 0, lat = 0, lon = 0;
    while (k < s.length) {
      var b, shift = 0, res = 0;
      do { b = s.charCodeAt(k++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += (res & 1) ? ~(res >> 1) : (res >> 1);
      shift = 0; res = 0;
      do { b = s.charCodeAt(k++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lon += (res & 1) ? ~(res >> 1) : (res >> 1);
      pts.push([lon / 1e5, lat / 1e5]);
    }
    d.tracesDecodees[i] = pts;
    return pts;
  }
  /* Tracé du motif entre deux rangs d'arrêt. */
  function traceEntre(m, r1, r2) {
    var pts = decoderTrace(m.t);
    if (pts && m.k && m.k[r2] > m.k[r1]) return pts.slice(m.k[r1], m.k[r2] + 1);
    var sortie = [];
    for (var r = r1; r <= r2; r++) sortie.push([d.arrets[m.a[r]][1], d.arrets[m.a[r]][2]]);
    return sortie;
  }

  // ---------- calendrier ----------
  /* Date et heure de Paris, quel que soit le fuseau de l'appareil. */
  function heureDeParis(date) {
    var f = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    var o = {};
    f.formatToParts(date || new Date()).forEach(function (p) { o[p.type] = p.value; });
    return { a: +o.year, m: +o.month, j: +o.day, minutes: (+o.hour) * 60 + (+o.minute) };
  }
  function entier(o) { return o.a * 10000 + o.m * 100 + o.j; }
  function decaler(o, jours) {
    var t = new Date(Date.UTC(o.a, o.m - 1, o.j + jours, 12));
    return { a: t.getUTCFullYear(), m: t.getUTCMonth() + 1, j: t.getUTCDate(), minutes: o.minutes };
  }
  function jourSemaine(o) { return (new Date(Date.UTC(o.a, o.m - 1, o.j, 12)).getUTCDay() + 6) % 7; }   // 0 = lundi
  var cacheServices = {};
  /* Uint8Array : 1 pour chaque service qui circule ce jour-là. */
  function servicesDu(o) {
    var jour = entier(o);
    if (cacheServices[jour]) return cacheServices[jour];
    var bit = 1 << jourSemaine(o);
    var actifs = new Uint8Array(d.services.length);
    d.services.forEach(function (s, i) {
      var ok = (s[0] & bit) && jour >= s[1] && jour <= s[2] && s[4].indexOf(jour) === -1;
      if (!ok && s[3].indexOf(jour) !== -1) ok = true;
      actifs[i] = ok ? 1 : 0;
    });
    var cles = Object.keys(cacheServices);
    if (cles.length > 12) delete cacheServices[cles[0]];
    cacheServices[jour] = actifs;
    return actifs;
  }
  function dansValidite(o) { var j = entier(o); return j >= +d.valide[0] && j <= +d.valide[1]; }
  function hhmm(minutes) {
    var m = ((Math.round(minutes) % 1440) + 1440) % 1440;
    return Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0");
  }
  function texteDate(o) {
    return new Date(Date.UTC(o.a, o.m - 1, o.j, 12)).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  }

  // ---------- prochains départs ----------
  /* Départs à l'arrêt `a` à partir de `quand` (Date) : { ligne, vers, minutes (depuis
     minuit du jour de service), dans (minutes d'attente), jour, motif, course, rang, terminus }. */
  function departs(a, quand, max, horizon) {
    var maintenant = heureDeParis(quand), sortie = [];
    horizon = horizon || 240;
    [[decaler(maintenant, -1), 1440], [maintenant, 0], [decaler(maintenant, 1), -1440]].forEach(function (jour) {
      var o = jour[0], decalage = jour[1], actifs = servicesDu(o), t0 = maintenant.minutes + decalage;
      if (decalage < 0 && t0 + horizon < 0) return;           // demain : seulement si l'horizon y mène
      d.parArret[a].forEach(function (mr) {
        var m = d.motifs[mr[0]], r = mr[1];
        if (r === m.a.length - 1) return;                      // terminus : personne ne monte
        for (var c = 0; c < m.c.length; c++) {
          var course = m.c[c];
          if (!actifs[course[1]]) continue;
          var t = course[0] + m.p[course[2]][r];
          if (t < t0 || t > t0 + horizon) continue;
          sortie.push({ ligne: m.l, vers: m.v || d.arrets[m.a[m.a.length - 1]][0], minutes: t, dans: t - t0, jour: o, motif: mr[0], course: c, rang: r,
                        terminus: d.arrets[m.a[m.a.length - 1]][0] });
        }
      });
    });
    sortie.sort(function (x, y) { return x.dans - y.dans; });
    // même ligne, même direction, même minute (variantes de parcours) : une seule ligne d'affichage
    var vus = {};
    sortie = sortie.filter(function (s) { var k = s.ligne + "|" + s.vers + "|" + s.dans; if (vus[k]) return false; vus[k] = 1; return true; });
    return max ? sortie.slice(0, max) : sortie;
  }

  // ---------- temps réel (GTFS-RT, facultatif) ----------
  function lecteur(octets) {
    var p = 0;
    return {
      fin: function () { return p >= octets.length; },
      varint: function () {            // jusqu'à 64 bits ; précis jusqu'à 2^53
        var bas = 0, haut = 0, decal = 0, b;
        do {
          b = octets[p++];
          if (decal < 28) bas |= (b & 0x7f) << decal;
          else if (decal === 28) { bas |= (b & 0x0f) << 28; haut |= (b & 0x7f) >> 4; }
          else haut |= (b & 0x7f) << (decal - 32);
          decal += 7;
        } while (b & 0x80);
        return { bas: bas >>> 0, haut: haut >>> 0 };
      },
      champ: function () {
        var cle = this.varint().bas, numero = cle >>> 3, type = cle & 7, valeur = null;
        if (type === 0) valeur = this.varint();
        else if (type === 2) { var n = this.varint().bas; valeur = octets.subarray(p, p + n); p += n; }
        else if (type === 5) p += 4;
        else if (type === 1) p += 8;
        else throw new Error("GTFS-RT : type de champ inattendu");
        return { n: numero, t: type, v: valeur };
      }
    };
  }
  function decoderTempsReel(tampon) {
    var texte = new TextDecoder(), parCourse = {};
    var flux = lecteur(new Uint8Array(tampon));
    while (!flux.fin()) {
      var c = flux.champ();
      if (c.n !== 2 || c.t !== 2) continue;                    // FeedEntity
      var entite = lecteur(c.v);
      while (!entite.fin()) {
        var ce = entite.champ();
        if (ce.n !== 3 || ce.t !== 2) continue;                // TripUpdate
        var maj = lecteur(ce.v), course = "", arrets = [];
        while (!maj.fin()) {
          var cm = maj.champ();
          if (cm.n === 1 && cm.t === 2) {                      // TripDescriptor
            var desc = lecteur(cm.v);
            while (!desc.fin()) { var cd = desc.champ(); if (cd.n === 1 && cd.t === 2) course = texte.decode(cd.v); }
          } else if (cm.n === 2 && cm.t === 2) {               // StopTimeUpdate
            var stu = lecteur(cm.v), rang = 0, retard = null;
            while (!stu.fin()) {
              var cs = stu.champ();
              if (cs.n === 1 && cs.t === 0) rang = cs.v.bas;
              else if ((cs.n === 2 || cs.n === 3) && cs.t === 2) {
                var ev = lecteur(cs.v);
                while (!ev.fin()) { var cv = ev.champ(); if (cv.n === 1 && cv.t === 0) retard = cv.v.bas | 0; }   // int32 signé
              }
            }
            if (retard !== null) arrets.push([rang, retard]);
          }
        }
        if (course && arrets.length) parCourse[course] = arrets.sort(function (x, y) { return x[0] - y[0]; });
      }
    }
    return parCourse;
  }
  function chargerIds() {
    if (ids) return Promise.resolve(ids);
    if (chargementIds) return chargementIds;
    chargementIds = fetch("data/bus-courses.json").then(function (r) { return r.json(); }).then(function (j) {
      ids = {};
      j.forEach(function (liste, im) { liste.forEach(function (id, ic) { ids[id] = im + ":" + ic; }); });
      return ids;
    }).catch(function (e) { chargementIds = null; throw e; });
    return chargementIds;
  }
  /* Retards annoncés, relus au plus toutes les 30 secondes. Rend null hors ligne. */
  function lireTempsReel() {
    if (navigator.onLine === false || (window.Carte && Carte.reglage("enLigne") === false)) return Promise.resolve(null);
    if (tempsReel.retards && Date.now() - tempsReel.quand < 30000) return Promise.resolve(tempsReel.retards);
    if (tempsReel.promesse) return tempsReel.promesse;
    tempsReel.promesse = Promise.all([chargerIds(), fetch(URL_TEMPS_REEL, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("temps réel : HTTP " + r.status);
      return r.arrayBuffer();
    })]).then(function (res) {
      var parCourse = decoderTempsReel(res[1]), retards = {}, n = 0;
      Object.keys(parCourse).forEach(function (id) { if (res[0][id]) { retards[res[0][id]] = parCourse[id]; n++; } });
      tempsReel = { quand: Date.now(), retards: retards, promesse: null, suivies: n };
      return retards;
    }).catch(function () { tempsReel.promesse = null; return null; });
    return tempsReel.promesse;
  }
  /* Retard (secondes) d'une course à un rang d'arrêt, ou null si rien n'est annoncé. */
  function retardDe(retards, motif, course, rang) {
    var liste = retards && retards[motif + ":" + course];
    if (!liste) return null;
    var r = liste[0][1];
    for (var i = 0; i < liste.length && liste[i][0] <= rang + 1; i++) r = liste[i][1];
    return r;
  }

  // ---------- affichage ----------
  function badge(ligne) {
    var l = d.lignes[ligne], b = el("span", "badge", l[0]);
    b.style.background = l[2];
    b.style.color = l[3];
    return b;
  }
  function nomReseau(cle) { return cle === "temob" ? "TeMo'b" : cle === "fluo57" ? "Fluo Grand Est 57" : cle; }

  /* Bloc « Prochains départs » d'un arrêt, ajouté à sa fiche (transports.js). */
  function ajouterDeparts(corps, a) {
    var bloc = el("div", "departs");
    corps.appendChild(bloc);
    var minuterie = null;
    function remplir() {
      if (!document.contains(bloc)) { clearInterval(minuterie); return; }
      charger().then(function () { return lireTempsReel(); }).then(function (retards) {
        var maintenant = heureDeParis();
        bloc.textContent = "";
        bloc.appendChild(el("h3", "", "Prochains départs"));
        if (!dansValidite(maintenant)) {
          bloc.appendChild(el("p", "note alerte", "Les horaires embarqués couvrent du " + dateLisible(d.valide[0]) + " au " + dateLisible(d.valide[1]) +
            " : ils ne valent plus pour aujourd'hui. Mettez-les à jour (Plus › En ligne)."));
          return;
        }
        var liste = departs(a, new Date(), 14, 300);
        if (!liste.length) {
          var demain = departs(a, new Date(Date.now() + 86400000), 1, 1440);
          bloc.appendChild(el("p", "note", "Plus aucun départ d'ici 5 heures." + (jourSemaine(maintenant) === 6 ? " Beaucoup de lignes ne circulent pas le dimanche." : "") +
            (demain.length ? "" : "")));
        } else {
          var ul = el("ul", "liste departs-liste");
          liste.forEach(function (x) {
            var li = document.createElement("li");
            li.appendChild(badge(x.ligne));
            var texte = el("div", "texte");
            texte.appendChild(el("div", "", "vers " + x.vers));
            var retard = retardDe(retards, x.motif, x.course, x.rang);
            var detail = hhmm(x.minutes);
            if (retard !== null) detail += Math.abs(retard) < 60 ? " · à l'heure" : retard > 0 ? " · retard " + Math.round(retard / 60) + " min" : " · avance " + Math.round(-retard / 60) + " min";
            var petit = el("small", retard !== null && retard >= 120 ? "retard" : "", detail);
            texte.appendChild(petit);
            li.appendChild(texte);
            var attente = x.dans + (retard ? Math.round(retard / 60) : 0);
            li.appendChild(el("span", "distance", attente <= 0 ? "à l'arrêt" : attente < 60 ? attente + " min" : Math.floor(attente / 60) + " h " + String(attente % 60).padStart(2, "0")));
            li.addEventListener("click", function () { ouvrirCourse(x.motif, x.course, x.jour, x.rang); });
            ul.appendChild(li);
          });
          bloc.appendChild(ul);
        }
        var actions = el("div", "actions");
        actions.appendChild(Panneau.bouton("Tous les horaires de l'arrêt", function () { ouvrirHorairesArret(a); }));
        bloc.appendChild(actions);
        bloc.appendChild(el("p", "note", "Horaires officiels au " + dateLisible(d.maj.replace(/-/g, "")) +
          (retards ? " · temps réel TeMo'b reçu à " + new Date(tempsReel.quand).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : " · horaires théoriques (pas de temps réel sans réseau)") + "."));
      }).catch(function (e) { bloc.textContent = ""; bloc.appendChild(el("p", "note", "Horaires indisponibles : " + e.message)); });
    }
    remplir();
    minuterie = setInterval(remplir, 30000);
  }
  function dateLisible(aaaammjj) {
    var s = String(aaaammjj);
    return new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), 12)).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }

  /* Fiche horaire d'un arrêt pour un jour donné : par ligne et direction, tous les passages. */
  function ouvrirHorairesArret(a, decalageJours) {
    charger().then(function () {
      decalageJours = decalageJours || 0;
      var jour = decaler(heureDeParis(), decalageJours), actifs = servicesDu(jour), arret = d.arrets[a];
      var corps = Panneau.ouvrir(arret[0], "Horaires · " + texteDate(jour), "horaires-bus");
      var nav = el("div", "actions");
      nav.appendChild(Panneau.bouton("‹ Veille", function () { ouvrirHorairesArret(a, decalageJours - 1); }));
      if (decalageJours) nav.appendChild(Panneau.bouton("Aujourd'hui", function () { ouvrirHorairesArret(a, 0); }));
      nav.appendChild(Panneau.bouton("Lendemain ›", function () { ouvrirHorairesArret(a, decalageJours + 1); }));
      corps.appendChild(nav);
      if (!dansValidite(jour)) corps.appendChild(el("p", "note alerte", "Hors de la période couverte par les horaires embarqués (" + dateLisible(d.valide[0]) + " – " + dateLisible(d.valide[1]) + ")."));
      var groupes = {};
      d.parArret[a].forEach(function (mr) {
        var m = d.motifs[mr[0]], r = mr[1];
        if (r === m.a.length - 1) return;
        var cle = m.l + "|" + (m.v || d.arrets[m.a[m.a.length - 1]][0]);
        m.c.forEach(function (course, c) {
          if (!actifs[course[1]]) return;
          (groupes[cle] = groupes[cle] || []).push({ t: course[0] + m.p[course[2]][r], motif: mr[0], course: c, rang: r });
        });
      });
      var cles = Object.keys(groupes).sort(function (x, y) { return d.lignes[+x.split("|")[0]][0].localeCompare(d.lignes[+y.split("|")[0]][0], "fr", { numeric: true }); });
      if (!cles.length) corps.appendChild(el("p", "", "Aucun passage ce jour-là."));
      cles.forEach(function (cle) {
        var ligne = +cle.split("|")[0], vers = cle.split("|")[1];
        var titre = el("p", "ligne-titre", "");
        titre.appendChild(badge(ligne));
        titre.appendChild(document.createTextNode(" vers " + vers));
        corps.appendChild(titre);
        var grille = el("div", "grille-horaires");
        var passages = groupes[cle].sort(function (x, y) { return x.t - y.t; });
        var vus = {};
        passages.forEach(function (p) {
          if (vus[p.t]) return;
          vus[p.t] = 1;
          var b = Panneau.bouton(hhmm(p.t).replace(" h ", ":"), function () { ouvrirCourse(p.motif, p.course, jour, p.rang); }, "heure");
          grille.appendChild(b);
        });
        corps.appendChild(grille);
      });
      corps.appendChild(el("p", "note", "Touchez une heure pour voir le trajet de ce bus. Réseau " + nomReseau(arret[3]) + " — horaires officiels (transport.data.gouv.fr), valables du " +
        dateLisible(d.valide[0]) + " au " + dateLisible(d.valide[1]) + "."));
    });
  }

  // ---------- trajet d'un bus, tracé sur la carte ----------
  var carte = Carte.instance();
  var traceAffichee = null;
  function geojsonTrace() {
    if (!traceAffichee) return { type: "FeatureCollection", features: [] };
    var feats = [{ type: "Feature", properties: { couleur: traceAffichee.couleur }, geometry: { type: "LineString", coordinates: traceAffichee.pts } }];
    traceAffichee.arrets.forEach(function (a) { feats.push({ type: "Feature", properties: { couleur: traceAffichee.couleur }, geometry: { type: "Point", coordinates: a } }); });
    return { type: "FeatureCollection", features: feats };
  }
  Carte.surStyle(function (m) {
    if (m.getSource("bus-trajet")) return;
    var avant = m.getLayer("lieux-halo") ? "lieux-halo" : undefined;
    m.addSource("bus-trajet", { type: "geojson", data: geojsonTrace() });
    m.addLayer({ id: "bus-trajet-bord", type: "line", source: "bus-trajet", filter: ["==", "$type", "LineString"], layout: { "line-cap": "round", "line-join": "round" },
                 paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 } }, avant);
    m.addLayer({ id: "bus-trajet-ligne", type: "line", source: "bus-trajet", filter: ["==", "$type", "LineString"], layout: { "line-cap": "round", "line-join": "round" },
                 paint: { "line-color": ["get", "couleur"], "line-width": 5 } }, avant);
    m.addLayer({ id: "bus-trajet-arrets", type: "circle", source: "bus-trajet", filter: ["==", "$type", "Point"], minzoom: 11,
                 paint: { "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": ["get", "couleur"], "circle-stroke-width": 2 } }, avant);
  });
  function montrerTrace(m, r1, r2) {
    var pts = traceEntre(m, r1, r2), arrets = [];
    for (var r = r1; r <= r2; r++) arrets.push([d.arrets[m.a[r]][1], d.arrets[m.a[r]][2]]);
    traceAffichee = { couleur: d.lignes[m.l][2], pts: pts, arrets: arrets };
    var s = carte.getSource("bus-trajet");
    if (s) s.setData(geojsonTrace());
    var lons = pts.map(function (p) { return p[0]; }), lats = pts.map(function (p) { return p[1]; });
    carte.fitBounds([[Math.min.apply(null, lons), Math.min.apply(null, lats)], [Math.max.apply(null, lons), Math.max.apply(null, lats)]],
                    { padding: { top: 80, bottom: 100, left: 40, right: window.innerWidth > 640 ? 460 : 40 }, duration: 800, maxZoom: 15.5 });
  }
  function effacerTrace() { traceAffichee = null; var s = carte.getSource("bus-trajet"); if (s) s.setData(geojsonTrace()); }
  Panneau.surFermeture(function (id) { if (id === "course-bus" || id === "ligne-bus") effacerTrace(); });

  function ouvrirCourse(im, ic, jour, rangDepart) {
    charger().then(function () {
      var m = d.motifs[im], course = m.c[ic], profil = m.p[course[2]], l = d.lignes[m.l];
      var corps = Panneau.ouvrir("Ligne " + l[0] + " vers " + (m.v || d.arrets[m.a[m.a.length - 1]][0]), nomReseau(l[4]) + " · " + texteDate(jour), "course-bus");
      montrerTrace(m, 0, m.a.length - 1);
      var retards = tempsReel.retards;
      var ol = el("ol", "etapes arrets-course");
      m.a.forEach(function (a, r) {
        var li = el("li", r === rangDepart ? "ici" : "", "");
        var retard = retardDe(retards, im, ic, r);
        li.appendChild(el("div", "", hhmm(course[0] + profil[r]) + "  " + d.arrets[a][0]));
        if (retard !== null && Math.abs(retard) >= 60) li.appendChild(el("small", "retard", (retard > 0 ? "retard annoncé " : "avance annoncée ") + Math.round(Math.abs(retard) / 60) + " min"));
        li.addEventListener("click", function () { Carte.allerA(d.arrets[a][1], d.arrets[a][2], 16.5); });
        ol.appendChild(li);
      });
      corps.appendChild(ol);
      var actions = el("div", "actions");
      actions.appendChild(Panneau.bouton("Toute la ligne " + l[0], function () { ouvrirLigne(m.l); }));
      corps.appendChild(actions);
      corps.appendChild(el("p", "note", l[1] ? l[1] + "." : ""));
    });
  }

  /* Fiche d'une ligne : ses directions, et pour chacune le parcours le plus fréquent. */
  function ouvrirLigne(il) {
    charger().then(function () {
      var l = d.lignes[il], jour = heureDeParis(), actifs = servicesDu(jour);
      var corps = Panneau.ouvrir("Ligne " + l[0], nomReseau(l[4]), "ligne-bus");
      if (l[1]) corps.appendChild(el("p", "", l[1]));
      var parSens = {};
      d.motifs.forEach(function (m, im) {
        if (m.l !== il) return;
        var cle = m.v || d.arrets[m.a[m.a.length - 1]][0];
        var n = m.c.filter(function (c) { return actifs[c[1]]; }).length;
        var g = parSens[cle] = parSens[cle] || { motif: im, courses: 0, max: -1, premier: Infinity, dernier: -Infinity };
        g.courses += n;
        if (m.c.length > g.max) { g.max = m.c.length; g.motif = im; }
        m.c.forEach(function (c) { if (actifs[c[1]]) { g.premier = Math.min(g.premier, c[0]); g.dernier = Math.max(g.dernier, c[0]); } });
      });
      var premier = true;
      Object.keys(parSens).sort().forEach(function (cle) {
        var g = parSens[cle], m = d.motifs[g.motif];
        var titre = el("h3", "", "Vers " + cle);
        corps.appendChild(titre);
        corps.appendChild(el("p", "note", g.courses ? g.courses + " départ" + (g.courses > 1 ? "s" : "") + " aujourd'hui, de " + hhmm(g.premier) + " à " + hhmm(g.dernier) + " au départ du terminus."
          : "Ne circule pas aujourd'hui (" + texteDate(jour) + ")."));
        var ul = el("ul", "arrets-ligne");
        m.a.forEach(function (a) {
          var li = el("li");
          li.appendChild(Panneau.bouton(d.arrets[a][0], function () {
            Carte.allerA(d.arrets[a][1], d.arrets[a][2], 16); Carte.marquer(d.arrets[a][1], d.arrets[a][2]);
            if (window.Transports) Transports.ouvrirFicheArretBus(a);
          }, "lien"));
          ul.appendChild(li);
        });
        corps.appendChild(ul);
        if (premier) { montrerTrace(m, 0, m.a.length - 1); premier = false; }
      });
      corps.appendChild(el("p", "note", "Parcours le plus fréquent de chaque direction ; certaines courses desservent d'autres arrêts. Horaires officiels " + nomReseau(l[4]) + "."));
    });
  }

  // ---------- itinéraire en bus (RAPTOR) ----------
  function minutesMarche(m) { return Math.max(1, Math.ceil(m / MARCHE_M_MIN)); }

  /* Première course du motif qu'on peut prendre au rang r à partir de l'instant t. */
  function premiereCourse(m, r, t, actifs) {
    var meilleure = -1, tmin = Infinity;
    for (var c = 0; c < m.c.length; c++) {
      var course = m.c[c];
      if (!actifs[course[1]]) continue;
      var passage = course[0] + m.p[course[2]][r];
      if (passage >= t && passage < tmin) { tmin = passage; meilleure = c; }
      if (course[0] > tmin) break;                 // triées par heure de départ du terminus
    }
    return meilleure;
  }

  function chercher(depart, arrivee, jour, t0) {
    var actifs = servicesDu(jour), N = d.arrets.length, K = 3;
    var sources = arretsAutour(depart.lon, depart.lat, RAYON_ACCES).slice(0, 14);
    var cibles = arretsAutour(arrivee.lon, arrivee.lat, RAYON_ACCES).slice(0, 14);
    if (!sources.length) throw new Error("aucun arrêt de bus à moins de " + RAYON_ACCES + " m du départ");
    if (!cibles.length) throw new Error("aucun arrêt de bus à moins de " + RAYON_ACCES + " m de l'arrivée");
    var sortieCible = new Float64Array(N).fill(Infinity);
    cibles.forEach(function (c) { sortieCible[c[0]] = minutesMarche(c[1]); });
    var meilleur = new Float64Array(N).fill(Infinity);
    var tau = [new Float64Array(N).fill(Infinity)], parent = [new Array(N)];
    var marques = new Set(), vois = voisins();
    sources.forEach(function (s) {
      var t = t0 + minutesMarche(s[1]);
      if (t < tau[0][s[0]]) { tau[0][s[0]] = t; meilleur[s[0]] = t; parent[0][s[0]] = { acces: s[1] }; marques.add(s[0]); }
    });
    var arriveeMin = Infinity, fin = null;
    for (var k = 1; k <= K; k++) {
      tau[k] = new Float64Array(N).fill(Infinity);
      parent[k] = new Array(N);
      var file = new Map();
      marques.forEach(function (s) {
        d.parArret[s].forEach(function (mr) { var r = file.get(mr[0]); if (r === undefined || mr[1] < r) file.set(mr[0], mr[1]); });
      });
      var suivants = new Set();
      file.forEach(function (r0, im) {
        var m = d.motifs[im], course = -1, monte = -1;
        for (var r = r0; r < m.a.length; r++) {
          var s = m.a[r];
          if (course !== -1) {
            var t = m.c[course][0] + m.p[m.c[course][2]][r];
            if (t < meilleur[s] && t < arriveeMin) {
              tau[k][s] = t; meilleur[s] = t;
              parent[k][s] = { motif: im, course: course, de: monte, a: r };
              suivants.add(s);
            }
          }
          var avant = tau[k - 1][s];
          if (isFinite(avant)) {
            var pret = avant + (k > 1 ? CORRESPONDANCE_MIN : 0);
            if (course === -1 || pret <= m.c[course][0] + m.p[m.c[course][2]][r]) {
              var c2 = premiereCourse(m, r, pret, actifs);
              if (c2 !== -1 && (course === -1 || m.c[c2][0] + m.p[m.c[c2][2]][r] < m.c[course][0] + m.p[m.c[course][2]][r])) { course = c2; monte = r; }
            }
          }
        }
      });
      // correspondances à pied
      Array.from(suivants).forEach(function (s) {
        vois[s].forEach(function (v) {
          var t = tau[k][s] + v[1];
          if (t < meilleur[v[0]]) { tau[k][v[0]] = t; meilleur[v[0]] = t; parent[k][v[0]] = { marche: s, minutes: v[1] }; suivants.add(v[0]); }
        });
      });
      suivants.forEach(function (s) {
        if (isFinite(sortieCible[s]) && tau[k][s] + sortieCible[s] < arriveeMin) { arriveeMin = tau[k][s] + sortieCible[s]; fin = { k: k, s: s }; }
      });
      marques = suivants;
      if (!marques.size) break;
    }
    if (!fin) return null;
    // remontée des trajets
    var troncons = [], k2 = fin.k, s2 = fin.s;
    while (k2 > 0) {
      var p = parent[k2][s2];
      if (p.marche !== undefined) { troncons.unshift({ type: "marche", de: p.marche, a: s2, minutes: p.minutes }); s2 = p.marche; continue; }
      var m2 = d.motifs[p.motif], c = m2.c[p.course];
      troncons.unshift({ type: "bus", motif: p.motif, course: p.course, rangDe: p.de, rangA: p.a, de: m2.a[p.de], a: s2,
                         depart: c[0] + m2.p[c[2]][p.de], arrivee: c[0] + m2.p[c[2]][p.a] });
      s2 = m2.a[p.de];
      k2--;
    }
    var acces = parent[0][s2];
    return { troncons: troncons, premier: s2, accesM: acces ? acces.acces : 0, dernier: fin.s, sortieM: (cibles.filter(function (c) { return c[0] === fin.s; })[0] || [0, 0])[1], arrivee: arriveeMin };
  }

  /* Tracé à pied entre deux points : sur le réseau si le graphe est chargé, sinon en ligne droite. */
  function marche(de, vers) {
    if (window.Routage && Routage.pret()) {
      try {
        var it = Routage.calculer(de, vers, { profil: "court" });
        return { geometrie: it.geometrie, distance: it.distance + it.approche + it.finale, duree: it.duree, etapes: it.etapes };
      } catch (e) { /* hors réseau : ligne droite */ }
    }
    var dist = metres(de.lon, de.lat, vers.lon, vers.lat);
    return { geometrie: [[de.lon, de.lat], [vers.lon, vers.lat]], distance: Math.round(dist * 1.25), duree: Math.round(dist / MARCHE_M_MIN * 60), etapes: [] };
  }

  /* Itinéraire en bus de `depart` à `arrivee` ({ lon, lat, nom }) à partir de `quand` (Date). */
  function itineraire(depart, arrivee, quand) {
    var graphe = window.Routage ? Routage.charger().catch(function () {}) : Promise.resolve();
    return Promise.all([charger(), graphe]).then(function () {
      var maintenant = heureDeParis(quand || new Date());
      if (!dansValidite(maintenant)) throw new Error("les horaires embarqués ne couvrent pas cette date (" + dateLisible(d.valide[0]) + " – " + dateLisible(d.valide[1]) + ") : mettez-les à jour (Plus › En ligne)");
      var res = chercher(depart, arrivee, maintenant, maintenant.minutes), jour = maintenant, lendemain = false;
      if (!res) {
        jour = decaler(maintenant, 1);
        res = chercher(depart, arrivee, jour, 240);     // premiers bus du lendemain (à partir de 4 h)
        lendemain = true;
      }
      if (!res) throw new Error("aucun trajet en bus trouvé, ni aujourd'hui ni demain (au plus deux correspondances, " + RAYON_ACCES + " m de marche au départ et à l'arrivée)");
      return assembler(depart, arrivee, res, jour, lendemain, maintenant);
    });
  }

  function point(a) { return { lon: d.arrets[a][1], lat: d.arrets[a][2], nom: d.arrets[a][0] }; }

  function assembler(depart, arrivee, res, jour, lendemain, maintenant) {
    var troncons = [], etapes = [], geometrie = [], distance = 0;
    function ajouter(t) {
      t.debut = geometrie.length ? geometrie.length - 1 : 0;
      t.geometrie.forEach(function (p, i) { if (i === 0 && geometrie.length) return; geometrie.push(p); });
      troncons.push(t);
      distance += t.distance || 0;
    }
    var premierBus = res.troncons.filter(function (t) { return t.type === "bus"; })[0];
    // marche d'approche : on part juste à temps pour le premier bus
    var approche = marche(depart, point(res.premier));
    var minutesApproche = Math.max(1, Math.round(approche.duree / 60));
    var heureDepart = premierBus.depart - minutesApproche - 1;
    ajouter({ type: "marche", geometrie: approche.geometrie, distance: approche.distance, minutes: minutesApproche, de: depart.nom || "Départ", a: d.arrets[res.premier][0] });
    etapes.push({ instruction: "Partir à " + hhmm(heureDepart) + " : marcher jusqu'à l'arrêt " + d.arrets[res.premier][0], distance: approche.distance, duree: approche.duree,
                  lon: depart.lon, lat: depart.lat, type: "depart", _idx: 0 });
    res.troncons.forEach(function (t) {
      if (t.type === "marche") {
        var w = marche(point(t.de), point(t.a));
        ajouter({ type: "marche", geometrie: w.geometrie, distance: w.distance, minutes: t.minutes, de: d.arrets[t.de][0], a: d.arrets[t.a][0] });
        etapes.push({ instruction: "Correspondance à pied jusqu'à l'arrêt " + d.arrets[t.a][0], distance: w.distance, duree: w.duree, lon: d.arrets[t.de][1], lat: d.arrets[t.de][2],
                      type: "correspondance", _idx: troncons[troncons.length - 1].debut });
        return;
      }
      var m = d.motifs[t.motif], l = d.lignes[m.l], pts = traceEntre(m, t.rangDe, t.rangA);
      var dist = 0;
      for (var i = 1; i < pts.length; i++) dist += metres(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      ajouter({ type: "bus", geometrie: pts, distance: Math.round(dist), ligne: l[0], couleur: l[2], couleurTexte: l[3], reseau: nomReseau(l[4]), vers: m.v || d.arrets[m.a[m.a.length - 1]][0],
                de: d.arrets[t.de][0], a: d.arrets[t.a][0], depart: t.depart, arrivee: t.arrivee, arrets: t.rangA - t.rangDe, motif: t.motif, course: t.course, rangDe: t.rangDe, rangA: t.rangA });
      etapes.push({ instruction: hhmm(t.depart) + " — bus " + l[0] + " vers " + (m.v || "") + ", à l'arrêt " + d.arrets[t.de][0], distance: Math.round(dist), duree: (t.arrivee - t.depart) * 60,
                    lon: d.arrets[t.de][1], lat: d.arrets[t.de][2], type: "bus", _idx: troncons[troncons.length - 1].debut });
      etapes.push({ instruction: hhmm(t.arrivee) + " — descendre à " + d.arrets[t.a][0] + " (" + (t.rangA - t.rangDe) + " arrêt" + (t.rangA - t.rangDe > 1 ? "s" : "") + ")", distance: 0, duree: 0,
                    lon: d.arrets[t.a][1], lat: d.arrets[t.a][2], type: "descente", _idx: geometrie.length - 1 });
    });
    var dernierBus = res.troncons.filter(function (t) { return t.type === "bus"; }).pop();
    var sortie = marche(point(res.dernier), arrivee);
    var minutesSortie = Math.max(1, Math.round(sortie.duree / 60));
    var dernierArret = res.troncons[res.troncons.length - 1];
    var heureFinBus = dernierArret.type === "bus" ? dernierArret.arrivee : dernierBus.arrivee + dernierArret.minutes;
    ajouter({ type: "marche", geometrie: sortie.geometrie, distance: sortie.distance, minutes: minutesSortie, de: d.arrets[res.dernier][0], a: arrivee.nom || "Arrivée" });
    etapes.push({ instruction: "Marcher jusqu'à " + (arrivee.nom || "l'arrivée"), distance: sortie.distance, duree: sortie.duree, lon: d.arrets[res.dernier][1], lat: d.arrets[res.dernier][2],
                  type: "marche", _idx: troncons[troncons.length - 1].debut });
    var heureArrivee = heureFinBus + minutesSortie;
    etapes.push({ instruction: "Arrivée à " + hhmm(heureArrivee) + (arrivee.nom ? " : " + arrivee.nom : ""), distance: 0, duree: 0, lon: arrivee.lon, lat: arrivee.lat, type: "arrivee", _idx: geometrie.length - 1 });
    var correspondances = res.troncons.filter(function (t) { return t.type === "bus"; }).length - 1;
    return {
      mode: "bus", moteur: "horaires officiels, sur l'appareil", distance: Math.round(distance), duree: (heureArrivee - heureDepart) * 60,
      geometrie: geometrie, etapes: etapes, troncons: troncons, heureDepart: heureDepart, heureArrivee: heureArrivee, jour: jour, lendemain: lendemain,
      attente: lendemain ? null : Math.max(0, heureDepart - maintenant.minutes), correspondances: correspondances,
      marche: troncons.filter(function (t) { return t.type === "marche"; }).reduce(function (s, t) { return s + (t.distance || 0); }, 0),
      resume: "Départ " + hhmm(heureDepart) + (lendemain ? " (" + texteDate(jour) + ")" : "") + ", arrivée " + hhmm(heureArrivee) + " · " +
        (correspondances ? correspondances + " correspondance" + (correspondances > 1 ? "s" : "") : "direct") + " · bus " +
        troncons.filter(function (t) { return t.type === "bus"; }).map(function (t) { return t.ligne; }).join(" → ")
    };
  }

  /* Détail des tronçons d'un itinéraire en bus, pour le volet Itinéraire. */
  function decrire(conteneur, it) {
    var ul = el("ul", "liste troncons-bus");
    it.troncons.forEach(function (t) {
      var li = document.createElement("li");
      if (t.type === "bus") {
        var b = el("span", "badge", t.ligne);
        b.style.background = t.couleur; b.style.color = t.couleurTexte;
        li.appendChild(b);
        var texte = el("div", "texte");
        texte.appendChild(el("div", "", hhmm(t.depart) + " " + t.de + " → " + hhmm(t.arrivee) + " " + t.a));
        texte.appendChild(el("small", "", "vers " + t.vers + " · " + t.arrets + " arrêt" + (t.arrets > 1 ? "s" : "") + " · " + (t.arrivee - t.depart) + " min · " + t.reseau));
        li.appendChild(texte);
        li.addEventListener("click", function () { ouvrirCourse(t.motif, t.course, it.jour, t.rangDe); });
      } else {
        li.appendChild(el("span", "badge marche", "🚶"));
        var tm = el("div", "texte");
        tm.appendChild(el("div", "", t.de + " → " + t.a));
        tm.appendChild(el("small", "", "à pied · " + Navigation.distanceTexte(t.distance) + " · " + t.minutes + " min"));
        li.appendChild(tm);
        li.style.cursor = "default";
      }
      ul.appendChild(li);
    });
    conteneur.appendChild(ul);
  }

  /* Résumé de l'état des données, pour le volet « En ligne ». */
  function etat() {
    return charger().then(function () {
      return { maj: d.maj, valide: d.valide, sources: d.sources, arrets: d.arrets.length, lignes: d.lignes.length,
               courses: d.motifs.reduce(function (s, m) { return s + m.c.length; }, 0), tempsReel: tempsReel.quand ? { quand: tempsReel.quand, suivies: tempsReel.suivies } : null,
               valideAujourdhui: dansValidite(heureDeParis()) };
    });
  }
  function recharger() { d = null; chargement = null; ids = null; chargementIds = null; cacheServices = {}; tempsReel = { quand: 0, retards: null, promesse: null }; return charger(); }

  return { charger: charger, departs: departs, ajouterDeparts: ajouterDeparts, ouvrirHorairesArret: ouvrirHorairesArret, ouvrirLigne: ouvrirLigne, ouvrirCourse: ouvrirCourse,
           itineraire: itineraire, decrire: decrire, lireTempsReel: lireTempsReel, etat: etat, recharger: recharger, hhmm: hhmm, heureDeParis: heureDeParis,
           dateLisible: dateLisible, indexLigne: function (ref, reseau) { if (!d) return -1; for (var i = 0; i < d.lignes.length; i++) if (d.lignes[i][0] === ref && (!reseau || d.lignes[i][4] === reseau)) return i; return -1; } };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Bus;
