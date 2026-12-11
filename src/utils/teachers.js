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

/**
 * Colonnes du conseil des maîtres : signatures incluses pour la Fiche Synthèse.
 * Ne jamais lister ici une colonne absente du schéma `profiles` : PostgREST
 * rejette alors toute la requête et aucune signature n'est chargée.
 */
export const CONSEIL_PROFILE_COLUMNS = 'id,full_name,nom,prenom,sexe,role,school_id,ecole_id,class_id,classe_id,classe_nom,classe_tenue,classe_niveau,niveau_etude,signature_url';
const CONSEIL_PROFILE_FALLBACK_COLUMNS = 'id,full_name,role,school_id,ecole_id,class_id,classe_id,classe_nom,signature_url';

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

  let links = [];
  try {
    const linksResult = await supabase.from('class_teachers').select('*').eq('class_id', classId);
    if (!linksResult.error) links = linksResult.data || [];
  } catch (error) {
    // La table class_teachers peut ne pas exister : on continue avec les
    // affectations directes `profiles.class_id` / `profiles.classe_id`.
  }

  // Un enseignant (ou le Directeur) peut être affecté directement via
  // `profiles.class_id` / `profiles.classe_id`, sans ligne `class_teachers`.
  const teacherIds = links.map(link => link.teacher_id).filter(Boolean);
  const queries = [];
  if (teacherIds.length) {
    queries.push(supabase.from('profiles').select(TEACHER_PROFILE_COLUMNS).in('id', teacherIds));
  }
  queries.push(supabase.from('profiles').select(TEACHER_PROFILE_COLUMNS)
    .or(`class_id.eq.${classId},classe_id.eq.${classId}`));
  if (!teacherIds.length && (classInfo.school_id || classInfo.ecole_id)) {
    queries.push(supabase.from('profiles').select(TEACHER_PROFILE_COLUMNS)
      .eq('school_id', classInfo.school_id || classInfo.ecole_id));
  }

  const results = await Promise.all(queries);
  const profilesById = new Map();
  results.forEach(result => {
    if (!result.error) {
      (result.data || []).forEach(person => {
        if (person && person.id) profilesById.set(String(person.id), person);
      });
    }
  });
  // Repli défensif si une colonne optionnelle manque dans un ancien schéma.
  if (!profilesById.size && (teacherIds.length || classId)) {
    let fallbackQuery = supabase.from('profiles')
      .select(CONSEIL_PROFILE_FALLBACK_COLUMNS);
    fallbackQuery = teacherIds.length
      ? fallbackQuery.in('id', teacherIds)
      : fallbackQuery.or(`class_id.eq.${classId},classe_id.eq.${classId}`);
    const fallback = await fallbackQuery;
    if (!fallback.error) {
      (fallback.data || []).forEach(person => {
        if (person && person.id) profilesById.set(String(person.id), person);
      });
    }
  }
  const profiles = Array.from(profilesById.values());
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

  // Ajoute les profils directement affectés à la classe mais absents de
  // `class_teachers`, notamment le Directeur qui tient aussi une classe.
  const linkedProfileIds = new Set(data.map(row => String(row.profiles.id)));
  profiles.forEach(person => {
    if (!person || !person.full_name || linkedProfileIds.has(String(person.id))) return;
    const directClass = sameId(person.class_id, classId) || sameId(person.classe_id, classId);
    if (!directClass) return;
    linkedProfileIds.add(String(person.id));
    data.push({ teacher_id: person.id, class_id: classId, profiles: person });
  });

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

  const classLabelOf = row => normalizeConseilClassLabel(formatClassName(row))
    || normalizeConseilClassLabel(row?.name || row?.nom || row?.level);

  // Certaines écoles historiques utilisent `ecole_id` au lieu de `school_id`.
  let classesResult = await supabase.from('classes').select('*').eq('school_id', schoolId);
  if (classesResult.error) classesResult = await supabase.from('classes').select('*').eq('ecole_id', schoolId);
  const classes = classesResult.error ? [] : (classesResult.data || []);

  const labelById = new Map();
  classes.forEach(row => {
    if (row?.id) labelById.set(String(row.id), classLabelOf(row));
  });
  const classIds = Array.from(labelById.keys());

  // Les liens `class_teachers` sont lus avant les profils pour pouvoir
  // récupérer les signatures même si le profil n'a pas d'école renseignée.
  let links = [];
  if (classIds.length) {
    try {
      const linksResult = await supabase.from('class_teachers').select('*').in('class_id', classIds);
      if (!linksResult.error) links = linksResult.data || [];
    } catch (error) {
      // La table class_teachers peut ne pas exister dans certaines installations.
    }
  }
  const teacherIds = Array.from(new Set(links.map(link => link.teacher_id).filter(Boolean)));

  const queries = [
    supabase.from('profiles').select(CONSEIL_PROFILE_COLUMNS)
      .or(`school_id.eq.${schoolId},ecole_id.eq.${schoolId}`)
  ];
  if (classIds.length) {
    queries.push(supabase.from('profiles').select(CONSEIL_PROFILE_COLUMNS)
      .or(`class_id.in.(${classIds.join(',')}),classe_id.in.(${classIds.join(',')})`));
  }
  if (teacherIds.length) {
    queries.push(supabase.from('profiles').select(CONSEIL_PROFILE_COLUMNS).in('id', teacherIds));
  }

  const profilesById = new Map();
  const collect = rows => (rows || []).forEach(person => {
    if (person && person.id) profilesById.set(String(person.id), person);
  });

  const results = await Promise.all(queries);
  results.forEach(result => {
    if (!result.error) collect(result.data);
  });

  // Repli défensif : si une colonne optionnelle manque dans un ancien schéma,
  // la sélection large échoue. On relit alors le minimum utile, signature comprise.
  if (!profilesById.size) {
    const fallback = await supabase.from('profiles')
      .select(CONSEIL_PROFILE_FALLBACK_COLUMNS)
      .or(`school_id.eq.${schoolId},ecole_id.eq.${schoolId}`);
    if (!fallback.error) collect(fallback.data);
    if (teacherIds.length) {
      const fallbackLinks = await supabase.from('profiles')
        .select(CONSEIL_PROFILE_FALLBACK_COLUMNS)
        .in('id', teacherIds);
      if (!fallbackLinks.error) collect(fallbackLinks.data);
    }
  }

  const grouped = new Map();
  const add = (person, label) => {
    if (!person || !label) return;
    const id = String(person.id || person.full_name || '');
    if (!id) return;
    const normalized = normalizeConseilClassLabel(label);
    if (!normalized) return;
    if (!grouped.has(normalized)) grouped.set(normalized, new Map());
    const people = grouped.get(normalized);
    if (!people.has(id)) people.set(id, person);
  };

  const profiles = Array.from(profilesById.values());
  profiles.forEach(person => {
    if (!person || !person.full_name || String(person.full_name).includes('Aperçu')) return;
    const personSchool = text(person.school_id || person.ecole_id);
    const assignedClassId = String(person.class_id || person.classe_id || '');
    const linkedToClass = !!assignedClassId && classIds.includes(assignedClassId);
    const linkedTeacher = teacherIds.some(id => sameId(id, person.id));
    if (personSchool && personSchool !== text(schoolId) && !linkedToClass && !linkedTeacher) return;
    const idLabel = labelById.get(assignedClassId);
    const nameLabel = [
      person.classe_nom, person.classe_tenue, person.classe_niveau, person.niveau_etude
    ].map(normalizeConseilClassLabel).find(Boolean);
    add(person, idLabel || nameLabel);
  });

  links.forEach(link => {
    const person = profiles.find(item => sameId(item.id, link.teacher_id));
    add(person, labelById.get(String(link.class_id || '')) || link.class_label);
  });

  const result = Object.fromEntries(Array.from(grouped, ([label, people]) => [label, Array.from(people.values())]));
  result.__existingClassLabels = Array.from(new Set(labelById.values())).filter(Boolean);
  setCached(key, result);
  return result;
}
