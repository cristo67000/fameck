"use strict";
/* Itinéraires calculés sur l'appareil, sans réseau : à pied, à vélo, en voiture.
 *
 * Le graphe (data/graphe.bin, build/reseau.py) est précaché avec l'application :
 * carrefours, tronçons avec leur tracé, leur nom et leurs attributs OpenStreetMap
 * (escalier, revêtement, éclairage, parc… ; sens uniques, classe de route, vitesse,
 * aménagement cyclable, balisage). Recherche A* du départ à l'arrivée, tous deux
 * accrochés au tronçon praticable le plus proche. Options (`mode` : "pied" par
 * défaut, "velo", "voiture") :
 *
 *   pied     profil « court » (la distance) ou « agreable » (chemins, parcs, sentiers
 *            balisés d'abord) ; sansEscaliers, eviterPaves, eclaire ; zones à contourner ;
 *   velo     profil « direct » ou « tranquille » (pistes, voies vertes et petites rues
 *            d'abord, grands axes pénalisés) ; eviterNonRevetu ; sens uniques respectés ;
 *   voiture  le plus rapide (vitesses par classe de route ou vitesse signalée), sens
 *            uniques respectés ; sansAutoroute.
 *
 * Les interdictions de tourner ne sont pas connues du graphe : c'est un itinéraire
 * indicatif. Ce fichier ne touche ni à la carte ni au DOM : il se teste tel quel
 * sous Node (build/test_routage.mjs). */
