/**
 * Installation PWA — bouton « 📲 Installer l'application ».
 *
 * Le navigateur émet `beforeinstallprompt` quand l'application est
 * installable. On garde cet événement pour l'ouvrir au clic du bouton.
 * Si le navigateur ne le fournit pas (iOS, navigateur intégré WhatsApp,
 * Facebook, Instagram…), on affiche un guide en 2 étapes.
 */

let deferredPrompt = null;
let wired = false;

function isStandalone() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
  } catch (error) { /* matchMedia indisponible */ }
  return window.navigator.standalone === true;
}

function isInAppBrowser() {
  const ua = navigator.userAgent || '';
  return /WhatsApp|FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|Twitter|LinkedInApp/i.test(ua);
}

function isIos() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function guideSteps() {
  if (isInAppBrowser()) {
    return [
      'Ouvrez ce lien dans Chrome (Android) ou Safari (iPhone) : le menu ⋯ en haut à droite propose « Ouvrir dans le navigateur ».',
      'Dans Chrome, touchez ⋮ puis « Installer l\'application ». Dans Safari, touchez Partager puis « Sur l\'écran d\'accueil ».'
    ];
  }
  if (isIos()) {
    return [
      'Touchez le bouton Partager (le carré avec une flèche) en bas de Safari.',
      'Choisissez « Sur l\'écran d\'accueil », puis « Ajouter ».'
    ];
  }
  return [
    'Ouvrez le menu du navigateur (⋮ dans Chrome, … dans Edge).',
    'Touchez « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».'
  ];
}

function closeGuide() {
  const overlay = document.querySelector('.install-guide-overlay');
  if (overlay) overlay.remove();
}

function showGuide() {
  closeGuide();
  const steps = guideSteps();
  const overlay = document.createElement('div');
  overlay.className = 'install-guide-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = `
    <div class="install-guide-card">
      <h3>📲 Installer l'application</h3>
      <p>Ajoutez Educ'CEB Bagré à votre écran d'accueil pour l'ouvrir comme une application.</p>
      <ol>${steps.map(step => `<li>${step}</li>`).join('')}</ol>
      <button type="button" class="btn-install" data-install-close>Fermer</button>
    </div>
  `;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target.closest('[data-install-close]')) closeGuide();
  });
  document.body.appendChild(overlay);
}

async function promptInstall() {
  if (isStandalone()) {
    showGuide();
    return;
  }
  if (deferredPrompt) {
    const prompt = deferredPrompt;
    deferredPrompt = null;
    try {
      prompt.prompt();
      await prompt.userChoice;
    } catch (error) { /* l'utilisateur a annulé */ }
    return;
  }
  showGuide();
}

export function initPwaInstall() {
  if (wired || typeof window === 'undefined') return;
  wired = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-install-app]');
    if (!button) return;
    event.preventDefault();
    promptInstall();
  });
}
