# Handoff — Cheminée Tetris (Collège Albert Roussel, Tourcoing)

Composant d'animation de progression pour une app web de flashcards.
La **cheminée du logo réel du collège** se reconstruit brique par brique façon
Tetris au fil de la progression de l'élève (0% → 100%). À 100%, feu d'artifice
canvas spectaculaire, ciel nuit étoilée et fumée au sommet de la cheminée.

## Approche technique

Le composant utilise le **PNG réel du logo du collège** comme arrière-plan
(fichier `assets/logo-no-chimney.png`, où la cheminée d'origine a été effacée
en transparence). La zone cheminée est ensuite remplie en SVG par-dessus avec
les briques Tetris animées, parfaitement alignées sur le contour trapézoïdal
d'origine. Cette approche garantit une fidélité 100 % au logo officiel — pas
de recréation approximative en SVG.

## À propos des fichiers

Les fichiers livrés sont des **références de design** (HTML/CSS/JS autonome
fonctionnel). À recréer dans l'environnement réel de l'app (React, Vue, …) en
réutilisant les patterns du codebase, ou intégrer `chimney.js` tel quel — il
est volontairement framework-agnostic et fonctionne sans dépendance.

## Fidélité

**Haute fidélité.** Couleurs, formes, timings finaux. La géométrie de la
cheminée a été extraite par échantillonnage des pixels du logo source.

---

## Fichiers livrés

| Fichier | Rôle |
|---|---|
| `chimney.js` | Composant autonome, vanilla JS, **0 dépendance**. Injecte son propre CSS. |
| `demo.html` | Page de démo : slider 0–100%, presets, bouton feu d'artifice. |
| `assets/logo-no-chimney.png` | Logo officiel avec la cheminée d'origine effacée en transparence. **Indispensable** au composant. |
| `assets/logo-college-roussel.png` | Logo officiel original, fourni pour référence. |

---

## API publique

```js
<script src="chimney.js"></script>

const chimney = new ChimneyTetris(document.getElementById('host'), {
  logoSrc: 'assets/logo-no-chimney.png',  // chemin du logo sans cheminée
});

// API principale : nb de cartes réussies / nb total de cartes du jeu
// totalCards peut varier (6..20) selon le jeu choisi par l'élève.
// Si totalCards change, la cheminée se reconfigure automatiquement
// (nb de pièces Tetris ajusté).
chimney.updateChimney(5, 12);    // 5 cartes réussies sur 12

chimney.launchFireworks(5200);   // durée en ms (défaut 5200)
chimney.destroy();
```

`updateChimney(p)` est idempotent et bidirectionnel : passer une valeur plus
basse fait partir les pièces du dessus avec une animation de sortie.

---

## Comportement

### Progression 0 → 1
- 12 polyominos Tetris tombent un par un, du **bas vers le haut** de la cheminée.
- Chaque pièce : chute en **0,55 s** (cubic-bezier `.34,1.56,.64,1`), bounce léger, poussière au contact.
- Délai entre pièces : **200 ms**.
- Le contour rouge de la cheminée se matérialise progressivement (opacité = `progress * 0.95`).
- Le ciel passe du jour à la nuit : couche jour fixe + couche nuit superposée dont l'alpha = `progress`.
- À partir de 55 % de progression, des **étoiles** apparaissent.

### Progression = 1 (100%)
- La fumée se révèle au sommet de la cheminée (5 puffs en boucle).
- L'app appelante doit ensuite invoquer `launchFireworks()` (la démo le fait
  automatiquement quand le slider atteint 100, après le délai de pose des 12 briques).

### Feu d'artifice
- Canvas 2D, ~120 particules par explosion.
- Fusées qui montent depuis le bas avec traînée → explosion radiale.
- Palette : `#f3902d`, `#b71e1d`, `#ffd166`, `#ffffff`, `#ff5a3d`.
- Particules : gravité 0.05, friction 0.99, decay 0.012–0.024 par frame.
- Halo additif autour de chaque particule.
- Petite secousse de l'écran pendant 600 ms à l'allumage.
- Durée par défaut **5,2 s**.

---

## Géométrie de la cheminée (extraite du logo source 1668×1375)

