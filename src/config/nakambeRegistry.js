/**
 * Annuaire de la Région du Nakambé : 3 provinces, leurs CEB officielles et
 * leur connexion Supabase. Fichier de configuration pur (aucun client créé ici).
 */

const env = import.meta.env || {};

// Clés publiques (publishable) de secours : destinées à être embarquées côté
// client pour que le build déployé fonctionne même sans variables d'env.
export const FALLBACK_SUPABASE_URL = 'https://dbpywqoecppkpsezflcf.supabase.co';
export const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_MRZX8Ivz_V3nHz2nDI1VNQ_PqBqu7QP';

const cleanEnv = value => (typeof value === 'string' ? value.trim() : '');

const DEFAULT_URL = cleanEnv(env.VITE_SUPABASE_URL) || FALLBACK_SUPABASE_URL;
const DEFAULT_KEY = cleanEnv(env.VITE_SUPABASE_ANON_KEY) || FALLBACK_SUPABASE_ANON_KEY;

export const ADMIN_WHATSAPP = import.meta.env.VITE_ADMIN_WHATSAPP || '22657537666';

export const NAKAMBE_REGION = 'Nakambé';
export const NAKAMBE_STORAGE_KEY = 'nakambe_active_province';
export const NAKAMBE_CEB_STORAGE_KEY = 'nakambe_active_ceb';
export const DEFAULT_PROVINCE_ID = 'boulgou';

export const PROVINCES = [
  {
    id: 'boulgou',
    name: 'Boulgou',
    label: 'Province du Boulgou',
    defaultCeb: '',
    url: DEFAULT_URL,
    anonKey: DEFAULT_KEY,
    usesOwnDatabase: true,
    cebs: [
      'CEB de Bagré',
      'CEB de Tenkodogo 1',
      'CEB de Tenkodogo 2',
      'CEB de Tenkodogo 3',
      'CEB de Garango 1',
      'CEB de Garango 2',
      'CEB de Bittou 1',
      'CEB de Bittou 2',
      'CEB de Zabré 1',
      'CEB de Zabré 2',
      'CEB de Bané',
      'CEB de Béguédo',
      'CEB de Bissiga',
      'CEB de Boussouma',
      'CEB de Komtoèga',
      'CEB de Niaogho',
      'CEB de Zonsé',
      'CEB de Zoaga'
    ]
  },
  {
    id: 'koulpelogo',
    name: 'Koulpélogo',
    label: 'Province du Koulpélogo',
    defaultCeb: 'CEB de Ouargaye 1',
    // Configuration active par défaut pour Koulpélogo.
    // URL publique fixe ; la clé publique embarquée côté client.
    // Toute variable VITE_SUPABASE_KOULPELOGO_URL ne commençant pas par https:// est ignorée.
    url: cleanEnv(env.VITE_SUPABASE_KOULPELOGO_URL)?.startsWith('https://hlqrvhtvtadvbmshusnq.supabase.co')
      ? cleanEnv(env.VITE_SUPABASE_KOULPELOGO_URL)
      : 'https://hlqrvhtvtadvbmshusnq.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhscXJ2aHR2dGFkdmJtc2h1c25xIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1ODUxMTUsImV4cCI6MjExNDE2MTExNX0.Mk61TzQKqc4AC9yNDn3_mg7PPUkqtN7xraPMKUr1NUA',
    usesOwnDatabase: true,
    cebs: [
      'CEB de Ouargaye 1',
      'CEB de Ouargaye 2',
      'CEB de Comin-Yanga',
      'CEB de Dourtenga',
      'CEB de Lalgaye',
      'CEB de Sangha',
      'CEB de Soudougui',
      'CEB de Yargatenga',
      'CEB de Yondé'
    ]
  },
  {
    id: 'kourittenga',
    name: 'Kourittenga',
    label: 'Province du Kourittenga',
    defaultCeb: 'CEB de Koupéla 1',
    // Configuration active par défaut pour Kourittenga.
    // URL publique fixe ; la clé publique embarquée côté client.
    // Toute variable VITE_SUPABASE_KOURITTENGA_URL ne commençant pas par https:// est ignorée.
    url: cleanEnv(env.VITE_SUPABASE_KOURITTENGA_URL)?.startsWith('https://hlqrvhtvtadvbmshusnq.supabase.co')
      ? cleanEnv(env.VITE_SUPABASE_KOURITTENGA_URL)
      : 'https://hlqrvhtvtadvbmshusnq.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhscXJ2aHR2dGFkdmJtc2h1c25xIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1ODUxMTUsImV4cCI6MjExNDE2MTExNX0.Mk61TzQKqc4AC9yNDn3_mg7PPUkqtN7xraPMKUr1NUA',
    usesOwnDatabase: true,
    cebs: [
      'CEB de Koupéla 1',
      'CEB de Koupéla 2',
      'CEB de Pouytenga 1',
      'CEB de Pouytenga 2',
      'CEB de Pouytenga 3',
      "CEB d'Andemtenga",
      'CEB de Baskouré',
      'CEB de Dialgaye',
      'CEB de Gounghin',
      'CEB de Kando',
      'CEB de Tensobentenga',
      'CEB de Yargo'
    ]
  }
];

