/**
 * Cache instantané pour l'application Educ'CEB Bagré.
 *
 * - mémoire + sessionStorage (vidé à la fermeture de l'onglet)
 * - stale-while-revalidate : rendu immédiat depuis le cache, rafraîchissement
 *   silencieux en arrière-plan, re-render uniquement si les données changent
 * - invalidation immédiate de toutes les clés d'une table après
 *   insert / update / delete / upsert
 */

const MEMORY = new Map();
const INFLIGHT = new Map();
/** Incrémenté à chaque invalidation : une requête déjà lancée ne doit pas
 *  réécrire un résultat devenu obsolète entre-temps. */
const VERSIONS = new Map();
const STORAGE_PREFIX = 'educceb.fastcache.v1:';

function canUseSessionStorage() {
  try {
    return typeof sessionStorage !== 'undefined';
  } catch (error) {
    return false;
  }
}

function clone(value) {
  if (value == null || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') {
    try { return structuredClone(value); } catch (error) { /* fallback ci-dessous */ }
  }
  try { return JSON.parse(JSON.stringify(value)); } catch (error) { return value; }
}

function storageKey(key) {
  return STORAGE_PREFIX + String(key);
}

export function hasCached(key) {
  return MEMORY.has(String(key));
}

/** Retourne une copie : les vues peuvent trier/muter sans abîmer le cache. */
export function getCached(key) {
  const id = String(key);
  if (MEMORY.has(id)) return clone(MEMORY.get(id));
  if (!canUseSessionStorage()) return undefined;
  try {
    const raw = sessionStorage.getItem(storageKey(id));
    if (!raw) return undefined;
    const data = JSON.parse(raw);
    MEMORY.set(id, data);
    return clone(data);
  } catch (error) {
    return undefined;
  }
}

export function setCached(key, data) {
  const id = String(key);
  MEMORY.set(id, clone(data));
  if (!canUseSessionStorage()) return data;
  try {
    sessionStorage.setItem(storageKey(id), JSON.stringify(data));
  } catch (error) {
    // Quota atteint : le cache mémoire reste opérationnel.
  }
  return data;
}

export function clearCached(key) {
  const id = String(key);
  VERSIONS.set(id, (VERSIONS.get(id) || 0) + 1);
  MEMORY.delete(id);
  INFLIGHT.delete(id);
  if (!canUseSessionStorage()) return;
  try { sessionStorage.removeItem(storageKey(id)); } catch (error) { /* ignore */ }
}

export function clearCacheByPrefix(prefix) {
  const target = String(prefix);
  Array.from(MEMORY.keys()).forEach(key => {
    if (key.startsWith(target)) clearCached(key);
  });
  if (!canUseSessionStorage()) return;
  try {
    Object.keys(sessionStorage)
      .filter(key => key.startsWith(STORAGE_PREFIX + target))
      .forEach(key => sessionStorage.removeItem(key));
  } catch (error) { /* ignore */ }
}

/** Construit une clé stable : cacheKey('students', { class_id: 'abc' }). */
export function cacheKey(table, scope = {}) {
  const suffix = Object.entries(scope)
    .filter(([, value]) => value !== '' && value != null)
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
  return `${table}:${suffix}`;
}

/** Clés dérivées d'une table : un changement doit les invalider aussi. */
const DERIVED_PREFIXES = {
  profiles: ['profiles_signature:', 'profiles_conseil:', 'profiles_stamp:', 'director_stamp_context:'],
  students: ['notes:', 'pai:', 'effectifs:', 'presences:', 'notes_examens_blancs:', 'sport:'],
  matieres: ['notes:', 'synthese:', 'bulletin:'],
  notes: ['synthese:', 'bulletin:', 'effectifs:', 'pai:'],
  registre_configs: ['registre:', 'attendance:'],
  presences: ['attendance:', 'registre:'],
  pai: ['effectifs:', 'synthese:']
};

/** Caches composites construits à partir de plusieurs tables. */
const VIEW_CACHE_PREFIXES = [
  'annual:', 'bilan_ceb:', 'bulletin:', 'chef_agents:', 'chef_personnel_reports:',
  'dir_', 'registre_ctx_ceb:', 'responsable_examens_data:', 'schools_followed:', 'synthese:'
];

export function invalidateTable(table) {
  const name = String(table);
  clearCacheByPrefix(`${name}:`);
  (DERIVED_PREFIXES[name] || []).forEach(prefix => clearCacheByPrefix(prefix));
  VIEW_CACHE_PREFIXES.forEach(prefix => clearCacheByPrefix(prefix));
}

export function invalidateKeys(...keys) {
  keys.forEach(key => clearCached(key));
}

/* ---------- Clés partagées (préchargement + vues) ---------- */

export const cacheKeys = {
  classes: schoolId => cacheKey('classes', { school_id: schoolId }),
  students: classId => cacheKey('students', { class_id: classId }),
  matieres: classId => cacheKey('matieres', { class_id: classId }),
  profilesLite: schoolId => cacheKey('profiles', { mode: 'lite', school_id: schoolId }),
  notes: (classId, extra = {}) => cacheKey('notes', { class_id: classId, ...extra }),
  examNotes: examId => cacheKey('notes_examens_blancs', { exam_blanc_id: examId }),
  examBlancs: classId => cacheKey('exam_blancs', { class_id: classId }),
  registre: (classId, extra = {}) => cacheKey('registre_configs', { class_id: classId, ...extra }),
  presences: (classId, extra = {}) => cacheKey('presences', { class_id: classId, ...extra }),
  teachers: classId => cacheKey('class_teachers', { class_id: classId }),
  conseil: schoolId => cacheKey('profiles_conseil', { school_id: schoolId }),
  stamp: (schoolId, name) => cacheKey('profiles_stamp', { school_id: schoolId, name })
};

