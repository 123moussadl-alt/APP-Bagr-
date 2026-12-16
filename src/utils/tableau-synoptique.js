/**
 * Tableau Synoptique des Résultats des Évaluations Harmonisées
 * Regroupement par sous-cycle (CP, CE, CM), calculé strictement sur les classes existantes.
 * Utilisé par : Directeur, Encadreur pédagogique et Chef de la CEB.
 */

import { esc, formatPct, normalizeNotes, normalizeTerm, pickValue } from './format.js';
import { sortStudents } from './students.js';
import { loadClassNotes } from './notes.js';
import { filterExistingClasses } from './synthese-ecole.js';
import { downloadXLSX, printPage, wirePDFExportButton } from './export.js';
import { openPreview } from './preview.js';

export const SYNOPTIC_SUBCYCLES = [
  { key: 'CP', label: 'SOUS-CYCLE CP', levels: ['CP1', 'CP2'] },
  { key: 'CE', label: 'SOUS-CYCLE CE', levels: ['CE1', 'CE2'] },
  { key: 'CM', label: 'SOUS-CYCLE CM', levels: ['CM1', 'CM2'] }
];

const DISC_STORAGE_KEY = 'educ_synoptique_disciplines_v1';
const COMMENT_STORAGE_PREFIX = 'educ_synoptique_comments_v1_';

/**
 * Désignation de l'Encadreur assurant l'intérim du Chef de la CEB.
 * Stockée localement pour rester valable entre deux ouvertures de l'application.
 */
export const INTERIM_CHEF_CEB_KEY = 'educ_ceb_interim_chef_ceb';

