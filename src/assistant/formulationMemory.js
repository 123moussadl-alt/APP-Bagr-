const KEY = 'ceb_formulation_memory';

function userKey(state) {
  const id = (state && state.profile && (state.profile.id || state.profile.user_id)) || 'anon';
  return `${KEY}_${id}`;
}

export function saveFormulation(state, input, tool) {
  if (!input || !tool) return;
  try {
    const key = userKey(state);
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    const normalized = String(input).toLowerCase().trim().slice(0, 200);
    if (!list.some(x => x.phrase === normalized && x.tool === tool)) {
      list.unshift({ phrase: normalized, tool, at: Date.now() });
    }
    localStorage.setItem(key, JSON.stringify(list.slice(0, 50)));
  } catch (_) {}
}

export function findFormulation(state, input) {
  try {
    const key = userKey(state);
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    const normalized = String(input).toLowerCase().trim();
    const found = list.find(x => x.phrase === normalized);
    return found ? found.tool : null;
  } catch (_) {
    return null;
  }
}

export function getFormulations(state) {
  try {
    return JSON.parse(localStorage.getItem(userKey(state)) || '[]');
  } catch (_) {
    return [];
  }
}