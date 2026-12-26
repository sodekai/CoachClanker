// Tests de l'interface sans navigateur : public/app.js est chargé avec une page factice.
// Données fictives. Lancement : node test/interface.test.js
require("./sans-fiche");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function element() {
  return {
    value: "", max: "", textContent: "", innerHTML: "", hidden: false, dataset: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, setAttribute() {}, focus() {}, reset() {}, querySelectorAll: () => [],
  };
}

// Une page neuve ; repondre(methode, chemin, corps) simule le serveur local
function ouvrir(repondre = () => []) {
  const elements = {};
  const appels = [];
  const contexte = {
    console, setTimeout: () => 0, clearTimeout() {}, confirm: () => true, scrollTo() {},
    document: {
      querySelector: (s) => (elements[s] = elements[s] || element()),
      querySelectorAll: () => [], addEventListener() {}, body: element(),
    },
    fetch: async (chemin, o) => {
      const corps = o.body ? JSON.parse(o.body) : undefined;
      appels.push({ methode: o.method, chemin, corps });
      const r = await repondre(o.method, chemin, corps);
      return { ok: !(r && r.panne), status: (r && r.panne) || 200, json: async () => (r && r.panne ? { error: r.message || "panne" } : r) };
    },
  };
  contexte.window = contexte;
  vm.createContext(contexte);
  for (const f of ["seances.js", "app.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8"), contexte);
  return { lire: (code) => vm.runInContext(code, contexte), el: (s) => contexte.document.querySelector(s), appels };
}

// Le vrai coach.js derrière l'interface, sur un faux calendrier en mémoire ; pannes : nombre de suppressions qui échouent.
function calendrier(seances, ajustements) {
  const coach = require("../coach");
  const cal = { seances, creations: 0, pannes: 0 };
  const intervals = async (methode, chemin, corps) => {
    if (methode === "POST") {
      const cree = { ...corps, id: 100 + ++cal.creations };
      cal.seances.push(cree);
      return { status: 200, data: cree };
    }
    if (methode === "DELETE") {
      if (cal.pannes-- > 0) return { status: 500, data: null };
      cal.seances = cal.seances.filter((e) => e.id !== Number(chemin.split("/").pop()));
      return { status: 200, data: null };
    }
    return { status: 200, data: chemin.includes("/events") ? structuredClone(cal.seances) : [] };
  };
  cal.repondre = async (methode, chemin, corps) => {
    try {
      if (chemin.endsWith("/charger")) return structuredClone(await coach.proposer(intervals, { mode: "fichier", brut: { aujourdhui: jour(0), analyse: "Bilan.", ajustements } }));
      if (chemin.endsWith("/apply")) return await coach.appliquer(intervals, corps.id, corps.indices);
    } catch (e) { return { panne: 400, message: e.message }; }
    return chemin.startsWith("/api/events") ? cal.seances : [];
  };
  return cal;
}
const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); };

const tests = [];
const test = (nom, fn) => tests.push([nom, fn]);
const pause = () => new Promise((r) => setImmediate(r));

test("durées : jamais « 1h60 » ni « 60 min »", () => {
  const p = ouvrir();
  assert.equal(p.lire("fmtDur(7190)"), "2h00");
  assert.equal(p.lire("fmtDur(3590)"), "1h00");
  assert.equal(p.lire("fmtDur(2700)"), "45 min");
  assert.equal(p.lire("fmtPace(359.8)"), "6'00/km");
});

test("date illisible : affichée telle quelle", () => {
  assert.equal(ouvrir().lire('fmtDay("pas-une-date")'), "pas-une-date");
  assert.equal(ouvrir().lire("fmtDay(null)"), "date manquante");
});

test("allure de la semaine : une sortie sur tapis sans distance ne compte pas", () => {
  const p = ouvrir();
  p.lire(`state.activities = [
    { type: "Run", start_date_local: "2026-03-03T08:00:00", distance: 10000, moving_time: 3600 },
    { type: "Run", start_date_local: "2026-03-04T08:00:00", distance: 0, moving_time: 1800 }]`);
  assert.equal(p.lire("weekStats(parseDay('2026-03-02')).pace"), 360);
  assert.equal(p.lire("weekStats(parseDay('2026-03-02')).time"), 5400);
});

