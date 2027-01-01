// Coach Marathon - interface
// Toutes les requêtes passent par le cœur de l'application (/api/..., voir api.js), qui ajoute la clé API.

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
    throw Object.assign(new Error("l'application ne répond plus. Ferme-la puis rouvre-la."), { coupure: true });
  }
  let data = null;
  try { data = await res.json(); } catch { /* vide */ }
  if (!res.ok) throw Object.assign(new Error((data && (data.error || data.message)) || `Erreur ${res.status}`), { code: res.status });
  return data;
}

// Comme api("POST"), mais surEvenement reçoit ce qui arrive avant la réponse finale (une ligne JSON par événement)
async function apiDirect(path, body, surEvenement) {
  const coupure = () => Object.assign(new Error("l'application ne répond plus. Ferme-la puis rouvre-la."), { coupure: true });
  let res;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw coupure(); }
  if (!res.ok || !res.body) {
    let data = null;
    try { data = await res.json(); } catch { /* vide */ }
    if (!res.ok) throw Object.assign(new Error((data && data.error) || `Erreur ${res.status}`), { code: res.status });
    return data;
  }
  const lecteur = res.body.getReader();
  const decodeur = new TextDecoder();
  let reste = "";
  for (;;) {
    let r;
    try { r = await lecteur.read(); } catch { throw coupure(); }
    if (r.done) throw coupure(); // terminé sans « fin » ni « erreur »
    const lignes = (reste + decodeur.decode(r.value, { stream: true })).split("\n");
    reste = lignes.pop();
    for (const l of lignes.filter(Boolean)) {
      const e = JSON.parse(l);
      if (e.type === "fin") return e.data;
      if (e.type === "erreur") throw new Error(e.error);
      surEvenement(e);
    }
  }
}

