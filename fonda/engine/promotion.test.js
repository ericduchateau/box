// Suite de tests — Moteur A, module 4 : promotion nI -> nF / acquisition, par (notion, palier).
// Référence : docs/SPEC-moteur-a.md §4 et §4 bis. Écrite AVANT l'implémentation
// (fonda/engine/promotion.js), conformément à la méthode imposée (AGENTS.md, « tests d'abord »).
// Zéro dépendance : test runner natif Node. Fixtures synthétiques et anonymes.
//
// Contrat testé :
//   promouvoir({ couleurs, agregation, referentiel, etat_precedent }) -> {
//     periode_id,
//     paliers: [ { notion_id, palier, passes_vertes, jalon, occurrence_prise_en_compte } ],
//     ignores: { hors_referentiel, etat_hors_referentiel },
//   }
//   exports : promouvoir, PASSES_JALON (2).
//
// Règles (décisions de l'architecte, 2026-12-04) — même patron que le module 3 (frequence.js) :
//   - Un élément pour CHAQUE (notion, palier) du référentiel ; tri notion_id par unités de code,
//     puis nI avant nF. periode_id = couleurs.periode_id (doit égaler agregation.periode_id).
//   - MÉMOIRE explicite : etat_precedent = SORTIE COMPLÈTE du passage précédent, réinjectée telle
//     quelle ({ periode_id, paliers, ignores } ; null / absent au premier passage). Sans élément
//     d'état : { passes_vertes: 0, jalon: false, occurrence_prise_en_compte: null }. Le periode_id
//     de l'état n'est pas lu : la mémoire traverse les périodes.
//   - Verrou « NOUVELLE OCCURRENCE SERVIE » (identique au module 3) : source "stats_cartes" ET
//     occurrence de l'agrégation (entree.delta.courante.occurrence) STRICTEMENT postérieure à celle
//     déjà prise en compte (ou aucune prise). Les compteurs de l'occurrence ne sont pas lus (une
//     occurrence à 0 carte commune compte).
//   - Sans nouvelle occurrence servie (rejeu, occurrence antérieure, aucune entrée, ou source
//     priorite_initiale sous le seuil) : l'état est REPORTÉ tel quel (passes, jalon, occurrence).
//   - Nouvelle occurrence servie : occurrence_prise_en_compte = occ ; vert -> passes_vertes =
//     min(passes_vertes + 1, PASSES_JALON) ; ambre / rouge -> passes_vertes = 0 ;
//     jalon = jalon précédent OU passes_vertes >= PASSES_JALON.
//   - « Consécutives » = parmi les passes SERVIES : une période sans nouvelle occurrence ne remet
//     pas à 0 ; seule une passe servie non verte le fait.
//   - jalon COLLANT : une fois vrai, il reste vrai (pas de dépromotion). nI : « promu » ;
//     nF : « acquis ». L'application des jalons (programmer le nF, espacement maximal, budget)
//     relève du module 5.
//   - PURE : aucune I/O, aucune horloge, entrées non modifiées ; DÉTERMINISTE octet pour octet,
//     quel que soit l'ordre des couleurs, des entrées d'agrégation, de l'état et des notions.
//   - Entrées de CONFIANCE, fail-fast -> TypeError (seuls les champs lus sont contrôlés ;
//     frequence_base_semaines et priorite_initiale ne sont pas lus) :
//       référentiel : notions non tableau, notion sans id, id en double, paliers hors {nI, nF},
//         vides, creux ou en double ;
//       couleurs : couleurs non tableau, élément non objet, notion_id / palier invalides, couleur
//         hors {gris, vert, ambre, rouge}, source hors {stats_cartes, priorite_initiale}, gris avec
//         source stats_cartes, doublon, (notion, palier) hors référentiel, (notion, palier) du
//         référentiel manquant ;
//       agrégation : entrees non tableau, entrée non objet, notion_id / palier invalides,
//         delta.courante.occurrence non conforme à ^\d{4}-w\d{2}$, doublon ; source stats_cartes
//         sans entrée d'agrégation ; periode_id différent de celui des couleurs ;
//       état : non objet, paliers non tableau, élément non objet, notion_id / palier invalides,
//         passes_vertes hors {0, 1, 2} (entier), jalon non booléen strict,
//         occurrence_prise_en_compte ni null ni "AAAA-wSS", doublon ; état IMPOSSIBLE (aucune
//         sortie de ce module ne le produit) : passes_vertes 2 avec jalon false, passes_vertes > 0
//         ou jalon true avec occurrence null.
//     Comptés (et non levés) : entrée d'agrégation BIEN FORMÉE hors référentiel
//     (ignores.hors_referentiel) ; élément d'état BIEN FORMÉ hors référentiel
//     (ignores.etat_hors_referentiel : notion ou palier retiré).
//
// Usage : node --test fonda/engine/promotion.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { promouvoir, PASSES_JALON } = require('./promotion.js');
const { agreger } = require('./agregation.js');
const { colorer } = require('./couleur.js');

