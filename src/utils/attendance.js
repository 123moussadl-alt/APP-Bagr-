/**
 * Taux de fréquentation du BILAN trimestriel.
 *
 * Cherche le dernier mois arrêté de l'année scolaire active dans les
 * tables d'arrêtés (`arrets_mensuels` / `registre_appel`), puis retombe
 * sur le registre d'appel stocké dans `registre_configs` + `presences`.
 */

import { formatClassName } from './format.js';
import { computeFicheArretMensuel, schoolMonths } from './registre.js';

const MONTH_ALIASES = [
  'janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'
];

function normalizeText(value) {
  return String(value == null ? '' : value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}

function firstValue(row, keys) {
  for (const key of keys) {
    if (row && row[key] != null && row[key] !== '') return row[key];
  }
  return null;
}

function monthInfoFromValue(value, startYear) {
  if (value == null || value === '') return null;
  const months = schoolMonths(startYear);
  const raw = String(value).trim();

  if (/^\d+$/.test(raw)) {
    const numeric = Number(raw);
    if (numeric >= 1 && numeric <= 12) return months.find(m => m.month === numeric - 1) || null;
  }

  const text = normalizeText(value);
  const date = new Date(raw);
  const dateMonth = Number.isNaN(date.getTime()) ? -1 : date.getMonth();
  const aliases = [
    /janv|janvier/, /fevr|fevrier/, /^mars$/, /avril|avr/, /^mai$/, /juin/,
    /juil/, /aout/, /sept/, /oct/, /nov/, /dec/
  ];
  const index = aliases.findIndex(pattern => pattern.test(text));
  if (index >= 0) return months.find(m => m.month === index) || null;
  if (dateMonth >= 0) return months.find(m => m.month === dateMonth) || null;
  return null;
}

function monthFromRow(row, startYear) {
  const value = firstValue(row, [
    'mois', 'month', 'mois_nom', 'month_name', 'nom_mois', 'periode', 'libelle',
    'intitule', 'date_arret', 'date_cloture', 'date', 'closed_at'
  ]);
  const info = monthInfoFromValue(value, startYear);
  if (info) return info;
  const term = Number(firstValue(row, ['trimestre', 'trimester', 'term']));
  if (term === 1) return schoolMonths(startYear).find(m => m.name === 'Décembre');
  if (term === 2) return schoolMonths(startYear).find(m => m.name === 'Mars');
  if (term === 3) return schoolMonths(startYear).find(m => m.name === 'Juin');
  return null;
}

function matchesSchoolYear(row, schoolYear, month) {
  const year = String(schoolYear || '2026-2027');
  const start = parseInt(year.split('-')[0], 10) || 2026;
  const end = start + 1;
  const rawYear = firstValue(row, [
    'annee_scolaire', 'school_year', 'session', 'year', 'annee', 'exercice'
  ]);
  if (rawYear != null) {
    const text = String(rawYear).trim();
    if (/\d{4}\s*[-/]\s*\d{4}/.test(text)) {
      const parts = text.match(/\d{4}/g);
      if (parts && (parts[0] !== String(start) || parts[1] !== String(end))) return false;
    } else {
      const numeric = Number(text);
      if (Number.isFinite(numeric) && numeric !== start && numeric !== end) return false;
    }
  }
  const date = firstValue(row, ['date_arret', 'date_cloture', 'closed_at', 'date']);
  if (date != null) {
    const parsed = new Date(String(date));
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() !== start && parsed.getFullYear() !== end) {
      return false;
    }
  }
  return !!month;
}

function matchesClass(row, classId, className, schoolId) {
  const idFields = ['classe_id', 'class_id', 'classeId', 'classId'];
  const nameFields = ['classe', 'class', 'class_name', 'classe_nom', 'niveau', 'level'];
  const schoolFields = ['school_id', 'ecole_id', 'etablissement_id'];
  const idValue = firstValue(row, idFields);
  if (idValue != null && classId != null && String(idValue) !== String(classId)) return false;
  const nameValue = firstValue(row, nameFields);
  if (nameValue != null && className) {
    const normalized = normalizeText(className);
    const rowName = normalizeText(nameValue);
    if (!normalized.includes(rowName) && !rowName.includes(normalized)) return false;
  }
  const schoolValue = firstValue(row, schoolFields);
  if (schoolValue != null && schoolId != null && String(schoolValue) !== String(schoolId)) return false;
  return true;
}

