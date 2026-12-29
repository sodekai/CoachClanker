# Fiches de méthodes - ce que la recherche dit des grandes méthodes d'entraînement

Un rayon de fiches de référence, une par grande méthode : les écoles d'entraîneurs (Lydiard, Daniels…), les façons de répartir l'intensité (polarisé, pyramidal…) et les façons d'organiser la saison (périodisation, [semaine allégée](semaine_allegee.md), [hausse du volume et de la vitesse](progression.md)). Chaque fiche dit ce que la méthode propose, ce que les études en montrent, et ce qu'un coureur à 3 sorties par semaine peut en emprunter. La liste est dans [_index.md](_index.md), généré par script : ne le modifie pas à la main.

## Ce que ce rayon contient, et ce qu'il ne contient pas
- Une méthode n'est pas une séance : les séances qu'elle utilise ont leur fiche dans [_shared/seances/](../seances/CONTEXT.md), citées dans le libellé `emprunts`. Une fiche de méthode ne recopie pas une fiche de séance : elle la lie.
- Le coach ne suit aucune de ces méthodes telle quelle : ses consignes sont dans `coach.js`, ses règles de sécurité dans `coach.js` et [AGENTS.md](../../AGENTS.md). Le libellé `dans_le_coach` dit seulement ce qu'il en a retenu.
- Rien de personnel : le dépôt est public. Les données du coureur restent dans `coach-ia/`.
- Ce rayon n'est pas une entrée de l'étape 02 : on lit une fiche seulement pour répondre à une question sur une méthode.

## Les libellés
Chaque fiche commence par un en-tête. Un libellé par ligne, sur une seule ligne. Dans une valeur, jamais de « : » suivi d'une espace ni de « # » : GitHub refuserait l'en-tête. Remplace-les par une virgule ou un point-virgule.

| Libellé | Valeurs | Sens |
|---|---|---|
| `type` | `methode` | toutes les fiches de ce rayon |
| `genre` | `ecole`, `repartition`, `periodisation` | une école d'entraîneur, une façon de répartir l'intensité, ou une façon d'organiser la saison |
| `title` | texte | le nom affiché |
| `description` | une phrase | ce qu'il faut en retenir ; reprise dans `_index.md` |
| `preuve` | `fort`, `modere`, `observation`, `consensus`, `aucune` | la même échelle que les fiches de séances, voir ci-dessous |
| `volume` | `faible`, `moyen`, `eleve`, `variable` | le volume de course pour lequel la méthode a été pensée, au pic : faible jusqu'à 50 km par semaine, moyen de 50 à 80 km, élevé au-delà ; `variable` si elle s'adapte à tous les niveaux |
| `trois_sorties` | `prevue`, `adaptable`, `non` | `prevue` : pensée pour 3 sorties par semaine ; `adaptable` : on peut en suivre la logique avec 3 sorties ; `non` : elle demande plus de sorties |
| `dans_le_coach` | `oui`, `en_partie`, `non` | ce que les consignes du coach (`coach.js`) en appliquent déjà |
| `emprunts` | noms de fiches de `_shared/seances/`, sans `.md` | les séances qui portent les idées de la méthode ; `[]` s'il n'y en a pas |
| `tags` | mots-clés en minuscules, reliés par des tirets | pour chercher |

## L'échelle de preuve
Le niveau porte sur ce que la fiche annonce, pas sur chacun de ses chiffres.

- `fort` : des méta-analyses d'essais contrôlés.
- `modere` : quelques essais contrôlés, souvent petits ou hors course à pied.
- `observation` : de grandes études d'observation : elles montrent des liens, pas des causes.
- `consensus` : l'expérience des entraîneurs, ou des pratiques d'élites décrites sans essai.
- `aucune` : aucun bénéfice démontré, ou un effet nul mesuré.

Aucune école d'entraîneur n'a été testée par un essai contrôlé chez des marathoniens amateurs : elles sont toutes au niveau `consensus`. Dans le texte, ce qui est déduit plutôt que tiré d'une source est marqué « (déduction) ».

## Nommer les fichiers
Minuscules, mots reliés par `_`, sans accent : `ecole_francaise.md`, `periodisation_bloc.md`.

## Ajouter ou modifier une fiche
1. Copie [_templates/methode.md](../../_templates/methode.md).
2. Remplis les libellés, chacun sur une ligne. Chaque chiffre cite sa source, par un lien.
3. Run `python -I _tools/index.py _shared/methodes`, depuis la racine du dépôt.

## Check
Le script : `python -I _tools/links.py` ne trouve aucun lien cassé, et `node _tools/fiches.js` répond `pass` (chaque fiche porte tous ses libellés, et chaque emprunt existe dans `_shared/seances/`).
