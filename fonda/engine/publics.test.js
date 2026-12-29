// Contrat de fonda/engine/publics.js (publics-fonda/v1) et du fichier fonda/data/publics.json.
'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const P = require('./publics.js');
const { BANDES } = require('./liens.js');

const base = () => ({ schema: 'publics-fonda/v1', note: 'n', reserves: {}, exclus: {} });
const valider = (p) => P.validerPublics(p, { bandes: BANDES });

describe('validerPublics', () => {
  test('fichier du dépôt conforme ; seuls des lots publiés y figurent en exclusion', () => {
    const publics = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'publics.json'), 'utf8'));
    assert.deepEqual(valider(publics), { valide: true });
    const catalogue = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'catalogue-fonda.json'), 'utf8'));
    const publies = new Set(catalogue.lots.map((l) => l.set_id));
    for (const liste of Object.values(publics.exclus)) for (const s of liste) assert.ok(publies.has(s), `${s} non publié`);
  });
  test('forme minimale acceptée', () => assert.deepEqual(valider(base()), { valide: true }));
  test('bandes connues requises', () => assert.throws(() => P.validerPublics(base()), TypeError));
  const cas = [
    ['schema absent', (p) => { delete p.schema; }, /schema/],
    ['champ en trop', (p) => { p.autre = 1; }, /hors schéma/],
    ['note non chaîne', (p) => { p.note = 3; }, /note/],
    ['reserves tableau', (p) => { p.reserves = []; }, /reserves/],
    ['exclus absent', (p) => { delete p.exclus; }, /exclus/],
    ['set_id réservé invalide', (p) => { p.reserves['lot-x'] = ['c3']; }, /set_id invalide/],
    ['réserve vide', (p) => { p.reserves.set_fonda_lexique_nI_09 = []; }, /non vide/],
    ['bande réservée inconnue', (p) => { p.reserves.set_fonda_lexique_nI_09 = ['c5']; }, /inconnue/],
    ['bande réservée en double', (p) => { p.reserves.set_fonda_lexique_nI_09 = ['c3', 'c3']; }, /double/],
    ['bande d\'exclusion inconnue', (p) => { p.exclus.c9 = ['set_fonda_lexique_nI_02']; }, /inconnue/],
    ['exclusion vide', (p) => { p.exclus.c3 = []; }, /non vide/],
    ['set_id exclu invalide', (p) => { p.exclus.c3 = ['x']; }, /invalide/],
    ['exclu en double', (p) => { p.exclus.c3 = ['set_fonda_lexique_nI_02', 'set_fonda_lexique_nI_02']; }, /double/],
    ['réservé ET exclu pour la même bande', (p) => { p.reserves.set_fonda_lexique_nI_09 = ['c3']; p.exclus.c3 = ['set_fonda_lexique_nI_09']; }, /réservé et exclu/],
  ];
  for (const [nom, muter, motif] of cas) {
    test(`refus : ${nom}`, () => {
      const p = base(); muter(p);
      const r = valider(p);
      assert.equal(r.valide, false);
      assert.match(r.erreurs.join(' ; '), motif);
    });
  }
  test('réservé pour c3 et exclu pour c4-fin : admis', () => {
    const p = base(); p.reserves.set_fonda_lexique_nI_09 = ['c3']; p.exclus['c4-fin'] = ['set_fonda_lexique_nI_09'];
    assert.deepEqual(valider(p), { valide: true });
  });
});

describe('refusPourBande', () => {
  const p = base();
  p.reserves.set_fonda_proportionnalite_nI_04 = ['c3'];
  p.exclus.c3 = ['set_fonda_proportionnalite_nI_02'];
  test('lot réservé : servi à sa bande, refusé ailleurs', () => {
    assert.equal(P.refusPourBande('set_fonda_proportionnalite_nI_04', 'c3', p), null);
    assert.match(P.refusPourBande('set_fonda_proportionnalite_nI_04', 'c4-milieu', p), /réservé à c3/);
  });
  test('lot exclu : refusé à sa bande, servi ailleurs', () => {
    assert.match(P.refusPourBande('set_fonda_proportionnalite_nI_02', 'c3', p), /exclu/);
    assert.equal(P.refusPourBande('set_fonda_proportionnalite_nI_02', 'c4-fin', p), null);
  });
  test('lot non renseigné : servi partout (modèle interniveau)', () => {
    for (const b of Object.keys(BANDES)) assert.equal(P.refusPourBande('set_fonda_lexique_nI_02', b, p), null);
  });
});

describe('publicDuSetId (copiée dans n8n : autonome)', () => {
  const p = base();
  p.reserves.set_fonda_proportionnalite_nI_04 = ['c3'];
  p.reserves.set_fonda_lexique_nI_05 = ['c3', 'c4-fin'];
  test('réservé à c3 seul -> 6e ; non réservé -> null', () => {
    assert.equal(P.publicDuSetId('set_fonda_proportionnalite_nI_04', p), '6e');
    assert.equal(P.publicDuSetId('set_fonda_proportionnalite_nI_02', p), null);
  });
  test('autre réservation -> erreur (aucun prompt prévu)', () => {
    assert.throws(() => P.publicDuSetId('set_fonda_lexique_nI_05', p), /sans public de génération/);
  });
  test('fichier absent ou mal formé -> erreur (fail-closed)', () => {
    for (const mauvais of [null, undefined, [], {}, { schema: 'publics-fonda/v1' }, { schema: 'x', reserves: {} }, { schema: 'publics-fonda/v1', reserves: [] }]) {
      assert.throws(() => P.publicDuSetId('set_fonda_lexique_nI_02', mauvais), /publics\.json/);
    }
  });
  test('héritage de prototype ignoré (hasOwnProperty)', () => {
    assert.equal(P.publicDuSetId('toString', p), null);
  });
  test('autonome : aucune référence libre hors globals standard', () => {
    const vm = require('vm');
    const f = vm.runInNewContext(`(${P.publicDuSetId.toString()})`, { JSON, Object, Array, Error });
    assert.equal(f('set_fonda_proportionnalite_nI_04', JSON.parse(JSON.stringify(p))), '6e');
  });
});
