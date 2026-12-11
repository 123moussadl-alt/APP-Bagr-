/**
 * Chargement unique des notes d'une classe par la liste de ses élèves.
 */

import { normalizeTerm, pickValue } from './format.js';

function classValuesMatch(note, classId) {
  if (classId == null) return true;
  const values = [note && note.classe_id, note && note.class_id]
    .filter(value => value !== undefined && value !== null && value !== '');
  if (!values.length) return true;
  return values.some(value => String(value) === String(classId));
}

async function fetchNotesRows(supabase, classId, students) {
  const ids = Array.from(studentIdSet(students));
  if (ids.length) {
    const attempts = [
      () => supabase.from('notes').select('*').in('student_id', ids).limit(10000),
      () => supabase.from('notes').select('*').in('eleve_id', ids).limit(10000)
    ];
    const merged = new Map();
    for (const run of attempts) {
      try {
        const { data, error } = await run();
        if (!error && Array.isArray(data)) {
          data.forEach(row => {
            if (row && row.id != null) merged.set(String(row.id), row);
          });
        }
      } catch (e) { /* ignore */ }
    }
    if (merged.size) {
      return Array.from(merged.values()).filter(note => classValuesMatch(note, classId));
    }
  }

  if (classId == null) return [];
  const fallback = [
    query => query.or(`classe_id.eq.${classId},class_id.eq.${classId}`).limit(10000),
    query => query.eq('class_id', classId).limit(10000),
    query => query.eq('classe_id', classId).limit(10000),
    query => query.limit(10000)
  ];
  let lastError = null;
  for (const apply of fallback) {
    try {
      const { data, error } = await apply(supabase.from('notes').select('*'));
      if (error) { lastError = error; continue; }
      return (data || []).filter(note => classValuesMatch(note, classId));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Impossible de charger les notes de la classe.');
}

export function normalizeNoteRow(row) {
  if (!row) return null;
  const eleveId = pickValue(row.eleve_id, row.student_id);
  const matiereId = pickValue(row.matiere_id, row.subject_id);
  if (eleveId == null || matiereId == null) return null;
  return {
    ...row,
    eleve_id: eleveId,
    matiere_id: matiereId,
    trimestre: normalizeTerm(pickValue(row.trimestre, row.trimester, row.term)),
    note: pickValue(row.note, row.valeur, row.score)
  };
}

export function studentIdSet(students) {
  return new Set(
    (Array.isArray(students) ? students : [])
      .map(student => pickValue(
        student && student.id,
        student && student.eleve_id,
        student && student.student_id
      ))
      .filter(value => value !== null)
      .map(String)
  );
}

export async function loadClassNotes(supabase, classId, students, term) {
  const rows = await fetchNotesRows(supabase, classId, students);
  const allowedStudents = studentIdSet(students);
  const wantedTerm = term == null ? null : normalizeTerm(term);
  return (rows || [])
    .map(normalizeNoteRow)
    .filter(Boolean)
    .filter(row => {
      if (allowedStudents.size && !allowedStudents.has(String(row.eleve_id))) return false;
      if (wantedTerm != null && row.trimestre !== wantedTerm) return false;
      return true;
    });
}