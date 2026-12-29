// Tests de construireContexte (charge et état du coureur), avec un faux Intervals.icu : node test/contexte.test.js
// Toutes les données sont fictives.
process.env.TZ = "Europe/Paris"; // les passages à l'heure d'été et d'hiver font partie des tests
require("./sans-fiche");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const c = require("../coach");

// « Aujourd'hui » simulé
const VraieDate = Date;
let maintenant = null;
globalThis.Date = class extends VraieDate {
  constructor(...a) { if (a.length) super(...a); else super(maintenant); }
};
const a10h = (jour) => new VraieDate(`${jour}T10:00:00`).getTime();

let demandes = [];
async function contexte({ jour = "2026-12-16", activites = [], bienEtre = [], evenements = [], reglages = {} } = {}) {
  maintenant = a10h(jour); // par défaut un mercredi : la période finit le mardi 29/12
  demandes = [];
  return c.construireContexte(async (method, path) => {
    assert.equal(method, "GET");
    demandes.push(path);
    if (path.includes("/activities")) return { status: 200, data: activites };
    if (path.includes("/wellness")) return { status: 200, data: bienEtre };
    if (path.includes("/events")) {
      // Comme le vrai service : seulement les séances entre oldest et newest, bornes comprises
      const q = new URLSearchParams(path.split("?")[1]);
      return { status: 200, data: evenements && evenements.filter((e) => !e.start_date_local || (e.start_date_local.slice(0, 10) >= q.get("oldest") && e.start_date_local.slice(0, 10) <= q.get("newest"))) };
    }
    return { status: 200, data: reglages };
  });
}
const sortie = (jour, km, min, extra = {}) => ({ type: "Run", name: "Footing", start_date_local: `${jour}T08:00:00`, distance: km * 1000, moving_time: min * 60, ...extra });
const prevue = (id, jour, extra = {}) => ({ id, category: "WORKOUT", type: "Run", name: "Footing", description: "- 40m footing", start_date_local: `${jour}T00:00:00`, ...extra });
const douleurSi = async (comments) => (await contexte({ bienEtre: [{ id: "2026-12-16", comments }] })).etats.douleur_recente;

const tests = [];
const test = (nom, fn) => tests.push([nom, fn]);

test("allure de calcul : les 10 sorties les plus récentes, quel que soit l'ordre d'Intervals", async () => {
  // 10 sorties récentes à 6'00/km, 6 plus anciennes à 8'00/km
  const jours = ["12-15", "12-13", "12-11", "12-09", "12-07", "12-05", "12-03", "12-01", "11-29", "11-27", "11-25", "11-23", "11-21", "11-19", "11-17", "11-15"];
  const activites = jours.map((j, i) => sortie(`2026-${j}`, 10, i < 10 ? 60 : 80));
  for (const liste of [activites, [...activites].reverse()]) {
    const ctx = await contexte({ activites: liste });
    assert.equal(Math.round(ctx._allureCalcul), 342, "6'00/km, 5 % plus rapide");
    assert.equal(ctx.sorties_recentes.at(-1).date, "2026-12-15", "de la plus ancienne à la plus récente");
  }
});

test("bien-être : la forme est celle du dernier jour, quel que soit l'ordre", async () => {
  const bienEtre = [{ id: "2026-12-16", ctl: 30, atl: 55 }, { id: "2026-12-10", ctl: 30, atl: 25 }];
  for (const liste of [bienEtre, [...bienEtre].reverse()]) {
    const ctx = await contexte({ bienEtre: liste });
    assert.equal(ctx.etats.forme, -25);
    assert.equal(ctx.etats.fatigue_haute, true);
  }
});

test("forme : un jour sans fatigue de charge n'est pas pris pour une forme excellente", async () => {
  const ctx = await contexte({ bienEtre: [{ id: "2026-12-15", ctl: 30, atl: 55 }, { id: "2026-12-16", ctl: 30 }] });
  assert.equal(ctx.etats.forme, -25);
  assert.equal(ctx.etats.fatigue_haute, true);
});

test("semaines avant la course : justes au passage à l'heure d'été et d'hiver", () => {
  assert.equal(c.semainesAvant("2027-03-22", "2027-03-29"), 1, "heure d'été le 28/03/2027");
  assert.equal(c.semainesAvant("2027-03-22", "2027-03-28"), 0);
  assert.equal(c.semainesAvant("2027-01-17", "2027-04-11"), 12);
  assert.equal(c.semainesAvant("2027-10-25", "2027-11-01"), 1, "heure d'hiver le 31/10/2027");
  assert.equal(c.semainesAvant("2027-10-26", "2027-11-01"), 0);
});

test("allure affichée : jamais 60 secondes", async () => {
  const allure = async (min, km) => (await contexte({ activites: [sortie("2026-12-15", km, min)] })).sorties_recentes[0].allure;
  assert.equal(await allure(59.95, 10), "6'00/km"); // 359,7 s/km
  assert.equal(await allure(59.9, 10), "5'59/km"); // 359,4 s/km
});

