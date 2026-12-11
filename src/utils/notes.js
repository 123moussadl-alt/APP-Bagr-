/**
 * Chargement unique des notes d'une classe par la liste de ses élèves.
 */

import { normalizeTerm, pickValue } from './format.js';

async function fetchNotesRows(supabase, classId, students) {
  const ids = Array.from(studentIdSet(students));
  if (ids.length) {
    const attempts = [
      () => supabase.from('notes').select('*').in('student_id', ids).order('created_at', { ascending: true }).limit(10000),
      () => supabase.from('notes').select('*').in('eleve_id', ids).order('created_at', { ascending: true }).limit(10000)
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
      return Array.from(merged.values());
    }
  }

  if (classId == null) return [];
  const fallback = [
    query => query.or(`classe_id.eq.${classId},class_id.eq.${classId}`).order('created_at', { ascending: true }).limit(10000),
    query => query.eq('class_id', classId).order('created_at', { ascending: true }).limit(10000),
    query => query.limit(10000)
  ];
  for (const apply of fallback) {
    try {
      const { data, error } = await apply(supabase.from('notes').select('*'));
      if (!error && Array.isArray(data)) return data;
    } catch (error) { /* ignore */ }
  }
  return [];
}

export function normalizeNoteRow(row) {
  if (!row) return null;
  const eleveId = pickValue(row.eleve_id, row.student_id);
  const matiereId = pickValue(row.matiere_id, row.subject_id);
  const noteVal = pickValue(row.note, row.valeur, row.score);
  if (eleveId == null || matiereId == null || noteVal === null || noteVal === '') return null;
  return {
    ...row,
    eleve_id: eleveId,
    matiere_id: matiereId,
    trimestre: normalizeTerm(pickValue(row.trimestre, row.trimester, row.term)),
    note: noteVal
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
  const deduped = new Map();
  (rows || [])
    .map(normalizeNoteRow)
    .filter(Boolean)
    .forEach(row => {
      if (allowedStudents.size && !allowedStudents.has(String(row.eleve_id))) return;
      if (wantedTerm != null && row.trimestre !== wantedTerm) return;
      deduped.set(`${row.eleve_id}_${row.matiere_id}_${row.trimestre}`, row);
    });
  return Array.from(deduped.values());
}