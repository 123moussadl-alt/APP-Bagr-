/**
 * Résolution des titulaires d'une classe sans jointure PostgREST imbriquée.
 *
 * Les relations `class_teachers` -> `profiles` ne sont pas exposées dans le
 * schéma Supabase : on interroge donc les deux tables séparément, puis on
 * associe les profils en JavaScript (teacher_id === profile.id, avec repli sur
 * classe_nom / classe_id).
 */

import { formatClassName } from './format.js';

function text(value) {
  return String(value ?? '').trim();
}

function sameId(left, right) {
  const a = text(left);
  const b = text(right);
  return !!a && a === b;
}

/**
 * Retourne un résultat compatible avec `{ data, error }` : chaque ligne
 * contient `profiles`, le profil résolu (ou `null`).
 */
export async function fetchClassTeacherProfiles(supabase, classId, classInfo = {}) {
  const linksResult = await supabase.from('class_teachers').select('*').eq('class_id', classId);
  if (linksResult.error) return { data: [], error: linksResult.error };

  const links = linksResult.data || [];
  if (!links.length) return { data: [], error: null };

  const profilesResult = await supabase.from('profiles').select('*');
  if (profilesResult.error) return { data: [], error: profilesResult.error };

  const profiles = profilesResult.data || [];
  const className = text(classInfo.name || classInfo.nom || classInfo.class_name);
  const classLabel = text(formatClassName(classInfo));

  const data = links.map(link => {
    const profile = profiles.find(item => sameId(item.id, link.teacher_id))
      || profiles.find(item => sameId(item.classe_id, classId) || sameId(item.class_id, classId))
      || (className && profiles.find(item => [item.classe_nom, item.classe_tenue, item.classe_niveau].some(value => text(value) === className)))
      || (classLabel && profiles.find(item => [item.classe_nom, item.classe_tenue, item.classe_niveau].some(value => text(value).includes(classLabel))))
      || null;
    return profile ? { ...link, profiles: profile } : null;
  }).filter(Boolean);

  return { data, error: null };
}
