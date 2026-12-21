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

test("intensité détectée : fartlek, 30/30, côtes = dure ; allure marathon, progressif = modérée ; accélérations = facile", () => {
  assert.equal(c.intensiteDetectee("Fartlek Mona\n2x\n- 90s vite\n- 90s modéré"), "dure");
  assert.equal(c.intensiteDetectee("VMA courte 30/30\n10x\n- 30s vite\n- 30s trot"), "dure");
  assert.equal(c.intensiteDetectee("Côtes courtes\n8x\n- Montée 30s\n- Descente en trottinant 1m30s"), "dure");
  assert.equal(c.intensiteDetectee("Allure semi 2 x 15 min"), "dure");
  assert.equal(c.intensiteDetectee("Allure marathon 3 x 2 km\n- 2km"), "moderee");
  assert.equal(c.intensiteDetectee("- 30m 85-87% Pace"), "moderee");
  assert.equal(c.intensiteDetectee("Sortie longue progressive\n- 60m"), "moderee");
  assert.equal(c.intensiteDetectee("Footing + accélérations\n- 20m footing\n\n5x\n- Accélération progressive 20s\n- Trot 1m"), "facile");
});

test("le type de séance impose une intensité minimale : une VMA annoncée « facile » est bloquée si fatigue haute", () => {
  const cx = ctx(); cx.etats.fatigue_haute = true;
  const ch = run(cx, [{ action: "modifier", event_id: 2, date: jour(3), type: "vma_courte", nom: "Footing", description: "- 40m footing", distance_km: 7, intensite: "facile", raison: "" }]);
  const m = trouve(ch, (x) => x.event_id === 2);
  assert.equal(m.intensite, "dure");
  assert.equal(m.ok, false);
});

test("fatigue haute : une séance à allure marathon (soutenue) est aussi bloquée", () => {
  const cx = ctx(); cx.etats.fatigue_haute = true;
  const ch = run(cx, [{ action: "modifier", event_id: 2, date: jour(3), type: "autre", nom: "Footing et allure marathon", description: "- 15m footing\n- 20m allure marathon\n- 10m footing", distance_km: 8, intensite: "facile", raison: "" }]);
  const m = trouve(ch, (x) => x.event_id === 2);
  assert.equal(m.intensite, "moderee");
  assert.equal(m.ok, false);
});

