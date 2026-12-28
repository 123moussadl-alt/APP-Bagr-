/**
 * Générateur de bulletins trimestriels imprimables (A4).
 * Utilisé par Titulaire, Encadreur et Directeur.
 */

import { esc } from './format.js';
import { sortStudents } from './students.js';
import { signatureImageHTML, signatureUrlForProfile } from './signature.js';

function findNote(notes, eleveId, matiereId, term) {
  if (!notes) return null;
  return notes.find(n => {
    const ne = (n.eleve_id != null && n.eleve_id !== '') ? n.eleve_id : n.student_id;
    const nm = (n.matiere_id != null && n.matiere_id !== '') ? n.matiere_id : n.subject_id;
    const nt = (n.trimestre != null && n.trimestre !== '')
      ? n.trimestre
      : (n.trimester != null && n.trimester !== '' ? n.trimester : n.term);
    // Comparaison texte : un UUID lu comme chaîne ne doit jamais être ignoré
    // parce qu'un identifiant local était numérique.
    // Une note sans trimestre enregistré reste la note du trimestre demandé :
    // elle ne doit jamais faire disparaître l'élève du bulletin.
    const noteTerm = (nt == null || String(nt).trim() === '') ? term : parseInt(nt, 10);
    const sameTerm = Number.isNaN(noteTerm) || noteTerm === term;
    return String(ne) === String(eleveId)
      && String(nm) === String(matiereId)
      && sameTerm;
  }) || null;
}

function noteVal(n) {
  if (!n) return null;
  if (n.note != null && n.note !== '') return n.note;
  if (n.valeur != null && n.valeur !== '') return n.valeur;
  if (n.score != null && n.score !== '') return n.score;
  return null;
}

/**
 * Note numérique utilisable. `0` est une vraie note : elle ne doit jamais être
 * traitée comme une note absente (filtres sur 0, chaîne vide, null, NaN).
 */
function gradeNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function studentStatusKey(student) {
  return String(student && (student.status ?? student.statut) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

/** Abandon explicite seulement ('A' ou « abandon »). */
function isAbandonStudent(student) {
  const status = studentStatusKey(student);
  return status === 'A' || status === 'ABANDON' || status === 'ABANDONNE' || status === 'ABANDONNEE';
}

/**
 * Un élève n'est retiré des bulletins que s'il est explicitement abandon,
 * décédé ou « transféré sortant ». Les statuts 'R', 'T' ou vides restent inclus.
 */
function isExcludedStudent(student) {
  if (isAbandonStudent(student)) return true;
  const status = studentStatusKey(student);
  return status === 'DECEDE' || status === 'DECES' || status === 'TRANSFERE SORTANT';
}

function rankSuffix(rank, isGirl, tie) {
  let s = rank === 1 ? (isGirl ? 'ère' : 'er') : 'e';
  if (tie) s += ' ex';
  return rank + s;
}

function isFemaleStudent(student) {
  const gender = String(student && (student.gender || student.sexe) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return gender === 'F' || gender === 'FILLE' || gender === 'FEMININ';
}

function appreciationFor(moy) {
  if (moy == null || isNaN(moy)) return '—';
  const value = Number(moy);
  if (value >= 8.5) return 'Excellent travail';
  if (value >= 7.0) return 'Très bien';
  if (value >= 6.0) return 'Bien';
  if (value >= 5.0) return 'Assez bien';
  if (value >= 4.0) return 'Passable — Peut mieux faire';
  return "Insuffisant — Doit redoubler d'efforts";
}

/**
 * Mise en page des bulletins trimestriels : strictement 2 bulletins par page
 * A4 paysage, avec une ligne de découpe verticale entre les deux.
 */
const TRIMESTER_BULLETIN_STYLE = `
<style>
  .bulletin-trimestre-grid { display:block;width:100%;max-width:100%;box-sizing:border-box; }
  .bulletin-trimestre-grid .bulletin-pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12mm;
    width: 100%;
    height: 100%;
    page-break-inside: avoid;
    break-inside: avoid;
    page-break-after: always;
    break-after: page;
  }
  .bulletin-trimestre-grid .bulletin-pair:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .bulletin-trimestre-grid .bulletin-sheet {
    max-width: 100%;
    width: 100%;
    margin: 0;
    padding: 8px 10px;
    box-sizing: border-box;
    page-break-after: auto;
    break-after: auto;
    page-break-inside: avoid;
    break-inside: avoid;
    border: 1.5px solid #000;
    font-size: 9.5pt;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .bulletin-trimestre-grid .bulletin-sheet table { width:100%;border-collapse:collapse;table-layout:fixed; }
  .bulletin-trimestre-grid .bulletin-sheet td,
  .bulletin-trimestre-grid .bulletin-sheet th { overflow-wrap:anywhere;word-wrap:break-word; }
  .bulletin-sheet .blue-circular-stamp { width:118px !important;height:118px !important;min-width:118px !important;min-height:118px !important; }
  .bulletin-trimestre-grid .bulletin-pair:not(.bulletin-pair--solo) > .bulletin-sheet:first-child {
    border-right: 1px dashed #94a3b8;
    position: relative;
  }
  .bulletin-trimestre-grid .bulletin-pair:not(.bulletin-pair--solo) > .bulletin-sheet:first-child::before,
  .bulletin-trimestre-grid .bulletin-pair:not(.bulletin-pair--solo) > .bulletin-sheet:first-child::after {
    content: '✂';
    position: absolute;
    right: -7mm;
    font-size: 10pt;
    color: #94a3b8;
    line-height: 1;
  }
  .bulletin-trimestre-grid .bulletin-pair:not(.bulletin-pair--solo) > .bulletin-sheet:first-child::before { top: 2mm; }
  .bulletin-trimestre-grid .bulletin-pair:not(.bulletin-pair--solo) > .bulletin-sheet:first-child::after { bottom: 2mm; }
  @media print {
    @page { size: A4 landscape; margin: 6mm; }
    .bulletin-trimestre-grid .bulletin-pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      page-break-inside: avoid;
      break-inside: avoid;
      page-break-after: always;
      break-after: page;
    }
    .bulletin-trimestre-grid .bulletin-pair:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .bulletin-trimestre-grid .bulletin-sheet {
      page-break-after: auto !important;
      break-after: auto !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      box-shadow: none !important;
      border: 1.5px solid #000 !important;
    }
    .bulletin-trimestre-grid .bulletin-pair:not(.bulletin-pair--solo) > .bulletin-sheet:first-child {
      border-right: 1px dashed #94a3b8 !important;
    }
  }
</style>`;

export function renderBulletinsHTML({
  students, subjects, notes, term, className, schoolName, teacherName, teacherSigners,
  directorName = '', directorSignatureUrl = '', directorStampHTML = ''
}) {
  const signerList = (Array.isArray(teacherSigners) ? teacherSigners : []).filter(Boolean);
  const teacherSignatures = signerList
    .map(person => signatureImageHTML(
      signatureUrlForProfile(person),
      'Signature du Maître',
      'display:block;margin:2px auto;max-height:34px;width:auto;height:auto;object-fit:contain;'
    ))
    .filter(Boolean)
    .join('');
  const teacherNames = signerList
    .map(person => String(person.full_name || '').trim())
    .filter(Boolean)
    .join(', ') || String(teacherName || '').trim();
  // Tout l'effectif de la classe reçoit un bulletin (sauf abandon / décès /
  // transfert sortant explicites). Un statut 'R', 'T' ou vide n'exclut jamais,
  // et un élève qui a au moins une note garde toujours son bulletin.
  const roster = sortStudents(students || []);
  const stats = roster.map(s => {
    let sumPoints = 0, sumPN = 0, sumCoef = 0, count = 0;
    const rows = subjects.map(sub => {
      const n = findNote(notes, s.id, sub.id, term);
      const raw = noteVal(n);
      const note = gradeNumber(raw);
      if (note != null) {
        const max = parseFloat(sub.max) || 10;
        const coef = parseFloat(sub.coef) || 1;
        sumPoints += note;
        sumPN += (note / max) * coef;
        sumCoef += coef;
        count++;
      }
      return { sub, note: raw };
    });
    const moy = (count > 0 && sumCoef > 0) ? (sumPN / sumCoef * 10) : null;
    return { s, rows, sumPoints, moy, count, isGirl: isFemaleStudent(s) };
  }).filter(x => !isExcludedStudent(x.s) || x.count > 0);

  const graded = stats.filter(x => x.moy != null);
  const composedCount = graded.length;
  const sorted = [...graded].sort((a, b) => b.moy - a.moy);
  const rankMap = {};
  const moyCount = {};
  graded.forEach(x => { const k = x.moy.toFixed(4); moyCount[k] = (moyCount[k] || 0) + 1; });
  let lastMoy = null, lastRank = 0;
  sorted.forEach((x, i) => {
    const k = x.moy.toFixed(4);
    if (lastMoy === null || k !== lastMoy) { lastRank = i + 1; lastMoy = k; }
    rankMap[x.s.id] = { rank: lastRank, tie: (moyCount[k] || 0) > 1 };
  });

  const termLabel = term === 1 ? '1er TRIMESTRE' : (term === 2 ? '2e TRIMESTRE' : '3e TRIMESTRE');

  const cards = stats.map(x => {
    const r = rankMap[x.s.id];
    const abandon = isAbandonStudent(x.s);
    const rang = abandon ? 'A' : (r ? rankSuffix(r.rank, x.isGirl, r.tie) : '—');
    const nameStyle = x.isGirl ? 'color:#dc2626;font-weight:700' : 'font-weight:700';
    const sumMax = subjects.reduce((a, s) => a + (parseFloat(s.max) || 10), 0);
    const rowsHtml = x.rows.map(row => {
      const shown = gradeNumber(row.note);
      const noteTxt = shown != null ? (esc(shown) + ' / ' + esc(row.sub.max)) : '—';
      return '<tr>' +
        '<td style="border:1px solid #333;padding:6px">' + esc(row.sub.name) + '</td>' +
        '<td style="border:1px solid #333;padding:6px;text-align:center;font-weight:700">' + noteTxt + '</td>' +
        '</tr>';
    }).join('') || '<tr><td colspan="2" style="border:1px solid #333;padding:6px;text-align:center">Aucune matière</td></tr>';
    const printExact = '-webkit-print-color-adjust:exact;print-color-adjust:exact';
    const totalRow = '<tr style="' + printExact + '">' +
      '<td style="border:1px solid #333;padding:6px;color:#047857;font-weight:700">TOTAL</td>' +
      '<td style="border:1px solid #333;padding:6px;text-align:center;color:#047857;font-weight:700">' + (x.count > 0 ? x.sumPoints + ' / ' + sumMax : '—') + '</td>' +
      '</tr>';
    const moyRow = '<tr style="' + printExact + '">' +
      '<td style="border:1px solid #333;padding:6px;color:#1d4ed8;font-weight:700">MOYENNE</td>' +
      '<td style="border:1px solid #333;padding:6px;text-align:center;color:#1d4ed8;font-weight:700">' + (x.moy != null ? x.moy.toFixed(2) + ' / 10' : '—') + '</td>' +
      '</tr>';
    const rangRow = '<tr style="' + printExact + '">' +
      '<td style="border:1px solid #333;padding:6px;color:#9f1239;font-weight:700">RANG</td>' +
      '<td style="border:1px solid #333;padding:6px;text-align:center;color:#9f1239;font-weight:700">' + (rang !== '—' ? rang + ' / ' + composedCount : '—') + '</td>' +
      '</tr>';
    const tbodyHtml = abandon
      ? '<tr><td colspan="2" style="border:1px solid #333;padding:6px;text-align:center;color:#dc2626;font-weight:700">ABANDON (A)</td></tr>'
      : (rowsHtml + totalRow + moyRow + rangRow);
    return `
      <div class="bulletin-sheet">
        <div class="bulletin-header" style="border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;line-height:1.2">
            <strong style="font-size:15px;letter-spacing:.4px">CEB de Bagré</strong>
            <span style="font-size:13px;text-align:right"><strong>École :</strong> ${esc(schoolName || '')}</span>
          </div>
          <div style="text-align:center;font-weight:800;font-size:14px;letter-spacing:.4px;margin-top:4px">BULLETIN DU ${esc(termLabel)}</div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-bottom:10px;gap:12px">
          <div><strong>Élève :</strong> <span style="${nameStyle}">${esc(x.s.full_name)}</span>${abandon ? ' <strong style="color:#dc2626">[ABANDON (A)]</strong>' : ''}</div>
          <div><strong>Classe :</strong> ${esc(className || '')}</div>
        </div>
        <table style="width:100%;border-collapse:collapse">
          <thead>
            <tr>
              <th style="border:1px solid #333;padding:6px;text-align:left">Matière</th>
              <th style="border:1px solid #333;padding:6px;width:150px">Note obtenue</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
        <div style="margin-top:8px;font-size:10.5px;font-weight:700">
          Appréciation : <span style="color:#1d4ed8">${esc(appreciationFor(x.moy))}</span>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:18px">
          <div style="text-align:center;flex:1">
            <div style="border-top:1px solid #333;padding-top:4px;margin:0 24px">Le / La Maître(sse)</div>
            <div style="min-height:38px;display:flex;flex-direction:column;align-items:center;justify-content:center">${teacherSignatures}${teacherNames ? `<strong style="font-size:9px">${esc(teacherNames)}</strong>` : ''}</div>
          </div>
          <div style="text-align:center;flex:1">
            <div style="border-top:1px solid #333;padding-top:4px;margin:0 24px">Le Parent d'élève</div>
            <div style="min-height:38px"></div>
          </div>
        </div>
      </div>
    `;
  });
  const pairs = [];
  for (let i = 0; i < cards.length; i += 2) {
    const second = cards[i + 1] || '';
    const pairClass = second ? 'bulletin-pair' : 'bulletin-pair bulletin-pair--solo';
    const isLast = i + 2 >= cards.length;
    // Saut de page explicite après chaque paire : exactement 2 bulletins par
    // page A4 paysage, y compris lors de l'export PDF mobile (html2pdf).
    const breakStyle = isLast ? '' : 'page-break-after:always;break-after:page;';
    pairs.push(`<div class="${pairClass}" style="${breakStyle}">${cards[i]}${second}</div>`);
  }
  return `${TRIMESTER_BULLETIN_STYLE}<div class="bulletin-trimestre-grid">${pairs.join('')}</div>`;
}

function rankRows(rows, field) {
  const graded = rows.filter(row => !row.abandon && row[field] != null);
  const sorted = [...graded].sort((a, b) => b[field] - a[field]);
  const counts = {};
  graded.forEach(row => {
    const key = row[field].toFixed(4);
    counts[key] = (counts[key] || 0) + 1;
  });
  const result = {};
  let previous = null;
  let rank = 0;
  sorted.forEach((row, index) => {
    const key = row[field].toFixed(4);
    if (previous !== key) {
      rank = index + 1;
      previous = key;
    }
    result[row.s.id] = { rank, tie: counts[key] > 1 };
  });
  return result;
}

function decisionMarkup(row) {
  const raw = String(row.decision || '').trim();
  if (row.abandon || raw === 'Abandon (A)') {
    return '<span style="color:#64748b;font-weight:700">Abandon (A)</span>';
  }
  if (raw === 'Redouble') {
    return '<span style="color:#dc2626;font-weight:800">Redouble</span>';
  }
  return '<span style="color:#16a34a;font-weight:800">Passe en classe supérieure</span>';
}

export function renderBulletinsAnnuelsHTML({
  rows, className, schoolName, teacherName, teacherSigners, studentId, schoolYear,
  directorSignatureUrl, directorName = '', directorStampHTML = ''
}) {
  const list = rows || [];
  const ranks = {
    t1: rankRows(list, 't1'),
    t2: rankRows(list, 't2'),
    t3: rankRows(list, 't3'),
    annual: rankRows(list, 'annual')
  };
  const totalStudents = list.length;
  const selected = studentId ? list.filter(row => String(row.s.id) === String(studentId)) : list;
  const boxRow = (label, checked) => `
    <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:9pt">
      <span>${label}</span><span style="font-size:12pt">[ ${checked ? '☑' : '☐'} ]</span>
    </div>`;

  const cards = selected.map(row => {
    const isGirl = row.isGirl || row.s.gender === 'F';
    const nameStyle = isGirl ? 'color:#dc2626;font-weight:800;' : 'color:#111827;font-weight:800;';
    const parts = String(row.s.full_name || '').trim().split(/\s+/);
    const nom = parts[0] || '';
    const prenom = parts.slice(1).join(' ');
    const rank = ranks.annual[row.s.id];
    const rangText = row.abandon ? 'Abandon (A)' : (rank ? rankSuffix(rank.rank, isGirl, rank.tie) : '—');
    const decision = String(row.decision || '').trim();
    const exclu = !!row.abandon || decision === 'Abandon (A)';
    const redouble = !exclu && decision === 'Redouble';
    const passe = !exclu && !redouble;
    const directorSignature = `
      <div style="font-weight:800;text-decoration:underline">Le Directeur</div>
      <div style="min-height:118px;margin-top:4px;display:flex;flex-direction:column;align-items:center;justify-content:center">
        ${directorStampHTML || ''}
        ${signatureImageHTML(directorSignatureUrl, 'Signature du Directeur', 'display:block;margin:2px auto;max-height:30px;width:auto;height:auto;object-fit:contain;')}
        <strong style="font-size:9px">${esc(directorName || '')}</strong>
      </div>`;
    return `<div class="bulletin-sheet bulletin-annuel-sheet" style="font-family:Arial,sans-serif;width:100%;max-width:100%;margin:0 auto 18px;background:#fff;color:#111;padding:8px 10px;box-sizing:border-box;font-size:10pt;line-height:1.45;border:1.5px solid #000">
      <div class="bulletin-header" style="border-bottom:1px solid #111;padding-bottom:5px;margin-bottom:6px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;line-height:1.2;font-size:10pt">
          <strong style="font-size:12px;letter-spacing:.3px">CEB de Bagré</strong>
          <span style="text-align:right"><strong>École :</strong> ${esc(schoolName || '—')}</span>
        </div>
        <div style="text-align:center;font-weight:800;font-size:11pt;letter-spacing:.3px;margin-top:4px">BULLETIN DE FIN D'ANNÉE</div>
      </div>
      <div style="display:flex;justify-content:space-between;gap:8px;font-size:8.5pt;margin-top:2px">
        <span>Année Scolaire : ${esc(schoolYear || '')}</span>
        <span>Classe : ${esc(className || '—')}</span>
      </div>
      <div style="font-size:8.5pt;font-weight:700;margin-top:2px">Effectif : ${totalStudents}</div>
      <div style="margin:2px 0">NOM : <span style="${nameStyle}">${esc(nom)}</span></div>
      <div style="margin:2px 0">PRENOM : <span style="${nameStyle}">${esc(prenom)}</span></div>
      <table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:9pt">
        <tbody>
          <tr><td style="border:1px solid #333;padding:3px 5px">1ère COMPOSITION</td><td style="border:1px solid #333;padding:3px 5px;text-align:right">${row.t1 != null ? row.t1.toFixed(2) : '—'} /10</td></tr>
          <tr><td style="border:1px solid #333;padding:3px 5px">2ème COMPOSITION</td><td style="border:1px solid #333;padding:3px 5px;text-align:right">${row.t2 != null ? row.t2.toFixed(2) : '—'} /10</td></tr>
          <tr><td style="border:1px solid #333;padding:3px 5px">3ème COMPOSITION</td><td style="border:1px solid #333;padding:3px 5px;text-align:right">${row.t3 != null ? row.t3.toFixed(2) : '—'} /10</td></tr>
          <tr><td style="border:1px solid #333;padding:3px 5px;font-weight:800;color:#1d4ed8">MOYENNE GENERALE</td><td style="border:1px solid #333;padding:3px 5px;text-align:right;font-weight:800;color:#1d4ed8">${row.annual != null ? row.annual.toFixed(2) : '—'} /10</td></tr>
          <tr><td style="border:1px solid #333;padding:3px 5px;font-weight:800;color:#7e22ce">RANG</td><td style="border:1px solid #333;padding:3px 5px;text-align:right;font-weight:800;color:#7e22ce">${rangText} / ${totalStudents}</td></tr>
        </tbody>
      </table>
      <div style="margin-top:6px">
        <div style="font-weight:800;margin-bottom:2px">Décision du conseil des maîtres :</div>
        ${boxRow('PASSE', passe)}
        ${boxRow('REDOUBLE', redouble)}
        ${boxRow('EXCLU(e)', exclu)}
      </div>
      <div style="margin-top:8px;display:flex;justify-content:flex-end;font-size:8.5pt">
        <div style="text-align:center;min-width:220px;border-top:1px solid #333;margin:4px 10px 0;padding-top:3px;min-height:34px">${directorSignature}</div>
      </div>
    </div>`;
  });
  const ANNUAL_BULLETIN_STYLE = `<style>
  .bulletins-annuels-grid { display:block;width:100%;max-width:100%;box-sizing:border-box; }
  .bulletin-annuel-page {
    display: flex;
    flex-direction: column;
    gap: 6mm;
    width: 100%;
    height: 100%;
    page-break-inside: avoid;
    break-inside: avoid;
    page-break-after: always;
    break-after: page;
  }
  .bulletin-annuel-page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .bulletin-annuel-sheet {
    flex: 1 1 0;
    min-height: 0;
    box-sizing: border-box;
    page-break-inside: avoid;
    break-inside: avoid;
    border: 1.5px solid #000;
    position: relative;
  }
  .bulletin-annuel-page .bulletin-annuel-sheet:not(:last-child) {
    border-bottom: 1px dashed #94a3b8;
  }
  .bulletin-annuel-page .bulletin-annuel-sheet:not(:last-child)::after {
    content: '✂';
    position: absolute;
    right: -6mm;
    bottom: -4mm;
    font-size: 10pt;
    color: #94a3b8;
    line-height: 1;
  }
  @media print {
    @page { size: A4 portrait; margin: 8mm; }
    .bulletin-annuel-page {
      display: flex;
      flex-direction: column;
      gap: 6mm;
      width: 100%;
      height: 100%;
      page-break-inside: avoid;
      break-inside: avoid;
      page-break-after: always;
      break-after: page;
    }
    .bulletin-annuel-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .bulletin-annuel-sheet {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      box-shadow: none !important;
    }
  }
  </style>`;
  const groups = [];
  for (let i = 0; i < cards.length; i += 3) {
    const chunk = cards.slice(i, i + 3);
    const isLast = i + 3 >= cards.length;
    const breakStyle = isLast ? '' : 'page-break-after:always;break-after:page;';
    groups.push('<div class="bulletin-annuel-page" style="' + breakStyle + '">' + chunk.join('') + '</div>');
  }
  return ANNUAL_BULLETIN_STYLE + '<div class="bulletins-annuels-grid">' + groups.join('') + '</div>';
}

export function annualBulletinCSVRows(rows, className) {
  const list = rows || [];
  const ranks = {
    t1: rankRows(list, 't1'),
    t2: rankRows(list, 't2'),
    t3: rankRows(list, 't3'),
    annual: rankRows(list, 'annual')
  };
  const totalStudents = list.length;
  const rankText = (row, rank) => row.abandon
    ? 'Abandon (A)'
    : (rank ? `${rankSuffix(rank.rank, row.isGirl || row.s.gender === 'F', rank.tie)} / ${totalStudents} élèves` : '—');
  const decisionText = row => {
    const raw = String(row.decision || '').trim();
    if (row.abandon || raw === 'Abandon (A)') return 'Abandon (A)';
    if (raw === 'Redouble') return 'Redouble';
    return 'Passe en classe supérieure';
  };
  return [
    ['Nom et Prénom', 'Sexe', 'Classe', 'Moyenne T1', 'Rang T1', 'Moyenne T2', 'Rang T2', 'Moyenne T3', 'Rang T3', 'Moyenne annuelle', 'Rang annuel', 'Décision'],
    ...list.map(row => [
      row.s.full_name || '',
      row.s.gender === 'F' ? 'F' : 'M',
      className || '',
      row.t1 == null ? '' : row.t1.toFixed(2),
      rankText(row, ranks.t1[row.s.id]),
      row.t2 == null ? '' : row.t2.toFixed(2),
      rankText(row, ranks.t2[row.s.id]),
      row.t3 == null ? '' : row.t3.toFixed(2),
      rankText(row, ranks.t3[row.s.id]),
      row.annual == null ? '' : row.annual.toFixed(2),
      row.abandon
        ? `Abandon (A) — ${rankSuffix(totalStudents, row.isGirl || row.s.gender === 'F', false)} / ${totalStudents} élèves`
        : rankText(row, ranks.annual[row.s.id]),
      decisionText(row)
    ])
  ];
}

/**
 * Lignes Excel des bulletins trimestriels (mêmes notes, totaux, moyennes et
 * rangs que les bulletins imprimés). Utilisé par les boutons « Exporter en Excel ».
 */
export function bulletinTrimestreCSVRows({ students, subjects, notes, term, className, schoolName }) {
  const list = sortStudents(students || []);
  const subjectList = Array.isArray(subjects) ? subjects : [];
  const stats = list.map(student => {
    let sumPoints = 0, sumPN = 0, sumCoef = 0, count = 0;
    const values = subjectList.map(sub => {
      const n = findNote(notes, student.id, sub.id, term);
      const note = gradeNumber(noteVal(n));
      if (note != null) {
        const max = parseFloat(sub.max) || 10;
        const coef = parseFloat(sub.coef) || 1;
        sumPoints += note;
        sumPN += (note / max) * coef;
        sumCoef += coef;
        count++;
      }
      return note;
    });
    const moy = (count > 0 && sumCoef > 0) ? (sumPN / sumCoef * 10) : null;
    return { s: student, values, sumPoints, moy, count, isGirl: isFemaleStudent(student) };
  });

  const graded = stats.filter(x => x.moy != null && !isAbandonStudent(x.s));
  const composedCount = graded.length;
  const sorted = [...graded].sort((a, b) => b.moy - a.moy);
  const rankMap = {};
  const moyCount = {};
  graded.forEach(x => { const k = x.moy.toFixed(4); moyCount[k] = (moyCount[k] || 0) + 1; });
  let lastMoy = null, lastRank = 0;
  sorted.forEach((x, i) => {
    const k = x.moy.toFixed(4);
    if (lastMoy === null || k !== lastMoy) { lastRank = i + 1; lastMoy = k; }
    rankMap[x.s.id] = { rank: lastRank, tie: (moyCount[k] || 0) > 1 };
  });

  const termLabel = term === 1 ? '1er TRIMESTRE' : (term === 2 ? '2e TRIMESTRE' : '3e TRIMESTRE');
  const header = [
    'N°', 'Nom et Prénom(s)', 'Sexe',
    ...subjectList.map(sub => `${sub.name || ''} (/${sub.max || 10})`),
    'Total', 'Moyenne /10', 'Rang', 'Appréciation'
  ];
  const rows = [
    ['CEB de Bagré'],
    ['École', schoolName || ''],
    ['Classe', className || ''],
    [`BULLETINS DU ${termLabel}`],
    [],
    header
  ];
  stats.forEach((x, index) => {
    const abandon = x.s.status === 'A';
    const r = rankMap[x.s.id];
    const rang = abandon ? 'Abandon (A)' : (r ? `${rankSuffix(r.rank, x.isGirl, r.tie)} / ${composedCount}` : '—');
    rows.push([
      index + 1,
      x.s.full_name || '',
      x.isGirl ? 'F' : 'M',
      ...x.values.map(value => value == null ? '' : value),
      x.count > 0 ? x.sumPoints : '',
      x.moy != null ? x.moy.toFixed(2) : '',
      rang,
      abandon ? 'Abandon (A)' : appreciationFor(x.moy)
    ]);
  });
  return rows;
}