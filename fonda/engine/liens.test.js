// Suite de tests — liens par niveau + résolution de défi, Box-FONDA (T4).
// Référence : docs/PRD-Box-FONDA.md §3.3, §4 ; docs/SPEC-moteur-a.md §6 (grammaire du
// defi_id) ; AGENTS.md G1/G7. Zéro dépendance : test runner natif Node.
//
// Usage : node --test fonda/engine/liens.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  extraireNotionSlug,
  anneeIsoDeLaSemaine,
  genererDefiId,
  genererLiensNiveau,
  resoudreContexteDefi,
} = require('./liens.js');
const liensModule = require('./liens.js');
const { parserDefiId } = require('./evenements.js');

const REFERENTIEL = require('../data/referentiel.json');

// --- Fixture calendrier synthétique (PRD §3.3, v1 : niveau_cible) ---------------------
const SEMAINE_41 = {
  iso_week: 41,
  du: '2026-10-05',
  au: '2026-10-11',
  entrees: [
    { notion_id: 'maths.resolution-problemes', matiere: 'maths', palier: 'nI', niveau_cible: '6e', set_id: 'box_fonda_test01' },
    { notion_id: 'fr.orthographe', matiere: 'français', palier: 'nF', niveau_cible: '5e', set_id: 'box_fonda_test05' },
  ],
};
const CALENDRIER = { version: 1, last_updated: '2026-10-05', semaines: [SEMAINE_41] };
const entrees6e = () => SEMAINE_41.entrees.filter((e) => e.niveau_cible === '6e');

describe('extraireNotionSlug — dérivé du vrai notion_id (référentiel), jamais fabriqué', () => {
  test('extrait la partie après le premier point', () => {
    assert.equal(extraireNotionSlug('maths.resolution-problemes'), 'resolution-problemes');
    assert.equal(extraireNotionSlug('fr.orthographe'), 'orthographe');
  });

  test('tous les notion_id du vrai référentiel produisent un slug non vide', () => {
    for (const n of REFERENTIEL.notions) {
      assert.ok(extraireNotionSlug(n.id), `notion_id="${n.id}"`);
    }
  });

  test('forme invalide -> null, jamais d\'exception', () => {
    assert.equal(extraireNotionSlug('sans-point'), null);
    assert.equal(extraireNotionSlug(''), null);
    assert.equal(extraireNotionSlug(undefined), null);
  });
});

describe('anneeIsoDeLaSemaine — année ISO (celle du jeudi), pas l\'année civile du lundi', () => {
  test('valeurs écrites en dur', () => {
    assert.equal(anneeIsoDeLaSemaine('2029-12-31'), '2030'); // lundi de 2030-W01
    assert.equal(anneeIsoDeLaSemaine('2026-12-28'), '2026'); // lundi de 2026-W53
    assert.equal(anneeIsoDeLaSemaine('2027-01-04'), '2027'); // lundi de 2027-W01
    assert.equal(anneeIsoDeLaSemaine('2027-01-01'), '2026'); // vendredi de 2026-W53
    assert.equal(anneeIsoDeLaSemaine('2026-10-05'), '2026');
  });

  test('date absente, mal formée ou inexistante -> null, jamais d\'exception', () => {
    for (const du of [undefined, null, '', '2026-02-30', '2026-13-01', '05/10/2026', '2026-10-5', 20261005]) {
      assert.equal(anneeIsoDeLaSemaine(du), null, String(du));
    }
  });
});

