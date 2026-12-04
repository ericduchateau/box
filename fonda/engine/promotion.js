// Moteur A, module 4 — promotion nI -> nF / acquisition par (notion, palier) (fonction PURE, déterministe).
// Contrat : fonda/engine/promotion.test.js (figé le 2026-12-04) ; docs/SPEC-moteur-a.md §4 bis.
// Entrées de CONFIANCE (sorties des modules 1 et 2, referentiel.json curé, sortie précédente de
// ce module) : fail-fast, TypeError sur toute forme inattendue. Zéro dépendance, aucune horloge.
// Module parallèle au module 3 (frequence.js), même patron ; aucune dépendance à celui-ci.

'use strict';

const PASSES_JALON = 2;

const PALIERS = ['nI', 'nF'];
const COULEURS = new Set(['gris', 'vert', 'ambre', 'rouge']);
const SOURCES = new Set(['stats_cartes', 'priorite_initiale']);
const OCCURRENCE = /^\d{4}-w\d{2}$/;
const ETAT_INITIAL = Object.freeze({ passes: 0, jalon: false, occurrence: null });

// Comparaison par UNITÉS DE CODE (opérateur <), jamais localeCompare.
function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

function objet(x) { return x !== null && typeof x === 'object'; }
function chaine(x) { return typeof x === 'string' && x.length > 0; }
function occurrence(x) { return typeof x === 'string' && OCCURRENCE.test(x); }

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

// Référentiel : Map notion_id -> Set des paliers. Seuls id et paliers sont lus (donc contrôlés).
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
    index.set(n.id, new Set(paliers));
  }
  return index;
}

function compterHorsReferentiel(index, notions) {
  let n = 0;
  for (const [notionId, parPalier] of index) {
    const paliers = notions.get(notionId);
    for (const palier of parPalier.keys()) if (!paliers || !paliers.has(palier)) n += 1;
  }
  return n;
}

// Élément d'état : domaines, puis refus des états qu'aucune sortie de ce module ne produit.
function lireEtat(x) {
  const { passes_vertes: passes, jalon, occurrence_prise_en_compte: occ } = x;
  if (!(passes === 0 || passes === 1 || passes === 2)) throw new TypeError(`etat_precedent : passes_vertes invalide pour ${x.notion_id}`);
  if (typeof jalon !== 'boolean') throw new TypeError(`etat_precedent : jalon non booléen pour ${x.notion_id}`);
  if (!(occ === null || occurrence(occ))) throw new TypeError(`etat_precedent : occurrence invalide pour ${x.notion_id}`);
  if (passes === PASSES_JALON && !jalon) throw new TypeError(`etat_precedent : état impossible (${PASSES_JALON} passes sans jalon) pour ${x.notion_id}`);
  if ((passes > 0 || jalon) && occ === null) throw new TypeError(`etat_precedent : état impossible (passe ou jalon sans occurrence) pour ${x.notion_id}`);
  return { passes, jalon, occurrence: occ };
}

function promouvoir({ couleurs, agregation, referentiel, etat_precedent: etat } = {}) {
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
  if (compterHorsReferentiel(parCouleur, notions) > 0) throw new TypeError('couleurs : (notion, palier) hors référentiel');

  // Agrégation (module 1) : occurrence courante par (notion, palier) ; hors référentiel compté.
  const entrees = objet(agregation) ? agregation.entrees : undefined;
  if (!Array.isArray(entrees)) throw new TypeError('agregation.entrees : tableau attendu');
  if (agregation.periode_id !== couleurs.periode_id) throw new TypeError('periode_id différent entre couleurs et agrégation');
  const parOccurrence = indexer(entrees, 'agregation.entrees', (x) => {
    const courante = objet(x.delta) ? x.delta.courante : undefined;
    if (!objet(courante) || !occurrence(courante.occurrence)) throw new TypeError(`agregation.entrees : occurrence invalide pour ${x.notion_id}`);
    return courante.occurrence;
  });
  const horsReferentiel = compterHorsReferentiel(parOccurrence, notions);

  // État précédent (sortie complète de ce module) ; hors référentiel compté.
  let parEtat = new Map();
  if (etat !== null && etat !== undefined) {
    if (!objet(etat) || !Array.isArray(etat.paliers)) throw new TypeError('etat_precedent.paliers : tableau attendu');
    parEtat = indexer(etat.paliers, 'etat_precedent.paliers', lireEtat);
  }
  const etatHorsReferentiel = compterHorsReferentiel(parEtat, notions);

  const paliers = [];
  for (const notionId of [...notions.keys()].sort(cmp)) {
    const paliersNotion = notions.get(notionId);
    for (const palier of PALIERS) {
      if (!paliersNotion.has(palier)) continue;
      const c = lire(parCouleur, notionId, palier);
      if (!c) throw new TypeError(`couleurs : (${notionId}, ${palier}) manquant`);
      const occ = lire(parOccurrence, notionId, palier);
      if (c.source === 'stats_cartes' && occ === undefined) throw new TypeError(`agregation : (${notionId}, ${palier}) coloré par les statistiques sans entrée`);
      const prec = lire(parEtat, notionId, palier) || ETAT_INITIAL;
      const nouvelle = c.source === 'stats_cartes' && (prec.occurrence === null || occ > prec.occurrence);
      if (!nouvelle) {
        paliers.push({ notion_id: notionId, palier, passes_vertes: prec.passes, jalon: prec.jalon, occurrence_prise_en_compte: prec.occurrence });
        continue;
      }
      const passes = c.couleur === 'vert' ? Math.min(prec.passes + 1, PASSES_JALON) : 0;
      paliers.push({ notion_id: notionId, palier, passes_vertes: passes, jalon: prec.jalon || passes >= PASSES_JALON, occurrence_prise_en_compte: occ });
    }
  }

  return {
    periode_id: couleurs.periode_id,
    paliers,
    ignores: { hors_referentiel: horsReferentiel, etat_hors_referentiel: etatHorsReferentiel },
  };
}

module.exports = { promouvoir, PASSES_JALON };
