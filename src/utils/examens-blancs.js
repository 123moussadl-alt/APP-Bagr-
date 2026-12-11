/**
 * Module Examens Blancs (CM1 / CM2) — utilitaires partagés.
 * Niveaux officiels : Niveau École / Niveau CEB / Niveau Provincial.
 * Notes stockées exclusivement dans `notes_examens_blancs` (jamais les notes trimestrielles).
 */

import { esc, formatPct } from './format.js';
import { sortStudents } from './students.js';
import { signatureImageHTML, signatureUrlForProfile } from './signature.js';

export const EXAM_LEVELS = ['Niveau École', 'Niveau CEB', 'Niveau Provincial'];
export const EXAM_SCOPE_OPTIONS = [
  { value: 'Niveau École', label: 'Niveau École', title: "NIVEAU ÉCOLE" },
  { value: 'Niveau CEB', label: 'Niveau CEB', title: 'NIVEAU CEB' },
  { value: 'Niveau Provincial', label: 'Niveau Provincial', title: 'NIVEAU PROVINCIAL' }
];
export const EXAM_NUMBERS = [1, 2, 3, 4, 5];

export const EXAM_GIRL_STYLE = 'color:#dc2626;font-weight:600;';
export const EXAM_TOTAL_STYLE = 'color:#1d4ed8;background-color:#eff6ff;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact;';
export const EXAM_MOYENNE_STYLE = 'color:#15803d;background-color:#f0fdf4;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact;';
export const EXAM_RANG_STYLE = 'color:#7e22ce;background-color:#faf5ff;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact;';

export function examLevelLabel(niveau) {
  return EXAM_LEVELS.includes(niveau) ? niveau : (niveau || 'Niveau École');
}

export function examScopeTitle(niveau) {
  const found = EXAM_SCOPE_OPTIONS.find(option => option.value === examLevelLabel(niveau));
  return found ? found.title : String(niveau || 'NIVEAU ÉCOLE').toUpperCase();
}

export function examNumberFromExam(exam) {
  const raw = String((exam && (exam.session_label || exam.name)) || '');
  const match = raw.match(/(?:N[°ºo]|examen\s*blanc\s*n[°ºo]?\s*)(\d+)/i) || raw.match(/(\d+)/);
  const num = match ? parseInt(match[1], 10) : NaN;
  return Number.isFinite(num) && num > 0 ? num : 1;
}

export function examNumberLabel(num) {
  const n = Number(num) || 1;
  return `Examen Blanc N° ${n}`;
}

export function examSessionLabel(exam) {
  if (!exam) return '';
  const raw = String(exam.session_label || exam.name || '').trim();
  if (!raw) return examNumberLabel(examNumberFromExam(exam));
  const num = examNumberFromExam({ session_label: raw, name: raw });
  if (/examen\s*blanc/i.test(raw)) return raw;
  if (/^\d+$/.test(raw)) return examNumberLabel(num);
  return raw;
}

export function examBilanTitle(examOrNumber, niveau) {
  const number = typeof examOrNumber === 'object' ? examNumberFromExam(examOrNumber) : examOrNumber;
  return `BILAN DE L'EXAMEN BLANC N° ${Number(number) || 1} — ${examScopeTitle(niveau)}`;
}

export function splitStudentName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/);
  return { nom: parts[0] || '', prenom: parts.slice(1).join(' ') };
}

export function normalizeExamNotes(notes) {
  const map = {};
  (notes || []).forEach(note => {
    const eleveKey = note.eleve_id !== undefined ? 'eleve_id' : (note.student_id !== undefined ? 'student_id' : 'eleve_id');
    const matKey = note.matiere_id !== undefined ? 'matiere_id' : (note.subject_id !== undefined ? 'subject_id' : 'matiere_id');
    const noteKey = note.note !== undefined ? 'note' : (note.valeur !== undefined ? 'valeur' : 'note');
    map[`${note[eleveKey]}:${note[matKey]}`] = note[noteKey];
  });
  return map;
}

