#!/usr/bin/env node
// Alerte « lots à générer » (décision d'Éric du 2026-12-31) — coquille d'E/S mince autour de
// fonda/engine/alerte-lots.js. Lit les données, écrit le corps Markdown du ticket dans --corps,
// affiche le nombre de manques sur la sortie standard (un entier seul). Code 0 sauf entrée
// invalide. Appelée par le cron .github/workflows/moteur-a.yml, qui ouvre, met à jour ou ferme
// le ticket GitHub « lots-a-generer ». Lecture d'horloge : date civile de Paris uniquement.
//
// Usage : node fonda/scripts/alerte-lots.js --corps <fichier.md> [--donnees <dossier>]
//                                           [--aujourdhui AAAA-MM-JJ]

'use strict';

const fs = require('fs');
const path = require('path');
const { manquesDeLots, corpsTicket } = require('../engine/alerte-lots.js');

function aujourdhuiParis() {
  const c = {};
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', numberingSystem: 'latn' });
  for (const p of format.formatToParts(new Date())) c[p.type] = p.value;
  return `${c.year}-${c.month}-${c.day}`;
}

function lireArgs(argv) {
  const o = { donnees: path.join(__dirname, '..', 'data') };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (['--corps', '--donnees', '--aujourdhui'].includes(a) && i + 1 < argv.length) o[a.slice(2)] = argv[(i += 1)];
    else throw new Error(`argument inconnu ou incomplet : ${a}`);
  }
  if (!o.corps) throw new Error('--corps <fichier.md> obligatoire');
  return o;
}

function principal(argv) {
  const o = lireArgs(argv);
  const lire = (nom) => JSON.parse(fs.readFileSync(path.join(o.donnees, nom), 'utf8'));
  const r = manquesDeLots({
    referentiel: lire('referentiel.json'),
    catalogue: lire('catalogue-fonda.json'),
    calendrier: lire('calendar.json'),
    publics: lire('publics.json'),
    aujourdhui: o.aujourdhui || aujourdhuiParis(),
  });
  fs.writeFileSync(o.corps, corpsTicket(r));
  return r.manques.length;
}

if (require.main === module) {
  try {
    console.log(String(principal(process.argv.slice(2))));
  } catch (e) {
    console.error(`Alerte lots : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { principal };
