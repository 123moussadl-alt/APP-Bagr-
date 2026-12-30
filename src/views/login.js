import { ADMIN_MASTER_EMAIL, getActiveProvince, getActiveProvinceId } from '../supabaseClient.js';
import { DEFAULT_PROVINCE_ID } from '../config/nakambeRegistry.js';
import {
  renderProvinceSelect,
  renderCebOptions,
  getActiveCeb,
  setActiveCeb,
  applyCebIdentity,
  cebBrandTitle,
  cebSlogan,
  escapeCebHtml
} from '../utils/provinceSelector.js';

/**
 * Vue de connexion — Identifiant simple sans Gmail
 */

export function renderLogin({ adminAccess = false } = {}) {
  const hour = new Date().getHours();
  const greeting = hour >= 18 ? 'Bonsoir' : 'Bienvenue';
  const province = getActiveProvince();
  const ceb = getActiveCeb(province.id) || (province && province.defaultCeb) || '';
  const brandTitle = "Éduc' Nakambé";
  const slogan = "La rigueur pédagogique et l'innovation numérique au cœur de chaque classe du Nakambé";
  return `
    <div class="auth-container" style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; min-height: 100dvh; padding: 16px; box-sizing: border-box;">
      <div class="auth-card" style="width: 100%; max-width: 440px; margin: 0 auto; box-sizing: border-box;">
        <div class="auth-top-nav">
          <button type="button" class="auth-back-home" data-action="go-home">← Retour à l'accueil</button>
        </div>
        <div class="auth-header">
          <div class="auth-welcome-badge">🌿 Plateforme éducative de la Région du Nakambé</div>
          <img src="/logo.png" alt="Logo" style="width: 72px; height: 72px; border-radius: 16px; object-fit: cover; margin: 0 auto 12px; display: block;" />
          <h1>${adminAccess ? "Espace Administrateur Principal — Éduc' Nakambé" : "Éduc' Nakambé"}</h1>
          <p class="auth-welcome-sub">${adminAccess ? 'Connectez-vous avec votre compte administrateur vérifié.' : `${greeting} ! Un espace chaleureux, simple et sécurisé pour accompagner les éducateurs du Nakambé.`}</p>
          <p class="auth-welcome-quote" data-ceb-slogan>La rigueur pédagogique et l'innovation numérique au cœur de chaque classe du Nakambé.</p>
        </div>

        <form id="${adminAccess ? 'adminLoginForm' : 'loginForm'}" class="auth-form">
          ${adminAccess
            ? `
              <div class="form-group">
                <label for="adminProvince">Province</label>
                <select id="adminProvince" name="adminProvince" aria-label="Province de la Région du Nakambé" required>
                  <option value="boulgou" selected>Boulgou (Base 1)</option>\n                  <option value="koulpelogo">Koulpélogo & Kourittenga (Base 2)</option>
                </select>
              </div>
              <div class="form-group">
                <label for="adminCode">Code Maître Administrateur</label>
                <input id="adminCode" type="password" name="adminCode" autocomplete="current-password" required>
              </div>
              <p id="adminLoginStatus" role="alert" aria-live="assertive" style="display:none;margin:0 0 10px;padding:10px 12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:13px;font-weight:700"></p>
            `
            : `
              <div class="form-group">
                <label>Identifiant (téléphone ou nom d'utilisateur)</label>
                <input type="text" name="identifiant" placeholder="Ex: 0701234567 ou m.diallo" required>
              </div>
              <div class="form-group">
                <label>Mot de passe</label>
                <input type="password" name="password" required>
              </div>
              <button type="button" class="auth-link forgot-btn" style="display:block;margin:-4px 0 10px;font-size:13px">Mot de passe oublié ?</button>
            `}
          <button type="submit" class="btn-primary">${adminAccess ? 'Accéder au panneau Admin' : 'Se connecter'}</button>
        </form>

        <button type="button" class="btn-install" data-install-app>📲 Installer l'application</button>

        ${adminAccess
          ? '<p class="auth-footer"><a class="auth-link" href="/">Retour à la connexion</a></p>'
          : `
            <p class="auth-footer">
              Pas encore de compte ? <button type="button" class="auth-link register-btn">Créer un compte</button>
            </p>
          `}
      </div>
      <p class="ceb-devise" data-ceb-slogan style="text-align:center;font-size:12px;color:#64748b;margin:14px 0 0;font-style:italic">${escapeCebHtml(slogan)}</p>
    </div>
  `;
}

export function renderAdminLogin() {
  return renderLogin({ adminAccess: true });
}

export function renderLanding() {
  const province = getActiveProvince();
  const ceb = getActiveCeb(province.id) || (province && province.defaultCeb) || '';
  const brandTitle = "Éduc' Nakambé";
  const slogan = "La rigueur pédagogique et l'innovation numérique au cœur de chaque classe du Nakambé";
  const features = [
    ['📋', 'Registre d\'appel journalier & Arrêts mensuels', 'Suivi des demi-journées, absences, clôture des mois et taux de fréquentation.'],
    ['📝', 'Cahier des notes & Bulletins trimestriels / annuels', 'Moyennes, rangs, appréciations et décisions de passage.'],
    ['📊', 'Fiches Synthèses (BILAN Trimestriel) & PAI', 'Analyse par discipline et Plan d\'Amélioration Individuelle.'],
    ['🏃', 'Examens Blancs CM1/CM2 & Sport (EPS)', 'Vitesse & Saut calibrés automatiquement sur le barème officiel CEP.'],
    ['🏛️', 'Pilotage CEB & Statistiques', 'Suivi des agents, directeurs, effectifs EDF et handicap, exports PDF & Excel.'],
    ['✍️', 'Cachets numériques bleus & Signatures tactiles', 'Documents officiels prêts à imprimer en A4, signés et tamponnés.']
  ];
  return `
    <div class="landing-page">
      <header class="landing-header">
        <div class="landing-brand">
          <img src="/logo.png" alt="Logo" class="landing-logo" />
          <strong data-ceb-title>${esc(brandTitle)}</strong>
        </div>
        <div class="landing-actions">
          <button type="button" class="btn landing-btn" data-action="go-login">🔐 Se connecter</button>
          <button type="button" class="btn landing-btn secondary" data-action="go-register">✨ Créer un compte</button>
          <button type="button" class="btn-install" data-install-app>📲 Installer l'application</button>
        </div>
      </header>

      <section class="landing-hero">
        <h1 data-ceb-title>${esc(brandTitle)}</h1>
        <p class="landing-slogan" data-ceb-slogan>${esc(slogan)}</p>
        <p class="landing-sub">Plateforme officielle de gestion scolaire de la Région du Nakambé (Burkina Faso).</p>
      </section>

      <section class="landing-features" aria-label="Fonctionnalités clés">
        ${features.map(([icon, title, text]) => `
          <article class="landing-card">
            <div class="landing-card-icon" aria-hidden="true">${icon}</div>
            <h2>${esc(title)}</h2>
            <p>${esc(text)}</p>
          </article>`).join('')}
      </section>

      <p class="ceb-devise" data-ceb-slogan style="text-align:center;font-size:12px;color:#64748b;margin:14px 0 0;font-style:italic">${esc(slogan)}</p>
      <footer class="landing-footer">© ${new Date().getFullYear()} ${esc(brandTitle)} <button type="button" class="btn-install" data-install-app style="margin-left:10px;font-size:12px;padding:4px 10px">📲 Installer l'application</button></footer>
    </div>
  `;
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function setupLogin(container, { onRegister, onLogin, onForgot, onGoLogin, onGoRegister, onGoHome, onProvinceChange }) {
  // Connexion : le client Supabase suit toujours la province réellement affichée
  // par le sélecteur (Boulgou / Base 1 par défaut si aucune province n'est choisie).
  const provinceSelect = container.querySelector('#adminProvince');
  const syncProvince = () => {
    const displayed = provinceSelect ? String(provinceSelect.value || '').trim() : '';
    const provinceId = displayed || DEFAULT_PROVINCE_ID;
    if (provinceSelect && !displayed) provinceSelect.value = provinceId;
    if (typeof onProvinceChange === 'function') {
      try { onProvinceChange(provinceId); } catch (error) { console.warn('Changement de province :', error); }
    }
    return provinceId;
  };
  if (provinceSelect) {
    if (!String(provinceSelect.value || '').trim()) provinceSelect.value = DEFAULT_PROVINCE_ID;
    syncProvince();
    provinceSelect.addEventListener('change', syncProvince);
  }
  const form = container.querySelector('#loginForm, #adminLoginForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      // Synchronisation immédiate avant handleLogin / signInWithPassword.
      const displayedProvinceId = provinceSelect ? syncProvince() : null;
      const formData = new FormData(form);
      const adminStatus = container.querySelector('#adminLoginStatus');
      if (adminStatus) { adminStatus.style.display = 'none'; adminStatus.textContent = ''; }
      try {
        const masterCodeInput = (formData.get('adminCode') || '').toString().trim();
        const isAdminForm = form.id === 'adminLoginForm';
        const credentials = isAdminForm
          ? {
            identifiant: ADMIN_MASTER_EMAIL,
            password: masterCodeInput,
            province: displayedProvinceId || DEFAULT_PROVINCE_ID
          }
          : {
            identifiant: formData.get('identifiant'),
            password: formData.get('password'),
            province: displayedProvinceId || undefined
          };
        await onLogin(credentials);
      } catch (err) {
        // Message clair uniquement si le code administrateur est réellement faux
        // (ou si la base de la province choisie n'est pas configurée).
        if (adminStatus && err && err.adminMessage) {
          adminStatus.textContent = err.adminMessage;
          adminStatus.style.display = 'block';
        }
      }
    });
  }

  const registerBtn = container.querySelector('.register-btn');
  if (registerBtn && onRegister) {
    registerBtn.addEventListener('click', () => onRegister());
  }

  const forgotBtn = container.querySelector('.forgot-btn');
  if (forgotBtn && onForgot) {
    forgotBtn.addEventListener('click', () => {
      const identifiantInput = container.querySelector('input[name="identifiant"]');
      onForgot(identifiantInput ? identifiantInput.value : '');
    });
  }

  const goLogin = container.querySelector('[data-action="go-login"]');
  if (goLogin && onGoLogin) goLogin.addEventListener('click', () => onGoLogin());
  const goRegister = container.querySelector('[data-action="go-register"]');
  if (goRegister && onGoRegister) goRegister.addEventListener('click', () => onGoRegister());
  container.querySelectorAll('[data-action="go-home"]').forEach(btn => {
    if (onGoHome) btn.addEventListener('click', () => onGoHome());
  });
}