test("douleur en commentaire : repérée", async () => {
  for (const t of [
    "Douleur au genou", "mal au dos", "tendon d'Achille sensible", "achille raide ce matin", "hanche droite bizarre", "le tibia chauffe",
    "Pied gauche pas terrible", "dos bloqué", "aponévrose", "ischio qui tire", "ça tire derrière la cuisse", "j’ai fini en boitant",
    "je boite un peu", "un élancement", "petite gêne", "gêné à la fin", "ça me lance", "ça coince à l'aine", "périostite",
    "tendinite", "mollet dur", "blessé", "crampe", "rdv kiné demain",
    // un exercice ou une pente cités n'effacent pas la douleur qui suit
    "renfo mollets, mollet gauche dur", "renfo mollets car raides", "étirements des mollets car contractés", "renfo fessiers : petite gêne",
    "mollet raide dans la côte raide", "descente raide : genoux", "vent dans le dos, dos bloqué ensuite", "montées de genoux, genou droit qui tire",
    // négations ambiguës ou incomplètes : on alerte
    "pas de douleur au genou mais le mollet tire", "pas de douleur sauf en descente", "je n'ai mal qu'en courant",
    "je n'ai plus mal qu'en descente", "pas de douleur au repos", "pas de douleur aujourd'hui, hier oui", "aucune douleur, mal au pied",
    "encore plus mal au genou", "j'ai plus mal au genou qu'hier", "plus de douleur qu'hier", "impossible de courir sans douleur",
    "ce n'est pas sans douleur", "pas mal de douleurs", "pas mal au genou", "pas de grosse douleur", "pas de douleur ?",
    "pas de douleur au genou gauche. Genou droit sensible", "dormi mal au dos", "aucune douleur, ça chauffe un peu", "pas de douleur, juste des picotements",
  ]) assert.ok(await douleurSi(t), `devrait alerter : ${t}`);
});

test("douleur en commentaire : pas de fausse alerte quand la négation est claire", async () => {
  for (const t of [
    "Aucune douleur", "pas de douleur", "Pas de douleur.", "Pas de douleur au genou, bonne séance", "je n'ai plus mal au genou",
    "Je n’ai pas mal.", "plus aucune douleur au mollet gauche", "footing sans douleur", "pas de douleur ni de gêne", "aucune gêne et bonnes jambes",
    "vent de dos au retour", "vent fort dans le dos", "montées de genoux et talons-fesses", "belle côte raide à la fin", "descente très raide, prudent",
    "renfo fessiers et quadriceps", "gainage puis renfo ischios/mollets, bonne séance", "étirements des mollets",
    "pas mal du tout", "pas mal !", "mal dormi", "dormi très mal", "allé au travail à pied", "belle foulée, étirements faits", "bien dormi", "séance géniale", "",
  ]) assert.equal(await douleurSi(t), null, `ne devrait pas alerter : ${t}`);
});

test("fin de période : les séances jusqu'au dimanche comptent dans les limites, sans être modifiables", async () => {
  const activites = ["11-17", "11-24", "12-01", "12-08"].flatMap((j) => [sortie(`2026-${j}`, 15, 90), sortie(`2026-${j}`, 15, 90)]);
  // La période finit le mardi 29/12 ; la semaine du 28/12 a déjà 3 séances après cette date
  const evenements = [
    prevue(1, "2026-12-22", { description: "- 150m footing" }), // assez de km pour que le volume ne bloque pas la semaine suivante
    prevue(2, "2026-12-30", { name: "Seuil", description: "- 30m seuil" }),
    prevue(3, "2027-01-01"),
    prevue(4, "2027-01-03", { description: "- 60m footing" }),
    prevue(5, "2027-01-04"),
  ];
  const ctx = await contexte({ activites, evenements });
  assert.equal(ctx.horizon_fin, "2026-12-29");
  assert.deepEqual(ctx.seances_prevues.map((s) => s.event_id), [1]);
  assert.deepEqual(ctx.seances_apres_periode.map((s) => s.event_id), [2, 3, 4], "jusqu'au dimanche 03/01 compris");

  const ajout = (date, nom, description) => ({ action: "ajouter", event_id: 0, date, type: "autre", nom, description, distance_km: 0, intensite: "facile", raison: "" });
  const facile = c.appliquerGardeFous(ctx, { ajustements: [ajout("2026-12-28", "Footing", "- 30m footing")] });
  const f = facile.changes.find((x) => x.action === "ajouter");
  assert.equal(f.ok, false, "ce serait la 4e sortie de la semaine");
  assert.match(f.blocages.join(), /4 sorties/);
  assert.equal(facile.semaines.at(-1).sorties, 3);

  const intense = c.appliquerGardeFous(await contexte({ activites, evenements: evenements.slice(0, 2) }), { ajustements: [ajout("2026-12-29", "Fartlek", "- 30m fartlek")] });
  assert.match(intense.changes.find((x) => x.action === "ajouter").blocages.join(), /deux jours de suite/);

  const { changes } = c.appliquerGardeFous(ctx, { ajustements: [{ action: "supprimer", event_id: 3, date: "2027-01-01" }] });
  assert.equal(changes.find((x) => x.event_id === 3).ok, false, "hors période : intouchable");
  assert.ok(!changes.some((x) => x.event_id === 2 || x.event_id === 4), "jamais proposées");
});

