/**
 * Registre d'appel — calcul et rendu de la Synthèse Mensuelle (Octobre à Mai).
 * Partagé entre Titulaire, Directeur et Encadreur.
 */

import { esc, formatPct } from './format.js';
import { isActiveStudent, sortStudents } from './students.js';
import { profileMatchesVisa, signaturePeopleHTML, signatureStackHTML, signatureUrlForProfile } from './signature.js';

const MOIS_NAMES = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

export const ANNUAL_SYNTHESIS_TITLE = '📊 Fiche Synthèse Annuelle du Registre d\'Appel (Synthèse des Mois Arrêtés)';

export function workingHalfDays(year, monthIndex) {
  const days = new Date(year, monthIndex + 1, 0).getDate();
  let count = 0;
  for (let day = 1; day <= days; day++) {
    const wd = new Date(year, monthIndex, day).getDay();
    if (wd === 0 || wd === 6) continue;
    count += (wd === 3) ? 1 : 2;
  }
  return count;
}

function halfDaysForDateStr(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const wd = d.getDay();
  if (wd === 0 || wd === 6) return 0;
  return (wd === 3) ? 1 : 2;
}

export function sumHalfDays(jours) {
  return (jours || []).reduce((a, ds) => a + halfDaysForDateStr(ds), 0);
}

/** Libellé du visa Directeur adapté au sexe du profil (La Directrice / Le Directeur). */
function directorVisaLabel(profile, fallback = 'Le Directeur / La Directrice') {
  const sexe = String(profile?.sexe || profile?.gender || '').trim().toUpperCase();
  if (['F', 'FEMME', 'FILLE', 'FÉMININ', 'FEMININ'].includes(sexe) || sexe.startsWith('FEM')) return 'La Directrice';
  if (['M', 'HOMME', 'MASCULIN', 'GARÇON', 'GARCON'].includes(sexe) || sexe.startsWith('MASC')) return 'Le Directeur';
  return fallback;
}

export function formatVisaStampDate(date = new Date()) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

export function renderDailyVisaBlock({ dateStr, dailyVisas = {}, canVisaDirecteur = false, canVisaEncadreur = false }) {
  const day = (dailyVisas && dailyVisas[dateStr]) || {};
  const renderOne = (role, label, visa, action, canVisa) => {
    const stamp = visa && visa.nom ? visa : null;
    const signed = !!(stamp && (stamp.nom || stamp.signatureUrl || stamp.date));
    const signer = signed
      ? signatureStackHTML({ label, name: stamp.nom || '', signatureUrl: stamp.signatureUrl || '', alt: `Signature ${label}`, titleStyle: 'font-weight:800', nameStyle: 'font-weight:800' })
      : `<div style="color:#64748b;font-style:italic">En attente de visa</div>`;
    const dateLine = stamp && stamp.date ? `<div style="margin-top:4px">Vu ce jour : ${esc(stamp.date)}</div>` : '';
    const btn = canVisa ? `<div class="no-print" style="margin-top:6px"><button type="button" class="btn" data-action="${esc(action)}" data-date="${esc(dateStr)}">✍️ Viser (${esc(role)})</button></div>` : '';
    return `<div style="flex:1;min-width:220px;text-align:center;border:1px solid #cbd5e1;border-radius:10px;padding:10px;background:#fff">
      <div style="font-weight:700;margin-bottom:4px">${esc(label)}</div>
      ${signer}
      ${dateLine}
      ${btn}
    </div>`;
  };
  return `<div style="margin-top:14px">
    <h4 style="margin:0 0 8px">Visas du registre journalier</h4>
    <div style="display:flex;gap:12px;flex-wrap:wrap">
      ${renderOne('Directeur', 'Le Directeur / La Directrice', day.directeur, 'visa-jour-directeur', canVisaDirecteur)}
      ${renderOne('Encadreur', "L'Encadreur pédagogique", day.encadreur, 'visa-jour-encadreur', canVisaEncadreur)}
    </div>
  </div>`;
}

export function formatRatePercent(value) {
  return formatPct(value);
}

