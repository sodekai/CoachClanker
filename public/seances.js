// Coach Marathon - bibliothèque des séances
//
// Source unique, lue par l'interface (modèles de l'onglet Séances) et par le coach IA (coach.js : consignes
// envoyées à Claude, intensité minimale de chaque type pour les garde-fous).
// Chaque type dit à quoi il sert, quand le placer, à quelle intensité, et donne un déroulé au format Intervals.icu :
//   - "pace"  : cibles en % de l'allure seuil (valables seulement si l'allure seuil est réglée) ;
//   - "texte" : sans cible, l'allure décrite en mots (sensations, aisance respiratoire).
// Règle de l'application : allure seuil = 85 % de la VMA, donc % allure seuil = % VMA ÷ 0,85.
// Contraintes du format (vérifiées par les tests) : "m" = minutes, mètres en "mtr", répétitions "8x" sur une ligne
// puis une ligne vide, pas de répétitions imbriquées, et le nom + le texte doivent dire l'intensité du type.
(function (racine) {
  "use strict";

  const SEANCES = [
    // ----- Endurance -----
    {
      id: "course_marche",
      nom: "Course-marche (débutant)",
      famille: "endurance",
      intensite: "facile",
      but: "Démarrer, ou reprendre après une longue coupure, sans brûler les étapes : alterner course très lente et marche permet de cumuler du temps sur les jambes avec moins de fatigue, le temps que les muscles, les tendons et les os s'habituent aux chocs.",
      quand: "Seulement pour un coureur qui ne tient pas encore 30 min de course continue sans douleur, ou qui reprend après une longue coupure (après une blessure, seulement avec l'accord d'un médecin). Elle remplace alors les footings et la sortie longue : jusqu'à 3 fois par semaine, avec un jour sans course entre deux. Aucune séance soutenue ou intense pendant cette période. Augmente la part de course par petits paliers (1 min de course et 2 min de marche, puis 2 et 2, 3 et 1, 5 et 1, 8 et 1…), un palier seulement quand le précédent passe sans douleur. Passe au footing quand 30 min de course continue passent sans douleur.",
      allure: "Course très lente, en aisance respiratoire : tu peux parler en phrases complètes (effort 3 sur 10). Marche active entre deux. Si tu es essoufflé, ralentis ou marche plus longtemps.",
      cible: "course 70-76 % Pace, marche sans cible",
      modele: {
        nom: "Course-marche 8 x (1 min course, 2 min marche)",
        pace: "Course-marche : course très lente (tu peux parler), marche active entre deux\n- Marche active 5m\n\n8x\n- 1m 70-76% Pace\n- Marche 2m\n\n- Marche active 5m",
        texte: "Course-marche : course très lente (tu peux parler), marche active entre deux\n- Marche active 5m\n\n8x\n- Course très lente 1m\n- Marche 2m\n\n- Marche active 5m",
      },
    },
    {
      id: "footing",
      nom: "Footing (endurance fondamentale)",
      famille: "endurance",
      intensite: "facile",
      but: "Construire le moteur aérobie (cœur, capillaires, mitochondries) et la solidité des tendons, sans fatigue : c'est l'essentiel de l'entraînement d'un marathonien.",
      quand: "Toute l'année, à chaque phase : 1 à 2 fois par semaine avec 3 sorties.",
      allure: "Aisance respiratoire : tu peux parler en phrases complètes (environ 60-70 % VMA, effort 3-4 sur 10). Ralentis s'il le faut, même beaucoup.",
      cible: "74-81 % Pace",
      modele: {
        nom: "Footing 40 min",
        pace: "Footing en aisance respiratoire (tu peux parler)\n- 40m 74-81% Pace",
        texte: "Footing en aisance respiratoire (tu peux parler)\n- Footing facile 40m",
      },
    },
    {
      id: "recuperation",
      nom: "Footing de récupération",
      famille: "endurance",
      intensite: "facile",
      but: "Garder la régularité après une séance exigeante, sans ajouter de fatigue.",
      quand: "Rarement utile à 3 sorties par semaine : un jour de repos fait aussi bien (aucun bénéfice propre démontré). Seulement en semaine allégée ou en reprise ; court (20 à 35 min).",
      allure: "Très lent, plus lent qu'un footing (effort 2-3 sur 10).",
      cible: "70-76 % Pace",
      modele: {
        nom: "Récupération 30 min",
        pace: "Footing de récupération, très lent\n- 30m 70-76% Pace",
        texte: "Footing de récupération, très lent\n- Footing très facile 30m",
      },
    },
    {
      id: "footing_accelerations",
      nom: "Footing + accélérations (lignes droites)",
      famille: "endurance",
      intensite: "facile",
      but: "Garder de la vivacité et une foulée efficace (coordination, économie de course) sans fatigue : un rappel de vitesse très court.",
      quand: "Toute l'année, une fois par semaine en fin de footing ; idéal en phase de foncier et dans les jours qui précèdent une course.",
      allure: "4 à 8 accélérations de 15-20 s, progressives jusqu'à environ l'allure 5 km, relâchées, jamais en sprint ; récupération complète en trottinant. Sans cible d'allure (trop courtes pour la montre).",
      cible: "footing 74-81 % Pace, accélérations sans cible",
      modele: {
        nom: "Footing + 6 accélérations",
        pace: "Footing facile, puis 6 accélérations progressives (rapide mais relâché, pas un sprint)\n- 30m 74-81% Pace\n\n6x\n- Accélération progressive 20s\n- Trot récupération 1m\n\n- 5m 74-81% Pace",
        texte: "Footing facile, puis 6 accélérations progressives (rapide mais relâché, pas un sprint)\n- Footing facile 30m\n\n6x\n- Accélération progressive 20s\n- Trot récupération 1m\n\n- Footing facile 5m",
      },
    },
    {
      id: "sortie_longue",
      nom: "Sortie longue",
      famille: "endurance",
      intensite: "facile",
      but: "La séance clé du marathon : apprendre au corps à durer (endurance, économie des réserves de sucre, utilisation des graisses, résistance des muscles et des tendons, mental).",
      quand: "Une fois par semaine, toute l'année. Allonge de 10 % au plus par rapport à ta plus longue sortie des 30 derniers jours ; les plus longues (2h45 à 3h, au moins 25 km) entre 8 et 4 semaines avant la course. Pas de séance intense la veille ni le lendemain.",
      allure: "Comme un footing, régulière, voire un peu plus lente. Au-delà d'1h15, emporte à boire et entraîne-toi à manger (gel, boisson sucrée).",
      cible: "74-80 % Pace",
      modele: {
        nom: "Sortie longue 1h10",
        pace: "Sortie longue en endurance, régulière (tu peux parler)\n- 70m 74-80% Pace",
        texte: "Sortie longue en endurance, régulière (tu peux parler)\n- Sortie longue facile 70m",
      },
    },

    // ----- Allure spécifique -----
    {
      id: "progressif",
      nom: "Footing progressif",
      famille: "specifique",
      intensite: "moderee",
      but: "Apprendre à accélérer en restant relâché et à finir fort : une séance de qualité douce, peu fatigante.",
      quand: "Toutes phases, comme séance de qualité légère (reprise, foncier). Avant la phase spécifique, elle remplace la séance de qualité de la semaine, elle ne s'y ajoute pas.",
      allure: "Par tiers : facile, puis allure marathon, puis un peu plus vite sans dépasser l'allure semi (effort qui monte de 3 à 6 sur 10).",
      cible: "74-81 puis 84-88 puis 88-93 % Pace",
      modele: {
        nom: "Footing progressif 45 min",
        pace: "Footing progressif par tiers\n- 15m 74-81% Pace\n- 15m 84-88% Pace\n- 15m 88-93% Pace",
        texte: "Footing progressif par tiers\n- Footing facile 15m\n- Allure marathon 15m\n- Un peu plus vite que l'allure marathon 15m",
      },
    },
    {
      id: "sortie_longue_progressive",
      nom: "Sortie longue progressive (fin rapide)",
      famille: "specifique",
      intensite: "moderee",
      but: "Apprendre à accélérer en fin de course sur des jambes fatiguées, comme au marathon, sans le coût d'une séance dure.",
      quand: "Phases de développement et spécifique, une sortie longue sur deux ou trois au plus, quand la sortie longue facile atteint au moins 1h15. En développement, fin plus courte (10 à 15 min), et elle compte comme la séance de qualité de la semaine.",
      allure: "Les trois quarts en endurance facile, puis le dernier quart progressivement jusqu'à l'allure marathon, jamais au-delà.",
      cible: "74-80 puis 84-88 % Pace",
      modele: {
        nom: "Sortie longue progressive 1h20",
        pace: "Sortie longue progressive : facile, puis fin à allure marathon\n- 60m 74-80% Pace\n- 20m 84-88% Pace",
        texte: "Sortie longue progressive : facile, puis fin à allure marathon\n- Sortie longue facile 60m\n- Fin progressive jusqu'à l'allure marathon 20m",
      },
    },
    {
      id: "allure_marathon",
      nom: "Allure marathon (AS42)",
      famille: "specifique",
      intensite: "moderee",
      but: "Graver l'allure du marathon dans les jambes et dans la tête, et la rendre plus économique.",
      quand: "Phase spécifique (les 12 à 16 dernières semaines), une fois par semaine ou en alternance avec le seuil : de 2 x 10 min jusqu'à 3 x 15-20 min.",
      allure: "L'allure visée au marathon : soutenue mais confortable, phrases courtes possibles (effort 5-6 sur 10) ; récupérations en footing.",
      cible: "allure marathon en % Pace (voir Allures)",
      modele: {
        nom: "Allure marathon 3 x 10 min",
        pace: "Échauffement\n- 15m 74-81% Pace\n\n3x\n- 10m 85-88% Pace\n- 3m 74-81% Pace\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 15m\n\n3x\n- Allure marathon 10m\n- Footing facile 3m\n\nRetour au calme\n- Footing facile 10m",
      },
    },
    {
      id: "sortie_longue_allure_marathon",
      nom: "Sortie longue avec allure marathon",
      famille: "specifique",
      intensite: "moderee",
      but: "La séance la plus spécifique : courir à l'allure du marathon dans la fatigue d'une longue sortie, et tester ravitaillement, chaussures et tenue.",
      quand: "Phase spécifique, toutes les 2 à 3 semaines, quand la sortie longue facile atteint au moins 1h45 ; la dernière environ 3 semaines avant la course.",
      allure: "Blocs à allure marathon (soutenu mais confortable), le reste en endurance facile.",
      cible: "74-80 % Pace, blocs à allure marathon (voir Allures)",
      modele: {
        nom: "Sortie longue 1h40 dont 2 x 15 min allure marathon",
        pace: "Sortie longue avec blocs à allure marathon\n- 40m 74-80% Pace\n\n2x\n- 15m 85-88% Pace\n- 5m 74-80% Pace\n\n- 20m 74-80% Pace",
        texte: "Sortie longue avec blocs à allure marathon\n- Sortie longue facile 40m\n\n2x\n- Allure marathon 15m\n- Footing facile 5m\n\n- Footing facile 20m",
      },
    },

    // ----- Seuil -----
    {
      id: "seuil",
      nom: "Seuil fractionné",
      famille: "seuil",
      intensite: "dure",
      but: "Repousser ton seuil, l'allure la plus rapide que tu tiens longtemps sans t'asphyxier : un des meilleurs leviers pour le semi et le marathon.",
      quand: "Phases de développement et spécifique, une fois par semaine au plus, au moins 48 h avant la sortie longue (en alternance avec la VMA, puis avec l'allure marathon). Allonge les fractions avant d'accélérer : 3 x 6 min, 3 x 8, 3 x 10, 2 x 15 min, puis 20-25 min en continu (tempo). Au plus 10-12 % du temps de course de la semaine au seuil, soit environ 15-25 min à 25-35 km par semaine.",
      allure: "Soutenu mais contrôlé : quelques mots seulement (environ 82-85 % VMA, effort 7 sur 10 au plus). L'allure cible est un plafond, la même sur toutes les fractions : si elle ne tient plus, ralentis de 5-10 s/km, puis arrête. Lis le cardio seulement après la 3e minute ; en côte, au vent ou à la chaleur, cours à l'effort.",
      cible: "97-100 % Pace (100 % = plafond)",
      modele: {
        nom: "Seuil 3 x 8 min",
        pace: "Échauffement\n- 20m 74-81% Pace\n\n3x\n- 8m 97-100% Pace\n- 2m 70-78% Pace\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 20m\n\n3x\n- Seuil soutenu mais contrôlé 8m\n- Trot 2m\n\nRetour au calme\n- Footing facile 10m",
      },
    },
    {
      id: "tempo",
      nom: "Seuil continu (tempo)",
      famille: "seuil",
      intensite: "dure",
      but: "Tenir une allure soutenue sans coupure : endurance au seuil et mental, très utiles au semi et au marathon.",
      quand: "Après un 2 x 15 min de seuil fractionné réussi, en phases de développement et spécifique, une fois par semaine au plus, à la place du seuil fractionné : 20 à 40 min en continu ; plus de 30 min d'un seul tenant seulement à partir d'environ 35 km par semaine.",
      allure: "Juste en dessous du seuil et nettement plus vite que ton allure marathon : soutenu et régulier, phrases courtes possibles (effort 6 sur 10 au plus). Le cardio dérive sur un effort long : ne règle pas ton allure dessus.",
      cible: "95-98 % Pace, et au moins l'allure marathon + 1,5 point",
      modele: {
        nom: "Tempo 20 min",
        pace: "Échauffement\n- 20m 74-81% Pace\n\nTempo\n- 20m 95-98% Pace\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 20m\n\nTempo\n- Tempo soutenu et régulier 20m\n\nRetour au calme\n- Footing facile 10m",
      },
    },

    // ----- VMA, fartlek et côtes -----
    {
      id: "vma_courte",
      nom: "VMA courte (30/30, 200 à 400 m)",
      famille: "vma",
      intensite: "dure",
      but: "Développer la VMA, le plafond du moteur aérobie, et la vitesse de foulée : il permet ensuite de tenir plus vite le seuil et l'allure marathon.",
      quand: "Phases de foncier (après 4 semaines de régularité) et de développement, une fois par semaine au plus : 6 à 10 min de course rapide au total pour commencer.",
      allure: "Vite mais régulier, sans sprinter (95-105 % VMA, effort 8-9 sur 10) : toutes les fractions à la même allure.",
      cible: "115-122 % Pace, récupérations 60-70 % Pace",
      modele: {
        nom: "VMA courte 2 x 8 x 30/30",
        pace: "Échauffement\n- 20m 74-81% Pace\n\n8x\n- 30s 115-122% Pace\n- 30s 60-70% Pace\n\n- Récupération trot 3m\n\n8x\n- 30s 115-122% Pace\n- 30s 60-70% Pace\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 20m\n\n8x\n- 30s vite et régulier\n- 30s trot\n\n- Récupération trot 3m\n\n8x\n- 30s vite et régulier\n- 30s trot\n\nRetour au calme\n- Footing facile 10m",
      },
    },
    {
      id: "vma_longue",
      nom: "VMA longue (800 à 1000 m)",
      famille: "vma",
      intensite: "dure",
      but: "Tenir longtemps près de la VMA : un fort stimulus pour le cœur et la capacité à durer vite, et une transition vers le seuil.",
      quand: "Phase de développement, après quelques séances de VMA courte, une fois par semaine au plus : de 3-4 x 400 m à 3 x 800 m, puis 3 x 1000 m vers 35-40 km par semaine ; environ 8 % du volume de la semaine au plus.",
      allure: "90-95 % VMA, entre ton allure 5 km et 10 km (effort 8 sur 10) ; récupération en trottinant, d'une durée proche de l'effort.",
      cible: "108-112 % Pace, récupérations 60-70 % Pace",
      modele: {
        nom: "VMA longue 3 x 1000 m",
        pace: "Échauffement\n- 20m 74-81% Pace\n\n3x\n- 1km 108-112% Pace\n- 4m 60-70% Pace\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 20m\n\n3x\n- 1km soutenu et régulier\n- Trot 4m\n\nRetour au calme\n- Footing facile 10m",
      },
    },
    {
      id: "fartlek",
      nom: "Fartlek (jeu d'allures)",
      famille: "vma",
      intensite: "dure",
      but: "Jouer avec l'allure, comme les Suédois qui l'ont inventé : un travail de VMA et de seuil plus libre et moins stressant que la piste, idéal pour découvrir l'intensité.",
      quand: "Phases de foncier et de développement, une fois par semaine au plus ; parfait comme première séance rapide. Le « Mona » (20 min) peut se refaire comme repère de forme.",
      allure: "Parties rapides entre l'allure 10 km et 5 km (effort 7-8 sur 10) ; récupérations « flottantes » : on ralentit sans trottiner, vers l'allure marathon.",
      cible: "parties rapides 108-125 % Pace, récupérations 85-90 % Pace",
      modele: {
        nom: "Fartlek Mona 20 min",
        pace: "Échauffement\n- 15m 74-81% Pace\n\n2x\n- 90s 108-115% Pace\n- 90s 85-90% Pace\n\n4x\n- 60s 110-118% Pace\n- 60s 85-90% Pace\n\n4x\n- 30s 115-122% Pace\n- 30s 85-90% Pace\n\n4x\n- 15s 118-125% Pace\n- 15s 85-90% Pace\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 15m\n\n2x\n- 90s vite\n- 90s allure flottante\n\n4x\n- 60s vite\n- 60s allure flottante\n\n4x\n- 30s vite\n- 30s allure flottante\n\n4x\n- 15s vite\n- 15s allure flottante\n\nRetour au calme\n- Footing facile 10m",
      },
    },
    {
      id: "cotes",
      nom: "Côtes",
      famille: "vma",
      intensite: "dure",
      but: "Renforcer les jambes en courant (mollets, cuisses, fessiers) et développer la puissance et la VMA, avec moins de chocs qu'à plat.",
      quand: "Phases de foncier et de développement, une fois par semaine au plus, à la place de la VMA : pente de 5 à 8 %. Variante légère : 6 à 8 sprints en côte de 8-10 s en fin de footing, après au moins 4 semaines de lignes droites bien tolérées.",
      allure: "À l'effort, pas à l'allure (la pente fausse la montre) : montée dynamique à 8 sur 10, buste droit, bras actifs ; redescente en trottinant.",
      cible: "échauffement 74-81 % Pace, montées sans cible",
      modele: {
        nom: "Côtes 8 x 45 s",
        pace: "Échauffement\n- 20m 74-81% Pace\n\n8x\n- Montée dynamique 45s\n- Descente en trottinant 1m30s\n\nRetour au calme\n- 10m 74-81% Pace",
        texte: "Échauffement\n- Footing facile 20m\n\n8x\n- Montée dynamique 45s\n- Descente en trottinant 1m30s\n\nRetour au calme\n- Footing facile 10m",
      },
    },

    // ----- Tests -----
    {
      id: "test_vma",
      nom: "Test VMA (demi-Cooper)",
      famille: "test",
      intensite: "dure",
      but: "Mesurer ta VMA pour régler toutes tes allures d'entraînement.",
      quand: "En début de préparation, puis toutes les 8 à 12 semaines ; reposé, jamais en cas de douleur, de maladie ou de grosse fatigue.",
      allure: "À fond mais régulier sur 6 minutes. VMA (km/h) = distance en mètres ÷ 100.",
      cible: "sans cible",
      modele: {
        nom: "Test VMA - demi-Cooper 6 min",
        pace: "Test VMA demi-Cooper : la plus grande distance possible en 6 min, à allure régulière. Idéalement sur piste. VMA (km/h) = distance en mètres / 100. Ne pas faire si douleur, maladie ou grosse fatigue.\n\nÉchauffement\n- Footing très facile 20m\n\n3x\n- Accélération progressive 20s\n- Trot 1m40s\n\n- Récupération trot 2m\n\nTest\n- TEST 6 MIN à fond régulier 6m\n\nRetour au calme\n- Footing très facile 10m",
        texte: "Test VMA demi-Cooper : la plus grande distance possible en 6 min, à allure régulière. Idéalement sur piste. VMA (km/h) = distance en mètres / 100. Ne pas faire si douleur, maladie ou grosse fatigue.\n\nÉchauffement\n- Footing très facile 20m\n\n3x\n- Accélération progressive 20s\n- Trot 1m40s\n\n- Récupération trot 2m\n\nTest\n- TEST 6 MIN à fond régulier 6m\n\nRetour au calme\n- Footing très facile 10m",
      },
    },
  ];

  if (typeof module === "object" && module.exports) module.exports = SEANCES;
  else racine.SEANCES = SEANCES;
})(typeof window !== "undefined" ? window : globalThis);
