/**
 * Referentiel intelligent de comprehension de l'agent CEB Bagre.
 * Donnees pures + aides. Aucun acces Supabase.
 */

import { normalizeText } from './text.js';

// ---------- Vocabulaire commun ----------
export const COMMON_SYNONYMS = {
  eleve: ['apprenant', 'apprenante', 'enfant', 'etudiant', 'eleves'],
  classe: ['niveau', 'groupe', 'division'],
  ecole: ['etablissement', 'structure', 'lieu de travail'],
  matiere: ['discipline', 'sujet', 'cours', 'matieres'],
  note: ['valeur', 'score', 'evaluation', 'notes'],
  moyenne: ['moy', 'moyenne de classe'],
  absence: ['absent', 'absences', 'retard', 'manquant'],
  registre: ['cahier journal', 'appel', 'presence', 'registre d appel'],
  bulletin: ['bulletins trimestriels', 'bulletins annuels', 'bulletin trimestriel'],
  synthese: ['fiche synthese', 'bilan trimestriel', 'synthese de classe'],
  synoptique: ['tableau synoptique', 'synoptique de classe', 'synoptique d ecole'],
  examen: ['examen blanc', 'examens blancs', 'epreuve'],
  mutuelle: ['caisse', 'cotisation', 'solde', 'bilan mutuelle'],
  cotisation: ['cotiser', 'payer', 'paiement', 'adhesion'],
  operation: ['don', 'depense', 'recette', 'mouvement'],
  agent: ['personnel', 'enseignant', 'directeur', 'agent de bureau'],
  presence: ['present', 'appel'],
  proposition: ['proposition de fin d annee', 'decision fin d annee', 'conseil de classe'],
  difficulte: ['difficultes', 'difficulte rencontree', 'probleme eleve'],
  suggestion: ['suggestions', 'piste', 'conseil pedagogique'],
  annee: ['annee scolaire', 'annee en cours'],
  cloture: ['fermeture', 'arreter', 'cloturer', 'stopper'],
  verrouillage: ['verrouiller', 'verrou', 'bloquer', 'bloque'],
  report: ['rollover', 'report automatique', 'passage', 'passants'],
  statistique: ['stats', 'bilan', 'analyse', 'resultat'],
  effectif: ['nombre', 'total', 'inscrit', 'inscrits', 'combien'],
  pai: ['effectifs pai', 'debut', 'compose'],
  sport: ['eps', 'vitesse', 'saut', 'fiche sport'],
  carte: ['carte scolaire', 'carte d identite', 'carte cm2'],
  compte: ['utilisateur', 'profil', 'acces', 'role'],
  parametre: ['settings', 'configuration', 'reglage'],
  permission: ['droit', 'acces', 'autorisation', 'module'],
  perimetre: ['scope', 'donnees accessibles', 'zone'],
  contexte: ['qui suis je', 'mon role', 'mon ecole'],
  classement: ['major', 'premier de la classe', 'rang', 'meilleur', 'classement'],
  trimestre: ['t1', 't2', 't3', 'premier trimestre', 'deuxieme trimestre', 'troisieme trimestre'],
  matin: ['matinee', 'ce matin', 'le matin'],
  soir: ['apres-midi', 'apres midi', 'soiree', 'cet apres-midi']
};

// Abréviations
export const ABBREVIATIONS = {
  t1: 'trimestre 1', t2: 'trimestre 2', t3: 'trimestre 3',
  edf: 'eleve deplace force', esh: 'eleve en situation de handicap',
  edi: 'eleve deplace force', eps: 'epreuve de sport', cep: 'certificat d etudes primaires',
  ceb: 'circonscription de l education de base', pai: 'parametres annuels individuels',
  pdf: 'portable document format', csv: 'comma separated values'
};

// Profils et modules
export const PROFILE_MODULES = {
  titulaire: ['ma_classe', 'eleves', 'matieres', 'notes', 'bulletins', 'registre', 'synthese', 'proposition_fin_annee', 'examens_blancs', 'mutuelle', 'exports'],
  directeur: ['ecole', 'classes', 'effectifs', 'registre', 'proposition_fin_annee', 'examens_blancs', 'agents', 'bulletins', 'synthese', 'mutuelle', 'exports', 'annee_scolaire'],
  encadreur: ['ecoles_encadrees', 'registre', 'examens_blancs', 'synthese', 'proposition_fin_annee', 'mutuelle', 'exports'],
  chef_ceb: ['fiche_synthese', 'examens_blancs', 'synoptique', 'synthese_ceb', 'registre', 'agents', 'directeurs', 'proposition_fin_annee', 'mutuelle', 'bureau_mutuelle', 'exports'],
  chef_personnel: ['personnel', 'bilans_agents', 'mutuelle', 'exports'],
  statisticien: ['esh_edf', 'mutuelle', 'exports'],
  responsable_examens: ['candidats_cep', 'sport_eps', 'exports'],
  super_admin: ['annee_scolaire', 'comptes', 'ecoles', 'suivi_notes', 'code_ceb', 'cartes_cm2', 'parametres', 'exports'],
  agent_bureau_ceb: ['dashboard']
};