export function ratePair(effective, possible, absences) {
  if (!(possible > 0)) return { presence: 0, absence: 0 };
  const presence = Math.round((effective / possible) * 10000) / 100;
  const absence = Math.round((absences / possible) * 10000) / 100;
  return { presence, absence: Math.round((100 - presence) * 100) / 100 };
}

export function schoolMonths(startYear) {
  const y = startYear || 2026;
  return [
    { name: 'Octobre', year: y, month: 9 },
    { name: 'Novembre', year: y, month: 10 },
    { name: 'Décembre', year: y, month: 11 },
    { name: 'Janvier', year: y + 1, month: 0 },
    { name: 'Février', year: y + 1, month: 1 },
    { name: 'Mars', year: y + 1, month: 2 },
    { name: 'Avril', year: y + 1, month: 3 },
    { name: 'Mai', year: y + 1, month: 4 }
  ];
}

export function computeMonthlyRegister(students, absences, startYear, joursPointesByMonth) {
  const list = sortStudents(students || []).filter(isActiveStudent);
  const boys = list.filter(s => s.gender === 'M').length;
  const girls = list.filter(s => s.gender === 'F').length;
  const total = list.length;
  const gender = {};
  list.forEach(s => {
    gender[String(s.id)] = s.gender;
  });
  const abs = (absences || []).filter(p => p.statut === 'A');

  return schoolMonths(startYear).map(m => {
    const jours = (joursPointesByMonth && joursPointesByMonth[m.name]) || [];
    const demi = sumHalfDays(jours);
    const inMonth = abs.filter(p => {
      const d = new Date(p.date_jour + 'T00:00:00');
      return d.getMonth() === m.month && d.getFullYear() === m.year;
    });
    const byStudent = {};
    list.forEach(s => { byStudent[String(s.id)] = 0; });
    inMonth.forEach(p => {
      const studentId = String(p.eleve_id);
      if (Object.prototype.hasOwnProperty.call(byStudent, studentId)) byStudent[studentId]++;
    });
    const activeAbsences = inMonth.filter(p => Object.prototype.hasOwnProperty.call(byStudent, String(p.eleve_id)));
    const absG = activeAbsences.filter(p => gender[String(p.eleve_id)] === 'M').length;
    const absF = activeAbsences.filter(p => gender[String(p.eleve_id)] === 'F').length;
    const absT = absG + absF;
    const possG = boys * demi, possF = girls * demi, possT = total * demi;
    const effG = Math.max(0, possG - absG), effF = Math.max(0, possF - absF), effT = Math.max(0, possT - absT);
    const counts = Object.entries(byStudent);
    const upTo3 = counts.filter(([, count]) => count <= 3);
    const over3 = counts.filter(([, count]) => count > 3);
    const ge3 = counts.filter(([, count]) => count >= 3);
    const countByGender = (entries, sex) => entries.filter(([sid]) => gender[sid] === sex).length;
    const absByGender = (entries, sex) => entries.filter(([sid]) => gender[sid] === sex).reduce((sum, [, count]) => sum + count, 0);
    const presG = ratePair(effG, possG, absG);
    const presF = ratePair(effF, possF, absF);
    const presT = ratePair(effT, possT, absT);
    return {
      name: m.name, demi, boys, girls, total,
      possG, possF, possT, effG, effF, effT, absG, absF, absT,
      upTo3G: countByGender(upTo3, 'M'), upTo3F: countByGender(upTo3, 'F'),
      over3G: countByGender(over3, 'M'), over3F: countByGender(over3, 'F'),
      ge3G: countByGender(ge3, 'M'), ge3F: countByGender(ge3, 'F'),
      over3AbsG: absByGender(over3, 'M'), over3AbsF: absByGender(over3, 'F'),
      ge3AbsG: absByGender(ge3, 'M'), ge3AbsF: absByGender(ge3, 'F'),
      pctPresG: presG.presence, pctPresF: presF.presence, pctPresT: presT.presence,
      pctAbsG: presG.absence, pctAbsF: presF.absence, pctAbsT: presT.absence
    };
  });
}

