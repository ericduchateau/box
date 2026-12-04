// Suite de tests — Moteur A, module 3 : fréquence par (notion, palier).
// Référence : docs/SPEC-moteur-a.md §3 ter ; PRD §8 (fréquences, plancher). Écrite AVANT
// l'implémentation (fonda/engine/frequence.js), conformément à la méthode imposée (AGENTS.md,
// « tests d'abord »). Zéro dépendance : test runner natif Node. Fixtures synthétiques et anonymes.
//
// Contrat testé :
//   frequencer({ couleurs, agregation, referentiel, etat_precedent }) -> {
//     periode_id,
//     frequences: [ { notion_id, palier, intervalle_semaines, mouvement, occurrence_prise_en_compte } ],
//     ignores: { hors_referentiel, etat_hors_referentiel },
//   }
//   exports : frequencer, ECHELLE ([1, 2, 4, 6, 8]).
//
// Règles (décisions de l'architecte, 2026-12-04) :
//   - Une fréquence pour CHAQUE (notion, palier) du référentiel ; tri notion_id par unités de
//     code, puis nI avant nF. periode_id = couleurs.periode_id (doit égaler agregation.periode_id).
//   - MÉMOIRE explicite : etat_precedent = SORTIE COMPLÈTE du passage précédent, réinjectée telle
//     quelle ({ periode_id, frequences, ignores } ; null / absent au premier passage). Par
//     (notion, palier), elle porte l'intervalle courant (= la position sur l'ECHELLE : aucun
//     compteur séparé) et l'occurrence déjà prise en compte. Sans élément d'état : intervalle =
//     frequence_base_semaines de la notion, occurrence prise en compte = null. Le periode_id de
//     l'état n'est pas lu : la mémoire traverse les périodes.
//   - UNE MARCHE PAR NOUVELLE OCCURRENCE SERVIE, jamais à chaque passage : l'intervalle ne bouge
//     que si (a) la couleur vient des statistiques (source "stats_cartes", seuil de 25 atteint) et
//     (b) l'occurrence la plus récente de l'agrégation (entree.delta.courante.occurrence,
//     "AAAA-wSS") est STRICTEMENT postérieure à celle déjà prise en compte. Sinon : intervalle et
//     occurrence prise en compte inchangés (rejouer le cron la même semaine ne change rien).
//     « SERVIE » = l'occurrence existe dans l'agrégation (au moins une réponse valide rattachée à
//     la semaine de ce défi) ; ses propres compteurs (delta.courante.n_reponses, taux) ne sont PAS
//     lus : une occurrence courante à 0 carte commune (n_reponses 0, taux null) fait avancer
//     d'une marche (point 5, confirmé par l'architecte le 2026-12-04).
//   - Marches PAR POSITION sur ECHELLE [1, 2, 4, 6, 8], depuis l'intervalle courant (et non
//     câblées sur les seules branches 4 -> 2 -> 1 / 4 -> 6 -> 8) :
//       rouge -> une marche vers 1 (plancher : 1 reste 1) ;
//       vert  -> une marche vers 8 (8 reste 8) ;
//       ambre -> une marche VERS LA BASE (au-dessus : descend ; en dessous : monte ; à la base :
//                reste) — ni retour direct à la base, ni maintien ; base 4 : 1 -> 2, 2 -> 4, 8 -> 6, 6 -> 4.
//       gris  -> jamais de statistiques (module 2) : reste à sa valeur (la base au départ).
//   - mouvement : "initial" (aucun élément d'état et aucune marche), "stable" (aucun changement),
//     "resserre" (rouge, intervalle diminué), "desserre" (vert, intervalle augmenté), "rappel"
//     (ambre, intervalle ramené d'une marche vers la base).
//   - Hors module 3 : acquisition (module 4), date « due » et plafond par matière (module 5).
//   - PURE : aucune I/O, aucune horloge, entrées non modifiées ; DÉTERMINISTE octet pour octet,
//     quel que soit l'ordre des couleurs, des entrées d'agrégation et de l'état.
//   - Entrées de CONFIANCE, fail-fast -> TypeError (seuls les champs lus sont contrôlés) :
//       référentiel : notions non tableau, notion sans id, id en double, paliers hors {nI, nF},
//         vides ou en double, frequence_base_semaines absente ou hors ECHELLE ;
//       couleurs : couleurs non tableau, élément non objet, notion_id / palier invalides, couleur
//         hors {gris, vert, ambre, rouge}, source hors {stats_cartes, priorite_initiale}, gris avec
//         source stats_cartes, doublon, (notion, palier) hors référentiel, (notion, palier) du
//         référentiel manquant ;
//       agrégation : entrees non tableau, entrée non objet, notion_id / palier invalides,
//         delta.courante.occurrence non conforme à ^\d{4}-w\d{2}$, doublon ; source stats_cartes
//         sans entrée d'agrégation ; periode_id différent de celui des couleurs ;
//       état : non objet, frequences non tableau, élément non objet, notion_id / palier invalides,
//         intervalle_semaines hors ECHELLE, occurrence_prise_en_compte ni null ni "AAAA-wSS", doublon.
//     Comptés (et non levés) : entrée d'agrégation BIEN FORMÉE hors référentiel
//     (ignores.hors_referentiel) ; élément d'état BIEN FORMÉ hors référentiel
//     (ignores.etat_hors_referentiel : notion retirée du référentiel).
//
// Usage : node --test fonda/engine/frequence.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { frequencer, ECHELLE } = require('./frequence.js');
const { agreger } = require('./agregation.js');
const { colorer } = require('./couleur.js');