var Routage = (function () {
  var URL_GRAPHE = "data/graphe.bin";
  var KY = 111320;
  var VITESSE = 1.3;             // m/s à pied, soit 4,7 km/h
  var VITESSE_ESCALIER = 0.55;
  var VITESSE_VELO = 4.3;        // m/s, soit 15,5 km/h
  var RAYON_ACCROCHE = 250;      // m : au-delà, le point est hors du réseau connu
  var CELL_LON = 0.0008, CELL_LAT = 0.0005;   // ≈ 58 m × 55 m à Fameck
  var FACTEUR_ZONE = 6;
  var ESCALIER = 1;
  var GIRATOIRE = 1 << 15;
  // km/h par classe de route (bits 0-3 de `modes`) quand aucune vitesse n'est signalée
  var KMH_AUTO = [108, 88, 62, 52, 44, 38, 26, 12, 12, 10, 0, 0, 0, 45];
  var g = null, chargement = null;
  var tablesFacteurs = {}, tablesPoids = {}, zonesMarquees = {};

  // ---------- lecture du graphe ----------
  function decoder(tampon) {
    var octets = new Uint8Array(tampon);
    var magie = "FKGRP2\n\0";
    for (var i = 0; i < magie.length; i++) if (octets[i] !== magie.charCodeAt(i)) throw new Error("graphe d'itinéraire : format inconnu");
    var longueurEntete = new DataView(tampon).getUint32(8, true);
    var entete = JSON.parse(new TextDecoder().decode(octets.subarray(12, 12 + longueurEntete)));
    function bloc(nom, Type) { var b = entete.blocs[nom]; return new Type(tampon, b[0], b[1]); }
    var gr = {
      entete: entete, N: entete.noeuds, E: entete.aretes, zone: entete.zone, date: entete.date, noms: entete.noms,
      noeuds: bloc("noeuds", Int32Array), A: bloc("aretesA", Uint32Array), B: bloc("aretesB", Uint32Array),
      traces: bloc("traces", Uint32Array), attr: bloc("attributs", Uint16Array), modes: bloc("modes", Uint16Array), nom: bloc("noms", Uint16Array),
      points: bloc("points", Int16Array)
    };
    gr.kx = KY * Math.cos(((gr.zone[1] + gr.zone[3]) / 2) * Math.PI / 180);
    preparer(gr);
    return gr;
  }

  /* Tracé d'une arête de A vers B : tableau plat [lon, lat, lon, lat…] en degrés. */
  function tracer(gr, e) {
    var a = gr.A[e], b = gr.B[e];
    var x = gr.noeuds[2 * a], y = gr.noeuds[2 * a + 1];
    var pts = [x / 1e6, y / 1e6];
    for (var k = gr.traces[e]; k < gr.traces[e + 1]; k++) {
      x += gr.points[2 * k]; y += gr.points[2 * k + 1];
      pts.push(x / 1e6, y / 1e6);
    }
    pts.push(gr.noeuds[2 * b] / 1e6, gr.noeuds[2 * b + 1] / 1e6);
    return pts;
  }

  function preparer(gr) {
    var N = gr.N, E = gr.E, e, i;
    gr.longueur = new Float32Array(E);
    gr.grille = new Map();
    for (e = 0; e < E; e++) {
      var pts = tracer(gr, e), l = 0;
      for (i = 2; i < pts.length; i += 2) {
        l += Math.hypot((pts[i] - pts[i - 2]) * gr.kx, (pts[i + 1] - pts[i - 1]) * KY);
        // grille d'accrochage : l'arête est inscrite dans toutes les cases que touche le segment
        var cx1 = Math.floor(Math.min(pts[i], pts[i - 2]) / CELL_LON), cx2 = Math.floor(Math.max(pts[i], pts[i - 2]) / CELL_LON);
        var cy1 = Math.floor(Math.min(pts[i + 1], pts[i - 1]) / CELL_LAT), cy2 = Math.floor(Math.max(pts[i + 1], pts[i - 1]) / CELL_LAT);
        for (var cy = cy1; cy <= cy2; cy++) {
          for (var cx = cx1; cx <= cx2; cx++) {
            var cle = cy * 100000 + cx, liste = gr.grille.get(cle);
            if (!liste) gr.grille.set(cle, [e]);
            else if (liste[liste.length - 1] !== e) liste.push(e);
          }
        }
      }
      gr.longueur[e] = Math.max(l, 0.05);
    }
    // voisinage : pour chaque nœud, la liste de ses arêtes
    var debut = new Uint32Array(N + 1);
    for (e = 0; e < E; e++) { debut[gr.A[e] + 1]++; debut[gr.B[e] + 1]++; }
    for (i = 0; i < N; i++) debut[i + 1] += debut[i];
    var place = debut.slice(0, N), voisines = new Uint32Array(2 * E);
    for (e = 0; e < E; e++) { voisines[place[gr.A[e]]++] = e; voisines[place[gr.B[e]]++] = e; }
    gr.debut = debut; gr.voisines = voisines;
    gr.cout = new Float64Array(N); gr.precedente = new Int32Array(N); gr.clos = new Uint8Array(N);
    gr.vue = new Uint32Array(E); gr.tour = 0;
  }

  function installer(tampon) {
    g = decoder(tampon);
    tablesFacteurs = {}; tablesPoids = {}; zonesMarquees = {};
    return g;
  }

  function charger() {
    if (g) return Promise.resolve(g);
    if (chargement) return chargement;
    chargement = fetch(URL_GRAPHE).then(function (r) {
      if (!r.ok) throw new Error("graphe d'itinéraire : HTTP " + r.status);
      return r.arrayBuffer();
    }).then(function (tampon) {
      // le fichier est gzippé ; un serveur qui le décompresserait lui-même ne doit pas nous tromper
      var o = new Uint8Array(tampon, 0, 2);
      if (o[0] !== 0x1f || o[1] !== 0x8b) return tampon;
      return new Response(new Blob([tampon]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }).then(installer).catch(function (e) { chargement = null; throw e; });
    return chargement;
  }

  function couvre(lon, lat) {
    var z = g ? g.zone : null;
    return !!z && lon >= z[0] && lon <= z[2] && lat >= z[1] && lat <= z[3];
  }

  // ---------- coût des tronçons ----------
  /* Table de 4 096 facteurs indexée par les 12 bits d'attributs d'une arête. */
  function facteurs(o) {
    var cle = [o.profil === "agreable" ? "a" : "c", o.sansEscaliers ? 1 : 0, o.eviterPaves ? 1 : 0, o.eclaire ? 1 : 0].join("");
    if (tablesFacteurs[cle]) return tablesFacteurs[cle];
    var t = new Float32Array(4096);
    for (var a = 0; a < 4096; a++) {
      var classe = a & 7, revetement = (a >> 3) & 3, lumiere = (a >> 5) & 3;
      var vert = (a >> 8) & 1, rampe = (a >> 9) & 1, fauteuilNon = (a >> 11) & 1;
      var f;
      if (classe > 6) f = Infinity;
      else if (o.profil === "agreable") {
        f = [1.15, 1.35, 1.15, 1.4, 1.9, 2.3, 2.8][classe];
        if (vert) f *= 0.87;                       // un chemin de parc descend à 1,0
        if (revetement === 3) f *= 1.08;
      } else {
        f = classe === ESCALIER ? 1.15 : 1;
      }
      if (o.sansEscaliers) {
        if (classe === ESCALIER) f = rampe ? f * 5 : Infinity;   // une rampe reste un dernier recours
        if (fauteuilNon) f *= 5;
      }
      if (o.eviterPaves && revetement === 2) f *= 2.2;
      if (o.eviterPaves && revetement === 3) f *= 1.6;
      if (o.eclaire) f *= lumiere === 2 ? 2 : lumiere === 0 ? 1.2 : 1;
      t[a] = f;
    }
    tablesFacteurs[cle] = t;
    return t;
  }

  function modeDe(o) { return o && (o.mode === "velo" || o.mode === "voiture") ? o.mode : "pied"; }

  /* Poids par arête pour un jeu d'options : { w : coût par mètre (Infinity =
     impraticable), sens : 1 = A→B permis, 2 = B→A permis, v : vitesse en m/s,
     hmin : plus petit coût par mètre (heuristique admissible), accroche : arêtes
     où l'on peut poser un départ ou une arrivée }. */
  function poids(o) {
    var mode = modeDe(o);
    var cle = mode === "pied" ? "p" + [o.profil === "agreable" ? "a" : "c", o.sansEscaliers ? 1 : 0, o.eviterPaves ? 1 : 0, o.eclaire ? 1 : 0].join("")
            : mode === "velo" ? "v" + [o.profil === "tranquille" ? "t" : "d", o.eviterNonRevetu ? 1 : 0].join("")
            : "a" + (o.sansAutoroute ? 1 : 0);
    if (tablesPoids[cle]) return tablesPoids[cle];
    var E = g.E, w = new Float32Array(E), sens = new Uint8Array(E), v = new Float32Array(E), accroche = new Uint8Array(E);
    var hmin = 1, e, m, a, route, revetement, f;
    if (mode === "pied") {
      var table = facteurs(o);
      for (e = 0; e < E; e++) {
        a = g.attr[e]; f = table[a & 4095];
        // sentier balisé : léger avantage en profil agréable, sans jamais passer sous 1
        if (o.profil === "agreable" && (g.modes[e] & (1 << 10)) && f > 1.06) f = Math.max(1, f * 0.9);
        w[e] = f; sens[e] = isFinite(f) ? 3 : 0; accroche[e] = isFinite(f) ? 1 : 0;
        v[e] = (a & 7) === ESCALIER ? VITESSE_ESCALIER : VITESSE;
      }
    } else if (mode === "velo") {
      var tranquille = o.profil === "tranquille";
      var F_DIRECT = [0, 2, 1.3, 1.12, 1.05, 1, 1, 1.1, 1.2, 1.15, 1, 1.4, 0, 2];
      var F_TRANQUILLE = [0, 4, 2.8, 2.1, 1.5, 1.15, 1.12, 1.1, 1.3, 1.25, 1, 1.5, 0, 4];
      for (e = 0; e < E; e++) {
        m = g.modes[e]; a = g.attr[e]; route = m & 15; revetement = (a >> 3) & 3;
        var sv = (m >> 6) & 3;
        if (!sv) { w[e] = Infinity; continue; }
        f = (tranquille ? F_TRANQUILLE : F_DIRECT)[route] || 1.5;
        var amenage = (m >> 8) & 1, balise = (m >> 9) & 1;
        if (tranquille && (amenage || balise) && route !== 10) f = Math.max(1, f * (amenage ? 0.55 : 0.8));
        if (revetement === 3) f *= o.eviterNonRevetu ? 2.4 : tranquille ? 1.15 : 1.3;
        if (revetement === 2) f *= 1.25;
        if (a & (1 << 10)) f = Math.max(f, 1.6);                 // traversée de place piétonne : au pas
        w[e] = f; sens[e] = sv === 1 ? 3 : sv === 2 ? 1 : 2; accroche[e] = 1;
        v[e] = (route === 11 || revetement === 3 || (a & (1 << 10))) ? 2.6 : route === 9 ? 3.3 : VITESSE_VELO;
      }
    } else {
      var vmax = 1;
      for (e = 0; e < E; e++) {
        m = g.modes[e]; route = m & 15;
        var sa = (m >> 4) & 3;
        if (!sa || (o.sansAutoroute && (route === 0 || route === 13))) { w[e] = Infinity; continue; }
        var kmh = KMH_AUTO[route] || 10, signalee = ((m >> 11) & 15) * 10;
        if (signalee) kmh = route >= 6 && route !== 13 ? Math.min(signalee * 0.82, kmh * 1.3) : signalee * 0.84;
        if (m & GIRATOIRE) kmh = Math.min(kmh, 24);
        v[e] = kmh / 3.6;
        if (v[e] > vmax) vmax = v[e];
        w[e] = 1 / v[e]; sens[e] = sa === 1 ? 3 : sa === 2 ? 1 : 2;
        // on ne pose pas un départ sur une autoroute, une bretelle ou un giratoire
        accroche[e] = route === 0 || route === 1 || route === 13 || (m & GIRATOIRE) ? 0 : 1;
      }
      hmin = 1 / vmax;
    }
    var t = { mode: mode, w: w, sens: sens, v: v, hmin: hmin, accroche: accroche };
    var cles = Object.keys(tablesPoids);
    if (cles.length > 5) delete tablesPoids[cles[0]];
    tablesPoids[cle] = t;
    return t;
  }

  function dansAnneau(lon, lat, anneau) {
    var dedans = false;
    for (var i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
      var xi = anneau[i][0], yi = anneau[i][1], xj = anneau[j][0], yj = anneau[j][1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) dedans = !dedans;
    }
    return dedans;
  }

  /* Uint8Array(E) : 1 pour les arêtes qui passent dans un des polygones. */
  function marquerZones(zones) {
    if (!zones || !zones.length) return null;
    var cle = JSON.stringify(zones);
    if (zonesMarquees[cle]) return zonesMarquees[cle];
    var m = new Uint8Array(g.E);
    zones.forEach(function (anneau) {
      var lons = anneau.map(function (p) { return p[0]; }), lats = anneau.map(function (p) { return p[1]; });
      var cx1 = Math.floor(Math.min.apply(null, lons) / CELL_LON), cx2 = Math.floor(Math.max.apply(null, lons) / CELL_LON);
      var cy1 = Math.floor(Math.min.apply(null, lats) / CELL_LAT), cy2 = Math.floor(Math.max.apply(null, lats) / CELL_LAT);
      for (var cy = cy1; cy <= cy2; cy++) {
        for (var cx = cx1; cx <= cx2; cx++) {
          (g.grille.get(cy * 100000 + cx) || []).forEach(function (e) {
            if (m[e]) return;
            var pts = tracer(g, e);
            for (var i = 0; i < pts.length; i += 2) {
              // sommets, et milieux de segments pour les traversées en ligne droite
              if (dansAnneau(pts[i], pts[i + 1], anneau) ||
                  (i >= 2 && dansAnneau((pts[i] + pts[i - 2]) / 2, (pts[i + 1] + pts[i - 1]) / 2, anneau))) { m[e] = 1; return; }
            }
          });
        }
      }
    });
    zonesMarquees = {};            // une seule entrée gardée : les zones changent rarement
    zonesMarquees[cle] = m;
    return m;
  }

  // ---------- accrochage d'un point au réseau ----------
  /* { e, dA (m depuis A le long de l'arête), lon, lat, ecart (m) } ou null. */
  function accrocher(lon, lat, P, rayon) {
    rayon = rayon || RAYON_ACCROCHE;
    var cx0 = Math.floor(lon / CELL_LON), cy0 = Math.floor(lat / CELL_LAT);
    var rayonCases = Math.ceil(rayon / 55) + 1;
    var meilleur = null, tour = ++g.tour;
    for (var r = 0; r <= rayonCases; r++) {
      if (meilleur && meilleur.ecart < (r - 1) * 55) break;
      for (var cy = cy0 - r; cy <= cy0 + r; cy++) {
        for (var cx = cx0 - r; cx <= cx0 + r; cx++) {
          if (Math.max(Math.abs(cx - cx0), Math.abs(cy - cy0)) !== r) continue;   // seulement l'anneau r
          var liste = g.grille.get(cy * 100000 + cx);
          if (!liste) continue;
          for (var k = 0; k < liste.length; k++) {
            var e = liste[k];
            if (g.vue[e] === tour) continue;
            g.vue[e] = tour;
            if (P && !P.accroche[e]) continue;
            var pts = tracer(g, e), cumul = 0;
            for (var i = 2; i < pts.length; i += 2) {
              var ax = (pts[i - 2] - lon) * g.kx, ay = (pts[i - 1] - lat) * KY;
              var bx = (pts[i] - lon) * g.kx, by = (pts[i + 1] - lat) * KY;
              var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
              var t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
              var px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px, py), l = Math.sqrt(l2);
              if (!meilleur || d < meilleur.ecart) {
                meilleur = { e: e, dA: cumul + t * l, lon: lon + px / g.kx, lat: lat + py / KY, ecart: d };
              }
              cumul += l;
            }
          }
        }
      }
    }
    if (!meilleur || meilleur.ecart > rayon) return null;
    meilleur.dA = Math.min(meilleur.dA, g.longueur[meilleur.e]);
    return meilleur;
  }

  // ---------- A* ----------
  function Tas() { this.cles = []; this.valeurs = []; }
  Tas.prototype.pousser = function (cle, valeur) {
    var c = this.cles, v = this.valeurs, i = c.length;
    c.push(cle); v.push(valeur);
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (c[p] <= cle) break;
      c[i] = c[p]; v[i] = v[p]; i = p;
    }
    c[i] = cle; v[i] = valeur;
  };
  Tas.prototype.retirer = function () {
    var c = this.cles, v = this.valeurs, sommet = v[0];
    var cle = c.pop(), valeur = v.pop(), n = c.length;
    if (n) {
      var i = 0;
      for (;;) {
        var f = 2 * i + 1;
        if (f >= n) break;
        if (f + 1 < n && c[f + 1] < c[f]) f++;
        if (c[f] >= cle) break;
        c[i] = c[f]; v[i] = v[f]; i = f;
      }
      c[i] = cle; v[i] = valeur;
    }
    return sommet;
  };

  /* Suite de morceaux { e, d1, d2 } (positions en mètres depuis A ; d1 > d2 =
     arête parcourue de B vers A) et coût total, ou null si rien ne relie. */
  function chercher(dep, arr, P, evitees) {
    var W = P.w, S = P.sens, hmin = P.hmin;
    function poidsDe(e) { return W[e] * (evitees && evitees[e] ? FACTEUR_ZONE : 1); }
    var e0 = dep.e, e1 = arr.e, L0 = g.longueur[e0], L1 = g.longueur[e1], w0 = poidsDe(e0), w1 = poidsDe(e1);
    if (!isFinite(w0) || !isFinite(w1)) return null;
    var A1 = g.A[e1], B1 = g.B[e1];
    // finir sur e1 : depuis A on avance dans le sens A→B, depuis B dans le sens B→A
    var finA = (S[e1] & 1) ? arr.dA * w1 : Infinity, finB = (S[e1] & 2) ? (L1 - arr.dA) * w1 : Infinity;
    var ax = arr.lon * g.kx, ay = arr.lat * KY;
    function h(n) { return Math.hypot(g.noeuds[2 * n] / 1e6 * g.kx - ax, g.noeuds[2 * n + 1] / 1e6 * KY - ay) * hmin; }

    var cout = g.cout, prec = g.precedente, clos = g.clos;
    cout.fill(Infinity); prec.fill(-1); clos.fill(0);
    var tas = new Tas();
    var meilleur = Infinity, fin = -1;                        // fin = -1 : même arête, trajet direct
    if (e0 === e1 && (S[e0] & (dep.dA <= arr.dA ? 1 : 2))) meilleur = Math.abs(dep.dA - arr.dA) * w0;
    var graines = [];
    if (S[e0] & 2) graines.push([g.A[e0], dep.dA * w0]);      // rejoindre A, c'est rouler de B vers A
    if (S[e0] & 1) graines.push([g.B[e0], (L0 - dep.dA) * w0]);
    graines.forEach(function (s) {
      if (s[1] < cout[s[0]]) { cout[s[0]] = s[1]; tas.pousser(s[1] + h(s[0]), s[0]); }
    });
    while (tas.cles.length) {
      if (tas.cles[0] >= meilleur) break;
      var u = tas.retirer();
      if (clos[u]) continue;
      clos[u] = 1;
      if (u === A1 && cout[u] + finA < meilleur) { meilleur = cout[u] + finA; fin = u; }
      if (u === B1 && cout[u] + finB < meilleur) { meilleur = cout[u] + finB; fin = u; }
      for (var k = g.debut[u]; k < g.debut[u + 1]; k++) {
        var e = g.voisines[k], w = poidsDe(e);
        if (!isFinite(w)) continue;
        var deA = g.A[e] === u;
        if (!(S[e] & (deA ? 1 : 2))) continue;                // sens interdit
        var v = deA ? g.B[e] : g.A[e];
        if (clos[v]) continue;
        var c = cout[u] + g.longueur[e] * w;
        if (c < cout[v]) { cout[v] = c; prec[v] = e; tas.pousser(c + h(v), v); }
      }
    }
    if (!isFinite(meilleur)) return null;
    if (fin === -1) return { morceaux: [{ e: e0, d1: dep.dA, d2: arr.dA }], cout: meilleur };

    var morceaux = [{ e: e1, d1: fin === A1 ? 0 : L1, d2: arr.dA }];
    var n = fin;
    while (prec[n] !== -1) {
      var ep = prec[n], depuisA = g.B[ep] === n;          // on est arrivé en n par ep
      morceaux.push({ e: ep, d1: depuisA ? 0 : g.longueur[ep], d2: depuisA ? g.longueur[ep] : 0 });
      n = depuisA ? g.A[ep] : g.B[ep];
    }
    // n est une extrémité de l'arête de départ : celle qui a servi de graine au meilleur coût
    var coutA = (S[e0] & 2) ? dep.dA * w0 : Infinity, coutB = (S[e0] & 1) ? (L0 - dep.dA) * w0 : Infinity;
    var versA = n === g.A[e0] && (n !== g.B[e0] || coutA <= coutB) && isFinite(coutA);
    morceaux.push({ e: e0, d1: dep.dA, d2: versA ? 0 : L0 });
    morceaux.reverse();
    return { morceaux: morceaux.filter(function (m, i) { return Math.abs(m.d1 - m.d2) > 0.01 || i === 0; }), cout: meilleur };
  }

  /* Points [[lon, lat]…] d'une arête entre deux positions (mètres depuis A). */
  function sousTrace(e, d1, d2) {
    var pts = tracer(g, e), bas = Math.min(d1, d2), haut = Math.max(d1, d2), sortie = [], cumul = 0;
    function entre(i, t) { return [pts[i - 2] + (pts[i] - pts[i - 2]) * t, pts[i - 1] + (pts[i + 1] - pts[i - 1]) * t]; }
    for (var i = 2; i < pts.length; i += 2) {
      var l = Math.hypot((pts[i] - pts[i - 2]) * g.kx, (pts[i + 1] - pts[i - 1]) * KY), suivant = cumul + l;
      if (!sortie.length && bas <= suivant) sortie.push(entre(i, l ? Math.max(0, (bas - cumul) / l) : 0));
      if (sortie.length) {
        if (haut <= suivant) { sortie.push(entre(i, l ? Math.min(1, (haut - cumul) / l) : 1)); break; }
        sortie.push([pts[i], pts[i + 1]]);
      }
      cumul = suivant;
    }
    if (!sortie.length) sortie.push([pts[pts.length - 2], pts[pts.length - 1]]);
    if (d1 > d2) sortie.reverse();
    return sortie;
  }

  // ---------- consignes ----------
  function azimut(p, q) {
    return (Math.atan2((q[0] - p[0]) * g.kx, (q[1] - p[1]) * KY) * 180 / Math.PI + 360) % 360;
  }
  var ROSE = ["le nord", "le nord-est", "l'est", "le sud-est", "le sud", "le sud-ouest", "l'ouest", "le nord-ouest"];
  /* Cap sur les ~12 premiers (ou derniers) mètres d'une suite de points. */
  function capLocal(pts, depuisLaFin) {
    var i0 = depuisLaFin ? pts.length - 1 : 0, pas = depuisLaFin ? -1 : 1, i = i0, d = 0;
    while (i + pas >= 0 && i + pas < pts.length && d < 12) {
      d += Math.hypot((pts[i + pas][0] - pts[i][0]) * g.kx, (pts[i + pas][1] - pts[i][1]) * KY);
      i += pas;
    }
    return depuisLaFin ? azimut(pts[i], pts[i0]) : azimut(pts[i0], pts[i]);
  }
  function nature(attr) {
    if ((attr & 7) === ESCALIER) return "escalier";
    if (attr & (1 << 10)) return "place";
    if (attr & (1 << 7)) return "passage";
    return "";
  }
  function surQuoi(t) {
    if (t.nature === "escalier") return "";
    if (t.nom) return " sur " + t.nom;
    if (t.route === 10) return " sur la piste cyclable";
    if (t.route === 0) return " sur l'autoroute";
    if (t.route === 13) return " sur la bretelle";
    return (t.attr & 7) === 0 ? " sur le chemin" : "";
  }
  function ordinal(n) { return n === 1 ? "1re" : n + "e"; }
  /* Une voiture (ou un vélo) peut-elle quitter le giratoire par ce nœud ? */
  function sortieDe(n, P) {
    for (var k = g.debut[n]; k < g.debut[n + 1]; k++) {
      var e = g.voisines[k];
      if ((g.modes[e] & GIRATOIRE) || !isFinite(P.w[e])) continue;
      if (P.sens[e] & (g.A[e] === n ? 1 : 2)) return true;
    }
    return false;
  }
  function consigne(t, virage) {
    if (t.nature === "escalier") return "Prendre l'escalier" + (t.attr & (1 << 9) ? " (rampe)" : "") + (t.nom ? " – " + t.nom : "");
    if (t.nature === "place") return "Traverser la place" + (t.nom ? " " + t.nom : "");
    if (t.nature === "passage") return "Emprunter le passage couvert" + (t.nom ? " (" + t.nom + ")" : "");
    var a = Math.abs(virage), cote = virage > 0 ? "à droite" : "à gauche";
    if (a < 25) return "Continuer" + (surQuoi(t) || " tout droit");
    if (a < 55) return "Tourner légèrement " + cote + surQuoi(t);
    if (a < 130) return "Tourner " + cote + surQuoi(t);
    return (a > 165 ? "Faire demi-tour" : "Tourner franchement " + cote) + surQuoi(t);
  }

  /* Du résultat de chercher() à un itinéraire affichable : tracé, distance,
     durée, étapes au format d'itineraires.js, et quelques mesures. */
  function assembler(dep, arr, resultat, evitees, depart, arrivee, P) {
    var mode = P.mode, aPied = mode === "pied";
    var geometrie = [], troncons = [], distance = 0, duree = 0;
    var mesures = aPied ? { escaliers: 0, paves: 0, nonRevetu: 0, nonEclaire: 0, zones: 0, vert: 0, balise: 0 }
                : mode === "velo" ? { amenage: 0, nonRevetu: 0, paves: 0, grandsAxes: 0, balise: 0 }
                : { autoroute: 0, giratoires: 0 };
    resultat.morceaux.forEach(function (m) {
      var pts = sousTrace(m.e, m.d1, m.d2), l = Math.abs(m.d2 - m.d1), attr = g.attr[m.e], modes = g.modes[m.e];
      var t = { e: m.e, attr: attr, modes: modes, route: modes & 15, nom: g.noms[g.nom[m.e]] || "", nature: aPied ? nature(attr) : "",
                giratoire: !aPied && !!(modes & GIRATOIRE), longueur: l, pts: pts, debut: Math.max(0, geometrie.length - 1),
                bout: m.d2 >= m.d1 ? g.B[m.e] : g.A[m.e] };
      pts.forEach(function (p, i) {
        var dernier = geometrie[geometrie.length - 1];
        if (i === 0 && dernier && Math.abs(dernier[0] - p[0]) < 1e-7 && Math.abs(dernier[1] - p[1]) < 1e-7) return;
        geometrie.push([+p[0].toFixed(6), +p[1].toFixed(6)]);
      });
      troncons.push(t);
      distance += l;
      t.duree = l / P.v[m.e];
      duree += t.duree;
      var revetement = (attr >> 3) & 3;
      if (aPied) {
        if (revetement === 2) mesures.paves += l;
        if (revetement === 3) mesures.nonRevetu += l;
        if (((attr >> 5) & 3) === 2) mesures.nonEclaire += l;
        if (attr & (1 << 8)) mesures.vert += l;
        if (modes & (1 << 10)) mesures.balise += l;
        if (evitees && evitees[m.e]) mesures.zones += l;
      } else if (mode === "velo") {
        if (modes & (1 << 8)) mesures.amenage += l;
        if (modes & (1 << 9)) mesures.balise += l;
        if (revetement === 3) mesures.nonRevetu += l;
        if (revetement === 2) mesures.paves += l;
        if (t.route >= 1 && t.route <= 3 && !(modes & (1 << 8))) mesures.grandsAxes += l;
      } else if (t.route === 0 || t.route === 1) mesures.autoroute += l;
    });
    if (aPied) {
      troncons.forEach(function (t, i) {
        if (t.nature === "escalier" && (i === 0 || troncons[i - 1].nature !== "escalier")) mesures.escaliers++;
      });
    }

    // étapes : une consigne quand la voie change de nom, de nature, ou tourne
    var etapes = [];
    function ouvrir(t, texte, type) {
      var p = t.pts[0];
      etapes.push({ instruction: texte, distance: 0, duree: 0, lon: +p[0].toFixed(6), lat: +p[1].toFixed(6), rue: t.nom, type: type, _idx: t.debut });
    }
    var sortieGiratoire = false;
    troncons.forEach(function (t, i) {
      var avant = i ? troncons[i - 1] : null;
      if (i === 0) {
        ouvrir(t, t.nature ? consigne(t, 0) : "Partir vers " + ROSE[Math.round(capLocal(t.pts, false) / 45) % 8] + surQuoi(t), "depart");
      } else if (t.giratoire) {
        if (!avant.giratoire) {
          // on entre dans le giratoire : compter les sorties jusqu'à celle qu'on prend
          var n = 0, j = i, apres = null;
          for (; j < troncons.length && troncons[j].giratoire; j++) if (sortieDe(troncons[j].bout, P)) n++;
          apres = troncons[j] || null;
          mesures.giratoires = (mesures.giratoires || 0) + (mode === "voiture" ? 1 : 0);
          ouvrir(t, "Au giratoire, prendre la " + ordinal(Math.max(1, n)) + " sortie" + (apres && apres.nom ? " : " + apres.nom : ""), "giratoire");
          sortieGiratoire = true;
        }
      } else if (avant.giratoire && sortieGiratoire) {
        sortieGiratoire = false;                 // la sortie a déjà été annoncée à l'entrée
      } else {
        var virage = ((capLocal(t.pts, false) - capLocal(avant.pts, true) + 540) % 360) - 180;
        var memeVoie = t.nom === avant.nom && t.nature === avant.nature;
        var nouvelleRue = !memeVoie && (t.nom || t.nature || avant.nature);
        // un coude de la même rue n'est pas une consigne ; un vrai changement de direction, si
        var carrefour = g.debut[g.A[t.e] + 1] - g.debut[g.A[t.e]] > 2 || g.debut[g.B[t.e] + 1] - g.debut[g.B[t.e]] > 2;
        if (etapes.length === 1 && etapes[0].distance < 15 && memeVoie && !t.nature) {
          // quelques mètres pour rejoindre le carrefour, puis la même rue dans l'autre
          // sens : ce n'est pas un demi-tour à annoncer, c'est le vrai départ
          etapes[0].instruction = "Partir vers " + ROSE[Math.round(capLocal(t.pts, false) / 45) % 8] + surQuoi(t);
        } else if (nouvelleRue || (Math.abs(virage) >= 50 && carrefour && (t.longueur > 6 || !memeVoie))) {
          // en voiture, un simple changement de nom en ligne droite n'est pas une manœuvre
          if (aPied || Math.abs(virage) >= 25 || t.route !== avant.route || !avant.nom || !t.nom) ouvrir(t, consigne(t, virage), t.nature || "virage");
        }
      }
      var e = etapes[etapes.length - 1];
      e.distance += t.longueur;
      e.duree += t.duree;
    });
    etapes.forEach(function (e) { e.distance = Math.round(e.distance); e.duree = Math.round(e.duree); });
    var dernier = geometrie[geometrie.length - 1];
    etapes.push({ instruction: "Arrivée" + (arrivee && arrivee.nom ? " : " + arrivee.nom : ""), distance: 0, duree: 0, lon: dernier[0], lat: dernier[1], rue: "", type: "arrivee", _idx: geometrie.length - 1 });

    Object.keys(mesures).forEach(function (k) { if (k !== "escaliers" && k !== "giratoires") mesures[k] = Math.round(mesures[k]); });
    if (mode === "voiture") duree *= 1.08;       // feux, priorités, manœuvres : marge forfaitaire
    return {
      mode: aPied ? "pedestrian" : mode === "velo" ? "bicycle" : "auto", moteur: "hors ligne", distance: Math.round(distance), duree: Math.round(duree),
      geometrie: geometrie, etapes: etapes, mesures: mesures,
      approche: Math.round(dep.ecart), finale: Math.round(arr.ecart)
    };
  }

  function erreur(code, message) { var e = new Error(message); e.code = code; return e; }

  /* Calcul synchrone (graphe déjà chargé). Lève une erreur codée : "hors-zone"
     (point trop loin du réseau), "aucun" (pas de liaison avec ces options). */
  function calculer(depart, arrivee, options) {
    if (!g) throw erreur("non-charge", "graphe d'itinéraire non chargé");
    var o = options || {};
    var P = poids(o), aPied = P.mode === "pied", evitees = aPied ? marquerZones(o.zones) : null;
    var rayon = P.mode === "voiture" ? 500 : RAYON_ACCROCHE;
    var quoi = aPied ? "chemin connu" : P.mode === "velo" ? "voie cyclable connue" : "route ouverte aux voitures";
    var dep = accrocher(depart.lon, depart.lat, P, rayon), arr = accrocher(arrivee.lon, arrivee.lat, P, rayon);
    if (!dep) throw erreur("hors-zone", "le départ est à plus de " + rayon + " m d'un" + (aPied ? " " : "e ") + quoi);
    if (!arr) throw erreur("hors-zone", "l'arrivée est à plus de " + rayon + " m d'un" + (aPied ? " " : "e ") + quoi);
    var resultat = chercher(dep, arr, P, o.zonesInformatives ? null : evitees);
    if (!resultat) throw erreur("aucun", "aucun trajet ne relie ces deux points" + (o.sansEscaliers && aPied ? " sans escalier" : ""));
    var it = assembler(dep, arr, resultat, evitees, depart, arrivee, P);
    it.cout = resultat.cout;
    return it;
  }

  function itineraire(depart, arrivee, options) {
    return charger().then(function () { return calculer(depart, arrivee, options); });
  }

  /* Tour passant par tous les points (≤ 8), dans l'ordre le plus court ; part
     de `depart` s'il est donné, sinon du point qui donne le tour le plus court.
     Rend un itinéraire unique dont `ordre` liste les points dans l'ordre de visite. */
  function tour(depart, points, options) {
    return charger().then(function () {
      var n = points.length;
      if (n < 2 || n > 9) throw erreur("aucun", "un tour demande de 2 à 9 étapes");
      var tous = (depart ? [depart] : []).concat(points), decal = depart ? 1 : 0;
      var trajets = tous.map(function () { return []; });
      function trajet(i, j) {
        if (!trajets[i][j]) trajets[i][j] = calculer(tous[i], tous[j], options);
        return trajets[i][j];
      }
      var meilleur = null;
      (function permuter(ordre, reste, cout) {
        if (meilleur && cout >= meilleur.cout) return;
        if (!reste.length) { meilleur = { ordre: ordre, cout: cout }; return; }
        reste.forEach(function (j, k) {
          var precedent = ordre.length ? ordre[ordre.length - 1] : (depart ? 0 : -1);
          var c = precedent === -1 ? 0 : trajet(precedent, j).cout;
          permuter(ordre.concat([j]), reste.slice(0, k).concat(reste.slice(k + 1)), cout + c);
        });
      })([], points.map(function (_, i) { return i + decal; }), 0);

      var suite = (depart ? [0] : []).concat(meilleur.ordre);
      var total = { mode: modeDe(options) === "velo" ? "bicycle" : modeDe(options) === "voiture" ? "auto" : "pedestrian",
                    moteur: "hors ligne", distance: 0, duree: 0, geometrie: [], etapes: [], mesures: {}, tour: true,
                    ordre: meilleur.ordre.map(function (j) { return points[j - decal]; }) };
      for (var k = 1; k < suite.length; k++) {
        var it = trajet(suite[k - 1], suite[k]), decalage = total.geometrie.length;
        total.geometrie = total.geometrie.concat(it.geometrie);
        it.etapes.forEach(function (e) {
          total.etapes.push({ instruction: e.instruction, distance: e.distance, duree: e.duree, lon: e.lon, lat: e.lat, rue: e.rue,
                              type: e.type === "arrivee" && k < suite.length - 1 ? "halte" : e.type, _idx: e._idx + decalage });
        });
        total.distance += it.distance; total.duree += it.duree;
        Object.keys(it.mesures).forEach(function (m) { total.mesures[m] = (total.mesures[m] || 0) + it.mesures[m]; });
      }
      return total;
    });
  }

  /* Parcours passant par les points dans l'ordre donné (balades, circuits) :
     un seul itinéraire, les points intermédiaires devenant des haltes. */
  function parcours(points, options) {
    return charger().then(function () {
      if (points.length < 2) throw erreur("aucun", "un parcours demande au moins deux points");
      var total = { mode: modeDe(options) === "velo" ? "bicycle" : modeDe(options) === "voiture" ? "auto" : "pedestrian",
                    moteur: "hors ligne", distance: 0, duree: 0, geometrie: [], etapes: [], mesures: {}, parcours: true };
      for (var k = 1; k < points.length; k++) {
        var it = calculer(points[k - 1], points[k], options), decalage = total.geometrie.length;
        total.geometrie = total.geometrie.concat(it.geometrie);
        it.etapes.forEach(function (e) {
          total.etapes.push({ instruction: e.type === "arrivee" && k < points.length - 1 ? "Halte : " + (points[k].nom || "étape " + k) : e.instruction,
                              distance: e.distance, duree: e.duree, lon: e.lon, lat: e.lat, rue: e.rue,
                              type: e.type === "arrivee" && k < points.length - 1 ? "halte" : e.type, _idx: e._idx + decalage });
        });
        total.distance += it.distance; total.duree += it.duree;
        Object.keys(it.mesures).forEach(function (m) { total.mesures[m] = (total.mesures[m] || 0) + it.mesures[m]; });
      }
      return total;
    });
  }

  /* Tronçons remarquables pour la couche de détail (pieton.js) : escaliers et
     passages couverts de toute la zone, chemins piétons en option. */
  function details() {
    var feats = [];
    for (var e = 0; e < g.E; e++) {
      var attr = g.attr[e], genre = (attr & 7) === ESCALIER ? "escalier" : (attr & 7) === 7 ? "" : (attr & (1 << 7)) ? "passage" : (attr & 7) === 0 && !(attr & (1 << 10)) ? "chemin" : "";
      if (!genre) continue;
      var pts = tracer(g, e), coords = [];
      for (var i = 0; i < pts.length; i += 2) coords.push([pts[i], pts[i + 1]]);
      feats.push({ type: "Feature", properties: { genre: genre, rampe: attr & (1 << 9) ? 1 : 0 }, geometry: { type: "LineString", coordinates: coords } });
    }
    return { type: "FeatureCollection", features: feats };
  }

  /* Réseau par mode, pour les couches d'affichage (modes.js) :
     "velo"   → aménagements cyclables (piste, bande, voie verte) et itinéraires balisés ;
     "pied"   → sentiers balisés ;
     "voiture"→ sens uniques (une flèche par tronçon, dans le sens permis). */
  function reseau(mode) {
    var feats = [];
    for (var e = 0; e < g.E; e++) {
      var m = g.modes[e], props = null, inverser = false;
      if (mode === "velo") {
        if (!((m >> 6) & 3) || !(m & ((1 << 8) | (1 << 9)))) continue;
        props = { genre: (m & (1 << 8)) ? ((m & 15) === 10 || (m & 15) === 11 || (m & 15) === 9 ? "piste" : "bande") : "balise" };
      } else if (mode === "pied") {
        if (!(m & (1 << 10)) || (g.attr[e] & 7) === 7) continue;
        props = { genre: "balise" };
      } else {
        var sa = (m >> 4) & 3;
        if (sa < 2 || (m & 15) === 0 || (m & 15) === 13 || (m & GIRATOIRE)) continue;
        props = { genre: "sens" }; inverser = sa === 3;
      }
      var pts = tracer(g, e), coords = [];
      for (var i = 0; i < pts.length; i += 2) coords.push([pts[i], pts[i + 1]]);
      if (inverser) coords.reverse();
      feats.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: coords } });
    }
    return { type: "FeatureCollection", features: feats };
  }

  return {
    charger: charger, installer: installer, pret: function () { return !!g; }, couvre: couvre,
    itineraire: itineraire, calculer: calculer, tour: tour, parcours: parcours, details: details, reseau: reseau,
    graphe: function () { return g; }
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Routage;