// 4 semaines à 30 km (2 x 15 km) avant le lundi 14/12 : plafond de 33 km, pas de semaine allégée due
const passees = ["11-17", "11-20", "11-24", "11-27", "12-01", "12-04", "12-08", "12-11"].map((j) => sortie(`2026-${j}`, j === "12-04" ? 9 : 15, 90));
const ajuste = (action, event_id, date, extra = {}) => ({ action, event_id, date, type: "autre", nom: "Footing neuf", description: "- 30m footing", distance_km: 0, intensite: "facile", raison: "", ...extra });
const INTENSE = { nom: "Fartlek", description: "- 30m fartlek" };
const verdict = (ctx, ...ajustements) => c.appliquerGardeFous(ctx, { ajustements }).changes.filter((x) => x.action !== "garder").map((x) => (x.ok ? "ok" : x.blocages.join(" ")));

// Volume d'une semaine à l'autre. kms : les 4 semaines terminées avant le lundi 14/12, une sortie chacune.
const semaines = (kms, extra = {}) => kms.flatMap((km, i) => (km ? [sortie(`2026-${["11-18", "11-25", "12-02", "12-09"][i]}`, km, km * 6, extra[i])] : []));
const plafond = async (kms, { extra, ...options } = {}) => c.appliquerGardeFous(await contexte({ activites: semaines(kms, extra), ...options }), { ajustements: [] }).semaines[0].plafond_km;

test("après une semaine allégée : retour au volume d'avant, sans rien ajouter", async () => {
  for (const [kms, attendu, pourquoi] of [
    [[30, 30, 30, 24], 30, "pas 26,4 ni 33"],
    [[27, 30, 33, 26.4], 33, "volume en hausse"],
    [[24, 30, 33, 26.4], 33, "une semaine sur trois allégée"],
    [[30, 24, 30, 33], 36.3, "semaine normale : +10 %"],
    [[33, 30, 24, 27], 29.7, "au-dessus de la semaine d'avant : +10 %"],
    [[20, 20, 35, 22], 24.2, "un pic isolé n'est pas un niveau"],
    [[0, 0, 33, 26.4], 29, "une seule semaine n'est pas un niveau"],
    [[30, 30, 24, 24], 26.4, "deuxième semaine basse : +10 % depuis là"],
    [[30, 30, 30, 0], 24.8, "une semaine sans courir : inchangé"],
    [[30, 30, 0, 0], 16.5, "deux semaines sans courir : inchangé"],
    [[0, 0, 0, 0], 0, "aucune course : inchangé"],
  ]) assert.equal(await plafond(kms), attendu, `${kms} : ${pourquoi}`);
});

const course = (jour, extra) => prevue(9, jour, { category: "RACE_C", name: "10 km de Testville", ...extra });
// Date de la course objectif dans une fiche simulée : la vraie n'est jamais lue
async function avecDateDeCourse(date, fn) {
  const lire = fs.readFileSync;
  fs.readFileSync = (f, ...r) => (/coach-ia.coureur\.md$/.test(String(f)) ? `---\ndate_course: ${date}\n---\n` : lire(f, ...r));
  try { return await fn(); } finally { fs.readFileSync = lire; }
}

test("après une semaine allégée : retour refusé si la fatigue est haute, après une douleur, ou près d'une course", async () => {
  const kms = [30, 30, 30, 24];
  for (const [cas, options] of [
    ["fatigue haute", { bienEtre: [{ id: "2026-12-16", fatigue: 3 }] }],
    ["tiraillement la semaine dernière", { bienEtre: [{ id: "2026-12-10", injury: 2 }] }],
    ["douleur en commentaire la semaine dernière", { bienEtre: [{ id: "2026-12-08", comments: "mal au genou" }] }],
    ["course dans la semaine basse", { extra: { 3: { race: true } } }],
    ["course la semaine d'avant", { extra: { 2: { sub_type: "RACE" } } }],
    ["course prévue cette semaine", { evenements: [course("2026-12-20")] }],
  ]) assert.equal(await plafond(kms, options), 26.4, cas);
  // Course du calendrier déjà courue cette semaine, mais pas marquée comme course dans Intervals
  const courue = await contexte({ activites: [...semaines(kms), sortie("2026-12-15", 10, 50, { paired_event_id: 9 })], evenements: [course("2026-12-15")] });
  assert.equal(courue.etats.niveau_a_retrouver_km, 0);
  assert.equal(courue.sorties_recentes.at(-1).competition, true);

  assert.equal(await plafond(kms, { extra: { 1: { race: true } } }), 30, "course il y a 3 semaines");
  assert.equal(await plafond(kms, { evenements: [course("2026-12-22")] }), 30, "course la semaine prochaine");
  assert.equal(await plafond(kms, { bienEtre: [{ id: "2026-12-10", fatigue: 3, soreness: 2, injury: 1, comments: "pas de douleur" }] }), 30, "fatigue passée, sans douleur");
});

