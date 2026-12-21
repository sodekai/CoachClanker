// Fiche coureur : le questionnaire dans l'application.
// Les questions et leurs champs imposés viennent de setup/questionnaire.md (une seule source). Les réponses vont dans
// coach-ia/coureur.md, dans un bloc balisé par section : le texte écrit à la main autour (allures, notes du coach)
// n'est jamais touché. Seules changent les lignes date_course, mis_a_jour et status de l'en-tête, et la ligne
// « Reste à compléter ».

const fs = require("node:fs");
const path = require("node:path");

const QUESTIONNAIRE = path.join(__dirname, "setup", "questionnaire.md");
const FICHE = path.join(__dirname, "coach-ia", "coureur.md");
const DEBUT = "<!-- questionnaire:debut -->";
const FIN = "<!-- questionnaire:fin -->";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LONGUEUR_MAX = 600;
const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const TYPES = ["nombre", "date", "date_course", "temps", "heure", "jour", "jours", "choix", "texte"];
const PRECISIONS = "Précisions";
const REPONSE = "Réponse";

// ---------- Questions ----------

// « ## Section », puis « N. texte », puis éventuellement « - Libellé | type | … » pour chaque champ imposé.
// « Facultatif » en tête rend la question facultative ; « facultatif » en fin de ligne rend un champ facultatif.
function lireChamp(ligne, n) {
  const parts = ligne.split("|").map((x) => x.trim());
  const facultatif = parts[parts.length - 1] === "facultatif";
  if (facultatif) parts.pop();
  const [label, type, ...reste] = parts;
  if (!TYPES.includes(type)) throw new Error(`Question ${n}, champ « ${label} » : type « ${type} » inconnu`);
  const champ = { label, type, facultatif };
  if (type === "nombre") {
    champ.unite = reste[0] || "";
    const b = (reste[1] || "").match(/^(\d+(?:[.,]\d+)?)-(\d+(?:[.,]\d+)?)$/);
    if (!b) throw new Error(`Question ${n}, champ « ${label} » : bornes min-max attendues`);
    champ.min = Number(b[1].replace(",", "."));
    champ.max = Number(b[2].replace(",", "."));
  }
  if (type === "choix") champ.options = (reste[0] || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (type === "jour" || type === "jours") champ.options = JOURS;
  if (type === "jours" && reste[0]) {
    const m = reste[0].match(/^au moins (.+)$/);
    if (!m) throw new Error(`Question ${n}, champ « ${label} » : « au moins <libellé> » attendu`);
    champ.auMoins = m[1];
  }
  return champ;
}

function lireQuestions(md) {
  const questions = [];
  let section = null;
  let courante = null;
  for (const ligne of md.split(/\r?\n/)) {
    const s = ligne.match(/^## (.+?)\s*$/);
    if (s) { section = s[1]; courante = null; continue; }
    const q = ligne.match(/^(\d+)\. (.+?)\s*$/);
    if (q && section) {
      courante = { n: Number(q[1]), section, texte: q[2].replace(/`/g, ""), facultatif: /^facultatif/i.test(q[2]), champs: [] };
      questions.push(courante);
      continue;
    }
    const c = ligne.match(/^\s+- (.+\|.+)$/);
    if (c && courante) { courante.champs.push(lireChamp(c[1], courante.n)); continue; }
    if (ligne.trim() && !/^\s/.test(ligne)) courante = null;
  }
  for (const q of questions) {
    for (const c of q.champs) {
      if (c.auMoins && !q.champs.some((x) => x.label === c.auMoins && x.type === "nombre")) {
        throw new Error(`Question ${q.n}, champ « ${c.label} » : pas de champ nombre « ${c.auMoins} »`);
      }
    }
  }
  return questions;
}

const sectionsDe = (questions) => [...new Set(questions.map((q) => q.section))];

// ---------- Valeurs ----------

const fmtNombre = (x) => String(Math.round(x * 100) / 100).replace(".", ",");

// Valeur saisie -> valeur rangée (une chaîne, vide si rien), ou une erreur claire.
function valider(champ, brut, n) {
  const v = String(brut ?? "").trim();
  if (!v) return "";
  const err = (msg) => { throw new Error(`Question ${n}, ${champ.label} : ${msg}`); };
  switch (champ.type) {
    case "nombre": {
      const x = Number(v.replace(",", ".").replace(/\s/g, ""));
      if (!Number.isFinite(x)) err("un nombre est attendu");
      if (x < champ.min || x > champ.max) err(`entre ${fmtNombre(champ.min)} et ${fmtNombre(champ.max)} ${champ.unite}`.trim());
      return fmtNombre(x);
    }
    case "date":
    case "date_course":
      if (!DATE_RE.test(v) || Number.isNaN(Date.parse(v))) err("date au format AAAA-MM-JJ attendue");
      return v;
    case "temps": {
      const m = v.match(/^(\d{1,2})[:h](\d{2})$/);
      if (!m || Number(m[2]) > 59) err("temps au format h:mm attendu, par exemple 3:59");
      return `${Number(m[1])}:${m[2]}`;
    }
    case "heure": {
      const m = v.match(/^(\d{1,2})[:h](\d{2})$/);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) err("heure au format hh:mm attendue");
      return `${m[1].padStart(2, "0")}:${m[2]}`;
    }
    case "jours": {
      const choisis = (Array.isArray(brut) ? brut : v.split(",")).map((x) => String(x).trim()).filter(Boolean);
      for (const j of choisis) if (!JOURS.includes(j)) err(`jour inconnu « ${j} »`);
      return JOURS.filter((j) => choisis.includes(j)).join(", ");
    }
    case "jour":
    case "choix":
      if (!champ.options.includes(v)) err(`choisir parmi : ${champ.options.join(", ")}`);
      return v;
    default:
      return nettoyer(v);
  }
}

// Cohérence entre les champs d'une question : assez de jours cochés, et chaque jour choisi parmi eux.
function verifierCoherence(q, champs) {
  const iJours = q.champs.findIndex((c) => c.type === "jours");
  if (iJours < 0 || !champs[iJours]) return;
  const coches = champs[iJours].split(", ");
  const cJours = q.champs[iJours];
  if (cJours.auMoins) {
    const k = q.champs.findIndex((c) => c.label === cJours.auMoins);
    const voulu = Number(String(champs[k] || "").replace(",", "."));
    if (voulu && coches.length < voulu) {
      throw new Error(`Question ${q.n}, ${cJours.label} : coche au moins ${voulu} jours pour ${voulu} séances (${coches.length} coché${coches.length > 1 ? "s" : ""})`);
    }
  }
  q.champs.forEach((c, x) => {
    if (c.type === "jour" && champs[x] && !coches.includes(champs[x])) {
      throw new Error(`Question ${q.n}, ${c.label} : le ${champs[x]} n'est pas coché dans ${cJours.label}`);
    }
  });
}

// Ce que lit le coach : la valeur, avec son unité pour un nombre.
const afficher = (champ, v) => (champ.type === "nombre" && champ.unite ? `${v} ${champ.unite}` : v);
const relire = (champ, texte) => (champ.type === "nombre" && champ.unite && texte.endsWith(" " + champ.unite)
  ? texte.slice(0, -champ.unite.length - 1) : texte);

// Une réponse tient sur une ligne : pas de retour à la ligne (une ligne « date_course: » serait lue comme la date),
// pas de balise de commentaire (elle casserait le bloc), longueur bornée.
const nettoyer = (v) =>
  String(v ?? "").replace(/\s*\r?\n\s*/g, " ").replace(/<!--|-->/g, "").replace(/\s+/g, " ").trim().slice(0, LONGUEUR_MAX);

const dateCourseDe = (questions, reponses) => {
  for (const q of questions) {
    const i = q.champs.findIndex((c) => c.type === "date_course");
    if (i >= 0 && reponses[q.n] && reponses[q.n].champs[i]) return reponses[q.n].champs[i];
  }
  return "";
};

function manquantes(questions, reponses) {
  return questions
    .filter((q) => !q.facultatif)
    .filter((q) => {
      const r = reponses[q.n] || { champs: [], texte: "" };
      return q.champs.length
        ? q.champs.some((c, i) => !c.facultatif && !r.champs[i])
        : !r.texte;
    })
    .map((q) => q.n);
}

// ---------- Lecture de la fiche ----------

function decouper(texte) {
  const m = texte.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  return m ? { entete: m[1].split(/\r?\n/), corps: texte.slice(m[0].length) } : { entete: [], corps: texte };
}

const champEntete = (entete, nom) => {
  const l = entete.find((x) => x.startsWith(nom + ":"));
  return l ? l.slice(nom.length + 1).trim() : "";
};

// Le corps d'une section : de son titre « ## X » (titre exact) jusqu'au titre suivant.
function bornesSection(lignes, titre) {
  const debut = lignes.findIndex((l) => l.trim() === "## " + titre);
  if (debut < 0) return null;
  let fin = lignes.findIndex((l, i) => i > debut && /^## /.test(l));
  if (fin < 0) fin = lignes.length;
  return [debut, fin];
}

// Un bloc : « - QN. question », puis « - Libellé : valeur » par champ rempli. L'ancien format
// « - QN. question → réponse » est relu comme des précisions.
function lireBloc(bloc, questions, reponses) {
  let q = null;
  for (const l of bloc) {
    const t = l.match(/^- Q(\d+)\. (.*)$/);
    if (t) {
      q = questions.find((x) => x.n === Number(t[1])) || null;
      if (!q) continue;
      reponses[q.n] = { champs: q.champs.map(() => ""), texte: "" };
      const ancien = t[2].split(" → ");
      if (ancien.length > 1) reponses[q.n].texte = ancien.slice(1).join(" → ").trim();
      continue;
    }
    const c = l.match(/^\s+- (.+?) : (.*)$/);
    if (!c || !q) continue;
    const i = q.champs.findIndex((x) => x.label === c[1]);
    if (i >= 0) reponses[q.n].champs[i] = relire(q.champs[i], c[2].trim());
    else if (c[1] === PRECISIONS || c[1] === REPONSE) reponses[q.n].texte = c[2].trim();
  }
}

function lireFiche(texte, questions) {
  const { entete, corps } = decouper(texte || "");
  const lignes = corps.split(/\r?\n/);
  const reponses = {};
  const manuel = {};
  for (const titre of sectionsDe(questions)) {
    const b = bornesSection(lignes, titre);
    if (!b) continue;
    const contenu = lignes.slice(b[0] + 1, b[1]);
    const i = contenu.indexOf(DEBUT);
    const j = contenu.indexOf(FIN);
    if (i >= 0 && j > i) lireBloc(contenu.slice(i + 1, j), questions, reponses);
    manuel[titre] = (i >= 0 && j > i ? [...contenu.slice(0, i), ...contenu.slice(j + 1)] : contenu).join("\n").trim();
  }
  // La date de l'en-tête prime : c'est elle que lit le coach.
  const date = champEntete(entete, "date_course");
  if (DATE_RE.test(date)) {
    for (const q of questions) {
      const k = q.champs.findIndex((c) => c.type === "date_course");
      if (k < 0) continue;
      reponses[q.n] = reponses[q.n] || { champs: q.champs.map(() => ""), texte: "" };
      reponses[q.n].champs[k] = date;
    }
  }
  return {
    existe: Boolean(texte),
    status: champEntete(entete, "status") || "à compléter",
    mis_a_jour: champEntete(entete, "mis_a_jour"),
    date_course: dateCourseDe(questions, reponses),
    reponses,
    manuel,
    manquantes: manquantes(questions, reponses),
  };
}

// ---------- Écriture de la fiche ----------

function squelette(questions) {
  return [
    "---", "status: à compléter", "mis_a_jour: ", "---",
    "# Fiche coureur - repères stables, relus à chaque cycle", "",
    "Privée : `coach-ia/` n'est jamais versionné. Remplie à partir du [questionnaire](../setup/questionnaire.md) ; mets-la à jour ici, nulle part ailleurs.",
    "",
    ...sectionsDe(questions).flatMap((t) => ["## " + t, ""]),
  ].join("\n");
}

// saisie.reponses : { "7": { champs: ["14,5", "2026-12-18", "demi-Cooper"], texte: "…" } }
function normaliser(questions, saisie) {
  const reponses = {};
  const brut = (saisie && saisie.reponses) || {};
  for (const q of questions) {
    const r = brut[q.n] || {};
    const champs = q.champs.map((c, i) => valider(c, Array.isArray(r.champs) ? r.champs[i] : "", q.n));
    verifierCoherence(q, champs);
    const texte = nettoyer(r.texte);
    if (texte || champs.some(Boolean)) reponses[q.n] = { champs, texte };
  }
  return reponses;
}

function ecrireFiche(texte, questions, saisie, aujourdhui) {
  const reponses = normaliser(questions, saisie);
  const date = dateCourseDe(questions, reponses);
  const reste = manquantes(questions, reponses);

  const { entete, corps } = decouper(texte || squelette(questions));
  // En-tête : seules ces trois lignes changent ; les autres restent dans leur ordre.
  const garder = entete.filter((l) => !/^(status|mis_a_jour|date_course):/.test(l));
  const nouvelEntete = [
    `status: ${reste.length ? "à compléter" : "complète"}`,
    `mis_a_jour: ${aujourdhui}`,
    ...(date ? [`date_course: ${date}`] : []),
    ...garder,
  ];

  const lignes = corps.split(/\r?\n/);

  // La ligne « Reste à compléter », avant la première section
  const premiere = lignes.findIndex((l) => /^## /.test(l));
  const avant = premiere < 0 ? lignes.length : premiere;
  const iReste = lignes.findIndex((l, i) => i < avant && /^Reste à compléter/.test(l));
  const ligneReste = reste.length
    ? `Reste à compléter : questions ${reste.join(", ")} (onglet « Ma fiche » de l'application, ou [questionnaire](../setup/questionnaire.md)).`
    : null;
  if (iReste >= 0) {
    if (ligneReste) lignes[iReste] = ligneReste;
    else lignes.splice(iReste, 1);
  } else if (ligneReste) {
    let k = avant;
    while (k > 0 && lignes[k - 1].trim() === "") k--;
    lignes.splice(k, 0, ligneReste);
  }

  // Un bloc balisé par section, à la fin de la section ; supprimé s'il n'a plus de réponse
  for (const titre of sectionsDe(questions)) {
    let b = bornesSection(lignes, titre);
    if (!b) {
      while (lignes.length && lignes[lignes.length - 1].trim() === "") lignes.pop();
      lignes.push("", "## " + titre, "");
      b = bornesSection(lignes, titre);
    }
    const [d] = b;
    let f = b[1];
    const i = lignes.findIndex((l, k) => k > d && k < f && l === DEBUT);
    const j = lignes.findIndex((l, k) => k > i && k < f && l === FIN);
    if (i >= 0 && j > i) {
      let a = i;
      if (a > d + 1 && lignes[a - 1].trim() === "") a--;
      lignes.splice(a, j - a + 1);
      f -= j - a + 1;
    }
    const qs = questions.filter((q) => q.section === titre && reponses[q.n]);
    if (!qs.length) continue;
    let k = f;
    while (k > d + 1 && lignes[k - 1].trim() === "") k--;
    const bloc = [DEBUT];
    for (const q of qs) {
      const r = reponses[q.n];
      bloc.push(`- Q${q.n}. ${q.texte}`);
      q.champs.forEach((c, x) => { if (r.champs[x]) bloc.push(`  - ${c.label} : ${afficher(c, r.champs[x])}`); });
      if (r.texte) bloc.push(`  - ${q.champs.length ? PRECISIONS : REPONSE} : ${r.texte}`);
    }
    bloc.push(FIN);
    lignes.splice(k, 0, ...(k > d + 1 ? [""] : []), ...bloc);
  }

  return ["---", ...nouvelEntete, "---", lignes.join("\n").replace(/\n*$/, "\n")].join("\n");
}

// ---------- Fichiers (chemins fixes) ----------

const lireTexte = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const questions = (fichier = QUESTIONNAIRE) => lireQuestions(fs.readFileSync(fichier, "utf8"));

function etat({ fiche = FICHE, questionnaire = QUESTIONNAIRE } = {}) {
  const qs = questions(questionnaire);
  return { questions: qs, ...lireFiche(lireTexte(fiche), qs) };
}

function enregistrer(saisie, aujourdhui, { fiche = FICHE, questionnaire = QUESTIONNAIRE } = {}) {
  if (!saisie || typeof saisie !== "object" || typeof (saisie.reponses || {}) !== "object") throw new Error("Réponses invalides");
  const qs = questions(questionnaire);
  const texte = ecrireFiche(lireTexte(fiche), qs, saisie, aujourdhui);
  fs.mkdirSync(path.dirname(fiche), { recursive: true });
  fs.writeFileSync(fiche, texte, "utf8");
  return etat({ fiche, questionnaire });
}

module.exports = { lireQuestions, lireFiche, ecrireFiche, etat, enregistrer, DEBUT, FIN };
