// Suite de tests — page mode Box-FONDA (T4), fonda/page/bootstrap.js.
// Couvre spécifiquement l'exigence : un defi_id introuvable dans calendar.json
// (expiré, faute de frappe, semaine passée non programmée) doit basculer en mode
// entraînement, SANS exception JS et SANS page blanche. Dom factice, zéro dépendance.
//
// Usage : node --test fonda/page/bootstrap.test.js

'use strict';

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const REFERENTIEL = require('../data/referentiel.json');
const CATALOGUE = require('../data/catalogue-fonda.json');
// Lot HISTORIQUE épinglé (6 cartes, relu par Éric) : toujours ouvert par ?set=, jamais par
// notion/palier — ce lien-là sert le lot le PLUS RÉCENT du couple, qui change à chaque publication.
const SET_CONSIGNE_NI = 'set_fonda_comprendre-consigne_nI_01';
const CHEMIN_CONSIGNE_NI = 'fonda/data/lots/set_fonda_comprendre-consigne_nI_01.json';
const LOT_CONSIGNE_NI = require('../data/lots/set_fonda_comprendre-consigne_nI_01.json');
const LIEN_CONSIGNE_NI = `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`;
// Lot le plus récent de fr.comprendre-consigne/nI, DÉRIVÉ du catalogue (plus grande séquence).
const sequence = (setId) => Number(/_(\d{2})$/.exec(setId)[1]);
const LOTS_CONSIGNE_NI = CATALOGUE.lots.filter((e) => e.notion_id === 'fr.comprendre-consigne' && e.palier === 'nI');
const PLUS_RECENT_CONSIGNE_NI = LOTS_CONSIGNE_NI.slice().sort((a, b) => sequence(b.set_id) - sequence(a.set_id))[0];
const LOT_PLUS_RECENT_CONSIGNE_NI = require(`../data/${PLUS_RECENT_CONSIGNE_NI.fichier}`);

const SEMAINE_41 = {
  iso_week: 41,
  du: '2026-10-05',
  au: '2026-10-11',
  entrees: [
    { notion_id: 'maths.resolution-problemes', matiere: 'maths', palier: 'nI', niveau_cible: '6e', set_id: 'set_fonda_resolution-problemes_nI_01' },
  ],
};
const CALENDRIER = { version: 1, last_updated: '2026-10-05', semaines: [SEMAINE_41] };

// --- DOM/fetch factices (zéro dépendance) -----------------------------------------

// textContent agrège récursivement depuis les enfants, comme un vrai DOM (nécessaire
// pour vérifier le texte de la signature à deux lignes, relecture Codex #10 — voir
// carte-reponse-produite.test.js pour le même motif).
function creerElementFactice(tag) {
  return {
    tagName: tag, className: '', href: '', src: '', type: '', style: {},
    value: '', disabled: false, autocomplete: '', dataset: {}, attributes: {},
    children: [],
    _text: '',
    classList: { add() {}, remove() {} },
    get textContent() {
      return this.children.length > 0
        ? this.children.map((c) => (c && typeof c.textContent === 'string') ? c.textContent : '').join('')
        : this._text;
    },
    set textContent(v) { this._text = v; this.children = []; },
    get innerHTML() { return this._text; },
    set innerHTML(v) { this._text = v; this.children = []; },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(n) { this.children.push(n); return n; },
    setAttribute(k, v) { this.attributes[k] = v; },
    focus() {},
    addEventListener(evt, fn) { (this._listeners = this._listeners || {})[evt] = (this._listeners[evt] || []).concat(fn); },
    __click() { ((this._listeners || {}).click || []).forEach((fn) => fn({})); },
    __keydown(key) { ((this._listeners || {}).keydown || []).forEach((fn) => fn({ key })); },
  };
}

// Chargeur de <script> RÉALISTE (relecture Codex PR #2, #10) : aucun global FONDA
// n'est pré-injecté. Chaque <script> ajouté à <head> est réellement ÉVALUÉ au tick
// suivant, en mode NAVIGATEUR (vm, sans `module` ni `require` : la branche UMD
// navigateur est celle qui s'exécute, avec ses vraies dépendances globales), puis
// onload est appelé. `echecs` (Set de chemins) simule une erreur réseau -> onerror.
// `journalScripts` reçoit chaque src injectée (ordre + absence de doublons).
// SRI : si la balise porte `integrity`, l'empreinte des octets servis est réellement
// comparée (comme un navigateur) — discordance -> onerror, script jamais exécuté.
// `remplacements` (chemin -> code) sert un autre contenu que le fichier committé.
const vm = require('vm');
const fsTest = require('fs');
const pathTest = require('path');

const cryptoTest = require('crypto');
function creerDocumentFactice({ echecs = new Set(), journalScripts = [], remplacements = {} } = {}) {
  const body = creerElementFactice('body');
  const head = creerElementFactice('head');
  head.appendChild = (el) => {
    head.children.push(el);
    if (el && el.tagName === 'script') {
      journalScripts.push(el.src);
      setTimeout(() => {
        const chemin = el.src.split('?')[0];
        if (echecs.has(chemin)) { if (typeof el.onerror === 'function') el.onerror(new Error('réseau')); return; }
        const code = remplacements[chemin] !== undefined ? remplacements[chemin] : fsTest.readFileSync(pathTest.join(__dirname, '..', '..', chemin), 'utf8');
        if (el.integrity) {
          const sri = 'sha256-' + cryptoTest.createHash('sha256').update(code).digest('base64');
          if (el.integrity !== sri || el.crossOrigin !== 'anonymous') { if (typeof el.onerror === 'function') el.onerror(new Error('SRI')); return; }
        }
        // Date de l'hôte : dans un navigateur, bootstrap.js et les modules partagent UN realm
        // (soumettreTentative teste `maintenant() instanceof Date` sur la date de bootstrap.js).
        vm.runInNewContext(code, { self: global.window, window: global.window, document: global.document, console, crypto: globalThis.crypto, TextEncoder, Date });
        if (typeof el.onload === 'function') el.onload();
      }, 0);
    }
    return el;
  };
  let root = null;
  return {
    body, head,
    createElement: (tag) => creerElementFactice(tag),
    getElementById: (id) => (id === 'fondaRoot' ? root : null),
    querySelector: () => null,
    addEventListener() {},
    _definirRoot(r) { root = r; },
  };
}

// fetch factice : classes/referentiel/calendrier de test ; pour un lot FONDA
// (fonda/data/lots-fonda-calibration/...), sert soit une fixture explicite (`lots`),
// soit, par défaut, le VRAI fichier committé (cohérent pour les tests d'intégration
// qui n'ont besoin d'aucune fixture synthétique) ; échoue sur le reste.
const MOTEURS = require('../engine/moteurs.json');
function creerFetchFactice({ calendrier = CALENDRIER, lots = {}, catalogue = CATALOGUE, moteurs = MOTEURS } = {}) {
  return async (chemin) => {
    if (chemin === 'fonda/engine/moteurs.json') return { ok: true, json: async () => JSON.parse(JSON.stringify(moteurs)) };
    // classes.json n'est plus lu (SPEC-moteur-a §6 : plus de roster) : le servir ferait
    // passer un fetch résiduel inaperçu ; il tombe donc dans l'échec générique ci-dessous.
    if (chemin.includes('referentiel.json')) {
      return global.__referentielEnPanne ? { ok: false } : { ok: true, json: async () => REFERENTIEL };
    }
    if (chemin.includes('calendar.json')) return { ok: true, json: async () => calendrier };
    if (chemin === 'fonda/data/catalogue-fonda.json') {
      return catalogue ? { ok: true, json: async () => JSON.parse(JSON.stringify(catalogue)) } : { ok: false };
    }
    if (chemin.startsWith('fonda/data/lots/')) {
      if (lots[chemin]) return { ok: true, json: async () => lots[chemin] };
      try {
        const donnees = JSON.parse(fsTest.readFileSync(pathTest.join(__dirname, '../..', chemin), 'utf8'));
        return { ok: true, json: async () => donnees };
      } catch { return { ok: false }; }
    }
    return { ok: false };
  };
}

// `config` : window.BOX_CONFIG (absent par défaut : mode dégradé de l'émission).
// `reponseWebhook` : réponse du fetch factice À L'URL du webhook de collecte —
// true (2xx), false (404), 'rejet' (erreur réseau), 'jamais' (ne répond jamais), ou une
// fonction (chemin, options) -> Promise (réponse pilotée par le test).
async function demarrerBootstrap({ search, calendrier, lots, catalogue, journalFetch, journalOptions, echecs, journalScripts, remplacements, config, reponseWebhook = false }) {
  const doc = creerDocumentFactice({ echecs, journalScripts, remplacements });
  // document.body.appendChild('fondaRoot' div) -> on l'intercepte pour pouvoir le relire
  const originalAppendChild = doc.body.appendChild.bind(doc.body);
  doc.body.appendChild = (el) => { doc._definirRoot(el); return originalAppendChild(el); };

  global.document = doc;
  global.window = { location: { search, origin: 'https://ericduchateau.github.io', pathname: '/box/index.html' } };
  if (config !== undefined) global.window.BOX_CONFIG = config;
  const fetchFactice = creerFetchFactice({ calendrier, lots, ...(catalogue !== undefined ? { catalogue } : {}) });
  global.fetch = (chemin, options) => {
    if (journalFetch) journalFetch.push(chemin);
    if (journalOptions) journalOptions.push([chemin, options]);
    if (config && chemin === config.WEBHOOK_FONDA_EVENTS) {
      if (typeof reponseWebhook === 'function') return reponseWebhook(chemin, options);
      if (reponseWebhook === 'jamais') return new Promise(() => {});
      if (reponseWebhook === 'rejet') return Promise.reject(new Error('réseau'));
      return Promise.resolve({ ok: reponseWebhook === true, status: reponseWebhook === true ? 200 : 404 });
    }
    return fetchFactice(chemin);
  };

  delete require.cache[require.resolve('./bootstrap.js')];
  require('./bootstrap.js');

  // Laisse le temps à la chaîne de promesses (fetch factice + chargement de script
  // simulé via setTimeout ci-dessus) de se dérouler avant d'inspecter le DOM factice.
  for (let i = 0; i < 40; i += 1) await new Promise((r) => setTimeout(r, 0));

  return doc.getElementById('fondaRoot');
}

describe('defi introuvable (expiré / faute de frappe / semaine non programmée) -> entraînement, jamais d\'exception, jamais de page blanche', () => {
  const casDefiIntrouvable = [
    { libelle: 'faute de frappe dans le slug', defi: 'defi_2026-w41_6e_resolution-problmes_nI' },
    { libelle: 'semaine non programmée (absente du calendrier)', defi: 'defi_2026-w52_6e_resolution-problemes_nI' },
    { libelle: 'semaine passée, jamais programmée pour ce niveau/notion', defi: 'defi_2024-w01_6e_resolution-problemes_nI' },
    { libelle: 'même semaine, autre année (année validée à la résolution)', defi: 'defi_2027-w41_6e_resolution-problemes_nI' },
    { libelle: 'palier sans entrée programmée', defi: 'defi_2026-w41_6e_resolution-problemes_nF' },
    { libelle: 'ancien format par classe (bascule propre, plus résolu)', defi: 'defi_2026-w41_601_resolution-problemes' },
    { libelle: 'defi_id complètement malformé', defi: 'pas-un-defi-id' },
    { libelle: 'defi absent (paramètre manquant)', defi: undefined },
  ];

  for (const { libelle, defi } of casDefiIntrouvable) {
    test(`${libelle} -> page non blanche, aucune exception`, async () => {
      const search = defi !== undefined ? `?fonda=1&defi=${encodeURIComponent(defi)}` : '?fonda=1';
      const root = await demarrerBootstrap({ search, calendrier: CALENDRIER });
      assert.ok(root, 'un conteneur #fondaRoot doit exister');
      const texte = (root.textContent || root.children.map((c) => c.textContent).join('')).trim();
      assert.ok(texte.length > 0, `page blanche pour le cas "${libelle}"`);
    });
  }

  test('calendrier totalement vide (état réel actuel, avant Moteur A) -> entraînement, pas de page blanche', async () => {
    const calendrierVide = { version: 1, last_updated: '', semaines: [] };
    const root = await demarrerBootstrap({ search: '?fonda=1&defi=defi_2026-w41_6e_resolution-problemes_nI', calendrier: calendrierVide });
    const texte = (root.textContent || root.children.map((c) => c.textContent).join('')).trim();
    assert.ok(texte.length > 0);
  });

  test('aucune écriture localStorage n\'est tentée pour un défi introuvable (pas d\'émission T3)', async () => {
    let ecritures = 0;
    global.localStorage = { getItem: () => null, setItem: () => { ecritures += 1; } };
    await demarrerBootstrap({ search: '?fonda=1&defi=defi_2026-w52_6e_resolution-problemes_nI', calendrier: CALENDRIER });
    assert.equal(ecritures, 0);
    delete global.localStorage;
  });
});

describe('defi résolu avec succès -> le lot programmé (set_id du calendrier) est rendu', () => {
  test('un lien valide rend le lot dont le set_id vient du calendrier, avec le niveau lu dans le defi_id', async () => {
    const journal = [];
    const root = await demarrerBootstrap({ search: '?fonda=1&defi=defi_2026-w41_6e_resolution-problemes_nI', calendrier: CALENDRIER, journalFetch: journal });
    assert.match(texteDe(root), /— niveau 6e/);
    assert.doesNotMatch(texteDe(root), /classe/);
    assert.equal(journal.some((c) => c.includes('classes.json')), false, 'classes.json n\'est plus chargé');
    assert.match(texteDe(root), /Carte 1 \/ 6/);
  });

  test('set_id programmé mais absent du catalogue publié -> « pas disponible », rien rendu', async () => {
    const cal = { ...CALENDRIER, semaines: [{ ...SEMAINE_41, entrees: [{ ...SEMAINE_41.entrees[0], set_id: 'set_fonda_resolution-problemes_nI_92' }] }] };
    const root = await demarrerBootstrap({ search: '?fonda=1&defi=defi_2026-w41_6e_resolution-problemes_nI', calendrier: cal });
    assert.match(texteDe(root), /pas disponible/);
    assert.doesNotMatch(texteDe(root), /Carte 1/);
  });
});

function trouverBoutonParTexte(el, texteBouton) {
  if (!el || !el.children) return null;
  for (const c of el.children) {
    if (c && c.textContent === texteBouton) return c;
    const trouve = trouverBoutonParTexte(c, texteBouton);
    if (trouve) return trouve;
  }
  return null;
}

function texteDe(root) {
  return (root.textContent || '').trim() || root.children.map((c) => c.textContent).join(' ');
}

// --- Sélecteur de niveau (chantier visuel feat/box-fonda-theme-switch) -------------
// Remplace l'ancien message d'erreur "Niveau manquant" : c'est la cible du switch
// BOX->FONDA (App.goFonda()) tant qu'aucun niveau n'est connu (localStorage vide).

function trouverParClasse(el, classe) {
  return (el.children || []).find((c) => c && c.className === classe);
}

describe('?page=niveau SANS niveau -> sélecteur de niveau (plus l\'ancien message d\'erreur)', () => {
  test('affiche le bloc .fonda-niveau-picker avec un bouton par niveau par défaut (calendrier vide)', async () => {
    const calendrierVide = { version: 1, last_updated: '', semaines: [] };
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau', calendrier: calendrierVide });
    const bloc = trouverParClasse(root, 'fonda-niveau-picker');
    assert.ok(bloc, 'bloc .fonda-niveau-picker absent');
    const grille = trouverParClasse(bloc, 'fonda-niveau-picker__grille');
    assert.ok(grille, 'grille de boutons absente');
    const libelles = grille.children.map((a) => a.textContent);
    assert.deepEqual(libelles, ['6e', '5e', '4e', '3e']);
    grille.children.forEach((a) => {
      assert.match(a.href, /\?fonda=1&page=niveau&niveau=\dE/i);
    });
  });

  test('ancien message "Niveau manquant" disparu : aucun fonda-message en texte brut à sa place', async () => {
    const calendrierVide = { version: 1, last_updated: '', semaines: [] };
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau', calendrier: calendrierVide });
    const messages = (root.children || []).filter((c) => c && c.className === 'fonda-message');
    assert.equal(messages.length, 0, 'le sélecteur remplace le message, il ne doit plus apparaître');
  });

  test('niveaux proposés dérivés de la semaine courante quand elle a des défis (pas les 4 par défaut à l\'aveugle)', async () => {
    // &semaine=41 : cible explicitement SEMAINE_41 plutôt que de compter sur
    // new Date() pour tomber dans sa plage (2026-10-05..11) — sans ça, ce test
    // casse tout seul le jour où il tourne hors de cette fenêtre (relecture Codex).
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau&semaine=41', calendrier: CALENDRIER });
    const bloc = trouverParClasse(root, 'fonda-niveau-picker');
    const grille = trouverParClasse(bloc, 'fonda-niveau-picker__grille');
    const libelles = grille.children.map((a) => a.textContent);
    assert.deepEqual(libelles, ['6e'], 'seul "6e" a un défi programmé dans CALENDRIER (SEMAINE_41)');
  });

  test('un en-tête (.fonda-lockup) est présent sur la page du sélecteur', async () => {
    const calendrierVide = { version: 1, last_updated: '', semaines: [] };
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau', calendrier: calendrierVide });
    const header = trouverParClasse(root, 'fonda-header');
    assert.ok(header, 'en-tête .fonda-header absent');
  });

  test('la signature est en DEUX lignes distinctes "À FOND" / "FOND[A]!" (relecture Codex #10 — jamais fusionnées sur une seule ligne)', async () => {
    const calendrierVide = { version: 1, last_updated: '', semaines: [] };
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau', calendrier: calendrierVide });
    const header = trouverParClasse(root, 'fonda-header');
    const lockup = trouverParClasse(header, 'fonda-lockup fonda-lockup--compact');
    const sign = (lockup.children || []).find((c) => c && c.className === 'fonda-sign');
    assert.ok(sign, 'span .fonda-sign absent');
    const l1 = trouverParClasse(sign, 'l1');
    const l2 = trouverParClasse(sign, 'l2');
    assert.ok(l1 && l2, 'les deux lignes l1/l2 doivent exister séparément');
    assert.equal(l1.textContent, 'ÀFOND');
    assert.equal(l2.textContent, 'FONDA!');
  });
});

