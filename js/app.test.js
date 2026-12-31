// Suite de tests — démarrage du mode FONDA depuis BOX (js/app.js::initFonda / init).
// Relecture Codex PR #2 v2, #1 : le délai et le retour BOX doivent exister EN AMONT
// de bootstrap.js, qui peut ne jamais charger. Tests de COMPORTEMENT (exécution réelle
// de App.initFonda() sur un DOM factice, horloge pilotée), pas de recherche de chaîne.
//
// Usage : node --test js/app.test.js

'use strict';

const { test, describe, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

function element(tag) {
  return {
    tagName: tag, id: '', className: '', href: '', src: '', rel: '', dataset: {},
    children: [], _text: '',
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; },
    set textContent(v) { this._text = v; this.children = []; },
    append(...n) { this.children.push(...n); },
    appendChild(n) { this.children.push(n); return n; },
  };
}

let scripts;
let body;

beforeEach(() => {
  scripts = [];
  body = element('body');
  const head = element('head');
  head.appendChild = (n) => { if (n.tagName === 'script') scripts.push(n); head.children.push(n); return n; };
  global.document = { body, head, createElement: element, addEventListener() {}, getElementById: () => null };
  global.window = { location: { pathname: '/box/index.html', search: '?fonda=1&page=niveau' } };
  mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
  mock.timers.reset();
  delete global.document;
  delete global.window;
});

function chargerApp() {
  delete require.cache[require.resolve('./app.js')];
  return require('./app.js');
}

const racine = () => body.children.find((c) => c.id === 'fondaRoot');
const lienRetour = () => racine().children.find((c) => c.textContent === '← Retour à BOX');

describe('App.initFonda — bootstrap.js qui ne charge jamais / échoue', () => {
  test('« Chargement… » ET lien « Retour à BOX » présents IMMÉDIATEMENT, avant toute réponse du script', () => {
    chargerApp().initFonda();
    assert.ok(racine(), '#fondaRoot absent');
    assert.match(racine().textContent, /Chargement…/);
    assert.ok(lienRetour(), 'lien retour absent pendant l\'attente');
    assert.equal(lienRetour().href, '/box/index.html');
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, 'fonda/page/bootstrap.js?v=11');
  });

  test('requête pendante (ni onload ni onerror) : message d\'indisponibilité au délai, lien retour toujours là', () => {
    const App = chargerApp();
    App.initFonda();
    mock.timers.tick(App.DELAI_BOOTSTRAP_MS - 1);
    assert.match(racine().textContent, /Chargement…/);
    mock.timers.tick(1);
    assert.match(racine().textContent, /indisponible/);
    assert.ok(lienRetour());
  });

  test('erreur réseau (onerror) : message immédiat', () => {
    chargerApp().initFonda();
    scripts[0].onerror();
    assert.match(racine().textContent, /indisponible/);
    assert.ok(lienRetour());
  });

  test('erreur d\'évaluation (onload SANS signal de prise en charge) : message immédiat', () => {
    chargerApp().initFonda();
    scripts[0].onload();
    assert.match(racine().textContent, /indisponible/);
  });

  test('bootstrap.js a pris la main (signal posé) : ni onload ni le délai n\'écrasent son rendu', () => {
    const App = chargerApp();
    App.initFonda();
    window.FondaBootstrapActif = true;
    scripts[0].onload();
    mock.timers.tick(App.DELAI_BOOTSTRAP_MS);
    assert.doesNotMatch(racine().textContent, /indisponible/);
  });
});

describe('BOX clair (sans ?fonda=1) : aucun chargement FONDA', () => {
  test('App.init() sans le flag : zéro <script>, zéro #fondaRoot, thème inchangé', () => {
    window.location.search = '';
    const App = chargerApp();
    App.initKeyboard = () => {};
    App.initTouch = () => {};
    App.loadCatalogue = () => {};
    document.getElementById = () => null;
    App.init();
    assert.equal(scripts.length, 0);
    assert.equal(racine(), undefined);
    assert.equal(body.dataset.theme, undefined);
  });
});

