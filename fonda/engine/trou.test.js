// Suite de tests — Moteur A, module 6 : détection des trous ⬛ par (notion, palier).
// Référence : docs/SPEC-moteur-a.md §5 et §5 ter ; PRD §9 (règle du trou). Écrite AVANT
// l'implémentation (fonda/engine/trou.js), conformément à la méthode imposée (AGENTS.md,
// « tests d'abord »). Zéro dépendance : test runner natif Node. Fixtures synthétiques et anonymes.
//
// Contrat testé :
//   detecterTrous({ candidats_trou, agregation, referentiel, etat_precedent }) -> {
//     periode_id,
//     trous: [ { notion_id, palier, type: "structurel" | "epuisement" } ],
//     hors_format: [ { notion_id, palier, type } ],
//     historique: [ { notion_id, palier, periodes: [ { periode_id, n_reponses, n_reussites } ] } ],
//     ignores: { hors_referentiel, etat_hors_referentiel },
//   }
//   exports : detecterTrous, PERIODES_PERSISTANCE (3).
//
// Règles (décisions de l'architecte, contrat figé le 2026-12-05) — patron des modules 3 et 4 :
//   - candidats_trou = le TABLEAU candidats_trou du module 5 ({ notion_id, matiere, palier } ;
//     matiere non lue). On lui fait confiance : aucun recalcul du dû-sans-fiche.
//   - STRUCTUREL : chaque (notion, palier) de candidats_trou.
//   - ÉPUISEMENT (rouge persistante) : la (notion, palier) a PERIODES_PERSISTANCE périodes SERVIES
//     dans l'historique mis à jour ET la moyenne (simple, non pondérée) de leurs taux est < 0,5.
//     « Servie » = seuil_atteint de l'agrégation (25 réponses), ce qui garantit « non essayée ≠
//     épuisée ». Moins de 3 périodes servies -> pas d'épuisement. Comparaison EXACTE en entiers
//     (taux = n_reussites / n_reponses), sans arrondi flottant : 0,5 pile n'est pas rouge.
//   - EXCLUSIFS : une (notion, palier) a au plus un trou ; structurel l'emporte (sans fiche, il
//     faut générer de toute façon).
//   - HORS FORMAT : notion exploitable_fonda false (referentiel.json) -> son trou, quel qu'en soit
//     le type, va dans hors_format, jamais dans trous. exploitable_fonda absent = true.
//   - HISTORIQUE (point a) : brique d'historique, etat_precedent = SORTIE COMPLÈTE précédente
//     réinjectée ({ periode_id, trous, hors_format, historique, ignores } ; null / absent au premier
//     passage ; seul historique est lu). Par (notion, palier), au plus PERIODES_PERSISTANCE relevés
//     { periode_id, n_reponses, n_reussites }, du plus ancien au plus récent, clés par periode_id :
//       * période courante (agregation.periode_id) déjà présente -> son relevé est REMPLACÉ en place
//         (rejeu et cumul en cours de période : jamais comptée deux fois) ; retiré si elle n'est
//         plus servie ;
//       * période courante absente et servie -> ajoutée en fin ; la fenêtre glisse (les 3 plus
//         récentes sont gardées) ;
//       * agregation.periode_id null (avant la première période) -> historique reporté tel quel.
//     Une (notion, palier) sans aucun relevé n'apparaît pas dans historique.
//   - PALIER (point b) : chaque (notion, palier) est jugée pour elle-même, d'après ses propres
//     entrées d'agrégation servies ; nI et nF peuvent être épuisés indépendamment.
//   - Tri : notion_id par unités de code, puis nI avant nF (trous, hors_format, historique).
//   - PURE : aucune I/O, aucune horloge, entrées non modifiées ; DÉTERMINISTE quel que soit
//     l'ordre des candidats, des entrées, de l'état et des notions.
//   - Entrées de CONFIANCE, fail-fast -> TypeError (point c ; seuls les champs lus sont contrôlés) :
//       référentiel : notions non tableau, notion sans id, id en double, paliers invalides,
//         exploitable_fonda présent et non booléen ;
//       candidats_trou : non tableau, élément non objet, notion_id / palier invalides, doublon,
//         (notion, palier) hors référentiel (même référentiel qu'au module 5 : impossible) ;
//       agrégation : non objet, entrees non tableau, periode_id ni null ni chaîne non vide, entrée
//         non objet, notion_id / palier invalides, seuil_atteint non booléen, n_reponses /
//         n_reussites non entiers SÛRS >= 0 (Number.isSafeInteger) ou n_reussites > n_reponses, seuil atteint à 0 réponse,
//         entrée servie avec periode_id null, doublon ;
//       état : non objet, historique non tableau, élément non objet, notion_id / palier invalides,
//         periodes non tableau, vide, creux (cases vides comprises, même hors référentiel) ou de plus de 3 relevés, relevé non objet, periode_id
//         vide ou en double, n_reponses non entier > 0, n_reussites non entier >= 0 ou >
//         n_reponses, doublon.
//     Comptés (et non levés) : entrée d'agrégation BIEN FORMÉE hors référentiel
//     (ignores.hors_referentiel) ; élément d'historique BIEN FORMÉ hors référentiel
//     (ignores.etat_hors_referentiel ; son relevé est abandonné).
//
// Usage : node --test fonda/engine/trou.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { detecterTrous, PERIODES_PERSISTANCE } = require('./trou.js');
const { agreger } = require('./agregation.js');
const { colorer } = require('./couleur.js');
const { frequencer } = require('./frequence.js');
const { promouvoir } = require('./promotion.js');
const { composer } = require('./menu.js');
const { NOTIONS_EXCLUES_FIGURES } = require('../scripts/generer-lot-fonda.js');