// Demande de confirmation au style de l'application ; vrai seulement si le bouton d'action est cliqué.
// lignes : du HTML déjà échappé. danger : bouton rouge, et « Annuler » choisi d'avance.
function confirmer({ titre, texte = "", lignes = [], ok, danger = false }) {
  const d = $("#confirm-dialog");
  if (!d.showModal) return Promise.resolve(confirm(`${titre}\n${texte}`)); // fenêtre de confirmation indisponible
  if (d.open) return Promise.resolve(false);
  $("#confirm-titre").textContent = titre;
  $("#confirm-texte").textContent = texte;
  $("#confirm-texte").hidden = !texte;
  $("#confirm-lignes").innerHTML = lignes.map((l) => `<li>${l}</li>`).join("");
  $("#confirm-lignes").hidden = !lignes.length;
  $("#confirm-oui").textContent = ok;
  $("#confirm-oui").classList.toggle("supprime", danger);
  d.returnValue = ""; // Échap et clic à côté valent « Annuler »
  return new Promise((resolve) => {
    d.addEventListener("close", () => resolve(d.returnValue === "oui"), { once: true });
    d.showModal();
    $(danger ? "#confirm-non" : "#confirm-oui").focus();
  });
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
  renderMissed();
  renderPlanned();
  renderRateList();
  renderProgress();
  renderAllures();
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

const debutDouleur = () => iso(addDays(new Date(), -2));

function recentPain() {
  const since = debutDouleur();
  // Le signalement le plus grave des 3 jours (à égalité, le plus récent) : des courbatures ne masquent pas une blessure.
  // douleur_commentaire vient de api.js, qui lit le commentaire avec la règle du coach.
  const gravite = (w) => ((w.injury || 0) >= 2 ? w.injury : (w.soreness || 0) >= 3 ? 1 : 0);
  // Le commentaire d'une sortie compte comme celui du ressenti, ici et pour le coach.
  const sorties = state.activities.filter(isRun)
    .map((a) => ({ id: a.start_date_local.slice(0, 10), comments: a.description, douleur_commentaire: a.douleur_commentaire, sortie: true }));
  return [...state.wellness, ...sorties]
    .filter((w) => w.id >= since && (gravite(w) || w.douleur_commentaire))
    .sort((a, b) => gravite(a) - gravite(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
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
    ${commentaire ? `Si ton commentaire ne parlait pas d'une douleur, reformule-le ${w.sortie ? "en cliquant sur la sortie dans le Tableau de bord" : "dans l'onglet Ressenti"}.` : ""}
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
  const faite = state.activities.find((a) => a.paired_event_id === e.id);
  const done = !!faite;
  const ratee = !done && d < TODAY(); // passée : pas de discussion, le coach ne parle que des séances à venir
  const inWatchWindow = d >= TODAY() && d <= iso(addDays(new Date(), 6));
  const dur = eventDuration(e);
  const dist = e.distance || (e.workout_doc && e.workout_doc.distance);
  return `<div class="item ${d === TODAY() ? "today" : ""} ${done ? "done" : ""}">
    <div>
      <div class="when">${esc(fmtDay(d))}</div>
      <div class="title">${faite && isRun(faite) ? titreSortie(faite, e.name) : !faite && !ratee && estCourse(e) ? titrePrevue(e) : esc(e.name || "Séance")}
        ${done ? '<span class="badge ok">réalisée</span>' : ratee ? '<span class="badge ratee">ratée</span>' : inWatchWindow ? '<span class="badge watch">sur la montre</span>' : ""}
      </div>
      <div class="meta">${dur ? fmtDur(dur) : ""}${dist ? ` · ${km(dist)} km` : ""}${e.icu_training_load ? ` · charge ${Math.round(e.icu_training_load)}` : ""}</div>
    </div>
    ${withButtons && !done ? `<div class="btns">
      ${estCourse(e) ? `<button class="ghost small" data-edit="${e.id}">Modifier</button>` : "" /* recréée en course à pied sinon */}
      ${ratee ? "" : `<button class="ghost small danger" data-del="${e.id}">Supprimer</button>`}
    </div>` : ""}
  </div>`;
}

const FEEL_LABELS = ["Très bien", "Bien", "Normal", "Pas terrible", "Mauvais"];

// Toute la carte est cliquable (voir .ouvrir dans style.css), et le titre reste un vrai bouton pour le clavier
const titreSortie = (a, nom) => `<button type="button" class="ouvrir" data-rate="${esc(a.id)}" aria-haspopup="dialog">${esc(nom || "Course")}</button>`;
const titrePrevue = (e) => `<button type="button" class="ouvrir" data-prevue="${esc(e.id)}" aria-haspopup="dialog">${esc(e.name || "Séance")}</button>`;

function activityItem(a, withRate = false) {
  const pace = a.distance ? a.moving_time / (a.distance / 1000) : null;
  const rated = a.icu_rpe ? `RPE ${a.icu_rpe}${a.feel ? ` · ${FEEL_LABELS[a.feel - 1] || ""}` : ""}` : "";
  return `<div class="item">
    <div>
      <div class="when">${esc(fmtDay(a.start_date_local))}</div>
      <div class="title">${titreSortie(a, a.name)}</div>
      <div class="meta">${km(a.distance)} km · ${fmtDur(a.moving_time)} · ${fmtPace(pace)}${a.average_heartrate ? ` · ${Math.round(a.average_heartrate)} bpm` : ""}${a.icu_training_load ? ` · charge ${Math.round(a.icu_training_load)}` : ""}</div>
      ${rated ? `<div class="meta">${esc(rated)}</div>` : ""}
      ${a.description ? `<div class="meta extrait">💬 ${esc(a.description)}</div>` : ""}
    </div>
    ${withRate ? `<div class="btns"><button class="ghost small" data-rate="${esc(a.id)}">${a.icu_rpe || a.feel || a.description ? "Modifier" : "Noter"}</button></div>` : ""}
  </div>`;
}

// ---------- Séances ----------

// Ratée : jour passé, et aucune sortie pour la séance. Une sortie du même jour qu'Intervals.icu n'a reliée à aucune séance
// compte comme faite ; reliée à une autre séance, non. Celle d'aujourd'hui peut encore être courue.
function seancesRatees() {
  const debut = iso(addDays(new Date(), -7));
  return state.events.filter((e) => {
    const d = e.start_date_local.slice(0, 10);
    return d >= debut && d < TODAY() && !state.activities.some((a) => a.paired_event_id === e.id
      || (!a.paired_event_id && a.start_date_local.slice(0, 10) === d && isRun(a) === estCourse(e)));
  }).reverse(); // la plus récente d'abord
}

function renderMissed() {
  const list = seancesRatees();
  $("#missed").innerHTML = list.length
    ? `<div class="list">${list.map((e) => eventItem(e, true)).join("")}</div>`
    : `<p class="empty">Aucune séance ratée ces 7 derniers jours.</p>`;
}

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
  if (recentPain() && body.date <= iso(addDays(new Date(), 3)) && !(await confirmer({
    titre: "Créer quand même cette séance ?",
    texte: "Tu as signalé une douleur récemment. La règle de l'application : repos ou consultation, pas de séance dure.",
    ok: "Créer quand même", danger: true,
  }))) return;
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
  const d = e.start_date_local.slice(0, 10);
  $("#wk-date").value = d < TODAY() ? TODAY() : d; // ratée : on la remet à aujourd'hui, ou au jour choisi ensuite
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
  if (!e || !(await confirmer({
    titre: "Supprimer cette séance ?",
    texte: `« ${e.name} », ${fmtDay(e.start_date_local)}\nElle sera aussi retirée de ton calendrier Intervals.icu.`,
    ok: "Supprimer", danger: true,
  }))) return;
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

// Détail d'une sortie : ses chiffres à gauche ; effort, sensation et commentaire modifiables à droite.
let rating = null; // null : séance à venir, rien à noter. avant : valeurs à l'ouverture, pour n'envoyer que ce qui a changé
function openRate(id) {
  const a = state.activities.find((x) => String(x.id) === String(id));
  if (!a) return;
  const zone = $("#rate-comment");
  zone.value = a.description || "";
  rating = { id: a.id, rpe: a.icu_rpe || null, feel: a.feel || null, occupe: false };
  rating.avant = { rpe: rating.rpe, feel: rating.feel, comment: zone.value };
  $("#rate-date").textContent = [fmtDay(a.start_date_local, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), a.start_date_local.slice(11, 16).replace(":", "h")].filter(Boolean).join(" · ");
  $("#rate-title").textContent = a.name || "Course";
  $("#rate-infos").innerHTML = infosSortie(a);
  drawRate();
  ouvrirFenetre({
    cle: `sortie:${a.id}`, chemin: `/api/activity/${a.id}/coach`, questions: QUESTIONS_SORTIE, etape: "Lecture de ta sortie…",
    // Ce qui est à l'écran, même pas encore enregistré : sinon le coach jugerait d'anciennes réponses
    corps: () => {
      const ressenti = { description: $("#rate-comment").value };
      if (rating.rpe) ressenti.icu_rpe = rating.rpe;
      if (rating.feel) ressenti.feel = rating.feel;
      return { ressenti };
    },
  });
}
// Séance à venir : la même fenêtre, avec son déroulé à la place du ressenti. Elle se modifie dans l'onglet Séances.
function openPrevue(id) {
  const e = state.events.find((x) => String(x.id) === String(id));
  if (!e) return;
  rating = null;
  $("#rate-date").textContent = fmtDay(e.start_date_local, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#rate-title").textContent = e.name || "Séance";
  $("#rate-infos").innerHTML = infosPrevue(e);
  $("#rate-deroule").innerHTML = `<h4>Déroulé</h4><p class="prevu">${e.description ? esc(derouleEnClair(e.description)) : "Pas de déroulé écrit pour cette séance."}</p>`;
  ouvrirFenetre({
    cle: `prevue:${e.id}`, chemin: `/api/events/${e.id}/coach`, questions: QUESTIONS_PREVUE, etape: "Lecture de ta séance…",
    corps: () => ({}), prevue: e.id,
  });
}
function ouvrirFenetre(seance) {
  const prevue = seance.prevue !== undefined;
  $("#rate-saisie").hidden = $("#rate-ok").hidden = prevue;
  $("#rate-deroule").hidden = $("#prevue-modifier").hidden = !prevue;
  $("#rate-annuler").textContent = prevue ? "Fermer" : "Annuler";
  $("#rate-erreur").hidden = true;
  ouverte = seance;
  $("#seance-message").value = discussionDe(seance.cle).saisie;
  dessinerDiscussion(seance.cle);
  $("#rate-dialog").showModal();
}
function modifierPrevue() {
  $("#rate-dialog").close();
  showTab("workouts");
  startEdit(ouverte.prevue);
}
function infosPrevue(e) {
  const dur = eventDuration(e);
  const dist = e.distance || (e.workout_doc && e.workout_doc.distance);
  const jours = Math.round((parseDay(e.start_date_local) - parseDay(TODAY())) / 86400000);
  const kpis = [[dur && fmtDur(dur), "prévues"], [dist && km(dist), "km"], [e.icu_training_load && Math.round(e.icu_training_load), "charge"]].filter(([v]) => v);
  return `<div class="kpis">${kpis.map(([v, l]) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join("")}</div>
    <p class="muted">${jours <= 0 ? "C'est aujourd'hui." : jours === 1 ? "C'est demain." : `Dans ${jours} jours.`}${jours < 7 ? " Elle est envoyée sur ta montre." : ""}</p>`;
}
function infosSortie(a) {
  const n = (v, unite) => (v ? `${Math.round(v)} ${unite}` : "");
  const lignes = [
    ["Fréquence cardiaque moyenne", n(a.average_heartrate, "bpm")],
    ["Fréquence cardiaque max", n(a.max_heartrate, "bpm")],
    ["Dénivelé positif", n(a.total_elevation_gain, "m")],
    ["Cadence", n(a.average_cadence * 2, "pas/min")], // Intervals.icu compte les pas d'une seule jambe
    ["Calories", n(a.calories, "kcal")],
    ["Charge", n(a.icu_training_load, "")],
  ].filter(([, v]) => v);
  const prevue = a.paired_event_id && state.events.find((e) => e.id === a.paired_event_id);
  return `<div class="kpis">
      <div class="kpi"><div class="v">${a.distance ? km(a.distance) : "–"}</div><div class="l">km</div></div>
      <div class="kpi"><div class="v">${fmtDur(a.moving_time)}</div><div class="l">de course</div></div>
      <div class="kpi"><div class="v">${fmtPace(a.distance ? a.moving_time / (a.distance / 1000) : null).replace("/km", "")}</div><div class="l">min/km</div></div>
    </div>
    <table class="paces">${lignes.map(([l, v]) => `<tr><td>${l}</td><td>${v}</td></tr>`).join("")}</table>
    ${prevue ? `<h4>Séance prévue : ${esc(prevue.name)}</h4>${prevue.description ? `<p class="prevu">${esc(derouleEnClair(prevue.description))}</p>` : ""}` : ""}`;
}
function drawRate() {
  $("#rpe-seg").innerHTML = Array.from({ length: 10 }, (_, i) =>
    `<button type="button" class="${rating.rpe === i + 1 ? "on" : ""}" aria-pressed="${rating.rpe === i + 1}" data-rpe="${i + 1}">${i + 1}</button>`).join("");
  $("#feel-seg").innerHTML = FEEL_LABELS.map((l, i) =>
    `<button type="button" class="${rating.feel === i + 1 ? "on" : ""}" aria-pressed="${rating.feel === i + 1}" data-feelv="${i + 1}">${l}</button>`).join("");
}
function changementsSortie() {
  const body = {};
  if (rating.rpe !== rating.avant.rpe) body.icu_rpe = rating.rpe;
  if (rating.feel !== rating.avant.feel) body.feel = rating.feel;
  if ($("#rate-comment").value !== rating.avant.comment) body.description = $("#rate-comment").value;
  return body;
}
async function fermerSortie() {
  if (!rating) return $("#rate-dialog").close();
  if (rating.occupe) return;
  if (Object.keys(changementsSortie()).length && !(await confirmer({
    titre: "Fermer sans enregistrer ?", texte: "Ce que tu viens de modifier sur cette sortie sera perdu.", ok: "Fermer sans enregistrer", danger: true,
  }))) return;
  $("#rate-dialog").close();
}
// La fenêtre ne se ferme qu'une fois l'enregistrement réussi : en cas d'échec, le commentaire écrit n'est pas perdu.
async function saveRate() {
  if (!rating || rating.occupe) return;
  const { id } = rating;
  const body = changementsSortie();
  if (!Object.keys(body).length) return $("#rate-dialog").close();
  const champs = [$("#rate-ok"), $("#rate-annuler"), $("#rate-comment")];
  rating.occupe = true;
  champs.forEach((c) => (c.disabled = true));
  $("#rate-erreur").hidden = true;
  try {
    await api("PUT", `/api/activity/${id}`, body);
  } catch (e) {
    $("#rate-erreur").textContent = `Enregistrement non confirmé : ${e.message}`;
    $("#rate-erreur").hidden = false;
    return;
  } finally {
    rating.occupe = false;
    champs.forEach((c) => (c.disabled = false));
  }
  $("#rate-dialog").close();
  status("Sortie enregistrée.", "ok");
  perimerCoach();
  await loadAll({ discret: true });
  const a = state.activities.find((x) => x.id === id);
  if (body.description && a && a.douleur_commentaire && a.start_date_local.slice(0, 10) >= debutDouleur()) {
    status("Sortie enregistrée. Douleur signalée : repos recommandé, et consultation si elle persiste. Pas de séance intense.", "error");
  }
}

// ---------- Discuter d'une séance avec le coach ----------
// Une discussion par séance, faite ou à venir, gardée tant que la page n'est pas rechargée. Fermer la fenêtre n'arrête pas
// une réponse en cours : elle rejoint la discussion de sa séance.

let ouverte = null; // la séance à l'écran : cle (sa discussion), chemin, questions, etape, corps() (ce qui part avec la question), prevue

const discussions = {};
const discussionDe = (cle) => (discussions[cle] = discussions[cle] || { echanges: [], saisie: "", erreur: "", occupe: false, etape: "", direct: "" });
const QUESTIONS_PREVUE = ["À quoi sert cette séance ?", "Comment bien la courir ?", "Est-ce qu'elle me convient en ce moment ?"];
const QUESTIONS_SORTIE = ["Comment s'est passée ma séance ?", "Est-ce que j'ai tenu la bonne allure ?", "Que faire de mieux la prochaine fois ?"];

const bulle = (de, texte) => `<div class="chat-bulle ${de === "coureur" ? "moi" : ""}"><b>${de === "coureur" ? "Toi" : "Coach"}</b>${esc(texte.replace(/\*\*/g, "")).replace(/\n/g, "<br>")}</div>`;

function dessinerDiscussion(cle) {
  if (!ouverte || ouverte.cle !== cle) return; // une autre séance est à l'écran
  const d = discussionDe(cle);
  $("#seance-fil").innerHTML = d.echanges.map((e) => bulle(e.de, e.texte)).join("") || (d.occupe ? "" :
    `<div class="questions">${ouverte.questions.map((q) => `<button type="button" class="ghost small" data-question="${esc(q)}">${esc(q)}</button>`).join("")}</div>`);
  dessinerDirect(cle);
  $("#seance-envoi").disabled = d.occupe;
}
function dessinerDirect(cle) {
  if (!ouverte || ouverte.cle !== cle) return;
  const d = discussionDe(cle);
  $("#seance-direct").innerHTML = d.occupe
    ? bulle("coureur", d.question) + (d.direct ? bulle("coach", d.direct) : `<p class="muted"><span class="direct-point"></span>${esc(d.etape)}</p>`)
    : d.erreur ? `<div class="warn" role="alert">${esc(d.erreur)}</div>` : "";
}

async function demanderCoachSeance(question) {
  const { cle, chemin, etape, corps } = ouverte;
  const d = discussionDe(cle);
  const message = question.trim();
  if (d.occupe || !message) return;
  const echanges = d.echanges.slice(-12).map((e) => ({ de: e.de, texte: e.texte.slice(0, 3000) })); // limites de coach.js
  Object.assign(d, { occupe: true, erreur: "", question: message, etape, direct: "", saisie: "" });
  $("#seance-message").value = "";
  dessinerDiscussion(cle);
  $("#seance-form").scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  try {
    const r = await apiDirect(chemin, { message, echanges, ...corps() }, (e) => {
      if (e.type === "etape") d.etape = e.texte;
      else if (e.type === "message") d.direct += e.texte;
      else return; // sa réflexion n'est pas montrée ici
      dessinerDirect(cle);
    });
    d.echanges.push({ de: "coureur", texte: message }, { de: "coach", texte: r.reponse });
  } catch (e) {
    d.erreur = `Pas de réponse : ${e.message}`;
    if (!d.saisie) { // la question reste écrite, sauf si une autre est déjà commencée
      d.saisie = message;
      if (ouverte.cle === cle) $("#seance-message").value = message;
    }
  } finally {
    d.occupe = false;
    dessinerDiscussion(cle);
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
    ${conseilVma(vma)}`;
}

// Toutes les allures viennent de l'allure seuil. Elle ne monte que si le test dépasse nettement la VMA du réglage actuel
// (sous 0,5 km/h, l'écart se confond avec l'erreur du test), et d'un cran à la fois : voir _shared/methodes/progression.md.
// Le coureur garde le dernier mot ; une première valeur ou une baisse ne sont pas limitées.
const PROGRES_NET = 0.5; // km/h
const CRAN = 1.02;

function conseilVma(vma) {
  // Réglages pas lus : impossible de savoir si ce test ferait monter les allures d'un coup
  if (!state.settings) return `<p class="muted">Ton réglage actuel n'a pas pu être lu : clique sur « Actualiser » avant d'enregistrer ce test.</p>`;
  const ms = (vma * 0.85) / 3.6; // allure seuil de ce test : 85 % de la VMA
  const tp = thresholdPace();
  const bouton = (v, texte, style = "ghost") => `<button type="button" class="${style}" data-ms="${v.toFixed(4)}">${texte} (${fmtPace(1000 / v)})</button>`;
  if (!tp) return bouton(ms, "Enregistrer l'allure seuil dans Intervals", "primary");
  const ecart = Math.round((vma - (tp * 3.6) / 0.85) * 10) / 10; // arrondi comme affiché
  const cran = Math.min(tp * CRAN, ms); // jamais au-dessus du test
  const parRapport = `${ecart > 0 ? "+" : "−"}${Math.abs(ecart).toFixed(1).replace(".", ",")} km/h par rapport à ton réglage actuel`;
  const [titre, texte, boutons] =
    ecart === 0 ? ["Ce test confirme ton réglage actuel.", "Garde tes allures.", ""]
    : ecart >= PROGRES_NET ? [`Vrai progrès : ${parRapport}.`,
      "Un test seul garde une marge d'erreur : monte d'un cran, environ 2&nbsp;%. Note ce résultat et sa date dans Ma fiche, puis saisis-le de nouveau dans 4 semaines au moins, si tes séances passent bien, pour le cran suivant.",
      bouton(cran, "Monter d'un cran", "primary") + bouton(ms, "Tout enregistrer d'un coup")]
    : ecart > 0 ? [`Petit écart : ${parRapport}.`,
      "Si c'est un nouveau test, garde tes allures : sous 0,5 km/h, l'écart peut venir du test lui-même. Si c'est le reste d'un progrès déjà confirmé, monte d'un cran, à condition que le dernier date d'au moins 4 semaines.",
      bouton(cran, "Monter d'un cran")]
    : ecart > -PROGRES_NET ? [`Petit écart : ${parRapport}.`,
      "Sous 0,5 km/h, l'écart peut venir du test lui-même : garde tes allures.",
      bouton(ms, "Baisser quand même")]
    : [`Test plus bas : ${parRapport}.`,
      "Le vent, la chaleur, la fatigue ou un départ trop rapide suffisent à rater un test : refais-le, reposé, avant de baisser tes allures. Si tes séances te paraissent déjà trop dures, baisse sans attendre.",
      bouton(ms, "Baisser l'allure seuil")];
  return `<p class="muted">Ce tableau montre les allures de ce test. Tes séances suivent ton réglage actuel : seuil à ${fmtPace(1000 / tp)}.</p>
    <p><b>${titre}</b> ${texte}</p>
    ${boutons ? `<div class="actions">${boutons}</div>` : ""}
    ${ecart >= PROGRES_NET ? `<p class="muted">Tout d'un coup : seulement si ton réglage actuel ne vient pas d'un test (montre, estimation).</p>` : ""}`;
}

// Sans allure seuil, les séances partent sans allure : on propose de la calculer avec la VMA de la fiche
function vmaFiche() {
  for (const q of fiche?.questions || []) {
    const i = q.champs.findIndex((c) => c.label === "VMA" && c.type === "nombre");
    if (i >= 0) return Number(String(fiche.reponses[q.n]?.champs[i] || "").replace(",", ".")) || null;
  }
  return null;
}

function renderAllures() {
  const zone = $("#coach-allures");
  const tp = thresholdPace();
  const vma = vmaFiche();
  if (!state.settings) zone.innerHTML = ""; // réglages pas encore lus
  else if (tp) zone.innerHTML = `<p class="muted">Allures envoyées à ta montre : footing ${enAllure(74, 81, tp)}, seuil ${fmtPace(1000 / tp)}.</p>`;
  else if (vma) {
    const ms = (vma * 0.85) / 3.6; // même règle que l'onglet Réglages : allure seuil = 85 % de la VMA
    zone.innerHTML = `<div class="warn"><b>Tes séances partent sans allure sur ta montre.</b>
      Avec la VMA de ta fiche (${esc(String(vma).replace(".", ","))} km/h) : footing ${enAllure(74, 81, ms)}, seuil ${fmtPace(1000 / ms)}.
      <div class="actions"><button type="button" class="primary small" data-ms="${ms.toFixed(4)}">Activer ces allures</button></div></div>`;
  } else zone.innerHTML = `<div class="warn"><b>Tes séances partent sans allure sur ta montre.</b> Donne ta VMA dans « Ma fiche », ou fais le test dans l'onglet Réglages.</div>`;
}

// Un pourcentage de l'allure seuil (tp, en m/s) en min/km, du plus lent au plus rapide
function enAllure(bas, haut, tp) {
  const a = (pct) => fmtPace(100000 / (tp * pct));
  return bas === haut ? a(bas) : `${a(bas).replace("/km", "")} à ${a(haut)}`;
}
// Le déroulé affiché, avec l'allure en clair à côté de chaque cible ; le texte envoyé à Intervals.icu ne change pas
function derouleEnClair(texte) {
  const tp = thresholdPace();
  if (!tp) return texte;
  return texte.replace(/(\d+(?:[.,]\d+)?)(?:\s*%?\s*-\s*(\d+(?:[.,]\d+)?))?\s*%\s*Pace/gi, (m, x, y) => {
    const n = (v) => Number(v.replace(",", "."));
    return `${m} (${enAllure(n(x), n(y || x), tp)})`;
  });
}

async function saveThreshold(ms) {
  const monte = thresholdPace() && Number(ms) > thresholdPace();
  if (!(await confirmer({
    titre: `Régler ton allure seuil à ${fmtPace(1000 / ms)} ?`,
    texte: "Elle sera enregistrée dans Intervals.icu. Toutes les allures de tes séances seront calculées à partir de cette valeur.",
    ok: "Enregistrer",
  }))) return;
  try {
    await api("PUT", "/api/sport-settings", { threshold_pace: Number(ms) });
    $("#vma-dist").value = ""; // sinon le même test proposerait aussitôt le cran suivant
    status(`Allure seuil enregistrée.${monte ? " Attends au moins 4 semaines avant le cran suivant." : ""}`, "ok");
    perimerCoach();
    await loadAll({ discret: true });
  } catch (e) {
    status("Échec : " + e.message, "error");
  }
}

// ---------- Coach IA ----------

// perime : les données ont changé depuis le calcul ; bilan : ce que le dernier envoi a vraiment écrit
// saisie, erreurChat : la demande en cours d'écriture dans le chat, gardée quand l'onglet est redessiné
const coach = { prop: null, occupe: false, perime: false, bilan: null, saisie: "", erreurChat: "" };
const ACTION_LABEL = { garder: "Garder", modifier: "Modifier", supprimer: "Supprimer", ajouter: "Ajouter" };

// Une proposition vérifiée avec d'anciennes données (douleur, séances, notes) ne doit plus pouvoir être appliquée
function perimerCoach() {
  if (!coach.prop && !coach.occupe) return; // une analyse en cours part aussi des anciennes données
  coach.perime = true;
  if (!coach.occupe) renderCoach();
}

// Les boutons d'envoi (en haut de l'onglet et sous les propositions) comptent les séances cochées ; grisés s'il n'y en a pas
function majEnvoi() {
  const n = coach.prop ? coach.prop.changes.filter((c) => c.choisi && c.ok && !c.applique).length : 0;
  document.querySelectorAll(".coach-envoi").forEach((b) => {
    b.disabled = coach.occupe || coach.perime || !n;
    if (!coach.occupe) b.textContent = `Envoyer les séances dans Intervals.icu${n ? ` (${n})` : ""}`;
  });
}

// Pendant une analyse ou un envoi, tout l'onglet attend
function occuperCoach(oui) {
  coach.occupe = oui;
  for (const x of ["load", "run", "modele", "effort"]) $("#coach-" + x).disabled = oui;
  if (oui) document.querySelectorAll(".coach-check, #coach-message, #coach-demander").forEach((x) => (x.disabled = true));
  majEnvoi();
}

// Préparée un autre jour (ou sans date) : les étapes du coach la refuseraient, on ne coche donc rien d'avance
const jourPreparation = (p) => (p.preparee_pour ? String(p.preparee_pour) : null) || (p.preparee_le ? iso(new Date(p.preparee_le)) : null);
const autreJour = (p) => p.source === "conversation" && jourPreparation(p) !== p.aujourdhui;

// ----- Claude en direct : sa réflexion et sa réponse pendant l'analyse -----

// La réponse arrive en JSON, morceau par morceau : on y lit l'analyse en cours et les ajustements déjà complets
function lireBrouillon(json) {
  const champ = (nom) => {
    const m = json.match(new RegExp(`"${nom}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`));
    if (!m) return "";
    try { return JSON.parse(`"${m[1].replace(/\\u[0-9a-f]{0,3}$/i, "")}"`); } catch { return ""; } // caractère coupé : au prochain morceau
  };
  const debut = json.indexOf('"ajustements"');
  const ajustements = [];
  for (const o of debut < 0 ? [] : json.slice(debut).match(/\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*\}/g) || []) {
    try { ajustements.push(JSON.parse(o)); } catch { /* illisible : la proposition finale fait foi */ }
  }
  return { reponse: champ("reponse"), analyse: champ("analyse"), ajustements };
}

// Modèle et effort choisis, retenus sur ce PC d'une fois sur l'autre
const CHOIX_COACH = ["modele", "effort"];
function retenirChoixCoach() {
  try { for (const k of CHOIX_COACH) localStorage.setItem("coach-" + k, $("#coach-" + k).value); } catch { /* mémoire de la fenêtre refusée */ }
}
function reprendreChoixCoach() {
  try {
    for (const k of CHOIX_COACH) {
      const v = localStorage.getItem("coach-" + k);
      const el = $("#coach-" + k);
      if ([...el.options].some((o) => o.value === v)) el.value = v; // un modèle retiré de la liste revient au choix par défaut
    }
  } catch { /* choix par défaut */ }
}

function ouvrirDirect() {
  const debut = Date.now();
  const d = { reflexion: "", message: "", reponse: "", etape: "" };
  $("#coach-direct").innerHTML = `<details class="card direct" open>
    <summary><span class="direct-point"></span><b>Claude en direct</b> <span class="muted" id="direct-etape" role="status"></span> <span class="muted" id="direct-temps"></span></summary>
    <h3>Sa réflexion <span class="muted">(résumé, souvent en anglais)</span></h3>
    <div class="direct-texte" id="direct-reflexion" tabindex="0" aria-label="Réflexion de Claude"></div>
    <div id="direct-reponse"></div>
  </details>`;
  const temps = () => { const s = Math.round((Date.now() - debut) / 1000); $("#direct-temps").textContent = `· ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`; };
  const minuteur = setInterval(temps, 1000);
  const dessiner = () => {
    $("#direct-etape").textContent = d.etape;
    const z = $("#direct-reflexion");
    const enBas = z.scrollHeight - z.scrollTop - z.clientHeight < 40; // si tu es remonté lire, on ne te ramène pas en bas
    z.textContent = d.reflexion.replace(/\*\*/g, "").replace(/\n{3,}/g, "\n\n").trim() || "En attente…";
    if (enBas) z.scrollTop = z.scrollHeight;
    const b = lireBrouillon(d.reponse);
    const analyse = [b.reponse, b.analyse].filter(Boolean).join("\n\n") || d.message;
    $("#direct-reponse").innerHTML = (analyse ? `<h3>Sa réponse</h3><p>${esc(analyse).replace(/\n/g, "<br>")}</p>` : "") +
      (b.ajustements.length ? `<p class="muted">Brouillon, pas encore vérifié par les garde-fous :</p><ul>${b.ajustements.map((a) =>
        `<li><b>${esc(ACTION_LABEL[a.action] || a.action)}</b> · ${esc(fmtDay(a.date))} · ${esc(a.nom)}<div class="muted">${esc(a.raison)}</div></li>`).join("")}</ul>` : "");
  };
  temps();
  dessiner();
  return {
    suivre(e) {
      if (e.type === "etape") d.etape = e.texte;
      else if (e.type === "reflexion") d.reflexion += e.texte;
      else if (e.type === "message") d.message += e.texte;
      else if (e.type === "reponse_debut") { d.reponse = ""; d.etape = "Claude rédige sa réponse…"; }
      else if (e.type === "reponse") d.reponse += e.texte;
      dessiner();
    },
    // Repliée une fois la proposition affichée ; la réflexion reste lisible jusqu'à la prochaine analyse
    fermer(reussi) {
      clearInterval(minuteur);
      d.etape = reussi ? "Terminé : clique pour relire sa réflexion" : "Interrompu";
      if (!d.reflexion.trim()) d.reflexion = "Claude n'a pas transmis de réflexion pour cette analyse.";
      dessiner();
      const carte = $("#coach-direct .direct");
      carte.classList.add("fini");
      if (reussi) carte.open = false;
    },
  };
}

async function runCoach(mode) {
  if (coach.occupe) return;
  const btn = mode === "claude" ? $("#coach-run") : $("#coach-load");
  const label = btn.textContent;
  occuperCoach(true);
  Object.assign(coach, { prop: null, perime: false, bilan: null, saisie: "", erreurChat: "" });
  btn.textContent = mode === "claude" ? "Analyse en cours… (quelques minutes)" : "Vérification…";
  $("#coach-result").innerHTML = "";
  $("#coach-direct").innerHTML = "";
  const direct = mode === "claude" ? ouvrirDirect() : null;
  try {
    coach.prop = direct
      ? await apiDirect("/api/coach/propose", { direct: true, modele: $("#coach-modele").value, effort: $("#coach-effort").value }, direct.suivre)
      : await api("POST", "/api/coach/charger", {});
    if (coach.prop.source === "regle_douleur") $("#coach-direct").innerHTML = ""; // Claude n'a pas été appelé
    for (const c of coach.prop.changes) c.choisi = c.action !== "garder" && c.ok && !autreJour(coach.prop);
    renderCoach();
  } catch (e) {
    $("#coach-result").innerHTML = `<div class="card" style="margin-top:16px"><div class="warn">${esc(e.message)}</div></div>`;
  } finally {
    if (direct) direct.fermer(Boolean(coach.prop));
    occuperCoach(false);
    btn.textContent = label;
  }
}

// ----- Chat : demander une modification de la proposition affichée -----

const memeChangement = (a, b) => ["action", "event_id", "date", "nom", "description"].every((k) => a[k] === b[k]);

function chatCoach(p) {
  const bulles = (p.echanges || []).map((e) => `<div class="chat-bulle ${e.de === "coureur" ? "moi" : ""}"><b>${e.de === "coureur" ? "Toi" : "Claude"}</b>${esc(e.texte).replace(/\n/g, "<br>")}</div>`).join("");
  // Douleur signalée : seule la règle du repos s'applique, Claude n'est pas appelé
  const formulaire = p.source === "regle_douleur" ? "" : `<form id="coach-chat-form">
      <label>Demander une modification à Claude
        <textarea id="coach-message" rows="2" maxlength="600" placeholder="Par exemple : je n'ai pas le temps de courir dimanche, mets la séance aujourd'hui plutôt.">${esc(coach.saisie)}</textarea></label>
      ${coach.erreurChat ? `<div class="warn" role="alert">${esc(coach.erreurChat)}</div>` : ""}
      <div class="actions"><button type="submit" class="ghost" id="coach-demander">Demander</button>
        <span class="muted">Claude met la proposition à jour. Rien n'est envoyé dans Intervals.icu.</span></div>
    </form>`;
  return bulles || formulaire ? `<div class="coach-chat">${bulles ? `<div role="log">${bulles}</div>` : ""}${formulaire}</div>` : "";
}

async function demanderModification() {
  const message = coach.saisie.trim();
  const avant = coach.prop;
  if (coach.occupe || !avant || !message) return;
  const perimeAvant = coach.perime;
  occuperCoach(true);
  Object.assign(coach, { perime: false, erreurChat: "" }); // Claude repart de données relues
  const direct = ouvrirDirect();
  $("#coach-direct").scrollIntoView?.({ behavior: "smooth", block: "start" });
  let reussi = false;
  try {
    const p = await apiDirect("/api/coach/propose", { direct: true, modele: $("#coach-modele").value, effort: $("#coach-effort").value, suite: { id: avant.id, message } }, direct.suivre);
    // Une séance que tu avais décochée et que Claude n'a pas changée reste décochée
    for (const c of p.changes) c.choisi = c.action !== "garder" && c.ok && !avant.changes.some((a) => a.ok && !a.choisi && !a.applique && memeChangement(a, c));
    Object.assign(coach, { prop: p, bilan: null, saisie: "" });
    reussi = true;
  } catch (e) {
    coach.erreurChat = `${e.message} Ta proposition n'a pas changé.`;
    coach.perime = coach.perime || perimeAvant;
  } finally {
    direct.fermer(reussi);
    if (reussi && coach.prop.source === "regle_douleur") $("#coach-direct").innerHTML = "";
    occuperCoach(false);
    renderCoach();
    $("#coach-result .coach-chat")?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }
}

function coachChange(c) {
  const actif = c.action !== "garder";
  const possible = actif && c.ok && !c.applique && !coach.perime;
  const avant = c.avant && (c.action === "modifier")
    ? `<div class="meta">Avant : ${esc(fmtDay(c.avant.date))} · ${esc(c.avant.nom)} (~${String(c.avant.km).replace(".", ",")} km)</div>` : "";
  const type = SEANCE_PAR_TYPE[c.type];
  const desc = c.action === "modifier" || c.action === "ajouter"
    ? `<details><summary>Déroulé${type ? " et intérêt de la séance" : ""}</summary>${type ? `<p class="meta">À quoi ça sert : ${esc(type.but)}</p>` : ""}<pre class="coach-desc">${esc(derouleEnClair(c.description))}</pre></details>` : "";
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
      ${chatCoach(p)}
    </div>
    <div class="card" style="margin-top:16px">
      <h2>Propositions</h2>
      ${p.changes.length ? p.changes.map(coachChange).join("") : `<p class="empty">Aucune séance prévue sur les 14 prochains jours et rien à ajouter.</p>`}
      ${coach.perime ? `<div class="warn">Tes données ont changé depuis le calcul de cette proposition : recharge-la avant d'appliquer autre chose.</div>` : ""}
      ${bilanCoach()}
      <div class="actions">
        <button type="button" class="primary coach-envoi">Envoyer les séances dans Intervals.icu</button>
        <span class="muted">Les séances modifiées sont recréées dans Intervals.icu, puis envoyées à ta montre (7 prochains jours).</span>
      </div>
    </div>`;
  majEnvoi();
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
  const perimeAvant = coach.perime;
  const s = indices.length > 1 ? "s" : "";
  if (!(await confirmer({
    titre: `Envoyer ${indices.length} changement${s} dans Intervals.icu ?`,
    texte: "Ton calendrier sera mis à jour, puis ta montre pour les 7 prochains jours.",
    lignes: indices.map((i) => p.changes[i]).map((c) => `<span class="badge act-${esc(c.action)}">${esc(ACTION_LABEL[c.action])}</span> <b>${esc(c.nom)}</b><span class="muted">${esc(fmtDay(c.date))}</span>`),
    ok: "Envoyer",
  }))) return;
  // Pendant que la fenêtre était ouverte, les données ou le jour ont pu changer
  if (coach.prop !== p || coach.occupe || (coach.perime && !perimeAvant)) return;
  if (p.aujourdhui !== TODAY()) return perimerCoach();
  occuperCoach(true);
  document.querySelectorAll(".coach-envoi").forEach((b) => (b.textContent = "Envoi en cours…"));
  const bilan = { faits: [], rates: [], message: "" };
  try {
    const r = await api("POST", "/api/coach/apply", { id: p.id, indices });
    // L'application a relu le calendrier après un échec : son message dit où on en est, et réessayer ne crée pas de doublon
    for (const x of r.resultats) {
      const c = p.changes[x.index];
      Object.assign(c, x.ok ? { applique: true, echec: "" } : { echec: x.erreur });
      (x.ok ? bilan.faits : bilan.rates).push(c);
    }
    const n = bilan.rates.length;
    status(n ? `${n} changement(s) pas terminé(s) : le détail est dans l'onglet Coach IA.` : `${bilan.faits.length} changement(s) appliqué(s).`, n ? "error" : "ok");
    await loadAll({ discret: true });
  } catch (e) {
    if (!e.code) { // pas de refus clair : l'envoi a pu commencer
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
// Les questions viennent de fiche.js (setup/questionnaire.md) ; les réponses vont dans coach-ia/coureur.md.
// Deux vues : l'onglet « Ma fiche » montre les réponses (lecture seule) ; le parcours guidé, en plein écran,
// pose une question à la fois. Le parcours enregistre à chaque étape, et envoie toujours toutes les réponses :
// fiche.js réécrit chaque section, une section absente de l'envoi serait effacée.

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
  renderAllures();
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
    !(await confirmer({
      titre: "Fermer sans enregistrer cette réponse ?",
      texte: $("#pc-scene .pc-erreur").textContent,
      ok: "Fermer sans enregistrer", danger: true,
    }))) return;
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

// Un champ imposé : un contrôle qui ne laisse saisir que des valeurs valables (fiche.js revérifie).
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
      data-c="${i}" value="${esc(String(v).replace(",", "."))}" placeholder="${c.min} à ${c.max}"><span>${esc(c.unite)}</span></div>
      <div class="pc-indice" data-indice="${i}"></div>`;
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
      // minutes vides = 00 ; minutes sans heures = refus de fiche.js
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

// Commentaire sous un champ nombre quand la valeur est sous le minimum accepté (vide sinon)
function commentaireTropBas(c, v) {
  if (c.type !== "nombre" || v === "" || !(Number(String(v).replace(",", ".")) < c.min)) return "";
  return `Trop bas : mets au moins ${String(c.min).replace(".", ",")}${c.unite ? " " + c.unite : ""}.`;
}

// Repères par distance, clés = libellés de setup/questionnaire.md. Marathon : Fokkema 2020 (_shared/seances/sortie_longue.md,
// _shared/semaines/semaine_3_sorties.md) ; semi et 10 km : déductions. Un conseil seulement : la valeur reste acceptée.
const REPERES_COURSE = {
  "Volume maximal au pic": { marathon: 40, "semi-marathon": 30, "10 km": 20 },
  "Plus longue sortie envisagée": { marathon: 25, "semi-marathon": 18, "10 km": 12 },
};

// La distance choisie dans la fiche (question « Quelle course »), vide si elle n'est pas renseignée
function distanceCourse() {
  for (const q of fiche.questions) {
    const i = q.champs.findIndex((c) => c.label === "Distance" && c.type === "choix");
    if (i >= 0) return parcours.brouillon[q.n]?.champs[i] || "";
  }
  return "";
}

function conseilCourse(c, v, distance) {
  const repere = REPERES_COURSE[c.label]?.[distance];
  if (!repere || v === "" || !(Number(String(v).replace(",", ".")) < repere)) return "";
  const limite = c.label === "Plus longue sortie envisagée" && distance === "marathon" ? ", sans dépasser 3 h" : "";
  return `C'est peu pour un ${distance} : vise plutôt ${repere} ${c.unite}${limite}. Le coach y monte petit à petit.`;
}

// Valeur trop basse ; jours cochés, nombre de séances, jour de sortie longue : prévenir tout de suite si ça ne colle pas
function majIndices() {
  const q = fiche.questions[parcours.i];
  const r = lireEtape(q);
  q.champs.forEach((c, x) => {
    if (c.type !== "nombre") return;
    const el = $(`#pc-scene [data-indice="${x}"]`);
    const refus = commentaireTropBas(c, r.champs[x]);
    if (el) { el.textContent = refus || conseilCourse(c, r.champs[x], distanceCourse()); el.classList.toggle("alerte", Boolean(refus)); }
  });
  const i = q.champs.findIndex((c) => c.type === "jours");
  if (i < 0) return;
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

// Enregistre l'étape affichée ; false si fiche.js refuse (l'erreur s'affiche, on reste sur place)
async function enregistrerEtape() {
  if (parcours.ecran !== "question") return true;
  const q = fiche.questions[parcours.i];
  // Date à moitié remplie, nombre illisible : le champ rend une valeur vide, qui effacerait la réponse sans le dire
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
  if (t.dataset.prevue) return openPrevue(t.dataset.prevue);
  if (t.id === "prevue-modifier") return modifierPrevue();
  if (t.dataset.scale) {
    const v = Number(t.dataset.val);
    state.feel[t.dataset.scale] = state.feel[t.dataset.scale] === v ? undefined : v;
    return garderFocus(`[data-scale="${t.dataset.scale}"][data-val="${v}"]`, renderScales);
  }
  if ((t.dataset.rpe || t.dataset.feelv) && rating.occupe) return; // envoi en cours : ce choix serait perdu
  if (t.dataset.rpe) { rating.rpe = Number(t.dataset.rpe); return garderFocus(`[data-rpe="${rating.rpe}"]`, drawRate); }
  if (t.dataset.feelv) { rating.feel = Number(t.dataset.feelv); return garderFocus(`[data-feelv="${rating.feel}"]`, drawRate); }
  if (t.dataset.ms) return saveThreshold(t.dataset.ms);
  if (t.dataset.question) return demanderCoachSeance(t.dataset.question);
  if (t.id === "rate-annuler") return fermerSortie();
  if (t.id === "wk-cancel") return resetWorkoutForm();
  if (t.id === "refresh") { loadFiche(); return loadAll(); }
  if (t.id === "coach-run") return runCoach("claude");
  if (t.id === "coach-load") return runCoach("fichier");
  if (t.classList.contains("coach-envoi")) return applyCoach();
});

// Un clic à côté de la fenêtre l'annule (appui et relâchement dehors : sélectionner du texte ne la ferme pas)
function clicDehors(d, fermer) {
  let appuiDehors = false;
  const dehors = (e) => {
    const r = d.getBoundingClientRect();
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  d.addEventListener("pointerdown", (e) => { appuiDehors = dehors(e); });
  d.addEventListener("click", (e) => { if (appuiDehors && dehors(e)) fermer(); });
}
clicDehors($("#confirm-dialog"), () => $("#confirm-dialog").close("non"));
clicDehors($("#rate-dialog"), fermerSortie);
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
reprendreChoixCoach();
for (const k of CHOIX_COACH) $("#coach-" + k).addEventListener("change", retenirChoixCoach);
$("#coach-result").addEventListener("input", (e) => { if (e.target.id === "coach-message") coach.saisie = e.target.value; });
$("#coach-result").addEventListener("submit", (e) => { e.preventDefault(); demanderModification(); });
$("#coach-result").addEventListener("keydown", (e) => { // Entrée envoie, Maj+Entrée passe à la ligne
  if (e.target.id === "coach-message" && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); demanderModification(); }
});
$("#coach-result").addEventListener("change", (e) => {
  if (e.target.classList.contains("coach-check")) { coach.prop.changes[e.target.dataset.index].choisi = e.target.checked; majEnvoi(); }
});
// Retour sur l'application un autre jour : les dates et les données de la veille ne valent plus
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.jour && state.jour !== TODAY()) { perimerCoach(); loadAll(); }
});
$("#rate-dialog").addEventListener("cancel", (e) => { e.preventDefault(); fermerSortie(); }); // touche Échap
// Échap répété : Chrome fermerait d'un coup la confirmation et la sortie, même quand « cancel » est refusé. On ferme donc
// nous-mêmes celle du dessus.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !$("#rate-dialog").open) return;
  e.preventDefault();
  if ($("#confirm-dialog").open) $("#confirm-dialog").close("non");
  else fermerSortie();
});
$("#rate-form").addEventListener("submit", (e) => { e.preventDefault(); saveRate(); });
$("#seance-form").addEventListener("submit", (e) => { e.preventDefault(); demanderCoachSeance($("#seance-message").value); });
$("#seance-message").addEventListener("input", (e) => { discussionDe(ouverte.cle).saisie = e.target.value; });
$("#seance-message").addEventListener("keydown", (e) => { // Entrée envoie, Maj+Entrée passe à la ligne
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); demanderCoachSeance(e.target.value); }
});

majDateRessenti();
renderTemplateOptions();
resetWorkoutForm();
renderScales();
loadAll();
loadFiche();
