/**
 * Moteur de comprehension universel (100 % local, sans cle API).
 *
 * Chaque demande est resolue sur 3 axes independants :
 *   1. Action  : count | list_or_read | open_ui | create | update_or_grade | attendance | delete | export
 *   2. Objet   : l'une des tables du catalogue (schemaCatalog.js), enrichie des synonymes metier
 *                (vocabulaireCeb.js / referential.js) et des ecrans/onglets de l'interface
 *   3. Filtres : ecole, classe, eleve (nom phonetique ou numero d'ordre), matiere,
 *                trimestre, demi-journee, format, count: 'exact' pour tout comptage.
 *
 * Aucune regle par phrase particuliere : la matrice Action x Objet x Filtres decide de l'outil.
 * Aucun scan DOM dans le routage automatique, aucun dump technique
 * (contexte / scanner_interface exclus du routage conversationnel).
 */

import { normalizeText } from './text.js';
import { expandSynonyms as expandRef, missingFeatureMessage } from './referential.js';
import { findScreen, hasScreenKeyword } from './vocabulaireCeb.js';
import { SCHEMA_CATALOG } from './schemaCatalog.js';

export const SEMANTIC_ACTIONS = [
  'count', 'list_or_read', 'open_ui', 'create',
  'update_or_grade', 'attendance', 'delete', 'export'
];

/** Axe 2 : synonymes de chaque table du catalogue. */
export const OBJECT_SYNONYMS = {
  app_settings: ['parametre', 'parametres', 'reglage', 'reglages', 'configuration', 'settings', 'theme'],
  annees_scolaires: ['annee scolaire', 'annees scolaires', 'annee', 'cloture', 'verrouillage', 'verrou', 'report'],
  classes: ['classe', 'classes', 'niveau', 'groupe', 'division', 'cm1', 'cm2', 'ce1', 'ce2'],
  schools: ['ecole', 'ecoles', 'etablissement', 'etablissements', 'structure', 'structures', 'lieu de travail'],
  profiles: ['utilisateur', 'utilisateurs', 'compte', 'comptes', 'profil', 'profils', 'enseignant', 'enseignants', 'personnel', 'agent', 'agents', 'titulaire', 'titulaires', 'directeur', 'directeurs', 'encadreur', 'encadreurs', 'admin', 'administrateur', 'matricule', 'identifiant'],
  students: ['eleve', 'eleves', 'apprenant', 'apprenante', 'enfant', 'enfants', 'etudiant', 'inscrit', 'inscrits', 'effectif', 'garcon', 'garcons', 'fille', 'filles', 'edi', 'esh', 'edf', 'candidat', 'candidats', 'major', 'classement'],
  grades: ['note examen blanc', 'notes examens blancs', 'evaluation blanche', 'score blanc'],
  exam_blancs: ['examen blanc', 'examens blancs', 'epreuve blanche', 'concours blanc', 'examen'],
  exam_blanc_students: ['eleves examen blanc', 'participants examen blanc', 'composes'],
  evaluator_codes: ['code evaluateur', 'codes evaluateurs', 'code ceb', 'code d acces'],
  convocations: ['convocation', 'convocations', 'reunion', 'rendez vous'],
  sync_queue: ['file de synchronisation', 'synchronisation', 'sync'],
  matieres: ['matiere', 'matieres', 'discipline', 'disciplines', 'cours', 'sujet', 'lecture', 'ecriture', 'maths', 'mathematiques', 'francais', 'histoire', 'geographie', 'sciences', 'eps'],
  notes: ['note', 'notes', 'evaluation', 'evaluations', 'score', 'cahier de notes', 'valeur'],
  presences: ['presence', 'presences', 'absence', 'absences', 'absent', 'absents', 'retard', 'appel', 'registre', 'registre d appel', 'pointage'],
  pai: ['pai', 'parametres annuels individuels', 'projet d accueil individualise', 'effectifs pai'],
  registre_configs: ['configuration registre', 'mois registre'],
  notes_examens_blancs: ['notes examens blancs', 'note examen blanc', 'notes epreuve blanche'],
  notes_sport_examens_blancs: ['sport', 'eps', 'vitesse', 'saut', 'fiche sport', 'resultats sportifs', 'notes sport'],
  mutuelle_cotisations: ['cotisation', 'cotisations', 'cotiser', 'adhesion', 'part mutuelle', 'paiement mutuelle'],
  mutuelle_operations: ['operation', 'operations', 'don', 'dons', 'depense', 'depenses', 'recette', 'recettes', 'mouvement', 'solde', 'caisse', 'tresorerie', 'bilan mutuelle', 'transparence'],
  presences_agents: ['presence des agents', 'presence agents', 'appel agents', 'presence quotidienne agents'],
  bilans_agents_mensuels: ['bilan mensuel agents', 'bilans mensuels des agents', 'bilan agent'],
  class_teachers: ['affectation enseignant', 'affectations des enseignants', 'titulaire de classe'],
  examens_blancs: ['examens blancs', 'examen blanc', 'bilan examens blancs', 'synthese examens blancs'],
  fin_annee_decisions: ['decision', 'decisions', 'conseil', 'proposition', 'passe', 'redouble', 'abandon', 'transfere', 'decede', 'admis', 'fin d annee']
};

/** Alias generiques : ne determinent l'objet que si aucun alias metier specifique n'est present. */
const GENERIC_ALIASES = new Set([
  'effectif', 'inscrit', 'inscrits', 'total', 'nombre', 'valeur', 'score', 'sujet', 'cours',
  'matricule', 'identifiant', 'agent', 'agents', 'compte', 'comptes', 'personnel',
  'major', 'classement', 'examen', 'operation', 'operations', 'recette', 'recettes', 'decision', 'decisions'
]);

/** Index inverse : alias -> { table, specificity }. */
export const OBJECT_INDEX = (() => {
  const idx = new Map();
  for (const table of Object.keys(SCHEMA_CATALOG)) {
    const base = 100;
    idx.set(normalizeText(table), { table, specificity: base });
    idx.set(normalizeText(table.replace(/_/g, ' ')), { table, specificity: base });
    for (const alias of OBJECT_SYNONYMS[table] || []) {
      const k = normalizeText(alias);
      const specificity = GENERIC_ALIASES.has(k) ? 40 : 75 + Math.min(15, k.length);
      if (!idx.has(k) || idx.get(k).specificity < specificity) idx.set(k, { table, specificity });
    }
  }
  return idx;
})();

/** Matrice semantique Action x Objet -> outil (documentation / introspection). */
export const SEMANTIC_MATRIX = {
  count: { students: 'compter_eleves', schools: 'compter_donnees', classes: 'compter_donnees', notes: 'compter_donnees', profiles: 'compter_donnees', presences: 'compter_donnees', '*': 'compter_donnees' },
  list_or_read: { students: 'rechercher_eleve', schools: 'compter_donnees', classes: 'compter_donnees', notes: 'consulter_notes', profiles: 'compter_donnees', presences: 'consulter_absences', pai: 'consulter_pai', '*': 'lire_table' },
  open_ui: { '*': 'naviguer' },
  create: { students: 'ajouter_eleve', matieres: 'ajouter_matiere', mutuelle_cotisations: 'mutuelle_ajouter_cotisation', mutuelle_operations: 'mutuelle_ajouter_operation', '*': 'preparer_ecriture' },
  update_or_grade: { notes: 'saisir_note', students: 'modifier_eleve', matieres: 'modifier_matiere', fin_annee_decisions: 'decision_fin_annee', profiles: 'gerer_acces_assistant', '*': 'preparer_ecriture' },
  attendance: { presences: 'pointer_absence', '*': 'pointer_absence' },
  delete: { students: 'supprimer_eleve', matieres: 'supprimer_matiere', mutuelle_cotisations: 'mutuelle_annuler_cotisation', '*': 'preparer_ecriture' },
  export: { '*': 'exporter_pdf' }
};