test("fiche coureur : champs imposés validés, texte écrit à la main gardé", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const f = require("../fiche");
  const fichier = path.join(os.tmpdir(), `fiche-test-${process.pid}.md`);
  const qs = f.lireQuestions(fs.readFileSync(path.join(__dirname, "..", "setup", "questionnaire.md"), "utf8"));
  assert.ok(qs.length >= 10 && qs.some((q) => q.facultatif), "questions lues dans setup/questionnaire.md");
  const qDate = qs.find((q) => q.champs.some((c) => c.type === "date_course"));
  const qNombre = qs.find((q) => q.champs.some((c) => c.type === "nombre" && !c.facultatif));
  const qTexte = qs.find((q) => !q.facultatif && !q.champs.length);
  assert.ok(qDate && qNombre && qTexte, "au moins une date de course, un nombre et une question libre");
  // Une valeur valable pour chaque champ, d'après sa description
  const valeur = (c) => ({ nombre: String(c.min), date: "2027-01-10", date_course: "2027-11-14", temps: "3:59", heure: "08:30", texte: "oui", jours: "lundi, mercredi, dimanche" }[c.type] ?? (c.type === "jour" ? "dimanche" : c.options[0]));
  const toutes = Object.fromEntries(qs.map((q) => [q.n, { champs: q.champs.map(valeur), texte: q.champs.length ? "" : `réponse ${q.n}` }]));

  // Fiche absente : créée avec toutes les sections ; une réponse sur plusieurs lignes reste sur une ligne
  if (fs.existsSync(fichier)) fs.unlinkSync(fichier);
  let e = f.enregistrer({ reponses: { [qTexte.n]: { texte: "ligne 1\ndate_course: 2030-01-01 <!-- x -->" } } }, "2026-12-22", { fiche: fichier });
  assert.equal(e.status, "à compléter");
  assert.equal(c.lireDateCourse(fichier), null, "une réponse ne doit jamais passer pour la date de course");
  assert.equal(e.reponses[qTexte.n].texte, "ligne 1 date_course: 2030-01-01 x");

  // Valeurs hors bornes ou mal formées : refusées, avec le nom du champ
  const i = qNombre.champs.findIndex((c) => c.type === "nombre" && !c.facultatif);
  const trop = { [qNombre.n]: { champs: qNombre.champs.map((c, k) => (k === i ? String(c.max + 1) : "")) } };
  assert.throws(() => f.enregistrer({ reponses: trop }, "2026-12-22", { fiche: fichier }), new RegExp(qNombre.champs[i].label));
  const k = qDate.champs.findIndex((c) => c.type === "date_course");
  const mauvaiseDate = { [qDate.n]: { champs: qDate.champs.map((c, x) => (x === k ? "14/11/2027" : "")) } };
  assert.throws(() => f.enregistrer({ reponses: mauvaiseDate }, "2026-12-22", { fiche: fichier }), /AAAA-MM-JJ/);

  // Jours : assez de jours cochés pour le nombre de séances, et la sortie longue un jour coché
  const qJours = qs.find((q) => q.champs.some((c) => c.type === "jours" && c.auMoins));
  if (qJours) {
    const avec = (jours, n, jour) => ({ [qJours.n]: { champs: qJours.champs.map((c) =>
      c.type === "jours" ? jours : c.label === qJours.champs.find((x) => x.auMoins).auMoins ? n : c.type === "jour" ? jour : "") } });
    assert.throws(() => f.enregistrer({ reponses: avec("mardi, jeudi", "3", "") }, "2026-12-22", { fiche: fichier }), /au moins 3 jours/);
    assert.throws(() => f.enregistrer({ reponses: avec("mardi, jeudi, samedi", "3", "dimanche") }, "2026-12-22", { fiche: fichier }), /pas coché/);
    assert.throws(() => f.enregistrer({ reponses: avec("mardi, dimanch", "", "") }, "2026-12-22", { fiche: fichier }), /jour inconnu/);
    e = f.enregistrer({ reponses: avec(["dimanche", "mardi", "jeudi", "mardi"], "3", "dimanche") }, "2026-12-22", { fiche: fichier });
    assert.equal(e.reponses[qJours.n].champs[qJours.champs.findIndex((c) => c.type === "jours")], "mardi, jeudi, dimanche", "jours rangés dans l'ordre de la semaine, sans doublon");
  }

  // Fiche écrite à la main : le texte hors des blocs ne bouge pas, les valeurs se relisent telles quelles
  const main = "---\nstatus: à compléter\nmis_a_jour: 2026-12-01\nautre: garde\n---\n# Fiche\n\nIntro.\nReste à compléter : tout.\n\n" +
    [...new Set(qs.map((q) => q.section))].map((s) => `## ${s}\n- note manuelle ${s}\n`).join("\n") +
    "\n## Allures d'entraînement\n| tableau | 1 |\n";
  fs.writeFileSync(fichier, main);
  e = f.enregistrer({ reponses: toutes }, "2026-12-22", { fiche: fichier });
  assert.equal(e.status, "complète");
  assert.deepEqual(e.manquantes, []);
  assert.equal(c.lireDateCourse(fichier), "2027-11-14");
  for (const q of qs) assert.deepEqual(e.reponses[q.n].champs, toutes[q.n].champs.map((v) => v.replace(".", ",")), `question ${q.n}`);
  const ecrit = fs.readFileSync(fichier, "utf8");
  assert.ok(!ecrit.includes("Reste à compléter"), "plus rien à compléter");
  assert.ok(ecrit.includes("autre: garde") && ecrit.includes("| tableau | 1 |"));
  const c0 = qNombre.champs[i];
  assert.ok(ecrit.includes(`  - ${c0.label} : ${c0.min} ${c0.unite}`), "un nombre est écrit avec son unité");
  for (const s of new Set(qs.map((q) => q.section))) assert.equal(e.manuel[s], `- note manuelle ${s}`);

  // Un champ obligatoire vide rend la question à compléter ; vider les réponses rend la fiche d'origine
  const sansDate = { ...toutes, [qDate.n]: { champs: qDate.champs.map((v, x) => (x === k ? "" : valeur(v))) } };
  e = f.enregistrer({ reponses: sansDate }, "2026-12-22", { fiche: fichier });
  assert.deepEqual(e.manquantes, [qDate.n]);
  assert.equal(c.lireDateCourse(fichier), null);
  f.enregistrer({ reponses: {} }, "2026-12-01", { fiche: fichier });
  assert.equal(fs.readFileSync(fichier, "utf8").replace(/^Reste à compléter.*$/m, "Reste à compléter : tout."), main);
  fs.unlinkSync(fichier);
});

