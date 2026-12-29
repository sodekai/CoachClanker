// Tests du serveur local, de coach-cli.js, de fiche.js et de lancer.cmd : node test/serveur.test.js
// Aucun appel réel : une copie de l'application tourne dans un dossier temporaire, avec une fausse clé et un faux
// Intervals.icu (fetch remplacé). Rien n'est lu ni écrit dans coach-ia/. Toutes les données sont fictives.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");

const RACINE = path.join(__dirname, "..");
const PORT = 8895;
const CLE = "cle-fictive-de-test";
const APP = fs.mkdtempSync(path.join(os.tmpdir(), "coach marathon é "));
for (const f of fs.readdirSync(RACINE)) {
  if (/\.(js|cmd)$/.test(f)) fs.copyFileSync(path.join(RACINE, f), path.join(APP, f));
}
for (const d of ["public", "setup"]) fs.cpSync(path.join(RACINE, d), path.join(APP, d), { recursive: true });

// ---------- Faux Intervals.icu ----------

const SCENARIO = path.join(APP, "scenario.json");
const APPELS = path.join(APP, "appels.log");
const FAUX = path.join(APP, "faux-intervals.js");
fs.writeFileSync(FAUX, `
const fs = require("node:fs");
const vrai = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = (ms) => vrai(Math.min(ms, 200)); // délais raccourcis pour les tests
globalThis.fetch = async (url, o = {}) => {
  const s = JSON.parse(fs.readFileSync(${JSON.stringify(SCENARIO)}, "utf8"));
  const method = o.method || "GET";
  const chemin = String(url).replace("https://intervals.icu/api/v1", "");
  fs.appendFileSync(${JSON.stringify(APPELS)}, method + " " + chemin + " " + (o.body || "") + "\\n");
  const panne = Object.entries(s.pannes || {}).find(([k]) => (method + " " + chemin).includes(k));
  if (panne) {
    const p = panne[1];
    if (p === "reseau") throw new TypeError("fetch failed");
    if (p === "muet") return new Promise((_, non) => {
      const garde = setTimeout(() => {}, 3000);
      if (o.signal) o.signal.addEventListener("abort", () => { clearTimeout(garde); non(o.signal.reason); });
    });
    return new Response(p.corps ?? "", { status: p.statut, headers: p.entetes || {} });
  }
  const json = (x) => new Response(JSON.stringify(x), { status: 200 });
  if (method !== "GET") return json({ id: 99 });
  if (chemin.includes("/activities")) return json(s.activities || []);
  if (chemin.includes("/wellness")) return json(s.wellness || []);
  if (chemin.includes("/events")) return json(s.events || []);
  return json({});
};`);
const scenario = (s = {}) => { fs.writeFileSync(SCENARIO, JSON.stringify(s)); fs.writeFileSync(APPELS, ""); };
const appels = () => fs.readFileSync(APPELS, "utf8").split("\n").filter(Boolean);
const HTML = "<html>maintenance</html>";

// Un faux Claude qui se ferme aussitôt, sans lire les données envoyées
const FAUX_CLAUDE = process.platform === "win32" ? path.join(process.env.SystemRoot, "System32", "hostname.exe") : "/bin/true";

// Environnement des processus : ni la vraie clé, ni Claude, ni ouverture du navigateur
const ENV = { ...process.env, INTERVALS_API_KEY: CLE, PORT: String(PORT), CLAUDE_BIN: FAUX_CLAUDE, TEMP: APP, TMP: APP, TMPDIR: APP };
delete ENV.OUVRIR_NAVIGATEUR;
delete ENV.NODE_OPTIONS;
const lancer = (args, env = {}) => spawnSync(process.execPath, ["--require", FAUX, ...args], { cwd: APP, env: { ...ENV, ...env }, encoding: "utf8", timeout: 20000 });

// ---------- Serveur ----------

let serveur = null;
let journal = "";
function demarrer() {
  return new Promise((resolve, reject) => {
    journal = "";
    serveur = spawn(process.execPath, ["--require", FAUX, "server.js"], { cwd: APP, env: ENV });
    const lire = (d) => { journal += d; if (/est lancé/.test(journal)) resolve(); };
    serveur.stdout.on("data", lire);
    serveur.stderr.on("data", lire);
    serveur.on("exit", (code) => { serveur = null; reject(new Error(`serveur arrêté (${code}) : ${journal}`)); });
  });
}