// Intentions -> outils reels
export const INTENT_CATALOG = [
  { intent: 'compter_eleves', tool: 'compter_eleves', synonyms: ['combien d eleves', 'effectif', 'total eleves', 'nombre d eleves', 'inscrits'] },
  { intent: 'rechercher_eleve', tool: 'rechercher_eleve', synonyms: ['trouve eleve', 'cherche eleve', 'recherche eleve'] },
  { intent: 'ajouter_eleve', tool: 'ajouter_eleve', synonyms: ['ajoute eleve', 'nouveau eleve', 'creer eleve'] },
  { intent: 'supprimer_eleve', tool: 'supprimer_eleve', synonyms: ['supprime eleve', 'efface eleve', 'delete eleve'], confirmation: true },
  { intent: 'ajouter_matiere', tool: 'ajouter_matiere', synonyms: ['ajoute matiere', 'nouvelle matiere', 'creer matiere'] },
  { intent: 'modifier_matiere', tool: 'modifier_matiere', synonyms: ['modifie matiere', 'renomme matiere'] },
  { intent: 'supprimer_matiere', tool: 'supprimer_matiere', synonyms: ['supprime matiere', 'efface matiere'], confirmation: true },
  { intent: 'saisir_note', tool: 'saisir_note', synonyms: ['mets note', 'saisir note', 'donne note', 'note a'] },
  { intent: 'saisir_notes_multiples', tool: 'saisir_notes_multiples', synonyms: ['dictee notes', 'plusieurs notes', 'notes multiples'] },
  { intent: 'pointer_absence', tool: 'pointer_absence', synonyms: ['absent', 'pointer absence', 'marque absent', 'mettre absent'] },
  { intent: 'notes_manquantes', tool: 'notes_manquantes', synonyms: ['sans note', 'pas de note', 'non note', 'manquantes'] },
  { intent: 'moyenne_classe', tool: 'moyenne_classe', synonyms: ['moyenne', 'moyenne de classe'] },
  { intent: 'classement', tool: 'classement', synonyms: ['major', 'premier', 'rang', 'classement', 'meilleur'] },
  { intent: 'metriques_classe', tool: 'metriques_classe', synonyms: ['bilan classe', 'resultats classe', 'performance'] },
  { intent: 'analyser_classe', tool: 'analyser_classe', synonyms: ['analyse classe', 'bilan classe'] },
  { intent: 'analyser_ecole', tool: 'analyser_ecole', synonyms: ['analyse ecole', 'bilan ecole'] },
  { intent: 'comparer_trimestres', tool: 'comparer_trimestres', synonyms: ['compare trimestres', 'comparaison trimestres'] },
  { intent: 'comparer_ecoles', tool: 'comparer_ecoles', synonyms: ['compare ecoles', 'comparaison ecoles'] },
  { intent: 'tendances_eleves', tool: 'tendances_eleves', synonyms: ['progression', 'regression', 'tendance'] },
  { intent: 'detecter_anomalies', tool: 'detecter_anomalies', synonyms: ['anomalie', 'probleme', 'incoherence'] },
  { intent: 'recommandations', tool: 'recommandations', synonyms: ['recommandation', 'suggestion', 'conseil'] },
  { intent: 'synthese_ceb', tool: 'synthese_ceb', synonyms: ['synthese ceb', 'bilan general', 'bilan ceb'] },
  { intent: 'examens_blancs', tool: 'examens_blancs', synonyms: ['examens blancs', 'liste examens'] },
  { intent: 'notes_examens_blancs', tool: 'notes_examens_blancs', synonyms: ['notes examen blanc'] },
  { intent: 'examens_blancs_saisir_note', tool: 'examens_blancs_saisir_note', synonyms: ['noter examen blanc', 'saisir note examen'] },
  { intent: 'examens_blancs_moyennes', tool: 'examens_blancs_moyennes', synonyms: ['moyennes examen blanc'] },
  { intent: 'mutuelle_solde', tool: 'mutuelle_solde', synonyms: ['solde mutuelle', 'caisse', 'bilan mutuelle'] },
  { intent: 'mutuelle_cotisations', tool: 'mutuelle_cotisations', synonyms: ['cotisations', 'liste cotisations'] },
  { intent: 'mutuelle_operations', tool: 'mutuelle_operations', synonyms: ['operations mutuelle', 'depenses', 'dons'] },
  { intent: 'mutuelle_ajouter_cotisation', tool: 'mutuelle_ajouter_cotisation', synonyms: ['enregistrer cotisation', 'payer cotisation'], confirmation: true },
  { intent: 'mutuelle_ajouter_operation', tool: 'mutuelle_ajouter_operation', synonyms: ['enregistrer operation', 'don', 'depense'], confirmation: true },
  { intent: 'mutuelle_annuler_cotisation', tool: 'mutuelle_annuler_cotisation', synonyms: ['annuler cotisation'], confirmation: true },
  { intent: 'exporter_pdf', tool: 'exporter_pdf', synonyms: ['exporter pdf', 'imprimer', 'telecharger pdf'] },
  { intent: 'partager_whatsapp', tool: 'partager_whatsapp', synonyms: ['whatsapp', 'partager', 'envoyer'] },
  { intent: 'naviguer', tool: 'naviguer', synonyms: ['ouvre', 'affiche', 'montre', 'va', 'accede', 'clique'] },
  { intent: 'scanner_interface', tool: 'scanner_interface', synonyms: ['scan', 'inspecter', 'lister interface'] },
  { intent: 'cliquer_element_ui', tool: 'cliquer_element_ui', synonyms: ['clique', 'ouvrir element'] },
  { intent: 'info_contexte', tool: 'info_contexte', synonyms: ['contexte', 'qui suis je', 'mon role', 'mon ecole'] },
  { intent: 'permissions', tool: 'permissions', synonyms: ['permissions', 'droits', 'acces', 'modules'] },
  { intent: 'verifier_permission', tool: 'verifier_permission', synonyms: ['verifie permission', 'verifie acces'] },
  { intent: 'perimetre_donnees', tool: 'perimetre_donnees', synonyms: ['perimetre', 'scope', 'donnees accessibles'] },
  { intent: 'decouvrir_schema', tool: 'decouvrir_schema', synonyms: ['schema', 'tables', 'colonnes', 'structure'] },
  { intent: 'decrire_table', tool: 'decrire_table', synonyms: ['decrire table'] },
  { intent: 'rechercher_croise', tool: 'rechercher_croise', synonyms: ['croise', 'joindre', 'relation'] },
  { intent: 'resoudre_entite', tool: 'resoudre_entite', synonyms: ['resoudre entite', 'trouver entite'] },
  { intent: 'lire_table', tool: 'lire_table', synonyms: ['lire table', 'lire donnees'] },
  { intent: 'agreger', tool: 'agreger', synonyms: ['agreger', 'statistique', 'compter'] },
  { intent: 'metriques_classe', tool: 'metriques_classe', synonyms: ['metriques', 'bilan'] },
  { intent: 'resumer_donnees', tool: 'resumer_donnees', synonyms: ['resumer', 'resume'] },
  { intent: 'preparer_ecriture', tool: 'preparer_ecriture', synonyms: ['preparer ecriture', 'ecrire', 'modifier donnees'] },
  // Fonctionnalites non accessibles a l'agent (signalees)
  { intent: 'creer_examen_blanc', tool: null, missing: 'Creation d examen blanc non disponible pour l agent.', synonyms: ['creer examen blanc', 'nouvel examen', 'examen blanc numero'] },
  { intent: 'gerer_agents', tool: null, missing: 'Gestion de la presence des agents non disponible pour l agent.', synonyms: ['presence des agents', 'agents', 'bilan agent'] },
  { intent: 'proposition_fin_annee', tool: null, missing: 'Preparation automatique de la proposition de fin d annee non disponible pour l agent.', synonyms: ['proposition de fin d annee', 'propositions fin d annee', 'decision fin d annee'] },
  { intent: 'cloture_annee', tool: null, missing: 'Cloture de l annee scolaire non disponible pour l agent.', synonyms: ['verrouille', 'verrouillage', 'cloture', 'annee scolaire', 'bloquer annee'] },
  { intent: 'gerer_comptes', tool: null, missing: 'Gestion des comptes et ecoles non disponible pour l agent.', synonyms: ['compte utilisateur', 'comptes utilisateurs', 'comptes', 'utilisateurs', 'gestion comptes', 'ecoles de la ceb'] },
  { intent: 'cartes_cm2', tool: null, missing: 'Export des cartes CM2 non disponible pour l agent.', synonyms: ['carte scolaire', 'carte cm2', 'carte d identite'] },
  { intent: 'pai', tool: null, missing: 'Saisie PAI non disponible pour l agent.', synonyms: ['pai', 'effectifs pai'] },
  { intent: 'fiche_synthese_saisie', tool: null, missing: 'Saisie de la fiche synthese non disponible pour l agent.', synonyms: ['fiche synthese', 'saisie synthese'] },
  { intent: 'bulletins', tool: null, missing: 'Generation de bulletins non disponible pour l agent.', synonyms: ['bulletin', 'bulletins trimestriels', 'bulletins annuels'] }
];

