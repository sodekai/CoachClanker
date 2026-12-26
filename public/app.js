// Coach Marathon - interface
// Toutes les requêtes passent par le serveur local (/api/...), qui ajoute la clé API.

// Historique redemandé à Intervals.icu à chaque lancement, jamais enregistré sur le PC : les deux derniers mois,
// soit la semaine en cours et les 8 précédentes, entières pour que le volume de chaque semaine soit juste.
const SEMAINES_HISTORIQUE = 9;
const debutHistorique = () => iso(addDays(monday(new Date()), -7 * (SEMAINES_HISTORIQUE - 1)));

const state = {
  activities: [],
  events: [],
  wellness: [],
  settings: null,
  feel: {}, // ressenti en cours d'édition
  feelOriginal: {},
  feelComments: "", // commentaire tel que chargé
  jour: null, // jour du dernier chargement
};

// ---------- Utilitaires ----------

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function iso(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function parseDay(s) {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}
function monday(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7;
  return addDays(x, -wd);
}
const TODAY = () => iso(new Date());

function fmtDay(s, opts = { weekday: "long", day: "numeric", month: "short" }) {
  const d = parseDay(String(s || ""));
  return isNaN(d) ? String(s || "date manquante") : d.toLocaleDateString("fr-FR", opts);
}
function fmtDur(sec) {
  if (!sec) return "–";
  const total = Math.round(sec / 60); // arrondi d'abord : sinon 59 min 50 s donnerait « 60 min », et 1 h 59 min 50 s « 1h60 »
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h}h${String(m).padStart(2, "0")}` : `${m} min`;
}
function fmtPace(secPerKm) {
  if (!secPerKm || !isFinite(secPerKm)) return "–";
  let m = Math.floor(secPerKm / 60);
  let s = Math.round(secPerKm % 60);
  if (s === 60) { m += 1; s = 0; }
  return `${m}'${String(s).padStart(2, "0")}/km`;
}
const km = (m) => (m ? (m / 1000).toFixed(1).replace(".", ",") : "0");
const isRun = (a) => /run/i.test(a.type || "");
const estCourse = (e) => /run/i.test(e.type || "Run"); // séance prévue : même règle que coach.js

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Connexion coupée : impossible de savoir si la demande a eu le temps d'être traitée
    throw Object.assign(new Error("l'application ne répond plus. Vérifie que sa fenêtre noire est toujours ouverte, sinon relance-la."), { coupure: true });
  }
  let data = null;
  try { data = await res.json(); } catch { /* vide */ }
  if (!res.ok) throw Object.assign(new Error((data && (data.error || data.message)) || `Erreur ${res.status}`), { code: res.status });
  return data;
}

let statusTimer;
function status(msg, kind = "") {
  const el = $("#status");
  el.textContent = msg;
  el.className = "status " + kind;
  el.hidden = false;
  clearTimeout(statusTimer);
  if (kind !== "error") statusTimer = setTimeout(() => (el.hidden = true), 5000);
}

// ---------- Chargement des données ----------

// discret : après une action, pour que le résultat de l'action reste affiché. Renvoie false si le chargement échoue.
async function loadAll({ discret = false } = {}) {
  if (!discret) status("Chargement des données Intervals.icu…");
  const today = new Date();
  try {
    const [activities, events, wellness, settings] = await Promise.all([
      api("GET", `/api/activities?oldest=${debutHistorique()}&newest=${iso(today)}`),
      api("GET", `/api/events?oldest=${iso(addDays(today, -7))}&newest=${iso(addDays(today, 35))}`),
      api("GET", `/api/wellness?oldest=${debutHistorique()}&newest=${iso(today)}`),
      api("GET", "/api/sport-settings").catch(() => null),
    ]);
    state.activities = (activities || []).sort((a, b) => (a.start_date_local < b.start_date_local ? 1 : -1));
    state.events = (events || []).filter((e) => e.category === "WORKOUT").sort((a, b) => (a.start_date_local > b.start_date_local ? 1 : -1));
    state.wellness = (wellness || []).sort((a, b) => (a.id > b.id ? 1 : -1));
    state.settings = settings;
    state.jour = iso(today);
    renderAll();
    if (!discret) $("#status").hidden = true;
    return true;
  } catch (e) {
    status(discret
      ? `${$("#status").hidden ? "" : $("#status").textContent + " Mais "}l'affichage n'a pas pu être mis à jour (${e.message}) : clique sur « Actualiser ».`
      : "Impossible de charger les données : " + e.message, "error");
    return false;
  }
}

function renderAll() {
  renderAlert();
  renderDashboard();
  renderPlanned();
  renderRateList();
  renderProgress();
  renderSettings();
  majDateRessenti();
  if (!feelModifie()) loadFeelForm($("#feel-date").value); // une saisie en cours n'est jamais effacée
}

// ---------- Objectif ----------
// Celui de la fiche coureur, comme pour le coach ; sinon le texte écrit dans la page, qui invite à le remplir.

const objectif = () => (fiche && fiche.objectif) || null;
const allureVisee = () => (objectif() ? objectif().allure_s : null); // null : course ou temps visé pas encore donnés
const SANS_OBJECTIF = $("#goal").textContent;

function renderObjectif() {
  const o = objectif();
  $("#goal").textContent = !o ? SANS_OBJECTIF : [
    o.course,
    o.date && fmtDay(o.date, { month: "short", year: "numeric" }),
    o.temps && `objectif ${o.temps.replace(":", "h")}${o.allure_s ? ` (${fmtPace(o.allure_s)})` : ""}`,
  ].filter(Boolean).join(" · ");
  renderProgress();
  renderVma();
}

// ---------- Règle de sécurité : douleur ----------

const INJURY_LABELS = ["Aucune", "Tiraillement", "Mal", "Blessé"];

function recentPain() {
  const since = iso(addDays(new Date(), -2));
  // Le signalement le plus grave des 3 jours (à égalité, le plus récent) : des courbatures ne masquent pas une blessure.
  // douleur_commentaire vient du serveur, qui lit le commentaire avec la règle du coach.
  const gravite = (w) => ((w.injury || 0) >= 2 ? w.injury : (w.soreness || 0) >= 3 ? 1 : 0);
  return state.wellness
    .filter((w) => w.id >= since && (gravite(w) || w.douleur_commentaire))
    .sort((a, b) => gravite(a) - gravite(b))
    .pop();
}

function renderAlert() {
  const w = recentPain();
  const zone = $("#alert-zone");
  if (!w) { zone.innerHTML = ""; return; }
  const severe = (w.injury || 0) >= 3;
  const commentaire = (w.injury || 0) < 2 && (w.soreness || 0) < 3;
  const what = (w.injury || 0) >= 2 ? `blessure : ${INJURY_LABELS[w.injury - 1].toLowerCase()}`
    : commentaire ? `d'après ton commentaire : « ${String(w.comments).slice(0, 80)} »` : "douleurs musculaires fortes";
  zone.innerHTML = `<div class="alert">
    <b>⚠️ Douleur signalée le ${esc(fmtDay(w.id, { day: "numeric", month: "long" }))} (${esc(what)})</b>
    ${severe
      ? "Repos recommandé. Consulte un médecin ou un kiné avant de reprendre la course."
      : "Pas de séance intense. Repos ou footing très léger uniquement s'il est totalement indolore. Si la douleur persiste ou s'aggrave, consulte un médecin ou un kiné."}
    Les séances prévues ces prochains jours sont à alléger ou à remplacer par du repos.
    ${commentaire ? "Si ton commentaire ne parlait pas d'une douleur, reformule-le dans l'onglet Ressenti." : ""}
  </div>`;
}

// ---------- Tableau de bord ----------

function weekStats(mondayDate) {
  const start = iso(mondayDate);
  const end = iso(addDays(mondayDate, 6));
  const runs = state.activities.filter((a) => isRun(a) && a.start_date_local.slice(0, 10) >= start && a.start_date_local.slice(0, 10) <= end);
  const dist = runs.reduce((s, a) => s + (a.distance || 0), 0);
  const time = runs.reduce((s, a) => s + (a.moving_time || 0), 0);
  const load = runs.reduce((s, a) => s + (a.icu_training_load || 0), 0);
  // Allure : sans les sorties sans distance (tapis), dont le temps fausserait la moyenne
  const pace = dist ? runs.reduce((s, a) => s + (a.distance ? a.moving_time || 0 : 0), 0) / (dist / 1000) : null;
  return { runs, dist, time, load, pace, start, end };
}

function latestFitness() {
  const today = TODAY();
  return [...state.wellness].reverse().find((w) => w.id <= today && w.ctl != null);
}