// Requête brute : fetch normaliserait les adresses et interdirait l'en-tête Host
function appel(method, chemin, { corps, entetes = {}, origine = true } = {}) {
  return new Promise((resolve, reject) => {
    const texte = corps === undefined ? undefined : typeof corps === "string" ? corps : JSON.stringify(corps);
    const headers = {
      ...(origine && method !== "GET" ? { Origin: `http://127.0.0.1:${PORT}` } : {}),
      ...(texte !== undefined ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(texte) } : {}),
      ...entetes,
    };
    const req = http.request({ host: "127.0.0.1", port: PORT, method, path: chemin, headers, agent: false, timeout: 5000 }, (res) => {
      let t = "";
      res.on("data", (d) => { t += d; });
      res.on("end", () => { let json = null; try { json = JSON.parse(t); } catch { /* pas du JSON */ } resolve({ statut: res.statusCode, entetes: res.headers, texte: t, json }); });
    });
    req.on("timeout", () => req.destroy(new Error("pas de réponse en 5 s")));
    req.on("error", reject);
    req.end(texte);
  });
}

const tests = [];
const test = (nom, f) => tests.push([nom, f]);

test("une adresse illisible n'arrête pas le serveur", async () => {
  scenario();
  const r = await appel("GET", "//");
  assert.equal(r.statut, 400);
  assert.equal((await appel("GET", "/")).statut, 200);
});

test("un autre site ne peut ni lire, ni écrire, ni encadrer l'application", async () => {
  scenario();
  const lecture = "/api/wellness?oldest=2027-01-01&newest=2027-01-02";
  assert.equal((await appel("GET", lecture, { entetes: { Host: `pirate.example:${PORT}` } })).statut, 403);
  assert.equal((await appel("GET", lecture, { entetes: { "Sec-Fetch-Site": "cross-site" } })).statut, 403);
  assert.equal((await appel("GET", lecture, { entetes: { "Sec-Fetch-Site": "same-site" } })).statut, 403, "une autre application locale");
  assert.equal((await appel("GET", lecture, { entetes: { Origin: "https://pirate.example" } })).statut, 403);
  for (const Origin of ["https://pirate.example", "null", "http://127.0.0.1:3000"]) {
    assert.equal((await appel("DELETE", "/api/events/12", { origine: false, entetes: { Origin } })).statut, 403);
  }
  assert.equal((await appel("DELETE", "/api/events/12", { origine: false })).statut, 403, "écriture sans Origin");
  assert.equal((await appel("POST", "/api/events", { corps: "{}", entetes: { "Content-Type": "text/plain" } })).statut, 415);
  assert.deepEqual(appels(), [], "rien ne doit partir vers Intervals.icu");
  // L'application elle-même, et une adresse tapée à la main, passent
  for (const s of ["same-origin", "none"]) assert.equal((await appel("GET", lecture, { entetes: { "Sec-Fetch-Site": s } })).statut, 200);
  for (const p of ["/", lecture]) {
    const { entetes } = await appel("GET", p);
    assert.equal(entetes["x-frame-options"], "DENY");
    assert.equal(entetes["x-content-type-options"], "nosniff");
  }
});

test("aucun fichier hors de public/ n'est servi", async () => {
  fs.writeFileSync(path.join(APP, ".env"), "SECRET=fictif\n");
  for (const p of ["/../.env", "/..%2f.env", "/..%5c.env", "/..\\.env", "/%2e%2e/.env", "/%252e%252e/.env", "/index.html%00", "/....//.env", "/C:/Windows/win.ini"]) {
    const r = await appel("GET", p);
    assert.ok([400, 403, 404].includes(r.statut), `${p} : ${r.statut}`);
    assert.ok(!r.texte.includes("fictif"), p);
  }
});

test("pannes d'Intervals.icu : message clair en français, jamais la clé", async () => {
  const lire = () => appel("GET", "/api/events?oldest=2027-01-01&newest=2027-01-02");
  const cas = [
    ["reseau", 502, /injoignable.*connexion/],
    ["muet", 504, /ne répond pas/],
    [{ statut: 200, corps: HTML }, 502, /illisible/],
    [{ statut: 200, corps: "" }, 502, /illisible/],
    [{ statut: 200, corps: "null" }, 502, /illisible/],
    [{ statut: 502, corps: HTML }, 502, /Intervals\.icu.*502/],
    [{ statut: 401, corps: "{}" }, 401, /clé API.*\.env/],
    [{ statut: 429, entetes: { "retry-after": "30" } }, 429, /dans 30 s/],
    [{ statut: 429, entetes: { "retry-after": "Wed, 01 Dec 2027 10:00:00 GMT" } }, 429, /dans quelques minutes/],
    [{ statut: 422, corps: '{"error":"motif précis"}' }, 422, /motif précis/],
  ];
  for (const [panne, statut, message] of cas) {
    scenario({ pannes: { "GET /athlete/0/events": panne } });
    const r = await lire();
    const nom = JSON.stringify(panne);
    assert.equal(r.statut, statut, nom);
    assert.match(r.json.error, message, nom);
    assert.ok(!r.texte.includes(CLE) && !r.texte.includes(Buffer.from("API_KEY:" + CLE).toString("base64")), nom);
  }
  // Même clarté dans l'onglet Coach IA
  scenario({ pannes: { "/athlete/0/": { statut: 401, corps: "{}" } } });
  assert.match((await appel("POST", "/api/coach/charger", { corps: {} })).json.error, /clé API/);
});

