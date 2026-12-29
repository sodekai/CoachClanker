// Tests des garde-fous du coach IA, sans appel à Claude : npm test
require("./sans-fiche");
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

test("cible d'allure : au plus celle du type de séance, la vitesse ne monte qu'après un test", () => {
  const cx = ctx({ allure_seuil: "5'00/km", seances_prevues: [] });
  const ajouter = (type, description, nom = "Séance") => run(cx, [{ action: "ajouter", event_id: 0, date: lundiProchain(1), type, nom, description, distance_km: 0, intensite: "facile", raison: "" }])[0];
  const fraction = (cible) => `- 10m 74-81% Pace\n\n3x\n- 1m ${cible}\n- 1m trot\n`;
  for (const [type, permise, refusee] of [
    ["footing", "75-82% Pace", "80-85% Pace"], // l'exemple des consignes passe ; à 85 %, ce n'est plus une séance facile
    ["recuperation", "84% Pace", "85% Pace"], ["cotes", "84% Pace", "110% Pace"],
    ["seuil", "97-102% Pace", "97-103% Pace"], ["tempo", "100% Pace", "101% Pace"],
    ["vma_longue", "108-114% Pace", "108-115% Pace"], ["vma_courte", "124% Pace", "125% Pace"], ["fartlek", "127% Pace", "128% Pace"],
    ["allure_marathon", "95-100% Pace", "101% Pace"], ["sortie_longue_progressive", "100% Pace", "101% Pace"],
    ["autre", "127% Pace", "128% Pace"], ["type inventé", "127% Pace", "128% Pace"],
  ]) {
    const oui = ajouter(type, fraction(permise));
    assert.ok(oui.ok, `${type} ${permise} : ${oui.blocages.join(" ")}`);
    assert.match(ajouter(type, fraction(refusee)).blocages.join(), /^Cible à \d+ % de l'allure seuil : \d+ % au plus/, `${type} ${refusee}`);
  }
  for (const s of c.SEANCES) assert.doesNotMatch(ajouter(s.id, s.modele.pace, s.modele.nom).blocages.join(), /Cible à/, s.id);
  // Toutes les façons d'écrire une cible, mais pas un conseil écrit sans tiret ni une cible de fréquence cardiaque
  for (const cible of ["115 % Pace", "108%-115% pace", "108–115% Pace", "115-108% Pace", "114,5% Pace", "110-115%", "100% VMA", "95-100 % de la VMA"]) assert.match(ajouter("vma_longue", fraction(cible)).blocages.join(), /Cible à/, cible);
  assert.doesNotMatch(ajouter("vma_longue", "Jamais plus vite que 130 % Pace\n" + fraction("110% Pace")).blocages.join(), /Cible à/);
  assert.doesNotMatch(ajouter("footing", "- 20m 85-90% LTHR").blocages.join(), /Cible à/);
  assert.ok(ajouter("vma_longue", fraction("90-95% VMA")).ok, "95 % VMA = 111,8 % Pace");
  // Ce qui ne se compare pas au plafond est refusé : une zone d'allure dépend du compte, une allure en min/km ou en km/h se lit mal
  for (const cible of ["Z5 Pace", "Z2-Z3 pace", "zone 6 Pace", "Z7 Pace"]) assert.match(ajouter("vma_longue", fraction(cible)).blocages.join(), /Zone d'allure/, cible);
  for (const cible of ["4:00/km Pace", "4:00 Pace", "4'00/km", "15 km/h"]) assert.match(ajouter("vma_longue", fraction(cible)).blocages.join(), /intensité impossible à vérifier/, cible);
  assert.doesNotMatch(ajouter("footing", "- 20m Z2 HR").blocages.join(), /Zone d'allure/);
  assert.ok(ajouter("footing_accelerations", c.SEANCES.find((s) => s.id === "footing_accelerations").modele.pace).ok, "accélérations sans cible");
});

test("cible d'allure : une séance déjà trop rapide peut être ralentie ou déplacée, pas accélérée", () => {
  const seance = (cible) => `- 10m 74-81% Pace\n\n3x\n- 1m ${cible}% Pace\n- 1m trot\n`;
  const cx = ctx({ allure_seuil: "5'00/km", seances_prevues: [{ event_id: 2, date: lundiProchain(1), nom: "VMA", description: seance(130), km_estimes: 5, realisee: false, protegee: false }] });
  const modifier = (cible, k = 1) => run(cx, [{ action: "modifier", event_id: 2, date: lundiProchain(k), type: "vma_longue", nom: "VMA", description: seance(cible), distance_km: 0, intensite: "dure", raison: "" }])[0];
  assert.deepEqual([modifier(125).ok, modifier(130, 2).ok, modifier(131).ok], [true, true, false]);
});

test("zone d'allure : une séance qui en a déjà une peut être déplacée, raccourcie ou réécrite en % Pace, pas durcie", () => {
  const cx = ctx({ allure_seuil: "5'00/km", seances_prevues: [{ event_id: 2, date: lundiProchain(1), nom: "Footing", description: "- 40m Z2 Pace", km_estimes: 7, realisee: false, protegee: false }] });
  const modifier = (description, k = 1) => run(cx, [{ action: "modifier", event_id: 2, date: lundiProchain(k), type: "footing", nom: "Footing", description, distance_km: 0, intensite: "facile", raison: "" }])[0].ok;
  assert.deepEqual([modifier("- 40m Z2 Pace", 2), modifier("- 30m Z2 Pace"), modifier("- 40m 74-81% Pace"), modifier("- 40m Z3 Pace")], [true, true, true, false]);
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
  fs.writeFileSync(fichier, "---\nstatus: à compléter\n---\n# Fiche\ndate_course: 2030-01-01\n");
  assert.equal(c.lireDateCourse(fichier), null, "une ligne du texte n'est pas l'en-tête");
  fs.writeFileSync(fichier, "\uFEFF---\r\ndate_course: 2027-11-14\r\n---\r\n# Fiche\r\n");
  assert.equal(c.lireDateCourse(fichier), "2027-11-14", "fiche enregistrée par le Bloc-notes");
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

// ---------- Parcours complet proposer puis appliquer, sur un faux Intervals.icu en mémoire ----------

// Remplace l'horloge : « maintenant » vaut BASE à midi, plus h.decalageMs.
async function avecHorloge(fn) {
  const Vraie = globalThis.Date;
  const h = { decalageMs: 0 };
  const maintenant = () => new Vraie(BASE.getFullYear(), BASE.getMonth(), BASE.getDate(), 12).getTime() + h.decalageMs;
  globalThis.Date = class extends Vraie {
    constructor(...a) { if (a.length) super(...a); else super(maintenant()); }
    static now() { return maintenant(); }
  };
  try { return await fn(h); } finally { globalThis.Date = Vraie; }
}

// Calendrier fictif. panne(methode, chemin, numero) peut renvoyer un statut (rien n'est fait), « perdue »
// (l'opération est faite mais la réponse se perd) ou « coupee » (rien n'est fait, exception réseau).
function fauxIntervals(evenements, { activites, bienEtre = [] } = {}) {
  let id = 1000;
  let numero = 0;
  const f = async (methode, chemin, corps) => {
    await new Promise((r) => setImmediate(r));
    const p = f.panne ? f.panne(methode, chemin, ++numero) : null;
    if (typeof p === "number") return { status: p, data: null };
    if (p === "coupee") throw new Error("fetch failed");
    let r = { status: 200, data: null };
    if (methode === "GET") {
      const [, oldest, newest] = /oldest=([\d-]+)&newest=([\d-]+)/.exec(chemin) || [];
      if (chemin.includes("/activities")) r.data = f.activites;
      else if (chemin.includes("/wellness")) r.data = f.bienEtre;
      else if (chemin.includes("/events")) r.data = structuredClone(f.evenements.filter((e) => e.start_date_local.slice(0, 10) >= oldest && e.start_date_local.slice(0, 10) <= newest));
      else r.data = {};
    } else {
      f.ecritures.push(methode);
      if (methode === "POST") { r.data = { ...corps, id: ++id }; f.evenements.push(r.data); }
      else {
        const k = f.evenements.findIndex((e) => e.id === Number(chemin.split("/").pop()));
        if (k < 0) r = { status: 404, data: null };
        else f.evenements.splice(k, 1);
      }
    }
    if (p === "perdue") throw new Error("fetch failed");
    return r;
  };
  // Par défaut : 4 semaines passées de 2 x 10 km (60 min), donc 20 km de référence et 22 km de plafond
  const passees = [];
  for (let s = 1; s <= 4; s++) for (const k of [1, 5]) {
    const d = lundiDe(0); d.setDate(d.getDate() - 7 * s + k);
    // la semaine -2 est plus légère : pas de semaine allégée due
    passees.push({ id: `a${s}${k}`, type: "Run", name: "Footing", start_date_local: `${iso(d)}T08:00:00`, distance: s === 2 ? 8000 : 10000, moving_time: s === 2 ? 2880 : 3600 });
  }
  return Object.assign(f, { evenements, activites: activites || passees, bienEtre, ecritures: [], panne: null });
}
const seance = (id, date, nom, description) => ({ id, category: "WORKOUT", type: "Run", name: nom, description, start_date_local: `${date}T00:00:00` });
const contenu = (f) => f.evenements.map((e) => `${e.start_date_local.slice(0, 10)} ${e.name}`).sort();
const ajout = (date, description = "- 30m footing", nom = "Footing neuf") => ({ action: "ajouter", event_id: 0, date, type: "footing", nom, description, distance_km: 0, intensite: "facile", raison: "" });
const modif = (event_id, date, description = "- 25m footing", nom = "Footing court") => ({ ...ajout(date, description, nom), action: "modifier", event_id });
const retrait = (event_id, date) => ({ action: "supprimer", event_id, date, type: "repos", nom: "", description: "", distance_km: 0, intensite: "repos", raison: "" });
const proposer = async (f, ajustements) => {
  const r = await c.proposer(f, { mode: "fichier", brut: { analyse: "Bilan.", ajustements } });
  r.indice = (g) => r.changes.find(g).index;
  return r;
};
const estAjout = (x) => x.action === "ajouter";
const estModif = (x) => x.action === "modifier";
const estRetrait = (x) => x.action === "supprimer";
const parcours = (nom, fn) => test(nom, () => avecHorloge(fn));

parcours("appliquer : deux ajouts en deux fois ne dépassent pas ensemble le volume", async () => {
  const f = fauxIntervals([seance(1, lundiProchain(5), "Footing A", "- 50m footing")]);
  const r = await proposer(f, [retrait(1, lundiProchain(5)), ajout(lundiProchain(1), "- 40m footing", "N1"), ajout(lundiProchain(3), "- 40m footing", "N2")]);
  assert.ok(r.changes.every((x) => x.ok), "les trois ensemble passent");
  const [n1, n2] = ["N1", "N2"].map((nom) => r.indice((x) => x.nom === nom));
  assert.ok((await c.appliquer(f, r.id, [n1])).resultats[0].ok);
  await assert.rejects(c.appliquer(f, r.id, [n2]), /plafond/);
  assert.equal(f.evenements.length, 2);
  const fin = await c.appliquer(f, r.id, [n2, r.indice(estRetrait)]);
  assert.ok(fin.resultats.every((x) => x.ok));
  assert.deepEqual(contenu(f), [`${lundiProchain(1)} N1`, `${lundiProchain(3)} N2`]);
});

parcours("appliquer : la suppression d'abord, l'ajout qui en dépend ensuite", async () => {
  const f = fauxIntervals([0, 2, 4].map((k, i) => seance(i + 1, lundiProchain(k), `F${i}`, "- 30m footing")));
  const r = await proposer(f, [retrait(1, lundiProchain(0)), ajout(lundiProchain(6))]);
  await c.appliquer(f, r.id, [r.indice(estRetrait)]);
  const { resultats } = await c.appliquer(f, r.id, [r.indice(estAjout)]);
  assert.ok(resultats[0].ok);
  assert.equal(f.evenements.length, 3);
});

parcours("appliquer : indices répétés, double clic et demande renvoyée ne créent qu'une séance", async () => {
  for (const change of [ajout(lundiProchain(1)), modif(1, lundiProchain(1))]) {
    const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")].slice(change.action === "ajouter" ? 1 : 0));
    const r = await proposer(f, [change]);
    const i = r.indice((x) => x.action === change.action);
    const deux = await Promise.allSettled([c.appliquer(f, r.id, [i, i]), c.appliquer(f, r.id, [i])]);
    assert.equal(deux[0].status, "fulfilled");
    assert.match(String(deux[1].reason), /déjà en cours/);
    assert.deepEqual(contenu(f), [`${lundiProchain(1)} ${change.nom}`]);
    assert.deepEqual((await c.appliquer(f, r.id, [i])).resultats, [{ index: i, ok: true }], "renvoyée : déjà faite");
    assert.equal(f.evenements.length, 1);
  }
});

parcours("modifier : si l'ancienne séance ne peut pas être retirée, réessayer termine sans en créer une troisième", async () => {
  const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")]);
  const r = await proposer(f, [modif(1, lundiProchain(1)), ajout(lundiProchain(4))]);
  const tous = [r.indice(estModif), r.indice(estAjout)];
  f.panne = (m) => (m === "DELETE" ? 500 : null);
  const un = await c.appliquer(f, r.id, tous);
  assert.match(un.resultats.find((x) => x.index === tous[0]).erreur, /ancienne et la nouvelle/);
  // une douleur signalée entre-temps n'empêche pas de retirer l'ancienne séance
  f.panne = null;
  f.bienEtre = [{ id: jour(0), injury: 3 }];
  const deux = await c.appliquer(f, r.id, [tous[0]]);
  assert.deepEqual(deux.resultats, [{ index: tous[0], ok: true }]);
  assert.equal(f.evenements.filter((e) => e.start_date_local.startsWith(lundiProchain(1))).length, 1);
  assert.ok(contenu(f).includes(`${lundiProchain(1)} Footing court`));
});

parcours("modifier à moitié fait, puis proposé de nouveau : bloqué, pas de séance de plus", async () => {
  const [a, b, d] = [1, 3, 5].map(lundiProchain);
  for (const cible of [a, b]) {
    const f = fauxIntervals([seance(1, a, "Footing A", "- 30m footing")]);
    const r = await proposer(f, [modif(1, cible)]);
    f.panne = (m) => (m === "DELETE" ? 500 : null);
    assert.equal((await c.appliquer(f, r.id, [r.indice(estModif)])).resultats[0].ok, false);
    f.panne = null;
    const m = (await proposer(f, [modif(1, cible)])).changes.find(estModif);
    assert.equal(m.ok, false);
    assert.match(m.blocages.join(), /déjà dans ton calendrier.*Footing A/);
  }
  // Décaler des séances de même nom reste possible : l'une prend le jour que l'autre quitte
  const g = fauxIntervals([seance(1, a, "Footing court", "- 30m footing"), seance(2, b, "Footing court", "- 30m footing")]);
  assert.ok((await proposer(g, [modif(1, b), modif(2, d)])).changes.every((x) => x.ok));
});

parcours("réponse perdue après l'envoi : ni séance perdue, ni séance en double", async () => {
  for (const perdue of ["POST", "DELETE"]) {
    const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")]);
    const r = await proposer(f, [modif(1, lundiProchain(2))]);
    f.panne = (m) => (m === perdue ? "perdue" : null);
    const { resultats } = await c.appliquer(f, r.id, [r.indice(estModif)]);
    assert.ok(resultats[0].ok, perdue);
    assert.deepEqual(contenu(f), [`${lundiProchain(2)} Footing court`], perdue);
  }
});

parcours("réponse perdue et calendrier illisible : le coureur est prévenu, réessayer ne double pas", async () => {
  for (const change of [ajout(lundiProchain(2)), modif(1, lundiProchain(2), "- 25m footing", "Footing neuf")]) {
    const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")]);
    const r = await proposer(f, [change]);
    const i = r.indice((x) => x.action === change.action);
    let envoye = false;
    f.panne = (m) => { if (m === "POST") { envoye = true; return "perdue"; } return envoye ? "coupee" : null; };
    const un = await c.appliquer(f, r.id, [i]);
    assert.match(un.resultats[0].erreur, /vérifie ton calendrier/i);
    assert.ok(contenu(f).includes(`${lundiProchain(1)} Footing A`), "l'ancienne n'est jamais retirée dans le doute");
    f.panne = null;
    assert.ok((await c.appliquer(f, r.id, [i])).resultats[0].ok);
    assert.equal(f.evenements.filter((e) => e.name === "Footing neuf").length, 1);
    assert.equal(f.evenements.length, change.action === "ajouter" ? 2 : 1);
  }
});

parcours("création refusée ou réseau coupé : l'ancienne séance reste", async () => {
  for (const panne of [422, 500, "coupee"]) {
    const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")]);
    const r = await proposer(f, [modif(1, lundiProchain(2))]);
    f.panne = (m) => (m === "POST" ? panne : null);
    assert.equal((await c.appliquer(f, r.id, [r.indice(estModif)])).resultats[0].ok, false);
    assert.deepEqual(contenu(f), [`${lundiProchain(1)} Footing A`]);
  }
});

parcours("échanger deux séances de jour : possible, et un échec au milieu se termine en réessayant", async () => {
  const [a, b] = [lundiProchain(1), lundiProchain(3)];
  const f = fauxIntervals([seance(1, a, "A", "- 30m footing"), seance(2, b, "B", "- 40m footing")]);
  const r = await proposer(f, [modif(1, b, "- 30m footing", "A"), modif(2, a, "- 40m footing", "B")]);
  const tous = r.changes.filter(estModif).map((x) => x.index);
  let creations = 0;
  f.panne = (m) => (m === "POST" && ++creations === 2 ? 422 : null);
  assert.deepEqual((await c.appliquer(f, r.id, tous)).resultats.map((x) => x.ok), [true, false]);
  assert.equal(f.evenements.length, 2);
  f.panne = null;
  assert.ok((await c.appliquer(f, r.id, tous)).resultats.every((x) => x.ok));
  assert.deepEqual(contenu(f), [`${a} B`, `${b} A`]);
});

parcours("suppression en échec : l'ajout qui en dépendait n'est pas écrit", async () => {
  const f = fauxIntervals([0, 2, 4].map((k, i) => seance(i + 1, lundiProchain(k), `F${i}`, "- 30m footing")));
  const r = await proposer(f, [retrait(1, lundiProchain(0)), ajout(lundiProchain(6))]);
  f.panne = (m) => (m === "DELETE" ? 500 : null);
  const { resultats } = await c.appliquer(f, r.id, [r.indice(estRetrait), r.indice(estAjout)]);
  assert.deepEqual(resultats.map((x) => x.ok), [false, false]);
  assert.equal(f.evenements.length, 3, "jamais 4 sorties");
});

parcours("suppression : une séance déjà supprimée (404) compte comme faite", async () => {
  const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")]);
  const r = await proposer(f, [retrait(1, lundiProchain(1))]);
  f.panne = (m) => { if (m === "DELETE") f.evenements.length = 0; return null; };
  assert.ok((await c.appliquer(f, r.id, [r.indice(estRetrait)])).resultats[0].ok);
});

parcours("douleur ou fatigue signalée après l'analyse : la séance n'est pas écrite, le repos reste possible", async () => {
  const f = fauxIntervals([seance(1, jour(1), "Footing A", "- 30m footing")]);
  const r = await proposer(f, [retrait(1, jour(1)), ajout(lundiProchain(5))]);
  f.bienEtre = [{ id: jour(0), injury: 3 }];
  await assert.rejects(c.appliquer(f, r.id, r.changes.map((x) => x.index)), /Rien n'a été modifié.*Douleur/s);
  assert.deepEqual(f.ecritures, []);
  assert.ok((await c.appliquer(f, r.id, [r.indice(estRetrait)])).resultats[0].ok);
  assert.equal(f.evenements.length, 0);

  const g = fauxIntervals([]);
  const s = await proposer(g, [{ ...ajout(lundiProchain(2), FARTLEK_COURT, "Fartlek"), type: "fartlek" }]);
  assert.ok(s.changes[0].ok);
  g.bienEtre = [{ id: jour(0), fatigue: 4 }];
  await assert.rejects(c.appliquer(g, s.id, [0]), /Fatigue haute/);
  assert.deepEqual(g.ecritures, []);
});

parcours("calendrier changé après l'analyse : séance retouchée ou disparue jamais écrasée", async () => {
  for (const retouche of [(f) => { f.evenements[0].description = "- 20m footing"; }, (f) => { f.evenements.length = 0; }]) {
    for (const change of [modif(1, lundiProchain(1)), retrait(1, lundiProchain(1))]) {
      const f = fauxIntervals([seance(1, lundiProchain(1), "Footing A", "- 30m footing")]);
      const r = await proposer(f, [change]);
      retouche(f);
      await assert.rejects(c.appliquer(f, r.id, [r.indice((x) => x.action === change.action)]), /calendrier/);
      assert.deepEqual(f.ecritures, []);
    }
  }
  const f = fauxIntervals([]);
  const r = await proposer(f, [ajout(lundiProchain(1))]);
  f.evenements.push(seance(7, lundiProchain(1), "Séance du club", "- 30m footing"));
  await assert.rejects(c.appliquer(f, r.id, [0]), /Deux séances/);
  assert.equal(f.evenements.length, 1);
});

parcours("minuit passé, proposition de plus de 2 h ou calendrier illisible : rien n'est écrit", async (h) => {
  const f = fauxIntervals([]);
  h.decalageMs = 11.5 * 3600 * 1000; // 23 h 30
  let r = await proposer(f, [ajout(jour(0), "- 10m footing")]);
  assert.ok(r.changes[0].ok);
  h.decalageMs += 3600 * 1000;
  await assert.rejects(c.appliquer(f, r.id, [0]), /hors de la période/);
  h.decalageMs = 0;
  r = await proposer(f, [ajout(lundiProchain(1))]);
  f.panne = () => 503;
  await assert.rejects(c.appliquer(f, r.id, [0]), /rien n'a été modifié/i);
  f.panne = null;
  h.decalageMs = 2.1 * 3600 * 1000;
  await assert.rejects(c.appliquer(f, r.id, [0]), /expirée/);
  assert.deepEqual(f.ecritures, []);
});

parcours("douleur : le test protégé reste supprimable par la règle de repos", async () => {
  const f = fauxIntervals([seance(1, jour(1), "Test VMA", "- 20m footing\n- 6m test")], { bienEtre: [{ id: jour(0), injury: 2 }] });
  const r = await proposer(f, []);
  assert.equal(r.source, "regle_douleur");
  assert.ok((await c.appliquer(f, r.id, [r.indice(estRetrait)])).resultats[0].ok);
  assert.equal(f.evenements.length, 0);
});

test("proposition écrite à la main : une analyse et une liste d'ajustements, sinon refusée", () => {
  assert.equal(c.propositionValable({ analyse: "Bilan.", ajustements: [{ action: "garder" }] }), true);
  for (const b of [null, [], "x", {}, { analyse: "Bilan." }, { analyse: " ", ajustements: [] }, { analyse: "Bilan.", ajustements: [null] }]) assert.equal(c.propositionValable(b), false, JSON.stringify(b));
});

parcours("proposition sans liste d'ajustements : refusée clairement", async () => {
  for (const brut of [{}, { analyse: "x" }, { analyse: "x", ajustements: "rien" }]) {
    await assert.rejects(c.proposer(fauxIntervals([]), { mode: "fichier", brut }), /format/);
  }
});

test("proposition très longue : aucun ajout au-delà des limites ne reste accepté", () => {
  const lot = Array.from({ length: 80 }, () => ajout(lundiProchain(2)));
  assert.equal(run(ctx({ seances_prevues: [] }), lot).filter((x) => x.ok).length, 1);
});

test("proposition malformée : bloquée, jamais d'erreur ni de séance acceptée", () => {
  assert.equal(c.appliquerGardeFous(ctx(), null).changes.length, 2);
  const lot = [null, 12, "x", {}, { action: "ajouter" }, { action: "modifier", event_id: "abc" }, { action: "ajouter", date: null, nom: null, description: null, distance_km: NaN }];
  assert.ok(run(ctx({ seances_prevues: [] }), lot).every((x) => !x.ok));
  const [m] = run(ctx({ seances_prevues: [] }), [{ ...ajout(lundiProchain(2)), distance_km: -50 }]);
  assert.ok(m.km > 0, "une distance négative ne réduit pas le volume");
  assert.ok(trouve(run(ctx(), [modif("2", jour(3))]), estModif).ok, "identifiant écrit en texte : reconnu");
});

test("date impossible : bloquée même si elle tombe dans la période", () => {
  const cx = ctx({ aujourdhui: "2027-02-22", horizon_fin: "2027-03-07", seances_prevues: [], semaine_courante: { semaine: "2027-02-22", km_deja_faits: 0, sorties_deja_faites: 0 } });
  assert.match(run(cx, [ajout("2027-02-30")])[0].blocages.join(), /Date/);
  assert.equal(run(cx, [ajout("2027-02-28")])[0].ok, true);
});

test("supprimer : le coureur voit la vraie séance, pas celle annoncée", () => {
  const s = trouve(run(ctx(), [{ ...retrait(2, jour(9)), nom: "Autre chose" }]), estRetrait);
  assert.deepEqual([s.nom, s.date], ["Footing", jour(3)]);
});

test("douleur : aucun ajout, même facile ; une modification ne peut qu'alléger ou repousser", () => {
  const cx = ctx(); cx.etats.douleur_recente = { date: jour(0), blessure: 2 };
  assert.match(trouve(run(cx, [ajout(jour(9))]), estAjout).blocages.join(), /Douleur/);
  const ok = (date, d) => trouve(run(cx, [modif(2, date, d)]), estModif).ok;
  assert.equal(ok(jour(3), "- 45m footing"), false, "plus longue");
  assert.equal(ok(jour(2), "- 20m footing"), false, "plus tôt");
  assert.equal(ok(jour(3), "- 20m footing"), true, "raccourcie");
  assert.equal(ok(jour(4), "- 20m footing"), true, "repoussée");
});

test("une sortie déjà faite aujourd'hui : pas de deuxième séance le même jour", () => {
  const cx = ctx({ seances_prevues: [], sorties_recentes: [{ date: jour(0), nom: "Footing", km: 5, effort_percu: null }] });
  assert.match(run(cx, [ajout(jour(0), "- 20m footing")])[0].blocages.join(), /Deux séances/);
});

test("séance intense prévue et réalisée : compte même si la sortie a un nom neutre", () => {
  const cx = ctx({
    seances_prevues: [{ event_id: 5, date: jour(0), nom: "Seuil", description: SEUIL_COURT, km_estimes: 6, realisee: true, protegee: false }],
    sorties_recentes: [{ date: jour(0), nom: "Course à pied le midi", km: 6, effort_percu: null, intensite_prevue: "dure" }],
  });
  const ch = run(cx, [{ ...ajout(jour(1), FARTLEK_COURT, "Fartlek"), type: "fartlek" }]);
  assert.match(trouve(ch, estAjout).blocages.join(), /deux jours de suite/);
});

parcours("Claude en sous-processus : accents intacts, clé Intervals non transmise, arrêt immédiat sans faire tomber l'application", async () => {
  const cp = require("node:child_process");
  const vrai = cp.spawn;
  const cleAvant = process.env.INTERVALS_API_KEY;
  process.env.INTERVALS_API_KEY = "cle-fictive";
  // Un vrai processus Node joue le rôle de Claude ; il écrit sa réponse octet par octet.
  let recus = [];
  const faux = (script) => { cp.spawn = (bin, args, options) => (recus = args) && vrai(process.execPath, ["-e", script], options); };
  try {
    faux(`process.stdin.resume(); process.stdin.on("end", async () => {
      const r = { type: "result", structured_output: { analyse: "Été à Évry : " + (process.env.INTERVALS_API_KEY ? "clé reçue" : "sans clé"), ajustements: [] } };
      for (const o of Buffer.from(JSON.stringify(r))) { process.stdout.write(Buffer.from([o])); await new Promise((f) => setImmediate(f)); }
    });`);
    assert.equal((await c.proposer(fauxIntervals([]))).analyse, "Été à Évry : sans clé");
    await c.proposer(fauxIntervals([]), { modele: "claude-sonnet-5-6", effort: "low" });
    assert.equal(recus[recus.indexOf("--model") + 1], "claude-sonnet-5-6");
    assert.equal(recus[recus.indexOf("--effort") + 1], "low");
    faux("process.exit(1)");
    // assez de données pour que l'écriture échoue quand le programme s'arrête sans rien lire
    const f = fauxIntervals([seance(1, jour(1), "Footing", "x".repeat(3e6))]);
    await assert.rejects(c.proposer(f), /Claude Code a échoué/);
  } finally {
    cp.spawn = vrai;
    if (cleAvant === undefined) delete process.env.INTERVALS_API_KEY; else process.env.INTERVALS_API_KEY = cleAvant;
  }
});

parcours("chat : demande transmise avec la proposition en cours, garde-fous repassés ; douleur écrite : repos sans appeler Claude", async () => {
  const cp = require("node:child_process");
  const vrai = cp.spawn;
  let appels = [];
  // Faux Claude : note ce qu'il reçoit, puis rend la réponse préparée
  let reponse = {};
  cp.spawn = (bin, args) => {
    const p = new (require("node:events"))();
    const flux = () => Object.assign(new (require("node:events"))(), { setEncoding() {} });
    Object.assign(p, { stdout: flux(), stderr: flux(), kill() {} });
    p.stdin = { on() {}, end(entree) {
      appels.push({ args, entree });
      setImmediate(() => { p.stdout.emit("data", JSON.stringify({ type: "result", structured_output: reponse })); p.emit("close", 0); });
    } };
    return p;
  };
  try {
    const f = fauxIntervals([seance(1, jour(3), "Footing", "- 40m footing")]);
    const r = await proposer(f, [modif(1, jour(3))]);
    const demander = (id, message) => c.proposer(f, { suite: { id, message } });
    reponse = { reponse: "Séance avancée.", analyse: "Bilan 2.", ajustements: [modif(1, jour(1)), ajout(jour(40))] };
    const s = await demander(r.id, "  Pas le temps ce jour-là, avance la séance  ");
    assert.match(appels[0].entree, /Footing court/, "la proposition en cours est donnée");
    assert.match(appels[0].entree, /Ma nouvelle demande : Pas le temps ce jour-là, avance la séance\n/);
    assert.ok(JSON.parse(appels[0].args[appels[0].args.indexOf("--json-schema") + 1]).required.includes("reponse"));
    assert.deepEqual(s.echanges, [{ de: "coureur", texte: "Pas le temps ce jour-là, avance la séance" }, { de: "coach", texte: "Séance avancée." }]);
    assert.equal(s.changes.find(estModif).date, jour(1));
    assert.equal(s.changes.find(estAjout).ok, false, "une demande ne contourne pas les garde-fous");
    assert.deepEqual(f.ecritures, [], "rien n'est écrit dans le calendrier");

    await demander(s.id, "Finalement, garde-la courte");
    assert.match(appels[1].entree, /Moi : Pas le temps[^]*Toi : Séance avancée\./, "les échanges précédents suivent");

    const d = await demander(s.id, "J'ai mal au genou, on fait quoi ?");
    assert.equal(appels.length, 2, "Claude n'est pas appelé");
    assert.equal(d.source, "regle_douleur");
    assert.match(d.echanges.at(-1).texte, /repos/);
    assert.equal((await demander(d.id, "Mets du fractionné demain")).source, "regle_douleur", "la douleur vaut pour la suite de l'échange");

    await assert.rejects(demander(s.id, "  "), /Écris ta demande/);
    await assert.rejects(demander(s.id, "x".repeat(601)), /trop longue/);
    await assert.rejects(demander("inconnu", "Avance"), /expirée/);
  } finally { cp.spawn = vrai; }
});

// Rejoue tous les tests avec un "aujourd'hui" différent pour chaque jour de la semaine
(async () => {
  const depart = new Date(2026, 11, 14); // un lundi
  for (let k = 0; k < 7; k++) {
    BASE = new Date(depart.getFullYear(), depart.getMonth(), depart.getDate() + k);
    for (const [nom, fn] of tests) {
      try { await fn(); n++; } catch (e) { console.error(`ÉCHEC (${iso(BASE)}) - ${nom}`); throw e; }
    }
  }
  for (const [nom] of tests) console.log("ok -", nom);
  console.log(`\n${tests.length} tests × 7 jours de la semaine = ${n} vérifications réussies.`);
})();
