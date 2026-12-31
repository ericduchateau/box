// Moteur A, module 5 — composition du menu de la semaine cible (fonction PURE, déterministe).
// Contrat : fonda/engine/menu.test.js (figé le 2026-12-04) ; docs/SPEC-moteur-a.md §5 bis.
// Entrées de CONFIANCE (sorties des modules 2, 3 et 4, referentiel.json curé, calendar.json et
// catalogue-fonda.json validés en amont) : fail-fast, TypeError sur toute forme inattendue.
// Zéro dépendance, aucune horloge : les dates sont calculées en arithmétique entière.
// Pas de mémoire propre : le calendrier est la mémoire du service passé.
// Phase 2 « lots 6e » (décision d'Éric, 2026-12-31, SPEC §5 bis) : la notion et le palier restent
// communs à toutes les bandes ; le LOT est choisi par bande selon publics.json (facultatif ici :
// absent -> règle antérieure ; la coquille moteur-a.js l'exige et le valide en amont).

'use strict';

const { refusPourBande } = require('./publics.js');

const INTERVALLE_ACQUISE = 8;
const PERIODES_PLANCHER = 2;

const PALIERS = ['nI', 'nF'];
const MATIERES = ['français', 'maths'];
// Rangs de sévérité (Map : aucune clé héritée, « toString » n'est pas une couleur).
const COULEURS = new Map([['gris', 0], ['vert', 1], ['ambre', 2], ['rouge', 3]]);
const DIAGNOSTICS = new Map([['vert', 1], ['ambre', 2], ['rouge', 3]]);
const SOURCES = new Set(['stats_cartes', 'priorite_initiale']);
const STATUTS = new Set(['publie', 'planifie']);
const ECHELLE = new Set([1, 2, 4, 6, 8]);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function objet(x) { return x !== null && typeof x === 'object'; }
function chaine(x) { return typeof x === 'string' && x.length > 0; }
function tableau(x, contexte) { if (!Array.isArray(x)) throw new TypeError(`${contexte} : tableau attendu`); return x; }

// --- Dates civiles sans objet Date (aucune horloge) : jours depuis 1970-01-01 -------------
function joursDepuisCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const ere = Math.floor(y / 400);
  const ae = y - ere * 400;
  const jda = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const jde = ae * 365 + Math.floor(ae / 4) - Math.floor(ae / 100) + jda;
  return ere * 146097 + jde - 719468;
}
function civilDepuisJours(z) {
  z += 719468;
  const ere = Math.floor(z / 146097);
  const jde = z - ere * 146097;
  const ae = Math.floor((jde - Math.floor(jde / 1460) + Math.floor(jde / 36524) - Math.floor(jde / 146096)) / 365);
  const jda = jde - (365 * ae + Math.floor(ae / 4) - Math.floor(ae / 100));
  const mp = Math.floor((5 * jda + 2) / 153);
  const d = jda - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [ae + ere * 400 + (m <= 2 ? 1 : 0), m, d];
}
const deux = (n) => String(n).padStart(2, '0');
function texte(j) { const [y, m, d] = civilDepuisJours(j); return `${y}-${deux(m)}-${deux(d)}`; }
function lireDate(x, contexte) {
  const r = typeof x === 'string' ? DATE.exec(x) : null;
  const j = r ? joursDepuisCivil(Number(r[1]), Number(r[2]), Number(r[3])) : NaN;
  if (!r || texte(j) !== x) throw new TypeError(`${contexte} : date invalide`);
  return j;
}
const lundi = (j) => ((j % 7) + 7 + 3) % 7 === 0; // 1970-01-01 = jeudi
function semaineIso(j) {
  const jeudi = j + 3; // j est un lundi
  const annee = civilDepuisJours(jeudi)[0];
  return Math.floor((jeudi - joursDepuisCivil(annee, 1, 1)) / 7) + 1;
}

