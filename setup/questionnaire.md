# Questionnaire - remplir la fiche coureur une seule fois

Les réponses vont dans `coach-ia/coureur.md` (privé, jamais versionné), sous la section indiquée. Chaque cycle relit cette fiche : aucun cycle ne doit reposer ces questions. Quand une réponse change (nouveau test VMA, autres jours d'entraînement), mets la fiche à jour et change sa date `mis_a_jour`.

1. Objectif : quelle course, à quelle date exacte, en quel temps ? → `## Objectif`, et la date aussi dans l'en-tête (`date_course: AAAA-MM-JJ`) : le coach en déduit la phase de préparation.
2. Course de préparation (10 km ou semi) : laquelle, à quelle date ? → `## Objectif`
3. Volume maximal par semaine, et longueur de la plus longue sortie. → `## Objectif`
4. VMA : valeur, date et type du dernier test. → `## Niveau`
5. FC max mesurée, et FC de repos si elle est connue. → `## Niveau`
6. Jours de course : séance de qualité, footing, sortie longue ; jour de l'autre sport. → `## Disponibilités`
7. Montre, piste, club, côtes à proximité. → `## Matériel et lieux`
8. Facultatif : blessures passées ou points fragiles à surveiller. → `## Santé`

Une fiche neuve reprend ces titres de sections, dans cet ordre, avec en en-tête `status: à compléter` (ou `complète`), `mis_a_jour: AAAA-MM-JJ` et, dès qu'elle est connue, `date_course: AAAA-MM-JJ`.
