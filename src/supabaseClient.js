import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_PROVINCE_ID,
  NAKAMBE_STORAGE_KEY,
  PROVINCES,
  getProvince,
  normalizeProvinceId,
  getActiveProvince,
  getActiveProvinceId,
  setActiveProvinceId
} from './config/nakambeRegistry.js';

export const ADMIN_MASTER_EMAIL = 'admin@ceb-bagre.bf';

// Base par défaut (province du Boulgou) : compatibilité avec les imports existants.
const defaultProvince = getProvince(DEFAULT_PROVINCE_ID);
export const supabaseUrl = defaultProvince.url;
export const supabaseAnonKey = defaultProvince.anonKey;

export const isDemoMode = !supabaseUrl || !supabaseAnonKey ||
  supabaseUrl.includes('votre-projet') ||
  supabaseAnonKey.includes('votre-cle');

function createMockClient() {
  const mockAuth = {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({
      data: { subscription: { unsubscribe: () => {} } },
      error: null
    }),
    signInWithPassword: async () => ({
      data: null,
      error: { message: 'Mode démonstration : connexion réseau indisponible' }
    }),
    signUp: async () => ({
      data: null,
      error: { message: 'Mode démonstration : inscription réseau indisponible' }
    }),
    signOut: async () => ({ error: null })
  };

  // Chaîne de requête factice : n'importe quelle méthode (select, eq, order,
  // insert, update, delete, upsert, limit, in, single, ...) reste chaînable et
  // le résultat est un thenable qui renvoie des données vides, sans planter.
  const createMockQuery = (single) => {
    const result = single ? { data: null, error: null } : { data: [], error: null };
    const chain = new Proxy(function () {}, {
      get(_target, prop) {
        if (prop === 'then') {
          return (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected);
        }
        if (prop === 'catch') {
          return (onRejected) => Promise.resolve(result).catch(onRejected);
        }
        if (prop === 'single' || prop === 'maybeSingle') {
          return () => createMockQuery(true);
        }
        return () => createMockQuery(single);
      }
    });
    return chain;
  };

  return {
    auth: mockAuth,
    from: () => createMockQuery(false)
  };
}

const demoClient = isDemoMode ? createMockClient() : null;
const clientsByProvince = new Map();

/**
 * Client « base non configurée » : la province (Koulpélogo, Kourittenga) n'a
 * pas de base dédiée. Toute requête renvoie une erreur claire ; on ne bascule
 * JAMAIS sur la base du Boulgou.
 */
function createUnavailableClient(province) {
  const message = `Base Supabase non configurée pour la province ${province.name}. Contactez l'administrateur.`;
  const error = { message };
  const createFailedQuery = (single) => new Proxy(function () {}, {
    get(_target, prop) {
      if (prop === 'then') {
        return (onFulfilled, onRejected) => Promise.resolve(single ? { data: null, error } : { data: null, error }).then(onFulfilled, onRejected);
      }
      if (prop === 'catch') {
        return (onRejected) => Promise.resolve({ data: null, error }).catch(onRejected);
      }
      if (prop === 'single' || prop === 'maybeSingle') {
        return () => createFailedQuery(true);
      }
      return () => createFailedQuery(single);
    }
  });
  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } }, error: null }),
      signInWithPassword: async () => ({ data: null, error }),
      signUp: async () => ({ data: null, error }),
      signOut: async () => ({ error: null })
    },
    from: () => createFailedQuery(false),
    rpc: async () => ({ data: null, error })
  };
}

/** Vrai si l'URL et la clé de la province forment une configuration valide. */
function isValidSupabaseConfig(province) {
  const url = String(province && province.url || '').trim();
  const key = String(province && province.anonKey || '').trim();
  if (!url || !key) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (_) {
    return false;
  }
}

function buildClient(province) {
  if (isDemoMode) return demoClient;
  // Jamais d'appel createClient avec une URL vide ou invalide : l'application
  // doit toujours démarrer, même si une variable d'environnement est absente.
  if (!isValidSupabaseConfig(province)) return createUnavailableClient(province);
  const options = {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  };
  // La session de la base par défaut (Boulgou) garde la clé de stockage
  // historique : aucun utilisateur existant n'est déconnecté.
  if (province.id !== DEFAULT_PROVINCE_ID) {
    options.storageKey = `sb-nakambe-${province.id}-auth-token`;
  }
  try {
    return createClient(String(province.url).trim(), String(province.anonKey).trim(), options);
  } catch (error) {
    console.warn('Client Supabase indisponible pour la province ' + province.name + ' :', error);
    return createUnavailableClient(province);
  }
}

function getClientForProvince(provinceId) {
  const province = getProvince(provinceId);
  if (!clientsByProvince.has(province.id)) {
    clientsByProvince.set(province.id, buildClient(province));
  }
  return clientsByProvince.get(province.id);
}

function safeInitialClient() {
  try {
    return getClientForProvince(getActiveProvinceId());
  } catch (error) {
    console.warn('Client Supabase initial indisponible :', error);
    return createMockClient();
  }
}

export let supabase = safeInitialClient();

// Ré-export pour compatibilité avec les imports existants (source : nakambeRegistry).
export { getActiveProvince, getActiveProvinceId } from './config/nakambeRegistry.js';

/**
 * Bascule dynamique de la province : le client `supabase` exporté change
 * (les imports existants restent inchangés), la session est isolée par
 * province (storageKey) et le choix est mémorisé (localStorage + URL).
 */
export function switchProvince(provinceId) {
  const province = getProvince(normalizeProvinceId(provinceId));
  setActiveProvinceId(province.id);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(NAKAMBE_STORAGE_KEY, province.id);
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.location && window.history && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.set('province', province.id);
      window.history.replaceState(window.history.state, '', url.toString());
    }
  } catch (_) {}
  supabase = getClientForProvince(province.id);
  return getActiveProvince();
}

export function listProvinceConnections() {
  return PROVINCES.map(province => ({
    id: province.id,
    url: province.url,
    usesOwnDatabase: province.usesOwnDatabase
  }));
}

export function toInternalEmail(identifiant) {
  const clean = identifiant.trim().toLowerCase().replace(/\s+/g, '.');
  if (clean.includes('@')) return clean;
  return `${clean}@ceb.local`;
}

export function fromInternalEmail(email) {
  if (!email) return '';
  return email.split('@')[0];
}