// --- Fixtures ---------------------------------------------------------------

const P = 'maths.proportionnalite';
const L = 'fr.lexique';

function notion(id, { paliers = ['nI', 'nF'], priorite = 'ambre' } = {}) {
  return { id, paliers, priorite_initiale: priorite, frequence_base_semaines: 4 };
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

// État : { "id|palier": [passes_vertes, jalon, occurrence] }.
function etat(elements, periode_id = 'P2') {
  return {
    periode_id,
    paliers: Object.entries(elements).map(([k, [passes_vertes, jalon, occurrence_prise_en_compte]]) => {
      const [notion_id, palier] = k.split('|');
      return { notion_id, palier, passes_vertes, jalon, occurrence_prise_en_compte };
    }),
    ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 },
  };
}

// Cohérence des fixtures avec le module 2 (comme au module 3) : l'entrée d'agrégation reprend le
// taux de la couleur statistique ; sous le seuil, 24 réponses et seuil non atteint. Copie : les
// entrées (éventuellement gelées) ne sont jamais modifiées.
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
  promouvoir({ couleurs: c, agregation: aligner(c, a), referentiel: ref, etat_precedent: e });

function f(r, notion_id = P, palier = 'nI') {
  return r.paliers.find((x) => x.notion_id === notion_id && x.palier === palier);
}

const VERT = ['vert', 'stats_cartes'];
const AMBRE = ['ambre', 'stats_cartes'];
const ROUGE = ['rouge', 'stats_cartes'];

// Une passe sur (P, nI) : couleur statistique + occurrence, depuis l'état [passes, jalon, prise].
function passe(couleurStat, occurrence, prec, cle = `${P}|nI`) {
  const e = prec ? etat({ [cle]: prec }) : undefined;
  return f(run({ c: couleurs({ [cle]: couleurStat }), a: agregation({ [cle]: occurrence }), e }), ...cle.split('|'));
}

const el = (passes_vertes, jalon, occurrence_prise_en_compte, notion_id = P, palier = 'nI') =>
  ({ notion_id, palier, passes_vertes, jalon, occurrence_prise_en_compte });

function geler(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) geler(v); }
  return o;
}

// --- Cadre --------------------------------------------------------------------

