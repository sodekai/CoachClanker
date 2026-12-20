# Fiches de séances - ce que la recherche dit de chaque type de séance

Un rayon de fiches de référence, une par type de séance (les grandes méthodes ont leur propre rayon, [_shared/methodes/](../methodes/CONTEXT.md)) : son niveau de preuve, sa dose avec 3 sorties par semaine, ses prérequis et ses sources. La liste est dans [_index.md](_index.md), généré par script : ne le modifie pas à la main.

## Ce que ce rayon contient, et ce qu'il ne contient pas
- Allure, cible et déroulé de chaque séance : une seule maison, [public/seances.js](../../public/seances.js), lue par l'application et par le coach. Une fiche n'en recopie rien : elle renvoie à son `id`.
- Les règles qui protègent le coureur restent dans `coach.js` et [AGENTS.md](../../AGENTS.md). Une fiche ne les assouplit jamais ; si la recherche les contredit, on le signale au coureur, on ne change pas les règles en silence.
- Rien de personnel : le dépôt est public. Les données du coureur restent dans `coach-ia/`.
- Ce rayon n'est pas une entrée de l'étape 02 : les consignes du coach arrivent déjà par `contexte.json`. On lit une fiche seulement pour répondre à une question sur une séance, ou pour justifier un choix.

## Les libellés
Chaque fiche commence par un en-tête. Un libellé par ligne, sur une seule ligne (les scripts de `_tools/` ne lisent pas les listes sur plusieurs lignes). Dans une valeur, jamais de « : » suivi d'une espace ni de « # » : GitHub refuserait l'en-tête. Remplace-les par une virgule ou un point-virgule.

| Libellé | Valeurs | Sens |
|---|---|---|
| `type` | `seance` | toutes les fiches de ce rayon (les grandes méthodes sont dans `_shared/methodes/`) |
| `id` | l'id de `public/seances.js`, ou `aucun` | le type de séance décrit ; `aucun` si la séance n'est pas dans la bibliothèque |
| `title` | texte | le nom affiché |
| `description` | une phrase | ce qu'il faut en retenir ; reprise dans `_index.md` |
| `famille` | `endurance`, `specifique`, `seuil`, `vma`, `test`, `hors_course`, `phase` | les familles de `public/seances.js`, plus ce qui n'est pas une séance de course |
| `intensite` | `facile`, `moderee`, `dure`, `variable` | les mots de `public/seances.js` ; `variable` quand cela dépend de la pratique |
| `preuve` | `fort`, `modere`, `observation`, `consensus`, `aucune` | voir l'échelle ci-dessous |
| `phases` | `foncier`, `developpement`, `specifique`, `affutage` | les phases des consignes du coach |
| `programmable` | `oui`, `non` | `oui` : un type de la bibliothèque, que le coach peut proposer ; `non` : un conseil à expliquer au coureur, jamais une séance du calendrier |
| `tags` | mots-clés en minuscules, reliés par des tirets | pour chercher |

## L'échelle de preuve
Le niveau porte sur le bénéfice annoncé par la fiche, pas sur chacun de ses chiffres.

- `fort` : des méta-analyses d'essais contrôlés.
- `modere` : quelques essais contrôlés, souvent petits ou chez des coureurs déjà entraînés.
- `observation` : de grandes études d'observation : elles montrent des liens, pas des causes.
- `consensus` : l'expérience des entraîneurs, sans étude dédiée.
- `aucune` : aucun bénéfice démontré, ou un effet nul mesuré.

Dans le texte, ce qui est déduit plutôt que tiré d'une étude est marqué « (déduction) ».

## Nommer les fichiers
Le fichier porte l'id de `public/seances.js` : `sortie_longue.md` pour l'id `sortie_longue`. Une séance hors bibliothèque prend un nom du même style : minuscules, mots reliés par `_`, sans accent.

## Ajouter ou modifier une fiche
1. Copie [_templates/seance.md](../../_templates/seance.md) et nomme le fichier d'après l'id.
2. Remplis les libellés, chacun sur une ligne. Chaque chiffre cite sa source, par un lien (DOI de préférence).
3. Run `python -I _tools/index.py _shared/seances`, depuis la racine du dépôt.

## Check
Le script : `python -I _tools/links.py` ne trouve aucun lien cassé, et `node _tools/fiches.js` répond `pass` (chaque id de `public/seances.js` a sa fiche, et chaque fiche porte tous ses libellés).
