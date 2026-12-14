/**
 * Chargement unique des notes d'une classe par paquets de 25 élèves
 * (évite le plafond de 1 000 lignes de Supabase sur les classes nombreuses).
 */

import { normalizeTerm, pickValue } from './format.js';

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

/**
 * Lit toutes les pages d'une requête (`.range`) : aucune limite de lignes ne
 * peut tronquer les notes d'une classe, même très nombreuse.
 */
async function fetchPagedRows(buildQuery) {
  const merged = new Map();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    try {
      const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
      if (error || !Array.isArray(data)) break;
      data.forEach(row => {
        if (row && row.id != null) merged.set(String(row.id), row);
      });
      if (data.length < PAGE_SIZE) break;
    } catch (error) {
      break;
    }
  }
  return Array.from(merged.values());
}

async function fetchNotesRows(supabase, classId, students) {
  const ids = Array.from(studentIdSet(students));
  const merged = new Map();
  if (ids.length) {
    for (const group of chunkArray(ids, 25)) {
      const attempts = [
        () => supabase.from('notes').select('*').in('student_id', group).order('id'),
        () => supabase.from('notes').select('*').in('eleve_id', group).order('id')
      ];
      for (const run of attempts) {
        const rows = await fetchPagedRows(run);
        rows.forEach(row => merged.set(String(row.id), row));
      }
    }
  }
  if (merged.size) {
    return Array.from(merged.values());
  }

  if (classId == null) return [];
  const fallback = [
    () => supabase.from('notes').select('*').or(`classe_id.eq.${classId},class_id.eq.${classId}`).order('id'),
    () => supabase.from('notes').select('*').eq('class_id', classId).order('id'),
    () => supabase.from('notes').select('*').order('id')
  ];
  for (const run of fallback) {
    const rows = await fetchPagedRows(run);
    if (rows.length) return rows;
  }
  return [];
}

export function normalizeNoteRow(row) {
  if (!row) return null;
  const eleveId = pickValue(row.eleve_id, row.student_id);
  const matiereId = pickValue(row.matiere_id, row.subject_id);
  const noteVal = pickValue(row.note, row.valeur, row.score);
  // `0` est une note valide : seuls null, undefined et la chaîne vide sont ignorés.
  if (eleveId == null || matiereId == null || noteVal === null || noteVal === undefined) return null;
  if (typeof noteVal === 'string' && noteVal.trim() === '') return null;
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
      // Une note sans trimestre enregistré n'est jamais jetée.
      if (wantedTerm != null && row.trimestre != null && row.trimestre !== wantedTerm) return;
      deduped.set(`${row.eleve_id}_${row.matiere_id}_${row.trimestre}`, row);
    });
  return Array.from(deduped.values());
}