# AGENTS.md — Projet BOX / Box-FONDA

> Règles **de ce dépôt**, pour Claude Code et Codex. Elles **complètent** les règles globales (`~/.codex/AGENTS.md`), elles ne les remplacent pas.
> **Source de vérité fonctionnelle : `docs/PRD-Box-FONDA.md`.** En cas de doute, le PRD tranche. Si le code existant diverge du PRD, **le signaler** au lieu d'improviser.

---

## Le projet

**BOX** — un prof dépose un PDF de cours → génération de flashcards question/réponse → révision en ligne par répétition espacée, **sans compte élève**.
**Box-FONDA** — extension « savoirs fondamentaux » (littératie / numératie) : calendrier roulant de défis courts, mesure de rétention **par groupe**, tableau de bord, et génération assistée de fiches **validée par un humain**.

Contexte : dépôt à l'AAP **CARDIE-SEPIA 2026-2027** (échéance **21/10/2026**), thème savoirs fondamentaux. Box-FONDA est une extension **de BOX**, pas d'IA-zimut.

---

## Architecture (ne pas casser l'existant)

- **Front** : site **statique** (GitHub Pages). Pas de backend. Les pages lisent des **JSON commités**.
- **Collecte** (seul composant dynamique) : **webhook n8n → Google Sheet / Drive**.
- **Calcul** : **GitHub Action en cron hebdomadaire** (script du dépôt) ; exécutable aussi à la main. *(Cible Box-FONDA — n'existe pas encore dans ce repo, voir constats ci-dessous.)*
- **Dépôt prof** : **Tally** + **Google Form** (deux voies parallèles — couvrir avec/sans compte Google).
- **Stockage fiches** : **BOX** : Google Drive + `catalogue.json` (catalogue public via `?set=...`). **FONDA** : **JSON commités** (`fonda/data/catalogue-fonda.json` + `fonda/data/lots/`), Drive `FONDA-Lots` pour la génération et la relecture uniquement. **Aucune route BOX n'est utilisée par FONDA** (PRD §2 bis).
- **9 workflows n8n** existants (génération ×2, catalogue, fiche, suppression, question, sélection + anciens liens validation/rejet **conservés pour compat**) → **ne pas les casser**.

### Constats de la cartographie (2026-10-03, lecture seule du repo)

- `box/` est la **racine du dépôt Git** (`github.com/ericduchateau/box`, branches `main`/`design`), pas un sous-dossier d'un monorepo. C'est ici que `AGENTS.md`/`CLAUDE.md` doivent rester pour être lus par les deux outils.
- **Front 100 % statique, zéro framework, zéro build** : `index.html` (291 lignes) + `js/app.js` (catalogue, révision, suppression, question élève→prof) + `js/chimney.js` (animation de fin d'écran) + `js/config.js` (URLs webhooks, couleurs par matière, `DEMO_MODE: false`) + `css/style.css`. Pas de `package.json`.
- **`catalogue.json` à la racine du repo est un fichier mort** (`{"total_sets":0,"sets":[]}`, jamais lu par le front — vérifié par grep sur `js/`). Le vrai catalogue vit sur Google Drive, servi en direct par le webhook `/box-catalogue`. Ne pas le confondre avec `fonda/data/catalogue-fonda.json` (lots FONDA publiés, PRD §2 bis) — fichier différent, commité. (Correction : le PRD §3.4 décrit `coverage.json`, pas un catalogue.)
- **Correction du décompte** : 9 workflows n8n actifs, pas 8 (`BOX - Selection Prof` ajouté le 2026-10-01, cf. `AVANCEMENT.md`). `Validation Prof` et `Rejet Prof` restent actifs uniquement pour que les emails envoyés avant cette date restent cliquables — toute nouvelle génération pointe vers `/box-select`.
- **Aucun code serveur dans ce repo** : toute la logique dynamique (génération Claude, validation, calcul) vit dans n8n, hébergé hors dépôt (`n8n.srv868991.hstgr.cloud`). Le **Calcul en GitHub Action cron** du PRD (§2) est donc entièrement **à construire** — rien d'équivalent n'existe aujourd'hui dans `.github/` (le dossier n'existe pas).
- `design_handoff_chimney_tetris/` : bundle de handoff (Claude Design) à l'origine de `js/chimney.js` — conservé en référence, ne pas le supprimer sans vérifier qu'il n'est plus référencé ailleurs.
- `notice-box.md` : notice papier à destination des collègues (mode d'emploi), distincte de la doc technique.
- `AVANCEMENT.md` existait déjà avant cette cartographie (incident Tally, bugs Drive, workflow Selection Prof) — continué, pas recréé.

---

## Modèle de branches (décision du 2026-10-21, après l'incident #28)

- **`design`** = branche d'intégration et **branche par défaut** du dépôt. **Toutes** les PR de travail la ciblent. Elle contient toujours tout le code (référence de confiance du signataire : chaîne du **premier parent** de `origin/design`).
- **`main`** = production (GitHub Pages). Mise à jour **uniquement** par une PR de mise en production `design → main`, en **merge commit**, sur go explicite d'Éric. La CI refuse toute PR vers `main` dont la source n'est pas la branche `design` de ce dépôt (fork exclu).
- Ramener `main` dans `design` (si jamais nécessaire) : PR `main → design` en **merge commit**, jamais fast-forward, squash ni rebase (ici, `main` n'a pas `design` sur sa chaîne de premier parent : un fast-forward de `design` y mettrait l'historique de `main` et ferait échouer le contrôle d'immuabilité).
- Liens de PR : toujours `https://github.com/ericduchateau/box/compare/design...<branche>` (cible explicite), jamais `pull/new/<branche>` (cible la branche par défaut).

## Garde-fous NON négociables (G1–G7)

- **G1 — Autonomie vs IA-zimut.** Aucune dépendance aux photos ou au pipeline d'IA-zimut. Les indicateurs ne viennent que des événements d'usage de BOX.
- **G2 — Sans compte élève.** La progression individuelle reste **locale** (navigateur). Aucune auth élève.
- **G3 — Aucune donnée nominative de mineur envoyée au modèle.** Les données d'élèves sont des données nominatives de mineurs : elles ne doivent **jamais** transiter vers une IA qui n'est pas un sous-traitant validé par l'EN. Génération de fiches **à partir du cours + référentiel uniquement**. Toutes les analyses sont **agrégées et anonymes**.
- **G4 — Humain dans la boucle.** Le moteur de génération (B) **propose**, il ne publie **jamais**. Relecture **carte par carte**, **routée par matière** (voir Conventions).
- **G5 — Séparation des modèles.** **Haiku** = BOX ordinaire (PDF → fiches). **Modèle plus puissant (Sonnet)** = génération fondamentaux (clarté des énoncés critique). **Ne pas intervertir.**
- **G6 — Protection légère assumée.** Tableau de bord = mot de passe (filtre le tout-venant, pas un curieux déterminé). L'archive réelle = **copie Drive**. Ne jamais présenter le dashboard comme « sécurisé ».
- **G7 — Hébergement statique.** Pas de backend applicatif ; seul le webhook de collecte est dynamique.
- **n8n — production.** L'instance Hostinger fait tourner la prod BOX (9 workflows, préfixe webhook `/box-…`). **Interdiction de créer, modifier, activer ou désactiver un workflow de prod sans validation explicite d'Éric dans la conversation.** Tout nouveau workflow a son propre chemin de webhook, ne lit/n'écrit aucun workflow existant, et est testé en exécution manuelle avant activation. Sauvegarde de référence : `/n8n/backup-2026-10-05/`.

---

## Conventions

- **Paliers** : `nI` (Initial) / `nF` (Final) — difficulté *dans* une notion, indépendante du niveau de classe. **Jamais "n0".**
- **Tags d'événement** : `niveau` ∈ {`6e`, `5e`, `4e`, `3e`} (sélecteur du niveau, **jamais** un élève ni une classe ; remplace `grp`, `docs/SPEC-moteur-a.md` §6) ; `ctx` ∈ {`df`, `maison`, `classe`}.
- **Couleurs de notion** : `gris` (non évaluée) · `vert` (≥ 75 %) · `ambre` (50–75 %) · `rouge` (< 50 %) · `trou`/⬛ (notion due sans fiche exploitable).
- **Fichiers de données** : `referentiel.json`, `calendar.json`, `coverage.json`, `dashboard.json` ; événements = lignes du Sheet (schéma PRD §3.2) ; file de relecture (PRD §3.6). Respecter les schémas du PRD.
- **Routage relecture** : relecteur **attribué à la notion** dans `referentiel.json` (dérivé de `notion_id`, jamais du libellé de matière) — français → **Justine** ; mathématiques → **Éric**.
- **Lots FONDA publiés** (contrats `fonda/engine/catalogue.js`, PRD §2 bis) : `set_id` canonique `set_fonda_{slug}_{nI|nF}_{NN}`, unique ; une entrée publiée est **immuable** (toute modification pédagogique = nouveau `set_id` + nouvelle relecture, jamais d'écrasement) ; liste **blanche** de champs (aucun `code_suppression`, `prof_email`, `review_key`, `review_token`, `id` BOX) ; **empreinte** SHA-256 du contenu pédagogique vérifiée par le front ; **attestation** obligatoire (`manuelle-historique` réservée aux 8 lots du 2026-10-11 ; `n8n-relecture` refusée tant que sa source de confiance n'est pas spécifiée).
- **Correction auto** (carte « réponse produite ») : **profil par carte** ∈ {`sens`, `orthographe`, `numerique`, `exact`} + `reponses_acceptees[]` déclarées par le générateur. **Levenshtein off** par défaut. Maths : fraction équivalente **acceptée**, unité **exigée seulement si la carte le précise**, décimaux **exacts** sauf arrondi mentionné. État « presque » et seconde chance : voir PRD §5.1.

---

## Les deux moteurs

- **Moteur A — Roulement** : **déterministe**, planifie le menu, met à jour couleurs/fréquences/couverture. **Ne crée aucun contenu.**
- **Moteur B — Élaboration** : **propose seulement**, se déclenche sur ⬛, dépose des **candidates** en file de relecture. Règle du trou : une fiche **non essayée** par les élèves **n'est pas** « épuisée » (pas de ⬛ « épuisement » sous le seuil de tentatives). Génération initiale : **ratio équilibré facile/difficile** et nI/nF.

---

## Façon de travailler (pour l'agent)

1. **Explorer en lecture seule d'abord.** Puis tenir **`AVANCEMENT.md`** à jour : objectif · fait · en cours · prochaine étape · décisions · pièges. (Sert aussi au relais Codex quand un quota est épuisé.)
2. **Plan avant code.** Produire plan + liste de fichiers + **contrats de données JSON**, les **valider contre le PRD**, *avant* d'implémenter.
3. **Un chantier = une branche = une PR.** *Definition of done* = critères d'acceptation du PRD (§15 + ceux du chantier). Suivre l'ordre des lots — **Lot 1 d'abord**.
4. **Incréments petits et vérifiables.** Committer souvent. Pour les zones à bugs (correction §5.1, mesure de rétention §6), **écrire les tests d'abord**.
5. **n8n** : produire les workflows **en JSON à importer**. **Ne pas modifier le live.** Tester sur une copie.
6. **Données** : développer sur des **fixtures synthétiques anonymes**. **Jamais** de données Pronote / élève réelles dans la boucle.
7. **Critique** (si demandée) : session **fraîche**, **lecture seule**, consigne « trouve tous les angles morts et failles ».

---

## Pièges connus (à ne pas commettre)

- Remettre FONDA sur `/box-select`, `/box-delete`, `/box-set`, `catalogue.json` ou le dossier `BOX-Flashcards` (**interdit**, PRD §2 bis).
- Nœud n8n `Crypto` **v2** : non reconnu par l'éditeur de l'instance (« ? », paramètres et liens effacés à l'enregistrement) — utiliser la **v1**. Ne jamais ouvrir **et enregistrer** `BOX - Selection Prof` depuis l'interface : son nœud « Generer Token » est en v2 (poussé par API).
- Committer une adresse e-mail, un code de suppression ou un jeton (dépôt public) : les coordonnées vivent dans n8n ; le test `fonda/data/catalogue.test.js` le vérifie.
- Transformer Box-FONDA en annexe d'IA-zimut (**interdit**, cf. G1).
- Publier une fiche sans validation humaine (cf. G4).
- Normaliser accents / pluriels en profil `orthographe` — **c'est la cible de la mesure**, pas du bruit.
- Imposer une tolérance de correction **globale** : elle est **par carte**.
- Casser la compat des anciens liens n8n (validation/rejet).
- Tester avec un autre Node que la CI : la CI tourne en **Node 22** (`.node-version`). Sur le Mac, lancer les tests FONDA avec `"$(brew --prefix node@22)/bin/node" --test` (node@24 reste le Node par défaut) ; un vert en Node 24 ne suffit pas (P5-2 : minuterie d'`AbortSignal.timeout` non référencée, annulation en Node 22 seulement).
