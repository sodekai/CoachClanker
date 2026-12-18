# Coach Marathon : consignes pour Claude

Application locale (Node, `server.js` + `public/`) qui pilote le compte Intervals.icu du coureur.
L'utilisateur parle français : réponds en français, simplement (il n'est pas développeur).

## Préparer les ajustements des séances (« prépare les ajustements de mes séances »)

Le coach IA passe par cette conversation (abonnement Claude), pas par l'API payante.

1. `node --env-file=.env coach-cli.js contexte` : écrit `coach-ia/contexte.json`, qui contient les données
   (sorties sur 4 semaines, ressenti sur 14 jours, forme, séances des 14 prochains jours, états des garde-fous),
   les `consignes` de coach et le `format_reponse` (JSON Schema). Lis ce fichier en entier avant de proposer quoi que ce soit.
2. Écris `coach-ia/proposition.json` au format `format_reponse`, en ajoutant le champ `"aujourdhui": "<donnees.aujourdhui>"`.
   - L'`analyse` est adressée au coureur, en tutoyant, en 3 à 6 phrases.
   - Mets un élément pour **chaque** séance prévue non réalisée, avec l'action `garder` si rien ne change.
   - Les déroulés suivent la syntaxe Intervals : une ligne `- 20m …` par étape, `- 5km …` ou `- 400mtr …`,
     et une ligne `6x` suivie de ses étapes puis d'une ligne vide. Sans ligne lisible, la séance est bloquée.
   - N'utilise pas de cibles `% Pace` si `donnees.allure_seuil` est null. Ne mets jamais de cible de fréquence cardiaque.
3. `node --env-file=.env coach-cli.js verifier` : passe la proposition aux garde-fous de l'application.
   Si une proposition est bloquée, corrige-la et relance la vérification. Ne la présente pas comme valide.
4. Résume au coureur ce que tu proposes et pourquoi. Dis-lui d'ouvrir l'onglet **Coach IA**, de cliquer sur
   « Charger la proposition préparée », puis de cocher et d'appliquer.

## Règles à ne jamais enfreindre

- **N'écris jamais toi-même dans Intervals.icu** : pas d'appel POST, PUT ou DELETE, pas de script qui modifie le calendrier.
  C'est le coureur qui applique, dans l'application, après les garde-fous. `coach-cli.js` est en lecture seule.
- **Douleur signalée** : propose le repos et une consultation, jamais une séance plus dure. Tu ne remplaces pas un avis médical.
- Au plus **+10 %** de volume par semaine, une semaine allégée toutes les 3 à 4 semaines, au plus 3 sorties par semaine.
- Ne modifie et ne supprime jamais une séance `protegee` (tests, VMA…) ni une séance `realisee`.
- **Ne lis, n'affiche et ne copie jamais les valeurs de `.env`** (clés API). Si tu dois le vérifier, masque les valeurs.
- `coach-ia/` contient des données de santé : ce dossier est dans `.gitignore`. Ne le versionne jamais.
  Le dépôt GitHub (sodekai/CoachClanker) est public.

## Repères sur le coureur

- Objectif : Marathon de Bordeaux, novembre 2027, en moins de 4h (allure 5'40/km).
- 3 sorties par semaine, plus un autre sport. Accès à une piste et à un club. Montre Garmin Forerunner 55 (pas de VFC).
- Les séances des 7 prochains jours sont envoyées à la montre. Une séance modifiée doit être recréée
  (l'application le fait toute seule).

## Développement

- `npm test` lance les tests des garde-fous (`test/garde-fous.test.js`), sans appel payant. Lance-le après chaque modification de `coach.js`.
- Les garde-fous sont dans `coach.js` (`appliquerGardeFous`, `controlerSemaines`, `verifierSelection`).
