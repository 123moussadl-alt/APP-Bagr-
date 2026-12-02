/**
 * Welcome hero/banner UI — pure visual, no DB/business logic changes.
 */
import { esc, formatClassName } from './format.js';
import { lastBackupDate } from './backup.js';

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

function getActiveSchool(state) {
  const p = state?.realProfile || state?.profile || {};
  return p.school_name || p.ecole || p.structure || p.lieu_travail || 'CEB de Bagré';
}

function getActiveClass(state) {
  const p = state?.realProfile || state?.profile || {};
  const cls = state?.titulaire?.classe || state?.directeur?.selectedClass || null;
  const name = cls?.name || cls?.label || p.class_name || p.classe || '';
  return name ? formatClassName(name) : (p.role === 'directeur' ? 'Direction' : '—');
}

function getEffectif(state) {
  const s = state?.titulaire;
  if (s?.classStudents?.length != null) return String(s.classStudents.length);
  const d = state?.directeur;
  if (d?.selectedClassStudents?.length != null) return String(d.selectedClassStudents.length);
  // DOM fallback (read-only)
  const el = document.querySelector('[data-live-effectif]');
  if (el) return el.dataset.liveEffectif || el.textContent.trim();
  return '—';
}

function getTermLabel() {
  const sel = document.querySelector('#termSelect, #synthTerm, select[data-term]');
  const v = sel?.value || '1';
  const map = { '1': 'Trimestre 1', '2': 'Trimestre 2', '3': 'Trimestre 3' };
  return map[String(v)] || `Trimestre ${v}`;
}

function backupLabel() {
  const d = lastBackupDate();
  if (!d) return 'Sauvegarde locale à planifier';
  try {
    const dt = new Date(d);
    const fmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(dt);
    return `Sauvegarde locale: ${fmt}`;
  } catch (_) { return 'Sauvegarde locale active'; }
}

function quickActionsForView(view, state) {
  const role = state?.profile?.role || state?.realProfile?.role || view;
  const common = [
    { icon: '📋', label: 'Voir mes sections', desc: 'Accédez rapidement à vos espaces de travail.', action: 'welcome-open-menu', color: 'blue' },
    { icon: '💾', label: 'Sauvegarder', desc: 'Gardez vos données protégées en toute sérénité.', action: 'welcome-backup', color: 'green' }
  ];
  const byRole = {
    titulaire: [
      { icon: '👩‍🏫', label: 'Ma classe', desc: 'Consultez vos élèves et suivez leur progression.', view: 'eleves', color: 'green' },
      { icon: '📝', label: 'Cahier des notes', desc: 'Saisissez les notes avec calme et précision.', view: 'notes', color: 'blue' },
      { icon: '📊', label: 'Fiches & bilans', desc: 'Visualisez les synthèses en un coup d’œil.', view: 'synthese', color: 'gold' },
    ],
    directeur: [
      { icon: '🏫', label: 'Mon école', desc: 'Pilotez la vie scolaire avec clarté.', view: 'ecole', color: 'green' },
      { icon: '📅', label: 'Registre d’appel', desc: 'Suivez les présences en toute simplicité.', view: 'registre', color: 'blue' },
      { icon: '📊', label: 'Synthèses', desc: 'Consultez les bilans de vos classes.', view: 'synthese', color: 'gold' },
    ],
    'chef-ceb': [
      { icon: '📊', label: 'Fiches Synthèses', desc: 'Consultez les résultats par école et classe.', view: 'fiches', color: 'green' },
      { icon: '👥', label: 'Agents CEB', desc: 'Retrouvez l’annuaire du personnel.', view: 'agents', color: 'blue' },
      { icon: '📋', label: 'Présence agents', desc: 'Suivez les fiches A & B en confiance.', view: 'presence', color: 'gold' },
    ],
    encadreur: [
      { icon: '🏫', label: 'Mes écoles', desc: 'Retrouvez vos écoles suivies facilement.', view: 'ecoles', color: 'green' },
      { icon: '🎓', label: 'Examens Blancs', desc: 'Consultez les résultats en lecture claire.', view: 'examens-blancs', color: 'blue' },
      { icon: '📋', label: 'Fiche Synthèse', desc: 'Accédez aux bilans pédagogiques.', view: 'fiche-synthese', color: 'gold' },
    ],
    'chef-personnel': [
      { icon: '👥', label: 'Personnel CEB', desc: 'Consultez l’annuaire complet du personnel.', view: 'personnel', color: 'green' },
      { icon: '📊', label: 'Bilans mensuels', desc: 'Suivez les rapports agents par école.', view: 'agent-reports', color: 'blue' },
      { icon: '💾', label: 'Sauvegarder', desc: 'Conservez une copie locale rassurante.', action: 'welcome-backup', color: 'gold' },
    ],
    statisticien: [
      { icon: '📊', label: 'ESH / EDF', desc: 'Suivez les indicateurs avec précision.', view: 'stats', color: 'green' },
      { icon: '🎓', label: 'Fin d’année', desc: 'Consultez les tableaux statistiques.', view: 'fin-annee', color: 'blue' },
      { icon: '💾', label: 'Sauvegarder', desc: 'Sécurisez vos rapports localement.', action: 'welcome-backup', color: 'gold' },
    ],
    'responsable-examens': [
      { icon: '🎓', label: 'Candidats CEP', desc: 'Consultez la liste officielle des candidats.', view: 'candidats', color: 'green' },
      { icon: '🏃', label: 'Épreuve EPS', desc: 'Accédez aux feuilles sport CM1/CM2.', view: 'sport', color: 'blue' },
      { icon: '💾', label: 'Sauvegarder', desc: 'Gardez une copie fiable à portée de main.', action: 'welcome-backup', color: 'gold' },
    ],
    'admin-principal': [
      { icon: '📅', label: 'Année scolaire', desc: 'Gérez l’année active en toute maîtrise.', tab: 'year', color: 'green' },
      { icon: '👥', label: 'Comptes utilisateurs', desc: 'Administrez les accès avec confiance.', tab: 'users', color: 'blue' },
      { icon: '🏫', label: 'Écoles de la CEB', desc: 'Vérifiez la liste des écoles.', tab: 'schools', color: 'gold' },
    ]
  };
  return (byRole[role] || common).slice(0, 3);
}

