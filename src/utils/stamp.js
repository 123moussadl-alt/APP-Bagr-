/**
 * Cachet numérique circulaire officiel — Éduc' Nakambé (CEB dynamique).
 *
 * Le cachet est un SVG vectoriel (118 × 118) généré côté client. Sa
 * configuration est légère (texte + couleur), sauvegardée dans le profil
 * (`stamp_config` / champs historiques) et en localStorage comme repli.
 * Aucune image lourde n'est stockée.
 */

import { esc } from './format.js';
import { signatureUrlForProfile } from './signature.js';
import { cacheKey, cacheKeys, getCached, setCached } from './fastCache.js';

export const STAMP_BLUE = '#1e40af';
export const STAMP_GREEN = '#15803d';
export const STAMP_RED = '#b91c1c';
export const STAMP_COLORS = [
  { value: STAMP_BLUE, label: 'Bleu officiel' },
  { value: STAMP_GREEN, label: 'Vert' },
  { value: STAMP_RED, label: 'Rouge' }
];

const STAMP_STORAGE_PREFIX = 'educ_ceb_stamp_';
const DIRECTOR_TOP_TEXT = 'C.E.B.';
const CHEF_BOTTOM_TEXT = '';

/** Nettoie le nom de la CEB : « CEB de Tenkodogo 1 » → « TENKODOGO 1 ». */
function cleanCebForStamp(value) {
  let text = String(value || '').trim().toUpperCase();
  text = text.replace(/^CIRCONSCRIPTION\s+D['’`]?\s*[ÉE]DUCATION\s+DE\s+BASE\s+(DE\s+|DU\s+|D['’]\s*)?/i, '');
  text = text.replace(/^C\.?\s*E\.?\s*B\.?\s*(DE\s+|DU\s+|D['’]\s*)?/i, '');
  text = text.replace(/^(DE|DU)\s+/i, '');
  return text.trim();
}

/** Texte supérieur du cachet du Directeur : « C.E.B. <vraie CEB> », sans CEB codée en dur. */
function directorTopText(ceb) {
  const name = cleanCebForStamp(ceb);
  return name ? `C.E.B. ${name}` : DIRECTOR_TOP_TEXT;
}

function chefTopText(ceb) {
  const name = cleanCebForStamp(ceb);
  return name ? `CIRCONSCRIPTION D'ÉDUCATION DE BASE DE ${name}` : "CIRCONSCRIPTION D'ÉDUCATION DE BASE";
}
const DIRECTOR_CENTER_LABELS = ['LE DIRECTEUR', 'LA DIRECTRICE'];
/** Double filet extérieur (viewBox 100) : grand cercle r=48 (épais) + cercle fin parallèle r=45.5.
 *  Cercle intérieur élargi à r=36 ; les textes circulaires sont centrés sur r=40.75, entre r=36 et r=45.5. */
const STAMP_CENTER = 50;
const OUTER_RADIUS = 48;
const DOUBLE_RADIUS = 45.5;
const INNER_RADIUS = 36;
const ARC_RADIUS = 40.75;
let arcIdCounter = 0;

export function stampStorageKey(userId) {
  return STAMP_STORAGE_PREFIX + userId;
}

function stampRoles(role) {
  return role === 'chef_ceb' || role === 'directeur';
}

function parseConfig(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (error) {
    return null;
  }
}

/** Normalise la couleur d'encre vers la palette officielle (ou un hexadécimal valide). */
export function normalizeStampColor(value) {
  const raw = String(value || '').trim();
  const known = STAMP_COLORS.find(color => color.value.toLowerCase() === raw.toLowerCase());
  if (known) return known.value;
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : STAMP_BLUE;
}

function isFemaleValue(value) {
  const raw = String(value || '').trim().toUpperCase();
  return ['F', 'FEMME', 'FILLE', 'FÉMININ', 'FEMININ'].includes(raw) || raw.startsWith('FEM');
}

function defaultCenterLabel(role, sexe) {
  const female = isFemaleValue(sexe);
  if (role === 'chef_ceb') return female ? 'LA CHEFFE DE LA CEB' : 'LE CHEF DE LA CEB';
  return female ? 'LA DIRECTRICE' : 'LE DIRECTEUR';
}

/** Titre du Directeur : strictement LE DIRECTEUR (M) ou LA DIRECTRICE (F). */
function directorCenterLabel(sexe) {
  return isFemaleValue(sexe) ? 'LA DIRECTRICE' : 'LE DIRECTEUR';
}

/** Sexe absent : on garde « LA DIRECTRICE » seulement si l'ancien libellé le disait. */
function resolveDirectorCenterLabel(source = {}, fallbackLabel = '') {
  const sexe = source && (source.sexe || source.gender);
  if (sexe != null && String(sexe).trim() !== '') return directorCenterLabel(sexe);
  return String(fallbackLabel || '').trim().toUpperCase() === 'LA DIRECTRICE' ? 'LA DIRECTRICE' : 'LE DIRECTEUR';
}

/** Arc inférieur du cachet scolaire : ÉCOLE [Nom de l'école en majuscules]. */
function schoolBottomText(schoolName) {
  const raw = String(schoolName || '').trim().replace(/\s+/g, ' ');
  if (!raw) return 'ÉCOLE';
  const stripped = raw.replace(/^[ÉE]COLE\s+/i, '').trim();
  if (!stripped) return 'ÉCOLE';
  return `ÉCOLE ${stripped.toLocaleUpperCase('fr-FR')}`;
}

function normalizeCenterLabel(role, label, fallback) {
  const value = String(label || '').trim();
  if (!value) return fallback;
  // Compatibilité avec l'ancien libellé « LE CEB ».
  if (role === 'chef_ceb' && value.toUpperCase() === 'LE CEB') return 'LE CHEF DE LA CEB';
  if (role === 'directeur') {
    return DIRECTOR_CENTER_LABELS.find(option => option.toUpperCase() === value.toUpperCase()) || value;
  }
  return value;
}

function defaultTopText(role, ceb) {
  if (role === 'chef_ceb') return chefTopText(ceb);
  const value = String(ceb || '').trim();
  return value ? value.toUpperCase() : DIRECTOR_TOP_TEXT;
}

function defaultBottomText(role, schoolName) {
  if (role === 'chef_ceb') return CHEF_BOTTOM_TEXT;
  return String(schoolName || '').trim() || DIRECTOR_TOP_TEXT;
}

export function defaultStampConfig(role = '', profile = {}, schoolName = '') {
  const isDirector = role === 'directeur';
  const school = schoolName || profile.ecole_nom || profile.structure || '';
  const ceb = profile.ceb_nom || profile.ceb || '';
  return {
    enabled: true,
    role,
    topText: isDirector ? directorTopText(ceb) : defaultTopText(role, ceb),
    centerLabel: isDirector
      ? resolveDirectorCenterLabel(profile, '')
      : defaultCenterLabel(role, profile.sexe || profile.gender),
    bottomText: isDirector ? schoolBottomText(school) : defaultBottomText(role, schoolName),
    color: STAMP_BLUE
  };
}

function readLocalConfig(userId) {
  if (!userId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(stampStorageKey(userId));
    const parsed = parseConfig(raw);
    if (!parsed) return null;
    return parseConfig(parsed.stamp_config) || parsed;
  } catch (error) {
    console.warn('Impossible de lire le cachet numérique local.', error);
    return null;
  }
}

/** Configuration effective : profil > localStorage > valeurs par défaut. */
export function loadStampConfig(profile = {}, schoolName = '', cebName = '') {
  const role = profile.role || '';
  const local = readLocalConfig(profile.id) || {};
  const profileConfig = parseConfig(profile.stamp_config) || {};
  const ceb = String(cebName || profile.ceb_nom || profile.ceb || '').trim();
  const fallback = defaultStampConfig(role, { ...profile, ceb_nom: ceb }, schoolName);
  const merged = { ...fallback, ...local, ...profileConfig };

  // Champs historiques du profil, conservés pour ne pas perdre les anciens réglages.
  if (profile.stamp_top_text) merged.topText = profile.stamp_top_text;
  if (profile.stamp_center_label) merged.centerLabel = profile.stamp_center_label;
  if (profile.stamp_enabled != null) merged.enabled = profile.stamp_enabled;

  const isDirector = role === 'directeur';
  const school = schoolName || profile.ecole_nom || profile.structure || merged.bottomText || '';
  // Cachet scolaire standardisé pour tous les documents officiels :
  // dessus « C.E.B. <vraie CEB> », dessous « ÉCOLE [Nom] », centre LE DIRECTEUR / LA DIRECTRICE.
  const topText = isDirector
    ? directorTopText(ceb)
    : (role === 'chef_ceb' ? chefTopText(ceb) : (String(merged.topText || '').trim() || fallback.topText));
  const bottomText = isDirector
    ? schoolBottomText(school)
    : (String(merged.bottomText || '').trim() || fallback.bottomText);
  const centerLabel = isDirector
    ? resolveDirectorCenterLabel(profile, merged.centerLabel)
    : normalizeCenterLabel(role, merged.centerLabel, fallback.centerLabel);
  return {
    enabled: merged.enabled !== false,
    role,
    topText,
    centerLabel,
    bottomText,
    color: normalizeStampColor(merged.color)
  };
}

export function saveStampConfig(userId, config) {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    const normalized = {
      enabled: config.enabled !== false,
      topText: String(config.topText || '').trim(),
      centerLabel: String(config.centerLabel || '').trim(),
      bottomText: String(config.bottomText || '').trim(),
      color: normalizeStampColor(config.color)
    };
    localStorage.setItem(stampStorageKey(userId), JSON.stringify({
      ...normalized,
      // Copie explicite : les sauvegardes futures liront ce bloc léger.
      stamp_config: normalized
    }));
  } catch (error) {
    console.warn('Impossible de sauvegarder le cachet numérique local.', error);
  }
}

/** SVG vectoriel 118 × 118, double cercle et textes dans la bande annulaire. */
export function stampSVG(config = {}) {
  const role = config.role || '';
  const color = normalizeStampColor(config.color);
  const isDirector = role === 'directeur';
  const rawSchool = config.schoolName || config.ecole_nom || config.structure
    || (isDirector ? String(config.bottomText || '').replace(/^[ÉE]COLE\s+/i, '') : '');
  const ceb = String(config.ceb_nom || config.ceb || config.cebNom || '').trim();
  const fallback = defaultStampConfig(role, { ...config, ceb_nom: ceb }, rawSchool);
  const topText = isDirector
    ? directorTopText(ceb)
    : (role === 'chef_ceb' ? chefTopText(ceb) : (String(config.topText || '').trim() || fallback.topText));
  const bottomText = isDirector
    ? schoolBottomText(rawSchool)
    : (String(config.bottomText || '').trim() || fallback.bottomText);
  const centerLabel = isDirector
    ? resolveDirectorCenterLabel(config, config.centerLabel)
    : normalizeCenterLabel(
      role,
      config.centerLabel,
      defaultCenterLabel(role, config.sexe || config.gender)
    );
  const pxSize = Number(config.pxSize) > 0 ? Math.round(Number(config.pxSize)) : 118;
  // Les arcs sont centrés à r=40.75, dans l'anneau entre r=36 (intérieur) et r=45.5 (extérieur fin).
  const topFontSize = Math.max(3.2, Math.min(5.2, 110 / Math.max(topText.length, 1)));
  const bottomFontSize = Math.max(3.2, Math.min(5.0, 105 / Math.max(bottomText.length * 0.58, 1)));
  // Texte central centré dans le cercle intérieur élargi (r=36) sans jamais toucher le trait :
  // LE DIRECTEUR 8.2px, LA DIRECTRICE 7.4px, autres libellés ajustés pour tenir dans le cercle.
  const centerFontSize = centerLabel === 'LA DIRECTRICE'
    ? 7.4
    : (centerLabel === 'LE DIRECTEUR'
      ? 8.2
      : Math.max(4.4, Math.min(7.6, 110 / Math.max(centerLabel.length, 1))));
  const topArcId = `stamp-top-arc-${++arcIdCounter}`;
  const bottomArcId = `stamp-bottom-arc-${arcIdCounter}`;
  const left = (STAMP_CENTER - ARC_RADIUS).toFixed(1);
  const right = (STAMP_CENTER + ARC_RADIUS).toFixed(1);
  return `<svg class="blue-circular-stamp" width="${pxSize}" height="${pxSize}" viewBox="0 0 100 100" style="width:${pxSize}px;height:${pxSize}px;min-width:${pxSize}px;min-height:${pxSize}px" role="img" aria-label="Cachet numérique circulaire officiel" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <path id="${topArcId}" d="M ${left},${STAMP_CENTER} A ${ARC_RADIUS},${ARC_RADIUS} 0 0 1 ${right},${STAMP_CENTER}" />
      <path id="${bottomArcId}" d="M ${left},${STAMP_CENTER} A ${ARC_RADIUS},${ARC_RADIUS} 0 0 0 ${right},${STAMP_CENTER}" />
    </defs>
    <circle cx="${STAMP_CENTER}" cy="${STAMP_CENTER}" r="${OUTER_RADIUS}" fill="none" stroke="${color}" stroke-width="2.3" />
    <circle cx="${STAMP_CENTER}" cy="${STAMP_CENTER}" r="${DOUBLE_RADIUS}" fill="none" stroke="${color}" stroke-width="1.0" />
    <circle cx="${STAMP_CENTER}" cy="${STAMP_CENTER}" r="${INNER_RADIUS}" fill="none" stroke="${color}" stroke-width="1.5" />
    <text fill="${color}" font-family="Arial, sans-serif" font-size="${topFontSize}" font-weight="800" letter-spacing="0.2" dominant-baseline="central">
      <textPath href="#${topArcId}" startOffset="50%" text-anchor="middle">${esc(topText)}</textPath>
    </text>
    <text fill="${color}" font-family="Arial, sans-serif" font-size="${bottomFontSize}" font-weight="800" letter-spacing="0.1" dominant-baseline="central">
      <textPath href="#${bottomArcId}" startOffset="50%" text-anchor="middle">${esc(bottomText)}</textPath>
    </text>
    <text x="${left}" y="${STAMP_CENTER}" fill="${color}" font-family="Arial, sans-serif" font-size="7" font-weight="800" text-anchor="middle" dominant-baseline="central">★</text>
    <text x="${right}" y="${STAMP_CENTER}" fill="${color}" font-family="Arial, sans-serif" font-size="7" font-weight="800" text-anchor="middle" dominant-baseline="central">★</text>
    <text x="${STAMP_CENTER}" y="${STAMP_CENTER}" fill="${color}" font-family="Arial, sans-serif" font-size="${centerFontSize}" font-weight="800" text-anchor="middle" dominant-baseline="central">${esc(centerLabel)}</text>
    <text x="${STAMP_CENTER}" y="70" fill="${color}" font-family="Arial, sans-serif" font-size="7" text-anchor="middle" dominant-baseline="central">★</text>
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
      .select('stamp_config,stamp_enabled,stamp_center_label,stamp_top_text')
      .eq('id', profileId)
      .maybeSingle();
    if (!error) return data || {};
    // Schéma historique sans colonne stamp_config.
    const legacy = await supabase
      .from('profiles')
      .select('stamp_enabled,stamp_center_label,stamp_top_text')
      .eq('id', profileId)
      .maybeSingle();
    return legacy.error ? {} : (legacy.data || {});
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
        .select('id,role,full_name,nom,prenom,signature_url,sexe,gender,school_id,ecole_id,ecole_nom,structure')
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
    const profileName = row => String(
      row.full_name || [row.prenom, row.nom].filter(Boolean).join(' ')
    ).trim().toLowerCase();
    profile = rows.find(row => !normalizedName || profileName(row) === normalizedName) || rows[0];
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
