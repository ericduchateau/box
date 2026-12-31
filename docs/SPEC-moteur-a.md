# SPEC — Moteur A (roulement) : contrat

> Contrat du Moteur A, validé par l'architecte et Éric le 2026-11-25. **Complète** le PRD §8 (rôle, fréquences, budget, plafond, déterminisme), le §9 (règle du ⬛) et le §10 (couleurs) ; il **tranche** les valeurs que le PRD laissait « à caler ». En cas d'écart avec le PRD sur ces points, **ce document fait foi** ; pour tout le reste, le PRD tranche.
> État : **consigné, non implémenté.** Implémentation en tests d'abord, relue par Codex, une fois ce contrat figé.

## 1. Entrées, sorties, déclenchement (rappel PRD)

- **Entrées** : événements anonymes (PRD §3.2, modifié au §6 ci-dessous), `calendar.json`, `referentiel.json`, `catalogue-fonda.json`.
- **Sorties** : `calendar.json`, `coverage.json`, `dashboard.json` (PRD §8, étape 5).
- **Déclenchement** : GitHub Action en cron hebdomadaire ; exécutable à la main (PRD §2, §16.1).
- **Déterminisme** : mêmes entrées → mêmes sorties, octet pour octet. A ne crée aucun contenu.
- **Tri des sorties** par unités de code (opérateur `<`, comparaison binaire), jamais `localeCompare`, pour garantir l'identité octet pour octet entre machines. **Exception** : les paliers sont ordonnés **nI puis nF** (ordre pédagogique), et non par unités de code (où `nF` < `nI`).
- **Agrégation interniveau** (amendement du 2026-11-25) : les taux qui pilotent A (couleur, seuil, Δ, cartes) sont calculés **6e à 3e confondus**, **pondérés** (total des réussites / total des réponses), **jamais** en moyenne des taux par niveau. Le niveau reste dans l'événement et nourrit le **tableau de bord**.
- **Jours de classe** : date civile **Europe/Paris** de l'horodatage ; un jour compris dans une période `[du, au]` de `calendar.json` (bornes incluses) est un jour de classe, tout autre jour est un jour de **vacances** : la réponse est ignorée (comptée comme telle). Rejets : un seul motif par réponse, priorité **invalide > futur > vacances** ; le niveau est **validé** (absent ou hors 6e–3e → invalide). Le `notion_id` est **validé** : motif `^(fr|maths)\.[a-z0-9-]+$` (domaine `fr` ou `maths`, slug **minuscule** ; source de vérité : `fonda/data/README.md`, même motif que `evenements.js`) ; non conforme → invalide. Un événement est **lu une seule fois** : seules ses propriétés propres de données comptent ; accesseur, propriété héritée ou accès qui lève → invalide. Pendant les vacances, la période en cours est la **dernière commencée**. `semaines[]` n'entre pas dans ce calcul. **Garantie supposée** : les périodes de `calendar.json` ne se chevauchent pas ; c'est validé en amont (module 7) et le module 1 s'appuie sur cette garantie sans la revérifier. Contrat détaillé : `fonda/engine/agregation.test.js`.

## 2. Seuil de bascule : 25 réponses

- Seuil atteint **à partir de 25 réponses** (`n_reponses >= SEUIL_BASCULE`, soit ≥ 25). Tant qu'une (notion, palier) cumule **moins de 25 réponses** sur la période en cours, elle **garde sa couleur de diagnostic** (`priorite_initiale`, `difficulte.source: "priorite_initiale"`) et aucune bascule de couleur n'a lieu. Le **gris** (PRD §10) ne vaut que pour une notion **sans diagnostic** — aucune des 9 notions programmables aujourd'hui.
- Le même seuil s'applique au ⬛ « épuisement » (PRD §9) : pas d'épuisement tant que `n_reponses` < 25.
- Valeur provisoire, révisable après les premières semaines (PRD §16.3).

## 3. Couleur et tendance

- **Couleur** = **taux de réussite cumulé sur la période** en cours (périodes de `calendar.json`, P1…P5), par (notion, palier), **interniveau** (§1). Seuils PRD §10 : vert ≥ 75 %, ambre 50–75 %, rouge < 50 %.
- **Tendance** = **Δ entre occurrences** (PRD §6) : Δ = taux(occurrence courante) − taux(occurrence précédente) de la même (notion, palier), interniveau, calculé **sur les cartes communes** aux deux occurrences, identifiées par `(set_id, item_id)`. Une occurrence = la semaine du défi lue dans `defi_id` ; seules les **deux plus récentes** servent. Avec deux occurrences, `courante` et `precedente` sont **restreintes aux cartes communes** (sans carte commune : 0 réponse, taux `null`, Δ = `null`, sans remonter à une paire plus ancienne) ; avec une seule, `courante` décrit **toutes** ses réponses, `precedente` = `null`, `items_communs` = 0, Δ = `null` (historique insuffisant, pas une erreur). **Limite assumée** : une réponse est rattachée à la semaine de son défi, pas à sa date ; une réponse **très tardive** peut donc être comparée à une réponse presque simultanée, et le Δ ne mesure pas exactement « l'espacement réel » du PRD §6. L'année du `defi_id` est validée à la **résolution des liens**, pas à l'agrégation (le Δ d'une année sur l'autre reste possible). Affichée, la tendance **ne change pas** la couleur.
- **Validité de l'occurrence** : l'agrégation rejette comme invalide une semaine inexistante dans l'année ISO (ex. 2027-w53) ou un défi dont le lundi est postérieur à la réponse ; elle ne compare pas l'année à `aujourdhui` — l'appartenance à l'année est validée à la résolution des liens.
- **Cartes rouges** : carte `(set_id, item_id)` de la période en cours, taux < 50 % **et au moins 10 réponses** ; en dessous de 10 réponses, la carte est « **insuffisante** ». Règle exacte : `n_reponses >= SEUIL_CARTE` (10) **et** `taux < SEUIL_ROUGE` (0.5), inégalité stricte : 50 % pile n'est pas rouge.
- **Adoption** : décompte des réponses par `ctx` (`df`, `maison`, `classe`), période en cours seulement ; invariant `df + maison + classe = n_reponses`.

