/**
 * canonicalIds.js — Moteur « Synonymes → IDs Canoniques → Matrice de Combinaisons ».
 */

import { normalizeText } from './text.js';

export const ACTION_IDS = {
  ACT_VOIR: ['affiche', 'ouvre', 'montre', 'presente', 'fais voir', 'accede', 'va sur', 'je veux voir', 'dirige', 'consulte', 'donne moi acces', 'passe sur', 'lance', 'amene', 'affiche moi', 'parcours', 'voir', 'ouvrir', 'montrer'],
  ACT_COMPTER: ['combien', 'nombre', 'effectif', 'total', 'ensemble', 'repartition', 'taux', 'pourcentage', 'statistique', 'bilan', 'moyenne', 'classement', 'liste', 'qui est', 'quels sont', 'compare', 'evalue', 'compter', 'compte'],
  ACT_ECRIRE: ['mets', 'note', 'ajoute', 'inscris', 'enregistre', 'saisis', 'porte', 'attribue', 'pointe', 'marque', 'cree', 'declare', 'valide', 'affecte', 'nomme', 'coche', 'inscrit', 'enregistrer', 'creer', 'ajouter', 'saisir'],
  ACT_MODIFIER: ['modifie', 'change', 'corrige', 'remplace', 'mets a jour', 'rectifie', 'revise', 'actualise', 'transfere', 'bascule', 'modifier', 'changer', 'corriger'],
  ACT_SUPPRIMER: ['supprime', 'enleve', 'retire', 'efface', 'archive', 'annule', 'remets present', 'desactive', 'bloque', 'verrouille', 'deverrouille', 'supprimer', 'effacer', 'retirer', 'enlever'],
  ACT_EXPORTER: ['exporte', 'imprime', 'telecharge', 'genere pdf', 'sors le pdf', 'tire', 'edite', 'extrais', 'sauvegarde', 'exporter', 'telecharger', 'imprimer', 'generer']
};

export const OBJECT_IDS = {
  OBJ_ELEVE: ['eleve', 'inscrit', 'enfant', 'garcon', 'fille', 'edf', 'esh', 'edi', 'deplace', 'handicap', 'premier', 'deuxieme', 'troisieme', 'dernier', 'numero', 'candidat', 'redoublant', 'admis', 'passant', 'eleves'],
  OBJ_NOTE: ['note', 'point', 'resultat', 'moyenne', 'evaluation', 'calcul', 'lecture', 'francais', 'dictee', 'ecriture', 'histoire', 'geographie', 'sciences', 'eps', 'sport', 'composition', 'devoir', 'epreuve', 'notes'],
  OBJ_ABSENCE: ['absent', 'absence', 'retard', 'presence', 'appel', 'pas venu', 'manquant', 'conge', 'permission', 'malade', 'matin', 'apres midi', 'soir', 'demi journee', 'absences'],
  OBJ_MATIERE: ['matiere', 'discipline', 'bareme', 'coefficient', 'sur 10', 'sur 20', 'matieres'],
  OBJ_TRIMESTRE: ['trimestre', 't1', 't2', 't3', '1er trimestre', 'premier trimestre', '2e trimestre', 'deuxieme trimestre', '3e trimestre', 'troisieme trimestre', 'periode', 'fin d annee', 'annuel', 'mois'],
  OBJ_MODULE: ['fiche synthese', 'tableau synoptique', 'propositions', 'bulletin', 'cahier de notes', 'registres', 'pai', 'apc', 'situation d integration', 'examens blancs', 'mutuelle', 'cep', 'rapport mensuel', 'dossier eleve', 'parametres', 'carte examen'],
  OBJ_AGENT: ['agent', 'enseignant', 'maitre', 'maitresse', 'titulaire', 'co titulaire', 'directeur', 'personnel', 'encadreur', 'inspecteur', 'chef ceb', 'agents'],
  OBJ_ECOLE: ['ecole', 'etablissement', 'classe', 'cours', 'cp1', 'cp2', 'ce1', 'ce2', 'cm1', 'cm2', 'ceb', 'circonscription', 'compte', 'utilisateur', 'annee scolaire', 'acces', 'ecoles', 'classes']
};

