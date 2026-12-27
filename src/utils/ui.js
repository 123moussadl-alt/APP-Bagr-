/**
 * Petits blocs d'interface partagés (100 % client) :
 * - cartes KPI ;
 * - barre d'accès rapide mobile (une seule par espace) ;
 * - bandeau « 💡 Conseil » refermable ;
 * - garde-fous anti-doublon (un seul partage PDF, un seul bandeau, etc.).
 * Aucune écriture Supabase.
 */

export function kpiCardsHTML(items) {
  const list = (Array.isArray(items) ? items : []).filter(Boolean);
  if (!list.length) return '';
  return `<div class="kpi-grid" data-kpi-grid>${list.map(item => {
    const label = String(item.label || '').toLowerCase();
    // Déterminer le tone selon la carte
    let tone = 'is-green';
    if (label.includes('garçon') || label.includes('garcon')) tone = 'is-neutral';
    else if (label.includes('fille')) tone = 'is-red';
    else if (label.includes('total')) tone = 'is-green';
    // Pas de tone 'sky' pour les effectifs, on garde is-green/is-red/is-green
    const hint = item.hint ? `<span class="kpi-card__hint">${item.hint}</span>` : '';
    // Barre de proportion visuelle en bas de carte
    const value = Number(item.value) || 0;
    const barColor = tone === 'is-red' ? '#dc2626' : tone === 'is-green' ? '#16a34a' : '#64748b';
    const barWidth = Math.min(100, Math.max(0, value / (list[0]?.value || 1) * 100));
    return `<div class="kpi-card ${tone}">
      <span class="kpi-card__badge" style="color:${barColor}">${item.icon || ''}</span>
      <span class="kpi-card__label">${item.label}</span>
      <strong class="kpi-card__value" style="color:${barColor}">${item.value}</strong>
      ${hint}
      <div class="kpi-card__progress-bar" style="width:${barWidth}%;background:${barColor}"></div>
    </div>`;
  }).join('')}</div>`;
}

/**
 * Grille d'accès rapide remplacée par le menu principal.
 * Les fonctionnalités restent accessibles via le tiroir.
 */
export function roleHomeGridHTML(items) {
  return '';
}

export function guideBannerHTML({ key, text }) {
  const storageKey = `ceb.guide.${key}`;
  try {
    if (localStorage.getItem(storageKey) === '1') return '';
  } catch (_) { /* stockage indisponible */ }
  return `<div class="guide-banner" data-guide-banner="${key}"><span class="guide-banner__text">💡 Conseil : ${text}</span><button type="button" class="guide-banner__close" data-dismiss-guide="${key}" aria-label="Fermer le conseil">✕</button></div>`;
}

/**
 * Insère UNE barre d'accès rapide dans `.role-main` (jamais deux).
 * `items`: [{ view, label }] avec des vues déjà présentes dans le menu.
 */
export function mountQuickActions(roleMain, items) {
  if (!roleMain || !Array.isArray(items) || !items.length) return;
  // Aucune barre d'accès rapide en doublon : la navigation passe par le menu
  // principal (tiroir mobile). Les écrans restent ainsi dégagés.
  roleMain.querySelectorAll('[data-quick-actions]').forEach(bar => bar.remove());
}

/** Installe une seule fois les garde-fous anti-doublon et le fermeture des conseils. */
export function installUIGuards() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.__educcebUIGuards) return;
  window.__educcebUIGuards = true;

  const run = () => {
    if (!document.body) return;
    // Un seul bandeau année/trimestre par header.
    document.querySelectorAll('.role-topbar').forEach(topbar => {
      topbar.querySelectorAll('.year-term-badge').forEach((badge, index) => {
        if (index > 0) badge.remove();
      });
    });
    // Un seul bouton « Partager le PDF » par barre d'outils.
    const shareParents = new Set();
    document.querySelectorAll('[data-action="share-pdf"]').forEach(button => {
      if (button.parentElement) shareParents.add(button.parentElement);
    });
    shareParents.forEach(parent => {
      parent.querySelectorAll('[data-action="share-pdf"]').forEach((button, index) => {
        if (index > 0) button.remove();
      });
    });
    // Une seule barre d'accès rapide par espace, jamais avec la barre mobile.
    document.querySelectorAll('.role-layout').forEach(layout => {
      const hasMobileNav = !!layout.querySelector('.mobile-primary-nav');
      layout.querySelectorAll('.role-main').forEach(main => {
        main.querySelectorAll('[data-quick-actions]').forEach((bar, index) => {
          if (index > 0 || hasMobileNav) bar.remove();
        });
      });
    });
    // Un seul bloc KPI et un seul conseil par écran.
    const view = document.getElementById('viewContainer');
    if (view) {
      view.querySelectorAll('[data-kpi-grid]').forEach((grid, index) => {
        if (index > 0) grid.remove();
      });
      const seenGuides = new Set();
      view.querySelectorAll('[data-guide-banner]').forEach(banner => {
        const key = banner.dataset.guideBanner || '';
        if (seenGuides.has(key)) banner.remove();
        else seenGuides.add(key);
      });
    }
    // Aucun badge année/trimestre en dehors de l'en-tête collant.
    document.querySelectorAll('.year-term-badge').forEach(badge => {
      if (!badge.closest('.role-topbar')) badge.remove();
    });
  };

  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      scheduled = false;
      run();
    });
  };

  // Cartes d'accès rapide des écrans d'accueil : elles cliquent le menu réel
  // de l'espace (aucune seconde navigation, aucune duplication de vues).
  document.addEventListener('click', event => {
    const card = event.target.closest && event.target.closest('[data-home-view]');
    if (!card) return;
    const view = card.dataset.homeView;
    const target = document.querySelector(`.role-nav .nav-item[data-view="${view}"]`)
      || document.querySelector(`[data-admin-tab="${view}"]`);
    if (target && !target.disabled && target.style.display !== 'none') {
      target.click();
      window.requestAnimationFrame(() => {
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
      });
    }
  });

  document.addEventListener('click', event => {
    const close = event.target.closest && event.target.closest('[data-dismiss-guide]');
    if (!close) return;
    const banner = close.closest('[data-guide-banner]');
    const key = close.dataset.dismissGuide || (banner && banner.dataset.guideBanner) || '';
    if (key) {
      try { localStorage.setItem(`ceb.guide.${key}`, '1'); } catch (_) { /* stockage indisponible */ }
    }
    if (banner) banner.remove();
  });

  try {
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
  } catch (_) { /* pas d'observateur : garde-fous au chargement seulement */ }
  schedule();
}
