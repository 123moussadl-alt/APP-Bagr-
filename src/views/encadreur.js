/**
 * Vue Encadreur — Lecture seule des écoles suivies + Synthèse Examens Blancs
 * Pattern : render (HTML shell) + setup (logique + délégation d'événements)
 */

import { esc, formatClassName, formatPct } from '../utils/format.js';
import { sortStudents } from '../utils/students.js';
import * as studentStatusUtils from '../utils/students.js';
import { fetchSchoolExamBlancs } from '../utils/atomic-notes.js';
import { renderSchoolExamNoterListHTML, mountExamNoterWidget } from '../utils/exam-blanc-noter.js';
import { cacheKey, cacheKeys, getCached, swrQuery } from '../utils/fastCache.js';
import { PROFILE_DIRECTORY_COLUMNS } from '../utils/profileLite.js';
import { downloadCSV, downloadXLSX, exportPDF, printPage, wirePDFExportButton, wireWordExportButton } from '../utils/export.js';
import { openPreview } from '../utils/preview.js';
import { BILAN_FIXED_SHEET_CSS, centerBilanClassHeading, openBilanTrimestrielPrintWindow } from '../utils/bilan-a4.js';
import {
  renderSyntheseHTML, renderBilanTrimestrielHTML, computeSubjectRows, computeClassAverageSummary
} from '../utils/synthese.js';
import { computeEffectifDefaults, loadEffectifs } from '../utils/effectifs.js';
import { computeMonthlyRegister, monthlyRegisterCSVRows, renderMonthlyRegisterTable, formatVisaStampDate, computeFicheArretMensuel, renderFicheArretMensuelHTML, schoolMonths, ANNUAL_SYNTHESIS_TITLE } from '../utils/registre.js';
import { profileMatchesVisa, signatureUrlForProfile } from '../utils/signature.js';
import { fetchClassTeacherNames, fetchClassTeacherProfiles, fetchSchoolConseilByClass } from '../utils/teachers.js';
import { fetchBilanAttendanceRate } from '../utils/attendance.js';
import { directorStampContext } from '../utils/stamp.js';
import { loadPaiRecord, normalizePaiDiscipline } from '../utils/pai.js';
import { mergeSchoolChoices } from '../utils/schools.js';
import {
  EXAM_NUMBERS,
  EXAM_SCOPE_OPTIONS,
  computeExamRows,
  examBilanTitle,
  examLevelLabel,
  examNumberFromExam,
  examNumberLabel,
  examScopeTitle,
  examSessionLabel,
  examSyntheseCSVRows,
  renderExamEntryTable,
  renderExamSyntheseHTML,
  mountExamBilanCEBView
} from '../utils/examens-blancs.js';
import {
  computeSportRows,
  loadSportRecords,
  normalizeExamSubjects,
  sportExamNotes,
  sportSubjectFor
} from '../utils/examens-blancs-sport.js';
import {
  computeTableauSynoptique, loadSynoptiqueSchoolsData, loadSelectedDisciplines, loadSynoptiqueComments,
  renderDisciplinesFilterBar, renderTableauSynoptiqueHTML, wireSynoptiqueInteractiveControls,
  computeEvaluatedDisciplines, mountCebSynoptiqueView, extractClassLevel
} from '../utils/tableau-synoptique.js';
import {
  computeFinAnneeStats, exportPropositionXLSX, loadFinAnneeSignatureContext,
  loadPropositionRows, renderFinAnneeClosingSheetHTML, renderPropositionListHTML
} from '../utils/fin-annee.js';
import { guideBannerHTML, installUIGuards, kpiCardsHTML, mountQuickActions, roleHomeGridHTML } from '../utils/ui.js';
import { mountMutuelleView } from './mutuelle.js';

installUIGuards();

export function renderEncadreur(state, render, supabase) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';

  return `
    <div class="role-layout">
      <aside class="role-sidebar">
        <div class="role-brand">
          <strong>Éduc' Nakambé</strong>
          <span>Encadreur — ${esc(profile.full_name)}</span>
        </div>
        <nav class="role-nav">
          <button class="nav-item active" data-view="ecoles">🏫 Mes écoles</button>
          <button class="nav-item" data-view="registre">📅 Registre d'appel</button>
          <button class="nav-item" data-view="examens-blancs">🎓 Examens Blancs</button>
          <button class="nav-item" data-view="examens-noter">📝 Noter un examen blanc</button>
          <button class="nav-item" data-view="bilan-examens-blancs">📊 Bilan Examens Blancs CEB</button>
          <button class="nav-item" data-view="fiche-synthese">📋 Fiche Synthèse</button>
          <button class="nav-item" data-view="class-synthese">📊 Synoptique de la classe</button>
          <button class="nav-item" data-view="school-synthese">📊 Synoptique de l'école</button>
          <button class="nav-item" data-view="ceb-synthese">📊 Synthèse CEB</button>
          <button class="nav-item" data-view="proposition">🎓 Proposition de fin d'année</button>
          <button class="nav-item" data-view="synthese">📊 Synthèse Examens Blancs</button>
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
            <h1 id="pageTitle">Mes écoles suivies</h1>
            <p id="pageSubtitle">Consultation lecture seule</p>
            <span class="year-term-badge term-1" id="yearTermBadge">Année : ${esc(state.activeSchoolYear || '—')} <span class="yt-sep">|</span> <span class="yt-term">T1</span></span>
            <div class="term-buttons" style="display:flex;gap:6px;margin-left:12px;align-items:center">
              <button class="btn term-btn term-1 active" data-term="1" style="min-height:auto;padding:6px 10px;font-size:12px">1er Trimestre</button>
              <button class="btn term-btn term-2" data-term="2" style="min-height:auto;padding:6px 10px;font-size:12px">2e Trimestre</button>
              <button class="btn term-btn term-3" data-term="3" style="min-height:auto;padding:6px 10px;font-size:12px">3e Trimestre</button>
            </div>
          </div>
          <div class="top-actions">
            <button class="btn" data-action="export-pdf">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="export-synthese">📥 Exporter en Excel</button>
          </div>
        </header>

        <main class="role-main">
          <div id="viewContainer"></div>
        </main>
      </div>
    </div>
  `;
}

