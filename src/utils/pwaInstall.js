/**
 * Installation PWA — fenêtre modale qui s'affiche à chaque ouverture.
 */

let deferredPrompt = null;
let wired = false;
let dismissedInThisSession = false;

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
      "Ouvrez ce lien dans Chrome (Android) ou Safari (iPhone) : le menu en haut à droite propose Ouvrir dans le navigateur.",
      "Dans Chrome, touchez then Installer l'application. Dans Safari, touchez Partager puis Sur l'écran d'accueil."
    ];
  }
  if (isIos()) {
    return [
      "Touchez le bouton Partager (le carré avec une flèche) en bas de Safari.",
      "Choisissez Sur l'écran d'accueil, puis Ajouter."
    ];
  }
  return [
    "Ouvrez le menu du navigateur ( en Chrome, en Edge).",
    "Touchez Installer l'application ou Ajouter à l'écran d'accueil."
  ];
}

function closeModal() {
  const overlay = document.querySelector('.install-guide-overlay');
  if (overlay) {
    overlay.remove();
    localStorage.setItem('educ_nakambe_pwa_dismissed', '1');
  }
}

function openModal() {
  if (isStandalone() || dismissedInThisSession) return;
  try { if (localStorage.getItem('educ_nakambe_pwa_dismissed') === '1') return; } catch (_) {}
  closeModal();
  const steps = guideSteps();
  const nativeAvailable = !!deferredPrompt;
  const overlay = document.createElement('div');
  overlay.className = 'install-guide-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = `<div class="install-guide-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px"><h3 style="margin:0">Installer l'application</h3><button type="button" class="btn-install secondary" data-install-close aria-label="Fermer">X</button></div><p>Ajoutez Educ'CEB Bagré à votre écran d'accueil pour l'ouvrir comme une application.</p>${nativeAvailable ? '' : '<ol>' + steps.map(s => '<li>' + s + '</li>').join('') + '</ol>'}<div style="display:flex;gap:12px;margin-top:14px;flex-wrap:wrap"><button type="button" class="btn-install" data-install-confirm>Installer l'application</button><button type="button" class="btn-install secondary" data-install-close>Fermer</button></div></div>`;
  overlay.addEventListener('click', (event) => {
    const closeBtn = event.target.closest('[data-install-close]');
    const confirmBtn = event.target.closest('[data-install-confirm]');
    if (closeBtn) {
      dismissedInThisSession = true;
      closeModal();
      return;
    }
    if (confirmBtn) {
      closeModal();
      triggerInstall();
      return;
    }
    if (event.target === overlay) {
      dismissedInThisSession = true;
      closeModal();
    }
  });
  document.body.appendChild(overlay);
}

async function triggerInstall() {
  if (isStandalone()) {
    openModal();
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
  openModal();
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
    dismissedInThisSession = false;
  });

  setTimeout(() => {
    if (isStandalone() || dismissedInThisSession) return;
    try { if (localStorage.getItem('educ_nakambe_pwa_dismissed') === '1') return; } catch (_) {}
    openModal();
  }, 1200);

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-install-app]');
    if (!button) return;
    event.preventDefault();
    triggerInstall();
  });
}