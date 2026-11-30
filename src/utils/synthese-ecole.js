import { esc, normalizeNotes } from './format.js';
import { sortStudents } from './students.js';
import { computeSubjectRows } from './synthese.js';
import { computeEffectifDefaults, loadEffectifs } from './effectifs.js';
import { signatureBlockHTML } from './signature.js';

export const SCHOOL_LEVELS = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];

export async function loadSchoolTermData(supabase, schoolId) {
  const [schoolResult, classesResult] = await Promise.all([
    supabase.from('schools').select('id,name').eq('id', schoolId).single(),
    supabase.from('classes').select('*').eq('school_id', schoolId).order('level').order('name')
  ]);
  if (schoolResult.error) throw schoolResult.error;
  if (classesResult.error) throw classesResult.error;

  const classesData = await Promise.all((classesResult.data || []).map(async cls => {
    const [studentsResult, subjectsResult, notesResult] = await Promise.all([
      supabase.from('students').select('*').eq('class_id', cls.id),
      supabase.from('matieres').select('*').eq('class_id', cls.id),
      supabase.from('notes').select('*').eq('classe_id', cls.id)
    ]);
    if (studentsResult.error) throw studentsResult.error;
    if (subjectsResult.error) throw subjectsResult.error;
    if (notesResult.error) throw notesResult.error;

    const subjects = subjectsResult.data && subjectsResult.data.length
      ? subjectsResult.data.map(subject => ({
        id: subject.id,
        name: String(subject.nom || subject.name || '').trim(),
        max: subject.bareme,
        coef: subject.coefficient != null ? subject.coefficient : 1
      }))
      : (cls.subjects || []).map(subject => ({
        id: subject.id,
        name: String(subject.name || subject.nom || '').trim(),
        max: subject.max,
        coef: subject.coef || 1
      }));

    const students = sortStudents(studentsResult.data || []);
    const notes = normalizeNotes(notesResult.data || []);
    const effectifsByTerm = {};
    for (let term = 1; term <= 3; term++) {
      effectifsByTerm[term] = await loadEffectifs(supabase, cls.id, term, computeEffectifDefaults(students, notes, term));
    }
    return { cls, students, subjects, notes, effectifsByTerm };
  }));
  return { school: schoolResult.data, classesData };
}

function termStudentAverages(classData, term) {
  const notes = normalizeNotes(classData.notes);
  return classData.students.map(student => {
    if (student.status === 'A') return { student, composed: false, average: null };
    const subjectNotes = notes.filter(note => note.eleve_id === student.id && note.trimestre === term);
    const composed = subjectNotes.some(note => note.note != null && note.note !== '');
    let weightedTotal = 0;
    let totalCoefficient = 0;
    classData.subjects.forEach(subject => {
      const note = subjectNotes.find(row => row.matiere_id === subject.id);
      if (!note || note.note == null || note.note === '') return;
      const value = Number.parseFloat(note.note);
      if (!Number.isFinite(value)) return;
      weightedTotal += (value / (Number.parseFloat(subject.max) || 10)) * (Number.parseFloat(subject.coef) || 1);
      totalCoefficient += Number.parseFloat(subject.coef) || 1;
    });
    const average = totalCoefficient
      ? weightedTotal / totalCoefficient * 10
      : null;
    return { student, composed, average };
  });
}

function blankGroup() {
  return { boys: 0, girls: 0, total: 0 };
}

function isExistingClass(item) {
  if (!item || !item.cls) return false;
  // Only classes actually created/opened in the school: must have a class record and at least
  // students or a titulaire/teacher assignment. We keep classes with students or teacher.
  const hasStudents = Array.isArray(item.students) && item.students.length > 0;
  const hasTeacher = !!(item.cls.titulaire_id || item.cls.titulaireId);
  const hasSubjects = Array.isArray(item.subjects) && item.subjects.length > 0;
  const hasNotes = Array.isArray(item.notes) && item.notes.length > 0;
  return hasStudents || hasTeacher || hasSubjects || hasNotes || !!item.cls.id;
}

export function filterExistingClasses(classesData) {
  // Strict: only classes that exist in this school records and have evidence of being opened.
  // A class record created in DB is "opened"; to be extra strict, require students or titulaire or subjects/notes.
  return (classesData || []).filter(item => {
    if (!item || !item.cls) return false;
    const hasStudents = Array.isArray(item.students) && item.students.length > 0;
    const hasTeacher = !!(item.cls.titulaire_id || item.cls.titulaireId);
    const hasSubjects = Array.isArray(item.subjects) && item.subjects.length > 0;
    const hasNotes = Array.isArray(item.notes) && item.notes.length > 0;
    return hasStudents || hasTeacher || hasSubjects || hasNotes;
  });
}

