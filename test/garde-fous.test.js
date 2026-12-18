// Tests des garde-fous du coach IA, sans appel à Claude : npm test
const assert = require("node:assert/strict");
const c = require("../coach");

const p2 = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
let BASE = new Date(); // "aujourd'hui" des tests ; on rejoue tout pour 7 jours de semaine différents
const plus = (n) => { const d = new Date(BASE.getFullYear(), BASE.getMonth(), BASE.getDate()); d.setDate(d.getDate() + n); return d; };
const jour = (n) => iso(plus(n));
const lundiDe = (n) => { const d = plus(n); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
const lundiProchain = (k) => { const d = lundiDe(7); d.setDate(d.getDate() + k); return iso(d); };

function ctx(extra = {}) {
  return {
    aujourdhui: jour(0), horizon_fin: jour(13), allure_seuil: null,
    semaines_passees: [{ km: 15 }, { km: 18 }, { km: 12 }, { km: 20 }],
    semaine_courante: { semaine: iso(lundiDe(0)), km_deja_faits: 0, sorties_deja_faites: 0 },
    seances_prevues: [
      { event_id: 1, date: jour(1), nom: "Test VMA - demi-Cooper 6 min", description: "- 20m footing\n- 6m test", km_estimes: 5, realisee: false, protegee: true },
      { event_id: 2, date: jour(3), nom: "Footing", description: "- 40m footing", km_estimes: 7, realisee: false, protegee: false },
    ],
    etats: { douleur_recente: null, fatigue_haute: false, reference_volume_km: 20, semaine_allegee_due: false },
    _allureCalcul: 330,
    ...extra,
  };
}
const run = (cx, ajustements) => c.appliquerGardeFous(cx, { ajustements }).changes;
const trouve = (ch, f) => ch.find(f);
let n = 0;
const tests = [];
const test = (nom, fn) => tests.push([nom, fn]);

test("estimation : 10x400 m + 1m30 récup + 20 min échauffement", () => {
  const km = c.estimerKm("- 20m 75-82% Pace\n\n10x\n- 400mtr 115-120% Pace\n- 1m30s 60-70% Pace\n\n- 10m 75% Pace", 300);
  // 30 min à 5'00 = 6 km, 4 km de 400, 15 min de récup = 3 km -> 13 km
  assert.equal(km, 13);
});

test("distance sous-estimée par Claude : le code la recalcule et bloque", () => {
  const ch = run(ctx({ seances_prevues: [] }), [{ action: "ajouter", event_id: 0, date: lundiProchain(2), nom: "Footing", description: "- 150m footing", distance_km: 2, intensite: "facile", raison: "" }]);
  const a = trouve(ch, (x) => x.action === "ajouter");
  assert.ok(a.km > 20, "150 min ne peut pas faire 2 km");
  assert.equal(a.ok, false, "doit dépasser le plafond hebdo de 22 km");
});

test("déroulé illisible : bloqué au lieu de croire la distance de Claude", () => {
  const ch = run(ctx({ seances_prevues: [] }), [{ action: "ajouter", event_id: 0, date: lundiProchain(2), nom: "Footing", description: "Footing tranquille 40min", distance_km: 3, intensite: "facile", raison: "" }]);
  assert.match(trouve(ch, (x) => x.action === "ajouter").blocages.join(), /sans étape lisible/);
});

test("+10 % : un ajout raisonnable passe, un ajout excessif est bloqué", () => {
  const cx = ctx({ seances_prevues: [] });
  const ok = run(cx, [{ action: "ajouter", event_id: 0, date: lundiProchain(1), nom: "Footing", description: "- 50m footing", distance_km: 9, intensite: "facile", raison: "" }]);
  assert.equal(ok[0].ok, true);
  const ko = run(cx, [{ action: "ajouter", event_id: 0, date: lundiProchain(1), nom: "Longue", description: "- 25km sortie longue", distance_km: 25, intensite: "facile", raison: "" }]);
  assert.equal(ko[0].ok, false);
  assert.match(ko[0].blocages.join(), /plafond/);
});

test("le test VMA est protégé contre Claude", () => {
  const ch = run(ctx(), [{ action: "supprimer", event_id: 1, date: jour(1), nom: "", description: "", distance_km: 0, intensite: "repos", raison: "" }]);
  assert.equal(trouve(ch, (x) => x.event_id === 1).ok, false);
  const ch2 = run(ctx(), [{ action: "modifier", event_id: 1, date: jour(1), nom: "Footing", description: "- 30m footing", distance_km: 5, intensite: "facile", raison: "" }]);
  assert.equal(trouve(ch2, (x) => x.event_id === 1).ok, false);
});

test("fatigue haute : séance dure bloquée", () => {
  const cx = ctx(); cx.etats.fatigue_haute = true;
  const ch = run(cx, [{ action: "modifier", event_id: 2, date: jour(3), nom: "Seuil 3x8", description: "- 15m footing\n\n3x\n- 8m seuil\n- 2m footing\n\n- 10m footing", distance_km: 8, intensite: "moderee", raison: "" }]);
  const m = trouve(ch, (x) => x.event_id === 2);
  assert.equal(m.intensite, "dure", "le code détecte « seuil » même si Claude dit modérée");
  assert.equal(m.ok, false);
});

test("allure seuil non réglée : cibles % Pace bloquées", () => {
  const ch = run(ctx(), [{ action: "modifier", event_id: 2, date: jour(3), nom: "Footing", description: "- 40m 75-82% Pace", distance_km: 7, intensite: "facile", raison: "" }]);
  assert.match(trouve(ch, (x) => x.event_id === 2).blocages.join(), /allure seuil/);
});

test("mélange allure + FC bloqué", () => {
  const ch = run(ctx({ allure_seuil: "4'52/km" }), [{ action: "modifier", event_id: 2, date: jour(3), nom: "Footing", description: "- 20m 75-82% Pace\n- 20m 70-80% LTHR", distance_km: 7, intensite: "facile", raison: "" }]);
  assert.match(trouve(ch, (x) => x.event_id === 2).blocages.join(), /mélangées/);
});

test("deux séances le même jour bloquées", () => {
  const ch = run(ctx(), [{ action: "ajouter", event_id: 0, date: jour(3), nom: "Footing", description: "- 20m footing", distance_km: 3, intensite: "facile", raison: "" }]);
  assert.match(trouve(ch, (x) => x.action === "ajouter").blocages.join(), /Deux séances/);
});

test("passé et après l'horizon bloqués", () => {
  const ch = run(ctx(), [
    { action: "ajouter", event_id: 0, date: jour(-1), nom: "Footing", description: "- 20m footing", distance_km: 3, intensite: "facile", raison: "" },
    { action: "ajouter", event_id: 0, date: jour(20), nom: "Footing", description: "- 20m footing", distance_km: 3, intensite: "facile", raison: "" },
  ]);
  assert.ok(ch.filter((x) => x.action === "ajouter").every((x) => !x.ok));
});

test("sélection partielle : « ajouter » sans le « supprimer » associé est refusé à l'application", () => {
  const cx = ctx({ seances_prevues: [
    { event_id: 2, date: lundiProchain(1), nom: "Footing", description: "- 60m footing", km_estimes: 11, realisee: false, protegee: false },
    { event_id: 3, date: lundiProchain(3), nom: "Footing", description: "- 60m footing", km_estimes: 11, realisee: false, protegee: false },
  ] });
  const { changes } = c.appliquerGardeFous(cx, { ajustements: [
    { action: "supprimer", event_id: 2, date: lundiProchain(1), nom: "", description: "", distance_km: 0, intensite: "repos", raison: "" },
    { action: "ajouter", event_id: 0, date: lundiProchain(2), nom: "Longue", description: "- 60m footing", distance_km: 11, intensite: "facile", raison: "" },
  ] });
  assert.ok(changes.every((x) => x.ok), "ensemble, ça passe");
  const iAjout = changes.findIndex((x) => x.action === "ajouter");
  const iSuppr = changes.findIndex((x) => x.action === "supprimer");
  assert.throws(() => c.verifierSelection(cx, changes, [iAjout]), /enfreint/);
  assert.doesNotThrow(() => c.verifierSelection(cx, changes, [iAjout, iSuppr]));
  assert.doesNotThrow(() => c.verifierSelection(cx, changes, [iSuppr]), "un allègement seul passe toujours");
});

test("semaine allégée due : plafond à 80 % de la dernière semaine", () => {
  const cx = ctx({ seances_prevues: [] }); cx.etats.semaine_allegee_due = true;
  const ch = run(cx, [{ action: "ajouter", event_id: 0, date: jour(0), nom: "Footing", description: "- 100m footing", distance_km: 18, intensite: "facile", raison: "" }]);
  assert.equal(ch[0].ok, false);
});

test("douleur : proposition de repos, test VMA inclus, sans Claude", () => {
  const cx = ctx(); cx.etats.douleur_recente = { date: jour(0), blessure: 2 };
  const prop = c.propositionDouleur(cx);
  const { changes } = c.appliquerGardeFous(cx, prop, { source: "regle_douleur" });
  const sup = changes.filter((x) => x.action === "supprimer");
  assert.deepEqual(sup.map((x) => x.event_id).sort(), [1]); // seule la séance des 3 prochains jours
  assert.ok(sup.every((x) => x.ok));
  assert.match(prop.analyse, /consulte/);
});

test("douleur : aucune séance dure ne peut être ajoutée", () => {
  const cx = ctx(); cx.etats.douleur_recente = { date: jour(0), blessure: 2 };
  const ch = run(cx, [{ action: "ajouter", event_id: 0, date: jour(9), nom: "VMA 10x400", description: "- 20m footing\n\n10x\n- 400mtr vite\n- 1m récup", distance_km: 6, intensite: "dure", raison: "" }]);
  assert.equal(trouve(ch, (x) => x.action === "ajouter").ok, false);
});

test("intensité détectée", () => {
  assert.equal(c.intensiteDetectee("- 40m 75-82% Pace"), "facile");
  assert.equal(c.intensiteDetectee("- 8m 97-103% Pace"), "dure");
  assert.equal(c.intensiteDetectee("Footing\n- 40m tranquille"), "facile");
});

// Rejoue tous les tests avec un "aujourd'hui" différent pour chaque jour de la semaine
const depart = new Date(2026, 11, 14); // un lundi
for (let k = 0; k < 7; k++) {
  BASE = new Date(depart.getFullYear(), depart.getMonth(), depart.getDate() + k);
  for (const [nom, fn] of tests) {
    try { fn(); n++; } catch (e) { console.error(`ÉCHEC (${iso(BASE)}) - ${nom}`); throw e; }
  }
}
for (const [nom] of tests) console.log("ok -", nom);
console.log(`\n${tests.length} tests × 7 jours de la semaine = ${n} vérifications réussies.`);
