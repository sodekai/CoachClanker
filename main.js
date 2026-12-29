// Coach Marathon - la fenêtre de l'application (Electron)
// Ouvre une vraie fenêtre Windows et y affiche public/ par une adresse interne, coach://app/, servie par api.js.
// Aucun navigateur, aucun serveur, aucun port : rien d'autre sur le PC ou le réseau ne peut joindre l'application.
//
// Lancement : double-clic sur lancer.cmd   (ou npm start)

const path = require("node:path");
const { app, BrowserWindow, Menu, dialog, protocol, session } = require("electron");

const ADRESSE = "coach://app/";
const FOND = "#f5f3ef";

let api = null;
let fenetre = null;
let fermeture = false;
let rouvrir = false;

// À déclarer avant que l'application soit prête : sans cela, fetch("/api/...") et les adresses relatives ne marchent pas.
protocol.registerSchemesAsPrivileged([
  { scheme: "coach", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

function charger() {
  try {
    process.loadEnvFile(path.join(__dirname, ".env"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e; // absent : api.js dit quoi faire
  }
  api = require("./api");
  delete process.env.INTERVALS_API_KEY; // api.js l'a lue : inutile de la transmettre à la fenêtre
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 420,
    minHeight: 500,
    title: "Coach Marathon",
    backgroundColor: FOND,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const page = fenetre.webContents;
  // La fenêtre n'affiche que l'application : ni autre site, ni fichier déposé dessus, ni nouvelle fenêtre.
  page.on("will-navigate", (e) => e.preventDefault());
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("context-menu", (_, { isEditable, selectionText }) => {
    const choix = [
      ...(isEditable ? [{ role: "cut", label: "Couper" }] : []),
      ...(isEditable || selectionText ? [{ role: "copy", label: "Copier" }] : []),
      ...(isEditable ? [{ role: "paste", label: "Coller" }] : []),
    ];
    if (choix.length) Menu.buildFromTemplate(choix).popup({ window: fenetre });
  });
  fenetre.on("closed", () => { fenetre = null; });
  fenetre.loadURL(ADRESSE);
}

// Menu masqué (touche Alt) : il garde surtout les raccourcis de zoom et d'édition.
const MENU = [
  {
    label: "Édition",
    submenu: [
      { role: "undo", label: "Annuler" }, { role: "redo", label: "Rétablir" }, { type: "separator" },
      { role: "cut", label: "Couper" }, { role: "copy", label: "Copier" }, { role: "paste", label: "Coller" },
      { role: "selectAll", label: "Tout sélectionner" },
    ],
  },
  {
    label: "Affichage",
    submenu: [
      { role: "zoomIn", label: "Agrandir", accelerator: "CmdOrCtrl+=" },
      { role: "zoomIn", label: "Agrandir", accelerator: "CmdOrCtrl+Plus", visible: false, acceleratorWorksWhenHidden: true },
      { role: "zoomOut", label: "Réduire" }, { role: "resetZoom", label: "Taille normale" }, { type: "separator" },
      { role: "togglefullscreen", label: "Plein écran" },
    ],
  },
];

async function demarrer() {
  await app.whenReady();
  protocol.handle("coach", (demande) => api.repondre(demande));
  // Micro, caméra, position, notifications : l'application n'en a pas besoin.
  session.defaultSession.setPermissionRequestHandler((page, permission, repondre) => repondre(false));
  Menu.setApplicationMenu(Menu.buildFromTemplate(MENU));
  creerFenetre();
}

app.setAppUserModelId("CoachMarathon");

if (!app.requestSingleInstanceLock()) {
  app.quit(); // déjà ouverte : l'autre fenêtre passe devant
} else {
  app.on("second-instance", () => {
    if (!fenetre) { rouvrir = fermeture; return; } // relancée pendant la fermeture
    if (fenetre.isMinimized()) fenetre.restore();
    fenetre.focus();
  });
  app.on("window-all-closed", async () => {
    fermeture = true;
    await api.terminer(); // un envoi commencé vers Intervals.icu va au bout
    if (rouvrir) app.relaunch();
    app.quit();
  });
  try {
    charger();
    demarrer();
  } catch (e) {
    dialog.showErrorBox("Coach Marathon", e.message);
    app.exit(1);
  }
}
