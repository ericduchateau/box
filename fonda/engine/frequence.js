// Moteur A, module 3 — fréquence par (notion, palier) (fonction PURE, déterministe).
// Contrat : fonda/engine/frequence.test.js (figé le 2026-12-04) ; docs/SPEC-moteur-a.md §3 ter.
// Entrées de CONFIANCE (sorties des modules 1 et 2, referentiel.json curé, sortie précédente de
// ce module) : fail-fast, TypeError sur toute forme inattendue. Zéro dépendance, aucune horloge.

'use strict';

const ECHELLE = Object.freeze([1, 2, 4, 6, 8]);

const PALIERS = ['nI', 'nF'];
const COULEURS = new Set(['gris', 'vert', 'ambre', 'rouge']);
const SOURCES = new Set(['stats_cartes', 'priorite_initiale']);
const OCCURRENCE = /^\d{4}-w\d{2}$/;

// Comparaison par UNITÉS DE CODE (opérateur <), jamais localeCompare.
function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

function objet(x) { return x !== null && typeof x === 'object'; }
function chaine(x) { return typeof x === 'string' && x.length > 0; }
function surEchelle(x) { return typeof x === 'number' && ECHELLE.includes(x); }

// Valide (notion_id, palier) d'un élément ; renvoie la clé de ses Map imbriquées.
function lireCle(x, contexte) {
  if (!objet(x)) throw new TypeError(`${contexte} : élément non objet`);
  if (!chaine(x.notion_id)) throw new TypeError(`${contexte} : notion_id invalide`);
  if (!PALIERS.includes(x.palier)) throw new TypeError(`${contexte} : palier invalide pour ${x.notion_id}`);
  return [x.notion_id, x.palier];
}

// Index Map imbriquées notion_id -> palier -> valeur ; un doublon lève.
function indexer(liste, contexte, lireValeur) {
  const index = new Map();
  for (const x of liste) {
    const [notionId, palier] = lireCle(x, contexte);
    const valeur = lireValeur(x);
    if (!index.has(notionId)) index.set(notionId, new Map());
    const parPalier = index.get(notionId);
    if (parPalier.has(palier)) throw new TypeError(`${contexte} : (${notionId}, ${palier}) en double`);
    parPalier.set(palier, valeur);
  }
  return index;
}

function lire(index, notionId, palier) {
  const parPalier = index.get(notionId);
  return parPalier ? parPalier.get(palier) : undefined;
}

// Référentiel : Map notion_id -> { base, paliers }.
function lireReferentiel(referentiel) {
  const notions = objet(referentiel) ? referentiel.notions : undefined;
  if (!Array.isArray(notions)) throw new TypeError('referentiel.notions : tableau attendu');
  const index = new Map();
  for (const n of notions) {
    if (!objet(n) || !chaine(n.id)) throw new TypeError('referentiel.notions : notion sans id');
    if (index.has(n.id)) throw new TypeError(`referentiel.notions : notion ${n.id} en double`);
    const { paliers } = n;
    let valides = Array.isArray(paliers) && paliers.length > 0;
    for (let i = 0; valides && i < paliers.length; i += 1) {
      valides = Object.prototype.hasOwnProperty.call(paliers, i) && PALIERS.includes(paliers[i]);
    }
    if (!valides || new Set(paliers).size !== paliers.length) throw new TypeError(`referentiel.notions : paliers invalides pour ${n.id}`);
    if (!surEchelle(n.frequence_base_semaines)) throw new TypeError(`referentiel.notions : frequence_base_semaines hors échelle pour ${n.id}`);
    index.set(n.id, { base: n.frequence_base_semaines, paliers: new Set(paliers) });
  }
  return index;
}

function dansReferentiel(notions, notionId, palier) {
  const n = notions.get(notionId);
  return Boolean(n) && n.paliers.has(palier);
}

// Une marche PAR POSITION sur l'échelle, depuis l'intervalle courant.
function marche(intervalle, couleur, base) {
  const i = ECHELLE.indexOf(intervalle);
  if (couleur === 'rouge') return ECHELLE[Math.max(i - 1, 0)];
  if (couleur === 'vert') return ECHELLE[Math.min(i + 1, ECHELLE.length - 1)];
  const b = ECHELLE.indexOf(base); // ambre : une marche vers la base
  return ECHELLE[i + Math.sign(b - i)];
}

function mouvement(couleur, avant, apres) {
  if (apres === avant) return 'stable';
  if (couleur === 'ambre') return 'rappel';
  return apres < avant ? 'resserre' : 'desserre';
}