test("écriture sans réponse : prévenir du doublon ; suppression réussie sans JSON : pas un échec", async () => {
  const seance = { date: "2027-03-02", name: "Footing", description: "- 30m footing" };
  for (const panne of ["muet", "reseau"]) {
    scenario({ pannes: { "POST /athlete/0/events": panne } });
    const r = await appel("POST", "/api/events", { corps: seance });
    assert.match(r.json.error, /peut-être.*avant de recommencer/);
  }
  scenario({ pannes: { "DELETE /athlete/0/events/12": { statut: 200, corps: "" }, "DELETE /athlete/0/events/13": { statut: 200, corps: "ok" } } });
  assert.equal((await appel("DELETE", "/api/events/12")).statut, 200);
  assert.equal((await appel("DELETE", "/api/events/13")).statut, 200);
});

test("dates impossibles et valeurs invalides refusées avant tout appel", async () => {
  scenario();
  const refus = [
    ["POST", "/api/events", { date: "2027-02-30", name: "Footing", description: "- 30m" }, /Date/],
    ["POST", "/api/events", { date: "2027-13-01", name: "Footing", description: "- 30m" }, /Date/],
    ["POST", "/api/events", { date: "2027-03-02", name: "Footing", description: "x".repeat(8001) }, /8000/],
    ["GET", "/api/events?oldest=2027-02-30&newest=2027-03-02", undefined, /AAAA-MM-JJ/],
    ["PUT", "/api/wellness/2027-02-30", { fatigue: 2 }, /Date/],
    ["PUT", "/api/wellness/2027-02-03", { fatigue: 5 }, /1-4/],
    ["PUT", "/api/wellness/2027-02-03", { fatigue: null }, /Rien/],
    ["PUT", "/api/wellness/2027-02-03", { comments: "x".repeat(2001) }, /2000/],
    ["PUT", "/api/activity/i12", { icu_rpe: null }, /1 à 10/],
  ];
  for (const [m, p, corps, message] of refus) {
    const r = await appel(m, p, { corps });
    assert.equal(r.statut, 400, `${m} ${p}`);
    assert.match(r.json.error, message);
  }
  assert.deepEqual(appels(), []);
  assert.equal((await appel("POST", "/api/events", { corps: { date: "2028-02-29", name: "Footing", description: "- 30m" } })).statut, 200);
  assert.equal((await appel("PUT", "/api/wellness/2027-02-03", { corps: { fatigue: 2, injury: -1, mood: null } })).statut, 200);
  assert.match(appels()[1], /\{"fatigue":2,"injury":-1\}$/, "null n'efface rien, -1 efface");
});

test("corps reçu : null, tableau et corps trop gros donnent un message clair", async () => {
  scenario();
  for (const corps of ["null", "[]", "\"x\"", "{"]) {
    const r = await appel("PUT", "/api/wellness/2027-02-03", { corps });
    assert.equal(r.statut, 400);
    assert.match(r.json.error, /JSON/);
  }
  const gros = await appel("PUT", "/api/fiche", { corps: { reponses: { 1: { texte: "x".repeat(300 * 1024) } } } });
  assert.equal(gros.statut, 413);
  assert.match(gros.json.error, /volumineuse/);
});

test("ressenti lu : la douleur écrite en commentaire est signalée à la page, avec la règle du coach", async () => {
  scenario({ wellness: [{ id: "2027-01-01", comments: "genou sensible" }, { id: "2027-01-02", comments: "belle côte raide" }, { id: "2027-01-03" }] });
  const r = await appel("GET", "/api/wellness?oldest=2027-01-01&newest=2027-01-03");
  assert.deepEqual(r.json.map((w) => w.douleur_commentaire), [true, false, false]);
});

