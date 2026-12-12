// Moteur A, module 6 — détection des trous ⬛ par (notion, palier) (fonction PURE, déterministe).
// Contrat : fonda/engine/trou.test.js (figé le 2026-12-05) ; docs/SPEC-moteur-a.md §5 ter.
// Entrées de CONFIANCE (candidats_trou du module 5, sortie du module 1, referentiel.json curé,
// sortie précédente de ce module) : fail-fast, TypeError sur toute forme inattendue.
// Zéro dépendance, aucune horloge. Ne déclenche pas le Moteur B, n'écrit rien.

'use strict';

const PERIODES_PERSISTANCE = 3;

const PALIERS = ['nI', 'nF'];

// Comparaison par UNITÉS DE CODE (opérateur <), jamais localeCompare.
function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

function objet(x) { return x !== null && typeof x === 'object'; }
function chaine(x) { return typeof x === 'string' && x.length > 0; }
// Entier SÛR (au-delà de 2^53, le JSON lu a déjà pu être arrondi) et >= 0.
function entierNaturel(x) { return Number.isSafeInteger(x) && x >= 0; }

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

function hors(notions, notionId, palier) {
  const n = notions.get(notionId);
  return !n || !n.paliers.has(palier);
}

function compterHorsReferentiel(index, notions) {
  let n = 0;
  for (const [notionId, parPalier] of index) for (const palier of parPalier.keys()) if (hors(notions, notionId, palier)) n += 1;
  return n;
}

// Référentiel : seuls id, paliers et exploitable_fonda sont lus (donc contrôlés).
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
    if (n.exploitable_fonda !== undefined && typeof n.exploitable_fonda !== 'boolean') throw new TypeError(`referentiel.notions : exploitable_fonda non booléen pour ${n.id}`);
    index.set(n.id, { paliers: new Set(paliers), exploitable: n.exploitable_fonda !== false });
  }
  return index;
}

// Agrégation (module 1) : par (notion, palier) SERVIE (seuil atteint) -> compteurs de la période.
function lireAgregation(agregation) {
  const entrees = objet(agregation) ? agregation.entrees : undefined;
  if (!Array.isArray(entrees)) throw new TypeError('agregation.entrees : tableau attendu');
  const periodeId = agregation.periode_id;
  if (!(periodeId === null || chaine(periodeId))) throw new TypeError('agregation.periode_id : chaîne ou null attendu');
  const index = indexer(entrees, 'agregation.entrees', (x) => {
    if (typeof x.seuil_atteint !== 'boolean') throw new TypeError(`agregation.entrees : seuil_atteint non booléen pour ${x.notion_id}`);
    if (!entierNaturel(x.n_reponses) || !entierNaturel(x.n_reussites) || x.n_reussites > x.n_reponses) throw new TypeError(`agregation.entrees : compteurs invalides pour ${x.notion_id}`);
    if (x.seuil_atteint && x.n_reponses === 0) throw new TypeError(`agregation.entrees : seuil atteint sans réponse pour ${x.notion_id}`);
    return x.seuil_atteint ? { n_reponses: x.n_reponses, n_reussites: x.n_reussites } : null;
  });
  // Avant la première période (module 1 : periode_id null), aucune entrée ne peut être servie.
  if (periodeId === null && [...index.values()].some((m) => [...m.values()].some((v) => v !== null))) throw new TypeError('agregation : entrée servie sans période en cours');
  return { periodeId, index };
}

