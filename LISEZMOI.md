# Coach Marathon (V2)

Petite application locale pour piloter ta préparation sans passer par le site Intervals.icu.
Elle lit et écrit dans ton compte Intervals.icu via son API officielle.

## Ce qu'elle fait

| Onglet | Contenu |
|---|---|
| Tableau de bord | Semaine en cours (km, sorties, prévu/réalisé), forme (condition, fatigue), séances des 14 prochains jours, dernières sorties |
| Séances | Créer une séance à partir de 16 modèles (course-marche pour débuter, footing, récupération, accélérations, sortie longue, progressif, allure marathon, seuil, tempo, VMA courte et longue, fartlek, côtes, test VMA), chacun avec son intérêt, quand le placer et à quelle allure ; la modifier, la supprimer. Les séances des 7 prochains jours partent sur ta Garmin. |
| Ressenti | Fatigue, sommeil, courbatures, stress, humeur, motivation, blessure, commentaire. Note de chaque sortie (effort perçu 1-10 et sensation). |
| Progression | Volume hebdomadaire (alerte si hausse de plus de 10 %), courbes condition/fatigue, allure moyenne comparée à l'allure marathon |
| Coach IA | Claude prépare des ajustements de tes 14 prochains jours d'après tes sorties, ton ressenti et ta forme. Tu les charges, tu coches ce que tu acceptes, puis « Appliquer ». |
| Réglages | Calcul de la VMA à partir du test demi-Cooper, tableau des allures, enregistrement de l'allure seuil |

**Sécurité :** si tu signales une douleur (blessure ≥ « Tiraillement » ou courbatures fortes),
un bandeau rouge recommande le repos ou une consultation. L'application ne remplace pas un avis médical.

## Coach IA : comment l'utiliser (avec ton abonnement Claude, sans API payante)

1. Dans Claude Code, ouvert sur ce dossier, demande : « prépare les ajustements de mes séances ».
   Claude suit les deux étapes du dossier `etapes/` : il lit tes données (`coach-cli.js contexte`), écrit sa proposition
   dans `coach-ia/proposition.json`, puis la passe aux garde-fous (`coach-cli.js verifier`), qui écrivent leur verdict
   dans `coach-ia/check.md`. Ses consignes sont dans `AGENTS.md` et dans la fiche `CONTEXT.md` de chaque étape.
2. Dans l'application, onglet **Coach IA**, clique sur « Charger la proposition préparée ».
3. Coche ce que tu acceptes, puis clique sur « Appliquer la sélection ». Une séance modifiée est recréée,
   pour repartir sur ta montre.

Pour savoir où en est le cycle, demande « où en est-on ? » : Claude le lit dans les fichiers de `coach-ia/`.

