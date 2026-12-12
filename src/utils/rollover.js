/**
 * Report automatique des élèves vers une nouvelle année scolaire.
 *
 * Lit la Proposition de fin d'année (décisions du conseil, table
 * `fin_annee_decisions` + cache local) :
 * - « Passe » : l'élève rejoint la classe du niveau supérieur (« N »).
 * - « Redouble » : l'élève reste au même niveau (« R »).
 * - CM2 admis au CEPD, Abandon, Transféré, Décédé : pas de réinscription.
 *
 * Aucune donnée de l'année précédente n'est supprimée : seuls le rattachement
 * de classe et le statut de l'élève sont mis à jour.
 */
import {
  baseScolariteYearsForLevel,
  buildNextClassName,
  classDivisionSuffix,
  getStudentDecision,
  loadCouncilDecisions,
  nextClassLevel
} from './fin-annee.js';

function classLevelOf(cls) {
  const raw = String((cls && (cls.level || cls.niveau || cls.name)) || '').toUpperCase();
  return raw.match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/)?.[1] || '';
}

function classDivisionOf(cls) {
  const fromName = classDivisionSuffix(cls && (cls.name || cls.level || '') || '');
  if (fromName) return fromName;
  const division = String((cls && cls.division) || '').trim().toUpperCase();
  return division && division !== 'UNIQUE' ? division : '';
}

function classYearOf(cls) {
  return String((cls && (cls.year || cls.annee_scolaire)) || '').trim();
}

function schoolIdOf(cls) {
  return String((cls && (cls.school_id ?? cls.ecole_id)) || '');
}

function isInactiveDecision(decision) {
  const norm = String(decision || '').toLowerCase();
  return norm.includes('abandon') || norm.includes('transf') || norm.includes('déc') || norm.includes('dece') || norm.includes('exclu');
}

async function ensureYearClass(supabase, { schoolId, level, name, division, year }) {
  const cleanDivision = division || 'Unique';
  const attempts = [
    { name, level, school_id: schoolId, year, division: cleanDivision },
    { name, level, school_id: schoolId, year },
    { name, level, school_id: schoolId },
    { name, school_id: schoolId, year }
  ];
  let lastError = null;
  for (const payload of attempts) {
    const { data, error } = await supabase.from('classes').insert(payload).select('*').single();
    if (!error && data) return { data, error: null };
    lastError = error;
    if (error && !/column|schema cache|does not exist|Could not find/i.test(String(error.message || ''))) break;
  }
  return { data: null, error: lastError };
}

async function updateStudentClass(supabase, id, payload) {
  const attempts = [
    payload,
    (() => { const copy = { ...payload }; delete copy.annees_scolarite; delete copy.scolarite; return copy; })(),
    (() => { const copy = { ...payload }; delete copy.classe_id; delete copy.annees_scolarite; delete copy.scolarite; return copy; })()
  ];
  let lastError = null;
  for (const attempt of attempts) {
    const { error } = await supabase.from('students').update(attempt).eq('id', id);
    if (!error) return null;
    lastError = error;
  }
  return lastError;
}

/**
 * @param {object} supabase
 * @param {object} options
 * @param {string} options.fromYear Année de départ (ex. 2026-2027)
 * @param {string} options.toYear Année d'arrivée (ex. 2027-2028)
 * @param {string} [options.schoolId] Limite le report à une école
 * @param {function} [options.onProgress]
 * @returns {Promise<{promoted:number,repeaters:number,skipped:number,createdClasses:number,errors:string[]}>}
 */