function lireCle(x, contexte) {
  if (!objet(x)) throw new TypeError(`${contexte} : élément non objet`);
  if (!chaine(x.notion_id)) throw new TypeError(`${contexte} : notion_id invalide`);
  if (!PALIERS.includes(x.palier)) throw new TypeError(`${contexte} : palier invalide pour ${x.notion_id}`);
  return [x.notion_id, x.palier];
}
function indexer(liste, contexte, lireValeur) {
  const index = new Map();
  for (const x of liste) {
    const [n, p] = lireCle(x, contexte);
    const v = lireValeur(x);
    if (!index.has(n)) index.set(n, new Map());
    if (index.get(n).has(p)) throw new TypeError(`${contexte} : (${n}, ${p}) en double`);
    index.get(n).set(p, v);
  }
  return index;
}
function lire(index, n, p) { const m = index.get(n); return m ? m.get(p) : undefined; }

function lireReferentiel(referentiel) {
  const notions = tableau(objet(referentiel) ? referentiel.notions : undefined, 'referentiel.notions');
  const index = new Map();
  for (const n of notions) {
    if (!objet(n) || !chaine(n.id)) throw new TypeError('referentiel.notions : notion sans id');
    if (index.has(n.id)) throw new TypeError(`referentiel.notions : notion ${n.id} en double`);
    const { paliers } = n;
    let valides = Array.isArray(paliers) && paliers.length > 0;
    for (let i = 0; valides && i < paliers.length; i += 1) valides = Object.prototype.hasOwnProperty.call(paliers, i) && PALIERS.includes(paliers[i]);
    if (!valides || new Set(paliers).size !== paliers.length) throw new TypeError(`referentiel.notions : paliers invalides pour ${n.id}`);
    if (!MATIERES.includes(n.matiere)) throw new TypeError(`referentiel.notions : matiere invalide pour ${n.id}`);
    if (!paliers.includes(n.palier_amorce)) throw new TypeError(`referentiel.notions : palier_amorce invalide pour ${n.id}`);
    if (n.priorite_initiale !== undefined && !DIAGNOSTICS.has(n.priorite_initiale)) throw new TypeError(`referentiel.notions : priorite_initiale invalide pour ${n.id}`);
    // Paliers de la notion dans l'ordre pédagogique, à partir du palier d'amorce.
    const suite = PALIERS.filter((p) => paliers.includes(p));
    index.set(n.id, { matiere: n.matiere, suite: suite.slice(suite.indexOf(n.palier_amorce)), paliers: new Set(paliers), diagnostic: DIAGNOSTICS.get(n.priorite_initiale) || 0 });
  }
  return index;
}

// Sortie d'un module amont : exactement un élément par (notion, palier) du référentiel.
function lireAmont(entree, champ, contexte, notions, lireValeur) {
  const liste = tableau(objet(entree) ? entree[champ] : undefined, `${contexte}.${champ}`);
  const index = indexer(liste, contexte, lireValeur);
  for (const [n, parPalier] of index) {
    for (const p of parPalier.keys()) if (!notions.has(n) || !notions.get(n).paliers.has(p)) throw new TypeError(`${contexte} : (${n}, ${p}) hors référentiel`);
  }
  for (const [n, { paliers }] of notions) for (const p of paliers) if (lire(index, n, p) === undefined) throw new TypeError(`${contexte} : (${n}, ${p}) manquant`);
  return index;
}

