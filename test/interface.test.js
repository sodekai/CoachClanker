// Tests de l'interface sans fenêtre : public/app.js est chargé avec une page factice.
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

// Une page neuve ; repondre(methode, chemin, corps) simule api.js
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
    cal.pannes = 2; // l'application essaie deux fois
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

test("fiche : une valeur trop basse est commentée sous le champ, et le commentaire disparaît une fois corrigée", async () => {
  const p = ouvrir();
  await pause();
  const champ = { label: "Plus longue sortie envisagée", type: "nombre", unite: "km", min: 10, max: 45 };
  p.lire(`fiche = { questions: [{ n: 4, champs: [${JSON.stringify(champ)}] }] }; parcours.i = 0; saisie = ""; lireEtape = () => ({ champs: [saisie], texte: "" })`);
  const affiche = (v) => { p.lire(`saisie = "${v}"; majIndices()`); return p.el('#pc-scene [data-indice="0"]').textContent; };
  assert.equal(affiche("3"), "Trop bas : mets au moins 10 km.");
  assert.equal(affiche("9,5"), "Trop bas : mets au moins 10 km.");
  assert.equal(affiche("10"), "", "le minimum est accepté");
  assert.equal(affiche("25"), "");
  assert.equal(affiche(""), "", "champ vide : rien à dire");
});

