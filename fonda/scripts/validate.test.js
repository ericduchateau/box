// Suite de tests — validateur de contrats de données Box-FONDA (fonda/scripts/validate.js).
// Écrite AVANT l'adaptation au schéma v2 du référentiel (diagnostic évaluations 4e 2026),
// comme demandé : « c'est le validateur qui s'aligne, pas le référentiel ». Zéro
// dépendance, test runner natif Node.
//
// Usage : node --test fonda/scripts/validate.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { validerNotion, validerEnveloppeReferentiel, validerEvenement, EVENT_FIELDS_LIST } = require('./validate.js');

const NOTION_VALIDE = {
  id: 'fr.comprendre-consigne',
  matiere: 'français',
  relecteur: 'justine',
  axe: 'Comprendre',
  libelle: 'Comprendre une consigne et sélectionner l\'information utile',
  paliers: ['nI', 'nF'],
  palier_amorce: 'nI',
  priorite_initiale: 'rouge',
  frequence_base_semaines: 4,
};

describe('validerNotion — schéma v2 du référentiel (diagnostic évaluations 4e 2026)', () => {
  test('enonce_modele_6e : facultatif ; présent -> tableau non vide de chaînes non vides', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, enonce_modele_6e: ['Item (DEPP Q1)'] }).valide, true);
    for (const mauvais of [[], 'texte', [''], ['ok', 3], null]) {
      assert.equal(validerNotion({ ...NOTION_VALIDE, enonce_modele_6e: mauvais }).valide, false, JSON.stringify(mauvais));
    }
  });
  test('une notion conforme au schéma v2 est valide', () => {
    const r = validerNotion(NOTION_VALIDE);
    assert.equal(r.valide, true, r.erreurs && r.erreurs.join(', '));
  });

  test('palier_amorce est désormais une CHAÎNE (pas un tableau) ∈ {nI, nF}', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, palier_amorce: 'nF' }).valide, true);
    assert.equal(validerNotion({ ...NOTION_VALIDE, palier_amorce: ['nI'] }).valide, false, 'un tableau doit être rejeté');
    assert.equal(validerNotion({ ...NOTION_VALIDE, palier_amorce: 'n0' }).valide, false, '"n0" interdit (convention AGENTS.md)');
  });

  test('palier_amorce doit être présent dans paliers', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, paliers: ['nI', 'nF'], palier_amorce: 'nF' }).valide, true);
  });

  test('priorite_initiale ∈ {rouge, ambre, vert} ; "gris" (ancien seed) n\'existe plus', () => {
    for (const p of ['rouge', 'ambre', 'vert']) {
      assert.equal(validerNotion({ ...NOTION_VALIDE, priorite_initiale: p }).valide, true, p);
    }
    assert.equal(validerNotion({ ...NOTION_VALIDE, priorite_initiale: 'gris' }).valide, false);
  });

  test('categorie / programme_refs / eval_nat_domaine (ancien seed) ne sont plus requis', () => {
    assert.equal('categorie' in NOTION_VALIDE, false);
    assert.equal('programme_refs' in NOTION_VALIDE, false);
    assert.equal('eval_nat_domaine' in NOTION_VALIDE, false);
    assert.equal(validerNotion(NOTION_VALIDE).valide, true);
  });

  test('id : motif ^(fr|maths)\\.[a-z0-9-]+$ (inchangé)', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, id: 'fr.ok-slug' }).valide, true);
    assert.equal(validerNotion({ ...NOTION_VALIDE, id: 'FR.majuscule' }).valide, false);
    assert.equal(validerNotion({ ...NOTION_VALIDE, id: 'svt.hors-matiere' }).valide, false);
  });

  test('matiere ∈ {français, maths} (inchangé)', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, matiere: 'anglais' }).valide, false);
  });

  test('relecteur ∈ {justine, eric}, et cohérent avec matiere (français⇔justine, maths⇔eric)', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, matiere: 'français', relecteur: 'justine' }).valide, true);
    assert.equal(validerNotion({ ...NOTION_VALIDE, matiere: 'maths', relecteur: 'eric', id: 'maths.ok' }).valide, true);
    assert.equal(validerNotion({ ...NOTION_VALIDE, matiere: 'français', relecteur: 'eric' }).valide, false, 'français doit router vers justine');
    assert.equal(validerNotion({ ...NOTION_VALIDE, matiere: 'maths', relecteur: 'justine', id: 'maths.ok' }).valide, false, 'maths doit router vers eric');
    assert.equal(validerNotion({ ...NOTION_VALIDE, relecteur: 'quelquun-dautre' }).valide, false);
  });

  test('axe ∈ {Comprendre, Représenter, Raisonner, Exprimer}', () => {
    for (const axe of ['Comprendre', 'Représenter', 'Raisonner', 'Exprimer']) {
      assert.equal(validerNotion({ ...NOTION_VALIDE, axe }).valide, true, axe);
    }
    assert.equal(validerNotion({ ...NOTION_VALIDE, axe: 'Mémoriser' }).valide, false);
  });

  test('paliers doit être exactement ["nI","nF"], dans cet ordre', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, paliers: ['nI', 'nF'] }).valide, true);
    assert.equal(validerNotion({ ...NOTION_VALIDE, paliers: ['nF', 'nI'] }).valide, false);
    assert.equal(validerNotion({ ...NOTION_VALIDE, paliers: ['nI'] }).valide, false);
  });

  test('champs laissés souples (ordre, note, disciplines, micro_competence, enonce_modele, taux_eval) : présents ou absents, aucun impact', () => {
    assert.equal(validerNotion(NOTION_VALIDE).valide, true); // tous absents
    assert.equal(validerNotion({
      ...NOTION_VALIDE,
      ordre: 1,
      note: 'une note libre',
      disciplines: ['toutes'],
      micro_competence: 'texte libre',
      enonce_modele: ['énoncé 1', 'énoncé 2'],
      taux_eval: { domaine: 'x', satisfaisant_college: 27.3, items: [40.4] },
    }).valide, true); // tous présents, types variés
  });

  test('frequence_base_semaines : entier positif (inchangé)', () => {
    assert.equal(validerNotion({ ...NOTION_VALIDE, frequence_base_semaines: 0 }).valide, false);
    assert.equal(validerNotion({ ...NOTION_VALIDE, frequence_base_semaines: -1 }).valide, false);
  });
});