/**
 * Agrège les lignes mensuelles (Octobre → Mai) en une ligne annuelle
 * « Total / Moyenne Annuelle » : sommes pour les volumes, maximum pour
 * l'effectif et les comptages d'élèves, moyennes pondérées pour les taux.
 */
export function computeAnnualTotals(rows) {
  const list = rows || [];
  const sum = key => list.reduce((acc, r) => acc + (Number(r[key]) || 0), 0);
  const max = key => list.reduce((acc, r) => Math.max(acc, Number(r[key]) || 0), 0);
  const possG = sum('possG'), possF = sum('possF'), possT = sum('possT');
  const absG = sum('absG'), absF = sum('absF'), absT = sum('absT');
  const effG = sum('effG'), effF = sum('effF'), effT = sum('effT');
  const ge3AbsG = sum('ge3AbsG'), ge3AbsF = sum('ge3AbsF');
  const presG = ratePair(effG, possG, absG);
  const presF = ratePair(effF, possF, absF);
  const presT = ratePair(effT, possT, absT);
  return {
    name: 'Total / Moyenne Annuelle',
    demi: sum('demi'),
    boys: max('boys'), girls: max('girls'), total: max('total'),
    possG, possF, possT, absG, absF, absT, effG, effF, effT,
    ge3G: max('ge3G'), ge3F: max('ge3F'),
    ge3AbsG, ge3AbsF,
    pctPresG: presG.presence, pctPresF: presF.presence, pctPresT: presT.presence,
    pctAbsG: presG.absence, pctAbsF: presF.absence, pctAbsT: presT.absence
  };
}

