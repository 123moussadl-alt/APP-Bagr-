/**
 * Tableau Synoptique des Résultats des Évaluations Harmonisées
 * Regroupement par sous-cycle (CP, CE, CM), calculé strictement sur les classes existantes.
 * Utilisé par : Directeur, Encadreur pédagogique et Chef de la CEB.
 */

import { esc, normalizeNotes } from './format.js';
import { sortStudents } from './students.js';
import { computeComposedDefaults } from './effectifs.js';
import { filterExistingClasses } from './synthese-ecole.js';
import { downloadXLSX, printPage, wirePDFExportButton } from './export.js';
import { openPreview } from './preview.js';

export const SYNOPTIC_SUBCYCLES = [
  {
    key: 'CP',
    label: 'SOUS-CYCLE CP',
    levels: ['CP1', 'CP2'],
    disciplines: [
      { id: 'LECTURE', label: 'LECTURE', exact: ['lecture', 'lecture courante'], aliases: ['lecture', 'francais'] },
      { id: 'CALCUL', label: 'CALCUL', exact: ['calcul', 'mathematiques', 'maths', 'math', 'arithmetique'], aliases: ['calcul', 'mathematique', 'arithmetique', 'operations', 'probleme'] },
      { id: 'LANGAGE', label: 'LANGAGE', exact: ['langage', 'expression orale'], aliases: ['langage', 'expression orale', 'communication'] },
      { id: 'EXERCICES_OBS', label: "EXERCICES D'OBS./SENSORIELS", exact: ["exercices d'observation", 'exercices sensoriels', 'exercices d obs', "exercices d'obs", 'observation', 'exercices sensoriel'], aliases: ['sensoriel', "exercices d'obs", 'exercices d obs', 'observation', 'eveil'] },
      { id: 'ECRITURE', label: 'ÉCRITURE', exact: ['ecriture', 'graphisme', 'copie'], aliases: ['ecriture', 'graphisme', 'copie'] },
      { id: 'ECM', label: 'ÉDUCATION CIVIQUE ET MORALE', exact: ['education civique et morale', 'ecm', 'education civique', 'morale'], aliases: ['civique', 'morale', 'ecm', 'civisme'] }
    ]
  },
  {
    key: 'CE',
    label: 'SOUS-CYCLE CE',
    levels: ['CE1', 'CE2'],
    disciplines: [
      { id: 'LECTURE', label: 'LECTURE', exact: ['lecture', 'lecture courante'], aliases: ['lecture'] },
      { id: 'OPERATIONS', label: 'OPÉRATIONS', exact: ['operations', 'operation'], aliases: ['operation', 'calcul'] },
      { id: 'PROBLEME', label: 'PROBLÈME', exact: ['probleme', 'problemes', 'resolution de probleme'], aliases: ['probleme'] },
      { id: 'GRAMMAIRE', label: 'GRAMMAIRE', exact: ['grammaire'], aliases: ['grammaire'] },
      { id: 'CONJUGAISON', label: 'CONJUGAISON', exact: ['conjugaison'], aliases: ['conjugaison'] },
      { id: 'ORTHOGRAPHE', label: 'ORTHOGRAPHE', exact: ['orthographe', 'dictee'], aliases: ['orthographe', 'dictee'] },
      { id: 'EXP_ECRITE', label: 'EXP. ÉCRITE', exact: ['expression ecrite', 'exp ecrite', 'exp. ecrite'], aliases: ['expression ecrite', 'exp ecrite', 'redaction'] },
      { id: 'HIST_GEO', label: 'HIST.-GÉO', exact: ['histoire geographie', 'histoire-geographie', 'hist-geo', 'hist.-geo', 'hist geo', 'histoire', 'geographie'], aliases: ['histoire', 'geographie', 'hist geo', 'hist-geo'] },
      { id: 'OBSERVATION', label: 'OBSERVATION', exact: ['observation', "sciences d'observation", 'sciences', 'eveil'], aliases: ['observation', 'science', 'eveil'] },
      { id: 'VOCABULAIRE', label: 'VOCABULAIRE', exact: ['vocabulaire', 'lexique'], aliases: ['vocabulaire', 'lexique'] },
      { id: 'ANGLAIS', label: 'ANGLAIS', exact: ['anglais', 'english'], aliases: ['anglais', 'english'] },
      { id: 'ECM', label: 'ÉDUCATION CIVIQUE ET MORALE', exact: ['education civique et morale', 'ecm', 'education civique', 'morale'], aliases: ['civique', 'morale', 'ecm', 'civisme'] }
    ]
  },
  {
    key: 'CM',
    label: 'SOUS-CYCLE CM',
    levels: ['CM1', 'CM2'],
    disciplines: [
      { id: 'LECTURE', label: 'LECTURE', exact: ['lecture', 'lecture courante'], aliases: ['lecture'] },
      { id: 'OPERATIONS', label: 'OPÉRATIONS', exact: ['operations', 'operation'], aliases: ['operation', 'calcul'] },
      { id: 'PROBLEME', label: 'PROBLÈME', exact: ['probleme', 'problemes', 'resolution de probleme'], aliases: ['probleme'] },
      { id: 'ETUDE_TEXTE', label: 'ÉTUDE DE TEXTE', exact: ['etude de texte', 'comprehension de texte'], aliases: ['etude de texte', 'comprehension'] },
      { id: 'HIST_GEO', label: 'HIST.-GÉO', exact: ['histoire geographie', 'histoire-geographie', 'hist-geo', 'hist.-geo', 'hist geo', 'histoire', 'geographie'], aliases: ['histoire', 'geographie', 'hist geo', 'hist-geo'] },
      { id: 'SCIENCES', label: 'SCIENCES', exact: ['sciences', "sciences d'observation", 'svt', 'eveil / sciences', 'observation'], aliases: ['science', 'observation', 'eveil', 'svt'] },
      { id: 'REDACTION', label: 'RÉDACTION', exact: ['redaction', 'expression ecrite', 'composition francaise'], aliases: ['redaction', 'expression ecrite'] },
      { id: 'ANGLAIS', label: 'ANGLAIS', exact: ['anglais', 'english'], aliases: ['anglais', 'english'] },
      { id: 'ECM', label: 'ÉDUCATION CIVIQUE ET MORALE', exact: ['education civique et morale', 'ecm', 'education civique', 'morale'], aliases: ['civique', 'morale', 'ecm', 'civisme'] }
    ]
  }
];