test("sortie : commentaire enregistré, effacé, refusé s'il est trop long ; la douleur est signalée à la page", async () => {
  scenario({ activities: [{ id: "i1", description: "mollet douloureux" }, { id: "i2", description: "très bien" }, { id: "i3" }] });
  const r = await appel("GET", "/api/activities?oldest=2027-01-01&newest=2027-01-03");
  assert.deepEqual(r.json.map((a) => a.douleur_commentaire), [true, false, false]);
  scenario();
  assert.equal((await appel("PUT", "/api/activity/i1", { corps: { description: "vent de face", feel: 2 } })).statut, 200);
  assert.equal((await appel("PUT", "/api/activity/i1", { corps: { description: "" } })).statut, 200);
  const long = await appel("PUT", "/api/activity/i1", { corps: { description: "a".repeat(4001) } });
  assert.match(long.json.error, /trop long/);
  assert.deepEqual(appels(), ['PUT /activity/i1 {"feel":2,"description":"vent de face"}', 'PUT /activity/i1 {"description":""}']);
});

test("coach : une proposition mal formée ou sans analyse est refusée", async () => {
  scenario();
  for (const p of ["null", { analyse: "Bilan.", ajustements: [null] }, { analyse: " ", ajustements: [] }]) {
    ecrireProposition(p);
    const r = await appel("POST", "/api/coach/charger", { corps: {} });
    assert.equal(r.statut, 400);
    assert.match(r.json.error, /bon format/);
  }
});

test("coach : une proposition envoyée deux fois dans la sélection n'est appliquée qu'une fois", async () => {
  const j = aujourdhui();
  scenario({ events: [{ id: 5, category: "WORKOUT", type: "Run", name: "Footing", description: "- 40m footing", start_date_local: j + "T00:00:00" }] });
  ecrireProposition({ aujourdhui: j, analyse: "Bilan fictif.", ajustements: [{ action: "modifier", event_id: 5, date: j, type: "footing", nom: "Footing court", description: "- 20m footing", distance_km: 3, intensite: "facile", raison: "Alléger." }] });
  const p = (await appel("POST", "/api/coach/charger", { corps: {} })).json;
  const r = await appel("POST", "/api/coach/apply", { corps: { id: p.id, indices: [0, 0] } });
  assert.deepEqual(r.json.resultats.map((x) => x.ok), [true]);
  assert.equal(appels().filter((l) => l.startsWith("POST")).length, 1);
});

test("coach : Claude Code qui se ferme aussitôt n'arrête pas le serveur", async () => {
  // Beaucoup de texte à envoyer, pour que l'envoi soit coupé en route
  scenario({ wellness: Array.from({ length: 3000 }, () => ({ id: "2026-01-01", comments: "note fictive ".repeat(20) })) });
  const r = await appel("POST", "/api/coach/propose", { corps: {} });
  assert.match(r.json.error, /Claude Code a échoué/);
  assert.equal((await appel("GET", "/")).statut, 200);
});

test("coach en direct : les étapes arrivent d'abord, puis l'erreur claire en dernière ligne", async () => {
  scenario();
  const r = await appel("POST", "/api/coach/propose", { corps: { direct: true } });
  assert.match(r.entetes["content-type"], /ndjson/);
  const lignes = r.texte.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lignes[0].type, "etape");
  assert.equal(lignes.at(-1).type, "erreur");
  assert.match(lignes.at(-1).error, /Claude Code a échoué/);
});

test("discussion sur une sortie : lecture seule, ressenti vérifié, erreur claire", async () => {
  scenario();
  assert.match((await appel("POST", "/api/activity/i1/coach", { corps: { message: "Alors ?", ressenti: { feel: 9 } } })).json.error, /1 à 5/);
  assert.deepEqual(appels(), []);
  const r = await appel("POST", "/api/activity/i1/coach", { corps: { message: "Alors ?" } });
  assert.match(r.texte.trim().split("\n").at(-1), /"erreur".*introuvable/);
  assert.ok(appels().length > 0 && appels().every((l) => l.startsWith("GET ")));
});

test("question sur une séance à venir : lecture seule, erreur claire", async () => {
  scenario();
  assert.equal((await appel("POST", "/api/events/abc/coach", { corps: { message: "Alors ?" } })).statut, 404);
  assert.match((await appel("POST", "/api/events/12/coach", { corps: { message: " " } })).texte, /"erreur".*Écris ta question/);
  assert.deepEqual(appels(), []);
  const r = await appel("POST", "/api/events/12/coach", { corps: { message: "À quoi sert-elle ?" } });
  assert.match(r.texte.trim().split("\n").at(-1), /"erreur".*introuvable/);
  assert.ok(appels().length > 0 && appels().every((l) => l.startsWith("GET ")));
});

