// Tests de la lecture d'une séance (durée, distance, intensité) et de la bibliothèque : node test/seances.test.js
require("./sans-fiche");
const assert = require("node:assert/strict");
const c = require("../coach");

// À 1 min/km, estimerKm rend directement : minutes + kilomètres.
const lu = (texte) => c.estimerKm(texte, 60);
const p2 = (n) => String(n).padStart(2, "0");
const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };

// Coureur fictif, avec assez de volume pour que seule la lecture du déroulé puisse bloquer.
const ctx = (extra = {}) => ({
  aujourdhui: jour(0), horizon_fin: jour(13), allure_seuil: "5'00/km",
  semaines_passees: [{ km: 60 }, { km: 60 }, { km: 60 }, { km: 60 }],
  semaine_courante: { semaine: jour(0), km_deja_faits: 0, sorties_deja_faites: 0 },
  seances_prevues: [],
  etats: { douleur_recente: null, fatigue_haute: false, reference_volume_km: 60, semaine_allegee_due: false, plus_longue_sortie_30j_km: 15, plus_longue_sortie_30j_min: 90 },
  _allureCalcul: 330,
  ...extra,
});
const ajout = (description, extra = {}) => c.appliquerGardeFous(ctx(), { ajustements: [
  { action: "ajouter", event_id: 0, date: jour(8), type: "footing", nom: "Footing", description, distance_km: 0, intensite: "facile", raison: "", ...extra },
] }).changes[0];

const tests = [];
const test = (nom, fn) => tests.push([nom, fn]);
const table = (nom, lire, cas) => test(nom, () => { for (const [texte, attendu] of cas) assert.equal(lire(texte), attendu, JSON.stringify(texte)); });

table("durées : toutes les écritures sans ambiguïté sont lues en entier", lu, [
  ["- 1h30", 90], ["- 1h30m", 90], ["- 1h 30 facile", 90], ["- 1h05", 65], ["- 2h", 120], ["- 1,5h", 90],
  ["- 45min", 45], ["- 45 minutes facile", 45], ["- 10'", 10], ["- 10’ trot", 10], ["- 1'30\"", 1.5], ["- 1'30''", 1.5], ["- 1m30", 1.5], ["- 1m30s", 1.5],
  ["- 90s", 1.5], ["- 40-50m facile", 50], ["- 20m effort 3 sur 10", 20], ["- TEST 6 MIN à fond régulier 6m", 6],
]);
table("distances : km, mtr et miles", lu, [["- 5km", 5], ["- 7,5 km", 7.5], ["- 400mtr", 0.4], ["- 1 000mtr", 1], ["- 10mi", 16.1]]);
table("cibles : retirées sans emporter la durée voisine", lu, [
  ["- 75% 20m", 20], ["- 20m 75-82% Pace", 20], ["- 20m 90%-100% Pace", 20], ["- 90m à 8 km/h", 90],
  ["- 20m 5:30/km Pace", 20], ["- 20m à 5'30-6'00/km", 20], ["- 20s allure 5 km", 0.3],
]);
table("répétitions : comptées au plus haut", lu, [
  ["6x\n- 5m\n\n- 10m", 40], ["Main set 6x\n- 5m", 30], ["Bloc 6 x\n- 5m", 30], ["6×\n- 5m", 30],
  ["6x\n\n- 5m", 30], ["6x\n\n\n\n- 5m", 30], ["Main set 6x\n\n- 5m", 30], ["2x\n8x\n- 5m", 80], ["0x\n- 60m", 60], ["- 6x400mtr", 2.4],
  ["Seuil 3x\n\nÉchauffement\n- 20m", 20], // un titre qui finit par « 3x » ne répète pas l'échauffement
  ["Séance 3 x 8 min\n\n- 20m\n\n3x\n- 8m\n- 2m", 50],
]);

test("une étape illisible au milieu d'étapes lisibles bloque la proposition", () => {
  for (const etape of ["- Footing facile", "- 45:00", "- 6x400mtr", "- 400 mètres", "- 400mtr récup 1m30s", "- 2km + 3km", "- 8m 4:30/km Pace", "- 8m 175bpm", "- 0m", "- Reste relâché"]) {
    const a = ajout(`- 20m 74-81% Pace\n${etape}\n- 10m 74-81% Pace`);
    assert.equal(a.ok, false, etape);
    assert.ok(a.blocages.some((b) => b.includes(etape)), `${etape} : la ligne est citée`);
  }
  for (const texte of ["6x 400mtr\n- 10m", "6x 400mtr\n\n- 10m", "2x\n8x\n- 30s", "2x\n- 5m\n8x\n- 30s", "• 90m footing\n- 10m", "6 fois\n- 1m"]) {
    assert.match(ajout(texte).blocages.join(), /Déroulé à corriger/, JSON.stringify(texte));
  }
});

test("un déroulé bien écrit, avec conseils sans tiret, passe", () => {
  for (const texte of ["Reste relâché, bois toutes les 20 min.\n- 45min facile", "Séance de 40 min\n---\n- 40m 74-81% Pace", "- 1h10 facile"]) {
    assert.deepEqual(ajout(texte).blocages, [], texte);
  }
});

test("une sortie trop longue écrite « 1h50 » est bloquée par la règle des +10 %", () => {
  assert.match(ajout("- 1h50 facile").blocages.join(), /plus longue sortie/);
});

test("une séance prévue mal écrite est gardée, jamais bloquée", () => {
  const prevue = { event_id: 5, date: jour(8), nom: "Footing", description: "- Footing facile", km_estimes: 7, realisee: false, protegee: false };
  assert.equal(c.appliquerGardeFous(ctx({ seances_prevues: [prevue] }), { ajustements: [] }).changes[0].ok, true);
});

