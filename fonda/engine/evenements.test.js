// Suite de tests — émission d'événements Box-FONDA (T3).
// Référence : docs/PRD-Box-FONDA.md §3.2, §5.1, §6 ; docs/SPEC-moteur-a.md §6 (niveau,
// grammaire du defi_id, décision 1b = B) ; AGENTS.md G2/G3.
// Écrite à partir de la table de cas-limites validée par Éric, AVANT l'implémentation
// (fonda/engine/evenements.js). Zéro dépendance, test runner natif Node.
//
// Usage : node --test fonda/engine/evenements.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  soumettreTentative,
  parserDefiId,
  niveauEstValide,
  NIVEAUX,
  ctxEstValide,
  formeEvenementPlausible,
  CLE_MESURE,
} = require('./evenements.js');

const REFERENTIEL = require('../data/referentiel.json');
const NOTION_IDS = new Set(REFERENTIEL.notions.map((n) => n.id));

function lireFile(stockage) {
  const brut = stockage.getItem(CLE_MESURE);
  return brut ? JSON.parse(brut).file : [];
}

// --- Stockage factice (zéro dépendance, pas de vrai localStorage) ----------------

function creerStockageFactice() {
  const data = new Map();
  return {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
    _brut: data, // accès direct pour les assertions de test
  };
}

function creerStockageIndisponible() {
  return {
    getItem() { throw new Error('SecurityError: stockage bloqué'); },
    setItem() { throw new Error('SecurityError: stockage bloqué'); },
  };
}

const CONTEXTE_BASE = {
  defiId: 'defi_2026-w41_6e_resolution-problemes_nI',
  niveau: '6e',
  itemId: 'it01',
  setId: 'box_fonda_test01',
  notionId: 'maths.resolution-problemes',
  palier: 'nI',
  ctx: 'classe',
  reussite: true,
  scored: true,
  notionIdsConnus: NOTION_IDS,
};

function soumettre(overrides = {}, stockage = creerStockageFactice(), maintenant = () => new Date('2026-10-05T10:23:41Z')) {
  return soumettreTentative({ ...CONTEXTE_BASE, ...overrides, stockage, maintenant });
}

describe('cas 1 — soumission admissible : event conforme, rang_local 1, dt_jours null, ts arrondi à l\'heure', () => {
  test('niveau = celui de l\'appelant (sélecteur), result=1, conforme au validateur T1', () => {
    const r = soumettre();
    assert.equal(r.emis, true);
    assert.equal(r.event.niveau, '6e');
    assert.equal(r.event.result, 1);
    assert.equal(r.event.rang_local, 1);
    assert.equal(r.event.dt_jours, null);
  });

  test('ts arrondi à l\'heure : minutes/secondes/ms à 00, quel que soit l\'horloge injectée', () => {
    // maintenant() renvoie volontairement une date NON ronde (10:23:41) pour prouver
    // que soumettreTentative tronque bien, et ne se contente pas de recopier une
    // horloge qui serait déjà à l'heure pile par coïncidence.
    const r = soumettre();
    const d = new Date(r.event.ts);
    assert.equal(d.getUTCMinutes(), 0);
    assert.equal(d.getUTCSeconds(), 0);
    assert.equal(d.getUTCMilliseconds(), 0);
  });

  test('(doc point 3) la troncature est une garantie de CONSTRUCTION (soumettreTentative), pas du schéma générique : validerEvenement() seul accepte un ts non tronqué', () => {
    const { validerEvenement } = require('../scripts/validate.js');
    const evenementNonTronque = { ...soumettre().event, ts: '2026-10-05T10:23:41.000Z' };
    // Délibéré : validerEvenement() sert aussi à valider fixtures/events.sample.json,
    // dont les horodatages synthétiques ont des minutes arbitraires — lui imposer la
    // troncature casserait cette fixture T1. La garantie anti-réidentification vient
    // UNIQUEMENT de la construction côté T3, pas du schéma partagé.
    assert.equal(validerEvenement(evenementNonTronque, NOTION_IDS).valide, true);
  });

  test('result=0 quand la réponse n\'est pas réussie', () => {
    const r = soumettre({ reussite: false });
    assert.equal(r.event.result, 0);
  });

  test('l\'événement contient EXACTEMENT les 11 champs du schéma, rien d\'autre', () => {
    const r = soumettre();
    assert.deepEqual(
      Object.keys(r.event).sort(),
      ['ctx', 'defi_id', 'dt_jours', 'item_id', 'niveau', 'notion_id', 'palier', 'rang_local', 'result', 'set_id', 'ts'],
    );
  });
});