// --- Fixtures ---------------------------------------------------------------

const P = 'maths.proportionnalite';
const L = 'fr.lexique';

function notion(id, { base = 4, paliers = ['nI', 'nF'], priorite = 'ambre' } = {}) {
  return { id, paliers, priorite_initiale: priorite, frequence_base_semaines: base };
}

const REF = { notions: [notion(P, { priorite: 'rouge' }), notion(L, { priorite: 'vert' })] };

// Couleurs « sans données » pour tout le référentiel, avec surcharges { "id|palier": [couleur, source] }.
function couleurs(surcharges = {}, ref = REF, periode_id = 'P2') {
  const liste = [];
  for (const n of ref.notions) {
    for (const palier of n.paliers) {
      const [couleur, source] = surcharges[`${n.id}|${palier}`] || [n.priorite_initiale || 'gris', 'priorite_initiale'];
      const stats = source === 'stats_cartes';
      // Forme réelle du module 2 : seuil atteint => taux numérique cohérent avec la couleur.
      const taux_periode = stats ? { rouge: 0.3, ambre: 0.6, vert: 0.9 }[couleur] : null;
      liste.push({ notion_id: n.id, palier, couleur, source, taux_periode, seuil_atteint: stats });
    }
  }
  return { periode_id, couleurs: liste, ignores: { hors_referentiel: 0 } };
}

// Agrégation : { "id|palier": "AAAA-wSS" } -> une entrée par clé, occurrence courante donnée.
function agregation(occs = {}, periode_id = 'P2') {
  const entrees = Object.entries(occs).map(([k, occurrence]) => {
    const [notion_id, palier] = k.split('|');
    // Forme réelle du module 1 (seuls notion_id, palier et delta.courante.occurrence sont lus).
    return {
      notion_id, palier, n_reponses: 30, n_reussites: 15, taux_periode: 0.5, seuil_atteint: true,
      delta: { valeur: null, items_communs: 0, courante: { occurrence, n_reponses: 30, taux: 0.5 }, precedente: null },
      cartes_rouges: [], cartes_insuffisantes: [], adoption: { df: 30, maison: 0, classe: 0 },
    };
  });
  return { aujourdhui: '2026-12-04', periode_id, entrees, ignores: { futur: 0, invalide: 0, vacances: 0 } };
}

// État : { "id|palier": [intervalle, occurrence] }.
function etat(elements) {
  return {
    periode_id: 'P2',
    frequences: Object.entries(elements).map(([k, [intervalle_semaines, occurrence_prise_en_compte]]) => {
      const [notion_id, palier] = k.split('|');
      return { notion_id, palier, intervalle_semaines, mouvement: 'stable', occurrence_prise_en_compte };
    }),
    ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 },
  };
}

// Cohérence des fixtures avec le module 2 : l'entrée d'agrégation reprend le taux de la couleur
// statistique (rouge 0,3 ; ambre 0,6 ; vert 0,9) ; sous le seuil, 24 réponses et seuil non
// atteint. Copie : les entrées (éventuellement gelées) ne sont jamais modifiées.
function aligner(c, a) {
  if (!c || !Array.isArray(c.couleurs) || !a || !Array.isArray(a.entrees)) return a;
  const parCle = new Map(c.couleurs.filter((x) => x && typeof x === 'object').map((x) => [`${x.notion_id}|${x.palier}`, x]));
  return {
    ...a,
    entrees: a.entrees.map((e) => {
      const coul = e && typeof e === 'object' ? parCle.get(`${e.notion_id}|${e.palier}`) : undefined;
      if (!coul || typeof e.n_reponses !== 'number') return e;
      if (coul.source === 'stats_cartes') return { ...e, taux_periode: coul.taux_periode, n_reussites: Math.round(coul.taux_periode * e.n_reponses), seuil_atteint: true };
      return { ...e, n_reponses: 24, n_reussites: 12, taux_periode: 0.5, seuil_atteint: false };
    }),
  };
}

const run = ({ c = couleurs(), a = agregation(), ref = REF, e } = {}) =>
  frequencer({ couleurs: c, agregation: aligner(c, a), referentiel: ref, etat_precedent: e });

function f(r, notion_id = P, palier = 'nI') {
  return r.frequences.find((x) => x.notion_id === notion_id && x.palier === palier);
}

const ROUGE = ['rouge', 'stats_cartes'];
const VERT = ['vert', 'stats_cartes'];
const AMBRE = ['ambre', 'stats_cartes'];

// Une passe : couleur statistique + occurrence, à partir d'un état [intervalle, occurrence prise].
function passe(couleurStat, occurrence, intervalle, prise = null, ref = REF, cle = `${P}|nI`) {
  return f(run({ c: couleurs({ [cle]: couleurStat }, ref), a: agregation({ [cle]: occurrence }), ref, e: etat({ [cle]: [intervalle, prise] }) }), ...cle.split('|'));
}