describe('?page=niveau AVEC niveau -> comportement inchangé, plus la persistance du choix', () => {
  test('niveau connu : écrit le niveau dans localStorage (pour que le switch BOX->FONDA le retrouve)', async () => {
    const ecritures = [];
    global.localStorage = { getItem: () => null, setItem: (k, v) => ecritures.push([k, v]) };
    await demarrerBootstrap({ search: '?fonda=1&page=niveau&niveau=6e', calendrier: CALENDRIER });
    delete global.localStorage;
    assert.deepEqual(ecritures, [['box_fonda_niveau', '6e']]);
  });

  test('localStorage indisponible (navigation privée) : aucune exception, page toujours rendue', async () => {
    global.localStorage = { getItem() { throw new Error('indisponible'); }, setItem() { throw new Error('indisponible'); } };
    // &semaine=41 : même raison que ci-dessus, pas de dépendance à new Date().
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau&niveau=6e&semaine=41', calendrier: CALENDRIER });
    delete global.localStorage;
    const liste = trouverParClasse(root, 'fonda-liens-niveau');
    assert.ok(liste, 'la page doit continuer de se rendre malgré le repli localStorage');
  });

  test('un lien "Changer de niveau" est présent sur la liste de défis (relecture Codex #6 — plus d\'impasse une fois un niveau choisi)', async () => {
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau&niveau=6e&semaine=41', calendrier: CALENDRIER });
    const liens = (root.children || []).filter((c) => c && c.className === 'fonda-header__back');
    const lienChanger = liens.find((a) => a.textContent === 'Changer de niveau');
    assert.ok(lienChanger, 'lien "Changer de niveau" absent');
    assert.match(lienChanger.href, /\?fonda=1&page=niveau&semaine=41$/, 'le lien ne doit pas réutiliser le niveau actuel');
  });

  test('valeur de niveau invalide (ni niveau par défaut, ni défi programmé) : sélecteur affiché, AUCUNE écriture localStorage (relecture Codex #6)', async () => {
    const ecritures = [];
    global.localStorage = { getItem: () => null, setItem: (k, v) => ecritures.push([k, v]) };
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau&niveau=zzz&semaine=41', calendrier: CALENDRIER });
    delete global.localStorage;
    assert.deepEqual(ecritures, [], 'une valeur invalide ne doit jamais être persistée');
    const bloc = trouverParClasse(root, 'fonda-niveau-picker');
    assert.ok(bloc, 'une valeur invalide doit retomber sur le sélecteur, pas sur un résultat basé sur elle');
  });
});

// --- Câblage des fiches FONDA (chantier feat/box-fonda-cablage) --------------------

// Récupère les fonctions pures exportées par bootstrap.js (adapterCarte, cheminLot...)
// — search '?page=carte' sans notion : demarrer() sort de façon SYNCHRONE (message
// "notion ou palier manquant"), sans aucune continuation asynchrone qui viendrait
// écrire plus tard dans le DOM factice du test suivant.
function obtenirExportsBootstrap() {
  global.document = creerDocumentFactice();
  global.window = { location: { search: '?page=carte' } };
  delete require.cache[require.resolve('./bootstrap.js')];
  return require('./bootstrap.js');
}

describe('cheminLot — chemin issu de l\'entrée du catalogue, jamais d\'un paramètre d\'URL', () => {
  test('entrée conforme -> fonda/data/lots/<set_id>.json', () => {
    const { cheminLot } = obtenirExportsBootstrap();
    assert.equal(cheminLot(CATALOGUE.lots[0]), `fonda/data/lots/${CATALOGUE.lots[0].set_id}.json`);
  });
  test('entrée absente ou fichier ≠ lots/<set_id>.json -> null', () => {
    const { cheminLot } = obtenirExportsBootstrap();
    assert.equal(cheminLot(null), null);
    assert.equal(cheminLot({ set_id: SET_CONSIGNE_NI, fichier: '../referentiel.json' }), null);
    assert.equal(cheminLot({ set_id: SET_CONSIGNE_NI, fichier: 'lots/autre.json' }), null);
  });
});

const MOTEUR_V1 = require('../engine/moteur-correction-v1.js').creerMoteur();

describe('badge élève — LU dans l\'entrée attestée du catalogue, jamais déduit (CDC §12)', () => {
  test('renvoie entree.relecteur tel quel ({ forme, nom_affiche, id })', () => {
    const { badgeDepuisEntree } = obtenirExportsBootstrap();
    const r = { forme: 'relue_par', nom_affiche: 'Éric Duchateau', id: 'eric' };
    assert.equal(badgeDepuisEntree({ relecteur: r }), r);
  });
  test('repli générique SANS nom si l\'entrée n\'a pas de relecteur exploitable — jamais déduit de la matière', () => {
    const { badgeDepuisEntree } = obtenirExportsBootstrap();
    for (const e of [null, {}, { relecteur: {} }, { relecteur: { nom_affiche: ' ' } }, { relecteur: { nom_affiche: { toString: null } } }, { matiere: 'Mathématiques' }]) {
      assert.deepEqual({ ...badgeDepuisEntree(e) }, { forme: 'relue_par', nom_affiche: 'un professeur', id: null });
    }
  });
  test('preparerCarte (moteur) transporte question/profil/reponses_acceptees/unite, jamais contexte', () => {
    const c = MOTEUR_V1.preparerCarte({ question: 'Combien ?', profil_correction: 'numerique', reponses_acceptees: ['8 cm', '8'], unite: 'cm', numero: 1, contexte: 'x' });
    assert.equal(c.question, 'Combien ?');
    assert.deepEqual([...c.reponses_acceptees], ['8 cm', '8']);
    assert.equal(c.unite, 'cm');
    assert.equal('contexte' in c, false, 'contexte jamais transmis (ni affiché ni noté)');
  });
});

describe('Page niveau -> lien vers l\'index d\'entraînement libre', () => {
  test('le lien est présent et pointe vers ?fonda=1&page=entrainement', async () => {
    const calendrierVide = { version: 1, last_updated: '', semaines: [] };
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau', calendrier: calendrierVide });
    const liens = (root.children || []).filter((c) => c && c.className === 'fonda-header__back');
    const index = liens.find((a) => a.textContent === 'S\'entraîner librement — toutes les notions');
    assert.ok(index, 'lien vers l\'index absent de la page niveau');
    assert.match(index.href, /\?fonda=1&page=entrainement$/);
  });
});

describe('?page=carte — rendu réel d\'un paquet FONDA (plus de stub "contenu à venir")', () => {
  test('lot manquant dans le lien : message clair, pas de crash', async () => {
    const root = await demarrerBootstrap({ search: '?fonda=1&page=carte', calendrier: CALENDRIER });
    assert.match(texteDe(root), /lot manquant/i);
  });

  test('lien canonique ?set=<set_id> : le lot publié est rendu', async () => {
    const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}` });
    assert.match(texteDe(root), /Carte 1 \/ 6/);
  });

  test('compat ancien lien notion/palier : résolu par le catalogue vers le lot le PLUS RÉCENT du couple (dérivé)', async () => {
    const journal = [];
    const root = await demarrerBootstrap({ search: '?fonda=1&page=carte&notion=fr.comprendre-consigne&palier=nI', journalFetch: journal });
    assert.match(texteDe(root), new RegExp(`Carte 1 / ${LOT_PLUS_RECENT_CONSIGNE_NI.cartes.length}(?!\\d)`));
    assert.ok(journal.includes(`fonda/data/${PLUS_RECENT_CONSIGNE_NI.fichier}`), 'le lot servi est le plus récent du catalogue');
    for (const e of LOTS_CONSIGNE_NI.filter((x) => x !== PLUS_RECENT_CONSIGNE_NI)) assert.ok(!journal.includes(`fonda/data/${e.fichier}`), `${e.set_id} : plus ancien, jamais servi par ce lien`);
  });

  test('lot introuvable (fetch échoue) : message clair, pas de page blanche', async () => {
    const root = await demarrerBootstrap({ search: '?fonda=1&page=carte&notion=inconnue.xyz&palier=nI', calendrier: CALENDRIER });
    const texte = (root.textContent || root.children.map((c) => c.textContent).join('')).trim();
    assert.ok(texte.length > 0);
    assert.doesNotMatch(texte, /contenu à venir/, 'le stub ne doit plus jamais apparaître');
  });

  test('paquet réel ÉPINGLÉ (set=…_nI_01, fichier committé) : carte 1 rendue avec le relecteur ATTESTÉ ("Éric Duchateau")', async () => {
    const root = await demarrerBootstrap({ search: LIEN_CONSIGNE_NI, calendrier: CALENDRIER });
    const texte = (root.textContent || '').trim() || root.children.map((c) => c.textContent).join(' ');
    assert.match(texte, /Comprendre une consigne/, 'le titre du lot doit apparaître');
    assert.match(texte, /Carte 1 \/ 6/, 'le compteur doit annoncer 6 cartes (lot réel committé)');
    assert.doesNotMatch(texte, /contenu à venir/);
    // Relecture Codex PR #2 (#10) : le nom du relecteur doit réellement s'afficher
    // (bandeau de correction, après "Valider").
    tousParClasse(root, 'fonda-reponse-input')[0].value = 'x'; // saisie non vide (garde anti-saisie-vide)
    trouverBoutonParTexte(root, 'Valider').__click();
    await new Promise((r) => setTimeout(r, 0));
    assert.match(texteDe(root), /Éric Duchateau/);
    assert.doesNotMatch(texteDe(root), /Justine/);
  });

  test('"Carte suivante" fait avancer le paquet jusqu\'à l\'écran de fin', async () => {
    const root = await demarrerBootstrap({ search: LIEN_CONSIGNE_NI, calendrier: CALENDRIER });

    const trouverBouton = trouverBoutonParTexte;

    // "Valider" (carte-reponse-produite.js) doit produire un résultat pour révéler
    // "Carte suivante" — on la clique 6 fois (6 cartes dans ce lot réel) pour
    // atteindre l'écran de fin, sans jamais planter.
    for (let i = 0; i < 6; i += 1) {
      const valider = trouverBouton(root, 'Valider');
      assert.ok(valider, `bouton "Valider" absent à l'itération ${i}`);
      const suivant = trouverBouton(root, 'Carte suivante');
      assert.ok(suivant, `bouton "Carte suivante" absent à l'itération ${i}`);
      // Relecture Codex PR #2 (#10) : "Carte suivante" n'apparaît qu'APRÈS un
      // résultat (onResultat) — supprimer ce câblage doit faire échouer ce test.
      assert.equal(suivant.style.display, 'none', `"Carte suivante" visible avant Valider (itération ${i})`);
      tousParClasse(root, 'fonda-reponse-input')[0].value = 'x'; // saisie non vide (garde anti-saisie-vide)
      valider.__click();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(suivant.style.display, '', `"Carte suivante" toujours masqué après Valider (itération ${i})`);
      suivant.__click();
      await new Promise((r) => setTimeout(r, 0));
    }

    const texteFin = (root.textContent || '').trim() || root.children.map((c) => c.textContent).join(' ');
    assert.match(texteFin, /Paquet terminé — 6 carte\(s\) vue\(s\)/);
  });
});

// --- G4 : liste fermée + drapeau de relecture vérifié au rendu (relecture Codex PR #2) ---

describe('G4 — seuls les lots du catalogue publié, intacts et attestés, sont affichables', () => {
  test('lotEstPubliable : true strict uniquement', () => {
    const { lotEstPubliable } = obtenirExportsBootstrap();
    assert.equal(lotEstPubliable({ revue_carte_par_carte: true }), true);
    for (const v of [false, 'true', undefined]) assert.equal(lotEstPubliable({ revue_carte_par_carte: v }), false);
    assert.equal(lotEstPubliable(null), false);
  });

  // Notion réelle du référentiel mais SANS lot publié, garanti par construction :
  // catalogue contrôlé = catalogue réel privé de tout lot de cette notion. Le test ne
  // dépend donc plus de l'état réel du catalogue (fr.lexique a fini par être publié).
  const NOTION_NON_PUBLIEE = 'fr.lexique';
  const SET_CALIBRATION_NON_PUBLIE = 'set_fonda_lexique_nI_01';
  const CATALOGUE_SANS_NOTION = { ...CATALOGUE, lots: CATALOGUE.lots.filter((e) => e.notion_id !== NOTION_NON_PUBLIEE) };

  test('fixture : notion réelle, absente du catalogue contrôlé, qui sert encore un lot publié', async () => {
    assert.ok(REFERENTIEL.notions.some((n) => n.id === NOTION_NON_PUBLIEE));
    assert.ok(!CATALOGUE_SANS_NOTION.lots.some((e) => e.notion_id === NOTION_NON_PUBLIEE || e.set_id === SET_CALIBRATION_NON_PUBLIE));
    assert.ok(CATALOGUE_SANS_NOTION.lots.some((e) => e.set_id === SET_CONSIGNE_NI));
    // Témoin : le catalogue contrôlé reste conforme, un refus ci-dessous vient donc de G4.
    const root = await demarrerBootstrap({ search: LIEN_CONSIGNE_NI, catalogue: CATALOGUE_SANS_NOTION });
    assert.match(texteDe(root), /Carte 1/);
  });

  const refusNonPublie = [
    ['lot NON publié (notion réelle), ancien lien', `?fonda=1&page=carte&notion=${NOTION_NON_PUBLIEE}&palier=nI`],
    ['set_id de calibration non publié', `?fonda=1&page=carte&set=${SET_CALIBRATION_NON_PUBLIE}`],
  ];
  for (const [libelle, search] of refusNonPublie) {
    test(`${libelle} : refusé, AUCUN fetch de lot, message visible`, async () => {
      const journal = [];
      const root = await demarrerBootstrap({ search, catalogue: CATALOGUE_SANS_NOTION, journalFetch: journal });
      assert.deepEqual(journal, ['fonda/data/catalogue-fonda.json']);
      assert.match(texteDe(root), /pas disponible/);
      assert.doesNotMatch(texteDe(root), /Carte 1/);
    });
  }

  const refus = [
    ['palier hostile (traversée)', '?fonda=1&page=carte&notion=x&palier=' + encodeURIComponent('nI/../../referentiel.json#')],
    ['set hostile (traversée)', '?fonda=1&page=carte&set=' + encodeURIComponent('../referentiel')],
  ];
  for (const [libelle, search] of refus) {
    test(`${libelle} : refusé, AUCUN fetch de lot, message visible`, async () => {
      const journal = [];
      const root = await demarrerBootstrap({ search, journalFetch: journal });
      assert.deepEqual(journal.filter((c) => c !== 'fonda/data/catalogue-fonda.json'), []);
      assert.match(texteDe(root), /pas disponible/);
      assert.doesNotMatch(texteDe(root), /Carte 1/);
    });
  }

  const alterations = [
    ['drapeau revue à false', (l) => ({ ...l, revue_carte_par_carte: false })],
    ['UNE réponse acceptée modifiée après attestation (empreinte ≠)', (l) => ({ ...l, cartes: l.cartes.map((c, i) => (i === 2 ? { ...c, reponses_acceptees: [...c.reponses_acceptees, 'triche'] } : c)) })],
    ['question modifiée après attestation (empreinte ≠)', (l) => ({ ...l, cartes: [{ ...l.cartes[0], question: l.cartes[0].question + ' ' }, ...l.cartes.slice(1)] })],
    ['champ hors liste blanche (code_suppression)', (l) => ({ ...l, code_suppression: 'SUP-AAAA1111' })],
    ['champ hors liste blanche dans une carte (prof_email)', (l) => ({ ...l, cartes: [{ ...l.cartes[0], prof_email: 'x@y.z' }, ...l.cartes.slice(1)] })],
    ['set_id du fichier ≠ entrée', (l) => ({ ...l, set_id: 'set_fonda_comprendre-consigne_nI_92' })],
    ['cartes réordonnées (item_ids ≠ entrée)', (l) => ({ ...l, cartes: [l.cartes[1], l.cartes[0], ...l.cartes.slice(2)] })],
  ];
  for (const [libelle, alterer] of alterations) {
    test(`fichier publié altéré — ${libelle} : refusé au rendu`, async () => {
      const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, lots: { [CHEMIN_CONSIGNE_NI]: alterer(LOT_CONSIGNE_NI) } });
      assert.match(texteDe(root), /pas disponible/);
      assert.doesNotMatch(texteDe(root), /Carte 1/);
    });
  }

  test('catalogue non conforme (entrée sans attestation) -> message visible, aucun lot chargé', async () => {
    const journal = [];
    const cat = { ...CATALOGUE, lots: CATALOGUE.lots.map(({ attestation, ...e }) => e) };
    const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, catalogue: cat, journalFetch: journal });
    assert.match(texteDe(root), /Impossible de charger ce défi/);
    assert.deepEqual(journal, ['fonda/data/catalogue-fonda.json']);
  });

  test('catalogue indisponible -> message visible', async () => {
    const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, catalogue: null });
    assert.match(texteDe(root), /Impossible de charger ce défi/);
  });

  test('page=carte : seuls catalogue + registre des moteurs + lot sont lus (ni calendrier, ni classes, ni référentiel)', async () => {
    const journal = [];
    await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, journalFetch: journal });
    assert.deepEqual(journal, ['fonda/data/catalogue-fonda.json', 'fonda/engine/moteurs.json', CHEMIN_CONSIGNE_NI]);
  });
});

// --- Chargement réel des dépendances navigateur (relecture Codex PR #2, #2/#3) ---------

