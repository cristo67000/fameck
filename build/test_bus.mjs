// Vérifications des horaires de bus hors ligne et de l'itinéraire en bus (data/bus.json).
// Usage : node build/test_bus.mjs
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const racine = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
// bus.js vit dans la page : on lui fournit le strict nécessaire
const faux = () => ({ appendChild() {}, addEventListener() {}, style: {}, setAttribute() {} });
globalThis.window = globalThis;
globalThis.document = { createElement: faux, contains: () => false };
Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
globalThis.Panneau = { element: faux, surFermeture() {}, bouton: faux, ouvrir: faux, message() {} };
globalThis.Carte = { instance: () => ({ getSource: () => null, fitBounds() {} }), surStyle() {}, reglage: () => true };
globalThis.Navigation = { distanceTexte: (m) => Math.round(m) + " m" };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(readFileSync(path.join(racine, url), "utf8")) });
const Routage = require(path.join(racine, "routage.js"));
const brut = gunzipSync(readFileSync(path.join(racine, "data", "graphe.bin")));
Routage.installer(brut.buffer.slice(brut.byteOffset, brut.byteOffset + brut.byteLength));
globalThis.Routage = Routage;
const Bus = require(path.join(racine, "bus.js"));

let echecs = 0, n = 0;
function verifier(nom, condition, detail) { n++; if (!condition) echecs++; console.log((condition ? "  ok   " : "  ÉCHEC ") + nom + (detail ? " — " + detail : "")); }

const d = await Bus.charger();
const e = await Bus.etat();
verifier("horaires chargés", e.arrets > 900 && e.lignes > 60 && e.courses > 4000, e.arrets + " arrêts, " + e.lignes + " lignes, " + e.courses + " courses, valables " + e.valide.join(" → "));
// un mardi de période scolaire, 7 h 30 à Paris (6 h 30 UTC en hiver)
const mardi = new Date(Date.UTC(2027, 0, 12, 6, 30));
const samedi = new Date(Date.UTC(2027, 0, 16, 9, 0));
const dimanche = new Date(Date.UTC(2027, 0, 17, 9, 0));
const arret = (nom, pres) => {
  let meilleur = -1, dmin = 1e9;
  d.arrets.forEach((a, i) => { if (a[0].toLowerCase() === nom.toLowerCase()) { const dist = Math.hypot((a[1] - pres[0]) * 72600, (a[2] - pres[1]) * 111320); if (dist < dmin) { dmin = dist; meilleur = i; } } });
  return meilleur;
};
const mermoz = arret("Mermoz", [6.10669, 49.30205]), chapelle = arret("Chapelle St Nicolas", [6.09236, 49.30773]);
verifier("arrêts de Fameck retrouvés", mermoz !== -1 && chapelle !== -1, "Mermoz n° " + mermoz + ", Chapelle St Nicolas n° " + chapelle);
const dm = Bus.departs(mermoz, mardi, 0, 120);
verifier("départs à Mermoz un mardi à 7 h 30", dm.length >= 6 && dm.every((x) => x.dans >= 0 && x.dans <= 120),
  dm.length + " départs en 2 h : " + dm.slice(0, 6).map((x) => d.lignes[x.ligne][0] + " " + Bus.hhmm(x.minutes) + " → " + x.vers).join(" | "));
const ds = Bus.departs(mermoz, samedi, 0, 120), dd = Bus.departs(mermoz, dimanche, 0, 600);
verifier("moins de bus le samedi, aucun le dimanche à Fameck", ds.length < dm.length && dd.length === 0, "samedi " + ds.length + ", dimanche " + dd.length);
const P = {
  mairie: { lon: 6.1025, lat: 49.3045, nom: "Mairie de Fameck" },
  morlange: { lon: 6.08533, lat: 49.30693, nom: "Chapelle de Morlange" },
  thionville: { lon: 6.1697, lat: 49.3535, nom: "Gare de Thionville" },
  hayange: { lon: 6.0625, lat: 49.3297, nom: "Hayange" },
  uckange: { lon: 6.15631, lat: 49.30335, nom: "Gare d'Uckange" },
  guenange: { lon: 6.2053, lat: 49.2994, nom: "Guénange" },
  amneville: { lon: 6.1425, lat: 49.2603, nom: "Amnéville" },
  metz: { lon: 6.1767, lat: 49.1098, nom: "Metz gare routière" },
};
for (const [nom, de, a] of [["mairie → gare de Thionville", P.mairie, P.thionville], ["mairie → Hayange", P.mairie, P.hayange], ["mairie → gare d'Uckange", P.mairie, P.uckange],
                           ["mairie → Guénange", P.mairie, P.guenange], ["Morlange → gare de Thionville", P.morlange, P.thionville], ["mairie → Metz (car Fluo)", P.mairie, P.metz]]) {
  try {
    const t0 = performance.now();
    const it = await Bus.itineraire(de, a, mardi);
    const ms = performance.now() - t0;
    const coherent = it.heureArrivee > it.heureDepart && it.troncons.filter((t) => t.type === "bus").every((t) => t.arrivee >= t.depart) &&
      it.troncons.every((t, i) => t.type !== "bus" || i === 0 || true) && it.geometrie.length > 10 && it.heureDepart >= 7 * 60 + 25;
    verifier("bus " + nom, coherent, it.resume + " · marche " + it.marche + " m · " + Math.round(it.duree / 60) + " min · " + ms.toFixed(0) + " ms");
  } catch (err) { verifier("bus " + nom, false, err.message); }
}
// chaînage : chaque bus part après l'arrivée du précédent
const it = await Bus.itineraire(P.morlange, P.thionville, mardi);
let ordre = true, avant = it.heureDepart;
for (const t of it.troncons) { if (t.type === "bus") { if (t.depart < avant) ordre = false; avant = t.arrivee; } else avant += 0; }
verifier("correspondances dans l'ordre du temps", ordre, it.etapes.map((e) => e.instruction).join(" → "));
try {
  const dim = await Bus.itineraire(P.mairie, P.thionville, dimanche);
  verifier("un dimanche : trajet reporté ou trouvé plus loin", dim.lendemain || dim.marche > 0, dim.resume);
} catch (err) { verifier("un dimanche : refus expliqué", /aucun trajet/.test(err.message), err.message); }
console.log("\n" + (n - echecs) + " / " + n + " vérifications réussies");
process.exit(echecs ? 1 : 0);
