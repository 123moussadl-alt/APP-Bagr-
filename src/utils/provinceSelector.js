import { PROVINCES, getProvince, DEFAULT_PROVINCE_ID } from '../config/nakambeRegistry.js';

/** Sélecteur de province de la Région du Nakambé (Boulgou par défaut). */
export function renderProvinceSelect(activeProvinceId, selectId = 'provinceSelect') {
  const active = getProvince(activeProvinceId) || getProvince(DEFAULT_PROVINCE_ID);
  return `
    <div class="form-group province-selector">
      <label for="${selectId}">Province (Région du Nakambé)</label>
      <select id="${selectId}" name="province" aria-label="Province de la Région du Nakambé">
        ${PROVINCES.map(province => `<option value="${province.id}" ${province.id === active.id ? 'selected' : ''}>${province.label}</option>`).join('')}
      </select>
      <small>Le changement de province bascule automatiquement l'application sur la base officielle de cette province.</small>
    </div>
  `;
}