// --- Fixtures ---------------------------------------------------------------

const G = 'maths.grandeurs-mesures';
const C = 'fr.comprendre-consigne';
const X = 'maths.geometrie';

function notion(id, { paliers = ['nI', 'nF'], exploitable } = {}) {
  const n = { id, paliers, frequence_base_semaines: 4 };
  if (exploitable !== undefined) n.exploitable_fonda = exploitable;
  if (exploitable === false) n.raison_non_exploitable = 'figure indispensable';
  return n;
}

const REF = { notions: [notion(G), notion(C), notion(X, { exploitable: false })] };

const candidats = (...cles) => cles.map((k) => {
  const [notion_id, palier] = k.split('|');
  return { notion_id, matiere: notion_id.startsWith('fr.') ? 'français' : 'maths', palier };
});

// Agrégation (forme réelle du module 1) : { "id|palier": [n_reponses, n_reussites] }.
function agregation(periode_id, compteurs = {}) {
  return {
    aujourdhui: '2026-12-04',
    periode_id,
    entrees: Object.entries(compteurs).map(([k, [n, r]]) => {
      const [notion_id, palier] = k.split('|');
      return {
        notion_id, palier, n_reponses: n, n_reussites: r, taux_periode: n === 0 ? null : r / n, seuil_atteint: n >= 25,
        delta: { valeur: null, items_communs: 0, courante: { occurrence: '2026-w48', n_reponses: n, taux: n === 0 ? null : r / n }, precedente: null },
        cartes_rouges: [], cartes_insuffisantes: [], adoption: { df: n, maison: 0, classe: 0 },
      };
    }),
    ignores: { futur: 0, invalide: 0, vacances: 0 },
  };
}

// État : { "id|palier": [[periode_id, n_reponses, n_reussites], ...] } (du plus ancien au plus récent).
function etat(historique, periode_id = 'P2') {
  return {
    periode_id,
    trous: [],
    hors_format: [],
    historique: Object.entries(historique).map(([k, liste]) => {
      const [notion_id, palier] = k.split('|');
      return { notion_id, palier, periodes: liste.map(([p, n, r]) => ({ periode_id: p, n_reponses: n, n_reussites: r })) };
    }),
    ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 },
  };
}

const releves = (liste) => liste.map(([periode_id, n_reponses, n_reussites]) => ({ periode_id, n_reponses, n_reussites }));

const run = ({ c = [], a = agregation('P2'), ref = REF, e } = {}) =>
  detecterTrous({ candidats_trou: c, agregation: a, referentiel: ref, etat_precedent: e });

const hist = (r, notion_id = G, palier = 'nI') => {
  const x = r.historique.find((y) => y.notion_id === notion_id && y.palier === palier);
  return x ? x.periodes.map((p) => [p.periode_id, p.n_reponses, p.n_reussites]) : null;
};
const trou = (notion_id, palier, type) => ({ notion_id, palier, type });

function geler(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) geler(v); }
  return o;
}

// --- Cadre ------------------------------------------------------------------

describe('trou — cadre', () => {
  test('export : PERIODES_PERSISTANCE = 3', () => {
    assert.equal(PERIODES_PERSISTANCE, 3);
  });

  test('forme de la sortie ; periode_id = celui de l\'agrégation (passe-plat)', () => {
    const r = run({ c: candidats(`${G}|nI`), a: agregation('P3', { [`${C}|nI`]: [30, 20] }) });
    assert.deepEqual(Object.keys(r), ['periode_id', 'trous', 'hors_format', 'historique', 'ignores']);
    assert.equal(r.periode_id, 'P3');
    assert.deepEqual(Object.keys(r.trous[0]), ['notion_id', 'palier', 'type']);
    assert.deepEqual(Object.keys(r.historique[0]), ['notion_id', 'palier', 'periodes']);
    assert.deepEqual(Object.keys(r.historique[0].periodes[0]), ['periode_id', 'n_reponses', 'n_reussites']);
    assert.deepEqual(r.ignores, { hors_referentiel: 0, etat_hors_referentiel: 0 });
  });

  test('pureté : entrées gelées acceptées et inchangées ; aucune horloge (Date piégée)', () => {
    const args = { c: candidats(`${G}|nF`, `${X}|nI`), a: agregation('P4', { [`${C}|nI`]: [30, 10] }), e: etat({ [`${C}|nI`]: [['P2', 30, 10], ['P3', 40, 12]] }) };
    const attendu = run(JSON.parse(JSON.stringify(args)));
    geler(args);
    const DateReelle = globalThis.Date;
    globalThis.Date = function DatePiegee() { throw new Error('horloge lue (new Date)'); };
    globalThis.Date.now = () => { throw new Error('horloge lue (Date.now)'); };
    try { assert.deepEqual(run(args), attendu); } finally { globalThis.Date = DateReelle; }
  });

  test('déterminisme : ordre des candidats, des entrées, de l\'historique et des notions sans effet', () => {
    const c = candidats(`${X}|nI`, `${G}|nF`, `${C}|nF`);
    const a = agregation('P4', { [`${G}|nI`]: [30, 10], [`${C}|nI`]: [30, 10], [`${C}|nF`]: [30, 29] });
    const e = etat({ [`${G}|nI`]: [['P2', 30, 10], ['P3', 30, 10]], [`${C}|nI`]: [['P2', 30, 10], ['P3', 30, 10]] });
    const base = run({ c, a, e });
    const inv = (o, champ) => ({ ...o, [champ]: [...o[champ]].reverse() });
    assert.deepEqual(run({ c: [...c].reverse(), a: inv(a, 'entrees'), e: inv(e, 'historique'), ref: inv(REF, 'notions') }), base);
  });

  test('tri : notion_id par unités de code (\'maths.Z\' avant \'maths.a\'), puis nI avant nF', () => {
    const ref = { notions: [notion('maths.a'), notion('maths.Z')] };
    const r = run({ ref, c: candidats('maths.a|nF', 'maths.a|nI', 'maths.Z|nF') });
    assert.deepEqual(r.trous, [trou('maths.Z', 'nF', 'structurel'), trou('maths.a', 'nI', 'structurel'), trou('maths.a', 'nF', 'structurel')]);
  });
});

