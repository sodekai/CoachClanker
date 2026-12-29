// Coach Marathon - serveur local
// Rôle : servir l'interface (dossier public/) et relayer vers l'API Intervals.icu
// en ajoutant la clé API. La clé reste ici, côté serveur : le navigateur ne la voit jamais.
//
// Lancement : node --env-file=.env server.js   (ou double-clic sur lancer.cmd)

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const coach = require("./coach");
const fiche = require("./fiche");

const PORT = Number(process.env.PORT || 8787);
const ADRESSE = `http://127.0.0.1:${PORT}`;
const HOST = "127.0.0.1"; // uniquement accessible depuis ce PC
const API_KEY = process.env.INTERVALS_API_KEY;
const API_BASE = "https://intervals.icu/api/v1";
const PUBLIC_DIR = path.join(__dirname, "public");

if (!API_KEY || API_KEY.includes("colle-ta-cle")) {
  console.error(
    "\n[ERREUR] Clé API Intervals.icu absente.\n" +
      "1. Copie le fichier .env.example en .env\n" +
      "2. Dans .env, remplace la valeur de INTERVALS_API_KEY par ta clé\n" +
      "   (Intervals.icu > Paramètres > Paramètres développeur > Clé API)\n"
  );
  process.exit(1);
}

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error("\n[ERREUR] La valeur PORT du fichier .env est invalide : mets un nombre, par exemple 8787.\n");
  process.exit(1);
}

const AUTH = "Basic " + Buffer.from("API_KEY:" + API_KEY).toString("base64");

// ---------- Appels à Intervals.icu ----------

const DELAI_MS = 30 * 1000; // au-delà, on considère qu'Intervals.icu ne répond pas

// Erreur montrée au coureur, avec le code HTTP à renvoyer à l'interface.
const erreur = (statut, message) => Object.assign(new Error(message), { statut });