describe('promotion — cadre', () => {
  test('PASSES_JALON exporté = 2', () => {
    assert.equal(PASSES_JALON, 2);
  });

  test('premier passage sans données : 0 passe, jalon false, occurrence null ; tri notion_id puis nI/nF', () => {
    assert.deepEqual(run(), {
      periode_id: 'P2',
      paliers: [el(0, false, null, L, 'nI'), el(0, false, null, L, 'nF'), el(0, false, null, P, 'nI'), el(0, false, null, P, 'nF')],
      ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 },
    });
  });

  test('etat_precedent null ou absent : même résultat', () => {
    assert.equal(JSON.stringify(run({ e: null })), JSON.stringify(run()));
  });

  test('forme : clés exactes, dans cet ordre', () => {
    const r = run();
    assert.deepEqual(Object.keys(r), ['periode_id', 'paliers', 'ignores']);
    assert.deepEqual(Object.keys(r.ignores), ['hors_referentiel', 'etat_hors_referentiel']);
    assert.deepEqual(Object.keys(r.paliers[0]), ['notion_id', 'palier', 'passes_vertes', 'jalon', 'occurrence_prise_en_compte']);
  });

  test('pureté : entrées gelées acceptées et inchangées ; aucune horloge', () => {
    const entrees = { c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: structuredClone(REF), e: etat({ [`${P}|nI`]: [1, false, '2026-w45'] }) };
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
    const c = couleurs({ [`${P}|nI`]: VERT, [`${L}|nF`]: ROUGE });
    const a = agregation({ [`${P}|nI`]: '2026-w48', [`${L}|nF`]: '2026-w48', 'maths.inconnue|nI': '2026-w48' });
    const e = etat({ [`${P}|nI`]: [1, false, '2026-w45'], [`${L}|nF`]: [2, true, '2026-w45'], 'maths.retiree|nI': [0, false, null] });
    const ref = structuredClone(REF); // copie locale : REF partagé jamais gelé
    const entrees = { couleurs: c, agregation: a, referentiel: ref, etat_precedent: e };
    const avant = JSON.stringify(entrees);
    geler(entrees);
    assert.ok(Object.isFrozen(a.entrees[0].delta.courante) && Object.isFrozen(ref.notions[0].paliers) && Object.isFrozen(e.paliers[0]));
    const r = promouvoir(entrees);
    assert.equal(JSON.stringify(entrees), avant);
    assert.deepEqual(f(r, P, 'nI'), el(2, true, '2026-w48'));
    assert.deepEqual(f(r, L, 'nF'), el(0, true, '2026-w48', L, 'nF'));
    assert.deepEqual(r.ignores, { hors_referentiel: 1, etat_hors_referentiel: 1 });
  });

  test('déterminisme octet pour octet : ordre des couleurs, des entrées, de l\'état et des notions indifférent', () => {
    const c = couleurs({ [`${P}|nI`]: VERT, [`${L}|nI`]: ROUGE });
    const a = agregation({ [`${P}|nI`]: '2026-w48', [`${L}|nI`]: '2026-w47', 'maths.inconnue|nI': '2026-w48' });
    const e = etat({ [`${P}|nI`]: [1, false, '2026-w45'], [`${L}|nI`]: [2, true, '2026-w44'], [`${P}|nF`]: [1, false, '2026-w40'] });
    const ref = JSON.stringify(run({ c, a, e }));
    const inv = (o, k) => ({ ...o, [k]: [...o[k]].reverse() });
    assert.equal(JSON.stringify(run({ c: inv(c, 'couleurs'), a: inv(a, 'entrees'), e: inv(e, 'paliers') })), ref);
    assert.equal(JSON.stringify(run({ c, a, e, ref: { notions: [...REF.notions].reverse() } })), ref);
  });

  test('tri notion_id par unités de code, pas localeCompare : \'maths.Z\' avant \'maths.a\'', () => {
    const refZ = { notions: [notion('maths.a'), notion('maths.Z')] };
    assert.deepEqual([...new Set(run({ c: couleurs({}, refZ), ref: refZ }).paliers.map((x) => x.notion_id))], ['maths.Z', 'maths.a']);
  });

  test('ordre des paliers : référentiel en [\'nF\', \'nI\'] -> sortie nI puis nF', () => {
    const refFI = { notions: [notion(P, { paliers: ['nF', 'nI'] })] };
    assert.deepEqual(run({ c: couleurs({}, refFI), ref: refFI }).paliers.map((x) => x.palier), ['nI', 'nF']);
  });

  test('periode_id : passe-plat des couleurs', () => {
    assert.equal(run({ c: couleurs({}, REF, 'P3'), a: agregation({}, 'P3') }).periode_id, 'P3');
  });

  test('champs non lus du référentiel (frequence_base_semaines, priorite_initiale) : absents ou quelconques, acceptés', () => {
    const refMin = { notions: [{ id: P, paliers: ['nI', 'nF'] }, { id: L, paliers: ['nI', 'nF'], frequence_base_semaines: 3, priorite_initiale: 'trou' }] };
    assert.equal(run({ ref: refMin }).paliers.length, 4);
  });
});

// --- Mécanique des passes -------------------------------------------------------

