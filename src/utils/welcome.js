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
  const { dateLabel } = getGreetingParts();

  return `
  <section class="welcome-hero no-print" data-welcome-hero="1">
    <div class="welcome-hero__glow" aria-hidden="true"></div>
    <div class="welcome-hero__content">
      <div class="welcome-hero__main">
        <p class="welcome-hero__date">${esc(dateLabel)}</p>
      </div>
    </div>
  </section>`;
}

export function buildEphemeralGreetingHTML(state) {
  const { greeting } = getGreetingParts();
  const name = displayName(state);
  return `
  <div class="ephemeral-greeting no-print" data-ephemeral-greeting="1" style="position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:9999;padding:14px 24px;border-radius:12px;background:linear-gradient(135deg,#047857,#0f766e);color:#fff;font-weight:700;font-size:16px;box-shadow:0 8px 24px rgba(0,0,0,.25);display:flex;align-items:center;gap:12px;transition:opacity .5s ease">
    <span>👋 ${esc(greeting)}, ${esc(name)} !</span>
    <button type="button" data-greeting-close="1" aria-label="Fermer" style="background:rgba(255,255,255,.2);border:none;color:#fff;font-size:16px;cursor:pointer;border-radius:6px;padding:2px 8px">✕</button>
  </div>`;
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
  // Afficher la bannière éphémère d'accueil
  mountEphemeralGreeting(state);
}

function mountEphemeralGreeting(state) {
  // Supprimer l'ancienne bannière si elle existe
  document.querySelectorAll('[data-ephemeral-greeting]').forEach(el => el.remove());
  const div = document.createElement('div');
  div.innerHTML = buildEphemeralGreetingHTML(state);
  const banner = div.firstElementChild;
  document.body.appendChild(banner);
  // Disparition au clic sur X
  banner.querySelector('[data-greeting-close]')?.addEventListener('click', () => {
    banner.style.opacity = '0';
    setTimeout(() => banner.remove(), 500);
  });
  // Disparition automatique après 4,5 secondes
  setTimeout(() => {
    banner.style.opacity = '0';
    setTimeout(() => banner.remove(), 500);
  }, 4500);
}

export function refreshWelcomeHero(container, state) {
  const host = container?.querySelector?.('.welcome-hero-host');
  if (!host) return mountWelcomeHero(container, state);
  const existing = host.querySelector('.welcome-hero');
  if (!existing) return mountWelcomeHero(container, state);
  // Update dynamic parts only to avoid jank
  const { dateLabel } = getGreetingParts();
  existing.querySelector('.welcome-hero__date').textContent = dateLabel;
}