async function intervals(method, apiPath, body) {
  const lecture = method === "GET";
  let res;
  let text;
  try {
    res = await fetch(API_BASE + apiPath, {
      method,
      headers: {
        Authorization: AUTH,
        Accept: "application/json",
        "User-Agent": "coach-marathon/0.1 (usage personnel)",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(DELAI_MS),
    });
    text = await res.text();
  } catch (e) {
    const delai = e.name === "TimeoutError";
    throw erreur(
      delai ? 504 : 502,
      (delai ? "Intervals.icu ne répond pas." : "Intervals.icu est injoignable : vérifie ta connexion internet.") +
        // Une écriture sans réponse a pu aboutir : recommencer à l'aveugle créerait un doublon.
        (lecture ? " Réessaie dans un moment." : " La modification a peut-être été enregistrée : actualise et vérifie avant de recommencer.")
    );
  }
  let data = null;
  try { data = JSON.parse(text); } catch { /* vide ou pas du JSON : data reste null */ }
  // Une lecture vide ou illisible ne doit pas passer pour « aucune donnée » (une douleur signalée serait ignorée).
  if (lecture && res.ok && data === null) {
    throw erreur(502, "Réponse illisible d'Intervals.icu : réessaie dans un moment.");
  }
  return { status: res.status, data, retryAfter: res.headers.get("retry-after") };
}

// Message clair quand Intervals.icu refuse la demande ; null sinon.
function refus(r) {
  if (r.status === 429) {
    const s = Number(r.retryAfter); // parfois absent, parfois une date
    return `Trop de requêtes vers Intervals.icu, réessaie dans ${s > 0 ? `${s} s` : "quelques minutes"}`;
  }
  if (r.status === 401 || r.status === 403) return "Intervals.icu refuse la clé API : vérifie le fichier .env";
  return null;
}

// Pour le coach : une lecture refusée devient une erreur claire, au lieu d'un simple code.
async function intervalsCoach(method, apiPath, body) {
  const r = await intervals(method, apiPath, body);
  if (method === "GET" && refus(r)) throw erreur(r.status, refus(r));
  return r;
}

// ---------- Validation des entrées ----------

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function scale14(v) {
  // échelles Intervals : 1 à 4, ou -1 pour effacer ; une valeur vide ou nulle est ignorée, elle n'efface rien
  if (v === null || v === "" || v === undefined) return undefined;
  const n = Number(v);
  if (n === -1) return -1;
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error("Valeur hors échelle 1-4");
  return n;
}

// Un texte trop long est refusé : coupé en silence, le coureur en perdrait la fin sans le savoir.
function texteBorne(v, max, quoi) {
  const t = String(v || "");
  if (t.length > max) throw new Error(`${quoi} trop long : ${max} caractères au plus`);
  return t;
}

function requireDates(q) {
  const oldest = q.get("oldest");
  const newest = q.get("newest");
  if (!fiche.dateValide(oldest) || !fiche.dateValide(newest)) {
    throw new Error("Paramètres oldest/newest attendus au format AAAA-MM-JJ");
  }
  return `oldest=${oldest}&newest=${newest}`;
}

// Effort, sensation et commentaire d'une sortie : enregistrés, ou transmis au coach avec une question
function ressentiSortie(body) {
  const payload = {};
  if (body.icu_rpe !== undefined) {
    const r = Number(body.icu_rpe);
    if (!Number.isInteger(r) || r < 1 || r > 10) throw new Error("Effort perçu : 1 à 10");
    payload.icu_rpe = r;
  }
  if (body.feel !== undefined) {
    const f = Number(body.feel);
    if (!Number.isInteger(f) || f < 1 || f > 5) throw new Error("Sensation : 1 à 5");
    payload.feel = f;
  }
  if (typeof body.description === "string") payload.description = texteBorne(body.description, 4000, "Commentaire"); // vide : effacé
  return payload;
}

function workoutBody(b) {
  if (!b || typeof b !== "object") throw new Error("Corps de requête manquant");
  if (!fiche.dateValide(b.date)) throw new Error("Date invalide");
  const name = String(b.name || "").trim().slice(0, 120);
  const description = texteBorne(b.description, 8000, "Déroulé");
  if (!name) throw new Error("Nom de séance obligatoire");
  return {
    category: "WORKOUT",
    type: "Run",
    name,
    description,
    start_date_local: `${b.date}T00:00:00`,
  };
}

// ---------- Routes autorisées (liste blanche) ----------
// Chaque route locale correspond à un seul appel Intervals, jamais de relais générique.

const routes = [
  ["GET", /^\/api\/athlete$/, () => intervals("GET", "/athlete/0")],

  ["GET", /^\/api\/sport-settings$/, () => intervals("GET", "/athlete/0/sport-settings/Run")],

  [
    "PUT",
    /^\/api\/sport-settings$/,
    (m, q, body) => {
      const tp = Number(body && body.threshold_pace);
      if (!(tp > 1 && tp < 8)) throw new Error("Allure seuil invalide (m/s attendus)");
      return intervals("PUT", "/athlete/0/sport-settings/Run", { threshold_pace: tp });
    },
  ],

  // Le commentaire d'une sortie est lu avec la règle du coach, comme celui du ressenti (voir /api/wellness).
  [
    "GET",
    /^\/api\/activities$/,
    async (m, q) => {
      const r = await intervals("GET", `/athlete/0/activities?${requireDates(q)}`);
      if (Array.isArray(r.data)) r.data = r.data.map((a) => ({ ...a, douleur_commentaire: coach.signaleDouleur(a.description) }));
      return r;
    },
  ],

  [
    "PUT",
    /^\/api\/activity\/([A-Za-z0-9_-]+)$/,
    (m, q, body) => {
      if (!ID_RE.test(m[1])) throw new Error("Identifiant invalide");
      const payload = ressentiSortie(body);
      if (!Object.keys(payload).length) throw new Error("Rien à enregistrer");
      return intervals("PUT", `/activity/${m[1]}`, payload);
    },
  ],

  // Discuter d'une sortie avec le coach : lecture seule, la réponse arrive au fil de l'eau
  [
    "POST",
    /^\/api\/activity\/([A-Za-z0-9_-]+)\/coach$/,
    (m, q, body) => {
      if (!ID_RE.test(m[1])) throw new Error("Identifiant invalide");
      const ressenti = ressentiSortie(body.ressenti || {});
      return { direct: (suivre) => coach.discuterSortie(intervalsCoach, m[1], { message: body.message, echanges: body.echanges, ressenti, suivre }) };
    },
  ],

  // Poser une question au coach sur une séance à venir : lecture seule aussi
  [
    "POST",
    /^\/api\/events\/(\d+)\/coach$/,
    (m, q, body) => ({ direct: (suivre) => coach.discuterPrevue(intervalsCoach, m[1], { message: body.message, echanges: body.echanges, suivre }) }),
  ],
  ["GET", /^\/api\/events$/, (m, q) => intervals("GET", `/athlete/0/events?${requireDates(q)}`)],

  ["POST", /^\/api\/events$/, (m, q, body) => intervals("POST", "/athlete/0/events", workoutBody(body))],

  [
    "DELETE",
    /^\/api\/events\/(\d+)$/,
    (m) => intervals("DELETE", `/athlete/0/events/${m[1]}`),
  ],

  // Le commentaire est lu avec la règle du coach : la page alerte dans les mêmes cas que lui.
  [
    "GET",
    /^\/api\/wellness$/,
    async (m, q) => {
      const r = await intervals("GET", `/athlete/0/wellness?${requireDates(q)}`);
      if (Array.isArray(r.data)) r.data = r.data.map((w) => ({ ...w, douleur_commentaire: coach.signaleDouleur(w.comments) }));
      return r;
    },
  ],

  [
    "PUT",
    /^\/api\/wellness\/(\d{4}-\d{2}-\d{2})$/,
    (m, q, body) => {
      if (!fiche.dateValide(m[1])) throw new Error("Date invalide");
      const payload = {};
      for (const k of ["fatigue", "soreness", "stress", "mood", "motivation", "injury", "sleepQuality"]) {
        const v = scale14(body[k]);
        if (v !== undefined) payload[k] = v;
      }
      if (typeof body.comments === "string") payload.comments = texteBorne(body.comments, 2000, "Commentaire");
      if (!Object.keys(payload).length) throw new Error("Rien à enregistrer");
      return intervals("PUT", `/athlete/0/wellness/${m[1]}`, payload);
    },
  ],

  // Fiche coureur : le questionnaire, lu et écrit dans coach-ia/coureur.md (fichier local, aucun appel à Intervals)
  ["GET", /^\/api\/fiche$/, () => ({ status: 200, data: fiche.etat() })],
  [
    "PUT",
    /^\/api\/fiche$/,
    (m, q, body) => {
      const p = (n) => String(n).padStart(2, "0");
      const d = new Date();
      return { status: 200, data: fiche.enregistrer(body, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`) };
    },
  ],

  // Coach IA : propose des ajustements (rien n'est modifié), puis applique ceux que tu as cochés.
  // Avec { direct: true }, la réflexion et la réponse de Claude arrivent au fil de l'eau (voir envoyerEnDirect).
  ["POST", /^\/api\/coach\/propose$/, async (m, q, body) => (body.direct === true
    ? { direct: (suivre) => coach.proposer(intervalsCoach, { suivre, modele: body.modele, effort: body.effort, suite: body.suite }) }
    : { status: 200, data: await coach.proposer(intervalsCoach, { modele: body.modele, effort: body.effort, suite: body.suite }) })],
  ["POST", /^\/api\/coach\/charger$/, async () => ({ status: 200, data: await coach.proposer(intervalsCoach, { mode: "fichier" }) })],

  [
    "POST",
    /^\/api\/coach\/apply$/,
    async (m, q, body) => {
      if (typeof body.id !== "string" || !Array.isArray(body.indices)) throw new Error("Sélection invalide");
      return { status: 200, data: await coach.appliquer(intervalsCoach, body.id, body.indices) };
    },
  ],
];

// ---------- Fichiers statiques ----------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, { error: "Interdit" });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: "Introuvable" });
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  });
}

function send(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

// Une ligne JSON par événement ; la dernière est { type: "fin", data } ou { type: "erreur", error }.
async function envoyerEnDirect(res, travail) {
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
  const envoyer = (o) => { if (!res.destroyed) res.write(JSON.stringify(o) + "\n"); }; // page fermée : plus rien à envoyer
  try { envoyer({ type: "fin", data: await travail(envoyer) }); } catch (e) { envoyer({ type: "erreur", error: e.message }); }
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 64 * 1024) reject(erreur(413, "Requête trop volumineuse")); // la suite est ignorée, sans être gardée
      else chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      let corps = null;
      try { corps = JSON.parse(raw); } catch { /* refusé ci-dessous */ }
      if (!corps || typeof corps !== "object" || Array.isArray(corps)) return reject(new Error("JSON invalide"));
      resolve(corps);
    });
    req.on("error", reject);
  });
}

// ---------- Serveur ----------

const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);

// Posées sur toutes les réponses : pas d'affichage dans la page d'un autre site (clics piégés), pas de lecture par lui.
const PROTECTIONS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
};

async function traiter(req, res) {
  for (const [nom, valeur] of Object.entries(PROTECTIONS)) res.setHeader(nom, valeur);

  // Protection : on ne répond qu'aux pages de l'application elle-même.
  // Empêche un site web ouvert dans ton navigateur d'agir sur ton compte via ce serveur.
  if (!ALLOWED_HOSTS.has(req.headers.host || "")) return send(res, 403, { error: "Hôte refusé" });

  let url;
  try { url = new URL(req.url, `http://${req.headers.host}`); } catch { return send(res, 400, { error: "Adresse invalide" }); }
  const isApi = url.pathname.startsWith("/api/");

  if (!isApi) {
    if (req.method !== "GET") return send(res, 405, { error: "Méthode non autorisée" });
    return serveStatic(req, res, url.pathname);
  }

  // Écriture : l'origine est obligatoire. Lecture : le navigateur ne l'envoie pas toujours, mais il dit si la demande
  // vient d'un autre site (Sec-Fetch-Site), qui pourrait sinon épuiser les appels permis par Intervals.icu.
  const origin = req.headers.origin;
  const provenance = req.headers["sec-fetch-site"] || "none";
  if ((req.method !== "GET" || origin) && !ALLOWED_ORIGINS.has(origin || "") || !["same-origin", "none"].includes(provenance)) {
    return send(res, 403, { error: "Origine refusée" });
  }
  if (req.method !== "GET" && req.method !== "DELETE" && !String(req.headers["content-type"] || "").includes("application/json")) {
    return send(res, 415, { error: "JSON attendu" });
  }

  for (const [method, re, handler] of routes) {
    if (req.method !== method) continue;
    const m = url.pathname.match(re);
    if (!m) continue;
    try {
      const body = method === "GET" || method === "DELETE" ? {} : await readBody(req);
      const r = await handler(m, url.searchParams, body);
      if (r.direct) return await envoyerEnDirect(res, r.direct);
      if (refus(r)) return send(res, r.status, { error: refus(r) });
      if (r.status >= 400 && !(r.data && (r.data.error || r.data.message))) {
        return send(res, r.status, { error: `Intervals.icu a répondu une erreur (${r.status}) : réessaie dans un moment` });
      }
      return send(res, r.status, r.data ?? {});
    } catch (e) {
      if (e.statut === 413) res.setHeader("Connection", "close"); // n'attend pas la fin de l'envoi
      return send(res, e.statut || 400, { error: e.message });
    }
  }
  return send(res, 404, { error: "Route inconnue" });
}

const server = http.createServer((req, res) => {
  // Une erreur imprévue sur une demande ne doit jamais arrêter l'application.
  traiter(req, res).catch((e) => {
    console.error("[ERREUR]", e.message);
    if (res.headersSent) res.destroy();
    else send(res, 500, { error: "Erreur interne de l'application" });
  });
});

// Demandé par lancer.cmd : la page s'ouvre une fois le serveur prêt, sur le bon port.
function ouvrirNavigateur() {
  if (process.env.OUVRIR_NAVIGATEUR !== "1") return;
  spawn("cmd", ["/c", "start", "", ADRESSE], { stdio: "ignore", windowsHide: true }).on("error", () => {});
}

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(
      `\n[ERREUR] Le port ${PORT} est déjà utilisé : l'application est sans doute déjà lancée.\n` +
        `Ouvre ${ADRESSE}, ou ferme l'autre fenêtre puis relance.\n` +
        "Si c'est un autre programme, change PORT dans le fichier .env.\n"
    );
    ouvrirNavigateur();
  } else {
    console.error(`\n[ERREUR] Impossible de lancer l'application sur le port ${PORT} : ${e.message}\n`);
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`\nCoach Marathon est lancé : ${ADRESSE}`);
  console.log("Laisse cette fenêtre ouverte pendant que tu utilises l'application. Ctrl+C pour arrêter.\n");
  ouvrirNavigateur();
});