describe('genererDefiId — grammaire cible (SPEC §6), parsable par evenements.js ; null sinon', () => {
  test('forme exacte', () => {
    assert.equal(
      genererDefiId({ annee: '2026', semaine: '41', niveau: '6e', notionSlug: 'resolution-problemes', palier: 'nI' }),
      'defi_2026-w41_6e_resolution-problemes_nI',
    );
  });

  test('aller-retour : parserDefiId rend exactement les segments fournis', () => {
    const defiId = genererDefiId({ annee: '2026', semaine: '53', niveau: '3e', notionSlug: 'orthographe', palier: 'nF' });
    assert.equal(defiId, 'defi_2026-w53_3e_orthographe_nF');
    assert.deepEqual(parserDefiId(defiId), { annee: '2026', semaine: '53', niveau: '3e', notionSlug: 'orthographe', palier: 'nF' });
  });

  test('types contrôlés : null, jamais d\'exception ni de « _undefined_ »', () => {
    assert.equal(genererDefiId(), null);
    assert.equal(genererDefiId(null), null);
    assert.equal(genererDefiId('defi'), null);
    assert.equal(genererDefiId({}), null);
    const ok = { annee: '2026', semaine: '41', niveau: '6e', notionSlug: 'orthographe', palier: 'nI' };
    for (const ko of [{ notionSlug: undefined }, { notionSlug: null }, { notionSlug: 7 }, { niveau: ['6e'] },
      { palier: { toString: () => 'nI' } }, { annee: 2026.5 }, { annee: null }, { semaine: undefined }]) {
      assert.equal(genererDefiId({ ...ok, ...ko }), null, String(Object.keys(ko)));
    }
    assert.equal(genererDefiId({ ...ok, annee: 2026, semaine: 5 }), 'defi_2026-w5_6e_orthographe_nI');
  });

  test('arguments qui ne donnent pas un defi_id valide -> null, jamais d\'exception', () => {
    const ok = { annee: '2026', semaine: '41', niveau: '6e', notionSlug: 'orthographe', palier: 'nI' };
    for (const ko of [{ niveau: '601' }, { niveau: undefined }, { palier: 'n0' }, { palier: undefined },
      { semaine: '54' }, { annee: '2027', semaine: '53' }, { notionSlug: 'Orthographe' }, { notionSlug: '' }]) {
      assert.equal(genererDefiId({ ...ok, ...ko }), null, JSON.stringify(ko));
    }
  });
});

describe('genererLiensNiveau — UN lien par entrée publiée et par niveau (plus de classes)', () => {
  test('6e, semaine 41 : exactement le lien attendu, sans numéro de classe', () => {
    assert.deepEqual(genererLiensNiveau({ niveau: '6e', annee: '2026', semaine: '41', entreesNiveau: entrees6e() }), [{
      niveau: '6e', notionId: 'maths.resolution-problemes', palier: 'nI', setId: 'box_fonda_test01',
      defiId: 'defi_2026-w41_6e_resolution-problemes_nI',
    }]);
  });

  test('deux lots nI et nF de la même notion la même semaine -> deux defi_id distincts (solde PRD §16.7)', () => {
    const entrees = [
      { notion_id: 'maths.resolution-problemes', palier: 'nI', niveau_cible: '6e', set_id: 'set_a' },
      { notion_id: 'maths.resolution-problemes', palier: 'nF', niveau_cible: '6e', set_id: 'set_b' },
    ];
    const liens = genererLiensNiveau({ niveau: '6e', annee: '2026', semaine: '41', entreesNiveau: entrees });
    assert.deepEqual(liens.map((l) => l.defiId), ['defi_2026-w41_6e_resolution-problemes_nI', 'defi_2026-w41_6e_resolution-problemes_nF']);
  });

  test('niveau invalide -> aucun lien', () => {
    for (const niveau of ['601', '2nde', undefined]) {
      assert.deepEqual(genererLiensNiveau({ niveau, annee: '2026', semaine: '41', entreesNiveau: entrees6e() }), [], String(niveau));
    }
  });

  test('entrée au palier invalide ou sans notion_id : sautée, les autres liens restent', () => {
    const entrees = [{ notion_id: 'maths.x', palier: 'n0', set_id: 's1' }, { palier: 'nI', set_id: 's2' }, ...entrees6e()];
    const liens = genererLiensNiveau({ niveau: '6e', annee: '2026', semaine: '41', entreesNiveau: entrees });
    assert.deepEqual(liens.map((l) => l.defiId), ['defi_2026-w41_6e_resolution-problemes_nI']);
  });

  test('tout lien généré se résout en exactement son propre contexte', () => {
    for (const l of genererLiensNiveau({ niveau: '6e', annee: '2026', semaine: '41', entreesNiveau: entrees6e() })) {
      assert.ok(REFERENTIEL.notions.some((n) => n.id === l.notionId), l.notionId);
      assert.deepEqual(resoudreContexteDefi({ defiId: l.defiId, calendrier: CALENDRIER }), {
        valide: true, niveau: l.niveau, notionId: l.notionId, palier: l.palier, setId: l.setId,
      });
    }
  });
});