test("après une semaine allégée : retour refusé pendant l'affûtage et les 2 semaines après la course objectif", async () => {
  // Semaine en cours : du lundi 14 au dimanche 20/12
  for (const [date, attendu] of [["2027-01-10", 30], ["2027-01-03", 26.4], ["2026-12-20", 26.4], ["2026-12-13", 26.4], ["2026-12-06", 26.4], ["2026-11-29", 30]]) {
    assert.equal(await avecDateDeCourse(date, () => plafond([30, 30, 30, 24])), attendu, `course le ${date}`);
  }
});

test("plafond : courir moins cette semaine ne permet jamais plus la semaine suivante", async () => {
  const lundi = "2026-12-14";
  for (const [cas, kms, options] of [
    ["semaine allégée due", [30, 30, 30, 30], {}],
    ["fatigue haute", [30, 30, 30, 30], { bienEtre: [{ id: lundi, fatigue: 3 }] }],
    ["course cette semaine", [30, 30, 30, 30], { evenements: [course("2026-12-20")] }],
    ["douleur il y a 5 jours", [30, 30, 30, 30], { bienEtre: [{ id: "2026-12-09", injury: 2 }] }],
    ["pic isolé", [20, 20, 20, 35], {}],
    ["après une semaine allégée", [30, 30, 30, 24], {}],
    ["après une semaine creuse", [30, 30, 30, 5], {}],
  ]) {
    let avant = 0;
    for (let km = 1; km <= 40; km++) {
      const evenements = [...(options.evenements || []), prevue(1, "2026-12-15", { description: `- ${km}km footing` }), prevue(2, "2026-12-22")];
      const { semaines: s } = c.appliquerGardeFous(await contexte({ jour: lundi, activites: semaines(kms), ...options, evenements }), { ajustements: [] });
      assert.equal(s[0].km_apres, km);
      assert.ok(s[1].plafond_km >= avant, `${cas}, ${km} km : plafond ${s[1].plafond_km}, après ${avant}`);
      avant = s[1].plafond_km;
    }
  }
});

test("plafond : une semaine passée plus légère n'autorise jamais à courir plus", async () => {
  for (const [cas, options] of [["retour permis", {}], ["fatigue haute", { bienEtre: [{ id: "2026-12-16", fatigue: 3 }] }], ["course la semaine d'avant", { extra: { 2: { race: true } } }]]) {
    let avant = 0;
    for (let km = 0; km < 27; km++) { // à partir de 27, la semaine allégée est due
      const p = await plafond([30, 30, 30, km], options);
      assert.ok(p >= avant && p <= 30, `${cas}, ${km} km : plafond ${p}, après ${avant}`);
      avant = p;
    }
  }
  assert.equal(await plafond([30, 30, 30, 19], { bienEtre: [{ id: "2026-12-16", fatigue: 3 }] }), 21, "pas 30");
});

test("plafond : comparé à l'ancienne règle, seul change le retour au volume de la semaine d'avant", async () => {
  const valeurs = [0, 12, 21, 24, 30, 36];
  const r1 = (x) => Math.round(x * 10) / 10; // comme l'application
  let retours = 0;
  for (const a1 of valeurs) for (const b1 of valeurs) for (const c1 of valeurs) for (const d1 of valeurs) {
    const kms = [a1, b1, c1, d1];
    const moyenne = (a1 + b1 + c1 + d1) / 4;
    const due = [b1 >= 0.9 * a1 && b1, c1 >= 0.9 * b1 && c1, d1 >= 0.9 * c1 && d1].every(Boolean);
    const ancien = r1(due ? 0.8 * d1 : 1.1 * r1(d1 < 0.7 * moyenne ? moyenne : d1));
    const nouveau = await plafond(kms);
    assert.ok(nouveau === ancien || (!due && nouveau > ancien && nouveau <= c1), `${kms} : ${ancien} puis ${nouveau}`);
    if (nouveau > ancien) retours++;
  }
  assert.ok(retours > 50, `${retours} retours permis`);
});

