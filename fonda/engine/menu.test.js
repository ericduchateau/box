// Suite de tests — Moteur A, module 5 : composition du menu de la semaine cible.
// Référence : docs/SPEC-moteur-a.md §5 et §5 bis ; PRD §3.3 (budget), §8. Écrite AVANT
// l'implémentation (fonda/engine/menu.js), conformément à la méthode imposée (AGENTS.md,
// « tests d'abord »). Zéro dépendance : test runner natif Node. Fixtures synthétiques et anonymes.
//
// Contrat testé :
//   composer({ frequences, promotions, couleurs, referentiel, calendrier, catalogue, publics? }) -> {
//     periode_id,
//     semaine_cible: { du, au, iso_week, periode_id } | null,
//     menu: [ { bande, entrees: [ { notion_id, matiere, palier, difficulte: { valeur, source }, set_id } ] } ],
//     candidats_trou: [ { notion_id, matiere, palier } ],
//     ignores: { calendrier_hors_referentiel, catalogue_hors_referentiel,
//                non_retenus: [ { notion_id, palier, motif } ],
//                sans_lot_bande: [ { bande, notion_id, palier } ] },   // phase 2, 2026-12-31
//   }
//   exports : composer, INTERVALLE_ACQUISE (8 = plafond de l'échelle du module 3), PERIODES_PLANCHER (2).
//
// Règles (PROPOSITION, à figer par l'architecte) — même patron que les modules 3 et 4 :
//   - Pas d'etat_precedent : le CALENDRIER est la mémoire du service passé. Seules les entrées
//     « publie » comptent comme servies (une entrée « planifie » n'a jamais été jouée).
//   - SEMAINE CIBLE (point 1) : lundi qui suit la DERNIÈRE semaine de calendrier.semaines ; s'il
//     tombe hors de toute période (vacances), lundi de début de la période suivante ; calendrier
//     sans semaine -> début de la première période ; au-delà de la dernière période -> null
//     (menu et candidats_trou vides). Aucune horloge : la cible dérive du calendrier seul.
//   - SEMAINES DE CLASSE : tous les écarts se comptent en lundis compris dans une période
//     [du, au] du calendrier ; les semaines de vacances ne comptent pas.
//   - PALIER COURANT (jalons du module 4) : premier palier de la notion, dans l'ordre nI, nF et à
//     partir de palier_amorce, dont le jalon est faux ; tous vrais -> notion ACQUISE, palier
//     courant = dernier palier (nF), intervalle forcé à INTERVALLE_ACQUISE.
//   - DÛ : jamais servie (au palier courant) -> due ; sinon due si le nombre de semaines de classe
//     dans ]dernière servie, cible] >= intervalle_semaines (module 3) du palier courant.
//   - FICHE : due ET au moins un lot du catalogue pour (notion, palier courant) ; sinon
//     candidats_trou (pour le module 6), motif « sans_fiche ». set_id : celui de la dernière
//     semaine servie s'il est encore au catalogue (continuité des cartes communes du Δ, §3),
//     sinon le plus grand par unités de code.
//   - PLANCHER (point 2) : échéance = k-ième semaine de classe après la dernière servie
//     (k = intervalle ; jamais servie -> depuis le début du calendrier). Différée = semaines du
//     calendrier >= échéance ayant au moins une entrée publiée ; plancher si ces semaines
//     couvrent >= PERIODES_PLANCHER périodes distinctes. Une notion acquise n'a jamais le plancher.
//   - ACQUISE (point 3) : intervalle 8, et ne prend la place que si aucune notion NON acquise de
//     la matière n'est programmable (libération de budget).
//   - PRIORITÉ, par matière, 1 retenue : plancher -> non acquise -> couleur du palier courant
//     (rouge > ambre > vert > gris) -> priorite_initiale (rouge > ambre > vert > absente) ->
//     retard (semaines de classe au-delà de l'intervalle ; jamais servie = le plus grand) ->
//     notion_id par unités de code. Les perdantes : motif « priorite_perdue ».
//   - LOT PAR BANDE (phase 2, décision d'Éric du 2026-12-31) : voir « menu — lots par bande ».
//   - MENU : une entrée par matière retenue, même notion et même palier pour chaque bande active (clés de
//     periodes[cible].bandes, triées par unités de code) ; entrées triées par matière (unités de
//     code : français, maths). Période cible sans bande : menu vide, motif « aucune_bande ».
//   - ignores.non_retenus : une ligne par notion non retenue (pas_due, sans_fiche,
//     priorite_perdue, aucune_bande), triée par notion_id.
//   - PURE : aucune I/O, aucune horloge (dates en arithmétique entière), entrées non modifiées ;
//     DÉTERMINISTE quel que soit l'ordre des notions, des sorties amont, des lots et des entrées.
//   - Entrées de CONFIANCE, fail-fast -> TypeError (seuls les champs lus sont contrôlés) :
//       référentiel : notions non tableau, notion sans id, id en double, paliers invalides,
//         matiere hors {français, maths}, palier_amorce absent des paliers, priorite_initiale
//         présente hors {rouge, ambre, vert} ;
//       fréquences / promotions / couleurs : liste non tableau, élément non objet, notion_id /
//         palier invalides, doublon, (notion, palier) hors référentiel ou manquant ;
//         intervalle_semaines hors {1, 2, 4, 6, 8} ; jalon non booléen ; couleur hors {gris,
//         vert, ambre, rouge} ; source hors domaine ; gris avec source stats_cartes ;
//         periode_id différents entre les trois ;
//       calendrier : periodes non tableau ou vide, période sans id ou en double, date invalide,
//         début non lundi, fin avant début, fin autre qu'un vendredi (période tronquée),
//         bandes non objet, périodes non triées ou chevauchantes ;
//         semaines non tableau, semaine non objet, lundi invalide ou hors de sa période,
//         periode_id inconnu, semaines non triées ou en double ; entrees non tableau, entrée non
//         objet, notion_id / palier invalides, statut hors {publie, planifie}, publie sans set_id ;
//       catalogue : lots non tableau, lot non objet, notion_id / palier invalides, set_id
//         invalide ou en double.
//     Comptés (et non levés) : entrée de calendrier bien formée hors référentiel
//     (ignores.calendrier_hors_referentiel), lot bien formé hors référentiel
//     (ignores.catalogue_hors_referentiel).
//
// Usage : node --test fonda/engine/menu.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { composer, INTERVALLE_ACQUISE, PERIODES_PLANCHER } = require('./menu.js');
const { ECHELLE } = require('./frequence.js');

// --- Fixtures ---------------------------------------------------------------

const G = 'maths.grandeurs-mesures';
const R = 'maths.resolution-problemes';
const P = 'maths.proportionnalite';
const C = 'fr.comprendre-consigne';
const L = 'fr.lexique';

function notion(id, priorite, { matiere = id.startsWith('fr.') ? 'français' : 'maths', amorce = 'nI', paliers = ['nI', 'nF'] } = {}) {
  const n = { id, matiere, paliers, palier_amorce: amorce, frequence_base_semaines: 4 };
  if (priorite) n.priorite_initiale = priorite;
  return n;
}

const NOTIONS = { [G]: notion(G, 'rouge'), [R]: notion(R, 'rouge'), [P]: notion(P, 'ambre'), [C]: notion(C, 'rouge'), [L]: notion(L, 'vert') };
const REF = { notions: Object.values(NOTIONS) };
const refDe = (...ids) => ({ notions: ids.map((id) => (typeof id === 'string' ? NOTIONS[id] : id)) });

const cles = (ref) => ref.notions.flatMap((n) => n.paliers.map((p) => [n.id, p]));
const slug = (id) => id.split('.')[1];
const lot = (id, palier, nn = '01') => `set_fonda_${slug(id)}_${palier}_${nn}`;

