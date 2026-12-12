// Émission d'événements Box-FONDA (T3) — construit, verrouille et met en file les
// événements de mesure, sans jamais les envoyer au réseau (la collecte n8n est T5).
// Référence : docs/PRD-Box-FONDA.md §3.2, §5.1, §6 ; AGENTS.md G2 (sans compte élève,
// progression locale), G3 (aucune donnée nominative de mineur).
//
// Zéro dépendance : format UMD, comme fonda/engine/correction.js — require()-able en
// Node (tests, scripts) et chargeable en <script> classique côté navigateur. Ce module
// ne lit JAMAIS localStorage lui-même en dur : le stockage est INJECTÉ en paramètre
// (`stockage`, duck-type { getItem, setItem }), pour rester testable et pour que
// l'appelant (T4) contrôle explicitement quel store est utilisé (window.localStorage
// en prod). De même, le `niveau` (sélecteur du socle) et le contexte du défi
// (defiId/setId/notionId/palier) sont fournis par l'appelant — ce module ne les
// invente ni ne les devine.
//
// Garde-fous G2/G3 (non négociables) :
//   - `niveau` ∈ {6e, 5e, 4e, 3e} (ensemble FIXE, jamais un roster de classes) vient de
//     l'APPELANT, pas du `defi_id` (docs/SPEC-moteur-a.md §6, décision 1b = B : le
//     segment niveau du defi_id est une métadonnée ; un désaccord avec le niveau de
//     l'événement n'invalide pas la réponse). Jamais un élève, jamais une classe.
//   - L'événement construit contient EXACTEMENT les 11 champs du schéma §3.2, jamais
//     plus : même si l'appelant passe des paramètres étrangers (ex. un nom d'élève par
//     erreur), ils ne peuvent pas fuiter car l'événement est reconstruit champ par
//     champ, jamais par copie/spread de l'entrée. Revalidé juste avant mise en file
//     par le validateur de T1 (liste blanche stricte).
//   - `itemId`/`setId`/`notionId`/`defiId` sont vérifiés dans leur NATURE (chaîne non
//     vide, longueur bornée, caractères limités à [A-Za-z0-9._-] — jamais d'espace ni
//     de texte libre), PAS dans leur FORMAT métier : ce module ne sait pas, et ne doit
//     pas deviner, quels ids sont "réels" au sens du référentiel/des jeux de cartes
//     (T1/T6 le garantissent en amont). Objectif unique ici : empêcher qu'un nom ou un
//     commentaire libre se glisse dans un champ autorisé par erreur d'appel.
//   - La réponse brute/normalisée de l'élève n'est JAMAIS transmise : seul `result`
//     (0 ou 1) l'est, déjà calculé par T2.
//   - `ts` est arrondi (tronqué) à l'heure : jamais la seconde/minute, pour limiter la
//     réidentification par recoupement horaire fin.
//   - Un échec de validation ne renvoie JAMAIS la valeur fautive à l'appelant (juste un
//     code `raison`) : un message d'erreur n'est pas un canal d'évasion pour une donnée
//     qu'on vient de refuser.
//
// Verrou "un vote" + historique + file : un SEUL blob JSON, sous une seule clé de
// stockage (`fonda_evt_mesure_v2`), écrit en un seul `setItem()`. Choix délibéré après
// critique Codex : trois clés séparées (verrou/historique/file) peuvent se désynchroniser
// si l'une des trois écritures échoue (verrou posé mais rien en file = mesure perdue
// silencieusement) — un seul document, une seule écriture, élimine structurellement ce
// risque (pas de transaction partielle possible). Les clés composites (verrou par
// `(année, semaine, setId, itemId)` canonique, historique par `(setId, itemId)`) utilisent
// `JSON.stringify([...])`, jamais une concaténation `a + '::' + b` : un simple "::" dans un id aurait pu
// faire collisionner deux couples distincts.
//
// Vérification PUIS écriture dans un même bloc synchrone (pas d'attente entre les
// deux) : correct pour un double-clic, un double callback ou un rechargement DANS LE
// MÊME onglet (JS y est mono-thread, rien ne peut s'intercaler). Entre deux onglets
// véritablement distincts (processus séparés), `localStorage` n'offre toujours aucune
// primitive de comparaison-et-échange atomique : une course très rare reste possible.
// Limite documentée (voir fonda/engine/README.md), pas corrigée ici — cf. l'esprit G6
// (« protection légère assumée », pas une garantie de sécurité).

