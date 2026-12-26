// Catalogue de schéma dérivé des migrations Supabase et du code existant.
// Aucune requête réseau : source de vérité locale, alignée sur la base réelle.
// L'accès réel reste soumis aux règles RLS de Supabase.

export const SCHEMA_CATALOG = {
  app_settings: { pk: 'setting_key', columns: ['setting_key', 'setting_value', 'updated_at'], fk: {}, description: 'Paramètres globaux de l application.' },
  annees_scolaires: { pk: 'id', columns: ['id', 'libelle', 'est_active', 'created_at', 'year', 'is_active'], fk: {}, description: 'Années scolaires.' },
  classes: { pk: 'id', columns: ['id', 'name', 'level', 'school_id', 'titulaire_id', 'year', 'subjects', 'created_at'], fk: { school_id: 'schools.id', titulaire_id: 'profiles.id' }, description: 'Classes d une école.' },
  schools: { pk: 'id', columns: ['id', 'name', 'ceb', 'director_name', 'address', 'created_at'], fk: {}, description: 'Écoles.' },
  profiles: { pk: 'id', columns: ['id', 'identifiant', 'full_name', 'whatsapp_phone', 'role', 'school_id', 'class_id', 'followed_schools', 'created_at', 'role_mutuelle'], fk: { school_id: 'schools.id', class_id: 'classes.id' }, description: 'Profils utilisateurs.' },
  students: { pk: 'id', columns: ['id', 'class_id', 'school_id', 'full_name', 'gender', 'status', 'age', 'handicap', 'edi', 'created_at', 'created_by'], fk: { class_id: 'classes.id', school_id: 'schools.id', created_by: 'profiles.id' }, description: 'Élèves.' },
  grades: { pk: 'id', columns: ['id', 'student_id', 'subject_id', 'term', 'value', 'absent', 'evaluator_id', 'exam_blanc_id', 'created_at', 'updated_at'], fk: { student_id: 'students.id', evaluator_id: 'profiles.id', exam_blanc_id: 'exam_blancs.id' }, description: 'Notes d examens blancs.' },
  exam_blancs: { pk: 'id', columns: ['id', 'name', 'class_id', 'school_id', 'term', 'year', 'evaluator_id', 'status', 'created_at'], fk: { class_id: 'classes.id', school_id: 'schools.id', evaluator_id: 'profiles.id' }, description: 'Examens blancs.' },
  exam_blanc_students: { pk: 'id', columns: ['id', 'exam_blanc_id', 'student_id', 'composed'], fk: { exam_blanc_id: 'exam_blancs.id', student_id: 'students.id' }, description: 'Élèves par examen blanc.' },
  evaluator_codes: { pk: 'id', columns: ['id', 'code', 'school_id', 'created_by', 'expires_at', 'max_uses', 'used_count', 'active'], fk: { school_id: 'schools.id', created_by: 'profiles.id' }, description: 'Codes évaluateurs.' },
  convocations: { pk: 'id', columns: ['id', 'title', 'meeting_date', 'location', 'target_roles', 'target_levels', 'message', 'created_by', 'created_at'], fk: { created_by: 'profiles.id' }, description: 'Convocations.' },
  sync_queue: { pk: 'id', columns: ['id', 'user_id', 'table_name', 'action', 'payload', 'created_at', 'processed'], fk: { user_id: 'profiles.id' }, description: 'File de synchronisation.' },
  matieres: { pk: 'id', columns: ['id', 'class_id', 'nom', 'bareme', 'coefficient', 'created_at'], fk: { class_id: 'classes.id' }, description: 'Matières.' },
  notes: { pk: 'id', columns: ['id', 'classe_id', 'eleve_id', 'matiere_id', 'trimestre', 'note', 'bareme', 'created_at', 'updated_at'], fk: { classe_id: 'classes.id', eleve_id: 'students.id', matiere_id: 'matieres.id' }, description: 'Notes scolaires.' },
  presences: { pk: 'id', columns: ['id', 'classe_id', 'ecole_id', 'eleve_id', 'date_jour', 'demi_journee', 'statut', 'mois', 'created_at'], fk: { classe_id: 'classes.id', ecole_id: 'schools.id', eleve_id: 'students.id' }, description: 'Présences et absences.' },
  pai: { pk: 'id', columns: ['id', 'classe_id', 'trimestre', 'created_at', 'effectif_debut_garcons', 'effectif_debut_filles', 'compose_garcons', 'compose_filles'], fk: { classe_id: 'classes.id' }, description: 'Effectifs et données PAI.' },
  registre_configs: { pk: 'id', columns: ['id', 'classe_id', 'mois', 'created_at'], fk: { classe_id: 'classes.id' }, description: 'Configuration du registre.' },
  notes_examens_blancs: { pk: 'id', columns: ['id', 'exam_blanc_id', 'eleve_id', 'matiere_id', 'note', 'created_at', 'updated_at'], fk: { exam_blanc_id: 'exam_blancs.id', eleve_id: 'students.id', matiere_id: 'matieres.id' }, description: 'Notes d examens blancs par matière.' },
  notes_sport_examens_blancs: { pk: 'id', columns: ['id', 'exam_blanc_id', 'eleve_id', 'vitesse', 'saut', 'created_at', 'updated_at'], fk: { exam_blanc_id: 'exam_blancs.id', eleve_id: 'students.id' }, description: 'Performances sportives d examens blancs.' },
  mutuelle_cotisations: { pk: 'id', columns: ['id', 'profile_id', 'agent_name', 'school_id', 'school_name', 'montant', 'date_paiement', 'annee_scolaire', 'recorded_by', 'created_at'], fk: { profile_id: 'profiles.id', recorded_by: 'profiles.id' }, description: 'Cotisations mutuelle.' },
  mutuelle_operations: { pk: 'id', columns: ['id', 'type_operation', 'categorie', 'school_id', 'school_name', 'member_name', 'montant', 'date_operation', 'note', 'annee_scolaire', 'recorded_by', 'created_at'], fk: { recorded_by: 'profiles.id' }, description: 'Opérations mutuelle (dons, dépenses).' },
  presences_agents: { pk: 'id', columns: ['id', 'heure', 'jour', 'present', 'absent', 'heure_appel', 'mesures_prises', 'references_pieces'], fk: {}, description: 'Présences des agents.' },
  bilans_agents_mensuels: { pk: 'id', columns: ['id'], fk: {}, description: 'Bilans mensuels des agents.' },
  class_teachers: { pk: 'id', columns: ['id', 'class_id', 'teacher_id'], fk: { class_id: 'classes.id', teacher_id: 'profiles.id' }, description: 'Affectation des enseignants aux classes.' },
  examens_blancs: { pk: 'id', columns: ['id', 'classe_id', 'ecole_id', 'created_at'], fk: { classe_id: 'classes.id', ecole_id: 'schools.id' }, description: 'Examens blancs (variante).' },
  fin_annee_decisions: { pk: 'id', columns: ['id'], fk: {}, description: 'Décisions de fin d année.' }
};

export function listTables() {
  return Object.keys(SCHEMA_CATALOG);
}

export function describeTable(name) {
  const t = SCHEMA_CATALOG[name];
  if (!t) return null;
  return { name, ...t };
}

export function relationsOf(name) {
  const t = SCHEMA_CATALOG[name];
  if (!t) return {};
  return t.fk || {};
}

export function isKnownTable(name) {
  return Object.prototype.hasOwnProperty.call(SCHEMA_CATALOG, name);
}