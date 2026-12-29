# Cube-mascotte FONDA-FLEX : fiche de référence (figée)

> Ce bloc se colle **tel quel** dans chaque prompt de plan (voir `KIT-plans.md`). Ne pas le reformuler d'un plan à l'autre.
> Dans HyperFrames (vidéo construite en HTML/SVG + GSAP), le plus sûr est d'en faire **un seul composant SVG** (`cube.svg` ou sous-composition `cube.html`) réutilisé partout. Le texte ci-dessous sert alors de spécification à ce composant.

---

```text
[CUBE FONDA — référence figée, ne pas modifier]
Personnage : un petit cube en légère perspective 3/4 (on voit la face avant, le dessus et la face droite), arêtes arrondies (rayon ≈ 12 % du côté), style illustration vectorielle plate, sans texture, sans dégradé réaliste, sans contour noir.
Couleurs (uniquement celles-ci) :
- face avant : blanc cassé #FDFDFD
- dessus : #D9E0EA (gris-bleu clair, ombrage doux)
- face droite : #9BAEC9 (gris-bleu moyen)
- ombre portée au sol : ellipse #17263B à 40 % d'opacité
- fond de scène : navy #1D2F4A (panneaux secondaires #17263B, filets #31496B)
Visage (face avant, toujours face caméra) : il reprend la carte-O du logo BOX.
- œil gauche = une coche ✓ verte #5BAE6C, trait épais aux bouts arrondis
- œil droit = une croix ✗ rouge #C8403A, même épaisseur, un peu plus petite que la coche
- bouche = un petit arc navy #1D2F4A (sourire léger) ; pas de nez, pas de sourcils, pas de cheveux
Proportions : côté du cube = 1 unité ; les deux « yeux » occupent la moitié haute de la face avant, la bouche est centrée dans le quart bas.
Membres : aucun bras ni jambe par défaut. Quand une action l'exige (s'asseoir, taper, sautiller), deux petits bras-tiges navy #1D2F4A aux extrémités rondes, rien de plus.
Expressions autorisées : neutre (arc plat), content (arc souriant), concentré (arc plat + léger plissement de la coche), inquiet (arc inversé). Les yeux ✓/✗ ne changent JAMAIS de forme ni de couleur.
Mouvement : rebond court et doux (squash 5 %), jamais de rotation complète ; le visage reste lisible.
Tous les cubes de la vidéo sont identiques (même taille, mêmes couleurs, même visage) : aucun signe distinctif, aucun prénom, aucun numéro (anonymat).
Interdits : bouche ouverte avec dents, yeux ronds classiques, autres couleurs d'accent, ambre #E0A43B sur le cube, texte sur le cube.
```

---

## Palette du film (rappel, `css/style.css` → `body[data-theme="fonda"]`)

| Rôle | Couleur |
|---|---|
| Fond | `#1D2F4A` (navy) |
| Panneaux | `#17263B` |
| Filets | `#31496B` |
| Texte principal | `#FDFDFD` |
| Texte secondaire | `#9BAEC9` |
| Validation / bonne réponse | `#5BAE6C` |
| Intermédiaire (calendrier uniquement) | `#E0A43B` |
| Erreur | `#C8403A` |
| Accent maths (temple S4 uniquement) | `#7BC4FF` |
| Accent français (temple S4 uniquement) | `#F2A7C3` |

Le cube n'utilise jamais les accents de matière ni l'ambre. Le temple de S4 (surimpression) reprend cette palette : fond navy, emplacements `#31496B`, colonnes `#FDFDFD`, validation verte, erreur rouge, accent selon la matière.

Typo : **Poppins 800** pour titres et incrustations ; **Inter** pour les textes courants (Lora en option pour une citation).
