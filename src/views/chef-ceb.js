/** Espace Chef de la CEB : consultation centralisée des fiches, registres et agents. */
import { esc, formatClassName, formatPct } from '../utils/format.js';
import { isActiveStudent, sortStudents, studentFullName } from '../utils/students.js';
import { downloadXLSX, exportPDF, printPage, wirePDFShareButton } from '../utils/export.js';
import { openPreview } from '../utils/preview.js';
import { BILAN_FIXED_SHEET_CSS, centerBilanClassHeading } from '../utils/bilan-a4.js';
import { getAgentEmployment, getAgentFunction, getAgentNameParts } from '../utils/agents.js';
import { mergeSchoolChoices, resolveOfficialSchoolName, schoolNameKey } from '../utils/schools.js';
import { fetchClassTeacherNames, fetchClassTeacherProfiles, fetchSchoolConseilByClass } from '../utils/teachers.js';
import { fetchBilanAttendanceRate } from '../utils/attendance.js';
import { directorStampContext, stampHTMLForProfile } from '../utils/stamp.js';
import { loadPaiRecord } from '../utils/pai.js';
import { profileMatchesVisa, signatureUrlForProfile } from '../utils/signature.js';
import {
  computeSubjectRows, renderBilanTrimestrielHTML, computeBilanNumbers,
  renderEffectifsToolbarHTML, syncPaiToolbarRate, findPaiSubjectRow, wirePaiToolbarAutoFill,
  wireEffectifsInputs
} from '../utils/synthese.js';
import {
  computeFinAnneeStats, exportPropositionXLSX, loadFinAnneeSignatureContext,
  loadPropositionRows, renderFinAnneeClosingSheetHTML, renderPropositionListHTML
} from '../utils/fin-annee.js';
import {
  EXAM_NUMBERS, EXAM_SCOPE_OPTIONS, computeExamRows, examBilanTitle, examLevelLabel, examNumberFromExam,
  examNumberLabel, examSessionLabel, examSyntheseCSVRows, renderExamEntryTable, renderExamSyntheseHTML,
  mountExamBilanCEBView
} from '../utils/examens-blancs.js';
import { normalizeExamSubjects, sportSubjectFor, loadSportRecords, computeSportRows, sportExamNotes, isMockExamEligibleClass } from '../utils/examens-blancs-sport.js';
import { computeEffectifDefaults, loadEffectifs } from '../utils/effectifs.js';
import { computeFicheArretMensuel, computeMonthlyRegister, renderFicheArretMensuelHTML, renderMonthlyRegisterTable, schoolMonths } from '../utils/registre.js';
import {
  computeTableauSynoptique, loadSynoptiqueSchoolsData, loadSelectedDisciplines, loadSynoptiqueComments,
  renderDisciplinesFilterBar, renderTableauSynoptiqueHTML, wireSynoptiqueInteractiveControls,
  computeEvaluatedDisciplines, mountCebSynoptiqueView
} from '../utils/tableau-synoptique.js';
import { swrQuery, cacheKey, cacheKeys, getCached } from '../utils/fastCache.js';
import { isMainAdmin, loadDirectoryProfiles, profilePostLabel } from '../utils/profileLite.js';
import { guideBannerHTML, installUIGuards, kpiCardsHTML, mountQuickActions, roleHomeGridHTML } from '../utils/ui.js';
import { mountMutuelleView } from './mutuelle.js';

installUIGuards();

const REGISTER_MONTHS = ['Octobre', 'Novembre', 'Décembre', 'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin'];

export function renderChefCEB(state) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';
  return `<div class="role-layout"><aside class="role-sidebar"><div class="role-brand"><strong>Éduc' Nakambé</strong><span>Chef CEB — ${esc(profile.full_name || '')}</span></div><nav class="role-nav" aria-label="Modules Chef de la CEB"><button class="nav-item active" data-view="fiches">📋 Fiche Synthèse</button><button class="nav-item" data-view="examens-blancs">📝 Examens Blancs</button><button class="nav-item" data-view="bilan-examens-blancs">📊 Bilan Examens Blancs CEB</button><button class="nav-item" data-view="synoptique">📊 Synoptique de l'école</button><button class="nav-item" data-view="ceb-synthese">📊 Synthèse CEB</button><button class="nav-item" data-view="registres">📅 Registre d'appel journalier &amp; Fiche d'arrêt mensuel</button><button class="nav-item" data-view="agents">👥 Liste de tous les agents de la CEB</button><button class="nav-item" data-view="directeurs">🏫 Liste des Directeurs et Contacts</button><button class="nav-item" data-view="fin-annee">🎓 Proposition de fin d'année</button><button class="nav-item" data-view="mutuelle">🤝 Mutuelle CEB</button><button class="nav-item" data-view="bureau-mutuelle">🤝 Bureau de la Mutuelle CEB</button></nav><div class="role-footer"><button class="btn-logout" onclick="window.logout()">🚪 Quitter</button></div></aside><div class="role-content"><header class="role-topbar"><div><span class="role-topbar-brand">Éduc' Nakambé</span><h1 id="pageTitle">Fiche Synthèse</h1><p id="pageSubtitle">Filtrée par École, Classe et Trimestre — lecture seule</p><span class="year-term-badge term-1" id="yearTermBadge">Année : ${esc(state.activeSchoolYear || '—')} <span class="yt-sep">|</span> <span class="yt-term">T1</span></span></div>
            <div class="term-buttons" style="display:flex;gap:6px;margin-left:12px;align-items:center">
              <button class="btn term-btn term-1 active" data-term="1" style="min-height:auto;padding:6px 10px;font-size:12px">1er Trimestre</button>
              <button class="btn term-btn term-2" data-term="2" style="min-height:auto;padding:6px 10px;font-size:12px">2e Trimestre</button>
              <button class="btn term-btn term-3" data-term="3" style="min-height:auto;padding:6px 10px;font-size:12px">3e Trimestre</button>
            </div></div></header><main class="role-main"><div id="viewContainer"></div></main></div></div>`;
}

