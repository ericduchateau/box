// Smoke-test de fonda/scripts/alerte-lots.js (coquille d'E/S de l'alerte « lots à générer »).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'alerte-lots.js');
const DONNEES = path.join(__dirname, '..', 'data');

function dossierTemp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'alerte-lots-')); }

test('données du dépôt : écrit le corps et affiche un entier', () => {
  const d = dossierTemp();
  const corps = path.join(d, 'corps.md');
  const sortie = execFileSync(process.execPath, [SCRIPT, '--corps', corps, '--aujourdhui', '2026-12-31'], { encoding: 'utf8' });
  assert.match(sortie, /^\d+\n$/);
  assert.match(fs.readFileSync(corps, 'utf8'), /Périodes examinées : P3, P4/);
});

test('données réduites : un manque compté et tabulé', () => {
  const d = dossierTemp();
  for (const f of ['referentiel.json', 'calendar.json', 'publics.json']) fs.copyFileSync(path.join(DONNEES, f), path.join(d, f));
  const catalogue = JSON.parse(fs.readFileSync(path.join(DONNEES, 'catalogue-fonda.json'), 'utf8'));
  const ref = JSON.parse(fs.readFileSync(path.join(DONNEES, 'referentiel.json'), 'utf8'));
  const cible = ref.notions.find((n) => n.exploitable_fonda !== false && n.palier_amorce === 'nI');
  catalogue.lots = catalogue.lots.filter((l) => !(l.notion_id === cible.id && l.palier === 'nI'));
  fs.writeFileSync(path.join(d, 'catalogue-fonda.json'), JSON.stringify(catalogue));
  const corps = path.join(d, 'corps.md');
  const sortie = execFileSync(process.execPath, [SCRIPT, '--corps', corps, '--donnees', d, '--aujourdhui', '2026-12-31'], { encoding: 'utf8' });
  assert.ok(Number(sortie) >= 1);
  assert.ok(fs.readFileSync(corps, 'utf8').includes(`| ${cible.id} | ${cible.matiere} | nI |`));
});

test('argument manquant ou date invalide : code 1', () => {
  assert.equal(spawnSync(process.execPath, [SCRIPT]).status, 1);
  const corps = path.join(dossierTemp(), 'c.md');
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--corps', corps, '--aujourdhui', 'demain']).status, 1);
});