// Sorties amont (formes réelles des modules 2, 3, 4), surcharges { "id|palier": valeur }.
function frequences(s = {}, ref = REF, periode_id = 'P2') {
  return { periode_id, frequences: cles(ref).map(([n, p]) => ({ notion_id: n, palier: p, intervalle_semaines: s[`${n}|${p}`] || 4, mouvement: 'initial', occurrence_prise_en_compte: null })), ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 } };
}
function promotions(s = {}, ref = REF, periode_id = 'P2') {
  return {
    periode_id,
    paliers: cles(ref).map(([n, p]) => {
      const jalon = s[`${n}|${p}`] === true;
      return { notion_id: n, palier: p, passes_vertes: jalon ? 2 : 0, jalon, occurrence_prise_en_compte: jalon ? '2026-w48' : null };
    }),
    ignores: { hors_referentiel: 0, etat_hors_referentiel: 0 },
  };
}
function couleurs(s = {}, ref = REF, periode_id = 'P2') {
  return {
    periode_id,
    couleurs: ref.notions.flatMap((n) => n.paliers.map((p) => {
      const [couleur, source] = s[`${n.id}|${p}`] || [n.priorite_initiale || 'gris', 'priorite_initiale'];
      const stats = source === 'stats_cartes';
      return { notion_id: n.id, palier: p, couleur, source, taux_periode: stats ? { rouge: 0.3, ambre: 0.6, vert: 0.9 }[couleur] : null, seuil_atteint: stats };
    })),
    ignores: { hors_referentiel: 0 },
  };
}
// Catalogue : un lot _01 par (notion, palier) du référentiel, sauf liste explicite de clés "id|palier" ou de set_id.
function catalogue(liste = null, ref = REF) {
  const ids = liste === null ? cles(ref).map(([n, p]) => lot(n, p)) : liste.map((x) => (x.includes('|') ? lot(...x.split('|')) : x));
  return {
    schema: 'catalogue-fonda/v1',
    lots: ids.map((set_id) => {
      const m = /^set_fonda_(.+)_(nI|nF)_\d{2}$/.exec(set_id);
      const n = Object.keys(NOTIONS).find((id) => slug(id) === m[1]) || `maths.${m[1]}`;
      return { set_id, notion_id: n, palier: m[2], fichier: `lots/${set_id}.json`, item_ids: ['it01'] };
    }),
  };
}

const bandes = (...b) => Object.fromEntries(b.map((x) => [x, { genere: false, bilan: '', justification: '' }]));
const PERIODES = [
  { id: 'P2', libelle: 'Toussaint → Noël', du: '2026-11-02', au: '2026-12-18', bandes: bandes('c4-milieu') },
  { id: 'P3', libelle: 'Noël → hiver', du: '2027-01-04', au: '2027-02-19', bandes: bandes('c4-milieu', 'c3') },
  { id: 'P4', libelle: 'Hiver → printemps', du: '2027-03-08', au: '2027-04-16', bandes: {} },
];
const periodeDe = (du) => PERIODES.find((p) => p.du <= du && du <= p.au).id;
// Semaine : entrées [id, palier, set_id?, statut?, bande?] ; set_id par défaut = lot _01, statut publie.
function sem(du, entrees = []) {
  return {
    iso_week: 0, du, au: du, periode_id: periodeDe(du),
    entrees: entrees.map(([n, p, set_id = lot(n, p), statut = 'publie', bande = 'c4-milieu']) => {
      const e = { notion_id: n, matiere: n.startsWith('fr.') ? 'français' : 'maths', palier: p, bande, difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, statut };
      if (statut === 'publie') e.set_id = set_id;
      return e;
    }),
  };
}
const calendrier = (semaines = [], periodes = PERIODES) => ({ version: 2, zone: 'B', vacances: [], periodes, semaines });
// Lundis de classe du fixture.
const W = { 45: '2026-11-02', 46: '2026-11-09', 47: '2026-11-16', 48: '2026-11-23', 49: '2026-11-30', 50: '2026-12-07', 51: '2026-12-14', 1: '2027-01-04', 2: '2027-01-11', 3: '2027-01-18' };

function run({ ref = REF, f, p, c, cal = calendrier(), cat, publics } = {}) {
  return composer({
    frequences: f || frequences({}, ref), promotions: p || promotions({}, ref), couleurs: c || couleurs({}, ref),
    referentiel: ref, calendrier: cal, catalogue: cat || catalogue(null, ref), publics,
  });
}

const entrees = (r) => (r.menu.length ? r.menu[0].entrees : []);
const retenue = (r, matiere = 'maths') => { const e = entrees(r).find((x) => x.matiere === matiere); return e ? e.notion_id : null; };
const motif = (r, id) => { const x = r.ignores.non_retenus.find((y) => y.notion_id === id); return x ? x.motif : 'retenue'; };

function geler(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) geler(v); }
  return o;
}

// --- Cadre ------------------------------------------------------------------

describe('menu — cadre', () => {
  test('exports : INTERVALLE_ACQUISE = plafond de l\'échelle du module 3 ; PERIODES_PLANCHER = 2', () => {
    assert.equal(INTERVALLE_ACQUISE, 8);
    assert.equal(INTERVALLE_ACQUISE, ECHELLE[ECHELLE.length - 1]);
    assert.equal(PERIODES_PLANCHER, 2);
  });

  test('forme de la sortie ; periode_id = celui des sorties amont (passe-plat)', () => {
    const r = run({ cal: calendrier([sem(W[45])]) });
    assert.deepEqual(Object.keys(r), ['periode_id', 'semaine_cible', 'menu', 'candidats_trou', 'ignores']);
    assert.equal(r.periode_id, 'P2');
    assert.deepEqual(Object.keys(r.semaine_cible), ['du', 'au', 'iso_week', 'periode_id']);
    assert.deepEqual(Object.keys(r.ignores), ['calendrier_hors_referentiel', 'catalogue_hors_referentiel', 'non_retenus', 'sans_lot_bande']);
    assert.deepEqual(Object.keys(r.menu[0]), ['bande', 'entrees']);
    assert.deepEqual(Object.keys(r.menu[0].entrees[0]), ['notion_id', 'matiere', 'palier', 'difficulte', 'set_id']);
  });

  test('pureté : entrées gelées acceptées et inchangées ; aucune horloge (Date piégée)', () => {
    const args = { ref: REF, f: frequences(), p: promotions(), c: couleurs(), cal: calendrier([sem(W[45], [[G, 'nI'], [C, 'nI']])]), cat: catalogue() };
    const attendu = run(JSON.parse(JSON.stringify(args)));
    geler(args);
    const DateReelle = globalThis.Date;
    globalThis.Date = function DatePiegee() { throw new Error('horloge lue (new Date)'); };
    globalThis.Date.now = () => { throw new Error('horloge lue (Date.now)'); };
    try { assert.deepEqual(run(args), attendu); } finally { globalThis.Date = DateReelle; }
  });

  test('déterminisme : ordre des notions, des sorties amont, des lots et des entrées sans effet', () => {
    const cal = calendrier([sem(W[45], [[G, 'nI'], [C, 'nI']]), sem(W[46], [[R, 'nI'], [L, 'nI']])]);
    const base = run({ cal });
    const inv = (o, champ) => ({ ...o, [champ]: [...o[champ]].reverse() });
    const calInv = { ...cal, semaines: cal.semaines.map((s) => inv(s, 'entrees')) };
    const refInv = inv(REF, 'notions');
    assert.deepEqual(run({ ref: refInv, f: inv(frequences(), 'frequences'), p: inv(promotions(), 'paliers'), c: inv(couleurs(), 'couleurs'), cal: calInv, cat: inv(catalogue(), 'lots') }), base);
  });
});

