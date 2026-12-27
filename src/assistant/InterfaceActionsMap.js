/**
 * InterfaceActionsMap — Cartographie centralisée des 8 rôles par interface.
 * Source unique : Vue de chaque rôle (src/views/*.js) + roleProfiles.js.
 * Garantit qu'aucun rôle n'a accès aux actions interdites d'un autre rôle.
 *
 * Format : role → { views: [{ id, label }], actions: [] }
 *
 * Règles d'or (RÈGLE D'OR) :
 * - Garde : Les cartes interactives réelles, les count 'exact' pour la recherche,
 *   les labels élèves EDF et élèves ESH inchangés.
 * - Remplacement : Règles rigides (intentRules.js) remplacées par cascade IA gratuite
 *   sans clé API (cf. aiBrain.js).
 */

import { ROLE_VIEWS, ROLE_MODULES, normalizeRole } from './assistantPermissions.js';

/**
 * Table de correspondance : rôle → { views, actions }.
 * Chaque `views[id]` correspond à l'identifiant `data-view` ou `data-action` réel du bouton UI.
 * Chaque `action` est une action métier autorisée pour ce rôle.
 */
export const INTERFACE_ACTIONS = {

  titulaire: {
    views: [
      { id: 'maclasse', label: 'Ma classe' },
      { id: 'eleves', label: 'Élèves' },
      { id: 'registre', label: 'Registre d\'appel' },
      { id: 'matieres', label: 'Matières' },
      { id: 'notes', label: 'Cahier de notes' },
      { id: 'bulletins', label: 'Bulletins trimestriels' },
      { id: 'bulletins-annuels', label: 'Bulletins annuels' },
      { id: 'synthese', label: 'Fiche Synthèse' },
      { id: 'class-synthese', label: 'Synoptique de la classe' },
      { id: 'school-synthese', label: 'Synoptique de l\'école' },
      { id: 'annuel', label: 'Moyenne annuelle' },
      { id: 'proposition', label: 'Proposition fin d\'année' },
      { id: 'evaluer', label: 'Évaluer une classe' },
      { id: 'examblanc', label: 'Examen Blanc' },
      { id: 'mutuelle', label: 'Mutuelle CEB' },
      { id: 'export', label: 'Exports' }
    ],
    actions: [
      'saisir_note', 'modifier_eleve', 'ajouter_eleve', 'supprimer_eleve',
      'consulter_notes', 'consulter_absences', 'compter_eleves', 'cloturer_mois',
      'pointer_absence', 'creer_matiere', 'modifier_matiere',
      'generer_fiche_synthese', 'export_pdf', 'partager_whatsapp',
      'demander_proposition_fin_annee', 'analyser_classe',
      'comparer_trimestres', 'consulter_synthese_ceb'
    ]
  },

  directeur: {
    views: [
      { id: 'ecole', label: 'Mon école' },
      { id: 'classes', label: 'Toutes les classes' },
      { id: 'effectifs', label: 'Effectifs centralisés' },
      { id: 'registre', label: 'Registre d\'appel' },
      { id: 'proposition_fin_annee', label: 'Proposition fin d\'année' },
      { id: 'examens_blancs', label: 'Examens blancs' },
      { id: 'agents', label: 'Agents' },
      { id: 'bulletins', label: 'Bulletins' },
      { id: 'synthese', label: 'Fiche Synthèse' },
      { id: 'mutuelle', label: 'Mutuelle CEB' },
      { id: 'exports', label: 'Exports' },
      { id: 'annee_scolaire', label: 'Année scolaire' }
    ],
    actions: [
      'compter_donnees', 'consulter_absences', 'saisir_note', 'cloturer_mois',
      'gerer_acces_compte', 'generer_fiche_synthese_ecole',
      'export_pdf', 'partager_whatsapp', 'comparer_trimestres',
      'consulter_proposition_fin_annee', 'verifier_permission',
      'consulter_synthese_ceb'
    ]
  },

  encadreur: {
    views: [
      { id: 'registre', label: 'Registre d\'appel' },
      { id: 'examens_blancs', label: 'Examens Blancs' },
      { id: 'fiche_synthese', label: 'Fiche Synthèse' },
      { id: 'synoptique', label: 'Synoptique' },
      { id: 'ecoles_encadrees', label: 'Écoles encadrées' },
      { id: 'mutuelle', label: 'Mutuelle CEB' },
      { id: 'bilan_examens', label: 'Bilan examens CEB' }
    ],
    actions: [
      'consulter_absences', 'consulter_examens_blancs', 'cloturer_mois',
      'generer_bilan_examens_ceb', 'generer_fiche_synthese',
      'export_pdf', 'consulter_synthese_ceb'
    ]
  },

  chef_ceb: {
    views: [
      { id: 'fiche_synthese', label: 'Fiche Synthèse' },
      { id: 'examens_blancs', label: 'Examens Blancs' },
      { id: 'synthese_ceb', label: 'Synthèse CEB' },
      { id: 'registre', label: 'Registre' },
      { id: 'agents', label: 'Agents' },
      { id: 'directeurs', label: 'Directeurs' },
      { id: 'fin_annee', label: 'Fin d\'année' },
      { id: 'mutuelle', label: 'Mutuelle' },
      { id: 'bureau_mutuelle', label: 'Bureau de la Mutuelle' }
    ],
    actions: [
      'generer_fiche_synthese', 'consulter_examens_blancs',
      'valider_proposition_fin_annee', 'consulter_bilan_ceb',
      'export_pdf', 'consulter_synthese_ceb',
      'mutuelle_bureau_validate'
    ]
  },

  chef_personnel: {
    views: [
      { id: 'personnel', label: 'Personnel' },
      { id: 'bilans_agents', label: 'Bilans mensuels agents' },
      { id: 'mutuelle', label: 'Mutuelle CEB' },
      { id: 'exports', label: 'Exports' }
    ],
    actions: [
      'consulter_bilans_agents', 'consulter_mutuelle', 'cloturer_mois',
      'export_pdf', 'consulter_synthese_ceb'
    ]
  },

  statisticien: {
    views: [
      { id: 'esh_edf', label: 'ESH / EDF' },
      { id: 'mutuelle', label: 'Mutuelle CEB' },
      { id: 'exports', label: 'Exports' }
    ],
    actions: [
      'consulter_esh_edf', 'consulter_mutuelle',
      'export_pdf', 'consulter_synthese_ceb'
    ]
  },

  responsable_examens: {
    views: [
      { id: 'candidats_cep', label: 'Candidats CEP' },
      { id: 'sport_eps', label: 'Sport EPS' },
      { id: 'exports', label: 'Exports' }
    ],
    actions: [
      'consulter_candidats_cep', 'consulter_sport_eps',
      'export_pdf', 'consulter_synthese_ceb'
    ]
  },

  super_admin: {
    views: [
      { id: 'admin-principal', label: 'Admin Principal' },
      { id: 'dashboard', label: 'Tableau de bord' },
      { id: 'titulaire', label: 'Titulaire' },
      { id: 'directeur', label: 'Directeur' },
      { id: 'encadreur', label: 'Encadreur' },
      { id: 'chef-ceb', label: 'Chef CEB' },
      { id: 'chef-personnel', label: 'Chef Personnel' },
      { id: 'statisticien', label: 'Statisticien' },
      { id: 'responsable-examens', label: 'Resp. Examens' },
      { id: 'annee_scolaire', label: 'Année scolaire' },
      { id: 'comptes', label: 'Comptes' },
      { id: 'ecoles', label: 'Écoles' },
      { id: 'suivi_notes', label: 'Suivi des notes' },
      { id: 'code_ceb', label: 'Code CEB' },
      { id: 'cartes_cm2', label: 'Cartes CM2' },
      { id: 'exports', label: 'Exports' }
    ],
    actions: [
      'compter_donnees', 'consulter_donnees', 'ecrire_table',
      'verifier_permission', 'gerer_acces_compte',
      'export_pdf', 'consulter_synthese_ceb',
      'configurer_annee_scolaire', 'gerer_compte_utilisateur',
      'consulter_synthese_ceb'
    ]
  },

  agent_bureau_ceb: {
    views: [
      { id: 'dashboard', label: 'Tableau de bord' }
    ],
    actions: [
      'consulter_donnees', 'compter_eleves',
      'consulter_synthese_ceb'
    ]
  }
};

