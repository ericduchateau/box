// Moteur A, module 7 — orchestration et assemblage des sorties (fonction PURE, déterministe).
// Contrat : fonda/engine/orchestration.test.js (figé le 2026-12-05) ; docs/SPEC-moteur-a.md §5 quater.
// Seule horloge : `aujourdhui` (date de Paris "AAAA-MM-JJ"), injecté par la coquille d'E/S
// (fonda/scripts/moteur-a.js), qui lit, valide, écrit et commite. Ici : aucune I/O.
// Chaîne : agreger -> colorer -> (frequencer, promouvoir) -> composer -> detecterTrous.
// L'état avance par dimanches depuis son horloge ; le calendrier, d'après sa semaine de référence.

'use strict';

const { agreger } = require('./agregation.js');
const { colorer } = require('./couleur.js');
const { frequencer } = require('./frequence.js');
const { promouvoir } = require('./promotion.js');
const { composer } = require('./menu.js');
const { detecterTrous } = require('./trou.js');

const VERSION_ETAT = 1;
const PALIERS = ['nI', 'nF'];
const SEVERITE = new Map([['gris', 0], ['vert', 1], ['ambre', 2], ['rouge', 3]]);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ANNEE_SCOLAIRE = /^\d{4}-\d{4}$/;

function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function objet(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

// --- Dates civiles sans objet Date : jours depuis 1970-01-01 ---------------------------------
function joursDepuisCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const ere = Math.floor(y / 400);
  const ae = y - ere * 400;
  const jda = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  return ere * 146097 + ae * 365 + Math.floor(ae / 4) - Math.floor(ae / 100) + jda - 719468;
}
function texte(z0) {
  const z = z0 + 719468;
  const ere = Math.floor(z / 146097);
  const jde = z - ere * 146097;
  const ae = Math.floor((jde - Math.floor(jde / 1460) + Math.floor(jde / 36524) - Math.floor(jde / 146096)) / 365);
  const jda = jde - (365 * ae + Math.floor(ae / 4) - Math.floor(ae / 100));
  const mp = Math.floor((5 * jda + 2) / 153);
  const d = jda - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const deux = (n) => String(n).padStart(2, '0');
  return `${ae + ere * 400 + (m <= 2 ? 1 : 0)}-${deux(m)}-${deux(d)}`;
}
function jour(x, contexte) {
  const r = typeof x === 'string' ? DATE.exec(x) : null;
  const j = r ? joursDepuisCivil(Number(r[1]), Number(r[2]), Number(r[3])) : NaN;
  if (!r || texte(j) !== x) throw new TypeError(`${contexte} : date "AAAA-MM-JJ" valide attendue`);
  return j;
}

// --- État : { version, annees: { "AAAA-AAAA": { horloge, frequence, promotion, trou } } } -------
function lireEtat(etat, annee, aujourdhui) {
  if (etat === null || etat === undefined) return { autres: [], courant: null };
  if (!objet(etat) || etat.version !== VERSION_ETAT || !objet(etat.annees)) throw new TypeError(`etat : { version: ${VERSION_ETAT}, annees: {} } attendu`);
  const autres = [];
  let courant = null;
  for (const [cle, valeur] of Object.entries(etat.annees)) {
    if (!ANNEE_SCOLAIRE.test(cle)) throw new TypeError(`etat.annees : clé "${cle}" invalide`);
    if (cle === annee) {
      if (!objet(valeur)) throw new TypeError(`etat.annees.${annee} : objet attendu`);
      courant = valeur;
    } else autres.push([cle, JSON.parse(JSON.stringify(valeur))]);
  }
  if (courant !== null) {
    if (jour(courant.horloge, `etat.annees.${annee}.horloge`) > aujourdhui) throw new TypeError(`etat.annees.${annee}.horloge : postérieure à aujourdhui (passages dans le désordre)`);
    for (const k of ['frequence', 'promotion', 'trou']) if (!objet(courant[k])) throw new TypeError(`etat.annees.${annee}.${k} : objet attendu`);
  }
  return { autres, courant };
}

// --- Mesure : modules 1 à 4 à une horloge donnée, mémoires threadées --------------------------
function mesurer({ evenements, calendrier, referentiel, memoire, horloge }) {
  const agregation = agreger({ evenements, calendrier, aujourdhui: texte(horloge) });
  const couleurs = colorer({ agregation, referentiel });
  const frequence = frequencer({ couleurs, agregation, referentiel, etat_precedent: memoire && memoire.frequence });
  const promotion = promouvoir({ couleurs, agregation, referentiel, etat_precedent: memoire && memoire.promotion });
  return { agregation, couleurs, frequence, promotion };
}

function composerSur(m, referentiel, catalogue, calendrier, publics) {
  return composer({ frequences: m.frequence, promotions: m.promotion, couleurs: m.couleurs, referentiel, calendrier, catalogue, publics });
}

// Dimanches STRICTEMENT compris entre deux jours (1970-01-01 = jeudi : dimanche <=> j % 7 === 3).
function dimanchesEntre(a, b) {
  const liste = [];
  for (let d = a + 1 + ((((3 - (a + 1)) % 7) + 7) % 7); d < b; d += 7) liste.push(d);
  return liste;
}