(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scripts/validate.js').validerEvenement);
  } else {
    root.FondaEvenements = factory(root.FondaValidate && root.FondaValidate.validerEvenement);
  }
})(typeof self !== 'undefined' ? self : this, function (validerEvenement) {
'use strict';

const CTX_VALUES = new Set(['df', 'maison', 'classe']);

// Grammaire cible du defi_id (docs/SPEC-moteur-a.md §6, figée le 2026-11-26) :
// defi_{annee}-w{semaine}_{niveau}_{notion-slug}_{palier} — ex.
// defi_2026-w41_6e_resolution-problemes_nI. Même motif que DEFI de
// fonda/engine/agregation.js (qui ne peut pas require() ce module) : à garder identiques.
// liens.js réutilise parserDefiId pour générer ET résoudre : une seule source du format
// côté page.
const DEFI_ID_PATTERN = /^defi_(\d{4})-w(\d{1,2})_(6e|5e|4e|3e)_([a-z0-9-]+)_(nI|nF)$/;

// Ensemble FIXE des niveaux (remplace le roster de classes : plus de classes.json).
const NIVEAUX = Object.freeze(['6e', '5e', '4e', '3e']);

// Garde-fou de NATURE (pas de format métier) sur un identifiant technique : chaîne
// non vide, bornée en longueur, sans espace ni caractère de texte libre. N'affirme
// jamais que l'id "existe" ou "a du sens" — seulement qu'il ne ressemble pas à du
// texte saisi librement (un nom, une phrase, un commentaire).
const ID_TECHNIQUE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function estIdentifiantPlausible(valeur) {
  return typeof valeur === 'string' && ID_TECHNIQUE_PATTERN.test(valeur);
}

// Pattern référentiel de T1 (fonda/data/README.md) : {fr|maths}.{slug-kebab}.
const NOTION_ID_PATTERN = /^(fr|maths)\.[a-z0-9-]+$/;

function niveauEstValide(niveau) {
  return typeof niveau === 'string' && NIVEAUX.includes(niveau);
}

// Nombre de semaines ISO de l'année a (52 ou 53) : 53 ssi le 1er janvier est un jeudi,
// ou un mercredi d'une année bissextile. Même critère que lundiIso de agregation.js
// (une semaine inexistante y est invalide) : un defi_id w53 d'une année à 52 semaines,
// ou w0, n'est jamais émis.
function semainesIsoDansAnnee(a) {
  const jour1erJanvier = new Date(Date.UTC(a, 0, 1)).getUTCDay(); // 0 = dimanche
  const bissextile = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
  return jour1erJanvier === 4 || (bissextile && jour1erJanvier === 3) ? 53 : 52;
}

// Le slug du defi_id et son palier doivent correspondre au notion_id et au palier du
// contexte (sinon l'agrégation écarterait la réponse sans bruit). Le niveau est EXCLU
// (décision 1b = B).
function defiCoherent(parse, notionId, palier) {
  return typeof notionId === 'string'
    && parse.notionSlug === notionId.slice(notionId.indexOf('.') + 1)
    && parse.palier === palier;
}

function tsEstTronqueALHeure(ts) {
  if (typeof ts !== 'string') return false;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return false;
  return d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

/**
 * Contrôle de FORME d'un événement déjà construit — défense en profondeur pour T5
 * (émission réseau), au-delà de la liste blanche des 11 champs (validerEvenement de
 * T1) : vérifie que le CONTENU de chaque champ ressemble à ce que soumettreTentative
 * produit réellement — niveau ∈ {6e,5e,4e,3e}, defi_id de la grammaire cible ET
 * cohérent en slug/palier (pas en niveau, 1b = B), notion_id du pattern référentiel, identifiants techniques sans texte libre,
 * ts tronqué à l'heure. Protège contre une file locale altérée (devtools) ou un appel
 * direct au webhook qui contournerait soumettreTentative — PAS contre un identifiant
 * qui respecte la forme attendue mais n'existe pas réellement (ex. un item_id à
 * chiffres qui ressemblerait à une IP : même limite que la dette T6 déjà documentée,
 * la forme ne garantit jamais la sémantique).
 */
function formeEvenementPlausible(event) {
  const e = event || {};
  if (!niveauEstValide(e.niveau)) return false;
  const parse = parserDefiId(e.defi_id);
  if (!parse) return false;
  if (!NOTION_ID_PATTERN.test(e.notion_id)) return false;
  // Niveau du defi_id jamais comparé à e.niveau (1b = B) ; slug et palier, si.
  if (!defiCoherent(parse, e.notion_id, e.palier)) return false;
  if (!estIdentifiantPlausible(e.set_id)) return false;
  if (!estIdentifiantPlausible(e.item_id)) return false;
  if (!tsEstTronqueALHeure(e.ts)) return false;
  return true;
}

// _v2 : le schéma du verrou a changé (clé canonique sans le niveau, SPEC-moteur-a §6). Les
// données éventuelles à l'ancienne clé `fonda_evt_mesure` sont IGNORÉES, jamais mélangées.
const CLE_MESURE = 'fonda_evt_mesure_v2';

// Décompose un defi_id en ses 5 segments, ou null si la forme ne correspond pas ou si
// la semaine n'existe pas dans l'année ISO (w0, w54+, w53 d'une année à 52 semaines).
// Utilisé ici ET par fonda/engine/liens.js (génération et résolution d'un lien) — un
// seul endroit qui connaît le format côté page.
function parserDefiId(defiId) {
  if (typeof defiId !== 'string') return null;
  const m = defiId.match(DEFI_ID_PATTERN);
  if (!m) return null;
  const semaine = Number(m[2]);
  if (semaine < 1 || semaine > semainesIsoDansAnnee(Number(m[1]))) return null;
  return { annee: m[1], semaine: m[2], niveau: m[3], notionSlug: m[4], palier: m[5] };
}

function ctxEstValide(ctx) {
  return CTX_VALUES.has(ctx);
}

// Tronque (pas d'arrondi au plus proche : toujours vers le bas) à l'heure UTC pleine.
function tronquerAHeure(date) {
  const d = new Date(date.getTime());
  d.setUTCMinutes(0, 0, 0);
  return d;
}

// Clé composite non ambiguë : JSON.stringify d'un tableau échappe et délimite chaque
// élément — contrairement à `a + '::' + b`, aucune valeur de a/b ne peut la faire
// collisionner avec un autre couple.
function cleComposite(a, b) {
  return JSON.stringify([a, b]);
}

function formeValide(valeur) {
  return typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur);
}

// Lecture défensive du blob unique de mesure. Distingue explicitement "absent"
// (enveloppe neuve) de "présent mais illisible ou mal formé" (→ undefined, jamais
// traité comme une table vide : un stockage corrompu ne doit jamais réautoriser
// silencieusement un vote déjà scellé ou effacer un historique réel).
function lireMesure(stockage) {
  const brut = stockage.getItem(CLE_MESURE);
  if (brut === null || brut === undefined) {
    return { verrous: {}, historique: {}, file: [] };
  }
  let data;
  try {
    data = JSON.parse(brut);
  } catch {
    return undefined;
  }
  if (!formeValide(data)) return undefined;
  if (!formeValide(data.verrous)) return undefined;
  if (!formeValide(data.historique)) return undefined;
  if (!Array.isArray(data.file)) return undefined;
  return data;
}

// Clé CANONIQUE du verrou « un vote » : (année, semaine NUMÉRIQUE, set_id, item_id),
// SANS le niveau. « w5 » et « w05 » désignent la même occurrence, et rebasculer d'un lien
// 6e à un lien 5e pour la même carte ne rouvre pas le vote : l'agrégation compte par
// (notion, palier) interniveau et par carte (set_id, item_id). Un defi_id illisible
// (file altérée) garde une clé brute distincte, jamais confondue avec une canonique.
function cleVerrou(defiId, setId, itemId) {
  const parse = parserDefiId(defiId);
  return parse
    ? JSON.stringify([Number(parse.annee), Number(parse.semaine), setId, itemId])
    : JSON.stringify(['brut', defiId, setId, itemId]);
}

// Identité d'un événement en file, pour le retirer sans ambiguïté — la clé du verrou :
// au plus un événement scellé par clé, donc suffisante pour identifier une entrée de la
// file sans dépendre de l'égalité profonde de l'objet entier.
function identifiantFile(event) {
  return cleVerrou(event && event.defi_id, event && event.set_id, event && event.item_id);
}

// Lecture SEULE de la file (T5 : l'émetteur doit pouvoir lire sans connaître la forme
// interne du blob de mesure). undefined si le stockage est indisponible/corrompu —
// jamais confondu avec une file vide.
function lireFile(stockage) {
  const mesure = lireMesure(stockage);
  return mesure === undefined ? undefined : mesure.file;
}

// Retire de la file les événements déjà confirmés envoyés (T5), sans toucher au
// verrou ni à l'historique — une seule écriture, comme soumettreTentative. Ne retire
// JAMAIS un événement qui ne serait pas identifiable dans la file actuelle (évite de
// fabriquer un état incohérent si la file a changé entre la lecture et l'écriture).
function retirerDeFile(stockage, eventsEnvoyes) {
  const mesure = lireMesure(stockage);
  if (mesure === undefined) return false;
  const aRetirer = new Set((eventsEnvoyes || []).map(identifiantFile));
  mesure.file = mesure.file.filter((e) => !aRetirer.has(identifiantFile(e)));
  try {
    stockage.setItem(CLE_MESURE, JSON.stringify(mesure));
  } catch {
    return false;
  }
  return true;
}

/**
 * Construit, verrouille et met en file (localement — AUCUN réseau) un événement de
 * mesure Box-FONDA pour une tentative, si et seulement si elle est éligible.
 *
 * @param {object} p
 * @param {string} p.defiId - identité du défi (ex. "defi_2026-w41_6e_resolution-problemes_nI")
 * @param {string} p.niveau - "6e"|"5e"|"4e"|"3e", sélecteur du socle (appelant) ; fait foi
 * @param {string} p.itemId - identité de la carte, portée du verrou avec defiId
 * @param {string} p.setId - identité du jeu, portée de l'historique avec itemId
 * @param {string} p.notionId - fourni par l'appelant, jamais deviné
 * @param {string} p.palier - "nI" | "nF", fourni par l'appelant
 * @param {string} p.ctx - "df" | "maison" | "classe"
 * @param {boolean} p.reussite - résultat scoré (T2 : compteCommeReussite(...))
 * @param {boolean} p.scored - T2 : true UNIQUEMENT pour la 1ère tentative
 * @param {Set<string>|string[]} [p.notionIdsConnus] - notion_id valides (referentiel.json) ; si omis, la vérification contre le référentiel est un no-op
 * @param {{getItem:Function,setItem:Function}} p.stockage - ex. window.localStorage, injecté (jamais lu en dur)
 * @param {() => Date} p.maintenant - horloge injectée (testabilité)
 * @returns {{ emis:true, event:object } | { emis:false, raison:string }}
 */
function soumettreTentative({
  defiId, niveau, itemId, setId, notionId, palier, ctx,
  reussite, scored,
  notionIdsConnus,
  stockage,
  maintenant,
}) {
  // Seconde chance (PRD §5.1) : aucune émission, AUCUNE écriture (ni verrou, ni
  // historique, ni file) — elle ne doit laisser aucune trace mesurable.
  if (scored !== true) {
    return { emis: false, raison: 'non_score' };
  }

  if (!ctxEstValide(ctx)) {
    return { emis: false, raison: 'contexte_invalide' };
  }

  const parse = parserDefiId(defiId);
  if (parse === null) {
    return { emis: false, raison: 'defi_id_invalide' };
  }
  // Le niveau vient de l'appelant (sélecteur), jamais du defi_id (1b = B).
  if (!niveauEstValide(niveau)) {
    return { emis: false, raison: 'niveau_invalide' };
  }

  if (!itemId || !setId || !notionId || !palier) {
    return { emis: false, raison: 'contexte_incomplet' };
  }
  // Garde-fou de nature : aucun de ces champs ne doit ressembler à du texte libre
  // (nom, phrase, commentaire). Ne vérifie PAS leur existence réelle dans un
  // référentiel — garanti en amont par T1/T6, pas le rôle de ce module.
  if (!estIdentifiantPlausible(itemId) || !estIdentifiantPlausible(setId) || !estIdentifiantPlausible(notionId)) {
    return { emis: false, raison: 'identifiant_invalide' };
  }
  if (!defiCoherent(parse, notionId, palier)) {
    return { emis: false, raison: 'defi_id_incoherent' };
  }

  if (!stockage || typeof stockage.getItem !== 'function' || typeof stockage.setItem !== 'function') {
    return { emis: false, raison: 'stockage_indisponible' };
  }

  let mesure;
  try {
    mesure = lireMesure(stockage);
  } catch {
    return { emis: false, raison: 'stockage_indisponible' };
  }
  if (mesure === undefined) {
    return { emis: false, raison: 'stockage_corrompu' };
  }

  const clePoseVerrou = cleVerrou(defiId, setId, itemId);
  if (mesure.verrous[clePoseVerrou]) {
    return { emis: false, raison: 'deja_vote' };
  }

  const now = typeof maintenant === 'function' ? maintenant() : undefined;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return { emis: false, raison: 'horloge_invalide' };
  }
  const ts = tronquerAHeure(now);

  const cleHistorique = cleComposite(setId, itemId);
  const passages = Array.isArray(mesure.historique[cleHistorique]) ? mesure.historique[cleHistorique] : [];

  const rangLocal = passages.length + 1;
  let dtJours = null;
  if (passages.length > 0) {
    const dernier = passages[passages.length - 1];
    const dernierTs = dernier && typeof dernier.ts === 'string' ? new Date(dernier.ts) : null;
    if (!dernierTs || Number.isNaN(dernierTs.getTime())) {
      return { emis: false, raison: 'historique_corrompu' };
    }
    const diffMs = ts.getTime() - dernierTs.getTime();
    // Horloge reculée / date future par rapport au dernier passage connu : on borne à
    // 0 plutôt que d'envoyer un délai négatif (jamais de NaN non plus, par construction).
    dtJours = Math.max(0, Math.floor(diffMs / (24 * 60 * 60 * 1000)));
  }

  const event = {
    ts: ts.toISOString(),
    niveau,
    defi_id: defiId,
    notion_id: notionId,
    palier,
    set_id: setId,
    item_id: itemId,
    result: reussite ? 1 : 0,
    ctx,
    rang_local: rangLocal,
    dt_jours: dtJours,
  };

  const validation = validerEvenement(event, notionIdsConnus !== undefined ? notionIdsConnus : [notionId]);
  if (!validation.valide) {
    // Jamais le détail (valeur fautive) à l'appelant : seulement un code générique.
    return { emis: false, raison: 'event_invalide' };
  }

  const eventScelle = Object.freeze({ ...event });

  const nouvelleMesure = {
    verrous: { ...mesure.verrous, [clePoseVerrou]: true },
    historique: { ...mesure.historique, [cleHistorique]: [...passages, { ts: event.ts, defi_id: defiId }] },
    file: [...mesure.file, eventScelle],
  };

  try {
    // Une seule écriture : verrou, historique et file changent d'état ensemble ou pas
    // du tout (pas de scénario où le verrou est posé sans l'événement en file).
    stockage.setItem(CLE_MESURE, JSON.stringify(nouvelleMesure));
  } catch {
    return { emis: false, raison: 'stockage_indisponible' };
  }

  return { emis: true, event: eventScelle };
}

return {
  soumettreTentative,
  parserDefiId,
  niveauEstValide,
  NIVEAUX,
  ctxEstValide,
  lireFile,
  retirerDeFile,
  formeEvenementPlausible,
  CLE_MESURE,
};

}); // fin UMD