function lireCalendrier(calendrier, notions) {
  const periodesBrutes = tableau(objet(calendrier) ? calendrier.periodes : undefined, 'calendrier.periodes');
  const periodes = [];
  const parId = new Map();
  for (const x of periodesBrutes) {
    if (!objet(x) || !chaine(x.id)) throw new TypeError('calendrier.periodes : période sans id');
    if (parId.has(x.id)) throw new TypeError(`calendrier.periodes : ${x.id} en double`);
    const du = lireDate(x.du, `calendrier.periodes ${x.id}`);
    const au = lireDate(x.au, `calendrier.periodes ${x.id}`);
    // Une période commence un lundi et finit un vendredi : une semaine cible (du, du + 4) n'en déborde jamais.
    if (!lundi(du) || au < du || (au - du) % 7 !== 4) throw new TypeError(`calendrier.periodes : bornes invalides pour ${x.id}`);
    if (!objet(x.bandes) || Array.isArray(x.bandes)) throw new TypeError(`calendrier.periodes : bandes invalides pour ${x.id}`);
    if (periodes.length && du <= periodes[periodes.length - 1].au) throw new TypeError('calendrier.periodes : non triées ou chevauchantes');
    const p = { id: x.id, du, au, bandes: Object.keys(x.bandes).sort(cmp), rang: periodes.length };
    periodes.push(p);
    parId.set(x.id, p);
  }
  if (periodes.length === 0) throw new TypeError('calendrier.periodes : vide');
  const semainesBrutes = tableau(calendrier.semaines, 'calendrier.semaines');
  const semaines = [];
  let horsReferentiel = 0;
  for (const s of semainesBrutes) {
    if (!objet(s)) throw new TypeError('calendrier.semaines : élément non objet');
    const du = lireDate(s.du, 'calendrier.semaines');
    const periode = parId.get(s.periode_id);
    if (!lundi(du) || !periode || du < periode.du || du > periode.au) throw new TypeError(`calendrier.semaines : semaine ${s.du} hors de sa période`);
    if (semaines.length && du <= semaines[semaines.length - 1].du) throw new TypeError('calendrier.semaines : non triées ou en double');
    const servies = [];
    for (const e of tableau(s.entrees, `calendrier.semaines ${s.du}.entrees`)) {
      const [n, p] = lireCle(e, 'calendrier.entrees');
      if (!STATUTS.has(e.statut)) throw new TypeError(`calendrier.entrees : statut invalide pour ${n}`);
      if (e.statut === 'publie' && !chaine(e.set_id)) throw new TypeError(`calendrier.entrees : set_id manquant pour ${n}`);
      if (!notions.has(n) || !notions.get(n).paliers.has(p)) { horsReferentiel += 1; continue; }
      if (e.statut === 'publie') servies.push({ notion_id: n, palier: p, set_id: e.set_id });
    }
    semaines.push({ du, periode, servies });
  }
  return { periodes, semaines, horsReferentiel };
}

// publics.json (validé en amont par la coquille) : seule la forme lue est contrôlée.
function lirePublics(publics) {
  if (publics === undefined) return null;
  const dict = (x) => objet(x) && !Array.isArray(x);
  if (!dict(publics) || !dict(publics.reserves) || !dict(publics.exclus)) throw new TypeError('publics : reserves et exclus (objets) attendus');
  for (const [k, v] of [...Object.entries(publics.reserves), ...Object.entries(publics.exclus)]) {
    if (!Array.isArray(v) || !v.every(chaine)) throw new TypeError(`publics : liste de chaînes attendue pour ${k}`);
  }
  return publics;
}

// Lot d'une entrée retenue pour une bande : lots refusés à la bande écartés, lots réservés à la
// bande préférés, puis reprise d'un lot de la dernière semaine servie s'il reste dans ce choix,
// sinon le plus grand par unités de code ; null si aucun lot n'est admissible.
function lotPourBande(x, bande, publics) {
  if (publics === null) return x.set_id;
  const admissibles = [...x.lots].filter((s) => refusPourBande(s, bande, publics) === null);
  const reserves = admissibles.filter((s) => Object.prototype.hasOwnProperty.call(publics.reserves, s) && publics.reserves[s].includes(bande));
  const choix = reserves.length ? reserves : admissibles;
  const repris = x.precedents.filter((s) => choix.includes(s));
  return (repris.length ? repris : choix).sort(cmp).pop() || null;
}