function renderDashboard() {
  const mon = monday(new Date());
  const cur = weekStats(mon);
  const prev = weekStats(addDays(mon, -7));
  const plannedThisWeek = state.events.filter((e) => {
    const d = e.start_date_local.slice(0, 10);
    return estCourse(e) && d >= cur.start && d <= cur.end;
  });
  const delta = prev.dist ? Math.round(((cur.dist - prev.dist) / prev.dist) * 100) : null;
  $("#week-card").innerHTML = `
    <h2>Cette semaine</h2>
    <div class="kpis">
      <div class="kpi"><div class="v">${km(cur.dist)} km</div><div class="l">courus</div></div>
      <div class="kpi"><div class="v">${cur.runs.length}</div><div class="l">sortie(s) / ${plannedThisWeek.length} prévue(s)</div></div>
      <div class="kpi"><div class="v">${fmtDur(cur.time)}</div><div class="l">de course</div></div>
    </div>
    <p class="sub">Semaine dernière : ${km(prev.dist)} km${delta !== null ? ` · évolution ${delta > 0 ? "+" : ""}${delta} %` : ""}</p>`;

  const f = latestFitness();
  if (f) {
    const form = Math.round(f.ctl) - Math.round(f.atl); // même calcul que coach.js : sous -20, seulement du facile
    const formTxt = form < -20 ? "fatigue élevée : prudence" : form < -10 ? "en charge" : form <= 5 ? "équilibré" : "frais";
    $("#form-card").innerHTML = `
      <h2>Forme</h2>
      <div class="kpis">
        <div class="kpi"><div class="v" style="color:var(--ctl)">${Math.round(f.ctl)}</div><div class="l">condition</div></div>
        <div class="kpi"><div class="v" style="color:var(--atl)">${Math.round(f.atl)}</div><div class="l">fatigue</div></div>
        <div class="kpi"><div class="v">${form > 0 ? "+" : ""}${form}</div><div class="l">forme</div></div>
      </div>
      <p class="sub">${formTxt}${f.restingHR ? ` · FC repos ${f.restingHR}` : ""}</p>`;
  } else {
    $("#form-card").innerHTML = `<h2>Forme</h2><p class="empty">Pas encore assez de données.</p>`;
  }

  const todayW = state.wellness.find((w) => w.id === TODAY());
  const filled = todayW && (todayW.comments || SCALES.some((s) => todayW[s.key]));
  const todayEv = state.events.filter((e) => e.start_date_local.slice(0, 10) === TODAY());
  $("#today-card").innerHTML = `
    <h2>Aujourd'hui</h2>
    ${todayEv.length ? todayEv.map((e) => `<div class="title">${esc(e.name)}</div>`).join("") : `<p class="sub">Pas de séance prévue.</p>`}
    <p class="sub">${filled ? "✅ Ressenti du jour enregistré" : "Ressenti du jour non renseigné"}</p>
    <button class="ghost small" data-goto="feel">${filled ? "Modifier mon ressenti" : "Saisir mon ressenti"}</button>`;

  // Prochaines séances
  const today = TODAY();
  const limit = iso(addDays(new Date(), 14));
  const up = state.events.filter((e) => {
    const d = e.start_date_local.slice(0, 10);
    return d >= today && d <= limit;
  });
  $("#upcoming").innerHTML = up.length
    ? `<div class="list">${up.map((e) => eventItem(e)).join("")}</div>`
    : `<p class="empty">Aucune séance prévue dans les 14 prochains jours.</p>`;

  const recent = state.activities.filter(isRun).slice(0, 8);
  $("#recent").innerHTML = recent.length
    ? `<div class="list">${recent.map((a) => activityItem(a)).join("")}</div>`
    : `<p class="empty">Aucune sortie récente.</p>`;
}

function eventDuration(e) {
  return e.moving_time || (e.workout_doc && e.workout_doc.duration) || 0;
}

function eventItem(e, withButtons = false) {
  const d = e.start_date_local.slice(0, 10);
  const done = state.activities.some((a) => a.paired_event_id === e.id);
  const inWatchWindow = d >= TODAY() && d <= iso(addDays(new Date(), 6));
  const dur = eventDuration(e);
  const dist = e.distance || (e.workout_doc && e.workout_doc.distance);
  return `<div class="item ${d === TODAY() ? "today" : ""} ${done ? "done" : ""}">
    <div>
      <div class="when">${esc(fmtDay(d))}</div>
      <div class="title">${esc(e.name)}
        ${done ? '<span class="badge ok">réalisée</span>' : inWatchWindow ? '<span class="badge watch">sur la montre</span>' : ""}
      </div>
      <div class="meta">${dur ? fmtDur(dur) : ""}${dist ? ` · ${km(dist)} km` : ""}${e.icu_training_load ? ` · charge ${Math.round(e.icu_training_load)}` : ""}</div>
    </div>
    ${withButtons && !done ? `<div class="btns">
      ${estCourse(e) ? `<button class="ghost small" data-edit="${e.id}">Modifier</button>` : "" /* recréée en course à pied sinon */}
      <button class="ghost small danger" data-del="${e.id}">Supprimer</button>
    </div>` : ""}
  </div>`;
}

const FEEL_LABELS = ["Très bien", "Bien", "Normal", "Pas terrible", "Mauvais"];

function activityItem(a, withRate = false) {
  const pace = a.distance ? a.moving_time / (a.distance / 1000) : null;
  const rated = a.icu_rpe ? `RPE ${a.icu_rpe}${a.feel ? ` · ${FEEL_LABELS[a.feel - 1] || ""}` : ""}` : "";
  return `<div class="item">
    <div>
      <div class="when">${esc(fmtDay(a.start_date_local))}</div>
      <div class="title">${esc(a.name || "Course")}</div>
      <div class="meta">${km(a.distance)} km · ${fmtDur(a.moving_time)} · ${fmtPace(pace)}${a.average_heartrate ? ` · ${Math.round(a.average_heartrate)} bpm` : ""}${a.icu_training_load ? ` · charge ${Math.round(a.icu_training_load)}` : ""}</div>
      ${rated ? `<div class="meta">${esc(rated)}</div>` : ""}
    </div>
    ${withRate ? `<div class="btns"><button class="ghost small" data-rate="${esc(a.id)}">${a.icu_rpe ? "Modifier" : "Noter"}</button></div>` : ""}
  </div>`;
}

// ---------- Séances ----------

function renderPlanned() {
  const today = TODAY();
  const list = state.events.filter((e) => e.start_date_local.slice(0, 10) >= today);
  $("#planned").innerHTML = list.length
    ? `<div class="list">${list.map((e) => eventItem(e, true)).join("")}</div>`
    : `<p class="empty">Aucune séance prévue.</p>`;
}

// Modèles de séances : la bibliothèque partagée avec le coach IA (seances.js).
const SEANCES = window.SEANCES || [];
const SEANCE_PAR_TYPE = Object.fromEntries(SEANCES.map((s) => [s.id, s]));
const FAMILLES = { endurance: "Endurance", specifique: "Allure marathon et progressif", seuil: "Seuil", vma: "VMA, fartlek et côtes", test: "Tests" };

function renderTemplateOptions() {
  const groupes = Object.entries(FAMILLES).map(([famille, titre]) => {
    const liste = SEANCES.filter((s) => s.famille === famille);
    return liste.length
      ? `<optgroup label="${esc(titre)}">${liste.map((s) => `<option value="${esc(s.id)}">${esc(s.nom)}</option>`).join("")}</optgroup>`
      : "";
  });
  $("#wk-tpl").innerHTML = `<option value="">Choisir un type de séance…</option>${groupes.join("")}`;
}

// Sans allure seuil réglée, le modèle sans cible d'allure : sinon la montre afficherait « pas de cible ».
function applyTemplate(id) {
  const s = SEANCE_PAR_TYPE[id];
  $("#wk-tpl-info").hidden = !s;
  if (!s) return;
  $("#wk-name").value = s.modele.nom;
  $("#wk-desc").value = thresholdPace() ? s.modele.pace : s.modele.texte;
  $("#wk-tpl-info").innerHTML = `<b>À quoi ça sert :</b> ${esc(s.but)}<br><b>Quand :</b> ${esc(s.quand)}<br><b>Allure :</b> ${esc(s.allure)}`
    + (thresholdPace() ? "" : `<br><span class="muted">Version sans cible d'allure : règle ton allure seuil (onglet Réglages) pour avoir les cibles sur la montre.</span>`);
  checkPaceWarning();
}

function thresholdPace() {
  return state.settings && state.settings.threshold_pace ? Number(state.settings.threshold_pace) : null;
}

function checkPaceWarning() {
  const usesPace = /%\s*pace/i.test($("#wk-desc").value) || /\/km\s*pace/i.test($("#wk-desc").value);
  $("#wk-pace-warning").hidden = !(usesPace && !thresholdPace());
}

function resetWorkoutForm() {
  $("#wk-form").reset();
  $("#wk-edit-id").value = "";
  $("#wk-date").value = TODAY();
  $("#wk-form-title").textContent = "Nouvelle séance";
  $("#wk-submit").textContent = "Créer et envoyer";
  $("#wk-cancel").hidden = true;
  $("#wk-tpl-info").hidden = true;
  checkPaceWarning();
}