function frequencer({ couleurs, agregation, referentiel, etat_precedent: etat } = {}) {
  const notions = lireReferentiel(referentiel);

  // Couleurs (module 2) : une par (notion, palier) du référentiel, exactement.
  const listeCouleurs = objet(couleurs) ? couleurs.couleurs : undefined;
  if (!Array.isArray(listeCouleurs)) throw new TypeError('couleurs.couleurs : tableau attendu');
  const parCouleur = indexer(listeCouleurs, 'couleurs', (x) => {
    if (!COULEURS.has(x.couleur)) throw new TypeError(`couleurs : couleur invalide pour ${x.notion_id}`);
    if (!SOURCES.has(x.source)) throw new TypeError(`couleurs : source invalide pour ${x.notion_id}`);
    if (x.couleur === 'gris' && x.source === 'stats_cartes') throw new TypeError(`couleurs : gris statistique pour ${x.notion_id}`);
    return { couleur: x.couleur, source: x.source };
  });
  for (const [notionId, parPalier] of parCouleur) {
    for (const palier of parPalier.keys()) {
      if (!dansReferentiel(notions, notionId, palier)) throw new TypeError(`couleurs : (${notionId}, ${palier}) hors référentiel`);
    }
  }

  // Agrégation (module 1) : occurrence courante par (notion, palier) ; hors référentiel compté.
  const entrees = objet(agregation) ? agregation.entrees : undefined;
  if (!Array.isArray(entrees)) throw new TypeError('agregation.entrees : tableau attendu');
  if (agregation.periode_id !== couleurs.periode_id) throw new TypeError('periode_id différent entre couleurs et agrégation');
  const parOccurrence = indexer(entrees, 'agregation.entrees', (x) => {
    const courante = objet(x.delta) ? x.delta.courante : undefined;
    if (!objet(courante) || typeof courante.occurrence !== 'string' || !OCCURRENCE.test(courante.occurrence)) {
      throw new TypeError(`agregation.entrees : occurrence invalide pour ${x.notion_id}`);
    }
    return courante.occurrence;
  });
  let horsReferentiel = 0;
  for (const [notionId, parPalier] of parOccurrence) {
    for (const palier of parPalier.keys()) if (!dansReferentiel(notions, notionId, palier)) horsReferentiel += 1;
  }

  // État précédent (sortie complète de ce module) ; hors référentiel compté.
  let parEtat = new Map();
  let etatHorsReferentiel = 0;
  if (etat !== null && etat !== undefined) {
    if (!objet(etat) || !Array.isArray(etat.frequences)) throw new TypeError('etat_precedent.frequences : tableau attendu');
    parEtat = indexer(etat.frequences, 'etat_precedent.frequences', (x) => {
      if (!surEchelle(x.intervalle_semaines)) throw new TypeError(`etat_precedent : intervalle hors échelle pour ${x.notion_id}`);
      const occ = x.occurrence_prise_en_compte;
      if (!(occ === null || (typeof occ === 'string' && OCCURRENCE.test(occ)))) throw new TypeError(`etat_precedent : occurrence invalide pour ${x.notion_id}`);
      return { intervalle: x.intervalle_semaines, occurrence: occ };
    });
    for (const [notionId, parPalier] of parEtat) {
      for (const palier of parPalier.keys()) if (!dansReferentiel(notions, notionId, palier)) etatHorsReferentiel += 1;
    }
  }

  const frequences = [];
  for (const notionId of [...notions.keys()].sort(cmp)) {
    const { base, paliers } = notions.get(notionId);
    for (const palier of PALIERS) {
      if (!paliers.has(palier)) continue;
      const c = lire(parCouleur, notionId, palier);
      if (!c) throw new TypeError(`couleurs : (${notionId}, ${palier}) manquant`);
      const occ = lire(parOccurrence, notionId, palier);
      if (c.source === 'stats_cartes' && occ === undefined) throw new TypeError(`agregation : (${notionId}, ${palier}) coloré par les statistiques sans entrée`);
      const prec = lire(parEtat, notionId, palier);
      const avant = prec ? prec.intervalle : base;
      const prise = prec ? prec.occurrence : null;
      const nouvelle = c.source === 'stats_cartes' && (prise === null || occ > prise);
      if (!nouvelle) {
        frequences.push({ notion_id: notionId, palier, intervalle_semaines: avant, mouvement: prec ? 'stable' : 'initial', occurrence_prise_en_compte: prise });
        continue;
      }
      const apres = marche(avant, c.couleur, base);
      frequences.push({ notion_id: notionId, palier, intervalle_semaines: apres, mouvement: mouvement(c.couleur, avant, apres), occurrence_prise_en_compte: occ });
    }
  }

  return {
    periode_id: couleurs.periode_id,
    frequences,
    ignores: { hors_referentiel: horsReferentiel, etat_hors_referentiel: etatHorsReferentiel },
  };
}

module.exports = { frequencer, ECHELLE };