describe('cas 2/13 — un vote par (defi_id, item_id) : rechargement / double-clic / deux onglets sur le même store', () => {
  test('2e soumission identique (même defi_id, même item_id) -> aucun 2e event', () => {
    const stockage = creerStockageFactice();
    const r1 = soumettre({}, stockage);
    const r2 = soumettre({}, stockage);
    assert.equal(r1.emis, true);
    assert.equal(r2.emis, false);
    assert.equal(r2.raison, 'deja_vote');
    assert.equal(lireFile(stockage).length, 1);
  });

  test('deux "onglets" (deux appels successifs sur le MÊME store partagé) -> un seul event', () => {
    const stockagePartage = creerStockageFactice();
    const onglet1 = soumettre({}, stockagePartage);
    const onglet2 = soumettre({}, stockagePartage);
    assert.equal([onglet1.emis, onglet2.emis].filter(Boolean).length, 1);
    assert.equal(lireFile(stockagePartage).length, 1);
  });

  test('clé de verrou CANONIQUE écrite en dur : (année, semaine numérique, set_id, item_id), sans le niveau', () => {
    const stockage = creerStockageFactice();
    soumettre({}, stockage);
    assert.deepEqual(Object.keys(JSON.parse(stockage.getItem(CLE_MESURE)).verrous), ['[2026,41,"box_fonda_test01","it01"]']);
  });

  test('w5 puis w05 (même occurrence, deux écritures) -> deja_vote', () => {
    const stockage = creerStockageFactice();
    const r1 = soumettre({ defiId: 'defi_2026-w5_6e_resolution-problemes_nI' }, stockage);
    const r2 = soumettre({ defiId: 'defi_2026-w05_6e_resolution-problemes_nI' }, stockage);
    assert.equal(r1.emis, true);
    assert.deepEqual(r2, { emis: false, raison: 'deja_vote' });
    assert.equal(lireFile(stockage).length, 1);
  });

  test('rebascule de niveau (lien 6e puis lien 5e, même carte, même semaine) -> deja_vote', () => {
    const stockage = creerStockageFactice();
    const r1 = soumettre({ defiId: 'defi_2026-w41_6e_resolution-problemes_nI', niveau: '6e' }, stockage);
    const r2 = soumettre({ defiId: 'defi_2026-w41_5e_resolution-problemes_nI', niveau: '5e' }, stockage);
    assert.equal(r1.emis, true);
    assert.deepEqual(r2, { emis: false, raison: 'deja_vote' });
    assert.equal(lireFile(stockage).length, 1);
  });

  test('autre carte (autre set_id) ou autre année, même semaine : votes distincts', () => {
    const stockage = creerStockageFactice();
    assert.equal(soumettre({}, stockage).emis, true);
    assert.equal(soumettre({ setId: 'box_fonda_test02' }, stockage).emis, true);
    assert.equal(soumettre({ defiId: 'defi_2027-w41_6e_resolution-problemes_nI' }, stockage, () => new Date('2027-10-12T10:00:00Z')).emis, true);
    assert.equal(lireFile(stockage).length, 3);
  });
});

describe('clé de stockage fonda_evt_mesure_v2 : les données à l\'ancienne clé sont ignorées, jamais mélangées', () => {
  test('CLE_MESURE écrite en dur', () => {
    assert.equal(CLE_MESURE, 'fonda_evt_mesure_v2');
  });

  test('un ancien blob (verrou et file à l\'ancienne clé) n\'empêche pas le vote et reste intact', () => {
    const stockage = creerStockageFactice();
    const ancien = JSON.stringify({ verrous: { '["defi_2026-w41_6e_resolution-problemes_nI","it01"]': true }, historique: {}, file: [{ grp: '601' }] });
    stockage.setItem('fonda_evt_mesure', ancien);
    const r = soumettre({}, stockage);
    assert.equal(r.emis, true);
    assert.equal(r.event.rang_local, 1);
    assert.equal(stockage.getItem('fonda_evt_mesure'), ancien);
    assert.deepEqual(lireFile(stockage), [r.event]);
  });
});