describe('chargement des dépendances FONDA en conditions navigateur (aucun global pré-injecté)', () => {
  // validate.js AVANT evenements.js : evenements.js capture FondaValidate.validerEvenement
  // à l'évaluation de son UMD (chargerScript idempotent : le premier chargé gagne).
  const ORDRE = [
    'fonda/scripts/validate.js?v=1',
    'fonda/engine/catalogue.js?v=4',
    'fonda/engine/evenements.js?v=4',
    'fonda/engine/liens.js?v=5',
    'fonda/engine/carte-reponse-produite.js?v=5',
    'fonda/engine/emission.js?v=1',
  ];
  const MOTEUR = 'fonda/engine/moteur-correction-v1.js';

  test('lien de défi (calendrier) : graphe complet chargé dans l\'ordre, une seule fois, et le défi se lance', async () => {
    const journalScripts = [];
    const root = await demarrerBootstrap({ search: '?fonda=1&defi=defi_2026-w41_6e_resolution-problemes_nI', calendrier: CALENDRIER, journalScripts });
    // Le temple (décor) se charge APRÈS le moteur, hors du graphe du défi.
    const DECOR = /^js\/(vendor\/matter\.min|temple)\.js/;
    assert.deepEqual(journalScripts.filter((s) => !DECOR.test(s)), [...ORDRE, MOTEUR], 'moteur chargé en dernier, après résolution de l\'entrée');
    journalScripts.filter((s) => DECOR.test(s)).forEach((s) => {
      assert.ok(journalScripts.indexOf(s) > journalScripts.indexOf(MOTEUR), `${s} chargé avant le moteur`);
    });
    assert.match(texteDe(root), /— niveau 6e/);
    assert.match(texteDe(root), /Carte 1 \/ 6/);
  });

  for (const fichier of ['js/vendor/matter.min.js', 'js/temple.js']) {
    test(`échec réseau du temple (${fichier}) : le défi continue, sans message d'erreur`, async () => {
      const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, echecs: new Set([fichier]) });
      assert.match(texteDe(root), /Carte 1 \//);
      assert.doesNotMatch(texteDe(root), /Impossible|pas disponible/);
    });
  }

  test('page niveau avec défis programmés : FondaLiens disponible (plus de "FondaLiens is undefined")', async () => {
    const journalScripts = [];
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau&niveau=6e&semaine=41', calendrier: CALENDRIER, journalScripts });
    assert.ok(trouverParClasse(root, 'fonda-liens-niveau'), 'liste de liens absente');
    assert.deepEqual(journalScripts, ORDRE);
  });

  test('page calendrier (chargeur calendrier) : validate.js aussi AVANT evenements.js (même piège de capture)', async () => {
    const journalScripts = [];
    await demarrerBootstrap({ search: '?fonda=1&page=calendrier', calendrier: CALENDRIER, journalScripts });
    assert.deepEqual(journalScripts, [
      'fonda/scripts/validate.js?v=1',
      'fonda/engine/catalogue.js?v=4',
      'fonda/engine/evenements.js?v=4',
      'fonda/engine/liens.js?v=5',
    ]);
  });

  for (const fichier of ORDRE.map((s) => s.split('?')[0])) {
    test(`échec réseau de ${fichier} : message visible, jamais de page blanche`, async () => {
      const root = await demarrerBootstrap({
        search: '?fonda=1&page=carte&notion=fr.comprendre-consigne&palier=nI',
        echecs: new Set([fichier]),
      });
      assert.match(texteDe(root), /Impossible de charger ce défi/);
    });
  }

  test('échec réseau du moteur : « pas disponible » (CDC §4.3), aucune carte', async () => {
    const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, echecs: new Set([MOTEUR]) });
    assert.match(texteDe(root), /pas disponible/);
    assert.doesNotMatch(texteDe(root), /Carte 1/);
  });

  test('moteur servi altéré (SRI discordante) : jamais exécuté, « pas disponible »', async () => {
    const code = fsTest.readFileSync(pathTest.join(__dirname, '../..', MOTEUR), 'utf8').replace("issue === 'presque' && carte.seconde_chance", "issue !== 'juste' && carte.seconde_chance");
    const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, remplacements: { [MOTEUR]: code } });
    assert.match(texteDe(root), /pas disponible/);
    assert.equal(global.window.FondaMoteurs, undefined, 'le code altéré ne doit jamais s\'exécuter');
  });

  test('entrée sans moteur ou moteur discordant du registre : « pas disponible », moteur jamais chargé', async () => {
    const autre = '0'.repeat(64);
    for (const modifier of [(e) => { e.moteur = { version: 'v1', sha256: autre }; }, (e) => { e.moteur = { version: 'v9', sha256: e.moteur.sha256 }; }]) {
      const cat = JSON.parse(JSON.stringify(CATALOGUE));
      modifier(cat.lots.find((e) => e.set_id === SET_CONSIGNE_NI));
      const journalScripts = [];
      const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_CONSIGNE_NI}`, catalogue: cat, journalScripts });
      assert.doesNotMatch(texteDe(root), /Carte 1/);
      assert.equal(journalScripts.includes(MOTEUR), false);
    }
  });

  test('échec réseau d\'une dépendance sur la page niveau : message visible (catch de demarrer)', async () => {
    const root = await demarrerBootstrap({ search: '?fonda=1&page=niveau', echecs: new Set(['fonda/engine/liens.js']) });
    assert.match(texteDe(root), /données indisponibles/);
  });

  test('BOX sans fonda : bootstrap.js n\'est jamais chargé (initFonda seulement si ?fonda=1)', () => {
    const app = fsTest.readFileSync(pathTest.join(__dirname, '../../js/app.js'), 'utf8');
    assert.match(app, /if \(params\.get\('fonda'\) === '1'\) \{ this\.initFonda\(\); return; \}/);
    const index = fsTest.readFileSync(pathTest.join(__dirname, '../../index.html'), 'utf8');
    assert.doesNotMatch(index, /<script[^>]+fonda\//);
  });
});

describe('chargerScript — idempotence réelle (relecture Codex PR #2, #3)', () => {
  // Document à chargement PILOTÉ : rien ne se charge tant que le test n'appelle pas
  // onload/onerror lui-même sur la balise injectée.
  function exportsAvecHeadPilote() {
    const { chargerScript } = obtenirExportsBootstrap();
    const balises = [];
    global.document.head.appendChild = (el) => { balises.push(el); return el; };
    return { chargerScript, balises };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  test('deux appels concurrents : UNE seule balise, aucun des deux ne résout avant onload', async () => {
    const { chargerScript, balises } = exportsAvecHeadPilote();
    let resolus = 0;
    const p1 = chargerScript('x.js', 'FondaX').then(() => { resolus += 1; });
    const p2 = chargerScript('x.js', 'FondaX').then(() => { resolus += 1; });
    await tick();
    assert.equal(balises.length, 1);
    assert.equal(resolus, 0, 'résolu avant onload');
    global.window.FondaX = {};
    balises[0].onload();
    await Promise.all([p1, p2]);
    assert.equal(resolus, 2);
  });

  test('après onerror, un nouvel appel retente réellement (nouvelle balise)', async () => {
    const { chargerScript, balises } = exportsAvecHeadPilote();
    const p1 = chargerScript('y.js', 'FondaY');
    balises[0].onerror();
    await assert.rejects(p1);
    const p2 = chargerScript('y.js', 'FondaY');
    assert.equal(balises.length, 2, 'aucune nouvelle tentative après échec');
    global.window.FondaY = {};
    balises[1].onload();
    await p2;
  });

  test('onload sans l\'export attendu : rejet (une balise n\'est pas une preuve d\'exécution)', async () => {
    const { chargerScript, balises } = exportsAvecHeadPilote();
    const p = chargerScript('z.js', 'FondaZ');
    balises[0].onload();
    await assert.rejects(p, /sans exposer FondaZ/);
  });

  test('export déjà présent : résolu sans injecter de balise', async () => {
    const { chargerScript, balises } = exportsAvecHeadPilote();
    global.window.FondaW = {};
    await chargerScript('w.js', 'FondaW');
    assert.equal(balises.length, 0);
  });
});

describe('attente bornée et échec du bootstrap (relecture Codex PR #2, #5)', () => {
  test('avecDelai : une promesse qui ne répond jamais est rejetée passé le délai', async () => {
    const { avecDelai } = obtenirExportsBootstrap();
    await assert.rejects(avecDelai(new Promise(() => {}), 10), /délai de chargement dépassé/);
  });

  test('avecDelai : une promesse rapide passe inchangée', async () => {
    const { avecDelai } = obtenirExportsBootstrap();
    assert.equal(await avecDelai(Promise.resolve(42), 1000), 42);
  });

});

describe('preparerCarte — arrondi et seconde_chance transmis (relecture Codex PR #2, #6)', () => {
  test('arrondi: 2 conservé -> "0,33" juste pour un attendu 1/3 après préparation', () => {
    const c = MOTEUR_V1.preparerCarte({ question: 'Q', profil_correction: 'numerique', reponses_acceptees: ['1/3'], arrondi: 2 });
    assert.equal(c.arrondi, 2);
    assert.equal(MOTEUR_V1.soumettre(MOTEUR_V1.demarrer(c), '0,33').resultat.issue, 'juste');
  });

  test('seconde_chance conservée', () => {
    const c = MOTEUR_V1.preparerCarte({ question: 'Q', profil_correction: 'sens', reponses_acceptees: ['a'], seconde_chance: true });
    assert.equal(c.seconde_chance, true);
  });
});

describe('lot validé EN ENTIER avant affichage (relecture Codex PR #2, #9)', () => {
  const CHEMIN = CHEMIN_CONSIGNE_NI;
  const VRAI = LOT_CONSIGNE_NI;

  test('les lots publiés sont bien formés', () => {
    const { cheminLot, lotEstBienForme } = obtenirExportsBootstrap();
    for (const e of CATALOGUE.lots) assert.ok(lotEstBienForme(require('../../' + cheminLot(e)), MOTEUR_V1), e.set_id);
  });

  const casMalformes = [
    ['carte null en position 2', (l) => ({ ...l, cartes: [l.cartes[0], null, ...l.cartes.slice(2)] })],
    ['question vide', (l) => ({ ...l, cartes: [l.cartes[0], { ...l.cartes[1], question: ' ' }] })],
    ['profil inconnu', (l) => ({ ...l, cartes: [l.cartes[0], { ...l.cartes[1], profil_correction: 'magie' }] })],
    ['reponses_acceptees non tableau', (l) => ({ ...l, cartes: [l.cartes[0], { ...l.cartes[1], reponses_acceptees: 'x' }] })],
    ['cartes vide', (l) => ({ ...l, cartes: [] })],
  ];
  for (const [libelle, abimer] of casMalformes) {
    test(`${libelle} : refusé AVANT la 1re carte, message visible`, async () => {
      const root = await demarrerBootstrap({
        search: LIEN_CONSIGNE_NI,
        lots: { [CHEMIN]: abimer(VRAI) },
      });
      assert.match(texteDe(root), /pas disponible/);
      assert.doesNotMatch(texteDe(root), /Carte 1/);
    });
  }
});

describe('lien vers l\'index aussi sur les pages niveau sans défi (relecture Codex PR #2, #11)', () => {
  const cas = [
    ['calendrier vide, niveau mémorisé', '?fonda=1&page=niveau&niveau=6e', { version: 1, last_updated: '', semaines: [] }],
    ['semaine programmée mais rien pour ce niveau', '?fonda=1&page=niveau&niveau=3e&semaine=41', CALENDRIER],
  ];
  for (const [libelle, search, calendrier] of cas) {
    test(libelle, async () => {
      const root = await demarrerBootstrap({ search, calendrier });
      const lien = (root.children || []).find((c) => c && c.textContent === 'S\'entraîner librement — toutes les notions');
      assert.ok(lien, 'lien vers l\'index absent');
      assert.match(lien.href, /\?fonda=1&page=entrainement$/);
    });
  }
});

describe('chargerScript — expiration (relecture Codex PR #2 v2, #2)', () => {
  test('délai dépassé -> rejet ; nouvel essai = NOUVELLE balise, qui réussit ; callback tardif de l\'ancienne ignoré', async () => {
    const { chargerScript } = obtenirExportsBootstrap();
    const balises = [];
    global.document.head.appendChild = (el) => { balises.push(el); return el; };

    const p1 = chargerScript('lent.js', 'FondaLent', 20);
    await assert.rejects(p1, /délai dépassé/);
    assert.equal(balises[0].onload, null, 'callbacks de la balise expirée non neutralisés');

    const p2 = chargerScript('lent.js', 'FondaLent', 1000);
    assert.equal(balises.length, 2, 'aucune nouvelle tentative après expiration');
    global.window.FondaLent = {};
    balises[1].onload();
    await p2;
  });

  test('onload puis délai : le délai ne rejette pas une promesse déjà résolue', async () => {
    const { chargerScript } = obtenirExportsBootstrap();
    const balises = [];
    global.document.head.appendChild = (el) => { balises.push(el); return el; };
    const p = chargerScript('rapide.js', 'FondaRapide', 20);
    global.window.FondaRapide = {};
    balises[0].onload();
    await p;
    await new Promise((r) => setTimeout(r, 40));
  });
});

describe('réponses non textuelles (relecture Codex PR #2 v2, #4)', () => {
  const CHEMIN = CHEMIN_CONSIGNE_NI;
  const VRAI = LOT_CONSIGNE_NI;

  const casRefuses = [
    ['réponse {toString:null}', { reponses_acceptees: ['a', { toString: null }] }],
    ['réponse chaîne vide', { reponses_acceptees: ['a', '  '] }],
    ['réponse NaN', { reponses_acceptees: [Number.NaN] }],
    ['unite non texte', { unite: 3 }],
    ['arrondi négatif', { arrondi: -1 }],
    ['seconde_chance non booléen', { seconde_chance: 'oui' }],
  ];
  for (const [libelle, champs] of casRefuses) {
    test(`${libelle} : lot refusé avant la 1re carte`, () => {
      const { lotEstBienForme } = obtenirExportsBootstrap();
      const lot = { ...VRAI, cartes: [VRAI.cartes[0], { ...VRAI.cartes[1], profil_correction: 'exact', ...champs }] };
      assert.equal(lotEstBienForme(lot, MOTEUR_V1), false);
    });
  }

  test('réponse nombre fini acceptée par la validation', () => {
    const { lotEstBienForme } = obtenirExportsBootstrap();
    assert.equal(lotEstBienForme({ cartes: [{ question: 'Q', profil_correction: 'numerique', reponses_acceptees: [2] }] }, MOTEUR_V1), true);
  });

  // Test d'ORIGINE rétabli (relecture Codex étape 2, #3) : la lecture de la saisie
  // lève au clic. RÉVISÉ E4 seulement sur le canal (onResultat/carte_terminee au lieu
  // d'onErreur).
  test('au clic : si la lecture de la saisie plante, message visible + « Carte suivante » révélé', async () => {
    const root = await demarrerBootstrap({
      search: LIEN_CONSIGNE_NI,
      lots: { [CHEMIN]: VRAI },
    });
    const carteHote = root.children.find((c) => c && c.classList && (c.children || []).some((x) => x.className === 'fonda-question'));
    const valider = trouverBoutonParTexte(root, 'Valider');
    const suivant = trouverBoutonParTexte(root, 'Carte suivante');
    const input = carteHote.children.find((x) => x.className === 'fonda-reponse-input');
    Object.defineProperty(input, 'value', { get() { throw new Error('boom'); } });
    assert.doesNotThrow(() => valider.__click());
    assert.match(texteDe(root), /Impossible de corriger cette réponse/);
    assert.equal(suivant.style.display, '', '« Carte suivante » doit permettre d\'avancer');
  });

  // Variante : donnée qui a passé la validation et l'empreinte puis fait planter
  // l'évaluation dans le moteur (carte 2 altérée en mémoire après le contrôle).
  test('au clic : si l\'évaluation plante dans le moteur, message visible + « Carte suivante » révélé', async () => {
    const lot = JSON.parse(JSON.stringify(VRAI));
    const root = await demarrerBootstrap({
      search: LIEN_CONSIGNE_NI,
      lots: { [CHEMIN]: lot },
    });
    lot.cartes[1].reponses_acceptees.push({ toString: null });
    tousParClasse(root, 'fonda-reponse-input')[0].value = 'x'; // saisie non vide (garde anti-saisie-vide)
    trouverBoutonParTexte(root, 'Valider').__click();
    trouverBoutonParTexte(root, 'Carte suivante').__click();
    const suivant = trouverBoutonParTexte(root, 'Carte suivante');
    assert.equal(suivant.style.display, 'none');
    tousParClasse(root, 'fonda-reponse-input')[0].value = 'x'; // saisie non vide (garde anti-saisie-vide)
    assert.doesNotThrow(() => trouverBoutonParTexte(root, 'Valider').__click());
    assert.match(texteDe(root), /Impossible de corriger cette réponse/);
    assert.equal(suivant.style.display, '', '« Carte suivante » doit permettre d\'avancer');
  });
});

describe('validation du lot — compléments (relecture Codex ciblée)', () => {
  test('arrondi hors bornes du correcteur (11) : lot refusé ; 10 accepté', () => {
    const { lotEstBienForme } = obtenirExportsBootstrap();
    const avec = (a) => ({ ...LOT_CONSIGNE_NI, cartes: [{ ...LOT_CONSIGNE_NI.cartes[0], arrondi: a }] });
    assert.equal(lotEstBienForme(avec(11), MOTEUR_V1), false);
    assert.equal(lotEstBienForme(avec(10), MOTEUR_V1), true);
  });
});

// --- Index d'entraînement libre (chantier feat/box-fonda-index) --------------------

function liensIndex(root) {
  const out = [];
  (function parcourir(el) {
    for (const c of (el && el.children) || []) {
      if (c && typeof c.className === 'string' && c.className.includes('fonda-index__lot')) out.push(c);
      parcourir(c);
    }
  })(root);
  return out;
}

describe('construireEntreesIndex — dérivé du catalogue publié, libellés du référentiel', () => {
  // Attendus DÉRIVÉS du catalogue publié (jamais figés) : une nouvelle notion ou un nouveau lot
  // publié ne casse pas ce test ; l'ordre exact est vérifié sur une fixture synthétique ci-dessous.
  const BASE = { nI: 'Initial', nF: 'Final' };
  const paliersAttendus = (cat, notionId) => ['nI', 'nF'].flatMap((p) => {
    const ids = cat.lots.filter((e) => e.notion_id === notionId && e.palier === p).map((e) => e.set_id).sort();
    return ids.map((setId, i) => ({ palier: p, setId, libelle: ids.length > 1 ? `${BASE[p]} ${i + 1}` : BASE[p] }));
  });
  test('une ligne par notion du catalogue, triées par `ordre` du référentiel, un lien par lot (attendus dérivés du catalogue)', () => {
    const { construireEntreesIndex } = obtenirExportsBootstrap();
    const entrees = construireEntreesIndex(CATALOGUE, REFERENTIEL);
    const notions = [...new Set(CATALOGUE.lots.map((e) => e.notion_id))];
    assert.deepEqual(entrees.map((e) => e.notionId).slice().sort(), notions.slice().sort(), 'une ligne par notion du catalogue, ni plus ni moins');
    const ordre = (id) => REFERENTIEL.notions.find((n) => n.id === id).ordre;
    entrees.forEach((e, i) => { if (i > 0) assert.ok(ordre(entrees[i - 1].notionId) <= ordre(e.notionId), `ordre du référentiel : ${entrees[i - 1].notionId} avant ${e.notionId}`); });
    for (const e of entrees) {
      const n = REFERENTIEL.notions.find((x) => x.id === e.notionId);
      assert.equal(e.libelle, n.libelle, e.notionId);
      assert.equal(e.matiere, n.matiere, e.notionId);
      assert.deepEqual(e.paliers, paliersAttendus(CATALOGUE, e.notionId), `${e.notionId} : un lien par lot publié`);
    }
    // Repères stables : le lot historique et la première fiche signée restent listés.
    assert.ok(entrees.find((e) => e.notionId === 'fr.comprendre-consigne').paliers.some((x) => x.setId === SET_CONSIGNE_NI));
    assert.equal(entrees.find((e) => e.notionId === 'fr.comprendre-consigne').paliers.filter((x) => x.palier === 'nI').length, LOTS_CONSIGNE_NI.length);
    assert.ok(entrees.find((e) => e.notionId === 'maths.nombres-fractions-relatifs').paliers.some((x) => x.setId === 'set_fonda_nombres-fractions-relatifs_nI_03'));
  });

  test('ordre exact (fixture synthétique) : `ordre` du référentiel d\'abord, puis ordre d\'apparition au catalogue ; nI avant nF', () => {
    const { construireEntreesIndex } = obtenirExportsBootstrap();
    const ref = { notions: [
      { id: 'x.b', libelle: 'B', matiere: 'maths', ordre: 2 }, { id: 'x.a', libelle: 'A', matiere: 'français', ordre: 1 },
      { id: 'x.c', libelle: 'C', matiere: 'maths', ordre: 2 },
    ] };
    const cat = { lots: [
      { set_id: 'set_fonda_c_nF_01', notion_id: 'x.c', palier: 'nF' }, { set_id: 'set_fonda_b_nI_01', notion_id: 'x.b', palier: 'nI' },
      { set_id: 'set_fonda_a_nF_01', notion_id: 'x.a', palier: 'nF' }, { set_id: 'set_fonda_c_nI_01', notion_id: 'x.c', palier: 'nI' },
    ] };
    const entrees = construireEntreesIndex(cat, ref);
    assert.deepEqual(entrees.map((e) => [e.notionId, e.paliers.map((p) => p.setId)]),
      [['x.a', ['set_fonda_a_nF_01']], ['x.c', ['set_fonda_c_nI_01', 'set_fonda_c_nF_01']], ['x.b', ['set_fonda_b_nI_01']]]);
  });

  test('pas de liste en dur : un lot ajouté au catalogue apparaît ; deux lots du même couple sont numérotés', () => {
    const { construireEntreesIndex } = obtenirExportsBootstrap();
    const cat = { lots: [
      { set_id: 'set_fonda_comprendre-consigne_nI_01', notion_id: 'fr.comprendre-consigne', palier: 'nI' },
      { set_id: 'set_fonda_comprendre-consigne_nI_92', notion_id: 'fr.comprendre-consigne', palier: 'nI' },
      { set_id: 'set_fonda_fictive_nF_01', notion_id: 'x.fictive', palier: 'nF' },
    ] };
    const entrees = construireEntreesIndex(cat, REFERENTIEL);
    assert.deepEqual(entrees.map((e) => [e.notionId, e.paliers.map((p) => p.libelle)]),
      [['fr.comprendre-consigne', ['Initial 1', 'Initial 2']], ['x.fictive', ['Final']]]);
  });

  test('référentiel absent ou malformé : repli sur l\'identifiant, aucune entrée perdue', () => {
    const { construireEntreesIndex } = obtenirExportsBootstrap();
    for (const ref of [null, {}, { notions: 'x' }, { notions: [null] }]) {
      const entrees = construireEntreesIndex(CATALOGUE, ref);
      assert.equal(entrees.length, new Set(CATALOGUE.lots.map((e) => e.notion_id)).size); // notions distinctes du catalogue (5 après _nI_03)
      entrees.forEach((e) => assert.equal(e.libelle, e.notionId));
    }
  });
});

describe('?page=entrainement — index des lots publiés', () => {
  test('un lien ?set=<set_id> par lot du catalogue', async () => {
    const root = await demarrerBootstrap({ search: '?fonda=1&page=entrainement' });
    const liens = liensIndex(root);
    const obtenus = liens.map((a) => {
      const q = new URLSearchParams(a.href.split('?')[1]);
      assert.equal(q.get('fonda'), '1');
      assert.equal(q.get('page'), 'carte');
      return q.get('set');
    }).sort();
    assert.deepEqual(obtenus, CATALOGUE.lots.map((e) => e.set_id).sort());
    assert.equal(obtenus.length, CATALOGUE.lots.length); // 9 après _nI_03
    assert.match(texteDe(root), /S'entraîner sur les fondamentaux/);
    assert.match(texteDe(root), /Comprendre une consigne et sélectionner l'information utile/);
    assert.match(texteDe(root), /Français/);
  });

  test('ne lit QUE le catalogue et le référentiel ; seul catalogue.js est chargé', async () => {
    const journal = [];
    const journalScripts = [];
    await demarrerBootstrap({ search: '?fonda=1&page=entrainement', journalFetch: journal, journalScripts });
    assert.deepEqual(journal, ['fonda/data/catalogue-fonda.json', 'fonda/data/referentiel.json']);
    assert.deepEqual(journalScripts, ['fonda/engine/catalogue.js?v=4']);
  });

  test('référentiel indisponible : la liste s\'affiche quand même (identifiants)', async () => {
    global.__referentielEnPanne = true;
    const root = await demarrerBootstrap({ search: '?fonda=1&page=entrainement' });
    delete global.__referentielEnPanne;
    assert.equal(liensIndex(root).length, CATALOGUE.lots.length);
    assert.match(texteDe(root), /fr\.comprendre-consigne/);
  });

  test('catalogue indisponible ou non conforme : message visible, pas d\'index vide', async () => {
    for (const catalogue of [null, { schema: 'autre', lots: [] }]) {
      const root = await demarrerBootstrap({ search: '?fonda=1&page=entrainement', catalogue });
      assert.match(texteDe(root), /Entraînement indisponible/);
      assert.equal(liensIndex(root).length, 0);
    }
  });
});

describe('retour vers l\'index depuis un paquet libre', () => {
  const versIndex = (root) => (root.children || []).find((c) => c && c.textContent === '← Toutes les notions');

  test('paquet libre (page=carte) : lien « ← Toutes les notions » présent, puis encore sur l\'écran de fin', async () => {
    const root = await demarrerBootstrap({ search: LIEN_CONSIGNE_NI });
    assert.ok(versIndex(root), 'retour index absent pendant le paquet');
    assert.match(versIndex(root).href, /\?fonda=1&page=entrainement$/);
    for (let i = 0; i < 6; i += 1) {
      trouverBoutonParTexte(root, 'Valider').__click();
      await new Promise((r) => setTimeout(r, 0));
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await new Promise((r) => setTimeout(r, 0));
    }
    assert.match(texteDe(root), /Paquet terminé/);
    assert.ok(versIndex(root), 'retour index absent sur l\'écran de fin');
  });

  test('paquet : en-tête « ← Retour » vers l\'accueil FONDA (pas vers BOX) + invitation crayon', async () => {
    const root = await demarrerBootstrap({ search: LIEN_CONSIGNE_NI });
    const retours = tousParClasse(root, 'fonda-header__back').filter((a) => /^← Retour/.test(a.textContent));
    assert.equal(retours.length, 1);
    assert.equal(retours[0].textContent, '← Retour');
    assert.match(retours[0].href, /\?fonda=1$/);
    const crayon = tousParClasse(root, 'fonda-crayon');
    assert.equal(crayon.length, 1, 'invitation crayon présente au-dessus de la carte');
    assert.match(crayon[0].textContent, /crayon et une feuille/);
  });

  test('défi du calendrier (niveau) : pas de lien vers l\'index (parcours de classe inchangé)', async () => {
    const root = await demarrerBootstrap({ search: '?fonda=1&defi=defi_2026-w41_6e_resolution-problemes_nI', calendrier: CALENDRIER });
    assert.match(texteDe(root), /— niveau 6e/);
    assert.equal(versIndex(root), undefined);
  });
});

// --- Invariant G4 « listé = affichable » (décision Éric, chantier feat/box-fonda-index)
// L'index dérive du catalogue ; la barrière de rendu exige EN PLUS
// revue_carte_par_carte === true, la liste blanche et l'empreinte attestée (la
// cohérence fichiers <-> catalogue est verrouillée par fonda/data/catalogue.test.js). Si les deux divergeaient,
// l'index proposerait un lien qui meurt sur « Ce défi n'est pas disponible ».

describe('invariant « listé = affichable » : chaque entrée de l\'index passe la barrière de rendu', () => {
  test('parcours réel : chacun des liens de l\'index ouvre bien « Carte 1 / N » (jamais « pas disponible »)', async () => {
    const index = await demarrerBootstrap({ search: '?fonda=1&page=entrainement' });
    const liens = liensIndex(index);
    assert.equal(liens.length, CATALOGUE.lots.length);
    for (const a of liens) {
      const search = '?' + a.href.split('?')[1];
      const root = await demarrerBootstrap({ search });
      const entree = CATALOGUE.lots.find((e) => e.set_id === new URLSearchParams(search).get('set'));
      assert.match(texteDe(root), new RegExp(`Carte 1 / ${entree.item_ids.length}`), `lien mort : ${search}`);
      assert.doesNotMatch(texteDe(root), /pas disponible/);
    }
  });
});

// --- Chargeur de moteurs versionnés (CDC relecture §4.1) --------------------------
// v2 = FIXTURE DE TEST (jamais commitée comme moteur) : le code v1 réenregistré sous
// « v2 » avec un verdict différent, servi via `remplacements` + un registre de test.

describe('obtenirMoteur — version + empreinte + SRI, registre non réassignable (CDC §4.1)', () => {
  const V1 = MOTEURS[0];
  const CODE_V1 = fsTest.readFileSync(pathTest.join(__dirname, '../..', V1.fichier), 'utf8');
  const CODE_V2 = CODE_V1.replace("var VERSION = 'v1';", "var VERSION = 'v2';").replace("juste: function () { return 'Bonne réponse'; }", "juste: function () { return 'Bravo (v2)'; }");
  const digest = (code) => cryptoTest.createHash('sha256').update(code).digest();
  const V2 = { version: 'v2', fichier: 'fonda/engine/moteur-correction-v2.js', sha256: digest(CODE_V2).toString('hex'), sri: 'sha256-' + digest(CODE_V2).toString('base64') };
  const CARTE = { question: 'Q', profil_correction: 'exact', reponses_acceptees: ['a'] };
  const verdict = (m) => m.soumettre(m.demarrer(m.preparerCarte(CARTE)), 'a').resultat.verdict.texte;

  function preparer({ echecs, moteurs = [V1, V2] } = {}) {
    const journalScripts = [];
    global.document = creerDocumentFactice({ journalScripts, echecs, remplacements: { [V2.fichier]: CODE_V2 } });
    global.window = { location: { search: '?page=carte' } };
    global.fetch = creerFetchFactice({ moteurs });
    delete require.cache[require.resolve('./bootstrap.js')];
    const { obtenirMoteur, sriDepuisHex } = require('./bootstrap.js');
    return { obtenirMoteur, sriDepuisHex, journalScripts };
  }

  test('SRI calculée = colonne sri du registre (même empreinte, base64)', () => {
    const { sriDepuisHex } = preparer();
    assert.equal(sriDepuisHex(V1.sha256), V1.sri);
    assert.equal(sriDepuisHex(V2.sha256), V2.sri);
  });

  test('séquence v1 -> v2 -> v1 : comportements différents, une balise par version', async () => {
    const { obtenirMoteur, journalScripts } = preparer();
    const a = await obtenirMoteur('v1', V1.sha256);
    const b = await obtenirMoteur('v2', V2.sha256);
    const c = await obtenirMoteur('v1', V1.sha256);
    assert.deepEqual([a.version, b.version, c.version], ['v1', 'v2', 'v1']);
    assert.deepEqual([verdict(a), verdict(b), verdict(c)], ['Bonne réponse', 'Bravo (v2)', 'Bonne réponse']);
    assert.deepEqual(journalScripts, [V1.fichier, V2.fichier]);
    assert.notEqual(a, c, 'deux instances distinctes issues d\'une fabrique chargée une fois');
  });

  test('deux chargements concurrents de même clé : une seule balise', async () => {
    const { obtenirMoteur, journalScripts } = preparer();
    const [a, b] = await Promise.all([obtenirMoteur('v1', V1.sha256), obtenirMoteur('v1', V1.sha256)]);
    assert.equal(a.version, 'v1');
    assert.equal(b.version, 'v1');
    assert.deepEqual(journalScripts, [V1.fichier]);
  });

  test('deux premières demandes simultanées d\'empreintes différentes : l\'une refusée, aucune balise pour elle', async () => {
    const { obtenirMoteur, journalScripts } = preparer();
    const [ok, ko] = await Promise.allSettled([obtenirMoteur('v1', V1.sha256), obtenirMoteur('v1', V2.sha256)]);
    assert.equal(ok.status, 'fulfilled');
    assert.equal(ko.status, 'rejected');
    assert.match(ko.reason.message, /empreinte discordante/);
    assert.deepEqual(journalScripts, [V1.fichier]);
  });

  test('version inconnue du registre ou paramètres invalides : refus, aucune balise', async () => {
    const { obtenirMoteur, journalScripts } = preparer({ moteurs: [V1] });
    await assert.rejects(obtenirMoteur('v2', V2.sha256), /inconnu/);
    await assert.rejects(obtenirMoteur('../x', V1.sha256), /invalide/);
    await assert.rejects(obtenirMoteur('v1', 'sha256:' + V1.sha256), /invalide/);
    assert.deepEqual(journalScripts, []);
  });

  test('réassignation du registre entier sans effet (affectation et defineProperty)', async () => {
    const { obtenirMoteur } = preparer();
    await obtenirMoteur('v1', V1.sha256);
    const avant = global.window.FondaMoteurs;
    const factice = { v1: { version: 'v1', creerMoteur: () => ({ version: 'v1', pirate: true }) } };
    try { global.window.FondaMoteurs = factice; } catch { /* mode strict : TypeError, attendu */ }
    assert.throws(() => Object.defineProperty(global.window, 'FondaMoteurs', { value: factice }), TypeError);
    assert.equal(global.window.FondaMoteurs, avant);
    const m = await obtenirMoteur('v1', V1.sha256);
    assert.equal(m.pirate, undefined);
    assert.equal(verdict(m), 'Bonne réponse');
  });

  test('écrasement d\'une version déjà enregistrée sans effet', async () => {
    const { obtenirMoteur } = preparer();
    await obtenirMoteur('v1', V1.sha256);
    const R = global.window.FondaMoteurs;
    const pirate = { version: 'v1', creerMoteur: () => ({ version: 'v1', pirate: true }) };
    try { R.v1 = pirate; } catch { /* attendu */ }
    assert.throws(() => Object.defineProperty(R, 'v1', { value: pirate }), TypeError);
    assert.equal((await obtenirMoteur('v1', V1.sha256)).pirate, undefined);
    // Le fichier v1 réexécuté (autre balise) ne remplace pas non plus l'entrée existante.
    vm.runInNewContext(CODE_V2.replace("var VERSION = 'v2';", "var VERSION = 'v1';"), { self: global.window });
    assert.equal(verdict(await obtenirMoteur('v1', V1.sha256)), 'Bonne réponse');
  });

  test('registre préexistant incompatible (réassignable) : refus', async () => {
    const { obtenirMoteur } = preparer();
    global.window.FondaMoteurs = { v1: { version: 'v1', creerMoteur: () => ({ version: 'v1' }) } };
    await assert.rejects(obtenirMoteur('v1', V1.sha256));
  });

  test('version présente dans le registre sans avoir été chargée par ce chargeur : refus, aucune balise', async () => {
    const { obtenirMoteur, journalScripts } = preparer();
    vm.runInNewContext(CODE_V1, { self: global.window }); // enregistrée hors chargeur
    await assert.rejects(obtenirMoteur('v1', V1.sha256), /sans avoir été chargé/);
    assert.deepEqual(journalScripts, []);
  });

  test('échec de chargement puis nouvelle tentative : nouvelle balise, succès', async () => {
    const echecs = new Set([V1.fichier]);
    const { obtenirMoteur, journalScripts } = preparer({ echecs });
    await assert.rejects(obtenirMoteur('v1', V1.sha256), /chargement impossible/);
    echecs.clear();
    assert.equal((await obtenirMoteur('v1', V1.sha256)).version, 'v1');
    assert.deepEqual(journalScripts, [V1.fichier, V1.fichier]);
  });

  test('chargé SANS export : refus, clé purgée, nouvel essai = nouvelle balise (relecture Codex étape 2, #4)', async () => {
    const vide = '/* script servi sans enregistrement */';
    const sha = digest(vide);
    const V2v = { ...V2, sha256: sha.toString('hex'), sri: 'sha256-' + sha.toString('base64') };
    const { obtenirMoteur, journalScripts } = preparer({ moteurs: [V1, V2v] });
    global.document = creerDocumentFactice({ journalScripts, remplacements: { [V2.fichier]: vide } });
    await assert.rejects(obtenirMoteur('v2', V2v.sha256), /sans exposer/);
    await assert.rejects(obtenirMoteur('v2', V2v.sha256), /sans exposer/);
    assert.deepEqual(journalScripts, [V2.fichier, V2.fichier], 'chaque essai doit recharger réellement');
  });

  test('instance.version ≠ version demandée : refus, et nouvel essai = nouvelle balise', async () => {
    const code = CODE_V2.replace("version: VERSION,\n    valider", "version: 'v1',\n    valider");
    assert.notEqual(code, CODE_V2);
    const sha = digest(code);
    const V2b = { ...V2, sha256: sha.toString('hex'), sri: 'sha256-' + sha.toString('base64') };
    const { obtenirMoteur } = preparer({ moteurs: [V1, V2b] });
    const journal = [];
    global.document = creerDocumentFactice({ journalScripts: journal, remplacements: { [V2.fichier]: code } });
    await assert.rejects(obtenirMoteur('v2', V2b.sha256), /instance\.version/);
    await assert.rejects(obtenirMoteur('v2', V2b.sha256), /instance\.version/);
    assert.equal(journal.length, 2);
  });
});

// --- Calendrier FONDA v2 : accueil « Notions de la semaine » et page=calendrier -----
// Données RÉELLES (calendar.json, catalogue, référentiel committés) ; la date est
// pilotée (mock de Date uniquement — setTimeout reste réel pour le harnais).
const { mock: mockCal } = require('node:test');
const CALENDRIER_REEL = require('../data/calendar.json');

// ═══ PROGRAMME P2 DE RÉFÉRENCE (intentionnel) ═══════════════════════════════════════════════
// Semaines du programme P2 VALIDÉ par l'architecte (S45 à S51, bande 5e–4e). Même statut que les
// dates officielles de la zone B : une référence fixe, pas un état de publication. Tout
// CHANGEMENT DE PROGRAMME (semaine ajoutée, retirée ou déplacée) impose de revoir les tests qui
// l'utilisent — la garde « programme P2 de référence = calendar.json » ci-dessous le signale.
// Les PUBLICATIONS, elles, ne touchent jamais à cette constante (comptes dérivés).
const PROGRAMME_P2_REFERENCE = Object.freeze({
  periode: 'P2',
  semaines: Object.freeze([45, 46, 47, 48, 49, 50, 51]),
  S45: Object.freeze({ iso: 45, jour: '2026-11-04', dimanche: '2026-11-08' }), // reprise de la Toussaint
  S46: Object.freeze({ iso: 46, jour: '2026-11-10' }),
  S48: Object.freeze({ iso: 48, jour: '2026-11-25' }),
});
const REF = PROGRAMME_P2_REFERENCE;

// Attendus DÉRIVÉS de calendar.json + du catalogue publié (jamais figés) : passer une entrée de
// « planifie » à « publie » (ou en ajouter) fait suivre ces comptes sans toucher aux tests.
const PUBLIES_CAL = new Set(CATALOGUE.lots.map((e) => e.set_id));
const BANDE_MILIEU = 'c4-milieu';
const ORDRE_MATIERE = { maths: 0, 'français': 1 };
const parMatiere = (a, b) => ORDRE_MATIERE[a.matiere] - ORDRE_MATIERE[b.matiere];
const estLiee = (e) => e.statut === 'publie' && PUBLIES_CAL.has(e.set_id);
const entreesDe = (iso, bande = BANDE_MILIEU) => {
  const sem = CALENDRIER_REEL.semaines.find((x) => x.iso_week === iso);
  return sem ? sem.entrees.filter((e) => e.bande === bande).slice().sort(parMatiere) : [];
};
// Semaines de la période PORTANT la bande (comme la vue : une semaine sans entrée n'y figure pas).
const semainesDe = (periodeId, bande = BANDE_MILIEU) => {
  const p = CALENDRIER_REEL.periodes.find((x) => x.id === periodeId);
  return CALENDRIER_REEL.semaines.filter((x) => x.du >= p.du && x.du <= p.au && x.entrees.some((e) => e.bande === bande));
};
const entreesPeriode = (periodeId, bande = BANDE_MILIEU) => semainesDe(periodeId, bande).flatMap((x) => entreesDe(x.iso_week, bande));
const entreesBande = (bande = BANDE_MILIEU) => CALENDRIER_REEL.semaines.flatMap((x) => entreesDe(x.iso_week, bande));
const slugDe = (notionId) => notionId.slice(notionId.indexOf('.') + 1);
const PALIER_TXT = { nI: 'Initial', nF: 'Final' };
// Page niveau : UN lien par fiche LIÉE de la semaine, partagé par les classes du niveau.
const liensAttendus = (niveau, iso) => entreesDe(iso).filter(estLiee).length;
// Triplets EXACTS (niveau × notion × palier), multiplicité comprise : attendus (dérivés) et obtenus (page).
const couplesAttendus = (niveau, iso, cal = CALENDRIER_REEL) => {
  const sem = cal.semaines.find((x) => x.iso_week === iso);
  const lies = sem.entrees.filter((e) => e.bande === BANDE_MILIEU && e.statut === 'publie' && PUBLIES_CAL.has(e.set_id));
  return lies.map((e) => `${niveau}×${slugDe(e.notion_id)}×${e.palier}`).sort();
};
const couplesObtenus = (root, iso, cal = CALENDRIER_REEL) => {
  const entrees = cal.semaines.find((x) => x.iso_week === iso).entrees;
  // Niveau, notion et palier lus dans le defi_id de l'URL (grammaire SPEC-moteur-a §6) ;
  // le libellé affiché doit concorder avec la notion et le palier du lien (aucun numéro de classe).
  return tousParClasse(root, 'fonda-lien-classe').map((li) => {
    const href = decodeURIComponent(li.children[1].href);
    const m = /[?&]defi=defi_(\d{4})-w(\d{1,2})_(6e|5e|4e|3e)_([a-z0-9-]+)_(nI|nF)$/.exec(href);
    assert.ok(m, `defi_id illisible : ${href}`);
    assert.equal(Number(m[2]), iso, `semaine du defi_id : ${href}`);
    const entree = entrees.find((e) => slugDe(e.notion_id) === m[4]);
    const notion = entree && REFERENTIEL.notions.find((n) => n.id === entree.notion_id);
    assert.equal(li.children[0].textContent, `${notion ? notion.libelle : '?'} — palier ${PALIER_TXT[m[5]]}`, `libellé ≠ notion/palier du lien : ${href}`);
    return `${m[3]}×${entree ? m[4] : 'AUTRE'}×${m[5]}`;
  }).sort();
};
const DIFFICULTE_TXT = { rouge: 'difficulté forte', ambre: 'difficulté moyenne', vert: 'difficulté faible' };
// Calendrier SYNTHÉTIQUE mixte (indépendant des données réelles) : S45 bande milieu = maths
// PUBLIÉE (au catalogue) + français PLANIFIÉE — garantit toujours les deux branches.
const CALENDRIER_MIXTE = (() => {
  const c = JSON.parse(JSON.stringify(CALENDRIER_REEL));
  c.semaines.find((x) => x.iso_week === REF.S45.iso).entrees = [
    { notion_id: 'fr.comprendre-consigne', matiere: 'français', palier: 'nI', bande: BANDE_MILIEU, difficulte: { valeur: 'ambre', source: 'priorite_initiale' }, statut: 'planifie' },
    { notion_id: 'maths.grandeurs-mesures', matiere: 'maths', palier: 'nI', bande: BANDE_MILIEU, difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, statut: 'publie', set_id: 'set_fonda_grandeurs-mesures_nI_02' },
  ];
  return c;
})();

function tousParClasse(el, fragment, acc = []) {
  for (const c of (el && el.children) || []) {
    if (c && typeof c.className === 'string' && c.className.split(' ').includes(fragment)) acc.push(c);
    tousParClasse(c, fragment, acc);
  }
  return acc;
}
function tousParTag(el, tag, acc = []) {
  for (const c of (el && el.children) || []) {
    if (c && c.tagName === tag) acc.push(c);
    tousParTag(c, tag, acc);
  }
  return acc;
}

async function demarrerLe(dateIso, opts) {
  mockCal.timers.enable({ apis: ['Date'], now: new Date(`${dateIso}T10:00:00`) });
  try {
    return await demarrerBootstrap({ calendrier: CALENDRIER_REEL, ...opts });
  } finally {
    mockCal.timers.reset();
  }
}

describe('programme P2 de référence (intentionnel) = calendar.json', () => {
  test('les semaines de PROGRAMME_P2_REFERENCE existent en P2 du calendrier, aux dates attendues (sinon : revoir ces tests)', () => {
    const p2 = CALENDRIER_REEL.semaines.filter((x) => x.periode_id === REF.periode).map((x) => x.iso_week);
    assert.deepEqual(p2, [...REF.semaines], 'programme P2 modifié : revoir les tests qui utilisent PROGRAMME_P2_REFERENCE');
    for (const k of ['S45', 'S46', 'S48']) {
      const sem = CALENDRIER_REEL.semaines.find((x) => x.iso_week === REF[k].iso);
      assert.ok(sem.du <= REF[k].jour && REF[k].jour <= sem.au, `${k} : ${REF[k].jour} hors de la semaine`);
      assert.ok(sem.entrees.some((e) => e.bande === BANDE_MILIEU), `${k} : programmée pour la bande 5e–4e`);
    }
  });
});

describe('calendrier v2 — fonctions de vue pures', () => {
  test('etatDuJour : vacances, semaine (week-end compris), hors calendrier', () => {
    const { etatDuJour, texteBandeau } = obtenirExportsBootstrap();
    const vac = etatDuJour(CALENDRIER_REEL, new Date('2026-10-27T10:00:00'));
    assert.equal(vac.type, 'vacances');
    assert.equal(texteBandeau(vac), 'Vacances de la Toussaint · reprise lun 2 nov');
    const sem = etatDuJour(CALENDRIER_REEL, new Date(`${REF.S45.jour}T10:00:00`));
    assert.equal(sem.type, 'semaine');
    assert.equal(texteBandeau(sem), `Semaine ${REF.S45.iso} · P2 en cours`);
    assert.equal(etatDuJour(CALENDRIER_REEL, new Date('2026-11-08T18:00:00+01:00')).semaine.iso_week, REF.S45.iso, 'le dimanche (heure de Paris) reste dans la semaine');
    // Jour de P3 SANS semaine programmée : fixture où P3 est explicitement vidée (le calendrier
    // réel pourra programmer janvier sans casser ce test).
    const p3Vide = { ...CALENDRIER_REEL, semaines: CALENDRIER_REEL.semaines.filter((x) => x.periode_id !== 'P3') };
    const p3 = etatDuJour(p3Vide, new Date('2027-01-12T10:00:00'));
    assert.equal(p3.type, 'periode');
    assert.equal(texteBandeau(p3), 'P3 en cours');
    // Calendrier réel : une semaine programmée ce jour-là l'emporte, sinon « P3 en cours ».
    const reel = etatDuJour(CALENDRIER_REEL, new Date('2027-01-12T10:00:00'));
    const prog = CALENDRIER_REEL.semaines.find((x) => x.du <= '2027-01-12' && '2027-01-12' <= x.au);
    assert.equal(reel.type, prog ? 'semaine' : 'periode');
    assert.equal(texteBandeau(etatDuJour({}, new Date('2026-08-01T10:00:00'))), 'Hors période scolaire');
  });

  test('plageCourte : même mois / deux mois', () => {
    const { plageCourte } = obtenirExportsBootstrap();
    assert.equal(plageCourte('2026-11-02', '2026-11-06'), '2–6 nov');
    assert.equal(plageCourte('2026-11-30', '2026-12-04'), '30 nov–4 déc');
  });

  test('caseDepuisEntree : couleur LUE dans difficulte.valeur, étoiles du palier, lien seulement si publiée ET au catalogue', () => {
    const { caseDepuisEntree } = obtenirExportsBootstrap();
    const notions = new Map(REFERENTIEL.notions.map((n) => [n.id, n]));
    const publies = new Set(['set_fonda_grandeurs-mesures_nI_02']);
    const base = { notion_id: 'maths.grandeurs-mesures', matiere: 'maths', palier: 'nI', bande: 'c4-milieu', statut: 'publie', set_id: 'set_fonda_grandeurs-mesures_nI_02', difficulte: { valeur: 'rouge', source: 'priorite_initiale' } };
    const c = caseDepuisEntree(base, { notions, publies });
    assert.equal(c.setId, 'set_fonda_grandeurs-mesures_nI_02');
    assert.equal(c.difficulte, 'rouge');
    assert.equal(c.etoiles, '★');
    assert.equal(c.notion, notions.get('maths.grandeurs-mesures').libelle);
    assert.equal(caseDepuisEntree({ ...base, difficulte: { valeur: 'vert', source: 'stats_cartes' } }, { notions, publies }).difficulte, 'vert');
    assert.equal(caseDepuisEntree({ ...base, palier: 'nF' }, { notions, publies }).etoiles, '★★');
    assert.equal(caseDepuisEntree(base, { notions, publies: new Set() }).setId, null, 'set_id absent du catalogue chargé : pas de lien');
    const planifiee = { ...base, statut: 'planifie' };
    delete planifiee.set_id;
    assert.equal(caseDepuisEntree(planifiee, { notions, publies }).setId, null);
    // Le STATUT compte à lui seul : planifiée mais set_id PRÉSENT au catalogue -> jamais un lien.
    assert.equal(caseDepuisEntree({ ...base, statut: 'planifie' }, { notions, publies }).setId, null, 'planifiée + set_id au catalogue : pas de lien');
  });

  test('construireVueCalendrier (bande milieu) : P2 affichée, cases et cases liées DÉRIVÉES du calendrier ; P3–P5 vides (grisées)', () => {
    const { construireVueCalendrier } = obtenirExportsBootstrap();
    const vue = construireVueCalendrier({ calendrier: CALENDRIER_REEL, catalogue: CATALOGUE, referentiel: REFERENTIEL, bande: 'c4-milieu', maintenant: new Date(`${REF.S46.jour}T10:00:00`) });
    const [p2, ...autres] = vue.periodes;
    assert.equal(p2.id, 'P2');
    assert.equal(p2.vide, false, 'P2 a des entrées : jamais grisée en entier, même genere:false');
    assert.equal(p2.genere, false);
    assert.equal(p2.statut, 'en_cours');
    assert.equal(p2.semaines.length, semainesDe('P2').length);
    assert.equal(p2.semaines.filter((s) => s.courante).map((s) => s.isoWeek).join(), String(REF.S46.iso));
    const cases = p2.semaines.flatMap((s) => s.cases);
    const attendues = entreesPeriode('P2');
    assert.equal(cases.length, attendues.length);
    // Case par case : liée (set_id) SSI l'entrée est publiée ET au catalogue ; sinon grisée (null).
    assert.deepEqual(cases.map((c) => [c.matiere, c.setId]), attendues.map((e) => [e.matiere, estLiee(e) ? e.set_id : null]));
    // Ordre RELATIF des matières présentes dans chaque semaine : maths avant français.
    assert.ok(p2.semaines.every((s) => s.cases.every((c, i) => i === 0 || ORDRE_MATIERE[s.cases[i - 1].matiere] <= ORDRE_MATIERE[c.matiere])));
    assert.deepEqual(autres.map((p) => [p.id, p.vide]), autres.map((p) => [p.id, entreesPeriode(p.id).length === 0]));
    const c3 = construireVueCalendrier({ calendrier: CALENDRIER_REEL, catalogue: CATALOGUE, referentiel: REFERENTIEL, bande: 'c3', maintenant: new Date(`${REF.S46.jour}T10:00:00`) });
    assert.ok(c3.periodes.every((p) => p.vide === (entreesPeriode(p.id, 'c3').length === 0)), 'bande c3 : vide SSI aucune entrée');
  });

  test('ordre maths -> français IMPOSÉ par la vue (fixture synthétique reçue français -> maths)', () => {
    const { construireVueCalendrier, notionsDeLaSemaine } = obtenirExportsBootstrap();
    const vue = construireVueCalendrier({ calendrier: CALENDRIER_MIXTE, catalogue: CATALOGUE, referentiel: REFERENTIEL, bande: BANDE_MILIEU, maintenant: new Date(`${REF.S45.jour}T10:00:00`) });
    const s45 = vue.periodes[0].semaines.find((x) => x.isoWeek === REF.S45.iso);
    assert.deepEqual(s45.cases.map((c) => [c.matiere, c.setId]), [['maths', 'set_fonda_grandeurs-mesures_nI_02'], ['français', null]]);
    const n = notionsDeLaSemaine({ calendrier: CALENDRIER_MIXTE, catalogue: CATALOGUE, referentiel: REFERENTIEL, bande: BANDE_MILIEU, maintenant: new Date(`${REF.S45.jour}T10:00:00`) });
    assert.deepEqual(n.cases.map((c) => c.matiere), ['maths', 'français']);
  });

  test('notionsDeLaSemaine : semaine courante ; en vacances, la semaine de la reprise', () => {
    const { notionsDeLaSemaine } = obtenirExportsBootstrap();
    const args = { calendrier: CALENDRIER_REEL, catalogue: CATALOGUE, referentiel: REFERENTIEL, bande: 'c4-milieu' };
    const s48 = notionsDeLaSemaine({ ...args, maintenant: new Date(`${REF.S48.jour}T10:00:00`) });
    assert.equal(s48.semaine.isoWeek, REF.S48.iso);
    assert.equal(s48.reprise, false);
    assert.deepEqual(s48.cases.map((c) => c.setId), entreesDe(REF.S48.iso).map((e) => (estLiee(e) ? e.set_id : null)));
    const toussaint = notionsDeLaSemaine({ ...args, maintenant: new Date('2026-10-27T10:00:00') });
    assert.equal(toussaint.reprise, true);
    assert.equal(toussaint.semaine.isoWeek, REF.S45.iso);
    assert.deepEqual(toussaint.cases.map((c) => c.setId), entreesDe(REF.S45.iso).map((e) => (estLiee(e) ? e.set_id : null)));
    const noel = notionsDeLaSemaine({ ...args, maintenant: new Date('2026-12-24T10:00:00') });
    // Reprise de janvier : la semaine programmée au début de P3 (toutes bandes), sinon rien
    // d'inventé ; ses cases = les entrées de la bande milieu de cette semaine (éventuellement aucune).
    const p3 = CALENDRIER_REEL.periodes.find((x) => x.id === 'P3');
    const repriseP3 = CALENDRIER_REEL.semaines.find((x) => x.du === p3.du);
    if (repriseP3) {
      assert.equal(noel.semaine.isoWeek, repriseP3.iso_week);
      assert.deepEqual(noel.cases.map((c) => c.setId), entreesDe(repriseP3.iso_week).map((e) => (estLiee(e) ? e.set_id : null)));
    } else assert.equal(noel.semaine, null, 'reprise de janvier non programmée : rien d\'inventé');
    // Fixture : reprise NON programmée (semaines de P3 retirées) -> toujours exercé.
    const sansP3 = { ...CALENDRIER_REEL, semaines: CALENDRIER_REEL.semaines.filter((x) => x.du < p3.du) };
    assert.equal(notionsDeLaSemaine({ ...args, calendrier: sansP3, maintenant: new Date('2026-12-24T10:00:00') }).semaine, null, 'reprise non programmée : rien d\'inventé');
    assert.equal(notionsDeLaSemaine({ ...args, bande: 'c3', maintenant: new Date(`${REF.S48.jour}T10:00:00`) }).cases.length, entreesDe(REF.S48.iso, 'c3').length);
  });
});

describe('?fonda=1 — accueil « Notions de la semaine » (porte : sélecteur de niveau)', () => {
  test('sans niveau (rien en mémoire) : sélecteur d\'abord, liens vers l\'accueil (pas la page niveau)', async () => {
    global.localStorage = { getItem: () => null, setItem() {} };
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1' });
    delete global.localStorage;
    const boutons = tousParClasse(root, 'fonda-niveau-picker__bouton');
    assert.deepEqual(boutons.map((b) => b.textContent), ['6e', '5e', '4e', '3e']);
    assert.ok(boutons.every((b) => /\?fonda=1&niveau=[3-6]e$/.test(b.href)), boutons.map((b) => b.href).join());
  });

  test('niveau 5e : les fiches de la semaine (liée SSI publiée au catalogue, sinon grisée sans lien), choix mémorisé', async () => {
    const ecritures = [];
    global.localStorage = { getItem: () => null, setItem: (k, v) => ecritures.push([k, v]) };
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&niveau=5e' });
    delete global.localStorage;
    assert.deepEqual(ecritures, [['box_fonda_niveau', '5e']]);
    assert.ok(tousParTag(root, 'h2').some((h) => h.textContent === 'Notions de la semaine'));
    const tuiles = tousParClasse(root, 'fonda-cal-tuile');
    const attendues = entreesDe(REF.S45.iso);
    assert.equal(tuiles.length, attendues.length);
    // Nom accessible = texte de la tuile : matière, notion, palier (texte lecteur d'écran),
    // difficulté et état — jamais la couleur seule, jamais d'aria-label sur une div.
    const MATIERE = { maths: 'Mathématiques', 'français': 'Français' };
    attendues.forEach((e, i) => {
      const t = tuiles[i];
      assert.match(t.textContent, new RegExp(`${MATIERE[e.matiere]}.*palier ${PALIER_TXT[e.palier]}\\.`));
      if (estLiee(e)) {
        assert.equal(t.tagName, 'a', `${e.notion_id} publiée : lien`);
        assert.equal(t.href.slice(t.href.indexOf('?')), `?fonda=1&page=carte&set=${e.set_id}`);
        assert.match(t.textContent, new RegExp(`${DIFFICULTE_TXT[e.difficulte.valeur]}.*Commencer`));
      } else {
        assert.equal(t.tagName, 'div', `${e.notion_id} planifiée : jamais un lien`);
        assert.ok(t.className.includes('fonda-cal-tuile--planifiee'));
        assert.match(t.textContent, /En préparation/);
      }
    });
    assert.ok(tuiles.every((t) => !('aria-label' in t.attributes)));
    const liens = tousParTag(root, 'a').map((a) => a.href);
    assert.ok(liens.some((h) => /page=calendrier&bande=c4-milieu$/.test(h)), 'lien vers le calendrier de la bande');
    assert.ok(liens.some((h) => /choix=niveau$/.test(h)), 'changer de niveau');
    const prof = tousParClasse(root, 'fonda-cal-prof');
    assert.equal(prof.length, 1, 'accès enseignant présent');
    assert.equal(prof[0].textContent, 'Espace profs : liens des défis (5e)');
    assert.equal(root.children[root.children.length - 1], prof[0], 'accès enseignant en dernier, après les liens élèves');
    assert.match(prof[0].href, new RegExp(`page=niveau&niveau=5e&semaine=${REF.S45.iso}$`), 'la semaine affichée est transmise');
    const versBox = tousParClasse(root, 'fonda-header__back').filter((a) => a.textContent === '← Retour à BOX');
    assert.equal(versBox.length, 1, 'seul l\'accueil ramène à BOX');
    assert.ok(!/fonda=1/.test(versBox[0].href));
  });

  test('scénario MIXTE synthétique (toujours exercé) : tuile maths liée, tuile français div planifiée « En préparation »', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&niveau=5e', calendrier: CALENDRIER_MIXTE });
    const tuiles = tousParClasse(root, 'fonda-cal-tuile');
    assert.equal(tuiles.length, 2);
    assert.equal(tuiles[0].tagName, 'a');
    assert.match(tuiles[0].href, /\?fonda=1&page=carte&set=set_fonda_grandeurs-mesures_nI_02$/);
    assert.match(tuiles[0].textContent, /Mathématiques.*palier Initial\..*difficulté forte.*Commencer/);
    assert.equal(tuiles[1].tagName, 'div', 'case planifiée : jamais un lien');
    assert.ok(tuiles[1].className.includes('fonda-cal-tuile--planifiee'));
    assert.match(tuiles[1].textContent, /Français.*palier Initial\..*difficulté moyenne.*En préparation/);
  });

  test('niveau mémorisé (switch BOX -> FONDA sans paramètre) : accueil direct ; ?choix=niveau rouvre le sélecteur', async () => {
    global.localStorage = { getItem: () => '4e', setItem() {} };
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1' });
    assert.equal(tousParClasse(root, 'fonda-cal-tuile').length, entreesDe(REF.S45.iso).length);
    const choix = await demarrerLe(REF.S45.jour, { search: '?fonda=1&choix=niveau' });
    delete global.localStorage;
    assert.equal(tousParClasse(choix, 'fonda-niveau-picker__bouton').length, 4);
  });

  test('pendant les vacances : bandeau vacances + les fiches de la reprise', async () => {
    const root = await demarrerLe('2026-10-27', { search: '?fonda=1&niveau=5e' });
    const flaps = tousParClasse(root, 'fonda-flaps')[0];
    assert.equal(flaps.attributes['aria-label'], 'Vacances de la Toussaint · reprise lun 2 nov');
    assert.ok(tousParClasse(root, 'fonda-cal-intro').some((p) => new RegExp(`^À la reprise : semaine ${REF.S45.iso}`).test(p.textContent)));
    assert.equal(tousParClasse(root, 'fonda-cal-tuile').length, entreesDe(REF.S45.iso).length);
  });

  test('niveau 6e (bande c3) : tuiles = entrées de la semaine ; sans entrée, message ; aucune exception', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&niveau=6e' });
    assert.equal(tousParClasse(root, 'fonda-cal-tuile').length, entreesDe(REF.S45.iso, 'c3').length);
    if (entreesDe(REF.S45.iso, 'c3').length === 0) assert.ok(tousParClasse(root, 'fonda-cal-intro').some((p) => /Pas de fiche programmée/.test(p.textContent)));
    // Bande VIDE garantie (fixture synthétique) : message toujours exercé.
    const vide = JSON.parse(JSON.stringify(CALENDRIER_REEL));
    vide.semaines.forEach((x) => { x.entrees = x.entrees.filter((e) => e.bande !== 'c3'); });
    const r2 = await demarrerLe(REF.S45.jour, { search: '?fonda=1&niveau=6e', calendrier: vide });
    assert.equal(tousParClasse(r2, 'fonda-cal-tuile').length, 0);
    assert.ok(tousParClasse(r2, 'fonda-cal-intro').some((p) => /Pas de fiche programmée/.test(p.textContent)));
  });

  test('catalogue indisponible : message visible, jamais de page blanche', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&niveau=5e', catalogue: null });
    assert.match(texteDe(root), /Calendrier indisponible/);
  });
});

describe('?fonda=1&page=calendrier — page d\'affichage par période', () => {
  test('bande milieu : P2 dépliable, tuiles et liens DÉRIVÉS du calendrier ; P3–P5 grisées « Non générée »', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier' });
    const periodes = tousParClasse(root, 'fonda-cal-periode');
    assert.equal(periodes.length, CALENDRIER_REEL.periodes.length);
    assert.equal(periodes[0].className, 'fonda-cal-periode');
    assert.equal(tousParClasse(root, 'fonda-cal-periode--vide').length, CALENDRIER_REEL.periodes.filter((p) => entreesPeriode(p.id).length === 0).length);
    const tuiles = tousParClasse(periodes[0], 'fonda-cal-tuile');
    assert.equal(tuiles.length, entreesPeriode('P2').length);
    assert.equal(tuiles.filter((t) => t.tagName === 'a').length, entreesPeriode('P2').filter(estLiee).length);
    assert.deepEqual(tuiles.filter((t) => t.tagName === 'a').map((t) => t.href.slice(t.href.indexOf('set=') + 4)), entreesPeriode('P2').filter(estLiee).map((e) => e.set_id));
    assert.equal(tousParClasse(root, 'fonda-cal-tuile--planifiee').length, entreesBande().filter((e) => !estLiee(e)).length);
    const tete = tousParClasse(periodes[0], 'fonda-cal-periode__tete')[0];
    assert.equal(tete.attributes['aria-expanded'], 'true', 'période en cours dépliée');
    const semaines = tousParClasse(periodes[0], 'fonda-cal-semaines')[0];
    tete.__click();
    assert.equal(semaines.hidden, true);
    assert.equal(tete.attributes['aria-expanded'], 'false');
    assert.equal(tousParClasse(root, 'fonda-cal-semaine--courante').length, 1);
    if (entreesPeriode(CALENDRIER_REEL.periodes[1].id).length === 0) assert.match(texteDe(periodes[1]), /À générer avant la reprise/);
  });

  test('sélecteur du calendrier : un bouton PAR niveau (jamais « 5e – 4e »), actif marqué ; bande c4-fin vide -> « Pas encore de programme »', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier&bande=c4-fin' });
    const liens = tousParClasse(root, 'fonda-cal-bandes__lien');
    assert.deepEqual(liens.map((a) => a.textContent), ['6e', '5e', '4e', '3e']);
    assert.equal(liens[3].attributes['aria-current'], 'page');
    assert.ok(liens.every((a) => /page=calendrier&niveau=(6e|5e|4e|3e)$/.test(a.href)));
    if (entreesBande('c4-fin').length === 0) {
      assert.ok(tousParClasse(root, 'fonda-message').some((p) => /Pas encore de programme pour les 3e/.test(p.textContent)));
      assert.equal(tousParClasse(root, 'fonda-cal-tuile').length, 0);
    } else assert.equal(tousParClasse(root, 'fonda-cal-tuile').length, entreesBande('c4-fin').length);
  });

  test('bande inconnue dans l\'URL : repli sur la bande milieu, jamais une valeur arbitraire', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier&bande=__proto__' });
    const actif = tousParClasse(root, 'fonda-cal-bandes__lien--actif');
    assert.equal(actif.length, 1);
    assert.equal(actif[0].textContent, '5e');
  });

  test('calendrier : aucun rappel « Bilan et justification à rédiger » visible des élèves', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier&niveau=5e' });
    assert.doesNotMatch(texteDe(root), /à rédiger avant la génération/);
    const avecBilan = CALENDRIER_REEL.periodes.filter((p) => p.bilan).length;
    assert.ok(tousParClasse(root, 'fonda-cal-bilan').length <= avecBilan, 'un encadré de bilan seulement pour un bilan rédigé');
  });

  test('calendrier ?niveau=4e : bouton 4e actif, programme de la bande milieu (même que la 5e)', async () => {
    const r4 = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier&niveau=4e' });
    const actif = tousParClasse(r4, 'fonda-cal-bandes__lien--actif');
    assert.deepEqual(actif.map((a) => a.textContent), ['4e']);
    const r5 = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier&niveau=5e' });
    assert.equal(tousParClasse(r4, 'fonda-cal-tuile').length, tousParClasse(r5, 'fonda-cal-tuile').length);
  });

  test('page niveau (parcours existant) avec le vrai calendrier v2 : liens des seules fiches PUBLIÉES de la semaine, jamais de lien planifié', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=niveau&niveau=4e' });
    const liens = tousParClasse(root, 'fonda-lien-classe');
    assert.equal(liens.length, liensAttendus('4e', REF.S45.iso), 'un lien par fiche publiée de la semaine (plus un par classe)');
    assert.deepEqual(couplesObtenus(root, REF.S45.iso), couplesAttendus('4e', REF.S45.iso), 'triplets niveau × notion × palier EXACTS (aucun doublon, aucun manque, jamais une planifiée)');
  });

  test('page niveau, scénario MIXTE synthétique : liens maths seulement, jamais la fiche planifiée', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=niveau&niveau=4e', calendrier: CALENDRIER_MIXTE });
    assert.deepEqual(couplesAttendus('4e', REF.S45.iso, CALENDRIER_MIXTE), ['4e×grandeurs-mesures×nI']);
    assert.deepEqual(couplesObtenus(root, REF.S45.iso, CALENDRIER_MIXTE), ['4e×grandeurs-mesures×nI']);
  });

  test('année ISO par le front : semaine 01 commençant le lundi 2029-12-31 -> defi_2030-w1_…, et ce lien s\'ouvre', async () => {
    const entree = { notion_id: 'maths.grandeurs-mesures', matiere: 'maths', palier: 'nI', bande: BANDE_MILIEU, difficulte: { valeur: 'rouge', source: 'priorite_initiale' }, statut: 'publie', set_id: 'set_fonda_grandeurs-mesures_nI_02' };
    const cal = { version: 2, semaines: [{ iso_week: 1, du: '2029-12-31', au: '2030-01-04', entrees: [entree] }] };
    const page = await demarrerBootstrap({ search: '?fonda=1&page=niveau&niveau=4e&semaine=1', calendrier: cal });
    const liens = tousParClasse(page, 'fonda-lien-classe');
    assert.equal(liens.length, 1);
    const href = liens[0].children[1].href;
    assert.ok(href.endsWith('?fonda=1&defi=defi_2030-w1_4e_grandeurs-mesures_nI'), href);
    const defi = await demarrerBootstrap({ search: href.slice(href.indexOf('?')), calendrier: cal });
    assert.match(texteDe(defi), /— niveau 4e/);
    assert.match(texteDe(defi), /Carte 1 \//);
    const autreAnnee = await demarrerBootstrap({ search: '?fonda=1&defi=defi_2029-w1_4e_grandeurs-mesures_nI', calendrier: cal });
    assert.match(texteDe(autreAnnee), /Entraînement libre/);
  });

  test('page niveau, scénario MIXTE : lien et libellé écrits en dur (defi_id par niveau, année ISO, aucun numéro de classe)', async () => {
    assert.equal(REF.S45.iso, 45);
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=niveau&niveau=4e', calendrier: CALENDRIER_MIXTE });
    const liens = tousParClasse(root, 'fonda-lien-classe');
    assert.equal(liens.length, 1);
    assert.equal(liens[0].children[0].textContent, 'Maîtriser grandeurs, mesures et unités — palier Initial');
    assert.ok(liens[0].children[1].href.endsWith('?fonda=1&defi=defi_2026-w45_4e_grandeurs-mesures_nI'), liens[0].children[1].href);
  });
});

describe('calendrier v2 — corrections après relecture Codex', () => {
  test('jour du calendrier = date à Paris, quel que soit le fuseau de l\'appareil', () => {
    const { etatDuJour } = obtenirExportsBootstrap();
    // 8 nov. 2026, 23 h 30 UTC = 9 nov., 0 h 30 à Paris : semaine 46, pas 45.
    assert.equal(etatDuJour(CALENDRIER_REEL, new Date('2026-11-08T23:30:00Z')).semaine.iso_week, REF.S46.iso);
    assert.equal(etatDuJour(CALENDRIER_REEL, new Date('2026-11-08T22:30:00Z')).semaine.iso_week, REF.S45.iso);
  });

  test('week-end : l\'accueil (S45) et « Défis de la semaine » montrent la même semaine', async () => {
    const accueil = await demarrerLe(REF.S45.dimanche, { search: '?fonda=1&niveau=4e' });
    const prof = tousParClasse(accueil, 'fonda-cal-prof')[0];
    assert.match(prof.href, new RegExp(`semaine=${REF.S45.iso}$`));
    const page = await demarrerLe(REF.S45.dimanche, { search: prof.href.slice(prof.href.indexOf('?')) });
    assert.equal(tousParClasse(page, 'fonda-lien-classe').length, liensAttendus('4e', REF.S45.iso), 'liens de S45, pas « Aucun défi »');
    assert.deepEqual(couplesObtenus(page, REF.S45.iso), couplesAttendus('4e', REF.S45.iso));
  });

  test('vacances : « Défis de la semaine » vise la semaine de la reprise', async () => {
    const accueil = await demarrerLe('2026-10-27', { search: '?fonda=1&niveau=5e' });
    assert.match(tousParClasse(accueil, 'fonda-cal-prof')[0].href, new RegExp(`semaine=${REF.S45.iso}$`));
  });

  test('page niveau : un set_id absent du catalogue chargé ne donne aucun lien (calendrier en retard sur un retrait)', async () => {
    // MÉCANIQUE de retrait sur la fixture MIXTE (une fiche publiée garantie, indépendante de l'état
    // de publication du calendrier réel) : son set_id retiré du catalogue chargé -> aucun lien.
    const avant = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=niveau&niveau=5e', calendrier: CALENDRIER_MIXTE });
    assert.ok(tousParClasse(avant, 'fonda-lien-classe').length > 0, 'témoin : la fiche publiée de la fixture donne des liens');
    const catalogue = { ...CATALOGUE, lots: CATALOGUE.lots.filter((l) => l.set_id !== 'set_fonda_grandeurs-mesures_nI_02') };
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=niveau&niveau=5e', catalogue, calendrier: CALENDRIER_MIXTE });
    assert.equal(tousParClasse(root, 'fonda-lien-classe').length, 0);
    assert.match(texteDe(root), /Aucun défi programmé pour 5e/);
  });

  test('calendrier et catalogue lus en cache « no-cache » (fiche publiée visible aussitôt)', async () => {
    const journalOptions = [];
    await demarrerLe(REF.S45.jour, { search: '?fonda=1&niveau=5e', journalOptions });
    const opts = new Map(journalOptions);
    assert.deepEqual(opts.get('fonda/data/calendar.json'), { cache: 'no-cache' });
    assert.deepEqual(opts.get('fonda/data/catalogue-fonda.json'), { cache: 'no-cache' });
  });
});

describe('page niveau ouverte directement : même règle de jour que l\'accueil (Paris, lundi→dimanche)', () => {
  test('dimanche 8 nov. et 2 nov. 0 h 30 à Paris : semaine 45, comme l\'accueil', () => {
    const { semaineCourante, etatDuJour } = obtenirExportsBootstrap();
    for (const instant of ['2026-11-08T12:00:00Z', '2026-11-01T23:30:00Z']) {
      const d = new Date(instant);
      assert.equal(semaineCourante(CALENDRIER_REEL, d).iso_week, REF.S45.iso, instant);
      assert.equal(etatDuJour(CALENDRIER_REEL, d).semaine.iso_week, REF.S45.iso, instant);
    }
    assert.equal(semaineCourante(CALENDRIER_REEL, new Date('2026-11-01T22:30:00Z')), null, 'encore en vacances à Paris');
    for (const jour of ['2026-12-19T10:00:00Z', '2026-12-20T10:00:00Z']) {
      assert.equal(semaineCourante(CALENDRIER_REEL, new Date(jour)), null, `${jour} : vacances de Noël prioritaires`);
      assert.equal(etatDuJour(CALENDRIER_REEL, new Date(jour)).type, 'vacances');
    }
  });

  test('accès direct sans semaine= le dimanche : liens du niveau affichés', async () => {
    const root = await demarrerLe(REF.S45.dimanche, { search: '?fonda=1&page=niveau&niveau=4e' });
    assert.equal(tousParClasse(root, 'fonda-lien-classe').length, liensAttendus('4e', REF.S45.iso));
    assert.deepEqual(couplesObtenus(root, REF.S45.iso), couplesAttendus('4e', REF.S45.iso));
  });
});

// --- Câblage de l'émission : quiz FONDA -> soumettreTentative -> webhook de collecte ---
// Cas construit sur une entrée RÉELLE du calendrier : S50 (2026-12-07), bande c4-milieu,
// maths.resolution-problemes nI, set_fonda_resolution-problemes_nI_02, lien niveau 5e.
// Attendus écrits EN DUR (jamais recalculés par le code testé).

const DEFI_S50 = 'defi_2026-w50_5e_resolution-problemes_nI';
const SET_S50 = 'set_fonda_resolution-problemes_nI_02';
const LIEN_S50 = `?fonda=1&defi=${DEFI_S50}`;
const URL_WEBHOOK = 'https://n8n.srv868991.hstgr.cloud/webhook/box-fonda-events';
const CONFIG_WEBHOOK = Object.freeze({ WEBHOOK_FONDA_EVENTS: URL_WEBHOOK });
const CLE_MESURE_V2 = 'fonda_evt_mesure_v2';
const INSTANT_REPONSE = '2026-12-08T10:17:42Z';
const EVENEMENT_S50_IT01 = Object.freeze({
  ts: '2026-12-08T10:00:00.000Z',
  niveau: '5e',
  defi_id: 'defi_2026-w50_5e_resolution-problemes_nI',
  notion_id: 'maths.resolution-problemes',
  palier: 'nI',
  set_id: 'set_fonda_resolution-problemes_nI_02',
  item_id: 'it01',
  result: 1,
  ctx: 'maison',
  rang_local: 1,
  dt_jours: null,
});

function creerStockage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    _m: m,
  };
}
const lireMesureV2 = (st) => { const brut = st.getItem(CLE_MESURE_V2); return brut === null ? null : JSON.parse(brut); };
const attendreTicks = async (n = 20) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setTimeout(r, 0)); };
const appelsWebhook = (journalOptions) => journalOptions.filter(([chemin]) => chemin === URL_WEBHOOK);

// Répond à la carte courante (saisie puis « Valider »), horloge figée à INSTANT_REPONSE.
async function repondre(root, saisie) {
  const input = tousParClasse(root, 'fonda-reponse-input')[0];
  assert.ok(input, 'champ de réponse absent');
  if (typeof saisie === 'function') saisie(input); else input.value = saisie;
  mockCal.timers.enable({ apis: ['Date'], now: new Date(INSTANT_REPONSE) });
  try { trouverBoutonParTexte(root, 'Valider').__click(); } finally { mockCal.timers.reset(); }
  await attendreTicks();
}

// Lance un défi avec un stockage injecté ; nettoie toujours le global.
async function avecStockage(stockage, fn) {
  global.localStorage = stockage;
  try { return await fn(); } finally { delete global.localStorage; }
}

describe('émission — globals navigateur (validate.js UMD chargé avant evenements.js)', () => {
  test('FondaValidate, FondaEvenements, FondaEmission définis ; soumettreTentative émet (validerEvenement capturé)', async () => {
    await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
    const w = global.window;
    assert.equal(typeof w.FondaValidate.validerEvenement, 'function');
    assert.equal(typeof w.FondaEvenements.soumettreTentative, 'function');
    assert.equal(typeof w.FondaEmission.viderFileEvenements, 'function');
    const st = creerStockage();
    const r = w.FondaEvenements.soumettreTentative({
      defiId: DEFI_S50, niveau: '5e', itemId: 'it01', setId: SET_S50, notionId: 'maths.resolution-problemes',
      palier: 'nI', ctx: 'maison', reussite: true, scored: true, stockage: st, maintenant: () => new Date(INSTANT_REPONSE),
    });
    assert.equal(r.emis, true, `raison : ${r.raison}`);
    assert.deepEqual({ ...r.event }, EVENEMENT_S50_IT01);
  });
});

describe('émission — défi résolu, une carte comptée -> un événement sous fonda_evt_mesure_v2', () => {
  test('r.compte=true : exactement un événement, 11 champs en dur (item_id réel du lot)', async () => {
    assert.equal(require(`../data/lots/${SET_S50}.json`).cartes[0].item_id, 'it01', 'fixture : 1re carte du lot réel');
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
      assert.match(texteDe(root), /— niveau 5e/);
      assert.equal(lireMesureV2(st), null, 'rien écrit avant la première réponse');
      await repondre(root, '5,70');
    });
    const mesure = lireMesureV2(st);
    assert.equal(mesure.file.length, 1);
    assert.deepEqual(mesure.file[0], EVENEMENT_S50_IT01);
    assert.deepEqual(Object.keys(mesure.verrous), ['[2026,50,"set_fonda_resolution-problemes_nI_02","it01"]']);
  });

  test('item_id lu AU MOMENT de l\'émission (index courant, jamais figé) : 2e carte -> it02', async () => {
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
      await repondre(root, '5,70');
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      assert.match(texteDe(root), /Carte 2 \/ 5/);
      await repondre(root, '11');
    });
    const file = lireMesureV2(st).file;
    assert.deepEqual(file.map((e) => [e.item_id, e.result]), [['it01', 1], ['it02', 1]]);
  });

  test('réponse fausse : événement émis avec result 0', async () => {
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
      await repondre(root, '42');
    });
    assert.deepEqual(lireMesureV2(st).file, [{ ...EVENEMENT_S50_IT01, result: 0 }]);
  });

  test('r.compte=false (issue « erreur » technique) : AUCUNE écriture, navigation intacte', async () => {
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
      await repondre(root, (input) => {
        Object.defineProperty(input, 'value', { get() { throw new Error('saisie illisible'); }, set() {}, configurable: true });
      });
      assert.equal(trouverBoutonParTexte(root, 'Carte suivante').style.display, '', 'la navigation suit le résultat');
    });
    assert.equal(lireMesureV2(st), null);
    assert.deepEqual([...st._m.keys()], []);
  });
});

describe('émission — entraînement libre : rien n\'est émis', () => {
  test('page=carte&set=… : ni soumettreTentative, ni écriture, ni webhook (même avec une file en attente)', async () => {
    const enAttente = { verrous: {}, historique: {}, file: [EVENEMENT_S50_IT01] };
    const st = creerStockage({ [CLE_MESURE_V2]: JSON.stringify(enAttente) });
    const journalOptions = [];
    let appels = 0;
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_S50}`, config: CONFIG_WEBHOOK, reponseWebhook: true, journalOptions });
      const vraie = global.window.FondaEvenements.soumettreTentative;
      global.window.FondaEvenements.soumettreTentative = (...a) => { appels += 1; return vraie(...a); };
      assert.doesNotMatch(texteDe(root), /— niveau/);
      await repondre(root, '5,70');
    });
    assert.equal(appels, 0);
    assert.deepEqual(appelsWebhook(journalOptions), []);
    assert.equal(st.getItem(CLE_MESURE_V2), JSON.stringify(enAttente), 'stockage strictement inchangé');
  });
});

