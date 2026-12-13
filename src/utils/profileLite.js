/**
 * Requêtes `profiles` légères : jamais de base64 signature_url lors d'un
 * simple changement d'onglet. Les signatures sont chargées uniquement
 * lors de l'ouverture d'un document imprimable, via `loadProfileSignature`.
 */

import { cacheKey, getCached, setCached, cacheKeys } from './fastCache.js';

/** Colonnes demandées pour les chargements de routine. */
export const PROFILE_LITE_COLUMNS = 'id,nom,prenom,sexe,matricule,emploi,fonction,role,school_id,classe_nom,telephone';

/** Ajoute full_name pour les vues qui affichent le nom complet. */
export const PROFILE_LITE_WITH_NAME_COLUMNS = `${PROFILE_LITE_COLUMNS},full_name`;

/** Colonnes utilisées par les annuaires du personnel. */
export const PROFILE_DIRECTORY_COLUMNS = `${PROFILE_LITE_WITH_NAME_COLUMNS},gender,ecole_id,ecole_nom,whatsapp,whatsapp_phone,date_naissance,niveau_etude,date_prise_service_ceb,lieu_travail,class_id,classe_id,classe_tenue,classe_niveau,structure,division_classe,est_actif`;

/**
 * L'Administrateur principal n'est jamais un agent de la CEB, d'une province
 * ni d'une école : il doit donc rester hors de tous les annuaires du personnel.
 */
export function isMainAdmin(profile) {
  if (!profile) return false;
  const role = String(profile.role || '').trim().toLowerCase();
  if (role === 'admin' || role === 'super_admin') return true;
  const flag = profile.is_admin;
  return flag === true || flag === 1 || flag === 'true' || flag === '1' || flag === 'oui';
}

/**
 * Annuaire du personnel : charge les colonnes riches, puis dégrade
 * automatiquement si une colonne manque en base (jamais d'erreur SQL
 * « column profiles.xxx does not exist » remontée à l'écran).
 * L'Administrateur principal est toujours exclu.
 */
export async function loadDirectoryProfiles(supabase, orderBy = 'full_name') {
  const attempts = [PROFILE_DIRECTORY_COLUMNS, PROFILE_LITE_WITH_NAME_COLUMNS, '*'];
  let lastError = null;
  for (const columns of attempts) {
    const { data, error } = await supabase.from('profiles').select(columns).order(orderBy);
    if (!error) return { data: (data || []).filter(profile => !isMainAdmin(profile)), error: null };
    lastError = error;
  }
  return { data: [], error: lastError };
}

/** Emploi / corps / poste lu sans jamais supposer une colonne précise. */
export function profilePostLabel(profile) {
  if (!profile) return '';
  const value = profile.poste || profile.post || profile.emploi || profile.fonction || profile.grade || profile.role || '';
  return String(value).trim();
}

export function profileLiteKey(schoolId) {
  return cacheKeys.profilesLite(schoolId);
}

export function profileDisplayName(profile) {
  if (!profile) return '';
  if (profile.full_name) return profile.full_name;
  return [profile.nom, profile.prenom].filter(Boolean).join(' ').trim();
}

/**
 * Profils légers mis en cache pour une école. Aucune signature base64.
 * Les vues appellent cette fonction au lieu de `profiles.select('*')`.
 */
export async function loadLiteProfiles(supabase, schoolId) {
  const key = profileLiteKey(schoolId);
  const cached = getCached(key);
  if (cached !== undefined) return cached;

  let query = supabase.from('profiles').select(PROFILE_LITE_WITH_NAME_COLUMNS);
  if (schoolId) query = query.eq('school_id', schoolId);
  const { data, error } = await query;
  if (error) throw error;
  const rows = data || [];
  setCached(key, rows);
  return rows;
}

/** Chargement paresseux et mis en cache de la signature d'un profil. */
export async function loadProfileSignature(supabase, profileId) {
  if (!profileId) return '';
  const key = cacheKey('profiles_signature', { id: profileId });
  const cached = getCached(key);
  if (cached !== undefined) return cached || '';
  if (!supabase) return '';
  const { data, error } = await supabase
    .from('profiles')
    .select('id,full_name,signature_url')
    .eq('id', profileId)
    .maybeSingle();
  if (error || !data) return '';
  const url = data.signature_url || '';
  setCached(key, url);
  return url;
}

/** Préfère la signature déjà présente dans le state, sinon la charge. */
export async function signatureForProfile(supabase, profile, profileId) {
  const direct = profile && (profile.signature_url || profile.signature || profile.signature_data);
  if (direct) return direct;
  return loadProfileSignature(supabase, profileId || (profile && profile.id));
}
