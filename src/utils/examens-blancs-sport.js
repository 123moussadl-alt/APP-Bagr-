/**
 * Module EPS des Examens Blancs — CM1 / CM2 uniquement.
 *
 * Regroupe le chargement / la sauvegarde des performances (vitesse, saut),
 * le calcul officiel CEP via `baremeSportCEP.js`, le rendu de l'onglet
 * « 🏃 Épreuve de Sport (EPS) » et les exports imprimables.
 */

import { esc } from './format.js';
import { sortStudents } from './students.js';
import {
  AGE_BRACKET_OPTIONS,
  ageBracket,
  computeSportResult,
  formatSportNote,
  normalizeStudentAge
} from './baremeSportCEP.js';

export const SPORT_SUBJECT_ID = 'sport-eps';
export const SPORT_TABLE = 'notes_sport_examens_blancs';
export const SPORT_STORAGE_PREFIX = 'educceb:sport-examen-blanc:';

const DOB_AGE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;

/** Niveau officiel strict : seuls CM1 et CM2 ouvrent les Examens Blancs. */
export function isExamLevel(level) {
  const value = String(level == null ? '' : level).toUpperCase().trim();
  return value === 'CM1' || value === 'CM2';
}

export function isMockExamEligibleClass(className) {
  const normalized = String(className == null ? '' : className)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
  if (!normalized) return false;
  // Strictly CM1/CM2 only (any division like CM1 A, CM2 B, CM1/CM2)
  return /\bCM\s*[12]\b/.test(normalized);
}

export function isExamClass(cls) {
  if (!cls) return false;
  const candidates = [cls.level, cls.niveau, cls.name, cls.classe_nom, cls.classe_tenue];
  return candidates.some(v => isMockExamEligibleClass(v));
}

