/**
 * Fiche Synthèse Trimestrielle officielle (Burkina Faso / CEB de Bagré).
 * Utilisée par le Titulaire, le Directeur, l'Encadreur et le Chef de la CEB.
 */

import { esc, formatClassName, formatPct, normalizeNotes } from './format.js';
import { sortStudents } from './students.js';
import { effectifTotals, normalizeEffectifs, saveEffectifs } from './effectifs.js';
import { normalizePaiDiscipline } from './pai.js';
import { signatureImageHTML, signatureUrlForProfile } from './signature.js';
import { CONSEIL_CLASS_LABELS, normalizeConseilClassLabel } from './teachers.js';

const SYNTHESIS_SIGNATURE_TITLE_STYLE = 'font-family:Arial,sans-serif!important;font-size:9pt!important;font-weight:700!important;text-decoration:underline!important;line-height:1.2!important';
const SYNTHESIS_SIGNATURE_NAME_STYLE = 'font-family:Arial,sans-serif!important;font-size:9pt!important;font-weight:700!important;text-decoration:none!important;line-height:1.2!important';

function round1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
function clampPct(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n * 100) / 100));
}
function pctOf(pass, examined) {
  const p = Math.max(0, Number(pass) || 0);
  const e = Math.max(0, Number(examined) || 0);
  if (e <= 0) return 0;
  return clampPct((Math.min(p, e) * 100) / e);
}
function parseGrade(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}
function studentGender(student) {
  const value = String(student && (student.gender || student.sexe) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  if (value === 'F' || value === 'FILLE' || value === 'FEMININ') return 'F';
  if (value === 'M' || value === 'GARCON') return 'M';
  return '';
}
function studentId(student) {
  const id = student && (student.id ?? student.eleve_id ?? student.student_id);
  return id == null ? '' : String(id);
}
/**
 * Seuls les abandons, décès et transferts sortants explicites sont écartés.
 * Les statuts 'R' (redoublant), 'T' (transféré) ou vides restent comptés :
 * un élève noté ne doit jamais disparaître de la synthèse ni des bulletins.
 */
function isActiveStudent(student) {
  const status = String(student && (student.status ?? student.statut) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return !['A', 'ABANDON', 'ABANDONNE', 'ABANDONNEE', 'DECEDE', 'DECES', 'TRANSFERE SORTANT'].includes(status);
}
function uniqueStudentsById(students) {
  const seen = new Set();
  const out = [];
  (Array.isArray(students) ? students : []).forEach(s => {
    if (!s) return;
    const id = s.id ?? s.eleve_id ?? s.student_id;
    if (id == null || id === '') { out.push(s); return; }
    const key = String(id);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  });
  return out;
}
function dedupeNotesByStudentSubjectTerm(notes, term) {
  const map = new Map();
  (normalizeNotes(notes) || []).forEach(n => {
    const noteTerm = n.trimestre != null ? n.trimestre : n.term;
    // Note sans trimestre enregistré : on la rattache au trimestre demandé.
    if (noteTerm != null && noteTerm !== '' && String(noteTerm) !== String(term)) return;
    // parseGrade accepte 0 : une note nulle reste une note valide.
    if (parseGrade(n.note) == null) return;
    const sid = n.eleve_id ?? n.student_id;
    const mid = n.matiere_id ?? n.subject_id;
    if (sid == null || mid == null || sid === '' || mid === '') return;
    const key = `${String(sid)}_${String(mid)}_${String(term)}`;
    const prev = map.get(key);
    if (!prev) { map.set(key, n); return; }
    const prevTs = Date.parse(prev.updated_at || prev.created_at || '') || 0;
    const nextTs = Date.parse(n.updated_at || n.created_at || '') || 0;
    const prevId = String(prev.id ?? '');
    const nextId = String(n.id ?? '');
    if (nextTs > prevTs || (nextTs === prevTs && nextId >= prevId)) map.set(key, n);
  });
  return Array.from(map.values());
}

/**
 * Effectif utile pour les notes : tous les élèves actifs, plus tout élève
 * qui possède au moins une note du trimestre (même avec un statut ambigu).
 */
function rosterForNotes(students, notes, term) {
  const roster = sortStudents(uniqueStudentsById(students || []));
  const composedIds = new Set(dedupeNotesByStudentSubjectTerm(notes, term)
    .map(note => String(note.eleve_id ?? note.student_id)));
  return roster.filter(student => isActiveStudent(student) || composedIds.has(studentId(student)));
}

function computeComposedCounts(students, notes, term) {
  // « Ayant composé » = tout élève de l'effectif qui a au moins une note
  // valide (un 0 compte). Un statut 'R', 'T' ou vide ne retire personne.
  const roster = rosterForNotes(students, notes, term);
  const activeById = new Map(roster.map(student => [studentId(student), student]).filter(([id]) => id));
  const composedIds = new Set(dedupeNotesByStudentSubjectTerm(notes, term)
    .map(note => String(note.eleve_id ?? note.student_id))
    .filter(id => activeById.has(id)));
  const composedStudents = Array.from(composedIds, id => activeById.get(id)).filter(Boolean);
  return {
    boys: composedStudents.filter(student => studentGender(student) === 'M').length,
    girls: composedStudents.filter(student => studentGender(student) === 'F').length,
    total: composedStudents.length
  };
}

export function computeSubjectRows(students, subjects, notes, term, _effectifs) {
  const list = rosterForNotes(students, notes, term);
  const dedupedNotes = dedupeNotesByStudentSubjectTerm(notes, term);
  const composed = computeComposedCounts(list, dedupedNotes, term);
  const activeIds = new Set(list.map(studentId).filter(Boolean));

  return (subjects || []).map(sub => {
    const subId = sub.id ?? sub.subject_id;
    const subNotes = dedupedNotes.filter(n =>
      String(n.matiere_id ?? n.subject_id) === String(subId) &&
      activeIds.has(String(n.eleve_id ?? n.student_id))
    );
    const noteByStudent = new Map();
    subNotes.forEach(n => {
      const sid = n.eleve_id ?? n.student_id;
      if (sid == null || sid === '') return;
      const value = parseGrade(n.note);
      if (value != null) noteByStudent.set(String(sid), value);
    });

    const composedStudents = list.filter(student => noteByStudent.has(studentId(student)));
    const isPass = (s) => {
      const raw = noteByStudent.get(studentId(s));
      const bareme = Number(sub.bareme ?? sub.max ?? 10) || 10;
      return Number.isFinite(raw) && ((raw / bareme) * 10) >= 5;
    };

    const bComp = composedStudents.filter(student => studentGender(student) === 'M').length;
    const gComp = composedStudents.filter(student => studentGender(student) === 'F').length;
    const tComp = composedStudents.length;
    const bPass = composedStudents.filter(student => studentGender(student) === 'M' && isPass(student)).length;
    const gPass = composedStudents.filter(student => studentGender(student) === 'F' && isPass(student)).length;
    const tPass = composedStudents.filter(isPass).length;
    const row = {
      name: sub.name, max: parseFloat(sub.max) || 10,
      bComp, bPass, gComp, gPass, tComp, tPass,
      bFail: bComp - bPass, gFail: gComp - gPass, tFail: tComp - tPass,
      pctG: pctOf(bPass, bComp || composed.boys),
      pctF: pctOf(gPass, gComp || composed.girls),
      pctT: pctOf(tPass, tComp || composed.total)
    };
    // Toutes les matières de `public.matieres` restent affichées, même sans
    // note encore saisie (ex. Dessin en CP2). Aucun filtre CP/CE/CM ici.
    return row;
  });
}

/** Moyennes trimestrielles pondérées des élèves ayant au moins une note. */
function computeStudentAverages(list, subjects, notes, term) {
  const dedupedNotes = dedupeNotesByStudentSubjectTerm(notes, term);
  const averages = [];
  rosterForNotes(list, notes, term).forEach(student => {
    let weighted = 0;
    let coefs = 0;
    let count = 0;
    (subjects || []).forEach(sub => {
      const note = dedupedNotes.find(row =>
        String(row.eleve_id ?? row.student_id) === studentId(student) &&
        String(row.matiere_id ?? row.subject_id) === String(sub.id ?? sub.subject_id)
      );
      if (!note) return;
      const value = parseGrade(note.note);
      if (value == null) return;
      const max = parseFloat(sub.max ?? sub.bareme) || 10;
      const coef = parseFloat(sub.coef ?? sub.coefficient) || 1;
      weighted += (value / max) * coef;
      coefs += coef;
      count++;
    });
    if (count && coefs > 0) {
      const avg = (weighted / coefs) * 10;
      if (Number.isFinite(avg)) averages.push({ student, avg });
    }
  });
  return averages;
}

/** Chiffres de la fiche : les effectifs composés proviennent des notes du trimestre. */
export function computeBilanNumbers({ students, subjects, notes, term, effectifs }) {
  const list = sortStudents(uniqueStudentsById(students || []));
  // Début d'année: NEVER auto-overwrite with roster count; default 0, persisted values win.
  const composed = computeComposedCounts(list, notes, term);
  const defaults = {
    debutGarcons: 0,
    debutFilles: 0,
    composeGarcons: composed.boys,
    composeFilles: composed.girls
  };
  const eff = normalizeEffectifs(effectifs, defaults);
  eff.composeGarcons = composed.boys;
  eff.composeFilles = composed.girls;
  const totals = { ...effectifTotals(eff), composeTotal: composed.total };
  const subjectRows = computeSubjectRows(list, subjects, notes, term);
  const studentAverages = computeStudentAverages(list, subjects, notes, term);

  const havingAverage = studentAverages.filter(item => item.avg >= 5);
  const ayantBoys = havingAverage.filter(item => studentGender(item.student) === 'M').length;
  const ayantGirls = havingAverage.filter(item => studentGender(item.student) === 'F').length;
  const ayantTotal = havingAverage.length;

  return {
    list,
    effectifs: eff,
    totals,
    subjectRows,
    studentAverages,
    ayantBoys,
    ayantGirls,
    ayantTotal,
    pctAyantGarcons: pctOf(ayantBoys, eff.composeGarcons),
    pctAyantFilles: pctOf(ayantGirls, eff.composeFilles),
    pctAyantTotal: pctOf(ayantTotal, composed.total)
  };
}

export function computeClassAverageSummary(students, subjects, notes, term) {
  const activeStudents = rosterForNotes(students, notes, term);
  const dedupedNotes = dedupeNotesByStudentSubjectTerm(notes, term);
  const averages = [];

  activeStudents.forEach(student => {
    let weightedTotal = 0;
    let totalCoefficient = 0;
    let count = 0;

    (subjects || []).forEach(subject => {
      const note = dedupedNotes.find(row =>
        String(row.eleve_id ?? row.student_id) === String(student.id) &&
        String(row.matiere_id ?? row.subject_id) === String(subject.id ?? subject.subject_id)
      );
      if (!note || note.note == null || note.note === '') return;
      const value = parseFloat(note.note);
      if (!Number.isFinite(value)) return;
      const max = parseFloat(subject.max ?? subject.bareme) || 10;
      const coefficient = parseFloat(subject.coef ?? subject.coefficient) || 1;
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
  directorName = '', directorStampSVG = '',
  effectifs, editable, activeSchoolYear, conseilByClass, attendanceRate: attendanceRateProp, registres
}) {
  const numbers = computeBilanNumbers({ students, subjects, notes, term, effectifs });
  const {
    list, effectifs: eff, totals, subjectRows, studentAverages,
    ayantBoys, ayantGirls, ayantTotal,
    pctAyantGarcons, pctAyantFilles, pctAyantTotal
  } = numbers;
  const year = cls?.year || cls?.annee_scolaire || activeSchoolYear || '';
  const className = formatClassName(cls || {});
  const termLabel = term === 1 ? '1' : (term === 2 ? '2' : '3');
  // Nom exact issu du profil du directeur (aucun libellé « Le Directeur » répété).
  const directorFullName = String(directorName || '').trim();
  // Table des matières : jusqu'à 17 matières doivent tenir dans la colonne de droite.
  const subjectTableCount = Math.max(
    Array.isArray(subjectRows) ? subjectRows.length : 0,
    Array.isArray(subjects) ? subjects.length : 0
  );
  const compactSubjectTable = subjectTableCount >= 14;
  // Écran : lignes plus confortables (surtout CE1/CE2, 17 matières) sans écraser le texte.
  const subjectTableFont = compactSubjectTable ? '9px' : '11px';
  const subjectTableCellPadding = compactSubjectTable ? '8px 2px' : '9px 4px';
  // Impression : le tableau reste compact pour tenir sur une seule page A4.
  const subjectTablePrintFont = compactSubjectTable ? '7.5px' : '9px';
  const subjectTableCellPrintPadding = compactSubjectTable ? '1.5px 2px' : '2px 3px';

  const avgValues = studentAverages.map(item => item.avg);
  const forte = avgValues.length ? Math.max(...avgValues) : null;
  const faible = avgValues.length ? Math.min(...avgValues) : null;
  const moyenne = avgValues.length ? avgValues.reduce((a, b) => a + b, 0) / avgValues.length : null;
  const fmtAvg = value => value != null ? Number(value).toFixed(2).replace('.', ',') : '0,00';

  // Taux de fréquentation : dernier mois clôturé du trimestre
  let attendanceRate = attendanceRateProp != null ? attendanceRateProp : null;
  if (attendanceRate == null && Array.isArray(registres)) {
    attendanceRate = latestClosedMonthAttendanceRate(registres, term);
  }
  if (attendanceRate == null && typeof window !== 'undefined' && window.__cebAttendanceRate != null) {
    attendanceRate = window.__cebAttendanceRate;
  }
  const attendanceText = attendanceRate != null ? formatPct(attendanceRate) : '—';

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
  const paiRow = subjectRows.find(r =>
    normalizePaiDiscipline(r.name) === normalizedDiscipline && r.tComp > 0
  );
  const tauxTrim = paiRow ? paiRow.pctT : null;
  const tauxTrimManual = (pai && pai.taux_trimestre != null && pai.taux_trimestre !== '') ? parseFloat(pai.taux_trimestre) : null;
  const tauxTrimFinal = paiRow ? tauxTrim : tauxTrimManual;
  const formatEcart = (start, trim) => {
    if (!Number.isFinite(start) || !Number.isFinite(trim)) return '—';
    const value = parseFloat(trim) - parseFloat(start);
    return (value > 0 ? '+' : '') + formatPct(value);
  };
  const ecartText = formatEcart(tauxDepart, tauxTrimFinal);
  const ecartColor = ecartText.startsWith('+') ? '#16a34a' : (ecartText.startsWith('-') ? '#dc2626' : '#000000');
  const currentDecision = ['Poursuivre', 'Fin'].includes((pai && pai.decision) || '') ? pai.decision : 'Poursuivre';

  const teacherStr = (teacherNames || []).filter(name => name && !String(name).includes('Aperçu')).join(', ') || 'Le(s) Titulaire(s)';
  const disciplineControl = editable
    ? `<input type="text" id="paiDiscipline" class="pai-disc" list="paiSubjectOptions" value="${esc(discipline)}" placeholder="Discipline"><datalist id="paiSubjectOptions">${(subjects || []).map(s => `<option value="${esc(s.name)}"></option>`).join('')}</datalist>`
    : `<strong>${esc(discipline || '—')}</strong>`;
  const tauxControl = editable
    ? `<div style="position:relative;display:inline-block"><input type="number" id="paiTaux" class="pai-taux" min="0" max="100" step="0.01" value="${tauxDepart != null ? tauxDepart : ''}" placeholder="Ex: 45" style="padding-right:24px"><span style="position:absolute;right:8px;top:50%;transform:translateY(-50%);color:#64748b;font-weight:700">%</span></div>`
    : `<strong>${tauxDepart != null ? formatPct(tauxDepart) : '—'}</strong>`;
  const tauxTrimControl = editable
    ? `<span style="display:inline-flex;align-items:center;gap:2px"><input type="number" id="paiTauxTrim" class="pai-taux" min="0" max="100" step="0.01" value="${tauxTrimFinal != null ? tauxTrimFinal : ''}" placeholder="Ex: 50" style="width:74px"${paiRow ? ' readonly' : ''}><strong>%</strong></span>`
    : `<strong>${tauxTrimFinal != null ? formatPct(tauxTrimFinal) : '—'}</strong>`;
  const decisionControl = editable
    ? `<span class="pai-decision-control">
        <span class="pai-decision-text" id="paiDecisionText">${esc(currentDecision)}</span>
        <select id="paiDecision" class="pai-decision" aria-label="Décision PAI">${['Poursuivre', 'Fin'].map(option => `<option value="${option}"${option === currentDecision ? ' selected' : ''}>${option}</option>`).join('')}</select>
      </span>`
    : `<strong class="pai-decision-text">${esc(currentDecision)}</strong>`;

  const classColumn = normalizeConseilClassLabel(className) || String(className || '').toUpperCase();
  const existingClassLabels = Array.isArray(conseilByClass && conseilByClass.__existingClassLabels)
    ? conseilByClass.__existingClassLabels
    : [];
  const hasExistingClassLabels = Array.isArray(conseilByClass && conseilByClass.__existingClassLabels);
  const conseilLabels = Array.from(new Set(
    hasExistingClassLabels
      ? existingClassLabels.map(normalizeConseilClassLabel)
      : [classColumn, ...Object.keys(conseilByClass || {})
        .filter(label => label !== '__existingClassLabels')
        .map(normalizeConseilClassLabel)]
  )).filter(Boolean).sort((left, right) =>
    CONSEIL_CLASS_LABELS.indexOf(left) - CONSEIL_CLASS_LABELS.indexOf(right)
  );

  const signerSignatureUrl = person => {
    const direct = signatureUrlForProfile(person);
    if (direct) return direct;
    // Le directeur peut signer la classe qu'il tient : on réutilise sa signature officielle.
    const role = String((person && person.role) || '').toLowerCase();
    const name = String((person && (person.full_name || person.name)) || '').trim();
    if (role.includes('direct') || (directorFullName && name === directorFullName)) {
      return visaDirecteurSignatureUrl || '';
    }
    return '';
  };

  const teacherSignerCard = (person, label, showName = true) => {
    const name = String((person && (person.full_name || person.name)) || '').trim();
    const url = signerSignatureUrl(person);
    return `<div class="synthese-teacher-signature" style="min-width:64px;display:flex;flex-direction:column;align-items:center;text-align:center">
      ${label ? `<div class="digital-signature-class" style="font-weight:800;text-decoration:underline;line-height:1.15">${esc(label)}</div>` : ''}
      ${signatureImageHTML(url, `Signature de ${name || label || 'enseignant'}`, 'display:block;margin:2px auto;max-height:32px;width:auto;height:auto;object-fit:contain;')}
      ${showName && name ? `<div class="digital-signature-name" style="${SYNTHESIS_SIGNATURE_NAME_STYLE}">${esc(name)}</div>` : ''}
    </div>`;
  };

  return `
    <style>
      .synthese-sheet { box-sizing:border-box; width:100%; max-width:283mm; padding:1mm; font:7pt Arial,sans-serif; line-height:1.05; page-break-inside:avoid; break-inside:avoid; }
      .synthese-sheet table { width:100%; table-layout:fixed; border-collapse:collapse; font-size:6.8pt; }
      .synthese-sheet th, .synthese-sheet td { white-space:normal !important; overflow-wrap:anywhere !important; line-height:1.05 !important; padding:1px 2px !important; }
      .synthese-sheet tr { page-break-inside:avoid !important; break-inside:avoid !important; }
      .synthese-sheet > div { margin-top:2px !important; margin-bottom:2px !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-header,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-header { gap:5px !important; padding-bottom:0 !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-header > div,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-header > div { font-size:10px !important; line-height:1.4 !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-header strong,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-header strong { font-size:10.5px !important; line-height:1.4 !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-title,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-title { margin-top:10px !important; padding-top:6px !important; margin-bottom:8px !important; font-size:8pt !important; line-height:1.05 !important; }
      .synthese-sheet .synthese-title strong { font-size:8pt !important; }
      .synthese-sheet .synthese-overview { grid-template-columns:43% 55% !important; gap:3px !important; }
      .synthese-sheet .synthese-overview > div > div:first-child { font-size:7pt !important; line-height:1.05 !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child > div:first-child,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child > div:first-child { gap:2px !important; margin-top:10px !important; padding-top:6px !important; margin-bottom:8px !important; }
      .synthese-sheet .synthese-average-layout { gap:3px !important; margin-bottom:2px !important; }
      .synthese-sheet .synthese-average-distribution > div:first-child,
      .synthese-sheet .synthese-average-panel > div:first-child { font-size:7pt !important; margin-bottom:1px !important; }
      .synthese-sheet .synthese-difficulties { margin:2px auto !important; }
      .synthese-sheet .synthese-signatures { margin-top:2px !important; page-break-inside:avoid !important; break-inside:avoid !important; }
      .synthese-sheet .synthese-signatures > div:first-child { font-size:7pt !important; }
      .synthese-sheet .synthese-signatures > div:nth-child(2) { gap:2px !important; margin:2px 0 !important; }
      .synthese-sheet .synthese-signatures > div:last-child { gap:4px !important; }
      .synthese-sheet .synthese-teacher-signature { min-height:22px !important; padding:1px !important; page-break-inside:avoid !important; break-inside:avoid !important; }
      .synthese-sheet .synthese-teacher-signature > div:first-child { font-size:6.5pt !important; margin-bottom:1px !important; }
      .synthese-sheet .synthese-teacher-signature img { max-height:14px !important; }
      .synthese-sheet .synthese-director-signature .digital-signature-stamp { max-height:14px !important; }
      .synthese-sheet .digital-signature-person { font-size:6.5pt !important; }
      .synthese-sheet .digital-signature-ink { min-height:8px !important; height:auto !important; margin:0 auto !important; }
      .synthese-sheet .digital-signature-people { gap:2px !important; }
      .synthese-sheet .director-stamp-inline .blue-circular-stamp { width:118px !important; height:118px !important; min-width:118px !important; min-height:118px !important; }
      .synthese-sheet .synthese-average-distribution { padding:2px !important; margin-bottom:2px !important; }
      .synthese-sheet .synthese-average-distribution td { padding:1px !important; font-size:6.5pt !important; }
      .synthese-sheet .synthese-mini-table td { padding:1px 2px !important; font-size:6.5pt !important; }
      .synthese-sheet .synthese-header { height:55px !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table { table-layout:fixed !important; width:100% !important; min-width:100% !important; font-size:${subjectTableFont} !important; }
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table th,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table th,
      #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table td,
      #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table td { padding:${subjectTableCellPadding} !important; font-size:${subjectTableFont} !important; line-height:1.08 !important; }
      .synthese-sheet .synthese-teacher-signature .digital-signature-class { font-size:8pt !important; }
      .synthese-sheet .synthese-director-signature { flex-direction:row !important; align-items:center !important; justify-content:center !important; }
      .synthese-sheet .synthese-signatures { margin-top:6px !important; }
      @media print {
        @page { size:A4 landscape; margin:8mm; }
        .synthese-sheet { width:100% !important; max-width:100% !important; box-sizing:border-box !important; margin:0 auto !important; page-break-inside:avoid !important; break-inside:avoid !important; page-break-after:avoid !important; break-after:avoid !important; }
        .synthese-sheet table { width:100% !important; max-width:100% !important; box-sizing:border-box !important; }
        .synthese-sheet .synthese-header { height:55px !important; min-height:55px !important; max-height:55px !important; }
        #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table,
        #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table { table-layout:fixed !important; width:100% !important; min-width:100% !important; max-width:100% !important; box-sizing:border-box !important; font-size:${subjectTablePrintFont} !important; }
        #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table th,
        #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table th,
        #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table td,
        #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table.synthese-subject-table td { font-size:${subjectTablePrintFont} !important; line-height:1.1 !important; padding:${subjectTableCellPrintPadding} !important; }
        .synthese-sheet .synthese-signatures { margin-top:6px !important; }
      }
    </style>
    <div class="synthese-sheet">
      <div class="synthese-header" style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:2px">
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

      <div class="synthese-title" style="width:100%;text-align:center;margin:10px 0 12px">
        <strong style="font-size:15pt;font-weight:800;letter-spacing:.3px;text-decoration:underline">BILAN Trimestriel n° ${esc(termLabel)}</strong>
      </div>

      <div class="synthese-overview" style="display:grid;grid-template-columns:44% 56%;gap:10px;align-items:start">
        <div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
            <table style="width:100%;border-collapse:collapse;border:1px solid #000">
              <tbody>
                <tr><td colspan="2" style="border:1px solid #000;padding:4px 6px;font-weight:700;text-decoration:underline">Effectif début d'année</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center" data-eff-cell="debutGarcons">${eff.debutGarcons}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626" data-eff-cell="debutFilles">${eff.debutFilles}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a" data-eff-cell="debutTotal">${totals.debutTotal}</td></tr>
              </tbody>
            </table>
            <table style="width:100%;border-collapse:collapse;border:1px solid #000">
              <tbody>
                <tr><td colspan="2" style="border:1px solid #000;padding:4px 6px;font-weight:700;text-decoration:underline">Effectif composé</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center" data-eff-cell="composeGarcons">${eff.composeGarcons}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626" data-eff-cell="composeFilles">${eff.composeFilles}</td></tr>
                <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a" data-eff-cell="composeTotal">${totals.composeTotal}</td></tr>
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
              <tr><td style="border:1px solid #000;padding:3px 6px">Garçons</td><td style="border:1px solid #000;padding:3px 6px;text-align:center">${ayantBoys}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center" data-eff-cell="pctAyantGarcons">${formatPct(pctAyantGarcons)}</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#dc2626">Filles</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626">${ayantGirls}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#dc2626" data-eff-cell="pctAyantFilles">${formatPct(pctAyantFilles)}</td></tr>
              <tr><td style="border:1px solid #000;padding:3px 6px;color:#16a34a">Total</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a">${ayantTotal}</td><td style="border:1px solid #000;padding:3px 6px;text-align:center;color:#16a34a" data-eff-cell="pctAyantTotal">${formatPct(pctAyantTotal)}</td></tr>
            </tbody>
          </table>
          <table class="synthese-mini-table" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:8.2pt;margin-bottom:4px">
            <tbody>
              <tr><td style="width:70%;border:1px solid #000;padding:3px 5px;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">Forte moyenne</td><td class="synthese-strong-green" style="width:30%;border:1px solid #000;padding:3px 4px;text-align:center;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">${fmtAvg(forte)}</td></tr>
              <tr><td style="width:70%;border:1px solid #000;padding:3px 5px;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">Faible moyenne</td><td class="synthese-strong-red" style="width:30%;border:1px solid #000;padding:3px 4px;text-align:center;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">${fmtAvg(faible)}</td></tr>
              <tr><td style="width:70%;border:1px solid #000;padding:3px 5px;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">Moyenne de la classe</td><td style="width:30%;border:1px solid #000;padding:3px 4px;text-align:center;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">${fmtAvg(moyenne)}</td></tr>
            </tbody>
          </table>
        </div>

        <div style="width:100%;min-width:0">
          <div style="font-weight:800;text-align:center;margin-bottom:6px;font-size:11pt">Réussite par Discipline</div>
          <table class="synthese-subject-table" style="width:100%;min-width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:${subjectTableFont}">
            <thead>
              <tr style="background:#f1f5f9">
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:22%">Matière</th>
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%">Garçons</th>
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%">% Garçons</th>
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#dc2626">Filles</th>
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#dc2626">% Filles</th>
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#15803d">Total</th>
                <th style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2;width:13%;color:#15803d">% Total</th>
              </tr>
            </thead>
            <tbody>
              ${subjectRows.map((r, index) => `
                <tr>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};white-space:normal;overflow-wrap:break-word;line-height:1.2">${esc(r.name)}</td>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center">${r.bPass}</td>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center" data-eff-subject="${index}" data-eff-gender="G">${formatPct(r.pctG)}</td>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center;color:#dc2626">${r.gPass}</td>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center;color:#dc2626" data-eff-subject="${index}" data-eff-gender="F">${formatPct(r.pctF)}</td>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center;color:#15803d;font-weight:700">${r.tPass}</td>
                  <td style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center;color:#15803d;font-weight:700"><strong data-eff-subject="${index}" data-eff-gender="T">${formatPct(r.pctT)}</strong></td>
                </tr>
              `).join('') || `<tr><td colspan="7" style="border:1px solid #000;padding:${subjectTableCellPadding};font-size:${subjectTableFont};text-align:center">Aucune matière</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div style="width:100%;margin:0 0 10px">
        <section class="synthese-average-panel synthese-average-distribution" style="width:100%;border:1px solid #000;padding:6px;background:#fff;box-sizing:border-box;margin-bottom:10px">
          <div style="font-weight:700;text-decoration:underline;margin-bottom:4px;font-size:10pt">Nombre d'élèves par moyenne</div>
          <table class="synthese-average-table" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:9pt">
            <tbody>
              <tr>
                <td style="width:175px;border:1px solid #000;padding:4px 6px;background:#ffffff;font-weight:700;overflow-wrap:anywhere;font-size:9pt;text-align:left;white-space:normal">Moyenne</td>
                ${brackets.map(b => `<td class="average-score-cell ${averageBandClass(b.label)}" style="width:calc((100% - 175px) / 11);border:1px solid #000;padding:5px 2px;text-align:center;font-size:10pt;font-weight:700;white-space:nowrap">${b.label}</td>`).join('')}
              </tr>
              <tr>
                <td style="width:175px;border:1px solid #000;padding:4px 6px;font-weight:700;overflow-wrap:anywhere;font-size:9pt;text-align:left;white-space:normal">Nombre</td>
                ${brackets.map(b => `<td class="average-score-cell ${averageBandClass(b.label)} average-score-number" style="width:calc((100% - 175px) / 11);border:1px solid #000;padding:5px 2px;text-align:center;font-size:10pt;font-weight:700;white-space:nowrap">${b.count}</td>`).join('')}
              </tr>
            </tbody>
          </table>
        </section>

        <div class="synthese-average-layout" style="display:flex;justify-content:space-between;align-items:stretch;gap:14px;width:100%;margin:0 0 10px">
          <section class="synthese-average-panel synthese-pai-panel" style="width:64%;flex:0 0 64%;border:1px solid #000;padding:6px;background:#fff;box-sizing:border-box">
            <div style="font-weight:700;text-decoration:underline;margin-bottom:4px;font-size:10pt">PAI (Plan d'Amélioration Individuelle)</div>
            <table style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:9pt">
              <thead>
                <tr style="background:#f1f5f9">
                  <th style="border:1px solid #000;padding:4px 6px;text-align:left;width:28%">Discipline</th>
                  <th style="border:1px solid #000;padding:4px 6px;text-align:center;width:18%">% de début</th>
                  <th style="border:1px solid #000;padding:4px 6px;text-align:center;width:18%">% du trimestre</th>
                  <th style="border:1px solid #000;padding:4px 6px;text-align:center;width:18%">Écart</th>
                  <th style="border:1px solid #000;padding:4px 6px;text-align:center;width:18%">Décision</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="border:1px solid #000;padding:4px 6px;text-align:left" data-pai-cell="discipline">${esc(discipline || "—")}</td>
                  <td style="border:1px solid #000;padding:4px 6px;text-align:center" data-pai-cell="tauxDepart">${tauxDepart != null ? formatPct(tauxDepart) : "—"}</td>
                  <td style="border:1px solid #000;padding:4px 6px;text-align:center" data-pai-cell="tauxTrim">${tauxTrimFinal != null ? formatPct(tauxTrimFinal) : "—"}</td>
                  <td style="border:1px solid #000;padding:4px 6px;text-align:center;color:${ecartColor};font-weight:700" id="paiEcart" data-pai-cell="ecart">${esc(ecartText)}</td>
                  <td style="border:1px solid #000;padding:4px 6px;text-align:center" data-pai-cell="decision">${esc(currentDecision)}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section class="synthese-average-panel" style="width:34%;flex:0 0 34%;border:1px solid #000;padding:4px;background:#fff;display:flex;align-items:center;box-sizing:border-box">
            <table class="synthese-average-table" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #000;font-size:8.2pt">
              <tbody>
                <tr><td style="width:68%;border:1px solid #000;padding:3px 5px;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2">Taux de fréquentation</td><td style="width:32%;border:1px solid #000;padding:3px 4px;text-align:center;font-weight:700;white-space:normal;overflow-wrap:break-word;line-height:1.2"><strong>${esc(attendanceText)}</strong></td></tr>
              </tbody>
            </table>
          </section>
        </div>              <div class="synthese-difficulties" style="margin:10px auto;width:80%;text-align:center">
        <div style="font-size:13pt;font-weight:700;text-decoration:underline;margin-bottom:4px">Difficultés rencontrées et suggestions</div>
        ${editable
          ? `<textarea id="syntheseDifficultes" rows="3" style="width:100%;padding:4px;border:1px dotted #333;resize:vertical">${esc((pai && pai.difficultes) || '')}</textarea>`
          : `<div style="border-bottom:1px dotted #333;min-height:22px">${esc((pai && pai.difficultes) || '')}</div><div style="border-bottom:1px dotted #333;min-height:22px"></div>`}
      </div>

      <div class="synthese-signatures" style="margin-top:16px">
        <div style="text-align:center;font-weight:800;text-decoration:underline;font-size:12pt">Le conseil des maîtres</div>
        <div style="display:grid;grid-template-columns:repeat(6,1fr) !important;gap:8px;margin:6px 0 12px;font-size:9pt;text-align:center">
          ${conseilLabels.map(label => {
            const signers = (conseilByClass && conseilByClass[label])
              || (label === classColumn ? (teacherSigners || []) : []);
            const cards = (signers || []).map(person => teacherSignerCard(person, '', false)).join('');
            return `<div class="synthese-teacher-signature" style="border:1px solid #000;padding:4px 4px 6px;min-height:58px;display:flex;flex-direction:column;align-items:center;text-align:center">
              <div class="digital-signature-class" style="font-weight:800;text-decoration:underline;line-height:1.15">${esc(label)}</div>
              <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;gap:6px;width:100%">${cards}</div>
            </div>`;
          }).join('')}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:24px">
          <div class="synthese-teacher-signature" style="flex:1;text-align:center">
            <div style="border-top:1px solid #333;padding-top:2px">
              <div class="digital-signature-title" style="${SYNTHESIS_SIGNATURE_TITLE_STYLE}">Le / La Maître(sse) chargé(e) du cours</div>
              <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;gap:10px;margin-top:2px">
                ${(teacherSigners && teacherSigners.length ? teacherSigners : [{ name: teacherStr }])
                  .map(person => teacherSignerCard(person, '')).join('')}
              </div>
            </div>
          </div>
          <div style="flex:1;text-align:center">
            <div style="border-top:1px solid #333;padding-top:4px">
              <div class="digital-signature-title" style="${SYNTHESIS_SIGNATURE_TITLE_STYLE}">Le / La Directeur / Directrice de l'école</div>
              <div class="synthese-director-signature" style="display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:center!important;gap:10px!important;width:100%">
                ${directorStampSVG ? `<span class="director-stamp-inline">${directorStampSVG}</span>` : ''}
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0">
                  ${directorFullName ? `<span class="digital-signature-name" style="${SYNTHESIS_SIGNATURE_NAME_STYLE}">${esc(directorFullName)}</span>` : ''}
                  ${signatureImageHTML(visaDirecteurSignatureUrl, 'Signature du Directeur', 'max-height:36px;width:auto;height:auto;object-fit:contain;')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
}

export function openBilanTrimestrielPrintWindow(sheetElement, title = 'BILAN Trimestriel') {
  const source = sheetElement && (
    sheetElement.matches('.synthese-sheet')
      ? sheetElement
      : sheetElement.querySelector('.synthese-sheet')
  );
  if (!source) {
    alert('La fiche BILAN Trimestriel est introuvable.');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Autorisez les fenêtres contextuelles pour imprimer la fiche BILAN Trimestriel.');
    return;
  }

  const copy = source.cloneNode(true);
  const header = copy.querySelector('.synthese-header');
  const reportTitle = copy.querySelector('.synthese-title');
  const overview = copy.querySelector('.synthese-overview');
  const averageDistribution = copy.querySelector('.synthese-average-distribution');
  const averageLayout = copy.querySelector('.synthese-average-layout');
  const difficulties = copy.querySelector('.synthese-difficulties');
  const signatures = copy.querySelector('.synthese-signatures');
  const summary = overview && overview.children[0];
  const subjects = overview && overview.children[1];

  if (!header || !reportTitle || !summary || !subjects || !averageDistribution || !averageLayout || !difficulties || !signatures) {
    printWindow.close();
    alert('La fiche BILAN Trimestriel est incomplète et ne peut pas être imprimée.');
    return;
  }

  const doc = document;
  const sheet = doc.createElement('main');
  sheet.className = 'sheet';

  const zone1 = doc.createElement('header');
  zone1.className = 'zone zone-header';
  zone1.append(header, reportTitle);

  const zone2 = doc.createElement('section');
  zone2.className = 'zone zone-middle';
  const leftColumn = doc.createElement('div');
  leftColumn.className = 'left-column';
  leftColumn.append(summary, averageDistribution, averageLayout);
  const rightColumn = doc.createElement('div');
  rightColumn.className = 'right-column';
  rightColumn.append(subjects);
  zone2.append(leftColumn, rightColumn);

  const zone3 = doc.createElement('footer');
  zone3.className = 'zone zone-footer';
  const difficultyInput = difficulties.querySelector('textarea');
  if (difficultyInput) {
    const savedText = doc.createElement('div');
    savedText.className = 'difficulty-entry';
    savedText.textContent = difficultyInput.value;
    difficultyInput.replaceWith(savedText);
  }
  Array.from(difficulties.children).slice(1).forEach(line => line.classList.add('difficulty-writing-line'));
  while (difficulties.querySelectorAll('.difficulty-writing-line').length < 2) {
    const line = doc.createElement('div');
    line.className = 'difficulty-writing-line';
    difficulties.append(line);
  }

  zone3.append(difficulties, signatures);
  sheet.append(zone1, zone2, zone3);

  const printCSS = `
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; color: #000; background: #fff; }
    body { width: 100%; max-width: 100%; margin: 0 auto; box-sizing: border-box; }
    .sheet { width: 100%; max-width: 100%; min-height: 194mm; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; font-family: "Times New Roman", serif; font-size: 10.5pt; color: #000; page-break-inside: avoid; break-inside: avoid; overflow: visible; }
    .zone-header { flex: 0 0 auto; }
    .synthese-header { display: flex !important; justify-content: space-between !important; align-items: flex-start !important; gap: 5mm !important; padding: 0 0 1mm !important; height: 55px !important; min-height: 55px !important; }
    .synthese-header > div { min-width: 0 !important; flex: 1 !important; font-family: "Times New Roman", serif !important; font-size: 9.5pt !important; line-height: 1.2 !important; text-align: left !important; }
    .synthese-header > div:last-child { align-items: flex-end !important; text-align: right !important; }
    .synthese-header strong { font-size: 9.5pt !important; }
    .synthese-class-heading { display: block !important; margin-top: 1mm !important; }
    .synthese-title { width: 100% !important; margin: 3mm 0 2mm !important; text-align: center !important; font-size: 13pt !important; line-height: 1.2 !important; }
    .synthese-title strong { font-size: 13pt !important; }
    .zone-middle { display: grid; grid-template-columns: 44% 54%; gap: 2%; align-items: start; flex: 1 0 auto; min-height: 0; }
    .left-column, .right-column { min-width: 0; }
    .left-column { display: flex; flex-direction: column; gap: 2mm; font-size: 8.5pt; line-height: 1.2; }
    .left-column > div:first-child > div:first-child { display: grid !important; grid-template-columns: 1fr 1fr !important; gap: 2mm !important; margin: 0 0 1mm !important; }
    .left-column table { width: 100% !important; border-collapse: collapse !important; table-layout: fixed !important; font-size: 8.2pt !important; }
    .left-column > div:first-child > div:first-child table,
    .left-column > div:first-child > table:first-of-type,
    .synthese-pai-panel,
    .synthese-pai-panel table,
    .synthese-average-layout > section:last-child,
    .synthese-average-layout > section:last-child table { border: 0 !important; background: transparent !important; }
    .left-column > div:first-child > div:first-child th,
    .left-column > div:first-child > div:first-child td,
    .left-column > div:first-child > table:first-of-type th,
    .left-column > div:first-child > table:first-of-type td,
    .synthese-pai-panel th, .synthese-pai-panel td,
    .synthese-average-layout > section:last-child th,
    .synthese-average-layout > section:last-child td { border: 0 !important; background: transparent !important; padding: 1.2mm 1mm !important; line-height: 1.15 !important; }
    .left-column > div:first-child > div:first-child tbody tr:not(:first-child) td,
    .left-column > div:first-child > table:first-of-type tbody td,
    .synthese-pai-panel td,
    .synthese-average-layout > section:last-child td { border-bottom: 1px dotted #475569 !important; }
    .left-column > div:first-child > table:first-of-type thead th:not(:first-child) { display: none !important; }
    .left-column > div:first-child > table:first-of-type thead th:first-child { text-align: left !important; }
    .left-column > div:first-child > table:first-of-type tbody tr { display: grid !important; grid-template-columns: 1fr auto auto !important; }
    .left-column > div:first-child > table:first-of-type tbody td { display: block !important; }
    .left-column > div:first-child > table:first-of-type tbody td:nth-child(3)::before { content: "soit "; }
    .synthese-mini-table { margin: 0 !important; }
    .synthese-mini-table td { padding: 1.2mm 1mm !important; line-height: 1.15 !important; }
    .synthese-average-distribution { width: 100% !important; margin: 0 !important; padding: 1.5mm !important; border: 1px solid #000 !important; background: #fff !important; }
    .synthese-average-distribution > div:first-child { margin-bottom: 1mm !important; font-size: 8.5pt !important; }
    .synthese-average-table { table-layout: fixed !important; font-size: 7pt !important; }
    .synthese-average-table td { padding: 1mm .5mm !important; line-height: 1.05 !important; white-space: normal !important; }
    .synthese-average-layout { display: flex !important; flex-direction: column !important; gap: 1.5mm !important; width: 100% !important; margin: 0 !important; }
    .synthese-pai-panel, .synthese-average-layout > section:last-child { box-sizing: border-box !important; width: 100% !important; flex: none !important; padding: 0 !important; }
    .synthese-pai-panel > div:first-child { margin-bottom: 1mm !important; font-size: 8.5pt !important; }
    .synthese-pai-panel table { font-size: 7.3pt !important; }
    .synthese-pai-panel thead { display: none !important; }
    .synthese-pai-panel tbody, .synthese-pai-panel tbody tr { display: block !important; }
    .synthese-pai-panel td { display: flex !important; justify-content: space-between !important; gap: 2mm !important; overflow-wrap: anywhere !important; }
    .synthese-pai-panel td:nth-child(1)::before { content: "Discipline"; }
    .synthese-pai-panel td:nth-child(2)::before { content: "% de début"; }
    .synthese-pai-panel td:nth-child(3)::before { content: "% du trimestre"; }
    .synthese-pai-panel td:nth-child(4)::before { content: "Écart"; }
    .synthese-pai-panel td:nth-child(5)::before { content: "Décision"; }
    .synthese-average-layout > section:last-child table,
    .synthese-average-layout > section:last-child tbody,
    .synthese-average-layout > section:last-child tr { display: block !important; }
    .synthese-average-layout > section:last-child td { display: inline-block !important; }
    .synthese-average-layout > section:last-child td:first-child { width: 70% !important; }
    .synthese-average-layout > section:last-child td:last-child { width: 30% !important; text-align: right !important; }
    .right-column > div:first-child { margin: 0 0 1.5mm !important; text-align: center !important; font-size: 9pt !important; line-height: 1.2 !important; }
    .right-column table { width: 100% !important; table-layout: fixed !important; border-collapse: collapse !important; border: 1px solid #000 !important; font-size: 7.5px !important; }
    .right-column table.synthese-subject-table { font-size: 7.5px !important; table-layout: fixed !important; width: 100% !important; }
    .right-column table.synthese-subject-table th,
    .right-column table.synthese-subject-table td { padding: 1.5px 2px !important; font-size: 7.5px !important; line-height: 1.1 !important; }
    .right-column th, .right-column td { border: 1px solid #000 !important; padding: .6mm .4mm !important; line-height: 1.1 !important; white-space: normal !important; overflow-wrap: break-word !important; }
    .right-column thead tr:first-child th:first-child,
    .right-column tbody td:first-child { width: 22% !important; }
    .right-column tbody td:not(:first-child) { width: 13% !important; }
    .zone-footer { display: flex; flex-direction: column; justify-content: flex-end; gap: 1.5mm; margin-top: 2mm; }
    .synthese-difficulties { width: 100% !important; margin: 0 !important; text-align: left !important; font-size: 8pt !important; }
    .synthese-difficulties > div:first-child { margin-bottom: 1mm !important; }
    .difficulty-entry { min-height: 4mm; white-space: pre-wrap; overflow-wrap: anywhere; border-bottom: 1px dotted #475569; }
    .difficulty-writing-line { min-height: 4mm !important; border-bottom: 1px dotted #475569 !important; }
    .synthese-signatures { margin: 6px 0 0 !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-signatures > div:first-child { font-size: 8.5pt !important; }
    .synthese-signatures > div:nth-child(2) { display: grid !important; grid-template-columns: repeat(auto-fit, minmax(18mm, 1fr)) !important; gap: 1mm !important; margin: .5mm 0 1mm !important; font-size: 7.5pt !important; }
    .synthese-signatures > div:nth-child(2) .synthese-teacher-signature { min-height: 7mm !important; padding: .4mm !important; border: 0 !important; border-bottom: 1px dotted #475569 !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-teacher-signature img { max-height: 5.5mm !important; }
    .synthese-signatures > div:last-child { display: flex !important; justify-content: space-between !important; gap: 6mm !important; margin-top: 2px !important; min-height: 20px !important; }
    .synthese-signatures > div:last-child > div { flex: 1 !important; min-width: 0 !important; text-align: center !important; }
    .synthese-signatures > div:last-child > div > div:first-child { min-height: 4mm; padding-top: .6mm !important; border-top: 1px solid #333 !important; }
    .synthese-teacher-signature .digital-signature-class { font-size: 7.5pt !important; }
    .synthese-director-signature { min-height: 6mm !important; font-size: 9pt !important; flex-direction: row !important; align-items: center !important; justify-content: center !important; gap: 3mm !important; }
    .synthese-director-signature img { max-height: 6mm !important; }
    .director-stamp-inline .blue-circular-stamp { width: 92px !important; height: 92px !important; min-width: 92px !important; min-height: 92px !important; }
    .digital-signature-person { font-size: 9pt !important; }
    .digital-signature-ink { min-height: 6mm !important; }
    .synthese-sheet tr { page-break-inside: avoid !important; break-inside: avoid !important; }
    @media print {
      html, body { width: 100%; max-width: 100%; margin: 0 auto; box-sizing: border-box; }
      .sheet { min-height: 194mm; }
    }
  `;
  const printDoc = printWindow.document;
  printDoc.open();
  printDoc.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${printCSS}</style></head><body>${sheet.outerHTML}</body></html>`);
  printDoc.close();
  printWindow.focus();
  window.setTimeout(() => {
    if (!printWindow.closed) printWindow.print();
  }, 250);
}


/** Met à jour à chaud les cellules PAI de la feuille (Discipline, taux, écart, décision). */
export function applyPaiToSheet(sheetEl, pai) {
  if (!sheetEl) return;
  const discipline = (pai && pai.discipline) ? pai.discipline : '—';
  const tauxDepart = (pai && pai.taux_depart != null && pai.taux_depart !== '') ? formatPct(pai.taux_depart) : '—';
  const tauxTrim = (pai && pai.taux_trimestre != null && pai.taux_trimestre !== '') ? formatPct(pai.taux_trimestre) : '—';
  const start = (pai && pai.taux_depart != null && pai.taux_depart !== '') ? parseFloat(pai.taux_depart) : NaN;
  const trim = (pai && pai.taux_trimestre != null && pai.taux_trimestre !== '') ? parseFloat(pai.taux_trimestre) : NaN;
  let ecart = '—';
  if (Number.isFinite(start) && Number.isFinite(trim)) {
    const v = trim - start;
    ecart = (v > 0 ? '+' : '') + formatPct(v);
  }
  const decision = (pai && pai.decision) ? pai.decision : 'Poursuivre';
  const set = (key, value) => {
    sheetEl.querySelectorAll('[data-pai-cell="' + key + '"]').forEach(node => { node.textContent = String(value); });
  };
  set('discipline', discipline);
  set('tauxDepart', tauxDepart);
  set('tauxTrim', tauxTrim);
  const ecartEl = sheetEl.querySelector('#paiEcart');
  if (ecartEl) {
    ecartEl.textContent = ecart;
    ecartEl.style.color = Number.isFinite(start) && Number.isFinite(trim)
      ? ((trim - start) > 0 ? '#16a34a' : ((trim - start) < 0 ? '#dc2626' : '#000000'))
      : '#000000';
    ecartEl.style.fontWeight = '700';
  }
  set('decision', decision);
}

export function renderSyntheseHTML(props) {
  return renderBilanTrimestrielHTML(props);
}

/** Barre d'outils (non imprimable) de saisie des effectifs du trimestre actif. */
export function renderEffectifsToolbarHTML({ effectifs, term, pai, subjects }) {
  const paiDiscipline = (pai && pai.discipline) ? pai.discipline : ((subjects && subjects[0]) ? subjects[0].name : '');
  const paiTauxDepart = (pai && pai.taux_depart != null && pai.taux_depart !== '') ? pai.taux_depart : '';
  const paiTauxTrim = (pai && pai.taux_trimestre != null && pai.taux_trimestre !== '') ? pai.taux_trimestre : '';
  const paiDecision = ['Poursuivre','Fin'].includes((pai && pai.decision) || '') ? pai.decision : 'Poursuivre';
  const eff = normalizeEffectifs(effectifs);
  const totals = effectifTotals(eff);
  const field = (id, key, label, value, color = '') => `
    <label style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;${color}">
      <span>${label}</span>
      <input type="number" id="${id}" data-eff-field="${key}" min="0" step="1" value="${value}" style="width:72px;padding:4px 6px;border:1px solid #94a3b8;border-radius:4px">
    </label>`;
  const totalField = (id, kind, label, value, color = '') => `
    <label style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;${color}">
      <span>${label}</span>
      <input type="number" id="${id}" data-eff-total="${kind}" readonly tabindex="-1" value="${value}" style="width:72px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;background:#e2e8f0;font-weight:700">
    </label>`;

  return `
    <div class="no-print bilan-effectifs-toolbar" style="display:flex;gap:18px;align-items:flex-end;flex-wrap:wrap;padding:10px 12px;margin-bottom:12px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc">
      <div style="font-weight:800;white-space:nowrap;padding-bottom:4px">📊 Effectifs — T${term}</div>
      <div style="display:flex;flex-direction:column;gap:5px">
        <strong style="font-size:10pt">Effectif en début d'année</strong>
        <div style="font-size:8.5pt;color:#64748b;max-width:260px;line-height:1.25">Indépendant du roster actuel. Saisissez l'effectif de début d'année.</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          ${field('effDebutM', 'debutGarcons', 'Garçons', eff.debutGarcons)}
          ${field('effDebutF', 'debutFilles', 'Filles', eff.debutFilles, 'color:#dc2626')}
          ${totalField('effDebutT', 'debut', 'Total', totals.debutTotal, 'color:#16a34a')}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:5px">
        <strong style="font-size:10pt">Configuration PAI</strong>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
          <label style="display:inline-flex;flex-direction:column;gap:2px;white-space:nowrap">
            <span style="font-size:9pt">Discipline du PAI</span>
            <input type="text" id="paiDiscipline" class="pai-disc" list="paiSubjectOptions" value="${esc(paiDiscipline)}" placeholder="Discipline" style="width:150px;padding:4px 6px;border:1px solid #94a3b8;border-radius:4px">
            <datalist id="paiSubjectOptions">${(subjects || []).map(s => "<option value=\"" + esc(s.name) + "\"></option>").join("")}</datalist>
          </label>
          <label style="display:inline-flex;flex-direction:column;gap:2px;white-space:nowrap">
            <span style="font-size:9pt">Taux de début (%)</span>
            <input type="number" id="paiTaux" class="pai-taux" min="0" max="100" step="0.01" value="${paiTauxDepart}" placeholder="Ex: 45" style="width:90px;padding:4px 6px;border:1px solid #94a3b8;border-radius:4px">
          </label>
          <label style="display:inline-flex;flex-direction:column;gap:2px;white-space:nowrap">
            <span style="font-size:9pt">Taux du trimestre (%)</span>
            <span style="display:inline-flex;align-items:center;gap:2px">
              <input type="number" id="paiTauxTrim" class="pai-taux" min="0" max="100" step="0.01" value="${paiTauxTrim}" placeholder="Ex: 50" style="width:90px;padding:4px 6px;border:1px solid #94a3b8;border-radius:4px">
              <strong>%</strong>
            </span>
          </label>
          <label style="display:inline-flex;flex-direction:column;gap:2px;white-space:nowrap">
            <span style="font-size:9pt">Décision</span>
            <select id="paiDecision" class="pai-decision" aria-label="Décision PAI" style="width:110px;padding:4px 6px;border:1px solid #94a3b8;border-radius:4px">
              ${["Poursuivre","Fin"].map(o => "<option value=\"" + o + "\""+(o===paiDecision?" selected":"")+">"+o+"</option>").join("")}
            </select>
          </label>
          <button type="button" class="btn" data-action="save-pai" style="padding:4px 10px">💾 Enregistrer le PAI</button>
        </div>
      </div>
      <span data-eff-status style="font-size:9pt;color:#64748b;white-space:nowrap;padding-bottom:5px">✅ Enregistré</span>
    </div>`;
}

/** Met à jour à chaud les cellules de la feuille qui dépendent des effectifs. */
export function applyBilanEffectifs(sheetEl, numbers) {
  if (!sheetEl || !numbers) return;
  const { effectifs, totals, subjectRows } = numbers;
  const set = (key, value) => {
    sheetEl.querySelectorAll(`[data-eff-cell="${key}"]`).forEach(node => {
      node.textContent = String(value);
    });
  };
  set('debutGarcons', effectifs.debutGarcons);
  set('debutFilles', effectifs.debutFilles);
  set('debutTotal', totals.debutTotal);
  set('composeGarcons', effectifs.composeGarcons);
  set('composeFilles', effectifs.composeFilles);
  set('composeTotal', totals.composeTotal);
  set('pctAyantGarcons', formatPct(numbers.pctAyantGarcons));
  set('pctAyantFilles', formatPct(numbers.pctAyantFilles));
  set('pctAyantTotal', formatPct(numbers.pctAyantTotal));

  (subjectRows || []).forEach((row, index) => {
    sheetEl.querySelectorAll(`[data-eff-subject="${index}"]`).forEach(node => {
      const gender = node.getAttribute('data-eff-gender');
      if (gender === 'G') node.textContent = formatPct(row.pctG);
      else if (gender === 'F') node.textContent = formatPct(row.pctF);
      else if (gender === 'T') node.textContent = formatPct(row.pctT);
    });
  });
}

/** Relie les champs de la barre d'outils à la feuille et à Supabase. */
export function findPaiSubjectRow(subjectRows, discipline) {
  const normalized = normalizePaiDiscipline(discipline);
  if (!normalized) return null;
  return (subjectRows || []).find(row => row && row.tComp > 0 && normalizePaiDiscipline(row.name) === normalized) || null;
}

export function syncPaiToolbarRate(container, subjectRows) {
  const disc = container.querySelector('#paiDiscipline');
  const tauxTrimInput = container.querySelector('#paiTauxTrim');
  const tauxDepartInput = container.querySelector('#paiTaux, #paiTauxDepart');
  const ecartEl = container.querySelector('#paiEcart');
  if (!disc || !tauxTrimInput) return null;
  const match = findPaiSubjectRow(subjectRows, disc.value);
  if (match) {
    tauxTrimInput.readOnly = true;
    tauxTrimInput.value = String(match.pctT);
  } else {
    tauxTrimInput.readOnly = false;
    if (tauxTrimInput.value === '') tauxTrimInput.value = '0';
  }
  if (ecartEl) {
    const tauxTrim = tauxTrimInput.value !== '' ? parseFloat(String(tauxTrimInput.value).replace(',', '.')) : NaN;
    const tauxDepart = tauxDepartInput && tauxDepartInput.value !== '' ? parseFloat(String(tauxDepartInput.value).replace(',', '.')) : NaN;
    if (Number.isFinite(tauxDepart) && Number.isFinite(tauxTrim)) {
      const ec = Math.round((tauxTrim - tauxDepart) * 100) / 100;
      ecartEl.textContent = (ec > 0 ? '+' : '') + formatPct(ec);
      ecartEl.style.color = ec > 0 ? '#16a34a' : (ec < 0 ? '#dc2626' : '#000000');
      ecartEl.style.fontWeight = '700';
    } else {
      ecartEl.textContent = '—';
      ecartEl.style.color = '#000000';
      ecartEl.style.fontWeight = '700';
    }
  }
  return match;
}

export function wirePaiToolbarAutoFill({ container, getSubjectRows }) {
  if (!container) return { recompute: () => null };
  const disc = container.querySelector('#paiDiscipline');
  const tauxTrimInput = container.querySelector('#paiTauxTrim');
  const tauxDepartInput = container.querySelector('#paiTaux, #paiTauxDepart');
  const getRows = () => (typeof getSubjectRows === 'function' ? (getSubjectRows() || []) : []);
  const recompute = () => syncPaiToolbarRate(container, getRows());
  if (disc) disc.addEventListener('input', recompute);
  if (tauxTrimInput) tauxTrimInput.addEventListener('input', recompute);
  if (tauxDepartInput) tauxDepartInput.addEventListener('input', recompute);
  recompute();
  return { recompute };
}

export function wireEffectifsInputs({ container, classId, term, effectifs, getNumbers, supabase, onChange, onSaved }) {
  const fields = Array.from(container.querySelectorAll('[data-eff-field]'));
  const statusEl = container.querySelector('[data-eff-status]');
  const sheet = container.querySelector('.synthese-sheet');
  let timer = null;

  const currentSubjectRows = () => {
    if (typeof getNumbers !== 'function') return [];
    const numbers = getNumbers(effectifs);
    return (numbers && numbers.subjectRows) ? numbers.subjectRows : [];
  };

  const updateTotals = () => {
    const totals = effectifTotals(effectifs);
    const debut = container.querySelector('[data-eff-total="debut"]');
    const compose = container.querySelector('[data-eff-total="compose"]');
    if (debut) debut.value = totals.debutTotal;
    if (compose) compose.value = totals.composeTotal;
  };

  const refresh = () => {
    const numbers = (typeof getNumbers === 'function') ? getNumbers(effectifs) : null;
    if (sheet && numbers) {
      applyBilanEffectifs(sheet, numbers);
    }
    syncPaiToolbarRate(container, numbers?.subjectRows || []);
    if (typeof onChange === 'function') onChange(effectifs);
  };

  const persist = async () => {
    timer = null;
    if (statusEl) statusEl.textContent = 'Enregistrement…';
    const result = await saveEffectifs(supabase, classId, term, effectifs);
    if (statusEl) {
      statusEl.textContent = result.saved
        ? '✅ Enregistré'
        : '⚠ Valeurs conservées localement (Supabase indisponible)';
    }
    if (typeof onSaved === 'function') onSaved(effectifs);
  };

  wirePaiToolbarAutoFill({ container, getSubjectRows: currentSubjectRows });

  fields.forEach(input => {
    input.addEventListener('input', () => {
      const key = input.getAttribute('data-eff-field');
      const value = Number(input.value);
      effectifs[key] = Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
      updateTotals();
      refresh();
      if (statusEl) statusEl.textContent = 'Modifications en cours…';
      if (timer) clearTimeout(timer);
      timer = setTimeout(persist, 600);
    });
    input.addEventListener('change', () => {
      if (timer) { clearTimeout(timer); persist(); }
    });
  });
}