describe('ordre des rejets cumulés : non_score > contexte_invalide > defi_id_invalide > niveau_invalide > contexte_incomplet > identifiant_invalide > defi_id_incoherent > stockage', () => {
  const INCOHERENT = 'defi_2026-w41_6e_comprendre-consigne_nI';
  const horlogeInvalide = () => new Date('invalide');
  const cas = [
    ['non_score', { scored: false, ctx: 'x', defiId: 'x', niveau: 'x', itemId: undefined, setId: 'a b' }, true],
    ['contexte_invalide', { ctx: 'x', defiId: 'x', niveau: 'x', itemId: undefined, setId: 'a b' }, true],
    ['defi_id_invalide', { defiId: 'x', niveau: 'x', itemId: undefined, setId: 'a b' }, true],
    ['niveau_invalide', { niveau: 'x', itemId: undefined, setId: 'a b', defiId: INCOHERENT }, true],
    ['contexte_incomplet', { itemId: undefined, setId: 'a b', defiId: INCOHERENT }, true],
    ['identifiant_invalide', { setId: 'a b', defiId: INCOHERENT }, true],
    ['defi_id_incoherent', { defiId: INCOHERENT }, true],
    ['stockage_indisponible', {}, true],
  ];
  for (const [raison, overrides, stockageEnPanne] of cas) {
    test(`${raison} prime sur toutes les erreurs suivantes`, () => {
      const stockage = stockageEnPanne ? creerStockageIndisponible() : creerStockageFactice();
      assert.deepEqual(soumettre(overrides, stockage, horlogeInvalide), { emis: false, raison });
    });
  }
});

describe('cas 3 — seconde chance (scored:false) : aucune émission, aucune écriture, rang_local inchangé', () => {
  test('scored:false -> emis:false, raison non_score, storage totalement intact', () => {
    const stockage = creerStockageFactice();
    const r = soumettre({ scored: false }, stockage);
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'non_score');
    assert.equal(stockage.getItem(CLE_MESURE), null);
  });

  test('1re tentative scorée, puis "seconde chance" sur le même item -> rang_local de la tentative suivante reste 2, pas 3', () => {
    const stockage = creerStockageFactice();
    soumettre({}, stockage); // 1re tentative, scored
    soumettre({ scored: false, reussite: true }, stockage); // seconde chance, ignorée
    const suivante = soumettre(
      { defiId: 'defi_2026-w42_6e_resolution-problemes_nI' }, // occurrence suivante
      stockage,
      () => new Date('2026-10-12T10:00:00Z'),
    );
    assert.equal(suivante.event.rang_local, 2);
  });
});

describe('cas 4 — même item, occurrence suivante (autre defi_id) : nouvel event, rang_local 2, dt_jours > 0', () => {
  test('rang_local incrémente, dt_jours = jours écoulés entier >= 0', () => {
    const stockage = creerStockageFactice();
    soumettre({}, stockage, () => new Date('2026-10-05T10:00:00Z'));
    const r2 = soumettre(
      { defiId: 'defi_2026-w42_6e_resolution-problemes_nI' },
      stockage,
      () => new Date('2026-10-12T14:00:00Z'),
    );
    assert.equal(r2.emis, true);
    assert.equal(r2.event.rang_local, 2);
    assert.equal(r2.event.dt_jours, 7);
    assert.equal(Number.isInteger(r2.event.dt_jours), true);
  });
});

describe('cas 1b/5 — niveau : fourni par l\'appelant (sélecteur), validé dans {6e,5e,4e,3e}, jamais tiré du defi_id', () => {
  test('(1b = B) defi_id en 6e, niveau 4e du sélecteur -> émis, event.niveau = 4e (le désaccord n\'invalide pas)', () => {
    const r = soumettre({ niveau: '4e' });
    assert.equal(r.emis, true);
    assert.equal(r.event.niveau, '4e');
    assert.equal(r.event.defi_id, 'defi_2026-w41_6e_resolution-problemes_nI');
  });

  test('niveau absent ou hors ensemble -> niveau_invalide, aucune écriture', () => {
    for (const niveau of [undefined, null, '', '6', '6E', '6e ', '2nde', 'cm2', 6, '601']) {
      const stockage = creerStockageFactice();
      const r = soumettre({ niveau }, stockage);
      assert.deepEqual(r, { emis: false, raison: 'niveau_invalide' }, `niveau=${JSON.stringify(niveau)}`);
      assert.equal(stockage._brut.size, 0);
    }
  });

  test('niveauEstValide accepte exactement les 4 niveaux ; NIVEAUX est gelé', () => {
    assert.deepEqual(NIVEAUX, ['6e', '5e', '4e', '3e']);
    assert.equal(Object.isFrozen(NIVEAUX), true);
    for (const n of ['6e', '5e', '4e', '3e']) assert.equal(niveauEstValide(n), true);
    for (const n of ['2e', '6E', ' 6e', '601', '', undefined, null, 6]) assert.equal(niveauEstValide(n), false);
  });

  test('ordre des contrôles : defi_id invalide prime sur niveau invalide', () => {
    assert.equal(soumettre({ defiId: 'x', niveau: 'x' }).raison, 'defi_id_invalide');
  });
});

