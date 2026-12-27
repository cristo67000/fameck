"use strict";
/* Enregistrement du service worker et panneau « Hors ligne » : installation,
 * mise à jour et suppression des paquets de données (stockage.js). Le reste
 * de l'application (code, styles, glyphes, sprites) est pré-caché par sw.js
 * à l'installation. */
var Pwa = (function () {
  var GROUPES = [
    { id: "carte", nom: "Fond de carte", cles: ["fond", "moselle", "contexte"],
      description: "Fond OpenStreetMap : rues, chemins, bâtiments, rivières et forêts au plus fin de Hayange à Guénange et de Thionville à Amnéville et Rombas ; toute la Moselle jusqu'au zoom 12 ; l'Europe pour le dézoom. Indispensable hors ligne." },
    { id: "topo", nom: "Plan IGN", cles: ["topo"],
      description: "Carte topographique de l'IGN : toute la Moselle au 1:50 000, le secteur de Fameck au 1:10 000 (courbes de niveau, chemins, lieux-dits, bâtiments), la commune plus fin encore. Fond « IGN »." },
    { id: "photo", nom: "Photo aérienne", cles: ["photo"],
      description: "Photographies aériennes actuelles de l'IGN sur le secteur, plus fines sur Fameck. Fond « Photo »." },
    { id: "histoire", nom: "Cartes d'époque", cles: ["cassini", "etatmajor", "carte1950", "photo1950", "photo1965", "photo2000", "lidar"],
      description: "Module Histoire : carte de Cassini, carte de l'état-major, carte de 1950, photos aériennes 1950-1965, 1965-1980 et 2000-2005, relief LiDAR (éperon barré)." },
    { id: "relief", nom: "Relief", cles: ["relief"],
      description: "Altitudes (EU-DEM 25 m) pour l'ombrage, les courbes de niveau, l'altitude d'un point, les profils et le dénivelé des itinéraires et des traces GPX." },
    { id: "adresses", nom: "Adresses", cles: ["adresses"],
      description: "Recherche d'adresses hors ligne (Base Adresse Nationale, 90 000 adresses du secteur) et numéros de maison sur la carte." },
    { id: "volumes", nom: "Bâtiments 3D", cles: ["volumes"],
      description: "Pour le mode 3D sans réseau : volumes des bâtiments du secteur, d'après les hauteurs et les étages d'OpenStreetMap, toits en pente esquissés. Inutile au plan en 2D." }
  ];
  /* L'application tourne-t-elle sur l'ordinateur même (serveur local) ? Les cartes
     sont alors lues sur son disque : rien à télécharger, internet n'est pas requis. */
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(location.hostname);
  var corpsOuvert = null;

  function enregistrerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js")
        .then(function (inscription) { if (window.MiseAJour) MiseAJour.surveiller(inscription); })
        .catch(function (e) { console.warn("service worker :", e.message); });
    });
  }

  function mo(octets) {
    if (octets >= 1e9) return (octets / 1e9).toFixed(2).replace(".", ",") + " Go";
    if (octets < 1e6) return (octets / 1e6).toFixed(1).replace(".", ",") + " Mo";   // « 0,3 Mo », pas « 0 Mo »
    return Math.round(octets / 1e6) + " Mo";
  }

  function etatGroupe(groupe, v) {
    var cles = groupe.cles.filter(function (c) { return v.paquets[c]; });
    return Promise.all(cles.map(function (c) { return Stockage.etat(c); })).then(function (etats) {
      var taille = 0, installes = 0, perime = false, enCours = false;
      cles.forEach(function (c, i) {
        taille += v.paquets[c].taille;
        if (etats[i].installe) installes++;
        if (etats[i].perime) perime = true;
        if (Stockage.enCours(c)) enCours = true;
      });
      return { cles: cles, taille: taille, complet: cles.length > 0 && installes === cles.length,
               partiel: installes > 0 && installes < cles.length, perime: perime, enCours: enCours,
               osm: cles.length ? v.paquets[cles[0]].osm : "" };
    });
  }

  function installerGroupe(groupe, etat, bloc) {
    var barre = bloc.querySelector(".progression");
    var remplissage = barre.firstChild;
    var texteEtat = bloc.querySelector(".etat");
    var actions = bloc.querySelector(".actions");
    actions.textContent = "";
    barre.hidden = false;
    remplissage.style.width = "0%";
    var total = etat.taille, cumul = 0;
    actions.appendChild(Panneau.bouton("Annuler", function () {
      etat.cles.forEach(function (c) { Stockage.annuler(c); });
    }, "secondaire"));

    function suivant(i) {
      if (i >= etat.cles.length) return Promise.resolve();
      var cle = etat.cles[i];
      return Stockage.etat(cle).then(function (e) {
        if (e.installe && !e.perime) { cumul += e.publie.taille; return suivant(i + 1); }
        var base = cumul;
        return Stockage.installer(cle, function (recu, totalPaquet) {
          var pct = total ? Math.round(((base + recu) / total) * 100) : 0;
          remplissage.style.width = pct + "%";
          texteEtat.textContent = "Téléchargement… " + mo(base + recu) + " / " + mo(total) + " (" + pct + " %)";
        }).then(function () { cumul += e.publie.taille; return suivant(i + 1); });
      });
    }
    texteEtat.textContent = "Téléchargement…";
    texteEtat.className = "etat";
    return suivant(0).then(function () {
      Panneau.message(groupe.nom + " : installé pour le hors ligne");
      rafraichir();
    }).catch(function (e) {
      texteEtat.textContent = e.annule ? "Téléchargement interrompu : il reprendra là où il s'est arrêté." : "Échec : " + e.message;
      texteEtat.className = "etat alerte";
      barre.hidden = true;
      actions.textContent = "";
      actions.appendChild(Panneau.bouton(e.annule ? "Reprendre" : "Réessayer", function () { installerGroupe(groupe, etat, bloc); }, "primaire"));
      if (!e.annule) actions.appendChild(Panneau.bouton("Supprimer", function () { supprimerGroupe(etat); }, "danger"));
    });
  }

  function supprimerGroupe(etat) {
    Promise.all(etat.cles.map(function (c) { return Stockage.supprimer(c); })).then(rafraichir);
  }

  function blocGroupe(groupe, etat) {
    var el = Panneau.element;
    var bloc = el("div", "paquet");
    var titre = el("div", "titre");
    titre.appendChild(el("span", "", groupe.nom));
    titre.appendChild(el("span", "note", mo(etat.taille)));
    bloc.appendChild(titre);
    bloc.appendChild(el("p", "note", groupe.description));
    var texteEtat = el("div", "etat");
    bloc.appendChild(texteEtat);
    var barre = el("div", "progression");
    barre.hidden = true;
    barre.appendChild(document.createElement("div"));
    bloc.appendChild(barre);
    var actions = el("div", "actions");
    bloc.appendChild(actions);

    if (etat.complet && !etat.perime) {
      texteEtat.textContent = "Installé, disponible hors ligne" + (etat.osm ? " (données du " + etat.osm + ")" : "") + ".";
      texteEtat.className = "etat ok";
      actions.appendChild(Panneau.bouton("Supprimer", function () { supprimerGroupe(etat); }, "danger"));
    } else if (etat.complet && etat.perime) {
      texteEtat.textContent = "Installé, mais une version plus récente est disponible.";
      texteEtat.className = "etat alerte";
      actions.appendChild(Panneau.bouton("Mettre à jour", function () { installerGroupe(groupe, etat, bloc); }, "primaire"));
      actions.appendChild(Panneau.bouton("Supprimer", function () { supprimerGroupe(etat); }, "danger"));
    } else {
      texteEtat.textContent = etat.partiel ? "Installation incomplète." : LOCAL ? "Lu directement sur le disque de cet ordinateur." : "Non installé : nécessite le réseau.";
      actions.appendChild(Panneau.bouton(etat.partiel ? "Terminer l'installation" : LOCAL ? "Copier dans le navigateur" : "Installer", function () { installerGroupe(groupe, etat, bloc); }, LOCAL ? "secondaire" : "primaire"));
      if (etat.partiel) actions.appendChild(Panneau.bouton("Supprimer", function () { supprimerGroupe(etat); }, "danger"));
    }
    return bloc;
  }

  var jetonRafraichissement = 0;

  function rafraichir() {
    if (!corpsOuvert || !Panneau.estOuvert("horsligne")) return;
    var corps = corpsOuvert;
    var jeton = ++jetonRafraichissement; // deux rafraîchissements concurrents (fond puis contexte) : seul le dernier écrit
    corps.textContent = "";
    var el = Panneau.element;
    if (!Stockage.support()) {
      corps.appendChild(el("p", "note", "Ce navigateur ne permet pas de stocker les cartes (pas de système de fichiers privé). Sur iPhone, utilisez Safari ; sur Android, Chrome ou Firefox."));
      return;
    }
    var intro = el("p", "note", LOCAL
      ? "L'application tourne sur cet ordinateur : toutes les cartes sont lues sur son disque, sans internet — il n'y a rien à installer. Copier un paquet dans le navigateur ne sert que si vous comptez arrêter le serveur local."
      : "Les paquets s'enregistrent dans le navigateur, sur cet appareil. Sur iPhone, ajoutez l'application à l'écran d'accueil pour que Safari ne les efface pas.");
    corps.appendChild(intro);
    var attente = el("p", "note", "Vérification…");
    corps.appendChild(attente);
    Stockage.version().then(function (v) {
      var groupes = GROUPES.filter(function (g) { return g.cles.some(function (c) { return v.paquets[c]; }); });
      return Promise.all(groupes.map(function (g) { return etatGroupe(g, v); })).then(function (etats) {
        if (jeton !== jetonRafraichissement) return null;
        attente.remove();
        var blocs = groupes.map(function (g, i) { return blocGroupe(g, etats[i]); });
        /* Un seul geste pour l'essentiel : fond de carte + adresses. */
        var plan = [];
        groupes.forEach(function (g, i) { if ((g.id === "carte" || g.id === "adresses") && !etats[i].enCours) plan.push(i); });
        var aFaire = plan.filter(function (i) { return !etats[i].complet || etats[i].perime; });
        if (plan.length && !LOCAL) {
          var bloc = el("div", "paquet plan-fameck");
          var poids = 0;
          plan.forEach(function (i) { poids += etats[i].taille; });
          if (aFaire.length) {
            bloc.appendChild(Panneau.bouton((aFaire.length < plan.length || aFaire.some(function (i) { return etats[i].perime; }) ? "Mettre à jour" : "Télécharger") +
              " le plan de Fameck · " + mo(poids), function () {
              (function enchainer(k) {
                if (k >= aFaire.length) return;
                var i = aFaire[k];
                installerGroupe(groupes[i], etats[i], blocs[i]).then(function () { enchainer(k + 1); });
              })(0);
            }, "primaire bouton-plan"));
            bloc.appendChild(el("p", "note", "Fond de carte détaillé et adresses, pour ouvrir la carte et chercher sans réseau. " +
              "Les itinéraires à pied, à vélo et en voiture, les horaires de bus, le patrimoine et l'histoire sont déjà dans l'application."));
          } else {
            bloc.appendChild(el("p", "etat ok", "Plan de Fameck installé (" + mo(poids) + ") : carte, recherche et itinéraires fonctionnent sans réseau."));
          }
          corps.appendChild(bloc);
        }
        blocs.forEach(function (b) { corps.appendChild(b); });
        return Stockage.estime();
      });
    }).then(function (e) {
      if (!e || jeton !== jetonRafraichissement) return;
      var p = el("p", "note");
      p.textContent = "Espace utilisé par l'application : " + mo(e.usage || 0) +
        (e.quota ? " · disponible : " + mo(e.quota) : "") + ".";
      corps.appendChild(p);
    }).catch(function (e) {
      attente.textContent = "Impossible de lire la liste des paquets : " + e.message;
    });
  }

  function ouvrirPanneau() {
    corpsOuvert = Panneau.ouvrir("Cartes hors ligne", LOCAL ? "Tout est déjà sur cet ordinateur" : "Cartes et données sur l'appareil", "horsligne");
    rafraichir();
  }

  /* Indicateur permanent sur le bouton « Hors ligne » : état du réseau et
     disponibilité de la carte sans lui. */
  function majIndicateur() {
    var chip = document.getElementById("chip-horsligne");
    var enLigne = navigator.onLine !== false;
    var installee = Stockage.support() ? Stockage.etat("fond").then(function (e) { return e.installe; }).catch(function () { return false; }) : Promise.resolve(false);
    installee.then(function (ok) {
      if (LOCAL) {
        // serveur local : la carte est toujours là ; seul l'état d'internet varie
        ok = true;
        chip.textContent = enLigne ? "Local · internet disponible" : "Local · sans internet";
      } else {
        chip.textContent = enLigne ? (ok ? "En ligne · carte prête" : "En ligne · carte à télécharger")
                                   : (ok ? "Hors ligne · carte disponible" : "Hors ligne · carte absente");
      }
      chip.className = "chip chip-reseau " + (enLigne ? "en-ligne" : "hors-ligne") + (ok ? " carte-ok" : " carte-absente");
      chip.setAttribute("aria-label", chip.textContent + ". Gérer les cartes hors ligne.");
      var annonce = document.getElementById("annonce-reseau");
      if (annonce && annonce.textContent !== chip.textContent) annonce.textContent = chip.textContent;
    });
  }

  function initialiser() {
    enregistrerServiceWorker();
    document.getElementById("chip-horsligne").addEventListener("click", ouvrirPanneau);
    Stockage.surChangement(function () { rafraichir(); majIndicateur(); });
    window.addEventListener("online", majIndicateur);
    window.addEventListener("offline", majIndicateur);
    majIndicateur();
    // Premier lancement : si rien n'est installé, on le signale discrètement.
    if (Stockage.support() && !LOCAL) {
      Stockage.etat("fond").then(function (e) {
        if (!e.installe && !localStorage.getItem("fameck.avertiHorsLigne")) {
          localStorage.setItem("fameck.avertiHorsLigne", "1");
          Panneau.message("Pour utiliser la carte sans réseau : « Plus », puis « Cartes hors ligne »", 6000);
        }
      }).catch(function () {});
    }
  }

  return { initialiser: initialiser, ouvrirPanneau: ouvrirPanneau, local: LOCAL };
})();

Pwa.initialiser();
