import { getEmploymentOptions } from '../utils/agents.js';
import { esc } from '../utils/format.js';
import { mergeSchoolChoices, normalizeLegacySchools, resolveOfficialSchoolName, isOfficialSchoolName, resolveSchoolLabel } from '../utils/schools.js';
import { DEFAULT_ACTIVE_SCHOOL_YEAR, fetchActiveSchoolYear, loadSchoolYearLocks, nextSchoolYear, schoolYearChoices, setSchoolYearLock } from '../utils/school-year.js';
import { clearCacheByPrefix, invalidateTable } from '../utils/fastCache.js';
import { deactivateAccount, isAccountDeactivated, reactivateAccount, setProfileAccountActive } from '../utils/account-status.js';
import { loadFinAnneeState, getStudentDecision, nextClassLevel, buildNextClassName, classDivisionSuffix, computeStudentScolarite, baseScolariteYearsForLevel } from '../utils/fin-annee.js';
import { rolloverStudents } from '../utils/rollover.js';
import { exportCartesScolairesPDF, loadCartesScolairesData, renderCartesScolairesHTML } from '../utils/carte-scolaire.js';
import { downloadXLSX, exportPDF } from '../utils/export.js';
import { PROVINCES, getProvince } from '../config/nakambeRegistry.js';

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
import { switchProvince, getActiveProvinceId, supabase as liveSupabase } from '../supabaseClient.js';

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
            <button type="button" class="admin-tab btn-3d" data-admin-tab="schools">🏫 Écoles de la CEB</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="notes">📈 Suivi des notes saisies</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="code">🔐 Code de la CEB</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="cartes">🪪 Cartes d'Identité Scolaires (CM2)</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="recap">🗂️ Suivi par CEB & École</button>
            <button type="button" class="admin-tab btn-3d" data-admin-tab="settings">⚙️ Paramètres de la plateforme</button>
          </div>

          <section class="admin-panel active" id="panel-year">
            <div class="admin-card">
              <h2>📅 Gestion de l’année scolaire</h2>
              <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
                <div class="form-group" style="margin:0;min-width:240px">
                  <label for="schoolYearSelect">Année scolaire</label>
                  <select id="schoolYearSelect">
                    <option value="2026-2027">2026-2027</option>
                    <option value="2027-2028">2027-2028</option>
                    <option value="2028-2029">2028-2029</option>
                    <option value="2029-2030">2029-2030</option>
                    <option value="__custom__">Autre / Saisir une nouvelle année...</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;min-width:220px">
                  <label for="schoolYearCustom">Nouvelle année (AAAA-AAAA)</label>
                  <input id="schoolYearCustom" type="text" inputmode="numeric" placeholder="Ex: 2027-2028">
                </div>
                <button type="button" class="btn btn-3d" id="schoolYearSave">💾 Enregistrer et activer l'année</button>
              </div>
              <p id="schoolYearStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
            </div>

            <div class="admin-card" style="margin-top:16px">
              <h2>🔐 Verrouillage des années scolaires</h2>
              <p class="admin-muted">Une année verrouillée reste consultable et exportable (bulletins, synthèses, tableaux synoptiques). Les notes, les élèves et les présences ne peuvent plus être modifiés jusqu’au déverrouillage par l’Administrateur.</p>
              <div id="schoolYearLocks" style="display:flex;flex-direction:column;gap:8px"></div>
              <p id="schoolYearLockStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
            </div>

            <div class="admin-card" style="margin-top:16px">
              <h2>🎓 Reporter automatiquement les élèves</h2>
              <p class="admin-muted">Lit la Proposition de fin d’année validée. Les élèves <strong>Passe</strong> rejoignent la classe supérieure avec le statut <strong>N</strong> (Nouveau). Les <strong>Redouble</strong> restent au même niveau avec le statut <strong>R</strong> (Redoublant). Les CM2 admis au CEPD et les Abandon / Transféré / Décédé ne sont pas réinscrits. Les anciens dossiers restent intacts.</p>
              <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
                <div class="form-group" style="margin:0;min-width:190px"><label for="rolloverFromYear">Année de départ</label><select id="rolloverFromYear"></select></div>
                <div class="form-group" style="margin:0;min-width:190px"><label for="rolloverToYear">Nouvelle année</label><select id="rolloverToYear"></select></div>
                <button type="button" class="btn btn-3d" id="rolloverRunBtn">🎓 Reporter automatiquement les élèves (Passants + Redoublants)</button>
              </div>
              <p id="rolloverStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
              <div id="rolloverSummary"></div>
            </div>

            <div class="admin-card admin-danger" style="margin-top:16px">
              <h2>🔒 Clôturer l’année scolaire</h2>
              <div style="display:flex;flex-direction:column;gap:2px">
                <button type="button" class="btn btn-3d" id="closureOpenBtn" style="background:#b91c1c;color:#fff">🔒 Clôturer l'année scolaire</button>
              </div>
              <p id="closureStatus" role="status" aria-live="polite" style="margin-top:10px"></p>
              <div id="closureSummary" style="margin-top:10px"></div>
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

          <section class="admin-panel" id="panel-schools">
            <div class="admin-card">
              <h2>🏫 Écoles de la CEB</h2>
              <form id="schoolForm" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;align-items:end;margin-bottom:14px">
                <input type="hidden" id="schoolId">
                <div class="form-group" style="margin:0"><label for="schoolName">Nom de l’école</label><input id="schoolName" required placeholder='Ex: Bagré Périmètre "A"'></div>
                <div class="form-group" style="margin:0"><label for="schoolDirector">Directeur (contact)</label><input id="schoolDirector" placeholder="Nom du directeur"></div>
                <div class="form-group" style="margin:0"><label for="schoolPhone">Téléphone</label><input id="schoolPhone" placeholder="Téléphone"></div>
                <div style="display:flex;gap:8px"><button type="submit" class="btn btn-3d" id="schoolSaveBtn">💾 Enregistrer</button><button type="button" class="btn secondary btn-3d" id="schoolResetBtn">Annuler</button></div>
              </form>
              <p id="schoolsStatus" role="status" aria-live="polite" class="admin-muted"></p>
              <div class="table-wrap"><table class="admin-table"><thead><tr><th>École</th><th>Directeur</th><th>Contact</th><th>Actions</th></tr></thead><tbody id="schoolsBody"></tbody></table></div>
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
          <section class="admin-panel" id="panel-code">
            <div class="admin-card">
              <h2>🔐 Code de la CEB</h2>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
                <div class="admin-card" style="background:#f8fafc">
                  <h3 style="margin-top:0">Code d’accès inscription</h3>
                  <div class="form-group"><label for="settingRegCode">Code</label><input id="settingRegCode" placeholder="Code d'accès"></div>
                  <button type="button" class="btn btn-3d" id="saveRegCodeBtn">💾 Enregistrer le code</button>
                  <p id="codeStatus" role="status" aria-live="polite" class="admin-muted" style="margin-top:10px"></p>
                </div>
              </div>
            </div>
          </section>

          <section class="admin-panel" id="panel-cartes">
            <div class="admin-card">
              <h2>🪪 Cartes d'Identité Scolaires — CM2</h2>
              <p class="admin-muted">Feuille recto 85,6 × 54 mm, 8 cartes par page A4 avec traits de coupe pour plastification. Réservé à l'Administrateur Principal.</p>
              <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px">
                <div class="form-group" style="margin:0;min-width:260px"><label for="carteSchoolFilter">École</label><select id="carteSchoolFilter"></select></div>
                <button type="button" class="btn secondary btn-3d" id="cartesRefreshBtn">🔄 Actualiser</button>
                <button type="button" class="btn btn-3d" id="cartesPdfBtn">📄 Exporter les Cartes en PDF (8 / page A4)</button>
              </div>
              <p id="cartesStatus" role="status" aria-live="polite" class="admin-muted"></p>
              <div id="cartesSheetHost"></div>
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

      <div class="admin-modal-backdrop" id="closureModal" aria-hidden="true">
        <div class="admin-modal" role="dialog" aria-modal="true" aria-labelledby="closureModalTitle">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
            <h3 id="closureModalTitle" style="margin:0;color:#991b1b">Confirmer la clôture de l’année scolaire</h3>
            <button type="button" class="btn secondary btn-3d" id="closureModalX" aria-label="Fermer" style="padding:4px 10px">✕ Fermer</button>
          </div>
          <p style="color:#475569">Cette action applique la transition de fin d’année : nettoyage des données opérationnelles (notes, présences, arrêts, PAI, examens blancs) puis promotion/redoublement automatique des élèves. <strong>Les élèves, classes, écoles, comptes utilisateurs, identifiants/mots de passe, rôles, signatures bleues, cachets numériques et paramètres plateforme seront strictement conservés.</strong></p>
          <p style="color:#475569">Tapez <strong>CLOTURER</strong> pour confirmer.</p>
          <input id="closureConfirmInput" type="text" placeholder="CLOTURER" autocomplete="off" style="width:100%;margin-bottom:12px">
          <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
            <button type="button" class="btn secondary btn-3d" id="closureCancelBtn">Annuler</button>
            <button type="button" class="btn btn-3d" id="closureConfirmBtn" style="background:#b91c1c;color:#fff">Confirmer la clôture</button>
          </div>
          <p id="closureModalStatus" role="status" aria-live="polite" style="margin-top:10px;color:#b91c1c"></p>
        </div>
      </div>
    </div>`;
}

export function setupAdminPrincipal(container, state, render, initialSupabase) {
  if (!isAdminPrincipal(state)) return;
  let supabase = initialSupabase;
  let activeProvinceId = getActiveProvinceId();
  const defaultCeb = () => getProvince(activeProvinceId).defaultCeb || 'CEB de Bagré';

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
  let profiles = [];
  let classesCount = 0;
  let studentsCount = 0;
  let carteSchoolId = '';
  let cartesSheetHTML = '';
  let provinceFilter = container.querySelector('#adminProvinceFilter');
  let cebFilter = container.querySelector('#adminCebFilter');
  let schoolFilter = container.querySelector('#adminSchoolFilter');
  let adminFilterStatus = container.querySelector('#adminFilterStatus');
  let adminProvinceBanner = container.querySelector('#adminProvinceBanner');
  let adminPendingBanner = container.querySelector('#adminPendingBanner');
  function isProvinceConnected(id) { return !!getProvince(id).usesOwnDatabase; }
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

  const adminTabKeys = ['year', 'users', 'schools', 'notes', 'code', 'cartes', 'settings', 'recap'];
  function activateAdminTab(rawKey) {
    const key = adminTabKeys.includes(rawKey) ? rawKey : 'year';
    container.querySelectorAll('[data-admin-tab]').forEach(b => {
      const active = b.dataset.adminTab === key;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    container.querySelectorAll('.admin-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + key));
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
        <td><button type="button" class="btn secondary btn-3d" data-recap-school="${esc(r.schoolId)}" data-recap-school-ceb="${esc(r.ceb)}">Filtrer</button></td>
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

  /* Cartes d'identité CM2 — module visible uniquement dans cet espace Admin Principal. */
  const carteSchoolSelect = container.querySelector('#carteSchoolFilter');
  const cartesSheetHost = container.querySelector('#cartesSheetHost');
  const cartesStatus = container.querySelector('#cartesStatus');

  function fillCartesSchools() {
    if (!carteSchoolSelect) return;
    const options = schools.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));
    if (!options.some(school => String(school.id) === String(carteSchoolId))) {
      carteSchoolId = options.length ? options[0].id : '';
    }
    carteSchoolSelect.innerHTML = options.length
      ? options.map(school => `<option value="${esc(school.id)}"${String(school.id) === String(carteSchoolId) ? ' selected' : ''}>${esc(school.name || '')}</option>`).join('')
      : '<option value="">Aucune école</option>';
    if (carteSchoolId) carteSchoolSelect.value = carteSchoolId;
  }

  async function loadCartesPanel() {
    if (!cartesSheetHost) return;
    fillCartesSchools();
    if (!carteSchoolId) {
      cartesSheetHTML = '';
      cartesSheetHost.innerHTML = '<div class="empty">Aucune école disponible.</div>';
      return;
    }
    if (cartesStatus) { cartesStatus.textContent = 'Chargement des cartes CM2…'; cartesStatus.style.color = ''; }
    try {
      const data = await loadCartesScolairesData(supabase, {
        schoolId: carteSchoolId,
        year: state.activeSchoolYear || ''
      });
      cartesSheetHTML = renderCartesScolairesHTML({
        students: data.students,
        schoolName: data.schoolName,
        schoolYear: state.activeSchoolYear || data.year,
        stampHTML: data.stampHTML,
        signatureUrl: data.signatureUrl,
        directorTitle: data.directorTitle
      });
      cartesSheetHost.innerHTML = cartesSheetHTML;
      if (cartesStatus) {
        cartesStatus.textContent = `${data.students.length} élève(s) CM2 — ${data.schoolName || 'école'} — ${state.activeSchoolYear || data.year || ''}`;
        cartesStatus.style.color = '#475569';
      }
    } catch (error) {
      cartesSheetHTML = '';
      cartesSheetHost.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger les cartes : ${esc(error?.message || error)}</div>`;
      if (cartesStatus) { cartesStatus.textContent = 'Échec du chargement.'; cartesStatus.style.color = '#b91c1c'; }
    }
  }

  carteSchoolSelect?.addEventListener('change', event => {
    carteSchoolId = event.target.value;
    loadCartesPanel();
  });
  container.querySelector('#cartesRefreshBtn')?.addEventListener('click', () => loadCartesPanel());
  container.querySelector('#cartesPdfBtn')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    const sheet = cartesSheetHost?.querySelector('.cartes-sheet');
    if (!sheet || !sheet.querySelector('.carte-scolaire')) {
      if (cartesStatus) { cartesStatus.textContent = 'Aucune carte CM2 à exporter.'; cartesStatus.style.color = '#b91c1c'; }
      return;
    }
    button.disabled = true;
    try {
      await exportCartesScolairesPDF(sheet, `cartes_identite_scolaires_cm2_${String(carteSchoolId).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
    } catch (error) {
      if (cartesStatus) { cartesStatus.textContent = `Échec de l'export PDF : ${error?.message || error}`; cartesStatus.style.color = '#b91c1c'; }
    } finally {
      button.disabled = false;
    }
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
      fillCartesSchools();
      updateKpis();
      renderAccounts();
      renderSchools();
      renderRecap();
      setRolloverYears();
      renderYearLocks();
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
      fetchActiveSchoolYear(supabase)
    ]);
    const profilesResult = profilesSettled.status === 'fulfilled' ? profilesSettled.value : { data: [], error: profilesSettled.reason };
    const schoolsResult = schoolsSettled.status === 'fulfilled' ? schoolsSettled.value : { data: [], error: schoolsSettled.reason };
    const classesResult = classesSettled.status === 'fulfilled' ? classesSettled.value : { data: [], count: 0, error: classesSettled.reason };
    const studentsResult = studentsSettled.status === 'fulfilled' ? studentsSettled.value : { data: [], count: 0, error: studentsSettled.reason };
    const activeSchoolYear = yearSettled.status === 'fulfilled' ? yearSettled.value : (state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR);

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

    if (schoolYearSelect) {
      const activeYear = activeSchoolYear || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR;
      const exists = Array.from(schoolYearSelect.options).some(option => option.value === activeYear);
      const startYear = parseInt(String(activeYear).slice(0, 4), 10);
      if (!exists && startYear >= 2026) {
        const opt = document.createElement('option'); opt.value = activeYear; opt.textContent = activeYear;
        schoolYearSelect.insertBefore(opt, schoolYearSelect.querySelector('option[value="__custom__"]'));
      }
      schoolYearSelect.value = (exists || startYear >= 2026) ? activeYear : DEFAULT_ACTIVE_SCHOOL_YEAR;
    }
    state.activeSchoolYear = schoolYearSelect?.value !== '__custom__'
      ? schoolYearSelect.value
      : (activeSchoolYear || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR);

    if (provinceFilter) provinceFilter.value = activeProvinceId;
    fillSchoolFilters();
    fillCebFilter();
    fillSchoolFilter();
    fillCartesSchools();
    await rebuildRecapData();
    updateKpis();
    renderAccounts();
    renderSchools();
    renderRecap();
    setRolloverYears();
    renderYearLocks();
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
    setRolloverYears();
    renderYearLocks();
  }
  schoolYearSave?.addEventListener('click', saveActiveSchoolYear);

  // Verrouillage des années scolaires
  function fillYearSelect(select, value) {
    if (!select) return;
    const years = schoolYearChoices(state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR, Object.keys(readLocksForSelect()));
    select.innerHTML = years.map(year => `<option value="${esc(year)}">${esc(year)}</option>`).join('');
    if (value && years.includes(value)) select.value = value;
  }
  function readLocksForSelect() {
    try { return JSON.parse(localStorage.getItem('educ_ceb_school_year_locks') || '{}') || {}; } catch { return {}; }
  }

  async function renderYearLocks() {
    if (!schoolYearLocks) return;
    const locks = await loadSchoolYearLocks(supabase);
    const years = schoolYearChoices(state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR, Object.keys(locks || {}));
    schoolYearLocks.innerHTML = years.map(year => {
      const locked = !!(locks && locks[year]);
      const isActive = year === (state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR);
      return `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:8px 10px;border:1px solid ${locked ? '#fecaca' : '#bbf7d0'};border-radius:10px;background:${locked ? '#fff1f2' : '#f0fdf4'}">
        <span style="font-weight:700">${esc(year)}${isActive ? ' <small style="color:#15803d">— année active</small>' : ''}</span>
        <span style="font-weight:700;color:${locked ? '#b91c1c' : '#15803d'}">${locked ? '🔒 Verrouillée' : '🔓 Déverrouillée'}</span>
        <button type="button" class="btn secondary btn-3d" data-year-lock="${esc(year)}" data-locked="${locked ? '1' : '0'}" style="${locked ? 'color:#15803d' : 'color:#b91c1c'}">${locked ? '🔓 Déverrouiller l’année' : '🔒 Verrouiller l’année'}</button>
      </div>`;
    }).join('');
  }

  schoolYearLocks?.addEventListener('click', async event => {
    const button = event.target.closest('[data-year-lock]');
    if (!button) return;
    const year = button.dataset.yearLock;
    const locked = button.dataset.locked === '1';
    button.disabled = true;
    const result = await setSchoolYearLock(supabase, year, !locked);
    if (schoolYearLockStatus) {
      schoolYearLockStatus.textContent = result.locked
        ? `🔒 Année ${year} verrouillée : consultation et export seulement.`
        : `🔓 Année ${year} déverrouillée : les modifications sont de nouveau possibles.`;
      schoolYearLockStatus.style.color = result.locked ? '#b91c1c' : '#15803d';
      if (!result.remote) schoolYearLockStatus.textContent += ' (enregistré localement)'; };
    await renderYearLocks();
  });

  // Report automatique des élèves
  function setRolloverYears() {
    fillYearSelect(rolloverFromYear, rolloverFromYear?.value || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR);
    const target = rolloverToYear?.value || nextSchoolYear(rolloverFromYear?.value || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR);
    fillYearSelect(rolloverToYear, target);
  }
  rolloverFromYear?.addEventListener('change', () => {
    if (rolloverToYear) {
      const target = nextSchoolYear(rolloverFromYear.value);
      fillYearSelect(rolloverToYear, target);
    }
  });

  rolloverRunBtn?.addEventListener('click', async () => {
    const fromYear = rolloverFromYear?.value || '';
    const toYear = rolloverToYear?.value || '';
    if (!fromYear || !toYear) {
      if (rolloverStatus) { rolloverStatus.textContent = 'Choisissez les deux années.'; rolloverStatus.style.color = '#b91c1c'; }
      return;
    }
    if (!window.confirm(`Reporter automatiquement les élèves de ${fromYear} vers ${toYear} ?\n\nLes Passants rejoignent la classe supérieure (N), les Redoublants restent au même niveau (R). Aucun dossier de l’année ${fromYear} n’est supprimé.`)) return;
    rolloverRunBtn.disabled = true;
    rolloverRunBtn.textContent = '⏳ Report en cours…';
    if (rolloverStatus) { rolloverStatus.textContent = 'Lecture des décisions et inscription des élèves…'; rolloverStatus.style.color = '#475569'; }
    try {
      const summary = await rolloverStudents(supabase, { fromYear, toYear });
      clearCacheByPrefix('');
      invalidateTable('students'); invalidateTable('classes'); invalidateTable('profiles');
      if (rolloverStatus) {
        rolloverStatus.textContent = summary.errors.length ? 'Report terminé avec des erreurs.' : '✅ Report terminé.';
        rolloverStatus.style.color = summary.errors.length ? '#b91c1c' : '#15803d';
      }
      if (rolloverSummary) {
        rolloverSummary.innerHTML = `<div style="margin-top:10px;padding:12px;border-radius:10px;border:1px solid ${summary.errors.length ? '#fecaca' : '#bbf7d0'};background:${summary.errors.length ? '#fff1f2' : '#ecfdf5'}">
          <strong>${fromYear} ➜ ${toYear}</strong>
          <ul style="margin:8px 0 0 18px">
            <li>Passants inscrits en classe supérieure (N) : <strong>${summary.promoted}</strong></li>
            <li>Redoublants réinscrits au même niveau (R) : <strong>${summary.repeaters}</strong></li>
            <li>Non réinscrits (CM2 admis, Abandon, Transféré, Décédé) : <strong>${summary.skipped}</strong></li>
            <li>Nouvelles classes créées : <strong>${summary.createdClasses}</strong></li>
          </ul>
          ${summary.errors.length ? `<div style="margin-top:8px;color:#991b1b"><strong>Erreurs :</strong><br>${summary.errors.map(e => esc(e)).join('<br>')}</div>` : ''}
        </div>`;
      }
      await loadAdminData();
    } catch (error) {
      if (rolloverStatus) { rolloverStatus.textContent = `Échec du report : ${error?.message || error}`; rolloverStatus.style.color = '#b91c1c'; }
    } finally {
      rolloverRunBtn.disabled = false;
      rolloverRunBtn.textContent = '🎓 Reporter automatiquement les élèves (Passants + Redoublants)';
    }
  });

  // Closure
  const closureModal = container.querySelector('#closureModal');
  const closureConfirmInput = container.querySelector('#closureConfirmInput');
  const closureModalStatus = container.querySelector('#closureModalStatus');
  const closureStatus = container.querySelector('#closureStatus');
  const closureSummary = container.querySelector('#closureSummary');
  container.querySelector('#closureOpenBtn')?.addEventListener('click', () => { closureConfirmInput.value = ''; closureModalStatus.textContent = ''; closureModal.classList.add('show'); closureModal.setAttribute('aria-hidden','false'); closureConfirmInput.focus(); try { window.__educPushModalState?.(); } catch(_){} });
  const closeClosure = () => { closureModal.classList.remove('show'); closureModal.setAttribute('aria-hidden','true'); try { window.__educPopModalState?.(); } catch(_){} };
  container.querySelector('#closureCancelBtn')?.addEventListener('click', closeClosure);
  container.querySelector('#closureModalX')?.addEventListener('click', closeClosure);
  closureModal?.addEventListener('click', (e) => { if (e.target === closureModal) closeClosure(); });

  function closureErr(errors, label, error) {
    const msg = String(error?.message || error || '');
    if (!msg) return;
    if (/does not exist|relation|schema cache|Could not find|404|column .* does not exist/i.test(msg)) return;
    errors.push(label + ': ' + msg);
  }

  function classLevelOf(cls) {
    return String(cls && (cls.level || cls.niveau || cls.name) || '').toUpperCase().match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/)?.[1] || '';
  }

  function classDivisionOf(cls) {
    const fromName = classDivisionSuffix(cls && (cls.name || cls.level || '') || '');
    if (fromName) return fromName;
    const division = String(cls && cls.division || '').trim().toUpperCase();
    return division && division !== 'UNIQUE' ? division : '';
  }

  async function ensureNextYearClass(sourceClass, nextLevel, classMap, errors, summary) {
    if (!sourceClass || !nextLevel || nextLevel === '6e') return null;
    const schoolId = String(sourceClass.school_id ?? sourceClass.ecole_id ?? '');
    if (!schoolId) return null;
    const suffix = classDivisionOf(sourceClass);
    const key = schoolId + '::' + nextLevel + '::' + suffix;
    if (classMap.has(key)) return classMap.get(key);
    const name = buildNextClassName(sourceClass.name || sourceClass.level || '', nextLevel) || (suffix ? nextLevel + ' ' + suffix : nextLevel);
    const basePayload = {
      name,
      level: nextLevel,
      school_id: schoolId,
      year: sourceClass.year || state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR
    };
    const attempts = [
      { ...basePayload, division: suffix || 'Unique', titulaire_id: sourceClass.titulaire_id || null },
      { ...basePayload, division: suffix || 'Unique' },
      basePayload
    ];
    for (const payload of attempts) {
      const { data, error } = await supabase.from('classes').insert(payload).select('*').single();
      if (!error && data) {
        classMap.set(key, data);
        summary.createdClasses = (summary.createdClasses || 0) + 1;
        invalidateTable('classes');
        return data;
      }
      if (error && !/column|schema cache|does not exist|Could not find/i.test(String(error.message || ''))) {
        closureErr(errors, 'classes(insert ' + name + ')', error);
        break;
      }
    }
    return null;
  }

  function teacherProfilePayload(target, nextLevel) {
    return {
      class_id: target.id,
      classe_id: target.id,
      classe_nom: String(target.name || ''),
      classe_niveau: nextLevel,
      classe_tenue: String(target.name || ''),
      division_classe: classDivisionOf(target) || null,
      school_id: target.school_id || null,
      ecole_id: target.school_id || null
    };
  }

  async function applyEndOfYearPromotion({ errors, deleted, summary }) {
    const [{ data: classes, error: classErr }, { data: students, error: studErr }] = await Promise.all([
      supabase.from('classes').select('*'),
      supabase.from('students').select('*')
    ]);
    if (classErr) { closureErr(errors, 'classes(select)', classErr); return; }
    if (studErr) { closureErr(errors, 'students(select)', studErr); return; }

    const classById = new Map((classes || []).map(c => [String(c.id), c]));
    const classMap = new Map();
    (classes || []).forEach(c => {
      const schoolId = String(c.school_id ?? c.ecole_id ?? '');
      const level = classLevelOf(c);
      if (schoolId && level) classMap.set(schoolId + '::' + level + '::' + classDivisionOf(c), c);
    });

    const promoted = [];
    const repeaters = [];
    const inactive = [];
    const graduated = [];
    const promotedSourceClassIds = new Set();

    for (const st of (students || [])) {
      const cls = classById.get(String(st.class_id ?? st.classe_id ?? ''));
      if (!cls) continue;
      const classLevel = classLevelOf(cls);
      const base = baseScolariteYearsForLevel(classLevel);
      const currentScolarite = Math.max(Number(st.annees_scolarite ?? st.scolarite ?? st.annee_scolarite ?? 0) || 0, base);
      const nextScolarite = (currentScolarite || base) + 1;
      const nextLevel = nextClassLevel(classLevel);
      const decision = getStudentDecision(loadFinAnneeState(cls?.id), { s: st }, nextLevel === '6e' ? '6e' : nextLevel);
      const norm = String(decision || '').toLowerCase();
      const rawStatus = String(st.statut ?? st.status ?? '').trim().toLowerCase();
      const isInactive = norm.includes('abandon') || norm.includes('transf') || norm.includes('déc') || norm.includes('dece')
        || rawStatus === 'a' || rawStatus.includes('abandon') || rawStatus.includes('transf') || rawStatus.includes('déc') || rawStatus.includes('dece');

      if (isInactive) {
        const label = norm.includes('transf') || rawStatus.includes('transf')
          ? 'Transféré'
          : (norm.includes('déc') || norm.includes('dece') || rawStatus.includes('déc') || rawStatus.includes('dece') ? 'Décédé' : 'Abandon');
        inactive.push({ id: st.id, label });
        continue;
      }
      if (norm.includes('redoubl') || rawStatus.includes('redoubl')) {
        repeaters.push({ id: st.id, payload: { statut: 'Redoublant', status: 'Redoublant', scolarite: nextScolarite, annees_scolarite: nextScolarite } });
        continue;
      }

      if (!nextLevel || nextLevel === '6e') { graduated.push(st.id); continue; }
      const target = await ensureNextYearClass(cls, nextLevel, classMap, errors, summary);
      if (target) {
        promoted.push({
          id: st.id,
          sourceClassId: String(cls.id),
          payload: {
            class_id: target.id,
            classe_id: target.id,
            statut: 'Nouveau',
            status: 'Nouveau',
            scolarite: nextScolarite,
            annees_scolarite: nextScolarite
          }
        });
        promotedSourceClassIds.add(String(cls.id));
      } else {
        errors.push('Promotion impossible : aucune classe ' + nextLevel + ' disponible ou créable pour l\'élève ' + st.id + '.');
      }
    }

    // Les élèves inactifs sont archivés (retirés de l'effectif actif) sans être supprimés.
    for (const item of inactive) {
      const { error } = await supabase.from('students').update({
        class_id: null,
        classe_id: null,
        statut: item.label,
        status: item.label
      }).eq('id', item.id);
      if (error) closureErr(errors, 'students(archive inactif)', error);
    }
    // Les CM2 promus sont archivés (conservés pour l'historique, hors effectif actif).
    for (const id of graduated) {
      const { error } = await supabase.from('students').update({
        class_id: null,
        classe_id: null,
        statut: 'Archivé',
        status: 'Archivé'
      }).eq('id', id);
      if (error) closureErr(errors, 'students(archive CM2)', error);
    }

    for (const r of repeaters) {
      const { error } = await supabase.from('students').update(r.payload).eq('id', r.id);
      if (error) closureErr(errors, 'students(update redoublant)', error);
    }
    for (const p of promoted) {
      const { error } = await supabase.from('students').update(p.payload).eq('id', p.id);
      if (error) closureErr(errors, 'students(update promu)', error);
    }

    // Les enseignants suivent leurs élèves promus dans la chaîne de niveaux.
    const { data: linkRows, error: linkErr } = await supabase.from('class_teachers').select('*');
    if (linkErr) closureErr(errors, 'class_teachers(select)', linkErr);
    const teachersByClass = new Map();
    const addTeacher = (classId, teacherId) => {
      const cid = String(classId || '');
      const tid = String(teacherId || '');
      if (!cid || !tid) return;
      if (!teachersByClass.has(cid)) teachersByClass.set(cid, new Set());
      teachersByClass.get(cid).add(tid);
    };
    (linkRows || []).forEach(link => addTeacher(link.class_id, link.teacher_id || link.profile_id || link.user_id));
    (classes || []).forEach(cls => { if (cls.titulaire_id) addTeacher(cls.id, cls.titulaire_id); });

    for (const sourceClass of (classes || [])) {
      const sourceId = String(sourceClass.id);
      if (!promotedSourceClassIds.has(sourceId)) continue;
      const teacherIds = Array.from(teachersByClass.get(sourceId) || []);
      if (!teacherIds.length) continue;
      const nextLevel = nextClassLevel(classLevelOf(sourceClass));

      if (!nextLevel || nextLevel === '6e') {
        // Enseignants de CM2 : l'école est conservée, la classe sera choisie dans Paramètres.
        for (const tid of teacherIds) {
          const { error: profileError } = await supabase.from('profiles').update({
            class_id: null,
            classe_id: null,
            classe_nom: null
          }).eq('id', tid);
          if (profileError) closureErr(errors, 'profiles(CM2 ' + tid + ')', profileError);
          const { error: unlinkError } = await supabase.from('class_teachers').delete().eq('class_id', sourceId).eq('teacher_id', tid);
          if (unlinkError) closureErr(errors, 'class_teachers(CM2)', unlinkError);
        }
        summary.teachersUnassigned += teacherIds.length;
        continue;
      }

      const target = await ensureNextYearClass(sourceClass, nextLevel, classMap, errors, summary);
      if (!target) continue;
      for (const tid of teacherIds) {
        const { error: unlinkError } = await supabase.from('class_teachers').delete().eq('teacher_id', tid).neq('class_id', target.id);
        if (unlinkError) closureErr(errors, 'class_teachers(unlink)', unlinkError);
        const { error: linkTargetError } = await supabase.from('class_teachers').upsert(
          { class_id: target.id, teacher_id: tid },
          { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
        );
        if (linkTargetError) closureErr(errors, 'class_teachers(link)', linkTargetError);

        let { error: profileError } = await supabase.from('profiles').update(teacherProfilePayload(target, nextLevel)).eq('id', tid);
        if (profileError) {
          const retry = await supabase.from('profiles').update({
            class_id: target.id,
            classe_id: target.id,
            classe_nom: String(target.name || ''),
            school_id: target.school_id || null
          }).eq('id', tid);
          profileError = retry.error;
        }
        if (profileError) closureErr(errors, 'profiles(teacher ' + tid + ')', profileError);
        else summary.teachersAdvanced += 1;
      }
    }

    invalidateTable('students');
    invalidateTable('profiles');
    invalidateTable('class_teachers');
    summary.promoted = promoted.length;
    summary.repeaters = repeaters.length;
    summary.inactiveArchived = inactive.length;
    summary.graduated = graduated.length;
  }

  container.querySelector('#closureConfirmBtn')?.addEventListener('click', async (event) => {
    const confirmation = (closureConfirmInput.value || '').trim();
    if (confirmation !== 'CLOTURER') { closureModalStatus.textContent = 'Tapez CLOTURER pour confirmer.'; return; }
    if (!window.confirm('Dernière confirmation : clôturer l’année scolaire ? Les élèves promus/redoublants seront traités automatiquement. Les comptes, écoles et signatures seront conservés.')) return;
    const btn = event.currentTarget;
    btn.disabled = true; closureModalStatus.textContent = 'Clôture en cours…'; closureModalStatus.style.color = '#475569';
    const errors = [];
    const deleted = new Set();
    const summary = { promoted: 0, repeaters: 0, inactiveArchived: 0, graduated: 0, teachersAdvanced: 0, teachersUnassigned: 0, createdClasses: 0 };

    await applyEndOfYearPromotion({ errors, deleted, summary });

    for (const table of CLOSURE_TABLES) {
      const request = supabase.from(table).delete().neq('id', '00000000-0000-0000-0000-000000000000');
      invalidateTable(table);
      const { error } = await request;
      if (error) closureErr(errors, table, error); else deleted.add(table);
    }

    invalidateTable('profiles');
    invalidateTable('classes');
    invalidateTable('students');
    invalidateTable('class_teachers');
    clearCacheByPrefix('');
    btn.disabled = false;
    closureModal.classList.remove('show'); closureModal.setAttribute('aria-hidden','true');

    const countsHTML = '<ul style="margin:8px 0 0 18px">' +
      '<li>Élèves promus au niveau supérieur : <strong>' + summary.promoted + '</strong>.</li>' +
      '<li>Redoublants conservés dans leur classe : <strong>' + summary.repeaters + '</strong> (statut Redoublant, scolarité +1).</li>' +
      '<li>Inactifs (Abandon/Transféré/Décédé) archivés hors effectif actif : <strong>' + summary.inactiveArchived + '</strong>.</li>' +
      '<li>CM2 promus archivés hors effectif actif : <strong>' + summary.graduated + '</strong>.</li>' +
      '<li>Enseignants avancés avec leurs élèves : <strong>' + summary.teachersAdvanced + '</strong>.</li>' +
      '<li>Enseignants de CM2 à réaffecter dans Paramètres : <strong>' + summary.teachersUnassigned + '</strong>.</li>' +
      '<li>Nouvelles classes créées : <strong>' + summary.createdClasses + '</strong>.</li>' +
      '<li>Données opérationnelles nettoyées : ' + deleted.size + ' table(s) traitée(s).</li>' +
      '<li>Écoles, classes, élèves, comptes, rôles, signatures/cachets et paramètres : <strong>conservés</strong>.</li>' +
      '</ul>';

    if (errors.length) {
      closureStatus.textContent = 'Clôture partielle — voir détails.'; closureStatus.style.color = '#b91c1c';
      closureSummary.innerHTML = '<div style="background:#fff1f2;border:1px solid #fecaca;padding:10px;border-radius:10px;color:#991b1b"><strong>Résumé :</strong>' + countsHTML + '<strong>Erreurs :</strong><br>' + errors.map(e=>esc(e)).join('<br>') + '</div>';
    } else {
      closureStatus.textContent = '✅ Année scolaire clôturée. Promotion/redoublement appliqués automatiquement.'; closureStatus.style.color = '#15803d';
      closureSummary.innerHTML = '<div style="background:#ecfdf5;border:1px solid #bbf7d0;padding:12px;border-radius:10px;color:#166534">' +
        '<strong>Résumé de clôture</strong>' + countsHTML +
      '</div>';
    }
    await loadAdminData();
  });

  // Schools CRUD
  container.querySelector('#schoolResetBtn')?.addEventListener('click', () => {
    container.querySelector('#schoolId').value = '';
    container.querySelector('#schoolName').value = '';
    container.querySelector('#schoolDirector').value = '';
    container.querySelector('#schoolPhone').value = '';
  });
  container.querySelector('#schoolForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = container.querySelector('#schoolId').value.trim();
    const name = resolveOfficialSchoolName(container.querySelector('#schoolName').value.trim());
    const directeur_nom = container.querySelector('#schoolDirector').value.trim();
    const telephone = container.querySelector('#schoolPhone').value.trim();
    if (!name) return;
    const duplicate = (rawSchools || []).find(row => String(row.id) !== String(id) && resolveOfficialSchoolName(row.name).toLocaleLowerCase('fr-FR') === name.toLocaleLowerCase('fr-FR'));
    if (duplicate) {
      schoolsStatus.textContent = `Cette école existe déjà : ${duplicate.name}`;
      schoolsStatus.style.color = '#b91c1c';
      return;
    }
    const payload = { name, directeur_nom, telephone, ceb: defaultCeb() };
    const btn = container.querySelector('#schoolSaveBtn'); btn.disabled = true;
    let error;
    if (id) {
      ({ error } = await supabase.from('schools').update(payload).eq('id', id));
      if (error && /column/i.test(error.message)) ({ error } = await supabase.from('schools').update({ name }).eq('id', id));
    } else {
      ({ error } = await supabase.from('schools').insert(payload));
      if (error && /column/i.test(error.message)) ({ error } = await supabase.from('schools').insert({ name, ceb: defaultCeb() }));
    }
    btn.disabled = false;
    if (error) { schoolsStatus.textContent = `Échec : ${error.message}`; schoolsStatus.style.color = '#b91c1c'; return; }
    schoolsStatus.textContent = id ? 'École mise à jour.' : 'École ajoutée.'; schoolsStatus.style.color = '#15803d';
    container.querySelector('#schoolResetBtn').click();
    invalidateTable('schools'); await loadAdminData();
  });
  schoolsBody.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-action="edit-school"]');
    if (editBtn) {
      const id = editBtn.closest('tr').dataset.schoolId;
      const s = rawSchools.find(x => String(x.id) === String(id)); if (!s) return;
      container.querySelector('#schoolId').value = s.id;
      container.querySelector('#schoolName').value = resolveOfficialSchoolName(s.name || '');
      container.querySelector('#schoolDirector').value = s.directeur_nom || s.director_name || '';
      container.querySelector('#schoolPhone').value = s.telephone || s.phone || s.directeur_telephone || '';
      container.querySelector('[data-admin-tab="schools"]').click();
      return;
    }
    const deleteBtn = e.target.closest('[data-action="delete-school"]');
    if (!deleteBtn) return;
    const id = deleteBtn.closest('tr').dataset.schoolId;
    const target = rawSchools.find(x => String(x.id) === String(id));
    if (!target) return;
    const canonical = resolveOfficialSchoolName(target.name);
    if (isOfficialSchoolName(target.name) && String(target.name || '').trim() === canonical) {
      schoolsStatus.textContent = 'Les 26 écoles officielles de la CEB ne peuvent pas être supprimées.';
      schoolsStatus.style.color = '#b91c1c';
      return;
    }
    deleteBtn.disabled = true;
    try {
      const checks = await Promise.allSettled([
        supabase.from('classes').select('id').eq('school_id', id).limit(1),
        supabase.from('profiles').select('id').or(`school_id.eq.${id},ecole_id.eq.${id}`).limit(1),
        supabase.from('students').select('id').eq('school_id', id).limit(1)
      ]);
      const linked = checks.some(result => result.status === 'fulfilled'
        && !result.value?.error && Array.isArray(result.value?.data) && result.value.data.length > 0);
      if (linked) {
        schoolsStatus.textContent = 'Suppression refusée : des classes, élèves ou comptes sont encore rattachés à cette école. Réaffectez-les d’abord vers une école officielle.';
        schoolsStatus.style.color = '#b91c1c';
        deleteBtn.disabled = false;
        return;
      }
      if (!window.confirm(`Supprimer définitivement l’ancienne école « ${target.name} » ?`)) {
        deleteBtn.disabled = false;
        return;
      }
      const { error } = await supabase.from('schools').delete().eq('id', id);
      if (error) {
        schoolsStatus.textContent = `Échec de la suppression : ${error.message}`;
        schoolsStatus.style.color = '#b91c1c';
        deleteBtn.disabled = false;
        return;
      }
      schoolsStatus.textContent = `Ancienne école supprimée : ${target.name}`;
      schoolsStatus.style.color = '#15803d';
      invalidateTable('schools');
      await loadAdminData();
    } catch (error) {
      schoolsStatus.textContent = `Échec de la suppression : ${error?.message || error}`;
      schoolsStatus.style.color = '#b91c1c';
      deleteBtn.disabled = false;
    }
  });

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
        summaryMap.get(schoolKey).classes.push({
          id: classId,
          name: String(cls.name || '').trim() || classLevelOf(cls) || 'Classe',
          level: classLevelOf(cls),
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
        <p style="margin:0 0 10px;text-align:center;font-size:12px">Année scolaire ${esc(notesYear())} — ${notesTermLabel()} — CEB de Bagré</p>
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
      supabase = liveSupabase;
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

  // Settings (local)
  const regCodeInput = container.querySelector('#settingRegCode');
  const bgInput = container.querySelector('#settingBg');
  const themeInput = container.querySelector('#settingTheme');
  const settingsStatus = container.querySelector('#settingsStatus');
  const codeStatus = container.querySelector('#codeStatus');
  try { regCodeInput.value = localStorage.getItem('educ_ceb_registration_code') || localStorage.getItem('educ_ceb_access_code') || ''; } catch {}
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
