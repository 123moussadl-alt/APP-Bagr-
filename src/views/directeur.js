/**
 * Vue Directeur d'école — Lecture seule, effectifs centralisés
 * Pattern : render (HTML shell) + setup (logique + délégation d'événements)
 */

import { esc, formatClassName, formatPct } from '../utils/format.js';
import { loadClassNotes } from '../utils/notes.js';
import { isActiveStudent, sortStudents, studentStatusLabel } from '../utils/students.js';
import {
  fetchExamNotesFresh, mergeExamNotesIntoInputs, saveExamNotesAtomic
} from '../utils/atomic-notes.js';
import { cacheKey, cacheKeys, getCached, invalidateTable, swrQuery } from '../utils/fastCache.js';
import { PROFILE_DIRECTORY_COLUMNS, PROFILE_LITE_WITH_NAME_COLUMNS } from '../utils/profileLite.js';
import { downloadCSV, downloadXLSX, exportPDF, printPage, sharePDF, wirePDFExportButton } from '../utils/export.js';
import { computeGradeProgress, gradeProgressHTML, installMobileGradeUX } from '../utils/mobileUX.js';
import { guideBannerHTML, installUIGuards, kpiCardsHTML, mountQuickActions, roleHomeGridHTML } from '../utils/ui.js';
import { mountMutuelleView } from './mutuelle.js';
import { renderBulletinsHTML, bulletinTrimestreCSVRows } from '../utils/bulletin.js';
import { cahierNotesDisplayRows, createCahierNotesDocument, overlayGradeValues, renderCahierNotesHTML } from '../utils/cahier-notes.js';
import { computeMonthlyRegister, monthlyRegisterCSVRows, renderMonthlyRegisterTable, computeFicheArretMensuel, renderFicheArretMensuelHTML, monthlyClosureCSVRows, schoolMonths, formatVisaStampDate, ANNUAL_SYNTHESIS_TITLE } from '../utils/registre.js';
import { openPreview } from '../utils/preview.js';
import { BILAN_FIXED_SHEET_CSS, centerBilanClassHeading, openBilanTrimestrielPrintWindow } from '../utils/bilan-a4.js';
import { profileMatchesVisa, signatureBlockHTML, signatureUrlForProfile } from '../utils/signature.js';
import { fetchClassTeacherNames, fetchClassTeacherProfiles, fetchSchoolConseilByClass } from '../utils/teachers.js';
import { fetchBilanAttendanceRate } from '../utils/attendance.js';
import { directorStampContext, stampHTMLForProfile } from '../utils/stamp.js';
import {
  computeSubjectRows, renderBilanTrimestrielHTML, computeBilanNumbers,
  renderEffectifsToolbarHTML, wireEffectifsInputs
} from '../utils/synthese.js';
import { computeEffectifDefaults, loadEffectifs } from '../utils/effectifs.js';
import { renderFicheA, renderFicheB, regulatoryHoursForDate } from '../utils/presence-officielle.js';
import {
  EXAM_SCOPE_OPTIONS,
  EXAM_NUMBERS,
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
  rangLabel
} from '../utils/examens-blancs.js';
import {
  computeSportRows,
  isExamClass,
  isMockExamEligibleClass,
  loadSportRecords,
  normalizeExamSubjects,
  renderSportSheetHTML,
  sportCSVRows,
  sportExamNotes,
  sportSubjectFor
} from '../utils/examens-blancs-sport.js';
import { loadPaiRecord } from '../utils/pai.js';
import {
  computeSchoolTermSynthesis, loadSchoolTermData, renderSchoolTermSynthesisHTML,
  schoolTermSynthesisCSVRows, filterExistingClasses
} from '../utils/synthese-ecole.js';
import {
  computeTableauSynoptique, loadSynoptiqueSchoolsData, loadSelectedDisciplines, loadSynoptiqueComments,
  renderDisciplinesFilterBar, renderTableauSynoptiqueHTML, wireSynoptiqueInteractiveControls,
  exportTableauSynoptiqueXLSX, computeEvaluatedDisciplines
} from '../utils/tableau-synoptique.js';
import {
  agentMonths, computeAgentMonthlyRows, formatISODate, getAgentEmployment, getAgentFunction, getAgentNameParts,
  getCurrentSchoolYearStart, getSchoolMonthPeriod, isWeekday, mergeAgentAttendanceRecords,
  monthNameForDate, previousWorkingDate, readDailyAgentBackup, readLocalAgentRecordsForPeriod,
  writeDailyAgentBackup
} from '../utils/agents.js';
import { installNumberInputGuards } from '../utils/numberInput.js';
import { deactivateAccount, isAccountDeactivated, reactivateAccount } from '../utils/account-status.js';
import {
  GRADE_DRAFT_RESTORED_MESSAGE,
  NO_PENDING_GRADES_MESSAGE,
  applyGradeDraftToInputs,
  gradeDraftKey,
  gradeSnapshotKey,
  gradeValueToken,
  readGradeDraft,
  setUnsavedGradesGuard,
  writeGradeDraft
} from '../utils/gradeDirty.js';
import { upsertInChunks } from '../utils/supabaseBatch.js';
import { isSchoolYearLocked, nextSchoolYear, schoolYearChoices } from '../utils/school-year.js';
import { rolloverStudents } from '../utils/rollover.js';
import { isCM2Text, setupStudentPhotoField, studentPhotoFieldHTML, mountCartesScolairesManager, selectStudentsWithSignature } from '../utils/carte-scolaire.js';
import { buildZip, getPeriodOptions } from '../utils/dossier-zip.js';
import {
  computeFinAnneeStats, exportPropositionXLSX, finAnneeNextClass,
  loadFinAnneeSignatureContext, loadPropositionRows,
  renderFinAnneeClosingSheetHTML, renderPropositionListHTML
} from '../utils/fin-annee.js';

installNumberInputGuards();
installMobileGradeUX();
installUIGuards();

/** Notification discrète réutilisant l'élément global #toast de l'application. */
function showToast(message, duration = 4000) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  if (showToast._timer) clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.remove('show'), duration);
}

export function renderDirecteur(state, render, supabase) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';
  if (state.isDualDirector === undefined) {
    state.isDualDirector = !!(profile.class_id || profile.classe_id);
  }

  return `
    <div class="role-layout">
      <aside class="role-sidebar">
        <div class="role-brand">
          <strong>Éduc' Nakambé</strong>
          <span>Directeur — ${esc(profile.full_name)}</span>
        </div>
        <nav class="role-nav">
          <button class="nav-item active" data-view="ecole">🏫 Mon école</button>
          <button class="nav-item" data-view="classes">📚 Toutes les classes</button>
          <button class="nav-item" data-view="effectifs">👥 Effectifs centralisés</button>
          <button class="nav-item" data-view="fiche-synthese">📋 Fiche Synthèse</button>
          <button class="nav-item" data-view="class-synthese">📊 Synoptique de la classe</button>
          <button class="nav-item" data-view="school-synthese">📊 Synoptique de l'école</button>
          <button class="nav-item" data-view="registre">📅 Registre d'appel</button>
          <button class="nav-item" data-view="proposition">🎓 Proposition de fin d'année</button>
          <button class="nav-item" data-view="annee-scolaire">🗓️ Année scolaire & Report</button>
          <button class="nav-item" data-view="examens-blancs" id="navExamensBlancs">📝 Créer un examen blanc</button>
          <button class="nav-item" data-view="agents">👥 Présence des agents</button>
          <button class="nav-item" data-view="evaluer">📝 Évaluer une classe</button>
          <button class="nav-item" data-view="bulletins">📄 Bulletins</button>
          <button class="nav-item" data-view="cartes-scolaires">🪪 Cartes scolaires (CM2)</button>
          <button class="nav-item" data-view="mutuelle">🤝 Mutuelle CEB</button>
          <button class="nav-item" data-view="dossier-zip">📁 Dossier École (.ZIP)</button>
        </nav>
        <div class="role-footer">
          <button class="btn-logout" onclick="window.logout()">🚪 Quitter</button>
        </div>
      </aside>

      <div class="role-content">
        ${state.isDualDirector ? `<div class="dual-director-banner" style="background:#0f3d23;color:#fff;padding:8px 16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <strong style="font-size:13px">Mode :</strong>
          <span style="font-size:12px;background:rgba(255,255,255,0.15);border-radius:5px;padding:3px 10px;font-weight:700;white-space:nowrap">🏫 Direction</span>
          <button class="btn" onclick="window.switchToClasseMode()" style="background:#2563eb;white-space:nowrap">👨‍🏫 Ma Classe (Espace Titulaire)</button>
        </div>` : ''}
        ${(state.isDualDirector && state.view === 'titulaire') ? `<div style="background:#1e3a5f;color:#fff;padding:6px 16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <span style="font-size:12px;background:rgba(255,255,255,0.15);border-radius:5px;padding:3px 10px;font-weight:700;white-space:nowrap">👨‍🏫 Mode : Titulaire</span>
          <button class="btn" onclick="window.switchToDirectionMode()" style="background:#0f3d23;border:1px solid #4ade80;white-space:nowrap">🔙 Retour Direction</button>
        </div>` : ''}
        <header class="role-topbar">
          <div>
            <span class="role-topbar-brand">Éduc' Nakambé</span>
            <h1 id="pageTitle">Mon école</h1>
            <p id="pageSubtitle">Consultation lecture seule</p>
            <div id="directorSchoolCodeBadge" style="display:none;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0">
              <span style="font-size:13px;font-weight:700;color:#0f3d23">Code École :</span>
              <span id="directorSchoolCodeValue" style="font-family:monospace;font-size:15px;font-weight:800;background:#ecfdf5;border:1px solid #86efac;color:#166534;padding:2px 10px;border-radius:6px">—</span>
              <span style="font-size:12px;color:#475569">(à partager à vos enseignants)</span>
              <button type="button" class="btn secondary" id="copySchoolCodeBtn" style="min-height:auto;padding:4px 10px;font-size:12px">📋 Copier</button>
            </div>
            <span class="year-term-badge term-1" id="yearTermBadge">Année : ${esc(state.activeSchoolYear || '—')} <span class="yt-sep">|</span> <span class="yt-term">T1</span></span>
            <div class="term-buttons" style="display:flex;gap:6px;margin-left:12px;align-items:center">
              <button class="btn term-btn term-1 active" data-term="1" style="min-height:auto;padding:6px 10px;font-size:12px">1er Trimestre</button>
              <button class="btn term-btn term-2" data-term="2" style="min-height:auto;padding:6px 10px;font-size:12px">2e Trimestre</button>
              <button class="btn term-btn term-3" data-term="3" style="min-height:auto;padding:6px 10px;font-size:12px">3e Trimestre</button>
            </div>
            <p class="mobile-hint" id="pageHint"></p>
          </div>
          <div class="top-actions">
            <button class="btn" data-action="preview-current">👁 Aperçu</button>
            <button class="btn" data-action="export-csv">📥 Exporter en Excel</button>
            <button class="btn secondary" data-action="export-pdf">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="share-pdf">📤 Partager le PDF</button>
          </div>
        </header>

        <main class="role-main">
          <div id="viewContainer"></div>
        </main>
      </div>
    </div>
  `;
}

