/**
 * Calculs de résultats (moyennes, taux de réussite) partagés.
 * Utilise la table public.notes (eleve_id, matiere_id, trimestre, note)
 * et les barèmes de public.matieres (ou classes.subjects à défaut).
 */

import { normalizeNotes } from './format.js';
import { isActiveStudent, isStudentDeces, sortStudents } from './students.js';

/**
 * Charge les notes d'une classe quel que soit l'alias de colonne utilisé
 * (`classe_id` ou `class_id`). Une requête sur le mauvais alias renvoyait zéro
 * ligne : la moyenne annuelle et les bulletins semblaient vides.
 */
async function loadClassNotes(supabase, classId) {
  if (classId == null) return [];
  const attempts = [
    query => query.eq('classe_id', classId),
    query => query.eq('class_id', classId),
    query => query.or(`classe_id.eq.${classId},class_id.eq.${classId}`)
  ];
  let fallback = [];
  for (const apply of attempts) {
    try {
      const { data, error } = await apply(supabase.from('notes').select('*'));
      if (error) continue;
      if (data && data.length) return data;
      fallback = data || fallback;
    } catch (error) { /* alias suivant */ }
  }
  return fallback;
}

function summarize(avgs) {
  if (!avgs.length) return { avg: null, passRate: 0, high: null, low: null, count: 0 };
  const avg = avgs.reduce((a, b) => a + b, 0) / avgs.length;
  const passRate = Math.round((avgs.filter(v => v >= 5).length / avgs.length) * 1000) / 10;
  return {
    avg: Math.round(avg * 100) / 100,
    passRate,
    high: Math.round(Math.max(...avgs) * 100) / 100,
    low: Math.round(Math.min(...avgs) * 100) / 100,
    count: avgs.length
  };
}

export async function getClassResult(supabase, cls, students) {
  let subjects = (cls.subjects || []).map(s => ({ id: s.id, max: s.max, coef: s.coef || 1 }));
  let notes = [];
  // Les matières et les notes sont indépendantes.
  const [matieresResult, notesRows] = await Promise.all([
    supabase.from('matieres').select('*').eq('class_id', cls.id).then(result => result, () => null),
    students.length ? loadClassNotes(supabase, cls.id) : Promise.resolve([])
  ]);
  const matieres = matieresResult && matieresResult.data;
  if (matieres && matieres.length > 0) {
    subjects = matieres.map(m => ({ id: m.id, max: m.bareme, coef: m.coefficient != null ? m.coefficient : 1 }));
  }
  notes = normalizeNotes(notesRows);

  const activeStudents = students.filter(isActiveStudent);

  const terms = {};
  for (const term of [1, 2, 3]) {
    const avgs = [];
    activeStudents.forEach(s => {
      let sumPN = 0, sumCoef = 0, count = 0;
      notes.filter(n => n.eleve_id === s.id && n.trimestre === term && n.note != null).forEach(n => {
        const sub = subjects.find(x => x.id === n.matiere_id);
        const max = sub ? (parseFloat(sub.max) || 10) : 10;
        const coef = sub ? (parseFloat(sub.coef) || 1) : 1;
        sumPN += (parseFloat(n.note) / max) * coef;
        sumCoef += coef;
        count++;
      });
      if (count > 0 && sumCoef > 0) avgs.push((sumPN / sumCoef) * 10);
    });
    terms[term] = summarize(avgs);
  }

  const annualAvgs = [1, 2, 3].map(t => terms[t].avg).filter(v => v != null);
  const annualAvg = annualAvgs.length ? Math.round((annualAvgs.reduce((a, b) => a + b, 0) / annualAvgs.length) * 100) / 100 : null;

  return {
    cls,
    boys: activeStudents.filter(s => s.gender === 'M').length,
    girls: activeStudents.filter(s => s.gender === 'F').length,
    total: activeStudents.length,
    terms,
    annualAvg
  };
}

export function rankSuffix(rank, isGirl, tie) {
  let s = rank === 1 ? (isGirl ? 'ère' : 'er') : 'e';
  if (tie) s += ' ex';
  return rank + s;
}

export async function getStudentAnnual(supabase, cls, students) {
  let subjects = (cls.subjects || []).map(s => ({ id: s.id, max: s.max, coef: s.coef || 1 }));
  let notes = [];
  // Les deux requêtes sont indépendantes : une seule attente réseau.
  const [matieresResult, notesRows] = await Promise.all([
    supabase.from('matieres').select('*').eq('class_id', cls.id).then(result => result, () => null),
    loadClassNotes(supabase, cls.id)
  ]);
  const matieres = matieresResult && matieresResult.data;
  if (matieres && matieres.length) {
    subjects = matieres.map(m => ({ id: m.id, max: m.bareme, coef: m.coefficient != null ? m.coefficient : 1 }));
  }
  notes = normalizeNotes(notesRows);

  const list = sortStudents(students || []);
  const result = list.map(s => {
    const termAvg = (term) => {
      let sumPN = 0, sumCoef = 0, count = 0;
      notes.filter(n => n.eleve_id === s.id && n.trimestre === term && n.note != null).forEach(n => {
        const sub = subjects.find(x => x.id === n.matiere_id);
        const max = sub ? (parseFloat(sub.max) || 10) : 10;
        const coef = sub ? (parseFloat(sub.coef) || 1) : 1;
        sumPN += (parseFloat(n.note) / max) * coef;
        sumCoef += coef;
        count++;
      });
      return (count > 0 && sumCoef > 0) ? (sumPN / sumCoef * 10) : null;
    };
    const t1 = termAvg(1), t2 = termAvg(2), t3 = termAvg(3);
    const deces = isStudentDeces(s);
    const abandon = !deces && s.status === 'A';
    const inactive = abandon || deces;
    const avail = inactive ? [] : [t1, t2, t3].filter(v => v != null);
    const annual = inactive ? 0 : (avail.length ? avail.reduce((a, b) => a + b, 0) / avail.length : null);
    const round = (v) => v != null ? Math.round(v * 100) / 100 : null;
    return { s, t1: round(t1), t2: round(t2), t3: round(t3), annual: round(annual), abandon, deces, isGirl: s.gender === 'F' };
  });

  const graded = result.filter(x => x.annual != null && !x.abandon && !x.deces);
  const sorted = [...graded].sort((a, b) => b.annual - a.annual);
  const rankMap = {};
  const cnt = {};
  graded.forEach(x => { const k = x.annual.toFixed(4); cnt[k] = (cnt[k] || 0) + 1; });
  let last = null, rank = 0;
  sorted.forEach((x, i) => {
    const k = x.annual.toFixed(4);
    if (last === null || k !== last) { rank = i + 1; last = k; }
    rankMap[x.s.id] = { rank, tie: (cnt[k] || 0) > 1 };
  });

  return result.map(x => ({ ...x, rankInfo: x.abandon || x.deces ? null : (rankMap[x.s.id] || null) }));
}