// Suite de tests — Moteur A, module 7 : orchestration et assemblage des sorties.
// Référence : docs/SPEC-moteur-a.md §5 quater ; PRD §3.3 à §3.5 et §8. Écrite AVANT
// l'implémentation (fonda/engine/orchestration.js), conformément à la méthode imposée (AGENTS.md,
// « tests d'abord »). Zéro dépendance : test runner natif Node. Fixtures synthétiques et anonymes.
//
// Contrat testé :
//   orchestrer({ evenements, calendrier, referentiel, catalogue, etat, aujourdhui, publics? }) -> {
//   (publics : publics.json, transmis au module 5 pour le choix du lot par bande — phase 2, 2026-12-31)
//     calendar,      // calendar.json complété (semaines ajoutées en fin)
//     coverage,      // { version: 1, last_updated, notions: [ { notion_id, a_des_fiches, n_fiches,
//                    //   derniere_passation, couleur, statut, n_reponses_cumulees } ] }
//     dashboard,     // { version: 1, last_updated, par_groupe: [], agrege_etablissement: {
//                    //   adoption: { n_profs, n_matieres, n_jeux, n_revisions }, delta_par_notion } }
//     etat_suivant,  // { version: 1, annees: { "AAAA-AAAA": { horloge, frequence, promotion, trou } } }
//   }
//   exports : orchestrer, VERSION_ETAT (1).
//
// Règles (décisions de l'architecte, contrat figé le 2026-12-05) :
//   - CHAÎNE, dans l'ordre des dépendances : agreger -> colorer -> (frequencer, promouvoir) ->
//     composer -> detecterTrous (candidats_trou du module 5). Les trois mémoires sont threadées.
//   - ÉTAT ET CALENDRIER AVANCENT SÉPARÉMENT (point a, révisé après relecture Codex) :
//       * État : la mesure (modules 1 à 4, et 6 pour l'historique) rejoue CHAQUE DIMANCHE
//         strictement compris entre l'horloge de l'état et aujourdhui, comme des crons
//         hebdomadaires ; au premier passage, depuis la veille de la première période
//         (reconstitution depuis la rentrée). Puis une passe finale à aujourdhui, dont viennent
//         coverage, dashboard et l'état. Les verrous des modules 3, 4 et 6 empêchent le double
//         comptage.
//       * Calendrier : SEMAINE DE RÉFÉRENCE = la première semaine qui finit aujourdhui ou plus
//         tard (déterminée par la date). Si elle existe, rien n'est ajouté. Sinon, les semaines
//         cibles ENTIÈREMENT passées (au < aujourdhui) sont ajoutées SANS ENTRÉE (jamais
//         servies), puis la semaine jouable avec le menu. Le module 5 ne voit que les semaines
//         ANTÉRIEURES à la semaine de référence : première passe et rejeu donnent le même menu
//         et les mêmes trous. last_updated du calendrier = aujourdhui seulement si une semaine
//         est ajoutée.
//   - TESTS : attendus écrits en dur, jamais recalculés par une chaîne de référence.
//   - ÉCRITURE DU MENU : une entrée par (bande, entrée du module 5), dans l'ordre du menu, au
//     format calendar.json { notion_id, matiere, palier, bande, difficulte, statut: "publie",
//     set_id }. Difficulté « gris » -> TypeError (calendar.json ne l'accepte pas ; aucune notion
//     actuelle n'est concernée).
//   - ÉTAT (décision B) : un fichier, clé par année scolaire (calendrier.annee_scolaire). Année
//     absente -> état neuf ; les autres années sont recopiées telles quelles, sans être lues ;
//     clés triées. horloge = aujourdhui de la passe ; une horloge d'état postérieure à
//     aujourdhui lève (passages dans l'ordre).
//   - COVERAGE (point b), une ligne par notion du référentiel, triée par notion_id :
//       a_des_fiches = au moins un lot au catalogue ; n_fiches = nombre de CARTES (item_ids) de
//       ses lots ; derniere_passation = occurrence la plus récente (« AAAA-wSS ») parmi ses
//       paliers dans l'agrégation, null sinon ; couleur = pire couleur des paliers (rouge > ambre
//       > vert > gris), écrasée en « trou » si un palier est dans trous (pas hors_format) ;
//       statut ∈ { hors_format, acquise, promue, en_cours } ; n_reponses_cumulees = réponses de
//       la période en cours, tous paliers.
//   - DASHBOARD (point c, décision A) : par_groupe = [] (reporté) ; adoption de la période en
//     cours, hors référentiel exclu : n_profs = null et n_jeux = null (non calculables depuis
//     l'agrégation), n_matieres = matières ayant au moins une réponse, n_revisions = nombre de
//     réponses ; delta_par_notion = une ligne par (notion, palier) du référentiel.
//   - PURE : aucune I/O, aucune horloge, entrées non modifiées ; DÉTERMINISTE.
//   - CONTINUITÉ du calendrier : chaque semaine, sauf la première (libre), est la cible du
//     module 5 après la précédente (lundi suivant ; début de la période suivante après des
//     vacances) ; sinon TypeError (un trou ferait viser une semaine passée).
//   - Entrées : aujourdhui, calendrier (annee_scolaire, periodes, semaines) et état contrôlés ici
//     (TypeError) ; le reste par les modules 1 à 6 (fail-fast). La validation complète de
//     calendar.json relève de la coquille (validerCalendrier), avant et après.
//
// Usage : node --test fonda/engine/orchestration.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { orchestrer, VERSION_ETAT } = require('./orchestration.js');
const { validerCalendrier } = require('../scripts/validate.js');

// --- Fixtures -------------------------------------------------------------------------------

const A = 'fr.alpha';
const B = 'maths.beta';
const T = 'fr.tau';
const H = 'maths.hors';

function notion(id, matiere, priorite, { exploitable } = {}) {
  const n = { id, matiere, paliers: ['nI', 'nF'], palier_amorce: 'nI', frequence_base_semaines: 4 };
  if (priorite) n.priorite_initiale = priorite;
  if (exploitable === false) Object.assign(n, { exploitable_fonda: false, raison_non_exploitable: 'figures' });
  return n;
}
const REF = { notions: [notion(A, 'français', 'rouge'), notion(B, 'maths', 'ambre'), notion(T, 'français', 'vert'), notion(H, 'maths', undefined, { exploitable: false })] };

