import { esc, formatClassName, formatNumber } from './format.js';
import { isStudentDeces, sortStudents, studentFullName } from './students.js';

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
  cls, term, schoolYear = '', schoolName = '', cebName = '', subjects = [], students = [], notes = [], teacherLabel = '—'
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
    const deces = isStudentDeces(student);
    const abandon = !deces && student.status === 'A';
    return {
      s: student,
      index: index + 1,
      values,
      sumPoints: count ? sumPoints : null,
      moyenne: count && sumCoef ? (sumWeighted / sumCoef) * 10 : null,
      isGirl: isFemale(student),
      abandon,
      deces
    };
  });

  const graded = rows.filter(row => row.moyenne != null && !row.abandon && !row.deces).sort((a, b) => b.moyenne - a.moyenne);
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
  const inactive = row => row.abandon || row.deces || isStudentDeces(row.s);
  const graded = rows
    .filter(row => !inactive(row) && row.moyenne != null)
    .sort((a, b) => (b.moyenne - a.moyenne) || byName(a, b));
  const ungraded = rows
    .filter(row => !inactive(row) && row.moyenne == null)
    .sort(byName);
  const abandoned = rows
    .filter(inactive)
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
  const totalStyle = `color:#1d4ed8;background-color:#eff6ff;font-weight:800;${printColor}`;
  const moyenneStyle = `color:#15803d;background-color:#f0fdf4;font-weight:800;${printColor}`;
  const rangStyle = `color:#7e22ce;background-color:#faf5ff;font-weight:800;${printColor}`;
  const HEADER_HEIGHT = 120;
  const verticalStyle = `writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;text-align:left;vertical-align:bottom;height:${HEADER_HEIGHT}px;line-height:1.02;margin:0 auto;`;
  // Taille adaptée à la longueur du libellé pour qu'il tienne dans la hauteur
  // de l'en-tête (120 px) sans déborder vers le haut.
  const subjectHeaderFont = label => {
    const length = Math.max(1, String(label || '').length);
    const size = Math.floor((HEADER_HEIGHT / (length * 1.04)) * 10) / 10;
    return Math.max(5.5, Math.min(8, size));
  };
  // En-têtes verticaux (style Word « Pivoter le texte vers le haut ») :
  // toutes les disciplines restent visibles, même avec beaucoup de matières,
  // sur une seule largeur A4 paysage, dans des colonnes étroites de 30 px.
  const headerCellStyle = `border:1px solid #334155;padding:0;text-align:center;font-size:8px;background:#f8fafc;vertical-align:bottom;height:124px;width:30px;max-width:34px;position:relative;overflow:visible;${printColor}`;
  const headers = doc.subjects.map(subject => {
    const label = `${subject.name} /${subject.max}`;
    return `<th style="${headerCellStyle}"><div class="cahier-vertical-header" style="${verticalStyle}font-size:${subjectHeaderFont(label)}px;font-weight:700;color:#0f172a">${esc(subject.name)}<span style="font-weight:400;color:#64748b"> /${esc(subject.max)}</span></div></th>`;
  }).join('');
  const body = cahierNotesDisplayRows(doc, { ranked }).map(row => {
    const nameStyle = row.isGirl ? 'color:#dc2626;font-weight:700' : 'font-weight:700';
    const cells = row.values.map(value => {
      const text = value.raw == null ? '' : formatNumber(value.raw);
      return `<td style="border:1px solid #cbd5e1;padding:3px 2px;text-align:center;font-size:9px;overflow:hidden;${row.isGirl ? 'color:#dc2626;' : ''}${printColor}">${esc(text)}</td>`;
    }).join('');
    const deces = row.deces || isStudentDeces(row.s);
    const inactive = row.abandon || deces;
    const total = inactive ? (deces ? '—' : '0.00') : (row.sumPoints == null ? '' : formatNumber(row.sumPoints));
    const average = inactive ? (deces ? '—' : '0.00') : (row.moyenne == null ? '' : row.moyenne.toFixed(2));
    const rank = deces ? '—' : (row.abandon ? 'A' : (doc.ranks.get(studentId(row.s)) || ''));
    return `<tr>
      <td style="border:1px solid #cbd5e1;padding:3px 2px;text-align:center;font-size:9px;overflow:hidden;width:22px;max-width:22px;${printColor}">${row.index}</td>
      <td class="cahier-name-cell" style="border:1px solid #cbd5e1;padding:3px 4px;font-size:9px;line-height:1.15;white-space:normal;word-break:break-word;overflow-wrap:anywhere;width:115px;max-width:115px;${nameStyle};${printColor}">${esc(row.s.full_name || studentFullName(row.s))}${deces ? ' <span style="color:#7f1d1d">(Décès)</span>' : (row.abandon ? ' <span style="color:#64748b">(A)</span>' : '')}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 2px;text-align:center;font-size:9px;overflow:hidden;width:22px;max-width:22px;${row.isGirl ? 'color:#dc2626;font-weight:700;' : ''}${printColor}">${row.isGirl ? 'F' : 'M'}</td>
      ${cells}
      <td style="border:1px solid #cbd5e1;padding:3px 2px;text-align:center;font-size:9px;overflow:hidden;${totalStyle}">${esc(total)}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 2px;text-align:center;font-size:9px;overflow:hidden;${moyenneStyle}">${esc(average)}</td>
      <td style="border:1px solid #cbd5e1;padding:3px 2px;text-align:center;font-size:9px;overflow:hidden;${rangStyle}">${esc(rank)}</td>
    </tr>`;
  }).join('');
  // Nom compact (115 px max), N° et Sexe à 22 px, matières dans des colonnes
  // étroites (30 px) pour que toutes les disciplines (CE1/CE2 comprises)
  // tiennent sans déborder. Total, Moyenne et Rang absorbent l'espace restant.
  const columns = `<colgroup>
    <col style="width:22px;max-width:22px">
    <col style="width:115px;max-width:115px">
    <col style="width:22px;max-width:22px">
    ${doc.subjects.map(() => '<col style="width:30px;max-width:34px">').join('')}
    <col>
    <col>
    <col>
  </colgroup>`;

  return `<div class="preview-doc-sheet cahier-notes-sheet landscape-sheet${ranked ? ' cahier-notes-ranked' : ''}" style="font-family:Arial,sans-serif;color:#0f172a;background:#fff;padding:10px;width:100%;max-width:100%;box-sizing:border-box;${printColor}">
    <div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start;font-size:11px;margin-bottom:6px">
      <div style="line-height:1.5">
        <div><strong>École :</strong> ${esc(doc.schoolName)}</div>
        <div><strong>Classe :</strong> ${esc(formatClassName(doc.cls))}</div>
        <div><strong>Trimestre :</strong> ${esc(doc.termLabel)}</div>
        <div><strong>Année scolaire :</strong> ${esc(doc.schoolYear)}</div>
      </div>
      <div style="text-align:right;line-height:1.5">
        <div style="font-weight:700;font-size:12px;color:#0f3d23">CEB de ${esc(cebName || '')}</div>
        <div><strong>Titulaire(s) :</strong> ${esc(doc.teacherLabel)}</div>
      </div>
    </div>
    <div style="text-align:center;margin:6px 0 8px">
      <div style="font-size:18px;font-weight:800;letter-spacing:.5px;text-decoration:underline">CAHIER DES NOTES</div>
      ${ranked ? '<div style="font-size:10px;color:#475569;margin-top:2px">Classement par mérite — du 1er au dernier</div>' : ''}
    </div>
    <div style="width:100%;overflow:visible">
      <table class="cahier-notes-table" style="width:100%;max-width:100%;min-width:0;border-collapse:collapse;table-layout:fixed;${printColor}">
        ${columns}
        <thead><tr>
          <th style="border:1px solid #334155;padding:3px 2px;text-align:center;font-size:9px;background:#f8fafc;width:22px;max-width:22px;${printColor}">N°</th>
          <th style="border:1px solid #334155;padding:3px 4px;text-align:left;font-size:9px;background:#f8fafc;width:115px;max-width:115px;white-space:normal;word-break:break-word;line-height:1.15;${printColor}">Nom et Prénom(s)</th>
          <th style="border:1px solid #334155;padding:3px 2px;text-align:center;font-size:9px;background:#f8fafc;width:22px;max-width:22px;${printColor}">Sexe</th>
          ${headers}
          <th style="${headerCellStyle}${totalStyle}"><div class="cahier-vertical-header" style="${verticalStyle}font-size:8px;color:#1d4ed8">Total</div></th>
          <th style="${headerCellStyle}${moyenneStyle}"><div class="cahier-vertical-header" style="${verticalStyle}font-size:8px;color:#15803d">Moyenne /10</div></th>
          <th style="${headerCellStyle}${rangStyle}"><div class="cahier-vertical-header" style="${verticalStyle}font-size:8px;color:#7e22ce">Rang</div></th>
        </tr></thead>
        <tbody>${body || `<tr><td colspan="${doc.subjects.length + 6}" style="border:1px solid #cbd5e1;padding:10px;text-align:center;font-size:9px">Aucun élève</td></tr>`}</tbody>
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
