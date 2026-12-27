/**
 * Controle d'acces de l'assistant IA.
 * Uniquement disponible pour le Super Admin (et admin principal).
 * Tous les autres rôles n'ont pas accès au bouton flottant.
 */

export function isAssistantEnabled({ profile, school, isDemoMode } = {}) {
  if (isDemoMode) return true;
  const p = profile || {};
  const role = String(p.role || '').trim().toLowerCase().replace(/-/g, '_');
  // Seul le super_admin (et admin principal) a accès
  if (role === 'super_admin') return true;
  // Admin principal par email
  const masterEmail = String(p.email || '').trim().toLowerCase();
  const adminEmail = 'admin@ceb-bagre.edu';
  if (masterEmail === adminEmail) return true;
  // Tous les autres rôles n'ont PAS accès
  return false;
}