test("fiche : conseil selon la distance de la course, sur les vraies questions", async () => {
  const p = ouvrir();
  await pause();
  const questions = require("../fiche").lireQuestions(fs.readFileSync(path.join(__dirname, "..", "setup", "questionnaire.md"), "utf8"));
  p.lire(`fiche = { questions: ${JSON.stringify(questions)} }; parcours.i = fiche.questions.findIndex((q) => q.n === 4); saisie = []; lireEtape = () => ({ champs: saisie, texte: "" })`);
  const affiche = (distance, volume, sortie) => {
    p.lire(`parcours.brouillon = ${JSON.stringify(distance ? { 1: { champs: ["", distance, "", ""], texte: "" } } : {})}; saisie = ["${volume}", "${sortie}"]; majIndices()`);
    return [0, 1].map((i) => p.el(`#pc-scene [data-indice="${i}"]`).textContent);
  };
  const [volume, sortie] = affiche("marathon", "30", "10");
  assert.match(volume, /^C'est peu pour un marathon : vise plutôt 40 km par semaine\./);
  assert.match(sortie, /^C'est peu pour un marathon : vise plutôt 25 km, sans dépasser 3 h\./);
  assert.deepEqual(affiche("marathon", "40", "25"), ["", ""], "au repère : rien à dire");
  assert.match(affiche("semi-marathon", "30", "17")[1], /semi-marathon : vise plutôt 18 km\./);
  assert.match(affiche("10 km", "15", "12")[0], /10 km : vise plutôt 20 km par semaine\./);
  assert.match(affiche("marathon", "40", "3")[1], /^Trop bas/, "sous le minimum : le refus passe avant le conseil");
  assert.deepEqual(affiche("autre", "10", "10"), ["", ""]);
  assert.deepEqual(affiche("", "10", "10"), ["", ""], "course inconnue : pas de conseil inventé");
});

test("coach en direct : le brouillon se lit à chaque caractère, sans jamais planter", async () => {
  const p = ouvrir();
  await pause();
  const json = JSON.stringify({ analyse: "Bilan \"prudent\"\nà {suivre}", ajustements: [{ action: "ajouter", nom: "Footing {doux}", raison: "Dit \"facile\"." }, { action: "garder", nom: "Test" }] });
  const lire = (t) => p.lire(`lireBrouillon(${JSON.stringify(t)})`);
  for (let i = 0; i <= json.length; i++) lire(json.slice(0, i));
  assert.equal(lire(json.slice(0, 18)).analyse, "Bilan ");
  assert.equal(lire(json).analyse, 'Bilan "prudent"\nà {suivre}');
  assert.equal(lire(json.slice(0, -5)).ajustements.length, 1, "un ajustement incomplet attend");
  assert.deepEqual([...lire(json).ajustements].map((a) => a.nom), ["Footing {doux}", "Test"]);
});

test("coach en direct : les événements sont suivis, puis la fin est rendue ; coupure et erreur sont dites", async () => {
  const p = ouvrir();
  await pause();
  p.lire("globalThis.essai = async (morceaux) => { const vus = []; fetch = async () => ({ ok: true, body: { getReader: () => ({ read: async () => (morceaux.length ? { value: morceaux.shift() } : { done: true }) }) } }); TextDecoder = class { decode(x) { return x; } }; try { return { vus, fin: await apiDirect('/x', {}, (e) => vus.push(e.texte)) }; } catch (e) { return { vus, erreur: e.message }; } }");
  const essai = (m) => p.lire(`essai(${JSON.stringify(m)})`);
  const a = await essai(['{"type":"reflexion","tex', 'te":"Je lis"}\n{"type":"fin","data":{"id":"z"}}\n']);
  assert.equal(a.vus[0], "Je lis");
  assert.equal(a.fin.id, "z");
  assert.equal((await essai(['{"type":"erreur","error":"limite atteinte"}\n'])).erreur, "limite atteinte");
  assert.match((await essai([])).erreur, /ne répond plus/);
});

test("coach : le bouton d'envoi compte les séances cochées, et reste grisé quand il n'y a rien à envoyer", async () => {
  const p = ouvrir();
  await pause();
  p.lire(`bouton = {}; document.querySelectorAll = (s) => (s === ".coach-envoi" ? [bouton] : []);
    essai = (champs) => { Object.assign(coach, { occupe: false, perime: false, prop: null }, champs); majEnvoi(); return [bouton.disabled, bouton.textContent]; };
    deux = { changes: [{ ok: true, choisi: true }, { ok: true, choisi: true }, { ok: true, choisi: false }, { ok: false, choisi: true }, { ok: true, choisi: true, applique: true }] }`);
  assert.deepEqual([...p.lire("essai({})")], [true, "Envoyer les séances dans Intervals.icu"], "pas encore de proposition");
  assert.deepEqual([...p.lire("essai({ prop: deux })")], [false, "Envoyer les séances dans Intervals.icu (2)"]);
  assert.equal(p.lire("essai({ prop: deux, perime: true })")[0], true, "données changées depuis");
  assert.equal(p.lire("essai({ prop: deux, occupe: true })")[0], true, "analyse ou envoi en cours");
});

test("chat : la proposition est remplacée, une séance décochée le reste ; en cas d'échec, rien n'est perdu", async () => {
  const p = ouvrir();
  await pause();
  p.lire(`seance = (nom, date, choisi) => ({ index: 0, action: "ajouter", event_id: 0, date, nom, description: "- 30m", ok: true, choisi, blocages: [], km: 5, raison: "", type: "footing" });
    prop = (id, changes, echanges) => ({ id, aujourdhui: TODAY(), source: "claude", analyse: "Bilan.", etats: {}, semaines: [], changes, echanges });
    coach.prop = prop("a", [seance("Footing", "2030-01-01", false), seance("Longue", "2030-01-06", true)], []);
    ouvrirDirect = () => ({ suivre() {}, fermer() {} });
    apiDirect = async (chemin, corps) => { envoi = corps; if (panne) throw new Error("Limite atteinte."); return prop("b", [seance("Footing", "2030-01-01"), seance("Longue", "2030-01-02")], [{ de: "coureur", texte: "<b>avance</b>" }, { de: "coach", texte: "C'est fait." }]); };
    panne = true; coach.saisie = "avance";`);
  await p.lire("demanderModification()");
  assert.equal(p.lire("coach.prop.id"), "a");
  assert.equal(p.lire("coach.saisie"), "avance", "la demande reste écrite");
  assert.match(p.el("#coach-result").innerHTML, /Limite atteinte\. Ta proposition n(?:'|&#39;)a pas changé/);
  p.lire("panne = false");
  await p.lire("demanderModification()");
  assert.equal(p.lire("JSON.stringify(envoi.suite)"), '{"id":"a","message":"avance"}');
  assert.equal(p.lire("JSON.stringify(coach.prop.changes.map((c) => c.choisi))"), "[false,true]");
  assert.equal(p.lire("coach.saisie"), "");
  assert.match(p.el("#coach-result").innerHTML, /&lt;b&gt;avance[^]*C(?:'|&#39;)est fait/);
});

test("allures : proposées depuis la VMA de la fiche, puis affichées en min/km", async () => {
  const p = ouvrir();
  await pause();
  const zone = (vma, tp) => {
    p.lire(`fiche = { questions: [{ n: 7, champs: [{ label: "VMA", type: "nombre" }] }], reponses: ${JSON.stringify(vma ? { 7: { champs: [vma] } } : {})} }; state.settings = { threshold_pace: ${tp} }; renderAllures()`);
    return p.el("#coach-allures").innerHTML;
  };
  const z = zone("12,5", null); // seuil 10,625 km/h
  assert.match(z, /12,5 km\/h/);
  assert.match(z, /seuil 5'39\/km/);
  assert.match(z, /data-ms="2\.9514"/);
  assert.match(zone("", null), /Donne ta VMA/);
  assert.doesNotMatch(zone("12,5", 2.9514), /sans allure/);
  assert.equal(p.lire('derouleEnClair("- 40m 74-81% Pace\\n- 8m 100% Pace\\n- Trot 2m")'), "- 40m 74-81% Pace (7'38 à 6'58/km)\n- 8m 100% Pace (5'39/km)\n- Trot 2m");
  p.lire("state.settings = { threshold_pace: null }");
  assert.equal(p.lire('derouleEnClair("- 40m 74-81% Pace")'), "- 40m 74-81% Pace");
});

test("test VMA : l'allure seuil monte d'un cran, seulement si le progrès est net, jamais au-dessus du test", async () => {
  const p = ouvrir();
  await pause();
  const essai = (distance, tp) => {
    p.lire(`state.settings = { threshold_pace: ${tp} }; $("#vma-dist").value = "${distance}"; renderVma()`);
    const html = p.el("#vma-result").innerHTML;
    return { html, boutons: [...html.matchAll(/class="(\w+)" data-ms="([\d.]+)"/g)].map((m) => [m[1], m[2]]) };
  };
  const seuil = (vma) => ((vma * 0.85) / 3.6).toFixed(4);
  const regle = Number(seuil(12)); // réglage actuel : VMA de 12 km/h
  const cran = (regle * 1.02).toFixed(4);
  assert.deepEqual(essai(1250, null).boutons, [["primary", seuil(12.5)]], "première valeur : pas de limite");
  const net = essai(1250, regle);
  assert.deepEqual(net.boutons, [["primary", cran], ["ghost", seuil(12.5)]]);
  assert.match(net.html, /Vrai progrès : \+0,5 km\/h[^]*dans 4 semaines au moins/);
  assert.match(net.html, /Ce tableau montre les allures de ce test\. Tes séances suivent ton réglage actuel : seuil à 5'53\/km/);
  assert.deepEqual(essai(1240, regle).boutons, [["ghost", cran]], "progrès pas net : rien de conseillé");
  assert.match(essai(1240, regle).html, /Petit écart : \+0,4 km\/h[^]*nouveau test, garde tes allures/);
  assert.deepEqual(essai(1210, regle).boutons, [["ghost", seuil(12.1)]], "le cran s'arrête au résultat du test");
  assert.deepEqual(essai(1200, regle).boutons, [], "même résultat : rien à enregistrer");
  assert.match(essai(1180, regle).html, /Petit écart : −0,2 km\/h/);
  assert.deepEqual(essai(1130, regle).boutons, [["ghost", seuil(11.3)]], "une baisse n'est pas limitée");
  assert.match(essai(1130, regle).html, /Test plus bas : −0,7 km\/h[^]*refais-le/);
  p.lire('state.settings = null; $("#vma-dist").value = "1250"; renderVma()');
  assert.match(p.el("#vma-result").innerHTML, /n'a pas pu être lu/);
  assert.doesNotMatch(p.el("#vma-result").innerHTML, /data-ms/, "réglage inconnu : rien à enregistrer");
});

test("allure seuil enregistrée : le résultat est effacé, un second clic ne monte pas d'un autre cran", async () => {
  const p = ouvrir((m, chemin) => (chemin === "/api/sport-settings" ? { threshold_pace: 2.89 } : []));
  await pause();
  p.lire('confirmer = async () => true; state.settings = { threshold_pace: 2.8333 }; $("#vma-dist").value = "1250"');
  await p.lire('saveThreshold("2.8900")');
  assert.deepEqual(p.appels.filter((a) => a.methode === "PUT").map((a) => a.corps), [{ threshold_pace: 2.89 }]);
  assert.equal(p.el("#vma-dist").value, "");
  assert.doesNotMatch(p.el("#vma-result").innerHTML, /data-ms/);
  assert.match(p.el("#status").textContent, /^Allure seuil enregistrée\. Attends au moins 4 semaines/);
  p.lire('state.settings = { threshold_pace: 2.8900 }');
  await p.lire('saveThreshold("2.7000")');
  assert.equal(p.el("#status").textContent, "Allure seuil enregistrée.", "une baisse : pas d'attente");
});

test("fenêtre de confirmation : seul le bouton d'action confirme ; un refus n'envoie rien", async () => {
  const p = ouvrir();
  await pause();
  p.lire(`d = $("#confirm-dialog"); d.addEventListener = (t, f) => { if (t === "close") fermer = f; }; d.showModal = () => {};
    confirm = () => { throw new Error("pop-up du système"); };
    essai = (valeur) => { const r = confirmer({ titre: "Envoyer ?", ok: "Envoyer" }); if (valeur) d.returnValue = valeur; fermer(); return r; };`);
  assert.equal(await p.lire('essai("oui")'), true);
  assert.equal(await p.lire('essai("non")'), false);
  assert.equal(await p.lire('essai("")'), false, "Échap après un « oui » précédent");
  p.lire('state.events = [{ id: 1, name: "Footing", start_date_local: "2030-01-01T00:00:00" }]; suite = deleteEvent(1); d.returnValue = "non"; fermer()');
  await p.lire("suite");
  assert.equal(p.appels.filter((a) => a.methode === "DELETE").length, 0);
});

test("sortie : seuls les changements partent ; un échec garde la fenêtre ouverte et le texte", async () => {
  let panne = true;
  const sortie = { id: "i1", type: "Run", name: "Footing <b>", start_date_local: jour(0) + "T08:00:00", distance: 10000, moving_time: 3600, average_cadence: 80, icu_rpe: 4 };
  const p = ouvrir((m, chemin) => (m === "PUT" ? (panne ? { panne: 500, message: "réseau" } : {}) : chemin.startsWith("/api/activities") ? [sortie] : []));
  await pause();
  assert.match(p.el("#recent").innerHTML, /data-rate="i1"[^>]*>Footing &lt;b&gt;/);
  p.lire('d = $("#rate-dialog"); d.showModal = () => { d.open = true; }; d.close = () => { d.open = false; }; openRate("i1")');
  assert.match(p.el("#rate-infos").innerHTML, /160 pas\/min/);
  p.el("#rate-comment").value = "vent de face";
  await p.lire("saveRate()");
  assert.deepEqual(p.appels.find((a) => a.methode === "PUT").corps, { description: "vent de face" });
  assert.equal(p.lire("d.open"), true);
  assert.equal(p.el("#rate-comment").value, "vent de face");
  assert.match(p.el("#rate-erreur").textContent, /Enregistrement non confirmé : réseau/);
  p.lire("confirmer = async () => false");
  await p.lire("fermerSortie()");
  assert.equal(p.lire("d.open"), true, "texte non enregistré : on demande avant de fermer");
  panne = false;
  await p.lire("saveRate()");
  assert.equal(p.lire("d.open"), false);
});

test("douleur écrite dans une sortie : alerte, qui renvoie à la sortie", () => {
  const p = ouvrir();
  p.lire('state.activities = [{ type: "Run", start_date_local: TODAY() + "T08:00:00", description: "genou sensible", douleur_commentaire: true }]; renderAlert()');
  assert.match(p.el("#alert-zone").innerHTML, /genou sensible[\s\S]*en cliquant sur la sortie/);
  p.lire('state.activities[0].start_date_local = iso(addDays(new Date(), -3)) + "T08:00:00"; renderAlert()');
  assert.equal(p.el("#alert-zone").innerHTML, "");
});

test("discussion : la réponse rejoint sa sortie, le ressenti à l'écran part avec la question ; un échec garde la question", async () => {
  const p = ouvrir((m, chemin) => (chemin.startsWith("/api/activities") ? ["i1", "i2"].map((id) => ({ id, type: "Run", name: id, start_date_local: jour(0) + "T08:00:00", distance: 9000, moving_time: 3000 })) : []));
  await pause();
  p.lire(`$("#rate-dialog").showModal = () => {}; openRate("i1"); rating.rpe = 7; $("#rate-comment").value = "dur";
    apiDirect = (chemin, corps, suivre) => { envoi = { chemin, corps }; suivre({ type: "message", texte: "Pas <b>" }); return new Promise((ok, non) => { repondre = ok; echouer = non; }); };
    question = demanderCoachSeance("Alors ?")`);
  assert.equal(p.lire("JSON.stringify(envoi)"), '{"chemin":"/api/activity/i1/coach","corps":{"message":"Alors ?","echanges":[],"ressenti":{"description":"dur","icu_rpe":7}}}');
  assert.match(p.el("#seance-direct").innerHTML, /Pas &lt;b&gt;/);
  p.lire('openRate("i2"); repondre({ reponse: "Pas mal." })');
  await p.lire("question");
  assert.doesNotMatch(p.el("#seance-fil").innerHTML, /Pas mal/, "une autre sortie est à l'écran");
  p.lire('openRate("i1")');
  assert.match(p.el("#seance-fil").innerHTML, /Alors \?[^]*Pas mal\./);
  p.lire('question = demanderCoachSeance("Et après ?"); echouer(new Error("limite"))');
  await p.lire("question");
  assert.equal(p.el("#seance-message").value, "Et après ?");
  assert.match(p.el("#seance-direct").innerHTML, /Pas de réponse : limite/);
  assert.equal(p.lire('discussionDe("sortie:i1").echanges.length'), 2);
});

test("séance à venir : la fenêtre montre son déroulé, la question part vers elle, et rien n'est à enregistrer", async () => {
  const seances = [
    { id: 7, category: "WORKOUT", type: "Run", name: "Seuil <b>", description: "- 8m 100% Pace", start_date_local: jour(3) + "T00:00:00", moving_time: 3000 },
    { id: 8, category: "WORKOUT", type: "Run", name: "Déjà courue", start_date_local: jour(0) + "T00:00:00" },
    { id: 9, category: "WORKOUT", type: "Ride", name: "Vélo", start_date_local: jour(1) + "T00:00:00" },
  ];
  const sorties = [{ id: "7", type: "Run", name: "Footing", start_date_local: jour(0) + "T08:00:00", distance: 9000, moving_time: 3000, paired_event_id: 8 }];
  const p = ouvrir((m, chemin) => (chemin.startsWith("/api/activities") ? sorties : chemin.startsWith("/api/events") ? seances : chemin === "/api/sport-settings" ? { threshold_pace: 4 } : []));
  await pause();
  for (const zone of ["#upcoming", "#planned"]) {
    const html = p.el(zone).innerHTML;
    assert.match(html, /data-prevue="7"[^>]*>Seuil &lt;b&gt;/);
    assert.match(html, /data-rate="7"[^>]*>Déjà courue/, "une séance courue ouvre sa sortie");
    assert.doesNotMatch(html, /data-prevue="[89]"/);
  }
  p.lire(`d = $("#rate-dialog"); d.showModal = () => { d.open = true; }; d.close = () => { d.open = false; };
    apiDirect = (chemin, corps) => { envoi = { chemin, corps }; return new Promise((ok) => { repondre = ok; }); };
    openRate("7"); openPrevue("7")`);
  assert.match(p.el("#rate-deroule").innerHTML, /100% Pace \(4&#39;10\/km\)/);
  assert.match(p.el("#rate-infos").innerHTML, /50 min[^]*Dans 3 jours/);
  const visible = () => ["#rate-saisie", "#rate-ok", "#rate-deroule", "#prevue-modifier"].map((s) => !p.el(s).hidden);
  assert.deepEqual(visible(), [false, false, true, true]);
  p.lire('question = demanderCoachSeance("À quoi sert-elle ?")');
  assert.equal(p.lire("JSON.stringify(envoi)"), '{"chemin":"/api/events/7/coach","corps":{"message":"À quoi sert-elle ?","echanges":[]}}');
  p.lire('openRate("7"); repondre({ reponse: "À tenir longtemps." })'); // même numéro que la séance : deux discussions
  await p.lire("question");
  assert.doesNotMatch(p.el("#seance-fil").innerHTML, /tenir longtemps/);
  assert.deepEqual(visible(), [true, true, false, false], "la sortie retrouve ses champs");
  p.lire('openPrevue("7")');
  assert.match(p.el("#seance-fil").innerHTML, /tenir longtemps/);
  await p.lire("saveRate()");
  await p.lire("fermerSortie()");
  assert.equal(p.lire("d.open"), false);
  p.lire('openPrevue("7"); $("#wk-form").scrollIntoView = () => {}; modifierPrevue()');
  assert.equal(p.lire("d.open"), false);
  assert.equal(p.el("#wk-edit-id").value, 7);
  assert.ok(p.appels.every((a) => a.methode === "GET"), "rien n'est écrit");
});

(async () => {
test("séances ratées : les 7 derniers jours, sans celles qui ont été courues ; seul « Modifier » est proposé", async () => {
  const seance = (id, n, name, type = "Run") => ({ id, category: "WORKOUT", type, name, start_date_local: jour(n) + "T00:00:00", moving_time: 2400 });
  const sortie = (id, n, paired_event_id) => ({ id, type: "Run", name: "Course", start_date_local: jour(n) + "T08:00:00", distance: 8000, moving_time: 2900, paired_event_id });
  const affiche = async (seances, sorties) => {
    const p = ouvrir((m, chemin) => (chemin.startsWith("/api/activities") ? sorties : chemin.startsWith("/api/events") ? seances : []));
    await pause();
    return p.el("#missed").innerHTML;
  };
  const html = await affiche([
    seance(1, -8, "Trop ancienne"), seance(2, -7, "Limite"), seance(3, -5, "Courue"), seance(4, -4, "Non reliée"),
    seance(5, -3, "Doublée A"), seance(6, -3, "Doublée B"), seance(7, -2, "Vélo", "Ride"), seance(8, -1, "Seuil <b>"),
    seance(9, 0, "Aujourd'hui"), seance(10, 1, "Demain"),
  ], [sortie("a", -5, 3), sortie("b", -4, null), sortie("c", -3, 5), sortie("d", -2, null)]);
  const noms = [...html.matchAll(/class="title">([^\n]*)/g)].map((m) => m[1].trim());
  assert.deepEqual(noms, ["Seuil &lt;b&gt;", "Vélo", "Doublée B", "Limite"], "la plus récente d'abord");
  assert.equal(html.match(/>ratée</g).length, 4);
  assert.deepEqual([...html.matchAll(/<button[^>]*data-(\w+)="(\d+)"/g)].map((m) => m[1] + m[2]), ["edit8", "edit6", "edit2"], "ni suppression ni discussion ; le vélo serait recréé en course");
  assert.doesNotMatch(html, /sur la montre/);
  assert.match(await affiche([seance(3, -5, "Courue")], [sortie("a", -4, 3)]), /Aucune séance ratée/, "courue un autre jour, mais reliée");
});

test("séance ratée modifiée : proposée pour aujourd'hui, recréée au jour choisi, et l'ancienne est retirée", async () => {
  let seances = [{ id: 5, category: "WORKOUT", type: "Run", name: "Seuil", description: "- 8m 100% Pace", start_date_local: jour(-2) + "T00:00:00" }];
  const p = ouvrir((m, chemin, corps) => {
    if (m === "POST") { seances.push({ id: 6, category: "WORKOUT", type: "Run", name: corps.name, start_date_local: corps.date + "T00:00:00" }); return seances.at(-1); }
    if (m === "DELETE") seances = seances.filter((e) => e.id !== Number(chemin.split("/").pop()));
    return chemin.startsWith("/api/events") ? seances : [];
  });
  await pause();
  p.lire('$("#wk-form").scrollIntoView = () => {}; startEdit("5")');
  assert.equal(p.el("#wk-date").value, jour(0));
  p.el("#wk-date").value = jour(1);
  await p.lire("submitWorkout({ preventDefault() {} })");
  assert.deepEqual(p.appels.filter((a) => a.methode !== "GET").map((a) => [a.methode, a.chemin, a.corps]), [
    ["POST", "/api/events", { date: jour(1), name: "Seuil", description: "- 8m 100% Pace" }], ["DELETE", "/api/events/5", undefined]]);
  assert.match(p.el("#missed").innerHTML, /Aucune séance ratée/);
  assert.match(p.el("#planned").innerHTML, /data-edit="6"/);
});

  let echecs = 0;
  for (const [nom, fn] of tests) {
    try { await fn(); console.log("ok   " + nom); } catch (e) { echecs++; console.error(`ÉCHEC ${nom}\n     ${e.message}`); }
  }
  console.log(`\n${tests.length - echecs}/${tests.length} tests passés`);
  process.exit(echecs ? 1 : 0);
})();
