// Tests des consignes du coach : ce que Claude lit doit correspondre à ce que fait le code.
// Sans appel à Claude ni à Intervals.icu : node test/consignes.test.js
require("./sans-fiche");
const assert = require("node:assert/strict");
const fiche = require("../fiche");
const c = require("../coach");

const p2 = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const tests = [];
const test = (nom, fn) => tests.push([nom, fn]);

// Compte vide, et fiche simulée : la vraie fiche du coureur n'est jamais lue pour l'objectif.
const { questions } = fiche.etat({ fiche: "fiche-absente.md" });
async function contexteAvec(champs, texte = "") {
  const vrai = fiche.etat;
  fiche.etat = () => ({ questions, ...fiche.lireFiche(fiche.ecrireFiche(null, questions, { reponses: { 1: { champs, texte } } }, "2030-01-01"), questions) });
  try { return await c.construireContexte(async () => ({ status: 200, data: [] })); } finally { fiche.etat = vrai; }
}

test("allures : allure seuil réglée, le coach met une cible sur les séances et complète celles qui n'en ont pas", () => {
  assert.match(c.SYSTEM, /"allure_seuil" est réglée, la montre du coureur doit afficher une allure/);
  assert.match(c.SYSTEM, /déjà prévue sans aucune cible[^]*?"modifier"/);
});

