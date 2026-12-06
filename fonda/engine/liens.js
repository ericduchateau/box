// Liens par niveau + résolution de défi — Box-FONDA (T4).
// Référence : docs/PRD-Box-FONDA.md §3.3 (calendar.json), §4 (défis) ;
// docs/SPEC-moteur-a.md §6 (grammaire du defi_id) ; AGENTS.md G1/G7. Logique PURE
// (zéro DOM, zéro fetch, zéro réseau) : lit des objets déjà chargés (calendar.json),
// n'écrit jamais rien. La couche qui fetch ces fichiers et rend le DOM est
// fonda/page/bootstrap.js — séparée pour rester testable en Node.
//
// Rôle : pour une semaine et un niveau, décliner UN lien par entrée publiée du
// calendrier (GÉNÉRATION, page niveau ; le lien est partagé par toutes les classes du
// niveau) — et, à l'inverse, retrouver le contexte complet d'un defi_id ouvert par un
// élève (RÉSOLUTION). Les deux passent par parserDefiId (fonda/engine/evenements.js) :
// aucune divergence possible entre ce qu'on émet et ce qu'on sait relire.
//
// Garde-fous G1/G7 :
//   - Aucune classe, aucun roster : le niveau ∈ {6e, 5e, 4e, 3e} est un ensemble fixe
//     (fonda/data/classes.json n'est plus lu).
//   - `notion_id`/`palier`/`set_id` viennent exclusivement de calendar.json (jamais
//     fabriqués à la volée) — resoudreContexteDefi refuse tout defi_id qui ne
//     correspond à aucune entrée réelle du calendrier, y compris d'une autre année.
//   - Lecture seule : zéro appel localStorage/réseau.

