# Coach Marathon (V1)

Petite application locale pour piloter ta préparation sans passer par le site Intervals.icu.
Elle lit et écrit dans ton compte Intervals.icu via son API officielle.

## Ce qu'elle fait

| Onglet | Contenu |
|---|---|
| Tableau de bord | Semaine en cours (km, sorties, prévu/réalisé), forme (condition, fatigue), séances des 14 prochains jours, dernières sorties |
| Séances | Créer une séance (modèles : footing, seuil, VMA, sortie longue, test VMA), la modifier, la supprimer. Les séances des 7 prochains jours partent sur ta Garmin. |
| Ressenti | Fatigue, sommeil, courbatures, stress, humeur, motivation, blessure, commentaire. Note de chaque sortie (effort perçu 1-10 et sensation). |
| Progression | Volume hebdomadaire (alerte si hausse de plus de 10 %), courbes condition/fatigue, allure moyenne comparée à l'allure marathon |
| Réglages | Calcul de la VMA à partir du test demi-Cooper, tableau des allures, enregistrement de l'allure seuil |

**Sécurité :** si tu signales une douleur (blessure ≥ « Tiraillement » ou courbatures fortes),
un bandeau rouge recommande le repos ou une consultation. L'application ne remplace pas un avis médical.

## Installation (une seule fois)

1. Node.js doit être installé (version 20.6 ou plus).
2. Dans ce dossier, ouvre le fichier `.env` avec le Bloc-notes.
3. Remplace `colle-ta-cle-ici` par ta clé API Intervals.icu
   (Intervals.icu > Paramètres > Paramètres développeur > Clé API > view). Enregistre.

Ne partage jamais le fichier `.env`. Si tu penses que ta clé a fuité, régénère-la dans Intervals.icu.

## Lancement

Double-clique sur `lancer.cmd`. Ton navigateur s'ouvre sur http://127.0.0.1:8787.
Laisse la fenêtre noire ouverte pendant l'utilisation ; ferme-la pour arrêter.

## Comment c'est construit

- `server.js` : petit serveur local, sans dépendance. Il garde la clé API, n'accepte que des actions précises
  (liste blanche), et refuse les requêtes venant d'autres sites que l'application.
- `public/` : l'interface (HTML, CSS, JavaScript).
- Aucune donnée n'est stockée par l'application : tout est dans ton compte Intervals.icu.