export function renderMonthlyRegisterTable(rows, options = {}) {
  const visaDirecteurByMonth = options.visaDirecteurByMonth || {};
  const visaEncadreurByMonth = options.visaEncadreurByMonth || {};
  const visaDirecteurProfile = options.visaDirecteurProfile || null;
  const visaEncadreurProfile = options.visaEncadreurProfile || null;
  const visaDirectorStamps = options.visaDirectorStamps || {};
  const visaEncadreurStamps = options.visaEncadreurStamps || {};

  const cell = (value, gender) => {
    const color = gender === 'F'
      ? 'color:#dc2626'
      : (gender === 'T'
        ? 'color:#16a34a;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact'
        : 'color:#111827');
    return `<td style="border:1px solid #333;padding:4px;text-align:center;${color}">${value}</td>`;
  };
  const group = (g, f, t) => cell(g, 'M') + cell(f, 'F') + cell(t, 'T');

  const visaActionDirecteur = options.visaActionDirecteur || options.visaAction || '';
  const visaActionEncadreur = options.visaActionEncadreur || '';
  const stampCell = (month, byMonth, stamps, profile, altLabel, label, action) => {
    const stamp = stamps[month] || null;
    const storedValue = byMonth[month] || '';
    const name = (stamp && stamp.nom) || storedValue || '';
    const date = (stamp && stamp.date) || '';
    const signatureUrl = (stamp && stamp.signatureUrl) || signatureUrlForProfile(profile);
    const actionBtn = action
      ? `<div class="no-print" style="margin-top:4px"><button type="button" class="btn" data-action="${esc(action)}" data-mois="${esc(month)}" style="padding:2px 8px;font-size:11px">✍️ Viser</button></div>`
      : '';
    if (!stamp && !storedValue) {
      return `<td style="border:1px solid #333;padding:4px;text-align:center;min-width:120px"><span style="color:#64748b">En attente de visa</span>${actionBtn}</td>`;
    }
    // Annual/monthly synthesis visa cell: blue touch signature + "Vu ce jour: [date]" only, NO circular stamp.
    const signer = signatureStackHTML({ label: label || altLabel, name, signatureUrl, alt: altLabel, stamp: '' });
    return `<td style="border:1px solid #333;padding:4px;text-align:center;min-width:120px">
      ${signer}
      ${date ? `<div style="margin-top:4px">Vu ce jour : ${esc(date)}</div>` : ''}
      ${actionBtn}
    </td>`;
  };

  const monthRows = (rows || []).map(r => `
    <tr>
      ${cell(`<strong>${esc(r.name)}</strong>`, '')}
      ${cell(r.demi, '')}
      ${group(r.boys, r.girls, r.total)}
      ${group(r.possG, r.possF, r.possT)}
      ${group(r.absG, r.absF, r.absT)}
      ${group(r.effG, r.effF, r.effT)}
      ${group(r.ge3G, r.ge3F, (r.ge3G || 0) + (r.ge3F || 0))}
      ${group(r.ge3AbsG, r.ge3AbsF, (r.ge3AbsG || 0) + (r.ge3AbsF || 0))}
      ${group(formatRatePercent(r.pctPresG), formatRatePercent(r.pctPresF), formatRatePercent(r.pctPresT))}
      ${group(formatRatePercent(r.pctAbsG), formatRatePercent(r.pctAbsF), formatRatePercent(r.pctAbsT))}
      ${stampCell(r.name, visaDirecteurByMonth, visaDirectorStamps, visaDirecteurProfile, 'Signature du Directeur', directorVisaLabel(visaDirecteurProfile), visaActionDirecteur)}
      ${stampCell(r.name, visaEncadreurByMonth, visaEncadreurStamps, visaEncadreurProfile, "Signature de l'Encadreur", "L'Encadreur", visaActionEncadreur)}
    </tr>
  `).join('');

  const totals = computeAnnualTotals(rows);
  const totalRow = (rows && rows.length) ? `
    <tr style="background:#f1f5f9">
      ${cell('<strong>Total / Moyenne Annuelle</strong>', '')}
      ${cell(totals.demi, '')}
      ${group(totals.boys, totals.girls, totals.total)}
      ${group(totals.possG, totals.possF, totals.possT)}
      ${group(totals.absG, totals.absF, totals.absT)}
      ${group(totals.effG, totals.effF, totals.effT)}
      ${group(totals.ge3G, totals.ge3F, totals.ge3G + totals.ge3F)}
      ${group(totals.ge3AbsG, totals.ge3AbsF, totals.ge3AbsG + totals.ge3AbsF)}
      ${group(formatRatePercent(totals.pctPresG), formatRatePercent(totals.pctPresF), formatRatePercent(totals.pctPresT))}
      ${group(formatRatePercent(totals.pctAbsG), formatRatePercent(totals.pctAbsF), formatRatePercent(totals.pctAbsT))}
      ${cell('', '')}
      ${cell('', '')}
    </tr>` : '';

  const emptyRow = (!rows || !rows.length)
    ? '<tr><td colspan="28" style="border:1px solid #333;padding:10px;text-align:center;color:#64748b">Aucun mois arrêté pour le moment.</td></tr>'
    : '';

  return `
    <div class="table-wrap monthly-register-wrap monthly-register-sheet" style="overflow-x:auto;-webkit-overflow-scrolling:touch">
      <table class="monthly-register-table" style="border-collapse:collapse;min-width:1500px;width:100%">
        <thead>
          <tr>
            <th rowspan="2">Mois</th>
            <th rowspan="2">Nombre de demi-journées</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Effectif</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Présences possibles</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Absences</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Présences effectives</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Élèves ayant ≥ 3 absences</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Total absences imputables aux élèves ayant ≥ 3 absences</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Taux de présence (%)</th>
            <th colspan="3" style="writing-mode:vertical-rl;transform:rotate(180deg);height:112px">Taux d'absence (%)</th>
            <th rowspan="2">Visa du Directeur</th>
            <th rowspan="2">Visa de l'Encadreur</th>
          </tr>
          <tr>${'<th>G</th><th style="color:#dc2626">F</th><th style="color:#16a34a">T</th>'.repeat(8)}</tr>
        </thead>
        <tbody>${monthRows}${totalRow}${emptyRow}</tbody>
      </table>
    </div>`;
}