(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    const ev = require('./evenements.js');
    module.exports = factory(ev.parserDefiId);
  } else {
    root.FondaLiens = factory(root.FondaEvenements && root.FondaEvenements.parserDefiId);
  }
})(typeof self !== 'undefined' ? self : this, function (parserDefiId) {
'use strict';

// Bandes du calendrier FONDA (calendar.json v2) -> niveaux couverts.
const BANDES = Object.freeze({
  c3: Object.freeze(['6e']),
  'c4-milieu': Object.freeze(['5e', '4e']),
  'c4-fin': Object.freeze(['3e']),
});

function niveauxDeLaBande(bande) {
  return Object.prototype.hasOwnProperty.call(BANDES, bande) ? BANDES[bande].slice() : [];
}

function bandeDuNiveau(niveau) {
  return Object.keys(BANDES).find((b) => BANDES[b].includes(niveau)) || null;
}

// Une entrée concerne un niveau par son ancien `niveau_cible` (calendrier v1, conservé)
// ou par sa `bande` (v2 : une entrée c4-milieu concerne la 5e ET la 4e).
function entreeConcerneNiveau(entree, niveau) {
  if (!entree || typeof niveau !== 'string') return false;
  if (entree.niveau_cible === niveau) return true;
  return typeof entree.bande === 'string' && niveauxDeLaBande(entree.bande).includes(niveau);
}

// Seule une entrée pointant un set_id (publiée) produit un lien : une entrée planifiée
// (programme connu, fiche pas encore produite) n'a pas de set_id — jamais de lien mort.
// Défense en profondeur : statut « planifie » refusé même si un set_id traîne (le
// validateur l'interdit déjà) ; une entrée v1, sans statut, reste acceptée.
function entreeALien(entree) {
  return !!entree && entree.statut !== 'planifie' && typeof entree.set_id === 'string' && entree.set_id.length > 0;
}

function extraireNotionSlug(notionId) {
  if (typeof notionId !== 'string') return null;
  const i = notionId.indexOf('.');
  if (i <= 0 || i === notionId.length - 1) return null;
  return notionId.slice(i + 1);
}

// Année ISO (« AAAA ») de la semaine qui contient le jour `du` (« AAAA-MM-JJ ») : celle
// de son jeudi. Le lundi 2029-12-31 appartient à 2030-W01 : prendre l'année civile du
// lundi donnerait un defi_id d'une autre semaine. null si `du` n'est pas une date réelle.
function anneeIsoDeLaSemaine(du) {
  if (typeof du !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(du)) return null;
  const d = new Date(`${du}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== du) return null;
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // jeudi de la semaine
  return String(d.getUTCFullYear()).padStart(4, '0');
}

// defi_{annee}-w{semaine}_{niveau}_{slug}_{palier} (SPEC §6). null — jamais une
// exception — si le résultat n'est pas un defi_id valide (niveau, palier, semaine…).
function genererDefiId(args) {
  const { annee, semaine, niveau, notionSlug, palier } = (args && typeof args === 'object') ? args : {};
  const entier = (v) => Number.isInteger(v) && v >= 0;
  // Types contrôlés AVANT interpolation : jamais de « _undefined_ » ni d'exception.
  if (!(typeof annee === 'string' || entier(annee)) || !(typeof semaine === 'string' || entier(semaine))) return null;
  if (typeof niveau !== 'string' || typeof notionSlug !== 'string' || typeof palier !== 'string') return null;
  const defiId = `defi_${annee}-w${semaine}_${niveau}_${notionSlug}_${palier}`;
  return parserDefiId(defiId) ? defiId : null;
}

// Décline, pour un niveau et une semaine donnés, UN lien par entrée publiée (partagé
// par toutes les classes du niveau). `entreesNiveau` : sous-ensemble DÉJÀ FILTRÉ de
// `semaine.entrees` pour ce niveau. Niveau invalide -> aucun lien.
function genererLiensNiveau({ niveau, annee, semaine, entreesNiveau }) {
  const liens = [];
  for (const entree of entreesNiveau || []) {
    if (!entreeALien(entree)) continue; // entrée planifiée : aucun lien
    const slug = extraireNotionSlug(entree.notion_id);
    if (!slug) continue; // notion_id absent/malformé : on n'invente pas de lien
    const defiId = genererDefiId({ annee, semaine, niveau, notionSlug: slug, palier: entree.palier });
    if (!defiId) continue;
    liens.push({ niveau, notionId: entree.notion_id, palier: entree.palier, setId: entree.set_id, defiId });
  }
  return liens;
}

// Retrouve la semaine du calendrier dont le numéro ISO (comparaison numérique :
// "5" === "05") ET l'année ISO (celle de son jeudi) sont celles du defi_id : un lien
// d'une autre année est refusé (SPEC §6).
function trouverSemaine(calendrier, annee, semaineRecherchee) {
  const semaines = (calendrier && Array.isArray(calendrier.semaines)) ? calendrier.semaines : [];
  const cible = Number(semaineRecherchee);
  return semaines.find((s) => s && Number(s.iso_week) === cible && anneeIsoDeLaSemaine(s.du) === annee) || null;
}

/**
 * Résout le contexte complet d'un defi_id ouvert par un élève, à partir UNIQUEMENT du
 * vrai calendrier — jamais d'invention. Le niveau est celui du token du defi_id. Si
 * quoi que ce soit ne correspond pas à une entrée réelle (année, semaine, niveau de
 * la bande, slug, palier), `valide: false` : la page bascule en mode entraînement.
 * @returns {{valide:true, niveau, notionId, palier, setId} | {valide:false}}
 */
function resoudreContexteDefi({ defiId, calendrier }) {
  const parse = parserDefiId(defiId);
  if (!parse) return { valide: false };

  const semaineEntry = trouverSemaine(calendrier, parse.annee, parse.semaine);
  if (!semaineEntry) return { valide: false };

  const entrees = Array.isArray(semaineEntry.entrees) ? semaineEntry.entrees : [];
  const candidates = entrees.filter(
    (e) => entreeALien(e) && entreeConcerneNiveau(e, parse.niveau)
      && extraireNotionSlug(e.notion_id) === parse.notionSlug && e.palier === parse.palier,
  );
  if (candidates.length === 0) return { valide: false };
  // Résolution AMBIGUË (même slug pour deux notions, ou deux lots pour la même case) :
  // refusée plutôt que d'ouvrir arbitrairement la première.
  const entree = candidates[0];
  if (candidates.some((e) => e.notion_id !== entree.notion_id || e.set_id !== entree.set_id)) return { valide: false };

  return {
    valide: true,
    niveau: parse.niveau,
    notionId: entree.notion_id,
    palier: entree.palier,
    setId: entree.set_id,
  };
}

return {
  BANDES,
  niveauxDeLaBande,
  bandeDuNiveau,
  entreeConcerneNiveau,
  entreeALien,
  extraireNotionSlug,
  anneeIsoDeLaSemaine,
  genererDefiId,
  genererLiensNiveau,
  resoudreContexteDefi,
};

}); // fin UMD