export function loadInterimChefCEB() {
  try {
    const raw = localStorage.getItem(INTERIM_CHEF_CEB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.profileId ? parsed : null;
  } catch (_) {
    return null;
  }
}

export function saveInterimChefCEB(profile) {
  if (!profile || profile.id == null) return null;
  const payload = {
    profileId: String(profile.id),
    fullName: String(profile.full_name || profile.nom || '').trim(),
    designatedAt: new Date().toISOString()
  };
  try {
    localStorage.setItem(INTERIM_CHEF_CEB_KEY, JSON.stringify(payload));
  } catch (_) {}
  return payload;
}

export function clearInterimChefCEB() {
  try {
    localStorage.removeItem(INTERIM_CHEF_CEB_KEY);
  } catch (_) {}
}

export function isDesignatedInterimChefCEB(profile) {
  const designation = loadInterimChefCEB();
  return !!(designation && profile && String(designation.profileId) === String(profile.id));
}

function normText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function gradeNumber(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function isActiveStudent(student) {
  const status = normText(student && student.status).toUpperCase();
  return !['A', 'ABSENT', 'ABSENTE', 'ABANDON', 'ABANDONNE', 'ABANDONNEE'].includes(status);
}

/**
 * Garde-fou universel : transforme n'importe quelle valeur en tableau sûr à
 * itérer. Empêche définitivement `e.forEach is not a function` (Promise,
 * objet Supabase `{ data }`, Set, objet simple…).
 */
export function toList(x) {
  if (Array.isArray(x)) return x;
  if (x && Array.isArray(x.data)) return x.data;
  if (x instanceof Set) return Array.from(x);
  if (x && typeof x === 'object') return Object.values(x);
  return [];
}

export function extractClassLevel(cls) {
  const raw = `${cls?.level || ''} ${cls?.niveau || ''} ${cls?.name || ''} ${cls?.nom || ''}`.toUpperCase();
  const m = raw.match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/);
  if (m) return m[1];
  const m2 = raw.match(/\b(CP|CE|CM)\b/);
  return m2 ? m2[1] : '';
}

export function subcycleKeyForClass(cls) {
  const lvl = extractClassLevel(cls);
  if (lvl === 'CP1' || lvl === 'CP2' || lvl === 'CP') return 'CP';
  if (lvl === 'CE1' || lvl === 'CE2' || lvl === 'CE') return 'CE';
  if (lvl === 'CM1' || lvl === 'CM2' || lvl === 'CM') return 'CM';
  return '';
}

function gradedSubjectsForClass(classData, term) {
  const subjectById = new Map();
  const subjectByNormName = new Map();
  toList(classData.subjects).forEach(subject => {
    if (!subject || subject.id == null) return;
    subjectById.set(String(subject.id), subject);
    const key = normText(subject.name || subject.nom);
    if (key && !subjectByNormName.has(key)) subjectByNormName.set(key, subject);
  });
  const grouped = new Map();
  dedupeTermNotes(classData.notes, term).forEach(note => {
    // Correspondance par ID puis par nom de matière normalisé (comme synthese.js).
    const matiereId = pickValue(note.matiere_id, note.subject_id);
    const byId = matiereId == null ? null : subjectById.get(String(matiereId));
    const fallbackName = String(pickValue(
      note.subject_name,
      note.matiere_name,
      note.matiere_nom,
      typeof note.matiere === 'string' ? note.matiere : null,
      typeof note.subject === 'string' ? note.subject : null
    ) || '').trim();
    const subject = byId || subjectByNormName.get(normText(fallbackName)) || null;
    const name = String((subject && (subject.name || subject.nom)) || fallbackName).trim();
    const id = normText(name);
    if (!id) return;
    if (!grouped.has(id)) grouped.set(id, { id, name, entries: [] });
    const group = grouped.get(id);
    const studentId = String(pickValue(note.eleve_id, note.student_id));
    const value = gradeNumber(pickValue(note.note, note.valeur, note.score));
    if (!studentId || studentId === 'null' || studentId === 'undefined') return;
    if (!Number.isFinite(value)) return;
    const maximum = Number(subject && (subject.max ?? subject.bareme));
    const entry = {
      studentId,
      value,
      max: Number.isFinite(maximum) && maximum > 0 ? maximum : 10
    };
    // Une seule note par élève et par matière (la plus récente), comme
    // dans la Fiche Synthèse : aucun élève n'est compté deux fois.
    const existingIndex = group.entries.findIndex(item => item.studentId === studentId);
    if (existingIndex === -1) group.entries.push(entry);
    else group.entries[existingIndex] = entry;
  });
  return Array.from(grouped.values());
}

/** Returns the distinct named subjects with recorded grades for each sub-cycle. */
export function computeEvaluatedDisciplines(classesData, term) {
  const subjectsBySubcycle = Object.fromEntries(SYNOPTIC_SUBCYCLES.map(sc => [sc.key, new Map()]));
  filterExistingClasses(toList(classesData)).forEach(classData => {
    const subjects = subjectsBySubcycle[subcycleKeyForClass(classData.cls)];
    if (!subjects) return;
    gradedSubjectsForClass(classData, term).forEach(subject => {
      if (!subjects.has(subject.id)) subjects.set(subject.id, { id: subject.id, name: subject.name });
    });
  });
  return Object.fromEntries(Object.entries(subjectsBySubcycle)
    .map(([key, subjects]) => [key, Array.from(subjects.values())]));
}

function normalizeEvaluatedMap(evaluated) {
  const map = Object.fromEntries(SYNOPTIC_SUBCYCLES.map(sc => [sc.key, []]));
  if (!evaluated || typeof evaluated !== 'object') return { map, provided: false };
  SYNOPTIC_SUBCYCLES.forEach(sc => {
    const seen = new Set();
    toList(evaluated[sc.key]).forEach(subject => {
      const name = typeof subject === 'string'
        ? subject
        : String(subject && (subject.name || subject.label) || '');
      const id = String(subject && typeof subject === 'object' && subject.id || normText(name));
      if (!name.trim() || !id || seen.has(id)) return;
      seen.add(id);
      map[sc.key].push({ id, name: name.trim() });
    });
  });
  return { map, provided: true };
}

function selectedSubjectIds(selectedDisciplines, subcycleKey, availableSubjects) {
  const ids = availableSubjects.map(subject => subject.id);
  const saved = selectedDisciplines && selectedDisciplines[subcycleKey];
  if (!Array.isArray(saved)) return ids;
  const savedIds = new Set(saved.map(String));
  if (savedIds.size && !ids.some(id => savedIds.has(id))) return ids;
  return ids.filter(id => savedIds.has(id));
}

export function loadSelectedDisciplines(scopeKey = 'default') {
  try {
    const raw = localStorage.getItem(`${DISC_STORAGE_KEY}_${scopeKey}`) || localStorage.getItem(DISC_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const out = {};
    SYNOPTIC_SUBCYCLES.forEach(sc => {
      if (Array.isArray(parsed && parsed[sc.key])) out[sc.key] = parsed[sc.key].map(String);
    });
    return out;
  } catch (_) {
    return {};
  }
}

export function saveSelectedDisciplines(selectedBySubcycle, scopeKey = 'default') {
  try {
    localStorage.setItem(`${DISC_STORAGE_KEY}_${scopeKey}`, JSON.stringify(selectedBySubcycle || {}));
  } catch (_) {}
}

export function loadSynoptiqueComments(commentScopeKey) {
  try {
    const raw = localStorage.getItem(`${COMMENT_STORAGE_PREFIX}${commentScopeKey}`);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

export function saveSynoptiqueComments(commentScopeKey, comments) {
  try {
    localStorage.setItem(`${COMMENT_STORAGE_PREFIX}${commentScopeKey}`, JSON.stringify(comments || {}));
  } catch (_) {}
}

async function fetchInChunks(table, column, ids, extra = '*') {
  const list = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!list.length) return [];
  const chunkSize = 80;
  const results = [];
  for (let i = 0; i < list.length; i += chunkSize) {
    const slice = list.slice(i, i + chunkSize);
    const result = await table(slice);
    // `table` renvoie soit `{ data, error }` (requête Supabase), soit
    // directement un tableau (`fetchAllRows`). Les deux formes sont acceptées :
    // sinon les élèves, les matières et les notes restaient vides.
    if (result && result.error) throw result.error;
    const rows = Array.isArray(result)
      ? result
      : (result && Array.isArray(result.data) ? result.data : []);
    results.push(...rows);
  }
  return results;
}

/**
 * Lecture paginée `.range(from, to)` : un gros effectif ne peut plus être
 * tronqué par le plafond de 1 000 lignes renvoyé par Supabase.
 */
async function fetchAllRows(buildQuery, pageSize = 1000) {
  const out = [];
  let from = 0;
  for (;;) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    out.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return out;
}

/** Notes d'une classe lues directement par colonne de classe (comme la Fiche Synthèse). */
async function loadNotesByClassId(supabase, classId) {
  for (const column of ['classe_id', 'class_id']) {
    try {
      const rows = await fetchAllRows(() =>
        supabase.from('notes').select('*').eq(column, classId).order('created_at', { ascending: true })
      );
      if (rows.length) return rows;
    } catch (_) { /* colonne absente : on essaie la suivante */ }
  }
  return [];
}

/**
 * Charge en lot les données de toutes les classes des écoles cibles (zéro requête N+1).
 */
export async function loadSynoptiqueSchoolsData(supabase, schoolIds = []) {
  const ids = [...new Set((schoolIds || []).filter(Boolean).map(String))];
  if (!ids.length) return { schools: [], classesData: [] };

  const [schoolsRows, classesRows] = await Promise.all([
    fetchInChunks(slice => supabase.from('schools').select('id,name').in('id', slice).order('name'), 'id', ids),
    fetchInChunks(slice => supabase.from('classes').select('*').in('school_id', slice).order('level').order('name'), 'school_id', ids)
  ]);

  const classIds = classesRows.map(c => c.id).filter(Boolean);
  if (!classIds.length) {
    return { schools: schoolsRows, classesData: [] };
  }

  // Élèves et matières : pagination `.range()` pour dépasser 1 000 lignes.
  const [studentRows, subjectRows] = await Promise.all([
    fetchInChunks(
      slice => fetchAllRows(() => supabase.from('students').select('*').in('class_id', slice).order('id')),
      'class_id',
      classIds
    ),
    fetchInChunks(
      slice => fetchAllRows(() => supabase.from('matieres').select('*').in('class_id', slice).order('id')),
      'class_id',
      classIds
    )
  ]);

  const studentsByClass = new Map();
  studentRows.forEach(s => {
    const cid = String(s.class_id || s.classe_id || '');
    if (!cid) return;
    if (!studentsByClass.has(cid)) studentsByClass.set(cid, []);
    studentsByClass.get(cid).push(s);
  });

  const subjectsByClass = new Map();
  subjectRows.forEach(sub => {
    const cid = String(sub.class_id || '');
    if (!cid) return;
    if (!subjectsByClass.has(cid)) subjectsByClass.set(cid, []);
    subjectsByClass.get(cid).push({
      id: sub.id,
      name: String(sub.nom || sub.name || '').trim(),
      max: sub.bareme,
      coef: sub.coefficient != null ? sub.coefficient : 1
    });
  });

  // Notes : chargement par classe via `loadClassNotes` (paquets de 25 élèves),
  // jamais une requête unique qui s'arrêterait à 1 000 lignes.
  const notesByClass = new Map();
  const classEntries = classesRows.map(cls => ({
    cls,
    students: sortStudents(studentsByClass.get(String(cls.id)) || [])
  }));
  const CONCURRENCY = 6;
  for (let i = 0; i < classEntries.length; i += CONCURRENCY) {
    const slice = classEntries.slice(i, i + CONCURRENCY);
    const loaded = await Promise.all(slice.map(entry =>
      loadClassNotes(supabase, entry.cls.id, entry.students).catch(() => [])
    ));
    slice.forEach((entry, index) => {
      notesByClass.set(String(entry.cls.id), normalizeNotes(loaded[index] || []));
    });
  }

  // Repli : une classe sans note par identifiant d'élève est relue par
  // `classe_id` (même requête que la Fiche Synthèse).
  for (const entry of classEntries) {
    const cid = String(entry.cls.id);
    if ((notesByClass.get(cid) || []).length) continue;
    const rows = await loadNotesByClassId(supabase, entry.cls.id).catch(() => []);
    if (rows.length) notesByClass.set(cid, normalizeNotes(rows));
  }

  const classesData = classesRows.map(cls => {
    const cid = String(cls.id);
    const dbSubjects = subjectsByClass.get(cid);
    const subjects = (dbSubjects && dbSubjects.length)
      ? dbSubjects
      : (cls.subjects || []).map(subject => ({
        id: subject.id,
        name: String(subject.name || subject.nom || '').trim(),
        max: subject.max,
        coef: subject.coef || 1
      }));
    return {
      cls,
      students: sortStudents(studentsByClass.get(cid) || []),
      subjects,
      notes: notesByClass.get(cid) || []
    };
  });

  return { schools: schoolsRows, classesData };
}

function noteTimestamp(note) {
  return Date.parse(note && (note.updated_at || note.created_at) || '') || 0;
}

function dedupeTermNotes(notes, term) {
  const map = new Map();
  const wantedTerm = normalizeTerm(term);
  toList(notes).forEach(row => {
    if (!row) return;
    // Champs normalisés par `loadClassNotes` (eleve_id/matiere_id/note) avec
    // repli sur les variantes historiques du schéma.
    const sid = pickValue(row.eleve_id, row.student_id);
    const mid = pickValue(row.matiere_id, row.subject_id);
    const value = gradeNumber(pickValue(row.note, row.valeur, row.score));
    if (sid == null || sid === '' || mid == null || mid === '' || value == null) return;
    // Le trimestre est déjà filtré par `loadClassNotes` quand il est fourni :
    // on ne rejette que si les deux trimestres sont connus et différents.
    const noteTerm = normalizeTerm(pickValue(row.trimestre, row.trimester, row.term));
    if (wantedTerm != null && noteTerm != null && noteTerm !== wantedTerm) return;
    const n = {
      ...row,
      eleve_id: sid,
      matiere_id: mid,
      note: value,
      trimestre: noteTerm != null ? noteTerm : wantedTerm
    };
    const key = `${String(sid)}_${String(mid)}`;
    const previous = map.get(key);
    if (previous) {
      const previousTs = noteTimestamp(previous);
      const nextTs = noteTimestamp(n);
      const previousId = String(previous.id ?? '');
      const nextId = String(n.id ?? '');
      // La note la plus récente fait foi (même règle que synthese.js).
      if (nextTs < previousTs || (nextTs === previousTs && nextId < previousId)) return;
    }
    map.set(key, n);
  });
  return map;
}

/**
 * Effectif ayant composé : élèves actifs avec au moins une note valide du
 * trimestre — même règle que `computeComposedCounts` de synthese.js.
 */
function composedCountsAligned(students, notes, term) {
  const list = (students || []).filter(isActiveStudent);
  const activeIds = new Set(list.map(student => String(student.id)).filter(Boolean));
  const composedIds = new Set();
  dedupeTermNotes(notes, term).forEach(note => {
    const id = String(note.eleve_id);
    if (activeIds.has(id)) composedIds.add(id);
  });
  const composedStudents = list.filter(student => composedIds.has(String(student.id)));
  return {
    composeGarcons: composedStudents.filter(student => studentGenderKey(student) === 'M').length,
    composeFilles: composedStudents.filter(student => studentGenderKey(student) === 'F').length,
    composeTotal: composedStudents.length
  };
}

function formatPctClean(num, den) {
  if (!den || den <= 0) return '—';
  return formatPct((num / den) * 100);
}

function percentageNumber(num, den) {
  return den > 0 ? Number(((num / den) * 100).toFixed(2)) : null;
}

export function computeTableauSynoptique({ schools = [], classesData = [], term = 1 }) {
  const existingClasses = filterExistingClasses(classesData);
  const existingSchoolIds = new Set(existingClasses.map(c => String(c.cls.school_id || '')).filter(Boolean));

  let totalComposedBoys = 0;
  let totalComposedGirls = 0;

  existingClasses.forEach(cd => {
    const composed = composedCountsAligned(cd.students, cd.notes, term);
    totalComposedBoys += composed.composeGarcons || 0;
    totalComposedGirls += composed.composeFilles || 0;
  });

  const subcycles = SYNOPTIC_SUBCYCLES.map(sc => {
    const scClasses = existingClasses.filter(cd => subcycleKeyForClass(cd.cls) === sc.key);
    let scComposedBoys = 0;
    let scComposedGirls = 0;
    scClasses.forEach(cd => {
      const composed = composedCountsAligned(cd.students, cd.notes, term);
      scComposedBoys += composed.composeGarcons || 0;
      scComposedGirls += composed.composeFilles || 0;
    });

    const levelSet = [...new Set(scClasses.map(cd => extractClassLevel(cd.cls)).filter(Boolean))];
    const subjectsByClass = new Map();
    const disciplinesById = new Map();
    scClasses.forEach(classData => {
      const subjects = gradedSubjectsForClass(classData, term);
      subjectsByClass.set(classData, subjects);
      subjects.forEach(subject => {
        if (!disciplinesById.has(subject.id)) {
          disciplinesById.set(subject.id, { id: subject.id, label: subject.name });
        }
      });
    });
    const disciplines = Array.from(disciplinesById.values());
    const disciplineStats = {};
    disciplines.forEach(subject => {
      disciplineStats[subject.id] = {
        id: subject.id,
        label: subject.label,
        fLow: 0, gLow: 0, tLow: 0,
        fHigh: 0, gHigh: 0, tHigh: 0,
        fPct: '—', gPct: '—', tPct: '—',
        fPctNum: null, gPctNum: null, tPctNum: null
      };
    });

    scClasses.forEach(classData => {
      const activeStudents = (classData.students || []).filter(isActiveStudent);
      (subjectsByClass.get(classData) || []).forEach(subject => {
        const bucket = disciplineStats[subject.id];
        if (!bucket) return;
        const entriesByStudent = new Map();
        subject.entries.forEach(entry => {
          if (!entriesByStudent.has(entry.studentId)) entriesByStudent.set(entry.studentId, []);
          entriesByStudent.get(entry.studentId).push(entry);
        });
        activeStudents.forEach(student => {
          const entries = entriesByStudent.get(String(student.id)) || [];
          if (!entries.length) return;
          const average = entries.reduce((sum, entry) => sum + (entry.value / entry.max) * 10, 0) / entries.length;
          const gender = normText(student.gender || student.sexe).toUpperCase();
          const low = average < 5;
          if (low) {
            bucket.tLow += 1;
            if (gender === 'F') bucket.fLow += 1;
            else if (gender === 'M') bucket.gLow += 1;
          } else {
            bucket.tHigh += 1;
            if (gender === 'F') bucket.fHigh += 1;
            else if (gender === 'M') bucket.gHigh += 1;
          }
        });
      });
    });

    disciplines.forEach(d => {
      const b = disciplineStats[d.id];
      const fDen = b.fLow + b.fHigh;
      const gDen = b.gLow + b.gHigh;
      const tDen = b.tLow + b.tHigh;
      b.fPct = formatPctClean(b.fHigh, fDen);
      b.gPct = formatPctClean(b.gHigh, gDen);
      b.tPct = formatPctClean(b.tHigh, tDen);
      b.fPctNum = percentageNumber(b.fHigh, fDen);
      b.gPctNum = percentageNumber(b.gHigh, gDen);
      b.tPctNum = percentageNumber(b.tHigh, tDen);
    });

    return {
      key: sc.key,
      label: sc.label,
      existingClassCount: scClasses.length,
      existingLevels: levelSet,
      composedBoys: scComposedBoys,
      composedGirls: scComposedGirls,
      composedTotal: scComposedBoys + scComposedGirls,
      disciplines,
      disciplineStats
    };
  });

  return {
    term,
    schoolCount: existingSchoolIds.size || (schools || []).length,
    existingClassesCount: existingClasses.length,
    composedBoys: totalComposedBoys,
    composedGirls: totalComposedGirls,
    composedTotal: totalComposedBoys + totalComposedGirls,
    subcycles
  };
}

function studentGenderKey(student) {
  const value = normText(student && (student.gender || student.sexe)).toUpperCase();
  if (value === 'F' || value === 'FILLE' || value === 'FEMININ') return 'F';
  if (value === 'M' || value === 'G' || value === 'GARCON' || value === 'MASCULIN') return 'M';
  return '';
}

function emptyRateBucket() {
  return { fLow: 0, gLow: 0, tLow: 0, fHigh: 0, gHigh: 0, tHigh: 0 };
}

function addRateBucket(target, source) {
  if (!target || !source) return;
  Object.keys(target).forEach(key => {
    target[key] += Number(source[key]) || 0;
  });
}

function ratePct(high, low) {
  const denominator = (Number(high) || 0) + (Number(low) || 0);
  return denominator > 0 ? Number((((Number(high) || 0) / denominator) * 100).toFixed(2)) : null;
}

/**
 * Tableau synoptique consolidé de toute la CEB.
 *
 * Pour chaque sous-cycle (CP, CE, CM), une ligne par école agrège :
 * effectif (G/F/T), ayant composé (G/F/T) et taux de réussite par discipline
 * (G/F/T). Une ligne de synthèse « TOTAL / TAUX GLOBAL CEB » ferme chaque cycle.
 */
export function computeTableauSynoptiqueCEB({ schools = [], classesData = [], term = 1 }) {
  const existingClasses = filterExistingClasses(classesData);
  const schoolMap = new Map();
  toList(schools).forEach(school => {
    if (!school || school.id == null || school.id === '' || school.isFallback) return;
    const id = String(school.id);
    schoolMap.set(id, {
      id,
      name: String(school.name || school.nom || 'École sans nom').trim() || 'École sans nom'
    });
  });
  existingClasses.forEach(classData => {
    const id = String(classData.cls?.school_id || '');
    if (!id || schoolMap.has(id)) return;
    schoolMap.set(id, { id, name: 'École sans nom' });
  });
  const schoolList = Array.from(schoolMap.values())
    .sort((left, right) => left.name.localeCompare(right.name, 'fr'));

  const cycles = SYNOPTIC_SUBCYCLES.map(subcycle => {
    const cycleClasses = existingClasses.filter(classData => subcycleKeyForClass(classData.cls) === subcycle.key);
    const disciplinesById = new Map();
    const subjectsByClass = new Map();
    cycleClasses.forEach(classData => {
      const subjects = gradedSubjectsForClass(classData, term);
      subjectsByClass.set(classData, subjects);
      subjects.forEach(subject => {
        if (!disciplinesById.has(subject.id)) {
          disciplinesById.set(subject.id, { id: subject.id, name: subject.name });
        }
      });
    });
    const disciplines = Array.from(disciplinesById.values());

    const rowsBySchool = new Map();
    const ensureRow = schoolId => {
      if (!rowsBySchool.has(schoolId)) {
        rowsBySchool.set(schoolId, {
          schoolId,
          schoolName: schoolMap.get(schoolId)?.name || '—',
          effectifG: 0,
          effectifF: 0,
          effectifT: 0,
          composedG: 0,
          composedF: 0,
          composedT: 0,
          stats: {}
        });
      }
      return rowsBySchool.get(schoolId);
    };
    schoolList.forEach(school => ensureRow(school.id));

    cycleClasses.forEach(classData => {
      const schoolId = String(classData.cls?.school_id || '');
      const row = ensureRow(schoolId);
      const activeStudents = (classData.students || []).filter(isActiveStudent);
      activeStudents.forEach(student => {
        const gender = studentGenderKey(student);
        if (gender === 'F') row.effectifF += 1;
        else if (gender === 'M') row.effectifG += 1;
      });
      const composed = composedCountsAligned(classData.students, classData.notes, term);
      row.composedG += composed.composeGarcons || 0;
      row.composedF += composed.composeFilles || 0;

      (subjectsByClass.get(classData) || []).forEach(subject => {
        if (!row.stats[subject.id]) row.stats[subject.id] = emptyRateBucket();
        const bucket = row.stats[subject.id];
        const entriesByStudent = new Map();
        subject.entries.forEach(entry => {
          if (!entriesByStudent.has(entry.studentId)) entriesByStudent.set(entry.studentId, []);
          entriesByStudent.get(entry.studentId).push(entry);
        });
        activeStudents.forEach(student => {
          const entries = entriesByStudent.get(String(student.id)) || [];
          if (!entries.length) return;
          const average = entries.reduce((sum, entry) => sum + (entry.value / entry.max) * 10, 0) / entries.length;
          const gender = studentGenderKey(student);
          const passed = average >= 5;
          if (passed) {
            bucket.tHigh += 1;
            if (gender === 'F') bucket.fHigh += 1;
            else if (gender === 'M') bucket.gHigh += 1;
          } else {
            bucket.tLow += 1;
            if (gender === 'F') bucket.fLow += 1;
            else if (gender === 'M') bucket.gLow += 1;
          }
        });
      });
    });

    const rows = Array.from(rowsBySchool.values())
      .sort((left, right) => left.schoolName.localeCompare(right.schoolName, 'fr'))
      .map(row => {
        const global = emptyRateBucket();
        const disciplineStats = {};
        disciplines.forEach(discipline => {
          const bucket = row.stats[discipline.id] || emptyRateBucket();
          addRateBucket(global, bucket);
          disciplineStats[discipline.id] = {
            gPct: ratePct(bucket.gHigh, bucket.gLow),
            fPct: ratePct(bucket.fHigh, bucket.fLow),
            tPct: ratePct(bucket.tHigh, bucket.tLow)
          };
        });
        return {
          schoolId: row.schoolId,
          schoolName: row.schoolName,
          effectifG: row.effectifG,
          effectifF: row.effectifF,
          effectifT: row.effectifG + row.effectifF,
          composedG: row.composedG,
          composedF: row.composedF,
          composedT: row.composedG + row.composedF,
          disciplines: disciplineStats,
          globalG: ratePct(global.gHigh, global.gLow),
          globalF: ratePct(global.fHigh, global.fLow),
          globalT: ratePct(global.tHigh, global.tLow),
          buckets: row.stats
        };
      });

    const disciplineBuckets = {};
    const globalBuckets = emptyRateBucket();
    const total = {
      schoolId: '__total__',
      schoolName: 'TOTAL / TAUX GLOBAL CEB',
      effectifG: 0,
      effectifF: 0,
      effectifT: 0,
      composedG: 0,
      composedF: 0,
      composedT: 0,
      disciplines: {}
    };
    disciplines.forEach(discipline => { disciplineBuckets[discipline.id] = emptyRateBucket(); });
    rows.forEach(row => {
      total.effectifG += row.effectifG;
      total.effectifF += row.effectifF;
      total.composedG += row.composedG;
      total.composedF += row.composedF;
      disciplines.forEach(discipline => {
        const schoolBucket = row.buckets[discipline.id] || emptyRateBucket();
        addRateBucket(disciplineBuckets[discipline.id], schoolBucket);
        addRateBucket(globalBuckets, schoolBucket);
      });
    });
    total.effectifT = total.effectifG + total.effectifF;
    total.composedT = total.composedG + total.composedF;
    disciplines.forEach(discipline => {
      const bucket = disciplineBuckets[discipline.id];
      total.disciplines[discipline.id] = {
        gPct: ratePct(bucket.gHigh, bucket.gLow),
        fPct: ratePct(bucket.fHigh, bucket.fLow),
        tPct: ratePct(bucket.tHigh, bucket.tLow)
      };
    });
    total.globalG = ratePct(globalBuckets.gHigh, globalBuckets.gLow);
    total.globalF = ratePct(globalBuckets.fHigh, globalBuckets.fLow);
    total.globalT = ratePct(globalBuckets.tHigh, globalBuckets.tLow);

    return {
      key: subcycle.key,
      label: `Cycle ${subcycle.key}`,
      levels: subcycle.levels,
      classCount: cycleClasses.length,
      schoolCount: rows.filter(row => row.effectifT > 0 || row.composedT > 0).length,
      disciplines,
      rows,
      total
    };
  });

  return {
    term,
    schoolCount: schoolList.length,
    schools: schoolList,
    existingClassesCount: existingClasses.length,
    cycles
  };
}

function cebPctText(value) {
  return value == null ? '—' : formatPct(value);
}

function cebRateCell(value, color, extra = '') {
  return `<td style="border:1px solid #000;padding:3px 4px;text-align:center;color:${color};${extra}">${esc(cebPctText(value))}</td>`;
}

function cebCountCell(value, color, extra = '') {
  return `<td style="border:1px solid #000;padding:3px 4px;text-align:center;color:${color};${extra}">${esc(value ?? 0)}</td>`;
}

/** Feuille A4 paysage : 3 tableaux (CP, CE, CM) pour toute la CEB. */
export function renderTableauSynoptiqueCEBHTML({
  computed,
  activeSchoolYear = '',
  signerTitle = 'Le Chef de la CEB',
  signerName = '',
  signatureUrl = ''
}) {
  const term = Number(computed?.term) || 1;
  const termOrdinal = term === 1 ? '1er' : term === 2 ? '2e' : '3e';
  const border = 'border:1px solid #000;padding:3px 4px';
  const yearLabel = activeSchoolYear || '';
  const title = `TABLEAU SYNOPTIQUE CEB DES RÉSULTATS DES ÉVALUATIONS HARMONISÉES DU ${termOrdinal} TRIMESTRE ${yearLabel}`;
  const cycles = toList(computed?.cycles);

  const cycleBlocks = cycles.map(cycle => {
    const disciplines = toList(cycle.disciplines);
    const disciplineHead = disciplines.length
      ? disciplines.map(discipline =>
        `<th colspan="3" style="${border};background:#eef2ff;text-align:center;font-size:8.5px;line-height:1.2">${esc(discipline.name)}</th>`
      ).join('')
      : `<th colspan="3" style="${border};background:#f8fafc;text-align:center">Aucune discipline évaluée</th>`;
    const subHead = `${[0, 1, 2].map(() =>
      `<th style="${border};background:#f8fafc;text-align:center;color:#111827;font-size:8px">G</th>` +
      `<th style="${border};background:#f8fafc;text-align:center;color:#dc2626;font-size:8px">F</th>` +
      `<th style="${border};background:#f8fafc;text-align:center;color:#15803d;font-size:8px">T</th>`
    ).join('')}`;

    const buildRow = (row, options = {}) => {
      const bold = options.bold ? 'font-weight:800;' : '';
      const background = options.bold ? 'background:#f1f5f9;' : '';
      const label = options.bold
        ? `<td style="${border};${background}${bold}text-align:left;white-space:nowrap">${esc(row.schoolName)}</td>`
        : `<td style="${border};text-align:left">${esc(row.schoolName)}</td>`;
      const effectif = cebCountCell(row.effectifG, '#111827', background) +
        cebCountCell(row.effectifF, '#dc2626', background) +
        cebCountCell(row.effectifT, '#15803d', `${background}${bold}`);
      const composed = cebCountCell(row.composedG, '#111827', background) +
        cebCountCell(row.composedF, '#dc2626', background) +
        cebCountCell(row.composedT, '#15803d', `${background}${bold}`);
      const disciplineCells = disciplines.map(discipline => {
        const stats = row.disciplines?.[discipline.id] || {};
        return cebRateCell(stats.gPct, '#111827', background) +
          cebRateCell(stats.fPct, '#dc2626', background) +
          cebRateCell(stats.tPct, '#15803d', `${background}${bold}`);
      }).join('') || `<td colspan="3" style="${border};text-align:center">—</td>`;
      const global = cebRateCell(row.globalG, '#111827', background) +
        cebRateCell(row.globalF, '#dc2626', background) +
        cebRateCell(row.globalT, '#15803d', `${background}${bold}`);
      return `<tr>${label}${effectif}${composed}${disciplineCells}${global}</tr>`;
    };

    return `
      <section class="ceb-cycle-block" style="margin-bottom:14px;break-inside:avoid;page-break-inside:avoid">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:4px;font-size:10.5px">
          <strong style="color:#0f3d23;text-transform:uppercase">${esc(cycle.label)} (${esc(cycle.levels.join(' + '))})</strong>
          <span>Écoles : <strong>${cycle.rows.length}</strong> · Classes : <strong>${cycle.classCount}</strong> · Effectif : <strong style="color:#111827">G ${cycle.total.effectifG}</strong> · <strong style="color:#dc2626">F ${cycle.total.effectifF}</strong> · <strong style="color:#15803d">T ${cycle.total.effectifT}</strong></span>
        </div>
        <div class="table-wrap" style="overflow-x:auto">
          <table style="width:100%;border-collapse:collapse;font-size:8.5px;table-layout:auto">
            <thead>
              <tr>
                <th rowspan="2" style="${border};background:#f1f5f9;text-align:left;min-width:105px">École</th>
                <th colspan="3" style="${border};background:#f1f5f9;text-align:center">Effectif</th>
                <th colspan="3" style="${border};background:#f1f5f9;text-align:center">Ayant composé</th>
                ${disciplineHead}
                <th colspan="3" style="${border};background:#f1f5f9;text-align:center">Taux global CEB</th>
              </tr>
              <tr>
                ${subHead}${disciplines.length ? disciplines.map(() => subHead).join('') : subHead}${subHead}
              </tr>
            </thead>
            <tbody>
              ${cycle.rows.map(row => buildRow(row)).join('') || `<tr><td colspan="${10 + disciplines.length * 3}" style="${border};text-align:center;color:#64748b">Aucune école pour ce cycle.</td></tr>`}
            </tbody>
            <tfoot>
              ${buildRow(cycle.total, { bold: true })}
            </tfoot>
          </table>
        </div>
      </section>`;
  }).join('') || '<div class="empty">Aucune classe existante dans la CEB pour ce trimestre.</div>';

  const totalEffectif = cycles.reduce((sum, cycle) => sum + (cycle.total?.effectifT || 0), 0);
  const totalComposed = cycles.reduce((sum, cycle) => sum + (cycle.total?.composedT || 0), 0);

  return `
    <div class="landscape-sheet wide-sheet synoptique-sheet ceb-synoptique-sheet" style="background:#fff;color:#111827;padding:14px 16px;font-family:Arial,sans-serif">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px">
        <div style="font-size:9.5pt;line-height:1.35;font-weight:700">
          <div>CEB DE BAGRÉ</div>
          <div>Nombre d'écoles : ${computed?.schoolCount || 0}</div>
          <div>Année scolaire : ${esc(yearLabel || '—')}</div>
        </div>
        <div style="text-align:center;font-size:9.5pt;line-height:1.35;white-space:nowrap">
          <div style="font-weight:800">BURKINA FASO</div>
          <div><em>La Patrie ou la Mort, nous Vaincrons.</em></div>
          <div style="margin-top:4px;font-weight:700;border:1px solid #000;padding:2px 8px;display:inline-block">Synthèse CEB</div>
        </div>
      </div>

      <h2 style="text-align:center;font-size:12pt;font-weight:800;text-transform:uppercase;margin:6px 0 8px;text-decoration:underline">
        ${esc(title)}
      </h2>

      <div style="display:flex;justify-content:center;flex-wrap:wrap;gap:14px;border:1px solid #000;background:#f8fafc;padding:5px 10px;margin-bottom:10px;font-size:9.5pt">
        <span><strong>Écoles de la CEB :</strong> ${computed?.schoolCount || 0}</span>
        <span>| <strong>Classes existantes :</strong> ${computed?.existingClassesCount || 0}</span>
        <span>| <strong>Effectif total :</strong> <span style="color:#15803d;font-weight:800">${totalEffectif}</span></span>
        <span>| <strong>Ayant composé :</strong> <span style="color:#15803d;font-weight:800">${totalComposed}</span></span>
        <span>| <strong>Seuil de réussite :</strong> moyenne ≥ 5/10</span>
      </div>

      <div class="no-print" style="display:flex;gap:14px;flex-wrap:wrap;font-size:9px;color:#475569;margin-bottom:8px">
        <span><strong style="color:#111827">G</strong> = Garçons</span>
        <span><strong style="color:#dc2626">F</strong> = Filles</span>
        <span><strong style="color:#15803d">T</strong> = Total</span>
      </div>

      ${cycleBlocks}

      <div style="margin-top:14px;display:flex;justify-content:flex-end;break-inside:avoid">
        <div style="text-align:center;min-width:280px">
          <div style="font-size:10px">Fait à Bagré, le ${esc(new Date().toLocaleDateString('fr-FR'))}</div>
          <div style="font-weight:800;margin-top:6px">${esc(signerTitle)}</div>
          ${signatureUrl ? `<div style="margin-top:4px"><img src="${esc(signatureUrl)}" alt="" style="max-height:48px;max-width:150px"></div>` : '<div style="height:48px"></div>'}
          <div style="border-top:1px solid #000;margin-top:6px;padding-top:3px;font-weight:700">${esc(signerName || '________________')}</div>
        </div>
      </div>
    </div>`;
}

export function exportTableauSynoptiqueCEBXLSX({
  computed,
  activeSchoolYear = '',
  filename = 'tableau_synoptique_ceb.xlsx'
}) {
  const term = Number(computed?.term) || 1;
  const termOrdinal = term === 1 ? '1er' : term === 2 ? '2e' : '3e';
  const headerRows = [
    ['CEB DE BAGRÉ'],
    [`Nombre d'écoles : ${computed?.schoolCount || 0}`],
    [`Année scolaire : ${activeSchoolYear || ''}`],
    [`TABLEAU SYNOPTIQUE CEB DU ${termOrdinal} TRIMESTRE ${activeSchoolYear || ''}`],
    []
  ];
  const numberOrBlank = value => (value == null ? '' : Number(value));

  const cycleRows = cycle => {
    const head = ['École', 'Effectif G', 'Effectif F', 'Effectif T', 'Composé G', 'Composé F', 'Composé T'];
    cycle.disciplines.forEach(discipline => {
      head.push(`${discipline.name} % G`, `${discipline.name} % F`, `${discipline.name} % T`);
    });
    head.push('Taux global G', 'Taux global F', 'Taux global T');
    const toRow = row => [
      row.schoolName,
      row.effectifG, row.effectifF, row.effectifT,
      row.composedG, row.composedF, row.composedT,
      ...cycle.disciplines.flatMap(discipline => {
        const stats = row.disciplines?.[discipline.id] || {};
        return [numberOrBlank(stats.gPct), numberOrBlank(stats.fPct), numberOrBlank(stats.tPct)];
      }),
      numberOrBlank(row.globalG), numberOrBlank(row.globalF), numberOrBlank(row.globalT)
    ];
    return [
      ...headerRows,
      [`${cycle.label} (${cycle.levels.join(' + ')})`, `Écoles : ${cycle.rows.length}`, `Classes : ${cycle.classCount}`],
      head,
      ...cycle.rows.map(toRow),
      toRow(cycle.total),
      []
    ];
  };

  const cycles = toList(computed?.cycles);
  const summaryRows = [...headerRows];
  cycles.forEach(cycle => summaryRows.push(...cycleRows(cycle)));
  summaryRows.push(['Le Chef de la CEB']);

  downloadXLSX(filename, [
    { name: 'Synthèse CEB', rows: summaryRows },
    ...cycles.map(cycle => ({ name: cycle.label.slice(0, 31), rows: cycleRows(cycle) }))
  ]);
}

async function loadAllCebSchools(supabase) {
  const { data, error } = await supabase
    .from('schools')
    .select('id,name,ceb')
    .order('name');
  if (error) throw error;
  return (data || []).filter(school => school && school.id != null && school.id !== '' && !school.isFallback);
}

/**
 * Monte la vue « Tableau Synoptique CEB » : charge toutes les écoles de la CEB,
 * agrège les classes/notes puis câble le sélecteur de trimestre et les exports.
 */
export async function mountCebSynoptiqueView({
  container,
  supabase,
  state,
  term = 1,
  activeCycle = 'CP',
  signerTitle = 'Le Chef de la CEB',
  signerName = '',
  signatureUrl = '',
  isActive,
  onTermChange
}) {
  if (!container) return null;
  const cebSchools = await loadAllCebSchools(supabase);
  if (typeof isActive === 'function' && !isActive()) return null;
  const { schools, classesData } = await loadSynoptiqueSchoolsData(supabase, cebSchools.map(school => school.id));
  if (typeof isActive === 'function' && !isActive()) return null;
  const fullComputed = computeTableauSynoptiqueCEB({
    schools: (schools && schools.length ? schools : cebSchools),
    classesData: classesData || [],
    term: Number(term) || 1
  });
  const activeSchoolYear = state?.activeSchoolYear || '';
  const safeYear = String(activeSchoolYear || '').replace(/[^0-9A-Za-z]+/g, '_');
  let activeCycleKey = SYNOPTIC_SUBCYCLES.some(sc => sc.key === activeCycle) ? activeCycle : 'CP';

  function computedForCycle() {
    const cycle = (fullComputed.cycles || []).find(row => row.key === activeCycleKey)
      || (fullComputed.cycles || [])[0] || null;
    return { ...fullComputed, cycles: cycle ? [cycle] : [] };
  }

  function paint() {
    const computed = computedForCycle();
    const baseName = `synthese_ceb_${activeCycleKey}_T${Number(term) || 1}${safeYear ? `_${safeYear}` : ''}`;
    container.innerHTML = `
      <div class="card no-print">
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:170px">
            <label for="cebSynTerm">Trimestre</label>
            <select id="cebSynTerm">
              <option value="1"${Number(term) === 1 ? ' selected' : ''}>T1</option>
              <option value="2"${Number(term) === 2 ? ' selected' : ''}>T2</option>
              <option value="3"${Number(term) === 3 ? ' selected' : ''}>T3</option>
            </select>
          </div>
          <div class="form-group" style="margin:0">
            <label>Division</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${SYNOPTIC_SUBCYCLES.map(sc => `<button type="button" class="btn ${sc.key === activeCycleKey ? '' : 'secondary'}" data-ceb-cycle="${esc(sc.key)}">${esc(sc.key)}</button>`).join('')}
            </div>
          </div>
          <button type="button" class="btn secondary" id="cebSynPdfBtn">📄 Exporter en PDF</button>
          <button type="button" class="btn secondary" id="cebSynExcelBtn">📥 Exporter en Excel</button>
          <span style="margin-left:auto;font-size:12px;color:#64748b">
            ${fullComputed.schoolCount} école(s) · ${fullComputed.existingClassesCount} classe(s) existante(s)
          </span>
        </div>
      </div>
      <div id="cebSynSheet" style="margin-top:16px">
        ${renderTableauSynoptiqueCEBHTML({
          computed,
          activeSchoolYear,
          signerTitle,
          signerName,
          signatureUrl
        })}
      </div>`;

    wirePDFExportButton(
      container.querySelector('#cebSynPdfBtn'),
      () => container.querySelector('#cebSynSheet'),
      `${baseName}.pdf`,
      { orientation: 'landscape', format: 'a4', margin: 6 }
    );
    container.querySelector('#cebSynExcelBtn')?.addEventListener('click', () => {
      exportTableauSynoptiqueCEBXLSX({ computed, activeSchoolYear, filename: `${baseName}.xlsx` });
    });
    container.querySelector('#cebSynTerm')?.addEventListener('change', event => {
      if (typeof onTermChange === 'function') onTermChange(Number(event.target.value) || 1);
    });
    container.querySelectorAll('[data-ceb-cycle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.cebCycle;
        if (!next || next === activeCycleKey) return;
        activeCycleKey = next;
        paint();
      });
    });
  }

  paint();
  return fullComputed;
}

