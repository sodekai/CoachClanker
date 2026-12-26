# Fiches de semaines types - comment organiser 3, 4 ou 5 sorties dans la semaine

Un rayon de fiches de référence, une par nombre de sorties dans la semaine : ce que la recherche dit de cette fréquence, les prérequis pour y passer, et la semaine type du lundi au dimanche dans chaque phase de la préparation. La liste est dans [_index.md](_index.md), généré par script : ne le modifie pas à la main.

## Ce que ce rayon contient, et ce qu'il ne contient pas
- Une semaine type assemble des séances : chacune a sa fiche dans [_shared/seances/](../seances/CONTEXT.md), citée dans le libellé `emprunts` et liée dans le tableau. Allure, cible et déroulé restent dans [public/seances.js](../../public/seances.js) : une fiche de semaine n'en recopie rien.
- Les phases et leurs bornes sont celles des consignes du coach (`coach.js`) : foncier à plus de 32 semaines de la course, développement de 32 à 17, spécifique de 16 à 4, semaine 3 pour la dernière sortie longue, affûtage les 3 dernières semaines (2, 1 et 0).
- Les règles qui protègent le coureur restent dans `coach.js` et [AGENTS.md](../../AGENTS.md). Elles plafonnent aujourd'hui la semaine à 3 sorties : les semaines à 4 et 5 sorties sont des références, marquées `programmable: non`, que le coach ne proposera pas. Une fiche ne change jamais ce plafond ; le relever est une décision du coureur, qui demande de modifier `coach.js`, `AGENTS.md` et les tests.
- Rien de personnel : le dépôt est public. Les données du coureur restent dans `coach-ia/`.
- Ce rayon n'est pas une entrée de l'étape 02 : la semaine type à 3 sorties est déjà dans les consignes du coach. On lit une fiche seulement pour répondre à une question sur l'organisation de la semaine, ou sur le passage à plus de sorties.

## Les libellés
Chaque fiche commence par un en-tête. Un libellé par ligne, sur une seule ligne. Dans une valeur, jamais de « : » suivi d'une espace ni de « # » : GitHub refuserait l'en-tête. Remplace-les par une virgule ou un point-virgule.

| Libellé | Valeurs | Sens |
|---|---|---|
| `type` | `semaine` | toutes les fiches de ce rayon |
| `sorties` | `3`, `4`, `5` | le nombre de sorties de course dans la semaine |
| `title` | texte | le nom affiché |
| `description` | une phrase | ce qu'il faut en retenir ; reprise dans `_index.md` |
| `preuve` | `fort`, `modere`, `observation`, `consensus`, `aucune` | la même échelle que les fiches de séances, voir ci-dessous |
| `programmable` | `oui`, `non` | `oui` : le coach peut proposer cette semaine sous ses règles actuelles ; `non` : une référence à expliquer au coureur, que le coach ne propose pas |
| `emprunts` | noms de fiches de `_shared/seances/`, sans `.md` | les séances que la semaine utilise |
| `tags` | mots-clés en minuscules, reliés par des tirets | pour chercher |

## L'échelle de preuve
Le niveau porte sur ce que la fiche annonce de cette fréquence, pas sur le placement de chaque séance dans la semaine : aucun essai n'a comparé deux façons de ranger les jours, ce placement relève de l'expérience des entraîneurs.

- `fort` : des méta-analyses d'essais contrôlés.
- `modere` : quelques essais contrôlés, souvent petits ou chez des coureurs déjà entraînés.
- `observation` : de grandes études d'observation : elles montrent des liens, pas des causes.
- `consensus` : l'expérience des entraîneurs, sans étude dédiée.
- `aucune` : aucun bénéfice démontré, ou un effet nul mesuré.

Dans le texte, ce qui est déduit plutôt que tiré d'une source est marqué « (déduction) ».

## Nommer les fichiers
`semaine_{N}_sorties.md`, avec N le nombre de sorties : `semaine_4_sorties.md`.

## Ajouter ou modifier une fiche
1. Copie [_templates/semaine.md](../../_templates/semaine.md) et nomme le fichier d'après le nombre de sorties.
2. Remplis les libellés, chacun sur une ligne. Chaque chiffre cite sa source, par un lien (DOI de préférence).
3. Run `python -I _tools/index.py _shared/semaines`, depuis la racine du dépôt.

## Check
Le script : `python -I _tools/links.py` ne trouve aucun lien cassé, et `node _tools/fiches.js` répond `pass` (chaque fiche porte tous ses libellés, chaque emprunt existe dans `_shared/seances/`, et aucune fiche n'est `programmable: oui` avec plus de sorties que le plafond de `coach.js`).
