// Smoke-test — coquille d'E/S du Moteur A (fonda/scripts/moteur-a.js), module 7.
// Le cœur (fonda/engine/orchestration.js) a son propre contrat ; ici on vérifie seulement que la
// coquille lit, valide, écrit et commite comme annoncé (docs/SPEC-moteur-a.md §5 quater), sur une
// COPIE des données réelles dans un dossier temporaire. Zéro dépendance ; git requis pour --commit.
//
// Usage : node --test fonda/scripts/moteur-a.test.js

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { validerCalendrier } = require('./validate.js');

const SCRIPT = path.join(__dirname, 'moteur-a.js');
const DATA = path.join(__dirname, '..', 'data');
const ENTREES = ['referentiel.json', 'catalogue-fonda.json', 'calendar.json', 'publics.json'];
const SORTIES = ['calendar.json', 'coverage.json', 'dashboard.json', 'moteur-a-etat.json'];
// Git isolé de la configuration de la machine (signature, hooks, identité).
const ENV = {
  ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@invalid',
};

// Copie des entrées réelles ; calendrier tronqué après w49 pour qu'une semaine avec menu soit composée.
function dossier() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'moteur-a-'));
  for (const f of ENTREES) fs.copyFileSync(path.join(DATA, f), path.join(d, f));
  const cal = JSON.parse(fs.readFileSync(path.join(d, 'calendar.json'), 'utf8'));
  cal.semaines = cal.semaines.filter((s) => s.du <= '2026-11-30');
  fs.writeFileSync(path.join(d, 'calendar.json'), `${JSON.stringify(cal, null, 2)}\n`);
  const ev = Array.from({ length: 3 }, (_, i) => ({
    ts: '2026-12-01T10:00:00Z', niveau: '5e', defi_id: 'defi_2026-w49_5e_comprendre-consigne_nI', notion_id: 'fr.comprendre-consigne', palier: 'nI',
    set_id: 'set_fonda_comprendre-consigne_nI_02', item_id: 'it01', result: i % 2, ctx: 'df', rang_local: 1, dt_jours: 0,
  }));
  fs.writeFileSync(path.join(d, 'evenements.json'), JSON.stringify(ev));
  return d;
}
const lancer = (d, ...args) => spawnSync(process.execPath, [SCRIPT, '--donnees', d, '--evenements', path.join(d, 'evenements.json'), ...args], { encoding: 'utf8', env: ENV });
const octets = (d) => SORTIES.map((f) => fs.readFileSync(path.join(d, f), 'utf8'));
const json = (d, f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));

