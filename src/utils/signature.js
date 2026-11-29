import { esc } from './format.js';

const SIGNATURE_STORAGE_PREFIX = 'educ_ceb_signature_';
const SIGNATURE_DATA_URL_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

export function isSignatureDataUrl(value) {
  return typeof value === 'string' && SIGNATURE_DATA_URL_PATTERN.test(value);
}

export function signatureUrlForProfile(profile) {
  const direct = profile && (profile.signature_url || profile.signature || profile.signature_data);
  if (isSignatureDataUrl(direct)) return direct;
  if (!profile || !profile.id || typeof localStorage === 'undefined') return '';
  try {
    const stored = localStorage.getItem(SIGNATURE_STORAGE_PREFIX + profile.id);
    return isSignatureDataUrl(stored) ? stored : '';
  } catch (error) {
    console.warn('Impossible de lire la signature locale.', error);
    return '';
  }
}

export function signatureStorageKey(userId) {
  return SIGNATURE_STORAGE_PREFIX + userId;
}

const SIGNATURE_STACK_STYLE = 'display:flex;flex-direction:column;align-items:center;text-align:center;';
const SIGNATURE_IMAGE_STYLE = 'display:block;margin:4px auto;max-height:44px;width:auto;height:auto;object-fit:contain;';

export function signatureImageHTML(signatureUrl, alt = 'Signature', style) {
  if (!isSignatureDataUrl(signatureUrl)) return '';
  const styleAttr = style ? ` style="${style}"` : '';
  return `<img class="digital-signature-stamp" src="${esc(signatureUrl)}" alt="${esc(alt)}"${styleAttr}>`;
}

/**
 * Bloc de signature vertical centré utilisé par tous les documents officiels :
 * 1. titre (Le Chef de la CEB / Le Directeur / ...),
 * 2. image de la signature enregistrée,
 * 3. nom complet (NOM Prénom(s)).
 */
export function signatureStackHTML({ label = '', name = '', signatureUrl = '', alt = 'Signature', style = '' } = {}) {
  const title = String(label || '').trim();
  const fullName = String(name || '').trim();
  if (!title && !fullName && !signatureUrl) return '';
  const img = signatureImageHTML(signatureUrl, alt, SIGNATURE_IMAGE_STYLE);
  return `<span class="digital-signature-person" style="${SIGNATURE_STACK_STYLE}${style}">
    ${title ? `<span class="digital-signature-title">${esc(title)}</span>` : ''}
    ${img}
    ${fullName ? `<span class="digital-signature-name">${esc(fullName)}</span>` : ''}
  </span>`;
}

function renderSignaturePerson(person, label = '') {
  const name = typeof person === 'string'
    ? person
    : (person && (person.full_name || person.nom_complet || person.name)) || '';
  if (!name) return '';
  const signatureUrl = typeof person === 'object' && person
    ? signatureUrlForProfile(person)
    : '';
  return signatureStackHTML({ label, name, signatureUrl, alt: `Signature de ${name}` });
}

export function signaturePeopleHTML(people, fallbackNames = '', label = '') {
  const profiles = Array.isArray(people) ? people : [];
  const rendered = profiles.map(person => renderSignaturePerson(person, label)).filter(Boolean);
  if (rendered.length) return rendered.join('');
  const fallback = Array.isArray(fallbackNames)
    ? fallbackNames
    : String(fallbackNames || '').split(',').map(name => name.trim()).filter(Boolean);
  return fallback.map(name => renderSignaturePerson(name, label)).filter(Boolean).join('');
}

export function signatureBlockHTML(label, people, fallbackNames = '') {
  const signatures = signaturePeopleHTML(people, fallbackNames, label);
  if (!signatures) return '';
  return `<div class="digital-signature-block"><div class="digital-signature-people">${signatures}</div></div>`;
}

export function profileMatchesVisa(visa, profile) {
  const name = String(profile && (profile.full_name || profile.nom_complet) || '').trim();
  return !!name && String(visa || '').includes(name);
}
