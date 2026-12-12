/** Espace Chef de la CEB : consultation centralisée des fiches, registres et agents. */
import { esc, formatClassName, formatPct } from '../utils/format.js';
import { sortStudents, studentFullName } from '../utils/students.js';
import { downloadXLSX, exportPDF, printPage } from '../utils/export.js';
import { openPreview } from '../utils/preview.js';
import { BILAN_FIXED_SHEET_CSS, centerBilanClassHeading } from '../utils/bilan-a4.js';
import { getAgentEmployment, getAgentFunction, getAgentNameParts, agentMonths } from '../utils/agents.js';
import { mergeSchoolChoices } from '../utils/schools.js';
import { fetchClassTeacherNames, fetchClassTeacherProfiles, fetchSchoolConseilByClass } from '../utils/teachers.js';
import { fetchBilanAttendanceRate } from '../utils/attendance.js';
import { directorStampContext, stampHTMLForProfile } from '../utils/stamp.js';
import { loadPaiRecord } from '../utils/pai.js';
import { profileMatchesVisa, signatureUrlForProfile } from '../utils/signature.js';
import {
  computeSubjectRows, renderBilanTrimestrielHTML, computeBilanNumbers,
  renderEffectifsToolbarHTML, syncPaiToolbarRate, findPaiSubjectRow, wirePaiToolbarAutoFill
} from '../utils/synthese.js';
import {
  buildFinAnneeRows, computeFinAnneeStats, aggregateFinAnneeStats, exportFinAnneeStatsXLSX,
  loadFinAnneeState, renderFinAnneeClosingSheetHTML, readStatsOverridesFromDOM, applyStatsOverrides
} from '../utils/fin-annee.js';
import {
  EXAM_NUMBERS, EXAM_SCOPE_OPTIONS, computeExamRows, examBilanTitle, examLevelLabel, examNumberFromExam,
  examNumberLabel, examSessionLabel, examSyntheseCSVRows, renderExamEntryTable, renderExamSyntheseHTML,
  mountExamBilanCEBView
} from '../utils/examens-blancs.js';
import { normalizeExamSubjects, sportSubjectFor, loadSportRecords, computeSportRows, sportExamNotes, isMockExamEligibleClass } from '../utils/examens-blancs-sport.js';
import { getStudentAnnual } from '../utils/stats.js';
import { computeEffectifDefaults, loadEffectifs } from '../utils/effectifs.js';
import { computeFicheArretMensuel, computeMonthlyRegister, renderFicheArretMensuelHTML, renderMonthlyRegisterTable, schoolMonths } from '../utils/registre.js';
import { renderFicheA, renderFicheB, regulatoryHoursForDate } from '../utils/presence-officielle.js';
import {
  computeTableauSynoptique, loadSynoptiqueSchoolsData, loadSelectedDisciplines, loadSynoptiqueComments,
  renderDisciplinesFilterBar, renderTableauSynoptiqueHTML, wireSynoptiqueInteractiveControls,
  computeEvaluatedDisciplines
} from '../utils/tableau-synoptique.js';
import { swrQuery, cacheKey, cacheKeys, getCached } from '../utils/fastCache.js';
import { PROFILE_DIRECTORY_COLUMNS } from '../utils/profileLite.js';

const REGISTER_MONTHS = ['Octobre', 'Novembre', 'Décembre', 'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin'];
const OFFICE_ROLES = ['encadreur', 'chef_personnel', 'chef-personnel', 'statisticien', 'responsable_examens'];

export function renderChefCEB(state) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';
  return `<div class="role-layout"><aside class="role-sidebar"><div class="role-brand"><strong>Educ CEB</strong><span>Chef CEB — ${esc(profile.full_name || '')}</span></div><nav class="role-nav" aria-label="Modules Chef de la CEB"><button class="nav-item active" data-view="fiches">📋 Fiche Synthèse</button><button class="nav-item" data-view="examens-blancs">📝 Examens Blancs</button><button class="nav-item" data-view="bilan-examens-blancs">📊 Bilan Examens Blancs CEB</button><button class="nav-item" data-view="synoptique">📊 Tableau Synoptique de l'École</button><button class="nav-item" data-view="registres">📅 Registre d'appel journalier &amp; Fiche d'arrêt mensuel</button><button class="nav-item" data-view="agents">👥 Liste de tous les agents de la CEB</button><button class="nav-item" data-view="directeurs">🏫 Liste des Directeurs et Contacts</button><button class="nav-item" data-view="fin-annee">🎓 Tableau Stat. Fin d'Année</button><button class="nav-item" data-view="presence">📋 Présence des agents (Fiches A &amp; B)</button></nav><div class="role-footer"><button class="btn-logout" onclick="window.logout()">🚪 Quitter</button></div></aside><div class="role-content"><header class="role-topbar"><div><h1 id="pageTitle">Fiche Synthèse</h1><p id="pageSubtitle">Filtrée par École, Classe et Trimestre — lecture seule</p></div></header><main class="role-main"><div id="viewContainer"></div></main></div></div>`;
}