// --- Semaine cible (point 1) ------------------------------------------------

describe('menu — semaine cible', () => {
  const cible = (semaines, periodes) => run({ cal: calendrier(semaines, periodes) }).semaine_cible;

  test('calendrier sans semaine : début de la première période', () => {
    assert.deepEqual(cible([]), { du: '2026-11-02', au: '2026-11-06', iso_week: 45, periode_id: 'P2' });
  });

  test('lundi qui suit la dernière semaine du calendrier, dans la même période', () => {
    assert.deepEqual(cible([sem(W[45]), sem(W[48])]), { du: '2026-11-30', au: '2026-12-04', iso_week: 49, periode_id: 'P2' });
  });

  test('après la dernière semaine avant les vacances : début de la période suivante (vacances sautées)', () => {
    assert.deepEqual(cible([sem(W[51])]), { du: '2027-01-04', au: '2027-01-08', iso_week: 1, periode_id: 'P3' });
  });

  test('semaine ISO : 2026 compte 53 semaines, passage d\'année', () => {
    const per = [{ id: 'P9', du: '2026-12-21', au: '2027-01-15', bandes: bandes('c3') }];
    assert.deepEqual(cible([], per), { du: '2026-12-21', au: '2026-12-25', iso_week: 52, periode_id: 'P9' });
    const s = (du) => ({ du, periode_id: 'P9', entrees: [] });
    assert.deepEqual(cible([s('2026-12-21')], per), { du: '2026-12-28', au: '2027-01-01', iso_week: 53, periode_id: 'P9' });
    assert.deepEqual(cible([s('2026-12-28')], per), { du: '2027-01-04', au: '2027-01-08', iso_week: 1, periode_id: 'P9' });
    // Semaine 1 commençant en décembre : l'année ISO est celle du jeudi, pas du lundi.
    const per24 = [{ id: 'P9', du: '2024-12-23', au: '2025-01-10', bandes: bandes('c3') }];
    assert.deepEqual(cible([s('2024-12-23')], per24), { du: '2024-12-30', au: '2025-01-03', iso_week: 1, periode_id: 'P9' });
  });

  test('au-delà de la dernière période : semaine_cible null, menu et candidats_trou vides', () => {
    const r = run({ cal: calendrier([{ du: '2027-04-12', periode_id: 'P4', entrees: [] }]), cat: catalogue([]) });
    assert.equal(r.semaine_cible, null);
    assert.deepEqual(r.menu, []);
    assert.deepEqual(r.candidats_trou, []);
    assert.deepEqual(r.ignores.non_retenus, []);
  });

  test('période cible sans bande active : menu vide, notions programmables « aucune_bande », trous quand même signalés', () => {
    const r = run({ cal: calendrier([{ du: '2027-02-15', periode_id: 'P3', entrees: [] }]), cat: catalogue([`${G}|nI`, `${C}|nI`]) });
    assert.equal(r.semaine_cible.periode_id, 'P4');
    assert.deepEqual(r.menu, []);
    assert.equal(motif(r, G), 'aucune_bande');
    assert.equal(motif(r, C), 'aucune_bande');
    assert.equal(motif(r, R), 'sans_fiche');
    assert.deepEqual(r.candidats_trou.map((x) => x.notion_id), [L, P, R]);
  });

  test('période cible sans bande active : TOUTES les notions programmables d\'une matière portent « aucune_bande »', () => {
    const r = run({ cal: calendrier([{ du: '2027-02-15', periode_id: 'P3', entrees: [] }]), cat: catalogue([`${G}|nI`, `${R}|nI`, `${P}|nI`, `${C}|nI`, `${L}|nI`]) });
    assert.deepEqual(r.menu, []);
    assert.deepEqual(r.ignores.non_retenus, [C, L, G, P, R].map((id) => ({ notion_id: id, palier: 'nI', motif: 'aucune_bande' })));
  });
});

// --- Palier courant ------------------------------------------------------------

describe('menu — palier courant (jalons du module 4)', () => {
  const ref = refDe(G);
  const palierRetenu = (p, refX = ref) => entrees(run({ ref: refX, p: promotions(p, refX) }))[0].palier;

  test('nI non promu : palier nI (amorce)', () => {
    assert.equal(palierRetenu({}), 'nI');
  });

  test('nI promu, nF non acquis : palier nF, set_id nF', () => {
    const e = entrees(run({ ref, p: promotions({ [`${G}|nI`]: true }, ref) }))[0];
    assert.deepEqual([e.palier, e.set_id], ['nF', lot(G, 'nF')]);
  });

  test('palier_amorce nF : palier nF même sans jalon nI', () => {
    const refF = refDe(notion(G, 'rouge', { amorce: 'nF' }));
    assert.equal(palierRetenu({}, refF), 'nF');
  });

  test('jalon nF vrai mais nI faux (amorce nI) : le premier palier non jalonné prime -> nI', () => {
    assert.equal(palierRetenu({ [`${G}|nF`]: true }), 'nI');
  });

  test('paliers déclarés en désordre ([\'nF\', \'nI\']) : ordre pédagogique nI puis nF', () => {
    // nI promu : palier courant nF, notion NON acquise -> rivalise avec R (même diagnostic) et gagne au notion_id.
    const refD = refDe(notion(G, 'rouge', { paliers: ['nF', 'nI'] }), R);
    const r = run({ ref: refD, p: promotions({ [`${G}|nI`]: true }, refD) });
    assert.deepEqual([retenue(r), entrees(r)[0].palier], [G, 'nF']);
  });

  test('acquise (nI promu ET nF acquis) : palier nF, intervalle 8 quel que soit le module 3', () => {
    const p = promotions({ [`${G}|nI`]: true, [`${G}|nF`]: true }, ref);
    const f = frequences({ [`${G}|nF`]: 1 }, ref);
    // Servie en nF le 2026-11-02 ; 7 semaines de classe jusqu'au 2026-12-14 -> cible 2026-12-21 hors période -> 2027-01-04 (7e).
    const a7 = run({ ref, p, f, cal: calendrier([sem(W[45], [[G, 'nF']]), sem(W[51])]) });
    assert.equal(a7.semaine_cible.du, W[1]);
    assert.equal(motif(a7, G), 'pas_due');
    const a8 = run({ ref, p, f, cal: calendrier([sem(W[45], [[G, 'nF']]), sem(W[1])]) });
    assert.equal(retenue(a8), G);
    assert.equal(entrees(a8)[0].palier, 'nF');
  });
});

// --- Dû --------------------------------------------------------------------------