export const CANONICAL_MATRIX = {
  'ACT_ECRIRE+OBJ_ELEVE': 'ajouter_eleve',
  'ACT_ECRIRE+OBJ_NOTE': 'saisir_note',
  'ACT_ECRIRE+OBJ_MATIERE': 'ajouter_matiere',
  'ACT_ECRIRE+OBJ_ABSENCE': 'pointer_absence',
  'ACT_VOIR+OBJ_NOTE': 'consulter_notes',
  'ACT_VOIR+OBJ_TRIMESTRE': 'consulter_notes',
  'ACT_COMPTER+OBJ_ELEVE': 'compter_eleves',
  'ACT_SUPPRIMER+OBJ_ABSENCE': 'annuler_absence',
  'ACT_SUPPRIMER+OBJ_ELEVE': 'supprimer_eleve',
  'ACT_MODIFIER+OBJ_ELEVE': 'modifier_eleve',
  'ACT_MODIFIER+OBJ_NOTE': 'saisir_note',
  'ACT_EXPORTER+OBJ_MODULE': 'exporter_pdf',
  'ACT_VOIR+OBJ_MODULE': 'naviguer',
  'ACT_COMPTER+OBJ_ECOLE': 'compter_donnees'
};

// Priority: when gender/category terms present, prefer OBJ_ELEVE over OBJ_ECOLE
const ELEVE_PRIORITY_TERMS = ['fille', 'garcon', 'edf', 'esh', 'edi', 'eleve', 'inscrit', 'enfant', 'candidat', 'redoublant', 'admis', 'passant'];

export function resolveActionId(text) {
  const c = normalizeText(text || '');
  let best = null;
  let bestLen = 0;
  for (const [id, syns] of Object.entries(ACTION_IDS)) {
    for (const s of syns) {
      const ns = normalizeText(s);
      if (ns && (c === ns || c.includes(ns))) {
        if (ns.length > bestLen) { best = id; bestLen = ns.length; }
      }
    }
  }
  return best;
}

export function resolveObjectId(text) {
  const c = normalizeText(text || '');
  const hasEleveTerm = ELEVE_PRIORITY_TERMS.some(t => c.includes(t));
  let best = null;
  let bestScore = 0;
  for (const [id, syns] of Object.entries(OBJECT_IDS)) {
    let hits = 0;
    let maxLen = 0;
    for (const s of syns) {
      const ns = normalizeText(s);
      if (ns && (c === ns || c.includes(ns))) {
        hits += 1;
        if (ns.length > maxLen) maxLen = ns.length;
      }
    }
    if (hits === 0) continue;
    let score = hits * 10 + maxLen;
    // Boost OBJ_ELEVE when gender/category terms present
    if (id === 'OBJ_ELEVE' && hasEleveTerm) score += 100;
    // Penalize OBJ_ECOLE when an eleve term is present and classe/ecole is incidental
    if (id === 'OBJ_ECOLE' && hasEleveTerm) score -= 50;
    if (score > bestScore) { bestScore = score; best = id; }
  }
  return best;
}

export function resolveCombination(actionId, objectId) {
  if (!actionId || !objectId) return null;
  const key = actionId + '+' + objectId;
  if (CANONICAL_MATRIX[key]) return CANONICAL_MATRIX[key];
  if (actionId === 'ACT_ECRIRE' && objectId === 'OBJ_ABSENCE') return 'pointer_absence';
  if (actionId === 'ACT_COMPTER') return 'compter_eleves';
  if (actionId === 'ACT_VOIR') return 'naviguer';
  if (actionId === 'ACT_EXPORTER') return 'exporter_pdf';
  return null;
}

export function detectRankMode(text) {
  const c = normalizeText(text || '');
  if (/sur la liste|de la liste|liste d appel|numero|n°|position/.test(c)) return 'liste';
  if (/de la classe|du trimestre|meilleur eleve|plus forte moyenne|premiers? en |dernier de la classe|classement/.test(c)) return 'merite';
  if (/mon premier eleve/.test(c)) return 'ambiguous';
  if (/premier/.test(c) && !/liste|classe|trimestre|moyenne/.test(c)) return 'ambiguous';
  if (/premier|deuxieme|troisieme|dernier/.test(c) && /eleve/.test(c)) return 'liste';
  return 'liste';
}

export function resolveCanonicalIds(text) {
  const c = normalizeText(text || '');
  // Correction : premier/major/meilleur de la classe → classement, jamais compter_eleves
  if (/\b(premier|1er|meilleur|major)\b/.test(c) && /\b(classe)\b/.test(c)) {
    return { actionId: 'ACT_COMPTER', objectId: 'OBJ_ELEVE', combination: 'ACT_COMPTER+OBJ_ELEVE', tool: 'classement' };
  }
  const actionId = resolveActionId(text);
  const objectId = resolveObjectId(text);
  return {
    actionId,
    objectId,
    combination: actionId && objectId ? actionId + '+' + objectId : null,
    tool: resolveCombination(actionId, objectId)
  };
}

export default { ACTION_IDS, OBJECT_IDS, CANONICAL_MATRIX, resolveActionId, resolveObjectId, resolveCombination, resolveCanonicalIds, detectRankMode };