// Élément d'historique : 1 à PERIODES_PERSISTANCE périodes servies, periode_id distincts.
function lireHistorique(x) {
  const { periodes } = x;
  if (!Array.isArray(periodes) || periodes.length === 0 || periodes.length > PERIODES_PERSISTANCE) throw new TypeError(`etat_precedent : periodes invalides pour ${x.notion_id}`);
  // Tous les indices d'abord : map() sauterait les cases vides d'un tableau creux (faux épuisement).
  for (let i = 0; i < periodes.length; i += 1) if (!Object.prototype.hasOwnProperty.call(periodes, i)) throw new TypeError(`etat_precedent : periodes creux pour ${x.notion_id}`);
  const vus = new Set();
  return periodes.map((p) => {
    if (!objet(p) || !chaine(p.periode_id)) throw new TypeError(`etat_precedent : période invalide pour ${x.notion_id}`);
    if (vus.has(p.periode_id)) throw new TypeError(`etat_precedent : période ${p.periode_id} en double pour ${x.notion_id}`);
    vus.add(p.periode_id);
    if (!entierNaturel(p.n_reponses) || p.n_reponses === 0 || !entierNaturel(p.n_reussites) || p.n_reussites > p.n_reponses) throw new TypeError(`etat_precedent : compteurs invalides pour ${x.notion_id}`);
    return { periode_id: p.periode_id, n_reponses: p.n_reponses, n_reussites: p.n_reussites };
  });
}

// Moyenne des taux < 1/2, en entiers exacts : sum(r_i / n_i) < k/2 <=> 2 * sum(r_i * prod_{j!=i} n_j) < k * prod n_j.
function rougePersistante(periodes) {
  if (periodes.length < PERIODES_PERSISTANCE) return false;
  const produit = periodes.reduce((t, p) => t * BigInt(p.n_reponses), 1n);
  const somme = periodes.reduce((t, p) => t + BigInt(p.n_reussites) * (produit / BigInt(p.n_reponses)), 0n);
  return 2n * somme < BigInt(periodes.length) * produit;
}

function detecterTrous({ candidats_trou: candidats, agregation, referentiel, etat_precedent: etat } = {}) {
  const notions = lireReferentiel(referentiel);

  if (!Array.isArray(candidats)) throw new TypeError('candidats_trou : tableau attendu');
  const structurels = indexer(candidats, 'candidats_trou', () => true);
  if (compterHorsReferentiel(structurels, notions) > 0) throw new TypeError('candidats_trou : (notion, palier) hors référentiel');

  const { periodeId, index: servies } = lireAgregation(agregation);
  const horsReferentiel = compterHorsReferentiel(servies, notions);

  let parEtat = new Map();
  if (etat !== null && etat !== undefined) {
    if (!objet(etat) || !Array.isArray(etat.historique)) throw new TypeError('etat_precedent.historique : tableau attendu');
    parEtat = indexer(etat.historique, 'etat_precedent.historique', lireHistorique);
  }
  const etatHorsReferentiel = compterHorsReferentiel(parEtat, notions);

  const trous = [];
  const horsFormat = [];
  const historique = [];
  for (const notionId of [...notions.keys()].sort(cmp)) {
    const { paliers, exploitable } = notions.get(notionId);
    for (const palier of PALIERS) {
      if (!paliers.has(palier)) continue;
      // Historique : la période courante remplace son propre relevé (rejeu idempotent), sinon
      // elle s'ajoute en fin ; on garde les PERIODES_PERSISTANCE plus récentes.
      let periodes = lire(parEtat, notionId, palier) || [];
      if (periodeId !== null) {
        const courante = lire(servies, notionId, palier);
        const i = periodes.findIndex((p) => p.periode_id === periodeId);
        const releve = courante ? [{ periode_id: periodeId, ...courante }] : [];
        periodes = i >= 0 ? [...periodes.slice(0, i), ...releve, ...periodes.slice(i + 1)] : [...periodes, ...releve];
        periodes = periodes.slice(-PERIODES_PERSISTANCE);
      }
      if (periodes.length > 0) historique.push({ notion_id: notionId, palier, periodes });

      const type = lire(structurels, notionId, palier) ? 'structurel' : rougePersistante(periodes) ? 'epuisement' : null;
      if (type === null) continue;
      (exploitable ? trous : horsFormat).push({ notion_id: notionId, palier, type });
    }
  }

  return {
    periode_id: periodeId,
    trous,
    hors_format: horsFormat,
    historique,
    ignores: { hors_referentiel: horsReferentiel, etat_hors_referentiel: etatHorsReferentiel },
  };
}

module.exports = { detecterTrous, PERIODES_PERSISTANCE };