```
Trapèze (en % de l'image du logo) :
  haut       (y =  0.36 %) : x ∈ [4.97 %, 12.65 %]
  base       (y = 50.91 %) : x ∈ [3.06 %, 14.03 %]

Bandes blanches décoratives (rendues couleur ciel par-dessus les briques) :
  y ∈ [1.53 %,  2.40 %]
  y ∈ [12.65 %, 13.31 %]
  y ∈ [28.36 %, 29.09 %]
  y ∈ [50.47 %, 51.71 %]
```

### Grille Tetris
- **4 colonnes × 12 rangées** dans le trapèze.
- Les pièces sont **clippées par le polygone du trapèze** (`clipPath` SVG).
- Briques rouges : 18 % de chance de bandeau d'accent orange.

### 12 pièces (du bas au sommet)
Voir `PIECES` dans `chimney.js`. Chaque pièce a un `shape` (liste de
`[col, row]`), une `color` (rouge ou orange) et un `rot` (angle de rotation
pendant la chute).

---

## Design tokens

| Token | Valeur | Usage |
|---|---|---|
| `--red` | `#b71e1d` | Briques principales, contour cheminée |
| `--orange` | `#f3902d` | Accents briques |
| Ciel jour | `#cfe6f5 → #f7d9b6 → #f3c79a` | gradient vertical |
| Ciel nuit | `#060a1c → #14082a → #1a0a2e` | overlay alpha = `progress` |
| Police | `Inter` (400 / 500 / 600 / 700 / 800) | UI |
| Aspect ratio container | `4 / 5` recommandé, min-height 460px | |

---

## Intégration React

```jsx
import { useEffect, useRef } from 'react';

export function ProgressChimney({ progress }) {
  const hostRef = useRef(null);
  const chimneyRef = useRef(null);

  useEffect(() => {
    chimneyRef.current = new window.ChimneyTetris(hostRef.current, {
      logoSrc: '/assets/logo-no-chimney.png',
    });
    return () => chimneyRef.current?.destroy();
  }, []);

  useEffect(() => {
    chimneyRef.current?.updateChimney(progress);
    if (progress >= 1) {
      const t = setTimeout(() => chimneyRef.current?.launchFireworks(),
                          12 * 200 + 600);
      return () => clearTimeout(t);
    }
  }, [progress]);

  return <div ref={hostRef} className="chimney-host" />;
}
```

Le wrapper React doit :
1. Instancier le composant **une seule fois** (`useEffect` deps vides).
2. Appeler `updateChimney` à chaque changement de `progress`.
3. Nettoyer avec `destroy()` au démontage.
4. Déclencher `launchFireworks()` automatiquement à `progress >= 1` (avec délai
   pour laisser les briques se poser).

Le container doit avoir une **taille définie** (le composant fait `width: 100%; height: 100%`). Aspect ratio recommandé **4 / 5**, min-height 460 px.

---

## Points d'attention

1. **Path du logo** : `logoSrc` doit pointer vers `logo-no-chimney.png`
   (la version transparente). Vérifier le serving statique de l'asset.
2. **Z-index isolé** : `isolation: isolate` sur la racine. Ne pas surcharger
   `position` / `z-index` sur les enfants.
3. **Performance** : ~60 FPS sur les feux d'artifice. Sur mobile bas de gamme,
   réduire `N` dans `explode()` ou la `duration` de `launchFireworks`.
4. **Accessibilité** : à ajouter côté app
   - `role="progressbar"` + `aria-valuenow={progress * 100}` sur le host
   - `aria-live="polite"` pour annoncer "100% atteint"
   - **Respecter `prefers-reduced-motion`** : désactiver chute des briques
     (poser instantanément) et feu d'artifice.
5. **Resize** : géré automatiquement par un listener `window.resize`.
6. **Hydratation** : si on veut restaurer un état déjà acquis sans cascade
   d'animation au mount, ajouter une option `animate: false` à `updateChimney`
   (TODO côté codebase).

---

## Ce qui n'est PAS dans le composant

- Pas de logique métier (calcul progression depuis cartes révisées) → side state.
- Pas de son → ajouter un `<audio>` côté app, déclenché avec `launchFireworks()`.
- Pas de SSR. DOM client uniquement.
- Pas de tests automatisés.

---

## Démo

Ouvrir `demo.html` dans un navigateur (ou via un serveur local pour que les
images `assets/` soient servies). Le slider scrubber la progression de 0 à
100 % avec déclenchement auto du feu d'artifice.
