/**
 * Cachet numérique circulaire bleu — Educ CEB Bagré.
 *
 * Le cachet est un SVG vectoriel (148 × 148) généré côté client. Sa
 * configuration est sauvegardée dans le profil (`stamp_enabled`,
 * `stamp_center_label`, `stamp_top_text`) et en localStorage comme source
 * locale de repli.
 */

import { esc } from './format.js';
import { signatureUrlForProfile } from './signature.js';
import { cacheKey, cacheKeys, getCached, setCached } from './fastCache.js';

export const STAMP_BLUE = '#1e3a8a';

const STAMP_STORAGE_PREFIX = 'educ_ceb_stamp_';
const DIRECTOR_TOP_TEXT = 'CEB DE BAGRÉ';
const CHEF_BOTTOM_TEXT = 'BAGRÉ';
const CHEF_TOP_TEXT = "CIRCONSCRIPTION D'ÉDUCATION DE BASE DE BAGRÉ";
const CHEF_CENTER_LABEL = 'LE CEB';
const DIRECTOR_CENTER_LABELS = ['LE DIRECTEUR', 'LA DIRECTRICE'];
/** Cercle extérieur r=74, cercle intérieur r=50 : les textes sont centrés sur r=62. */
const STAMP_CENTER = 80;
const OUTER_RADIUS = 74;
const INNER_RADIUS = 50;
const ARC_RADIUS = 62;
let arcIdCounter = 0;

export function stampStorageKey(userId) {
  return STAMP_STORAGE_PREFIX + userId;
}

function stampRoles(role) {
  return role === 'chef_ceb' || role === 'directeur';
}

function defaultCenterLabel(role, sexe) {
  const female = String(sexe || '').toUpperCase() === 'F';
  if (role === 'chef_ceb') return female ? 'LA CHEFFE DE LA CEB' : CHEF_CENTER_LABEL;
  return female ? 'LA DIRECTRICE' : 'LE DIRECTEUR';
}

function normalizeCenterLabel(role, label, fallback) {
  const value = String(label || '').trim();
  if (role === 'chef_ceb' && value.toUpperCase() === 'LE CHEF DE LA CEB') return CHEF_CENTER_LABEL;
  if (role === 'directeur') {
    return DIRECTOR_CENTER_LABELS.find(option => option.toUpperCase() === value.toUpperCase()) || fallback;
  }
  return value || fallback;
}

function defaultTopText(role) {
  return role === 'chef_ceb' ? CHEF_TOP_TEXT : DIRECTOR_TOP_TEXT;
}

function defaultBottomText(role, schoolName) {
  if (role === 'chef_ceb') return CHEF_BOTTOM_TEXT;
  return String(schoolName || '').trim() || DIRECTOR_TOP_TEXT;
}

export function defaultStampConfig(role = '', profile = {}, schoolName = '') {
  return {
    enabled: true,
    role,
    topText: defaultTopText(role),
    centerLabel: defaultCenterLabel(role, profile.sexe || profile.gender),
    bottomText: defaultBottomText(role, schoolName)
  };
}

function readLocalConfig(userId) {
  if (!userId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(stampStorageKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Impossible de lire le cachet numérique local.', error);
    return null;
  }
}

/** Configuration effective : profil > localStorage > valeurs par défaut. */
export function loadStampConfig(profile = {}, schoolName = '') {
  const role = profile.role || '';
  const local = readLocalConfig(profile.id) || {};
  const fallback = defaultStampConfig(role, profile, schoolName);
  const centerLabel = normalizeCenterLabel(role, profile.stamp_center_label || local.centerLabel, fallback.centerLabel);
  const topText = role === 'directeur'
    ? DIRECTOR_TOP_TEXT
    : (profile.stamp_top_text || local.topText || fallback.topText);
  const enabled = profile.stamp_enabled ?? local.enabled ?? fallback.enabled;
  return {
    enabled: enabled !== false,
    role,
    topText,
    centerLabel,
    bottomText: role === 'directeur' ? defaultBottomText(role, schoolName) : CHEF_BOTTOM_TEXT
  };
}

export function saveStampConfig(userId, config) {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(stampStorageKey(userId), JSON.stringify({
      enabled: config.enabled !== false,
      topText: config.topText || '',
      centerLabel: config.centerLabel || ''
    }));
  } catch (error) {
    console.warn('Impossible de sauvegarder le cachet numérique local.', error);
  }
}

