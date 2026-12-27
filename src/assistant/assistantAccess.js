/**
 * Controle d'acces de l'assistant IA par abonnement / option.
 * Le drapeau `assistant_enabled` est porte par le compte (`profiles`)
 * ou par l'ecole (`schools`). Le super administrateur et le mode
 * demonstration ont toujours acces.
 */

export function isAssistantEnabled({ profile, school, isDemoMode } = {}) {
  if (isDemoMode) return true;
  const p = profile || {};
  const role = String(p.role || '').trim().toLowerCase().replace(/-/g, '_');
  if (role === 'super_admin') return true;
  if (p.assistant_enabled === true) return true;
  if (p.assistant_enabled === 'true' || p.assistant_enabled === 1) return true;
  if (school && (school.assistant_enabled === true || school.assistant_enabled === 'true' || school.assistant_enabled === 1)) return true;
  return false;
}