describe('cas 6 — ctx : seuls df/maison/classe émettent', () => {
  test('ctx="autre" -> aucun event', () => {
    const r = soumettre({ ctx: 'autre' });
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'contexte_invalide');
  });

  test('ctxEstValide couvre exactement df/maison/classe', () => {
    assert.equal(ctxEstValide('df'), true);
    assert.equal(ctxEstValide('maison'), true);
    assert.equal(ctxEstValide('classe'), true);
    assert.equal(ctxEstValide('autre'), false);
    assert.equal(ctxEstValide(undefined), false);
  });
});

describe('cas 7 — liste blanche stricte : un champ hors schéma est toujours rejeté', () => {
  const { validerEvenement } = require('../scripts/validate.js');

  test('un champ nominatif ou technique (eleve, nom, ip, uuid, email) rend l\'événement invalide', () => {
    const base = soumettre().event;
    for (const champ of ['eleve', 'nom', 'ip', 'uuid', 'email']) {
      const corrompu = { ...base, [champ]: 'x' };
      const v = validerEvenement(corrompu, NOTION_IDS);
      assert.equal(v.valide, false, `champ "${champ}" aurait dû être rejeté`);
    }
  });

  test('un paramètre étranger passé à soumettreTentative (ex. nomEleve) ne fuite jamais dans l\'event construit', () => {
    const r = soumettre({ nomEleve: 'Dupont' });
    assert.equal('nomEleve' in r.event, false);
  });

  test('(critique Codex) un échec de validation ne renvoie jamais la valeur fautive à l\'appelant', () => {
    // Notion bien formée et cohérente avec le defi_id, mais absente du référentiel :
    // seul le validateur T1 la refuse.
    const r = soumettre({ notionId: 'maths.qui-n-existe-pas', defiId: 'defi_2026-w41_6e_qui-n-existe-pas_nI' });
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'event_invalide');
    assert.equal('erreurs' in r, false);
    assert.equal(JSON.stringify(r).includes('qui-n-existe-pas'), false);
  });
});

describe('(critique Codex) garde-fou de NATURE sur itemId/setId/notionId : pas de texte libre, jamais un contrôle de format métier', () => {
  test('espace, longueur excessive, ou caractère hors [A-Za-z0-9._-] -> identifiant_invalide', () => {
    for (const champ of ['itemId', 'setId', 'notionId']) {
      for (const valeur of ['Dupont Jean', 'a'.repeat(65), 'nom;élève', 'commentaire libre ici']) {
        const r = soumettre({ [champ]: valeur });
        assert.equal(r.emis, false, `${champ}="${valeur}"`);
        assert.equal(r.raison, 'identifiant_invalide', `${champ}="${valeur}"`);
      }
    }
  });

  test('un identifiant technique plausible (lettres/chiffres/._-, <=64) passe, sans vérification sémantique', () => {
    const r = soumettre({
      itemId: 'it_02.v1-b', setId: 'box-fonda-test01', notionId: 'notion.inexistante-mais-bien-formee',
      defiId: 'defi_2026-w41_6e_inexistante-mais-bien-formee_nI', notionIdsConnus: undefined,
    });
    // "bien formé" au sens syntaxique n'implique pas "valide au sens référentiel" :
    // sans notionIdsConnus, ce module ne vérifie QUE la nature, jamais l'existence.
    assert.equal(r.emis, true);
  });
});