async function submitWorkout(ev) {
  ev.preventDefault();
  const body = { date: $("#wk-date").value, name: $("#wk-name").value, description: $("#wk-desc").value };
  const editId = $("#wk-edit-id").value;
  if (recentPain() && body.date <= iso(addDays(new Date(), 3)) && !confirm(
    "Tu as signalé une douleur récemment. La règle de l'application : repos ou consultation, pas de séance dure.\n\nCréer quand même cette séance ?"
  )) return;
  const btn = $("#wk-submit");
  btn.disabled = true;
  let ancienne = ""; // pourquoi l'ancienne version n'a pas pu être supprimée
  try {
    // Modification = on crée la nouvelle version, puis on supprime l'ancienne,
    // pour que la montre reçoive bien la nouvelle séance.
    const created = await api("POST", "/api/events", body);
    if (editId) {
      try { await api("DELETE", `/api/events/${editId}`); } catch (e) { if (e.code !== 404) ancienne = e.message; }
    }
    const dur = eventDuration(created || {});
    if (ancienne) status(`La nouvelle version de « ${body.name} » est créée, mais l'ancienne n'a pas pu être supprimée (${ancienne}). Les deux sont peut-être dans ton calendrier : supprime l'ancienne dans la liste.`, "error");
    else status(`Séance « ${body.name} » ${editId ? "modifiée" : "créée"}${dur ? ` (${fmtDur(dur)})` : ""}.`, "ok");
    resetWorkoutForm();
    perimerCoach();
    await loadAll({ discret: true });
  } catch (e) {
    status("Échec : " + e.message + (e.coupure ? " La séance a pu être créée quand même : regarde la liste avant de recommencer." : ""), "error");
  } finally {
    btn.disabled = false;
  }
}

function startEdit(id) {
  const e = state.events.find((x) => String(x.id) === String(id));
  if (!e) return;
  $("#wk-edit-id").value = e.id;
  $("#wk-date").value = e.start_date_local.slice(0, 10);
  $("#wk-name").value = e.name || "";
  $("#wk-desc").value = e.description || "";
  $("#wk-form-title").textContent = "Modifier la séance";
  $("#wk-submit").textContent = "Enregistrer et renvoyer";
  $("#wk-cancel").hidden = false;
  checkPaceWarning();
  $("#wk-form").scrollIntoView({ behavior: "smooth" });
}

async function deleteEvent(id) {
  const e = state.events.find((x) => String(x.id) === String(id));
  if (!e || !confirm(`Supprimer la séance « ${e.name} » du ${fmtDay(e.start_date_local)} ?\nElle sera aussi retirée de ton calendrier Intervals.`)) return;
  try {
    await api("DELETE", `/api/events/${id}`);
    status("Séance supprimée.", "ok");
    if ($("#wk-edit-id").value === String(id)) resetWorkoutForm();
    perimerCoach();
    await loadAll({ discret: true });
  } catch (err) {
    status("Échec de la suppression : " + err.message, "error");
  }
}

// ---------- Ressenti ----------

const SCALES = [
  { key: "fatigue", name: "Fatigue", labels: ["Faible", "Moyenne", "Haute", "Extrême"] },
  { key: "sleepQuality", name: "Qualité du sommeil", labels: ["Génial", "Bien", "Moyen", "Mal"] },
  { key: "soreness", name: "Courbatures", labels: ["Faibles", "Moyennes", "Fortes", "Extrêmes"] },
  { key: "stress", name: "Stress", labels: ["Faible", "Moyen", "Haut", "Extrême"] },
  { key: "mood", name: "Humeur", labels: ["Génial", "Bien", "OK", "Grincheux"] },
  { key: "motivation", name: "Motivation", labels: ["Extrême", "Haute", "Moyenne", "Faible"] },
  { key: "injury", name: "Blessure / douleur", labels: INJURY_LABELS },
];

function renderScales() {
  $("#feel-scales").innerHTML = SCALES.map(
    (s) => `<div class="scale"><div class="name">${s.name}</div><div class="seg" role="group" aria-label="${s.name}">${s.labels
      .map((l, i) => `<button type="button" class="lvl${i + 1} ${state.feel[s.key] === i + 1 ? "on" : ""}" aria-pressed="${state.feel[s.key] === i + 1}" data-scale="${s.key}" data-val="${i + 1}">${l}</button>`)
      .join("")}</div></div>`
  ).join("");
}

// Redessiner des boutons fait perdre la position au clavier : on la remet sur le bouton choisi
function garderFocus(selecteur, dessiner) {
  dessiner();
  $(selecteur)?.focus({ preventScroll: true });
}

function feelModifie() {
  return $("#feel-comments").value !== state.feelComments || SCALES.some((s) => state.feel[s.key] !== state.feelOriginal[s.key]);
}

// Application restée ouverte la nuit : le jour proposé suit la date du jour, sauf si une saisie est en cours
function majDateRessenti() {
  const el = $("#feel-date");
  const jour = TODAY();
  if (el.max === jour) return;
  if ((!el.max || el.value === el.max) && !feelModifie()) el.value = jour;
  el.max = jour;
  el.min = debutHistorique(); // plus loin, les valeurs déjà enregistrées ne sont pas chargées
}

function loadFeelForm(date) {
  const w = state.wellness.find((x) => x.id === date) || {};
  state.feel = {};
  for (const s of SCALES) if (w[s.key]) state.feel[s.key] = w[s.key];
  state.feelOriginal = { ...state.feel };
  $("#feel-comments").value = w.comments || "";
  state.feelComments = $("#feel-comments").value;
  renderScales();
}

async function submitFeel(ev) {
  ev.preventDefault();
  const date = $("#feel-date").value;
  const body = {};
  for (const s of SCALES) {
    if (state.feel[s.key]) body[s.key] = state.feel[s.key];
    else if (state.feelOriginal[s.key]) body[s.key] = -1; // effacer
  }
  const feel = { ...state.feel };
  const comments = $("#feel-comments").value;
  if (comments !== state.feelComments) body.comments = comments; // sinon un commentaire pas encore chargé serait effacé
  if (!Object.keys(body).length) return status("Rien à enregistrer : choisis au moins une réponse.", "error");
  try {
    await api("PUT", `/api/wellness/${date}`, body);
    state.feelOriginal = feel;
    state.feelComments = comments;
    perimerCoach();
    const pain = (feel.injury || 0) >= 2 || (feel.soreness || 0) >= 3;
    status(pain
      ? "Ressenti enregistré. Douleur signalée : repos recommandé, et consultation si elle persiste. Pas de séance intense."
      : "Ressenti enregistré dans Intervals.icu.", pain ? "error" : "ok");
    await loadAll({ discret: true });
  } catch (e) {
    status("Échec de l'enregistrement : " + e.message, "error");
  }
}

function renderRateList() {
  const list = state.activities.filter(isRun).slice(0, 6);
  $("#rate-list").innerHTML = list.length
    ? `<div class="list">${list.map((a) => activityItem(a, true)).join("")}</div>`
    : `<p class="empty">Aucune sortie à noter.</p>`;
}

let rating = null;
function openRate(id) {
  const a = state.activities.find((x) => String(x.id) === String(id));
  if (!a) return;
  rating = { id: a.id, rpe: a.icu_rpe || null, feel: a.feel || null };
  $("#rate-title").textContent = `${a.name || "Course"} · ${fmtDay(a.start_date_local)}`;
  drawRate();
  $("#rate-dialog").showModal();
}
function drawRate() {
  $("#rpe-seg").innerHTML = Array.from({ length: 10 }, (_, i) =>
    `<button type="button" class="${rating.rpe === i + 1 ? "on" : ""}" aria-pressed="${rating.rpe === i + 1}" data-rpe="${i + 1}">${i + 1}</button>`).join("");
  $("#feel-seg").innerHTML = FEEL_LABELS.map((l, i) =>
    `<button type="button" class="${rating.feel === i + 1 ? "on" : ""}" aria-pressed="${rating.feel === i + 1}" data-feelv="${i + 1}">${l}</button>`).join("");
}
async function saveRate() {
  const body = {};
  if (rating.rpe) body.icu_rpe = rating.rpe;
  if (rating.feel) body.feel = rating.feel;
  if (!Object.keys(body).length) return status("Rien à enregistrer : choisis un effort ou une sensation.", "error");
  try {
    await api("PUT", `/api/activity/${rating.id}`, body);
    status("Sortie notée.", "ok");
    perimerCoach();
    await loadAll({ discret: true });
  } catch (e) {
    status("Échec : " + e.message, "error");
  }
}

// ---------- Progression (graphiques SVG) ----------