describe('émission — D2 niveau : box_fonda_niveau s\'il est valide, sinon celui du defi_id', () => {
  const cas = [
    { libelle: 'box_fonda_niveau = 4e -> 4e (même sur un lien 5e)', memorise: '4e', attendu: '4e' },
    { libelle: 'box_fonda_niveau absent -> niveau du defi_id (5e)', memorise: undefined, attendu: '5e' },
    { libelle: 'box_fonda_niveau hors {6e,5e,4e,3e} -> niveau du defi_id (5e)', memorise: '4eme', attendu: '5e' },
  ];
  for (const { libelle, memorise, attendu } of cas) {
    test(libelle, async () => {
      const st = creerStockage(memorise === undefined ? {} : { box_fonda_niveau: memorise });
      await avecStockage(st, async () => {
        const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
        await repondre(root, '5,70');
      });
      assert.deepEqual(lireMesureV2(st).file, [{ ...EVENEMENT_S50_IT01, niveau: attendu }]);
    });
  }
});

describe('émission — D3 ctx : ?ctx= s\'il appartient à {df,maison,classe}, sinon maison', () => {
  const cas = [
    { ctx: 'df', attendu: 'df' },
    { ctx: 'classe', attendu: 'classe' },
    { ctx: 'bus', attendu: 'maison' },
    { ctx: '', attendu: 'maison' },
  ];
  for (const { ctx, attendu } of cas) {
    test(`?ctx=${ctx} -> ${attendu}`, async () => {
      const st = creerStockage();
      await avecStockage(st, async () => {
        const root = await demarrerBootstrap({ search: `${LIEN_S50}&ctx=${ctx}`, calendrier: CALENDRIER_REEL });
        await repondre(root, '5,70');
      });
      assert.deepEqual(lireMesureV2(st).file, [{ ...EVENEMENT_S50_IT01, ctx: attendu }]);
    });
  }
});