// --- Isolation de l'écran BOX de suppression en mode FONDA (feat/box-fonda-isolation)

describe('écran de suppression : jamais rendu en mode FONDA, inchangé en BOX clair', () => {
  function ecrans() {
    const els = {};
    for (const nom of ['Menu', 'Review', 'Done', 'Delete', 'Error']) els[nom] = { style: { display: 'none' } };
    document.getElementById = (id) => (id.startsWith('screen') ? els[id.slice(6)] : null);
    return els;
  }

  test('?fonda=1&action=delete : mode FONDA lancé, screenDelete jamais affiché', () => {
    window.location.search = '?fonda=1&action=delete';
    const els = ecrans();
    const App = chargerApp();
    App.init();
    assert.equal(body.dataset.theme, 'fonda');
    assert.equal(els.Delete.style.display, 'none');
    assert.ok(racine(), 'FONDA doit avoir démarré');
  });

  test('thème FONDA : showScreen(\'delete\') (lien du footer, appel direct) ne fait rien, aucun écran masqué ni affiché', () => {
    const els = ecrans();
    els.Menu.style.display = 'block';
    const App = chargerApp();
    body.dataset.theme = 'fonda';
    App.showScreen('delete');
    assert.equal(els.Delete.style.display, 'none');
    assert.equal(els.Menu.style.display, 'block', 'rien d\'autre ne doit bouger');
  });

  test('BOX clair : ?action=delete affiche screenDelete (route admin normale inchangée)', () => {
    window.location.search = '?action=delete';
    const els = ecrans();
    const App = chargerApp();
    App.init();
    assert.equal(els.Delete.style.display, 'block');
  });

  test('BOX clair : showScreen(\'delete\') (lien « Administration ») affiche screenDelete et masque les autres', () => {
    const els = ecrans();
    els.Menu.style.display = 'block';
    const App = chargerApp();
    App.showScreen('delete');
    assert.equal(els.Delete.style.display, 'block');
    assert.equal(els.Menu.style.display, 'none');
  });
});

describe('switch BOX -> FONDA (goFonda) : atterrit sur l\'accueil « Notions de la semaine »', () => {
  afterEach(() => { delete global.localStorage; });

  test('sans niveau mémorisé : ?fonda=1 (l\'accueil affiche d\'abord le sélecteur)', () => {
    global.localStorage = { getItem: () => null };
    chargerApp().goFonda();
    assert.equal(window.location.href, '/box/index.html?fonda=1');
  });

  test('niveau mémorisé : ?fonda=1&niveau=… (plus page=niveau)', () => {
    global.localStorage = { getItem: () => '5e' };
    chargerApp().goFonda();
    assert.equal(window.location.href, '/box/index.html?fonda=1&niveau=5e');
  });

  test('localStorage indisponible : repli sans exception', () => {
    global.localStorage = { getItem() { throw new Error('indisponible'); } };
    chargerApp().goFonda();
    assert.equal(window.location.href, '/box/index.html?fonda=1');
  });
});

// --- Filtres de l'accueil BOX : valeurs normalisées à l'affichage (audit design 31/12/2026)

