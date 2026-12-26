// Chargé en premier par les tests : la fiche privée du coureur (coach-ia/) n'y est jamais lue, comme si elle n'existait pas.
const fs = require("node:fs");
const lireVrai = fs.readFileSync;
fs.readFileSync = (f, ...r) => {
  if (/coach-ia/.test(String(f))) throw new Error("fiche privée : non lue dans les tests");
  return lireVrai(f, ...r);
};
