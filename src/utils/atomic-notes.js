/**
 * Saisie simultanée des notes (co-titulaires et examens blancs multi-agents).
 *
 * Principes stricts :
 * - on n'écrit QUE les cellules réellement modifiées par l'agent courant ;
 * - chaque cellule est enregistrée individuellement (upsert sur sa clé unique
 *   ou UPDATE par id / INSERT ciblé), sans jamais supprimer ni réécrire la
 *   grille complète ou un blob JSON partagé ;
 * - après lecture ou enregistrement, on fusionne les notes fraîches des
 *   collègues dans les cases NON modifiées localement, sans jamais écraser
 *   une saisie locale en cours.
 */

import { gradeSnapshotKey, gradeValueToken } from './gradeDirty.js';
import { invalidateTable } from './fastCache.js';
import { loadClassNotes } from './notes.js';

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

function isMissingConstraintError(error) {
  if (!error) return false;
  const msg = String(error.message || error.details || error.hint || '').toLowerCase();
  const code = String(error.code || '');
  return code === '42p10'
    || msg.includes('no unique or exclusion constraint')
    || msg.includes('there is no unique constraint')
    || msg.includes('on conflict');
}

function isMissingColumnError(error) {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  const code = String(error.code || '');
  return code === '42703' || code === 'pgrst204' || msg.includes('column') && msg.includes('does not exist') || msg.includes('could not find');
}

