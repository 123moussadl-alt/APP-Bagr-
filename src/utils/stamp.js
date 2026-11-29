/**
 * Cachet numérique circulaire bleu — Educ CEB Bagré.
 *
 * Le cachet est un SVG vectoriel (125 × 125) généré côté client. Sa
 * configuration est sauvegardée dans le profil (`stamp_enabled`,
 * `stamp_center_label`, `stamp_top_text`) et en localStorage comme source
 * locale de repli.
 */

import { esc } from './format.js';
import { signatureUrlForProfile } from './signature.js';

export const STAMP_BLUE = '#1e3a8a';

const STAMP_STORAGE_PREFIX = 'educ_ceb_stamp_';
const BOTTOM_TEXT = 'BAGRÉ • BURKINA FASO';
const CHEF_TOP_TEXT = "CIRCONSCRIPTION D'ÉDUCATION DE BASE DE BAGRÉ";
const CHEF_CENTER_LABEL = 'LE CEB';
/** Rayon des arcs : strictement entre le cercle extérieur (58) et intérieur (50). */
const ARC_RADIUS = 54;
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
  return value || fallback;
}

function defaultTopText(role, schoolName) {
  if (role === 'chef_ceb') return CHEF_TOP_TEXT;
  const school = String(schoolName || '').trim();
  return school ? `CEB DE BAGRÉ • ${school}` : 'CEB DE BAGRÉ';
}

export function defaultStampConfig(role = '', profile = {}, schoolName = '') {
  return {
    enabled: true,
    role,
    topText: defaultTopText(role, schoolName),
    centerLabel: defaultCenterLabel(role, profile.sexe || profile.gender),
    bottomText: BOTTOM_TEXT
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
  const topText = profile.stamp_top_text || local.topText || fallback.topText;
  const enabled = profile.stamp_enabled ?? local.enabled ?? fallback.enabled;
  return {
    enabled: enabled !== false,
    role,
    topText,
    centerLabel,
    bottomText: BOTTOM_TEXT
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

/** SVG vectoriel 125 × 125, double cercle et textes dans la bande annulaire. */
export function stampSVG(config = {}) {
  const topText = String(config.topText || CHEF_TOP_TEXT);
  const bottomText = String(config.bottomText || BOTTOM_TEXT);
  const centerLabel = normalizeCenterLabel(config.role, config.centerLabel, 'LE DIRECTEUR');
  // Hauteur maximale de la bande annulaire : 58 - 50 = 8, moins les traits.
  const topFontSize = Math.max(3.8, Math.min(6.6, 235 / Math.max(topText.length, 1)));
  const bottomFontSize = Math.max(4.4, Math.min(6.6, 190 / Math.max(bottomText.length, 1)));
  const centerFontSize = Math.max(7.5, Math.min(11, 190 / Math.max(centerLabel.length, 1)));
  const topArcId = `stamp-top-arc-${++arcIdCounter}`;
  const bottomArcId = `stamp-bottom-arc-${arcIdCounter}`;
  const left = (62.5 - ARC_RADIUS).toFixed(1);
  const right = (62.5 + ARC_RADIUS).toFixed(1);
  return `<svg class="blue-circular-stamp" width="125" height="125" viewBox="0 0 125 125" role="img" aria-label="Cachet numérique circulaire bleu" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <path id="${topArcId}" d="M ${left},62.5 A ${ARC_RADIUS},${ARC_RADIUS} 0 0 1 ${right},62.5" />
      <path id="${bottomArcId}" d="M ${right},62.5 A ${ARC_RADIUS},${ARC_RADIUS} 0 0 1 ${left},62.5" />
    </defs>
    <circle cx="62.5" cy="62.5" r="58" fill="none" stroke="${STAMP_BLUE}" stroke-width="2.4" />
    <circle cx="62.5" cy="62.5" r="50" fill="none" stroke="${STAMP_BLUE}" stroke-width="1.2" />
    <text fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${topFontSize}" font-weight="700" letter-spacing="0.1" dominant-baseline="central">
      <textPath href="#${topArcId}" startOffset="50%" text-anchor="middle">${esc(topText)}</textPath>
    </text>
    <text fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${bottomFontSize}" font-weight="700" letter-spacing="0.2" dominant-baseline="central">
      <textPath href="#${bottomArcId}" startOffset="50%" text-anchor="middle">${esc(bottomText)}</textPath>
    </text>
    <text x="${left}" y="62.5" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="6.5" text-anchor="middle" dominant-baseline="central">★</text>
    <text x="${right}" y="62.5" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="6.5" text-anchor="middle" dominant-baseline="central">★</text>
    <text x="62.5" y="62.5" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${centerFontSize}" font-weight="800" text-anchor="middle" dominant-baseline="central">${esc(centerLabel)}</text>
    <text x="62.5" y="78" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="8" text-anchor="middle" dominant-baseline="central">★</text>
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
  if (schoolId) {
    let rows = await queryDirector('school_id', schoolId);
    if (!rows.length) rows = await queryDirector('ecole_id', schoolId);
    if (rows.length) {
      const normalizedName = String(name || '').trim().toLowerCase();
      return rows.find(row => !normalizedName || String(row.full_name || '').trim().toLowerCase() === normalizedName) || rows[0];
    }
  }
  if (name) {
    const rows = await queryDirector('full_name', name);
    if (rows.length) return rows[0];
  }
  return null;
}

/** Signature et cachet du Directeur pour une fiche synthèse d'école. */
export async function directorStampContext(supabase, { schoolId = '', name = '', schoolName = '' } = {}) {
  const profile = await fetchDirectorProfile(supabase, { schoolId, name });
  if (!profile) return { profile: null, signatureUrl: '', stampHTML: '' };
  const metadata = await loadStampMetadata(supabase, profile.id);
  return {
    profile,
    signatureUrl: signatureUrlForProfile(profile),
    stampHTML: stampHTMLForProfile({ ...profile, ...metadata, role: 'directeur' }, schoolName)
  };
}