export function setupChefCEB(container, state, render, supabase) {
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
      const activeView = container.querySelector('.nav-item.active')?.dataset.view || 'fiches';
      const navItem = container.querySelector(`.nav-item[data-view="${activeView}"]`);
      if (navItem) navItem.click();
    });
  });
  mountQuickActions(container.querySelector('.role-main'), [
    { view: 'fiches', label: '📋 Fiches' },
    { view: 'synoptique', label: '📊 Synoptique école' },
    { view: 'ceb-synthese', label: '📊 Synthèse CEB' },
    { view: 'registres', label: "📅 Registres" },
    { view: 'agents', label: '👥 Agents' },
    { view: 'directeurs', label: '🏫 Directeurs' }
  ]);
  const actualProfile = state.realProfile || state.profile || {};
  const stampProfile = { ...actualProfile, role: state.profile?.role || actualProfile.role };
  const chefStamp = stampHTMLForProfile(stampProfile, 'CEB de Bagré');
  let activeView = 'fiches', schools = [], selectedSchoolId = '', selectedClassId = '', selectedTerm = 1;
  let selectedMonth = REGISTER_MONTHS.includes(monthName()) ? monthName() : 'Octobre', registerMode = 'daily';
  let staffProfiles = [], staffSchools = [], staffClasses = [], staffSearch = '', staffSchoolFilter = '';
  let currentFiche = null, currentRegister = null, currentDirectors = [];
  let finAnneeProposition = null;
  let chefExamClassId = '', chefExamNumber = 1, chefExamLevel = 'Niveau CEB';
  let mutBureauProfiles = [], mutBureauSchools = [], mutBureauCurrent = [], mutBureauMessage = '', mutBureauRoleError = '';
  let mutPresSchoolId = '', mutTresSchoolId = '';
  const headings = {
    fiches: ['Fiche Synthèse', 'Filtrée par École, Classe et Trimestre — lecture seule'],
    synoptique: ["Synoptique de l'école", 'Résultats des évaluations harmonisées par sous-cycle — lecture seule'],
    'ceb-synthese': ['Synthèse CEB', 'Synthèse consolidée par division CP / CE / CM — toutes les écoles de la CEB'],
    registres: ["Registre d'appel journalier & Fiche d'arrêt mensuel", 'Filtrés par École, Classe et Mois'],
    agents: ['Liste de tous les agents de la CEB', 'Répertoire complet des agents et enseignants enregistrés'],
    directeurs: ['Liste des Directeurs et Contacts', 'Contacts des directeurs'],
    'fin-annee': ["Proposition de fin d'année", 'Liste nominative puis fiche statistique officielle — 3 signatures'],
    'examens-blancs': ['Examens Blancs CM1 / CM2', 'Consultation et Fiche Synthèse officielle par examen blanc'],
    'bilan-examens-blancs': ['Bilan Examens Blancs CEB', 'Une ligne par école — TOTAL CEB'],
    mutuelle: ['🤝 Mutuelle de la CEB', 'Cotisations, dons et arrêts — transparence totale'],
    'bureau-mutuelle': ['🤝 Bureau de la Mutuelle CEB', 'Désigner le Président(e) et le Trésorier(ère) par école']
  };
  function monthName() { const value = new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(new Date()); return value.charAt(0).toUpperCase() + value.slice(1); }
  function errorCard(error, label = 'charger les données') { return `<div class="card" role="alert" style="color:#b91c1c">Impossible de ${esc(label)} : ${esc(error?.message || error || 'Erreur inconnue')}</div>`; }
  function selectedSchool() { return schools.find(school => String(school.id) === String(selectedSchoolId)) || null; }
  function phoneOf(profile) { return profile.whatsapp || profile.whatsapp_phone || profile.telephone || '—'; }
  function agentGender(profile) { const value = String(profile.sexe || profile.gender || '').toUpperCase(); return value === 'M' || value === 'F' ? value : '—'; }
  function directorPhone(profile) { return profile.telephone || '—'; }
  function profileSchoolName(profile, list = staffSchools) { const id = profile.school_id || profile.ecole_id; return profile.ecole_nom || list.find(s => String(s.id) === String(id))?.name || (profile.structure && profile.structure !== 'CEB de Bagré' ? profile.structure : 'CEB de Bagré'); }
  function profileClassName(profile) { const cls = staffClasses.find(row => String(row.id) === String(profile.class_id || profile.classe_id)); return profile.classe_tenue || profile.classe_niveau || (cls ? formatClassName(cls) : '—'); }
  function printSheet(selector, title) { const sheet = viewContainer.querySelector(selector); if (sheet) openPreview({ title, html: sheet.innerHTML, onPrint: printPage }); }
  /** Accepte les lignes nues ou un résultat Supabase { data } déjà mis en cache. */
  function rowsOf(data) { return Array.isArray(data) ? data : (data && Array.isArray(data.data) ? data.data : []); }
  const schoolsCacheKey = cacheKey('schools', { scope: 'chef_ceb' });

  async function loadSchools() {
    await swrQuery(schoolsCacheKey, async () => {
      const result = await supabase.from('schools').select('id,name,ceb').order('name');
      if (result.error) throw result.error;
      return result.data || [];
    }, data => {
      schools = mergeSchoolChoices(rowsOf(data));
      if (!schools.some(s => String(s.id) === String(selectedSchoolId))) selectedSchoolId = (schools.find(s => !s.isFallback) || schools[0] || {}).id || '';
    });
  }
  async function loadClasses() {
    if (!selectedSchoolId || selectedSchool()?.isFallback) return [];
    const schoolId = selectedSchoolId;
    let rows = [];
    await swrQuery(cacheKeys.classes(schoolId), async () => {
      const result = await supabase.from('classes').select('*').eq('school_id', schoolId).order('name');
      if (result.error) throw result.error;
      return result.data || [];
    }, data => {
      rows = rowsOf(data);
      if (!rows.some(cls => String(cls.id) === String(selectedClassId))) selectedClassId = rows[0]?.id || '';
    });
    return rows;
  }
  function selectionControls({ term = false, month = false, schoolOptions = schools } = {}) {
    return `<div class="card no-print"><div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap"><div class="form-group" style="margin:0;min-width:250px"><label for="chefSchool">École</label><select id="chefSchool">${schoolOptions.map(s => `<option value="${esc(s.id)}"${String(s.id) === String(selectedSchoolId) ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div><div class="form-group" style="margin:0;min-width:220px"><label for="chefClass">Classe</label><select id="chefClass"><option value="">—</option></select></div>${term ? `<div class="form-group" style="margin:0;min-width:175px"><label for="chefTerm">Trimestre</label><select id="chefTerm"><option value="1"${selectedTerm === 1 ? ' selected' : ''}>Trimestre 1</option><option value="2"${selectedTerm === 2 ? ' selected' : ''}>Trimestre 2</option><option value="3"${selectedTerm === 3 ? ' selected' : ''}>Trimestre 3</option></select></div>` : ''}${month ? `<div class="form-group" style="margin:0;min-width:175px"><label for="chefMonth">Mois</label><select id="chefMonth">${REGISTER_MONTHS.map(m => `<option value="${esc(m)}"${m === selectedMonth ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></div>` : ''}</div></div>`;
  }
  function fillClasses(rows, teacherNamesByClass = null) { const select = viewContainer.querySelector('#chefClass'); if (select) select.innerHTML = rows.length ? rows.map(cls => { const teachers = teacherNamesByClass ? teacherNamesByClass[String(cls.id)] || [] : []; const label = teacherNamesByClass ? [formatClassName(cls), teachers.length ? teachers.join(', ') : 'Enseignant non assigné'].join(' — ') : formatClassName(cls); return `<option value="${esc(cls.id)}"${String(cls.id) === String(selectedClassId) ? ' selected' : ''}>${esc(label)}</option>`; }).join('') : '<option value="">Aucune classe enregistrée</option>'; }

  async function renderChefSynoptique() {
    try {
      await loadSchools();
      const usableSchools = schools.filter(school => !school.isFallback);
      if (!usableSchools.length) { viewContainer.innerHTML = '<div class="empty">Aucune école disponible.</div>'; return; }
      if (!usableSchools.some(school => String(school.id) === String(selectedSchoolId))) selectedSchoolId = usableSchools[0].id;
      const school = usableSchools.find(row => String(row.id) === String(selectedSchoolId)) || usableSchools[0];
      const term = selectedTerm;
      const { schools: loadedSchools, classesData } = await loadSynoptiqueSchoolsData(supabase, [school.id]);
      const schoolData = (loadedSchools || []).find(row => String(row.id) === String(school.id)) || school;
      const computed = computeTableauSynoptique({ schools: [schoolData], classesData, term });
      const scopeKey = 'chef_ceb';
      const commentScopeKey = `chef_ceb_${schoolData.id}_T${term}_${state.activeSchoolYear || ''}`;
      const selected = loadSelectedDisciplines(scopeKey);
      // Déterminé à partir des classes/notes déjà chargées : aucune requête
      // supplémentaire, aucun Promise → plus de `forEach is not a function`.
      const toList = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.data)) ? x.data : (x instanceof Set) ? Array.from(x) : (x && typeof x === 'object') ? Object.values(x) : [];
      const evaluatedSubjectNormIds = computeEvaluatedDisciplines(toList(classesData), term);

      const renderArgs = {
        computed,
        activeSchoolYear: state.activeSchoolYear || '',
        isSingleSchool: true,
        schoolName: schoolData.name,
        signerTitle: 'Le Chef de la CEB',
        signerName: actualProfile.full_name || '',
        signerProfile: actualProfile,
        stampHTML: chefStamp,
        evaluatedSubjectNormIds // new: pass evaluated subject normalised IDs
      };
      viewContainer.innerHTML = `
        <div class="card">
          <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:250px">
              <label for="chefSynSchool">École</label>
              <select id="chefSynSchool">${usableSchools.map(row => `<option value="${esc(row.id)}"${String(row.id) === String(schoolData.id) ? ' selected' : ''}>${esc(row.name)}</option>`).join('')}</select>
            </div>
            <div class="form-group" style="margin:0;min-width:175px">
              <label for="chefSynTerm">Trimestre</label>
              <select id="chefSynTerm">
                <option value="1"${term === 1 ? ' selected' : ''}>Trimestre 1</option>
                <option value="2"${term === 2 ? ' selected' : ''}>Trimestre 2</option>
                <option value="3"${term === 3 ? ' selected' : ''}>Trimestre 3</option>
              </select>
            </div>
            <button type="button" class="btn" id="chefSynPreviewBtn">👁 Aperçu</button>
            <button type="button" class="btn secondary" id="chefSynPdfBtn">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" id="chefSynExcelBtn">📥 Exporter en Excel</button>
          </div>
          ${renderDisciplinesFilterBar(selected, evaluatedSubjectNormIds)}
        </div>
        <div id="chefSynSheet" class="card" style="margin-top:16px">${renderTableauSynoptiqueHTML({ ...renderArgs, selectedDisciplines: selected, comments: loadSynoptiqueComments(commentScopeKey), editable: true })}</div>
      `;
      wireSynoptiqueInteractiveControls({
        container: viewContainer,
        sheetSelector: '#chefSynSheet',
        scopeKey,
        commentScopeKey,
        getRenderArgs: () => renderArgs,
        pdfBtn: viewContainer.querySelector('#chefSynPdfBtn'),
        excelBtn: viewContainer.querySelector('#chefSynExcelBtn'),
        previewBtn: viewContainer.querySelector('#chefSynPreviewBtn'),
        filenameBase: `tableau_synoptique_${String(schoolData.name || 'ecole').replace(/\s+/g, '_')}_T${term}`
      });
      viewContainer.querySelector('#chefSynSchool')?.addEventListener('change', event => {
        selectedSchoolId = event.target.value;
        selectedClassId = '';
        renderChefSynoptique();
      });
      viewContainer.querySelector('#chefSynTerm')?.addEventListener('change', event => {
        selectedTerm = Number(event.target.value) || 1;
        renderChefSynoptique();
      });
    } catch (error) { viewContainer.innerHTML = errorCard(error, "charger le synoptique de l'école"); }
  }

  async function renderChefCebSynthese() {
    try {
      await mountCebSynoptiqueView({
        container: viewContainer,
        supabase,
        state,
        term: selectedTerm,
        signerTitle: 'Le Chef de la CEB',
        signerName: actualProfile.full_name || '',
        signatureUrl: signatureUrlForProfile(actualProfile) || '',
        isActive: () => activeView === 'ceb-synthese',
        onTermChange: value => { selectedTerm = value; renderChefCebSynthese(); }
      });
    } catch (error) {
      viewContainer.innerHTML = errorCard(error, 'charger la Synthèse CEB');
    }
  }

  async function renderFiches() {
    try {
      await loadSchools();
      const currentCeb = String(actualProfile.ceb || 'CEB de Bagré').trim().toLocaleLowerCase('fr-FR').replace(/^ceb\s+de\s+/, '');
      const schoolOptions = schools.filter(school => {
        if (school.isFallback) return false;
        const schoolCeb = String(school.ceb || '').trim().toLocaleLowerCase('fr-FR').replace(/^ceb\s+de\s+/, '');
        return !schoolCeb || schoolCeb === currentCeb;
      });
      if (!schoolOptions.length) { viewContainer.innerHTML = '<div class="empty">Aucune école disponible dans la CEB.</div>'; return; }
      if (!schoolOptions.some(school => String(school.id) === String(selectedSchoolId))) selectedSchoolId = schoolOptions[0].id;
      const classes = await loadClasses();
      const teacherNamesByClass = await fetchClassTeacherNames(supabase, classes);
      viewContainer.innerHTML = `<style>${BILAN_FIXED_SHEET_CSS}@media print{.fiche-synthese-a4 .synthese-sheet .synthese-header{height:55px!important;min-height:55px!important;max-height:55px!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table{table-layout:fixed!important;width:100%!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table th,.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table td{font-size:7.5px!important;line-height:1.1!important;padding:1.5px 2px!important}.fiche-synthese-a4 .synthese-sheet .synthese-signatures{margin-top:6px!important}}</style>${guideBannerHTML({ key: 'chef-fiches', text: 'choisissez une école, une classe et un trimestre : la fiche se met à jour seule.' })}${roleHomeGridHTML([
        { view: 'synoptique', icon: '📊', label: "Synoptique de l'école", hint: 'Par sous-cycle' },
        { view: 'ceb-synthese', icon: '📊', label: 'Synthèse CEB', hint: 'CP · CE · CM' },
        { view: 'registres', icon: '📅', label: "Registre d'appel", hint: 'Arrêt mensuel' },
        { view: 'examens-blancs', icon: '📝', label: 'Examens Blancs', hint: 'CM1 / CM2' },
        { view: 'bilan-examens-blancs', icon: '📊', label: 'Bilan Examens Blancs', hint: 'TOTAL CEB' },
        { view: 'agents', icon: '👥', label: 'Agents de la CEB', hint: 'Annuaire' },
        { view: 'fin-annee', icon: '🎓', label: "Proposition fin d'année", hint: '3 signatures' }
      ])}${selectionControls({ term: true, schoolOptions })}<div id="chefFicheSheet" class="card" style="margin-top:16px"></div>`;
      fillClasses(classes, teacherNamesByClass);
      await renderFicheSynthese();
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger la Fiche Synthèse'); }
  }
  async function renderFicheSynthese() {
    const target = viewContainer.querySelector('#chefFicheSheet'); if (!target) return;
    if (!selectedClassId) { target.innerHTML = '<p style="color:#64748b">Sélectionnez une classe pour afficher la Fiche Synthèse.</p>'; return; }
    const scope = { classId: selectedClassId, schoolId: selectedSchoolId, term: selectedTerm, year: state.activeSchoolYear };
    const stillCurrent = () => selectedClassId === scope.classId && selectedSchoolId === scope.schoolId
      && selectedTerm === scope.term && state.activeSchoolYear === scope.year;
    const key = cacheKey('synthese', {
      class_id: scope.classId, school_id: scope.schoolId,
      trimestre: scope.term, annee: scope.year
    });
    const loader = async () => {
      const [classR, studentsR, subjectsR, notesR, configsR, directorContext] = await Promise.all([
        supabase.from('classes').select('*').eq('id', scope.classId).single(),
        supabase.from('students').select('*').eq('class_id', scope.classId).order('full_name'),
        supabase.from('matieres').select('*').eq('class_id', scope.classId),
        supabase.from('notes').select('*').eq('classe_id', scope.classId),
        supabase.from('registre_configs').select('visa_directeur').eq('classe_id', scope.classId),
        directorStampContext(supabase, {
          schoolId: scope.schoolId,
          schoolName: selectedSchool()?.name || ''
        })
      ]);
      const queryError = classR.error || studentsR.error || subjectsR.error || notesR.error || configsR.error; if (queryError) throw queryError;
      const cls = classR.data;
      const schoolYear = cls.year || cls.annee_scolaire || scope.year || '';
      const students = sortStudents(studentsR.data || []);
      const notes = notesR.data || [];
      const [linksR, conseilByClass, pai, effectifs, attendanceRate] = await Promise.all([
        fetchClassTeacherProfiles(supabase, scope.classId, cls),
        fetchSchoolConseilByClass(supabase, cls.school_id || scope.schoolId).catch(() => ({})),
        loadPaiRecord(supabase, scope.classId, scope.term, {
          schoolId: cls.school_id || scope.schoolId,
          schoolYear
        }),
        loadEffectifs(supabase, scope.classId, scope.term, computeEffectifDefaults(students, notes, scope.term)),
        fetchBilanAttendanceRate(supabase, {
          classId: scope.classId, schoolId: cls.school_id || scope.schoolId,
          schoolYear, cls, students
        }).catch(() => null)
      ]);
      if (linksR.error) throw linksR.error;
      let teachers = (linksR.data || []).map(row => row.profiles).filter(Boolean);
      if (!teachers.length && cls.titulaire_id) {
        const teacherR = await supabase.from('profiles').select('id,full_name,signature_url').eq('id', cls.titulaire_id).maybeSingle();
        if (teacherR.error) throw teacherR.error;
        if (teacherR.data) teachers = [teacherR.data];
      }
      return {
        schoolName: selectedSchool()?.name || '—', cls, students,
        subjects: (subjectsR.data || []).map(row => ({ id: row.id, name: row.nom, max: row.bareme, coef: row.coefficient ?? 1 })),
        notes, term: scope.term, pai, teachers, conseilByClass, directorContext,
        visa: (configsR.data || []).map(row => row.visa_directeur).find(Boolean) || '',
        effectifs, attendanceRate
      };
    };
    const applyFicheSynthese = (data, meta) => {
      if (!data || !stillCurrent() || !target.isConnected) return;
      // Un rafraîchissement en fond ne doit pas écraser une saisie en cours.
      if (!meta && viewContainer.querySelector('input:focus')) return;
      const { schoolName, cls, students, subjects, notes, term, pai, teachers, conseilByClass, directorContext, visa, effectifs, attendanceRate } = data;
      const director = directorContext?.profile;
      const directorStampSVG = directorContext?.stampHTML || '';
      currentFiche = { schoolName, cls, students, subjects, notes, term, pai, teachers, effectifs };
      target.innerHTML = `<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="fiche-excel">📥 Exporter en Excel</button><button class="btn secondary" data-action="fiche-print">📄 Exporter en PDF</button>
<button class="btn secondary" data-action="fiche-preview">👁 Aperçu</button><button class="btn secondary" data-action="fiche-share-pdf">📤 Partager le PDF</button></div>${kpiCardsHTML([
        { icon: '👥', label: 'Effectif total', value: students.length, tone: 'green', color: '#15803d' },
        { icon: '👦', label: 'Garçons', value: students.filter(s => String(s.gender || '').toUpperCase().startsWith('M')).length, tone: 'sky', color: '#0f172a' },
        { icon: '👧', label: 'Filles', value: students.filter(s => String(s.gender || '').toUpperCase().startsWith('F')).length, tone: 'green', color: '#dc2626' }
      ])}${renderEffectifsToolbarHTML({ effectifs, term, pai, subjects })}<div class="fiche-synthese-preview"><div id="syntheseSheet" class="fiche-synthese-a4">${renderBilanTrimestrielHTML({ schoolName, cls, students, subjects, notes, term, pai, teacherNames: teachers.map(p => p.full_name), teacherSigners: teachers, conseilByClass, visaDirecteur: visa, visaDirecteurSignatureUrl: directorContext?.signatureUrl || (director ? signatureUrlForProfile(director) : ''), directorStampSVG, directorName: director ? director.full_name : '', effectifs, editable: false, activeSchoolYear: scope.year, attendanceRate })}</div></div>`;
      centerBilanClassHeading(target);
      wirePDFShareButton(
        target.querySelector('[data-action="fiche-share-pdf"]'),
        () => target.querySelector('#syntheseSheet') || target,
        () => `fiche_synthese_${(cls && (cls.name || cls.level)) || 'classe'}.pdf`,
        { orientation: 'landscape' }
      );
      wireEffectifsInputs({
        container: target,
        classId: scope.classId,
        term,
        effectifs,
        supabase,
        getNumbers: values => computeBilanNumbers({ students, subjects, notes, term, effectifs: values }),
        getSubjectRows: () => {
          const numbers = computeBilanNumbers({ students, subjects, notes, term, effectifs: {} });
          return numbers && numbers.subjectRows ? numbers.subjectRows : [];
        }
      });
    };
    try { await swrQuery(key, loader, applyFicheSynthese); }
    catch (error) { if (stillCurrent()) target.innerHTML = errorCard(error, 'charger la Fiche Synthèse'); }
  }

  function exportFicheExcel() {
    if (!currentFiche) return;
    const { schoolName, cls, students, subjects, notes, term, teachers, effectifs } = currentFiche;
    const className = formatClassName(cls) || 'Classe';
    const subjectRows = computeSubjectRows(students, subjects, notes, term, effectifs);
    const sheetRows = [
      ['École', schoolName],
      ['Classe', className],
      ['Trimestre', `T${term}`],
      ['Année scolaire', cls.year || cls.annee_scolaire || state.activeSchoolYear || ''],
      ['Enseignant(s)', teachers.map(p => p.full_name).filter(Boolean).join(', ') || '—'],
      [],
      ['Matière', 'Garçons', '% Garçons', 'Filles', '% Filles', 'Total', '% Total'],
      ...subjectRows.map(row => [
        row.name, row.bPass, formatPct(row.pctG), row.gPass, formatPct(row.pctF), row.tPass, formatPct(row.pctT)
      ])
    ];
    const averages = (students || []).filter(isActiveStudent).map(student => {
      let weighted = 0, totalCoef = 0, count = 0;
      (subjects || []).forEach(subject => {
        const note = (notes || []).find(row =>
          (row.eleve_id || row.student_id) === student.id &&
          (row.matiere_id || row.subject_id) === subject.id &&
          row.trimestre === term && row.note != null && row.note !== ''
        );
        if (!note) return;
        const value = parseFloat(note.note);
        if (!Number.isFinite(value)) return;
        const coefficient = parseFloat(subject.coef) || 1;
        weighted += (value / (parseFloat(subject.max) || 10)) * coefficient;
        totalCoef += coefficient;
        count++;
      });
      if (!count || !totalCoef) return null;
      return [student.full_name || '', student.gender || '', Math.round((weighted / totalCoef) * 1000) / 100];
    }).filter(Boolean);
    downloadXLSX(`fiche_synthese_${String(className).replace(/\s+/g, '_')}_T${term}.xlsx`, [
      { name: 'Fiche synthese', rows: sheetRows },
      { name: 'Moyennes eleves', rows: [['Nom et Prénom(s)', 'Sexe', 'Moyenne /10'], ...averages] }
    ]);
  }

  function monthInfo() { const start = parseInt(String(state.activeSchoolYear || '2026-2027').split('-')[0], 10) || new Date().getFullYear(); const found = schoolMonths(start).find(row => row.name === selectedMonth); return found ? { ...found, monthName: found.name } : { name: 'Juin', monthName: 'Juin', year: start + 1, month: 5 }; }
  function weekdays(info) { const dates = []; const last = new Date(info.year, info.month + 1, 0).getDate(); for (let day = 1; day <= last; day++) { const d = new Date(info.year, info.month, day); if (d.getDay() !== 0 && d.getDay() !== 6) dates.push(`${info.year}-${String(info.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`); } return dates; }
  async function renderRegistres() {
    try { await loadSchools(); const classes = await loadClasses(); viewContainer.innerHTML = `${selectionControls({ month: true })}<div class="card no-print" style="margin-top:16px"><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ${registerMode === 'daily' ? '' : 'secondary'}" data-action="register-mode" data-mode="daily">📋 Registre d'appel journalier</button><button class="btn ${registerMode === 'monthly' ? '' : 'secondary'}" data-action="register-mode" data-mode="monthly">📑 Arrêt mensuel</button></div></div><div id="chefRegisterSheet" class="card" style="margin-top:16px"></div>`; fillClasses(classes); await renderRegister(); } catch (error) { viewContainer.innerHTML = errorCard(error); }
  }
  async function registerContext() {
    if (!selectedClassId) return null;
    // Les classes sont déjà en cache : les enseignants partent avec le lot initial.
    const cachedClasses = getCached(cacheKeys.classes(selectedSchoolId));
    const knownClasses = rowsOf(cachedClasses);
    const classHint = knownClasses.find(row => String(row.id) === String(selectedClassId))
      || { id: selectedClassId, school_id: selectedSchoolId };
    const [classR, studentsR, presencesR, configsR, schoolR, directorR, linksR] = await Promise.all([
      supabase.from('classes').select('*').eq('id', selectedClassId).single(), supabase.from('students').select('*').eq('class_id', selectedClassId).order('full_name'), supabase.from('presences').select('*').eq('classe_id', selectedClassId), supabase.from('registre_configs').select('*').eq('classe_id', selectedClassId), supabase.from('schools').select('id,name').eq('id', selectedSchoolId).maybeSingle(), supabase.from('profiles').select('id,full_name,signature_url').eq('role', 'directeur').eq('school_id', selectedSchoolId).order('full_name').limit(1).maybeSingle(),
      fetchClassTeacherProfiles(supabase, selectedClassId, classHint)
    ]);
    const error = classR.error || studentsR.error || presencesR.error || configsR.error || schoolR.error || directorR.error || linksR.error; if (error) throw error;
    const cls = classR.data;
    return { cls, students: sortStudents(studentsR.data || []), presences: presencesR.data || [], configs: configsR.data || [], schoolName: schoolR.data?.name || selectedSchool()?.name || '—', teachers: (linksR.data || []).map(row => row.profiles).filter(Boolean), director: directorR.data };
  }
  async function renderRegister() {
    const target = viewContainer.querySelector('#chefRegisterSheet'); if (!target) return;
    if (!selectedClassId) { target.innerHTML = '<p style="color:#64748b">Sélectionnez une classe pour consulter le registre.</p>'; return; }
    const scope = { classId: selectedClassId, schoolId: selectedSchoolId, mode: registerMode };
    const key = cacheKey('registre_ctx_ceb', {
      class_id: scope.classId, school_id: scope.schoolId, mode: scope.mode
    });
    const paint = ctx => {
      if (!ctx || !target.isConnected || activeView !== 'registres'
        || selectedClassId !== scope.classId || selectedSchoolId !== scope.schoolId) return;
      if (registerMode === 'daily') renderDailyRegister(target, ctx); else renderMonthlyRegister(target, ctx);
    };
    try { await swrQuery(key, () => registerContext(), paint); }
    catch (error) { target.innerHTML = errorCard(error, 'charger le registre'); }
  }
  function renderDailyRegister(target, ctx) {
    const info = monthInfo(), config = ctx.configs.find(row => row.mois === selectedMonth) || {}, dates = (config.jours_valides?.length ? config.jours_valides : (config.jours_pointes?.length ? config.jours_pointes : weekdays(info))).slice(0, 31), absent = new Set(ctx.presences.filter(row => row.statut === 'A').map(row => `${row.eleve_id}|${row.date_jour}`)), students = ctx.students.filter(isActiveStudent);
    currentRegister = { mode: 'daily', ctx, dates, absent };
    target.innerHTML = `<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="register-excel">📥 Exporter en Excel</button><button class="btn secondary" data-action="register-print">📄 Exporter en PDF</button>
<button class="btn secondary" data-action="register-preview">👁 Aperçu</button></div><section class="monthly-register-sheet"><h3 style="margin-top:0">📋 Registre d'appel journalier — ${esc(selectedMonth)}</h3><p><strong>École :</strong> ${esc(ctx.schoolName)} &nbsp; <strong>Classe :</strong> ${esc(formatClassName(ctx.cls))}</p><div class="table-wrap" style="overflow-x:auto"><table style="min-width:${Math.max(900, 260 + dates.length * 42)}px"><thead><tr><th rowspan="2">N°</th><th rowspan="2">Nom et Prénom(s)</th><th rowspan="2">Sexe</th><th colspan="${dates.length}">Jours pointés</th><th rowspan="2">Abs.</th></tr><tr>${dates.map(d => `<th>${esc(d.slice(8))}</th>`).join('')}</tr></thead><tbody>${students.map((student, index) => { const count = dates.filter(d => absent.has(`${student.id}|${d}`)).length, female = String(student.gender || '').toUpperCase() === 'F'; return `<tr style="${female ? 'color:#dc2626' : ''}"><td>${index + 1}</td><td>${esc(studentFullName(student))}</td><td>${esc(student.gender || '—')}</td>${dates.map(d => `<td style="text-align:center;color:${absent.has(`${student.id}|${d}`) ? '#dc2626' : '#16a34a'};font-weight:700">${absent.has(`${student.id}|${d}`) ? 'A' : 'P'}</td>`).join('')}<td style="text-align:center;color:#dc2626;font-weight:700">${count}</td></tr>`; }).join('') || `<tr><td colspan="${dates.length + 4}">Aucun élève enregistré.</td></tr>`}</tbody></table></div><p style="margin-bottom:0;color:#64748b">P = Présent · A = Absent. Consultation en lecture seule.</p></section>`;
  }
  function renderMonthlyRegister(target, ctx) {
    const info = monthInfo(), byMonth = Object.fromEntries(ctx.configs.map(row => [row.mois, row])), config = byMonth[selectedMonth] || {}, data = computeFicheArretMensuel(ctx.students, ctx.presences, info, config.jours_valides || config.jours_pointes || []), year = info.year - (info.month >= 9 ? 0 : 1), rows = computeMonthlyRegister(ctx.students, ctx.presences, year, Object.fromEntries(REGISTER_MONTHS.map(m => [m, byMonth[m]?.jours_valides || byMonth[m]?.jours_pointes || []]))).filter(row => row.name === selectedMonth), directorStamp = config.visa_directeur_nom ? { date: config.visa_directeur_date || '', nom: config.visa_directeur_nom, signatureUrl: config.visa_directeur_signature || '' } : null, encadreurStamp = config.visa_encadreur_nom ? { date: config.visa_encadreur_date || '', nom: config.visa_encadreur_nom, signatureUrl: config.visa_encadreur_signature || '' } : null;
    currentRegister = { mode: 'monthly', ctx, data, rows };
    target.innerHTML = `<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="register-excel">📥 Exporter en Excel</button><button class="btn secondary" data-action="register-print">📄 Exporter en PDF</button>
<button class="btn secondary" data-action="register-preview">👁 Aperçu</button></div><div class="portrait-sheet">${renderFicheArretMensuelHTML({ schoolName: ctx.schoolName, className: formatClassName(ctx.cls), monthName: selectedMonth, data, teacherNames: ctx.teachers.map(p => p.full_name), teacherSigners: ctx.teachers, visaDirecteur: config.visa_directeur || '', visaDirecteurSignatureProfile: ctx.director && profileMatchesVisa(config.visa_directeur || '', ctx.director) ? ctx.director : null, showVisaButton: false, onVisaLabel: '', directorStamp, cebStampSVG: chefStamp, cebSignatureUrl: signatureUrlForProfile(actualProfile), cebName: actualProfile.full_name || '' })}</div><section class="monthly-register-sheet" style="margin-top:16px"><h3>Visa du Directeur et de l'Encadreur — ${esc(selectedMonth)}</h3>${renderMonthlyRegisterTable(rows, { visaDirecteurByMonth: { [selectedMonth]: config.visa_directeur || '' }, visaEncadreurByMonth: { [selectedMonth]: config.visa_encadreur || '' }, visaDirectorStamps: { [selectedMonth]: directorStamp }, visaEncadreurStamps: { [selectedMonth]: encadreurStamp } })}</section>`;
  }

  function exportRegisterExcel() {
    if (!currentRegister) return;
    const { mode, ctx, dates, absent } = currentRegister;
    const className = formatClassName(ctx.cls) || 'Classe';
    const contextRows = [
      ['École', ctx.schoolName],
      ['Classe', className],
      ['Mois', selectedMonth],
      ['Mode', mode === 'daily' ? "Registre d'appel journalier" : "Fiche d'arrêt mensuel"]
    ];
    const baseName = String(className).replace(/\s+/g, '_');

    if (mode === 'daily') {
      const students = ctx.students.filter(isActiveStudent);
      const rows = [
        ...contextRows,
        [],
        ['N°', 'Nom et Prénom(s)', 'Sexe', ...dates.map(date => date.slice(8)), 'Absences'],
        ...students.map((student, index) => [
          index + 1,
          student.full_name || '',
          student.gender || '',
          ...dates.map(date => absent.has(`${student.id}|${date}`) ? 'A' : 'P'),
          dates.filter(date => absent.has(`${student.id}|${date}`)).length
        ])
      ];
      downloadXLSX(`registre_appel_${baseName}_${String(selectedMonth).toLowerCase()}.xlsx`, [
        { name: 'Registre journalier', rows }
      ]);
      return;
    }

    const r = currentRegister.data || {};
    const rows = [
      ...contextRows,
      [],
      ['Effectif G', r.boys, 'Effectif F', r.girls, 'Effectif total', r.total],
      ['Demi-journées validées', r.demi],
      [],
      ['Indicateur', 'Garçons', 'Filles', 'Total'],
      ['Présences possibles', r.possG, r.possF, r.possT],
      ['Présences effectives', r.effG, r.effF, r.effT],
      ['Absences', r.absG, r.absF, r.absT],
      ['Taux de présence (%)', formatPct(r.pctPresG), formatPct(r.pctPresF), formatPct(r.pctPresT)],
      ['Taux d’absence (%)', formatPct(r.pctAbsG), formatPct(r.pctAbsF), formatPct(r.pctAbsT)]
    ];
    const detailRows = [['Indicateur', 'Valeur'], ...Object.entries(currentRegister.rows?.[0] || {}).map(([key, value]) => [key, value])];
    downloadXLSX(`arret_mensuel_${baseName}_${String(selectedMonth).toLowerCase()}.xlsx`, [
      { name: 'Arrete mensuel', rows },
      { name: 'Detail mensuel', rows: detailRows }
    ]);
  }

  async function renderAgents() {
    try {
      // Annuaire lourd : colonnes explicites, jamais signature_url en base64.
      await swrQuery(cacheKey('chef_agents', { scope: 'ceb' }), async () => {
        const [profilesR, schoolsR, classesR] = await Promise.all([
          // Annuaire tolérant : aucune colonne explicite ne casse le chargement.
          loadDirectoryProfiles(supabase),
          supabase.from('schools').select('id,name,ceb').order('name'),
          supabase.from('classes').select('id,name,level,school_id')
        ]);
        const error = profilesR.error || schoolsR.error || classesR.error; if (error) throw error;
        return { profiles: profilesR.data || [], schools: schoolsR.data || [], classes: classesR.data || [] };
      }, data => {
        // L'Administrateur principal ne figure jamais dans les agents de la CEB.
        staffProfiles = (data.profiles || []).filter(p => !isMainAdmin(p));
        staffSchools = mergeSchoolChoices(data.schools || []);
        staffClasses = data.classes || [];
        if (activeView === 'agents') renderAgentTable();
      });
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger la liste des agents'); }
  }
  function filteredStaff() { const search = staffSearch.trim().toLocaleLowerCase('fr-FR'); return staffProfiles.filter(profile => { const school = profileSchoolName(profile).toLocaleLowerCase('fr-FR'), text = [profile.full_name, profile.nom, profile.prenom, profile.matricule, getAgentEmployment(profile), getAgentFunction(profile), school, profileClassName(profile), phoneOf(profile)].join(' ').toLocaleLowerCase('fr-FR'); const schoolMatches = !staffSchoolFilter || String(profile.school_id || profile.ecole_id || '') === staffSchoolFilter || school === staffSchoolFilter.toLocaleLowerCase('fr-FR'); return schoolMatches && (!search || text.includes(search)); }); }
  function renderAgentTable() {
    const rows = filteredStaff(); viewContainer.innerHTML = `<section id="agentsSheet" class="card landscape-sheet wide-sheet"><div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:14px"><div class="form-group" style="margin:0;min-width:240px;flex:1"><label for="staffSearch">Rechercher</label><input id="staffSearch" value="${esc(staffSearch)}" placeholder="Nom, matricule, emploi, contact…"></div><div class="form-group" style="margin:0;min-width:240px"><label for="staffSchoolFilter">École / Structure</label><select id="staffSchoolFilter"><option value="">Toutes les écoles / structures</option>${staffSchools.map(s => `<option value="${esc(s.id)}"${staffSchoolFilter === String(s.id) ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="CEB de Bagré"${staffSchoolFilter === 'CEB de Bagré' ? ' selected' : ''}>CEB de Bagré</option></select></div><button class="btn" data-action="agents-excel">📊 Exporter Excel</button><button class="btn secondary" data-action="agents-print">🖨️ Imprimer / PDF</button></div><h3>👥 Liste de tous les agents de la CEB</h3><div class="table-wrap"><table><thead><tr><th>Matricule</th><th>Nom &amp; Prénom(s)</th><th>Sexe</th><th>Emploi</th><th>Fonction</th><th>École / Structure</th><th>Classe tenue</th><th>Contact</th></tr></thead><tbody>${rows.map(p => { const female = agentGender(p) === 'F'; return `<tr style="${female ? 'color:#dc2626' : ''}"><td>${esc(p.matricule || '—')}</td><td><strong>${esc(p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ') || '—')}</strong></td><td>${esc(agentGender(p))}</td><td>${esc(getAgentEmployment(p) || profilePostLabel(p) || '—')}</td><td>${esc(getAgentFunction(p))}</td><td>${esc(profileSchoolName(p))}</td><td>${esc(profileClassName(p))}</td><td>${esc(phoneOf(p))}</td></tr>`; }).join('') || '<tr><td colspan="8">Aucun agent correspondant.</td></tr>'}</tbody><tfoot><tr style="color:#16a34a;font-weight:800"><td colspan="7">TOTAL DES AGENTS AFFICHÉS</td><td>${rows.length}</td></tr></tfoot></table></div></section>`;
  }
  function exportAgentsExcel() {
    const rows = filteredStaff();
    downloadXLSX('liste_agents_ceb_bagre.xlsx', [
      {
        name: 'Agents CEB',
        rows: [
          ['Matricule', 'Nom & Prénom(s)', 'Sexe', 'Emploi', 'Fonction', 'École / Structure', 'Classe tenue', 'Contact'],
          ...rows.map(p => [
            p.matricule || '',
            p.full_name || [p.nom, p.prenom].filter(Boolean).join(' '),
            agentGender(p),
            getAgentEmployment(p) || profilePostLabel(p),
            getAgentFunction(p),
            profileSchoolName(p),
            profileClassName(p),
            phoneOf(p)
          ])
        ]
      }
    ]);
  }

  async function renderDirecteurs() {
    try {
      await swrQuery(cacheKey('chef_directeurs', { scope: 'ceb' }), async () => {
        const [directorsR, schoolsR] = await Promise.all([
          supabase.from('profiles').select('id,role,full_name,nom,prenom,matricule,school_id,ecole_id,ecole_nom,telephone').eq('role', 'directeur').order('full_name'),
          supabase.from('schools').select('id,name,ceb').order('name')
        ]);
        const error = directorsR.error || schoolsR.error; if (error) throw error;
        return { directors: directorsR.data || [], schools: schoolsR.data || [] };
      }, data => {
        const schoolList = mergeSchoolChoices(data.schools || []), directors = data.directors || [];
        currentDirectors = { directors, schools: schoolList };
        if (activeView !== 'directeurs') return;
        viewContainer.innerHTML = `<section id="directorsSheet" class="card landscape-sheet wide-sheet"><div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="directors-excel">📊 Exporter Excel</button><button class="btn secondary" data-action="directors-print">🖨️ Imprimer / PDF</button></div><h3>🏫 Liste des Directeurs et Contacts</h3><div class="table-wrap"><table><thead><tr><th>N°</th><th>Nom</th><th>Prénom(s)</th><th>Matricule</th><th>École</th><th>Contact téléphonique</th></tr></thead><tbody>${directors.map((p, i) => { const names = getAgentNameParts(p); return `<tr><td>${i + 1}</td><td>${esc(names.nom || '—')}</td><td>${esc(names.prenom || '—')}</td><td>${esc(p.matricule || '—')}</td><td>${esc(profileSchoolName(p, schoolList))}</td><td>${esc(directorPhone(p))}</td></tr>`; }).join('') || '<tr><td colspan="6">Aucun Directeur enregistré.</td></tr>'}</tbody><tfoot><tr style="color:#16a34a;font-weight:800"><td colspan="5">TOTAL DES DIRECTEURS</td><td>${directors.length}</td></tr></tfoot></table></div></section>`;
      });
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger les Directeurs'); }
  }

  function exportDirectorsExcel() {
    const context = currentDirectors || { directors: [], schools: staffSchools };
    downloadXLSX('liste_directeurs_contacts_ceb_bagre.xlsx', [
      {
        name: 'Directeurs',
        rows: [
          ['N°', 'Nom', 'Prénom(s)', 'Matricule', 'École', 'Contact'],
          ...(context.directors || []).map((p, index) => {
            const names = getAgentNameParts(p);
            return [index + 1, names.nom || '', names.prenom || '', p.matricule || '', profileSchoolName(p, context.schools), directorPhone(p)];
          })
        ]
      }
    ]);
  }

  async function renderFinAnnee() {
    try {
      await loadSchools();
      const usableSchools = schools.filter(school => !school.isFallback);
      if (!usableSchools.length) {
        viewContainer.innerHTML = '<div class="empty">Aucune école disponible.</div>';
        return;
      }
      if (!usableSchools.some(school => String(school.id) === String(selectedSchoolId))) {
        selectedSchoolId = usableSchools[0].id;
      }
      selectedClassId = '';
      const classes = await loadClasses();
      viewContainer.innerHTML = `<div class="card no-print">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:250px"><label for="finSchool">École</label>
            <select id="finSchool">${usableSchools.map(s => `<option value="${esc(s.id)}"${String(s.id) === String(selectedSchoolId) ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
          </div>
          <div class="form-group" style="margin:0;min-width:220px"><label for="finClass">Classe</label>
            <select id="finClass">${classes.length ? classes.map(cls => `<option value="${esc(cls.id)}"${String(cls.id) === String(selectedClassId) ? ' selected' : ''}>${esc(formatClassName(cls))}</option>`).join('') : '<option value="">Aucune classe enregistrée</option>'}</select>
          </div>
          <button class="btn" data-action="fin-annee-preview">👁 Aperçu</button>
          <button class="btn" data-action="fin-annee-print">🖨️ Imprimer / PDF</button>
          <button class="btn secondary" data-action="fin-annee-excel">📊 Exporter Excel</button>
        </div>
        <p class="admin-muted" style="margin:10px 0 0">Liste nominative (CP1 à CM2) puis fiche statistique officielle avec les signatures des titulaires, du directeur et du Chef de la CEB.</p>
      </div>
      <div id="chefFinAnneeWrap" style="margin-top:16px"><div class="card"><p style="color:#64748b">Chargement…</p></div></div>`;
      await renderFinAnneeSheet();
    } catch (error) {
      viewContainer.innerHTML = errorCard(error, "charger la proposition de fin d'année");
    }
  }

  async function renderFinAnneeSheet() {
    const wrap = viewContainer.querySelector('#chefFinAnneeWrap');
    if (!wrap) return;
    const classes = await loadClasses();
    const cls = classes.find(row => String(row.id) === String(selectedClassId)) || classes[0];
    if (!cls) {
      finAnneeProposition = null;
      wrap.innerHTML = '<div class="empty">Aucune classe enregistrée dans cette école.</div>';
      return;
    }
    selectedClassId = cls.id;
    const school = schools.find(row => String(row.id) === String(cls.school_id || selectedSchoolId)) || {};
    const schoolName = school.name || '';
    const cebName = school.ceb || actualProfile.ceb || 'BAGRÉ';
    const schoolYear = cls.year || state.activeSchoolYear || '';
    const { rows } = await loadPropositionRows(supabase, cls, schoolYear);
    const signatureContext = await loadFinAnneeSignatureContext(supabase, {
      cls, schoolName, cebName, actualProfile,
      chefProfile: actualProfile,
      chefTitle: 'Le Chef de la Circonscription (CEB de Bagré)'
    });
    const stats = computeFinAnneeStats(rows);
    const className = formatClassName(cls);
    const listeHTML = renderPropositionListHTML({
      rows, cls, schoolName, cebName, schoolYear,
      editable: false
    });
    const statsHTML = renderFinAnneeClosingSheetHTML({
      rows, stats, schoolName, className, schoolYear,
      ...signatureContext,
      editable: false, idPrefix: 'chefFinAnnee', pageBreakBefore: true
    });
    wrap.innerHTML = `${listeHTML}${statsHTML}`;
    finAnneeProposition = { rows, schoolName, className, schoolYear };
  }

  function chefExamSchoolOptions() {
    const currentCeb = String(actualProfile.ceb || 'CEB de Bagré').trim().toLocaleLowerCase('fr-FR').replace(/^ceb\s+de\s+/, '');
    return schools.filter(school => {
      if (school.isFallback) return false;
      const schoolCeb = String(school.ceb || '').trim().toLocaleLowerCase('fr-FR').replace(/^ceb\s+de\s+/, '');
      return !schoolCeb || schoolCeb === currentCeb;
    });
  }

  async function renderExamensBlancs() {
    try {
      await loadSchools();
      const schoolOptions = chefExamSchoolOptions();
      if (!schoolOptions.length) { viewContainer.innerHTML = '<div class="empty">Aucune école disponible dans la CEB.</div>'; return; }
      if (!schoolOptions.some(school => String(school.id) === String(selectedSchoolId))) selectedSchoolId = schoolOptions[0].id;
      const schoolId = selectedSchoolId;
      let classes = [];
      await swrQuery(cacheKeys.classes(schoolId), async () => {
        const result = await supabase.from('classes').select('*').eq('school_id', schoolId).order('name');
        if (result.error) throw result.error;
        return result.data || [];
      }, data => { classes = rowsOf(data); });
      const examClasses = classes.filter(cls => isMockExamEligibleClass(cls.name || cls.level || cls.niveau));
      if (!examClasses.some(cls => String(cls.id) === String(chefExamClassId))) chefExamClassId = examClasses[0]?.id || '';
      viewContainer.innerHTML = `
        <div class="card no-print">
          <h3 style="margin-top:0">📝 Examens Blancs — CM1 / CM2</h3>
          <p style="margin:0 0 12px;color:#475569;font-size:14px">Consultez le relevé et la Fiche Synthèse officielle de chaque examen blanc. La saisie reste réservée aux titulaires et au directeur de l'école.</p>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:240px">
              <label for="chefExamSchool">École</label>
              <select id="chefExamSchool">${schoolOptions.map(school => `<option value="${esc(school.id)}"${String(school.id) === String(selectedSchoolId) ? ' selected' : ''}>${esc(school.name)}</option>`).join('')}</select>
            </div>
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="chefExamClass">Classe (CM1 / CM2)</label>
              <select id="chefExamClass">
                <option value="">-- Choisir une classe --</option>
                ${examClasses.map(cls => `<option value="${esc(cls.id)}"${String(cls.id) === String(chefExamClassId) ? ' selected' : ''}>${esc(formatClassName(cls))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:190px">
              <label for="chefExamNumber">Numéro de l'examen blanc</label>
              <select id="chefExamNumber">
                ${EXAM_NUMBERS.map(num => `<option value="${num}"${Number(num) === Number(chefExamNumber) ? ' selected' : ''}>${esc(examNumberLabel(num))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:210px">
              <label for="chefExamLevel">Niveau</label>
              <select id="chefExamLevel">
                ${EXAM_SCOPE_OPTIONS.map(option => `<option value="${esc(option.value)}"${option.value === chefExamLevel ? ' selected' : ''}>${esc(option.label)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <div id="chefExamArea" style="margin-top:16px"></div>
      `;
      if (!examClasses.length) {
        viewContainer.querySelector('#chefExamArea').innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Aucune classe CM1 / CM2 enregistrée pour cette école.</p></div>';
        return;
      }
      await renderChefExamSheet(schoolOptions);
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger les examens blancs'); }
  }

  async function renderChefBilanExamensBlancs() {
    try {
      await loadSchools();
      const schoolIds = chefExamSchoolOptions().map(school => school.id).filter(Boolean);
      if (!schoolIds.length) {
        viewContainer.innerHTML = '<div class="empty">Aucune école disponible dans la CEB.</div>';
        return;
      }
      await mountExamBilanCEBView({
        container: viewContainer,
        supabase,
        schoolIds,
        activeSchoolYear: state.activeSchoolYear || '',
        signerTitle: 'Le Chef de la CEB',
        signerName: actualProfile.full_name || '',
        signatureUrl: signatureUrlForProfile(actualProfile) || '',
        isActive: () => activeView === 'bilan-examens-blancs'
      });
    } catch (error) {
      viewContainer.innerHTML = errorCard(error, 'charger le bilan des examens blancs');
    }
  }

  async function renderChefExamSheet(schoolOptions = schools) {
    const target = viewContainer.querySelector('#chefExamArea');
    if (!target) return;
    const classId = chefExamClassId;
    if (!classId) { target.innerHTML = ''; return; }
    const number = Number(chefExamNumber) || 1;
    const level = examLevelLabel(chefExamLevel);
    const key = cacheKey('exam_blancs', { sheet: 'chef_exam', classId, n: number, scope: level });
    await swrQuery(key, async () => {
      try {
        const { data: examRows } = await supabase
          .from('exam_blancs')
          .select('*')
          .eq('class_id', classId)
          .order('created_at', { ascending: false })
          .limit(20);
        const allExams = examRows || [];
        const exam = allExams.find(row => examNumberFromExam(row) === number && examLevelLabel(row.niveau) === level)
          || allExams.find(row => examNumberFromExam(row) === number)
          || allExams[0] || null;
        if (!exam) return { exam: null };
        const classR = await supabase.from('classes').select('*').eq('id', classId).limit(1);
        const classe = (classR.data || [])[0] || {};
        const [studentsR, subjectsR, notesR, sportRecords, linksR, directorCtx] = await Promise.all([
          supabase.from('students').select('*').eq('class_id', classId).order('full_name'),
          supabase.from('matieres').select('*').eq('class_id', classId),
          supabase.from('notes_examens_blancs').select('*').eq('exam_blanc_id', exam.id),
          loadSportRecords(supabase, exam.id).catch(() => []),
          fetchClassTeacherProfiles(supabase, classId, classe).catch(() => ({ data: [] })),
          directorStampContext(supabase, {
            schoolId: classe.school_id || selectedSchoolId,
            schoolName: (schoolOptions.find(school => String(school.id) === String(classe.school_id || selectedSchoolId)) || {}).name || ''
          }).catch(() => ({ profile: null, signatureUrl: '', stampHTML: '' }))
        ]);
        return {
          exam,
          classe,
          students: studentsR.data || [],
          subjects: subjectsR.data || [],
          notes: notesR.data || [],
          sportRecords: sportRecords || [],
          teachers: (linksR.data || []).map(row => row.profiles).filter(Boolean),
          directorCtx
        };
      } catch (error) {
        return { exam: null, error };
      }
    }, data => {
      if (activeView !== 'examens-blancs' || String(chefExamClassId) !== String(classId)) return;
      const host = viewContainer.querySelector('#chefExamArea');
      if (!host) return;
      if (!data.exam) {
        host.innerHTML = `<div class="card"><p style="color:#64748b;margin:0">Aucun examen blanc ${esc(examNumberLabel(number))} enregistré pour ${esc(level)} dans cette classe.</p></div>`;
        return;
      }
      const exam = data.exam;
      const classe = data.classe || {};
      const students = sortStudents(data.students || []);
      const subjects = normalizeExamSubjects(data.subjects || []);
      const sportSubject = sportSubjectFor(subjects);
      const sportRows = computeSportRows(students, data.sportRecords || []);
      const examNotes = [...(data.notes || []), ...sportExamNotes(sportRows, sportSubject ? sportSubject.id : null)];
      const rows = computeExamRows(students, subjects, examNotes);
      const tables = renderExamEntryTable(rows, subjects, subjects[0] || null, { autoSubjectIds: sportSubject ? [sportSubject.id] : [] });
      const teacherSigners = (data.teachers || []).map(teacher => ({ name: teacher.full_name || '', signature_url: signatureUrlForProfile(teacher) })).filter(signer => signer.name);
      const directorCtx = data.directorCtx || {};
      const context = {
        rows,
        subjects,
        classeLabel: formatClassName(classe),
        niveau: exam.niveau,
        sessionLabel: examSessionLabel(exam),
        examNumber: examNumberFromExam(exam),
        schoolName: (schoolOptions.find(school => String(school.id) === String(classe.school_id || selectedSchoolId)) || {}).name || '',
        activeSchoolYear: state.activeSchoolYear || classe.year || '',
        titulaireName: teacherSigners.map(signer => signer.name).join(', ') || classe.titulaire_nom || '',
        titulaireSignature: teacherSigners[0]?.signature_url || '',
        teacherSigners,
        directeurName: directorCtx.profile?.full_name || '',
        directeurSignature: directorCtx.signatureUrl || '',
        directorStampSVG: directorCtx.stampHTML || ''
      };
      const title = examBilanTitle(examNumberFromExam(exam), exam.niveau);
      host.innerHTML = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <h3 style="margin:0">${esc(examNumberLabel(examNumberFromExam(exam)))} — ${esc(formatClassName(classe))} (${esc(examLevelLabel(exam.niveau))})</h3>
            <div class="top-actions">
              <button type="button" class="btn secondary" data-action="chef-exam-preview">📊 Fiche Synthèse</button>
              <button type="button" class="btn secondary" data-action="chef-exam-export-pdf">🖨️ Exporter en PDF</button>
              <button type="button" class="btn secondary" data-action="chef-exam-export-xlsx">📥 Exporter Excel</button>
            </div>
          </div>
          <h4 style="margin:16px 0 6px;font-size:15px">📋 Tableau récapitulatif des notes</h4>
          <div class="table-wrap">
            <table>${tables.overviewHead}<tbody>${tables.overviewBody}</tbody></table>
          </div>
          <div class="table-wrap" style="margin-top:16px" id="chefExamSyntheseHost">
            ${renderExamSyntheseHTML(context)}
          </div>
        </div>
      `;
      const examButton = host.querySelector('[data-action="chef-exam-preview"]');
      if (examButton) examButton.addEventListener('click', () => {
        const html = renderExamSyntheseHTML(context);
        const sheet = host.querySelector('#chefExamSyntheseHost');
        if (sheet) sheet.innerHTML = html;
        openPreview({ title, html, onPrint: printPage });
      });
      host.querySelector('[data-action="chef-exam-export-pdf"]')?.addEventListener('click', async () => {
        const html = renderExamSyntheseHTML(context);
        const sheet = host.querySelector('#chefExamSyntheseHost');
        if (sheet) sheet.innerHTML = html;
        const el = document.createElement('div');
        el.innerHTML = html;
        await exportPDF(el.firstElementChild || el, `fiche_synthese_examen_blanc_${examNumberFromExam(exam)}.pdf`, { orientation: 'landscape' });
      });
      host.querySelector('[data-action="chef-exam-export-xlsx"]')?.addEventListener('click', () => {
        downloadXLSX(`fiche_synthese_examen_blanc_${examNumberFromExam(exam)}.xlsx`, [{ name: 'Fiche Synthèse', rows: examSyntheseCSVRows(context) }]);
      });
    });
  }

  function mutuelleProfileSchoolId(profile) {
    const sid = String(profile.school_id || profile.ecole_id || '');
    const rawName = resolveOfficialSchoolName(profile.ecole_nom || profile.structure || '');
    const found = mutBureauSchools.find(school => String(school.id) === sid)
      || mutBureauSchools.find(school => schoolNameKey(school.name) === schoolNameKey(rawName));
    return found ? String(found.id) : sid;
  }

  async function loadMutuelleBureauData() {
    await loadSchools();
    mutBureauSchools = schools.filter(school => !school.isFallback);
    if (!mutBureauSchools.length) mutBureauSchools = schools.slice();
    const [dirRes, roleRes] = await Promise.all([
      loadDirectoryProfiles(supabase).catch(error => ({ data: [], error })),
      (async () => {
        try {
          return await supabase.from('profiles')
            .select('id,full_name,role_mutuelle,school_id,ecole_id,ecole_nom')
            .in('role_mutuelle', ['president', 'tresorier']);
        } catch (error) {
          return { data: [], error };
        }
      })()
    ]);
    mutBureauProfiles = (dirRes.data || []).filter(profile => profile && !isMainAdmin(profile));
    if (roleRes && !roleRes.error) {
      mutBureauCurrent = roleRes.data || [];
      mutBureauRoleError = '';
    } else {
      mutBureauCurrent = [];
      mutBureauRoleError = roleRes?.error?.message || 'Colonne role_mutuelle indisponible';
    }
    if (mutPresSchoolId && !mutBureauSchools.some(school => String(school.id) === String(mutPresSchoolId))) mutPresSchoolId = '';
    if (mutTresSchoolId && !mutBureauSchools.some(school => String(school.id) === String(mutTresSchoolId))) mutTresSchoolId = '';
  }

  function bureauRoleCard(role, prefix, title, icon, schoolId) {
    const current = mutBureauCurrent.find(row => String(row.role_mutuelle || '').toLowerCase() === role);
    const currentProfile = current ? mutBureauProfiles.find(p => String(p.id) === String(current.id)) : null;
    const currentName = current
      ? (current.full_name || (currentProfile && currentProfile.full_name) || [currentProfile?.nom, currentProfile?.prenom].filter(Boolean).join(' ') || 'Agent désigné')
      : '';
    const agents = schoolId
      ? mutBureauProfiles.filter(profile => mutuelleProfileSchoolId(profile) === String(schoolId))
        .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''), 'fr'))
      : [];
    return `<div class="card" style="margin-bottom:14px">
      <h3 style="margin:0 0 6px">${icon} ${esc(title)}</h3>
      <p style="margin:0 0 12px;color:#475569;font-size:14px">Titulaire actuel : <strong>${esc(currentName || 'Non désigné')}</strong></p>
      <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
        <div class="form-group" style="margin:0;min-width:260px;flex:1">
          <label for="${prefix}School">École</label>
          <select id="${prefix}School">
            <option value="">-- Choisir une école --</option>
            ${mutBureauSchools.map(school => `<option value="${esc(school.id)}"${String(school.id) === String(schoolId) ? ' selected' : ''}>${esc(school.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin:0;min-width:260px;flex:1">
          <label for="${prefix}Agent">Agent</label>
          <select id="${prefix}Agent"${schoolId ? '' : ' disabled'}>
            ${schoolId
              ? (agents.length
                ? `<option value="">-- Choisir un agent --</option>${agents.map(profile => `<option value="${esc(profile.id)}">${esc(profile.full_name || [profile.nom, profile.prenom].filter(Boolean).join(' ') || '—')}</option>`).join('')}`
                : '<option value="">Aucun agent dans cette école</option>')
              : '<option value="">Choisir d\'abord une école</option>'}
          </select>
        </div>
        <button type="button" class="btn" data-action="mutuelle-bureau-validate" data-role="${role}"${schoolId && agents.length ? '' : ' disabled'}>Valider</button>
      </div>
    </div>`;
  }

  function paintBureauMutuelle() {
    const roleWarning = /role_mutuelle|column|schema cache/i.test(mutBureauRoleError || '')
      ? `<div class="card" role="alert" style="margin-bottom:14px;border-left:4px solid #b45309;background:#fffbeb;color:#92400e">La colonne <code>role_mutuelle</code> n'est pas encore disponible. Appliquez <code>supabase/migrations/012_mutuelle.sql</code>.</div>`
      : '';
    const isError = /Impossible|Choisissez|invalide|exclu/i.test(mutBureauMessage || '');
    const message = mutBureauMessage
      ? `<div role="status" style="margin-top:10px;padding:8px 10px;border-radius:8px;background:${isError ? '#fef2f2' : '#f0fdf4'};color:${isError ? '#b91c1c' : '#166534'};font-weight:700">${esc(mutBureauMessage)}</div>`
      : '';
    viewContainer.innerHTML = `<div class="card no-print" style="margin-bottom:14px">
        <h3 style="margin:0 0 4px">🤝 Bureau de la Mutuelle CEB</h3>
        <p style="margin:0;color:#475569;font-size:14px">Choisissez l'école, puis l'agent et cliquez sur <strong>Valider</strong>.</p>
        ${message}
      </div>
      ${roleWarning}
      ${bureauRoleCard('president', 'mutPres', 'Président(e) de la Mutuelle', '👤', mutPresSchoolId)}
      ${bureauRoleCard('tresorier', 'mutTres', 'Trésorier(ère) de la Mutuelle', '💰', mutTresSchoolId)}`;
  }

  async function renderBureauMutuelle() {
    viewContainer.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Chargement du bureau de la Mutuelle…</p></div>';
    try {
      await loadMutuelleBureauData();
      paintBureauMutuelle();
    } catch (error) {
      viewContainer.innerHTML = errorCard(error, 'charger le bureau de la Mutuelle CEB');
    }
  }

  async function validateMutuelleBureau(role) {
    const isPresident = role === 'president';
    const prefix = isPresident ? 'mutPres' : 'mutTres';
    const label = isPresident ? 'Président(e)' : 'Trésorier(ère)';
    const schoolId = viewContainer.querySelector(`#${prefix}School`)?.value || '';
    const agentId = viewContainer.querySelector(`#${prefix}Agent`)?.value || '';
    if (!schoolId) {
      mutBureauMessage = "Choisissez d'abord une école.";
      paintBureauMutuelle();
      return;
    }
    if (!agentId) {
      mutBureauMessage = 'Choisissez un agent.';
      paintBureauMutuelle();
      return;
    }
    const target = mutBureauProfiles.find(profile => String(profile.id) === String(agentId));
    if (!target || isMainAdmin(target)) {
      mutBureauMessage = 'Agent invalide ou Administrateur principal exclu.';
      paintBureauMutuelle();
      return;
    }
    try {
      const rpcResult = await supabase.rpc('set_mutuelle_role', { p_profile_id: agentId, p_role: role });
      if (rpcResult.error) {
        const clear = await supabase.from('profiles').update({ role_mutuelle: null }).eq('role_mutuelle', role);
        if (clear.error) throw clear.error;
        const update = await supabase.from('profiles').update({ role_mutuelle: role }).eq('id', agentId);
        if (update.error) throw update.error;
      }
      mutBureauMessage = `${label} de la Mutuelle désigné(e) : ${target.full_name || [target.nom, target.prenom].filter(Boolean).join(' ') || 'Agent'}.`;
      await loadMutuelleBureauData();
      paintBureauMutuelle();
    } catch (error) {
      mutBureauMessage = `Impossible de valider : ${error?.message || error}`;
      paintBureauMutuelle();
    }
  }

  async function renderSubView(view) { activeView = view; const [title, subtitle] = headings[view] || headings.fiches; container.querySelector('#pageTitle').textContent = title; container.querySelector('#pageSubtitle').textContent = subtitle; if (view === 'mutuelle') return mountMutuelleView({ container: viewContainer, state, supabase, isActive: () => activeView === 'mutuelle' }); if (view === 'bureau-mutuelle') return renderBureauMutuelle(); if (view === 'fiches') return renderFiches(); if (view === 'synoptique') return renderChefSynoptique(); if (view === 'ceb-synthese') return renderChefCebSynthese(); if (view === 'registres') return renderRegistres(); if (view === 'agents') return renderAgents(); if (view === 'directeurs') return renderDirecteurs(); if (view === 'fin-annee') return renderFinAnnee(); if (view === 'examens-blancs') return renderExamensBlancs(); if (view === 'bilan-examens-blancs') return renderChefBilanExamensBlancs(); return renderFiches(); }
  navItems.forEach(item => item.addEventListener('click', () => { navItems.forEach(node => node.classList.remove('active')); item.classList.add('active'); renderSubView(item.dataset.view); }));
  viewContainer.addEventListener('change', async event => { try { if (event.target.id === 'mutPresSchool') { mutPresSchoolId = event.target.value; mutBureauMessage = ''; paintBureauMutuelle(); } else if (event.target.id === 'mutTresSchool') { mutTresSchoolId = event.target.value; mutBureauMessage = ''; paintBureauMutuelle(); } else if (event.target.id === 'chefSchool') { selectedSchoolId = event.target.value; selectedClassId = ''; const classes = await loadClasses(); const teacherNames = activeView === 'fiches' ? await fetchClassTeacherNames(supabase, classes) : null; fillClasses(classes, teacherNames); if (activeView === 'fiches') await renderFicheSynthese(); else await renderRegister(); } else if (event.target.id === 'chefClass') { selectedClassId = event.target.value; if (activeView === 'fiches') await renderFicheSynthese(); else await renderRegister(); } else if (event.target.id === 'chefTerm') { selectedTerm = Number(event.target.value) || 1; await renderFicheSynthese(); } else if (event.target.id === 'chefMonth') { selectedMonth = event.target.value; await renderRegister(); } else if (event.target.id === 'staffSchoolFilter') { staffSchoolFilter = event.target.value; renderAgentTable(); } else if (event.target.id === 'finSchool') { selectedSchoolId = event.target.value; selectedClassId = ''; await renderFinAnnee(); } else if (event.target.id === 'finClass') { selectedClassId = event.target.value; await renderFinAnneeSheet(); } else if (event.target.id === 'chefExamSchool') { selectedSchoolId = event.target.value; chefExamClassId = ''; await renderExamensBlancs(); } else if (event.target.id === 'chefExamClass') { chefExamClassId = event.target.value; await renderChefExamSheet(); } else if (event.target.id === 'chefExamNumber') { chefExamNumber = Number(event.target.value) || 1; await renderChefExamSheet(); } else if (event.target.id === 'chefExamLevel') { chefExamLevel = event.target.value || 'Niveau CEB'; await renderChefExamSheet(); } } catch (error) { viewContainer.innerHTML = errorCard(error); } });
  viewContainer.addEventListener('input', event => { if (event.target.id === 'staffSearch') { staffSearch = event.target.value; renderAgentTable(); } });
  viewContainer.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    try {
      const action = button.dataset.action;
      if (action === 'mutuelle-bureau-validate') { await validateMutuelleBureau(button.dataset.role); }
      else if (action === 'fiche-print') {
        const sheet = viewContainer.querySelector('#chefFicheSheet');
        if (sheet) await exportPDF(sheet, `fiche_synthese_T${selectedTerm}.pdf`, { orientation: 'portrait', format: 'a4', margin: 5 });
      }
      else if (action === 'fiche-preview') {
        const sheet = viewContainer.querySelector('#chefFicheSheet');
        if (sheet) openPreview({ title: 'Fiche Synthèse', html: sheet.outerHTML, onPrint: printPage });
      }
      else if (action === 'fiche-excel') exportFicheExcel();
      else if (action === 'register-mode') { registerMode = button.dataset.mode === 'monthly' ? 'monthly' : 'daily'; await renderRegistres(); }
      else if (action === 'register-print') {
        const sheet = viewContainer.querySelector('#chefRegisterSheet');
        if (sheet) await exportPDF(sheet, registerMode === 'daily' ? 'registre_appel_journalier.pdf' : 'fiche_arret_mensuel.pdf');
      }
      else if (action === 'register-preview') {
        const sheet = viewContainer.querySelector('#chefRegisterSheet');
        if (sheet) openPreview({ title: registerMode === 'daily' ? 'Registre d\'appel' : 'Fiche d\'arrêt mensuel', html: sheet.outerHTML, onPrint: printPage });
      }
      else if (action === 'register-excel') exportRegisterExcel();
      else if (action === 'agents-excel') exportAgentsExcel();
      else if (action === 'agents-print') printSheet('#agentsSheet', 'Liste de tous les agents de la CEB');
      else if (action === 'directors-excel') exportDirectorsExcel();
      else if (action === 'directors-print') printSheet('#directorsSheet', 'Liste des Directeurs et Contacts');
      else if (action === 'fin-annee-preview') { const sheet = viewContainer.querySelector('#chefFinAnneeWrap'); if (sheet) openPreview({ title: "Proposition de Fin d'Année", html: sheet.innerHTML, onPrint: printPage }); }
      else if (action === 'fin-annee-print') printPage();
      else if (action === 'fin-annee-excel') { if (finAnneeProposition) exportPropositionXLSX({ ...finAnneeProposition, filename: 'proposition_fin_annee_chef_ceb.xlsx' }); }
    } catch (error) {
      viewContainer.innerHTML = errorCard(error);
    }
  });
  renderSubView('fiches');
}