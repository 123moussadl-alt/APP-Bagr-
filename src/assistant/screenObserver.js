/**
 * Observateur d'écran en direct.
 * Lit en temps réel ce qui est affiché à l'écran de l'utilisateur.
 */

export function getActiveRole() {
  try {
    const state = window.__appState || {};
    return state.profile && state.profile.role ? state.profile.role : '';
  } catch (_) { return ''; }
}

export function getOpenTab() {
  try {
    const state = window.__appState || {};
    return state.view || '';
  } catch (_) { return ''; }
}

export function getSelectedContext() {
  try {
    const state = window.__appState || {};
    const ctx = {};
    if (state.profile) {
      ctx.role = state.profile.role || '';
      ctx.class_id = state.profile.class_id || state.profile.classe_id || null;
      ctx.school_id = state.profile.school_id || state.profile.ecole_id || null;
      ctx.ecole_nom = state.profile.ecole_nom || '';
    }
    if (state.activeSchoolYear) ctx.year = state.activeSchoolYear;
    if (state.assistantMemory) {
      ctx.lastStudent = state.assistantMemory.lastStudent || null;
      ctx.lastSubject = state.assistantMemory.lastSubject || null;
      ctx.lastTerm = state.assistantMemory.lastTerm || null;
    }
    return ctx;
  } catch (_) { return {}; }
}

export function getVisibleButtons() {
  const out = [];
  try {
    if (typeof document === 'undefined') return out;
    const els = document.querySelectorAll('button, [role="tab"], a');
    els.forEach(el => {
      const text = (el.textContent || '').trim();
      const label = text.replace(/\s+/g, ' ');
      if (!label) return;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      const visible = rect ? (rect.width > 0 && rect.height > 0) : true;
      if (!visible) return;
      const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return;
      out.push({ tag: el.tagName.toLowerCase(), label, id: el.id || null, dataset: { ...el.dataset } });
    });
  } catch (_) {}
  return out;
}

export function getLiveScreenSnapshot() {
  return {
    role: getActiveRole(),
    view: getOpenTab(),
    context: getSelectedContext(),
    buttons: getVisibleButtons(),
    capturedAt: Date.now()
  };
}

// Resolve elliptical commands using screen context
export function resolveEllipticalCommand(text, snapshot) {
  const t = (text || '').toLowerCase();
  const ctx = (snapshot && snapshot.context) || {};
  const result = { matter: null, trimestre: null, view: null };
  // "mets 8 au premier" -> if a subject is active in notes, use it
  if (/mets\s+\d/.test(t) && ctx.lastSubject) {
    result.matter = ctx.lastSubject;
  }
  if (/exporte\s+ca|exporte\s+ça/i.test(t) && snapshot && snapshot.view) {
    result.view = snapshot.view;
  }
  if (ctx.lastTerm) result.trimestre = ctx.lastTerm;
  return result;
}