describe('accueil BOX : facettes normalisées, tri, couleurs', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  let App;
  beforeEach(() => {
    const src = fs.readFileSync(path.join(__dirname, 'config.js'), 'utf8');
    global.BOX_CONFIG = new Function(`${src}\nreturn BOX_CONFIG;`)();
    App = chargerApp();
  });
  afterEach(() => { delete global.BOX_CONFIG; });

  const set = (id, matiere, niveau, prof_nom, date_creation) => ({ id, matiere, niveau, prof_nom, date_creation });

  test('niveaux : « 3ème » -> 3e, combinaisons éclatées et triées, valeur inconnue gardée', () => {
    assert.deepEqual(App.niveauxDe('3ème'), ['3e']);
    assert.deepEqual(App.niveauxDe('4ème, 3ème'), ['4e', '3e']);
    assert.deepEqual(App.niveauxDe('3e, 5e, 4e'), ['5e', '4e', '3e']);
    assert.deepEqual(App.niveauxDe('Fondamentaux — Initial (accessible)'), ['Fondamentaux — Initial (accessible)']);
    assert.deepEqual(App.niveauxDe(''), []);
  });

  test('matières et profs : variantes regroupées sous le libellé le plus fréquent', () => {
    App.catalogue = { sets: [
      set('a', 'Mathématiques', '3ème', 'Liagre Estelle', '2026-01-01'),
      set('b', 'Mathématiques', '3e', 'Liagre Estelle', '2026-01-02'),
      set('c', 'Mathematiques', '5e, 4e', 'Liagre', '2026-01-03'),
      set('d', 'Français', '6ème', 'DELVILLE F', '2026-01-04'),
      set('e', 'Français', '6ème', 'delville', '2026-01-05'),
      set('f', 'Français', '6ème', 'DELVILLE F', '2026-01-06'),
      set('g', 'Anglais', '4e', 'Moiroux', '2026-01-07'),
      set('h', 'Anglais', '4e', 'Juliana DUPONTEL', '2026-01-08'),
      set('i', 'Anglais', '4e', 'DUPONTEL Juliana', '2026-01-09'),
      set('j', 'Anglais', '4e', 'DUPONTEL Juliana', '2026-01-10'),
    ] };
    const f = (i) => App.facettesDe(App.catalogue.sets[i]);
    assert.equal(f(2).matiere, 'Mathématiques');
    assert.equal(f(2).prof, 'Liagre Estelle');
    assert.equal(f(4).prof, 'DELVILLE F');
    assert.equal(f(6).prof, 'Moiroux', 'un prof sans mot commun reste à part');
    assert.equal(f(7).prof, 'DUPONTEL Juliana');
  });

  test('applyFilters : filtre sur la valeur normalisée, du plus récent au plus ancien', () => {
    App.catalogue = { sets: [
      set('ancien', 'Mathématiques', '3ème', 'Wattez', '2026-03-22'),
      set('recent', 'Mathematiques', '4ème, 3ème', 'wattez', '2026-12-04'),
      set('milieu', 'Français', '5e', 'Leblanc', '2026-06-10'),
    ] };
    App.activeFilters = { matiere: null, niveau: null, prof: null };
    App._updateFilterCount = () => {};
    App.renderGrid = () => {};
    App.applyFilters();
    assert.deepEqual(App.filteredSets.map((s) => s.id), ['recent', 'milieu', 'ancien']);
    App.activeFilters = { matiere: 'Mathématiques', niveau: '3e', prof: 'Wattez' };
    App.applyFilters();
    assert.deepEqual(App.filteredSets.map((s) => s.id), ['recent', 'ancien']);
  });

  test('couleur de matière trouvée sans tenir compte des accents', () => {
    assert.equal(App.couleurMatiere('Mathématiques'), BOX_CONFIG.MATIERES.Mathematiques);
    assert.equal(App.couleurMatiere('CDM 2026'), BOX_CONFIG.MATIERES.Autre);
  });
});

describe('mode FONDA : #fondaRoot inséré AVANT le pied de page', () => {
  test('pied de page présent : ordre du DOM = ordre visuel', () => {
    const pied = element('footer');
    body.appendChild(pied);
    document.querySelector = (sel) => (sel === 'body > .footer' ? pied : null);
    body.insertBefore = (n, ref) => { body.children.splice(body.children.indexOf(ref), 0, n); return n; };
    chargerApp().initFonda();
    assert.equal(body.children.indexOf(racine()), 0);
    assert.equal(body.children.indexOf(pied), 1);
  });
});
