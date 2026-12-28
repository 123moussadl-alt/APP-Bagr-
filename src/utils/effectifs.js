/**
 * Effectifs saisis manuellement pour la Fiche Synthèse / BILAN trimestriel.
 *
 * Ces valeurs sont enregistrées dans public.pai (une ligne par classe /
 * trimestre) avec un repli localStorage si Supabase est indisponible ou si
 * les colonnes n'ont pas encore été appliquées (voir migration 004).
 */

import { isActiveStudent } from './students.js';

const STORAGE_PREFIX = 'educ_ceb_bilan_effectifs_';

const FIELDS = [
  { key: 'debutGarcons', column: 'effectif_debut_garcons' },
  { key: 'debutFilles', column: 'effectif_debut_filles' },
  { key: 'composeGarcons', column: 'compose_garcons' },
  { key: 'composeFilles', column: 'compose_filles' }
];

const COLUMN_BY_KEY = FIELDS.reduce((acc, field) => {
  acc[field.key] = field.column;
  return acc;
}, {});

function toCount(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
}

export function normalizeEffectifs(value, fallback = {}) {
  const result = {};
  FIELDS.forEach(({ key }) => {
    const raw = value && value[key] !== undefined ? value[key] : (value ? value[COLUMN_BY_KEY[key]] : undefined);
    const parsed = toCount(raw);
    result[key] = parsed != null ? parsed : (toCount(fallback[key]) ?? 0);
  });
  return result;
}

export function effectifTotals(effectifs) {
  const values = normalizeEffectifs(effectifs);
  return {
    debutTotal: values.debutGarcons + values.debutFilles,
    composeTotal: values.composeGarcons + values.composeFilles
  };
}

/**
 * Valeurs initiales : effectif de début issu de la liste des élèves et
 * effectif ayant composé déduit des notes du trimestre (modifiable ensuite).
 */
function uniqueStudents(students) {
  const seen = new Set();
  return (Array.isArray(students) ? students : []).filter(s => {
    const id = s?.id;
    if (id == null || id === '') return true;
    const key = String(id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function computeComposedDefaults(students, notes, term) {
  const list = uniqueStudents(students).filter(isActiveStudent);
  const byId = new Map(list.map(s => [String(s.id), s]));
  const composedIds = new Set();
  (notes || []).forEach(note => {
    const noteTerm = note.trimestre != null ? note.trimestre : note.term;
    if (String(noteTerm) !== String(term)) return;
    if (note.note == null || note.note === '') return;
    const sid = note.eleve_id ?? note.student_id;
    if (sid == null || sid === '') return;
    const key = String(sid);
    if (byId.has(key)) composedIds.add(key);
  });
  const composed = Array.from(composedIds).map(id => byId.get(id)).filter(Boolean);
  return {
    composeGarcons: composed.filter(student => student.gender === 'M').length,
    composeFilles: composed.filter(student => student.gender === 'F').length
  };
}

export function computeEffectifDefaults(students, notes, term) {
  const list = uniqueStudents(students);
  const composed = computeComposedDefaults(list, notes, term);
  return {
    // Début d'année: indépendant du roster courant; défaut 0 si aucune valeur sauvegardée.
    debutGarcons: 0,
    debutFilles: 0,
    ...composed
  };
}

function storageKey(classId, term) {
  return `${STORAGE_PREFIX}${classId}_T${term}`;
}

export function readEffectifsBackup(classId, term) {
  try {
    const saved = localStorage.getItem(storageKey(classId, term));
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.warn('Impossible de lire les effectifs sauvegardés localement.', error);
    return null;
  }
}

export function writeEffectifsBackup(classId, term, values) {
  const normalized = normalizeEffectifs(values);
  try {
    localStorage.setItem(storageKey(classId, term), JSON.stringify(normalized));
  } catch (error) {
    console.warn('Impossible de sauvegarder les effectifs localement.', error);
  }
  return normalized;
}

export async function loadEffectifs(supabase, classId, term, fallback = {}) {
  const backup = readEffectifsBackup(classId, term);
  let row = null;
  if (supabase && classId) {
    try {
      const { data, error } = await supabase
        .from('pai')
        .select('effectif_debut_garcons,effectif_debut_filles,compose_garcons,compose_filles')
        .eq('classe_id', classId)
        .eq('trimestre', term)
        .limit(1);
      if (error) throw error;
      row = (data && data[0]) || null;
    } catch (error) {
      console.warn('Lecture Supabase des effectifs impossible; utilisation des valeurs locales.', error);
    }
  }
  return normalizeEffectifs({ ...fallback, ...(row || {}), ...(backup || {}) }, fallback);
}

export async function saveEffectifs(supabase, classId, term, values) {
  const normalized = normalizeEffectifs(values);
  writeEffectifsBackup(classId, term, normalized);
  if (!supabase || !classId) return { saved: false, error: null };

  const payload = {};
  FIELDS.forEach(({ key, column }) => { payload[column] = normalized[key]; });
  try {
    const { data: existing, error: lookupError } = await supabase
      .from('pai')
      .select('classe_id')
      .eq('classe_id', classId)
      .eq('trimestre', term)
      .limit(1);
    if (lookupError) throw lookupError;

    if (existing && existing.length) {
      const { error } = await supabase
        .from('pai')
        .update(payload)
        .eq('classe_id', classId)
        .eq('trimestre', term);
      if (error) throw error;
    } else {
      // Nouvelle ligne PAI : valeurs neutres pour les champs obligatoires
      // existants, puis effectifs saisis. En cas d'échec, le repli local
      // conserve les valeurs jusqu'à la prochaine synchronisation.
      const { error } = await supabase
        .from('pai')
        .insert({
          classe_id: classId,
          trimestre: term,
          decision: 'Poursuivre',
          discipline: '',
          taux_depart: 0,
          taux_trimestre: 0,
          ecart: 0,
          difficultes: '',
          suggestions: '',
          ...payload
        });
      if (error) throw error;
    }
    return { saved: true, error: null };
  } catch (error) {
    console.warn('Sauvegarde Supabase des effectifs impossible; valeurs conservées localement.', error);
    return { saved: false, error };
  }
}