// --- Structurel ---------------------------------------------------------------------

describe('trou — structurel (candidats_trou du module 5)', () => {
  test('chaque candidat donne un trou structurel, au palier du candidat', () => {
    assert.deepEqual(run({ c: candidats(`${G}|nF`, `${C}|nI`) }).trous, [trou(C, 'nI', 'structurel'), trou(G, 'nF', 'structurel')]);
  });

  test('aucun candidat, aucun historique : aucun trou', () => {
    const r = run();
    assert.deepEqual([r.trous, r.hors_format, r.historique], [[], [], []]);
  });

  test('confiance au module 5 : un candidat est un trou même si l\'agrégation le montre servi', () => {
    assert.deepEqual(run({ c: candidats(`${G}|nI`), a: agregation('P2', { [`${G}|nI`]: [30, 30] }) }).trous, [trou(G, 'nI', 'structurel')]);
  });
});

// --- Hors format (exploitable_fonda) ---------------------------------------------------------

describe('trou — hors format (exploitable_fonda false)', () => {
  test('candidat d\'une notion non exploitable : hors_format, jamais trou', () => {
    const r = run({ c: candidats(`${X}|nI`, `${G}|nI`) });
    assert.deepEqual(r.trous, [trou(G, 'nI', 'structurel')]);
    assert.deepEqual(r.hors_format, [trou(X, 'nI', 'structurel')]);
  });

  test('épuisement d\'une notion non exploitable : hors_format aussi', () => {
    const e = etat({ [`${X}|nF`]: [['P2', 30, 10], ['P3', 30, 10]] });
    const r = run({ a: agregation('P4', { [`${X}|nF`]: [30, 10] }), e });
    assert.deepEqual([r.trous, r.hors_format], [[], [trou(X, 'nF', 'epuisement')]]);
  });

  test('hors_format trié : notion_id par unités de code, puis nI avant nF', () => {
    const F = 'fr.changer-representation';
    const ref = { notions: [notion(X, { exploitable: false }), notion(F, { exploitable: false }), notion(G)] };
    const r = run({ ref, c: candidats(`${X}|nF`, `${X}|nI`, `${F}|nI`, `${G}|nI`) });
    assert.deepEqual(r.hors_format, [trou(F, 'nI', 'structurel'), trou(X, 'nI', 'structurel'), trou(X, 'nF', 'structurel')]);
    assert.deepEqual(r.trous, [trou(G, 'nI', 'structurel')]);
    // Unités de code, pas localeCompare : 'maths.Z' avant 'maths.a'.
    const refZ = { notions: [notion('maths.a', { exploitable: false }), notion('maths.Z', { exploitable: false })] };
    assert.deepEqual(run({ ref: refZ, c: candidats('maths.a|nI', 'maths.Z|nI') }).hors_format.map((x) => x.notion_id), ['maths.Z', 'maths.a']);
  });

  test('exploitable_fonda true explicite = absent', () => {
    const ref = { notions: [notion(G, { exploitable: true })] };
    assert.deepEqual(run({ ref, c: candidats(`${G}|nI`) }).trous, [trou(G, 'nI', 'structurel')]);
  });

  test('l\'historique d\'une notion non exploitable est tenu comme les autres', () => {
    assert.deepEqual(hist(run({ a: agregation('P2', { [`${X}|nI`]: [30, 5] }) }), X), [['P2', 30, 5]]);
  });
});

// --- Épuisement ----------------------------------------------------------------------------