test("coach : modèle et effort, seulement ceux de la liste, la même sur la page", async () => {
  const c = require("../coach");
  const page = fs.readFileSync(path.join(RACINE, "public", "index.html"), "utf8");
  for (const [id, liste, defaut] of [["coach-modele", c.MODELES, c.MODELE_DEFAUT], ["coach-effort", c.EFFORTS, c.EFFORT_DEFAUT]]) {
    const select = page.match(new RegExp(`<select id="${id}">([^]*?)</select>`))[1];
    assert.deepEqual([...select.matchAll(/value="([^"]+)"/g)].map((m) => m[1]), liste);
    assert.equal(select.match(/value="([^"]+)" selected/)[1], defaut);
  }
  scenario();
  for (const corps of [{ modele: "--dangereux" }, { effort: "énorme" }, { modele: 3 }]) {
    const r = await appel("POST", "/api/coach/propose", { corps });
    assert.equal(r.statut, 400);
    assert.match(r.json.error, /inconnu/);
  }
  assert.equal(appels().length, 0, "refusé avant tout appel");
});

test("coach en direct : réflexion et réponse lues au fil de l'eau, même coupées au milieu d'une ligne", () => {
  const recus = [];
  const l = require("../coach").lecteurDirect((e) => recus.push(e));
  const ev = (event) => JSON.stringify({ type: "stream_event", event }) + "\n";
  const flux = "avertissement\n" + ev({ type: "content_block_start", content_block: { type: "thinking" } }) +
    ev({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Je compare." } }) +
    ev({ type: "content_block_delta", delta: { type: "signature_delta", signature: "x" } }) +
    ev({ type: "content_block_start", content_block: { type: "tool_use" } }) +
    ev({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json: "{\"analyse" } }) +
    JSON.stringify({ type: "result", structured_output: { analyse: "Bilan." } });
  for (let i = 0; i < flux.length; i += 7) l.lire(flux.slice(i, i + 7));
  assert.deepEqual(recus, [{ type: "reflexion", texte: "\n\n" }, { type: "reflexion", texte: "Je compare." }, { type: "reponse_debut" }, { type: "reponse", texte: "{\"analyse" }]);
  assert.equal(l.resultat().structured_output.analyse, "Bilan.");
});

test("fiche : un envoi sans réponses est refusé et n'efface rien", async () => {
  scenario();
  assert.equal((await appel("PUT", "/api/fiche", { corps: { reponses: { 12: { texte: "vacances fictives" } } } })).statut, 200);
  for (const corps of [undefined, {}, { reponses: null }, { reponses: [] }]) {
    const r = await appel("PUT", "/api/fiche", { corps, entetes: { "Content-Type": "application/json" } });
    assert.equal(r.statut, 400, JSON.stringify(corps));
  }
  assert.equal((await appel("GET", "/api/fiche")).json.reponses[12].texte, "vacances fictives");
});

test("démarrage : port déjà pris, port invalide, clé absente", () => {
  scenario();
  const pris = lancer(["server.js"]);
  assert.equal(pris.status, 1);
  assert.match(pris.stderr, new RegExp(`port ${PORT} est déjà utilisé`));
  assert.ok(!/at .*node:/.test(pris.stderr), "pas de trace technique");
  for (const port of ["abc", "99999"]) assert.match(lancer(["server.js"], { PORT: port }).stderr, /PORT.*invalide/);
  for (const cle of ["", "colle-ta-cle-ici"]) {
    const r = lancer(["server.js"], { INTERVALS_API_KEY: cle });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Clé API Intervals\.icu absente/);
  }
});

// ---------- coach-cli.js ----------

const IA = path.join(APP, "coach-ia");
const CHECK = path.join(IA, "check.md");
const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function ecrireProposition(p) {
  fs.mkdirSync(IA, { recursive: true });
  fs.writeFileSync(path.join(IA, "proposition.json"), typeof p === "string" ? p : JSON.stringify(p));
}
// Part toujours d'un ancien « pass » du jour : il ne doit survivre à aucune vérification ratée
function verifier(p, s = {}, env = {}) {
  scenario(s);
  ecrireProposition(p);
  fs.writeFileSync(CHECK, `pass\nproposition du ${aujourdhui()}\n`);
  const r = lancer(["coach-cli.js", "verifier"], env);
  const lignes = fs.readFileSync(CHECK, "utf8").split("\n");
  return { code: r.status, verdict: lignes[0], jour: lignes[1], sortie: r.stdout + r.stderr };
}
const seancePrevue = (id, nom = "Footing") => ({ id, category: "WORKOUT", type: "Run", name: nom, description: "- 40m footing", start_date_local: aujourdhui() + "T00:00:00" });
const ajustement = (action, event_id, extra = {}) => ({ action, event_id, date: aujourdhui(), type: "footing", nom: "Footing", description: "- 20m footing", distance_km: 3, intensite: "facile", raison: "Essai.", ...extra });
const prop = (ajustements, extra = {}) => ({ aujourdhui: aujourdhui(), analyse: "Bilan fictif.", ajustements, ...extra });

test("verifier : pass seulement pour une proposition du jour, complète et permise", () => {
  const events = [seancePrevue(5)];
  const ok = verifier(prop([ajustement("garder", 5)]), { events });
  assert.equal(ok.verdict, "pass", ok.sortie);
  assert.equal(ok.code, 0);
  assert.equal(ok.jour, `proposition du ${aujourdhui()}`);
  assert.equal(verifier(prop([])).verdict, "pass", "rien de prévu, rien à ajouter : un repos reste possible");

  const refus = {
    "autre jour": [prop([ajustement("garder", 5)], { aujourdhui: "2026-01-05" }), /préparée pour le 2026-01-05/],
    "jour absent": [prop([ajustement("garder", 5)], { aujourdhui: undefined }), /aujourdhui absent/],
    "sans ajustements": [{ aujourdhui: aujourdhui(), analyse: "Bilan." }, /format/],
    "sans analyse": [prop([ajustement("garder", 5)], { analyse: " " }), /format/],
    "ajustement null": [prop([null]), /format/],
    "vide": [prop([]), /vide/],
    "null": ["null", /format/],
    "illisible": ["{", /illisible/],
    "bloquée": [prop([ajustement("modifier", 5, { date: "2026-01-05" })]), /bloqué/],
  };
  for (const [nom, [p, message]] of Object.entries(refus)) {
    const r = verifier(p, { events });
    assert.match(r.verdict, /^fail: /, nom);
    assert.match(r.verdict, message, nom);
    assert.equal(r.code, 1, `${nom} : code de sortie`);
  }
});

test("verifier : clé absente ou panne en cours de route, l'ancien pass disparaît", () => {
  const p = prop([]);
  assert.match(verifier(p, {}, { INTERVALS_API_KEY: "" }).verdict, /^fail: .*[Cc]lé/);
  const cas = [["reseau", /injoignable/], ["muet", /ne répond pas/], [{ statut: 200, corps: HTML }, /illisible/], [{ statut: 200, corps: "" }, /illisible/], [{ statut: 200, corps: "null" }, /illisible/],
    [{ statut: 401, corps: "{}" }, /clé API/], [{ statut: 429 }, /Trop de requêtes/], [{ statut: 503, corps: HTML }, /503/]];
  for (const [panne, message] of cas) {
    const r = verifier(p, { pannes: { "/wellness": panne } }); // le ressenti manque : une douleur pourrait passer inaperçue
    assert.match(r.verdict, /^fail: /, JSON.stringify(panne));
    assert.match(r.verdict, message);
    assert.equal(r.code, 1);
    assert.ok(!r.sortie.includes(CLE));
  }
});

test("verifier : douleur signalée, seule une proposition de repos passe", () => {
  const s = { events: [seancePrevue(5), seancePrevue(6, "Test VMA")], wellness: [{ id: aujourdhui(), injury: 3 }] };
  const repos = ajustement("supprimer", 5, { type: "repos", description: "" });
  assert.equal(verifier(prop([repos, ajustement("garder", 6)]), s).verdict, "pass", "le test protégé est retiré par l'application elle-même");
  for (const a of [[ajustement("garder", 5)], [], [repos, ajustement("ajouter", 0)], [ajustement("modifier", 5)]]) {
    const r = verifier(prop(a), s);
    assert.match(r.verdict, /^fail: douleur/);
    assert.equal(r.code, 1);
  }
});

// ---------- fiche.js ----------

const fiche = require("../fiche");
const coach = require("../coach");
const QS = fiche.etat({ fiche: path.join(APP, "absente.md") }).questions;
const FICHIER = path.join(APP, "coureur-essai.md");
const libre = QS.find((q) => !q.champs.length && !q.facultatif); // une question en texte libre
const enregistrer = (reponses) => fiche.enregistrer({ reponses }, "2027-01-05", { fiche: FICHIER });
const lire = () => fs.readFileSync(FICHIER, "utf8");

test("fiche : aller-retour des réponses piégeuses", () => {
  for (const t of ["a : b | c", "---", "## Niveau", "- Q1. faux → piège", "- VMA : 99 km/h", "🏃‍♂️ élan", "`code` $& $1", "x".repeat(600)]) {
    fs.rmSync(FICHIER, { force: true });
    enregistrer({ [libre.n]: { texte: t } });
    const e = enregistrer({ [libre.n]: { texte: t } });
    assert.deepEqual(e.reponses, { [libre.n]: { champs: [], texte: t } });
  }
  const e = enregistrer({ [libre.n]: { texte: `un\r\n${fiche.FIN}\r\ndeux` } });
  assert.equal(e.reponses[libre.n].texte, "un questionnaire:fin deux");
});

test("fiche : une réponse trop longue est refusée, pas coupée en silence", () => {
  enregistrer({ [libre.n]: { texte: "courte" } });
  const avant = lire();
  assert.throws(() => enregistrer({ [libre.n]: { texte: "x".repeat(601) } }), new RegExp(`^Error: Question ${libre.n}.*600`));
  assert.equal(lire(), avant);
});

test("fiche : date impossible refusée", () => {
  const q = QS.find((x) => x.champs.some((c) => c.type === "date_course"));
  const avec = (d) => ({ [q.n]: { champs: q.champs.map((c) => (c.type === "date_course" ? d : "")) } });
  for (const d of ["2027-02-30", "2027-13-01"]) assert.throws(() => enregistrer(avec(d)), /AAAA-MM-JJ/);
  assert.equal(enregistrer(avec("2028-02-29")).date_course, "2028-02-29");
});

test("fiche : l'objectif donne la course, le temps visé et l'allure à tenir", () => {
  const q = QS.find((x) => x.champs.some((c) => c.type === "date_course"));
  const avec = (v) => enregistrer({ [q.n]: { champs: q.champs.map((c) => v[c.label] || "") } }).objectif;
  assert.equal(avec({}), null);
  assert.deepEqual(avec({ Course: "Marathon de Test", Distance: "marathon", "Date de la course": "2028-02-27", "Temps visé": "3:45" }),
    { course: "Marathon de Test", distance: "marathon", date: "2028-02-27", temps: "3:45", allure_s: 319 });
  assert.equal(avec({ Course: "Course X", Distance: "autre", "Temps visé": "2:00" }).allure_s, null, "distance inconnue : pas d'allure inventée");
});

test("fiche illisible (verrouillée) : jamais prise pour une fiche absente", () => {
  const dossier = path.join(APP, "verrouillee.md");
  fs.mkdirSync(dossier); // lire un dossier échoue, comme un fichier verrouillé
  assert.throws(() => fiche.etat({ fiche: dossier }), /Impossible de lire ta fiche/);
  assert.throws(() => fiche.enregistrer({ reponses: {} }, "2027-01-05", { fiche: dossier }), /Impossible de lire ta fiche/);
});

test("fiche : écriture interrompue, l'ancienne fiche reste entière", () => {
  enregistrer({ [libre.n]: { texte: "précieux" } });
  const avant = lire();
  const { writeFileSync, renameSync } = fs;
  const coupure = () => { throw Object.assign(new Error("EBUSY"), { code: "EBUSY" }); };
  try {
    fs.writeFileSync = (f, t) => { writeFileSync(f, String(t).slice(0, 20)); coupure(); };
    assert.throws(() => enregistrer({ [libre.n]: { texte: "nouveau" } }), /Impossible d'enregistrer ta fiche/);
    fs.writeFileSync = writeFileSync;
    fs.renameSync = coupure;
    assert.throws(() => enregistrer({ [libre.n]: { texte: "nouveau" } }), /Impossible d'enregistrer ta fiche/);
  } finally { Object.assign(fs, { writeFileSync, renameSync }); }
  assert.equal(lire(), avant);
  assert.deepEqual(fs.readdirSync(APP).filter((f) => f.startsWith("coureur-essai") && f !== "coureur-essai.md"), []);
});

test("fiche : marque UTF-8 du Bloc-notes et fins de ligne Windows", () => {
  fs.writeFileSync(FICHIER, "\uFEFF---\r\nstatus: à compléter\r\ndate_course: 2027-11-14\r\nautre: garde\r\n---\r\n# Fiche\r\n\r\nNote.\r\n");
  assert.equal(fiche.etat({ fiche: FICHIER }).date_course, "2027-11-14");
  enregistrer({ [libre.n]: { texte: "a" } }); // la date n'est plus envoyée : elle est effacée
  assert.equal(coach.lireDateCourse(FICHIER), null, "l'ancienne date ne doit pas rester dans le corps");
  assert.equal(lire().match(/^status:/gm).length, 1);
  assert.ok(lire().includes("autre: garde") && lire().includes("Note."));
  assert.ok(!/[^\r]\n/.test(lire()), "fins de ligne Windows gardées");
});

test("fiche : une note ajoutée à la main dans le bloc est gardée, hors du bloc", () => {
  fs.rmSync(FICHIER, { force: true });
  enregistrer({ [libre.n]: { texte: "a" } });
  fs.writeFileSync(FICHIER, lire().replace(fiche.FIN, `  - Note du coach : à garder\nEt ceci.\n${fiche.FIN}`));
  for (let i = 0; i < 2; i++) enregistrer({ [libre.n]: { texte: "b" } });
  assert.equal(lire().split("Note du coach : à garder").length, 2);
  assert.equal(lire().split("Et ceci.").length, 2);
  assert.equal(fiche.etat({ fiche: FICHIER }).reponses[libre.n].texte, "b");
});

test("fiche : repère manquant ou en double, les réponses se lisent et rien n'est écrasé", () => {
  fs.rmSync(FICHIER, { force: true });
  enregistrer({ [libre.n]: { texte: "précieux" } });
  const saine = lire();
  const abimees = [
    saine.replace(fiche.FIN, "Note à la main."),
    saine.replace(fiche.DEBUT, "Note à la main."),
    saine.replace(fiche.DEBUT, `${fiche.FIN}\n${fiche.DEBUT}`),
    saine.replace(fiche.FIN, `${fiche.FIN}\n${fiche.DEBUT}\n${fiche.FIN}`),
  ];
  for (const t of abimees) {
    fs.writeFileSync(FICHIER, t);
    const e = fiche.etat({ fiche: FICHIER });
    assert.equal(e.reponses[libre.n]?.texte, "précieux");
    assert.throws(() => enregistrer(e.reponses), new RegExp(`abîmée.*${libre.section}`));
    assert.equal(lire(), t);
  }
});

// ---------- lancer.cmd (Windows) ----------

if (process.platform === "win32") {
  test("lancer.cmd : .env absent, Node absent ou trop ancien, version acceptée", () => {
    const bin = path.join(APP, "faux node");
    fs.mkdirSync(bin);
    const systeme = path.join(process.env.SystemRoot, "System32");
    const cmd = (PATH) => {
      const env = { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT, PATH };
      return spawnSync(path.join(systeme, "cmd.exe"), ["/d", "/c", "lancer.cmd"], { cwd: APP, env, encoding: "utf8", input: "\r\n", timeout: 10000 }).stdout;
    };
    const avecVersion = (v) => {
      fs.writeFileSync(path.join(bin, "node.cmd"), `@echo off\r\nif "%~1"=="-v" (echo ${v}) else (echo LANCE %* navigateur=%OUVRIR_NAVIGATEUR%)\r\n`);
      return cmd(`${bin};${systeme}`);
    };
    fs.rmSync(path.join(APP, ".env"), { force: true });
    assert.match(avecVersion("v24.1.0"), /\.env est absent/);
    fs.writeFileSync(path.join(APP, ".env"), "INTERVALS_API_KEY=fictive\n");
    assert.match(cmd(systeme), /Node\.js est introuvable/);
    for (const v of ["v18.20.0", "v20.5.1"]) {
      const t = avecVersion(v);
      assert.match(t, /trop ancienne/, v);
      assert.ok(!t.includes("LANCE"), v);
    }
    for (const v of ["v20.6.0", "v22.0.0", "v24.19.0"]) assert.match(avecVersion(v), /LANCE --env-file.*server\.js navigateur=1/, v);
  });
}

(async () => {
  let echecs = 0;
  for (const [nom, f] of tests) {
    try {
      if (!serveur) await demarrer();
      await f();
      console.log("ok   ", nom);
    } catch (e) {
      echecs++;
      console.error("ÉCHEC", nom, "\n     ", String(e.message).slice(0, 400).replace(/\n/g, "\n      "));
    }
  }
  if (serveur) await new Promise((fin) => { serveur.removeAllListeners("exit"); serveur.once("exit", fin); serveur.kill(); });
  fs.rmSync(APP, { recursive: true, force: true, maxRetries: 5 });
  console.log(echecs ? `\n${echecs} test(s) en échec sur ${tests.length}.` : `\n${tests.length} tests réussis.`);
  process.exitCode = echecs ? 1 : 0;
})();
