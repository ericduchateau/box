# fonda/data — contrats de données Box-FONDA (T1)

Source de vérité fonctionnelle : [`docs/PRD-Box-FONDA.md`](../../docs/PRD-Box-FONDA.md) §3, §10, §14. Ce fichier documente les schémas **tels qu'implémentés ici** et signale les quelques endroits où le PRD laissait un choix d'enveloppe JSON à trancher — tout est validable par [`fonda/scripts/validate.js`](../scripts/validate.js).

Convention d'id de notion : `{matiere}.{slug}`, `matiere` ∈ `fr` | `maths`, `slug` en kebab-case sans accent. Validé par le pattern `^(fr|maths)\.[a-z0-9-]+$`.

---

## `referentiel.json` — v2, diagnostic évaluations nationales 4e 2026

**Révisé le 2026-10-05** (remplace le seed v1 ci-dessous) : 12 notions issues du diagnostic réel des évaluations nationales 4e 2026 du collège (données agrégées, anonymes), reframées en 4 **axes** transversaux (`Comprendre`, `Représenter`, `Raisonner`, `Exprimer`) plutôt qu'en simple découpage par matière. `version` est passée en chaîne (`"2.0"`) — le validateur accepte les deux formes (chaîne ou entier), pour ne pas casser un futur retour en arrière.

| Champ | Type | Notes |
|---|---|---|
| `id` | string | `{matiere}.{slug}`, unique — inchangé |
| `matiere` | `"français"` \| `"maths"` | inchangé — déterminant le relecteur |
| `relecteur` | `"justine"` \| `"eric"` | **nouveau, obligatoire** — routing explicite, cohérent avec `matiere` (`français`⇔`justine`, `maths`⇔`eric`) : le validateur rejette toute incohérence, pour protéger le routage de relecture (G4) même si `matiere` et `relecteur` sont saisis séparément. |
| `axe` | `"Comprendre"` \| `"Représenter"` \| `"Raisonner"` \| `"Exprimer"` | **nouveau, obligatoire** — remplace `categorie` (v1) comme couche de regroupement, mais porte un sens pédagogique transversal plutôt qu'une simple famille de matière. |
| `libelle` | string | inchangé |
| `paliers` | `["nI","nF"]` | inchangé dans sa valeur, mais désormais validé **strictement égal** à ce tableau exact (plus seulement « non vide ») |
| `palier_amorce` | string (`"nI"` \| `"nF"`) | **changement de type** : v1 en faisait un tableau (`["nI","nF"]` ou `["nI"]`) ; v2 en fait une chaîne unique — un seul palier d'amorce par notion. Doit être présent dans `paliers`. |
| `priorite_initiale` | `"rouge"` \| `"ambre"` \| `"vert"` | **enum changé** : `"gris"` (v1) a disparu, remplacé par `"rouge"` (sévérité la plus forte) ; `"vert"` ajouté (notion déjà satisfaisante au diagnostic). C'est la sévérité du **diagnostic de départ**, pas la couleur live du dispositif (celle-ci viendra de l'usage réel des cartes BOX). |
| `frequence_base_semaines` | int | inchangé |
| `exploitable_fonda` | booléen, **facultatif** (absent = `true`) | **nouveau (2026-12-05)** — `false` = notion injouable en carte texte, accompagnée de `raison_non_exploitable` (chaîne non vide). Lu par le Moteur A, module 6 : une notion non exploitable n'est jamais un trou ⬛ (`hors_format`). Doit rester égal à `NOTIONS_EXCLUES_FIGURES` de `generer-lot-fonda.js` (test du module 6) jusqu'à la convergence vers ce champ comme source unique. |