describe('cas 8 — defi_id inconnu / absent / malformé : aucun event, pas d\'occurrence fabriquée', () => {
  test('defi_id absent, vide, ou ne respectant pas le format', () => {
    for (const defiId of [
      undefined, null, '', 'nimporte-quoi', 'defi_2026-w41_fractions',
      'defi_2026-w41_601_resolution-problemes', // ancien format (classe, sans palier)
      'defi_2026-w41_6e_resolution-problemes', // sans palier
      'defi_2026-w41_2nde_resolution-problemes_nI', 'defi_2026-w41_6E_resolution-problemes_nI', // jeton de niveau
      'defi_2026-w41_6e_resolution-problemes_n0', 'defi_2026-w41_6e_resolution-problemes_nf', // palier
      'defi_2026-w0_6e_resolution-problemes_nI', 'defi_2026-w54_6e_resolution-problemes_nI',
      'defi_2027-w53_6e_resolution-problemes_nI', // 2027 n'a que 52 semaines ISO
      'defi_202-w41_6e_resolution-problemes_nI', 'defi_2026-w41_6e_Resolution-problemes_nI',
      'defi_2026-w41_6e_resolution-problemes_nI ',
    ]) {
      const r = soumettre({ defiId });
      assert.equal(r.emis, false);
      assert.equal(r.raison, 'defi_id_invalide', `defiId=${JSON.stringify(defiId)}`);
    }
  });

  test('parserDefiId : les 5 segments, ou null (semaine ISO inexistante comprise)', () => {
    assert.deepEqual(parserDefiId('defi_2026-w41_6e_resolution-problemes_nI'), {
      annee: '2026', semaine: '41', niveau: '6e', notionSlug: 'resolution-problemes', palier: 'nI',
    });
    assert.deepEqual(parserDefiId('defi_2026-w53_3e_comprendre-consigne_nF'), {
      annee: '2026', semaine: '53', niveau: '3e', notionSlug: 'comprendre-consigne', palier: 'nF',
    }); // 2026 a 53 semaines ISO
    assert.deepEqual(parserDefiId('defi_2020-w53_5e_x_nI'), { annee: '2020', semaine: '53', niveau: '5e', notionSlug: 'x', palier: 'nI' }); // bissextile commençant un mercredi
    assert.equal(parserDefiId('defi_2027-w53_6e_x_nI'), null);
    assert.equal(parserDefiId('defi_2026-w00_6e_x_nI'), null);
    assert.equal(parserDefiId('defi_2026-w41_601_x'), null);
    assert.equal(parserDefiId(''), null);
    assert.equal(parserDefiId(undefined), null);
  });
});

describe('P1 — cohérence slug/palier entre defi_id et contexte (le niveau en est exclu, 1b = B)', () => {
  test('slug du defi_id différent de celui du notionId -> defi_id_incoherent, aucune écriture', () => {
    const stockage = creerStockageFactice();
    const r = soumettre({ defiId: 'defi_2026-w41_6e_comprendre-consigne_nI' }, stockage);
    assert.deepEqual(r, { emis: false, raison: 'defi_id_incoherent' });
    assert.equal(stockage._brut.size, 0);
  });

  test('palier du defi_id différent du palier -> defi_id_incoherent', () => {
    assert.deepEqual(soumettre({ defiId: 'defi_2026-w41_6e_resolution-problemes_nF' }), { emis: false, raison: 'defi_id_incoherent' });
    assert.deepEqual(soumettre({ palier: 'nF' }), { emis: false, raison: 'defi_id_incoherent' });
  });

  test('ordre : identifiant_invalide prime sur defi_id_incoherent', () => {
    assert.equal(soumettre({ notionId: 'maths autre' }).raison, 'identifiant_invalide');
  });
});

describe('formeEvenementPlausible — mêmes règles que la construction (niveau, grammaire, slug/palier), sans cohérence de niveau', () => {
  const base = () => ({ ...soumettre().event });

  test('un événement construit par soumettreTentative est plausible', () => {
    assert.equal(formeEvenementPlausible(base()), true);
  });

  test('niveau hors ensemble -> false', () => {
    for (const niveau of ['601', '2nde', '', undefined]) assert.equal(formeEvenementPlausible({ ...base(), niveau }), false, String(niveau));
  });

  test('(1b = B, inverse de l\'ancien contrôle grp) niveau 4e avec un defi_id en 6e -> true', () => {
    assert.equal(formeEvenementPlausible({ ...base(), niveau: '4e' }), true);
  });

  test('defi_id à l\'ancien format, slug ou palier incohérent -> false', () => {
    assert.equal(formeEvenementPlausible({ ...base(), defi_id: 'defi_2026-w41_601_resolution-problemes' }), false);
    assert.equal(formeEvenementPlausible({ ...base(), defi_id: 'defi_2026-w41_6e_comprendre-consigne_nI' }), false);
    assert.equal(formeEvenementPlausible({ ...base(), palier: 'nF' }), false);
  });

  test('clé grp à la place de niveau (ancien schéma) -> false', () => {
    const { niveau, ...reste } = base();
    assert.equal(niveau, '6e');
    assert.equal(formeEvenementPlausible({ ...reste, grp: '601' }), false);
  });
});