Claude n'écrit jamais lui-même dans Intervals.icu : c'est toi qui appliques, depuis l'application.
Le dossier `coach-ia/` contient tes données de santé, dont ta fiche coureur (`coureur.md` : VMA, allures, objectif) :
il n'est jamais publié sur GitHub. L'onglet **Ma fiche** de l'application montre ce qui est rempli ; pour la remplir,
clique sur « Compléter ma fiche » (ou « Modifier » à côté d'une question) : un parcours guidé pose une question
à la fois et enregistre à chaque étape.

Autre option, sans conversation : le bouton « Analyse automatique (abonnement Claude) » lance Claude Code en arrière-plan
(`claude -p`) avec ton abonnement : aucune clé API, rien à payer en plus. L'analyse prend quelques minutes et compte
dans les limites d'utilisation de ton abonnement. Claude n'y a aucun outil : il reçoit tes données et répond, sans pouvoir
lancer de commande, lire tes fichiers ni aller sur internet. Sa proposition passe ensuite par les mêmes garde-fous.
Il faut Claude Code installé et connecté une fois : dans un terminal, tape `claude auth login`.

## Coach IA : les garde-fous

Les propositions de Claude sont vérifiées par des règles écrites dans le code (`coach.js`), pas par Claude :

- **Douleur** signalée dans les 3 derniers jours (blessure, courbatures fortes, ou mot comme « douleur », « genou »… en commentaire) :
  Claude n'est pas appelé ; l'application propose le repos sur 3 jours et recommande de consulter si ça persiste.
- **Volume** : au plus +10 % par semaine. Les distances sont recalculées par le code à partir du déroulé (on ne se fie pas aux chiffres de Claude).
- **Semaine allégée** (80 % max) après 3 semaines sans baisse.
- **Fatigue haute** (fatigue ≥ « Haut » ou forme très négative) : seulement des séances faciles (ni intenses, ni soutenues comme l'allure marathon).
- **Facile / difficile** : au plus 2 séances intenses ou soutenues par semaine, jamais deux jours de suite (sorties intenses déjà faites comprises).
- **Pas de pic** : aucune séance plus longue de plus de 10 % que ta plus longue sortie des 30 derniers jours (en distance pour les étapes en km, en durée pour les étapes en minutes). Et aucune séance de plus de 3 h.
- **Type de séance** : chaque séance proposée vient de la bibliothèque (`public/seances.js`) ; l'intensité retenue est la plus haute entre celle annoncée par Claude, celle du type et celle que le code lit dans le déroulé.
- **3 sorties par semaine** au maximum, une seule par jour, rien dans le passé ni au-delà de 14 jours.
- **Tests protégés** : une séance dont le nom contient « test » n'est jamais modifiée par Claude.
- Pas de cibles d'allure tant que l'allure seuil n'est pas réglée ; jamais de mélange allure / fréquence cardiaque.
- **Rien n'est appliqué sans toi** : tu coches, tu confirmes. Ta sélection est revérifiée avant l'envoi.

Une proposition qui enfreint une règle est affichée comme **bloquée**, avec la raison ; elle ne peut pas être appliquée.
Tests des garde-fous (sans appel payant) : `npm test`.

## Installation (une seule fois)

1. Node.js doit être installé (version 20.6 ou plus).
2. Dans ce dossier, ouvre le fichier `.env` avec le Bloc-notes.
3. Remplace `colle-ta-cle-ici` par ta clé API Intervals.icu
   (Intervals.icu > Paramètres > Paramètres développeur > Clé API > view). Enregistre.

4. Facultatif, seulement pour l'analyse automatique : installe Claude Code (https://code.claude.com) puis, dans un
   terminal, tape `claude auth login` et connecte-toi avec ton compte Claude (Pro, Max…). À faire une seule fois.
   Sans Claude Code, tout le reste de l'application fonctionne.

Ne partage jamais le fichier `.env`. Si tu penses que ta clé a fuité, régénère-la dans Intervals.icu.

## Lancement

Double-clique sur `lancer.cmd`. Ton navigateur s'ouvre sur http://127.0.0.1:8787.
Laisse la fenêtre noire ouverte pendant l'utilisation ; ferme-la pour arrêter.

## Comment c'est construit

- `server.js` : petit serveur local. Il garde la clé API, n'accepte que des actions précises
  (liste blanche), et refuse les requêtes venant d'autres sites que l'application.
- `coach-cli.js` : commandes en lecture seule utilisées par Claude (export du contexte, vérification d'une proposition).
- `AGENTS.md` : l'entrée pour Claude (règles toujours actives, où aller pour chaque tâche). `CLAUDE.md` ne fait qu'y renvoyer.
- `CONTEXT.md`, `etapes/`, `setup/` : le cycle de coaching, organisé selon la méthode ICM : un dossier par étape, chacun avec
  sa fiche `CONTEXT.md` (ce qu'elle lit, ce qu'elle fait, ce qu'elle écrit, et sa vérification).
  `_tools/links.py` vérifie que les liens et les chemins de ces fiches existent.
- `coach.js` : le coach IA (contexte envoyé à Claude, lancement de Claude Code `claude -p`, garde-fous). Aucune dépendance à installer.
- `public/seances.js` : la bibliothèque des types de séances (à quoi chacune sert, quand la placer, à quelle allure, modèle de déroulé),
  lue à la fois par l'onglet Séances et par les consignes du coach IA.
- `test/` : tests des garde-fous.
- `public/` : l'interface (HTML, CSS, JavaScript).
- L'application ne stocke aucune donnée : tout est dans ton compte Intervals.icu. Seuls les fichiers du coach IA
  (dossier `coach-ia/`) restent sur ton PC.
- Quand tu lances une analyse, un résumé de tes 4 dernières semaines (sorties, ressenti, forme, séances prévues)
  est envoyé à l'API Claude d'Anthropic.