describe('promotion — passes vertes et jalon', () => {
  test('vert, nouvelle occurrence, sans état : 1 passe, jalon false, occurrence retenue', () => {
    assert.deepEqual(passe(VERT, '2026-w48'), el(1, false, '2026-w48'));
  });

  test('deux passes vertes consécutives : jalon true à la DEUXIÈME', () => {
    const s1 = run({ c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w47' }) });
    assert.deepEqual(f(s1), el(1, false, '2026-w47'));
    const s2 = run({ c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w48' }), e: s1 });
    assert.deepEqual(f(s2), el(2, true, '2026-w48'));
  });

  test('troisième passe verte : passes plafonnées à 2, jalon reste true', () => {
    assert.deepEqual(passe(VERT, '2026-w49', [2, true, '2026-w48']), el(2, true, '2026-w49'));
  });

  test('passe ambre servie : passes à 0', () => {
    assert.deepEqual(passe(AMBRE, '2026-w48', [1, false, '2026-w47']), el(0, false, '2026-w48'));
  });

  test('passe rouge servie : passes à 0', () => {
    assert.deepEqual(passe(ROUGE, '2026-w48', [1, false, '2026-w47']), el(0, false, '2026-w48'));
  });

  test('vert, ambre, vert (trois passes servies) : pas de jalon, la passe non verte casse la série', () => {
    const s1 = passe(VERT, '2026-w47');
    const s2 = passe(AMBRE, '2026-w48', [s1.passes_vertes, s1.jalon, s1.occurrence_prise_en_compte]);
    assert.deepEqual(s2, el(0, false, '2026-w48'));
    assert.deepEqual(passe(VERT, '2026-w49', [s2.passes_vertes, s2.jalon, s2.occurrence_prise_en_compte]), el(1, false, '2026-w49'));
  });

  test('jalon COLLANT : jalon true puis passe rouge -> passes 0, jalon RESTE true ; puis vert -> 1, true', () => {
    const s1 = passe(ROUGE, '2026-w49', [2, true, '2026-w48']);
    assert.deepEqual(s1, el(0, true, '2026-w49'));
    assert.deepEqual(passe(VERT, '2026-w50', [s1.passes_vertes, s1.jalon, s1.occurrence_prise_en_compte]), el(1, true, '2026-w50'));
  });

  test('jalon COLLANT sur ambre (nI promu comme nF acquis) : passe ambre depuis [2, true] -> passes 0, jalon RESTE true', () => {
    for (const palier of ['nI', 'nF']) {
      assert.deepEqual(passe(AMBRE, '2026-w49', [2, true, '2026-w48'], `${P}|${palier}`), el(0, true, '2026-w49', P, palier), palier);
    }
  });

  test('trou de service (aucune entrée, couleur de diagnostic) : report, puis vert -> jalon true', () => {
    const s1 = run({ c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w47' }) });
    const s2 = run({ e: s1 }); // période sans occurrence : couleurs de diagnostic, aucune entrée
    assert.deepEqual(f(s2), el(1, false, '2026-w47'));
    const s3 = run({ c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w50' }), e: s2 });
    assert.deepEqual(f(s3), el(2, true, '2026-w50'));
  });

  test('trou de service (statistiques présentes, mais occurrence déjà prise) : report, puis vert -> jalon true', () => {
    assert.deepEqual(passe(VERT, '2026-w47', [1, false, '2026-w47']), el(1, false, '2026-w47'));
    assert.deepEqual(passe(ROUGE, '2026-w47', [1, false, '2026-w47']), el(1, false, '2026-w47'));
    assert.deepEqual(passe(VERT, '2026-w50', [1, false, '2026-w47']), el(2, true, '2026-w50'));
  });

  test('rejouer le cron la même semaine (sortie réinjectée comme état) : idempotent', () => {
    const c = couleurs({ [`${P}|nI`]: VERT, [`${L}|nF`]: ROUGE });
    const a = agregation({ [`${P}|nI`]: '2026-w48', [`${L}|nF`]: '2026-w48' });
    // Hors plafond (nI : 0 -> 1) : un rejeu compté à tort donnerait 2 et jalon true.
    const s1 = run({ c, a, e: etat({ [`${P}|nI`]: [0, false, '2026-w47'], [`${L}|nF`]: [2, true, '2026-w47'] }) });
    assert.deepEqual(f(s1), el(1, false, '2026-w48'));
    assert.deepEqual(run({ c, a, e: s1 }), s1);
  });

  test('occurrence ANTÉRIEURE à celle prise en compte : aucune passe, état reporté', () => {
    assert.deepEqual(passe(VERT, '2026-w45', [1, false, '2026-w47']), el(1, false, '2026-w47'));
  });

  test('ordre des occurrences : année puis semaine (2026-w52 < 2027-w01)', () => {
    assert.deepEqual(passe(VERT, '2027-w01', [1, false, '2026-w52']), el(2, true, '2027-w01'));
  });

  test('sous le seuil (source priorite_initiale, couleur vert) avec occurrence : aucune passe, occurrence NON retenue', () => {
    assert.deepEqual(passe(['vert', 'priorite_initiale'], '2026-w48', [1, false, '2026-w47']), el(1, false, '2026-w47'));
    assert.deepEqual(passe(['vert', 'priorite_initiale'], '2026-w48'), el(0, false, null));
  });

  test('sous le seuil, couleur rouge PUIS ambre (source priorite_initiale) avec occurrence, nI et nF : les 3 champs reportés', () => {
    for (const palier of ['nI', 'nF']) {
      const cle = `${P}|${palier}`;
      for (const couleur of ['rouge', 'ambre']) {
        assert.deepEqual(passe([couleur, 'priorite_initiale'], '2026-w48', [1, false, '2026-w47'], cle), el(1, false, '2026-w47', P, palier), `${palier} ${couleur}`);
        assert.deepEqual(passe([couleur, 'priorite_initiale'], '2026-w48', [2, true, '2026-w47'], cle), el(2, true, '2026-w47', P, palier), `${palier} ${couleur}`);
      }
    }
  });

  test('occurrence servie à 0 carte commune (n_reponses 0, taux null) : compte quand même', () => {
    const a = agregation({ [`${P}|nI`]: '2026-w48' });
    const entrees = a.entrees.map((x) => ({ ...x, delta: { ...x.delta, courante: { ...x.delta.courante, n_reponses: 0, taux: null } } }));
    const c = couleurs({ [`${P}|nI`]: VERT });
    const r = promouvoir({ couleurs: c, agregation: { ...a, entrees }, referentiel: REF, etat_precedent: etat({ [`${P}|nI`]: [1, false, '2026-w47'] }) });
    assert.deepEqual(f(r), el(2, true, '2026-w48'));
  });

  test('gris (notion sans priorité) : jamais de passe, état reporté', () => {
    const refG = { notions: [{ id: P, paliers: ['nI'] }] };
    const r = run({ c: couleurs({}, refG), ref: refG, a: agregation({}), e: etat({ [`${P}|nI`]: [1, false, '2026-w47'] }) });
    assert.deepEqual(f(r), el(1, false, '2026-w47'));
  });

  test('nI et nF indépendants, chacun sa mémoire, dans le même appel : nI promu, nF remis à 0', () => {
    const r = run({
      c: couleurs({ [`${P}|nI`]: VERT, [`${P}|nF`]: ROUGE }),
      a: agregation({ [`${P}|nI`]: '2026-w48', [`${P}|nF`]: '2026-w48' }),
      e: etat({ [`${P}|nI`]: [1, false, '2026-w47'], [`${P}|nF`]: [1, false, '2026-w46'] }),
    });
    assert.deepEqual(f(r, P, 'nI'), el(2, true, '2026-w48'));
    assert.deepEqual(f(r, P, 'nF'), el(0, false, '2026-w48', P, 'nF'));
  });

  test('nF acquis par deux passes vertes, nI sans données inchangé', () => {
    const r = run({ c: couleurs({ [`${P}|nF`]: VERT }), a: agregation({ [`${P}|nF`]: '2026-w48' }), e: etat({ [`${P}|nF`]: [1, false, '2026-w46'] }) });
    assert.deepEqual(f(r, P, 'nF'), el(2, true, '2026-w48', P, 'nF'));
    assert.deepEqual(f(r, P, 'nI'), el(0, false, null));
  });

  test('nF acquis DEPUIS ZÉRO : deux occurrences enchaînées sans état initial -> 1/false puis 2/true', () => {
    const s1 = run({ c: couleurs({ [`${P}|nF`]: VERT }), a: agregation({ [`${P}|nF`]: '2026-w47' }) });
    assert.deepEqual(f(s1, P, 'nF'), el(1, false, '2026-w47', P, 'nF'));
    const s2 = run({ c: couleurs({ [`${P}|nF`]: VERT }), a: agregation({ [`${P}|nF`]: '2026-w48' }), e: s1 });
    assert.deepEqual(f(s2, P, 'nF'), el(2, true, '2026-w48', P, 'nF'));
  });

  test('la mémoire traverse les périodes : sortie de P2 relue en P3, occurrence qui avance', () => {
    const s2 = run({ c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w50' }) });
    assert.equal(s2.periode_id, 'P2');
    const s3 = run({ c: couleurs({ [`${P}|nI`]: VERT }, REF, 'P3'), a: agregation({ [`${P}|nI`]: '2027-w02' }, 'P3'), e: s2 });
    assert.equal(s3.periode_id, 'P3');
    assert.deepEqual(f(s3), el(2, true, '2027-w02'));
  });
});

// --- État précédent et hors référentiel -----------------------------------------

describe('promotion — état précédent et hors référentiel', () => {
  test('élément d\'état absent pour une (notion, palier) : valeurs initiales', () => {
    const r = run({ e: etat({ [`${P}|nI`]: [2, true, '2026-w45'] }) });
    assert.deepEqual(f(r, P, 'nI'), el(2, true, '2026-w45'));
    assert.deepEqual(f(r, P, 'nF'), el(0, false, null, P, 'nF'));
  });

  test('élément d\'état d\'une notion retirée du référentiel : ignoré, compté', () => {
    const r = run({ e: etat({ 'maths.retiree|nI': [2, true, '2026-w45'], [`${P}|nI`]: [0, false, null] }) });
    assert.equal(r.ignores.etat_hors_referentiel, 1);
    assert.equal(r.paliers.some((x) => x.notion_id === 'maths.retiree'), false);
  });

  test('élément d\'état d\'un palier retiré : ignoré, compté', () => {
    const refI = { notions: [notion(P, { paliers: ['nI'] })] };
    const r = run({ c: couleurs({}, refI), ref: refI, e: etat({ [`${P}|nF`]: [1, false, '2026-w45'] }) });
    assert.equal(r.ignores.etat_hors_referentiel, 1);
    assert.equal(r.paliers.length, 1);
  });

  test('entrée d\'agrégation hors référentiel : ignorée, comptée', () => {
    const r = run({ a: agregation({ 'maths.inconnue|nI': '2026-w48', [`${L}|nF`]: '2026-w47' }) });
    assert.equal(r.ignores.hors_referentiel, 1);
  });

  test('plusieurs exclusions : compteurs exacts, non plafonnés à 1 (agrégation 3, état 2)', () => {
    const r = run({
      a: agregation({ 'maths.x|nI': '2026-w48', 'maths.x|nF': '2026-w48', 'fr.y|nI': '2026-w47', [`${L}|nF`]: '2026-w47' }),
      e: etat({ 'maths.retiree|nI': [2, true, '2026-w40'], 'fr.retiree|nF': [0, false, null], [`${P}|nI`]: [1, false, '2026-w40'] }),
    });
    assert.deepEqual(r.ignores, { hors_referentiel: 3, etat_hors_referentiel: 2 });
    assert.equal(r.paliers.length, 4);
  });
});

// --- Bout en bout : vraies sorties des modules 1 et 2 ------------------------------

describe('promotion — bout en bout (agreger -> colorer -> promouvoir)', () => {
  const REF_E2E = { notions: [{ id: P, paliers: ['nI', 'nF'], priorite_initiale: 'rouge', frequence_base_semaines: 4 }] };
  const CAL = { periodes: [{ id: 'P2', du: '2026-11-02', au: '2026-12-18' }], semaines: [] };
  // n réponses au défi de la semaine `semaine`, dont `justes` correctes (synthétiques, anonymes).
  const reponses = (semaine, ts, n, justes) => Array.from({ length: n }, (_, i) => ({
    ts, niveau: '4e', defi_id: `defi_2026-w${semaine}_4e_proportionnalite_nI`, notion_id: P, palier: 'nI',
    set_id: 'set_fonda_proportionnalite_nI_02', item_id: 'it01', result: i < justes ? 1 : 0, ctx: 'df', rang_local: 1, dt_jours: 0,
  }));
  const passage = (evenements, etat_precedent) => {
    const ag = agreger({ evenements, calendrier: CAL, aujourdhui: '2026-12-04' });
    return promouvoir({ couleurs: colorer({ agregation: ag, referentiel: REF_E2E }), agregation: ag, referentiel: REF_E2E, etat_precedent });
  };

  test('vert sur deux occurrences successives : 1 passe, puis jalon true ; rejeu inchangé', () => {
    const w48 = reponses(48, '2026-11-24T10:00:00Z', 30, 27);
    const s1 = passage(w48);
    assert.deepEqual(f(s1), el(1, false, '2026-w48'));
    assert.deepEqual(f(s1, P, 'nF'), el(0, false, null, P, 'nF'));
    assert.deepEqual(passage(w48, s1), s1);
    const w49 = [...w48, ...reponses(49, '2026-12-01T10:00:00Z', 30, 27)];
    const s2 = passage(w49, s1);
    assert.deepEqual(f(s2), el(2, true, '2026-w49'));
    assert.deepEqual(passage(w49, s2), s2);
  });

  test('sous le seuil de 25 : aucune passe, occurrence non retenue', () => {
    assert.deepEqual(f(passage(reponses(48, '2026-11-24T10:00:00Z', 24, 24))), el(0, false, null));
  });
});

// --- Fail-fast ---------------------------------------------------------------------

describe('promotion — entrées de confiance : TypeError', () => {
  const ok = { c: couleurs({ [`${P}|nI`]: VERT }), a: agregation({ [`${P}|nI`]: '2026-w48' }), ref: REF, e: etat({ [`${P}|nI`]: [1, false, '2026-w47'] }) };
  const avec = (champ, valeur) => ({ ...ok, [champ]: valeur });
  // Référentiel cohérent avec les couleurs de `ok` : seule la notion P est modifiée, L intacte.
  const refAvec = (modif) => ({ notions: [{ ...REF.notions[0], ...modif }, REF.notions[1]] });
  const couleursAvec = (modif) => ({ ...ok.c, couleurs: ok.c.couleurs.map((x, i) => (i === 0 ? { ...x, ...modif } : x)) });
  const agAvec = (modif) => ({ ...ok.a, entrees: [{ ...ok.a.entrees[0], ...modif }] });
  const etatAvec = (modif) => ({ ...ok.e, paliers: [{ ...ok.e.paliers[0], ...modif }] });
  const etatPlus = (elements) => ({ ...ok.e, paliers: [...ok.e.paliers, ...etat(elements).paliers] });

  test('le jeu de référence est valide, et ses variantes valides de même structure aussi', () => {
    assert.doesNotThrow(() => run(ok));
    assert.doesNotThrow(() => run(avec('e', etatAvec({ passes_vertes: 2, jalon: true }))));
    assert.doesNotThrow(() => run(avec('e', etatAvec({ passes_vertes: 0, jalon: true }))));
    assert.doesNotThrow(() => run(avec('e', etatAvec({ passes_vertes: 0, jalon: false, occurrence_prise_en_compte: null }))));
  });

  const creux = ['nI', 'nF'];
  delete creux[0];

  const cas = [
    ['paramètres absents', null],
    ['référentiel sans notions', avec('ref', {})],
    ['notion sans id', avec('ref', refAvec({ id: '' }))],
    ['notion en double', avec('ref', { notions: [REF.notions[0], REF.notions[0], REF.notions[1]] })],
    ['paliers hors {nI, nF}', avec('ref', refAvec({ paliers: ['n0'] }))],
    ['paliers vides', avec('ref', refAvec({ paliers: [] }))],
    ['paliers creux', avec('ref', refAvec({ paliers: creux }))],
    ['paliers en double', avec('ref', refAvec({ paliers: ['nI', 'nI'] }))],
    ['couleurs absentes', avec('c', {})],
    ['couleur non objet', avec('c', { ...ok.c, couleurs: [null, ...ok.c.couleurs.slice(1)] })],
    ['couleur : notion_id vide', avec('c', couleursAvec({ notion_id: '' }))],
    ['couleur : notion_id non chaîne', avec('c', couleursAvec({ notion_id: 42 }))],
    ['couleur : palier invalide', avec('c', couleursAvec({ palier: 'n0' }))],
    ['couleur hors domaine (trou)', avec('c', couleursAvec({ couleur: 'trou' }))],
    ['source hors domaine', avec('c', couleursAvec({ source: 'devine' }))],
    ['gris avec source stats_cartes', avec('c', couleursAvec({ couleur: 'gris', source: 'stats_cartes' }))],
    ['couleur en double', avec('c', { ...ok.c, couleurs: [...ok.c.couleurs, ok.c.couleurs[0]] })],
    ['couleur hors référentiel', avec('c', { ...ok.c, couleurs: [...ok.c.couleurs, { ...ok.c.couleurs[0], notion_id: 'maths.inconnue' }] })],
    ['couleur manquante pour un (notion, palier) du référentiel', avec('c', { ...ok.c, couleurs: ok.c.couleurs.slice(1) })],
    ['agrégation sans entrees', avec('a', { periode_id: 'P2' })],
    ['entrée d\'agrégation non objet', avec('a', { ...ok.a, entrees: ['x'] })],
    ['entrée d\'agrégation : notion_id vide', avec('a', agAvec({ notion_id: '' }))],
    ['entrée d\'agrégation : palier invalide', avec('a', agAvec({ palier: 'nX' }))],
    ['occurrence non conforme (2026-w5)', avec('a', agAvec({ delta: { courante: { occurrence: '2026-w5' } } }))],
    ['delta.courante absent', avec('a', agAvec({ delta: { courante: null } }))],
    ['entrée d\'agrégation en double', avec('a', { ...ok.a, entrees: [ok.a.entrees[0], ok.a.entrees[0]] })],
    ['entrée d\'agrégation INCONNUE mal formée (palier nX)', avec('a', { ...ok.a, entrees: [...ok.a.entrees, { ...ok.a.entrees[0], notion_id: 'maths.inconnue', palier: 'nX' }] })],
    ['entrée d\'agrégation INCONNUE en double', avec('a', { ...ok.a, entrees: [...ok.a.entrees, ...agregation({ 'maths.inconnue|nI': '2026-w48' }).entrees, ...agregation({ 'maths.inconnue|nI': '2026-w48' }).entrees] })],
    ['entrée d\'agrégation INCONNUE : occurrence malformée rejetée même hors référentiel', avec('a', { ...ok.a, entrees: [...ok.a.entrees, ...agregation({ 'maths.inconnue|nI': '2026-w5' }).entrees] })],
    ['source stats_cartes sans entrée d\'agrégation', avec('a', agregation({}))],
    ['periode_id différent entre couleurs et agrégation', avec('a', agregation({ [`${P}|nI`]: '2026-w48' }, 'P3'))],
    ['état non objet', avec('e', 'x')],
    ['état sans paliers', avec('e', { periode_id: 'P2' })],
    ['état au format du module 3 (frequences)', avec('e', { periode_id: 'P2', frequences: [] })],
    ['élément d\'état non objet', avec('e', { ...ok.e, paliers: [7] })],
    ['élément d\'état : notion_id vide', avec('e', etatAvec({ notion_id: '' }))],
    ['élément d\'état : palier invalide', avec('e', etatAvec({ palier: 'n0' }))],
    ['passes_vertes hors domaine (3)', avec('e', etatAvec({ passes_vertes: 3 }))],
    ['passes_vertes négatif (-1)', avec('e', etatAvec({ passes_vertes: -1 }))],
    ['passes_vertes non entier (1.5)', avec('e', etatAvec({ passes_vertes: 1.5 }))],
    ['passes_vertes en chaîne ("1")', avec('e', etatAvec({ passes_vertes: '1' }))],
    ['passes_vertes absent', avec('e', etatAvec({ passes_vertes: undefined }))],
    ['jalon non booléen ("true")', avec('e', etatAvec({ jalon: 'true' }))],
    ['jalon non booléen (1)', avec('e', etatAvec({ jalon: 1 }))],
    ['jalon absent', avec('e', etatAvec({ jalon: undefined }))],
    ['occurrence d\'état non conforme', avec('e', etatAvec({ occurrence_prise_en_compte: 'w48' }))],
    ['état impossible : passes_vertes 2 avec jalon false', avec('e', etatAvec({ passes_vertes: 2, jalon: false }))],
    ['état impossible : passes_vertes > 0 avec occurrence null', avec('e', etatAvec({ passes_vertes: 1, occurrence_prise_en_compte: null }))],
    ['état impossible : jalon true avec occurrence null', avec('e', etatAvec({ passes_vertes: 0, jalon: true, occurrence_prise_en_compte: null }))],
    ['élément d\'état en double', avec('e', { ...ok.e, paliers: [ok.e.paliers[0], ok.e.paliers[0]] })],
    ['élément d\'état INCONNU mal formé (passes 3)', avec('e', etatPlus({ 'maths.retiree|nI': [3, true, '2026-w40'] }))],
    ['élément d\'état INCONNU : occurrence malformée rejetée même hors référentiel', avec('e', etatPlus({ 'maths.retiree|nI': [1, false, 'w48'] }))],
    ['élément d\'état INCONNU impossible (2, false)', avec('e', etatPlus({ 'maths.retiree|nI': [2, false, '2026-w40'] }))],
    ['élément d\'état INCONNU en double', avec('e', { ...ok.e, paliers: [...ok.e.paliers, ...etat({ 'maths.retiree|nI': [0, false, null] }).paliers, ...etat({ 'maths.retiree|nI': [0, false, null] }).paliers] })],
  ];
  test('notion sans id : rejet par le contrôle du RÉFÉRENTIEL (couleurs alignées sur l\'id invalide), pas par « hors référentiel »', () => {
    for (const id of ['', 42, undefined]) {
      const refId = { notions: [{ ...REF.notions[0], id }, REF.notions[1]] };
      assert.throws(() => run({ ref: refId, c: couleurs({}, refId), a: agregation({}) }), { name: 'TypeError', message: /^referentiel\.notions : .*sans id/ }, String(id));
    }
  });

  for (const [nom, entrees] of cas) {
    test(`${nom} -> TypeError`, () => {
      if (entrees === null) assert.throws(() => promouvoir(), TypeError);
      else assert.throws(() => run(entrees), TypeError);
    });
  }
});