describe('trou — épuisement (rouge persistante sur 3 périodes servies)', () => {
  const avec = (p2, p3, p4) => run({ a: agregation('P4', { [`${G}|nI`]: p4 }), e: etat({ [`${G}|nI`]: [['P2', ...p2], ['P3', ...p3]] }) });

  test('3 périodes servies, moyenne < 0,5 : épuisement', () => {
    assert.deepEqual(avec([30, 12], [30, 12], [30, 12]).trous, [trou(G, 'nI', 'epuisement')]);
  });

  test('moyenne SIMPLE des taux, pas des réponses cumulées : 0,2 + 0,2 + 0,9 -> 0,433 < 0,5', () => {
    // Cumulé pondéré : (20 + 20 + 900) / (100 + 100 + 1000) = 0,78 -> pas rouge ; moyenne simple -> rouge.
    assert.deepEqual(avec([100, 20], [100, 20], [1000, 900]).trous, [trou(G, 'nI', 'epuisement')]);
    // Et l'inverse : 0,9 + 0,9 + 0,1 -> 0,633 ; cumulé (90 + 90 + 100) / 1200 = 0,233.
    assert.deepEqual(avec([100, 90], [100, 90], [1000, 100]).trous, []);
  });

  test('frontière : moyenne 0,5 pile -> pas d\'épuisement ; juste en dessous -> épuisement (calcul exact)', () => {
    assert.deepEqual(avec([30, 15], [30, 15], [30, 15]).trous, []);
    assert.deepEqual(avec([30, 10], [30, 20], [30, 15]).trous, []);
    // (1/3 + 2/3 + 14/29) / 3 < 0,5 : 14/29 ≈ 0,4828.
    assert.deepEqual(avec([30, 10], [30, 20], [29, 14]).trous, [trou(G, 'nI', 'epuisement')]);
    // Taux non décimaux : 1/3 + 1/3 + 5/6 = 1,5 pile -> pas rouge.
    assert.deepEqual(avec([30, 10], [30, 10], [36, 30]).trous, []);
    // 13/30 + 22/30 + 10/30 = 1,5 pile : une moyenne flottante naïve donne 0,4999… et conclurait à tort au rouge.
    assert.ok((13 / 30 + 22 / 30 + 10 / 30) / 3 < 0.5, 'le piège flottant existe bien');
    assert.deepEqual(avec([30, 13], [30, 22], [30, 10]).trous, []);
  });

  test('calcul exact à toute échelle (BigInt) : grands compteurs sûrs, moyenne juste sous 0,5', () => {
    // 4503599627370492 / 9007199254740985 = 0,4999999999999999… : des produits flottants arrondis concluraient l'inverse.
    const n = 9007199254740985;
    const r = 4503599627370492;
    assert.ok(Number.isSafeInteger(n) && Number.isSafeInteger(r));
    assert.deepEqual(avec([n, r], [n, r], [n, r]).trous, [trou(G, 'nI', 'epuisement')]);
  });

  test('servie à EXACTEMENT 25 réponses (seuil_atteint) : la 3e période compte', () => {
    assert.deepEqual(avec([30, 0], [30, 0], [25, 0]).trous, [trou(G, 'nI', 'epuisement')]);
  });

  test('l\'épuisement PERSISTE quand la période courante n\'est pas servie, ou quand periode_id est null', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 0], ['P3', 30, 0], ['P4', 30, 0]] });
    assert.deepEqual(run({ a: agregation('P5', {}), e }).trous, [trou(G, 'nI', 'epuisement')]);
    assert.deepEqual(run({ a: agregation('P5', { [`${G}|nI`]: [24, 0] }), e }).trous, [trou(G, 'nI', 'epuisement')]);
    assert.deepEqual(run({ a: agregation(null, { [`${G}|nI`]: [0, 0] }), e }).trous, [trou(G, 'nI', 'epuisement')]);
  });

  test('moyenne, pas série : une période verte au milieu n\'empêche pas l\'épuisement', () => {
    assert.deepEqual(avec([30, 3], [30, 27], [30, 6]).trous, [trou(G, 'nI', 'epuisement')]);
  });

  test('moins de 3 périodes servies : pas d\'épuisement, même à 0 %', () => {
    const r = run({ a: agregation('P3', { [`${G}|nI`]: [30, 0] }), e: etat({ [`${G}|nI`]: [['P2', 30, 0]] }) });
    assert.deepEqual(r.trous, []);
  });

  test('période non servie (sous le seuil de 25) : ne compte pas, n\'est pas relevée', () => {
    const r = run({ a: agregation('P4', { [`${G}|nI`]: [24, 0] }), e: etat({ [`${G}|nI`]: [['P2', 30, 0], ['P3', 30, 0]] }) });
    assert.deepEqual(r.trous, []);
    assert.deepEqual(hist(r), [['P2', 30, 0], ['P3', 30, 0]]);
  });

  test('palier par palier : nI et nF jugés séparément', () => {
    // nI : 1/6 sur 3 périodes -> rouge ; nF : 5/6, 5/6, 1/6 -> 0,61 -> pas rouge. Puis l'inverse.
    const e = etat({ [`${G}|nI`]: [['P2', 30, 5], ['P3', 30, 5]], [`${G}|nF`]: [['P2', 30, 25], ['P3', 30, 25]] });
    assert.deepEqual(run({ a: agregation('P4', { [`${G}|nI`]: [30, 5], [`${G}|nF`]: [30, 5] }), e }).trous, [trou(G, 'nI', 'epuisement')]);
    const e2 = etat({ [`${G}|nI`]: [['P2', 30, 25], ['P3', 30, 25]], [`${G}|nF`]: [['P2', 30, 5], ['P3', 30, 5]] });
    assert.deepEqual(run({ a: agregation('P4', { [`${G}|nI`]: [30, 5], [`${G}|nF`]: [30, 5] }), e: e2 }).trous, [trou(G, 'nF', 'epuisement')]);
  });

  test('exclusifs : candidat ET rouge persistante -> un seul trou, structurel', () => {
    const r = run({ c: candidats(`${G}|nI`), a: agregation('P4', { [`${G}|nI`]: [30, 0] }), e: etat({ [`${G}|nI`]: [['P2', 30, 0], ['P3', 30, 0]] }) });
    assert.deepEqual(r.trous, [trou(G, 'nI', 'structurel')]);
  });

  test('l\'épuisement se juge sur l\'historique MIS À JOUR : relevé ancien sorti de la fenêtre oublié', () => {
    // P1 rouge, puis P2..P4 verts : fenêtre [P2, P3, P4] -> pas d'épuisement.
    const e = etat({ [`${G}|nI`]: [['P1', 30, 0], ['P2', 30, 25], ['P3', 30, 25]] });
    assert.deepEqual(run({ a: agregation('P4', { [`${G}|nI`]: [30, 0] }), e }).trous, []);
  });
});

