/**
 * Navigation UX: hamburger drawer, explicit Retour/Fermer, and mobile back-button guard.
 * Non-invasive: enhances existing role layouts without changing business logic.
 */

const NAV_STACK_KEY = '__educNavStack';
const BASE_STATE_KEY = '__educNavBase';

function stack() {
  if (!Array.isArray(window[NAV_STACK_KEY])) window[NAV_STACK_KEY] = [];
  return window[NAV_STACK_KEY];
}

function isOurState(s) {
  return !!(s && s.__educNav);
}

function ensureBaseState() {
  if (window[BASE_STATE_KEY]) return;
  const base = { ...(history.state || {}), __educNavBase: true };
  try { history.replaceState(base, '', location.href); } catch (_) {}
  window[BASE_STATE_KEY] = true;
}

export function pushNavState(type, payload = {}) {
  ensureBaseState();
  const entry = { __educNav: true, type, id: `${type}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, ...payload };
  stack().push(entry);
  try { history.pushState(entry, '', location.href); } catch (_) {}
  return entry.id;
}

export function popNavState(type, id) {
  const s = stack();
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i].type === type && (!id || s[i].id === id)) {
      s.splice(i, 1);
      // Move browser back if current state matches; otherwise just clean stack.
      if (isOurState(history.state) && history.state.id === (id || s[i]?.id)) {
        try { history.back(); } catch (_) {}
      } else if (isOurState(history.state) && history.state.type === type) {
        try { history.back(); } catch (_) {}
      }
      return true;
    }
  }
  return false;
}

function removeFromStack(type, id) {
  const s = stack();
  const idx = s.findIndex(e => e.type === type && (!id || e.id === id));
  if (idx >= 0) s.splice(idx, 1);
}

function closeTopDrawer() {
  const drawer = document.querySelector('.app-drawer-overlay.open');
  if (!drawer) return false;
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('app-drawer-open');
  const btn = document.querySelector('[data-action="toggle-drawer"][aria-expanded="true"]');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  removeFromStack('drawer');
  return true;
}

function closeTopModal() {
  const preview = document.getElementById('previewOverlay');
  if (preview) {
    removeFromStack('preview');
    if (window.closePreview) { window.closePreview(false); return true; }
    preview.remove(); document.body.classList.remove('preview-open'); return true;
  }
  const student = document.getElementById('studentModalOverlay');
  if (student) { removeFromStack('modal'); student.remove(); return true; }
  const sig = document.getElementById('signatureModalOverlay');
  if (sig) { removeFromStack('modal'); sig.remove(); return true; }
  const overlays = Array.from(document.querySelectorAll('.app-modal-overlay.open, .admin-modal-backdrop.show, #settingsModalOverlay, #backupModalOverlay, #backupOverlay, #settingsOverlay'));
  const top = overlays[overlays.length - 1];
  if (top) {
    removeFromStack('modal');
    if (top.classList.contains('admin-modal-backdrop')) { top.classList.remove('show'); top.setAttribute('aria-hidden', 'true'); }
    else top.remove();
    return true;
  }
  const generic = Array.from(document.querySelectorAll('[data-app-modal="open"]'));
  const g = generic[generic.length - 1];
  if (g) {
    removeFromStack('modal');
    const close = g.querySelector('[data-modal-close], .btn-close, [data-action="close"], [data-student-modal-close]');
    if (close) close.click(); else g.remove();
    return true;
  }
  return false;
}

function isVisibleNavItem(item) {
  if (!item) return false;
  const style = window.getComputedStyle(item);
  return style.display !== 'none' && style.visibility !== 'hidden' && !item.disabled;
}

function goWorkspaceHome() {
  // Click active role nav's first visible item; fallback to no-op.
  const nav = document.querySelector('.role-nav, .app-drawer-nav');
  if (!nav) return false;
  const items = Array.from(nav.querySelectorAll('.nav-item[data-view], .app-drawer-item[data-view]')).filter(isVisibleNavItem);
  if (!items.length) return false;
  const active = items.find(i => i.classList.contains('active'));
  const home = items[0];
  if (active && home && active !== home) {
    home.click();
    return true;
  }
  return false;
}

let popstateInstalled = false;
export function initAppNavigation() {
  ensureBaseState();
  if (popstateInstalled) return;
  popstateInstalled = true;

  window.__educPushPreviewState = () => { pushNavState('preview'); };
  window.__educPopPreviewState = () => {
    removeFromStack('preview');
    try {
      if (isOurState(history.state) && history.state.type === 'preview') {
        window.__educSkipNextPopHome = true;
        history.back();
      }
    } catch (_) {}
  };
  window.__educPushModalState = () => { pushNavState('modal'); };
  window.__educPopModalState = () => {
    removeFromStack('modal');
    try {
      if (isOurState(history.state) && history.state.type === 'modal') {
        window.__educSkipNextPopHome = true;
        history.back();
      }
    } catch (_) {}
  };

  // Trap hardware/phone back button inside the app.
  ensureTrapState();

  window.addEventListener('popstate', () => {
    const st = history.state;
    if (window.__educSkipNextPopHome) {
      window.__educSkipNextPopHome = false;
      // We intentionally moved back from a modal/drawer state to the trap/base state.
      // Do NOT reset active section.
      ensureTrapState();
      return;
    }

    if (isOurState(st)) {
      // Landed on an overlay state - if overlay is missing, clean stack.
      if (st.type === 'drawer' && !document.querySelector('.app-drawer-overlay.open')) removeFromStack('drawer');
      if (st.type === 'preview' && !document.getElementById('previewOverlay')) removeFromStack('preview');
      if (st.type === 'modal' && !document.querySelector('.app-modal-overlay.open, .admin-modal-backdrop.show, #studentModalOverlay, #signatureModalOverlay, #settingsModalOverlay, #backupModalOverlay, #settingsOverlay, #backupOverlay')) removeFromStack('modal');
      return;
    }

    // Back press on base state: close open UI first, then navigate to home section, then allow exit.
    const drawer = document.querySelector('.app-drawer-overlay.open');
    if (drawer) { closeDrawer(drawer, true); ensureTrapState(); return; }
    if (closeTopModal()) { ensureTrapState(); return; }
    if (goWorkspaceHome()) { ensureTrapState(); return; }

    if (!window.__educBackTrapArmed) {
      window.__educBackTrapArmed = true;
      ensureTrapState();
      return;
    }
    window.__educBackTrapArmed = false;
    // allow natural exit
  });

  // Close drawer on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const drawer = document.querySelector('.app-drawer-overlay.open');
    if (drawer) { closeDrawer(drawer, false); return; }
    if (document.getElementById('previewOverlay')) { window.closePreview?.(true); return; }
    if (closeTopModal()) return;
  });
}

function ensureTrapState() {
  // Keep an extra base state so back press can be handled inside app.
  ensureBaseState();
  try {
    if (!isOurState(history.state)) {
      history.pushState({ ...(history.state || {}), __educNavTrap: true }, '', location.href);
    }
  } catch (_) {}
}

function createDrawer(container) {
  if (container.querySelector('.app-drawer-overlay')) return container.querySelector('.app-drawer-overlay');
  const overlay = document.createElement('div');
  overlay.className = 'app-drawer-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.innerHTML = `
    <aside class="app-drawer" role="dialog" aria-modal="true" aria-label="Menu de navigation">
      <div class="app-drawer-header">
        <div class="app-drawer-brand">
          <strong>Educ'CEB Bagré</strong>
          <span class="app-drawer-subtitle"></span>
        </div>
        <button type="button" class="app-drawer-close" aria-label="Fermer le menu">✕</button>
      </div>
      <nav class="app-drawer-nav" aria-label="Sections"></nav>
      <div class="app-drawer-footer"></div>
    </aside>`;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeDrawer(overlay); });
  overlay.querySelector('.app-drawer-close').addEventListener('click', () => closeDrawer(overlay));
  container.appendChild(overlay);
  return overlay;
}

function openDrawer(overlay) {
  if (overlay.classList.contains('open')) return;
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.classList.add('app-drawer-open');
  const btn = document.querySelector('[data-action="toggle-drawer"]');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  // Do NOT push history for drawer open/close: that caused popstate snap-back.
}

function closeDrawer(overlay, _fromPopstate = false) {
  if (!overlay?.classList.contains('open')) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('app-drawer-open');
  const btn = document.querySelector('[data-action="toggle-drawer"]');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  removeFromStack('drawer');
  // Drawer open/close must never manipulate browser history (prevents menu snap-back).
}

function getRoleLabel(container) {
  const brand = container.querySelector('.role-brand span, .app-drawer-subtitle');
  return brand ? brand.textContent.trim() : 'Espace';
}

function mountMobilePrimaryNav(container, sourceItems) {
  if (!container || !sourceItems?.length) return;
  const layout = container.querySelector('.role-layout') || container;
  let bar = layout.querySelector('.mobile-primary-nav');
  if (!bar) {
    bar = document.createElement('nav');
    bar.className = 'mobile-primary-nav';
    bar.setAttribute('aria-label', 'Navigation principale mobile');
    bar.setAttribute('role', 'navigation');
    layout.appendChild(bar);
  }

  const normalized = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const pick = (needles) => sourceItems.find((item) => {
    const haystack = normalized(`${item.dataset.view || ''} ${item.textContent || ''}`);
    return needles.some((needle) => haystack.includes(normalized(needle)));
  });

  const actions = [
    {
      key: 'eleves',
      label: 'Élèves',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>',
      item: pick(['eleve', 'élève', 'effectif', 'classe'])
    },
    {
      key: 'notes',
      label: 'Notes',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" /></svg>',
      item: pick(['notes', 'evaluer', 'évaluer'])
    },
    {
      key: 'registre',
      label: 'Registre',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" /></svg>',
      item: pick(['registre'])
    },
    {
      key: 'synthese',
      label: 'Synthèse',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h18v18H3zM7 16v-3M12 16V9M17 16V6" /></svg>',
      item: pick(['synthèse', 'synthese', 'bilan', 'moyenne'])
    }
  ].filter((action) => action.item);

  bar.innerHTML = '';
  actions.forEach((action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mobile-primary-item';
    button.dataset.mobileView = action.item.dataset.view || action.key;
    button.innerHTML = `${action.icon}<span>${action.label}</span>`;
    button.addEventListener('click', () => {
      action.item.click();
      syncMobilePrimaryNav(container);
    });
    bar.appendChild(button);
  });
  syncMobilePrimaryNav(container);
}

function syncMobilePrimaryNav(container) {
  const layout = container?.querySelector('.role-layout') || container;
  const bar = layout?.querySelector('.mobile-primary-nav');
  if (!bar) return;
  const activeView = layout.querySelector('.role-nav .nav-item.active')?.dataset.view;
  bar.querySelectorAll('[data-mobile-view]').forEach((button) => {
    button.classList.toggle('active', button.dataset.mobileView === activeView);
  });
}

export function enhanceRoleShell(container, options = {}) {
  if (!container) return;
  const layout = container.querySelector('.role-layout') || container;
  if (layout.dataset.shellEnhanced === 'true') {
    const existingItems = Array.from(container.querySelectorAll('.role-nav .nav-item[data-view]'));
    mountMobilePrimaryNav(container, existingItems);
    syncDrawerActive(container);
    ensureRetourButton(container);
    return;
  }
  layout.dataset.shellEnhanced = 'true';
  layout.classList.add('has-app-drawer');

  const topbar = container.querySelector('.role-topbar');
  const sidebar = container.querySelector('.role-sidebar');
  const nav = container.querySelector('.role-nav');
  const roleMain = container.querySelector('.role-main');

  // Add hamburger button
  if (topbar && !topbar.querySelector('[data-action="toggle-drawer"]')) {
    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'app-menu-btn';
    menuBtn.dataset.action = 'toggle-drawer';
    menuBtn.setAttribute('aria-label', 'Ouvrir le menu');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.innerHTML = '<span aria-hidden="true">☰</span><span class="app-menu-label">Menu</span>';
    // Insert as first child of topbar
    topbar.insertBefore(menuBtn, topbar.firstChild);
  }

  const sourceItems = nav ? Array.from(nav.querySelectorAll('.nav-item[data-view]')) : Array.from(container.querySelectorAll('[data-admin-tab]'));
  const hasNav = sourceItems.length > 0;
  mountMobilePrimaryNav(container, sourceItems);

  // Build drawer from existing nav items (or admin tabs)
  let overlay = container.querySelector('.app-drawer-overlay');
  if (hasNav) {
    overlay = createDrawer(layout.classList.contains('role-layout') ? layout : container);
    const drawerNav = overlay.querySelector('.app-drawer-nav');
    const drawerSubtitle = overlay.querySelector('.app-drawer-subtitle');
    const drawerFooter = overlay.querySelector('.app-drawer-footer');
    const roleBrandSpan = container.querySelector('.role-brand span');
    drawerSubtitle.textContent = roleBrandSpan ? roleBrandSpan.textContent.trim() : (options.subtitle || getRoleLabel(container));

    drawerNav.innerHTML = '';
    sourceItems.forEach((item) => {
      const clone = document.createElement('button');
      clone.type = 'button';
      clone.className = nav ? 'app-drawer-item nav-item' : 'app-drawer-item admin-tab-drawer';
      Array.from(item.attributes).forEach(a => {
        if (['class', 'style'].includes(a.name)) return;
        clone.setAttribute(a.name, a.value);
      });
      clone.innerHTML = item.innerHTML;
      clone.classList.toggle('active', item.classList.contains('active'));
      clone.disabled = !!item.disabled || item.style.display === 'none';
      clone.style.display = item.style.display || '';
      clone.addEventListener('click', () => {
        if (clone.disabled || clone.style.display === 'none') return;
        item.click();
        drawerNav.querySelectorAll('.app-drawer-item').forEach(n => n.classList.remove('active'));
        clone.classList.add('active');
        closeDrawer(overlay);
      });
      drawerNav.appendChild(clone);
    });

    drawerFooter.innerHTML = '';
    const logout = container.querySelector('.role-footer .btn-logout, .role-topbar .btn-logout');
    if (logout) {
      const l2 = logout.cloneNode(true);
      l2.style.width = '100%';
      l2.addEventListener('click', (e) => { e.preventDefault(); window.logout?.(); });
      drawerFooter.appendChild(l2);
    }
    container.querySelectorAll('.role-footer .nav-item[onclick], .role-footer button:not(.btn-logout)').forEach(btn => {
      const c = btn.cloneNode(true);
      c.style.width = '100%';
      c.style.marginBottom = '8px';
      c.addEventListener('click', () => {
        const oc = btn.getAttribute('onclick');
        if (oc) { try { new Function(oc)(); } catch(_){} }
        closeDrawer(overlay);
      });
      drawerFooter.insertBefore(c, drawerFooter.firstChild);
    });

    const menuBtn = topbar?.querySelector('[data-action="toggle-drawer"]');
    if (menuBtn) {
      menuBtn.addEventListener('click', () => {
        if (overlay.classList.contains('open')) closeDrawer(overlay); else openDrawer(overlay);
      });
    }

    if (nav) {
      nav.addEventListener('click', (e) => {
        const item = e.target.closest('.nav-item[data-view]');
        if (!item) return;
        const view = item.dataset.view;
        drawerNav.querySelectorAll('.app-drawer-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
        syncMobilePrimaryNav(container);
        closeDrawer(overlay);
      });
    }

    ensureRetourButton(container);
    if (roleMain) {
      const obs = new MutationObserver(() => { ensureRetourButton(container); syncDrawerActive(container); });
      obs.observe(roleMain, { childList: true, subtree: false });
    }
  } else {
    // No nav items (simple workspace): hide hamburger, add Retour to topbar if needed
    const menuBtn = topbar?.querySelector('[data-action="toggle-drawer"]');
    if (menuBtn) menuBtn.style.display = 'none';
    ensureSimpleRetour(container);
  }
}

function syncDrawerActive(container) {
  const overlay = container.querySelector('.app-drawer-overlay');
  const nav = container.querySelector('.role-nav');
  syncMobilePrimaryNav(container);
  if (!overlay || !nav) return;
  const activeView = nav.querySelector('.nav-item.active')?.dataset.view;
  const sourceByView = new Map();
  nav.querySelectorAll('.nav-item[data-view]').forEach(n => sourceByView.set(n.dataset.view, n));
  overlay.querySelectorAll('.app-drawer-item[data-view]').forEach(n => {
    const src = sourceByView.get(n.dataset.view);
    n.classList.toggle('active', n.dataset.view === activeView);
    if (src) {
      n.style.display = src.style.display || '';
      n.disabled = !!src.disabled;
      n.setAttribute('aria-hidden', src.style.display === 'none' ? 'true' : 'false');
    }
  });
}

function getActiveNavItems(container) {
  return Array.from(container.querySelectorAll('.role-nav .nav-item[data-view]'));
}

export function ensureRetourButton(container) {
  const roleMain = container.querySelector('.role-main');
  if (!roleMain) return;
  let bar = roleMain.querySelector('.app-subview-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'app-subview-bar';
    bar.innerHTML = `<button type="button" class="app-retour-btn" data-action="app-retour" aria-label="Retour">← Retour</button><span class="app-subview-title"></span>`;
    roleMain.insertBefore(bar, roleMain.firstChild);
    bar.querySelector('[data-action="app-retour"]').addEventListener('click', () => {
      const items = getActiveNavItems(container).filter(isVisibleNavItem);
      const active = items.find(i => i.classList.contains('active'));
      const home = items[0];
      if (active && home && active !== home) { home.click(); return; }
      try { if (window.history.length > 1) window.history.back(); } catch (_) {}
    });
  }
  const items = getActiveNavItems(container).filter(isVisibleNavItem);
  const active = items.find(i => i.classList.contains('active'));
  const home = items[0];
  const isHome = !active || !home || active === home;
  bar.style.display = isHome ? 'none' : 'flex';
  const title = bar.querySelector('.app-subview-title');
  const pageTitle = container.querySelector('#pageTitle');
  if (title) title.textContent = pageTitle ? pageTitle.textContent : (active?.textContent?.trim() || '');
}

function ensureSimpleRetour(container) {
  const topbar = container.querySelector('.role-topbar');
  if (!topbar) return;
  let btn = topbar.querySelector('[data-action="app-simple-retour"]');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn secondary app-simple-retour';
    btn.dataset.action = 'app-simple-retour';
    btn.textContent = '← Retour';
    btn.setAttribute('aria-label', 'Retour');
    btn.style.display = 'none';
    btn.addEventListener('click', () => {
      if (window.__appSimpleRetour) { window.__appSimpleRetour(); return; }
      try { if (window.history.length > 1) window.history.back(); } catch(_) {}
    });
    const menuBtn = topbar.querySelector('.app-menu-btn');
    if (menuBtn && menuBtn.nextSibling) topbar.insertBefore(btn, menuBtn.nextSibling);
    else topbar.insertBefore(btn, topbar.firstChild);
  }
}

export function markModalOpen(el) {
  if (!el) return;
  el.dataset.appModal = 'open';
  pushNavState('modal', { modalId: el.id || '' });
}
export function markModalClosed(el) {
  if (!el) return;
  delete el.dataset.appModal;
  removeFromStack('modal');
}