function geler(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) geler(v); }
  return o;
}

// --- Cadre --------------------------------------------------------------------

describe('frequence — cadre', () => {
  test('ECHELLE exportée = [1, 2, 4, 6, 8]', () => {
    assert.deepEqual(ECHELLE, [1, 2, 4, 6, 8]);
  });

  test('premier passage sans données : base partout, « initial », tri notion_id puis nI/nF', () => {
    const r = run();
    assert.deepEqual(r, {
      periode_id: 'P2',
      frequences: [
        { notion_id: L, palier: 'nI', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null },
        { notion_id: L, palier: 'nF', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null },
        { notion_id: P, palier: 'nI', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null },
        { notion_id: P, palier: 'nF', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null },
      ],
      ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 },
    });
  });

  test('etat_precedent null ou absent : même résultat', () => {
    assert.equal(JSON.stringify(run({ e: null })), JSON.stringify(run()));
  });

  test('forme : clés exactes, dans cet ordre', () => {
    const r = run();
    assert.deepEqual(Object.keys(r), ['periode_id', 'frequences', 'ignores']);
    assert.deepEqual(Object.keys(r.ignores), ['hors_referentiel', 'etat_hors_referentiel']);
    assert.deepEqual(Object.keys(r.frequences[0]), ['notion_id', 'palier', 'intervalle_semaines', 'mouvement', 'occurrence_prise_en_compte']);
  });

  test('pureté : entrées gelées acceptées et inchangées ; aucune horloge', () => {
    const entrees = { c: couleurs({ [`${P}|nI`]: ROUGE }), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: structuredClone(REF), e: etat({ [`${P}|nI`]: [4, '2026-w45'] }) };
    const avant = JSON.stringify(entrees);
    geler(entrees);
    const attendu = JSON.stringify(run(entrees));
    const DateOrigine = globalThis.Date;
    globalThis.Date = function DatePiegee() { throw new Error('horloge lue (new Date)'); };
    globalThis.Date.now = () => { throw new Error('horloge lue (Date.now)'); };
    try { assert.equal(JSON.stringify(run(entrees)), attendu); } finally { globalThis.Date = DateOrigine; }
    assert.equal(JSON.stringify(entrees), avant);
  });

  test('pureté, appel DIRECT (sans aligner) : entrées gelées en profondeur, inchangées', () => {
    const c = couleurs({ [`${P}|nI`]: ROUGE, [`${L}|nF`]: VERT });
    const a = agregation({ [`${P}|nI`]: '2026-w48', [`${L}|nF`]: '2026-w48', 'maths.inconnue|nI': '2026-w48' });
    const e = etat({ [`${P}|nI`]: [4, '2026-w45'], [`${L}|nF`]: [6, '2026-w45'], 'maths.retiree|nI': [2, null] });
    const ref = structuredClone(REF); // copie locale : REF partagé jamais gelé
    const entrees = { couleurs: c, agregation: a, referentiel: ref, etat_precedent: e };
    const avant = JSON.stringify(entrees);
    geler(entrees);
    assert.ok(Object.isFrozen(a.entrees[0].delta.courante) && Object.isFrozen(ref.notions[0].paliers));
    const r = frequencer(entrees);
    assert.equal(JSON.stringify(entrees), avant);
    assert.equal(f(r, P, 'nI').intervalle_semaines, 2);
    assert.equal(f(r, L, 'nF').intervalle_semaines, 8);
    assert.deepEqual(r.ignores, { hors_referentiel: 1, etat_hors_referentiel: 1 });
  });

  test('déterminisme octet pour octet : ordre des couleurs, des entrées et de l\'état indifférent', () => {
    const c = couleurs({ [`${P}|nI`]: ROUGE, [`${L}|nI`]: VERT });
    const a = agregation({ [`${P}|nI`]: '2026-w48', [`${L}|nI`]: '2026-w47', 'maths.inconnue|nI': '2026-w48' });
    const e = etat({ [`${P}|nI`]: [2, '2026-w45'], [`${L}|nI`]: [4, null], [`${P}|nF`]: [6, null] });
    const ref = JSON.stringify(run({ c, a, e }));
    const inv = (o, k) => ({ ...o, [k]: [...o[k]].reverse() });
    assert.equal(JSON.stringify(run({ c: inv(c, 'couleurs'), a: inv(a, 'entrees'), e: inv(e, 'frequences') })), ref);
    assert.equal(JSON.stringify(run({ c, a, e, ref: { notions: [...REF.notions].reverse() } })), ref);
  });

  test('tri notion_id par unités de code, pas localeCompare : \'maths.Z\' avant \'maths.a\'', () => {
    const refZ = { notions: [notion('maths.a'), notion('maths.Z')] };
    assert.deepEqual([...new Set(run({ c: couleurs({}, refZ), ref: refZ }).frequences.map((x) => x.notion_id))], ['maths.Z', 'maths.a']);
  });

  test('periode_id : passe-plat des couleurs', () => {
    assert.equal(run({ c: couleurs({}, REF, 'P3'), a: agregation({}, 'P3') }).periode_id, 'P3');
    assert.equal(run({ c: couleurs({}, REF, null), a: agregation({}, null) }).periode_id, null);
  });
});