/* ---------- Stale-while-revalidate ---------- */

function dataChanged(previous, next) {
  if (previous === undefined) return true;
  try {
    return JSON.stringify(previous) !== JSON.stringify(next);
  } catch (error) {
    return true;
  }
}

/**
 * Rafraîchit en arrière-plan. Une seule requête simultanée par clé.
 * `onUpdate` n'est appelé que si les données ont réellement changé.
 */
export async function refreshCached(key, loader, options = {}) {
  const id = String(key);
  if (!options.force && INFLIGHT.has(id)) return INFLIGHT.get(id);
  const version = VERSIONS.get(id) || 0;

  const task = Promise.resolve()
    .then(loader)
    .then(data => {
      // Une mutation est survenue pendant la requête : on ignore le résultat.
      if ((VERSIONS.get(id) || 0) !== version) return { data, changed: false, error: null };
      const previous = getCached(id);
      const changed = dataChanged(previous, data);
      if (changed) setCached(id, data);
      if (changed && typeof options.onUpdate === 'function') options.onUpdate(data);
      return { data, changed, error: null };
    })
    .catch(error => {
      if (typeof options.onError === 'function') options.onError(error);
      return { data: undefined, changed: false, error };
    })
    .finally(() => { if (INFLIGHT.get(id) === task) INFLIGHT.delete(id); });

  INFLIGHT.set(id, task);
  return task;
}

/**
 * Stale-while-revalidate pour une vue entière.
 * Si le cache existe, `render` est appelé SYNCHRONEMENT (aucun spinner).
 * Le render n'est rappelé qu'en arrière-plan et seulement si les données changent.
 */
export async function swrQuery(key, loader, render, options = {}) {
  const id = String(key);
  const cached = options.force ? undefined : getCached(id);
  if (cached !== undefined) {
    render(cached, { fromCache: true });
    refreshCached(id, loader, { onUpdate: options.onUpdate || render, onError: options.onError });
    return cached;
  }
  const result = await refreshCached(id, loader, { force: true, onError: options.onError });
  if (result.error) throw result.error;
  render(result.data, { fromCache: false });
  return result.data;
}

/* ---------- Invalidation automatique des mutations ---------- */

const MUTATION_METHODS = new Set(['insert', 'upsert', 'update', 'delete']);

/** Le battement de cœur `derniere_activite` ne doit pas vider le cache. */
function isHeartbeat(method, args) {
  if (method !== 'update') return false;
  const payload = args && args[0];
  if (!payload || typeof payload !== 'object') return false;
  const columns = Object.keys(payload);
  return columns.length === 1 && columns[0] === 'derniere_activite';
}

function isOfflineReadOnly() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Refuse toute écriture Supabase hors ligne. Le résultat imite un builder
 * PostgREST (chaînable et thenable) pour que les `await ... .select().single()`
 * existants reçoivent simplement `{ error }` sans lever d'exception imprévue.
 */
function offlineMutationResult(table, method) {
  const error = new Error('Hors ligne — lecture seule : enregistrement impossible. Reconnectez-vous à Internet.');
  error.code = 'OFFLINE_READ_ONLY';
  error.table = table;
  error.method = method;
  try {
    window.dispatchEvent(new CustomEvent('educceb:offline-write-blocked', {
      detail: { table, method }
    }));
  } catch (dispatchError) { /* ignore */ }
  const response = Promise.resolve({
    data: null,
    error,
    count: null,
    status: 0,
    statusText: 'OFFLINE_READ_ONLY'
  });
  const proxy = new Proxy(response, {
    get(target, prop) {
      if (prop === 'then' || prop === 'catch' || prop === 'finally') {
        return target[prop].bind(target);
      }
      return () => proxy;
    }
  });
  return proxy;
}

function wrapBuilder(builder, table) {
  if (!builder || typeof builder !== 'object') return builder;
  return new Proxy(builder, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;

      if (MUTATION_METHODS.has(prop)) {
        return (...args) => {
          // Aucune mutation hors ligne : le cache local ne doit jamais
          // remplacer une note enregistrée par un autre enseignant.
          if (isOfflineReadOnly()) return offlineMutationResult(table, prop);
          // Invalidation immédiate, avant même la réponse réseau.
          if (!isHeartbeat(prop, args)) invalidateTable(table);
          const result = value.apply(target, args);
          return result === target ? receiver : wrapBuilder(result, table);
        };
      }

      return (...args) => {
        const result = value.apply(target, args);
        return result === target ? receiver : wrapBuilder(result, table);
      };
    }
  });
}

/**
 * Instrumente le client Supabase une seule fois : chaque mutation invalide
 * immédiatement les clés en cache de sa table.
 */
export function instrumentSupabaseCache(supabase) {
  if (!supabase || supabase.__educCebCacheInstrumented) return supabase;
  const originalFrom = supabase.from.bind(supabase);
  supabase.from = table => wrapBuilder(originalFrom(table), table);
  supabase.__educCebCacheInstrumented = true;
  return supabase;
}
