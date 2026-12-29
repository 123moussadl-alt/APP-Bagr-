/**
 * Vue Chef du Personnel — Lecture seule
 * Annuaire complet du personnel (CEB ou par école) + comptages H/F/Total.
 * Colonnes : identité, dates de service, niveau d'étude, emploi, fonction, école, classe et WhatsApp.
 * Pattern : render (HTML) + setup (logique + délégation d'événements)
 */

import { esc, formatClassName } from '../utils/format.js';
import { downloadCSV, printPage, wirePDFExportButton } from '../utils/export.js';
import { openPreview } from '../utils/preview.js';
import { signatureBlockHTML } from '../utils/signature.js';
import { mergeSchoolChoices } from '../utils/schools.js';
import {
  agentMonths, computeAgentMonthlyRows, getAgentEmployment, getAgentFunction, getAgentNameParts,
  getCurrentSchoolYearStart, getSchoolMonthPeriod, mergeAgentAttendanceRecords,
  readLocalAgentRecordsForPeriod
} from '../utils/agents.js';
import { swrQuery, cacheKey } from '../utils/fastCache.js';
import { isMainAdmin, loadDirectoryProfiles, profilePostLabel } from '../utils/profileLite.js';
import { mountMutuelleView } from './mutuelle.js';

export function renderChefPersonnel(state, render, supabase) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';

  return `
    <div class="role-layout">
      <aside class="role-sidebar">
        <div class="role-brand">
          <strong>Éduc' Nakambé</strong>
          <span>Chef du Personnel — ${esc(profile.full_name)}</span>
        </div>
        <nav class="role-nav">
          <button class="nav-item active" data-view="personnel">👥 Personnel de la CEB</button>
          <button class="nav-item" data-view="agent-reports">📊 Bilans mensuels des agents (par école)</button>
          <button class="nav-item" data-view="mutuelle">🤝 Mutuelle CEB</button>
        </nav>
        <div class="role-footer">
          <button class="btn-logout" onclick="window.logout()">🚪 Quitter</button>
        </div>
      </aside>

      <div class="role-content">
        <header class="role-topbar">
          <div>
            <span class="role-topbar-brand">Éduc' Nakambé</span>
            <h1 id="pageTitle">Personnel de la CEB</h1>
            <p id="pageSubtitle">Annuaire du personnel (lecture seule)</p>
          </div>
          <div class="top-actions">
            <button class="btn" data-action="preview-current">👁 Aperçu</button>
            <button class="btn" data-action="export-personnel">📥 Exporter Excel/CSV</button>
            <button class="btn" data-action="export-pdf">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="print-personnel">🖨️ Imprimer / PDF</button>
          </div>
        </header>

        <main class="role-main">
          <div id="viewContainer"></div>
        </main>
      </div>
    </div>
  `;
}

const PERSONNEL_VIEWS = [
  { id: 'complete', label: '📋 Vue complète' },
  { id: 'niveau', label: "🎓 Par niveau d'étude" },
  { id: 'emploi', label: '🧩 Par emploi / corps' },
  { id: 'age', label: '🎂 Par date de naissance / âge' },
  { id: 'classe', label: '🏫 Par classe tenue & école' }
];

const PERSONNEL_COLUMNS = {
  complete: ['N°', 'Matricule', 'Nom', 'Prénom(s)', 'Sexe (M/F)', 'Date de naissance', "Niveau d'étude", 'Emploi / Corps', 'Fonction', 'Date prise de service CEB', 'École', 'Classe tenue', 'Contact WhatsApp'],
  niveau: ['Matricule', 'Nom', 'Prénom(s)', 'Sexe', "Niveau d'étude"],
  emploi: ['Matricule', 'Nom', 'Prénom(s)', 'Sexe', 'Emploi / Corps'],
  age: ['Matricule', 'Nom', 'Prénom(s)', 'Sexe', 'Date de naissance'],
  classe: ['Matricule', 'Nom', 'Prénom(s)', 'Sexe', 'École', 'Classe tenue']
};

