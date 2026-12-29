/**
 * Widget partagé « Noter un examen blanc » (saisie simultanée multi-agents).
 *
 * Utilisé par Titulaire (liste des examens de l'école), Encadreur et
 * Responsable des Examens. Chaque agent ne sauvegarde QUE les cellules
 * qu'il a modifiées ; les notes saisies entre-temps par ses collègues sur
 * d'autres matières (ou d'autres élèves) sont fusionnées automatiquement.
 */

import { esc, formatClassName } from './format.js';
import { sortStudents } from './students.js';
import {
  computeExamRows, rangLabel, renderExamEntryTable, renderExamSyntheseHTML,
  examSessionLabel, examLevelLabel, examNumberFromExam, examBilanTitle
} from './examens-blancs.js';
import {
  normalizeExamSubjects, sportSubjectFor, loadSportRecords, computeSportRows, sportExamNotes
} from './examens-blancs-sport.js';
import { gradeSnapshotKey, gradeValueToken, updateSaveNotesBadge, NO_PENDING_GRADES_MESSAGE } from './gradeDirty.js';
import { canWrite } from './permissions.js';
import { isSchoolYearLocked } from './school-year.js';
import {
  fetchExamNotesFresh, saveExamNotesAtomic
} from './atomic-notes.js';

export function renderSchoolExamNoterListHTML({ exams = [], classesById = {}, schoolsById = {}, schoolName = '', title = '📝 Examens blancs créés par le Directeur — cliquez sur « Noter »' } = {}) {
  return `
    <div class="card" style="margin-bottom:14px;border:1px solid #bfdbfe;background:linear-gradient(135deg,#f0fdf4 0%,#eff6ff 100%)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <h3 style="margin:0;color:#065f46;font-size:16px">${esc(title)}</h3>
        <span style="font-size:12px;color:#475569">Saisie simultanée : chaque agent enregistre uniquement ses cellules modifiées.</span>
      </div>
      ${exams.length
        ? `<div class="table-wrap"><table style="width:100%;background:#fff;border-radius:12px;overflow:hidden">
            <thead><tr style="background:#f8fafc"><th style="text-align:left">Examen blanc</th><th style="text-align:left">Classe</th><th style="text-align:left">École / Niveau</th><th style="text-align:right">Action</th></tr></thead>
            <tbody>
              ${exams.map(exam => {
                const cls = classesById[String(exam.class_id)] || null;
                const clsLabel = cls ? formatClassName(cls) : (exam.class_name || 'Classe');
                const sch = schoolsById[String(exam.school_id || cls?.school_id || '')];
                const schLabel = sch ? (sch.name || sch.ecole_nom || '') : schoolName;
                return `<tr>
                  <td><strong>${esc(examSessionLabel(exam))}</strong>${exam.year ? `<div style="font-size:12px;color:#64748b">${esc(exam.year)}</div>` : ''}</td>
                  <td>${esc(clsLabel)}</td>
                  <td><div>${esc(schLabel || '—')}</div><div style="font-size:12px;color:#64748b">${esc(examLevelLabel(exam.niveau))}</div></td>
                  <td style="text-align:right"><button type="button" class="btn" data-action="shared-exam-noter" data-exam-id="${esc(exam.id)}" data-class-id="${esc(exam.class_id || '')}">📝 Noter</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table></div>`
        : `<p style="margin:0;color:#475569;font-size:14px">Aucun examen blanc n'a encore été créé pour ce périmètre. Dès que le Directeur crée un examen blanc, il apparaît ici (cliquez sur « Actualiser » si besoin).</p>`}
    </div>`;
}

async function loadExamStudents(supabase, classId) {
  if (!classId) return [];
  let res = await supabase.from('students').select('*').eq('class_id', classId).order('full_name');
  if (res.error) res = await supabase.from('students').select('*').eq('classe_id', classId);
  return sortStudents(res.data || []);
}

async function loadExamSubjects(supabase, classId) {
  if (!classId) return [];
  const { data } = await supabase.from('matieres').select('*').eq('class_id', classId).order('created_at');
  return normalizeExamSubjects(data || []);
}

/**
 * Monte une feuille de notation éditable et atomique dans `container`.
 * Retourne un objet `{ destroy, refresh }` (appeler `destroy()` au démontage).
 */
export async function mountExamNoterWidget({
  container,
  supabase,
  state = {},
  exam,
  classe = null,
  schoolsById = {},
  onClose = null
} = {}) {
  if (!container || !exam || !supabase) return { destroy() {}, refresh: async () => {} };
  let destroyed = false;
  let timer = null;
  let subjectId = null;

  const year = classe?.year || classe?.annee_scolaire || exam.year || state.activeSchoolYear || '';
  const locked = isSchoolYearLocked(year) || !canWrite(state, year || undefined);

  const [students, subjects, sportRecords, initialNotes] = await Promise.all([
    loadExamStudents(supabase, exam.class_id || classe?.id),
    loadExamSubjects(supabase, exam.class_id || classe?.id),
    loadSportRecords(supabase, exam.id).catch(() => ({})),
    fetchExamNotesFresh(supabase, exam.id).catch(() => [])
  ]);

  let examNotes = Array.isArray(initialNotes) ? initialNotes.slice() : [];
  const examSportRows = computeSportRows(students, sportRecords);
  const sportSub = sportSubjectFor(subjects);
  const examSportSubjectId = sportSub ? sportSub.id : null;
  const sportNotes = sportExamNotes(examSportRows, examSportSubjectId);
  examNotes = [...examNotes, ...sportNotes];

  if (!subjectId || !subjects.some(s => String(s.id) === String(subjectId))) {
    subjectId = subjects.find(s => !s.autoSport)?.id || subjects[0]?.id || null;
  }

  const snapshot = new Map();
  const pendingEdits = new Map(); // pairKey -> { studentId, subjectId, value }

  function rebuildSnapshotFromNotes(rows) {
    (rows || []).forEach(note => {
      if (note.eleve_id == null || note.matiere_id == null) return;
      snapshot.set(gradeSnapshotKey(note.eleve_id, note.matiere_id, exam.id), gradeValueToken(note.note));
    });
  }
  rebuildSnapshotFromNotes(examNotes);

  function captureVisible() {
    container.querySelectorAll('.exam-grade-input').forEach(input => {
      const studentId = input.dataset.student;
      const sid = input.dataset.subject;
      if (!studentId || !sid || String(sid) === String(examSportSubjectId)) return;
      const pairKey = `${String(studentId)}:${String(sid)}`;
      const token = gradeValueToken(input.value);
      const saved = gradeValueToken(snapshot.get(gradeSnapshotKey(studentId, sid, exam.id)) ?? '');
      if (token !== saved && token !== '') {
        pendingEdits.set(pairKey, { studentId, subjectId: sid, value: token });
      } else {
        pendingEdits.delete(pairKey);
      }
    });
  }

  function effectiveNotes() {
    const overrides = Array.from(pendingEdits.values()).map(item => ({
      eleve_id: item.studentId, matiere_id: item.subjectId, note: item.value
    }));
    return [...examNotes, ...overrides];
  }

  function contextForSheet(rows) {
    const profile = state.profile || {};
    const sch = schoolsById[String(exam.school_id || classe?.school_id || '')];
    const schoolName = sch?.name || profile.ecole_nom || profile.school_name || 'CEB de Bagré';
    return {
      rows,
      subjects,
      classeLabel: classe ? formatClassName(classe) : (exam.class_name || ''),
      niveau: exam.niveau || 'Niveau École',
      sessionLabel: examSessionLabel(exam),
      examNumber: examNumberFromExam(exam),
      schoolName,
      activeSchoolYear: year || state.activeSchoolYear || '',
      titulaireName: '',
      titulaireSignature: '',
      teacherSigners: []
    };
  }

  function updateDerived() {
    const rows = computeExamRows(students, subjects, effectiveNotes());
    rows.forEach(row => {
      const overviewRowEl = container.querySelector(`[data-exam-overview-row="${row.id}"]`);
      if (overviewRowEl) {
        subjects.forEach(sub => {
          const cell = overviewRowEl.querySelector(`[data-exam-subject="${sub.id}"]`);
          if (cell) cell.textContent = row.values[sub.id] ?? '';
        });
      }
      const totalCell = container.querySelector(`[data-exam-total="${row.id}"]`);
      const moyenneCell = container.querySelector(`[data-exam-moyenne="${row.id}"]`);
      const rangCell = container.querySelector(`[data-exam-rang="${row.id}"]`);
      const resultatCell = container.querySelector(`[data-exam-resultat="${row.id}"]`);
      const inactive = row.abandon || row.deces;
      if (totalCell) totalCell.textContent = inactive ? '—' : (row.total != null ? row.total : '—');
      if (moyenneCell) moyenneCell.textContent = inactive ? '—' : (row.moyenne != null ? row.moyenne.toFixed(2) : '—');
      if (rangCell) rangCell.textContent = inactive ? '—' : rangLabel(row);
      if (resultatCell) {
        if (inactive || row.moyenne == null) {
          resultatCell.textContent = '—';
          resultatCell.style.color = '#64748b';
          resultatCell.style.fontWeight = '700';
        } else if (row.moyenne >= 5) {
          resultatCell.textContent = 'Admis';
          resultatCell.style.color = '#16a34a';
          resultatCell.style.fontWeight = '700';
        } else {
          resultatCell.textContent = 'Ajourné';
          resultatCell.style.color = '#dc2626';
          resultatCell.style.fontWeight = '700';
        }
      }
    });
    const syntheseHost = container.querySelector('[data-noter-synthese]');
    if (syntheseHost) syntheseHost.innerHTML = renderExamSyntheseHTML(contextForSheet(rows));
  }

  function refreshDirtyUI() {
    const dirtyList = [];
    container.querySelectorAll('.exam-grade-input').forEach(input => {
      const studentId = input.dataset.student;
      const sid = input.dataset.subject;
      if (!studentId || !sid) return;
      const pairKey = `${String(studentId)}:${String(sid)}`;
      const token = gradeValueToken(input.value);
      const saved = gradeValueToken(snapshot.get(gradeSnapshotKey(studentId, sid, exam.id)) ?? '');
      if (pendingEdits.has(pairKey) || (token !== saved && token !== '')) {
        if (token !== '') input.dataset.dirty = 'true';
        dirtyList.push({ key: gradeSnapshotKey(studentId, sid, exam.id) });
      } else {
        delete input.dataset.dirty;
      }
    });
    const allDirtyKeys = Array.from(pendingEdits.keys()).map(pairKey => {
      const [st, sub] = pairKey.split(':');
      return { key: gradeSnapshotKey(st, sub, exam.id) };
    });
    const uniqueCount = new Set(allDirtyKeys.map(d => d.key)).size;
    updateSaveNotesBadge(container.querySelector('[data-noter-save]'), uniqueCount);
    return dirtyList;
  }

  function renderShell() {
    const selected = subjects.find(s => String(s.id) === String(subjectId)) || subjects[0] || null;
    const computedRows = computeExamRows(students, subjects, effectiveNotes());
    const tables = renderExamEntryTable(computedRows, subjects, selected, {
      autoSubjectIds: examSportSubjectId ? [examSportSubjectId] : []
    });
    const lockBanner = locked
      ? `<div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px">🔒 ${isSchoolYearLocked(year) ? `Année scolaire ${esc(year)} verrouillée : lecture seule.` : "Votre rôle ne permet pas la saisie des notes sur cet examen (lecture seule)."}</div>`
      : '';
    container.innerHTML = `
      <div class="card" style="border:1px solid #cbd5e1;border-radius:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div>
            <h3 style="margin:0">📝 ${esc(formatClassName(classe || { name: exam.class_name || 'Classe' }))} — ${esc(examSessionLabel(exam))} (${esc(examLevelLabel(exam.niveau))})</h3>
            <div style="color:#64748b;font-size:13px;margin-top:4px">Saisie simultanée multi-agents : vos collègues peuvent noter d'autres matières en même temps. Seules vos cellules modifiées sont enregistrées.</div>
          </div>
          <div class="top-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn secondary" data-noter-refresh>🔄 Actualiser</button>
            ${onClose ? '<button type="button" class="btn secondary" data-noter-close>⬅ Retour à la liste</button>' : ''}
          </div>
        </div>
        ${lockBanner}
        <div data-noter-status role="status" style="margin-top:10px;font-size:13px;color:#065f46"></div>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
          <div class="form-group" style="margin:0;min-width:240px">
            <label>Matière à noter</label>
            <select data-noter-subject>
              ${subjects.map(sub => `<option value="${esc(sub.id)}"${String(sub.id) === String(selected?.id) ? ' selected' : ''}>${esc(sub.name)} (/ ${esc(sub.max)})${sub.autoSport ? ' — auto' : ''}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn" data-noter-save ${locked ? 'disabled' : ''}>💾 Enregistrer les notes</button>
        </div>
        <h4 style="margin:16px 0 6px;font-size:15px">📝 Saisie — ${selected ? esc(selected.name) + ' (/ ' + esc(selected.max) + ')' : ''}</h4>
        <div class="table-wrap">
          <table data-noter-entry>
            ${tables.head}
            <tbody>${tables.body}</tbody>
          </table>
        </div>
        <h4 style="margin:22px 0 6px;font-size:15px">📋 Feuille récapitulative des notes (mise à jour automatique)</h4>
        <div class="table-wrap">
          <table>
            ${tables.overviewHead}
            <tbody>${tables.overviewBody}</tbody>
          </table>
        </div>
        <h4 style="margin:22px 0 6px;font-size:15px">📊 Fiche Synthèse — Examen Blanc</h4>
        <div class="table-wrap" data-noter-synthese>${renderExamSyntheseHTML(contextForSheet(computedRows))}</div>
      </div>`;

    // Applique les éditions en attente dans les cases affichées et pose snapshot initial complet
    container.querySelectorAll('.exam-grade-input').forEach(input => {
      const pairKey = `${input.dataset.student}:${input.dataset.subject}`;
      if (pendingEdits.has(pairKey)) input.value = pendingEdits.get(pairKey).value;
      if (locked) input.readOnly = true;
    });

    container.querySelector('[data-noter-subject]')?.addEventListener('change', e => {
      captureVisible();
      subjectId = e.target.value || subjectId;
      renderShell();
    });

    container.querySelector('[data-noter-refresh]')?.addEventListener('click', () => { refresh(true); });
    container.querySelector('[data-noter-close]')?.addEventListener('click', () => { if (onClose) onClose(); });
    container.querySelector('[data-noter-save]')?.addEventListener('click', save);

    container.querySelector('[data-noter-entry]')?.addEventListener('input', e => {
      if (!e.target.classList.contains('exam-grade-input')) return;
      const input = e.target;
      const sub = subjects.find(s => String(s.id) === String(input.dataset.subject));
      const maxScale = Number(sub?.max) || 10;
      const token = gradeValueToken(input.value);
      if (token === '' || (Number.isFinite(Number(token)) && Number(token) >= 0 && Number(token) <= maxScale)) {
        input.style.border = '';
        delete input.dataset.gradeRejected;
      }
      captureVisible();
      updateDerived();
      refreshDirtyUI();
    });

    updateDerived();
    refreshDirtyUI();
  }

  async function refresh(announce = false) {
    if (destroyed || !container.isConnected) return;
    captureVisible();
    try {
      const fresh = await fetchExamNotesFresh(supabase, exam.id);
      if (destroyed) return;
      examNotes = [...fresh, ...sportNotes];
      const freshMap = new Map();
      fresh.forEach(n => {
        if (n.eleve_id != null && n.matiere_id != null) freshMap.set(`${n.eleve_id}:${n.matiere_id}`, n.note);
      });
      sportNotes.forEach(n => freshMap.set(`${n.eleve_id}:${n.matiere_id}`, n.note));

      // Met à jour le snapshot pour toutes les cellules non modifiées localement
      const allPairs = new Set([...freshMap.keys(), ...pendingEdits.keys()]);
      allPairs.forEach(pairKey => {
        const [st, sub] = pairKey.split(':');
        if (pendingEdits.has(pairKey)) return;
        const val = freshMap.get(pairKey);
        snapshot.set(gradeSnapshotKey(st, sub, exam.id), gradeValueToken(val == null ? '' : val));
      });

      container.querySelectorAll('.exam-grade-input').forEach(input => {
        const pairKey = `${input.dataset.student}:${input.dataset.subject}`;
        if (pendingEdits.has(pairKey)) { input.dataset.dirty = 'true'; return; }
        const val = freshMap.get(pairKey);
        input.value = val == null ? '' : String(val);
        input.dataset.saved = input.value;
        delete input.dataset.dirty;
        delete input.dataset.gradeRejected;
        input.style.border = '';
      });
      updateDerived();
      refreshDirtyUI();
      if (announce) setStatus('✅ Notes des collègues actualisées (vos saisies non enregistrées sont conservées).', false);
    } catch (error) {
      if (announce) setStatus('⚠️ Actualisation impossible : ' + (error?.message || error), true);
    }
  }

  function setStatus(text, isError = false) {
    const el = container.querySelector('[data-noter-status]');
    if (el) { el.textContent = text || ''; el.style.color = isError ? '#b91c1c' : '#065f46'; }
  }

  async function save() {
    if (locked || destroyed) return;
    captureVisible();
    if (!pendingEdits.size) { setStatus(NO_PENDING_GRADES_MESSAGE); return; }

    // Validation barème sur TOUTES les cellules en attente (toutes matières visitées)
    const invalid = [];
    pendingEdits.forEach(item => {
      const sub = subjects.find(s => String(s.id) === String(item.subjectId));
      const maxScale = Number(sub?.max) || 10;
      const num = Number(String(item.value).replace(',', '.'));
      if (!Number.isFinite(num) || num < 0 || num > maxScale) invalid.push(`${sub?.name || 'Matière'} (${item.value})`);
    });
    if (invalid.length) {
      setStatus(`⛔ Notes hors barème détectées : ${invalid.slice(0, 5).join(', ')}. Corrigez avant d'enregistrer.`, true);
      return;
    }

    const cells = [];
    pendingEdits.forEach(item => {
      if (String(item.subjectId) === String(examSportSubjectId)) return;
      cells.push({ eleve_id: item.studentId, matiere_id: item.subjectId, note: Number(String(item.value).replace(',', '.')) });
    });
    if (!cells.length) { setStatus(NO_PENDING_GRADES_MESSAGE); return; }

    const btn = container.querySelector('[data-noter-save]');
    if (btn) btn.disabled = true;
    setStatus('Enregistrement en cours…');
    try {
      const result = await saveExamNotesAtomic(supabase, cells, { examBlancId: exam.id });
      result.savedCells.forEach(cell => {
        const pairKey = `${cell.eleve_id}:${cell.matiere_id}`;
        const current = pendingEdits.get(pairKey);
        if (current && gradeValueToken(current.value) === gradeValueToken(cell.note)) pendingEdits.delete(pairKey);
        snapshot.set(gradeSnapshotKey(cell.eleve_id, cell.matiere_id, exam.id), gradeValueToken(cell.note));
      });
      setStatus(
        result.failed === 0
          ? `✅ ${result.saved} note(s) enregistrée(s), 0 échec — ${new Date().toLocaleTimeString('fr-FR')}`
          : `⚠️ ${result.saved} note(s) enregistrée(s), ${result.failed} échec(s)${result.error ? ' : ' + (result.error.message || result.error) : ''}`,
        result.failed > 0
      );
      // Fusionne immédiatement les notes saisies par les collègues pendant la sauvegarde
      await refresh(false);
      updateDerived();
      refreshDirtyUI();
    } finally {
      if (btn && !locked) btn.disabled = false;
    }
  }

  const onFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    refresh(false);
  };
  if (typeof window !== 'undefined') window.addEventListener('focus', onFocus);
  timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    refresh(false);
  }, 20000);

  renderShell();

  return {
    async refresh() { await refresh(true); },
    destroy() {
      destroyed = true;
      if (timer) clearInterval(timer);
      if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
    }
  };
}
