/**
 * HolidayBanner — bannière automatique des fêtes officielles selon la date du jour.
 * Ne s'affiche que pour les dates spécifiées.
 */
import { esc } from './format.js';

export function getHolidayMessage(date = new Date()) {
  const d = date.getDate();
  const m = date.getMonth() + 1; // 1-based
  const year = date.getFullYear();

  // Fin d'année & Nouvel An
  if (m === 12 && d >= 25 && d <= 31) {
    return `✨ Joyeuses fêtes de fin d'année et meilleurs vœux de Bonne Année ${year + 1} à toute la CEB de Bagré ! ✨`;
  }
  if (m === 1 && d >= 1 && d <= 15) {
    return `🎉 Bonne et heureuse année ${year} à toute la communauté éducative de la CEB de Bagré ! 🎉`;
  }
  // 8 mars - Fête de la Femme
  if (m === 3 && d === 8) {
    return `🌸 Bonne fête de la Femme ! Hommage à toutes les enseignantes, directrices et actrices de l'éducation de la CEB de Bagré. 🌸`;
  }
  // 11 décembre - Fête nationale de l'Indépendance du Burkina Faso
  if (m === 12 && d === 11) {
    return `🇧🇫 Bonne fête nationale de l'Indépendance du Burkina Faso (11 Décembre) ! 🇧🇫`;
  }
  return null;
}

export function buildHolidayBannerHTML(date = new Date()) {
  const msg = getHolidayMessage(date);
  if (!msg) return '';
  return `
  <div class="holiday-banner no-print" data-holiday-banner="1" style="padding:12px 16px;margin:0 0 12px;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#fff;font-weight:700;text-align:center;box-shadow:0 4px 12px rgba(0,0,0,.15)">
    ${esc(msg)}
  </div>`;
}

export function mountHolidayBanner(container, date = new Date()) {
  const roleMain = container?.querySelector?.('.role-main');
  if (!roleMain) return;
  let host = roleMain.querySelector('.holiday-banner-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'holiday-banner-host';
    const viewContainer = roleMain.querySelector('#viewContainer');
    if (viewContainer) roleMain.insertBefore(host, viewContainer);
    else roleMain.prepend(host);
  }
  host.innerHTML = buildHolidayBannerHTML(date);
}