const slug = (id) => id.slice(id.indexOf('.') + 1);
const lot = (notion_id, palier, n) => ({
  set_id: `set_fonda_${slug(notion_id)}_${palier}_01`, notion_id, palier,
  item_ids: Array.from({ length: n }, (_, i) => `it0${i + 1}`),
});
const CATALOGUE = { lots: [lot(A, 'nI', 2), lot(A, 'nF', 3), lot(B, 'nI', 4), lot(B, 'nF', 2), lot('maths.zeta', 'nI', 1)] };

const bandes = (...b) => Object.fromEntries(b.map((x) => [x, { genere: false, bilan: '', justification: '' }]));
const PERIODES = [
  { id: 'P2', libelle: 'P2', du: '2026-11-02', au: '2026-12-18', bandes: bandes('c3', 'c4-fin') },
  { id: 'P3', libelle: 'P3', du: '2027-01-04', au: '2027-02-19', bandes: bandes('c3') },
  { id: 'P4', libelle: 'P4', du: '2027-03-08', au: '2027-04-16', bandes: {} },
];
const VACANCES = [
  { libelle: 'Noël', du: '2026-12-19', au: '2027-01-03', reprise: '2027-01-04' },
  { libelle: 'Hiver', du: '2027-02-20', au: '2027-03-07', reprise: '2027-03-08' },
];

// Dates de test (hors du code sous test : Date est autorisé ici).
const J = 86400000;
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * J).toISOString().slice(0, 10);
function isoWeek(d) {
  const t = new Date(Date.parse(`${plus(d, 3)}T00:00:00Z`)); // jeudi
  return Math.floor((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / (7 * J)) + 1;
}
const periodeDe = (d) => PERIODES.find((p) => p.du <= d && d <= p.au).id;
const semaine = (du, entrees = []) => ({ iso_week: isoWeek(du), du, au: plus(du, 4), periode_id: periodeDe(du), entrees });
const cal = (...lundis) => ({
  version: 2, last_updated: '2026-11-02', annee_scolaire: '2026-2027', zone: 'B', source_vacances: 'fixture',
  vacances: VACANCES, periodes: PERIODES, semaines: lundis.map((d) => semaine(d)),
});

// Réponses anonymes : n réponses à la carte item_id, dont `justes` réussies.
function rep(notion_id, palier, lundi, n, justes, { ts = `${plus(lundi, 1)}T10:00:00Z`, item_id = 'it01', niveau = '6e', ctx = 'df' } = {}) {
  const annee = Number(plus(lundi, 3).slice(0, 4));
  return Array.from({ length: n }, (_, i) => ({
    ts, niveau, defi_id: `defi_${annee}-w${isoWeek(lundi)}_${niveau}_${slug(notion_id)}_${palier}`, notion_id, palier,
    set_id: `set_fonda_${slug(notion_id)}_${palier}_01`, item_id, result: i < justes ? 1 : 0, ctx, rang_local: 1, dt_jours: 0,
  }));
}

const run = ({ evenements = [], calendrier = cal('2026-11-02'), referentiel = REF, catalogue = CATALOGUE, etat = null, aujourdhui }) =>
  orchestrer({ evenements, calendrier, referentiel, catalogue, etat, aujourdhui });

// Menu attendu quand rien n'a encore été servi : A (français, rouge) et B (maths, ambre), au
// palier nI, sur leur unique lot ; T et H n'ont pas de lot (candidats au trou).
const entree = (notion_id, bande) => (notion_id === A
  ? { notion_id: A, matiere: 'français', palier: 'nI', bande, difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, statut: 'publie', set_id: 'set_fonda_alpha_nI_01' }
  : { notion_id: B, matiere: 'maths', palier: 'nI', bande, difficulte: { valeur: 'ambre', source: 'priorite_initiale' }, statut: 'publie', set_id: 'set_fonda_beta_nI_01' });
const MENU_P2 = [entree(A, 'c3'), entree(B, 'c3'), entree(A, 'c4-fin'), entree(B, 'c4-fin')];
const MENU_P3 = [entree(A, 'c3'), entree(B, 'c3')];
const CLES = [[A, 'nI'], [A, 'nF'], [T, 'nI'], [T, 'nF'], [B, 'nI'], [B, 'nF'], [H, 'nI'], [H, 'nF']];
const lundis = (r) => r.calendar.semaines.map((s) => s.du);
const courant = (r) => r.etat_suivant.annees['2026-2027'];
const freq = (r, n, p) => courant(r).frequence.frequences.find((x) => x.notion_id === n && x.palier === p);

function geler(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) geler(v); }
  return o;
}

// --- Cadre ----------------------------------------------------------------------------------