// --- Historique (point a) ------------------------------------------------------------------

describe('trou — historique (brique réinjectée)', () => {
  test('premier passage : relevé de la période courante pour chaque (notion, palier) SERVIE', () => {
    const r = run({ a: agregation('P2', { [`${G}|nI`]: [30, 12], [`${C}|nF`]: [10, 1] }) });
    assert.deepEqual(r.historique, [{ notion_id: G, palier: 'nI', periodes: releves([['P2', 30, 12]]) }]);
  });

  test('rejeu, même periode_id : relevé REMPLACÉ (jamais compté deux fois) ; rejeu de la sortie idempotent', () => {
    const a = agregation('P3', { [`${G}|nI`]: [40, 20] });
    const s1 = run({ a, e: etat({ [`${G}|nI`]: [['P2', 30, 12], ['P3', 30, 10]] }) });
    assert.deepEqual(hist(s1), [['P2', 30, 12], ['P3', 40, 20]]);
    assert.deepEqual(run({ a, e: s1 }), s1);
  });

  test('cumul en cours de période : le relevé suit l\'agrégation de la période en cours', () => {
    const s1 = run({ a: agregation('P2', { [`${G}|nI`]: [26, 10] }) });
    const s2 = run({ a: agregation('P2', { [`${G}|nI`]: [55, 30] }), e: s1 });
    assert.deepEqual(hist(s2), [['P2', 55, 30]]);
  });

  test('nouvelle période : ajoutée en fin ; la fenêtre glisse et garde les 3 plus récentes', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 1], ['P3', 30, 2], ['P4', 30, 3]] });
    assert.deepEqual(hist(run({ a: agregation('P5', { [`${G}|nI`]: [30, 4] }), e })), [['P3', 30, 2], ['P4', 30, 3], ['P5', 30, 4]]);
  });

  test('période courante non servie : historique reporté tel quel (aucune fenêtre ne glisse)', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 1], ['P3', 30, 2], ['P4', 30, 3]] });
    assert.deepEqual(hist(run({ a: agregation('P5', {}), e })), [['P2', 30, 1], ['P3', 30, 2], ['P4', 30, 3]]);
    assert.deepEqual(hist(run({ a: agregation('P5', { [`${G}|nI`]: [24, 0] }), e })), [['P2', 30, 1], ['P3', 30, 2], ['P4', 30, 3]]);
  });

  test('relevé de la période courante dont l\'entrée n\'est plus servie : retiré', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 1], ['P3', 30, 2]] });
    assert.deepEqual(hist(run({ a: agregation('P3', {}), e })), [['P2', 30, 1]]);
    assert.equal(hist(run({ a: agregation('P2', {}), e: etat({ [`${G}|nI`]: [['P2', 30, 1]] }) })), null);
  });

  test('relevé de la période courante dont l\'entrée est PRÉSENTE mais repasse sous le seuil : retiré', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 1], ['P3', 30, 2]] });
    assert.deepEqual(hist(run({ a: agregation('P3', { [`${G}|nI`]: [24, 2] }), e })), [['P2', 30, 1]]);
  });

  test('période courante déjà présente au milieu : remplacée EN PLACE, l\'ordre est conservé', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 1], ['P3', 30, 2], ['P4', 30, 3]] });
    assert.deepEqual(hist(run({ a: agregation('P3', { [`${G}|nI`]: [50, 9] }), e })), [['P2', 30, 1], ['P3', 50, 9], ['P4', 30, 3]]);
  });

  test('avant la première période (periode_id null) : historique reporté, aucun relevé', () => {
    const e = etat({ [`${G}|nI`]: [['P2', 30, 1]] });
    const r = run({ a: agregation(null, { [`${G}|nI`]: [0, 0] }), e });
    assert.equal(r.periode_id, null);
    assert.deepEqual(hist(r), [['P2', 30, 1]]);
  });

  test('le periode_id de l\'état n\'est pas lu ; trous et hors_format de l\'état non plus', () => {
    const e = { ...etat({ [`${G}|nI`]: [['P2', 30, 1]] }, 'P9'), trous: 'ignoré', hors_format: null };
    assert.deepEqual(hist(run({ a: agregation('P3', { [`${G}|nI`]: [30, 2] }), e })), [['P2', 30, 1], ['P3', 30, 2]]);
  });

  test('historique trié par notion_id puis nI avant nF', () => {
    const r = run({ a: agregation('P2', { [`${G}|nF`]: [30, 1], [`${C}|nI`]: [30, 1], [`${G}|nI`]: [30, 1] }) });
    assert.deepEqual(r.historique.map((x) => [x.notion_id, x.palier]), [[C, 'nI'], [G, 'nI'], [G, 'nF']]);
  });
});

