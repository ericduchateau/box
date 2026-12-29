// Publics des lots par bande — fonda/data/publics.json (schéma publics-fonda/v1).
// Décision d'Éric du 2026-12-29 (phase 1 « lots 6e ») : on garde les priorités, paliers et
// couleurs issus de la 4e (milieu de cohorte) ; certains lots sont RÉSERVÉS à des bandes
// (ex. lots générés pour la 6e), d'autres EXCLUS d'une bande (lots jugés non adaptés par les
// relecteurs). C'est une décision d'AFFECTATION, relue en PR — pas une propriété attestée du
// lot : aucun artefact signé (lot, catalogue, attestation) n'est modifié.
//
// Fonctions PURES, zéro dépendance, aucune horloge. `publicDuSetId` est autonome (copiée telle
// quelle dans le nœud n8n « Preparer generation » par construire-workflow.js).
//
// Forme :
//   { "schema": "publics-fonda/v1", "note": "<texte libre>",
//     "reserves": { "<set_id>": ["<bande>", ...] },   // lot servi UNIQUEMENT à ces bandes
//     "exclus":   { "<bande>": ["<set_id>", ...] } }  // lots jamais servis à cette bande

'use strict';

const SCHEMA_PUBLICS = 'publics-fonda/v1';
const CHAMPS_PUBLICS = Object.freeze(['schema', 'note', 'reserves', 'exclus']);
const SET_ID_PUBLICS = /^set_fonda_[a-z0-9]+(?:-[a-z0-9]+)*_n[IF]_\d{2}$/;
// Public de génération reconnu -> bande réservée (seul « 6e » pour l'instant).
const BANDE_DU_PUBLIC = Object.freeze({ '6e': 'c3' });

function objetSimple(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
const propre = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Valide publics.json. `bandes` : objet dont les clés sont les bandes connues (liens.js BANDES).
 * @returns {{ valide: true } | { valide: false, erreurs: string[] }}
 */
function validerPublics(publics, { bandes } = {}) {
  const erreurs = [];
  if (!objetSimple(bandes)) throw new TypeError('validerPublics : bandes connues requises');
  if (!objetSimple(publics) || publics.schema !== SCHEMA_PUBLICS) {
    return { valide: false, erreurs: [`publics.json : absent ou schema ≠ "${SCHEMA_PUBLICS}"`] };
  }
  Object.keys(publics).filter((k) => !CHAMPS_PUBLICS.includes(k)).forEach((k) => erreurs.push(`publics.json : champ "${k}" hors schéma`));
  if (propre(publics, 'note') && typeof publics.note !== 'string') erreurs.push('publics.json : "note" doit être une chaîne');
  if (!objetSimple(publics.reserves)) erreurs.push('publics.json : "reserves" doit être un objet');
  if (!objetSimple(publics.exclus)) erreurs.push('publics.json : "exclus" doit être un objet');
  if (erreurs.length) return { valide: false, erreurs };

  const bandeConnue = (b) => typeof b === 'string' && propre(bandes, b);
  Object.entries(publics.reserves).forEach(([setId, liste]) => {
    const ou = `publics.json : reserves["${setId}"]`;
    if (!SET_ID_PUBLICS.test(setId)) erreurs.push(`${ou} : set_id invalide`);
    if (!Array.isArray(liste) || liste.length === 0) { erreurs.push(`${ou} : liste de bandes non vide attendue`); return; }
    liste.forEach((b) => { if (!bandeConnue(b)) erreurs.push(`${ou} : bande "${b}" inconnue`); });
    if (new Set(liste).size !== liste.length) erreurs.push(`${ou} : bande en double`);
  });
  Object.entries(publics.exclus).forEach(([bande, liste]) => {
    const ou = `publics.json : exclus["${bande}"]`;
    if (!bandeConnue(bande)) erreurs.push(`${ou} : bande inconnue`);
    if (!Array.isArray(liste) || liste.length === 0) { erreurs.push(`${ou} : liste de set_id non vide attendue`); return; }
    liste.forEach((s) => {
      if (typeof s !== 'string' || !SET_ID_PUBLICS.test(s)) erreurs.push(`${ou} : set_id "${s}" invalide`);
      else if (propre(publics.reserves, s) && Array.isArray(publics.reserves[s]) && publics.reserves[s].includes(bande)) {
        erreurs.push(`${ou} : ${s} à la fois réservé et exclu pour ${bande}`);
      }
    });
    if (new Set(liste).size !== liste.length) erreurs.push(`${ou} : set_id en double`);
  });
  return erreurs.length ? { valide: false, erreurs } : { valide: true };
}

/**
 * Le lot `setId` peut-il être servi à la bande `bande` ? (publics.json supposé valide)
 * @returns {null | string} null si oui, sinon le motif du refus.
 */
function refusPourBande(setId, bande, publics) {
  const reserve = propre(publics.reserves, setId) ? publics.reserves[setId] : null;
  if (reserve && !reserve.includes(bande)) return `${setId} réservé à ${reserve.join(', ')}, pas à ${bande}`;
  if (propre(publics.exclus, bande) && publics.exclus[bande].includes(setId)) return `${setId} exclu pour la bande ${bande}`;
  return null;
}

// Public de GÉNÉRATION d'un set_id réservé : '6e' si réservé exactement à c3, null s'il n'est
// pas réservé ; toute autre réservation lève (aucun prompt prévu). AUTONOME : copiée dans n8n.
function publicDuSetId(setId, publics) {
  if (publics === null || typeof publics !== 'object' || Array.isArray(publics) || publics.schema !== 'publics-fonda/v1'
    || publics.reserves === null || typeof publics.reserves !== 'object' || Array.isArray(publics.reserves)) {
    throw new Error('publics.json : absent ou schema ≠ "publics-fonda/v1"');
  }
  if (!Object.prototype.hasOwnProperty.call(publics.reserves, setId)) return null;
  const r = publics.reserves[setId];
  if (Array.isArray(r) && r.length === 1 && r[0] === 'c3') return '6e';
  throw new Error(setId + ' : réservation ' + JSON.stringify(r) + ' sans public de génération prévu');
}

module.exports = { SCHEMA_PUBLICS, BANDE_DU_PUBLIC, validerPublics, refusPourBande, publicDuSetId };