export function computeSchoolTermSynthesis(classesData, term) {
  const existing = filterExistingClasses(classesData);
  const rows = existing.map(classData => {
    const level = String(classData.cls.level || classData.cls.name || '').trim().toUpperCase();
    const row = {
      level,
      className: classData.cls.name || level,
      cls: classData.cls,
      enrollment: blankGroup(),
      composed: blankGroup(),
      passed: blankGroup(),
      rate: { boys: null, girls: null, total: null },
      subjects: []
    };
    const effectifs = (classData.effectifsByTerm && classData.effectifsByTerm[term])
      || computeEffectifDefaults(classData.students, classData.notes, term);
    row.enrollment.boys = effectifs.debutGarcons;
    row.enrollment.girls = effectifs.debutFilles;
    row.enrollment.total = effectifs.debutGarcons + effectifs.debutFilles;
    row.composed.boys = effectifs.composeGarcons;
    row.composed.girls = effectifs.composeFilles;
    row.composed.total = effectifs.composeGarcons + effectifs.composeFilles;

    termStudentAverages(classData, term).forEach(({ student, composed, average }) => {
      if (!composed) return;
      if (average == null || average < 5) return;
      const groups = ['total'];
      if (student.gender === 'M') groups.push('boys');
      if (student.gender === 'F') groups.push('girls');
      groups.forEach(group => { row.passed[group]++; });
    });

    ['boys', 'girls', 'total'].forEach(group => {
      row.rate[group] = row.composed[group]
        ? Math.round(row.passed[group] / row.composed[group] * 1000) / 10
        : null;
    });

    row.subjects = computeSubjectRows(classData.students, classData.subjects, classData.notes, term, effectifs)
      .filter(subject => subject.tComp > 0)
      .map(subject => {
        const bComp = Number(effectifs.composeGarcons || 0);
        const gComp = Number(effectifs.composeFilles || 0);
        const tComp = bComp + gComp;
        const bPass = Number(subject.bPass || 0);
        const gPass = Number(subject.gPass || 0);
        const tPass = Number(subject.tPass || 0);
        const bFail = Math.max(0, bComp - bPass);
        const gFail = Math.max(0, gComp - gPass);
        const tFail = Math.max(0, tComp - tPass);
        const pct = (n, d) => d ? Math.round(n / d * 1000) / 10 : 0;
        return {
          name: String(subject.name || '').trim(),
          bComp, gComp, tComp,
          bPass, gPass, tPass,
          bFail, gFail, tFail,
          bPassPct: pct(bPass, bComp), gPassPct: pct(gPass, gComp), tPassPct: pct(tPass, tComp),
          bFailPct: pct(bFail, bComp), gFailPct: pct(gFail, gComp), tFailPct: pct(tFail, tComp)
        };
      });
    return row;
  });

  const totals = {
    enrollment: blankGroup(),
    composed: blankGroup(),
    passed: blankGroup(),
    rate: { boys: null, girls: null, total: null }
  };
  rows.forEach(row => ['boys', 'girls', 'total'].forEach(group => {
    totals.enrollment[group] += row.enrollment[group];
    totals.composed[group] += row.composed[group];
    totals.passed[group] += row.passed[group];
  }));
  ['boys', 'girls', 'total'].forEach(group => {
    totals.rate[group] = totals.composed[group]
      ? Math.round(totals.passed[group] / totals.composed[group] * 1000) / 10
      : null;
  });
  return { rows, totals };
}

