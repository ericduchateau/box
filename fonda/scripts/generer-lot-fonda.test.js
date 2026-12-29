// Suite de tests — fonda/scripts/generer-lot-fonda.js (dette T6b, génération réelle).
// Teste UNIQUEMENT les fonctions pures (parsing, vérification correcteur, dérivation
// G4, reformatage box-select) — ZÉRO appel réseau ici, jamais `appellerModeleClaude`
// ni `main()`. La réponse "du modèle" est simulée par des objets écrits à la main,
// jouant exactement le rôle que jouerait un vrai texte de réponse Claude.
//
// Usage : node --test fonda/scripts/generer-lot-fonda.test.js

'use strict';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  estNotionExclue,
  construirePrompt,
  parserReponseModele,
  verifierContreCorrecteur,
  verifierFormesAcceptees,
  formeSaisissable,
  trierCartesBrutes,
  autoCorrigerCarte,
  construireCandidats,
  construireLotFonda,
} = require('./generer-lot-fonda.js');

const NOTION_MATHS = Object.freeze({
  id: 'maths.geometrie',
  matiere: 'maths',
  relecteur: 'eric',
  libelle: 'Comprendre et utiliser les grandeurs géométriques',
  micro_competence: 'Calculer une aire ou un périmètre simple.',
  enonce_modele: ['Exemple PRD'],
  paliers: ['nI', 'nF'],
});

describe('parserReponseModele', () => {
  test('texte JSON valide avec cartes -> ok', () => {
    const texte = 'Voici le JSON :\n' + JSON.stringify({ cartes: [{ question: 'Q ?', reponse: 'R' }] }) + '\nFin.';
    const r = parserReponseModele(texte);
    assert.equal(r.ok, true);
    assert.equal(r.cartesBrutes.length, 1);
  });

  test('pas de JSON dans le texte -> rejeté', () => {
    const r = parserReponseModele('juste du texte, pas de JSON');
    assert.equal(r.ok, false);
  });

  test('JSON valide mais sans champ "cartes" -> rejeté', () => {
    const r = parserReponseModele(JSON.stringify({ autre_chose: [] }));
    assert.equal(r.ok, false);
  });

  test('JSON malformé -> rejeté sans exception', () => {
    const r = parserReponseModele('{ "cartes": [ incomplet');
    assert.equal(r.ok, false);
  });
});

describe('verifierContreCorrecteur — zéro tolérance', () => {
  test('carte numérique cohérente avec son unité -> acceptée', () => {
    const r = verifierContreCorrecteur({
      profil_correction: 'numerique',
      reponse: '40 m²',
      reponses_acceptees: ['40 m²', '40'],
      unite: 'm²',
    });
    assert.equal(r.ok, true);
  });

  test('carte numérique avec une unité dans la réponse mais SANS le champ "unite" déclaré -> rejetée par le correcteur lui-même', () => {
    // Confirme que la règle 4 du prompt (unité obligatoire) est bien APPLIQUÉE, pas
    // seulement demandée poliment : evaluerNumerique(), unite=null, traite tout
    // reliquat alphabétique dans la réponse comme "aucune unité n'était exigée mais
    // il y en a une -> faux" (voir fonda/engine/correction.js, dernière ligne de
    // evaluerNumerique). Une carte qui oublie "unite" est donc rejetée AVANT même
    // la relecture humaine, pas seulement documentée comme suspecte.
    const r = verifierContreCorrecteur({
      profil_correction: 'numerique',
      reponse: '40 m²',
      reponses_acceptees: ['40 m²'],
      unite: undefined,
    });
    assert.equal(r.ok, false);
  });

  test('carte numérique dont la réponse ne correspond PAS à reponses_acceptees -> rejetée', () => {
    const r = verifierContreCorrecteur({
      profil_correction: 'numerique',
      reponse: '41 m²',
      reponses_acceptees: ['40 m²', '40'],
      unite: 'm²',
    });
    assert.equal(r.ok, false);
    assert.match(r.raison, /ne valide pas/);
  });

  test('carte profil "exact" incohérente (casse/forme différente non listée) -> rejetée', () => {
    const r = verifierContreCorrecteur({
      profil_correction: 'exact',
      reponse: 'B',
      reponses_acceptees: ['A'],
      unite: null,
    });
    assert.equal(r.ok, false);
  });

  test('profil_correction invalide/inconnu -> rejetée (jamais une fausse réussite)', () => {
    const r = verifierContreCorrecteur({
      profil_correction: 'inconnu',
      reponse: 'X',
      reponses_acceptees: ['X'],
      unite: null,
    });
    assert.equal(r.ok, false);
  });
});

describe('autoCorrigerCarte — réconciliation reponse/reponses_acceptees, jamais de contenu inventé (lot de validation 2026-10-11)', () => {
  test('carte déjà valide : inchangée, corrigee=false', () => {
    const carte = { profil_correction: 'exact', reponse: 'Paris', reponses_acceptees: ['Paris'] };
    const r = autoCorrigerCarte(carte);
    assert.equal(r.corrigee, false);
    assert.equal(r.carte, carte);
  });

  test('cas réel "2 pots" sans unite déclarée : corrigée en "2" (déjà présent dans reponses_acceptees)', () => {
    const carte = {
      profil_correction: 'numerique',
      reponse: '2 pots',
      reponses_acceptees: ['2 pots', '2'],
    };
    const r = autoCorrigerCarte(carte);
    assert.equal(r.corrigee, true);
    assert.equal(r.ancienneReponse, '2 pots');
    assert.equal(r.carte.reponse, '2');
    assert.equal(verifierContreCorrecteur(r.carte).ok, true, 'la carte corrigée doit repasser le correcteur');
    assert.deepEqual(r.carte.reponses_acceptees, ['2 pots', '2'], 'reponses_acceptees ne doit jamais être modifié par la correction');
  });

  test('cas réel "il a un examen important" (profil sens) : corrigée vers la forme courte déjà déclarée', () => {
    const carte = {
      profil_correction: 'sens',
      reponse: 'il a un examen important',
      reponses_acceptees: ['un examen important', 'une épreuve importante', 'un examen', 'un contrôle important'],
    };
    const r = autoCorrigerCarte(carte);
    assert.equal(r.corrigee, true);
    assert.equal(r.carte.reponse, 'un examen important');
    assert.equal(verifierContreCorrecteur(r.carte).ok, true);
  });

  test('aucune forme de reponses_acceptees ne passe (incohérence structurelle, ex. unité attendue contredite) : pas de correction possible, carte inchangée', () => {
    const carte = {
      profil_correction: 'numerique',
      reponse: '8 cm',
      reponses_acceptees: ['8 kg'],
      unite: 'cm', // incohérent avec reponses_acceptees -> carte_invalide, pas corrigeable mécaniquement
    };
    const r = autoCorrigerCarte(carte);
    assert.equal(r.corrigee, false);
    assert.equal(r.carte, carte);
    assert.equal(verifierContreCorrecteur(r.carte).ok, false, 'reste rejetée, exactement comme avant cette fonction');
  });

  test('reponses_acceptees malformé (pas un tableau) : ne plante pas, pas de correction tentée', () => {
    const carte = { profil_correction: 'exact', reponse: 'Paris', reponses_acceptees: 'Paris' };
    assert.doesNotThrow(() => autoCorrigerCarte(carte));
    const r = autoCorrigerCarte(carte);
    assert.equal(r.corrigee, false);
  });
});