// --- Ignorés -----------------------------------------------------------------------------------

describe('trou — hors référentiel', () => {
  test('entrée d\'agrégation bien formée hors référentiel : comptée, sans relevé', () => {
    const r = run({ a: agregation('P2', { 'maths.retiree|nI': [30, 0], [`${G}|nI`]: [30, 1] }) });
    assert.equal(r.ignores.hors_referentiel, 1);
    assert.deepEqual(r.historique.map((x) => x.notion_id), [G]);
  });

  test('élément d\'historique bien formé hors référentiel (notion ou palier retiré) : compté, abandonné', () => {
    const ref = { notions: [notion(G, { paliers: ['nI'] })] };
    const e = etat({ 'maths.retiree|nI': [['P2', 30, 0]], [`${G}|nF`]: [['P2', 30, 0]], [`${G}|nI`]: [['P2', 30, 0]] });
    const r = run({ ref, a: agregation('P3'), e });
    assert.equal(r.ignores.etat_hors_referentiel, 2);
    assert.deepEqual(r.historique.map((x) => [x.notion_id, x.palier]), [[G, 'nI']]);
  });
});

// --- Bout en bout ------------------------------------------------------------------------------

describe('trou — bout en bout (agreger -> detecterTrous, trois périodes)', () => {
  const N = 'maths.proportionnalite';
  const REF_E2E = { notions: [notion(N)] };
  const CAL = { periodes: [{ id: 'P2', du: '2026-11-02', au: '2026-12-18' }, { id: 'P3', du: '2027-01-04', au: '2027-02-19' }, { id: 'P4', du: '2027-03-08', au: '2027-04-16' }], semaines: [] };
  const reponses = (annee, semaine, ts, n, justes) => Array.from({ length: n }, (_, i) => ({
    ts, niveau: '4e', defi_id: `defi_${annee}-w${semaine}_4e_proportionnalite_nI`, notion_id: N, palier: 'nI',
    set_id: 'set_fonda_proportionnalite_nI_02', item_id: 'it01', result: i < justes ? 1 : 0, ctx: 'df', rang_local: 1, dt_jours: 0,
  }));
  const passage = (evenements, aujourdhui, e) => detecterTrous({ candidats_trou: [], agregation: agreger({ evenements, calendrier: CAL, aujourdhui }), referentiel: REF_E2E, etat_precedent: e });

  test('rouge (40 %) sur P2, P3, P4 : épuisement à la 3e période seulement ; rejeux idempotents ; vacances sans effet', () => {
    const ev2 = reponses(2026, 48, '2026-11-24T10:00:00Z', 30, 12);
    const s2 = passage(ev2, '2026-12-04');
    assert.deepEqual([s2.trous, hist(s2, N)], [[], [['P2', 30, 12]]]);
    assert.deepEqual(passage(ev2, '2026-12-04', s2), s2);
    // Vacances de Noël : période en cours = la dernière commencée (P2) -> rien ne bouge.
    assert.deepEqual(passage(ev2, '2026-12-28', s2).historique, s2.historique);
    const ev3 = [...ev2, ...reponses(2027, '02', '2027-01-12T10:00:00Z', 30, 12)];
    const s3 = passage(ev3, '2027-01-15', s2);
    assert.deepEqual([s3.trous, hist(s3, N)], [[], [['P2', 30, 12], ['P3', 30, 12]]]);
    const ev4 = [...ev3, ...reponses(2027, 11, '2027-03-16T10:00:00Z', 30, 12)];
    const s4 = passage(ev4, '2027-03-19', s3);
    assert.deepEqual(s4.trous, [trou(N, 'nI', 'epuisement')]);
    assert.deepEqual(passage(ev4, '2027-03-19', s4), s4);
  });
});

// --- Donnée : exploitable_fonda dans referentiel.json --------------------------------------------

