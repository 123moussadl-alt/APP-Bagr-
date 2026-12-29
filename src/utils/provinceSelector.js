import {
  PROVINCES,
  NAKAMBE_CEB_STORAGE_KEY,
  DEFAULT_PROVINCE_ID,
  getProvince,
  normalizeCebKey,
  findOfficialCeb,
  resolveInitialCeb
} from '../config/nakambeRegistry.js';
import { getActiveProvinceId } from '../supabaseClient.js';

export const NAKAMBE_BRAND_TITLE = "Éduc' Nakambé";
export const NAKAMBE_DOCUMENT_TITLE = "Éduc' Nakambé — Plateforme de Gestion Scolaire";
const NAKAMBE_SLOGAN = "La rigueur pédagogique et l'innovation numérique au cœur de chaque classe du Nakambé";

/** Titre de marque : Éduc' [CEB], ou Éduc' Nakambé sans CEB. */
export function cebBrandTitle(cebLabel) {
  const label = String(cebLabel || '').trim();
  return label ? `Éduc' ${label}` : NAKAMBE_BRAND_TITLE;
}

/** Niveau 1 : utilisateur non connecté, toujours Éduc' Nakambé (aucune CEB lue). */
export function applyNakambeIdentity() {
  if (typeof document === 'undefined') return;
  document.title = NAKAMBE_DOCUMENT_TITLE;
  document.querySelectorAll(
    '[data-ceb-title], .role-topbar-brand, .role-header-brand strong, .topbar-brand strong, .app-drawer-brand-text strong, .landing-brand strong, .role-brand strong'
  ).forEach(el => {
    el.textContent = NAKAMBE_BRAND_TITLE;
  });
  document.querySelectorAll('[data-ceb-slogan]').forEach(el => {
    el.textContent = NAKAMBE_SLOGAN;
  });
}

/** Devise personnalisée selon la CEB active. */
export function cebSlogan(cebLabel) {
  const label = String(cebLabel || '').trim();
  return `La rigueur pédagogique et l'innovation numérique au cœur de chaque classe${label ? ' de ' + label : ''}`;
}

export function escapeCebHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Options de la liste déroulante CEB pour une province. */
export function renderCebOptions(provinceId, selectedCeb, { includeAutre = false } = {}) {
  const province = getProvince(provinceId || DEFAULT_PROVINCE_ID);
  const cebs = province.cebs || [];
  const wanted = normalizeCebKey(selectedCeb);
  const active = cebs.find(ceb => normalizeCebKey(ceb) === wanted) || province?.defaultCeb || cebs[0] || '';
  const options = cebs.map(ceb =>
    `<option value="${escapeCebHtml(ceb)}"${ceb === active ? ' selected' : ''}>${escapeCebHtml(ceb)}</option>`
  ).join('');
  return options + (includeAutre ? '<option value="__autre__">+ Autre CEB (saisir le nom)</option>' : '');
}

/**
 * Sélecteur Province (Région du Nakambé) suivi de la liste complète des CEB
 * de la province (Boulgou par défaut).
 */
export function renderProvinceSelect(activeProvinceId, selectId = 'provinceSelect', options = {}) {
  const emptyProvinceLabel = options.emptyProvinceLabel || '';
  const emptyCebLabel = options.emptyCebLabel || '';
  const allowEmpty = !!emptyProvinceLabel;
  const active = (allowEmpty && !activeProvinceId)
    ? null
    : (getProvince(activeProvinceId) || getProvince(DEFAULT_PROVINCE_ID));
  const activeCeb = (!allowEmpty && active)
    ? (resolveInitialCeb(active.id) || active?.defaultCeb || '')
    : '';
  const includeAutre = !!options.includeAutre;
  const includeCeb = options.includeCeb !== false;
  const provinceOptions = (emptyProvinceLabel ? `<option value="" selected disabled>${escapeCebHtml(emptyProvinceLabel)}</option>` : '') +
    PROVINCES.map(province => `<option value="${province.id}" ${(!emptyProvinceLabel && province.id === active?.id) ? 'selected' : ''}>${province.label}</option>`).join('');
  const cebOptions = (active && !emptyProvinceLabel)
    ? renderCebOptions(active.id, activeCeb, { includeAutre })
    : (emptyCebLabel ? `<option value="" selected disabled>${escapeCebHtml(emptyCebLabel)}</option>` : '');
  const cebDisabled = (emptyProvinceLabel || emptyCebLabel) ? ' disabled' : '';
  return `
    <div class="form-group province-selector">
      <label for="${selectId}">Province (Région du Nakambé)</label>
      <select id="${selectId}" name="province" aria-label="Province de la Région du Nakambé">
        ${provinceOptions}
      </select>
    </div>
    ${includeCeb ? `
    <div class="form-group province-ceb-selector">
      <label for="cebSelect">Circonscription (CEB)</label>
      <select id="cebSelect" name="ceb" aria-label="Circonscription d'Éducation de Base"${cebDisabled}>
        ${cebOptions}
      </select>
      ${includeAutre ? '<input type="text" id="cebAutreInput" name="ceb_autre" placeholder="Nom de la nouvelle CEB (ex: CEB de Tenkodogo)" style="display:none;margin-top:8px">' : ''}
    </div>
    ` : ''}
  `;
}

/** CEB active mémorisée pour la province (URL, localStorage ou défaut). */
export function getActiveCeb(provinceId = getActiveProvinceId()) {
  const province = getProvince(provinceId);
  return resolveInitialCeb(province.id) || province?.defaultCeb || '';
}

/**
 * Mémorise la CEB choisie (localStorage nakambe_active_ceb + URL ?ceb=...)
 * et met à jour le titre et la devise affichés (sauf si applyBrand === false).
 */
export function setActiveCeb(cebLabel, provinceId = getActiveProvinceId(), applyBrand = true) {
  const province = getProvince(provinceId);
  const cebs = province.cebs || [];
  const official = findOfficialCeb(province.id, cebLabel) || province?.defaultCeb || cebs[0] || '';
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(NAKAMBE_CEB_STORAGE_KEY, official);
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.location && window.history && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.set('province', province.id);
      url.searchParams.set('ceb', official);
      window.history.replaceState(window.history.state, '', url.toString());
    }
  } catch (_) {}
  if (applyBrand) applyCebIdentity(official);
  return official;
}

/** Met à jour document.title, les titres et les devises à l'écran. */
export function applyCebIdentity(cebLabel) {
  const label = String(cebLabel || '').trim();
  if (!label) { applyNakambeIdentity(); return; }
  if (typeof document === 'undefined') return;
  document.title = cebBrandTitle(label);
  document.querySelectorAll(
    '[data-ceb-title], .role-topbar-brand, .role-header-brand strong, .topbar-brand strong, .app-drawer-brand-text strong, .landing-brand strong, .role-brand strong'
  ).forEach(el => {
    el.textContent = cebBrandTitle(label);
  });
  const slogan = cebSlogan(label);
  document.querySelectorAll('[data-ceb-slogan]').forEach(el => {
    el.textContent = slogan;
  });
}
