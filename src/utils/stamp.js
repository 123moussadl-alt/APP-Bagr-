/**
 * Cachet numérique circulaire bleu — Educ CEB Bagré.
 *
 * Le cachet est un SVG vectoriel (125 × 125) généré côté client. Sa
 * configuration est sauvegardée dans le profil (`stamp_enabled`,
 * `stamp_center_label`, `stamp_top_text`) et en localStorage comme source
 * locale de repli.
 */

import { esc } from './format.js';

export const STAMP_BLUE = '#1e3a8a';

const STAMP_STORAGE_PREFIX = 'educ_ceb_stamp_';
const BOTTOM_TEXT = 'BAGRÉ • BURKINA FASO';
const CHEF_TOP_TEXT = "CIRCONSCRIPTION D'ÉDUCATION DE BASE DE BAGRÉ";
let arcIdCounter = 0;

export function stampStorageKey(userId) {
  return STAMP_STORAGE_PREFIX + userId;
}

function stampRoles(role) {
  return role === 'chef_ceb' || role === 'directeur';
}

function defaultCenterLabel(role, sexe) {
  const female = String(sexe || '').toUpperCase() === 'F';
  if (role === 'chef_ceb') return female ? 'LA CHEFFE DE LA CEB' : 'LE CHEF DE LA CEB';
  return female ? 'LA DIRECTRICE' : 'LE DIRECTEUR';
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
  const centerLabel = profile.stamp_center_label || local.centerLabel || fallback.centerLabel;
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

/** SVG vectoriel 125 × 125,double cercle et textes courbes. */
export function stampSVG(config = {}) {
  const topText = String(config.topText || CHEF_TOP_TEXT);
  const bottomText = String(config.bottomText || BOTTOM_TEXT);
  const centerLabel = String(config.centerLabel || 'LE DIRECTEUR');
  const topFontSize = Math.max(4.6, Math.min(8.4, 235 / Math.max(topText.length, 1)));
  const bottomFontSize = Math.max(6, Math.min(8.6, 190 / Math.max(bottomText.length, 1)));
  const centerFontSize = Math.max(7.5, Math.min(11, 190 / Math.max(centerLabel.length, 1)));
  const topArcId = `stamp-top-arc-${++arcIdCounter}`;
  const bottomArcId = `stamp-bottom-arc-${arcIdCounter}`;
  return `<svg class="blue-circular-stamp" width="125" height="125" viewBox="0 0 125 125" role="img" aria-label="Cachet numérique circulaire bleu" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <path id="${topArcId}" d="M 20.5,62.5 A 42,42 0 0 1 104.5,62.5" />
      <path id="${bottomArcId}" d="M 24.5,72 A 38,38 0 0 0 100.5,72" />
    </defs>
    <circle cx="62.5" cy="62.5" r="58" fill="none" stroke="${STAMP_BLUE}" stroke-width="2.4" />
    <circle cx="62.5" cy="62.5" r="50" fill="none" stroke="${STAMP_BLUE}" stroke-width="1.2" />
    <text fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${topFontSize}" font-weight="700" letter-spacing="0.2">
      <textPath href="#${topArcId}" startOffset="50%" text-anchor="middle">${esc(topText)}</textPath>
    </text>
    <text fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${bottomFontSize}" font-weight="700" letter-spacing="0.4">
      <textPath href="#${bottomArcId}" startOffset="50%" text-anchor="middle">${esc(bottomText)}</textPath>
    </text>
    <text x="13" y="67" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="11" text-anchor="middle">★</text>
    <text x="112" y="67" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="11" text-anchor="middle">★</text>
    <text x="62.5" y="60" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="${centerFontSize}" font-weight="800" text-anchor="middle">${esc(centerLabel)}</text>
    <text x="62.5" y="77" fill="${STAMP_BLUE}" font-family="Arial, sans-serif" font-size="8" text-anchor="middle">★</text>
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