describe('orchestration — cadre', () => {
  test('exports : orchestrer, VERSION_ETAT = 1', () => {
    assert.equal(typeof orchestrer, 'function');
    assert.equal(VERSION_ETAT, 1);
  });

  test('forme des quatre sorties (clés et ordre)', () => {
    const r = run({ evenements: rep(A, 'nI', '2026-11-02', 3, 2), aujourdhui: '2026-11-08' });
    assert.deepEqual(Object.keys(r), ['calendar', 'coverage', 'dashboard', 'etat_suivant']);
    assert.deepEqual(Object.keys(r.coverage), ['version', 'last_updated', 'notions']);
    assert.deepEqual(Object.keys(r.coverage.notions[0]), ['notion_id', 'a_des_fiches', 'n_fiches', 'derniere_passation', 'couleur', 'statut', 'n_reponses_cumulees']);
    assert.deepEqual(Object.keys(r.dashboard), ['version', 'last_updated', 'par_groupe', 'agrege_etablissement']);
    assert.deepEqual(Object.keys(r.dashboard.agrege_etablissement), ['adoption', 'delta_par_notion']);
    assert.deepEqual(Object.keys(r.dashboard.agrege_etablissement.adoption), ['n_profs', 'n_matieres', 'n_jeux', 'n_revisions']);
    assert.deepEqual(Object.keys(r.dashboard.agrege_etablissement.delta_par_notion[0]), ['notion_id', 'palier', 'occurrence_courante', 'occurrence_precedente', 'items_communs', 'delta']);
    assert.deepEqual(Object.keys(r.etat_suivant), ['version', 'annees']);
    assert.deepEqual(Object.keys(courant(r)), ['horloge', 'frequence', 'promotion', 'trou']);
    const ajoutee = r.calendar.semaines.at(-1);
    assert.deepEqual(Object.keys(ajoutee), ['iso_week', 'du', 'au', 'periode_id', 'entrees']);
    assert.deepEqual(Object.keys(ajoutee.entrees[0]), ['notion_id', 'matiere', 'palier', 'bande', 'difficulte', 'statut', 'set_id']);
    assert.equal(r.coverage.version, 1);
    assert.equal(r.dashboard.version, 1);
    assert.equal(r.coverage.last_updated, '2026-11-08');
    assert.equal(r.dashboard.last_updated, '2026-11-08');
  });

  test('pureté : entrées gelées acceptées et inchangées ; aucune horloge (Date piégée)', () => {
    const args = { evenements: rep(A, 'nI', '2026-11-09', 30, 10), calendrier: cal('2026-11-02'), aujourdhui: '2026-11-22' };
    const attendu = run(JSON.parse(JSON.stringify(args)));
    args.etat = attendu.etat_suivant;
    const attendu2 = run(JSON.parse(JSON.stringify(args)));
    geler(args);
    const DateReelle = globalThis.Date;
    // Le module 1 convertit un horodatage en date de Paris par new Date(ms) : seule la lecture de
    // l'horloge (new Date() sans argument, Date.now) est piégée.
    globalThis.Date = function DatePiegee(...a) { if (a.length === 0) throw new Error('horloge lue (new Date)'); return new DateReelle(...a); };
    globalThis.Date.now = () => { throw new Error('horloge lue (Date.now)'); };
    try { assert.deepEqual(run(args), attendu2); } finally { globalThis.Date = DateReelle; }
  });

  test('déterminisme : ordre des événements, des notions et des lots sans effet (octet pour octet)', () => {
    const evenements = [...rep(A, 'nI', '2026-11-09', 30, 10), ...rep(B, 'nI', '2026-11-09', 30, 25), ...rep(T, 'nF', '2026-11-16', 4, 1)];
    const base = { evenements, calendrier: cal('2026-11-02'), aujourdhui: '2026-11-22' };
    const attendu = JSON.stringify(run(base));
    const inverse = (o) => ({ ...o, notions: o.notions && [...o.notions].reverse(), lots: o.lots && [...o.lots].reverse() });
    assert.equal(JSON.stringify(run({ ...base, evenements: [...evenements].reverse() })), attendu);
    assert.equal(JSON.stringify(run({ ...base, referentiel: { notions: [...REF.notions].reverse() } })), attendu);
    assert.equal(JSON.stringify(run({ ...base, catalogue: inverse(CATALOGUE) })), attendu);
  });

  test('rejeu à la même date : calendar, coverage, dashboard inchangés ; l\'état atteint son point fixe au 2e passage', () => {
    const evenements = rep(A, 'nI', '2026-11-09', 30, 10);
    const r1 = run({ evenements, calendrier: cal('2026-11-02', '2026-11-09'), aujourdhui: '2026-11-15' });
    const r2 = run({ evenements, calendrier: r1.calendar, etat: r1.etat_suivant, aujourdhui: '2026-11-15' });
    const r3 = run({ evenements, calendrier: r2.calendar, etat: r2.etat_suivant, aujourdhui: '2026-11-15' });
    assert.deepEqual([r2.calendar, r2.coverage, r2.dashboard], [r1.calendar, r1.coverage, r1.dashboard]);
    assert.deepEqual(r3, r2);
    // Seul écart r1 -> r2 admis : « initial » -> « stable » (premier passage du module 3).
    const sansMouvement = (r) => JSON.stringify(courant(r).frequence.frequences.map(({ mouvement, ...x }) => x));
    assert.equal(sansMouvement(r2), sansMouvement(r1));
    assert.deepEqual([courant(r2).promotion, courant(r2).trou], [courant(r1).promotion, courant(r1).trou]);
  });
});

// --- Cadence et rattrapage (point a) ----------------------------------------------------------