function personNames(p) {
  let nom = p.nom || '';
  let prenom = p.prenom || '';
  if (!nom && !prenom && p.full_name) {
    const parts = String(p.full_name).trim().split(/\s+/);
    prenom = parts.shift() || '';
    nom = parts.join(' ');
  }
  return { nom, prenom };
}

function formatProfileDate(value) {
  if (!value) return '—';
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value);
}

export function setupChefPersonnel(container, state, render, supabase) {
  const viewContainer = container.querySelector('#viewContainer');
  const navItems = Array.from(container.querySelectorAll('.nav-item'));
  const pageTitle = container.querySelector('#pageTitle');
  const pageSubtitle = container.querySelector('#pageSubtitle');
  const activeProfile = state.realProfile || state.profile || {};
  const cebName = activeProfile.ceb || activeProfile.structure || '';
  const personnelSigners = activeProfile.role === 'chef_personnel' ? [activeProfile] : [];
  let allProfiles = [];
  let allSchools = [];
  let allClasses = [];
  let currentFilter = 'all';
  let activeView = 'personnel';
  let personnelView = 'complete';
  let niveauFilter = 'all';
  let emploiFilter = 'all';
  let birthFrom = '';
  let birthTo = '';
  let classFilter = 'all';
  const currentFrenchMonth = new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(new Date()).toLowerCase();
  let agentReportMonth = agentMonths.find(month => month.toLowerCase() === currentFrenchMonth) || 'Octobre';
  let agentReportSchool = 'all';
  let agentReportRecords = [];
  let agentReportSubmissions = [];
  let agentReportSheets = [];
  const agentSchoolYearStart = getCurrentSchoolYearStart();
  wirePDFExportButton(
    container.querySelector('[data-action="export-pdf"]'),
    () => viewContainer,
    () => `${container.querySelector('#pageTitle')?.textContent || 'Document'}_personnel.pdf`,
    { orientation: 'landscape', format: 'a4', margin: 10 }
  );

  function schoolName(id) {
    const s = allSchools.find(x => x.id === id);
    return s ? s.name : '';
  }

  function classeTenue(p) {
    if (p.role !== 'titulaire' && p.role !== 'directeur') return '—';
    const classRecord = allClasses.find(item => item.id === p.class_id);
    const level = p.classe_tenue || (classRecord && classRecord.level) || '';
    if (!level || level === 'Aucune') return level || '—';
    return formatClassName({ level, name: classRecord && classRecord.name });
  }

  function personnelFunctionLabel(profile) {
    const base = getAgentFunction(profile) || '—';
    if (profile.role === 'directeur') {
      const tenue = profile.classe_tenue || profile.classe_niveau || '';
      return tenue && tenue !== 'Aucune' ? `${base} (Titulaire ${tenue})` : base;
    }
    return base;
  }

  function sexLabel(p) {
    const value = p.sexe || p.gender;
    return value === 'M' ? 'M' : value === 'F' ? 'F' : '—';
  }

  function emploiLabel(p) {
    return getAgentEmployment(p) || profilePostLabel(p) || '—';
  }

  function niveauLabel(p) {
    return p.niveau_etude || '—';
  }

  function personnelCells(p, index, view) {
    const { nom, prenom } = personNames(p);
    const matricule = esc(p.matricule || '—');
    const nomCell = `<strong>${esc(nom || '—')}</strong>`;
    const prenomCell = esc(prenom || '—');
    const sexeCell = esc(sexLabel(p));
    if (view === 'niveau') return [matricule, nomCell, prenomCell, sexeCell, esc(niveauLabel(p))];
    if (view === 'emploi') return [matricule, nomCell, prenomCell, sexeCell, esc(emploiLabel(p))];
    if (view === 'age') return [matricule, nomCell, prenomCell, sexeCell, esc(formatProfileDate(p.date_naissance))];
    if (view === 'classe') return [matricule, nomCell, prenomCell, sexeCell, esc(schoolName(p.school_id) || '—'), esc(classeTenue(p))];
    const phone = String(p.whatsapp || p.whatsapp_phone || '').replace('+', '');
    const contact = phone
      ? `<a href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener">${esc(p.whatsapp || p.whatsapp_phone)}</a>`
      : '—';
    return [
      index + 1, matricule, nomCell, prenomCell, sexeCell,
      esc(formatProfileDate(p.date_naissance)), esc(niveauLabel(p)), esc(emploiLabel(p)),
      esc(personnelFunctionLabel(p)), esc(formatProfileDate(p.date_prise_service_ceb)),
      esc(schoolName(p.school_id) || '—'), esc(classeTenue(p)), contact
    ];
  }

  function personnelCSVRow(p, index, view) {
    const { nom, prenom } = personNames(p);
    const base = [p.matricule || '', nom, prenom, sexLabel(p)];
    if (view === 'niveau') return [...base, p.niveau_etude || ''];
    if (view === 'emploi') return [...base, emploiLabel(p)];
    if (view === 'age') return [...base, p.date_naissance ? formatProfileDate(p.date_naissance) : ''];
    if (view === 'classe') return [...base, schoolName(p.school_id), classeTenue(p)];
    return [
      index + 1, p.matricule || '', nom, prenom, sexLabel(p),
      p.date_naissance ? formatProfileDate(p.date_naissance) : '',
      p.niveau_etude || '', emploiLabel(p), getAgentFunction(p),
      p.date_prise_service_ceb ? formatProfileDate(p.date_prise_service_ceb) : '',
      schoolName(p.school_id), classeTenue(p), p.whatsapp || p.whatsapp_phone || ''
    ];
  }

  function uniqueValues(values) {
    return Array.from(new Set(values.map(value => String(value || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'fr'));
  }

  function filterOptionsHTML(values, selected, allLabel) {
    return `<option value="all"${selected === 'all' ? ' selected' : ''}>${esc(allLabel)}</option>`
      + values.map(value => `<option value="${esc(value)}"${selected === value ? ' selected' : ''}>${esc(value)}</option>`).join('');
  }

  function personnelRows() {
    // L'Administrateur principal n'est jamais listé comme agent.
    let rows = allProfiles.filter(p => !isMainAdmin(p));
    if (currentFilter !== 'all') rows = rows.filter(p => p.school_id === currentFilter);
    if (personnelView === 'niveau' && niveauFilter !== 'all') rows = rows.filter(p => niveauLabel(p) === niveauFilter);
    if (personnelView === 'emploi' && emploiFilter !== 'all') rows = rows.filter(p => emploiLabel(p) === emploiFilter);
    if (personnelView === 'age') {
      rows = rows.filter(p => {
        const year = String(p.date_naissance || '').slice(0, 4);
        if (!year) return !birthFrom && !birthTo;
        if (birthFrom && year < birthFrom) return false;
        if (birthTo && year > birthTo) return false;
        return true;
      });
    }
    if (personnelView === 'classe' && classFilter !== 'all') rows = rows.filter(p => classeTenue(p) === classFilter);
    return rows;
  }

  function personnelCounts(rows) {
    return {
      hommes: rows.filter(p => (p.sexe || p.gender) === 'M').length,
      femmes: rows.filter(p => (p.sexe || p.gender) === 'F').length,
      total: rows.length
    };
  }

  function personnelSummaryHTML(counts) {
    return `
      <div class="personnel-summary">
        <span class="hommes">Hommes : ${counts.hommes}</span>
        <span class="femmes">Femmes : ${counts.femmes}</span>
        <span class="total">Total : ${counts.total}</span>
      </div>`;
  }

  function personnelTableHTML(rows, view = 'complete') {
    const columns = PERSONNEL_COLUMNS[view] || PERSONNEL_COLUMNS.complete;
    return `
      <div class="personnel-directory-wrap">
        <table class="personnel-directory-table">
          <thead>
            <tr>${columns.map(title => `<th>${esc(title)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${rows.map((p, i) => `<tr>${personnelCells(p, i, view).map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')
              || `<tr><td colspan="${columns.length}">Aucun agent</td></tr>`}
          </tbody>
        </table>
      </div>`;
  }

  async function load() {
    await swrQuery(cacheKey('chef_personnel', { scope: 'annuaire' }), async () => {
      const [p, s, c] = await Promise.all([
        loadDirectoryProfiles(supabase),
        supabase.from('schools').select('*').order('name'),
        supabase.from('classes').select('*')
      ]);
      // Colonnes allégées : aucune signature base64 lors d'un simple remontage.
      return { profiles: p.data || [], schools: s.data || [], classes: c.data || [] };
    }, data => {
      allProfiles = (data.profiles || []).filter(p => !isMainAdmin(p));
      allSchools = mergeSchoolChoices(data.schools || []);
      allClasses = data.classes || [];
      if (activeView === 'personnel') renderView(currentFilter);
      else if (activeView === 'agent-reports') loadAgentReportData();
    });
  }

  function renderView(selectedSchool) {
    if (selectedSchool !== undefined) currentFilter = selectedSchool || 'all';
    const filtered = personnelRows();
    const { hommes: men, femmes: women, total } = personnelCounts(filtered);

    const lieuDeTravail = (profile) => {
      const raw = String(profile.lieu_travail || '').trim().toLowerCase();
      if (raw === 'ceb') return 'CEB';
      if (raw === 'ecole') return 'Ecole';
      return (profile.role === 'titulaire' || profile.role === 'directeur') ? 'Ecole' : 'CEB';
    };
    const enseignants = filtered.filter(p => lieuDeTravail(p) === 'Ecole');
    const agents = filtered.filter(p => lieuDeTravail(p) === 'CEB');

    const tabs = PERSONNEL_VIEWS.map(entry =>
      `<button type="button" class="btn ${personnelView === entry.id ? '' : 'secondary'}" data-personnel-view="${entry.id}">${esc(entry.label)}</button>`
    ).join('');
    const schoolSelect = `<div class="form-group" style="margin:0;min-width:240px">
        <label for="schoolFilter">École</label>
        <select id="schoolFilter">
          <option value="all"${currentFilter === 'all' ? ' selected' : ''}>Toute la CEB</option>
          ${allSchools.map(s => `<option value="${esc(s.id)}"${currentFilter === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select></div>`;
    const niveauOptions = uniqueValues(allProfiles.map(p => niveauLabel(p)));
    const emploiOptions = uniqueValues(allProfiles.map(p => emploiLabel(p)));
    const birthYears = uniqueValues(allProfiles.map(p => String(p.date_naissance || '').slice(0, 4)))
      .filter(year => /^\d{4}$/.test(year));
    const classeOptions = uniqueValues(allProfiles.map(p => classeTenue(p)));
    let filters = schoolSelect;
    if (personnelView === 'niveau') {
      filters = `<div class="form-group" style="margin:0;min-width:240px">
        <label for="niveauFilter">Niveau d'étude</label>
        <select id="niveauFilter">${filterOptionsHTML(niveauOptions, niveauFilter, "Tous les niveaux d'étude")}</select></div>`;
    } else if (personnelView === 'emploi') {
      filters = `<div class="form-group" style="margin:0;min-width:240px">
        <label for="emploiFilter">Emploi / Corps</label>
        <select id="emploiFilter">${filterOptionsHTML(emploiOptions, emploiFilter, 'Tous les emplois / corps')}</select></div>`;
    } else if (personnelView === 'age') {
      filters = `<div class="form-group" style="margin:0;min-width:180px">
        <label for="birthFrom">Né(e) à partir de</label>
        <select id="birthFrom">
          <option value="">Toutes les années</option>
          ${birthYears.map(year => `<option value="${year}"${birthFrom === year ? ' selected' : ''}>${year}</option>`).join('')}
        </select></div>
        <div class="form-group" style="margin:0;min-width:180px">
        <label for="birthTo">Né(e) jusqu'à</label>
        <select id="birthTo">
          <option value="">Toutes les années</option>
          ${birthYears.map(year => `<option value="${year}"${birthTo === year ? ' selected' : ''}>${year}</option>`).join('')}
        </select></div>`;
    } else if (personnelView === 'classe') {
      filters = `${schoolSelect}<div class="form-group" style="margin:0;min-width:240px">
        <label for="classFilter">Classe tenue</label>
        <select id="classFilter">${filterOptionsHTML(classeOptions, classFilter, 'Toutes les classes')}</select></div>`;
    }

    const currentViewLabel = (PERSONNEL_VIEWS.find(entry => entry.id === personnelView) || PERSONNEL_VIEWS[0]).label;
    const title = personnelView === 'complete'
      ? 'Annuaire du personnel'
      : `Annuaire du personnel — ${currentViewLabel.replace(/^\S+\s/, '')}`;
    const documentBody = personnelView === 'complete'
      ? `<h4 style="margin:4px 0 6px;font-size:15px">🏢 Agents de bureau de la CEB</h4>
         ${personnelSummaryHTML(personnelCounts(agents))}
         ${personnelTableHTML(agents, 'complete')}
         <h4 style="margin:24px 0 6px;font-size:15px">🏫 Enseignants &amp; Directeurs des Écoles</h4>
         ${personnelSummaryHTML(personnelCounts(enseignants))}
         ${personnelTableHTML(enseignants, 'complete')}`
      : personnelTableHTML(filtered, personnelView);

    viewContainer.innerHTML = `
      <div class="card no-print">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${tabs}</div>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">${filters}</div>
      </div>

      <div class="card landscape-sheet personnel-directory-sheet wide-sheet" style="margin-top:16px">
        <h3 style="margin:0 0 10px">${esc(title)}</h3>
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:10px;font-weight:700">
          <span class="hommes">Hommes : ${men}</span>
          <span class="femmes">Femmes : ${women}</span>
          <span class="total">Total : ${total}</span>
        </div>
        ${documentBody}
        <div style="display:flex;justify-content:flex-end;margin-top:24px">${signatureBlockHTML('Le Chef du Personnel', personnelSigners)}</div>
      </div>
    `;
  }

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      navItems.forEach(nav => nav.classList.remove('active'));
      item.classList.add('active');
      activeView = item.dataset.view;
      if (activeView === 'mutuelle') {
        pageTitle.textContent = 'Mutuelle de la CEB';
        pageSubtitle.textContent = 'Cotisations, dons et arrêts — transparence totale';
        mountMutuelleView({ container: viewContainer, state, supabase, isActive: () => activeView === 'mutuelle' });
        return;
      }
      pageTitle.textContent = activeView === 'agent-reports'
        ? 'Bilans mensuels des agents (par école)'
        : 'Personnel de la CEB';
      pageSubtitle.textContent = activeView === 'agent-reports'
        ? 'Suivi des dépôts et présences mensuelles'
        : 'Annuaire du personnel (lecture seule)';
      if (activeView === 'agent-reports') renderAgentReports();
      else renderView(currentFilter);
    });
  });

  function exportPersonnelCSV() {
    // L'export reprend exactement la vue filtrée affichée à l'écran.
    const filtered = personnelRows();
    const rows = [PERSONNEL_COLUMNS[personnelView] || PERSONNEL_COLUMNS.complete];
    filtered.forEach((p, index) => rows.push(personnelCSVRow(p, index, personnelView)));
    const suffix = personnelView === 'complete' ? '' : `_${personnelView}`;
    downloadCSV(`personnel_ceb${suffix}.csv`, rows);
  }

  function renderAgentReports() {
    viewContainer.innerHTML = `
      <div class="card">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:180px">
            <label for="agentReportMonth">Mois</label>
            <select id="agentReportMonth">${agentMonths.map(month =>
              `<option value="${esc(month)}" ${month === agentReportMonth ? 'selected' : ''}>${esc(month)}</option>`
            ).join('')}</select>
          </div>
          <div class="form-group" style="margin:0;min-width:240px">
            <label for="agentReportSchool">École</label>
            <select id="agentReportSchool">
              <option value="all" ${agentReportSchool === 'all' ? 'selected' : ''}>Toute la CEB</option>
              ${allSchools.map(school => `<option value="${esc(school.id)}" ${school.id === agentReportSchool ? 'selected' : ''}>${esc(school.name)}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn secondary" data-action="agent-report-preview">Aperçu</button>
          <button type="button" class="btn" id="agent-report-pdf">Exporter en PDF</button>
          <button type="button" class="btn secondary" data-action="agent-report-print">Imprimer</button>
          <button type="button" class="btn secondary" data-action="agent-report-excel">Exporter en Excel</button>
        </div>
        <p id="agentReportLoadStatus" role="status" style="margin:10px 0 0"></p>
      </div>
      <div id="agentReportContent"></div>
    `;
    wirePDFExportButton(
      viewContainer.querySelector('#agent-report-pdf'),
      () => viewContainer.querySelector('#agentReportsDocument'),
      () => `Bilans_agents_CEB_${agentReportMonth}_${agentSchoolYearStart}-${agentSchoolYearStart + 1}.pdf`,
      { orientation: 'landscape', format: 'a4', margin: 10 }
    );
    loadAgentReportData();
  }

  async function loadAgentReportData() {
    const period = getSchoolMonthPeriod(agentSchoolYearStart, agentReportMonth);
    const selectedSchool = allSchools.find(school => String(school.id) === String(agentReportSchool));
    const selectedSchoolIsFallback = selectedSchool && selectedSchool.isFallback;
    const scope = { month: agentReportMonth, school: agentReportSchool };
    const key = cacheKey('chef_personnel_reports', {
      mois: agentReportMonth,
      ecole_id: agentReportSchool,
      annee: `${agentSchoolYearStart}-${agentSchoolYearStart + 1}`
    });
    const applyReport = data => {
      if (activeView !== 'agent-reports' || agentReportMonth !== scope.month || agentReportSchool !== scope.school) return;
      // Les sauvegardes locales sont relues à chaque rendu, même depuis le cache.
      const localPeriod = getSchoolMonthPeriod(agentSchoolYearStart, agentReportMonth);
      const selectedSchools = agentReportSchool === 'all'
        ? allSchools
        : allSchools.filter(school => String(school.id) === String(agentReportSchool));
      const localRecords = selectedSchools.flatMap(school =>
        readLocalAgentRecordsForPeriod(school.id, localPeriod.start, localPeriod.end));
      agentReportRecords = mergeAgentAttendanceRecords(data.attendance || [], localRecords);
      agentReportSubmissions = data.submissions || [];
      agentReportSheets = selectedSchools.map(school => {
        const schoolProfiles = allProfiles.filter(profile => profile.school_id === school.id);
        const schoolRecords = agentReportRecords.filter(record => record.ecole_id === school.id);
        const rows = computeAgentMonthlyRows(schoolProfiles, schoolRecords);
        const presences = rows.reduce((total, row) => total + row.presences, 0);
        const absences = rows.reduce((total, row) => total + row.absences, 0);
        return {
          school,
          rows,
          presences,
          absences,
          rate: presences + absences ? Math.round((presences / (presences + absences)) * 1000) / 10 : 0,
          submission: agentReportSubmissions.find(record => record.ecole_id === school.id) || null
        };
      });
      const status = viewContainer.querySelector('#agentReportLoadStatus');
      if (status) {
        const errors = data.errors || [];
        const hasLocal = localRecords.length > 0;
        status.textContent = errors.length
          ? `${hasLocal ? 'Présences locales incluses. ' : ''}Erreur de lecture : ${errors.join(' ; ')}`
          : hasLocal ? 'Les sauvegardes locales sont incluses.' : '';
        status.style.color = errors.length ? (hasLocal ? '#a16207' : '#dc2626') : '#64748b';
      }
      renderAgentReportDocument();
    };
    await swrQuery(key, async () => {
      const attendanceQuery = supabase.from('presences_agents').select('*')
        .gte('date_jour', period.start).lte('date_jour', period.end);
      if (scope.school !== 'all' && !selectedSchoolIsFallback) attendanceQuery.eq('ecole_id', scope.school);
      const submissionsQuery = supabase.from('bilans_agents_mensuels').select('*')
        .eq('mois', scope.month)
        .eq('annee_scolaire', `${agentSchoolYearStart}-${agentSchoolYearStart + 1}`);
      if (scope.school !== 'all' && !selectedSchoolIsFallback) submissionsQuery.eq('ecole_id', scope.school);
      const [attendanceResult, submissionsResult] = selectedSchoolIsFallback
        ? [{ data: [], error: null }, { data: [], error: null }]
        : await Promise.all([attendanceQuery, submissionsQuery]);
      return {
        attendance: attendanceResult.data || [],
        submissions: submissionsResult.data || [],
        errors: [attendanceResult.error, submissionsResult.error].filter(Boolean).map(error => error.message)
      };
    }, applyReport);
  }

  function renderAgentReportDocument() {
    const target = viewContainer.querySelector('#agentReportContent');
    if (!target) return;
    const schoolSummary = agentReportSheets.map((sheet, index) => `
      <tr>
        <td>${index + 1}</td><td>${esc(sheet.school.name || 'École')}</td>
        <td>${sheet.rows.length}</td><td>${sheet.presences}</td><td>${sheet.absences}</td>
        <td>${sheet.rate.toFixed(1)}%</td>
      </tr>
    `).join('');
    const schoolDetails = agentReportSheets.map(sheet => {
      const submission = sheet.submission;
      const depositStatus = submission
        ? `Déposé par ${submission.directeur_nom || 'Directeur'} le ${new Date(submission.date_depot).toLocaleDateString('fr-FR')}`
        : 'En attente de dépôt';
      const rows = sheet.rows.map(row => {
        const { nom, prenom } = getAgentNameParts(row.agent);
        return `<tr>
          <td>${row.number}</td><td>${esc(row.agent.matricule || row.agent.identifiant || '—')}</td>
          <td>${esc(nom || '—')}</td><td>${esc(prenom || '—')}</td><td>${esc(getAgentEmployment(row.agent))}</td>
          <td>${row.presences}</td><td>${row.absences}</td><td>${row.rate.toFixed(1)}%</td>
          <td>${esc(row.observations || '—')}</td>
        </tr>`;
      }).join('');
      return `<section style="margin-top:24px;break-inside:avoid">
        <h3>${esc(sheet.school.name || 'École')}</h3>
        <p style="color:${submission ? '#16a34a' : '#a16207'};font-weight:700">${esc(depositStatus)}</p>
        <div class="table-wrap"><table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead><tr>${['N°','Matricule','Nom','Prénom','Emploi','Présences','Absences','Taux de présence %','Observations']
            .map(title => `<th style="border:1px solid #334155;padding:6px">${title}</th>`).join('')}</tr></thead>
          <tbody>${rows || '<tr><td colspan="9">Aucun agent inscrit dans cette école.</td></tr>'}</tbody>
        </table></div>
      </section>`;
    }).join('');
    target.innerHTML = `
      <div id="agentReportsDocument" class="card landscape-sheet agent-reports-document wide-sheet" style="margin-top:16px;background:#fff;color:#111">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:center">
          <div><strong>CEB de ${cebName || ''}</strong><br><strong>Mois : ${esc(agentReportMonth)}</strong></div>
          <div class="official-motto" style="display:flex;flex-direction:column;align-items:center;text-align:center"><strong>Burkina Faso</strong><em>La Patrie ou la Mort, nous vaincrons</em></div>
        </div>
        <h2 style="text-align:center;margin:20px 0">BILAN MENSUEL DE PRÉSENCE DES AGENTS PAR ÉCOLE</h2>
        <p><strong>Année scolaire :</strong> ${agentSchoolYearStart}–${agentSchoolYearStart + 1}</p>
        <h3>Synthèse de la CEB</h3>
        <div class="table-wrap"><table style="width:100%;border-collapse:collapse">
          <thead><tr>${['N°','École','Effectif agents','Présences totales','Absences totales','Taux de présence global %']
            .map(title => `<th style="border:1px solid #334155;padding:7px">${title}</th>`).join('')}</tr></thead>
          <tbody>${schoolSummary || '<tr><td colspan="6">Aucune école trouvée.</td></tr>'}</tbody>
        </table></div>
        ${schoolDetails || '<p>Aucune école disponible.</p>'}
        <div style="display:flex;justify-content:flex-end;margin-top:24px">${signatureBlockHTML('Le Chef du Personnel', personnelSigners)}</div>
      </div>
    `;
  }

  function exportAgentReportsCSV() {
    const rows = [
      ['SYNTHÈSE CEB', 'Mois', agentReportMonth, 'Année scolaire', `${agentSchoolYearStart}-${agentSchoolYearStart + 1}`],
      ['N°', 'École', 'Effectif agents', 'Présences totales', 'Absences totales', 'Taux de présence global %']
    ];
    agentReportSheets.forEach((sheet, index) => {
      rows.push([index + 1, sheet.school.name || '', sheet.rows.length, sheet.presences, sheet.absences, `${sheet.rate.toFixed(1)}%`]);
    });
    agentReportSheets.forEach(sheet => {
      rows.push([]);
      rows.push([sheet.school.name || 'École', sheet.submission
        ? `Déposé par ${sheet.submission.directeur_nom || 'Directeur'} le ${new Date(sheet.submission.date_depot).toLocaleDateString('fr-FR')}`
        : 'En attente de dépôt']);
      rows.push(['N°', 'Matricule', 'Nom', 'Prénom', 'Emploi', 'Présences', 'Absences', 'Taux de présence %', 'Observations']);
      sheet.rows.forEach(row => {
        const { nom, prenom } = getAgentNameParts(row.agent);
        rows.push([
          row.number, row.agent.matricule || row.agent.identifiant || '', nom, prenom,
          getAgentEmployment(row.agent), row.presences, row.absences, `${row.rate.toFixed(1)}%`, row.observations
        ]);
      });
    });
    downloadCSV(`Bilans_agents_CEB_${agentReportMonth}_${agentSchoolYearStart}-${agentSchoolYearStart + 1}.csv`, rows);
  }

  viewContainer.addEventListener('change', (e) => {
    if (e.target.id === 'schoolFilter') renderView(e.target.value);
    else if (e.target.id === 'niveauFilter') { niveauFilter = e.target.value; renderView(); }
    else if (e.target.id === 'emploiFilter') { emploiFilter = e.target.value; renderView(); }
    else if (e.target.id === 'birthFrom') { birthFrom = e.target.value; renderView(); }
    else if (e.target.id === 'birthTo') { birthTo = e.target.value; renderView(); }
    else if (e.target.id === 'classFilter') { classFilter = e.target.value; renderView(); }
    else if (e.target.id === 'agentReportMonth') {
      agentReportMonth = e.target.value;
      loadAgentReportData();
    } else if (e.target.id === 'agentReportSchool') {
      agentReportSchool = e.target.value;
      loadAgentReportData();
    }
  });

  viewContainer.addEventListener('click', (e) => {
    const viewButton = e.target.closest('[data-personnel-view]');
    if (viewButton) {
      personnelView = viewButton.dataset.personnelView;
      renderView();
      return;
    }
    if (e.target.closest('[data-action="agent-report-preview"]')) {
      const document = viewContainer.querySelector('#agentReportsDocument');
      if (document) openPreview({
        title: `Bilans mensuels des agents — ${agentReportMonth}`,
        html: document.outerHTML,
        onPrint: printPage,
        onCSV: exportAgentReportsCSV
      });
    } else if (e.target.closest('[data-action="agent-report-print"]')) {
      printPage();
    } else if (e.target.closest('[data-action="agent-report-excel"]')) {
      exportAgentReportsCSV();
    }
  });

  container.querySelector('[data-action="export-personnel"]')?.addEventListener('click', () => {
    if (activeView === 'agent-reports') exportAgentReportsCSV();
    else exportPersonnelCSV();
  });
  container.querySelector('[data-action="print-personnel"]')?.addEventListener('click', printPage);
  container.querySelector('[data-action="preview-current"]')?.addEventListener('click', () => {
    if (activeView === 'agent-reports') {
      const document = viewContainer.querySelector('#agentReportsDocument');
      if (document) openPreview({
        title: `Bilans mensuels des agents — ${agentReportMonth}`,
        html: document.outerHTML,
        onPrint: printPage,
        onCSV: exportAgentReportsCSV
      });
    } else {
      openPreview({ title: 'Liste du personnel', html: viewContainer.innerHTML, onPrint: printPage, onCSV: exportPersonnelCSV });
    }
  });

  load();
}