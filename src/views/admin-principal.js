import { getEmploymentOptions } from '../utils/agents.js';
import { esc } from '../utils/format.js';
import { mergeSchoolChoices, normalizeLegacySchools, resolveOfficialSchoolName, isOfficialSchoolName, resolveSchoolLabel, generateUniqueSchoolCode } from '../utils/schools.js';
import { DEFAULT_ACTIVE_SCHOOL_YEAR, getCurrentSchoolYear, loadSchoolYearLocks, nextSchoolYear, schoolYearChoices, setSchoolYearLock } from '../utils/school-year.js';
import { clearCacheByPrefix, invalidateTable } from '../utils/fastCache.js';
import { deactivateAccount, isAccountDeactivated, reactivateAccount, setProfileAccountActive } from '../utils/account-status.js';
import { loadFinAnneeState, getStudentDecision, nextClassLevel, buildNextClassName, classDivisionSuffix, computeStudentScolarite, baseScolariteYearsForLevel } from '../utils/fin-annee.js';
import { rolloverStudents } from '../utils/rollover.js';
import { mountCartesScolairesManager } from '../utils/carte-scolaire.js';
import { downloadXLSX, exportPDF } from '../utils/export.js';
import { PROVINCES, getProvince, normalizeProvinceId } from '../config/nakambeRegistry.js';