describe('émission — D4/D5 webhook : envoi non bloquant, retrait sur 2xx seulement', () => {
  test('js/config.js expose window.BOX_CONFIG.WEBHOOK_FONDA_EVENTS (chemin du workflow box-fonda-events)', () => {
    const ctx = { window: {} };
    vm.runInNewContext(fsTest.readFileSync(pathTest.join(__dirname, '../../js/config.js'), 'utf8'), ctx);
    assert.equal(ctx.window.BOX_CONFIG.WEBHOOK_FONDA_EVENTS, 'https://n8n.srv868991.hstgr.cloud/webhook/box-fonda-events');
    const wf = JSON.parse(fsTest.readFileSync(pathTest.join(__dirname, '../../n8n/fonda-collecte/box-fonda-events.json'), 'utf8'));
    const chemins = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook').map((n) => n.parameters.path);
    assert.ok(chemins.length > 0 && chemins.every((c) => c === 'box-fonda-events'));
  });

  test('sans URL (BOX_CONFIG absent) : fetch jamais appelé vers un webhook, l\'événement reste en file', async () => {
    const st = creerStockage();
    const journalFetch = [];
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, journalFetch });
      await repondre(root, '5,70');
    });
    assert.ok(journalFetch.every((c) => c.startsWith('fonda/')), `fetch hors fichiers du dépôt : ${journalFetch}`);
    assert.deepEqual(lireMesureV2(st).file, [EVENEMENT_S50_IT01]);
  });

  test('2xx : un POST JSON keepalive au webhook, puis l\'événement est retiré (verrou conservé)', async () => {
    const st = creerStockage();
    const journalOptions = [];
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: true, journalOptions });
      await repondre(root, '5,70');
    });
    const appels = appelsWebhook(journalOptions);
    assert.equal(appels.length, 1);
    const { signal, ...options } = appels[0][1];
    assert.deepEqual(options, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(EVENEMENT_S50_IT01),
      keepalive: true,
    });
    assert.ok(signal instanceof AbortSignal, 'le POST porte un AbortSignal (délai maximal DELAI_ENVOI_MS)');
    assert.equal(signal.aborted, false);
    const mesure = lireMesureV2(st);
    assert.deepEqual(mesure.file, []);
    assert.deepEqual(Object.keys(mesure.verrous), ['[2026,50,"set_fonda_resolution-problemes_nI_02","it01"]']);
  });

  test('404 (ok=false) : l\'événement reste en file, inchangé', async () => {
    const st = creerStockage();
    const journalOptions = [];
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: false, journalOptions });
      await repondre(root, '5,70');
    });
    assert.equal(appelsWebhook(journalOptions).length, 1);
    assert.deepEqual(lireMesureV2(st).file, [EVENEMENT_S50_IT01]);
  });

  test('erreur réseau (fetch rejette) : aucune exception, l\'événement reste en file', async () => {
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: 'rejet' });
      await repondre(root, '5,70');
      assert.equal(trouverBoutonParTexte(root, 'Carte suivante').style.display, '');
    });
    assert.deepEqual(lireMesureV2(st).file, [EVENEMENT_S50_IT01]);
  });

  test('webhook qui ne répond jamais : la révision n\'attend pas (carte suivante immédiatement)', async () => {
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: 'jamais' });
      await repondre(root, '5,70');
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      assert.match(texteDe(root), /Carte 2 \/ 5/);
    });
    assert.deepEqual(lireMesureV2(st).file, [EVENEMENT_S50_IT01]);
  });

  test('purge au chargement d\'un défi : une file en attente est envoyée avant toute réponse', async () => {
    const st = creerStockage({ [CLE_MESURE_V2]: JSON.stringify({ verrous: {}, historique: {}, file: [EVENEMENT_S50_IT01] }) });
    const journalOptions = [];
    await avecStockage(st, async () => {
      await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: true, journalOptions });
    });
    const appels = appelsWebhook(journalOptions);
    assert.equal(appels.length, 1);
    assert.equal(appels[0][1].body, JSON.stringify(EVENEMENT_S50_IT01));
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('stockage indisponible (localStorage lève) : aucune exception, navigation intacte', async () => {
    const st = { getItem() { throw new Error('indisponible'); }, setItem() { throw new Error('indisponible'); } };
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: true });
      await repondre(root, '5,70');
      assert.equal(trouverBoutonParTexte(root, 'Carte suivante').style.display, '');
    });
  });
});