describe('cas 9 — stockage local indisponible : aucun event, révision possible (pas d\'exception)', () => {
  test('getItem/setItem qui lèvent -> emis:false, raison stockage_indisponible, pas d\'exception', () => {
    const stockage = creerStockageIndisponible();
    assert.doesNotThrow(() => soumettre({}, stockage));
    const r = soumettre({}, stockage);
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'stockage_indisponible');
  });

  test('stockage absent (null/undefined) -> aucun event, pas d\'exception', () => {
    assert.doesNotThrow(() => soumettreTentative({ ...CONTEXTE_BASE, stockage: null, maintenant: () => new Date() }));
    const r = soumettreTentative({ ...CONTEXTE_BASE, stockage: null, maintenant: () => new Date() });
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'stockage_indisponible');
  });

  test('JSON syntaxiquement invalide dans le store -> aucun event, pas d\'exception (doute = pas d\'émission)', () => {
    const stockage = creerStockageFactice();
    stockage.setItem(CLE_MESURE, '{ pas du json valide');
    assert.doesNotThrow(() => soumettre({}, stockage));
    const r = soumettre({}, stockage);
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'stockage_corrompu');
  });

  test('(critique Codex #4) JSON valide mais de forme incorrecte -> stockage_corrompu, JAMAIS silencieusement réinitialisé à vide', () => {
    for (const formeInvalide of ['[]', 'null', '"texte"', '42', '{"verrous":[],"historique":{},"file":[]}', '{"verrous":{},"historique":null,"file":[]}', '{"verrous":{},"historique":{},"file":{}}']) {
      const stockage = creerStockageFactice();
      stockage.setItem(CLE_MESURE, formeInvalide);
      const r = soumettre({}, stockage);
      assert.equal(r.emis, false, `forme=${formeInvalide}`);
      assert.equal(r.raison, 'stockage_corrompu', `forme=${formeInvalide}`);
    }
  });

  test('(critique Codex #4) un verrou déjà scellé ne peut jamais être rouvert par un stockage corrompu', () => {
    const stockage = creerStockageFactice();
    const r1 = soumettre({}, stockage);
    assert.equal(r1.emis, true);
    // Avant le fix : remplacer le blob par une forme "vide-compatible" (ex. verrous
    // comme tableau) le réinitialisait silencieusement -> un 2e vote passait.
    const corrompu = JSON.stringify({ verrous: [], historique: {}, file: [] });
    stockage.setItem(CLE_MESURE, corrompu);
    const r2 = soumettre({}, stockage);
    assert.equal(r2.emis, false);
    assert.equal(r2.raison, 'stockage_corrompu');
  });
});

