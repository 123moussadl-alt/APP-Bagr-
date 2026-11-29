/**
 * Fiche Synthèse Trimestrielle officielle (Burkina Faso / CEB de Bagré).
 * Utilisée par le Titulaire, le Directeur, l'Encadreur et le Chef de la CEB.
 */

import { esc, formatClassName, normalizeNotes } from './format.js';
import { sortStudents } from './students.js';
import { normalizePaiDiscipline } from './pai.js';
import { signatureImageHTML, signaturePeopleHTML, signatureUrlForProfile } from './signature.js';
import { CONSEIL_CLASS_LABELS, normalizeConseilClassLabel } from './teachers.js';

function round1(v) { return Math.round(v * 10) / 10; }

export function computeSubjectRows(students, subjects, notes, term) {
  notes = normalizeNotes(notes);
  const list = sortStudents(students || []);
  return (subjects || []).map(sub => {
    const subNotes = (notes || []).filter(n => n.trimestre === term && (n.matiere_id === sub.id || n.subject_id === sub.id));
    const max = parseFloat(sub.max) || 10;
    const seuil = max / 2;
    let bComp = 0, bPass = 0, gComp = 0, gPass = 0;
    subNotes.forEach(n => {
      if (n.note == null) return;
      const eleve = list.find(s => s.id === (n.eleve_id || n.student_id));
      if (!eleve || eleve.status === 'A') return;
      const val = parseFloat(n.note);
      if (eleve.gender === 'M') { bComp++; if (val >= seuil) bPass++; }
      else if (eleve.gender === 'F') { gComp++; if (val >= seuil) gPass++; }
    });
    const tComp = bComp + gComp;
    const tPass = bPass + gPass;
    return {
      name: sub.name, max,
      bComp, bPass, gComp, gPass, tComp, tPass,
      pctG: bComp ? round1(bPass / bComp * 100) : 0,
      pctF: gComp ? round1(gPass / gComp * 100) : 0,
      pctT: tComp ? round1(tPass / tComp * 100) : 0
    };
  });
}

export function computeClassAverageSummary(students, subjects, notes, term) {
  const activeStudents = sortStudents(students || []).filter(student => student.status !== 'A');
  const normalizedNotes = normalizeNotes(notes);
  const averages = [];

  activeStudents.forEach(student => {
    let weightedTotal = 0;
    let totalCoefficient = 0;
    let count = 0;

    (subjects || []).forEach(subject => {
      const note = normalizedNotes.find(row =>
        row.eleve_id === student.id &&
        row.matiere_id === subject.id &&
        row.trimestre === term
      );
      if (!note || note.note == null || note.note === '') return;
      const value = parseFloat(note.note);
      if (!Number.isFinite(value)) return;
      const max = parseFloat(subject.max) || 10;
      const coefficient = parseFloat(subject.coef) || 1;
      weightedTotal += (value / max) * coefficient;
      totalCoefficient += coefficient;
      count++;
    });

    if (count && totalCoefficient > 0) {
      const average = weightedTotal / totalCoefficient * 10;
      if (Number.isFinite(average)) averages.push(average);
    }
  });

  const round = value => Math.round(value * 100) / 100;
  return averages.length
    ? {
      highest: round(Math.max(...averages)),
      lowest: round(Math.min(...averages)),
      classAverage: round(averages.reduce((sum, average) => sum + average, 0) / averages.length)
    }
    : { highest: null, lowest: null, classAverage: null };
}

/**
 * Taux de présence du dernier mois clôturé du trimestre.
 * T1 : Décembre ? Novembre ? Octobre ; T2 : Mars ? Février ? Janvier ; T3 : Juin ? Mai ? Avril.
 */