test("semaine allégée en cours : la semaine suivante de la période revient au volume d'avant, pas plus", async () => {
  const lundi = { jour: "2026-12-14", activites: semaines([30, 30, 30, 30]) }; // allégée due : 24 km au plus cette semaine
  const seance = (date, km) => ajuste("ajouter", 0, date, { description: `- ${km}km footing` });
  const essai = async (options, ...seances) => { const r = c.appliquerGardeFous(await contexte(options), { ajustements: seances }); return [r.semaines.map((s) => s.plafond_km), r.changes.map((x) => x.blocages.join(" "))]; };
  const cette = (km) => [seance("2026-12-15", km / 2), seance("2026-12-19", km / 2)];
  const suivante = (km) => [seance("2026-12-22", km / 2), seance("2026-12-26", km / 2)];

  assert.deepEqual(await essai(lundi, ...cette(24), ...suivante(30)), [[24, 30], ["", "", "", ""]]);
  const [plafonds, blocages] = await essai(lundi, ...cette(24), ...suivante(33));
  assert.deepEqual(plafonds, [24, 30]);
  assert.match(blocages.join(), /33 km pour un plafond de 30 km \(volume d'avant la semaine allégée\)/);
  assert.deepEqual((await essai(lundi, ...cette(20), ...suivante(30)))[0], [24, 30], "alléger davantage ne permet pas plus");
  assert.deepEqual((await essai({ ...lundi, bienEtre: [{ id: "2026-12-14", fatigue: 3 }] }, ...cette(24), ...suivante(26)))[0], [24, 26.4], "fatigue haute");
  assert.deepEqual((await essai({ ...lundi, bienEtre: [{ id: "2026-12-09", injury: 2 }] }, ...cette(24), ...suivante(26)))[0], [24, 26.4], "douleur il y a 5 jours");
  assert.deepEqual((await essai({ ...lundi, evenements: [course("2026-12-20")] }, ...cette(24), ...suivante(26)))[0], [24, 26.4], "course cette semaine");
  assert.deepEqual((await essai({ ...lundi, evenements: [course("2026-12-27")] }, ...cette(24), ...suivante(26)))[0], [24, 26.4], "course la semaine de reprise");
  assert.deepEqual((await avecDateDeCourse("2027-01-10", () => essai(lundi, ...cette(24), ...suivante(26))))[0], [24, 26.4], "la reprise tomberait dans l'affûtage");
  // Une semaine vide entre les deux : le retour ne vaut que pour la semaine qui suit l'allègement
  const mercredi = { jour: "2026-12-16", activites: semaines([30, 30, 30, 30]) };
  assert.deepEqual((await essai(mercredi, seance("2026-12-17", 12), seance("2026-12-19", 12), seance("2026-12-28", 10)))[0], [24, 24]);
});

test("fin de période un dimanche : le lundi suivant sert à repérer deux jours intenses de suite, et à rien d'autre", async () => {
  const ctx = await contexte({ jour: "2026-12-14", activites: passees, evenements: [prevue(1, "2026-12-27"), prevue(2, "2026-12-28", { name: "Seuil", description: "- 30m seuil" }), prevue(3, "2026-12-29")] });
  assert.equal(ctx.horizon_fin, "2026-12-27");
  assert.deepEqual(ctx.seances_prevues.map((s) => s.event_id), [1]);
  assert.deepEqual(ctx.seances_apres_periode.map((s) => s.event_id), [2]);
  assert.match(verdict(ctx, ajuste("modifier", 1, "2026-12-27", INTENSE))[0], /deux jours de suite/);
  assert.deepEqual(verdict(ctx, ajuste("modifier", 1, "2026-12-27")), ["ok"]);
  assert.deepEqual(c.appliquerGardeFous(ctx, { ajustements: [] }).semaines.map((s) => s.semaine), ["2026-12-14", "2026-12-21"], "pas de troisième semaine");
});

test("séance intense courue sous un nom neutre : reconnue grâce à la séance du calendrier, au jour où elle a été courue", async () => {
  const seuil = (id, jour) => prevue(id, jour, { name: "Seuil", description: "- 30m seuil" });
  const neutre = (jour, id) => sortie(jour, 6, 36, { name: "Course à pied le matin", paired_event_id: id });
  const suite = async (jour, activites, evenements, date) => verdict(await contexte({ jour, activites: [...passees, ...activites], evenements }), ajuste("ajouter", 0, date, INTENSE))[0];
  assert.match(await suite("2026-12-16", [neutre("2026-12-15", 1)], [seuil(1, "2026-12-15")], "2026-12-16"), /deux jours de suite/, "hier");
  assert.match(await suite("2026-12-14", [neutre("2026-12-13", 1)], [seuil(1, "2026-12-13")], "2026-12-14"), /deux jours de suite/, "hier dimanche, semaine précédente");
  assert.match(await suite("2026-12-18", [neutre("2026-12-14", 1), neutre("2026-12-16", 2)], [seuil(1, "2026-12-14"), seuil(2, "2026-12-16")], "2026-12-18"), /2 au plus/, "deux depuis lundi");
  // Prévue jeudi, courue mercredi : elle ne compte qu'une fois, le mercredi
  const avance = [[neutre("2026-12-16", 1)], [seuil(1, "2026-12-17")]];
  assert.equal(await suite("2026-12-16", ...avance, "2026-12-18"), "ok");
  assert.match(await suite("2026-12-16", ...avance, "2026-12-17"), /deux jours de suite/);
  // Prévue lundi et manquée : elle ne compte plus et ne peut plus être modifiée
  const manquee = await contexte({ jour: "2026-12-16", activites: passees, evenements: [seuil(1, "2026-12-14")] });
  assert.deepEqual(manquee.seances_prevues, []);
  assert.deepEqual(verdict(manquee, ajuste("ajouter", 0, "2026-12-16", INTENSE)), ["ok"]);
});

test("course inscrite au calendrier : protégée, comptée comme une sortie intense, sans ses km d'entraînement", async () => {
  for (const category of ["RACE_A", "RACE_B", "RACE_C"]) {
    const ctx = await contexte({ jour: "2026-12-16", activites: passees, evenements: [prevue(9, "2026-12-27", { category, name: "Marathon de Testville", description: "", distance: 42195 }), { ...prevue(10, "2026-12-20"), category: "NOTE" }] });
    assert.deepEqual(ctx.seances_prevues.map((s) => [s.event_id, s.competition, s.protegee, s.intensite, s.km_estimes]), [[9, true, true, "dure", 42.2]], "une note n'est pas une séance");
    for (const a of [ajuste("modifier", 9, "2026-12-27"), ajuste("supprimer", 9, "2026-12-27")]) assert.match(verdict(ctx, a)[0], /protégée/);
    assert.match(verdict(ctx, ajuste("ajouter", 0, "2026-12-26", INTENSE))[0], /deux jours de suite/, "pas de séance intense la veille");
    const footings = ["2026-12-21", "2026-12-23", "2026-12-25"].map((d) => ajuste("ajouter", 0, d));
    assert.deepEqual(verdict(ctx, ...footings.slice(0, 2)), ["ok", "ok"], "les 42 km n'interdisent pas les footings de la semaine");
    assert.match(verdict(ctx, ...footings)[2], /4 sorties/);
  }
});

test("course déjà courue : compte comme séance intense", async () => {
  for (const extra of [{ race: true }, { sub_type: "RACE" }]) {
    const ctx = await contexte({ activites: [...passees, sortie("2026-12-15", 10, 55, { name: "10 km de Testville", ...extra })] });
    assert.match(verdict(ctx, ajuste("ajouter", 0, "2026-12-16", INTENSE))[0], /deux jours de suite/);
  }
});

test("douleur : la course reste au calendrier, avec un conseil ; un commentaire mal compris peut être reformulé", async () => {
  const evenements = [prevue(1, "2026-12-17"), prevue(9, "2026-12-18", { category: "RACE_B", name: "Semi de Testville", description: "" })];
  const repos = (bienEtre) => contexte({ evenements, bienEtre: [{ id: "2026-12-16", ...bienEtre }] }).then(c.propositionDouleur);
  const signalee = await repos({ injury: 3 });
  assert.deepEqual(signalee.ajustements.map((a) => a.event_id), [1]);
  assert.match(signalee.analyse, /Semi de Testville.*avis médical/);
  assert.doesNotMatch(signalee.analyse, /reformule/);
  assert.match((await repos({ comments: "genou sensible" })).analyse, /reformule-le/);
});

test("sortie sans distance (tapis) cette semaine : estimée d'après sa durée", async () => {
  const activites = [sortie("2026-12-15", 0, 57), sortie("2026-12-08", 10, 60)];
  const ctx = await contexte({ activites });
  assert.equal(ctx.semaine_courante.km_deja_faits, 10, "57 min à 5'42/km");
  assert.equal(ctx.semaine_courante.sorties_deja_faites, 1);
  assert.equal(ctx.semaines_passees.at(-1).km, 10);
});

test("données manquantes : le contexte se construit quand même", async () => {
  const vide = await contexte({ activites: null, bienEtre: null, evenements: null, reglages: null });
  assert.equal(vide.etats.reference_volume_km, 0);
  assert.equal(vide.etats.forme, null);
  assert.equal(vide.etats.fatigue_haute, false);
  const ctx = await contexte({
    activites: [sortie("2026-12-15", 10, 60), { type: "Run", distance: 5000 }, { ...sortie("2026-12-14", 5, 0), moving_time: null }],
    evenements: [prevue(1, "2026-12-18"), { id: 2, category: "WORKOUT", type: "Run" }],
  });
  assert.deepEqual(ctx.sorties_recentes.map((s) => s.allure), [null, "6'00/km"]);
  assert.deepEqual(ctx.seances_prevues.map((s) => s.event_id), [1]);
});

test("séance associée à une sortie : réalisée, même courue un autre jour ; une association inconnue ne change rien", async () => {
  const ctx = await contexte({
    activites: [sortie("2026-12-15", 8, 48, { paired_event_id: 1 }), sortie("2026-12-14", 8, 48, { paired_event_id: 99 })],
    evenements: [prevue(1, "2026-12-17"), prevue(2, "2026-12-18")],
  });
  assert.deepEqual(ctx.seances_prevues.map((s) => s.realisee), [true, false]);
});

test("douleur dans le commentaire d'une sortie : comme dans le ressenti, sur 3 puis 14 jours", async () => {
  const avec = (jour, extra = {}) => contexte({ activites: [sortie(jour, 8, 48, { description: "Belle sortie. " + "x".repeat(700) + " douleur au genou", ...extra })] });
  const recent = await avec("2026-12-14");
  assert.equal(recent.etats.douleur_recente.date, "2026-12-14");
  assert.equal(recent.etats.douleur_recente.sortie, "Footing");
  assert.equal(recent.etats.douleur_14_jours, true);
  assert.equal(recent.sorties_recentes[0].commentaire.length, 600);
  const avant = await avec("2026-12-13");
  assert.equal(avant.etats.douleur_recente, null);
  assert.equal(avant.etats.douleur_14_jours, true);
  assert.equal((await avec("2026-12-01")).etats.douleur_14_jours, false);
  assert.equal((await avec("2026-12-14", { description: "pas de douleur" })).etats.douleur_recente, null);
});

// Discussion sur une sortie : faux Intervals.icu et faux Claude
async function discuter(demande, { pannes = [], sortieLue = {} } = {}) {
  maintenant = a10h("2026-12-16");
  const vu = { chemins: [] };
  const a = sortie("2026-12-15", 10, 50, { id: "i1", paired_event_id: 7, icu_rpe: 3, ...sortieLue });
  const intervals = async (methode, chemin) => {
    assert.equal(methode, "GET", "la discussion n'écrit jamais");
    vu.chemins.push(chemin);
    if (pannes.some((p) => chemin.includes(p))) return { status: 404, data: null };
    if (chemin === "/activity/i1") return { status: 200, data: a };
    if (chemin.endsWith("/intervals")) return { status: 200, data: { icu_intervals: [{ type: "WORK", distance: 1000, moving_time: 250, average_heartrate: 160.4 }, { type: "RECOVERY", distance: 0, moving_time: 60 }] } };
    if (chemin.endsWith("/events/7")) return { status: 200, data: { name: "Seuil", description: "- 8m 100% Pace" } };
    if (chemin.includes("/sport-settings")) return { status: 200, data: { threshold_pace: 4 } };
    return { status: 200, data: chemin.includes("/activities") ? [a] : [] };
  };
  const claude = async (o) => { Object.assign(vu, o); return { result: " Bien joué. " }; };
  const r = await c.discuterSortie(intervals, "i1", { claude, ...demande });
  return { ...r, vu, donnees: JSON.parse(vu.demande.split("\n\n")[1]) };
}

test("discussion : la sortie est comparée au prévu, avec le ressenti à l'écran, sans rien écrire", async () => {
  const { reponse, vu, donnees } = await discuter({ message: "Alors ?", ressenti: { icu_rpe: 8 }, echanges: [{ de: "coureur", texte: "Bonjour" }, { de: "coach", texte: "Salut" }] });
  assert.equal(reponse, "Bien joué.");
  assert.equal(donnees.sortie.effort_percu, 8, "l'effort affiché, pas celui enregistré");
  assert.deepEqual(donnees.sortie.troncons[0], { distance_m: 1000, duree_s: 250, allure: "4'10/km", pct_allure_seuil: 100, fc_moy: 160, fc_max: null, denivele_m: null });
  assert.equal(donnees.sortie.troncons[1].allure, null, "sans distance : pas d'allure");
  assert.equal(donnees.sortie.troncons[1].recuperation, true);
  assert.equal(donnees.seance_prevue.deroule, "- 8m 100% Pace");
  assert.match(vu.demande, /Moi : Bonjour\nToi : Salut\n\nMa question : Alors \?$/);
  assert.notEqual(vu.nom, "consigne.txt", "ne remplace pas la consigne d'une analyse en cours");
});

test("discussion : détail ou séance prévue illisibles, le coach répond quand même ; sortie introuvable, c'est dit", async () => {
  const { donnees } = await discuter({ message: "Alors ?" }, { pannes: ["/intervals", "/events/7"] });
  assert.equal(donnees.sortie.troncons, null);
  assert.equal(donnees.seance_prevue, null);
  await assert.rejects(discuter({ message: "Alors ?" }, { pannes: ["/activity/i1"] }), /introuvable/);
  await assert.rejects(discuter({ message: "Alors ?" }, { sortieLue: { type: "Ride" } }), /introuvable/);
});

test("discussion : une douleur est rappelée par le code, sans dépendre de Claude", async () => {
  assert.match((await discuter({ message: "J'ai mal au genou, je continue ?" })).reponse, /^Si tu parles d'une douleur : repos[^]*Bien joué\.$/);
  assert.match((await discuter({ message: "Alors ?", ressenti: { description: "mollet douloureux" } })).reponse, /^Si tu parles d'une douleur/);
});

test("« du mal à tenir » n'est pas une douleur ; « du mal à marcher » en est peut-être une", () => {
  for (const t of ["j'ai eu du mal à tenir le 3e bloc", "du mal à finir"]) assert.equal(c.signaleDouleur(t), false, t);
  for (const t of ["du mal à marcher", "du mal à tenir debout", "du mal à finir, mollet dur", "mal au genou"]) assert.equal(c.signaleDouleur(t), true, t);
});

test("discussion : question vide ou trop longue, échanges invalides : refusés", async () => {
  await assert.rejects(discuter({ message: "  " }), /Écris ta question/);
  await assert.rejects(discuter({ message: "a".repeat(601) }), /trop longue/);
  for (const echanges of ["x", [null], [{ de: "système", texte: "x" }], Array(13).fill({ de: "coach", texte: "x" })]) {
    await assert.rejects(discuter({ message: "Alors ?", echanges }), /Échanges illisibles/);
  }
});

// Question sur une séance à venir (mercredi 16/12/2026) : faux Intervals.icu et faux Claude
async function demander(message, { seance = {}, voisines = [], sorties = [], bienEtre = [], seuil = 4, echanges } = {}) {
  maintenant = a10h("2026-12-16");
  const vu = {};
  const e = { id: 7, category: "WORKOUT", type: "Run", name: "Seuil", description: "- 20m footing\n\n3x\n- 8m 97-100% Pace\n- 2m trot", start_date_local: "2026-12-18T00:00:00", moving_time: 3000, ...seance };
  const intervals = async (methode, chemin) => {
    assert.equal(methode, "GET", "la discussion n'écrit jamais");
    if (chemin.endsWith("/events/7")) return e.absente ? { status: 404, data: null } : { status: 200, data: e };
    if (chemin.includes("/sport-settings")) return { status: 200, data: { threshold_pace: seuil } };
    if (chemin.includes("/events?")) {
      const [, debut, fin] = chemin.match(/oldest=([\d-]+)&newest=([\d-]+)/);
      return { status: 200, data: [e, ...voisines].filter((x) => x.start_date_local.slice(0, 10) >= debut && x.start_date_local.slice(0, 10) <= fin) };
    }
    return { status: 200, data: chemin.includes("/activities") ? sorties : bienEtre };
  };
  const claude = async (o) => { Object.assign(vu, o); return { result: "Bonne séance." }; };
  const r = await c.discuterPrevue(intervals, "7", { message, echanges, claude });
  return { ...r, vu, donnees: JSON.parse(vu.demande.split("\n\n")[1]) };
}

test("séance à venir : déroulé avec les allures, date et voisines, sans rien écrire", async () => {
  const footing = { id: 8, category: "WORKOUT", type: "Run", name: "Footing", description: "- 40m footing", start_date_local: "2026-12-19T00:00:00", moving_time: 2400 };
  const { reponse, vu, donnees } = await demander("À quoi sert-elle ?", { voisines: [footing] });
  assert.equal(reponse, "Bonne séance.");
  const { seance } = donnees;
  assert.match(seance.deroule, /97-100% Pace \(4'18 à 4'10\/km\)/);
  assert.deepEqual([seance.jour, seance.dans_jours, seance.intensite, seance.duree_min, seance.test_ou_course, seance.sortie_deja_faite_ce_jour], ["vendredi", 2, "intense", 50, false, false]);
  assert.deepEqual(donnees.autres_seances.map((s) => [s.nom, s.jour, s.intensite]), [["Footing", "samedi", "facile"]], "sans la séance elle-même");
  assert.match(vu.demande, /ma séance\.[^]*Ma question : À quoi sert-elle \?$/);
  assert.ok(!["consigne.txt", "consigne-sortie.txt"].includes(vu.nom), "ne remplace pas la consigne d'une autre demande en cours");
  assert.match((await demander("Alors ?", { seuil: null })).donnees.seance.deroule, /97-100% Pace\n/, "allure seuil pas réglée");
});

test("séance à venir : au-delà des 14 jours du contexte aussi ; un test est reconnu ; une sortie du jour est signalée", async () => {
  const loin = await demander("Alors ?", { seance: { start_date_local: "2027-01-10T00:00:00", name: "Test VMA" } });
  assert.equal(loin.donnees.seance.dans_jours, 25);
  assert.equal(loin.donnees.seance.test_ou_course, true);
  const auj = await demander("Alors ?", { seance: { start_date_local: "2026-12-16T00:00:00" }, sorties: [sortie("2026-12-16", 8, 45)] });
  assert.equal(auj.donnees.seance.sortie_deja_faite_ce_jour, true);
});

test("séance introuvable, d'un autre sport, passée ou déjà courue : c'est dit, sans appeler Claude", async () => {
  await assert.rejects(demander("Alors ?", { seance: { absente: true } }), /introuvable/);
  await assert.rejects(demander("Alors ?", { seance: { type: "Ride" } }), /introuvable/);
  await assert.rejects(demander("Alors ?", { seance: { category: "NOTE" } }), /introuvable/);
  await assert.rejects(demander("Alors ?", { seance: { start_date_local: "2026-12-15T00:00:00" } }), /déjà passée/);
  await assert.rejects(demander("Alors ?", { seance: { start_date_local: "2026-12-16T00:00:00" }, sorties: [sortie("2026-12-16", 8, 45, { paired_event_id: 7 })] }), /déjà passée/);
});

test("séance à venir : le repos est rappelé par le code si une douleur est dite ou déjà signalée", async () => {
  const bienEtre = [{ id: "2026-12-15", injury: 3 }];
  assert.match((await demander("Je peux la faire plus vite ?", { bienEtre })).reponse, /^Tu as signalé une douleur[^]*repos[^]*\n\nBonne séance\.$/);
  assert.match((await demander("J'ai mal au genou, je la fais ?")).reponse, /^Si tu parles d'une douleur : repos/);
  const echanges = [{ de: "coureur", texte: "Alors ?" }, { de: "coach", texte: "Repos." }];
  assert.equal((await demander("Et samedi ?", { bienEtre, echanges })).reponse, "Bonne séance.", "rappelé une fois par discussion");
});

test("les questions toutes prêtes ne déclenchent pas le rappel de douleur", () => {
  const page = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "public", "app.js"), "utf8");
  const pretes = [...page.matchAll(/const QUESTIONS_\w+ = (\[.*\]);/g)].flatMap((m) => JSON.parse(m[1]));
  assert.equal(pretes.length, 6);
  for (const q of pretes) assert.equal(c.signaleDouleur(q), false, q);
});

(async () => {
  let echecs = 0;
  for (const [nom, fn] of tests) {
    try { await fn(); console.log("ok -", nom); } catch (e) { echecs++; console.error(`ÉCHEC - ${nom}\n  ${e.message}`); }
  }
  console.log(`\n${tests.length - echecs} tests réussis sur ${tests.length}.`);
  if (echecs) process.exitCode = 1;
})();