export function computeExamRows(students, subjects, notes) {
  const noteMap = normalizeExamNotes(notes);
  const rows = sortStudents(students || []).map(student => {
    let sumPoints = 0;
    let sumPN = 0;
    let sumCoef = 0;
    let count = 0;
    subjects.forEach(subject => {
      const raw = noteMap[`${student.id}:${subject.id}`];
      if (raw === '' || raw == null) return;
      const value = parseFloat(raw);
      if (isNaN(value)) return;
      const max = parseFloat(subject.max) || 10;
      const coef = parseFloat(subject.coef) || 1;
      sumPoints += value;
      sumPN += (value / max) * coef;
      sumCoef += coef;
      count += 1;
    });
    const moyenne = (count > 0 && sumCoef > 0) ? (sumPN / sumCoef) * 10 : null;
    return {
      id: student.id,
      full_name: student.full_name || '',
      gender: student.gender || '',
      status: student.status || '',
      abandon: student.status === 'A',
      values: subjects.reduce((acc, subject) => {
        const raw = noteMap[`${student.id}:${subject.id}`];
        acc[subject.id] = (raw === '' || raw == null) ? '' : raw;
        return acc;
      }, {}),
      total: count > 0 ? sumPoints : null,
      moyenne,
      count
    };
  });

  const graded = rows.filter(row => row.moyenne != null && !row.abandon);
  const sorted = [...graded].sort((a, b) => b.moyenne - a.moyenne);
  const ties = {};
  graded.forEach(row => {
    const key = row.moyenne.toFixed(4);
    ties[key] = (ties[key] || 0) + 1;
  });
  const rankMap = {};
  let lastMoyenne = null;
  let lastRank = 0;
  sorted.forEach((row, index) => {
    const key = row.moyenne.toFixed(4);
    if (lastMoyenne === null || key !== lastMoyenne) {
      lastRank = index + 1;
      lastMoyenne = key;
    }
    rankMap[row.id] = { rank: lastRank, tie: (ties[key] || 0) > 1 };
  });

  rows.forEach(row => {
    const info = rankMap[row.id];
    row.rang = row.abandon ? 'A' : (info ? info.rank : '');
    row.rangTie = info ? info.tie : false;
  });

  return rows;
}

export function rangLabel(row) {
  if (row.abandon) return 'A';
  if (!row.rang) return '';
  const suffix = row.rang === 1 ? 'er' : 'e';
  return row.rang + suffix + (row.rangTie ? ' ex' : '');
}

function rate(part, total) {
  if (!total) return '—';
  return formatPct((part / total) * 100);
}

export function computeExamStats(rows, subjects) {
  const boys = rows.filter(row => row.gender === 'M');
  const girls = rows.filter(row => row.gender === 'F');
  const count = rows.length;
  const graded = rows.filter(row => row.moyenne != null && !row.abandon);
  const moyenneValues = graded.map(row => row.moyenne);
  return {
    boys: boys.length,
    girls: girls.length,
    total: count,
    graded: graded.length,
    average: moyenneValues.length ? (moyenneValues.reduce((a, b) => a + b, 0) / moyenneValues.length) : null,
    highest: moyenneValues.length ? Math.max(...moyenneValues) : null,
    lowest: moyenneValues.length ? Math.min(...moyenneValues) : null,
    bySubject: subjects.map(subject => {
      const max = parseFloat(subject.max) || 10;
      const seuil = max * 0.5;
      const g = boys.filter(row => row.values[subject.id] !== '' && parseFloat(row.values[subject.id]) >= seuil).length;
      const f = girls.filter(row => row.values[subject.id] !== '' && parseFloat(row.values[subject.id]) >= seuil).length;
      const t = g + f;
      return { subject, g, f, t, boysTotal: boys.length, girlsTotal: girls.length, total: count };
    })
  };
}