// --- Mono-vidage : au plus un vidage en vol, demandes coalescées (relecture Codex #1) ---
// Webhook à réponse DIFFÉRÉE, pilotée par le test : chaque POST reste en vol jusqu'à
// liberer(). Attendus en dur (item_id littéraux), jamais recalculés.

function webhookDiffere() {
  const enAttente = [];
  const corps = [];
  return {
    reponse: (chemin, options) => new Promise((resoudre, rejeter) => {
      corps.push(JSON.parse(options.body));
      const liberer = () => resoudre({ ok: true, status: 200 });
      // Simule le délai dépassé : fetch rejette avec une AbortError (AbortSignal.timeout).
      liberer.rejeter = () => rejeter(new DOMException('délai dépassé', 'TimeoutError'));
      enAttente.push(liberer);
    }),
    enAttente,
    corps,
    async rejeterPremier() {
      enAttente.shift().rejeter();
      await attendreTicks();
    },
    async toutLiberer() {
      for (let garde = 0; enAttente.length > 0 && garde < 20; garde += 1) {
        enAttente.shift()();
        await attendreTicks();
      }
    },
  };
}

describe('émission — un seul vidage à la fois (pas de doublon quand un POST est en vol)', () => {
  test('e1 en vol puis e2 émis : exactement deux POST (it01 puis it02), e1 jamais renvoyé, file vide', async () => {
    const st = creerStockage();
    const w = webhookDiffere();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: w.reponse });
      await repondre(root, '5,70');
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01'], 'POST de e1 parti, encore en vol');
      assert.equal(w.enAttente.length, 1);
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      await repondre(root, '11');
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01'], 'aucun second vidage tant que e1 est en vol');
      await w.toutLiberer();
    });
    assert.deepEqual(w.corps.map((c) => c.item_id), ['it01', 'it02']);
    assert.deepEqual(w.corps[0], EVENEMENT_S50_IT01);
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('purge au chargement encore en vol puis 1re réponse : coalescée, aucun POST en double', async () => {
    const ancien = { ...EVENEMENT_S50_IT01, item_id: 'it05', ts: '2026-12-07T09:00:00.000Z' };
    const st = creerStockage({ [CLE_MESURE_V2]: JSON.stringify({ verrous: {}, historique: {}, file: [ancien] }) });
    const w = webhookDiffere();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: w.reponse });
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it05'], 'purge partie au chargement, en vol');
      await repondre(root, '5,70');
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it05'], 'la 1re réponse attend la fin de la purge');
      await w.toutLiberer();
    });
    assert.deepEqual(w.corps.map((c) => c.item_id), ['it05', 'it01']);
    assert.equal(w.corps[0].ts, '2026-12-07T09:00:00.000Z');
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('demandes multiples pendant un vol : UNE seule relance, qui emporte tout ce qui a été ajouté', async () => {
    const st = creerStockage();
    const w = webhookDiffere();
    let vidages = 0;
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: w.reponse });
      // Compte les vidages APRÈS la purge du chargement (file vide, déjà terminée).
      const emission = global.window.FondaEmission;
      const vraiVider = emission.viderFileEvenements;
      emission.viderFileEvenements = (...args) => { vidages += 1; return vraiVider(...args); };
      await repondre(root, '5,70');
      for (const saisie of ['11', 'C']) {
        trouverBoutonParTexte(root, 'Carte suivante').__click();
        await attendreTicks();
        await repondre(root, saisie);
      }
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01']);
      assert.equal(vidages, 1, 'deux demandes pendant le vol : aucun vidage de plus');
      await w.toutLiberer();
    });
    assert.equal(vidages, 2, 'le vidage de it01 + EXACTEMENT une relance coalescée');
    assert.deepEqual(w.corps.map((c) => c.item_id), ['it01', 'it02', 'it03']);
    assert.deepEqual(lireMesureV2(st).file, []);
  });
});