test("date de course : lue dans l'en-tête de la fiche coureur, semaines restantes calculées", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const fichier = path.join(os.tmpdir(), `coureur-test-${process.pid}.md`);
  fs.writeFileSync(fichier, "---\nstatus: complète\ndate_course: 2027-11-14\n---\n# Fiche\n");
  assert.equal(c.lireDateCourse(fichier), "2027-11-14");
  fs.writeFileSync(fichier, "---\nstatus: à compléter\n---\n# Fiche\n");
  assert.equal(c.lireDateCourse(fichier), null);
  fs.unlinkSync(fichier);
  assert.equal(c.lireDateCourse(path.join(os.tmpdir(), "absent-coureur.md")), null);
  assert.equal(c.semainesAvant("2027-08-22", "2027-11-14"), 12);
  assert.equal(c.semainesAvant("2027-11-08", "2027-11-14"), 0);
  assert.equal(c.semainesAvant("2026-12-20", null), null);
});

const SEUIL_COURT = "- 10m footing\n\n2x\n- 8m seuil\n- 2m trot\n\n- 5m footing"; // 35 min
const FARTLEK_COURT = "- 10m footing\n\n6x\n- 1m vite\n- 1m trot\n\n- 5m footing"; // 27 min

test("facile / difficile : pas deux séances intenses deux jours de suite", () => {
  // le test VMA (protégé, intense) est à J+1
  const ko = run(ctx(), [{ action: "ajouter", event_id: 0, date: jour(2), type: "seuil", nom: "Seuil 2 x 8 min", description: SEUIL_COURT, distance_km: 6, intensite: "dure", raison: "" }]);
  assert.match(trouve(ko, (x) => x.action === "ajouter").blocages.join(), /deux jours de suite/);
  const ok = run(ctx(), [{ action: "ajouter", event_id: 0, date: jour(5), type: "seuil", nom: "Seuil 2 x 8 min", description: SEUIL_COURT, distance_km: 6, intensite: "dure", raison: "" }]);
  assert.equal(trouve(ok, (x) => x.action === "ajouter").ok, true);
});

test("facile / difficile : une sortie intense faite hier compte aussi", () => {
  const cx = ctx({ seances_prevues: [], sorties_recentes: [{ date: jour(-1), nom: "Fartlek du club", km: 8, effort_percu: null }] });
  const ch = run(cx, [{ action: "ajouter", event_id: 0, date: jour(0), type: "vma_courte", nom: "VMA 30/30", description: FARTLEK_COURT, distance_km: 5, intensite: "dure", raison: "" }]);
  assert.match(ch[0].blocages.join(), /deux jours de suite/);
});

test("au plus 2 séances intenses ou soutenues par semaine : la plus tardive est bloquée", () => {
  const ajout = (k) => ({ action: "ajouter", event_id: 0, date: lundiProchain(k), type: "fartlek", nom: "Fartlek 6 x 1 min", description: FARTLEK_COURT, distance_km: 5, intensite: "dure", raison: "" });
  const ch = run(ctx({ seances_prevues: [] }), [ajout(0), ajout(2), ajout(4)]);
  assert.deepEqual(ch.map((x) => x.ok), [true, true, false]);
  assert.match(ch[2].blocages.join(), /2 au plus/);
});

test("pic sur une séance : au plus +10 % par rapport à la plus longue sortie des 30 derniers jours", () => {
  const cx = ctx({ seances_prevues: [] });
  Object.assign(cx.etats, { plus_longue_sortie_30j_km: 10, plus_longue_sortie_30j_min: 60 });
  const longue = (description) => run(cx, [{ action: "ajouter", event_id: 0, date: lundiProchain(6), type: "sortie_longue", nom: "Sortie longue", description, distance_km: 0, intensite: "facile", raison: "" }])[0];
  assert.match(longue("- 70m footing").blocages.join(), /plus longue sortie/, "70 min après 60 min : +17 %");
  assert.equal(longue("- 65m footing").ok, true, "65 min après 60 min : +8 %");
  assert.match(longue("- 12km footing").blocages.join(), /plus longue sortie/, "12 km après 10 km : +20 %");
  assert.equal(longue("- 10.5km footing").ok, true);
});

