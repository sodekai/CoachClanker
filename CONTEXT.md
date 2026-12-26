# Coach Marathon - le cycle de coaching

Le cycle en une ligne : exporter les données du coureur, proposer les ajustements des 14 prochains jours, les passer aux garde-fous. Ensuite, c'est le coureur qui décide et applique, dans l'application.

| Étape | Rôle |
|---|---|
| [01_contexte](etapes/01_contexte/CONTEXT.md) | exporter les données du coureur |
| [02_proposition](etapes/02_proposition/CONTEXT.md) | proposer puis vérifier les ajustements |

Chaque étape a sa fiche `CONTEXT.md` : ce qu'elle lit, ce qu'elle fait, ce qu'elle écrit, et sa vérification.

- Stable, relu à chaque cycle : la fiche coureur `coach-ia/coureur.md` (privée). Les consignes de coach et le format de réponse sont dans le code (`coach.js`) ; ils arrivent dans `contexte.json` à chaque cycle.
- Nouveau à chaque cycle : `coach-ia/contexte.json`, `coach-ia/proposition.json`, `coach-ia/check.md`.

Exception voulue à ICM : ces fichiers ne sont pas rangés dans `etapes/*/output/` mais dans `coach-ia/`, le seul dossier privé. L'application lit et écrit ces chemins, et un seul dossier à ne jamais publier limite le risque de publier des données de santé.

## Lire l'état du cycle

Les fichiers sont dans `coach-ia/` (`ls -t coach-ia` les liste du plus récent au plus ancien). Lis les lignes dans l'ordre : la première qui est vraie donne l'état.

| Ce que montre le disque | État | Suite |
|---|---|---|
| `coureur.md` absent | fiche coureur à créer | [questionnaire](setup/questionnaire.md) |
| `contexte.json` absent, ou son `donnees.aujourdhui` n'est pas la date du jour | cycle pas commencé | étape 01 |
| `proposition.json` absent, son `aujourdhui` diffère de `donnees.aujourdhui` dans `contexte.json`, ou plus ancien que `contexte.json` | proposition à écrire | étape 02 |
| `check.md` absent, plus ancien que `proposition.json`, ou sa 2e ligne ne cite pas ce même jour | proposition non vérifiée | vérification de l'étape 02 |
| `check.md` commence par `fail` | proposition bloquée | point 6 de l'étape 02 |
| `check.md` commence par `pass` | prête | le coureur la charge et l'applique dans l'onglet **Coach IA** |

Ce qui a été appliqué n'est pas écrit sur le disque : au cycle suivant, `contexte.json` le montre dans les séances prévues.