export function setupDirecteur(container, state, render, supabase) {
  const viewContainer = container.querySelector('#viewContainer');
  const navItems = Array.from(container.querySelectorAll('.nav-item'));
  mountQuickActions(container.querySelector('.role-main'), [
    { view: 'ecole', label: '🏫 École' },
    { view: 'evaluer', label: '✍️ Notes' },
    { view: 'bulletins', label: '📄 Bulletins' },
    { view: 'fiche-synthese', label: '📋 Synthèse' },
    { view: 'registre', label: "📅 Appel" }
  ]);
  const pageTitle = container.querySelector('#pageTitle');
  const pageSubtitle = container.querySelector('#pageSubtitle');
  const actualProfile = state.realProfile || state.profile || {};
  const stampSchoolId = actualProfile.school_id || actualProfile.ecole_id || actualProfile.ecole_nom || '';
  const stampSchool = (state.schools || []).find(school => String(school.id) === String(stampSchoolId)) || null;
  const stampSchoolName = stampSchool?.name
    || actualProfile.ecole_nom || actualProfile.school_name || '';
  const stampRole = state.profile?.role === 'directeur' || actualProfile.role === 'directeur'
    ? 'directeur'
    : (state.profile?.role || actualProfile.role);
  const stampProfile = { ...actualProfile, role: stampRole, ceb: stampSchool?.ceb || actualProfile.ceb || '' };
  const directorStampSVG = stampHTMLForProfile(stampProfile, stampSchoolName);
  const directorSigners = actualProfile.role === 'directeur' ? [actualProfile] : [];

  /** Badge « Code École » de l'établissement, avec bouton Copier. */
  async function loadDirectorSchoolCode() {
    const badge = container.querySelector('#directorSchoolCodeBadge');
    const valueEl = container.querySelector('#directorSchoolCodeValue');
    if (!badge || !valueEl || !supabase || typeof supabase.from !== 'function') return;
    try {
      const schoolId = actualProfile.school_id || actualProfile.ecole_id || '';
      const schoolName = stampSchoolName || actualProfile.ecole_nom || actualProfile.school_name || '';
      let row = null;
      if (schoolId) {
        let result = await supabase.from('schools').select('id,name,code_ecole').eq('id', schoolId).maybeSingle();
        if (result.error && /column/i.test(result.error.message || '')) {
          result = await supabase.from('schools').select('id,name').eq('id', schoolId).maybeSingle();
        }
        row = result.data || null;
      } else if (schoolName) {
        let result = await supabase.from('schools').select('id,name,code_ecole').ilike('name', schoolName).limit(1);
        if (result.error && /column/i.test(result.error.message || '')) {
          result = await supabase.from('schools').select('id,name').ilike('name', schoolName).limit(1);
        }
        row = (result.data && result.data[0]) || null;
      }
      if (!row || !row.code_ecole) return;
      const code = String(row.code_ecole).trim();
      valueEl.textContent = code;
      badge.style.display = 'flex';
      const copyBtn = container.querySelector('#copySchoolCodeBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              await navigator.clipboard.writeText(code);
            } else {
              const tmp = document.createElement('textarea');
              tmp.value = code;
              document.body.appendChild(tmp);
              tmp.select();
              document.execCommand('copy');
              tmp.remove();
            }
            const oldLabel = copyBtn.textContent;
            copyBtn.textContent = '✅ Copié';
            setTimeout(() => { copyBtn.textContent = oldLabel; }, 1800);
          } catch (_) {
            showToast('Copie impossible — Code École : ' + code, 4000);
          }
        });
      }
    } catch (error) {
      console.warn('Code École indisponible :', error);
    }
  }
  loadDirectorSchoolCode();
  /** Ensures Director exam navigation UI state is consistent after role switches. */
  function updateDirectorExamBlancNav(classes) {
    const nav = container.querySelector('#navExamensBlancs');
    if (!nav) return;
    // La section « Créer un examen blanc » reste accessible : la vue affiche
    // elle-même un message si l'école n'a aucune classe CM1 / CM2.
    nav.style.display = '';
    nav.disabled = false;
  }
  wirePDFExportButton(
    container.querySelector('[data-action="export-pdf"]'),
    () => {
      const fiche = viewContainer.querySelector('#dirRegSheet .arret-mois');
      if (fiche) return viewContainer.querySelector('#dirRegSheet');
      return viewContainer.querySelector('#agentMonthlyDocument') || viewContainer;
    },
    () => `${container.querySelector('#pageTitle')?.textContent || 'Document'}_directeur.pdf`,
    { format: 'a4' }
  );

  // Boutons « Partager le PDF » et pastilles de progression (téléphone).
  container.addEventListener('click', (event) => {
    const shareBtn = event.target.closest && event.target.closest('[data-action="share-pdf"]');
    if (shareBtn) { shareVisiblePDF(shareBtn); return; }
    const chip = event.target.closest && event.target.closest('[data-action="grade-progress-chip"]');
    if (chip) onDirGradeChip(chip);
  });
  /** Bandeau compact « Année | Trimestre » du header collant. */
  function setHeaderTerm(term) {
    const badge = container.querySelector('#yearTermBadge');
    if (!badge) return;
    const value = Math.min(3, Math.max(1, parseInt(term, 10) || 1));
    badge.classList.remove('term-1', 'term-2', 'term-3');
    badge.classList.add(`term-${value}`);
    const label = badge.querySelector('.yt-term');
    if (label) label.textContent = `T${value}`;
  }

  // Boutons trimestres globaux (sous la date) → synchronisation avec localStorage.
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
      const activeView = container.querySelector('.nav-item.active')?.dataset.view || 'ecole';
      const navItem = container.querySelector(`.nav-item[data-view="${activeView}"]`);
      if (navItem) navItem.click();
    });
  });

  /** Partage mobile du document visible (WhatsApp en un geste). */
  async function shareVisiblePDF(btn) {
    if (!btn || btn.dataset.busy === '1') return;
    const forced = btn.dataset.shareSelector ? viewContainer.querySelector(btn.dataset.shareSelector) : null;
    const element = forced
      || viewContainer.querySelector('#dirRegSheet, #agentMonthlyDocument, #dirBulletinSheets, .synthese-sheet, .cahier-notes-sheet, .bulletin-trimestre-grid, .monthly-register-sheet')
      || viewContainer;
    const filename = `${pageTitle ? pageTitle.textContent : 'Document'}.pdf`.replace(/[\\/:*?"<>|]/g, '_');
    const original = btn.textContent;
    btn.dataset.busy = '1';
    btn.disabled = true;
    btn.textContent = 'Préparation du partage...';
    try {
      await sharePDF(element, filename);
    } catch (error) {
      window.alert('Erreur lors du partage du PDF : ' + (error && error.message ? error.message : String(error)));
    } finally {
      delete btn.dataset.busy;
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  let activeView = 'ecole';
  let schoolTermClassId = '';
  let schoolTerm = 1;
  let dirClassSynClassId = '';
  let dirClassSynTerm = 1;
  let schoolTermExport = null;
  let dirExamTab = 'notes';
  let dirExamSubjectId = '';
  let dirExamSportRows = [];
  let dirExamSportContext = {};
  let dirExamLive = null;
  let dirExamMerging = false;

  if (typeof window !== 'undefined') {
    window.__dirExamSyncTick = () => {
      if (activeView !== 'examens-blancs' || dirExamTab !== 'notes') return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (!viewContainer || !viewContainer.isConnected) return;
      const exam = dirExamLive?.exam;
      if (exam) mergeDirExamFromServer(exam);
    };
    if (!window.__dirExamSyncBound) {
      window.__dirExamSyncBound = true;
      let lastTick = 0;
      const throttledTick = () => {
        const now = Date.now();
        if (now - lastTick < 12000) return;
        lastTick = now;
        if (window.__dirExamSyncTick) window.__dirExamSyncTick();
      };
      window.addEventListener('focus', throttledTick);
      setInterval(throttledTick, 25000);
    }
  }
  let effectifsRows = [];
  let dirFicheMonthIdx = 0;
  let dirCurrentFiche = null;
  let dirMonthlyRows = [];
  let dirVisaDirecteurByMonth = {};
  let dirVisaEncadreurByMonth = {};
  let dirVisaDirectorStamps = {};
  let dirPropClassId = '';
  let dirEvalClassId = '';
  let dirEvalTerm = 1;
  let dirEvalSubjectId = '';
  let dirEvalClass = null;
  let dirEvalSubjects = [];
  let dirEvalStudents = [];
  let dirEvalNotes = [];
  let dirEvalTeacherNames = [];

  function dirExamDraftKey(examId, subjectId) {
    return 'draft_exam_' + String(examId || '') + '_' + String(subjectId || 'all');
  }
  function readDirExamDraft(examId, subjectId) {
    try {
      const raw = localStorage.getItem(dirExamDraftKey(examId, subjectId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.values || typeof parsed.values !== 'object') return null;
      return parsed;
    } catch (error) { return null; }
  }
  function writeDirExamDraft(examId, subjectId) {
    if (!examId || !subjectId) return;
    const values = {};
    viewContainer.querySelectorAll('.exam-grade-input').forEach(input => {
      if (String(input.dataset.subject) !== String(subjectId)) return;
      const studentId = input.dataset.student;
      if (!studentId) return;
      const raw = String(input.value ?? '').trim();
      const saved = String(input.dataset.saved ?? '').trim();
      // Ne mémorise QUE les cellules réellement modifiées : un brouillon complet
      // ne doit jamais revenir écraser une note saisie entre-temps par un collègue.
      if (raw !== '' && gradeValueToken(raw) !== gradeValueToken(saved)) {
        values[String(studentId)] = raw;
      }
    });
    try {
      if (!Object.keys(values).length) {
        localStorage.removeItem(dirExamDraftKey(examId, subjectId));
        setUnsavedGradesGuard(false);
        return;
      }
      localStorage.setItem(dirExamDraftKey(examId, subjectId), JSON.stringify({
        examId: String(examId), subjectId: String(subjectId), values, savedAt: new Date().toISOString()
      }));
      setUnsavedGradesGuard(true);
    } catch (error) { console.warn('Sauvegarde locale brouillon examen impossible.', error); }
  }
  function clearDirExamDraft(examId, subjectId) {
    try { localStorage.removeItem(dirExamDraftKey(examId, subjectId)); } catch (error) {}
  }
  function applyDirExamDraft(examId, subjectId) {
    const draft = readDirExamDraft(examId, subjectId);
    if (!draft) return 0;
    let restored = 0;
    viewContainer.querySelectorAll('.exam-grade-input').forEach(input => {
      if (String(input.dataset.subject) !== String(subjectId)) return;
      const key = String(input.dataset.student || '');
      if (!Object.prototype.hasOwnProperty.call(draft.values, key)) return;
      const next = String(draft.values[key] ?? '').trim();
      if (next === '') return;
      // Ignore une valeur de brouillon identique à la valeur déjà enregistrée sur le serveur.
      if (gradeValueToken(next) === gradeValueToken(input.dataset.saved ?? '')) return;
      if (String(input.value ?? '').trim() === next) return;
      input.value = next;
      restored += 1;
    });
    return restored;
  }

  function dirExamEffectiveNotes(baseNotes, sportSubjectId = null) {
    const overrides = [];
    viewContainer.querySelectorAll('.exam-grade-input').forEach(input => {
      if (sportSubjectId && String(input.dataset.subject) === String(sportSubjectId)) return;
      const raw = String(input.value ?? '').trim();
      if (raw === '' || !Number.isFinite(Number(raw.replace(',', '.')))) return;
      overrides.push({ eleve_id: input.dataset.student, matiere_id: input.dataset.subject, note: raw.replace(',', '.') });
    });
    const map = new Map();
    [...(baseNotes || []), ...overrides].forEach(n => {
      if (n?.eleve_id != null && n?.matiere_id != null) map.set(`${n.eleve_id}:${n.matiere_id}`, n);
    });
    return Array.from(map.values());
  }

  function recomputeDirExamDerived(baseNotes) {
    if (!dirExamLive) return;
    const { students, subjects, exam, classe, contextBase, sportSubjectId, sportNotes } = dirExamLive;
    const merged = dirExamEffectiveNotes([...(baseNotes || []), ...(sportNotes || [])], sportSubjectId);
    const rows = computeExamRows(students, subjects, merged);
    const rowsById = new Map(rows.map(r => [String(r.id), r]));
    rows.forEach(row => {
      const overviewRowEl = viewContainer.querySelector(`[data-exam-overview-row="${row.id}"]`);
      if (overviewRowEl) {
        subjects.forEach(sub => {
          const cell = overviewRowEl.querySelector(`[data-exam-subject="${sub.id}"]`);
          if (cell) cell.textContent = row.values[sub.id] ?? '';
        });
      }
      const inactive = row.abandon || row.deces;
      const totalCell = viewContainer.querySelector(`[data-exam-total="${row.id}"]`);
      const moyenneCell = viewContainer.querySelector(`[data-exam-moyenne="${row.id}"]`);
      const rangCell = viewContainer.querySelector(`[data-exam-rang="${row.id}"]`);
      if (totalCell) totalCell.textContent = inactive ? '—' : (row.total != null ? row.total : '—');
      if (moyenneCell) moyenneCell.textContent = inactive ? '—' : (row.moyenne != null ? row.moyenne.toFixed(2) : '—');
      if (rangCell) rangCell.textContent = inactive ? '—' : rangLabel(row);
    });
    rowsById.forEach(r => {
      viewContainer.querySelectorAll(`.exam-grade-input[data-student="${r.id}"]`).forEach(input => {
        if (String(input.dataset.subject) !== String(dirExamSubjectId)) return;
        const cur = String(input.value ?? '').trim();
        const saved = String(input.dataset.saved ?? '').trim();
        if (cur !== saved && cur !== '') input.dataset.dirty = 'true';
        else delete input.dataset.dirty;
      });
    });
    const syntheseHost = viewContainer.querySelector('#dirExamSyntheseHost');
    if (syntheseHost) syntheseHost.innerHTML = renderExamSyntheseHTML({ ...contextBase, rows });
  }

  async function mergeDirExamFromServer(exam, { announce = false } = {}) {
    if (!exam || dirExamMerging) return;
    if (!viewContainer.querySelector('#dirExamArea .exam-grade-input')) return;
    dirExamMerging = true;
    try {
      invalidateTable('notes_examens_blancs');
      const fresh = await fetchExamNotesFresh(supabase, exam.id);
      if (!viewContainer.querySelector('#dirExamArea .exam-grade-input')) return;
      mergeExamNotesIntoInputs({
        root: viewContainer,
        notes: fresh,
        selector: '.exam-grade-input'
      });
      const sportSubjectId = dirExamLive?.sportSubjectId || null;
      const sportNotes = dirExamLive?.sportNotes || [];
      const filteredFresh = fresh.filter(n => !sportSubjectId || String(n.matiere_id) !== String(sportSubjectId));
      recomputeDirExamDerived([...filteredFresh, ...sportNotes]);
      if (dirExamLive) dirExamLive.baseNotes = filteredFresh;
      if (announce) {
        const status = viewContainer.querySelector('#dirExamSaveStatus');
        if (status) status.textContent = `✅ Notes actualisées (${new Date().toLocaleTimeString('fr-FR')}) — vos saisies en cours sont conservées.`;
      }
    } catch (error) {
      if (announce) showToast('⚠️ Actualisation impossible : ' + (error?.message || error));
    } finally {
      dirExamMerging = false;
    }
  }
  function dirYearLocked() {
    return isSchoolYearLocked(state.activeSchoolYear);
  }
  async function saveDirExamNotes(exam, classId) {
    if (dirYearLocked()) { showToast(`🔒 L’année scolaire ${state.activeSchoolYear} est verrouillée : les notes ne peuvent pas être modifiées.`, 6000); return; }
    const inputs = Array.from(viewContainer.querySelectorAll('.exam-grade-input'));
    if (!inputs.length) { showToast('Aucune note à enregistrer.'); return; }
    if (inputs.some(input => input.dataset.gradeRejected === '1')) return;

    // 1) Récupère les notes saisies entre-temps par les collègues sur les cases NON modifiées.
    await mergeDirExamFromServer(exam);

    // 2) Ne conserve QUE les cellules réellement modifiées localement.
    const payloads = [];
    inputs.forEach(input => {
      if (input.readOnly || input.disabled) return;
      const studentId = input.dataset.student;
      const subjectId = input.dataset.subject;
      if (!studentId || !subjectId) return;
      const raw = String(input.value ?? '').trim();
      if (raw === '') return;
      const saved = String(input.dataset.saved ?? '').trim();
      if (gradeValueToken(raw) === gradeValueToken(saved)) return;
      const value = Number(raw.replace(',', '.'));
      if (!Number.isFinite(value)) return;
      payloads.push({ exam_blanc_id: exam.id, eleve_id: studentId, matiere_id: subjectId, note: value });
    });
    if (!payloads.length) { showToast(NO_PENDING_GRADES_MESSAGE); return; }
    const button = viewContainer.querySelector('#dirExamSaveNotesBtn');
    if (button) button.disabled = true;
    try {
      const result = await saveExamNotesAtomic(supabase, payloads, { examBlancId: exam.id });
      const ok = result.saved || 0;
      const fail = result.failed || 0;
      result.savedCells.forEach(cell => {
        viewContainer.querySelectorAll(`.exam-grade-input[data-student="${cell.eleve_id}"][data-subject="${cell.matiere_id}"]`).forEach(input => {
          if (gradeValueToken(input.value) === gradeValueToken(cell.note)) {
            input.dataset.saved = String(cell.note);
            delete input.dataset.dirty;
          }
        });
      });
      if (fail === 0) clearDirExamDraft(exam.id, dirExamSubjectId);
      const stillDirty = Array.from(viewContainer.querySelectorAll('.exam-grade-input')).some(i => String(i.value ?? '').trim() !== String(i.dataset.saved ?? '').trim());
      if (!stillDirty) { clearDirExamDraft(exam.id, dirExamSubjectId); setUnsavedGradesGuard(false); }

      // 3) Fusionne les notes des collègues saisies pendant notre sauvegarde sans toucher aux cases encore modifiées.
      await mergeDirExamFromServer(exam);

      showToast(fail === 0
        ? `✅ ${ok} note(s) enregistrée(s), 0 échec`
        : `${ok} note(s) enregistrée(s), ${fail} échec(s)`);
      const status = viewContainer.querySelector('#dirExamSaveStatus');
      if (status) status.textContent = `Dernière sauvegarde : ${new Date().toLocaleTimeString('fr-FR')} (${ok} cellule(s))`;
      if (result.error) console.warn('Enregistrement des notes examen blanc incomplet.', result.error);
    } catch (error) {
      showToast('❌ ' + (error.message || error));
    } finally {
      const currentButton = viewContainer.querySelector('#dirExamSaveNotesBtn');
      if (currentButton) currentButton.disabled = false;
    }
  }

  function wireDirectorExamGradeValidation(target, subjects) {
    const inputs = target.querySelectorAll('.exam-grade-input');
    inputs.forEach(input => {
      const subject = subjects.find(item => String(item.id) === String(input.dataset.subject));
      const maxScale = subject && Number(subject.max) === 20 ? 20 : 10;
      input.min = '0';
      input.max = String(maxScale);
      input.dataset.maxScale = String(maxScale);
      input.dataset.subjectName = subject ? subject.name : 'Matière';
    });
    const validate = event => {
      const input = event.target;
      if (!input.matches('.exam-grade-input') || input.readOnly || input.value === '') return;
      const maxScale = Number(input.dataset.maxScale) === 20 ? 20 : 10;
      const value = Number(input.value);
      if (Number.isFinite(value) && value >= 0 && value <= maxScale) {
        input.style.border = '';
        delete input.dataset.gradeRejected;
        return;
      }
      input.value = '';
      input.style.border = '2px solid #dc2626';
      input.dataset.gradeRejected = '1';
      alert(`⛔ Saisie refusée : la note de ${input.dataset.subjectName || 'Matière'} doit être comprise entre 0 et ${maxScale} !`);
    };
    target.oninput = validate;
    target.onchange = validate;
  }
  let dirVisaEncadreurStamps = {};
  let agentAttendanceTab = 'daily';
  let agentProfiles = [];
  let agentAttendanceById = new Map();
  let agentSchool = null;
  let agentCurrentDate = previousWorkingDate();
  let agentHeureAppel = regulatoryHoursForDate(previousWorkingDate());
  let agentCurrentMonth = agentMonths.includes(monthNameForDate(formatISODate(new Date())))
    ? monthNameForDate(formatISODate(new Date()))
    : 'Octobre';
  const agentSchoolYearStart = getCurrentSchoolYearStart();
  let agentMonthlyRecords = [];
  let agentMonthlyRows = [];
  let agentMonthlySubmission = null;
  let directorOwnClass = null;

  function visaMonthPhrase(mois) {
    const m = String(mois || '').trim();
    if (!m) return '';
    return /^[aeiouyh]/i.test(m) ? `d'${m}` : `de ${m}`;
  }

  function exportCurrent() {
    if (activeView === 'fiche-synthese' || activeView === 'school-synthese') exportSchoolTermCSV();
    else if (activeView === 'agents' && agentAttendanceTab === 'monthly') exportAgentMonthlyCSV();
    else if (activeView === 'agents' && agentAttendanceTab === 'accounts') return;
    else if (activeView === 'agents') exportAgentDailyCSV();
    else if (activeView === 'examens-blancs' && dirExamTab === 'sport' && dirExamSportRows.length) {
      downloadCSV('epreuve_sport_eps.csv', sportCSVRows(dirExamSportRows, dirExamSportContext));
    }
    else exportEffectifsCSV();
  }

  container.querySelector('[data-action="export-csv"]')?.addEventListener('click', exportCurrent);
  container.querySelector('[data-action="preview-current"]')?.addEventListener('click', () => {
    openPreview({ title: 'Aperçu — ' + activeView, html: viewContainer.innerHTML, onPrint: printPage, onCSV: exportCurrent });
  });

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      if (!view || item.disabled || item.style.display === 'none') return;
      navItems.forEach(n => n.classList.remove('active'));
      item.classList.add('active');
      activeView = view;
      const titles = {
        ecole: 'Mon école',
        classes: 'Toutes les classes',
        effectifs: 'Effectifs centralisés',
        'fiche-synthese': 'Fiche Synthèse',
        'class-synthese': "Synoptique de la classe",
        'school-synthese': "Synoptique de l'école",
        registre: "Registre d'appel",
        proposition: "Proposition de fin d'année",
        'annee-scolaire': 'Année scolaire & Report',
        'examens-blancs': 'Créer un examen blanc',
        agents: 'Présence des agents',
        evaluer: 'Évaluer une classe',
        bulletins: 'Bulletins',
        'cartes-scolaires': '🪪 Cartes scolaires (CM2)',
        mutuelle: 'Mutuelle de la CEB'
      };
      if (pageTitle) pageTitle.textContent = titles[activeView] || 'Mon école';
      if (pageSubtitle) {
        pageSubtitle.textContent = activeView === 'agents'
          ? 'Appel journalier et bilan mensuel du personnel'
          : activeView === 'cartes-scolaires'
            ? 'Cartes d’identité scolaires CM2 — 8 cartes par feuille A4 portrait'
            : 'Consultation lecture seule';
      }
      renderSubView(item.dataset.view);
    });
  });

  viewContainer.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="dir-eval-save"]')) {
      await saveDirEvalGrades();
      return;
    }
    if (e.target.closest('[data-action="dir-eval-cahier"]')) {
      await openDirEvalCahier(false);
      return;
    }
    if (e.target.closest('[data-action="dir-eval-cahier-excel"]')) {
      await openDirEvalCahier(true);
      return;
    }
    if (e.target.closest('[data-action="dir-eval-cahier-ranked"]')) {
      await openDirEvalCahier(false, true);
      return;
    }
    if (e.target.closest('[data-action="dir-eval-bulletins"]')) {
      await openDirEvalBulletins();
      return;
    }
    const addStudentBtn = e.target.closest('[data-action="add-student"]');
    if (addStudentBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof window.educcebOpenStudentForm === 'function') {
        window.educcebOpenStudentForm(null);
      } else if (typeof window.navigateTo === 'function') {
        // Inscription d'un nouvel élève / d'un élève transféré à tout moment :
        // ouvre l'espace Titulaire et son formulaire d'ajout.
        try { sessionStorage.setItem('educceb_open_student_form', '1'); } catch (_) {}
        window.navigateTo('titulaire');
      } else {
        alert("Veuillez ouvrir l'espace Titulaire pour ajouter un élève.");
      }
      return;
    }
    if (e.target.closest('[data-action="school-term-preview"]')) {
      const sheet = viewContainer.querySelector('#schoolTermSheet');
      if (sheet) openPreview({
        title: activeView === 'fiche-synthese' ? 'Fiche Synthèse Trimestrielle' : 'Synoptique de l’école',
        html: sheet.innerHTML,
        onPrint: activeView === 'fiche-synthese'
          ? () => openBilanTrimestrielPrintWindow(sheet, `Fiche Synthèse Trimestrielle T${schoolTerm}`)
          : printPage,
        onCSV: exportSchoolTermCSV,
        pdfFilename: `${activeView === 'fiche-synthese' ? 'fiche_synthese' : 'tableau_synoptique_ecole'}_T${schoolTerm}.pdf`
      });
      return;
    }
    if (e.target.closest('[data-action="school-term-print"]')) {
      openBilanTrimestrielPrintWindow(
        viewContainer.querySelector('#schoolTermSheet'),
        `Fiche Synthèse Trimestrielle T${schoolTerm}`
      );
      return;
    }
    if (e.target.closest('[data-action="school-term-excel"]')) {
      exportSchoolTermCSV();
      return;
    }
    const examTab = e.target.closest('[data-action="dir-exam-tab"]');
    if (examTab) {
      dirExamTab = examTab.dataset.tab || 'notes';
      renderDirExamSheet(viewContainer.querySelector('#dirExamClass')?.value);
      return;
    }
    if (e.target.closest('[data-action="dir-exam-sport-preview"]') || e.target.closest('[data-action="dir-exam-sport-print"]')) {
      const sheet = viewContainer.querySelector('#dirExamSportSheet');
      if (sheet) openPreview({
        title: 'Épreuve de Sport — Vitesse & Saut',
        html: sheet.innerHTML,
        onPrint: printPage,
        onCSV: () => downloadCSV('epreuve_sport_eps.csv', sportCSVRows(dirExamSportRows, dirExamSportContext))
      });
      return;
    }
    if (e.target.closest('[data-action="dir-exam-sport-csv"]')) {
      downloadCSV('epreuve_sport_eps.csv', sportCSVRows(dirExamSportRows, dirExamSportContext));
      return;
    }
    const agentTab = e.target.closest('[data-agent-tab]');
    if (agentTab) {
      agentAttendanceTab = agentTab.dataset.agentTab;
      renderAgentAttendanceTab();
      return;
    }
    const dirAccountToggle = e.target.closest('[data-action="dir-toggle-account"]');
    if (dirAccountToggle) {
      e.preventDefault();
      const profileId = dirAccountToggle.dataset.profileId;
      const nextActive = dirAccountToggle.dataset.nextActive === '1';
      const name = dirAccountToggle.dataset.profileName || profileId;
      if (!profileId) return;
      if (!nextActive) {
        const confirmed = window.confirm(
          `Désactiver le compte de « ${name} » ?\n\n` +
          'Sa classe sera libérée, mais les élèves, les notes et les classes sont strictement conservés. ' +
          'Le compte pourra être réactivé plus tard.'
        );
        if (!confirmed) return;
      }
      dirAccountToggle.disabled = true;
      dirAccountToggle.textContent = nextActive ? '♻️ Réactivation…' : '🚪 Désactivation…';
      let result;
      try {
        result = nextActive
          ? await reactivateAccount(supabase, profileId, { restoreClass: true })
          : await deactivateAccount(supabase, profileId, { releaseClass: true });
      } catch (error) {
        showToast(`Échec de la mise à jour du compte : ${error.message || error}`, 10000);
        dirAccountToggle.disabled = false;
        dirAccountToggle.textContent = nextActive ? '♻️ Réactiver' : '🚪 Désactiver';
        return;
      }
      invalidateTable('profiles');
      invalidateTable('classes');
      if (!nextActive && !result.released.ok) {
        const detail = result.released.error && result.released.error.message
          ? ` ${result.released.error.message}`
          : '';
        showToast(`Compte désactivé, mais la libération de l’affectation n’a pas été confirmée.${detail}`, 10000);
        dirAccountToggle.disabled = false;
        dirAccountToggle.textContent = '🚪 Réessayer la libération';
        await renderAgentAttendanceTab();
        return;
      }
      if (result.status && result.status.via === 'local') {
        showToast('⚠️ Statut enregistré localement (colonnes de statut indisponibles).', 6000);
      } else {
        showToast(nextActive
          ? '✅ Compte réactivé. Vous pouvez lui réattribuer une classe.'
          : '🚪 Compte désactivé : élèves, notes et classes conservés.', 6000);
      }
      await renderAgentAttendanceTab();
      return;
    }
    const agentPresence = e.target.closest('[data-action="agent-set-presence"]');
    if (agentPresence) {
      const agentId = String(agentPresence.dataset.agentId);
      const targetPresent = agentPresence.dataset.targetPresent != null
        ? agentPresence.dataset.targetPresent === 'true'
        : (agentPresence.dataset.present === 'true');
      const prev = agentAttendanceById.get(agentId) || {};
      if (targetPresent) {
        agentAttendanceById.set(agentId, {
          ...prev,
          present: true,
          absent: false,
          heure: 0,
          jour: 0
        });
      } else {
        agentAttendanceById.set(agentId, {
          ...prev,
          present: false,
          absent: true,
          heure: prev.heure != null && prev.heure > 0 ? prev.heure : 0,
          jour: prev.jour != null && prev.jour > 0 ? prev.jour : 1
        });
      }
      persistAgentAttendanceLocally();
      renderAgentDailyRows();
      return;
    }
    if (e.target.closest('[data-action="agent-save-daily"]')) {
      await saveDailyAgentAttendance();
      return;
    }
    if (e.target.closest('[data-action="agent-daily-pdf"]')) {
      const sheet = viewContainer.querySelector('#agentDailySheet');
      if (sheet) await exportPDF(sheet, `fiche_presence_agents_${agentCurrentDate}.pdf`, { orientation: 'portrait', format: 'a4', margin: 8 });
      return;
    }
    if (e.target.closest('[data-action="agent-monthly-save"]')) {
      await saveMonthlyFicheB();
      return;
    }
    if (e.target.closest('[data-action="agent-monthly-preview"]')) {
      const sheet = viewContainer.querySelector('#agentMonthlyDocument');
      if (sheet) openPreview({
        title: `Bilan mensuel des agents — ${agentCurrentMonth}`,
        html: sheet.innerHTML,
        onPrint: printPage,
        onCSV: exportAgentMonthlyCSV
      });
      return;
    }
    if (e.target.closest('[data-action="agent-monthly-excel"]')) {
      exportAgentMonthlyCSV();
      return;
    }
    if (e.target.closest('[data-action="agent-monthly-print"]')) {
      printPage();
      return;
    }
    if (e.target.closest('[data-action="agent-monthly-submit"]')) {
      await submitMonthlyAgentReport();
      return;
    }
    if (e.target.closest('[data-action="dir-reg-preview"]')) {
      const sheet = viewContainer.querySelector('#dirRegSheet');
      if (sheet) openPreview({ title: 'Fiche d\'Arrêt Mensuel', html: sheet.innerHTML, onPrint: printPage, onCSV: exportDirRegistreCSV });
      return;
    }
    if (e.target.closest('[data-action="dir-reg-pdf"]')) {
      const sheet = viewContainer.querySelector('#dirRegSheet');
      if (sheet) exportPDF(sheet, `fiche_arret_mensuel_${dirCurrentFiche ? dirCurrentFiche.monthName : ''}.pdf`.replace(/\s+/g, '_'), { orientation: 'portrait', format: 'a4', margin: 8 });
      return;
    }
    if (e.target.closest('[data-action="dir-reg-csv"]')) {
      exportDirRegistreCSV();
      return;
    }
    if (e.target.closest('[data-action="dir-reg-summary-preview"]')) {
      const summary = viewContainer.querySelector('#dirRegSummary')?.closest('.monthly-register-sheet');
      if (summary) openPreview({ title: 'Synthèse des Mois Arrêtés', html: summary.outerHTML, onPrint: printPage, onCSV: exportDirMonthlyCSV });
      return;
    }
    if (e.target.closest('[data-action="dir-reg-summary-pdf"]')) return;
    if (e.target.closest('[data-action="dir-reg-summary-csv"]')) {
      exportDirMonthlyCSV();
      return;
    }
    const btn = e.target.closest('[data-action="visa-directeur"]');
    if (!btn) return;
    const classId = viewContainer.querySelector('#dirRegClass')?.value;
    const mois = btn.dataset.mois || (viewContainer.querySelector('#dirRegMonth')?.value && dirCurrentFiche ? dirCurrentFiche.monthName : (dirCurrentFiche && dirCurrentFiche.monthName));
    if (!classId || !mois) return;
    const stampDate = formatVisaStampDate();
    const directorName = state.profile ? state.profile.full_name : '';
    const directorSignature = signatureUrlForProfile(state.profile);
    const directorVisa = 'Visé par le Directeur : ' + directorName + ' le ' + stampDate;
    const previousVisa = dirVisaDirecteurByMonth[mois];
    const previousStamp = dirVisaDirectorStamps[mois];
    const phrase = visaMonthPhrase(mois);
    // Feedback immédiat + patch optimiste de l'état du visa.
    btn.disabled = true;
    btn.textContent = 'Enregistrement…';
    dirVisaDirectorStamps[mois] = { date: stampDate, nom: directorName, signatureUrl: directorSignature };
    dirVisaDirecteurByMonth[mois] = directorVisa;
    try {
      const { data: existing } = await supabase.from('registre_configs').select('*').eq('classe_id', classId).eq('mois', mois).limit(1);
      if (existing && existing[0]) await supabase.from('registre_configs').update({
        visa_directeur: directorVisa,
        visa_directeur_date: stampDate,
        visa_directeur_nom: directorName,
        visa_directeur_signature: directorSignature
      }).eq('id', existing[0].id);
      else await supabase.from('registre_configs').insert({
        classe_id: classId,
        mois,
        visa_directeur: directorVisa,
        visa_directeur_date: stampDate,
        visa_directeur_nom: directorName,
        visa_directeur_signature: directorSignature
      });
    } catch (error) {
      dirVisaDirecteurByMonth[mois] = previousVisa;
      dirVisaDirectorStamps[mois] = previousStamp;
      await renderDirRegSheet();
      const statusEl = viewContainer.querySelector('#dirRegStatus');
      if (statusEl) {
        statusEl.textContent = `❌ Visa non enregistré : ${error.message || error}`;
        statusEl.style.color = '#dc2626';
      }
      return;
    }
    const statusEl = viewContainer.querySelector('#dirRegStatus');
    if (statusEl) {
      statusEl.textContent = `✅ Arrêt du mois ${phrase} visé avec succès !`;
      statusEl.style.color = '#15803d';
      statusEl.style.fontWeight = '700';
      statusEl.style.background = '#dcfce7';
      statusEl.style.padding = '8px 12px';
      statusEl.style.borderRadius = '8px';
    }
    await renderDirRegSheet();
  });

  viewContainer.addEventListener('change', async (e) => {
    if (e.target.matches('.dir-eval-grade')) {
      recomputeDirEvalAverages();
      persistDirEvalDraftFromInput(e.target);
      refreshDirEvalDirtyState();
      refreshDirEvalProgress();
      return;
    }
    if (e.target.id === 'dirEvalClass') {
      dirEvalClassId = e.target.value;
      dirEvalTerm = 1;
      try {
        await loadDirEvaluationClass(dirEvalClassId);
      } catch (error) {
        window.alert(`Impossible de charger la classe : ${error.message || error}`);
      }
    } else if (e.target.id === 'dirEvalSubject') {
      dirEvalSubjectId = e.target.value;
      await renderDirEvaluationPanel();
    } else if (e.target.id === 'dirEvalTerm') {
      dirEvalTerm = parseInt(e.target.value, 10) || 1;
      await renderDirEvaluationPanel();
    } else if (e.target.id === 'schoolTerm') {
      schoolTerm = parseInt(e.target.value, 10) || 1;
      renderSchoolTermSynthesis();
    } else if (e.target.id === 'schoolTermClass') {
      schoolTermClassId = e.target.value;
      renderSchoolTermSynthesis();
    } else if (e.target.id === 'dirClsSynTerm') {
      dirClassSynTerm = parseInt(e.target.value, 10) || 1;
      renderDirClassSynoptique();
    } else if (e.target.id === 'dirClsSynClass') {
      dirClassSynClassId = e.target.value;
      renderDirClassSynoptique();
    } else if (e.target.id === 'agentAttendanceDate') {
      const selectedDate = e.target.value;
      if (!selectedDate) {
        agentCurrentDate = previousWorkingDate();
        e.target.value = agentCurrentDate;
        await loadDailyAgentAttendance();
        return;
      }
      if (!isWeekday(selectedDate)) {
        window.alert('L’appel des agents est limité aux jours ouvrés (lundi à vendredi).');
        agentCurrentDate = previousWorkingDate(new Date(`${selectedDate}T00:00:00`));
        e.target.value = agentCurrentDate;
      } else {
        agentCurrentDate = selectedDate;
        agentHeureAppel = regulatoryHoursForDate(agentCurrentDate);
      }
      await loadDailyAgentAttendance();
    } else if (e.target.id === 'agentReportMonth') {
      agentCurrentMonth = e.target.value;
      await loadMonthlyAgentReport();
    }
  });
  viewContainer.addEventListener('input', (e) => {
    if (e.target.matches('.dir-eval-grade')) {
      recomputeDirEvalAverages();
      persistDirEvalDraftFromInput(e.target);
      refreshDirEvalDirtyState();
      refreshDirEvalProgress();
      return;
    }
    if (e.target.matches('.fiche-heure, .fiche-jour')) {
      const id = String(e.target.dataset.agentId);
      const key = e.target.classList.contains('fiche-heure') ? 'heure' : 'jour';
      const value = e.target.value === '' ? 0 : parseFloat(e.target.value);
      const prev = agentAttendanceById.get(id) || {};
      const numVal = Number.isFinite(value) ? value : 0;
      const updated = {
        ...prev,
        [key]: numVal
      };
      if (numVal > 0) {
        updated.present = false;
        updated.absent = true;
      }
      agentAttendanceById.set(id, updated);
      persistAgentAttendanceLocally();
      return;
    }
    if (e.target.matches('.fiche-heure-appel')) {
      agentHeureAppel = e.target.value;
      return;
    }
    if (e.target.matches('.fiche-mesures')) {
      const agentId = e.target.dataset.agent;
      if (agentId) {
        localStorage.setItem(`fiche_b_mesures_${agentId}_${agentCurrentMonth}`, e.target.value);
      }
      return;
    }
    if (e.target.matches('.fiche-references')) {
      const agentId = e.target.dataset.agent;
      if (agentId) {
        localStorage.setItem(`fiche_b_refs_${agentId}_${agentCurrentMonth}`, e.target.value);
      }
      return;
    }
    if (e.target.matches('.agent-observation')) {
      const id = String(e.target.dataset.agentId);
      agentAttendanceById.set(id, {
        ...(agentAttendanceById.get(id) || {}),
        observation: e.target.value
      });
      persistAgentAttendanceLocally();
    }
  });

  let _resolvedSchoolId = '';
  function schoolId() {
    const p = state.profile || {};
    const rp = state.realProfile || {};
    return p.school_id || p.ecole_id || rp.school_id || rp.ecole_id
      || state.schoolId || state.school_id
      || state.preview?.schoolId || state.preview?.school_id
      || state.userProfile?.school_id || state.userProfile?.ecole_id
      || state.sessionProfile?.school_id || state.sessionProfile?.ecole_id
      || state.ecole?.id || state.ecole_id
      || _resolvedSchoolId || '';
  }
  async function ensureSchoolId() {
    if (schoolId()) return schoolId();
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData?.user?.id || state.user?.id;
      if (!uid) return '';
      const { data, error } = await supabase
        .from('profiles')
        .select('school_id,ecole_id,class_id,classe_id')
        .eq('id', uid)
        .maybeSingle();
      if (error || !data) return '';
      let resolved = data.school_id || data.ecole_id || '';
      if (!resolved) {
        const classId = data.class_id || data.classe_id;
        if (classId) {
          try {
            const { data: cls } = await supabase.from('classes').select('school_id').eq('id', classId).maybeSingle();
            resolved = cls?.school_id || '';
          } catch (_) { /* identifiant d'école introuvable */ }
        }
      }
      _resolvedSchoolId = resolved;
      // Keep in-memory profile aligned (no DB write) so all tabs can read it.
      if (_resolvedSchoolId) {
        state.profile = { ...(state.profile || {}), school_id: state.profile?.school_id || resolved, ecole_id: state.profile?.ecole_id || resolved };
        if (state.realProfile) state.realProfile = { ...state.realProfile, school_id: state.realProfile.school_id || resolved, ecole_id: state.realProfile.ecole_id || resolved };
      }
      return _resolvedSchoolId;
    } catch (_) {
      return '';
    }
  }

  async function getClasses() {
    const sid = schoolId();
    if (!sid) return [];
    let classes = [];
    const key = cacheKeys.classes(sid);
    await swrQuery(key, async () => {
      try {
        let result = await supabase.from('classes').select('*').eq('school_id', sid).order('name');
        if (result.error) result = await supabase.from('classes').select('*').eq('ecole_id', sid).order('name');
        return result.error ? (getCached(key) || classes) : (result.data || []);
      } catch (error) {
        return getCached(key) || classes;
      }
    }, data => { classes = data || []; });
    return classes;
  }

  async function getTitulaires() {
    const sid = schoolId();
    if (!sid) return [];
    let titulaires = [];
    const key = cacheKey('profiles', { mode: 'directory', school_id: sid, roles: 'titulaire,directeur' });
    await swrQuery(key, async () => {
      try {
        let result = await supabase
          .from('profiles')
          .select(PROFILE_DIRECTORY_COLUMNS)
          .eq('school_id', sid)
          .in('role', ['titulaire', 'directeur'])
          .order('full_name');
        if (result.error) result = await supabase.from('profiles').select(PROFILE_DIRECTORY_COLUMNS).eq('ecole_id', sid).in('role', ['titulaire', 'directeur']).order('full_name');
        if (result.error) result = await supabase.from('profiles').select(PROFILE_LITE_WITH_NAME_COLUMNS).eq('school_id', sid).in('role', ['titulaire', 'directeur']).order('full_name');
        if (result.error) result = await supabase.from('profiles').select(PROFILE_LITE_WITH_NAME_COLUMNS).eq('ecole_id', sid).in('role', ['titulaire', 'directeur']).order('full_name');
        return result.error ? (getCached(key) || titulaires) : (result.data || []);
      } catch (error) {
        return getCached(key) || titulaires;
      }
    }, data => { titulaires = data || []; });
    return titulaires;
  }

  async function getStudents(classId) {
    let students = [];
    const key = cacheKeys.students(classId);
    await swrQuery(key, async () => {
      try {
        const { data, error } = await selectStudentsWithSignature(supabase, q => q.eq('class_id', classId).order('full_name'));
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

  async function getClassStats(classes) {
    const ids = (classes || []).map(cls => cls.id).filter(Boolean);
    const stats = [];
    let totalStudents = 0, totalBoys = 0, totalGirls = 0;
    if (!ids.length) return { stats, totalStudents, totalBoys, totalGirls };
    // Une seule requête pour toutes les classes au lieu d'une boucle séquentielle.
    let students = [];
    try {
      const { data, error } = await selectStudentsWithSignature(supabase, q => q.in('class_id', ids));
      if (!error) students = data || [];
    } catch (error) { /* les effectifs restent à zéro si la lecture échoue */ }
    const byClass = new Map();
    students.forEach(student => {
      const key = String(student.class_id);
      if (!byClass.has(key)) byClass.set(key, []);
      byClass.get(key).push(student);
    });
    classes.forEach(cls => {
      const list = sortStudents(byClass.get(String(cls.id)) || []);
      const boys = list.filter(s => s.gender === 'M').length;
      const girls = list.filter(s => s.gender === 'F').length;
      totalStudents += list.length;
      totalBoys += boys;
      totalGirls += girls;
      stats.push({ cls, boys, girls, total: list.length });
    });
    return { stats, totalStudents, totalBoys, totalGirls };
  }

  async function renderAgentAttendance() {
    const sid = schoolId();
    if (!sid) {
      viewContainer.innerHTML = '<div class="empty">Aucune école assignée.</div>';
      return;
    }
    viewContainer.innerHTML = `
      <div class="card">
        <h3>Présence des agents</h3>
        <div class="nav-tabs" style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn ${agentAttendanceTab === 'daily' ? '' : 'secondary'}" data-agent-tab="daily">Appel Journalier des Agents</button>
          <button type="button" class="btn ${agentAttendanceTab === 'monthly' ? '' : 'secondary'}" data-agent-tab="monthly">Bilan Mensuel des Agents</button>
          <button type="button" class="btn ${agentAttendanceTab === 'accounts' ? '' : 'secondary'}" data-agent-tab="accounts">🚪 Comptes &amp; accès</button>
        </div>
      </div>
      <div id="agentAttendancePanel"></div>
    `;
    const key = cacheKey('profiles', { sheet: 'dir_agent_roster', school_id: sid });
    await swrQuery(key, async () => {
      try {
        let [schoolResult, agentsResult] = await Promise.all([
          supabase.from('schools').select('*').eq('id', sid).maybeSingle(),
          supabase.from('profiles').select(PROFILE_LITE_WITH_NAME_COLUMNS).eq('school_id', sid).order('full_name')
        ]);
        if (agentsResult.error) {
          agentsResult = await supabase.from('profiles').select(PROFILE_LITE_WITH_NAME_COLUMNS).eq('school_id', sid).order('full_name');
        }
        return {
          school: schoolResult.data || null,
          agents: agentsResult.data || [],
          error: agentsResult.error ? agentsResult.error.message : ''
        };
      } catch (error) {
        return getCached(key) || { school: null, agents: [], error: error.message || String(error) };
      }
    }, (data, meta) => {
      if (activeView !== 'agents') return;
      if (data.error) {
        const panel = viewContainer.querySelector('#agentAttendancePanel');
        if (panel) panel.innerHTML =
          `<div class="card" style="color:#dc2626">Impossible de charger la liste du personnel : ${esc(data.error)}</div>`;
        return;
      }
      agentSchool = data.school;
      const currentDirectorId = state.user && state.user.id ? state.user.id : (state.profile && state.profile.id);
      agentProfiles = (data.agents || []).filter(agent =>
        agent.role !== 'directeur' &&
        (!currentDirectorId || String(agent.id) !== String(currentDirectorId))
      );
      renderAgentAttendanceTab();
    });
  }

  async function renderAgentAttendanceTab() {
    const panel = viewContainer.querySelector('#agentAttendancePanel');
    if (!panel) return;
    if (agentAttendanceTab === 'daily') {
      panel.innerHTML = `
        <div class="card no-print">
          <div style="display:flex;gap:12px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="agentAttendanceDate">Date ouvrée</label>
              <input id="agentAttendanceDate" type="date" value="${esc(agentCurrentDate)}" max="${formatISODate(new Date())}">
            </div>
            <button type="button" class="btn" data-action="agent-save-daily" style="background:linear-gradient(145deg,#15803d,#16a34a);box-shadow:0 4px 0 #166534;font-weight:700">💾 Enregistrer FICHE A</button>
            <button type="button" class="btn secondary" data-action="agent-daily-pdf">📄 Exporter en PDF</button>
          </div>
          <p id="agentAttendanceStatus" role="status" style="margin:10px 0 0"></p>
        </div>
        <div class="card" style="margin-top:16px">
          <div class="table-wrap">
            <div id="agentDailySheet"></div>
          </div>
        </div>
      `;
      loadDailyAgentAttendance();
    } else if (agentAttendanceTab === 'monthly') {
      panel.innerHTML = `
        <div class="card">
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="agentReportMonth">Mois</label>
              <select id="agentReportMonth">${agentMonths.map(month =>
                `<option value="${esc(month)}" ${month === agentCurrentMonth ? 'selected' : ''}>${esc(month)}</option>`
              ).join('')}</select>
            </div>
            <button type="button" class="btn secondary" data-action="agent-monthly-preview">Aperçu</button>
            <button type="button" class="btn" id="agent-monthly-pdf" data-action="agent-monthly-pdf">Exporter en PDF</button>
            <button type="button" class="btn secondary" data-action="agent-monthly-print">Imprimer</button>
            <button type="button" class="btn secondary" data-action="agent-monthly-excel">Exporter en Excel</button>
          </div>
          <p id="agentMonthlyStatus" role="status" style="margin:10px 0 0"></p>
        </div>
        <div id="agentMonthlyContent"></div>
      `;
      wirePDFExportButton(
        panel.querySelector('#agent-monthly-pdf'),
        () => panel.querySelector('#agentMonthlyDocument'),
        () => `Bilan_agents_${agentCurrentMonth}_${agentSchoolYearStart}-${agentSchoolYearStart + 1}.pdf`,
        { orientation: 'landscape', format: 'a4', margin: 10 }
      );
      loadMonthlyAgentReport();
    } else {
      await loadDirectorAccounts(panel);
    }
  }

  async function loadDirectorAccounts(panel) {
    if (!panel) return;
    const sid = schoolId();
    if (!sid) {
      panel.innerHTML = '<div class="empty">Aucune école assignée.</div>';
      return;
    }
    panel.innerHTML = '<div class="card" style="color:#64748b">Chargement des comptes du personnel…</div>';
    let result = await supabase
      .from('profiles')
      .select('id,identifiant,full_name,role,emploi,est_actif,statut,is_active,school_id,ecole_id,class_id,classe_id')
      .eq('school_id', sid)
      .order('full_name');
    if (result.error) {
      result = await supabase
        .from('profiles')
        .select(PROFILE_DIRECTORY_COLUMNS)
        .eq('school_id', sid)
        .order('full_name');
    }
    if (result.error) {
      panel.innerHTML = `<div class="card" style="color:#dc2626">Impossible de charger les comptes : ${esc(result.error.message || result.error)}</div>`;
      return;
    }
    const currentId = state.user && state.user.id ? state.user.id : (state.profile && state.profile.id);
    const accounts = (result.data || []).filter(profile =>
      String(profile.id) !== String(currentId) && profile.role !== 'super_admin'
    );
    const rows = accounts.map(profile => {
      const deactivated = isAccountDeactivated(profile);
      const pending = !deactivated && profile.est_actif === false;
      const active = !deactivated && !pending;
      const label = deactivated ? '♻️ Réactiver' : pending ? '✅ Donner accès' : '🚪 Désactiver';
      const status = deactivated ? '🚪 Désactivé (affectation)' : pending ? '⏳ En attente' : '✅ Accès autorisé';
      const color = deactivated ? '#b91c1c' : pending ? '#b45309' : '#15803d';
      const name = profile.full_name || profile.identifiant || profile.id;
      return `
        <tr data-profile-id="${esc(profile.id)}">
          <td><strong>${esc(name)}</strong><br><small>${esc(profile.identifiant || '')}</small></td>
          <td>${esc(roleLabel(profile.role))}<br><small>${esc(profile.emploi || '')}</small></td>
          <td><span style="font-weight:700;color:${color}">${status}</span></td>
          <td>
            <button type="button" class="btn ${active ? 'secondary' : ''}" data-action="dir-toggle-account"
              data-profile-id="${esc(profile.id)}"
              data-profile-name="${esc(name)}"
              data-next-active="${active ? '0' : '1'}">${label}</button>
          </td>
        </tr>`;
    }).join('');
    panel.innerHTML = `
      <div class="card">
        <h3 style="margin-top:0">👥 Comptes &amp; accès du personnel</h3>
        <p style="color:#475569;line-height:1.5">
          Un agent affecté hors de l'école peut être désactivé. Sa classe est libérée, mais
          <strong>les élèves, les notes et les classes sont conservés</strong>. Utilisez « ♻️ Réactiver »
          lorsqu'il revient.
        </p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Agent</th><th>Fonction</th><th>Statut</th><th>Action</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="4">Aucun compte du personnel dans cette école.</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  }

  function roleLabel(role) {
    const labels = {
      titulaire: 'Titulaire',
      directeur: 'Directeur',
      encadreur: 'Encadreur',
      chef_ceb: 'Chef de la CEB',
      chef_personnel: 'Chef du Personnel',
      'chef-personnel': 'Chef du Personnel',
      statisticien: 'Statisticien',
      responsable_examens: 'Responsable des Examens'
    };
    return labels[role] || role || '—';
  }

  function dailyAgentRecords() {
    const sid = schoolId();
    const heureAppelInput = viewContainer.querySelector('.fiche-heure-appel');
    const heureAppel = heureAppelInput ? heureAppelInput.value.trim() : (agentHeureAppel || '07h30');
    return agentProfiles.map(agent => {
      const current = agentAttendanceById.get(String(agent.id)) || {};
      const isPresent = current.present !== false && !current.absent;
      return {
        ecole_id: sid,
        ecole_nom: (agentSchool && agentSchool.name) || '',
        agent_id: String(agent.id),
        date_jour: agentCurrentDate,
        mois: monthNameForDate(agentCurrentDate),
        present: isPresent,
        absent: !isPresent,
        heure: isPresent ? 0 : (current.heure != null ? Number(current.heure) : 0),
        jour: isPresent ? 0 : (current.jour != null ? Number(current.jour) : 1),
        heure_appel: heureAppel,
        observation: String(current.observation || '')
      };
    });
  }

  function persistAgentAttendanceLocally() {
    const status = viewContainer.querySelector('#agentAttendanceStatus');
    try {
      writeDailyAgentBackup(schoolId(), agentCurrentDate, dailyAgentRecords());
      if (status) {
        status.textContent = 'Modifications sauvegardées localement. Cliquez sur « Enregistrer l’appel des agents » pour synchroniser.';
        status.style.color = '#a16207';
      }
    } catch (error) {
      if (status) {
        status.textContent = `Erreur de sauvegarde locale : ${error.message || error}`;
        status.style.color = '#dc2626';
      }
    }
  }

  async function loadDailyAgentAttendance() {
    const sid = schoolId();
    if (!sid || !isWeekday(agentCurrentDate)) return;
    const currentDate = agentCurrentDate;
    const key = cacheKey('presences_agents', { mode: 'daily_remote', ecole_id: sid, date_jour: currentDate });
    await swrQuery(key, async () => {
      try {
        const remoteResult = await supabase.from('presences_agents').select('*')
          .eq('ecole_id', sid).eq('date_jour', currentDate);
        return {
          records: remoteResult.data || [],
          error: remoteResult.error ? remoteResult.error.message : ''
        };
      } catch (error) {
        return getCached(key) || { records: [], error: error.message || String(error) };
      }
    }, (data, meta) => {
      if ((activeView !== 'agents' || agentAttendanceTab !== 'daily' || agentCurrentDate !== currentDate)) return;
      const status = viewContainer.querySelector('#agentAttendanceStatus');
      // Le backup local est relu à chaque rendu : les modifications en attente ne sont jamais écrasées.
      const localRecords = readDailyAgentBackup(sid, currentDate);
      const records = mergeAgentAttendanceRecords(data.records || [], localRecords);
      if (records.length && records[0].heure_appel) {
        agentHeureAppel = records[0].heure_appel;
      } else {
        agentHeureAppel = regulatoryHoursForDate(currentDate);
      }
      agentAttendanceById = new Map(records.map(record => [String(record.agent_id), record]));
      renderAgentDailyRows();
      if (status) {
        if (data.error) {
          status.textContent = localRecords.length
            ? `Mode local : ${data.error}`
            : `Impossible de lire les présences enregistrées : ${data.error}`;
          status.style.color = localRecords.length ? '#a16207' : '#dc2626';
        } else {
          status.textContent = localRecords.length ? 'Sauvegarde locale chargée.' : '';
          status.style.color = '#64748b';
        }
      }
    });
  }

  function renderAgentDailyRows() {
    const sheet = viewContainer.querySelector('#agentDailySheet');
    if (!sheet) return;
    const agents = agentProfiles.map(agent => {
      const value = agentAttendanceById.get(String(agent.id)) || {};
      const isPresent = value.present !== false && !value.absent;
      return {
        id: agent.id,
        full_name: agent.full_name || '',
        gender: agent.gender || agent.sexe || '',
        matricule: agent.matricule || '',
        emploi: getAgentEmployment(agent),
        fonction: getAgentFunction(agent),
        present: isPresent,
        absent: !isPresent,
        heure: isPresent ? 0 : (value.heure != null ? value.heure : 0),
        jour: isPresent ? 0 : (value.jour != null ? value.jour : 1)
      };
    });
    const dateFr = (() => {
      const d = new Date(agentCurrentDate + 'T00:00:00');
      if (isNaN(d.getTime())) return agentCurrentDate;
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      return `${dd}/${mm}/${d.getFullYear()}`;
    })();
    sheet.innerHTML = renderFicheA({
      structure: (agentSchool && agentSchool.name) || 'École',
      date: dateFr,
      heure: agentHeureAppel || regulatoryHoursForDate(agentCurrentDate),
      isoDate: agentCurrentDate,
      agents,
      signerLabel: 'Le Directeur',
      signerName: state.profile ? (state.profile.full_name || '') : '',
      signerStamp: directorStampSVG,
      signatureUrl: state.profile ? signatureUrlForProfile(state.profile) : '',
      actionName: 'data-action="agent-set-presence"',
      agentAttr: 'data-agent-id',
      editable: true
    }) || '<p style="color:#64748b">Aucun agent inscrit dans cette école.</p>';
  }

  async function saveDailyAgentAttendance() {
    const status = viewContainer.querySelector('#agentAttendanceStatus');
    if (!schoolId() || !isWeekday(agentCurrentDate)) {
      if (status) {
        status.textContent = 'Sélectionnez un jour ouvré et vérifiez que votre compte est associé à une école.';
        status.style.color = '#dc2626';
      }
      return;
    }
    if (!agentProfiles.length) {
      if (status) {
        status.textContent = 'Aucun agent à enregistrer.';
        status.style.color = '#dc2626';
      }
      return;
    }
    const records = dailyAgentRecords();
    const snapshot = new Map(agentAttendanceById);
    const btn = viewContainer.querySelector('[data-action="agent-save-daily"]');
    const previousLabel = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
    // Mise à jour immédiate de l'état en mémoire, avant la réponse réseau.
    records.forEach(record => agentAttendanceById.set(String(record.agent_id), record));
    renderAgentDailyRows();
    try {
      writeDailyAgentBackup(schoolId(), agentCurrentDate, records);
    } catch (error) {
      agentAttendanceById = snapshot;
      renderAgentDailyRows();
      if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
      if (status) {
        status.textContent = `Erreur de sauvegarde locale : ${error.message || error}`;
        status.style.color = '#dc2626';
      }
      return;
    }
    let result;
    try {
      result = await supabase.from('presences_agents')
        .upsert(records, { onConflict: 'agent_id,date_jour' });
    } catch (error) {
      result = { error };
    }
    if (result.error) {
      // Le serveur reste la source de vérité : on annule le patch optimiste.
      agentAttendanceById = snapshot;
      try { writeDailyAgentBackup(schoolId(), agentCurrentDate, records.map(record => snapshot.get(String(record.agent_id)) || record)); } catch (error) { /* ignore */ }
      renderAgentDailyRows();
      if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
      if (status) {
        status.textContent = `Présences conservées localement, mais synchronisation impossible : ${result.error.message || result.error}`;
        status.style.color = '#dc2626';
      }
      return;
    }
    if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
    if (status) {
      status.textContent = 'Appel des agents enregistré avec succès.';
      status.style.color = '#16a34a';
    }
  }

  async function loadMonthlyAgentReport() {
    const content = viewContainer.querySelector('#agentMonthlyContent');
    if (!content || !schoolId()) return;
    const sid = schoolId();
    const month = agentCurrentMonth;
    const period = getSchoolMonthPeriod(agentSchoolYearStart, month);
    const key = cacheKey('presences_agents', {
      mode: 'month_remote', ecole_id: sid, mois: month, start: period.start, end: period.end
    });
    await swrQuery(key, async () => {
      try {
        // Les présences et le bilan déposé sont indépendants : une seule attente.
        const [remoteResult, submissionResult] = await Promise.all([
          supabase.from('presences_agents').select('*')
            .eq('ecole_id', sid).gte('date_jour', period.start).lte('date_jour', period.end),
          supabase.from('bilans_agents_mensuels').select('*')
            .eq('ecole_id', sid).eq('mois', month)
            .eq('annee_scolaire', `${agentSchoolYearStart}-${agentSchoolYearStart + 1}`).limit(1)
        ]);
        return {
          records: remoteResult.data || [],
          submission: (submissionResult.data || [])[0] || null,
          errors: [remoteResult.error, submissionResult.error].filter(Boolean).map(error => error.message)
        };
      } catch (error) {
        return getCached(key) || { records: [], submission: null, errors: [error.message || String(error)] };
      }
    }, (data, meta) => {
      if ((activeView !== 'agents' || agentAttendanceTab !== 'monthly' || agentCurrentMonth !== month)) return;
      const status = viewContainer.querySelector('#agentMonthlyStatus');
      const localRecords = readLocalAgentRecordsForPeriod(sid, period.start, period.end);
      agentMonthlyRecords = mergeAgentAttendanceRecords(data.records || [], localRecords);
      agentMonthlyRows = computeAgentMonthlyRows(agentProfiles, agentMonthlyRecords);
      agentMonthlySubmission = data.submission || null;
      if (status) {
        const errors = data.errors || [];
        status.textContent = errors.length
          ? `Données locales/partielles — ${errors.join(' ; ')}`
          : localRecords.length ? 'Les sauvegardes locales sont incluses dans ce bilan.' : '';
        status.style.color = errors.length
          ? (localRecords.length ? '#a16207' : '#dc2626')
          : '#64748b';
      }
      renderAgentMonthlyDocument();
    });
  }

  function renderAgentMonthlyDocument() {
    const content = viewContainer.querySelector('#agentMonthlyContent');
    if (!content) return;
    const rows = agentProfiles.map(agent => {
      const agentRecords = agentMonthlyRecords.filter(r => String(r.agent_id) === String(agent.id));
      const heureSum = agentRecords.reduce((sum, r) => sum + (parseFloat(r.heure) || 0), 0);
      const jourSum = agentRecords.reduce((sum, r) => sum + (parseFloat(r.jour) || 0), 0);
      const savedMesure = agentRecords.find(r => r.mesures_prises)?.mesures_prises
        || localStorage.getItem(`fiche_b_mesures_${agent.id}_${agentCurrentMonth}`) || '';
      const savedRef = agentRecords.find(r => r.references_pieces)?.references_pieces
        || localStorage.getItem(`fiche_b_refs_${agent.id}_${agentCurrentMonth}`) || '';
      return {
        id: agent.id,
        full_name: agent.full_name || '',
        gender: agent.gender || agent.sexe || '',
        matricule: agent.matricule || '',
        emploi: getAgentEmployment(agent),
        fonction: getAgentFunction(agent),
        structure: (agentSchool && agentSchool.name) || 'École',
        heure: heureSum,
        jour: jourSum,
        mesures: savedMesure,
        references: savedRef
      };
    });
    const status = agentMonthlySubmission
      ? `Bilan déposé le ${new Date(agentMonthlySubmission.date_depot).toLocaleDateString('fr-FR')}`
      : 'Bilan non déposé';
    content.innerHTML = `
      <div id="agentMonthlyDocument" class="card landscape-sheet agent-monthly-sheet wide-sheet" style="margin-top:16px;background:#fff;color:#111;padding:8px">
        ${renderFicheB({
          structure: (agentSchool && agentSchool.name) || 'École',
          date: new Date().toLocaleDateString('fr-FR'),
          mois: agentCurrentMonth,
          annee: `${agentSchoolYearStart}-${agentSchoolYearStart + 1}`,
          rows,
          signerLabel: 'Le Directeur',
          signerName: state.profile ? (state.profile.full_name || '') : '',
          signerStamp: directorStampSVG,
          signatureUrl: state.profile ? signatureUrlForProfile(state.profile) : '',
          editable: true,
          agentAttr: 'data-agent'
        })}
      </div>
      <div class="card no-print" style="margin-top:12px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap">
        <p id="agentMonthlySubmissionStatus" role="status" style="margin:0">${esc(status)}</p>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn" data-action="agent-monthly-save"
            style="background:#2563eb;font-weight:700">
            💾 Enregistrer mesures FICHE B
          </button>
          <button type="button" class="btn" data-action="agent-monthly-submit"
            style="background:linear-gradient(145deg,#15803d,#16a34a);box-shadow:0 4px 0 #166534;font-weight:700">
            Arrêter et déposer le bilan au Chef du Personnel
          </button>
        </div>
      </div>
    `;
  }

  async function saveMonthlyFicheB() {
    const sid = schoolId();
    if (!sid) return;
    const btn = viewContainer.querySelector('[data-action="agent-monthly-save"]');
    const previousLabel = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
    const previousStorage = new Map();
    try {
      const period = getSchoolMonthPeriod(agentSchoolYearStart, agentCurrentMonth);
      const updates = agentProfiles.map(async agent => {
        const agentId = String(agent.id);
        const mKey = `fiche_b_mesures_${agentId}_${agentCurrentMonth}`;
        const rKey = `fiche_b_refs_${agentId}_${agentCurrentMonth}`;
        const mInput = viewContainer.querySelector(`.fiche-mesures[data-agent="${agentId}"]`);
        const rInput = viewContainer.querySelector(`.fiche-references[data-agent="${agentId}"]`);
        const mesures = mInput ? mInput.value.trim() : (localStorage.getItem(mKey) || '');
        const references = rInput ? rInput.value.trim() : (localStorage.getItem(rKey) || '');
        previousStorage.set(mKey, localStorage.getItem(mKey));
        previousStorage.set(rKey, localStorage.getItem(rKey));
        // Patch optimiste : l'état local reflète immédiatement la saisie.
        localStorage.setItem(mKey, mesures);
        localStorage.setItem(rKey, references);
        agentMonthlyRecords.forEach(record => {
          if (String(record.agent_id) !== agentId) return;
          record.mesures_prises = mesures;
          record.references_pieces = references;
        });

        return supabase.from('presences_agents')
          .update({ mesures_prises: mesures, references_pieces: references })
          .eq('agent_id', agentId)
          .eq('ecole_id', sid)
          .gte('date_jour', period.start)
          .lte('date_jour', period.end);
      });
      await Promise.all(updates);
      renderAgentMonthlyDocument();
      const savedStatus = viewContainer.querySelector('#agentMonthlySubmissionStatus');
      if (savedStatus) {
        savedStatus.textContent = '✅ Mesures prises et pièces justificatives enregistrées avec succès.';
        savedStatus.style.color = '#15803d';
      }
    } catch (err) {
      previousStorage.forEach((value, key) => {
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      });
      await loadMonthlyAgentReport();
      const errorStatus = viewContainer.querySelector('#agentMonthlySubmissionStatus');
      if (errorStatus) {
        errorStatus.textContent = `❌ Erreur : ${err.message || err}`;
        errorStatus.style.color = '#dc2626';
      }
    }
    const restoredBtn = viewContainer.querySelector('[data-action="agent-monthly-save"]');
    if (restoredBtn) { restoredBtn.disabled = false; restoredBtn.textContent = previousLabel; }
  }

  function exportAgentMonthlyCSV() {
    const rows = [[
      'N° d\'ordre', 'Nom et Prénom (s)', 'Matricule', 'Emploi', 'Fonction',
      'Structure', 'Absence (Heure)', 'Absence (Jour)', 'Mesures prises',
      'Références des pièces justificatives de la mesure prise s\'il y a lieu'
    ]];
    agentProfiles.forEach((agent, idx) => {
      const agentRecords = agentMonthlyRecords.filter(r => String(r.agent_id) === String(agent.id));
      const heureSum = agentRecords.reduce((sum, r) => sum + (parseFloat(r.heure) || 0), 0);
      const jourSum = agentRecords.reduce((sum, r) => sum + (parseFloat(r.jour) || 0), 0);
      const savedMesure = agentRecords.find(r => r.mesures_prises)?.mesures_prises
        || localStorage.getItem(`fiche_b_mesures_${agent.id}_${agentCurrentMonth}`) || '';
      const savedRef = agentRecords.find(r => r.references_pieces)?.references_pieces
        || localStorage.getItem(`fiche_b_refs_${agent.id}_${agentCurrentMonth}`) || '';
      rows.push([
        idx + 1, agent.full_name || '', agent.matricule || '—',
        getAgentEmployment(agent), getAgentFunction(agent),
        (agentSchool && agentSchool.name) || 'École',
        heureSum, jourSum, savedMesure, savedRef
      ]);
    });
    downloadCSV(`FICHE_B_${agentCurrentMonth}_${agentSchoolYearStart}-${agentSchoolYearStart + 1}.csv`, rows);
  }

  function exportAgentDailyCSV() {
    const rows = [['N° d\'ordre', 'Nom et Prénom (s)', 'Matricule', 'Emploi', 'Fonction', 'Présent', 'Absent', 'Absence (Heure)', 'Absence (Jour)']];
    dailyAgentRecords().forEach((record, index) => {
      const agent = agentProfiles[index];
      rows.push([
        index + 1, agent.full_name || '', agent.matricule || '—',
        getAgentEmployment(agent), getAgentFunction(agent),
        record.present ? 'OUI' : 'NON',
        record.absent ? 'OUI' : 'NON',
        record.heure, record.jour
      ]);
    });
    downloadCSV(`FICHE_A_${agentCurrentDate}.csv`, rows);
  }

  async function submitMonthlyAgentReport() {
    let status = viewContainer.querySelector('#agentMonthlySubmissionStatus');
    if (!schoolId()) return;
    let btn = viewContainer.querySelector('[data-action="agent-monthly-submit"]');
    const previousLabel = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
    await saveMonthlyFicheB();
    // La fiche B a été redessinée : le bouton visible doit rester désactivé.
    btn = viewContainer.querySelector('[data-action="agent-monthly-submit"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
    status = viewContainer.querySelector('#agentMonthlySubmissionStatus');
    const previousSubmission = agentMonthlySubmission;
    const payload = {
      ecole_id: schoolId(),
      ecole_nom: (agentSchool && agentSchool.name) || '',
      mois: agentCurrentMonth,
      annee_scolaire: `${agentSchoolYearStart}-${agentSchoolYearStart + 1}`,
      jours_ouvrables: new Set(agentMonthlyRecords.map(record => record.date_jour)).size,
      statut_depot: 'Depose',
      directeur_nom: state.profile.full_name || '',
      date_depot: new Date().toISOString()
    };
    // Patch optimiste : le bilan apparaît comme déposé avant la réponse réseau.
    agentMonthlySubmission = payload;
    const existingResult = await supabase.from('bilans_agents_mensuels').select('id')
      .eq('ecole_id', payload.ecole_id).eq('mois', payload.mois)
      .eq('annee_scolaire', payload.annee_scolaire).limit(1);
    if (existingResult.error) {
      agentMonthlySubmission = previousSubmission;
      if (status) {
        status.textContent = `Impossible de vérifier le dépôt : ${existingResult.error.message}`;
        status.style.color = '#dc2626';
      }
      if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
      return;
    }
    const existing = (existingResult.data || [])[0];
    let result;
    try {
      result = existing
        ? await supabase.from('bilans_agents_mensuels').update(payload).eq('id', existing.id).select('id')
        : await supabase.from('bilans_agents_mensuels').insert(payload).select('id');
    } catch (error) {
      result = { error };
    }
    if (result.error) {
      agentMonthlySubmission = previousSubmission;
      if (status) {
        status.textContent = `Erreur lors du dépôt : ${result.error.message || result.error}`;
        status.style.color = '#dc2626';
      }
      if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
      return;
    }
    agentMonthlySubmission = payload;
    if (status) {
      status.textContent = `Bilan déposé avec succès le ${new Date(payload.date_depot).toLocaleDateString('fr-FR')}.`;
      status.style.color = '#16a34a';
    }
    if (btn) { btn.disabled = false; btn.textContent = previousLabel; }
  }

  let dirCartesManager = null;

  async function renderSubView(view) {
    if (!viewContainer) return;
    if (dirCartesManager) {
      try { dirCartesManager.destroy(); } catch (_) {}
      dirCartesManager = null;
    }
    // Les notes en cours sont conservées dans le brouillon local : on relâche
    // le garde-fou de rechargement en quittant la saisie des notes.
    if (view !== 'evaluer') setUnsavedGradesGuard({ active: false });
    viewContainer.innerHTML = '<div class="card" style="color:#64748b">Chargement…</div>';
    try {
      if (!schoolId() && ['ecole', 'classes', 'effectifs', 'fiche-synthese', 'class-synthese', 'school-synthese', 'registre', 'proposition', 'annee-scolaire', 'examens-blancs', 'agents', 'evaluer', 'bulletins', 'cartes-scolaires'].includes(view)) {
        await ensureSchoolId();
      }
      switch (view) {
        case 'ecole': return await renderEcole();
        case 'classes': return await renderClasses();
        case 'effectifs': return await renderEffectifs();
        case 'fiche-synthese':
          return await renderSchoolTermSynthesis();
        case 'class-synthese':
          return await renderDirClassSynoptique();
        case 'school-synthese':
          return await renderSchoolTermSynthesis();
        case 'registre': return await renderDirRegistre();
        case 'proposition': return await renderDirProposition();
        case 'annee-scolaire': return await renderDirAnneeScolaire();
        case 'examens-blancs': return await renderDirExamensBlancs();
        case 'agents': return await renderAgentAttendance();
        case 'evaluer': return await renderDirEvaluation();
        case 'bulletins': return await renderBulletinsDir();
        case 'mutuelle': return await mountMutuelleView({ container: viewContainer, state, supabase, isActive: () => activeView === 'mutuelle' });
        case 'cartes-scolaires': return await renderDirCartesScolaires();
        case 'dossier-zip': return await renderDirDossierZip();
        default: return await renderEcole();
      }
    } catch (err) {
      console.error('Directeur renderSubView:', view, err);
      viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c;border-left:4px solid #dc2626"><strong>Impossible d'afficher cette section.</strong><br><small>${esc(err?.message || String(err || 'Erreur inconnue'))}</small><div style="margin-top:10px"><button type="button" class="btn secondary" id="dirRetryView">Réessayer</button></div></div>`;
      viewContainer.querySelector('#dirRetryView')?.addEventListener('click', () => renderSubView(view));
    }
  }

  async function renderDirCartesScolaires() {
    const sid = schoolId() || (await ensureSchoolId()) || '';
    const mountEl = document.createElement('div');
    viewContainer.innerHTML = '';
    viewContainer.appendChild(mountEl);
    dirCartesManager = mountCartesScolairesManager(mountEl, {
      supabase,
      state,
      schoolId: sid,
      year: state.activeSchoolYear || '',
      profile: state.profile || null,
      cebNom: state.profile?.ceb_nom || state.profile?.ceb || '',
      canEditPhotos: true,
      allowSchoolPicker: false
    });
  }

  async function renderDirExamensBlancs() {
    const sid = schoolId();
    const classes = await swrQuery(cacheKey('classes', { sheet: 'dir_examens_shell', school_id: sid }), () => getClasses(), (data, meta) => {
      if (activeView !== 'examens-blancs') return;
      const cmClasses = (data || []).filter(c => isMockExamEligibleClass(c.name || c.level || c.niveau));
      viewContainer.innerHTML = `
        <div class="card">
          <h3 style="margin-top:0">📝 Créer un examen blanc — CM1 / CM2</h3>
          <p style="margin:0 0 12px;color:#475569;font-size:14px">Choisissez la classe, le numéro et le niveau, puis gérez les matières de l'examen (barème compris). L'examen créé est immédiatement visible par tous les enseignants de l'école.</p>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:220px">
              <label>Classe (CM1 / CM2)</label>
              <select id="dirExamClass">
                <option value="">-- Choisir une classe --</option>
                ${cmClasses.map(cls => `<option value="${esc(cls.id)}">${esc(formatClassName(cls))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:180px">
              <label for="dirExamNumber">Numéro de l'examen blanc</label>
              <select id="dirExamNumber">
                ${EXAM_NUMBERS.map(num => `<option value="${num}">${esc(examNumberLabel(num))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:220px">
              <label for="dirExamLevel">Niveau</label>
              <select id="dirExamLevel">
                ${EXAM_SCOPE_OPTIONS.map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn" data-action="dir-exam-create">✅ Créer l'examen blanc</button>
          </div>
          <div id="dirExamSubjectManager" style="margin-top:14px"></div>
          <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <button type="button" class="btn ${dirExamTab === 'notes' ? '' : 'secondary'}" data-action="dir-exam-tab" data-tab="notes">📝 Noter un examen blanc</button>
            <button type="button" class="btn ${dirExamTab === 'sport' ? '' : 'secondary'}" data-action="dir-exam-tab" data-tab="sport">🏃 Épreuve de Sport (EPS)</button>
          </div>
        </div>
        <div id="dirExamArea" style="margin-top:16px"></div>
      `;
      const select = viewContainer.querySelector('#dirExamClass');
      const rerenderDirExam = () => {
        const c = select?.value;
        if (c) renderDirExamSheet(c);
        renderDirExamSubjectManager(c || '');
      };
      if (select) select.addEventListener('change', rerenderDirExam);
      viewContainer.querySelector('#dirExamNumber')?.addEventListener('change', rerenderDirExam);
      viewContainer.querySelector('#dirExamLevel')?.addEventListener('change', rerenderDirExam);
      viewContainer.querySelector('[data-action="dir-exam-create"]')?.addEventListener('click', createDirExamBlanc);
    });
    const cmClasses = (classes || []).filter(c => isMockExamEligibleClass(c.name || c.level || c.niveau));
    directorOwnClass = (classes || []).find(c => String(c.id) === String(actualProfile.class_id || actualProfile.classe_id)) || directorOwnClass;
    updateDirectorExamBlancNav(directorOwnClass);
    if (cmClasses.length) {
      const select = viewContainer.querySelector('#dirExamClass');
      const ownEligible = directorOwnClass && isMockExamEligibleClass(directorOwnClass.name || directorOwnClass.level || directorOwnClass.niveau);
      const defaultClass = ownEligible ? directorOwnClass : cmClasses[0];
      if (select) select.value = defaultClass.id;
      await renderDirExamSubjectManager(defaultClass.id);
      await renderDirExamSheet(defaultClass.id);
    } else {
      const area = viewContainer.querySelector('#dirExamArea');
      if (area) area.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Aucune classe CM1 ou CM2 dans cette école.</p></div>';
    }
  }

  function normalizeDirSubjectName(name) {
    return String(name == null ? '' : name)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  async function renderDirExamSubjectManager(classId) {
    const host = viewContainer.querySelector('#dirExamSubjectManager');
    if (!host) return;
    if (!classId) {
      host.innerHTML = '<p style="color:#64748b;margin:0;font-size:13px">Sélectionnez une classe pour gérer les matières de l\'examen.</p>';
      return;
    }
    host.innerHTML = '<p style="color:#64748b;margin:0;font-size:13px">Chargement des matières…</p>';
    let subjects = [];
    try {
      const { data, error } = await supabase.from('matieres').select('*').eq('class_id', classId).order('created_at');
      if (error) throw error;
      subjects = normalizeExamSubjects(data || []);
    } catch (error) {
      host.innerHTML = `<p style="color:#b91c1c;margin:0;font-size:13px">Impossible de charger les matières : ${esc(error?.message || String(error))}</p>`;
      return;
    }
    host.innerHTML = `
      <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:#f8fafc">
        <div style="font-weight:600;color:#334155;font-size:14px;margin-bottom:8px">Matières de l'examen (barème modifiable)</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${subjects.length
            ? subjects.map(subject => subject.autoSport
              ? `<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid #cbd5e1;border-radius:999px;background:#eef2ff;font-size:13px;color:#3730a3">🏃 ${esc(subject.name)} (/${esc(subject.max)}) — calcul auto</span>`
              : `<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid #cbd5e1;border-radius:999px;background:#fff;font-size:13px">${esc(subject.name)}
                   <input type="number" min="1" step="0.5" value="${esc(subject.max)}" data-dir-subject-max="${esc(subject.id)}" title="Barème de la matière" aria-label="Barème de ${esc(subject.name)}" style="width:58px;padding:2px 4px;border:1px solid #cbd5e1;border-radius:6px">
                   <button type="button" data-action="dir-exam-remove-subject" data-id="${esc(subject.id)}" title="Supprimer cette matière" style="border:none;background:none;color:#dc2626;font-weight:700;cursor:pointer;padding:0 2px;line-height:1">✕</button>
                 </span>`).join('')
            : '<span style="color:#64748b;font-size:13px">Aucune matière. Ajoutez-en une ci-dessous.</span>'}
        </div>
        <form id="dirExamSubjectAddForm" style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
          <div class="form-group" style="margin:0;min-width:180px">
            <label for="dirExamSubjectName">Ajouter une matière</label>
            <input id="dirExamSubjectName" type="text" required placeholder="Nom de la matière">
          </div>
          <div class="form-group" style="margin:0;width:105px">
            <label for="dirExamSubjectMax">Barème</label>
            <input id="dirExamSubjectMax" type="number" min="1" step="0.5" value="10" required>
          </div>
          <div class="form-group" style="margin:0;width:105px">
            <label for="dirExamSubjectCoef">Coefficient</label>
            <input id="dirExamSubjectCoef" type="number" min="0.5" step="0.5" value="1">
          </div>
          <button type="submit" class="btn secondary">＋ Ajouter matière</button>
        </form>
      </div>
    `;

    host.querySelector('#dirExamSubjectAddForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const name = (host.querySelector('#dirExamSubjectName')?.value || '').trim();
      const max = Number(host.querySelector('#dirExamSubjectMax')?.value) || 10;
      const coef = Number(host.querySelector('#dirExamSubjectCoef')?.value) || 1;
      if (!name) return;
      if (subjects.some(subject => normalizeDirSubjectName(subject.name) === normalizeDirSubjectName(name))) {
        showToast('Cette matière existe déjà pour la classe.');
        return;
      }
      const classes = await getClasses();
      const cls = classes.find(c => String(c.id) === String(classId));
      const { error } = await supabase.from('matieres').insert({
        class_id: classId,
        ecole_id: cls?.school_id || schoolId() || null,
        nom: name,
        bareme: max,
        coefficient: coef
      });
      if (error) {
        window.alert(`Impossible d'ajouter la matière : ${error.message}`);
        return;
      }
      invalidateTable('matieres');
      invalidateTable('notes_examens_blancs');
      showToast('Matière ajoutée : ' + name + '.');
      await renderDirExamSubjectManager(classId);
      if (viewContainer.querySelector('#dirExamClass')?.value === classId) renderDirExamSheet(classId);
    });

    host.querySelectorAll('[data-action="dir-exam-remove-subject"]').forEach(button => {
      button.addEventListener('click', async () => {
        const subjectId = button.dataset.id;
        const subject = subjects.find(item => String(item.id) === String(subjectId));
        if (!subject || subject.autoSport) return;
        if (!window.confirm(`Supprimer la matière « ${subject.name} » ? Ses notes d'examen seront également supprimées.`)) return;
        const { error } = await supabase.from('matieres').delete().eq('id', subjectId);
        if (error) {
          window.alert(`Impossible de supprimer la matière : ${error.message}`);
          return;
        }
        invalidateTable('matieres');
        invalidateTable('notes_examens_blancs');
        showToast('Matière supprimée.');
        await renderDirExamSubjectManager(classId);
        if (viewContainer.querySelector('#dirExamClass')?.value === classId) renderDirExamSheet(classId);
      });
    });

    host.querySelectorAll('[data-dir-subject-max]').forEach(input => {
      input.addEventListener('change', async () => {
        const subjectId = input.dataset.dirSubjectMax;
        const bareme = Number(input.value) || 10;
        const { error } = await supabase.from('matieres').update({ bareme }).eq('id', subjectId);
        if (error) {
          window.alert(`Impossible de modifier le barème : ${error.message}`);
          return;
        }
        invalidateTable('matieres');
        invalidateTable('notes_examens_blancs');
        showToast('Barème mis à jour.');
        if (viewContainer.querySelector('#dirExamClass')?.value === classId) renderDirExamSheet(classId);
      });
    });
  }

  async function createDirExamBlanc() {
    const classId = viewContainer.querySelector('#dirExamClass')?.value || '';
    const examNumber = parseInt(viewContainer.querySelector('#dirExamNumber')?.value || '1', 10) || 1;
    const niveau = examLevelLabel(viewContainer.querySelector('#dirExamLevel')?.value || 'Niveau École');
    if (!classId) { window.alert('Sélectionnez une classe CM1 ou CM2.'); return; }
    const classes = await getClasses();
    const cls = classes.find(c => String(c.id) === String(classId));
    if (!cls) { window.alert('Classe introuvable.'); return; }
    if (!isMockExamEligibleClass(cls.name || cls.level || cls.niveau)) {
      window.alert("L'examen blanc est réservé aux classes CM1 et CM2.");
      return;
    }
    const { data: existingRows, error: existingError } = await supabase
      .from('exam_blancs')
      .select('*')
      .eq('class_id', classId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (existingError) { window.alert('Erreur : ' + existingError.message); return; }
    const found = (existingRows || []).find(row => examNumberFromExam(row) === examNumber && examLevelLabel(row.niveau) === niveau)
      || (existingRows || []).find(row => examNumberFromExam(row) === examNumber);
    if (found) {
      showToast(`L'examen blanc N° ${examNumber} existe déjà pour cette classe.`);
      await renderDirExamSheet(classId);
      return;
    }
    const sessionLabel = examNumberLabel(examNumber);
    const { data: exam, error } = await supabase.from('exam_blancs').insert({
      name: sessionLabel,
      class_id: cls.id,
      school_id: cls.school_id || schoolId() || null,
      term: 1,
      year: cls.year || state.activeSchoolYear || '2026-2027',
      niveau,
      session_label: sessionLabel,
      evaluator_id: state.user ? state.user.id : (actualProfile.id || null),
      status: 'brouillon'
    }).select().single();
    if (error || !exam) {
      window.alert('Erreur : ' + (error ? error.message : 'création impossible'));
      return;
    }
    // La liste des élèves est lue en direct depuis `students`, mais on garde
    // aussi le lien historique `exam_blanc_students` pour les anciens écrans.
    try {
      const { data: students } = await supabase.from('students').select('id').eq('class_id', cls.id);
      const roster = (students || []).map(student => ({ exam_blanc_id: exam.id, student_id: student.id, composed: false }));
      if (roster.length) await supabase.from('exam_blanc_students').insert(roster);
    } catch (_) { /* le roster live suffit */ }
    invalidateTable('exam_blancs');
    invalidateTable('notes_examens_blancs');
    showToast(`✅ Examen blanc N° ${examNumber} créé — visible par tous les enseignants de l'école.`);
    await renderDirExamSheet(classId);
  }

  async function renderDirExamSheet(classId) {
    const area = viewContainer.querySelector('#dirExamArea');
    if (!area) return;
    // Préserve en mémoire les cellules modifiées non enregistrées avant tout re-rendu.
    const pendingBeforeRender = new Map();
    viewContainer.querySelectorAll('#dirExamArea .exam-grade-input').forEach(input => {
      const raw = String(input.value ?? '').trim();
      const saved = String(input.dataset.saved ?? '').trim();
      if (raw !== '' && gradeValueToken(raw) !== gradeValueToken(saved)) {
        pendingBeforeRender.set(`${input.dataset.student}:${input.dataset.subject}`, raw);
      }
    });
    dirExamSportRows = [];
    dirExamSportContext = {};
    if (!classId) { dirExamLive = null; area.innerHTML = ''; return; }
    const tab = dirExamTab;
    invalidateTable('notes_examens_blancs');
    const selectedExamNumber = parseInt(viewContainer.querySelector('#dirExamNumber')?.value || '1', 10) || 1;
    const selectedScope = examLevelLabel(viewContainer.querySelector('#dirExamLevel')?.value || 'Niveau École');
    const key = cacheKey('notes_examens_blancs', { sheet: 'dir_exam', classId, tab, n: selectedExamNumber, scope: selectedScope });
    await swrQuery(key, async () => {
      try {
        const { data: examRows } = await supabase
          .from('exam_blancs')
          .select('*')
          .eq('class_id', classId)
          .order('created_at', { ascending: false })
          .limit(20);
        const all = examRows || [];
        const exam = all.find(row => examNumberFromExam(row) === selectedExamNumber && examLevelLabel(row.niveau) === selectedScope)
          || all.find(row => examNumberFromExam(row) === selectedExamNumber)
          || all[0] || null;
        if (!exam) return { exam: null };
        // Une seule attente pour les notes,Sport et la classe (déjà en cache).
        const [students, subjects, notesFresh, sportRecords, classes] = await Promise.all([
          getStudents(classId),
          getMatieres(classId),
          fetchExamNotesFresh(supabase, exam.id).catch(() => []),
          loadSportRecords(supabase, exam.id).catch(() => []),
          getClasses()
        ]);
        return {
          exam,
          students: students || [],
          subjects: subjects || [],
          notes: notesFresh || [],
          sportRecords: sportRecords || [],
          classes: classes || []
        };
      } catch (error) {
        return getCached(key) || { exam: null, error: error.message || String(error) };
      }
    }, (data, meta) => {
      if ((activeView !== 'examens-blancs' || dirExamTab !== tab || viewContainer.querySelector('#dirExamClass')?.value !== classId)) return;
      const target = viewContainer.querySelector('#dirExamArea');
      if (!target) return;
      if (!data.exam) {
        target.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Aucun examen blanc enregistré pour cette classe. Utilisez le bouton « ✅ Créer l\'examen blanc » ci-dessus.</p></div>';
        return;
      }
      const exam = data.exam;
      const students = sortStudents(data.students || []);
      const subjects = normalizeExamSubjects(data.subjects || []);
      const sportSubject = sportSubjectFor(subjects);
      const selectedSubject = subjects.find(item => String(item.id) === String(dirExamSubjectId)) || subjects[0] || null;
      dirExamSubjectId = selectedSubject ? String(selectedSubject.id) : '';
      dirExamSportRows = computeSportRows(students, data.sportRecords || []);
      const classe = (data.classes || []).find(cls => cls.id === classId) || {};
      dirExamSportContext = {
        classeLabel: formatClassName(classe),
        sessionLabel: examSessionLabel(exam),
        niveau: examLevelLabel(exam.niveau),
        schoolName: state.profile ? (state.profile.ecole_nom || 'CEB de Bagré') : 'CEB de Bagré',
        activeSchoolYear: state.activeSchoolYear || ''
      };
      const examNotes = [
        ...(data.notes || []),
        ...sportExamNotes(dirExamSportRows, sportSubject ? sportSubject.id : null)
      ];
      const rows = computeExamRows(students, subjects, examNotes);

      if (tab === 'sport') {
        target.innerHTML = `
          <div class="card">
            <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
              <h3 style="margin:0">🏃 Épreuve de Sport — Vitesse & Saut</h3>
              <div class="top-actions">
                <button type="button" class="btn secondary" data-action="dir-exam-sport-preview">👁 Aperçu</button>
                <button type="button" class="btn secondary" data-action="dir-exam-sport-print">🖨️ Imprimer / PDF</button>
                <button type="button" class="btn" data-action="dir-exam-sport-csv">📊 Exporter Excel</button>
              </div>
            </div>
            <div id="dirExamSportSheet" style="margin-top:12px">
              ${renderSportSheetHTML(dirExamSportRows, dirExamSportContext)}
            </div>
          </div>
        `;
        return;
      }

      const tables = renderExamEntryTable(rows, subjects, selectedSubject, {
        autoSubjectIds: sportSubject ? [sportSubject.id] : []
      });
      const context = {
        rows,
        subjects,
        classeLabel: formatClassName(classe),
        niveau: exam.niveau,
        sessionLabel: examSessionLabel(exam),
        examNumber: examNumberFromExam(exam),
        schoolName: state.profile ? (state.profile.ecole_nom || 'CEB de Bagré') : 'CEB de Bagré',
        activeSchoolYear: state.activeSchoolYear || classe.year || '',
        titulaireName: classe.titulaire_nom || '',
        titulaireSignature: '',
        directorName: state.profile ? state.profile.full_name : '',
        directorSignature: state.profile ? (state.profile.signature_url || '') : '',
        directorStampSVG: '',
        teacherSigners: classe.titulaire_nom ? [{ name: classe.titulaire_nom, signature_url: '' }] : []
      };
      target.innerHTML = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <h3 style="margin:0">${esc(examNumberLabel(examNumberFromExam(exam)))} — ${esc(formatClassName(classe))} (${esc(examLevelLabel(exam.niveau))})</h3>
            <div class="top-actions">
              <button type="button" class="btn secondary" data-action="dir-exam-preview">📊 Fiche Synthèse</button>
              <button type="button" class="btn secondary" data-action="dir-exam-export-pdf">📄 Exporter en PDF</button>
              <button type="button" class="btn secondary" data-action="dir-exam-export-xlsx">📥 Exporter en Excel</button>
            </div>
          </div>
          <div id="dirExamDraftBanner" style="display:none;margin-top:10px;padding:10px 12px;border-radius:10px;background:#ecfeff;border:1px solid #67e8f9;color:#155e75;font-size:13px"></div>
          <h4 style="margin:16px 0 6px;font-size:15px">📝 Noter un examen blanc</h4>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:260px">
              <label for="dirExamSubject">Matière à noter</label>
              <select id="dirExamSubject">
                ${subjects.map(subject => `<option value="${esc(subject.id)}"${String(subject.id) === String(dirExamSubjectId) ? ' selected' : ''}>${esc(subject.name)} (/${esc(subject.max)})${subject.autoSport ? ' — calcul auto' : ''}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn" id="dirExamSaveNotesBtn" data-action="dir-exam-save-notes">💾 Enregistrer les notes</button>
            <button type="button" class="btn secondary" data-action="dir-exam-refresh-notes" title="Recharger les notes saisies par vos collègues sans effacer vos saisies">🔄 Actualiser les notes</button>
            <span id="dirExamSaveStatus" style="color:#64748b;font-size:13px"></span>
          </div>
          <div class="table-wrap" style="margin-top:12px">
            <table>${tables.head}<tbody>${tables.body}</tbody></table>
          </div>
          <h4 style="margin:16px 0 6px;font-size:15px">📋 Feuille récapitulative des notes</h4>
          <div class="table-wrap">
            <table>${tables.overviewHead}<tbody>${tables.overviewBody}</tbody></table>
          </div>
          <div class="table-wrap" style="margin-top:16px" id="dirExamSyntheseHost">
            ${renderExamSyntheseHTML(context)}
          </div>
        </div>
      `;
      const sportSubjectId = sportSubject ? sportSubject.id : null;
      const sportNotesOnly = sportExamNotes(dirExamSportRows, sportSubjectId);
      const serverNoteMap = new Map();
      examNotes.forEach(n => {
        if (n?.eleve_id != null && n?.matiere_id != null) serverNoteMap.set(`${n.eleve_id}:${n.matiere_id}`, n.note);
      });
      target.querySelectorAll('.exam-grade-input').forEach(input => {
        const val = serverNoteMap.get(`${input.dataset.student}:${input.dataset.subject}`);
        input.dataset.saved = val != null && String(val).trim() !== '' ? String(val) : '';
        input.value = input.dataset.saved;
      });
      dirExamLive = {
        exam, students, subjects, classe, sportSubjectId,
        sportNotes: sportNotesOnly,
        baseNotes: examNotes,
        contextBase: { ...context, rows: undefined }
      };
      delete dirExamLive.contextBase.rows;
      const restoredDraft = applyDirExamDraft(exam.id, dirExamSubjectId);
      // Réapplique par-dessus les saisies locales non enregistrées (ex. changement de matière).
      let restoredMem = 0;
      target.querySelectorAll('.exam-grade-input').forEach(input => {
        const pairKey = `${input.dataset.student}:${input.dataset.subject}`;
        if (!pendingBeforeRender.has(pairKey)) return;
        const val = pendingBeforeRender.get(pairKey);
        if (gradeValueToken(val) !== gradeValueToken(input.dataset.saved ?? '')) {
          if (String(input.value ?? '').trim() !== val) { input.value = val; restoredMem += 1; }
        }
      });
      wireDirectorExamGradeValidation(target, subjects);
      if (restoredDraft + restoredMem > 0) {
        const banner = target.querySelector('#dirExamDraftBanner');
        if (banner) {
          banner.style.display = 'block';
          banner.textContent = `💾 Brouillon local restauré (${restoredDraft + restoredMem} note(s) récupérée(s) automatiquement). Cliquez sur Enregistrer les notes pour valider.`;
        }
      }
      target.querySelector('#dirExamSubject')?.addEventListener('change', event => {
        dirExamSubjectId = event.target.value;
        renderDirExamSheet(classId);
      });
      target.querySelectorAll('.exam-grade-input').forEach(input => {
        const onEdit = () => {
          writeDirExamDraft(exam.id, dirExamSubjectId);
          recomputeDirExamDerived(dirExamLive?.baseNotes || examNotes);
        };
        input.addEventListener('input', onEdit);
        input.addEventListener('change', onEdit);
      });
      target.querySelector('[data-action="dir-exam-save-notes"]')?.addEventListener('click', () => saveDirExamNotes(exam, classId));
      target.querySelector('[data-action="dir-exam-refresh-notes"]')?.addEventListener('click', () => mergeDirExamFromServer(exam, { announce: true }));
      const buildDirExamContext = async () => {
        const directorCtx = await directorStampContext(supabase, { schoolId: classe.school_id || schoolId(), name: state.profile?.full_name || '', schoolName: state.profile?.ecole_nom || stampSchoolName || 'CEB de Bagré' });
        return { ...context, examNumber: examNumberFromExam(exam), activeSchoolYear: state.activeSchoolYear || classe.year || '', directorName: directorCtx.profile?.full_name || state.profile?.full_name || '', directorSignature: directorCtx.signatureUrl || state.profile?.signature_url || '', directorStampSVG: directorCtx.stampHTML || '', teacherSigners: (context.titulaireName || classe.titulaire_nom) ? [{ name: context.titulaireName || classe.titulaire_nom || '', signature_url: context.titulaireSignature || '' }] : [] };
      };
      const previewBtn = target.querySelector('[data-action="dir-exam-preview"]');
      if (previewBtn) previewBtn.addEventListener('click', async () => { const ctx = await buildDirExamContext(); const html = renderExamSyntheseHTML(ctx); const host=target.querySelector('#dirExamSyntheseHost'); if(host) host.innerHTML=html; openPreview({ title: examBilanTitle(examNumberFromExam(exam), exam.niveau), html, onPrint: () => window.print() }); });
      target.querySelector('[data-action="dir-exam-export-pdf"]')?.addEventListener('click', async () => { const ctx = await buildDirExamContext(); const html = renderExamSyntheseHTML(ctx); const host=target.querySelector('#dirExamSyntheseHost'); if(host) host.innerHTML=html; const el=document.createElement('div'); el.innerHTML=html; await exportPDF(el.firstElementChild||el, `fiche_synthese_examen_blanc_${examNumberFromExam(exam)}.pdf`, {orientation:'landscape'}); });
      target.querySelector('[data-action="dir-exam-export-xlsx"]')?.addEventListener('click', async () => { const ctx = await buildDirExamContext(); downloadXLSX(`fiche_synthese_examen_blanc_${examNumberFromExam(exam)}.xlsx`, [{ name: 'Fiche Synthèse', rows: examSyntheseCSVRows(ctx) }]); });
    });
  }

  async function renderDirRegistre() {
    await swrQuery(cacheKey('classes', { sheet: 'dir_registre_shell', school_id: schoolId() }), () => getClasses(), (classes, meta) => {
      if (activeView !== 'registre') return;
      viewContainer.innerHTML = `
        <div class="card">
          <h3>Registre d'appel — Fiche d'Arrêt Mensuel</h3>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:240px">
              <label>Classe</label>
              <select id="dirRegClass">
                <option value="">-- Choisir une classe --</option>
                ${(classes || []).map(c => `<option value="${esc(c.id)}">${esc(formatClassName(c))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:200px">
              <label>Mois clôturé</label>
              <select id="dirRegMonth" style="width:100%"><option value="">-- Choisir --</option></select>
            </div>
            <button class="btn" data-action="dir-reg-preview">👁 Aperçu</button>
            <button class="btn" data-action="dir-reg-pdf">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="dir-reg-csv">📥 Exporter en Excel</button>
            <div style="display:flex;flex-direction:column;gap:2px">
              <button type="button" class="btn" data-action="visa-directeur">✍️ Viser (Vu ce jour)</button>
            </div>
          </div>
          <p id="dirRegStatus" role="status" aria-live="polite" style="margin:10px 0 0"></p>
        </div>
        <div class="card" style="margin-top:16px">
          <div id="dirRegSheet"><p style="color:#64748b">Sélectionnez une classe pour afficher sa Fiche d'Arrêt Mensuel.</p></div>
        </div>`;
      const sel = viewContainer.querySelector('#dirRegClass');
      if (sel) sel.addEventListener('change', renderDirRegSheet);
      const ms = viewContainer.querySelector('#dirRegMonth');
      if (ms) ms.addEventListener('change', () => { dirFicheMonthIdx = parseInt(ms.value, 10) || 0; renderDirRegSheet(); });
    });
  }

  async function renderDirRegSheet() {
    const classId = viewContainer.querySelector('#dirRegClass')?.value;
    const monthIdx = dirFicheMonthIdx;
    const sheetEl = viewContainer.querySelector('#dirRegSheet');
    if (!sheetEl) return;
    if (!classId) {
      const monthSel = viewContainer.querySelector('#dirRegMonth');
      if (monthSel) monthSel.innerHTML = '<option value="">-- Choisir --</option>';
      sheetEl.innerHTML = '<p style="color:#64748b">Sélectionnez une classe.</p>';
      viewContainer.querySelector('#dirRegSummary')?.closest('.monthly-register-sheet')?.remove();
      return;
    }
    const key = cacheKey('registre_configs', { sheet: 'dir_reg', classId, monthIdx });
    await swrQuery(key, async () => {
      try {
        // Les quatre lectures de la fiche sont indépendantes.
        const [clsRes, students, presencesRes, configsRes] = await Promise.all([
          supabase.from('classes').select('*').eq('id', classId).single(),
          getStudents(classId),
          supabase.from('presences').select('*').eq('classe_id', classId),
          supabase.from('registre_configs').select('*').eq('classe_id', classId)
        ]);
        const cls = clsRes.data || null;
        if (!cls) return { cls: null };
        const absences = (presencesRes.data || []).filter(p => p.statut === 'A');
        const startYear = parseInt((cls.year || state.activeSchoolYear || '2026-2027').split('-')[0], 10) || 2026;
        const months = schoolMonths(startYear);
        const joursByMonth = {};
        const closed = [];
        const cfgMap = {};
        (configsRes.data || []).forEach(c => {
          joursByMonth[c.mois] = (c.jours_valides && c.jours_valides.length ? c.jours_valides : c.jours_pointes) || [];
          cfgMap[c.mois] = c;
          if (c.mois_cloture) closed.push(c.mois);
        });
        const closedMonths = months.filter(m => closed.includes(m.name));
        const active = closedMonths[monthIdx] || closedMonths[0] || null;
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
          students: students || [],
          absences,
          startYear,
          joursByMonth,
          cfgMap,
          closedMonths,
          active,
          schoolName: (schoolRes.data && schoolRes.data.name) || '',
          teacherLinks: teachersRes.data || [],
          titulaire: fallbackRes.data || null
        };
      } catch (error) {
        return getCached(key) || { cls: null, error: error.message || String(error) };
      }
    }, (data, meta) => {
      if ((activeView !== 'registre' || dirFicheMonthIdx !== monthIdx || viewContainer.querySelector('#dirRegClass')?.value !== classId)) return;
      const target = viewContainer.querySelector('#dirRegSheet');
      if (!target) return;
      const monthSel = viewContainer.querySelector('#dirRegMonth');
      if (!data.cls) {
        target.innerHTML = '';
        viewContainer.querySelector('#dirRegSummary')?.closest('.monthly-register-sheet')?.remove();
        return;
      }
      const cls = data.cls;
      const closedMonths = data.closedMonths || [];
      if (monthSel) {
        monthSel.innerHTML = closedMonths.length
          ? closedMonths.map((m, i) => `<option value="${i}" ${i === monthIdx ? 'selected' : ''}>${esc(m.name)}</option>`).join('')
          : '<option value="">Aucun mois clôturé</option>';
      }
      const closed = closedMonths.map(m => m.name);
      dirMonthlyRows = computeMonthlyRegister(sortStudents(data.students || []), data.absences || [], data.startYear, data.joursByMonth || {}).filter(r => closed.includes(r.name));
      dirVisaDirecteurByMonth = {};
      dirVisaEncadreurByMonth = {};
      closedMonths.forEach(m => {
        dirVisaDirecteurByMonth[m.name] = (data.cfgMap[m.name] && data.cfgMap[m.name].visa_directeur) || '';
        dirVisaEncadreurByMonth[m.name] = (data.cfgMap[m.name] && data.cfgMap[m.name].visa_encadreur) || '';
        dirVisaDirectorStamps[m.name] = (data.cfgMap[m.name] && data.cfgMap[m.name].visa_directeur_nom)
          ? { date: (data.cfgMap[m.name] && data.cfgMap[m.name].visa_directeur_date) || '', nom: data.cfgMap[m.name].visa_directeur_nom, signatureUrl: (data.cfgMap[m.name] && data.cfgMap[m.name].visa_directeur_signature) || '' }
          : null;
        dirVisaEncadreurStamps[m.name] = (data.cfgMap[m.name] && data.cfgMap[m.name].visa_encadreur_nom)
          ? { date: (data.cfgMap[m.name] && data.cfgMap[m.name].visa_encadreur_date) || '', nom: data.cfgMap[m.name].visa_encadreur_nom, signatureUrl: (data.cfgMap[m.name] && data.cfgMap[m.name].visa_encadreur_signature) || '' }
          : null;
      });
      if (!data.active) {
        target.innerHTML = '<p style="color:#64748b">Aucun mois clôturé pour cette classe. La Fiche Synthèse Annuelle ci-dessous reste visible et se remplira au fil des mois arrêtés.</p>';
        dirCurrentFiche = null;
        dirMonthlyRows = [];
        dirVisaDirecteurByMonth = {};
        dirVisaEncadreurByMonth = {};
        dirVisaDirectorStamps = {};
        dirVisaEncadreurStamps = {};
        renderDirRegSummaryPanel(cls);
        return;
      }
      const active = data.active;
      const ficheData = computeFicheArretMensuel(data.students || [], data.absences || [], active, (data.joursByMonth || {})[active.name] || []);
      let teacherNames = [];
      let teacherSigners = (data.teacherLinks || []).map(link => link.profiles).filter(person => person && person.full_name);
      teacherNames = teacherSigners.map(person => person.full_name);
      if (!teacherNames.length && data.titulaire && data.titulaire.full_name) {
        teacherNames = [data.titulaire.full_name];
        teacherSigners = [data.titulaire];
      }
      const visa = (data.cfgMap[active.name] && data.cfgMap[active.name].visa_directeur) || '';
      dirCurrentFiche = {
        cls,
        schoolName: data.schoolName,
        className: formatClassName(cls),
        monthName: active.name,
        data: ficheData,
        teacherNames,
        teacherSigners,
        visaDirecteur: visa
      };
      target.innerHTML = renderFicheArretMensuelHTML({
        schoolName: dirCurrentFiche.schoolName,
        className: dirCurrentFiche.className,
        monthName: dirCurrentFiche.monthName,
        data: dirCurrentFiche.data,
        teacherNames: dirCurrentFiche.teacherNames,
        teacherSigners: dirCurrentFiche.teacherSigners,
        visaDirecteur: dirCurrentFiche.visaDirecteur,
        visaDirecteurSignatureProfile: directorSigners.length && profileMatchesVisa(dirCurrentFiche.visaDirecteur, actualProfile) ? actualProfile : null,
        showVisaButton: true,
        onVisaLabel: 'visa-directeur',
        directorStamp: dirVisaDirectorStamps[dirCurrentFiche.monthName] || null,
        directorStampSVG
      });
      renderDirRegSummaryPanel(cls);
    });
  }

  function renderDirRegSummaryPanel(cls) {
    let summaryPanel = viewContainer.querySelector('#dirRegSummary')?.closest('.monthly-register-sheet');
    if (!summaryPanel) {
      summaryPanel = document.createElement('div');
      summaryPanel.className = 'card monthly-register-sheet';
      summaryPanel.style.marginTop = '16px';
      const ficheCard = viewContainer.querySelector('#dirRegSheet')?.closest('.card');
      if (ficheCard && ficheCard.parentElement) {
        ficheCard.parentElement.insertBefore(summaryPanel, ficheCard.nextSibling);
      } else {
        viewContainer.appendChild(summaryPanel);
      }
    }
    summaryPanel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
        <h3 style="margin:0">${ANNUAL_SYNTHESIS_TITLE}${cls ? ' — ' + esc(formatClassName(cls)) : ''}</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn" data-action="dir-reg-summary-preview">👁 Aperçu</button>
          <button type="button" class="btn" data-action="dir-reg-summary-pdf">📄 Exporter en PDF</button>
          <button type="button" class="btn secondary" data-action="dir-reg-summary-csv">📥 Exporter en Excel</button>
        </div>
      </div>
      <div id="dirRegSummary" style="margin-top:12px">${renderMonthlyRegisterTable(dirMonthlyRows, {
        visaDirecteurByMonth: dirVisaDirecteurByMonth,
        visaEncadreurByMonth: dirVisaEncadreurByMonth,
        visaDirectorStamps: dirVisaDirectorStamps,
        visaEncadreurStamps: dirVisaEncadreurStamps,
        visaActionDirecteur: 'visa-directeur',
        visaActionEncadreur: '',
        visaDirecteurProfile: actualProfile.role === 'directeur' ? actualProfile : null
      })}</div>`;
    wirePDFExportButton(
      summaryPanel.querySelector('[data-action="dir-reg-summary-pdf"]'),
      () => summaryPanel,
      'synthese_mois_arretes.pdf',
      { orientation: 'landscape', format: 'a4', margin: 10 }
    );
  }

  function exportDirMonthlyCSV() {
    if (!dirMonthlyRows.length) { alert('Aucun mois clôturé à exporter.'); return; }
    const dirVisaDates = Object.fromEntries(Object.entries(dirVisaDirectorStamps).map(([k,v]) => [k, v?.date || '']));
    const encVisaDates = Object.fromEntries(Object.entries(dirVisaEncadreurStamps).map(([k,v]) => [k, v?.date || '']));
    downloadCSV('synthese_mois_arretes.csv', monthlyRegisterCSVRows(dirMonthlyRows, {
      visaDirecteurByMonth: dirVisaDirecteurByMonth,
      visaEncadreurByMonth: dirVisaEncadreurByMonth,
      visaDirectorDates: dirVisaDates,
      visaEncadreurDates: encVisaDates
    }));
  }

  function exportDirRegistreCSV() {
    if (!dirCurrentFiche) { alert('Sélectionnez une classe et un mois clôturé.'); return; }
    const r = dirCurrentFiche.data;
    const rows = [];
    rows.push(['CEB de Bagré', '', '', '']);
    rows.push(['École', dirCurrentFiche.schoolName || '', '', '']);
    rows.push(['Classe', dirCurrentFiche.className || '', '', '']);
    rows.push(['ARRÊT DU MOIS DE ' + String(dirCurrentFiche.monthName || '').toUpperCase(), '', '', '']);
    rows.push([]);
    rows.push(...monthlyClosureCSVRows(r));
    rows.push([]);
    rows.push(['Le(s) Titulaire(s)', dirCurrentFiche.teacherNames.join(', ')]);
    rows.push(['Visa du Directeur', dirCurrentFiche.visaDirecteur || '']);
    downloadCSV('arre_t_' + String(dirCurrentFiche.monthName || 'mois').toLowerCase() + '_' + String(dirCurrentFiche.className || 'classe').replace(/\s+/g, '_') + '.csv', rows);
  }

  async function renderDirEvaluation() {
    const classes = await getClasses();
    const previousClassId = dirEvalClassId;
    const teacherNamesByClass = await fetchClassTeacherNames(supabase, classes);
    if (!classes.some(cls => String(cls.id) === String(dirEvalClassId))) {
      dirEvalClassId = '';
      dirEvalClass = null;
    }
    viewContainer.innerHTML = `
      <div class="card">
        <h3 style="margin-top:0">Évaluer une classe</h3>
        <div class="form-group" style="max-width:440px">
          <label for="dirEvalClass">Classe à évaluer</label>
          <select id="dirEvalClass">
            <option value="">-- Choisir une classe --</option>
            ${classes.map(cls => {
              const names = teacherNamesByClass[String(cls.id)] || [];
              const label = `${formatClassName(cls)}${names.length ? ` — ${names.join(', ')}` : ''}`;
              return `<option value="${esc(cls.id)}" ${String(cls.id) === String(previousClassId) ? 'selected' : ''}>${esc(label)}</option>`;
            }).join('')}
          </select>
        </div>
        <div id="dirEvalPanel"></div>
      </div>`;
    if (dirEvalClassId) await loadDirEvaluationClass(dirEvalClassId);
  }

  async function loadDirEvaluationClass(classId) {
    dirEvalClassId = classId || '';
    if (!dirEvalClassId) {
      dirEvalClass = null;
      dirEvalSubjects = [];
      dirEvalStudents = [];
      dirEvalNotes = [];
      dirEvalTeacherNames = [];
      const panel = viewContainer.querySelector('#dirEvalPanel');
      if (panel) panel.innerHTML = '<p style="color:#64748b">Sélectionnez une classe.</p>';
      return;
    }
    const classes = await getClasses();
    dirEvalClass = classes.find(cls => String(cls.id) === String(dirEvalClassId)) || null;
    if (!dirEvalClass) throw new Error('Classe introuvable dans cette école.');
    const [matieres, students, namesByClass] = await Promise.all([
      getMatieres(dirEvalClassId),
      getStudents(dirEvalClassId),
      fetchClassTeacherNames(supabase, [dirEvalClass])
    ]);
    // Uniquement les matières de `public.matieres` pour cette classe : aucun
    // repli sur `classes.subjects` ni sur une liste par défaut.
    dirEvalSubjects = (matieres || [])
      .filter(subject => subject && subject.id)
      .map(subject => ({
        id: subject.id,
        name: subject.nom ?? subject.name ?? '',
        max: subject.bareme ?? subject.max ?? 10,
        coef: subject.coefficient != null ? subject.coefficient : 1
      }))
      .filter(subject => subject.name);
    dirEvalStudents = sortStudents(students || []);
    // Même helper que le Cahier de notes et la Fiche Synthèse.
    dirEvalNotes = await loadClassNotes(supabase, dirEvalClassId, dirEvalStudents);
    dirEvalTeacherNames = namesByClass[String(dirEvalClassId)] || [];
    if (!dirEvalSubjects.some(subject => String(subject.id) === String(dirEvalSubjectId))) {
      dirEvalSubjectId = dirEvalSubjects[0] ? String(dirEvalSubjects[0].id) : '';
    }
    await renderDirEvaluationPanel();
  }

  function dirEvalPendingUpdates() {
    return Array.from(viewContainer.querySelectorAll('.dir-eval-grade'))
      .filter(input => input.value !== '')
      .map(input => ({ studentId: input.dataset.student, subjectId: input.dataset.subject, value: input.value }));
  }

  function dirEvalNoteFor(studentId, subjectId) {
    return dirEvalNotes.find(note =>
      String(note.eleve_id ?? note.student_id) === String(studentId)
      && String(note.matiere_id ?? note.subject_id) === String(subjectId)
      && parseInt(note.trimestre ?? note.term, 10) === dirEvalTerm
    ) || null;
  }

  function dirEvalSavedValue(studentId, subjectId) {
    const note = dirEvalNoteFor(studentId, subjectId);
    return note ? gradeValueToken(note.note ?? note.valeur ?? note.score) : '';
  }

  function dirEvalDraftKey() {
    const cls = dirEvalClass || {};
    const schoolYear = cls.year || cls.annee_scolaire || state.activeSchoolYear || '';
    return gradeDraftKey(cls.id, dirEvalTerm, schoolYear);
  }

  function dirEvalSnapshot() {
    const snapshot = new Map();
    (dirEvalNotes || []).forEach(note => {
      const studentId = note.eleve_id ?? note.student_id;
      const subjectId = note.matiere_id ?? note.subject_id;
      if (studentId == null || subjectId == null) return;
      const term = parseInt(note.trimestre ?? note.term, 10) || 1;
      snapshot.set(
        gradeSnapshotKey(studentId, subjectId, term),
        gradeValueToken(note.note ?? note.valeur ?? note.score)
      );
    });
    return snapshot;
  }

  function dirEvalProgressItems() {
    const term = dirEvalTerm || 1;
    const inputs = Array.from(viewContainer.querySelectorAll('.dir-eval-grade'));
    const valueFor = (studentId, subjectId) => {
      const input = inputs.find(item => String(item.dataset.student) === String(studentId)
        && String(item.dataset.subject) === String(subjectId));
      if (input) return input.value;
      const note = dirEvalNotes.find(item =>
        String(item.eleve_id ?? item.student_id) === String(studentId)
        && String(item.matiere_id ?? item.subject_id) === String(subjectId)
        && (parseInt(item.trimestre ?? item.term, 10) || 1) === term
      );
      return note ? (note.note ?? note.valeur ?? note.score) : '';
    };
    return computeGradeProgress(dirEvalSubjects, dirEvalStudents, (student, subjectId) => valueFor(student.id, subjectId));
  }

  function refreshDirEvalProgress() {
    const host = viewContainer.querySelector('#dirEvalProgress');
    if (!host) return;
    host.innerHTML = gradeProgressHTML(dirEvalProgressItems());
  }

  /** Filtre unique (recherche + pastilles) de la liste de notes du Directeur. */
  function applyDirEvalFilters() {
    const searchInput = viewContainer.querySelector('#dirEvalSearch');
    const query = String(searchInput ? searchInput.value : '').trim().toLowerCase();
    const pills = viewContainer.querySelector('#dirEvalPills');
    const active = pills ? pills.querySelector('.filter-pill.active') : null;
    const mode = active ? (active.dataset.dirEvalFilter || 'all') : 'all';
    viewContainer.querySelectorAll('.dir-eval-grade').forEach(input => {
      const row = input.closest('tr');
      if (!row) return;
      const student = dirEvalStudents.find(item => String(item.id) === String(input.dataset.student));
      const name = String((student && (student.full_name || student.nom)) || '').toLowerCase();
      const gender = String((student && (student.gender || student.sexe)) || '').toUpperCase().slice(0, 1);
      const missing = String(input.value).trim() === '';
      let show = !query || name.includes(query);
      if (mode === 'M' || mode === 'F') show = show && gender === mode;
      else if (mode === 'missing') show = show && missing;
      row.style.display = show ? '' : 'none';
    });
  }

  function wireDirEvalFilters() {
    const input = viewContainer.querySelector('#dirEvalSearch');
    if (input) input.addEventListener('input', applyDirEvalFilters);
    const pills = viewContainer.querySelector('#dirEvalPills');
    if (!pills) return;
    pills.addEventListener('click', event => {
      const button = event.target.closest('[data-dir-eval-filter]');
      if (!button) return;
      pills.querySelectorAll('[data-dir-eval-filter]').forEach(item => item.classList.toggle('active', item === button));
      applyDirEvalFilters();
    });
  }

  /** Pastille tactile : ouvre la matière et saute au premier élève sans note. */
  async function onDirGradeChip(chip) {
    const subjectId = chip.dataset.subject || '';
    if (!subjectId) return;
    if (String(dirEvalSubjectId) !== String(subjectId)) {
      dirEvalSubjectId = subjectId;
      await renderDirEvaluationPanel();
    }
    const target = Array.from(viewContainer.querySelectorAll('.dir-eval-grade'))
      .find(input => String(input.value).trim() === '');
    if (!target) return;
    const row = target.closest('tr');
    if (row) {
      try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { row.scrollIntoView(); }
    }
    target.focus({ preventScroll: true });
  }

  function recomputeDirEvalAverages() {
    viewContainer.querySelectorAll('.dir-eval-grade').forEach(input => {
      const max = Number(input.dataset.maxScale) || 10;
      const average = input.closest('tr')?.querySelector('.dir-eval-average');
      if (average) average.textContent = input.value === '' ? '—' : (Number(input.value) / max * 10).toFixed(2);
    });
  }

  function refreshDirEvalDirtyState() {
    const snapshot = dirEvalSnapshot();
    let dirty = 0;
    viewContainer.querySelectorAll('.dir-eval-grade').forEach(input => {
      const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, dirEvalTerm);
      const previous = snapshot.has(key) ? snapshot.get(key) : '';
      const token = gradeValueToken(input.value);
      // Une case vidée ne supprime jamais une note : elle n'est pas comptée
      // comme une modification à enregistrer.
      if (token !== '' && token !== previous) dirty += 1;
    });
    setUnsavedGradesGuard({ active: dirty > 0 });
    return dirty;
  }

  /** Retire du brouillon uniquement les notes réellement enregistrées. */
  function pruneDirEvalDraft(entries) {
    const draftKey = dirEvalDraftKey();
    const draft = readGradeDraft(draftKey);
    entries.forEach(entry => {
      delete draft[gradeSnapshotKey(entry.studentId, entry.subjectId, dirEvalTerm)];
    });
    writeGradeDraft(draftKey, draft);
    showDirEvalDraftBanner(0);
  }

  function showDirEvalDraftBanner(count) {
    const banner = viewContainer.querySelector('#dirEvalDraftBanner');
    if (!banner) return;
    if (count > 0) {
      banner.textContent = GRADE_DRAFT_RESTORED_MESSAGE(count);
      banner.style.display = 'block';
    } else {
      banner.textContent = '';
      banner.style.display = 'none';
    }
  }

  /**
   * Persiste immédiatement la note saisie dans localStorage (aucune requête).
   * Clé : draft_grades_<classe>_<trimestre>_<année scolaire>.
   */
  function persistDirEvalDraftFromInput(input) {
    if (!dirEvalClass || !input || !input.dataset.student || !input.dataset.subject) return;
    const draftKey = dirEvalDraftKey();
    const draft = readGradeDraft(draftKey);
    const snapshotKey = gradeSnapshotKey(input.dataset.student, input.dataset.subject, dirEvalTerm);
    const next = gradeValueToken(input.value);
    const previous = dirEvalSavedValue(input.dataset.student, input.dataset.subject);
    if (next !== '' && next !== previous) draft[snapshotKey] = next;
    else delete draft[snapshotKey];
    writeGradeDraft(draftKey, draft);
  }

  async function renderDirEvaluationPanel() {
    const panel = viewContainer.querySelector('#dirEvalPanel');
    if (!panel) return;
    if (!dirEvalClass) {
      panel.innerHTML = '<p style="color:#64748b">Sélectionnez une classe.</p>';
      setUnsavedGradesGuard({ active: false });
      return;
    }
    const subject = dirEvalSubjects.find(item => String(item.id) === String(dirEvalSubjectId)) || null;
    const max = Number(subject?.max) === 20 ? 20 : 10;
    panel.innerHTML = `
      <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
        <div class="form-group" style="margin:0;min-width:220px">
          <label for="dirEvalSubject">Matière</label>
          <select id="dirEvalSubject">
            ${dirEvalSubjects.map(item => `<option value="${esc(item.id)}" ${String(item.id) === String(dirEvalSubjectId) ? 'selected' : ''}>${esc(item.name)} (/${esc(item.max)})</option>`).join('') || '<option value="">Aucune matière</option>'}
          </select>
        </div>
        <div class="form-group" style="margin:0;min-width:160px">
          <label for="dirEvalTerm">Trimestre</label>
          <select id="dirEvalTerm">
            <option value="1" ${dirEvalTerm === 1 ? 'selected' : ''}>Trimestre 1 (T1)</option>
            <option value="2" ${dirEvalTerm === 2 ? 'selected' : ''}>Trimestre 2 (T2)</option>
            <option value="3" ${dirEvalTerm === 3 ? 'selected' : ''}>Trimestre 3 (T3)</option>
          </select>
        </div>
      </div>
      <form id="dirEvalSubjectForm" style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
        <div class="form-group" style="margin:0;min-width:180px">
          <label for="dirEvalSubjectName">Ajouter une matière</label>
          <input id="dirEvalSubjectName" type="text" required placeholder="Nom de la matière">
        </div>
        <div class="form-group" style="margin:0;width:105px">
          <label for="dirEvalSubjectMax">Barème</label>
          <input id="dirEvalSubjectMax" type="number" min="1" step="0.5" value="10" required>
        </div>
        <div class="form-group" style="margin:0;width:105px">
          <label for="dirEvalSubjectCoef">Coefficient</label>
          <input id="dirEvalSubjectCoef" type="number" min="0.5" step="0.5" value="1">
        </div>
        <button type="submit" class="btn secondary">＋ Ajouter matière</button>
      </form>
      ${guideBannerHTML({ key: 'dir-eval', text: 'choisissez une matière, saisissez les notes puis touchez « Suivant » pour passer à l’élève suivant.' })}
      <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button type="button" class="btn secondary" data-action="dir-eval-cahier">📄 Cahier de notes</button>
        <button type="button" class="btn secondary" data-action="dir-eval-cahier-excel">📥 Exporter en Excel</button>
        <button type="button" class="btn secondary" data-action="dir-eval-cahier-ranked">🏆 Cahier classé (1er → dernier)</button>
        <button type="button" class="btn secondary" data-action="dir-eval-bulletins">📄 Bulletins trimestriels</button>
      </div>
      <div id="dirEvalProgress" class="grade-progress no-print" aria-label="Progression des notes par matière"></div>
      <div class="no-print sticky-grade-toolbar" style="position:sticky;top:8px;z-index:20;display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px;padding:8px 10px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 2px 8px rgba(15,23,42,.08)">
        <button type="button" class="btn" data-action="dir-eval-save">💾 Enregistrer les notes</button>
        <span style="color:#64748b;font-size:12px">Seules les notes nouvelles ou modifiées sont envoyées.</span>
      </div>
      <div class="no-print" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">
        <input type="search" id="dirEvalSearch" placeholder="🔍 Rechercher un élève..." aria-label="Rechercher un élève" style="flex:1 1 220px;min-width:0">
        <div class="filter-pills" id="dirEvalPills" role="group" aria-label="Filtrer les élèves">
          <button type="button" class="filter-pill active" data-dir-eval-filter="all">Tous</button>
          <button type="button" class="filter-pill" data-dir-eval-filter="M">Garçons</button>
          <button type="button" class="filter-pill" data-dir-eval-filter="F">Filles</button>
          <button type="button" class="filter-pill" data-dir-eval-filter="missing">Non notés</button>
        </div>
      </div>
      <div id="dirEvalDraftBanner" class="no-print" style="display:none;margin:8px 0 0;padding:10px 12px;border:1px solid #f59e0b;border-radius:8px;background:#fffbeb;color:#92400e;font-weight:600"></div>
      <div class="table-wrap" style="margin-top:12px">
        <table>
          <thead><tr><th>N°</th><th>Élève</th><th>Sexe</th><th>${subject ? esc(subject.name) : 'Note'}</th><th>Note /${max}</th></tr></thead>
          <tbody>${dirEvalStudents.map((student, index) => {
            const existing = subject ? dirEvalNoteFor(student.id, subject.id) : null;
            const value = existing ? (existing.note ?? existing.valeur ?? existing.score ?? '') : '';
            const female = String(student.gender || student.sexe || '').toUpperCase().startsWith('F');
            return `<tr>
              <td>${index + 1}</td>
              <td><strong style="${female ? 'color:#dc2626' : ''}">${esc(student.full_name || student.nom || '')}</strong></td>
              <td>${female ? 'F' : 'M'}</td>
              <td><input class="dir-eval-grade" type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${max}" data-max-scale="${max}" data-student="${esc(student.id)}" data-subject="${subject ? esc(subject.id) : ''}" value="${esc(value)}"${female ? ' style="color:#dc2626;font-weight:600"' : ''}></td>
              <td class="dir-eval-average">${value === '' ? '—' : (Number(value) / max * 10).toFixed(2)}</td>
            </tr>`;
          }).join('') || '<tr><td colspan="5">Aucun élève</td></tr>'}</tbody>
        </table>
      </div>`;
    panel.querySelector('#dirEvalSubjectForm')?.addEventListener('submit', addDirEvalSubject);
    // Restaure les notes saisies mais non enregistrées avant un rechargement.
    const restored = applyGradeDraftToInputs({
      root: panel,
      selector: '.dir-eval-grade',
      scope: dirEvalTerm,
      snapshot: dirEvalSnapshot(),
      draft: readGradeDraft(dirEvalDraftKey())
    });
    showDirEvalDraftBanner(restored);
    if (restored > 0) recomputeDirEvalAverages();
    refreshDirEvalDirtyState();
    setHeaderTerm(dirEvalTerm);
    refreshDirEvalProgress();
    wireDirEvalFilters();
  }

  async function addDirEvalSubject(event) {
    event.preventDefault();
    if (!dirEvalClass) return;
    const name = (viewContainer.querySelector('#dirEvalSubjectName')?.value || '').trim();
    const max = Number(viewContainer.querySelector('#dirEvalSubjectMax')?.value) || 10;
    const coefficient = Number(viewContainer.querySelector('#dirEvalSubjectCoef')?.value) || 1;
    if (!name) return;
    const { data, error } = await supabase.from('matieres').insert({
      class_id: dirEvalClass.id,
      ecole_id: dirEvalClass.school_id || null,
      nom: name,
      bareme: max,
      coefficient
    }).select('*').single();
    if (error) {
      window.alert(`Impossible d'ajouter la matière : ${error.message}`);
      return;
    }
    invalidateTable('matieres');
    dirEvalSubjects.push({ id: data.id, name: data.nom, max: data.bareme, coef: data.coefficient ?? 1 });
    dirEvalSubjectId = String(data.id);
    await renderDirEvaluationPanel();
  }

  async function saveDirEvalGrades() {
    if (dirYearLocked()) { window.alert(`🔒 L’année scolaire ${state.activeSchoolYear} est verrouillée. Consultation et export seulement : les notes ne peuvent pas être modifiées.`); return; }
    if (!dirEvalClass || !dirEvalSubjectId) return;
    const inputs = Array.from(viewContainer.querySelectorAll('.dir-eval-grade'));
    const invalid = inputs.find(input => input.value !== '' && (!Number.isFinite(Number(input.value)) || Number(input.value) < 0 || Number(input.value) > Number(input.dataset.maxScale)));
    if (invalid) {
      window.alert(`La note doit être comprise entre 0 et ${invalid.dataset.maxScale}.`);
      invalid.focus();
      return;
    }
    const entries = inputs.filter(input => input.value !== '').map(input => ({
      studentId: input.dataset.student,
      subjectId: input.dataset.subject,
      value: Number(input.value),
      existing: dirEvalNoteFor(input.dataset.student, input.dataset.subject)
    })).filter(entry => {
      const oldValue = entry.existing?.note ?? entry.existing?.valeur ?? entry.existing?.score;
      if (oldValue == null) return true;
      return gradeValueToken(oldValue) !== gradeValueToken(entry.value);
    });
    if (!entries.length) {
      showToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }
    const sample = dirEvalNotes[0] || {};
    const studentKey = sample.student_id !== undefined && sample.eleve_id === undefined ? 'student_id' : 'eleve_id';
    const subjectKey = sample.subject_id !== undefined && sample.matiere_id === undefined ? 'subject_id' : 'matiere_id';
    const noteKey = sample.valeur !== undefined && sample.note === undefined ? 'valeur' : 'note';
    const makeNoteId = () => {
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
      } catch (_) {}
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
        const random = (Math.random() * 16) | 0;
        const value = char === 'x' ? random : ((random & 0x3) | 0x8);
        return value.toString(16);
      });
    };
    const makePayload = entry => {
      const entryNoteKey = entry.existing
        ? (entry.existing.note !== undefined ? 'note' : (entry.existing.valeur !== undefined ? 'valeur' : noteKey))
        : noteKey;
      const payload = {
        id: entry.existing?.id || makeNoteId(),
        classe_id: dirEvalClass.id,
        trimestre: dirEvalTerm,
        [studentKey]: entry.studentId,
        [subjectKey]: entry.subjectId,
        [entryNoteKey]: entry.value
      };
      if (sample.class_id !== undefined && sample.classe_id === undefined) {
        payload.class_id = dirEvalClass.id;
        delete payload.classe_id;
      }
      if (sample.student_id !== undefined && sample.eleve_id !== undefined) payload.student_id = entry.studentId;
      if (sample.subject_id !== undefined && sample.matiere_id !== undefined) payload.subject_id = entry.subjectId;
      if (sample.recorded_by !== undefined && state.user?.id) payload.recorded_by = state.user.id;
      if (sample.teacher_id !== undefined && state.user?.id) payload.teacher_id = state.user.id;
      if (sample.created_by !== undefined && state.user?.id) payload.created_by = state.user.id;
      if (sample.updated_at !== undefined) payload.updated_at = new Date().toISOString();
      return payload;
    };
    try {
      // Un seul upsert groupé, uniquement avec les notes nouvelles ou modifiées.
      const rows = entries.map(makePayload);
      const result = await upsertInChunks(supabase, 'notes', rows, 'id', {
        chunkSize: Math.max(rows.length, 1)
      });
      if (!result.ok) throw result.error || new Error('Enregistrement impossible.');
    } catch (batchError) {
      // Repli ligne par ligne si le schéma de la table diffère (base ancienne).
      try {
        for (const entry of entries) {
          const payload = makePayload(entry);
          let result;
          if (entry.existing?.id) {
            const existingNoteKey = entry.existing.note !== undefined ? 'note' : (entry.existing.valeur !== undefined ? 'valeur' : noteKey);
            result = await supabase.from('notes').update({ [existingNoteKey]: entry.value }).eq('id', entry.existing.id);
          } else {
            result = await supabase.from('notes').insert(payload);
          }
          if (result.error) throw result.error;
        }
      } catch (error) {
        await loadDirEvaluationClass(dirEvalClassId);
        window.alert(`Échec de l'enregistrement des notes : ${error.message || error}`);
        return;
      }
    }
    invalidateTable('notes');
    // Les notes de cette matière sont enregistrées : on les retire du brouillon
    // local (les autres matières non enregistrées restent protégées).
    pruneDirEvalDraft(entries);
    await loadDirEvaluationClass(dirEvalClassId);
    showToast(`✅ ${entries.length} note(s) enregistrée(s), 0 échec`);
  }

  async function openDirEvalCahier(exportExcel = false, ranked = false) {
    if (!dirEvalClass) return;
    const notes = overlayGradeValues(dirEvalNotes, dirEvalPendingUpdates(), dirEvalTerm, dirEvalClass.id);
    const doc = createCahierNotesDocument({
      cls: dirEvalClass,
      term: dirEvalTerm,
      schoolYear: dirEvalClass.year || state.activeSchoolYear || '',
      schoolName: (state.schools || []).find(school => String(school.id) === String(dirEvalClass.school_id))?.name || stampSchoolName,
      subjects: dirEvalSubjects,
      students: dirEvalStudents,
      notes,
      teacherLabel: dirEvalTeacherNames.join(' / ') || '—'
    });
    if (!exportExcel) {
      openPreview({
        title: `${ranked ? 'Cahier des notes classé' : 'Cahier des notes'} — ${formatClassName(dirEvalClass)} — ${doc.termLabel}`,
        html: renderCahierNotesHTML(doc, { ranked }),
        onPrint: printPage,
        onCSV: () => openDirEvalCahier(true, ranked),
        pdfFilename: `${ranked ? 'cahier_notes_classe' : 'cahier_notes'}_${formatClassName(dirEvalClass)}_T${dirEvalTerm}.pdf`.replace(/\s+/g, '_')
      });
      return;
    }
    const rows = [
      ['École', doc.schoolName, '', 'Classe', formatClassName(doc.cls)],
      ['Trimestre', doc.termLabel, '', 'Titulaire(s)', doc.teacherLabel],
      [],
      ['N°', 'Nom et Prénom(s)', 'Sexe', ...doc.subjects.map(subject => `${subject.name} (/${subject.max})`), 'Total', 'Moyenne /10', 'Rang']
    ];
    cahierNotesDisplayRows(doc, { ranked }).forEach(row => rows.push([
      row.index, row.s.full_name || '', row.isGirl ? 'F' : 'M',
      ...row.values.map(value => value.raw == null ? '' : value.raw),
      row.abandon ? 0 : (row.sumPoints == null ? '' : row.sumPoints),
      row.abandon ? 0 : (row.moyenne == null ? '' : row.moyenne),
      row.abandon ? 'A' : (doc.ranks.get(String(row.s.id)) || '')
    ]));
    const suffix = ranked ? '_classement' : '';
    downloadXLSX(`cahier_notes${suffix}_${formatClassName(dirEvalClass)}_T${dirEvalTerm}.xlsx`.replace(/\s+/g, '_'), [{ name: ranked ? 'Cahier classé' : 'Cahier des notes', rows }]);
  }

  async function openDirEvalBulletins() {
    if (!dirEvalClass) return;
    const school = (state.schools || []).find(item => String(item.id) === String(dirEvalClass.school_id));
    let directorContext, classTeacherProfiles;
    try {
      [directorContext, classTeacherProfiles] = await Promise.all([
        directorStampContext(supabase, { schoolId: dirEvalClass.school_id || '', schoolName: school?.name || stampSchoolName }),
        fetchClassTeacherProfiles(supabase, dirEvalClass.id, dirEvalClass)
      ]);
    } catch (error) {
      window.alert(`Impossible de préparer les bulletins : ${error.message || error}`);
      return;
    }
    if (classTeacherProfiles.error) {
      window.alert(`Impossible de charger les titulaires : ${classTeacherProfiles.error.message || classTeacherProfiles.error}`);
      return;
    }
    const teacherSigners = (classTeacherProfiles.data || []).map(link => link.profiles).filter(Boolean);
    const notes = overlayGradeValues(dirEvalNotes, dirEvalPendingUpdates(), dirEvalTerm, dirEvalClass.id);
    openPreview({
      title: `Bulletins trimestriels — ${formatClassName(dirEvalClass)} — T${dirEvalTerm}`,
      html: renderBulletinsHTML({
        students: dirEvalStudents,
        subjects: dirEvalSubjects,
        notes,
        term: dirEvalTerm,
        className: formatClassName(dirEvalClass),
        schoolName: school?.name || stampSchoolName,
        teacherName: dirEvalTeacherNames.join(', '),
        teacherSigners,
        directorName: directorContext.profile?.full_name || '',
        directorSignatureUrl: directorContext.signatureUrl || '',
        directorStampHTML: directorContext.stampHTML || ''
      }),
      pdfFilename: `bulletins_trimestriels_${formatClassName(dirEvalClass)}_T${dirEvalTerm}.pdf`.replace(/\s+/g, '_'),
      onCSV: () => downloadXLSX(
        `bulletins_trimestriels_${formatClassName(dirEvalClass)}_T${dirEvalTerm}.xlsx`.replace(/\s+/g, '_'),
        [{ name: 'Bulletins T' + dirEvalTerm, rows: bulletinTrimestreCSVRows({ students: dirEvalStudents, subjects: dirEvalSubjects, notes, term: dirEvalTerm, className: formatClassName(dirEvalClass), schoolName: school?.name || stampSchoolName }) }]
      )
    });
  }

  async function renderBulletinsDir() {
    const sel = viewContainer.querySelector('#dirBulletinClass');
    const prevClass = sel ? sel.value : '';
    const termSel = viewContainer.querySelector('#dirBulletinTerm');
    const prevTerm = termSel ? termSel.value : '1';
    const classes = await swrQuery(cacheKey('classes', { sheet: 'dir_bulletins_shell', school_id: schoolId() }), () => getClasses(), (data, meta) => {
      if (activeView !== 'bulletins') return;
      const list = data || [];
      viewContainer.innerHTML = `
      <div class="card">
        <h3>Bulletins trimestriels</h3>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:240px">
            <label>Classe</label>
            <select id="dirBulletinClass">
              <option value="">-- Choisir une classe --</option>
              ${list.map(c => `<option value="${esc(c.id)}" ${prevClass === c.id ? 'selected' : ''}>${esc(formatClassName(c))}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:150px">
            <label>Trimestre</label>
            <select id="dirBulletinTerm">
              <option value="1" ${prevTerm === '1' ? 'selected' : ''}>Trimestre 1</option>
              <option value="2" ${prevTerm === '2' ? 'selected' : ''}>Trimestre 2</option>
              <option value="3" ${prevTerm === '3' ? 'selected' : ''}>Trimestre 3</option>
            </select>
          </div>
          <button class="btn" id="dirBulletinPdfBtn" style="margin-bottom:2px">📄 Exporter en PDF</button>
          <button class="btn secondary" data-action="share-pdf" style="margin-bottom:2px">📤 Partager le PDF</button>
          <button class="btn secondary" id="dirBulletinXlsxBtn" style="margin-bottom:2px">📥 Exporter en Excel</button>
        </div>
        <div id="dirBulletinSheets" style="margin-top:12px">
          <p style="color:#64748b">Sélectionnez une classe pour générer les bulletins.</p>
        </div>
      </div>
    `;
      const cs = viewContainer.querySelector('#dirBulletinClass');
      const ts = viewContainer.querySelector('#dirBulletinTerm');
      if (cs) cs.addEventListener('change', () => renderDirBulletins(cs.value, ts ? ts.value : undefined));
      if (ts) ts.addEventListener('change', () => renderDirBulletins(cs ? cs.value : '', ts.value));
      wirePDFExportButton(
        viewContainer.querySelector('#dirBulletinPdfBtn'),
        () => viewContainer.querySelector('#dirBulletinSheets'),
        () => `bulletins_trimestriels_${(cs && cs.options[cs.selectedIndex]?.text) || 'classe'}_T${(ts && ts.value) || '1'}.pdf`.replace(/\s+/g, '_'),
        { orientation: 'landscape', format: 'a4', margin: 6 }
      );
    });
  }

  async function renderDirBulletins(classId, term) {
    const sel = viewContainer.querySelector('#dirBulletinClass');
    const tsel = viewContainer.querySelector('#dirBulletinTerm');
    const clsId = classId != null ? classId : (sel ? sel.value : '');
    const t = term != null ? parseInt(term, 10) : parseInt((tsel && tsel.value) || '1', 10);
    const sheetsEl = viewContainer.querySelector('#dirBulletinSheets');
    if (!sheetsEl) return;
    if (!clsId) { sheetsEl.innerHTML = '<p style="color:#64748b">Sélectionnez une classe pour générer les bulletins.</p>'; return; }
    const key = cacheKey('bulletin', { sheet: 'dir_bulletin', classId: clsId, term: t });
    await swrQuery(key, async () => {
      try {
        const classes = await getClasses();
        const cls = (classes || []).find(item => String(item.id) === String(clsId)) || null;
        if (!cls) return { cls: null };
        const [students, matieres, schoolRes, titulaireRes] = await Promise.all([
          getStudents(clsId),
          getMatieres(clsId),
          cls.school_id
            ? supabase.from('schools').select('name').eq('id', cls.school_id).single()
            : Promise.resolve({ data: null }),
          cls.titulaire_id
            ? supabase.from('profiles').select('id,full_name,signature_url').eq('id', cls.titulaire_id).single()
            : Promise.resolve({ data: null })
        ]);
        // Même helper que le Cahier de notes et la Fiche Synthèse.
        const notes = await loadClassNotes(supabase, clsId, students || []);
        const directorContext = await directorStampContext(supabase, {
          schoolId: cls.school_id || '',
          schoolName: schoolRes.data?.name || ''
        });
        return {
          cls,
          students: students || [],
          matieres: matieres || [],
          notes,
          school: schoolRes.data || null,
          titulaire: titulaireRes.data || null,
          directorContext
        };
      } catch (error) {
        return getCached(key) || { cls: null };
      }
    }, (data, meta) => {
      if ((activeView !== 'bulletins' || viewContainer.querySelector('#dirBulletinClass')?.value !== clsId || parseInt(viewContainer.querySelector('#dirBulletinTerm')?.value || '1', 10) !== t)) return;
      const target = viewContainer.querySelector('#dirBulletinSheets');
      if (!target) return;
      if (!data.cls) { target.innerHTML = ''; return; }
      const cls = data.cls;
      const list = sortStudents(data.students || []);
      // Uniquement les matières personnalisées de la classe (`public.matieres`).
      const subjects = (data.matieres || [])
        .filter(m => m && m.id)
        .map(m => ({
          id: m.id,
          name: m.nom ?? m.name ?? '',
          max: m.bareme ?? m.max ?? 10,
          coef: m.coefficient != null ? m.coefficient : 1
        }))
        .filter(subject => subject.name);
      const titulaire = data.titulaire || null;
      target.innerHTML = renderBulletinsHTML({
        students: list,
        subjects,
        notes: data.notes || [],
        term: t,
        className: formatClassName(cls),
        schoolName: (data.school && data.school.name) || '',
        teacherName: (titulaire && titulaire.full_name) || '',
        teacherSigners: titulaire ? [titulaire] : [],
        directorName: data.directorContext?.profile?.full_name || '',
        directorSignatureUrl: data.directorContext?.signatureUrl || '',
        directorStampHTML: data.directorContext?.stampHTML || ''
      });
      const xlsxBtn = viewContainer.querySelector('#dirBulletinXlsxBtn');
      if (xlsxBtn) {
        xlsxBtn.onclick = () => downloadXLSX(
          `bulletins_trimestriels_${formatClassName(cls)}_T${t}.xlsx`.replace(/\s+/g, '_'),
          [{ name: 'Bulletins T' + t, rows: bulletinTrimestreCSVRows({ students: list, subjects, notes: data.notes || [], term: t, className: formatClassName(cls), schoolName: (data.school && data.school.name) || '' }) }]
        );
      }
    });
  }

  function exportEffectifsCSV() {
    const rows = [['Classe', 'Garçons', 'Filles', 'Total']];
    effectifsRows.forEach(c => rows.push([c.name, c.boys, c.girls, c.total]));
    downloadCSV('effectifs_cebe.csv', rows);
  }

  async function renderDirClassSynoptique() {
    const sid = schoolId();
    if (!sid) {
      viewContainer.innerHTML = '<div class="empty">Aucune école assignée.</div>';
      return;
    }
    const term = dirClassSynTerm;
    try {
      const { schools: loadedSchools, classesData } = await loadSynoptiqueSchoolsData(supabase, [sid]);
      const schoolData = (loadedSchools || []).find(row => String(row.id) === String(sid)) || { id: sid, name: '' };
      const existing = filterExistingClasses(classesData || []);
      if (!existing.length) {
        viewContainer.innerHTML = '<div class="empty">Aucune classe existante dans cette école.</div>';
        return;
      }
      if (!existing.some(item => String(item.cls.id) === String(dirClassSynClassId))) {
        dirClassSynClassId = existing[0].cls.id;
      }
      const classRow = existing.find(item => String(item.cls.id) === String(dirClassSynClassId)) || existing[0];
      const scopedClasses = [classRow];
      const className = formatClassName(classRow.cls);
      const computed = computeTableauSynoptique({ schools: [schoolData], classesData: scopedClasses, term });
      const scopeKey = 'dir_classe';
      const commentScopeKey = `dir_classe_${classRow.cls.id}_T${term}_${state.activeSchoolYear || ''}`;
      const selected = loadSelectedDisciplines(scopeKey);
      const toList = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.data)) ? x.data : (x instanceof Set) ? Array.from(x) : (x && typeof x === 'object') ? Object.values(x) : [];
      const evaluatedSubjectNormIds = computeEvaluatedDisciplines(toList(scopedClasses), term);
      const renderArgs = {
        computed,
        activeSchoolYear: state.activeSchoolYear || '',
        isSingleSchool: true,
        schoolName: schoolData.name,
        className,
        signerTitle: "Le Directeur de l'École",
        signerName: directorSigners.length ? (actualProfile.full_name || '') : '',
        signerProfile: directorSigners.length ? actualProfile : null,
        stampHTML: directorStampSVG,
        evaluatedSubjectNormIds
      };
      viewContainer.innerHTML = `
        <div class="card">
          <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:190px">
              <label>École</label>
              <input type="text" value="${esc(schoolData.name || '')}" readonly>
            </div>
            <div class="form-group" style="margin:0;min-width:190px">
              <label for="dirClsSynClass">Classe</label>
              <select id="dirClsSynClass">
                ${existing.map(item => `<option value="${esc(item.cls.id)}" ${String(item.cls.id) === String(dirClassSynClassId) ? 'selected' : ''}>${esc(formatClassName(item.cls))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;min-width:170px">
              <label for="dirClsSynTerm">Trimestre</label>
              <select id="dirClsSynTerm">
                <option value="1"${term === 1 ? ' selected' : ''}>1er Trimestre</option>
                <option value="2"${term === 2 ? ' selected' : ''}>2e Trimestre</option>
                <option value="3"${term === 3 ? ' selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            <button type="button" class="btn" id="dirClsSynPreviewBtn">👁 Aperçu</button>
            <button type="button" class="btn secondary" id="dirClsSynPdfBtn">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" id="dirClsSynExcelBtn">📥 Exporter en Excel</button>
          </div>
          ${renderDisciplinesFilterBar(selected, evaluatedSubjectNormIds)}
        </div>
        <div id="dirClsSynSheet" style="margin-top:16px">${renderTableauSynoptiqueHTML({ ...renderArgs, selectedDisciplines: selected, comments: loadSynoptiqueComments(commentScopeKey), editable: true })}</div>
      `;
      wireSynoptiqueInteractiveControls({
        container: viewContainer,
        sheetSelector: '#dirClsSynSheet',
        scopeKey,
        commentScopeKey,
        getRenderArgs: () => renderArgs,
        pdfBtn: viewContainer.querySelector('#dirClsSynPdfBtn'),
        excelBtn: viewContainer.querySelector('#dirClsSynExcelBtn'),
        previewBtn: viewContainer.querySelector('#dirClsSynPreviewBtn'),
        filenameBase: `synoptique_classe_${String(className || 'classe').replace(/\s+/g, '_')}_T${term}`
      });
    } catch (error) {
      viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger le synoptique de la classe : ${esc(error.message || error)}</div>`;
    }
  }

  async function renderSchoolTermSynthesis() {
    const sid = schoolId();
    if (!sid) {
      viewContainer.innerHTML = '<div class="empty">Aucune école assignée.</div>';
      return;
    }
    const mode = activeView === 'fiche-synthese' ? 'class' : 'school';
    const term = schoolTerm;
    const requestedClassId = schoolTermClassId;
    const key = cacheKey('synthese', {
      sheet: 'dir_school_term', school_id: sid, term, mode, class_id: requestedClassId
    });
    await swrQuery(key, async () => {
      try {
        const schoolData = await loadSchoolTermData(supabase, sid);
        const { school, classesData } = schoolData;
        let selectedClassId = requestedClassId;
        if (!classesData.some(item => String(item.cls.id) === String(selectedClassId))) {
          selectedClassId = classesData.length ? classesData[0].cls.id : '';
        }
        const classData = mode === 'class'
          ? classesData.find(item => String(item.cls.id) === String(selectedClassId)) || null
          : null;
        let details = null;
        const loadDetails = async () => {
          if (!classData) return null;
          const classId = classData.cls.id;
          const [linksResult, conseil, paiResult, visaResult, directorContext] = await Promise.all([
            fetchClassTeacherProfiles(supabase, classId, classData.cls).catch(error => ({ error })),
            fetchSchoolConseilByClass(supabase, classData.cls.school_id || school.id).catch(() => ({})),
            loadPaiRecord(supabase, classId, term, {
              schoolId: classData.cls.school_id || school.id,
              schoolYear: classData.cls.year || classData.cls.annee_scolaire || state.activeSchoolYear || ''
            }).then(pai => ({ pai })).catch(error => ({ error })),
            supabase.from('registre_configs').select('visa_directeur').eq('classe_id', classId),
            directorStampContext(supabase, {
              schoolId: classData.cls.school_id || school.id,
              name: actualProfile?.role === 'directeur' ? actualProfile.full_name : '',
              schoolName: school.name || ''
            })
          ]);
          if (linksResult.error) return { error: `Impossible de charger les titulaires : ${linksResult.error.message || linksResult.error}` };
          if (paiResult.error) return { error: `Impossible de charger le PAI : ${paiResult.error.message || paiResult.error}` };
          if (visaResult.error) return { error: `Impossible de charger le visa : ${visaResult.error.message}` };
          let teacherSigners = (linksResult.data || []).map(link => link.profiles)
            .filter(person => person && person.full_name);
          if (!teacherSigners.length && classData.cls.titulaire_id) {
            const teacherResult = await supabase.from('profiles')
              .select('id,full_name,signature_url').eq('id', classData.cls.titulaire_id).maybeSingle();
            if (teacherResult.error) return { error: `Impossible de charger le titulaire : ${teacherResult.error.message}` };
            if (teacherResult.data) teacherSigners = [teacherResult.data];
          }
          const visaDirecteur = (visaResult.data || []).map(config => config.visa_directeur).find(Boolean) || '';
          const [effectifs, attendanceResult] = await Promise.all([
            loadEffectifs(supabase, classId, term, computeEffectifDefaults(classData.students, classData.notes, term)),
            fetchBilanAttendanceRate(supabase, {
              classId, schoolId: classData.cls.school_id || school.id,
              schoolYear: classData.cls.year || classData.cls.annee_scolaire || state.activeSchoolYear,
              cls: classData.cls, students: classData.students
            }).then(rate => ({ rate })).catch(() => ({ rate: null }))
          ]);
          return {
            teacherSigners,
            directorContext,
            conseilByClass: conseil || {},
            pai: paiResult.pai || null,
            visaDirecteur,
            classEffectifs: effectifs,
            attendanceRate: attendanceResult.rate != null ? attendanceResult.rate : null
          };
        };
        const [cebResult, classDetails] = await Promise.all([
          supabase.from('profiles').select('id,full_name,signature_url')
            .eq('role', 'chef_ceb').order('full_name').limit(1).maybeSingle(),
          loadDetails()
        ]);
        if (cebResult.error) {
          return getCached(key) || { error: `Impossible de charger la signature du Chef de la CEB : ${cebResult.error.message}` };
        }
        if (classDetails && classDetails.error) return getCached(key) || {
          school, classesData, selectedClassId, ceb: cebResult.data || null, details: classDetails
        };
        return {
          school,
          classesData,
          selectedClassId,
          ceb: cebResult.data || null,
          details: classDetails
        };
      } catch (error) {
        return getCached(key) || { error: `Impossible de charger les données de l'école : ${error.message || error}` };
      }
    }, async (data, meta) => {
      if (activeView !== 'school-synthese' && activeView !== 'fiche-synthese') return;
      if (data.error) {
        schoolTermExport = null;
        viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">${esc(data.error)}</div>`;
        return;
      }
      const { school, classesData, details } = data;
      const existingClassesData = filterExistingClasses(classesData);
      const teacherNamesByClass = mode === 'class'
        ? await fetchClassTeacherNames(supabase, existingClassesData.map(item => item.cls))
        : {};
      if (!existingClassesData.some(item => String(item.cls.id) === String(data.selectedClassId))) {
        data.selectedClassId = existingClassesData.length ? existingClassesData[0].cls.id : '';
      }
      schoolTermClassId = data.selectedClassId;
      const classData = mode === 'class'
        ? existingClassesData.find(item => String(item.cls.id) === String(schoolTermClassId)) || null
        : null;
      const cebSigners = data.ceb ? [data.ceb] : [];
      let summary = null;
      let synComputed = null;
      let classEffectifs = null;
const synScopeKey = 'dir';
      const synCommentKey = `dir_${sid}_T${term}_${state.activeSchoolYear || ''}`;
      // Déterminé à partir des classes/notes déjà chargées : aucune requête
      // supplémentaire, aucun Promise → plus de `forEach is not a function`.
      const toList = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.data)) ? x.data : (x instanceof Set) ? Array.from(x) : (x && typeof x === 'object') ? Object.values(x) : [];
      const evaluatedSubjectNormIds = computeEvaluatedDisciplines(toList(existingClassesData), term);

      let reportHTML = '<div class="empty">Aucune classe existante/ouverte pour cette école.</div>';
      if (mode === 'school') {
        synComputed = computeTableauSynoptique({ schools: [school], classesData: existingClassesData, term });
        reportHTML = renderTableauSynoptiqueHTML({
          computed: synComputed,
          selectedDisciplines: loadSelectedDisciplines(synScopeKey),
          comments: loadSynoptiqueComments(synCommentKey),
          activeSchoolYear: state.activeSchoolYear || '',
          isSingleSchool: true,
          schoolName: school.name,
          signerTitle: "Le Directeur de l'École",
          signerName: directorSigners.length ? (actualProfile.full_name || '') : '',
          signerProfile: directorSigners.length ? actualProfile : null,
          editable: true,
          evaluatedSubjectNormIds // new: pass evaluated subject normalised IDs
        });
      } else if (classData && details && !details.error) {
        const teacherSigners = details.teacherSigners || [];
        const directorContext = details.directorContext || {};
        const directorProfile = directorContext.profile
          || (actualProfile?.role === 'directeur' ? actualProfile : null);
        classEffectifs = details.classEffectifs;
        reportHTML = renderBilanTrimestrielHTML({
          schoolName: school.name,
          cls: classData.cls,
          students: classData.students,
          subjects: classData.subjects,
          notes: classData.notes,
          term,
          pai: details.pai,
          teacherNames: teacherSigners.map(person => person.full_name),
          teacherSigners,
          conseilByClass: details.conseilByClass || {},
          visaDirecteur: details.visaDirecteur,
          visaDirecteurSignatureUrl: directorContext.signatureUrl || signatureUrlForProfile(directorProfile),
          directorStampSVG: directorContext.stampHTML
            || (directorProfile ? stampHTMLForProfile({ ...directorProfile, role: 'directeur' }, school.name) : ''),
          directorName: directorProfile?.full_name || '',
          effectifs: classEffectifs,
          editable: false,
          activeSchoolYear: state.activeSchoolYear || '',
          attendanceRate: details.attendanceRate
        });
      } else if (details && details.error) {
        schoolTermExport = null;
        viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">${esc(details.error)}</div>`;
        return;
      }
      schoolTermExport = {
        mode, school, summary, synComputed, synScopeKey, synCommentKey, classData,
        effectifs: classEffectifs,
        directorName: mode === 'class'
          ? (details && details.directorProfile && details.directorProfile.full_name) || ''
          : (directorSigners.length ? (actualProfile.full_name || '') : '')
      };
      viewContainer.innerHTML = `
        <div class="card">
          <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            ${mode === 'school' ? `<div class="form-group" style="margin:0;min-width:190px">
              <label>École</label>
              <input type="text" value="${esc(school.name)}" readonly>
            </div>` : ''}
            ${mode === 'class' ? `<div class="form-group" style="margin:0;min-width:190px">
              <label for="schoolTermClass">Classe</label>
              <select id="schoolTermClass">
                ${existingClassesData.map(item => {
                  const teachers = teacherNamesByClass[String(item.cls.id)] || [];
                  const label = [formatClassName(item.cls), teachers.length ? teachers.join(', ') : 'Enseignant non assigné'].join(' — ');
                  return `<option value="${esc(item.cls.id)}" ${String(item.cls.id) === String(schoolTermClassId) ? 'selected' : ''}>${esc(label)}</option>`;
                }).join('') || '<option value="">Aucune classe ouverte</option>'}
              </select>
            </div>` : ''}
            <div class="form-group" style="margin:0;min-width:170px">
              <label for="schoolTerm">Trimestre</label>
              <select id="schoolTerm">
                <option value="1" ${term === 1 ? 'selected' : ''}>1er Trimestre</option>
                <option value="2" ${term === 2 ? 'selected' : ''}>2e Trimestre</option>
                <option value="3" ${term === 3 ? 'selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            ${mode === 'school' ? `
              <button type="button" class="btn" id="dirSynPreviewBtn">👁 Aperçu</button>
              <button type="button" class="btn" id="schoolTermPdf">📄 Exporter en PDF</button>
              <button type="button" class="btn secondary" id="dirSynExcelBtn">📥 Exporter en Excel</button>
            ` : `
              <button type="button" class="btn" data-action="school-term-preview">👁 Aperçu</button>
              <button type="button" class="btn" id="schoolTermPdf">📄 Exporter en PDF</button>
              <button type="button" class="btn secondary" data-action="school-term-excel">📥 Exporter en Excel</button>
            `}
          </div>
          ${mode === 'school' ? renderDisciplinesFilterBar(loadSelectedDisciplines(synScopeKey), evaluatedSubjectNormIds) : ''}
          ${mode === 'class' && classEffectifs ? renderEffectifsToolbarHTML({ effectifs: classEffectifs, term, pai: details && details.pai, subjects: classData && classData.subjects }) : ''}
        </div>
        ${mode === 'class' ? '<div class="fiche-synthese-preview">' : ''}
        <div id="schoolTermSheet" class="${mode === 'class' ? 'fiche-synthese-a4' : ''}" style="margin-top:16px">${reportHTML}${mode === 'class' ? `
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            #schoolTermSheet { display:flex !important; flex-direction:column !important; justify-content:space-between !important; min-height:277mm !important; margin:0 !important; }
            #schoolTermSheet .synthese-sheet { box-sizing:border-box !important; display:grid !important; grid-template-columns:minmax(0,45fr) minmax(0,55fr) !important; grid-template-areas:"header header" "title title" "summary subjects" "distribution subjects" "pai subjects" "difficulties difficulties" "signatures signatures" !important; grid-template-rows:auto auto auto auto auto auto auto !important; align-content:space-between !important; gap:1.5mm 2mm !important; width:190mm !important; max-width:190mm !important; min-height:277mm !important; padding:0 !important; font:9px Arial,sans-serif !important; line-height:1.15 !important; page-break-inside:avoid !important; break-inside:avoid !important; page-break-after:avoid !important; break-after:avoid !important; }
            #schoolTermSheet .synthese-sheet .synthese-header { grid-area:header !important; display:flex !important; position:relative !important; gap:4mm !important; padding-bottom:2mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-header > div { min-width:0 !important; font-size:10px !important; line-height:1.2 !important; }
            #schoolTermSheet .synthese-sheet .synthese-header strong { font-size:10px !important; line-height:1.2 !important; }
            #schoolTermSheet .synthese-sheet .synthese-class-heading { display:block !important; margin-top:1mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-title { grid-area:title !important; margin:1mm 0 2mm !important; font-size:12px !important; line-height:1.2 !important; }
            #schoolTermSheet .synthese-sheet .synthese-title strong { font-size:13px !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview { display:contents !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child { grid-area:summary !important; min-width:0 !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) { grid-area:subjects !important; grid-row:3 / span 3 !important; min-width:0 !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child { grid-template-columns:1fr 1fr !important; gap:1mm !important; margin-bottom:1mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child table { table-layout:fixed !important; font-size:9px !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child th,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child td { padding:1px 2px !important; font-size:9px !important; line-height:1.12 !important; }
            #schoolTermSheet .synthese-sheet .synthese-mini-table td { padding:1px 2px !important; font-size:9px !important; line-height:1.15 !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) > div:first-child { font-size:10px !important; line-height:1.2 !important; margin-bottom:1mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) table { table-layout:fixed !important; width:100% !important; max-width:100% !important; box-sizing:border-box !important; font-size:10.5px !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) th,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) td { padding:8px 1.5px !important; font-size:10.5px !important; line-height:1.12 !important; overflow-wrap:anywhere !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) th:first-child,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:nth-child(2) td:first-child { width:22% !important; }
            #schoolTermSheet .synthese-sheet > div:nth-of-type(4) { display:contents !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-distribution { grid-area:distribution !important; margin:0 !important; padding:1mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-distribution > div:first-child { font-size:8.5px !important; margin-bottom:1px !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-table { table-layout:fixed !important; font-size:7.5px !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-table td { padding:1px !important; font-size:7.5px !important; line-height:1.05 !important; white-space:nowrap !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-layout { grid-area:pai !important; display:flex !important; flex-direction:column !important; gap:1mm !important; width:100% !important; margin:0 !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child { box-sizing:border-box !important; width:100% !important; flex:none !important; padding:1mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel > div:first-child { font-size:8.5px !important; margin-bottom:1px !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel table { table-layout:fixed !important; font-size:8px !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel th,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td { padding:1px !important; font-size:8px !important; line-height:1.08 !important; overflow-wrap:anywhere !important; }
            #schoolTermSheet .synthese-sheet .synthese-difficulties { grid-area:difficulties !important; width:100% !important; margin:1mm 0 !important; font-size:9px !important; }
            #schoolTermSheet .synthese-sheet .synthese-difficulties textarea { height:10mm !important; min-height:10mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-signatures { grid-area:signatures !important; margin:1mm 0 0 !important; page-break-inside:avoid !important; break-inside:avoid !important; }
            #schoolTermSheet .synthese-sheet .synthese-signatures > div:first-child { font-size:10px !important; }
            #schoolTermSheet .synthese-sheet .synthese-signatures > div:nth-child(2) { grid-template-columns:repeat(auto-fit,minmax(22mm,1fr)) !important; gap:1mm !important; margin:1mm 0 2mm !important; font-size:8.5px !important; }
            #schoolTermSheet .synthese-sheet .synthese-teacher-signature { min-height:14mm !important; padding:1mm !important; page-break-inside:avoid !important; break-inside:avoid !important; }
            #schoolTermSheet .synthese-sheet .synthese-teacher-signature img { max-height:8mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-signatures > div:last-child { gap:8mm !important; }
            #schoolTermSheet .synthese-sheet .digital-signature-person { font-size:9.5px !important; }
            #schoolTermSheet .synthese-sheet .digital-signature-ink { min-height:8mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-director-signature .digital-signature-stamp,
            #schoolTermSheet .synthese-sheet .synthese-teacher-signature img { max-height:8mm !important; }
            #schoolTermSheet .synthese-sheet .director-stamp-inline .blue-circular-stamp { width:118px !important; height:118px !important; min-width:118px !important; min-height:118px !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child table,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel table,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child table { border:0 !important; background:transparent !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child td,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table td,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel th,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child th,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child td { border:0 !important; background:transparent !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child tbody tr:not(:first-child) td,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table tbody td,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child td { border-bottom:1px dotted #475569 !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead,
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead tr { display:block !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead th { display:none !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead th:first-child { display:block !important; text-align:left !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child tr { background:transparent !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type tbody tr { display:grid !important; grid-template-columns:1fr auto 1fr !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type tbody td { display:block !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type td:nth-child(3):before { content:"soit "; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:nth-of-type(2) td { text-align:left !important; }
            #schoolTermSheet .synthese-sheet .synthese-overview > div:first-child > table:nth-of-type(2) td:last-child { text-align:right !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel table { display:block !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel thead { display:none !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel tbody,
            #schoolTermSheet .synthese-sheet .synthese-pai-panel tbody tr { display:block !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td { display:flex !important; justify-content:space-between !important; gap:2mm !important; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td:nth-child(1):before { content:"Discipline"; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td:nth-child(2):before { content:"% de début"; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td:nth-child(3):before { content:"% du trimestre"; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td:nth-child(4):before { content:"Ecart"; }
            #schoolTermSheet .synthese-sheet .synthese-pai-panel td:nth-child(5):before { content:"Décision"; }
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child table,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child tbody,
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child tr { display:block !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child td { display:inline-block !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child td:first-child { width:70% !important; }
            #schoolTermSheet .synthese-sheet .synthese-average-layout > section:last-child td:last-child { width:30% !important; text-align:right !important; }
            #schoolTermSheet .synthese-sheet .synthese-signatures > div:nth-child(2) .synthese-teacher-signature { border:0 !important; border-bottom:1px dotted #475569 !important; }
            #schoolTermSheet .synthese-sheet tr { page-break-inside:avoid !important; break-inside:avoid !important; }
            @media print {
              #schoolTermSheet .synthese-sheet .synthese-header { height:55px !important; min-height:55px !important; max-height:55px !important; }
              #schoolTermSheet .synthese-sheet table.synthese-subject-table { table-layout:fixed !important; width:100% !important; }
              #schoolTermSheet .synthese-sheet table.synthese-subject-table th,
              #schoolTermSheet .synthese-sheet table.synthese-subject-table td { font-size:7.5px !important; line-height:1.1 !important; padding:1.5px 2px !important; }
              #schoolTermSheet .synthese-sheet .synthese-signatures { margin-top:6px !important; }
            }
            ${BILAN_FIXED_SHEET_CSS}
          </style>` : ''}</div>
        ${mode === 'class' ? '</div>' : ''}
      `;
      if (mode === 'class') {
        centerBilanClassHeading(viewContainer.querySelector('#schoolTermSheet'));
      }
      const sheet = viewContainer.querySelector('#schoolTermSheet');
      const orientation = 'portrait';
      const margin = 10;
      if (mode === 'school' && synComputed) {
        wireSynoptiqueInteractiveControls({
          container: viewContainer,
          sheetSelector: '#schoolTermSheet',
          scopeKey: synScopeKey,
          commentScopeKey: synCommentKey,
          getRenderArgs: () => ({
            computed: synComputed,
            activeSchoolYear: state.activeSchoolYear || '',
            isSingleSchool: true,
            schoolName: school.name,
            signerTitle: "Le Directeur de l'École",
            signerName: directorSigners.length ? (actualProfile.full_name || '') : '',
            signerProfile: directorSigners.length ? actualProfile : null,
            stampHTML: directorStampSVG,
            evaluatedSubjectNormIds
          }),
          pdfBtn: viewContainer.querySelector('#schoolTermPdf'),
          excelBtn: viewContainer.querySelector('#dirSynExcelBtn'),
          previewBtn: viewContainer.querySelector('#dirSynPreviewBtn'),
          filenameBase: `tableau_synoptique_${String(school.name || 'ecole').replace(/\s+/g, '_')}_T${term}`
        });
      } else {
        if (mode === 'class') {
          wirePDFExportButton(
            viewContainer.querySelector('#schoolTermPdf'),
            sheet,
            `fiche_synthese_T${term}.pdf`,
            { orientation: 'portrait', format: 'a4', margin: 5 }
          );
        } else {
          wirePDFExportButton(
            viewContainer.querySelector('#schoolTermPdf'),
            sheet,
            `synthese_ecole_${term}_directeur.pdf`,
            { orientation, format: 'a4', margin }
          );
        }
      }
      if (mode === 'class' && classEffectifs && classData) {
        const getSubjectRows = () => {
          const numbers = computeBilanNumbers({
            students: classData.students, subjects: classData.subjects,
            notes: classData.notes, term, effectifs: {}
          });
          return numbers && numbers.subjectRows ? numbers.subjectRows : [];
        };
        wireEffectifsInputs({
          container: viewContainer,
          classId: classData.cls.id,
          term,
          effectifs: classEffectifs,
          supabase,
          getNumbers: values => computeBilanNumbers({
            students: classData.students, subjects: classData.subjects,
            notes: classData.notes, term, effectifs: values
          }),
          onSaved: () => renderSchoolTermSynthesis(),
          getSubjectRows
        });
      }
    });
  }

  function exportSchoolTermCSV() {
    if (!schoolTermExport) return;
    if (schoolTermExport.mode === 'school' && schoolTermExport.synComputed) {
      exportTableauSynoptiqueXLSX({
        computed: schoolTermExport.synComputed,
        selectedDisciplines: loadSelectedDisciplines(schoolTermExport.synScopeKey || 'dir'),
        comments: loadSynoptiqueComments(schoolTermExport.synCommentKey || 'default'),
        activeSchoolYear: state.activeSchoolYear || '',
        isSingleSchool: true,
        schoolName: schoolTermExport.school.name,
        signerTitle: "Le Directeur de l'École",
        filename: `tableau_synoptique_${String(schoolTermExport.school.name || 'ecole').replace(/\s+/g, '_')}_T${schoolTerm}.xlsx`
      });
      return;
    }
    const classData = schoolTermExport.classData;
    if (!classData) return;
    const effectifs = schoolTermExport.effectifs;
    // Toutes les matières de la classe sont exportées, même celles sans note.
    const subjectRows = computeSubjectRows(classData.students, classData.subjects, classData.notes, schoolTerm, effectifs);
    const rows = [
      ['École', schoolTermExport.school.name],
      ['Classe', formatClassName(classData.cls)],
      ['Trimestre', schoolTerm],
      ['Effectif début année (G/F/Total)', effectifs ? effectifs.debutGarcons : '', effectifs ? effectifs.debutFilles : '', effectifs ? effectifs.debutGarcons + effectifs.debutFilles : ''],
      ['Effectif composé (G/F/Total)', effectifs ? effectifs.composeGarcons : '', effectifs ? effectifs.composeFilles : '', effectifs ? effectifs.composeGarcons + effectifs.composeFilles : ''],
      [],
      ['Discipline', 'Garçons', '% Garçons', 'Filles', '% Filles', 'Total', '% Total']
    ];
    subjectRows.forEach(subject => rows.push([
      subject.name, subject.bPass, formatPct(subject.pctG), subject.gPass, formatPct(subject.pctF), subject.tPass, formatPct(subject.pctT)
    ]));
    downloadXLSX(`fiche_synthese_${schoolTermClassId}_T${schoolTerm}.xlsx`, [
      { name: 'Fiche synthese', rows }
    ]);
  }

  async function renderEcole() {
    let sid = schoolId();
    if (!sid) sid = await ensureSchoolId();
    if (!sid) {
      viewContainer.innerHTML = '<div class="card" role="alert">Aucune école assignée. Reconnectez-vous avec le compte Directeur.</div>';
      return;
    }
    const key = cacheKey('profiles', { sheet: 'dir_ecole', school_id: sid, v: 2 });
    await swrQuery(key, async () => {
      const [schoolSettled, classesSettled, titulairesSettled, studentsSettled] = await Promise.allSettled([
        supabase.from('schools').select('*').eq('id', sid).maybeSingle(),
        getClasses(),
        getTitulaires(),
        selectStudentsWithSignature(supabase, q => q.eq('school_id', sid).order('full_name'))
      ]);
      const schoolResult = schoolSettled.status === 'fulfilled' ? schoolSettled.value : { data: null, error: schoolSettled.reason };
      const studentsResult = studentsSettled.status === 'fulfilled' ? studentsSettled.value : { data: [], error: studentsSettled.reason };
      const classes = classesSettled.status === 'fulfilled' ? (classesSettled.value || []) : [];
      let titulaires = titulairesSettled.status === 'fulfilled' ? (titulairesSettled.value || []) : [];
      let students = studentsResult.error ? [] : (studentsResult.data || []);

      // Repli lecture seule : les titulaires peuvent aussi être rattachés via class_teachers.
      if (!titulaires.length) {
        try {
          const conseil = await fetchSchoolConseilByClass(supabase, sid);
          const unique = new Map();
          Object.values(conseil || {}).forEach(people => {
            (people || []).forEach(person => {
              if (person?.id) unique.set(String(person.id), person);
            });
          });
          titulaires = Array.from(unique.values());
        } catch (_) { /* garde la liste vide sans bloquer l'écran */ }
      }
      // Repli lecture seule si la colonne school_id n'est pas exposée sur students.
      if (!students.length && classes.length) {
        try {
          const classIds = classes.map(c => c.id).filter(Boolean);
          const fallback = await selectStudentsWithSignature(supabase, q => q.in('class_id', classIds));
          if (!fallback.error) students = fallback.data || [];
        } catch (_) { /* garde les effectifs à zéro sans bloquer l'écran */ }
      }
      const errors = [schoolResult.error, studentsResult.error]
        .filter(Boolean).map(error => error?.message || String(error));
      return {
        school: schoolResult.data || null,
        classes,
        titulaires,
        students,
        error: errors.join(' · ')
      };
    }, (data, meta) => {
      if (activeView !== 'ecole') return;
      directorOwnClass = (data.classes || []).find(c => String(c.id) === String(actualProfile.class_id || actualProfile.classe_id)) || directorOwnClass;
      updateDirectorExamBlancNav(directorOwnClass);
      const school = data.school;
      const classes = data.classes || [];
      const titulaires = data.titulaires || [];
      const studentList = sortStudents(data.students || []);
      const activeStudents = studentList.filter(isActiveStudent);
      const boys = activeStudents.filter(s => s.gender === 'M').length;
      const girls = activeStudents.filter(s => s.gender === 'F').length;

      const tituName = {};
      titulaires.forEach(t => { tituName[t.id] = t.full_name; });
      const className = {};
      classes.forEach(c => { className[c.id] = formatClassName(c); });
      const perClass = {};
      studentList.forEach(s => { perClass[s.class_id] = (perClass[s.class_id] || 0) + 1; });

      viewContainer.innerHTML = `
      <div class="card">
        <h3>${esc((school && school.name) || 'École')}</h3>
        <p>CEB : ${esc((school && school.ceb) || 'BAGRÉ')}</p>
        ${kpiCardsHTML([
          { icon: '👥', label: 'Effectif actif', value: activeStudents.length, tone: 'green', color: '#15803d' },
          { icon: '👦', label: 'Garçons', value: boys, tone: 'sky', color: '#0f172a' },
          { icon: '👧', label: 'Filles', value: girls, tone: 'green', color: '#dc2626' }
        ])}
        ${roleHomeGridHTML([
          { view: 'classes', icon: '📚', label: 'Toutes les classes', hint: `${classes.length} classe(s)` },
          { view: 'fiche-synthese', icon: '📋', label: 'Fiche Synthèse', hint: 'Par classe' },
          { view: 'registre', icon: '📅', label: "Registre d'appel", hint: 'Arrêt mensuel' },
          { view: 'class-synthese', icon: '📊', label: 'Synoptique de la classe', hint: 'Par classe' },
          { view: 'school-synthese', icon: '📊', label: "Synoptique de l'école", hint: 'École entière' },
          { view: 'bulletins', icon: '📄', label: 'Bulletins', hint: 'Toutes classes' },
          { view: 'proposition', icon: '🎓', label: "Proposition fin d'année", hint: 'Conseil' }
        ])}
        ${data.error ? `<p style="color:#b91c1c;margin:8px 0 0">${esc(data.error)}</p>` : ''}
      </div>

      <div class="card" style="margin-top:16px">
        <h3>Titulaires de l'école (${(titulaires || []).length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Nom et Prénom</th><th>Sexe</th><th>Classe</th><th>Contact WhatsApp</th></tr></thead>
            <tbody>
              ${(titulaires || []).map((t, i) => {
                const cls = classes.find(c => c.titulaire_id === t.id);
                const phone = (t.whatsapp_phone || '').replace('+', '');
                return `
                  <tr>
                    <td>${i + 1}</td>
                    <td><strong>${esc(t.full_name)}</strong>${t.role === 'directeur' ? ` <span style="color:#1d4ed8;font-weight:700">— Directeur${t.classe_tenue && t.classe_tenue !== 'Aucune' ? ' (Titulaire ' + esc(t.classe_tenue) + ')' : ''}</span>` : ''}</td>
                    <td>${t.gender === 'M' ? 'Homme' : (t.gender === 'F' ? 'Femme' : '—')}</td>
                    <td>${cls ? esc(formatClassName(cls)) : '—'}</td>
                    <td>${phone ? `<a href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener">${esc(t.whatsapp_phone)}</a>` : '—'}</td>
                  </tr>
                `;
              }).join('') || '<tr><td colspan="5">Aucun titulaire</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <h3>Classes de l'école (${classes.length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Classe</th><th>Titulaire</th><th>Effectif</th></tr></thead>
            <tbody>
              ${classes.map((c, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${esc(formatClassName(c))}</strong></td>
                  <td>${c.titulaire_id ? esc(tituName[c.titulaire_id] || '—') : '—'}</td>
                  <td><strong>${perClass[c.id] || 0}</strong></td>
                </tr>
              `).join('') || '<tr><td colspan="5">Aucune classe</td></tr>'}
              <tr style="background:#f8fafc;font-weight:700">
                <td></td><td colspan="2">Total élèves</td><td>${studentList.length}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <h3>Liste complète des élèves (${studentList.length})</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Nom et Prénom</th><th>Sexe</th><th>Classe</th><th>Statut</th></tr></thead>
            <tbody>
              ${studentList.map((s, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td>${s.gender === 'F' ? `<strong style="color:#dc2626">${esc(s.full_name)}</strong>` : `<strong>${esc(s.full_name)}</strong>`}</td>
                  <td>${s.gender === 'M' ? 'M' : `<span style="color:#dc2626">F</span>`}</td>
                  <td>${esc(className[s.class_id] || '—')}</td>
                  <td>${esc(studentStatusLabel(s))}</td>
                </tr>
              `).join('') || '<tr><td colspan="5">Aucun élève</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    }, { force: true });
  }

  async function renderClasses() {
    const sid = schoolId();
    const key = cacheKey('students', { sheet: 'dir_classes', school_id: sid });
    await swrQuery(key, async () => {
      try {
        const classes = await getClasses();
        const stats = (await getClassStats(classes)).stats;
        const { data: classProfiles } = await supabase
          .from('profiles')
          .select('id,full_name,class_id,classe_tenue,division_classe,role')
          .eq('school_id', sid)
          .order('full_name');
        return { stats, classProfiles: classProfiles || [] };
      } catch (error) {
        return getCached(key) || { stats: [], classProfiles: [] };
      }
    }, (data, meta) => {
      if (activeView !== 'classes') return;
      const stats = data.stats || [];
      const teachersByClass = {};
      (data.classProfiles || []).forEach(profile => {
        if (!profile.class_id) return;
        const key = String(profile.class_id);
        if (!teachersByClass[key]) teachersByClass[key] = [];
        const label = profile.full_name || profile.identifiant || profile.id;
        if (!teachersByClass[key].includes(label)) teachersByClass[key].push(label);
      });
      const teacherIdsByClass = {};
      (data.classProfiles || []).forEach(profile => {
        if (!profile.class_id) return;
        const key = String(profile.class_id);
        if (!teacherIdsByClass[key]) teacherIdsByClass[key] = [];
        if (!teacherIdsByClass[key].includes(profile.id)) teacherIdsByClass[key].push(profile.id);
      });

      viewContainer.innerHTML = `
      <div class="card">
        <h3>Toutes les classes de l'école</h3>
        <p style="color:#475569">Libérez le titulaire d'une classe pour rattacher un enseignant muté ou remplaçant. Ses signatures passées restent intactes. Ajoutez aussi un élève nouveau ou transféré dans n'importe quelle classe.</p>
        <p id="dirClassStatus" role="status" aria-live="polite" style="font-weight:700"></p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Classe</th><th>Titulaires</th><th>Année</th><th>Garçons</th><th>Filles</th><th>Total</th><th>Actions</th></tr></thead>
            <tbody>
              ${stats.map((c, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${esc(formatClassName(c.cls))}</strong></td>
                  <td>${esc((teachersByClass[String(c.cls.id)] || []).join(' / ') || '—')}</td>
                  <td>${esc(c.cls.year || '')}</td>
                  <td>${c.boys}</td>
                  <td>${c.girls}</td>
                  <td><strong>${c.total}</strong></td>
                  <td>
                    <div style="display:flex;flex-direction:column;gap:6px;min-width:190px">
                      <button type="button" class="btn secondary" data-action="dir-release-teacher" data-class-id="${esc(c.cls.id)}" data-class-name="${esc(formatClassName(c.cls))}" data-teacher-ids="${esc((teacherIdsByClass[String(c.cls.id)] || []).join(','))}">🔄 Libérer / Remplacer le titulaire</button>
                      <button type="button" class="btn" data-action="dir-add-student" data-class-id="${esc(c.cls.id)}" data-class-name="${esc(formatClassName(c.cls))}">➕ Nouvel élève / Transféré</button>
                    </div>
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="8">Aucune classe</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

      viewContainer.querySelectorAll('[data-action="dir-release-teacher"]').forEach(button => {
        button.addEventListener('click', async () => {
          const classId = button.dataset.classId;
          const className = button.dataset.className || 'cette classe';
          const teacherIds = String(button.dataset.teacherIds || '').split(',').filter(Boolean);
          if (!window.confirm(`Libérer le titulaire de ${className} ?\n\nLe compte enseignant est détaché de la classe. Ses signatures passées et les archives des années précédentes sont conservées. Un nouveau titulaire pourra être rattaché.`)) return;
          button.disabled = true;
          button.textContent = '🔄 Libération…';
          const statusEl = viewContainer.querySelector('#dirClassStatus');
          try {
            const ids = new Set(teacherIds);
            try {
              const { data: links } = await supabase.from('class_teachers').select('teacher_id').eq('class_id', classId);
              (links || []).forEach(link => { if (link.teacher_id) ids.add(link.teacher_id); });
            } catch (_) { /* table optionnelle */ }
            for (const teacherId of ids) {
              await supabase.from('class_teachers').delete().eq('class_id', classId).eq('teacher_id', teacherId);
              await supabase.from('profiles').update({ class_id: null, classe_id: null, classe_nom: null }).eq('id', teacherId).eq('class_id', classId);
              await supabase.from('profiles').update({ class_id: null, classe_id: null, classe_nom: null }).eq('id', teacherId).eq('classe_id', classId);
            }
            await supabase.from('class_teachers').delete().eq('class_id', classId);
            await supabase.from('classes').update({ titulaire_id: null }).eq('id', classId);
            invalidateTable('classes'); invalidateTable('profiles'); invalidateTable('class_teachers');
            if (statusEl) { statusEl.textContent = `🔄 ${className} : titulaire libéré. Un nouveau titulaire peut être rattaché.`; statusEl.style.color = '#15803d'; }
            await renderSubView('classes');
          } catch (error) {
            button.disabled = false;
            button.textContent = '🔄 Libérer / Remplacer le titulaire';
            if (statusEl) { statusEl.textContent = `Échec de la libération : ${error?.message || error}`; statusEl.style.color = '#b91c1c'; }
          }
        });
      });

      viewContainer.querySelectorAll('[data-action="dir-add-student"]').forEach(button => {
        button.addEventListener('click', () => openDirStudentDialog(button.dataset.classId, button.dataset.className));
      });
    });
  }

  function openDirStudentDialog(classId, className) {
    const existing = document.getElementById('dirStudentModalOverlay');
    if (existing) existing.remove();
    const isCM2 = isCM2Text(className);
    const overlay = document.createElement('div');
    overlay.id = 'dirStudentModalOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:12000;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px';
    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-label="Ajouter un élève" style="background:#fff;border-radius:16px;padding:20px;max-width:460px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.25)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <h3 style="margin:0">➕ Élève — ${esc(className || '')}</h3>
          <button type="button" class="btn secondary" data-close style="padding:4px 10px">✕</button>
        </div>
        <p style="color:#475569">Ajoutez un élève nouveau ou transféré dans cette classe.</p>
        <div class="form-group"><label>Nom</label><input id="dirStuNom" required></div>
        <div class="form-group"><label>Prénom</label><input id="dirStuPrenom" required></div>
        <div class="form-group"><label>Sexe</label><select id="dirStuGender"><option value="M">M</option><option value="F">F</option></select></div>
        <div class="form-group"><label>Statut</label><select id="dirStuStatus"><option value="N">N — Nouveau</option><option value="Transféré">Transféré</option><option value="R">R — Redoublant</option></select></div>
        ${isCM2 ? `
          ${studentPhotoFieldHTML({ photoUrl: '', inputId: 'dirStuPhotoUrl', buttonId: 'dirStuPhotoBtn', previewId: 'dirStuPhotoPreview', gridColumn: '1' })}
          <div class="form-group"><label>Lieu de naissance (facultatif)</label><input id="dirStuLieu" placeholder="Ex: Bagré"></div>
          <div class="form-group"><label>N° PV (facultatif)</label><input id="dirStuPv" placeholder="Ex: PV-2026-042"></div>
          <div class="form-group"><label>Personne à prévenir — Nom</label><input id="dirStuPrevenirNom" placeholder="Ex: Mme KOUASSI"></div>
          <div class="form-group"><label>Personne à prévenir — Téléphone</label><input id="dirStuPrevenirTel" placeholder="Ex: 06 12 34 56 78"></div>
          <div class="form-group"><label>Contact personne à prévenir (facultatif)</label><input id="dirStuContact" placeholder="Ex: Mme KOUASSI — 06 12 34 56 78"></div>` : ''}
        <p id="dirStuStatusMsg" role="status" aria-live="polite" style="font-weight:700"></p>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="btn secondary" data-close>Annuler</button>
          <button type="button" class="btn" id="dirStuSubmit">💾 Enregistrer</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', close));
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    if (isCM2) setupStudentPhotoField(overlay, {
      inputId: 'dirStuPhotoUrl', buttonId: 'dirStuPhotoBtn', previewId: 'dirStuPhotoPreview'
    });
    overlay.querySelector('#dirStuSubmit').addEventListener('click', async event => {
      const nom = (overlay.querySelector('#dirStuNom').value || '').trim();
      const prenom = (overlay.querySelector('#dirStuPrenom').value || '').trim();
      const msg = overlay.querySelector('#dirStuStatusMsg');
      if (!nom || !prenom) { msg.textContent = 'Le nom et le prénom sont requis.'; msg.style.color = '#b91c1c'; return; }
      const year = state.activeSchoolYear || '';
      if (isSchoolYearLocked(year)) { msg.textContent = `🔒 L’année ${year} est verrouillée : ajout impossible.`; msg.style.color = '#b91c1c'; return; }
      const gender = overlay.querySelector('#dirStuGender').value || 'M';
      const statusChoice = overlay.querySelector('#dirStuStatus').value || 'N';
      const statut = statusChoice === 'R' ? 'R' : (statusChoice === 'Transféré' ? 'Transféré' : 'N');
      const status = statusChoice === 'R' ? 'Redoublant' : (statusChoice === 'Transféré' ? 'Transféré' : 'Nouveau');
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = 'Enregistrement…';
      const payload = { class_id: classId, classe_id: classId, nom, prenom, full_name: `${nom} ${prenom}`, genre: gender, sexe: gender, gender, statut, status };
      if (isCM2) {
        payload.photo_url = (overlay.querySelector('#dirStuPhotoUrl')?.value || '').trim() || null;
        payload.lieu_naissance = (overlay.querySelector('#dirStuLieu')?.value || '').trim() || null;
        payload.numero_pv = (overlay.querySelector('#dirStuPv')?.value || '').trim() || null;
        payload.contact_urgence = (overlay.querySelector('#dirStuContact')?.value || '').trim() || null;
        payload.personne_prevenir_nom = (overlay.querySelector('#dirStuPrevenirNom')?.value || '').trim() || null;
        payload.personne_prevenir_tel = (overlay.querySelector('#dirStuPrevenirTel')?.value || '').trim() || null;
      }
      let { error } = await supabase.from('students').insert(payload);
      if (error) ({ error } = await supabase.from('students').insert({ class_id: classId, nom, prenom, full_name: `${nom} ${prenom}`, gender, statut, status }));
      if (error) {
        button.disabled = false;
        button.textContent = '💾 Enregistrer';
        msg.textContent = `Échec : ${error.message}`;
        msg.style.color = '#b91c1c';
        return;
      }
      invalidateTable('students'); invalidateTable('classes');
      close();
      showToast(`✅ ${nom} ${prenom} ajouté dans ${className || 'la classe'}.`);
      await renderSubView('classes');
    });
  }

  async function renderDirProposition() {
    const sid = await ensureSchoolId();
    if (!sid) {
      viewContainer.innerHTML = '<div class="empty">Aucune école associée à votre compte.</div>';
      return;
    }
    const classes = await getClasses();
    if (!classes.length) {
      viewContainer.innerHTML = '<div class="empty">Aucune classe enregistrée dans votre école.</div>';
      return;
    }
    if (!classes.some(cls => String(cls.id) === String(dirPropClassId))) dirPropClassId = classes[0].id;
    const cls = classes.find(row => String(row.id) === String(dirPropClassId)) || classes[0];
    const school = (state.schools || []).find(row => String(row.id) === String(sid)) || null;
    const schoolName = school?.name || actualProfile.ecole_nom || actualProfile.school_name || '';
    const cebName = school?.ceb || actualProfile.ceb || 'BAGRÉ';
    const schoolYear = cls.year || state.activeSchoolYear || '';
    const { rows } = await loadPropositionRows(supabase, cls, schoolYear);
    const signatureContext = await loadFinAnneeSignatureContext(supabase, {
      cls, schoolName, cebName, actualProfile,
      chefTitle: 'Le Chef de la Circonscription (CEB de Bagré)'
    });
    const stats = computeFinAnneeStats(rows);
    const className = formatClassName(cls);
    const listeHTML = renderPropositionListHTML({
      rows, cls, schoolName, cebName, schoolYear,
      editable: false, passLabel: finAnneeNextClass(cls) === '6e' ? 'Admis au CEPD' : 'Passe'
    });
    const statsHTML = renderFinAnneeClosingSheetHTML({
      rows, stats, schoolName, className, schoolYear,
      ...signatureContext,
      editable: false, idPrefix: 'dirProp', pageBreakBefore: true
    });
    viewContainer.innerHTML = `
      <div class="card no-print">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:260px">
            <label for="dirPropClass">Classe</label>
            <select id="dirPropClass">${classes.map(row => `<option value="${esc(row.id)}"${String(row.id) === String(cls.id) ? ' selected' : ''}>${esc(formatClassName(row))}</option>`).join('')}</select>
          </div>
          <button type="button" class="btn" id="dirPropPreviewBtn">👁 Aperçu</button>
          <button type="button" class="btn secondary" id="dirPropPdfBtn">📄 Exporter en PDF</button>
          <button type="button" class="btn secondary" id="dirPropExcelBtn">📥 Exporter en Excel</button>
        </div>
      </div>
      <div id="dirPropSheet" style="margin-top:16px">${listeHTML}${statsHTML}</div>`;
    const filenameBase = `proposition_fin_annee_${String(schoolName || 'ecole').replace(/\s+/g, '_')}_${String(className || 'classe').replace(/\s+/g, '_')}`;
    wirePDFExportButton(
      viewContainer.querySelector('#dirPropPdfBtn'),
      () => viewContainer.querySelector('#dirPropSheet'),
      `${filenameBase}.pdf`,
      { orientation: 'landscape', format: 'a4', margin: 5 }
    );
    viewContainer.querySelector('#dirPropExcelBtn')?.addEventListener('click', () => {
      exportPropositionXLSX({ rows, schoolName, className, schoolYear, filename: `${filenameBase}.xlsx` });
    });
    viewContainer.querySelector('#dirPropPreviewBtn')?.addEventListener('click', () => {
      openPreview({
        title: 'Proposition de fin d’année',
        html: viewContainer.querySelector('#dirPropSheet')?.innerHTML || '',
        onPrint: printPage,
        pdfFilename: `${filenameBase}.pdf`
      });
    });
    viewContainer.querySelector('#dirPropClass')?.addEventListener('change', event => {
      dirPropClassId = event.target.value;
      renderDirProposition();
    });
  }

  async function renderDirAnneeScolaire() {
    const activeYear = state.activeSchoolYear || '2026-2027';
    const years = schoolYearChoices(activeYear);
    const fromYear = activeYear;
    const toYear = nextSchoolYear(activeYear) || '';
    viewContainer.innerHTML = `
      <div class="card" style="margin-top:0">
        <h3>🎓 Reporter automatiquement les élèves</h3>
        <p style="color:#475569">Lit la <strong>Proposition de fin d'année</strong> de votre école. Les <strong>Passants</strong> montent d'un niveau (statut <strong>N</strong>). Les <strong>Redoublants</strong> restent au même niveau (statut <strong>R</strong>). Les CM2 admis au CEPD et les Abandon / Transféré / Décédé ne sont pas réinscrits. Les archives de l'année précédente restent intactes.</p>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:190px"><label>Année de départ</label><select id="dirRolloverFrom">${years.map(y => `<option value="${esc(y)}" ${y === fromYear ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select></div>
          <div class="form-group" style="margin:0;min-width:190px"><label>Nouvelle année</label><select id="dirRolloverTo">${years.map(y => `<option value="${esc(y)}" ${y === toYear ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select></div>
          <button type="button" class="btn" id="dirRolloverRun">🎓 Reporter automatiquement les élèves (Passants + Redoublants)</button>
        </div>
        <p id="dirRolloverStatus" role="status" aria-live="polite" style="font-weight:700;margin-top:10px"></p>
        <div id="dirRolloverSummary"></div>
      </div>

      <div class="card" style="margin-top:16px">
        <h3>➕ Nouveaux et transférés</h3>
        <p style="color:#475569">Ajoutez à tout moment un élève nouveau ou transféré dans n'importe quelle classe.</p>
        <button type="button" class="btn" id="dirAddStudentAny">➕ Ajouter un élève nouveau / transféré</button>
        <p id="dirAddStudentStatus" role="status" aria-live="polite" style="font-weight:700;margin-top:10px"></p>
      </div>
    `;

    const fromSelect = viewContainer.querySelector('#dirRolloverFrom');
    const toSelect = viewContainer.querySelector('#dirRolloverTo');
    fromSelect?.addEventListener('change', () => {
      if (!toSelect) return;
      const target = nextSchoolYear(fromSelect.value);
      if (target && Array.from(toSelect.options).some(option => option.value === target)) toSelect.value = target;
    });

    viewContainer.querySelector('#dirRolloverRun')?.addEventListener('click', async event => {
      const from = fromSelect?.value || '';
      const to = toSelect?.value || '';
      const status = viewContainer.querySelector('#dirRolloverStatus');
      const summaryEl = viewContainer.querySelector('#dirRolloverSummary');
      if (!from || !to || from === to) {
        if (status) { status.textContent = 'Choisissez deux années différentes.'; status.style.color = '#b91c1c'; }
        return;
      }
      if (!window.confirm(`Reporter automatiquement les élèves de votre école de ${from} vers ${to} ?\n\nAucun dossier de ${from} n'est supprimé.`)) return;
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = '⏳ Report en cours…';
      try {
        const sid = await ensureSchoolId();
        const summary = await rolloverStudents(supabase, { fromYear: from, toYear: to, schoolId: sid });
        invalidateTable('students'); invalidateTable('classes');
        if (status) {
          status.textContent = summary.errors.length ? 'Report terminé avec des erreurs.' : '✅ Report terminé.';
          status.style.color = summary.errors.length ? '#b91c1c' : '#15803d';
        }
        if (summaryEl) {
          summaryEl.innerHTML = `<div style="margin-top:10px;padding:12px;border-radius:10px;border:1px solid ${summary.errors.length ? '#fecaca' : '#bbf7d0'};background:${summary.errors.length ? '#fff1f2' : '#ecfdf5'}">
            <strong>${esc(from)} ➜ ${esc(to)}</strong>
            <ul style="margin:8px 0 0 18px">
              <li>Passants inscrits en classe supérieure (N) : <strong>${summary.promoted}</strong></li>
              <li>Redoublants réinscrits au même niveau (R) : <strong>${summary.repeaters}</strong></li>
              <li>Non réinscrits (CM2 admis, Abandon, Transféré, Décédé) : <strong>${summary.skipped}</strong></li>
              <li>Nouvelles classes créées : <strong>${summary.createdClasses}</strong></li>
            </ul>
            ${summary.errors.length ? `<div style="margin-top:8px;color:#991b1b"><strong>Erreurs :</strong><br>${summary.errors.map(e => esc(e)).join('<br>')}</div>` : ''}
          </div>`;
        }
      } catch (error) {
        if (status) { status.textContent = `Échec du report : ${error?.message || error}`; status.style.color = '#b91c1c'; }
      } finally {
        button.disabled = false;
        button.textContent = '🎓 Reporter automatiquement les élèves (Passants + Redoublants)';
      }
    });

    viewContainer.querySelector('#dirAddStudentAny')?.addEventListener('click', async () => {
      const classes = await getClasses();
      if (!classes.length) {
        const status = viewContainer.querySelector('#dirAddStudentStatus');
        if (status) { status.textContent = 'Aucune classe disponible.'; status.style.color = '#b91c1c'; }
        return;
      }
      const index = window.prompt('Numéro de la classe :\n' + classes.map((c, i) => `${i + 1}. ${formatClassName(c)}`).join('\n'), '1');
      const position = parseInt(index || '', 10);
      if (!position || !classes[position - 1]) return;
      openDirStudentDialog(classes[position - 1].id, formatClassName(classes[position - 1]));
    });
  }

  async function renderEffectifs() {
    const sid = schoolId();
    const key = cacheKey('students', { sheet: 'dir_effectifs', school_id: sid });
    await swrQuery(key, async () => {
      try {
        const classes = await getClasses();
        return await getClassStats(classes);
      } catch (error) {
        return getCached(key) || { stats: [], totalStudents: 0, totalBoys: 0, totalGirls: 0 };
      }
    }, (data, meta) => {
      if (activeView !== 'effectifs') return;
      const stats = data.stats || [];
      const { totalStudents, totalBoys, totalGirls } = data;
      effectifsRows = stats.map(c => ({ name: formatClassName(c.cls), boys: c.boys, girls: c.girls, total: c.total }));

      viewContainer.innerHTML = `
      <div class="card">
        <h3>Effectifs centralisés</h3>
        <div class="stat-row">
          <div class="stat-box stat-neutral"><strong>${totalBoys}</strong><span>Garçons</span></div>
          <div class="stat-box stat-girls"><strong>${totalGirls}</strong><span>Filles</span></div>
          <div class="stat-box stat-total"><strong>${totalStudents}</strong><span>Total</span></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Classe</th><th>Garçons</th><th>Filles</th><th>Total</th></tr></thead>
            <tbody>
              ${stats.map((c, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${esc(formatClassName(c.cls))}</strong></td>
                  <td>${c.boys}</td>
                  <td>${c.girls}</td>
                  <td><strong>${c.total}</strong></td>
                </tr>
              `).join('') || '<tr><td colspan="5">Aucune donnée</td></tr>'}
              <tr style="background:#f8fafc;font-weight:700">
                <td></td><td>Total école</td>
                <td><strong>${totalBoys}</strong></td>
                <td><strong>${totalGirls}</strong></td>
                <td><strong>${totalStudents}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    });
  }

  async function renderDirDossierZip() {
    const periods = getPeriodOptions();
    const folders = [
      'Cahiers de notes',
      'Cahier classé',
      'Fiches synthèses',
      'Tableaux synoptiques par classe & de l\'école',
      'Bulletins scolaires — 3 Trimestres',
      'Bulletins scolaires — Annuel',
      'Registre d\'appel (Arrêts mensuels & Arrêt annuel)',
      'Propositions de fin d\'année',
      'Bilans des examens blancs'
    ];
    viewContainer.innerHTML = `
      <div class="card">
        <h3>📁 Dossier École (.ZIP)</h3>
        <div class="form-group" style="margin-bottom:12px">
          <label>Période</label>
          <select id="dirDossierPeriod">
            ${periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}
          </select>
        </div>
        <div style="margin-bottom:12px">
          <label style="font-weight:700">Dossiers à inclure :</label>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px" id="dirDossierCheckboxes">
            ${folders.map(f => `<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" value="${esc(f)}" checked> ${esc(f)}</label>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn secondary" data-action="dir-dossier-check-all">Tout cocher</button>
          <button class="btn secondary" data-action="dir-dossier-uncheck-all">Tout décocher</button>
        </div>
        <button class="btn" data-action="dir-dossier-generate">📥 Générer le .ZIP</button>
        <div id="dirDossierProgress" style="margin-top:12px;display:none">
          <div style="width:100%;background:#e2e8f0;border-radius:8px;overflow:hidden;height:20px">
            <div id="dirDossierProgressBar" style="width:0%;height:100%;background:#15803d;transition:width .2s"></div>
          </div>
          <div id="dirDossierProgressText" style="font-size:12px;margin-top:4px;color:#475569"></div>
        </div>
      </div>
    `;
    const checkAllBtn = viewContainer.querySelector('[data-action="dir-dossier-check-all"]');
    const uncheckAllBtn = viewContainer.querySelector('[data-action="dir-dossier-uncheck-all"]');
    const genBtn = viewContainer.querySelector('[data-action="dir-dossier-generate"]');
    if (checkAllBtn) checkAllBtn.addEventListener('click', () => {
      viewContainer.querySelectorAll('#dirDossierCheckboxes input[type="checkbox"]').forEach(cb => cb.checked = true);
    });
    if (uncheckAllBtn) uncheckAllBtn.addEventListener('click', () => {
      viewContainer.querySelectorAll('#dirDossierCheckboxes input[type="checkbox"]').forEach(cb => cb.checked = false);
    });
    if (genBtn) genBtn.addEventListener('click', async () => {
      const period = viewContainer.querySelector('#dirDossierPeriod')?.value || 'Année';
      const selected = Array.from(viewContainer.querySelectorAll('#dirDossierCheckboxes input[type="checkbox"]:checked')).map(cb => cb.value);
      const progressDiv = viewContainer.querySelector('#dirDossierProgress');
      const progressBar = viewContainer.querySelector('#dirDossierProgressBar');
      const progressText = viewContainer.querySelector('#dirDossierProgressText');
      if (progressDiv) progressDiv.style.display = '';
      try {
        const blob = await buildZip({
          selectedFolders: selected,
          period,
          onProgress: (pct, msg) => {
            if (progressBar) progressBar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
            if (progressText) progressText.textContent = msg || '';
          }
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dossier_ecole_zip_${period.replace(/\s+/g, '_')}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        if (progressText) progressText.textContent = '✅ ZIP généré et téléchargé.';
      } catch (err) {
        if (progressText) progressText.textContent = `⚠️ ${err?.message || err}`;
      }
    });
  }

  window.__bagreDirecteurContext = {
    isActive: () => !!viewContainer && document.body.contains(viewContainer),
    refresh: async () => {
      if (activeView === 'agents') await renderSubView('agents');
    }
  };

  renderSubView('ecole');
}