describe('orchestration — cadence et rattrapage (point a)', () => {
  test('cron du dimanche : la semaine suivante est ajoutée avec le menu du module 5 ; last_updated = aujourdhui', () => {
    const calendrier = cal('2026-11-02', '2026-11-09');
    const r = run({ calendrier, aujourdhui: '2026-11-15' });
    assert.deepEqual(lundis(r), ['2026-11-02', '2026-11-09', '2026-11-16']);
    assert.deepEqual(r.calendar.semaines[2], { iso_week: 47, du: '2026-11-16', au: '2026-11-20', periode_id: 'P2', entrees: MENU_P2 });
    assert.equal(r.calendar.last_updated, '2026-11-15');
    assert.deepEqual(r.calendar.semaines.slice(0, 2), calendrier.semaines);
    assert.deepEqual(r.calendar.vacances, VACANCES);
    assert.deepEqual(r.calendar.periodes, PERIODES);
    assert.deepEqual([r.calendar.version, r.calendar.annee_scolaire, r.calendar.zone, r.calendar.source_vacances], [2, '2026-2027', 'B', 'fixture']);
  });

  test('cron en retard (lundi) : la semaine en cours est composée, avec menu', () => {
    const r = run({ calendrier: cal('2026-11-02', '2026-11-09'), aujourdhui: '2026-11-16' });
    assert.deepEqual(lundis(r).at(-1), '2026-11-16');
    assert.deepEqual(r.calendar.semaines.at(-1).entrees, MENU_P2);
  });

  test('samedi puis dimanche : le second passage n\'ajoute rien ; last_updated du calendrier inchangé', () => {
    const r1 = run({ calendrier: cal('2026-11-02', '2026-11-09'), aujourdhui: '2026-11-14' });
    assert.deepEqual(lundis(r1).at(-1), '2026-11-16');
    const r2 = run({ calendrier: r1.calendar, etat: r1.etat_suivant, aujourdhui: '2026-11-15' });
    assert.deepEqual(r2.calendar, r1.calendar);
    assert.equal(r2.calendar.last_updated, '2026-11-14');
    assert.equal(r2.coverage.last_updated, '2026-11-15');
  });

  test('en semaine, calendrier à jour : rien n\'est ajouté, last_updated du calendrier inchangé', () => {
    const calendrier = cal('2026-11-02', '2026-11-09');
    const r = run({ calendrier, aujourdhui: '2026-11-11' });
    assert.deepEqual(r.calendar, calendrier);
    // Le vendredi de la dernière semaine, elle couvre encore aujourdhui : rien n'est ajouté.
    assert.deepEqual(run({ calendrier, aujourdhui: '2026-11-13' }).calendar, calendrier);
  });

  test('un vendredi, la semaine cible qui finit aujourdhui est encore jouable : composée avec menu, pas sautée', () => {
    const r = run({ calendrier: cal('2026-11-02', '2026-11-09'), aujourdhui: '2026-11-20' });
    assert.deepEqual(lundis(r), ['2026-11-02', '2026-11-09', '2026-11-16']);
    assert.deepEqual(r.calendar.semaines[2].entrees, MENU_P2);
  });

  test('deux crons manqués : semaines passées ajoutées SANS entrée, puis la semaine jouable avec menu', () => {
    const calendrier = cal('2026-11-02', '2026-11-09');
    const r = run({ calendrier, aujourdhui: '2026-11-29' });
    assert.deepEqual(lundis(r), ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    assert.deepEqual(r.calendar.semaines.slice(2, 4), [semaine('2026-11-16'), semaine('2026-11-23')]);
    // Rien n'ayant été servi, le module 5 les aurait remplies du même menu : elles sont vides
    // parce qu'elles n'ont jamais été jouées.
    assert.deepEqual(r.calendar.semaines[4].entrees, MENU_P2);
    assert.equal(r.calendar.last_updated, '2026-11-29');
  });

  test('vacances : le dimanche avant, la reprise est composée ; pendant, rien ; rattrapage à travers les vacances', () => {
    const avant = run({ calendrier: cal('2026-12-07', '2026-12-14'), aujourdhui: '2026-12-20' });
    assert.deepEqual(lundis(avant).at(-1), '2027-01-04');
    assert.equal(avant.calendar.semaines.at(-1).periode_id, 'P3');
    const pendant = run({ calendrier: avant.calendar, etat: avant.etat_suivant, aujourdhui: '2026-12-27' });
    assert.deepEqual(pendant.calendar, avant.calendar);
    const manque = run({ calendrier: cal('2026-12-07'), aujourdhui: '2027-01-10' });
    assert.deepEqual(lundis(manque), ['2026-12-07', '2026-12-14', '2027-01-04', '2027-01-11']);
    assert.deepEqual(manque.calendar.semaines.slice(1, 3), [semaine('2026-12-14'), semaine('2027-01-04')]);
    assert.deepEqual(manque.calendar.semaines[3].entrees, MENU_P3);
  });

  test('période cible sans bande active : semaine ajoutée, sans entrée', () => {
    const r = run({ calendrier: cal('2027-02-15'), aujourdhui: '2027-02-21' });
    assert.deepEqual(r.calendar.semaines.at(-1), semaine('2027-03-08'));
  });

  test('fin d\'année (plus de semaine cible) : rien n\'est ajouté, les sorties sont produites', () => {
    const calendrier = cal('2027-04-12');
    const r = run({ calendrier, aujourdhui: '2027-04-25' });
    assert.deepEqual(r.calendar, calendrier);
    assert.equal(r.coverage.notions.length, 4);
    assert.equal(courant(r).horloge, '2027-04-25');
  });

  test('calendrier sans semaine : avant la première période, la première semaine est composée ; après, rattrapage depuis la première période', () => {
    const vide = cal();
    const avant = run({ calendrier: vide, aujourdhui: '2026-11-01' });
    assert.deepEqual(lundis(avant), ['2026-11-02']);
    assert.deepEqual(avant.calendar.semaines[0].entrees, MENU_P2);
    const apres = run({ calendrier: vide, aujourdhui: '2026-11-15' });
    assert.deepEqual(apres.calendar.semaines.slice(0, 2), [semaine('2026-11-02'), semaine('2026-11-09')]);
    assert.deepEqual(lundis(apres), ['2026-11-02', '2026-11-09', '2026-11-16']);
  });

  test('l\'état avance d\'une marche par semaine manquée : deux occurrences rouges -> 4 -> 2 -> 1 (une passe unique donnerait 2)', () => {
    const evenements = [...rep(A, 'nI', '2026-11-02', 30, 10), ...rep(A, 'nI', '2026-11-09', 30, 10)];
    const r = run({ evenements, calendrier: cal('2026-11-02'), aujourdhui: '2026-11-15' });
    assert.deepEqual(lundis(r), ['2026-11-02', '2026-11-09', '2026-11-16']);
    assert.equal(freq(r, A, 'nI').intervalle_semaines, 1);
    assert.equal(freq(r, A, 'nI').occurrence_prise_en_compte, '2026-w46');
  });

  test('calendrier déjà rempli à l\'avance, premier passage : l\'état est reconstitué dimanche par dimanche depuis la rentrée', () => {
    const evenements = [...rep(A, 'nI', '2026-11-02', 30, 10), ...rep(A, 'nI', '2026-11-09', 30, 10)];
    const calendrier = cal('2026-11-02', '2026-11-09', '2026-11-16');
    const r = run({ evenements, calendrier, aujourdhui: '2026-11-15' });
    assert.deepEqual(r.calendar, calendrier);
    assert.deepEqual(freq(r, A, 'nI'), { notion_id: A, palier: 'nI', intervalle_semaines: 1, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w46' });
  });

  test('état en retard sur le calendrier : chaque dimanche manqué est rejoué (vert, vert, puis ambre : 4 -> 6 -> 8 -> 6)', () => {
    const calendrier = cal('2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23');
    const r0 = run({ calendrier, aujourdhui: '2026-11-04' });
    const evenements = [
      ...rep(A, 'nI', '2026-11-02', 30, 30, { ts: '2026-11-05T10:00:00Z' }), ...rep(A, 'nI', '2026-11-09', 30, 30), ...rep(A, 'nI', '2026-11-16', 60, 0),
    ];
    const r = run({ evenements, calendrier, etat: r0.etat_suivant, aujourdhui: '2026-11-22' });
    assert.deepEqual(r.calendar, calendrier);
    // 8 nov. : 30/30 vert (w45) -> 6 ; 15 nov. : 60/60 vert (w46) -> 8 ; 22 nov. : 60/120 ambre (w47) -> 6.
    assert.deepEqual(freq(r, A, 'nI'), { notion_id: A, palier: 'nI', intervalle_semaines: 6, mouvement: 'rappel', occurrence_prise_en_compte: '2026-w47' });
  });

  test('changement de période pendant le rattrapage : le relevé complet de P2 est consigné avant P3', () => {
    const p2a = rep(B, 'nI', '2026-12-07', 30, 12);
    const r1 = run({ evenements: p2a, calendrier: cal('2026-12-07'), aujourdhui: '2026-12-13' });
    const releves = (r) => courant(r).trou.historique.find((x) => x.notion_id === B && x.palier === 'nI').periodes;
    assert.deepEqual(releves(r1), [{ periode_id: 'P2', n_reponses: 30, n_reussites: 12 }]);
    const evenements = [...p2a, ...rep(B, 'nI', '2026-12-14', 20, 8)];
    const r2 = run({ evenements, calendrier: r1.calendar, etat: r1.etat_suivant, aujourdhui: '2027-01-10' });
    assert.deepEqual(lundis(r2).slice(-3), ['2026-12-14', '2027-01-04', '2027-01-11']);
    assert.deepEqual(releves(r2), [{ periode_id: 'P2', n_reponses: 50, n_reussites: 20 }]);
    // Reprise un mercredi : la semaine en cours est composée ; le dimanche manqué (20 déc.) est
    // tout de même rejoué, et P2 est consigné en entier.
    const r3 = run({ evenements, calendrier: r1.calendar, etat: r1.etat_suivant, aujourdhui: '2027-01-06' });
    assert.deepEqual(lundis(r3).slice(-2), ['2026-12-14', '2027-01-04']);
    assert.deepEqual(releves(r3), [{ periode_id: 'P2', n_reponses: 50, n_reussites: 20 }]);
  });

  test('épuisement à travers le rattrapage : premier passage tardif, P2, P3, P4 servies à 30/10 -> 3 relevés et trou par épuisement', () => {
    const evenements = [...rep(B, 'nI', '2026-11-09', 30, 10), ...rep(B, 'nI', '2027-01-11', 30, 10), ...rep(B, 'nI', '2027-03-08', 30, 10)];
    const r = run({ evenements, calendrier: cal('2026-11-02'), aujourdhui: '2027-03-14' });
    assert.deepEqual(courant(r).trou.historique, [{ notion_id: B, palier: 'nI', periodes: [
      { periode_id: 'P2', n_reponses: 30, n_reussites: 10 },
      { periode_id: 'P3', n_reponses: 30, n_reussites: 10 },
      { periode_id: 'P4', n_reponses: 30, n_reussites: 10 },
    ] }]);
    assert.deepEqual(courant(r).trou.trous, [{ notion_id: T, palier: 'nI', type: 'structurel' }, { notion_id: B, palier: 'nI', type: 'epuisement' }]);
    assert.equal(r.coverage.notions.find((x) => x.notion_id === B).couleur, 'trou');
    assert.deepEqual(lundis(r).slice(-2), ['2027-03-08', '2027-03-15']);
    // Deux périodes seulement (passage pendant P3) : pas encore d'épuisement.
    const p3 = run({ evenements: evenements.slice(0, 60), calendrier: cal('2026-11-02'), aujourdhui: '2027-01-17' });
    assert.deepEqual(courant(p3).trou.trous, [{ notion_id: T, palier: 'nI', type: 'structurel' }]);
  });

  test('semaine de référence : première passe et rejeu donnent les mêmes trous, y compris en fin d\'année', () => {
    const r1 = run({ calendrier: cal('2027-03-29', '2027-04-05'), aujourdhui: '2027-04-11' });
    assert.deepEqual(lundis(r1).at(-1), '2027-04-12');
    const r2 = run({ calendrier: r1.calendar, etat: r1.etat_suivant, aujourdhui: '2027-04-11' });
    for (const r of [r1, r2]) {
      assert.deepEqual(courant(r).trou.trous, [{ notion_id: T, palier: 'nI', type: 'structurel' }]);
      assert.equal(r.coverage.notions.find((x) => x.notion_id === T).couleur, 'trou');
    }
    assert.deepEqual(r2.coverage, r1.coverage);
    // Calendrier en avance (référence = 16 nov., suivie d'une autre semaine) : rien n'est réécrit.
    const enAvance = cal('2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23');
    const r3 = run({ calendrier: enAvance, aujourdhui: '2026-11-18' });
    assert.deepEqual(r3.calendar, enAvance);
    assert.deepEqual(courant(r3).trou.trous, [{ notion_id: T, palier: 'nI', type: 'structurel' }]);
  });
});

// --- État (décision B) -------------------------------------------------------------------------

describe('orchestration — état par année scolaire (décision B)', () => {
  const calendrier = cal('2026-11-02', '2026-11-09');
  const evenements = rep(A, 'nI', '2026-11-09', 30, 10);

  test('premier passage (état null) : une seule année ; mémoires = sorties complètes des modules 3, 4, 6 (valeurs en dur)', () => {
    const r = run({ evenements, calendrier, aujourdhui: '2026-11-11' });
    assert.deepEqual(Object.keys(r.etat_suivant.annees), ['2026-2027']);
    const e = courant(r);
    assert.equal(e.horloge, '2026-11-11');
    assert.deepEqual(Object.keys(e.frequence), ['periode_id', 'frequences', 'ignores']);
    assert.deepEqual(Object.keys(e.promotion), ['periode_id', 'paliers', 'ignores']);
    assert.deepEqual(Object.keys(e.trou), ['periode_id', 'trous', 'hors_format', 'historique', 'ignores']);
    assert.deepEqual([e.frequence.periode_id, e.promotion.periode_id, e.trou.periode_id], ['P2', 'P2', 'P2']);
    // Dimanche 8 nov. rejoué (aucune réponse encore), puis 11 nov. : 30/10 rouge sur w46 pour A nI.
    assert.deepEqual(e.frequence.frequences, CLES.map(([notion_id, palier]) => (notion_id === A && palier === 'nI'
      ? { notion_id, palier, intervalle_semaines: 2, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w46' }
      : { notion_id, palier, intervalle_semaines: 4, mouvement: 'stable', occurrence_prise_en_compte: null })));
    assert.deepEqual(e.promotion.paliers, CLES.map(([notion_id, palier]) => ({
      notion_id, palier, passes_vertes: 0, jalon: false, occurrence_prise_en_compte: notion_id === A && palier === 'nI' ? '2026-w46' : null,
    })));
    assert.deepEqual(e.trou.trous, [{ notion_id: T, palier: 'nI', type: 'structurel' }]);
    assert.deepEqual(e.trou.hors_format, [{ notion_id: H, palier: 'nI', type: 'structurel' }]);
    assert.deepEqual(e.trou.historique, [{ notion_id: A, palier: 'nI', periodes: [{ periode_id: 'P2', n_reponses: 30, n_reussites: 10 }] }]);
  });

  test('même année : l\'état précédent est threadé dans les trois modules', () => {
    const r1 = run({ evenements, calendrier, aujourdhui: '2026-11-11' });
    const plus2 = [...evenements, ...rep(A, 'nI', '2026-11-16', 30, 10)];
    const r2 = run({ evenements: plus2, calendrier: r1.calendar, etat: r1.etat_suivant, aujourdhui: '2026-11-18' });
    assert.equal(courant(r2).horloge, '2026-11-18');
    assert.deepEqual(freq(r2, A, 'nI'), { notion_id: A, palier: 'nI', intervalle_semaines: 1, mouvement: 'resserre', occurrence_prise_en_compte: '2026-w47' });
    const promo = courant(r2).promotion.paliers.find((x) => x.notion_id === A && x.palier === 'nI');
    assert.deepEqual(promo, { notion_id: A, palier: 'nI', passes_vertes: 0, jalon: false, occurrence_prise_en_compte: '2026-w47' });
    assert.deepEqual(courant(r2).trou.historique, [{ notion_id: A, palier: 'nI', periodes: [{ periode_id: 'P2', n_reponses: 60, n_reussites: 20 }] }]);
  });

  test('nouvelle année scolaire : état neuf ; les autres années recopiées telles quelles, clés triées', () => {
    const autre = run({ evenements, calendrier, aujourdhui: '2026-11-11' }).etat_suivant.annees['2026-2027'];
    const etat = { version: 1, annees: { '2027-2028': { non: 'lu' }, '2025-2026': autre } };
    const r = run({ evenements: [...evenements, ...rep(A, 'nI', '2026-11-16', 30, 10)], calendrier, etat, aujourdhui: '2026-11-18' });
    const neuf = run({ evenements: [...evenements, ...rep(A, 'nI', '2026-11-16', 30, 10)], calendrier, aujourdhui: '2026-11-18' });
    assert.deepEqual(Object.keys(r.etat_suivant.annees), ['2025-2026', '2026-2027', '2027-2028']);
    assert.deepEqual(r.etat_suivant.annees['2025-2026'], autre);
    assert.deepEqual(r.etat_suivant.annees['2027-2028'], { non: 'lu' });
    assert.deepEqual(courant(r), courant(neuf));
    assert.deepEqual([r.calendar, r.coverage, r.dashboard], [neuf.calendar, neuf.coverage, neuf.dashboard]);
  });

  test('horloge : égale à aujourdhui acceptée ; postérieure -> TypeError (passages dans l\'ordre)', () => {
    const r1 = run({ evenements, calendrier, aujourdhui: '2026-11-11' });
    assert.doesNotThrow(() => run({ evenements, calendrier, etat: r1.etat_suivant, aujourdhui: '2026-11-11' }));
    assert.throws(() => run({ evenements, calendrier, etat: r1.etat_suivant, aujourdhui: '2026-11-10' }), TypeError);
  });

  test('fail-fast sur la forme de l\'état (TypeError) ; les autres années ne sont pas lues', () => {
    const ok = run({ evenements, calendrier, aujourdhui: '2026-11-11' }).etat_suivant;
    const cour = ok.annees['2026-2027'];
    const sans = (k) => { const { [k]: _, ...reste } = cour; return reste; };
    const mauvais = [
      'etat', 42, [], { annees: ok.annees }, { version: 2, annees: ok.annees }, { version: 1 }, { version: 1, annees: [] },
      { version: 1, annees: null }, { version: 1, annees: { '2026': cour } }, { version: 1, annees: { '2026-2027': null } },
      { version: 1, annees: { '2026-2027': [] } }, { version: 1, annees: { '2026-2027': { ...cour, horloge: '2026-02-30' } } },
      { version: 1, annees: { '2026-2027': sans('horloge') } }, { version: 1, annees: { '2026-2027': sans('frequence') } },
      { version: 1, annees: { '2026-2027': sans('promotion') } }, { version: 1, annees: { '2026-2027': sans('trou') } },
      { version: 1, annees: { '2026-2027': { ...cour, trou: [] } } },
    ];
    for (const etat of mauvais) assert.throws(() => run({ evenements, calendrier, etat, aujourdhui: '2026-11-11' }), TypeError, JSON.stringify(etat).slice(0, 80));
    assert.doesNotThrow(() => run({ evenements, calendrier, etat: { version: 1, annees: { ...ok.annees, '2025-2026': 'quelconque' } }, aujourdhui: '2026-11-11' }));
  });
});

// --- coverage.json (point b) ------------------------------------------------------------------

describe('orchestration — coverage.json (point b)', () => {
  // Calendrier à jour (rien n'est composé) ; état patché : A promue (jalon nI), B acquise (deux jalons).
  const calendrier = cal('2026-11-02', '2026-11-09', '2026-11-16');
  const evenements = [
    ...rep(A, 'nI', '2026-11-02', 10, 5), ...rep(A, 'nI', '2026-11-09', 30, 18), ...rep(A, 'nF', '2026-11-16', 5, 5),
    ...rep(B, 'nI', '2026-11-09', 30, 24), ...rep(H, 'nI', '2026-11-09', 30, 30), ...rep('maths.zeta', 'nI', '2026-11-09', 7, 7),
  ];
  const aujourdhui = '2026-11-18';
  function etatPatche() {
    const e = JSON.parse(JSON.stringify(run({ calendrier, aujourdhui: '2026-11-04' }).etat_suivant));
    for (const x of e.annees['2026-2027'].promotion.paliers) {
      if ((x.notion_id === A && x.palier === 'nI') || x.notion_id === B) Object.assign(x, { passes_vertes: 2, jalon: true, occurrence_prise_en_compte: '2026-w44' });
    }
    return e;
  }
  const r = run({ evenements, calendrier, etat: etatPatche(), aujourdhui });
  const ligne = (id) => r.coverage.notions.find((x) => x.notion_id === id);

  test('une ligne par notion du référentiel, triée par notion_id (unités de code)', () => {
    assert.deepEqual(r.coverage.notions.map((x) => x.notion_id), [A, T, B, H]);
    assert.deepEqual(r.calendar, calendrier);
  });

  test('a_des_fiches / n_fiches = lots / cartes (item_ids) du catalogue ; lot hors référentiel ignoré', () => {
    assert.deepEqual([A, B, T, H].map((id) => [ligne(id).a_des_fiches, ligne(id).n_fiches]), [[true, 5], [true, 6], [false, 0], [false, 0]]);
  });

  test('derniere_passation = occurrence la plus récente, tous paliers ; null sans réponse', () => {
    assert.deepEqual([A, B, T, H].map((id) => ligne(id).derniere_passation), ['2026-w47', '2026-w46', null, '2026-w46']);
  });

  test('couleur = pire des paliers (rouge > ambre > vert > gris) ; « trou » si un palier est un trou ; hors format jamais « trou »', () => {
    // A : nI ambre (23/40, stats) + nF rouge (priorité, sous le seuil) -> rouge.
    // B : nI vert (24/30) + nF ambre (priorité) -> ambre. H : nI vert (30/30) + nF gris (sans priorité) -> vert.
    // T : trou structurel (due, sans lot). H est aussi due sans lot, mais hors format.
    assert.deepEqual([A, B, T, H].map((id) => ligne(id).couleur), ['rouge', 'ambre', 'trou', 'vert']);
    assert.deepEqual(courant(r).trou.hors_format.map((x) => x.notion_id), [H]);
  });

  test('statut : hors_format > acquise (tous jalons) > promue (au moins un) > en_cours', () => {
    assert.deepEqual([A, B, T, H].map((id) => ligne(id).statut), ['promue', 'acquise', 'en_cours', 'hors_format']);
  });

  test('n_reponses_cumulees = réponses de la période en cours, tous paliers', () => {
    assert.deepEqual([A, B, T, H].map((id) => ligne(id).n_reponses_cumulees), [45, 30, 0, 30]);
  });

  test('catalogue : item_ids non tableau -> TypeError', () => {
    const catalogue = { lots: [...CATALOGUE.lots.slice(1), { ...CATALOGUE.lots[0], item_ids: 'it01' }] };
    assert.throws(() => run({ calendrier, catalogue, aujourdhui }), TypeError);
  });
});

// --- dashboard.json (point c, décision A) -----------------------------------------------------

describe('orchestration — dashboard.json (point c)', () => {
  const calendrier = cal('2026-11-02', '2026-11-09', '2026-11-16');
  const evenements = [
    ...rep(A, 'nI', '2026-11-02', 10, 5), ...rep(A, 'nI', '2026-11-09', 30, 18), ...rep(A, 'nF', '2026-11-16', 5, 5),
    ...rep(B, 'nI', '2026-11-09', 30, 24), ...rep('maths.zeta', 'nI', '2026-11-09', 7, 7),
  ];
  const r = run({ evenements, calendrier, aujourdhui: '2026-11-18' });
  const d = r.dashboard.agrege_etablissement;

  test('par_groupe reste vide (reporté : le moteur est interniveau)', () => {
    assert.deepEqual(r.dashboard.par_groupe, []);
  });

  test('adoption : n_profs et n_jeux non calculables -> null ; n_matieres et n_revisions sur la période, hors référentiel exclu', () => {
    assert.deepEqual(d.adoption, { n_profs: null, n_matieres: 2, n_jeux: null, n_revisions: 75 });
    const fr = run({ evenements: rep(A, 'nI', '2026-11-09', 3, 1), calendrier, aujourdhui: '2026-11-18' });
    assert.deepEqual(fr.dashboard.agrege_etablissement.adoption, { n_profs: null, n_matieres: 1, n_jeux: null, n_revisions: 3 });
    const avant = run({ evenements: rep(A, 'nI', '2026-11-09', 3, 1), calendrier: cal(), aujourdhui: '2026-11-01' });
    assert.deepEqual(avant.dashboard.agrege_etablissement.adoption, { n_profs: null, n_matieres: 0, n_jeux: null, n_revisions: 0 });
    // Réponses de P2 seulement, aujourdhui en P3 : entrée d'agrégation présente, 0 réponse sur la période.
    const p3 = run({ evenements: rep(A, 'nI', '2026-11-09', 3, 1), calendrier: cal('2027-01-04'), aujourdhui: '2027-01-06' });
    assert.deepEqual(p3.dashboard.agrege_etablissement.adoption, { n_profs: null, n_matieres: 0, n_jeux: null, n_revisions: 0 });
  });

  test('delta_par_notion : une ligne par (notion, palier) du référentiel, repris de l\'agrégation ; absent -> null', () => {
    assert.deepEqual(d.delta_par_notion.map((x) => [x.notion_id, x.palier]), [[A, 'nI'], [A, 'nF'], [T, 'nI'], [T, 'nF'], [B, 'nI'], [B, 'nF'], [H, 'nI'], [H, 'nF']]);
    assert.deepEqual(d.delta_par_notion[0], { notion_id: A, palier: 'nI', occurrence_courante: '2026-w46', occurrence_precedente: '2026-w45', items_communs: 1, delta: 18 / 30 - 5 / 10 });
    assert.deepEqual(d.delta_par_notion[1], { notion_id: A, palier: 'nF', occurrence_courante: '2026-w47', occurrence_precedente: null, items_communs: 0, delta: null });
    assert.deepEqual(d.delta_par_notion[2], { notion_id: T, palier: 'nI', occurrence_courante: null, occurrence_precedente: null, items_communs: 0, delta: null });
  });
});

// --- Écriture du menu dans calendar.json ------------------------------------------------------

describe('orchestration — écriture du menu', () => {
  test('difficulté « gris » (notion sans priorité, sous le seuil) -> TypeError, jamais écrite', () => {
    const G = 'fr.gamma';
    const referentiel = { notions: [notion(G, 'français', undefined)] };
    const catalogue = { lots: [lot(G, 'nI', 2)] };
    assert.throws(() => run({ referentiel, catalogue, calendrier: cal('2026-11-02'), aujourdhui: '2026-11-08' }), TypeError);
    // Même notion, calendrier à jour : rien n'est écrit, aucune erreur.
    assert.doesNotThrow(() => run({ referentiel, catalogue, calendrier: cal('2026-11-02'), aujourdhui: '2026-11-04' }));
  });
});

// --- Entrées contrôlées ici -------------------------------------------------------------------

describe('orchestration — entrées (fail-fast)', () => {
  test('aujourdhui, calendrier.annee_scolaire, periodes, semaines -> TypeError', () => {
    for (const aujourdhui of [undefined, '2026-02-30', '2026-11-4', 20261104]) assert.throws(() => run({ aujourdhui }), TypeError, String(aujourdhui));
    const c = cal('2026-11-02');
    for (const calendrier of [null, [], { ...c, annee_scolaire: undefined }, { ...c, annee_scolaire: '2026/2027' }, { ...c, semaines: {} }, { ...c, periodes: [] }]) {
      assert.throws(() => run({ calendrier, aujourdhui: '2026-11-08' }), TypeError);
    }
    assert.throws(() => orchestrer(), TypeError);
  });

  test('continuité du calendrier : trou, doublon, désordre ou semaine en vacances -> TypeError ; vacances sautées et première semaine libre acceptées', () => {
    for (const lundis of [['2026-11-02', '2026-12-07'], ['2026-11-02', '2026-11-16'], ['2026-11-09', '2026-11-09'], ['2026-11-16', '2026-11-09'], ['2026-12-14', '2027-01-11']]) {
      assert.throws(() => run({ calendrier: cal(...lundis), aujourdhui: '2026-12-06' }), TypeError, lundis.join(' -> '));
    }
    const enVacances = cal('2026-12-14');
    enVacances.semaines.push({ ...semaine('2026-12-14'), du: '2026-12-21', au: '2026-12-25', iso_week: 52 });
    assert.throws(() => run({ calendrier: enVacances, aujourdhui: '2026-12-06' }), TypeError);
    assert.doesNotThrow(() => run({ calendrier: cal('2026-12-14', '2027-01-04', '2027-01-11'), aujourdhui: '2027-01-13' }));
    assert.doesNotThrow(() => run({ calendrier: cal('2026-11-23', '2026-11-30'), aujourdhui: '2026-12-02' }));
  });
});

// --- Données réelles ---------------------------------------------------------------------------

describe('orchestration — données réelles du dépôt', () => {
  const donnee = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
  const referentiel = donnee('referentiel.json');
  const catalogue = donnee('catalogue-fonda.json');
  const calendrier = donnee('calendar.json');

  test('le calendar.json produit reste valide (validerCalendrier), avec et sans menu', () => {
    const tronque = { ...calendrier, semaines: calendrier.semaines.filter((s) => s.du <= '2026-11-30') };
    for (const [c, aujourdhui] of [[tronque, '2026-12-06'], [calendrier, '2027-03-10'], [calendrier, '2027-03-24']]) {
      const r = orchestrer({ evenements: [], calendrier: c, referentiel, catalogue, etat: null, aujourdhui });
      assert.ok(r.calendar.semaines.length > c.semaines.length, aujourdhui);
      assert.deepEqual(validerCalendrier(r.calendar, { referentiel, catalogue }), { valide: true }, aujourdhui);
    }
    const r = orchestrer({ evenements: [], calendrier: tronque, referentiel, catalogue, etat: null, aujourdhui: '2026-12-06' });
    assert.ok(r.calendar.semaines.at(-1).entrees.length > 0);
  });

  test('P4 simulée (c3, c4-milieu, c4-fin) avec publics.json : calendrier valide, lots 6e à c3 seulement (phase 2)', () => {
    const publics = donnee('publics.json');
    const b = { genere: false, bilan: '', justification: '' };
    const c = JSON.parse(JSON.stringify(calendrier));
    c.periodes.find((p) => p.id === 'P4').bandes = { c3: b, 'c4-fin': b, 'c4-milieu': b };
    const reserve = (s) => Object.prototype.hasOwnProperty.call(publics.reserves, s);
    for (const aujourdhui of ['2027-03-10', '2027-03-17', '2027-03-24']) {
      const r = orchestrer({ evenements: [], calendrier: c, referentiel, catalogue, etat: null, aujourdhui, publics });
      assert.deepEqual(validerCalendrier(r.calendar, { referentiel, catalogue, publics }), { valide: true }, aujourdhui);
      const s = r.calendar.semaines.at(-1);
      assert.equal(s.periode_id, 'P4', aujourdhui);
      assert.deepEqual([...new Set(s.entrees.map((e) => e.bande))].sort(), ['c3', 'c4-fin', 'c4-milieu'], aujourdhui);
      for (const e of s.entrees) if (e.bande !== 'c3') assert.ok(!reserve(e.set_id), `${aujourdhui} ${e.bande} ${e.set_id}`);
      // Même notion et même palier pour toutes les bandes (modèle interniveau, §1).
      const parBande = (bande) => s.entrees.filter((e) => e.bande === bande).map((e) => `${e.notion_id}|${e.palier}`).sort();
      assert.deepEqual(parBande('c4-milieu'), parBande('c3'), aujourdhui);
      assert.deepEqual(parBande('c4-fin'), parBande('c3'), aujourdhui);
    }
  });

  test('coverage : les 12 notions ; les 3 non exploitables en hors_format, jamais « trou »', () => {
    const r = orchestrer({ evenements: [], calendrier, referentiel, catalogue, etat: null, aujourdhui: '2026-12-20' });
    assert.equal(r.coverage.notions.length, referentiel.notions.length);
    for (const n of r.coverage.notions.filter((x) => x.statut === 'hors_format')) assert.notEqual(n.couleur, 'trou');
    assert.equal(r.coverage.notions.filter((x) => x.statut === 'hors_format').length, 3);
  });
});
