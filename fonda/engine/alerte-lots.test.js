// Contrat de fonda/engine/alerte-lots.js (alerte « lots à générer », décision d'Éric du 2026-12-31).
'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { manquesDeLots, corpsTicket } = require('./alerte-lots.js');

const notion = (id, matiere, paliers = ['nI', 'nF'], extra = {}) => ({ id, matiere, paliers, palier_amorce: paliers[0], ...extra });
const lot = (n, p, k) => ({ set_id: `set_fonda_${n.split('.')[1]}_${p}_0${k}`, notion_id: n, palier: p });
const base = () => ({
  referentiel: { notions: [notion('fr.lexique', 'français'), notion('maths.calcul', 'maths')] },
  catalogue: { lots: [lot('fr.lexique', 'nI', 1), lot('fr.lexique', 'nF', 1), lot('maths.calcul', 'nI', 1), lot('maths.calcul', 'nF', 1)] },
  calendrier: { periodes: [
    { id: 'P1', du: '2026-09-01', au: '2026-10-16', bandes: { 'c4-milieu': {} } },
    { id: 'P2', du: '2026-11-02', au: '2026-12-18', bandes: { 'c4-milieu': {} } },
    { id: 'P3', du: '2027-01-04', au: '2027-02-19', bandes: { c3: {}, 'c4-milieu': {} } },
    { id: 'P4', du: '2027-03-08', au: '2027-04-16', bandes: {} },
  ] },
  publics: { schema: 'publics-fonda/v1', reserves: {}, exclus: {} },
  aujourdhui: '2026-12-31',
});

describe('manquesDeLots — périodes et bandes', () => {
  test('pendant les vacances : prochaine période + suivante ; période sans bande ignorée', () => {
    const r = manquesDeLots(base());
    assert.deepEqual(r.periodes, ['P3', 'P4']);
    assert.deepEqual(r.bandes, ['c3', 'c4-milieu']);
    assert.deepEqual(r.manques, []);
  });
  test('en cours de période : elle + la suivante (bornes incluses)', () => {
    const e = base(); e.aujourdhui = '2026-12-18';
    assert.deepEqual(manquesDeLots(e).periodes, ['P2', 'P3']);
    e.aujourdhui = '2026-11-02';
    assert.deepEqual(manquesDeLots(e).periodes, ['P2', 'P3']);
  });
  test('après la dernière période : rien', () => {
    const e = base(); e.aujourdhui = '2027-08-01';
    assert.deepEqual(manquesDeLots(e), { periodes: [], bandes: [], manques: [] });
  });
  test('ordre des périodes du fichier sans effet', () => {
    const e = base(); e.calendrier.periodes.reverse();
    assert.deepEqual(manquesDeLots(e).periodes, ['P3', 'P4']);
  });
});

describe('manquesDeLots — manques', () => {
  test('aucun lot au catalogue : toutes les bandes', () => {
    const e = base(); e.catalogue.lots = e.catalogue.lots.filter((l) => !(l.notion_id === 'fr.lexique' && l.palier === 'nF'));
    assert.deepEqual(manquesDeLots(e).manques, [{ notion_id: 'fr.lexique', matiere: 'français', palier: 'nF', bandes: ['c3', 'c4-milieu'] }]);
  });
  test('lot exclu pour une bande : cette bande seulement', () => {
    const e = base(); e.publics.exclus.c3 = ['set_fonda_calcul_nI_01'];
    assert.deepEqual(manquesDeLots(e).manques, [{ notion_id: 'maths.calcul', matiere: 'maths', palier: 'nI', bandes: ['c3'] }]);
  });
  test('lot réservé à c3 : manque pour les autres bandes', () => {
    const e = base(); e.publics.reserves.set_fonda_calcul_nF_01 = ['c3'];
    assert.deepEqual(manquesDeLots(e).manques, [{ notion_id: 'maths.calcul', matiere: 'maths', palier: 'nF', bandes: ['c4-milieu'] }]);
  });
  test('un lot admissible suffit', () => {
    const e = base(); e.catalogue.lots.push(lot('maths.calcul', 'nI', 2)); e.publics.exclus.c3 = ['set_fonda_calcul_nI_01'];
    assert.deepEqual(manquesDeLots(e).manques, []);
  });
  test('notion non exploitable ignorée ; paliers avant l\'amorce ignorés', () => {
    const e = base();
    e.referentiel.notions.push(notion('maths.geometrie', 'maths', ['nI', 'nF'], { exploitable_fonda: false }));
    e.referentiel.notions.push(notion('fr.oral', 'français', ['nI', 'nF'], { palier_amorce: 'nF' }));
    assert.deepEqual(manquesDeLots(e).manques, [{ notion_id: 'fr.oral', matiere: 'français', palier: 'nF', bandes: ['c3', 'c4-milieu'] }]);
  });
  test('tri déterministe notion puis palier', () => {
    const e = base(); e.catalogue.lots = [];
    assert.deepEqual(manquesDeLots(e).manques.map((m) => `${m.notion_id} ${m.palier}`), ['fr.lexique nI', 'fr.lexique nF', 'maths.calcul nI', 'maths.calcul nF']);
  });
  test('entrées invalides : TypeError', () => {
    assert.throws(() => manquesDeLots({ ...base(), aujourdhui: '31/12/2026' }), TypeError);
    assert.throws(() => manquesDeLots({ ...base(), publics: {} }), TypeError);
    assert.throws(() => manquesDeLots({ ...base(), catalogue: {} }), TypeError);
  });
});

describe('corpsTicket', () => {
  test('tableau Markdown, sans date', () => {
    const c = corpsTicket({ periodes: ['P3'], bandes: ['c3'], manques: [{ notion_id: 'fr.x', matiere: 'français', palier: 'nF', bandes: ['c3'] }] });
    assert.match(c, /\| fr\.x \| français \| nF \| c3 \|/);
    assert.match(c, /Périodes examinées : P3/);
    assert.doesNotMatch(c, /\d{4}-\d{2}-\d{2}/);
  });
});

describe('données du dépôt', () => {
  test('forme du résultat sur les vrais fichiers', () => {
    const lire = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
    const r = manquesDeLots({ referentiel: lire('referentiel.json'), catalogue: lire('catalogue-fonda.json'), calendrier: lire('calendar.json'), publics: lire('publics.json'), aujourdhui: '2026-12-31' });
    assert.ok(Array.isArray(r.manques));
    const exploitables = new Set(lire('referentiel.json').notions.filter((n) => n.exploitable_fonda !== false).map((n) => n.id));
    for (const m of r.manques) assert.ok(exploitables.has(m.notion_id) && m.bandes.length > 0);
  });
});