function lireCatalogue(catalogue, notions) {
  const lots = tableau(objet(catalogue) ? catalogue.lots : undefined, 'catalogue.lots');
  const vus = new Set();
  const index = new Map();
  let horsReferentiel = 0;
  for (const l of lots) {
    const [n, p] = lireCle(l, 'catalogue.lots');
    if (!chaine(l.set_id)) throw new TypeError(`catalogue.lots : set_id invalide pour ${n}`);
    if (vus.has(l.set_id)) throw new TypeError(`catalogue.lots : ${l.set_id} en double`);
    vus.add(l.set_id);
    if (!notions.has(n) || !notions.get(n).paliers.has(p)) { horsReferentiel += 1; continue; }
    if (!index.has(n)) index.set(n, new Map());
    if (!index.get(n).has(p)) index.get(n).set(p, new Set());
    index.get(n).get(p).add(l.set_id);
  }
  return { index, horsReferentiel };
}

// Semaine cible : lundi suivant la dernière semaine du calendrier, sautant les vacances
// (lundi hors de toute période -> début de la période suivante) ; calendrier vide -> début de
// la première période ; au-delà de la dernière période -> null.
function semaineCible(periodes, semaines) {
  let j = semaines.length ? semaines[semaines.length - 1].du + 7 : periodes[0].du;
  for (const p of periodes) {
    if (j > p.au) continue;
    if (j < p.du) j = p.du;
    return { du: j, periode: p };
  }
  return null;
}

// Semaines de classe (lundis compris dans une période) dans ]a, b].
function semainesDeClasse(periodes, a, b) {
  let n = 0;
  for (const p of periodes) for (let j = p.du; j <= p.au && j <= b; j += 7) if (j > a) n += 1;
  return n;
}
// Lundi de la k-ième semaine de classe après a.
function kiemeSemaineDeClasse(periodes, a, k) {
  for (const p of periodes) {
    for (let j = p.du; j <= p.au; j += 7) if (j > a && (k -= 1) === 0) return j;
  }
  return Infinity;
}

