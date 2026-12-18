// Coach Marathon - outil en ligne de commande pour préparer les ajustements dans une conversation avec Claude
// (Claude Code, inclus dans l'abonnement), sans API payante. LECTURE SEULE : n'écrit jamais dans Intervals.icu.
//
//   node --env-file=.env coach-cli.js contexte   -> écrit coach-ia/contexte.json (tes données + consignes + format)
//   node --env-file=.env coach-cli.js verifier   -> passe coach-ia/proposition.json aux garde-fous et affiche le résultat
//
// Ensuite, dans l'application : onglet Coach IA > « Charger la proposition préparée », tu coches, tu appliques.

const fs = require("node:fs");
const coach = require("./coach");

const KEY = process.env.INTERVALS_API_KEY;
if (!KEY || KEY.includes("colle-ta-cle")) {
  console.error("Clé Intervals.icu absente : lance la commande avec --env-file=.env (voir LISEZMOI.md).");
  process.exit(1);
}
const AUTH = "Basic " + Buffer.from("API_KEY:" + KEY).toString("base64");

async function intervals(method, apiPath) {
  if (method !== "GET") throw new Error("coach-cli est en lecture seule");
  const res = await fetch("https://intervals.icu/api/v1" + apiPath, {
    headers: { Authorization: AUTH, Accept: "application/json", "User-Agent": "coach-marathon/0.1 (usage personnel)" },
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

async function contexte() {
  const ctx = await coach.construireContexte(intervals);
  const { _allureCalcul, ...donnees } = ctx;
  fs.mkdirSync(coach.DOSSIER_IA, { recursive: true });
  const sortie = {
    _lisezmoi:
      "Données du coureur pour préparer des ajustements. Écrire la réponse dans coach-ia/proposition.json " +
      "au format 'format_reponse' (JSON Schema), en suivant 'consignes', puis lancer « coach-cli.js verifier ».",
    consignes: coach.SYSTEM,
    format_reponse: coach.SCHEMA,
    donnees,
  };
  const fichier = require("node:path").join(coach.DOSSIER_IA, "contexte.json");
  fs.writeFileSync(fichier, JSON.stringify(sortie, null, 2));
  const e = donnees.etats;
  console.log(`Contexte écrit : coach-ia/contexte.json (${donnees.aujourdhui} → ${donnees.horizon_fin})`);
  console.log(`Semaines passées : ${donnees.semaines_passees.map((s) => s.km + " km").join(", ")} ; cette semaine : ${donnees.semaine_courante.km_deja_faits} km en ${donnees.semaine_courante.sorties_deja_faites} sortie(s)`);
  console.log(`Séances prévues : ${donnees.seances_prevues.length ? donnees.seances_prevues.map((s) => `${s.date} ${s.nom}${s.realisee ? " (réalisée)" : ""}${s.protegee ? " (protégée)" : ""}`).join(" ; ") : "aucune"}`);
  console.log(`Allure seuil : ${donnees.allure_seuil || "non réglée (pas de cibles % Pace)"} ; forme : ${e.forme} ; fatigue haute : ${e.fatigue_haute ? "OUI" : "non"} ; semaine allégée due : ${e.semaine_allegee_due ? "OUI" : "non"}`);
  if (e.douleur_recente) {
    console.log(`\n⚠️  DOULEUR signalée le ${e.douleur_recente.date} : l'application imposera le repos, quelle que soit la proposition.`);
  }
}

async function verifier() {
  if (!fs.existsSync(coach.FICHIER_PROPOSITION)) {
    console.error("coach-ia/proposition.json introuvable.");
    process.exit(1);
  }
  const brut = JSON.parse(fs.readFileSync(coach.FICHIER_PROPOSITION, "utf8"));
  const r = await coach.proposer(intervals, { mode: "fichier", brut });
  if (r.source === "regle_douleur") console.log("⚠️  Douleur signalée : proposition remplacée par la règle de repos.\n");
  const lib = { garder: "GARDER   ", modifier: "MODIFIER ", supprimer: "SUPPRIMER", ajouter: "AJOUTER  " };
  for (const c of r.changes) {
    const etat = c.ok ? "ok     " : "BLOQUÉ ";
    console.log(`${etat} ${lib[c.action] || c.action} ${c.date} ${c.nom} (~${c.km} km${c.intensite === "dure" ? ", intense" : ""})`);
    for (const b of c.blocages) console.log(`          ↳ ${b}`);
  }
  console.log("\nSemaines :");
  for (const w of r.semaines) {
    console.log(`  ${w.semaine} : ${w.km_avant} → ${w.km_apres} km (plafond ${w.plafond_km}${w.allegee ? ", allégée" : ""}), ${w.sorties} sortie(s)`);
  }
  const bloquees = r.changes.filter((c) => !c.ok).length;
  console.log(`\n${bloquees ? bloquees + " proposition(s) bloquée(s) : corrige le fichier ou explique pourquoi." : "Tout passe les garde-fous."}`);
}

const cmd = process.argv[2];
const actions = { contexte, verifier };
if (!actions[cmd]) {
  console.error("Usage : node --env-file=.env coach-cli.js contexte|verifier");
  process.exit(1);
}
actions[cmd]().catch((e) => {
  console.error("Erreur :", e.message);
  process.exit(1);
});