describe('menu — notion due (calendrier = mémoire du service)', () => {
  const ref = refDe(G);
  const due = (semaines, f = {}, p = {}) => motif(run({ ref, f: frequences(f, ref), p: promotions(p, ref), cal: calendrier(semaines) }), G) !== 'pas_due';

  test('jamais servie : due', () => {
    assert.equal(due([sem(W[45])]), true);
  });

  test('intervalle 4 : 3 semaines de classe -> pas due ; 4 -> due', () => {
    assert.equal(due([sem(W[45], [[G, 'nI']]), sem(W[47])]), false);
    assert.equal(due([sem(W[45], [[G, 'nI']]), sem(W[48])]), true);
  });

  test('intervalle lu sur le palier COURANT (module 3)', () => {
    const s = [sem(W[45], [[G, 'nI']])];
    assert.equal(due(s, { [`${G}|nI`]: 1 }), true);
    assert.equal(due(s, { [`${G}|nI`]: 2, [`${G}|nF`]: 1 }), false);
  });

  test('les semaines de vacances ne comptent pas', () => {
    // Servie le 2026-12-07 ; cible 2027-01-04 : 2 semaines de classe (12-14, 01-04), 4 semaines civiles.
    const s = [sem(W[50], [[G, 'nI']]), sem(W[51])];
    assert.equal(due(s, { [`${G}|nI`]: 2 }), true);
    assert.equal(due(s, { [`${G}|nI`]: 4 }), false);
  });

  test('une entrée « planifie » ne compte pas comme servie', () => {
    assert.equal(due([sem(W[48], [[G, 'nI', undefined, 'planifie']])]), true);
  });

  test('servie à l\'AUTRE palier : ne compte pas (nF jamais servi -> due)', () => {
    assert.equal(due([sem(W[48], [[G, 'nI']])], {}, { [`${G}|nI`]: true }), true);
  });

  test('servie dans une autre bande : compte (même notion pour toutes les bandes)', () => {
    assert.equal(due([sem(W[48], [[G, 'nI', undefined, 'publie', 'c3']])]), false);
  });

  test('la DERNIÈRE semaine servie fait foi', () => {
    assert.equal(due([sem(W[45], [[G, 'nI']]), sem(W[48], [[G, 'nI']])]), false);
  });

  test('intervalle 6 respecté : 5 semaines de classe -> pas due ; 6 -> due', () => {
    assert.equal(due([sem(W[45], [[G, 'nI']]), sem(W[49])], { [`${G}|nI`]: 6 }), false);
    assert.equal(due([sem(W[45], [[G, 'nI']]), sem(W[50])], { [`${G}|nI`]: 6 }), true);
  });
});

// --- Fiche et trou ----------------------------------------------------------------

describe('menu — fiche publiée et candidats au trou', () => {
  test('due sans lot : candidat au trou, hors menu ; une autre notion de la matière prend la place', () => {
    const ref = refDe(G, R);
    const r = run({ ref, cat: catalogue([`${R}|nI`], ref) });
    assert.deepEqual(r.candidats_trou, [{ notion_id: G, matiere: 'maths', palier: 'nI' }]);
    assert.equal(motif(r, G), 'sans_fiche');
    assert.equal(retenue(r), R);
  });

  test('lot seulement pour l\'autre palier : trou au palier courant', () => {
    const ref = refDe(G);
    const r = run({ ref, p: promotions({ [`${G}|nI`]: true }, ref), cat: catalogue([`${G}|nI`], ref) });
    assert.deepEqual(r.candidats_trou, [{ notion_id: G, matiere: 'maths', palier: 'nF' }]);
    assert.deepEqual(r.menu[0].entrees, []);
  });

  test('pas due et sans lot : ni menu ni trou', () => {
    const ref = refDe(G);
    const r = run({ ref, cal: calendrier([sem(W[48], [[G, 'nI']])]), cat: catalogue([], ref) });
    assert.deepEqual(r.candidats_trou, []);
    assert.equal(motif(r, G), 'pas_due');
  });

  test('candidats_trou triés par notion_id, toutes matières', () => {
    const r = run({ cat: catalogue([]) });
    assert.deepEqual(r.candidats_trou.map((x) => x.notion_id), [C, L, G, P, R]);
  });
});

// --- Priorité ------------------------------------------------------------------------

describe('menu — priorité (1 notion par matière)', () => {
  const ref = refDe(G, R, P, C, L);
  const stats = (couleur) => [couleur, 'stats_cartes'];

  test('une retenue par matière, choisies indépendamment', () => {
    const r = run({ ref });
    assert.deepEqual(entrees(r).map((x) => [x.matiere, x.notion_id]), [['français', C], ['maths', G]]);
    assert.equal(motif(r, R), 'priorite_perdue');
    assert.equal(motif(r, P), 'priorite_perdue');
    assert.equal(motif(r, L), 'priorite_perdue');
  });

  // « maths.alpha » précède toutes les autres par unités de code : elle gagnerait toute égalité.
  test('couleur du palier courant : rouge > ambre > vert > gris', () => {
    const refM = refDe(notion(G, 'rouge'), notion(R, 'rouge'), notion(P, 'rouge'), notion('maths.alpha', 'rouge'));
    const cat = catalogue([`${G}|nI`, `${R}|nI`, `${P}|nI`, 'set_fonda_alpha_nI_01'], refM);
    const ordre = [['gris', 'maths.alpha'], ['vert', P], ['ambre', R], ['rouge', G]];
    let s = {};
    for (const [couleur, id] of ordre) s = { ...s, [`${id}|nI`]: couleur === 'gris' ? ['gris', 'priorite_initiale'] : stats(couleur) };
    for (let i = ordre.length; i > 0; i -= 1) {
      const actives = ordre.slice(0, i);
      const refI = { notions: refM.notions.filter((n) => actives.some(([, id]) => id === n.id)) };
      const catI = { ...cat, lots: cat.lots.filter((l) => actives.some(([, id]) => id === l.notion_id)) };
      assert.equal(retenue(run({ ref: refI, c: couleurs(s, refI), cat: catI })), actives[i - 1][1], actives[i - 1][0]);
    }
  });

  test('à couleur égale : priorite_initiale (rouge > ambre > vert > absente)', () => {
    const refD = refDe(notion(G, 'vert'), notion(R, 'ambre'), notion(P, 'rouge'), notion('maths.alpha', null));
    const s = Object.fromEntries([G, R, P, 'maths.alpha'].map((id) => [`${id}|nI`, stats('ambre')]));
    const cat = catalogue([`${G}|nI`, `${R}|nI`, `${P}|nI`, 'set_fonda_alpha_nI_01'], refD);
    assert.equal(retenue(run({ ref: refD, c: couleurs(s, refD), cat })), P);
    const sansP = { notions: refD.notions.filter((n) => n.id !== P) };
    assert.equal(retenue(run({ ref: sansP, c: couleurs(s, sansP), cat: { ...cat, lots: cat.lots.filter((l) => l.notion_id !== P) } })), R);
    const seuls = { notions: refD.notions.filter((n) => n.id === G || n.id === 'maths.alpha') };
    assert.equal(retenue(run({ ref: seuls, c: couleurs(s, seuls), cat: { ...cat, lots: cat.lots.filter((l) => l.notion_id === G || l.notion_id === 'maths.alpha') } })), G);
  });

  test('à couleur et diagnostic égaux : la plus en retard ; jamais servie = la plus en retard', () => {
    const refR = refDe(G, R);
    // G servie en w45, R en w46, intervalle 1 : à la cible w48, retard G = 2, R = 1.
    const cal = calendrier([sem(W[45], [[G, 'nI']]), sem(W[46], [[R, 'nI']]), sem(W[47])]);
    assert.equal(retenue(run({ ref: refR, f: frequences({ [`${G}|nI`]: 1, [`${R}|nI`]: 1 }, refR), cal })), G);
    const cal2 = calendrier([sem(W[45], [[G, 'nI']]), sem(W[47])]);
    assert.equal(retenue(run({ ref: refR, f: frequences({ [`${G}|nI`]: 1 }, refR), cal: cal2 })), R);
  });

  test('départage : la COULEUR passe avant le diagnostic (critères en conflit)', () => {
    // G : couleur rouge, diagnostic vert ; R : couleur ambre, diagnostic rouge -> G.
    const refC = refDe(notion(G, 'vert'), notion(R, 'rouge'));
    const c = couleurs({ [`${G}|nI`]: stats('rouge'), [`${R}|nI`]: stats('ambre') }, refC);
    assert.equal(retenue(run({ ref: refC, c })), G);
  });

  test('départage : la couleur est celle du palier COURANT, y compris en concurrence', () => {
    // G au palier nF (nI promu) : nI rouge, nF vert ; R nI ambre -> R (une lecture sur nI donnerait G).
    const refN = refDe(G, R);
    const p = promotions({ [`${G}|nI`]: true }, refN);
    const c = couleurs({ [`${G}|nI`]: stats('rouge'), [`${G}|nF`]: stats('vert'), [`${R}|nI`]: stats('ambre') }, refN);
    assert.equal(retenue(run({ ref: refN, p, c })), R);
  });

  test('départage : le DIAGNOSTIC passe avant le retard (critères en conflit)', () => {
    // Même couleur (ambre). Cible w48, intervalle 1 : G diagnostic vert, servie w45 (retard 2) ;
    // R diagnostic rouge, servie w46 (retard 1) -> R (le retard, ou l'ordre des notion_id, donnerait G).
    const refD = refDe(notion(G, 'vert'), notion(R, 'rouge'));
    const c = couleurs({ [`${G}|nI`]: stats('ambre'), [`${R}|nI`]: stats('ambre') }, refD);
    const cal = calendrier([sem(W[45], [[G, 'nI']]), sem(W[46], [[R, 'nI']]), sem(W[47])]);
    assert.equal(retenue(run({ ref: refD, c, f: frequences({ [`${G}|nI`]: 1, [`${R}|nI`]: 1 }, refD), cal })), R);
  });

  test('départage : le retard l\'emporte sur l\'ordre des notion_id', () => {
    // Cible w48, intervalle 1 : G servie en w46 (retard 1), R en w45 (retard 2) -> R.
    const refR = refDe(G, R);
    const cal = calendrier([sem(W[45], [[R, 'nI']]), sem(W[46], [[G, 'nI']]), sem(W[47])]);
    assert.equal(retenue(run({ ref: refR, f: frequences({ [`${G}|nI`]: 1, [`${R}|nI`]: 1 }, refR), cal })), R);
  });

  test('départage : retard = écart DIMINUÉ de l\'intervalle', () => {
    // Cible w50. G : servie w45, intervalle 4 -> écart 5, retard 1. R : servie w47, intervalle 1 -> écart 3, retard 2 -> R.
    const refR = refDe(G, R);
    const cal = calendrier([sem(W[45], [[G, 'nI']]), sem(W[47], [[R, 'nI']]), sem(W[49])]);
    assert.equal(retenue(run({ ref: refR, f: frequences({ [`${G}|nI`]: 4, [`${R}|nI`]: 1 }, refR), cal })), R);
  });

  test('égalité complète : notion_id par unités de code', () => {
    const refE = refDe(R, G);
    assert.equal(retenue(run({ ref: refE })), G);
  });

  test('unités de code, pas localeCompare : \'maths.Zeta\' avant \'maths.alpha\' (retenue, trous, non retenus)', () => {
    const refZ = refDe(notion('maths.alpha', 'rouge'), notion('maths.Zeta', 'rouge'), notion('maths.beta', 'rouge'), notion('maths.Ypsi', 'rouge'));
    const r = run({ ref: refZ, cat: catalogue(['set_fonda_alpha_nI_01', 'set_fonda_Zeta_nI_01'], refZ) });
    assert.equal(retenue(r), 'maths.Zeta');
    assert.deepEqual(r.candidats_trou.map((x) => x.notion_id), ['maths.Ypsi', 'maths.beta']);
    assert.deepEqual(r.ignores.non_retenus.map((x) => x.notion_id), ['maths.Ypsi', 'maths.alpha', 'maths.beta']);
  });

  test('notion acquise : ne prend la place qu\'à défaut de notion non acquise programmable', () => {
    const refA = refDe(G, P);
    const p = promotions({ [`${G}|nI`]: true, [`${G}|nF`]: true }, refA);
    const c = couleurs({ [`${G}|nF`]: stats('rouge'), [`${P}|nI`]: stats('vert') }, refA);
    assert.equal(retenue(run({ ref: refA, p, c })), P);
    assert.equal(retenue(run({ ref: refA, p, c, cat: catalogue([`${G}|nF`], refA) })), G);
  });
});