describe('resoudreContexteDefi — niveau pris dans le token du defi_id ; contexte invalide -> entraînement', () => {
  test('lien valide -> contexte exact', () => {
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2026-w41_6e_resolution-problemes_nI', calendrier: CALENDRIER }), {
      valide: true, niveau: '6e', notionId: 'maths.resolution-problemes', palier: 'nI', setId: 'box_fonda_test01',
    });
  });

  test('chaque cas invalide -> { valide: false }, jamais d\'exception', () => {
    for (const defiId of [
      'nimporte-quoi', undefined,
      'defi_2026-w41_601_resolution-problemes', // ancien format (classe)
      'defi_2026-w41_6e_resolution-problemes_nF', // palier sans entrée
      'defi_2027-w41_6e_resolution-problemes_nI', // autre année (SPEC §6)
      'defi_2025-w41_6e_resolution-problemes_nI',
      'defi_2026-w52_6e_resolution-problemes_nI', // semaine absente du calendrier
      'defi_2026-w41_6e_resolution-problmes_nI', // faute de frappe dans le slug
      'defi_2026-w41_6e_orthographe_nF', // entrée d'un AUTRE niveau (5e) avec ce slug
      'defi_2026-w41_5e_resolution-problemes_nI', // niveau sans cette entrée
    ]) {
      assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: CALENDRIER }), { valide: false }, String(defiId));
    }
  });

  test('calendrier vide ou absent -> contexte invalide, jamais d\'exception', () => {
    const defiId = 'defi_2026-w41_6e_resolution-problemes_nI';
    assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: { version: 1, last_updated: '', semaines: [] } }), { valide: false });
    assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: undefined }), { valide: false });
    assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: { semaines: [null, { iso_week: 41 }] } }), { valide: false });
  });

  test('semaine 01 commençant en décembre : rattachée à l\'année ISO suivante (2029-12-31 = 2030-W01)', () => {
    const cal = { semaines: [{ iso_week: 1, du: '2029-12-31', entrees: [{ notion_id: 'fr.orthographe', palier: 'nI', bande: 'c3', statut: 'publie', set_id: 's' }] }] };
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2030-w1_6e_orthographe_nI', calendrier: cal }), {
      valide: true, niveau: '6e', notionId: 'fr.orthographe', palier: 'nI', setId: 's',
    });
    assert.equal(resoudreContexteDefi({ defiId: 'defi_2030-w01_6e_orthographe_nI', calendrier: cal }).valide, true);
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2029-w1_6e_orthographe_nI', calendrier: cal }), { valide: false });
  });

  test('résolution AMBIGUË refusée : deux notions de même slug, ou deux lots pour la même case', () => {
    const e = (notion_id, set_id) => ({ notion_id, palier: 'nI', bande: 'c3', statut: 'publie', set_id });
    const cal = (entrees) => ({ semaines: [{ iso_week: 41, du: '2026-10-05', entrees }] });
    const defiId = 'defi_2026-w41_6e_commun_nI';
    assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: cal([e('fr.commun', 's1'), e('maths.commun', 's2')]) }), { valide: false });
    assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: cal([e('fr.commun', 's1'), e('fr.commun', 's2')]) }), { valide: false });
    assert.deepEqual(resoudreContexteDefi({ defiId, calendrier: cal([e('fr.commun', 's1'), e('fr.commun', 's1')]) }), {
      valide: true, niveau: '6e', notionId: 'fr.commun', palier: 'nI', setId: 's1',
    }); // doublon strict : même notion, même lot -> pas d'ambiguïté
  });

  test('API sans roster : plus aucune fonction de classe exportée', () => {
    for (const nom of ['classesDuNiveau', 'classesDeLaBande']) assert.equal(nom in liensModule, false, nom);
  });
});

// --- Calendrier v2 : bandes de niveaux et entrées planifiées (sans set_id) ---------
const {
  BANDES, niveauxDeLaBande, bandeDuNiveau, entreeConcerneNiveau, entreeALien,
} = require('./liens.js');

const SEMAINE_45_V2 = {
  iso_week: 45,
  du: '2026-11-02',
  au: '2026-11-06',
  periode_id: 'P2',
  entrees: [
    { notion_id: 'maths.grandeurs-mesures', matiere: 'maths', palier: 'nI', bande: 'c4-milieu', statut: 'publie', set_id: 'set_fonda_grandeurs-mesures_nI_02', difficulte: { valeur: 'rouge', source: 'priorite_initiale' } },
    { notion_id: 'fr.comprendre-consigne', matiere: 'français', palier: 'nI', bande: 'c4-milieu', statut: 'planifie', difficulte: { valeur: 'rouge', source: 'priorite_initiale' } },
  ],
};
const CALENDRIER_V2 = { version: 2, semaines: [SEMAINE_45_V2] };