export function renderForgotPassword({ prefillIdentifiant = '' } = {}) {
  const prefill = String(prefillIdentifiant || '');
  return `
    <div class="auth-container">
      <div class="auth-card">
        <div class="auth-header">
          <img src="/logo.png" alt="Logo" style="width: 72px; height: 72px; border-radius: 16px; object-fit: cover; margin: 0 auto 12px; display: block;" />
          <h1>Mot de passe oublié</h1>
          <p>Vérifiez votre identité pour réinitialiser votre mot de passe.</p>
        </div>
        ${prefill ? `
        <div role="status" style="margin:0 0 14px;padding:12px 14px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:13px;line-height:1.5">
          ⚠️ Ce nom d'utilisateur ou identifiant est déjà utilis\u00e9 par un compte existant. Vous ne pouvez pas cr\u00e9er un second compte : utilisez ce formulaire \u00ab Mot de passe oubli\u00e9 \u00bb pour r\u00e9initialiser votre acc\u00e8s.
        </div>` : ''}
        <form id="forgotForm" class="auth-form">
          <div class="form-group">
            <label>Identifiant (Nom d'utilisateur / Email)</label>
            <input id="forgotIdentifiant" type="text" name="identifiant" value="${esc(prefill)}" required ${prefill ? 'autofocus' : ''}>
          </div>
          <div class="form-group">
            <label>Matricule officiel</label>
            <input type="text" name="matricule" required>
          </div>
          <div class="form-group">
            <label>Numéro de téléphone enregistré dans votre profil</label>
            <input type="tel" name="telephone" required>
          </div>
          <div class="form-group">
            <label>Nouveau mot de passe</label>
            <input type="password" name="newPassword" minlength="6" required>
          </div>
          <div class="form-group">
            <label>Confirmer le nouveau mot de passe</label>
            <input type="password" name="confirmPassword" minlength="6" required>
          </div>
          <p id="forgotStatus" role="status" aria-live="polite"></p>
          <button type="submit" class="btn-primary">Réinitialiser mon mot de passe</button>
        </form>
        <p class="auth-footer"><button type="button" class="auth-link" data-action="go-login">Retour à la connexion</button></p>
      </div>
    </div>
  `;
}

