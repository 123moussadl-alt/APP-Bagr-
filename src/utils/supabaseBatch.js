/**
 * Enregistrement groupé et résilient vers Supabase.
 *
 * Objectif : éviter d'envoyer des dizaines de requêtes simultanées (une par
 * note), ce qui provoque des `TypeError: Failed to fetch` sur les connexions
 * lentes. Les lignes sont envoyées par lots (50 par défaut) et chaque lot est
 * réessayé après un rafraîchissement de session si le réseau a flanché.
 *
 * Aucun schéma, aucune donnée et aucun calcul de notes n'est modifié ici.
 */

const RETRYABLE_PATTERNS = [
  'failed to fetch',
  'fetch failed',
  'networkerror',
  'network error',
  'load failed',
  'timeout',
  'timed out',
  'temporarily unavailable',
  'service unavailable',
  'bad gateway',
  'gateway timeout'
];

export function isRetryableFetchError(error) {
  if (!error) return false;
  if (error.name === 'TypeError') return true;
  const message = String(error.message || error || '').toLowerCase();
  return RETRYABLE_PATTERNS.some(pattern => message.includes(pattern));
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Exécute une opération Supabase et la réessaie si l'erreur est réseau.
 * L'opération doit renvoyer `{ data, error }` (ou une promesse de ce type).
 */
export async function runWithRetry(supabase, operation, options = {}) {
  const attempts = Math.max(1, options.attempts || 3);
  let lastResult = { data: null, error: null };

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const result = await operation();
      if (!result || !result.error) return result || { data: null, error: null };
      lastResult = result;
      if (!isRetryableFetchError(result.error) || attempt === attempts) return result;
    } catch (error) {
      lastResult = { data: null, error };
      if (!isRetryableFetchError(error) || attempt === attempts) return lastResult;
    }

    if (typeof options.onRetry === 'function') {
      try { options.onRetry(attempt, lastResult.error); } catch (_) { /* ignore */ }
    }

    // Sur mobile, une session expirée peut se manifester par un échec réseau.
    try {
      if (supabase && supabase.auth && typeof supabase.auth.refreshSession === 'function') {
        await supabase.auth.refreshSession();
      }
    } catch (_) { /* mode démo / hors ligne : on tente quand même à nouveau */ }

    await wait(400 * attempt);
  }

  return lastResult;
}

export function chunkRows(rows, size = 50) {
  const list = Array.isArray(rows) ? rows : [];
  const chunkSize = Math.max(1, size);
  const chunks = [];
  for (let index = 0; index < list.length; index += chunkSize) {
    chunks.push(list.slice(index, index + chunkSize));
  }
  return chunks;
}

/**
 * Upsert par lots avec reprise automatique.
 * Retourne { ok, saved, failed, error, savedRows }.
 */
export async function upsertInChunks(supabase, table, rows, onConflict, options = {}) {
  const chunks = chunkRows(rows, options.chunkSize || 50);
  let saved = 0;
  let failed = 0;
  const savedRows = [];

  for (const part of chunks) {
    const result = await runWithRetry(
      supabase,
      () => supabase.from(table).upsert(part, { onConflict }),
      options
    );

    if (result && result.error) {
      failed += part.length;
      return { ok: false, saved, failed, error: result.error, savedRows };
    }

    saved += part.length;
    savedRows.push(...part);
  }

  return { ok: true, saved, failed, error: null, savedRows };
}
