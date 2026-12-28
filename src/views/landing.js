/** Page d'accueil vitrine (« Landing Page ») Éduc' Nakambé.
 * Affichée quand l'utilisateur n'est pas connecté.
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
          <button type="button" class="app-drawer-item" data-section="security">Sécurité & Confidentialité</button>
          <button type="button" class="app-drawer-item" data-section="testimonials">Témoignages</button>
          <button type="button" class="app-drawer-item" data-section="faq">FAQ</button>
          <button type="button" class="app-drawer-item" data-section="help">Aide & Support</button>
        </nav>
      </aside>
    </div>`;

  const hero = `    <section class="landing-hero">
      <h1>Éduc' Nakambé</h1>
      <p>Gestion pédagogique et administrative des écoles de la région du Nakambé</p>
    </section>`;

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

  const modules = `    <section class="landing-modules" id="modules" aria-label="Modules clés">
      <h2>Modules</h2>
      <div class="modules-grid">
        <article class="landing-card module-card bleu-saphir" data-module="notes">
          <div class="module-icon" aria-hidden="true">📓</div>
          <h3>Cahier de notes & Bulletins (trimestriels et annuels)</h3>
          <p>Saisie, édition et suivi des notes et moyennes par matière.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> saisie des notes par élève et par matière, calcul automatique des totaux, moyennes et rangs, génération des bulletins trimestriels et annuels prêts à imprimer.</p>
            <div class="module-preview notes-preview">
              <table class="preview-table">
                <thead><tr><th>Élève</th><th>Calcul</th><th>Copie</th><th>Opération</th><th>Problème</th><th>Total</th><th>Moyenne</th><th>Rang</th></tr></thead>
                <tbody>
                  <tr><td>Élève 1</td><td>18</td><td>15</td><td>17</td><td>16</td><td>66/80</td><td>16.50</td><td>1er</td></tr>
                  <tr><td>Élève 2</td><td>14</td><td>16</td><td>13</td><td>15</td><td>58/80</td><td>14.50</td><td>2e</td></tr>
                  <tr><td>Élève 3</td><td>12</td><td>13</td><td>15</td><td>14</td><td>54/80</td><td>13.50</td><td>3e</td></tr>
                </tbody>
              </table>
              <p class="preview-caption">Aperçu des bulletins trimestriels et annuels générés automatiquement.</p>
            </div>
          </div>
        </article>
        <article class="landing-card module-card vert-ema" data-module="synthese">
          <div class="module-icon" aria-hidden="true">📄</div>
          <h3>Fiche synthèse trimestrielle</h3>
          <p>Génération automatique du bilan trimestriel par élève.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> génère la fiche synthèse trimestrielle (bilan par discipline, PAI) pour chaque élève, avec statistiques de classe.</p>
          </div>
        </article>
        <article class="landing-card module-card ambre-dor" data-module="appel">
          <div class="module-icon" aria-hidden="true">📅</div>
          <h3>Registre d'appel & Arrêts mensuels/annuels</h3>
          <p>Journal quotidien d'appel et clôture mensuelle des arrêts.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> appel quotidien par demi-journée, clôture mensuelle et annuelle, calcul du taux de fréquentation et des proportions Garçons/Filles.</p>
          </div>
        </article>
        <article class="landing-card module-card violet-indigo" data-module="cahier">
          <div class="module-icon" aria-hidden="true">🗒️</div>
          <h3>Cahier journal & Préparation</h3>
          <p>Chronique des activités pédagogiques et des événements de la classe.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> tenue du cahier journal, préparation des leçons et suivi des activités pédagogiques de la classe.</p>
          </div>
        </article>
        <article class="landing-card module-card corail-doux" data-module="synoptique">
          <div class="module-icon" aria-hidden="true">🗺️</div>
          <h3>Tableau synoptique & Propositions de fin d'année</h3>
          <p>Synthèse des propositions pédagogiques et des données globales.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> tableau synoptique de fin d'année et propositions pédagogiques consolidées par classe et par école.</p>
          </div>
        </article>
        <article class="landing-card module-card turquoise" data-module="examens">
          <div class="module-icon" aria-hidden="true">📝</div>
          <h3>Examens blancs, CEP & EPS</h3>
          <p>Préparation et suivi des examens officiels et activités physiques.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> examens blancs CM1/CM2, préparation CEP et EPS (vitesse & saut calibrés sur le barème officiel).</p>
          </div>
        </article>
        <article class="landing-card module-card ardoise-mod" data-module="mutuelle">
          <div class="module-icon" aria-hidden="true">👥</div>
          <h3>Mutuelle & Bureau CEB</h3>
          <p>Gestion de la mutuelle des agents et administration du bureau CEB.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> suivi des cotisations annuelles des membres, gestion de la trésorerie du bureau CEB et administration des agents.</p>
          </div>
        </article>
      </div>
    </section>`;

  const security = `    <section class="landing-security" id="security">
      <h2>Sécurité & Confidentialité des données</h2>
      <p>Vos comptes et les données de votre établissement sont strictement protégés. Aucune personne non autorisée ni aucun tiers ne peut accéder aux informations de votre école, à vos registres ou aux notes de vos élèves.</p>
    </section>`;

  const testimonials = `    <section class="landing-testimonials" id="testimonials" aria-label="Témoignages">
      <h2>Témoignages</h2>
      <article class="landing-testimonial">
        <span class="testim-role">Directeur d'école primaire — Bagré :</span>
        <p>« Depuis que notre école utilise cette plateforme, j'obtiens en quelques minutes les tableaux synoptiques et les fiches synthèses de toutes les classes, sans erreurs de calcul ni stress en fin de trimestre. »</p>
      </article>
      <article class="landing-testimonial">
        <span class="testim-role">Enseignant titulaire — Bagré :</span>
        <p>« Avec mes grands effectifs en classe, le calcul des totaux, des moyennes et des rangs me prenait des soirées entières. Aujourd'hui, je saisis les notes et tout se classe automatiquement. »</p>
      </article>
      <article class="landing-testimonial">
        <span class="testim-role">Enseignant titulaire — Bagré :</span>
        <p>« J'utilise directement mon téléphone en classe pour faire l'appel quotidien et préparer mes bulletins. C'est rapide, clair et mes registres restent toujours en sécurité. »</p>
      </article>
    </section>`;

  const faq = `    <section class="landing-faq" id="faq" aria-label="FAQ">
      <h2>Questions fréquentes (FAQ)</h2>
      <dl class="faq-list">
        <dt class="faq-question">Comment saisir rapidement les notes de toute une classe ?</dt>
        <dd class="faq-reponse">Vos notes sont saisies directement dans le Cahier de notes ; les moyennes et rangs sont calculés automatiquement.</dd>
        <dt class="faq-question">Comment faire l'appel quotidien et l'arrêt mensuel du registre ?</dt>
        <dd class="faq-reponse">Ouvrez le module Registre d'appel, cochez Présents / Absents pour chaque élève, puis cliquez sur "Clôturer le mois" pour générer le taux de fréquentation.</dd>
        <dt class="faq-question">Comment obtenir son Code École et activer son compte ?</dt>
        <dd class="faq-reponse">Le Code École (format XXX-XXXX) vous est attribué par votre directeur ou l'administrateur CEB. Après inscription, validez votre demande via le panneau Administrateur ou WhatsApp.</dd>
        <dt class="faq-question">Comment fonctionne le suivi par province et par CEB ?</dt>
        <dd class="faq-reponse">Chaque province (Boulgou, Koulpélogo, Kourittenga) dispose d'un espace dédié. Le suivi CEB référence les agents, directeurs et effectifs EDF sous le Code École associé.</dd>
        <dt class="faq-question">Mes données sont-elles sécurisées si je change de téléphone ?</dt>
        <dd class="faq-reponse">Oui. Les bases de données sont isolées par province et protégées par Code École et validation administrateur. Vos données restent accessibles depuis tout appareil authentifié.</dd>
      </dl>
      <a href="https://wa.me/+22657537666" class="faq-whatsapp" target="_blank" rel="noopener">Contacter WhatsApp d'assistance</a>
    </section>`;

  const help = `    <section class="landing-help" id="help" aria-label="Aide & Support">
      <h2>Aide & Support</h2>
      <p>Pour toute question, écrivez sur WhatsApp : <strong>+226 57 53 76 66</strong></p>
      <a href="https://wa.me/+22657537666" target="_blank" rel="noopener" class="help-whatsapp">Envoyer un message WhatsApp</a>
    </section>`;

  return `  <div class="landing-page">
    <header class="landing-header">
      <div class="landing-brand">
        <button type="button" class="landing-btn menu-btn-3d" id="menuBtn" aria-label="Ouvrir le menu">☰</button>
        <img src="/logo.png" alt="Logo" class="landing-logo" />
        <strong>Éduc' Nakambé</strong>
      </div>
      <div class="landing-actions">
        <button type="button" class="landing-btn btn-3d" data-action="go-login">Se connecter</button>
        <button type="button" class="landing-btn btn-3d secondary" data-action="go-register">Créer un compte</button>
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
  const openDrawer = () => {
    if (drawer) drawer.classList.add('open');
  };
  const closeDrawer = () => {
    if (drawer) drawer.classList.remove('open');
  };
  const toggleDrawer = () => {
    if (drawer) drawer.classList.toggle('open');
  };
  if (drawerBtn) {
    drawerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDrawer();
    });
  }
  const closeBtn = container.querySelector('.app-drawer-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeDrawer();
    });
  }
  container.querySelectorAll('.app-drawer-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const section = btn.dataset.section;
      const target = container.querySelector('#' + section);
      if (target) target.scrollIntoView({ behavior: 'smooth' });
      closeDrawer();
    });
  });
  // Fermeture au clic extérieur
  document.addEventListener('click', (e) => {
    if (drawer && drawer.classList.contains('open')) {
      if (!drawer.contains(e.target) && e.target !== drawerBtn) {
        closeDrawer();
      }
    }
  });
  // Fermeture avec touche Échap
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && drawer.classList.contains('open')) {
      closeDrawer();
    }
  });
  container.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      if (action === 'go-login') { onGoLogin(); }
      if (action === 'go-register') { onGoRegister(); }
    });
  });

  // Modules cliquables : déplier au clic
  container.querySelectorAll('.module-card').forEach(card => {
    card.addEventListener('click', () => {
      card.classList.toggle('module-open');
    });
  });

  // Accordéon FAQ : fermé par défaut
  const faqQuestions = container.querySelectorAll('.faq-question');
  faqQuestions.forEach(dt => {
    dt.addEventListener('click', () => {
      faqQuestions.forEach(other => {
        if (other !== dt) {
          other.nextElementSibling.classList.remove('open');
        }
      });
      dt.nextElementSibling.classList.toggle('open');
    });
  });
}