/** Export de compatibilite : la matrice semantique remplace l'ancienne liste de regles par phrase. */
export const INTENT_RULES = Object.entries(SEMANTIC_MATRIX).map(([action, map]) => ({
  action, tool: map['*'], objects: map
}));

// ---------------------------------------------------------------------------
// Axe 3 : extraction des filtres
// ---------------------------------------------------------------------------

const POLITE_RE = /\b(s il te plait|stp|merci|pour moi|je te prie|svp)\b/g;
const CLEAN_NAME_RE = /^(?:de\s+|du\s+|d\s+|des\s+|la\s+|le\s+|les\s+|l\s+|l'|au\s+|aux\s+|a\s+|pour\s+|dans\s+|sur\s+|cette\s+|ce\s+|mon\s+|ma\s+|mes\s+)+/i;

function cleanEntity(s) {
  return String(s || '')
    .replace(POLITE_RE, '')
    .replace(/\s+/g, ' ')
    .replace(CLEAN_NAME_RE, '')
    .replace(/[?.!]+$/g, '')
    .trim();
}

function extractTerm(c, memory) {
  const m = c.match(/\b(t\s?([123])|trimestre\s?([123])|(premier|deuxieme|troisieme|1er|2eme|3eme)\s+trimestre)\b/);
  if (m) {
    if (m[1] && /^t\s?\d$/.test(m[1])) return Number(m[1].replace(/\s/g, '').slice(1));
    if (m[2]) return Number(m[2]);
    if (m[3]) return Number(m[3]);
    return { premier: 1, '1er': 1, deuxieme: 2, '2eme': 2, troisieme: 3, '3eme': 3 }[m[4]] || 1;
  }
  return (memory && memory.lastTerm) || 1;
}

function extractDemi(c) {
  if (/journee|toute la journee/.test(c)) return 'journee';
  if (/\bsoir|soiree|apres.?midi|apres midi/.test(c)) return 'soir';
  return 'matin';
}

function extractFormat(c) {
  if (/whatsapp|wa\.me/.test(c)) return 'whatsapp';
  if (/word|docx/.test(c)) return 'word';
  if (/csv|excel|xlsx/.test(c)) return 'excel';
  if (/\bpdf|imprim/.test(c)) return 'pdf';
  return '';
}

/** Filtre ecole : "de l'école Zongo", "pour l'école Alpha", "à l'école ...". */
function extractSchool(c) {
  const m = c.match(/(?:(?:de|dans|pour|a|sur|du)\s+)?(?:l\s+)?(?:ecole|etablissement)\s+(?:de\s+|du\s+|d\s+)?([a-zà-ÿ0-9][a-zà-ÿ0-9' -]{1,})$/);
  if (!m) return '';
  return cleanEntity(m[1].replace(/\b(assistant|ia|active|desactive|masque|utilisateurs?|comptes?|par ecole)\b.*$/, ''));
}

/** Filtre classe : "de la classe CM1", "en classe de CM2", "ma classe". */
function extractClass(c) {
  const m = c.match(/(?:(?:de|dans|pour|sur)\s+)?(?:la\s+|ma\s+|une\s+)?classe\s+(?:de\s+|du\s+)?([a-zà-ÿ0-9][a-zà-ÿ0-9' -]{0,})$/);
  if (!m) return '';
  const val = cleanEntity(m[1].replace(/\b(t\s?[123]|trimestre\s?[123]|au\s+.*|ce\s+matin|ce\s+soir)\b.*$/, ''));
  return val && !/^(eleves?|notes?|absents?|presences?|active|actives)$/.test(val) ? val : '';
}

/** Filtre matiere : "en maths", "matiere lecture", "francais". */
function extractSubject(c) {
  const m = c.match(/(?:en|de|dans|sur|matiere|discipline)\s+([a-zà-ÿ][a-zà-ÿ -]{1,30}?)(?=\s+(?:a|à|pour|au|t\s?\d|trimestre|\d+(?:[.,]\d+)?|ce\s+matin|ce\s+soir|,|;|\b et \b)|$)/);
  if (!m) return '';
  const val = cleanEntity(m[1]);
  const hit = OBJECT_INDEX.get(val);
  return hit && hit.table !== 'matieres' ? '' : val;
}

/** Ordinaux et listes d'eleves : "1er eleve", "10e eleve", "A, B et C". */
function extractStudentTargets(c, clause) {
  const ordinal = c.match(/\b(premier|premiere|1er|1ere|deuxieme|2eme|troisieme|3eme|dixieme|10e|10eme|dernier|derniere)\s+(?:eleve|eleves|apprenant|apprenante)\b/);
  const ordinalNum = ordinal
    ? ({ premier: 1, premiere: 1, '1er': 1, '1ere': 1, deuxieme: 2, '2eme': 2, troisieme: 3, '3eme': 3, dixieme: 10, '10e': 10, '10eme': 10, dernier: -1, derniere: -1 }[ordinal[1]] || null)
    : (c.match(/\b(?:eleve|numeros?)\s+(?:n\s*)?(\d+)(?:er|e|eme)?\b/) ? Number(c.match(/\b(?:eleve|numeros?)\s+(?:n\s*)?(\d+)/)[1]) : null);

  let liste = [];
  const listMatch = String(clause || '').match(/\b(?:eleves?\s+|numeros?\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]*(?:\s*,\s*[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9'-]*)*(?:\s*(?:,|;|\bet\b|\bainsi que\b)\s*[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9'-]*)+)(?:\s+(?:sont\s+)?absents?|\s+absents?|\s+ce\s+matin|\s+ce\s+soir|$)/i);
  if (listMatch && /(,|;|\bet\b)/i.test(listMatch[1])) {
    liste = listMatch[1].split(/\s*(?:,|;|\bet\b|\bainsi que\b)\s*/i).map(s => s.trim()).filter(Boolean);
  }
  const noms = c.match(/\b([A-Z][A-Z'-]{2,}(?:\s+[A-ZÀ-ÿ][a-zà-ÿ'-]+)?)\b/g) || [];
  return { ordinal, ordinalNum, liste, noms };
}

export function extractFilters(clause, c, memory) {
  const norm = c || expandSynonyms(normalizeText(clause));
  const targets = extractStudentTargets(norm, clause);
  return {
    ecole: extractSchool(norm),
    classe: extractClass(norm),
    matiere: extractSubject(norm),
    trimestre: extractTerm(norm, memory),
    demi: extractDemi(norm),
    format: extractFormat(norm),
    ordinaux: targets.liste,
    ordinal: targets.ordinal ? targets.ordinal[0] : '',
    ordinalNum: targets.ordinalNum,
    noms: targets.noms,
    count: 'exact',
    liste: /(liste|noms?|quels?|quelles?|qui sont|donne|affiche|montre)/.test(norm)
  };
}

// ---------------------------------------------------------------------------
// Axe 1 : action + Axe 2 : objet
// ---------------------------------------------------------------------------

const OPEN_VERB_RE = /^(affich\w*|ouvr\w*|montr\w*|va sur|va a|accede a|acceder a|clique sur|ouvre moi|affiche moi|montre moi|ouvrir|aller sur|aller a|je veux voir|je veux afficher|je veux ouvrir|je veux montrer)\b/;
const SCREEN_NOUN_RE = /\b(fiche|feuille synthese|synthese|registre|appel du jour|appel journalier|cahier|bulletin|synoptique|moyennes annuelles|moyenne annuelle|proposition|examen blanc|examens blancs|mutuelle|matieres|statistiques|graphique|comparaison|agents|tableau|dashboard|emploi du temps|ecoles de la ceb|comptes et utilisateurs|suivi des notes)\b/;
const HELP_RE = /^(aide|aidez|aider|help)$|(peux|puis|sais|pouvez|savez)\s*(tu|je|vous)\s*faire|(montre|affiche|donne)[a-z ]*(ce que tu peux faire|tes actions|tes exemples|ton aide|tes fonctionnalites)|^(comment ca marche|comment utiliser l assistant|mode d emploi|actions disponibles|besoin d aide|je ne sais pas quoi faire)$/;
const EXPORT_VERB_RE = /\b(export\w*|telecharg\w*|imprim\w*|partage\w*|envoie\w*|sors|sortir|generer)\b/;
const EXPORT_TARGET_RE = /\b(pdf|excel|xlsx|csv|word|docx|whatsapp|wa\.me|export|imprim|telecharg|partage)\b/;
const COUNT_VERB_RE = /\b(combien|nombre|total|effectif|compt\w*|calcule le nombre|donne le nombre|taille)\b/;
const CREATE_VERB_RE = /\b(ajout\w*|inscr\w*|nouveau|nouvelle|cre\w*|enregistr\w*|sais\w*|payer)\b/;
const DELETE_VERB_RE = /\b(supprim\w*|efface\w*|retire\w*|enleve\w*|delete)\b/;
const GRADE_VERB_RE = /\b(met\w*|sais\w*|enregistr\w*|attribu\w*|donn\w*|note\w*|corrige\w*|evalu\w*|a eu|a obtenu|obtenu)\b/;
const MODIFY_VERB_RE = /\b(modifi\w*|change\w*|corrig\w*|renomm\w*|met\w* a jour|edite\w*)\b/;
const ATTEND_VERB_RE = /\b(marqu\w*|met\w*|point\w*|enregistr\w*|declar\w*|signal\w*)\b/;
const ABSENCE_NOUN_RE = /\b(absent\w*|absence\w*|retard\w*|manquant\w*|manque\w*|pas venu)\b/;
const ACCESS_TOGGLE_RE = /\b(active\w*|desactive\w*|masque\w*|cache\w*|bloque\w*|reactive\w*|autorise\w*|retire\w*|enleve\w*)\b/;
const ACCESS_QUERY_RE = /\b(en attente|pas encore|n a pas|n ont pas|sans acces|sans permission|donne\w*|accorde\w*|active\w*|valide\w*|verifie\w*)\b/;

function wordHit(text, alias) {
  if (!alias) return false;
  const esc = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)${esc}(\\s|$)`).test(text);
}

/** Axe 2 : resout l'objet semantique (table du catalogue) par alias exacts pondérés. */
export function resolveObject(raw, c, role) {
  const sources = [{ text: raw || '', bonus: 10 }, { text: c || '', bonus: 0 }];
  let best = null;
  let bestScore = 0;
  for (const [alias, entry] of OBJECT_INDEX.entries()) {
    let score = 0;
    for (const src of sources) {
      if (wordHit(src.text, alias)) score = Math.max(score, entry.specificity + src.bonus + Math.min(10, alias.length / 2));
      else if (alias.length >= 8 && src.text.includes(alias)) score = Math.max(score, entry.specificity - 20 + src.bonus);
    }
    if (score > bestScore) { bestScore = score; best = entry.table; }
  }
  const screen = findScreen(raw || c || '', role);
  return {
    table: bestScore >= 55 ? best : null,
    score: bestScore,
    screen: screen.score >= 45 ? screen.screen : null,
    screenScore: screen.score
  };
}

/** Axe 1 : classification de l'action (8 actions semantiques + aide/acces). */
export function resolveAction(raw, c, object) {
  const norm = raw || c;
  if (HELP_RE.test(norm)) return 'help';
  if (/\bprepar\w*\b/.test(norm) && /\b(ecriture|modification|suppression|insertion)\b/.test(norm)) return 'prepare_write';
  if (EXPORT_VERB_RE.test(norm) && EXPORT_TARGET_RE.test(norm)) return 'export';
  if (OPEN_VERB_RE.test(norm) && (SCREEN_NOUN_RE.test(norm) || hasScreenKeyword(norm) || (object && object.screen && object.screenScore >= 60)) && !/\b(deplace\w*|edf|esh|handicap\w*|absent\w*|note\w*|calcul\w*|resultat\w*|moyenne\w*|classement\w*|manqu\w*)\b/.test(norm)) return 'open_ui';
  if (/\bsynoptique\b/.test(norm)) return 'open_ui';
  if (/\bassistant\b/.test(norm) && ACCESS_TOGGLE_RE.test(norm) && !/\b(permission|module|comment|est ce que|est il|est elle|statut|quel est)\b/.test(norm)) return 'access';
  if (/\b(compte|comptes|acces|permission)\b/.test(norm) && ACCESS_QUERY_RE.test(norm) && !/\bassistant\b|\bmon role\b|\bmes permissions\b|\bmon profil\b|\bmon acces\b/.test(norm)) return 'access';
  if (COUNT_VERB_RE.test(norm) && !/\b(en|matiere)\s+\d/.test(norm)) return 'count';
  if (ABSENCE_NOUN_RE.test(norm) && ATTEND_VERB_RE.test(norm) && !/\b(combien|nombre|qui sont|affiche|montre)\b/.test(norm)) return 'attendance';
  if (/\bpas venu\b/.test(norm) && !/\b(combien|nombre|liste|qui sont|affiche|montre)\b/.test(norm)) return 'attendance';
  if (DELETE_VERB_RE.test(norm)) return 'delete';
  if ((/\bdecision|conseil\b/.test(norm) && /\b(passe|redouble|abandon|transfere|decede|admis)\b/.test(norm)) || /\b(passe|redouble|abandon|transfere|decede|admis)\b/.test(norm)) return 'update_or_grade';
  if (/\d/.test(norm) && GRADE_VERB_RE.test(norm) && /\b(\ben\b|matiere|note|\d+(?:[.,]\d+)?\s+en\s+[a-z]|[a-z]+\s+\d|\s:\s)/.test(norm)) return 'update_or_grade';
  if (MODIFY_VERB_RE.test(norm)) return 'update_or_grade';
  if (CREATE_VERB_RE.test(norm)) return 'create';
  if (ABSENCE_NOUN_RE.test(norm)) return 'list_or_read';
  if (OPEN_VERB_RE.test(norm) || /\b(affiche|montre|donne|liste|voir|consult\w*|recherche\w*|trouve\w*|cherche\w*)\b/.test(norm)) return 'list_or_read';
  return 'list_or_read';
}

export function resolveSemanticAxes(clause, raw, c, memory, helpers) {
  const normRaw = raw || normalizeText(clause);
  const normC = c || expandSynonyms(normRaw);
  const role = helpers && helpers.role;
  const object = resolveObject(normRaw, normC, role);
  // "effectif de la classe" vise les eleves de la classe, pas la table classes.
  if (object.table === 'classes' && /\beffectif de la classe\b/.test(normRaw)) {
    object.table = 'students';
  }
  const action = resolveAction(normRaw, normC, object);
  const filters = extractFilters(clause, normC, memory);
  return { action, object, filters };
}

// ---------------------------------------------------------------------------
// Constructeurs generiques d'arguments (par axe, jamais par phrase figee)
// ---------------------------------------------------------------------------

function buildAccessArgs(clause, c, axes) {
  const norm = normalizeText(clause);
  const wantsOff = /\b(desactive\w*|masque\w*|cache\w*|bloque\w*|retire\w*|enleve\w*|supprime l assistant)\b/.test(c);
  if (/\bassistant\b/.test(c)) {
    const targetType = /\b(ecole|ecoles)\b/.test(norm) ? 'school' : 'profile';
    let cible = '';
    const pour = norm.match(/(?:pour|au profit de|a)\s+(.+)$/);
    if (pour) cible = pour[1];
    else {
      const ecole = norm.match(/ecole\s+(.+)$/);
      if (ecole) cible = ecole[1];
    }
    cible = cible
      .replace(/^(?:l\s+|la\s+|le\s+|les\s+|un\s+|une\s+)?/, '')
      .replace(/^(?:ecole|utilisateur|utilisatrice|compte|profil|agent|enseignant|enseignante)\s+(?:de\s+|du\s+|d\s+|la\s+|le\s+|un\s+|une\s+)?/, '')
      .replace(/^(?:l\s+|la\s+|le\s+|un\s+|une\s+)/, '')
      .replace(/\b(s il te plait|stp|merci)\b/g, '')
      .trim();
    if (!cible) {
      cible = norm
        .replace(/^(?:active\w*|desactive\w*|masque\w*|cache\w*|affiche\w*|bloque\w*|reactive\w*|autorise\w*|retire\w*|enleve\w*)\s+/, '')
        .replace(/^(?:l\s+)?assistant(?:\s+ia)?\s*/, '')
        .replace(/^(?:de\s+|du\s+|d\s+|a\s+|pour\s+)?/, '')
        .replace(/^(?:l\s+)?ecole\s+/, '')
        .trim();
    }
    return { tool: 'gerer_acces_assistant', args: { targetType, cible, enabled: !wantsOff } };
  }
  const listIntent = /\b(en attente|pas encore|qui n a pas|n ont pas|sans acces|n a pas acces|pas d acces|liste.*compte)\b/.test(norm) && !/\b(donne\w*|accorde\w*|active\w*|valide\w*|verifie si|verifie que)\b/.test(norm);
  let cible = '';
  const patterns = [
    /(?:donne\w*|accorde\w*|active\w*|valide\w*)\s+(?:l\s+)?acces\s+(?:a|pour|de)\s+(.+)$/,
    /(?:donne\w*|accorde\w*|active\w*|valide\w*)\s+(?:le\s+|son\s+)?compte\s+(?:de|a|pour)\s+(.+)$/,
    /verifie\w*\s+(?:si|que|pour)\s+(.+?)(?:\s+(?:a|n a pas|possede|dispose)\b.*|\s+et\s+.*)$/,
    /(?:est ce que|es ce que)\s+(.+?)\s+a acces.*$/,
    /^(?:l\s+|la\s+|le\s+|les\s+)?(.+?)\s+(?:a|n a pas)\s+acces$/,
    /(?:l\s+|la\s+|le\s+|les\s+)?(?:compte|utilisateur|utilisatrice)\s+(.+)$/
  ];
  for (const re of patterns) { const m = norm.match(re); if (m) { cible = m[1].trim(); break; } }
  cible = cleanEntity(cible.replace(/\b(lui|son compte|l acces)\b/g, ''));
  return { tool: 'gerer_acces_compte', args: { cible: listIntent ? '' : cible, action: listIntent ? 'list' : 'activate' } };
}

function buildNavigationArgs(clause, c, axes, helpers) {
  const role = (helpers && helpers.role) || '';
  const cleaned = String(clause || '')
    .replace(OPEN_VERB_RE, '')
    .replace(/^\s*(ma|mon|mes|le|la|les|un|une|l'|l’)\s+/i, '')
    .trim();
  const cleanedNorm = normalizeText(cleaned || clause)
    .replace(/\b(de ma classe|de la classe|de mon ecole|de l ecole|pour ma classe|pour la classe)\b/g, '')
    .replace(/\s+/g, ' ').trim();
  const vocab = findScreen(cleanedNorm || cleaned, role);
  if (vocab.screen && vocab.score >= 45) {
    return { tool: 'naviguer', args: { screen: vocab.screen.label, view: vocab.screen.view } };
  }
  const map = { registre: 'titulaire', cahier: 'titulaire', note: 'titulaire', bulletin: 'titulaire', bilan: 'titulaire', fin: 'titulaire', examen: 'titulaire', effectif: 'directeur', agent: 'chef-personnel', mutuelle: 'chef-ceb', admin: 'admin-principal', statistique: 'statisticien', graphique: 'statisticien', comparaison: 'statisticien', fiche: 'titulaire', synthese: 'titulaire', proposition: 'titulaire' };
  let target = null;
  for (const k in map) if (c.includes(k)) { target = map[k]; break; }
  return { tool: 'naviguer', args: { view: target || 'titulaire' } };
}

function buildExportArgs(raw) {
  if (/whatsapp|wa\.me/.test(raw)) return { tool: 'partager_whatsapp', args: { text: '' } };
  if (/\b(excel|xlsx|csv|word|docx|whatsapp)\b/.test(raw)) {
    return { tool: 'exporter_document', args: { format: extractFormat(raw) } };
  }
  return { tool: 'exporter_pdf', args: {} };
}

function buildCountArgs(clause, raw, c, axes, memory) {
  const { filters } = axes;
  const table = axes.object.table;
  // Interdire routage vers compter_classes si la phrase demande classement/major/premier/etc.
  if (/\b(premier|1er|meilleur|major|dernier|classement|rang)\b/.test(c) && /\b(classe)\b/.test(c)) {
    return { tool: 'classement', args: { trimestre: filters.trimestre || 'T1', top: 1 } };
  }
  if (/\b(avancement|saisie des notes|ecoles? (qui|sans|n ont pas|n a pas)|ecoles? les plus actives|activite des ecoles|suivi des notes|monitoring des notes|n ont pas de notes|sans aucune note)\b/.test(c) && /\b(ecole|ecoles|note|notes)\b/.test(c)) {
    return { tool: 'analyser_avancement_ecoles', args: { trimestre: filters.trimestre } };
  }
  if (table === 'profiles' && /\b(par ecole|repartition|chaque ecole|toutes les ecoles|par etablissement)\b/.test(c)) {
    return { tool: 'utilisateurs_par_ecole', args: { liste: false } };
  }
  // Correctif Bug #1 : toute question de comptage mentionnant filles/garcons/EDF/ESH/edi/eleves
  // doit appeler compter_eleves (avec sexe pour filles/garcons, filtre pour EDF/ESH), jamais compter_classes.
  const isCountQuestion = /\b(combien|nombre|effectif|total|compt)\b/.test(c);
  const mentionsStudentCount = /\b(eleve|eleves|fille|filles|garcon|garcons|edf|edi|esh|handicap)\b/.test(c);
  if (isCountQuestion && mentionsStudentCount) {
    if (/\bfille/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'filles', sexe: 'F' } };
    if (/\bgarcon/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'garcons', sexe: 'M' } };
    if (/\b(edf|edi)\b/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'EDF' } };
    if (/\b(esh|handicap)/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'ESH' } };
    return { tool: 'compter_eleves', args: { filtre: '' } };
  }
  if (table === 'students') {
    if (/\bfille/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'filles', sexe: 'F' } };
    if (/\bgarcon/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'garcons', sexe: 'M' } };
    if (/\b(edf|edi)\b/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'EDF' } };
    if (/\b(esh|handicap)/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'ESH' } };
    const filtre = '';
    return { tool: 'compter_eleves', args: { filtre } };
  }
  // Correctif Bug #1 (suite) : si la phrase mentionne eleves/filles/garcons/EDF/ESH/edi
  // avec un mot de comptage, forcer compter_eleves meme si table !== 'students'.
  if (/\b(combien|effectif|nombre|total)\b/.test(c) && /\b(eleve|eleves|fille|filles|garcon|garcons|edf|edi|esh|handicap)\b/.test(c) && table !== 'students') {
    if (/\bfille/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'filles', sexe: 'F' } };
    if (/\bgarcon/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'garcons', sexe: 'M' } };
    if (/\b(edf|edi)\b/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'EDF' } };
    if (/\b(esh|handicap)/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'ESH' } };
    return { tool: 'compter_eleves', args: { filtre: '' } };
  }
  // Toute table du catalogue est comptable par son nom d'entite (compter_donnees).
  const entity = table && SCHEMA_CATALOG[table] ? table : 'schools';
  const args = { count: 'exact', liste: filters.liste, ecole: filters.ecole, trimestre: filters.trimestre, entity };
  if (entity !== 'schools' && /\bactives?\b/.test(c)) args.active = true;
  if (!['schools', 'classes', 'notes', 'profiles', 'presences', 'students'].includes(entity) && filters.trimestre) {
    args.filters = { trimestre: filters.trimestre };
  }
  return { tool: 'compter_donnees', args };
}

function buildAttendanceArgs(clause, c, axes) {
  const { filters } = axes;
  const norm = normalizeText(clause);
  const txt = String(clause || '')
    .replace(/^(?:marque\w*|mets|mettre|pointe\w*|enregistre\w*|declare\w*)\s+/i, '')
    .replace(/\b(absent\w*|absence\w*|pas venu|venu|n'est|n est|ce matin|cet après-midi|cet apres-midi|ce soir|le soir|aujourd'hui|aujourd hui|du matin|matin|soir|toute la journée|toute la journee|la journée|la journee|les élèves|les eleves|élèves|eleves|élève|eleve|numéro|numero|numéros|numeros|les|le|la)\b/gi, ' ')
    .replace(/^\s*pour\s+/i, '')
    .replace(/\s+/g, ' ').trim();
  const cibles = txt.split(/\s*(?:,|;|\bet\b|\bainsi que\b)\s*/i)
    .map(s => s.replace(/^[-–\s]+|[-–\s]+$/g, '').trim())
    .filter(Boolean);
  const multi = cibles.length > 1 || (filters.ordinaux && filters.ordinaux.length > 1) || /\bmarque\b.*\b(?:,|\bet\b|\bainsi que\b)/.test(c);
  if (multi) {
    return { tool: 'pointer_absences_groupees', args: { cibles: cibles.length > 1 ? cibles : filters.ordinaux, demi: filters.demi } };
  }
  let q = norm.replace(/\b(absent\w*|absence\w*|retard\w*|pointer\w*|pointe\w*|marque\w*|mets|mettre|pas venu|venu|n'est|n est|ce matin|cet apres midi|aujourd hui|aujourd'hui|journee|toute la journee)\b/g, '').replace(/\s+/g, ' ').trim();
  if (!q && axes.memory && axes.memory.lastStudent) {
    const s = axes.memory.lastStudent;
    q = s.full_name || ((s.nom || '') + ' ' + (s.prenom || '')).trim();
  }
  return { tool: 'pointer_absence', args: { eleve: q, demi: filters.demi } };
}

function buildListOrReadArgs(clause, raw, c, axes, memory, helpers) {
  const { filters } = axes;
  const table = axes.object.table;
  const countViewOf = { schools: 'schools', classes: 'classes', notes: 'notes', profiles: 'profiles', presences: 'presences' };
  if (/\b(decouvrir|schema|tables|colonnes|structure)\b/.test(c) && !/\b(lire|donne|combien)\b/.test(c)) return { tool: 'decouvrir_schema', args: {} };
  if (/\bdecrire\b/.test(c) && /\btable\b/.test(c)) {
    const m = c.match(/table\s+(\w+)/);
    return { tool: 'decrire_table', args: { table: m ? m[1] : '' } };
  }
  if (/\b(croise|joindre|relation)\b/.test(c)) {
    const m = c.match(/entre\s+(\w+)\s+et\s+(\w+)/);
    return { tool: 'rechercher_croise', args: { tableA: m ? m[1] : '', tableB: m ? m[2] : '' } };
  }
  if (/\b(contexte|qui suis je|mon role|mon ecole)\b/.test(raw)) return { tool: 'info_contexte', args: {} };
  if (/\bpermission|droit|acces|module\b/.test(c) && /\bmon|mes|profil|role\b/.test(c)) return { tool: 'permissions', args: {} };
  if (/\bverif\w*\b/.test(c) && /\bpermission|acces|droit\b/.test(c)) {
    const m = c.match(/(?:vue|module|acces)\s+(\w[\w-]*)/);
    return { tool: 'verifier_permission', args: { cible: m ? m[1] : clause } };
  }
  if (/\bperimetre|scope|donnees accessibles\b/.test(c)) return { tool: 'perimetre_donnees', args: {} };
  if (/\b(avancement|saisie des notes|suivi des notes|monitoring des notes|ecoles? les plus actives|sans aucune note)\b/.test(c) && /\b(ecole|ecoles|note|notes)\b/.test(c)) {
    return { tool: 'analyser_avancement_ecoles', args: { trimestre: filters.trimestre } };
  }
  if (table === 'profiles' && /\b(par ecole|repartition|chaque ecole|toutes les ecoles|par etablissement)\b/.test(c)) {
    return { tool: 'utilisateurs_par_ecole', args: { liste: filters.liste } };
  }
  if (/\bpai\b|parametres annuels individuels/.test(raw)) return { tool: 'consulter_pai', args: { trimestre: filters.trimestre } };
  if (/\bmutuelle\b/.test(c) && /\bsolde|caisse|tresorerie|transparence|bilan\b/.test(c)) return { tool: 'mutuelle_solde', args: {} };
  if (/\bcotisation/.test(c)) return { tool: 'mutuelle_cotisations', args: {} };
  if (/\bmutuelle\b/.test(c) && /\boperation|don|depense\b/.test(c)) return { tool: 'mutuelle_operations', args: {} };
  if (/\bexamen blanc/.test(c) && /\bnote|resultat|moyenne\b/.test(c)) return { tool: 'notes_examens_blancs', args: {} };
  if (/\bexamen blanc/.test(c)) return { tool: 'examens_blancs', args: {} };
  if (/\bmajor|premier de la classe|meilleur eleve|premiere ecole\b/.test(c)) return { tool: 'classement', args: { trimestre: filters.trimestre, top: 1 } };
  if (/\bclassement|rang\b/.test(c)) return { tool: 'classement', args: { trimestre: filters.trimestre } };
  if (/\bmoyenne\b/.test(c)) return { tool: 'moyenne_classe', args: { trimestre: filters.trimestre } };
  if (/\b(pas de note|sans note|non note|manquante|manquant)\b/.test(c)) return { tool: 'notes_manquantes', args: { trimestre: filters.trimestre } };
  if (/\banomalie/.test(c)) return { tool: 'detecter_anomalies', args: { trimestre: filters.trimestre } };
  if (/\brecommand\w*|actions? a envisager\b/.test(c)) return { tool: 'recommandations', args: { trimestre: filters.trimestre } };
  if (/\bcompar\w*\b/.test(c) && /\btrimestre/.test(c)) return { tool: 'comparer_trimestres', args: { t1: 1, t2: 2 } };
  if (/\bcompar\w*\b/.test(c) && /\becole/.test(c)) return { tool: 'comparer_ecoles', args: { trimestre: filters.trimestre } };
  if (/\bprogression|regression|tendance/.test(c)) return { tool: 'tendances_eleves', args: { t1: 1, t2: 2 } };
  if (/\bbilan general|bilan ceb|synthese\b/.test(c)) return { tool: 'synthese_ceb', args: { trimestre: filters.trimestre } };
  if (/\b(bilan|analyse)\b/.test(c) && /\becole/.test(c)) return { tool: 'analyser_ecole', args: { trimestre: filters.trimestre } };
  if (/\b(bilan|analyse)\b/.test(c) && /\bclasse/.test(c)) return { tool: 'analyser_classe', args: { trimestre: filters.trimestre } };
  if (/\b(bilan|analyse|resultat|performance|difficulte|en echec|faible)\b/.test(c)) return { tool: 'metriques_classe', args: { trimestre: filters.trimestre } };
  if (table === 'students' && /\b(deplace\w*|edf)\b/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'EDF' } };
  if (table === 'students' && /\b(esh|handicap)\b/.test(c)) return { tool: 'compter_eleves', args: { filtre: 'ESH' } };
  if (table === 'presences' && ABSENCE_NOUN_RE.test(c)) return { tool: 'consulter_absences', args: {} };
  if (/\b(consulte\w*|affiche\w*|montre\w*|donne\w*|liste\w*|voir)\b/.test(c) && /\bnotes?\b/.test(c)) return { tool: 'consulter_notes', args: {} };
  if (countViewOf[table]) {
    return { tool: 'compter_donnees', args: { entity: countViewOf[table], liste: true, ecole: filters.ecole, count: 'exact', trimestre: filters.trimestre } };
  }
  if (table === 'students' && /\b(trouve\w*|recherche\w*|cherche\w*|qui est|donne\w*|liste\w*)\b/.test(c)) {
    const q = String(clause || '').replace(/\b(trouve\w*|recherche\w*|cherche\w*|eleve\w*|donne\w*|liste\w*|des|les)\b/gi, '').trim();
    return { tool: 'rechercher_eleve', args: { query: q } };
  }
  // Recherche d'eleve par nom quand aucun objet explicite n'est trouve.
  if (!table && /\b(trouve\w*|recherche\w*|cherche\w*|qui est)\b/.test(c)) {
    const q = String(clause || '').replace(/\b(trouve\w*|recherche\w*|cherche\w*|eleve\w*|donne\w*|liste\w*|des|les)\b/gi, '').trim();
    if (q) return { tool: 'rechercher_eleve', args: { query: q } };
  }
  // Lecture universelle : n'importe quelle table du catalogue peut etre lue par ses filtres.
  if (table && SCHEMA_CATALOG[table]) {
    const f = {};
    if (filters.trimestre) f.trimestre = filters.trimestre;
    return { tool: 'lire_table', args: { table, filters: f, limit: 40 } };
  }
  return null;
}

function buildCreateArgs(clause, c, axes) {
  const table = axes.object.table;
  if (table === 'students') {
    let q = String(clause || '').replace(/\b(ajout\w*|nouveau eleve|nouvel eleve|inscri\w*|creer|eleve\w*)\b/gi, '').trim();
    const genre = /\bfille|feminin\b/i.test(c) ? 'F' : 'M';
    q = q.replace(/\b(fille|garcon|feminin|masculin|m|f)\b/gi, '').replace(/\s+/g, ' ').trim();
    const parts = q.split(/\s+/).filter(Boolean);
    return { tool: 'ajouter_eleve', args: { nom: parts[0] || '', prenom: parts.slice(1).join(' '), genre } };
  }
  if (table === 'matieres') {
    const nom = cleanEntity(String(clause || '').replace(/\b(ajout\w*|nouvelle?|creer|matiere\w*|la|le|les|une)\b/gi, ''));
    return { tool: 'ajouter_matiere', args: { nom: nom || clause } };
  }
  if (table === 'mutuelle_cotisations') {
    const m = c.match(/cotisation.*pour\s+(.+)/i);
    return { tool: 'mutuelle_ajouter_cotisation', args: { agent: m ? m[1].trim() : '', school: '', montant: 3000 } };
  }
  if (table === 'mutuelle_operations') {
    return { tool: 'mutuelle_ajouter_operation', args: { type: /depense/.test(c) ? 'depense' : 'don', school: '', member: '', montant: 0, note: '', categorie: '' } };
  }
  return { tool: 'preparer_ecriture', args: { table: table || 'students', operation: 'insert', values: axes.filters.values || {} } };
}

function buildUpdateArgs(clause, c, axes, memory, helpers) {
  const { filters } = axes;
  const table = axes.object.table;
  const items = helpers && typeof helpers.parseGroupedNotesArgs === 'function'
    ? helpers.parseGroupedNotesArgs(clause, c, filters.trimestre)
    : [];
  if (items.length > 1 && /\b(,|;|\bet\b|:)/.test(clause)) {
    return { tool: 'saisir_notes_groupees', args: { items, trimestre: filters.trimestre } };
  }
  if (/\bexamen blanc/.test(c) && /\bnote|saisir|corriger\b/.test(c)) {
    const noteMatch = c.match(/(\d+(?:[.,]\d+)?)/);
    return { tool: 'examens_blancs_saisir_note', args: { examen: '', eleve: '', matiere: '', note: noteMatch ? parseFloat(noteMatch[1].replace(',', '.')) : 0 } };
  }
  if (/\b(passe|redouble|abandon|transfere|decede|admis)\b/.test(c) || table === 'fin_annee_decisions') {
    const decMatch = c.match(/\b(passe|redouble|abandon|transfere|decede|admis)\b/);
    const decision = decMatch ? decMatch[1] : '';
    let q = normalizeText(clause).replace(/\b(mets|met|enregistre\w*|decide\w*|marque\w*|donne\w*|decision|conseil|fin d annee|passe|redouble|abandon|transfere|decede|admis|eleve\w*|pour|la|le|les|de)\b/gi, '').replace(/\s+/g, ' ').trim();
    if (!q && memory && memory.lastStudent) q = memory.lastStudent.full_name || ((memory.lastStudent.nom || '') + ' ' + (memory.lastStudent.prenom || '')).trim();
    return { tool: 'decision_fin_annee', args: { eleve: q, decision } };
  }
  if (/\bassistant\b/.test(c) || /\bacces\b/.test(c)) return buildAccessArgs(clause, c, axes);
  if (table === 'matieres' && /\b(renomm\w*|modif\w*)/.test(c)) return { tool: 'modifier_matiere', args: { matiere: clause } };
  if (table === 'students' && /\b(modifi\w*|change\w*|corrig\w*|mets a jour|renomm\w*)/.test(c)) {
    const genre = /\bfille|feminin|\bF\b/i.test(c) ? 'F' : (/\bgarcon|masculin|\bM\b/i.test(c) ? 'M' : undefined);
    let status;
    if (/\bredoublant|\bR\b/.test(c)) status = 'Redoublant';
    else if (/\bnouveau|\bN\b/.test(c)) status = 'Nouveau';
    const q = cleanEntity(String(clause || '').replace(/\b(modifi\w*|change\w*|corrig\w*|renomm\w*|mets a jour|eleve\w*|fille|garcon|feminin|masculin|redoublant|nouveau)\b/gi, ''));
    return { tool: 'modifier_eleve', args: { eleve: q || clause, genre, status } };
  }
  if (/\d/.test(c) && /\b(mets|mettre|saisir\w*|note\w*|donne\w*|en\s+[a-z]|matiere\w*|a eu|a obtenu|obtenu)\b/.test(c)) {
    const nameFirst = c.match(/^(.+?)\s+(?:a eu|a obtenu|obtenu|a reçu|a recu)\s+(\d+(?:[.,]\d+)?)\s+en\s+(.+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
    if (nameFirst) {
      const noteVal = parseFloat(nameFirst[2].replace(',', '.'));
      return { tool: 'saisir_note', args: { eleve: nameFirst[1].trim(), matiere: nameFirst[3].trim(), note: noteVal, trimestre: filters.trimestre } };
    }
    const direct = c.match(/\b(?:mets|mettre|saisir\w*|note\w*|donne\w*)\s+(\d+(?:[.,]\d+)?)\s+en\s+([a-zà-ÿ][a-zà-ÿ\s]*?)\s+(?:a|à|pour)\s+(.+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
    if (direct) {
      const noteVal = parseFloat(direct[1].replace(',', '.'));
      let student = direct[3].trim();
      if (!student || /^(cet eleve|cette eleve|le meme eleve|la meme eleve|lui|elle)$/i.test(student)) {
        student = memory && memory.lastStudent ? (memory.lastStudent.full_name || ((memory.lastStudent.nom || '') + ' ' + (memory.lastStudent.prenom || '')).trim()) : student;
      }
      return { tool: 'saisir_note', args: { eleve: student, matiere: direct[2].trim(), note: noteVal, trimestre: filters.trimestre } };
    }
    const noteMatch = c.match(/\b(?:mets|mettre|saisir\w*|note\w*|donne\w*)\s+(\d+(?:[.,]\d+)?)\s*(?:a|à|pour)?\s*(.+?)(?:\s+en\s+|\s+matiere\s+)(.+)/i)
      || c.match(/(.+?)\s+(\d+(?:[.,]\d+)?)\s+en\s+(.+)/i);
    if (noteMatch) {
      const isDirect = /^\d/.test(noteMatch[1]);
      const noteVal = parseFloat((isDirect ? noteMatch[1] : noteMatch[2]).replace(',', '.'));
      const student = (isDirect ? noteMatch[2] : noteMatch[1]).trim();
      const subject = noteMatch[3].trim().replace(/\s+t\s?\d\b.*$/i, '').replace(/\s+trimestre\s*\d.*$/i, '').trim();
      return { tool: 'saisir_note', args: { eleve: student, matiere: subject, note: noteVal, trimestre: filters.trimestre } };
    }
  }
  return { tool: 'preparer_ecriture', args: { table: table || 'students', operation: 'update', values: axes.filters.values || {} } };
}

function buildDeleteArgs(clause, c, axes) {
  const table = axes.object.table;
  if (table === 'students') {
    return { tool: 'supprimer_eleve', args: { query: cleanEntity(String(clause || '').replace(/\b(supprim\w*|efface\w*|delete)\b/gi, '')) } };
  }
  if (table === 'matieres') {
    return { tool: 'supprimer_matiere', args: { matiere: cleanEntity(String(clause || '').replace(/\b(supprim\w*|matiere\w*|la|le|les|une)\b/gi, '')) || clause } };
  }
  if (table === 'mutuelle_cotisations') return { tool: 'mutuelle_annuler_cotisation', args: { cible: clause } };
  return { tool: 'preparer_ecriture', args: { table: table || 'students', operation: 'delete', targetIds: [] } };
}

/**
 * Analyse une commande de notes groupees (plusieurs eleves ou plusieurs matieres).
 * Retourne [{ eleve, matiere, note }].
 */
export function parseGroupedNotesArgs(clause, c, term) {
  const raw = String(clause || '').trim();
  const items = [];
  const pushItem = (eleve, matiere, note) => {
    const e = String(eleve || '').replace(/\b(s il te plait|stp|merci)\b/gi, '').replace(/^(?:a|pour|l|le|la|les|eleve|élève)\s+/i, '').trim();
    const m = String(matiere || '').replace(/^(?:en|de|d'|d’|matiere|matière)\s+/i, '').replace(/\s+(?:au|a|pour)\s+t\s?\d.*$/i, '').replace(/\s+(?:au|a)\s+trimestre.*$/i, '').trim();
    const n = parseFloat(String(note).replace(',', '.'));
    if (e && m && !isNaN(n)) items.push({ eleve: e, matiere: m, note: n });
  };
  const headNote = raw.match(/^(?:mets|mettre|saisis|saisir|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\s+(\d+(?:[.,]\d+)?)\s+(?:en\s+|de\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)\s+(?:a|à|pour|aux?)\s+(.+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
  if (headNote) {
    headNote[3].split(/\s*(?:,|;|\bet\b|\bainsi que\b)\s*/i).map(s => s.trim()).filter(Boolean).forEach(e => pushItem(e, headNote[2], headNote[1]));
    if (items.length) return items;
  }
  const segs = raw.split(/\s*;\s*/).filter(Boolean);
  for (const seg of segs) {
    const idx = seg.indexOf(':');
    if (idx > 0) {
      const studentRaw = seg.slice(0, idx).trim();
      const rhs = seg.slice(idx + 1).trim();
      if (studentRaw && /\d/.test(rhs) && !/^\d/.test(studentRaw)) {
        const student = studentRaw.replace(/^(?:pour|a|à)\s+/i, '').replace(/\s+(?:au|a)\s+t\s?\d.*$/i, '').replace(/\s+trimestre\s*\d.*$/i, '').trim();
        let matched = false;
        const pairsRe = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)\s*(?:[:=]\s*|\s+)(\d+(?:[.,]\d+)?)(?=\s*(?:,|;|\bet\b|$))/gi;
        let mm;
        while ((mm = pairsRe.exec(rhs)) !== null) { pushItem(student, mm[1], mm[2]); matched = true; }
        if (matched) continue;
      }
    }
    const eleveFirst = seg.match(/^(?:mets|mettre|saisis|saisir|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\s+(?:a|à|pour)\s+(.+?)\s+(.+)$/i);
    if (eleveFirst) {
      const names = eleveFirst[1].split(/\s*(?:,|;|\bet\b)\s*/i).map(s => s.trim()).filter(Boolean);
      const pairs = [];
      const pairRe = /(\d+(?:[.,]\d+)?)\s*(?:en|de|:)?\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)(?=\s*(?:,|;|\bet\b|$))/gi;
      let m2;
      while ((m2 = pairRe.exec(eleveFirst[2])) !== null) pairs.push({ note: m2[1], matiere: m2[2].trim() });
      if (pairs.length && names.length) {
        names.forEach(n => pairs.forEach(p => pushItem(n, p.matiere, p.note)));
        if (items.length) return items;
      }
    }
  }
  if (items.length) return items;
  const multiSubj = raw.match(/^(?:mets|mettre|saisis|saisir|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\s+(.+?)\s+(?:a|à|pour)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
  if (multiSubj) {
    const pairRe = /(\d+(?:[.,]\d+)?)\s*(?:en|de|:)?\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)(?=\s*(?:,|;|\bet\b|$))/gi;
    let m3;
    while ((m3 = pairRe.exec(multiSubj[1])) !== null) pushItem(multiSubj[2], m3[2], m3[1]);
    if (items.length) return items;
  }
  const simple = raw.match(/^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]+?)\s+(.+)$/);
  if (simple && /\d/.test(simple[2])) {
    const pairsRe = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)(?=\s*(?:,|;|\bet\b|$))/gi;
    let m4;
    while ((m4 = pairsRe.exec(simple[2])) !== null) pushItem(simple[1], m4[1], m4[2]);
    if (items.length) return items;
  }
  return [];
}

export function expandSynonyms(c) {
  let s = expandRef(c);
  const reps = [
    [/faire le point|faire un point|point sur/i, 'bilan'],
    [/a la traine|en retard|faibles|faible/i, 'difficulte'],
    [/pas encore evalue|sans note|non note|pas de note/i, 'notes manquantes'],
    [/risquent de ne pas reussir|risque d echec|risque dechec/i, 'difficulte'],
    [/comment se porte/i, 'bilan'],
    [/resultats/i, 'resultat'],
    [/absences?/i, 'absence'],
    [/inscriptions?/i, 'inscrit'],
    [/filles/i, 'fille'],
    [/garcons/i, 'garcon']
  ];
  reps.forEach(([re, rep]) => { s = s.replace(re, rep); });
  const dict = ['bilan','resultat','difficulte','absence','eleve','classe','matiere','note','moyenne','analyse'];
  s = s.split(/(\s+)/).map(tok => {
    if (tok.trim().length < 4) return tok;
    let best = tok; let bestD = 2;
    dict.forEach(w => {
      if (Math.abs(w.length - tok.length) <= 2) {
        let d = 0; const L = Math.max(w.length, tok.length);
        for (let i = 0; i < L; i++) if (w[i] !== tok[i]) d++;
        if (d < bestD) { bestD = d; best = w; }
      }
    });
    return bestD <= 2 ? best : tok;
  }).join('');
  return s;
}

/** Compatibilite : construction generique d'arguments a partir de l'axe action/objet. */
export function buildIntentArgs(tool, clause, c, memory, helpers) {
  const raw = normalizeText(clause);
  const axes = resolveSemanticAxes(clause, raw, c, memory, helpers);
  switch (tool) {
    case 'aide_profil': return {};
    case 'gerer_acces_assistant':
    case 'gerer_acces_compte': return buildAccessArgs(clause, c, axes).args;
    case 'naviguer': return buildNavigationArgs(clause, c, axes, helpers).args;
    case 'compter_donnees':
    case 'compter_eleves': return buildCountArgs(clause, raw, c, axes, memory).args;
    case 'pointer_absence':
    case 'pointer_absences_groupees': return buildAttendanceArgs(clause, c, axes).args;
    case 'saisir_notes_groupees': return { items: parseGroupedNotesArgs(clause, c, axes.filters.trimestre), trimestre: axes.filters.trimestre };
    case 'saisir_note': return buildUpdateArgs(clause, c, axes, memory, helpers).args;
    case 'analyser_avancement_ecoles': return { trimestre: axes.filters.trimestre };
    case 'consulter_pai': return { trimestre: axes.filters.trimestre };
    case 'classement':
    case 'moyenne_classe':
    case 'notes_manquantes':
    case 'analyser_classe':
    case 'analyser_ecole':
    case 'detecter_anomalies':
    case 'recommandations':
    case 'synthese_ceb':
    case 'comparer_ecoles': return { trimestre: axes.filters.trimestre };
    case 'comparer_trimestres':
    case 'tendances_eleves': return { t1: 1, t2: 2 };
    case 'exporter_document': return { format: extractFormat(raw) };
    case 'partager_whatsapp': return { text: clause };
    case 'decision_fin_annee': return buildUpdateArgs(clause, c, axes, memory, helpers).args;
    default: return {};
  }
}

/** Resolution universelle : Action + Objet/Table + Filtres -> { tool, args } | null. */
export function detectIntentWithRules(clause, memory, helpers = {}) {
  const raw = normalizeText(clause);
  const c = expandSynonyms(raw);
  if (!c) return null;

  // --- CONVERSATIONNEL : salutations et politesses ---
  if (/^(salut|bonjour|bonsoir|merci|au revoir)$/i.test(raw) || /\b(salut|bonjour|bonsoir)\b/.test(raw)) {
    return { tool: 'aide_profil', args: {} };
  }

  // --- NOUVEAU : détecter « premier / major / meilleure classe » avant tout routage automatique ---
  if (/\b(premier|1er|meilleur|major)\b/.test(raw) && /\b(classe)\b/.test(raw)) {
    let term = 'T1';
    const m = raw.match(/\bT(\d)\b/i);
    if (m) term = 'T' + m[1];
    else if (/premier trimestre/.test(raw)) term = 'T1';
    else if (/deuxieme trimestre/.test(raw)) term = 'T2';
    else if (/troisieme trimestre/.test(raw)) term = 'T3';
    return { tool: 'classement', args: { trimestre: term, top: 1 } };
  }

  if (HELP_RE.test(raw)) return { tool: 'aide_profil', args: {} };
  if (/\bprepar\w*\b/.test(raw) && /\b(ecriture|modification|suppression|insertion)\b/.test(raw)) {
    return { tool: 'preparer_ecriture', args: {} };
  }
  // Cloture / arret du mois
  if (/\b(clotur|cloture|arr[eê]t|arreter|valider.*registre).*/i.test(raw) && /\b(mois|mensuel|registre)\b/i.test(raw)) {
    return { tool: 'cloturer_mois', args: {} };
  }

  const axes = resolveSemanticAxes(clause, raw, c, memory, helpers);
  axes.memory = memory;
  const { action, object, filters } = axes;

  if (action === 'export') return buildExportArgs(raw);
  if (action === 'access') return buildAccessArgs(clause, c, axes);
  if (action === 'open_ui') return buildNavigationArgs(clause, c, axes, helpers);
  if (action === 'count') return buildCountArgs(clause, raw, c, axes, memory);
  if (action === 'attendance') {
    if (/\b(combien|nombre|liste|qui sont|affiche|montre)\b/.test(raw)) return { tool: 'consulter_absences', args: {} };
    return buildAttendanceArgs(clause, c, axes);
  }

  // Notes groupees : plusieurs eleves / matieres dans une meme commande.
  const grouped = parseGroupedNotesArgs(clause, c, filters.trimestre);
  if (grouped.length > 1 && /\b\d+(?:[.,]\d+)?\b/.test(raw) && !/\bexamen blanc|pai|absence|absent|retard\b/.test(raw)) {
    return { tool: 'saisir_notes_groupees', args: { items: grouped, trimestre: filters.trimestre } };
  }

  if (action === 'update_or_grade') return buildUpdateArgs(clause, c, axes, memory, helpers);
  if (action === 'create') return buildCreateArgs(clause, c, axes);
  if (action === 'delete') return buildDeleteArgs(clause, c, axes);

  const missing = missingFeatureMessage(clause);
  const hasReadVerb = /\b(affiche\w*|montre\w*|donne\w*|liste\w*|voir|consult\w*|recherche\w*|trouve\w*|cherche\w*|decouvr\w*|decri\w*|compar\w*|analys\w*|bilan|synthese|moyenne|classement)\b/.test(raw);
  if (missing && object.table === 'annees_scolaires' && !hasReadVerb) {
    return { tool: 'signaler_fonctionnalite_absente', args: { texte: clause } };
  }

  const read = buildListOrReadArgs(clause, raw, c, axes, memory, helpers);
  if (read) return read;

  if (missing) return { tool: 'signaler_fonctionnalite_absente', args: { texte: clause } };
  return null;
}
