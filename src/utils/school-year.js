export const DEFAULT_ACTIVE_SCHOOL_YEAR = '2026-2027';

/** Année scolaire automatique selon le calendrier Burkina Faso (15 sept. → 14 sept.). */
export function getCurrentSchoolYear(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  if (month > 9 || (month === 9 && day >= 15)) return `${year}-${year + 1}`;
  return `${year - 1}-${year}`;
}

/** Année scolaire précédente : « 2026-2027 » -> « 2025-2026 ». */
export function previousSchoolYear(value) {
  const year = normalizeSchoolYear(value) || getCurrentSchoolYear();
  const start = parseInt(year.slice(0, 4), 10);
  return `${start - 1}-${start}`;
}

export const SCHOOL_YEAR_LOCK_STORAGE_KEY = 'educ_ceb_school_year_locks';

export async function fetchActiveSchoolYear(supabase) {
  // Calendrier Burkina Faso : l'année scolaire est toujours automatique
  // (1er octobre → 30 septembre). Aucun réglage manuel ne peut la contredire.
  return getCurrentSchoolYear();
}

/** Normalise une année « 2026-2027 ». Renvoie '' si le format est invalide. */
export function normalizeSchoolYear(value) {
  const raw = String(value || '').trim();
  return /^\d{4}-\d{4}$/.test(raw) ? raw : '';
}

/** Année scolaire suivante : « 2026-2027 » -> « 2027-2028 ». */
export function nextSchoolYear(value) {
  const year = normalizeSchoolYear(value);
  if (!year) return '';
  const start = parseInt(year.slice(0, 4), 10);
  return `${start + 1}-${start + 2}`;
}

/**
 * Liste d'années proposées : à partir de 2026-2027 jusqu'à deux ans après
 * l'année active, plus les années déjà verrouillées. Les années antérieures à
 * 2026-2027 ne sont plus proposées, les doublons sont retirés.
 */
export function schoolYearChoices(activeYear, extraYears = []) {
  const MIN_YEAR = 2026;
  const active = normalizeSchoolYear(activeYear) || DEFAULT_ACTIVE_SCHOOL_YEAR;
  const start = Math.max(MIN_YEAR, parseInt(active.slice(0, 4), 10) || MIN_YEAR);
  const years = [];
  for (let y = MIN_YEAR; y <= start + 2; y += 1) years.push(`${y}-${y + 1}`);
  [active, ...(extraYears || [])].forEach(year => {
    const clean = normalizeSchoolYear(year);
    const startYear = parseInt(clean.slice(0, 4), 10);
    if (clean && startYear >= MIN_YEAR && !years.includes(clean)) years.push(clean);
  });
  return years.sort();
}

/** Lecture locale des verrous : { '2026-2027': true }. */
export function readSchoolYearLocks() {
  try {
    const raw = localStorage.getItem(SCHOOL_YEAR_LOCK_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const out = {};
    if (parsed && typeof parsed === 'object') {
      Object.keys(parsed).forEach(year => {
        if (normalizeSchoolYear(year) && parsed[year]) out[year] = true;
      });
    }
    return out;
  } catch {
    return {};
  }
}

export function writeSchoolYearLocks(locks) {
  try {
    localStorage.setItem(SCHOOL_YEAR_LOCK_STORAGE_KEY, JSON.stringify(locks || {}));
  } catch (error) {
    console.warn('Enregistrement local des verrous d’année impossible.', error);
  }
}

/** Vrai si l'année est verrouillée (lecture seule). */
export function isSchoolYearLocked(year) {
  const clean = normalizeSchoolYear(year);
  if (!clean) return false;
  return readSchoolYearLocks()[clean] === true;
}

/**
 * Charge les verrous : cache local + table `annees_scolaires` (colonne
 * `is_locked`). Si la colonne n'existe pas encore, le cache local suffit et
 * l'application continue sans erreur bloquante.
 */
export async function loadSchoolYearLocks(supabase) {
  const local = readSchoolYearLocks();
  if (!supabase) return local;
  try {
    const { data, error } = await supabase.from('annees_scolaires').select('year,is_locked');
    if (error) throw error;
    const merged = { ...local };
    (data || []).forEach(row => {
      const year = normalizeSchoolYear(row?.year);
      if (!year) return;
      if (row.is_locked) merged[year] = true;
      else delete merged[year];
    });
    writeSchoolYearLocks(merged);
    return merged;
  } catch (error) {
    console.warn('Table annees_scolaires indisponible pour les verrous ; cache local utilisé.', error?.message || error);
    return local;
  }
}

/** Verrouille ou déverrouille une année (local + Supabase si possible). */
export async function setSchoolYearLock(supabase, year, locked) {
  const clean = normalizeSchoolYear(year);
  if (!clean) return { year: '', locked: false, remote: false };
  const locks = readSchoolYearLocks();
  if (locked) locks[clean] = true;
  else delete locks[clean];
  writeSchoolYearLocks(locks);

  let remote = false;
  if (supabase) {
    try {
      const { error } = await supabase
        .from('annees_scolaires')
        .upsert({ year: clean, is_locked: !!locked }, { onConflict: 'year' });
      if (error) throw error;
      remote = true;
    } catch (error) {
      console.warn('Verrou enregistré localement : colonne is_locked indisponible.', error?.message || error);
    }
  }
  return { year: clean, locked: !!locked, remote };
}