function renderProgress() {
  const mon = monday(new Date());
  const weeks = [];
  for (let i = SEMAINES_HISTORIQUE - 1; i >= 0; i--) weeks.push(weekStats(addDays(mon, -7 * i)));

  // Volume hebdo
  const W = 720, H = 220, P = 28;
  const maxKm = Math.max(10, ...weeks.map((w) => w.dist / 1000));
  const bw = (W - P * 2) / weeks.length;
  let bars = "";
  weeks.forEach((w, i) => {
    const v = w.dist / 1000;
    const h = (v / maxKm) * (H - P * 2);
    // Revenir au volume d'avant une semaine allégée n'est pas une hausse (km arrondis, comme affichés). Comme pour le coach, ce
    // n'est vrai ni après une semaine creuse (moins de 70 % de la moyenne des 4 dernières), ni pour revenir à un pic isolé.
    const quatre = weeks.slice(Math.max(0, i - 4), i).map((s) => s.dist / 1000);
    const [prev = 0, avant = 0, ...plusAnciennes] = [...quatre].reverse();
    const creuse = prev < (0.7 * quatre.reduce((a, b) => a + b, 0)) / quatre.length;
    const niveau = creuse ? 0 : plusAnciennes.length ? Math.min(avant, 1.1 * Math.max(...plusAnciennes)) : avant;
    const jump = prev > 0 && v > prev * 1.1 && Math.round(v) > Math.round(niveau);
    const x = P + i * bw + 4;
    bars += `<rect x="${x}" y="${H - P - h}" width="${bw - 8}" height="${h}" rx="3" fill="${jump ? "#d97706" : "#c2410c"}" opacity="${i === weeks.length - 1 ? 0.55 : 1}"><title>${km(w.dist)} km</title></rect>`;
    if (v > 0) bars += `<text x="${x + (bw - 8) / 2}" y="${H - P - h - 4}" text-anchor="middle">${Math.round(v)}</text>`;
    if (i % 2 === 0) bars += `<text x="${x + (bw - 8) / 2}" y="${H - 8}" text-anchor="middle">${parseDay(w.start).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</text>`;
  });
  $("#chart-volume").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Volume hebdomadaire">${bars}
    <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="#e5e2dc"/></svg>
    <p class="legend"><span class="dot" style="background:#d97706"></span> hausse de plus de 10 % par rapport à la semaine précédente (sauf retour au volume d'avant une semaine allégée) · semaine en cours en clair</p>`;

  // Condition / fatigue
  const pts = state.wellness.filter((w) => w.ctl != null && w.id <= TODAY());
  if (pts.length > 1) {
    const maxY = Math.max(10, ...pts.map((p) => Math.max(p.ctl, p.atl || 0)));
    const xs = (i) => P + (i / (pts.length - 1)) * (W - P * 2);
    const ys = (v) => H - P - (v / maxY) * (H - P * 2);
    const line = (k, c) => `<polyline fill="none" stroke="${c}" stroke-width="2.5" points="${pts.map((p, i) => `${xs(i).toFixed(1)},${ys(p[k] || 0).toFixed(1)}`).join(" ")}"/>`;
    $("#chart-fitness").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Condition et fatigue sur les deux derniers mois">
      <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="#e5e2dc"/>
      ${line("atl", "#db2777")}${line("ctl", "#2563eb")}
      <text x="${P}" y="${H - 8}">${esc(fmtDay(pts[0].id, { day: "numeric", month: "short" }))}</text>
      <text x="${W - P}" y="${H - 8}" text-anchor="end">aujourd'hui</text>
      <text x="${P}" y="${P - 8}">${Math.round(maxY)}</text></svg>`;
  } else {
    $("#chart-fitness").innerHTML = `<p class="empty">Pas encore assez de données.</p>`;
  }

  // Allure moyenne hebdo
  const pw = weeks.map((w) => w.pace);
  const valid = pw.filter(Boolean);
  const visee = allureVisee();
  $("#pace-legend").textContent = visee ? `Ligne pointillée : allure visée le jour de la course (${fmtPace(visee)}).` : "";
  if (valid.length > 1) {
    const lo = Math.min(...valid, visee || Infinity) - 15;
    const hi = Math.max(...valid, visee || 0) + 15;
    const xs = (i) => P + 20 + (i / (pw.length - 1)) * (W - P * 2 - 20);
    const ys = (v) => P + ((v - lo) / (hi - lo)) * (H - P * 2); // plus rapide = plus haut
    const dots = pw.map((v, i) => (v ? `<circle cx="${xs(i)}" cy="${ys(v)}" r="4" fill="#c2410c"><title>${fmtPace(v)}</title></circle>` : "")).join("");
    const path = pw.map((v, i) => (v ? `${xs(i).toFixed(1)},${ys(v).toFixed(1)}` : null)).filter(Boolean).join(" ");
    $("#chart-pace").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Allure moyenne par semaine">
      ${visee ? `<line x1="${P}" x2="${W - P}" y1="${ys(visee)}" y2="${ys(visee)}" stroke="#15803d" stroke-dasharray="6 5"/>
      <text x="${W - P}" y="${ys(visee) - 5}" text-anchor="end" style="fill:#15803d">${fmtPace(visee).replace("/km", "")}</text>` : ""}
      <polyline fill="none" stroke="#c2410c" stroke-width="2" points="${path}"/>${dots}
      <text x="${P}" y="${P}">${fmtPace(lo)}</text><text x="${P}" y="${H - P}">${fmtPace(hi)}</text></svg>`;
  } else {
    $("#chart-pace").innerHTML = `<p class="empty">Pas encore assez de données.</p>`;
  }
}

// ---------- Réglages ----------

function renderSettings() {
  const s = state.settings;
  if (!s) {
    $("#current-settings").innerHTML = `<p class="empty">Réglages course à pied introuvables.</p>`;
    return;
  }
  const tp = thresholdPace();
  $("#current-settings").innerHTML = `<table class="paces">
    <tr><td>Allure seuil</td><td>${tp ? fmtPace(1000 / tp) : "<span class='danger'>non renseignée</span>"}</td></tr>
    <tr><td>FC max</td><td>${s.max_hr || "–"}</td></tr>
    <tr><td>FC seuil</td><td>${s.lthr || "–"}</td></tr>
  </table>
  ${tp ? "" : `<div class="warn">Sans allure seuil, les cibles d'allure n'arrivent pas sur ta montre. Fais le test VMA puis enregistre le résultat ci-contre.</div>`}
  ${s.max_hr === 200 ? `<p class="muted">La FC max de 200 est peut-être une valeur par défaut : si elle est fausse, toutes tes zones de FC le sont aussi.</p>` : ""}`;
  renderVma();
}

function renderVma() {
  const d = Number($("#vma-dist").value);
  if (!d || d < 600 || d > 2600) { // mêmes bornes que le champ
    $("#vma-result").innerHTML = `<p class="muted">${d ? "La distance doit être entre 600 et 2600 mètres." : "Saisis ta distance pour calculer ta VMA et tes allures."}</p>`;
    return;
  }
  const vma = d / 100; // km/h
  const pace = (pct) => 3600 / (vma * pct);
  const thresholdMs = (vma * 0.85) / 3.6;
  const visee = allureVisee();
  const viseePct = visee ? Math.round((3600 / visee / vma) * 100) : 0;
  const marathon = objectif() && objectif().distance === "marathon"; // 80 % de VMA : un repère pour le marathon seulement
  $("#vma-result").innerHTML = `
    <p><span class="big">${vma.toFixed(1).replace(".", ",")} km/h</span> <span class="sub">de VMA</span></p>
    <table class="paces">
      <tr><td>Footing / endurance (60-70 % VMA)</td><td>${fmtPace(pace(0.7))} à ${fmtPace(pace(0.6))}</td></tr>
      ${visee ? `<tr><td>Allure visée le jour de la course (${fmtPace(visee)})</td><td>${viseePct} % VMA</td></tr>` : ""}
      <tr><td>Seuil (≈ 85 % VMA)</td><td>${fmtPace(pace(0.85))}</td></tr>
      <tr><td>VMA (100 %)</td><td>${fmtPace(pace(1))}</td></tr>
      <tr><td>400 m à VMA</td><td>${Math.round(400 / (vma / 3.6))} s</td></tr>
    </table>
    ${visee && marathon ? `<p class="muted">${viseePct > 80
      ? "Ton allure marathon visée est encore exigeante par rapport à ta VMA actuelle : la préparation va servir à la rapprocher."
      : "Ton allure marathon visée est cohérente avec ta VMA actuelle."}</p>` : ""}
    <button class="primary" id="save-threshold" data-ms="${thresholdMs.toFixed(4)}">Enregistrer l'allure seuil (${fmtPace(pace(0.85))}) dans Intervals</button>`;
}

async function saveThreshold(ms) {
  if (!confirm(`Enregistrer ${fmtPace(1000 / ms)} comme allure seuil course à pied dans Intervals.icu ?\nToutes tes cibles d'allure (en %) seront calculées à partir de cette valeur.`)) return;
  try {
    await api("PUT", "/api/sport-settings", { threshold_pace: Number(ms) });
    status("Allure seuil enregistrée.", "ok");
    perimerCoach();
    await loadAll({ discret: true });
  } catch (e) {
    status("Échec : " + e.message, "error");
  }
}

// ---------- Coach IA ----------

// perime : les données ont changé depuis le calcul ; bilan : ce que le dernier envoi a vraiment écrit
const coach = { prop: null, occupe: false, perime: false, bilan: null };
const ACTION_LABEL = { garder: "Garder", modifier: "Modifier", supprimer: "Supprimer", ajouter: "Ajouter" };

// Une proposition vérifiée avec d'anciennes données (douleur, séances, notes) ne doit plus pouvoir être appliquée
function perimerCoach() {
  if (!coach.prop && !coach.occupe) return; // une analyse en cours part aussi des anciennes données
  coach.perime = true;
  if (!coach.occupe) renderCoach();
}

// Pendant une analyse ou un envoi, tout l'onglet attend
function occuperCoach(oui) {
  coach.occupe = oui;
  $("#coach-load").disabled = $("#coach-run").disabled = oui;
  if (oui) document.querySelectorAll(".coach-check, #coach-apply").forEach((x) => (x.disabled = true));
}

// Préparée un autre jour (ou sans date) : les étapes du coach la refuseraient, on ne coche donc rien d'avance
const jourPreparation = (p) => (p.preparee_pour ? String(p.preparee_pour) : null) || (p.preparee_le ? iso(new Date(p.preparee_le)) : null);
const autreJour = (p) => p.source === "conversation" && jourPreparation(p) !== p.aujourdhui;

async function runCoach(mode) {
  if (coach.occupe) return;
  const btn = mode === "claude" ? $("#coach-run") : $("#coach-load");
  const label = btn.textContent;
  occuperCoach(true);
  Object.assign(coach, { prop: null, perime: false, bilan: null });
  btn.textContent = mode === "claude" ? "Analyse en cours… (quelques minutes)" : "Vérification…";
  $("#coach-result").innerHTML = "";
  try {
    coach.prop = await api("POST", mode === "claude" ? "/api/coach/propose" : "/api/coach/charger", {});
    for (const c of coach.prop.changes) c.choisi = c.action !== "garder" && c.ok && !autreJour(coach.prop);
    renderCoach();
  } catch (e) {
    $("#coach-result").innerHTML = `<div class="card" style="margin-top:16px"><div class="warn">${esc(e.message)}</div></div>`;
  } finally {
    occuperCoach(false);
    btn.textContent = label;
  }
}

function coachChange(c) {
  const actif = c.action !== "garder";
  const possible = actif && c.ok && !c.applique && !coach.perime;
  const avant = c.avant && (c.action === "modifier")
    ? `<div class="meta">Avant : ${esc(fmtDay(c.avant.date))} · ${esc(c.avant.nom)} (~${String(c.avant.km).replace(".", ",")} km)</div>` : "";
  const type = SEANCE_PAR_TYPE[c.type];
  const desc = c.action === "modifier" || c.action === "ajouter"
    ? `<details><summary>Déroulé${type ? " et intérêt de la séance" : ""}</summary>${type ? `<p class="meta">À quoi ça sert : ${esc(type.but)}</p>` : ""}<pre class="coach-desc">${esc(c.description)}</pre></details>` : "";
  const blocages = c.blocages && c.blocages.length
    ? `<div class="coach-block">⛔ Bloqué par un garde-fou : ${c.blocages.map(esc).join(" ")}</div>` : "";
  return `<label class="item coach-item ${c.ok ? "" : "blocked"} ${actif ? "" : "keep"}">
    <input type="checkbox" class="coach-check" data-index="${c.index}" ${possible && c.choisi ? "checked" : ""} ${possible ? "" : "disabled"}>
    <div class="grow">
      <div class="when">${esc(fmtDay(c.date))}</div>
      <div class="title"><span class="badge act-${esc(c.action)}">${ACTION_LABEL[c.action] || esc(c.action)}</span> ${esc(c.nom)}
        ${type ? `<span class="badge type">${esc(type.nom)}</span>` : ""}
        ${c.action !== "supprimer" ? `<span class="meta"> · ~${String(c.km).replace(".", ",")} km${c.intensite === "dure" ? " · intense" : c.intensite === "moderee" ? " · soutenue" : ""}</span>` : ""}
        ${c.applique ? `<span class="badge ok">appliqué</span>` : ""}</div>
      ${avant}
      <div class="meta">${esc(c.raison)}</div>
      ${desc}${blocages}
      ${c.echec ? `<div class="coach-block">⚠️ ${esc(c.echec)}</div>` : ""}
    </div>
  </label>`;
}

function renderCoach() {
  const p = coach.prop;
  if (!p) return;
  const fmtSem = (s) => fmtDay(s, { day: "numeric", month: "short" });
  const semaines = p.semaines.map((w) => `<tr${w.km_apres > w.plafond_km + 0.05 ? ' class="over"' : ""}>
      <td>Sem. du ${esc(fmtSem(w.semaine))}${w.allegee ? " (allégée)" : w.reprise ? " (reprise)" : ""}</td>
      <td>${String(w.km_avant).replace(".", ",")} → <b>${String(w.km_apres).replace(".", ",")} km</b></td>
      <td>plafond ${String(w.plafond_km).replace(".", ",")} km</td>
      <td>${w.sorties} sortie${w.sorties > 1 ? "s" : ""}${w.qualite ? ` dont ${w.qualite} intense${w.qualite > 1 ? "s" : ""} ou soutenue${w.qualite > 1 ? "s" : ""}` : ""}</td></tr>`).join("");
  const nbActions = p.changes.filter((c) => c.action !== "garder" && c.ok && !c.applique).length;
  $("#coach-result").innerHTML = `
    ${p.source === "regle_douleur" ? `<div class="alert" style="margin:16px 0 0"><b>Douleur signalée : mode repos</b>Le coach IA n'a pas été appelé. Propositions générées par la règle de l'application.</div>` : ""}
    <div class="card" style="margin-top:16px">
      <h2>Analyse</h2>
      ${p.preparee_le ? `<p class="muted">Proposition préparée dans la conversation le ${esc(new Date(p.preparee_le).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }))}.</p>` : ""}
      ${autreJour(p) ? `<div class="warn">Cette proposition a été préparée pour un autre jour (${esc(fmtDay(jourPreparation(p)))}). Tes données ont pu changer : redemandes-en une à Claude. Rien n'est coché d'avance.</div>` : ""}
      <p>${esc(p.analyse).replace(/\n/g, "<br>")}</p>
      ${p.etats.fatigue_haute ? `<div class="warn">Fatigue haute détectée : les séances intenses ou soutenues sont bloquées.</div>` : ""}
      ${p.etats.semaine_allegee_due ? `<div class="warn">${p.etats.semaines_sans_baisse} semaines sans baisse : cette semaine doit être allégée (au plus 80 % de la semaine dernière).</div>` : ""}
      <table class="paces coach-weeks">${semaines}</table>
      <p class="muted">Distances estimées par l'application à partir des déroulés (allure de calcul ${esc(p.etats.allure_calcul_km)}), si tu appliques toutes les propositions non bloquées.</p>
    </div>
    <div class="card" style="margin-top:16px">
      <h2>Propositions</h2>
      ${p.changes.length ? p.changes.map(coachChange).join("") : `<p class="empty">Aucune séance prévue sur les 14 prochains jours et rien à ajouter.</p>`}
      ${coach.perime ? `<div class="warn">Tes données ont changé depuis le calcul de cette proposition : recharge-la avant d'appliquer autre chose.</div>` : ""}
      ${bilanCoach()}
      <div class="actions">
        <button type="button" class="primary" id="coach-apply" ${nbActions && !coach.perime ? "" : "disabled"}>Appliquer la sélection</button>
        <span class="muted">Les séances modifiées sont recréées dans Intervals.icu, puis envoyées à ta montre (7 prochains jours).</span>
      </div>
    </div>`;
}

const ligneCoach = (c) => `${ACTION_LABEL[c.action]} : ${c.nom} (${fmtDay(c.date)})`;

// Ce qui a été réellement écrit, à côté du bouton (le message du haut de page n'est pas visible d'ici)
function bilanCoach() {
  const b = coach.bilan;
  if (!b) return "";
  const liste = (titre, lignes) => (lignes.length ? `<b>${titre}</b><ul>${lignes.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : "");
  return `<div class="coach-bilan ${b.message || b.rates.length ? "warn" : ""}" role="status">${b.message ? esc(b.message) : ""}
    ${liste("Écrit dans ton calendrier :", b.faits.map(ligneCoach))}
    ${liste("Pas terminé :", b.rates.map((c) => c.echec))}</div>`;
}