const DISC_STORAGE_KEY = 'educ_synoptique_disciplines_v1';
const COMMENT_STORAGE_PREFIX = 'educ_synoptique_comments_v1_';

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

function matchSubjectToDiscipline(subjectName, disciplines) {
  const n = normText(subjectName);
  if (!n) return null;
  for (const d of disciplines) {
    if (d.exact.some(ex => normText(ex) === n)) return d.id;
  }
  for (const d of disciplines) {
    if (d.aliases.some(al => {
      const na = normText(al);
      return na.length >= 4 && (n.includes(na) || na.includes(n));
    })) {
      return d.id;
    }
  }
  return null;
}

/**
 * Détermine, à partir des classes déjà chargées, les disciplines qui ont
 * réellement une note enregistrée pour le trimestre demandé.
 * Retourne `{ CP: Set<discId>, CE: Set<discId>, CM: Set<discId> }`.
 * 100 % synchrone — aucune requête Supabase supplémentaire, aucun Promise.
 */
export function computeEvaluatedDisciplines(classesData, term) {
  const map = {};
  SYNOPTIC_SUBCYCLES.forEach(sc => { map[sc.key] = new Set(); });
  const existing = filterExistingClasses(toList(classesData));
  existing.forEach(cd => {
    const scKey = subcycleKeyForClass(cd.cls);
    const sc = SYNOPTIC_SUBCYCLES.find(item => item.key === scKey);
    if (!sc) return;
    const subjectById = new Map();
    toList(cd.subjects).forEach(sub => {
      if (!sub || sub.id == null) return;
      subjectById.set(String(sub.id), sub);
    });
    toList(cd.notes).forEach(n => {
      if (!n || typeof n !== 'object') return;
      const termVal = n.trimestre !== undefined ? n.trimestre : n.term;
      if (String(termVal) !== String(term)) return;
      const noteVal = n.note !== undefined ? n.note : n.valeur;
      if (gradeNumber(noteVal) == null) return;
      const mid = n.matiere_id !== undefined ? n.matiere_id : (n.subject_id !== undefined ? n.subject_id : n.matiere);
      if (mid == null || mid === '') return;
      const sub = subjectById.get(String(mid));
      const candidateName = sub && sub.name ? sub.name : String(mid);
      const discId = matchSubjectToDiscipline(candidateName, sc.disciplines);
      if (discId) map[scKey].add(discId);
    });
  });
  return map;
}