describe('construireCandidats — dérivation G4 (jamais confiance au contenu modèle)', () => {
  test('set_id/item_id/relecteur dérivés du référentiel, jamais du modèle', () => {
    const cartesBrutes = [
      { question: 'Q1', reponse: 'R1', difficulte: 'facile', profil_correction: 'numerique', reponses_acceptees: ['R1'], contexte: 'ctx-1' },
      { question: 'Q2', reponse: 'R2', difficulte: 'moyen', profil_correction: 'exact', reponses_acceptees: ['R2'], contexte: 'ctx-2' },
    ];
    const candidats = construireCandidats({ notion: NOTION_MATHS, palier: 'nI', cartesBrutes, sequence: 1, ts: '2026-10-10T00:00:00.000Z' });

    assert.equal(candidats.length, 2);
    candidats.forEach((c, i) => {
      assert.equal(c.notion_id, 'maths.geometrie');
      assert.equal(c.matiere, 'maths');
      assert.equal(c.relecteur, 'eric'); // dérivé, pas lu sur une carte brute qui n'a même pas ce champ.
      assert.equal(c.palier, 'nI');
      assert.equal(c.statut, 'attente');
      assert.equal(c.item_id, i === 0 ? 'it01' : 'it02');
      assert.match(c.set_id, /^set_fonda_geometrie_nI_\d{2}$/);
    });
  });

  test('un champ "relecteur" ou "matiere" injecté dans une carte brute (si jamais le modèle en produisait un) est ignoré — la dérivation l\'écrase toujours', () => {
    const cartesBrutes = [
      { question: 'Q1', reponse: 'R1', difficulte: 'facile', profil_correction: 'numerique', reponses_acceptees: ['R1'], contexte: 'ctx-1', relecteur: 'justine', matiere: 'français' },
    ];
    const candidats = construireCandidats({ notion: NOTION_MATHS, palier: 'nI', cartesBrutes, sequence: 1, ts: '2026-10-10T00:00:00.000Z' });
    assert.equal(candidats[0].relecteur, 'eric'); // PAS "justine" — la fonction ne lit même pas ce champ en entrée.
    assert.equal(candidats[0].matiere, 'maths'); // PAS "français".
  });
});

describe('construireLotFonda — contrat lot-fonda/v1, aucun secret (chaîne FONDA séparée)', () => {
  const { validerLot } = require('../engine/catalogue.js');
  const candidatsExemple = [
    { relecteur: 'eric', palier: 'nI', numero: 1, question: 'Q1 ?', reponse: 'R1', difficulte: 'facile', profil_correction: 'numerique', reponses_acceptees: ['R1'], unite: 'm²', contexte: 'ctx-1', set_id: 'set_fonda_geometrie_nI_02', item_id: 'it01', notion_id: 'maths.geometrie' },
    { relecteur: 'eric', palier: 'nI', numero: 2, question: 'Q2 ?', reponse: 'R2', difficulte: 'moyen', profil_correction: 'exact', reponses_acceptees: ['R2'], contexte: 'ctx-2', set_id: 'set_fonda_geometrie_nI_02', item_id: 'it02', notion_id: 'maths.geometrie' },
  ];

  test('produit un lot lot-fonda/v1 valide, non relu, set_id à la racine', () => {
    const lot = construireLotFonda({ notion: NOTION_MATHS, palier: 'nI', candidats: candidatsExemple });
    assert.equal(lot.schema, 'lot-fonda/v1');
    assert.equal(lot.set_id, 'set_fonda_geometrie_nI_02');
    assert.equal(lot.revue_carte_par_carte, false);
    assert.equal(lot.nb_cartes, 2);
    assert.deepEqual(validerLot(lot), { valide: true, erreurs: [] });
    assert.deepEqual(lot.cartes.map((c) => c.item_id), ['it01', 'it02']);
    assert.equal(lot.cartes[0].unite, 'm²');
    assert.equal('unite' in lot.cartes[1], false, 'pas de champ unite vide');
  });

  test('aucun secret ni coordonnée : ni id box_, ni prof_email, ni code_suppression, ni relecteur', () => {
    const t = JSON.stringify(construireLotFonda({ notion: NOTION_MATHS, palier: 'nI', candidats: candidatsExemple }));
    for (const interdit of ['"id"', 'box_', 'prof_email', 'prof_nom', 'code_suppression', 'SUP-', '"relecteur"', '@']) {
      assert.ok(!t.includes(interdit), `présent : ${interdit}`);
    }
  });

  test('candidats de set_id différents -> refus explicite', () => {
    const mixte = [candidatsExemple[0], { ...candidatsExemple[1], set_id: 'set_fonda_geometrie_nI_03' }];
    assert.throws(() => construireLotFonda({ notion: NOTION_MATHS, palier: 'nI', candidats: mixte }), /set_id différents/);
  });
});

describe('estNotionExclue — périmètre figures géré en amont, pas seulement par le prompt', () => {
  test('maths.geometrie est exclue', () => {
    assert.equal(estNotionExclue('maths.geometrie'), true);
  });

  test('documents composites (décision Éric 2026-11-02) : changer-representation et comprendre-document exclues', () => {
    assert.equal(estNotionExclue('fr.changer-representation'), true);
    assert.equal(estNotionExclue('maths.comprendre-document'), true);
  });

  test('une notion ordinaire (texte seul) n\'est pas exclue', () => {
    assert.equal(estNotionExclue('maths.proportionnalite'), false);
    assert.equal(estNotionExclue('fr.lexique'), false);
  });
});