describe('bandes — c3 = 6e, c4-milieu = 5e + 4e, c4-fin = 3e', () => {
  test('bandeDuNiveau / niveauxDeLaBande, et BANDES gelé', () => {
    assert.equal(bandeDuNiveau('5e'), 'c4-milieu');
    assert.equal(bandeDuNiveau('4e'), 'c4-milieu');
    assert.equal(bandeDuNiveau('6e'), 'c3');
    assert.equal(bandeDuNiveau('3e'), 'c4-fin');
    assert.equal(bandeDuNiveau('2nde'), null);
    assert.deepEqual(niveauxDeLaBande('c4-milieu'), ['5e', '4e']);
    assert.deepEqual(niveauxDeLaBande('__proto__'), []);
    assert.ok(Object.isFrozen(BANDES) && Object.isFrozen(BANDES['c4-milieu']));
  });

  test('entreeConcerneNiveau : bande (v2) ou niveau_cible (v1, conservé)', () => {
    const e = SEMAINE_45_V2.entrees[0];
    assert.equal(entreeConcerneNiveau(e, '5e'), true);
    assert.equal(entreeConcerneNiveau(e, '4e'), true);
    assert.equal(entreeConcerneNiveau(e, '6e'), false);
    assert.equal(entreeConcerneNiveau(SEMAINE_41.entrees[0], '6e'), true);
    assert.equal(entreeConcerneNiveau(null, '6e'), false);
  });
});

describe('entrée planifiée (sans set_id) : jamais de lien, jamais de défi résolu', () => {
  test('entreeALien : vrai seulement avec un set_id non vide', () => {
    assert.equal(entreeALien(SEMAINE_45_V2.entrees[0]), true);
    assert.equal(entreeALien(SEMAINE_45_V2.entrees[1]), false);
    assert.equal(entreeALien({ set_id: '' }), false);
    assert.equal(entreeALien(SEMAINE_41.entrees[0]), true, 'entrée v1 sans statut : acceptée');
  });

  test('défense en profondeur : statut « planifie » refusé même avec un set_id (donnée contradictoire)', () => {
    const contradictoire = { ...SEMAINE_45_V2.entrees[0], statut: 'planifie' };
    assert.equal(entreeALien(contradictoire), false);
    const cal = { version: 2, semaines: [{ ...SEMAINE_45_V2, entrees: [contradictoire] }] };
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2026-w45_4e_grandeurs-mesures_nI', calendrier: cal }), { valide: false });
    assert.deepEqual(genererLiensNiveau({ niveau: '4e', annee: '2026', semaine: '45', entreesNiveau: [contradictoire] }), []);
  });

  test('genererLiensNiveau ignore l\'entrée planifiée : un seul lien, celui de la fiche publiée, en 5e', () => {
    const liens = genererLiensNiveau({
      niveau: '5e', annee: '2026', semaine: '45',
      entreesNiveau: SEMAINE_45_V2.entrees.filter((e) => entreeConcerneNiveau(e, '5e')),
    });
    assert.deepEqual(liens, [{
      niveau: '5e', notionId: 'maths.grandeurs-mesures', palier: 'nI',
      setId: 'set_fonda_grandeurs-mesures_nI_02', defiId: 'defi_2026-w45_5e_grandeurs-mesures_nI',
    }]);
  });

  test('resoudreContexteDefi : 4e résolue par la bande ; l\'entrée planifiée et une autre bande restent invalides', () => {
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2026-w45_4e_grandeurs-mesures_nI', calendrier: CALENDRIER_V2 }), {
      valide: true, niveau: '4e', notionId: 'maths.grandeurs-mesures', palier: 'nI', setId: 'set_fonda_grandeurs-mesures_nI_02',
    });
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2026-w45_4e_comprendre-consigne_nI', calendrier: CALENDRIER_V2 }), { valide: false });
    assert.deepEqual(resoudreContexteDefi({ defiId: 'defi_2026-w45_6e_grandeurs-mesures_nI', calendrier: CALENDRIER_V2 }), { valide: false });
  });
});
