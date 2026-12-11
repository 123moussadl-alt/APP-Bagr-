/**
 * Chargement unique des notes d'une classe.
 *
 * Cahier de notes, Bulletins trimestriels et Fiche Synthèse doivent lire
 * exactement les mêmes lignes de `public.notes`. Ce module centralise :
 *  - les alias de colonnes (`classe_id`/`class_id`, `eleve_id`/`student_id`,
 *    `matiere_id`/`subject_id`, `note`/`valeur`/`score`,
 *    `trimestre`/`trimester`/`term`) ;
 *  - la correspondance souple du trimestre (`1`, `'1'`, `'T1'`,
 *    `'1er Trimestre'`, `'Trimestre 1'`…) ;
 *  - le filtrage des lignes sur les élèves réellement inscrits dans la classe.
 */

import { normalizeTerm, pickValue } from './format.js';

function classValuesMatch(note, classId) {
  const values = [note && note.classe_id, note && note.class_id]
    .filter(value => value !== undefined && value !== null && value !== '');
  // Les lignes sans référence de classe (anciennes données) restent visibles.
  if (!values.length) return true;
  return values.some(value => String(value) === String(classId));
}

async function fetchNotesRows(supabase, classId) {
  if (classId == null) return [];
  // On essaie les deux alias de classe, puis la table entière : une colonne
  // absente ne doit jamais faire croire que la classe n'a aucune note.
  const attempts = [
    query => query.or(`classe_id.eq.${classId},class_id.eq.${classId}`),
    query => query.eq('classe_id', classId),
    query => query.eq('class_id', classId),
    query => query
  ];
  let lastError = null;
  for (const apply of attempts) {
    try {
      const { data, error } = await apply(supabase.from('notes').select('*'));
      if (error) { lastError = error; continue; }
      // Une requête réussie fait foi, même si elle ne renvoie aucune ligne.
      return (data || []).filter(note => classValuesMatch(note, classId));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Impossible de charger les notes de la classe.');
}

/** Normalise une ligne brute vers { eleve_id, matiere_id, trimestre, note }. */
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

/**
 * Charge et normalise les notes d'une classe.
 *
 * @param {object} supabase client Supabase
 * @param {string|number} classId classe ciblée
 * @param {Array} students élèves de la classe (filtre `student_id`)
 * @param {string|number} [term] trimestre souhaité ; absent = tous
 * @returns {Promise<Array>} lignes normalisées
 */
export async function loadClassNotes(supabase, classId, students, term) {
  const rows = await fetchNotesRows(supabase, classId);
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