async function applyCoach() {
  const p = coach.prop;
  if (!p || coach.occupe) return;
  if (p.aujourdhui !== TODAY()) return perimerCoach(); // page restée ouverte depuis la veille
  const indices = p.changes.filter((c) => c.choisi && c.ok && !c.applique).map((c) => c.index);
  if (!indices.length) return status("Rien de coché.", "error");
  const lignes = indices.map((i) => `• ${ligneCoach(p.changes[i])}`).join("\n");
  if (!confirm(`Appliquer ces ${indices.length} changement(s) dans Intervals.icu ?\n\n${lignes}`)) return;
  const btn = $("#coach-apply");
  occuperCoach(true);
  btn.textContent = "Envoi en cours…";
  const bilan = { faits: [], rates: [], message: "" };
  try {
    const r = await api("POST", "/api/coach/apply", { id: p.id, indices });
    // Le serveur a relu le calendrier après un échec : son message dit où on en est, et réessayer ne crée pas de doublon
    for (const x of r.resultats) {
      const c = p.changes[x.index];
      Object.assign(c, x.ok ? { applique: true, echec: "" } : { echec: x.erreur });
      (x.ok ? bilan.faits : bilan.rates).push(c);
    }
    const n = bilan.rates.length;
    status(n ? `${n} changement(s) pas terminé(s) : le détail est dans l'onglet Coach IA.` : `${bilan.faits.length} changement(s) appliqué(s).`, n ? "error" : "ok");
    await loadAll({ discret: true });
  } catch (e) {
    if (!e.code) { // pas de refus clair du serveur : l'envoi a pu commencer
      coach.perime = true;
      bilan.message = "Réponse perdue pendant l'envoi : une partie des changements a pu être faite. Regarde l'onglet Séances, puis recharge la proposition.";
    } else bilan.message = (/rien n'a été modifié|déjà en cours/i.test(e.message) ? "" : "Rien n'a été modifié dans ton calendrier. ") + e.message;
    status(bilan.message, "error");
  } finally {
    coach.bilan = bilan;
    occuperCoach(false);
    renderCoach();
  }
}

// ---------- Ma fiche (questionnaire) ----------
// Les questions viennent du serveur (setup/questionnaire.md) ; les réponses vont dans coach-ia/coureur.md.
// Deux vues : l'onglet « Ma fiche » montre les réponses (lecture seule) ; le parcours guidé, en plein écran,
// pose une question à la fois. Le parcours enregistre à chaque étape, et envoie toujours toutes les réponses :
// le serveur réécrit chaque section, une section absente de l'envoi serait effacée.

let fiche = null;
const parcours = { i: 0, ecran: "question", brouillon: {}, erreur: "", sens: 1, occupe: false };
const clone = (x) => JSON.parse(JSON.stringify(x || {}));

async function loadFiche() {
  try {
    fiche = await api("GET", "/api/fiche");
    renderFiche();
    return true;
  } catch (e) {
    $("#fiche-vue").innerHTML = `<div class="warn">Impossible de lire la fiche : ${esc(e.message)}</div>`;
    return false;
  }
}

const sectionsFiche = () => [...new Set(fiche.questions.map((q) => q.section))];
const texteQ = (q) => q.texte.replace(/^Facultatif\s*:\s*/i, "");
// La question en titre court (sa première phrase), et le reste en aide
function decoupeQ(q) {
  const t = texteQ(q);
  const m = t.match(/^[^?.]*[?.]/);
  if (!m) return { titre: t, aide: "" };
  return { titre: m[0].replace(/\.$/, "").trim(), aide: t.slice(m[0].length).trim() };
}

function fmtValeur(c, v) {
  if (!v) return "";
  if (c.type === "nombre") return `${v}${c.unite ? " " + c.unite : ""}`;
  if (c.type === "date" || c.type === "date_course") {
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDay(v, { day: "numeric", month: "long", year: "numeric" }) : v;
  }
  if (c.type === "temps") { const [h, m] = v.split(":"); return `${Number(h)} h ${m}`; }
  if (c.type === "heure") return v.replace(":", " h ");
  if (c.type === "jours") return v.split(", ").map((j) => j.slice(0, 3)).join(" · ");
  return v;
}

function renderFicheBanner() {
  const zone = $("#fiche-banner");
  const reste = fiche ? fiche.manquantes.length : 0;
  if (!fiche || !reste) { zone.innerHTML = ""; return; }
  zone.innerHTML = `<div class="fiche-banner">
    <div><b>Ta fiche coureur est à compléter : ${reste} question${reste > 1 ? "s" : ""} sans réponse.</b>
    <span class="sub">Sans elles, le coach devine ta phase de préparation, ton temps disponible et ton autre sport.</span></div>
    <button type="button" class="primary small" data-parcours="">Compléter ma fiche</button>
  </div>`;
}

function renderFiche() {
  renderFicheBanner();
  renderFicheVue();
  renderObjectif();
}

// ----- Consultation : ce qui est rempli -----

function renderFicheVue() {
  const manque = new Set(fiche.manquantes);
  const oblig = fiche.questions.filter((q) => !q.facultatif).length;
  const faites = oblig - manque.size;
  const pct = oblig ? Math.round((faites / oblig) * 100) : 100;
  const vide = !Object.keys(fiche.reponses).length;
  const C = 2 * Math.PI * 34;

  const cta = vide
    ? `<button type="button" class="primary" data-parcours="">Commencer ma fiche</button>`
    : manque.size
      ? `<button type="button" class="primary" data-parcours="">Compléter ma fiche · ${manque.size} restante${manque.size > 1 ? "s" : ""}</button>
         <button type="button" class="ghost" data-parcours="${fiche.questions[0].n}">Tout revoir</button>`
      : `<button type="button" class="ghost" data-parcours="${fiche.questions[0].n}">Revoir mes réponses</button>`;

  const hero = `<div class="card fv-hero">
    <div class="fv-anneau" aria-label="${pct} % de la fiche remplie">
      <svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="fond"/><circle cx="40" cy="40" r="34" class="plein"
        stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}"/></svg>
      <span>${pct}<small>%</small></span>
    </div>
    <div class="fv-hero-txt">
      <h2>Ma fiche coureur</h2>
      <p class="fv-etat ${manque.size ? "" : "ok"}">${manque.size
        ? `${faites} réponse${faites > 1 ? "s" : ""} sur ${oblig} · il en manque ${manque.size}`
        : "Fiche complète : le coach a tout ce qu'il lui faut."}${fiche.mis_a_jour ? ` · mise à jour le ${esc(fmtDay(fiche.mis_a_jour, { day: "numeric", month: "long", year: "numeric" }))}` : ""}</p>
      <p class="muted">Le coach relit cette fiche à chaque cycle : il ne voit dans Intervals.icu que tes 4 dernières semaines de course.
        Elle est enregistrée dans <code>coach-ia/coureur.md</code>, sur ce PC, jamais publiée.</p>
      <div class="actions">${cta}</div>
    </div>
  </div>`;

  const sections = sectionsFiche().map((s, k) => {
    const qs = fiche.questions.filter((q) => q.section === s);
    const reste = qs.filter((q) => manque.has(q.n)).length;
    const deja = fiche.manuel[s];
    return `<div class="card fv-section">
      <div class="fv-section-tete">
        <span class="fv-num">${k + 1}</span>
        <h2>${esc(s)}</h2>
        ${reste ? `<span class="badge watch">${reste} à compléter</span>` : `<span class="badge ok">✓ complet</span>`}
      </div>
      ${qs.map((q) => renderVueQuestion(q, manque.has(q.n))).join("")}
      ${deja ? `<details class="fv-deja"><summary>Écrit à la main dans ta fiche</summary><pre>${esc(deja)}</pre></details>` : ""}
    </div>`;
  }).join("");

  $("#fiche-vue").innerHTML = hero + `<div class="fv-grille">${sections}</div>`;
}

function renderVueQuestion(q, manque) {
  const r = fiche.reponses[q.n] || { champs: [], texte: "" };
  const rien = !r.texte && !r.champs.some(Boolean);
  const vals = q.champs.map((c, i) => {
    const v = fmtValeur(c, r.champs[i]);
    if (!v && c.facultatif) return "";
    return `<div class="fv-val${v ? "" : " vide"}"><dt>${esc(c.label)}</dt><dd>${v ? esc(v) : "—"}</dd></div>`;
  }).join("");
  return `<div class="fv-q${manque ? " manque" : ""}">
    <div class="fv-q-tete">
      <h3>${esc(decoupeQ(q).titre)}${q.facultatif ? ' <span class="opt">facultatif</span>' : ""}</h3>
      <button type="button" class="lien" data-parcours="${q.n}">${rien ? "Répondre" : "Modifier"}</button>
    </div>
    ${vals && !rien ? `<dl class="fv-vals">${vals}</dl>` : ""}
    ${r.texte ? `<p class="fv-texte">${esc(r.texte)}</p>` : ""}
    ${rien ? `<p class="fv-rien">${manque ? "Pas encore de réponse." : "Rien d'indiqué."}</p>` : ""}
  </div>`;
}

// ----- Parcours guidé : une question par écran -----

async function ouvrirParcours(n) {
  // Relue d'abord : Claude a pu y écrire depuis, et le parcours renvoie toutes les réponses
  if (!(await loadFiche())) return showTab("fiche");
  const qs = fiche.questions;
  parcours.brouillon = clone(fiche.reponses);
  parcours.erreur = "";
  parcours.sens = 1;
  let i = n ? qs.findIndex((q) => q.n === Number(n)) : qs.findIndex((q) => fiche.manquantes.includes(q.n));
  parcours.i = i < 0 ? 0 : i;
  parcours.ecran = !n && !Object.keys(fiche.reponses).length ? "intro" : "question";
  $("#parcours").hidden = false;
  document.body.classList.add("parcours-ouvert");
  fondInerte(true);
  renderParcours();
}

// Derrière le plein écran, rien ne doit être atteint au clavier
const fondInerte = (oui) => document.querySelectorAll("body > header, body > nav, body > main").forEach((x) => (x.inert = oui));

async function fermerParcours() {
  if (parcours.occupe) return;
  // Réponse refusée, fiche abîmée ou verrouillée : on doit quand même pouvoir sortir du plein écran
  if (parcours.ecran === "question" && !(await enregistrerEtape()) &&
    !confirm(`${$("#pc-scene .pc-erreur").textContent}\n\nFermer sans enregistrer cette réponse ?`)) return;
  $("#parcours").hidden = true;
  document.body.classList.remove("parcours-ouvert");
  fondInerte(false);
  renderFiche();
  showTab("fiche");
  window.scrollTo(0, 0);
}

function renderParcours() {
  const qs = fiche.questions;
  const q = qs[parcours.i];
  const manque = new Set(fiche.manquantes);
  const enQuestion = parcours.ecran === "question";

  $("#pc-etapes").innerHTML = sectionsFiche().map((s, k) => {
    const qsS = qs.filter((x) => x.section === s);
    const courant = enQuestion && q.section === s;
    // Fini : rien d'obligatoire ne manque, et au moins une réponse (une étape toute facultative n'est pas cochée d'office)
    const fini = qsS.every((x) => !manque.has(x.n)) && qsS.some((x) => fiche.reponses[x.n]);
    return `<button type="button" class="pc-etape${courant ? " courant" : ""}${fini ? " fini" : ""}" data-pc-aller="${qsS[0].n}">
      <span class="pc-pastille">${fini && !courant ? "✓" : k + 1}</span><span class="pc-nom">${esc(s)}</span></button>`;
  }).join('<span class="pc-trait"></span>');

  const avance = parcours.ecran === "intro" ? 0 : parcours.ecran === "fin" ? 1 : parcours.i / qs.length;
  $("#pc-barre").style.width = `${Math.round(avance * 100)}%`;

  const z = $("#pc-scene");
  if (parcours.ecran === "intro") z.innerHTML = ecranIntro();
  else if (parcours.ecran === "fin") z.innerHTML = ecranFin();
  else z.innerHTML = ecranQuestion(q);
  z.firstElementChild.classList.add(parcours.sens < 0 ? "entre-gauche" : "entre-droite");
  z.firstElementChild.tabIndex = -1; // le clavier (Échap, Tab) suit l'écran affiché
  z.firstElementChild.focus({ preventScroll: true });

  if (enQuestion) {
    majNav();
    majIndices();
    const premier = z.querySelector(".pc-champs input:not([type=radio]):not([type=checkbox]), textarea.pc-libre");
    if (premier && window.matchMedia("(pointer: fine)").matches) premier.focus({ preventScroll: true });
  }
}

function ecranIntro() {
  const n = fiche.questions.length;
  return `<div class="pc-carte pc-intro">
    <div class="pc-embleme">🏁</div>
    <h2 class="pc-titre">Faisons connaissance</h2>
    <p class="pc-aide">Ton objectif, ton niveau, ton temps disponible : le coach s'appuie sur ces réponses pour placer
      chaque séance. Il ne les devine pas, et ne te les redemandera plus.</p>
    <ul class="pc-points">
      <li><b>${n} questions</b>, en ${sectionsFiche().length} étapes, environ 5 minutes</li>
      <li><b>Enregistré à chaque étape</b> : tu peux t'arrêter et reprendre plus tard</li>
      <li><b>Privé</b> : tout reste sur ce PC, dans <code>coach-ia/coureur.md</code></li>
    </ul>
    <div class="pc-nav"><span></span><button type="button" class="primary grand" data-pc="commencer">Commencer →</button></div>
  </div>`;
}

function ecranFin() {
  const manque = fiche.questions.filter((q) => fiche.manquantes.includes(q.n));
  return `<div class="pc-carte pc-fin">
    <div class="pc-embleme ${manque.length ? "" : "ok"}">${manque.length ? "⏸" : "✓"}</div>
    <h2 class="pc-titre">${!manque.length ? "Ta fiche est complète" : manque.length <= 3 ? "Presque fini" : "C&#39;est enregistré"}</h2>
    <p class="pc-aide">${manque.length
      ? `Tes réponses sont enregistrées. Il reste ${manque.length} question${manque.length > 1 ? "s" : ""} : le coach fera sans, en restant prudent.`
      : "Le coach a tout ce qu'il lui faut pour préparer tes séances. Tu peux revenir la modifier à tout moment."}</p>
    ${manque.length ? `<div class="pc-restantes">${manque.slice(0, 5).map((q) =>
      `<button type="button" class="pc-restante" data-pc-aller="${q.n}"><span>${esc(q.section)}</span>${esc(decoupeQ(q).titre)}</button>`).join("")}${manque.length > 5 ? `<p class="muted">… et ${manque.length - 5} autres.</p>` : ""}</div>` : ""}
    <div class="pc-nav"><span></span><button type="button" class="primary grand" data-pc="fermer">Voir ma fiche</button></div>
  </div>`;
}

function ecranQuestion(q) {
  const qs = fiche.questions;
  const r = parcours.brouillon[q.n] || { champs: [], texte: "" };
  const { titre, aide } = decoupeQ(q);
  const libre = !q.champs.length;
  return `<div class="pc-carte" data-pc-q="${q.n}">
    <div class="pc-sur">${esc(q.section)} · question ${parcours.i + 1} sur ${qs.length}${q.facultatif ? ' · <span class="opt">facultative</span>' : ""}</div>
    <h2 class="pc-titre">${esc(titre)}</h2>
    ${aide ? `<p class="pc-aide">${esc(aide)}</p>` : ""}
    ${libre
      ? `<textarea class="pc-libre" rows="4" maxlength="600" data-texte placeholder="Ta réponse">${esc(r.texte || "")}</textarea>`
      : `<div class="pc-champs">${q.champs.map((c, i) => pcChamp(c, i, r.champs[i] || "")).join("")}</div>
         <details class="pc-precisions"${r.texte ? " open" : ""}><summary>Ajouter une précision</summary>
           <textarea rows="2" maxlength="600" data-texte placeholder="Facultatif">${esc(r.texte || "")}</textarea></details>`}
    <div class="pc-erreur" role="alert"${parcours.erreur ? "" : " hidden"}>${esc(parcours.erreur)}</div>
    <div class="pc-nav">
      <button type="button" class="ghost" data-pc="prec"${parcours.i === 0 ? " disabled" : ""}>← Précédent</button>
      <button type="button" class="primary grand" data-pc="suiv" id="pc-suiv">Suivant →</button>
    </div>
  </div>`;
}

// Un champ imposé : un contrôle qui ne laisse saisir que des valeurs valables (le serveur revérifie).
function pcChamp(c, i, v) {
  const lab = `<div class="pc-label">${esc(c.label)}${c.facultatif ? ' <span class="opt">facultatif</span>' : ""}</div>`;
  let ctl;
  if (c.type === "choix" || c.type === "jour" || c.type === "jours") {
    const plusieurs = c.type === "jours";
    const coches = plusieurs ? String(v).split(", ") : [v];
    const court = c.type !== "choix";
    ctl = `<div class="pc-pastilles${court ? " jours" : ""}" data-c="${i}" data-kind="${plusieurs ? "plusieurs" : "un"}"
        role="${plusieurs ? "group" : "radiogroup"}" aria-label="${esc(c.label)}">${c.options.map((o) =>
      `<label class="pc-pill"><input type="${plusieurs ? "checkbox" : "radio"}" name="pc-c${i}" value="${esc(o)}"${coches.includes(o) ? " checked" : ""}>
        <span>${esc(court ? o.slice(0, 3) : o)}</span></label>`).join("")}</div>
      ${plusieurs || c.type === "jour" ? `<div class="pc-indice" data-indice="${i}"></div>` : ""}`;
  } else if (c.type === "nombre") {
    ctl = `<div class="pc-nombre"><input type="number" inputmode="decimal" step="any" min="${c.min}" max="${c.max}"
      data-c="${i}" value="${esc(String(v).replace(",", "."))}" placeholder="${c.min} à ${c.max}"><span>${esc(c.unite)}</span></div>`;
  } else if (c.type === "temps") {
    const [h, m] = /^\d{1,2}:\d{2}$/.test(v) ? v.split(":") : ["", ""];
    ctl = `<div class="pc-temps" data-c="${i}" data-kind="temps">
      <input type="number" inputmode="numeric" min="0" max="23" step="1" data-h value="${esc(h)}" placeholder="h" aria-label="${esc(c.label)}, heures"><span>h</span>
      <input type="number" inputmode="numeric" min="0" max="59" step="1" data-m value="${esc(m)}" placeholder="min" aria-label="${esc(c.label)}, minutes"><span>min</span>
    </div>`;
  } else if (c.type === "date" || c.type === "date_course") {
    ctl = `<input type="date" data-c="${i}" value="${esc(v)}">`;
  } else if (c.type === "heure") {
    ctl = `<input type="time" data-c="${i}" value="${esc(v)}">`;
  } else {
    ctl = `<input type="text" maxlength="200" data-c="${i}" value="${esc(v)}">`;
  }
  // Un seul contrôle : la balise label le nomme ; les pastilles et le temps sont nommés par aria-label
  const tag = ["choix", "jour", "jours", "temps"].includes(c.type) ? "div" : "label";
  return `<${tag} class="pc-champ${["jours", "jour", "choix"].includes(c.type) ? " large" : ""}">${lab}${ctl}</${tag}>`;
}

function lireEtape(q) {
  const scene = $("#pc-scene");
  const r = { champs: q.champs.map(() => ""), texte: "" };
  q.champs.forEach((c, i) => {
    const el = scene.querySelector(`[data-c="${i}"]`);
    if (!el) return;
    const k = el.dataset.kind;
    if (k === "un") r.champs[i] = el.querySelector("input:checked")?.value || "";
    else if (k === "plusieurs") r.champs[i] = [...el.querySelectorAll("input:checked")].map((x) => x.value).join(", ");
    else if (k === "temps") {
      // minutes vides = 00 ; minutes sans heures = refus du serveur
      const h = el.querySelector("[data-h]").value.trim();
      const m = el.querySelector("[data-m]").value.trim();
      r.champs[i] = h || m ? `${h}:${(m || "0").padStart(2, "0")}` : "";
    } else r.champs[i] = el.value.trim();
  });
  const t = scene.querySelector("[data-texte]");
  if (t) r.texte = t.value.trim();
  return r;
}

// « Suivant » ou « Passer pour l'instant », selon que les champs obligatoires sont remplis
function majNav() {
  const q = fiche.questions[parcours.i];
  const r = lireEtape(q);
  const complet = q.facultatif || (q.champs.length ? q.champs.every((c, i) => c.facultatif || r.champs[i]) : Boolean(r.texte));
  const dernier = parcours.i === fiche.questions.length - 1;
  const b = $("#pc-suiv");
  if (!b) return;
  b.textContent = complet ? (dernier ? "Terminer ✓" : "Suivant →") : "Passer pour l'instant →";
  b.classList.toggle("primary", complet);
  b.classList.toggle("ghost", !complet);
}

// Jours cochés, nombre de séances, jour de sortie longue : prévenir tout de suite si ça ne colle pas
function majIndices() {
  const q = fiche.questions[parcours.i];
  const i = q.champs.findIndex((c) => c.type === "jours");
  if (i < 0) return;
  const r = lireEtape(q);
  const coches = r.champs[i] ? r.champs[i].split(", ") : [];
  const k = q.champs.findIndex((c) => c.label === q.champs[i].auMoins);
  const voulu = k >= 0 ? Number(String(r.champs[k]).replace(",", ".")) || 0 : 0;
  const info = $(`#pc-scene [data-indice="${i}"]`);
  if (info) {
    let msg = coches.length ? `${coches.length} jour${coches.length > 1 ? "s" : ""} possible${coches.length > 1 ? "s" : ""}.` : "";
    let alerte = false;
    if (voulu && coches.length < voulu) { msg = `Coche au moins ${voulu} jours pour ${voulu} séances.`; alerte = true; }
    else if (voulu > 3) msg += " Le coach programme aujourd'hui au plus 3 séances par semaine.";
    info.textContent = msg;
    info.classList.toggle("alerte", alerte);
  }
  q.champs.forEach((c, x) => {
    if (c.type !== "jour") return;
    const el = $(`#pc-scene [data-indice="${x}"]`);
    const pas = r.champs[x] && coches.length && !coches.includes(r.champs[x]);
    if (el) { el.textContent = pas ? `Le ${r.champs[x]} n'est pas dans tes jours possibles.` : ""; el.classList.toggle("alerte", Boolean(pas)); }
    // Seuls les jours possibles restent proposés, une fois des jours cochés
    $(`#pc-scene [data-c="${x}"]`)?.querySelectorAll(".pc-pill").forEach((p) => {
      p.classList.toggle("eteint", coches.length > 0 && !coches.includes(p.querySelector("input").value));
    });
  });
}

// Enregistre l'étape affichée ; false si le serveur refuse (l'erreur s'affiche, on reste sur place)
async function enregistrerEtape() {
  if (parcours.ecran !== "question") return true;
  const q = fiche.questions[parcours.i];
  // Date à moitié remplie, nombre illisible : le navigateur rend une valeur vide, qui effacerait la réponse sans le dire
  const illisible = [...document.querySelectorAll("#pc-scene input")].find((x) => x.validity.badInput);
  if (illisible) {
    const c = q.champs[illisible.closest("[data-c]").dataset.c];
    const zone = $("#pc-scene .pc-erreur");
    zone.textContent = `${c.label} : la valeur est incomplète ou illisible. Corrige-la, ou vide le champ.`;
    zone.hidden = false;
    illisible.focus();
    return false;
  }
  const r = lireEtape(q);
  if (r.texte || r.champs.some(Boolean)) parcours.brouillon[q.n] = r;
  else delete parcours.brouillon[q.n];
  parcours.occupe = true;
  document.querySelectorAll("#pc-scene .pc-nav button").forEach((b) => (b.disabled = true));
  try {
    fiche = await api("PUT", "/api/fiche", { reponses: parcours.brouillon });
    parcours.brouillon = clone(fiche.reponses);
    parcours.erreur = "";
    renderFicheBanner();
    return true;
  } catch (e) {
    parcours.erreur = e.message;
    const m = e.message.match(/^Question (\d+)/);
    const j = m ? fiche.questions.findIndex((x) => x.n === Number(m[1])) : -1;
    if (j >= 0) parcours.i = j;
    renderParcours();
    return false;
  } finally {
    parcours.occupe = false;
  }
}

async function allerA(i, ecran = "question") {
  if (parcours.occupe) return;
  if (!(await enregistrerEtape())) return;
  parcours.sens = ecran === "fin" || i > parcours.i ? 1 : -1;
  parcours.ecran = ecran;
  if (ecran === "question") parcours.i = Math.max(0, Math.min(i, fiche.questions.length - 1));
  renderParcours();
  $("#parcours").scrollTo(0, 0);
}

function actionParcours(b) {
  const a = b.dataset.pc;
  if (b.dataset.pcAller) return allerA(fiche.questions.findIndex((q) => q.n === Number(b.dataset.pcAller)));
  if (a === "commencer") { parcours.ecran = "question"; parcours.sens = 1; return renderParcours(); }
  if (a === "prec") return allerA(parcours.i - 1);
  if (a === "suiv") return parcours.i >= fiche.questions.length - 1 ? allerA(parcours.i, "fin") : allerA(parcours.i + 1);
  if (a === "fermer") return fermerParcours();
}

// Un clic sur un choix déjà sélectionné le désélectionne (sinon un choix facultatif ne pourrait plus être vidé)
let pillAvant = null;
function pillDown(e) {
  const inp = e.target.closest(".pc-pill")?.querySelector("input[type=radio]");
  pillAvant = inp ? { inp, coche: inp.checked } : null;
}
function pillClick(e) {
  const p = e.target.closest(".pc-pill");
  if (!p || !pillAvant || e.target.tagName !== "INPUT") return;
  if (pillAvant.inp === e.target && pillAvant.coche) { e.target.checked = false; majNav(); majIndices(); }
  pillAvant = null;
}

// ---------- Événements de l'interface ----------

function showTab(name) {
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === name);
    t.setAttribute("aria-current", t.dataset.tab === name ? "page" : "false");
  });
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === name));
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  if (t.classList.contains("tab")) { $("#status").hidden = true; return showTab(t.dataset.tab); }
  if (t.dataset.pc || t.dataset.pcAller) return actionParcours(t);
  if (t.dataset.parcours !== undefined) return ouvrirParcours(t.dataset.parcours);
  if (t.dataset.goto) return showTab(t.dataset.goto);
  if (t.dataset.edit) return startEdit(t.dataset.edit);
  if (t.dataset.del) return deleteEvent(t.dataset.del);
  if (t.dataset.rate) return openRate(t.dataset.rate);
  if (t.dataset.scale) {
    const v = Number(t.dataset.val);
    state.feel[t.dataset.scale] = state.feel[t.dataset.scale] === v ? undefined : v;
    return garderFocus(`[data-scale="${t.dataset.scale}"][data-val="${v}"]`, renderScales);
  }
  if (t.dataset.rpe) { rating.rpe = Number(t.dataset.rpe); return garderFocus(`[data-rpe="${rating.rpe}"]`, drawRate); }
  if (t.dataset.feelv) { rating.feel = Number(t.dataset.feelv); return garderFocus(`[data-feelv="${rating.feel}"]`, drawRate); }
  if (t.id === "save-threshold") return saveThreshold(t.dataset.ms);
  if (t.id === "wk-cancel") return resetWorkoutForm();
  if (t.id === "refresh") { loadFiche(); return loadAll(); }
  if (t.id === "coach-run") return runCoach("claude");
  if (t.id === "coach-load") return runCoach("fichier");
  if (t.id === "coach-apply") return applyCoach();
});