// Continuité : chaque semaine (sauf la première, libre) est la cible que le module 5 aurait
// visée après la précédente — le lundi suivant, ou le début de la période suivante s'il tombe
// en vacances. Un calendrier troué ferait viser au module 5 une semaine passée : on refuse.
function verifierContinuite(calendrier) {
  const periodes = calendrier.periodes.map((p) => [jour(p.du, 'calendrier.periodes.du'), jour(p.au, 'calendrier.periodes.au')]).sort((a, b) => a[0] - b[0]);
  const semaines = calendrier.semaines.map((x) => jour(x && x.du, 'calendrier.semaines.du'));
  for (let i = 1; i < semaines.length; i += 1) {
    let attendu = semaines[i - 1] + 7;
    if (!periodes.some(([du, au]) => du <= attendu && attendu <= au)) {
      const suivante = periodes.find(([du]) => du > attendu);
      attendu = suivante ? suivante[0] : null;
    }
    if (semaines[i] !== attendu) throw new TypeError(`calendrier.semaines : la semaine du ${texte(semaines[i])} ne suit pas celle du ${texte(semaines[i - 1])} (attendue : ${attendu === null ? 'aucune' : texte(attendu)})`);
  }
}

function semaine(cible, entrees) {
  return { iso_week: cible.iso_week, du: cible.du, au: cible.au, periode_id: cible.periode_id, entrees };
}

function entreesDuMenu(menu) {
  const entrees = [];
  for (const { bande, entrees: liste } of menu) {
    for (const e of liste) {
      if (e.difficulte.valeur === 'gris') throw new TypeError(`menu : difficulté "gris" pour ${e.notion_id} (calendar.json n'accepte que rouge, ambre, vert)`);
      entrees.push({ notion_id: e.notion_id, matiere: e.matiere, palier: e.palier, bande, difficulte: { valeur: e.difficulte.valeur, source: e.difficulte.source }, statut: 'publie', set_id: e.set_id });
    }
  }
  return entrees;
}

// --- coverage.json ----------------------------------------------------------------------------
function couverture({ referentiel, catalogue, resultat, aujourdhui }) {
  const lots = new Map();
  for (const lot of catalogue.lots) {
    if (!Array.isArray(lot.item_ids)) throw new TypeError(`catalogue.lots : item_ids non tableau pour ${lot.set_id}`);
    if (!lots.has(lot.notion_id)) lots.set(lot.notion_id, []);
    lots.get(lot.notion_id).push(lot);
  }
  const cle = (x) => `${x.notion_id}|${x.palier}`;
  const couleurs = new Map(resultat.couleurs.couleurs.map((x) => [cle(x), x.couleur]));
  const jalons = new Map(resultat.memoire.promotion.paliers.map((x) => [cle(x), x.jalon]));
  const entrees = new Map(resultat.agregation.entrees.map((x) => [cle(x), x]));
  const enTrou = new Set(resultat.memoire.trou.trous.map((x) => x.notion_id));

  const notions = [...referentiel.notions].sort((a, b) => cmp(a.id, b.id)).map((n) => {
    const paliers = PALIERS.filter((p) => n.paliers.includes(p));
    const sesLots = lots.get(n.id) || [];
    const nFiches = sesLots.reduce((t, l) => t + l.item_ids.length, 0);
    let pire = null;
    let derniere = null;
    let reponses = 0;
    for (const p of paliers) {
      const c = couleurs.get(`${n.id}|${p}`);
      if (pire === null || SEVERITE.get(c) > SEVERITE.get(pire)) pire = c;
      const e = entrees.get(`${n.id}|${p}`);
      if (e) {
        reponses += e.n_reponses;
        if (derniere === null || e.delta.courante.occurrence > derniere) derniere = e.delta.courante.occurrence;
      }
    }
    const nJalons = paliers.filter((p) => jalons.get(`${n.id}|${p}`)).length;
    const statut = n.exploitable_fonda === false ? 'hors_format' : nJalons === paliers.length ? 'acquise' : nJalons > 0 ? 'promue' : 'en_cours';
    return {
      notion_id: n.id,
      a_des_fiches: sesLots.length > 0,
      n_fiches: nFiches,
      derniere_passation: derniere,
      couleur: enTrou.has(n.id) ? 'trou' : pire,
      statut,
      n_reponses_cumulees: reponses,
    };
  });
  return { version: 1, last_updated: aujourdhui, notions };
}