export function setupEncadreur(container, state, render, supabase) {
  const viewContainer = container.querySelector('#viewContainer');
  const navItems = Array.from(container.querySelectorAll('.nav-item'));

  // Boutons trimestres globaux (sous la date) → synchronisation avec localStorage.
  function setHeaderTerm(term) {
    const badge = container.querySelector('#yearTermBadge');
    if (!badge) return;
    const value = Math.min(3, Math.max(1, parseInt(term, 10) || 1));
    badge.classList.remove('term-1', 'term-2', 'term-3');
    badge.classList.add(`term-${value}`);
    const label = badge.querySelector('.yt-term');
    if (label) label.textContent = `T${value}`;
  }
  const termButtons = Array.from(container.querySelectorAll('.term-btn'));
  function updateTermButtonStyles(term) {
    termButtons.forEach(btn => {
      const isActive = btn.dataset.term === String(term);
      btn.classList.toggle('active', isActive);
      btn.style.background = isActive ? '#047857' : '#e2e8f0';
      btn.style.color = isActive ? '#fff' : '#334155';
      btn.style.boxShadow = isActive ? '0 4px 12px rgba(4,120,87,.4)' : 'none';
      btn.style.transform = isActive ? 'translateY(-2px)' : 'none';
    });
  }
  const savedTerm = localStorage.getItem('bagre_active_trimestre');
  if (savedTerm && /^[123]$/.test(savedTerm)) {
    updateTermButtonStyles(savedTerm);
    setHeaderTerm(savedTerm);
  } else {
    updateTermButtonStyles('1');
  }
  termButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const term = btn.dataset.term;
      if (!term) return;
      updateTermButtonStyles(term);
      setHeaderTerm(term);
      localStorage.setItem('bagre_active_trimestre', term);
      const activeView = container.querySelector('.nav-item.active')?.dataset.view || 'ecoles';
      const navItem = container.querySelector(`.nav-item[data-view="${activeView}"]`);
      if (navItem) navItem.click();
    });
  });
  mountQuickActions(container.querySelector('.role-main'), [
    { view: 'ecoles', label: '🏫 Écoles' },
    { view: 'registre', label: "📅 Appel" },
    { view: 'fiche-synthese', label: '📋 Synthèse' },
    { view: 'class-synthese', label: '📊 Synoptique classe' },
    { view: 'school-synthese', label: '📊 Synoptique école' },
    { view: 'ceb-synthese', label: '📊 Synthèse CEB' },
    { view: 'examens-blancs', label: '🎓 Examens' },
    { view: 'examens-noter', label: '📝 Noter' }
  ]);
  const actualProfile = state.realProfile || state.profile || {};
  const encadreurSigners = actualProfile.role === 'encadreur' ? [actualProfile] : [];
  let encadreurSchools = [];
  let selectedSchoolId = null;
  let encMonthlyRows = [];
  let encVisaDirecteurByMonth = {};
  let encVisaEncadreurByMonth = {};
  let encVisaDirectorStamps = {};
  let encVisaEncadreurStamps = {};
  let encSelectedMonth = null;
  let currentEncQuarterly = null;
  let currentEncQuarterlySheetId = null;
  let activeEncView = 'ecoles';
  let encSynTerm = 1;
  let encSynSchoolId = '';
  let encClsSynSchoolId = '';
  let encClsSynClassId = '';
  let encClsSynTerm = 1;
  let encCebSynTerm = 1;
  let encPropSchoolId = '';
  let encPropClassId = '';
  let encPropositionContext = null;

  // Feuille de notes partagée (examens blancs du Directeur, saisie atomique).
  let encNoterWidget = null;
  let noterRenderSeq = 0;
  let encNoterExams = [];
  let encNoterClassesById = {};
  let encNoterSchoolsById = {};
  let encNoterFilterSchool = '';
  let encNoterFilterClass = '';
  let encNoterTitle = '📝 Examens blancs à noter (toutes les classes des écoles suivies)';

  function isActiveEncStudent(student) {
    if (typeof studentStatusUtils.isActiveStudent === 'function') {
      return !!studentStatusUtils.isActiveStudent(student);
    }
    const s = student || {};
    const status = String(s.status || s.statut || s.etat || '');
    return !(/d[eé]c[eè]d|d[eé]c[eè]s|deceased/i.test(status) || s.deces || s.deceased);
  }

  function destroyEncNoterWidget() {
    noterRenderSeq += 1;
    if (encNoterWidget) {
      try { encNoterWidget.destroy(); } catch (_) {}
      encNoterWidget = null;
    }
  }

  function encNoterWidgetState() {
    return { ...state, profile: state.profile, activeSchoolYear: state.activeSchoolYear };
  }

  wirePDFExportButton(
    container.querySelector('[data-action="export-pdf"]'),
    () => {
      const synthese = viewContainer.querySelector('#fsSheet .synthese-sheet, #encSynthSheet .synthese-sheet');
      return synthese || viewContainer.querySelector('.wide-sheet') || viewContainer;
    },
    () => `${container.querySelector('#pageTitle')?.textContent || 'Document'}_encadreur.pdf`
  );

  viewContainer.addEventListener('change', (e) => {
    if (e.target.id === 'encSchool') {
      selectedSchoolId = e.target.value;
      renderSubView('ecoles');
    } else if (e.target.id === 'encSynthClass' || e.target.id === 'encSynthTerm') {
      renderEncSynthese();
    } else if (e.target.id === 'encRegMonth') {
      encSelectedMonth = e.target.value || null;
      renderEncRegSheet();
    } else if (e.target.id === 'encPropSchool') {
      encPropSchoolId = e.target.value;
      encPropClassId = '';
      renderEncProposition();
    } else if (e.target.id === 'encPropClass') {
      encPropClassId = e.target.value;
      renderEncPropositionSheet();
    } else if (e.target.id === 'encNoterSchoolFilter') {
      encNoterFilterSchool = e.target.value;
      encNoterFilterClass = '';
      refreshEncNoterList();
    } else if (e.target.id === 'encNoterClassFilter') {
      encNoterFilterClass = e.target.value;
      refreshEncNoterList();
    }
  });

  viewContainer.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="shared-exam-noter"]')) {
      const btn = e.target.closest('[data-action="shared-exam-noter"]');
      await openEncExamNoter(btn.dataset.examId, btn.dataset.classId);
      return;
    }
    if (e.target.closest('[data-action="enc-noter-refresh"]')) {
      await reloadEncNoterData();
      return;
    }
    if (e.target.closest('[data-action="enc-noter-open-tab"]')) {
      const nav = container.querySelector('.nav-item[data-view="examens-noter"]');
      if (nav) nav.click();
      return;
    }
    if (e.target.closest('[data-action="fs-synth-pdf"]')) {
      const sheet = viewContainer.querySelector('#fsSheet');
      if (sheet) exportPDF(sheet, `fiche_synthese_T${viewContainer.querySelector('#fsTerm')?.value || '1'}.pdf`, { orientation: 'portrait', format: 'a4', margin: 5 });
      return;
    }
    if (e.target.closest('[data-action="enc-school-synth-pdf"]')) {
      const sheet = viewContainer.querySelector('#encSynthSheet');
      if (sheet) exportPDF(sheet, `fiche_synthese_T${viewContainer.querySelector('#encSynthTerm')?.value || '1'}.pdf`, { orientation: 'portrait', format: 'a4', margin: 5 });
      return;
    }
    if (e.target.closest('[data-action="preview-quarterly-synth"]')) {
      previewCurrentEncQuarterly();
      return;
    }
    if (e.target.closest('[data-action="fiche-excel"]')) {
      exportCurrentEncQuarterlyExcel();
      return;
    }
    if (e.target.closest('[data-action="enc-reg-preview"]')) {
      const sheet = viewContainer.querySelector('#encRegSheet');
      if (sheet) openPreview({ title: "Fiche d'Arrêt Mensuel", html: sheet.innerHTML, onCSV: exportEncRegCSV, pdfFilename: 'fiche_arret_mensuel.pdf' });
      return;
    }
    if (e.target.closest('[data-action="enc-reg-pdf"]')) {
      const sheet = viewContainer.querySelector('#encRegSheet');
      if (sheet) exportPDF(sheet, 'fiche_arret_mensuel.pdf', { orientation: 'portrait', format: 'a4', margin: 8 });
      return;
    }
    if (e.target.closest('[data-action="enc-reg-csv"]')) {
      exportEncRegCSV();
      return;
    }
    if (e.target.closest('[data-action="enc-reg-summary-preview"]')) {
      const summary = viewContainer.querySelector('#encRegSummary');
      if (summary) openPreview({ title: 'Synthèse des Mois Arrêtés', html: summary.innerHTML, onPrint: printPage, onCSV: exportEncMonthlyCSV, pdfFilename: 'synthese_mois_arretes.pdf' });
      return;
    }
    if (e.target.closest('[data-action="enc-reg-summary-csv"]')) {
      exportEncMonthlyCSV();
      return;
    }
    const btn = e.target.closest('[data-action="visa-encadreur"]');
    if (!btn) return;
    const classId = viewContainer.querySelector('#encRegClass')?.value;
    const mois = btn.dataset.mois || (viewContainer.querySelector('#encRegMonth')?.value) || encSelectedMonth;
    if (!classId || !mois) return;
    const dateStr = new Date().toLocaleDateString('fr-FR');
    const stampDate = formatVisaStampDate();
    const encadreurVisa = "Visé par l'Encadreur : " + (state.profile ? state.profile.full_name : '') + ' le ' + stampDate;
    const signatureUrl = signatureUrlForProfile(state.profile);
    const previousVisa = encVisaEncadreurByMonth[mois];
    const previousStamp = encVisaEncadreurStamps[mois];
    const previousLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Enregistrement…';
    encVisaEncadreurByMonth[mois] = encadreurVisa;
    encVisaEncadreurStamps[mois] = {
      date: stampDate,
      nom: state.profile ? state.profile.full_name : '',
      signatureUrl
    };
    try {
      const { data: existing } = await supabase.from('registre_configs').select('*').eq('classe_id', classId).eq('mois', mois).limit(1);
      if (existing && existing[0]) await supabase.from('registre_configs').update({
        visa_encadreur: encadreurVisa,
        visa_encadreur_date: stampDate,
        visa_encadreur_nom: state.profile ? state.profile.full_name : '',
        visa_encadreur_signature: signatureUrl
      }).eq('id', existing[0].id);
      else await supabase.from('registre_configs').insert({
        classe_id: classId,
        mois,
        visa_encadreur: encadreurVisa,
        visa_encadreur_date: stampDate,
        visa_encadreur_nom: state.profile ? state.profile.full_name : '',
        visa_encadreur_signature: signatureUrl
      });
    } catch (error) {
      encVisaEncadreurByMonth[mois] = previousVisa;
      encVisaEncadreurStamps[mois] = previousStamp;
      if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
      await renderEncRegSheet();
      return;
    }
    await renderEncRegSheet();
  });

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      navItems.forEach(n => n.classList.remove('active'));
      item.classList.add('active');
      const titles = {
        ecoles: ['Mes écoles suivies', 'Consultation lecture seule'],
        registre: ["Registre d'appel", 'Appel journalier et arrêt mensuel'],
        'examens-blancs': ['Examens Blancs', 'Saisie et résultats'],
        'examens-noter': ['Noter un examen blanc', 'Saisie simultanée multi-agents des examens du Directeur'],
        'bilan-examens-blancs': ['Bilan Examens Blancs CEB', 'Une ligne par école — TOTAL CEB'],
        'fiche-synthese': ['Fiche Synthèse Trimestrielle', 'Résultats de la classe par trimestre'],
        'class-synthese': ['Synoptique de la classe', 'Résultats de la classe par trimestre'],
        'school-synthese': ["Synoptique de l'école", 'Résultats des évaluations harmonisées'],
        'ceb-synthese': ['Synthèse CEB', 'Synthèse consolidée par division CP / CE / CM — toutes les écoles de la CEB'],
        proposition: ["Proposition de fin d'année", 'Liste nominative puis fiche statistique officielle - 3 signatures'],
        synthese: ['Synthèse Examens Blancs', 'Résultats consolidés'],
        mutuelle: ['Mutuelle de la CEB', 'Cotisations, dons et arrêts — transparence totale']
      };
      const [title, subtitle] = titles[item.dataset.view] || titles.ecoles;
      const titleEl = container.querySelector('#pageTitle');
      const subtitleEl = container.querySelector('#pageSubtitle');
      if (titleEl) titleEl.textContent = title;
      if (subtitleEl) subtitleEl.textContent = subtitle;
      renderSubView(item.dataset.view);
    });
  });

  async function getFollowedSchools() {
    const profile = state.profile || {};
    let followed = Array.isArray(profile.ecoles_encadrees) ? profile.ecoles_encadrees : [];
    if (!followed.length && Array.isArray(profile.followed_schools)) followed = profile.followed_schools;
    if (!followed.length && profile.id && typeof localStorage !== 'undefined') {
      try {
        const stored = JSON.parse(localStorage.getItem('educ_ceb_ecoles_encadrees_' + profile.id) || '[]');
        if (Array.isArray(stored)) followed = stored;
      } catch (error) {
        console.warn('Liste locale des écoles encadrées invalide.', error);
      }
    }
    const schoolIds = [...new Set(followed.map(String))];
    if (!schoolIds.length) return [];
    let schools = [];
    const key = cacheKey('schools_followed', { profile_id: profile.id || '', ids: schoolIds.join(',') });
    await swrQuery(key, async () => {
      try {
        const { data, error } = await supabase.from('schools').select('*').in('id', schoolIds).order('name');
        if (error) return getCached(key) || schools;
        return mergeSchoolChoices(data || [])
          .filter(school => !school.isFallback && schoolIds.includes(String(school.id)));
      } catch (error) {
        return getCached(key) || schools;
      }
    }, data => { schools = data || []; });
    return schools;
  }

  async function getStudents(classId) {
    let students = [];
    const key = cacheKeys.students(classId);
    await swrQuery(key, async () => {
      try {
        const { data, error } = await supabase.from('students').select('*')
          .eq('class_id', classId).order('full_name');
        return error ? (getCached(key) || students) : (data || []);
      } catch (error) {
        return getCached(key) || students;
      }
    }, data => { students = data || []; });
    return students;
  }

  async function getMatieres(classId) {
    let matieres = [];
    const key = cacheKeys.matieres(classId);
    await swrQuery(key, async () => {
      try {
        const { data, error } = await supabase.from('matieres').select('*')
          .eq('class_id', classId).order('created_at');
        return error ? (getCached(key) || matieres) : (data || []);
      } catch (error) {
        return getCached(key) || matieres;
      }
    }, data => { matieres = data || []; });
    return matieres;
  }

  async function renderEncProposition() {
    const followedSchools = await getFollowedSchools();
    if (!followedSchools.length) {
      viewContainer.innerHTML = '<div class="empty">Aucune école suivie. Contactez l’Administrateur pour vous affecter des écoles.</div>';
      return;
    }
    if (!followedSchools.some(school => String(school.id) === String(encPropSchoolId))) {
      encPropSchoolId = followedSchools[0].id;
      encPropClassId = '';
    }
    const classes = await loadSchoolClasses(encPropSchoolId);
    if (!classes.some(cls => String(cls.id) === String(encPropClassId))) encPropClassId = classes[0]?.id || '';
    viewContainer.innerHTML = `
      <div class="card no-print">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:250px"><label for="encPropSchool">École</label>
            <select id="encPropSchool">${followedSchools.map(school => `<option value="${esc(school.id)}"${String(school.id) === String(encPropSchoolId) ? ' selected' : ''}>${esc(school.name)}</option>`).join('')}</select>
          </div>
          <div class="form-group" style="margin:0;min-width:220px"><label for="encPropClass">Classe</label>
            <select id="encPropClass">${classes.length ? classes.map(cls => `<option value="${esc(cls.id)}"${String(cls.id) === String(encPropClassId) ? ' selected' : ''}>${esc(formatClassName(cls))}</option>`).join('') : '<option value="">Aucune classe enregistrée</option>'}</select>
          </div>
          <button type="button" class="btn" id="encPropPreviewBtn">👁 Aperçu</button>
          <button type="button" class="btn secondary" id="encPropPdfBtn">📄 Exporter en PDF</button>
          <button type="button" class="btn secondary" id="encPropExcelBtn">📥 Exporter en Excel</button>
        </div>
        <p style="color:#64748b;margin:10px 0 0">Liste nominative (CP1 à CM2) puis fiche statistique officielle avec les signatures des titulaires, du directeur et de l’Inspecteur / Encadreur.</p>
      </div>
      <div id="encPropWrap" style="margin-top:16px"><div class="card"><p style="color:#64748b">Chargement…</p></div></div>`;
    await renderEncPropositionSheet();
    const filenameBase = `proposition_fin_annee_${encPropSchoolId}_${encPropClassId}`;
    wirePDFExportButton(
      viewContainer.querySelector('#encPropPdfBtn'),
      () => viewContainer.querySelector('#encPropWrap'),
      `${filenameBase}.pdf`,
      { orientation: 'landscape', format: 'a4', margin: 5 }
    );
    viewContainer.querySelector('#encPropPreviewBtn')?.addEventListener('click', () => {
      openPreview({
        title: 'Proposition de fin d’année',
        html: viewContainer.querySelector('#encPropWrap')?.innerHTML || '',
        onPrint: printPage,
        pdfFilename: `${filenameBase}.pdf`
      });
    });
    viewContainer.querySelector('#encPropExcelBtn')?.addEventListener('click', () => {
      if (encPropositionContext) {
        exportPropositionXLSX({ ...encPropositionContext, filename: `${filenameBase}.xlsx` });
      }
    });
  }

  async function renderEncPropositionSheet() {
    const wrap = viewContainer.querySelector('#encPropWrap');
    if (!wrap) return;
    const classes = await loadSchoolClasses(encPropSchoolId);
    const cls = classes.find(row => String(row.id) === String(encPropClassId)) || classes[0];
    if (!cls) {
      encPropositionContext = null;
      wrap.innerHTML = '<div class="empty">Aucune classe enregistrée dans cette école.</div>';
      return;
    }
    encPropClassId = cls.id;
    const followedSchools = await getFollowedSchools();
    const school = followedSchools.find(row => String(row.id) === String(encPropSchoolId)) || {};
    const schoolName = school.name || '';
    const cebName = school.ceb || state.profile?.ceb || 'BAGRÉ';
    const schoolYear = cls.year || state.activeSchoolYear || '';
    const { rows } = await loadPropositionRows(supabase, cls, schoolYear);
    const signatureContext = await loadFinAnneeSignatureContext(supabase, {
      cls, schoolName, cebName,
      actualProfile: state.realProfile || state.profile,
      chefProfile: state.profile,
      chefTitle: 'Le Chef de la Circonscription (CEB de Bagré) / Inspecteur par ordre'
    });
    const stats = computeFinAnneeStats(rows);
    const className = formatClassName(cls);
    const listeHTML = renderPropositionListHTML({
      rows, cls, schoolName, cebName, schoolYear, editable: false
    });
    const statsHTML = renderFinAnneeClosingSheetHTML({
      rows, stats, schoolName, className, schoolYear,
      ...signatureContext,
      editable: false, idPrefix: 'encProp', pageBreakBefore: true
    });
    wrap.innerHTML = `${listeHTML}${statsHTML}`;
    encPropositionContext = { rows, schoolName, className, schoolYear };
  }

  async function loadSchoolClasses(schoolId) {
    let rows = [];
    if (!schoolId) return rows;
    const key = cacheKeys.classes(schoolId);
    await swrQuery(key, async () => {
      const { data, error } = await supabase.from('classes').select('*')
        .eq('school_id', schoolId).order('name');
      if (error) throw error;
      return data || [];
    }, data => { rows = data || []; });
    return rows;
  }

  function encNoterListHTML({ showFilters = false, showOpenFull = false } = {}) {
    const classes = Object.values(encNoterClassesById)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));
    const schools = Object.values(encNoterSchoolsById)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));
    const exams = encNoterExams.filter(exam => {
      const cls = encNoterClassesById[String(exam.class_id)] || null;
      const schoolId = String(exam.school_id || cls?.school_id || '');
      if (encNoterFilterSchool && schoolId !== String(encNoterFilterSchool)) return false;
      if (encNoterFilterClass && String(exam.class_id || '') !== String(encNoterFilterClass)) return false;
      return true;
    });
    const visibleClasses = encNoterFilterSchool
      ? classes.filter(cls => String(cls.school_id || '') === String(encNoterFilterSchool))
      : classes;
    return `
      <div class="card no-print" style="margin-bottom:14px">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          ${showFilters ? `
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="encNoterSchoolFilter">École</label>
              <select id="encNoterSchoolFilter">
                <option value="">Toutes les écoles suivies</option>
                ${schools.map(s => `<option value="${esc(s.id)}"${String(encNoterFilterSchool) === String(s.id) ? ' selected' : ''}>${esc(s.name || s.ecole_nom || '—')}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:200px">
              <label for="encNoterClassFilter">Classe</label>
              <select id="encNoterClassFilter">
                <option value="">Toutes les classes</option>
                ${visibleClasses.map(c => `<option value="${esc(c.id)}"${String(encNoterFilterClass) === String(c.id) ? ' selected' : ''}>${esc(formatClassName(c))}</option>`).join('')}
              </select>
            </div>` : ''}
          <button type="button" class="btn secondary" data-action="enc-noter-refresh" style="margin-bottom:2px">🔄 Actualiser</button>
          ${showOpenFull ? '<button type="button" class="btn" data-action="enc-noter-open-tab" style="margin-bottom:2px">📝 Liste complète</button>' : ''}
        </div>
      </div>
      ${renderSchoolExamNoterListHTML({
        exams,
        classesById: encNoterClassesById,
        schoolsById: encNoterSchoolsById,
        title: encNoterTitle
      })}
    `;
  }

  function refreshEncNoterList() {
    const host = viewContainer.querySelector('#encNoterListHost');
    if (!host) return;
    host.innerHTML = encNoterListHTML({
      showFilters: activeEncView === 'examens-noter',
      showOpenFull: activeEncView !== 'examens-noter'
    });
  }

  async function loadEncNoterData() {
    try {
      const followedSchools = await getFollowedSchools();
      const schoolIds = (followedSchools || []).map(s => s.id).filter(Boolean);
      let classesRes;
      if (schoolIds.length) {
        classesRes = await supabase.from('classes').select('*').in('school_id', schoolIds).order('name');
      } else {
        classesRes = await supabase.from('classes').select('*').order('name').limit(500);
      }
      let classes = classesRes.data || [];
      const classIds = classes.map(c => c.id).filter(Boolean);
      const exams = await fetchSchoolExamBlancs(supabase, {
        schoolIds,
        classIds,
        year: ''
      });
      const missingClassIds = [...new Set(exams.map(e => e.class_id).filter(Boolean).map(String))]
        .filter(id => !classes.some(c => String(c.id) === id));
      if (missingClassIds.length) {
        const moreClasses = await supabase.from('classes').select('*')
          .in('id', missingClassIds.slice(0, 50)).order('name');
        classes = [...classes, ...(moreClasses.data || [])];
      }
      encNoterClassesById = Object.fromEntries(classes.map(c => [String(c.id), c]));
      const neededSchoolIds = [...new Set([
        ...schoolIds.map(String),
        ...classes.map(c => String(c.school_id || '')).filter(Boolean),
        ...exams.map(e => String(e.school_id || '')).filter(Boolean)
      ])];
      let schoolsList = (followedSchools || []).slice();
      const missingSchoolIds = neededSchoolIds.filter(id => !schoolsList.some(s => String(s.id) === id));
      if (missingSchoolIds.length) {
        const moreSchools = await supabase.from('schools').select('*')
          .in('id', missingSchoolIds.slice(0, 50)).order('name');
        schoolsList = [...schoolsList, ...(moreSchools.data || [])];
      }
      encNoterSchoolsById = Object.fromEntries(schoolsList.map(s => [String(s.id), s]));
      encNoterExams = exams;
    } catch (error) {
      console.error('Impossible de charger la liste des examens blancs à noter (Encadreur).', error);
      encNoterExams = [];
    }
  }

  async function openEncExamNoter(examId, classId) {
    const seq = ++noterRenderSeq;
    if (encNoterWidget) {
      try { encNoterWidget.destroy(); } catch (_) {}
      encNoterWidget = null;
    }
    const host = viewContainer.querySelector('#encExamNoterHost');
    if (!host || !examId) return;
    let exam = encNoterExams.find(row => String(row.id) === String(examId));
    if (!exam) {
      const res = await supabase.from('exam_blancs').select('*').eq('id', examId).limit(1);
      exam = (res.data || [])[0] || null;
    }
    if (seq !== noterRenderSeq || !host.isConnected) return;
    if (!exam) {
      host.innerHTML = '<div class="card" role="alert" style="color:#b91c1c">Examen blanc introuvable.</div>';
      return;
    }
    const classe = encNoterClassesById[String(classId || exam.class_id || '')] || null;
    host.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Chargement de la feuille de notes…</p></div>';
    try {
      const widget = await mountExamNoterWidget({
        container: host,
        supabase,
        state: encNoterWidgetState(),
        exam,
        classe,
        schoolsById: encNoterSchoolsById,
        onClose: () => {
          noterRenderSeq += 1;
          if (encNoterWidget) {
            try { encNoterWidget.destroy(); } catch (_) {}
            encNoterWidget = null;
          }
          if (host.isConnected) host.innerHTML = '';
          refreshEncNoterList();
        }
      });
      if (seq !== noterRenderSeq || !host.isConnected) {
        widget.destroy();
        return;
      }
      encNoterWidget = widget;
    } catch (error) {
      if (seq !== noterRenderSeq || !host.isConnected) return;
      host.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible d'ouvrir la feuille de notes : ${esc(error && error.message ? error.message : String(error))}</div>`;
    }
  }

  async function reloadEncNoterData() {
    destroyEncNoterWidget();
    if (activeEncView === 'examens-noter') await renderEncExamNoter();
    else if (activeEncView === 'examens-blancs') await renderEncExamensBlancs();
  }

  async function renderEncExamNoter() {
    destroyEncNoterWidget();
    const seq = ++noterRenderSeq;
    viewContainer.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Chargement des examens blancs à noter…</p></div>';
    await loadEncNoterData();
    if (seq !== noterRenderSeq || activeEncView !== 'examens-noter') return;
    encNoterTitle = '📝 Examens blancs à noter (toutes les classes des écoles suivies)';
    viewContainer.innerHTML = `
      <div id="encNoterListHost">${encNoterListHTML({ showFilters: true })}</div>
      <div id="encExamNoterHost"></div>
    `;
  }

  async function renderSubView(view) {
    if (!viewContainer) return;
    destroyEncNoterWidget();
    activeEncView = view;
    try {
      switch (view) {
        case 'ecoles': return await renderEcoles();
        case 'registre': return await renderEncRegistre();
        case 'examens-blancs': return await renderEncExamensBlancs();
        case 'examens-noter': return await renderEncExamNoter();
        case 'bilan-examens-blancs': return await renderEncBilanExamensBlancs();
        case 'fiche-synthese': return await renderEncFicheSynthese();
        case 'class-synthese': return await renderEncClassSynoptique();
        case 'school-synthese': return await renderEncSynoptique();
        case 'ceb-synthese': return await renderEncCebSynthese();
        case 'proposition': return await renderEncProposition();
        case 'synthese': return await renderSynthese();
        case 'mutuelle': return await mountMutuelleView({ container: viewContainer, state, supabase, isActive: () => activeEncView === 'mutuelle' });
        default: return await renderEcoles();
      }
    } catch (error) {
      console.error('Impossible de charger les données de l’Encadreur.', error);
      viewContainer.innerHTML = `<div class="empty" role="alert">Impossible de charger les données : ${esc(error && error.message ? error.message : error)}</div>`;
    }
  }

  async function renderEncExamensBlancs() {
    destroyEncNoterWidget();
    const schools = await getFollowedSchools();
    const schoolIds = (schools || []).map(school => school.id);
    encNoterTitle = '📝 Noter un examen blanc (examens du Directeur — écoles suivies)';
    await loadEncNoterData();
    if (!schoolIds.length) {
      viewContainer.innerHTML = `
        <div id="encNoterListHost">${encNoterListHTML({ showFilters: false, showOpenFull: true })}</div>
        <div id="encExamNoterHost"></div>
        <div class="empty">Aucune école attribuée.</div>`;
      return;
    }
    const key = cacheKey('classes', { sheet: 'enc_examens_shell', school_ids: schoolIds.join(',') });
    await swrQuery(key, async () => {
      try {
        const { data, error } = await supabase
          .from('classes')
          .select('id,name,level,school_id')
          .in('school_id', schoolIds)
          .order('name');
        return error ? (getCached(key) || []) : (data || []);
      } catch (error) {
        return getCached(key) || [];
      }
    }, (data, meta) => {
      if (activeEncView !== 'examens-blancs') return;
      const cm2Classes = (data || []).filter(cls => {
        const level = String(cls.level || cls.name || '').toUpperCase();
        return level.includes('CM1') || level.includes('CM2');
      });
      const schoolName = id => {
        const found = (schools || []).find(school => school.id === id);
        return found ? (found.name || found.ecole_nom || '') : '';
      };
      viewContainer.innerHTML = `
        <div id="encNoterListHost">${encNoterListHTML({ showFilters: false, showOpenFull: true })}</div>
        <div id="encExamNoterHost"></div>
        <div class="card">
          <h3 style="margin-top:0">🎓 Examens Blancs — CM1 / CM2 (écoles encadrées)</h3>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:280px">
              <label>Classe (CM1 / CM2)</label>
              <select id="encExamClass">
                <option value="">-- Choisir une classe --</option>
                ${cm2Classes.map(cls => `<option value="${esc(cls.id)}">${esc(schoolName(cls.school_id) + ' — ' + formatClassName(cls))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:190px">
              <label for="encExamNumber">Numéro de l'examen blanc</label>
              <select id="encExamNumber">
                ${EXAM_NUMBERS.map(num => `<option value="${num}">${esc(examNumberLabel(num))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:210px">
              <label for="encExamLevel">Niveau</label>
              <select id="encExamLevel">
                ${EXAM_SCOPE_OPTIONS.map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <div id="encExamArea" style="margin-top:16px"></div>
      `;
      const select = viewContainer.querySelector('#encExamClass');
      const rerenderEncExam = () => { const value = select?.value; if (value) renderEncExamSheet(value, schools, schoolName); };
      if (select) select.addEventListener('change', rerenderEncExam);
      viewContainer.querySelector('#encExamNumber')?.addEventListener('change', rerenderEncExam);
      viewContainer.querySelector('#encExamLevel')?.addEventListener('change', rerenderEncExam);
    });
    const select = viewContainer.querySelector('#encExamClass');
    const firstClassId = select ? select.value : '';
    if (firstClassId) {
      const schoolName = id => {
        const found = (schools || []).find(school => school.id === id);
        return found ? (found.name || found.ecole_nom || '') : '';
      };
      await renderEncExamSheet(firstClassId, schools, schoolName);
    }
  }

  async function renderEncExamSheet(classId, schools, schoolName) {
    const area = viewContainer.querySelector('#encExamArea');
    if (!area) return;
    if (!classId) { area.innerHTML = ''; return; }
    const selectedExamNumber = parseInt(viewContainer.querySelector('#encExamNumber')?.value || '1', 10) || 1;
    const selectedScope = examLevelLabel(viewContainer.querySelector('#encExamLevel')?.value || 'Niveau École');
    const key = cacheKey('notes_examens_blancs', { sheet: 'enc_exam', classId, n: selectedExamNumber, scope: selectedScope });
    await swrQuery(key, async () => {
      try {
        const { data: examRows } = await supabase
          .from('exam_blancs')
          .select('*')
          .eq('class_id', classId)
          .order('created_at', { ascending: false })
          .limit(20);
        const allExams = examRows || [];
        const exam = allExams.find(row => examNumberFromExam(row) === selectedExamNumber && examLevelLabel(row.niveau) === selectedScope)
          || allExams.find(row => examNumberFromExam(row) === selectedExamNumber)
          || allExams[0] || null;
        if (!exam) return { exam: null };
        const [students, subjects, notesRes, sportRecords, classesRes] = await Promise.all([
          getStudents(classId),
          getMatieres(classId),
          supabase.from('notes_examens_blancs').select('*').eq('exam_blanc_id', exam.id),
          loadSportRecords(supabase, exam.id).catch(() => []),
          supabase.from('classes').select('id,name,level,school_id').eq('id', classId).limit(1)
        ]);
        return {
          exam,
          students: students || [],
          subjects: subjects || [],
          notes: notesRes.data || [],
          sportRecords: sportRecords || [],
          classe: (classesRes.data || [])[0] || {}
        };
      } catch (error) {
        return getCached(key) || { exam: null };
      }
    }, (data, meta) => {
      if ((activeEncView !== 'examens-blancs' || viewContainer.querySelector('#encExamClass')?.value !== classId)) return;
      const target = viewContainer.querySelector('#encExamArea');
      if (!target) return;
      if (!data.exam) {
        target.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Aucun examen blanc enregistré pour cette classe.</p></div>';
        return;
      }
      const exam = data.exam;
      const students = sortStudents(data.students || []);
      const subjects = normalizeExamSubjects(data.subjects || []);
      const sportSubject = sportSubjectFor(subjects);
      const sportRows = computeSportRows(students, data.sportRecords || []);
      const examNotes = [
        ...(data.notes || []),
        ...sportExamNotes(sportRows, sportSubject ? sportSubject.id : null)
      ];
      const rows = computeExamRows(students, subjects, examNotes);
      const tables = renderExamEntryTable(rows, subjects, subjects[0] || null, { autoSubjectIds: sportSubject ? [sportSubject.id] : [] });
      const classe = data.classe || {};
      const context = {
        rows,
        subjects,
        classeLabel: formatClassName(classe) + (classe.school_id ? ' — ' + schoolName(classe.school_id) : ''),
        niveau: exam.niveau,
        sessionLabel: examSessionLabel(exam),
        examNumber: examNumberFromExam(exam),
        schoolName: classe.school_id ? schoolName(classe.school_id) : 'CEB de Bagré',
        activeSchoolYear: state.activeSchoolYear || classe.year || '',
        titulaireName: classe.titulaire_nom || '',
        titulaireSignature: '',
        directeurName: '',
        directeurSignature: '',
        directorStampSVG: '',
        encadreurName: state.profile ? state.profile.full_name : '',
        encadreurSignature: state.profile ? (state.profile.signature_url || '') : ''
      };
      target.innerHTML = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <h3 style="margin:0">${esc(examNumberLabel(examNumberFromExam(exam)))} — ${esc(formatClassName(classe))} (${esc(examLevelLabel(exam.niveau))})</h3>
            <div class="top-actions">
              <button type="button" class="btn secondary" data-action="enc-exam-preview">📊 Fiche Synthèse</button>
              <button type="button" class="btn secondary" data-action="enc-exam-export-pdf">🖨️ Exporter en PDF</button>
              <button type="button" class="btn secondary" data-action="enc-exam-export-xlsx">📥 Exporter Excel</button>
            </div>
          </div>
          <h4 style="margin:16px 0 6px;font-size:15px">📋 Tableau récapitulatif des notes</h4>
          <div class="table-wrap">
            <table>${tables.overviewHead}<tbody>${tables.overviewBody}</tbody></table>
          </div>
          <div class="table-wrap" style="margin-top:16px" id="encExamSyntheseHost">
            ${renderExamSyntheseHTML(context)}
          </div>
        </div>
      `;
      const buildEncExamContext = async () => {
        const directorCtx = classe.school_id
          ? await directorStampContext(supabase, { schoolId: classe.school_id, schoolName: schoolName(classe.school_id) || 'CEB de Bagré' }).catch(() => ({ profile: null, signatureUrl: '', stampHTML: '' }))
          : { profile: null, signatureUrl: '', stampHTML: '' };
        return {
          ...context,
          examNumber: examNumberFromExam(exam),
          directeurName: directorCtx.profile?.full_name || '',
          directeurSignature: directorCtx.signatureUrl || '',
          directorStampSVG: directorCtx.stampHTML || '',
          teacherSigners: context.titulaireName ? [{ name: context.titulaireName, signature_url: context.titulaireSignature || '' }] : []
        };
      };
      const previewBtn = target.querySelector('[data-action="enc-exam-preview"]');
      if (previewBtn) previewBtn.addEventListener('click', async () => {
        const ctx = await buildEncExamContext();
        const html = renderExamSyntheseHTML(ctx);
        const host = target.querySelector('#encExamSyntheseHost');
        if (host) host.innerHTML = html;
        openPreview({ title: examBilanTitle(examNumberFromExam(exam), exam.niveau), html, onPrint: () => window.print() });
      });
      target.querySelector('[data-action="enc-exam-export-pdf"]')?.addEventListener('click', async () => {
        const ctx = await buildEncExamContext();
        const html = renderExamSyntheseHTML(ctx);
        const host = target.querySelector('#encExamSyntheseHost');
        if (host) host.innerHTML = html;
        const el = document.createElement('div');
        el.innerHTML = html;
        await exportPDF(el.firstElementChild || el, `fiche_synthese_examen_blanc_${examNumberFromExam(exam)}.pdf`, { orientation: 'landscape' });
      });
      target.querySelector('[data-action="enc-exam-export-xlsx"]')?.addEventListener('click', async () => {
        const ctx = await buildEncExamContext();
        downloadXLSX(`fiche_synthese_examen_blanc_${examNumberFromExam(exam)}.xlsx`, [{ name: 'Fiche Synthèse', rows: examSyntheseCSVRows(ctx) }]);
      });
    });
  }

  async function renderEncBilanExamensBlancs() {
    const schools = await getFollowedSchools();
    const schoolIds = (schools || []).map(school => school.id).filter(Boolean);
    if (!schoolIds.length) {
      viewContainer.innerHTML = '<div class="empty">Aucune école attribuée.</div>';
      return;
    }
    const profile = state.profile || {};
    await mountExamBilanCEBView({
      container: viewContainer,
      supabase,
      schoolIds,
      activeSchoolYear: state.activeSchoolYear || '',
      signerTitle: "L'Encadreur pédagogique",
      signerName: profile.full_name || '',
      signatureUrl: profile.signature_url || '',
      isActive: () => activeEncView === 'bilan-examens-blancs'
    });
  }

  async function renderEncRegistre() {
    const schools = await getFollowedSchools();
    const schoolIds = schools.map(school => school.id);
    if (!schoolIds.length) {
      viewContainer.innerHTML = '<div class="empty">Aucune école n’est assignée à votre zone d’encadrement. Modifiez vos écoles dans ⚙️ Paramètres → Mon Profil.</div>';
      return;
    }
    const key = cacheKey('classes', { sheet: 'enc_registre_shell', school_ids: schoolIds.join(',') });
    await swrQuery(key, async () => {
      try {
        const { data, error } = await supabase.from('classes').select('*').in('school_id', schoolIds).order('name');
        return error ? (getCached(key) || []) : (data || []);
      } catch (error) {
        return getCached(key) || [];
      }
    }, (data, meta) => {
      if (activeEncView !== 'registre') return;
      const list = data || [];
      viewContainer.innerHTML = `
        <div class="card">
          <h3>Registre d'appel — Fiche d'Arrêt Mensuel &amp; Synthèse Annuelle</h3>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:240px">
              <label>Classe</label>
              <select id="encRegClass">
                <option value="">-- Choisir une classe --</option>
                ${list.map(c => `<option value="${esc(c.id)}">${esc(formatClassName(c))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:200px">
              <label>Mois clôturé</label>
              <select id="encRegMonth" style="width:100%"><option value="">-- Choisir --</option></select>
            </div>
            <button class="btn" data-action="enc-reg-preview">👁 Aperçu</button>
            <button class="btn" data-action="enc-reg-pdf">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="enc-reg-csv">📥 Exporter en Excel</button>
            <div style="display:flex;flex-direction:column;gap:2px">
              <button type="button" class="btn" data-action="visa-encadreur">✍️ Viser (Vu ce jour)</button>
            </div>
          </div>
        </div>
        <div class="card" style="margin-top:16px">
          <div id="encRegSheet" class="portrait-sheet"><p style="color:#64748b">Sélectionnez une classe pour afficher sa Fiche d'Arrêt Mensuel.</p></div>
        </div>
        <div class="card monthly-register-sheet" style="margin-top:16px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <h3 style="margin:0">${ANNUAL_SYNTHESIS_TITLE}</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn" data-action="enc-reg-summary-preview">👁 Aperçu</button>
              <button type="button" class="btn" data-action="enc-reg-summary-pdf">📄 Exporter en PDF</button>
              <button type="button" class="btn secondary" data-action="enc-reg-summary-csv">📥 Exporter en Excel</button>
            </div>
          </div>
          <div id="encRegSummary" style="margin-top:12px"><p style="color:#64748b">Sélectionnez une classe pour afficher la synthèse annuelle.</p></div>
        </div>`;
      const sel = viewContainer.querySelector('#encRegClass');
      if (sel) sel.addEventListener('change', renderEncRegSheet);
      wirePDFExportButton(
        viewContainer.querySelector('[data-action="enc-reg-summary-pdf"]'),
        () => viewContainer.querySelector('#encRegSummary')?.closest('.monthly-register-sheet'),
        'synthese_mois_arretes.pdf',
        { orientation: 'landscape', format: 'a4', margin: 10 }
      );
    });
  }

  async function renderEncRegSheet() {
    const classId = viewContainer.querySelector('#encRegClass')?.value;
    const sheetEl = viewContainer.querySelector('#encRegSheet');
    const summaryEl = viewContainer.querySelector('#encRegSummary');
    const monthSel = viewContainer.querySelector('#encRegMonth');
    if (!sheetEl) return;
    if (!classId) {
      if (monthSel) monthSel.innerHTML = '<option value="">-- Choisir --</option>';
      sheetEl.innerHTML = '<p style="color:#64748b">Sélectionnez une classe.</p>';
      if (summaryEl) summaryEl.innerHTML = '<p style="color:#64748b">Sélectionnez une classe pour afficher la synthèse annuelle.</p>';
      encMonthlyRows = [];
      encSelectedMonth = null;
      return;
    }
    const selectedMonth = encSelectedMonth;
    const key = cacheKey('registre_configs', { sheet: 'enc_reg', classId, selectedMonth: selectedMonth || '' });
    await swrQuery(key, async () => {
      try {
        // Les quatre lectures de la fiche sont indépendantes.
        const [clsRes, studentsRes, presencesRes, configsRes] = await Promise.all([
          supabase.from('classes').select('*').eq('id', classId).single(),
          supabase.from('students').select('*').eq('class_id', classId),
          supabase.from('presences').select('*').eq('classe_id', classId),
          supabase.from('registre_configs').select('*').eq('classe_id', classId)
        ]);
        const cls = clsRes.data || null;
        if (!cls) return { cls: null };
        const absences = (presencesRes.data || []).filter(p => p.statut === 'A');
        const startYear = parseInt((cls.year || state.activeSchoolYear || '2026-2027').split('-')[0], 10) || 2026;
        const months = schoolMonths(startYear);
        const joursPointesByMonth = {};
        const closedSet = new Set();
        const configByMonth = {};
        (configsRes.data || []).forEach(c => {
          joursPointesByMonth[c.mois] = (c.jours_valides && c.jours_valides.length ? c.jours_valides : c.jours_pointes) || [];
          if (c.mois_cloture) closedSet.add(c.mois);
          configByMonth[c.mois] = c;
        });
        const closedMonths = months.filter(m => closedSet.has(m.name));
        const active = closedMonths.find(m => m.name === selectedMonth) || closedMonths[0] || null;
        // Nom de l'école, titulaires et repli du titulaire : second lot parallèle.
        const [schoolRes, teachersRes, fallbackRes] = await Promise.all([
          cls.school_id
            ? supabase.from('schools').select('name').eq('id', cls.school_id).single()
            : Promise.resolve({ data: null }),
          fetchClassTeacherProfiles(supabase, classId, cls).catch(() => ({ data: [] })),
          cls.titulaire_id
            ? supabase.from('profiles').select('id,full_name,signature_url').eq('id', cls.titulaire_id).single().catch(() => ({ data: null }))
            : Promise.resolve({ data: null })
        ]);
        return {
          cls,
          students: studentsRes.data || [],
          absences,
          startYear,
          joursPointesByMonth,
          configByMonth,
          closedMonths,
          activeName: active ? active.name : null,
          schoolName: (schoolRes.data && schoolRes.data.name) || '',
          teacherLinks: teachersRes.data || [],
          titulaire: fallbackRes.data || null
        };
      } catch (error) {
        return getCached(key) || { cls: null };
      }
    }, (data, meta) => {
      if ((activeEncView !== 'registre' || viewContainer.querySelector('#encRegClass')?.value !== classId)) return;
      const monthSelector = viewContainer.querySelector('#encRegMonth');
      if (data.cls && data.activeName && monthSelector?.value && monthSelector.value !== data.activeName) return;
      const target = viewContainer.querySelector('#encRegSheet');
      const summaryTarget = viewContainer.querySelector('#encRegSummary');
      const selector = viewContainer.querySelector('#encRegMonth');
      if (!target) return;
      if (!data.cls) {
        target.innerHTML = '';
        if (summaryTarget) summaryTarget.innerHTML = '';
        encMonthlyRows = [];
        return;
      }
      const cls = data.cls;
      const closedMonths = data.closedMonths || [];
      const closedSet = new Set(closedMonths.map(month => month.name));
      encMonthlyRows = computeMonthlyRegister(sortStudents(data.students || []), data.absences || [], data.startYear, data.joursPointesByMonth || {})
        .filter(row => closedSet.has(row.name));
      encVisaDirecteurByMonth = {};
      encVisaEncadreurByMonth = {};
      encVisaDirectorStamps = {};
      encVisaEncadreurStamps = {};
      closedMonths.forEach(month => {
        const config = (data.configByMonth || {})[month.name];
        encVisaDirecteurByMonth[month.name] = (config && config.visa_directeur) || '';
        encVisaEncadreurByMonth[month.name] = (config && config.visa_encadreur) || '';
        encVisaDirectorStamps[month.name] = (config && config.visa_directeur_nom)
          ? { date: (config && config.visa_directeur_date) || '', nom: config.visa_directeur_nom, signatureUrl: (config && config.visa_directeur_signature) || '' }
          : null;
        encVisaEncadreurStamps[month.name] = (config && config.visa_encadreur_nom)
          ? { date: (config && config.visa_encadreur_date) || '', nom: config.visa_encadreur_nom, signatureUrl: (config && config.visa_encadreur_signature) || '' }
          : null;
      });
      const active = closedMonths.find(month => month.name === data.activeName) || closedMonths[0] || null;
      encSelectedMonth = active ? active.name : null;
      if (selector) {
        selector.innerHTML = closedMonths.length
          ? closedMonths.map(m => `<option value="${esc(m.name)}" ${encSelectedMonth === m.name ? 'selected' : ''}>${esc(m.name)}</option>`).join('')
          : '<option value="">Aucun mois clôturé</option>';
      }
      let teacherNames = [];
      let teacherSigners = (data.teacherLinks || []).map(link => link.profiles)
        .filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
      teacherNames = teacherSigners.map(person => person.full_name);
      if (!teacherNames.length && data.titulaire && data.titulaire.full_name) {
        teacherNames = [data.titulaire.full_name];
        teacherSigners = [data.titulaire];
      }
      if (active) {
        const fiche = computeFicheArretMensuel(data.students || [], data.absences || [], active, (data.joursPointesByMonth || {})[active.name] || []);
        const config = (data.configByMonth || {})[active.name];
        const visa = (config && config.visa_directeur) || '';
        const directorStamp = (config && config.visa_directeur_nom)
          ? { date: config.visa_directeur_date || '', nom: config.visa_directeur_nom, signatureUrl: config.visa_directeur_signature || '' }
          : null;
        target.innerHTML = renderFicheArretMensuelHTML({
          schoolName: data.schoolName,
          className: formatClassName(cls),
          monthName: active.name,
          data: fiche,
          teacherNames,
          teacherSigners,
          visaDirecteur: visa,
          visaDirecteurSignatureProfile: actualProfile.role === 'directeur' && profileMatchesVisa(visa, actualProfile) ? actualProfile : null,
          showVisaButton: false,
          onVisaLabel: '',
          directorStamp
        });
      } else {
        target.innerHTML = '<p style="color:#64748b">Aucun mois clôturé pour cette classe. La Fiche Synthèse Annuelle ci-dessous reste visible et se remplira au fil des mois arrêtés.</p>';
      }
      if (summaryTarget) {
        summaryTarget.innerHTML = renderMonthlyRegisterTable(encMonthlyRows, {
          visaDirecteurByMonth: encVisaDirecteurByMonth,
          visaEncadreurByMonth: encVisaEncadreurByMonth,
          visaDirectorStamps: encVisaDirectorStamps,
          visaEncadreurStamps: encVisaEncadreurStamps,
          visaActionDirecteur: '',
          visaActionEncadreur: 'visa-encadreur',
          visaDirecteurProfile: actualProfile.role === 'directeur' ? actualProfile : null,
          visaEncadreurProfile: actualProfile.role === 'encadreur' ? actualProfile : null
        });
      }
    });
  }

  function exportEncRegCSV() {
    const sheet = viewContainer.querySelector('#encRegSheet');
    const table = sheet?.querySelector('.arret-mois table') || sheet?.querySelector('table');
    if (!table) { alert('Sélectionnez une classe et un mois clôturé.'); return; }
    const rows = Array.from(table.rows).map(row => Array.from(row.cells).map(cell => cell.innerText.trim()));
    downloadCSV('fiche_arret_mensuel.csv', rows);
  }

  function exportEncMonthlyCSV() {
    if (!encMonthlyRows.length) { alert('Aucun mois clôturé à exporter.'); return; }
    const dirVisaDates = Object.fromEntries(Object.entries(encVisaDirectorStamps).map(([k,v]) => [k, v?.date || '']));
    const encVisaDates = Object.fromEntries(Object.entries(encVisaEncadreurStamps).map(([k,v]) => [k, v?.date || '']));
    downloadCSV('synthese_mois_arretes.csv', monthlyRegisterCSVRows(encMonthlyRows, {
      visaDirecteurByMonth: encVisaDirecteurByMonth,
      visaEncadreurByMonth: encVisaEncadreurByMonth,
      visaDirectorDates: dirVisaDates,
      visaEncadreurDates: encVisaDates
    }));
  }

  async function loadPaiForEncadreur(classId, term, schoolId, schoolYear = state.activeSchoolYear || '') {
    try {
      return await loadPaiRecord(supabase, classId, term, {
        schoolId,
        schoolYear
      });
    } catch (error) {
      console.error('Impossible de charger le PAI pour l’Encadreur.', error);
      alert('Impossible de charger les données du PAI : ' + (error && error.message ? error.message : String(error)));
      return null;
    }
  }

  function previewCurrentEncQuarterly() {
    if (!currentEncQuarterly || !currentEncQuarterlySheetId) {
      alert('Ouvrez une fiche synthèse trimestrielle avant l’aperçu.');
      return;
    }
    const sheet = viewContainer.querySelector('#' + currentEncQuarterlySheetId);
    if (!sheet) return;
    const previewSheet = sheet.cloneNode(true);
    previewSheet.querySelectorAll('.no-print, button').forEach(node => node.remove());
    const term = currentEncQuarterly.term;
    openPreview({
      title: 'Fiche Synthèse Trimestrielle — T' + term,
      html: previewSheet.innerHTML,
      onPrint: () => openBilanTrimestrielPrintWindow(sheet, `Fiche Synthèse Trimestrielle T${term}`),
      onCSV: exportCurrentEncQuarterlyExcel,
      pdfFilename: `fiche_synthese_T${term}.pdf`
    });
  }

  function exportCurrentEncQuarterlyExcel() {
    if (!currentEncQuarterly) {
      alert('Ouvrez une fiche synthèse trimestrielle avant l’export Excel.');
      return;
    }
    const { cls, schoolName, students, subjects, notes, term, pai, effectifs } = currentEncQuarterly;
    const list = sortStudents(students || []);
    const subjectRows = computeSubjectRows(list, subjects, notes, term, effectifs);
    const averageSummary = computeClassAverageSummary(list, subjects, notes, term);
    const boys = list.filter(student => student.gender === 'M').length;
    const girls = list.filter(student => student.gender === 'F').length;
    const matched = subjectRows.find(row =>
      row.tComp > 0 &&
      normalizePaiDiscipline(row.name) === normalizePaiDiscipline(pai && pai.discipline)
    );
    const tauxDepart = pai && pai.taux_depart != null && pai.taux_depart !== '' ? Number(pai.taux_depart) : null;
    const tauxTrim = matched
      ? matched.pctT
      : (pai && pai.taux_trimestre != null && pai.taux_trimestre !== '' ? Number(pai.taux_trimestre) : null);
    const ecart = tauxDepart != null && tauxTrim != null ? Math.round((tauxTrim - tauxDepart) * 100) / 100 : null;
    const rows = [
      ['Fiche Synthèse Trimestrielle', 'T' + term],
      ['École', schoolName || ''],
      ['Classe', formatClassName(cls)],
      ['Effectif inscrit — Garçons / Filles / Total', boys, girls, list.length],
      [],
      ['Matière', 'Garçons', '% Garçons', 'Filles', '% Filles', 'Total', '% Total'],
      ...subjectRows.map(row => [
        row.name,
        row.bPass,
        formatPct(row.pctG),
        row.gPass,
        formatPct(row.pctF),
        row.tPass,
        formatPct(row.pctT)
      ]),
      [],
      ['Plus forte moyenne', averageSummary.highest == null ? '' : averageSummary.highest.toFixed(2).replace('.', ',')],
      ['Plus faible moyenne', averageSummary.lowest == null ? '' : averageSummary.lowest.toFixed(2).replace('.', ',')],
      ['Moyenne de la classe', averageSummary.classAverage == null ? '' : averageSummary.classAverage.toFixed(2).replace('.', ',')],
      [],
      ['PAI — Discipline', pai && pai.discipline || ''],
      ['PAI — Taux de début d’année (%)', tauxDepart == null ? '' : formatPct(tauxDepart)],
      ['PAI — Taux du trimestre (%)', tauxTrim == null ? '' : formatPct(tauxTrim)],
      ['PAI — Écart (%)', ecart == null ? '' : formatPct(ecart)],
      ['Difficultés', pai && pai.difficultes || ''],
      ['Suggestions', pai && pai.suggestions || '']
    ];
    downloadXLSX('fiche_synthese_T' + term + '.xlsx', [
      { name: 'Fiche synthese', rows }
    ]);
  }

  async function renderEncFicheSynthese() {
    currentEncQuarterly = null;
    currentEncQuarterlySheetId = null;
    const previousSchool = viewContainer.querySelector('#fsSchool')?.value || '';
    const previousClass = viewContainer.querySelector('#fsClass')?.value || '';
    const previousTerm = viewContainer.querySelector('#fsTerm')?.value || '1';
    const schools = await getFollowedSchools();
    const schoolIds = schools.map(school => school.id);
    let selectedClass = '';
    const key = cacheKey('classes', { sheet: 'enc_fs_shell', school_ids: schoolIds.join(',') });
    await swrQuery(key, async () => {
      try {
        if (!schoolIds.length) return [];
        const { data, error } = await supabase.from('classes').select('*').in('school_id', schoolIds).order('name');
        return error ? (getCached(key) || []) : (data || []);
      } catch (error) {
        return getCached(key) || [];
      }
    }, async (data, meta) => {
      if (activeEncView !== 'fiche-synthese') return;
      const classes = data || [];
      const selectedSchool = schools.some(s => String(s.id) === String(previousSchool)) ? previousSchool : '';
      const schoolClasses = selectedSchool
        ? classes.filter(c => String(c.school_id) === String(selectedSchool))
        : [];
      const teacherNamesByClass = await fetchClassTeacherNames(supabase, schoolClasses);
      selectedClass = schoolClasses.some(c => String(c.id) === String(previousClass)) ? previousClass : '';
      viewContainer.innerHTML = `
        <div class="card">
          <style>${BILAN_FIXED_SHEET_CSS}@media print{.fiche-synthese-a4 .synthese-sheet .synthese-header{height:55px!important;min-height:55px!important;max-height:55px!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table{table-layout:fixed!important;width:100%!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table th,.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table td{font-size:7.5px!important;line-height:1.1!important;padding:1.5px 2px!important}.fiche-synthese-a4 .synthese-sheet .synthese-signatures{margin-top:6px!important}}</style>
          <h3>Fiche Synthèse Trimestrielle</h3>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:240px">
              <label>École</label>
              <select id="fsSchool">
                <option value="" ${selectedSchool ? '' : 'selected'}>-- Choisir une école --</option>
                ${schools.map(s => `<option value="${esc(s.id)}" ${selectedSchool === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:220px">
              <label>Classe</label>
              <select id="fsClass"${selectedSchool ? '' : ' disabled'}>
                <option value="">-- Choisir une classe --</option>
                ${schoolClasses.map(c => {
                  const teachers = teacherNamesByClass[String(c.id)] || [];
                  const label = [formatClassName(c), teachers.length ? teachers.join(', ') : 'Enseignant non assigné'].join(' — ');
                  return `<option value="${esc(c.id)}" ${selectedClass === c.id ? 'selected' : ''}>${esc(label)}</option>`;
                }).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:150px">
              <label>Trimestre</label>
              <select id="fsTerm"${selectedClass ? '' : ' disabled'}>
                <option value="1" ${previousTerm === '1' ? 'selected' : ''}>1er Trimestre</option>
                <option value="2" ${previousTerm === '2' ? 'selected' : ''}>2e Trimestre</option>
                <option value="3" ${previousTerm === '3' ? 'selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            <button class="btn" data-action="preview-quarterly-synth" style="margin-bottom:2px">👁 Aperçu</button>
            <button class="btn" data-action="fiche-excel" style="margin-bottom:2px">📥 Exporter en Excel</button>
            <button class="btn" data-action="fs-synth-pdf" style="margin-bottom:2px">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="fs-synth-word" style="margin-bottom:2px">📝 Exporter en Word (.doc)</button>
          </div>
        </div>
        <div class="card" style="margin-top:16px">
          <div id="fsSheet"><p style="color:#64748b">Sélectionnez une classe pour afficher la fiche.</p></div>
        </div>`;
      const fsSchool = viewContainer.querySelector('#fsSchool');
      const fsClass = viewContainer.querySelector('#fsClass');
      const fsTerm = viewContainer.querySelector('#fsTerm');
      if (fsSchool) fsSchool.addEventListener('change', renderEncFicheSynthese);
      if (fsClass) fsClass.addEventListener('change', () => {
        if (fsTerm) fsTerm.disabled = !fsClass.value;
        renderFsSheet();
      });
      if (fsTerm) fsTerm.addEventListener('change', renderFsSheet);
      wireWordExportButton(
        viewContainer.querySelector('[data-action="fs-synth-word"]'),
        () => viewContainer.querySelector('#fsSheet'),
        () => `fiche_synthese_T${viewContainer.querySelector('#fsTerm')?.value || '1'}.doc`,
        'Fiche Synthèse Trimestrielle',
        { orientation: 'portrait' }
      );
    });
    if (selectedClass) await renderFsSheet();
  }

  async function renderFsSheet() {
    const classId = viewContainer.querySelector('#fsClass')?.value;
    const term = parseInt(viewContainer.querySelector('#fsTerm')?.value || '1', 10);
    const sheetEl = viewContainer.querySelector('#fsSheet');
    if (!sheetEl) return;
    if (!classId) { currentEncQuarterly = null; currentEncQuarterlySheetId = null; sheetEl.innerHTML = '<p style="color:#64748b">Sélectionnez une classe.</p>'; return; }
    const key = cacheKey('synthese', {
      sheet: 'enc_fs', classId, term, schoolYear: state.activeSchoolYear || ''
    });
    await swrQuery(key, async () => {
      try {
        const { data: cls } = await supabase.from('classes').select('*').eq('id', classId).single();
        if (!cls) return { cls: null };
        // Lectures indépendantes de la fiche : une seule attente.
        const [studentsRes, matieresRes, notesRes, schoolRes, teachersRes, conseil, pai, visaRes] = await Promise.all([
          supabase.from('students').select('*').eq('class_id', classId).order('full_name'),
          supabase.from('matieres').select('*').eq('class_id', classId),
          supabase.from('notes').select('*').eq('classe_id', classId),
          cls.school_id ? supabase.from('schools').select('name').eq('id', cls.school_id).single() : Promise.resolve({ data: null }),
          fetchClassTeacherProfiles(supabase, classId, cls).catch(() => ({ data: [] })),
          fetchSchoolConseilByClass(supabase, cls.school_id).catch(() => ({})),
          Promise.resolve(loadPaiForEncadreur(classId, term, cls.school_id, cls.year || cls.annee_scolaire || state.activeSchoolYear || '')),
          supabase.from('registre_configs').select('visa_directeur').eq('classe_id', classId)
        ]);
        const students = sortStudents(studentsRes.data || []);
        const notes = notesRes.data || [];
        let subjects = (cls.subjects || []).map(s => ({ id: s.id, name: s.name, max: s.max, coef: s.coef || 1 }));
        if (matieresRes.data && matieresRes.data.length) {
          subjects = matieresRes.data.map(m => ({ id: m.id, name: m.nom, max: m.bareme, coef: m.coefficient != null ? m.coefficient : 1 }));
        }
        const schoolName = (schoolRes.data && schoolRes.data.name) || '';
        let teacherSigners = (teachersRes.data || []).map(link => link.profiles)
          .filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
        if (!teacherSigners.length && cls.titulaire_id) {
          const { data: t } = await supabase.from('profiles').select('id,full_name,signature_url').eq('id', cls.titulaire_id).single().catch(() => ({ data: null }));
          if (t) teacherSigners = [t];
        }
        const visaDirecteur = (visaRes.data || []).map(config => config.visa_directeur).find(Boolean) || '';
        // Ces lectures dépendent des résultats précédents, mais sont lancées ensemble.
        const [effectifs, directorCtx, attendanceResult] = await Promise.all([
          loadEffectifs(supabase, classId, term, computeEffectifDefaults(students, notes, term)),
          directorStampContext(supabase, { schoolId: cls.school_id, name: visaDirecteur, schoolName }).catch(() => ({})),
          fetchBilanAttendanceRate(supabase, {
            classId, schoolId: cls.school_id,
            schoolYear: cls.year || cls.annee_scolaire || state.activeSchoolYear, cls, students
          }).then(rate => ({ rate })).catch(() => ({ rate: null }))
        ]);
        return {
          cls,
          term,
          schoolName,
          students,
          subjects,
          notes,
          teacherSigners,
          conseilByClass: conseil || {},
          pai,
          visaDirecteur,
          effectifs,
          directorCtx: directorCtx || {},
          attendanceRate: attendanceResult.rate != null ? attendanceResult.rate : null
        };
      } catch (error) {
        return getCached(key) || { cls: null };
      }
    }, (data, meta) => {
      if ((activeEncView !== 'fiche-synthese' || viewContainer.querySelector('#fsClass')?.value !== classId)) return;
      const target = viewContainer.querySelector('#fsSheet');
      if (!target) return;
      if (!data.cls) {
        currentEncQuarterly = null;
        currentEncQuarterlySheetId = null;
        target.innerHTML = '';
        return;
      }
      const cls = data.cls;
      const students = data.students || [];
      const notes = data.notes || [];
      const subjects = data.subjects || [];
      const termValue = data.term || term;
      const schoolName = data.schoolName || '';
      const teacherSigners = data.teacherSigners || [];
      const visaDirecteur = data.visaDirecteur || '';
      const directorCtx = data.directorCtx || {};
      const visaDirecteurSignatureUrl = directorCtx.signatureUrl
        || (actualProfile.role === 'directeur' && profileMatchesVisa(visaDirecteur, actualProfile)
          ? signatureUrlForProfile(actualProfile)
          : '');
      currentEncQuarterly = {
        cls, schoolName, students, subjects, notes, term: termValue, pai: data.pai, effectifs: data.effectifs
      };
      currentEncQuarterlySheetId = 'fsSheet';
      target.innerHTML = `<div class="fiche-synthese-preview"><div id="syntheseSheet" class="fiche-synthese-a4">${renderBilanTrimestrielHTML({
        schoolName, cls, students, subjects, notes, term: termValue, pai: data.pai,
        teacherNames: teacherSigners.map(person => person.full_name), teacherSigners,
        conseilByClass: data.conseilByClass || {}, visaDirecteur, visaDirecteurSignatureUrl,
        directorStampSVG: directorCtx.stampHTML, directorName: directorCtx.profile ? directorCtx.profile.full_name : '',
        effectifs: data.effectifs, editable: false, activeSchoolYear: state.activeSchoolYear,
        attendanceRate: data.attendanceRate
      })}</div></div>`;
      centerBilanClassHeading(target);
    });
  }

  async function renderEcoles() {
    currentEncQuarterly = null;
    currentEncQuarterlySheetId = null;
    const previousSchoolId = selectedSchoolId;
    const key = cacheKey('profiles', { sheet: 'enc_ecoles', school_id: previousSchoolId || '' });
    await swrQuery(key, async () => {
      try {
        const schools = await getFollowedSchools();
        if (!schools.length) return { schools: [] };
        const selected = schools.find(s => s.id === previousSchoolId) || schools[0];
        const [tituRes, classRes, stuRes] = await Promise.all([
          supabase.from('profiles').select(PROFILE_DIRECTORY_COLUMNS)
            .eq('school_id', selected.id).in('role', ['titulaire', 'directeur']).order('full_name'),
          supabase.from('classes').select('*').eq('school_id', selected.id).order('name'),
          supabase.from('students').select('*').eq('school_id', selected.id)
        ]);
        return {
          schools,
          selectedId: selected.id,
          titulaires: tituRes.data || [],
          classes: classRes.data || [],
          students: stuRes.data || []
        };
      } catch (error) {
        return getCached(key) || { schools: [] };
      }
    }, (data, meta) => {
      if (activeEncView !== 'ecoles' || (selectedSchoolId && data.selectedId && selectedSchoolId !== data.selectedId)) return;
      encadreurSchools = data.schools || [];
      if (!encadreurSchools.length) {
        viewContainer.innerHTML = '<div class="empty">Aucune école n’est assignée à votre zone d’encadrement. Modifiez vos écoles dans ⚙️ Paramètres → Mon Profil.</div>';
        return;
      }
      selectedSchoolId = data.selectedId || encadreurSchools[0].id;
      const school = encadreurSchools.find(s => s.id === selectedSchoolId) || encadreurSchools[0];
      const titulaires = data.titulaires || [];
      const classes = data.classes || [];
      const students = sortStudents(data.students || []);
      const activeStudents = students.filter(isActiveEncStudent);
      const boys = activeStudents.filter(s => s.gender === 'M').length;
      const girls = activeStudents.filter(s => s.gender === 'F').length;

      const perClass = {};
      activeStudents.forEach(s => {
        perClass[s.class_id] = perClass[s.class_id] || { boys: 0, girls: 0, total: 0 };
        perClass[s.class_id].total++;
        if (s.gender === 'M') perClass[s.class_id].boys++;
        else if (s.gender === 'F') perClass[s.class_id].girls++;
      });
      const tituName = {};
      titulaires.forEach(t => { tituName[t.id] = t.full_name; });
      const classOfTeacher = {};
      classes.forEach(c => {
        if (c.titulaire_id) classOfTeacher[c.titulaire_id] = formatClassName(c);
      });

      viewContainer.innerHTML = `
        <div class="card">
          ${guideBannerHTML({ key: 'enc-ecoles', text: 'choisissez une école puis une classe pour suivre ses effectifs en un coup d’œil.' })}
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px">
            <h3 style="margin:0">Écoles de la CEB (${encadreurSchools.length})</h3>
            <div class="form-group" style="margin:0;min-width:240px">
              <label>École</label>
              <select id="encSchool">
                ${encadreurSchools.map(s => `<option value="${esc(s.id)}" ${s.id === school.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          ${kpiCardsHTML([
            { icon: '👥', label: 'Effectif total', value: activeStudents.length, tone: 'green', color: '#15803d' },
            { icon: '👦', label: 'Garçons', value: boys, tone: 'sky', color: '#0f172a' },
            { icon: '👧', label: 'Filles', value: girls, tone: 'green', color: '#dc2626' }
          ])}
          ${roleHomeGridHTML([
            { view: 'registre', icon: '📅', label: "Registre d'appel", hint: 'Arrêt mensuel' },
            { view: 'fiche-synthese', icon: '📋', label: 'Fiche Synthèse', hint: 'Par classe' },
            { view: 'class-synthese', icon: '📊', label: 'Synoptique de la classe', hint: 'Par classe' },
            { view: 'school-synthese', icon: '📊', label: "Synoptique de l'école", hint: 'Par école' },
            { view: 'ceb-synthese', icon: '📊', label: 'Synthèse CEB', hint: 'CP · CE · CM' },
            { view: 'examens-blancs', icon: '🎓', label: 'Examens Blancs', hint: 'CM1 / CM2' },
            { view: 'bilan-examens-blancs', icon: '📊', label: 'Bilan Examens Blancs', hint: 'CEB' },
            { view: 'proposition', icon: '🎓', label: "Proposition fin d'année", hint: 'Conseil' }
          ])}
        </div>

        <div class="card" style="margin-top:16px">
          <h3>Titulaires de ${esc(school.name)}</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>N°</th><th>Nom et Prénom</th><th>Classe tenue</th><th>WhatsApp</th></tr></thead>
              <tbody>
                ${titulaires.map((t, i) => {
                  const phone = (t.whatsapp || t.whatsapp_phone || '').replace('+', '');
                  return `<tr><td>${i + 1}</td><td><strong>${esc(t.full_name)}</strong></td><td>${esc(classOfTeacher[t.id] || '—')}</td><td>${phone ? `<a href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener">${esc(t.whatsapp || t.whatsapp_phone)}</a>` : '—'}</td></tr>`;
                }).join('') || '<tr><td colspan="4">Aucun titulaire</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card landscape-sheet wide-sheet" style="margin-top:16px">
          <h3>Classes & effectifs — ${esc(school.name)}</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>N°</th><th>Classe</th><th>Titulaire</th><th>G</th><th>F</th><th>Total</th></tr></thead>
              <tbody>
                ${classes.map((c, i) => {
                  const p = perClass[c.id] || { boys: 0, girls: 0, total: 0 };
                  return `<tr><td>${i + 1}</td><td><strong>${esc(formatClassName(c))}</strong></td><td>${c.titulaire_id ? esc(tituName[c.titulaire_id] || '—') : '—'}</td><td>${p.boys}</td><td>${p.girls}</td><td><strong>${p.total}</strong></td></tr>`;
                }).join('') || '<tr><td colspan="6">Aucune classe</td></tr>'}
                <tr style="background:#f8fafc;font-weight:700">
                  <td></td><td>Total</td><td></td><td>${boys}</td><td>${girls}</td><td>${activeStudents.length}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card" style="margin-top:16px">
          <style>${BILAN_FIXED_SHEET_CSS}@media print{.fiche-synthese-a4 .synthese-sheet .synthese-header{height:55px!important;min-height:55px!important;max-height:55px!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table{table-layout:fixed!important;width:100%!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table th,.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table td{font-size:7.5px!important;line-height:1.1!important;padding:1.5px 2px!important}.fiche-synthese-a4 .synthese-sheet .synthese-signatures{margin-top:6px!important}}</style>
          <h3>Fiche Synthèse Trimestrielle — ${esc(school.name)}</h3>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:240px">
              <label>Classe</label>
              <select id="encSynthClass">
                <option value="">-- Choisir une classe --</option>
                ${classes.map(c => `<option value="${esc(c.id)}">${esc(formatClassName(c))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:150px">
              <label>Trimestre</label>
              <select id="encSynthTerm">
                <option value="1">1er Trimestre</option>
                <option value="2">2e Trimestre</option>
                <option value="3">3e Trimestre</option>
              </select>
            </div>
            <button class="btn" data-action="preview-quarterly-synth" style="margin-bottom:2px">👁 Aperçu</button>
            <button class="btn" data-action="fiche-excel" style="margin-bottom:2px">📥 Exporter en Excel</button>
            <button class="btn" data-action="enc-school-synth-pdf" style="margin-bottom:2px">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="enc-school-synth-word" style="margin-bottom:2px">📝 Exporter en Word (.doc)</button>
          </div>
          <div id="encSynthSheet" style="margin-top:12px">
            <p style="color:#64748b">Sélectionnez une classe pour afficher la fiche de synthèse.</p>
          </div>
        </div>

        </div>
      `;
      wireWordExportButton(
        viewContainer.querySelector('[data-action="enc-school-synth-word"]'),
        () => viewContainer.querySelector('#encSynthSheet'),
        () => `fiche_synthese_${selectedSchoolId || 'ecole'}_T${viewContainer.querySelector('#encSynthTerm')?.value || '1'}.doc`,
        'Fiche Synthèse Trimestrielle',
        { orientation: 'portrait' }
      );
    });
  }

  async function renderEncClassSynoptique() {
    const followedSchools = await getFollowedSchools();
    if (!followedSchools.length) {
      viewContainer.innerHTML = '<div class="empty">Aucune école attribuée à votre compte.</div>';
      return;
    }
    if (!followedSchools.some(school => String(school.id) === String(encClsSynSchoolId))) {
      encClsSynSchoolId = followedSchools[0].id;
      encClsSynClassId = '';
    }
    const selectedSchool = followedSchools.find(school => String(school.id) === String(encClsSynSchoolId)) || followedSchools[0];
    const allClasses = await loadSchoolClasses(selectedSchool.id);
    const levelOrder = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];
    const orderedClasses = allClasses
      .filter(cls => levelOrder.includes(extractClassLevel(cls)))
      .sort((left, right) => levelOrder.indexOf(extractClassLevel(left)) - levelOrder.indexOf(extractClassLevel(right)));
    const classes = orderedClasses.length ? orderedClasses : allClasses;
    if (!classes.some(cls => String(cls.id) === String(encClsSynClassId))) {
      encClsSynClassId = classes[0]?.id || '';
    }
    const selectedClass = classes.find(cls => String(cls.id) === String(encClsSynClassId)) || classes[0];
    if (!selectedClass) {
      viewContainer.innerHTML = '<div class="empty">Aucune classe enregistrée dans cette école.</div>';
      return;
    }
    const term = encClsSynTerm;
    try {
      const { schools: loadedSchools, classesData } = await loadSynoptiqueSchoolsData(supabase, [selectedSchool.id]);
      const schoolData = (loadedSchools || []).find(row => String(row.id) === String(selectedSchool.id)) || selectedSchool;
      const classRow = (classesData || []).find(item => item && item.cls && String(item.cls.id) === String(selectedClass.id));
      const scopedClasses = classRow ? [classRow] : [];
      const className = formatClassName(selectedClass);
      const computed = computeTableauSynoptique({ schools: [schoolData], classesData: scopedClasses, term });
      const scopeKey = 'enc_classe';
      const commentScopeKey = `enc_classe_${selectedClass.id}_T${term}_${state.activeSchoolYear || ''}`;
      const selected = loadSelectedDisciplines(scopeKey);
      const toList = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.data)) ? x.data : (x instanceof Set) ? Array.from(x) : (x && typeof x === 'object') ? Object.values(x) : [];
      const evaluatedSubjectNormIds = computeEvaluatedDisciplines(toList(scopedClasses), term);
      const renderArgs = {
        computed,
        activeSchoolYear: state.activeSchoolYear || '',
        isSingleSchool: true,
        schoolName: schoolData.name,
        className,
        signerTitle: "L'Encadreur Pédagogique",
        signerName: encadreurSigners.length ? (actualProfile.full_name || '') : '',
        signerProfile: encadreurSigners.length ? actualProfile : null,
        evaluatedSubjectNormIds
      };
      viewContainer.innerHTML = `
        <div class="card">
          <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="encClsSynSchool">École</label>
              <select id="encClsSynSchool">
                ${followedSchools.map(school => `<option value="${esc(school.id)}" ${String(school.id) === String(schoolData.id) ? 'selected' : ''}>${esc(school.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:190px">
              <label for="encClsSynClass">Classe</label>
              <select id="encClsSynClass">
                ${classes.map(cls => `<option value="${esc(cls.id)}" ${String(cls.id) === String(selectedClass.id) ? 'selected' : ''}>${esc(formatClassName(cls))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:170px">
              <label for="encClsSynTerm">Trimestre</label>
              <select id="encClsSynTerm">
                <option value="1" ${term === 1 ? 'selected' : ''}>1er Trimestre</option>
                <option value="2" ${term === 2 ? 'selected' : ''}>2e Trimestre</option>
                <option value="3" ${term === 3 ? 'selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            <button type="button" class="btn" id="encClsSynPreviewBtn">👁 Aperçu</button>
            <button type="button" class="btn secondary" id="encClsSynPdfBtn">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" id="encClsSynExcelBtn">📥 Exporter en Excel</button>
          </div>
          ${renderDisciplinesFilterBar(selected, evaluatedSubjectNormIds)}
        </div>
        <div id="encClsSynSheet" style="margin-top:16px">${renderTableauSynoptiqueHTML({ ...renderArgs, selectedDisciplines: selected, comments: loadSynoptiqueComments(commentScopeKey), editable: true })}</div>
      `;
      wireSynoptiqueInteractiveControls({
        container: viewContainer,
        sheetSelector: '#encClsSynSheet',
        scopeKey,
        commentScopeKey,
        getRenderArgs: () => renderArgs,
        pdfBtn: viewContainer.querySelector('#encClsSynPdfBtn'),
        excelBtn: viewContainer.querySelector('#encClsSynExcelBtn'),
        previewBtn: viewContainer.querySelector('#encClsSynPreviewBtn'),
        filenameBase: `synoptique_classe_${String(className || 'classe').replace(/\s+/g, '_')}_T${term}`
      });
      viewContainer.querySelector('#encClsSynSchool')?.addEventListener('change', event => {
        encClsSynSchoolId = event.target.value;
        encClsSynClassId = '';
        renderEncClassSynoptique();
      });
      viewContainer.querySelector('#encClsSynClass')?.addEventListener('change', event => {
        encClsSynClassId = event.target.value;
        renderEncClassSynoptique();
      });
      viewContainer.querySelector('#encClsSynTerm')?.addEventListener('change', event => {
        encClsSynTerm = Number(event.target.value) || 1;
        renderEncClassSynoptique();
      });
    } catch (error) {
      viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger le synoptique de la classe : ${esc(error.message || error)}</div>`;
    }
  }

  async function renderEncCebSynthese() {
    try {
      await mountCebSynoptiqueView({
        container: viewContainer,
        supabase,
        state,
        term: encCebSynTerm,
        signerTitle: "L'Encadreur Pédagogique",
        signerName: actualProfile.full_name || '',
        signatureUrl: signatureUrlForProfile(actualProfile) || '',
        isActive: () => activeEncView === 'ceb-synthese',
        onTermChange: value => { encCebSynTerm = value; renderEncCebSynthese(); }
      });
    } catch (error) {
      viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger la Synthèse CEB : ${esc(error.message || error)}</div>`;
    }
  }

  async function renderEncSynoptique() {
    const followedSchools = await getFollowedSchools();
    if (!followedSchools.length) {
      viewContainer.innerHTML = '<div class="empty">Aucune école attribuée à votre compte.</div>';
      return;
    }
    if (!followedSchools.some(school => String(school.id) === String(encSynSchoolId))) {
      encSynSchoolId = followedSchools[0].id;
    }
    const selectedSchool = followedSchools.find(school => String(school.id) === String(encSynSchoolId)) || followedSchools[0];
    const term = encSynTerm;
    const key = cacheKey('synthese', { sheet: 'enc_synoptique', school_id: selectedSchool.id, term });
    await swrQuery(key, async () => {
      try {
        const data = await loadSynoptiqueSchoolsData(supabase, [selectedSchool.id]);
        return { ...data, school: (data.schools || []).find(row => String(row.id) === String(selectedSchool.id)) || selectedSchool, term };
      } catch (error) {
        return { error: `Impossible de charger le synoptique de l'école : ${error.message || error}` };
      }
    }, data => {
      if (activeEncView !== 'school-synthese') return;
      if (data.error) {
        viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">${esc(data.error)}</div>`;
        return;
      }
      const schoolData = data.school || selectedSchool;
      const computed = computeTableauSynoptique({ schools: [schoolData], classesData: data.classesData || [], term });
      const scopeKey = 'enc';
      const commentScopeKey = `enc_${schoolData.id}_T${term}_${state.activeSchoolYear || ''}`;
      const selected = loadSelectedDisciplines(scopeKey);
      // Déterminé à partir des classes/notes déjà chargées : aucune requête
      // supplémentaire, aucun Promise → plus de `forEach is not a function`.
      const toList = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.data)) ? x.data : (x instanceof Set) ? Array.from(x) : (x && typeof x === 'object') ? Object.values(x) : [];
      const evaluatedSubjectNormIds = computeEvaluatedDisciplines(toList(data.classesData), term);

      const renderArgs = {
        computed,
        activeSchoolYear: state.activeSchoolYear || '',
        isSingleSchool: true,
        schoolName: schoolData.name,
        signerTitle: "L'Encadreur Pédagogique",
        signerName: encadreurSigners.length ? (actualProfile.full_name || '') : '',
        signerProfile: encadreurSigners.length ? actualProfile : null,
        evaluatedSubjectNormIds // new: pass evaluated subject normalised IDs
      };
      viewContainer.innerHTML = `
        <div class="card">
          <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="encSynSchool">École</label>
              <select id="encSynSchool">
                ${followedSchools.map(school => `<option value="${esc(school.id)}" ${String(school.id) === String(schoolData.id) ? 'selected' : ''}>${esc(school.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:170px">
              <label for="encSynTerm">Trimestre</label>
              <select id="encSynTerm">
                <option value="1" ${term === 1 ? 'selected' : ''}>1er Trimestre</option>
                <option value="2" ${term === 2 ? 'selected' : ''}>2e Trimestre</option>
                <option value="3" ${term === 3 ? 'selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            <button type="button" class="btn" id="encSynPreviewBtn">👁 Aperçu</button>
            <button type="button" class="btn secondary" id="encSynPdfBtn">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" id="encSynExcelBtn">📥 Exporter en Excel</button>
          </div>
          ${renderDisciplinesFilterBar(selected, evaluatedSubjectNormIds)}
        </div>
        <div id="encSynSheet" style="margin-top:16px">${renderTableauSynoptiqueHTML({ ...renderArgs, selectedDisciplines: selected, comments: loadSynoptiqueComments(commentScopeKey), editable: true })}</div>
      `;
      wireSynoptiqueInteractiveControls({
        container: viewContainer,
        sheetSelector: '#encSynSheet',
        scopeKey,
        commentScopeKey,
        getRenderArgs: () => renderArgs,
        pdfBtn: viewContainer.querySelector('#encSynPdfBtn'),
        excelBtn: viewContainer.querySelector('#encSynExcelBtn'),
        previewBtn: viewContainer.querySelector('#encSynPreviewBtn'),
        filenameBase: `tableau_synoptique_${String(schoolData.name || 'ecole').replace(/\s+/g, '_')}_T${term}`
      });
      viewContainer.querySelector('#encSynSchool')?.addEventListener('change', event => {
        encSynSchoolId = event.target.value;
        renderEncSynoptique();
      });
      viewContainer.querySelector('#encSynTerm')?.addEventListener('change', event => {
        encSynTerm = Number(event.target.value) || 1;
        renderEncSynoptique();
      });
    });
  }

  async function renderEncSynthese() {
    const classId = viewContainer.querySelector('#encSynthClass')?.value;
    const term = parseInt(viewContainer.querySelector('#encSynthTerm')?.value || '1', 10);
    const sheetEl = viewContainer.querySelector('#encSynthSheet');
    if (!sheetEl) return;
    if (!classId) { currentEncQuarterly = null; currentEncQuarterlySheetId = null; sheetEl.innerHTML = '<p style="color:#64748b">Sélectionnez une classe.</p>'; return; }
    const key = cacheKey('synthese', {
      sheet: 'enc_synthese', classId, term, schoolYear: state.activeSchoolYear || ''
    });
    await swrQuery(key, async () => {
      try {
        const { data: cls } = await supabase.from('classes').select('*').eq('id', classId).single();
        if (!cls) return { cls: null };
        const [studentsRes, matieresRes, notesRes, schoolRes, teachersRes, conseil, pai, visaRes] = await Promise.all([
          supabase.from('students').select('*').eq('class_id', classId).order('full_name'),
          supabase.from('matieres').select('*').eq('class_id', classId),
          supabase.from('notes').select('*').eq('classe_id', classId),
          cls.school_id ? supabase.from('schools').select('name').eq('id', cls.school_id).single() : Promise.resolve({ data: null }),
          fetchClassTeacherProfiles(supabase, classId, cls).catch(() => ({ data: [] })),
          fetchSchoolConseilByClass(supabase, cls.school_id).catch(() => ({})),
          Promise.resolve(loadPaiForEncadreur(classId, term, cls.school_id, cls.year || cls.annee_scolaire || state.activeSchoolYear || '')),
          supabase.from('registre_configs').select('visa_directeur').eq('classe_id', classId)
        ]);
        const students = sortStudents(studentsRes.data || []);
        const notes = notesRes.data || [];
        let subjects = (cls.subjects || []).map(s => ({ id: s.id, name: s.name, max: s.max, coef: s.coef || 1 }));
        if (matieresRes.data && matieresRes.data.length) {
          subjects = matieresRes.data.map(m => ({ id: m.id, name: m.nom, max: m.bareme, coef: m.coefficient != null ? m.coefficient : 1 }));
        }
        const schoolName = (schoolRes.data && schoolRes.data.name) || '';
        let teacherSigners = (teachersRes.data || []).map(link => link.profiles)
          .filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
        if (!teacherSigners.length && cls.titulaire_id) {
          const { data: t } = await supabase.from('profiles').select('id,full_name,signature_url').eq('id', cls.titulaire_id).single().catch(() => ({ data: null }));
          if (t) teacherSigners = [t];
        }
        const visaDirecteur = (visaRes.data || []).map(config => config.visa_directeur).find(Boolean) || '';
        const [effectifs, directorCtx, attendanceResult] = await Promise.all([
          loadEffectifs(supabase, classId, term, computeEffectifDefaults(students, notes, term)),
          directorStampContext(supabase, { schoolId: cls.school_id, name: visaDirecteur, schoolName }).catch(() => ({})),
          fetchBilanAttendanceRate(supabase, {
            classId, schoolId: cls.school_id,
            schoolYear: cls.year || cls.annee_scolaire || state.activeSchoolYear, cls, students
          }).then(rate => ({ rate })).catch(() => ({ rate: null }))
        ]);
        return {
          cls,
          term,
          schoolName,
          students,
          subjects,
          notes,
          teacherSigners,
          conseilByClass: conseil || {},
          pai,
          visaDirecteur,
          effectifs,
          directorCtx: directorCtx || {},
          attendanceRate: attendanceResult.rate != null ? attendanceResult.rate : null
        };
      } catch (error) {
        return getCached(key) || { cls: null };
      }
    }, (data, meta) => {
      if (activeEncView !== 'ecoles' && activeEncView !== 'fiche-synthese') return;
      if (viewContainer.querySelector('#encSynthClass')?.value !== classId) return;
      const target = viewContainer.querySelector('#encSynthSheet');
      if (!target) return;
      if (!data.cls) {
        currentEncQuarterly = null;
        currentEncQuarterlySheetId = null;
        target.innerHTML = '';
        return;
      }
      const cls = data.cls;
      const students = data.students || [];
      const notes = data.notes || [];
      const subjects = data.subjects || [];
      const termValue = data.term || term;
      const schoolName = data.schoolName || '';
      const teacherSigners = data.teacherSigners || [];
      const visaDirecteur = data.visaDirecteur || '';
      const directorCtx = data.directorCtx || {};
      const visaDirecteurSignatureUrl = directorCtx.signatureUrl
        || (actualProfile.role === 'directeur' && profileMatchesVisa(visaDirecteur, actualProfile)
          ? signatureUrlForProfile(actualProfile)
          : '');
      currentEncQuarterly = {
        cls, schoolName, students, subjects, notes, term: termValue, pai: data.pai, effectifs: data.effectifs
      };
      currentEncQuarterlySheetId = 'encSynthSheet';
      target.innerHTML = `<div class="fiche-synthese-preview"><div id="syntheseSheet" class="fiche-synthese-a4">${renderBilanTrimestrielHTML({
        schoolName, cls, students, subjects, notes, term: termValue, pai: data.pai,
        teacherNames: teacherSigners.map(person => person.full_name), teacherSigners,
        conseilByClass: data.conseilByClass || {}, visaDirecteur, visaDirecteurSignatureUrl,
        directorStampSVG: directorCtx.stampHTML, directorName: directorCtx.profile ? directorCtx.profile.full_name : '',
        effectifs: data.effectifs, editable: false, activeSchoolYear: state.activeSchoolYear,
        attendanceRate: data.attendanceRate
      })}</div></div>`;
      centerBilanClassHeading(target);
    });
  }

  async function renderSynthese() {
    const schools = await getFollowedSchools();
    const schoolIds = (schools || []).map(school => school.id);
    const key = cacheKey('exam_blancs', { sheet: 'enc_synthese_exams', school_ids: schoolIds.join(',') });
    await swrQuery(key, async () => {
      try {
        if (!schoolIds.length) return { schools, rows: [], totalComposed: 0, totalStudents: 0 };
        // Une seule requête par table, puis regroupement en JavaScript.
        const { data: classes } = await supabase.from('classes').select('*').in('school_id', schoolIds);
        const cmClasses = (classes || []).filter(cls => ['CM1', 'CM2'].includes(cls.level));
        const cmIds = cmClasses.map(cls => cls.id);
        let exams = [];
        if (cmIds.length) {
          const result = await supabase.from('exam_blancs').select('*').in('class_id', cmIds);
          exams = result.data || [];
        }
        const examIds = exams.map(exam => exam.id);
        const studentsByExam = new Map();
        if (examIds.length) {
          const result = await supabase
            .from('exam_blanc_students')
            .select('exam_blanc_id,composed,students(gender)')
            .in('exam_blanc_id', examIds);
          (result.data || []).forEach(entry => {
            const key = String(entry.exam_blanc_id);
            if (!studentsByExam.has(key)) studentsByExam.set(key, []);
            studentsByExam.get(key).push(entry);
          });
        }
        const classById = new Map(cmClasses.map(cls => [String(cls.id), cls]));
        const schoolById = new Map((schools || []).map(school => [String(school.id), school]));
        let totalComposed = 0, totalStudents = 0;
        const rows = [];
        exams.forEach(exam => {
          const cls = classById.get(String(exam.class_id));
          if (!cls) return;
          const list = studentsByExam.get(String(exam.id)) || [];
          const composedG = list.filter(x => x.composed && x.students && x.students.gender === 'M').length;
          const composedF = list.filter(x => x.composed && x.students && x.students.gender === 'F').length;
          const composed = composedG + composedF;
          totalComposed += composed;
          totalStudents += list.length;
          rows.push({
            school: schoolById.get(String(cls.school_id)) || {},
            cls, exam, composedG, composedF, composed, total: list.length
          });
        });
        return { schools, rows, totalComposed, totalStudents };
      } catch (error) {
        return getCached(key) || { schools, rows: [], totalComposed: 0, totalStudents: 0 };
      }
    }, (data, meta) => {
      if (activeEncView !== 'synthese') return;
      const rows = data.rows || [];
      const totalComposed = data.totalComposed || 0;
      const totalStudents = data.totalStudents || 0;
      viewContainer.innerHTML = `
        <div class="card">
          <h3>Examens Blancs (CM1/CM2) & Synthèse</h3>
          <div class="stat-row">
            <div class="stat-box"><strong>${totalComposed}</strong><span>Ont composé</span></div>
            <div class="stat-box"><strong>${totalStudents}</strong><span>Élèves évalués</span></div>
            <div class="stat-box"><strong>${formatPct(totalStudents ? (totalComposed / totalStudents) * 100 : 0)}</strong><span>Taux de composition</span></div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>École</th><th>Classe</th><th>Examen</th><th>G composent</th><th>F composent</th><th>Total composé</th></tr></thead>
              <tbody>
                ${rows.map(r => `
                  <tr>
                    <td>${esc(r.school.name || '')}</td>
                    <td>${esc(formatClassName(r.cls))}</td>
                    <td>${esc(r.exam.name)}</td>
                    <td>${r.composedG}</td>
                    <td>${r.composedF}</td>
                    <td><strong>${r.composed}/${r.total}</strong></td>
                  </tr>
                `).join('') || '<tr><td colspan="6">Aucun examen blanc enregistré.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
      // Stocker pour l'export
      viewContainer._syntheseRows = rows;
    });
  }

  function exportSyntheseCSV() {
    const rows = viewContainer._syntheseRows || [];
    if (!rows.length) { alert('Aucune donnée à exporter. Ouvrez la synthèse.'); return; }
    const csv = [['École', 'Classe', 'Examen', 'G composent', 'F composent', 'Total composé', 'Total']];
    rows.forEach(r => csv.push([r.school.name, formatClassName(r.cls), r.exam.name, r.composedG, r.composedF, r.composed, r.total]));
    const content = csv.map(r => r.map(c => {
      const str = String(c == null ? '' : c);
      return /[",\n;]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
    }).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'synthese_examens_blancs.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  container.querySelector('[data-action="export-synthese"]')?.addEventListener('click', exportSyntheseCSV);

  renderSubView('ecoles');
}