export function setupChefCEB(container, state, render, supabase) {
  const viewContainer = container.querySelector('#viewContainer');
  const navItems = Array.from(container.querySelectorAll('.nav-item'));
  const actualProfile = state.realProfile || state.profile || {};
  const stampProfile = { ...actualProfile, role: state.profile?.role || actualProfile.role };
  const chefStamp = stampHTMLForProfile(stampProfile, 'CEB de Bagré');
  let activeView = 'fiches', schools = [], selectedSchoolId = '', selectedClassId = '', selectedTerm = 1;
  let selectedMonth = REGISTER_MONTHS.includes(monthName()) ? monthName() : 'Octobre', registerMode = 'daily';
  let staffProfiles = [], staffSchools = [], staffClasses = [], staffSearch = '', staffSchoolFilter = '';
  let presenceProfiles = [], presenceSchools = [], presenceDate = isoToday(), presenceMonth = monthName(), presenceRecords = [], presenceMonthRecords = [];
  let currentFiche = null, currentRegister = null, currentDirectors = [];
  let finAnneeStats = null; let finAnneeOverrides = {};
  let chefExamClassId = '', chefExamNumber = 1, chefExamLevel = 'Niveau CEB';
  const headings = {
    fiches: ['Fiche Synthèse', 'Filtrée par École, Classe et Trimestre — lecture seule'],
    synoptique: ["Tableau Synoptique de l'École", 'Résultats des évaluations harmonisées par sous-cycle — lecture seule'],
    registres: ["Registre d'appel journalier & Fiche d'arrêt mensuel", 'Filtrés par École, Classe et Mois'],
    agents: ['Liste de tous les agents de la CEB', 'Répertoire complet des agents et enseignants enregistrés'],
    directeurs: ['Liste des Directeurs et Contacts', 'Contacts des directeurs'],
    'fin-annee': ["Tableau Statistique de Fin d'Année", "Par école et pour toute la CEB — 3 blocs + Grand Total (G/F/T)"],
    presence: ['Présence des agents (Fiches A & B)', 'Directeurs et agents du bureau de la CEB — Chef de la CEB exclu'],
    'examens-blancs': ['Examens Blancs CM1 / CM2', 'Consultation et Fiche Synthèse officielle par examen blanc'],
    'bilan-examens-blancs': ['Bilan Examens Blancs CEB', 'Une ligne par école — TOTAL CEB']
  };
  function isoToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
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
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger le tableau synoptique'); }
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
      viewContainer.innerHTML = `<style>${BILAN_FIXED_SHEET_CSS}@media print{.fiche-synthese-a4 .synthese-sheet .synthese-header{height:55px!important;min-height:55px!important;max-height:55px!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table{table-layout:fixed!important;width:100%!important}.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table th,.fiche-synthese-a4 .synthese-sheet table.synthese-subject-table td{font-size:7.5px!important;line-height:1.1!important;padding:1.5px 2px!important}.fiche-synthese-a4 .synthese-sheet .synthese-signatures{margin-top:6px!important}}</style>${selectionControls({ term: true, schoolOptions })}<div id="chefFicheSheet" class="card" style="margin-top:16px"></div>`;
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
      target.innerHTML = `<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="fiche-excel">📥 Exporter en Excel</button><button class="btn secondary" data-action="fiche-print">📄 Exporter en PDF</button></div>${renderEffectifsToolbarHTML({ effectifs, term, pai, subjects })}<div class="fiche-synthese-preview"><div id="syntheseSheet" class="fiche-synthese-a4">${renderBilanTrimestrielHTML({ schoolName, cls, students, subjects, notes, term, pai, teacherNames: teachers.map(p => p.full_name), teacherSigners: teachers, conseilByClass, visaDirecteur: visa, visaDirecteurSignatureUrl: directorContext?.signatureUrl || (director ? signatureUrlForProfile(director) : ''), directorStampSVG, directorName: director ? director.full_name : '', effectifs, editable: false, activeSchoolYear: scope.year, attendanceRate })}</div></div>`;
      centerBilanClassHeading(target);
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
    const averages = (students || []).filter(student => student.status !== 'A').map(student => {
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
    const info = monthInfo(), config = ctx.configs.find(row => row.mois === selectedMonth) || {}, dates = (config.jours_valides?.length ? config.jours_valides : (config.jours_pointes?.length ? config.jours_pointes : weekdays(info))).slice(0, 31), absent = new Set(ctx.presences.filter(row => row.statut === 'A').map(row => `${row.eleve_id}|${row.date_jour}`)), students = ctx.students.filter(row => row.status !== 'A');
    currentRegister = { mode: 'daily', ctx, dates, absent };
    target.innerHTML = `<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="register-excel">📥 Exporter en Excel</button><button class="btn secondary" data-action="register-print">📄 Exporter en PDF</button></div><section class="monthly-register-sheet"><h3 style="margin-top:0">📋 Registre d'appel journalier — ${esc(selectedMonth)}</h3><p><strong>École :</strong> ${esc(ctx.schoolName)} &nbsp; <strong>Classe :</strong> ${esc(formatClassName(ctx.cls))}</p><div class="table-wrap" style="overflow-x:auto"><table style="min-width:${Math.max(900, 260 + dates.length * 42)}px"><thead><tr><th rowspan="2">N°</th><th rowspan="2">Nom et Prénom(s)</th><th rowspan="2">Sexe</th><th colspan="${dates.length}">Jours pointés</th><th rowspan="2">Abs.</th></tr><tr>${dates.map(d => `<th>${esc(d.slice(8))}</th>`).join('')}</tr></thead><tbody>${students.map((student, index) => { const count = dates.filter(d => absent.has(`${student.id}|${d}`)).length, female = String(student.gender || '').toUpperCase() === 'F'; return `<tr style="${female ? 'color:#dc2626' : ''}"><td>${index + 1}</td><td>${esc(studentFullName(student))}</td><td>${esc(student.gender || '—')}</td>${dates.map(d => `<td style="text-align:center;color:${absent.has(`${student.id}|${d}`) ? '#dc2626' : '#16a34a'};font-weight:700">${absent.has(`${student.id}|${d}`) ? 'A' : 'P'}</td>`).join('')}<td style="text-align:center;color:#dc2626;font-weight:700">${count}</td></tr>`; }).join('') || `<tr><td colspan="${dates.length + 4}">Aucun élève enregistré.</td></tr>`}</tbody></table></div><p style="margin-bottom:0;color:#64748b">P = Présent · A = Absent. Consultation en lecture seule.</p></section>`;
  }
  function renderMonthlyRegister(target, ctx) {
    const info = monthInfo(), byMonth = Object.fromEntries(ctx.configs.map(row => [row.mois, row])), config = byMonth[selectedMonth] || {}, data = computeFicheArretMensuel(ctx.students, ctx.presences, info, config.jours_valides || config.jours_pointes || []), year = info.year - (info.month >= 9 ? 0 : 1), rows = computeMonthlyRegister(ctx.students, ctx.presences, year, Object.fromEntries(REGISTER_MONTHS.map(m => [m, byMonth[m]?.jours_valides || byMonth[m]?.jours_pointes || []]))).filter(row => row.name === selectedMonth), directorStamp = config.visa_directeur_nom ? { date: config.visa_directeur_date || '', nom: config.visa_directeur_nom, signatureUrl: config.visa_directeur_signature || '' } : null, encadreurStamp = config.visa_encadreur_nom ? { date: config.visa_encadreur_date || '', nom: config.visa_encadreur_nom, signatureUrl: config.visa_encadreur_signature || '' } : null;
    currentRegister = { mode: 'monthly', ctx, data, rows };
    target.innerHTML = `<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:12px"><button class="btn" data-action="register-excel">📥 Exporter en Excel</button><button class="btn secondary" data-action="register-print">📄 Exporter en PDF</button></div><div class="portrait-sheet">${renderFicheArretMensuelHTML({ schoolName: ctx.schoolName, className: formatClassName(ctx.cls), monthName: selectedMonth, data, teacherNames: ctx.teachers.map(p => p.full_name), teacherSigners: ctx.teachers, visaDirecteur: config.visa_directeur || '', visaDirecteurSignatureProfile: ctx.director && profileMatchesVisa(config.visa_directeur || '', ctx.director) ? ctx.director : null, showVisaButton: false, onVisaLabel: '', directorStamp, cebStampSVG: chefStamp, cebSignatureUrl: signatureUrlForProfile(actualProfile), cebName: actualProfile.full_name || '' })}</div><section class="monthly-register-sheet" style="margin-top:16px"><h3>Visa du Directeur et de l'Encadreur — ${esc(selectedMonth)}</h3>${renderMonthlyRegisterTable(rows, { visaDirecteurByMonth: { [selectedMonth]: config.visa_directeur || '' }, visaEncadreurByMonth: { [selectedMonth]: config.visa_encadreur || '' }, visaDirectorStamps: { [selectedMonth]: directorStamp }, visaEncadreurStamps: { [selectedMonth]: encadreurStamp } })}</section>`;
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
      const students = ctx.students.filter(student => student.status !== 'A');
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
          supabase.from('profiles').select(PROFILE_DIRECTORY_COLUMNS).order('full_name'),
          supabase.from('schools').select('id,name,ceb').order('name'),
          supabase.from('classes').select('id,name,level,school_id')
        ]);
        const error = profilesR.error || schoolsR.error || classesR.error; if (error) throw error;
        return { profiles: profilesR.data || [], schools: schoolsR.data || [], classes: classesR.data || [] };
      }, data => {
        staffProfiles = (data.profiles || []).filter(p => p.role !== 'super_admin');
        staffSchools = mergeSchoolChoices(data.schools || []);
        staffClasses = data.classes || [];
        if (activeView === 'agents') renderAgentTable();
      });
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger la liste des agents'); }
  }
  function filteredStaff() { const search = staffSearch.trim().toLocaleLowerCase('fr-FR'); return staffProfiles.filter(profile => { const school = profileSchoolName(profile).toLocaleLowerCase('fr-FR'), text = [profile.full_name, profile.nom, profile.prenom, profile.matricule, getAgentEmployment(profile), getAgentFunction(profile), school, profileClassName(profile), phoneOf(profile)].join(' ').toLocaleLowerCase('fr-FR'); const schoolMatches = !staffSchoolFilter || String(profile.school_id || profile.ecole_id || '') === staffSchoolFilter || school === staffSchoolFilter.toLocaleLowerCase('fr-FR'); return schoolMatches && (!search || text.includes(search)); }); }
  function renderAgentTable() {
    const rows = filteredStaff(); viewContainer.innerHTML = `<section id="agentsSheet" class="card landscape-sheet wide-sheet"><div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:14px"><div class="form-group" style="margin:0;min-width:240px;flex:1"><label for="staffSearch">Rechercher</label><input id="staffSearch" value="${esc(staffSearch)}" placeholder="Nom, matricule, emploi, contact…"></div><div class="form-group" style="margin:0;min-width:240px"><label for="staffSchoolFilter">École / Structure</label><select id="staffSchoolFilter"><option value="">Toutes les écoles / structures</option>${staffSchools.map(s => `<option value="${esc(s.id)}"${staffSchoolFilter === String(s.id) ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="CEB de Bagré"${staffSchoolFilter === 'CEB de Bagré' ? ' selected' : ''}>CEB de Bagré</option></select></div><button class="btn" data-action="agents-excel">📊 Exporter Excel</button><button class="btn secondary" data-action="agents-print">🖨️ Imprimer / PDF</button></div><h3>👥 Liste de tous les agents de la CEB</h3><div class="table-wrap"><table><thead><tr><th>Matricule</th><th>Nom &amp; Prénom(s)</th><th>Sexe</th><th>Emploi</th><th>Fonction</th><th>École / Structure</th><th>Classe tenue</th><th>Contact</th></tr></thead><tbody>${rows.map(p => { const female = agentGender(p) === 'F'; return `<tr style="${female ? 'color:#dc2626' : ''}"><td>${esc(p.matricule || '—')}</td><td><strong>${esc(p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ') || '—')}</strong></td><td>${esc(agentGender(p))}</td><td>${esc(getAgentEmployment(p))}</td><td>${esc(getAgentFunction(p))}</td><td>${esc(profileSchoolName(p))}</td><td>${esc(profileClassName(p))}</td><td>${esc(phoneOf(p))}</td></tr>`; }).join('') || '<tr><td colspan="8">Aucun agent correspondant.</td></tr>'}</tbody><tfoot><tr style="color:#16a34a;font-weight:800"><td colspan="7">TOTAL DES AGENTS AFFICHÉS</td><td>${rows.length}</td></tr></tfoot></table></div></section>`;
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
            getAgentEmployment(p),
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

  function attendanceProfiles() { return presenceProfiles.filter(p => p.role !== 'chef_ceb' && p.role !== 'super_admin' && (p.role === 'directeur' || OFFICE_ROLES.includes(p.role) || String(p.lieu_travail || '').toLowerCase() === 'ceb')); }
  function attendanceStructure(profile) { return profile.role === 'directeur' ? profileSchoolName(profile, presenceSchools) : 'Bureau de la CEB'; }
  function recordFor(agentId) { return presenceRecords.find(row => String(row.agent_id) === String(agentId) && String(row.date_jour) === presenceDate) || null; }
  function presenceToolbarHTML() {
    return `<div class="card no-print"><div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap"><div class="form-group" style="margin:0;min-width:190px"><label for="presenceDate">Date du jour (FICHE A)</label><input id="presenceDate" type="date" value="${esc(presenceDate)}"></div><div class="form-group" style="margin:0;min-width:190px"><label for="presenceMonth">Mois du bilan (FICHE B)</label><select id="presenceMonth">${agentMonths.map(m => `<option value="${esc(m)}"${m === presenceMonth ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></div><button class="btn" data-action="presence-save">💾 Enregistrer FICHE A</button><button class="btn" data-action="presence-b-save">💾 Enregistrer FICHE B</button><button class="btn" data-action="presence-excel">📊 Exporter Excel</button><button class="btn secondary" data-action="presence-print">🖨️ Imprimer / PDF</button></div><p id="presenceStatus" role="status"></p></div><div class="card" style="margin-top:16px"><div id="presenceSheetA"></div></div><div class="card" style="margin-top:16px"><div id="presenceSheetB"></div></div>`;
  }
  async function renderPresence() {
    const scope = { date: presenceDate, month: presenceMonth };
    // Préfixe presences_agents : le cache est invalidé automatiquement après chaque écriture.
    const key = cacheKey('presences_agents', { vue: 'chef', date_jour: presenceDate, mois: presenceMonth });
    try {
      await swrQuery(key, async () => {
        const [profilesR, schoolsR, dailyR, monthlyR] = await Promise.all([
          supabase.from('profiles').select(PROFILE_DIRECTORY_COLUMNS).order('full_name'),
          supabase.from('schools').select('id,name,ceb').order('name'),
          supabase.from('presences_agents').select('*').eq('date_jour', scope.date),
          supabase.from('presences_agents').select('*').eq('mois', scope.month)
        ]);
        const error = profilesR.error || schoolsR.error || dailyR.error || monthlyR.error; if (error) throw error;
        return { profiles: profilesR.data || [], schools: schoolsR.data || [], daily: dailyR.data || [], monthly: monthlyR.data || [] };
      }, (data, meta) => {
        if (activeView !== 'presence' || presenceDate !== scope.date || presenceMonth !== scope.month) return;
        if (!meta && viewContainer.querySelector('input:focus')) return;
        presenceProfiles = data.profiles || [];
        presenceSchools = mergeSchoolChoices(data.schools || []);
        presenceRecords = data.daily || [];
        presenceMonthRecords = data.monthly || [];
        viewContainer.innerHTML = presenceToolbarHTML();
        renderPresenceSheets();
      });
    } catch (error) { viewContainer.innerHTML = errorCard(error, 'charger les Fiches A et B'); }
  }
  async function loadPresence() {
    const scope = { date: presenceDate, month: presenceMonth };
    const key = cacheKey('presences_agents', { vue: 'chef_records', date_jour: presenceDate, mois: presenceMonth });
    await swrQuery(key, async () => {
      const [daily, monthly] = await Promise.all([
        supabase.from('presences_agents').select('*').eq('date_jour', scope.date),
        supabase.from('presences_agents').select('*').eq('mois', scope.month)
      ]);
      const error = daily.error || monthly.error; if (error) throw error;
      return { daily: daily.data || [], monthly: monthly.data || [] };
    }, (data, meta) => {
      if (activeView !== 'presence' || presenceDate !== scope.date || presenceMonth !== scope.month) return;
      if (!meta && viewContainer.querySelector('input:focus')) return;
      presenceRecords = data.daily || [];
      presenceMonthRecords = data.monthly || [];
      renderPresenceSheets();
    });
  }
  function renderPresenceSheets() {
    const a = viewContainer.querySelector('#presenceSheetA'), b = viewContainer.querySelector('#presenceSheetB'); if (!a || !b) return; const agents = attendanceProfiles(), dateFr = new Date(`${presenceDate}T00:00:00`).toLocaleDateString('fr-FR');
    a.innerHTML = renderFicheA({ structure: 'CEB de Bagré / Boulgou', date: dateFr, isoDate: presenceDate, heure: presenceRecords[0]?.heure_appel || regulatoryHoursForDate(presenceDate), signerLabel: 'Le Chef de la CEB', signerName: actualProfile.full_name || '', signerStamp: chefStamp, signatureUrl: signatureUrlForProfile(actualProfile), editable: true, actionName: 'data-action="presence-toggle"', agentAttr: 'data-agent', agents: agents.map(p => { const r = recordFor(p.id), present = !r || (r.present !== false && !r.absent); return { id: p.id, full_name: p.full_name, gender: p.sexe || p.gender, matricule: p.matricule, emploi: getAgentEmployment(p), fonction: getAgentFunction(p), present, absent: !present, heure: r?.heure || 0, jour: r?.jour ?? (present ? 0 : 1) }; }) });
    b.innerHTML = renderFicheB({ structure: 'CEB de Bagré / Boulgou', date: dateFr, mois: presenceMonth, annee: presenceDate.slice(0, 4), signerLabel: 'Le Chef de la CEB', signerName: actualProfile.full_name || '', signerStamp: chefStamp, signatureUrl: signatureUrlForProfile(actualProfile), editable: true, agentAttr: 'data-agent', rows: agents.map(p => { const rows = presenceMonthRecords.filter(r => String(r.agent_id) === String(p.id)); return { id: p.id, full_name: p.full_name, gender: p.sexe || p.gender, matricule: p.matricule, emploi: getAgentEmployment(p), fonction: getAgentFunction(p), structure: attendanceStructure(p), heure: rows.reduce((sum, r) => sum + (Number(r.heure) || 0), 0), jour: rows.reduce((sum, r) => sum + (Number(r.jour) || 0), 0), mesures: rows.find(r => r.mesures_prises)?.mesures_prises || '', references: rows.find(r => r.references_pieces)?.references_pieces || '' }; }) });
  }

  function printPresence() {
    const a = viewContainer.querySelector('#presenceSheetA'), b = viewContainer.querySelector('#presenceSheetB');
    if (!a || !b) return;
    openPreview({ title: 'Présence des agents — Fiches A & B', html: a.innerHTML + b.innerHTML, onPrint: printPage });
  }

  function exportPresenceExcel() {
    const agents = attendanceProfiles();
    const sheetA = [
      ['N°', 'Matricule', 'Nom & Prénom(s)', 'Sexe', 'Emploi', 'Fonction', 'Structure', 'Date', 'Présence', 'Observation'],
      ...agents.map((p, index) => {
        const record = recordFor(p.id);
        const present = !record || (record.present !== false && !record.absent);
        return [index + 1, p.matricule || '', p.full_name || '', agentGender(p), getAgentEmployment(p), getAgentFunction(p), attendanceStructure(p), presenceDate, present ? 'Présent' : 'Absent', record?.observation || ''];
      })
    ];
    const sheetB = [
      ['N°', 'Matricule', 'Nom & Prénom(s)', 'Sexe', 'Emploi', 'Fonction', 'Structure', 'Mois', 'Heures', 'Jours', 'Mesures prises', 'Références pièces'],
      ...agents.map((p, index) => {
        const rows = presenceMonthRecords.filter(record => String(record.agent_id) === String(p.id));
        return [
          index + 1, p.matricule || '', p.full_name || '', agentGender(p), getAgentEmployment(p), getAgentFunction(p), attendanceStructure(p), presenceMonth,
          rows.reduce((sum, record) => sum + (Number(record.heure) || 0), 0),
          rows.reduce((sum, record) => sum + (Number(record.jour) || 0), 0),
          rows.find(record => record.mesures_prises)?.mesures_prises || '',
          rows.find(record => record.references_pieces)?.references_pieces || ''
        ];
      })
    ];
    downloadXLSX(`presence_agents_${presenceDate}_FicheA_${String(presenceMonth).toLowerCase()}_FicheB.xlsx`, [
      { name: 'Fiche A', rows: sheetA },
      { name: 'Fiche B', rows: sheetB }
    ]);
  }

  async function togglePresence(cell) {
    const agent = cell.dataset.agent, existing = recordFor(agent) || {}, present = cell.dataset.targetPresent === 'true';
    const profile = presenceProfiles.find(p => String(p.id) === String(agent)) || {};
    const payload = { agent_id: agent, date_jour: presenceDate, mois: presenceMonth, ecole_id: profile.school_id || profile.ecole_id || null, ecole_nom: attendanceStructure(profile), present, absent: !present, heure: present ? 0 : (existing.heure || 0), jour: present ? 0 : (existing.jour || 1), heure_appel: viewContainer.querySelector('.fiche-heure-appel')?.value.trim() || regulatoryHoursForDate(presenceDate), observation: existing.observation || '' };
    const status = viewContainer.querySelector('#presenceStatus');
    if (cell.isConnected) { cell.style.pointerEvents = 'none'; cell.style.opacity = '0.6'; }
    if (status) { status.textContent = '⏳ Enregistrement…'; status.style.color = '#64748b'; }
    // Mise à jour optimiste des fiches avant la réponse réseau.
    const index = presenceRecords.findIndex(row => String(row.agent_id) === String(agent) && String(row.date_jour) === presenceDate);
    const previous = index >= 0 ? { ...presenceRecords[index] } : null;
    const optimistic = { ...(previous || {}), ...payload };
    if (index >= 0) presenceRecords[index] = optimistic; else presenceRecords.push(optimistic);
    renderPresenceSheets();
    try {
      const result = existing.id
        ? await supabase.from('presences_agents').update(payload).eq('id', existing.id)
        : await supabase.from('presences_agents').insert(payload);
      if (result.error) throw result.error;
      await loadPresence();
      if (status) status.textContent = '';
    } catch (error) {
      if (previous) presenceRecords[index] = previous;
      else presenceRecords = presenceRecords.filter(row => row !== optimistic);
      renderPresenceSheets();
      throw error;
    } finally {
      if (cell.isConnected) { cell.style.pointerEvents = ''; cell.style.opacity = ''; }
      if (status) status.style.color = '';
    }
  }
  async function savePresence(kind) {
    const status = viewContainer.querySelector('#presenceStatus');
    const button = viewContainer.querySelector(kind === 'A' ? '[data-action="presence-save"]' : '[data-action="presence-b-save"]');
    const originalLabel = button ? button.innerHTML : '';
    if (button) { button.disabled = true; button.textContent = '⏳ Enregistrement…'; }
    if (status) { status.textContent = '⏳ Enregistrement…'; status.style.color = '#64748b'; }
    try { const agents = attendanceProfiles(); if (kind === 'A') { const callHour = viewContainer.querySelector('.fiche-heure-appel')?.value.trim() || regulatoryHoursForDate(presenceDate), rows = agents.map(p => { const r = recordFor(p.id) || {}, present = r.present !== false && !r.absent; return { agent_id: p.id, date_jour: presenceDate, mois: presenceMonth, ecole_id: p.school_id || p.ecole_id || null, ecole_nom: attendanceStructure(p), present, absent: !present, heure: present ? 0 : Number(viewContainer.querySelector(`.fiche-heure[data-agent="${p.id}"]`)?.value ?? r.heure ?? 0), jour: present ? 0 : Number(viewContainer.querySelector(`.fiche-jour[data-agent="${p.id}"]`)?.value ?? r.jour ?? 1), heure_appel: callHour, observation: r.observation || '' }; }); const result = await supabase.from('presences_agents').upsert(rows, { onConflict: 'agent_id,date_jour' }); if (result.error) throw result.error; status.textContent = '✅ FICHE A enregistrée.'; } else { const results = await Promise.all(agents.map(p => supabase.from('presences_agents').update({ mesures_prises: viewContainer.querySelector(`.fiche-mesures[data-agent="${p.id}"]`)?.value.trim() || '', references_pieces: viewContainer.querySelector(`.fiche-references[data-agent="${p.id}"]`)?.value.trim() || '' }).eq('agent_id', p.id).eq('mois', presenceMonth))); const failed = results.find(r => r.error); if (failed) throw failed.error; status.textContent = '✅ FICHE B enregistrée.'; } status.style.color = '#16a34a'; await loadPresence(); } catch (error) { if (status) { status.textContent = `❌ ${error.message || error}`; status.style.color = '#dc2626'; } } finally { if (button) { button.disabled = false; button.innerHTML = originalLabel; } }
  }

  async function renderFinAnnee() {
    try {
      await loadSchools();
      viewContainer.innerHTML = `<div class="card no-print"><div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
        <div class="form-group" style="margin:0;min-width:260px"><label for="finSchool">École</label>
          <select id="finSchool"><option value="__all__" ${selectedSchoolId==='__all__'?'selected':''}>Toute la CEB de Bagré</option>${schools.map(s=>`<option value="${esc(s.id)}" ${String(s.id)===String(selectedSchoolId)?'selected':''}>${esc(s.name)}</option>`).join('')}</select>
        </div>
        <button class="btn" data-action="fin-annee-preview">👁 Aperçu</button>
        <button class="btn" data-action="fin-annee-print">🖨️ Imprimer / PDF</button>
        <button class="btn secondary" data-action="fin-annee-excel">📊 Exporter Excel</button>
      </div></div><div id="chefFinAnneeWrap" style="margin-top:16px"><div class="card"><p style="color:#64748b">Chargement…</p></div></div>`;
      await renderFinAnneeSheet();
    } catch (error) { viewContainer.innerHTML = errorCard(error, "charger le tableau statistique de fin d'année"); }
  }

  async function renderFinAnneeSheet() {
    const wrap = viewContainer.querySelector('#chefFinAnneeWrap');
    if (!wrap) return;
    const schoolFilter = viewContainer.querySelector('#finSchool')?.value || selectedSchoolId || '__all__';
    selectedSchoolId = schoolFilter;
    const targetSchools = schoolFilter === '__all__' ? schools.filter(s=>!s.isFallback) : schools.filter(s => String(s.id) === String(schoolFilter));
    const classResults = await Promise.all(targetSchools.map(async sch => {
      const { data: classes } = await supabase.from('classes').select('*').eq('school_id', sch.id).order('name');
      return Promise.all((classes || []).map(async cls => {
        const { data: students } = await supabase.from('students').select('*').eq('class_id', cls.id);
        const annual = await getStudentAnnual(supabase, cls, students || []).catch(() => []);
        const st = loadFinAnneeState(cls.id);
        return computeFinAnneeStats(buildFinAnneeRows(annual || [], st));
      }));
    }));
    finAnneeStats = aggregateFinAnneeStats(classResults.flat());
    const stats = applyStatsOverrides(finAnneeStats, finAnneeOverrides);
    const schoolName = schoolFilter === '__all__' ? 'Toute la CEB de Bagré' : (targetSchools[0]?.name || '');
    const directorContext = schoolFilter === '__all__' ? {} : await directorStampContext(supabase, {
      schoolId: schoolFilter,
      schoolName
    });
    const teacherSchoolIds = schoolFilter === '__all__'
      ? targetSchools.map(school => school.id).filter(Boolean)
      : (schoolFilter ? [schoolFilter] : []);
    let teacherSigners = [];
    if (teacherSchoolIds.length) {
      let teacherResult = await supabase.from('profiles').select('id,full_name,signature_url,role')
        .in('school_id', teacherSchoolIds).eq('role', 'titulaire').order('full_name');
      if (teacherResult.error) {
        teacherResult = await supabase.from('profiles').select('id,full_name,signature_url,role')
          .in('ecole_id', teacherSchoolIds).eq('role', 'titulaire').order('full_name');
      }
      if (teacherResult.error) throw teacherResult.error;
      teacherSigners = teacherResult.data || [];
    }
    wrap.innerHTML = renderFinAnneeClosingSheetHTML({
      stats, schoolName, className: schoolFilter === '__all__' ? 'Toutes les classes' : 'Toutes les classes de l\'école',
      schoolYear: state.activeSchoolYear || '',
      directorName: directorContext.profile?.full_name || '',
      directorStampHTML: directorContext.stampHTML || '',
      directorSignatureUrl: directorContext.signatureUrl || '',
      teacherSigners,
      chefName: actualProfile?.full_name || '',
      chefStampHTML: chefStamp, chefSignatureUrl: signatureUrlForProfile(actualProfile),
      editable: true, idPrefix: 'chefFinAnnee'
    });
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

  async function renderSubView(view) { activeView = view; const [title, subtitle] = headings[view] || headings.fiches; container.querySelector('#pageTitle').textContent = title; container.querySelector('#pageSubtitle').textContent = subtitle; if (view === 'fiches') return renderFiches(); if (view === 'synoptique') return renderChefSynoptique(); if (view === 'registres') return renderRegistres(); if (view === 'agents') return renderAgents(); if (view === 'directeurs') return renderDirecteurs(); if (view === 'fin-annee') return renderFinAnnee(); if (view === 'examens-blancs') return renderExamensBlancs(); if (view === 'bilan-examens-blancs') return renderChefBilanExamensBlancs(); return renderPresence(); }
  navItems.forEach(item => item.addEventListener('click', () => { navItems.forEach(node => node.classList.remove('active')); item.classList.add('active'); renderSubView(item.dataset.view); }));
  viewContainer.addEventListener('change', async event => { try { if (event.target.id === 'chefSchool') { selectedSchoolId = event.target.value; selectedClassId = ''; const classes = await loadClasses(); const teacherNames = activeView === 'fiches' ? await fetchClassTeacherNames(supabase, classes) : null; fillClasses(classes, teacherNames); if (activeView === 'fiches') await renderFicheSynthese(); else await renderRegister(); } else if (event.target.id === 'chefClass') { selectedClassId = event.target.value; if (activeView === 'fiches') await renderFicheSynthese(); else await renderRegister(); } else if (event.target.id === 'chefTerm') { selectedTerm = Number(event.target.value) || 1; await renderFicheSynthese(); } else if (event.target.id === 'chefMonth') { selectedMonth = event.target.value; await renderRegister(); } else if (event.target.id === 'staffSchoolFilter') { staffSchoolFilter = event.target.value; renderAgentTable(); } else if (event.target.id === 'presenceDate') { presenceDate = event.target.value || presenceDate; await loadPresence(); } else if (event.target.id === 'presenceMonth') { presenceMonth = event.target.value; await loadPresence(); } else if (event.target.id === 'finSchool') { selectedSchoolId = event.target.value; finAnneeOverrides = {}; await renderFinAnneeSheet(); } else if (event.target.id === 'chefExamSchool') { selectedSchoolId = event.target.value; chefExamClassId = ''; await renderExamensBlancs(); } else if (event.target.id === 'chefExamClass') { chefExamClassId = event.target.value; await renderChefExamSheet(); } else if (event.target.id === 'chefExamNumber') { chefExamNumber = Number(event.target.value) || 1; await renderChefExamSheet(); } else if (event.target.id === 'chefExamLevel') { chefExamLevel = event.target.value || 'Niveau CEB'; await renderChefExamSheet(); } else if (event.target.closest && event.target.closest('#chefFinAnneeStatsSheet')) { finAnneeOverrides = readStatsOverridesFromDOM(viewContainer.querySelector('#chefFinAnneeStatsSheet')); } } catch (error) { viewContainer.innerHTML = errorCard(error); } });
  viewContainer.addEventListener('input', event => { if (event.target.id === 'staffSearch') { staffSearch = event.target.value; renderAgentTable(); } });
  viewContainer.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    try {
      const action = button.dataset.action;
      if (action === 'fiche-print') {
        const sheet = viewContainer.querySelector('#chefFicheSheet');
        if (sheet) await exportPDF(sheet, `fiche_synthese_T${selectedTerm}.pdf`, { orientation: 'portrait', format: 'a4', margin: 5 });
      }
      else if (action === 'fiche-excel') exportFicheExcel();
      else if (action === 'register-mode') { registerMode = button.dataset.mode === 'monthly' ? 'monthly' : 'daily'; await renderRegistres(); }
      else if (action === 'register-print') {
        const sheet = viewContainer.querySelector('#chefRegisterSheet');
        if (sheet) await exportPDF(sheet, registerMode === 'daily' ? 'registre_appel_journalier.pdf' : 'fiche_arret_mensuel.pdf');
      }
      else if (action === 'register-excel') exportRegisterExcel();
      else if (action === 'agents-excel') exportAgentsExcel();
      else if (action === 'agents-print') printSheet('#agentsSheet', 'Liste de tous les agents de la CEB');
      else if (action === 'directors-excel') exportDirectorsExcel();
      else if (action === 'directors-print') printSheet('#directorsSheet', 'Liste des Directeurs et Contacts');
      else if (action === 'fin-annee-preview') { finAnneeOverrides = readStatsOverridesFromDOM(viewContainer.querySelector('#chefFinAnneeStatsSheet')); const sheet = viewContainer.querySelector('#chefFinAnneeWrap'); if (sheet) openPreview({ title: "Tableau Statistique de Fin d'Année", html: sheet.innerHTML, onPrint: printPage, onCSV: () => exportFinAnneeStatsXLSX({ stats: applyStatsOverrides(finAnneeStats, finAnneeOverrides), schoolName: selectedSchoolId==='__all__'?'Toute la CEB de Bagré':(schools.find(s=>String(s.id)===String(selectedSchoolId))?.name||''), className: 'Toutes les classes', schoolYear: state.activeSchoolYear || '' }) }); }
      else if (action === 'fin-annee-print') { finAnneeOverrides = readStatsOverridesFromDOM(viewContainer.querySelector('#chefFinAnneeStatsSheet')); printPage(); }
      else if (action === 'fin-annee-excel') { finAnneeOverrides = readStatsOverridesFromDOM(viewContainer.querySelector('#chefFinAnneeStatsSheet')); exportFinAnneeStatsXLSX({ stats: applyStatsOverrides(finAnneeStats, finAnneeOverrides), schoolName: selectedSchoolId==='__all__'?'Toute la CEB de Bagré':(schools.find(s=>String(s.id)===String(selectedSchoolId))?.name||''), className: 'Toutes les classes', schoolYear: state.activeSchoolYear || '', filename: 'tableau_statistique_fin_annee_chef_ceb.xlsx' }); }
      else if (action === 'presence-toggle') await togglePresence(button);
      else if (action === 'presence-save') await savePresence('A');
      else if (action === 'presence-b-save') await savePresence('B');
      else if (action === 'presence-print') printPresence();
      else if (action === 'presence-excel') exportPresenceExcel();
    } catch (error) {
      const status = viewContainer.querySelector('#presenceStatus');
      if (status) { status.textContent = `❌ ${error.message || error}`; status.style.color = '#dc2626'; }
      else viewContainer.innerHTML = errorCard(error);
    }
  });
  renderSubView('fiches');
}