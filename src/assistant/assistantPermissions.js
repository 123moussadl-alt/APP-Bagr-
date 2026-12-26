/**
 * Permissions et perimetres de l'assistant par profil.
 * S'appuie sur la cartographie des interfaces et sur src/utils/permissions.js.
 */

export const ROLE_VIEWS = {
  titulaire: ['titulaire', 'dashboard'],
  directeur: ['directeur', 'titulaire', 'dashboard'],
  encadreur: ['encadreur', 'dashboard'],
  chef_ceb: ['chef-ceb', 'dashboard'],
  chef_personnel: ['chef-personnel', 'dashboard'],
  statisticien: ['statisticien', 'dashboard'],
  responsable_examens: ['responsable-examens', 'dashboard'],
  super_admin: ['admin-principal', 'dashboard', 'titulaire', 'directeur', 'encadreur', 'chef-ceb', 'chef-personnel', 'statisticien', 'responsable-examens'],
  agent_bureau_ceb: ['agent-bureau-ceb', 'dashboard']
};

export const ROLE_MODULES = {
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

export function normalizeRole(role) {
  return String(role || '').trim().toLowerCase().replace('-', '_');
}

export function getDataScope(profile) {
  const p = profile || {};
  const role = normalizeRole(p.role);
  const schoolId = p.school_id || p.ecole_id || null;
  const classId = p.class_id || p.classe_id || null;
  const followed = Array.isArray(p.ecoles_encadrees) ? p.ecoles_encadrees
    : (Array.isArray(p.followed_schools) ? p.followed_schools : []);
  const globalRoles = new Set(['chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens', 'super_admin']);
  return {
    role,
    global: globalRoles.has(role),
    schoolId,
    classId,
    followedSchools: followed.map(String),
    encadreur: role === 'encadreur'
  };
}

export function canAccessView(role, view) {
  const r = normalizeRole(role);
  const v = String(view || '').trim().toLowerCase();
  const allowed = ROLE_VIEWS[r] || ['dashboard'];
  return allowed.includes(v);
}

export function canAccessModule(role, module) {
  const r = normalizeRole(role);
  const mods = ROLE_MODULES[r] || [];
  return mods.includes(String(module || '').trim().toLowerCase());
}

export function listModules(role) {
  const r = normalizeRole(role);
  return (ROLE_MODULES[r] || []).slice();
}

export function listViews(role) {
  const r = normalizeRole(role);
  return (ROLE_VIEWS[r] || ['dashboard']).slice();
}

export function filterByScope(rows, profile, schoolFieldCandidates) {
  const scope = getDataScope(profile);
  if (scope.global) return rows;
  const fields = schoolFieldCandidates || ['school_id', 'ecole_id', 'ecole'];
  const schoolIds = new Set();
  if (scope.schoolId) schoolIds.add(String(scope.schoolId));
  (scope.followedSchools || []).forEach(id => schoolIds.add(String(id)));
  if (!schoolIds.size) return rows;
  return (rows || []).filter(row => {
    let rowSchool = null;
    for (const f of fields) {
      if (row && row[f] != null) { rowSchool = row[f]; break; }
    }
    if (rowSchool == null) return true; // no school info: keep
    return schoolIds.has(String(rowSchool));
  });
}