function rateFromRow(row) {
  const raw = firstValue(row, [
    'taux_presence', 'presence_rate', 'tauxPresence', 'pct_presence',
    'pctPresence', 'pctPresT', 'taux', 'rate'
  ]);
  if (raw != null) {
    const value = Number(String(raw).replace(',', '.').replace('%', '').trim());
    if (Number.isFinite(value)) {
      return value > 0 && value <= 1 ? Math.round(value * 10000) / 100 : Math.round(value * 100) / 100;
    }
  }
  const possible = Number(firstValue(row, ['presences_possibles', 'possT', 'possible']) || 0);
  const effective = Number(firstValue(row, ['presences_effectives', 'effT', 'effective']) || 0);
  if (possible > 0 && Number.isFinite(effective)) {
    return Math.round((effective * 100 / possible) * 100) / 100;
  }
  return null;
}

function isExplicitlyOpen(row) {
  const closed = firstValue(row, ['cloture', 'closed', 'is_closed', 'est_cloture', 'cloturee']);
  if (closed == null) return false;
  const value = String(closed).toLowerCase();
  return ['false', '0', 'non', 'no', 'ouvert', 'open'].includes(value);
}

async function safeRows(supabase, table) {
  try {
    const result = await supabase.from(table).select('*');
    if (!result || result.error || !Array.isArray(result.data)) return [];
    return result.data;
  } catch (error) {
    return [];
  }
}

async function rateFromRegisterConfigs(supabase, { classId, schoolYear, students }) {
  if (!classId) return null;
  try {
    const [presencesResult, configsResult] = await Promise.all([
      supabase.from('presences').select('*').eq('classe_id', classId),
      supabase.from('registre_configs').select('*').eq('classe_id', classId)
    ]);
    if (presencesResult.error || configsResult.error) return null;
    const start = parseInt(String(schoolYear || '2026-2027').split('-')[0], 10) || 2026;
    const months = schoolMonths(start).slice().reverse();
    const configs = configsResult.data || [];
    const presences = presencesResult.data || [];

    for (const month of months) {
      const config = configs.find(row => {
        const info = monthFromRow(row, start);
        return info && info.name === month.name;
      });
      if (!config) continue;
      const days = firstValue(config, ['jours_valides', 'jours_pointes']);
      if (!Array.isArray(days) || !days.length) continue;
      const data = computeFicheArretMensuel(
        students,
        presences,
        { ...month, monthName: month.name },
        days
      );
      const rate = Number(data && data.pctPresT);
      if (Number.isFinite(rate)) return Math.round(rate * 100) / 100;
    }
  } catch (error) {
    return null;
  }
  return null;
}

/**
 * Renvoie le taux de présence (%) du mois le plus récemment arrêté
 * pour la classe et l'année scolaire active.
 */
export async function fetchBilanAttendanceRate(supabase, {
  classId, schoolId, schoolYear, cls, students
} = {}) {
  if (!supabase) return null;
  const className = cls ? formatClassName(cls) : '';
  const [closureRows, registerRows] = await Promise.all([
    safeRows(supabase, 'arrets_mensuels'),
    safeRows(supabase, 'registre_appel')
  ]);

  const start = parseInt(String(schoolYear || '2026-2027').split('-')[0], 10) || 2026;
  const months = schoolMonths(start);
  let best = null;

  [...closureRows, ...registerRows].forEach(row => {
    if (isExplicitlyOpen(row)) return;
    if (!matchesClass(row, classId, className, schoolId)) return;
    const month = monthFromRow(row, start);
    if (!month || !matchesSchoolYear(row, schoolYear, month)) return;
    const rate = rateFromRow(row);
    if (rate == null) return;
    const order = months.findIndex(m => m.name === month.name);
    const date = firstValue(row, ['date_arret', 'date_cloture', 'closed_at', 'date']);
    const timestamp = date ? new Date(String(date)).getTime() : 0;
    if (!best || order > best.order || (order === best.order && timestamp > best.timestamp)) {
      best = { order, rate, timestamp: Number.isFinite(timestamp) ? timestamp : 0 };
    }
  });

  if (best) return best.rate;
  return rateFromRegisterConfigs(supabase, { classId, schoolYear, students });
}
