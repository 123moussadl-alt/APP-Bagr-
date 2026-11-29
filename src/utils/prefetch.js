/** Préchargement en arrière-plan juste après la connexion. */

import { cacheKeys, refreshCached } from './fastCache.js';
import { profileLiteKey, PROFILE_LITE_WITH_NAME_COLUMNS } from './profileLite.js';

/**
 * Remplit le cache avec les données de base sans bloquer l'affichage.
 * Les erreurs sont ignorées : les vues réessaient via leur loader normal.
 */
async function rows(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export function prefetchCoreWorkspace(supabase, context = {}) {
  if (!supabase) return Promise.resolve([]);
  const { schoolId, classId } = context;
  const tasks = [];

  if (schoolId) {
    tasks.push(refreshCached(
      cacheKeys.classes(schoolId),
      () => rows(supabase.from('classes').select('*').eq('school_id', schoolId))
    ));
  }
  if (classId) {
    tasks.push(refreshCached(
      cacheKeys.students(classId),
      () => rows(supabase.from('students').select('*').eq('class_id', classId).order('full_name'))
    ));
    tasks.push(refreshCached(
      cacheKeys.matieres(classId),
      () => rows(supabase.from('matieres').select('*').eq('class_id', classId).order('created_at'))
    ));
  }
  tasks.push(refreshCached(
    profileLiteKey(schoolId),
    () => {
      let query = supabase.from('profiles').select(PROFILE_LITE_WITH_NAME_COLUMNS);
      if (schoolId) query = query.eq('school_id', schoolId);
      return rows(query);
    }
  ));

  return Promise.allSettled(tasks);
}