/** SVG vectoriel 148 × 148, double cercle et textes dans la bande annulaire. */
export function stampSVG(config = {}) {
  const isDirector = config.role === 'directeur';
  const topText = isDirector ? DIRECTOR_TOP_TEXT : String(config.topText || CHEF_TOP_TEXT);
  const bottomText = isDirector
    ? String(config.bottomText || '').trim() || DIRECTOR_TOP_TEXT
    : String(config.bottomText || CHEF_BOTTOM_TEXT);
  const centerLabel = normalizeCenterLabel(
    config.role,
    config.centerLabel,
    isDirector ? defaultCenterLabel('directeur', '') : 'LE DIRECTEUR'
  );
  // Les arcs sont centrés à r=62, entre le cercle extérieur (r=74) et intérieur (r=50).
  const topFontSize = Math.max(4.5, Math.min(10.5, 180 / Math.max(topText.length, 1)));
  const bottomFontSize = Math.max(4.5, Math.min(10.5, 170 / Math.max(bottomText.length * 0.58, 1)));
  const centerFontSize = Math.max(8, Math.min(12, 150 / Math.max(centerLabel.length, 1)));
  const topArcId = `stamp-top-arc-${++arcIdCounter}`;
  const bottomArcId = `stamp-bottom-arc-${arcIdCounter}`;
  const left = (STAMP_CENTER - ARC_RADIUS).toFixed(1);
  const right = (STAMP_CENTER + ARC_RADIUS).toFixed(1);
  return `<svg class="blue-circular-stamp" width="148" height="148" viewBox="0 0 160 160" style="width:148px;height:148px;min-width:148px;min-height:148px" role="img" aria-label="Cachet numérique circulaire bleu" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <path id="${topArcId}" d="M ${left},${STAMP_CENTER} A ${ARC_RADIUS},${ARC_RADIUS} 0 0 1 ${right},${STAMP_CENTER}" />
      <path id="${bottomArcId}" d="M ${left},${STAMP_CENTER} A ${ARC_RADIUS},${ARC_RADIUS} 0 0 0 ${right},${STAMP_CENTER}" />
    </defs>
    <circle cx="${STAMP_CENTER}" cy="${STAMP_CENTER}" r="${OUTER_RADIUS}" fill="none" stroke="${STAMP_BLUE}" stroke-width="2.8" />
    <circle cx="${STAMP_CENTER}" cy="${STAMP_CENTER}" r="${INNER_RADIUS}" fill="none" stroke="${STAMP_BLUE}" stroke-width="1.6" />
    <text fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${topFontSize}" font-weight="700" letter-spacing="0.2" dominant-baseline="central">
      <textPath href="#${topArcId}" startOffset="50%" text-anchor="middle">${esc(topText)}</textPath>
    </text>
    <text fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${bottomFontSize}" font-weight="700" letter-spacing="0.1" dominant-baseline="central">
      <textPath href="#${bottomArcId}" startOffset="50%" text-anchor="middle">${esc(bottomText)}</textPath>
    </text>
    <text x="${left}" y="${STAMP_CENTER}" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="9.5" text-anchor="middle" dominant-baseline="central">★</text>
    <text x="${right}" y="${STAMP_CENTER}" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="9.5" text-anchor="middle" dominant-baseline="central">★</text>
    <text x="${STAMP_CENTER}" y="${STAMP_CENTER}" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${centerFontSize}" font-weight="800" text-anchor="middle" dominant-baseline="central">${esc(centerLabel)}</text>
    <text x="${STAMP_CENTER}" y="99" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="10" text-anchor="middle" dominant-baseline="central">★</text>
  </svg>`;
}

export function stampHTML(config = {}) {
  if (!config || config.enabled === false) return '';
  return stampSVG(config);
}

/** Cachet actif d'un profil, prêt à être inséré dans un document officiel. */
export function stampHTMLForProfile(profile = {}, schoolName = '') {
  const role = profile.role || '';
  if (!stampRoles(role)) return '';
  const config = loadStampConfig(profile, schoolName);
  return stampHTML(config);
}

/** Métadonnées du cachet : la requête reste sans danger si la migration n'est pas appliquée. */
export async function loadStampMetadata(supabase, profileId) {
  if (!supabase || !profileId) return {};
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('stamp_enabled,stamp_center_label,stamp_top_text')
      .eq('id', profileId)
      .maybeSingle();
    if (error) return {};
    return data || {};
  } catch (error) {
    return {};
  }
}

/** Profil du Directeur d'une école, avec repli sur le nom indiqué dans le visa. */
export async function fetchDirectorProfile(supabase, { schoolId = '', name = '' } = {}) {
  if (!supabase) return null;
  const key = cacheKeys.stamp(schoolId, name);
  const cached = getCached(key);
  if (cached !== undefined) return cached;

  const queryDirector = async (field, value) => {
    try {
      let query = supabase
        .from('profiles')
        .select('id,full_name,signature_url,sexe,school_id,ecole_id')
        .eq('role', 'directeur');
      if (field) query = query.eq(field, value);
      const { data, error } = await query.limit(5);
      return error ? [] : (data || []);
    } catch (error) {
      return [];
    }
  };

  // Les deux replis indépendants partent en parallèle.
  const [bySchool, byEcole] = schoolId
    ? await Promise.all([queryDirector('school_id', schoolId), queryDirector('ecole_id', schoolId)])
    : [[], []];
  const rows = bySchool.length ? bySchool : byEcole;
  let profile = null;
  if (rows.length) {
    const normalizedName = String(name || '').trim().toLowerCase();
    profile = rows.find(row => !normalizedName || String(row.full_name || '').trim().toLowerCase() === normalizedName) || rows[0];
  }
  if (!profile && name) {
    const byName = await queryDirector('full_name', name);
    profile = byName[0] || null;
  }
  if (profile) setCached(key, profile);
  return profile;
}

/** Signature et cachet du Directeur pour une fiche synthèse d'école. */
export async function directorStampContext(supabase, { schoolId = '', name = '', schoolName = '' } = {}) {
  const contextKey = cacheKey('director_stamp_context', { schoolId, name, schoolName });
  const cached = getCached(contextKey);
  if (cached !== undefined) return cached;

  const profile = await fetchDirectorProfile(supabase, { schoolId, name });
  if (!profile) return { profile: null, signatureUrl: '', stampHTML: '' };
  const metadata = await loadStampMetadata(supabase, profile.id);
  const result = {
    profile,
    signatureUrl: signatureUrlForProfile(profile),
    stampHTML: stampHTMLForProfile({ ...profile, ...metadata, role: 'directeur' }, schoolName)
  };
  setCached(contextKey, result);
  return result;
}
