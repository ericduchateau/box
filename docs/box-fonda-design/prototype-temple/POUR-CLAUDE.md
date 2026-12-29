# Animation « temple » de FONDA flex : version Claude Code

Pour l'architecte (Claude), relayé par Éric. Pièces jointes :
- `socle.html`, la maquette autonome, à ouvrir dans un navigateur (connexion nécessaire pour les polices et matter.js) ;
- `captures/` : la partie en cours, le cas « une colonne » et le temple complet.

## Écran

Il n'y a aucun texte d'accroche, aucun « Juste ! » visible et aucun bilan de fin. L'écran ne garde que :
- le logo ;
- le choix de matière ;
- le **score** (« Score : 3 / 5 ») ;
- « Question n sur 5 » ;
- la question et les 4 réponses ;
- « Question suivante », puis Rejouer à la fin.

Une fois la réponse donnée, la bonne réponse est entourée de craie jaune. Si l'élève s'est trompé, sa réponse est entourée de craie bleue en pointillés. Il n'y a jamais de rouge.

**Explication à la demande.** Après chaque réponse, un bouton texte « Pourquoi ? » apparaît, en craie pâle souligné. Au clic, il affiche l'explication sous les réponses, en craie ; un second clic la referme. Le bouton et l'explication sont en Atkinson Hyperlegible, et ils se remettent à zéro à la question suivante et au Rejouer.

**Lecteurs d'écran.** Une région `.sr` en `aria-live="polite"` annonce « Juste. » ou « Pas encore — la bonne réponse était X. », suivi de l'explication.

**Fin de partie.** Il n'y a pas de bouton « Poser le fronton ». 2,5 s après la dernière réponse, le fronton tombe de lui-même (constante `DELAI_FRONTON`). Pendant ce temps, la dernière question reste affichée et son « Pourquoi ? » reste consultable. Rejouer apparaît quand le fronton est immobile. Changer de matière pendant l'attente annule la chute.

## Éléments graphiques

**Parti pris.** Le temple est dessiné à la craie sur le tableau de la classe. Une esquisse pâle du temple complet (alpha 0,1) montre les 5 places. Chaque bonne réponse trace une colonne pour de vrai. Le grain du tableau use le trait.

**Palette** (6 couleurs ; on ne code jamais une information par la couleur seule) :

| Couleur | Hex | Rôle |
|---|---|---|
| ardoise | `#1D2A25` | page |
| tableau | `#27382F` | surface du tableau |
| craie | `#ECE8DA` | texte, tracés |
| craie jaune | `#F1CF5E` | bonne réponse, symbole du fronton, score |
| craie bleue | `#93BDE0` | « pas encore » |
| bois | `#7A5535` | cadre du tableau (10 px) |

**Logo.** C'est le wordmark compact BOX-FONDA de `docs/box-fonda-design/demo-reference.html`, en texte et CSS :
- « B**O**X » en Poppins 800 blanc, avec le O vert `#5BAE6C` ;
- « FOND » suivi d'un A sur une mini-carte blanche tournée de −4°, puis d'un « ! » vert.

Je n'ai pas utilisé le PNG du lockup, dont le fond navy opaque fait un pavé sur l'ardoise.

**Typographie :**
- *Atkinson Hyperlegible* (400/700) pour toute l'interface : questions, réponses, score.
- *Playwrite FR Moderne* (cursive scolaire française) pour le symbole π ou ! du fronton, en craie jaune sur le canvas.

**Tracé à la craie** (canvas maison, sans le rendu par défaut de matter.js) :
- Chaque trait est une polyligne rééchantillonnée tous les 9 px, avec un tremblé de ±0,55 px **figé à la création** pour éviter tout scintillement. Il est dessiné en deux passes (épaisseur 1 puis 0,55, alpha 1 puis 0,45).
- Un calque de bruit fixe, lié au tableau, est appliqué en `destination-out` (alpha 0,55) : il « mange » le trait comme une vraie craie.
- Des traces d'éponge très légères (alpha ≈ 0,01) marquent le fond.
- Une poussière de craie (particules) apparaît aux impacts, en quantité proportionnelle à la vitesse.

**Colonne dorique cannelée** (72 × 260 unités) :
- abaque, échine en courbe, deux annelets ;
- fût avec entasis : 20 → 25 px de demi-largeur, renflement de 2 px ;
- 4 cannelures, hachures d'ombre du côté droit, plinthe.

**Fronton** (580 × 166) :
- architrave ;
- frise à triglyphes (paires de traits tous les 58 px) ;
- tympan en retrait, avec le symbole au centre.

**Socle :** stylobate à 3 degrés.

**Mise en page :** le tableau (4:3) à gauche et le quiz à droite. Sous 880 px, l'un passe sous l'autre. Sous 440 px, les réponses s'affichent sur une seule colonne. La page a été vérifiée à 400 px de large, sans défilement horizontal. Le focus clavier est un contour jaune de 3 px.

## Physique (matter.js 0.19, pas fixe à 60 Hz)

- **Colonnes :** chaque bonne réponse fait tomber une colonne d'en haut. Elle ne tourne pas pendant la chute et se fige 350 ms après avoir touché le socle. L'ordre de remplissage va du centre vers l'extérieur : emplacements 3, 2, 4, 1, 5.
- **Fronton :** il est lâché à x = centre ± (6 à 9 px), incliné de ±(0,9° à 1,4°). Gravité 1,35, frottement 0,85, rebond 0,05.
- **Amortissement :** l'amortissement par l'air passe de 0,002 à 0,04 au premier contact, pour simuler le frottement pierre contre pierre. Sans cela, avec 2 colonnes (centre + gauche), le fronton basculait par-dessus la colonne centrale à chaque essai.
- **Colonne seule :** si une seule colonne a été gagnée, son abaque prend une forme en pointe (deux pans à 10°). Le fronton ne peut pas y rester à plat : il glisse d'environ 27 px et se cale de travers à ±10°. Avec 2 colonnes ou plus, les abaques restent plats. C'est un choix de géométrie selon le cas (le reste du mouvement est simulé par le moteur), assumé pour obtenir ce qu'Éric demande.
- **Résultats mesurés** (8 à 10 essais par cas) :

  | Colonnes | Comportement |
  |---|---|
  | 0 | Se pose sur le socle |
  | 1 | Glisse, finit de travers à ±10°, tient (10 sur 10) |
  | 2 | Vacille d'environ 12° quand il touche d'abord la colonne de gauche (environ 1 fois sur 2), sinon oscille un peu (2-3°) ; jamais tombé |
  | 3 à 5 | Se pose net |

- **Mouvement réduit** (`prefers-reduced-motion`) : la même physique est calculée hors écran, et seul l'état final s'affiche, sans chute ni poussière.

## Sens de la métaphore

J'ai gardé le sens constructif. Si l'on abattait une colonne à chaque bonne réponse, réussir détruirait le temple : le message serait contraire à « les savoirs portent la compréhension », et difficile à rendre bienveillant.