describe('trou — referentiel.json : champ exploitable_fonda', () => {
  const ref = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'referentiel.json'), 'utf8'));

  test('forme : absent, ou booléen ; false <=> raison_non_exploitable chaîne non vide', () => {
    for (const n of ref.notions) {
      assert.ok(n.exploitable_fonda === undefined || typeof n.exploitable_fonda === 'boolean', n.id);
      if (n.exploitable_fonda === false) assert.ok(typeof n.raison_non_exploitable === 'string' && n.raison_non_exploitable.length > 0, n.id);
      else assert.equal(n.raison_non_exploitable, undefined, n.id);
    }
  });

  test('cohérence (en attendant la source unique) : exploitable_fonda false = NOTIONS_EXCLUES_FIGURES de generer-lot-fonda.js', () => {
    const exclues = ref.notions.filter((n) => n.exploitable_fonda === false).map((n) => n.id).sort();
    assert.deepEqual(exclues, [...NOTIONS_EXCLUES_FIGURES].sort());
  });

  test('le module accepte le référentiel réel', () => {
    assert.doesNotThrow(() => detecterTrous({ candidats_trou: [], agregation: agregation('P2'), referentiel: ref, etat_precedent: null }));
  });
});

// --- Intégration sur les données réelles -------------------------------------------------------

describe('trou — intégration (agreger -> colorer -> frequencer / promouvoir -> composer -> detecterTrous)', () => {
  const donnee = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));

  test('données réelles du dépôt : les notions non exploitables finissent dans hors_format, jamais dans trous', () => {
    const referentiel = donnee('referentiel.json');
    const calendrier = donnee('calendar.json');
    const agregation = agreger({ evenements: [], calendrier, aujourdhui: '2026-12-04' });
    const couleurs = colorer({ agregation, referentiel });
    const frequences = frequencer({ couleurs, agregation, referentiel, etat_precedent: null });
    const promotions = promouvoir({ couleurs, agregation, referentiel, etat_precedent: null });
    const menu = composer({ frequences, promotions, couleurs, referentiel, calendrier, catalogue: donnee('catalogue-fonda.json') });
    const r = detecterTrous({ candidats_trou: menu.candidats_trou, agregation, referentiel, etat_precedent: null });
    const exclues = referentiel.notions.filter((n) => n.exploitable_fonda === false).map((n) => n.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    assert.equal(exclues.length, 3);
    assert.deepEqual(r.hors_format.map((x) => x.notion_id), exclues);
    assert.ok(r.hors_format.every((x) => x.type === 'structurel'));
    assert.ok(r.trous.every((x) => !exclues.includes(x.notion_id)));
  });
});

// --- Fail-fast ---------------------------------------------------------------------

