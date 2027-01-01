// Temple (décor du défi) : fonctions pures. Le rendu canvas + matter.js se vérifie à l'œil
// (aperçu navigateur) ; ici, la géométrie, l'ordre de remplissage, le symbole et le tremblement.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const T = require('./temple.js');

test('5 places : mêmes abscisses et même ordre que la maquette validée', () => {
  assert.deepEqual(T.emplacements(5), [160, 280, 400, 520, 640]);
  assert.deepEqual(T.ordreRemplissage(5), [2, 1, 3, 0, 4]);
});

test('3 à 6 places : centrées, dans le stylobate, remplies du centre vers l\'extérieur', () => {
  for (let n = 3; n <= 6; n++) {
    const xs = T.emplacements(n);
    assert.equal(xs.length, n);
    assert.equal((xs[0] + xs[n - 1]) / 2, 400, `places ${n} non centrées`);
    assert.ok(xs[0] - 36 >= 96 && xs[n - 1] + 36 <= 704, `places ${n} hors du stylobate`);
    const ordre = T.ordreRemplissage(n);
    assert.deepEqual([...ordre].sort((a, b) => a - b), xs.map((_, i) => i), 'chaque place une seule fois');
    const dist = ordre.map((i) => Math.abs(i - (n - 1) / 2));
    dist.forEach((d, k) => { if (k) assert.ok(d >= dist[k - 1], `ordre ${n} pas du centre vers l'extérieur`); });
  }
  assert.deepEqual(T.ordreRemplissage(6), [2, 3, 1, 4, 0, 5]);
});

test('nombre de places hors bornes : ramené entre 3 et 6 (un lot de 1 ou 9 cartes ne casse rien)', () => {
  assert.equal(T.emplacements(1).length, 3);
  assert.equal(T.emplacements(9).length, 6);
  assert.equal(T.emplacements(undefined).length, 5);
});

test('symbole du fronton lu dans notion_id : ! en français, π sinon', () => {
  assert.equal(T.symbole('fr.lexique').texte, '!');
  assert.equal(T.symbole('maths.proportionnalite').texte, 'π');
  assert.equal(T.symbole(undefined).texte, 'π');
});

test('tremblement : nul sans impact, borné, plus fort pour le fronton', () => {
  assert.equal(T.amplitude(0, 'colonne'), 0);
  assert.equal(T.amplitude(NaN, 'fronton'), 0);
  for (const v of [0.5, 5, 50, 500]) {
    assert.ok(T.amplitude(v, 'colonne') <= 6 && T.amplitude(v, 'colonne') >= 2);
    assert.ok(T.amplitude(v, 'fronton') <= 14 && T.amplitude(v, 'fronton') >= 5);
    assert.ok(T.amplitude(v, 'fronton') >= T.amplitude(v, 'colonne'));
  }
});

test('sans navigateur ni matter.js : creer() rend null, jamais d\'exception', () => {
  assert.equal(T.creer(null), null);
  assert.equal(T.creer({}), null);
});