export function monthlyRegisterCSVRows(rows, options = {}) {
  const visaDirecteurByMonth = options.visaDirecteurByMonth || {};
  const visaEncadreurByMonth = options.visaEncadreurByMonth || {};
  const visaDirectorDates = options.visaDirectorDates || {};
  const visaEncadreurDates = options.visaEncadreurDates || {};
  const header = [
    'Mois', 'Nombre de demi-journées',
    'Effectif - Garçons', 'Effectif - Filles', 'Effectif - Total',
    'Présences possibles - Garçons', 'Présences possibles - Filles', 'Présences possibles - Total',
    'Absences - Garçons', 'Absences - Filles', 'Absences - Total',
    'Présences effectives - Garçons', 'Présences effectives - Filles', 'Présences effectives - Total',
    'Élèves ayant ≥ 3 absences - Garçons', 'Élèves ayant ≥ 3 absences - Filles', 'Élèves ayant ≥ 3 absences - Total',
    'Total absences imputables aux élèves ayant ≥ 3 absences - Garçons', 'Total absences imputables aux élèves ayant ≥ 3 absences - Filles', 'Total absences imputables aux élèves ayant ≥ 3 absences - Total',
    'Taux de présence (%) - Garçons', 'Taux de présence (%) - Filles', 'Taux de présence (%) - Total',
    'Taux d’absence (%) - Garçons', 'Taux d’absence (%) - Filles', 'Taux d’absence (%) - Total',
    'Visa du Directeur', 'Visa de l’Encadreur'
  ];
  const dataRows = (rows || []).map(r => [
    r.name, r.demi,
    r.boys, r.girls, r.total,
    r.possG, r.possF, r.possT,
    r.absG, r.absF, r.absT,
    r.effG, r.effF, r.effT,
    r.ge3G, r.ge3F, (r.ge3G || 0) + (r.ge3F || 0),
    r.ge3AbsG, r.ge3AbsF, (r.ge3AbsG || 0) + (r.ge3AbsF || 0),
    formatRatePercent(r.pctPresG), formatRatePercent(r.pctPresF), formatRatePercent(r.pctPresT),
    formatRatePercent(r.pctAbsG), formatRatePercent(r.pctAbsF), formatRatePercent(r.pctAbsT),
      visaDirecteurByMonth[r.name] ? `Vu ce jour : ${visaDirectorDates[r.name] || ''} — ${visaDirecteurByMonth[r.name]}` : 'Non visé',
      visaEncadreurByMonth[r.name] ? `Vu ce jour : ${visaEncadreurDates[r.name] || ''} — ${visaEncadreurByMonth[r.name]}` : 'Non visé'
  ]);
  const totals = computeAnnualTotals(rows);
  const totalRow = (rows && rows.length) ? [[
    'Total / Moyenne Annuelle', totals.demi,
    totals.boys, totals.girls, totals.total,
    totals.possG, totals.possF, totals.possT,
    totals.absG, totals.absF, totals.absT,
    totals.effG, totals.effF, totals.effT,
    totals.ge3G, totals.ge3F, totals.ge3G + totals.ge3F,
    totals.ge3AbsG, totals.ge3AbsF, totals.ge3AbsG + totals.ge3AbsF,
    formatRatePercent(totals.pctPresG), formatRatePercent(totals.pctPresF), formatRatePercent(totals.pctPresT),
    formatRatePercent(totals.pctAbsG), formatRatePercent(totals.pctAbsF), formatRatePercent(totals.pctAbsT),
    '', ''
  ]] : [];
  return [header, ...dataRows, ...totalRow];
}
export function halfDaysForMonthLabel(startYear, monthName) {
  const months = schoolMonths(startYear);
  const idx = months.findIndex(m => m.name === monthName);
  if (idx === -1) return null;
  const m = months[idx];
  return { month: m.month, year: m.year, monthName };
}