// --- dashboard.json ---------------------------------------------------------------------------
function tableauDeBord({ referentiel, resultat, aujourdhui }) {
  const entrees = new Map(resultat.agregation.entrees.map((x) => [`${x.notion_id}|${x.palier}`, x]));
  const matieres = new Set();
  let reponses = 0;
  const delta = [];
  for (const n of [...referentiel.notions].sort((a, b) => cmp(a.id, b.id))) {
    for (const p of PALIERS) {
      if (!n.paliers.includes(p)) continue;
      const e = entrees.get(`${n.id}|${p}`);
      if (e && e.n_reponses > 0) { matieres.add(n.matiere); reponses += e.n_reponses; }
      delta.push({
        notion_id: n.id,
        palier: p,
        occurrence_courante: e ? e.delta.courante.occurrence : null,
        occurrence_precedente: e && e.delta.precedente ? e.delta.precedente.occurrence : null,
        items_communs: e ? e.delta.items_communs : 0,
        delta: e ? e.delta.valeur : null,
      });
    }
  }
  return {
    version: 1,
    last_updated: aujourdhui,
    par_groupe: [],
    agrege_etablissement: {
      adoption: { n_profs: null, n_matieres: matieres.size, n_jeux: null, n_revisions: reponses },
      delta_par_notion: delta,
    },
  };
}

// publics (publics.json, facultatif ; exigé et validé par moteur-a.js) : lot choisi par bande (SPEC §5 bis).
function orchestrer({ evenements, calendrier, referentiel, catalogue, etat, aujourdhui, publics } = {}) {
  const auj = jour(aujourdhui, 'aujourdhui');
  if (!objet(calendrier) || typeof calendrier.annee_scolaire !== 'string' || !ANNEE_SCOLAIRE.test(calendrier.annee_scolaire)) throw new TypeError('calendrier.annee_scolaire : "AAAA-AAAA" attendu');
  if (!Array.isArray(calendrier.semaines) || !Array.isArray(calendrier.periodes) || calendrier.periodes.length === 0) throw new TypeError('calendrier : periodes (non vide) et semaines attendus');
  verifierContinuite(calendrier);
  const annee = calendrier.annee_scolaire;
  const { autres, courant } = lireEtat(etat, annee, auj);

  const entree = { evenements, calendrier, referentiel };

  // 1. ÉTAT (indépendant du calendrier) : la mesure rejoue chaque dimanche strictement compris
  // entre l'horloge de l'état (au premier passage : la veille de la première période) et
  // aujourdhui, comme l'auraient fait les crons hebdomadaires, puis une passe finale à aujourdhui.
  // Les verrous des modules 3, 4 et 6 rendent ces passes sans double comptage.
  const depart = courant ? jour(courant.horloge, 'etat.horloge') : Math.min(...calendrier.periodes.map((p) => jour(p.du, 'calendrier.periodes.du'))) - 1;
  let memoire = courant;
  for (const d of dimanchesEntre(depart, auj)) {
    const m = mesurer({ ...entree, memoire, horloge: d });
    const trou = detecterTrous({ candidats_trou: [], agregation: m.agregation, referentiel, etat_precedent: memoire && memoire.trou });
    memoire = { frequence: m.frequence, promotion: m.promotion, trou };
  }
  const m = mesurer({ ...entree, memoire, horloge: auj });

  // 2. CALENDRIER. Semaine de référence (déterminée par la date) : la première semaine qui finit
  // aujourdhui ou plus tard. Le module 5 ne voit que les semaines ANTÉRIEURES : première passe et
  // rejeu donnent le même menu et les mêmes trous.
  const cal = JSON.parse(JSON.stringify(calendrier));
  const iRef = cal.semaines.findIndex((s) => jour(s.au, 'calendrier.semaines.au') >= auj);
  let menu;
  if (iRef >= 0) {
    menu = composerSur(m, referentiel, catalogue, { ...cal, semaines: cal.semaines.slice(0, iRef) }, publics);
  } else {
    // Semaines entièrement passées (jamais servies) ajoutées sans entrée, puis la semaine jouable.
    menu = composerSur(m, referentiel, catalogue, cal, publics);
    while (menu.semaine_cible !== null && jour(menu.semaine_cible.au, 'semaine_cible.au') < auj) {
      cal.semaines.push(semaine(menu.semaine_cible, []));
      menu = composerSur(m, referentiel, catalogue, cal, publics);
    }
    if (menu.semaine_cible !== null) cal.semaines.push(semaine(menu.semaine_cible, entreesDuMenu(menu.menu)));
    if (cal.semaines.length > calendrier.semaines.length) cal.last_updated = aujourdhui;
  }
  const trou = detecterTrous({ candidats_trou: menu.candidats_trou, agregation: m.agregation, referentiel, etat_precedent: memoire && memoire.trou });
  const r = { agregation: m.agregation, couleurs: m.couleurs, memoire: { frequence: m.frequence, promotion: m.promotion, trou } };

  const annees = {};
  for (const [cle, valeur] of [...autres, [annee, { horloge: aujourdhui, ...r.memoire }]].sort((a, b) => cmp(a[0], b[0]))) annees[cle] = valeur;

  return {
    calendar: cal,
    coverage: couverture({ referentiel, catalogue, resultat: r, aujourdhui }),
    dashboard: tableauDeBord({ referentiel, resultat: r, aujourdhui }),
    etat_suivant: { version: VERSION_ETAT, annees },
  };
}

module.exports = { orchestrer, VERSION_ETAT };