export function setupForgotPassword(container, { onDone, supabase, prefillIdentifiant = '' }) {
  const form = container.querySelector('#forgotForm');
  const status = container.querySelector('#forgotStatus');
  if (prefillIdentifiant) {
    const input = container.querySelector('#forgotIdentifiant');
    if (input) setTimeout(() => { try { input.focus(); input.select(); } catch (_) {} }, 60);
  }
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const identifiant = (data.get('identifiant') || '').toString().trim();
      const matricule = (data.get('matricule') || '').toString().trim();
      const telephone = (data.get('telephone') || '').toString().trim();
      const newPassword = (data.get('newPassword') || '').toString();
      const confirmPassword = (data.get('confirmPassword') || '').toString();
      if (newPassword.length < 6) {
        status.textContent = '❌ Le mot de passe doit contenir au moins 6 caractères.';
        status.style.color = '#dc2626';
        return;
      }
      if (newPassword !== confirmPassword) {
        status.textContent = '❌ Les deux mots de passe ne correspondent pas.';
        status.style.color = '#dc2626';
        return;
      }
      try {
        const { data: ok, error } = await supabase.rpc('self_reset_password', {
          p_identifiant: identifiant,
          p_matricule: matricule,
          p_telephone: telephone,
          p_new_password: newPassword
        });
        if (error) throw error;
        if (ok === true) {
          status.textContent = '✅ Mot de passe réinitialisé avec succès ! Vous pouvez maintenant vous connecter.';
          status.style.color = '#15803d';
          setTimeout(() => { if (onDone) onDone(); }, 1800);
        } else {
          status.textContent = "❌ Les informations saisies (Identifiant, Matricule ou Téléphone) ne correspondent à aucun compte. Vérifiez vos données ou contactez l'Administrateur Principal.";
          status.style.color = '#dc2626';
        }
      } catch (err) {
        status.textContent = '❌ ' + (err && err.message ? err.message : 'Erreur lors de la réinitialisation.');
        status.style.color = '#dc2626';
      }
    });
  }
  const back = container.querySelector('[data-action="go-login"]');
  if (back && onDone) back.addEventListener('click', () => onDone());
}
