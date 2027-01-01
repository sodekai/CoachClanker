# Coach Marathon (V2)

Petite application Windows pour piloter ta préparation sans passer par le site Intervals.icu.
Elle lit et écrit dans ton compte Intervals.icu via son API officielle.

## Ce qu'elle fait

| Onglet | Contenu |
|---|---|
| Tableau de bord | Semaine en cours (km, sorties, prévu/réalisé), forme (condition, fatigue), séances des 14 prochains jours, dernières sorties. Clique sur une sortie faite : ses chiffres à gauche ; à droite, ton effort, ta sensation et ton commentaire, que tu peux modifier ; en bas, une discussion avec ton coach pour savoir comment la séance s'est passée. Clique sur une séance à venir : son déroulé avec les allures, et la même discussion pour poser tes questions avant de courir. |
| Séances | Créer une séance à partir de 16 modèles (course-marche pour débuter, footing, récupération, accélérations, sortie longue, progressif, allure marathon, seuil, tempo, VMA courte et longue, fartlek, côtes, test VMA), chacun avec son intérêt, quand le placer et à quelle allure ; la modifier, la supprimer. Les séances des 7 prochains jours partent sur ta Garmin. Les séances ratées des 7 derniers jours (prévues, mais sans sortie correspondante) y sont aussi listées : « Modifier » en remet une à aujourd'hui, ou au jour que tu choisis, de préférence un jour sans autre séance. |
| Ressenti | Fatigue, sommeil, courbatures, stress, humeur, motivation, blessure, commentaire. Note de chaque sortie (effort perçu 1-10, sensation, commentaire). |
| Progression | Les deux derniers mois, relus dans Intervals.icu à chaque lancement : volume hebdomadaire (alerte si hausse de plus de 10 %, sauf retour au volume d'avant une semaine allégée), courbes condition/fatigue, allure moyenne comparée à l'allure visée (celle de ta fiche) |
| Coach IA | Claude prépare des ajustements de tes 14 prochains jours d'après tes sorties, ton ressenti et ta forme. Tu coches ce que tu acceptes, puis « Envoyer les séances dans Intervals.icu ». |
| Réglages | Calcul de la VMA à partir du test demi-Cooper, tableau des allures, enregistrement de l'allure seuil (en entier la première fois, puis un cran à la fois) |

**Sécurité :** si tu signales une douleur (blessure ≥ « Tiraillement », courbatures fortes, ou douleur écrite en commentaire, du jour ou d'une sortie),
un bandeau rouge recommande le repos ou une consultation. L'application ne remplace pas un avis médical.

## Courir plus, courir plus vite : la règle suivie

- **Volume** : une seule hausse par cycle de 4 semaines, de 10 % au plus. Tu retrouves ton volume, tu montes, tu tiens, tu allèges
  (par exemple 30, 33, 33 puis 26 km). Le coach ne monte que si au moins deux signaux sur trois sont bons : fatigue et courbatures,
  sommeil et fréquence cardiaque de repos, footings faciles.
- **Vitesse** : tes allures ne montent qu'après un test VMA, toutes les 8 à 12 semaines, de préférence en semaine allégée. S'il dépasse
  d'au moins 0,5 km/h la VMA de ton réglage (50 m de plus en 6 minutes), l'onglet Réglages propose un cran de plus, environ 2 % ; attends
  au moins 4 semaines avant le cran suivant. Entre deux tests, tu cours vite un peu plus longtemps, à la même allure.
- **Un seul des deux à la fois** : une semaine où le volume monte, ni séance rapide plus longue, ni allures plus rapides.

C'est un usage d'entraîneurs prudent, pas une loi démontrée : aucune étude n'a comparé plusieurs rythmes.
Les preuves et les sources : [augmenter le volume et la vitesse](_shared/methodes/progression.md).

## Coach IA : comment l'utiliser (avec ton abonnement Claude, sans API payante)

1. Dans Claude Code, ouvert sur ce dossier, demande : « prépare les ajustements de mes séances ».
   Claude suit les deux étapes du dossier `etapes/` : il lit tes données (`coach-cli.js contexte`), écrit sa proposition
   dans `coach-ia/proposition.json`, puis la passe aux garde-fous (`coach-cli.js verifier`), qui écrivent leur verdict
   dans `coach-ia/check.md`. Ses consignes sont dans `AGENTS.md` et dans la fiche `CONTEXT.md` de chaque étape.
2. Dans l'application, onglet **Coach IA**, clique sur le lien « Charger la proposition préparée », sous les réglages du modèle.
3. Coche ce que tu acceptes, puis clique sur « Envoyer les séances dans Intervals.icu ». Une séance modifiée est recréée,
   pour repartir sur ta montre.

Pour savoir où en est le cycle, demande « où en est-on ? » : Claude le lit dans les fichiers de `coach-ia/`.

Claude n'écrit jamais lui-même dans Intervals.icu : c'est toi qui appliques, depuis l'application.
Le dossier `coach-ia/` contient tes données de santé, dont ta fiche coureur (`coureur.md` : VMA, allures, objectif) :
il n'est jamais publié sur GitHub. L'onglet **Ma fiche** de l'application montre ce qui est rempli ; pour la remplir,
clique sur « Compléter ma fiche » (ou « Modifier » à côté d'une question) : un parcours guidé pose une question
à la fois et enregistre à chaque étape.

Autre option, sans conversation : le bouton « Analyse automatique (abonnement Claude) » lance Claude Code en arrière-plan
(`claude -p`) avec ton abonnement : aucune clé API, rien à payer en plus. L'analyse prend quelques minutes, pendant lesquelles
l'onglet affiche en direct un résumé de la réflexion de Claude (souvent en anglais) puis sa réponse (un brouillon, tant que les garde-fous ne l'ont pas vérifiée). Elle compte
dans les limites d'utilisation de ton abonnement. Sous l'analyse, un chat te permet de demander une modification (« je n'ai pas le temps de courir dimanche, mets la séance aujourd'hui ») :
Claude met la proposition à jour, les garde-fous la revérifient, et rien n'est envoyé sans ton clic. Une douleur écrite dans ce chat mène au repos.
Sous le bouton, tu choisis le modèle de Claude et son effort
de réflexion (par défaut : Opus 5.6, effort élevé) ; ton choix est retenu. Claude n'y a aucun outil : il reçoit tes données et répond, sans pouvoir
lancer de commande, lire tes fichiers ni aller sur internet. De ta fiche, il ne reçoit que la course, la distance, le temps visé
et la date : il ne connaît ni tes jours disponibles, ni ton autre sport, donc vérifie les jours avant d'appliquer. Sa proposition passe ensuite par les mêmes garde-fous.

**Parler d'une séance faite** : clique sur la sortie dans le Tableau de bord, puis pose ta question en bas de la fenêtre. Le coach compare la séance prévue
à ce que tu as couru, tour par tour, avec ton ressenti. Il commente, mais ne modifie rien : pour changer tes prochaines séances, passe par l'onglet Coach IA.

**Poser une question sur une séance à venir** : clique dessus dans le Tableau de bord ou l'onglet Séances. Le coach explique à quoi elle sert, comment la courir,
et si elle te convient d'après tes sorties, ton ressenti et les séances voisines. Il ne la modifie pas : clique sur « Modifier la séance », ou passe par l'onglet Coach IA.
Si tu as signalé une douleur ces 3 derniers jours, le rappel de repos s'affiche avant sa première réponse.

Chaque question compte dans les limites de ton abonnement. La discussion n'est pas enregistrée : elle disparaît quand tu fermes l'application.

Il faut Claude Code installé et connecté une fois : dans un terminal, tape `claude auth login`.

## Coach IA : les garde-fous

Les propositions de Claude sont vérifiées par des règles écrites dans le code (`coach.js`), pas par Claude :

- **Douleur** signalée dans les 3 derniers jours (blessure, courbatures fortes, ou mot comme « douleur », « genou »… en commentaire, du jour ou d'une sortie) :
  Claude n'est pas appelé ; l'application propose le repos sur 3 jours et recommande de consulter si ça persiste.
- **Volume** : au plus +10 % par semaine, par rapport à la dernière semaine terminée (ou à la moyenne des 4 dernières si elle était presque vide, moins 30 % en cas de fatigue haute, de douleur récente ou de course). Les distances sont recalculées par le code à partir du déroulé (on ne se fie pas aux chiffres de Claude).
- **Semaine allégée** : après 3 semaines d'affilée sans baisse d'au moins 10 %, la semaine en cours est limitée à 80 % de la dernière semaine terminée.
- **Retour après une semaine allégée** : c'est le coach qui choisit, d'après ta fatigue, ton sommeil et tes footings faciles. Le code fixe la limite : le volume de la semaine d'avant, sans rien ajouter (après 30, 30, 30 puis 24 km : 30 km au plus). Ce retour est refusé (au plus +10 % par rapport à la semaine allégée) si ta fatigue est haute, si tu as signalé une douleur ces 14 derniers jours, pendant l'affûtage et les 2 semaines après ta course, ou si une autre course tombe cette semaine-là ou l'une des 2 précédentes. Pourquoi cette règle : [semaine allégée](_shared/methodes/semaine_allegee.md).
- **Fatigue haute** (fatigue ≥ « Haut » ou forme très négative) : seulement des séances faciles (ni intenses, ni soutenues comme l'allure marathon).
- **Facile / difficile** : au plus 2 séances intenses ou soutenues par semaine, jamais deux jours de suite (sorties intenses déjà faites comprises). Une course inscrite au calendrier compte comme une sortie intense ; tant qu'elle n'est pas courue, ses km ne comptent pas dans le volume de la semaine.
- **Pas de pic** : aucune séance plus longue de plus de 10 % que ta plus longue sortie des 30 derniers jours (en distance pour les étapes en km, en durée pour les étapes en minutes). Et aucune séance de plus de 3 h.
- **Type de séance** : chaque séance proposée porte un type de la bibliothèque (`public/seances.js`), ou « autre » ; l'intensité retenue est la plus haute entre celle annoncée par Claude, celle du type et celle que le code lit dans le déroulé.
- **3 sorties par semaine** au maximum, une seule par jour, rien dans le passé ni au-delà de 14 jours.
- **Tests et courses protégés** : une séance dont le nom contient « test », ou une course inscrite à ton calendrier, n'est jamais modifiée par Claude. Si tu es fatigué ou malade, reporte ton test toi-même dans l'onglet Séances.
- **Allure** : aucune cible plus rapide que celle du type de séance dans la bibliothèque (2 points de marge) : tes allures ne montent qu'après un test. Pas de cible tant que l'allure seuil n'est pas réglée ; jamais de zone (« Z5 Pace »), dont la vitesse dépend des réglages du compte, ni de mélange allure / fréquence cardiaque.
- **Rien n'est appliqué sans toi** : tu coches, tu confirmes. Au moment de l'envoi, l'application relit ton calendrier et ton ressenti et revérifie ta sélection. Si tu as signalé une douleur entre-temps, elle refuse tout ajout et toute séance intense, allongée, durcie ou avancée ; retirer ou alléger une séance reste possible. Une proposition se périme après 2 h.

Ces règles portent sur les changements proposés : une séance déjà dans ton calendrier et gardée telle quelle n'est jamais bloquée.
Le reste (une seule hausse de volume par cycle, 48 h entre la séance de qualité et la sortie longue, prérequis, phases, affûtage) est demandé à Claude dans ses consignes, sans contrôle par le code.

Une proposition qui enfreint une règle est affichée comme **bloquée**, avec la raison ; elle ne peut pas être appliquée.
Tests de l'application (sans appel payant ni accès à ton compte) : `npm test`.

## Installation (une seule fois)

1. Node.js doit être installé (version 22.12 ou plus).
2. Dans ce dossier, ouvre le fichier `.env` avec le Bloc-notes.
3. Remplace `colle-ta-cle-ici` par ta clé API Intervals.icu
   (Intervals.icu > Paramètres > Paramètres développeur > Clé API > view). Enregistre.
4. Double-clique sur `lancer.cmd` : la première fois, il installe la fenêtre de l'application (Electron, environ 160 Mo
   à télécharger, dans le dossier `node_modules/`).
5. Facultatif, seulement pour l'analyse automatique : installe Claude Code (https://code.claude.com) puis, dans un
   terminal, tape `claude auth login` et connecte-toi avec ton compte Claude (Pro, Max…). À faire une seule fois.
   Sans Claude Code, tout le reste de l'application fonctionne.

Ne partage jamais le fichier `.env`. Si tu penses que ta clé a fuité, régénère-la dans Intervals.icu.

## Lancement

Double-clique sur `lancer.cmd`. Coach Marathon s'ouvre dans sa propre fenêtre, sans navigateur. Ferme-la pour arrêter.
Si elle est déjà ouverte, elle repasse devant. Fermer la fenêtre arrête une analyse en cours, mais un envoi commencé vers
Intervals.icu va au bout. Zoom : Ctrl et +, Ctrl et -, Ctrl et 0.

## Comment c'est construit

- `main.js` : la fenêtre de l'application (Electron). Elle n'ouvre aucun port et ne peut afficher aucun autre site.
- `api.js` : répond à l'interface. Il garde la clé API et n'accepte que des actions précises (liste blanche).
- `coach-cli.js` : commandes en lecture seule utilisées par Claude (export du contexte, vérification d'une proposition).
- `AGENTS.md` : l'entrée pour Claude (règles toujours actives, où aller pour chaque tâche). `CLAUDE.md` ne fait qu'y renvoyer.
- `CONTEXT.md`, `etapes/`, `setup/` : le cycle de coaching, organisé selon la méthode ICM : un dossier par étape, chacun avec
  sa fiche `CONTEXT.md` (ce qu'elle lit, ce qu'elle fait, ce qu'elle écrit, et sa vérification).
  `_tools/links.py` vérifie que les liens et les chemins de ces fiches existent.
- `coach.js` : le coach IA (contexte envoyé à Claude, lancement de Claude Code `claude -p`, garde-fous).
- `public/seances.js` : la bibliothèque des types de séances (à quoi chacune sert, quand la placer, à quelle allure, modèle de déroulé),
  lue à la fois par l'onglet Séances et par les consignes du coach IA.
- `test/` : tests du coach, de l'application et de l'interface, sur des données fictives.
- `public/` : les écrans, affichés dans la fenêtre (HTML, CSS, JavaScript).
- L'application ne stocke aucune donnée : tout est dans ton compte Intervals.icu. Seuls les fichiers du coach IA
  (dossier `coach-ia/`) restent sur ton PC.
- Quand tu lances une analyse, un résumé de tes 4 dernières semaines (sorties et leurs commentaires, ressenti des 14 derniers jours, forme, séances prévues),
  avec ton objectif et la date de ta course, est envoyé à Claude (Anthropic). Quand tu lui parles d'une sortie, il reçoit aussi le détail de cette sortie et vos échanges ; d'une séance à venir, son déroulé et vos échanges. Dans une conversation, Claude lit aussi ta fiche coureur
  entière, santé comprise : elle lui est donc envoyée.
