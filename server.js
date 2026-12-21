// Coach Marathon - serveur local
// Rôle : servir l'interface (dossier public/) et relayer vers l'API Intervals.icu
// en ajoutant la clé API. La clé reste ici, côté serveur : le navigateur ne la voit jamais.
//
// Lancement : node --env-file=.env server.js   (ou double-clic sur lancer.cmd)

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const coach = require("./coach");
const fiche = require("./fiche");

const PORT = Number(process.env.PORT || 8787);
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

const AUTH = "Basic " + Buffer.from("API_KEY:" + API_KEY).toString("base64");

// ---------- Appels à Intervals.icu ----------

async function intervals(method, apiPath, body) {
  const res = await fetch(API_BASE + apiPath, {
    method,
    headers: {
      Authorization: AUTH,
      Accept: "application/json",
      "User-Agent": "coach-marathon/0.1 (usage personnel)",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data, retryAfter: res.headers.get("retry-after") };
}

// ---------- Validation des entrées ----------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function scale14(v) {
  // échelles Intervals : 1 à 4, null pour effacer (l'API efface avec -1)
  if (v === null || v === "" || v === undefined) return undefined;
  const n = Number(v);
  if (n === -1) return -1;
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error("Valeur hors échelle 1-4");
  return n;
}

function requireDates(q) {
  const oldest = q.get("oldest");
  const newest = q.get("newest");
  if (!DATE_RE.test(oldest || "") || !DATE_RE.test(newest || "")) {
    throw new Error("Paramètres oldest/newest attendus au format AAAA-MM-JJ");
  }
  return `oldest=${oldest}&newest=${newest}`;
}

function workoutBody(b) {
  if (!b || typeof b !== "object") throw new Error("Corps de requête manquant");
  if (!DATE_RE.test(b.date || "")) throw new Error("Date invalide");
  const name = String(b.name || "").trim().slice(0, 120);
  const description = String(b.description || "").slice(0, 8000);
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

  ["GET", /^\/api\/activities$/, (m, q) => intervals("GET", `/athlete/0/activities?${requireDates(q)}`)],

  [
    "PUT",
    /^\/api\/activity\/([A-Za-z0-9_-]+)$/,
    (m, q, body) => {
      if (!ID_RE.test(m[1])) throw new Error("Identifiant invalide");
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
      if (!Object.keys(payload).length) throw new Error("Rien à enregistrer");
      return intervals("PUT", `/activity/${m[1]}`, payload);
    },
  ],

  ["GET", /^\/api\/events$/, (m, q) => intervals("GET", `/athlete/0/events?${requireDates(q)}`)],

  ["POST", /^\/api\/events$/, (m, q, body) => intervals("POST", "/athlete/0/events", workoutBody(body))],

  [
    "DELETE",
    /^\/api\/events\/(\d+)$/,
    (m) => intervals("DELETE", `/athlete/0/events/${m[1]}`),
  ],

  ["GET", /^\/api\/wellness$/, (m, q) => intervals("GET", `/athlete/0/wellness?${requireDates(q)}`)],

  [
    "PUT",
    /^\/api\/wellness\/(\d{4}-\d{2}-\d{2})$/,
    (m, q, body) => {
      const payload = {};
      for (const k of ["fatigue", "soreness", "stress", "mood", "motivation", "injury", "sleepQuality"]) {
        const v = scale14(body[k]);
        if (v !== undefined) payload[k] = v;
      }
      if (typeof body.comments === "string") payload.comments = body.comments.slice(0, 2000);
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
  ["POST", /^\/api\/coach\/propose$/, async () => ({ status: 200, data: await coach.proposer(intervals) })],
  ["POST", /^\/api\/coach\/charger$/, async () => ({ status: 200, data: await coach.proposer(intervals, { mode: "fichier" }) })],

  [
    "POST",
    /^\/api\/coach\/apply$/,
    async (m, q, body) => {
      if (typeof body.id !== "string" || !Array.isArray(body.indices)) throw new Error("Sélection invalide");
      return { status: 200, data: await coach.appliquer(intervals, body.id, body.indices) };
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
      "X-Content-Type-Options": "nosniff",
    });
    res.end(buf);
  });
}

function send(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 64 * 1024) {
        reject(new Error("Requête trop volumineuse"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("JSON invalide"));
      }
    });
    req.on("error", reject);
  });
}

// ---------- Serveur ----------

const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);

const server = http.createServer(async (req, res) => {
  // Protection : on ne répond qu'aux pages de l'application elle-même.
  // Empêche un site web ouvert dans ton navigateur d'agir sur ton compte via ce serveur.
  if (!ALLOWED_HOSTS.has(req.headers.host || "")) return send(res, 403, { error: "Hôte refusé" });

  const url = new URL(req.url, `http://${req.headers.host}`);
  const isApi = url.pathname.startsWith("/api/");

  if (!isApi) {
    if (req.method !== "GET") return send(res, 405, { error: "Méthode non autorisée" });
    return serveStatic(req, res, url.pathname);
  }

  const origin = req.headers.origin;
  if (req.method !== "GET" && !ALLOWED_ORIGINS.has(origin || "")) {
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
      if (r.status === 429) {
        return send(res, 429, { error: `Trop de requêtes vers Intervals.icu, réessaie dans ${r.retryAfter || "quelques"} s` });
      }
      if (r.status === 401 || r.status === 403) {
        return send(res, r.status, { error: "Intervals.icu refuse la clé API : vérifie le fichier .env" });
      }
      return send(res, r.status, r.data ?? {});
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  return send(res, 404, { error: "Route inconnue" });
});

server.listen(PORT, HOST, () => {
  console.log(`\nCoach Marathon est lancé : http://127.0.0.1:${PORT}`);
  console.log("Laisse cette fenêtre ouverte pendant que tu utilises l'application. Ctrl+C pour arrêter.\n");
});