function normalizeEvaluatedMap(evaluated) {
  const map = {};
  SYNOPTIC_SUBCYCLES.forEach(sc => { map[sc.key] = new Set(); });
  if (!evaluated) return { map, provided: false };
  if (Array.isArray(evaluated) || evaluated instanceof Set) {
    toList(evaluated).forEach(raw => {
      const n = normText(raw);
      if (!n) return;
      SYNOPTIC_SUBCYCLES.forEach(sc => {
        sc.disciplines.forEach(d => {
          if (normText(d.label) === n || normText(d.id) === n) map[sc.key].add(d.id);
        });
      });
    });
    return { map, provided: true };
  }
  if (typeof evaluated === 'object') {
    SYNOPTIC_SUBCYCLES.forEach(sc => {
      toList(evaluated[sc.key]).forEach(id => {
        if (id != null) map[sc.key].add(String(id));
      });
    });
    return { map, provided: true };
  }
  return { map, provided: false };
}

export function loadSelectedDisciplines(scopeKey = 'default') {
  const defaults = {};
  SYNOPTIC_SUBCYCLES.forEach(sc => {
    defaults[sc.key] = sc.disciplines.map(d => d.id);
  });
  try {
    const raw = localStorage.getItem(`${DISC_STORAGE_KEY}_${scopeKey}`) || localStorage.getItem(DISC_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const out = {};
    SYNOPTIC_SUBCYCLES.forEach(sc => {
      const validIds = new Set(sc.disciplines.map(d => d.id));
      const arr = Array.isArray(parsed?.[sc.key]) ? parsed[sc.key].filter(id => validIds.has(id)) : null;
      out[sc.key] = arr || defaults[sc.key];
    });
    return out;
  } catch (_) {
    return defaults;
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
    const { data, error } = await table(slice);
    if (error) throw error;
    if (Array.isArray(data)) results.push(...data);
  }
  return results;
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

  const [studentRows, subjectRows, noteRows] = await Promise.all([
    fetchInChunks(slice => supabase.from('students').select('*').in('class_id', slice), 'class_id', classIds),
    fetchInChunks(slice => supabase.from('matieres').select('*').in('class_id', slice), 'class_id', classIds),
    fetchInChunks(slice => supabase.from('notes').select('*').in('classe_id', slice), 'classe_id', classIds)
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

  const notesByClass = new Map();
  noteRows.forEach(n => {
    const cid = String(n.classe_id || n.class_id || '');
    if (!cid) return;
    if (!notesByClass.has(cid)) notesByClass.set(cid, []);
    notesByClass.get(cid).push(n);
  });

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
      notes: normalizeNotes(notesByClass.get(cid) || [])
    };
  });

  return { schools: schoolsRows, classesData };
}

function dedupeTermNotes(notes, term) {
  const map = new Map();
  (normalizeNotes(notes) || []).forEach(n => {
    if (String(n.trimestre) !== String(term)) return;
    if (gradeNumber(n.note) == null) return;
    const sid = n.eleve_id;
    const mid = n.matiere_id;
    if (sid == null || mid == null || sid === '' || mid === '') return;
    const key = `${String(sid)}_${String(mid)}`;
    map.set(key, n);
  });
  return map;
}

function formatPctClean(num, den) {
  if (!den || den <= 0) return '—';
  const pct = Math.round((num / den) * 1000) / 10;
  if (!Number.isFinite(pct)) return '—';
  return pct.toFixed(1).replace('.', ',') + '%';
}

