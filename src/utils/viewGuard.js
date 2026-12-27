/**
 * Protection de l'ecran : empeche toute vue vide.
 * Une valeur de `state.view` absente de `viewModules` retombe toujours
 * sur une vue valide du profil, puis sur `dashboard`.
 */

export function resolveSafeView(view, fallback, availableViews) {
  const known = availableViews && typeof availableViews === 'object' ? availableViews : {};
  const has = (v) => Boolean(v) && Object.prototype.hasOwnProperty.call(known, v);
  const wanted = String(view || '').trim();
  if (has(wanted)) return wanted;
  const fb = String(fallback || '').trim();
  if (has(fb)) return fb;
  if (has('dashboard')) return 'dashboard';
  if (has('login')) return 'login';
  return wanted || 'dashboard';
}
