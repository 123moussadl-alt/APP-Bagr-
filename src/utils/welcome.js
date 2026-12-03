/**
 * Welcome hero/banner UI — pure visual, no DB/business logic changes.
 */
import { esc } from './format.js';

function getGreetingParts(date = new Date()) {
  const hour = date.getHours();
  const greeting = hour >= 18 ? 'Bonsoir' : 'Bonjour';
  const dateLabel = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(date);
  return { greeting, dateLabel: dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1) };
}

function displayName(state) {
  const profile = state?.realProfile || state?.profile || {};
  const nom = String(profile.nom || '').trim();
  const prenom = String(profile.prenom || '').trim();
  if (nom || prenom) return `${nom} ${prenom}`.trim();
  const full = String(profile.full_name || '').trim();
  if (!full) return 'cher utilisateur';
  // full_name may be "Prénom Nom" or "Nom Prénom" - keep as-is, but avoid role labels.
  return full;
}

export function buildWelcomeHeroHTML(state) {
  const { greeting, dateLabel } = getGreetingParts();
  const name = displayName(state);

  return `
  <section class="welcome-hero no-print" data-welcome-hero="1">
    <div class="welcome-hero__glow" aria-hidden="true"></div>
    <div class="welcome-hero__content">
      <div class="welcome-hero__main">
        <p class="welcome-hero__date">${esc(dateLabel)}</p>
        <h2 class="welcome-hero__greeting">👋 ${esc(greeting)}, <span class="welcome-hero__name">${esc(name)}</span></h2>
        <p class="welcome-hero__subtitle">« Ravi de vous retrouver »</p>
      </div>
    </div>
  </section>`;
}

export function mountWelcomeHero(container, state) {
  const roleMain = container?.querySelector?.('.role-main');
  if (!roleMain) return;
  let host = roleMain.querySelector('.welcome-hero-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'welcome-hero-host';
    const viewContainer = roleMain.querySelector('#viewContainer');
    if (viewContainer) roleMain.insertBefore(host, viewContainer);
    else roleMain.prepend(host);
  }
  host.innerHTML = buildWelcomeHeroHTML(state);
}

export function refreshWelcomeHero(container, state) {
  const host = container?.querySelector?.('.welcome-hero-host');
  if (!host) return mountWelcomeHero(container, state);
  const existing = host.querySelector('.welcome-hero');
  if (!existing) return mountWelcomeHero(container, state);
  // Update dynamic parts only to avoid jank
  const { greeting, dateLabel } = getGreetingParts();
  existing.querySelector('.welcome-hero__greeting').innerHTML = `👋 ${esc(greeting)}, <span class="welcome-hero__name">${esc(displayName(state))}</span>`;
  existing.querySelector('.welcome-hero__date').textContent = dateLabel;
}