export function renderTableauSynoptiqueHTML({
  computed,
  selectedDisciplines,
  comments = {},
  activeSchoolYear = '',
  isSingleSchool = true,
  schoolName = '',
  className = '',
  signerTitle = "Le Directeur de l'École",
  signerName = '',
  signerProfile = null,
  stampHTML = '',
  editable = true,
  evaluatedSubjectNormIds
}) {
  const termOrdinal = computed.term === 1 ? '1er' : computed.term === 2 ? '2e' : '3e';
  const yearLabel = activeSchoolYear || '';
  const border = 'border:1px solid #000;padding:4px 5px';
  const { map: evaluatedMap, provided: evaluatedProvided } = normalizeEvaluatedMap(evaluatedSubjectNormIds);

  const activeSubcycles = toList(computed.subcycles).filter(sc => sc.existingClassCount > 0);
  const emptySubcycles = toList(computed.subcycles).filter(sc => sc.existingClassCount === 0);

  const subcycleBlocks = activeSubcycles.map(sc => {
    const evaluatedSubjects = evaluatedProvided ? (evaluatedMap[sc.key] || []) : sc.disciplines;
    const selectedIds = new Set(selectedSubjectIds(selectedDisciplines, sc.key, evaluatedSubjects));
    const visibleDiscs = evaluatedSubjects.filter(subject => selectedIds.has(subject.id));
    const levelsText = sc.existingLevels.length ? sc.existingLevels.join(' + ') : sc.key;
    const commentVal = comments[sc.key] || '';

    const headCols = visibleDiscs.map(d =>
      `<th colspan="3" style="${border};background:#f1f5f9;text-align:center;font-size:9.5px;line-height:1.2">${esc(d.name || d.label)}</th>`
    ).join('') || `<th colspan="3" style="${border};background:#f1f5f9;text-align:center">Aucune discipline cochée</th>`;

    const fgtHeadCols = visibleDiscs.map(() =>
      `<th style="${border};background:#f8fafc;text-align:center;color:#111827;width:28px">G</th>` +
      `<th style="${border};background:#f8fafc;text-align:center;color:#dc2626;width:28px">F</th>` +
      `<th style="${border};background:#f8fafc;text-align:center;color:#15803d;font-weight:800;width:30px">T</th>`
    ).join('') || `<th style="${border}">G</th><th style="${border}">F</th><th style="${border}">T</th>`;

    const buildRow = (rowLabel, fKey, gKey, tKey, bold = false) => {
      const cells = visibleDiscs.map(d => {
        const st = sc.disciplineStats[d.id] || {};
        return `<td style="${border};text-align:center;color:#111827;${bold ? 'font-weight:700' : ''}">${esc(st[gKey] ?? 0)}</td>` +
               `<td style="${border};text-align:center;color:#dc2626;${bold ? 'font-weight:700' : ''}">${esc(st[fKey] ?? 0)}</td>` +
               `<td style="${border};text-align:center;color:#15803d;font-weight:700">${esc(st[tKey] ?? 0)}</td>`;
      }).join('') || `<td style="${border};text-align:center">—</td><td style="${border};text-align:center">—</td><td style="${border};text-align:center">—</td>`;
      return `<tr><th style="${border};text-align:left;background:#f8fafc;white-space:nowrap;font-size:10px">${esc(rowLabel)}</th>${cells}</tr>`;
    };

    const composedRow = (() => {
      const cells = visibleDiscs.map(d => {
        const st = sc.disciplineStats[d.id] || {};
        const g = (Number(st.gLow) || 0) + (Number(st.gHigh) || 0);
        const f = (Number(st.fLow) || 0) + (Number(st.fHigh) || 0);
        const t = (Number(st.tLow) || 0) + (Number(st.tHigh) || 0);
        return `<td style="${border};text-align:center;color:#111827">${esc(g)}</td>` +
               `<td style="${border};text-align:center;color:#dc2626">${esc(f)}</td>` +
               `<td style="${border};text-align:center;color:#15803d;font-weight:700">${esc(t)}</td>`;
      }).join('') || `<td style="${border};text-align:center">—</td><td style="${border};text-align:center">—</td><td style="${border};text-align:center">—</td>`;
      return `<tr><th style="${border};text-align:left;background:#f8fafc;white-space:nowrap;font-size:10px">Ayant composé</th>${cells}</tr>`;
    })();

    return `
      <section class="synoptique-subcycle-block" style="margin-bottom:10px;break-inside:avoid">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:4px;font-size:11px">
          <strong style="color:#0f3d23">${esc(sc.label)} (${esc(levelsText)} — ${sc.existingClassCount} classe${sc.existingClassCount > 1 ? 's' : ''})</strong>
          <span>Ayant composé : <strong style="color:#111827">G : ${sc.composedBoys}</strong> | <strong style="color:#dc2626">F : ${sc.composedGirls}</strong> | <strong style="color:#15803d">Total : ${sc.composedTotal}</strong></span>
        </div>
        <div class="table-wrap">
          <table style="width:100%;border-collapse:collapse;font-size:10px">
            <thead>
              <tr>
                <th rowspan="2" style="${border};background:#f1f5f9;text-align:left;min-width:85px">Tranches / Taux</th>
                ${headCols}
              </tr>
              <tr>${fgtHeadCols}</tr>
            </thead>
            <tbody>
              ${composedRow}
              ${buildRow('Ayant eu la moyenne (≥ 5)', 'fHigh', 'gHigh', 'tHigh', false)}
              ${buildRow('% Ayant eu la moyenne', 'fPct', 'gPct', 'tPct', true)}
              ${buildRow("N'ayant pas eu la moyenne (< 5)", 'fLow', 'gLow', 'tLow', false)}
            </tbody>
          </table>
        </div>
        <div class="synoptique-comment-wrap" style="margin-top:4px">
          <label style="font-size:10px;font-weight:700;display:block;margin-bottom:2px">Commentaires :</label>
          ${editable
            ? `<textarea rows="2" class="synoptique-comment-box" data-syn-comment="${esc(sc.key)}" placeholder="Commentaires ${esc(sc.key)}...">${esc(commentVal)}</textarea>`
            : `<div class="synoptique-comment-static">${esc(commentVal) || '&nbsp;'}</div>`}
        </div>
      </section>
    `;
  }).join('') || '<div class="empty">Aucune classe existante avec des élèves ou des notes pour cette sélection.</div>';

  const generalObs = comments.general || '';

  return `
    <div class="landscape-sheet wide-sheet synoptique-sheet" style="background:#fff;color:#111827;padding:14px 16px;font-family:Arial,sans-serif">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px">
        <div style="font-size:9.5pt;line-height:1.35;font-weight:700">
          <div>Circonscription d'Éducation de Base de Bagré</div>
          <div>${isSingleSchool ? `École : ${esc(schoolName || '—')}` : `Nombre d'écoles : ${esc(computed.schoolCount)}`}</div>
          ${className ? `<div>Classe : ${esc(className)}</div>` : ''}
          <div>Année scolaire : ${esc(yearLabel || '—')}</div>
        </div>
        <div style="text-align:center;font-size:9.5pt;line-height:1.35;white-space:nowrap">
          <div style="font-weight:800">BURKINA FASO</div>
          <div><em>La Patrie ou la Mort, nous Vaincrons.</em></div>
          <div style="margin-top:4px;font-weight:700;border:1px solid #000;padding:2px 8px;display:inline-block">${className ? 'Synoptique de la classe' : "Synoptique de l'école"}</div>
        </div>
      </div>

      <h2 style="text-align:center;font-size:12.5pt;font-weight:800;text-transform:uppercase;margin:6px 0 8px;text-decoration:underline">
        ${className ? `SYNOPTIQUE DE LA CLASSE ${esc(className)} — ` : "SYNOPTIQUE DE L'ÉCOLE — "}RÉSULTATS DES ÉVALUATIONS HARMONISÉES DU ${esc(termOrdinal)} TRIMESTRE ${esc(yearLabel)}
      </h2>

      <div style="display:flex;justify-content:center;flex-wrap:wrap;gap:14px;border:1px solid #000;background:#f8fafc;padding:5px 10px;margin-bottom:10px;font-size:10pt">
        ${isSingleSchool
          ? `<span><strong>École :</strong> ${esc(schoolName || '—')}</span>`
          : `<span><strong>Nombre d'écoles :</strong> ${computed.schoolCount}</span>`}
        ${className ? `<span>| <strong>Classe :</strong> ${esc(className)}</span>` : ''}
        <span>| <strong>Nombre de classes existantes :</strong> ${computed.existingClassesCount}</span>
        <span>| <strong>Effectif des élèves ayant composé :</strong>
          <span style="color:#111827;font-weight:700">Garçons : ${computed.composedBoys}</span> ·
          <span style="color:#dc2626;font-weight:700">Filles : ${computed.composedGirls}</span> ·
          <span style="color:#15803d;font-weight:800">TOTAL : ${computed.composedTotal}</span>
        </span>
      </div>

      ${emptySubcycles.length && activeSubcycles.length ? `
        <div class="no-print" style="margin-bottom:8px;font-size:11px;color:#64748b">
          Sous-cycle(s) sans classe existante (masqué(s)) : ${esc(emptySubcycles.map(s => s.key).join(', '))}
        </div>` : ''}

      ${subcycleBlocks}

      <div class="synoptique-comment-wrap" style="margin-top:6px">
        <label style="font-size:10px;font-weight:800;text-transform:uppercase;display:block;margin-bottom:2px">OBSERVATIONS GÉNÉRALES :</label>
        ${editable
          ? `<textarea rows="2" class="synoptique-comment-box" data-syn-comment="general" placeholder="Observations générales...">${esc(generalObs)}</textarea>`
          : `<div class="synoptique-comment-static">${esc(generalObs) || '&nbsp;'}</div>`}
      </div>
    </div>
  `;
}

export function renderDisciplinesFilterBar(selectedDisciplines, evaluatedSubjectNormIds) {
  const { map: evaluatedMap } = normalizeEvaluatedMap(evaluatedSubjectNormIds);

  return `
    <div class="no-print synoptique-disciplines-bar" style="margin-top:10px;padding:10px 12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px">
      <div style="font-weight:700;font-size:12px;color:#0f3d23;margin-bottom:6px">⚙️ Choisir les disciplines (uniquement celles réellement évaluées) :</div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${SYNOPTIC_SUBCYCLES.map(sc => {
          const shown = evaluatedMap[sc.key] || [];
          if (!shown.length) {
            return `
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:11.5px">
                <strong style="min-width:48px;color:#1e3a8a">${esc(sc.key)} :</strong>
                <span style="color:#64748b">Aucune discipline évaluée pour ce trimestre.</span>
              </div>`;
          }
          const effectiveChecked = new Set(selectedSubjectIds(selectedDisciplines, sc.key, shown));
          return `
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:11.5px">
              <strong style="min-width:48px;color:#1e3a8a">${esc(sc.key)} :</strong>
              ${shown.map(d => `
                <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;background:#fff;padding:2px 7px;border:1px solid #cbd5e1;border-radius:6px">
                  <input type="checkbox" class="syn-disc-toggle" data-subcycle="${esc(sc.key)}" data-disc="${esc(d.id)}" ${effectiveChecked.has(d.id) ? 'checked' : ''}>
                  <span>${esc(d.name)}</span>
                </label>
              `).join('')}
            </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

export function wireSynoptiqueInteractiveControls({
  container,
  sheetSelector = '#synoptiqueSheet',
  scopeKey = 'default',
  commentScopeKey = 'default',
  getRenderArgs,
  pdfBtn,
  printBtn,
  excelBtn,
  previewBtn,
  filenameBase = 'tableau_synoptique'
}) {
  const sheetHost = container.querySelector(sheetSelector);
  const selectedDisciplines = loadSelectedDisciplines(scopeKey);
  const comments = loadSynoptiqueComments(commentScopeKey);

  function repaintSheet() {
    if (!sheetHost) return;
    const args = getRenderArgs();
    sheetHost.innerHTML = renderTableauSynoptiqueHTML({
      ...args,
      selectedDisciplines,
      comments,
      editable: true
    });
    wireCommentBoxes();
  }

  function wireCommentBoxes() {
    if (!sheetHost) return;
    sheetHost.querySelectorAll('.synoptique-comment-box').forEach(ta => {
      ta.addEventListener('input', () => {
        const key = ta.dataset.synComment;
        if (!key) return;
        comments[key] = ta.value;
        saveSynoptiqueComments(commentScopeKey, comments);
      });
    });
  }

  container.querySelectorAll('.syn-disc-toggle').forEach(cb => {
    cb.addEventListener('change', () => {
      const scKey = cb.dataset.subcycle;
      const discId = cb.dataset.disc;
      const renderArgs = getRenderArgs();
      const available = (renderArgs.computed && renderArgs.computed.subcycles || [])
        .find(sc => sc.key === scKey)?.disciplines || [];
      const list = new Set(selectedSubjectIds(selectedDisciplines, scKey, available));
      if (cb.checked) list.add(discId);
      else list.delete(discId);
      const order = available.map(subject => subject.id);
      selectedDisciplines[scKey] = order.filter(id => list.has(id));
      saveSelectedDisciplines(selectedDisciplines, scopeKey);
      repaintSheet();
    });
  });

  wireCommentBoxes();

  if (pdfBtn && sheetHost) {
    wirePDFExportButton(
      pdfBtn,
      () => sheetHost,
      () => `${filenameBase}.pdf`,
      { orientation: 'landscape', format: 'a4', margin: 6 }
    );
  }
  if (printBtn) {
    printBtn.addEventListener('click', printPage);
  }
  if (previewBtn && sheetHost) {
    previewBtn.addEventListener('click', () => {
      const args = getRenderArgs();
      const staticHtml = renderTableauSynoptiqueHTML({
        ...args,
        selectedDisciplines,
        comments,
        editable: false
      });
      openPreview({
        title: args.className ? 'Synoptique de la classe — Évaluations Harmonisées' : "Synoptique de l'école — Évaluations Harmonisées",
        html: staticHtml,
        onPrint: printPage,
        onCSV: () => exportTableauSynoptiqueXLSX({ ...args, selectedDisciplines, comments, filename: `${filenameBase}.xlsx` })
      });
    });
  }
  if (excelBtn) {
    excelBtn.addEventListener('click', () => {
      const args = getRenderArgs();
      exportTableauSynoptiqueXLSX({
        ...args,
        selectedDisciplines,
        comments,
        filename: `${filenameBase}.xlsx`
      });
    });
  }
}

export function exportTableauSynoptiqueXLSX({
  computed,
  selectedDisciplines,
  comments = {},
  activeSchoolYear = '',
  isSingleSchool = true,
  schoolName = '',
  className = '',
  signerTitle = "Le Directeur de l'École",
  filename = 'tableau_synoptique.xlsx'
}) {
  const termOrdinal = computed.term === 1 ? '1er' : computed.term === 2 ? '2e' : '3e';
  const sheets = [];
  const headerRows = [
    ["Circonscription d'Éducation de Base de Bagré"],
    [isSingleSchool ? `École : ${schoolName}` : `Nombre d'écoles : ${computed.schoolCount}`],
    ...(className ? [[`Classe : ${className}`]] : []),
    [`Année scolaire : ${activeSchoolYear || ''}`],
    [className
      ? `SYNOPTIQUE DE LA CLASSE ${className} — RÉSULTATS DES ÉVALUATIONS HARMONISÉES DU ${termOrdinal} TRIMESTRE ${activeSchoolYear || ''}`
      : `SYNOPTIQUE DE L'ÉCOLE — RÉSULTATS DES ÉVALUATIONS HARMONISÉES DU ${termOrdinal} TRIMESTRE ${activeSchoolYear || ''}`],
    [
      `Classes existantes : ${computed.existingClassesCount}`,
      `Composés G : ${computed.composedBoys}`,
      `F : ${computed.composedGirls}`,
      `TOTAL : ${computed.composedTotal}`
    ],
    []
  ];

  const activeSubcycles = (computed.subcycles || []).filter(sc => sc.existingClassCount > 0);
  const summaryRows = [...headerRows];

  activeSubcycles.forEach(sc => {
    const selectedIds = new Set(selectedSubjectIds(selectedDisciplines, sc.key, sc.disciplines));
    const visibleDiscs = sc.disciplines.filter(subject => selectedIds.has(subject.id));
    const discHeaders = ['Tranches / Taux'];
    const fgtHeaders = [''];
    visibleDiscs.forEach(d => {
      discHeaders.push(d.name || d.label, '', '');
      fgtHeaders.push('G', 'F', 'T');
    });

    const rowData = (label, fk, gk, tk) => {
      const r = [label];
      visibleDiscs.forEach(d => {
        const st = sc.disciplineStats[d.id] || {};
        r.push(st[gk] ?? 0, st[fk] ?? 0, st[tk] ?? 0);
      });
      return r;
    };

    const composedData = label => {
      const r = [label];
      visibleDiscs.forEach(d => {
        const st = sc.disciplineStats[d.id] || {};
        const g = (Number(st.gLow) || 0) + (Number(st.gHigh) || 0);
        const f = (Number(st.fLow) || 0) + (Number(st.fHigh) || 0);
        const t = (Number(st.tLow) || 0) + (Number(st.tHigh) || 0);
        r.push(g, f, t);
      });
      return r;
    };

    const block = [
      [`${sc.label} (${sc.existingLevels.join(' + ') || sc.key} — ${sc.existingClassCount} classes | G:${sc.composedBoys} F:${sc.composedGirls} T:${sc.composedTotal})`],
      discHeaders,
      fgtHeaders,
      composedData('Ayant composé'),
      rowData('Ayant eu la moyenne (≥ 5)', 'fHigh', 'gHigh', 'tHigh'),
      rowData('% Ayant eu la moyenne', 'fPct', 'gPct', 'tPct'),
      rowData("N'ayant pas eu la moyenne (< 5)", 'fLow', 'gLow', 'tLow'),
      ['Commentaires', comments[sc.key] || ''],
      []
    ];
    summaryRows.push(...block);
    sheets.push({ name: `Sous-cycle ${sc.key}`, rows: [...headerRows, ...block] });
  });

  summaryRows.push(['OBSERVATIONS GÉNÉRALES', comments.general || '']);
  summaryRows.push([]);
  summaryRows.push([signerTitle]);

  downloadXLSX(filename, [{ name: 'Synoptique', rows: summaryRows }, ...sheets]);
}
