/**
 * Agent — Auto-correction DOM : attente intelligente des éléments d'interface
 * après un changement de vue (MutationObserver + sondage, jusqu'à 1,5 s).
 */

export function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  try {
    if (el.closest && el.closest('#educ-agent-root')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch (_) {
    return true;
  }
}

function inAgent(el) {
  try { return !!(el && el.closest && el.closest('#educ-agent-root')); } catch (_) { return false; }
}

/** Attend qu'une condition retourne une valeur vraie. */
export function waitForCondition(check, { timeout = 1500, interval = 60, observe = true } = {}) {
  return new Promise(resolve => {
    let done = false;
    let observer = null;
    let timer = null;
    const finish = (value) => {
      if (done) return;
      done = true;
      if (observer) { try { observer.disconnect(); } catch (_) {} }
      if (timer) clearTimeout(timer);
      resolve(value == null ? null : value);
    };
    const run = () => {
      if (done) return;
      try {
        const value = check();
        if (value) { finish(value); return; }
      } catch (_) {}
    };
    run();
    if (done) return;
    if (observe && typeof MutationObserver === 'function' && document.body) {
      try {
        observer = new MutationObserver(run);
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'disabled'] });
      } catch (_) { observer = null; }
    }
    const started = Date.now();
    const poll = () => {
      if (done) return;
      run();
      if (done) return;
      if (Date.now() - started >= timeout) { finish(null); return; }
      timer = setTimeout(poll, interval);
    };
    timer = setTimeout(poll, interval);
    setTimeout(() => finish(null), timeout + 80);
  });
}

/** Attend un sélecteur CSS (hors widget agent). */
export function waitForSelector(selector, options = {}) {
  return waitForCondition(() => {
    const list = Array.from(document.querySelectorAll(selector)).filter(el => !inAgent(el));
    if (!list.length) return null;
    if (options.visible === false) return list[0];
    return list.find(isElementVisible) || list[0];
  }, { timeout: options.timeout ?? 1500, interval: options.interval ?? 60 });
}

/** Attend un bouton par data-action (ou prédicat personnalisé). */
export function waitForAction(action, options = {}) {
  const match = typeof action === 'function'
    ? action
    : (el) => el && el.dataset && el.dataset.action === action;
  return waitForCondition(() => {
    const list = Array.from(document.querySelectorAll('[data-action]')).filter(el => !inAgent(el) && match(el));
    if (!list.length) return null;
    return list.find(isElementVisible) || list[0];
  }, { timeout: options.timeout ?? 1500, interval: options.interval ?? 60 });
}

/** Observe brièvement le DOM et appelle le callback à chaque mutation. */
export function observeDom(onMutation, { timeout = 1500 } = {}) {
  let observer = null;
  let timer = null;
  try {
    if (typeof MutationObserver !== 'function' || !document.body) return () => {};
    observer = new MutationObserver(() => { try { onMutation(); } catch (_) {} });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    timer = setTimeout(() => { try { observer.disconnect(); } catch (_) {} }, timeout);
  } catch (_) {}
  return () => {
    if (timer) clearTimeout(timer);
    if (observer) { try { observer.disconnect(); } catch (_) {} }
  };
}