describe('construirePrompt — points de vigilance (règle 1 réponse courte, règle 8 micro-compétence)', () => {
  const args = {
    notion: NOTION_MATHS,
    palier: 'nI',
    nCartes: 4,
    contextesDejaUtilises: [],
  };

  test('la règle "réponse courte" est bien la règle 1 (la plus visible), pas noyée en bas', () => {
    const prompt = construirePrompt(args);
    const indexRegle1 = prompt.indexOf('1. RÉPONSE TRÈS COURTE OBLIGATOIRE');
    const indexRegle2 = prompt.indexOf('2. ÉNONCÉ DÉTERMINÉ');
    assert.ok(indexRegle1 > -1, 'règle 1 "réponse courte" absente ou mal numérotée');
    assert.ok(indexRegle1 < indexRegle2, 'la règle réponse courte doit précéder les autres règles numérotées');
  });

  test('la règle 8 (mobiliser réellement la micro-compétence) est présente avec l\'exemple du défaut "changer de représentation"', () => {
    const prompt = construirePrompt(args);
    assert.match(prompt, /MOBILISER LA MICRO-COMPÉTENCE/);
    assert.match(prompt, /changer de représentation/);
  });

  test('MODELE est un identifiant Sonnet renseigné, distinct de "claude-sonnet-5-5" (rejeté comme invalide)', () => {
    const { MODELE } = require('./generer-lot-fonda.js');
    assert.match(MODELE, /^claude-sonnet-/);
    assert.notEqual(MODELE, 'claude-sonnet-5-5');
  });

  test('la définition du palier nF interdit explicitement la simple application directe (gradation nI/nF, retour de calibration)', () => {
    const prompt = construirePrompt({ ...args, palier: 'nF' });
    assert.match(prompt, /JAMAIS une simple application directe/);
    assert.match(prompt, /même geste qu.une carte nI/);
  });

  test('la règle "unité obligatoire" interdit explicitement le mélange d\'unités dans reponses_acceptees (retour de calibration : "600 mL" rejeté quand unite="L")', () => {
    const prompt = construirePrompt(args);
    assert.match(prompt, /UNIQUE/);
    assert.match(prompt, /une seule unité par carte/);
    assert.match(prompt, /0,6 L.*600 mL/);
  });

  test('règle QCM lettre+mot : "exact" interdit quand reponses_acceptees mélange lettre et mot entier, "sens" recommandé à la place (retour de calibration lexique)', () => {
    const prompt = construirePrompt(args);
    assert.match(prompt, /PIÈGE À ÉVITER/);
    assert.match(prompt, /jamais "exact"/);
  });

  test('règle QCM anti-biais de position : la bonne réponse ne doit pas être déductible d\'un repère ordinal cité dans l\'énoncé (retour de lot de validation, fr.comprendre-consigne/nI)', () => {
    const prompt = construirePrompt(args);
    assert.match(prompt, /ANTI-BIAIS DE POSITION/);
    assert.match(prompt, /question 2.*option B/);
  });

  test('contextesAutresPaliers (contextes déjà utilisés dans l\'autre palier nI/nF) apparaissent dans l\'interdiction de réutilisation', () => {
    const prompt = construirePrompt({ ...args, contextesAutresPaliers: ['recette-riz-portions', 'carnet-billets-concert'] });
    assert.match(prompt, /recette-riz-portions/);
    assert.match(prompt, /carnet-billets-concert/);
    assert.match(prompt, /dans ce lot ET dans l'autre palier/);
  });
});

// --- Garde-fou des formes acceptées (relecture Codex PR #2, #8) --------------------

describe('verifierFormesAcceptees — chaque forme déclarée doit passer son propre correcteur', () => {
  const carte = (extra) => ({ question: 'Q', reponse: '2', profil_correction: 'numerique', reponses_acceptees: ['2'], ...extra });

  test('cas réel "2 bus" sans unite déclarée -> refusé, la forme fautive est nommée', () => {
    const v = verifierFormesAcceptees(carte({ reponses_acceptees: ['2', '2 bus'] }));
    assert.equal(v.ok, false);
    assert.match(v.raison, /"2 bus"/);
  });

  test('nombre seul avec unite déclarée ("presque" = réussite en numérique) -> accepté', () => {
    assert.equal(verifierFormesAcceptees(carte({ reponse: '9 km', reponses_acceptees: ['9 km', '9'], unite: 'km' })).ok, true);
  });

  test('profil sens/exact : toutes les formes passent -> accepté', () => {
    assert.equal(verifierFormesAcceptees({ profil_correction: 'sens', reponse: 'a', reponses_acceptees: ['un examen', 'examen'] }).ok, true);
  });

  test('trierCartesBrutes rejette la carte "2 bus" (chaîne complète, après auto-correction)', () => {
    const { cartesValides, rejets } = trierCartesBrutes([
      carte({ reponses_acceptees: ['2', '2 bus'] }),
      carte({ reponse: '3', reponses_acceptees: ['3'] }),
    ]);
    assert.equal(cartesValides.length, 1);
    assert.equal(rejets.length, 1);
    assert.equal(rejets[0].index, 0);
  });
});

describe('chaque lot PUBLIÉ (catalogue-fonda.json) repasse TOUS les garde-fous du générateur', () => {
  const LOTS = require('../data/catalogue-fonda.json').lots.map((e) => e.fichier);
  test('le catalogue publie exactement les lots « publie » du journal (8 historiques + clôtures signées)', () => {
    const J = require('../engine/journal-set-ids.js');
    const etats = J.validerJournal(require('../data/set_ids-journal.json')).etats;
    assert.equal(LOTS.length, [...etats.values()].filter((e) => e === 'publie').length);
    assert.ok(LOTS.length >= 8);
  });
  for (const f of LOTS) {
    test(f, () => {
      const lot = require('../data/' + f);
      lot.cartes.forEach((c, i) => {
        const v = verifierContreCorrecteur(c);
        assert.ok(v.ok, `${f} carte ${i + 1} : ${v.raison}`);
        const vf = verifierFormesAcceptees(c);
        assert.ok(vf.ok, `${f} carte ${i + 1} : ${vf.raison}`);
      });
    });
  }
});

describe('garde-fou : cible APRÈS arrondi, pas la forme littérale (relecture Codex PR #2 v2, #3)', () => {
  const carte = (extra) => ({ question: 'Q', profil_correction: 'numerique', reponse: '0,33', reponses_acceptees: ['1/3'], arrondi: 2, ...extra });

  test('reponses_acceptees ["1/3"] + arrondi 2 : accepté (forme saisissable "0,33")', () => {
    assert.equal(formeSaisissable(carte(), '1/3'), '0,33');
    assert.equal(verifierFormesAcceptees(carte()).ok, true);
    assert.equal(verifierContreCorrecteur(carte()).ok, true);
  });

  test('réponse-or testée littéralement : "0,334" (mal arrondie) et "1/3" (non arrondie) rejetées', () => {
    assert.equal(verifierContreCorrecteur(carte({ reponse: '0,334' })).ok, false);
    assert.equal(verifierContreCorrecteur(carte({ reponse: '1/3' })).ok, false);
    const { cartesValides } = trierCartesBrutes([carte({ reponse: '0,334' })]);
    assert.equal(cartesValides.length, 0, 'une réponse-or fausse ne doit jamais atteindre le fichier box-select');
  });

  test('avec unité déclarée : "1/3 cm" -> "0,33 cm", accepté', () => {
    const c = carte({ reponse: '0,33 cm', reponses_acceptees: ['1/3 cm', '1/3'], unite: 'cm' });
    assert.equal(formeSaisissable(c, '1/3 cm'), '0,33 cm');
    assert.equal(verifierFormesAcceptees(c).ok, true);
    assert.equal(verifierContreCorrecteur(c).ok, true);
  });

  test('arrondi ne masque pas le cas "2 bus" sans unite déclarée', () => {
    const c = carte({ reponse: '2', reponses_acceptees: ['2', '2 bus'] });
    assert.equal(verifierFormesAcceptees(c).ok, false);
  });

  test('sans arrondi : forme littérale inchangée', () => {
    assert.equal(formeSaisissable({ profil_correction: 'numerique' }, '1/3'), '1/3');
  });

  for (const arrondi of [2, 0]) {
    test(`arrondi ${arrondi} transmis jusqu'au fichier candidat lot-fonda/v1 (sinon correction publiée différente)`, () => {
      const c = arrondi === 0 ? carte({ arrondi: 0, reponse: '0', reponses_acceptees: ['1/3'] }) : carte();
      const candidats = construireCandidats({ notion: NOTION_MATHS, palier: 'nI', cartesBrutes: [c], sequence: 1, ts: '2026-10-12T00:00:00Z' });
      assert.equal(candidats[0].arrondi, arrondi);
      const lot = construireLotFonda({ notion: NOTION_MATHS, palier: 'nI', candidats });
      assert.equal(JSON.parse(JSON.stringify(lot)).cartes[0].arrondi, arrondi);
    });
  }
});

// --- Journal des identifiants (CDC §6) : réservation, arrêts explicites -------------
describe('generer-lot-fonda — journal des set_id (fail-closed)', () => {
  const G = require('./generer-lot-fonda.js');
  const fsJ = require('fs');
  const osJ = require('os');
  const pathJ = require('path');
  const REF = require('../data/referentiel.json');

  test('séquence 99 atteinte : arrêt explicite, jamais de recyclage', () => {
    const existants = ['set_fonda_lexique_nI_99'];
    assert.throws(() => G.prochainSetIdReserve('fr.lexique', 'nI', existants), /99 atteinte/);
    assert.equal(G.prochainSetIdReserve('fr.lexique', 'nI', ['set_fonda_lexique_nI_01']), 'set_fonda_lexique_nI_02');
  });

  test('un set_id réservé désigne exactement sa notion et son palier', () => {
    const r = G.notionDuSetId('set_fonda_lexique_nF_03', REF);
    assert.deepEqual([r.notion.id, r.palier, r.sequence], ['fr.lexique', 'nF', 3]);
    assert.throws(() => G.notionDuSetId('set_fonda_inexistante_nI_01', REF), /introuvable/);
    assert.throws(() => G.notionDuSetId('pas-un-set-id', REF), /invalide/);
  });

  test('setIdsExistants : un fichier illisible ARRÊTE (plus jamais ignoré) ; le journal compte', () => {
    const dir = fsJ.mkdtempSync(pathJ.join(osJ.tmpdir(), 'gen-'));
    fsJ.writeFileSync(pathJ.join(dir, 'ok.json'), JSON.stringify({ set_id: 'set_fonda_lexique_nI_01' }));
    const journal = { schema: 'set-ids-journal/v1', lignes: [{ set_id: 'set_fonda_lexique_nI_05', transition: 'reserve', le: '2026-10-14', ref: 'r-0001' }] };
    const ids = G.setIdsExistants(journal, { dirs: [dir], cataloguePath: pathJ.join(dir, 'absent.json') });
    assert.deepEqual(ids.sort(), ['set_fonda_lexique_nI_01', 'set_fonda_lexique_nI_05']);
    assert.equal(G.prochainSetIdReserve('fr.lexique', 'nI', ids), 'set_fonda_lexique_nI_06', 'une réservation abandonnée ou en cours n\'est jamais recyclée');
    fsJ.writeFileSync(pathJ.join(dir, 'casse.json'), '{ cassé');
    assert.throws(() => G.setIdsExistants(journal, { dirs: [dir], cataloguePath: pathJ.join(dir, 'absent.json') }), /illisible/);
    fsJ.writeFileSync(pathJ.join(dir, 'catalogue.json'), '{ cassé');
    fsJ.rmSync(pathJ.join(dir, 'casse.json'));
    assert.throws(() => G.setIdsExistants(journal, { dirs: [dir], cataloguePath: pathJ.join(dir, 'catalogue.json') }), /illisible/);
  });
});

describe('generer-lot-fonda — vérification AVANT tout appel API (réservation, autorité, fichiers)', () => {
  const G = require('./generer-lot-fonda.js');
  const fsV = require('fs');
  const pathV = require('path');
  const ID = 'set_fonda_lexique_nI_02';
  const res = (ref = 'ma-ref-0001') => ({ set_id: ID, transition: 'reserve', le: '2026-10-14', ref });
  const J = (...lignes) => ({ schema: 'set-ids-journal/v1', lignes });
  const ok = { journalDesign: J(res()), journalLocal: J(res()), setId: ID, ref: 'ma-ref-0001', idsFichiers: [] };

  test('cas nominal : réservé sur design, local identique, aucun fichier -> ok', () => {
    assert.deepEqual(G.verifierAvantGeneration(ok), { ok: true });
  });
  test('ref différente ou réservation absente de design -> arrêt', () => {
    assert.equal(G.verifierAvantGeneration({ ...ok, ref: 'autre-ref-0001' }).ok, false);
    assert.equal(G.verifierAvantGeneration({ ...ok, journalDesign: J() }).ok, false);
  });
  test('design dit déjà « abandonne » ou « publie » -> arrêt', () => {
    for (const t of ['abandonne', 'publie']) {
      const r = G.verifierAvantGeneration({ ...ok, journalDesign: J(res(), { set_id: ID, transition: t, le: '2026-10-14', ref: `x-${t}-1` }) });
      assert.match(r.raison, /état courant/);
    }
  });
  test('journal local contradictoire (abandon local, ou réservation locale absente / autre ref) -> arrêt', () => {
    const abandon = J(res(), { set_id: ID, transition: 'abandonne', le: '2026-10-14', ref: 'x-abandon-1' });
    assert.match(G.verifierAvantGeneration({ ...ok, journalLocal: abandon }).raison, /contradictoire/);
    assert.match(G.verifierAvantGeneration({ ...ok, journalLocal: J() }).raison, /contradictoire/);
    assert.match(G.verifierAvantGeneration({ ...ok, journalLocal: J(res('autre-ref-0001')) }).raison, /contradictoire/);
  });
  test('identifiant déjà porté par un fichier (ex. calibration sous un nom historique) -> arrêt : promouvable, pas régénérable', () => {
    assert.match(G.verifierAvantGeneration({ ...ok, idsFichiers: [ID] }).raison, /pas régénérable/);
  });
  test('cas réel du dépôt : set_fonda_lexique_nI_01 (fr-lexique_nI.json, réservé par M2) n\'est PAS régénérable', () => {
    const journal = JSON.parse(fsV.readFileSync(pathV.join(__dirname, '../data/set_ids-journal.json'), 'utf8'));
    const id = 'set_fonda_lexique_nI_01';
    const ref = journal.lignes.find((l) => l.set_id === id && l.transition === 'reserve').ref;
    const r = G.verifierAvantGeneration({ journalDesign: journal, journalLocal: journal, setId: id, ref, idsFichiers: G.setIdsExistants(null) });
    assert.match(r.raison, /pas régénérable/);
  });
});

describe('generer-lot-fonda — séquence réelle genererReserve : zéro appel API sur chaque refus', () => {
  const G = require('./generer-lot-fonda.js');
  const REFJ = require('../data/referentiel.json');
  const ID = 'set_fonda_lexique_nI_02';
  const REF = 'ma-ref-0001';
  const J = (...lignes) => ({ schema: 'set-ids-journal/v1', lignes });
  const res = { set_id: ID, transition: 'reserve', le: '2026-10-14', ref: REF };
  function deps(x = {}) {
    const appels = { api: 0, ecritures: 0 };
    const d = {
      lireJournalDesign: () => ({ sha: 'a'.repeat(40), journal: J(res) }),
      lireJournalLocal: () => J(res),
      setIdsExistants: () => [],
      generer: async () => { appels.api += 1; return { ok: false, erreur: 'stub API' }; },
      contextes: () => [],
      existe: () => false,
      preparer: () => {},
      ecrire: () => { appels.ecritures += 1; },
      log: () => {},
      ...x,
    };
    return { d, appels };
  }
  const lancer = (d, setId = ID, ref = REF) => G.genererReserve({ setId, ref, nCartes: 6, referentiel: REFJ }, d);
  const leve = (m) => () => { throw new Error(m); };

  test('nominal : la séquence atteint l\'API (1 appel) une fois tout vérifié', async () => {
    const { d, appels } = deps();
    await lancer(d);
    assert.equal(appels.api, 1);
  });
  const refus = [
    ['fetch de design en échec', { lireJournalDesign: leve('actualisation de origin/design impossible') }],
    ['journal de design sans la réservation', { lireJournalDesign: () => ({ sha: 'b'.repeat(40), journal: J() }) }],
    ['ref donnée ≠ ref réservée', {}, ID, 'autre-ref-0001'],
    ['design dit « abandonne »', { lireJournalDesign: () => ({ sha: 'c'.repeat(40), journal: J(res, { set_id: ID, transition: 'abandonne', le: '2026-10-14', ref: 'x-ab-0001' }) }) }],
    ['journal local illisible', { lireJournalLocal: leve('journal des set_id illisible') }],
    ['journal local contradictoire', { lireJournalLocal: () => J() }],
    ['fichier de lot illisible', { setIdsExistants: leve('x.json illisible — arrêt') }],
    ['identifiant déjà porté par un fichier', { setIdsExistants: () => [ID] }],
    ['fichier de sortie déjà présent', { existe: () => true }],
  ];
  for (const [libelle, x, setId, ref] of refus) {
    test(`refus avant API : ${libelle}`, async () => {
      const { d, appels } = deps(x);
      const r = await lancer(d, setId, ref);
      assert.equal(r.ok, false);
      assert.equal(appels.api, 0, 'aucun appel API');
      assert.equal(appels.ecritures, 0, 'aucune écriture');
    });
  }
  test('parcours RÉUSSI jusqu\'à l\'écriture, dossier de sortie absent : préparé AVANT l\'API, fichier écrit', async () => {
    const fsT = require('fs'); const osT = require('os'); const pathT = require('path');
    const sortieDir = pathT.join(fsT.mkdtempSync(pathT.join(osT.tmpdir(), 'gen-ok-')), 'absent', 'calibration');
    const ordre = [];
    const { d, appels } = deps({
      sortieDir,
      existe: fsT.existsSync,
      preparer: (dir) => { ordre.push('preparer'); fsT.mkdirSync(dir, { recursive: true }); },
      ecrire: (p, t) => { ordre.push('ecrire'); fsT.writeFileSync(p, t, { flag: 'wx' }); },
      generer: async ({ notion, palier, sequence }) => {
        ordre.push('api');
        appels.api += 1;
        const cartesBrutes = [
          { question: 'Que signifie « ravi » ?', reponse: 'content', difficulte: 'facile', profil_correction: 'sens', reponses_acceptees: ['content', 'heureux'], contexte: 'ctx-a' },
          { question: 'Que signifie « las » ?', reponse: 'fatigué', difficulte: 'moyen', profil_correction: 'sens', reponses_acceptees: ['fatigué'], contexte: 'ctx-b' },
        ];
        return { ok: true, candidats: G.construireCandidats({ notion, palier, cartesBrutes, sequence, ts: '2026-10-14T00:00:00.000Z' }) };
      },
    });
    const r = await lancer(d);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(ordre, ['preparer', 'api', 'ecrire']);
    const ecrit = JSON.parse(fsT.readFileSync(pathT.join(sortieDir, `${ID}.json`), 'utf8'));
    assert.equal(ecrit.set_id, ID);
    assert.equal(ecrit.cartes.length, 2);
  });
  test('dossier de sortie impossible à préparer : refus AVANT l\'API', async () => {
    const { d, appels } = deps({ preparer: () => { throw new Error('EACCES'); } });
    const r = await lancer(d);
    assert.equal(r.ok, false);
    assert.equal(appels.api, 0);
  });
  // Chaque notion exclue × chaque palier, réservation VALIDE (même ref sur design et en local) :
  // arrêt motivé, zéro appel au modèle, zéro écriture.
  const C = require('../engine/catalogue.js');
  const EXCLUES = [...G.NOTIONS_EXCLUES_FIGURES];
  test('les notions exclues existent au référentiel (sinon ces tests ne prouvent rien)', () => {
    assert.equal(EXCLUES.length, 3);
    for (const id of EXCLUES) assert.ok(REFJ.notions.some((n) => n.id === id), id);
  });
  for (const id of EXCLUES) {
    for (const palier of ['nI', 'nF']) {
      test(`notion exclue (${id}, ${palier}) : refus avant API, aucune écriture`, async () => {
        const setId = `set_fonda_${C.slugDeNotion(id)}_${palier}_02`;
        const r0 = { ...res, set_id: setId };
        const journaux = [];
        const { d, appels } = deps({ lireJournalDesign: () => ({ sha: 'd'.repeat(40), journal: J(r0) }), lireJournalLocal: () => J(r0), log: (m) => journaux.push(m) });
        const r = await lancer(d, setId, REF);
        assert.equal(r.ok, false);
        assert.match(JSON.stringify(r) + journaux.join('\n'), /exclue de la génération automatique/);
        assert.equal(appels.api, 0);
        assert.equal(appels.ecritures, 0);
      });
    }
  }
  test('genererLotPourNotionPalier : garde interne, refus sans appel réseau', async () => {
    for (const id of EXCLUES) {
      const notion = REFJ.notions.find((n) => n.id === id);
      await assert.rejects(G.genererLotPourNotionPalier({ notion, palier: 'nI', nCartes: 6 }), /exclue de la génération automatique/);
    }
  });
});

// Fetch FONDA à refspec EXPLICITE (CDC r9, plan r6 §2) : la lecture du journal sur design ne
// dépend pas de remote.origin.fetch et ne poursuit jamais sur une référence préexistante.
describe('lireJournalDesign : actualisation par refspec explicite (vrai dépôt temporaire)', () => {
  const { execFileSync: ex } = require('child_process');
  const os = require('os');
  const G2 = require('./generer-lot-fonda.js');
  const JOURNAL = require('fs').readFileSync(require('path').join(__dirname, '../data/set_ids-journal.json'));
  test('mapping de fetch ne couvrant PAS design, ancienne référence locale -> le SHA distant ACTUEL est lu', () => {
    const fsx = require('fs'); const px = require('path');
    const tmp = fsx.mkdtempSync(px.join(os.tmpdir(), 'fonda-journal-git-'));
    const g = (cwd, ...a) => ex('git', a, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    const distant = px.join(tmp, 'distant');
    fsx.mkdirSync(px.join(distant, 'fonda', 'data'), { recursive: true });
    g(distant, 'init', '-q', '-b', 'design');
    g(distant, 'config', 'user.email', 'test@exemple.invalid'); g(distant, 'config', 'user.name', 'test');
    fsx.writeFileSync(px.join(distant, 'fonda', 'data', 'set_ids-journal.json'), JOURNAL);
    g(distant, 'add', '-A'); g(distant, 'commit', '-qm', 'journal');
    g(distant, 'branch', 'autre');
    const local = px.join(tmp, 'local');
    g(tmp, 'clone', '-q', distant, local);
    const ancien = g(local, 'rev-parse', 'refs/remotes/origin/design').toString().trim();
    fsx.writeFileSync(px.join(distant, 'autre-fichier.txt'), 'x');
    g(distant, 'add', '-A'); g(distant, 'commit', '-qm', 'avance design');
    const nouveau = g(distant, 'rev-parse', 'HEAD').toString().trim();
    g(local, 'config', 'remote.origin.fetch', '+refs/heads/autre:refs/remotes/origin/autre');
    g(local, 'fetch', '-q', 'origin');
    assert.equal(g(local, 'rev-parse', 'refs/remotes/origin/design').toString().trim(), ancien, 'un fetch ordinaire laisse la référence périmée');
    const r = G2.lireJournalDesign((a) => g(local, ...a));
    assert.equal(r.sha, nouveau);
    assert.ok(Array.isArray(r.journal.lignes) && r.journal.lignes.length > 0);
  });
  test('fetch en échec -> arrêt explicite, aucune lecture de la référence préexistante', () => {
    const appels = [];
    assert.throws(() => G2.lireJournalDesign((a) => { appels.push(a[0]); if (a[0] === 'fetch') throw new Error('réseau'); return Buffer.from(''); }), /actualisation de origin\/design impossible/);
    assert.deepEqual(appels, ['fetch']);
  });
  test('commande exacte : refspec explicite', () => {
    const appels = [];
    try { G2.lireJournalDesign((a) => { appels.push(a.join(' ')); if (a[0] === 'rev-parse') return Buffer.from(`${'a'.repeat(40)}\n`); throw new Error('arrêt'); }); } catch { /* attendu */ }
    assert.equal(appels[0], 'fetch --quiet origin +refs/heads/design:refs/remotes/origin/design');
  });
});

// --- --reserver : notions exclues refusées, journal INCHANGÉ (copie isolée de fonda/) ---------------
describe('--reserver : notions exclues refusées, aucune écriture (copie isolée du dépôt)', () => {
  const fsx = require('fs'); const px = require('path'); const os = require('os');
  const { spawnSync } = require('child_process');
  const tmp = fsx.mkdtempSync(px.join(os.tmpdir(), 'fonda-reserver-exclues-'));
  fsx.cpSync(px.join(__dirname, '..'), px.join(tmp, 'fonda'), { recursive: true });
  after(() => fsx.rmSync(tmp, { recursive: true, force: true }));
  const script = px.join(tmp, 'fonda', 'scripts', 'generer-lot-fonda.js');
  const journal = px.join(tmp, 'fonda', 'data', 'set_ids-journal.json');
  const reserver = (...a) => spawnSync(process.execPath, [script, '--reserver', ...a], { encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  const G2 = require('./generer-lot-fonda.js');
  for (const id of G2.NOTIONS_EXCLUES_FIGURES) {
    for (const palier of ['nI', 'nF']) {
      test(`${id} --palier ${palier} : refus motivé, code 1, journal inchangé`, () => {
        const avant = fsx.readFileSync(journal);
        const r = reserver(id, '--palier', palier);
        assert.equal(r.status, 1, r.stdout + r.stderr);
        assert.match(r.stdout, new RegExp(`Réservation refusée : notion\\(s\\) exclue\\(s\\) : ${id.replace('.', '\\.')}`));
        assert.deepEqual(fsx.readFileSync(journal), avant);
      });
    }
  }
  test('réservation groupée mixte (autorisée + exclue) : refus total, journal inchangé (aucune écriture partielle)', () => {
    const avant = fsx.readFileSync(journal);
    const r = reserver('maths.proportionnalite', 'fr.changer-representation', '--palier', 'nI');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /notion\(s\) exclue\(s\) : fr\.changer-representation/);
    assert.deepEqual(fsx.readFileSync(journal), avant);
  });
  test('témoin : une notion autorisée est bien réservée dans la copie (le refus ci-dessus n\'est pas un échec générique)', () => {
    const avant = fsx.readFileSync(journal, 'utf8');
    const r = reserver('maths.proportionnalite', '--palier', 'nI');
    assert.equal(r.status ?? 0, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /✓ réservé set_fonda_proportionnalite_nI_\d{2}/);
    assert.notEqual(fsx.readFileSync(journal, 'utf8'), avant);
  });
});

// --- Phase 1 « lots 6e » (décision d'Éric, 2026-12-29) ----------------------------------------
describe('public 6e : prompt, CLI, publics.json et génération', () => {
  const G = require('./generer-lot-fonda.js');
  const REFJ = require('../data/referentiel.json');
  const { execFileSync, spawnSync } = require('child_process');
  const fsx = require('fs'); const px = require('path'); const os = require('os');
  const vm = require('vm');
  // Prompt de RÉFÉRENCE : construirePrompt tel qu'il était avant ce chantier (base 1f2ad79).
  const BASE = '1f2ad79';
  const source = execFileSync('git', ['show', `${BASE}:fonda/scripts/generer-lot-fonda.js`], { cwd: px.join(__dirname, '..', '..'), maxBuffer: 16 * 1024 * 1024 }).toString('utf8');
  const debut = source.indexOf('function construirePrompt(');
  const ancien = vm.runInNewContext(`(${source.slice(debut, source.indexOf('\n}\n', debut) + 2)})`, {});
  const maths6e = REFJ.notions.filter((n) => Array.isArray(n.enonce_modele_6e));

  test('sans public : prompt OCTET POUR OCTET identique à l\'ancien, pour chaque notion et palier', () => {
    let n = 0;
    for (const notion of REFJ.notions) {
      for (const palier of notion.paliers) {
        for (const ctx of [{ contextesDejaUtilises: [] }, { contextesDejaUtilises: ['a'], contextesAutresPaliers: ['b', 'c'] }]) {
          const args = { notion, palier, nCartes: 6, ...ctx };
          assert.equal(G.construirePrompt(args), ancien(args), `${notion.id}/${palier}`);
          assert.equal(G.construirePrompt({ ...args, publicCible: null }), ancien(args));
          n += 1;
        }
      }
    }
    assert.ok(n >= 40);
  });
  test('référentiel : les 4 notions maths retenues portent enonce_modele_6e, aucune notion française', () => {
    assert.deepEqual(maths6e.map((n) => n.id).sort(), ['maths.grandeurs-mesures', 'maths.nombres-fractions-relatifs', 'maths.proportionnalite', 'maths.resolution-problemes']);
    for (const n of maths6e) for (const x of n.enonce_modele_6e) assert.match(x, /\(DEPP début de 6e 2026, (Problèmes|Automatismes) Q\d+ — \d+,\d % de réussite nationale\)$/);
  });
  test('public 6e : amorces 6e SEULES, bornes du cycle 3, présentation 6e', () => {
    for (const notion of maths6e) {
      const p = G.construirePrompt({ notion, palier: 'nI', nCartes: 6, contextesDejaUtilises: [], publicCible: '6e' });
      for (const x of notion.enonce_modele_6e) assert.ok(p.includes(x), x);
      for (const x of notion.enonce_modele) assert.ok(!p.includes(x), `amorce 4e présente : ${x}`);
      assert.match(p, /ENTRENT EN 6e/);
      assert.match(p, /PUBLIC VISÉ : ÉLÈVES DE 6e/);
      assert.match(p, /INTERDIT : nombres relatifs/);
      assert.doesNotMatch(p, /indépendant du niveau de classe précis/);
      assert.ok(p.includes('PALIER DEMANDÉ POUR CETTE GÉNÉRATION : nI'));
    }
  });
  test('public 6e sans enonce_modele_6e, ou public inconnu : erreur', () => {
    const fr = REFJ.notions.find((n) => n.id === 'fr.lexique');
    assert.throws(() => G.construirePrompt({ notion: fr, palier: 'nI', nCartes: 6, contextesDejaUtilises: [], publicCible: '6e' }), /enonce_modele_6e absent/);
    assert.throws(() => G.construirePrompt({ notion: maths6e[0], palier: 'nI', nCartes: 6, contextesDejaUtilises: [], publicCible: '5e' }), /non géré/);
  });
  test('construirePrompt reste autonome (copié dans n8n)', () => {
    const f = vm.runInNewContext(`(${G.construirePrompt.toString()})`, { Array, Error });
    const args = { notion: maths6e[0], palier: 'nF', nCartes: 6, contextesDejaUtilises: [], publicCible: '6e' };
    assert.equal(f(args), G.construirePrompt(args));
  });

  test('CLI --public : consomme sa valeur ; 6e seul ; avec --reserver seulement ; jamais en double', () => {
    assert.deepEqual(G.analyserArgumentsCli(['--reserver', 'maths.proportionnalite', '--public', '6e', '--palier', 'nI']),
      { args: ['--reserver', 'maths.proportionnalite'], palier: 'nI', publicCible: '6e' });
    assert.deepEqual(G.analyserArgumentsCli(['--reserver', 'x', '--palier', 'nF']), { args: ['--reserver', 'x'], palier: 'nF' }, 'sans --public : forme historique');
    for (const [argv, motif] of [
      [['--reserver', 'x', '--public'], /valeur 6e attendue/],
      [['--reserver', 'x', '--public', '--palier', 'nI'], /valeur 6e attendue/],
      [['--reserver', 'x', '--public', '5e'], /inconnu/],
      [['--reserver', 'x', '--public', '6e', '--public', '6e'], /en double/],
      [['--set-id=a', '--public', '6e'], /seulement avec --reserver/],
    ]) assert.throws(() => G.analyserArgumentsCli(argv), motif, argv.join(' '));
  });

  test('reserverPublic : ajoute [c3], trie, refuse doublon, exclu, notion sans amorce, fichier invalide', () => {
    const base = { schema: 'publics-fonda/v1', note: 'n', reserves: {}, exclus: { c3: ['set_fonda_proportionnalite_nI_02'] } };
    const prop = REFJ.notions.find((n) => n.id === 'maths.proportionnalite');
    const r = G.reserverPublic(base, ['set_fonda_proportionnalite_nI_05', 'set_fonda_proportionnalite_nI_04'], '6e', [prop]);
    assert.deepEqual(Object.entries(r.reserves), [['set_fonda_proportionnalite_nI_04', ['c3']], ['set_fonda_proportionnalite_nI_05', ['c3']]]);
    assert.deepEqual(base.reserves, {}, 'entrée non modifiée');
    assert.deepEqual(r.exclus, base.exclus);
    assert.throws(() => G.reserverPublic(r, ['set_fonda_proportionnalite_nI_04'], '6e', [prop]), /déjà dans publics/);
    assert.throws(() => G.reserverPublic(base, ['set_fonda_proportionnalite_nI_02'], '6e', [prop]), /déjà exclu/);
    assert.throws(() => G.reserverPublic(base, ['set_fonda_lexique_nI_04'], '6e', [REFJ.notions.find((n) => n.id === 'fr.lexique')]), /enonce_modele_6e absent pour : fr\.lexique/);
    assert.throws(() => G.reserverPublic({ ...base, schema: 'x' }, ['set_fonda_proportionnalite_nI_04'], '6e', [prop]), /schema/);
    assert.throws(() => G.reserverPublic(base, ['set_fonda_proportionnalite_nI_04'], '5e', [prop]), /inconnu/);
  });

  describe('genererReserve : public relu dans publics.json, jamais deviné', () => {
    const ID = 'set_fonda_proportionnalite_nI_04';
    const REF = 'ma-ref-6e01';
    const J = { schema: 'set-ids-journal/v1', lignes: [{ set_id: ID, transition: 'reserve', le: '2026-12-29', ref: REF }] };
    const publics = (reserves) => ({ schema: 'publics-fonda/v1', reserves, exclus: {} });
    function deps(x) {
      const appels = [];
      return { appels, d: {
        lireJournalDesign: () => ({ sha: 'a'.repeat(40), journal: J }), lireJournalLocal: () => J, setIdsExistants: () => [],
        generer: async (a) => { appels.push(a); return { ok: false, erreur: 'stub' }; },
        contextes: () => [], existe: () => false, preparer: () => {}, ecrire: () => {}, log: () => {}, ...x,
      } };
    }
    const lancer = (d) => G.genererReserve({ setId: ID, ref: REF, nCartes: 6, referentiel: REFJ }, d);
    test('réservé à c3 -> publicCible 6e transmis au générateur', async () => {
      const { d, appels } = deps({ lirePublics: () => publics({ [ID]: ['c3'] }) });
      await lancer(d);
      assert.equal(appels.length, 1);
      assert.equal(appels[0].publicCible, '6e');
    });
    test('non réservé -> appel IDENTIQUE à l\'ancien (aucune clé publicCible)', async () => {
      const { d, appels } = deps({ lirePublics: () => publics({}) });
      await lancer(d);
      assert.equal(appels.length, 1);
      assert.ok(!('publicCible' in appels[0]));
    });
    for (const [nom, lirePublics] of [
      ['publics.json illisible', () => { throw new Error('ENOENT publics.json'); }],
      ['publics.json mal formé', () => ({ schema: 'x' })],
      ['réservation sans public prévu', () => publics({ [ID]: ['c3', 'c4-fin'] })],
    ]) {
      test(`refus avant API : ${nom}`, async () => {
        const { d, appels } = deps({ lirePublics });
        const r = await lancer(d);
        assert.equal(r.ok, false);
        assert.equal(appels.length, 0);
      });
    }
    test('réservé 6e mais notion sans enonce_modele_6e : refus avant API', async () => {
      const IDF = 'set_fonda_lexique_nI_04';
      const JF = { schema: 'set-ids-journal/v1', lignes: [{ set_id: IDF, transition: 'reserve', le: '2026-12-29', ref: REF }] };
      const { d, appels } = deps({ lireJournalDesign: () => ({ sha: 'a'.repeat(40), journal: JF }), lireJournalLocal: () => JF, lirePublics: () => publics({ [IDF]: ['c3'] }) });
      const r = await G.genererReserve({ setId: IDF, ref: REF, nCartes: 6, referentiel: REFJ }, d);
      assert.equal(r.ok, false);
      assert.match(r.raison, /enonce_modele_6e absent/);
      assert.equal(appels.length, 0);
    });
  });

  describe('--reserver --public 6e (copie isolée du dépôt)', () => {
    const tmp = fsx.mkdtempSync(px.join(os.tmpdir(), 'fonda-reserver-6e-'));
    fsx.cpSync(px.join(__dirname, '..'), px.join(tmp, 'fonda'), { recursive: true });
    after(() => fsx.rmSync(tmp, { recursive: true, force: true }));
    const script = px.join(tmp, 'fonda', 'scripts', 'generer-lot-fonda.js');
    const journal = px.join(tmp, 'fonda', 'data', 'set_ids-journal.json');
    const fichierPublics = px.join(tmp, 'fonda', 'data', 'publics.json');
    const reserver = (...a) => spawnSync(process.execPath, [script, '--reserver', ...a], { encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
    test('notion française (sans amorce 6e) : refus, journal et publics.json inchangés', () => {
      const j = fsx.readFileSync(journal); const p = fsx.readFileSync(fichierPublics);
      const r = reserver('fr.lexique', '--palier', 'nI', '--public', '6e');
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /Réservation refusée : enonce_modele_6e absent pour : fr\.lexique/);
      assert.deepEqual(fsx.readFileSync(journal), j);
      assert.deepEqual(fsx.readFileSync(fichierPublics), p);
    });
    test('maths.proportionnalite nI : journal ET publics.json écrits, réservation [c3]', () => {
      const r = reserver('maths.proportionnalite', '--palier', 'nI', '--public', '6e');
      assert.equal(r.status ?? 0, 0, r.stdout + r.stderr);
      const m = /✓ réservé (set_fonda_proportionnalite_nI_\d{2}) {2}ref=\S+ {2}public=6e/.exec(r.stdout);
      assert.ok(m, r.stdout);
      const p = JSON.parse(fsx.readFileSync(fichierPublics, 'utf8'));
      assert.deepEqual(p.reserves[m[1]], ['c3']);
      assert.ok(JSON.parse(fsx.readFileSync(journal, 'utf8')).lignes.some((l) => l.set_id === m[1] && l.transition === 'reserve'));
      assert.equal(G.publicDuSetId(m[1], p), '6e');
    });
  });
});