describe('validerEnveloppeReferentiel — version accepte désormais une chaîne', () => {
  test('version en chaîne (ex. "2.0") -> valide', () => {
    const r = validerEnveloppeReferentiel({ version: '2.0', last_updated: '2026-10-05', notions: [NOTION_VALIDE] });
    assert.equal(r.valide, true, r.erreurs && r.erreurs.join(', '));
  });

  test('version en entier -> toujours valide (rétro-compatible)', () => {
    assert.equal(validerEnveloppeReferentiel({ version: 1, last_updated: '2026-10-05', notions: [NOTION_VALIDE] }).valide, true);
  });

  test('notions vide -> invalide (inchangé)', () => {
    assert.equal(validerEnveloppeReferentiel({ version: '2.0', last_updated: '', notions: [] }).valide, false);
  });
});

describe('garde-fou déjà présent avant ce ticket — notion_id d\'un événement doit exister dans referentiel.json', () => {
  test('notion_id absent du référentiel -> invalide (c\'est ce contrôle qui a détecté la divergence de la fixture)', () => {
    const notionIds = new Set(['fr.comprendre-consigne']);
    const event = {
      ts: '2026-10-05T10:00:00Z', niveau: '6e', defi_id: 'd', notion_id: 'maths.inexistante',
      palier: 'nI', set_id: 's', item_id: 'i', result: 1, ctx: 'classe', rang_local: 1, dt_jours: null,
    };
    assert.equal(validerEvenement(event, notionIds).valide, false);
    assert.equal(validerEvenement({ ...event, notion_id: 'fr.comprendre-consigne' }, notionIds).valide, true); // témoin
  });
});