export function renderSchoolTermSynthesisHTML({ schoolName, term, summary, directorSigners, cebSigners }) {
  const termLabel = term === 1 ? '1er Trimestre' : term === 2 ? '2e Trimestre' : '3e Trimestre';
  const groups = [
    { key: 'boys', label: 'G', color: '#111827' },
    { key: 'girls', label: 'F', color: '#dc2626' },
    { key: 'total', label: 'T', color: '#16a34a' }
  ];
  const border = 'border:1px solid #cbd5e1;padding:6px 8px';
  const rate = value => value == null ? '?' : `${value.toFixed(1)}%`;
  const renderOverviewCells = (values, isRate = false) => groups.map(group =>
    `<td style="${border};text-align:center;color:${group.color};${group.key === 'total' ? 'font-weight:700' : ''}">${isRate ? rate(values[group.key]) : values[group.key]}</td>`
  ).join('');
  const directorBlock = signatureBlockHTML('Le Directeur / La Directrice', directorSigners) ||
    '<div class="school-synthesis-signature"><strong>Le Directeur / La Directrice</strong></div>';
  const cebBlock = signatureBlockHTML('Le Chef de la CEB', cebSigners) ||
    '<div class="school-synthesis-signature"><strong>Le Chef de la CEB</strong></div>';

  const perClassTables = (summary.rows || []).map(row => {
    const subjects = row.subjects || [];
    const headCols = subjects.map(s => `<th style="${border};text-align:center;vertical-align:middle">${esc(s.name || '?')}</th>`).join('');
    const countPctCell = (n, pct, color, bold=false) => `<td style="${border};text-align:center;${color ? 'color:'+color+';' : ''}${bold?'font-weight:700;':''}">${n} <span style="font-weight:400">(${Number(pct||0).toFixed(1)}%)</span></td>`;
    const rowCells = (kind, gKey, gPct, fKey, fPct, tKey, tPct) => subjects.map(s => `${countPctCell(s[gKey], s[gPct], '#111827')}${countPctCell(s[fKey], s[fPct], '#dc2626')}${countPctCell(s[tKey], s[tPct], '#16a34a', true)}`).join('');
    // But we want one cell per discipline with count+%? "Row Gar?ons: count + percentage (%)" across disciplines as columns.
    const simpleCell = (n, pct, color, bold=false) => `<td style="${border};text-align:center;${color ? 'color:'+color+';' : ''}${bold?'font-weight:700;':''}">${n} (${Number(pct||0).toFixed(1)}%)</td>`;
    const passRow = (label, color, bold, nK, pK) => `<tr><th style="${border};text-align:left;color:${color};${bold?'font-weight:700':''}">${label}</th>${subjects.map(s => simpleCell(s[nK], s[pK], color, bold)).join('') || '<td style="'+border+';text-align:center">?</td>'}</tr>`;
    return `
      <div style="break-inside:avoid;margin-bottom:18px">
        <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:baseline;margin:0 0 6px;font-weight:700">
          <span>Classe : ${esc(row.className || row.level)}</span>
          <span>Effectif : Gar?ons : ${row.enrollment.boys} | Filles : <span style="color:#dc2626">${row.enrollment.girls}</span> | Total : <span style="color:#16a34a">${row.enrollment.total}</span></span>
        </div>
        <div class="table-wrap">
          <table style="width:100%;border-collapse:collapse;font-size:11px">
            <thead>
              <tr>
                <th style="${border};text-align:left;min-width:140px">Indicateur</th>
                ${headCols || `<th style="${border}">?</th>`}
              </tr>
            </thead>
            <tbody>
              <tr><th colspan="${1 + Math.max(subjects.length,1)}" style="${border};text-align:left;background:#f8fafc;font-weight:800">Ayant eu la moyenne (? 5)</th></tr>
              ${passRow('Gar?ons', '#111827', false, 'bPass', 'bPassPct')}
              ${passRow('Filles', '#dc2626', false, 'gPass', 'gPassPct')}
              ${passRow('Total', '#16a34a', true, 'tPass', 'tPassPct')}
              <tr><th colspan="${1 + Math.max(subjects.length,1)}" style="${border};text-align:left;background:#f8fafc;font-weight:800">N'ayant pas eu la moyenne (&lt; 5)</th></tr>
              ${passRow('Gar?ons', '#111827', false, 'bFail', 'bFailPct')}
              ${passRow('Filles', '#dc2626', false, 'gFail', 'gFailPct')}
              ${passRow('Total', '#16a34a', true, 'tFail', 'tFailPct')}
            </tbody>
          </table>
        </div>
      </div>`;
  }).join('') || '<p>Aucune classe existante/ouverte pour cette ?cole.</p>';

  return `
    <div class="landscape-sheet wide-sheet school-synthesis-sheet" style="background:#fff;color:#111827;padding:18px">
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;align-items:start;border-bottom:2px solid #111827;padding-bottom:10px">
        <div style="font-size:14px;line-height:1.5"><strong>CEB de Bagr?</strong><br><strong>?cole : ${esc(schoolName || '')}</strong><br><strong>Trimestre : ${esc(termLabel)}</strong></div>
        <div class="official-motto" style="display:flex;flex-direction:column;align-items:center;text-align:center;line-height:1.5"><strong>Burkina Faso</strong><em>La Patrie ou la Mort, nous vaincrons</em></div>
        <div></div>
      </div>
      <h2 style="margin:14px 0;text-align:center;font-size:19px">SYNTH?SE TRIMESTRIELLE DE L'?COLE ? ${esc(termLabel.toUpperCase())}</h2>
      <h3 style="margin:12px 0 6px">Tableau 1 ? R?sultats de l'ensemble des classes</h3>
      <div class="table-wrap">
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead>
            <tr>
              <th rowspan="2" style="${border};vertical-align:middle">Classe</th>
              <th colspan="3" style="${border}">Effectif inscrit</th>
              <th colspan="3" style="${border}">Ayant compos?</th>
              <th colspan="3" style="${border}">Ayant eu la moyenne (? 5/10)</th>
              <th colspan="3" style="${border}">Taux de r?ussite (%)</th>
            </tr>
            <tr>${Array.from({ length: 4 }, () => groups.map(group => `<th style="${border};color:${group.color}">${group.label}</th>`).join('')).join('')}</tr>
          </thead>
          <tbody>
            ${(summary.rows || []).map(row => `<tr><th style="${border};text-align:left">${esc(row.className || row.level)}</th>${renderOverviewCells(row.enrollment)}${renderOverviewCells(row.composed)}${renderOverviewCells(row.passed)}${renderOverviewCells(row.rate, true)}</tr>`).join('') || `<tr><td colspan="13" style="${border};text-align:center">Aucune classe existante/ouverte.</td></tr>`}
            <tr style="font-weight:800;background:#f8fafc"><th style="${border};text-align:left">TOTAL ?COLE</th>${renderOverviewCells(summary.totals.enrollment)}${renderOverviewCells(summary.totals.composed)}${renderOverviewCells(summary.totals.passed)}${renderOverviewCells(summary.totals.rate, true)}</tr>
          </tbody>
        </table>
      </div>
      <h3 style="margin:18px 0 6px">R?ussite par discipline et par classe</h3>
      ${perClassTables}
      <div class="school-synthesis-signatures" style="display:flex;justify-content:space-between;align-items:flex-start;gap:32px;margin-top:30px">
        <div style="width:45%;text-align:center">${directorBlock}</div>
        <div style="width:45%;text-align:center">${cebBlock}</div>
      </div>
    </div>
  `;
}

