/**
 * Module Examens Blancs (CM1 / CM2) — utilitaires partagés.
 * Niveaux officiels : Niveau École / Niveau CEB / Niveau Provincial.
 * Notes stockées exclusivement dans `notes_examens_blancs` (jamais les notes trimestrielles).
 */

import { esc, formatPct } from './format.js';
import { isStudentDeces, sortStudents } from './students.js';
import { signatureImageHTML, signatureUrlForProfile } from './signature.js';
import { downloadXLSX, wirePDFExportButton } from './export.js';
import {
  computeSportRows,
  normalizeExamSubjects,
  sportExamNotes,
  sportSubjectFor
} from './examens-blancs-sport.js';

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
  return `BILAN DE L'EXAMEN BLANC N° ${Number(number) || 1} — Niveau : ${examLevelLabel(niveau)}`;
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
      deces: isStudentDeces(student),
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

  const graded = rows.filter(row => row.moyenne != null && !row.abandon && !row.deces);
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
    row.rang = row.deces ? '—' : (row.abandon ? 'A' : (info ? info.rank : ''));
    row.rangTie = info ? info.tie : false;
  });

  return rows;
}

export function rangLabel(row) {
  if (row.deces) return '—';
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
  const active = rows.filter(row => !row.deces);
  const boys = active.filter(row => row.gender === 'M');
  const girls = active.filter(row => row.gender === 'F');
  const count = active.length;
  const graded = active.filter(row => row.moyenne != null && !row.abandon);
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
        <th style="color:#16a34a;background-color:#f0fdf4;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact">Résultat</th>
      </tr>
    </thead>`;
  const overviewBody = rows.map((row, index) => {
    const st = row.gender === 'F' ? EXAM_GIRL_STYLE : '';
    const resultatLabel = (row.abandon || row.deces || row.moyenne == null)
      ? '—'
      : (row.moyenne >= 5 ? 'Admis' : 'Ajourné');
    const resultatStyle = (row.abandon || row.deces || row.moyenne == null)
      ? 'color:#64748b;font-weight:700;'
      : (row.moyenne >= 5 ? 'color:#16a34a;font-weight:700;' : 'color:#dc2626;font-weight:700;');
    return `
      <tr data-exam-overview-row="${esc(row.id)}">
        <td style="${st}">${index + 1}</td>
        <td style="${st}"><strong>${esc(row.full_name)}</strong>${row.abandon ? ' <span style="color:#64748b;font-weight:700">(A)</span>' : ''}${row.deces ? ' <span style="color:#7f1d1d;font-weight:700">(Décès)</span>' : ''}</td>
        <td style="${st}">${row.gender === 'M' ? 'M' : (row.gender === 'F' ? 'F' : '')}</td>
        ${subjects.map(item => `<td data-exam-subject="${esc(item.id)}" style="${st}">${esc(row.values[item.id] ?? '')}</td>`).join('')}
        <td data-exam-total="${esc(row.id)}" style="${EXAM_TOTAL_STYLE}${st}">${row.total != null ? row.total : '—'}</td>
        <td data-exam-moyenne="${esc(row.id)}" style="${EXAM_MOYENNE_STYLE}${st}">${row.moyenne != null ? row.moyenne.toFixed(2) : '—'}</td>
        <td data-exam-rang="${esc(row.id)}" style="${EXAM_RANG_STYLE}${st}">${esc(rangLabel(row))}</td>
        <td data-exam-resultat="${esc(row.id)}" style="${resultatStyle}${st}">${esc(resultatLabel)}</td>
      </tr>`;
  }).join('') || `<tr><td colspan="${subjects.length + 7}">Aucun élève</td></tr>`;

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
    cebName = '',
    activeSchoolYear,
    titulaireName,
    titulaireSignature,
    directorName,
    directorSignature,
    directorStampSVG = '',
    teacherSigners = []
  } = context;
  const number = examNumber || examNumberFromExam({ session_label: sessionLabel, name: sessionLabel });
  const title = examBilanTitle(number, niveau);

  // Candidats ayant composé : au moins une note saisie, hors abandon / décès.
  const composed = (rows || []).filter(row => !row.abandon && !row.deces && row.count > 0);
  const boysCompose = composed.filter(row => row.gender === 'M').length;
  const girlsCompose = composed.filter(row => row.gender === 'F').length;
  const totalCompose = composed.length;
  const pct = (part, total) => (total ? formatPct((part / total) * 100) : '—');

  // Réussite par matière : note >= 5 (seuil officiel de l'examen blanc).
  const bySubject = (subjects || []).map(subject => {
    const passed = gender => composed.filter(row => row.gender === gender
      && row.values[subject.id] != null && row.values[subject.id] !== ''
      && parseFloat(row.values[subject.id]) >= 5).length;
    const g = passed('M');
    const f = passed('F');
    return { subject, g, f, t: g + f };
  });

  const boysPass = composed.filter(row => row.gender === 'M' && row.moyenne != null && row.moyenne >= 5).length;
  const girlsPass = composed.filter(row => row.gender === 'F' && row.moyenne != null && row.moyenne >= 5).length;
  const totalPass = boysPass + girlsPass;

  const subjectRows = bySubject.map(item => `<tr>
      <td style="border:1px solid #000;padding:5px;text-align:left">${esc(item.subject.name)}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center">${item.g}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center">${pct(item.g, boysCompose)}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626">${item.f}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626">${pct(item.f, girlsCompose)}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:700">${item.t}</td>
      <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:700"><strong>${pct(item.t, totalCompose)}</strong></td>
    </tr>`).join('') || '<tr><td colspan="7" style="border:1px solid #000;padding:6px;text-align:center">Aucune matière</td></tr>';

  const signatureTitleStyle = "font-family:Arial,sans-serif!important;font-size:10pt!important;font-weight:700!important;text-decoration:underline!important;line-height:1.2!important";
  const signatureNameStyle = "font-family:Arial,sans-serif!important;font-size:10pt!important;font-weight:700!important;text-decoration:none!important;line-height:1.2!important";
  const teacherStr = String(titulaireName || '').trim();
  const directorFullName = String(directorName || '').trim();
  const teacherCards = (Array.isArray(teacherSigners) && teacherSigners.length
    ? teacherSigners
    : (teacherStr ? [{ name: teacherStr, signature_url: titulaireSignature }] : [])
  ).map(person => {
    const name = String((person && (person.full_name || person.name)) || '').trim();
    const url = (person && person.signature_url) || signatureUrlForProfile(person);
    return `<div class="synthese-teacher-signature" style="min-width:70px;display:flex;flex-direction:column;align-items:center;text-align:center">
      ${signatureImageHTML(url, `Signature de ${name || 'enseignant'}`, 'display:block;margin:2px auto;max-height:34px;width:auto;height:auto;object-fit:contain;')}
      ${name ? `<div class="digital-signature-name" style="${signatureNameStyle}">${esc(name)}</div>` : ''}
    </div>`;
  }).join('');

  return `
    <style>
      .exam-synthese-sheet{box-sizing:border-box;width:100%;max-width:283mm;padding:8px;font:10pt Arial,sans-serif;line-height:1.3;color:#111827;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
      .exam-synthese-sheet .synthese-header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:2px solid #000;padding-bottom:8px}
      .exam-synthese-sheet .synthese-header>div{font-size:10.5pt;line-height:1.45}
      .exam-synthese-sheet .synthese-title{width:100%;text-align:center;margin:14px 0 8px}
      .exam-synthese-sheet .synthese-title strong{font-size:14pt;font-weight:800;letter-spacing:.2px;text-decoration:underline}
      .exam-synthese-sheet .synthese-compose{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:24px;margin:6px 0 12px;font-size:10.5pt}
      .exam-synthese-sheet table.synthese-summary{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10pt}
      .exam-synthese-sheet table.synthese-summary th,.exam-synthese-sheet table.synthese-summary td{border:1px solid #000;padding:5px 4px;text-align:center;vertical-align:middle;white-space:normal;overflow-wrap:break-word;line-height:1.2}
      .exam-synthese-sheet table.synthese-summary th:first-child,.exam-synthese-sheet table.synthese-summary td:first-child{text-align:left;width:28%}
      .exam-synthese-sheet .synthese-signatures{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-top:18px}
      .exam-synthese-sheet .synthese-teacher-signature{min-height:24px;padding:1px;page-break-inside:avoid;break-inside:avoid;}
      .exam-synthese-sheet .synthese-director-signature .digital-signature-stamp{max-height:36px!important;}
      .exam-synthese-sheet .director-stamp-inline .blue-circular-stamp{width:118px!important;height:118px!important;min-width:118px!important;min-height:118px!important;}
      @media print{@page{size:A4 landscape;margin:8mm;}.exam-synthese-sheet{width:283mm!important;max-width:283mm!important;padding:4px!important;}.exam-synthese-sheet .synthese-signatures{margin-top:12px!important;}}
    </style>
    <div class="exam-synthese-sheet synthese-sheet">
      <div class="synthese-header">
        <div style="text-align:left;flex:1">
          <strong style="font-size:11pt">CEB de ${esc(cebName || '')}</strong><br>
          <strong>École :</strong> ${esc(schoolName || '—')}<br>
          <strong>Classe :</strong> ${esc(classeLabel || '—')}
        </div>
        <div style="text-align:right;flex:1">
          <strong style="font-size:11pt">Burkina Faso</strong><br>
          <em>La Patrie ou la Mort, nous vaincrons</em><br>
          <strong>Année scolaire :</strong> ${esc(activeSchoolYear || '—')}
        </div>
      </div>

      <div class="synthese-title">
        <strong>${esc(title)}</strong>
      </div>

      <table class="synthese-summary" style="margin-bottom:12px">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="border:1px solid #000;padding:5px;text-align:left">Récapitulatif général</th>
            <th style="border:1px solid #000;padding:5px">Garçons</th>
            <th style="border:1px solid #000;padding:5px">Filles</th>
            <th style="border:1px solid #000;padding:5px">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="border:1px solid #000;padding:5px;text-align:left"><strong>Ayant composé</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center"><strong>${boysCompose}</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626"><strong>${girlsCompose}</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:800">${totalCompose}</td>
          </tr>
          <tr>
            <td style="border:1px solid #000;padding:5px;text-align:left"><strong>Admis (≥ 5/10)</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center"><strong>${boysPass}</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626"><strong>${girlsPass}</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:800">${totalPass}</td>
          </tr>
          <tr>
            <td style="border:1px solid #000;padding:5px;text-align:left"><strong>Pourcentage de réussite (%)</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center"><strong>${pct(boysPass, boysCompose)}</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626"><strong>${pct(girlsPass, girlsCompose)}</strong></td>
            <td style="border:1px solid #000;padding:5px;text-align:center;color:#15803d;font-weight:800"><strong>${pct(totalPass, totalCompose)}</strong></td>
          </tr>
        </tbody>
      </table>

      <div style="text-align:center;font-size:11pt;font-weight:700;margin:8px 0 6px">Résultats détaillés par matière</div>

      <table class="synthese-summary">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="border:1px solid #000;padding:5px;text-align:left">Matière</th>
            <th style="border:1px solid #000;padding:5px">Garçons</th>
            <th style="border:1px solid #000;padding:5px">% Garçons</th>
            <th style="border:1px solid #000;padding:5px;color:#dc2626">Filles</th>
            <th style="border:1px solid #000;padding:5px;color:#dc2626">% Filles</th>
            <th style="border:1px solid #000;padding:5px;color:#15803d">Total</th>
            <th style="border:1px solid #000;padding:5px;color:#15803d">% Total</th>
          </tr>
        </thead>
        <tbody>
          ${subjectRows}
        </tbody>
      </table>

      <div class="synthese-difficulties" style="margin:16px auto 0;width:82%;text-align:center">
        <div style="font-size:12pt;font-weight:700;text-decoration:underline;margin-bottom:6px">Difficultés rencontrées</div>
        <div style="border-bottom:1px dotted #333;min-height:24px"></div>
        <div style="border-bottom:1px dotted #333;min-height:24px"></div>
      </div>

      <div class="synthese-signatures">
        <div style="flex:1;text-align:center">
          <div class="digital-signature-title" style="${signatureTitleStyle}">Titulaire(s)</div>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;gap:12px;margin-top:4px">${teacherCards}</div>
        </div>
        <div style="flex:1;text-align:center">
          <div class="digital-signature-title" style="${signatureTitleStyle}">Le / La Directeur / Directrice de l'école</div>
          <div class="synthese-director-signature" style="display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:center!important;gap:10px!important;width:100%;margin-top:4px">
            ${directorStampSVG ? `<span class="director-stamp-inline" style="display:inline-flex;align-items:center;justify-content:center;transform:scale(1.15);transform-origin:center top">${directorStampSVG}</span>` : ''}
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0">
              ${directorFullName ? `<span class="digital-signature-name" style="${signatureNameStyle}">${esc(directorFullName)}</span>` : ''}
              ${signatureImageHTML(directorSignature, 'Signature du Directeur', 'max-height:36px;width:auto;height:auto;object-fit:contain;')}
            </div>
          </div>
        </div>
      </div>
    </div>`;
}
/* ====================================================================
 * Bilan CEB des Examens Blancs — une ligne par école.
 * ================================================================== */

export const EXAM_BILAN_CLASS_LEVELS = ['CM2', 'CM1'];
export const EXAM_BILAN_PASS_AVERAGE = 5;

/** Ramène un libellé de classe à « CM2 » ou « CM1 » (vide si autre niveau). */
export function examBilanClassLevel(label) {
  const raw = String(label == null ? '' : label)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (/\bCM\s*2\b/.test(raw)) return 'CM2';
  if (/\bCM\s*1\b/.test(raw)) return 'CM1';
  return '';
}

function uniqueIds(list) {
  return [...new Set((list || []).filter(value => value != null && value !== '').map(String))];
}

function chunkList(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

/**
 * Lecture paginée `.range(from, to)` : aucun résultat n'est tronqué par le
 * plafond de 1 000 lignes de Supabase.
 */
async function selectInPages(supabase, table, columns, column, ids, chunkSize = 10) {
  const out = [];
  for (const slice of chunkList(uniqueIds(ids), chunkSize)) {
    let from = 0;
    for (;;) {
      const { data, error } = await supabase
        .from(table)
        .select(columns)
        .in(column, slice)
        .order('id', { ascending: true })
        .range(from, from + 999);
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      out.push(...rows);
      if (rows.length < 1000) break;
      from += 1000;
    }
  }
  return out;
}

function emptyBilanTotals() {
  return { composedG: 0, composedF: 0, composedT: 0, passG: 0, passF: 0, passT: 0 };
}

/**
 * Charge le bilan de l'examen blanc n° `examNumber` pour les écoles données,
 * sur la classe / niveau sélectionné (CM2 ou CM1).
 */
export async function loadExamBilanCEBData(supabase, {
  schoolIds = [],
  examNumber = 1,
  classeLevel = 'CM2'
} = {}) {
  const number = Number(examNumber) || 1;
  const level = examBilanClassLevel(classeLevel) || 'CM2';
  const ids = uniqueIds(schoolIds);
  const empty = { examNumber: number, classeLevel: level, rows: [], totals: emptyBilanTotals() };
  if (!supabase || !ids.length) return empty;

  const [schools, allClasses] = await Promise.all([
    selectInPages(supabase, 'schools', 'id,name', 'id', ids),
    selectInPages(supabase, 'classes', 'id,name,level,school_id', 'school_id', ids, 20)
  ]);
  const schoolNameById = new Map(schools.map(school => [
    String(school.id),
    String(school.name || '').trim() || 'École sans nom'
  ]));
  const classes = allClasses.filter(cls =>
    examBilanClassLevel(`${cls.level || ''} ${cls.name || ''}`) === level
  );
  if (!classes.length) return empty;

  const exams = await selectInPages(supabase, 'exam_blancs', '*', 'class_id', classes.map(cls => cls.id), 10);
  const examByClass = new Map();
  exams.forEach(exam => {
    if (examNumberFromExam(exam) !== number) return;
    const key = String(exam.class_id);
    const current = examByClass.get(key);
    if (!current || (examLevelLabel(exam.niveau) === 'Niveau CEB' && examLevelLabel(current.niveau) !== 'Niveau CEB')) {
      examByClass.set(key, exam);
    }
  });
  if (!examByClass.size) return empty;

  const [studentRows, subjectRows, noteRows, sportRecords] = await Promise.all([
    selectInPages(supabase, 'students', '*', 'class_id', classes.map(cls => cls.id), 10),
    selectInPages(supabase, 'matieres', '*', 'class_id', classes.map(cls => cls.id), 10),
    selectInPages(supabase, 'notes_examens_blancs', '*', 'exam_blanc_id', [...examByClass.values()].map(exam => exam.id), 5),
    selectInPages(supabase, 'notes_sport_examens_blancs', '*', 'exam_blanc_id', [...examByClass.values()].map(exam => exam.id), 5)
      .catch(() => [])
  ]);

  const groupBy = (list, keyFn) => {
    const map = new Map();
    (list || []).forEach(row => {
      const key = keyFn(row);
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    });
    return map;
  };
  const studentsByClass = groupBy(studentRows, row => String(row.class_id || row.classe_id || ''));
  const subjectsByClass = groupBy(subjectRows, row => String(row.class_id || ''));
  const notesByExam = groupBy(noteRows, row => String(row.exam_blanc_id || ''));
  const sportByExam = groupBy(sportRecords, row => String(row.exam_blanc_id || ''));

  const rowsBySchool = new Map();
  classes.forEach(cls => {
    const schoolId = String(cls.school_id || '');
    if (!schoolId || rowsBySchool.has(schoolId)) return;
    rowsBySchool.set(schoolId, {
      schoolId,
      schoolName: schoolNameById.get(schoolId) || 'École sans nom',
      ...emptyBilanTotals()
    });
  });

  classes.forEach(cls => {
    const classId = String(cls.id);
    const exam = examByClass.get(classId);
    if (!exam) return;
    const row = rowsBySchool.get(String(cls.school_id || ''));
    if (!row) return;
    const students = sortStudents(studentsByClass.get(classId) || []);
    const subjects = normalizeExamSubjects(subjectsByClass.get(classId) || []);
    const sportSubject = sportSubjectFor(subjects);
    const sportRows = computeSportRows(students, sportByExam.get(String(exam.id)) || []);
    const examNotes = [
      ...(notesByExam.get(String(exam.id)) || []),
      ...sportExamNotes(sportRows, sportSubject ? sportSubject.id : null)
    ];
    const studentRowsComputed = computeExamRows(students, subjects, examNotes);
    studentRowsComputed.forEach(studentRow => {
      if (studentRow.abandon || studentRow.deces || !studentRow.count) return;
      const isBoy = studentRow.gender === 'M';
      const isGirl = studentRow.gender === 'F';
      if (isBoy) row.composedG += 1;
      else if (isGirl) row.composedF += 1;
      const passed = studentRow.moyenne != null && studentRow.moyenne >= EXAM_BILAN_PASS_AVERAGE;
      if (!passed) return;
      if (isBoy) row.passG += 1;
      else if (isGirl) row.passF += 1;
    });
  });

  const rows = Array.from(rowsBySchool.values())
    .map(row => ({
      ...row,
      composedT: row.composedG + row.composedF,
      passT: row.passG + row.passF
    }))
    .sort((left, right) => left.schoolName.localeCompare(right.schoolName, 'fr'));

  const totals = rows.reduce((acc, row) => ({
    composedG: acc.composedG + row.composedG,
    composedF: acc.composedF + row.composedF,
    composedT: acc.composedT + row.composedT,
    passG: acc.passG + row.passG,
    passF: acc.passF + row.passF,
    passT: acc.passT + row.passT
  }), emptyBilanTotals());

  return { examNumber: number, classeLevel: level, rows, totals };
}

function bilanPctText(part, total) {
  if (!total) return '—';
  return formatPct((part / total) * 100);
}

/** Feuille CEB du bilan des examens blancs : une ligne par école + TOTAL CEB. */
export function renderExamBilanCEBHTML({
  data,
  activeSchoolYear = '',
  signerTitle = 'Le Chef de la CEB',
  signerName = '',
  signatureUrl = ''
}) {
  const rows = (data && data.rows) || [];
  const totals = (data && data.totals) || emptyBilanTotals();
  const number = (data && data.examNumber) || 1;
  const level = (data && data.classeLevel) || 'CM2';
  const border = 'border:1px solid #000;padding:4px 5px';
  const classesLabel = /CM1/i.test(level) && !/CM2/i.test(level) ? 'CM1' : (/CM2/i.test(level) ? 'CM2' : level);
  const title = `BILAN DE L'EXAMEN BLANC N° ${number}`;

  const bodyRow = (row, options = {}) => {
    const bold = options.bold ? 'font-weight:800;' : '';
    const background = options.bold ? 'background:#f1f5f9;' : '';
    const cell = (value, color, extra = '') =>
      `<td style="${border};text-align:center;color:${color};${background}${bold}${extra}">${esc(value)}</td>`;
    return `<tr>
      <td style="${border};text-align:left;${background}${bold}">${esc(row.schoolName)}</td>
      ${cell(row.composedG, '#111827')}
      ${cell(row.composedF, '#dc2626')}
      ${cell(row.composedT, '#15803d')}
      ${cell(row.passG, '#111827')}
      ${cell(bilanPctText(row.passG, row.composedG), '#111827')}
      ${cell(row.passF, '#dc2626')}
      ${cell(bilanPctText(row.passF, row.composedF), '#dc2626')}
      ${cell(row.passT, '#15803d')}
      ${cell(bilanPctText(row.passT, row.composedT), '#15803d')}
    </tr>`;
  };

  return `
    <div class="landscape-sheet wide-sheet exam-bilan-ceb-sheet" style="background:#fff;color:#111827;padding:14px 16px;font-family:Arial,sans-serif">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px">
        <div style="font-size:9.5pt;line-height:1.35;font-weight:700;text-align:left">
          <div>Circonscription d'Éducation de Base de ${cebName || ''}</div>
          <div>Classes : ${esc(classesLabel)}</div>
        </div>
        <div style="text-align:right;font-size:9.5pt;line-height:1.35;font-weight:700;white-space:nowrap">
          <div>Burkina Faso</div>
          <div><em>La Patrie ou la Mort, nous vaincrons</em></div>
          <div>Année scolaire : ${esc(activeSchoolYear || '—')}</div>
        </div>
      </div>

      <h2 style="text-align:center;font-size:12pt;font-weight:800;text-transform:uppercase;margin:6px 0 10px;text-decoration:underline">
        ${esc(title)}
      </h2>

      <div style="text-align:center;font-size:9.5pt;font-weight:700;margin-bottom:8px">
        Nombre d'écoles : ${rows.length}
      </div>

      <div style="display:flex;justify-content:center;flex-wrap:wrap;gap:14px;border:1px solid #000;background:#f8fafc;padding:5px 10px;margin-bottom:10px;font-size:9.5pt">
        <span><strong>Ayant composé :</strong> <span style="color:#111827;font-weight:700">G ${totals.composedG}</span> · <span style="color:#dc2626;font-weight:700">F ${totals.composedF}</span> · <span style="color:#15803d;font-weight:800">T ${totals.composedT}</span></span>
        <span>| <strong>Ayant eu la moyenne :</strong> <span style="color:#111827;font-weight:700">G ${totals.passG}</span> · <span style="color:#dc2626;font-weight:700">F ${totals.passF}</span> · <span style="color:#15803d;font-weight:800">T ${totals.passT}</span></span>
        <span>| <strong>Seuil de réussite :</strong> moyenne ≥ ${EXAM_BILAN_PASS_AVERAGE}</span>
      </div>

      <div class="table-wrap" style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:9.5px">
          <thead>
            <tr>
              <th rowspan="2" style="${border};background:#f1f5f9;text-align:left;min-width:150px">École</th>
              <th colspan="3" style="${border};background:#f1f5f9">Ayant composé</th>
              <th colspan="6" style="${border};background:#f1f5f9">Ayant eu la moyenne</th>
            </tr>
            <tr>
              <th style="${border};background:#f8fafc;color:#111827">G</th>
              <th style="${border};background:#f8fafc;color:#dc2626">F</th>
              <th style="${border};background:#f8fafc;color:#15803d">T</th>
              <th style="${border};background:#f8fafc;color:#111827">G</th>
              <th style="${border};background:#f8fafc;color:#111827">% G</th>
              <th style="${border};background:#f8fafc;color:#dc2626">F</th>
              <th style="${border};background:#f8fafc;color:#dc2626">% F</th>
              <th style="${border};background:#f8fafc;color:#15803d">Total</th>
              <th style="${border};background:#f8fafc;color:#15803d">% Total</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(row => bodyRow(row)).join('') || '<tr><td colspan="10" style="border:1px solid #000;padding:8px;text-align:center;color:#64748b">Aucun examen blanc enregistré pour cette sélection.</td></tr>'}
          </tbody>
          <tfoot>
            ${bodyRow({ schoolName: 'TOTAL CEB', ...totals }, { bold: true })}
          </tfoot>
        </table>
      </div>

      <div style="margin-top:14px;display:flex;justify-content:flex-end;break-inside:avoid">
        <div style="text-align:center;min-width:280px">
          <div style="font-size:10px">Fait à ${cebName || ''}, le ${esc(new Date().toLocaleDateString('fr-FR'))}</div>
          <div style="font-weight:800;margin-top:6px">${esc(signerTitle)}</div>
          ${signatureUrl ? `<div style="margin-top:4px"><img src="${esc(signatureUrl)}" alt="" style="max-height:48px;max-width:150px"></div>` : '<div style="height:48px"></div>'}
          <div style="border-top:1px solid #000;margin-top:6px;padding-top:3px;font-weight:700">${esc(signerName || '________________')}</div>
        </div>
      </div>
    </div>`;
}

/** Lignes Excel du bilan CEB (une ligne par école + TOTAL CEB). */
export function examBilanCEBExcelRows(data, { activeSchoolYear = '' } = {}) {
  const rows = (data && data.rows) || [];
  const totals = (data && data.totals) || emptyBilanTotals();
  const head = [
    'École',
    'Composé G', 'Composé F', 'Composé T',
    'Moyenne G', '% G', 'Moyenne F', '% F', 'Moyenne Total', '% Total'
  ];
  const toRow = row => [
    row.schoolName,
    row.composedG, row.composedF, row.composedT,
    row.passG, bilanPctText(row.passG, row.composedG),
    row.passF, bilanPctText(row.passF, row.composedF),
    row.passT, bilanPctText(row.passT, row.composedT)
  ];
  return [
    ['CEB DE ' + (cebName || '').toUpperCase()],
    [`Année scolaire : ${activeSchoolYear || ''}`],
    [`BILAN DE L'EXAMEN BLANC N° ${(data && data.examNumber) || 1} — CLASSE / NIVEAU : ${(data && data.classeLevel) || 'CM2'}`],
    [],
    head,
    ...rows.map(toRow),
    ['TOTAL CEB', ...toRow({ schoolName: '', ...totals }).slice(1)],
    [],
    ['Le Chef de la CEB']
  ];
}

/**
 * Monte la vue « 📊 Bilan Examens Blancs CEB » : sélecteurs Numéro et
 * Classe / Niveau (CM2 / CM1), tableau par école, TOTAL CEB, exports.
 */
export async function mountExamBilanCEBView({
  container,
  supabase,
  schoolIds = [],
  activeSchoolYear = '',
  signerTitle = 'Le Chef de la CEB',
  signerName = '',
  signatureUrl = '',
  examNumber = 1,
  classeLevel = 'CM2',
  isActive
}) {
  if (!container) return null;
  let currentNumber = Number(examNumber) || 1;
  let currentLevel = examBilanClassLevel(classeLevel) || 'CM2';
  let currentData = null;

  container.innerHTML = `
    <div class="card no-print">
      <h3 style="margin-top:0">📊 Bilan Examens Blancs CEB</h3>
      <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
        <div class="form-group" style="margin:0;min-width:200px">
          <label for="examBilanNumber">Numéro de l'examen blanc</label>
          <select id="examBilanNumber">
            ${EXAM_NUMBERS.map(num => `<option value="${num}"${Number(num) === currentNumber ? ' selected' : ''}>${esc(examNumberLabel(num))}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin:0;min-width:180px">
          <label for="examBilanLevel">Classe / Niveau</label>
          <select id="examBilanLevel">
            ${EXAM_BILAN_CLASS_LEVELS.map(level => `<option value="${level}"${level === currentLevel ? ' selected' : ''}>${level}</option>`).join('')}
          </select>
        </div>
        <button type="button" class="btn secondary" id="examBilanPdfBtn">📄 Exporter en PDF</button>
        <button type="button" class="btn secondary" id="examBilanExcelBtn">📥 Exporter en Excel</button>
      </div>
    </div>
    <div id="examBilanCebSheet" style="margin-top:16px"></div>`;

  const sheetHost = container.querySelector('#examBilanCebSheet');
  const baseName = () => `bilan_examen_blanc_${currentNumber}_${currentLevel}`;

  async function load() {
    if (sheetHost) sheetHost.innerHTML = '<div class="card"><p style="color:#64748b;margin:0">Chargement du bilan…</p></div>';
    try {
      const data = await loadExamBilanCEBData(supabase, {
        schoolIds,
        examNumber: currentNumber,
        classeLevel: currentLevel
      });
      if (typeof isActive === 'function' && !isActive()) return null;
      currentData = data;
      if (sheetHost) {
        sheetHost.innerHTML = renderExamBilanCEBHTML({
          data,
          activeSchoolYear,
          signerTitle,
          signerName,
          signatureUrl
        });
      }
      return data;
    } catch (error) {
      if (sheetHost) {
        sheetHost.innerHTML = `<div class="card" role="alert" style="color:#b91c1c">Impossible de charger le bilan : ${esc(error?.message || error || 'erreur inconnue')}</div>`;
      }
      return null;
    }
  }

  container.querySelector('#examBilanNumber')?.addEventListener('change', event => {
    currentNumber = Number(event.target.value) || 1;
    load();
  });
  container.querySelector('#examBilanLevel')?.addEventListener('change', event => {
    currentLevel = examBilanClassLevel(event.target.value) || 'CM2';
    load();
  });
  wirePDFExportButton(
    container.querySelector('#examBilanPdfBtn'),
    () => sheetHost,
    () => `${baseName()}.pdf`,
    { orientation: 'landscape', format: 'a4', margin: 6 }
  );
  container.querySelector('#examBilanExcelBtn')?.addEventListener('click', () => {
    downloadXLSX(`${baseName()}.xlsx`, [{
      name: 'Bilan Examens Blancs',
      rows: examBilanCEBExcelRows(currentData || { examNumber: currentNumber, classeLevel: currentLevel, rows: [], totals: emptyBilanTotals() }, { activeSchoolYear })
    }]);
  });

  return load();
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
  const composed = rows.filter(r => !r.abandon && !r.deces && r.count > 0);
  const boysCompose = composed.filter(r => r.gender === 'M').length;
  const girlsCompose = composed.filter(r => r.gender === 'F').length;
  const totalCompose = composed.length;
  const bySubject = subjects.map(subject => {
    const passed = gender => composed.filter(r => r.gender === gender
      && r.values[subject.id] != null && r.values[subject.id] !== ''
      && parseFloat(r.values[subject.id]) >= 5).length;
    const g = passed('M');
    const f = passed('F');
    return { subject, g, f, t: g + f };
  });
  const boysPass = composed.filter(r => r.gender === 'M' && r.moyenne != null && r.moyenne >= 5).length;
  const girlsPass = composed.filter(r => r.gender === 'F' && r.moyenne != null && r.moyenne >= 5).length;
  const totalPass = boysPass + girlsPass;
  const pct = (p,t)=> t ? ((p/t)*100).toFixed(2).replace('.', ',') : '';
  const title = examBilanTitle(examNumber, niveau);
  const lines = [
    ['CEB de ' + (cebName || ''), '', '', '', '', '', '', '', '', 'Burkina Faso'],
    [schoolName ? 'École : ' + schoolName : 'École : —', '', '', '', '', '', '', '', '', 'La Patrie ou la Mort, nous vaincrons'],
    ['Classe : ' + (classeLabel || ''), '', '', '', '', '', '', '', '', 'Année scolaire : ' + (activeSchoolYear || '')],
    [],
    [title],
    [],
    ['Récapitulatif général'],
    ['Ayant composé', boysCompose, girlsCompose, totalCompose],
    ['Admis (≥ 5/10)', boysPass, girlsPass, totalPass],
    ['Pourcentage de réussite (%)', pct(boysPass, boysCompose), pct(girlsPass, girlsCompose), pct(totalPass, totalCompose)],
    [],
    ['Résultats détaillés par matière'],
    ['Matière', 'Garçons', '% Garçons', 'Filles', '% Filles', 'Total', '% Total'],
    ...bySubject.map(item => [
      item.subject.name,
      item.g,
      pct(item.g, boysCompose),
      item.f,
      pct(item.f, girlsCompose),
      item.t,
      pct(item.t, totalCompose)
    ]),
    [],
    ['Difficultés rencontrées'],
    [],
    ['Titulaire(s)', '', '', '', '', 'Le / La Directeur / Directrice de l\'école']
  ];
  return lines;
}
