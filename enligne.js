"use strict";
/* « En ligne » : ce qu'internet ajoute quand il est là — rien de tout cela n'est
 * nécessaire pour utiliser l'application.
 *
 *   - météo à Fameck (Open-Meteo, sans compte) ;
 *   - bus : validité des horaires embarqués, temps réel TeMo'b, mise à jour des
 *     horaires officiels (par le serveur local de l'application, build/serveur.py) ;
 *   - recherche dans Wikipédia, et recherche libre ouverte dans le navigateur ;
 *   - liens officiels : mairie, horaires TeMo'b, Fluo, TER, agglomération…
 * Aucune donnée personnelle n'est envoyée : seules partent la question tapée et,
 * pour la météo, les coordonnées de la mairie de Fameck. */
var EnLigne = (function () {
  var el = Panneau.element;
  var FAMECK = { lat: 49.3045, lon: 6.1025 };
  var METEO = "https://api.open-meteo.com/v1/forecast?latitude=" + FAMECK.lat + "&longitude=" + FAMECK.lon +
    "&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m" +
    "&hourly=temperature_2m,precipitation_probability,precipitation,weather_code" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset&timezone=Europe%2FParis&forecast_days=4";
  var WIKI = "https://fr.wikipedia.org/w/api.php";
  // codes météo de l'OMM → [libellé, pictogramme]
  var TEMPS = {
    0: ["ciel dégagé", "☀️"], 1: ["peu nuageux", "🌤"], 2: ["partiellement nuageux", "⛅"], 3: ["couvert", "☁️"], 45: ["brouillard", "🌫"], 48: ["brouillard givrant", "🌫"],
    51: ["bruine légère", "🌦"], 53: ["bruine", "🌦"], 55: ["bruine dense", "🌧"], 56: ["bruine verglaçante", "🌧"], 57: ["bruine verglaçante", "🌧"],
    61: ["pluie faible", "🌦"], 63: ["pluie", "🌧"], 65: ["forte pluie", "🌧"], 66: ["pluie verglaçante", "🌧"], 67: ["pluie verglaçante", "🌧"],
    71: ["neige faible", "🌨"], 73: ["neige", "🌨"], 75: ["forte neige", "❄️"], 77: ["grains de neige", "🌨"],
    80: ["averses", "🌦"], 81: ["averses", "🌧"], 82: ["fortes averses", "⛈"], 85: ["averses de neige", "🌨"], 86: ["averses de neige", "❄️"],
    95: ["orage", "⛈"], 96: ["orage et grêle", "⛈"], 99: ["orage et grêle", "⛈"]
  };
  var LIENS = [
    ["Bus et cars", [
      ["Horaires TeMo'b (lignes, fiches PDF)", "https://temo-mosellenord.fr/lignes-regulieres/"],
      ["Info trafic TeMo'b", "http://itineraire.temo-mosellenord.fr/fr/infos-trafic"],
      ["Transport à la demande Temo'Flex", "https://temo-mosellenord.fr/temoflex/"],
      ["Cars Fluo Grand Est", "https://www.fluo.grandest.fr"]]],
    ["Trains", [
      ["TER Grand Est — gares d'Uckange, Hayange, Thionville", "https://www.ter.sncf.com/grand-est"]]],
    ["Fameck et alentours", [
      ["Ville de Fameck", "https://www.villedefameck.fr/"],
      ["Thionville Fensch Agglomération — sentiers, loisirs", "https://www.thionville-fensch.fr/sortir-decouvrir/loisirs/sentiers-de-randonnees"],
      ["Festival du film arabe de Fameck", "https://www.festival-fameck.com/"],
      ["Parc du haut-fourneau U4 (Uckange)", "https://www.hf-u4.com/fr/"]]],
    ["Cartes et histoire", [
      ["Remonter le temps (IGN) : cartes et photos anciennes", "https://remonterletemps.ign.fr/"],
      ["Géoportail", "https://www.geoportail.gouv.fr/carte?c=6.1086,49.2992&z=14"],
      ["Base Mérimée — monuments historiques", "https://www.pop.culture.gouv.fr/notice/merimee/PA00106759"]]]
  ];
  var RECHERCHES = ["pharmacie de garde Fameck", "agenda Fameck ce week-end", "marché Fameck horaires", "travaux circulation Fameck A30", "médiathèque Fameck horaires"];

  function lien(url, texte) {
    var a = document.createElement("a");
    a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = texte;
    return a;
  }
  function enLigne() { return navigator.onLine !== false; }
  function heure(iso) { return iso ? iso.slice(11, 16).replace(":", " h ") : ""; }

  // ---------- météo ----------
  function meteo(bloc) {
    bloc.textContent = "";
    if (!enLigne()) { bloc.appendChild(el("p", "note", "Pas de réseau : la météo reviendra avec lui.")); return; }
    bloc.appendChild(el("p", "note", "Lecture de la météo…"));
    fetch(METEO).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (m) {
      bloc.textContent = "";
      var c = m.current, t = TEMPS[c.weather_code] || ["", ""];
      var p = el("p", "meteo-maintenant", "");
      p.appendChild(el("span", "meteo-picto", t[1]));
      p.appendChild(el("b", "", Math.round(c.temperature_2m) + " °C"));
      p.appendChild(document.createTextNode(" " + t[0] + " · ressenti " + Math.round(c.apparent_temperature) + " °C · vent " + Math.round(c.wind_speed_10m) + " km/h" +
        (c.wind_gusts_10m > c.wind_speed_10m + 15 ? ", rafales " + Math.round(c.wind_gusts_10m) : "")));
      bloc.appendChild(p);
      // les douze prochaines heures : y a-t-il de la pluie en route ?
      var maintenant = m.current.time.slice(0, 13), i0 = 0;
      m.hourly.time.forEach(function (h, i) { if (h.slice(0, 13) === maintenant) i0 = i; });
      var pluie = [];
      for (var i = i0; i < Math.min(i0 + 12, m.hourly.time.length); i++) {
        if (m.hourly.precipitation_probability[i] >= 50 || m.hourly.precipitation[i] >= 0.3) pluie.push(m.hourly.time[i].slice(11, 13) + " h");
      }
      bloc.appendChild(el("p", "", pluie.length ? "Pluie probable d'ici 12 heures : vers " + pluie.slice(0, 5).join(", ") + (pluie.length > 5 ? "…" : "") + "." : "Pas de pluie annoncée dans les 12 prochaines heures."));
      var ul = el("ul", "meteo-jours");
      m.daily.time.forEach(function (jour, k) {
        var tj = TEMPS[m.daily.weather_code[k]] || ["", ""];
        var nom = k === 0 ? "Aujourd'hui" : k === 1 ? "Demain" : new Date(jour + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long" });
        ul.appendChild(el("li", "", tj[1] + " " + nom + " : " + tj[0] + ", " + Math.round(m.daily.temperature_2m_min[k]) + " à " + Math.round(m.daily.temperature_2m_max[k]) + " °C" +
          (m.daily.precipitation_sum[k] >= 0.5 ? ", " + String(Math.round(m.daily.precipitation_sum[k] * 10) / 10).replace(".", ",") + " mm" : "")));
      });
      bloc.appendChild(ul);
      bloc.appendChild(el("p", "note", "Soleil : lever " + heure(m.daily.sunrise[0]) + ", coucher " + heure(m.daily.sunset[0]) + ". Prévision Open-Meteo pour la mairie de Fameck, relevée à " + heure(m.current.time) + "."));
    }).catch(function (e) { bloc.textContent = ""; bloc.appendChild(el("p", "note", "Météo indisponible (" + e.message + ").")); });
  }

  // ---------- bus ----------
  function bus(bloc) {
    bloc.textContent = "";
    if (!window.Bus) { bloc.appendChild(el("p", "note", "Module bus absent.")); return; }
    Bus.etat().then(function (e) {
      var p = el("p", e.valideAujourdhui ? "" : "note alerte",
        "Horaires embarqués : " + e.lignes + " lignes, " + e.arrets + " arrêts, " + e.courses.toLocaleString("fr-FR") + " courses, valables du " +
        Bus.dateLisible(e.valide[0]) + " au " + Bus.dateLisible(e.valide[1]) + " (relevés le " + Bus.dateLisible(e.maj.replace(/-/g, "")) + ")." +
        (e.valideAujourdhui ? "" : " Ils ne couvrent plus la date d'aujourd'hui : mettez-les à jour."));
      bloc.appendChild(p);
      var etatRt = el("p", "note", "");
      bloc.appendChild(etatRt);
      var actions = el("div", "actions");
      actions.appendChild(Panneau.bouton("Lire le temps réel", function () {
        etatRt.textContent = "Lecture du temps réel TeMo'b…";
        Bus.lireTempsReel().then(function (retards) {
          if (!retards) { etatRt.textContent = "Temps réel indisponible (pas de réseau, ou flux muet)."; return; }
          var n = Object.keys(retards).length, enRetard = 0;
          Object.keys(retards).forEach(function (k) { if (retards[k].some(function (x) { return x[1] >= 180; })) enRetard++; });
          etatRt.textContent = n ? n + " bus suivis en ce moment, dont " + enRetard + " avec plus de 3 minutes de retard. Les retards s'affichent dans les prochains départs de chaque arrêt."
            : "Aucun bus en circulation n'est annoncé en ce moment (nuit, dimanche ou jour férié ?).";
        });
      }, "primaire"));
      var majEtat = el("p", "note", "");
      actions.appendChild(Panneau.bouton("Mettre à jour les horaires", function () { mettreAJourHoraires(majEtat, bloc); }));
      bloc.appendChild(actions);
      bloc.appendChild(majEtat);
      var src = el("p", "note", "Sources : ");
      e.sources.forEach(function (s, i) { if (i) src.appendChild(document.createTextNode(" · ")); src.appendChild(lien(s.page, s.reseau + " (" + s.exploitant + ")")); });
      bloc.appendChild(src);
    }).catch(function (e) { bloc.appendChild(el("p", "note", "Horaires indisponibles : " + e.message)); });
  }

  /* La mise à jour télécharge les GTFS officiels et refabrique les fichiers : c'est le
     serveur local de l'application qui s'en charge (python build/serveur.py). */
  function mettreAJourHoraires(etat, bloc) {
    if (!enLigne()) { etat.textContent = "Pas de réseau : mise à jour impossible pour l'instant."; return; }
    etat.textContent = "Téléchargement des horaires officiels… (une demi-minute)";
    fetch("api/maj-horaires", { method: "POST" }).then(function (r) {
      if (r.status === 404 || r.status === 405 || r.status === 501) throw new Error("local");
      return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.erreur || "échec"); return j; });
    }).then(function (j) {
      etat.textContent = "Horaires mis à jour. " + (j.resume || "");
      return Bus.recharger().then(function () { if (window.Transports && Transports.recharger) Transports.recharger(); bus(bloc); });
    }).catch(function (e) {
      etat.textContent = e.message !== "local" ? "Mise à jour impossible : " + e.message + "."
        : window.Pwa && Pwa.local ? "Ce serveur ne sait pas mettre les horaires à jour : lancez « Lancer Fameck.bat » (ou python build/serveur.py), ou exécutez python build/bus.py --telecharger."
        : "La version en ligne reçoit ses horaires à chaque publication de l'application ; ils valent jusqu'à la date indiquée ci-dessus. Le temps réel, lui, se lit à tout moment.";
    });
  }

  // ---------- Wikipédia ----------
  function wikipedia(bloc, question) {
    bloc.textContent = "";
    if (!enLigne()) { bloc.appendChild(el("p", "note", "Pas de réseau.")); return; }
    bloc.appendChild(el("p", "note", "Recherche dans Wikipédia…"));
    var url = WIKI + "?action=query&format=json&origin=*&generator=search&gsrlimit=6&gsrsearch=" + encodeURIComponent(question) +
      "&prop=extracts%7Ccoordinates&exintro=1&explaintext=1&exsentences=3&exlimit=6&colimit=6";
    fetch(url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (j) {
      bloc.textContent = "";
      var pages = Object.keys((j.query && j.query.pages) || {}).map(function (k) { return j.query.pages[k]; }).sort(function (a, b) { return a.index - b.index; });
      if (!pages.length) { bloc.appendChild(el("p", "note", "Aucun article trouvé pour « " + question + " ».")); return; }
      pages.forEach(function (p) {
        var art = el("div", "article-wiki");
        var titre = el("p", "titre-wiki", "");
        titre.appendChild(lien("https://fr.wikipedia.org/wiki/" + encodeURIComponent(p.title.replace(/ /g, "_")), p.title));
        art.appendChild(titre);
        if (p.extract) art.appendChild(el("p", "", p.extract.length > 420 ? p.extract.slice(0, 420).replace(/\s+\S*$/, "") + "…" : p.extract));
        if (p.coordinates && p.coordinates[0]) {
          var c = p.coordinates[0];
          art.appendChild(Panneau.bouton("📍 Voir sur la carte", function () { Carte.allerA(c.lon, c.lat, 15); Carte.marquer(c.lon, c.lat); }, "lien"));
        }
        bloc.appendChild(art);
      });
      bloc.appendChild(el("p", "note", "Extraits de Wikipédia (CC BY-SA 4.0), relevés à l'instant."));
    }).catch(function (e) { bloc.textContent = ""; bloc.appendChild(el("p", "note", "Recherche impossible (" + e.message + ").")); });
  }

  function ouvrirPanneau() {
    var corps = Panneau.ouvrir("En ligne", enLigne() ? "Réseau disponible" : "Pas de réseau en ce moment", "enligne");
    corps.appendChild(el("p", "note", "L'application fonctionne entièrement sans internet. Ce volet rassemble ce que le réseau y ajoute : informations du moment, horaires à jour, recherches."));

    corps.appendChild(el("h3", "", "Météo à Fameck"));
    var blocMeteo = el("div", "bloc-meteo");
    corps.appendChild(blocMeteo);
    meteo(blocMeteo);

    corps.appendChild(el("h3", "", "Bus : horaires et temps réel"));
    var blocBus = el("div", "");
    corps.appendChild(blocBus);
    bus(blocBus);

    corps.appendChild(el("h3", "", "Chercher dans Wikipédia"));
    var form = document.createElement("form");
    form.className = "recherche-en-ligne";
    var champ = document.createElement("input");
    champ.type = "search"; champ.placeholder = "Chapelle de Morlange, Justemont, de Wendel…"; champ.setAttribute("aria-label", "Recherche dans Wikipédia");
    form.appendChild(champ);
    var envoyer = el("button", "primaire", "Chercher");
    envoyer.type = "submit";
    form.appendChild(envoyer);
    corps.appendChild(form);
    var blocWiki = el("div", "");
    corps.appendChild(blocWiki);
    form.addEventListener("submit", function (ev) { ev.preventDefault(); var q = champ.value.trim(); if (q) wikipedia(blocWiki, q); });
    var idees = el("div", "actions");
    ["Fameck", "Chapelle Saint-Nicolas de Morlange", "Abbaye de Justemont", "Haut fourneau U4", "Éperon barré"].forEach(function (q) {
      idees.appendChild(Panneau.bouton(q, function () { champ.value = q; wikipedia(blocWiki, q); }, "lien"));
    });
    corps.appendChild(idees);

    corps.appendChild(el("h3", "", "Chercher sur le web"));
    var form2 = document.createElement("form");
    form2.className = "recherche-en-ligne";
    var champ2 = document.createElement("input");
    champ2.type = "search"; champ2.placeholder = "Votre question…"; champ2.setAttribute("aria-label", "Recherche sur le web");
    form2.appendChild(champ2);
    var envoyer2 = el("button", "", "Ouvrir");
    envoyer2.type = "submit";
    form2.appendChild(envoyer2);
    corps.appendChild(form2);
    function web(q) { window.open("https://duckduckgo.com/?q=" + encodeURIComponent(q), "_blank", "noopener"); }
    form2.addEventListener("submit", function (ev) { ev.preventDefault(); var q = champ2.value.trim(); if (q) web(q); });
    var prets = el("div", "actions");
    RECHERCHES.forEach(function (q) { prets.appendChild(Panneau.bouton(q, function () { web(q); }, "lien")); });
    corps.appendChild(prets);
    corps.appendChild(el("p", "note", "La recherche s'ouvre dans un nouvel onglet du navigateur (DuckDuckGo)."));

    LIENS.forEach(function (groupe) {
      corps.appendChild(el("h3", "", groupe[0]));
      var ul = el("ul", "liens-officiels");
      groupe[1].forEach(function (l) { var li = el("li", "", ""); li.appendChild(lien(l[1], l[0])); ul.appendChild(li); });
      corps.appendChild(ul);
    });

    corps.appendChild(el("h3", "", "Cartes et itinéraires"));
    corps.appendChild(Panneau.interrupteur("Compléter les cartes par le réseau", Carte.reglage("completerEnLigne") !== false, function (v) { Carte.definirReglage("completerEnLigne", v); },
      "Plan IGN, photos et cartes anciennes au-delà des paquets embarqués : partout en France, à tous les zooms."));
    corps.appendChild(Panneau.interrupteur("Recherche d'adresses en ligne de secours", Carte.reglage("enLigne") !== false, function (v) { Carte.definirReglage("enLigne", v); },
      "Photon (OpenStreetMap) pour les adresses hors du secteur ; coupe aussi le temps réel des bus."));
    corps.appendChild(el("p", "note", "Hors du secteur couvert, les itinéraires se calculent en ligne (serveurs publics Valhalla et OSRM)."));
  }

  window.addEventListener("online", function () { if (Panneau.estOuvert("enligne")) ouvrirPanneau(); });
  window.addEventListener("offline", function () { if (Panneau.estOuvert("enligne")) ouvrirPanneau(); });

  return { ouvrirPanneau: ouvrirPanneau };
})();