$("#wk-form").addEventListener("submit", submitWorkout);
$("#wk-desc").addEventListener("input", checkPaceWarning);
$("#wk-tpl").addEventListener("change", (e) => applyTemplate(e.target.value));
$("#feel-form").addEventListener("submit", submitFeel);
const pcMaj = () => { if (parcours.ecran === "question") { majNav(); majIndices(); } };
$("#pc-scene").addEventListener("input", pcMaj);
$("#pc-scene").addEventListener("change", pcMaj);
$("#pc-scene").addEventListener("pointerdown", pillDown);
$("#pc-scene").addEventListener("click", pillClick);
$("#parcours").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); return fermerParcours(); }
  // Entrée dans un champ (pas une zone de texte) : question suivante
  if (e.key === "Enter" && e.target.tagName === "INPUT" && parcours.ecran === "question") {
    e.preventDefault();
    actionParcours($("#pc-suiv"));
  }
});
$("#feel-date").addEventListener("change", (e) => loadFeelForm(e.target.value));
$("#vma-dist").addEventListener("input", renderVma);
$("#vma-form").addEventListener("submit", (e) => e.preventDefault()); // Entrée rechargerait toute la page
$("#coach-result").addEventListener("change", (e) => {
  if (e.target.classList.contains("coach-check")) coach.prop.changes[e.target.dataset.index].choisi = e.target.checked;
});
// Retour sur l'application un autre jour : les dates et les données de la veille ne valent plus
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.jour && state.jour !== TODAY()) { perimerCoach(); loadAll(); }
});
$("#rate-dialog").addEventListener("close", () => {
  if ($("#rate-dialog").returnValue === "ok") saveRate();
});

majDateRessenti();
renderTemplateOptions();
resetWorkoutForm();
renderScales();
loadAll();
loadFiche();