// --- Plancher de couverture (point 2) ------------------------------------------------------

describe('menu — plancher de couverture', () => {
  const ref = refDe(G, R, C);
  // G vert (stats), jamais servie ; R rouge (stats), servie en dernier, intervalle 1 ; C sert de témoin d'activité.
  const c = couleurs({ [`${G}|nI`]: ['vert', 'stats_cartes'], [`${R}|nI`]: ['rouge', 'stats_cartes'] }, ref);
  const f = frequences({ [`${R}|nI`]: 1 }, ref);

  test('différée sur 2 périodes servies : remonte devant une notion rouge', () => {
    const cal = calendrier([sem(W[51], [[C, 'nI']]), sem(W[1], [[R, 'nI']])]);
    assert.equal(retenue(run({ ref, c, f, cal })), G);
  });

  test('différée sur 1 seule période : pas de plancher, la rouge passe', () => {
    const cal = calendrier([sem(W[50], [[C, 'nI']]), sem(W[51], [[R, 'nI']])]);
    assert.equal(retenue(run({ ref, c, f, cal })), R);
  });

  test('semaine sans entrée publiée : ne compte pas comme période servie', () => {
    // w51 (P2) sans entrée publiée : seule P3 compte -> pas de plancher, la rouge passe.
    const cal = calendrier([sem(W[51], [[C, 'nI', undefined, 'planifie']]), sem(W[1], [[R, 'nI']])]);
    assert.equal(retenue(run({ ref, c, f, cal })), R);
  });

  test('différée = à partir de l\'échéance (dernière servie + intervalle), pas avant', () => {
    // G servie en w45, intervalle 4 -> échéance w49 : semaines publiées w49, w51 (P2) et w01 (P3) -> plancher.
    const semaines = [sem(W[45], [[G, 'nI']]), sem(W[49], [[C, 'nI']]), sem(W[51], [[C, 'nI']]), sem(W[1], [[R, 'nI']])];
    assert.equal(retenue(run({ ref, c, f: frequences({ [`${R}|nI`]: 1, [`${G}|nI`]: 4 }, ref), cal: calendrier(semaines) })), G);
    // Intervalle 8 -> échéance = 8e semaine de classe après w45 = w02 : seule P3 est différée -> pas de plancher.
    const semaines8 = [...semaines, sem(W[2], [[R, 'nI']])];
    assert.equal(retenue(run({ ref, c, f: frequences({ [`${R}|nI`]: 1, [`${G}|nI`]: 8 }, ref), cal: calendrier(semaines8) })), R);
  });

  test('échéance INCLUSE : une seule semaine publiée de P2, exactement à l\'échéance, compte', () => {
    // G servie w45, intervalle 4 -> échéance w49 ; w49 (P2) et w01 (P3) publiées -> plancher.
    const semaines = [sem(W[45], [[G, 'nI']]), sem(W[49], [[C, 'nI']]), sem(W[1], [[R, 'nI']])];
    assert.equal(retenue(run({ ref, c, f, cal: calendrier(semaines) })), G);
  });

  test('une notion acquise n\'a jamais le plancher', () => {
    const p = promotions({ [`${G}|nI`]: true, [`${G}|nF`]: true }, ref);
    const cG = couleurs({ [`${G}|nF`]: ['rouge', 'stats_cartes'], [`${R}|nI`]: ['vert', 'stats_cartes'] }, ref);
    const cal = calendrier([sem(W[51], [[C, 'nI']]), sem(W[1], [[R, 'nI']])]);
    assert.equal(retenue(run({ ref, p, c: cG, f, cal })), R);
  });
});

// --- set_id ----------------------------------------------------------------------------

