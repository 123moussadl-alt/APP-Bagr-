import { esc, formatClassName, formatNumber } from './format.js';
import { sortStudents, studentFullName } from './students.js';

function isFemale(student) {
  const gender = String(student?.gender || student?.sexe || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return gender === 'F' || gender === 'FILLE' || gender === 'FEMININ';
}

function studentId(student) {
  return String(student?.id ?? student?.eleve_id ?? student?.student_id ?? '');
}

function noteValue(note) {
  const value = note?.note ?? note?.valeur ?? note?.score;
  if (value == null || value === '') return null;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

export function overlayGradeValues(notes, updates, term, classId) {
  const result = (notes || []).map(note => ({ ...note }));
  (updates || []).forEach(update => {
    if (update.value == null || update.value === '') return;
    const matches = result.filter(note =>
      String(note?.eleve_id ?? note?.student_id) === String(update.studentId)
      && String(note?.matiere_id ?? note?.subject_id) === String(update.subjectId)
      && parseInt(note?.trimestre ?? note?.trimester ?? note?.term, 10) === Number(term)
    );
    if (matches.length) {
      matches.forEach(note => {
        const noteKey = note.note !== undefined ? 'note' : (note.valeur !== undefined ? 'valeur' : 'note');
        note[noteKey] = Number(update.value);
      });
    } else {
      result.push({
        classe_id: classId,
        eleve_id: update.studentId,
        matiere_id: update.subjectId,
        trimestre: Number(term),
        note: Number(update.value)
      });
    }
  });
  return result;
}

export function createCahierNotesDocument({
  cls, term, schoolYear = '', schoolName = '', subjects = [], students = [], notes = [], teacherLabel = '—'
}) {
  const selectedTerm = Number(term) || 1;
  const list = sortStudents(students || []);
  const subjectList = subjects || [];
  const notesByStudentSubject = new Map();
  (notes || []).forEach(note => {
    const noteTerm = note?.trimestre ?? note?.trimester ?? note?.term;
    if (parseInt(noteTerm, 10) !== selectedTerm) return;
    const sid = note?.eleve_id ?? note?.student_id;
    const subjectId = note?.matiere_id ?? note?.subject_id;
    if (sid == null || subjectId == null) return;
    notesByStudentSubject.set(`${sid}:${subjectId}`, noteValue(note));
  });

  const rows = list.map((student, index) => {
    let sumPoints = 0;
    let sumWeighted = 0;
    let sumCoef = 0;
    let count = 0;
    const values = subjectList.map(subject => {
      const max = Number(subject.max) || 10;
      const raw = notesByStudentSubject.get(`${studentId(student)}:${subject.id}`);
      if (raw != null) {
        const coef = Number(subject.coef) || 1;
        sumPoints += raw;
        sumWeighted += (raw / max) * coef;
        sumCoef += coef;
        count += 1;
        return { raw, max };
      }
      return { raw: null, max };
    });
    const abandoned = student.status === 'A';
    return {
      s: student,
      index: index + 1,
      values,
      sumPoints: count ? sumPoints : null,
      moyenne: count && sumCoef ? (sumWeighted / sumCoef) * 10 : null,
      isGirl: isFemale(student),
      abandon: abandoned
    };
  });

  const graded = rows.filter(row => row.moyenne != null && !row.abandon).sort((a, b) => b.moyenne - a.moyenne);
  const counts = new Map();
  graded.forEach(row => {
    const key = row.moyenne.toFixed(4);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  let previousAverage = null;
  let rank = 0;
  const ranks = new Map();
  graded.forEach((row, index) => {
    const key = row.moyenne.toFixed(4);
    if (key !== previousAverage) {
      rank = index + 1;
      previousAverage = key;
    }
    const suffix = rank === 1 ? (row.isGirl ? 'ère' : 'er') : 'e';
    ranks.set(studentId(row.s), `${rank}${suffix}${counts.get(key) > 1 ? ' ex' : ''}`);
  });

  return {
    cls,
    term: selectedTerm,
    termLabel: selectedTerm === 1 ? '1er Trimestre' : selectedTerm === 2 ? '2e Trimestre' : '3e Trimestre',
    schoolYear,
    schoolName,
    subjects: subjectList,
    rows,
    ranks,
    teacherLabel
  };
}

/**
 * Classe les lignes du cahier par mérite : les élèves notés d'abord
 * (1er → dernier), puis les élèves non notés, et enfin les abandons.
 * À moyenne égale, l'ordre alphabétique est conservé.
 */
export function sortCahierRowsByMerit(rows = []) {
  const byName = (a, b) => studentFullName(a.s).localeCompare(studentFullName(b.s), 'fr', { sensitivity: 'base' });
  const graded = rows
    .filter(row => !row.abandon && row.moyenne != null)
    .sort((a, b) => (b.moyenne - a.moyenne) || byName(a, b));
  const ungraded = rows
    .filter(row => !row.abandon && row.moyenne == null)
    .sort(byName);
  const abandoned = rows
    .filter(row => row.abandon)
    .sort(byName);
  return [...graded, ...ungraded, ...abandoned];
}

/**
 * Retourne les lignes dans l'ordre d'affichage demandé, renumérotées.
 * `ranked = false` conserve exactement l'ordre alphabétique du cahier.
 */
export function cahierNotesDisplayRows(doc, { ranked = false } = {}) {
  const source = ranked ? sortCahierRowsByMerit(doc?.rows || []) : (doc?.rows || []);
  return source.map((row, index) => ({ ...row, index: index + 1 }));
}

export function renderCahierNotesHTML(doc, { ranked = false } = {}) {
  const printColor = '-webkit-print-color-adjust:exact;print-color-adjust:exact;';
  const totalStyle = `color:#1d4ed8;background-color:#eff6ff;font-weight:700;${printColor}`;
  const moyenneStyle = `color:#15803d;background-color:#f0fdf4;font-weight:700;${printColor}`;
  const rangStyle = `color:#7e22ce;background-color:#faf5ff;font-weight:700;${printColor}`;
  const headers = doc.subjects.map(subject => `<th style="border:1px solid #334155;padding:4px 3px;text-align:center;font-size:10px;background:#f8fafc;${printColor}">${esc(subject.name)}<br><span style="font-weight:400;color:#64748b">/${esc(subject.max)}</span></th>`).join('');
  const body = cahierNotesDisplayRows(doc, { ranked }).map(row => {
    const nameStyle = row.isGirl ? 'color:#dc2626;font-weight:700' : 'font-weight:700';
    const cells = row.values.map(value => {
      const text = value.raw == null ? '' : formatNumber(value.raw);
      return `<td style="border:1px solid #cbd5e1;padding:3px 4px;text-align:center;font-size:11px;${row.isGirl ? 'color:#dc2626;' : ''}${printColor}">${esc(text)}</td>`;
    }).join('');
    const total = row.abandon ? '0.00' : (row.sumPoints == null ? '' : formatNumber(row.sumPoints));
    const average = row.abandon ? '0.00' : (row.moyenne == null ? '' : row.moyenne.toFixed(2));
    const rank = row.abandon ? 'A' : (doc.ranks.get(studentId(row.s)) || '');
    return `<tr>
      <td style="border:1px solid #cbd5e1;padding:3px 4px;text-align:center;font-size:11px;${printColor}">${row.index}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 4px;font-size:11px;${nameStyle};${printColor}">${esc(row.s.full_name || studentFullName(row.s))}${row.abandon ? ' <span style="color:#64748b">(A)</span>' : ''}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 4px;text-align:center;font-size:11px;${row.isGirl ? 'color:#dc2626;font-weight:700;' : ''}${printColor}">${row.isGirl ? 'F' : 'M'}</td>
      ${cells}
      <td style="border:1px solid #cbd5e1;padding:3px 4px;text-align:center;font-size:11px;${totalStyle}">${esc(total)}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 4px;text-align:center;font-size:11px;${moyenneStyle}">${esc(average)}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 4px;text-align:center;font-size:11px;${rangStyle}">${esc(rank)}</td>
    </tr>`;
  }).join('');

  return `<div class="preview-doc-sheet cahier-notes-sheet" style="font-family:Arial,sans-serif;color:#0f172a;background:#fff;padding:14px;${printColor}">
    <div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start;font-size:12px;margin-bottom:8px">
      <div style="line-height:1.6">
        <div><strong>École :</strong> ${esc(doc.schoolName)}</div>
        <div><strong>Classe :</strong> ${esc(formatClassName(doc.cls))}</div>
        <div><strong>Trimestre :</strong> ${esc(doc.termLabel)}</div>
        <div><strong>Année scolaire :</strong> ${esc(doc.schoolYear)}</div>
      </div>
      <div style="text-align:right;line-height:1.6">
        <div style="font-weight:700;font-size:13px;color:#0f3d23">CEB de Bagré</div>
        <div><strong>Titulaire(s) :</strong> ${esc(doc.teacherLabel)}</div>
      </div>
    </div>
    <div style="text-align:center;margin:10px 0 12px">
      <div style="font-size:20px;font-weight:800;letter-spacing:.5px;text-decoration:underline">CAHIER DES NOTES</div>
      ${ranked ? '<div style="font-size:11px;color:#475569;margin-top:3px">Classement par mérite — du 1er au dernier</div>' : ''}
    </div>
    <div style="overflow:auto">
      <table style="width:100%;border-collapse:collapse;min-width:720px;${printColor}">
        <thead><tr>
          <th style="border:1px solid #334155;padding:4px;text-align:center;font-size:10px;background:#f8fafc;width:34px;${printColor}">N°</th>
          <th style="border:1px solid #334155;padding:4px;text-align:left;font-size:10px;background:#f8fafc;min-width:170px;${printColor}">Nom et Prénom(s)</th>
          <th style="border:1px solid #334155;padding:4px;text-align:center;font-size:10px;background:#f8fafc;width:36px;${printColor}">Sexe</th>
          ${headers}
          <th style="border:1px solid #334155;padding:4px;text-align:center;font-size:10px;${totalStyle}">Total</th>
          <th style="border:1px solid #334155;padding:4px;text-align:center;font-size:10px;${moyenneStyle}">Moyenne /10</th>
          <th style="border:1px solid #334155;padding:4px;text-align:center;font-size:10px;${rangStyle}">Rang</th>
        </tr></thead>
        <tbody>${body || `<tr><td colspan="${doc.subjects.length + 6}" style="border:1px solid #cbd5e1;padding:10px;text-align:center">Aucun élève</td></tr>`}</tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;gap:20px;margin-top:28px;font-size:12px">
      <div style="text-align:center;min-width:180px">
        <div style="font-weight:700;text-decoration:underline">Visa du Directeur</div>
        <div style="height:54px"></div>
      </div>
      <div style="text-align:center;min-width:220px">
        <div style="font-weight:700;text-decoration:underline">Titulaire(s) de la classe</div>
        <div style="margin-top:6px">${esc(doc.teacherLabel)}</div>
        <div style="height:42px"></div>
      </div>
    </div>
  </div>`;
}