// ---------- Helpers ----------

export function buildSynonymMap() {
  const map = {};
  for (const [canonical, variants] of Object.entries(COMMON_SYNONYMS)) {
    map[normalizeText(canonical)] = canonical;
    for (const v of variants) map[normalizeText(v)] = canonical;
  }
  // Les synonymes d'intention ne sont pas injectes dans la map de normalisation
  // pour eviter d'ecraser les formulations attendues par les regles.
  for (const [abbr, full] of Object.entries(ABBREVIATIONS)) {
    map[normalizeText(abbr)] = normalizeText(full);
  }
  return map;
}

export const SYNONYM_MAP = buildSynonymMap();

export function expandSynonyms(text) {
  let s = normalizeText(text);
  // Remplacer les synonymes multi-mots d'abord (plus longs)
  const entries = Object.entries(SYNONYM_MAP)
    .filter(([k]) => k.includes(' '))
    .sort((a, b) => b[0].length - a[0].length);
  for (const [variant, canonical] of entries) {
    const re = new RegExp('(^|\\s)' + variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)', 'g');
    s = s.replace(re, (m, pre, post) => pre + canonical + post);
  }
  // Mono-mots
  s = s.split(/(\s+)/).map(tok => {
    const t = tok.trim();
    if (!t) return tok;
    return SYNONYM_MAP[t] ? tok.replace(t, SYNONYM_MAP[t]) : tok;
  }).join('');
  return s;
}