export function computeFicheArretMensuel(students, absences, monthInfo, joursValides) {
  const list = sortStudents(students || []).filter(isActiveStudent);
  const boys = list.filter(s => s.gender === 'M').length;
  const girls = list.filter(s => s.gender === 'F').length;
  const total = list.length;
  const gender = {};
  list.forEach(s => { gender[s.id] = s.gender; });
  const activeIds = new Set(list.map(s => s.id));
  const demi = sumHalfDays(joursValides || []);
  const inMonth = (absences || []).filter(p => {
    const d = new Date(p.date_jour + 'T00:00:00');
    return p.statut === 'A' && activeIds.has(p.eleve_id) && d.getMonth() === monthInfo.month && d.getFullYear() === monthInfo.year;
  });
  const absG = inMonth.filter(p => gender[p.eleve_id] === 'M').length;
  const absF = inMonth.filter(p => gender[p.eleve_id] === 'F').length;
  const absT = absG + absF;
  const possG = boys * demi, possF = girls * demi, possT = total * demi;
  const effG = Math.max(0, possG - absG), effF = Math.max(0, possF - absF), effT = Math.max(0, possT - absT);
  const presG = ratePair(effG, possG, absG);
  const presF = ratePair(effF, possF, absF);
  const presT = ratePair(effT, possT, absT);
  return {
    monthName: monthInfo.monthName,
    boys, girls, total, demi,
    possG, possF, possT, absG, absF, absT, effG, effF, effT,
    pctPresG: presG.presence, pctPresF: presF.presence, pctPresT: presT.presence,
    pctAbsG: presG.absence, pctAbsF: presF.absence, pctAbsT: presT.absence
  };
}