export function schoolTermSynthesisCSVRows(schoolName, term, summary) {
  const termLabel = term === 1 ? '1er Trimestre' : term === 2 ? '2e Trimestre' : '3e Trimestre';
  const rows = [
    ['Synth?se Trimestrielle de l??cole', schoolName, termLabel],
    [],
    ['Tableau 1 - R?sultats de l\'ensemble des classes'],
    ['Classe', 'Effectif inscrit G', 'Effectif inscrit F', 'Effectif inscrit T', 'Ayant compos? G', 'Ayant compos? F', 'Ayant compos? T', 'Ayant eu la moyenne G', 'Ayant eu la moyenne F', 'Ayant eu la moyenne T', 'R?ussite G (%)', 'R?ussite F (%)', 'R?ussite T (%)']
  ];
  (summary.rows || []).forEach(row => rows.push([
    row.className || row.level, row.enrollment.boys, row.enrollment.girls, row.enrollment.total,
    row.composed.boys, row.composed.girls, row.composed.total,
    row.passed.boys, row.passed.girls, row.passed.total,
    row.rate.boys == null ? '' : row.rate.boys,
    row.rate.girls == null ? '' : row.rate.girls,
    row.rate.total == null ? '' : row.rate.total
  ]));
  rows.push([
    'TOTAL ?COLE', summary.totals.enrollment.boys, summary.totals.enrollment.girls, summary.totals.enrollment.total,
    summary.totals.composed.boys, summary.totals.composed.girls, summary.totals.composed.total,
    summary.totals.passed.boys, summary.totals.passed.girls, summary.totals.passed.total,
    summary.totals.rate.boys == null ? '' : summary.totals.rate.boys,
    summary.totals.rate.girls == null ? '' : summary.totals.rate.girls,
    summary.totals.rate.total == null ? '' : summary.totals.rate.total
  ]);
  (summary.rows || []).forEach(row => {
    rows.push([]);
    rows.push([`Classe : ${row.className || row.level} | Effectif G=${row.enrollment.boys} F=${row.enrollment.girls} T=${row.enrollment.total}`]);
    rows.push(['Section', 'Indicateur', ...(row.subjects || []).map(s => s.name || '?')]);
    ['Ayant eu la moyenne (>= 5)', "N'ayant pas eu la moyenne (< 5)"].forEach(section => {
      const pass = section.startsWith('Ayant');
      [['Gar?ons','b','G','#111827'],['Filles','g','F','#dc2626'],['Total','t','T','#16a34a']].forEach(([label,prefix]) => {
        rows.push([section, label, ...(row.subjects || []).map(s => {
          const n = s[`${prefix}${pass ? 'Pass' : 'Fail'}`];
          const pct = s[`${prefix}${pass ? 'Pass' : 'Fail'}Pct`];
          return `${n} (${Number(pct||0).toFixed(1)}%)`;
        })]);
      });
    });
  });
  return rows;
}
