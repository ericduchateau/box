# FONDA-FLEX : kit plan par plan pour HyperFrames

> Source : `../VIDEO-scenario.md`. Format : 16:9, 1920×1080, 30 i/s. Durées indicatives calées sur la voix off (≈ 150 mots/min) ; total ≈ 1 min 55.
> Chaque prompt prêt à coller = **EN-TÊTE COMMUN** + **bloc [CUBE FONDA]** (`MASCOTTE-cube.md`) + **bloc du plan**. Les versions assemblées sont dans `prompts/seq1.txt` … `prompts/seq6.txt` (régénérer avec `prompts/assembler.sh` si l'en-tête ou le cube change).

---

## EN-TÊTE COMMUN (début de chaque prompt)

```text
[EN-TÊTE COMMUN FONDA-FLEX — ne pas modifier]
Vidéo explicative FONDA-FLEX (collège REP+), 16:9 1920×1080, 30 i/s, style illustration vectorielle plate, sobre, lisible par des enseignants et des parents.
Palette STRICTE : fond navy #1D2F4A ; panneaux #17263B ; filets #31496B ; texte #FDFDFD ; texte secondaire #9BAEC9 ; vert #5BAE6C = validé / bonne réponse ; rouge #C8403A = erreur / difficulté ; ambre #E0A43B réservé au calendrier ; accents par matière réservés à la surimpression du temple (S4) : maths #7BC4FF, français #F2A7C3. Aucune autre couleur d'accent.
Typo : Poppins 800 pour titres et incrustations, Inter pour le reste. Incrustations en blanc #FDFDFD sur pastille #17263B, coins arrondis 12 px.
Mouvements : doux, easing power2/power3, pas de flash, pas de shake ; respecter un rythme posé (voix off neutre).
Règles de discours :
1. L'intelligence artificielle n'apparaît QUE dans la séquence 3. Partout ailleurs : aucun cerveau, robot, étincelle « magique », nuage de points neuronal, ni le mot « IA » — seule exception : la fiche récapitulative de S6, où « IA » n'apparaît que sous forme négative (« sans IA », « Aucune donnée d'élève envoyée à une IA »).
2. La correction des réponses et la réorganisation du calendrier sont DÉTERMINISTES : on les montre comme des règles, des engrenages, une mécanique visible, jamais comme une IA.
3. Aucune interface BOX/FONDA n'est dessinée : les écrans de l'application sont TOUJOURS les captures réelles fournies (fichiers .webm/.png). Les écrans illustratifs restent abstraits (lignes, blocs), sans imiter l'appli. Les deux maquettes de `prototype-temple/` (temple en S4, tableau à volets en S5) sont aussi des captures fournies : ne jamais les redessiner. Le temple est une couche illustrative de récompense (comme le cube), JAMAIS présentée comme un élément d'écran de l'application.
4. Anonymat : aucun prénom, visage réaliste, numéro ou nom d'élève à l'écran.
```

---

## Séquence 1 — Le constat (≈ 12 s)

```text
[PLAN S1 — Le constat]
Voix off : « Dans notre collège en REP+, les évaluations nationales et nos propres bilans révèlent des fragilités sur les savoirs fondamentaux, aussi bien en littératie qu'en numératie. »
0–3 s : fond navy. Une formation serrée de 40 à 60 cubes FONDA identiques, en rangs façon légion, vue 3/4 plongeante. Deux panneaux sur piquet devant la troupe : « 6ᵉ » et « 5ᵉ » (Poppins 800, blanc sur #17263B). Les cubes sautillent légèrement, décalés (stagger aléatoire mais seedé, déterministe).
3–9 s : au hasard (seed fixe), 6 à 8 petits nuages sombres (#17263B, liseré #31496B) apparaissent au-dessus de certains cubes. Chaque nuage porte un pictogramme blanc simple : plume d'écrivain, signe π, règle graduée, dictionnaire, « ? », fraction ½. Les cubes sous un nuage passent à l'expression « inquiet » et cessent de sautiller.
9–12 s : légère poussée caméra vers les nuages ; deux étiquettes discrètes apparaissent à gauche et à droite : « Littératie » et « Numératie » (Inter 600, #9BAEC9).
Pas de pluie, pas d'éclair ; les nuages restent petits (difficultés, pas catastrophe).
```

## Séquence 2 — Les priorités (≈ 13 s)

```text
[PLAN S2 — Les priorités]
Voix off : « À partir de ces données, deux enseignants — un en français, un en mathématiques — ciblent ce qui compte le plus, en croisant les évaluations nationales et ce que nous observons sur nos élèves. »
Personnages enseignants : silhouettes adultes stylisées en aplats (pas de visage détaillé, pas de traits reconnaissables), tenue #31496B / #9BAEC9 ; badge discret sur le bureau : « Français » à gauche, « Maths » à droite. Ce ne sont PAS des cubes.
0–4 s : deux bureaux côte à côte, vue de face. Sur chacun, une pile de dossiers (rectangles blancs #FDFDFD, onglets #9BAEC9) ; certaines feuilles portent un mini-histogramme (évaluations nationales), d'autres une liste cochée (observations de classe).
4–10 s : chaque enseignant prend une feuille, la lit (petite bulle « hmm… » en Inter italique #9BAEC9), griffonne une note, puis la pose sur une troisième pile centrale étiquetée « Priorités » (étiquette verte #5BAE6C, texte blanc). Les feuilles écartées retournent sur la pile d'origine.
10–13 s : la pile « Priorités » grossit, un léger halo vert l'entoure. Aucun écran, aucun ordinateur dans ce plan.
```

## Séquence 3 — La création des fiches : SEUL plan où l'IA apparaît (≈ 17 s)

```text
[PLAN S3 — La création des fiches (IA autorisée ici uniquement)]
Voix off : « Pour chaque notion prioritaire, l'IA nous aide à en écrire une première version. Mais rien n'est automatique : chaque fiche est relue, écartée, modifiée ou validée par un enseignant du domaine avant d'être conservée. L'IA assiste ; l'enseignant décide. »
0–3 s : zoom avant sur un des deux bureaux de S2 (même enseignant, même tenue). Un panneau translucide façon affichage tête haute s'ouvre devant lui (verre #17263B à 70 %, filet #31496B). Petit libellé en haut à gauche du panneau : « Proposition IA » (Inter 600, #9BAEC9) — c'est la seule occurrence du mot « IA » comme acteur dans tout le film (la fiche de S6 ne le cite qu'en négatif).
3–12 s : des cartes-propositions abstraites défilent dans le panneau (rectangles blancs avec 2-3 lignes grises, une ligne « question », une ligne « réponse » — pas de vrai texte lisible, pas d'imitation de l'appli). L'enseignant lit, tape au clavier (une ligne de la carte change de longueur = modification), puis fait glisser la carte :
  - vers la droite → le panneau se teinte de vert #5BAE6C par transparence, une grande coche ✓ apparaît, la carte rejoint une pile « Validées » ;
  - vers la gauche → teinte rouge #C8403A, une icône poubelle apparaît, la carte disparaît.
  Enchaîner : validée, modifiée puis validée, écartée, validée.
12–17 s : arrêt sur l'enseignant face à la pile « Validées » ; incrustation centrée, deux lignes : « L'IA assiste. » (blanc) / « L'enseignant décide. » (vert #5BAE6C), Poppins 800.
Aucun cube dans ce plan.
```

## Séquence 4 — Côté élève : capture RÉELLE (≈ 17 s)

```text
[PLAN S4 — Côté élève, capture réelle]
Voix off : « En classe, en Devoirs faits, l'élève ouvre la page, choisit son niveau et découvre les deux notions de la semaine. Il se teste. Chaque réponse est corrigée immédiatement : sa saisie est comparée à celles validées par les professeurs. »
Mise en page : à droite, sur environ 65 % de la largeur, un cadre d'écran (coins arrondis 16 px, ombre douce) qui joue la capture réelle `captures/s4-parcours.webm` SANS la retoucher ni la redessiner. Repères dans la capture : choix du niveau 5ᵉ–4ᵉ, « Notions de la semaine », ouverture d'une carte, réponse juste (bandeau vert ✓ « Bonne réponse »), réponse fausse (bandeau rouge ✗ « Pas tout à fait »).
À gauche, sur environ 30 % : UN cube FONDA (identique à S1) assis sur une petite chaise #31496B devant un pupitre, de profil 3/4 tourné vers l'écran. Il « tape » avec ses bras-tiges en synchronisation avec la saisie de la capture ; expression « concentré » pendant la saisie, « content » + petit rebond au ✓, « inquiet » bref puis neutre au ✗ (il relit la réponse attendue).
Incrustations successives en bas à gauche (pastille #17263B, Poppins 800, blanc, coche verte devant) : « ✓ Sans compte » (apparaît au choix du niveau), puis « ✓ Sans identifiant » (apparaît à l'ouverture de la carte). Elles restent jusqu'à la fin du plan.
Surimpression TEMPLE (couche illustrative de récompense, même registre que le cube — PAS un élément de l'écran de l'app) : petite scène du temple posée hors du cadre d'écran (au-dessus du cube, ou en haut à gauche), jouée depuis la capture isolée `captures/s4-temple.webm` (fond transparent ou navy uni à incruster), SANS la redessiner. Séquence déterministe synchronisée sur les réponses de la capture réelle (ex. 4 bonnes / 1 ratée) : à chaque ✓ une colonne se pose ; à la ✗, l'emplacement reste vide ; en fin de défi, le fronton se pose. Ne jamais placer le temple DANS le cadre d'écran ni le relier visuellement à la carte : la voix off ne doit pas laisser croire qu'il fait partie de l'application.
Esthétique du temple (reskin « à l'identique du site », structure et animation de `prototype-temple/socle.html` inchangées, palette seule modifiée) : fond #1D2F4A ; traits/emplacements #31496B ; colonnes pierre claire #FDFDFD ; validation #5BAE6C ; erreur #C8403A ; texte #FDFDFD / #9BAEC9 ; accent par matière : maths #7BC4FF, français #F2A7C3. Plus d'ardoise, de craie jaune ni de craie bleue de la maquette.
Le nom du relecteur affiché dans la carte (« Fiche relue et validée par … ») est conservé tel quel : accord donné (Éric et Justine).
```

## Séquence 5 — La collecte et la flexibilité (≈ 30 s)

```text
[PLAN S5 — Collecte anonyme + algorithme transparent (PAS d'IA)]
Voix off : « Derrière, les résultats sont collectés — de façon anonyme, jamais nominative. Chaque semaine, un algorithme transparent révise le tableau : selon ce que les élèves réussissent ou non, les priorités évoluent et le niveau des fiches s'ajuste. Et à chaque période, de nouvelles fiches sont éditées. C'est tout le sens du « flex » de FONDA-FLEX : un calendrier qui s'adapte en continu, piloté par la réalité du terrain. »
0–7 s : vue large, plusieurs rangées de cubes FONDA identiques, chacun devant un petit écran abstrait (rectangle #17263B, liseré #31496B, aucun contenu lisible). De chaque écran part un fil fin #31496B ; les fils se rassemblent en faisceau et convergent vers le centre-droit. De petites impulsions rondes circulent le long des fils : vertes #5BAE6C ou rouges #C8403A, SANS étiquette, sans nom, sans chiffre (anonymat).
7–14 s : le faisceau entre dans un bloc d'engrenages stylisés (3 à 5 roues dentées en aplat #9BAEC9 et #FDFDFD, axe visible, rotation lente et régulière). Petite étiquette sur le bloc : « Algorithme transparent » (Inter 600). Rendu volontairement mécanique et lisible : pas de lueur, pas de cerveau, pas de particules « magiques ».
14–16 s : un petit tampon « Week-end » (pastille #17263B) apparaît au-dessus des engrenages ; une seule grosse impulsion sort du bloc et file vers la droite.
16–24 s : elle atteint un grand tableau d'affichage façon « départs en gare » : c'est la capture `captures/s5-volets.webm`, tirée de `prototype-temple/calendrier.html`, jouée SANS la redessiner. Deux états de données d'une même période : « avant » puis « après révision » ; à l'arrivée de l'impulsion, les volets tournent (roll) de l'état 1 vers l'état 2. Le changement est représentatif d'une vraie révision : un thème passe de « PROGRÈS » à « URGENT » (et/ou un palier ★ → ★★), rien d'arbitraire. La révision reste une mécanique visible (volets, engrenages), jamais une IA.
  Raccord optionnel : fondu enchaîné vers la capture RÉELLE de la page « Calendrier des fondamentaux » (`captures/s5-calendrier-avant.png`), dont le bandeau à palettes « En ce moment » prolonge le tableau à volets.
24–30 s : la caméra recule : le tableau devient un écran mural ; devant, de dos, les deux enseignants de S2 et 2 ou 3 autres silhouettes adultes le regardent. Incrustation finale : « FONDA-FLEX : un calendrier qui s'adapte » (« FLEX » en vert #5BAE6C).
```

## Séquence 6 — Clôture + fiche récapitulative (≈ 20 s)

```text
[PLAN S6 — Clôture]
Voix off : « Un outil pensé par des enseignants, pour leurs élèves. Ciblé, transparent, et respectueux de chacun. L'intelligence artificielle au service des apprentissages — jamais à la place de l'humain. »
0–4 s : fond navy ; le logo `../box-fonda-logo.png` apparaît (fondu + léger scale 0.96 → 1). Le logo est l'image fournie, jamais redessiné. Un cube FONDA, petit, en bas à droite, fait un rebond de bienvenue.
4–18 s : le logo remonte et rétrécit en haut ; une fiche blanche #FDFDFD (coins 16 px, texte #20314A, Inter) monte au centre avec six lignes. Chaque ligne reçoit une coche ✓ verte #5BAE6C qui se dessine (stroke) toutes les ~2 s, synchronisée sur la voix off :
  ✓ Anonyme — sans compte, sans identifiant
  ✓ Aucune donnée nominative
  ✓ Aucune donnée d'élève envoyée à une IA
  ✓ Chaque fiche validée par un enseignant
  ✓ Correction transparente, sans IA
  ✓ Usage sobre : fiches réutilisées
18–20 s : tenue sur la fiche complète, fondu au navy.
```

---

## Points tranchés (scénario du 14/12)

- **S4 « ouvre la page »** : retenu (cohérent avec « Sans compte / Sans identifiant »).
- **S4 récompense** : la carte FONDA n'a pas d'animation de réussite ; le **temple en surimpression** (vidéo seulement, aucune intégration dans `carte-reponse-produite.js`) et la réaction du cube en tiennent lieu, comme couche illustrative.
- **S4 nom du relecteur** : conservé (accord d'Éric et de Justine).
- **S5 avant/après** : tableau à volets de `prototype-temple/calendrier.html` en deux états de données, avec roll des volets.
- **S6 lignes 2 et 3** : « Aucune donnée nominative » et « Aucune donnée d'élève envoyée à une IA ».
- **S3** : « un enseignant du domaine ».

## Points encore ouverts

1. **Porte (b) d'`AVANCEMENT.md`** : n8n conserve l'IP dans l'historique d'exécution. « Aucune donnée nominative » reste exact ; à fermer avant diffusion si l'on veut aller plus loin.
2. **S5 « chaque semaine »** : le cron GitHub Action n'existe pas encore (Moteur A lancé à la main). Vrai à terme ; à assumer.
3. **S4 « les deux notions de la semaine »** : si une seule notion est publiée la semaine de la capture, refaire la capture une semaine où les deux le sont, ou dire « les notions de la semaine ».
4. **Outillage à produire** (non fait ici) :
   - `socle.html` : reskin de la palette (voir S4), mode déterministe piloté (ex. `?sequence=VVVXV`), fond transparent, puis capture `captures/s4-temple.webm`.
   - `calendrier.html` : deux états de données « avant / après » et un déclencheur (bouton ou paramètre) du roll, puis capture `captures/s5-volets.webm`.
   - `capture-fonda.mjs` : ajouter ces deux prises ; les captures réelles restent sur la route **entraînement libre** (aucune donnée envoyée, n8n bloqué).
5. **Palette du tableau à volets** : la maquette `calendrier.html` est en ardoise / craie (rouge, bleu, vert). Le scénario ne demande un reskin FONDA que pour le temple : à confirmer pour les volets.