describe('référentiel : slugs uniques (le defi_id ne porte que le slug, SPEC-moteur-a §6)', () => {
  const env = (ids) => ({ version: '2.0', last_updated: '2026-12-06', notions: ids.map((id) => ({ id })) });
  test('deux notions de même slug dans deux matières -> invalide, message explicite', () => {
    assert.deepEqual(validerEnveloppeReferentiel(env(['fr.commun', 'maths.commun'])), {
      valide: false, erreurs: ['slug "commun" en doublon (fr.commun, maths.commun) : le defi_id ne les distinguerait pas'],
    });
  });
  test('slugs distincts -> valide ; le vrai référentiel a des slugs uniques', () => {
    assert.deepEqual(validerEnveloppeReferentiel(env(['fr.a', 'maths.b'])), { valide: true });
    assert.deepEqual(validerEnveloppeReferentiel(require('../data/referentiel.json')), { valide: true });
  });
});

describe('schéma d\'événement : niveau (SPEC-moteur-a §6) remplace grp', () => {
  const notionIds = new Set(['fr.comprendre-consigne']);
  const ev = (champs) => ({
    ts: '2026-10-05T10:00:00Z', niveau: '6e', defi_id: 'd', notion_id: 'fr.comprendre-consigne',
    palier: 'nI', set_id: 's', item_id: 'i', result: 1, ctx: 'classe', rang_local: 1, dt_jours: null, ...champs,
  });

  test('EVENT_FIELDS_LIST = les 11 champs, niveau en 2e position', () => {
    assert.deepEqual([...EVENT_FIELDS_LIST], ['ts', 'niveau', 'defi_id', 'notion_id', 'palier', 'set_id', 'item_id', 'result', 'ctx', 'rang_local', 'dt_jours']);
  });

  test('niveau ∈ {6e,5e,4e,3e} accepté ; hors ensemble ou absent -> invalide', () => {
    for (const niveau of ['6e', '5e', '4e', '3e']) assert.equal(validerEvenement(ev({ niveau }), notionIds).valide, true, niveau);
    for (const niveau of ['601', '6A', '2nde', '', undefined]) assert.equal(validerEvenement(ev({ niveau }), notionIds).valide, false, String(niveau));
  });

  test('ancien champ grp -> hors liste blanche, invalide', () => {
    const { niveau, ...reste } = ev({});
    assert.equal(niveau, '6e');
    assert.equal(validerEvenement({ ...reste, grp: '601' }, notionIds).valide, false);
    assert.equal(validerEvenement({ ...ev({}), grp: '601' }, notionIds).valide, false);
  });
});

describe('intégration — node fonda/scripts/validate.js sur les vraies données (référentiel v2 + fixture retargetée)', () => {
  test('exit code 0, zéro erreur', () => {
    const scriptPath = path.join(__dirname, 'validate.js');
    let sortie;
    let code = 0;
    try {
      sortie = execFileSync('node', [scriptPath], { encoding: 'utf-8' });
    } catch (err) {
      sortie = err.stdout;
      code = err.status;
    }
    assert.equal(code, 0, sortie);
    assert.match(sortie, /Tout est conforme/);
  });
});

// --- calendar.json v2 -------------------------------------------------------------
const { validerCalendrier } = require('./validate.js');
const REFERENTIEL = require('../data/referentiel.json');
const CATALOGUE = require('../data/catalogue-fonda.json');
const CALENDRIER_REEL = require('../data/calendar.json');