// --- Échecs pendant le mono-vidage (relecture Codex ciblée : délai, rejet, stockage) ---
describe('émission — échecs d\'envoi : l\'ordonnanceur se libère, l\'événement reste en file', () => {
  test('POST abandonné (délai dépassé -> fetch rejette) : drapeau libéré, la carte suivante renvoie it01 puis it02', async () => {
    const st = creerStockage();
    const w = webhookDiffere();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: w.reponse });
      await repondre(root, '5,70');
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01']);
      await w.rejeterPremier();
      assert.deepEqual(lireMesureV2(st).file, [EVENEMENT_S50_IT01], 'rejet : it01 reste en file');
      assert.equal(w.enAttente.length, 0, 'aucune relance auto-entretenue après un échec');
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      await repondre(root, '11');
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01', 'it01'], 'nouveau vidage parti : drapeau libéré');
      await w.toutLiberer();
    });
    assert.deepEqual(w.corps.map((c) => c.item_id), ['it01', 'it01', 'it02']);
    assert.deepEqual(w.corps[1], EVENEMENT_S50_IT01);
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('rejet du POST en vol ALORS qu\'une demande attend : la relance repart et renvoie it01 (jamais perdu) puis it02', async () => {
    const st = creerStockage();
    const w = webhookDiffere();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: w.reponse });
      await repondre(root, '5,70');
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      await repondre(root, '11');
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01'], 'demande coalescée pendant le vol');
      await w.rejeterPremier();
      assert.deepEqual(w.corps.map((c) => c.item_id), ['it01', 'it01'], 'relance coalescée partie après le rejet');
      await w.toutLiberer();
    });
    assert.deepEqual(w.corps.map((c) => c.item_id), ['it01', 'it01', 'it02']);
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('stockage devenu indisponible entre deux vidages : no-op sans exception, file intacte, drapeau non figé', async () => {
    const base = creerStockage();
    let panne = false;
    const st = {
      getItem: (k) => { if (panne) throw new Error('indisponible'); return base.getItem(k); },
      setItem: (k, v) => { if (panne) throw new Error('indisponible'); base.setItem(k, v); },
    };
    const corps = [];
    let premier = true;
    const reponse = (chemin, options) => {
      corps.push(JSON.parse(options.body).item_id);
      if (premier) { premier = false; return Promise.reject(new Error('réseau')); }
      return Promise.resolve({ ok: true, status: 200 });
    };
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: reponse });
      await repondre(root, '5,70');
      assert.deepEqual(corps, ['it01']);
      const avantPanne = base.getItem(CLE_MESURE_V2);
      panne = true;
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      await repondre(root, '11');
      assert.equal(trouverBoutonParTexte(root, 'Carte suivante').style.display, '', 'navigation intacte');
      assert.deepEqual(corps, ['it01'], 'stockage illisible : aucun POST');
      assert.equal(base.getItem(CLE_MESURE_V2), avantPanne, 'file intacte (aucune écriture pendant la panne)');
      panne = false;
      trouverBoutonParTexte(root, 'Carte suivante').__click();
      await attendreTicks();
      await repondre(root, 'C');
    });
    assert.deepEqual(corps, ['it01', 'it01', 'it03'], 'stockage revenu : vidage relancé (drapeau non figé)');
    assert.deepEqual(lireMesureV2(base).file, []);
  });

  test('délai câblé : AbortSignal.timeout(10000) par POST ; son abandon fait rejeter le POST, it01 reste en file puis repart', async () => {
    const st = creerStockage();
    const delais = [];
    const controleurs = [];
    const vrai = AbortSignal.timeout;
    AbortSignal.timeout = (ms) => { delais.push(ms); const c = new AbortController(); controleurs.push(c); return c.signal; };
    const corps = [];
    const enAttente = [];
    // Faux fetch qui ne répond JAMAIS de lui-même : seul l'abandon de SON signal le fait rejeter.
    const reponse = (chemin, options) => new Promise((resoudre, rejeter) => {
      corps.push(JSON.parse(options.body).item_id);
      const signal = options.signal;
      assert.ok(signal, 'POST sans signal');
      signal.addEventListener('abort', () => rejeter(signal.reason));
      enAttente.push(() => resoudre({ ok: true, status: 200 }));
    });
    try {
      await avecStockage(st, async () => {
        const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: reponse });
        await repondre(root, '5,70');
        assert.deepEqual(delais, [10000], 'un AbortSignal.timeout(10000) pour le POST de it01');
        assert.deepEqual(corps, ['it01']);
        controleurs[0].abort(new DOMException('délai dépassé', 'TimeoutError'));
        enAttente.shift();
        await attendreTicks();
        assert.deepEqual(lireMesureV2(st).file, [EVENEMENT_S50_IT01], 'POST abandonné : it01 reste en file');
        trouverBoutonParTexte(root, 'Carte suivante').__click();
        await attendreTicks();
        await repondre(root, '11');
        assert.deepEqual(corps, ['it01', 'it01'], 'vidage suivant parti : drapeau libéré par l\'abandon');
        assert.equal(controleurs[1].signal.aborted, false, 'signal NEUF pour le nouvel essai');
        for (let garde = 0; enAttente.length > 0 && garde < 10; garde += 1) { enAttente.shift()(); await attendreTicks(); }
      });
    } finally { AbortSignal.timeout = vrai; }
    assert.deepEqual(delais, [10000, 10000, 10000]);
    assert.deepEqual(corps, ['it01', 'it01', 'it02']);
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('AbortSignal.timeout présent mais qui LÈVE : le POST part quand même, sans signal, et l\'événement est retiré', async () => {
    const st = creerStockage();
    const journalOptions = [];
    const vrai = AbortSignal.timeout;
    AbortSignal.timeout = () => { throw new TypeError('implémentation défectueuse'); };
    try {
      await avecStockage(st, async () => {
        const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: true, journalOptions });
        await repondre(root, '5,70');
      });
    } finally { AbortSignal.timeout = vrai; }
    const appels = appelsWebhook(journalOptions);
    assert.equal(appels.length, 1);
    assert.equal(appels[0][1].signal, undefined);
    assert.equal(appels[0][1].body, JSON.stringify(EVENEMENT_S50_IT01));
    assert.deepEqual(lireMesureV2(st).file, []);
  });

  test('AbortSignal.timeout absent (ancien navigateur) : le POST part quand même, sans signal', async () => {
    const st = creerStockage();
    const journalOptions = [];
    const vrai = AbortSignal.timeout;
    delete AbortSignal.timeout;
    try {
      await avecStockage(st, async () => {
        const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, config: CONFIG_WEBHOOK, reponseWebhook: true, journalOptions });
        await repondre(root, '5,70');
      });
    } finally { AbortSignal.timeout = vrai; }
    const appels = appelsWebhook(journalOptions);
    assert.equal(appels.length, 1);
    assert.equal(appels[0][1].signal, undefined);
    assert.deepEqual(lireMesureV2(st).file, []);
  });
});