describe('trou — entrées de confiance : TypeError', () => {
  const ok = { c: candidats(`${G}|nI`), a: agregation('P3', { [`${C}|nI`]: [30, 10] }), ref: REF, e: etat({ [`${C}|nI`]: [['P2', 30, 10]] }) };
  const avec = (champ, valeur) => ({ ...ok, [champ]: valeur });
  const refAvec = (modif) => ({ notions: [{ ...REF.notions[0], ...modif }, ...REF.notions.slice(1)] });
  const agAvec = (modif) => ({ ...ok.a, entrees: [{ ...ok.a.entrees[0], ...modif }] });
  const elAvec = (modif) => ({ ...ok.e, historique: [{ ...ok.e.historique[0], ...modif }] });
  const relAvec = (modif) => elAvec({ periodes: [{ ...ok.e.historique[0].periodes[0], ...modif }] });

  test('le jeu de référence est valide, et ses variantes valides aussi', () => {
    assert.doesNotThrow(() => run(ok));
    assert.doesNotThrow(() => run(avec('e', null)));
    assert.doesNotThrow(() => run(avec('e', undefined)));
    assert.doesNotThrow(() => run(avec('a', agregation(null, { [`${C}|nI`]: [0, 0] }))));
    assert.doesNotThrow(() => run(avec('e', elAvec({ periodes: releves([['P1', 1, 0], ['P2', 30, 30], ['P3', 25, 0]]) }))));
  });

  const creux = ['nI', 'nF'];
  delete creux[0];
  const periodesCreuses = releves([['P1', 30, 1], ['P2', 30, 1]]);
  delete periodesCreuses[0];

  const cas = [
    ['paramètres absents', null],
    ['référentiel sans notions', avec('ref', {})],
    ['notion sans id', avec('ref', refAvec({ id: '' }))],
    ['notion en double', avec('ref', { notions: [REF.notions[0], ...REF.notions] })],
    ['paliers hors {nI, nF}', avec('ref', refAvec({ paliers: ['n0'] }))],
    ['paliers vides', avec('ref', refAvec({ paliers: [] }))],
    ['paliers creux', avec('ref', refAvec({ paliers: creux }))],
    ['paliers en double', avec('ref', refAvec({ paliers: ['nI', 'nI'] }))],
    ['exploitable_fonda non booléen ("false")', avec('ref', refAvec({ exploitable_fonda: 'false' }))],
    ['exploitable_fonda null', avec('ref', refAvec({ exploitable_fonda: null }))],
    ['candidats_trou absent', avec('c', null)],
    ['candidats_trou : sortie complète du module 5 au lieu du tableau', avec('c', { candidats_trou: ok.c })],
    ['candidat non objet', avec('c', [null])],
    ['candidat : notion_id vide', avec('c', [{ ...ok.c[0], notion_id: '' }])],
    ['candidat : palier invalide', avec('c', [{ ...ok.c[0], palier: 'n0' }])],
    ['candidat en double', avec('c', [...ok.c, ...ok.c])],
    ['candidat hors référentiel', avec('c', candidats('maths.inconnue|nI'))],
    ['agrégation absente', avec('a', null)],
    ['agrégation sans entrees', avec('a', { periode_id: 'P3' })],
    ['agrégation : periode_id vide', avec('a', { ...ok.a, periode_id: '' })],
    ['agrégation : periode_id absent', avec('a', { ...ok.a, periode_id: undefined })],
    ['entrée non objet', avec('a', { ...ok.a, entrees: ['x'] })],
    ['entrée : notion_id vide', avec('a', agAvec({ notion_id: '' }))],
    ['entrée : palier invalide', avec('a', agAvec({ palier: 'nX' }))],
    ['entrée : seuil_atteint non booléen', avec('a', agAvec({ seuil_atteint: 'true' }))],
    ['entrée : n_reponses non entier', avec('a', agAvec({ n_reponses: 30.5 }))],
    ['entrée : n_reponses négatif', avec('a', agAvec({ n_reponses: -1 }))],
    ['entrée : n_reussites absent', avec('a', agAvec({ n_reussites: undefined }))],
    ['entrée : n_reussites > n_reponses', avec('a', agAvec({ n_reussites: 31 }))],
    ['entrée : n_reponses non sûr (2^53)', avec('a', agAvec({ n_reponses: 2 ** 53 }))],
    ['entrée : n_reussites non sûr (2^53)', avec('a', agAvec({ n_reponses: 2 ** 53 + 2, n_reussites: 2 ** 53 }))],
    ['entrée : seuil atteint à 0 réponse', avec('a', agAvec({ n_reponses: 0, n_reussites: 0, seuil_atteint: true }))],
    ['entrée servie avec periode_id null', avec('a', agregation(null, { [`${C}|nI`]: [30, 10] }))],
    ['entrée en double', avec('a', { ...ok.a, entrees: [ok.a.entrees[0], ok.a.entrees[0]] })],
    ['entrée INCONNUE mal formée (n_reussites > n_reponses)', avec('a', { ...ok.a, entrees: [...ok.a.entrees, { ...ok.a.entrees[0], notion_id: 'maths.retiree', n_reussites: 99 }] })],
    ['état non objet', avec('e', 'x')],
    ['état sans historique', avec('e', { periode_id: 'P2' })],
    ['état au format du module 4 (paliers)', avec('e', { periode_id: 'P2', paliers: [] })],
    ['élément d\'historique non objet', avec('e', { ...ok.e, historique: [7] })],
    ['élément : notion_id vide', avec('e', elAvec({ notion_id: '' }))],
    ['élément : palier invalide', avec('e', elAvec({ palier: 'n0' }))],
    ['élément : periodes absent', avec('e', elAvec({ periodes: undefined }))],
    ['élément : periodes vide', avec('e', elAvec({ periodes: [] }))],
    ['élément : plus de 3 relevés', avec('e', elAvec({ periodes: releves([['P1', 30, 1], ['P2', 30, 1], ['P3', 30, 1], ['P4', 30, 1]]) }))],
    ['élément : periodes creux', avec('e', elAvec({ periodes: periodesCreuses }))],
    ['élément : periodes ENTIÈREMENT creux, periode_id null (faux épuisement sinon)', { ...ok, a: agregation(null), e: elAvec({ periodes: new Array(3) }) }],
    ['élément INCONNU : periodes creux (rejeté même hors référentiel)', avec('e', { ...ok.e, historique: [...ok.e.historique, { notion_id: 'maths.retiree', palier: 'nI', periodes: new Array(2) }] })],
    ['relevé : n_reponses non sûr (2^53)', avec('e', relAvec({ n_reponses: 2 ** 53, n_reussites: 0 }))],
    ['relevé : n_reussites non sûr (2^53)', avec('e', elAvec({ periodes: releves([['P2', 2 ** 53 + 2, 2 ** 53]]) }))],
    ['relevé non objet', avec('e', elAvec({ periodes: [null] }))],
    ['relevé : periode_id vide', avec('e', relAvec({ periode_id: '' }))],
    ['relevé : periode_id en double', avec('e', elAvec({ periodes: releves([['P2', 30, 1], ['P2', 30, 1]]) }))],
    ['relevé : n_reponses 0 (période non servie)', avec('e', relAvec({ n_reponses: 0, n_reussites: 0 }))],
    ['relevé : n_reponses non entier', avec('e', relAvec({ n_reponses: '30' }))],
    ['relevé : n_reussites négatif', avec('e', relAvec({ n_reussites: -1 }))],
    ['relevé : n_reussites > n_reponses', avec('e', relAvec({ n_reussites: 31 }))],
    ['élément d\'historique en double', avec('e', { ...ok.e, historique: [ok.e.historique[0], ok.e.historique[0]] })],
    ['élément d\'historique INCONNU mal formé', avec('e', { ...ok.e, historique: [...ok.e.historique, { notion_id: 'maths.retiree', palier: 'nI', periodes: [] }] })],
  ];

  for (const [nom, entrees] of cas) {
    test(`${nom} -> TypeError`, () => {
      if (entrees === null) assert.throws(() => detecterTrous(), TypeError);
      else assert.throws(() => run(entrees), TypeError);
    });
  }
});