function calendrierMinimal() {
  return {
    version: 2,
    last_updated: '2026-10-27',
    annee_scolaire: '2026-2027',
    zone: 'B',
    source_vacances: 'source officielle',
    vacances: [{ libelle: 'Vacances de la Toussaint', du: '2026-10-17', au: '2026-11-01', reprise: '2026-11-02' }],
    periodes: [{ id: 'P2', libelle: 'Toussaint → Noël', du: '2026-11-02', au: '2026-12-18', bandes: { 'c4-milieu': { genere: false, bilan: '', justification: '' } } }],
    semaines: [{
      iso_week: 45, du: '2026-11-02', au: '2026-11-06', periode_id: 'P2',
      entrees: [
        { notion_id: 'maths.grandeurs-mesures', matiere: 'maths', palier: 'nI', bande: 'c4-milieu', difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, statut: 'publie', set_id: 'set_fonda_grandeurs-mesures_nI_02' },
        { notion_id: 'fr.comprendre-consigne', matiere: 'français', palier: 'nI', bande: 'c4-milieu', difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, statut: 'planifie' },
      ],
    }],
  };
}
const valider = (cal) => validerCalendrier(cal, { referentiel: REFERENTIEL, catalogue: CATALOGUE });
function refuse(modifier, motif) {
  const cal = calendrierMinimal();
  modifier(cal);
  const r = valider(cal);
  assert.equal(r.valide, false, `attendu refusé : ${motif}`);
  assert.ok(r.erreurs.some((e) => motif.test(e)), `motif ${motif} absent de : ${r.erreurs.join(' | ')}`);
}