async function runPool(items, worker, concurrency = 6) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let cursor = 0;
  const size = Math.max(1, Math.min(concurrency, list.length || 1));
  const runners = Array.from({ length: size }, async () => {
    while (cursor < list.length) {
      const index = cursor++;
      results[index] = await worker(list[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** Lit directement Supabase (hors cache SWR) les notes d'un examen blanc. */
export async function fetchExamNotesFresh(supabase, examBlancId) {
  if (!supabase || !examBlancId) return [];
  const byId = new Map();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await supabase
      .from('notes_examens_blancs')
      .select('*')
      .eq('exam_blanc_id', examBlancId)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    rows.forEach(row => {
      if (row && row.id != null) byId.set(String(row.id), row);
    });
    if (rows.length < PAGE_SIZE) break;
  }
  return Array.from(byId.values());
}

/** Lecture fraîche (non mise en cache) des notes trimestrielles d'une classe. */
export async function fetchClassTermNotesFresh(supabase, classId, students, term) {
  return loadClassNotes(supabase, classId, students, term);
}

/** Map `${eleve_id}:${matiere_id}` -> valeur brute de note. */
export function buildExamNoteMap(notes) {
  const map = new Map();
  (notes || []).forEach(note => {
    const eleve = note?.eleve_id ?? note?.student_id;
    const matiere = note?.matiere_id ?? note?.subject_id;
    const value = note?.note !== undefined && note?.note !== null ? note.note : note?.valeur;
    if (eleve == null || matiere == null || value === null || value === undefined || String(value).trim() === '') return;
    map.set(`${String(eleve)}:${String(matiere)}`, value);
  });
  return map;
}

function readSavedToken(input, snapshot, scope) {
  if (snapshot && typeof snapshot.get === 'function') {
    const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, scope);
    if (snapshot.has(key)) return gradeValueToken(snapshot.get(key));
  }
  if (input.dataset && input.dataset.saved !== undefined) return gradeValueToken(input.dataset.saved);
  return '';
}

function defaultInputIsDirty(input, snapshot, scope) {
  if (!input) return false;
  if (input.dataset.dirty === 'true') {
    // dataset.dirty peut être posé par un marqueur : on vérifie quand même la valeur
    // par rapport au snapshot, sinon une simple fusion l'aurait laissé « dirty ».
  }
  const current = gradeValueToken(input.value);
  const saved = readSavedToken(input, snapshot, scope);
  return current !== saved;
}

/**
 * Fusionne les notes fraîches des collègues dans les cases non modifiées.
 * Ne touche JAMAIS une case dont la valeur locale diffère du snapshot (ou
 * marquée sale via `isDirty`).
 */
export function mergeExamNotesIntoInputs({
  root,
  notes,
  snapshot = null,
  scope = '',
  selector = '.exam-grade-input',
  isDirty = null
} = {}) {
  const container = root || (typeof document !== 'undefined' ? document : null);
  if (!container) return { updated: 0, keptDirty: 0 };
  const noteMap = buildExamNoteMap(notes);
  let updated = 0;
  let keptDirty = 0;
  container.querySelectorAll(selector).forEach(input => {
    const studentId = input.dataset.student;
    const subjectId = input.dataset.subject;
    if (!studentId || !subjectId) return;
    const key = gradeSnapshotKey(studentId, subjectId, scope);
    const dirty = typeof isDirty === 'function'
      ? !!isDirty(input, key)
      : defaultInputIsDirty(input, snapshot, scope);
    if (dirty || input.readOnly || input.disabled) {
      keptDirty += dirty ? 1 : 0;
      return;
    }
    const raw = noteMap.get(`${String(studentId)}:${String(subjectId)}`);
    const nextValue = raw === undefined || raw === null ? '' : String(raw);
    input.value = nextValue;
    input.dataset.saved = nextValue;
    delete input.dataset.dirty;
    delete input.dataset.gradeRejected;
    if (snapshot && typeof snapshot.set === 'function') snapshot.set(key, gradeValueToken(nextValue));
    updated += 1;
  });
  return { updated, keptDirty };
}

/**
 * Même fusion pour les notes trimestrielles (`notes`).
 */
export function mergeTermNotesIntoInputs({
  root,
  notes,
  term = 1,
  snapshot = null,
  selector = '.grade-input',
  isDirty = null
} = {}) {
  const container = root || (typeof document !== 'undefined' ? document : null);
  if (!container) return { updated: 0, keptDirty: 0 };
  const noteMap = new Map();
  (notes || []).forEach(row => {
    if (!row) return;
    const st = row.eleve_id ?? row.student_id;
    const sub = row.matiere_id ?? row.subject_id;
    const val = row.note !== undefined && row.note !== null ? row.note : row.valeur;
    if (st == null || sub == null || val == null || String(val).trim() === '') return;
    noteMap.set(`${String(st)}:${String(sub)}`, val);
  });
  let updated = 0;
  let keptDirty = 0;
  container.querySelectorAll(selector).forEach(input => {
    const studentId = input.dataset.student;
    const subjectId = input.dataset.subject;
    if (!studentId || !subjectId) return;
    const key = gradeSnapshotKey(studentId, subjectId, term);
    const dirty = typeof isDirty === 'function'
      ? !!isDirty(input, key)
      : defaultInputIsDirty(input, snapshot, term);
    if (dirty || input.readOnly || input.dataset.lockedByOther === '1') {
      if (dirty) keptDirty += 1;
      return;
    }
    const raw = noteMap.get(`${String(studentId)}:${String(subjectId)}`);
    const nextValue = raw === undefined || raw === null ? '' : String(raw);
    input.value = nextValue;
    input.style.border = '';
    delete input.dataset.dirty;
    delete input.dataset.gradeRejected;
    if (snapshot && typeof snapshot.set === 'function') snapshot.set(key, gradeValueToken(nextValue));
    updated += 1;
  });
  return { updated, keptDirty };
}

/**
 * Collecte uniquement les cellules non vides dont la valeur diffère du snapshot.
 * Une case vidée ne supprime jamais une note existante.
 */
export function collectDirtyExamCells({
  root,
  selector = '.exam-grade-input',
  snapshot = null,
  scope = '',
  onlySubjectId = null
} = {}) {
  const container = root || (typeof document !== 'undefined' ? document : null);
  if (!container) return [];
  const byPair = new Map();
  container.querySelectorAll(selector).forEach(input => {
    if (!input || input.readOnly || input.disabled) return;
    if (input.dataset.gradeRejected === '1' || input.dataset.lockedByOther === '1') return;
    const studentId = input.dataset.student;
    const subjectId = input.dataset.subject;
    if (!studentId || !subjectId) return;
    if (onlySubjectId != null && String(subjectId) !== String(onlySubjectId)) return;
    const pairKey = `${String(studentId)}:${String(subjectId)}`;
    const token = gradeValueToken(input.value);
    const saved = readSavedToken(input, snapshot, scope);
    const dirty = token !== saved;
    if (!dirty) {
      byPair.delete(pairKey);
      return;
    }
    if (token === '') return; // jamais d'effacement d'une note par vidage
    if (!byPair.has(pairKey) || input === document.activeElement) {
      byPair.set(pairKey, {
        key: gradeSnapshotKey(studentId, subjectId, scope),
        pairKey,
        eleve_id: studentId,
        matiere_id: subjectId,
        value: token,
        note: Number(token),
        inputs: [input]
      });
    }
  });
  return Array.from(byPair.values()).filter(cell => Number.isFinite(cell.note));
}

/**
 * Écrit UNE cellule d'examen blanc sans toucher aux autres cellules :
 * 1) upsert PostgREST ciblé sur (exam_blanc_id, eleve_id, matiere_id) ;
 * 2) repli (si la contrainte unique n'existe pas encore avant SQL 019 ou si la
 *    colonne updated_at manque) : SELECT de la ligne existante puis UPDATE par
 *    `id` (ou INSERT si absente). Aucun DELETE n'est jamais exécuté.
 */
async function writeOneExamCell(supabase, examBlancId, cell, state) {
  const rowBase = {
    exam_blanc_id: examBlancId,
    eleve_id: cell.eleve_id,
    matiere_id: cell.matiere_id,
    note: cell.note
  };

  if (state.useUpsert) {
    const payload = { ...rowBase };
    if (state.hasUpdatedAt !== false) payload.updated_at = new Date().toISOString();
    const { error } = await supabase
      .from('notes_examens_blancs')
      .upsert(payload, { onConflict: 'exam_blanc_id,eleve_id,matiere_id' });
    if (!error) return { ok: true };
    if (isMissingConstraintError(error)) {
      state.useUpsert = false;
    } else if (isMissingColumnError(error) && state.hasUpdatedAt !== false) {
      state.hasUpdatedAt = false;
      const { error: retryErr } = await supabase
        .from('notes_examens_blancs')
        .upsert(rowBase, { onConflict: 'exam_blanc_id,eleve_id,matiere_id' });
      if (!retryErr) return { ok: true };
      if (isMissingConstraintError(retryErr)) state.useUpsert = false;
      else {
        // on tente quand même le chemin par ligne ci-dessous
      }
    }
  }

  // Chemin par ligne : UPDATE par id si la cellule existe déjà, sinon INSERT.
  const existingRes = await supabase
    .from('notes_examens_blancs')
    .select('id')
    .eq('exam_blanc_id', examBlancId)
    .eq('eleve_id', cell.eleve_id)
    .eq('matiere_id', cell.matiere_id)
    .limit(1);

  if (!existingRes.error && Array.isArray(existingRes.data) && existingRes.data.length && existingRes.data[0].id) {
    const updatePayload = { note: cell.note };
    if (state.hasUpdatedAt !== false) updatePayload.updated_at = new Date().toISOString();
    const upRes = await supabase
      .from('notes_examens_blancs')
      .update(updatePayload)
      .eq('id', existingRes.data[0].id);
    if (!upRes.error) return { ok: true };
    if (isMissingColumnError(upRes.error)) {
      state.hasUpdatedAt = false;
      const retry = await supabase.from('notes_examens_blancs').update({ note: cell.note }).eq('id', existingRes.data[0].id);
      if (!retry.error) return { ok: true };
      return { ok: false, error: retry.error };
    }
    return { ok: false, error: upRes.error };
  }

  const insRes = await supabase.from('notes_examens_blancs').insert(rowBase);
  if (!insRes.error) return { ok: true };
  // En cas de doublon concurrent créé entre le SELECT et l'INSERT (23505), on relit et UPDATE par id.
  if (String(insRes.error.code || '') === '23505') {
    const again = await supabase
      .from('notes_examens_blancs')
      .select('id')
      .eq('exam_blanc_id', examBlancId)
      .eq('eleve_id', cell.eleve_id)
      .eq('matiere_id', cell.matiere_id)
      .limit(1);
    const rowId = again.data?.[0]?.id;
    if (rowId) {
      const upRetry = await supabase.from('notes_examens_blancs').update({ note: cell.note }).eq('id', rowId);
      if (!upRetry.error) return { ok: true };
      return { ok: false, error: upRetry.error };
    }
  }
  return { ok: false, error: insRes.error };
}

/**
 * Sauvegarde atomique multi-agents : n'envoie que `cells` (cellules modifiées),
 * en parallélisant prudemment (6 écritures simultanées max). Aucune suppression,
 * aucun écrasement des matières ou élèves d'un collègue.
 */
export async function saveExamNotesAtomic(supabase, cells, { examBlancId, concurrency = 6 } = {}) {
  const clean = [];
  const seen = new Set();
  (cells || []).forEach(cell => {
    const eleveId = cell?.eleve_id ?? cell?.studentId;
    const matiereId = cell?.matiere_id ?? cell?.subjectId;
    const raw = cell?.note ?? cell?.value;
    if (!eleveId || !matiereId || raw === '' || raw == null) return;
    const note = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(note)) return;
    const key = `${String(eleveId)}:${String(matiereId)}`;
    if (seen.has(key)) return;
    seen.add(key);
    clean.push({ eleve_id: String(eleveId), matiere_id: String(matiereId), note });
  });

  if (!clean.length) {
    return { ok: true, saved: 0, failed: 0, error: null, savedCells: [] };
  }

  const state = { useUpsert: true, hasUpdatedAt: true };
  const results = await runPool(clean, async cell => {
    try {
      const r = await writeOneExamCell(supabase, examBlancId, cell, state);
      return { cell, ...r };
    } catch (error) {
      return { cell, ok: false, error };
    }
  }, concurrency);

  try { invalidateTable('notes_examens_blancs'); } catch (_) {}
  try { invalidateTable('exam_blancs'); } catch (_) {}

  const savedCells = results.filter(r => r && r.ok).map(r => r.cell);
  const failedResults = results.filter(r => !r || !r.ok);
  const firstError = failedResults.length ? (failedResults[0].error || new Error('Échec partiel')) : null;
  return {
    ok: failedResults.length === 0,
    saved: savedCells.length,
    failed: failedResults.length,
    error: firstError,
    savedCells,
    failedCells: failedResults.map(r => r.cell)
  };
}

/**
 * Recherche les examens blancs d'un périmètre scolaire (par school_id et/ou
 * class_id), sans dépendre du créateur de l'examen.
 */
export async function fetchSchoolExamBlancs(supabase, { schoolId = '', schoolIds = [], classIds = [], year = '' } = {}) {
  if (!supabase) return [];
  const targetSchoolIds = Array.from(new Set([
    ...(schoolId ? [String(schoolId)] : []),
    ...(Array.isArray(schoolIds) ? schoolIds.filter(Boolean).map(String) : [])
  ].map(String)));
  const targetClassIds = Array.from(new Set((classIds || []).filter(Boolean).map(String)));
  const byId = new Map();

  const runQuery = async builder => {
    try {
      const { data, error } = await builder;
      if (!error && Array.isArray(data)) data.forEach(row => { if (row?.id) byId.set(String(row.id), row); });
    } catch (_) {}
  };

  const tasks = [];
  for (let i = 0; i < targetSchoolIds.length; i += 50) {
    const group = targetSchoolIds.slice(i, i + 50);
    tasks.push(runQuery(supabase.from('exam_blancs').select('*').in('school_id', group).order('created_at', { ascending: false }).limit(200)));
  }
  for (let i = 0; i < targetClassIds.length; i += 50) {
    const group = targetClassIds.slice(i, i + 50);
    tasks.push(runQuery(supabase.from('exam_blancs').select('*').in('class_id', group).order('created_at', { ascending: false }).limit(200)));
  }
  await Promise.all(tasks);

  let rows = Array.from(byId.values());
  if (year) {
    const inYear = rows.filter(row => !row.year || String(row.year) === String(year));
    if (inYear.length) rows = inYear;
  }
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return rows;
}