export function latestClosedMonthAttendanceRate(registres, term) {
  const order = term === 1
    ? ['Décembre', 'Novembre', 'Octobre']
    : (term === 2 ? ['Mars', 'Février', 'Janvier'] : ['Juin', 'Mai', 'Avril']);
  const list = registres || [];
  for (const month of order) {
    const row = list.find(item => String(item.mois || item.month || '').trim().toLowerCase() === month.toLowerCase());
    if (!row) continue;
    const possible = Number(row.presences_possibles != null ? row.presences_possibles : (row.possT != null ? row.possT : 0));
    const effective = Number(row.presences_effectives != null ? row.presences_effectives : (row.effT != null ? row.effT : 0));
    if (possible > 0) return Math.round((effective * 100 / possible) * 100) / 100;
  }
  return null;
}

export function renderBilanTrimestrielHTML({
  schoolName, cls, students, subjects, notes, term, pai,
  teacherNames, teacherSigners, visaDirecteur, visaDirecteurSignatureUrl,
  directorStampSVG = '',
  editable, activeSchoolYear, conseilByClass, attendanceRate: attendanceRateProp, registres
}) {
  const list = sortStudents(students || []);
  const boys = list.filter(s => s.gender === 'M');
  const girls = list.filter(s => s.gender === 'F');
  const year = activeSchoolYear || '';
  const className = formatClassName(cls || {});
  const termLabel = term === 1 ? '1' : (term === 2 ? '2' : '3');

  // élèves ayant composé (au moins une note ce trimestre, hors abandon)
  const noteStudentIds = new Set();
  (notes || []).forEach(n => {
    if (n.trimestre === term && n.note != null) noteStudentIds.add(n.eleve_id || n.student_id);
  });
  const composed = list.filter(s => s.status !== 'A' && noteStudentIds.has(s.id));
  const compBoys = composed.filter(s => s.gender === 'M').length;
  const compGirls = composed.filter(s => s.gender === 'F').length;

  // Moyennes individuelles pondérées (élèves ayant composé uniquement)
  const studentAverages = [];
  list.filter(s => s.status !== 'A').forEach(student => {
    let weighted = 0;
    let coefs = 0;
    let count = 0;
    (subjects || []).forEach(sub => {
      const n = (notes || []).find(row =>
        (row.eleve_id || row.student_id) === student.id &&
        (row.matiere_id || row.subject_id) === sub.id &&
        row.trimestre === term && row.note != null && row.note !== ''
      );
      if (!n) return;
      const value = parseFloat(n.note);
      if (!Number.isFinite(value)) return;
      const max = parseFloat(sub.max) || 10;
      const coef = parseFloat(sub.coef) || 1;
      weighted += (value / max) * coef;
      coefs += coef;
      count++;
    });
    if (count && coefs > 0) {
      const avg = (weighted / coefs) * 10;
      if (Number.isFinite(avg)) studentAverages.push({ student, avg });
    }
  });

  const ayantMoyenne = studentAverages.filter(item => item.avg >= 5);
  const ayantBoys = ayantMoyenne.filter(item => item.student.gender === 'M').length;
  const ayantGirls = ayantMoyenne.filter(item => item.student.gender === 'F').length;
  const pctAyant = (n, total) => total ? Math.round((n / total) * 1000) / 10 : 0;

  const avgValues = studentAverages.map(item => item.avg);
  const forte = avgValues.length ? Math.max(...avgValues) : null;
  const faible = avgValues.length ? Math.min(...avgValues) : null;
  const moyenne = avgValues.length ? avgValues.reduce((a, b) => a + b, 0) / avgValues.length : null;
  const fmtAvg = value => value != null ? Number(value).toFixed(2) + ' / 10' : '0.00 / 10';

  // Taux de fréquentation : dernier mois clôturé du trimestre
  let attendanceRate = attendanceRateProp != null ? attendanceRateProp : null;
  if (attendanceRate == null && Array.isArray(registres)) {
    attendanceRate = latestClosedMonthAttendanceRate(registres, term);
  }
  if (attendanceRate == null && typeof window !== 'undefined' && window.__cebAttendanceRate != null) {
    attendanceRate = window.__cebAttendanceRate;
  }
  const attendanceText = attendanceRate != null ? Number(attendanceRate).toFixed(2) + '%' : '—';

  // Distribution par tranche entière (0 ? 10)
  const brackets = [];
  for (let i = 0; i <= 10; i++) brackets.push({ label: String(i), count: 0 });
  studentAverages.forEach(item => {
    const value = Math.max(0, Math.min(10, item.avg));
    const index = Math.min(10, Math.floor(value));
    brackets[index].count++;
  });
  const averageBandClass = label => {
    const value = Number(label);
    if (value <= 4) return 'average-band-low';
    if (value <= 6) return 'average-band-mid';
    return 'average-band-high';
  };

  // PAI — l'écart est toujours recalculé à partir des deux taux effectifs.
  const discipline = (pai && pai.discipline) ? pai.discipline : ((subjects && subjects[0]) ? subjects[0].name : '');
  const tauxDepart = (pai && pai.taux_depart != null && pai.taux_depart !== '') ? parseFloat(pai.taux_depart) : null;
  const normalizedDiscipline = normalizePaiDiscipline(discipline);
  const paiRow = computeSubjectRows(list, subjects, notes, term).find(r =>
    normalizePaiDiscipline(r.name) === normalizedDiscipline && r.tComp > 0
  );
  const tauxTrim = paiRow ? paiRow.pctT : null;
  const tauxTrimManual = (pai && pai.taux_trimestre != null && pai.taux_trimestre !== '') ? parseFloat(pai.taux_trimestre) : null;
  const tauxTrimFinal = paiRow ? tauxTrim : tauxTrimManual;
  const formatEcart = (start, trim) => {
    if (!Number.isFinite(start) || !Number.isFinite(trim)) return '—';
    const value = parseFloat(trim) - parseFloat(start);
    return (value >= 0 ? '+' : '') + value.toFixed(2) + '%';
  };
  const ecartText = formatEcart(tauxDepart, tauxTrimFinal);
  const currentDecision = ['Poursuivre', 'Fin'].includes((pai && pai.decision) || '') ? pai.decision : 'Poursuivre';

  const teacherStr = (teacherNames || []).filter(name => name && !String(name).includes('Aperçu')).join(', ') || 'Le(s) Titulaire(s)';
  const disciplineControl = editable
    ? `<input type="text" id="paiDiscipline" class="pai-disc" list="paiSubjectOptions" value="${esc(discipline)}" placeholder="Discipline"><datalist id="paiSubjectOptions">${(subjects || []).map(s => `<option value="${esc(s.name)}"></option>`).join('')}</datalist>`
    : `<strong>${esc(discipline || '—')}</strong>`;
  const tauxControl = editable
    ? `<div style="position:relative;display:inline-block"><input type="number" id="paiTaux" class="pai-taux" min="0" max="100" step="0.01" value="${tauxDepart != null ? tauxDepart : ''}" placeholder="Ex: 45" style="padding-right:24px"><span style="position:absolute;right:8px;top:50%;transform:translateY(-50%);color:#64748b;font-weight:700">%</span></div>`
    : `<strong>${tauxDepart != null ? tauxDepart + '%' : '—'}</strong>`;
  const tauxTrimControl = editable
    ? `<span style="display:inline-flex;align-items:center;gap:2px"><input type="number" id="paiTauxTrim" class="pai-taux" min="0" max="100" step="0.01" value="${tauxTrimFinal != null ? tauxTrimFinal : ''}" placeholder="Ex: 50" style="width:74px"${paiRow ? ' readonly' : ''}><strong>%</strong></span>`
    : `<strong>${tauxTrimFinal != null ? tauxTrimFinal + '%' : '—'}</strong>`;
  const decisionControl = editable
    ? `<select id="paiDecision" class="pai-decision">${['Poursuivre', 'Fin'].map(option => `<option value="${option}"${option === currentDecision ? ' selected' : ''}>${option}</option>`).join('')}</select>`
    : `<strong>${esc(currentDecision)}</strong>`;

  const subjectRows = computeSubjectRows(list, subjects, notes, term);

  const classColumn = normalizeConseilClassLabel(className) || String(className || '').toUpperCase();
  const conseilLabels = Array.from(new Set([
    ...CONSEIL_CLASS_LABELS,
    ...Object.keys(conseilByClass || {}).map(normalizeConseilClassLabel)
  ].filter(Boolean)));

  return `
    <div class="synthese-sheet">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:6px">
        <div style="font-size:11pt;line-height:1.35;text-align:left;flex:1">
          <strong style="font-size:11pt">CIRCONSCRIPTION D'EDUCATION DE BASE DE BAGRE</strong><br>
          <span>*-*-*-*-*-*</span><br>
          <strong>ECOLE PRIMAIRE PUBLIQUE DE ${esc(schoolName || '—')}</strong><br>
          <strong>Classe : ${esc(className)}</strong>
        </div>
        <div style="font-size:11pt;line-height:1.35;flex:1;display:flex;flex-direction:column;align-items:center;text-align:center">
          <strong style="font-size:11pt">BURKINA FASO</strong>
          <span>*-*-*-*-*-*</span>
          <em>La Patrie ou la Mort nous Vaincrons</em>
          <strong style="color:#1d4ed8">Année Scolaire : ${esc(year)}</strong>
        </div>
      </div>

      <div style="width:100%;text-align:center;margin:10px 0 12px">
        <strong style="font-size:15pt;font-weight:800;letter-spacing:.3px;text-decoration:underline">BILAN Trimestriel n° ${esc(termLabel)}</strong>
      </div>

      <div style="display:grid;grid-template-columns:44% 56%;gap:10px;align-items:start">
        <div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
            <table style="width:100%;border-collapse:collapse;border:1px solid #000">
              <tbody>
                <tr><td colspan="2" style="border:1px solid #000;padding:4px 6px;font-weight:700;text-decoration:underline">Effectif début d'année</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${boys.length}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${girls.length}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${list.length}</td></tr>
              </tbody>
            </table>
            <table style="width:100%;border-collapse:collapse;border:1px solid #000">
              <tbody>
                <tr><td colspan="2" style="border:1px solid #000;padding:4px 6px;font-weight:700;text-decoration:underline">Effectif composé</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${compBoys}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${compGirls}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${composed.length}</td></tr>
              </tbody>
            </table>
          </div>

          <table style="width:100%;border-collapse:collapse;border:1px solid #000;margin-bottom:10px">
            <thead>
              <tr style="background:#f1f5f9">
                <th style="border:1px solid #000;padding:4px 6px;text-align:left">Ayant la moyenne</th>
                <th style="border:1px solid #000;padding:4px 6px">Nombre</th>
                <th style="border:1px solid #000;padding:4px 6px">Pourcentage (%)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${ayantBoys}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${pctAyant(ayantBoys, compBoys)} %</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${ayantGirls}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${pctAyant(ayantGirls, compGirls)} %</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${ayantMoyenne.length}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${pctAyant(ayantMoyenne.length, composed.length)} %</td></tr>
            </tbody>
          </table>
        </div>

        <div>
          <div style="font-weight:800;text-align:center;margin-bottom:6px;font-size:11pt">Pourcentage de réussite par Discipline</div>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000">
            <thead>
              <tr style="background:#f1f5f9">
                <th rowspan="2" style="border:1px solid #000;padding:5px">Matière</th>
                <th colspan="2" style="border:1px solid #000;padding:5px">Garçons</th>
                <th colspan="2" style="border:1px solid #000;padding:5px;color:#dc2626">Filles</th>
                <th colspan="2" style="border:1px solid #000;padding:5px;color:#16a34a">Total</th>
              </tr>
              <tr style="background:#f1f5f9">
                <th style="border:1px solid #000;padding:4px">Nbre</th>
                <th style="border:1px solid #000;padding:4px">%</th>
                <th style="border:1px solid #000;padding:4px">Nbre</th>
                <th style="border:1px solid #000;padding:4px">%</th>
                <th style="border:1px solid #000;padding:4px">Nbre</th>
                <th style="border:1px solid #000;padding:4px">%</th>
              </tr>
            </thead>
            <tbody>
              ${subjectRows.map(r => `
                <tr>
                  <td style="border:1px solid #000;padding:5px">${esc(r.name)}</td>
                  <td style="border:1px solid #000;padding:5px;text-align:center">${r.bPass}</td>
                  <td style="border:1px solid #000;padding:5px;text-align:center">${r.pctG}%</td>
                  <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626">${r.gPass}</td>
                  <td style="border:1px solid #000;padding:5px;text-align:center;color:#dc2626">${r.pctF}%</td>
                  <td style="border:1px solid #000;padding:5px;text-align:center;color:#16a34a">${r.tPass}</td>
                  <td style="border:1px solid #000;padding:5px;text-align:center;color:#16a34a"><strong>${r.pctT}%</strong></td>
                </tr>
              `).join('') || '<tr><td colspan="7" style="border:1px solid #000;padding:5px;text-align:center">Aucune matière</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="synthese-average-layout" style="display:grid;grid-template-columns:minmax(0,2fr) minmax(230px,1fr);gap:10px;align-items:start;width:100%;margin:0 0 10px">
        <section class="synthese-average-panel synthese-average-distribution" style="border:1px solid #000;padding:6px;background:#fff">
          <div style="font-weight:700;text-decoration:underline;margin-bottom:4px;font-size:10pt">Nombre d'élèves par moyenne</div>
          <table class="synthese-average-table" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:9pt">
            <tbody>
              <tr>
                <td style="width:78px;border:1px solid #000;padding:5px 3px;background:#ffffff;font-weight:700;overflow-wrap:anywhere;font-size:9pt">Moyenne</td>
                ${brackets.map(b => `<td class="${averageBandClass(b.label)}" style="border:1px solid #000;padding:5px 3px;text-align:center;font-size:9pt">${b.label}</td>`).join('')}
              </tr>
              <tr>
                <td style="width:78px;border:1px solid #000;padding:5px 3px;font-weight:700;overflow-wrap:anywhere;font-size:9pt">Nombre</td>
                ${brackets.map(b => `<td class="${averageBandClass(b.label)} average-score-number" style="border:1px solid #000;padding:5px 3px;text-align:center;font-size:11pt">${b.count}</td>`).join('')}
              </tr>
            </tbody>
          </table>
        </section>

        <section class="synthese-average-panel synthese-mini-table" style="grid-row:1 / span 2;align-self:stretch;border:1px solid #000;padding:6px;background:#fff;display:flex;align-items:center">
          <table class="synthese-average-table" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:10pt">
            <tbody>
              <tr><td style="width:58%;border:1px solid #000;padding:6px 4px;font-weight:700;overflow-wrap:anywhere;font-size:10pt">Forte moyenne</td><td class="synthese-strong-green" style="border:1px solid #000;padding:6px 4px;text-align:center;font-size:10pt">${fmtAvg(forte)}</td></tr>
              <tr><td style="border:1px solid #000;padding:6px 4px;font-weight:700;overflow-wrap:anywhere;font-size:10pt">Faible moyenne</td><td class="synthese-strong-red" style="border:1px solid #000;padding:6px 4px;text-align:center;font-size:10pt">${fmtAvg(faible)}</td></tr>
              <tr><td style="border:1px solid #000;padding:6px 4px;font-weight:700;overflow-wrap:anywhere;font-size:10pt">Moyenne de la classe</td><td style="border:1px solid #000;padding:6px 4px;text-align:center;font-size:10pt"><strong>${fmtAvg(moyenne)}</strong></td></tr>
              <tr><td style="border:1px solid #000;padding:6px 4px;font-weight:700;overflow-wrap:anywhere;font-size:10pt">Taux de fréquentation</td><td style="border:1px solid #000;padding:6px 4px;text-align:center;font-size:10pt"><strong>${esc(attendanceText)}</strong></td></tr>
            </tbody>
          </table>
        </section>

        <section class="synthese-average-panel synthese-pai-panel" style="grid-column:1;border:1px solid #000;padding:6px;background:#fff">
          <div style="font-weight:700;text-decoration:underline;margin-bottom:4px;font-size:10pt">PAI</div>
          <div class="synthese-pai-fields" style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;align-items:end">
            <div><strong>Discipline :</strong><br>${disciplineControl}</div>
            <div><strong>% de début :</strong><br>${tauxControl}</div>
            <div><strong>% du trimestre :</strong><br>${tauxTrimControl}</div>
            <div><strong>Ecart :</strong><br><span id="paiEcart">${esc(ecartText)}</span></div>
            <div><strong>Décision :</strong><br>${decisionControl}</div>
          </div>
        </section>
      </div>

      <div style="margin:10px auto;width:80%;text-align:center">
        <div style="font-weight:700;text-decoration:underline;margin-bottom:4px">Difficultés rencontrées et suggestions</div>
        ${editable
          ? `<textarea id="syntheseDifficultes" rows="3" style="width:100%;padding:4px;border:1px dotted #333;resize:vertical">${esc((pai && pai.difficultes) || '')}</textarea>`
          : `<div style="border-bottom:1px dotted #333;min-height:22px">${esc((pai && pai.difficultes) || '')}</div><div style="border-bottom:1px dotted #333;min-height:22px"></div>`}
      </div>

      <div style="margin-top:16px">
        <div style="text-align:center;font-weight:800;text-decoration:underline;font-size:12pt">Le conseil des maîtres</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(86px,1fr));gap:8px;margin:6px 0 12px;font-size:9pt;text-align:center">
          ${conseilLabels.map(label => {
            const signers = (conseilByClass && conseilByClass[label])
              || (label === classColumn ? (teacherSigners || []) : []);
            const stacks = (signers || []).map(person => signatureImageHTML(
              signatureUrlForProfile(person),
              `Signature de ${person.full_name || label}`,
              'display:block;margin:2px auto;max-height:32px;width:auto;height:auto;object-fit:contain;'
            )).join('');
            return `<div style="border:1px solid #000;padding:4px 4px 6px;min-height:58px;display:flex;flex-direction:column;align-items:center;text-align:center">
              <div style="font-weight:800;text-decoration:underline;margin-bottom:3px">${esc(label)}</div>
              <div style="display:flex;flex-direction:column;align-items:center;width:100%">${stacks}</div>
            </div>`;
          }).join('')}
        </div>
        <div style="display:flex;justify-content:space-between;gap:24px">
          <div style="flex:1;text-align:center">
            <div style="border-top:1px solid #333;padding-top:4px">${signaturePeopleHTML(teacherSigners, teacherStr, 'Le Maître chargé du cours')}</div>
          </div>
          <div style="flex:1;text-align:center">
            <div style="border-top:1px solid #333;padding-top:4px">
              <div style="font-weight:700;text-decoration:underline;margin-bottom:2px">Le Directeur / La Directrice de l'école</div>
              <div class="synthese-director-signature" style="display:inline-flex;align-items:center;gap:10px;justify-content:center;width:100%">
                ${directorStampSVG ? `<span class="director-stamp-inline">${directorStampSVG}</span>` : ''}
                <span style="display:inline-flex;align-items:center;gap:10px">
                  ${signatureImageHTML(visaDirecteurSignatureUrl, 'Signature du Directeur', 'max-height:36px;width:auto;height:auto;object-fit:contain;')}
                  <strong>${esc(visaDirecteur || 'Le Directeur / La Directrice')}</strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
}

export function renderSyntheseHTML(props) {
  return renderBilanTrimestrielHTML(props);
}