export function renderFicheArretMensuelHTML({ schoolName, className, monthName, data, teacherNames, teacherSigners, visaDirecteur, visaDirecteurSignatureProfile, showVisaButton, onVisaLabel, directorStamp, directorStampSVG = '', cebStampSVG = '', cebSignatureUrl = '', cebName = '' }) {
  const r = data;
  const fmt = (v) => v == null ? '0' : String(v);
  const teacherTxt = (teacherNames && teacherNames.length) ? teacherNames.join(', ') : 'Le(s) Titulaire(s)';
  const stamp = directorStamp || null;
  const directorName = (stamp && stamp.nom) || visaDirecteur || '';
  const directorDate = (stamp && stamp.date) || '';
  const directorSignature = (stamp && stamp.signatureUrl) || signatureUrlForProfile(visaDirecteurSignatureProfile);
  const directorFooter = `<div style="border-top:1px solid #cbd5e1;padding-top:6px">
    ${signatureStackHTML({ label: directorVisaLabel(visaDirecteurSignatureProfile), name: directorName, signatureUrl: directorSignature, stamp: directorStampSVG, alt: 'Signature du Directeur', titleStyle: 'font-weight:800', nameStyle: 'font-weight:800' }) || '<div style="font-style:italic;color:#64748b;font-size:11px;font-weight:400;text-align:center">Signature non configurée dans Mes paramètres</div>'}
    ${directorDate ? `<div style="margin-top:4px;text-align:center">Vu ce jour ${esc(directorDate)}</div>` : ''}
  </div>`;
  const cebBlock = cebStampSVG
    ? `<div style="min-width:220px;text-align:center">
        <div style="border-top:1px solid #cbd5e1;padding-top:6px">${signatureStackHTML({ label: 'Le Chef de la CEB', name: cebName, signatureUrl: cebSignatureUrl, stamp: cebStampSVG, alt: 'Signature du Chef de la CEB', titleStyle: 'font-weight:800', nameStyle: 'font-weight:800' })}</div>
      </div>`
    : '';
  return `
    <div class="arret-mois" style="font-family:inherit;width:100%;max-width:100%;background:#ffffff;color:#111827;padding:8px;box-sizing:border-box;font-size:14px;line-height:1.6">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:18px">
        <div style="font-size:14px;line-height:1.6">
          <div style="font-weight:900;font-size:15px">CEB de ${esc(cebName || '')}</div>
          <div><strong>École : ${esc(schoolName || '—')}</strong></div>
          <div><strong>Classe : ${esc(className || '—')}</strong></div>
        </div>
        <div class="official-motto" style="display:flex;flex-direction:column;align-items:center;text-align:center;font-size:14px;line-height:1.6;flex:1">
          <strong style="font-size:15px">Burkina Faso</strong>
          <span>La Patrie ou la Mort, nous vaincrons</span>
        </div>
      </div>
      <h2 style="text-align:center;margin:12px 0;font-size:18px;letter-spacing:.2px"><u>ARRÊT DU MOIS DE ${esc(String(monthName || '').toUpperCase())}</u></h2>

      <div class="arret-table-wrap" style="width:92%;max-width:680px;margin:16px auto;overflow-x:auto;-webkit-overflow-scrolling:touch">
      <table style="width:100%;max-width:100%;min-width:0;table-layout:fixed;border-collapse:collapse;background:#ffffff;color:#111827;font-size:14px;line-height:1.6">
        <colgroup><col style="width:26%"><col style="width:23%"><col style="width:17%"><col style="width:17%"><col style="width:17%"></colgroup>
        <thead><tr>
          <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left;background:#ffffff">Rubrique</th>
          <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left;background:#ffffff">Formule / Procédure</th>
          <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;background:#ffffff">Garçons</th>
          <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;background:#ffffff;color:#dc2626;font-weight:700">Filles</th>
          <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;background:#ffffff;color:#16a34a;font-weight:700">Total</th>
        </tr></thead>
        <tbody>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Effectif</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Élèves inscrits</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${fmt(r.boys)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${fmt(r.girls)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${fmt(r.total)}</td>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Nombre de demi-journées</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Jours retenus</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${fmt(r.demi)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${fmt(r.demi)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${fmt(r.demi)}</td>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Présences possibles</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Effectif × Demi-journées</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${fmt(r.possG)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${fmt(r.possF)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${fmt(r.possT)}</td>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Absences</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Demi-journées d'absence</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${fmt(r.absG)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${fmt(r.absF)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${fmt(r.absT)}</td>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Présences effectives</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Présences possibles − Absences</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${fmt(r.effG)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${fmt(r.effF)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${fmt(r.effT)}</td>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Taux de présence (%)</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Présences effectives ÷ Présences possibles × 100</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${formatRatePercent(r.pctPresG)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${formatRatePercent(r.pctPresF)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${formatRatePercent(r.pctPresT)}</td>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5e1;padding:12px 16px;text-align:left">Taux d'absence (%)</th>
            <td style="border:1px solid #cbd5e1;padding:12px 16px">Absences ÷ Présences possibles × 100</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center">${formatRatePercent(r.pctAbsG)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#dc2626;font-weight:700">${formatRatePercent(r.pctAbsF)}</td>
            <td style="border:1px solid #cbd5e1;padding:12px 16px;text-align:center;color:#16a34a;font-weight:700">${formatRatePercent(r.pctAbsT)}</td>
          </tr>
        </tbody>
      </table>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-top:20px;font-size:14px">
        <div style="min-width:220px;text-align:center">
          <div style="border-top:1px solid #cbd5e1;padding-top:6px">${signaturePeopleHTML(teacherSigners, teacherTxt, 'Le(s) Titulaire(s)')}</div>
        </div>
        <div style="min-width:220px;text-align:center">
          ${directorFooter}
        </div>
        ${cebBlock}
      </div>
    </div>`;
}

export function monthlyClosureCSVRows(data) {
  const r = data;
  return [
    ['Rubrique', 'Formule / Procédure', 'Garçons', 'Filles', 'Total'],
    ['Effectif', 'Élèves inscrits', r.boys, r.girls, r.total],
    ['Nombre de demi-journées', 'Jours retenus', r.demi, r.demi, r.demi],
    ['Présences possibles', 'Effectif × Demi-journées', r.possG, r.possF, r.possT],
    ['Absences', "Demi-journées d'absence", r.absG, r.absF, r.absT],
    ['Présences effectives', 'Présences possibles − Absences', r.effG, r.effF, r.effT],
    ['Taux de présence (%)', 'Présences effectives ÷ Présences possibles × 100', formatRatePercent(r.pctPresG), formatRatePercent(r.pctPresF), formatRatePercent(r.pctPresT)],
    ["Taux d'absence (%)", 'Absences ÷ Présences possibles × 100', formatRatePercent(r.pctAbsG), formatRatePercent(r.pctAbsF), formatRatePercent(r.pctAbsT)]
  ];
}