describe('menu — choix du lot', () => {
  const ref = refDe(G);
  const setRetenu = (semaines, lots) => entrees(run({ ref, f: frequences({ [`${G}|nI`]: 1 }, ref), cal: calendrier(semaines), cat: catalogue(lots, ref) }))[0].set_id;
  const [l1, l2, l10] = ['01', '02', '10'].map((nn) => lot(G, 'nI', nn));

  test('jamais servie : le plus grand set_id par unités de code', () => {
    assert.equal(setRetenu([], [l2, l10, l1]), l10);
  });

  test('reprend le lot de la dernière semaine servie s\'il est encore au catalogue (cartes communes du Δ)', () => {
    assert.equal(setRetenu([sem(W[45], [[G, 'nI', l1]])], [l1, l2, l10]), l1);
  });

  test('lot servi retiré du catalogue : le plus grand restant', () => {
    assert.equal(setRetenu([sem(W[45], [[G, 'nI', 'set_fonda_grandeurs-mesures_nI_03']])], [l1, l2]), l2);
  });

  test('lot de la DERNIÈRE semaine servie, pas le plus grand de l\'historique', () => {
    assert.equal(setRetenu([sem(W[45], [[G, 'nI', l2]]), sem(W[46], [[G, 'nI', l1]])], [l1, l2]), l1);
  });

  test('deux lots de la même notion la même semaine (bandes différentes) : le plus grand encore au catalogue', () => {
    const s = (lots) => [sem(W[45], [[G, 'nI', l1, 'publie', 'c3'], [G, 'nI', l2, 'publie', 'c4-milieu']])];
    assert.equal(setRetenu(s(), [l1, l2, l10]), l2);
    assert.equal(setRetenu(s(), [l1, l10]), l1);
  });

  test('deux lots la même semaine, entrées et catalogue en ordre INVERSÉ : toujours le plus grand (pas le dernier rencontré)', () => {
    const s = [sem(W[45], [[G, 'nI', l2, 'publie', 'c4-milieu'], [G, 'nI', l1, 'publie', 'c3']])];
    assert.equal(setRetenu(s, [l10, l2, l1]), l2);
  });
});

// --- Menu ------------------------------------------------------------------------------

describe('menu — forme du menu', () => {
  test('même entrée pour chaque bande active, bandes triées par unités de code, entrées français puis maths', () => {
    const r = run({ cal: calendrier([sem(W[51])]), c: couleurs({ [`${G}|nI`]: ['ambre', 'stats_cartes'] }) });
    assert.deepEqual(r.menu.map((b) => b.bande), ['c3', 'c4-milieu']);
    const attendu = [
      { notion_id: C, matiere: 'français', palier: 'nI', difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, set_id: lot(C, 'nI') },
      { notion_id: R, matiere: 'maths', palier: 'nI', difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, set_id: lot(R, 'nI') },
    ];
    assert.deepEqual(r.menu[0].entrees, attendu);
    assert.deepEqual(r.menu[1].entrees, attendu);
  });

  test('difficulte = couleur du palier COURANT (module 2)', () => {
    const ref = refDe(G);
    const r = run({ ref, p: promotions({ [`${G}|nI`]: true }, ref), c: couleurs({ [`${G}|nI`]: ['vert', 'stats_cartes'], [`${G}|nF`]: ['ambre', 'stats_cartes'] }, ref) });
    assert.deepEqual(entrees(r)[0].difficulte, { valeur: 'ambre', source: 'stats_cartes' });
  });

  test('une seule matière programmable : une seule entrée par bande', () => {
    const r = run({ cat: catalogue([`${G}|nI`]) });
    assert.deepEqual(entrees(r).map((x) => x.notion_id), [G]);
  });

  test('entrées de bandes distinctes : objets distincts (aucun partage de référence)', () => {
    const r = run({ cal: calendrier([sem(W[51])]) });
    assert.notEqual(r.menu[0].entrees[0], r.menu[1].entrees[0]);
    assert.notEqual(r.menu[0].entrees[0].difficulte, r.menu[1].entrees[0].difficulte);
  });
});

// --- Lots par bande (publics.json, phase 2 « lots 6e », décision d'Éric du 2026-12-31) ------
// La NOTION et le PALIER restent communs à toutes les bandes (modèle interniveau, §1) ; seul le
// LOT est choisi par bande : lots refusés à la bande écartés (refusPourBande), lots RÉSERVÉS à la
// bande préférés, puis reprise du lot de la dernière semaine servie s'il reste dans ce choix,
// sinon le plus grand. Aucun lot admissible : la bande n'a pas d'entrée dans cette matière, ligne
// { bande, notion_id, palier } dans ignores.sans_lot_bande. publics absent : règle antérieure.

describe('menu — lots par bande (publics)', () => {
  const ref = refDe(G);
  const [l1, l2, l3, l10] = ['01', '02', '03', '10'].map((nn) => lot(G, 'nI', nn));
  const pub = (reserves = {}, exclus = {}) => ({ schema: 'publics-fonda/v1', note: '', reserves, exclus });
  // Semaine cible = début de P3 (bandes c3 et c4-milieu) après une semaine de P2.
  const runP3 = (lots, publics, semaines = [sem(W[51])]) => run({ ref, f: frequences({ [`${G}|nI`]: 1 }, ref), cal: calendrier(semaines), cat: catalogue(lots, ref), publics });
  const lotDe = (r, bande) => { const b = r.menu.find((x) => x.bande === bande); const e = b && b.entrees.find((x) => x.notion_id === G); return e ? e.set_id : null; };

  test('publics absent : ignores.sans_lot_bande vide, même lot pour toutes les bandes', () => {
    const r = runP3([l1, l2]);
    assert.deepEqual(r.ignores.sans_lot_bande, []);
    assert.deepEqual([lotDe(r, 'c3'), lotDe(r, 'c4-milieu')], [l2, l2]);
  });

  test('publics sans réserve ni exclusion : résultat identique à publics absent', () => {
    for (const semaines of [[sem(W[51])], [sem(W[51], [[G, 'nI', l1]])]]) {
      assert.deepEqual(runP3([l1, l2, l10], pub(), semaines), runP3([l1, l2, l10], undefined, semaines));
    }
  });

  test('lot réservé à c3 : servi à c3 seulement ; les autres bandes prennent le plus grand lot non réservé', () => {
    const r = runP3([l1, l2, l3], pub({ [l3]: ['c3'] }));
    assert.equal(lotDe(r, 'c3'), l3);
    assert.equal(lotDe(r, 'c4-milieu'), l2);
    assert.deepEqual(r.ignores.sans_lot_bande, []);
  });

  test('lot exclu pour c3 : c3 prend le plus grand lot restant', () => {
    const r = runP3([l1, l2], pub({}, { c3: [l2] }));
    assert.equal(lotDe(r, 'c3'), l1);
    assert.equal(lotDe(r, 'c4-milieu'), l2);
  });

  test('lot réservé préféré à la reprise d\'un lot non réservé (bascule vers les lots de la bande)', () => {
    const semaines = [sem(W[51]), sem(W[1], [[G, 'nI', l1, 'publie', 'c3'], [G, 'nI', l1, 'publie', 'c4-milieu']])];
    const r = runP3([l1, l3], pub({ [l3]: ['c3'] }), semaines);
    assert.equal(lotDe(r, 'c3'), l3);
    assert.equal(lotDe(r, 'c4-milieu'), l1);
  });

  test('reprise par bande : chaque bande garde le lot admissible de la dernière semaine servie', () => {
    const semaines = [sem(W[51]), sem(W[1], [[G, 'nI', l3, 'publie', 'c3'], [G, 'nI', l1, 'publie', 'c4-milieu']])];
    const r = runP3([l1, l3, l10], pub({ [l3]: ['c3'] }, { c3: [l1] }), semaines);
    assert.equal(lotDe(r, 'c3'), l3);
    assert.equal(lotDe(r, 'c4-milieu'), l1, 'continuité : pas le plus grand (l10)');
  });

  test('aucun lot admissible pour une bande : pas d\'entrée pour elle, ligne dans sans_lot_bande ; la notion reste retenue', () => {
    const r = runP3([l1, l2], pub({}, { c3: [l1, l2] }));
    assert.equal(lotDe(r, 'c3'), null);
    assert.equal(lotDe(r, 'c4-milieu'), l2);
    assert.deepEqual(r.ignores.sans_lot_bande, [{ bande: 'c3', notion_id: G, palier: 'nI' }]);
    assert.equal(motif(r, G), 'retenue');
    assert.deepEqual(r.candidats_trou, []);
  });

  test('lot réservé à une autre bande seulement : refusé à la bande (sans_lot_bande)', () => {
    const r = runP3([l3], pub({ [l3]: ['c3'] }));
    assert.equal(lotDe(r, 'c3'), l3);
    assert.equal(lotDe(r, 'c4-milieu'), null);
    assert.deepEqual(r.ignores.sans_lot_bande, [{ bande: 'c4-milieu', notion_id: G, palier: 'nI' }]);
  });

  test('sans_lot_bande trié par bande puis notion_id ; l\'autre matière n\'est pas touchée', () => {
    const r = run({ cal: calendrier([sem(W[51])]), publics: pub({}, { c3: [lot(G, 'nI'), lot(C, 'nI')] }) });
    assert.deepEqual(r.ignores.sans_lot_bande, [{ bande: 'c3', notion_id: C, palier: 'nI' }, { bande: 'c3', notion_id: G, palier: 'nI' }]);
    assert.deepEqual(r.menu.find((b) => b.bande === 'c3').entrees, []);
    assert.equal(r.menu.find((b) => b.bande === 'c4-milieu').entrees.length, 2);
  });

  test('déterministe quel que soit l\'ordre des lots, des réserves et des exclusions ; publics non modifié', () => {
    const p1 = geler(pub({ [l3]: ['c3'], [l10]: ['c3'] }, { c3: [l1, l2] }));
    const p2 = pub({ [l10]: ['c3'], [l3]: ['c3'] }, { c3: [l2, l1] });
    const a = runP3([l1, l2, l3, l10], p1);
    assert.deepEqual(runP3([l10, l3, l2, l1], p2), a);
    assert.deepEqual([lotDe(a, 'c3'), lotDe(a, 'c4-milieu')], [l10, l2]);
  });

  test('publics de forme inattendue -> TypeError', () => {
    for (const publics of [null, [], 'x', {}, { reserves: {} }, { exclus: {} }, { reserves: [], exclus: {} }, { reserves: {}, exclus: [] }, { reserves: { [l1]: 'c3' }, exclus: {} }, { reserves: {}, exclus: { c3: l1 } }]) {
      assert.throws(() => runP3([l1], publics), TypeError, JSON.stringify(publics));
    }
  });
});