function composer({ frequences, promotions, couleurs, referentiel, calendrier, catalogue, publics: publicsBruts } = {}) {
  const notions = lireReferentiel(referentiel);
  const publics = lirePublics(publicsBruts);
  const intervalles = lireAmont(frequences, 'frequences', 'frequences', notions, (x) => {
    if (!ECHELLE.has(x.intervalle_semaines)) throw new TypeError(`frequences : intervalle invalide pour ${x.notion_id}`);
    return x.intervalle_semaines;
  });
  const jalons = lireAmont(promotions, 'paliers', 'promotions', notions, (x) => {
    if (typeof x.jalon !== 'boolean') throw new TypeError(`promotions : jalon non booléen pour ${x.notion_id}`);
    return x.jalon;
  });
  const parCouleur = lireAmont(couleurs, 'couleurs', 'couleurs', notions, (x) => {
    if (!COULEURS.has(x.couleur)) throw new TypeError(`couleurs : couleur invalide pour ${x.notion_id}`);
    if (!SOURCES.has(x.source)) throw new TypeError(`couleurs : source invalide pour ${x.notion_id}`);
    if (x.couleur === 'gris' && x.source === 'stats_cartes') throw new TypeError(`couleurs : gris statistique pour ${x.notion_id}`);
    return { valeur: x.couleur, source: x.source };
  });
  const periodeId = couleurs.periode_id;
  if (frequences.periode_id !== periodeId || promotions.periode_id !== periodeId) throw new TypeError('periode_id différent entre couleurs, fréquences et promotions');
  const { periodes, semaines, horsReferentiel: calHors } = lireCalendrier(calendrier, notions);
  const { index: lots, horsReferentiel: catHors } = lireCatalogue(catalogue, notions);

  const cible = semaineCible(periodes, semaines);
  const ignores = { calendrier_hors_referentiel: calHors, catalogue_hors_referentiel: catHors, non_retenus: [], sans_lot_bande: [] };
  if (!cible) return { periode_id: periodeId, semaine_cible: null, menu: [], candidats_trou: [], ignores };

  const candidats = new Map(MATIERES.map((m) => [m, []]));
  const candidatsTrou = [];
  for (const notionId of [...notions.keys()].sort(cmp)) {
    const n = notions.get(notionId);
    const courant = n.suite.find((p) => !lire(jalons, notionId, p));
    const acquise = courant === undefined;
    const palier = acquise ? n.suite[n.suite.length - 1] : courant;
    const intervalle = acquise ? INTERVALLE_ACQUISE : lire(intervalles, notionId, palier);
    let derniere = null;
    for (const s of semaines) if (s.servies.some((x) => x.notion_id === notionId && x.palier === palier)) derniere = s;
    const ecart = derniere ? semainesDeClasse(periodes, derniere.du, cible.du) : Infinity;
    if (ecart < intervalle) { ignores.non_retenus.push({ notion_id: notionId, palier, motif: 'pas_due' }); continue; }
    const setIds = lire(lots, notionId, palier);
    if (!setIds) {
      candidatsTrou.push({ notion_id: notionId, matiere: n.matiere, palier });
      ignores.non_retenus.push({ notion_id: notionId, palier, motif: 'sans_fiche' });
      continue;
    }
    const echeance = derniere ? kiemeSemaineDeClasse(periodes, derniere.du, intervalle) : -Infinity;
    const differees = new Set(semaines.filter((s) => s.du >= echeance && s.servies.length > 0).map((s) => s.periode.id));
    const precedents = derniere ? derniere.servies.filter((x) => x.notion_id === notionId && x.palier === palier && setIds.has(x.set_id)).map((x) => x.set_id) : [];
    const setId = [...(precedents.length ? precedents : setIds)].sort(cmp).pop();
    const c = lire(parCouleur, notionId, palier);
    // Clé de priorité, décroissante : plancher, non acquise, couleur, diagnostic, retard ; puis notion_id.
    candidats.get(n.matiere).push({
      notion_id: notionId, matiere: n.matiere, palier, difficulte: { valeur: c.valeur, source: c.source }, set_id: setId,
      lots: setIds, precedents,
      cle: [!acquise && differees.size >= PERIODES_PLANCHER ? 1 : 0, acquise ? 0 : 1, COULEURS.get(c.valeur), n.diagnostic, ecart - intervalle],
    });
  }

  const retenues = [];
  for (const m of MATIERES) {
    const liste = candidats.get(m).sort((a, b) => {
      for (let i = 0; i < a.cle.length; i += 1) if (a.cle[i] !== b.cle[i]) return a.cle[i] > b.cle[i] ? -1 : 1; // décroissant
      return cmp(a.notion_id, b.notion_id);
    });
    liste.forEach((x, i) => {
      if (i === 0 && cible.periode.bandes.length > 0) retenues.push(x);
      else ignores.non_retenus.push({ notion_id: x.notion_id, palier: x.palier, motif: cible.periode.bandes.length === 0 ? 'aucune_bande' : 'priorite_perdue' });
    });
  }
  ignores.non_retenus.sort((a, b) => cmp(a.notion_id, b.notion_id));
  const menu = cible.periode.bandes.map((bande) => {
    const liste = [];
    for (const { cle, lots: _l, precedents: _p, ...x } of retenues) {
      const setId = lotPourBande({ ...x, lots: _l, precedents: _p }, bande, publics);
      if (setId === null) ignores.sans_lot_bande.push({ bande, notion_id: x.notion_id, palier: x.palier });
      else liste.push({ ...x, difficulte: { ...x.difficulte }, set_id: setId });
    }
    return { bande, entrees: liste };
  });
  ignores.sans_lot_bande.sort((a, b) => cmp(a.bande, b.bande) || cmp(a.notion_id, b.notion_id));
  return {
    periode_id: periodeId,
    semaine_cible: { du: texte(cible.du), au: texte(cible.du + 4), iso_week: semaineIso(cible.du), periode_id: cible.periode.id },
    menu,
    candidats_trou: candidatsTrou,
    ignores,
  };
}

module.exports = { composer, INTERVALLE_ACQUISE, PERIODES_PLANCHER };