describe('(critique Codex #5/#6) atomicité de l\'écriture et clés composites non ambiguës', () => {
  test('un échec d\'écriture ne laisse jamais un état partiel (verrou posé sans event en file)', () => {
    const reel = creerStockageFactice();
    let appels = 0;
    const cassant = {
      getItem: (k) => reel.getItem(k),
      setItem(k, v) { appels += 1; throw new Error('quota dépassé'); },
    };
    const r = soumettre({}, cassant);
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'stockage_indisponible');
    assert.equal(appels, 1); // une seule tentative d'écriture (un seul setItem), pas 3
    assert.equal(reel.getItem(CLE_MESURE), null); // rien n'a été persisté : pas d'état partiel
    // Nouvelle tentative sur le VRAI store (non cassant) : doit fonctionner normalement,
    // preuve qu'aucun verrou fantôme n'a été posé par la tentative échouée.
    const r2 = soumettre({}, reel);
    assert.equal(r2.emis, true);
    assert.equal(r2.event.rang_local, 1);
  });

  test('(critique Codex #6) des ids contenant eux-mêmes un séparateur ne collisionnent jamais entre deux couples distincts', () => {
    const stockage = creerStockageFactice();
    // (setId="a::b", itemId="c") vs (setId="a", itemId="b::c") : avec une clé
    // "a::b"+"::"+"c" les deux couples produiraient la même clé "a::b::c".
    const r1 = soumettre({ setId: 'a..b', itemId: 'c', defiId: 'defi_2026-w41_6e_resolution-problemes_nI' }, stockage);
    const r2 = soumettre({ setId: 'a', itemId: 'b..c', defiId: 'defi_2026-w42_6e_resolution-problemes_nI' }, stockage, () => new Date('2026-10-12T10:00:00Z'));
    assert.equal(r1.emis, true);
    assert.equal(r2.emis, true);
    assert.equal(r1.event.rang_local, 1);
    assert.equal(r2.event.rang_local, 1, 'couple distinct -> historique distinct, pas de collision');
  });
});

describe('cas 10 — l\'event déjà émis est immuable : pas de 2e vote, pas de mutation rétroactive', () => {
  test('un 2e appel sur le même (defi_id, item_id) ne modifie pas l\'event déjà en file', () => {
    const stockage = creerStockageFactice();
    const r1 = soumettre({ reussite: true }, stockage);
    soumettre({ reussite: false }, stockage); // tentative de "changer" le résultat -> ignorée
    const file = lireFile(stockage);
    assert.equal(file.length, 1);
    assert.equal(file[0].result, r1.event.result);
    assert.equal(file[0].niveau, r1.event.niveau);
  });
});

describe('cas 11 — horloge reculée / date future : dt_jours jamais négatif ni NaN', () => {
  test('horloge reculée par rapport à l\'historique -> dt_jours borné à 0, jamais négatif', () => {
    const stockage = creerStockageFactice();
    soumettre({}, stockage, () => new Date('2026-10-12T10:00:00Z'));
    const r2 = soumettre(
      { defiId: 'defi_2026-w40_6e_resolution-problemes_nI' },
      stockage,
      () => new Date('2026-10-05T10:00:00Z'), // "avant" le passage précédent
    );
    assert.equal(r2.emis, true);
    assert.equal(r2.event.dt_jours, 0);
    assert.equal(Number.isNaN(r2.event.dt_jours), false);
  });

  test('maintenant() invalide (pas une Date, ou Date invalide) -> aucun event, pas d\'exception', () => {
    for (const mauvaiseDate of [() => 'pas une date', () => new Date('invalide'), null]) {
      const r = soumettre({}, creerStockageFactice(), mauvaiseDate);
      assert.equal(r.emis, false, `maintenant=${String(mauvaiseDate)}`);
    }
    // undefined explicite (pas juste omis) contourne le paramètre par défaut du
    // helper soumettre() -> appel direct au moteur pour bien tester ce cas précis.
    assert.doesNotThrow(() => soumettreTentative({ ...CONTEXTE_BASE, stockage: creerStockageFactice(), maintenant: undefined }));
    const r = soumettreTentative({ ...CONTEXTE_BASE, stockage: creerStockageFactice(), maintenant: undefined });
    assert.equal(r.emis, false);
    assert.equal(r.raison, 'horloge_invalide');
  });
});

describe('cas 14 — immuabilité de l\'objet en file (prêt pour une reprise T5 sans duplication)', () => {
  test('l\'event retourné est gelé (Object.freeze)', () => {
    const r = soumettre();
    assert.equal(Object.isFrozen(r.event), true);
    assert.throws(() => { r.event.result = 0; }, TypeError);
  });

  test('la file stockée correspond exactement à l\'event retourné', () => {
    const stockage = creerStockageFactice();
    const r = soumettre({}, stockage);
    const file = lireFile(stockage);
    assert.deepEqual(file[0], r.event);
  });
});

describe('garde-fou — contexte incomplet (item/set/notion/palier non fournis par l\'appelant)', () => {
  test('un champ de contexte manquant -> aucun event, jamais inventé', () => {
    for (const champ of ['itemId', 'setId', 'notionId', 'palier']) {
      const r = soumettre({ [champ]: undefined });
      assert.equal(r.emis, false, `champ manquant : ${champ}`);
    }
  });
});