// --- Ignorés --------------------------------------------------------------------------------

describe('menu — ignorés', () => {
  test('entrée de calendrier et lot bien formés hors référentiel : comptés, sans effet', () => {
    const ref = refDe(G);
    const cal = calendrier([sem(W[45], [['maths.retiree', 'nI'], [G, 'nI']]), sem(W[46], [['maths.retiree', 'nF', undefined, 'planifie']])]);
    const cat = catalogue([`${G}|nI`, 'set_fonda_retiree_nI_01', 'set_fonda_retiree_nF_01'], ref);
    const r = run({ ref, cal, cat });
    assert.equal(r.ignores.calendrier_hors_referentiel, 2);
    assert.equal(r.ignores.catalogue_hors_referentiel, 2);
  });

  test('palier retiré d\'une notion (notion à nI seul) : entrée et lot nF hors référentiel', () => {
    const ref = refDe(notion(G, 'rouge', { paliers: ['nI'] }));
    const r = run({ ref, cal: calendrier([sem(W[45], [[G, 'nF']])]), cat: catalogue([`${G}|nI`, `${G}|nF`], ref) });
    assert.equal(r.ignores.calendrier_hors_referentiel, 1);
    assert.equal(r.ignores.catalogue_hors_referentiel, 1);
  });

  test('non_retenus : une ligne par notion non retenue, au palier courant, triée par notion_id', () => {
    // G perd contre R (ambre < rouge) : son motif est connu après celui de P, la sortie reste triée.
    const r = run({ c: couleurs({ [`${G}|nI`]: ['ambre', 'stats_cartes'] }), cal: calendrier([sem(W[48], [[L, 'nI']])]), cat: catalogue([`${G}|nI`, `${R}|nI`, `${C}|nI`]) });
    assert.deepEqual(r.ignores.non_retenus, [
      { notion_id: L, palier: 'nI', motif: 'pas_due' },
      { notion_id: G, palier: 'nI', motif: 'priorite_perdue' },
      { notion_id: P, palier: 'nI', motif: 'sans_fiche' },
    ]);
  });
});

// --- Fail-fast ---------------------------------------------------------------------