export function computeTableauSynoptique({ schools = [], classesData = [], term = 1 }) {
  const existingClasses = filterExistingClasses(classesData);
  const existingSchoolIds = new Set(existingClasses.map(c => String(c.cls.school_id || '')).filter(Boolean));

  let totalComposedBoys = 0;
  let totalComposedGirls = 0;

  existingClasses.forEach(cd => {
    const composed = computeComposedDefaults(cd.students, cd.notes, term);
    totalComposedBoys += composed.composeGarcons || 0;
    totalComposedGirls += composed.composeFilles || 0;
  });

  const subcycles = SYNOPTIC_SUBCYCLES.map(sc => {
    const scClasses = existingClasses.filter(cd => subcycleKeyForClass(cd.cls) === sc.key);
    let scComposedBoys = 0;
    let scComposedGirls = 0;
    scClasses.forEach(cd => {
      const composed = computeComposedDefaults(cd.students, cd.notes, term);
      scComposedBoys += composed.composeGarcons || 0;
      scComposedGirls += composed.composeFilles || 0;
    });

    const levelSet = [...new Set(scClasses.map(cd => extractClassLevel(cd.cls)).filter(Boolean))];
    const disciplineStats = {};
    sc.disciplines.forEach(d => {
      disciplineStats[d.id] = {
        id: d.id,
        label: d.label,
        fLow: 0, gLow: 0, tLow: 0,
        fHigh: 0, gHigh: 0, tHigh: 0,
        fPct: '—', gPct: '—', tPct: '—',
        fPctNum: null, gPctNum: null, tPctNum: null
      };
    });

    scClasses.forEach(cd => {
      const noteMap = dedupeTermNotes(cd.notes, term);
      // Map each subject id in this class to an authorized discipline in this subcycle
      const subjectsByDisc = new Map();
      (cd.subjects || []).forEach(sub => {
        const discId = matchSubjectToDiscipline(sub.name, sc.disciplines);
        if (!discId) return;
        if (!subjectsByDisc.has(discId)) subjectsByDisc.set(discId, []);
        subjectsByDisc.get(discId).push(sub);
      });

      const activeStudents = (cd.students || []).filter(isActiveStudent);
      subjectsByDisc.forEach((matchedSubs, discId) => {
        const bucket = disciplineStats[discId];
        if (!bucket) return;

        activeStudents.forEach(student => {
          let sum10 = 0;
          let count = 0;
          matchedSubs.forEach(sub => {
            const nr = noteMap.get(`${String(student.id)}_${String(sub.id)}`);
            if (!nr) return;
            const raw = gradeNumber(nr.note);
            if (raw == null) return;
            const max = Number.parseFloat(sub.max) || 10;
            const scoreOn10 = (raw / (max > 0 ? max : 10)) * 10;
            sum10 += scoreOn10;
            count += 1;
          });
          if (!count) return;
          const avg10 = sum10 / count;
          const gender = normText(student.gender || student.sexe).toUpperCase();
          const isLow = avg10 < 5;

          if (isLow) {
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

    sc.disciplines.forEach(d => {
      const b = disciplineStats[d.id];
      const fDen = b.fLow + b.fHigh;
      const gDen = b.gLow + b.gHigh;
      const tDen = b.tLow + b.tHigh;
      b.fPct = formatPctClean(b.fHigh, fDen);
      b.gPct = formatPctClean(b.gHigh, gDen);
      b.tPct = formatPctClean(b.tHigh, tDen);
      b.fPctNum = fDen > 0 ? Math.round((b.fHigh / fDen) * 1000) / 10 : null;
      b.gPctNum = gDen > 0 ? Math.round((b.gHigh / gDen) * 1000) / 10 : null;
      b.tPctNum = tDen > 0 ? Math.round((b.tHigh / tDen) * 1000) / 10 : null;
    });

    return {
      key: sc.key,
      label: sc.label,
      existingClassCount: scClasses.length,
      existingLevels: levelSet,
      composedBoys: scComposedBoys,
      composedGirls: scComposedGirls,
      composedTotal: scComposedBoys + scComposedGirls,
      disciplines: sc.disciplines,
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

export function renderTableauSynoptiqueHTML({
  computed,
  selectedDisciplines,
  comments = {},
  activeSchoolYear = '',
  isSingleSchool = true,
  schoolName = '',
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
    const rawSelected = selectedDisciplines && selectedDisciplines[sc.key] != null
      ? toList(selectedDisciplines[sc.key])
      : sc.disciplines.map(d => d.id);
    const allowedIds = new Set(rawSelected);
    const evalSet = evaluatedProvided ? (evaluatedMap[sc.key] || new Set()) : new Set();
    const visibleDiscs = sc.disciplines.filter(d => allowedIds.has(d.id) && evalSet.has(d.id));
    const levelsText = sc.existingLevels.length ? sc.existingLevels.join(' + ') : sc.key;
    const commentVal = comments[sc.key] || '';

    const headCols = visibleDiscs.map(d =>
      `<th colspan="3" style="${border};background:#f1f5f9;text-align:center;font-size:9.5px;line-height:1.2">${esc(d.label)}</th>`
    ).join('') || `<th colspan="3" style="${border};background:#f1f5f9;text-align:center">Aucune discipline cochée</th>`;

    const fgtHeadCols = visibleDiscs.map(() =>
      `<th style="${border};background:#f8fafc;text-align:center;color:#dc2626;width:28px">F</th>` +
      `<th style="${border};background:#f8fafc;text-align:center;color:#111827;width:28px">G</th>` +
      `<th style="${border};background:#f8fafc;text-align:center;color:#16a34a;font-weight:800;width:30px">T</th>`
    ).join('') || `<th style="${border}">F</th><th style="${border}">G</th><th style="${border}">T</th>`;

    const buildRow = (rowLabel, fKey, gKey, tKey, bold = false) => {
      const cells = visibleDiscs.map(d => {
        const st = sc.disciplineStats[d.id] || {};
        return `<td style="${border};text-align:center;color:#dc2626;${bold ? 'font-weight:700' : ''}">${esc(st[fKey] ?? 0)}</td>` +
               `<td style="${border};text-align:center;color:#111827;${bold ? 'font-weight:700' : ''}">${esc(st[gKey] ?? 0)}</td>` +
               `<td style="${border};text-align:center;color:#16a34a;font-weight:700">${esc(st[tKey] ?? 0)}</td>`;
      }).join('') || `<td style="${border};text-align:center">—</td><td style="${border};text-align:center">—</td><td style="${border};text-align:center">—</td>`;
      return `<tr><th style="${border};text-align:left;background:#f8fafc;white-space:nowrap;font-size:10px">${esc(rowLabel)}</th>${cells}</tr>`;
    };

    return `
      <section class="synoptique-subcycle-block" style="margin-bottom:10px;break-inside:avoid">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:4px;font-size:11px">
          <strong style="color:#0f3d23">${esc(sc.label)} (${esc(levelsText)} — ${sc.existingClassCount} classe${sc.existingClassCount > 1 ? 's' : ''})</strong>
          <span>Effectif composé : <strong style="color:#111827">G : ${sc.composedBoys}</strong> | <strong style="color:#dc2626">F : ${sc.composedGirls}</strong> | <strong style="color:#16a34a">Total : ${sc.composedTotal}</strong></span>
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
              ${buildRow('(0 - 4,99)', 'fLow', 'gLow', 'tLow', false)}
              ${buildRow('(5 - 10)', 'fHigh', 'gHigh', 'tHigh', false)}
              ${buildRow('% 5 - 10', 'fPct', 'gPct', 'tPct', true)}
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
          <div>CEB DE BAGRÉ</div>
          <div>${isSingleSchool ? `École : ${esc(schoolName || '—')}` : `Nombre d'écoles : ${esc(computed.schoolCount)}`}</div>
          <div>Année scolaire : ${esc(yearLabel || '—')}</div>
        </div>
        <div style="text-align:center;font-size:9.5pt;line-height:1.35;white-space:nowrap">
          <div style="font-weight:800">BURKINA FASO</div>
          <div><em>La Patrie ou la Mort, nous Vaincrons.</em></div>
          <div style="margin-top:4px;font-weight:700;border:1px solid #000;padding:2px 8px;display:inline-block">Canevas niveau CEB</div>
        </div>
      </div>

      <h2 style="text-align:center;font-size:12.5pt;font-weight:800;text-transform:uppercase;margin:6px 0 8px;text-decoration:underline">
        TABLEAU SYNOPTIQUE DES RÉSULTATS DES ÉVALUATIONS HARMONISÉES DU ${esc(termOrdinal)} TRIMESTRE ${esc(yearLabel)}
      </h2>

      <div style="display:flex;justify-content:center;flex-wrap:wrap;gap:14px;border:1px solid #000;background:#f8fafc;padding:5px 10px;margin-bottom:10px;font-size:10pt">
        ${isSingleSchool
          ? `<span><strong>École :</strong> ${esc(schoolName || '—')}</span>`
          : `<span><strong>Nombre d'écoles :</strong> ${computed.schoolCount}</span>`}
        <span>| <strong>Nombre de classes existantes :</strong> ${computed.existingClassesCount}</span>
        <span>| <strong>Effectif des élèves ayant composé :</strong>
          <span style="color:#111827;font-weight:700">Garçons : ${computed.composedBoys}</span> ·
          <span style="color:#dc2626;font-weight:700">Filles : ${computed.composedGirls}</span> ·
          <span style="color:#16a34a;font-weight:800">TOTAL : ${computed.composedTotal}</span>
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
  // Normalise l'entrée (Set, objet { CP: Set }, tableau de noms/ids…) en
  // { CP: Set<discId>, CE: Set, CM: Set } afin de ne jamais itérer un Promise.
  const { map: evaluatedMap } = normalizeEvaluatedMap(evaluatedSubjectNormIds);

  return `
    <div class="no-print synoptique-disciplines-bar" style="margin-top:10px;padding:10px 12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px">
      <div style="font-weight:700;font-size:12px;color:#0f3d23;margin-bottom:6px">⚙️ Choisir les disciplines (uniquement celles réellement évaluées) :</div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${SYNOPTIC_SUBCYCLES.map(sc => {
          const evaluatedSet = evaluatedMap[sc.key] || new Set();
          const shown = sc.disciplines.filter(d => evaluatedSet.has(d.id));
          if (!shown.length) {
            return `
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:11.5px">
                <strong style="min-width:48px;color:#1e3a8a">${esc(sc.key)} :</strong>
                <span style="color:#64748b">Aucune discipline évaluée pour ce trimestre.</span>
              </div>`;
          }
          const hasSavedSelection = Array.isArray(selectedDisciplines && selectedDisciplines[sc.key]);
          const saved = toList(selectedDisciplines && selectedDisciplines[sc.key]);
          // An empty saved array means the user explicitly unchecked every option.
          const effectiveChecked = hasSavedSelection
            ? new Set(shown.filter(d => saved.includes(d.id)).map(d => d.id))
            : new Set(shown.map(d => d.id));
          return `
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:11.5px">
              <strong style="min-width:48px;color:#1e3a8a">${esc(sc.key)} :</strong>
              ${shown.map(d => `
                <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;background:#fff;padding:2px 7px;border:1px solid #cbd5e1;border-radius:6px">
                  <input type="checkbox" class="syn-disc-toggle" data-subcycle="${esc(sc.key)}" data-disc="${esc(d.id)}" ${effectiveChecked.has(d.id) ? 'checked' : ''}>
                  <span>${esc(d.label)}</span>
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
      const list = new Set(selectedDisciplines[scKey] || []);
      if (cb.checked) list.add(discId);
      else list.delete(discId);
      const order = (SYNOPTIC_SUBCYCLES.find(s => s.key === scKey)?.disciplines || []).map(d => d.id);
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
        title: 'Tableau Synoptique — Évaluations Harmonisées',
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
  signerTitle = "Le Directeur de l'École",
  filename = 'tableau_synoptique.xlsx'
}) {
  const termOrdinal = computed.term === 1 ? '1er' : computed.term === 2 ? '2e' : '3e';
  const sheets = [];
  const headerRows = [
    ['CEB DE BAGRÉ'],
    [isSingleSchool ? `École : ${schoolName}` : `Nombre d'écoles : ${computed.schoolCount}`],
    [`Année scolaire : ${activeSchoolYear || ''}`],
    [`TABLEAU SYNOPTIQUE DES RÉSULTATS DES ÉVALUATIONS HARMONISÉES DU ${termOrdinal} TRIMESTRE ${activeSchoolYear || ''}`],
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
    const allowedIds = new Set((selectedDisciplines && selectedDisciplines[sc.key]) || sc.disciplines.map(d => d.id));
    const visibleDiscs = sc.disciplines.filter(d => allowedIds.has(d.id));
    const discHeaders = ['Tranches / Taux'];
    const fgtHeaders = [''];
    visibleDiscs.forEach(d => {
      discHeaders.push(d.label, '', '');
      fgtHeaders.push('F', 'G', 'T');
    });

    const rowData = (label, fk, gk, tk) => {
      const r = [label];
      visibleDiscs.forEach(d => {
        const st = sc.disciplineStats[d.id] || {};
        r.push(st[fk] ?? 0, st[gk] ?? 0, st[tk] ?? 0);
      });
      return r;
    };

    const block = [
      [`${sc.label} (${sc.existingLevels.join(' + ') || sc.key} — ${sc.existingClassCount} classes | G:${sc.composedBoys} F:${sc.composedGirls} T:${sc.composedTotal})`],
      discHeaders,
      fgtHeaders,
      rowData('(0 - 4,99)', 'fLow', 'gLow', 'tLow'),
      rowData('(5 - 10)', 'fHigh', 'gHigh', 'tHigh'),
      rowData('% 5 - 10', 'fPct', 'gPct', 'tPct'),
      ['Commentaires', comments[sc.key] || ''],
      []
    ];
    summaryRows.push(...block);
    sheets.push({ name: `Sous-cycle ${sc.key}`, rows: [...headerRows, ...block] });
  });

  summaryRows.push(['OBSERVATIONS GÉNÉRALES', comments.general || '']);
  summaryRows.push([]);
  summaryRows.push([signerTitle]);

  downloadXLSX(filename, [{ name: 'Tableau Synoptique', rows: summaryRows }, ...sheets]);
}
