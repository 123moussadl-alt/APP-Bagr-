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
          <button type="button" class="app-drawer-item" data-section="features">Fonctionnalités</button>
          <button type="button" class="app-drawer-item" data-section="modules">Modules</button>
          <button type="button" class="app-drawer-item" data-section="security">Sécurité & Confidentialité des données</button>
          <button type="button" class="app-drawer-item" data-section="testimonials">Témoignages</button>
          <button type="button" class="app-drawer-item" data-section="faq">FAQ</button>
          <button type="button" class="app-drawer-item" data-section="help">Aide & Support</button>
        </nav>
      </aside>
    </div>`;

  // Hero sans boutons (uniques en haut uniquement)
  const hero = `    <section class="landing-hero">
      <h1>Éduc' Nakambé</h1>
      <p>Gestion pédagogique et administrative des écoles primaires des provinces du Boulgou, Koulpélogo et Kourittenga</p>
    </section>`;

  // Section Fonctionnalités : cartes + simulation démo
  const features = `    <section class="landing-features" id="features" aria-label="Fonctionnalités clés">
      <h2>Fonctionnalités</h2>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">📋</div>
        <h3>Registre d'appel journalier & Arrêts mensuels</h3>
        <p>Suivi des demi-journées, absences, clôture des mois et taux de fréquentation.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">📝</div>
        <h3>Cahier des notes & Bulletins trimestriels / annuels</h3>
        <p>Moyennes, rangs, appréciations et décisions de passage.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">📊</div>
        <h3>Fiches Synthèses (BILAN Trimestriel) & PAI</h3>
        <p>Analyse par discipline et Plan d'Amélioration Individuel.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">🏃</div>
        <h3>Examens Blancs CM1/CM2 & Sport (EPS)</h3>
        <p>Vitesse & Saut calibrés automatiquement sur le barème officiel CEP.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">🏛️</div>
        <h3>Pilotage CEB & Statistiques</h3>
        <p>Suivi des agents, directeurs, effectifs EDF et handicap, exports PDF & Excel.</p>
      </article>
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">✍️</div>
        <h3>Cachets numériques bleus & Signatures tactiles</h3>
        <p>Documents officiels prêts à imprimer en A4, signés et tamponnés.</p>
      </article>
    </section>

    <!-- SIMULATION : Cahier de notes & Classement automatique -->
    <section class="landing-notes-simul" id="notes-simul" aria-label="Simulation notes et rangs">
      <h3>Aperçu : Cahier de notes & Classement automatique</h3>
      <div class="notes-grid">
        <div class="note-card">
          <div class="note-header">Élève 1</div>
          <div class="note-subjects">
            <span class="note-subject">Calcul : 18/20</span>
            <span class="note-subject">Français : 15/20</span>
            <span class="note-subject">Éveil : 17/20</span>
          </div>
          <div class="note-total">Total : 50/60</div>
          <div class="note-moyenne">Moyenne : 16.67/10</div>
          <span class="note-rang badge-1er">1er</span>
        </div>
        <div class="note-card">
          <div class="note-header">Élève 2</div>
          <div class="note-subjects">
            <span class="note-subject">Calcul : 14/20</span>
            <span class="note-subject">Français : 16/20</span>
            <span class="note-subject">Éveil : 13/20</span>
          </div>
          <div class="note-total">Total : 43/60</div>
          <div class="note-moyenne">Moyenne : 14.33/10</div>
          <span class="note-rang badge-2e">2e</span>
        </div>
        <div class="note-card">
          <div class="note-header">Élève 3</div>
          <div class="note-subjects">
            <span class="note-subject">Calcul : 12/20</span>
            <span class="note-subject">Français : 13/20</span>
            <span class="note-subject">Éveil : 15/20</span>
          </div>
          <div class="note-total">Total : 40/60</div>
          <div class="note-moyenne">Moyenne : 13.33/10</div>
          <span class="note-rang badge-3e">3e</span>
        </div>
        <div class="note-card">
          <div class="note-header">Élève 4</div>
          <div class="note-subjects">
            <span class="note-subject">Calcul : 10/20</span>
            <span class="note-subject">Français : 11/20</span>
            <span class="note-subject">Éveil : 12/20</span>
          </div>
          <div class="note-total">Total : 33/60</div>
          <div class="note-moyenne">Moyenne : 11.00/10</div>
          <span class="note-rang badge-4e">4e</span>
        </div>
      </div>
    </section>

    <!-- SIMULATION : Registre d'appel & Proportions -->
    <section class="landing-call-simul" id="call-simul" aria-label="Simulation appel et proportions">
      <h3>Aperçu : Registre d'appel & Proportions</h3>
      <div class="call-props-row">
        <div class="call-props-item">
          <div class="call-label">Appel du jour</div>
          <div class="call-values">
            <span class="call-value presents">Présents : 28</span>
            <span class="call-value absents">Absents : 4</span>
          </div>
        </div>
        <div class="call-props-item">
          <div class="call-label">Répartition</div>
          <div class="prop-values">
            <span class="prop-value garcons">Garçons : 13</span>
            <span class="prop-value filles">Filles : 19</span>
            <span class="prop-value total">Total : 32</span>
            <span class="prop-value taux">Taux réussite : 87.5%</span>
          </div>
        </div>
      </div>
    </section>`;

  // Section Modules : cartes avec couleurs distinctes
  const modules = `    <section class="landing-modules" id="modules" aria-label="Modules clés">
      <h2>Modules</h2>
      <div class="modules-grid">
        <article class="landing-card module-card bleu-saphir">
          <div class="module-icon" aria-hidden="true">📓</div>
          <h3>Cahier de notes</h3>
          <p>Saisie, édition et suivi des notes et moyennes par matière.</p>
        </article>
        <article class="landing-card module-card vert-ema">
          <div class="module-icon" aria-hidden="true">📄</div>
          <h3>Fiche synthèse trimestrielle</h3>
          <p>Génération automatique du bilan trimestriel par élève.</p>
        </article>
        <article class="landing-card module-card ambre-dor">
          <div class="module-icon" aria-hidden="true">📅</div>
          <h3>Registre d'appel & Arrêts</h3>
          <p>Journal quotidien d'appel et clôture mensuelle des arrêts.</p>
        </article>
        <article class="landing-card module-card violet-indigo">
          <div class="module-icon" aria-hidden="true">🗒️</div>
          <h3>Cahier journal</h3>
          <p>Chronique des activités pédagogiques et des événements de la classe.</p>
        </article>
        <article class="landing-card module-card corail-doux">
          <div class="module-icon" aria-hidden="true">🗺️</div>
          <h3>Tableau synoptique & Propositions</h3>
          <p>Synthèse des propositions pédagogiques et des données global.</p>
        </article>
        <article class="landing-card module-card turquoise">
          <div class="module-icon" aria-hidden="true">📝</div>
          <h3>Examens CEP & EPS</h3>
          <p>Préparation et suivi des examens officiels et activités physiques.</p>
        </article>
        <article class="landing-card module-card ardoise-mod">
          <div class="module-icon" aria-hidden="true">👥</div>
          <h3>Mutuelle & Bureau CEB</h3>
          <p>Gestion de la mutuelle des agents et administration du bureau CEB.</p>
        </article>
      </div>
    </section>`;

  const security = `    <section class="landing-security" id="security">
      <h2>Sécurité & Confidentialité des données</h2>
      <p>Bases de données isolées par province.
      Accès protégé par Code École et validation administrateur.
      Sauvegarde cloud sécurisée avec chiffrement.</p>
    </section>`;

  // Témoignages anonymes (sans nom propre)
  const testimonials = `    <section class="landing-testimonials" id="testimonials" aria-label="Témoignages">
      <h2>Retours d'expérience (Témoignages)</h2>
      <article class="landing-testimonial">
        <span class="testim-role">Directrice d'école primaire — Bagré :</span>
        "\"Finis les calculs manuels de moyennes, les fiches synthèses sont instantanées.\""
      </article>
      <article class="landing-testimonial">
        <span class="testim-role">Enseignant titulaire — Bagré :</span>
        "\"L'aide précieuse apportée par la plateforme pour gérer facilement les grands effectifs d'élèves, calcul automatique des moyennes, rangs et registres sans risque d'erreur.\""
      </article>
    </section>`;

  // FAQ accordéon fermé par défaut
  const faq = `    <section class="landing-faq" id="faq" aria-label="FAQ">
      <h2>Questions fréquentes (FAQ)</h2>
      <dl class="faq-list">
        <dt class="faq-question"><strong>Comment saisir rapidement les notes de toute une classe ?</strong></dt>
        <dd class="faq-reponse" style="display:none">Vos notes sont saisies directement dans le Cahier de notes ; les moyennes et rangs sont calculés automatiquement.</dd>
        <dt class="faq-question"><strong>Comment faire l'appel quotidien et l'arrêt mensuel du registre ?</strong></dt>
        <dd class="faq-reponse" style="display:none">Ouvrez le module Registre d'appel, cochez Présents / Absents pour chaque élève, puis cliquez sur "Clôturer le mois" pour générer le taux de fréquentation.</dd>
        <dt class="faq-question"><strong>Comment obtenir son Code École et activer son compte ?</strong></dt>
        <dd class="faq-reponse" style="display:none">Le Code École (format XXX-XXXX, caractères du charset ABCDEFGHJKLMNPQRSTUVWXYZ23456789) vous est attribué par votre directeur ou l administrateur CEB. Après inscription, validez votre demande via le panneau Administrateur ou WhatsApp.</dd>
        <dt class="faq-question"><strong>Comment fonctionne le suivi par province et par CEB ?</strong></dt>
        <dd class="faq-reponse" style="display:none">Chaque province (Boulgou, Koulpélogo, Kourittenga) dispose d'un espace dédié. Le suivi CEB référence les agents, directeurs et effectifs EDF sous le Code École associé.</dd>
        <dt class="faq-question"><strong>Mes données sont-elles sécurisées si je change de téléphone ?</strong></dt>
        <dd class="faq-reponse" style="display:none">Oui. Les bases de données sont isolées par province et protégées par Code École et validation administrateur. Vos données restent accessibles depuis tout appareil authentifié.</dd>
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
    ${modules}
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

  // Accordéon FAQ : une seule ouverte à la fois, fermée par défaut
  const faqQuestions = container.querySelectorAll('.faq-question');
  faqQuestions.forEach(dt => {
    dt.addEventListener('click', () => {
      faqQuestions.forEach(other => {
        if (other !== dt) {
          other.nextElementSibling.style.display = 'none';
        }
      });
      const reponse = dt.nextElementSibling;
      if (reponse.style.display === 'block') {
        reponse.style.display = 'none';
      } else {
        reponse.style.display = 'block';
      }
    });
  });
}