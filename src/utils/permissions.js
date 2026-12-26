/**
 * Règles communes de permissions et de verrouillage de l'année scolaire
 * pour l'assistant et l'application Educ CEB Bagré.
 */

import { isSchoolYearLocked } from './school-year.js';

export const WRITE_ROLES = new Set([
  'titulaire',
  'directeur',
  'encadreur',
  'chef_ceb',
  'chef_personnel',
  'statisticien',
  'responsable_examens',
  'super_admin',
  'agent_bureau_ceb',
  'mutuelle'
]);

export const ADMIN_ROLES = new Set([
  'chef_ceb',
  'super_admin',
  'chef_personnel'
]);

export function getRole(stateOrProfile) {
  if (!stateOrProfile) return '';
  if (typeof stateOrProfile === 'string') return stateOrProfile;
  if (stateOrProfile.profile && stateOrProfile.profile.role) return stateOrProfile.profile.role;
  if (stateOrProfile.role) return stateOrProfile.role;
  return '';
}

export function isWriteRole(role) {
  return WRITE_ROLES.has(role);
}

export function canWrite(stateOrProfile, schoolYear) {
  const role = getRole(stateOrProfile);
  if (!WRITE_ROLES.has(role)) return false;
  const year = schoolYear || (stateOrProfile && stateOrProfile.activeSchoolYear) || (stateOrProfile && stateOrProfile.schoolYear);
  if (isSchoolYearLocked(year)) return false;
  return true;
}

export { isSchoolYearLocked };