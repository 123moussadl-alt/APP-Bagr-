/**
 * Vue Titulaire — Gestion de classe, saisie des notes, évaluation autre classe
 * Pattern : render (HTML shell) + setup (logique + délégation d'événements)
 */

import { esc, formatNumber, formatPct, formatClassName } from '../utils/format.js';
import { loadClassNotes } from '../utils/notes.js';
import { sortStudents, studentNameParts, studentFullName, studentStatusLabel } from '../utils/students.js';
import { renderBulletinsHTML, renderBulletinsAnnuelsHTML, annualBulletinCSVRows, bulletinTrimestreCSVRows } from '../utils/bulletin.js';
import { cahierNotesDisplayRows, createCahierNotesDocument, overlayGradeValues, renderCahierNotesHTML as renderSharedCahierNotesHTML } from '../utils/cahier-notes.js';
import { getStudentAnnual, rankSuffix } from '../utils/stats.js';
import {
  buildFinAnneeRows, computeFinAnneeStats, exportFinAnneeStatsXLSX,
  loadFinAnneeState, loadCouncilDecisions, renderFinAnneeClosingSheetHTML, saveCouncilDecisions,
  saveFinAnneeState, setStudentDecision, setStudentCCEBDecision, setStudentFlag,
  computeStudentScolarite, getHandicapCode
} from '../utils/fin-annee.js';
import { openPreview } from '../utils/preview.js';
import { downloadXLSX, exportPDF, sharePDF, wirePDFExportButton, wireWordExportButton } from '../utils/export.js';
import { BILAN_FIXED_SHEET_CSS, centerBilanClassHeading, openBilanTrimestrielPrintWindow } from '../utils/bilan-a4.js';
import {
  renderSyntheseHTML, renderBilanTrimestrielHTML, computeSubjectRows, computeClassAverageSummary,
  computeBilanNumbers, renderEffectifsToolbarHTML, wireEffectifsInputs, applyPaiToSheet
} from '../utils/synthese.js';
import { computeEffectifDefaults, loadEffectifs } from '../utils/effectifs.js';
import {
  computeTableauSynoptique, loadSynoptiqueSchoolsData, loadSelectedDisciplines, loadSynoptiqueComments,
  renderDisciplinesFilterBar, renderTableauSynoptiqueHTML, wireSynoptiqueInteractiveControls,
  computeEvaluatedDisciplines
} from '../utils/tableau-synoptique.js';
import { sumHalfDays, computeMonthlyRegister, monthlyRegisterCSVRows, computeFicheArretMensuel, renderFicheArretMensuelHTML, renderMonthlyRegisterTable, monthlyClosureCSVRows, schoolMonths, ANNUAL_SYNTHESIS_TITLE, ratePair, formatRatePercent, renderDailyVisaBlock } from '../utils/registre.js';
import { loadPaiRecord, normalizePaiDiscipline, savePaiRecord, writePaiBackup } from '../utils/pai.js';
import { isSchoolYearLocked, loadSchoolYearLocks } from '../utils/school-year.js';
import { profileMatchesVisa, signatureBlockHTML, signatureUrlForProfile } from '../utils/signature.js';
import { fetchClassTeacherProfiles, fetchSchoolConseilByClass } from '../utils/teachers.js';
import { fetchBilanAttendanceRate } from '../utils/attendance.js';
import { directorStampContext, stampHTMLForProfile } from '../utils/stamp.js';
import { isCM2Class, setupStudentPhotoField, studentPhotoFieldHTML, loadCartesScolairesData, renderCartesScolairesHTML, exportCartesScolairesPDF } from '../utils/carte-scolaire.js';
import {
  EXAM_LEVELS,
  computeExamRows,
  examLevelLabel,
  examSessionLabel,
  examSyntheseCSVRows,
  rangLabel,
  renderExamEntryTable,
  renderExamSyntheseHTML,
  splitStudentName
} from '../utils/examens-blancs.js';
import {
  applySportResultToDOM,
  computeSportRows,
  isExamClass,
  isMockExamEligibleClass,
  loadSportRecords,
  normalizeExamSubjects,
  renderSportSheetHTML,
  saveSportAge,
  saveSportRecords,
  sportCSVRows,
  sportExamNotes,
  sportSubjectFor,
  studentAgeValue,
  updateSportRecord
} from '../utils/examens-blancs-sport.js';
import { normalizeStudentAge } from '../utils/baremeSportCEP.js';
import {
  cacheKey, cacheKeys, getCached, invalidateTable, refreshCached, setCached, swrQuery
} from '../utils/fastCache.js';
import { PROFILE_LITE_WITH_NAME_COLUMNS, loadProfileSignature } from '../utils/profileLite.js';
import { persistSubjectOrder, sortSubjectsByOrder } from '../utils/matieres.js';
import { computeGradeProgress, gradeProgressHTML, installMobileGradeUX } from '../utils/mobileUX.js';
import { guideBannerHTML, installUIGuards, kpiCardsHTML, mountQuickActions, roleHomeGridHTML } from '../utils/ui.js';
import { mountMutuelleView } from './mutuelle.js';
import { installNumberInputGuards } from '../utils/numberInput.js';
import { runWithRetry, upsertInChunks } from '../utils/supabaseBatch.js';
import {
  GRADE_DRAFT_RESTORED_MESSAGE,
  NO_PENDING_GRADES_MESSAGE,
  applyDirtyGradeState,
  applyGradeDraftToInputs,
  clearGradeDraft,
  collectDirtyGradeGroups,
  gradeDraftKey,
  gradeSnapshotKey,
  gradeValueToken,
  readGradeDraft,
  setUnsavedGradesGuard,
  updateSaveNotesBadge,
  writeGradeDraft
} from '../utils/gradeDirty.js';

installNumberInputGuards();
installMobileGradeUX();
installUIGuards();

function isFemaleStudent(student) {
  const gender = String(student && (student.gender || student.sexe) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return gender === 'F' || gender === 'FILLE' || gender === 'FEMININ';
}

export function renderTitulaire(state, render, supabase) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';

  return `
    <div class="role-layout titulaire-shell">
      <aside class="role-sidebar">
        <div class="role-brand">
          <strong>Educ CEB</strong>
          <span>Titulaire — ${esc(profile.full_name)}</span>
        </div>
        <nav class="role-nav">
          <button class="nav-item active" data-view="maclasse">🏠 Ma classe</button>
          <button class="nav-item" data-view="eleves">👥 Élèves</button>
          <button class="nav-item" data-view="cartes-scolaires" id="navCartesScolaires" style="display:none">🪪 Cartes scolaires (CM2)</button>
          <button class="nav-item" data-view="registre">📅 Registre d'appel</button>
          <button class="nav-item" data-view="matieres">📚 Matières</button>
          <button class="nav-item" data-view="notes">✍️ Cahier de notes</button>
          <button class="nav-item" data-view="bulletins">📄 Bulletins trimestriels</button>
          <button class="nav-item" data-view="bulletins-annuels">📘 Bulletins annuels</button>
          <button class="nav-item" data-view="synthese">📋 Fiche Synthèse</button>
          <button class="nav-item" data-view="class-synthese">📊 Synoptique de la classe</button>
          <button class="nav-item" data-view="school-synthese">📊 Synoptique de l'école</button>
          <button class="nav-item" data-view="annuel">📊 Moyenne annuelle</button>
          <button class="nav-item" data-view="proposition">🎓 Proposition fin d'année</button>
          <button class="nav-item" data-view="evaluer">📝 Évaluer une classe</button>
          <button class="nav-item" data-view="examblanc" id="navExamBlanc">📝 Noter un examen blanc</button>
          <button class="nav-item" data-view="mutuelle">🤝 Mutuelle CEB</button>
          <button class="nav-item" data-view="export">📊 Exports</button>
        </nav>
        <div class="role-footer">
          ${state.isDualDirector ? '<button class="nav-item" onclick="window.switchToDirectionMode()" style="width:100%;margin-bottom:8px">🏫 Retour Direction</button>' : ''}
          <button class="btn-logout" onclick="window.logout()">🚪 Quitter</button>
        </div>
      </aside>

      <div class="role-content">
        <header class="role-topbar">
          <div>
            <span class="role-topbar-brand">Educ'CEB Bagré</span>
            <h1 id="pageTitle">Ma classe</h1>
            <p id="pageSubtitle">Gestion de votre classe</p>
            <span class="year-term-badge term-1" id="yearTermBadge">Année : ${esc(state.activeSchoolYear || '—')} <span class="yt-sep">|</span> <span class="yt-term">1er Trimestre</span></span>

            <!-- Boutons trimestres persistants sous la date -->
            <div class="term-buttons" style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
              <button class="btn term-btn term-1 active" data-term="1" style="padding:10px 16px;font-size:14px;font-weight:700;border-radius:10px">1er Trimestre</button>
              <button class="btn term-btn term-2" data-term="2" style="padding:10px 16px;font-size:14px;font-weight:700;border-radius:10px">2e Trimestre</button>
              <button class="btn term-btn term-3" data-term="3" style="padding:10px 16px;font-size:14px;font-weight:700;border-radius:10px">3e Trimestre</button>
            </div>
          </div>
          <div class="top-actions">
            <button class="btn" data-action="export-pdf">📄 Exporter en PDF</button>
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

export function setupTitulaire(container, state, render, supabase) {
  const viewContainer = container.querySelector('#viewContainer');
  // Trimestre choisi dans un menu déroulant → badge mis à jour tout de suite.
  viewContainer.addEventListener('change', (event) => {
    const select = event.target;
    if (!select || select.tagName !== 'SELECT') return;
    if (!/(term|trimestre)/i.test(select.id || '')) return;
    if (!/^[123]$/.test(String(select.value))) return;
    setHeaderTerm(select.value);
    applyTermTheme(select.value);
  });
  const navItems = Array.from(container.querySelectorAll('.nav-item'));
  mountQuickActions(container.querySelector('.role-main'), [
    { view: 'notes', label: '✍️ Notes' },
    { view: 'eleves', label: '👥 Élèves' },
    { view: 'bulletins', label: '📄 Bulletins' },
    { view: 'synthese', label: '📋 Synthèse' },
    { view: 'registre', label: "📅 Appel" }
  ]);
  const pageTitle = container.querySelector('#pageTitle');
  const pageSubtitle = container.querySelector('#pageSubtitle');
  const actualProfile = state.realProfile || state.profile || {};
  const titularSigners = actualProfile.role === 'titulaire' ? [actualProfile] : [];

  // Verrouillage d'année : une année verrouillée est en lecture seule.
  function titulaireYear() {
    return (currentClass && (currentClass.year || currentClass.annee_scolaire)) || state.activeSchoolYear || '';
  }
  function isTitulaireYearLocked() {
    return isSchoolYearLocked(titulaireYear());
  }
  function blockLockedYear(label) {
    const year = titulaireYear();
    if (!isSchoolYearLocked(year)) return false;
    alert(`🔒 L’année scolaire ${year} est verrouillée. Consultation et export seulement : ${label} ne peut pas être modifié.`);
    return true;
  }
  loadSchoolYearLocks(supabase).catch(() => {});
  wirePDFExportButton(
    container.querySelector('[data-action="export-pdf"]'),
    () => {
      if (registreMode === 'synthese' && viewContainer.querySelector('#ficheSheet')) {
        return viewContainer.querySelector('#ficheSheet');
      }
      return viewContainer.querySelector('#propSheet') || viewContainer;
    },
    () => `${pageTitle ? pageTitle.textContent : 'Document'}_titulaire.pdf`
  );
  let currentStudents = [];
  let examSession = null;
  let examClassId = null;
  let examSelectedNumber = null;
  let examSelectedScope = 'Niveau École';
  let examStudents = [];
  let examSubjects = [];
  let examNotes = [];
  let examSubjectId = null;
  let examSportRecords = {};
  let examSportRows = [];
  let examSportSubjectId = null;
  let examSportTab = 'notes';
  let editingId = null;
  let localClass = null;
  let myClassLevel = null;
  let activeView = 'maclasse';
  let currentSubjects = [];
  let currentClass = null;
  let notesNoteCol = null;
  let notesHasBareme = null;
  let notesCols = null;
  /** Verrou anti double-clic pendant un enregistrement groupé de notes. */
  let isSaving = false;
  /**
   * Valeurs déjà enregistrées dans Supabase, indexées par
   * `${student_id}_${subject_id}_${trimestre}`. Sert à n'envoyer que les
   * notes réellement nouvelles ou modifiées.
   */
  let savedGradesSnapshot = new Map();
  /**
   * Cellules réellement éditées par l'enseignant courant (clé snapshot).
   * Seules ces cellules sont envoyées à Supabase : les matières non touchées,
   * éventuellement remplies par le co-titulaire, ne sont jamais écrasées.
   */
  let editedNotesKeys = new Set();
  let editedEvalKeys = new Set();
  /**
   * Notes qui viennent d'être enregistrées : conservées quelques secondes le
   * temps que la relecture réseau les reflète, pour que la case ne se vide
   * jamais entre l'upsert et la réponse du serveur.
   */
  let pendingSavedGrades = new Map();
  const PENDING_SAVED_GRADES_TTL = 60000;
  let currentAnnualRows = [];
  let currentAnnualBulletinRows = [];
  let currentAnnualBulletinClass = null;
  let currentAnnualBulletinTeacher = '';
  let currentAnnualBulletinSigners = [];
  let currentAnnualBulletinSchool = '';
  let currentAnnualBulletinDirector = '';
  let currentAnnualBulletinDirectorSignatureUrl = '';
  let currentAnnualBulletinDirectorStamp = '';
  let currentPropRows = [];
  let currentPropSchoolName = '';
  let currentPropCebName = 'BAGRÉ';
  let currentPropClosingHTML = '';
  let currentPropClosingContext = {};
  let finAnneeTab = 'liste';
  let finAnneeState = { decisions: {}, flags: {} };
  let redoublerMode = false;
  let conseilStatusMessage = '';
  let currentSynthese = null;
  let schoolSynTerm = 1;
  let classSynTerm = 1;
  let registreMode = 'appel';
  let currentMonthRows = [];
  let currentClosedMonthRows = [];
  let currentClosedVisaDirecteur = {};
  let currentClosedVisaEncadreur = {};
  let currentClosedDirectorStamps = {};
  let currentClosedEncadreurStamps = {};
  let regMonthIdx = 0;
  let selectedDate = null;
  let pendingDayAttendance = null;
  let currentJoursValidesByMonth = {};
  let ficheMonthIdx = 0;
  let currentFicheData = null;
  let evalClass = null;
  let evalClassesList = [];
  let evalSchoolLabel = '';
  let evalSubjects = [];
  let evalStudents = [];
  let evalSubjectId = null;
  let evalTerm = 1;
  let activeTerm = 1;
  const REG_MONTHS = [
    { name: 'Octobre', yearOff: 0, month: 9 },
    { name: 'Novembre', yearOff: 0, month: 10 },
    { name: 'Décembre', yearOff: 0, month: 11 },
    { name: 'Janvier', yearOff: 1, month: 0 },
    { name: 'Février', yearOff: 1, month: 1 },
    { name: 'Mars', yearOff: 1, month: 2 },
    { name: 'Avril', yearOff: 1, month: 3 },
    { name: 'Mai', yearOff: 1, month: 4 }
  ];
  const DAY_ABBREV = { 1: 'L', 2: 'M', 3: 'ME', 4: 'J', 5: 'V' };
  const registreStorageKey = classId => `registre-configs-${classId}`;

  function getLocalRegistreConfigs(classId) {
    const saved = localStorage.getItem(registreStorageKey(classId));
    return saved ? JSON.parse(saved) : {};
  }

  function saveLocalRegistreConfig(classId, month, config) {
    const configs = getLocalRegistreConfigs(classId);
    configs[month] = { ...(configs[month] || {}), ...config };
    localStorage.setItem(registreStorageKey(classId), JSON.stringify(configs));
  }

  const titles = {
    maclasse: ["Ma classe", "Vue d'ensemble de votre classe"],
    eleves: ['Élèves', 'Gestion des inscrits'],
    registre: ["Registre d'appel", 'Appel journalier + synthèse mensuelle'],
    matieres: ['Matières', 'Gestion des matières et barèmes'],
    notes: ['Cahier de notes', 'Saisie des notes par trimestre'],
    bulletins: ['Bulletins trimestriels', 'Bulletins trimestriels imprimables'],
    'bulletins-annuels': ['Bulletins Annuels', 'Bulletins annuels imprimables par élève'],
    synthese: ['Fiche Synthèse Trimestrielle', 'Synthèse officielle + PAI'],
    'class-synthese': ['Synoptique de la classe', 'Résultats de votre classe par trimestre'],
    'school-synthese': ["Synoptique de l'école", 'Résultats des évaluations harmonisées par sous-cycle'],
    annuel: ['Moyenne annuelle', 'Récapitulatif annuel (T1 · T2 · T3)'],
    proposition: ["Propositions de fin d'année", 'Feuille 1 : Liste nominative · Feuille 2 : Tableau statistique'],
    evaluer: ['Évaluer une classe', 'Saisie de notes pour une autre classe'],
    examblanc: ['Examen Blanc CM1/CM2', 'Évaluation et résultats'],
    mutuelle: ['🤝 Mutuelle de la CEB', 'Cotisations, dons et arrêts — transparence totale'],
    export: ['Exports', 'Télécharger les données (CSV)']
  };

  const viewHints = {
    notes: 'Astuce : entrez une note puis « Suivant » pour passer à l’élève suivant.',
    bulletins: 'Astuce : « Partager le PDF » envoie les bulletins sur WhatsApp.',
    matieres: 'Astuce : utilisez ☰ ou ▲▼ pour changer l’ordre des matières.',
    registre: 'Astuce : l’appel se fait d’un pouce, ligne par ligne.'
  };

  /** Libellé complet du trimestre : « 1er Trimestre » / « 2e Trimestre » / « 3e Trimestre ». */
  function termLabel(term) {
    const value = Math.min(3, Math.max(1, parseInt(term, 10) || 1));
    return value === 1 ? '1er Trimestre' : value === 2 ? '2e Trimestre' : '3e Trimestre';
  }

  /** Applique le thème couleur du trimestre sur les listes déroulantes et leur carte parente. */
  function applyTermTheme(term) {
    const t = Math.min(3, Math.max(1, parseInt(term, 10) || 1));
    const cls = `term-theme-t${t}`;
    viewContainer.querySelectorAll('select').forEach(sel => {
      if (!/(term|trimestre)/i.test(sel.id || '')) return;
      sel.classList.remove('term-theme-t1', 'term-theme-t2', 'term-theme-t3');
      sel.classList.add(cls);
      const card = sel.closest('.card');
      if (card) {
        card.classList.remove('term-theme-t1', 'term-theme-t2', 'term-theme-t3');
        card.classList.add(cls);
      }
    });
  }

  /** Bandeau compact « Année | Trimestre » du header collant + badges de l'espace de travail. */
  function setHeaderTerm(term) {
    activeTerm = Math.min(3, Math.max(1, parseInt(term, 10) || 1));
    const badge = container.querySelector('#yearTermBadge');
    if (badge) {
      badge.classList.remove('term-1', 'term-2', 'term-3');
      badge.classList.add(`term-${activeTerm}`);
      const label = badge.querySelector('.yt-term');
      if (label) label.textContent = termLabel(activeTerm);
    }
    viewContainer.querySelectorAll('[data-active-term]').forEach(node => {
      node.classList.remove('term-1', 'term-2', 'term-3');
      node.classList.add(`term-${activeTerm}`);
      node.textContent = termLabel(activeTerm);
    });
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
  // Restaurer le trimestre sauvegardé
  const savedTerm = localStorage.getItem('bagre_active_trimestre');
  if (savedTerm && /^[123]$/.test(savedTerm)) {
    updateTermButtonStyles(savedTerm);
    setHeaderTerm(savedTerm);
  } else {
    updateTermButtonStyles('1');
  }
  termButtons.forEach(btn => {
    btn.addEventListener('click', async () => {
      const term = btn.dataset.term;
      if (!term) return;
      updateTermButtonStyles(term);
      setHeaderTerm(term);
      localStorage.setItem('bagre_active_trimestre', term);
      // Re-render the current view to apply the new term
      const activeView = container.querySelector('.nav-item.active')?.dataset.view || 'maclasse';
      const navItem = container.querySelector(`.nav-item[data-view="${activeView}"]`);
      if (navItem) navItem.click();
    });
  });

  /** Partage mobile du document visible (WhatsApp en un geste). */
  async function shareVisiblePDF(btn) {
    if (!btn || btn.dataset.busy === '1') return;
    const forced = btn.dataset.shareSelector ? viewContainer.querySelector(btn.dataset.shareSelector) : null;
    const element = forced
      || viewContainer.querySelector('#ficheSheet, #propSheet, .synthese-sheet, .cahier-notes-sheet, .bulletin-trimestre-grid, .monthly-register-sheet')
      || viewContainer;
    const filename = `${pageTitle ? pageTitle.textContent : 'Document'}.pdf`.replace(/[\\/:*?"<>|]/g, '_');
    const original = btn.textContent;
    btn.dataset.busy = '1';
    btn.disabled = true;
    btn.textContent = 'Préparation du partage...';
    try {
      await sharePDF(element, filename);
    } catch (error) {
      alert('Erreur lors du partage du PDF : ' + (error && error.message ? error.message : String(error)));
    } finally {
      delete btn.dataset.busy;
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  /** Pastilles de progression : saute au premier élève sans note. */
  function focusFirstUngraded(subjectId, selector, rowSelector) {
    const rows = Array.from(viewContainer.querySelectorAll(rowSelector));
    const targetRow = rows.find(row => {
      if (row.style.display === 'none') return false;
      const input = row.querySelector(`${selector}[data-subject="${subjectId}"]`);
      return input && String(input.value).trim() === '';
    });
    if (!targetRow) return;
    try { targetRow.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { targetRow.scrollIntoView(); }
    const input = targetRow.querySelector(`${selector}[data-subject="${subjectId}"]`);
    if (input) input.focus({ preventScroll: true });
  }

  /** Filtres tactiles de la saisie rapide : Tous / Garçons / Filles / Non notés. */
  function wireNotesFilterPills() {
    const pills = viewContainer.querySelector('#notesFilterPills');
    if (!pills) return;
    pills.addEventListener('click', event => {
      const button = event.target.closest('[data-notes-filter]');
      if (!button) return;
      const mode = button.dataset.notesFilter || 'all';
      pills.querySelectorAll('[data-notes-filter]').forEach(item => item.classList.toggle('active', item === button));
      viewContainer.querySelectorAll('#gradeEntryBody [data-entry-row]').forEach(row => {
        const gender = String(row.dataset.gender || '');
        const input = row.querySelector('.grade-input');
        const missing = !input || String(input.value).trim() === '';
        const show = (mode === 'M' || mode === 'F')
          ? gender === mode
          : mode === 'missing' ? missing : true;
        row.style.display = show ? '' : 'none';
      });
    });
  }

  function onGradeChipClick(chip) {
    const subjectId = chip.dataset.subject || '';
    const select = viewContainer.querySelector('#subjectSelect');
    if (!subjectId || !select || !viewContainer.querySelector('#gradeEntryBody')) return;
    if (select.value !== subjectId) {
      select.value = subjectId;
      select.dispatchEvent(new Event('change'));
    }
    window.setTimeout(() => focusFirstUngraded(subjectId, '.grade-input', '#gradeEntryBody [data-entry-row]'), 120);
  }

  /** Ferme le tiroir mobile sans dépendre du gestionnaire de navigation global. */
  function closeMobileSidebar() {
    container.querySelectorAll('.app-drawer-overlay.open').forEach(overlay => {
      overlay.classList.remove('open');
      overlay.setAttribute('aria-hidden', 'true');
    });
    document.body.classList.remove('app-drawer-open');
    const menuBtn = container.querySelector('[data-action="toggle-drawer"]');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
  }

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      if (!view) return;
      navItems.forEach(n => n.classList.remove('active'));
      item.classList.add('active');
      activeView = view;
      const t = titles[view] || ['', ''];
      if (pageTitle) pageTitle.textContent = t[0];
      if (pageSubtitle) pageSubtitle.textContent = t[1];
      const hint = container.querySelector('#pageHint');
      if (hint) hint.textContent = viewHints[view] || '';
      if (view === 'examblanc') {
        // Ouvre toujours la vue, même pour un enseignant hors CM1/CM2 : la
        // sélection de la classe d'examen se fait à l'intérieur de la vue.
        closeMobileSidebar();
        renderExamBlanc();
        return;
      }
      renderSubView(view);
    });
  });

  /** Requête instantanée depuis le cache, avec revalidation silencieuse. */
  function cachedRows(key, query, onChange) {
    return swrQuery(
      key,
      async () => {
        const result = await query();
        // Certains chargeurs (notes partagées) renvoient déjà un tableau ;
        // d'autres renvoient un builder Supabase `{ data, error }`.
        if (Array.isArray(result)) return result;
        const { data, error } = result || {};
        if (error) throw error;
        return data || [];
      },
      (data, meta) => {
        // `meta` est défini pour le rendu immédiat : l'appelant utilise déjà
        // les données renvoyées. Sans meta, le fond a détecté un changement.
        if (!meta && typeof onChange === 'function') onChange();
      }
    );
  }

  function refreshActiveView() {
    // Ne pas écraser un formulaire ou une saisie de notes en cours.
    if (document.getElementById('studentModalOverlay') || viewContainer.querySelector('#studentForm, #matiereForm, input:focus')) return;
    const view = container.querySelector('.nav-item.active')?.dataset.view || 'maclasse';
    renderSubView(view);
  }

  async function getMyClass() {
    const userId = state.user && state.user.id;
    const previewId = state.preview && state.preview.classId;
    const pcid = state.profile && state.profile.class_id;
    const key = cacheKey('classes', { mine: userId || '', pcid: pcid || '', preview: previewId || '' });
    const cached = getCached(key);
    if (cached !== undefined) {
      refreshCached(key, () => resolveMyClass(userId, previewId, pcid));
      return cached;
    }
    const cls = await resolveMyClass(userId, previewId, pcid);
    setCached(key, cls);
    return cls;
  }

  async function resolveClassFromProfile(userId, schoolId, classTenue) {
    if (!userId || !schoolId || !classTenue) return null;
    const level = String(classTenue).trim().toUpperCase();
    const { data: existingClasses } = await supabase
      .from('classes').select('*').eq('school_id', schoolId).limit(200);
    let cls = (existingClasses || []).find(c =>
      String(c.name || '').trim().toLowerCase() === level.toLowerCase() ||
      String(c.level || '').trim().toLowerCase() === level.toLowerCase()
    );
    if (!cls) {
      const { data: created, error } = await supabase.from('classes').insert({
        name: level, level: level, school_id: schoolId, titulaire_id: userId,
        year: state.activeSchoolYear || '2026-2027', subjects: []
      }).select().single();
      if (error || !created) return null;
      cls = created;
    }
    // link
    try { await supabase.from('class_teachers').upsert({ class_id: cls.id, teacher_id: userId }, { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }); } catch (e) { /* ignore */ }
    try { await supabase.from('profiles').update({ class_id: cls.id, classe_id: cls.id }).eq('id', userId); } catch (e) { /* ignore */ }
    if (state.profile) { state.profile.class_id = cls.id; state.profile.classe_id = cls.id; }
    return cls;
  }

  async function resolveMyClass(userId, previewId, pcid) {
    // Auto-resolve from Paramètres (École + Classe tenue) when class_id is missing
    const schoolId = state.profile && state.profile.school_id;
    const classTenue = state.profile && (state.profile.classe_nom || state.profile.classe_tenue || state.profile.classe_niveau || state.profile.nom_classe);
    if (!pcid && schoolId && classTenue) {
      const resolved = await resolveClassFromProfile(userId, schoolId, classTenue);
      if (resolved) return resolved;
    }
    // Mode aperçu concepteur : classe ciblée dans la barre d'aperçu
    if (previewId) {
      const { data: pcls } = await supabase.from('classes').select('*').eq('id', previewId).single();
      if (pcls) return pcls;
    }
    // The profile assignment is authoritative after changes made in Paramètres.
    if (pcid) {
      const { data: cls } = await supabase.from('classes').select('*').eq('id', pcid).single();
      if (cls) return cls;
    }
    // 1) Via la table de co-titulaires (classes partagées)
    const { data: links } = await supabase
      .from('class_teachers')
      .select('class_id')
      .eq('teacher_id', userId);
    if (links && links.length > 0) {
      const { data: ccls } = await supabase.from('classes').select('*').eq('id', links[0].class_id).single();
      if (ccls) return ccls;
    }
    // 2) Via classes.titulaire_id (compat)
    const { data: classes } = await supabase
      .from('classes')
      .select('*')
      .eq('titulaire_id', userId)
      .order('name');
    if (classes && classes.length > 0) return classes[0];
    if (state.classe && (!pcid || String(state.classe.id) === String(pcid))) return state.classe;
    // Repli mode démo (classe créée localement dans la session) — uniquement en mode démo
    if (isDemoMode) return localClass;
    return null;
  }

  async function renderSubView(view) {
    if (!viewContainer) return;
    if (view !== 'notes' && dictation.active) stopDictation();
    // En quittant le cahier de notes, les saisies sont déjà conservées dans le
    // brouillon local : on relâche le garde-fou de rechargement.
    if (view !== 'notes') setUnsavedGradesGuard({ active: false });
    switch (view) {
      case 'maclasse': return renderMaClasse();
      case 'eleves': return renderEleves();
      case 'registre': return renderRegistre();
      case 'matieres': return renderMatieres();
      case 'notes': return renderNotes();
      case 'bulletins': return renderBulletins();
      case 'bulletins-annuels': return renderBulletinsAnnuels();
      case 'synthese': return renderSynthese();
      case 'class-synthese': return renderClassSynoptique();
      case 'school-synthese': return renderSchoolSynoptique();
      case 'annuel': return renderAnnuel();
      case 'proposition': return renderProposition();
      case 'evaluer': return renderEvaluer();
      case 'examblanc': return renderExamBlanc();
      case 'mutuelle': return mountMutuelleView({ container: viewContainer, state, supabase, isActive: () => activeView === 'mutuelle' });
      case 'export': return renderExports();
      default: return renderMaClasse();
    }
  }

  function updateExamBlancNav() {
    const navExam = container.querySelector('#navExamBlanc');
    if (!navExam) return;
    // Tous les enseignants de l'école peuvent noter un examen blanc (CM1/CM2).
    navExam.style.display = '';
    navExam.disabled = false;
  }

  async function renderMaClasse() {
    const cls = await getMyClass();
    if (!cls) {
      return renderClassSetup();
    }
    myClassLevel = cls.level || cls.niveau || cls.name || null;
    // Navigation : montrer l'accès aux cartes scolaires uniquement si la classe active est du CM2.
    const navCartes = document.getElementById('navCartesScolaires');
    const cm2Check = String(cls?.nom || cls?.niveau || profile?.classe_nom || '').toUpperCase().includes('CM2');
    if (navCartes) navCartes.style.display = cm2Check ? '' : 'none';
    updateExamBlancNav(cls);
    try { if (window.syncDrawerActive) window.syncDrawerActive(document.querySelector('.titulaire-shell') || document); } catch (_) {}
    const drawer = document.querySelector('.app-drawer-overlay');
    if (drawer) {
      const clone = drawer.querySelector('.app-drawer-item[data-view="cartes-scolaires"]');
      if (clone) {
        clone.style.display = cm2Check ? '' : 'none';
        clone.disabled = !cm2Check;
        clone.setAttribute('aria-hidden', cm2Check ? 'false' : 'true');
      }
    }
    // Élèves et co-titulaires sont indépendants : une seule attente réseau,
    // avec rendu immédiat depuis le cache lors des clics suivants.
    const [students, teacherResult] = await Promise.all([
      cachedRows(cacheKeys.students(cls.id), () => loadAllClassStudents(cls), refreshActiveView),
      fetchClassTeacherProfiles(supabase, cls.id, cls)
    ]);
    const links = teacherResult.data || [];

    // Co-titulaires rattachés à cette classe
    const coTeachers = (links || [])
      .map(link => link.profiles && link.profiles.full_name)
      .filter(Boolean);

    const list = sortStudents(students || []);
    const boys = list.filter(s => s.gender === 'M').length;
    const girls = list.filter(s => s.gender === 'F').length;

    viewContainer.innerHTML = `
      ${isTitulaireYearLocked() ? `<div class="card" style="border-left:5px solid #b91c1c;background:#fff1f2;color:#991b1b"><strong>🔒 Année scolaire ${esc(titulaireYear())} verrouillée.</strong> Consultation et export seulement : les notes, les élèves et les présences ne peuvent pas être modifiés. Contactez l’Administrateur pour déverrouiller l’année.</div>` : ''}
      <div class="card">
        ${guideBannerHTML({ key: 'titulaire-accueil', text: 'touchez une carte pour ouvrir un module. Vos notes restent dans la même fiche, même entre deux modes de saisie.' })}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <h3 style="margin:0">${esc(formatClassName(cls))}</h3>
          <span class="year-term-badge term-${activeTerm}" data-active-term>${termLabel(activeTerm)}</span>
          <button class="btn" data-action="add-student">+ Ajouter un élève</button>
        </div>
        <p>Année : ${esc(cls.year || '')}</p>
        ${coTeachers.length > 0 ? `<p style="color:#0f3d23"><strong>👥 Titulaires :</strong> ${coTeachers.map(n => esc(n)).join(' / ')}</p>` : ''}
        ${kpiCardsHTML([
          { icon: '👥', label: 'Effectif total', value: boys + girls, tone: 'green', color: '#15803d' },
          { icon: '👦', label: 'Garçons', value: boys, tone: 'sky', color: '#0f172a' },
          { icon: '👧', label: 'Filles', value: girls, tone: 'green', color: '#dc2626' }
        ])}
        ${roleHomeGridHTML([
          { view: 'notes', icon: '✍️', label: 'Saisir les notes', hint: 'Cahier de notes' },
          { view: 'registre', icon: '📅', label: 'Appel du jour', hint: 'Présences' },
          { view: 'bulletins', icon: '📄', label: 'Bulletins trimestriels', hint: 'Par élève' },
          { view: 'class-synthese', icon: '📊', label: 'Synoptique de la classe', hint: 'Ma classe' },
          { view: 'synthese', icon: '📋', label: 'Fiche Synthèse', hint: '3 signatures' },
          { view: 'annuel', icon: '📊', label: 'Moyennes annuelles', hint: 'T1 → T3' },
          { view: 'proposition', icon: '🎓', label: "Proposition fin d'année", hint: 'Conseil' }
        ])}
      </div>
      <div class="card" style="margin-top:16px">
        <h3>Liste des élèves</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Nom et prénoms</th><th>Sexe</th><th>Statut</th><th>Action</th></tr></thead>
            <tbody>
              ${list.map((s, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td>${s.gender === 'F' ? `<strong style="color:#dc2626">${esc(s.full_name)}</strong>` : `<strong>${esc(s.full_name)}</strong>`}</td>
                  <td>${s.gender === 'M' ? 'M' : 'F'}</td>
                  <td>${esc(studentStatusLabel(s))}</td>
                  <td><button class="btn small danger" data-action="delete-student" data-id="${esc(s.id)}">🗑</button></td>
                </tr>
              `).join('') || '<tr><td colspan="5">Aucun élève</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderClassSetup() {
    const schoolId = state.profile && state.profile.school_id;
    let schools = [];
    if (!schoolId) {
      const { data } = await supabase.from('schools').select('id,name').order('name');
      schools = data || [];
    }
    let available = [];
    if (schoolId) {
      const { data } = await supabase.from('classes').select('*').eq('school_id', schoolId);
      available = (data || []).filter(c => !c.titulaire_id);
    }
    const schoolSelector = !schoolId ? `
      <div class="form-group">
        <label>École (à sélectionner)</label>
        <select id="setupSchoolSelect">
          <option value="">-- Choisir votre école --</option>
          ${schools.map(s => `<option value="${esc(s.id)}" data-name="${esc(s.name)}">${esc(s.name)}</option>`).join('')}
        </select>
        <small>Sélectionnez votre école pour créer votre classe.</small>
      </div>` : '';
    viewContainer.innerHTML = `
      <div class="card" style="border:2px solid #f59e0b;background:#fffbeb">
        <h3 style="color:#92400e">⚠️ Nouvelle année scolaire</h3>
        <p style="font-weight:700;color:#92400e">Veuillez sélectionner votre école et créer / choisir votre classe avant d'ajouter vos élèves.</p>
        ${schoolSelector}
        <div class="form-group">
          <label>Niveau de la classe</label>
          <select id="newClassLevel">
            <option value="CP1">CP1</option>
            <option value="CP2">CP2</option>
            <option value="CE1">CE1</option>
            <option value="CE2">CE2</option>
            <option value="CM1">CM1</option>
            <option value="CM2">CM2</option>
          </select>
        </div>
        <div class="form-group">
          <label>Nom de la classe (optionnel)</label>
          <input type="text" id="newClassName" placeholder="Ex: CM2 A">
        </div>
        <div class="form-group">
          <label>Division / Groupe</label>
          <select id="newClassDivision">
            <option value="">Classe unique</option>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
          </select>
          <small>« Classe unique » affiche « CP1 » ; « A » affiche « CP1 A ».</small>
        </div>
        <button class="btn" data-action="create-class" style="margin-top:8px">+ Créer ma classe</button>
        ${available.length > 0 ? `
          <hr style="margin:18px 0;border:none;border-top:1px solid #e2e8f0">
          <div class="form-group">
            <label>Ou choisir une classe existante (sans titulaire)</label>
            <select id="chooseClassSelect">
              <option value="">-- Sélectionner --</option>
              ${available.map(c => `<option value="${esc(c.id)}">${esc(formatClassName(c))}</option>`).join('')}
            </select>
          </div>
          <button class="btn secondary" data-action="choose-class">Choisir cette classe</button>
        ` : ''}
      </div>
    `;
  }

  async function createClass() {
    let schoolId = state.profile && state.profile.school_id;
    const setupSchoolSelect = viewContainer.querySelector('#setupSchoolSelect');
    if (!schoolId && setupSchoolSelect && setupSchoolSelect.value) {
      schoolId = setupSchoolSelect.value;
      const schoolName = setupSchoolSelect.selectedOptions[0]?.dataset?.name || '';
      if (state.profile) { state.profile.school_id = schoolId; state.profile.schoolName = schoolName; state.profile.ecole_nom = schoolName; }
      try { await supabase.from('profiles').update({ school_id: schoolId, ecole_id: schoolId, ecole_nom: schoolName }).eq('id', state.user.id); } catch (e) { /* ignore */ }
    }
    const level = (viewContainer.querySelector('#newClassLevel') && viewContainer.querySelector('#newClassLevel').value) || 'CP1';
    const division = ((viewContainer.querySelector('#newClassDivision') && viewContainer.querySelector('#newClassDivision').value) || '').trim().toUpperCase();
    const name = ((viewContainer.querySelector('#newClassName') && viewContainer.querySelector('#newClassName').value) || '').trim()
      || (division && division !== 'UNIQUE' ? `${level} ${division}` : level);
    if (!schoolId) { alert("Votre compte n'est rattaché à aucune école. Contactez le Chef CEB."); return; }
    const userId = state.user && state.user.id;

    // La classe existe-t-elle déjà dans l'école (même niveau + même nom canonique) ? → classe partagée
    const { data: existingList } = await supabase
      .from('classes')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: true })
      .limit(200);
    const existing = (existingList || []).find(cls =>
      String(cls.level || '').trim().toLowerCase() === level.toLowerCase() &&
      String(cls.name || '').trim().toLowerCase() === name.toLowerCase()
    );

    if (existing) {
      const ex = existing;
      await supabase.from('class_teachers').upsert(
        { class_id: ex.id, teacher_id: userId },
        { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
      );
      const coTitulaires = Array.from(new Set([...(ex.co_titulaires || []), userId].map(String)));
      await supabase.from('classes').update({ co_titulaires: coTitulaires }).eq('id', ex.id);
      await supabase.from('profiles').update({ class_id: ex.id, classe_id: ex.id }).eq('id', userId);
      if (state.profile) { state.profile.class_id = ex.id; state.profile.classe_id = ex.id; }
      localClass = ex;
      alert('Cette classe existe déjà dans votre école : vous êtes ajouté en co-titulaire (mêmes élèves et matières).');
      renderSubView('maclasse');
      return;
    }

    const { data: newClass, error } = await supabase.from('classes').insert({
      name, level, school_id: schoolId, titulaire_id: userId, year: state.activeSchoolYear || '2026-2027', subjects: []
    }).select().single();
    if (error) { alert('Erreur : ' + error.message); return; }
    if (newClass && newClass.id) {
      await supabase.from('class_teachers').upsert(
        { class_id: newClass.id, teacher_id: userId },
        { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
      );
      await supabase.from('profiles').update({ class_id: newClass.id }).eq('id', userId);
      if (state.profile) { state.profile.class_id = newClass.id; state.profile.division_classe = division && division !== 'UNIQUE' ? division : null; }
      localClass = newClass;
    } else {
      // Mode démo : pas d'id renvoyé par le mock
      localClass = { id: 'local-' + Date.now(), name, level, school_id: schoolId, titulaire_id: userId, year: state.activeSchoolYear || '2026-2027', subjects: [] };
    }
    renderSubView('maclasse');
  }

  async function chooseExistingClass() {
    const classId = (viewContainer.querySelector('#chooseClassSelect') && viewContainer.querySelector('#chooseClassSelect').value) || '';
    if (!classId) { alert('Sélectionnez une classe.'); return; }
    const userId = state.user && state.user.id;
    const { error } = await supabase.from('classes').update({ titulaire_id: userId }).eq('id', classId);
    if (error) { alert('Erreur : ' + error.message); return; }
    await supabase.from('class_teachers').upsert(
      { class_id: classId, teacher_id: userId },
      { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
    );
    await supabase.from('profiles').update({ class_id: classId }).eq('id', userId);
    if (state.profile) state.profile.class_id = classId;
    localClass = { id: classId };
    renderSubView('maclasse');
  }

  async function renderEleves() {
    const cls = await getMyClass();
    if (!cls) {
      return renderClassSetup();
    }
    const students = await cachedRows(cacheKeys.students(cls.id), () => supabase
      .from('students').select('*').eq('class_id', cls.id), refreshActiveView);

    const list = sortStudents(students || []);
    currentStudents = list;
    const isExamClassLevel = isExamClass(cls);
    const isCM2Class = String(cls.level || cls.niveau || cls.name || '').toUpperCase().includes('CM2');
    const extraColumnCount = (isExamClassLevel ? 2 : 0) + (isCM2Class ? 2 : 0);

    viewContainer.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:10px;flex-wrap:wrap">
          <h3 style="margin:0">Gestion des élèves — ${esc(formatClassName(cls))}</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-action="add-student">+ Ajouter un élève</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;max-width:520px">
          <input type="text" id="elevesSearchInput" aria-label="Rechercher un élève par nom ou prénom" placeholder="🔍 Rechercher un élève par nom ou prénom..." style="flex:1;min-width:220px">
          <button type="button" class="btn secondary small" data-clear-search="elevesSearchInput" aria-label="Effacer la recherche" style="display:none">✕</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Nom et prénoms</th><th>Sexe</th><th>Statut</th><th>EDF</th><th>Handicap</th>${isExamClassLevel ? '<th>Âge</th><th>Date de naissance</th>' : ''}${isCM2Class ? '<th>Lieu de naissance</th><th>Option CEP</th>' : ''}<th>Actions</th></tr></thead>
            <tbody id="elevesTableBody">
              ${list.map((s, i) => {
                const search = esc(`${s.full_name || ''} ${s.nom || ''} ${s.prenom || ''}`);
                return `
                <tr data-student-search-row data-search="${search}">
                  <td>${i + 1}</td>
                  <td>${s.gender === 'F' ? `<strong style="color:#dc2626">${esc(s.full_name)}</strong>` : `<strong>${esc(s.full_name)}</strong>`}</td>
                  <td>${s.gender === 'M' ? 'M' : 'F'}</td>
                  <td>${esc(studentStatusLabel(s))}</td>
                  <td>${s.edi ? 'Oui' : '—'}</td>
                  <td>${(() => { const t = String(s.type_handicap || '').trim().toUpperCase(); return ['DV','M','L','E'].includes(t) ? `<span style="display:inline-block;padding:1px 6px;border-radius:999px;background:#fee2e2;color:#b91c1c;font-weight:700;font-size:11px">[${esc(t)}]</span>` : (s.is_handicap || String(s.handicap||'').trim() ? '<span style="color:#64748b">Oui</span>' : '—'); })()}</td>
                  ${isExamClassLevel ? `<td>${esc(s.age ?? '—')}</td><td>${esc(s.date_naissance || '—')}</td>` : ''}
                  ${isCM2Class ? `<td>${esc(s.lieu_naissance || '—')}</td><td>${esc(s.option_cep || '—')}</td>` : ''}
                  <td>
                    <button class="btn small" data-action="edit-student" data-id="${esc(s.id)}">✏️</button>
                    <button class="btn small danger" data-action="delete-student" data-id="${esc(s.id)}">🗑</button>
                  </td>
                </tr>`;
              }).join('') || `<tr id="elevesEmptyRow" data-default-text="Aucun élève"><td colspan="${7 + extraColumnCount}">Aucun élève</td></tr>`}
              ${list.length ? `<tr id="elevesEmptyRowSearch" data-default-text="Aucun élève" style="display:none"><td colspan="${7 + extraColumnCount}">Aucun élève ne correspond à la recherche.</td></tr>` : ''}
            </tbody>
          </table>
        </div>
      </div>
    `;
    wireStudentSearch(viewContainer, '#elevesSearchInput', '[data-student-search-row]', '#elevesEmptyRow, #elevesEmptyRowSearch', 7 + extraColumnCount, 'Aucun élève ne correspond à la recherche.');
  }

  /* ------------------------------------------------------------------
   * Saisie élève par élève (mobile first)
   * Une seule carte à l'écran : navigation Précédent / Suivant, choix direct
   * de l'élève, liste verticale des matières et enregistrement immédiat dans
   * la même table `notes` que « Par matière » et « Tableau général ».
   * ------------------------------------------------------------------ */
  let notesMode = 'student';
  let studentCardIndex = 0;

  /* ------------------------------------------------------------------
   * Dictée vocale (🎤 Dicter les notes) — Saisie par élève uniquement
   * ------------------------------------------------------------------ */
  const dictation = {
    active: false,
    index: 0,
    recognition: null,
    restartTimer: null
  };

  function getSpeechRecognitionCtor() {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function dictationInputs() {
    return Array.from(viewContainer.querySelectorAll('#notesStudentPanel .student-subject-input'));
  }

  function setDictationButton() {
    const btn = viewContainer.querySelector('[data-action="dictate-notes"]');
    if (!btn) return;
    btn.textContent = dictation.active ? '⏹ Arrêter la dictée' : '🎤 Dicter les notes';
    btn.setAttribute('aria-pressed', dictation.active ? 'true' : 'false');
    btn.classList.toggle('secondary', !dictation.active);
    btn.style.background = dictation.active ? '#059669' : '';
    btn.style.borderColor = dictation.active ? '#059669' : '';
    btn.style.color = dictation.active ? '#fff' : '';
  }

  function highlightDictationInput() {
    const inputs = dictationInputs();
    inputs.forEach(input => input.classList.remove('dictation-active'));
    if (!dictation.active) return;
    if (!inputs.length || dictation.index >= inputs.length) {
      stopDictation();
      return;
    }
    if (dictation.index < 0) dictation.index = 0;
    const input = inputs[dictation.index];
    input.classList.add('dictation-active');
    try { input.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* navigateur ancien */ }
    try { input.focus({ preventScroll: true }); input.select(); } catch (e) { /* champ sans focus */ }
  }

  function stopDictation() {
    dictation.active = false;
    if (dictation.restartTimer) {
      window.clearTimeout(dictation.restartTimer);
      dictation.restartTimer = null;
    }
    const rec = dictation.recognition;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.stop(); } catch (e) { /* déjà arrêté */ }
    }
    dictation.recognition = null;
    viewContainer.querySelectorAll('.student-subject-input.dictation-active').forEach(input => input.classList.remove('dictation-active'));
    setDictationButton();
  }

  function parseSpokenGrade(text) {
    let raw = String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    raw = raw
      .replace(/\bvirgule\b/g, ',')
      .replace(/\bpoint\b/g, ',')
      .replace(/\s*,\s*/g, ',')
      .replace(/,/g, '.');
    const match = raw.match(/\d+(?:\.\d+)?/);
    if (!match) return null;
    const value = parseFloat(match[0]);
    return Number.isFinite(value) ? value : null;
  }

  function advanceDictation(step) {
    if (!dictation.active) return;
    const inputs = dictationInputs();
    if (!inputs.length) { stopDictation(); return; }
    const next = dictation.index + step;
    if (next >= inputs.length) {
      stopDictation();
      gradeToast('Dictée terminée. Vérifiez les notes puis enregistrez.');
      return;
    }
    dictation.index = Math.max(0, next);
    highlightDictationInput();
  }

  function applyDictationValue(value) {
    const inputs = dictationInputs();
    const input = inputs[dictation.index];
    if (!input) { stopDictation(); return; }
    const maxScale = Number(input.dataset.maxScale) || 10;
    if (!Number.isFinite(value) || value < 0 || value > maxScale) {
      gradeToast(`⛔ Note hors barème : la note doit être comprise entre 0 et ${maxScale}.`, true);
      return;
    }
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    advanceDictation(1);
  }

  function handleDictationPhrase(raw) {
    const phrase = String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9.,\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!phrase) return;
    const hasNumber = /\d/.test(phrase);
    if (!hasNumber && /\b(passer|suivant|passe|next)\b/.test(phrase)) {
      advanceDictation(1);
      return;
    }
    if (!hasNumber && /\b(corriger|retour|revenir|precedent|back)\b/.test(phrase)) {
      advanceDictation(-1);
      return;
    }
    const value = parseSpokenGrade(phrase);
    if (value == null) return;
    applyDictationValue(value);
  }

  function startDictation() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    const inputs = dictationInputs();
    if (!inputs.length) {
      gradeToast('Aucune matière à dicter dans cette carte.', true);
      return;
    }
    dictation.active = true;
    const focusedIndex = inputs.indexOf(document.activeElement);
    if (focusedIndex >= 0) {
      dictation.index = focusedIndex;
    } else {
      const firstEmpty = inputs.findIndex(input => String(input.value).trim() === '');
      dictation.index = firstEmpty >= 0 ? firstEmpty : 0;
    }
    const rec = new Ctor();
    rec.lang = 'fr-FR';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = event => {
      if (!dictation.active) return;
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result || !result.isFinal) continue;
        handleDictationPhrase(result[0] && result[0].transcript ? result[0].transcript : '');
      }
    };
    rec.onerror = event => {
      const code = event && event.error ? event.error : '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        gradeToast('Micro refusé. Autorisez le microphone dans le navigateur.', true);
        stopDictation();
      }
    };
    rec.onend = () => {
      if (!dictation.active) return;
      dictation.restartTimer = window.setTimeout(() => {
        if (!dictation.active || !dictation.recognition) return;
        try { dictation.recognition.start(); } catch (e) { /* déjà démarré */ }
      }, 250);
    };
    dictation.recognition = rec;
    setDictationButton();
    highlightDictationInput();
    try { rec.start(); } catch (e) { /* micro indisponible */ }
  }

  function currentCardStudents() {
    return Array.isArray(currentStudents) ? currentStudents : [];
  }

  /** Case de la grille récapitulative (source de vérité des valeurs). */
  function findCardGradeInput(studentId, subjectId) {
    const recap = viewContainer.querySelector(`[data-student-row="${studentId}"] .grade-input[data-subject="${subjectId}"]`);
    if (recap) return recap;
    return viewContainer.querySelector(`.grade-input[data-student="${studentId}"][data-subject="${subjectId}"]`);
  }

  /** Total, barème cumulé et moyenne /10 d'un élève. */
  function studentCardTotals(studentId) {
    const subjects = Array.isArray(currentSubjects) ? currentSubjects : [];
    let points = 0;
    let max = 0;
    let graded = 0;
    subjects.forEach(sub => {
      const input = findCardGradeInput(studentId, sub.id);
      const raw = input ? String(input.value == null ? '' : input.value).trim() : '';
      const subMax = Number(gradeMaxScale(sub.max)) || 10;
      max += subMax;
      const num = parseFloat(raw.replace(',', '.'));
      if (raw !== '' && Number.isFinite(num)) {
        points += num;
        graded += 1;
      }
    });
    const avg = max > 0 ? (points / max) * 10 : 0;
    return { points, max, graded, avg };
  }

  function formatCardNumber(value) {
    const num = Number(value) || 0;
    return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
  }

  function updateStudentCardSummary() {
    const pill = viewContainer.querySelector('[data-student-summary]');
    const student = currentCardStudents()[studentCardIndex];
    if (!pill || !student) return;
    const totals = studentCardTotals(student.id);
    pill.textContent = `Total : ${formatCardNumber(totals.points)} / ${formatCardNumber(totals.max)} • Moyenne : ${totals.avg.toFixed(2)} / 10`;
  }

  function updateStudentCardProgress() {
    const node = viewContainer.querySelector('[data-student-progress]');
    if (!node) return;
    const list = currentCardStudents();
    const done = list.filter(student => studentCardTotals(student.id).graded > 0).length;
    node.textContent = `Progression : ${done} / ${list.length} élèves saisis`;
  }

  /** Recopie les notes de la carte dans les deux autres modes (même note). */
  function syncStudentCardToCopies() {
    viewContainer.querySelectorAll('.student-subject-input').forEach(cardInput => {
      const studentId = cardInput.dataset.student;
      const subjectId = cardInput.dataset.subject;
      if (!studentId || !subjectId) return;
      viewContainer
        .querySelectorAll(`.grade-input[data-student="${studentId}"][data-subject="${subjectId}"]:not(.student-subject-input)`)
        .forEach(other => {
          if (other.value !== cardInput.value) other.value = cardInput.value;
        });
    });
  }

  function renderStudentCard(index = studentCardIndex) {
    const panel = viewContainer.querySelector('#notesStudentPanel');
    if (!panel) return;
    const list = currentCardStudents();
    if (!list.length) {
      panel.innerHTML = '<div class="student-card"><p style="margin:0;color:#64748b">Aucun élève dans cette classe.</p></div>';
      return;
    }
    const total = list.length;
    const position = Math.max(0, Math.min(Number(index) || 0, total - 1));
    studentCardIndex = position;
    const student = list[position];
    const subjects = Array.isArray(currentSubjects) ? currentSubjects : [];
    const isGirl = isFemaleStudent(student);
    const fullName = student.full_name || `${student.nom || ''} ${student.prenom || ''}`.trim();

    const subjectRows = subjects.map((sub, i) => {
      const source = findCardGradeInput(student.id, sub.id);
      const value = source ? String(source.value == null ? '' : source.value) : '';
      const maxScale = gradeMaxScale(sub.max);
      const girlStyle = isGirl ? ' style="color:#dc2626"' : '';
      return `<div class="student-subject-row">
        <span>${i + 1}. ${esc(sub.name)}<small>Note sur /${esc(maxScale)}</small></span>
        <input type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${maxScale}" data-max-scale="${maxScale}" data-subject-name="${esc(sub.name)}" value="${esc(value)}" class="grade-input student-subject-input" data-student="${esc(student.id)}" data-subject="${esc(sub.id)}"${girlStyle}>
      </div>`;
    }).join('');

    const speechSupported = !!getSpeechRecognitionCtor();
    panel.innerHTML = `
      <div class="student-card">
        <style>
          .student-subject-input.dictation-active { border:2px solid #059669 !important; background:#ecfdf5 !important; box-shadow:0 0 0 3px rgba(5,150,105,.25) !important; outline:none !important; }
        </style>
        ${speechSupported ? `<div class="no-print" style="display:flex;justify-content:flex-end;margin-bottom:8px">
          <button type="button" class="btn ${dictation.active ? '' : 'secondary'}" data-action="dictate-notes" aria-pressed="${dictation.active ? 'true' : 'false'}" style="margin:0;${dictation.active ? 'background:#059669;border-color:#059669;color:#fff;' : ''}">${dictation.active ? '⏹ Arrêter la dictée' : '🎤 Dicter les notes'}</button>
        </div>` : ''}
        <div class="student-card__nav">
          <button type="button" class="btn secondary student-card__navbtn" data-action="student-card-prev"${position === 0 ? ' disabled' : ''}>‹ Précédent</button>
          <span class="student-card__pill">Élève ${position + 1} / ${total}</span>
          <button type="button" class="btn secondary student-card__navbtn" data-action="student-card-next"${position === total - 1 ? ' disabled' : ''}>Suivant ›</button>
        </div>
        <div class="student-card__head">
          <div class="student-card__identity">
            <strong class="student-card__name">${esc(fullName)}</strong>
            <span class="student-card__gender ${isGirl ? 'is-f' : 'is-m'}">${isGirl ? 'F' : 'M'}</span>
          </div>
          <select class="student-card__select" data-student-jump aria-label="Choisir un élève">
            ${list.map((s, i) => `<option value="${i}"${i === position ? ' selected' : ''}>${i + 1}. ${esc(s.full_name || '')}</option>`).join('')}
          </select>
          <span class="student-card__summary" data-student-summary>Total : 0 / 0 • Moyenne : 0.00 / 10</span>
        </div>
        <div class="student-card__subjects">
          ${subjectRows || '<p style="margin:0;color:#64748b">Aucune matière. Ajoutez d’abord les matières de la classe.</p>'}
        </div>
        <button type="button" class="student-save-btn" data-action="save-student-next">Enregistrer &amp; Élève suivant →</button>
        <div class="student-card__progress" data-student-progress></div>
      </div>`;
    updateStudentCardSummary();
    updateStudentCardProgress();
    if (dictation.active) highlightDictationInput();
  }

  function setNotesMode(mode) {
    const nextMode = mode === 'table' ? 'table' : (mode === 'subject' ? 'subject' : 'student');
    if (dictation.active && nextMode !== 'student') stopDictation();
    if (notesMode === 'student' && nextMode !== 'student') {
      // Une seule copie des notes à la fois : la carte est retirée du DOM pour
      // qu'une ancienne valeur ne masque jamais la saisie du tableau général.
      syncStudentCardToCopies();
      const previousPanel = viewContainer.querySelector('#notesStudentPanel');
      if (previousPanel) previousPanel.innerHTML = '';
    }
    notesMode = nextMode;
    viewContainer.querySelectorAll('[data-notes-mode]').forEach(button => {
      const on = button.dataset.notesMode === notesMode;
      button.classList.toggle('active', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const panels = {
      student: viewContainer.querySelector('#notesStudentPanel'),
      subject: viewContainer.querySelector('#notesSubjectPanel'),
      table: viewContainer.querySelector('#notesTablePanel')
    };
    Object.keys(panels).forEach(key => {
      if (panels[key]) panels[key].style.display = key === notesMode ? '' : 'none';
    });
    if (notesMode === 'student') renderStudentCard(studentCardIndex);
    refreshNotesProgress();
  }

  function moveStudentCard(step) {
    const list = currentCardStudents();
    if (!list.length) return;
    syncStudentCardToCopies();
    const target = Math.max(0, Math.min(studentCardIndex + step, list.length - 1));
    if (target === studentCardIndex) return;
    recomputeAverages();
    refreshNotesDirtyState();
    renderStudentCard(target);
    refreshNotesProgress();
  }

  /** Enregistre les notes de l'élève affiché puis passe à l'élève suivant. */
  async function saveStudentCardAndNext() {
    const student = currentCardStudents()[studentCardIndex];
    if (!student) return;
    if (isSaving) return;
    if (blockLockedYear('les notes')) return;
    const term = parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10) || 1;
    const button = viewContainer.querySelector('[data-action="save-student-next"]');
    const cardInputs = Array.from(viewContainer.querySelectorAll(`.student-subject-input[data-student="${student.id}"]`));

    for (const input of cardInputs) {
      if (String(input.value).trim() === '') continue;
      if (!gradeWithinScale(input.value, input.dataset.maxScale)) {
        gradeToast(`⛔ Saisie refusée : la note de ${input.dataset.subjectName || 'Matière'} doit être comprise entre 0 et ${gradeMaxScale(input.dataset.maxScale)} !`, true);
        input.focus();
        return;
      }
    }

    const entries = [];
    cardInputs.forEach(input => {
      const raw = String(input.value == null ? '' : input.value).trim();
      if (raw === '') return;
      const sub = (currentSubjects || []).find(s => String(s.id) === String(input.dataset.subject));
      entries.push({
        eleveId: student.id,
        matiereId: input.dataset.subject,
        note: parseFloat(raw.replace(',', '.')),
        bareme: sub ? sub.max : input.dataset.maxScale,
        subjectName: sub ? sub.name : (input.dataset.subjectName || 'Matière')
      });
    });

    syncStudentCardToCopies();
    if (!entries.length) {
      gradeToast('Aucune note à enregistrer pour cet élève.');
      moveStudentCard(1);
      return;
    }

    isSaving = true;
    if (button) { button.disabled = true; button.textContent = 'Enregistrement…'; }
    try {
      // La matière doit exister dans Supabase avant la note (même règle que
      // l'enregistrement global). L'identifiant local est remplacé par l'UUID.
      try {
        await ensureSubjectsPersistedForEntries(entries, term, '.student-subject-input', editedNotesKeys);
      } catch (subjectError) {
        gradeErrorBanner(subjectError);
        return;
      }
      const result = await saveNotesBatch(entries, {
        classeId: currentClass ? currentClass.id : null,
        trimestre: term
      });
      if (result && result.ok) {
        applySavedNotesToInputs(entries, term);
        clearGradeDraft(notesDraftKeyFor(term));
        showNotesDraftBanner(0);
        const saved = result.saved || entries.length;
        gradeToast(`✅ ${saved} note(s) enregistrée(s) pour ${student.full_name || 'cet élève'}.`);
        moveStudentCard(1);
      } else {
        const message = result && result.error ? (result.error.message || String(result.error)) : 'Échec de l’enregistrement';
        gradeErrorBanner(message);
      }
    } catch (error) {
      gradeErrorBanner(error);
    } finally {
      isSaving = false;
      if (button && button.isConnected) {
        button.disabled = false;
        button.textContent = 'Enregistrer & Élève suivant →';
      }
      refreshNotesDirtyState();
      refreshNotesProgress();
    }
  }

  async function renderNotes() {
    const cls = await getMyClass();
    if (!cls) {
      return renderClassSetup();
    }
    if (dictation.active) stopDictation();
    myClassLevel = cls.level || null;
    updateExamBlancNav();
    currentClass = cls;
    const [subjects, students] = await Promise.all([
      getSubjectsForClass(cls),
      cachedRows(cacheKeys.students(cls.id), () => loadAllClassStudents(cls), refreshActiveView)
    ]);
    currentSubjects = subjects;

    const list = sortStudents(students || []);
    currentStudents = list;

    const girlRowStyle = 'color:#dc2626;font-weight:600;';
    const girlInputStyle = 'color:#dc2626;font-weight:600;';
    const splitName = (fullName) => {
      const parts = String(fullName || '').trim().split(/\s+/);
      return { nom: parts[0] || '', prenom: parts.slice(1).join(' ') };
    };
    const entryRows = (subject) => {
      const rows = list.map((s, i) => {
        const isGirl = isFemaleStudent(s);
        const st = isGirl ? girlRowStyle : '';
        const inputStyle = isGirl ? ` style="${girlInputStyle}"` : '';
        const maxScale = gradeMaxScale(subject && subject.max);
        const { nom, prenom } = splitName(s.full_name);
        const search = esc(`${s.full_name || ''} ${nom} ${prenom}`);
        return `
          <tr data-entry-row="${esc(s.id)}" data-student-search-row data-search="${search}" data-gender="${esc(s.gender)}">
            <td style="${st}">${i + 1}</td>
            <td style="${st}">${esc(nom)}</td>
            <td style="${st}">${esc(prenom)}</td>
            <td style="${st}">${s.gender === 'M' ? 'M' : 'F'}</td>
            <td style="${st}"><input type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${maxScale}" data-max-scale="${maxScale}" data-subject-name="${esc(subject ? subject.name : 'Matière')}" value="" class="grade-input" data-student="${esc(s.id)}" data-subject="${esc(subject ? subject.id : '')}"${inputStyle}></td>
          </tr>`;
      }).join('');
      if (!rows) return '<tr id="notesEmptyRow" data-default-text="Aucun élève"><td colspan="5">Aucun élève</td></tr>';
      return rows + '<tr id="notesEmptyRow" data-default-text="Aucun élève" style="display:none"><td colspan="5">Aucun élève ne correspond à la recherche.</td></tr>';
    };

    const initialSubject = subjects[0] || null;
    viewContainer.innerHTML = `
      <div class="card">
        ${guideBannerHTML({ key: 'notes', text: 'entrez une note puis « Suivant » : le curseur passe seul à l’élève suivant.' })}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <h3 style="margin:0">Cahier de notes — ${esc(formatClassName(cls))}</h3>
          <span class="year-term-badge term-${activeTerm}" data-active-term>${termLabel(activeTerm)}</span>
        </div>
        <div class="notes-mode-bar no-print" role="tablist" aria-label="Mode de saisie des notes">
          <button type="button" class="notes-mode-btn active" role="tab" aria-selected="true" data-notes-mode="student">👤 Saisie par élève</button>
          <button type="button" class="notes-mode-btn" role="tab" aria-selected="false" data-notes-mode="subject">Par matière</button>
          <button type="button" class="notes-mode-btn" role="tab" aria-selected="false" data-notes-mode="table">Tableau général</button>
        </div>
        <div id="notesDraftBanner" class="no-print" style="display:none;margin:0 0 10px;padding:10px 12px;border:1px solid #f59e0b;border-radius:8px;background:#fffbeb;color:#92400e;font-weight:600"></div>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:180px">
            <label>Trimestre</label>
            <select id="termSelect">
              <option value="1">1er Trimestre</option>
              <option value="2">2e Trimestre</option>
              <option value="3">3e Trimestre</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:240px">
            <label>Matière à noter</label>
            <select id="subjectSelect">
              ${subjects.map((s, idx) => `<option value="${esc(s.id)}"${idx === 0 ? ' selected' : ''}>${esc(s.name)} (/ ${esc(s.max)})</option>`).join('') || '<option value="">Aucune matière</option>'}
            </select>
          </div>
          <button class="btn secondary" data-action="go-matieres" style="margin-bottom:2px">📚 Gérer les matières</button>
          <button class="btn secondary" data-action="preview-notes" style="margin-bottom:2px">📄 Exporter en PDF</button>
          <button class="btn secondary" data-action="preview-notes" style="margin-bottom:2px">👁️ Aperçu</button>
          <button class="btn secondary" data-action="share-pdf" style="margin-bottom:2px">📤 Partager le PDF</button>
          <button class="btn" data-action="export-notes-xlsx" style="margin-bottom:2px;background:#16a34a;color:#fff">📥 Exporter en Excel</button>
          <button class="btn secondary" data-action="preview-notes-ranked" style="margin-bottom:2px">🏆 Cahier classé (1er → dernier)</button>
        </div>

        <div id="notesStudentPanel" style="display:none"></div>
        <div id="notesSubjectPanel" style="display:none">
        <h4 style="margin:18px 0 6px;font-size:15px">✍️ Saisie rapide — <span id="entrySubjectLabel">${esc(initialSubject ? initialSubject.name + ' (/ ' + initialSubject.max + ')' : '')}</span></h4>
        <div class="no-print sticky-grade-toolbar" style="position:sticky;top:8px;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:8px 0 10px;padding:8px 10px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 2px 8px rgba(15,23,42,.08)">
          <div style="display:flex;gap:8px;align-items:center;flex:1 1 320px;max-width:520px;min-width:0">
            <input type="text" id="notesSearchInput" aria-label="Rechercher un élève par nom ou prénom" placeholder="🔍 Rechercher un élève par nom ou prénom..." style="flex:1;min-width:0;width:100%">
            <button type="button" class="btn secondary small" data-clear-search="notesSearchInput" aria-label="Effacer la recherche" style="display:none">✕</button>
          </div>
          <button class="btn" data-action="save-all-notes" id="saveNotesBtn" style="margin:0;white-space:nowrap">💾 Enregistrer les notes</button>
          <div class="filter-pills no-print" id="notesFilterPills" role="group" aria-label="Filtrer les élèves">
            <button type="button" class="filter-pill active" data-notes-filter="all">Tous</button>
            <button type="button" class="filter-pill" data-notes-filter="M">Garçons</button>
            <button type="button" class="filter-pill" data-notes-filter="F">Filles</button>
            <button type="button" class="filter-pill" data-notes-filter="missing">Non notés</button>
          </div>
        </div>
        <div id="gradeProgress" class="grade-progress no-print" aria-label="Progression des notes par matière"></div>
        <div class="table-wrap">
          <table id="gradeEntryTable">
            <thead>
              <tr>
                <th>N°</th>
                <th>Nom</th>
                <th>Prénom</th>
                <th>Sexe</th>
                <th id="entryNoteHeader">Note${initialSubject ? ' — ' + esc(initialSubject.name) + ' (/ ' + esc(initialSubject.max) + ')' : ''}</th>
              </tr>
            </thead>
            <tbody id="gradeEntryBody">${entryRows(initialSubject)}</tbody>
          </table>
        </div>

        </div>
        <div id="notesTablePanel" style="display:none">
        <h4 style="margin:22px 0 6px;font-size:15px">📊 Tableau récapitulatif des notes</h4>
        <div class="table-wrap" style="margin-top:6px">
          <table>
            <thead>
              <tr>
                <th>N°</th>
                <th>Élève</th>
                <th>Sexe</th>
                ${subjects.map(s => `<th>${esc(s.name)} <span style="font-weight:400;color:#64748b">(/${esc(s.max)})</span></th>`).join('')}
                <th class="term-col">Total</th>
                <th class="term-col">Moyenne /10</th>
                <th class="term-col">Rang</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((s, i) => {
                const st = s.gender === 'F' ? girlRowStyle : '';
                const nameCell = `<strong>${esc(s.full_name)}</strong>${s.status === 'A' ? ' <span style="color:#64748b;font-weight:700">(A)</span>' : ''}`;
                const search = esc(`${s.full_name || ''} ${s.nom || ''} ${s.prenom || ''}`);
                return `
                <tr data-student-row="${esc(s.id)}" data-student-search-row data-search="${search}" data-gender="${esc(s.gender)}">
                  <td style="${st}">${i + 1}</td>
                  <td style="${st}">${nameCell}</td>
                  <td style="${st}">${s.gender === 'M' ? 'M' : 'F'}</td>
                  ${subjects.map(sub => {
                    const maxScale = gradeMaxScale(sub.max);
                    return `<td style="${st}"><input type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${maxScale}" data-max-scale="${maxScale}" data-subject-name="${esc(sub.name)}" value="" class="grade-input" data-student="${esc(s.id)}" data-subject="${esc(sub.id)}"${isFemaleStudent(s) ? ` style="${girlInputStyle}"` : ''}></td>`;
                  }).join('')}
                  <td class="total-cell term-col" style="font-weight:700;${st}">—</td>
                  <td class="moyenne-cell term-col" style="font-weight:700;${st}">—</td>
                  <td class="rang-cell term-col" style="font-weight:700;${st}">—</td>
                </tr>`;
              }).join('') || `<tr id="notesSummaryEmptyRow" data-default-text="Aucun élève"><td colspan="${subjects.length + 6}">Aucun élève</td></tr>`}
              ${list.length ? `<tr id="notesSummaryEmptyRow" data-default-text="Aucun élève" style="display:none"><td colspan="${subjects.length + 6}">Aucun élève ne correspond à la recherche.</td></tr>` : ''}
            </tbody>
          </table>
        </div>
        </div>
      </div>
    `;

    const termSelect = viewContainer.querySelector('#termSelect');
    const subjectSelect = viewContainer.querySelector('#subjectSelect');
    if (termSelect) {
      applyTermTheme(termSelect.value);
      await loadGradesIntoInputs(list, subjects, termSelect.value);
      // Persistance du trimestre dans localStorage
      const savedTerm = localStorage.getItem('bagre_active_trimestre');
      if (savedTerm && /^[123]$/.test(savedTerm)) {
        termSelect.value = savedTerm;
        setHeaderTerm(savedTerm);
        await loadGradesIntoInputs(list, subjects, savedTerm);
      } else {
        setHeaderTerm(termSelect.value);
      }
      termSelect.addEventListener('change', async () => {
        const term = termSelect.value;
        localStorage.setItem('bagre_active_trimestre', term);
        setHeaderTerm(term);
        applyTermTheme(term);
        await loadGradesIntoInputs(list, subjects, term);
        renderStudentCard(studentCardIndex);
        refreshNotesProgress();
      });
    }
    refreshNotesProgress();
    if (subjectSelect) {
      subjectSelect.addEventListener('change', () => {
        const sub = subjects.find(s => s.id === subjectSelect.value) || null;
        const label = viewContainer.querySelector('#entrySubjectLabel');
        if (label) label.textContent = sub ? `${sub.name} (/ ${sub.max})` : '';
        const header = viewContainer.querySelector('#entryNoteHeader');
        if (header) header.textContent = sub ? `Note — ${sub.name} (/ ${sub.max})` : 'Note';
        const body = viewContainer.querySelector('#gradeEntryBody');
        if (body) {
          body.innerHTML = entryRows(sub);
        }
        wireStudentSearch(viewContainer, '#notesSearchInput', '#gradeEntryBody [data-student-search-row], [data-student-row]', '#notesEmptyRow, #notesSummaryEmptyRow', null, 'Aucun élève ne correspond à la recherche.');
        const pills = viewContainer.querySelector('#notesFilterPills');
        if (pills) {
          pills.querySelectorAll('[data-notes-filter]').forEach((item, index) => item.classList.toggle('active', index === 0));
        }
        wireNotesFilterPills();
        loadGradesIntoInputs(list, subjects, viewContainer.querySelector('.term-tab.active')?.dataset.term || '1');
        recomputeAverages();
        refreshNotesProgress();
      });
    }
    wireStudentSearch(viewContainer, '#notesSearchInput', '#gradeEntryBody [data-student-search-row], [data-student-row]', '#notesEmptyRow, #notesSummaryEmptyRow', null, 'Aucun élève ne correspond à la recherche.');
    wireNotesFilterPills();
    recomputeAverages();
    studentCardIndex = 0;
    setNotesMode('student');
  }

  function rebuildNotesSnapshot(allNotes, eleveKey, matKey, noteKey, termKey) {
    const next = new Map();
    const studentAliases = ['eleve_id', 'student_id'];
    const subjectAliases = ['matiere_id', 'subject_id'];
    (allNotes || []).forEach(note => {
      const rawTerm = note[termKey] != null
        ? note[termKey]
        : (note.trimestre != null ? note.trimestre : note.trimester);
      const noteTerm = parseInt(rawTerm, 10) || 1;
      const rawValue = note[noteKey] != null
        ? note[noteKey]
        : (note.note != null ? note.note : note.valeur);
      const token = gradeValueToken(rawValue);
      // Indexe toutes les paires d'alias : une note écrite avec
      // `student_id`/`subject_id` par un co-titulaire est retrouvée même si
      // la lecture privilégie `eleve_id`/`matiere_id`.
      studentAliases.forEach(studentCol => {
        subjectAliases.forEach(subjectCol => {
          const studentId = note[studentCol];
          const subjectId = note[subjectCol];
          if (studentId == null || subjectId == null) return;
          next.set(gradeSnapshotKey(studentId, subjectId, noteTerm), token);
        });
      });
    });
    // Une note qui vient d'être enregistrée reste affichée tant que la
    // relecture réseau ne l'a pas encore renvoyée (latence de réplication).
    const now = Date.now();
    Array.from(pendingSavedGrades.entries()).forEach(([key, info]) => {
      if (!info || now - info.at > PENDING_SAVED_GRADES_TTL) {
        pendingSavedGrades.delete(key);
        return;
      }
      const fetched = next.get(key);
      if (fetched !== undefined && fetched === info.token) {
        pendingSavedGrades.delete(key);
        return;
      }
      if (fetched === undefined || fetched === '') next.set(key, info.token);
      else pendingSavedGrades.delete(key);
    });
    savedGradesSnapshot = next;
  }

    /** Met à jour les pastilles « matière : notés/total ». */
  function refreshNotesProgress() {
    const host = viewContainer.querySelector('#gradeProgress');
    if (!host) return;
    const rows = Array.from(viewContainer.querySelectorAll('[data-student-row]'));
    const progress = computeGradeProgress(currentSubjects || [], rows, (row, subjectId) => {
      const input = row.querySelector(`.grade-input[data-subject="${subjectId}"]`);
      return input ? input.value : '';
    });
    host.innerHTML = gradeProgressHTML(progress);
  }

  function refreshNotesDirtyState() {
    const term = parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10) || 1;
    const dirty = collectDirtyGradeGroups({
      root: viewContainer,
      selector: '.grade-input',
      scope: term,
      snapshot: savedGradesSnapshot
    });
    applyDirtyGradeState({ root: viewContainer, selector: '.grade-input', scope: term, dirty });
    updateSaveNotesBadge(viewContainer.querySelector('#saveNotesBtn'), dirty.length);
    setUnsavedGradesGuard({ active: dirty.length > 0 });
    return dirty;
  }

  function notesDraftKeyFor(term) {
    const cls = currentClass || {};
    const schoolYear = cls.year || cls.annee_scolaire || state.activeSchoolYear || '';
    return gradeDraftKey(cls.id, term, schoolYear);
  }

  function showNotesDraftBanner(count) {
    const banner = viewContainer.querySelector('#notesDraftBanner');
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
   * Enregistre immédiatement dans localStorage la note saisie (aucune requête
   * réseau). Le brouillon est indexé par classe + trimestre + année scolaire.
   */
  function persistNotesDraftFromInput(input) {
    if (!currentClass || !input || !input.dataset.student || !input.dataset.subject) return;
    const term = parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10) || 1;
    const draftKey = notesDraftKeyFor(term);
    const draft = readGradeDraft(draftKey);
    const snapshotKey = gradeSnapshotKey(input.dataset.student, input.dataset.subject, term);
    const next = gradeValueToken(input.value);
    const previous = gradeValueToken(savedGradesSnapshot.get(snapshotKey) ?? '');
    if (next !== '' && next !== previous) draft[snapshotKey] = next;
    else delete draft[snapshotKey];
    writeGradeDraft(draftKey, draft);
  }

  /**
   * Marque explicitement la cellule éditée par l'enseignant courant
   * (`dataset.dirty = 'true'`) et l'ajoute à l'ensemble des notes à envoyer.
   * Les copies de la même case (saisie rapide + tableau récapitulatif) sont
   * synchronisées pour qu'une seule valeur fasse foi.
   */
  function markNotesInputEdited(input) {
    if (!input || !input.dataset.student || !input.dataset.subject) return;
    const term = parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10) || 1;
    const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, term);
    const copies = viewContainer.querySelectorAll(`.grade-input[data-student="${input.dataset.student}"][data-subject="${input.dataset.subject}"]`);
    if (input.dataset.gradeRejected === '1' || input.dataset.lockedByOther === '1') {
      editedNotesKeys.delete(key);
      copies.forEach(inp => { delete inp.dataset.dirty; });
      return;
    }
    const saved = gradeValueToken(savedGradesSnapshot.get(key) ?? '');
    const next = gradeValueToken(input.value);
    const edited = next !== saved;
    if (edited) editedNotesKeys.add(key);
    else editedNotesKeys.delete(key);
    copies.forEach(inp => {
      if (edited) inp.dataset.dirty = 'true';
      else delete inp.dataset.dirty;
    });
  }

  /** Même logique pour la fiche de saisie des évaluations. */
  function markEvalInputEdited(input) {
    if (!input || !input.dataset.student || !input.dataset.subject) return;
    const term = evalTerm || 1;
    const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, term);
    if (input.dataset.gradeRejected === '1' || input.dataset.lockedByOther === '1') {
      editedEvalKeys.delete(key);
      delete input.dataset.dirty;
      return;
    }
    const saved = gradeValueToken(savedGradesSnapshot.get(key) ?? '');
    const next = gradeValueToken(input.value);
    if (next !== saved) {
      editedEvalKeys.add(key);
      input.dataset.dirty = 'true';
    } else {
      editedEvalKeys.delete(key);
      delete input.dataset.dirty;
    }
  }

  /**
   * Affiche immédiatement dans les cases les valeurs qui viennent d'être
   * enregistrées, sans attendre la relecture réseau. La note ne disparaît donc
   * jamais de la cellule après le clic sur « Enregistrer les notes ».
   */
  function applySavedNotesToInputs(entries, term, selector = '.grade-input', editedKeys = editedNotesKeys) {
    const scope = parseInt(term, 10) || 1;
    (entries || []).forEach(entry => {
      if (!entry) return;
      const studentId = entry.eleveId != null
        ? entry.eleveId
        : (entry.eleve_id != null ? entry.eleve_id : entry.student_id);
      const subjectId = entry.matiereId != null
        ? entry.matiereId
        : (entry.matiere_id != null ? entry.matiere_id : entry.subject_id);
      const note = entry.note != null ? entry.note : entry.valeur;
      if (studentId == null || subjectId == null || note == null) return;
      const key = gradeSnapshotKey(studentId, subjectId, scope);
      savedGradesSnapshot.set(key, gradeValueToken(note));
      pendingSavedGrades.set(key, { token: gradeValueToken(note), value: note, at: Date.now() });
      if (editedKeys && typeof editedKeys.delete === 'function') editedKeys.delete(key);
      viewContainer
        .querySelectorAll(`${selector}[data-student="${studentId}"][data-subject="${subjectId}"]`)
        .forEach(input => {
          input.value = note;
          input.style.border = '';
          delete input.dataset.gradeRejected;
          delete input.dataset.dirty;
        });
    });
  }

  async function isGradeEditorForClass(cls) {
    if (!cls) return false;
    const userIds = Array.from(new Set([
      state.user?.id,
      actualProfile.id,
      state.profile?.id
    ].filter(Boolean).map(String)));
    if (!userIds.length) return false;

    const assignedTeacherIds = [
      cls.teacher_id,
      cls.titulaire_id
    ].filter(Boolean).map(String);
    const assignedClassIds = [
      actualProfile.class_id,
      actualProfile.classe_id,
      state.profile?.class_id,
      state.profile?.classe_id
    ].filter(Boolean).map(String);
    if (
      assignedTeacherIds.some(id => userIds.includes(id))
      || assignedClassIds.includes(String(cls.id))
    ) return true;

    const directorSchoolIds = [
      actualProfile.school_id,
      actualProfile.ecole_id,
      state.profile?.school_id,
      state.profile?.ecole_id
    ].filter(Boolean).map(String);
    const classSchoolId = String(cls.school_id || cls.ecole_id || '');
    if (
      (actualProfile.role === 'directeur' || state.profile?.role === 'directeur')
      && classSchoolId
      && directorSchoolIds.includes(classSchoolId)
    ) return true;

    const { data: links, error } = await supabase.from('class_teachers')
      .select('teacher_id').eq('class_id', cls.id);
    if (error) throw error;
    return (links || []).some(link => userIds.includes(String(link.teacher_id || '')));
  }

  async function loadGradesIntoInputs(students, subjects, term) {
    const termValue = parseInt(term, 10) || 1;
    const clearInputs = () => {
      viewContainer.querySelectorAll('.grade-input').forEach(i => {
        i.value = '';
        i.style.border = '';
        delete i.dataset.gradeRejected;
        delete i.dataset.dirty;
      });
    };
    if (!currentClass || !students.length || !subjects.length) {
      clearInputs();
      savedGradesSnapshot = new Map();
      editedNotesKeys = new Set();
      showNotesDraftBanner(0);
      recomputeAverages();
      refreshNotesDirtyState();
      return;
    }

    // Lecture unique et partagée avec les bulletins et la Fiche Synthèse :
    // alias de colonnes, trimestre souple (1 / T1 / 1er Trimestre) et valeur
    // `note ?? valeur ?? score`. Le filtre élève garantit qu'aucune note d'une
    // autre classe n'est affichée.
    let loadedNotes;
    try {
      loadedNotes = await loadClassNotes(supabase, currentClass.id, students, termValue);
    } catch (error) {
      // Ne jamais vider une case visible à cause d'une simple erreur réseau.
      refreshNotesDirtyState();
      return;
    }

    // Le snapshot couvre les deux jeux d'alias pour ne jamais croire qu'une
    // note partagée est vide.
    rebuildNotesSnapshot(loadedNotes, 'eleve_id', 'matiere_id', 'note', 'trimestre');

    const map = new Map();
    loadedNotes.forEach(n => {
      if (n.eleve_id == null || n.matiere_id == null) return;
      map.set(`${String(n.eleve_id)}:${String(n.matiere_id)}`, n);
    });

    viewContainer.querySelectorAll('.grade-input').forEach(input => {
      input.value = '';
      input.style.border = '';
      delete input.dataset.gradeRejected;
      delete input.dataset.dirty;
      const key = `${String(input.dataset.student)}:${String(input.dataset.subject)}`;
      const n = map.get(key);
      let value = n ? n.note : null;
      // La note vient peut-être d'être enregistrée mais la relecture réseau ne
      // la renvoie pas encore : on garde la valeur affichée.
      if (value === undefined || value === null) {
        const recent = pendingSavedGrades.get(gradeSnapshotKey(input.dataset.student, input.dataset.subject, termValue));
        if (recent && (Date.now() - recent.at) <= PENDING_SAVED_GRADES_TTL) value = recent.value;
      }
      input.value = (value !== undefined && value !== null) ? value : '';
      const cell = input.parentElement;
      const oldIndicator = cell && cell.querySelector('.grade-lock-indicator');
      if (oldIndicator) oldIndicator.remove();
      input.readOnly = false;
      input.disabled = false;
      input.removeAttribute('title');
      input.style.backgroundColor = '';
      const student = students.find(item => String(item.id) === String(input.dataset.student));
      input.style.color = student && isFemaleStudent(student) ? '#dc2626' : '';
      input.style.cursor = '';
      delete input.dataset.lockedByOther;
    });
    // Restaure les notes saisies mais non enregistrées lors d'un rechargement.
    // Le brouillon local est fusionné après les notes Supabase, sans écraser
    // une note déjà enregistrée par la même valeur.
    const draft = readGradeDraft(notesDraftKeyFor(termValue));
    const restored = applyGradeDraftToInputs({
      root: viewContainer,
      selector: '.grade-input',
      scope: termValue,
      snapshot: savedGradesSnapshot,
      draft
    });
    // Les valeurs restaurées restent des modifications de l'enseignant courant :
    // elles doivent être enregistrées, contrairement aux cases non touchées.
    editedNotesKeys = new Set();
    viewContainer.querySelectorAll('.grade-input').forEach(input => {
      const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, termValue);
      if (!Object.prototype.hasOwnProperty.call(draft, key)) return;
      const next = gradeValueToken(input.value);
      if (next !== gradeValueToken(draft[key])) return;
      if (next === gradeValueToken(savedGradesSnapshot.get(key) ?? '')) return;
      editedNotesKeys.add(key);
      input.dataset.dirty = 'true';
    });
    showNotesDraftBanner(restored);
    recomputeAverages();
    refreshNotesDirtyState();
    // La carte « Saisie par élève » relit les valeurs fraîchement chargées.
    if (viewContainer.querySelector('#notesStudentPanel')) renderStudentCard(studentCardIndex);
  }

  function normalizeSearchText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function wireStudentSearch(root, inputSelector, rowSelector, emptySelector, emptyColspan, emptyText) {
    const input = root?.querySelector(inputSelector);
    if (!input) return;
    const clearBtn = root?.querySelector(`[data-clear-search="${input.id}"]`);
    const apply = () => {
      const q = normalizeSearchText(input.value);
      const rows = Array.from(root.querySelectorAll(rowSelector));
      let visible = 0;
      rows.forEach(row => {
        const hay = normalizeSearchText(row.dataset.search || row.textContent);
        const show = !q || hay.includes(q);
        row.style.display = show ? '' : 'none';
        if (show) visible += 1;
      });
      if (clearBtn) clearBtn.style.display = q ? 'inline-flex' : 'none';
      const emptyRows = emptySelector ? Array.from(root.querySelectorAll(emptySelector)) : [];
      emptyRows.forEach(emptyRow => {
        emptyRow.style.display = visible === 0 ? '' : 'none';
        if (visible === 0) {
          const cell = emptyRow.querySelector('td');
          if (cell && emptyText) cell.textContent = q ? emptyText : (emptyRow.dataset.defaultText || cell.textContent);
          if (cell && emptyColspan) cell.colSpan = emptyColspan;
        }
      });
    };
    input.addEventListener('input', apply);
    if (clearBtn) clearBtn.addEventListener('click', () => { input.value = ''; apply(); input.focus(); });
    apply();
  }

  function recomputeAverages() {
    const rows = Array.from(viewContainer.querySelectorAll('[data-student-row]'));
    const entryValues = {};
    viewContainer.querySelectorAll('#gradeEntryTable .grade-input').forEach(inp => {
      entryValues[`${inp.dataset.student}:${inp.dataset.subject}`] = inp.value;
    });
    const stats = [];
    rows.forEach(row => {
      let sumPoints = 0, sumPN = 0, sumCoef = 0, count = 0;
      row.querySelectorAll('.grade-input').forEach(inp => {
        const sub = currentSubjects.find(s => s.id === inp.dataset.subject);
        const key = `${inp.dataset.student}:${inp.dataset.subject}`;
        const raw = (key in entryValues) ? entryValues[key] : inp.value;
        if (raw !== '' && raw != null && sub) {
          const num = parseFloat(raw);
          if (!isNaN(num)) {
            const max = parseFloat(sub.max) || 10;
            const coef = parseFloat(sub.coef) || 1;
            sumPoints += num;
            sumPN += (num / max) * coef;
            sumCoef += coef;
            count++;
          }
        }
      });
      const moy = (count > 0 && sumCoef > 0) ? (sumPN / sumCoef * 10) : null;
      stats.push({ row, sumPoints, moy, count });
    });

    // Classement (rang) : rang de compétition, ex æquo gérés, vide si aucune note ; abandons exclus (A)
    const graded = stats.filter(x => x.moy != null && !(x.row.children[1] && x.row.children[1].textContent.includes('(A)')));
    const sorted = [...graded].sort((a, b) => b.moy - a.moy);
    const rankMap = {};
    const moyCount = {};
    graded.forEach(x => { const k = x.moy.toFixed(4); moyCount[k] = (moyCount[k] || 0) + 1; });
    let lastMoy = null, lastRank = 0;
    sorted.forEach((x, i) => {
      const k = x.moy.toFixed(4);
      if (lastMoy === null || k !== lastMoy) { lastRank = i + 1; lastMoy = k; }
      rankMap[x.row.dataset.studentRow] = { rank: lastRank, tie: (moyCount[k] || 0) > 1 };
    });

    const suffix = (rank, isGirl, tie) => {
      let s = rank === 1 ? (isGirl ? 'ère' : 'er') : 'e';
      if (tie) s += ' ex';
      return rank + s;
    };

    stats.forEach(x => {
      const sexCell = x.row.children[2];
      const isGirl = sexCell && sexCell.textContent.trim() === 'F';
      const abandon = (x.row.children[1] && x.row.children[1].textContent.includes('(A)'));
      const totalCell = x.row.querySelector('.total-cell');
      const moyCell = x.row.querySelector('.moyenne-cell');
      const rangCell = x.row.querySelector('.rang-cell');
      if (totalCell) totalCell.textContent = abandon ? '0.00' : (x.count > 0 ? x.sumPoints : '—');
      if (moyCell) moyCell.textContent = abandon ? '0.00' : (x.moy != null ? x.moy.toFixed(2) : '—');
      if (rangCell) {
        if (abandon) rangCell.textContent = 'A';
        else {
          const r = rankMap[x.row.dataset.studentRow];
          rangCell.textContent = r ? suffix(r.rank, isGirl, r.tie) : '';
        }
      }
    });
  }

  async function saveAllNotes() {
    if (isSaving) return;
    if (blockLockedYear('les notes')) return;
    const term = parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10) || 1;
    if (!validateGradeInputs(viewContainer.querySelectorAll('.grade-input'))) return;
    const dirty = refreshNotesDirtyState();
    const saveBtn = viewContainer.querySelector('#saveNotesBtn');

    // Seules les cellules réellement éditées par cet enseignant sont envoyées.
    // Une matière remplie entre-temps par le co-titulaire reste intacte.
    const pending = dirty.filter(item => editedNotesKeys.has(item.key));

    // Aucun changement depuis le dernier enregistrement : aucune requête.
    if (!pending.length) {
      gradeToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }

    const entries = [];
    for (const item of pending) {
      if (item.value === '') continue; // une case vidée ne supprime jamais de note
      const sub = currentSubjects.find(s => String(s.id) === String(item.subjectId));
      entries.push({
        eleveId: item.studentId,
        matiereId: item.subjectId,
        note: parseFloat(item.value),
        bareme: sub ? sub.max : null,
        subjectName: sub ? sub.name : (item.input.dataset.subjectName || 'Matière')
      });
    }

    // Seules des cases vidées ont changé : rien à envoyer, on remet à jour le
    // suivi local sans toucher à la base (les notes existantes sont conservées).
    if (!entries.length) {
      dirty.forEach(item => savedGradesSnapshot.set(item.key, ''));
      clearGradeDraft(notesDraftKeyFor(term));
      showNotesDraftBanner(0);
      refreshNotesDirtyState();
      gradeToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }

    isSaving = true;
    try {
      let ok = 0;
      let fail = 0;
      let firstError = null;

      // 0) Les matières doivent exister dans Supabase AVANT les notes : on
      // remplace tout identifiant local par l'UUID réel de `matieres.id`.
      try {
        await ensureSubjectsPersistedForEntries(entries, term, '.grade-input', editedNotesKeys);
      } catch (subjectError) {
        gradeErrorBanner(subjectError);
        alert('Impossible d’enregistrer la matière dans Supabase : ' + (subjectError.message || String(subjectError)));
        return;
      }

      // 1) Notes nouvelles ou modifiées : un seul upsert groupé.
      const result = await withFeedback(saveBtn, 'Enregistrement…', () => saveNotesBatch(entries, {
        classeId: currentClass ? currentClass.id : null,
        trimestre: term
      }));
      ok = (result && result.saved) || 0;
      fail = entries.length - ok;
      if (fail > 0 && result && result.error) firstError = firstError || result.error;

      // Le snapshot ne doit avancer que pour les lignes réellement enregistrées.
      const savedRows = (result && result.savedRows) || [];
      if (fail === 0) {
        // Affichage immédiat depuis le payload enregistré : la note reste
        // visible dans sa case, même avant la relecture réseau.
        applySavedNotesToInputs(entries, term);
      } else if (savedRows.length) {
        // Repli ligne par ligne (schéma inconnu) : `savedRows` contient les
        // entrées réellement réussies. L'upsert groupé n'en renvoie aucune.
        applySavedNotesToInputs(savedRows, term);
      }

      if (fail === 0) {
        // Tout est enregistré : le brouillon local n'a plus de raison d'être.
        clearGradeDraft(notesDraftKeyFor(term));
        showNotesDraftBanner(0);
      }

      // Les notes enregistrées sont relues immédiatement depuis Supabase afin
      // que les deux co-titulaires voient exactement le même état partagé.
      // Les matières sont aussi rechargées pour récupérer les UUID réels
      // éventuellement créés à l'instant.
      if (entries.length) {
        try { invalidateTable('notes'); } catch (e) { /* ignore */ }
        try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
        try {
          if (currentClass) {
            const refreshedSubjects = await getSubjectsForClass(currentClass);
            if (refreshedSubjects && refreshedSubjects.length) currentSubjects = refreshedSubjects;
          }
        } catch (e) { /* ignore : les notes restent affichées */ }
        if (currentStudents.length && currentSubjects.length) {
          try { await loadGradesIntoInputs(currentStudents, currentSubjects, term); } catch (e) { /* ignore */ }
        }
      }

      if (fail > 0) {
        if (firstError) {
          gradeErrorBanner(firstError);
          alert(firstError.message || String(firstError));
        }
        gradeToast(ok + ' note(s) enregistrée(s), ' + fail + ' échec(s)');
      } else {
        gradeToast(`✅ ${ok} note(s) enregistrée(s), 0 échec`);
      }
      refreshNotesDirtyState();
    } finally {
      isSaving = false;
      refreshNotesDirtyState();
    }
  }

  function termLabelFromSelect() {
    const term = parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10);
    return term === 1 ? '1er Trimestre' : term === 2 ? '2e Trimestre' : '3e Trimestre';
  }

  async function buildCahierNotesDocument(options = {}) {
    const cls = options.cls || currentClass || await getMyClass();
    if (!cls) { alert('Aucune classe assignée.'); return null; }
    const term = Number(options.term)
      || (options.cls ? evalTerm : parseInt(viewContainer.querySelector('.term-tab.active')?.dataset.term || '1', 10))
      || 1;
    const schoolYear = cls.year || cls.annee_scolaire || state.activeSchoolYear || '2026-2027';
    const isEvaluationClass = options.cls && evalClass && String(options.cls.id) === String(evalClass.id);
    const subjects = options.subjects || (isEvaluationClass
      ? evalSubjects
      : (currentSubjects && currentSubjects.length ? currentSubjects : await getSubjectsForClass(cls)));
    let students = options.students || (isEvaluationClass
      ? evalStudents
      : (currentStudents && currentStudents.length
        ? currentStudents
        : await cachedRows(cacheKeys.students(cls.id), () => supabase.from('students').select('*').eq('class_id', cls.id), refreshActiveView)));
    students = sortStudents([...(students || [])]);
    let allNotes = options.notes || await cachedRows(cacheKeys.notes(cls.id, { by: 'class-alias' }), () => loadClassNotesRows(cls.id, students));
    if (options.pendingUpdates) allNotes = overlayGradeValues(allNotes, options.pendingUpdates, term, cls.id);
    const { data: links } = await fetchClassTeacherProfiles(supabase, cls.id, cls).catch(() => ({ data: [] }));
    const coTeachers = (links || []).map(l => l.profiles?.full_name).filter(Boolean);
    if (!coTeachers.length && cls.titulaire_id) {
      const { data: titular } = await supabase.from('profiles').select('id,full_name')
        .eq('id', cls.titulaire_id).maybeSingle();
      if (titular?.full_name) coTeachers.push(titular.full_name);
    }
    if (!coTeachers.length && !options.cls && state.profile?.full_name) coTeachers.push(state.profile.full_name);
    const teacherLabel = coTeachers.length ? coTeachers.join(' / ') : '—';
    const schoolName = cls.school_name || state.profile?.ecole_nom || state.profile?.schoolName
      || (state.schools || []).find(s => String(s.id) === String(cls.school_id))?.name || '—';
    return createCahierNotesDocument({
      cls, term, schoolYear, schoolName, subjects, students, notes: allNotes, teacherLabel
    });
  }

  function renderCahierNotesHTML(doc, options) {
    return renderSharedCahierNotesHTML(doc, options);
  }

  async function exportCahierNotesXLSX(docOverride, { ranked = false } = {}) {
    const doc = docOverride || await buildCahierNotesDocument();
    if (!doc) return;
    const rows = [];
    rows.push(['CEB de Bagré']);
    rows.push(['École', doc.schoolName, '', 'Titulaire(s)', doc.teacherLabel]);
    rows.push(['Classe', formatClassName(doc.cls), '', 'Trimestre', doc.termLabel]);
    rows.push(['Année scolaire', doc.schoolYear]);
    rows.push([]);
    rows.push(['N°', 'Nom et Prénom(s)', 'Sexe', ...doc.subjects.map(s => `${s.name} (/${s.max})`), 'Total', 'Moyenne /10', 'Rang']);
    cahierNotesDisplayRows(doc, { ranked }).forEach(r => {
      rows.push([
        r.index,
        r.s.full_name || studentFullName(r.s),
        r.isGirl ? 'F' : 'M',
        ...r.values.map(v => v.raw == null ? '' : Number(v.raw.toFixed(2))),
        r.abandon ? 0 : (r.sumPoints == null ? '' : Number(r.sumPoints.toFixed(2))),
        r.abandon ? 0 : (r.moyenne == null ? '' : Number(r.moyenne.toFixed(2))),
        r.abandon ? 'A' : (doc.ranks.get(String(r.s.id)) || '')
      ]);
    });
    const suffix = ranked ? '_classement' : '';
    downloadXLSX(`cahier_notes${suffix}_${formatClassName(doc.cls)}_${doc.termLabel}.xlsx`.replace(/\s+/g, '_'), [{ name: ranked ? 'Cahier classé' : 'Cahier des notes', rows }]);
  }

  function gradeErrorBanner(err) {
    let el = document.getElementById('gradeErrorBanner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'gradeErrorBanner';
      el.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:12000;background:#dc2626;color:#fff;padding:14px 18px;border-radius:8px;max-width:92vw;max-height:70vh;overflow:auto;box-shadow:0 6px 22px rgba(0,0,0,.4);font-size:13px;white-space:pre-wrap;word-break:break-word;cursor:pointer;font-family:inherit';
      document.body.appendChild(el);
    }
    const msg = (err && err.message) ? err.message : String(err);
    const details = (err && err.details) ? err.details : '';
    const code = (err && err.code) ? err.code : '';
    const hint = (err && err.hint) ? err.hint : '';
    const parts = [];
    parts.push('ERREUR SUPABASE — enregistrement des notes');
    parts.push('Message : ' + msg);
    if (code) parts.push('Code : ' + code);
    if (details) parts.push('Détails : ' + details);
    if (hint) parts.push('Hint : ' + hint);
    parts.push('(Cliquez pour fermer)');
    el.textContent = parts.join('\n');
    el.style.display = 'block';
    el.onclick = () => { el.style.display = 'none'; };
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.style.display = 'none'; }, 15000);
  }

  function gradeToast(msg, isError = false) {
    let t = document.getElementById('gradeToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'gradeToast';
      t.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:10000;background:#16a34a;color:#fff;padding:10px 16px;border-radius:8px;font-weight:700;box-shadow:0 4px 12px rgba(0,0,0,.3);opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.background = isError ? '#dc2626' : '#16a34a';
    t.style.opacity = '1';
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.style.opacity = '0'; }, 2500);
  }

  function gradeMaxScale(max) {
    return Number(max) === 20 ? 20 : 10;
  }

  function gradeWithinScale(value, max) {
    if (value == null || value === '') return true;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= gradeMaxScale(max);
  }

  function validateGradeInput(input, notify = true) {
    if (!input || input.disabled || input.readOnly || input.value === '' || input.value == null) return true;
    const maxScale = gradeMaxScale(input.dataset.maxScale || input.max);
    const value = Number(input.value);
    if (Number.isFinite(value) && value >= 0 && value <= maxScale) {
      input.style.border = '';
      delete input.dataset.gradeRejected;
      return true;
    }

    input.value = '';
    input.style.border = '2px solid #dc2626';
    input.dataset.gradeRejected = '1';
    if (notify) {
      const subject = [...(currentSubjects || []), ...(evalSubjects || []), ...(examSubjects || [])]
        .find(item => String(item.id) === String(input.dataset.subject));
      const subjectName = input.dataset.subjectName || (subject && subject.name) || 'Matière';
      gradeToast(`⛔ Saisie refusée : la note de ${subjectName} doit être comprise entre 0 et ${maxScale} !`, true);
    }
    return false;
  }

  function validateGradeInputs(inputs) {
    let valid = true;
    let notified = false;
    Array.from(inputs || []).forEach(input => {
      if (input.dataset.lockedByOther === '1' || input.readOnly || input.disabled) return;
      const inputValid = validateGradeInput(input, !notified);
      if (!inputValid) {
        valid = false;
        notified = true;
      }
    });
    return valid;
  }

  async function loadMatieres(classId) {
    const rows = await cachedRows(cacheKeys.matieres(classId), () => supabase
      .from('matieres').select('*').eq('class_id', classId).order('created_at'), refreshActiveView);
    // L'ordre choisi par le maître s'applique partout (notes, bulletins, synthèse).
    return sortSubjectsByOrder(rows || [], classId);
  }

  async function getSubjectsForClass(cls) {
    const mat = await loadMatieres(cls.id);
    // Uniquement les matières réellement enregistrées pour cette classe dans
    // `public.matieres`. Aucune matière par défaut ni `classes.subjects` :
    // le Cahier de notes, les bulletins et la Fiche Synthèse reflètent
    // exactement les matières créées par le(s) maître(s) de la classe.
    return sortSubjectsByOrder((mat || [])
      .filter(m => m && m.id && !String(m.id).startsWith('temp-'))
      .map(m => ({
        id: m.id,
        name: m.nom ?? m.name ?? '',
        max: m.bareme ?? m.max ?? 10,
        coef: m.coefficient != null ? m.coefficient : 1,
        ordre: m.ordre != null ? m.ordre : null,
        position: m.position != null ? m.position : null
      }))
      .filter(subject => subject.name), cls.id);
  }

  /** Normalise un nom de matière pour détecter les doublons entre co-titulaires. */
  function normalizeSubjectName(name) {
    return String(name == null ? '' : name).trim().toLowerCase();
  }

  const SUBJECT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /** Un `subject_id` valide doit être l'UUID réel renvoyé par Supabase. */
  function isRealSubjectId(value) {
    const text = String(value == null ? '' : value).trim();
    if (!text || text.startsWith('temp-')) return false;
    return SUBJECT_UUID_RE.test(text);
  }

  /**
   * Charge les matières de la classe (jamais filtrées par teacher_id/created_by)
   * et retrouve une matière existante par son nom normalisé. Les deux
   * co-titulaires partagent ainsi le même subject_id/matiere_id.
   */
  async function findClassSubjectByName(classId, name) {
    if (!classId) return null;
    const wanted = normalizeSubjectName(name);
    if (!wanted) return null;
    const { data, error } = await supabase
      .from('matieres')
      .select('*')
      .eq('class_id', classId);
    if (error) throw error;
    return (data || []).find(row => normalizeSubjectName(row.nom != null ? row.nom : row.name) === wanted) || null;
  }

  /**
   * Garantit qu'une matière existe réellement dans Supabase et renvoie son
   * UUID. `subjectId` peut être un ancien identifiant local (ex: `math`,
   * `temp-...`) : il est alors remplacé par le vrai `matieres.id`. Les notes
   * enregistrées avec un identifiant local étaient perdues au rechargement et
   * n'apparaissaient jamais sur les bulletins.
   */
  async function ensureRealSubjectId({ subjectId, subjectName, bareme, coef, cls }) {
    if (isRealSubjectId(subjectId)) return String(subjectId);
    const classRecord = cls || currentClass || await getMyClass();
    const name = String(subjectName || '').trim();
    if (!classRecord || !name) return subjectId;
    const wanted = normalizeSubjectName(name);

    // Lecture fraîche (sans cache) pour ne pas créer de doublon si la matière
    // vient d'être ajoutée par un co-titulaire.
    const { data: existingRows, error: readError } = await supabase
      .from('matieres')
      .select('*')
      .eq('class_id', classRecord.id);
    if (readError) throw readError;
    const existing = (existingRows || []).find(row =>
      row && row.id && normalizeSubjectName(row.nom != null ? row.nom : row.name) === wanted
    );
    if (existing && isRealSubjectId(existing.id)) return String(existing.id);

    const { data, error } = await supabase.from('matieres').insert({
      class_id: classRecord.id,
      ecole_id: classRecord.school_id || classRecord.ecole_id || null,
      nom: name,
      bareme: parseFloat(bareme) || 10,
      coefficient: parseFloat(coef) || 1
    }).select('*').single();
    if (error) throw error;
    if (!data || !data.id) throw new Error(`La matière « ${name} » a été créée sans identifiant Supabase.`);
    return String(data.id);
  }

  /**
   * Remplace un identifiant local de matière par l'UUID réel dans la case, le
   * snapshot et les clés « modifiées » afin que la note s'affiche et se
   * recharge sous le même `subject_id` que celui des bulletins.
   */
  function migrateSubjectIdInCell(studentId, oldId, realId, term, selector, editedKeys) {
    if (studentId == null || oldId == null || realId == null) return;
    if (String(oldId) === String(realId)) return;
    const scope = parseInt(term, 10) || 1;
    const oldKey = gradeSnapshotKey(studentId, oldId, scope);
    const newKey = gradeSnapshotKey(studentId, realId, scope);

    if (savedGradesSnapshot.has(oldKey)) {
      if (!savedGradesSnapshot.has(newKey)) savedGradesSnapshot.set(newKey, savedGradesSnapshot.get(oldKey));
      savedGradesSnapshot.delete(oldKey);
    }
    if (pendingSavedGrades.has(oldKey)) {
      if (!pendingSavedGrades.has(newKey)) pendingSavedGrades.set(newKey, pendingSavedGrades.get(oldKey));
      pendingSavedGrades.delete(oldKey);
    }
    if (editedKeys && typeof editedKeys.has === 'function' && editedKeys.has(oldKey)) {
      editedKeys.delete(oldKey);
      editedKeys.add(newKey);
    }

    viewContainer
      .querySelectorAll(`${selector}[data-student="${String(studentId)}"][data-subject="${String(oldId)}"]`)
      .forEach(input => { input.dataset.subject = String(realId); });
  }

  /**
   * Persiste dans `matieres` toutes les matières encore identifiées par un
   * identifiant local avant d'envoyer les notes. Retourne la correspondance
   * ancien identifiant → UUID réel.
   */
  async function ensureSubjectsPersistedForEntries(entries, term, selector = '.grade-input', editedKeys = editedNotesKeys, clsOverride = null) {
    const list = (entries || []).filter(entry => entry && !isRealSubjectId(entry.matiereId));
    const idMap = new Map();
    if (!list.length) return idMap;
    const cls = clsOverride || currentClass || await getMyClass();
    if (!cls) return idMap;
    const resolved = new Map();

    for (const entry of list) {
      const oldId = String(entry.matiereId);
      const nameKey = normalizeSubjectName(entry.subjectName);
      const mapKey = `${oldId}:${nameKey}`;
      let realId = resolved.get(mapKey);
      if (!realId) {
        realId = await ensureRealSubjectId({
          subjectId: oldId,
          subjectName: entry.subjectName,
          bareme: entry.bareme,
          coef: entry.coef,
          cls
        });
        resolved.set(mapKey, realId);
        idMap.set(oldId, realId);
        idMap.set(mapKey, realId);
      }
      entry.matiereId = realId;
      migrateSubjectIdInCell(entry.eleveId, oldId, realId, term, selector, editedKeys);
      (currentSubjects || []).forEach(subject => {
        if (String(subject.id) === oldId || normalizeSubjectName(subject.name) === nameKey) {
          subject.id = realId;
        }
      });
    }
    return idMap;
  }

  /**
   * Charge les notes d'une classe via le helper partagé (mêmes règles que le
   * Cahier de notes et la Fiche Synthèse). Les bulletins et synthèses ne doivent
   * jamais ignorer une note écrite sous un autre alias de colonne.
   */
  /**
   * Charge TOUS les élèves de la classe page par page (jamais de troncature),
   * puis applique le tri partagé (nom, prénom). Aucun filtre de statut ici.
   */
  async function loadAllClassStudents(cls) {
    const classId = cls && cls.id;
    if (classId == null) return [];
    const rows = new Map();
    const pageSize = 1000;
    for (let from = 0; from < 20000; from += pageSize) {
      let data = null;
      try {
        const result = await supabase.from('students').select('*')
          .eq('class_id', classId)
          .order('full_name', { ascending: true })
          .range(from, from + pageSize - 1);
        data = result && !result.error ? result.data : null;
      } catch (error) {
        data = null;
      }
      if (!Array.isArray(data)) {
        if (from > 0) break;
        try {
          const retry = await supabase.from('students').select('*').eq('class_id', classId);
          data = retry && !retry.error && Array.isArray(retry.data) ? retry.data : [];
        } catch (error) {
          data = [];
        }
      }
      (data || []).forEach((row, index) => {
        if (!row) return;
        rows.set(String(row.id ?? row.eleve_id ?? `row-${from + index}`), row);
      });
      if (data.length < pageSize) break;
    }
    return sortStudents(Array.from(rows.values()));
  }

  async function loadClassNotesRows(classId, students) {
    if (classId == null) return [];
    let roster = students;
    if (!Array.isArray(roster) || !roster.length) {
      try {
        const { data } = await supabase.from('students').select('id').eq('class_id', classId);
        roster = data || [];
      } catch (error) {
        roster = [];
      }
    }
    return loadClassNotes(supabase, classId, roster);
  }

  async function renderMatieres() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    myClassLevel = cls.level || null;
    updateExamBlancNav();
    const matieres = await loadMatieres(cls.id);

    viewContainer.innerHTML = `
      <div class="card">
        <h3>Matières — ${esc(formatClassName(cls))}</h3>
        <form id="matiereForm">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
            <div class="form-group" style="flex:2;min-width:200px;margin:0">
              <label>Nom de la matière</label>
              <input type="text" id="matiereName" required placeholder="Ex: Mathématiques">
            </div>
            <div class="form-group" style="flex:1;min-width:110px;margin:0">
              <label>Barème (note sur)</label>
              <input type="number" id="matiereMax" value="10" min="1" step="0.5" required>
            </div>
            <div class="form-group" style="flex:1;min-width:90px;margin:0">
              <label>Coefficient</label>
              <input type="number" id="matiereCoef" value="1" min="0.5" step="0.5">
            </div>
            <button type="submit" class="btn" style="margin-bottom:2px">+ Ajouter la matière</button>
          </div>
        </form>
      </div>

      <div class="card" style="margin-top:16px">
        <h3>Liste des matières (${matieres.length})</h3>
        <p style="margin:0 0 8px;color:#475569;font-size:13px">Glissez la poignée ☰ ou utilisez ▲ / ▼ pour choisir l'ordre affiché dans le Cahier de notes, les Bulletins et la Fiche Synthèse. Les notes déjà saisies ne changent pas.</p>
        <div class="table-wrap">
          <style>#matieresBody tr.dragging{opacity:.45;background:#f1f5f9}#matieresBody tr[data-id]:hover{background:#f8fafc}</style>
          <table>
            <thead><tr><th style="width:36px">Ordre</th><th>Matière</th><th>Barème</th><th>Coefficient</th><th>Actions</th></tr></thead>
            <tbody id="matieresBody" data-class-id="${esc(cls.id)}">
              ${matieres.map((m, index) => `
                <tr data-id="${esc(m.id)}" draggable="true" style="cursor:grab">
                  <td data-drag-handle title="Glisser pour réordonner" style="text-align:center;user-select:none;touch-action:none;cursor:grab;font-size:18px;color:#64748b">☰</td>
                  <td><strong>${esc(m.nom)}</strong></td>
                  <td>${esc(m.bareme)}</td>
                  <td>${esc(m.coefficient != null ? m.coefficient : 1)}</td>
                  <td>
                    <button class="btn small" data-action="move-matiere-up" data-id="${esc(m.id)}" title="Monter" ${index === 0 ? 'disabled' : ''}>▲</button>
                    <button class="btn small" data-action="move-matiere-down" data-id="${esc(m.id)}" title="Descendre" ${index === matieres.length - 1 ? 'disabled' : ''}>▼</button>
                    <button class="btn small" data-action="edit-matiere" data-id="${esc(m.id)}" data-name="${esc(m.nom)}" data-max="${esc(m.bareme)}" data-coef="${esc(m.coefficient != null ? m.coefficient : 1)}">✏️ Modifier</button>
                    <button class="btn small danger" data-action="delete-matiere" data-id="${esc(m.id)}">🗑 Supprimer</button>
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="5">Aucune matière. Ajoutez-en une ci-dessus.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const form = viewContainer.querySelector('#matiereForm');
    if (form) form.addEventListener('submit', addMatiere);
    wireMatiereReorder();
  }

  /** Enregistre l'ordre visible de la liste, sans toucher aux notes. */
  async function persistMatiereOrderFromDOM(tbody) {
    const classId = tbody && tbody.dataset.classId;
    if (!classId) return;
    const ids = Array.from(tbody.querySelectorAll('tr[data-id]')).map(row => String(row.dataset.id));
    const rawRows = getCached(cacheKeys.matieres(classId)) || [];
    const ordered = ids
      .map(id => rawRows.find(row => String(row.id) === id))
      .filter(Boolean);
    rawRows.forEach(row => {
      if (!ids.includes(String(row.id))) ordered.push(row);
    });
    try {
      await persistSubjectOrder(supabase, classId, ordered);
      try { invalidateTable('matieres'); } catch (error) { /* ignore */ }
      gradeToast('Ordre des matières enregistré.');
    } catch (error) {
      gradeToast('Ordre gardé sur cet appareil seulement.', true);
    }
    await renderMatieres();
  }

  /** Glisser-déposer (souris et tactile) + boutons ▲ / ▼. */
  function wireMatiereReorder() {
    const tbody = viewContainer.querySelector('#matieresBody');
    if (!tbody) return;
    let draggedId = null;
    const rowFor = id => Array.from(tbody.querySelectorAll('tr[data-id]'))
      .find(row => String(row.dataset.id) === String(id));

    tbody.addEventListener('dragstart', event => {
      const row = event.target.closest('tr[data-id]');
      if (!row) return;
      draggedId = row.dataset.id;
      row.classList.add('dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        try { event.dataTransfer.setData('text/plain', String(draggedId)); } catch (error) { /* ignore */ }
      }
    });
    tbody.addEventListener('dragend', () => {
      draggedId = null;
      tbody.querySelectorAll('tr.dragging').forEach(row => row.classList.remove('dragging'));
    });
    tbody.addEventListener('dragover', event => {
      if (!draggedId) return;
      event.preventDefault();
      const target = event.target.closest('tr[data-id]');
      const source = rowFor(draggedId);
      if (!target || !source || target === source) return;
      const rect = target.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      tbody.insertBefore(source, after ? target.nextElementSibling : target);
    });
    tbody.addEventListener('drop', event => {
      if (!draggedId) return;
      event.preventDefault();
      draggedId = null;
      persistMatiereOrderFromDOM(tbody);
    });

    // Sur téléphone, le doigt déplace la ligne depuis la poignée ☰.
    tbody.querySelectorAll('[data-drag-handle]').forEach(handle => {
      handle.addEventListener('touchstart', event => {
        const row = handle.closest('tr[data-id]');
        const touch = event.touches && event.touches[0];
        if (!row || !touch) return;
        let moved = false;
        row.classList.add('dragging');
        const onMove = moveEvent => {
          const point = moveEvent.touches && moveEvent.touches[0];
          if (!point) return;
          moveEvent.preventDefault();
          moved = true;
          const element = document.elementFromPoint(point.clientX, point.clientY);
          const target = element && element.closest ? element.closest('tr[data-id]') : null;
          if (!target || target === row) return;
          const rect = target.getBoundingClientRect();
          const after = point.clientY > rect.top + rect.height / 2;
          tbody.insertBefore(row, after ? target.nextElementSibling : target);
        };
        const onEnd = () => {
          document.removeEventListener('touchmove', onMove);
          document.removeEventListener('touchend', onEnd);
          document.removeEventListener('touchcancel', onEnd);
          row.classList.remove('dragging');
          if (moved) persistMatiereOrderFromDOM(tbody);
        };
        document.addEventListener('touchmove', onMove, { passive: false });
        document.addEventListener('touchend', onEnd);
        document.addEventListener('touchcancel', onEnd);
      }, { passive: true });
    });
  }

  /** Monte ou descend une matière d'un cran. */
  async function moveMatiere(btn, direction) {
    const row = btn.closest('tr[data-id]');
    const tbody = row && row.parentElement;
    if (!row || !tbody) return;
    const sibling = direction < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!sibling || !sibling.matches('tr[data-id]')) return;
    if (direction < 0) tbody.insertBefore(row, sibling);
    else tbody.insertBefore(sibling, row);
    await persistMatiereOrderFromDOM(tbody);
  }

  /** Met à jour le cache immédiatement, puis rafraîchit la vue si utile. */
  function optimisticCache(key, mutate, view = 'matieres') {
    const previous = getCached(key) || [];
    const next = mutate(previous.slice()) || [];
    setCached(key, next);
    if (container.querySelector('.nav-item.active')?.dataset.view === view) renderSubView(view);
    return { previous, next };
  }

  function restoreCache(key, snapshot, view = 'matieres') {
    setCached(key, snapshot.previous);
    if (container.querySelector('.nav-item.active')?.dataset.view === view) renderSubView(view);
  }

  function withFeedback(button, label, task) {
    if (!button) return task();
    const original = button.textContent;
    button.disabled = true;
    button.textContent = label;
    return Promise.resolve().then(task).finally(() => {
      button.disabled = false;
      button.textContent = original;
    });
  }

  async function addMatiere(e) {
    e.preventDefault();
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    const nom = (viewContainer.querySelector('#matiereName').value || '').trim();
    const bareme = parseFloat(viewContainer.querySelector('#matiereMax').value) || 10;
    const coefficient = parseFloat(viewContainer.querySelector('#matiereCoef').value) || 1;
    if (!nom) { alert('Le nom de la matière est requis.'); return; }
    // Co-titulaires : on réutilise la matière déjà créée sur la classe au lieu
    // d'insérer un doublon qui séparerait les notes des deux enseignants.
    let existingSubject = null;
    try {
      existingSubject = await findClassSubjectByName(cls.id, nom);
    } catch (error) {
      alert('Impossible de vérifier les matières existantes : ' + (error && error.message ? error.message : String(error)));
      return;
    }
    if (existingSubject) {
      try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
      alert(`La matière « ${existingSubject.nom} » existe déjà pour cette classe : elle est partagée entre les enseignants.`);
      await renderMatieres();
      return;
    }
    const key = cacheKeys.matieres(cls.id);
    const submit = viewContainer.querySelector('#matiereForm button[type="submit"]');
    await withFeedback(submit, 'Enregistrement…', async () => {
      // Insertion immédiate dans Supabase AVANT tout affichage : on récupère
      // ainsi l'UUID réel de la matière (aucun identifiant temporaire local).
      const { data, error } = await supabase.from('matieres').insert({
        class_id: cls.id,
        ecole_id: cls.school_id || null,
        nom,
        bareme,
        coefficient
      }).select('*').maybeSingle();
      if (error) {
        alert('Impossible d’ajouter la matière : ' + (error.message || String(error)));
        return;
      }
      let savedRow = data && data.id ? data : null;
      if (!savedRow) {
        // L'insertion a réussi mais la lecture est filtrée : on relit par nom.
        try { savedRow = await findClassSubjectByName(cls.id, nom); } catch (readError) { savedRow = null; }
      }
      if (!savedRow || !savedRow.id) {
        alert('La matière a été créée mais son identifiant Supabase est introuvable. Rechargez la page avant de saisir des notes.');
        try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
        await renderMatieres();
        return;
      }
      try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
      // Cache immédiat avec la ligne réelle (UUID Supabase), puis relecture.
      const current = getCached(key) || [];
      setCached(key, [
        ...current.filter(item => String(item.id) !== String(savedRow.id)),
        savedRow
      ]);
      await renderMatieres();
      gradeToast(`Matière « ${savedRow.nom || nom} » ajoutée et enregistrée dans Supabase.`);
    });
  }

  async function editMatiere(btn) {
    const id = btn.dataset.id;
    const nom = prompt('Nom de la matière :', btn.dataset.name || '');
    if (nom === null) return;
    const baremeStr = prompt('Barème (note sur) :', btn.dataset.max || '10');
    if (baremeStr === null) return;
    const coefStr = prompt('Coefficient :', btn.dataset.coef || '1');
    const bareme = parseFloat(baremeStr) || 10;
    const coefficient = coefStr !== null ? (parseFloat(coefStr) || 1) : 1;
    const cls = await getMyClass();
    const key = cacheKeys.matieres(cls && cls.id);
    const snapshot = optimisticCache(key, list => list.map(item => String(item.id) === String(id)
      ? { ...item, nom: nom.trim() || btn.dataset.name, bareme, coefficient }
      : item));
    await withFeedback(btn, '…', async () => {
      const request = supabase.from('matieres').update({
        nom: nom.trim() || btn.dataset.name,
        bareme,
        coefficient
      }).eq('id', id);
      setCached(key, snapshot.next);
      const { error } = await request;
      if (error) {
        restoreCache(key, snapshot);
        alert(error.message);
      }
    });
  }

  async function deleteMatiere(id) {
    if (!confirm('Supprimer cette matière ?')) return;
    const cls = await getMyClass();
    const key = cacheKeys.matieres(cls && cls.id);
    const snapshot = optimisticCache(key, list => list.filter(item => String(item.id) !== String(id)));
    await withFeedback(null, '', async () => {
      const request = supabase.from('matieres').delete().eq('id', id);
      setCached(key, snapshot.next);
      const { error } = await request;
      if (error) {
        restoreCache(key, snapshot);
        alert(error.message);
      }
    });
  }

  async function renderBulletins() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    myClassLevel = cls.level || null;
    updateExamBlancNav();
    const [subjects, students, school, teacherResult] = await Promise.all([
      getSubjectsForClass(cls),
      cachedRows(cacheKeys.students(cls.id), () => loadAllClassStudents(cls), refreshActiveView),
      cls.school_id
        ? cachedRows(cacheKey('schools', { id: cls.school_id }), () => supabase
          .from('schools').select('name').eq('id', cls.school_id).single())
        : Promise.resolve(null),
      fetchClassTeacherProfiles(supabase, cls.id, cls).catch(() => ({ data: [] }))
    ]);
    const list = sortStudents(students || []);
    // Les bulletins lisent les notes via le helper partagé (mêmes lignes que
    // le Cahier de notes et la Fiche Synthèse).
    const allNotes = await cachedRows(
      cacheKeys.notes(cls.id, { by: 'class-alias' }),
      () => loadClassNotesRows(cls.id, list),
      refreshActiveView
    ) || [];
    const directorContext = await directorStampContext(supabase, {
      schoolId: cls.school_id || '',
      schoolName: (school && school.name) || ''
    });
    const schoolName = (school && school.name) || '';
    let teacherName = (state.realProfile && state.realProfile.full_name) || (state.profile ? state.profile.full_name : '');
    let teacherSigners = [];
    if (teacherName.indexOf('Aperçu') !== -1) teacherName = '';
    try {
      const links = teacherResult.data || [];
      teacherSigners = links.map(link => link.profiles).filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
      const names = teacherSigners.map(person => person.full_name);
      if (names.length) teacherName = names.join(', ');
    } catch (e) { /* ignore */ }
    if (!teacherName && state.profile && state.profile.full_name && state.profile.full_name.indexOf('Aperçu') === -1) {
      teacherName = state.profile.full_name;
    }
    if (!teacherSigners.length && titularSigners.length && String(teacherName || '').includes(titularSigners[0].full_name)) teacherSigners = titularSigners;
    const prevTerm = viewContainer.querySelector('#bulletinTerm');
    const term = parseInt((prevTerm && prevTerm.value) || String(activeTerm), 10);

    viewContainer.innerHTML = `
      <div class="card">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:180px">
            <label>Trimestre</label>
            <select id="bulletinTerm">
              <option value="1" ${term === 1 ? 'selected' : ''}>Trimestre 1</option>
              <option value="2" ${term === 2 ? 'selected' : ''}>Trimestre 2</option>
              <option value="3" ${term === 3 ? 'selected' : ''}>Trimestre 3</option>
            </select>
          </div>
          <button class="btn" id="bulletinPdfBtn" style="margin-bottom:2px">📄 Exporter en PDF</button>
          <button class="btn secondary" id="bulletinPreviewBtn" style="margin-bottom:2px">👁 Aperçu</button>
          <button class="btn secondary" data-action="share-pdf" style="margin-bottom:2px">📤 Partager le PDF</button>
          <button class="btn secondary" id="bulletinXlsxBtn" style="margin-bottom:2px">📥 Exporter en Excel</button>
        </div>
      </div>
      <div id="bulletinSheets">${renderBulletinsHTML({
        students: list, subjects, notes: allNotes, term, className: classLabel(cls), schoolName, teacherName, teacherSigners,
        directorName: directorContext.profile?.full_name || '',
        directorSignatureUrl: directorContext.signatureUrl || '',
        directorStampHTML: directorContext.stampHTML || ''
      })}</div>
    `;
    wirePDFExportButton(
      viewContainer.querySelector('#bulletinPdfBtn'),
      () => viewContainer.querySelector('#bulletinSheets'),
      () => `bulletins_trimestriels_${classLabel(cls)}_T${term}.pdf`.replace(/\s+/g, '_'),
      { orientation: 'landscape', format: 'a4', margin: 6 }
    );
    viewContainer.querySelector('#bulletinPreviewBtn')?.addEventListener('click', () => {
      const sheets = viewContainer.querySelector('#bulletinSheets');
      if (sheets) openPreview({ title: 'Bulletins Trimestriels', html: sheets.innerHTML, onPrint: () => window.print(), pdfFilename: `bulletins_trimestriels_${classLabel(cls)}_T${term}.pdf`.replace(/\s+/g, '_') });
    });
    viewContainer.querySelector('#bulletinXlsxBtn')?.addEventListener('click', () => {
      downloadXLSX(
        `bulletins_trimestriels_${classLabel(cls)}_T${term}.xlsx`.replace(/\s+/g, '_'),
        [{ name: 'Bulletins T' + term, rows: bulletinTrimestreCSVRows({ students: list, subjects, notes: allNotes, term, className: classLabel(cls), schoolName }) }]
      );
    });
    const sel = viewContainer.querySelector('#bulletinTerm');
    if (sel) sel.addEventListener('change', () => renderBulletins());
  }

  async function renderBulletinsAnnuels() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentAnnualBulletinClass = cls;
    myClassLevel = cls.level || null;
    updateExamBlancNav();
    const previousStudentId = viewContainer.querySelector('#annualBulletinStudent')?.value || '';
    const annualState = loadFinAnneeState(cls.id);
    currentAnnualBulletinRows = buildFinAnneeRows(await loadAnnualData(cls), annualState);

    let schoolName = '';
    if (cls.school_id) {
      const { data: school } = await supabase.from('schools').select('name').eq('id', cls.school_id).single();
      schoolName = (school && school.name) || '';
    }
    currentAnnualBulletinSchool = schoolName;

    const annualDirectorContext = await directorStampContext(supabase, {
      schoolId: cls.school_id || '',
      schoolName
    });
    let directorName = annualDirectorContext.profile?.full_name || '';
    if (!directorName) {
      const rp = state.realProfile || state.profile || {};
      if (rp.role === 'directeur' && rp.full_name) directorName = rp.full_name;
    }
    currentAnnualBulletinDirector = directorName;
    currentAnnualBulletinDirectorSignatureUrl = annualDirectorContext.signatureUrl || '';
    currentAnnualBulletinDirectorStamp = annualDirectorContext.stampHTML || '';

    let teacherNames = [];
    let teacherSigners = [];
    try {
      const { data: links } = await fetchClassTeacherProfiles(supabase, cls.id, cls);
      teacherSigners = (links || []).map(link => link.profiles).filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
      teacherNames = teacherSigners
        .map(person => person.full_name)
        .filter(name => name && !String(name).includes('Aperçu'));
    } catch (e) { /* ignore */ }
    if (!teacherNames.length && cls.titulaire_id) {
      const { data: teacher } = await supabase.from('profiles')
        .select(PROFILE_LITE_WITH_NAME_COLUMNS).eq('id', cls.titulaire_id).single();
      if (teacher && teacher.full_name && !String(teacher.full_name).includes('Aperçu')) {
        const signatureUrl = await loadProfileSignature(supabase, cls.titulaire_id);
        teacherNames = [teacher.full_name];
        teacherSigners = [{ ...teacher, signature_url: signatureUrl }];
      }
    }
    const profileName = (state.realProfile && state.realProfile.full_name) || (state.profile && state.profile.full_name);
    if (!teacherNames.length && profileName && !String(profileName).includes('Aperçu')) teacherNames = [profileName];
    currentAnnualBulletinTeacher = teacherNames.join(', ');
    if (!teacherSigners.length && titularSigners.length && currentAnnualBulletinTeacher.includes(titularSigners[0].full_name)) teacherSigners = titularSigners;
    currentAnnualBulletinSigners = teacherSigners;

    const selectedExists = currentAnnualBulletinRows.some(row => String(row.s.id) === String(previousStudentId));
    const selectedStudentId = selectedExists ? previousStudentId : '';
    viewContainer.innerHTML = `
      <div class="card">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:240px">
            <label>Élève</label>
            <select id="annualBulletinStudent">
              <option value="">Tous les élèves</option>
              ${currentAnnualBulletinRows.map(row => `<option value="${esc(row.s.id)}" ${selectedStudentId === String(row.s.id) ? 'selected' : ''}>${esc(row.s.full_name || '')}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn" data-action="annual-bulletins-pdf">📄 Exporter en PDF</button>
          <button type="button" class="btn" data-action="preview-annual-bulletins">👁 Aperçu</button>
          <button type="button" class="btn" data-action="csv-annual-bulletins">📥 Exporter en Excel</button>
        </div>
      </div>
      <div class="card" style="margin-top:16px">
        <div id="annualBulletinSheets"></div>
      </div>`;
    const renderSelected = () => {
      const sheet = viewContainer.querySelector('#annualBulletinSheets');
      const studentId = viewContainer.querySelector('#annualBulletinStudent')?.value || '';
      if (sheet) {
        const html = renderBulletinsAnnuelsHTML({
          rows: currentAnnualBulletinRows,
          className: classLabel(cls),
          schoolName: currentAnnualBulletinSchool,
          schoolYear: state.activeSchoolYear || '',
          teacherName: currentAnnualBulletinTeacher,
          teacherSigners: currentAnnualBulletinSigners,
          studentId,
          directorName: currentAnnualBulletinDirector,
          directorSignatureUrl: currentAnnualBulletinDirectorSignatureUrl,
          directorStampHTML: currentAnnualBulletinDirectorStamp
        }) || '<p style="color:#64748b">Aucun élève à afficher.</p>';
        sheet.innerHTML = html;
      }
    };
    viewContainer.querySelector('#annualBulletinStudent')?.addEventListener('change', renderSelected);
    renderSelected();
  }

  function exportAnnualBulletinsCSV() {
    if (!currentAnnualBulletinRows.length || !currentAnnualBulletinClass) {
      alert('Aucun bulletin annuel à exporter.');
      return;
    }
    downloadCSV(
      'bulletins_annuels.csv',
      annualBulletinCSVRows(currentAnnualBulletinRows, classLabel(currentAnnualBulletinClass))
    );
  }

  async function exportAllAnnualBulletinsPDF(button) {
    if (!currentAnnualBulletinRows.length || !currentAnnualBulletinClass) {
      alert('Aucun bulletin annuel à exporter.');
      return;
    }
    const sheet = viewContainer.querySelector('#annualBulletinSheets');
    if (!sheet) return;
    const previousHTML = sheet.innerHTML;
    const previousText = button.textContent;
    button.disabled = true;
    button.textContent = 'Création des bulletins PDF…';
    sheet.innerHTML = renderBulletinsAnnuelsHTML({
      rows: currentAnnualBulletinRows,
      className: classLabel(currentAnnualBulletinClass),
      schoolName: currentAnnualBulletinSchool,
      schoolYear: state.activeSchoolYear || '',
      teacherName: currentAnnualBulletinTeacher,
      teacherSigners: currentAnnualBulletinSigners,
      directorName: currentAnnualBulletinDirector,
      directorSignatureUrl: currentAnnualBulletinDirectorSignatureUrl,
      directorStampHTML: currentAnnualBulletinDirectorStamp
    });
    try {
      await exportPDF(sheet, 'bulletins_annuels.pdf', {
        orientation: 'landscape',
        format: 'a4',
        margin: 6,
        onProgress: (page, total) => {
          button.textContent = `Génération PDF (page ${page}/${total})...`;
        }
      });
    } catch (error) {
      alert('Erreur lors de la création des bulletins PDF : ' + (error && error.message ? error.message : String(error)));
    } finally {
      sheet.innerHTML = previousHTML;
      button.disabled = false;
      button.textContent = previousText;
    }
  }

  function classLabel(cls) {
    return formatClassName(cls);
  }

  function annualSheetsHTML(rows, cls) {
    return `
      <div class="landscape-sheet">
      <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:12px">
        <strong style="font-size:16px">CEB DE BAGRÉ</strong><br>
        <strong>Récapitulatif annuel — ${esc(classLabel(cls))}</strong>
      </div>
      <table style="width:100%;border-collapse:collapse">
        <thead><tr>
          <th style="border:1px solid #333;padding:6px">Rang</th>
          <th style="border:1px solid #333;padding:6px">Élève</th>
          <th style="border:1px solid #333;padding:6px">Sexe</th>
          <th style="border:1px solid #333;padding:6px">T1</th>
          <th style="border:1px solid #333;padding:6px">T2</th>
          <th style="border:1px solid #333;padding:6px">T3</th>
          <th style="border:1px solid #333;padding:6px">Moy. annuelle</th>
        </tr></thead>
        <tbody>
          ${rows.map(r => {
            const rg = r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : '—';
            const nameStyle = r.isGirl ? 'color:#dc2626;font-weight:700' : 'font-weight:700';
            return `<tr>
              <td style="border:1px solid #333;padding:6px;text-align:center">${rg}</td>
              <td style="border:1px solid #333;padding:6px;${nameStyle}">${esc(r.s.full_name)}</td>
              <td style="border:1px solid #333;padding:6px;text-align:center">${r.s.gender === 'M' ? 'M' : 'F'}</td>
              <td style="border:1px solid #333;padding:6px;text-align:center">${r.t1 != null ? r.t1 : '—'}</td>
              <td style="border:1px solid #333;padding:6px;text-align:center">${r.t2 != null ? r.t2 : '—'}</td>
              <td style="border:1px solid #333;padding:6px;text-align:center">${r.t3 != null ? r.t3 : '—'}</td>
              <td style="border:1px solid #333;padding:6px;text-align:center"><strong>${r.annual != null ? r.annual : '—'}</strong></td>
            </tr>`;
          }).join('') || '<tr><td colspan="7" style="border:1px solid #333;padding:6px;text-align:center">Aucun élève</td></tr>'}
        </tbody>
      </table></div>`;
  }

  function finAnneeDecisionStyle(decision) {
    const d = String(decision || '');
    if (/redoubl/i.test(d)) return 'color:#dc2626;font-weight:700;';
    if (/abandon/i.test(d)) return 'color:#000000;font-weight:700;';
    if (/transf/i.test(d)) return 'color:#d97706;font-weight:700;';
    if (/d[eé]c[eé]d/i.test(d)) return 'color:#475569;font-weight:700;';
    return 'color:#16a34a;font-weight:700;';
  }

  function finAnneeNextClass(cls) {
    const order = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];
    const level = String(cls?.level || cls?.niveau || cls?.name || '').toUpperCase().match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/)?.[1] || '';
    const idx = order.indexOf(level);
    if (idx < 0) return '';
    if (level === 'CM2') return '6e';
    return order[idx + 1] || '';
  }

  function syncFinAnneeRowsFromUI() {
    const nextClass = finAnneeNextClass(currentClass);
    viewContainer.querySelectorAll('.fin-annee-decision').forEach(sel => {
      setStudentDecision(finAnneeState, sel.dataset.id, sel.value, nextClass);
    });
    viewContainer.querySelectorAll('.fin-annee-cceb').forEach(input => {
      setStudentCCEBDecision(finAnneeState, input.dataset.id, input.value);
    });
    viewContainer.querySelectorAll('.fin-annee-flag').forEach(box => {
      setStudentFlag(finAnneeState, box.dataset.id, box.dataset.flag, box.checked);
    });
    if (currentClass) saveFinAnneeState(currentClass.id, finAnneeState);
    currentPropRows = buildFinAnneeRows(currentAnnualRows || [], finAnneeState, { nextClass });
  }

  /** Âge entier calculé uniquement depuis la date de naissance. */
  function ageFromBirthDate(student) {
    const raw = String(student?.date_naissance || student?.dateNaissance || '').slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const now = new Date();
    let age = now.getFullYear() - year;
    if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age -= 1;
    return age >= 0 ? String(age) : '';
  }

  function renderPropClosingHTML(pageBreakBefore = true) {
    if (!currentClass) {
      currentPropClosingHTML = '';
      return '';
    }
    currentPropClosingHTML = renderFinAnneeClosingSheetHTML({
      rows: currentPropRows,
      ...currentPropClosingContext,
      pageBreakBefore
    });
    return currentPropClosingHTML;
  }

  // ── Redoubler un élève : sélection inline dans la liste des propositions ──
  function redoublantsStorageKey(classId, schoolYear) {
    return `redoublants_${classId || 'classe'}_${schoolYear || ''}`;
  }

  function readRedoublerIds(classId, schoolYear) {
    try {
      const raw = localStorage.getItem(redoublantsStorageKey(classId, schoolYear));
      if (raw === null) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : null;
    } catch (error) {
      return null;
    }
  }

  function writeRedoublerIds(classId, schoolYear, ids) {
    try {
      localStorage.setItem(redoublantsStorageKey(classId, schoolYear), JSON.stringify(ids || []));
    } catch (error) {
      console.warn('Sauvegarde locale des redoublants impossible.', error);
    }
  }

  function propositionToolbarHTML() {
    return `
      ${redoublerMode ? `
        <button class="btn" data-action="validate-redoubler" style="background:#16a34a;border-color:#16a34a">✅ Valider la décision du conseil</button>
        <button class="btn secondary" data-action="cancel-redoubler">Annuler</button>
        <span style="color:#475569;font-weight:600">Cochez les élèves qui redoublent, puis validez.</span>
      ` : `
        <button class="btn" data-action="toggle-redoubler">🔁 Redoubler un élève</button>
        <button class="btn" data-action="preview-prop">👁 Aperçu</button>
        <button class="btn" data-action="pdf-prop">📄 Exporter en PDF</button>
        <button class="btn secondary" data-action="csv-prop">📥 Exporter en Excel</button>
      `}
      ${conseilStatusMessage ? `<span id="conseilDecisionStatus" role="status" aria-live="polite" style="color:#16a34a;font-weight:700">${esc(conseilStatusMessage)}</span>` : ''}`;
  }

  function refreshPropositionArea() {
    const panel = viewContainer.querySelector('#finAnneeListePanel');
    if (!panel || !currentClass) {
      renderProposition();
      return;
    }
    const toolbar = panel.querySelector('#propToolbar');
    if (toolbar) toolbar.innerHTML = propositionToolbarHTML();
    const sheet = panel.querySelector('#propSheet');
    if (sheet) sheet.innerHTML = propSheetsHTML(currentPropRows, currentClass, true);
  }

  function startRedoublerMode() {
    redoublerMode = true;
    conseilStatusMessage = '';
    syncFinAnneeRowsFromUI();
    refreshPropositionArea();
  }

  function cancelRedoublerMode() {
    redoublerMode = false;
    conseilStatusMessage = '';
    syncFinAnneeRowsFromUI();
    refreshPropositionArea();
  }

  async function validateRedoublerDecision() {
    if (!currentClass || !currentPropRows.length) return;
    syncFinAnneeRowsFromUI();
    const decisions = {};
    const checkedIds = [];
    viewContainer.querySelectorAll('.prop-redoubler-check').forEach(box => {
      const studentId = box.dataset.redoublerId;
      if (!studentId) return;
      decisions[String(studentId)] = box.checked ? 'Redouble' : 'Passe';
      if (box.checked) checkedIds.push(String(studentId));
    });
    if (!Object.keys(decisions).length) {
      currentPropRows.forEach(row => {
        const isRepeating = /redoubl/i.test(row.decision);
        decisions[String(row.s.id)] = isRepeating ? 'Redouble' : 'Passe';
        if (isRepeating) checkedIds.push(String(row.s.id));
      });
    }
    const nextClass = finAnneeNextClass(currentClass);
    Object.entries(decisions).forEach(([studentId, decision]) => {
      setStudentDecision(finAnneeState, studentId, decision, nextClass);
    });
    saveFinAnneeState(currentClass.id, finAnneeState);
    const schoolYear = currentClass.year || state.activeSchoolYear || '';
    // Clé locale dédiée : la liste des redoublants reste disponible même hors ligne.
    writeRedoublerIds(currentClass.id, schoolYear, checkedIds);
    // Supabase reste optionnel : toute absence de table/colonne est absorbée par le helper.
    await saveCouncilDecisions(supabase, { classId: currentClass.id, schoolYear, decisions });
    finAnneeState = {
      ...finAnneeState,
      decisions: { ...finAnneeState.decisions, ...decisions }
    };
    currentPropRows = buildFinAnneeRows(currentAnnualRows || [], finAnneeState, { nextClass });
    redoublerMode = false;
    conseilStatusMessage = `✅ Décision du conseil enregistrée : ${checkedIds.length} redoublant(s), ${Object.keys(decisions).length - checkedIds.length} passant(s).`;
    await renderProposition();
    setTimeout(() => {
      conseilStatusMessage = '';
      const status = viewContainer.querySelector('#conseilDecisionStatus');
      if (status) status.remove();
    }, 6000);
  }

  function propSheetsHTML(rows, cls, editable = false) {
    const list = rows || [];
    const nextClass = finAnneeNextClass(cls);
    const passLabel = nextClass === '6e' ? 'Admis au CEPD' : 'Passe';
    const colCount = 13;
    const firstPageRows = 20;
    const continuationPageRows = 25;
    const firstChunk = list.slice(0, firstPageRows);
    const continuationChunk = list.slice(firstPageRows);
    const continuationChunks = [];
    for (let i = 0; i < continuationChunk.length; i += continuationPageRows) {
      continuationChunks.push(continuationChunk.slice(i, i + continuationPageRows));
    }
    const showChecks = editable && redoublerMode;
    const yearLabel = cls?.year || state.activeSchoolYear || '—';
    const cebLabel = currentPropCebName || state.profile?.ceb || 'BAGRÉ';

    const decisionStyle = decision => {
      const value = String(decision || '');
      if (/redoubl/i.test(value)) return 'color:#dc2626;font-weight:700;';
      if (/passe|promu|admis/i.test(value)) return 'color:#15803d;font-weight:700;';
      return 'color:#0f172a;font-weight:700;';
    };

    const renderRow = (r, globalIndex) => {
      const rg = r.abandon ? 'A' : (r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : '—');
      const genderColor = r.isGirl ? '#dc2626' : '#0f172a';
      const genderTextStyle = `color:${genderColor};`;
      const genderBoldStyle = `color:${genderColor};font-weight:700;`;
      const nameStyle = `color:${genderColor};font-weight:700;`;
      const annualTxt = r.abandon ? '0.00' : (r.annual != null ? Number(r.annual).toFixed(2) : '—');
      const decision = String(r.decision || (editable ? passLabel : ''));
      const ageLabel = ageFromBirthDate(r.s) || '—';
      const scolarite = computeStudentScolarite(r.s, cls?.level || cls?.niveau || cls?.name || '');
      const handicapType = (r.s?.is_handicap || String(r.s?.handicap || '').trim() || getHandicapCode(r.s)) ? getHandicapCode(r.s) : '';
      const handicapStyle = handicapType ? 'color:#dc2626;font-weight:700;' : genderTextStyle;
      const t1Style = 'color:#1d4ed8;background:#eff6ff;font-weight:700;';
      const t2Style = 'color:#6d28d9;background:#f5f3ff;font-weight:700;';
      const t3Style = 'color:#b45309;background:#fffbeb;font-weight:700;';
      const annualStyle = 'color:#15803d;background:#f0fdf4;font-weight:700;';
      const checked = /redoubl/i.test(decision) ? ' checked' : '';
      const numberCell = showChecks
        ? `<label class="prop-redoubler-cell"><input type="checkbox" class="prop-redoubler-check no-print" data-redoubler-id="${esc(r.s.id)}"${checked} aria-label="Redoubler ${esc(r.s.full_name || '')}"><span class="prop-row-number">${globalIndex + 1}</span></label>`
        : `${globalIndex + 1}`;
      return `<tr style="${genderTextStyle}">
        <td class="prop-num-cell" style="${genderBoldStyle}">${numberCell}</td>
        <td class="nom-cell" style="${nameStyle}">${esc(r.s.full_name || '')}</td>
        <td class="prop-center-cell" style="${genderBoldStyle}">${r.s.gender === 'M' ? 'M' : (r.s.gender === 'F' ? 'F' : '—')}</td>
        <td class="prop-center-cell" style="${genderTextStyle}">${esc(ageLabel)}</td>
        <td class="prop-center-cell" style="${genderTextStyle}">${scolarite > 0 ? String(scolarite).padStart(2, '0') : '—'}</td>
        <td class="prop-center-cell" style="${handicapStyle}">${esc(handicapType)}</td>
        <td class="prop-center-cell" style="${t1Style}">${r.t1 != null ? Number(r.t1).toFixed(2) : '—'}</td>
        <td class="prop-center-cell" style="${t2Style}">${r.t2 != null ? Number(r.t2).toFixed(2) : '—'}</td>
        <td class="prop-center-cell" style="${t3Style}">${r.t3 != null ? Number(r.t3).toFixed(2) : '—'}</td>
        <td class="prop-center-cell" style="${annualStyle}">${annualTxt}</td>
        <td class="prop-center-cell" style="${genderBoldStyle}">${esc(rg)}</td>
        <td class="prop-decision-cell" style="${decisionStyle(decision)}">${esc(decision)}</td>
        <td class="prop-cceb-cell" style="${genderTextStyle}">${editable
          ? `<input type="text" class="fin-annee-cceb no-print-input" data-id="${esc(r.s.id)}" value="${esc(r.ccebDecision || '')}" placeholder="" style="color:${genderColor}">`
          : esc(r.ccebDecision || '')}</td>
      </tr>`;
    };

    const tableHTML = (chunk, startIndex) => `
      <table class="prop-list-table">
        <colgroup>
          <col class="col-num">
          <col class="col-name">
          <col class="col-narrow"><col class="col-narrow"><col class="col-narrow"><col class="col-narrow">
          <col class="col-narrow"><col class="col-narrow"><col class="col-narrow">
          <col class="col-narrow"><col class="col-narrow">
          <col class="col-decision">
          <col class="col-cceb">
        </colgroup>
        <thead>
          <tr>
            <th class="prop-num-cell">N°</th>
            <th class="prop-name-head">Nom et Prénom(s)</th>
            <th class="vertical-header">Sexe</th>
            <th class="vertical-header">Âge</th>
            <th class="vertical-header">Scolarité</th>
            <th class="vertical-header">Handicap</th>
            <th class="vertical-header">Moy. T1</th>
            <th class="vertical-header">Moy. T2</th>
            <th class="vertical-header">Moy. T3</th>
            <th class="vertical-header">Moy. Gén.</th>
            <th class="vertical-header">Rang</th>
            <th class="prop-decision-head">Proposition</th>
            <th class="prop-cceb-head">Décision du CCEB</th>
          </tr>
        </thead>
        <tbody>
          ${chunk.map((r, i) => renderRow(r, startIndex + i)).join('') || `<tr><td colspan="${colCount}" style="text-align:center;padding:8px">Aucun élève</td></tr>`}
        </tbody>
      </table>`;

    const headerHTML = `
      <div class="prop-list-header">
        <div class="prop-list-header-left">
          <div>Circonscription d'Éducation de Base de ${esc(cebLabel)}</div>
          <div>École : ${esc(currentPropSchoolName || '—')}</div>
          <div>Classe : ${esc(classLabel(cls))}</div>
        </div>
        <div class="prop-list-header-right">Année scolaire : ${esc(yearLabel)}</div>
      </div>
      <div class="prop-list-title">PROPOSITIONS DE FIN D'ANNÉE</div>`;

    return `
      <style>
        @page { size: A4 landscape; margin: 5mm; }
        @page finAnneeListe { size: A4 landscape; margin: 5mm; }
        .fin-annee-liste-sheet { page: finAnneeListe; width:100%; max-width:297mm; box-sizing:border-box; background:#fff; border:2px solid #000; outline:1px solid #000; outline-offset:-4px; padding:6mm; margin:0 auto 16px; }
        .proposition-pages { width:100%; overflow:visible; }
        .prop-table-wrap { width:100%; overflow:visible; }
        .prop-list-header { display:flex; justify-content:space-between; align-items:flex-start; gap:14px; border-bottom:2px solid #000; padding-bottom:6px; margin-bottom:10px; font-size:11px; line-height:1.4; font-weight:700; }
        .prop-list-header-left { text-align:left; }
        .prop-list-header-right { text-align:right; white-space:nowrap; }
        .prop-list-title { margin:0 0 8px; text-align:center; font-size:16px; font-weight:800; text-transform:uppercase; }
        .prop-list-table { width:100%; border-collapse:collapse; background:#fff; table-layout:fixed; font-size:9.5pt; }
        .prop-list-table .col-num { width:38px; }
        .prop-list-table .col-name { width:auto; min-width:190px; }
        .prop-list-table .col-narrow { width:42px; }
        .prop-list-table .col-decision { width:110px; min-width:95px; }
        .prop-list-table .col-cceb { width:105px; }
        .prop-list-table th, .prop-list-table td { border:1px solid #000000 !important; padding:5px 6px; font-size:9pt; line-height:1.15; vertical-align:middle; overflow-wrap:break-word; word-wrap:break-word; }
        .prop-list-table { border-collapse:collapse !important; }
        .prop-list-table th { background:#f1f5f9; font-weight:700; white-space:normal; }
        .prop-list-table .vertical-header { width:42px; min-width:38px; max-width:46px; height:82px; padding:4px 2px; writing-mode:vertical-rl; -webkit-writing-mode:vertical-rl; transform:rotate(180deg); white-space:nowrap; text-align:center; vertical-align:middle; }
        .prop-list-table .prop-num-cell { width:38px; text-align:center; padding-left:2px; padding-right:2px; }
        .prop-list-table .prop-name-head { text-align:left; white-space:nowrap; }
        .prop-list-table td.nom-cell { min-width:190px; text-align:left; padding:5px 8px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .prop-list-table .prop-center-cell { text-align:center; }
        .prop-list-table .prop-decision-head,
        .prop-list-table .prop-decision-cell { min-width:95px; text-align:center; font-weight:700; }
        .prop-list-table .prop-cceb-head,
        .prop-list-table .prop-cceb-cell { text-align:center; }
        .prop-list-table .no-print-input { width:100%; min-width:0; box-sizing:border-box; font-size:9pt; padding:2px; border:1px solid #94a3b8; background:#fff; }
        .prop-redoubler-cell { display:inline-flex; align-items:center; justify-content:center; gap:3px; white-space:nowrap; }
        .prop-redoubler-cell input { width:13px; height:13px; margin:0; accent-color:#dc2626; }
        .prop-row-number { font-weight:700; }

        @media print {
          .proposition-pages { overflow:visible !important; }
          .fin-annee-liste-sheet { padding:3mm !important; border:2px solid #000 !important; outline:1px solid #000 !important; outline-offset:-4px !important; margin:0 !important; }
          .prop-list-table { font-size:8pt !important; }
          .prop-list-table th, .prop-list-table td { padding:4px 3px !important; font-size:8pt !important; line-height:1.05 !important; }
          .prop-list-table .vertical-header { height:82px !important; padding:3px 2px !important; white-space:nowrap !important; }
          .prop-list-table thead { display:table-header-group !important; }
          .prop-list-table tr { break-inside:avoid !important; page-break-inside:avoid !important; }
          .prop-continued-wrap { break-before:page !important; page-break-before:always !important; margin-top:0 !important; }
          .prop-continued-wrap .prop-list-table thead { display:table-header-group !important; }
          .prop-list-table .no-print { display:none !important; }
          .prop-list-table .no-print-input { border:none !important; background:transparent !important; padding:0 !important; appearance:none; -webkit-appearance:none; }
          .prop-list-table select.no-print-input { color:#000 !important; }
        }
      </style>
      <div class="proposition-pages">
        <div class="proposition-sheet landscape-sheet fin-annee-liste-sheet prop-main-sheet print-sheet-box">
          ${headerHTML}
          <div class="prop-table-wrap">${tableHTML(firstChunk, 0)}</div>
        </div>
        ${continuationChunks.map((chunk, idx) => {
          const startIndex = firstPageRows + idx * continuationPageRows;
          return `<div class="proposition-sheet landscape-sheet fin-annee-liste-sheet prop-main-sheet print-sheet-box">
            <div class="prop-table-wrap">${tableHTML(chunk, startIndex)}</div>
          </div>`;
        }).join('')}
        ${currentPropClosingHTML}
      </div>`;
  }


  async function loadAnnualData(cls) {
    const students = await cachedRows(cacheKeys.students(cls.id), () => loadAllClassStudents(cls));
    const list = sortStudents(students || []);
    const cacheKeyAnnual = cacheKey('annual', { class_id: cls.id, year: cls.year || state.activeSchoolYear || '' });
    const cached = getCached(cacheKeyAnnual);
    if (cached !== undefined) {
      refreshCached(cacheKeyAnnual, () => getStudentAnnual(supabase, cls, list));
      return cached;
    }
    const rows = await getStudentAnnual(supabase, cls, list);
    setCached(cacheKeyAnnual, rows);
    return rows;
  }

  async function renderAnnuel() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    const rows = await loadAnnualData(cls);
    currentAnnualRows = rows;
    viewContainer.innerHTML = `
      <div class="card landscape-sheet" id="annuelSheet">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <h3 style="margin:0;flex:1">Moyenne annuelle — ${esc(classLabel(cls))}</h3>
          <button class="btn" data-action="preview-annuel">👁 Aperçu</button>
          <button class="btn" data-action="csv-annuel">📥 Exporter en Excel</button>
          <button class="btn secondary" data-action="pdf-annuel">📄 Exporter en PDF</button>
        </div>
        <div class="table-wrap" style="margin-top:12px">
          <table>
            <thead><tr><th>N°</th><th>Rang</th><th>Élève</th><th>Sexe</th><th>T1</th><th>T2</th><th>T3</th><th>Moy. annuelle</th><th>Statut</th></tr></thead>
            <tbody>
              ${rows.map((r, i) => {
                const rg = r.abandon ? 'A' : (r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : '—');
                const annualTxt = r.abandon ? '0.00' : (r.annual != null ? r.annual : '—');
                const statutTxt = (r.abandon || r.s.status === 'A') ? 'A' : 'Actif';
                return `<tr>
                  <td>${i + 1}</td>
                  <td>${rg}</td>
                  <td>${r.isGirl ? `<strong style="color:#dc2626">${esc(r.s.full_name)}</strong>` : `<strong>${esc(r.s.full_name)}</strong>`}</td>
                  <td>${r.s.gender === 'M' ? 'M' : 'F'}</td>
                  <td>${r.t1 != null ? r.t1 : '—'}</td>
                  <td>${r.t2 != null ? r.t2 : '—'}</td>
                  <td>${r.t3 != null ? r.t3 : '—'}</td>
                  <td><strong>${annualTxt}</strong></td>
                  <td>${statutTxt}</td>
                </tr>`;
              }).join('') || '<tr><td colspan="9">Aucun élève</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function exportAnnuelCSV() {
    if (!currentAnnualRows.length || !currentClass) { alert('Ouvrez la Moyenne annuelle d\'abord.'); return; }
    const rows = [['N°', 'Rang', 'Élève', 'Sexe', 'T1', 'T2', 'T3', 'Moyenne annuelle', 'Statut']];
    currentAnnualRows.forEach((r, i) => {
      const rg = r.abandon ? 'A' : (r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : '');
      const annualTxt = r.abandon ? '0.00' : (r.annual != null ? r.annual : '');
      const statutTxt = (r.abandon || r.s.status === 'A') ? 'A' : 'Actif';
      rows.push([i + 1, rg, r.s.full_name, r.s.gender === 'M' ? 'M' : 'F', r.t1, r.t2, r.t3, annualTxt, statutTxt]);
    });
    downloadCSV('moyenne_annuelle.csv', rows);
  }

  async function renderProposition() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    currentPropSchoolName = '';
    currentPropCebName = 'BAGRÉ';
    if (cls.school_id) {
      const { data: school } = await supabase.from('schools').select('*').eq('id', cls.school_id).single();
      currentPropSchoolName = (school && school.name) || '';
      currentPropCebName = (school && school.ceb) || state.profile?.ceb || 'BAGRÉ';
    }
    currentAnnualRows = await loadAnnualData(cls);
    const schoolYear = cls.year || state.activeSchoolYear || '';
    finAnneeState = loadFinAnneeState(cls.id);
    const councilDecisions = await loadCouncilDecisions(supabase, cls.id, schoolYear);
    if (councilDecisions && Object.keys(councilDecisions).length) {
      finAnneeState = {
        ...finAnneeState,
        decisions: { ...finAnneeState.decisions, ...councilDecisions }
      };
    }
    // Les identifiants validés par le conseil sont aussi conservés sous la clé dédiée.
    const storedRedoublerIds = readRedoublerIds(cls.id, schoolYear);
    if (storedRedoublerIds) {
      const storedSet = new Set(storedRedoublerIds);
      (currentAnnualRows || []).forEach(row => {
        const studentId = String(row.s.id);
        if (storedSet.has(studentId)) {
          setStudentDecision(finAnneeState, studentId, 'Redouble', finAnneeNextClass(cls));
        } else if (/redoubl/i.test(String((finAnneeState.decisions || {})[studentId] || ''))) {
          // La clé dédiée fait foi : un élève décoché redevient passant.
          setStudentDecision(finAnneeState, studentId, 'Passe', finAnneeNextClass(cls));
        }
      });
    }
    currentPropRows = buildFinAnneeRows(currentAnnualRows, finAnneeState, { nextClass: finAnneeNextClass(cls) });
    const [teacherResult, schoolTeachersResult] = await Promise.all([
      fetchClassTeacherProfiles(supabase, cls.id, cls),
      cls.school_id
        ? supabase.from('profiles').select('id,full_name,signature_url,role')
          .eq('school_id', cls.school_id).eq('role', 'titulaire').order('full_name')
        : Promise.resolve({ data: [], error: null })
    ]);
    if (teacherResult.error) throw teacherResult.error;
    let schoolTeachers = schoolTeachersResult.data || [];
    if (schoolTeachersResult.error && cls.school_id) {
      const fallback = await supabase.from('profiles').select('id,full_name,signature_url,role')
        .eq('ecole_id', cls.school_id).eq('role', 'titulaire').order('full_name');
      if (fallback.error) throw fallback.error;
      schoolTeachers = fallback.data || [];
    }
    const signerMap = new Map((schoolTeachers || []).filter(person => person?.id).map(person => [String(person.id), person]));
    let teacherSigners = (teacherResult.data || []).map(link => link.profiles).filter(Boolean);
    teacherSigners.forEach(person => {
      if (person.id) signerMap.set(String(person.id), { ...signerMap.get(String(person.id)), ...person });
    });
    teacherSigners = Array.from(signerMap.values());
    if (!teacherSigners.length && cls.titulaire_id) {
      const { data: teacher, error } = await supabase.from('profiles')
        .select('id,full_name,signature_url').eq('id', cls.titulaire_id).maybeSingle();
      if (error) throw error;
      if (teacher) teacherSigners = [teacher];
    }
    if (!teacherSigners.length && actualProfile.full_name && (
      actualProfile.role === 'titulaire'
      || String(actualProfile.class_id || actualProfile.classe_id || '') === String(cls.id)
    )) teacherSigners = [actualProfile];
    const directorContext = await directorStampContext(supabase, {
      schoolId: cls.school_id || '',
      schoolName: currentPropSchoolName
    });
    const directorProfile = directorContext.profile || (actualProfile.role === 'directeur' ? actualProfile : null);
    let chefProfile = null;
    try {
      const chefResult = await supabase.from('profiles')
        .select('id,full_name,signature_url,sexe,role')
        .eq('role', 'chef_ceb').order('full_name').limit(1).maybeSingle();
      chefProfile = chefResult.data || null;
      if (!chefProfile) {
        const encadreurResult = await supabase.from('profiles')
          .select('id,full_name,signature_url,sexe,role')
          .eq('role', 'encadreur').order('full_name').limit(1).maybeSingle();
        chefProfile = encadreurResult.data || null;
      }
    } catch (error) {
      chefProfile = null;
    }
    currentPropClosingContext = {
      schoolName: currentPropSchoolName || state.profile?.ecole_nom || '',
      className: classLabel(cls),
      schoolYear,
      directorName: directorProfile?.full_name || '',
      directorStampHTML: directorContext.stampHTML || (directorProfile ? stampHTMLForProfile({ ...directorProfile, role: 'directeur' }, currentPropSchoolName) : ''),
      directorSignatureUrl: directorContext.signatureUrl || (directorProfile ? signatureUrlForProfile(directorProfile) : ''),
      chefName: chefProfile?.full_name || '',
      chefStampHTML: chefProfile
        ? stampHTMLForProfile({ ...chefProfile, role: chefProfile.role }, `CEB de ${currentPropCebName || 'Bagré'}`)
        : '',
      chefSignatureUrl: chefProfile ? signatureUrlForProfile(chefProfile) : '',
      teacherSigners,
      editable: false,
      idPrefix: 'titClosing'
    };
    const statsHTML = renderFinAnneeClosingSheetHTML({
      rows: currentPropRows,
      ...currentPropClosingContext,
      idPrefix: 'titFinAnnee',
      pageBreakBefore: false
    });
    renderPropClosingHTML(true);
    viewContainer.innerHTML = `
      <div class="card">
        <div class="no-print" style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
          <button class="btn ${finAnneeTab==='liste'?'':'secondary'}" data-action="fin-annee-tab" data-tab="liste">📋 Feuille 1 — Liste nominative</button>
          <button class="btn ${finAnneeTab==='stats'?'':'secondary'}" data-action="fin-annee-tab" data-tab="stats">📊 Feuille 2 — Tableau Statistique</button>
        </div>
        <div id="finAnneeListePanel" style="margin-top:12px;${finAnneeTab==='liste'?'':'display:none'}">
          <div id="propToolbar" class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">${propositionToolbarHTML()}</div>
          <div id="propSheet" class="landscape-sheet">${propSheetsHTML(currentPropRows, cls, true)}</div>
        </div>
        <div id="finAnneeStatsPanel" style="margin-top:12px;${finAnneeTab==='stats'?'':'display:none'}">
          <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <button class="btn" data-action="fin-annee-stats-preview">👁 Aperçu</button>
            <button class="btn secondary" data-action="fin-annee-stats-excel">📥 Exporter en Excel</button>
          </div>
          <div id="finAnneeStatsSheetWrap">${statsHTML}</div>
        </div>
      </div>`;
  }

  function exportPropCSV() {
    syncFinAnneeRowsFromUI();
    if (!currentPropRows.length || !currentClass) { alert("Ouvrez les Propositions de fin d'année d'abord."); return; }
    const rows = [['N°', 'Nom et Prénom(s)', 'Sexe', 'Âge', 'Scolarité', 'Handicap', 'Moy. T1', 'Moy. T2', 'Moy. T3', 'Moy. Gén.', 'Rang', 'Proposition du conseil', 'Décision du CCEB']];
    currentPropRows.forEach((r, i) => {
      const rg = r.abandon ? 'A' : (r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : '');
      const annualTxt = r.abandon ? '0.00' : (r.annual != null ? Number(r.annual).toFixed(2) : '');
      const ageLabel = ageFromBirthDate(r.s);
      const scolarite = computeStudentScolarite(r.s, currentClass?.level || currentClass?.niveau || currentClass?.name || '');
      const handicapType = (r.s?.is_handicap || String(r.s?.handicap || '').trim() || getHandicapCode(r.s)) ? getHandicapCode(r.s) : '';
      rows.push([i + 1, r.s.full_name, r.s.gender === 'M' ? 'M' : (r.s.gender === 'F' ? 'F' : ''), ageLabel, scolarite > 0 ? String(scolarite).padStart(2, '0') : '', handicapType, r.t1, r.t2, r.t3, annualTxt, rg, r.decision || '', r.ccebDecision || '']);
    });
    downloadCSV('propositions_fin_annee.csv', rows);
  }

  async function loadPai(classId, term, schoolId, schoolYear = state.activeSchoolYear || '') {
    return await loadPaiRecord(supabase, classId, term, {
      schoolId,
      schoolYear
    });
  }

  async function renderSchoolSynoptique() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    if (!cls.school_id) {
      viewContainer.innerHTML = '<div class="empty">Aucune école associée à votre classe.</div>';
      return;
    }
    const term = schoolSynTerm;
    try {
      const { schools: loadedSchools, classesData } = await loadSynoptiqueSchoolsData(supabase, [cls.school_id]);
      const schoolData = (loadedSchools || [])[0] || { id: cls.school_id, name: state.profile?.ecole_nom || 'École' };
const computed = computeTableauSynoptique({ schools: [schoolData], classesData, term });
      const scopeKey = 'titulaire';
      const commentScopeKey = `titulaire_${schoolData.id}_T${term}_${state.activeSchoolYear || ''}`;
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
        signerTitle: 'Le Titulaire',
        signerName: actualProfile.full_name || '',
        signerProfile: titularSigners[0] || actualProfile,
        evaluatedSubjectNormIds // new: pass evaluated subject normalised IDs
      };
      viewContainer.innerHTML = `
        <div class="card">
          <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div class="form-group" style="margin:0;min-width:190px">
              <label>École</label>
              <input type="text" value="${esc(schoolData.name || '')}" readonly>
            </div>
            <div class="form-group" style="margin:0;min-width:170px">
              <label for="titSynTerm">Trimestre</label>
              <select id="titSynTerm">
                <option value="1"${term === 1 ? ' selected' : ''}>1er Trimestre</option>
                <option value="2"${term === 2 ? ' selected' : ''}>2e Trimestre</option>
                <option value="3"${term === 3 ? ' selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            <button type="button" class="btn" id="titSynPreviewBtn">👁 Aperçu</button>
            <button type="button" class="btn secondary" id="titSynPdfBtn">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" data-action="share-pdf">📤 Partager le PDF</button>
            <button type="button" class="btn secondary" id="titSynExcelBtn">📥 Exporter en Excel</button>
          </div>
          ${renderDisciplinesFilterBar(selected, evaluatedSubjectNormIds)}
        </div>
        <div id="titSynSheet" style="margin-top:16px">${renderTableauSynoptiqueHTML({ ...renderArgs, selectedDisciplines: selected, comments: loadSynoptiqueComments(commentScopeKey), editable: true })}</div>
      `;
      wireSynoptiqueInteractiveControls({
        container: viewContainer,
        sheetSelector: '#titSynSheet',
        scopeKey,
        commentScopeKey,
        getRenderArgs: () => renderArgs,
        pdfBtn: viewContainer.querySelector('#titSynPdfBtn'),
        excelBtn: viewContainer.querySelector('#titSynExcelBtn'),
        previewBtn: viewContainer.querySelector('#titSynPreviewBtn'),
        filenameBase: `tableau_synoptique_${String(schoolData.name || 'ecole').replace(/\s+/g, '_')}_T${term}`
      });
      viewContainer.querySelector('#titSynTerm')?.addEventListener('change', event => {
        schoolSynTerm = Number(event.target.value) || 1;
        renderSchoolSynoptique();
      });
    } catch (error) {
      viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger le synoptique de l'école : ${esc(error.message || error)}</div>`;
    }
  }

  async function renderClassSynoptique() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    if (!cls.school_id) {
      viewContainer.innerHTML = '<div class="empty">Aucune école associée à votre classe.</div>';
      return;
    }
    const term = classSynTerm;
    try {
      const { schools: loadedSchools, classesData } = await loadSynoptiqueSchoolsData(supabase, [cls.school_id]);
      const schoolData = (loadedSchools || [])[0] || { id: cls.school_id, name: state.profile?.ecole_nom || 'École' };
      const scopedClasses = (classesData || []).filter(item => item && item.cls && String(item.cls.id) === String(cls.id));
      const computed = computeTableauSynoptique({ schools: [schoolData], classesData: scopedClasses, term });
      const className = formatClassName(cls);
      const scopeKey = 'titulaire_classe';
      const commentScopeKey = `titulaire_classe_${cls.id}_T${term}_${state.activeSchoolYear || ''}`;
      const selected = loadSelectedDisciplines(scopeKey);
      const toList = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.data)) ? x.data : (x instanceof Set) ? Array.from(x) : (x && typeof x === 'object') ? Object.values(x) : [];
      const evaluatedSubjectNormIds = computeEvaluatedDisciplines(toList(scopedClasses), term);
      const renderArgs = {
        computed,
        activeSchoolYear: state.activeSchoolYear || '',
        isSingleSchool: true,
        schoolName: schoolData.name,
        className,
        signerTitle: 'Le Titulaire',
        signerName: actualProfile.full_name || '',
        signerProfile: titularSigners[0] || actualProfile,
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
              <label>Classe</label>
              <input type="text" value="${esc(className)}" readonly>
            </div>
            <div class="form-group" style="margin:0;min-width:170px">
              <label for="titClsSynTerm">Trimestre</label>
              <select id="titClsSynTerm">
                <option value="1"${term === 1 ? ' selected' : ''}>1er Trimestre</option>
                <option value="2"${term === 2 ? ' selected' : ''}>2e Trimestre</option>
                <option value="3"${term === 3 ? ' selected' : ''}>3e Trimestre</option>
              </select>
            </div>
            <button type="button" class="btn" id="titClsSynPreviewBtn">👁 Aperçu</button>
            <button type="button" class="btn secondary" id="titClsSynPdfBtn">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" id="titClsSynExcelBtn">📥 Exporter en Excel</button>
          </div>
          ${renderDisciplinesFilterBar(selected, evaluatedSubjectNormIds)}
        </div>
        <div id="titClsSynSheet" style="margin-top:16px">${renderTableauSynoptiqueHTML({ ...renderArgs, selectedDisciplines: selected, comments: loadSynoptiqueComments(commentScopeKey), editable: true })}</div>
      `;
      wireSynoptiqueInteractiveControls({
        container: viewContainer,
        sheetSelector: '#titClsSynSheet',
        scopeKey,
        commentScopeKey,
        getRenderArgs: () => renderArgs,
        pdfBtn: viewContainer.querySelector('#titClsSynPdfBtn'),
        excelBtn: viewContainer.querySelector('#titClsSynExcelBtn'),
        previewBtn: viewContainer.querySelector('#titClsSynPreviewBtn'),
        filenameBase: `synoptique_classe_${String(className || 'classe').replace(/\s+/g, '_')}_T${term}`
      });
      viewContainer.querySelector('#titClsSynTerm')?.addEventListener('change', event => {
        classSynTerm = Number(event.target.value) || 1;
        renderClassSynoptique();
      });
    } catch (error) {
      viewContainer.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger le synoptique de la classe : ${esc(error.message || error)}</div>`;
    }
  }

  async function renderSynthese() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    myClassLevel = cls.level || null;
    updateExamBlancNav();
    const [subjects, students, school, teacherResult, conseilResult, visaResult] = await Promise.all([
      getSubjectsForClass(cls),
      cachedRows(cacheKeys.students(cls.id), () => loadAllClassStudents(cls), refreshActiveView),
      cls.school_id
        ? cachedRows(cacheKey('schools', { id: cls.school_id }), () => supabase
          .from('schools').select('name').eq('id', cls.school_id).single())
        : Promise.resolve(null),
      fetchClassTeacherProfiles(supabase, cls.id, cls).catch(() => ({ data: [] })),
      fetchSchoolConseilByClass(supabase, cls.school_id).catch(() => ({})),
      cachedRows(cacheKeys.registre(cls.id), () => supabase
        .from('registre_configs').select('visa_directeur').eq('classe_id', cls.id)).catch(() => [])
    ]);
    const list = sortStudents(students || []);
    // La Fiche Synthèse lit les notes via le helper partagé (mêmes lignes que
    // le Cahier de notes et les Bulletins trimestriels).
    const allNotes = await cachedRows(
      cacheKeys.notes(cls.id, { by: 'class-alias' }),
      () => loadClassNotesRows(cls.id, list),
      refreshActiveView
    ) || [];
    const schoolName = (school && school.name) || '';
    let teacherNames = [];
    let teacherSigners = [];
    try {
      teacherSigners = (teacherResult.data || []).map(link => link.profiles)
        .filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
      teacherNames = teacherSigners.map(person => person.full_name);
    } catch (e) { /* ignore */ }
    const profileName = (state.realProfile && state.realProfile.full_name) || (state.profile && state.profile.full_name);
    if (!teacherNames.length && profileName && !String(profileName).includes('Aperçu')) teacherNames = [profileName];
    const conseilByClass = conseilResult || {};

    const term = parseInt((viewContainer.querySelector('#synthTerm') && viewContainer.querySelector('#synthTerm').value) || '1', 10);
    const visaDirecteur = (visaResult || []).map(config => config.visa_directeur).find(Boolean) || '';
    if (!teacherSigners.length && titularSigners.length && teacherNames.join(', ').includes(titularSigners[0].full_name)) teacherSigners = titularSigners;

    // Ces quatre chargements sont indépendants : une seule attente réseau.
    const [effectifs, pai, directorCtx, attendanceRate] = await Promise.all([
      loadEffectifs(supabase, cls.id, term, computeEffectifDefaults(list, allNotes, term)),
      loadPai(cls.id, term, cls.school_id, cls.year || cls.annee_scolaire || state.activeSchoolYear || '').catch(error => {
        console.error('Impossible de charger le PAI depuis Supabase.', error);
        alert('Impossible de charger les données du PAI : ' + (error && error.message ? error.message : String(error)));
        return null;
      }),
      directorStampContext(supabase, { schoolId: cls.school_id, name: visaDirecteur, schoolName }),
      fetchBilanAttendanceRate(supabase, {
        classId: cls.id, schoolId: cls.school_id, schoolYear: state.activeSchoolYear, cls, students: list
      }).catch(() => null)
    ]);
    const directorIsSelf = actualProfile.role === 'directeur' && profileMatchesVisa(visaDirecteur, actualProfile);
    const directorSignatureUrl = directorCtx.signatureUrl
      || (directorIsSelf ? signatureUrlForProfile(actualProfile) : '');
    const directorStampSVG = directorCtx.stampHTML
      || (directorIsSelf ? stampHTMLForProfile(actualProfile, schoolName) : '');
    currentSynthese = { schoolName, cls, list, subjects, allNotes, teacherNames, teacherSigners, term, pai, visaDirecteur, directorSignatureUrl, directorStampSVG, directorName: directorCtx.profile?.full_name || '', effectifs };

    viewContainer.innerHTML = `
      <div class="card">
        <style>@media print { .synthese-save-button { display: none !important; } }</style>
        <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:180px">
            <label>Trimestre</label>
            <select id="synthTerm">
              <option value="1" ${term === 1 ? 'selected' : ''}>1er Trimestre</option>
              <option value="2" ${term === 2 ? 'selected' : ''}>2e Trimestre</option>
              <option value="3" ${term === 3 ? 'selected' : ''}>3e Trimestre</option>
            </select>
          </div>
          <button class="btn" data-action="preview-synth">👁 Aperçu</button>
          <button class="btn" data-action="synth-pdf">📄 Exporter en PDF</button>
          <button class="btn secondary" data-action="csv-synth">📥 Exporter en Excel</button>
          <button class="btn secondary" data-action="synth-word">📝 Exporter en Word (.doc)</button>
          <button class="btn no-print synthese-save-button" data-action="save-synthese">💾 Enregistrer la fiche synthèse</button>
        </div>
        <div id="paiSaveStatus" class="no-print" role="status" aria-live="polite" style="display:none;margin-top:10px;padding:10px 12px;border-radius:6px;font-weight:700"></div>
        ${renderEffectifsToolbarHTML({ effectifs, term, pai, subjects })}
      </div>
      <div class="card" style="margin-top:16px">
        <div class="fiche-synthese-preview">
          <div id="syntheseSheet" class="fiche-synthese-a4">${renderBilanTrimestrielHTML({ schoolName, cls, students: list, subjects, notes: allNotes, term, pai, teacherNames, teacherSigners, conseilByClass, visaDirecteur, visaDirecteurSignatureUrl: directorSignatureUrl, directorStampSVG, directorName: directorCtx.profile?.full_name || '', effectifs, editable: true, activeSchoolYear: state.activeSchoolYear, attendanceRate })}
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            #syntheseSheet { display:flex !important; flex-direction:column !important; justify-content:space-between !important; min-height:277mm !important; margin:0 !important; }
            #syntheseSheet .synthese-sheet { box-sizing:border-box !important; display:grid !important; grid-template-columns:minmax(0,45fr) minmax(0,55fr) !important; grid-template-areas:"header header" "title title" "summary subjects" "distribution subjects" "pai subjects" "difficulties difficulties" "signatures signatures" !important; grid-template-rows:auto auto auto auto auto auto auto !important; align-content:space-between !important; gap:1.5mm 2mm !important; width:190mm !important; max-width:190mm !important; min-height:277mm !important; padding:0 !important; font:9px Arial,sans-serif !important; line-height:1.15 !important; page-break-inside:avoid !important; break-inside:avoid !important; page-break-after:avoid !important; break-after:avoid !important; }
            #syntheseSheet .synthese-sheet .synthese-header { grid-area:header !important; display:flex !important; position:relative !important; gap:4mm !important; padding-bottom:2mm !important; }
            #syntheseSheet .synthese-sheet .synthese-header > div { min-width:0 !important; font-size:10px !important; line-height:1.2 !important; }
            #syntheseSheet .synthese-sheet .synthese-header strong { font-size:10px !important; line-height:1.2 !important; }
            #syntheseSheet .synthese-sheet .synthese-class-heading { display:block !important; margin-top:1mm !important; }
            #syntheseSheet .synthese-sheet .synthese-title { grid-area:title !important; margin:1mm 0 2mm !important; font-size:12px !important; line-height:1.2 !important; }
            #syntheseSheet .synthese-sheet .synthese-title strong { font-size:13px !important; }
            #syntheseSheet .synthese-sheet .synthese-overview { display:contents !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child { grid-area:summary !important; min-width:0 !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) { grid-area:subjects !important; grid-row:3 / span 3 !important; min-width:0 !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child { grid-template-columns:1fr 1fr !important; gap:1mm !important; margin-bottom:1mm !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child table { table-layout:fixed !important; font-size:9px !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child th,
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child td { padding:1px 2px !important; font-size:9px !important; line-height:1.12 !important; }
            #syntheseSheet .synthese-sheet .synthese-mini-table td { padding:1px 2px !important; font-size:9px !important; line-height:1.15 !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) > div:first-child { font-size:10px !important; line-height:1.2 !important; margin-bottom:1mm !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) table { table-layout:fixed !important; width:100% !important; max-width:100% !important; box-sizing:border-box !important; font-size:10.5px !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) th,
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) td { padding:8px 1.5px !important; font-size:10.5px !important; line-height:1.12 !important; overflow-wrap:anywhere !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) th:first-child,
            #syntheseSheet .synthese-sheet .synthese-overview > div:nth-child(2) td:first-child { width:22% !important; }
            #syntheseSheet .synthese-sheet > div:nth-of-type(4) { display:contents !important; }
            #syntheseSheet .synthese-sheet .synthese-average-distribution { grid-area:distribution !important; margin:0 !important; padding:1mm !important; }
            #syntheseSheet .synthese-sheet .synthese-average-distribution > div:first-child { font-size:8.5px !important; margin-bottom:1px !important; }
            #syntheseSheet .synthese-sheet .synthese-average-table { table-layout:fixed !important; font-size:7.5px !important; }
            #syntheseSheet .synthese-sheet .synthese-average-table td { padding:1px !important; font-size:7.5px !important; line-height:1.05 !important; white-space:nowrap !important; }
            #syntheseSheet .synthese-sheet .synthese-average-layout { grid-area:pai !important; display:flex !important; flex-direction:column !important; gap:1mm !important; width:100% !important; margin:0 !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child { box-sizing:border-box !important; width:100% !important; flex:none !important; padding:1mm !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel > div:first-child { font-size:8.5px !important; margin-bottom:1px !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel table { table-layout:fixed !important; font-size:8px !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel th,
            #syntheseSheet .synthese-sheet .synthese-pai-panel td { padding:1px !important; font-size:8px !important; line-height:1.08 !important; overflow-wrap:anywhere !important; }
            #syntheseSheet .synthese-sheet .synthese-difficulties { grid-area:difficulties !important; width:100% !important; margin:1mm 0 !important; font-size:9px !important; }
            #syntheseSheet .synthese-sheet .synthese-difficulties textarea { height:10mm !important; min-height:10mm !important; }
            #syntheseSheet .synthese-sheet .synthese-signatures { grid-area:signatures !important; margin:1mm 0 0 !important; page-break-inside:avoid !important; break-inside:avoid !important; }
            #syntheseSheet .synthese-sheet .synthese-signatures > div:first-child { font-size:10px !important; }
            #syntheseSheet .synthese-sheet .synthese-signatures > div:nth-child(2) { grid-template-columns:repeat(auto-fit,minmax(22mm,1fr)) !important; gap:1mm !important; margin:1mm 0 2mm !important; font-size:8.5px !important; }
            #syntheseSheet .synthese-sheet .synthese-teacher-signature { min-height:14mm !important; padding:1mm !important; page-break-inside:avoid !important; break-inside:avoid !important; }
            #syntheseSheet .synthese-sheet .synthese-teacher-signature img { max-height:8mm !important; }
            #syntheseSheet .synthese-sheet .synthese-signatures > div:last-child { gap:8mm !important; }
            #syntheseSheet .synthese-sheet .digital-signature-person { font-size:9.5px !important; }
            #syntheseSheet .synthese-sheet .digital-signature-ink { min-height:8mm !important; }
            #syntheseSheet .synthese-sheet .synthese-director-signature .digital-signature-stamp,
            #syntheseSheet .synthese-sheet .synthese-teacher-signature img { max-height:8mm !important; }
            #syntheseSheet .synthese-sheet .director-stamp-inline .blue-circular-stamp { width:118px !important; height:118px !important; min-width:118px !important; min-height:118px !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child table,
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table,
            #syntheseSheet .synthese-sheet .synthese-pai-panel,
            #syntheseSheet .synthese-sheet .synthese-pai-panel table,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child table { border:0 !important; background:transparent !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child td,
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table td,
            #syntheseSheet .synthese-sheet .synthese-pai-panel th,
            #syntheseSheet .synthese-sheet .synthese-pai-panel td,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child th,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child td { border:0 !important; background:transparent !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > div:first-child tbody tr:not(:first-child) td,
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table tbody td,
            #syntheseSheet .synthese-sheet .synthese-pai-panel td,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child td { border-bottom:1px dotted #475569 !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead,
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead tr { display:block !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead th { display:none !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type thead th:first-child { display:block !important; text-align:left !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child tr { background:transparent !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type tbody tr { display:grid !important; grid-template-columns:1fr auto 1fr !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type tbody td { display:block !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:first-of-type td:nth-child(3):before { content:"soit "; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:nth-of-type(2) td { text-align:left !important; }
            #syntheseSheet .synthese-sheet .synthese-overview > div:first-child > table:nth-of-type(2) td:last-child { text-align:right !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel table { display:block !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel thead { display:none !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel tbody,
            #syntheseSheet .synthese-sheet .synthese-pai-panel tbody tr { display:block !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel td { display:flex !important; justify-content:space-between !important; gap:2mm !important; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel td:nth-child(1):before { content:"Discipline"; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel td:nth-child(2):before { content:"% de début"; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel td:nth-child(3):before { content:"% du trimestre"; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel td:nth-child(4):before { content:"Ecart"; }
            #syntheseSheet .synthese-sheet .synthese-pai-panel td:nth-child(5):before { content:"Décision"; }
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child table,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child tbody,
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child tr { display:block !important; }
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child td { display:inline-block !important; }
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child td:first-child { width:70% !important; }
            #syntheseSheet .synthese-sheet .synthese-average-layout > section:last-child td:last-child { width:30% !important; text-align:right !important; }
            #syntheseSheet .synthese-sheet .synthese-signatures > div:nth-child(2) .synthese-teacher-signature { border:0 !important; border-bottom:1px dotted #475569 !important; }
            #syntheseSheet .synthese-sheet tr { page-break-inside:avoid !important; break-inside:avoid !important; }
            @media print {
              #syntheseSheet .synthese-sheet .synthese-header { height:55px !important; min-height:55px !important; max-height:55px !important; }
              #syntheseSheet .synthese-sheet table.synthese-subject-table { table-layout:fixed !important; width:100% !important; }
              #syntheseSheet .synthese-sheet table.synthese-subject-table th,
              #syntheseSheet .synthese-sheet table.synthese-subject-table td { font-size:7.5px !important; line-height:1.1 !important; padding:1.5px 2px !important; }
              #syntheseSheet .synthese-sheet .synthese-signatures { margin-top:6px !important; }
            }
            ${BILAN_FIXED_SHEET_CSS}
          </style>
          </div>
        </div>
      </div>`;

    centerBilanClassHeading(viewContainer.querySelector('#syntheseSheet'));

    const printBilan = () => openBilanTrimestrielPrintWindow(
      viewContainer.querySelector('#syntheseSheet'),
      `Fiche Synthèse Trimestrielle T${term}`
    );
    viewContainer.querySelector('[data-action="synth-pdf"]')?.addEventListener('click', exportSynthesePDF);
    wireWordExportButton(
      viewContainer.querySelector('[data-action="synth-word"]'),
      () => viewContainer.querySelector('#syntheseSheet'),
      `fiche_synthese_T${term}.doc`,
      `Fiche Synthèse Trimestrielle T${term}`,
      { orientation: 'portrait' }
    );
    const sel = viewContainer.querySelector('#synthTerm');
    if (sel) sel.addEventListener('change', () => renderSynthese());
    const paiWiring = wirePaiInputs(cls.id, cls.school_id, term, computeSubjectRows(list, subjects, allNotes, term, effectifs), pai);
    wireEffectifsInputs({
      container: viewContainer,
      classId: cls.id,
      term,
      effectifs,
      supabase,
      getNumbers: values => computeBilanNumbers({ students: list, subjects, notes: allNotes, term, effectifs: values }),
      onChange: () => { if (paiWiring) paiWiring.recomputeSubjectRows(); },
      onSaved: () => { if (paiWiring) paiWiring.recomputeSubjectRows(); }
    });
  }

  function wirePaiInputs(classId, schoolId, term, initialSubjectRows, initialPai) {
    let subjectRows = initialSubjectRows || [];
    const disc = viewContainer.querySelector('#paiDiscipline');
    const tauxDepartInput = viewContainer.querySelector('#paiTaux');
    const tauxTrimInput = viewContainer.querySelector('#paiTauxTrim');
    const statusEl = viewContainer.querySelector('#paiSaveStatus');
    const saveButtons = [
      viewContainer.querySelector('[data-action="save-pai"]'),
      viewContainer.querySelector('[data-action="save-synthese"]')
    ].filter(Boolean);
    const saveButtonLabels = new Map(saveButtons.map(button => [button, button.textContent]));
    let manualTauxTrim = initialPai && initialPai.taux_trimestre != null
      ? String(initialPai.taux_trimestre)
      : '';

    const showStatus = (message, kind) => {
      if (!statusEl) return;
      const colors = kind === 'success'
        ? ['#dcfce7', '#166534']
        : (kind === 'pending' ? ['#fef3c7', '#92400e'] : ['#fee2e2', '#991b1b']);
      statusEl.textContent = message;
      statusEl.style.display = 'block';
      statusEl.style.background = colors[0];
      statusEl.style.color = colors[1];
    };

    const matchingSubject = () => {
      const normalized = normalizePaiDiscipline(disc ? disc.value : '');
      return normalized
        ? (subjectRows || []).find(row => row.tComp > 0 && normalizePaiDiscipline(row.name) === normalized) || null
        : null;
    };

    const parseRate = (input, label) => {
      if (!input || input.value.trim() === '') return null;
      const raw = input.value.trim().replace(',', '.');
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        throw new Error(`${label} doit être un nombre valide.`);
      }
      const clamped = Math.min(100, Math.max(0, value));
      return Math.round(clamped * 100) / 100;
    };

    const updateEcart = () => {
      const ecartEl = viewContainer.querySelector('#paiEcart');
      if (!ecartEl) return;
      const tauxTrim = tauxTrimInput && tauxTrimInput.value !== '' ? parseFloat(tauxTrimInput.value) : NaN;
      const tauxDepart = tauxDepartInput && tauxDepartInput.value !== '' ? parseFloat(tauxDepartInput.value) : NaN;
      if (Number.isFinite(tauxDepart) && Number.isFinite(tauxTrim)) {
        const ec = tauxTrim - tauxDepart;
        ecartEl.textContent = (ec > 0 ? '+' : '') + formatPct(ec);
        ecartEl.style.color = ec > 0 ? '#16a34a' : (ec < 0 ? '#dc2626' : '#000000');
        ecartEl.style.fontWeight = '700';
      } else {
        ecartEl.textContent = '—';
        ecartEl.style.color = '#000000';
        ecartEl.style.fontWeight = '700';
      }
    };

    const recomputeSubjectRows = () => {
      if (!currentSynthese) return;
      subjectRows = computeSubjectRows(
        currentSynthese.list, currentSynthese.subjects, currentSynthese.allNotes,
        currentSynthese.term, currentSynthese.effectifs
      );
      updateRateMode();
    };

    const updateRateMode = () => {
      if (!tauxTrimInput) return;
      const matched = matchingSubject();
      if (matched) {
        if (!tauxTrimInput.readOnly && tauxTrimInput.value !== '') manualTauxTrim = tauxTrimInput.value;
        tauxTrimInput.readOnly = true;
        tauxTrimInput.value = String(matched.pctT);
      } else {
        const wasReadonly = tauxTrimInput.readOnly;
        tauxTrimInput.readOnly = false;
        if (wasReadonly || tauxTrimInput.value === '') {
          tauxTrimInput.value = '0';
        }
      }
      updateEcart();
    };

    const buildPaiRecord = () => {
      const match = matchingSubject();
      const discipline = disc ? disc.value.trim().replace(/\s+/g, ' ') : '';
      const tauxDepart = parseRate(tauxDepartInput, 'Le taux de début d’année');
      const tauxTrimestre = match
        ? match.pctT
        : parseRate(tauxTrimInput, 'Le taux du trimestre');
      const ecart = tauxDepart != null && tauxTrimestre != null
        ? Math.round((tauxTrimestre - tauxDepart) * 100) / 100
        : null;
      return {
        classe_id: classId,
        ecole_id: schoolId || null,
        trimestre: term,
        discipline,
        taux_depart: tauxDepart,
        taux_trimestre: tauxTrimestre,
        ecart,
        decision: viewContainer.querySelector('#paiDecision')?.value || 'Poursuivre',
        difficultes: viewContainer.querySelector('#syntheseDifficultes')?.value || '',
        suggestions: viewContainer.querySelector('#syntheseSuggestions')?.value || ''
      };
    };

    const saveDraftLocally = () => {
      try {
        writePaiBackup(buildPaiRecord(), { schoolId, schoolYear: state.activeSchoolYear || '' });
        showStatus('Modifications enregistrées localement. Cliquez sur Enregistrer pour synchroniser avec Supabase.', 'pending');
      } catch (error) {
        console.error('Impossible de sauvegarder le brouillon local du PAI.', error);
        showStatus('La sauvegarde locale a échoué : ' + (error && error.message ? error.message : String(error)), 'error');
      }
    };

    const save = async () => {
      if (!saveButtons.length) return;
      saveButtons.forEach(button => {
        button.disabled = true;
        button.textContent = 'Enregistrement…';
      });
      try {
        const record = buildPaiRecord();
        let localSaved = false;
        let localError = null;
        try {
          writePaiBackup(record, { schoolId, schoolYear: state.activeSchoolYear || '' });
          localSaved = true;
        } catch (error) {
          localError = error;
          console.error('Impossible de sauvegarder le PAI localement.', localError);
        }

        try {
          await savePaiRecord(supabase, record);
        } catch (remoteError) {
          console.error('Impossible de sauvegarder le PAI dans Supabase.', remoteError);
          const prefix = localSaved
            ? 'Sauvegarde locale conservée. '
            : 'Échec de la sauvegarde locale. ';
          showStatus(prefix + 'Échec de l’enregistrement Supabase : ' + (remoteError && remoteError.message ? remoteError.message : String(remoteError)), 'error');
          return;
        }

        record.savedAt = new Date().toISOString();
        currentSynthese.pai = record;
        applyPaiToSheet(viewContainer.querySelector('#syntheseSheet'), record);
        if (localSaved) {
          showStatus('PAI enregistré et mis à jour sur la fiche synthèse', 'success');
        } else {
          showStatus('PAI enregistré dans Supabase, mais la sauvegarde locale a échoué : ' + (localError && localError.message ? localError.message : String(localError)), 'error');
        }
      } catch (error) {
        showStatus(error && error.message ? error.message : String(error), 'error');
      } finally {
        saveButtons.forEach(button => {
          button.disabled = false;
          button.textContent = saveButtonLabels.get(button);
        });
      }
    };

    updateRateMode();
    const applyLiveToSheet = () => {
      try {
        const match = matchingSubject();
        const disciplineVal = disc ? disc.value.trim().replace(/\\s+/g, ' ') : '';
        const tauxDepartVal = tauxDepartInput && tauxDepartInput.value !== '' ? parseFloat(tauxDepartInput.value) : null;
        const tauxTrimVal = match ? match.pctT : (tauxTrimInput && tauxTrimInput.value !== '' ? parseFloat(tauxTrimInput.value) : null);
        const ecartVal = tauxDepartVal != null && tauxTrimVal != null ? Math.round((tauxTrimVal - tauxDepartVal) * 100) / 100 : null;
        applyPaiToSheet(viewContainer.querySelector('#syntheseSheet'), {
          discipline: disciplineVal,
          taux_depart: tauxDepartVal,
          taux_trimestre: tauxTrimVal,
          ecart: ecartVal,
          decision: viewContainer.querySelector('#paiDecision')?.value || 'Poursuivre'
        });
      } catch (e) { /* ignore */ }
    };
    [disc, tauxDepartInput, tauxTrimInput].forEach(input => {
      if (!input) return;
      input.addEventListener('input', () => {
        if (input === disc) updateRateMode();
        else updateEcart();
        saveDraftLocally();
        applyLiveToSheet();
      });
    });
    const decisionSelect = viewContainer.querySelector('#paiDecision');
    decisionSelect?.addEventListener('change', () => {
      const decisionText = viewContainer.querySelector('#paiDecisionText');
      if (decisionText) decisionText.textContent = decisionSelect.value;
      saveDraftLocally();
      applyLiveToSheet();
    });
    ['#syntheseDifficultes', '#syntheseSuggestions'].forEach(selector => {
      viewContainer.querySelector(selector)?.addEventListener('input', saveDraftLocally);
    });
    saveButtons.forEach(button => button.addEventListener('click', save));
    return { recomputeSubjectRows };
  }

  function exportSynthesePDF() {
    const sheet = viewContainer.querySelector('#syntheseSheet');
    if (!sheet) { alert('Ouvrez la Fiche Synthèse d\'abord.'); return; }
    // Clone portrait dédié au téléchargement direct : on neutralise la largeur
    // paysage de la feuille pour conserver la mise en page A4 portrait.
    const clone = sheet.cloneNode(true);
    clone.querySelectorAll('.no-print, button').forEach(node => node.remove());
    clone.querySelectorAll('.synthese-sheet').forEach(node => {
      node.style.setProperty('width', '186mm', 'important');
      node.style.setProperty('max-width', '186mm', 'important');
      node.style.setProperty('min-height', '0', 'important');
    });
    const term = currentSynthese ? currentSynthese.term : '';
    return exportPDF(clone, `fiche_synthese_T${term}.pdf`, { orientation: 'portrait', format: 'a4', margin: 5 });
  }

  function exportSynthCSV() {
    if (!currentSynthese) { alert('Ouvrez la Fiche Synthèse d\'abord.'); return; }
    const { schoolName, cls, list, subjects, allNotes, term, effectifs } = currentSynthese;
    const rows = [['Fiche Synthèse Trimestrielle — ' + classLabel(cls) + ' — T' + term, '', '', '', '', '', '']];
    rows.push(['École', schoolName]);
    const numbers = computeBilanNumbers({ students: list, subjects, notes: allNotes, term, effectifs });
    rows.push(['Effectif début année (G/F/Total)', numbers.effectifs.debutGarcons, numbers.effectifs.debutFilles, numbers.totals.debutTotal]);
    rows.push(['Effectif composé (G/F/Total)', numbers.effectifs.composeGarcons, numbers.effectifs.composeFilles, numbers.totals.composeTotal]);
    rows.push(['Ayant la moyenne (G/F/Total)', numbers.ayantBoys, numbers.ayantGirls, numbers.ayantTotal]);
    rows.push(['% ayant la moyenne (G/F/Total)', formatPct(numbers.pctAyantGarcons), formatPct(numbers.pctAyantFilles), formatPct(numbers.pctAyantTotal)]);
    rows.push([]);
    rows.push(['Matière', 'Garçons', '% Garçons', 'Filles', '% Filles', 'Total', '% Total']);
    numbers.subjectRows.forEach(r => {
      rows.push([r.name, r.bPass, formatPct(r.pctG), r.gPass, formatPct(r.pctF), r.tPass, formatPct(r.pctT)]);
    });
    const averageSummary = computeClassAverageSummary(list, subjects, allNotes, term);
    rows.push([]);
    rows.push(['Plus forte moyenne', averageSummary.highest == null ? '' : averageSummary.highest.toFixed(2).replace('.', ',')]);
    rows.push(['Plus faible moyenne', averageSummary.lowest == null ? '' : averageSummary.lowest.toFixed(2).replace('.', ',')]);
    rows.push(['Moyenne de la classe', averageSummary.classAverage == null ? '' : averageSummary.classAverage.toFixed(2).replace('.', ',')]);
    const pai = currentSynthese.pai || {};
    rows.push([]);
    rows.push(['PAI — Discipline', pai.discipline || '']);
    rows.push(['PAI — Taux début année (%)', pai.taux_depart != null && pai.taux_depart !== '' ? formatPct(pai.taux_depart) : '']);
    rows.push(['PAI — Taux trimestre (%)', pai.taux_trimestre != null && pai.taux_trimestre !== '' ? formatPct(pai.taux_trimestre) : '']);
    rows.push(['PAI — Écart (%)', pai.ecart != null && pai.ecart !== '' ? formatPct(pai.ecart) : '']);
    rows.push(['Difficultés rencontrées', pai.difficultes || '']);
    rows.push(['Suggestions', pai.suggestions || '']);
    downloadCSV('fiche_synthese_T' + term + '.csv', rows);
  }

  const MOIS_NAMES = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

  function halfDaysForDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    const wd = d.getDay();
    if (wd === 0 || wd === 6) return [];
    if (wd === 3) return ['M'];
    return ['M', 'S'];
  }

  function moisFromDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return MOIS_NAMES[d.getMonth()] || '';
  }

  function workingHalfDays(year, monthIndex) {
    const days = new Date(year, monthIndex + 1, 0).getDate();
    let count = 0;
    for (let day = 1; day <= days; day++) {
      const wd = new Date(year, monthIndex, day).getDay();
      if (wd === 0 || wd === 6) continue;
      count += (wd === 3) ? 1 : 2;
    }
    return count;
  }

  async function renderRegistre() {
    const cls = await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    myClassLevel = cls.level || null;
    updateExamBlancNav();
    if (registreMode === 'synthese') return renderSyntheseMensuelle(cls);
    return renderAppelJournalier(cls);
  }

  async function renderAppelJournalier(knownClass) {
    const cls = knownClass || await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;
    const startYear = parseInt((cls.year || state.activeSchoolYear || '2026-2027').split('-')[0], 10) || 2026;
    const months = REG_MONTHS.map(m => ({ name: m.name, year: startYear + m.yearOff, month: m.month }));
    const month = months[regMonthIdx] || months[0];
    const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
    const workingDays = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const wd = new Date(month.year, month.month, day).getDay();
      if (wd === 0 || wd === 6) continue;
      const dateStr = `${month.year}-${String(month.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      workingDays.push({ day, wd, date: dateStr, abbrev: DAY_ABBREV[wd] || '' });
    }

    const config = await cachedRows(cacheKeys.registre(cls.id, { mois: month.name }), () => supabase
      .from('registre_configs').select('*').eq('classe_id', cls.id).eq('mois', month.name).limit(1));
    const localConfig = getLocalRegistreConfigs(cls.id)[month.name] || {};
    const cfg = { ...localConfig, ...((config && config[0]) || {}) };
    const joursValides = cfg.jours_valides || cfg.jours_pointes || [];
    currentJoursValidesByMonth[month.name] = joursValides;
    const recordedSet = new Set(joursValides);
    const nbDemi = sumHalfDays(joursValides);

    const dayPanel = selectedDate ? await renderDayPanel(cls, selectedDate) : '';

    viewContainer.innerHTML = `
      <div class="card">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div style="display:flex;gap:8px">
            <button class="btn ${registreMode === 'appel' ? '' : 'secondary'}" data-action="reg-mode" data-mode="appel">📅 Appel Journalier</button>
            <button class="btn ${registreMode === 'synthese' ? '' : 'secondary'}" data-action="reg-mode" data-mode="synthese">📄 Fiche d'Arrêt Mensuel</button>
          </div>
          <div style="flex:1"></div>
          <div class="form-group" style="margin:0;min-width:180px">
            <label>Mois</label>
            <select id="regMonth">
              ${months.map((mo, i) => `<option value="${i}" ${i === regMonthIdx ? 'selected' : ''}>${mo.name} ${mo.year}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <div class="card" style="margin-top:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <h3 style="margin:0">Jours ouvrables — ${month.name} ${month.year}</h3>
          <div style="font-size:13px;background:#f8fafc;border:1px solid #e2e8f0;padding:6px 10px;border-radius:6px">
            Jours validés : <strong>${recordedSet.size}</strong> · Demi-journées : <strong>${nbDemi}</strong>
          </div>
        </div>
        <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-top:10px">
          ${workingDays.map(d => {
            const recorded = recordedSet.has(d.date);
            const isSel = selectedDate === d.date;
            const clsName = 'day-pill ' + (recorded ? 'validated' : '') + (isSel ? ' open-day' : '');
            return `<div class="${clsName}" data-action="select-day" data-date="${d.date}" title="${recorded ? 'Jour validé' : (isSel ? 'Jour ouvert' : 'Cliquer pour ouvrir')}" style="min-width:44px;text-align:center;padding:4px 5px;border-radius:7px;cursor:pointer;border:1px solid #cbd5e1;line-height:1.15">
              <div style="font-weight:800;font-size:12px">${d.abbrev}</div>
              <div style="font-size:12px">${d.day}</div>
              <div class="day-check">${recorded ? '✓' : '&nbsp;'}</div>
            </div>`;
          }).join('')}
        </div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <div style="display:flex;flex-direction:column;gap:2px">
            <button class="btn danger" data-action="cloture-mois">🛑 Arrêter / Clôturer le mois</button>
            <span class="btn-caption">Valide et clôt le mois sélectionné pour la classe.</span>
          </div>
        </div>
      </div>
      ${dayPanel}
    `;
    const monthSel = viewContainer.querySelector('#regMonth');
    if (monthSel) monthSel.addEventListener('change', () => { regMonthIdx = parseInt(monthSel.value, 10) || 0; selectedDate = null; pendingDayAttendance = null; renderAppelJournalier(); });
  }

  async function renderDayPanel(cls, dateStr) {
    const wd = new Date(dateStr + 'T00:00:00').getDay();
    const isFullDay = (wd !== 3);
    const needPresences = !pendingDayAttendance || pendingDayAttendance.date !== dateStr;
    const [students, presences, cfgRows] = await Promise.all([
      cachedRows(cacheKeys.students(cls.id), () => loadAllClassStudents(cls)),
      needPresences
        ? cachedRows(cacheKeys.presences(cls.id, { date: dateStr }), () => supabase
          .from('presences').select('*').eq('classe_id', cls.id).eq('date_jour', dateStr))
        : Promise.resolve(null),
      cachedRows(cacheKeys.registre(cls.id, { mois: moisFromDate(dateStr) }), () => supabase
        .from('registre_configs').select('*').eq('classe_id', cls.id).eq('mois', moisFromDate(dateStr)).limit(1))
    ]);
    const all = sortStudents(students || []);
    const list = all.filter(s => s.status !== 'A');
    const excluded = all.filter(s => s.status === 'A').length;
    if (needPresences) {
      const map = {};
      (presences || []).forEach(p => {
        if (p.statut === 'A') {
          const eid = String(p.eleve_id);
          if (!map[eid]) map[eid] = { matin: 'P', soir: 'P' };
          if (p.demi_journee === 'M') map[eid].matin = 'A';
          if (p.demi_journee === 'S') map[eid].soir = 'A';
        }
      });
      pendingDayAttendance = { date: dateStr, map };
    }
    const paBtn = (eleveId, demi, value) => {
      const p = value === 'P';
      const a = value === 'A';
      const clsP = p ? 'pa-toggle selected-p' : 'pa-toggle';
      const clsA = a ? 'pa-toggle selected-a' : 'pa-toggle';
      return `<div style="display:inline-flex;gap:4px;align-items:center">
        <button type="button" class="${clsP}" data-action="pa-toggle" data-eleve="${esc(String(eleveId))}" data-date="${esc(dateStr)}" data-demi="${demi}" data-value="P" aria-label="Présent" aria-pressed="${p}">${p ? '✓ P' : 'P'}</button>
        <button type="button" class="${clsA}" data-action="pa-toggle" data-eleve="${esc(String(eleveId))}" data-date="${esc(dateStr)}" data-demi="${demi}" data-value="A" aria-label="Absent" aria-pressed="${a}">${a ? '✓ A' : 'A'}</button>
      </div>`;
    };
    const colCount = isFullDay ? 5 : 4;
    const demiJour = isFullDay ? 2 : 1;
    const effG = list.filter(s => s.gender === 'M').length;
    const effF = list.filter(s => s.gender === 'F').length;
    const effT = list.length;
    const absG = list.filter(s => s.gender === 'M' && ((pendingDayAttendance.map[String(s.id)] || {}).matin === 'A' || (isFullDay && (pendingDayAttendance.map[String(s.id)] || {}).soir === 'A'))).length;
    const absF = list.filter(s => s.gender === 'F' && ((pendingDayAttendance.map[String(s.id)] || {}).matin === 'A' || (isFullDay && (pendingDayAttendance.map[String(s.id)] || {}).soir === 'A'))).length;
    const absT = absG + absF;
    const possG = effG * demiJour, possF = effF * demiJour, possT = effT * demiJour;
    const dayEffG = Math.max(0, possG - absG), dayEffF = Math.max(0, possF - absF), dayEffT = Math.max(0, possT - absT);
    const rateG = ratePair(dayEffG, possG, absG);
    const rateF = ratePair(dayEffF, possF, absF);
    const rateT = ratePair(dayEffT, possT, absT);
    const cfgRow = (cfgRows && cfgRows[0]) || {};
    const dailyVisas = (cfgRow && typeof cfgRow.visas_journaliers === 'object' && cfgRow.visas_journaliers) ? cfgRow.visas_journaliers : {};
    return `
      <div class="card" style="margin-top:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <h3 style="margin:0">Appel — ${esc(dateStr)} ${isFullDay ? '(Matin + Soir)' : '(Mercredi — Matin uniquement)'}</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-action="validate-day">💾 Valider l'appel du jour</button>
            <button class="btn secondary" data-action="pdf-appel">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="preview-appel">👁 Aperçu</button>
          </div>
        </div>
        ${excluded > 0 ? `<p style="font-size:12px;color:#64748b;margin-top:6px">${excluded} élève(s) abandonné(s) (A) exclu(s) des effectifs actifs.</p>` : ''}
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:12px">
          <div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;background:#f8fafc">
            <div style="font-weight:700;font-size:12px;color:#334155">Présences possibles</div>
            <div style="font-weight:700"><span style="color:#111827">G ${possG}</span> · <span style="color:#dc2626">F ${possF}</span> · <span style="color:#16a34a">T ${possT}</span></div>
          </div>
          <div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;background:#f8fafc">
            <div style="font-weight:700;font-size:12px;color:#334155">Absences</div>
            <div style="font-weight:700"><span style="color:#111827">G ${absG}</span> · <span style="color:#dc2626">F ${absF}</span> · <span style="color:#16a34a">T ${absT}</span></div>
          </div>
          <div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;background:#f8fafc">
            <div style="font-weight:700;font-size:12px;color:#334155">Présences effectives</div>
            <div style="font-weight:700"><span style="color:#111827">G ${dayEffG}</span> · <span style="color:#dc2626">F ${dayEffF}</span> · <span style="color:#16a34a">T ${dayEffT}</span></div>
          </div>
          <div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;background:#f8fafc">
            <div style="font-weight:700;font-size:12px;color:#334155">Taux de présence / absence</div>
            <div style="font-weight:700"><span style="color:#16a34a">${formatRatePercent(rateT.presence)}</span> / <span style="color:#dc2626">${formatRatePercent(rateT.absence)}</span></div>
          </div>
        </div>
        <div class="table-wrap" style="margin-top:12px">
          <table>
            <thead><tr><th>#</th><th>Élève</th><th>Sexe</th><th>Matin</th>${isFullDay ? '<th>Soir</th>' : ''}</tr></thead>
            <tbody>
              ${list.map((s, i) => {
                const st = (pendingDayAttendance.map[String(s.id)] || { matin: 'P', soir: 'P' });
                const vM = st.matin;
                const vS = st.soir;
                return `<tr data-eleve-row="${esc(s.id)}">
                  <td>${i + 1}</td>
                  <td>${s.gender === 'F' ? `<strong style="color:#dc2626">${esc(s.full_name)}</strong>` : `<strong>${esc(s.full_name)}</strong>`}</td>
                  <td>${s.gender === 'M' ? 'M' : 'F'}</td>
                  <td>${paBtn(s.id, 'M', vM)}</td>
                  ${isFullDay ? `<td>${paBtn(s.id, 'S', vS)}</td>` : ''}
                </tr>`;
              }).join('') || `<tr><td colspan="${colCount}">Aucun élève actif</td></tr>`}
            </tbody>
          </table>
        </div>
        ${renderDailyVisaBlock({ dateStr, dailyVisas, canVisaDirecteur: actualProfile.role === 'directeur', canVisaEncadreur: actualProfile.role === 'encadreur' })}
      </div>`;
  }

  function togglePendingAttendance(btn) {
    if (!selectedDate || !pendingDayAttendance) return;
    const eleveId = String(btn.dataset.eleve);
    const demi = String(btn.dataset.demi);
    const value = String(btn.dataset.value);
    if (demi === 'S' && new Date(selectedDate + 'T00:00:00').getDay() === 3) return;
    if (!pendingDayAttendance.map[eleveId]) {
      pendingDayAttendance.map[eleveId] = { matin: 'P', soir: 'P' };
    }
    if (demi === 'M') pendingDayAttendance.map[eleveId].matin = value;
    else if (demi === 'S') pendingDayAttendance.map[eleveId].soir = value;

    const row = btn.closest('tr[data-eleve-row]');
    if (row) {
      const btns = row.querySelectorAll('.pa-toggle');
      btns.forEach(b => {
        const v = String(b.dataset.value);
        const d = String(b.dataset.demi);
        const st = pendingDayAttendance.map[eleveId];
        const cur = (d === 'M') ? st.matin : st.soir;
        const sel = (v === cur);
        b.className = 'pa-toggle' + (sel ? (v === 'A' ? ' selected-a' : ' selected-p') : '');
        b.textContent = v === 'A' ? (sel ? 'A' : 'A') : (sel ? 'P' : 'P');
        b.setAttribute('aria-pressed', sel ? 'true' : 'false');
      });
    }
  }

  async function savePendingDayAbsences(dateStr) {
    const cls = currentClass;
    if (!cls || !pendingDayAttendance || !selectedDate) return;
    if (blockLockedYear('les présences')) return;
    const mois = moisFromDate(dateStr);
    const { error: deleteError } = await supabase.from('presences').delete().eq('classe_id', cls.id).eq('date_jour', dateStr);
    if (deleteError) throw deleteError;
    const rows = [];
    const wd = new Date(dateStr + 'T00:00:00').getDay();
    const demis = (wd === 3) ? ['M'] : ['M', 'S'];
    const amap = pendingDayAttendance.map || {};
    Object.keys(amap).forEach(eid => {
      const st = amap[eid];
      demis.forEach(demi => {
        const absent = (demi === 'M') ? (st.matin === 'A') : (st.soir === 'A');
        if (absent) rows.push({ classe_id: cls.id, ecole_id: cls.school_id, eleve_id: eid, date_jour: dateStr, demi_journee: demi, statut: 'A', mois });
      });
    });
    if (rows.length) {
      const { error: insertError } = await supabase.from('presences').insert(rows);
      if (insertError) throw insertError;
    }
  }

  async function markDayRecorded(dateStr) {
    const cls = currentClass;
    if (!cls) return;
    const mois = moisFromDate(dateStr);
    const { data: existing, error: findErr } = await supabase.from('registre_configs').select('*').eq('classe_id', cls.id).eq('mois', mois).limit(1);
    if (findErr) throw findErr;
    const localConfig = getLocalRegistreConfigs(cls.id)[mois] || {};
    let jours = (existing && existing[0] && existing[0].jours_valides) || localConfig.jours_valides || [];
    jours = Array.isArray(jours) ? [...jours] : [];
    if (!jours.includes(dateStr)) jours.push(dateStr);
    const demi = sumHalfDays(jours);
    currentJoursValidesByMonth[mois] = jours;
    saveLocalRegistreConfig(cls.id, mois, { jours_valides: jours, nb_demi_journees: demi });
    if (existing && existing[0]) {
      const { error } = await supabase.from('registre_configs').update({ jours_valides: jours, nb_demi_journees: demi }).eq('id', existing[0].id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('registre_configs').insert({ classe_id: cls.id, mois, jours_valides: jours, nb_demi_journees: demi, mois_cloture: false });
      if (error) throw error;
    }
  }

  async function clotureMois() {
    const cls = currentClass;
    if (!cls) return;
    const month = REG_MONTHS[regMonthIdx] || REG_MONTHS[0];
    if (!confirm('Clôturer ' + month.name + ' ? Les présences de ce mois seront figées pour la synthèse.')) return;
    try {
      const { data: existing, error: findError } = await supabase.from('registre_configs').select('*').eq('classe_id', cls.id).eq('mois', month.name).limit(1);
      if (findError) throw findError;
      const localConfig = getLocalRegistreConfigs(cls.id)[month.name] || {};
      const jours = (existing && existing[0] && existing[0].jours_valides) || localConfig.jours_valides || [];
      const demi = sumHalfDays(jours);
      saveLocalRegistreConfig(cls.id, month.name, { jours_valides: jours, nb_demi_journees: demi, mois_cloture: true });
      if (existing && existing[0]) {
        const { error } = await supabase.from('registre_configs').update({ mois_cloture: true }).eq('id', existing[0].id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('registre_configs').insert({ classe_id: cls.id, mois: month.name, mois_cloture: true, jours_valides: jours, nb_demi_journees: demi });
        if (error) throw error;
      }
    } catch (error) {
      alert('Erreur lors de la clôture : ' + (error && error.message ? error.message : String(error)));
      return;
    }
    alert(month.name + " clôturé. Il apparaît désormais dans la Fiche d'Arrêt Mensuel.");
    registreMode = 'synthese';
    renderSubView('registre');
  }

  async function validateDay() {
    if (!currentClass || !selectedDate) return;
    const btn = viewContainer.querySelector('[data-action="validate-day"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement...'; }
    try {
      await savePendingDayAbsences(selectedDate);
      await markDayRecorded(selectedDate);
      pendingDayAttendance = null;
      const msg = 'Appel du jour validé et enregistré';
      // mini toast vert
      let t = document.getElementById('regToast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'regToast';
        t.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:12000;background:#16a34a;color:#fff;padding:10px 16px;border-radius:8px;font-weight:700;box-shadow:0 4px 12px rgba(0,0,0,.3);opacity:0;transition:opacity .2s;pointer-events:none';
        document.body.appendChild(t);
      }
      t.textContent = '✓ ' + msg;
      t.style.opacity = '1';
      clearTimeout(t._timer);
      t._timer = setTimeout(() => { t.style.opacity = '0'; }, 2600);
      renderAppelJournalier();
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '💾 Valider l\'appel du jour'; }
      await renderAppelJournalier();
      alert('Erreur lors de la validation : ' + (e && e.message ? e.message : String(e)));
    }
  }

  async function renderSyntheseMensuelle(knownClass) {
    const cls = knownClass || await getMyClass();
    if (!cls) return renderClassSetup();
    currentClass = cls;

    const [students, presences, configs, school, teacherResult] = await Promise.all([
      cachedRows(cacheKeys.students(cls.id), () => supabase
        .from('students').select('*').eq('class_id', cls.id)),
      cachedRows(cacheKeys.presences(cls.id), () => supabase
        .from('presences').select('*').eq('classe_id', cls.id)),
      cachedRows(cacheKeys.registre(cls.id), () => supabase
        .from('registre_configs').select('*').eq('classe_id', cls.id)),
      cls.school_id
        ? cachedRows(cacheKey('schools', { id: cls.school_id }), () => supabase
          .from('schools').select('name').eq('id', cls.school_id).single())
        : Promise.resolve(null),
      fetchClassTeacherProfiles(supabase, cls.id, cls).catch(() => ({ data: [] }))
    ]);
    const allStudents = sortStudents(students || []);
    const absences = (presences || []).filter(p => p.statut === 'A');

    const startYear = parseInt((cls.year || state.activeSchoolYear || '2026-2027').split('-')[0], 10) || 2026;
    const months = schoolMonths(startYear);
    const joursValidesByMonth = {};
    const closedSet = new Set();
    const localConfigs = getLocalRegistreConfigs(cls.id);
    const configByMonth = { ...localConfigs };
    (configs || []).forEach(c => {
      configByMonth[c.mois] = { ...(configByMonth[c.mois] || {}), ...c };
      joursValidesByMonth[c.mois] = c.jours_valides || localConfigs[c.mois]?.jours_valides || [];
      if (c.mois_cloture) closedSet.add(c.mois);
    });
    Object.keys(localConfigs).forEach(monthName => {
      if (!joursValidesByMonth[monthName]) joursValidesByMonth[monthName] = localConfigs[monthName].jours_valides || [];
      if (localConfigs[monthName].mois_cloture) closedSet.add(monthName);
    });
    currentJoursValidesByMonth = joursValidesByMonth;

    const closedMonths = months.filter(m => closedSet.has(m.name));
    if (closedMonths.length && ficheMonthIdx >= closedMonths.length) ficheMonthIdx = 0;
    const activeMonth = closedMonths[ficheMonthIdx] || closedMonths[0] || null;
    currentClosedMonthRows = computeMonthlyRegister(allStudents, absences, startYear, joursValidesByMonth).filter(r => closedSet.has(r.name));
    currentClosedVisaDirecteur = {};
    currentClosedVisaEncadreur = {};
    currentClosedDirectorStamps = {};
    currentClosedEncadreurStamps = {};
    closedMonths.forEach(m => {
      const cfg = configByMonth[m.name] || {};
      currentClosedVisaDirecteur[m.name] = cfg.visa_directeur || '';
      currentClosedVisaEncadreur[m.name] = cfg.visa_encadreur || '';
      currentClosedDirectorStamps[m.name] = cfg.visa_directeur_nom ? { date: cfg.visa_directeur_date || '', nom: cfg.visa_directeur_nom, signatureUrl: cfg.visa_directeur_signature || '' } : null;
      currentClosedEncadreurStamps[m.name] = cfg.visa_encadreur_nom ? { date: cfg.visa_encadreur_date || '', nom: cfg.visa_encadreur_nom, signatureUrl: cfg.visa_encadreur_signature || '' } : null;
    });
    currentMonthRows = activeMonth ? [computeFicheArretMensuel(allStudents, absences, activeMonth, joursValidesByMonth[activeMonth.name] || [])] : [];

    const schoolName = (school && school.name) || '';
    let teacherNames = [];
    let teacherSigners = [];
    try {
      teacherSigners = (teacherResult.data || []).map(link => link.profiles)
        .filter(person => person && person.full_name && !String(person.full_name).includes('Aperçu'));
      teacherNames = teacherSigners.map(person => person.full_name);
    } catch (e) { /* ignore */ }
    if (!teacherNames.length && cls.titulaire_id) {
      // Profil léger ; la signature base64 n'est chargée qu'une fois, en cache.
      const { data: teacher } = await supabase.from('profiles')
        .select(PROFILE_LITE_WITH_NAME_COLUMNS).eq('id', cls.titulaire_id).single();
      if (teacher && teacher.full_name && !String(teacher.full_name).includes('Aperçu')) {
        const signatureUrl = await loadProfileSignature(supabase, cls.titulaire_id);
        teacherNames = [teacher.full_name];
        teacherSigners = [{ ...teacher, signature_url: signatureUrl }];
      }
    }
    const actingTeacher = (state.realProfile && state.realProfile.full_name) || (state.profile && state.profile.full_name);
    if (!teacherNames.length && actingTeacher && !String(actingTeacher).includes('Aperçu')) teacherNames = [actingTeacher];
    if (!teacherSigners.length && titularSigners.length && teacherNames.join(', ').includes(titularSigners[0].full_name)) teacherSigners = titularSigners;

    const monthConfig = activeMonth ? ((configs || []).find(c => c.mois === activeMonth.name) || {}) : {};
    currentFicheData = activeMonth ? {
      cls, schoolName, className: classLabel(cls), monthName: activeMonth.name,
      data: currentMonthRows[0], teacherNames, teacherSigners,
      visaDirecteur: monthConfig.visa_directeur || '',
      directorStamp: (monthConfig && monthConfig.visa_directeur_nom)
        ? { date: monthConfig.visa_directeur_date || '', nom: monthConfig.visa_directeur_nom, signatureUrl: monthConfig.visa_directeur_signature || '' }
        : null
    } : null;

    const opts = closedMonths.map((m, i) => `<option value="${i}" ${i === ficheMonthIdx ? 'selected' : ''}>${m.name}</option>`).join('');

    const ficheCard = activeMonth
      ? `<div class="card" style="margin-top:16px">
          <div id="ficheSheet" class="portrait-sheet">${renderFicheArretMensuelHTML({
            schoolName: currentFicheData.schoolName,
            className: currentFicheData.className,
            monthName: currentFicheData.monthName,
            data: currentFicheData.data,
            teacherNames: currentFicheData.teacherNames,
            teacherSigners: currentFicheData.teacherSigners,
            visaDirecteur: currentFicheData.visaDirecteur,
            visaDirecteurSignatureProfile: actualProfile.role === 'directeur' && profileMatchesVisa(currentFicheData.visaDirecteur, actualProfile) ? actualProfile : null,
            showVisaButton: false,
            onVisaLabel: '',
            directorStamp: currentFicheData.directorStamp || null
          })}</div>
        </div>`
      : `<div class="card" style="margin-top:16px">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-action="reg-mode" data-mode="appel">📅 Appel Journalier</button>
            <button class="btn secondary" data-action="reg-mode" data-mode="synthese">📄 Fiche d'Arrêt Mensuel</button>
          </div>
          <p style="color:#64748b;margin-top:14px">Aucun mois clôturé. Arrêtez le mois depuis l'Appel Journalier.</p>
        </div>`;

    viewContainer.innerHTML = `
      <div class="card">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn ${registreMode === 'appel' ? '' : 'secondary'}" data-action="reg-mode" data-mode="appel">📅 Appel Journalier</button>
            <button class="btn ${registreMode === 'synthese' ? '' : 'secondary'}" data-action="reg-mode" data-mode="synthese">📄 Fiche d'Arrêt Mensuel</button>
          </div>
          <div style="flex:1"></div>
          ${activeMonth ? `
            <div class="form-group" style="margin:0;min-width:180px">
              <label>Mois clôturé</label>
              <select id="ficheMonth">${opts}</select>
            </div>
            <button class="btn" data-action="preview-reg">👁 Aperçu</button>
            <button class="btn" data-action="pdf-reg">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="csv-reg">📥 Exporter en Excel</button>` : ''}
        </div>
      </div>
      ${ficheCard}`;

    viewContainer.insertAdjacentHTML('beforeend', `
      <div class="card monthly-register-sheet" style="margin-top:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <h3 style="margin:0">${ANNUAL_SYNTHESIS_TITLE}</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-action="preview-closed-months">👁 Aperçu</button>
            <button class="btn" data-action="pdf-closed-months">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="csv-closed-months">📥 Exporter en Excel</button>
          </div>
        </div>
        <div id="closedMonthsSummary" style="margin-top:12px">${renderMonthlyRegisterTable(currentClosedMonthRows, {
          visaDirecteurByMonth: currentClosedVisaDirecteur,
          visaEncadreurByMonth: currentClosedVisaEncadreur,
          visaDirectorStamps: currentClosedDirectorStamps,
          visaEncadreurStamps: currentClosedEncadreurStamps,
          visaDirecteurProfile: actualProfile.role === 'directeur' ? actualProfile : null,
          visaEncadreurProfile: actualProfile.role === 'encadreur' ? actualProfile : null
        })}${signatureBlockHTML('Le(s) Titulaire(s)', titularSigners, currentFicheData ? currentFicheData.teacherNames.join(', ') : (teacherNames || []).join(', '))}</div>
      </div>`);
    wirePDFExportButton(
      viewContainer.querySelector('[data-action="pdf-closed-months"]'),
      () => viewContainer.querySelector('#closedMonthsSummary')?.closest('.monthly-register-sheet'),
      'synthese_mois_arretes.pdf',
      { orientation: 'landscape', format: 'a4', margin: 10 }
    );
    const sel = viewContainer.querySelector('#ficheMonth');
    if (sel) sel.addEventListener('change', () => { ficheMonthIdx = parseInt(sel.value, 10) || 0; renderSyntheseMensuelle(); });
  }

  function exportClosedMonthsCSV() {
    if (!currentClosedMonthRows.length) { alert('Aucun mois clôturé à exporter.'); return; }
    const rows = monthlyRegisterCSVRows(currentClosedMonthRows, {
      visaDirecteurByMonth: currentClosedVisaDirecteur,
      visaEncadreurByMonth: currentClosedVisaEncadreur
    });
    downloadCSV('synthese_mois_arretes.csv', rows);
  }

  function exportRegistreCSV() {
    if (!currentFicheData || !currentFicheData.data) { alert('Ouvrez la Fiche d\'Arrêt Mensuel d\'abord.'); return; }
    const r = currentFicheData.data;
    const rows = [];
    rows.push(['CEB de Bagré', '', '', '']);
    rows.push(['École', currentFicheData.schoolName || '', '', '']);
    rows.push(['Classe', currentFicheData.className || '', '', '']);
    rows.push(['ARRÊT DU MOIS DE ' + String(currentFicheData.monthName || '').toUpperCase(), '', '', '']);
    rows.push([]);
    rows.push(...monthlyClosureCSVRows(r));
    rows.push([]);
    rows.push(['Le(s) Titulaire(s)', currentFicheData.teacherNames.join(', ')]);
    rows.push(['Visa du Directeur', currentFicheData.visaDirecteur || '']);
    downloadCSV('arre_t_' + String(currentFicheData.monthName || 'mois').toLowerCase() + '_' + String(currentFicheData.className || 'classe').replace(/\s+/g, '_') + '.csv', rows);
  }

  async function loadSchoolClasses() {
    const profile = state.profile || {};
    let schoolId = profile.school_id || profile.ecole_id || null;
    let schoolName = profile.ecole_nom || profile.school_name || '';
    let school = null;
    if (schoolId) {
      try {
        const { data: s } = await supabase.from('schools').select('*').eq('id', schoolId).maybeSingle();
        if (s) { school = s; schoolName = s.name || schoolName; }
      } catch (e) { /* ignore */ }
    }
    const queries = [];
    if (schoolId) {
      queries.push(supabase.from('classes').select('*').eq('school_id', schoolId));
      queries.push(supabase.from('classes').select('*').eq('ecole_id', schoolId));
    }
    if (schoolName) {
      queries.push(supabase.from('classes').select('*').eq('ecole_nom', schoolName));
    }
    const results = await Promise.all(queries);
    const byKey = new Map();
    results.forEach(res => {
      if (!res || res.error || !Array.isArray(res.data)) return;
      res.data.forEach(c => {
        if (!c) return;
        const key = String(formatClassName(c) || c.name || c.id || '').trim().toLowerCase();
        if (!key) return;
        if (!byKey.has(key)) byKey.set(key, c);
      });
    });
    const classes = Array.from(byKey.values())
      .sort((a, b) => formatClassName(a).localeCompare(formatClassName(b)));
    return { school, schoolName, classes };
  }

  async function renderEvaluer() {
    const { school, schoolName, classes } = await loadSchoolClasses();
    evalClassesList = classes;
    evalSchoolLabel = (school && school.name) || schoolName || '—';
    const selectedClassId = evalClass ? String(evalClass.id) : '';
    const opts = classes.map(c =>
      `<option value="${esc(c.id)}" ${selectedClassId === String(c.id) ? 'selected' : ''}>${esc(formatClassName(c))}</option>`
    ).join('');
    viewContainer.innerHTML = `
      <div class="card">
        <h3>Évaluer une classe</h3>
        <div class="form-group">
          <label>École (verrouillée)</label>
          <input type="text" value="${esc(evalSchoolLabel === '—' ? '' : evalSchoolLabel)}" disabled>
        </div>
        <div class="form-group">
          <label>Choisir la classe à évaluer</label>
          <select id="evalClassSelect">
            <option value="">-- Choisir la classe à évaluer --</option>
            ${opts || '<option value="">Aucune classe dans votre école</option>'}
          </select>
        </div>
      </div>
      <div id="evalPanel"></div>
    `;
    await renderEvalPanel();
  }

  /* ------------------------------------------------------------------
   * Évaluer une classe — mêmes 3 modes mobiles que « Ma Classe » :
   * Saisie par élève (carte), Par matière, Tableau général.
   * Les matières sont celles configurées par le titulaire : cet espace
   * d'évaluation ne permet jamais d'en ajouter.
   * ------------------------------------------------------------------ */
  let evalMode = 'student';
  let evalCardIndex = 0;

  /** Case de note existante pour un élève et une matière (source de vérité). */
  function findEvalInput(studentId, subjectId) {
    return viewContainer.querySelector(`#evalTablePanel [data-eval-student-row="${studentId}"] .eval-grade-input[data-subject="${subjectId}"]`)
      || viewContainer.querySelector(`#evalSubjectTable .eval-grade-input[data-student="${studentId}"][data-subject="${subjectId}"]`)
      || viewContainer.querySelector(`.eval-grade-input[data-student="${studentId}"][data-subject="${subjectId}"]`);
  }

  /** Total, barème cumulé et moyenne /10 d'un élève évalué. */
  function evalStudentTotals(studentId) {
    const subjects = Array.isArray(evalSubjects) ? evalSubjects : [];
    let points = 0;
    let max = 0;
    let graded = 0;
    subjects.forEach(sub => {
      const input = findEvalInput(studentId, sub.id);
      const raw = input ? String(input.value == null ? '' : input.value).trim() : '';
      const subMax = Number(gradeMaxScale(sub.max)) || 10;
      max += subMax;
      const num = parseFloat(raw.replace(',', '.'));
      if (raw !== '' && Number.isFinite(num)) {
        points += num;
        graded += 1;
      }
    });
    return { points, max, graded, avg: max > 0 ? (points / max) * 10 : 0 };
  }

  function evalCardNumber(value) {
    const num = Number(value) || 0;
    return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
  }

  function updateEvalCardSummary() {
    const pill = viewContainer.querySelector('[data-eval-summary]');
    const student = evalStudents[evalCardIndex];
    if (!pill || !student) return;
    const totals = evalStudentTotals(student.id);
    pill.textContent = `Total : ${evalCardNumber(totals.points)} / ${evalCardNumber(totals.max)} • Moyenne : ${totals.avg.toFixed(2)} / 10`;
  }

  function updateEvalCardProgress() {
    const node = viewContainer.querySelector('[data-eval-progress]');
    if (!node) return;
    const done = evalStudents.filter(student => evalStudentTotals(student.id).graded > 0).length;
    node.textContent = `Progression : ${done} / ${evalStudents.length} élèves saisis`;
  }

  /** Recopie les notes de la carte dans les deux autres modes (même note). */
  function syncEvalCardToCopies() {
    viewContainer.querySelectorAll('#evalStudentPanel .student-subject-input').forEach(cardInput => {
      const studentId = cardInput.dataset.student;
      const subjectId = cardInput.dataset.subject;
      if (!studentId || !subjectId) return;
      viewContainer
        .querySelectorAll(`.eval-grade-input[data-student="${studentId}"][data-subject="${subjectId}"]:not(.student-subject-input)`)
        .forEach(other => { if (other.value !== cardInput.value) other.value = cardInput.value; });
    });
  }

  function renderEvalStudentCard(index = evalCardIndex) {
    const panel = viewContainer.querySelector('#evalStudentPanel');
    if (!panel) return;
    const list = Array.isArray(evalStudents) ? evalStudents : [];
    if (!list.length) {
      panel.innerHTML = '<div class="student-card"><p style="margin:0;color:#64748b">Aucun élève dans cette classe.</p></div>';
      return;
    }
    const total = list.length;
    const position = Math.max(0, Math.min(Number(index) || 0, total - 1));
    evalCardIndex = position;
    const student = list[position];
    const subjects = Array.isArray(evalSubjects) ? evalSubjects : [];
    const isGirl = isFemaleStudent(student);
    const fullName = student.full_name || `${student.nom || ''} ${student.prenom || ''}`.trim();

    const subjectRows = subjects.map((sub, i) => {
      const source = findEvalInput(student.id, sub.id);
      const value = source ? String(source.value == null ? '' : source.value) : '';
      const maxScale = gradeMaxScale(sub.max);
      return `<div class="student-subject-row">
        <span>${i + 1}. ${esc(sub.name)}<small>Note sur /${esc(maxScale)}</small></span>
        <input type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${maxScale}" data-max-scale="${maxScale}" data-subject-name="${esc(sub.name)}" value="${esc(value)}" class="eval-grade-input student-subject-input" data-student="${esc(student.id)}" data-subject="${esc(sub.id)}"${isGirl ? ' style="color:#dc2626"' : ''}>
      </div>`;
    }).join('');

    panel.innerHTML = `
      <div class="student-card">
        <div class="student-card__nav">
          <button type="button" class="btn secondary student-card__navbtn" data-eval-action="card-prev"${position === 0 ? ' disabled' : ''}>‹ Précédent</button>
          <span class="student-card__pill">Élève ${position + 1} / ${total}</span>
          <button type="button" class="btn secondary student-card__navbtn" data-eval-action="card-next"${position === total - 1 ? ' disabled' : ''}>Suivant ›</button>
        </div>
        <div class="student-card__head">
          <div class="student-card__identity">
            <strong class="student-card__name">${esc(fullName)}</strong>
            <span class="student-card__gender ${isGirl ? 'is-f' : 'is-m'}">${isGirl ? 'F' : 'M'}</span>
          </div>
          <select class="student-card__select" data-eval-student-jump aria-label="Choisir un élève">
            ${list.map((s, i) => `<option value="${i}"${i === position ? ' selected' : ''}>${i + 1}. ${esc(s.full_name || '')}</option>`).join('')}
          </select>
          <span class="student-card__summary" data-eval-summary>Total : 0 / 0 • Moyenne : 0.00 / 10</span>
        </div>
        <div class="student-card__subjects">
          ${subjectRows || '<p style="margin:0;color:#64748b">Aucune matière configurée pour cette classe.</p>'}
        </div>
        <button type="button" class="student-save-btn" data-eval-action="save-next">Enregistrer &amp; Élève suivant →</button>
        <div class="student-card__progress" data-eval-progress></div>
      </div>`;
    updateEvalCardSummary();
    updateEvalCardProgress();
  }

  async function renderEvalPanel() {
    const panel = viewContainer.querySelector('#evalPanel');
    if (!panel) return;
    if (!evalClass) {
      panel.innerHTML = '<div class="card"><p style="color:#64748b">Sélectionnez une classe pour afficher la fiche de saisie des notes.</p></div>';
      return;
    }
    if (!evalSubjectId || !evalSubjects.some(s => String(s.id) === String(evalSubjectId))) {
      evalSubjectId = evalSubjects[0] ? evalSubjects[0].id : null;
    }
    const subject = evalSubjects.find(s => String(s.id) === String(evalSubjectId)) || null;
    const term = evalTerm || 1;
    const maxScale = gradeMaxScale(subject && subject.max);
    const rows = evalStudents;
    const subjects = Array.isArray(evalSubjects) ? evalSubjects : [];
    panel.innerHTML = `
      <div class="card" style="margin-top:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <h3 style="margin:0">Évaluer — ${esc(formatClassName(evalClass))}</h3>
          <span class="year-term-badge term-${term}" data-active-term>${termLabel(term)}</span>
        </div>
        <div class="notes-mode-bar no-print" role="tablist" aria-label="Mode de saisie des notes">
          <button type="button" class="notes-mode-btn" role="tab" aria-selected="false" data-eval-mode="student">👤 Saisie par élève</button>
          <button type="button" class="notes-mode-btn" role="tab" aria-selected="false" data-eval-mode="subject">Par matière</button>
          <button type="button" class="notes-mode-btn" role="tab" aria-selected="false" data-eval-mode="table">Tableau général</button>
        </div>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:160px">
            <label>Trimestre</label>
            <select id="evalTermSelect">
              <option value="1" ${term === 1 ? 'selected' : ''}>1er Trimestre (T1)</option>
              <option value="2" ${term === 2 ? 'selected' : ''}>2e Trimestre (T2)</option>
              <option value="3" ${term === 3 ? 'selected' : ''}>3e Trimestre (T3)</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:220px">
            <label>Matière (saisie rapide)</label>
            <select id="evalSubjectSelect">
              ${subjects.map(s => `<option value="${esc(s.id)}" ${subject && String(s.id) === String(evalSubjectId) ? 'selected' : ''}>${esc(s.name)} (/${esc(s.max)})</option>`).join('') || '<option value="">Aucune matière</option>'}
            </select>
          </div>
          <button class="btn" data-action="eval-save-notes" id="evalSaveNotesBtn" style="margin-bottom:2px">💾 Enregistrer les notes</button>
        </div>
        <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button type="button" class="btn secondary" data-action="eval-cahier-preview">📄 Cahier de notes</button>
          <button type="button" class="btn secondary" data-action="eval-cahier-excel">📥 Exporter en Excel</button>
          <button type="button" class="btn secondary" data-action="eval-cahier-ranked">🏆 Cahier classé (1er → dernier)</button>
          <button type="button" class="btn secondary" data-action="eval-bulletins-preview">📄 Bulletins trimestriels</button>
        </div>
        <div id="evalStudentPanel"></div>
        <div id="evalSubjectPanel" style="display:none">
          <h4 style="margin:18px 0 6px;font-size:15px">✍️ Saisie rapide — ${subject ? esc(subject.name) + ' (/ ' + esc(subject.max) + ')' : 'Aucune matière'}</h4>
          <div class="table-wrap" style="margin-top:6px">
            <table id="evalSubjectTable">
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Élève</th>
                  <th>Sexe</th>
                  <th>${subject ? esc(subject.name) + ` <span style="font-weight:400;color:#64748b">(/${maxScale})</span>` : 'Note'}</th>
                  <th>Note /${maxScale}</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((s, i) => `
                  <tr data-eval-row="${esc(s.id)}">
                    <td>${i + 1}</td>
                    <td>${isFemaleStudent(s) ? `<strong style="color:#dc2626">${esc(s.full_name)}</strong>` : `<strong>${esc(s.full_name)}</strong>`}${s.status === 'A' ? ' <span style="color:#64748b;font-weight:700">(A)</span>' : ''}</td>
                    <td>${s.gender === 'M' ? 'M' : 'F'}</td>
                    <td><input type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${maxScale}" data-max-scale="${maxScale}" data-subject-name="${esc(subject ? subject.name : 'Matière')}" class="eval-grade-input" data-student="${esc(s.id)}" data-subject="${subject ? esc(subject.id) : ''}" value=""${isFemaleStudent(s) ? ' style="color:#dc2626;font-weight:600;"' : ''}></td>
                    <td class="moyenne-cell">—</td>
                  </tr>
                `).join('') || '<tr><td colspan="5">Aucun élève</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
        <div id="evalTablePanel" style="display:none">
          <h4 style="margin:22px 0 6px;font-size:15px">📊 Tableau général des notes</h4>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Élève</th>
                  <th>Sexe</th>
                  ${subjects.map(s => `<th>${esc(s.name)} <span style="font-weight:400;color:#64748b">(/${esc(s.max)})</span></th>`).join('')}
                  <th class="term-col">Total</th>
                  <th class="term-col">Moyenne /10</th>
                  <th class="term-col">Rang</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((s, i) => `
                  <tr data-eval-student-row="${esc(s.id)}">
                    <td>${i + 1}</td>
                    <td>${isFemaleStudent(s) ? `<strong style="color:#dc2626">${esc(s.full_name)}</strong>` : `<strong>${esc(s.full_name)}</strong>`}${s.status === 'A' ? ' <span style="color:#64748b;font-weight:700">(A)</span>' : ''}</td>
                    <td>${s.gender === 'M' ? 'M' : 'F'}</td>
                    ${subjects.map(sub => {
                      const subMax = gradeMaxScale(sub.max);
                      return `<td><input type="number" inputmode="decimal" enterkeyhint="next" step="0.01" min="0" max="${subMax}" data-max-scale="${subMax}" data-subject-name="${esc(sub.name)}" value="" class="eval-grade-input" data-student="${esc(s.id)}" data-subject="${esc(sub.id)}"${isFemaleStudent(s) ? ' style="color:#dc2626;font-weight:600;"' : ''}></td>`;
                    }).join('')}
                    <td class="total-cell term-col" style="font-weight:700">—</td>
                    <td class="moyenne-cell term-col" style="font-weight:700">—</td>
                    <td class="rang-cell term-col" style="font-weight:700">—</td>
                  </tr>
                `).join('') || `<tr><td colspan="${subjects.length + 6}">Aucun élève</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
        <p style="margin:12px 0 0;color:#64748b;font-size:13px">Les matières sont celles configurées par le titulaire de la classe. Vous ne pouvez pas en ajouter ici.</p>
      </div>
    `;
    await loadEvalGrades();
    wireEvalPanelEvents();
    setEvalMode(evalMode);
    applyTermTheme(evalTerm);
  }

  function wireEvalPanelEvents() {
    const panel = viewContainer.querySelector('#evalPanel');
    if (!panel || panel.dataset.evalWired === '1') return;
    panel.dataset.evalWired = '1';
    panel.addEventListener('click', event => {
      const modeButton = event.target.closest && event.target.closest('[data-eval-mode]');
      if (modeButton) { setEvalMode(modeButton.dataset.evalMode); return; }
      const actionButton = event.target.closest && event.target.closest('[data-eval-action]');
      if (!actionButton) return;
      const action = actionButton.dataset.evalAction;
      if (action === 'card-prev') moveEvalCard(-1);
      else if (action === 'card-next') moveEvalCard(1);
      else if (action === 'save-next') saveEvalCardAndNext();
    });
    panel.addEventListener('change', event => {
      const select = event.target.closest && event.target.closest('[data-eval-student-jump]');
      if (!select) return;
      syncEvalCardToCopies();
      renderEvalStudentCard(parseInt(select.value, 10) || 0);
    });
  }

  function setEvalMode(mode) {
    const nextMode = mode === 'table' ? 'table' : (mode === 'subject' ? 'subject' : 'student');
    if (evalMode === 'student' && nextMode !== 'student') {
      // La carte est retirée du DOM pour qu'une ancienne valeur ne masque
      // jamais la saisie des deux autres modes.
      syncEvalCardToCopies();
      const previousPanel = viewContainer.querySelector('#evalStudentPanel');
      if (previousPanel) previousPanel.innerHTML = '';
    }
    evalMode = nextMode;
    viewContainer.querySelectorAll('[data-eval-mode]').forEach(button => {
      const on = button.dataset.evalMode === evalMode;
      button.classList.toggle('active', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const panels = {
      student: viewContainer.querySelector('#evalStudentPanel'),
      subject: viewContainer.querySelector('#evalSubjectPanel'),
      table: viewContainer.querySelector('#evalTablePanel')
    };
    Object.keys(panels).forEach(key => {
      if (panels[key]) panels[key].style.display = key === evalMode ? '' : 'none';
    });
    if (evalMode === 'student') renderEvalStudentCard(evalCardIndex);
    refreshEvalDirtyState();
  }

  function moveEvalCard(step) {
    const list = Array.isArray(evalStudents) ? evalStudents : [];
    if (!list.length) return;
    syncEvalCardToCopies();
    const target = Math.max(0, Math.min(evalCardIndex + step, list.length - 1));
    if (target === evalCardIndex) return;
    recomputeEvalAverages();
    refreshEvalDirtyState();
    renderEvalStudentCard(target);
  }

  /** Enregistre les notes de l'élève affiché puis passe à l'élève suivant. */
  async function saveEvalCardAndNext() {
    const student = evalStudents[evalCardIndex];
    if (!student) return;
    if (isSaving) return;
    if (blockLockedYear('les notes')) return;
    const term = evalTerm || 1;
    const button = viewContainer.querySelector('[data-eval-action="save-next"]');
    const cardInputs = Array.from(viewContainer.querySelectorAll(`#evalStudentPanel .student-subject-input[data-student="${student.id}"]`));

    for (const input of cardInputs) {
      if (String(input.value).trim() === '') continue;
      if (!gradeWithinScale(input.value, input.dataset.maxScale)) {
        gradeToast(`⛔ Saisie refusée : la note de ${input.dataset.subjectName || 'Matière'} doit être comprise entre 0 et ${gradeMaxScale(input.dataset.maxScale)} !`, true);
        input.focus();
        return;
      }
    }

    const entries = [];
    cardInputs.forEach(input => {
      const raw = String(input.value == null ? '' : input.value).trim();
      if (raw === '') return;
      const sub = (evalSubjects || []).find(s => String(s.id) === String(input.dataset.subject));
      entries.push({
        eleveId: student.id,
        matiereId: input.dataset.subject,
        note: parseFloat(raw.replace(',', '.')),
        bareme: sub ? sub.max : input.dataset.maxScale,
        subjectName: sub ? sub.name : (input.dataset.subjectName || 'Matière')
      });
    });

    syncEvalCardToCopies();
    if (!entries.length) {
      gradeToast('Aucune note à enregistrer pour cet élève.');
      moveEvalCard(1);
      return;
    }

    isSaving = true;
    if (button) { button.disabled = true; button.textContent = 'Enregistrement…'; }
    try {
      try {
        await ensureSubjectsPersistedForEntries(entries, term, '.eval-grade-input', editedEvalKeys, evalClass);
      } catch (subjectError) {
        gradeErrorBanner(subjectError);
        return;
      }
      const result = await saveNotesBatch(entries, { classeId: evalClass ? evalClass.id : null, trimestre: term });
      if (result && result.ok) {
        applySavedNotesToInputs(entries, term, '.eval-grade-input', editedEvalKeys);
        const saved = result.saved || entries.length;
        gradeToast(`✅ ${saved} note(s) enregistrée(s) pour ${student.full_name || 'cet élève'}.`);
        recomputeEvalAverages();
        moveEvalCard(1);
      } else {
        const message = result && result.error ? (result.error.message || String(result.error)) : 'Échec de l’enregistrement';
        gradeErrorBanner(message);
      }
    } catch (error) {
      gradeErrorBanner(error);
    } finally {
      isSaving = false;
      if (button && button.isConnected) {
        button.disabled = false;
        button.textContent = 'Enregistrer & Élève suivant →';
      }
      refreshEvalDirtyState();
    }
  }
  function evalPendingUpdates() {
    const map = new Map();
    viewContainer.querySelectorAll('.eval-grade-input').forEach(input => {
      if (input.value === '') return;
      const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, evalTerm || 1);
      if (!map.has(key)) {
        map.set(key, { studentId: input.dataset.student, subjectId: input.dataset.subject, value: input.value });
      }
    });
    return Array.from(map.values());
  }

  async function openEvalCahier(exportExcel = false, ranked = false) {
    if (!evalClass) return;
    const doc = await buildCahierNotesDocument({
      cls: evalClass,
      term: evalTerm,
      subjects: evalSubjects,
      students: evalStudents,
      pendingUpdates: evalPendingUpdates()
    });
    if (!doc) return;
    if (exportExcel) {
      exportCahierNotesXLSX(doc, { ranked });
      return;
    }
    openPreview({
      title: `${ranked ? 'Cahier des notes classé' : 'Cahier des notes'} — ${formatClassName(doc.cls)} — ${doc.termLabel}`,
      html: renderCahierNotesHTML(doc, { ranked }),
      pdfFilename: `${ranked ? 'cahier_notes_classe' : 'cahier_notes'}_${formatClassName(doc.cls)}_T${doc.term}.pdf`.replace(/\s+/g, '_'),
      onCSV: () => exportCahierNotesXLSX(doc, { ranked })
    });
  }

  async function openEvalBulletins() {
    if (!evalClass) return;
    let notes, schoolResult, teacherResult, directorContext;
    try {
      [notes, schoolResult, teacherResult, directorContext] = await Promise.all([
        cachedRows(cacheKeys.notes(evalClass.id, { by: 'class-alias' }), () => loadClassNotesRows(evalClass.id, evalStudents), refreshActiveView),
        evalClass.school_id
          ? supabase.from('schools').select('name').eq('id', evalClass.school_id).maybeSingle()
          : Promise.resolve({ data: null }),
        fetchClassTeacherProfiles(supabase, evalClass.id, evalClass),
        directorStampContext(supabase, {
          schoolId: evalClass.school_id || '',
          schoolName: (state.schools || []).find(school => String(school.id) === String(evalClass.school_id))?.name || ''
        })
      ]);
    } catch (error) {
      alert(`Impossible de préparer les bulletins : ${error.message || error}`);
      return;
    }
    const allNotes = overlayGradeValues(notes || [], evalPendingUpdates(), evalTerm, evalClass.id);
    const teacherSigners = (teacherResult.data || []).map(link => link.profiles).filter(Boolean);
    const schoolName = schoolResult.data?.name || evalSchoolLabel || '';
    const html = renderBulletinsHTML({
      students: evalStudents,
      subjects: evalSubjects,
      notes: allNotes,
      term: evalTerm,
      className: formatClassName(evalClass),
      schoolName,
      teacherName: teacherSigners.map(person => person.full_name).filter(Boolean).join(', '),
      teacherSigners,
      directorName: directorContext.profile?.full_name || '',
      directorSignatureUrl: directorContext.signatureUrl || '',
      directorStampHTML: directorContext.stampHTML || ''
    });
    openPreview({
      title: `Bulletins trimestriels — ${formatClassName(evalClass)} — T${evalTerm}`,
      html,
      pdfFilename: `bulletins_trimestriels_${formatClassName(evalClass)}_T${evalTerm}.pdf`.replace(/\s+/g, '_'),
      onCSV: () => downloadXLSX(
        `bulletins_trimestriels_${formatClassName(evalClass)}_T${evalTerm}.xlsx`.replace(/\s+/g, '_'),
        [{ name: 'Bulletins T' + evalTerm, rows: bulletinTrimestreCSVRows({ students: evalStudents, subjects: evalSubjects, notes: allNotes, term: evalTerm, className: formatClassName(evalClass), schoolName }) }]
      )
    });
  }

  function recomputeEvalAverages() {
    const subject = (evalSubjects || []).find(s => String(s.id) === String(evalSubjectId)) || null;
    const subjectMax = subject ? gradeMaxScale(subject.max) : 10;
    viewContainer.querySelectorAll('#evalSubjectTable [data-eval-row]').forEach(row => {
      const input = row.querySelector('.eval-grade-input');
      const cell = row.querySelector('.moyenne-cell');
      if (!cell) return;
      const raw = input ? String(input.value == null ? '' : input.value).trim() : '';
      const num = parseFloat(raw.replace(',', '.'));
      cell.textContent = raw !== '' && Number.isFinite(num) ? ((num / subjectMax) * 10).toFixed(2) : '—';
    });

    const generalRows = Array.from(viewContainer.querySelectorAll('[data-eval-student-row]'));
    if (!generalRows.length) return;
    const subjects = Array.isArray(evalSubjects) ? evalSubjects : [];
    const stats = generalRows.map(row => {
      let points = 0;
      let sumPN = 0;
      let sumCoef = 0;
      let count = 0;
      row.querySelectorAll('.eval-grade-input').forEach(input => {
        const sub = subjects.find(s => String(s.id) === String(input.dataset.subject));
        const raw = String(input.value == null ? '' : input.value).trim();
        const num = parseFloat(raw.replace(',', '.'));
        if (raw === '' || !sub || !Number.isFinite(num)) return;
        const max = gradeMaxScale(sub.max);
        const coef = parseFloat(sub.coef) || 1;
        points += num;
        sumPN += (num / max) * coef;
        sumCoef += coef;
        count += 1;
      });
      return { row, points, count, moy: count > 0 && sumCoef > 0 ? (sumPN / sumCoef) * 10 : null };
    });

    const graded = stats.filter(item => item.moy != null && !(item.row.children[1] && item.row.children[1].textContent.includes('(A)')));
    const sorted = [...graded].sort((a, b) => b.moy - a.moy);
    const moyCount = {};
    graded.forEach(item => { const key = item.moy.toFixed(4); moyCount[key] = (moyCount[key] || 0) + 1; });
    const rankMap = {};
    let lastMoy = null;
    let lastRank = 0;
    sorted.forEach((item, i) => {
      const key = item.moy.toFixed(4);
      if (lastMoy === null || key !== lastMoy) { lastRank = i + 1; lastMoy = key; }
      rankMap[item.row.dataset.evalStudentRow] = { rank: lastRank, tie: (moyCount[key] || 0) > 1 };
    });

    stats.forEach(item => {
      const totalCell = item.row.querySelector('.total-cell');
      const moyCell = item.row.querySelector('.moyenne-cell');
      const rangCell = item.row.querySelector('.rang-cell');
      if (totalCell) totalCell.textContent = item.count > 0 ? String(Number(item.points.toFixed(2))) : '—';
      if (moyCell) moyCell.textContent = item.moy != null ? item.moy.toFixed(2) : '—';
      const info = rankMap[item.row.dataset.evalStudentRow];
      if (rangCell) rangCell.textContent = info ? `${info.rank}${info.rank === 1 ? 'er' : 'e'}${info.tie ? ' ex' : ''}` : '—';
    });
  }

  function refreshEvalDirtyState() {
    const term = evalTerm || 1;
    const dirty = collectDirtyGradeGroups({
      root: viewContainer,
      selector: '.eval-grade-input',
      scope: term,
      snapshot: savedGradesSnapshot
    });
    applyDirtyGradeState({ root: viewContainer, selector: '.eval-grade-input', scope: term, dirty });
    updateSaveNotesBadge(viewContainer.querySelector('#evalSaveNotesBtn'), dirty.length);
    return dirty;
  }

  async function loadEvalGrades() {
    const inputs = Array.from(viewContainer.querySelectorAll('.eval-grade-input'));
    const term = parseInt(evalTerm, 10) || 1;
    if (!evalClass || !inputs.length) {
      inputs.forEach(input => {
        input.value = '';
        input.style.border = '';
        delete input.dataset.gradeRejected;
        delete input.dataset.dirty;
      });
      recomputeEvalAverages();
      refreshEvalDirtyState();
      return;
    }

    let notes = [];
    try {
      // Même helper que le Cahier de notes principal et les bulletins.
      notes = await loadClassNotes(supabase, evalClass.id, evalStudents, term);
    } catch (error) {
      // Ne jamais vider une case visible à cause d'une simple erreur réseau.
      refreshEvalDirtyState();
      return;
    }

    const map = new Map();
    notes.forEach(n => {
      const studentId = n.eleve_id != null ? n.eleve_id : n.student_id;
      const subjectId = n.matiere_id != null ? n.matiere_id : n.subject_id;
      if (studentId == null || subjectId == null) return;
      if (!map.has(`${studentId}:${subjectId}`)) map.set(`${studentId}:${subjectId}`, n);
    });
    const noteValue = n => {
      if (!n) return null;
      if (n.note != null) return n.note;
      if (n.valeur != null) return n.valeur;
      return null;
    };
    inputs.forEach(input => {
      input.value = '';
      input.style.border = '';
      delete input.dataset.gradeRejected;
      delete input.dataset.dirty;
      const row = map.get(`${input.dataset.student}:${input.dataset.subject}`);
      let v = noteValue(row);
      if (v === undefined || v === null) {
        const recent = pendingSavedGrades.get(
          gradeSnapshotKey(input.dataset.student, input.dataset.subject, term)
        );
        if (recent && (Date.now() - recent.at) <= PENDING_SAVED_GRADES_TTL) v = recent.value;
      }
      input.value = (v !== undefined && v !== null) ? v : '';
      savedGradesSnapshot.set(
        gradeSnapshotKey(input.dataset.student, input.dataset.subject, term),
        gradeValueToken(v)
      );
      input.readOnly = false;
      input.disabled = false;
      input.removeAttribute('title');
      input.style.backgroundColor = '';
      const student = evalStudents.find(item => String(item.id) === String(input.dataset.student));
      input.style.color = student && isFemaleStudent(student) ? '#dc2626' : '';
      input.style.cursor = '';
      delete input.dataset.lockedByOther;
    });
    editedEvalKeys = new Set();
    recomputeEvalAverages();
    refreshEvalDirtyState();
  }

  async function onEvalClassChange(classId) {
    if (!classId) {
      evalClass = null;
      evalSubjects = [];
      evalStudents = [];
      evalSubjectId = null;
      renderEvalPanel();
      return;
    }
    const cls = (evalClassesList || []).find(c => String(c.id) === String(classId));
    if (cls) {
      evalClass = cls;
    } else {
      const { data } = await supabase.from('classes').select('*').eq('id', classId).single();
      if (!data) { alert('Classe introuvable.'); return; }
      evalClass = data;
    }
    evalSubjects = await getSubjectsForClass(evalClass);
    const { data: students } = await supabase
      .from('students')
      .select('*')
      .eq('class_id', evalClass.id)
      .order('full_name');
    evalStudents = sortStudents(students || []);
    if (!evalSubjectId || !evalSubjects.some(s => String(s.id) === String(evalSubjectId))) {
      evalSubjectId = evalSubjects[0] ? evalSubjects[0].id : null;
    }
    await renderEvalPanel();
  }

  async function saveEvalNotes() {
    if (isSaving) return;
    if (blockLockedYear('les notes')) return;
    if (!evalClass || !evalSubjectId) { alert('Sélectionnez une classe et une matière.'); return; }
    const term = evalTerm || 1;
    const sub = (evalSubjects || []).find(s => String(s.id) === String(evalSubjectId));
    const gradeInputs = viewContainer.querySelectorAll('.eval-grade-input');
    if (!validateGradeInputs(gradeInputs)) return;
    const btn = viewContainer.querySelector('#evalSaveNotesBtn');
    const dirty = refreshEvalDirtyState();

    // Uniquement les cellules réellement éditées par cet enseignant.
    const pending = dirty.filter(item => editedEvalKeys.has(item.key));

    if (!pending.length) {
      gradeToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }

    const entries = [];
    for (const item of pending) {
      if (item.value === '') continue; // une case vidée ne supprime jamais de note
      entries.push({
        eleveId: item.studentId,
        matiereId: item.subjectId || evalSubjectId,
        note: parseFloat(item.value),
        bareme: sub ? sub.max : null,
        subjectName: sub ? sub.name : 'Matière'
      });
    }

    if (!entries.length) {
      dirty.forEach(item => savedGradesSnapshot.set(item.key, ''));
      refreshEvalDirtyState();
      gradeToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = 'Enregistrement…'; }
    isSaving = true;
    try {
      let ok = 0;
      let fail = 0;
      let firstError = null;

      // 0) Persiste la matière dans Supabase avant toute note : on ne doit
      // jamais envoyer un identifiant local comme `subject_id`.
      try {
        const idMap = await ensureSubjectsPersistedForEntries(entries, term, '.eval-grade-input', editedEvalKeys, evalClass);
        if (evalSubjectId && idMap.has(String(evalSubjectId))) evalSubjectId = idMap.get(String(evalSubjectId));
      } catch (subjectError) {
        gradeErrorBanner(subjectError);
        alert('Impossible d’enregistrer la matière dans Supabase : ' + (subjectError.message || String(subjectError)));
        return;
      }

      // 1) Notes nouvelles ou modifiées : un seul upsert groupé.
      const result = await saveNotesBatch(entries, { classeId: evalClass.id, trimestre: term });
      ok = result ? result.saved : 0;
      fail = entries.length - ok;
      if (fail > 0 && result && result.error) firstError = firstError || result.error;
      const savedRows = (result && result.savedRows) || [];
      if (fail === 0) {
        // Affichage immédiat dans les cases de la fiche d'évaluation.
        applySavedNotesToInputs(entries, term, '.eval-grade-input', editedEvalKeys);
      } else if (savedRows.length) {
        applySavedNotesToInputs(savedRows, term, '.eval-grade-input', editedEvalKeys);
      }

      // Relit immédiatement les notes depuis Supabase pour que les deux
      // co-titulaires partagent exactement les mêmes valeurs. Les matières
      // sont rechargées pour récupérer les UUID réels.
      if (entries.length) {
        try { invalidateTable('notes'); } catch (e) { /* ignore */ }
        try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
        try {
          if (evalClass) {
            const refreshedSubjects = await getSubjectsForClass(evalClass);
            if (refreshedSubjects && refreshedSubjects.length) evalSubjects = refreshedSubjects;
          }
        } catch (e) { /* ignore : les notes restent affichées */ }
        try { await loadEvalGrades(); } catch (e) { /* ignore */ }
      }

      if (fail > 0) {
        if (firstError) {
          gradeErrorBanner(firstError);
          alert(firstError.message || String(firstError));
        }
        gradeToast(ok + ' note(s) enregistrée(s), ' + fail + ' échec(s)');
      } else {
        gradeToast(`✅ ${ok} note(s) enregistrée(s), 0 échec`);
      }
    } finally {
      if (btn) btn.disabled = false;
      isSaving = false;
      refreshEvalDirtyState();
    }
  }

  function examDraftStorageKey(examId, subjectId) {
    return 'draft_exam_' + String(examId || '') + '_' + String(subjectId || 'all');
  }
  function readExamDraft(examId, subjectId) {
    try {
      const raw = localStorage.getItem(examDraftStorageKey(examId, subjectId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.values || typeof parsed.values !== 'object') return null;
      return parsed;
    } catch (error) { return null; }
  }
  function writeExamDraft(examId, subjectId) {
    if (!examId || !subjectId) return;
    const values = {};
    viewContainer.querySelectorAll('.exam-grade-input').forEach(input => {
      const studentId = input.dataset.student;
      const sid = input.dataset.subject;
      if (!studentId || String(sid) !== String(subjectId)) return;
      values[String(studentId)] = String(input.value ?? '').trim();
    });
    try {
      localStorage.setItem(examDraftStorageKey(examId, subjectId), JSON.stringify({ examId: String(examId), subjectId: String(subjectId), values, savedAt: new Date().toISOString() }));
      setUnsavedGradesGuard(true);
    } catch (error) { console.warn('Sauvegarde locale brouillon examen impossible.', error); }
  }
  function clearExamDraft(examId, subjectId) {
    try { localStorage.removeItem(examDraftStorageKey(examId, subjectId)); } catch (error) {}
  }
  function applyExamDraft(examId, subjectId) {
    const draft = readExamDraft(examId, subjectId);
    if (!draft) return 0;
    let restored = 0;
    viewContainer.querySelectorAll('.exam-grade-input').forEach(input => {
      const studentId = String(input.dataset.student || '');
      const sid = String(input.dataset.subject || '');
      if (sid !== String(subjectId) || !(studentId in draft.values)) return;
      const val = String(draft.values[studentId] ?? '');
      if (String(input.value ?? '') !== val) { input.value = val; restored++; }
    });
    return restored;
  }
  function showExamDraftBanner(restoredCount) {
    const banner = viewContainer.querySelector('#examDraftBanner');
    if (!banner) return;
    if (restoredCount > 0) {
      banner.style.display = 'block';
      banner.textContent = '🛟 Brouillon local restauré (' + restoredCount + ' note(s) non enregistrée(s) récupérée(s) pour cette matière).';
    } else {
      banner.style.display = 'none';
      banner.textContent = '';
    }
  }

  async function fetchExamBlancSession(classId, selectedNumber, selectedScope) {
    if (!classId) return null;
    const { data, error } = await supabase
      .from('exam_blancs')
      .select('*')
      .eq('class_id', classId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) return null;
    const rows = data || [];
    if (!rows.length) return null;
    if (selectedNumber == null) return rows[0];
    const wantedNumber = Number(selectedNumber) || 1;
    const wantedScope = examLevelLabel(selectedScope || 'Niveau École');
    return rows.find(row => examNumberFromExam(row) === wantedNumber && examLevelLabel(row.niveau) === wantedScope)
      || rows.find(row => examNumberFromExam(row) === wantedNumber)
      || null;
  }

  async function renderExamBlanc() {
    try {
      await renderExamBlancContent();
    } catch (error) {
      // La vue ne doit jamais rester vide, même si le chargement échoue.
      console.error('Examen blanc : affichage impossible', error);
      if (!viewContainer) return;
      viewContainer.innerHTML = `<div class="card">
        <h3 style="margin-top:0">📝 Noter un examen blanc</h3>
        <p style="color:#64748b;margin:0">Aucun examen blanc n'a encore été créé par le Directeur pour votre école.</p>
      </div>`;
    }
  }

  async function renderExamBlancContent() {
    if (!viewContainer) return;
    const { classes } = await loadSchoolClasses();
    const cmClasses = (classes || []).filter(cls => isMockExamEligibleClass(cls.name || cls.level || cls.niveau));
    updateExamBlancNav();
    if (!cmClasses.length) {
      viewContainer.innerHTML = `<div class="card">
        <h3 style="margin-top:0">📝 Noter un examen blanc</h3>
        <p style="color:#64748b;margin:0">Aucun examen blanc n'a encore été créé par le Directeur pour votre école.</p>
        <p style="color:#b45309;margin:8px 0 0;font-size:13px">Aucune classe CM1 ou CM2 n'est enregistrée dans votre école. Créez d'abord ces classes depuis la section « Classes ».</p>
      </div>`;
      return;
    }

    const ownClass = await getMyClass().catch(() => null);
    if (!examClassId || !cmClasses.some(cls => String(cls.id) === String(examClassId))) {
      const ownEligible = ownClass && cmClasses.find(cls => String(cls.id) === String(ownClass.id));
      let preferredId = ownEligible ? ownEligible.id : null;
      const classIds = cmClasses.map(item => item.id).filter(Boolean);
      if (classIds.length) {
        try {
          // Privilégie un examen de la classe de l'enseignant ; sinon le plus
          // récent examen créé par le Directeur dans l'école.
          const { data } = await supabase
            .from('exam_blancs')
            .select('*')
            .in('class_id', classIds)
            .order('created_at', { ascending: false })
            .limit(20);
          const examRows = data || [];
          const ownExam = ownEligible
            ? examRows.find(row => String(row.class_id) === String(ownEligible.id))
            : null;
          const fallbackExam = examRows[0] || null;
          const chosen = ownExam || fallbackExam;
          if (chosen && cmClasses.some(item => String(item.id) === String(chosen.class_id))) {
            preferredId = chosen.class_id;
          }
        } catch (_) { /* on garde la classe par défaut */ }
      }
      examClassId = String(preferredId || (ownEligible || cmClasses[0]).id);
    }
    const cls = cmClasses.find(item => String(item.id) === String(examClassId)) || cmClasses[0];
    examClassId = String(cls.id);
    if (examSession && String(examSession.class_id) !== String(cls.id)) {
      examSession = null;
      examSelectedNumber = null;
      examSelectedScope = 'Niveau École';
    }
    // Les examens sont créés par le Directeur : au premier affichage, on ouvre
    // automatiquement le plus récent de la classe sélectionnée.
    if (!examSession) {
      examSession = await fetchExamBlancSession(cls.id, examSelectedNumber, examSelectedScope);
      if (examSession) {
        examSelectedNumber = examNumberFromExam(examSession);
        examSelectedScope = examLevelLabel(examSession.niveau);
      }
    }
    currentClass = cls;
    myClassLevel = cls.level || cls.niveau || cls.name || null;

    const selectedNum = String(examSelectedNumber || examNumberFromExam(examSession) || 1);
    const selectedScope = examLevelLabel(examSelectedScope || examSession?.niveau || 'Niveau École');

    viewContainer.innerHTML = `
      <div class="card">
        <h3 style="margin-top:0">📝 Noter un examen blanc — ${esc(formatClassName(cls))}</h3>
        <p style="margin:0 0 12px;color:#475569;font-size:14px">Les examens blancs sont créés par le Directeur de l'école. Choisissez la classe, l'examen et le niveau, puis saisissez les notes des candidats. La sauvegarde met à jour immédiatement le relevé, les rangs et la fiche synthèse.</p>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:200px">
            <label for="examClassSelect">Classe (CM1 / CM2)</label>
            <select id="examClassSelect">
              ${cmClasses.map(item => `<option value="${esc(item.id)}"${String(item.id) === String(cls.id) ? ' selected' : ''}>${esc(formatClassName(item))}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:180px">
            <label for="examNumberSelect">Numéro de l'examen blanc</label>
            <select id="examNumberSelect">
              ${EXAM_NUMBERS.map(num => `<option value="${num}" ${String(num) === selectedNum ? 'selected' : ''}>Examen Blanc N° ${num}</option>`).join('')}
              ${!EXAM_NUMBERS.map(String).includes(selectedNum) ? `<option value="${esc(selectedNum)}" selected>Examen Blanc N° ${esc(selectedNum)}</option>` : ''}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:220px">
            <label for="examLevel">Niveau</label>
            <select id="examLevel">
              ${EXAM_SCOPE_OPTIONS.map(option => `<option value="${esc(option.value)}" ${option.value === selectedScope ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn secondary" data-action="exam-refresh">🔄 Actualiser</button>
        </div>
      </div>
      <div class="card no-print" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn ${examSportTab === 'notes' ? '' : 'secondary'}" data-action="exam-tab" data-tab="notes">📝 Noter un examen blanc</button>
        <button type="button" class="btn ${examSportTab === 'sport' ? '' : 'secondary'}" data-action="exam-tab" data-tab="sport">🏃 Épreuve de Sport (EPS)</button>
      </div>
      <div id="examBlancArea" style="margin-top:16px"></div>
    `;

    const classSelect = viewContainer.querySelector('#examClassSelect');
    classSelect?.addEventListener('change', event => {
      examClassId = event.target.value || null;
      examSession = null;
      examSelectedNumber = null;
      examSelectedScope = 'Niveau École';
      examSubjectId = null;
      examStudents = [];
      examSubjects = [];
      examNotes = [];
      examSportRows = [];
      examSportRecords = {};
      examSportSubjectId = null;
      renderExamBlanc();
    });

    const applyExamSelection = () => {
      examSelectedNumber = parseInt(viewContainer.querySelector('#examNumberSelect')?.value || '1', 10) || 1;
      examSelectedScope = examLevelLabel(viewContainer.querySelector('#examLevel')?.value || 'Niveau École');
      examSession = null;
      examSubjectId = null;
      renderExamBlanc();
    };
    viewContainer.querySelector('#examNumberSelect')?.addEventListener('change', applyExamSelection);
    viewContainer.querySelector('#examLevel')?.addEventListener('change', applyExamSelection);
    viewContainer.querySelector('[data-action="exam-refresh"]')?.addEventListener('click', () => {
      examSession = null;
      examSelectedNumber = null;
      renderExamBlanc();
    });

    const area = viewContainer.querySelector('#examBlancArea');
    if (examSession) {
      await renderExamBlancSession(area, cls);
    } else {
      area.innerHTML = `<div class="card"><p style="color:#64748b;margin:0">Aucun examen blanc n'a encore été créé par le Directeur pour votre école.</p>${examSportTab === 'sport'
        ? '<p style="color:#64748b;margin:8px 0 0;font-size:13px">L\'épreuve de Sport sera disponible dès que le Directeur aura créé l\'examen blanc.</p>'
        : ''}</div>`;
    }
  }

  function currentSportContext() {
    return {
      classeLabel: currentClass ? formatClassName(currentClass) : '',
      sessionLabel: examSessionLabel(examSession),
      niveau: examLevelLabel(examSession ? examSession.niveau : ''),
      schoolName: state.profile ? (state.profile.ecole_nom || state.profile.schoolName || 'CEB de Bagré') : 'CEB de Bagré',
      activeSchoolYear: state.activeSchoolYear || ''
    };
  }

  function renderExamSportTab(area) {
    area.innerHTML = `
      <div class="card">
        <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <h3 style="margin:0">🏃 Épreuve de Sport — Vitesse & Saut</h3>
          <div class="top-actions">
            <button type="button" class="btn" data-action="exam-sport-save">💾 Enregistrer les performances</button>
            <button type="button" class="btn secondary" data-action="exam-sport-print">🖨️ Imprimer / PDF</button>
            <button type="button" class="btn secondary" data-action="exam-sport-preview">👁 Aperçu</button>
            <button type="button" class="btn secondary" data-action="exam-sport-csv">📊 Exporter Excel</button>
          </div>
        </div>
        <div id="examSportSheet" style="margin-top:12px">
          ${renderSportSheetHTML(examSportRows, { ...currentSportContext(), editable: true })}
        </div>
      </div>
    `;
  }

  async function renderExamBlancSession(area, cls) {
    const [studentsRes, subjectsRes, notesRes, sportRecords] = await Promise.all([
      supabase.from('students').select('*').eq('class_id', cls.id).order('full_name'),
      supabase.from('matieres').select('*').eq('class_id', cls.id).order('created_at'),
      supabase.from('notes_examens_blancs').select('*').eq('exam_blanc_id', examSession.id),
      loadSportRecords(supabase, examSession.id)
    ]);
    examStudents = sortStudents(studentsRes.data || []);
    examSubjects = normalizeExamSubjects(subjectsRes.data || []);
    examSportSubjectId = sportSubjectFor(examSubjects) ? sportSubjectFor(examSubjects).id : null;
    examSportRecords = sportRecords;
    examSportRows = computeSportRows(examStudents, examSportRecords);
    examNotes = [...(notesRes.data || []), ...sportExamNotes(examSportRows, examSportSubjectId)];
    if (!examSubjectId || !examSubjects.some(subject => subject.id === examSubjectId)) {
      examSubjectId = examSubjects.length ? examSubjects[0].id : null;
    }

    if (examSportTab === 'sport') {
      renderExamSportTab(area);
      return;
    }

    const rows = computeExamRows(examStudents, examSubjects, examNotes);
    const selected = examSubjects.find(subject => subject.id === examSubjectId) || examSubjects[0] || null;
    const tables = renderExamEntryTable(rows, examSubjects, selected, {
      autoSubjectIds: examSportSubjectId ? [examSportSubjectId] : []
    });
    const sessionLabel = examSessionLabel(examSession);
    const niveauLabel = examLevelLabel(examSession.niveau);
    const syntheseHtml = renderExamSyntheseHTML(await examSyntheseContext(cls));

    area.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div>
            <h3 style="margin:0">📝 ${esc(formatClassName(cls))} — ${esc(sessionLabel)} (${esc(niveauLabel)})</h3>
            <div style="color:#64748b;font-size:13px;margin-top:4px">Choisissez une seule matière, saisissez les notes, puis enregistrez. Le brouillon est conservé automatiquement sur cet appareil.</div>
          </div>
          <div class="top-actions">
            <button type="button" class="btn secondary" data-action="exam-synthese-preview">📊 Fiche Synthèse</button>
            <button type="button" class="btn secondary" data-action="exam-synthese-pdf">📄 Exporter en PDF</button>
            <button type="button" class="btn secondary" data-action="exam-synthese-xlsx">📥 Exporter en Excel</button>
          </div>
        </div>

        <div id="examDraftBanner" style="display:none;margin-top:10px;padding:10px 12px;border-radius:10px;background:#ecfeff;border:1px solid #a5f3fc;color:#155e75;font-size:13px"></div>

        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
          <div class="form-group" style="margin:0;min-width:260px">
            <label for="examSubjectSelect">Matière à noter</label>
            <select id="examSubjectSelect">
              ${examSubjects.map(subject => `<option value="${esc(subject.id)}"${subject.id === examSubjectId ? ' selected' : ''}>${esc(subject.name)} (/ ${esc(subject.max)})</option>`).join('') || '<option value="">Aucune matière</option>'}
            </select>
          </div>
          <button type="button" class="btn" data-action="exam-save-notes" id="examSaveNotesBtn">💾 Enregistrer les notes</button>
          <div id="examSaveStatus" role="status" aria-live="polite" style="font-size:12px;color:#64748b;min-height:18px"></div>
        </div>

        <form id="examSubjectForm" style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
          <div class="form-group" style="margin:0;min-width:180px">
            <label for="examSubjectName">Ajouter une matière</label>
            <input id="examSubjectName" type="text" required placeholder="Nom de la matière">
          </div>
          <div class="form-group" style="margin:0;width:105px">
            <label for="examSubjectMax">Barème</label>
            <input id="examSubjectMax" type="number" min="1" step="0.5" value="10" required>
          </div>
          <div class="form-group" style="margin:0;width:105px">
            <label for="examSubjectCoef">Coefficient</label>
            <input id="examSubjectCoef" type="number" min="0.5" step="0.5" value="1">
          </div>
          <button type="submit" class="btn secondary">＋ Ajouter matière</button>
        </form>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          ${examSubjects.length
            ? examSubjects.map(subject => `<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid #cbd5e1;border-radius:999px;background:#f8fafc;font-size:13px">${esc(subject.name)} (/${esc(subject.max)})${subject.autoSport
              ? '<span style="color:#4338ca">— calcul auto</span>'
              : `<button type="button" data-action="exam-remove-subject" data-id="${esc(subject.id)}" title="Supprimer cette matière" style="border:none;background:none;color:#dc2626;font-weight:700;cursor:pointer;padding:0 2px;line-height:1">✕</button>`}</span>`).join('')
            : '<span style="color:#64748b;font-size:13px">Aucune matière. Ajoutez-en une ci-dessus.</span>'}
        </div>

        <h4 style="margin:16px 0 6px;font-size:15px">📝 Saisie — <span id="examEntryLabel">${selected ? esc(selected.name) + ' (/ ' + esc(selected.max) + ')' : ''}</span></h4>
        <div class="table-wrap">
          <table id="examEntryTable">
            ${tables.head}
            <tbody>${tables.body}</tbody>
          </table>
        </div>

        <h4 style="margin:22px 0 6px;font-size:15px">📋 Feuille récapitulative des notes (mise à jour automatiquement)</h4>
        <div class="table-wrap">
          <table>
            ${tables.overviewHead}
            <tbody>${tables.overviewBody}</tbody>
          </table>
        </div>

        <h4 style="margin:22px 0 6px;font-size:15px">📊 Fiche Synthèse — Examen Blanc</h4>
        <div id="examSyntheseHost" class="table-wrap">
          ${syntheseHtml}
        </div>
      </div>
    `;

    const subjectSelect = area.querySelector('#examSubjectSelect');
    if (subjectSelect) {
      subjectSelect.addEventListener('change', () => {
        if (examSession && examSubjectId) writeExamDraft(examSession.id, examSubjectId);
        examSubjectId = subjectSelect.value || null;
        renderExamBlanc();
      });
    }

    const subjectForm = area.querySelector('#examSubjectForm');
    if (subjectForm) {
      subjectForm.addEventListener('submit', async event => {
        event.preventDefault();
        const name = (area.querySelector('#examSubjectName')?.value || '').trim();
        const max = Number(area.querySelector('#examSubjectMax')?.value) || 10;
        const coef = Number(area.querySelector('#examSubjectCoef')?.value) || 1;
        if (!name) return;
        let existing = null;
        try {
          existing = await findClassSubjectByName(cls.id, name);
        } catch (error) {
          alert(`Impossible de vérifier les matières existantes : ${error && error.message ? error.message : String(error)}`);
          return;
        }
        if (existing) {
          showToast('Cette matière existe déjà pour la classe.');
          return;
        }
        const { error } = await supabase.from('matieres').insert({
          class_id: cls.id,
          ecole_id: cls.school_id || null,
          nom: name,
          bareme: max,
          coefficient: coef
        });
        if (error) {
          alert(`Impossible d'ajouter la matière : ${error.message}`);
          return;
        }
        try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
        showToast('Matière ajoutée : ' + name + '.');
        await renderExamBlanc();
      });
    }
    area.querySelectorAll('[data-action="exam-remove-subject"]').forEach(removeBtn => {
      removeBtn.addEventListener('click', async () => {
        const subjectId = removeBtn.dataset.id;
        const subject = examSubjects.find(item => String(item.id) === String(subjectId));
        if (!subject || subject.autoSport) return;
        if (!confirm(`Supprimer la matière « ${subject.name} » ? Les notes associées seront également supprimées.`)) return;
        const { error } = await supabase.from('matieres').delete().eq('id', subjectId);
        if (error) {
          alert(`Impossible de supprimer la matière : ${error.message}`);
          return;
        }
        try { invalidateTable('matieres'); } catch (e) { /* ignore */ }
        if (String(examSubjectId) === String(subjectId)) examSubjectId = null;
        showToast('Matière supprimée.');
        await renderExamBlanc();
      });
    });

    (notesRes.data || []).forEach(note => {
      if (note.eleve_id == null || note.matiere_id == null) return;
      savedGradesSnapshot.set(
        gradeSnapshotKey(note.eleve_id, note.matiere_id, examSession.id),
        gradeValueToken(note.note)
      );
    });

    let restored = 0;
    if (examSession && selected) {
      restored = applyExamDraft(examSession.id, selected.id);
      if (restored > 0) recomputeExamAverages();
    }
    refreshExamDirtyState();
    showExamDraftBanner(restored);
  }

  function currentExamRows() {
    return computeExamRows(examStudents, examSubjects, examNotes);
  }

  async function examDirectorContext(cls) {
    const school = cls?.school_id ? await directorStampContext(supabase, { schoolId: cls.school_id, name: '', schoolName: state.profile?.ecole_nom || state.profile?.schoolName || 'CEB de Bagré' }) : { profile: null, signatureUrl: '', stampHTML: '' };
    const fallback = (titularSigners.length ? titularSigners[0] : null) || {};
    return {
      directorName: school?.profile?.full_name || fallback.full_name || '',
      directorSignature: school?.signatureUrl || fallback.signature_url || '',
      directorStampSVG: school?.stampHTML || ''
    };
  }

  async function examSyntheseContext(cls) {
    const rows = currentExamRows();
    const director = await examDirectorContext(cls);
    let teacherSigners = [];
    if (cls?.id) {
      const { data: links } = await fetchClassTeacherProfiles(supabase, cls.id, cls).catch(() => ({ data: [] }));
      teacherSigners = (links || [])
        .map(link => link.profiles)
        .filter(person => person && person.full_name)
        .map(person => ({ ...person, name: person.full_name, signature_url: signatureUrlForProfile(person) || '' }));
    }
    if (!teacherSigners.length && titularSigners.length) {
      teacherSigners = titularSigners.map(person => ({ ...person, name: person.full_name, signature_url: signatureUrlForProfile(person) || '' }));
    }
    if (!teacherSigners.length && actualProfile.full_name) {
      teacherSigners = [{ ...actualProfile, name: actualProfile.full_name, signature_url: signatureUrlForProfile(actualProfile) || '' }];
    }
    const titulaireName = teacherSigners.map(person => person.full_name || person.name).filter(Boolean).join(', ');
    return {
      rows,
      subjects: examSubjects,
      classeLabel: cls ? formatClassName(cls) : '',
      niveau: examSession ? examSession.niveau : 'Niveau École',
      sessionLabel: examSessionLabel(examSession),
      examNumber: examSession ? examNumberFromExam(examSession) : 1,
      schoolName: state.profile ? (state.profile.ecole_nom || state.profile.schoolName || 'CEB de Bagré') : 'CEB de Bagré',
      activeSchoolYear: state.activeSchoolYear || cls?.year || '',
      titulaireName,
      titulaireSignature: teacherSigners[0]?.signature_url || '',
      teacherSigners,
      ...director
    };
  }

  async function examSyntheseHTML(cls) {
    return renderExamSyntheseHTML(await examSyntheseContext(cls));
  }

  function refreshExamDirtyState() {
    if (!examSession) return [];
    const scope = examSession.id;
    const dirty = collectDirtyGradeGroups({
      root: viewContainer,
      selector: '.exam-grade-input',
      scope,
      snapshot: savedGradesSnapshot
    });
    applyDirtyGradeState({ root: viewContainer, selector: '.exam-grade-input', scope, dirty });
    updateSaveNotesBadge(viewContainer.querySelector('#examSaveNotesBtn'), dirty.length);
    return dirty;
  }

  function recomputeExamAverages() {
    const entryValues = {};
    viewContainer.querySelectorAll('.exam-grade-input').forEach(input => {
      entryValues[`${input.dataset.student}:${input.dataset.subject}`] = input.value;
    });
    const rows = computeExamRows(examStudents, examSubjects, examNotes);
    rows.forEach(row => {
      examSubjects.forEach(subject => {
        const key = `${row.id}:${subject.id}`;
        if (key in entryValues) row.values[subject.id] = entryValues[key];
      });
      let sumPoints = 0;
      let sumPN = 0;
      let sumCoef = 0;
      let count = 0;
      examSubjects.forEach(subject => {
        const raw = row.values[subject.id];
        if (raw === '' || raw == null) return;
        const value = parseFloat(raw);
        if (isNaN(value)) return;
        const max = parseFloat(subject.max) || 10;
        const coef = parseFloat(subject.coef) || 1;
        sumPoints += value;
        sumPN += (value / max) * coef;
        sumCoef += coef;
        count += 1;
      });
      row.total = count > 0 ? sumPoints : null;
      row.moyenne = (count > 0 && sumCoef > 0) ? (sumPN / sumCoef) * 10 : null;
    });

    const graded = rows.filter(row => row.moyenne != null && !row.abandon);
    const sorted = [...graded].sort((a, b) => b.moyenne - a.moyenne);
    const ties = {};
    graded.forEach(row => {
      const key = row.moyenne.toFixed(4);
      ties[key] = (ties[key] || 0) + 1;
    });
    let lastMoyenne = null;
    let lastRank = 0;
    sorted.forEach((row, index) => {
      const key = row.moyenne.toFixed(4);
      if (lastMoyenne === null || key !== lastMoyenne) {
        lastRank = index + 1;
        lastMoyenne = key;
      }
      row.rang = lastRank;
      row.rangTie = (ties[key] || 0) > 1;
    });

    rows.forEach(row => {
      const totalCell = viewContainer.querySelector(`[data-exam-total="${row.id}"]`);
      const moyenneCell = viewContainer.querySelector(`[data-exam-moyenne="${row.id}"]`);
      const rangCell = viewContainer.querySelector(`[data-exam-rang="${row.id}"]`);
      if (totalCell) totalCell.textContent = row.abandon ? '0' : (row.total != null ? row.total : '—');
      if (moyenneCell) moyenneCell.textContent = row.abandon ? '0.00' : (row.moyenne != null ? row.moyenne.toFixed(2) : '—');
      if (rangCell) rangCell.textContent = rangLabel(row);
    });


    const syntheseHost = viewContainer.querySelector('#examSyntheseHost');
    if (syntheseHost && examSession) {
      syntheseHost.innerHTML = renderExamSyntheseHTML({
        rows,
        subjects: examSubjects,
        classeLabel: currentClass ? formatClassName(currentClass) : '',
        niveau: examSession.niveau || 'Niveau École',
        sessionLabel: examSessionLabel(examSession),
        examNumber: examNumberFromExam(examSession),
        schoolName: state.profile ? (state.profile.ecole_nom || state.profile.schoolName || 'CEB de Bagré') : 'CEB de Bagré',
        activeSchoolYear: state.activeSchoolYear || currentClass?.year || '',
        titulaireName: actualProfile.full_name || '',
        titulaireSignature: signatureUrlForProfile(actualProfile) || '',
        teacherSigners: [{ name: actualProfile.full_name || '', signature_url: signatureUrlForProfile(actualProfile) || '' }],
        directeurName: examSession._directorName || '',
        directeurSignature: examSession._directorSignature || '',
        directorStampSVG: examSession._directorStampSVG || ''
      });
    }  }

  async function saveExamNotes() {
    if (!examSession) return;
    if (blockLockedYear('les notes de l’examen blanc')) return;
    const inputs = Array.from(viewContainer.querySelectorAll('.exam-grade-input'));
    if (!inputs.length) { gradeToast('Aucune note à enregistrer.'); return; }
    if (!validateGradeInputs(inputs) || inputs.some(input => input.dataset.gradeRejected === '1')) return;
    const dirty = refreshExamDirtyState();

    if (!dirty.length) {
      gradeToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }

    const payloadsByKey = new Map();
    for (const item of dirty) {
      if (!item.studentId || !item.subjectId) continue;
      if (item.subjectId === examSportSubjectId) continue;
      if (item.value === '') continue;
      payloadsByKey.set(`${item.studentId}:${item.subjectId}`, {
        exam_blanc_id: examSession.id,
        eleve_id: item.studentId,
        matiere_id: item.subjectId,
        note: parseFloat(item.value)
      });
    }
    const payloads = Array.from(payloadsByKey.values());

    if (!payloads.length) {
      dirty.forEach(item => { if (item.value === '') savedGradesSnapshot.set(item.key, ''); });
      refreshExamDirtyState();
      gradeToast(NO_PENDING_GRADES_MESSAGE);
      return;
    }

    const btn = viewContainer.querySelector('#examSaveNotesBtn');
    if (btn) btn.disabled = true;
    isSaving = true;
    try {
      const result = await upsertInChunks(
        supabase,
        'notes_examens_blancs',
        payloads,
        'exam_blanc_id,eleve_id,matiere_id',
        { chunkSize: Math.max(payloads.length, 1) }
      );
      const ok = result.saved || 0;
      const fail = payloads.length - ok;
      (result.savedRows || []).forEach(payload => {
        savedGradesSnapshot.set(
          gradeSnapshotKey(payload.eleve_id, payload.matiere_id, examSession.id),
          gradeValueToken(payload.note)
        );
        const existing = examNotes.find(n => String(n.eleve_id) === String(payload.eleve_id)
          && String(n.matiere_id) === String(payload.matiere_id));
        if (existing) existing.note = payload.note;
        else examNotes.push({ ...payload, source: 'exam' });
      });
      if (fail === 0) {
        dirty.forEach(item => { if (item.value === '') savedGradesSnapshot.set(item.key, ''); });
        if (examSubjectId) clearExamDraft(examSession.id, examSubjectId);
        const dir = await examDirectorContext(currentClass).catch(() => null);
        if (dir) { examSession._directorName = dir.directorName; examSession._directorSignature = dir.directorSignature; examSession._directorStampSVG = dir.directorStampSVG; }
      }
      if (result.error) gradeErrorBanner(result.error);
      if (fail === 0) gradeToast(`✅ ${ok} note(s) enregistrée(s), 0 échec`);
      else gradeToast(ok + ' note(s) enregistrée(s), ' + fail + ' échec(s)');
      recomputeExamAverages();
      refreshExamDirtyState();
      const status = viewContainer.querySelector('#examSaveStatus');
      if (status) status.textContent = fail === 0 ? 'Dernier enregistrement : ' + new Date().toLocaleTimeString('fr-FR') : '';
    } finally {
      if (btn) btn.disabled = false;
      isSaving = false;
      refreshExamDirtyState();
    }
  }

  async function handleExamSyntheseExport(format) {
    const cls = currentClass;
    if (!cls || !examSession) { alert('Créez ou ouvrez un examen blanc.'); return; }
    const ctx = await examSyntheseContext(cls);
    const rows = examSyntheseCSVRows(ctx);
    const num = examNumberFromExam(examSession);
    if (format === 'xlsx') {
      downloadXLSX(`fiche_synthese_examen_blanc_${num}.xlsx`, [{ name: 'Fiche Synthèse', rows }]);
      return;
    }
    if (format === 'pdf') {
      const el = document.createElement('div');
      el.innerHTML = await examSyntheseHTML(cls);
      const sheet = el.firstElementChild || el;
      const { exportPDF } = await import('../utils/export.js');
      await exportPDF(sheet, `fiche_synthese_examen_blanc_${num}.pdf`, { orientation: 'landscape' });
      return;
    }
    downloadCSV(`fiche_synthese_examen_blanc_${num}.csv`, rows);
  }

  async function openExamBlancPreview() {
    const cls = currentClass;
    if (!cls) { alert('Sélectionnez une classe.'); return; }
    if (!examSession) { alert('Créez ou ouvrez un examen blanc.'); return; }
    openPreview({
      title: 'Fiche Synthèse — Examen Blanc',
      html: await examSyntheseHTML(cls),
      onPrint: () => window.print()
    });
  }

  function exportExamSyntheseCSV() {
    return handleExamSyntheseExport('csv');
  }

  async function recomputeSportRow(studentId) {
    const row = examSportRows.find(item => String(item.id) === String(studentId));
    if (!row) return null;
    const fresh = computeSportRows([row.student], examSportRecords)[0];
    if (!fresh) return null;
    fresh.index = row.index;
    Object.assign(row, fresh);
    examNotes = examNotes.filter(note => note.source !== 'sport-eps')
      .concat(sportExamNotes(examSportRows, examSportSubjectId));
    applySportResultToDOM(viewContainer, row, examSportSubjectId);
    return row;
  }

  async function onSportInputChange(input) {
    const studentId = input.dataset.student;
    if (!studentId || !examSession) return;
    const field = input.dataset.sportAge !== undefined ? 'age'
      : (input.dataset.sportVitesse !== undefined ? 'vitesse'
        : (input.dataset.sportSaut1 !== undefined ? 'saut1'
          : (input.dataset.sportSaut2 !== undefined ? 'saut2'
            : (input.dataset.sportSaut3 !== undefined ? 'saut3' : 'saut'))));
    updateSportRecord(examSportRecords, studentId, field, input.value);
    const row = await recomputeSportRow(studentId);
    recomputeExamAverages();
    if (field === 'age' && row) {
      await saveSportAge(supabase, studentId, row.age);
      // Two-way sync: approximate DOB from entered age
      if (row.age != null && row.age !== '') {
        const examYear = new Date().getFullYear();
        const approxDob = `${examYear - row.age}-01-01`;
        try { await supabase.from('students').update({ date_naissance: approxDob }).eq('id', studentId).is('date_naissance', null); } catch (e) { /* ignore */ }
      }
      if (row.age == null || row.age === '') input.value = '';
    }
    await saveSportRecords(supabase, examSession.id, examSportRecords);
  }

  async function saveExamSport() {
    if (!examSession) { alert('Créez ou ouvrez un examen blanc.'); return; }
    if (blockLockedYear('le module Sport')) return;
    const result = await saveSportRecords(supabase, examSession.id, examSportRecords);
    gradeToast(result.ok && !result.skipped
      ? 'Performances EPS enregistrées.'
      : 'Performances EPS enregistrées localement.');
  }

  function examSportHTML() {
    return renderSportSheetHTML(examSportRows, currentSportContext());
  }

  function openExamSportPreview() {
    if (!examSession) { alert('Créez ou ouvrez un examen blanc.'); return; }
    openPreview({
      title: 'Épreuve de Sport — Vitesse & Saut',
      html: examSportHTML(),
      onPrint: () => window.print()
    });
  }

  function exportExamSportCSV() {
    if (!examSession) { alert('Créez ou ouvrez un examen blanc.'); return; }
    downloadCSV('epreuve_sport_eps.csv', sportCSVRows(examSportRows, currentSportContext()));
  }

  async function renderExports() {
    viewContainer.innerHTML = `
      <div class="card">
        <h3>Exports</h3>
        <button class="btn" data-action="export-students" style="margin-right:8px">📥 Élèves (CSV)</button>
        <button class="btn" data-action="export-grades" style="margin-right:8px">📥 Notes (CSV)</button>
      </div>
    `;
  }

  // ----- Actions (délégation d'événements) -----

  async function deleteStudent(id) {
    if (blockLockedYear('un élève')) return;
    if (!confirm('Supprimer cet élève ?')) return;
    const clsId = currentClass && currentClass.id;
    const key = cacheKeys.students(clsId);
    const snapshot = optimisticCache(key, list => list.filter(s => String(s.id) !== String(id)),
      navItems.find(n => n.classList.contains('active'))?.dataset.view || 'eleves');
    await withFeedback(null, '', async () => {
      const request = supabase.from('students').delete().eq('id', id);
      setCached(key, snapshot.next);
      const { error } = await request;
      if (error) {
        restoreCache(key, snapshot, 'eleves');
        alert(error.message);
      }
    });
  }

  let studentsColumns = null;

  async function detectStudentsColumns() {
    if (studentsColumns) return studentsColumns;
    try {
      const { data, error } = await supabase.from('students').select('*').limit(1);
      if (!error && Array.isArray(data) && data.length) studentsColumns = Object.keys(data[0]);
    } catch (e) {
      studentsColumns = null;
    }
    return studentsColumns;
  }

  function normalizeStudentRow(row) {
    const s = { ...(row || {}) };
    const parts = studentNameParts(s);
    s.nom = parts.nom;
    s.prenom = parts.prenom;
    s.full_name = studentFullName(s);
    if (!s.gender && s.sexe) s.gender = s.sexe;
    if (!s.sexe && s.gender) s.sexe = s.gender;
    if (!s.status && s.statut) s.status = s.statut;
    if (!s.statut && s.status) s.statut = s.status;
    s.deces = (s.deces === true || s.deces === 1 || s.deces === 'true' || s.deces === '1');
    if (s.edi === undefined && s.is_edf !== undefined) s.edi = !!s.is_edf;
    if (s.is_edf === undefined && s.edi !== undefined) s.is_edf = !!s.edi;
    const rawType = String(s.type_handicap ?? s.handicap_type ?? '').trim().toUpperCase();
    const normType = ['DV', 'M', 'L', 'E'].includes(rawType) ? rawType : '';
    if (normType) {
      s.type_handicap = normType;
      s.is_handicap = true;
      s.handicap = normType;
    } else {
      const legacy = String(s.handicap ?? '').trim().toUpperCase();
      if (['DV', 'M', 'L', 'E'].includes(legacy)) {
        s.type_handicap = legacy;
        s.is_handicap = true;
        s.handicap = legacy;
      } else {
        s.type_handicap = '';
        if (s.handicap === undefined && s.is_handicap !== undefined) s.handicap = s.is_handicap ? 'Oui' : '';
        if (s.is_handicap === undefined) s.is_handicap = !!String(s.handicap || '').trim();
      }
    }
    return s;
  }

  function buildStudentPayload(values, cls) {
    const schoolId = cls.school_id
      || (state.profile && (state.profile.school_id || state.profile.ecole_id))
      || null;
    const payload = {
      nom: values.nom,
      prenom: values.prenom,
      full_name: values.full_name,
      sexe: values.sexe,
      gender: values.gender,
      statut: values.statut,
      status: values.status,
      age: values.age,
      date_naissance: values.date_naissance,
      lieu_naissance: values.lieu_naissance,
      pere: values.pere,
      mere: values.mere,
      matricule: values.matricule,
      option_cep: values.option_cep,
      photo_url: values.photo_url,
      numero_pv: values.numero_pv,
      contact_urgence: values.contact_urgence || `${esc(values.personne_prevenir_nom || '')} — ${esc(values.personne_prevenir_tel || '')}`,
      personne_prevenir_nom: values.personne_prevenir_nom || null,
      personne_prevenir_tel: values.personne_prevenir_tel || null,
      class_id: cls.id,
      school_id: schoolId,
      is_edf: values.is_edf,
      edi: values.edi,
      is_handicap: values.is_handicap,
      handicap: values.handicap,
      type_handicap: values.type_handicap,
      deces: values.deces
    };
    Object.keys(payload).forEach(key => {
      if (payload[key] === undefined) delete payload[key];
    });
    return payload;
  }

  async function writeStudent(payload, studentId) {
    const cols = await detectStudentsColumns();
    let finalPayload = payload;
    if (Array.isArray(cols) && cols.length) {
      finalPayload = {};
      Object.keys(payload).forEach(key => {
        if (cols.includes(key)) finalPayload[key] = payload[key];
      });
    } else {
      const canonical = [
        'nom', 'prenom', 'sexe', 'statut', 'age', 'date_naissance',
        'lieu_naissance', 'pere', 'mere', 'matricule', 'option_cep', 'photo_url', 'numero_pv', 'contact_urgence',
        'class_id', 'school_id', 'is_edf', 'is_handicap', 'handicap', 'type_handicap', 'deces'
      ];
      finalPayload = {};
      canonical.forEach(key => {
        if (payload[key] !== undefined) finalPayload[key] = payload[key];
      });
    }
    if (studentId) {
      const { error } = await supabase.from('students').update(finalPayload).eq('id', studentId);
      if (error) throw error;
      return null;
    }
    const { data, error } = await supabase.from('students').insert(finalPayload).select().single();
    if (error) throw error;
    return data;
  }

  async function ensureClassForCurrentUser() {
    let cls = await getMyClass();
    if (cls) return cls;
    const userId = state.user && state.user.id;
    const profile = state.profile || {};
    const schoolId = profile.school_id || profile.ecole_id;
    if (!schoolId) return null;
    const className = profile.classe_nom
      || profile.classe_tenue
      || profile.classe_niveau
      || profile.nom_classe
      || 'CP1';
    cls = await resolveClassFromProfile(userId, schoolId, className);
    if (cls) {
      invalidateTable('classes');
      currentClass = cls;
      localClass = cls;
    }
    return cls || null;
  }

  function closeStudentForm(fromUser = false) {
    const overlay = document.getElementById('studentModalOverlay');
    if (overlay) overlay.remove();
    editingId = null;
    if (fromUser) { try { window.__educPopModalState?.(); } catch(_){} }
  }

  async function openCartesScolairesView() {
    const cls = await getMyClass();
    if (!cls) { alert('Veuillez d\'abord créer votre classe.'); return; }
    const schoolId = cls.school_id || (state.profile && (state.profile.school_id || state.profile.ecole_id)) || '';
    const year = cls.year || cls.annee_scolaire || state.activeSchoolYear || '';
    let data = null;
    try {
      data = await loadCartesScolairesData(supabase, { schoolId, year });
    } catch (e) {
      alert('Impossible de charger les cartes scolaires : ' + (e?.message || e));
      return;
    }
    const students = data.students || [];
    const overlay = document.createElement('div');
    overlay.id = 'cartesScolairesOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:20000;background:rgba(15,23,42,.62);padding:16px;overflow:auto;box-sizing:border-box;font-family:inherit';
    overlay.innerHTML = `
      <div style="max-width:960px;margin:0 auto;background:#fff;border-radius:14px;padding:20px;box-shadow:0 24px 70px rgba(0,0,0,.4)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap">
          <h2 style="margin:0;font-size:18px;color:#0f3d23">🪪 Cartes scolaires — CM2</h2>
          <button type="button" class="btn secondary" data-cartes-close>✕ Fermer</button>
        </div>
        <p style="margin:0 0 12px;font-size:13px;color:#475569">Complétez la date et le lieu de naissance, le père/mère et le matricule de chaque élève avant l'aperçu/impression. Cliquez sur « ✏️ » pour modifier un élève.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Nom et prénoms</th><th>Date naissance</th><th>Lieu naissance</th><th>Père / Mère</th><th>Matricule</th><th>Photo</th><th>Actions</th></tr></thead>
            <tbody>
              ${students.map((s, i) => {
                const parts = studentNameParts(s);
                return `<tr>
                  <td>${i + 1}</td>
                  <td>${esc(parts.nom)} ${esc(parts.prenom)}</td>
                  <td>${esc(s.date_naissance || '—')}</td>
                  <td>${esc(s.lieu_naissance || '—')}</td>
                  <td>${esc(s.pere || s.mere ? `${s.pere || '—'} / ${s.mere || '—'}` : '—')}</td>
                  <td>${esc(s.matricule || '—')}</td>
                  <td>${s.photo_url ? '📷' : '—'}</td>
                  <td><button class="btn small" data-action="edit-student" data-id="${esc(s.id)}">✏️</button></td>
                </tr>`;
              }).join('') || '<tr><td colspan="8">Aucun élève CM2.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px">
          <select id="titCartesModel" style="padding:6px 12px;font-size:13px;border-radius:6px;border:1px solid #cbd5e1">
            <option value="classique-bleu" ${data && data.carteModel === 'classique-bleu' ? 'selected' : ''}>Modèle 1 — Classique Bleu Officiel</option>
            <option value="faso-dan-fani" ${data && data.carteModel === 'faso-dan-fani' ? 'selected' : ''}>Modèle 2 — Héritage Faso Dan Fani</option>
            <option value="prestige-dore" ${data && data.carteModel === 'prestige-dore' ? 'selected' : ''}>Modèle 3 — Prestige Or & Émeraude</option>
          </select>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap">
          <button type="button" class="btn" data-cartes-preview>👁️ Aperçu</button>
          <button type="button" class="btn secondary" data-cartes-print>🖨️ Imprimer</button>
          <button type="button" class="btn secondary" data-cartes-pdf>📥 Exporter PDF</button>
        </div>
        <div id="cartesPreviewHost" style="margin-top:16px"></div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('[data-cartes-close]')?.addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    const previewBtn = overlay.querySelector('[data-cartes-preview]');
    const printBtn = overlay.querySelector('[data-cartes-print]');
    const pdfBtn = overlay.querySelector('[data-cartes-pdf]');
    const host = overlay.querySelector('#cartesPreviewHost');
    const modelSelect = overlay.querySelector('#titCartesModel');
    const renderPreview = () => {
      const selectedModel = modelSelect ? modelSelect.value : (data.carteModel || 'faso-dan-fani');
      host.innerHTML = renderCartesScolairesHTML({
        students, schoolName: data.schoolName || '', schoolYear: data.year || '',
        stampHTML: data.stampHTML || '', signatureUrl: data.signatureUrl || '',
        directorTitle: data.directorTitle || 'Le Directeur',
        model: selectedModel,
        cebNom: data.cebNom || ''
      });
    };
    modelSelect?.addEventListener('change', async (event) => {
      const newModel = event.target.value;
      try {
        await supabase.from('schools').update({ carte_model: newModel }).eq('id', schoolId);
      } catch (_) {}
      // Update the data for future renders
      if (data) data.carteModel = newModel;
      renderPreview();
    });
        previewBtn?.addEventListener('click', renderPreview);
    printBtn?.addEventListener('click', () => { renderPreview(); try { window.print(); } catch (_) {} });
    pdfBtn?.addEventListener('click', async () => {
      renderPreview();
      try {
        await exportCartesScolairesPDF(host.querySelector('.cartes-sheet') || host, 'cartes_identite_scolaires_cm2.pdf');
      } catch (err) { alert('Erreur PDF : ' + (err?.message || err)); }
    });
  }

  function openStudentForm(student) {
    const isEdit = !!student;
    editingId = isEdit ? student.id : null;

    const existing = document.getElementById('studentModalOverlay');
    if (existing) existing.remove();

    const clsLevel = String(
      currentClass?.level || currentClass?.niveau || currentClass?.name
      || localClass?.level || localClass?.name || myClassLevel
      || state.profile?.classe_nom || state.profile?.classe_tenue || ''
    ).toUpperCase();
    const clsName = String(currentClass?.name || localClass?.name || state.profile?.classe_nom || '').toUpperCase();
    const isCM2Level = isCM2Class(currentClass || localClass) || clsLevel.includes('CM2') || clsName.includes('CM2');
    const isExamLevel = isExamClass({ level: clsLevel, name: clsName });
    const nameParts = isEdit ? studentNameParts(student) : { nom: '', prenom: '' };
    const studentStatus = String((student && (student.statut || student.status)) || 'Nouveau');
    const currentStatus = studentStatus === 'A' ? 'Nouveau' : studentStatus;
    const studentGender = String((student && (student.sexe || student.gender)) || 'M');
    const rawHandicapType = String(
      (student && (student.type_handicap ?? student.handicap_type ?? student.handicap ?? '')) || ''
    ).trim().toUpperCase();
    const handicapTypeValue = ['DV', 'M', 'L', 'E'].includes(rawHandicapType) ? rawHandicapType : '';
    const handicapChecked = !!(isEdit && (
      handicapTypeValue
      || student?.is_handicap === true
      || String(student?.handicap || '').trim().toLowerCase() === 'oui'
      || String(student?.handicap || '').trim() !== ''
    ));
    const isEdf = !!(isEdit && (student.edi || student.is_edf));
    const isDeces = !!(isEdit && (student.deces === true || student.deces === 1 || student.deces === 'true' || student.deces === '1'));
    const ageValue = isEdit
      ? (student.age != null ? student.age : (studentAgeValue(student) ?? ''))
      : '';
    const dobValue = isEdit && student && student.date_naissance ? String(student.date_naissance) : '';
    const lieuValue = isEdit && student && student.lieu_naissance ? String(student.lieu_naissance) : '';
    const optionValue = isEdit && student && student.option_cep ? String(student.option_cep) : '';
    const photoValue = isEdit && student && student.photo_url ? String(student.photo_url) : '';
    const pvValue = isEdit && student && student.numero_pv ? String(student.numero_pv) : '';
    const contactValue = isEdit && student && student.contact_urgence ? String(student.contact_urgence) : '';
    const prevenirNomValue = isEdit && student && student.personne_prevenir_nom ? String(student.personne_prevenir_nom) : '';
    const prevenirTelValue = isEdit && student && student.personne_prevenir_tel ? String(student.personne_prevenir_tel) : (contactValue || '');
    const pereValue = isEdit && student && student.pere ? String(student.pere) : '';
    const mereValue = isEdit && student && student.mere ? String(student.mere) : '';
    const matriculeValue = isEdit && student && student.matricule ? String(student.matricule) : '';

    const overlay = document.createElement('div');
    overlay.id = 'studentModalOverlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:20000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.62);box-sizing:border-box';
    overlay.innerHTML = `
      <div style="width:min(580px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:14px;padding:20px;box-shadow:0 24px 70px rgba(0,0,0,.4);box-sizing:border-box;font-family:inherit">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px">
          <h2 style="margin:0;font-size:18px;color:#0f3d23">${isEdit ? "Modifier l'élève" : 'Nouvel Élève'}</h2>
          <button type="button" class="btn secondary" data-student-modal-close aria-label="Fermer" style="min-width:34px;padding:4px 10px">✕</button>
        </div>
        <form id="studentForm" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Nom
            <input type="text" id="stuNom" value="${esc(nameParts.nom)}" required placeholder="Ex: KOUAME" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Prénom(s)
            <input type="text" id="stuPrenom" value="${esc(nameParts.prenom)}" required placeholder="Ex: Jean" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Sexe
            <select id="stuGender" style="width:100%;box-sizing:border-box">
              <option value="M" ${studentGender === 'M' ? 'selected' : ''}>Garçon (M)</option>
              <option value="F" ${studentGender === 'F' ? 'selected' : ''}>Fille (F)</option>
            </select>
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Statut
            <select id="stuStatus" style="width:100%;box-sizing:border-box">
              <option value="Nouveau" ${currentStatus === 'Nouveau' ? 'selected' : ''}>Nouveau</option>
              <option value="Redoublant" ${currentStatus === 'Redoublant' ? 'selected' : ''}>Redoublant</option>
            </select>
          </label>
          ${isExamLevel ? `
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Âge (années)
            <input type="number" id="stuAge" min="3" max="30" step="1" value="${esc(ageValue)}" placeholder="Ex: 11" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Date de naissance
            <input type="date" id="stuDob" value="${esc(dobValue)}" style="width:100%;box-sizing:border-box">
            <span id="stuDobApprox" style="font-size:11px;color:#475569;display:none">(date approximative)</span>
          </label>` : ''}
          ${isCM2Level ? `
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Lieu de naissance
            <input type="text" id="stuLieuNaissance" value="${esc(lieuValue)}" placeholder="Ex: Bagré" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Père
            <input type="text" id="stuPere" value="${esc(pereValue)}" placeholder="Ex: KOUAME" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Mère
            <input type="text" id="stuMere" value="${esc(mereValue)}" placeholder="Ex: ADJOVI" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Matricule
            <input type="text" id="stuMatricule" value="${esc(matriculeValue)}" placeholder="Ex: MAT-001" style="width:100%;box-sizing:border-box">
          </label>
          ${studentPhotoFieldHTML({ photoUrl: photoValue })}
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">N° PV (facultatif)
            <input type="text" id="stuNumeroPv" value="${esc(pvValue)}" placeholder="Ex: PV-2026-042" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Nom de la personne à prévenir (facultatif)
            <input type="text" id="stuPrevenirNom" value="${esc(prevenirNomValue)}" placeholder="Ex: Mme KOUASSI" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Contact téléphonique (facultatif)
            <input type="text" id="stuPrevenirTel" value="${esc(prevenirTelValue)}" placeholder="Ex: 06 12 34 56 78" style="width:100%;box-sizing:border-box">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700">Option CEP
            <select id="stuOptionCep" style="width:100%;box-sizing:border-box">
              <option value="CEP seul" ${optionValue === 'CEP seul' ? 'selected' : ''}>CEP seul</option>
              <option value="CEP + EG" ${optionValue === 'CEP + EG' ? 'selected' : ''}>CEP + EG</option>
              <option value="CEP + BP" ${optionValue === 'CEP + BP' ? 'selected' : ''}>CEP + BP</option>
            </select>
          </label>` : ''}
          <label style="grid-column:1/-1;display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700">
            <input type="checkbox" id="stuEdi" ${isEdf ? 'checked' : ''} style="width:auto"> Élève Déplacé Forcé (EDF)
          </label>
          <label style="grid-column:1/-1;display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700">
            <input type="checkbox" id="stuHandicap" ${handicapChecked ? 'checked' : ''} style="width:auto"> Élève en situation de handicap
          </label>
          <label id="handicapTypeGroup" style="grid-column:1/-1;display:${handicapChecked ? 'flex' : 'none'};flex-direction:column;gap:4px;font-size:12px;font-weight:700">Type de handicap
            <select id="stuHandicapType" ${handicapChecked ? 'required' : ''} style="width:100%;box-sizing:border-box">
              <option value="">— Sélectionner —</option>
              <option value="DV" ${handicapTypeValue === 'DV' ? 'selected' : ''}>DV — Déficience visuelle</option>
              <option value="M" ${handicapTypeValue === 'M' ? 'selected' : ''}>M — Handicap moteur</option>
              <option value="L" ${handicapTypeValue === 'L' ? 'selected' : ''}>L — Déficience de langage</option>
              <option value="E" ${handicapTypeValue === 'E' ? 'selected' : ''}>E — Épilepsie</option>
            </select>
          </label>
          <label style="grid-column:1/-1;display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700">
            <input type="checkbox" id="stuAbandon" ${currentStatus === 'A' ? 'checked' : ''} style="width:auto"> Abandon (A)
          </label>
          <label style="grid-column:1/-1;display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700">
            <input type="checkbox" id="stuDeces" ${isDeces ? 'checked' : ''} style="width:auto"> Décès
          </label>
          <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end;margin-top:6px">
            <button type="button" class="btn secondary" data-student-modal-close>Annuler</button>
            <button type="submit" class="btn" id="studentSubmitBtn">Enregistrer</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(overlay);

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('[data-student-modal-close]')) {
        event.preventDefault();
        closeStudentForm(true);
      }
    });
    try { window.__educPushModalState?.(); } catch(_){}

    const form = overlay.querySelector('#studentForm');
    form.addEventListener('submit', saveStudentFromForm);
    if (isCM2Level) setupStudentPhotoField(overlay);

    const ageInput = overlay.querySelector('#stuAge');
    const dobInput = overlay.querySelector('#stuDob');
    const approxEl = overlay.querySelector('#stuDobApprox');
    const handicapToggle = overlay.querySelector('#stuHandicap');
    const handicapGroup = overlay.querySelector('#handicapTypeGroup');
    const examYear = new Date().getFullYear();

    const computeAgeFromDob = (dob) => {
      if (!dob) return '';
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
      if (!match) return '';
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const now = new Date();
      let age = now.getFullYear() - year;
      if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age -= 1;
      return age >= 0 ? age : '';
    };

    if (dobInput) {
      dobInput.addEventListener('change', () => {
        const age = computeAgeFromDob(dobInput.value);
        if (ageInput && age !== '') ageInput.value = age;
        if (approxEl) approxEl.style.display = 'none';
      });
    }
    if (ageInput) {
      ageInput.addEventListener('input', () => {
        const value = parseInt(ageInput.value, 10);
        if (!Number.isFinite(value) || value < 0) return;
        if (dobInput) {
          dobInput.value = `${examYear - value}-01-01`;
          if (approxEl) approxEl.style.display = 'inline';
        }
      });
    }
    const handicapTypeSelect = overlay.querySelector('#stuHandicapType');
    if (handicapToggle && handicapGroup) {
      const syncHandicapUI = () => {
        const on = handicapToggle.checked;
        handicapGroup.style.display = on ? 'flex' : 'none';
        if (handicapTypeSelect) {
          handicapTypeSelect.required = on;
          if (!on) handicapTypeSelect.value = '';
        }
      };
      handicapToggle.addEventListener('change', syncHandicapUI);
      syncHandicapUI();
    }

    overlay.querySelector('#stuNom')?.focus();
  }

  async function saveStudentFromForm(e) {
    e.preventDefault();
    if (blockLockedYear('un élève')) return;
    const overlay = document.getElementById('studentModalOverlay');
    if (!overlay) return;
    const query = (selector) => overlay.querySelector(selector);
    const submit = query('#studentSubmitBtn');

    const nom = (query('#stuNom')?.value || '').trim();
    const prenom = (query('#stuPrenom')?.value || '').trim();
    if (!nom || !prenom) {
      alert('Le nom et le prénom sont requis.');
      return;
    }

    const cls = await ensureClassForCurrentUser();
    if (!cls) {
      alert("Veuillez d'abord sélectionner votre école et créer/choisir votre classe avant d'ajouter vos élèves.");
      return;
    }
    const isExamLevel = isExamClass(cls);
    const isCM2Level = String(cls.level || cls.niveau || cls.name || '').toUpperCase().includes('CM2');

    const gender = query('#stuGender')?.value || 'M';
    const abandon = !!query('#stuAbandon')?.checked;
    const deces = !!query('#stuDeces')?.checked;
    const status = deces
      ? (query('#stuStatus')?.value === 'Redoublant' ? 'Redoublant' : 'Nouveau')
      : (abandon
        ? 'A'
        : (query('#stuStatus')?.value === 'Redoublant' ? 'Redoublant' : 'Nouveau'));
    const isEdf = !!query('#stuEdi')?.checked;
    const handicapChecked = !!query('#stuHandicap')?.checked;
    const handicapType = handicapChecked ? (query('#stuHandicapType')?.value || '').trim().toUpperCase() : '';
    if (handicapChecked && !['DV', 'M', 'L', 'E'].includes(handicapType)) {
      alert('Veuillez sélectionner le type de handicap (DV, M, L ou E).');
      return;
    }
    const handicap = handicapType;

    const values = {
      nom,
      prenom,
      full_name: `${nom} ${prenom}`,
      sexe: gender,
      gender,
      statut: status,
      status,
      is_edf: isEdf,
      edi: isEdf,
      is_handicap: handicapChecked,
      handicap,
      type_handicap: handicapType,
      deces
    };

    if (isExamLevel) {
      const ageRaw = query('#stuAge')?.value;
      let age = ageRaw === '' || ageRaw == null ? null : normalizeStudentAge(ageRaw);
      let dateNaissance = (query('#stuDob')?.value || '').trim();

      if (age == null && dateNaissance) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateNaissance);
        if (match) {
          const year = Number(match[1]);
          const month = Number(match[2]);
          const day = Number(match[3]);
          const now = new Date();
          let computed = now.getFullYear() - year;
          if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) computed -= 1;
          if (computed >= 0) age = computed;
        }
      }
      if (age != null && !dateNaissance) {
        dateNaissance = `${new Date().getFullYear() - age}-01-01`;
      }
      if (age != null) values.age = age;
      if (dateNaissance) values.date_naissance = dateNaissance;

      if (isCM2Level) {
        values.lieu_naissance = (query('#stuLieuNaissance')?.value || '').trim() || null;
        values.pere = (query('#stuPere')?.value || '').trim() || null;
        values.mere = (query('#stuMere')?.value || '').trim() || null;
        values.matricule = (query('#stuMatricule')?.value || '').trim() || null;
        values.option_cep = (query('#stuOptionCep')?.value || '').trim() || null;
        values.photo_url = (query('#stuPhotoUrl')?.value || '').trim() || null;
        values.numero_pv = (query('#stuNumeroPv')?.value || '').trim() || null;
        values.personne_prevenir_nom = (query('#stuPrevenirNom')?.value || '').trim() || null;
        values.personne_prevenir_tel = (query('#stuPrevenirTel')?.value || '').trim() || null;
        values.contact_urgence = values.personne_prevenir_nom && values.personne_prevenir_tel
          ? `${values.personne_prevenir_nom} — ${values.personne_prevenir_tel}`
          : (values.personne_prevenir_nom || values.personne_prevenir_tel || null);
      }
    }

    if (submit) {
      submit.disabled = true;
      submit.textContent = 'Enregistrement…';
    }

    const isEdit = !!editingId;
    try {
      // Inscription standardisée en CM2 : pas de blocage par la photo ni l'état civil complet.
      // La complétion obligatoire se fait via le bouton « 🪪 Cartes scolaires ».

      const saved = await writeStudent(buildStudentPayload(values, cls), editingId);
      invalidateTable('students');
      invalidateTable('classes');

      const key = cacheKeys.students(cls.id);
      const current = (getCached(key) || currentStudents || []).map(normalizeStudentRow);
      const row = normalizeStudentRow(saved || { id: editingId || `temp-${Date.now()}`, ...buildStudentPayload(values, cls) });
      const next = sortStudents([
        ...current.filter(item => String(item.id) !== String(row.id)),
        row
      ]);
      setCached(key, next);
      currentStudents = next;

      await renderEleves();
      if (isEdit) {
        closeStudentForm(true);
        gradeToast('Élève modifié avec succès');
      } else {
        const form = overlay.querySelector('#studentForm');
        if (form) form.reset();
        const handicapGroup = overlay.querySelector('#handicapTypeGroup');
        if (handicapGroup) handicapGroup.style.display = 'none';
        const approx = overlay.querySelector('#stuDobApprox');
        if (approx) approx.style.display = 'none';
        overlay.querySelector('#stuNom')?.focus();
        gradeToast('Élève ajouté avec succès. Vous pouvez en ajouter un autre.');
      }
    } catch (error) {
      alert('Erreur Supabase : ' + (error?.message || String(error)));
    } finally {
      if (submit && submit.isConnected) {
        submit.disabled = false;
        submit.textContent = 'Enregistrer';
      }
    }
  }

  window.educcebOpenStudentForm = (student) => openStudentForm(student || null);

  function makeNoteRowId() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
    } catch (_) { /* navigateur ancien */ }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
      const random = (Math.random() * 16) | 0;
      const value = char === 'x' ? random : ((random & 0x3) | 0x8);
      return value.toString(16);
    });
  }

  /** Repli exceptionnel : ancien enregistrement ligne par ligne (schéma inconnu). */
  async function saveNotesRowByRow(entries, classeId, trimestre) {
    const savedRows = [];
    let firstError = null;
    for (const entry of entries) {
      const res = await saveNoteRow(entry.eleveId, entry.matiereId, trimestre, entry.note, entry.bareme, classeId);
      if (res && res.ok) savedRows.push(entry);
      else if (!firstError) firstError = (res && res.error) ? res.error : new Error('Échec de l’enregistrement');
    }
    return {
      ok: !firstError,
      saved: savedRows.length,
      failed: entries.length - savedRows.length,
      error: firstError,
      savedRows
    };
  }

  /**
   * Enregistre uniquement les notes modifiées (non vides) :
   * - lit les lignes existantes pour (trimestre/school_year) et les élèves
   *   de la classe ;
   * - fait un UPDATE explicite par `id` si la ligne existe ;
   * - sinon fait un INSERT avec toutes les colonnes requises ;
   * - retourne une erreur Supabase claire en cas d'échec.
   */
  async function saveNotesBatch(entries, options = {}) {
    if (blockLockedYear('les notes')) return { ok: false, saved: 0, failed: 0, error: new Error('Année scolaire verrouillée.') };
    const unique = new Map();
    (entries || []).forEach(entry => {
      if (!entry || !entry.eleveId || !entry.matiereId) return;
      unique.set(`${entry.eleveId}:${entry.matiereId}`, entry);
    });
    const list = Array.from(unique.values());
    const trimestre = options.trimestre != null ? options.trimestre : 1;
    const classeId = options.classeId != null ? options.classeId : (currentClass ? currentClass.id : null);
    if (!list.length) return { ok: true, saved: 0, failed: 0, error: null, savedRows: [] };
    const invalidEntry = list.find(entry => !gradeWithinScale(entry.note, entry.bareme));
    if (invalidEntry) {
      const maxScale = gradeMaxScale(invalidEntry.bareme);
      const error = new Error(`⛔ Saisie refusée : la note de ${invalidEntry.subjectName || 'Matière'} doit être comprise entre 0 et ${maxScale} !`);
      gradeToast(error.message, true);
      return { ok: false, saved: 0, failed: list.length, error, savedRows: [] };
    }

    const classRecord = currentClass || {};
    const classIdValue = classeId != null ? classeId : (classRecord.id != null ? classRecord.id : null);
    const schoolIdValue = classRecord.school_id != null
      ? classRecord.school_id
      : (classRecord.ecole_id != null
        ? classRecord.ecole_id
        : ((state.profile && (state.profile.school_id || state.profile.ecole_id)) || null));
    const schoolYearValue = classRecord.year || classRecord.annee_scolaire || state.activeSchoolYear || null;
    const studentIds = Array.from(new Set(list.map(entry => String(entry.eleveId)).filter(Boolean)));

    const detectedCols = await detectNotesCols();
    const cols = detectedCols || null;
    const has = (name) => !cols || cols.includes(name);
    const knownCol = (name) => Array.isArray(cols) && cols.includes(name);
    const termCol = knownCol('trimestre') ? 'trimestre' : (knownCol('trimester') ? 'trimester' : 'trimestre');
    const yearCol = knownCol('annee_scolaire') ? 'annee_scolaire' : (knownCol('school_year') ? 'school_year' : null);
    const eleveCol = (knownCol('student_id') && !knownCol('eleve_id')) ? 'student_id' : 'eleve_id';
    const matiereCol = (knownCol('subject_id') && !knownCol('matiere_id')) ? 'subject_id' : 'matiere_id';
    const noteCol = (knownCol('valeur') && !knownCol('note')) ? 'valeur' : 'note';
    const classCol = knownCol('classe_id') ? 'classe_id' : (knownCol('class_id') ? 'class_id' : null);

    // Lecture des lignes existantes pour (trimestre, année scolaire) + élèves
    // de la classe afin de décider UPDATE (id existant) ou INSERT.
    let existing = [];
    const readResult = await runWithRetry(supabase, () => {
      let query = supabase.from('notes').select('*').eq(termCol, trimestre);
      if (classIdValue && classCol) {
        const classCols = ['classe_id', 'class_id'].filter(name => knownCol(name));
        if (classCols.length === 2) query = query.or(`classe_id.eq.${classIdValue},class_id.eq.${classIdValue}`);
        else query = query.eq(classCol, classIdValue);
      } else if (studentIds.length && (knownCol('eleve_id') || knownCol('student_id'))) {
        const studentCol = knownCol('eleve_id') ? 'eleve_id' : 'student_id';
        query = query.in(studentCol, studentIds);
      }
      if (yearCol && schoolYearValue != null) query = query.eq(yearCol, schoolYearValue);
      return query;
    });
    if (readResult && readResult.error) {
      // Repli simple si le filtre année/classe n'existe pas dans ce schéma.
      const readFallback = await runWithRetry(supabase, () => supabase.from('notes').select('*').eq(termCol, trimestre));
      if (readFallback && readFallback.error) {
        return { ok: false, saved: 0, failed: list.length, error: readFallback.error, savedRows: [] };
      }
      existing = (readFallback && readFallback.data) || [];
    } else {
      existing = (readResult && readResult.data) || [];
    }

    const existingByKey = new Map();
    existing.forEach(row => {
      ['eleve_id', 'student_id'].forEach(studentCol => {
        ['matiere_id', 'subject_id'].forEach(subjectCol => {
          const studentId = row[studentCol];
          const subjectId = row[subjectCol];
          if (studentId == null || subjectId == null) return;
          const key = `${studentId}:${subjectId}`;
          if (!existingByKey.has(key)) existingByKey.set(key, row);
        });
      });
    });

    const currentUserId = String(
      (state.user && state.user.id)
      || actualProfile.id
      || (state.profile && state.profile.id)
      || ''
    ) || null;
    const now = new Date().toISOString();

    const buildPayload = (entry, includeId) => {
      const payload = {};
      const unknown = !Array.isArray(cols);
      if (includeId) payload.id = includeId;
      payload[termCol] = trimestre;
      if (knownCol('trimestre') && knownCol('trimester')) { payload.trimestre = trimestre; payload.trimester = trimestre; }
      payload[eleveCol] = entry.eleveId;
      payload[matiereCol] = entry.matiereId;
      payload[noteCol] = entry.note;
      // Alias écrits uniquement lorsqu'ils existent réellement : sur une table
      // encore vide (`cols` inconnu), on s'en tient aux colonnes principales
      // pour ne pas casser l'INSERT sur une colonne inexistante.
      if (knownCol('eleve_id')) payload.eleve_id = entry.eleveId;
      if (knownCol('student_id')) payload.student_id = entry.eleveId;
      if (knownCol('matiere_id')) payload.matiere_id = entry.matiereId;
      if (knownCol('subject_id')) payload.subject_id = entry.matiereId;
      if (knownCol('note')) payload.note = entry.note;
      if (knownCol('valeur')) payload.valeur = entry.note;
      if (knownCol('score')) payload.score = entry.note;
      if (classIdValue != null && knownCol('classe_id')) payload.classe_id = classIdValue;
      if (classIdValue != null && knownCol('class_id')) payload.class_id = classIdValue;
      if (schoolIdValue != null) {
        if (knownCol('ecole_id')) payload.ecole_id = schoolIdValue;
        if (knownCol('school_id')) payload.school_id = schoolIdValue;
      }
      if (schoolYearValue != null) {
        if (knownCol('annee_scolaire')) payload.annee_scolaire = schoolYearValue;
        if (knownCol('school_year')) payload.school_year = schoolYearValue;
      }
      if (!unknown) {
        if (knownCol('bareme') && entry.bareme != null) payload.bareme = entry.bareme;
        if (knownCol('updated_at')) payload.updated_at = now;
      } else if (entry.bareme != null) {
        // Schéma standard de `supabase_sync_final.sql`.
        payload.bareme = entry.bareme;
      }
      payload.recorded_by = currentUserId;
      if (currentUserId) {
        if (knownCol('teacher_id')) payload.teacher_id = currentUserId;
        if (knownCol('created_by')) payload.created_by = currentUserId;
      }
      // `matiere`/`matiere_nom` texte si le schéma les attend en complément de l'id.
      if (knownCol('matiere') && entry.subjectName) payload.matiere = entry.subjectName;
      if (knownCol('matiere_nom') && entry.subjectName) payload.matiere_nom = entry.subjectName;
      return payload;
    };

    const savedRows = [];
    let firstError = null;
    for (const entry of list) {
      const found = existingByKey.get(`${entry.eleveId}:${entry.matiereId}`);
      try {
        if (found && found.id) {
          // Ligne existante : UPDATE explicite par id.
          const updatePayload = buildPayload(entry);
          const result = await runWithRetry(supabase, () =>
            supabase.from('notes').update(updatePayload).eq('id', found.id).select('*').maybeSingle()
          );
          if (result && result.error) { firstError = firstError || result.error; continue; }
          savedRows.push({ ...(result && result.data ? result.data : updatePayload), ...entry });
        } else {
          // Nouvelle ligne : INSERT avec toutes les colonnes requises.
          const insertPayload = buildPayload(entry, makeNoteRowId());
          const result = await runWithRetry(supabase, () =>
            supabase.from('notes').insert(insertPayload).select('*').maybeSingle()
          );
          if (result && result.error) { firstError = firstError || result.error; continue; }
          const saved = (result && result.data) ? result.data : insertPayload;
          savedRows.push({ ...saved, ...entry });
          existingByKey.set(`${entry.eleveId}:${entry.matiereId}`, saved);
        }
      } catch (error) {
        firstError = firstError || error;
      }
    }

    // Aucun repli destructif : une erreur de schéma est remontée telle quelle
    // (elle est alertée avec `error.message`). On ne supprime jamais une note
    // existante pour la réinsérer.
    notesCols = cols || notesCols;
    notesNoteCol = noteCol;
    notesHasBareme = has('bareme');
    return {
      ok: !firstError,
      saved: savedRows.length,
      failed: list.length - savedRows.length,
      error: firstError,
      savedRows
    };
  }

  async function detectNotesCols() {
    if (notesCols) return notesCols;
    try {
      const { data } = await supabase.from('notes').select('*').limit(1);
      if (data && data[0]) notesCols = Object.keys(data[0]);
    } catch (e) { notesCols = null; }
    return notesCols;
  }

  async function saveNoteRow(eleveId, matiereId, trimestre, note, bareme, classeIdOverride) {
    if (blockLockedYear('les notes')) return { ok: false, error: new Error('Année scolaire verrouillée.') };
    if (!gradeWithinScale(note, bareme)) {
      const maxScale = gradeMaxScale(bareme);
      const error = new Error(`⛔ Saisie refusée : la note doit être comprise entre 0 et ${maxScale} !`);
      gradeToast(error.message, true);
      return { ok: false, error };
    }
    const classeId = classeIdOverride != null ? classeIdOverride : (currentClass ? currentClass.id : null);
    const cols = await detectNotesCols();
    const has = (name) => !cols || cols.includes(name);
    const eleveCol = (has('student_id') && !has('eleve_id')) ? 'student_id' : 'eleve_id';
    const matiereCol = (has('subject_id') && !has('matiere_id')) ? 'subject_id' : 'matiere_id';
    const noteCol = (has('valeur') && !has('note')) ? 'valeur' : 'note';

    // 1) Supprimer toute ligne existante (eleve/matiere/trimestre)
    try {
      const del = await supabase.from('notes').delete()
        .eq(eleveCol, eleveId)
        .eq(matiereCol, matiereId)
        .eq('trimestre', trimestre);
      if (del.error) {
        const m = (del.error.message || '').toLowerCase();
        if (m.includes('does not exist') && m.includes('notes')) return { ok: false, error: del.error };
      }
    } catch (e) { return { ok: false, error: e }; }

    const base = { trimestre };
    base[eleveCol] = eleveId;
    base[matiereCol] = matiereId;
    if (has('eleve_id') && has('student_id')) { base.eleve_id = eleveId; base.student_id = eleveId; }
    if (has('matiere_id') && has('subject_id')) { base.matiere_id = matiereId; base.subject_id = matiereId; }
    base[noteCol] = note;
    if (has('classe_id')) base.classe_id = classeId;
    const baseClass = currentClass || {};
    const schoolIdValue = baseClass.school_id != null
      ? baseClass.school_id
      : (baseClass.ecole_id != null
        ? baseClass.ecole_id
        : ((state.profile && (state.profile.school_id || state.profile.ecole_id)) || null));
    const schoolYearValue = baseClass.year || baseClass.annee_scolaire || state.activeSchoolYear || null;
    const knownCol = (name) => Array.isArray(cols) && cols.includes(name);
    if (classeId != null && knownCol('class_id')) base.class_id = classeId;
    if (schoolIdValue != null) {
      if (knownCol('ecole_id')) base.ecole_id = schoolIdValue;
      if (knownCol('school_id')) base.school_id = schoolIdValue;
    }
    if (knownCol('trimester')) base.trimester = trimestre;
    if (schoolYearValue != null) {
      if (knownCol('annee_scolaire')) base.annee_scolaire = schoolYearValue;
      if (knownCol('school_year')) base.school_year = schoolYearValue;
    }
    if (has('bareme') && bareme != null) base.bareme = bareme;
    const currentUserId = String(
      (state.user && state.user.id)
      || actualProfile.id
      || (state.profile && state.profile.id)
      || ''
    ) || null;
    base.recorded_by = currentUserId;
    if (currentUserId) {
      if (cols && cols.includes('teacher_id')) base.teacher_id = currentUserId;
      if (cols && cols.includes('created_by')) base.created_by = currentUserId;
    }

    // 2) Schéma connu -> insert direct, sinon update de la ligne existante
    if (cols) {
      try {
        const { error } = await supabase.from('notes').insert(base);
        if (!error) {
          notesNoteCol = noteCol;
          notesHasBareme = has('bareme');
          return { ok: true };
        }
        const { error: upErr } = await supabase.from('notes')
          .update({ ...base, updated_at: new Date().toISOString() })
          .eq(eleveCol, eleveId)
          .eq(matiereCol, matiereId)
          .eq('trimestre', trimestre);
        if (!upErr) {
          notesNoteCol = noteCol;
          notesHasBareme = has('bareme');
          return { ok: true };
        }
        return { ok: false, error: upErr || error };
      } catch (e) {
        return { ok: false, error: e };
      }
    }

    // 3) Schéma inconnu (table vide) : essayer des variantes
    const variants = [];
    for (const eleve of ['eleve_id', 'student_id']) {
      for (const mat of ['matiere_id', 'subject_id']) {
        for (const nc of ['note', 'valeur']) {
          const v = { trimestre, classe_id: classeId };
          v[eleve] = eleveId; v[mat] = matiereId; v[nc] = note;
          v.recorded_by = currentUserId;
          variants.push(v);
          if (bareme != null) variants.push({ ...v, bareme });
        }
      }
    }
    let lastErr = null;
    for (const v of variants) {
      try {
        const { error } = await supabase.from('notes').insert(v);
        if (!error) { notesCols = Object.keys(v); notesNoteCol = v.note !== undefined ? 'note' : 'valeur'; notesHasBareme = v.bareme !== undefined; return { ok: true }; }
        lastErr = error;
      } catch (e) { lastErr = e; }
    }
    return { ok: false, error: lastErr };
  }

  async function exportStudentsCSV() {
    const cls = await getMyClass();
    if (!cls) { alert('Aucune classe assignée.'); return; }
    const students = await loadAllClassStudents(cls);
    const rows = [['N°', 'Nom et prénoms', 'Sexe', 'Statut']];
    sortStudents(students || []).forEach((s, i) => rows.push([i + 1, studentFullName(s), s.gender, studentStatusLabel(s)]));
    downloadCSV(`eleves_${cls.name || 'classe'}.csv`, rows);
  }

  async function exportGradesCSV() {
    const cls = await getMyClass();
    if (!cls) { alert('Aucune classe assignée.'); return; }
    const subjects = await getSubjectsForClass(cls);
    const students = await loadAllClassStudents(cls);
    const notes = await loadClassNotesRows(cls.id, students);
    const map = {};
    (notes || []).forEach(n => {
      const rawTerm = n.trimestre != null ? n.trimestre : (n.trimester != null ? n.trimester : n.term);
      if (parseInt(rawTerm, 10) !== 1) return;
      const value = n.note != null ? n.note : (n.valeur != null ? n.valeur : n.score);
      ['eleve_id', 'student_id'].forEach(studentCol => {
        ['matiere_id', 'subject_id'].forEach(subjectCol => {
          if (n[studentCol] == null || n[subjectCol] == null) return;
          map[`${String(n[studentCol])}:${String(n[subjectCol])}`] = value;
        });
      });
    });

    const header = ['N°', 'Élève', 'Sexe', 'Statut', ...subjects.map(s => s.name)];
    const rows = [header];
    sortStudents(students || []).forEach((s, i) => {
      const cells = [i + 1, studentFullName(s), s.gender, studentStatusLabel(s)];
      subjects.forEach(sub => {
        const v = map[`${s.id}:${sub.id}`];
        cells.push(v !== undefined && v !== null ? String(v) : '');
      });
      rows.push(cells);
    });
    downloadCSV(`notes_${cls.name || 'classe'}_T1.csv`, rows);
  }

  function downloadCSV(filename, rows) {
    const csv = rows.map(r => r.map(c => {
      const str = String(c == null ? '' : c);
      return /[",\n;]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
    }).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ----- Délégation d'événements -----

  async function handleDailyVisa(action, dateStr) {
    if (!currentClass || !dateStr) return;
    const mois = moisFromDate(dateStr);
    const stampDate = formatVisaStampDate();
    const isDir = action === 'visa-jour-directeur';
    const roleKey = isDir ? 'directeur' : 'encadreur';
    const profile = actualProfile;
    const entry = { date: stampDate, nom: profile.full_name || '', signatureUrl: signatureUrlForProfile(profile) };
    const { data: existing } = await supabase.from('registre_configs').select('*').eq('classe_id', currentClass.id).eq('mois', mois).limit(1);
    const row = (existing && existing[0]) || {};
    const visas = (row.visas_journaliers && typeof row.visas_journaliers === 'object') ? { ...row.visas_journaliers } : {};
    visas[dateStr] = { ...(visas[dateStr] || {}), [roleKey]: entry };
    if (row.id) await supabase.from('registre_configs').update({ visas_journaliers: visas }).eq('id', row.id);
    else await supabase.from('registre_configs').insert({ classe_id: currentClass.id, mois, visas_journaliers: visas });
    invalidateTable('registre_configs');
    await renderAppelJournalier(currentClass);
  }

  viewContainer.addEventListener('click', async (e) => {
    const dailyVisaBtn = e.target.closest('[data-action="visa-jour-directeur"],[data-action="visa-jour-encadreur"]');
    if (dailyVisaBtn) {
      dailyVisaBtn.disabled = true;
      try { await handleDailyVisa(dailyVisaBtn.dataset.action, dailyVisaBtn.dataset.date); } catch (err) { alert(err?.message || err); }
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'delete-student') deleteStudent(btn.dataset.id);
    else if (action === 'add-student') openStudentForm(null);
    else if (action === 'cartes-scolaires') openCartesScolairesView();
    else if (action === 'create-class') createClass();
    else if (action === 'choose-class') chooseExistingClass();
    else if (action === 'edit-matiere') editMatiere(btn);
    else if (action === 'delete-matiere') deleteMatiere(btn.dataset.id);
    else if (action === 'move-matiere-up') moveMatiere(btn, -1);
    else if (action === 'move-matiere-down') moveMatiere(btn, 1);
    else if (action === 'go-matieres') renderSubView('matieres');
    else if (action === 'save-all-notes') saveAllNotes();
    else if (action === 'save-student-next') saveStudentCardAndNext();
    else if (action === 'student-card-prev') moveStudentCard(-1);
    else if (action === 'student-card-next') moveStudentCard(1);
    else if (action === 'dictate-notes') { if (dictation.active) stopDictation(); else startDictation(); }
    else if (action === 'preview-notes') {
      const doc = await buildCahierNotesDocument();
      if (doc) openPreview({
        title: `Cahier des notes — ${formatClassName(doc.cls)} — ${doc.termLabel}`,
        html: renderCahierNotesHTML(doc),
        pdfFilename: `cahier_notes_${formatClassName(doc.cls)}_T${doc.term}.pdf`.replace(/\s+/g, '_'),
        onCSV: () => exportCahierNotesXLSX(doc)
      });
    }
    else if (action === 'preview-notes-ranked') {
      const doc = await buildCahierNotesDocument();
      if (doc) openPreview({
        title: `Cahier des notes classé — ${formatClassName(doc.cls)} — ${doc.termLabel}`,
        html: renderCahierNotesHTML(doc, { ranked: true }),
        pdfFilename: `cahier_notes_classe_${formatClassName(doc.cls)}_T${doc.term}.pdf`.replace(/\s+/g, '_'),
        onCSV: () => exportCahierNotesXLSX(doc, { ranked: true })
      });
    }
    else if (action === 'export-notes-xlsx') exportCahierNotesXLSX();
    else if (action === 'pdf-appel') {
      const card = btn.closest('.card');
      if (!card) return;
      const clone = card.cloneNode(true);
      // Les cases P/A sont des boutons interactifs : on les convertit en texte
      // pour que le PDF conserve les présences de la journée.
      clone.querySelectorAll('button').forEach(node => {
        const span = document.createElement('span');
        span.className = node.className;
        span.textContent = node.textContent.trim();
        const style = node.getAttribute('style');
        if (style) span.setAttribute('style', style);
        node.replaceWith(span);
      });
      clone.querySelectorAll('.no-print').forEach(node => node.remove());
      exportPDF(clone, 'registre_appel_journalier.pdf', { orientation: 'portrait', format: 'a4', margin: 8 });
    }
    else if (action === 'preview-appel') {
      const card = btn.closest('.card');
      if (!card) return;
      const clone = card.cloneNode(true);
      clone.querySelectorAll('button').forEach(node => {
        const span = document.createElement('span');
        span.className = node.className;
        span.textContent = node.textContent.trim();
        const style = node.getAttribute('style');
        if (style) span.setAttribute('style', style);
        node.replaceWith(span);
      });
      clone.querySelectorAll('.no-print').forEach(node => node.remove());
      openPreview({ title: 'Appel du jour', html: clone.outerHTML, onPrint: () => window.print(), pdfFilename: 'registre_appel_journalier.pdf' });
    }
    else if (action === 'fin-annee-tab') {
      finAnneeTab = btn.dataset.tab || 'liste';
      syncFinAnneeRowsFromUI();
      renderProposition();
    }
    else if (action === 'toggle-redoubler') startRedoublerMode();
    else if (action === 'cancel-redoubler') cancelRedoublerMode();
    else if (action === 'validate-redoubler') await validateRedoublerDecision();
    else if (action === 'fin-annee-stats-preview') {
      syncFinAnneeRowsFromUI();
      const sheet = viewContainer.querySelector('#finAnneeStatsSheetWrap');
      if (sheet && currentClass) openPreview({
        title: "Tableau Statistique de Fin d'Année",
        html: sheet.innerHTML,
        onPrint: () => window.print(),
        onCSV: () => exportFinAnneeStatsXLSX({ rows: currentPropRows, schoolName: currentPropSchoolName, className: classLabel(currentClass), schoolYear: currentClass.year || state.activeSchoolYear || '' })
      });
    }
    else if (action === 'fin-annee-stats-excel') {
      syncFinAnneeRowsFromUI();
      if (!currentClass) return;
      exportFinAnneeStatsXLSX({
        rows: currentPropRows,
        schoolName: currentPropSchoolName,
        className: classLabel(currentClass),
        schoolYear: currentClass.year || state.activeSchoolYear || ''
      });
    }
    else if (action === 'preview-annuel') {
      if (currentClass) openPreview({ title: 'Moyenne annuelle', html: annualSheetsHTML(currentAnnualRows, currentClass), onCSV: exportAnnuelCSV, pdfFilename: `moyenne_annuelle_${classLabel(currentClass)}.pdf` });
    }
    else if (action === 'pdf-annuel') {
      const sheet = viewContainer.querySelector('#annuelSheet');
      if (sheet) exportPDF(sheet, `moyenne_annuelle_${classLabel(currentClass)}.pdf`, { orientation: 'landscape', format: 'a4', margin: 8 });
    }
    else if (action === 'csv-annuel') exportAnnuelCSV();
    else if (action === 'annual-bulletins-pdf') exportAllAnnualBulletinsPDF(btn);
    else if (action === 'preview-annual-bulletins') {
      const sheets = viewContainer.querySelector('#annualBulletinSheets');
      if (sheets) openPreview({
        title: 'Bulletins Annuels',
        html: sheets.innerHTML,
        onPrint: () => window.print(),
        onCSV: exportAnnualBulletinsCSV,
        pdfFilename: 'bulletins_annuels.pdf'
      });
    }
    else if (action === 'csv-annual-bulletins') exportAnnualBulletinsCSV();
    else if (action === 'preview-prop') {
      syncFinAnneeRowsFromUI();
      renderPropClosingHTML(true);
      if (currentClass) openPreview({ title: 'Aperçu de la liste nominative', html: propSheetsHTML(currentPropRows, currentClass, false), onCSV: exportPropCSV, pdfFilename: `proposition_fin_annee_${classLabel(currentClass)}.pdf`.replace(/\s+/g, '_') });
    }
    else if (action === 'pdf-prop') {
      syncFinAnneeRowsFromUI();
      const sheet = viewContainer.querySelector('#propSheet');
      if (sheet && currentClass) exportPDF(sheet, `proposition_fin_annee_${classLabel(currentClass)}.pdf`.replace(/\s+/g, '_'), { orientation: 'landscape', format: 'a4', margin: 8 });
    }
    else if (action === 'csv-prop') exportPropCSV();
    else if (action === 'preview-synth') {
      const sheet = viewContainer.querySelector('#syntheseSheet');
      if (sheet && currentSynthese) {
        const previewSheet = sheet.cloneNode(true);
        previewSheet.querySelectorAll('.no-print, button').forEach(node => node.remove());
        openPreview({
          title: 'Fiche Synthèse Trimestrielle',
          html: previewSheet.innerHTML,
          onExportPDF: exportSynthesePDF,
          onCSV: exportSynthCSV,
          pdfFilename: 'fiche_synthese_trimestrielle.pdf'
        });
      }
    }
    else if (action === 'csv-synth') exportSynthCSV();
    else if (action === 'reg-mode') { registreMode = btn.dataset.mode; renderSubView('registre'); }
    else if (action === 'select-day') { selectedDate = btn.dataset.date; renderAppelJournalier(); }
    else if (action === 'pa-toggle') {
      togglePendingAttendance(btn);
    }
    else if (action === 'validate-day') validateDay();
    else if (action === 'cloture-mois') clotureMois();
    else if (action === 'preview-reg') {
      const sheet = viewContainer.querySelector('#ficheSheet');
      if (sheet) openPreview({ title: "Fiche d'Arrêt Mensuel — " + (currentFicheData ? currentFicheData.monthName : ''), html: sheet.innerHTML, onCSV: exportRegistreCSV, pdfFilename: `fiche_arret_mensuel_${currentFicheData ? currentFicheData.monthName : ''}.pdf`.replace(/\s+/g, '_') });
    }
    else if (action === 'pdf-reg') {
      const sheet = viewContainer.querySelector('#ficheSheet');
      if (sheet) exportPDF(sheet, `fiche_arret_mensuel_${currentFicheData ? currentFicheData.monthName : ''}.pdf`.replace(/\s+/g, '_'), { orientation: 'portrait', format: 'a4', margin: 8 });
    }
    else if (action === 'preview-closed-months') {
      const summary = viewContainer.querySelector('#closedMonthsSummary')?.closest('.monthly-register-sheet');
      if (summary) openPreview({ title: 'Synthèse des Mois Arrêtés', html: summary.outerHTML, onPrint: () => window.print(), onCSV: exportClosedMonthsCSV });
    }
    else if (action === 'csv-closed-months') exportClosedMonthsCSV();
    else if (action === 'csv-reg') exportRegistreCSV();
    else if (action === 'edit-student') {
      const stu = currentStudents.find(s => s.id === btn.dataset.id);
      if (stu) openStudentForm(stu);
    }
    else if (action === 'cancel-student') renderSubView('eleves');
    else if (action === 'eval-save-notes') saveEvalNotes();
    else if (action === 'eval-cahier-preview') openEvalCahier(false);
    else if (action === 'eval-cahier-excel') openEvalCahier(true);
    else if (action === 'eval-cahier-ranked') openEvalCahier(false, true);
    else if (action === 'eval-bulletins-preview') openEvalBulletins();
    else if (action === 'exam-tab') { examSportTab = btn.dataset.tab || 'notes'; renderExamBlanc(); }
    else if (action === 'exam-save-notes') saveExamNotes();
    else if (action === 'exam-synthese-preview') openExamBlancPreview();
    else if (action === 'exam-synthese-pdf') handleExamSyntheseExport('pdf');
    else if (action === 'exam-synthese-xlsx') handleExamSyntheseExport('xlsx');
    else if (action === 'exam-synthese-csv') exportExamSyntheseCSV();
    else if (action === 'exam-sport-save') saveExamSport();
    else if (action === 'exam-sport-print' || action === 'exam-sport-preview') openExamSportPreview();
    else if (action === 'exam-sport-csv') exportExamSportCSV();
    else if (action === 'export-students') exportStudentsCSV();
    else if (action === 'export-grades') exportGradesCSV();
  });

  viewContainer.addEventListener('input', (e) => {
    const input = e.target;
    if (!input.matches('.grade-input, .eval-grade-input, .exam-grade-input')) return;
    if (input.matches('.exam-grade-input') && examSession && examSubjectId) {
      writeExamDraft(examSession.id, examSubjectId);
      recomputeExamAverages();
      refreshExamDirtyState();
      return;
    }
    // Une saisie invalide est vidée : il faut recalculer. Une valeur valide
    // sera prise en compte au `change`, ce qui évite un recalcul à chaque frappe.
    const valid = validateGradeInput(input);
    if (input.classList.contains('grade-input')) {
      markNotesInputEdited(input);
      if (!valid) recomputeAverages();
      persistNotesDraftFromInput(input);
      refreshNotesDirtyState();
      refreshNotesProgress();
    } else if (input.classList.contains('eval-grade-input')) {
      markEvalInputEdited(input);
      if (!valid) recomputeEvalAverages();
      refreshEvalDirtyState();
      if (input.classList.contains('student-subject-input')) {
        updateEvalCardSummary();
        updateEvalCardProgress();
      }
    } else {
      if (!valid) recomputeExamAverages();
      refreshExamDirtyState();
    }
  });

  viewContainer.addEventListener('focusin', (e) => {
    const input = e.target;
    if (input.matches('.grade-input, .eval-grade-input, .exam-grade-input') && input.dataset.gradeRejected === '1') {
      delete input.dataset.gradeRejected;
      input.style.border = '';
    }
    // Saisie type Excel : la valeur existante est sélectionnée dès l'arrivée
    // dans la case, donc taper une nouvelle note la remplace directement.
    if (input.matches('.grade-input')) {
      try { input.select(); } catch (_) { /* champ sans sélection */ }
    }
  });

  /* ------------------------------------------------------------------
   * Navigation clavier type Excel dans la grille de notes (ordinateur).
   * - Tab / Shift+Tab : matière suivante / précédente du même élève, puis
   *   première matière de l'élève suivant en fin de ligne (ordre naturel).
   * - Entrée, flèche bas, flèche haut : même matière, élève suivant /
   *   précédent.
   * - Flèche droite / gauche : matière voisine quand le curseur est au bord.
   * ------------------------------------------------------------------ */
  function isVisibleGradeInput(input) {
    if (!input || input.disabled) return false;
    const row = input.closest('tr');
    if (row && row.style.display === 'none') return false;
    return input.offsetParent !== null;
  }

  function gradeCellKey(input) {
    return `${input.dataset.student || ''}::${input.dataset.subject || ''}`;
  }

  /** Cases uniques (élève + matière), dans l'ordre de lecture de l'écran. */
  function orderedGradeCells() {
    const seen = new Set();
    const cells = [];
    viewContainer.querySelectorAll('.grade-input').forEach(input => {
      if (!isVisibleGradeInput(input)) return;
      const key = gradeCellKey(input);
      if (seen.has(key)) return;
      seen.add(key);
      cells.push(input);
    });
    return cells;
  }

  function focusGradeInput(input) {
    if (!input) return;
    try { input.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) { /* navigateur ancien */ }
    input.focus({ preventScroll: true });
    try { input.select(); } catch (_) { /* champ sans sélection */ }
  }

  function moveGradeFocusVertical(input, step) {
    const body = input.closest('tbody');
    const currentRow = input.closest('tr');
    if (!body || !currentRow) return false;
    const subject = input.dataset.subject || '';
    const rows = Array.from(body.querySelectorAll('tr')).filter(row => {
      if (row.style.display === 'none') return false;
      const cell = row.querySelector('.grade-input');
      return !!cell && isVisibleGradeInput(cell);
    });
    const index = rows.indexOf(currentRow);
    if (index === -1) return false;
    const targetRow = rows[index + step];
    if (!targetRow) return false;
    const target = Array.from(targetRow.querySelectorAll('.grade-input'))
      .find(cell => cell.dataset.subject === subject && isVisibleGradeInput(cell));
    if (!target) return false;
    focusGradeInput(target);
    return true;
  }

  function moveGradeFocusHorizontal(input, step) {
    const row = input.closest('tr');
    if (!row) return false;
    const cells = Array.from(row.querySelectorAll('.grade-input')).filter(isVisibleGradeInput);
    const index = cells.indexOf(input);
    if (index === -1) return false;
    const target = cells[index + step];
    if (!target) return false;
    focusGradeInput(target);
    return true;
  }

  /** Vrai quand le curseur est au bord du texte (ou champ sans curseur). */
  function caretAtEdge(input, edge) {
    try {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      if (start == null || end == null) return true;
      if (start !== end) return false;
      const length = String(input.value == null ? '' : input.value).length;
      return edge === 'end' ? end === length : start === 0;
    } catch (_) {
      return true;
    }
  }

  viewContainer.addEventListener('keydown', (e) => {
    const input = e.target;
    if (!input || !input.matches || !input.matches('.grade-input, .eval-grade-input')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Carte « Saisie par élève » de l'évaluation : Entrée passe à la matière
    // suivante du même élève, puis enregistre et va à l'élève suivant.
    if (input.matches('.eval-grade-input.student-subject-input')) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const cards = Array.from(viewContainer.querySelectorAll('#evalStudentPanel .student-subject-input'));
        const next = cards[cards.indexOf(input) + 1];
        if (next) focusGradeInput(next);
        else saveEvalCardAndNext();
      }
      return;
    }
    // Carte « Saisie par élève » : Entrée / « Next » passe à la matière
    // suivante du même élève, puis enregistre et va à l'élève suivant.
    if (input.matches('.student-subject-input')) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const cards = Array.from(viewContainer.querySelectorAll('.student-subject-input'));
        const next = cards[cards.indexOf(input) + 1];
        if (next) focusGradeInput(next);
        else saveStudentCardAndNext();
      }
      return;
    }
    if (e.key === 'Tab') {
      const cells = orderedGradeCells();
      const key = gradeCellKey(input);
      const index = cells.findIndex(cell => gradeCellKey(cell) === key);
      if (index === -1) return;
      const target = cells[index + (e.shiftKey ? -1 : 1)];
      if (!target) return;
      e.preventDefault();
      focusGradeInput(target);
      return;
    }
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      if (moveGradeFocusVertical(input, 1)) e.preventDefault();
      return;
    }
    if (e.key === 'ArrowUp') {
      if (moveGradeFocusVertical(input, -1)) e.preventDefault();
      return;
    }
    if (e.key === 'ArrowRight') {
      if (caretAtEdge(input, 'end') && moveGradeFocusHorizontal(input, 1)) e.preventDefault();
      return;
    }
    if (e.key === 'ArrowLeft') {
      if (caretAtEdge(input, 'start') && moveGradeFocusHorizontal(input, -1)) e.preventDefault();
    }
  });

  viewContainer.addEventListener('click', (e) => {
    const modeButton = e.target.closest && e.target.closest('[data-notes-mode]');
    if (modeButton) setNotesMode(modeButton.dataset.notesMode);
  });

  viewContainer.addEventListener('input', (e) => {
    const input = e.target;
    if (!input || !input.matches || !input.matches('.student-subject-input')) return;
    updateStudentCardSummary();
    updateStudentCardProgress();
  });

  viewContainer.addEventListener('change', (e) => {
    const select = e.target;
    if (!select || !select.matches || !select.matches('[data-student-jump]')) return;
    syncStudentCardToCopies();
    renderStudentCard(parseInt(select.value, 10) || 0);
  });

  viewContainer.addEventListener('change', (e) => {
    const input = e.target;
    if (input.matches('.grade-input, .eval-grade-input, .exam-grade-input')) {
      if (input.dataset.gradeRejected === '1' || !validateGradeInput(input)) {
        if (input.classList.contains('grade-input')) {
          markNotesInputEdited(input);
          recomputeAverages();
          persistNotesDraftFromInput(input);
          refreshNotesDirtyState();
        } else if (input.classList.contains('eval-grade-input')) {
          markEvalInputEdited(input);
          recomputeEvalAverages();
          refreshEvalDirtyState();
        } else {
          recomputeExamAverages();
          refreshExamDirtyState();
        }
        return;
      }
    }
    if (e.target.classList.contains('fin-annee-decision') || e.target.classList.contains('fin-annee-flag')) {
      syncFinAnneeRowsFromUI();
      const statsWrap = viewContainer.querySelector('#finAnneeStatsSheetWrap');
      if (statsWrap && currentClass) {
        statsWrap.innerHTML = renderFinAnneeClosingSheetHTML({
          rows: currentPropRows,
          ...currentPropClosingContext,
          idPrefix: 'titFinAnnee',
          pageBreakBefore: false
        });
        renderPropClosingHTML(true);
      }
      return;
    }
    if (e.target.classList.contains('eval-grade-input')) {
      markEvalInputEdited(e.target);
      recomputeEvalAverages();
      refreshEvalDirtyState();
      return;
    }
    if (e.target.id === 'evalClassSelect') {
      onEvalClassChange(e.target.value);
      return;
    }
    if (e.target.id === 'evalSubjectSelect') {
      evalSubjectId = e.target.value || null;
      renderEvalPanel();
      return;
    }
    if (e.target.id === 'evalTermSelect') {
      evalTerm = parseInt(e.target.value, 10) || 1;
      setHeaderTerm(evalTerm);
      applyTermTheme(evalTerm);
      renderEvalPanel();
      return;
    }
    if (e.target.classList.contains('exam-grade-input')) {
      recomputeExamAverages();
      refreshExamDirtyState();
      return;
    }
    if (e.target.classList.contains('sport-input')) {
      onSportInputChange(e.target);
      return;
    }
    if (e.target.classList.contains('grade-input')) {
      const studentId = e.target.dataset.student;
      const subjectId = e.target.dataset.subject;
      viewContainer.querySelectorAll(`.grade-input[data-student="${studentId}"][data-subject="${subjectId}"]`).forEach(inp => {
        if (inp !== e.target) inp.value = e.target.value;
      });
      markNotesInputEdited(e.target);
      recomputeAverages();
      persistNotesDraftFromInput(e.target);
      refreshNotesDirtyState();
      refreshNotesProgress();
    } else if (e.target.id === 'stuHandicap') {
      const grp = viewContainer.querySelector('#handicapTypeGroup');
      if (grp) grp.style.display = e.target.checked ? 'flex' : 'none';
    }
  });

  // Boutons « Partager le PDF » et pastilles de progression (téléphone).
  container.addEventListener('click', (event) => {
    const shareBtn = event.target.closest && event.target.closest('[data-action="share-pdf"]');
    if (shareBtn) { shareVisiblePDF(shareBtn); return; }
    const chip = event.target.closest && event.target.closest('[data-action="grade-progress-chip"]');
    if (chip) onGradeChipClick(chip);
  });

  renderSubView('maclasse').then(() => {
    // Depuis le bouton « Ajouter un élève » du Directeur : ouvrir directement
    // le formulaire d'inscription d'un nouvel élève / élève transféré.
    try {
      if (sessionStorage.getItem('educceb_open_student_form') === '1') {
        sessionStorage.removeItem('educceb_open_student_form');
        openStudentForm(null);
      }
    } catch (_) { /* stockage indisponible */ }
  });
}
