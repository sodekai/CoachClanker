# 01_contexte - exporter les données du coureur

Un seul rôle : exporter depuis Intervals.icu, en lecture seule, ce dont l'étape 02 a besoin.

## Inputs
- Working (ce cycle) : le compte Intervals.icu du coureur, lu par `coach-cli.js` (la clé est dans le fichier .env, que tu ne lis jamais)

Do NOT load : le fichier .env, le code de l'application, les cycles précédents, les fiches de `_shared/`, les notes et rapports de recherche hors du dépôt.

## Process
1. Run `node --env-file=.env coach-cli.js contexte`, depuis la racine du dépôt.
2. Si la commande échoue, arrête-toi et transmets le message d'erreur au coureur, sans aucune valeur de clé.

## Outputs
- `contexte.json` -> `coach-ia/`, avec :
  - `donnees` : sorties des 4 dernières semaines, ressenti sur 14 jours, forme, séances et courses des 14 prochains jours, états des garde-fous (`etats`) ;
  - `consignes` : les consignes de coach, tirées de `coach.js` ;
  - `format_reponse` : le format de la proposition (JSON Schema).

## Check
Le script : la commande se termine sans erreur et affiche son résumé. Si ce résumé signale une douleur, l'étape 02 ne propose que du repos et une consultation.