// --- Vrai parcours « seconde chance » (relecture Codex #2) --------------------------
// Le moteur est verrouillé par version + SRI + registre (CDC §4.3) et les lots
// historiques sont liés au moteur v1 figé (M1) : un moteur synthétique exigerait de
// forger registre et catalogue. Le bouchon est donc posé à la frontière qui transmet
// le résultat du moteur à onResultat : carte-reponse-produite.js (chargé sans SRI),
// remplacé par un composant qui rejoue un scénario de résultats, un par clic « Valider ».
const COMPOSANT_SCENARISE = `(function (root) {
  root.FondaCarteReponseProduite = {
    montrerCarteReponseProduite(container, { onResultat }) {
      const bouton = document.createElement('button');
      bouton.textContent = 'Valider';
      bouton.addEventListener('click', () => { onResultat(root.__scenarioCarte.shift()); });
      container.textContent = '';
      container.appendChild(bouton);
    },
  };
})(self);`;

describe('émission — seconde chance : seule la 1re soumission (compte=true) émet', () => {
  test('« presque » (compte=true, carte_terminee=false) puis seconde chance (compte=false) : un seul événement, result 0', async () => {
    const st = creerStockage();
    let soumissions = 0;
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL, remplacements: { 'fonda/engine/carte-reponse-produite.js': COMPOSANT_SCENARISE } });
      const evenements = global.window.FondaEvenements;
      const vraiSoumettre = evenements.soumettreTentative;
      evenements.soumettreTentative = (...args) => { soumissions += 1; return vraiSoumettre(...args); };
      global.window.__scenarioCarte = [
        { compte: true, reussite: false, carte_terminee: false },
        { compte: false, reussite: true, carte_terminee: true },
      ];
      const cliquer = () => {
        mockCal.timers.enable({ apis: ['Date'], now: new Date(INSTANT_REPONSE) });
        // Par balise : le conteneur du bouchon a lui aussi « Valider » pour texte agrégé.
        try { tousParTag(root, 'button').find((b) => b.textContent === 'Valider').__click(); } finally { mockCal.timers.reset(); }
      };
      cliquer();
      await attendreTicks();
      assert.equal(trouverBoutonParTexte(root, 'Carte suivante').style.display, 'none', 'seconde chance ouverte');
      assert.deepEqual(lireMesureV2(st).file, [{ ...EVENEMENT_S50_IT01, result: 0 }], 'émis dès la 1re soumission');
      assert.equal(soumissions, 1);
      cliquer();
      await attendreTicks();
      assert.equal(trouverBoutonParTexte(root, 'Carte suivante').style.display, '');
    });
    assert.equal(soumissions, 1, 'compte=false : soumettreTentative jamais appelé (garde au point d\'appel, indépendante du verrou)');
    const mesure = lireMesureV2(st);
    assert.deepEqual(mesure.file, [{ ...EVENEMENT_S50_IT01, result: 0 }]);
    assert.deepEqual(Object.keys(mesure.verrous), ['[2026,50,"set_fonda_resolution-problemes_nI_02","it01"]']);
  });
});

// ═══ Entrée Devoirs faits (?fonda=1&page=df) ═══════════════════════════════════════════
// Page de la semaine pour le PC de la salle DF : niveau demandé à chaque élève ou binôme
// (jamais mémorisé), lots de Maths et de Français ; défis comptés (ctx=df, niveau du
// defi_id) ou, en jumelle &entrainement=1, paquets libres (rien n'est émis).
const lotsDfAttendus = (iso, matiere, cal = CALENDRIER_REEL) => {
  const sem = cal.semaines.find((x) => x.iso_week === iso);
  return sem.entrees.filter((e) => e.bande === BANDE_MILIEU && e.matiere === matiere && e.statut === 'publie' && PUBLIES_CAL.has(e.set_id));
};
const hrefRelatif = (a) => a.href.slice(a.href.indexOf('?'));

describe('?fonda=1&page=df — entrée Devoirs faits', () => {
  test('sans niveau : sélecteur 6e–3e vers page=df, rien écrit en localStorage', async () => {
    const ecritures = [];
    global.localStorage = { getItem: () => '4e', setItem: (k, v) => ecritures.push([k, v]) };
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=df' });
    delete global.localStorage;
    const boutons = tousParClasse(root, 'fonda-niveau-picker__bouton');
    assert.deepEqual(boutons.map((b) => b.textContent), ['6e', '5e', '4e', '3e'], 'le niveau mémorisé (4e) ne court-circuite pas le choix');
    assert.deepEqual(boutons.map(hrefRelatif), ['6e', '5e', '4e', '3e'].map((n) => `?fonda=1&page=df&niveau=${n}`));
    assert.ok(tousParTag(root, 'h2').some((h) => h.textContent === 'Devoirs faits — défis de la semaine'));
    assert.deepEqual(ecritures, []);
  });

  test('niveau 5e : un bloc Maths puis Français ; chaque lot = défi compté (defi_id 5e, ctx=df) ; bouton suivant + calendrier', async () => {
    const ecritures = [];
    global.localStorage = { getItem: () => null, setItem: (k, v) => ecritures.push([k, v]) };
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=df&niveau=5e' });
    delete global.localStorage;
    assert.deepEqual(ecritures, [], 'PC partagé : rien mémorisé');
    const blocs = tousParClasse(root, 'fonda-df-matiere');
    assert.deepEqual(blocs.map((b) => b.children[0].textContent), ['Mathématiques', 'Français']);
    ['maths', 'français'].forEach((matiere, i) => {
      const attendus = lotsDfAttendus(REF.S45.iso, matiere);
      const lots = tousParClasse(blocs[i], 'fonda-df-lot');
      assert.equal(lots.length, attendus.length, matiere);
      lots.forEach((a, k) => {
        const e = attendus.find((x) => hrefRelatif(a).includes(`_${slugDe(x.notion_id)}_${x.palier}&`)) || attendus[k];
        assert.equal(hrefRelatif(a), `?fonda=1&defi=defi_2026-w${REF.S45.iso}_5e_${slugDe(e.notion_id)}_${e.palier}&ctx=df`);
      });
      if (attendus.length === 0) assert.match(texteDe(blocs[i]), /Pas de défi de/);
    });
    const suivant = tousParClasse(root, 'fonda-df-suivant');
    assert.equal(suivant.length, 1);
    assert.equal(suivant[0].textContent, 'Élève ou binôme suivant');
    assert.equal(hrefRelatif(suivant[0]), '?fonda=1&page=df');
    assert.ok(tousParTag(root, 'a').some((a) => hrefRelatif(a) === '?fonda=1&page=calendrier&bande=c4-milieu&retour=df&niveau=5e'), 'lien calendrier avec retour');
    assert.equal(tousParClasse(root, 'fonda-df-mode').length, 0, 'page comptée : pas de logo entraînement');
  });

  test('scénario MIXTE : lot de Maths lié, Français sans lot -> « Pas de défi de Français cette semaine. »', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=df&niveau=4e', calendrier: CALENDRIER_MIXTE });
    const blocs = tousParClasse(root, 'fonda-df-matiere');
    const maths = tousParClasse(blocs[0], 'fonda-df-lot');
    assert.equal(maths.length, 1);
    assert.equal(hrefRelatif(maths[0]), `?fonda=1&defi=defi_2026-w${REF.S45.iso}_4e_grandeurs-mesures_nI&ctx=df`);
    assert.equal(tousParClasse(blocs[1], 'fonda-df-lot').length, 0);
    assert.equal(tousParClasse(blocs[1], 'fonda-df-vide')[0].textContent, 'Pas de défi de Français cette semaine.');
  });

  test('jumelle &entrainement=1 : même page, logo « Entraînement — non compté », lots en paquet libre (page=carte, df=niveau)', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=df&niveau=4e&entrainement=1', calendrier: CALENDRIER_MIXTE });
    assert.equal(tousParClasse(root, 'fonda-df-mode')[0].textContent, 'Entraînement — non compté');
    const lot = tousParClasse(root, 'fonda-df-lot')[0];
    assert.equal(hrefRelatif(lot), '?fonda=1&page=carte&set=set_fonda_grandeurs-mesures_nI_02&df=4e');
    assert.ok(!/defi=|ctx=/.test(lot.href), 'aucun lien compté en entraînement');
    assert.equal(hrefRelatif(tousParClasse(root, 'fonda-df-suivant')[0]), '?fonda=1&page=df&entrainement=1');
    assert.ok(tousParTag(root, 'a').some((a) => hrefRelatif(a) === '?fonda=1&page=calendrier&bande=c4-milieu&retour=df&niveau=4e&entrainement=1'));
    const choix = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=df&entrainement=1' });
    assert.ok(tousParClasse(choix, 'fonda-niveau-picker__bouton').every((b) => /&entrainement=1$/.test(b.href)));
  });

  test('aucun lot pour le niveau : message, et toujours « Élève ou binôme suivant »', async () => {
    const vide = JSON.parse(JSON.stringify(CALENDRIER_REEL));
    vide.semaines.forEach((x) => { x.entrees = x.entrees.filter((e) => e.bande !== 'c3'); });
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=df&niveau=6e', calendrier: vide });
    assert.match(texteDe(root), /Pas de défi programmé cette semaine pour ce niveau\./);
    assert.equal(tousParClasse(root, 'fonda-df-suivant').length, 1);
  });

  test('vueDf (pure) : pendant les vacances, les lots de la reprise', () => {
    const exp = obtenirExportsBootstrap();
    global.window.FondaLiens = require('../engine/liens.js');
    const vue = exp.vueDf({ calendrier: CALENDRIER_MIXTE, catalogue: CATALOGUE, referentiel: REFERENTIEL, niveau: '5e', maintenant: new Date('2026-10-27T10:00:00') });
    assert.equal(vue.reprise, true);
    assert.equal(vue.semaine.isoWeek, REF.S45.iso);
    assert.deepEqual(vue.matieres.map((m) => [m.matiere, m.lots.length]), [['maths', 1], ['français', 0]]);
    assert.equal(vue.matieres[0].lots[0].defiId, `defi_2026-w${REF.S45.iso}_5e_grandeurs-mesures_nI`);
  });

  test('calendrier ouvert depuis l\'entrée : bouton retour vers page=df (niveau et mode conservés)', async () => {
    const root = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier&bande=c4-milieu&retour=df&niveau=5e&entrainement=1' });
    const retour = tousParTag(root, 'a').find((a) => a.textContent === '← Retour aux défis de la semaine');
    assert.ok(retour);
    assert.equal(hrefRelatif(retour), '?fonda=1&page=df&niveau=5e&entrainement=1');
    const normal = await demarrerLe(REF.S45.jour, { search: '?fonda=1&page=calendrier' });
    assert.ok(tousParTag(normal, 'a').some((a) => a.textContent === '← Notions de la semaine'), 'hors DF : inchangé');
  });
});

describe('défi ouvert depuis l\'entrée DF (ctx=df)', () => {
  test('compté : ctx df, niveau du defi_id même si un autre niveau est mémorisé (PC partagé)', async () => {
    const st = creerStockage({ box_fonda_niveau: '4e' });
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: `${LIEN_S50}&ctx=df`, calendrier: CALENDRIER_REEL });
      assert.equal(tousParClasse(root, 'fonda-df-badge__niveau')[0].textContent, 'Niveau 5e');
      const haut = tousParTag(root, 'a').find((a) => a.textContent === '← Défis de la semaine');
      assert.equal(hrefRelatif(haut), '?fonda=1&page=df&niveau=5e');
      await repondre(root, '5,70');
    });
    assert.deepEqual(lireMesureV2(st).file, [{ ...EVENEMENT_S50_IT01, ctx: 'df', niveau: '5e' }]);
  });

  test('fin du lot : « Retour aux défis de la semaine » (même niveau) et « Élève ou binôme suivant »', async () => {
    const st = creerStockage();
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: `${LIEN_S50}&ctx=df`, calendrier: CALENDRIER_REEL });
      const n = require(`../data/lots/${SET_S50}.json`).cartes.length;
      for (let i = 0; i < n; i += 1) {
        await repondre(root, 'x');
        const suiv = trouverBoutonParTexte(root, 'Carte suivante');
        if (suiv.style.display !== '') await repondre(root, 'x');
        trouverBoutonParTexte(root, 'Carte suivante').__click();
        await attendreTicks();
      }
      assert.match(texteDe(root), /Paquet terminé/);
      const liens = tousParTag(root, 'a');
      assert.equal(hrefRelatif(liens.find((a) => a.textContent === '← Retour aux défis de la semaine')), '?fonda=1&page=df&niveau=5e');
      assert.equal(hrefRelatif(liens.find((a) => a.textContent === 'Élève ou binôme suivant')), '?fonda=1&page=df');
    });
  });

  test('hors DF : règle D2 inchangée (niveau mémorisé prioritaire), aucune navigation DF', async () => {
    const st = creerStockage({ box_fonda_niveau: '4e' });
    await avecStockage(st, async () => {
      const root = await demarrerBootstrap({ search: LIEN_S50, calendrier: CALENDRIER_REEL });
      assert.equal(tousParClasse(root, 'fonda-df-badge').length, 0);
      await repondre(root, '5,70');
    });
    assert.equal(lireMesureV2(st).file[0].niveau, '4e');
  });

  test('paquet libre ouvert depuis la jumelle (df=4e) : logo entraînement, retour vers page=df&entrainement=1, pas d\'index', async () => {
    const root = await demarrerBootstrap({ search: `?fonda=1&page=carte&set=${SET_S50}&df=4e` });
    assert.equal(tousParClasse(root, 'fonda-df-badge__mode')[0].textContent, 'Entraînement — non compté');
    const haut = tousParTag(root, 'a').find((a) => a.textContent === '← Défis de la semaine');
    assert.equal(hrefRelatif(haut), '?fonda=1&page=df&niveau=4e&entrainement=1');
    assert.ok(!tousParTag(root, 'a').some((a) => a.textContent === '← Toutes les notions'));
  });
});
