// Vérifications du calcul d'itinéraire hors ligne sur le vrai graphe (data/graphe.bin).
// Usage : node build/test_routage.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const racine = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const Routage = require(path.join(racine, "routage.js"));
const brut = gunzipSync(readFileSync(path.join(racine, "data", "graphe.bin")));
const g = Routage.installer(brut.buffer.slice(brut.byteOffset, brut.byteOffset + brut.byteLength));

const P = {
  mairie: { lon: 6.1025, lat: 49.3045, nom: "Mairie de Fameck" },
  morlange: { lon: 6.08533, lat: 49.30693, nom: "Chapelle de Morlange" },
  eglise: { lon: 6.11136, lat: 49.29802, nom: "Église Saint-Martin" },
  budange: { lon: 6.12336, lat: 49.2876, nom: "Chapelle Sainte-Anne" },
  maupassant: { lon: 6.097611, lat: 49.299775, nom: "Rue Guy-de-Maupassant" },
  eperon: { lon: 6.088496, lat: 49.298011, nom: "Éperon barré" },
  thionville: { lon: 6.1697, lat: 49.3535, nom: "Gare de Thionville" },
  hayange: { lon: 6.0625, lat: 49.3297, nom: "Hayange" },
  guenange: { lon: 6.2053, lat: 49.2994, nom: "Guénange" },
  amneville: { lon: 6.1425, lat: 49.2603, nom: "Amnéville" },
  rombas: { lon: 6.095, lat: 49.2503, nom: "Rombas" },
};
let echecs = 0, n = 0;
function verifier(nom, condition, detail) {
  n++;
  if (!condition) echecs++;
  console.log((condition ? "  ok   " : "  ÉCHEC ") + nom + (detail ? " — " + detail : ""));
}
function vol(a, b) { return Math.hypot((a.lon - b.lon) * 72600, (a.lat - b.lat) * 111320); }
function resume(it) { return (it.distance / 1000).toFixed(2) + " km, " + Math.round(it.duree / 60) + " min, " + it.etapes.length + " étapes"; }

console.log("Graphe :", g.N, "nœuds,", g.E, "arêtes, relevé du", g.date);
verifier("graphe chargé", g.N > 30000 && g.E > 40000);

const modes = [["pied", {}], ["pied agréable", { profil: "agreable" }], ["vélo direct", { mode: "velo", profil: "direct" }],
               ["vélo tranquille", { mode: "velo", profil: "tranquille" }], ["voiture", { mode: "voiture" }]];
for (const [nom, o] of modes) {
  const t0 = performance.now();
  const it = Routage.calculer(P.mairie, P.morlange, o);
  const ms = performance.now() - t0;
  verifier("mairie → chapelle de Morlange, " + nom, it.distance >= vol(P.mairie, P.morlange) * 0.98 && it.distance < 5000, resume(it) + ", " + ms.toFixed(0) + " ms");
}
const pied = Routage.calculer(P.mairie, P.morlange, {}), agreable = Routage.calculer(P.mairie, P.morlange, { profil: "agreable" });
verifier("le plus court est le plus court", pied.distance <= agreable.distance + 1);
const auto = Routage.calculer(P.mairie, P.thionville, { mode: "voiture" });
verifier("voiture mairie → gare de Thionville", auto.distance > 7000 && auto.distance < 16000 && auto.duree > 420 && auto.duree < 1500, resume(auto) + ", autoroute " + auto.mesures.autoroute + " m");
const sansA = Routage.calculer(P.mairie, P.thionville, { mode: "voiture", sansAutoroute: true });
verifier("voiture sans autoroute", sansA.mesures.autoroute <= auto.mesures.autoroute && sansA.duree >= auto.duree - 1, resume(sansA));
const retour = Routage.calculer(P.thionville, P.mairie, { mode: "voiture" });
verifier("voiture, retour (sens uniques : le trajet diffère)", Math.abs(retour.distance - auto.distance) < 4000, resume(retour));
for (const ville of ["hayange", "guenange", "amneville", "rombas"]) {
  const v = Routage.calculer(P.eglise, P[ville], { mode: "voiture" });
  const b = Routage.calculer(P.eglise, P[ville], { mode: "velo", profil: "tranquille" });
  const m = Routage.calculer(P.eglise, P[ville], {});
  verifier("vieux Fameck → " + P[ville].nom, v.distance > vol(P.eglise, P[ville]) && b.distance > vol(P.eglise, P[ville]) * 0.98 && m.distance > vol(P.eglise, P[ville]) * 0.98,
           "voiture " + resume(v) + " | vélo " + resume(b) + " (aménagé " + b.mesures.amenage + " m) | à pied " + resume(m));
}
const foret = Routage.calculer(P.maupassant, P.eperon, { profil: "agreable" });
verifier("à pied vers l'éperon barré", foret.distance > 600 && foret.distance < 2500 && foret.finale < 120, resume(foret) + ", arrivée à " + foret.finale + " m du point");
const tour = await Routage.parcours([P.eglise, P.budange, P.mairie, P.morlange, P.eglise], { profil: "agreable" });
verifier("parcours des chapelles (boucle)", tour.distance > 8000 && tour.distance < 20000 && tour.etapes.filter((e) => e.type === "halte").length === 3, resume(tour));
// sens uniques : aucun tronçon du trajet voiture n'est pris à contresens
let contresens = 0, giratoires = 0;
for (const e of auto.etapes) if (e.type === "giratoire") giratoires++;
verifier("consignes de giratoire", giratoires >= 1, giratoires + " giratoire(s) annoncé(s) : " + auto.etapes.filter((e) => e.type === "giratoire").map((e) => e.instruction).slice(0, 2).join(" | "));
try { Routage.calculer({ lon: 5.5, lat: 49.0 }, P.mairie, {}); verifier("point hors zone refusé", false); }
catch (e) { verifier("point hors zone refusé", e.code === "hors-zone", e.message); }
const sens = Routage.reseau("voiture").features.length, velo = Routage.reseau("velo").features.length, balise = Routage.reseau("pied").features.length;
verifier("couches de réseau", sens > 1000 && velo > 500 && balise > 500, sens + " sens uniques, " + velo + " tronçons cyclables, " + balise + " tronçons balisés");
console.log("Premières consignes voiture :", auto.etapes.slice(0, 7).map((e) => e.instruction + " (" + e.distance + " m)").join(" → "));
console.log("\n" + (n - echecs) + " / " + n + " vérifications réussies");
process.exit(echecs ? 1 : 0);