test("volume : revenir au volume d'avant une semaine allégée n'est pas signalé comme une hausse", () => {
  const p = ouvrir();
  const hausses = (...kms) => { // une sortie par semaine, la dernière cette semaine
    p.lire(`state.activities = ${JSON.stringify(kms)}.map((km, i, t) => ({ type: "Run", start_date_local: iso(addDays(monday(new Date()), 7 * (i + 1 - t.length))) + "T08:00:00", distance: km * 1000, moving_time: km * 360 }))`);
    p.lire("renderProgress()");
    return (p.el("#chart-volume").innerHTML.match(/<rect[^>]*#d97706/g) || []).length;
  };
  assert.equal(hausses(30, 30, 30, 24, 30), 0, "retour au volume d'avant");
  assert.equal(hausses(30, 30, 30, 24, 34), 1, "au-dessus du volume d'avant");
  assert.equal(hausses(30, 30, 30, 10, 30), 1, "une semaine creuse n'est pas une semaine allégée");
  assert.equal(hausses(20, 20, 35, 22, 35), 2, "un pic isolé n'est pas un volume d'avant : le pic et le retour au pic sont signalés");
  assert.equal(hausses(30, 33, 36, 39), 0, "+10 % au plus");
  assert.equal(hausses(30, 34), 1, "+13 %");
});

test("douleur : des courbatures récentes ne masquent pas une blessure plus grave", () => {
  const p = ouvrir();
  p.lire("state.wellness = [{ id: iso(addDays(new Date(), -1)), injury: 4 }, { id: TODAY(), soreness: 3 }]");
  assert.equal(p.lire("recentPain().injury"), 4);
});

test("ressenti : un commentaire non modifié n'est pas renvoyé", async () => {
  const p = ouvrir();
  await pause();
  p.lire("state.feel.fatigue = 2");
  await p.lire("submitFeel({ preventDefault() {} })");
  assert.deepEqual(p.appels.find((a) => a.methode === "PUT").corps, { fatigue: 2 });
});

test("ressenti : une saisie en cours survit à l'actualisation", async () => {
  const p = ouvrir();
  await pause();
  p.lire("state.feel.fatigue = 3");
  p.el("#feel-comments").value = "brouillon";
  await p.lire("loadAll()");
  assert.equal(p.lire("state.feel.fatigue"), 3);
  assert.equal(p.el("#feel-comments").value, "brouillon");
});

test("séance modifiée mais ancienne non supprimée : c'est dit, et ça reste affiché", async () => {
  const p = ouvrir((m) => (m === "DELETE" ? { panne: 500 } : []));
  await pause();
  p.el("#wk-edit-id").value = "12";
  await p.lire("submitWorkout({ preventDefault() {} })");
  assert.match(p.el("#status").textContent, /l'ancienne n'a pas pu être supprimée/);
  assert.equal(p.el("#status").hidden, false);
});

test("coach : ancienne séance pas retirée, réessayer termine sans créer de séance en plus ; recharger bloque la ligne", async () => {
  for (const suite of ["réessayer", "recharger"]) {
    const cal = calendrier(
      [{ id: 1, category: "WORKOUT", type: "Run", name: "Footing", description: "- 40m footing", start_date_local: `${jour(3)}T00:00:00` }],
      [{ action: "modifier", event_id: 1, date: jour(3), type: "footing", nom: "Footing court", description: "- 25m footing", distance_km: 0, intensite: "facile", raison: "Alléger." }]
    );
    const p = ouvrir(cal.repondre);
    await pause();
    await p.lire('runCoach("fichier")');
    cal.pannes = 2; // le serveur essaie deux fois
    await p.lire("applyCoach()");
    assert.match(p.lire("coach.bilan.rates[0].echec"), /Applique de nouveau ce changement/);
    assert.equal(cal.seances.length, 2);
    if (suite === "recharger") await p.lire('runCoach("fichier")');
    await p.lire("applyCoach()");
    assert.equal(cal.creations, 1, suite);
    if (suite === "réessayer") assert.deepEqual(cal.seances.map((e) => e.name), ["Footing court"]);
    else assert.match(p.el("#coach-result").innerHTML, /déjà dans ton calendrier/);
  }
});

test("coach : une douleur enregistrée pendant l'analyse périme la proposition qui arrive", async () => {
  const p = ouvrir();
  await pause();
  p.lire("coach.occupe = true; perimerCoach()");
  assert.equal(p.lire("coach.perime"), true);
});

test("coach : réponse illisible après l'envoi, on ne dit pas que rien n'a changé", async () => {
  for (const [reponse, attendu] of [[null, /a pu être faite/], [{ panne: 400 }, /^Rien n'a été modifié/]]) {
    const p = ouvrir((m, chemin) => (chemin.endsWith("/apply") ? reponse : []));
    await pause();
    p.lire(`renderCoach = () => {}; coach.prop = { id: "x", aujourdhui: TODAY(), changes: [
      { index: 0, action: "ajouter", ok: true, choisi: true, nom: "Footing", date: TODAY() }] }`);
    await p.lire("applyCoach()");
    assert.match(p.lire("coach.bilan.message"), attendu);
  }
});

test("douleur écrite en commentaire : même alerte que pour le coach", () => {
  const p = ouvrir();
  p.lire('state.wellness = [{ id: TODAY(), comments: "genou <b>sensible</b>", douleur_commentaire: true }]; renderAlert()');
  assert.match(p.el("#alert-zone").innerHTML, /ton commentaire : « genou &lt;b&gt;sensible/);
  p.lire("state.wellness[0].douleur_commentaire = false; renderAlert()");
  assert.equal(p.el("#alert-zone").innerHTML, "");
});

test("historique : redemandé au lancement, deux mois de semaines entières", async () => {
  const p = ouvrir();
  await pause();
  const debut = p.lire("iso(addDays(monday(new Date()), -56))");
  for (const type of ["activities", "wellness"]) {
    const demandes = p.appels.filter((a) => a.chemin.startsWith(`/api/${type}?`));
    assert.deepEqual(demandes.map((a) => /oldest=([\d-]+)/.exec(a.chemin)[1]), [debut]);
  }
  p.lire("renderProgress()");
  assert.equal(p.el("#chart-volume").innerHTML.match(/<rect /g).length, 9);
});

test("objectif : celui de la fiche partout, sinon aucune allure visée", async () => {
  const p = ouvrir();
  await pause();
  const affiche = (o) => { p.lire(`fiche = { objectif: ${JSON.stringify(o)} }; $("#vma-dist").value = "1500"; renderObjectif()`); return [p.el("#goal").textContent, p.el("#vma-result").innerHTML]; };
  const [titre, vma] = affiche({ course: "Marathon de Test", distance: "marathon", date: "2030-04-07", temps: "3:45", allure_s: 319 });
  assert.match(titre, /^Marathon de Test · avr\.? 2030 · objectif 3h45 \(5'19\/km\)$/);
  assert.match(vma, /5'19\/km/);
  assert.doesNotMatch(affiche({ course: "Course X", distance: "autre", date: "", temps: "", allure_s: null })[1], /visée/, "pas d'allure inventée");
  assert.doesNotMatch(affiche(null)[1], /visée/, "pas d'objectif : pas d'allure inventée");
});

test("fiche : enregistrement refusé, on peut quand même fermer le plein écran", async () => {
  const f = { questions: [{ n: 1, section: "Objectif", texte: "Course ?", champs: [] }], reponses: { 1: { champs: [], texte: "a" } }, manquantes: [], manuel: {}, objectif: null };
  const p = ouvrir((methode, chemin) => (methode === "PUT" ? { panne: 400, message: "fiche abîmée" } : chemin === "/api/fiche" ? f : []));
  await pause();
  p.lire('renderParcours = () => {}; lireEtape = () => ({ champs: [], texte: "b" })');
  await p.lire("ouvrirParcours(1)");
  assert.equal(p.el("#parcours").hidden, false);
  p.lire("confirm = () => false");
  await p.lire("fermerParcours()");
  assert.equal(p.el("#parcours").hidden, false, "sans confirmation, on reste sur la question");
  p.lire("confirm = () => true");
  await p.lire("fermerParcours()");
  assert.equal(p.el("#parcours").hidden, true);
});

(async () => {
  let echecs = 0;
  for (const [nom, fn] of tests) {
    try { await fn(); console.log("ok   " + nom); } catch (e) { echecs++; console.error(`ÉCHEC ${nom}\n     ${e.message}`); }
  }
  console.log(`\n${tests.length - echecs}/${tests.length} tests passés`);
  process.exit(echecs ? 1 : 0);
})();