## 3 bis. Module 2 — couleur par (notion, palier)

> **Note en avant** : la couleur est calculée **par (notion, palier)**. La réduction **par notion** pour `coverage.json` = **pire couleur des paliers** (rouge > ambre > vert > gris) ; elle est faite au **module 7** (écriture des sorties), pas ici.

- **Signature** : `colorer({ agregation, referentiel }) → { periode_id, couleurs, ignores }` ; exports `colorer`, `SEUIL_VERT = 0.75`, `SEUIL_AMBRE = 0.5`. `periode_id` = celui de l'agrégation (passe-plat).
- **Une couleur par (notion, palier) du référentiel** : `notion.id` (restitué sous le nom `notion_id`) × `notion.paliers`. Chaque élément : `{ notion_id, palier, couleur, source, taux_periode, seuil_atteint }`.
- **Seuil atteint** (entrée d'agrégation présente et `seuil_atteint`, §2) : couleur depuis `taux_periode` — **vert** si `>= SEUIL_VERT`, **ambre** si `>= SEUIL_AMBRE`, **rouge** sinon ; `source: "stats_cartes"`. Frontières : 0,75 → vert ; 0,5 → ambre.
- **Sinon** (pas d'entrée, ou seuil non atteint) : couleur = `priorite_initiale` de la notion, ou **gris** si absente ; `source: "priorite_initiale"`. Pas de bascule sous 25 réponses, quel que soit le taux. `taux_periode` = celui de l'entrée (`null` sans entrée) ; `seuil_atteint` = celui de l'entrée (`false` sans entrée).
- **Domaine** : `couleur` ∈ {`gris`, `vert`, `ambre`, `rouge`} uniquement (le ⬛ « trou » relève du module 6) ; `source` ∈ {`stats_cartes`, `priorite_initiale`}.
- **Hors référentiel** : une entrée d'agrégation dont (notion_id, palier) n'est aucun (notion, palier) du référentiel est ignorée et comptée dans `ignores.hors_referentiel`.
- **Tri** : `notion_id` par unités de code (§1), puis **nI avant nF**. Fonction pure, déterministe octet pour octet. Contrat détaillé : `fonda/engine/couleur.test.js`.
- **Entrées : asymétrie délibérée.** Le module 1 est **tolérant** (événements non fiables : filet, rejets comptés dans `ignores`) ; le module 2 est **fail-fast** (entrées de confiance : sortie du module 1 et `referentiel.json` curé) → `TypeError`. **Référentiel** : `notions` non tableau, notion sans `id`, `id` en double, paliers hors {nI, nF}, vides, creux ou en double, `priorite_initiale` invalide. **Éléments d'agrégation** : `entrees` non tableau ; entrée non objet ; `notion_id` non chaîne ou vide ; `palier` hors {nI, nF} ; `seuil_atteint` non booléen strict ; `taux_periode` ni `null` ni nombre fini de [0, 1] ; `seuil_atteint: true` avec `taux_periode: null` ; (notion_id, palier) en **double** (en choisir un dépendrait de l'ordre). Une entrée **malformée** lève ; seule une entrée **bien formée** absente du référentiel compte dans `ignores.hors_referentiel`. **Règle du gris** : `priorite_initiale` **absente** → gris ; `"gris"` ou `"trou"` **explicites** → `TypeError` (ni l'un ni l'autre n'est une priorité de diagnostic).
- **Notions exclues de la génération** : colorées comme les autres (priorité initiale) ; l'exclusion relève de la génération, le ⬛ (dont le trou des notions sans fiche) du module 6. Le moteur ne consulte pas la liste d'exclusion.

## 3 ter. Module 3 — fréquence par (notion, palier)

- **Signature** : `frequencer({ couleurs, agregation, referentiel, etat_precedent }) → { periode_id, frequences, ignores }` ; exports `frequencer`, `ECHELLE = [1, 2, 4, 6, 8]` (semaines). Chaque élément : `{ notion_id, palier, intervalle_semaines, mouvement, occurrence_prise_en_compte }`, une par (notion, palier) du référentiel, triés comme au §3 bis. `periode_id` = celui des couleurs (doit égaler celui de l'agrégation).
- **Mémoire explicite — brique d'historique** : `etat_precedent` = **sortie complète** du passage précédent, **réinjectée telle quelle** (`{ periode_id, frequences, ignores }`), persistée par le module 7 (emplacement tranché au module 7) ; `null` ou absente au premier passage. Par (notion, palier), elle porte l'**intervalle courant**, qui **est** la position sur l'échelle (aucun compteur séparé), et l'**occurrence déjà prise en compte**. Sans élément d'état : `frequence_base_semaines` de la notion (sur l'échelle), occurrence `null`. Son `periode_id` n'est pas lu : la mémoire **traverse les périodes**. **Patron** pour les modules 4 (passes stables de la promotion) et 6 (rouge persistante sur 3 périodes) : même principe d'une sortie complète réinjectée, validée en fail-fast.
- **Une marche par nouvelle occurrence servie, jamais à chaque passage** : l'intervalle ne bouge que si la couleur vient des statistiques (`source: "stats_cartes"`, seuil du §2 atteint) **et** si l'occurrence la plus récente de l'agrégation (`delta.courante.occurrence`) est **strictement postérieure** à celle déjà prise en compte. Rejouer le cron la même semaine ne change rien. Sous le seuil, ni l'intervalle ni l'occurrence retenue ne changent (même logique que la couleur, §2). **Occurrence « servie »** = présente dans l'agrégation (au moins une réponse valide rattachée à la semaine de ce défi) ; ses propres compteurs (`delta.courante.n_reponses`, taux) ne sont pas lus : une occurrence courante à 0 carte commune fait avancer d'une marche (le Δ sans carte commune ne bloque pas ; confirmé le 2026-12-04).
- **Marches, par position** sur l'échelle, depuis l'intervalle courant (et non câblées sur les seules branches 4 → 2 → 1 / 4 → 6 → 8) : rouge → une marche vers 1 (plancher : 1 fois par semaine, PRD §8) ; vert → une marche vers 8 ; ambre → une marche **vers la base** (ni retour direct à la base, ni maintien ; exemples pour une base 4 : 1 → 2, 2 → 4, 8 → 6, 6 → 4) ; gris → jamais de marche (pas de statistiques). `mouvement` ∈ {`initial`, `stable`, `resserre`, `desserre`, `rappel`}.
- **Hors module 3** : acquisition → espacement maximal (module 4) ; date « due », budget et plafond ~3 notions renforcées par matière (module 5). La priorité de diagnostic agit sur l'**ordre** du menu (module 5), pas sur la fréquence.
- **Entrées de confiance, fail-fast** (`TypeError`, comme au §3 bis) ; comptés et non levés : entrée d'agrégation bien formée hors référentiel (`ignores.hors_referentiel`), élément d'état bien formé hors référentiel (`ignores.etat_hors_referentiel`, notion ou palier retiré). Contrat détaillé : `fonda/engine/frequence.test.js`.
- **Dette assumée (relecture Codex, 2026-12-04 ; aucun changement moteur)** :
  - *Lecture unique des champs non épinglée.* Le module 1 épingle la lecture unique de chaque champ, car ses événements ne sont pas fiables (Sheet). Le module 3 ne l'épingle pas : ses entrées sont des artefacts de confiance (sorties des modules 1 et 2, sa propre sortie précédente, `referentiel.json` curé), donc des objets de données sans getter. Une relecture qui renverrait une autre valeur y est inatteignable **tant que les entrées arrivent directement des modules producteurs, sans transformation intermédiaire** (la fonction ne l'impose pas).
  - *Prototypes modifiés non contrôlés.* Les tableaux à trous sont déjà rejetés (`hasOwnProperty` sur `paliers` ; ailleurs, le `undefined` d'un trou est refusé par la validation). La dette ne porte que sur des objets à prototype modifié, exotiques : impossibles depuis du JSON parsé ou les modules du moteur, d'où viennent les entrées.

## 4. Paliers : promotion et acquisition

- **Promotion nI → nF** : le palier nI est **vert (≥ 75 %) et stable sur 2 passes** consécutives → A programme le palier nF de la notion.
- **Acquisition** : le palier nF est **vert et stable** (mêmes 2 passes) → la notion est **acquise** ; elle sort du rythme normal (espacement maximal du PRD §8).
- Une « passe » = une occurrence servie de la (notion, palier), **interniveau** (§1), ayant atteint le seuil du §2.

## 4 bis. Module 4 — promotion / acquisition par (notion, palier)

- **Signature** : `promouvoir({ couleurs, agregation, referentiel, etat_precedent }) → { periode_id, paliers, ignores }` ; exports `promouvoir`, `PASSES_JALON = 2`. Chaque élément : `{ notion_id, palier, passes_vertes, jalon, occurrence_prise_en_compte }`, un par (notion, palier) du référentiel, triés comme au §3 bis. `periode_id` = celui des couleurs (doit égaler celui de l'agrégation).
- **Module PARALLÈLE au module 3** : mêmes entrées, même patron (Map imbriquées, fail-fast, tri, zéro horloge), aucune dépendance à `frequence.js` ni à sa sortie.
- **Mémoire : même brique d'historique qu'au §3 ter (2e consommateur après le module 3, avant le module 6)** : `etat_precedent` = sortie complète du passage précédent, réinjectée telle quelle (`{ periode_id, paliers, ignores }`) ; `null` ou absente au premier passage. Sans élément d'état : `{ passes_vertes: 0, jalon: false, occurrence_prise_en_compte: null }`. Son `periode_id` n'est pas lu : la mémoire traverse les périodes.
- **Une passe par nouvelle occurrence servie** : même verrou qu'au §3 ter (source `stats_cartes` **et** occurrence courante de l'agrégation strictement postérieure à celle prise en compte ; compteurs de l'occurrence non lus). Sinon (rejeu, occurrence antérieure, aucune entrée, sous le seuil) : l'état est **reporté** tel quel.
- **Passe servie** : `occurrence_prise_en_compte` = l'occurrence ; vert → `passes_vertes = min(passes_vertes + 1, 2)` ; ambre ou rouge → `passes_vertes = 0` ; `jalon = jalon précédent OU passes_vertes ≥ 2`. Les « 2 passes consécutives » du §4 s'entendent parmi les passes **servies** : une période sans nouvelle occurrence ne remet pas à 0, seule une passe servie non verte le fait.
- **Jalon collant** : une fois vrai, il le reste (pas de dépromotion), même si `passes_vertes` retombe à 0. nI : jalon = **promu** ; nF : jalon = **acquis**.
- **Hors module 4 : l'application des jalons relève du module 5** : ne programmer le nF que si le nI est promu ; notion acquise → espacement maximal (PRD §8) et libération de budget.
- **Entrées de confiance, fail-fast** (`TypeError`, comme au §3 ter ; seuls les champs lus sont contrôlés : ni `frequence_base_semaines` ni `priorite_initiale`). État : `passes_vertes` entier de {0, 1, 2}, `jalon` booléen strict, occurrence `null` ou `AAAA-wSS`, et **refus des états impossibles** (qu'aucune sortie du module ne produit) : `passes_vertes` 2 avec `jalon` faux ; `passes_vertes` > 0 ou `jalon` vrai avec occurrence `null`. Comptés et non levés : entrée d'agrégation et élément d'état bien formés hors référentiel. Mêmes dettes assumées qu'au §3 ter (lecture unique, prototypes exotiques). Contrat détaillé : `fonda/engine/promotion.test.js`.

## 5. Rouge persistante et plancher de couverture

- **Rouge persistante** (déclencheur du ⬛ « épuisement », PRD §9) : **moyenne < 50 % sur 3 périodes servies** (périodes où la notion a effectivement été servie et a atteint le seuil du §2), **et** seuil de tentatives atteint.
- **Plancher de couverture** : une notion **différée ≥ 2 périodes** (due mais non servie, faute de budget) **remonte en priorité** dans le menu suivant, dans la limite du budget (PRD §8).

## 5 bis. Module 5 — composition du menu de la semaine cible

- **Signature** : `composer({ frequences, promotions, couleurs, referentiel, calendrier, catalogue, publics? }) → { periode_id, semaine_cible, menu, candidats_trou, ignores }` ; exports `composer`, `INTERVALLE_ACQUISE = 8` (plafond de l'échelle du §3 ter), `PERIODES_PLANCHER = 2`. `periode_id` = celui des sorties des modules 2, 3 et 4 (les trois doivent être égaux).
- **Pas de mémoire propre** : le **calendrier** est la mémoire du service passé. Seules les entrées `publie` comptent comme servies (une entrée `planifie` n'a jamais été jouée). Une notion servie dans une bande l'est pour toutes : la même notion, au même palier, est servie à toutes les bandes actives (modèle interniveau, §1). Le `set_id` peut différer selon la bande (choix du lot par bande, ci-dessous).
- **Semaine cible** : le lundi qui suit la **dernière semaine** de `calendrier.semaines` ; s'il tombe hors de toute période (vacances), le lundi de début de la période suivante ; un calendrier sans semaine donne le début de la première période ; au-delà de la dernière période, `semaine_cible` vaut `null` (menu et trous vides). Forme : `{ du, au, iso_week, periode_id }`, avec `au = du + 4`. **Aucune horloge** : la cible dérive du calendrier seul, et les dates sont calculées en arithmétique entière. Rattraper un cron manqué relève de l'orchestration (module 7).
- **Semaines de classe** : tout écart se compte en **lundis compris dans une période** `[du, au]` ; les semaines de vacances ne comptent pas.
- **Palier courant** (jalons du §4 bis) : le premier palier de la notion, dans l'ordre nI puis nF et à partir de `palier_amorce`, dont le jalon est faux. Si tous les jalons sont vrais, la notion est **acquise** : son palier courant est le dernier (nF), son intervalle est forcé à `INTERVALLE_ACQUISE`, et elle ne prend une place qu'**à défaut** de notion non acquise programmable dans sa matière (libération de budget, PRD §8).
- **Dû** : une notion jamais servie au palier courant est due. Sinon, elle est due si le nombre de semaines de classe dans ]dernière servie, cible] est **≥ `intervalle_semaines`** (§3 ter) du palier courant.
- **Programmable** : due **et** au moins un lot du catalogue pour (notion, palier courant). Une notion due **sans lot** va dans `candidats_trou` (`{ notion_id, matiere, palier }`, matière d'entrée du module 6) et n'est pas programmée. **Choix du lot** : on reprend le `set_id` de la dernière semaine servie s'il est encore au catalogue, pour garder les cartes communes du Δ (§3) ; sinon on prend le plus grand `set_id` par unités de code. Si la dernière semaine servie porte **plusieurs lots** de la même (notion, palier), par exemple selon la bande (calendrier antérieur au modèle interniveau), on prend le plus grand d'entre eux encore au catalogue, par unités de code.
- **Choix du lot par bande** (amendement du 2026-12-31, décision d'Éric, phase 2 « lots 6e ») : quand `publics` (`fonda/data/publics.json`, schéma `publics-fonda/v1`) est fourni, le lot de chaque entrée retenue est choisi **pour chaque bande** :
  1. les lots refusés à la bande sont écartés (`refusPourBande` : lot réservé à d'autres bandes, ou exclu pour cette bande) ;
  2. s'il reste des lots **réservés** à la bande, seuls ceux-là sont gardés (les lots générés pour la 6e passent avant les lots communs) ;
  3. parmi les lots gardés, on reprend celui (le plus grand) de la dernière semaine servie, sinon on prend le plus grand par unités de code ;
  4. aucun lot admissible : la bande n'a **pas d'entrée** dans cette matière cette semaine, et une ligne `{ bande, notion_id, palier }` va dans `ignores.sans_lot_bande`. La notion reste retenue pour les autres bandes ; ce n'est pas un trou (module 6).

  La **sélection** de la notion et du palier ne change pas : elle reste interniveau. Sans `publics`, la règle antérieure s'applique (même lot pour toutes les bandes) ; la coquille `moteur-a.js` exige `publics.json` et le valide en amont (fail-closed), et le filet `validerCalendrier` reste en place après la passe. Forme contrôlée (`TypeError`) : `reserves` et `exclus` objets de listes de chaînes.
- **Plancher de couverture (§5)** :
  - l'**échéance** est la k-ième semaine de classe après la dernière servie, avec k = l'intervalle ; une notion jamais servie est différée depuis le début du calendrier ;
  - une semaine est **différée** si elle tombe à l'échéance ou après, et si elle a au moins une entrée publiée ;
  - le plancher s'applique si les semaines différées couvrent au moins `PERIODES_PLANCHER` périodes distinctes ;
  - une notion acquise n'a jamais le plancher.
- **Priorité**, une notion retenue par matière. Critères appliqués dans l'ordre, chacun départageant les ex aequo du précédent :
  1. plancher ;
  2. notion non acquise avant notion acquise ;
  3. couleur du palier courant : rouge > ambre > vert > gris ;
  4. `priorite_initiale` : rouge > ambre > vert > absente ;
  5. retard, compté en semaines de classe au-delà de l'intervalle ; une notion jamais servie est la plus en retard ;
  6. `notion_id`, par unités de code.
- **Menu** : `[{ bande, entrees }]`, une ligne par bande active (clés de `periodes[cible].bandes`, triées par unités de code).
  - Chaque bande reçoit les mêmes notions : au plus 1 en maths et 1 en français (budget du PRD §3.3), triées par matière ; seul le `set_id` peut différer (choix du lot par bande), et une bande sans lot admissible n'a pas d'entrée dans la matière.
  - Forme d'une entrée : `{ notion_id, matiere, palier, difficulte: { valeur, source }, set_id }`. `difficulte` reprend la couleur du palier courant (§3 bis) ; le statut `publie` est ajouté par le module 7.
  - Si la période cible n'a aucune bande active, le menu est vide.
- **`ignores`** :
  - `calendrier_hors_referentiel` et `catalogue_hors_referentiel` comptent les éléments bien formés hors référentiel ;
  - `non_retenus` donne une ligne `{ notion_id, palier, motif }` par notion non retenue, triée par `notion_id`. Motifs : `pas_due`, `sans_fiche`, `priorite_perdue` ou `aucune_bande` ;
  - `sans_lot_bande` donne une ligne `{ bande, notion_id, palier }` par bande privée d'une entrée retenue faute de lot admissible, triée par bande puis `notion_id` (toujours vide sans `publics`).
- **Entrées de confiance, fail-fast** (`TypeError`), comme au §3 ter ; seuls les champs lus sont contrôlés.
  - **Référentiel** : `id`, `paliers`, `matiere` ∈ {`français`, `maths`}, `palier_amorce` présent dans `paliers`, `priorite_initiale` absente ou ∈ {rouge, ambre, vert}.
  - **Sorties des modules 2, 3 et 4** : exactement un élément par (notion, palier) du référentiel, avec un intervalle sur l'échelle, un jalon booléen strict et une couleur et une source dans leur domaine ; `gris` avec la source `stats_cartes` est refusé, comme aux modules 3 et 4.
  - **Calendrier** :
    - périodes non vides, d'`id` unique, commençant un **lundi** et finissant un **vendredi** (une période tronquée lève, au lieu de produire une semaine cible qui en déborderait), triées, sans chevauchement, avec des `bandes` sous forme d'objet ;
    - semaines triées et sans doublon, chacune un lundi situé dans sa période ;
    - entrées au `statut` ∈ {`publie`, `planifie`}, avec `set_id` si `publie`.
  - **Catalogue** : `set_id` unique et non vide.
- **Hors module 5** : les **notions exclues** de la génération (`NOTIONS_EXCLUES_FIGURES`) ne sont pas consultées : le module 5 reste agnostique et, sans lot, elles remontent dans `candidats_trou`. **Leur sort (filtrage avant le Moteur B ou non) est renvoyé au cadrage du module 6.** Le ⬛ et la rouge persistante relèvent du module 6 ; l'écriture de `calendar.json` relève du module 7. Contrat détaillé : `fonda/engine/menu.test.js` (figé le 2026-12-04).
- **Dette assumée (contrat figé le 2026-12-04)** :
  - *Rotation de lot pour la variété (PRD §9).* Reprendre le lot de la dernière semaine servie sert la continuité du Δ (cartes communes, §3), mais ne fait jamais tourner les lots d'une même (notion, palier). Il faudra réconcilier plus tard cette continuité avec la variété voulue par le §9.
  - *Bornes de dates et horloge (relecture Codex, 2026-12-04 ; aucun changement moteur).* Les années 0001 à 0999 sont rejetées, faute de compléter l'année sur 4 chiffres ; l'enjeu scolaire est nul. Comme aux modules 2 et 3, une horloge lue **au chargement** du module ne serait pas détectée, car le piège sur `Date` n'agit qu'après l'import ; le module n'en lit aucune.
  - *`difficulte.valeur: "gris"`.* Le module 5 reprend la couleur du module 2, qui peut être `gris` quand `priorite_initiale` est absente. Le validateur de `calendar.json` n'accepte que rouge, ambre et vert. La réconciliation se fera au module 7 ; aucune notion actuelle n'est concernée.

## 5 ter. Module 6 — détection des trous ⬛ par (notion, palier)

- **Signature** : `detecterTrous({ candidats_trou, agregation, referentiel, etat_precedent }) → { periode_id, trous, hors_format, historique, ignores }` ; exports `detecterTrous`, `PERIODES_PERSISTANCE = 3`. `periode_id` = celui de l'agrégation (passe-plat ; `null` avant la première période). Pas de couleur en entrée : la rouge persistante est une condition de **taux**.
- **Périmètre** : produire la liste ⬛ **uniquement**. Le module n'appelle pas le Moteur B et n'écrit pas `coverage.json`. La déduplication côté B (relecture groupée en fin de période) est hors module 6.
- **Trou structurel** : chaque (notion, palier) du tableau `candidats_trou` du module 5 (§5 bis). On lui fait confiance : le dû-sans-fiche n'est pas recalculé.
- **Trou par épuisement (rouge persistante, §5)** : la (notion, palier) compte `PERIODES_PERSISTANCE` périodes **servies** dans l'historique mis à jour, et la **moyenne simple** de leurs taux (non pondérée par le nombre de réponses) est **< 0,5**.
  - « Servie » = `seuil_atteint` de l'agrégation (25 réponses, §2) : une notion non essayée n'est jamais épuisée (PRD §9).
  - Moins de 3 périodes servies : pas d'épuisement. C'est une moyenne, pas une série : une période verte au milieu ne l'empêche pas.
  - Comparaison **exacte en entiers** (taux = `n_reussites / n_reponses`) : 0,5 pile n'est pas rouge, et aucun arrondi flottant ne tranche (13/30 + 22/30 + 10/30 = 1,5 exactement).
- **Exclusifs** : une (notion, palier) porte au plus un trou ; le structurel l'emporte (sans fiche, il faut générer de toute façon).
- **Palier** : chaque (notion, palier) est jugée pour elle-même, d'après ses propres entrées d'agrégation servies ; nI et nF peuvent être épuisés indépendamment.
- **Hors format** : une notion `exploitable_fonda: false` (`referentiel.json`, donnée curée avec `raison_non_exploitable`) n'est **jamais** un trou. Son trou éventuel, quel qu'en soit le type, va dans `hors_format`. `exploitable_fonda` absent vaut `true`.
- **Mémoire : brique d'historique (3e consommateur, après les modules 3 et 4)** : `etat_precedent` = sortie complète du passage précédent, réinjectée telle quelle ; `null` ou absente au premier passage ; seul `historique` est lu.
  - Par (notion, palier) : au plus 3 relevés `{ periode_id, n_reponses, n_reussites }`, du plus ancien au plus récent, identifiés par `periode_id`.
  - Période courante **déjà présente** : son relevé est **remplacé en place**. Le rejeu et le cumul en cours de période ne la comptent donc jamais deux fois. Si elle n'est plus servie, son relevé est retiré.
  - Période courante **absente et servie** : ajoutée en fin ; la fenêtre glisse et garde les 3 plus récentes. Non servie : historique reporté tel quel.
  - `agregation.periode_id` `null` : historique reporté tel quel. Pendant les vacances, le module 1 donne la dernière période commencée : rien ne bouge.
  - Une (notion, palier) sans relevé n'apparaît pas dans `historique`. Les compteurs (et non le taux) sont gardés : le calcul reste exact.
- **Sortie** : `trous` et `hors_format` = `[{ notion_id, palier, type }]`, `type` ∈ {`structurel`, `epuisement`} ; `historique` = `[{ notion_id, palier, periodes }]`. Tri : `notion_id` par unités de code, puis nI avant nF.
- **Entrées de confiance, fail-fast** (`TypeError`), comme au §3 ter ; seuls les champs lus sont contrôlés.
  - **Référentiel** : `id`, `paliers`, `exploitable_fonda` absent ou booléen.
  - **`candidats_trou`** : tableau, éléments avec `notion_id` et `palier` valides, sans doublon. Un candidat hors référentiel lève : il vient du module 5, avec le même référentiel.
  - **Agrégation** : `periode_id` `null` ou chaîne non vide ; entrées avec `seuil_atteint` booléen strict, compteurs entiers **sûrs** (`Number.isSafeInteger` : au-delà de 2^53, le JSON lu a déjà pu être arrondi) ≥ 0 et `n_reussites ≤ n_reponses` ; seuil atteint à 0 réponse refusé ; entrée servie avec `periode_id` `null` refusée ; doublon refusé.
  - **État** : `historique` tableau ; 1 à 3 relevés par élément, sans case vide (tous les indices sont vérifiés, y compris hors référentiel) ni `periode_id` en double ; `n_reponses` entier sûr > 0 ; `n_reussites` entier sûr entre 0 et `n_reponses` ; doublon refusé.
  - Comptés et non levés : entrée d'agrégation bien formée hors référentiel (`ignores.hors_referentiel`) ; élément d'historique bien formé hors référentiel (`ignores.etat_hors_referentiel`, son relevé est abandonné).
- **Dette assumée** :
  - *Source unique des exclusions.* `fonda/scripts/generer-lot-fonda.js` garde son propre ensemble `NOTIONS_EXCLUES_FIGURES`. Un test du contrat vérifie qu'il est égal aux notions `exploitable_fonda: false` du référentiel. Il faudra converger plus tard le script vers ce champ.
  - *Validation de `referentiel.json`.* `validate.js` accepte le nouveau champ sans le contrôler (champs inconnus ignorés). Le contrôle de forme (booléen ; `false` ⇔ raison non vide) vit dans `trou.test.js`, car `validate.js` est hors de la liste fermée du témoin ; à déplacer plus tard vers `validate.js`, par un amendement du témoin.
  - ~~*Intégration de l'épuisement sur toute la chaîne.*~~ **SOLDÉE au module 7** (§5 quater) : `orchestration.test.js` prouve, au premier passage tardif et à travers le rattrapage, que trois périodes servies à 30/10 (P2, P3, P4) donnent les trois relevés et le trou par épuisement (attendus écrits en dur). Constat d'origine : le test d'intégration sur les données réelles (`agreger → … → composer → detecterTrous`) part d'événements vides : il prouve le trajet des trous structurels et des exclusions, pas celui des compteurs jusqu'à l'épuisement. Celui-ci est prouvé par le bout en bout `agreger → detecterTrous` sur 3 périodes ; un scénario sur toute la chaîne reste à ajouter.
  - *Ordre et complétude des passages (garantie d'orchestration, module 7).* Une période absente de l'historique s'ajoute **en fin** : un passage ancien rejoué après son éviction deviendrait le relevé le plus récent, et une période entièrement manquée (aucun passage) n'est jamais reconstruite. Le module 7 doit garantir des passages dans l'ordre et sans période sautée.
  - ⚠️ *Risque pluriannuel : périodes non datées à l'année (à régler au module 7).* Un relevé est identifié par `periode_id` seul (`P2`…). Réinjecter l'état d'une année scolaire dans la suivante ferait **remplacer** le `P2` de l'an passé par le nouveau, comme un rejeu, au lieu d'ajouter une période : l'épuisement serait jugé sur un historique faux. Le module 7 devra trancher avant la rentrée 2027 : état séparé par année scolaire, ou réinitialisation de l'historique à la rentrée.
  - Mêmes dettes qu'au §3 ter (lecture unique, prototypes exotiques) et qu'aux modules 2 et 3 (horloge au chargement).
- Contrat détaillé : `fonda/engine/trou.test.js`.

## 5 quater. Module 7 — orchestration et écriture des sorties

- **Forme (figée)** : un **cœur pur** `orchestrer({ evenements, calendrier, referentiel, catalogue, etat, aujourdhui, publics? })` (`publics` transmis au module 5, amendement du 2026-12-31) → `{ calendar, coverage, dashboard, etat_suivant }` (`fonda/engine/orchestration.js`, exports `orchestrer`, `VERSION_ETAT = 1`) et une **coquille d'E/S mince** (`fonda/scripts/moteur-a.js`), seulement smoke-testée. Seule la coquille lit l'horloge (date civile de Paris) ; le cœur la reçoit en `aujourdhui`.
- **Chaîne**, dans l'ordre des dépendances : `agreger → colorer → (frequencer, promouvoir) → composer → detecterTrous` (le module 6 consomme les `candidats_trou` du module 5). Les trois mémoires sont threadées d'une passe à la suivante.
- **Cadence : l'état et le calendrier avancent séparément** (point a, révisé après la relecture Codex du 2026-12-05).
  - *État* : la mesure (modules 1 à 4, et module 6 pour son historique) rejoue **chaque dimanche strictement compris** entre l'horloge de l'état et `aujourdhui`, comme l'auraient fait les crons hebdomadaires. Au **premier passage** (état absent), elle part de la veille de la première période : l'état est reconstitué depuis la rentrée. Une **passe finale** à `aujourdhui` suit ; `coverage`, `dashboard` et l'état viennent d'elle. Le calendrier n'intervient pas dans ce décompte : un calendrier rempli à l'avance ne fait sauter aucune passe.
  - *Calendrier* : la **semaine de référence** est la première semaine du calendrier qui finit `aujourdhui` ou plus tard (déterminée par la date). Si elle existe, rien n'est ajouté. Sinon, chaque semaine cible du module 5 **entièrement passée** (`au < aujourdhui`) est ajoutée **sans entrée**, car elle n'a jamais été servie (le module 5 ne la compte ni comme servie ni comme différée) ; puis la semaine cible encore jouable est ajoutée avec le menu.
  - *Mêmes trous au rejeu* : le module 5 ne reçoit que les semaines **antérieures** à la semaine de référence. Une première passe et son rejeu visent donc la même semaine et donnent le même menu, les mêmes `candidats_trou` et la même `coverage`, y compris en fin d'année.
  - *Pas de double comptage* : une passe ne fait avancer les modules 3 et 4 que sur une **nouvelle occurrence** ; le module 6 **remplace** le relevé de la période en cours. Rejouer la même date ne change ni le calendrier, ni coverage, ni dashboard ; l'état atteint son point fixe au 2e passage (`mouvement` « initial » → « stable », module 3).
  - Résout la dette d'ordre du §5 ter : une horloge d'état postérieure à `aujourdhui` lève (passages dans l'ordre), et le dimanche qui suit la fin d'une période (pendant les vacances) consigne son relevé complet avant la période suivante.
  - `last_updated` du calendrier = `aujourdhui` seulement si une semaine est ajoutée.
- **Écriture du menu** : une entrée par (bande, entrée du module 5), dans l'ordre du menu : `{ notion_id, matiere, palier, bande, difficulte, statut: "publie", set_id }`. Une difficulté **gris** lève (`TypeError`) : `calendar.json` ne l'accepte pas et aucune notion actuelle n'est concernée (solde la dette du §5 bis).
- **État** (décision B) : `fonda/data/moteur-a-etat.json` = `{ version: 1, annees: { "AAAA-AAAA": { horloge, frequence, promotion, trou } } }`, clé = `calendar.annee_scolaire`. Une année absente repart d'un état neuf ; les autres années sont recopiées sans être lues ; les clés sont triées. Solde le risque pluriannuel du §5 ter.
- **`coverage.json`** (point b), une ligne par notion du référentiel, triée par `notion_id` :
  - `a_des_fiches` : au moins un lot au catalogue ;
  - `n_fiches` : nombre de **cartes** (`item_ids`) de ses lots ;
  - `derniere_passation` : occurrence la plus récente (`AAAA-wSS`) parmi ses paliers dans l'agrégation, `null` sinon ;
  - `couleur` : pire couleur des paliers (rouge > ambre > vert > gris), écrasée en `trou` si un palier est dans `trous` ; une notion hors format n'est jamais `trou` ;
  - `statut` ∈ {`hors_format`, `acquise` (tous les jalons), `promue` (au moins un), `en_cours`} ;
  - `n_reponses_cumulees` : réponses de la **période en cours** (et non de l'année), tous paliers.
- **`dashboard.json`** (point c, décision A) : `par_groupe` reste `[]` (reporté : le moteur est interniveau). `agrege_etablissement`, sur la période en cours, hors référentiel exclu :
  - `adoption` : `n_matieres` = matières ayant au moins une réponse ; `n_revisions` = nombre de réponses ; `n_profs` et `n_jeux` = **`null`**, non calculables (événements anonymes ; lots joués absents de l'agrégation) ;
  - `delta_par_notion` : une ligne `{ notion_id, palier, occurrence_courante, occurrence_precedente, items_communs, delta }` par (notion, palier) du référentiel, reprise du Δ du §3 ; `null` sans donnée. **Fenêtres différentes** : l'adoption porte sur la période en cours, le Δ sur les deux dernières occurrences, éventuellement d'une **période antérieure** (début de période sans nouvelle réponse : adoption à 0, Δ de la période précédente toujours affiché).
- **Coquille** (point d) : `node fonda/scripts/moteur-a.js --evenements <fichier> [--donnees <dossier>] [--aujourdhui AAAA-MM-JJ] [--commit]`.
  - Elle lit `referentiel.json`, `catalogue-fonda.json`, `calendar.json`, `moteur-a-etat.json` (absent = premier passage) et le fichier d'événements. `--donnees` et `--evenements` sont résolus en chemins absolus.
  - **Le fichier d'événements est l'export COMPLET de l'année scolaire**, jamais un extrait des seules nouvelles réponses : le module 1 recalcule tout à partir de lui, et le module 6 remplace le relevé de la période en cours. Un extrait ferait baisser ou disparaître des totaux, sans que l'état persistant le compense.
  - Elle valide `calendar.json` (`validerCalendrier`) avant et après ; en cas d'échec, elle n'écrit rien.
  - Elle écrit les quatre sorties (JSON indenté, fin de ligne) d'abord à côté, sous un nom `.tmp` propre à l'exécution, puis les renomme. Les quatre renommages ne forment **pas** une transaction : la transaction est le **commit** (`--commit`, ou la CI qui ne commite qu'en cas de succès). L'exclusion de deux exécutions simultanées relève du cron.
  - Avec `--commit`, elle commite **les quatre fichiers nommés seulement**, sans pousser, et ne commite pas si rien ne change.
  - Hors module 7 : le cron (GitHub Action), le push et le branchement de la source d'événements.
- **Continuité du calendrier** : chaque semaine, sauf la première (libre), doit être la cible que le module 5 aurait visée après la précédente : le lundi suivant, ou le début de la période suivante s'il tombe en vacances. Sinon `TypeError` : un calendrier troué (édité à la main) ferait viser au module 5 une semaine passée. Le calendrier réel (w45–w51) est continu.
- **Entrées** : `aujourdhui`, `calendrier.annee_scolaire`, `periodes`, `semaines` et l'état sont contrôlés ici (`TypeError`) ; le reste l'est par les modules 1 à 6. Contrats : `fonda/engine/orchestration.test.js`, `fonda/scripts/moteur-a.test.js`.
- **Dette assumée** :
  - *`par_groupe`* : reporté (décision A) ; il demanderait un pipeline par niveau.
  - *`n_profs`, `n_jeux`* : `null` tant qu'aucune source ne les porte (identité du prof absente par construction ; `n_jeux` demanderait d'exposer les `set_id` joués dans la sortie du module 1).
  - *`n_reponses_cumulees` annuel* : le champ vaut la période en cours ; un cumul sur l'année scolaire demanderait d'étendre la sortie du module 1.

## 6. Événements et `defi_id` : du groupe au niveau

- L'événement porte **`niveau`** (6e, 5e, 4e, 3e) au lieu de **`grp`** (classe). La couleur, le seuil et le Δ se calculent par **(notion, palier), interniveau** (§1) ; le niveau sert au **tableau de bord**.
- Format : `defi_id = defi_{annee}-w{sem}_{niveau}_{slug}_{palier}`.
  - Le **palier** entre dans l'identifiant : solde la dette PRD §16.7 (deux lots nI/nF d'une même notion la même semaine ne partagent plus de `defi_id`).
  - L'**année** est **validée** à la résolution : un lien d'une autre année est refusé.
- **Grammaire cible (figée le 2026-11-26)** : `^defi_(\d{4})-w(\d{1,2})_(6e|5e|4e|3e)_([a-z0-9-]+)_(nI|nF)$` — année sur 4 chiffres, semaine ISO existante dans cette année, niveau ∈ {`6e`, `5e`, `4e`, `3e`}, slug du `notion_id`, palier.
  - Le segment niveau est une **métadonnée** : il doit être un token réel (sinon → invalide), mais c'est le champ `niveau` de l'événement qui fait foi. **Décision 1b = B (Éric, 2026-11-26)** : un désaccord entre le niveau du `defi_id` et celui de l'événement **n'invalide pas** la réponse, qui est comptée.
  - **Migration du générateur : soldée** (sous-étape a de la mise en service). `liens.js` génère un lien **par niveau** à la grammaire cible (année ISO de la semaine, `anneeIsoDeLaSemaine`) et valide l'année à la résolution ; `evenements.js` valide la même grammaire (semaine ISO existante comprise) et prend le `niveau` de l'appelant (sélecteur), jamais du `defi_id`. Le slug et le palier du `defi_id` doivent concorder avec `notion_id` et `palier` (`defi_id_incoherent`), le niveau jamais (1b = B). Bascule propre : aucun lien à l'ancien format n'ayant été distribué, il n'est plus résolu (`valide: false`) ; `classes.json` n'est plus lu. Verrou « un vote » canonique `(année, semaine numérique, set_id, item_id)`, **sans le niveau** : `w5`/`w05` et un lien d'un autre niveau pour la même carte ne rouvrent pas le vote. Le `defi_id` ne portant que le slug, le référentiel exige des **slugs uniques** (`validerEnveloppeReferentiel`) et une résolution ambiguë est refusée ; la résolution s'appuie sur la garantie de `validerCalendrier` (`iso_week` uniques) et ne revérifie pas les semaines en double. Clé de stockage local renommée `fonda_evt_mesure_v2` (schéma du verrou changé) : les anciennes données sont ignorées, jamais mélangées.
  - **Dette (non atteignable)** : pour les années 0 à 99, la vérification « semaine ISO existante » d'`evenements.js` et du Code node n8n (`Date.UTC`, qui ramène ces années à 1900–1999) diverge de celle de l'agrégation. Sans effet sur les années réelles ; à aligner à l'échelle du moteur si cela devenait pertinent.
  - **Avant le go-live, étape séparée** : aligner la sévérité du Code node n8n de collecte sur `validerEvenement` (cohérence `rang_local`/`dt_jours`, date impossible) et le couvrir par un test exécutant le vrai Code node (nouveau `.js` sous `n8n/` : amendement du témoin). Écart préexistant à la migration.

## 7. Interprétations confirmées et points reportés

- **Confirmé (2026-11-25)** : « stable » = **2 passes vertes consécutives** ; une passe ne compte qu'**à partir de 25 réponses (≥ 25, §2)** ; « acquise » = **espacement maximal**.
- **Soldé (sous-étape a de la mise en service)** : migration du générateur (`liens.js`, `DEFI_ID_PATTERN` d'`evenements.js`) vers la grammaire cible du §6 ; tag `grp` d'`AGENTS.md`. La résolution des anciens liens est **abandonnée** (bascule propre, aucun lien distribué).
- **Reporté** : PRD §6 (« comparaison par groupe ») et PRD §3.5 (`dashboard.json` par `grp`).