/** Normalise un nom de CEB : minuscules, sans accents, sans préfixe "ceb de/du/d'/...", espaces réduits. */
function normalizeCebKey(str) {
  let s = String(str || '').trim().toLowerCase();
  s = s.replace(/[’`]/g, "'");
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/^ceb\s+(de|du|d')\s*/i, '');
  s = s.replace(/^ceb\s+/i, '');
  s = s.trim().replace(/\s+/g, ' ');
  return s.trim();
}
import { switchProvince, getActiveProvinceId, supabase as currentSupabase } from '../supabaseClient.js';

// Un Super Admin peut être identifié par app_metadata, par son profil ou par
// son rôle authentifié. Cette vérification unique évite les écrans vides quand
// app_metadata.role n'est pas renseigné (cas du compte maître).
function isAdminPrincipal(state = {}) {
  return state.authenticatedAppRole === 'super_admin'
    || state.authenticatedRole === 'super_admin'
    || state.profile?.role === 'super_admin'
    || state.realProfile?.role === 'super_admin';
}

const ADMIN_ROLES = [
  ['titulaire', 'Agent / Titulaire'],
  ['directeur', 'Directeur'],
  ['encadreur', 'Encadreur'],
  ['chef_personnel', 'Chef du Personnel'],
  ['statisticien', 'Statisticien'],
  ['chef_ceb', 'Chef de la CEB'],
  ['responsable_examens', 'Responsable des Examens et Concours'],
  ['agent_bureau_ceb', 'Agent de bureau CEB']
];

// Nettoyage strictement opérationnel : seules les données de l'année écoulée
// sont supprimées. schools / classes / students / profiles / class_teachers
// ne sont jamais effacés en bloc.
const CLOSURE_TABLES = [
  'notes',
  'presences',
  'arrets',
  'pai',
  'exam_blancs'
];

function roleLabel(role) {
  const r = role === 'chef-personnel' ? 'chef_personnel' : role;
  return (ADMIN_ROLES.find(([v]) => v === r) || [null, r === 'super_admin' ? 'Super Admin' : (r || '—')])[1];
}

export function renderAdminPrincipal(state) {
  if (!isAdminPrincipal(state)) {
    return '<div class="card" role="alert">Accès réservé à l’Administrateur Principal.</div>';
  }

  return `
    <div class="role-layout admin-modern">
      <style>
        .admin-modern .admin-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
        .admin-modern .admin-kpi{background:linear-gradient(145deg,#ffffff,#ecfdf5);border:1px solid #bbf7d0;border-radius:16px;padding:14px;box-shadow:0 8px 20px rgba(22,163,74,.08),inset 0 1px 0 rgba(255,255,255,.9)}
        .admin-modern .admin-kpi .kpi-label{font-size:12px;color:#475569;font-weight:700;text-transform:uppercase;letter-spacing:.03em}
        .admin-modern .admin-kpi .kpi-value{font-size:28px;font-weight:900;color:#14532d;line-height:1.2;margin-top:4px}
        .admin-modern .admin-kpi .kpi-sub{font-size:12px;color:#475569;margin-top:4px;line-height:1.35}
        .admin-modern .admin-kpi.blue{background:linear-gradient(145deg,#ffffff,#eff6ff);border-color:#bfdbfe;box-shadow:0 8px 20px rgba(37,99,235,.08),inset 0 1px 0 rgba(255,255,255,.9)}
        .admin-modern .admin-kpi.blue .kpi-value{color:#1e3a8a}
        .admin-modern .admin-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}
        .admin-modern .admin-tab{border:none;border-radius:12px;padding:10px 14px;font-weight:700;cursor:pointer;background:linear-gradient(180deg,#e0f2fe,#bfdbfe);color:#1e3a8a;box-shadow:0 4px 0 #93c5fd,0 8px 14px rgba(37,99,235,.12);transition:transform .08s,box-shadow .08s}
        .admin-modern .admin-tab:hover{transform:translateY(-1px)}
        .admin-modern .admin-tab:active{transform:translateY(3px);box-shadow:0 1px 0 #93c5fd}
        .admin-modern .admin-tab.active{background:linear-gradient(180deg,#86efac,#4ade80);color:#14532d;box-shadow:0 4px 0 #22c55e,0 8px 14px rgba(22,163,74,.18)}
        .admin-modern .admin-panel{display:none}
        .admin-modern .admin-panel.active{display:block}
        .admin-modern .admin-card{background:#fff;border:1px solid #dbeafe;border-radius:18px;padding:18px;box-shadow:0 10px 28px rgba(15,23,42,.05)}
        .admin-modern .admin-card h2{margin-top:0;color:#0f172a}
        .admin-modern .admin-muted{color:#475569}
        .admin-modern .admin-danger{background:linear-gradient(180deg,#fff1f2,#ffe4e6);border:1px solid #fecdd3;border-radius:16px;padding:16px}
        .admin-modern .admin-modal-backdrop{position:fixed;inset:0;background:rgba(15,23,42,.45);display:none;align-items:center;justify-content:center;z-index:1200;padding:16px}
        .admin-modern .admin-modal-backdrop.show{display:flex}
        .admin-modern .admin-modal{background:#fff;max-width:560px;width:100%;border-radius:18px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.25);border:1px solid #fecaca}
        .admin-modern .admin-table td,.admin-modern .admin-table th{vertical-align:middle}
        .admin-modern .btn-3d{box-shadow:0 4px 0 rgba(15,23,42,.15);transform:translateY(0)}
        .admin-modern .btn-3d:active{transform:translateY(2px);box-shadow:0 2px 0 rgba(15,23,42,.15)}
        @media (max-width:720px){.admin-modern .admin-kpi .kpi-value{font-size:24px}}
      </style>
      <div class="role-content">
        <header class="role-topbar">
          <div>
            <h1>🛡️ Espace Administrateur Principal</h1>
            <p>Tableau de bord moderne — ${esc(getProvince(getActiveProvinceId()).label)}</p>
          </div>
          <div class="top-actions">
            <button type="button" class="btn btn-3d" data-action="admin-open-cartes-toolbar" style="background:#1d4ed8;color:#fff;border:0">🪪 Cartes scolaires (CM2)</button>
            <button type="button" class="btn secondary btn-3d" data-action="admin-return">Retour à mon espace</button>
            <button type="button" class="btn-logout" onclick="window.logout()">🚪 Quitter</button>
          </div>
        </header>
        <div id="adminPendingBanner" role="alert" style="display:none;margin:0 0 16px;padding:12px 16px;border-radius:12px;background:#fffbeb;border:1px solid #fdba74;color:#92400e;font-weight:700"></div>
        <main class="role-main">
          <section id="adminFilterBar" class="admin-card" style="margin-bottom:16px">
            <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
              <div class="form-group" style="margin:0;min-width:180px"><label for="adminProvinceFilter">Province</label><select id="adminProvinceFilter">${PROVINCES.map(p=>`<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}</select></div>
              <div class="form-group" style="margin:0;min-width:220px"><label for="adminCebFilter">CEB</label><select id="adminCebFilter"><option value="">Toutes les CEB</option></select></div>
              <div class="form-group" style="margin:0;min-width:260px"><label for="adminSchoolFilter">École</label><select id="adminSchoolFilter"><option value="">Toutes les écoles</option></select></div>
            </div>
            <p id="adminFilterStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
          </section>
          <div id="adminProvinceBanner" role="alert" style="display:none;margin-bottom:16px;padding:12px 16px;border-radius:12px;background:#fffbeb;border:1px solid #fdba74;color:#92400e;font-weight:700"></div>
          <section class="admin-kpis" id="adminKpis">
            <div class="admin-kpi"><div class="kpi-label">Année scolaire active</div><div class="kpi-value" id="kpiYear" style="font-size:22px">—</div></div>
            <div class="admin-kpi blue"><div class="kpi-label">Nombre d’écoles</div><div class="kpi-value" id="kpiSchools">—</div></div>
            <div class="admin-kpi"><div class="kpi-label">Comptes utilisateurs</div><div class="kpi-value" id="kpiUsers">—</div><div class="kpi-sub" id="kpiUsersDetail">—</div></div>
            <div class="admin-kpi blue"><div class="kpi-label">Classes</div><div class="kpi-value" id="kpiClasses">—</div></div>
            <div class="admin-kpi"><div class="kpi-label">Total élèves</div><div class="kpi-value" id="kpiStudents">—</div></div>
            <div class="admin-kpi blue"><div class="kpi-label">Notes saisies</div><div class="kpi-value" id="kpiNotes">—</div></div>
            <div class="admin-kpi"><div class="kpi-label">Élèves garçons</div><div class="kpi-value" id="kpiStudentsM">—</div></div>
            <div class="admin-kpi blue"><div class="kpi-label">Élèves filles</div><div class="kpi-value" id="kpiStudentsF">—</div></div>
            <div class="admin-kpi"><div class="kpi-label">Utilisateurs actifs / en attente</div><div class="kpi-value" id="kpiUsersStatus" style="font-size:20px">—</div></div>
          </section>

          <div class="admin-tabs" role="tablist" aria-label="Sections administrateur">
            <button type="button" class="admin-tab active btn-3d" data-admin-tab="year">📅 Année Scolaire & Clôture</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="users">👥 Comptes & Utilisateurs</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="notes">📈 Suivi des notes saisies</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="cartes">🪪 Cartes scolaires (CM2)</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="recap">🗂️ Suivi par CEB & École</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="settings">⚙️ Paramètres de la plateforme</button>
          </div>

          <section class="admin-panel active" id="panel-year">
            <div class="admin-card">
              <h2>📅 Année scolaire automatique</h2>
              <p class="admin-muted">Calendrier scolaire du Burkina Faso : 15 septembre → 14 septembre. Aucun réglage manuel : la bascule est automatique.</p>
              <p style="font-size:1.6rem;font-weight:900;color:#14532d;margin:8px 0" id="autoSchoolYearDisplay">—</p>
              <p id="schoolYearStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
            </div>
          </section>

          <section class="admin-panel" id="panel-users">
            <div class="admin-card">
              <h2>👥 Comptes & Utilisateurs</h2>
              <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
                <input id="userSearch" type="search" aria-label="Rechercher un utilisateur" placeholder="Rechercher nom, identifiant, matricule..." style="flex:1;min-width:220px">
                <select id="userRoleFilter" style="min-width:180px"><option value="">Tous les rôles</option>${ADMIN_ROLES.map(([v,l]) => `<option value="${v}">${esc(l)}</option>`).join('')}<option value="super_admin">Super Admin</option></select>
                <select id="userSchoolFilter" style="min-width:220px"><option value="">Toutes les écoles / structures</option></select>
              </div>
              <p id="accountsStatus" role="status" aria-live="polite" class="admin-muted">Chargement des comptes…</p>
              <div class="table-wrap">
                <table class="admin-table">
                  <thead><tr><th>Compte</th><th>Rôle</th><th>Emploi</th><th>École / Structure</th><th>Actions</th></tr></thead>
                  <tbody id="adminAccounts"></tbody>
                </table>
              </div>
              <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px">
                <button type="button" class="btn secondary btn-3d" id="accountsRefreshBtn">🔄 Actualiser la liste</button>
              </div>
            </div>
          </section>


          <section class="admin-panel" id="panel-notes">
            <div class="admin-card">
              <h2>📈 Suivi des notes saisies (Par École &amp; Classe)</h2>
              <p class="admin-muted" style="margin-top:-4px">Comptage des notes enregistrées pour l’année et le trimestre choisis. Cliquez sur une école pour afficher le détail de ses classes (CP1 à CM2).</p>
              <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">
                <div class="form-group" style="margin:0;min-width:170px"><label for="notesYearSelect">Année scolaire</label><select id="notesYearSelect"></select></div>
                <div class="form-group" style="margin:0;min-width:140px"><label for="notesTermSelect">Trimestre</label><select id="notesTermSelect"><option value="1">T1</option><option value="2">T2</option><option value="3">T3</option></select></div>
                <div class="form-group" style="margin:0;min-width:160px"><label for="notesLevelFilter">Niveau</label><select id="notesLevelFilter"><option value="">Tous les niveaux</option><option value="CP1">CP1</option><option value="CP2">CP2</option><option value="CE1">CE1</option><option value="CE2">CE2</option><option value="CM1">CM1</option><option value="CM2">CM2</option></select></div>
                <button type="button" class="btn secondary btn-3d" id="notesRefreshBtn">🔄 Actualiser</button>
                <button type="button" class="btn btn-3d" id="notesPdfBtn">📄 Exporter en PDF</button>
                <button type="button" class="btn btn-3d" id="notesXlsxBtn" style="background:#16a34a;color:#fff">📥 Exporter en Excel</button>
              </div>
              <p id="notesStatus" role="status" aria-live="polite" class="admin-muted"></p>
              <div id="notesKpi" style="margin-bottom:14px"></div>
              <div class="table-wrap">
                <table class="admin-table">
                  <thead><tr><th>École</th><th>Classes actives</th><th>Effectif total élèves</th><th>Notes saisies</th><th>Taux de complétion</th></tr></thead>
                  <tbody id="notesSchoolsBody"><tr><td colspan="5">Ouvrez cet onglet pour charger les statistiques.</td></tr></tbody>
                </table>
              </div>
              <p class="admin-muted" style="margin-top:8px;font-size:12px">Taux de complétion = notes saisies ÷ (effectif × nombre de matières de la classe), pour le trimestre choisi.</p>
            </div>
          </section>

          <section class="admin-panel" id="panel-recap">
            <div class="admin-card">
              <h2>🗂️ Suivi par CEB & École</h2>
              <p id="recapStatus" role="status" aria-live="polite" class="admin-muted"></p>
              <h3>Par CEB</h3>
              <div class="table-wrap"><table class="admin-table"><thead><tr><th>CEB</th><th>Écoles</th><th>Utilisateurs</th><th>Garçons</th><th>Filles</th><th>Total élèves</th><th>Notes saisies</th><th>Action</th></tr></thead><tbody id="recapCebBody"></tbody></table></div>
              <h3 style="margin-top:16px">Par École</h3>
              <div class="table-wrap"><table class="admin-table"><thead><tr><th>École</th><th>Code École</th><th>CEB</th><th>Utilisateurs</th><th>Garçons</th><th>Filles</th><th>Total élèves</th><th>Notes saisies</th><th>Action</th></tr></thead><tbody id="recapSchoolsBody"></tbody></table></div>
            </div>
          </section>

          <section class="admin-panel" id="panel-cartes">
            <div class="admin-card">
              <h2>🪪 Cartes scolaires (CM2)</h2>
              <p class="admin-muted">Consultez, complétez et imprimez les cartes CM2 de n’importe quelle école sélectionnée — 8 cartes par feuille A4 portrait. En tant que Super Admin, vous voyez toujours les cartes nettes (sans filigrane).</p>
              <div id="adminCartesActivation" style="margin-bottom:14px"></div>
              <div id="adminCartesManagerMount"></div>
            </div>
          </section>

          <section class="admin-panel" id="panel-settings">
            <div class="admin-card">
              <h2>⚙️ Paramètres de la plateforme</h2>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
                <div class="admin-card" style="background:#f8fafc">
                  <h3 style="margin-top:0">Arrière-plan / Thème</h3>
                  <div class="form-group"><label for="settingBg">Image de fond (URL ou vide)</label><input id="settingBg" placeholder="https://... ou vide"></div>
                  <div class="form-group"><label for="settingTheme">Thème</label>
                    <select id="settingTheme"><option value="light">Clair (vert/bleu)</option><option value="soft">Doux</option></select>
                  </div>
                  <button type="button" class="btn btn-3d" id="saveThemeBtn">💾 Appliquer</button>
                  <p id="settingsStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>`;
}

export function setupAdminPrincipal(container, state, render, initialSupabase) {
  if (!isAdminPrincipal(state)) return;
  let supabase = initialSupabase;
  let activeProvinceId = getActiveProvinceId();
  let provinceFilter = container.querySelector('#adminProvinceFilter');
  let cebFilter = container.querySelector('#adminCebFilter');
  let schoolFilter = container.querySelector('#adminSchoolFilter');
     const defaultCeb = () => (getProvince(activeProvinceId)?.defaultCeb) || '';

  const accountBody = container.querySelector('#adminAccounts');
  const accountStatus = container.querySelector('#accountsStatus');
  const schoolYearSelect = container.querySelector('#schoolYearSelect');
  const schoolYearCustom = container.querySelector('#schoolYearCustom');
  const schoolYearSave = container.querySelector('#schoolYearSave');
  const schoolYearStatus = container.querySelector('#schoolYearStatus');
  const schoolYearLocks = container.querySelector('#schoolYearLocks');
  const schoolYearLockStatus = container.querySelector('#schoolYearLockStatus');
  const rolloverFromYear = container.querySelector('#rolloverFromYear');
  const rolloverToYear = container.querySelector('#rolloverToYear');
  const rolloverRunBtn = container.querySelector('#rolloverRunBtn');
  const rolloverStatus = container.querySelector('#rolloverStatus');
  const rolloverSummary = container.querySelector('#rolloverSummary');
  const schoolsBody = container.querySelector('#schoolsBody');
  const schoolsStatus = container.querySelector('#schoolsStatus');
  const userSearch = container.querySelector('#userSearch');
  const userRoleFilter = container.querySelector('#userRoleFilter');
  const userSchoolFilter = container.querySelector('#userSchoolFilter');
  let schools = [];
  let rawSchools = [];
  const cartesActivationHost = container.querySelector('#adminCartesActivation');
  let profiles = [];
  let classesCount = 0;
  let studentsCount = 0;
  let carteSchoolId = '';
  let adminCartesManager = null;
  let cartesFilterProvince = '';
  let cartesFilterCeb = '';
  let cartesFilterQuery = '';
  let adminFilterStatus = container.querySelector('#adminFilterStatus');
  let adminProvinceBanner = container.querySelector('#adminProvinceBanner');
  let adminPendingBanner = container.querySelector('#adminPendingBanner');
  function isProvinceConnected(id) { return !!getProvince(id).usesOwnDatabase; }

  if (provinceFilter) {
    provinceFilter.addEventListener('change', async () => {
            const val = provinceFilter.value;
            if (!val) return;
            const nextId = normalizeProvinceId(val);
            if (nextId === activeProvinceId) return;
            activeProvinceId = nextId;
            try { await switchProvince(nextId); } catch (error) { console.warn('Changement de province admin :', error); }
            supabase = currentSupabase;
            refreshAdminFilterView();
          });
  }

  let recapCebBody = container.querySelector('#recapCebBody');
  let recapSchoolsBody = container.querySelector('#recapSchoolsBody');
  let recapStatus = container.querySelector('#recapStatus');
  let recapClasses = [];
  let recapStudents = [];
  let recapNotes = [];
  let recapData = null;

  container.querySelector('[data-action="admin-return"]')?.addEventListener('click', () => {
    if (state.profile) {
      state.view = state.profile.role === 'super_admin' ? 'dashboard' : state.profile.role.replace('_', '-');
    } else {
      state.view = 'dashboard';
    }
    render();
  });

  const adminTabKeys = ['year', 'users', 'notes', 'cartes', 'recap', 'settings'];
  function activateAdminTab(rawKey) {
    const key = adminTabKeys.includes(rawKey) ? rawKey : 'year';
    container.querySelectorAll('[data-admin-tab]').forEach(b => {
      const active = b.dataset.adminTab === key;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    container.querySelectorAll('.admin-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + key));
    try { window.syncDrawerActive?.(container); } catch (_) {}
    // Le suivi des notes se charge seulement à l'ouverture de son onglet.
    if (key === 'notes') {
      fillNotesYears();
      if (!notesLoaded) loadNotesMonitoring();
    }
    // Onglet strictement Administrateur Principal : les cartes CM2 se chargent à l'ouverture.
    if (key === 'cartes') loadCartesPanel();
    if (key === 'recap') renderRecap();
  }
  container.addEventListener('click', event => {
    const btn = event.target.closest('[data-admin-tab]');
    if (btn) activateAdminTab(btn.dataset.adminTab);
  });

  function employmentOptions(role, selected) {
    const options = getEmploymentOptions(role);
    return `<option value="">-- Emploi --</option>${options.map(option =>
      `<option value="${esc(option.value)}" ${option.value === selected ? 'selected' : ''}>${esc(option.value)}</option>`
    ).join('')}`;
  }

  function selectedFollowedSchools(profile) {
    const raw = profile.ecoles_encadrees || profile.followed_schools || [];
    if (Array.isArray(raw)) return raw.map(String);
    if (typeof raw === 'string') {
      try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; }
    }
    return [];
  }

  function renderSchoolAssignment(role, profile = {}) {
    const schoolId = profile.school_id || profile.ecole_id || '';
    if (role === 'encadreur') {
      const selectedSchools = selectedFollowedSchools(profile);
      return `<select data-user-followed multiple aria-label="Écoles encadrées" size="3">${schools.map(school =>
        `<option value="${esc(school.id)}" ${selectedSchools.includes(String(school.id)) ? 'selected' : ''}>${esc(school.name)}</option>`
      ).join('')}</select>`;
    }
    if (['titulaire', 'directeur'].includes(role)) {
      return `<select data-user-school aria-label="École"><option value="">-- Choisir une école --</option>${schools.map(school =>
        `<option value="${esc(school.id)}" ${String(school.id) === String(schoolId) ? 'selected' : ''}>${esc(school.name)}</option>`
      ).join('')}</select>`;
    }
    return `<span>${esc(defaultCeb())}</span>`;
  }

  function setText(selector, value) {
    const el = container.querySelector(selector);
    if (el) el.textContent = value;
  }

  function schoolCebValue(school) {
    const raw = String(school?.ceb_nom || school?.ceb || school?.CEB || '').trim();
    if (raw) return raw;
    // Repli pour les écoles historiques du Boulgou sans CEB renseignée.
    if (activeProvinceId === 'boulgou') return 'bagre';
    return defaultCeb();
  }

  function provinceSchools() {
    const province = getProvince(activeProvinceId);
    const cebSet = new Set((province.cebs || []).map(normalizeCebKey));
    return (schools || []).filter(s => cebSet.has(normalizeCebKey(schoolCebValue(s))));
  }

  function adminFilterValues() {
    const provinceId = provinceFilter?.value || activeProvinceId;
    const ceb = cebFilter?.value || '';
    const school = schoolFilter?.value || '';
    return { provinceId, ceb, school, hasFilter: !!(ceb || school) };
  }

  const SCHOOL_CODE_RE = /^NKM-[2-9][A-HJ-NP-Z][2-9][A-HJ-NP-Z]$/;
  async function migrateLegacySchoolCodes(supabaseClient, schoolsData) {
    if (!supabaseClient || !Array.isArray(schoolsData)) return schoolsData;
    for (const school of schoolsData) {
      const code = String(school?.code_ecole || '').trim().toUpperCase();
      if (!code || SCHOOL_CODE_RE.test(code)) continue;
      try {
        const newCode = await generateUniqueSchoolCode(supabaseClient);
        const { error } = await supabaseClient.from('schools').update({ code_ecole: newCode }).eq('id', school.id);
        if (!error) school.code_ecole = newCode;
      } catch (_) {}
    }
    return schoolsData;
  }

  function selectedSchoolSet() {
    const { ceb, school } = adminFilterValues();
    const set = new Set();
    if (school) { set.add(String(school)); return set; }
    const pool = provinceSchools();
    if (ceb) {
      pool.filter(s => normalizeCebKey(schoolCebValue(s)) === normalizeCebKey(ceb)).forEach(s => set.add(String(s.id)));
    } else {
      pool.forEach(s => set.add(String(s.id)));
    }
    return set;
  }

  function profileSchoolId(profile) {
    return String(profile?.school_id || profile?.ecole_id || '');
  }

  function fillCebFilter() {
    if (!cebFilter) return;
    const province = getProvince(activeProvinceId);
    const cebs = province.cebs || [];
    const current = cebFilter.value;
    cebFilter.innerHTML = '<option value="">Toutes les CEB</option>' + cebs.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (current && cebs.some(c => normalizeCebKey(c) === normalizeCebKey(current))) cebFilter.value = current;
    else cebFilter.value = '';
  }

  function fillSchoolFilter() {
    if (!schoolFilter) return;
    const { ceb } = adminFilterValues();
    const pool = provinceSchools().filter(s => !ceb || normalizeCebKey(schoolCebValue(s)) === normalizeCebKey(ceb));
    const current = schoolFilter.value;
    schoolFilter.innerHTML = '<option value="">Toutes les écoles</option>' + pool.map(s => `<option value="${esc(s.id)}">${esc(s.name)}${s.code_ecole ? ' (' + esc(String(s.code_ecole).trim()) + ')' : ''}</option>`).join('');
    if (current && pool.some(s => String(s.id) === String(current))) schoolFilter.value = current;
    else schoolFilter.value = '';
  }

  async function fetchAllNotesLite() {
    const columnSets = ['id,classe_id,eleve_id', 'id,classe_id', 'id'];
    for (const columns of columnSets) {
      try {
        const rows = [];
        for (let page = 0; page < 50; page++) {
          const { data, error } = await supabase.from('notes').select(columns).order('id').range(page * 1000, page * 1000 + 999);
          if (error) throw error;
          const batch = Array.isArray(data) ? data : [];
          rows.push(...batch);
          if (batch.length < 1000) break;
        }
        return rows;
      } catch (_) {}
    }
    return [];
  }

  async function rebuildRecapData() {
    try {
      const [classesRaw, studentsRaw, notesRaw] = await Promise.all([
        adminRows('classes', 'id,name,level,niveau,school_id,ecole_id,year'),
        adminRows('students', 'id,class_id,classe_id,school_id,sexe,gender,status,statut'),
        fetchAllNotesLite()
      ]);
      recapClasses = classesRaw;
      recapStudents = studentsRaw;
      recapNotes = notesRaw;
      recapData = buildSchoolStats();
    } catch (e) {
      recapClasses = []; recapStudents = []; recapNotes = []; recapData = null;
      if (recapStatus) { recapStatus.textContent = `Chargement partiel : ${e?.message || e}`; recapStatus.style.color = '#b91c1c'; }
    }
  }

  function buildSchoolStats() {
    const classById = new Map((recapClasses || []).map(c => [String(c.id), c]));
    const classSchool = cls => String(cls?.school_id || cls?.ecole_id || '');
    const studentClassId = st => String(st?.class_id || st?.classe_id || '');
    const eleveClass = new Map();
    (recapStudents || []).forEach(st => { const cid = studentClassId(st); if (cid) eleveClass.set(String(st.id), cid); });
    const schoolOfStudent = st => {
      const sid = String(st?.school_id || '');
      if (sid) return sid;
      const cid = studentClassId(st) || eleveClass.get(String(st.id));
      const cls = cid ? classById.get(cid) : null;
      return cls ? classSchool(cls) : '';
    };
    const notesBySchool = new Map();
    (recapNotes || []).forEach(n => {
      let schoolId = '';
      const cid = String(n?.classe_id || '');
      if (cid && classById.has(cid)) schoolId = classSchool(classById.get(cid));
      else {
        const sid = String(n?.eleve_id || n?.student_id || '');
        const st = (recapStudents || []).find(s => String(s.id) === sid);
        if (st) schoolId = schoolOfStudent(st);
      }
      if (schoolId) notesBySchool.set(schoolId, (notesBySchool.get(schoolId) || 0) + 1);
    });
    const studentsBySchool = new Map();
    (recapStudents || []).forEach(st => {
      if (isInactiveRoster(st?.status ?? st?.statut)) return;
      const sid = schoolOfStudent(st);
      if (!sid) return;
      if (!studentsBySchool.has(sid)) studentsBySchool.set(sid, { m: 0, f: 0, total: 0 });
      const g = String(st?.sexe || st?.gender || '').toUpperCase();
      const bucket = studentsBySchool.get(sid);
      bucket.total += 1;
      if (g.startsWith('F')) bucket.f += 1;
      else if (g.startsWith('M')) bucket.m += 1;
    });
    const usersBySchool = new Map();
    (profiles || []).forEach(p => {
      if (p.role === 'super_admin' || p.is_super_admin === true) return;
      const sid = profileSchoolId(p);
      if (!sid) return;
      usersBySchool.set(sid, (usersBySchool.get(sid) || 0) + 1);
    });
    const result = {
      schools: (schools || []).map(s => ({
        school: s,
        schoolId: String(s.id),
        ceb: schoolCebValue(s),
        users: usersBySchool.get(String(s.id)) || 0,
        m: (studentsBySchool.get(String(s.id)) || {m:0}).m,
        f: (studentsBySchool.get(String(s.id)) || {f:0}).f,
        total: (studentsBySchool.get(String(s.id)) || {total:0}).total,
        notes: notesBySchool.get(String(s.id)) || 0
      }))
    };
    return result;
  }

  function filteredRecapRows() {
    if (!recapData) return { cebRows: [], schoolRows: [] };
    const { ceb, school } = adminFilterValues();
    let schools = (recapData.schools || []).slice();
    if (school) schools = schools.filter(r => String(r.schoolId) === String(school));
    else if (ceb) schools = schools.filter(r => normalizeCebKey(r.ceb) === normalizeCebKey(ceb));
    const cebMap = new Map();
    schools.forEach(r => {
      if (!cebMap.has(r.ceb)) cebMap.set(r.ceb, { ceb: r.ceb, schools: 0, users: 0, m: 0, f: 0, total: 0, notes: 0 });
      const b = cebMap.get(r.ceb);
      b.schools += 1; b.users += r.users; b.m += r.m; b.f += r.f; b.total += r.total; b.notes += r.notes;
    });
    const cebRows = Array.from(cebMap.values()).sort((a,b) => String(a.ceb).localeCompare(String(b.ceb),'fr'));
    const schoolRows = schools.slice().sort((a,b) => String(a.school?.name||'').localeCompare(String(b.school?.name||''),'fr'));
    return { cebRows, schoolRows };
  }

  function renderRecap() {
    if (!recapCebBody || !recapSchoolsBody) return;
    const { cebRows, schoolRows } = filteredRecapRows();
    recapCebBody.innerHTML = cebRows.map(r => `
      <tr>
        <td><strong>${esc(r.ceb)}</strong></td>
        <td>${r.schools}</td>
        <td>${r.users}</td>
        <td>${r.m}</td>
        <td>${r.f}</td>
        <td>${r.total}</td>
        <td>${r.notes}</td>
        <td><button type="button" class="btn secondary btn-3d" data-recap-ceb="${esc(r.ceb)}">Filtrer</button></td>
      </tr>`).join('') || '<tr><td colspan="8">Aucune donnée.</td></tr>';
    recapSchoolsBody.innerHTML = schoolRows.map(r => `
      <tr>
        <td><strong>${esc(r.school?.name || '')}</strong></td>
        <td>${esc(String(r.school?.code_ecole || '').trim() || '—')}</td>
        <td>${esc(r.ceb)}</td>
        <td>${r.users}</td>
        <td>${r.m}</td>
        <td>${r.f}</td>
        <td>${r.total}</td>
        <td>${r.notes}</td>
        <td><button type="button" class="btn secondary btn-3d" data-recap-school="${esc(r.schoolId)}" data-recap-school-ceb="${esc(r.ceb)}">Filtrer</button> <button type="button" class="btn btn-3d" data-admin-open-cartes="${esc(r.schoolId)}">🪪 Cartes</button></td>
      </tr>`).join('') || '<tr><td colspan="9">Aucune donnée.</td></tr>';
    if (recapStatus) {
      const totNotes = schoolRows.reduce((s,r)=>s+r.notes,0);
      recapStatus.textContent = `${cebRows.length} CEB · ${schoolRows.length} école(s) · ${totNotes} note(s) saisie(s).`;
      recapStatus.style.color = '#475569';
    }
  }

  function refreshAdminFilterView() {
    fillSchoolFilter();
    updateKpis();
    renderAccounts();
    renderSchools();
    renderRecap();
  }

''
  function updateKpis() {
    setText('#kpiYear', state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR);
    const af = adminFilterValues();
    const sel = selectedSchoolSet();
    const filtered = af.hasFilter;
    const visibleSchools = filtered ? provinceSchools().filter(s => sel.has(String(s.id))) : (schools || []);
    setText('#kpiSchools', String(filtered ? visibleSchools.length : (schools || []).length));
    const visibleProfiles = filtered
      ? (profiles || []).filter(p => { const sid = profileSchoolId(p); return !sid || sel.has(sid); })
      : (profiles || []);
    const statsProfiles = visibleProfiles.filter(p => p.role !== 'super_admin' && p.is_super_admin !== true);
    const byRole = {};
    statsProfiles.forEach(p => { const r = p.role === 'chef-personnel' ? 'chef_personnel' : (p.role || 'autre'); byRole[r] = (byRole[r] || 0) + 1; });
    setText('#kpiUsers', String(statsProfiles.length));
    const detail = ['directeur', 'titulaire', 'encadreur', 'chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens']
      .filter(r => byRole[r]).map(r => `${roleLabel(r)}: ${byRole[r]}`).join(' · ');
    setText('#kpiUsersDetail', detail || '—');
    setText('#kpiClasses', String(classesCount));
    let total = 0, m = 0, f = 0;
    if (filtered) {
      (recapData?.schools || []).filter(r => sel.has(String(r.schoolId))).forEach(r => { total += r.total; m += r.m; f += r.f; });
    } else {
      total = studentsCount;
      (recapData?.schools || []).forEach(r => { m += r.m; f += r.f; });
    }
    setText('#kpiStudents', String(total));
    setText('#kpiStudentsM', String(m));
    setText('#kpiStudentsF', String(f));
    let notesTotal = 0;
    const noteRows = filtered ? (recapData?.schools || []).filter(r => sel.has(String(r.schoolId))) : (recapData?.schools || []);
    noteRows.forEach(r => { notesTotal += r.notes; });
    setText('#kpiNotes', String(notesTotal));
    const activeUsers = statsProfiles.filter(p => !isAccountDeactivated(p) && p.est_actif !== false).length;
    const pendingUsers = statsProfiles.filter(p => !isAccountDeactivated(p) && p.est_actif === false).length;
    setText('#kpiUsersStatus', `${activeUsers} actifs / ${pendingUsers} en attente`);
    const globalPending = (profiles || []).filter(p => p.role !== 'super_admin' && p.is_super_admin !== true && !isAccountDeactivated(p) && p.est_actif === false).length;
    if (adminPendingBanner) {
      if (globalPending > 0) {
        adminPendingBanner.style.display = '';
        adminPendingBanner.textContent = `🔔 ${globalPending} compte(s) en attente d'activation`;
      } else {
        adminPendingBanner.style.display = 'none';
      }
    }
  }

  function fillSchoolFilters() {
    const opts = '<option value="">Toutes les écoles / structures</option><option value="__ceb__">' + esc(defaultCeb()) + '</option>' +
      schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    if (userSchoolFilter) userSchoolFilter.innerHTML = opts;
  }

  function filteredProfiles() {
    const q = (userSearch?.value || '').trim().toLocaleLowerCase('fr-FR');
    const rf = userRoleFilter?.value || '';
    const sf = userSchoolFilter?.value || '';
    const af = adminFilterValues();
    const sel = selectedSchoolSet();
    return profiles.filter(p => {
      const role = p.role === 'chef-personnel' ? 'chef_personnel' : p.role;
      if (rf && role !== rf) return false;
      const sid = String(p.school_id || p.ecole_id || '');
      if (sf === '__ceb__' && sid) return false;
      if (sf && sf !== '__ceb__' && sid !== String(sf)) return false;
      if (af.hasFilter && sid && !sel.has(sid)) return false;
      if (!q) return true;
      const hay = [p.full_name, p.identifiant, p.matricule, p.telephone, p.whatsapp, p.ecole_nom, roleLabel(role)].join(' ').toLocaleLowerCase('fr-FR');
      return hay.includes(q);
    });
  }

  async function renderAccounts() {
    if (!accountBody) return;
    const list = filteredProfiles();
    const schoolLabelMap = new Map();
    await Promise.all(list.map(async (profile) => {
      try {
        const label = await resolveSchoolLabel({ schools, ...state }, profile, supabase);
        schoolLabelMap.set(profile.id, label);
      } catch (_) {
        schoolLabelMap.set(profile.id, '—');
      }
    }));
    accountBody.innerHTML = list.map(profile => {
      const profileRole = profile.role === 'chef-personnel' ? 'chef_personnel' : profile.role;
      const readOnly = profile.role === 'super_admin' || (state.user && state.user.id ? profile.id === state.user.id : false);
      const knownRoles = new Set(ADMIN_ROLES.map(([value]) => value));
      const roleOptions = ADMIN_ROLES.map(([value, label]) =>
        `<option value="${value}" ${profileRole === value ? 'selected' : ''}>${esc(label)}</option>`
      ).join('') + (profileRole && !knownRoles.has(profileRole)
        ? `<option value="${esc(profileRole)}" selected>${esc(roleLabel(profileRole))}</option>`
        : '');
      const accountName = profile.full_name || profile.identifiant || profile.id;
      const deactivated = isAccountDeactivated(profile);
      const pending = !deactivated && profile.est_actif === false;
      const statusLabel = deactivated ? '🚪 Désactivé (affectation)' : pending ? '⏳ En attente' : '✅ Accès autorisé';
      const statusColor = deactivated ? '#b91c1c' : pending ? '#b45309' : '#15803d';
      const toggleLabel = deactivated ? '♻️ Réactiver' : pending ? '✅ Donner accès' : '🚪 Désactiver';
      const lastSeen = profile.derniere_activite ? new Date(profile.derniere_activite) : null;
      const hasValidLastSeen = lastSeen && !isNaN(lastSeen.getTime());
      const isOnline = hasValidLastSeen && (Date.now() - lastSeen.getTime()) < 3 * 60 * 1000;
      const lastSeenLabel = hasValidLastSeen
        ? `Vu le ${lastSeen.toLocaleDateString('fr-FR')} à ${lastSeen.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
        : '';
      const presenceLabel = isOnline ? '🟢 En ligne' : (hasValidLastSeen ? `⚪ Hors ligne — ${lastSeenLabel}` : '⚪ Hors ligne');
      const schoolLabel = schoolLabelMap.get(profile.id) || defaultCeb();
      const roleBadge = roleLabel(profileRole);
      const emploiBadge = profile.emploi || '—';
      return `
        <tr data-profile-id="${esc(profile.id)}" data-est-actif="${profile.est_actif === false ? '0' : '1'}" data-deactivated="${deactivated ? '1' : '0'}">
          <td><strong>${esc(accountName)}</strong><br><small>${esc(profile.identifiant || '')}</small><br><small>${esc(profile.matricule || '')}</small><br><span>${presenceLabel}</span><br><span data-user-status style="font-weight:700;color:${statusColor}">${statusLabel}</span></td>
          <td><select data-user-role aria-label="Fonction de ${esc(accountName)}" ${readOnly ? 'disabled' : ''}>${roleOptions}</select><br><small class="admin-muted">${esc(roleBadge)}</small></td>
          <td><select data-user-employment aria-label="Emploi de ${esc(accountName)}" ${readOnly ? 'disabled' : ''}>${employmentOptions(profileRole, profile.emploi || '')}</select><br><small class="admin-muted">${esc(emploiBadge)}</small></td>
          <td data-user-school-cell><span>${esc(schoolLabel)}</span>${readOnly ? '' : renderSchoolAssignment(profileRole, profile)}</td>
          <td><div style="display:flex;flex-direction:column;gap:6px">${readOnly ? `<span>Protégé</span>` : `
            <button type="button" class="btn btn-3d" data-action="save-user">💾 Enregistrer</button>
            <button type="button" class="btn btn-3d" data-action="toggle-access" style="${deactivated ? 'background:#ecfdf5;color:#166534' : (pending ? 'background:#eff6ff;color:#1d4ed8' : 'background:#fff1f2;color:#b91c1c')}">${toggleLabel}</button>
            <button type="button" class="btn secondary btn-3d" data-action="release-class" style="color:#b45309" title="Détache le titulaire de sa classe (signature historique conservée)">🔄 Libérer / Remplacer le titulaire</button>
            <button type="button" class="btn secondary btn-3d" data-action="reset-mdp">🔑 Réinitialiser le mot de passe</button>
            <button type="button" class="btn secondary btn-3d" data-action="delete-user" style="color:#b91c1c" title="Suppression définitive réservée aux comptes de test vides">🗑️ Supprimer</button>`}</div></td>
        </tr>`;
    }).join('') || '<tr><td colspan="5">Aucun compte correspondant.</td></tr>';
    accountStatus.textContent = `${list.length} compte(s) affiché(s) sur ${profiles.length}.`;

    accountBody.querySelectorAll('[data-user-role]').forEach(select => {
      select.addEventListener('change', () => {
        const row = select.closest('tr');
        row.querySelector('[data-user-employment]').innerHTML = employmentOptions(select.value, '');
        row.querySelector('[data-user-school-cell]').innerHTML = renderSchoolAssignment(select.value);
      });
    });
    accountBody.querySelectorAll('[data-user-school-cell] select').forEach(select => {
      if (select.closest('tr').querySelector('[data-user-role]').disabled) select.disabled = true;
    });
  }

  function renderSchools() {
    if (!schoolsBody) return;
    schoolsBody.innerHTML = rawSchools.map(s => {
      const rawName = String(s.name || '').trim();
      const canonical = resolveOfficialSchoolName(rawName);
      const exactOfficial = isOfficialSchoolName(rawName) && rawName === canonical;
      const legacy = canonical && canonical !== rawName;
      return `
      <tr data-school-id="${esc(s.id)}">
        <td><strong>${esc(canonical || rawName)}</strong>${legacy ? ` <small style="color:#b45309">(ancienne dénomination : ${esc(rawName)})</small>` : ''}${!exactOfficial && !legacy ? ' <small style="color:#64748b">(école personnalisée)</small>' : ''}<br><small class="admin-muted">Code École : ${esc(String(s.code_ecole || '').trim() || '—')}</small></td>
        <td>${esc(s.directeur_nom || s.director_name || '—')}</td>
        <td>${esc(s.telephone || s.phone || s.directeur_telephone || '—')}</td>
        <td><div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn secondary btn-3d" data-action="edit-school">✏️ Modifier</button>${exactOfficial ? '' : '<button type="button" class="btn secondary btn-3d" data-action="delete-school" style="color:#b91c1c">🗑️ Supprimer</button>'}</div></td>
      </tr>`;
    }).join('') || '<tr><td colspan="4">Aucune école.</td></tr>';
  }

  /* Cartes scolaires CM2 — vue partagée identique aux autres rôles, avec sélecteur d'école. */
  /* --- Filtrage en cascade Province → CEB → Recherche pour l'activation des Cartes CM2 --- */
  function stripAccentsLower(value) {
    return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  }

  function schoolProvinceId(school) {
    const rawProvince = stripAccentsLower(school?.province_id || school?.province || school?.province_nom || '');
    if (rawProvince) {
      const key = rawProvince.replace(/^province\s+(du|de|d')\s*/, '').replace(/[^a-z]/g, '');
      const direct = PROVINCES.find(p => p.id === key || stripAccentsLower(p.name).replace(/[^a-z]/g, '') === key);
      if (direct) return direct.id;
    }
    const cebKey = normalizeCebKey(schoolCebValue(school));
    const byCeb = PROVINCES.find(p => (p.cebs || []).some(c => normalizeCebKey(c) === cebKey));
    if (byCeb) return byCeb.id;
    return activeProvinceId;
  }

  function officialCebLabel(school) {
    const raw = schoolCebValue(school);
    const key = normalizeCebKey(raw);
    const prov = getProvince(schoolProvinceId(school));
    return (prov.cebs || []).find(c => normalizeCebKey(c) === key) || raw || '—';
  }

  function allOfficialCebs() {
    const seen = new Set();
    const out = [];
    PROVINCES.forEach(p => (p.cebs || []).forEach(c => {
      const k = normalizeCebKey(c);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(c);
    }));
    return out;
  }

  /** Liste des écoles filtrée par Province, CEB et recherche (nom d'école ou Code École). */
  function visibleCartesSchools() {
    const all = (rawSchools && rawSchools.length ? rawSchools : schools || []).slice();
    const query = stripAccentsLower(cartesFilterQuery);
    const provId = cartesFilterProvince;
    const cebKey = cartesFilterCeb ? normalizeCebKey(cartesFilterCeb) : '';
    return all.filter(s => {
      if (provId && schoolProvinceId(s) !== provId) return false;
      if (cebKey && normalizeCebKey(schoolCebValue(s)) !== cebKey) return false;
      if (query) {
        const rawName = String(s.name || s.nom || '').trim();
        const name = stripAccentsLower(resolveOfficialSchoolName(rawName) || rawName);
        const rawNameLower = stripAccentsLower(rawName);
        const code = stripAccentsLower(s.code_ecole || '');
        if (!name.includes(query) && !rawNameLower.includes(query) && !code.includes(query)) return false;
      }
      return true;
    }).sort((a, b) => String(a.name || a.nom || '').localeCompare(String(b.name || b.nom || ''), 'fr'));
  }

  function resolveInitialCartesSchoolId(options) {
    if (carteSchoolId && options.some(s => String(s.id) === String(carteSchoolId))) return carteSchoolId;
    const globalFilter = container.querySelector('#adminSchoolFilter')?.value || '';
    if (globalFilter && options.some(s => String(s.id) === String(globalFilter))) {
      carteSchoolId = String(globalFilter);
      return carteSchoolId;
    }
    carteSchoolId = options.length ? String(options[0].id) : '';
    return carteSchoolId;
  }

  /** Option Pro Cartes CM2 : filtres en cascade Province → CEB → Recherche + interrupteur 1-clic par école. */
  function renderCartesActivationFilterOptions() {
    if (!cartesActivationHost) return;
    const provSel = cartesActivationHost.querySelector('[data-cartes-filter="province"]');
    const cebSel = cartesActivationHost.querySelector('[data-cartes-filter="ceb"]');
    if (provSel && provSel.value !== cartesFilterProvince) provSel.value = cartesFilterProvince;
    if (!cebSel) return;
    const cebs = cartesFilterProvince ? (getProvince(cartesFilterProvince).cebs || []) : allOfficialCebs();
    if (cartesFilterCeb && !cebs.some(c => normalizeCebKey(c) === normalizeCebKey(cartesFilterCeb))) cartesFilterCeb = '';
    const current = cartesFilterCeb;
    cebSel.innerHTML = '<option value="">Toutes les CEB</option>' + cebs.map(c => `<option value="${esc(c)}"${normalizeCebKey(c) === normalizeCebKey(current) ? ' selected' : ''}>${esc(c)}</option>`).join('');
    cebSel.value = current;
  }

  function renderCartesActivationList() {
    if (!cartesActivationHost) return;
    const listEl = cartesActivationHost.querySelector('[data-cartes-list]');
    const countEl = cartesActivationHost.querySelector('[data-cartes-filter-count]');
    if (!listEl) return;
    const all = (rawSchools && rawSchools.length ? rawSchools : schools || []);
    if (!all.length) {
      if (countEl) countEl.textContent = '';
      listEl.innerHTML = '<p class="admin-muted" style="margin:0">Aucune école disponible pour le moment.</p>';
      return;
    }
    const list = visibleCartesSchools();
    const hasFilter = !!(cartesFilterProvince || cartesFilterCeb || cartesFilterQuery.trim());
    if (countEl) {
      countEl.textContent = hasFilter
        ? `🔎 ${list.length} école${list.length > 1 ? 's' : ''} affichée${list.length > 1 ? 's' : ''} sur ${all.length}${cartesFilterProvince ? ' — Province : ' + getProvince(cartesFilterProvince).name : ''}${cartesFilterCeb ? ' — ' + cartesFilterCeb : ''}`
        : `🏫 ${all.length} école${all.length > 1 ? 's' : ''} — utilisez les filtres pour retrouver une école.`;
    }
    if (!list.length) {
      listEl.innerHTML = '<p class="admin-muted" style="margin:0;padding:8px 2px">Aucune école ne correspond aux filtres sélectionnés.</p>';
      return;
    }
    listEl.innerHTML = list.map(s => {
      const active = s.cartes_cm2_active === true;
      const ecoleActive = s.acces_ecole_active === true;
      const rawName = String(s.name || s.nom || '').trim();
      const name = resolveOfficialSchoolName(rawName) || rawName || s.id;
      const ceb = officialCebLabel(s);
      const code = String(s.code_ecole || '').trim() || '—';
      const pill = (on, labelOn, labelOff) => `<span style="font-size:12px;font-weight:800;padding:4px 9px;border-radius:999px;background:${on ? '#dcfce7' : '#fee2e2'};color:${on ? '#166534' : '#991b1b'};white-space:nowrap">${on ? labelOn : labelOff}</span>`;
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#fff;border:1px solid ${ecoleActive || active ? '#86efac' : '#e2e8f0'};border-radius:9px;padding:7px 10px">
        <div style="flex:1 1 240px;min-width:200px">
          <div style="font-size:13px;font-weight:700;color:#0f172a">${esc(name)}</div>
          <div style="font-size:11.5px;color:#475569;margin-top:2px">🏛️ CEB : <strong>${esc(ceb)}</strong> · 🏷️ Code École : <strong>${esc(code)}</strong>${ecoleActive && s.annee_acces_ecole ? ` · 📅 Forfait : <strong>${esc(s.annee_acces_ecole)}</strong>` : ''}</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;flex:1 1 340px;align-items:flex-end">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">
            <span style="font-size:12px;font-weight:700;color:#334155;white-space:nowrap">🏫 Forfait École :</span>
            ${pill(ecoleActive, 'Activé ✅', 'Désactivé 🔒')}
            <button type="button" data-action="toggle-ecole-access" data-school-id="${esc(s.id)}" data-next="${ecoleActive ? '0' : '1'}" title="${ecoleActive ? 'Désactiver le Forfait École' : 'Activer le Forfait École (accès toute l’école)'}" style="padding:6px 11px;border:0;border-radius:8px;font-weight:800;font-size:12.5px;cursor:pointer;background:${ecoleActive ? '#fee2e2' : '#2563eb'};color:${ecoleActive ? '#991b1b' : '#fff'}">${ecoleActive ? '🔒 Désactiver' : '✅ Activer'}</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">
            <span style="font-size:12px;font-weight:700;color:#334155;white-space:nowrap">🪪 Cartes CM2 :</span>
            ${pill(active, 'Activé ✅', 'Désactivé 🔒')}
            <button type="button" data-action="toggle-cartes-cm2" data-school-id="${esc(s.id)}" data-next="${active ? '0' : '1'}" title="${active ? 'Désactiver les Cartes CM2 pour cette école' : 'Activer les Cartes CM2 pour cette école'}" style="padding:6px 11px;border:0;border-radius:8px;font-weight:800;font-size:12.5px;cursor:pointer;background:${active ? '#fee2e2' : '#16a34a'};color:${active ? '#991b1b' : '#fff'}">${active ? '🔒 Désactiver' : '✅ Activer'}</button>
            <button type="button" data-action="open-cartes-cm2" data-school-id="${esc(s.id)}" title="Voir et imprimer les cartes CM2 de cette école" style="padding:6px 10px;border:1px solid #1d4ed8;border-radius:8px;background:#eff6ff;color:#1d4ed8;font-weight:800;font-size:12.5px;cursor:pointer">👁️ Voir / Imprimer</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  function renderCartesActivation() {
    if (!cartesActivationHost) return;
    if (!cartesActivationHost.querySelector('[data-cartes-activation-box]')) {
      const provinceOptions = '<option value="">Toutes les provinces</option>' + PROVINCES.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
      cartesActivationHost.innerHTML = `
        <div data-cartes-activation-box style="border:1px solid #bfdbfe;background:#eff6ff;border-radius:12px;padding:12px 14px">
          <strong style="display:block;color:#1e3a8a;font-size:14px;margin-bottom:4px">🪪 Option Pro — Activation des Cartes Scolaires CM2 par école</strong>
          <p style="margin:0 0 10px;font-size:12.5px;color:#334155;line-height:1.45">Activez les cartes pour retirer immédiatement le filigrane « SPÉCIMEN » et débloquer l'impression et l'export PDF du Directeur et du Titulaire CM2 de l'école. Le Super Admin voit toujours les cartes nettes.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;background:#fff;border:1px solid #dbeafe;border-radius:10px;padding:10px 12px;margin-bottom:10px">
            <label style="flex:1 1 180px;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#334155">🗺️ Province
              <select data-cartes-filter="province" style="padding:8px 10px;border:1px solid #94a3b8;border-radius:8px;font-size:13px;background:#fff;color:#0f172a">${provinceOptions}</select>
            </label>
            <label style="flex:1 1 220px;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#334155">🏛️ CEB
              <select data-cartes-filter="ceb" style="padding:8px 10px;border:1px solid #94a3b8;border-radius:8px;font-size:13px;background:#fff;color:#0f172a"><option value="">Toutes les CEB</option></select>
            </label>
            <label style="flex:1.4 1 240px;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#334155">🔎 Recherche rapide (nom d'école ou Code École)
              <input type="search" data-cartes-filter="search" value="${esc(cartesFilterQuery)}" placeholder="Ex. Bagré ou NKM-XXXX" autocomplete="off" style="padding:8px 10px;border:1px solid #94a3b8;border-radius:8px;font-size:13px;background:#fff;color:#0f172a">
            </label>
          </div>
          <p data-cartes-filter-count style="margin:0 0 8px;font-size:12px;font-weight:700;color:#1e3a8a"></p>
          <div data-cartes-list style="display:flex;flex-direction:column;gap:6px"></div>
          <p data-cartes-activation-status role="status" aria-live="polite" style="margin:8px 0 0;font-size:12px;font-weight:700;color:#475569"></p>
        </div>`;
    }
    renderCartesActivationFilterOptions();
    renderCartesActivationList();
  }

  /** Met à jour instantanément le sélecteur d'école de l'onglet Cartes avec la liste filtrée. */
  function syncCartesManagerToFilters() {
    const mount = container.querySelector('#adminCartesManagerMount');
    if (!mount || !adminCartesManager) return;
    const visible = visibleCartesSchools();
    adminCartesManager.setSchools(visible);
    const current = String(adminCartesManager.getSchoolId?.() || carteSchoolId || '');
    if (visible.some(s => String(s.id) === current)) {
      if (current) carteSchoolId = current;
      return;
    }
    carteSchoolId = visible.length ? String(visible[0].id) : '';
    adminCartesManager.setSchool(carteSchoolId);
  }

  async function openCartesSchool(schoolId) {
    const sid = String(schoolId || '');
    if (!sid) return;
    carteSchoolId = sid;
    const mount = container.querySelector('#adminCartesManagerMount');
    if (!adminCartesManager) {
      await loadCartesPanel();
      if (adminCartesManager) await adminCartesManager.setSchool(sid);
    } else {
      adminCartesManager.setSchools(visibleCartesSchools());
      await adminCartesManager.setSchool(sid);
    }
    try { mount?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
  }

  cartesActivationHost?.addEventListener('change', (event) => {
    const sel = event.target.closest('[data-cartes-filter]');
    if (!sel) return;
    const kind = sel.dataset.cartesFilter;
    if (kind === 'province') {
      cartesFilterProvince = PROVINCES.some(p => p.id === sel.value) ? sel.value : '';
      cartesFilterCeb = '';
      renderCartesActivationFilterOptions();
    } else if (kind === 'ceb') {
      cartesFilterCeb = sel.value || '';
    } else return;
    renderCartesActivationList();
    syncCartesManagerToFilters();
  });

  cartesActivationHost?.addEventListener('input', (event) => {
    const input = event.target.closest('[data-cartes-filter="search"]');
    if (!input) return;
    cartesFilterQuery = input.value || '';
    renderCartesActivationList();
    syncCartesManagerToFilters();
  });

  /** Ferme la modale de choix du Forfait École si elle est ouverte. */
  function closeEcoleAccessModal() {
    document.querySelectorAll('[data-ecole-access-modal]').forEach(el => el.remove());
  }

  /** Applique le Forfait École : active/désactive l'école et (dés)active ses profils. */
  async function applyEcoleAccess(schoolId, enable, withCartes = false) {
    const sid = String(schoolId || '');
    if (!sid) return;
    const year = getCurrentSchoolYear();
    const statusEl = cartesActivationHost?.querySelector('[data-cartes-activation-status]');
    const school = (rawSchools || []).find(s => String(s.id) === sid) || {};
    const sName = resolveOfficialSchoolName(String(school.name || school.nom || '').trim()) || school.name || 'cette école';
    let payload;
    if (enable) {
      payload = { acces_ecole_active: true, annee_acces_ecole: year, cartes_cm2_active: withCartes ? true : false };
    } else {
      payload = { acces_ecole_active: false, annee_acces_ecole: null };
    }
    const { error } = await supabase.from('schools').update(payload).eq('id', sid);
    if (error) {
      if (statusEl) { statusEl.style.color = '#b91c1c'; statusEl.textContent = '⚠️ Échec de la mise à jour de l’école : ' + (error.message || error); }
      return;
    }
    if (enable) {
      // Active automatiquement tous les profils rattachés à cette école.
      try {
        const { error: profError } = await supabase
          .from('profiles')
          .update({ est_actif: true, is_active: true, statut: null, annee_scolaire_active: year })
          .or(`school_id.eq.${sid},ecole_id.eq.${sid}`);
        if (profError) console.warn('Activation des profils de l’école :', profError.message || profError);
      } catch (profErr) {
        console.warn('Activation des profils de l’école impossible :', profErr);
      }
      try { invalidateTable('profiles'); } catch (_) {}
    }
    try { invalidateTable('schools'); } catch (_) {}
    rawSchools = rawSchools.map(s => String(s.id) === sid ? { ...s, ...payload } : s);
    schools = schools.map(s => String(s.id) === sid ? { ...s, ...payload } : s);
    renderCartesActivationList();
    if (statusEl) {
      if (enable) {
        statusEl.style.color = '#15803d';
        statusEl.textContent = withCartes
          ? `✅ Pack complet activé pour ${sName} : école + Cartes CM2 (année ${year}) et profils activés automatiquement.`
          : `🏫 Forfait École activé pour ${sName} (année ${year}) et profils activés automatiquement. Les Cartes CM2 restent non incluses : activez-les plus tard avec 🪪 Cartes CM2.`;
      } else {
        statusEl.style.color = '#b45309';
        statusEl.textContent = `🏫 Forfait École désactivé pour ${sName}.`;
      }
    }
    if (adminCartesManager) {
      adminCartesManager.setSchools(visibleCartesSchools());
      if (String(carteSchoolId) === String(sid)) await adminCartesManager.reload();
    }
  }

  /** Modale de choix rapide : Pack complet ou École seule. */
  function openEcoleAccessModal(school) {
    closeEcoleAccessModal();
    const sid = String(school?.id || '');
    const rawName = String(school?.name || school?.nom || '').trim();
    const name = resolveOfficialSchoolName(rawName) || rawName || sid;
    const year = getCurrentSchoolYear();
    const overlay = document.createElement('div');
    overlay.setAttribute('data-ecole-access-modal', '1');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px';
    overlay.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Activer le Forfait École" style="background:#fff;border-radius:16px;max-width:480px;width:100%;padding:20px;box-shadow:0 24px 60px rgba(15,23,42,0.35);font-family:inherit">
      <strong style="display:block;font-size:16px;color:#0f172a;margin-bottom:6px">🏫 Activer le Forfait École</strong>
      <p style="margin:0 0 4px;font-size:13.5px;color:#334155;font-weight:700">${esc(name)}</p>
      <p style="margin:0 0 14px;font-size:12.5px;color:#475569;line-height:1.45">Année scolaire ${esc(year)}. Choisissez comment activer cette école. Tous ses profils seront activés automatiquement.</p>
      <button type="button" data-ecole-choice="pack" style="width:100%;margin-bottom:10px;padding:12px 14px;border:0;border-radius:10px;background:#16a34a;color:#fff;font-weight:800;font-size:14px;cursor:pointer;text-align:left">✅ Activer l'École + les Cartes CM2 (Pack complet)</button>
      <button type="button" data-ecole-choice="ecole" style="width:100%;margin-bottom:10px;padding:12px 14px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-weight:800;font-size:14px;cursor:pointer;text-align:left">🏫 Activer uniquement l'École (Cartes CM2 non incluses)</button>
      <button type="button" data-ecole-choice="cancel" style="width:100%;padding:10px 14px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;color:#334155;font-weight:700;font-size:13px;cursor:pointer">Annuler</button>
    </div>`;
    overlay.addEventListener('click', async (event) => {
      if (event.target === overlay) { closeEcoleAccessModal(); return; }
      const choiceBtn = event.target.closest('[data-ecole-choice]');
      if (!choiceBtn) return;
      const choice = choiceBtn.dataset.ecoleChoice;
      closeEcoleAccessModal();
      if (choice === 'cancel') return;
      await applyEcoleAccess(sid, true, choice === 'pack');
    });
    const onEsc = (e) => {
      if (e.key === 'Escape') { closeEcoleAccessModal(); document.removeEventListener('keydown', onEsc); }
    };
    document.addEventListener('keydown', onEsc);
    document.body.appendChild(overlay);
  }

  container.addEventListener('click', async (event) => {
    const editSchoolBtn = event.target.closest('[data-action="edit-school"]');
    if (editSchoolBtn && editSchoolBtn.isConnected) {
      const sid = editSchoolBtn.dataset.schoolId || '';
      if (!sid) return;
      const newName = prompt('Nouveau nom de l\'école :', String(rawSchools?.find(s => String(s.id) === sid)?.name || ''));
      if (!newName || newName.trim() === '') return;
      try {
        await supabase.from('schools').update({ name: String(newName).trim() }).eq('id', sid);
        invalidateTable('schools');
        renderSchools();
        if (adminCartesManager) adminCartesManager.setSchools(visibleCartesSchools());
        showToast('Nom de l\'école mis à jour', 3000);
      } catch (err) {
        console.warn('Impossible de mettre à jour le nom de l\'école :', err);
        showToast('Erreur mise à jour : ' + (err?.message || err), 5000);
      }
      return;
    }
    const openBtn = event.target.closest('[data-action="open-cartes-cm2"]');
    if (openBtn && openBtn.isConnected) {
      await openCartesSchool(openBtn.dataset.schoolId || '');
      return;
    }
    const btn = event.target.closest('[data-action="toggle-cartes-cm2"]');
    if (!btn || !btn.isConnected) return;
    const sid = btn.dataset.schoolId || '';
    if (!sid) return;
    const next = btn.dataset.next === '1';
    btn.disabled = true;
    const { error } = await supabase.from('schools').update({ cartes_cm2_active: next }).eq('id', sid);
    btn.disabled = false;
    if (error) {
      const statusEl = cartesActivationHost?.querySelector('[data-cartes-activation-status]');
      if (statusEl) { statusEl.style.color = '#b91c1c'; statusEl.textContent = '⚠️ Échec de la mise à jour : ' + (error.message || error); }
      return;
    }
    try { invalidateTable('schools'); } catch (_) {}
    rawSchools = rawSchools.map(s => String(s.id) === String(sid) ? { ...s, cartes_cm2_active: next } : s);
    schools = schools.map(s => String(s.id) === String(sid) ? { ...s, cartes_cm2_active: next } : s);
    renderCartesActivationList();
    const statusEl = cartesActivationHost?.querySelector('[data-cartes-activation-status]');
    if (statusEl) {
      statusEl.style.color = next ? '#15803d' : '#b45309';
      statusEl.textContent = next ? '✅ Cartes CM2 activées : filigrane retiré, impression et export PDF débloqués pour cette école.' : '🪪 Cartes CM2 désactivées : filigrane réactivé et impression/PDF verrouillés.';
    }
    if (adminCartesManager) {
      adminCartesManager.setSchools(visibleCartesSchools());
      if (String(carteSchoolId) === String(sid)) await adminCartesManager.reload();
    }
  });

  async function loadCartesPanel() {
    const mount = container.querySelector('#adminCartesManagerMount');
    if (!mount) return;
    renderCartesActivation();
    const options = visibleCartesSchools();
    resolveInitialCartesSchoolId(options);
    if (!adminCartesManager) {
      const adminProfile = state.realProfile || state.profile || null;
      adminCartesManager = mountCartesScolairesManager(mount, {
        supabase,
        state,
        schoolId: carteSchoolId,
        year: state.activeSchoolYear || '',
        schools: options,
        profile: adminProfile,
        cebNom: adminProfile?.ceb_nom || adminProfile?.ceb || '',
        allowSchoolPicker: true,
        canEditPhotos: true,
        onSchoolChange: (sid) => { carteSchoolId = sid; }
      });
      return;
    }
    adminCartesManager.setSchools(options);
    await adminCartesManager.setSchool(carteSchoolId);
  }

  container.querySelector('[data-action="admin-open-cartes-toolbar"]')?.addEventListener('click', () => {
    activateAdminTab('cartes');
    try {
      document.getElementById('panel-cartes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (_) {}
  });

  function countOf(result) {
    if (!result) return 0;
    if (typeof result.count === 'number') return result.count;
    return Array.isArray(result.data) ? result.data.length : 0;
  }

  async function loadAdminData() {
    if (accountStatus) {
      accountStatus.textContent = 'Chargement des comptes…';
      accountStatus.style.color = '';
    }
    const connected = isProvinceConnected(activeProvinceId);
    if (!connected) {
      profiles = [];
      rawSchools = [];
      schools = [];
      classesCount = 0;
      studentsCount = 0;
      recapData = { schools: [] };
      if (adminProvinceBanner) {
        adminProvinceBanner.style.display = '';
        adminProvinceBanner.textContent = `Aucune base connectée pour ${getProvince(activeProvinceId).label} pour le moment`;
      }
      fillSchoolFilters();
      fillCebFilter();
      fillSchoolFilter();
      if (adminCartesManager) adminCartesManager.setSchools(visibleCartesSchools());
      renderCartesActivation();
      updateKpis();
      renderAccounts();
      renderSchools();
      renderRecap();
      if (accountStatus) { accountStatus.textContent = 'Aucune donnée : province non connectée.'; accountStatus.style.color = '#b45309'; }
      return;
    }
    if (adminProvinceBanner) adminProvinceBanner.style.display = 'none';
    // Normalise automatiquement les anciens noms d'écoles (sans supprimer aucun compte ni aucune note).
    try { await normalizeLegacySchools(supabase); } catch (normalizeError) {
      console.warn('Normalisation des écoles indisponible :', normalizeError);
    }

    const [profilesSettled, schoolsSettled, classesSettled, studentsSettled, yearSettled] = await Promise.allSettled([
              supabase.from('profiles').select('id,identifiant,full_name,matricule,telephone,whatsapp,role,emploi,fonction,school_id,ecole_id,ecole_nom,ecoles_encadrees,followed_schools,est_actif,statut,is_active,class_id,classe_id,derniere_activite').order('full_name'),
      supabase.from('schools').select('*').order('name'),
      supabase.from('classes').select('id', { count: 'exact', head: true }),
      supabase.from('students').select('id', { count: 'exact', head: true }),
      Promise.resolve(getCurrentSchoolYear())
    ]);
    const profilesResult = profilesSettled.status === 'fulfilled' ? profilesSettled.value : { data: [], error: profilesSettled.reason };
    const schoolsResult = schoolsSettled.status === 'fulfilled' ? schoolsSettled.value : { data: [], error: schoolsSettled.reason };
    const classesResult = classesSettled.status === 'fulfilled' ? classesSettled.value : { data: [], count: 0, error: classesSettled.reason };
    const studentsResult = studentsSettled.status === 'fulfilled' ? studentsSettled.value : { data: [], count: 0, error: studentsSettled.reason };
    const activeSchoolYear = getCurrentSchoolYear();

    // Si une colonne optionnelle manque, on retente avec toutes les colonnes
    // disponibles au lieu de laisser tout le panneau vide.
    let profilesData = profilesResult.data || [];
    let profilesError = profilesResult.error || null;
    if (profilesError) {
      try {
        // Repli sans signature_url : jamais de base64 dans une liste d'utilisateurs.
        const retry = await supabase.from('profiles').select('id,identifiant,full_name,matricule,telephone,whatsapp,role,emploi,fonction,school_id,ecole_id,ecole_nom,ecoles_encadrees,followed_schools,est_actif,derniere_activite').order('full_name');
        if (!retry.error) { profilesData = retry.data || []; profilesError = null; }
      } catch (_) {}
    }
    let schoolsData = schoolsResult.data || [];
    let schoolsError = schoolsResult.error || null;
    if (schoolsError) {
      try {
        const retry = await supabase.from('schools').select('id,name,directeur_nom,director_name,telephone,phone,directeur_telephone,ceb,code_ecole').order('name');
        if (!retry.error) { schoolsData = retry.data || []; schoolsError = null; }
      } catch (_) {}
    }

    try { await migrateLegacySchoolCodes(supabase, schoolsData); } catch (migErr) { console.warn('Migration codes écoles indisponible :', migErr); }
    profiles = profilesData;
    rawSchools = schoolsData;
    schools = mergeSchoolChoices(schoolsData).filter(school => !school.isFallback);
    classesCount = countOf(classesResult);
    studentsCount = countOf(studentsResult);
    // Fallback : certains RLS refusent head+count mais autorisent la lecture des ids.
    if (!classesCount && classesResult.error) {
      try {
        const r = await supabase.from('classes').select('id');
        if (!r.error) classesCount = (r.data || []).length;
      } catch (_) {}
    }
    if (!studentsCount && studentsResult.error) {
      try {
        const r = await supabase.from('students').select('id');
        if (!r.error) studentsCount = (r.data || []).length;
      } catch (_) {}
    }

    const activeYear = getCurrentSchoolYear();
    state.activeSchoolYear = activeYear;
    const display = container.querySelector('#autoSchoolYearDisplay');
    if (display) display.textContent = activeYear;
    if (schoolYearStatus) { schoolYearStatus.textContent = `Année scolaire en cours : ${activeYear} (15 septembre → 14 septembre).`; schoolYearStatus.style.color = '#15803d'; }

    if (provinceFilter) provinceFilter.value = activeProvinceId;
    fillSchoolFilters();
    fillCebFilter();
    fillSchoolFilter();
    if (adminCartesManager) adminCartesManager.setSchools(visibleCartesSchools());
    renderCartesActivation();
    await rebuildRecapData();
    updateKpis();
    renderAccounts();
    renderSchools();
    renderRecap();
    if (container.querySelector('#panel-cartes')?.classList.contains('active')) loadCartesPanel();

    const errors = [profilesError, schoolsError, classesResult.error && !classesCount ? classesResult.error : null, studentsResult.error && !studentsCount ? studentsResult.error : null].filter(Boolean);
    if (errors.length && accountStatus) {
      accountStatus.textContent = `Chargement partiel : ${errors.map(e => e?.message || String(e)).join(' · ')}`;
      accountStatus.style.color = '#b91c1c';
    }
  }

  userSearch?.addEventListener('input', renderAccounts);
  userRoleFilter?.addEventListener('change', renderAccounts);
  userSchoolFilter?.addEventListener('change', renderAccounts);

  container.querySelector('#accountsRefreshBtn')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = '⏳ Chargement…';
    await loadAdminData();
    button.disabled = false;
    button.textContent = '🔄 Actualiser la liste';
  });

  accountBody.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const row = button.closest('tr');
    if (!row) return;
    const profileId = row.dataset.profileId;
    const action = button.dataset.action;

    if (action === 'save-user') {
      button.disabled = true;
      const role = row.querySelector('[data-user-role]').value;
      const schoolSelect = row.querySelector('[data-user-school]');
      const followedSelect = row.querySelector('[data-user-followed]');
      const request = supabase.rpc('admin_update_profile', {
        p_profile_id: profileId,
        p_role: role,
        p_emploi: row.querySelector('[data-user-employment]').value,
        p_school_id: schoolSelect ? schoolSelect.value || null : null,
        p_followed_schools: followedSelect ? Array.from(followedSelect.selectedOptions).map(option => option.value) : []
      });
      invalidateTable('profiles'); invalidateTable('classes');
      const { error } = await request;
      button.disabled = false;
      if (error) { accountStatus.textContent = `Échec de la mise à jour : ${error.message}`; accountStatus.style.color = '#b91c1c'; return; }
      accountStatus.textContent = 'Profil mis à jour.'; accountStatus.style.color = '#15803d';
      await loadAdminData();
    } else if (action === 'toggle-access') {
      const isDeactivated = row.dataset.deactivated === '1';
      const isActive = row.dataset.estActif === '1' && !isDeactivated;
      const nextActive = isDeactivated || !isActive;
      const name = row.querySelector('strong')?.textContent || profileId;
      if (!nextActive) {
        const confirmed = window.confirm(
          `Désactiver le compte « ${name} » ?\n\n` +
          'Sa classe sera libérée, mais les élèves, les notes et les classes sont strictement conservés. ' +
          'Le compte pourra être réactivé plus tard.'
        );
        if (!confirmed) return;
      }
      button.disabled = true;
      button.textContent = nextActive ? '♻️ Réactivation…' : '🚪 Désactivation…';
      let result;
      try {
        result = nextActive
          ? await reactivateAccount(supabase, profileId, { restoreClass: true })
          : await deactivateAccount(supabase, profileId, { releaseClass: true });
      } catch (error) {
        button.disabled = false;
        button.textContent = nextActive ? '♻️ Réactiver' : '🚪 Désactiver';
        accountStatus.textContent = `Échec de la mise à jour du compte : ${error.message || error}`;
        accountStatus.style.color = '#b91c1c';
        return;
      }
      invalidateTable('profiles'); invalidateTable('classes');
      if (!nextActive && !result.released.ok) {
        const detail = result.released.error && result.released.error.message
          ? ` ${result.released.error.message}`
          : '';
        await loadAdminData();
        accountStatus.textContent = `Compte désactivé, mais la libération de l’affectation n’a pas été confirmée.${detail}`;
        accountStatus.style.color = '#b91c1c';
        return;
      }
      if (result.status && result.status.via === 'local') {
        accountStatus.textContent = '⚠️ Statut enregistré localement : les colonnes de statut ne sont pas disponibles dans la base.';
        accountStatus.style.color = '#b45309';
      }
      const activatedProfile = profiles.find(p => String(p.id) === String(profileId));
      await loadAdminData();
      if (nextActive) {
        try {
          await supabase.from('profiles').update({ annee_scolaire_active: getCurrentSchoolYear() }).eq('id', profileId);
        } catch (_) {}
        const prof = activatedProfile || {};
        const fullName = prof.full_name || name || '';
        const rawPhone = String(prof.whatsapp || prof.telephone || '').replace(/\D/g, '');
        const phone = rawPhone.length === 8 ? '226' + rawPhone : rawPhone;
        const school = schools.find(s => String(s.id) === String(prof.school_id || prof.ecole_id));
        const schoolName = prof.ecole_nom || (school && school.name) || '—';
        const cebName = prof.ceb_nom || prof.ceb || (school && (school.ceb_nom || school.ceb)) || defaultCeb();
        const text = `Bonjour ${fullName}, votre compte sur Éduc' Nakambé (${cebName} — ${schoolName}) est désormais ACTIVÉ ! Vous pouvez vous connecter dès maintenant sur https://app-bagre.vercel.app`;
        const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
        const opened = window.open(url, '_blank');
        if (!opened) window.location.href = url;
      }
      accountStatus.textContent = nextActive
        ? '✅ Compte réactivé. Vous pouvez lui réattribuer une classe.'
        : '🚪 Compte désactivé : affectation libérée, élèves et notes conservés.';
      accountStatus.style.color = nextActive ? '#15803d' : '#b45309';
    } else if (action === 'release-class') {
      const name = row.querySelector('strong')?.textContent || profileId;
      if (!window.confirm(`Libérer / remplacer le titulaire « ${name} » ?\n\nLe compte est détaché de sa classe. Ses signatures passées et les archives des années précédentes sont conservées. Un nouveau titulaire pourra être rattaché à cette classe.`)) return;
      button.disabled = true;
      button.textContent = '🔄 Libération…';
      try {
        const { data: target } = await supabase.from('profiles').select('class_id,classe_id').eq('id', profileId).maybeSingle();
        const classId = target?.class_id || target?.classe_id || '';
        if (classId) {
          await supabase.from('class_teachers').delete().eq('class_id', classId).eq('teacher_id', profileId);
          await supabase.from('classes').update({ titulaire_id: null }).eq('id', classId).eq('titulaire_id', profileId);
        }
        const { error } = await supabase.from('profiles').update({ class_id: null, classe_id: null, classe_nom: null }).eq('id', profileId);
        if (error) throw error;
        invalidateTable('profiles'); invalidateTable('classes'); invalidateTable('class_teachers');
        accountStatus.textContent = `🔄 ${name} est libéré de sa classe. Un nouveau titulaire peut maintenant être rattaché.`;
        accountStatus.style.color = '#15803d';
        await loadAdminData();
      } catch (error) {
        button.disabled = false;
        button.textContent = '🔄 Libérer / Remplacer le titulaire';
        accountStatus.textContent = `Échec de la libération : ${error?.message || error}`;
        accountStatus.style.color = '#b91c1c';
      }
    } else if (action === 'reset-mdp') {
      const newPassword = window.prompt('Nouveau mot de passe pour ce compte (minimum 6 caractères) :');
      if (!newPassword || newPassword.trim().length < 6) { accountStatus.textContent = '❌ Mot de passe trop court (6 caractères minimum).'; accountStatus.style.color = '#b91c1c'; return; }
      button.disabled = true;
      const request = supabase.rpc('admin_reset_password', { target_user_id: profileId, new_password: newPassword.trim() });
      invalidateTable('profiles');
      const { error } = await request;
      button.disabled = false;
      if (error) { accountStatus.textContent = `Échec : ${error.message}`; accountStatus.style.color = '#b91c1c'; return; }
      accountStatus.textContent = '✅ Mot de passe réinitialisé.'; accountStatus.style.color = '#15803d';
    } else if (action === 'delete-user') {
      const name = row.querySelector('strong')?.textContent || profileId;
      if (state.user && String(state.user.id) === String(profileId)) {
        accountStatus.textContent = '❌ Vous ne pouvez pas supprimer votre propre compte.';
        accountStatus.style.color = '#b91c1c';
        return;
      }
      button.disabled = true;
      let hasPedagogicalData = false;
      try {
        const [links, ownedClasses, createdStudents] = await Promise.all([
          supabase.from('class_teachers').select('class_id').eq('teacher_id', profileId),
          supabase.from('classes').select('id').eq('titulaire_id', profileId),
          supabase.from('students').select('id', { count: 'exact', head: true }).eq('created_by', profileId)
        ]);
        hasPedagogicalData =
          (Array.isArray(links.data) && links.data.length > 0) ||
          (Array.isArray(ownedClasses.data) && ownedClasses.data.length > 0) ||
          (typeof createdStudents.count === 'number' && createdStudents.count > 0);
      } catch (dependencyError) {
        console.warn('Vérification des dépendances impossible :', dependencyError);
      }
      if (hasPedagogicalData) {
        button.disabled = false;
        accountStatus.textContent = '❌ Suppression refusée : ce compte est rattaché à une classe, des élèves ou des notes. Utilisez « 🚪 Désactiver » : les données sont conservées.';
        accountStatus.style.color = '#b91c1c';
        return;
      }
      if (!window.confirm(`Supprimer définitivement le compte de test « ${name} » ? Cette action est réservée aux comptes vides et irréversible.`)) {
        button.disabled = false;
        return;
      }
      const request = supabase.rpc('admin_delete_user', { target_user_id: profileId });
      invalidateTable('profiles'); invalidateTable('classes');
      const { error } = await request;
      if (error) { button.disabled = false; accountStatus.textContent = `Échec de la suppression : ${error.message}`; accountStatus.style.color = '#b91c1c'; return; }
      profiles = profiles.filter(p => String(p.id) !== String(profileId));
      updateKpis(); renderAccounts();
      accountStatus.textContent = 'Compte de test supprimé.'; accountStatus.style.color = '#15803d';
    }
  });

  // School year
  function syncSchoolYearCustom() {
    const isCustom = schoolYearSelect && schoolYearSelect.value === '__custom__';
    if (schoolYearCustom) { schoolYearCustom.style.display = isCustom ? '' : 'none'; schoolYearCustom.required = !!isCustom; }
  }
  schoolYearSelect?.addEventListener('change', syncSchoolYearCustom);
  syncSchoolYearCustom();

  async function saveActiveSchoolYear() {
    const year = schoolYearSelect && schoolYearSelect.value === '__custom__' ? (schoolYearCustom?.value.trim() || '') : (schoolYearSelect?.value || '');
    if (!/^\d{4}-\d{4}$/.test(year)) { schoolYearStatus.textContent = 'Format attendu : AAAA-AAAA (ex. 2026-2027).'; schoolYearStatus.style.color = '#b91c1c'; return; }
    if (parseInt(year.slice(0, 4), 10) < 2026) { schoolYearStatus.textContent = 'Les années antérieures à 2026-2027 ne sont plus proposées.'; schoolYearStatus.style.color = '#b91c1c'; return; }
    schoolYearSave.disabled = true;
    const request = supabase.rpc('admin_set_school_year', { p_year: year });
    invalidateTable('annees_scolaires');
    const { data, error } = await request;
    if (error) { schoolYearStatus.textContent = `Échec : ${error.message}`; schoolYearStatus.style.color = '#b91c1c'; schoolYearSave.disabled = false; return; }
    const activeYear = data || year;
    state.activeSchoolYear = activeYear;
    try { localStorage.setItem('educ_ceb_active_school_year', activeYear); } catch {}
    try { await supabase.from('annees_scolaires').upsert({ year: activeYear, is_active: true }, { onConflict: 'year' }); } catch {}
    schoolYearStatus.textContent = `Année active : ${activeYear}`; schoolYearStatus.style.color = '#15803d';
    schoolYearSave.disabled = false;
    if (schoolYearSelect) {
      const exists = Array.from(schoolYearSelect.options).some(option => option.value === activeYear);
      if (!exists && parseInt(String(activeYear).slice(0, 4), 10) >= 2026) { const opt = document.createElement('option'); opt.value = activeYear; opt.textContent = activeYear; schoolYearSelect.insertBefore(opt, schoolYearSelect.querySelector('option[value="__custom__"]')); }
      schoolYearSelect.value = activeYear; syncSchoolYearCustom();
    }
    updateKpis();
  }
  schoolYearSave?.addEventListener('click', saveActiveSchoolYear);

  /* ------------------------------------------------------------------
   * Suivi des notes saisies (par école et par classe)
   * Comptage léger : seules les colonnes d'identification sont lues, jamais
   * le détail complet des notes.
   * ------------------------------------------------------------------ */
  const notesYearSelect = container.querySelector('#notesYearSelect');
  const notesTermSelect = container.querySelector('#notesTermSelect');
  const notesLevelFilter = container.querySelector('#notesLevelFilter');
  const notesStatus = container.querySelector('#notesStatus');
  const notesKpi = container.querySelector('#notesKpi');
  const notesSchoolsBody = container.querySelector('#notesSchoolsBody');
  const NOTES_LEVELS = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];
  let notesSummary = [];
  let notesLoaded = false;
  let notesLoading = false;
  const notesExpanded = new Set();

  function notesYear() {
    return notesYearSelect?.value || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR;
  }

  function notesTerm() {
    return parseInt(notesTermSelect?.value || '1', 10) || 1;
  }

  function notesTermLabel() {
    return `T${notesTerm()}`;
  }

  function fillNotesYears() {
    if (!notesYearSelect) return;
    const current = notesYearSelect.value || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR;
    const years = schoolYearChoices(current, []);
    notesYearSelect.innerHTML = years.map(year => `<option value="${esc(year)}">${esc(year)}</option>`).join('');
    notesYearSelect.value = years.includes(current) ? current : (years[0] || current);
  }

  /** Statuts qui sortent un élève de l'effectif actif. */
  function isInactiveRoster(status) {
    const raw = String(status || '').trim();
    if (!raw) return false;
    if (raw.toUpperCase() === 'A') return true;
    return /abandon|d[ée]c[ée]d|dece|deces|transf|archiv/i.test(raw);
  }

  async function adminRows(table, columns, fallback = '*') {
    let result = await supabase.from(table).select(columns);
    if (result.error && fallback) result = await supabase.from(table).select(fallback);
    if (result.error) throw result.error;
    return result.data || [];
  }

  /** Notes du trimestre, paginées, sans colonne de note détaillée si absente. */
  async function fetchNotesForTerm(term) {
    const columnSets = ['id,classe_id,eleve_id,note', 'id,classe_id,eleve_id', 'id,classe_id'];
    const pageSize = 1000;
    for (const columns of columnSets) {
      for (const termFilter of [term, null]) {
        try {
          const rows = [];
          for (let page = 0; page < 50; page++) {
            let query = supabase.from('notes').select(columns);
            if (termFilter != null) query = query.eq('trimestre', termFilter);
            const { data, error } = await query.order('id').range(page * pageSize, page * pageSize + pageSize - 1);
            if (error) throw error;
            const batch = Array.isArray(data) ? data : [];
            rows.push(...batch);
            if (batch.length < pageSize) break;
          }
          return { rows, hasValue: columns.includes('note') };
        } catch (_) {
          if (termFilter == null) break;
        }
      }
    }
    return { rows: [], hasValue: false };
  }

  async function loadNotesMonitoring() {
    if (notesLoading) return;
    notesLoading = true;
    if (notesStatus) { notesStatus.textContent = 'Comptage des notes en cours…'; notesStatus.style.color = ''; }
    try {
      const year = notesYear();
      const [classesRaw, studentsRaw, subjectsRaw] = await Promise.all([
        adminRows('classes', 'id,name,level,niveau,school_id,ecole_id,year'),
        adminRows('students', 'id,class_id,classe_id,school_id,status,statut'),
        adminRows('matieres', 'id,class_id')
      ]);

      const classYear = cls => String(cls.year || cls.annee_scolaire || '').trim();
      const yearClasses = classesRaw.filter(cls => !classYear(cls) || classYear(cls) === year);
      const classes = yearClasses.length ? yearClasses : classesRaw;
      const classById = new Map(classes.map(cls => [String(cls.id), cls]));

      const studentClass = new Map();
      studentsRaw.forEach(student => {
        const classId = String(student.class_id || student.classe_id || '');
        if (classId) studentClass.set(String(student.id), classId);
      });

      const studentsByClass = new Map();
      studentsRaw.forEach(student => {
        if (isInactiveRoster(student.status ?? student.statut)) return;
        const classId = studentClass.get(String(student.id));
        if (!classId || !classById.has(classId)) return;
        studentsByClass.set(classId, (studentsByClass.get(classId) || 0) + 1);
      });

      const subjectsByClass = new Map();
      subjectsRaw.forEach(subject => {
        const classId = String(subject.class_id || '');
        if (!classId) return;
        subjectsByClass.set(classId, (subjectsByClass.get(classId) || 0) + 1);
      });

      const { rows: notesRaw, hasValue } = await fetchNotesForTerm(notesTerm());
      const notesByClass = new Map();
      notesRaw.forEach(row => {
        if (hasValue && (row.note === null || row.note === undefined || row.note === '')) return;
        const classId = String(row.classe_id || '')
          || studentClass.get(String(row.eleve_id || row.student_id || ''))
          || '';
        if (!classId || !classById.has(classId)) return;
        notesByClass.set(classId, (notesByClass.get(classId) || 0) + 1);
      });

      const schoolNames = new Map();
      [...(rawSchools || []), ...(schools || [])].forEach(school => {
        const label = resolveOfficialSchoolName(school.name) || school.name || 'École';
        schoolNames.set(String(school.id), label);
      });
      const schoolOrder = new Map((schools || []).map((school, index) => [String(school.id), index]));
      const summaryMap = new Map();
      classes.forEach(cls => {
        const classId = String(cls.id);
        const schoolId = String(cls.school_id || cls.ecole_id || '');
        const schoolKey = schoolId || 'sans-ecole';
        if (!summaryMap.has(schoolKey)) {
          summaryMap.set(schoolKey, {
            id: schoolKey,
            name: schoolNames.get(schoolId) || (schoolId ? 'École non nommée' : 'Sans école'),
            classes: []
          });
        }
        const students = studentsByClass.get(classId) || 0;
        const notes = notesByClass.get(classId) || 0;
        const expected = students * (subjectsByClass.get(classId) || 0);
        const clsLevel = String(cls?.level || cls?.niveau || cls?.name || '').toUpperCase().match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/)?.[1] || '';
        summaryMap.get(schoolKey).classes.push({
          id: classId,
          name: String(cls.name || '').trim() || clsLevel || 'Classe',
          level: clsLevel,
          students,
          notes,
          expected,
          rate: expected > 0 ? Math.max(0, Math.min(100, Math.round((notes / expected) * 100))) : 0
        });
      });

      notesSummary = Array.from(summaryMap.values()).map(school => {
        school.classes.sort((a, b) =>
          (NOTES_LEVELS.indexOf(a.level) - NOTES_LEVELS.indexOf(b.level))
          || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
        const students = school.classes.reduce((sum, item) => sum + item.students, 0);
        const notes = school.classes.reduce((sum, item) => sum + item.notes, 0);
        const expected = school.classes.reduce((sum, item) => sum + item.expected, 0);
        return {
          ...school,
          classesCount: school.classes.length,
          students,
          notes,
          expected,
          rate: expected > 0 ? Math.max(0, Math.min(100, Math.round((notes / expected) * 100))) : 0
        };
      }).sort((a, b) =>
        ((schoolOrder.get(a.id) ?? 999) - (schoolOrder.get(b.id) ?? 999))
        || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));

      notesLoaded = true;
      renderNotesMonitoring();
      if (notesStatus) {
        const classCount = notesSummary.reduce((sum, school) => sum + school.classesCount, 0);
        notesStatus.textContent = `Année ${year} — ${notesTermLabel()} : ${classCount} classe(s) et ${notesSummary.length} école(s) comptées.`;
        notesStatus.style.color = '#15803d';
      }
    } catch (error) {
      notesSummary = [];
      renderNotesMonitoring();
      if (notesStatus) {
        notesStatus.textContent = `Chargement impossible : ${error?.message || error}`;
        notesStatus.style.color = '#b91c1c';
      }
    } finally {
      notesLoading = false;
    }
  }

  function notesRateBar(rate) {
    const color = rate >= 80 ? '#16a34a' : rate >= 50 ? '#f59e0b' : '#dc2626';
    const textColor = rate >= 80 ? '#15803d' : rate >= 50 ? '#b45309' : '#b91c1c';
    const bg = rate >= 80 ? '#ecfdf5' : rate >= 50 ? '#fffbeb' : '#fff1f2';
    return `<div style="display:flex;align-items:center;gap:8px">`
      + `<div style="flex:1;max-width:130px;height:8px;border-radius:999px;background:#e2e8f0;overflow:hidden"><div style="width:${rate}%;height:100%;background:${color}"></div></div>`
      + `<span style="display:inline-block;min-width:48px;text-align:center;padding:2px 8px;border-radius:999px;background:${bg};color:${textColor};font-weight:800">${rate}%</span>`
      + `</div>`;
  }

  /** Applique le filtre de niveau (CP1 → CM2) sur la synthèse chargée. */
  function filteredNotesSummary() {
    const level = notesLevelFilter?.value || '';
    return notesSummary.map(school => {
      const classes = level ? school.classes.filter(item => item.level === level) : school.classes;
      const students = classes.reduce((sum, item) => sum + item.students, 0);
      const notes = classes.reduce((sum, item) => sum + item.notes, 0);
      const expected = classes.reduce((sum, item) => sum + item.expected, 0);
      return {
        ...school,
        classes,
        classesCount: classes.length,
        students,
        notes,
        expected,
        rate: expected > 0 ? Math.max(0, Math.min(100, Math.round((notes / expected) * 100))) : 0
      };
    }).filter(school => !level || school.classes.length);
  }

  function renderNotesMonitoring() {
    if (!notesKpi || !notesSchoolsBody) return;
    const list = filteredNotesSummary();
    const totalNotes = list.reduce((sum, school) => sum + school.notes, 0);
    const totalClasses = list.reduce((sum, school) => sum + school.classesCount, 0);
    const totalStudents = list.reduce((sum, school) => sum + school.students, 0);
    notesKpi.innerHTML = `
      <div class="admin-kpi" style="max-width:440px">
        <div class="kpi-label">Total de notes enregistrées</div>
        <div class="kpi-value">${totalNotes.toLocaleString('fr-FR')}</div>
        <div class="kpi-sub">${esc(notesYear())} · ${notesTermLabel()} · ${list.length} école(s) · ${totalClasses} classe(s) · ${totalStudents.toLocaleString('fr-FR')} élève(s)</div>
      </div>`;
    if (!list.length) {
      notesSchoolsBody.innerHTML = '<tr><td colspan="5">Aucune classe ou aucune note pour ce filtre.</td></tr>';
      return;
    }
    notesSchoolsBody.innerHTML = list.map(school => {
      const open = notesExpanded.has(school.id);
      const detail = open ? school.classes.map(item => `
        <tr style="background:#f8fafc">
          <td style="padding-left:28px">↳ ${esc(item.name)}${item.level ? ` <small style="color:#64748b">(${esc(item.level)})</small>` : ''}</td>
          <td>—</td>
          <td>${item.students}</td>
          <td><strong>${item.notes}</strong></td>
          <td>${notesRateBar(item.rate)}</td>
        </tr>`).join('') : '';
      return `
        <tr data-notes-school="${esc(school.id)}" style="cursor:pointer">
          <td><strong>${open ? '▾' : '▸'} ${esc(school.name)}</strong></td>
          <td>${school.classesCount}</td>
          <td>${school.students}</td>
          <td><strong>${school.notes}</strong></td>
          <td>${notesRateBar(school.rate)}</td>
        </tr>${detail}`;
    }).join('');
  }

  function buildNotesSheetHTML() {
    const list = filteredNotesSummary();
    const totalNotes = list.reduce((sum, school) => sum + school.notes, 0);
    const schoolRows = list.map(school => `
      <tr>
        <td style="border:1px solid #333;padding:4px">${esc(school.name)}</td>
        <td style="border:1px solid #333;padding:4px;text-align:center">${school.classesCount}</td>
        <td style="border:1px solid #333;padding:4px;text-align:center">${school.students}</td>
        <td style="border:1px solid #333;padding:4px;text-align:center">${school.notes}</td>
        <td style="border:1px solid #333;padding:4px;text-align:center">${school.rate}%</td>
      </tr>`).join('');
    const classRows = list.flatMap(school => school.classes.map(item => `
      <tr>
        <td style="border:1px solid #333;padding:3px">${esc(school.name)}</td>
        <td style="border:1px solid #333;padding:3px">${esc(item.name)}</td>
        <td style="border:1px solid #333;padding:3px;text-align:center">${esc(item.level || '—')}</td>
        <td style="border:1px solid #333;padding:3px;text-align:center">${item.students}</td>
        <td style="border:1px solid #333;padding:3px;text-align:center">${item.notes}</td>
        <td style="border:1px solid #333;padding:3px;text-align:center">${item.rate}%</td>
      </tr>`)).join('');
    return `
      <div class="portrait-sheet" style="padding:14px;background:#fff;color:#111;font-family:Arial,sans-serif">
        <h2 style="margin:0 0 4px;font-size:16px;text-align:center">Suivi des notes saisies (Par École &amp; Classe)</h2>
        <p style="margin:0 0 10px;text-align:center;font-size:12px">Année scolaire ${esc(notesYear())} — ${notesTermLabel()} — CEB</p>
        <p style="margin:0 0 10px;font-size:12px"><strong>Total de notes enregistrées : ${totalNotes.toLocaleString('fr-FR')}</strong></p>
        <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:14px">
          <thead><tr>${['École', 'Classes actives', 'Effectif total élèves', 'Notes saisies', 'Taux de complétion']
            .map(label => `<th style="border:1px solid #333;padding:4px;background:#ecfdf5">${label}</th>`).join('')}</tr></thead>
          <tbody>${schoolRows || '<tr><td colspan="5" style="border:1px solid #333;padding:4px">Aucune donnée</td></tr>'}</tbody>
        </table>
        <h3 style="font-size:13px;margin:0 0 6px">Détail par classe</h3>
        <table style="width:100%;border-collapse:collapse;font-size:10px">
          <thead><tr>${['École', 'Classe', 'Niveau', 'Effectif', 'Notes saisies', 'Taux']
            .map(label => `<th style="border:1px solid #333;padding:3px;background:#eff6ff">${label}</th>`).join('')}</tr></thead>
          <tbody>${classRows || '<tr><td colspan="6" style="border:1px solid #333;padding:3px">Aucune donnée</td></tr>'}</tbody>
        </table>
      </div>`;
  }

  notesSchoolsBody?.addEventListener('click', event => {
    const row = event.target.closest('[data-notes-school]');
    if (!row) return;
    const id = row.dataset.notesSchool || '';
    if (notesExpanded.has(id)) notesExpanded.delete(id);
    else notesExpanded.add(id);
    renderNotesMonitoring();
  });

  notesYearSelect?.addEventListener('change', () => { notesExpanded.clear(); loadNotesMonitoring(); });
  notesTermSelect?.addEventListener('change', () => { notesExpanded.clear(); loadNotesMonitoring(); });
  notesLevelFilter?.addEventListener('change', () => { notesExpanded.clear(); renderNotesMonitoring(); });
  container.querySelector('#notesRefreshBtn')?.addEventListener('click', () => loadNotesMonitoring());

  container.querySelector('#notesXlsxBtn')?.addEventListener('click', () => {
    const list = filteredNotesSummary();
    const schoolRows = [['École', 'Classes actives', 'Effectif total élèves', 'Notes saisies', 'Taux de complétion (%)']]
      .concat(list.map(school => [school.name, school.classesCount, school.students, school.notes, school.rate]));
    const classRows = [['École', 'Classe', 'Niveau', 'Effectif', 'Notes saisies', 'Taux de complétion (%)']]
      .concat(list.flatMap(school => school.classes.map(item => [school.name, item.name, item.level || '', item.students, item.notes, item.rate])));
    downloadXLSX(`suivi_notes_${notesYear()}_${notesTermLabel()}.xlsx`, [
      { name: 'Synthese ecoles', rows: schoolRows },
      { name: 'Detail classes', rows: classRows }
    ]);
  });

  container.querySelector('#notesPdfBtn')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Génération du PDF…';
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:900px;background:#fff';
    host.innerHTML = buildNotesSheetHTML();
    document.body.appendChild(host);
    try {
      await exportPDF(host.firstElementChild, `suivi_notes_${notesYear()}_${notesTermLabel()}.pdf`, { orientation: 'portrait' });
    } catch (error) {
      if (notesStatus) {
        notesStatus.textContent = `Export PDF impossible : ${error?.message || error}`;
        notesStatus.style.color = '#b91c1c';
      }
    } finally {
      host.remove();
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  fillNotesYears();

  // Filtres Province / CEB / École
  if (provinceFilter) {
    provinceFilter.value = activeProvinceId;
    provinceFilter.addEventListener('change', async () => {
      const next = provinceFilter.value;
      activeProvinceId = next;
      const prov = switchProvince(next);
      supabase = currentSupabase;
      if (cebFilter) cebFilter.value = '';
      if (schoolFilter) schoolFilter.value = '';
      fillCebFilter();
      fillSchoolFilter();
      if (adminFilterStatus) {
        if (!isProvinceConnected(next)) {
          adminFilterStatus.textContent = `Aucune base connectée pour ${prov.label} pour le moment`;
          adminFilterStatus.style.color = '#b45309';
        } else {
          adminFilterStatus.textContent = `Province : ${prov.label}`;
          adminFilterStatus.style.color = '#15803d';
        }
      }
      await loadAdminData();
    });
  }
  cebFilter?.addEventListener('change', () => {
    if (schoolFilter) schoolFilter.value = '';
    refreshAdminFilterView();
  });
  schoolFilter?.addEventListener('change', () => {
    refreshAdminFilterView();
  });

  recapCebBody?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-recap-ceb]');
    if (!btn) return;
    const ceb = btn.dataset.recapCeb;
    if (cebFilter) cebFilter.value = ceb;
    if (schoolFilter) schoolFilter.value = '';
    refreshAdminFilterView();
  });
  recapSchoolsBody?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-recap-school]');
    if (!btn) return;
    const schoolId = btn.dataset.recapSchool;
    const ceb = btn.dataset.recapSchoolCeb;
    if (cebFilter) cebFilter.value = ceb || '';
    if (schoolFilter) schoolFilter.value = schoolId || '';
    refreshAdminFilterView();
  });
  container.querySelectorAll('[data-admin-open-cartes]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const schoolId = btn.dataset.adminOpenCartes;
      if (!schoolId) return;
      // Sélectionne l'onglet Cartes et charge les cartes de l'école.
      carteSchoolId = schoolId;
      const tab = container.querySelector('.admin-tabs [data-admin-tab="cartes"]') || container.querySelector('[data-admin-tab="cartes"]');
      if (tab) tab.click();
      await loadCartesPanel();
      if (adminCartesManager) await adminCartesManager.setSchool(schoolId);
    });
  });

  // Settings (local)
  const regCodeInput = container.querySelector('#settingRegCode');
  const bgInput = container.querySelector('#settingBg');
  const themeInput = container.querySelector('#settingTheme');
  const settingsStatus = container.querySelector('#settingsStatus');
  const codeStatus = container.querySelector('#codeStatus');
  if (regCodeInput) { try { regCodeInput.value = localStorage.getItem('educ_ceb_registration_code') || localStorage.getItem('educ_ceb_access_code') || ''; } catch {} }
  try { bgInput.value = localStorage.getItem('educ_ceb_bg_image') || ''; } catch {}
  try { themeInput.value = localStorage.getItem('educ_ceb_theme') || 'light'; } catch {}
  container.querySelector('#saveRegCodeBtn')?.addEventListener('click', () => {
    try { localStorage.setItem('educ_ceb_registration_code', regCodeInput.value.trim()); localStorage.setItem('educ_ceb_access_code', regCodeInput.value.trim()); } catch {}
    if (codeStatus) { codeStatus.textContent = 'Code d’accès inscription enregistré localement.'; codeStatus.style.color = '#15803d'; }
  });
  container.querySelector('#saveThemeBtn')?.addEventListener('click', () => {
    try { localStorage.setItem('educ_ceb_bg_image', bgInput.value.trim()); localStorage.setItem('educ_ceb_theme', themeInput.value); } catch {}
    const bg = bgInput.value.trim();
    document.body.style.backgroundImage = bg ? `url("${bg}")` : '';
    document.body.style.backgroundSize = bg ? 'cover' : '';
    settingsStatus.textContent = 'Paramètres d’arrière-plan/thème appliqués.'; settingsStatus.style.color = '#15803d';
  });

  window.__bagreAdminContext = {
    isActive: () => !!container && document.body.contains(container),
    refresh: async () => {
      await loadAdminData();
      if (container.querySelector('#panel-notes')?.classList.contains('active')) {
        try { await loadNotesMonitoring(); } catch (e) { /* ignore */ }
      }
      if (container.querySelector('#panel-cartes')?.classList.contains('active')) {
        try { await loadCartesPanel(); } catch (e) { /* ignore */ }
      }
    },
    openTab: async (key) => {
      activateAdminTab(key);
      return true;
    },
    getProfiles: () => profiles.slice(),
    getSchools: () => schools.slice()
  };

  loadAdminData();
}
