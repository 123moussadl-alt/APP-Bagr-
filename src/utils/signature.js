import { esc } from './format.js';

const SIGNATURE_STORAGE_PREFIX = 'educ_ceb_signature_';
const SIGNATURE_DATA_URL_PATTERN = /^data:image\/(?:png|webp|jpeg|jpg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Contrainte de stockage : une signature ne doit jamais dépasser 25 Ko. */
export const MAX_SIGNATURE_BYTES = 25 * 1024;
export const SIGNATURE_MAX_WIDTH = 300;
export const SIGNATURE_MAX_HEIGHT = 110;

export function isSignatureDataUrl(value) {
  return typeof value === 'string' && SIGNATURE_DATA_URL_PATTERN.test(value);
}

/**
 * Taille réellement stockée (octets) d'une data-URL : la chaîne base64
 * complète, qui est ce qui est enregistré dans `profiles.signature_url`.
 * Le plafond de 25 Ko s'applique donc à la valeur stockée, pas seulement
 * aux octets décodés de l'image.
 */
export function dataUrlByteSize(dataUrl) {
  const value = String(dataUrl || '');
  if (!value.startsWith('data:image/')) return 0;
  return value.length;
}

function drawSignature(sourceCanvas, width, height, whiteBackground) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  if (!context) return null;
  if (whiteBackground) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Compresse le dessin d'une signature sur un canvas hors écran 300 × 110 max.
 * WebP compressé en priorité, repli JPEG 0,75, puis réduction progressive
 * jusqu'à rester strictement sous 25 Ko.
 */
export function compressSignatureCanvas(sourceCanvas, options = {}) {
  if (!sourceCanvas || typeof document === 'undefined') {
    throw new Error('Canvas de signature indisponible.');
  }
  const maxWidth = options.maxWidth || SIGNATURE_MAX_WIDTH;
  const maxHeight = options.maxHeight || SIGNATURE_MAX_HEIGHT;
  const maxBytes = options.maxBytes || MAX_SIGNATURE_BYTES;
  const sourceWidth = sourceCanvas.width || maxWidth;
  const sourceHeight = sourceCanvas.height || maxHeight;
  const initialScale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight, 1);
  let width = Math.max(1, Math.round(sourceWidth * initialScale));
  let height = Math.max(1, Math.round(sourceHeight * initialScale));

  const attempt = (canvas, mime, quality) => {
    const dataUrl = canvas.toDataURL(mime, quality);
    const bytes = dataUrlByteSize(dataUrl);
    return { dataUrl, bytes, mime, width: canvas.width, height: canvas.height };
  };

  let best = null;
  for (let sizeTry = 0; sizeTry < 4; sizeTry += 1) {
    const webpCanvas = drawSignature(sourceCanvas, width, height, false);
    if (!webpCanvas) break;
    for (const quality of [0.82, 0.72, 0.6, 0.5]) {
      const result = attempt(webpCanvas, 'image/webp', quality);
      if (!/^data:image\/webp/i.test(result.dataUrl)) break;
      if (!best || result.bytes < best.bytes) best = result;
      if (result.bytes < maxBytes) return result;
    }

    const jpegCanvas = drawSignature(sourceCanvas, width, height, true);
    if (!jpegCanvas) break;
    for (const quality of [0.75, 0.65, 0.55, 0.45]) {
      const result = attempt(jpegCanvas, 'image/jpeg', quality);
      if (!best || result.bytes < best.bytes) best = result;
      if (result.bytes < maxBytes) return result;
    }

    width = Math.max(1, Math.round(width * 0.85));
    height = Math.max(1, Math.round(height * 0.85));
  }

  if (best && best.bytes < maxBytes) return best;
  const fallbackCanvas = drawSignature(sourceCanvas, width, height, true);
  const fallback = fallbackCanvas ? attempt(fallbackCanvas, 'image/jpeg', 0.45) : null;
  if (fallback && fallback.bytes < maxBytes) return fallback;
  throw new Error('Signature trop volumineuse : compression impossible sous 25 Ko.');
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
/** Filtre encre bleue officielle : normalise les anciennes signatures noires. */
export const BLUE_INK_FILTER = 'sepia(100%) hue-rotate(190deg) saturate(450%) brightness(65%)';
export const OFFICIAL_BLUE = '#1e3a8a';

export function signatureImageHTML(signatureUrl, alt = 'Signature', style) {
  if (!isSignatureDataUrl(signatureUrl)) return '';
  const inlineStyle = `filter:${BLUE_INK_FILTER};${style || ''}`;
  return `<img class="digital-signature-stamp blue-ink-signature" src="${esc(signatureUrl)}" alt="${esc(alt)}" style="${inlineStyle}">`;
}

/**
 * Bloc de signature vertical centré utilisé par tous les documents officiels :
 * 1. titre (Le Chef de la CEB / Le Directeur / ...),
 * 2. signature tactile bleue éventuellement chevauchée par le cachet circulaire,
 * 3. nom complet (NOM Prénom(s)).
 */
export function signatureStackHTML({
  label = '', name = '', signatureUrl = '', alt = 'Signature', style = '', stamp = '',
  titleStyle = '', nameStyle = ''
} = {}) {
  const title = String(label || '').trim();
  const fullName = String(name || '').trim();
  if (!title && !fullName && !signatureUrl && !stamp) return '';
  const img = signatureImageHTML(signatureUrl, alt, SIGNATURE_IMAGE_STYLE);
  const ink = (img || stamp)
    ? `<span class="digital-signature-ink">${stamp || ''}${img}</span>`
    : '';
  return `<span class="digital-signature-person" style="${SIGNATURE_STACK_STYLE}${style}">
    ${title ? `<span class="digital-signature-title" style="${titleStyle}">${esc(title)}</span>` : ''}
    ${ink}
    ${fullName ? `<span class="digital-signature-name" style="${nameStyle}">${esc(fullName)}</span>` : ''}
  </span>`;
}

function renderSignaturePerson(person, label = '', stamp = '', textStyles = {}) {
  const name = typeof person === 'string'
    ? person
    : (person && (person.full_name || person.nom_complet || person.name)) || '';
  if (!name) return '';
  const signatureUrl = typeof person === 'object' && person
    ? signatureUrlForProfile(person)
    : '';
  return signatureStackHTML({
    label, name, signatureUrl, stamp, ...textStyles, alt: `Signature de ${name}`
  });
}

export function signaturePeopleHTML(people, fallbackNames = '', label = '', stamp = '', textStyles = {}) {
  const profiles = Array.isArray(people) ? people : [];
  const rendered = profiles.map(person => renderSignaturePerson(person, label, stamp, textStyles)).filter(Boolean);
  if (rendered.length) return rendered.join('');
  const fallback = Array.isArray(fallbackNames)
    ? fallbackNames
    : String(fallbackNames || '').split(',').map(name => name.trim()).filter(Boolean);
  return fallback.map(name => renderSignaturePerson(name, label, stamp, textStyles)).filter(Boolean).join('');
}

export function signatureBlockHTML(label, people, fallbackNames = '', stamp = '') {
  const signatures = signaturePeopleHTML(people, fallbackNames, label, stamp);
  if (!signatures) return '';
  return `<div class="digital-signature-block"><div class="digital-signature-people">${signatures}</div></div>`;
}

export function profileMatchesVisa(visa, profile) {
  const name = String(profile && (profile.full_name || profile.nom_complet) || '').trim();
  return !!name && String(visa || '').includes(name);
}