export function missingFeatureMessage(text) {
  const c = normalizeText(text);
  for (const e of INTENT_CATALOG) {
    if (!e.tool && e.missing) {
      const keys = (e.synonyms || []).concat([e.intent.replace(/_/g, ' ')]);
      if (keys.some(k => c.includes(normalizeText(k)))) return e.missing;
    }
  }
  return null;
}

export function updateContextFromText(text, memory) {
  const m = memory || {};
  const c = normalizeText(text);
  const tm = c.match(/t\s?(\d)|trimestre\s?(\d)/);
  if (tm) {
    const t = Number(tm[1] || tm[2]);
    if (t >= 1 && t <= 3) m.lastTerm = t;
  }
  if (/pareil|idem|meme|aussi|et pour|et le|et la/.test(c) && m.lastTerm == null) {
    // keep previous
  }
  // follow-up trimestre: "et pour le T2" -> handled by caller using lastTerm if no explicit
  m.lastView = m.lastView || null;
  return m;
}

export function isContextFollowup(text) {
  const c = normalizeText(text);
  if (!c) return false;
  // Si la phrase contient une action explicite de saisie de note, ce n'est pas un suivi contextuel.
  if (/\b(mets|mettre|saisir\w*|note\w*|donne\w*)\b/.test(c) && /\d/.test(c)) return false;
  if (/^(et|aussi|pareil|idem|meme|compare)\b/.test(c)) return true;
  if (/pour le t\d|pour le trimestre|pour l examen|pour la classe/.test(c)) return true;
  if (/\b(aussi|pareil|idem|meme|encore|maintenant|de meme)\b/.test(c)) return true;
  return false;
}

export function resolveFollowupTerm(text, memory) {
  const c = normalizeText(text);
  const tm = c.match(/t\s?(\d)|trimestre\s?(\d)/);
  if (tm) return Number(tm[1] || tm[2]);
  if (memory && memory.lastTerm) return memory.lastTerm;
  return 1;
}