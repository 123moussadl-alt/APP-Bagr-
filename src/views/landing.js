/** Page d'accueil vitrine (« Landing Page ») Éduc' Nakambé.
 * Affichée quand l'utilisateur n'est pas connecté.
 */
export function renderLanding({ onGoLogin, onGoRegister }) {
  const renderMenu = () => `    <nav class="landing-menu-panel" id="landingDrawer" role="dialog" aria-modal="true" aria-label="Menu de navigation" aria-hidden="true" style="display:none;flex-direction:column">
      <div class="landing-menu-header">
        <strong>Éduc' Nakambé</strong>
        <button type="button" class="landing-menu-close" aria-label="Fermer le menu">✕</button>
      </div>
      <button type="button" class="landing-menu-item menu-3d-blue" data-section="features">Fonctionnalités</button>
      <button type="button" class="landing-menu-item menu-3d-emerald" data-section="modules">Modules</button>
      <button type="button" class="landing-menu-item menu-3d-amber" data-section="security">Sécurité & Confidentialité</button>
      <button type="button" class="landing-menu-item menu-3d-violet" data-section="testimonials">Témoignages</button>
      <button type="button" class="landing-menu-item menu-3d-corail" data-section="faq">Questions fréquentes</button>
      <button type="button" class="landing-menu-item menu-3d-turquoise" data-section="help">Aide WhatsApp</button>
      <button type="button" class="landing-menu-item" data-install-app>📲 Installer l'application</button>
    </nav>`;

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
      <article class="landing-card">
        <div class="landing-card-icon" aria-hidden="true">🪪</div>
        <h3>Cartes d'Identité Scolaires CM2 (Faso Dan Fani)</h3>
        <p>Photo prise ou chargée depuis le téléphone, 5 modèles authentiques inspirés du pagne traditionnel Faso Dan Fani, en-tête républicain officiel, contact d'urgence et mise en page automatique prête à imprimer (8 cartes par feuille A4).</p>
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
        <article class="landing-card module-card ambre-dor" data-module="cartes">
          <div class="module-icon" aria-hidden="true">🪪</div>
          <h3>Cartes d'Identité Scolaires CM2 (Faso Dan Fani)</h3>
          <p>5 modèles de pagne traditionnel, photo depuis le téléphone et impression 8 cartes par feuille A4.</p>
          <div class="module-detail">
            <p><strong>Ce que le module fait :</strong> prépare les cartes d'identité scolaires des élèves de CM2 : prise ou chargement de la photo depuis le téléphone, choix parmi 5 modèles authentiques inspirés du pagne traditionnel Faso Dan Fani, en-tête républicain officiel avec les drapeaux du Burkina Faso, contact d'urgence, et mise en page automatique prête à imprimer (8 cartes par feuille A4 portrait).</p>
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
      <article class="landing-testimonial">
        <span class="testim-role">Directeur d'école primaire — Bagré :</span>
        <p>« Les cartes d'identité scolaires du CM2 avec les motifs tissés Faso Dan Fani et les drapeaux du Burkina Faso ont émerveillé les parents et les élèves. C'est moderne, soigné, fidèle à notre culture, et tout se prépare directement depuis le téléphone. »</p>
      </article>
    </section>`;

  const faq = `    <section class="landing-faq" id="faq" aria-label="Questions fréquentes">
      <h2>Questions fréquentes</h2>
      <dl class="faq-list">
        <dt class="faq-question" role="button" tabindex="0" aria-expanded="false">Comment saisir rapidement les notes ?</dt>
        <dd class="faq-reponse">Vos notes sont saisies directement dans le cahier de notes. Les totaux, les moyennes et les rangs sont calculés automatiquement.</dd>
        <dt class="faq-question" role="button" tabindex="0" aria-expanded="false">Comment faire l'appel quotidien et l'arrêt mensuel du registre ?</dt>
        <dd class="faq-reponse">Ouvrez votre module Registre d'appel, cochez présent ou absent pour chaque élève le matin et le soir, puis cliquez sur valider l'appel du jour. À la fin du mois, appuyez sur Clôturer le mois pour clôturer le mois et générer en même temps l'arrêt mensuel.</dd>
        <dt class="faq-question" role="button" tabindex="0" aria-expanded="false">Comment obtenir son Code École et activer son compte ?</dt>
        <dd class="faq-reponse">Le Code École est attribué par votre directeur ou par l'administrateur principal. Une fois votre inscription envoyée, l'administrateur principal valide et active votre accès.</dd>
        <dt class="faq-question" role="button" tabindex="0" aria-expanded="false">Mes données sont-elles sécurisées si je change de téléphone ?</dt>
        <dd class="faq-reponse">Oui. Vos données sont sauvegardées et protégées en ligne : dès que vous vous connectez avec votre identifiant et votre mot de passe sur un nouveau téléphone, vous retrouvez tous vos élèves, vos registres et vos notes.</dd>
      </dl>
      <a href="https://wa.me/+22657537666" class="faq-whatsapp" target="_blank" rel="noopener">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.758.458 3.475 1.328 4.988L2 22l5.188-1.361a9.927 9.927 0 0 0 4.843 1.261h.004c5.515 0 9.969-4.453 9.969-9.969 0-2.663-1.037-5.167-2.92-7.05A9.903 9.903 0 0 0 12.031 2zm5.82 14.273c-.246.691-1.434 1.322-1.992 1.406-.512.076-1.16.108-1.871-.118-.432-.137-.986-.32-1.695-.626-2.98-1.287-4.926-4.287-5.075-4.486-.149-.199-1.211-1.611-1.211-3.073 0-1.462.766-2.181 1.038-2.478.272-.297.594-.371.792-.371.198 0 .396.002.569.01.183.009.428-.069.669.511.246.594.841 2.053.915 2.202.074.149.124.322.025.52-.099.198-.149.322-.297.495-.149.173-.313.387-.446.52-.149.148-.304.309-.13.606.173.297.769 1.269 1.652 2.056 1.135 1.012 2.092 1.326 2.389 1.474.297.149.47.124.644-.074.173-.198.743-.867.941-1.164.198-.297.396-.248.669-.149.272.099 1.733.817 2.03.966.297.149.495.223.569.347.074.124.074.718-.172 1.409z"/></svg>
        Contacter WhatsApp d'assistance
      </a>
    </section>`;

  const help = `    <section class="landing-help" id="help" aria-label="Aide & Support">
      <h2>Aide &amp; Support</h2>
      <p>Pour toute question, écrivez sur WhatsApp : <strong>+226 52 38 78 68</strong></p>
      <a href="https://wa.me/+22652387868" target="_blank" rel="noopener" class="help-whatsapp">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.758.458 3.475 1.328 4.988L2 22l5.188-1.361a9.927 9.927 0 0 0 4.843 1.261h.004c5.515 0 9.969-4.453 9.969-9.969 0-2.663-1.037-5.167-2.92-7.05A9.903 9.903 0 0 0 12.031 2zm5.82 14.273c-.246.691-1.434 1.322-1.992 1.406-.512.076-1.16.108-1.871-.118-.432-.137-.986-.32-1.695-.626-2.98-1.287-4.926-4.287-5.075-4.486-.149-.199-1.211-1.611-1.211-3.073 0-1.462.766-2.181 1.038-2.478.272-.297.594-.371.792-.371.198 0 .396.002.569.01.183.009.428-.069.669.511.246.594.841 2.053.915 2.202.074.149.124.322.025.52-.099.198-.149.322-.297.495-.149.173-.313.387-.446.52-.149.148-.304.309-.13.606.173.297.769 1.269 1.652 2.056 1.135 1.012 2.092 1.326 2.389 1.474.297.149.47.124.644-.074.173-.198.743-.867.941-1.164.198-.297.396-.248.669-.149.272.099 1.733.817 2.03.966.297.149.495.223.569.347.074.124.074.718-.172 1.409z"/></svg>
        Envoyer un message WhatsApp
      </a>
    </section>`;

  return `  <div class="landing-page" style="background: linear-gradient(135deg, #bae6fd 0%, #bbf7d0 35%, #fde68a 70%, #ddd6fe 100%); background-attachment: fixed;">
    <header class="landing-header">
      <div class="landing-brand">
        <button type="button" class="landing-btn menu-btn-3d" id="menuBtn" aria-label="Ouvrir le menu" aria-expanded="false" aria-controls="landingDrawer">☰</button>
        <img src="/logo.png" alt="Logo" class="landing-logo" />
        <strong>Éduc' Nakambé</strong>
      </div>
      <div class="landing-actions">
        <button type="button" class="landing-btn btn-3d" data-action="go-login">Se connecter</button>
        <button type="button" class="landing-btn btn-3d secondary" data-action="go-register">Créer un compte</button>
      </div>
    </header>
    ${renderMenu()}
    ${features}
    ${modules}
    ${security}
    ${testimonials}
    ${faq}
    ${help}
    <footer class="landing-footer">
      <p class="landing-footer-line1">© 2026 Éduc' Nakambé — Tous droits réservés.</p>
      <p class="landing-footer-line2">Conception : <strong class="landing-footer-designer">Diallo Moussa</strong>, Professeur des Écoles</p>
      <div class="landing-footer-badges">
        <a class="landing-badge landing-badge-linkedin" href="https://www.linkedin.com/in/moussa-d-b61808377" target="_blank" rel="noopener noreferrer" aria-label="Profil LinkedIn de Diallo Moussa">
          <svg class="landing-badge-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><rect width="24" height="24" rx="4" fill="#ffffff" opacity="0.25"/><path fill="#ffffff" d="M6.94 8.5H4.5V19h2.44V8.5zM5.72 7.4a1.42 1.42 0 1 0 0-2.84 1.42 1.42 0 0 0 0 2.84zM19.5 19h-2.44v-5.1c0-1.22-.02-2.78-1.7-2.78-1.7 0-1.96 1.32-1.96 2.69V19h-2.44V8.5h2.34v1.43h.03a2.57 2.57 0 0 1 2.31-1.27c2.47 0 2.93 1.63 2.93 3.74V19z"/></svg>
          <span>LinkedIn</span>
        </a>
        <a class="landing-badge landing-badge-whatsapp" href="https://wa.me/22652387868" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp de Diallo Moussa">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.758.458 3.475 1.328 4.988L2 22l5.188-1.361a9.927 9.927 0 0 0 4.843 1.261h.004c5.515 0 9.969-4.453 9.969-9.969 0-2.663-1.037-5.167-2.92-7.05A9.903 9.903 0 0 0 12.031 2zm5.82 14.273c-.246.691-1.434 1.322-1.992 1.406-.512.076-1.16.108-1.871-.118-.432-.137-.986-.32-1.695-.626-2.98-1.287-4.926-4.287-5.075-4.486-.149-.199-1.211-1.611-1.211-3.073 0-1.462.766-2.181 1.038-2.478.272-.297.594-.371.792-.371.198 0 .396.002.569.01.183.009.428-.069.669.511.246.594.841 2.053.915 2.202.074.149.124.322.025.52-.099.198-.149.322-.297.495-.149.173-.313.387-.446.52-.149.148-.304.309-.13.606.173.297.769 1.269 1.652 2.056 1.135 1.012 2.092 1.326 2.389 1.474.297.149.47.124.644-.074.173-.198.743-.867.941-1.164.198-.297.396-.248.669-.149.272.099 1.733.817 2.03.966.297.149.495.223.569.347.074.124.074.718-.172 1.409z"/></svg>
          <span>WhatsApp</span>
        </a>
      </div>
    </footer>
  </div>`;
}

export function setupLanding(container, { onGoLogin, onGoRegister }) {
  if (typeof container.__landingCleanup === 'function') {
    try { container.__landingCleanup(); } catch (_) {}
    container.__landingCleanup = null;
  }

  const drawer = container.querySelector('#landingDrawer');
  const drawerBtn = container.querySelector('#menuBtn');
  let isOpen = false;

  const setDrawerOpen = (open) => {
    isOpen = !!open;
    if (drawer) {
      // Bascule explicite du display inline : aucun CSS (overflow, transform, opacity) ne bloque l'affichage.
      drawer.style.display = isOpen ? 'flex' : 'none';
      drawer.classList.toggle('open', isOpen);
      drawer.setAttribute('aria-hidden', String(!isOpen));
    }
    if (drawerBtn) {
      drawerBtn.setAttribute('aria-expanded', String(isOpen));
      drawerBtn.setAttribute('aria-label', isOpen ? 'Fermer le menu' : 'Ouvrir le menu');
    }
  };
  const openDrawer = () => setDrawerOpen(true);
  const closeDrawer = () => setDrawerOpen(false);
  const toggleDrawer = () => setDrawerOpen(!isOpen);

  // Etat initial garanti ferme.
  setDrawerOpen(false);

  if (drawerBtn) {
    drawerBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleDrawer();
    });
  }
  const closeBtn = container.querySelector('.landing-menu-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeDrawer();
    });
  }
  container.querySelectorAll('.landing-menu-item[data-section]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const section = btn.dataset.section;
      closeDrawer();
      const target = container.querySelector('#' + section);
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // Fermeture au clic exterieur
  const onDocClick = (e) => {
    if (!isOpen || !drawer) return;
    const t = e.target;
    if (t && (drawer.contains(t) || (drawerBtn && (drawerBtn === t || drawerBtn.contains(t))))) return;
    closeDrawer();
  };
  // Fermeture avec touche Échap
  const onDocKeydown = (e) => {
    if (e.key === 'Escape' && isOpen) closeDrawer();
  };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKeydown);
  container.__landingCleanup = () => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onDocKeydown);
  };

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

  // Accordéon FAQ : ferme par défaut, une seule reponse ouverte a la fois
  const faqQuestions = Array.from(container.querySelectorAll('.faq-question'));
  faqQuestions.forEach(dt => {
    dt.setAttribute('aria-expanded', 'false');
    if (dt.nextElementSibling) dt.nextElementSibling.classList.remove('open');
    const toggleFaq = () => {
      const wasOpen = dt.nextElementSibling ? dt.nextElementSibling.classList.contains('open') : false;
      faqQuestions.forEach(other => {
        other.setAttribute('aria-expanded', 'false');
        if (other.nextElementSibling) other.nextElementSibling.classList.remove('open');
      });
      if (!wasOpen && dt.nextElementSibling) {
        dt.nextElementSibling.classList.add('open');
        dt.setAttribute('aria-expanded', 'true');
      }
    };
    dt.addEventListener('click', toggleFaq);
    dt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFaq(); }
    });
  });
}