// --- Mémoire : une marche par nouvelle occurrence ------------------------------

describe('frequence — une marche par nouvelle occurrence servie', () => {
  test('rouge, nouvelle occurrence, sans état : 4 -> 2, « resserre », occurrence retenue', () => {
    const x = f(run({ c: couleurs({ [`${P}|nI`]: ROUGE }), a: agregation({ [`${P}|nI`]: '2026-w48' }) }));
    assert.deepEqual(x, { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w48' });
  });

  test('même occurrence déjà prise en compte : aucune marche (« stable »)', () => {
    assert.deepEqual(passe(ROUGE, '2026-w48', 2, '2026-w48'), { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'stable', occurrence_prise_en_compte: '2026-w48' });
  });

  test('rejouer le cron la même semaine (sortie réinjectée comme état) : idempotent', () => {
    const c = couleurs({ [`${P}|nI`]: ROUGE });
    const a = agregation({ [`${P}|nI`]: '2026-w48' });
    const r1 = run({ c, a });
    const r2 = run({ c, a, e: r1 });
    assert.equal(f(r2).intervalle_semaines, 2);
    assert.equal(f(r2).mouvement, 'stable');
    const r3 = run({ c, a, e: r2 });
    assert.deepEqual(r3.frequences, r2.frequences);
  });

  test('suite d\'occurrences rouges : 4 -> 2 -> 1 -> 1 (plancher, « stable »)', () => {
    assert.equal(passe(ROUGE, '2026-w48', 4, '2026-w45').intervalle_semaines, 2);
    assert.equal(passe(ROUGE, '2026-w49', 2, '2026-w48').intervalle_semaines, 1);
    const plancher = passe(ROUGE, '2026-w50', 1, '2026-w49');
    assert.equal(plancher.intervalle_semaines, 1);
    assert.equal(plancher.mouvement, 'stable');
    assert.equal(plancher.occurrence_prise_en_compte, '2026-w50');
  });

  test('occurrence ANTÉRIEURE à celle prise en compte : aucune marche, occurrence prise conservée', () => {
    assert.deepEqual(passe(ROUGE, '2026-w45', 2, '2026-w48'), { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'stable', occurrence_prise_en_compte: '2026-w48' });
  });

  test('ordre des occurrences : année puis semaine (2026-w52 < 2027-w01)', () => {
    assert.equal(passe(ROUGE, '2027-w01', 4, '2026-w52').intervalle_semaines, 2);
    assert.equal(passe(ROUGE, '2026-w52', 4, '2027-w01').intervalle_semaines, 4);
  });

  test('sous le seuil (source priorite_initiale) avec occurrence : aucune marche, occurrence NON retenue', () => {
    const x = f(run({ c: couleurs({ [`${P}|nI`]: ['rouge', 'priorite_initiale'] }), a: agregation({ [`${P}|nI`]: '2026-w48' }), e: etat({ [`${P}|nI`]: [4, '2026-w45'] }) }));
    assert.deepEqual(x, { notion_id: P, palier: 'nI', intervalle_semaines: 4, mouvement: 'stable', occurrence_prise_en_compte: '2026-w45' });
  });

  test('seuil atteint plus tard dans la MÊME occurrence : la marche a lieu une fois', () => {
    const sous = run({ c: couleurs({ [`${P}|nI`]: ['rouge', 'priorite_initiale'] }), a: agregation({ [`${P}|nI`]: '2026-w48' }) });
    const atteint = run({ c: couleurs({ [`${P}|nI`]: ROUGE }), a: agregation({ [`${P}|nI`]: '2026-w48' }), e: sous });
    assert.equal(f(atteint).intervalle_semaines, 2);
    assert.equal(f(run({ c: couleurs({ [`${P}|nI`]: ROUGE }), a: agregation({ [`${P}|nI`]: '2026-w48' }), e: atteint })).intervalle_semaines, 2);
  });

  test('aucune entrée d\'agrégation et couleur de diagnostic : état conservé tel quel', () => {
    const x = f(run({ e: etat({ [`${P}|nI`]: [1, '2026-w44'] }) }));
    assert.deepEqual(x, { notion_id: P, palier: 'nI', intervalle_semaines: 1, mouvement: 'stable', occurrence_prise_en_compte: '2026-w44' });
  });

  test('les DEUX paliers bougent, chacun selon sa mémoire : nI rouge 4 -> 2, nF vert 6 -> 8', () => {
    const r = run({
      c: couleurs({ [`${P}|nI`]: ROUGE, [`${P}|nF`]: VERT }),
      a: agregation({ [`${P}|nI`]: '2026-w48', [`${P}|nF`]: '2026-w47' }),
      e: etat({ [`${P}|nI`]: [4, '2026-w45'], [`${P}|nF`]: [6, '2026-w44'] }),
    });
    assert.deepEqual(f(r, P, 'nI'), { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w48' });
    assert.deepEqual(f(r, P, 'nF'), { notion_id: P, palier: 'nF', intervalle_semaines: 8, mouvement: 'desserre', occurrence_prise_en_compte: '2026-w47' });
  });

  test('point 5 : occurrence courante sans carte commune (n_reponses 0, taux null) : marche', () => {
    const a = agregation({ [`${P}|nI`]: '2026-w48' });
    a.entrees[0].delta = {
      valeur: null, items_communs: 0,
      courante: { occurrence: '2026-w48', n_reponses: 0, taux: null },
      precedente: { occurrence: '2026-w45', n_reponses: 0, taux: null },
    };
    const x = f(run({ c: couleurs({ [`${P}|nI`]: ROUGE }), a, e: etat({ [`${P}|nI`]: [4, '2026-w45'] }) }));
    assert.equal(x.intervalle_semaines, 2);
    assert.equal(x.occurrence_prise_en_compte, '2026-w48');
  });

  test('la mémoire traverse les périodes : état issu de P2 relu en P3', () => {
    const c3 = couleurs({ [`${P}|nI`]: ROUGE }, REF, 'P3');
    const e2 = etat({ [`${P}|nI`]: [2, '2026-w50'] }); // periode_id P2
    const meme = f(run({ c: c3, a: agregation({ [`${P}|nI`]: '2026-w50' }, 'P3'), e: e2 }));
    assert.deepEqual(meme, { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'stable', occurrence_prise_en_compte: '2026-w50' });
    const suivante = f(run({ c: c3, a: agregation({ [`${P}|nI`]: '2027-w02' }, 'P3'), e: e2 }));
    assert.deepEqual(suivante, { notion_id: P, palier: 'nI', intervalle_semaines: 1, mouvement: 'resserre', occurrence_prise_en_compte: '2027-w02' });
  });

  test('paliers indépendants : nI bouge, nF (sans données) ne bouge pas', () => {
    const r = run({ c: couleurs({ [`${P}|nI`]: ROUGE }), a: agregation({ [`${P}|nI`]: '2026-w48', [`${P}|nF`]: '2026-w48' }) });
    assert.equal(f(r, P, 'nI').intervalle_semaines, 2);
    assert.deepEqual(f(r, P, 'nF'), { notion_id: P, palier: 'nF', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null });
  });
});

// --- Échelle ----------------------------------------------------------------------

describe('frequence — marches sur l\'échelle 1, 2, 4, 6, 8', () => {
  test('vert : 4 -> 6 -> 8 -> 8 (« desserre », puis « stable » au plafond)', () => {
    assert.deepEqual([passe(VERT, '2026-w48', 4).intervalle_semaines, passe(VERT, '2026-w48', 6).intervalle_semaines], [6, 8]);
    assert.equal(passe(VERT, '2026-w48', 4).mouvement, 'desserre');
    const plafond = passe(VERT, '2026-w48', 8, '2026-w45');
    assert.equal(plafond.intervalle_semaines, 8);
    assert.equal(plafond.mouvement, 'stable');
    assert.equal(plafond.occurrence_prise_en_compte, '2026-w48');
  });

  test('rouge depuis le haut de l\'échelle : 8 -> 6, 6 -> 4 (une marche à la fois)', () => {
    assert.deepEqual([passe(ROUGE, '2026-w48', 8).intervalle_semaines, passe(ROUGE, '2026-w48', 6).intervalle_semaines], [6, 4]);
    assert.equal(passe(ROUGE, '2026-w48', 8).mouvement, 'resserre');
  });

  test('bascule de couleur en milieu d\'escalier (règle par position) : 1 + vert -> 2 ; 8 + rouge -> 6', () => {
    assert.deepEqual(passe(VERT, '2026-w48', 1, '2026-w45'), { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'desserre', occurrence_prise_en_compte: '2026-w48' });
    assert.deepEqual(passe(ROUGE, '2026-w48', 8, '2026-w45'), { notion_id: P, palier: 'nI', intervalle_semaines: 6, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w48' });
  });

  test('vert depuis le bas : 1 -> 2, 2 -> 4', () => {
    assert.deepEqual([passe(VERT, '2026-w48', 1).intervalle_semaines, passe(VERT, '2026-w48', 2).intervalle_semaines], [2, 4]);
  });

  test('ambre : une marche vers la base 4 (1 -> 2, 2 -> 4, 8 -> 6, 6 -> 4), « rappel »', () => {
    for (const [de, vers] of [[1, 2], [2, 4], [8, 6], [6, 4]]) {
      const x = passe(AMBRE, '2026-w48', de);
      assert.equal(x.intervalle_semaines, vers, `ambre depuis ${de}`);
      assert.equal(x.mouvement, 'rappel');
      assert.equal(x.occurrence_prise_en_compte, '2026-w48');
    }
  });

  test('ambre à la base : reste (« stable »), occurrence retenue', () => {
    assert.deepEqual(passe(AMBRE, '2026-w48', 4, '2026-w45'), { notion_id: P, palier: 'nI', intervalle_semaines: 4, mouvement: 'stable', occurrence_prise_en_compte: '2026-w48' });
  });

  test('base propre à la notion (2, puis 6) : départ et rappel ambre vers CETTE base', () => {
    const ref2 = { notions: [notion(P, { base: 2 })] };
    assert.equal(f(run({ c: couleurs({}, ref2), ref: ref2 })).intervalle_semaines, 2);
    assert.equal(passe(AMBRE, '2026-w48', 4, null, ref2).intervalle_semaines, 2);
    assert.equal(passe(AMBRE, '2026-w48', 1, null, ref2).intervalle_semaines, 2);
    const ref6 = { notions: [notion(P, { base: 6 })] };
    assert.equal(passe(AMBRE, '2026-w48', 1, null, ref6).intervalle_semaines, 2);
    assert.equal(passe(AMBRE, '2026-w48', 8, null, ref6).intervalle_semaines, 6);
  });

  test('gris (notion sans priorité) : base au départ, jamais de marche', () => {
    const refG = { notions: [{ id: P, paliers: ['nI', 'nF'], frequence_base_semaines: 4 }] }; // sans priorite_initiale
    const r = run({ c: couleurs({}, refG), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: refG });
    assert.deepEqual(f(r), { notion_id: P, palier: 'nI', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null });
  });

  test('gris avec état : conserve son intervalle (pas de retour à la base)', () => {
    const refG = { notions: [{ id: P, paliers: ['nI', 'nF'], frequence_base_semaines: 4 }] };
    const x = f(run({ c: couleurs({}, refG), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: refG, e: etat({ [`${P}|nI`]: [2, '2026-w45'] }) }));
    assert.deepEqual(x, { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'stable', occurrence_prise_en_compte: '2026-w45' });
  });

  test('deux bases différentes dans un même appel : chacune la sienne', () => {
    const refB = { notions: [notion(P, { base: 2 }), notion(L, { base: 6 })] };
    const r = run({
      c: couleurs({ [`${P}|nI`]: AMBRE, [`${L}|nI`]: AMBRE }, refB),
      a: agregation({ [`${P}|nI`]: '2026-w48', [`${L}|nI`]: '2026-w48' }), ref: refB,
      e: etat({ [`${P}|nI`]: [8, null], [`${L}|nI`]: [1, null] }),
    });
    assert.equal(f(r, P, 'nI').intervalle_semaines, 6); // 8 -> une marche vers 2
    assert.equal(f(r, L, 'nI').intervalle_semaines, 2); // 1 -> une marche vers 6
    assert.equal(f(r, P, 'nF').intervalle_semaines, 2);
    assert.equal(f(r, L, 'nF').intervalle_semaines, 6);
  });

  test('marche sans état : appliquée depuis la base de la notion', () => {
    const ref6 = { notions: [notion(P, { base: 6 })] };
    const x = f(run({ c: couleurs({ [`${P}|nI`]: ROUGE }, ref6), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: ref6 }));
    assert.equal(x.intervalle_semaines, 4);
    assert.equal(x.mouvement, 'resserre');
  });
});

// --- État et hors référentiel -----------------------------------------------------

describe('frequence — état précédent et hors référentiel', () => {
  test('élément d\'état absent pour une (notion, palier) : celle-ci repart de la base (« initial »)', () => {
    const r = run({ e: etat({ [`${P}|nI`]: [2, '2026-w45'] }) });
    assert.equal(f(r, P, 'nI').mouvement, 'stable');
    assert.equal(f(r, P, 'nF').mouvement, 'initial');
  });

  test('élément d\'état d\'une notion retirée du référentiel : ignoré, compté', () => {
    const r = run({ e: etat({ 'maths.retiree|nI': [2, '2026-w45'], [`${P}|nI`]: [2, null] }) });
    assert.equal(r.ignores.etat_hors_referentiel, 1);
    assert.equal(r.frequences.some((x) => x.notion_id === 'maths.retiree'), false);
  });

  test('élément d\'état d\'un palier retiré : ignoré, compté', () => {
    const refI = { notions: [notion(P, { paliers: ['nI'] })] };
    const r = run({ c: couleurs({}, refI), ref: refI, e: etat({ [`${P}|nF`]: [2, null] }) });
    assert.equal(r.ignores.etat_hors_referentiel, 1);
  });

  test('entrée d\'agrégation hors référentiel : ignorée, comptée', () => {
    const r = run({ a: agregation({ 'maths.inconnue|nI': '2026-w48', [`${L}|nF`]: '2026-w47' }) });
    assert.equal(r.ignores.hors_referentiel, 1);
  });

  test('plusieurs exclusions : compteurs exacts, non plafonnés à 1 (agrégation 3, état 2)', () => {
    const r = run({
      a: agregation({ 'maths.x|nI': '2026-w48', 'maths.x|nF': '2026-w48', 'fr.y|nI': '2026-w47', [`${L}|nF`]: '2026-w47' }),
      e: etat({ 'maths.retiree|nI': [2, null], 'fr.retiree|nF': [8, '2026-w40'], [`${P}|nI`]: [2, null] }),
    });
    assert.deepEqual(r.ignores, { hors_referentiel: 3, etat_hors_referentiel: 2 });
    assert.equal(r.frequences.length, 4);
  });

  test('l\'intervalle d\'état est conservé même si la base du référentiel a changé', () => {
    const ref6 = { notions: [notion(P, { base: 6 })] };
    assert.equal(f(run({ c: couleurs({}, ref6), ref: ref6, e: etat({ [`${P}|nI`]: [2, null] }) })).intervalle_semaines, 2);
  });
});

// --- Bout en bout : vraies sorties des modules 1 et 2 ------------------------------

describe('frequence — bout en bout (agreger -> colorer -> frequencer)', () => {
  const REF_E2E = { notions: [{ id: P, paliers: ['nI', 'nF'], priorite_initiale: 'rouge', frequence_base_semaines: 4 }] };
  const CAL = { periodes: [{ id: 'P2', du: '2026-11-02', au: '2026-12-18' }], semaines: [] };
  // n réponses au défi de la semaine `semaine`, dont `justes` correctes (synthétiques, anonymes).
  const reponses = (semaine, ts, n, justes) => Array.from({ length: n }, (_, i) => ({
    ts, niveau: '4e', defi_id: `defi_2026-w${semaine}_4e_proportionnalite_nI`, notion_id: P, palier: 'nI',
    set_id: 'set_fonda_proportionnalite_nI_02', item_id: 'it01', result: i < justes ? 1 : 0, ctx: 'df', rang_local: 1, dt_jours: 0,
  }));
  const passage = (evenements, etat_precedent) => {
    const ag = agreger({ evenements, calendrier: CAL, aujourdhui: '2026-12-04' });
    return frequencer({ couleurs: colorer({ agregation: ag, referentiel: REF_E2E }), agregation: ag, referentiel: REF_E2E, etat_precedent });
  };

  test('rouge sur deux occurrences successives : 4 -> 2 -> 1, puis rejeu stable', () => {
    const w48 = reponses(48, '2026-11-24T10:00:00Z', 30, 6);
    const s1 = passage(w48);
    assert.deepEqual(f(s1), { notion_id: P, palier: 'nI', intervalle_semaines: 2, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w48' });
    assert.deepEqual(f(s1, P, 'nF'), { notion_id: P, palier: 'nF', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null });
    const w49 = [...w48, ...reponses(49, '2026-12-01T10:00:00Z', 30, 6)];
    const s2 = passage(w49, s1);
    assert.deepEqual(f(s2), { notion_id: P, palier: 'nI', intervalle_semaines: 1, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w49' });
    assert.deepEqual(passage(w49, s2).frequences, s2.frequences.map((x) => ({ ...x, mouvement: x.mouvement === 'initial' ? 'initial' : 'stable' })));
  });

  test('sous le seuil de 25 : aucune marche, occurrence non retenue', () => {
    assert.deepEqual(f(passage(reponses(48, '2026-11-24T10:00:00Z', 24, 0))), { notion_id: P, palier: 'nI', intervalle_semaines: 4, mouvement: 'initial', occurrence_prise_en_compte: null });
  });
});

// --- Fail-fast ---------------------------------------------------------------------

describe('frequence — entrées de confiance : TypeError', () => {
  const ok = { c: couleurs({ [`${P}|nI`]: ROUGE }), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: REF, e: etat({ [`${P}|nI`]: [4, null] }) };
  const avec = (champ, valeur) => ({ ...ok, [champ]: valeur });
  // Référentiel cohérent avec les couleurs de `ok` : seule la notion P est modifiée, L intacte.
  const refAvec = (modif) => ({ notions: [{ ...REF.notions[0], ...modif }, REF.notions[1]] });
  const couleursAvec = (modif) => ({ ...ok.c, couleurs: ok.c.couleurs.map((x, i) => (i === 0 ? { ...x, ...modif } : x)) });
  const agAvec = (modif) => ({ ...ok.a, entrees: [{ ...ok.a.entrees[0], ...modif }] });
  const etatAvec = (modif) => ({ ...ok.e, frequences: [{ ...ok.e.frequences[0], ...modif }] });

  test('le jeu de référence est valide, et ses variantes valides de même structure aussi', () => {
    assert.doesNotThrow(() => run(ok));
    assert.doesNotThrow(() => run(avec('ref', refAvec({ frequence_base_semaines: 2 }))));
    assert.doesNotThrow(() => run(avec('e', etatAvec({ intervalle_semaines: 8 }))));
  });

  const cas = [
    ['paramètres absents', null],
    ['référentiel sans notions', avec('ref', {})],
    ['notion sans id', avec('ref', refAvec({ id: '' }))],
    ['notion en double', avec('ref', { notions: [REF.notions[0], REF.notions[0], REF.notions[1]] })],
    ['paliers hors {nI, nF}', avec('ref', refAvec({ paliers: ['n0'] }))],
    ['paliers vides', avec('ref', refAvec({ paliers: [] }))],
    ['paliers en double', avec('ref', refAvec({ paliers: ['nI', 'nI'] }))],
    ['frequence_base_semaines absente', avec('ref', refAvec({ frequence_base_semaines: undefined }))],
    ['frequence_base_semaines hors échelle (3)', avec('ref', refAvec({ frequence_base_semaines: 3 }))],
    ['frequence_base_semaines en chaîne ("4")', avec('ref', refAvec({ frequence_base_semaines: '4' }))],
    ['couleurs absentes', avec('c', {})],
    ['couleur non objet', avec('c', { ...ok.c, couleurs: [null, ...ok.c.couleurs.slice(1)] })],
    ['couleur : palier invalide', avec('c', couleursAvec({ palier: 'n0' }))],
    ['couleur hors domaine (trou)', avec('c', couleursAvec({ couleur: 'trou' }))],
    ['source hors domaine', avec('c', couleursAvec({ source: 'devine' }))],
    ['gris avec source stats_cartes', avec('c', couleursAvec({ couleur: 'gris', source: 'stats_cartes' }))],
    ['couleur en double', avec('c', { ...ok.c, couleurs: [...ok.c.couleurs, ok.c.couleurs[0]] })],
    ['couleur hors référentiel', avec('c', { ...ok.c, couleurs: [...ok.c.couleurs, { ...ok.c.couleurs[0], notion_id: 'maths.inconnue' }] })],
    ['couleur manquante pour un (notion, palier) du référentiel', avec('c', { ...ok.c, couleurs: ok.c.couleurs.slice(1) })],
    ['agrégation sans entrees', avec('a', { periode_id: 'P2' })],
    ['entrée d\'agrégation non objet', avec('a', { ...ok.a, entrees: ['x'] })],
    ['entrée d\'agrégation : palier invalide', avec('a', agAvec({ palier: 'nX' }))],
    ['occurrence non conforme (2026-w5)', avec('a', agAvec({ delta: { courante: { occurrence: '2026-w5' } } }))],
    ['delta.courante absent', avec('a', agAvec({ delta: { courante: null } }))],
    ['entrée d\'agrégation en double', avec('a', { ...ok.a, entrees: [ok.a.entrees[0], ok.a.entrees[0]] })],
    ['source stats_cartes sans entrée d\'agrégation', avec('a', agregation({}))],
    ['periode_id différent entre couleurs et agrégation', avec('a', agregation({ [`${P}|nI`]: '2026-w48' }, 'P3'))],
    ['état non objet', avec('e', 'x')],
    ['état sans frequences', avec('e', { periode_id: 'P2' })],
    ['élément d\'état non objet', avec('e', { ...ok.e, frequences: [7] })],
    ['élément d\'état : palier invalide', avec('e', etatAvec({ palier: 'n0' }))],
    ['intervalle d\'état hors échelle (3)', avec('e', etatAvec({ intervalle_semaines: 3 }))],
    ['intervalle d\'état en chaîne ("4")', avec('e', etatAvec({ intervalle_semaines: '4' }))],
    ['couleur : notion_id vide', avec('c', couleursAvec({ notion_id: '' }))],
    ['couleur : notion_id non chaîne', avec('c', couleursAvec({ notion_id: 42 }))],
    ['entrée d\'agrégation : notion_id vide', avec('a', agAvec({ notion_id: '' }))],
    ['élément d\'état : notion_id vide', avec('e', etatAvec({ notion_id: '' }))],
    ['entrée d\'agrégation INCONNUE mal formée (palier nX)', avec('a', { ...ok.a, entrees: [...ok.a.entrees, { ...ok.a.entrees[0], notion_id: 'maths.inconnue', palier: 'nX' }] })],
    ['entrée d\'agrégation INCONNUE en double', avec('a', { ...ok.a, entrees: [...ok.a.entrees, ...agregation({ 'maths.inconnue|nI': '2026-w48' }).entrees, ...agregation({ 'maths.inconnue|nI': '2026-w48' }).entrees] })],
    ['élément d\'état INCONNU mal formé (intervalle 3)', avec('e', { ...ok.e, frequences: [...ok.e.frequences, ...etat({ 'maths.retiree|nI': [3, null] }).frequences] })],
    ['élément d\'état INCONNU en double', avec('e', { ...ok.e, frequences: [...ok.e.frequences, ...etat({ 'maths.retiree|nI': [2, null] }).frequences, ...etat({ 'maths.retiree|nI': [2, null] }).frequences] })],
    ['entrée d\'agrégation INCONNUE : occurrence malformée rejetée même hors référentiel', avec('a', { ...ok.a, entrees: [...ok.a.entrees, ...agregation({ 'maths.inconnue|nI': '2026-w5' }).entrees] })],
    ['élément d\'état INCONNU : occurrence malformée rejetée même hors référentiel', avec('e', { ...ok.e, frequences: [...ok.e.frequences, ...etat({ 'maths.retiree|nI': [2, 'w48'] }).frequences] })],
    ['occurrence d\'état non conforme', avec('e', etatAvec({ occurrence_prise_en_compte: 'w48' }))],
    ['élément d\'état en double', avec('e', { ...ok.e, frequences: [ok.e.frequences[0], ok.e.frequences[0]] })],
  ];
  for (const [nom, entrees] of cas) {
    test(`${nom} -> TypeError`, () => {
      if (entrees === null) assert.throws(() => frequencer(), TypeError);
      else assert.throws(() => run(entrees), TypeError);
    });
  }
});