export async function rolloverStudents(supabase, { fromYear, toYear, schoolId = '', onProgress } = {}) {
  const summary = { promoted: 0, repeaters: 0, skipped: 0, createdClasses: 0, errors: [] };
  const from = String(fromYear || '').trim();
  const to = String(toYear || '').trim();
  if (!from || !to) {
    summary.errors.push('Choisissez une année de départ et une année d’arrivée.');
    return summary;
  }
  if (from === to) {
    summary.errors.push('L’année d’arrivée doit être différente de l’année de départ.');
    return summary;
  }

  const [{ data: classes, error: classError }, { data: students, error: studentError }] = await Promise.all([
    supabase.from('classes').select('*'),
    supabase.from('students').select('*')
  ]);
  if (classError) {
    summary.errors.push('Classes : ' + (classError.message || classError));
    return summary;
  }
  if (studentError) {
    summary.errors.push('Élèves : ' + (studentError.message || studentError));
    return summary;
  }

  const allClasses = classes || [];
  const classById = new Map(allClasses.map(cls => [String(cls.id), cls]));
  const targetByKey = new Map();

  const knownTargets = () => allClasses.filter(cls => classYearOf(cls) === to);
  const findTarget = ({ schoolId: sid, level, division }) => {
    const key = `${sid}::${level}::${division || ''}`;
    if (targetByKey.has(key)) return targetByKey.get(key);
    const existing = knownTargets().find(cls =>
      classLevelOf(cls) === level
      && schoolIdOf(cls) === String(sid)
      && classDivisionOf(cls) === (division || '')
    );
    if (existing) targetByKey.set(key, existing);
    return existing || null;
  };

  const resolveTarget = async ({ sourceClass, level, division }) => {
    const sid = schoolIdOf(sourceClass);
    if (!sid) return { data: null, error: new Error('École de la classe introuvable.') };
    const existing = findTarget({ schoolId: sid, level, division });
    if (existing) return { data: existing, error: null };
    const name = level === classLevelOf(sourceClass)
      ? (sourceClass.name || level)
      : (buildNextClassName(sourceClass.name || sourceClass.level || '', level) || (division ? `${level} ${division}` : level));
    const result = await ensureYearClass(supabase, { schoolId: sid, level, name, division, year: to });
    if (result.data) {
      allClasses.push(result.data);
      targetByKey.set(`${sid}::${level}::${division || ''}`, result.data);
      summary.createdClasses += 1;
    }
    return result;
  };

  const sourceClasses = allClasses.filter(cls => {
    if (schoolId && schoolIdOf(cls) !== String(schoolId)) return false;
    const year = classYearOf(cls);
    return !year || year === from;
  });

  let index = 0;
  for (const cls of sourceClasses) {
    const level = classLevelOf(cls);
    if (!level) continue;
    const roster = (students || []).filter(st => String(st.class_id ?? st.classe_id ?? '') === String(cls.id));
    if (!roster.length) continue;

    const decisionState = { decisions: await loadCouncilDecisions(supabase, cls.id, from), flags: {} };
    const base = baseScolariteYearsForLevel(level);

    for (const st of roster) {
      index += 1;
      if (typeof onProgress === 'function') onProgress(index);
      const rawStatus = String(st.statut ?? st.status ?? '').trim().toLowerCase();
      if (rawStatus.includes('archiv') || rawStatus.includes('transf') || rawStatus.includes('abandon') || rawStatus.includes('déc') || rawStatus.includes('dece')) {
        summary.skipped += 1;
        continue;
      }
      const nextLevel = nextClassLevel(level);
      const decision = getStudentDecision(decisionState, { s: st }, nextLevel === '6e' ? '6e' : nextLevel);
      if (isInactiveDecision(decision) || decision === 'Admis au CEPD') {
        summary.skipped += 1;
        continue;
      }
      const currentScolarite = Math.max(Number(st.annees_scolarite ?? st.scolarite ?? st.annee_scolarite ?? 0) || 0, base);
      const isRepeater = String(decision).toLowerCase().includes('redoubl');

      if (!isRepeater && (!nextLevel || nextLevel === '6e')) {
        summary.skipped += 1;
        continue;
      }

      const targetLevel = isRepeater ? level : nextLevel;
      if (!targetLevel) { summary.skipped += 1; continue; }
      const target = await resolveTarget({ sourceClass: cls, level: targetLevel, division: classDivisionOf(cls) });
      if (!target.data) {
        summary.errors.push(`${st.full_name || st.id} : ${target.error?.message || 'classe d’arrivée introuvable'}`);
        continue;
      }
      const payload = {
        class_id: target.data.id,
        classe_id: target.data.id,
        statut: isRepeater ? 'R' : 'N',
        status: isRepeater ? 'Redoublant' : 'Nouveau',
        scolarite: currentScolarite + 1,
        annees_scolarite: currentScolarite + 1
      };
      const error = await updateStudentClass(supabase, st.id, payload);
      if (error) {
        summary.errors.push(`${st.full_name || st.id} : ${error.message || error}`);
        continue;
      }
      if (isRepeater) summary.repeaters += 1;
      else summary.promoted += 1;
    }
  }

  return summary;
}
