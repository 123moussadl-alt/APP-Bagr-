/**
 * Garde-fous globaux pour les champs numériques (notes) :
 * - la molette / le trackpad ne modifie jamais une valeur déjà saisie ;
 * - le clavier mobile reste numérique/décimal (inputmode="decimal").
 * Aucun calcul de notes n'est touché.
 */

export function installNumberInputGuards() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.__gradeNumberInputGuardsInstalled) return;
  window.__gradeNumberInputGuardsInstalled = true;

  // Molette / trackpad : on retire le focus du champ numérique pour éviter
  // qu'un défilement ne change accidentellement la note déjà saisie.
  document.addEventListener('wheel', () => {
    const el = document.activeElement;
    if (el && el.tagName === 'INPUT' && el.type === 'number') el.blur();
  }, { passive: true });

  // Clavier mobile : attribut décimal sur tous les champs numériques, y
  // compris ceux rendus dynamiquement après le chargement de la page.
  const tag = (el) => {
    if (el && el.tagName === 'INPUT' && el.type === 'number' && !el.getAttribute('inputmode')) {
      el.setAttribute('inputmode', 'decimal');
    }
  };
  document.addEventListener('focusin', (e) => tag(e.target), { passive: true });
  document.querySelectorAll('input[type="number"]').forEach(tag);
}