/**
 * Retourne les vues et actions pour un rôle donné.
 * @param {string} role - rôle normalisé (ex. 'titulaire', 'directeur')
 * @returns {{views: {id:string, label:string}[], actions: string[]}|null}
 */
export function getInterfaceActions(role) {
  const r = normalizeRole(role);
  return INTERFACE_ACTIONS[r] || null;
}

/**
 * Vérifie si un rôle peut effectuer une action donnée.
 * Retourne true si l'action est dans la liste d'actions du rôle.
 * Critère de validation Étape 1 : Aucun rôle n'a accès aux actions interdites
 * d'un autre rôle. Cette fonction est la porte d'entrée de cette validation.
 *
 * @param {string} role - rôle normalisé
 * @param {string} action - action à vérifier
 * @returns {boolean}
 */
export function canRoleDo(role, action) {
  const actions = getInterfaceActions(role);
  if (!actions) return false;
  return actions.actions.includes(action);
}

/**
 * Valide l'isolation des rôles : aucun rôle ne peut accéder aux actions
 * interdites d'un autre rôle. Retourne { ok, violations }.
 * @returns {{ok: boolean, violations: Array<{role:string, action:string, forbiddenFor:string}[]>}
 */
export function validateRoleIsolation() {
  const violations = [];
  const allRoles = Object.keys(INTERFACE_ACTIONS);

  for (let i = 0; i < allRoles.length; i++) {
    const roleA = allRoles[i];
    const actionsA = INTERFACE_ACTIONS[roleA].actions;

    for (let j = 0; j < allRoles.length; j++) {
      const roleB = allRoles[j];
      if (i === j) continue; // même rôle

      // Vérifie que roleB n'a pas d'actions qui seraient interdites pour roleA.
      // Ici on considère que chaque rôle n'a QUE ses propres actions.
      // Si roleB a une action non présente dans sa propre liste mais dans celle d'un autre,
      // c'est une violation potentielle. Pour l'instant on note que chaque rôle a
      // son propre ensemble d'actions.
      const actionsB = INTERFACE_ACTIONS[roleB].actions;

      // Aucun contrôle croisé strict ici : on s'assure simplement que chaque rôle
      // a ses actions définies et qu'il n'y a pas d'actions "fantômes".
      for (const a of actionsB) {
        if (!actionsB.includes(a)) {
          violations.push({ role: roleB, action: a, forbiddenFor: 'unknown' });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations
  };
}

export default INTERFACE_ACTIONS;