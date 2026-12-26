# Questionnaire - remplir la fiche coureur une seule fois

Les réponses vont dans `coach-ia/coureur.md` (privé, jamais versionné), sous la section indiquée. Chaque cycle relit cette fiche : aucun cycle ne doit reposer ces questions. Quand une réponse change (nouveau test VMA, autres jours d'entraînement, vacances), mets la fiche à jour et change sa date `mis_a_jour`.

Le coureur peut aussi y répondre dans l'application, onglet **Ma fiche** : ses réponses vont dans un bloc balisé de chaque section (`fiche.js`), sans toucher au texte écrit à la main autour. Les questions de l'onglet sont lues ici : garde le format `## Section`, puis `N. question`.

Le coach ne voit dans Intervals.icu que les 4 dernières semaines de course : l'historique, l'autre sport et les contraintes de temps n'arrivent que par cette fiche. Elle est lue en entier dans une conversation ; l'analyse automatique de l'application n'en reçoit que la course, la distance, le temps visé et la date (question 1).

## Les champs imposés
Sous une question, chaque ligne `- Libellé | type | …` impose un champ. L'application refuse une valeur hors bornes, et la question n'est complète que quand tous ses champs obligatoires sont remplis ; un champ « Précisions » en texte libre reste toujours possible. Une question sans champ se répond en texte libre.

| Type | Suite de la ligne | Exemple |
|---|---|---|
| `nombre` | unité, puis bornes `min-max` | `- VMA \| nombre \| km/h \| 8-25` |
| `date` | rien | `- Date du test \| date` |
| `date_course` | rien ; la date va aussi dans l'en-tête (`date_course: AAAA-MM-JJ`) | `- Date de la course \| date_course` |
| `temps` | rien ; deux champs, heures et minutes ; rangé en `h:mm` | `- Temps visé \| temps` |
| `heure` | rien ; heure de la journée, `hh:mm` | `- Heure de départ \| heure` |
| `jour` | rien ; un jour de la semaine ; s'il y a un champ `jours` dans la question, le jour doit en faire partie | `- Sortie longue \| jour` |
| `jours` | rien, ou `au moins` suivi du libellé d'un champ `nombre` de la question : il faut cocher au moins autant de jours | `- Jours possibles \| jours \| au moins Séances par semaine` |
| `choix` | les choix, séparés par des virgules | `- Piste \| choix \| oui, non` |
| `texte` | rien ; une ligne courte | `- Montre \| texte` |

Le mot `facultatif` en fin de ligne rend le champ facultatif.

## Objectif
1. Quelle course, à quelle date exacte, en quel temps ? Le coach en déduit la phase de préparation.
   - Course | texte
   - Distance | choix | marathon, semi-marathon, 10 km, autre
   - Date de la course | date_course
   - Temps visé | temps
2. Le parcours : plat ou vallonné, heure de départ et chaleur probable.
   - Profil | choix | plat, vallonné, montagneux
   - Dénivelé positif | nombre | m | 0-5000 | facultatif
   - Heure de départ | heure | facultatif
3. Course de préparation (10 km ou semi) : laquelle, à quelle date ?
   - Course de préparation | choix | 10 km, semi-marathon, autre, aucune
   - Date | date | facultatif
4. Le volume maximal que tu acceptes au pic de la préparation, et la plus longue sortie que tu envisages.
   - Volume maximal au pic | nombre | km par semaine | 10-150
   - Plus longue sortie envisagée | nombre | km | 10-45

## Niveau
5. Depuis quand cours-tu régulièrement ? Les courses déjà faites (10 km, semi, marathon), avec leur date et leur temps. Un premier marathon, ou un premier semi, rend le coach plus prudent sur la fréquence et le volume.
   - Course régulière depuis | nombre | ans | 0-60
   - Semi-marathon déjà couru | choix | oui, non
   - Marathon déjà couru | choix | oui, non
6. Ton volume actuel sur les 3 derniers mois, et ta plus longue sortie récente. Signale une coupure de plus de 2 semaines dans l'année, en précisions.
   - Volume moyen | nombre | km par semaine | 0-200
   - Sorties par semaine | nombre | sorties | 0-14
   - Plus longue sortie récente | nombre | km | 0-50
7. VMA : valeur, date et type du dernier test.
   - VMA | nombre | km/h | 8-25
   - Date du test | date
   - Type de test | choix | demi-Cooper, Cooper, VAMEVAL, piste, estimation, autre
8. FC max mesurée, et FC de repos si elle est connue.
   - FC max | nombre | bpm | 140-230
   - FC de repos | nombre | bpm | 30-100 | facultatif

## Disponibilités
9. Combien de séances de course par semaine peux-tu faire, et quels jours ? Coche tous les jours où tu peux courir ; le coach y place les séances. Il en programme aujourd'hui au plus 3 par semaine, quel que soit ton choix.
   - Séances par semaine | nombre | séances | 1-7
   - Jours possibles | jours | au moins Séances par semaine
   - Sortie longue | jour
   - Séance de qualité | jour | facultatif
10. Le temps disponible : durée maximale d'une séance en semaine, et pour la sortie longue le week-end.
   - Séance en semaine, au plus | nombre | min | 20-240
   - Sortie longue, au plus | nombre | min | 30-240
11. L'autre sport : lequel, quel jour, combien de temps, et à quelle intensité habituelle. Le coach ne le voit pas dans Intervals.icu ; un sport intense compte comme une journée dure.
   - Sport (ou « aucun ») | texte
   - Jour | jour | facultatif
   - Durée | nombre | min | 10-300 | facultatif
   - Intensité | choix | tranquille, intense, variable | facultatif
12. Les périodes sans entraînement normal (vacances, déplacements, gros pics de travail), avec leurs dates. À tenir à jour.
13. Facultatif : les séances que tu aimes, et celles que tu évites.

## Matériel et lieux
14. Montre, piste, club, côtes à proximité.
   - Montre | texte
   - Piste | choix | oui, non
   - Club | choix | oui, non
   - Côtes à proximité | choix | oui, non
15. Renforcement musculaire : en fais-tu déjà, combien de fois par semaine, et avec quel matériel ?
   - Renforcement | choix | aucun, 1 fois par semaine, 2 fois par semaine, 3 fois ou plus
   - Matériel | choix | salle, poids, poids du corps, aucun | facultatif

## Santé
16. Facultatif : blessures passées ou points fragiles à surveiller.
17. Facultatif : gels ou boissons déjà testés en courant, et troubles digestifs éventuels.

Une fiche neuve reprend les titres de sections ci-dessus, à partir de « Objectif », dans cet ordre, avec en en-tête `status: à compléter` (ou `complète`), `mis_a_jour: AAAA-MM-JJ` et, dès qu'elle est connue, `date_course: AAAA-MM-JJ`. Une fiche existante à laquelle il manque des réponses garde `status: à compléter` : l'étape 02 rappelle alors au coureur les questions restantes.