export function renderExamEntryTable(rows, subjects, selectedSubject, options = {}) {
  const subject = selectedSubject || subjects[0] || null;
  const head = `
    <thead>
      <tr>
        <th>N°</th>
        <th>Nom</th>
        <th>Prénom</th>
        <th>Sexe</th>
        <th id="examEntryNoteHeader">Note${subject ? ' — ' + esc(subject.name) + ' (/ ' + esc(subject.max) + ')' : ''}</th>
      </tr>
    </thead>`;
  const body = rows.map((row, index) => {
    const st = row.gender === 'F' ? EXAM_GIRL_STYLE : '';
    const { nom, prenom } = splitStudentName(row.full_name);
    const auto = !!(subject && Array.isArray(options.autoSubjectIds) && options.autoSubjectIds.includes(subject.id));
    return `
      <tr data-exam-row="${esc(row.id)}" data-gender="${esc(row.gender)}">
        <td style="${st}">${index + 1}</td>
        <td style="${st}">${esc(nom)}</td>
        <td style="${st}">${esc(prenom)}</td>
        <td style="${st}">${row.gender === 'M' ? 'M' : (row.gender === 'F' ? 'F' : '')}</td>
        <td style="${st}"><input type="number" inputmode="decimal" step="0.01" min="0" max="${esc(subject ? subject.max : '')}" value="${esc(subject ? (row.values[subject.id] ?? '') : '')}" class="exam-grade-input" data-student="${esc(row.id)}" data-subject="${esc(subject ? subject.id : '')}"${auto ? ' readonly title="Note calculée automatiquement depuis l\'épreuve de sport"' : ''}></td>
      </tr>`;
  }).join('') || '<tr><td colspan="5">Aucun élève</td></tr>';

  const overviewHead = `
    <thead>
      <tr>
        <th>N°</th>
        <th>Élève</th>
        <th>Sexe</th>
        ${subjects.map(item => `<th>${esc(item.name)} <span style="font-weight:400;color:#64748b">(/${esc(item.max)})</span></th>`).join('')}
        <th style="color:#1d4ed8;background-color:#eff6ff;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact">Total</th>
        <th style="color:#15803d;background-color:#f0fdf4;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact">Moyenne /10</th>
        <th style="color:#7e22ce;background-color:#faf5ff;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact">Rang</th>
      </tr>
    </thead>`;
  const overviewBody = rows.map((row, index) => {
    const st = row.gender === 'F' ? EXAM_GIRL_STYLE : '';
    return `
      <tr data-exam-overview-row="${esc(row.id)}">
        <td style="${st}">${index + 1}</td>
        <td style="${st}"><strong>${esc(row.full_name)}</strong>${row.abandon ? ' <span style="color:#64748b;font-weight:700">(A)</span>' : ''}</td>
        <td style="${st}">${row.gender === 'M' ? 'M' : (row.gender === 'F' ? 'F' : '')}</td>
        ${subjects.map(item => `<td data-exam-subject="${esc(item.id)}" style="${st}">${esc(row.values[item.id] ?? '')}</td>`).join('')}
        <td data-exam-total="${esc(row.id)}" style="${EXAM_TOTAL_STYLE}${st}">${row.total != null ? row.total : '—'}</td>
        <td data-exam-moyenne="${esc(row.id)}" style="${EXAM_MOYENNE_STYLE}${st}">${row.moyenne != null ? row.moyenne.toFixed(2) : '—'}</td>
        <td data-exam-rang="${esc(row.id)}" style="${EXAM_RANG_STYLE}${st}">${esc(rangLabel(row))}</td>
      </tr>`;
  }).join('') || `<tr><td colspan="${subjects.length + 6}">Aucun élève</td></tr>`;

  return { head, body, overviewHead, overviewBody };
}

