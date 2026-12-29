# FONDA-FLEX — Vidéo explicative : scénario + brief de production

> Document de travail à transmettre à Claude Code (prep/assets) puis à Hyperframes (génération).
> Voix off neutre : l'angle et le ton restent à ajuster.
> Version mise à jour avec les décisions du 14/12 (corrections S1–S6, temple en surimpression, transition du calendrier à volets).

---

## Scénario

### Séquence 1 — Le constat
**Visuel :** une multitude de petits cubes plus ou moins rangés (panneaux « 6ᵉ », « 5ᵉ ») façon légion romaine, sautillant légèrement ; des nuages noirs surgissent au hasard de certains, portant des symboles (plume d'écrivain, signe π, règle graduée, dictionnaire…) qui figurent les difficultés.

**Voix off :** « Dans notre collège en REP+, les évaluations nationales et nos propres bilans révèlent des fragilités sur les savoirs fondamentaux, aussi bien en littératie qu'en numératie. »

### Séquence 2 — Les priorités
**Visuel :** deux enseignants côte à côte à leur bureau ; sur chaque bureau une pile de dossiers ; ils lisent en grommelant, prennent des notes, et posent certaines feuilles sur une pile marquée « Priorités ».

**Voix off :** « À partir de ces données, deux enseignants — un en français, un en mathématiques — ciblent ce qui compte le plus, en croisant les évaluations nationales et ce que nous observons sur nos élèves. »

### Séquence 3 — La création des fiches
**Visuel :** zoom sur un bureau ; un écran apparaît façon affichage tête haute : des propositions défilent, l'enseignant lit, tape au clavier, puis « slide » d'un côté ou de l'autre pour trancher ; par transparence l'écran vire au vert ou au rouge, avec une « coche verte » ou une « poubelle » qui apparaît.

**Voix off :** « Pour chaque notion prioritaire, l'IA nous aide à en écrire une première version. Mais rien n'est automatique : chaque fiche est relue, écartée, modifiée ou validée par un enseignant du domaine avant d'être conservée. L'IA assiste ; l'enseignant décide. »

### Séquence 4 — Côté élève
**Visuel :** sur une bonne partie de l'écran, capture de la VRAIE interface élève — choix du niveau, « Notions de la semaine », test d'une carte, correction ✓/✗. Sur le reste, un petit cube (identique à la séquence 1) assis sur une chaise, qui interagit avec l'écran comme un élève. Incrustations successives : « Sans compte », puis « Sans identifiant ». En **surimpression** (couche illustrative, au même titre que le cube — PAS un élément de l'écran de l'app) : la **scène du temple** — chaque bonne réponse pose une colonne, et en fin de défi le fronton se pose. Le nom du relecteur affiché dans la carte est conservé (Éric et Justine OK).

**Voix off :** « En classe, en Devoirs faits, l'élève ouvre la page, choisit son niveau et découvre les deux notions de la semaine. Il se teste. Chaque réponse est corrigée immédiatement : sa saisie est comparée à celles validées par les professeurs. »

### Séquence 5 — Derrière : la collecte et la flexibilité
**Visuel :** une multitude de petits cubes devant des écrans ; de chacun part un fil ; les fils se rassemblent et convergent vers un bloc d'**engrenages stylisés** étiquetés **« Algorithme transparent »** (pas une IA). On suit les impulsions le long des fils ; à un « top week-end », une impulsion atteint un grand **tableau à volets façon « Départ en gare »** — le calendrier tournant — dont les volets **tournent pour passer d'un état à l'autre** (révision). La caméra recule : les deux enseignants et d'autres observent le tableau.

**Voix off :** « Derrière, les résultats sont collectés — de façon anonyme, jamais nominative. Chaque semaine, un algorithme transparent révise le tableau : selon ce que les élèves réussissent ou non, les priorités évoluent et le niveau des fiches s'ajuste. Et à chaque période, de nouvelles fiches sont éditées. C'est tout le sens du « flex » de FONDA-FLEX : un calendrier qui s'adapte en continu, piloté par la réalité du terrain. »

### Séquence 6 — Clôture + fiche récapitulative
**Visuel :** le logo FONDA-FLEX, puis une fiche très synthétique dont les lignes se cochent une à une (✓) :
- ✓ Anonyme — sans compte, sans identifiant
- ✓ Aucune donnée nominative
- ✓ Aucune donnée d'élève envoyée à une IA
- ✓ Chaque fiche validée par un enseignant
- ✓ Correction transparente, sans IA
- ✓ Usage sobre : fiches réutilisées

**Voix off :** « Un outil pensé par des enseignants, pour leurs élèves. Ciblé, transparent, et respectueux de chacun. L'intelligence artificielle au service des apprentissages — jamais à la place de l'humain. »

---

## Brief de production (CC / Hyperframes)

### Éléments FONDA-FLEX à réutiliser (déjà dans le dépôt)
- **Logo** : `docs/box-fonda-design/box-fonda-logo.png`.
- **Charte / identité** : `docs/box-fonda-design/BRIEF.md`.
- **Calendrier roulant de référence** : `docs/box-fonda-design/calendrier.png`.
- **Écrans de référence** : `docs/box-fonda-design/demo_fr.png`, `docs/box-fonda-design/demo_ma.png`.
- **Maquette temple + calendrier à volets** : `docs/box-fonda-design/prototype-temple/` (`socle.html`, `calendrier.html`, `matter.min.js`, `captures/`).
- **Couleurs du thème FONDA** : `css/style.css` (`body[data-theme="fonda"]`).
- **Palette** : navy `#1D2F4A`, vert `#5BAE6C` (bonne réponse/validation), rouge `#C8403A` (erreur).
- **Typo** : Poppins (signature/titres), Lora + Inter (textes).
- **Cube-mascotte** : description figée (`docs/box-fonda-design/video/MASCOTTE-cube.md`), réutilisée dans chaque plan.

### Temple en surimpression (séquence 4)
- **Ne pas modifier la carte de production** (`carte-reponse-produite.js`) : le temple reste **vidéo seulement** (surimpression), pas d'intégration produit.
- Produire une **capture isolée** de la scène temple (depuis `prototype-temple/socle.html`) sur **fond transparent** (ou fond uni à incruster) pour la compositer dans S4.
- **Piloter de façon déterministe** : séquence scriptée (ex. 4 bonnes / 1 ratée) **synchronisée** avec les réponses de la capture réelle → colonnes puis fronton.
- Traiter le temple comme une **couche illustrative de récompense** (même registre que le cube), **jamais** présenté comme un élément d'écran de l'app ; la voix off ne doit pas le laisser croire.
- **Esthétique (décidé) : reskin « à l'identique du site » (thème FONDA)** — conserver la structure et l'animation de la maquette, ne changer que la palette (abandon de l'ocre/azur). Fond `--fonda-navy #1D2F4A` ; traits/emplacements `--fonda-line #31496B` ; colonnes en pierre claire sobre (`#FDFDFD` / calcaire discret) ; validation `--fonda-green #5BAE6C` ; erreur `--fonda-red #C8403A` ; texte `--fonda-ink #FDFDFD`, secondaire `--fonda-mut #9BAEC9` ; accent **par matière** : maths `#7BC4FF`, français `#F2A7C3`.

### Transition du calendrier (séquence 5)
- Dans `prototype-temple/calendrier.html` (tableau à volets, animation de rotation déjà intégrée) : préparer **deux états de données** d'une même période — « avant » et « après révision » — où un thème passe de `PROGRÈS` à `URGENT` (et/ou un palier de ★ à ★★), puis déclencher le **roll des volets** de l'état 1 vers l'état 2.
- Ajouter un **déclencheur simple** (bouton ou paramètre) et une **prise de l'animation** dans le script de capture.
- Le changement montré doit être **représentatif** d'une vraie révision (pas arbitraire).

### Captures réelles (ne PAS faire générer l'UI)
- Garder la route **« entraînement libre »** qui n'envoie aucune donnée et bloque n8n.
- S4 : parcours élève **4ᵉ/5ᵉ** via `https://ericduchateau.github.io/box/?fonda=1` → « Notions de la semaine » → lancer un défi → répondre (une ✓ et une ✗).
- S5 : tableau à volets animé (transition), + éventuellement la vraie page « Calendrier des fondamentaux ».

### Contraintes impératives (cohérence du discours)
- L'IA n'apparaît **que** dans la séquence 3 (écriture des fiches).
- La **correction** (S4) et la **révision du calendrier** (S5) sont **déterministes** — jamais représentées comme « une IA ».
- L'UI vient de **vraies captures**, jamais générée.
- Cube-mascotte : **description figée** réutilisée dans chaque plan.

### Rangement
- Maquette fusionnée dans `docs/box-fonda-design/prototype-temple/`.
- Décider si le **kit vidéo** (`docs/box-fonda-design/video/`) est commité (branche + PR — c'est Éric qui pousse).