/** Normalise un identifiant ou un nom de province ; défaut : Boulgou. */
export function normalizeProvinceId(value) {
  const key = String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^province\s+(du|de|d')?\s*/i, '')
    .replace(/[^a-z]/g, '');
  const found = PROVINCES.find(province => {
    const id = province.id.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const name = province.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
    return key === id || key === name;
  });
  return found ? found.id : DEFAULT_PROVINCE_ID;
}

export function getProvince(value) {
  const id = normalizeProvinceId(value);
  return PROVINCES.find(province => province.id === id) || PROVINCES[0];
}

export function listProvinces() {
  return PROVINCES.map(province => ({ ...province, cebs: [...province.cebs] }));
}

export function getProvinceCebs(value) {
  return [...getProvince(value).cebs];
}

export function isValidProvinceId(value) {
  if (!value) return false;
  const key = String(value).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  return PROVINCES.some(province => province.id === key);
}

/**
 * Province active : paramètre d'URL ?province=... prioritaire, puis
 * localStorage (nakambe_active_province), puis Boulgou par défaut.
 */
export function resolveInitialProvinceId() {
  try {
    if (typeof window !== 'undefined' && window.location) {
      const fromUrl = new URLSearchParams(window.location.search).get('province');
      if (isValidProvinceId(fromUrl)) {
        const id = normalizeProvinceId(fromUrl);
        try { localStorage.setItem(NAKAMBE_STORAGE_KEY, id); } catch (_) {}
        return id;
      }
    }
  } catch (_) {}
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(NAKAMBE_STORAGE_KEY);
      if (isValidProvinceId(stored)) return normalizeProvinceId(stored);
    }
  } catch (_) {}
  return DEFAULT_PROVINCE_ID;
}

/** Clé de comparaison insensible à la casse, aux accents et aux espaces. */
export function normalizeCebKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ');
}

/** Vrai si la CEB appartient bien à la liste officielle de la province. */
export function isValidCeb(provinceId, ceb) {
  const key = normalizeCebKey(ceb);
  if (!key) return false;
  return getProvinceCebs(provinceId).some(item => normalizeCebKey(item) === key);
}

/** Libellé officiel d'une CEB dans la province (ou null si inconnue). */
export function findOfficialCeb(provinceId, ceb) {
  const key = normalizeCebKey(ceb);
  if (!key) return null;
  return getProvinceCebs(provinceId).find(item => normalizeCebKey(item) === key) || null;
}

/**
 * CEB active : paramètre d'URL ?ceb=... prioritaire, puis localStorage
 * (nakambe_active_ceb), puis CEB par défaut de la province.
 */
/**
 * Province active (source unique) : état mutable partagé par tous les
 * modules. Initialisé depuis l'URL / localStorage / défaut Boulgou.
 */
let activeProvinceId = resolveInitialProvinceId();

export function getActiveProvinceId() {
  return activeProvinceId;
}

export function setActiveProvinceId(provinceId) {
  activeProvinceId = normalizeProvinceId(provinceId);
  return activeProvinceId;
}

export function getActiveProvince() {
  const province = getProvince(activeProvinceId || DEFAULT_PROVINCE_ID);
  return { ...province, cebs: [...(province.cebs || [])], defaultCeb: province.defaultCeb || '' };
}

/**
 * CEB active : paramètre d'URL ?ceb=... prioritaire, puis localStorage
 * (nakambe_active_ceb), puis CEB par défaut de la province.
 */
export function resolveInitialCeb(provinceId) {
  const province = getProvince(provinceId);
  try {
    if (typeof window !== 'undefined' && window.location) {
      const fromUrl = new URLSearchParams(window.location.search).get('ceb');
      const officialFromUrl = findOfficialCeb(province.id, fromUrl);
      if (officialFromUrl) {
        try { localStorage.setItem(NAKAMBE_CEB_STORAGE_KEY, officialFromUrl); } catch (_) {}
        return officialFromUrl;
      }
    }
  } catch (_) {}
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(NAKAMBE_CEB_STORAGE_KEY);
      const officialStored = findOfficialCeb(province.id, stored);
      if (officialStored) return officialStored;
    }
  } catch (_) {}
  return province.defaultCeb;
}