describe('moteur-a.js — coquille d\'E/S (smoke-test)', () => {
  test('écrit les quatre sorties ; calendar.json valide et complété ; JSON indenté, fin de ligne finale', () => {
    const d = dossier();
    const r = lancer(d, '--aujourdhui', '2026-12-06');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 semaine\(s\) ajoutée\(s\)/);
    const ref = json(d, 'referentiel.json');
    const cal = json(d, 'calendar.json');
    assert.deepEqual(validerCalendrier(cal, { referentiel: ref, catalogue: json(d, 'catalogue-fonda.json'), publics: json(d, 'publics.json') }), { valide: true });
    assert.equal(cal.semaines.at(-1).du, '2026-12-07');
    assert.ok(cal.semaines.at(-1).entrees.length > 0);
    assert.equal(json(d, 'coverage.json').notions.length, ref.notions.length);
    assert.deepEqual(json(d, 'dashboard.json').agrege_etablissement.adoption, { n_profs: null, n_matieres: 1, n_jeux: null, n_revisions: 3 });
    assert.deepEqual(Object.keys(json(d, 'moteur-a-etat.json').annees), ['2026-2027']);
    for (const [i, s] of octets(d).entries()) assert.equal(s, `${JSON.stringify(JSON.parse(s), null, 2)}\n`, SORTIES[i]);
    assert.deepEqual(fs.readdirSync(d).filter((f) => f.endsWith('.tmp')), []); // aucun .tmp résiduel
  });

  test('rejeu à la même date : sorties identiques octet pour octet (après le point fixe de l\'état)', () => {
    const d = dossier();
    for (let i = 0; i < 2; i += 1) assert.equal(lancer(d, '--aujourdhui', '2026-12-06').status, 0);
    const avant = octets(d);
    assert.equal(lancer(d, '--aujourdhui', '2026-12-06').status, 0);
    assert.deepEqual(octets(d), avant);
  });

  test('calendar.json invalide en entrée : échec, rien n\'est écrit', () => {
    const d = dossier();
    const cal = json(d, 'calendar.json');
    cal.semaines.push({ ...cal.semaines[0] });
    fs.writeFileSync(path.join(d, 'calendar.json'), JSON.stringify(cal));
    const avant = fs.readdirSync(d).sort();
    const r = lancer(d, '--aujourdhui', '2026-12-06');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /calendar\.json invalide en entrée/);
    assert.deepEqual(fs.readdirSync(d).sort(), avant);
    assert.equal(fs.readFileSync(path.join(d, 'calendar.json'), 'utf8'), JSON.stringify(cal));
  });

  test('--donnees et --evenements relatifs (depuis le dossier parent) avec --commit : chemins résolus, commit réussi', () => {
    const d = dossier();
    const git = (...a) => execFileSync('git', ['-C', d, ...a], { encoding: 'utf8', env: ENV }).trim();
    git('init', '-q');
    git('add', '--', ...ENTREES);
    git('commit', '-q', '-m', 'entrées');
    const nom = path.basename(d);
    const r = spawnSync(process.execPath, [SCRIPT, '--donnees', nom, '--evenements', path.join(nom, 'evenements.json'), '--aujourdhui', '2026-12-06', '--commit'], { encoding: 'utf8', env: ENV, cwd: path.dirname(d) });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(git('rev-list', '--count', 'HEAD'), '2');
    assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').split('\n').sort(), [...SORTIES].sort());
  });

  test('publics.json absent : échec (fail-closed), rien n\'est écrit', () => {
    const d = dossier();
    fs.unlinkSync(path.join(d, 'publics.json'));
    const cal = fs.readFileSync(path.join(d, 'calendar.json'), 'utf8');
    const r = lancer(d, '--aujourdhui', '2026-12-06');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /publics\.json/);
    assert.equal(fs.readFileSync(path.join(d, 'calendar.json'), 'utf8'), cal);
    assert.deepEqual(SORTIES.filter((f) => f !== 'calendar.json' && fs.existsSync(path.join(d, f))), []);
  });

  test('phase 1 : un lot que le menu servirait à une bande qui l\'exclut fait échouer la passe, rien n\'est écrit', () => {
    const a = dossier();
    assert.equal(lancer(a, '--aujourdhui', '2026-12-06').status, 0);
    const ajoutee = json(a, 'calendar.json').semaines.at(-1);
    const servis = [...new Set(ajoutee.entrees.filter((e) => e.set_id).map((e) => e.set_id))];
    assert.ok(servis.length > 0);
    const b = dossier();
    const publics = json(b, 'publics.json');
    const bande = ajoutee.entrees.find((e) => e.set_id).bande;
    publics.exclus[bande] = servis;
    fs.writeFileSync(path.join(b, 'publics.json'), `${JSON.stringify(publics, null, 2)}\n`);
    const deja = json(b, 'calendar.json').semaines.some((s) => s.entrees.some((e) => e.bande === bande && servis.includes(e.set_id)));
    const cal = fs.readFileSync(path.join(b, 'calendar.json'), 'utf8');
    const r = lancer(b, '--aujourdhui', '2026-12-06');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, deja ? /calendar\.json invalide en entrée.*publics\.json/ : /calendar\.json produit invalide.*publics\.json/);
    assert.equal(fs.readFileSync(path.join(b, 'calendar.json'), 'utf8'), cal);
    assert.deepEqual(fs.readdirSync(b).filter((f) => f.endsWith('.tmp')), []);
  });

  test('arguments : --evenements obligatoire, argument inconnu refusé', () => {
    const d = dossier();
    assert.notEqual(spawnSync(process.execPath, [SCRIPT, '--donnees', d], { encoding: 'utf8' }).status, 0);
    assert.notEqual(lancer(d, '--pousser').status, 0);
  });

  test('--commit : un commit ne portant que les quatre sorties ; aucun commit si rien ne change', () => {
    const d = dossier();
    const git = (...a) => execFileSync('git', ['-C', d, ...a], { encoding: 'utf8', env: ENV }).trim();
    git('init', '-q');
    git('add', '--', ...ENTREES);
    git('commit', '-q', '-m', 'entrées');
    fs.writeFileSync(path.join(d, 'temoin-non-suivi.txt'), 'x');
    assert.equal(lancer(d, '--aujourdhui', '2026-12-06', '--commit').status, 0);
    assert.equal(git('rev-list', '--count', 'HEAD'), '2');
    assert.equal(git('log', '-1', '--format=%s'), 'Moteur A : passe du 2026-12-06');
    assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').split('\n').sort(), [...SORTIES].sort());
    assert.equal(lancer(d, '--aujourdhui', '2026-12-06', '--commit').status, 0); // point fixe de l'état
    const n = git('rev-list', '--count', 'HEAD');
    const r = lancer(d, '--aujourdhui', '2026-12-06', '--commit');
    assert.equal(r.status, 0);
    assert.doesNotMatch(r.stdout, /commitée/);
    assert.equal(git('rev-list', '--count', 'HEAD'), n);
    assert.equal(git('status', '--porcelain', '--', 'temoin-non-suivi.txt'), '?? temoin-non-suivi.txt');
  });
});