export function renderExamSyntheseHTML(context) {
  const {
    rows,
    subjects,
    classeLabel,
    niveau,
    sessionLabel,
    examNumber,
    schoolName,
    activeSchoolYear,
    titulaireName,
    titulaireSignature,
    directorName,
    directorSignature,
    directorStampSVG = '',
    teacherSigners = []
  } = context;
  const stats = computeExamStats(rows, subjects);
  const number = examNumber || examNumberFromExam({ session_label: sessionLabel, name: sessionLabel });
  const scopeTitle = examScopeTitle(niveau);
  const title = examBilanTitle(number, niveau);
  const niveauLabel = examLevelLabel(niveau);

  const subjectRows = stats.bySubject.map(item => {
    const gPct = item.boysTotal ? formatPct((item.g / item.boysTotal) * 100) : '-';
    const fPct = item.girlsTotal ? formatPct((item.f / item.girlsTotal) * 100) : '-';
    const tPct = item.total ? formatPct((item.t / item.total) * 100) : '-';
    return `<tr>
      <td style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2">${esc(item.subject.name)}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center">${item.g}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center">${gPct}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626">${item.f}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626">${fPct}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:700">${item.t}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:700"><strong>${tPct}</strong></td>
    </tr>`;
  }).join('') || '<tr><td colspan="7" style="border:1px solid #000;padding:5px;text-align:center">Aucune matière</td></tr>';

  const boysWithMoy = rows.filter(r => r.gender === 'M' && r.moyenne != null && !r.abandon);
  const girlsWithMoy = rows.filter(r => r.gender === 'F' && r.moyenne != null && !r.abandon);
  const boysAyantMoy = boysWithMoy.filter(r => r.moyenne >= 5).length;
  const girlsAyantMoy = girlsWithMoy.filter(r => r.moyenne >= 5).length;
  const totalAyantMoy = boysAyantMoy + girlsAyantMoy;
  const boysCompose = rows.filter(r => r.gender === 'M' && !r.abandon).length;
  const girlsCompose = rows.filter(r => r.gender === 'F' && !r.abandon).length;
  const totalCompose = boysCompose + girlsCompose;
  const boysPct = boysCompose ? formatPct((boysAyantMoy / boysCompose) * 100) : '-';
  const girlsPct = girlsCompose ? formatPct((girlsAyantMoy / girlsCompose) * 100) : '-';
  const totalPct = totalCompose ? formatPct((totalAyantMoy / totalCompose) * 100) : '-';

  const signatureTitleStyle = "font-family:Arial,sans-serif!important;font-size:9pt!important;font-weight:700!important;text-decoration:underline!important;line-height:1.2!important";
  const signatureNameStyle = "font-family:Arial,sans-serif!important;font-size:9pt!important;font-weight:700!important;text-decoration:none!important;line-height:1.2!important";
  const teacherStr = String(titulaireName || '').trim();
  const directorFullName = String(directorName || '').trim();
  const teacherCards = (Array.isArray(teacherSigners) && teacherSigners.length
    ? teacherSigners
    : (teacherStr ? [{ name: teacherStr, signature_url: titulaireSignature }] : [])
  ).map(person => {
    const name = String((person && (person.full_name || person.name)) || '').trim();
    const url = (person && person.signature_url) || signatureUrlForProfile(person);
    return `<div class="synthese-teacher-signature" style="min-width:64px;display:flex;flex-direction:column;align-items:center;text-align:center">
      ${signatureImageHTML(url, `Signature de ${name || 'enseignant'}`, 'display:block;margin:2px auto;max-height:32px;width:auto;height:auto;object-fit:contain;')}
      ${name ? `<div class="digital-signature-name" style="${signatureNameStyle}">${esc(name)}</div>` : ''}
    </div>`;
  }).join('');

  return `
    <style>
      .exam-synthese-sheet{box-sizing:border-box;width:100%;max-width:283mm;padding:1mm;font:7pt Arial,sans-serif;line-height:1.05;page-break-inside:avoid;break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
      .exam-synthese-sheet table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:6.8pt;}
      .exam-synthese-sheet th,.exam-synthese-sheet td{white-space:normal!important;overflow-wrap:anywhere!important;line-height:1.05!important;padding:2px 3px!important;}
      .exam-synthese-sheet .synthese-header{height:55px!important;min-height:55px!important}
      .exam-synthese-sheet table.synthese-subject-table{font-size:10px;table-layout:fixed;width:100%;}
      .exam-synthese-sheet table.synthese-subject-table th,.exam-synthese-sheet table.synthese-subject-table td{font-size:10px;padding:2px 3px!important;line-height:1.08!important;}
      .exam-synthese-sheet .synthese-header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:6px}
      .exam-synthese-sheet .synthese-header>div{font-size:11pt;line-height:1.35;flex:1}
      .exam-synthese-sheet .synthese-title{width:100%;text-align:center;margin:10px 0 12px}
      .exam-synthese-sheet .synthese-title strong{font-size:15pt;font-weight:800;letter-spacing:.3px;text-decoration:underline}
      .exam-synthese-sheet .synthese-signatures{margin-top:6px!important}
      .exam-synthese-sheet .synthese-teacher-signature{min-height:22px;padding:1px;page-break-inside:avoid;break-inside:avoid;}
      .exam-synthese-sheet .synthese-director-signature .digital-signature-stamp{max-height:36px!important;}
      .exam-synthese-sheet .director-stamp-inline .blue-circular-stamp{width:118px!important;height:118px!important;min-width:118px!important;min-height:118px!important;}
      @media print{@page{size:A4 landscape;margin:7mm;}.exam-synthese-sheet{width:283mm!important;max-width:283mm!important;}.exam-synthese-sheet .synthese-header{height:55px!important;min-height:55px!important;max-height:55px!important;}.exam-synthese-sheet table.synthese-subject-table{table-layout:fixed!important;width:100%!important;}.exam-synthese-sheet table.synthese-subject-table th,.exam-synthese-sheet table.synthese-subject-table td{font-size:7.5px!important;line-height:1.1!important;padding:1.5px 2px!important;}.exam-synthese-sheet .synthese-signatures{margin-top:6px!important;}}
    </style>
    <div class="exam-synthese-sheet synthese-sheet" style="font-family:Arial,sans-serif;color:#111827;padding:10px;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact">
      <div class="synthese-header" style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:6px">
        <div style="font-size:11pt;line-height:1.35;text-align:left;flex:1">
          <strong style="font-size:11pt">CIRCONSCRIPTION D'EDUCATION DE BASE DE BAGRE</strong><br>
          <span>*-*-*-*-*-*</span><br>
          <strong>ECOLE PRIMAIRE PUBLIQUE DE ${esc(schoolName || '-')}</strong><br>
          <strong>Classe : ${esc(classeLabel || '')}</strong>
        </div>
        <div style="font-size:11pt;line-height:1.35;flex:1;display:flex;flex-direction:column;align-items:center;text-align:center">
          <strong style="font-size:11pt">BURKINA FASO</strong>
          <span>*-*-*-*-*-*</span>
          <em>La Patrie ou la Mort nous Vaincrons</em>
          <strong style="color:#1d4ed8">Année Scolaire : ${esc(activeSchoolYear || '')}</strong>
        </div>
      </div>

      <div class="synthese-title" style="width:100%;text-align:center;margin:10px 0 12px">
        <strong style="font-size:15pt;font-weight:800;letter-spacing:.3px;text-decoration:underline">${esc(title)}</strong>
      </div>
      <div style="text-align:center;font-size:10pt;font-weight:700;margin-bottom:10px">Niveau : ${esc(niveauLabel)}</div>

      <div style="display:grid;grid-template-columns:44% 56%;gap:10px;align-items:start">
        <div>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000;margin-bottom:10px">
            <thead>
              <tr style="background:#f1f5f9">
                <th style="border:1px solid #000;padding:4px 6px;text-align:left">Ayant la moyenne</th>
                <th style="border:1px solid #000;padding:4px 6px">Nombre</th>
                <th style="border:1px solid #000;padding:4px 6px">Pourcentage (%)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${boysAyantMoy}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${boysPct}</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${girlsAyantMoy}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${girlsPct}</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${totalAyantMoy}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${totalPct}</td></tr>
            </tbody>
          </table>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000">
            <tbody>
              <tr><td style="border:1px solid #000;padding:3px 6px;font-weight:700">Nombre d'élèves ayant composé</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;font-weight:700">${totalCompose}</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${boysCompose}</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${girlsCompose}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <div style="font-weight:800;text-align:center;margin-bottom:6px;font-size:11pt">Réussite par Discipline</div>
          <table class="synthese-subject-table" style="width:100%;border-collapse:collapse;border:1px solid #000">
            <thead>
              <tr style="background:#f1f5f9">
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:22%">Matière</th>
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%">Garçons</th>
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%">% Garçons</th>
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#dc2626">Filles</th>
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#dc2626">% Filles</th>
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#15803d">Total</th>
                <th style="border:1px solid #000;padding:5px;white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#15803d">% Total</th>
              </tr>
            </thead>
            <tbody>${subjectRows}</tbody>
          </table>
        </div>
      </div>

      <div class="synthese-difficulties" style="margin:10px auto;width:80%;text-align:center">
        <div style="font-size:13pt;font-weight:700;text-decoration:underline;margin-bottom:4px">Difficultés rencontrées et suggestions</div>
        <div style="border-bottom:1px dotted #333;min-height:22px"></div>
        <div style="border-bottom:1px dotted #333;min-height:22px"></div>
      </div>

      <div class="synthese-signatures" style="margin-top:16px">
        <div style="text-align:center;font-weight:800;text-decoration:underline;font-size:12pt;margin-bottom:4px">Le conseil des maîtres</div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:24px">
          <div class="synthese-teacher-signature" style="flex:1;text-align:center">
            <div style="border-top:1px solid #333;padding-top:4px">
              <div class="digital-signature-title" style="${signatureTitleStyle}">Le / La Maître(sse) chargé(e) du cours</div>
              <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;gap:10px;margin-top:2px">${teacherCards}</div>
            </div>
          </div>
          <div style="flex:1;text-align:center">
            <div style="border-top:1px solid #333;padding-top:4px">
              <div class="digital-signature-title" style="${signatureTitleStyle}">Le / La Directeur / Directrice de l'école</div>
              <div class="synthese-director-signature" style="display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:center!important;gap:10px!important;width:100%">
                ${directorStampSVG ? `<span class="director-stamp-inline" style="display:inline-flex;align-items:center;justify-content:center;transform:scale(1.15);transform-origin:center top">${directorStampSVG}</span>` : ''}
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0">
                  ${directorFullName ? `<span class="digital-signature-name" style="${signatureNameStyle}">${esc(directorFullName)}</span>` : ''}
                  ${signatureImageHTML(directorSignature, 'Signature du Directeur', 'max-height:36px;width:auto;height:auto;object-fit:contain;')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
}
export function examSyntheseCSVRows(context) {
  const rows = Array.isArray(context) ? context : (context.rows || []);
  const subjects = Array.isArray(context) ? arguments[1] || [] : (context.subjects || []);
  const classeLabel = Array.isArray(context) ? (arguments[2] || '') : (context.classeLabel || '');
  const niveau = Array.isArray(context) ? (arguments[3] || 'Niveau École') : (context.niveau || 'Niveau École');
  const sessionLabel = Array.isArray(context) ? (arguments[4] || '') : (context.sessionLabel || '');
  const examNumber = !Array.isArray(context) ? (context.examNumber || examNumberFromExam({ session_label: sessionLabel, name: sessionLabel })) : examNumberFromExam({ session_label: sessionLabel, name: sessionLabel });
  const schoolName = !Array.isArray(context) ? (context.schoolName || '') : '';
  const activeSchoolYear = !Array.isArray(context) ? (context.activeSchoolYear || '') : '';
  const stats = computeExamStats(rows, subjects);
  const boysCompose = rows.filter(r => r.gender === 'M' && !r.abandon).length;
  const girlsCompose = rows.filter(r => r.gender === 'F' && !r.abandon).length;
  const totalCompose = boysCompose + girlsCompose;
  const boysAyantMoy = rows.filter(r => r.gender === 'M' && !r.abandon && r.moyenne != null && r.moyenne >= 5).length;
  const girlsAyantMoy = rows.filter(r => r.gender === 'F' && !r.abandon && r.moyenne != null && r.moyenne >= 5).length;
  const totalAyantMoy = boysAyantMoy + girlsAyantMoy;
  const pct = (p,t)=> t ? ((p/t)*100).toFixed(2).replace('.', ',') : '';
  const title = examBilanTitle(examNumber, niveau);
  const lines = [
    ['CIRCONSCRIPTION D\'EDUCATION DE BASE DE BAGRE', '', '', '', '', '', '', '', '', 'BURKINA FASO'],
    [schoolName ? 'ECOLE PRIMAIRE PUBLIQUE DE ' + schoolName : 'ECOLE PRIMAIRE PUBLIQUE DE ...', '', '', '', '', '', '', '', '', 'Année Scolaire : ' + (activeSchoolYear || '')],
    ['Classe : ' + (classeLabel || ''), '', '', '', '', '', '', '', '', examScopeTitle(niveau)],
    [],
    [title],
    [],
    ['Ayant la moyenne', 'Nombre', 'Pourcentage (%)'],
    ['Garçons', boysAyantMoy, pct(boysAyantMoy, boysCompose)],
    ['Filles', girlsAyantMoy, pct(girlsAyantMoy, girlsCompose)],
    ['Total', totalAyantMoy, pct(totalAyantMoy, totalCompose)],
    [],
    ['Nombre d\'élèves ayant composé', totalCompose],
    ['Garçons', boysCompose],
    ['Filles', girlsCompose],
    [],
    ['Réussite par Discipline'],
    ['Matière', 'Garçons', '% Garçons', 'Filles', '% Filles', 'Total', '% Total'],
    ...stats.bySubject.map(item => [
      item.subject.name,
      item.g,
      pct(item.g, item.boysTotal),
      item.f,
      pct(item.f, item.girlsTotal),
      item.t,
      pct(item.t, item.total)
    ]),
    [],
    ['Le / La Maître(sse) chargé(e) du cours', '', '', '', '', '', 'Le / La Directeur / Directrice de l\'école']
  ];
  return lines;
}