describe('menu — entrées de confiance : TypeError', () => {
  const ok = { ref: REF, f: frequences(), p: promotions(), c: couleurs(), cal: calendrier([sem(W[45], [[G, 'nI']])]), cat: catalogue() };
  const avec = (champ, valeur) => ({ ...ok, [champ]: valeur });
  const refAvec = (modif) => ({ notions: [{ ...REF.notions[0], ...modif }, ...REF.notions.slice(1)] });
  const listeAvec = (o, champ, modif) => ({ ...o, [champ]: o[champ].map((x, i) => (i === 0 ? { ...x, ...modif } : x)) });
  const perAvec = (modif) => ({ ...ok.cal, periodes: ok.cal.periodes.map((x, i) => (i === 0 ? { ...x, ...modif } : x)) });
  const semAvec = (modif) => ({ ...ok.cal, semaines: [{ ...ok.cal.semaines[0], ...modif }] });
  // Référentiel modifié avec sorties amont et catalogue alignés : seul le référentiel est fautif.
  const coherent = (ref) => ({ ...ok, ref, f: frequences({}, ref), p: promotions({}, ref), c: couleurs({}, ref), cat: catalogue(null, ref) });
  const entreeAvec = (modif) => semAvec({ entrees: [{ ...ok.cal.semaines[0].entrees[0], ...modif }] });

  test('le jeu de référence est valide, et ses variantes valides aussi', () => {
    assert.doesNotThrow(() => run(ok));
    assert.doesNotThrow(() => run(avec('ref', refAvec({ priorite_initiale: undefined }))));
    assert.doesNotThrow(() => run(avec('cal', calendrier([]))));
    assert.doesNotThrow(() => run(avec('cal', entreeAvec({ statut: 'planifie', set_id: undefined }))));
  });

  const creux = ['nI', 'nF'];
  delete creux[0];

  const cas = [
    ['paramètres absents', null],
    ['référentiel sans notions', avec('ref', {})],
    ['notion sans id', avec('ref', refAvec({ id: '' }))],
    ['notion en double', avec('ref', { notions: [REF.notions[0], ...REF.notions] })],
    ['paliers hors {nI, nF}', avec('ref', refAvec({ paliers: ['n0'] }))],
    ['paliers vides', avec('ref', refAvec({ paliers: [] }))],
    ['paliers creux', avec('ref', refAvec({ paliers: creux }))],
    ['paliers en double', avec('ref', refAvec({ paliers: ['nI', 'nI'] }))],
    ['matiere hors domaine', avec('ref', refAvec({ matiere: 'histoire' }))],
    ['matiere absente', avec('ref', refAvec({ matiere: undefined }))],
    ['palier_amorce absent', avec('ref', refAvec({ palier_amorce: undefined }))],
    ['palier_amorce en tableau (format v1)', avec('ref', refAvec({ palier_amorce: ['nI'] }))],
    ['palier_amorce hors des paliers de la notion', coherent({ notions: [notion(G, 'rouge', { paliers: ['nI'], amorce: 'nF' }), ...REF.notions.slice(1)] })],
    ['priorite_initiale hors domaine (trou)', avec('ref', refAvec({ priorite_initiale: 'trou' }))],
    ['priorite_initiale gris explicite', avec('ref', refAvec({ priorite_initiale: 'gris' }))],
    ['priorite_initiale clé héritée (toString)', avec('ref', refAvec({ priorite_initiale: 'toString' }))],
    ['fréquences absentes', avec('f', {})],
    ['fréquence non objet', avec('f', { ...ok.f, frequences: [null, ...ok.f.frequences.slice(1)] })],
    ['fréquence : notion_id vide', avec('f', listeAvec(ok.f, 'frequences', { notion_id: '' }))],
    ['fréquence : palier invalide', avec('f', listeAvec(ok.f, 'frequences', { palier: 'n0' }))],
    ['intervalle hors échelle (3)', avec('f', listeAvec(ok.f, 'frequences', { intervalle_semaines: 3 }))],
    ['intervalle en chaîne', avec('f', listeAvec(ok.f, 'frequences', { intervalle_semaines: '4' }))],
    ['fréquence en double', avec('f', { ...ok.f, frequences: [...ok.f.frequences, ok.f.frequences[0]] })],
    ['fréquence hors référentiel', avec('f', { ...ok.f, frequences: [...ok.f.frequences, { ...ok.f.frequences[0], notion_id: 'maths.inconnue' }] })],
    ['fréquence manquante', avec('f', { ...ok.f, frequences: ok.f.frequences.slice(1) })],
    ['promotions absentes', avec('p', {})],
    ['promotions au format du module 3', avec('p', { periode_id: 'P2', frequences: [] })],
    ['promotion : jalon non booléen', avec('p', listeAvec(ok.p, 'paliers', { jalon: 'true' }))],
    ['promotion : jalon absent', avec('p', listeAvec(ok.p, 'paliers', { jalon: undefined }))],
    ['promotion en double', avec('p', { ...ok.p, paliers: [...ok.p.paliers, ok.p.paliers[0]] })],
    ['promotion manquante', avec('p', { ...ok.p, paliers: ok.p.paliers.slice(1) })],
    ['promotion hors référentiel', avec('p', { ...ok.p, paliers: [...ok.p.paliers, { ...ok.p.paliers[0], notion_id: 'maths.inconnue' }] })],
    ['couleurs absentes', avec('c', {})],
    ['couleur hors domaine (trou)', avec('c', listeAvec(ok.c, 'couleurs', { couleur: 'trou' }))],
    ['couleur clé héritée (toString)', avec('c', listeAvec(ok.c, 'couleurs', { couleur: 'toString' }))],
    ['source hors domaine', avec('c', listeAvec(ok.c, 'couleurs', { source: 'devine' }))],
    ['gris avec source stats_cartes', avec('c', listeAvec(ok.c, 'couleurs', { couleur: 'gris', source: 'stats_cartes' }))],
    ['couleur hors référentiel', avec('c', { ...ok.c, couleurs: [...ok.c.couleurs, { ...ok.c.couleurs[0], notion_id: 'maths.inconnue' }] })],
    ['couleur manquante', avec('c', { ...ok.c, couleurs: ok.c.couleurs.slice(1) })],
    ['couleur en double', avec('c', { ...ok.c, couleurs: [...ok.c.couleurs, ok.c.couleurs[0]] })],
    ['periode_id des fréquences différent', avec('f', frequences({}, REF, 'P3'))],
    ['periode_id des promotions différent', avec('p', promotions({}, REF, 'P3'))],
    ['calendrier sans periodes', avec('cal', { semaines: [] })],
    ['calendrier : periodes vides', avec('cal', calendrier([], []))],
    ['période sans id', avec('cal', perAvec({ id: '' }))],
    ['période en double', avec('cal', calendrier([], [PERIODES[0], PERIODES[0]]))],
    ['période : date invalide (2026-11-31)', avec('cal', perAvec({ au: '2026-11-31' }))],
    ['période : date mal formée', avec('cal', perAvec({ du: '2026-11-2' }))],
    ['période : début non lundi', avec('cal', perAvec({ du: '2026-11-03' }))],
    ['période : fin avant début', avec('cal', perAvec({ au: '2026-11-01' }))],
    ['période tronquée : fin un jeudi', avec('cal', perAvec({ au: '2026-12-17' }))],
    ['période tronquée : fin un samedi', avec('cal', perAvec({ au: '2026-12-19' }))],
    ['période : bandes absentes', avec('cal', perAvec({ bandes: undefined }))],
    ['période : bandes en tableau', avec('cal', perAvec({ bandes: ['c3'] }))],
    ['périodes non triées', avec('cal', calendrier([], [PERIODES[1], PERIODES[0]]))],
    ['périodes chevauchantes', avec('cal', calendrier([], [PERIODES[0], { ...PERIODES[1], du: '2026-12-14' }]))],
    ['calendrier sans semaines', avec('cal', { periodes: PERIODES })],
    ['semaine non objet', avec('cal', { ...ok.cal, semaines: [null] })],
    ['semaine : lundi invalide', avec('cal', semAvec({ du: '2026-11-03' }))],
    ['semaine : date mal formée', avec('cal', semAvec({ du: 'w45' }))],
    ['semaine : periode_id inconnu', avec('cal', semAvec({ periode_id: 'P9' }))],
    ['semaine hors de sa période', avec('cal', semAvec({ periode_id: 'P3' }))],
    ['semaines non triées', avec('cal', calendrier([sem(W[46]), sem(W[45])]))],
    ['semaine en double', avec('cal', calendrier([sem(W[45]), sem(W[45])]))],
    ['semaine : entrees absentes', avec('cal', semAvec({ entrees: undefined }))],
    ['entrée non objet', avec('cal', semAvec({ entrees: ['x'] }))],
    ['entrée : notion_id vide', avec('cal', entreeAvec({ notion_id: '' }))],
    ['entrée : palier invalide', avec('cal', entreeAvec({ palier: 'n0' }))],
    ['entrée : statut hors domaine', avec('cal', entreeAvec({ statut: 'servi' }))],
    ['entrée publiée sans set_id', avec('cal', entreeAvec({ set_id: undefined }))],
    ['entrée INCONNUE mal formée (statut)', avec('cal', semAvec({ entrees: [{ ...ok.cal.semaines[0].entrees[0], notion_id: 'maths.retiree', statut: 'x' }] }))],
    ['catalogue sans lots', avec('cat', {})],
    ['lot non objet', avec('cat', { lots: [7] })],
    ['lot : notion_id vide', avec('cat', listeAvec(ok.cat, 'lots', { notion_id: '' }))],
    ['lot : palier invalide', avec('cat', listeAvec(ok.cat, 'lots', { palier: 'nX' }))],
    ['lot : set_id vide', avec('cat', listeAvec(ok.cat, 'lots', { set_id: '' }))],
    ['lot : set_id en double', avec('cat', { lots: [...ok.cat.lots, ok.cat.lots[0]] })],
    ['lot INCONNU : set_id invalide', avec('cat', { lots: [...ok.cat.lots, { notion_id: 'maths.retiree', palier: 'nI', set_id: 42 }] })],
  ];

  for (const [nom, entrees] of cas) {
    test(`${nom} -> TypeError`, () => {
      if (entrees === null) assert.throws(() => composer(), TypeError);
      else assert.throws(() => run(entrees), TypeError);
    });
  }
});