table("intensité : cibles, zones, effort et mots manquants", c.intensiteDetectee, [
  ["- 8m Z4 Pace", "dure"], ["- 8m Z5 HR", "dure"], ["- 8m Z3-Z4 Pace", "dure"], ["- 20m Z3 Pace", "moderee"], ["- 40m Z2 Pace", "facile"], ["- 40m Z1-Z2 HR", "facile"],
  ["- 8m 90%-100% Pace", "dure"], ["- 8m 100-90% Pace", "dure"], ["- 8m 97.5% Pace", "dure"], ["- 8m 97-100%", "dure"], ["- 40m 74-81%", "facile"],
  ["- 8m effort 7-8 sur 10", "dure"], ["- 8m effort 8/10", "dure"], ["- 20m effort 5-6 sur 10", "moderee"], ["- 40m effort 3-4 sur 10", "facile"],
  ["- 8m 95% VMA", "dure"], ["- 20m 75% de la VMA", "moderee"], ["Footing (60-70 % VMA)\n- 40m", "facile"],
  ["Allure du semi", "dure"], ["- 6m rythme 10 km", "dure"], ["Allure 5 km", "dure"], ["Allure course", "moderee"], ["Allure du marathon", "moderee"],
  ["10 x sprint", "dure"], ["Bosses", "dure"], ["- 1m vite", "dure"], ["- 45s fort", "dure"], ["Co\u0302tes courtes", "dure"], ["Footing 10 km\n- 10km", "facile"],
]);
table("intensité : faux positifs sans ambiguïté", c.intensiteDetectee, [
  ["Teste ton gel, déjà testé", "facile"], ["Travail pulmonaire", "facile"], ["Ralentis temporairement", "facile"], ["Voir Intervals.icu", "facile"],
  ["Rapide mais pas un sprint", "facile"], ["Sans fractionné", "facile"], ["Le parc à côté", "facile"],
  ["Pas de test : VMA 6x", "dure"], ["8m juste sous le seuil", "dure"], ["Test 5 km", "dure"], ["Tempo 20 min", "dure"],
]);

table("intensité : zones, sans les confondre avec une distance, une durée ou un nombre", c.intensiteDetectee, [
  ["Endurance Z2 - 6 km\n- 6km", "facile"], ["Footing Z2 - 5km", "facile"], ["Footing zone 2 - 5 x 20s", "facile"], ["Footing Z2 - 5 accélérations", "facile"], ["Footing Z2 à 5'30", "facile"], ["Z2 - 1h", "facile"],
  ["Z2-3 HR", "moderee"], ["Zones 2 - 3", "moderee"], ["Zone 2 - zone 3", "moderee"], ["Zone 3 - 4", "dure"], ["Z3 à Z4, puis 5 min de trot", "dure"], ["Zones 3 et 4", "dure"],
  ["Footing\n- 20s vite mais pas à fond", "facile"], ["Footing, jamais à fond", "facile"], ["20 min à fond", "dure"],
]);
table("intensité : fractions répétées sans mot de séance", c.intensiteDetectee, [
  ["8x400", "dure"], ["10 × 200 m récup 1 min trot", "dure"], ["5 x 1 000 m", "dure"], ["5x1km", "dure"], ["3 x 5 km", "moderee"], ["Allure marathon 4 x 1 km", "moderee"],
  ["Piste\n8x\n- 400mtr\n- 1m30s trot", "dure"], ["Piste\n5x\n- 1km\n- 100mtr marche", "dure"], ["Club\n- 200mtr rapide", "dure"], ["Club\n- 1000mtr vite", "dure"],
  // accélérations, course-marche, footing en boucles, allure déjà donnée : faciles
  ["Footing + 6 x 100 m\n6x\n- 100mtr vite\n- 1m trot", "facile"], ["Course-marche 10 x 200 m\n10x\n- 200mtr footing\n- 200mtr marche", "facile"], ["Reprise 8 x 400 m footing / 100 m marche", "facile"],
  ["Footing\n4x\n- 1km 74-81% Pace\n- 1m marche", "facile"], ["Footing\n4x\n- 1km effort 3 sur 10", "facile"], ["Sortie longue, bois 3 x 200 ml", "facile"], ["Footing 2 x 20 min", "facile"],
]);

test("bibliothèque : aucun modèle n'a d'étape illisible", () => {
  for (const s of c.SEANCES) for (const version of ["pace", "texte"]) {
    assert.doesNotMatch(ajout(s.modele[version], { type: s.id, nom: s.modele.nom }).blocages.join(), /Déroulé/, `${s.id} (${version})`);
  }
});

test("bibliothèque : VMA longue, récupération proche de la durée d'effort (fiche vma_longue)", () => {
  const { modele } = c.SEANCES.find((s) => s.id === "vma_longue");
  // 1 km à 108-112 % de l'allure seuil, VMA fictive de 14 km/h : 60 / (14 × 0,85 × 1,10) = 4,6 min
  for (const version of ["pace", "texte"]) {
    const recup = Number(modele[version].match(/1km[^\n]*\n- \D*(\d+)m/)[1]);
    assert.ok(recup / 4.6 > 0.8 && recup / 4.6 <= 1.1, `${version} : ${recup} min`);
  }
});

let echecs = 0;
for (const [nom, fn] of tests) {
  try { fn(); console.log("ok -", nom); } catch (e) { echecs++; console.error(`ÉCHEC - ${nom}\n${e.message}`); }
}
if (echecs) process.exit(1);
console.log(`\n${tests.length} tests réussis.`);
