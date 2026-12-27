const KEY = 'ceb_misunderstanding_log';

export function logMisunderstanding(state, input) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    const normalized = String(input || '').toLowerCase().replace(/\\s+/g, ' ').trim().slice(0, 200);
    // Remove potential numbers that could be grades or ids? Keep phrase but no names assumed.
    list.unshift({ at: Date.now(), role: (state && state.profile && state.profile.role) || '', phrase: normalized });
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)));
  } catch (_) {}
}

export function getMisunderstandingLog() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch (_) {
    return [];
  }
}