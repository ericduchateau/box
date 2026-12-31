// Alerte « lots à générer » — décision d'Éric du 2026-12-31.
// Pour les périodes à venir (celle qui contient `aujourdhui`, ou la prochaine pendant les
// vacances, plus la suivante), liste chaque notion exploitable et chaque palier (à partir du
// palier d'amorce) pour lesquels une bande déclarée n'a AUCUN lot admissible au catalogue
// (publics.json : réservations et exclusions). Ce sont les lots à générer avant que le Moteur A
// n'ait à composer ces semaines. Une période sans bande (ex. P4 non activée) n'apporte rien.
//
// Fonction PURE, zéro horloge : `aujourdhui` (AAAA-MM-JJ) est fourni par l'appelant.

'use strict';

const { refusPourBande } = require('./publics.js');

const PALIERS = ['nI', 'nF'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function objet(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

/**
 * @returns {{ periodes: string[], bandes: string[], manques: Array<{notion_id, matiere, palier, bandes: string[]}> }}
 */
function manquesDeLots({ referentiel, catalogue, calendrier, publics, aujourdhui } = {}) {
  if (typeof aujourdhui !== 'string' || !DATE.test(aujourdhui)) throw new TypeError('aujourdhui : date AAAA-MM-JJ attendue');
  if (!objet(referentiel) || !Array.isArray(referentiel.notions)) throw new TypeError('referentiel.notions attendu');
  if (!objet(catalogue) || !Array.isArray(catalogue.lots)) throw new TypeError('catalogue.lots attendu');
  if (!objet(calendrier) || !Array.isArray(calendrier.periodes)) throw new TypeError('calendrier.periodes attendu');
  if (!objet(publics) || !objet(publics.reserves) || !objet(publics.exclus)) throw new TypeError('publics (reserves, exclus) attendu');

  const periodes = calendrier.periodes.slice().sort((a, b) => (a.du < b.du ? -1 : a.du > b.du ? 1 : 0));
  const i = periodes.findIndex((p) => aujourdhui <= p.au);
  const retenues = i < 0 ? [] : periodes.slice(i, i + 2);
  const bandes = [...new Set(retenues.flatMap((p) => (objet(p.bandes) ? Object.keys(p.bandes) : [])))].sort();

  const lots = new Map();
  for (const l of catalogue.lots) {
    const cle = `${l.notion_id}|${l.palier}`;
    if (!lots.has(cle)) lots.set(cle, []);
    lots.get(cle).push(l.set_id);
  }

  const manques = [];
  if (bandes.length) {
    for (const n of referentiel.notions) {
      if (n.exploitable_fonda === false || !Array.isArray(n.paliers)) continue;
      const suite = PALIERS.filter((p) => n.paliers.includes(p));
      const depart = suite.indexOf(n.palier_amorce);
      for (const palier of suite.slice(depart < 0 ? 0 : depart)) {
        const candidats = lots.get(`${n.id}|${palier}`) || [];
        const sans = bandes.filter((b) => !candidats.some((s) => refusPourBande(s, b, publics) === null));
        if (sans.length) manques.push({ notion_id: n.id, matiere: n.matiere, palier, bandes: sans });
      }
    }
  }
  manques.sort((a, b) => (a.notion_id < b.notion_id ? -1 : a.notion_id > b.notion_id ? 1 : PALIERS.indexOf(a.palier) - PALIERS.indexOf(b.palier)));
  return { periodes: retenues.map((p) => p.id), bandes, manques };
}

/** Corps Markdown du ticket (déterministe : pas de date, pour ne notifier que sur changement). */
function corpsTicket({ periodes, bandes, manques }) {
  const lignes = [
    '<!-- alerte-lots-a-generer : corps produit par fonda/scripts/alerte-lots.js, ne pas modifier à la main -->',
    `Périodes examinées : ${periodes.join(', ') || 'aucune'} — bandes déclarées : ${bandes.join(', ') || 'aucune'}.`,
    '',
    'Notions exploitables sans aucun lot admissible (publics.json) pour une bande. À générer avant que le Moteur A ne compose ces semaines ; sinon la bande ne reçoit rien dans la matière cette semaine-là.',
    '',
    '| Notion | Matière | Palier | Bandes sans lot |',
    '|---|---|---|---|',
    ...manques.map((m) => `| ${m.notion_id} | ${m.matiere} | ${m.palier} | ${m.bandes.join(', ')} |`),
    '',
    'Ce ticket est tenu à jour par le cron Moteur A (dimanche soir) et se ferme seul quand plus rien ne manque.',
  ];
  return `${lignes.join('\n')}\n`;
}

module.exports = { manquesDeLots, corpsTicket };
