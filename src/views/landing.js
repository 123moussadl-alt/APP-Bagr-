/** Page d'accueil vitrine (« Landing Page ») Éduc' Nakambé.
 * Affichée quand l'utilisateur n'est pas connecté.
 * Couleurs vert clair / bleu clair, boutons 3D, menu tiroir.
 */
export function renderLanding({ onGoLogin, onGoRegister }) {
  const renderMenu = () => `    <div class="app-drawer-overlay" id="landingDrawer">
      <aside class="app-drawer" role="dialog" aria-modal="true" aria-label="Menu de navigation">
        <div class="app-drawer-header">
          <div class="app-drawer-brand-text">
            <strong>Éduc' Nakambé</strong>
          </div>
          <button type="button" class="app-drawer-close" aria-label="Fermer le menu">✕</button>
        </div>
        <nav class="app-drawer-nav">
          <button type="button" class="app-drawer-item" data-section="features">Fonctionnalités & Modules</button>
          <button type="button" class="app-drawer-item" data-section="security">Sécurité & Confidentialité des données</button>
          <button type="button" class="app-drawer-item" data-section="testimonials">Témoignages</button>
          <button type="button" class="app-drawer-item" data-section="faq">FAQ</button>
          <button type="button" class="app-drawer-item" data-section="help">Aide & Support</button>
        </nav>
      </aside>
    </div>`;

  const hero = `    <section class="landing-hero">
      <h1>Éduc' Nakambé</h1>
      <p>Gestion pédagogique et administrative des écoles primaires des provinces du Boulgou, Koulpélogo et Kourittenga</p>
      <div class="landing-cta">
        <button type="button" class="landing-btn" data-action="go-login">Se connecter</button>
        <button type="button" class="landing-btn secondary" data-action="go-register">Créer un compte</button>
      </div>
    </section>`;

  const features = `    <section class="landing-features" id="features" aria-label="Fonctionnalités clés">
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">📋</div>
        <h2>Registre d'appel journalier & Arrêts mensuels</h2>
        <p>Suivi des demi-journées, absences, clôture des mois et taux de fréquentation.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">📝</div>
        <h2>Cahier des notes & Bulletins trimestriels / annuels</h2>
        <p>Moyennes, rangs, appréciations et décisions de passage.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">📊</div>
        <h2>Fiches Synthèses (BILAN Trimestriel) & PAI</h2>
        <p>Analyse par discipline et Plan d'Amélioration Individuel.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">🏃</div>
        <h2>Examens Blancs CM1/CM2 & Sport (EPS)</h2>
        <p>Vitesse & Saut calibrés automatiquement sur le barème officiel CEP.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">🏛️</div>
        <h2>Pilotage CEB & Statistiques</h2>
        <p>Suivi des agents, directeurs, effectifs EDF et handicap, exports PDF & Excel.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">✍️</div>
        <h2>Cachets numériques bleus & Signatures tactiles</h2>
        <p>Documents officiels prêts à imprimer en A4, signés et tamponnés.</p>
      </article>
    </section>`;

  const security = `    <section class="landing-security" id="security">
      <h2>Sécurité & Confidentialité des données</h2>
      <p>Bases de données isolées par province.
      Accès protégé par Code École et validation administrateur.
      Sauvegarde cloud sécurisée avec chiffrement.</p>
    </section>`;

  const testimonials = `    <section class="landing-testimonials" id="testimonials">
      <h2>Retours d'expérience (Témoignages)</h2>
      <article class="landing-testimonial">
        <strong>Professeur, CEB de Bagré :</strong> "Finis les calculs manuels de moyennes, les fiches synthèses sont instantanées."
      </article>
      <article class="landing-testimonial">
        <strong>Directeur, CEB de Koulpélogo :</strong> "Registres sécurisés, plus besoin de papier, gain de temps considérable."
      </article>
      <article class="landing-testimonial">
        <strong>CEB de Kourittenga :</strong> "La plateforme est intuitive, mes collègues l'adoptent rapidement."
      </article>
    </section>`;

  const faq = `    <section class="landing-faq" id="faq" aria-label="FAQ">
      <h2>Questions fréquentes (FAQ)</h2>
      <dl class="faq-list">
        <dt><strong>Comment obtenir mon Code École ?</strong></dt>
        <dd>Votre directeur ou l'administrateur de la CEB vous attribue un Code École unique (4 caractères, format XXX-XXXX).</dd>
        <dt><strong>Comment activer mon compte ?</strong></dt>
        <dd>Après inscription, l'Administrateur Principal valide votre demande via WhatsApp ou le panneau Administrateur.</dd>
        <dt><strong>Fonctionne-t-il sur téléphone ?</strong></dt>
        <dd>Oui, la plateforme est responsive et s'adapte aux smartphones et tablettes.</dd>
        <dt><strong>Mot de passe oublié ?</strong></dt>
        <dd>Utilisez le lien « Mot de passe oublié » sur l'écran de connexion ; un e-mail de réinitialisation vous sera envoyé.</dd>
      </dl>
      <a href="https://wa.me/+22657537666" class="faq-whatsapp" target="_blank" rel="noopener"
         style="display:inline-block;margin-top:12px;padding:8px 16px;background:#25D366;color:#fff;border-radius:20px;font-weight:700;font-size:13px;text-decoration:none">
        Contacter WhatsApp d'assistance</a>
    </section>`;

  const help = `    <section class="landing-help" id="help" aria-label="Aide & Support">
      <h2>Aide & Support</h2>
      <p>Pour toute question, écrivez sur WhatsApp : <strong>+226 57 53 76 66</strong></p>
      <a href="https://wa.me/+22657537666" target="_blank" rel="noopener"
         style="display:inline-block;margin-top:8px;padding:8px 16px;background:#25D366;color:#fff;border-radius:20px;font-weight:700;font-size:13px;text-decoration:none">
        Envoyer un message WhatsApp</a>
    </section>`;

  return `  <div class="landing-page">
    <header class="landing-header">
      <div class="landing-brand">
        <button type="button" class="landing-btn" id="menuBtn" aria-label="Ouvrir le menu">☰</button>
        <img src="/logo.png" alt="Logo" class="landing-logo" />
        <strong>Éduc' Nakambé</strong>
      </div>
      <div class="landing-actions">
        <button type="button" class="landing-btn" data-action="go-login">Se connecter</button>
        <button type="button" class="landing-btn secondary" data-action="go-register">Créer un compte</button>
      </div>
    </header>
    ${renderMenu()}
    ${hero}
    ${features}
    ${security}
    ${testimonials}
    ${faq}
    ${help}
  </div>`;
}

export function setupLanding(container, { onGoLogin, onGoRegister }) {
  const drawer = container.querySelector('#landingDrawer');
  const drawerBtn = container.querySelector('#menuBtn');
  if (drawerBtn) {
    drawerBtn.addEventListener('click', () => {
      drawer.classList.toggle('open');
    });
  }
  const closeBtn = container.querySelector('.app-drawer-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      drawer.classList.remove('open');
    });
  }
  container.querySelectorAll('.app-drawer-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const section = btn.dataset.section;
      const target = container.querySelector('#' + section);
      if (target) target.scrollIntoView({ behavior: 'smooth' });
      drawer.classList.remove('open');
    });
  });
  container.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      if (action === 'go-login') { onGoLogin(); }
      if (action === 'go-register') { onGoRegister(); }
    });
  });
}