test("objectif : suit la course et le temps visé de la fiche, sans les précisions", async () => {
  const { objectif } = await contexteAvec(["Marathon de Test", "marathon", "2030-04-07", "3:45"], "texte privé");
  assert.match(objectif, /^Marathon de Test \(marathon\), temps visé 3:45 \(allure 5'19\/km\)\./);
  assert.doesNotMatch(objectif, /Pas encore donné|privé/);
});

test("objectif : temps ou distance manquants, pas d'allure inventée", async () => {
  assert.match((await contexteAvec(["Course X", "autre", "", "2:00"])).objectif, /^Course X \(autre\), temps visé 2:00\. /);
  assert.match((await contexteAvec(["Course X", "marathon", "", ""])).objectif, /temps visé pas encore donné/);
});

test("objectif : fiche vide ou illisible, aucun objectif supposé", async () => {
  const { objectif } = await contexteAvec([]);
  assert.match(objectif, /^Pas encore donné : .*question 1/);
  assert.doesNotMatch(objectif, /marathon|\d'\d\d\/km/i);
  const vrai = fiche.etat;
  fiche.etat = () => { throw new Error("illisible"); };
  try { assert.match((await c.construireContexte(async () => ({ status: 200, data: [] }))).objectif, /^Pas encore donné/); } finally { fiche.etat = vrai; }
});

test("consignes : chaque champ cité existe dans le contexte ou dans la réponse", async () => {
  const source = require("node:fs").readFileSync(require.resolve("../coach.js"), "utf8");
  const debut = source.indexOf("async function construireContexte");
  const code = source.slice(debut, source.indexOf("// ---------- 2. Claude"));
  const reponse = JSON.stringify(c.SCHEMA);
  const cites = [...new Set([...c.SYSTEM.matchAll(/"([a-z0-9]+(?:_[a-z0-9]+)+)"/g)].map((m) => m[1]))];
  assert.ok(cites.length > 8);
  for (const champ of cites) assert.ok(new RegExp(`\\b${champ}:`).test(code) || reponse.includes(`"${champ}"`), `champ « ${champ} » introuvable`);
});

test("consignes : les échelles de ressenti et les limites non vérifiées sont dites", () => {
  assert.match(c.SYSTEM, /sommeil \(1 génial, 4 mal\)/);
  assert.match(c.SYSTEM, /motivation \(1 extrême, 4 faible\)/);
  assert.match(c.SYSTEM, /Ce que l'application ne vérifie pas/);
});

test("consignes : après une semaine allégée, le coach choisit d'après trois signaux, sous un plafond que le code vérifie", async () => {
  assert.match(c.SYSTEM, /c'est toi qui choisis le volume de reprise, d'après trois signaux : fatigue et courbatures .* ; sommeil et FC de repos .* ; footings faciles .*\. Au moins deux bons sur trois : reviens au volume de la semaine d'avant, sans rien ajouter/);
  assert.match(c.SYSTEM, /Un signal sans donnée n'est pas un bon signal/);
  assert.match(c.SYSTEM, /semaine allégée voulue, hors affûtage : si elle a été basse à cause d'une douleur ou d'une maladie, reste près de ce volume/);
  assert.match(c.SYSTEM, /"niveau_a_retrouver_km" s'il n'est pas à 0/);
  // Les trois signaux sont bien dans les données que Claude reçoit
  const { ressenti_14_jours: [jour], sorties_recentes: [sortie] } = await c.construireContexte(async (m, chemin) => ({ status: 200, data:
    chemin.includes("/wellness") ? [{ id: iso(new Date()), fatigue: 2, soreness: 1, sleepQuality: 2, restingHR: 52 }]
    : chemin.includes("/activities") ? [{ type: "Run", start_date_local: iso(new Date()) + "T08:00:00", distance: 8000, moving_time: 2900, icu_rpe: 3, feel: 2 }] : [] }));
  assert.deepEqual([jour.fatigue, jour.courbatures, jour.sommeil, jour.fc_repos, sortie.effort_percu, sortie.sensation], [2, 1, 2, 52, 3, 2]);
});

test("consignes : une hausse de volume par cycle, une allure qui ne monte qu'après un test, un levier à la fois", () => {
  const ligne = (debut) => c.SYSTEM.split("\n").find((l) => l.startsWith(debut));
  assert.match(ligne("- Volume : une seule hausse"), /par cycle de 4 semaines, de 10 % au plus\. L'ordre : retrouver .* monter, tenir, alléger/);
  assert.match(ligne("- Volume : une seule hausse"), /Jamais de hausse si "fatigue_haute" ou "douleur_14_jours" est vrai, après une maladie, en reprise ou pendant l'affûtage/);
  // Les trois signaux ne sont décrits qu'une fois, à la ligne suivante : le renvoi doit rester juste.
  assert.match(c.SYSTEM, /trois signaux décrits à la ligne suivante[^\n]*\n- Après une semaine allégée[^\n]*d'après trois signaux/);
  assert.match(ligne("- Vitesse"), /ne monte qu'après un test\. Entre deux tests, garde les cibles .*d'au moins 0,5 km\/h .* d'un cran, environ 2 %/);
  assert.ok(ligne("- Un seul levier à la fois"));
  assert.match(c.SYSTEM.slice(c.SYSTEM.indexOf("Ce que l'application ne vérifie pas")), /une seule hausse de volume par cycle de 4 semaines, un seul levier à la fois/);
});

test("consignes : ce qu'elles interdisent est bien bloqué, ce qu'elles conseillent passe", () => {
  const cx = {
    aujourdhui: "2030-01-07", horizon_fin: "2030-01-20", allure_seuil: "4'30/km", _allureCalcul: 360,
    semaines_passees: [30, 30, 30, 30].map((km) => ({ km })), semaine_courante: { semaine: "2030-01-07", km_deja_faits: 0, sorties_deja_faites: 0 },
    sorties_recentes: [], seances_prevues: [],
    etats: { douleur_recente: null, fatigue_haute: false, reference_volume_km: 30, semaine_allegee_due: false, plus_longue_sortie_30j_km: 16, plus_longue_sortie_30j_min: 100 },
  };
  const lire = (description, nom = "Séance") => c.appliquerGardeFous(cx, { ajustements: [
    { action: "ajouter", event_id: 0, date: "2030-01-08", type: "autre", nom, description, distance_km: 0, intensite: "facile", raison: "" }] }).changes[0];
  for (const d of ["- 20m 75-82% Pace", "- 90m", "- 1h30m", "- 1m30s", "6x\n- 400mtr\n- 1m trot\n", "- 20m\nReste relâché", "8x\n- 30s\n- 30s trot\n\n- 3m trot\n\n8x\n- 30s\n- 30s trot\n"]) {
    assert.deepEqual(lire(d).blocages, [], d);
  }
  for (const d of ["- 20m 5:30/km", "- 20m à 10 km/h", "- 20m 140 bpm", "- 20m puis 3km", "- 20m\n- Reste relâché", "3 x 10 min\n- 10m\n- 2m trot", "2x\n- 5m\n3x\n- 1m\n"]) {
    assert.ok(lire(d).blocages.length, d);
  }
  for (const [texte, attendu] of [["Z2", "facile"], ["Z3", "moderee"], ["effort 4/10", "facile"], ["effort 5/10", "moderee"], ["84% Pace", "facile"], ["85% Pace", "moderee"]]) {
    assert.equal(lire("- 20m " + texte).intensite, attendu, texte);
  }
  for (const nom of ["8 x 400 m", "Footing à la place du seuil", "Footing, pas de côtes"]) assert.equal(lire("- 20m", nom).intensite, "dure", nom);
});

// La semaine type des consignes (mardi qualité, jeudi footing, dimanche sortie longue), avec les modèles de la bibliothèque.
for (const [phase, types] of Object.entries({
  foncier: ["fartlek", "footing", "sortie_longue"],
  developpement: ["seuil", "footing_accelerations", "sortie_longue"],
  specifique: ["allure_marathon", "footing", "sortie_longue_allure_marathon"],
})) {
  test(`semaine type à 3 sorties, ${phase} : passe les garde-fous`, () => {
    const jour = (n) => iso(new Date(2030, 0, 7 + n)); // un lundi
    const cx = {
      aujourdhui: jour(0), horizon_fin: jour(13), allure_seuil: null,
      semaines_passees: [32, 33, 34, 35].map((km) => ({ km })),
      semaine_courante: { semaine: jour(0), km_deja_faits: 0, sorties_deja_faites: 0 },
      sorties_recentes: [], seances_prevues: [], _allureCalcul: 360,
      etats: { douleur_recente: null, fatigue_haute: false, reference_volume_km: 35, semaine_allegee_due: false, plus_longue_sortie_30j_km: 16, plus_longue_sortie_30j_min: 105 },
    };
    const ajustements = types.flatMap((type, i) => [0, 7].map((s) => {
      const m = c.SEANCES.find((x) => x.id === type).modele;
      return { action: "ajouter", event_id: 0, date: jour([1, 3, 6][i] + s), type, nom: m.nom, description: m.texte, distance_km: 0, intensite: "facile", raison: "" };
    }));
    for (const x of c.appliquerGardeFous(cx, { ajustements }).changes) assert.ok(x.ok, `${x.nom} : ${x.blocages.join(" ")}`);
  });
}

(async () => {
  for (const [nom, fn] of tests) { await fn(); console.log("ok - " + nom); }
  console.log(`\n${tests.length} tests réussis.`);
})().catch((e) => { console.error(e); process.exit(1); });