**Retirés du contrat v2** (champs de l'ancien seed, plus validés — peuvent être absents sans erreur) :
- `categorie` → remplacé conceptuellement par `axe` (regroupement pédagogique, pas juste une famille de matière).
- `programme_refs` → abandonné, aucun équivalent v2.
- `eval_nat_domaine` → remplacé par `taux_eval.domaine` (imbriqué, voir ci-dessous), **laissé souple** (non validé par le script).

**Laissés volontairement souples (présents ou non, jamais validés)** : `ordre` (ordre d'affichage), `note` (commentaire libre), `disciplines` (disciplines pouvant prescrire le défi), `micro_competence` (texte libre), `enonce_modele` (énoncés réels des évaluations, **amorces de génération pour T6, jamais à recopier tels quels — varier les contextes est une règle impérative, voir `convention.variete_generation` dans le fichier**), `taux_eval` (diagnostic détaillé : `domaine`, `satisfaisant_college`, `items`).

### Historique — seed v1 (11 notions, PRD §3.1/§14, remplacé)

Le seed v1 partait de la pré-pondération nationale PRD §14 (ratio ambre/gris), avec `categorie`/`programme_refs`/`eval_nat_domaine` et `palier_amorce` en tableau. Il éclatait la ligne groupée PRD §14 *« Proportionnalité · Grandeurs & mesures · Espace & géométrie »* en 3 notions distinctes partageant une `categorie`. Remplacé en v2 par le diagnostic réel du collège — conservé ici comme trace, pas comme contrat actif.

---

## `calendar.json` — v2 (calendrier FONDA réel, 2026-10-27)

Extension additive du PRD §3.3 : `semaines[]` reste au premier niveau (lu par `fonda/engine/liens.js` et la page niveau).
```
{ version: 2, last_updated, annee_scolaire: "2026-2027", zone: "B",
  source_vacances,                                   // source officielle citée (data.education.gouv.fr)
  vacances: [ { libelle, du, au, reprise } ],        // du/au = jours sans cours inclus ; reprise = 1er jour de classe
  periodes: [ { id: "P1".."P9", libelle, du, au,
                bandes: { "<bande>": { genere, bilan, justification } } } ],
  semaines: [ { iso_week, du (lundi), au (vendredi), periode_id,
                entrees: [ { notion_id, matiere, palier, bande,
                             difficulte: { valeur: "rouge"|"ambre"|"vert", source: "priorite_initiale"|"stats_cartes" },
                             statut: "publie"|"planifie",
                             set_id } ] } ] }        // set_id SEULEMENT si statut = publie
```
- **Bandes** (`BANDES`, `fonda/engine/liens.js`) : `c3` = 6e, `c4-milieu` = 5e + 4e, `c4-fin` = 3e. Les liens de défi sont **par niveau** (un lien par entrée publiée, partagé par les classes du niveau, `docs/SPEC-moteur-a.md` §6) ; `classes.json` n'est plus lu.
- **Contrainte dure** : une entrée `publie` pointe un `set_id` publié au catalogue pour la même notion et le même palier ; une entrée `planifie` n'a pas de `set_id` (case grisée, jamais de lien). Revérifié à l'affichage contre le catalogue chargé.
- **Couleur** : la page lit `difficulte.valeur`. Au départ `source: priorite_initiale` (valeur = celle du référentiel, vérifiée) ; passer aux statistiques agrégées des cartes = réécrire `valeur` avec `source: stats_cartes`, sans toucher la page. Une valeur « nouvelle » (notion pas encore mesurée) sera ajoutée à l'enum avec ces statistiques.
- **Étoiles** : `palier` (★ nI, ★★ nF). **Grisage** : par case (planifiée) ; une période n'est grisée en entier que si elle n'a aucune entrée pour la bande. `genere: true` = toutes les entrées de la période/bande publiées, et bilan obligatoire.
- Au plus une fiche par matière, par bande et par semaine (1 maths + 1 français) ; une semaine peut n'en avoir qu'une. Les notions exclues (`NOTIONS_EXCLUES_FIGURES`, source unique `fonda/scripts/generer-lot-fonda.js`) sont refusées au calendrier quel que soit le statut, à la réservation et à la génération (script local et workflow n8n) :
  - `maths.geometrie` : items intrinsèquement géométriques, la figure est indispensable ;
  - `fr.changer-representation` : suspendue — domaine documents composites : seule la face texte↔tableau est jouable sans visuel, couverture jugée insuffisante (décision Éric 2026-11-02) ;
  - `maths.comprendre-document` : injouable sans document composite (règle 7).
- **Résidu assumé** : l'exclusion garde la **génération** et le **calendrier**, pas la **publication**. `publier-lot.js`, l'orchestrateur repris après génération, l'intérim et le front ne consultent pas cet ensemble : un candidat d'une notion exclue déjà généré, relu et signé resterait publiable. Au 2026-11-02, aucune de ces notions n'a de ligne au journal, de lot publié ni de calibration dans le dépôt (candidats Drive non inspectés). Un test (`fonda/data/catalogue.test.js`) refuse toute ligne `reserve` pour une notion exclue.
- Cohérence calendaire : `zone` = `"B"` (Lille) ; `annee_scolaire` AAAA-(AAAA+1), qui encadre toutes les dates ; semaine pleine `au = du + 4` (une semaine légitimement tronquée par un férié en bord de période devra faire l'objet d'une exception documentée) ; chaque `reprise` est le début d'une période, avec une seule exception explicite : les vacances d'été (identifiées par leur début, à partir du 1er juin BBBB), dont la reprise est la rentrée suivante (entre le 15 août et le 30 septembre BBBB) ; toutes les autres dates (vacances, périodes, semaines) restent dans l'année scolaire ; aucun chevauchement.
- Le « jour » de l'affichage est la date à **Paris**, quel que soit le fuseau de l'appareil ; la semaine affichée court du lundi au dimanche (le week-end garde les notions de la semaine) — même règle (vacances prioritaires) pour l'accueil, le calendrier et la page niveau ouverte sans `semaine=`. `calendar.json` et `catalogue-fonda.json` sont lus en `cache: 'no-cache'` : une fiche publiée s'affiche aussitôt.
- Vacances zone B 2026-2027 (Lille) : jeu `fr-en-calendrier-scolaire`, consulté le 2026-10-27. Le pont de l'Ascension (7 mai 2027) n'est pas une semaine de vacances et n'est pas modélisé.

Pages : `?fonda=1` = accueil « Notions de la semaine » (sélecteur de niveau d'abord si aucun niveau mémorisé ; en vacances, les fiches de la semaine de reprise) ; `?fonda=1&page=calendrier&bande=…` = affichage par période.

## `publics.json` — publics des lots par bande (publics-fonda/v1, 2026-12-29)

- **Décision d'Éric (2026-12-29)** : on garde les priorités, paliers et couleurs issus de la 4e (milieu de cohorte). Les exercices officiels de début de 6e (DEPP 2026) servent seulement de **modèles d'énoncés** (`referentiel.json`, `enonce_modele_6e`) pour des lots **réservés à la 6e**.
- `reserves` : `{ set_id: [bandes] }`, lot servi **uniquement** à ces bandes. Écrit par `generer-lot-fonda.js --reserver <notion> --public 6e` (avec le journal, même commit), relu par la génération (locale et n8n) pour choisir le prompt 6e.
- `exclus` : `{ bande: [set_id] }`, lots jamais servis à la bande. Au 2026-12-29 : pour `c3`, les 4 lots de maths jugés non adaptés à la 6e par Éric et Justine.
- Lot non renseigné : servi à toutes les bandes (modèle interniveau). C'est une décision d'**affectation**, relue en PR, pas une propriété signée du lot ; aucun artefact signé n'est modifié. L'entraînement et les liens directs ne filtrent pas (décision d'Éric : lots 6e visibles par tous en entraînement).
- **Contrôle** : `validate.js` et le Moteur A (avant et après sa passe) refusent toute entrée du calendrier qui sert un lot à une bande qui l'exclut, ou hors de sa réservation ; fichier absent ou invalide = arrêt. **Phase 2 (avant d'activer P4)** : le menu du Moteur A choisira les lots par bande ; d'ici là, une passe qui servirait un lot interdit échoue sans rien écrire.

## `coverage.json` — PRD §3.4

Enveloppe choisie : `{ version, last_updated, notions: [] }`, où chaque élément de `notions` suit la forme du PRD (`notion_id, a_des_fiches, n_fiches, derniere_passation, couleur, statut, n_reponses_cumulees`). Écrit par le Moteur A (`fonda/scripts/moteur-a.js`, SPEC Moteur A §5 quater) ; une ligne par notion du référentiel, triée par `notion_id` :
- `a_des_fiches` : au moins un lot au catalogue ; `n_fiches` : nombre de **cartes** (`item_ids`) de ses lots ;
- `derniere_passation` : occurrence la plus récente (`AAAA-wSS`) avec des réponses, tous paliers, `null` sinon ;
- `couleur` : pire couleur des paliers (rouge > ambre > vert > gris), `trou` si un palier est un trou ⬛ (jamais pour une notion hors format) ;
- `statut` ∈ `hors_format`, `acquise`, `promue`, `en_cours` ;
- `n_reponses_cumulees` : réponses de la **période en cours** seulement (pas un cumul annuel).

## `dashboard.json` — PRD §3.5

Enveloppe choisie :
```
{ version, last_updated,
  par_groupe: [],              // éléments { grp, notion_id, occurrences[], delta, couleur, cartes_rouges[] }
  agrege_etablissement: {
    adoption: { n_profs, n_matieres, n_jeux, n_revisions },
    delta_par_notion: []
  }
}
```
Écrit par le Moteur A (SPEC Moteur A §5 quater). `par_groupe` reste `[]` (reporté : le moteur est interniveau). `agrege_etablissement` porte sur la période en cours, réponses hors référentiel exclues :
- `adoption` : `n_matieres` = matières ayant au moins une réponse ; `n_revisions` = nombre de réponses ; `n_profs` et `n_jeux` valent **`null`** (non calculables : événements anonymes ; lots joués absents de l'agrégation) ;
- `delta_par_notion` : `{ notion_id, palier, occurrence_courante, occurrence_precedente, items_communs, delta }` par (notion, palier) du référentiel.

Attention, les fenêtres diffèrent : l'adoption porte sur la **période en cours**, le Δ sur les **deux dernières occurrences**, qui peuvent appartenir à une période antérieure (en début de période, adoption à 0 mais Δ de la période précédente toujours présent).

## `moteur-a-etat.json` — mémoire du Moteur A

`{ version: 1, annees: { "AAAA-AAAA": { horloge, frequence, promotion, trou } } }` : sorties complètes des modules 3, 4 et 6 de la dernière passe, clé = `annee_scolaire` de `calendar.json` (une nouvelle année repart d'un état neuf), `horloge` = date de la passe. Écrit par `fonda/scripts/moteur-a.js`. **Pas de fichier initial** : son absence vaut premier passage, qui reconstitue l'état depuis la veille de la première période (un rejeu par dimanche). Ne pas éditer à la main.

Le fichier d'événements passé à `moteur-a.js --evenements` doit être l'**export complet de l'année scolaire** (jamais les seules nouvelles réponses) : le moteur recalcule tout à partir de lui.

---

## `fonda/fixtures/events.sample.json` — PRD §3.2

Jeu d'événements **synthétiques et anonymes** (aucune donnée réelle d'élève, aucun identifiant individuel). Couvre les quatre `niveau` (6e à 3e), plusieurs `ctx`, paliers, et deux niveaux de `rang_local` (avec `dt_jours: null` au rang 1, conforme au PRD). Sert de fixture pour le validateur et pour les tests du Moteur A (T3). Les `defi_id` suivent la grammaire cible (`docs/SPEC-moteur-a.md` §6) : semaine ISO du `ts`, niveau, slug de la notion, palier.

---

## `pilote-t6-relecture.json` (T6a) — FIXTURE TECHNIQUE, pas un échantillon de qualité

**Requalifié après critique Codex (T6a)** : ce fichier exerce la **chaîne** de génération (ids système, schéma candidate, anti-clone, routage par relecteur) — ce n'est **pas** un échantillon validé de qualité pédagogique. 24 jeux (12 notions du référentiel × paliers `nI`/`nF`), 143 candidates (1 carte retirée, voir point (b) ci-dessous), partitionnées par `relecteur` (72 Justine / 71 Éric). **Rien n'est publié** : `statut` vaut `"attente"` pour toutes les cartes (**forcé** au dépôt, voir `deposerEnRelecture` ci-dessous — pas seulement déclaré), `source` vaut `"T6-pilote"`.

**Pourquoi la requalification, et ce qui a été tranché (Éric, répartition validée)** : rejoué contre le vrai correcteur (`fonda/engine/correction.js`), 42/144 réponses de référence échouaient initialement. Trois traitements distincts, appliqués :
- **(a) 11 cartes en `€`** → corrigé dans **`correction.js`** : la grammaire d'unité plausible accepte désormais `\p{Sc}` (catégorie Unicode *Symbol, Currency* — €, $, £, ¥..., pas une liste en dur). Ces 11 cartes ne sont plus un faux `carte_invalide` — elles rejoignent cependant le cas (c) ci-dessous (aucune ne déclare `unite`).
- **(b) 1 carte retirée** : l'encadrement « Entre quels deux entiers consécutifs se trouve 56/10 ? » → « 5 et 6 », deux valeurs attendues, incompatible avec le profil `numerique` qui en compare une seule. Retirée du fixture, pas « réparée » (144 → 143 candidates, 72 Éric → 71).
- **(c) 41 cartes (30 initiales + les 11 du point a) — volontairement NON corrigées**, marquées `_fixture_note: "unite_manquante"` : leur réponse porte une unité physique ou monétaire mais la carte ne déclare pas de champ `unite` — **le correcteur a raison** (règle §5.1 : « unité exigée seulement si la carte le précise »), c'est la rédaction de ces cartes de fixture qui est incomplète. Verrouillé par test (`generer-pilote-t6.test.js`) : exactement ces 41 cartes, ni plus ni moins, peuvent diverger du correcteur ; toute autre carte DOIT le passer.

Des défauts éditoriaux (biais de réponse répétitif, amorces proches de `enonce_modele`, cartes qui mesurent autre chose que la compétence visée) ont aussi été relevés par la critique — **non corrigés ici** : c'est le rôle de la relecture humaine (Justine/Éric), pas du code.

Produit par [`fonda/scripts/generer-pilote-t6.js`](../scripts/generer-pilote-t6.js) (fixture technique hors chaîne de production : ne consulte pas `NOTIONS_EXCLUES_FIGURES` et contient encore des contenus pour des notions exclues — à nettoyer ; script one-shot, zéro appel réseau) à partir d'un contenu **rédigé à la main** — pas d'appel API à un modèle (aucune credential modèle n'est câblée dans cet environnement). La chaîne elle-même ([`fonda/engine/generation.js`](../engine/generation.js)) est testée (41 tests) ; **le texte des cartes ne l'est pas** au sens pédagogique — seule sa conformité de *forme* (et, depuis T6a, sa compatibilité de *correction* pour les cartes non notées) l'est.

**`deposerEnRelecture()` est IMPRENABLE au dépôt (T6a, durci en 2 passes de critique Codex)**, pas seulement par confiance dans la candidate reçue :
- `statut` est **forcé** à `"attente"` — toute valeur entrante (`"validée"`, `"rejetée"`) est écrasée.
- `matiere`/`relecteur` sont **dérivés du référentiel réel** (`notions`, passé en option) via `notion_id` — jamais lus depuis la candidate. `notion_id` absent, ou notion du référentiel elle-même mal formée/dupliquée → rejet (jamais "la dernière entrée gagne").
- Gel **profond récursif** (toute la candidate, à tout niveau d'imbrication) ; unicité `(set_id, item_id)`, cohérence `set_id` ↔ `notion_id` ↔ `palier`, et unicité `set_id` ↔ `notion_id` dans un même lot, vérifiées au dépôt.
- Chaque candidate est lue par un aller-retour JSON unique avant validation (neutralise un getter/`toJSON` forgé qui ferait diverger ce qui est validé de ce qui est déposé).

**Trois dettes/écarts distincts, ne pas les confondre** :
- **Dette ids (T6) — LEVÉE.** `set_id`/`item_id` sont dérivés uniquement de `(notion_id, palier, séquence)` / d'un index, jamais du texte de la carte. Voir `fonda/engine/README.md`.
- **🔖 Dette T6b — OUVERTE.** Génération réelle par API via workflow n8n (canal A), sortie en file de relecture, jamais au catalogue ; le vrai lot pilote sera généré puis relu avec Justine/Éric. Règle à respecter dès la vraie génération : **toute carte dont la réponse porte une unité DOIT déclarer le champ `unite`** — c'est l'absence de cette règle qui a produit les 41 cartes `_fixture_note` de ce fixture technique.
- **Écart constaté (pas une dette T6 à proprement parler, mais à corriger avant tout usage réel)** : le mécanisme de relecture existant (`BOX - Selection Prof`, n8n) route par email du prof **soumissionnaire**, pas par relecteur nommé (Justine/Éric) — il n'a ni `statut` ni `relecteur`. Ce fichier est prêt à être consommé par un futur câblage (nouveau workflow ou email adapté), **non fait ici** (zéro action n8n en T6).

Schéma d'une candidate (PRD §3.6 + §5.1, adapté T6) :
```
{ set_id, item_id,                               // ids système (remplacent card_id), motif vérifiable
  notion_id, matiere, relecteur,                   // relecteur dérivé de matiere, cohérence revérifiée
  palier ("nI"|"nF"), difficulte ("facile"|"moyen"|"difficile"),  // convention BOX existante
  question, reponse,
  profil_correction ("sens"|"orthographe"|"numerique"|"exact"),   // §5.1
  reponses_acceptees[], seconde_chance (bool, défaut false),
  statut ("attente"|"validée"|"rejetée"), source, ts,
  contexte,                                        // AJOUT T6, absent du PRD — anti-clone, voir ci-dessous
  _fixture_note }                                  // optionnel, UNIQUEMENT dans ce fixture technique T6a — jamais dans le futur vrai lot (dette T6b)
```

**Anti-clone (`validerJeu`) : condition nécessaire, pas suffisante.** Le validateur vérifie que les `contexte` d'un même jeu sont deux-à-deux distincts — il ne lit pas `question` et ne prouve donc aucune diversité pédagogique réelle. La variété de fond (règle `convention.variete_generation` de `referentiel.json` : les `enonce_modele` sont des amorces, jamais un moule) reste jugée à la **relecture humaine**.

**QCM — anti-biais de position (convention, pas un champ vérifié par le code) : la lettre de la bonne réponse ne doit jamais être déductible de l'énoncé.** Trouvé en lot de validation (2026-10-11, `fr.comprendre-consigne/nI`) : une carte citait « réponds uniquement à la question **2** » et plaçait la bonne réponse en option **B** — déductible par simple comptage de position, sans lire le contenu. En particulier, si la consigne/l'énoncé cite un repère ordinal (« la question 2 », « le 3e », « ligne B »…), la bonne réponse ne doit **pas** se trouver à la position correspondante — à vérifier à la relecture humaine pour tout lot écrit à la main ou généré ; appliqué comme consigne de prompt dans `generer-lot-fonda.js` (règle 4) pour la génération automatique, mais **non vérifiable automatiquement** (comme la variété de fond ci-dessus).

Validé par `node --test fonda/scripts/generer-pilote-t6.test.js` (8 tests : schéma, anti-clone, équilibre 72/72, motifs d'id, intégration CLI).

## `classes.json` (T3)

Liste des 20 classes de l'année, format **3 chiffres sans lettre** (ex. `"601"`). **N'est plus lu par aucun code** depuis la migration du `defi_id` au niveau (`docs/SPEC-moteur-a.md` §6) : l'événement porte un `niveau` ∈ {6e, 5e, 4e, 3e}, ensemble fixe, et les liens sont par niveau. Conservé sur décision d'Éric (suppression non actée).

## `destinataires.json`

Structure par niveau (`6e`/`5e`/`4e`/`3e`, vide) et **identifiants** de relecteurs (`eric`, `justine`) avec leur nom affichable. **Aucune adresse e-mail dans le dépôt** (public) : les adresses vivent dans n8n (chaîne FONDA, PRD §2 bis). Le relecteur **attribué** à une notion vient de `referentiel.json` (champ `relecteur`), jamais du libellé de matière.

## `relecture-interim.json` — relecteur de secours en intérim (CDC r9 §20.6)

`{ "schema": "relecture-interim/v1", "entrees": [ { relecteur_titulaire, relecteur_de_secours, motif, periode, du, au } ] }`. Une entrée autorise le **secours** (seul « eric » signe en saisie locale) à relire une notion dont le relecteur attribué (référentiel, **inchangé**) est le **titulaire**, du `du` au `au` inclus (heure de Paris), dans la période `periode` de `calendar.json` (`au` ≤ fin de la période ; `du` peut la précéder). Clés exactes, relecteurs connus, titulaire ≠ secours, motif **public et fonctionnel** (aucun détail privé ni financier), aucune fenêtre chevauchante pour un même titulaire. Validé par `validate.js` (fonda/scripts/interim.js, seule source des règles). Lu par le signataire **sur design** (fetch explicite), jamais dans la copie de travail ; retirer l'entrée interdit toute nouvelle saisie ou clôture sans toucher aux attestations déjà signées. Procédure : `fonda/scripts/SIGNATAIRE.md`.

## `catalogue-fonda.json` + `lots/` — lots PUBLIÉS (contrats v1, 2026-10-13)

Ce que l'élève lit (servi par GitHub Pages, aucun webhook) : `catalogue-fonda.json` (`catalogue-fonda/v1`) liste les lots publiés ; chaque lot est dans `lots/<set_id>.json` (`lot-fonda/v1`). Contrats et validation : [`fonda/engine/catalogue.js`](../engine/catalogue.js) (partagé par le front, `fonda/scripts/publier-lot.js` et le test CI `fonda/data/catalogue.test.js`).

- **`set_id` canonique** `set_fonda_{slug}_{nI|nF}_{NN}`, unique ; `fichier` = exactement `lots/<set_id>.json`.
- **Liste blanche** de champs (racine et cartes) : aucun `id` BOX, `prof_email`, `prof_nom`, `code_suppression`, `review_key`, `review_token`.
- **Empreinte** `sha256:` du contenu pédagogique (questions, réponses, profils, réponses acceptées, unité, arrondi, seconde chance, dans l'ordre d'affichage) — exclus car ni affichés ni notés : `difficulte`, `numero`, `contexte`. Vérifiée par le front avant tout affichage.
- **Attestation** obligatoire par entrée. `manuelle-historique` = les 8 lots du lot de validation, relus par Éric le 2026-10-11, attestation déclarative (pas une preuve technique). `cloture-signee` (Type 2) = enveloppe `{ type, charge, signature }` produite par `signer-cloture.js` : signature RSA-SHA256 PKCS#1 v1.5 sur les octets canoniques de la charge, vérifiée par `publier-lot.js` et la CI avec une clé déclarée dans `fonda/data/cles/cles.json` (clé publique `eric-2026`, RSA 3072, valide du 2026-10-15 au 2030-10-15 ; la clé privée reste chiffrée sur le Mac d'Éric, hors dépôt et hors Dropbox).
- **Anti-écrasement** : une entrée publiée est immuable ; toute modification pédagogique = nouveau `set_id` (séquence suivante) + nouvelle relecture. **Retrait** = retirer l'entrée **et** le fichier dans un même commit (le fichier reste dans l'historique Git).

`lots-fonda-calibration/` : lots **candidats non relus** (même format, `revue_carte_par_carte: false`), jamais lus par l'app. `scripts/migrer-lots-v1.js` : migration ponctuelle du 2026-10-13 (conservée pour traçabilité).

---

## Validation

```
node fonda/scripts/validate.js
```

Zéro dépendance (Node natif uniquement, pas de `package.json`). Vérifie, pour `referentiel.json` (v2) :
- enveloppe (`version` chaîne ou entier, `last_updated`, `notions` non vide) ;
- unicité et pattern des `id` ;
- `matiere` ∈ {français, maths} et `relecteur` ∈ {justine, eric}, **cohérents entre eux** (français⇔justine, maths⇔eric) ;
- `axe` ∈ {Comprendre, Représenter, Raisonner, Exprimer} ;
- `paliers` strictement égal à `["nI","nF"]` ; `palier_amorce` (chaîne) ∈ {nI, nF} et présent dans `paliers` ;
- `priorite_initiale` ∈ {rouge, ambre, vert} ;
- `frequence_base_semaines` entier positif ;
- **ne valide plus** `categorie`/`programme_refs`/`eval_nat_domaine` (retirés du contrat, voir ci-dessus) ; **ne valide pas** `ordre`/`note`/`disciplines`/`micro_competence`/`enonce_modele`/`taux_eval` (laissés souples).

Et aussi : `calendar.json` v2 complet (`validerCalendrier`, contre le référentiel et le catalogue publié) ; enveloppe minimale de `coverage.json`/`dashboard.json` ; schéma et types de chaque événement de `events.sample.json`, **liste blanche stricte des 11 champs du schéma** (tout champ supplémentaire est rejeté, cf. G3), enums (`palier`, `ctx`, `result`), cohérence `rang_local`/`dt_jours`, et — contrôle déjà présent avant la révision v2, c'est lui qui a détecté la divergence de la fixture au moment du changement de référentiel — que chaque `notion_id` référencé existe bien dans `referentiel.json`.

Code de sortie non nul si une vérification échoue (utilisable en CI plus tard). `fonda/scripts/validate.js` exporte aussi, sans lecture disque (réutilisables/testés dans `validate.test.js`) :
- `validerEvenement(event, notionIds)` (T3) — réutilisé par [`fonda/engine/evenements.js`](../engine/evenements.js) avant toute mise en file ;
- `validerNotion(notion)` — valide une notion isolée contre le schéma v2 ci-dessus ;
- `validerEnveloppeReferentiel(data)` — valide l'enveloppe du référentiel isolément.