test("plafond de 3 h par séance, même sans repère de plus longue sortie", () => {
  const ch = run(ctx({ seances_prevues: [] }), [{ action: "ajouter", event_id: 0, date: lundiProchain(6), type: "sortie_longue", nom: "Sortie longue", description: "- 3h10m footing", distance_km: 30, intensite: "facile", raison: "" }]);
  assert.match(ch[0].blocages.join(), /3 h au plus/);
});

test("plafond de 3 h : aussi pour une séance écrite en kilomètres", () => {
  const ch = run(ctx({ seances_prevues: [] }), [{ action: "ajouter", event_id: 0, date: lundiProchain(6), type: "sortie_longue", nom: "Sortie longue", description: "- 33km footing", distance_km: 33, intensite: "facile", raison: "" }]);
  assert.match(ch[0].blocages.join(), /3 h au plus/);
});

test("plafond de 3 h : raccourcir une séance déjà au-delà reste permis", () => {
  const cx = ctx({ seances_prevues: [{ event_id: 2, date: jour(3), nom: "Sortie longue", description: "- 3h20m footing", km_estimes: 34, realisee: false, protegee: false }] });
  const ch = run(cx, [{ action: "modifier", event_id: 2, date: jour(3), type: "sortie_longue", nom: "Sortie longue", description: "- 3h10m footing", distance_km: 32, intensite: "facile", raison: "" }]);
  assert.ok(!trouve(ch, (x) => x.event_id === 2).blocages.some((b) => /3 h au plus/.test(b)));
});

test("pic sur une séance : raccourcir une séance déjà trop longue reste permis", () => {
  const cx = ctx({ seances_prevues: [{ event_id: 2, date: jour(3), nom: "Sortie longue", description: "- 90m footing", km_estimes: 16, realisee: false, protegee: false }] });
  Object.assign(cx.etats, { plus_longue_sortie_30j_km: 10, plus_longue_sortie_30j_min: 60 });
  const ch = run(cx, [{ action: "modifier", event_id: 2, date: jour(3), type: "sortie_longue", nom: "Sortie longue", description: "- 80m footing", distance_km: 14, intensite: "facile", raison: "" }]);
  assert.equal(trouve(ch, (x) => x.event_id === 2).ok, true);
});

test("bibliothèque : chaque modèle, avec et sans cible, se lit (distance plausible) et annonce l'intensité de son type", () => {
  const ids = new Set();
  for (const s of c.SEANCES) {
    assert.ok(!ids.has(s.id), `identifiant en double : ${s.id}`);
    ids.add(s.id);
    for (const champ of ["nom", "famille", "intensite", "but", "quand", "allure"]) assert.ok(s[champ], `${s.id} : champ ${champ} manquant`);
    assert.ok(!/%\s*pace/i.test(s.modele.texte), `${s.id} : la version texte ne doit pas avoir de cible % Pace`);
    for (const version of ["pace", "texte"]) {
      const km = c.estimerKm(s.modele[version], 330);
      assert.ok(km >= 3 && km <= 35, `${s.id} (${version}) : ${km} km`);
      // Une séance créée depuis l'interface n'a pas de type : son texte seul doit dire son intensité.
      assert.equal(c.intensiteDetectee(s.modele.nom + "\n" + s.modele[version]), s.intensite, `${s.id} (${version})`);
    }
  }
  assert.deepEqual(c.SCHEMA.properties.ajustements.items.properties.type.enum, [...ids, "repos", "autre"]);
});

test("dates : le format de réponse n'accepte que les jours de la période", () => {
  const jours = Array.from({ length: 14 }, (_, i) => ({ date: jour(i), jour: "" }));
  const s = c.schemaPour(ctx({ jours_periode: jours }));
  assert.deepEqual(s.properties.ajustements.items.properties.date.enum, jours.map((j) => j.date));
  assert.equal(c.SCHEMA.properties.ajustements.items.properties.date.enum, undefined, "le format commun n'est pas modifié");
});

test("dates : une séance datée de l'année précédente est bloquée", () => {
  const d = plus(3);
  d.setFullYear(d.getFullYear() - 1);
  const ch = run(ctx({ seances_prevues: [] }), [{ action: "ajouter", event_id: 0, date: iso(d), nom: "Footing", description: "- 30m footing", distance_km: 5, intensite: "facile", raison: "" }]);
  assert.ok(ch[0].blocages.some((b) => /hors de la période/.test(b)));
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
