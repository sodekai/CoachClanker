// Vérifie les rayons _shared/seances/, _shared/methodes/ et _shared/semaines/ : chaque fiche porte tous ses
// libellés, avec une valeur permise (voir le CONTEXT.md de chaque rayon) ; chaque type de public/seances.js a sa
// fiche de séance ; chaque emprunt d'une fiche de méthode ou de semaine existe parmi les fiches de séances ;
// aucune semaine programmable ne dépasse le plafond de sorties de coach.js.
// Usage, depuis la racine du dépôt : node _tools/fiches.js   -> "pass", ou la liste des problèmes (code 1).
"use strict";
const fs = require("fs");
const path = require("path");

const RACINE = path.join(__dirname, "..");
const SEANCES = require(path.join(RACINE, "public", "seances.js"));
const IDS = new Set(SEANCES.map((s) => s.id));
const PREUVES = ["fort", "modere", "observation", "consensus", "aucune"];
const PHASES = ["foncier", "developpement", "specifique", "affutage"];
// Plafond de sorties par semaine, lu dans coach.js sans l'exécuter
const PLAFOND = Number((fs.readFileSync(path.join(RACINE, "coach.js"), "utf8").match(/MAX_SORTIES_SEMAINE\s*=\s*(\d+)/) || [])[1]);

const RAYONS = {
  seances: {
    libelles: ["type", "id", "title", "description", "famille", "intensite", "preuve", "phases", "programmable", "tags"],
    permis: {
      type: ["seance"],
      famille: ["endurance", "specifique", "seuil", "vma", "test", "hors_course", "phase"],
      intensite: ["facile", "moderee", "dure", "variable"],
      preuve: PREUVES,
      programmable: ["oui", "non"],
    },
  },
  methodes: {
    libelles: ["type", "genre", "title", "description", "preuve", "volume", "trois_sorties", "dans_le_coach", "emprunts", "tags"],
    permis: {
      type: ["methode"],
      genre: ["ecole", "repartition", "periodisation"],
      preuve: PREUVES,
      volume: ["faible", "moyen", "eleve", "variable"],
      trois_sorties: ["prevue", "adaptable", "non"],
      dans_le_coach: ["oui", "en_partie", "non"],
    },
  },
  semaines: {
    libelles: ["type", "sorties", "title", "description", "preuve", "programmable", "emprunts", "tags"],
    permis: {
      type: ["semaine"],
      sorties: ["3", "4", "5"],
      preuve: PREUVES,
      programmable: ["oui", "non"],
    },
  },
};

function entete(texte) {
  const m = texte.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const champs = {};
  if (m) for (const ligne of m[1].split(/\r?\n/)) {
    const c = ligne.match(/^(\w+):\s*(.*)$/);
    if (c) champs[c[1]] = c[2].trim();
  }
  return champs;
}
const liste = (v) => (v || "").replace(/^\[|\]$/g, "").split(",").map((x) => x.trim()).filter(Boolean);
const fichesDe = (rayon) => fs.readdirSync(path.join(RACINE, "_shared", rayon))
  .filter((f) => f.endsWith(".md") && !["CONTEXT.md", "_index.md"].includes(f));

const problemes = [];
const fiches = {};

for (const [rayon, regle] of Object.entries(RAYONS)) {
  fiches[rayon] = {};
  for (const f of fichesDe(rayon)) {
    const e = entete(fs.readFileSync(path.join(RACINE, "_shared", rayon, f), "utf8"));
    fiches[rayon][f.replace(/\.md$/, "")] = e;
    const ici = `${rayon}/${f}`;
    for (const l of regle.libelles) if (!e[l]) problemes.push(`${ici} : libellé ${l} absent`);
    for (const [l, valeurs] of Object.entries(regle.permis)) {
      if (e[l] && !valeurs.includes(e[l])) problemes.push(`${ici} : ${l} « ${e[l]} » non permis`);
    }
    for (const [l, v] of Object.entries(e)) {
      if (/: | #/.test(v)) problemes.push(`${ici} : la valeur de ${l} contient « : » ou « # », remplace-les par une virgule`);
    }
  }
}

// Fiches de séances : liées à la bibliothèque public/seances.js
for (const s of SEANCES) {
  if (!fiches.seances[s.id]) problemes.push(`seances : fiche manquante pour le type ${s.id}`);
}
for (const [nom, e] of Object.entries(fiches.seances)) {
  const ici = `seances/${nom}.md`;
  for (const p of liste(e.phases)) if (!PHASES.includes(p)) problemes.push(`${ici} : phase « ${p} » inconnue`);
  const dansBibliotheque = IDS.has(e.id);
  if (e.id && e.id !== "aucun" && !dansBibliotheque) problemes.push(`${ici} : id ${e.id} absent de public/seances.js`);
  if (dansBibliotheque && nom !== e.id) problemes.push(`${ici} : le fichier doit s'appeler ${e.id}.md`);
  if (e.programmable === "oui" && !dansBibliotheque) problemes.push(`${ici} : programmable sans type dans la bibliothèque`);
  if (e.programmable === "non" && dansBibliotheque) problemes.push(`${ici} : type de la bibliothèque marqué non programmable`);
  if (dansBibliotheque) {
    const s = SEANCES.find((x) => x.id === e.id);
    if (e.famille !== s.famille) problemes.push(`${ici} : famille ${e.famille}, mais ${s.famille} dans la bibliothèque`);
    if (e.intensite !== s.intensite) problemes.push(`${ici} : intensité ${e.intensite}, mais ${s.intensite} dans la bibliothèque`);
  }
}

// Fiches de méthodes : chaque emprunt est une fiche de séance
for (const [nom, e] of Object.entries(fiches.methodes)) {
  for (const x of liste(e.emprunts)) {
    if (!fiches.seances[x]) problemes.push(`methodes/${nom}.md : emprunt « ${x} » sans fiche dans _shared/seances/`);
  }
}

// Fiches de semaines : chaque emprunt est une fiche de séance ; programmable seulement sous le plafond du coach
if (!PLAFOND) problemes.push("coach.js : MAX_SORTIES_SEMAINE introuvable");
for (const [nom, e] of Object.entries(fiches.semaines)) {
  const ici = `semaines/${nom}.md`;
  for (const x of liste(e.emprunts)) {
    if (!fiches.seances[x]) problemes.push(`${ici} : emprunt « ${x} » sans fiche dans _shared/seances/`);
  }
  if (e.sorties && nom !== `semaine_${e.sorties}_sorties`) problemes.push(`${ici} : le fichier doit s'appeler semaine_${e.sorties}_sorties.md`);
  if (e.programmable === "oui" && Number(e.sorties) > PLAFOND) problemes.push(`${ici} : programmable avec ${e.sorties} sorties, au-delà du plafond de coach.js (${PLAFOND})`);
}

if (problemes.length) {
  console.log(`fail: ${problemes.length} problème(s)`);
  for (const p of problemes) console.log(`- ${p}`);
  process.exit(1);
}
const n = (r) => Object.keys(fiches[r]).length;
console.log(`pass (${n("seances")} fiches de séances couvrant les ${IDS.size} types de la bibliothèque, ${n("methodes")} fiches de méthodes, ${n("semaines")} fiches de semaines)`);