export function buildWelcomeHeroHTML(state, view) {
  const { greeting, dateLabel } = getGreetingParts();
  const name = displayName(state);
  const school = getActiveSchool(state);
  const classe = getActiveClass(state);
  const effectif = getEffectif(state);
  const term = getTermLabel();
  const backup = backupLabel();
  const actions = quickActionsForView(view, state);

  const pills = [
    { icon: '🏫', label: school !== 'CEB de Bagré' ? `École: ${esc(school)}` : 'CEB de Bagré', tone: 'green' },
    { icon: '📚', label: classe !== '—' ? `Classe: ${esc(classe)}` : 'Espace actif', tone: 'blue' },
    { icon: '👥', label: `Effectif: ${esc(effectif)}`, tone: 'gold' },
    { icon: '🗓️', label: esc(term), tone: 'green' },
    { icon: '✅', label: esc(backup), tone: 'blue' },
  ].slice(0, 4);

  return `
  <section class="welcome-hero no-print" data-welcome-hero="1">
    <div class="welcome-hero__glow" aria-hidden="true"></div>
    <div class="welcome-hero__content">
      <div class="welcome-hero__main">
        <p class="welcome-hero__date">${esc(dateLabel)}</p>
        <h2 class="welcome-hero__greeting">👋 ${esc(greeting)}, <span class="welcome-hero__name">${esc(name)}</span></h2>
        <p class="welcome-hero__subtitle">« Ravi de vous retrouver — La rigueur pédagogique et l'innovation numérique au cœur de chaque classe de Bagré »</p>
        <div class="welcome-hero__pills" aria-label="Résumé rapide">
          ${pills.map(p => `<span class="welcome-pill welcome-pill--${p.tone}"><span class="welcome-pill__icon">${p.icon}</span><span>${p.label}</span></span>`).join('')}
        </div>
      </div>
      <div class="welcome-hero__actions" aria-label="Actions rapides">
        ${actions.map(a => `
          <button type="button" class="welcome-action-card welcome-action-card--${esc(a.color || 'green')}" data-welcome-action="1" ${a.view ? `data-welcome-view="${esc(a.view)}"` : ''} ${a.action ? `data-welcome-do="${esc(a.action)}"` : ''} ${a.tab ? `data-welcome-tab="${esc(a.tab)}"` : ''}>
            <span class="welcome-action-card__icon">${a.icon}</span>
            <span class="welcome-action-card__body">
              <span class="welcome-action-card__label">${esc(a.label)}</span>
              <span class="welcome-action-card__desc">${esc(a.desc)}</span>
            </span>
          </button>`).join('')}
      </div>
    </div>
  </section>`;
}

export function mountWelcomeHero(container, state, view) {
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
  host.innerHTML = buildWelcomeHeroHTML(state, view);
  bindWelcomeActions(host, container, view);
}

function bindWelcomeActions(host, container, view) {
  host.querySelectorAll('[data-welcome-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      const doAction = btn.getAttribute('data-welcome-do');
      const targetView = btn.getAttribute('data-welcome-view');
      const tab = btn.getAttribute('data-welcome-tab');
      if (doAction === 'welcome-open-menu') {
        container.querySelector('[data-action="toggle-drawer"]')?.click();
        return;
      }
      if (doAction === 'welcome-backup') {
        document.querySelector('[data-action="quick-backup"]')?.click();
        return;
      }
      if (targetView) {
        const navBtn = container.querySelector(`.role-nav .nav-item[data-view="${CSS.escape(targetView)}"]`);
        if (navBtn) { navBtn.click(); return; }
        // responsable-examens uses re-tab
        const reBtn = container.querySelector(`[data-action="re-tab"][data-tab="${CSS.escape(targetView)}"]`);
        if (reBtn) { reBtn.click(); return; }
      }
      if (tab) {
        const tabBtn = container.querySelector(`[data-admin-tab="${CSS.escape(tab)}"]`);
        if (tabBtn) { tabBtn.click(); return; }
      }
    });
  });
}

export function refreshWelcomeHero(container, state, view) {
  const host = container?.querySelector?.('.welcome-hero-host');
  if (!host) return mountWelcomeHero(container, state, view);
  const existing = host.querySelector('.welcome-hero');
  if (!existing) return mountWelcomeHero(container, state, view);
  // Update dynamic parts only to avoid jank
  const { greeting, dateLabel } = getGreetingParts();
  existing.querySelector('.welcome-hero__greeting').innerHTML = `👋 ${esc(greeting)}, <span class="welcome-hero__name">${esc(displayName(state))}</span>`;
  existing.querySelector('.welcome-hero__date').textContent = dateLabel;
  const pills = existing.querySelectorAll('.welcome-pill');
  const vals = [getActiveSchool(state), getActiveClass(state), getEffectif(state), getTermLabel(), backupLabel()];
  // rebuild pills simply
  mountWelcomeHero(container, state, view);
}