describe('validerCalendrier — calendar.json v2 (bandes, entrées planifiées, catalogue publié)', () => {
  test('le calendrier minimal conforme est valide', () => {
    assert.deepEqual(valider(calendrierMinimal()), { valide: true });
  });

  test('le VRAI calendar.json est valide contre le vrai référentiel et le vrai catalogue', () => {
    assert.deepEqual(valider(CALENDRIER_REEL), { valide: true });
  });

  test('contrainte dure : set_id non publié, ou publié pour une autre notion/palier -> refus', () => {
    refuse((c) => { c.semaines[0].entrees[0].set_id = 'set_fonda_grandeurs-mesures_nI_91'; }, /non publié au catalogue/);
    refuse((c) => { c.semaines[0].entrees[0].set_id = 'set_fonda_nombres-fractions-relatifs_nI_03'; }, /publié pour maths\.nombres-fractions-relatifs/);
    refuse((c) => { c.semaines[0].entrees[0].palier = 'nF'; }, /publié pour maths\.grandeurs-mesures\/nI/);
    refuse((c) => { delete c.semaines[0].entrees[0].set_id; }, /non publié au catalogue/);
  });

  test('entrée planifiée : aucun set_id, même publié', () => {
    refuse((c) => { c.semaines[0].entrees[1].set_id = 'set_fonda_comprendre-consigne_nI_01'; }, /planifiée n'a pas de set_id/);
  });

  test('enums, champs hors schéma, notion inconnue ou exclue, matière incohérente', () => {
    refuse((c) => { c.semaines[0].entrees[0].bande = 'c5'; }, /bande "c5" invalide/);
    refuse((c) => { c.semaines[0].entrees[0].statut = 'valide'; }, /statut "valide" invalide/);
    refuse((c) => { c.semaines[0].entrees[0].palier = 'n0'; }, /palier "n0" invalide/);
    refuse((c) => { c.semaines[0].entrees[0].niveau_cible = '5e'; }, /champ "niveau_cible" hors schéma/);
    refuse((c) => { c.semaines[0].entrees[1].notion_id = 'fr.inexistante'; }, /absent du référentiel/);
    for (const exclue of ['maths.geometrie', 'fr.changer-representation', 'maths.comprendre-document']) {
      refuse((c) => { Object.assign(c.semaines[0].entrees[0], { notion_id: exclue, statut: 'planifie' }); delete c.semaines[0].entrees[0].set_id; }, /exclue \(figures\)/);
      refuse((c) => { Object.assign(c.semaines[0].entrees[0], { notion_id: exclue, statut: 'publie', set_id: 'set_fonda_comprendre-consigne_nI_01' }); }, /exclue \(figures\)/);
    }
    refuse((c) => { c.semaines[0].entrees[1].matiere = 'maths'; }, /matiere "maths" ≠ référentiel/);
  });

  test('difficulté : valeur/source dans l\'enum ; source priorite_initiale = valeur du référentiel', () => {
    refuse((c) => { c.semaines[0].entrees[0].difficulte.valeur = 'nouvelle'; }, /difficulte\.valeur "nouvelle" invalide/);
    refuse((c) => { c.semaines[0].entrees[0].difficulte.source = 'intuition'; }, /difficulte\.source "intuition" invalide/);
    refuse((c) => { c.semaines[0].entrees[0].difficulte.valeur = 'vert'; }, /≠ priorite_initiale rouge/);
    const cal = calendrierMinimal();
    cal.semaines[0].entrees[0].difficulte = { valeur: 'vert', source: 'stats_cartes' };
    assert.deepEqual(valider(cal), { valide: true }, 'source stats_cartes : la couleur peut s\'écarter du diagnostic');
  });

  test('au plus une fiche par matière et par bande dans une semaine', () => {
    refuse((c) => {
      c.semaines[0].entrees.push({ notion_id: 'maths.proportionnalite', matiere: 'maths', palier: 'nI', bande: 'c4-milieu', difficulte: { valeur: 'ambre', source: 'priorite_initiale' }, statut: 'planifie' });
    }, /deux entrées maths pour la bande c4-milieu/);
    const cal = calendrierMinimal();
    cal.semaines[0].entrees.push({ notion_id: 'maths.proportionnalite', matiere: 'maths', palier: 'nI', bande: 'c3', difficulte: { valeur: 'ambre', source: 'priorite_initiale' }, statut: 'planifie' });
    assert.deepEqual(valider(cal), { valide: true }, 'une autre bande peut avoir sa propre fiche maths');
  });

  test('dates : semaine ISO cohérente, lundi, incluse dans sa période, jamais pendant les vacances', () => {
    refuse((c) => { c.semaines[0].iso_week = 46; }, /pas dans la semaine ISO 46/);
    refuse((c) => { c.semaines[0].du = '2026-11-03'; }, /doit être un lundi/);
    refuse((c) => { c.semaines[0].au = '2026-11-31'; }, /date AAAA-MM-JJ valide/);
    refuse((c) => { c.semaines[0].periode_id = 'P3'; }, /periode_id "P3" inconnu/);
    refuse((c) => { Object.assign(c.semaines[0], { iso_week: 44, du: '2026-10-26', au: '2026-10-30' }); }, /hors de sa période|pendant Vacances/);
    refuse((c) => { c.periodes[0].du = '2026-10-30'; }, /chevauche Vacances de la Toussaint/);
    refuse((c) => { c.vacances[0].reprise = '2026-11-01'; }, /"reprise" doit être une date après "au"/);
    refuse((c) => { c.semaines.push({ ...c.semaines[0], entrees: [] }); }, /iso_week en doublon/);
  });

  test('genere : exige un bilan et toutes les entrées de la période publiées', () => {
    refuse((c) => { c.periodes[0].bandes['c4-milieu'].genere = true; }, /période générée sans bilan/);
    refuse((c) => { Object.assign(c.periodes[0].bandes['c4-milieu'], { genere: true, bilan: 'Bilan.' }); }, /"genere" exige que toutes les entrées/);
    const cal = calendrierMinimal();
    Object.assign(cal.periodes[0].bandes['c4-milieu'], { genere: true, bilan: 'Bilan.' });
    cal.semaines[0].entrees.pop();
    assert.deepEqual(valider(cal), { valide: true });
    refuse((c) => { c.periodes[0].bandes.c9 = { genere: false, bilan: '', justification: '' }; }, /bande "c9" inconnue/);
  });

  test('cohérence calendaire : zone B, années consécutives encadrant les dates, semaine lun→ven, reprise = début de période', () => {
    refuse((c) => { c.zone = 'A'; }, /"zone" "A"/);
    refuse((c) => { c.annee_scolaire = '2040-2001'; }, /années non consécutives/);
    refuse((c) => { c.annee_scolaire = '2027-2028'; }, /hors de l'année scolaire 2027-2028/);
    refuse((c) => { c.semaines[0].au = '2026-11-02'; }, /"au" doit être le vendredi/);
    refuse((c) => { c.semaines[0].au = '2026-11-08'; }, /"au" doit être le vendredi/);
    refuse((c) => { c.vacances[0].reprise = '2026-11-09'; }, /la reprise 2026-11-09 n'est le début d'aucune période/);
    const ete = calendrierMinimal();
    ete.vacances.push({ libelle: "Vacances d'été", du: '2027-07-03', au: '2027-09-01', reprise: '2027-09-02' });
    assert.deepEqual(valider(ete), { valide: true }, 'la reprise de septembre n\'ouvre aucune période de cette année');
  });

  test('reprises : exception estivale explicite (rentrée suivante), fins et reprises bornées', () => {
    const reel = () => JSON.parse(JSON.stringify(CALENDRIER_REEL));
    const motif = (cal, re) => { const r = valider(cal); assert.equal(r.valide, false); assert.ok(r.erreurs.some((e) => re.test(e)), r.erreurs.join(' | ')); };
    const toussaint = reel(); toussaint.vacances[0].reprise = '2099-11-02';
    motif(toussaint, /reprise hors de l'année scolaire/);
    const ete = reel(); Object.assign(ete.vacances[4], { au: '2099-09-01', reprise: '2099-09-02' });
    motif(ete, /reprise hors de la rentrée suivante/);
    const sansP5 = reel(); sansP5.periodes = sansP5.periodes.filter((p) => p.id !== 'P5');
    motif(sansP5, /reprise 2027-05-03 n'est le début d'aucune période/);
    const toussaintSept = reel(); toussaintSept.vacances[0].reprise = '2027-09-02';
    motif(toussaintSept, /hors de l'année scolaire/);
    const printempsSept = reel(); printempsSept.vacances[3].reprise = '2027-09-02';
    printempsSept.periodes = printempsSept.periodes.filter((p) => p.id !== 'P5');
    assert.equal(valider(printempsSept).valide, false, 'l\'exception estivale ne vaut que pour les vacances d\'été');
    const finNoel = reel(); finNoel.vacances[1].au = '2027-08-20';
    assert.equal(valider(finNoel).valide, false, 'fin de vacances (hors été) au-delà de l\'année : refusée');
  });

  test('enveloppe : version 2 obligatoire, source des vacances citée', () => {
    refuse((c) => { c.version = 1; }, /"version" doit valoir 2/);
    refuse((c) => { delete c.source_vacances; }, /source_vacances/);
    assert.equal(validerCalendrier(null, {}).valide, false);
  });
});

// --- publics.json (phase 1 « lots 6e », décision d'Éric 2026-12-29) ---------------------
const PUBLICS_REEL = require('../data/publics.json');
describe('validerCalendrier — publics par bande (publics.json)', () => {
  const avec = (cal, publics) => validerCalendrier(cal, { referentiel: REFERENTIEL, catalogue: CATALOGUE, publics });
  const vide = () => ({ schema: 'publics-fonda/v1', reserves: {}, exclus: {} });
  test('le VRAI calendar.json respecte le VRAI publics.json', () => {
    assert.deepEqual(avec(CALENDRIER_REEL, PUBLICS_REEL), { valide: true });
  });
  test('aucune entrée c3 n\'utilise un lot exclu pour la 6e', () => {
    const exclus = new Set(PUBLICS_REEL.exclus.c3);
    const fautifs = CALENDRIER_REEL.semaines.flatMap((s) => s.entrees).filter((e) => e.bande === 'c3' && exclus.has(e.set_id));
    assert.deepEqual(fautifs, []);
  });
  test('publics omis : comportement inchangé (front)', () => {
    assert.deepEqual(validerCalendrier(calendrierMinimal(), { referentiel: REFERENTIEL, catalogue: CATALOGUE }), { valide: true });
  });
  test('lot exclu pour la bande de l\'entrée -> refus ; exclu pour une autre bande -> admis', () => {
    const p = vide(); p.exclus['c4-milieu'] = ['set_fonda_grandeurs-mesures_nI_02'];
    const r = avec(calendrierMinimal(), p);
    assert.equal(r.valide, false);
    assert.match(r.erreurs.join(' | '), /exclu pour la bande c4-milieu \(publics\.json\)/);
    const q = vide(); q.exclus.c3 = ['set_fonda_grandeurs-mesures_nI_02'];
    assert.deepEqual(avec(calendrierMinimal(), q), { valide: true });
  });
  test('lot réservé à une autre bande -> refus ; réservé à la bande de l\'entrée -> admis', () => {
    const p = vide(); p.reserves['set_fonda_grandeurs-mesures_nI_02'] = ['c3'];
    const r = avec(calendrierMinimal(), p);
    assert.equal(r.valide, false);
    assert.match(r.erreurs.join(' | '), /réservé à c3, pas à c4-milieu/);
    const q = vide(); q.reserves['set_fonda_grandeurs-mesures_nI_02'] = ['c3', 'c4-milieu'];
    assert.deepEqual(avec(calendrierMinimal(), q), { valide: true });
  });
  test('entrée planifiée : non concernée', () => {
    const p = vide(); p.exclus['c4-milieu'] = ['set_fonda_comprendre-consigne_nI_01'];
    assert.deepEqual(avec(calendrierMinimal(), p), { valide: true });
  });
  test('publics.json invalide fourni -> refus (fail-closed)', () => {
    for (const mauvais of [null, {}, { schema: 'publics-fonda/v1', reserves: {} }]) {
      const r = avec(calendrierMinimal(), mauvais);
      assert.equal(r.valide, false);
      assert.match(r.erreurs.join(' | '), /publics\.json/);
    }
  });
});

// --- UMD : validate.js chargeable en navigateur (câblage de l'émission) -------------
// evenements.js et emission.js lisent root.FondaValidate dans le navigateur : validate.js
// doit s'y évaluer SANS module, require, fs, path ni __dirname, et n'y exposer QUE les
// validateurs purs. Côté Node, exports inchangés et CLI strictement identique.
const fsV = require('node:fs');
const osV = require('node:os');
const vmV = require('node:vm');
const EXPORTS_VALIDATE = ['EVENT_FIELDS_LIST', 'validerCalendrier', 'validerEnveloppeReferentiel', 'validerEvenement', 'validerNotion', 'validerRelectureInterim'];

describe('validate.js — UMD (navigateur) et CLI inchangé (Node)', () => {
  test('évalué comme un <script> (vm, sans module/require) : FondaValidate exposé, validerEvenement opérationnel', () => {
    const code = fsV.readFileSync(path.join(__dirname, 'validate.js'), 'utf8');
    const fenetre = {};
    const sorties = [];
    vmV.runInNewContext(code, { self: fenetre, window: fenetre, console: { log: (m) => sorties.push(m) } });
    assert.deepEqual(Object.keys(fenetre), ['FondaValidate']);
    assert.deepEqual(Object.keys(fenetre.FondaValidate).sort(), EXPORTS_VALIDATE);
    assert.deepEqual(sorties, [], 'aucune sortie CLI hors require.main');
    const ev = {
      ts: '2026-12-08T10:00:00.000Z', niveau: '5e', defi_id: 'defi_2026-w50_5e_resolution-problemes_nI',
      notion_id: 'maths.resolution-problemes', palier: 'nI', set_id: 'set_fonda_resolution-problemes_nI_02',
      item_id: 'it01', result: 1, ctx: 'maison', rang_local: 1, dt_jours: null,
    };
    // Objet issu d'un autre realm (vm) : comparaison par valeur JSON, pas par prototype.
    assert.equal(JSON.stringify(fenetre.FondaValidate.validerEvenement(ev, ['maths.resolution-problemes'])), '{"valide":true}');
    assert.equal(fenetre.FondaValidate.validerEvenement({ ...ev, ctx: 'bus' }, ['maths.resolution-problemes']).valide, false);
    assert.ok(Object.isFrozen(fenetre.FondaValidate.EVENT_FIELDS_LIST));
  });

  test('Node : exports inchangés (mêmes 6 clés), aucun global FondaValidate posé', () => {
    assert.deepEqual(Object.keys(require('./validate.js')).sort(), EXPORTS_VALIDATE);
    assert.equal(globalThis.FondaValidate, undefined);
  });

  test('require() ne lance pas le CLI (aucune sortie, exitCode intact)', () => {
    const r = require('node:child_process').spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(__dirname, 'validate.js'))})`], { encoding: 'utf-8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  });

  // Copie jetable de fonda/ (scripts, engine, data, fixtures) : le CLI lit ROOT = ../ du script.
  function copieFonda(alterer) {
    const racine = fsV.mkdtempSync(path.join(osV.tmpdir(), 'fonda-cli-'));
    for (const d of ['scripts', 'engine', 'data', 'fixtures']) {
      fsV.cpSync(path.join(__dirname, '..', d), path.join(racine, 'fonda', d), { recursive: true });
    }
    alterer(path.join(racine, 'fonda'));
    return racine;
  }
  function lancerCli(racine) {
    const r = require('node:child_process').spawnSync(process.execPath, [path.join(racine, 'fonda', 'scripts', 'validate.js')], { encoding: 'utf-8', cwd: racine });
    fsV.rmSync(racine, { recursive: true, force: true });
    return r;
  }
  const majJson = (fichier, fn) => { const d = JSON.parse(fsV.readFileSync(fichier, 'utf8')); fn(d); fsV.writeFileSync(fichier, JSON.stringify(d)); };

  test('CLI sur données altérées : mêmes lignes d\'erreur, même code de retour (1)', () => {
    const r = lancerCli(copieFonda((f) => {
      majJson(path.join(f, 'fixtures/events.sample.json'), (d) => { d.events[0].uuid = 'x'; d.events[1].ctx = 'bus'; });
      majJson(path.join(f, 'data/dashboard.json'), (d) => { d.version = 'z'; });
      majJson(path.join(f, 'data/referentiel.json'), (d) => { d.notions[0].axe = 'Rêver'; });
    }));
    assert.equal(r.status, 1);
    const lignes = r.stdout.split('\n');
    assert.equal(lignes[0], 'Box-FONDA — validation des contrats de données (T1)');
    assert.match(lignes[1], /^\d+ vérification\(s\) exécutée\(s\)\.$/);
    assert.deepEqual(lignes.slice(2), [
      '',
      '4 erreur(s) :',
      '',
      '  ✗ referentiel.json : notions[0] (fr.comprendre-consigne) — champs : axe "Rêver" invalide (attendu: Comprendre | Représenter | Raisonner | Exprimer)',
      '  ✗ dashboard.json : enveloppe : "version" doit être un entier',
      '  ✗ events.sample.json : events[0] : champ "uuid" hors schéma §3.2 (liste blanche stricte)',
      '  ✗ events.sample.json : events[1] : ctx "bus" invalide (attendu: df | maison | classe)',
      '',
    ]);
  });

  test('CLI avec un fichier manquant : sortie exacte, code de retour 1', () => {
    const r = lancerCli(copieFonda((f) => fsV.rmSync(path.join(f, 'data/coverage.json'))));
    assert.equal(r.status, 1);
    assert.equal(r.stdout, [
      'Box-FONDA — validation des contrats de données (T1)',
      '1 vérification(s) exécutée(s).',
      '',
      '1 erreur(s) :',
      '',
      '  ✗ fichiers présents : fichier manquant : fonda/data/coverage.json',
      '',
    ].join('\n'));
  });

  test('CLI sur les vraies données : sortie exacte « conforme », code 0', () => {
    const r = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'validate.js')], { encoding: 'utf-8' });
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /^Box-FONDA — validation des contrats de données \(T1\)\n\d+ vérification\(s\) exécutée\(s\)\.\n✓ Tout est conforme\.\n$/);
  });
});
