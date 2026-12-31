#!/usr/bin/env node
// Moteur A, module 7 — coquille d'E/S MINCE autour du cœur pur (fonda/engine/orchestration.js).
// Lit les entrées, valide calendar.json avant et après, appelle orchestrer, écrit les quatre
// sorties, commite sur demande. Seule lecture d'horloge du Moteur A : la date civile de Paris.
// Smoke-test : fonda/scripts/moteur-a.test.js. Le cron (GitHub Action) et le branchement de la
// source d'événements relèvent de la mise en service, pas de ce module.
//
// Usage : node fonda/scripts/moteur-a.js --evenements <fichier.json> [--donnees <dossier>]
//                                        [--aujourdhui AAAA-MM-JJ] [--commit]

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { orchestrer } = require('../engine/orchestration.js');
const { validerCalendrier } = require('./validate.js');

const SORTIES = [['calendar', 'calendar.json'], ['coverage', 'coverage.json'], ['dashboard', 'dashboard.json'], ['etat_suivant', 'moteur-a-etat.json']];

function aujourdhuiParis() {
  const c = {};
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', numberingSystem: 'latn' });
  for (const p of format.formatToParts(new Date())) c[p.type] = p.value;
  return `${c.year}-${c.month}-${c.day}`;
}

function lireArgs(argv) {
  const o = { donnees: path.join(__dirname, '..', 'data'), commit: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--commit') o.commit = true;
    else if (['--evenements', '--donnees', '--aujourdhui'].includes(a) && i + 1 < argv.length) o[a.slice(2)] = argv[(i += 1)];
    else throw new Error(`argument inconnu ou incomplet : ${a}`);
  }
  if (!o.evenements) throw new Error('--evenements <fichier.json> obligatoire');
  // Chemins absolus dès la lecture des arguments : git est lancé avec -C <dossier>.
  o.donnees = path.resolve(o.donnees);
  o.evenements = path.resolve(o.evenements);
  return o;
}

const lireJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function commiter(dossier, fichiers, aujourdhui) {
  const git = (args) => execFileSync('git', ['-C', dossier, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  git(['add', '--', ...fichiers]);
  try {
    git(['diff', '--cached', '--quiet', '--', ...fichiers]);
    return false;
  } catch (e) {
    if (e.status !== 1) throw e;
  }
  git(['commit', '-m', `Moteur A : passe du ${aujourdhui}`, '--', ...fichiers]);
  return true;
}

function principal(argv) {
  const o = lireArgs(argv);
  const lire = (nom) => lireJson(path.join(o.donnees, nom));
  const referentiel = lire('referentiel.json');
  const catalogue = lire('catalogue-fonda.json');
  const calendrier = lire('calendar.json');
  const publics = lire('publics.json'); // obligatoire : absent ou invalide -> arrêt (fail-closed)
  const cheminEtat = path.join(o.donnees, 'moteur-a-etat.json');
  const etat = fs.existsSync(cheminEtat) ? lireJson(cheminEtat) : null;
  const evenements = lireJson(o.evenements);
  const aujourdhui = o.aujourdhui || aujourdhuiParis();

  const avant = validerCalendrier(calendrier, { referentiel, catalogue, publics });
  if (!avant.valide) throw new Error(`calendar.json invalide en entrée : ${avant.erreurs.join(' ; ')}`);
  const sorties = orchestrer({ evenements, calendrier, referentiel, catalogue, etat, aujourdhui, publics });
  // Le menu choisit le lot par bande selon publics.json (phase 2, SPEC §5 bis) ; filet : un lot
  // servi à une bande qui l'exclut ou hors de sa réservation fait échouer la passe ICI, sans rien écrire.
  const apres = validerCalendrier(sorties.calendar, { referentiel, catalogue, publics });
  if (!apres.valide) throw new Error(`calendar.json produit invalide : ${apres.erreurs.join(' ; ')}`);

  // Les quatre sorties sont préparées à côté (nom .tmp propre à cette exécution), puis renommées.
  // Une erreur pendant la préparation n'écrase rien. Les quatre renommages ne forment PAS une
  // transaction : la transaction, c'est le commit (--commit, ou la CI qui ne commite qu'en cas de
  // succès). Exclure deux exécutions simultanées relève du cron (hors module 7).
  const fichiers = SORTIES.map(([, nom]) => path.join(o.donnees, nom));
  const tmp = (f) => `${f}.${process.pid}.tmp`;
  try {
    SORTIES.forEach(([cle], i) => fs.writeFileSync(tmp(fichiers[i]), `${JSON.stringify(sorties[cle], null, 2)}\n`));
  } catch (e) {
    for (const f of fichiers) fs.rmSync(tmp(f), { force: true });
    throw e;
  }
  for (const f of fichiers) fs.renameSync(tmp(f), f);
  const commite = o.commit ? commiter(o.donnees, fichiers, aujourdhui) : false;
  return { aujourdhui, semaines_ajoutees: sorties.calendar.semaines.length - calendrier.semaines.length, commite };
}

if (require.main === module) {
  try {
    const r = principal(process.argv.slice(2));
    console.log(`Moteur A, passe du ${r.aujourdhui} : ${r.semaines_ajoutees} semaine(s) ajoutée(s)${r.commite ? ', commitée' : ''}.`);
  } catch (e) {
    console.error(`Moteur A : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { principal };