/** Âge entier : champ `age` d'abord, sinon estimation depuis la date de naissance. */
export function studentAgeValue(student) {
  const direct = normalizeStudentAge(student && student.age);
  if (direct != null) return direct;
  const dob = student && (student.date_naissance || student.dateNaissance);
  const match = DOB_AGE_PATTERN.exec(String(dob || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const now = new Date();
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age -= 1;
  return age >= 0 ? age : null;
}

function isSportName(name) {
  return /^(sport|eps|éducation physique|education physique)(\b|\s|\/)/i.test(String(name || '').trim());
}

/**
 * Les matières arrivent avec les colonnes DB `nom / bareme / coefficient`.
 * On les normalise pour `examens-blancs.js` et on garantit une colonne
 * « Sport / EPS » (synthétique si la matière n'existe pas encore).
 */
export function normalizeExamSubjects(subjects, options = {}) {
  const includeSport = options.includeSport !== false;
  const list = (subjects || []).map(subject => {
    const name = subject.name != null ? subject.name : (subject.nom || '');
    return {
      ...subject,
      id: subject.id != null ? subject.id : (subject.matiere_id || ''),
      name: isSportName(name) ? 'Sport / EPS' : name,
      max: subject.max != null ? subject.max : (subject.bareme != null ? subject.bareme : 10),
      coef: subject.coef != null ? subject.coef : (subject.coefficient != null ? subject.coefficient : 1)
    };
  });
  if (includeSport && !list.some(subject => isSportName(subject.name))) {
    list.push({ id: SPORT_SUBJECT_ID, name: 'Sport / EPS', max: 10, coef: 1, autoSport: true });
  }
  return list;
}

export function sportSubjectFor(subjects) {
  return (subjects || []).find(subject => isSportName(subject.name)) || null;
}

function numeric(value) {
  if (value === '' || value == null) return '';
  const number = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : '';
}

/** Meilleure performance (plus grande distance) parmi les essais de saut. */
function bestSautValue(values) {
  const numbers = (values || [])
    .map(numeric)
    .filter(value => value !== '' && Number.isFinite(Number(value)))
    .map(Number);
  return numbers.length ? Math.max(...numbers) : '';
}

function recordStudentId(record) {
  return record && (record.student_id || record.eleve_id || record.sid);
}

export function normalizeSportRecords(records) {
  const byStudent = {};
  (records || []).forEach(record => {
    const id = recordStudentId(record);
    if (!id) return;
    const legacySaut = numeric(record.saut != null ? record.saut : (record.perf_saut != null ? record.perf_saut : record.distance));
    const trial1 = numeric(record.saut1 != null ? record.saut1 : record.essai1);
    const trial2 = numeric(record.saut2 != null ? record.saut2 : record.essai2);
    const trial3 = numeric(record.saut3 != null ? record.saut3 : record.essai3);
    const hasTrials = [trial1, trial2, trial3].some(value => value !== '');
    byStudent[id] = {
      student_id: id,
      age: normalizeStudentAge(record.age) != null ? normalizeStudentAge(record.age) : '',
      vitesse: numeric(record.vitesse != null ? record.vitesse : record.perf_vitesse),
      saut1: hasTrials ? trial1 : (legacySaut === '' ? '' : legacySaut),
      saut2: trial2,
      saut3: trial3,
      saut: bestSautValue(hasTrials ? [trial1, trial2, trial3] : [legacySaut])
    };
  });
  return byStudent;
}

export function updateSportRecord(records, studentId, field, value) {
  const id = String(studentId);
  const current = records[id] || { student_id: id, age: '', vitesse: '', saut1: '', saut2: '', saut3: '', saut: '' };
  if (field === 'age') current.age = normalizeStudentAge(value) == null ? '' : normalizeStudentAge(value);
  else if (field === 'saut1' || field === 'saut2' || field === 'saut3') {
    current[field] = numeric(value);
    current.saut = bestSautValue([current.saut1, current.saut2, current.saut3]);
  } else current[field] = numeric(value);
  records[id] = current;
  return current;
}

export function sportRowsCSVValue(records) {
  return records;
}

/** Calcule la note EPS et les paliers retenus pour chaque élève. */
export function computeSportRows(students, records) {
  const byStudent = records && !Array.isArray(records) ? records : normalizeSportRecords(records);
  return sortStudents(students || []).map((student, index) => {
    const record = byStudent[student.id] || {};
    const age = record.age !== '' && record.age != null
      ? normalizeStudentAge(record.age)
      : studentAgeValue(student);
    const bestSaut = bestSautValue([record.saut1, record.saut2, record.saut3]);
    const sautValue = bestSaut !== ''
      ? bestSaut
      : (record.saut !== '' && record.saut != null ? record.saut : null);
    const result = computeSportResult({
      gender: student.gender,
      age,
      vitesse: record.vitesse !== '' && record.vitesse != null ? record.vitesse : null,
      saut: sautValue
    });
    return {
      index: index + 1,
      id: student.id,
      student,
      full_name: student.full_name || '',
      gender: student.gender || '',
      age,
      bracket: result.bracket,
      vitesse: record.vitesse === undefined ? '' : record.vitesse,
      saut1: record.saut1 === undefined ? '' : record.saut1,
      saut2: record.saut2 === undefined ? '' : record.saut2,
      saut3: record.saut3 === undefined ? '' : record.saut3,
      saut: sautValue == null ? '' : sautValue,
      vitesseNote: result.vitesse ? result.vitesse.note : null,
      vitesseBareme: result.vitesse ? result.vitesse.bareme : '',
      sautNote: result.saut ? result.saut.note : null,
      sautBareme: result.saut ? result.saut.bareme : '',
      rawSport: result.rawSport,
      noteSport: result.noteSport
    };
  });
}

/** Notes dérivées à injecter dans la colonne Sport / EPS du examens blancs. */
export function sportExamNotes(rows, sportSubjectId) {
  if (!sportSubjectId) return [];
  return rows
    .filter(row => row.noteSport != null)
    .map(row => ({
      eleve_id: row.id,
      matiere_id: sportSubjectId,
      note: row.noteSport,
      source: 'sport-eps'
    }));
}

function storageKey(examId) {
  return SPORT_STORAGE_PREFIX + String(examId || '');
}

export function readSportBackup(examId) {
  try {
    const raw = localStorage.getItem(storageKey(examId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function writeSportBackup(examId, records) {
  try {
    const byStudent = records && !Array.isArray(records) ? records : normalizeSportRecords(records);
    localStorage.setItem(storageKey(examId), JSON.stringify(Object.values(byStudent)));
  } catch (error) {
    // Stockage indisponible : la session courante reste utilisable.
  }
}

export async function loadSportRecords(supabase, examId) {
  if (!supabase || !examId) return normalizeSportRecords(readSportBackup(examId));
  const { data, error } = await supabase
    .from(SPORT_TABLE)
    .select('*')
    .eq('exam_blanc_id', examId);
  if (error || !data) return normalizeSportRecords(readSportBackup(examId));
  const local = normalizeSportRecords(readSportBackup(examId));
  const remote = normalizeSportRecords(data);
  const merged = { ...local };
  Object.entries(remote).forEach(([id, record]) => {
    const previous = local[id] || {};
    const hasLocalTrials = [previous.saut1, previous.saut2, previous.saut3].some(value => value !== '' && value != null);
    merged[id] = hasLocalTrials
      ? {
          ...record,
          saut1: previous.saut1,
          saut2: previous.saut2,
          saut3: previous.saut3,
          saut: bestSautValue([previous.saut1, previous.saut2, previous.saut3])
        }
      : record;
  });
  return merged;
}

export async function saveSportRecords(supabase, examId, records) {
  writeSportBackup(examId, records);
  if (!supabase || !examId) return { ok: true, skipped: true };
  const byStudent = records && !Array.isArray(records) ? records : normalizeSportRecords(records);
  const payload = Object.values(byStudent).map(record => ({
    exam_blanc_id: examId,
    eleve_id: record.student_id,
    vitesse: record.vitesse === '' ? null : record.vitesse,
    saut: record.saut === '' ? null : record.saut
  }));
  if (!payload.length) return { ok: true, skipped: true };
  const { error } = await supabase.from(SPORT_TABLE)
    .upsert(payload, { onConflict: 'exam_blanc_id,eleve_id' });
  return error ? { ok: false, error } : { ok: true };
}

export async function saveSportAge(supabase, studentId, age) {
  if (!supabase || !studentId) return { ok: false };
  const { error } = await supabase.from('students')
    .update({ age: age === '' || age == null ? null : age })
    .eq('id', studentId);
  return error ? { ok: false, error } : { ok: true };
}

export function setSportCell(container, row, attribute, value) {
  if (!container || !row) return;
  const cell = container.querySelector(`[data-sport-${attribute}="${row.id}"]`);
  if (cell) cell.textContent = value;
}

/** Met à jour la fiche EPS et la colonne Sport / EPS sans redessiner la vue. */
export function applySportResultToDOM(container, row, sportSubjectId) {
  setSportCell(container, row, 'bracket', row.bracket || '—');
  setSportCell(container, row, 'vitesse-bareme', row.vitesseBareme || '—');
  setSportCell(container, row, 'vitesse-note', row.vitesseNote == null ? '—' : row.vitesseNote);
  setSportCell(container, row, 'saut-bareme', row.sautBareme || '—');
  setSportCell(container, row, 'saut-note', row.sautNote == null ? '—' : row.sautNote);
  setSportCell(container, row, 'note', formatSportNote(row.noteSport) || '—');

  if (!sportSubjectId) return;
  const grade = container.querySelector(`.exam-grade-input[data-student="${row.id}"][data-subject="${sportSubjectId}"]`);
  if (grade) grade.value = row.noteSport == null ? '' : formatSportNote(row.noteSport);
  const overview = container.querySelector(`[data-exam-overview-row="${row.id}"] [data-exam-subject="${sportSubjectId}"]`);
  if (overview) overview.textContent = row.noteSport == null ? '' : formatSportNote(row.noteSport);
}

export function renderSportSheetHTML(rows, context = {}) {
  const {
    title = '🏃 Épreuve de Sport — Vitesse & Saut',
    classeLabel = '',
    sessionLabel = '',
    niveau = '',
    schoolName = '',
    activeSchoolYear = '',
    editable = false
  } = context;
  const headers = [
    'N°', 'Nom & Prénom(s)', 'Sexe', 'Âge', 'Perf. Vitesse (s)', 'Barème retenu',
    'Note Vitesse (/20)', 'Essais Saut (m)', 'Barème retenu', 'Note Saut (/20)', 'Note Sport (/10)'
  ];
  const body = rows.map(row => {
    const st = row.gender === 'F' ? 'color:#dc2626;font-weight:600;' : '';
    const input = (attr, value, extra = '') => editable
      ? `<input type="number" inputmode="decimal" step="0.01" class="sport-input" data-student="${esc(row.id)}" data-sport-${attr}="${esc(row.id)}" value="${esc(value === '' || value == null ? '' : value)}" ${extra}>`
      : esc(value === '' || value == null ? '—' : value);
    const sautCell = editable
      ? `<span style="display:flex;gap:3px;justify-content:center">
           ${input('saut1', row.saut1, 'min="0" step="0.01" placeholder="Essai 1" title="Essai 1" style="width:54px"')}
           ${input('saut2', row.saut2, 'min="0" step="0.01" placeholder="Essai 2" title="Essai 2" style="width:54px"')}
           ${input('saut3', row.saut3, 'min="0" step="0.01" placeholder="Essai 3" title="Essai 3" style="width:54px"')}
         </span>`
      : esc(row.saut === '' || row.saut == null ? '—' : row.saut);
    return `
      <tr data-sport-row="${esc(row.id)}">
        <td style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${row.index}</td>
        <td style="border:1px solid #333;padding:4px 5px;${st}">${esc(row.full_name)}</td>
        <td style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${esc(row.gender)}</td>
        <td style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${input('age', row.age, 'min="6" max="25" step="1" placeholder="—"')}</td>
        <td style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${input('vitesse', row.vitesse, 'min="0" step="0.01" placeholder="—"')}</td>
        <td data-sport-vitesse-bareme="${esc(row.id)}" style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${esc(row.vitesseBareme || '—')}</td>
        <td data-sport-vitesse-note="${esc(row.id)}" style="border:1px solid #333;padding:4px 5px;text-align:center;font-weight:700;${st}">${row.vitesseNote == null ? '—' : row.vitesseNote}</td>
        <td style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${sautCell}</td>
        <td data-sport-saut-bareme="${esc(row.id)}" style="border:1px solid #333;padding:4px 5px;text-align:center;${st}">${esc(row.sautBareme || '—')}</td>
        <td data-sport-saut-note="${esc(row.id)}" style="border:1px solid #333;padding:4px 5px;text-align:center;font-weight:700;${st}">${row.sautNote == null ? '—' : row.sautNote}</td>
        <td data-sport-note="${esc(row.id)}" style="border:1px solid #333;padding:4px 5px;text-align:center;color:#1d4ed8;background:#eff6ff;font-weight:800;${st}">${formatSportNote(row.noteSport) || '—'}</td>
      </tr>`;
  }).join('') || `<tr><td colspan="${headers.length}" style="border:1px solid #333;padding:8px;text-align:center">Aucun élève</td></tr>`;

  return `
    <div class="sport-sheet" style="font-family:Arial,sans-serif;color:#111827;padding:8px;box-sizing:border-box">
      <div style="text-align:center;margin-bottom:6px;font-size:10pt;line-height:1.5">
        <div style="font-weight:800">BURKINA FASO</div>
        <div>*-*-*-*-*-*</div>
        <div>${esc(schoolName || 'CEB de Bagré')}</div>
        <div style="font-weight:700">${esc(classeLabel || '')}</div>
        <div style="font-weight:800;text-decoration:underline;margin-top:6px">${esc(title)}</div>
        <div>${esc(niveau || '')}${sessionLabel ? ' — ' + esc(sessionLabel) : ''}${activeSchoolYear ? ' — Année scolaire ' + esc(activeSchoolYear) : ''}</div>
      </div>
      <div class="table-wrap">
        <table style="border-collapse:collapse;width:100%;font-size:9pt">
          <thead>
            <tr style="background:#e2e8f0">
              ${headers.map(header => `<th style="border:1px solid #333;padding:5px 4px;text-align:center">${esc(header)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div style="margin-top:8px;font-size:8.5pt;color:#475569">
        Tranches CEP : ${AGE_BRACKET_OPTIONS.map(bracket => esc(bracket)).join(' · ')}.
        Vitesse : palier immédiatement plus lent retenu. Saut : meilleur des 3 essais, puis palier immédiatement inférieur retenu.
        Note Sport = (Vitesse + Saut) / 4, arrondie au demi-point supérieur.
      </div>
    </div>`;
}

export function sportCSVRows(rows, context = {}) {
  const {
    classeLabel = '', sessionLabel = '', niveau = '', schoolName = '', activeSchoolYear = ''
  } = context;
  return [
    ['BURKINA FASO', '', '', '', '', '', '', '', '', '', ''],
    ['La Patrie ou la Mort, nous vaincrons', '', '', '', '', '', '', '', '', '', ''],
    [schoolName || 'CEB de Bagré', '', '', '', '', '', '', '', '', '', ''],
    [`${classeLabel || ''} ${sessionLabel ? '— ' + sessionLabel : ''} ${niveau || ''} ${activeSchoolYear || ''}`.trim(), '', '', '', '', '', '', '', '', '', ''],
    ['ÉPREUVE DE SPORT — VITESSE & SAUT', '', '', '', '', '', '', '', '', '', ''],
    ['N°', 'Nom & Prénom(s)', 'Sexe', 'Âge', 'Perf. Vitesse (s)', 'Barème retenu', 'Note Vitesse (/20)', 'Meilleur Saut (m)', 'Barème retenu', 'Note Saut (/20)', 'Note Sport (/10)'],
    ...rows.map(row => [
      row.index,
      row.full_name,
      row.gender,
      row.age == null ? '' : row.age,
      row.vitesse === '' ? '' : row.vitesse,
      row.vitesseBareme || '',
      row.vitesseNote == null ? '' : row.vitesseNote,
      row.saut === '' ? '' : row.saut,
      row.sautBareme || '',
      row.sautNote == null ? '' : row.sautNote,
      row.noteSport == null ? '' : formatSportNote(row.noteSport)
    ])
  ];
}
