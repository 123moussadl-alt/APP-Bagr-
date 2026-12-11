/**
 * Résolution des titulaires d'une classe sans jointure PostgREST imbriquée.
 *
 * Les relations `class_teachers` -> `profiles` ne sont pas exposées dans le
 * schéma Supabase : on interroge donc les deux tables séparément, puis on
 * associe les profils en JavaScript (teacher_id === profile.id, avec repli sur
 * classe_nom / classe_id).
 *
 * Les résultats sont mis en cache par classe / école et invalidés
 * automatiquement par toute mutation (voir fastCache.js).
 */

import { formatClassName } from './format.js';
import { cacheKeys, getCached, setCached } from './fastCache.js';
import { PROFILE_LITE_WITH_NAME_COLUMNS } from './profileLite.js';

/** Colonnes nécessaires aux signataires, sans les champs inutiles. */
export const TEACHER_PROFILE_COLUMNS = `${PROFILE_LITE_WITH_NAME_COLUMNS},signature_url,class_id,classe_id,classe_tenue,classe_niveau,niveau_etude,ecole_id`;

/** Colonnes du conseil des maîtres : signatures incluses pour la Fiche Synthèse. */
export const CONSEIL_PROFILE_COLUMNS = 'id,full_name,nom,prenom,sexe,role,school_id,ecole_id,class_id,classe_id,classe_nom,classe_tenue,classe_niveau,niveau_etude,classe,class_name,signature_url';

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
  const key = cacheKeys.teachers(classId);
  const cached = getCached(key);
  if (cached !== undefined) return { data: cached, error: null };

  const linksResult = await supabase.from('class_teachers').select('*').eq('class_id', classId);
  if (linksResult.error) return { data: [], error: linksResult.error };

  const links = linksResult.data || [];
  if (!links.length) {
    setCached(key, []);
    return { data: [], error: null };
  }

  // Uniquement les profils concernés : plus de scan complet de la table.
  const teacherIds = links.map(link => link.teacher_id).filter(Boolean);
  let query = supabase.from('profiles').select(TEACHER_PROFILE_COLUMNS);
  if (teacherIds.length) query = query.in('id', teacherIds);
  else if (classInfo.school_id || classInfo.ecole_id) {
    query = query.eq('school_id', classInfo.school_id || classInfo.ecole_id);
  }
  const profilesResult = await query;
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

  setCached(key, data);
  return { data, error: null };
}

export async function fetchClassTeacherNames(supabase, classes) {
  const entries = await Promise.all((classes || []).map(async cls => {
    const result = await fetchClassTeacherProfiles(supabase, cls.id, cls);
    if (result.error) throw result.error;
    const assignedResult = await supabase.from('profiles').select(TEACHER_PROFILE_COLUMNS)
      .or(`class_id.eq.${cls.id},classe_id.eq.${cls.id}`);
    if (assignedResult.error) throw assignedResult.error;
    const schoolId = String(cls.school_id || cls.ecole_id || '');
    const profilesById = new Map();
    [...(result.data || []).map(link => link.profiles), ...(assignedResult.data || [])]
      .filter(person => person && person.full_name)
      .filter(person => !schoolId || (!person.school_id && !person.ecole_id) || String(person.school_id || person.ecole_id) === schoolId)
      .forEach(person => profilesById.set(String(person.id || person.full_name), person));
    let profiles = Array.from(profilesById.values());
    const titularId = cls.titulaire_id || cls.teacher_id;
    if (!profiles.length && titularId) {
      const teacherResult = await supabase.from('profiles').select('id,full_name')
        .eq('id', titularId).maybeSingle();
      if (teacherResult.error) throw teacherResult.error;
      if (teacherResult.data) profiles = [teacherResult.data];
    }
    return [String(cls.id), Array.from(new Set(profiles.map(person => String(person.full_name || '').trim()).filter(Boolean)))];
  }));
  return Object.fromEntries(entries);
}

export const CONSEIL_CLASS_LABELS = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];

/** Normalise une classe vers CP1…CM2, quelle que soit la colonne utilisée. */
export function normalizeConseilClassLabel(value) {
  const match = text(value).toUpperCase().match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/);
  return match ? match[1] : '';
}

/**
 * Tous les enseignants de l'école, regroupés par classe, pour « Le conseil des maîtres ».
 * Les profils directeurs sont inclus lorsqu'ils ont une classe attribuée
 * (`classe_nom`, `class_id` / `classe_id`, liaison `class_teachers`).
 */
export async function fetchSchoolConseilByClass(supabase, schoolId) {
  if (!supabase || !schoolId) return {};
  const key = cacheKeys.conseil(schoolId);
  const cached = getCached(key);
  if (cached !== undefined) return cached;

  const [classesResult, profilesResult] = await Promise.all([
    supabase.from('classes').select('*').eq('school_id', schoolId),
    supabase.from('profiles').select(CONSEIL_PROFILE_COLUMNS)
      .or(`school_id.eq.${schoolId},ecole_id.eq.${schoolId}`)
  ]);
  const classes = classesResult.error ? [] : (classesResult.data || []);
  const profiles = profilesResult.error ? [] : (profilesResult.data || []);
  const labelById = new Map();
  const grouped = new Map();
  const classIds = [];

  const classLabel = row => normalizeConseilClassLabel(formatClassName(row))
    || normalizeConseilClassLabel(row?.name || row?.nom || row?.class_name || row?.level);

  classes.forEach(row => {
    const label = classLabel(row);
    if (row?.id) {
      labelById.set(String(row.id), label);
      classIds.push(String(row.id));
    }
  });

  const add = (person, label) => {
    if (!person || !label) return;
    const id = String(person.id || person.full_name || '');
    if (!id) return;
    const key = normalizeConseilClassLabel(label);
    if (!key) return;
    if (!grouped.has(key)) grouped.set(key, new Map());
    const people = grouped.get(key);
    if (!people.has(id)) people.set(id, person);
  };

  profiles.forEach(person => {
    if (!person || !person.full_name || String(person.full_name).includes('Aperçu')) return;
    const personSchool = text(person.school_id || person.ecole_id);
    if (personSchool && personSchool !== text(schoolId)) return;
    const idLabel = labelById.get(String(person.class_id || person.classe_id || ''));
    const nameLabel = [
      person.classe_nom, person.classe_tenue, person.classe_niveau,
      person.niveau_etude, person.classe, person.class_name
    ].map(normalizeConseilClassLabel).find(Boolean);
    add(person, idLabel || nameLabel);
  });

  if (classIds.length) {
    try {
      const linksResult = await supabase.from('class_teachers').select('*').in('class_id', classIds);
      const links = linksResult.error ? [] : (linksResult.data || []);
      links.forEach(link => {
        const person = profiles.find(item => sameId(item.id, link.teacher_id));
        add(person, labelById.get(String(link.class_id || '')) || link.class_label);
      });
    } catch (error) {
      // La table class_teachers peut ne pas exister dans certaines installations.
    }
  }

  const result = Object.fromEntries(Array.from(grouped, ([label, people]) => [label, Array.from(people.values())]));
  result.__existingClassLabels = Array.from(new Set(labelById.values())).filter(Boolean);
  setCached(key, result);
  return result;
}
