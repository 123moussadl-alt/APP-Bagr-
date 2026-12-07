/**
 * Statut des comptes : prévention des doublons, désactivation sûre et
 * réactivation. Aucune donnée pédagogique (élèves, notes, classes) n'est
 * jamais supprimée ici : seule l'affectation `class_teachers` est libérée.
 */

export const DEACTIVATED_STORAGE_KEY = 'educ_ceb_deactivated_accounts';

export const DEACTIVATION_MESSAGE =
  "Ce compte a été désactivé suite à une affectation. Contactez votre Directeur ou l'Administrateur pour le réactiver.";

export const DUPLICATE_ACCOUNT_MESSAGE =
  "Ce nom d'utilisateur ou identifiant est déjà utilisé par un compte existant. Vous ne pouvez pas créer un second compte : utilisez « Mot de passe oublié » pour réinitialiser votre accès.";

export const DUPLICATE_CHECK_UNAVAILABLE_MESSAGE =
  "La vérification des comptes existants est indisponible. L'inscription est bloquée pour éviter la création d'un doublon. Réessayez plus tard ou contactez l'administrateur.";

function safeReadDeactivatedIds() {
  try {
    const raw = localStorage.getItem(DEACTIVATED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (_) {
    return [];
  }
}

function safeWriteDeactivatedIds(ids) {
  try {
    localStorage.setItem(DEACTIVATED_STORAGE_KEY, JSON.stringify([...new Set(ids.map(String))]));
  } catch (_) {
    /* stockage local indisponible : le statut base reste prioritaire. */
  }
}

export function isLocalAccountDeactivated(profileId) {
  if (!profileId) return false;
  return safeReadDeactivatedIds().includes(String(profileId));
}

export function markLocalAccountDeactivated(profileId, deactivated = true) {
  if (!profileId) return;
  const id = String(profileId);
  const ids = safeReadDeactivatedIds().filter(value => value !== id);
  if (deactivated) ids.push(id);
  safeWriteDeactivatedIds(ids);
}

/** Un compte « en attente » n'est pas un compte désactivé. */
export function isAccountDeactivated(profile) {
  if (!profile) return false;
  const statut = String(profile.statut || '').trim().toLowerCase();
  const statutIsInactive = ['inactif', 'désactivé', 'desactive', 'deactivated'].includes(statut);
  if (statutIsInactive) return true;
  if (profile.is_active === false) return true;
  // Statut base prioritaire dès que les colonnes existent : un marqueur local
  // obsolète ne doit jamais bloquer un compte réactivé par le Directeur.
  const hasDbStatus = Object.prototype.hasOwnProperty.call(profile, 'statut') ||
    Object.prototype.hasOwnProperty.call(profile, 'is_active');
  if (hasDbStatus) return false;
  // `est_actif: true` prouve une réactivation : un marqueur local obsolète ne
  // doit pas rebloquer le compte sur un autre navigateur.
  if (profile.est_actif === true) return false;
  return isLocalAccountDeactivated(profile.id);
}

export function normalizeIdentifier(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

export function normalizePhone(value) {
  return String(value == null ? '' : value).replace(/[^\d]/g, '');
}

/**
 * Recherche un compte existant partageant l'identifiant (insensible à la casse)
 * ou le même numéro WhatsApp/téléphone (comparaison sur les chiffres).
 * Renvoie { duplicate, match, reason } ou lève une erreur si le contrôle
 * autoritatif est indisponible afin que l'inscription puisse échouer fermée.
 */
export async function findDuplicateAccount(supabase, { identifiant, whatsapp, matricule, excludeId } = {}) {
  const cleanId = String(identifiant == null ? '' : identifiant).trim();
  const idNorm = normalizeIdentifier(cleanId);
  const phoneNorm = normalizePhone(whatsapp);
  const matriculeNorm = normalizeIdentifier(matricule);
  if (!supabase || (!idNorm && !phoneNorm && !matriculeNorm)) {
    throw new Error(DUPLICATE_CHECK_UNAVAILABLE_MESSAGE);
  }

  const columns = 'id,identifiant,full_name,matricule,whatsapp_phone,whatsapp,telephone';
  let identifierQueryError = null;

  // Keep the explicit case-insensitive profile check. Escape LIKE metacharacters
  // so an identifier containing "%" or "_" is still compared literally.
  if (idNorm) {
    const ilikePattern = cleanId.replace(/[\\%_]/g, '\\$&');
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(columns)
        .ilike('identifiant', ilikePattern)
        .limit(25);
      if (error) identifierQueryError = error;
      else if (Array.isArray(data)) {
        const match = data.find(row =>
          (!excludeId || String(row.id) !== String(excludeId)) &&
          normalizeIdentifier(row.identifiant) === idNorm
        );
        if (match) return { duplicate: true, match, reason: 'identifiant' };
      }
    } catch (error) {
      identifierQueryError = error;
    }
  }

  // 0) RPC publique (migration 008) : indispensable avant l'inscription, car
  // un visiteur non connecté ne peut pas lire `profiles` (RLS).
  if (typeof supabase.rpc === 'function') {
    try {
      const { data, error } = await supabase.rpc('account_exists', {
        p_identifiant: cleanId || null,
        p_whatsapp: String(whatsapp == null ? '' : whatsapp).trim() || null,
        p_matricule: String(matricule == null ? '' : matricule).trim() || null
      });
      if (!error && typeof data === 'boolean') {
        return data
          ? { duplicate: true, match: null, reason: 'rpc' }
          : { duplicate: false, match: null, reason: '' };
      }
    } catch (error) {
      console.warn('Vérification RPC des doublons indisponible :', error);
    }
  }

  const cause = identifierQueryError && identifierQueryError.message
    ? ` ${identifierQueryError.message}`
    : '';
  throw new Error(`${DUPLICATE_CHECK_UNAVAILABLE_MESSAGE}${cause}`);
}

/**
 * Enregistre le statut dans Supabase. Le marqueur local n'est utilisé qu'en
 * mode démonstration ; une panne de base ne peut pas simuler une désactivation.
 */
export async function setProfileAccountActive(supabase, profileId, active) {
  const id = profileId ? String(profileId) : '';
  if (!id) throw new Error('Impossible d’identifier le compte à modifier.');
  const nextActive = active !== false;

  if (!supabase) {
    markLocalAccountDeactivated(id, !nextActive);
    return { ok: true, via: 'local' };
  }

  let lastError = null;
  try {
    if (typeof supabase.rpc === 'function') {
      const { data, error } = await supabase.rpc('set_account_active', {
        p_profile_id: id,
        p_active: nextActive
      });
      if (!error && data === true) {
        markLocalAccountDeactivated(id, !nextActive);
        return { ok: true, via: 'rpc' };
      }
      lastError = error || new Error('La base n’a pas confirmé le changement de statut.');
    }
  } catch (error) {
    lastError = error;
  }

  const payloads = nextActive
    ? [
      { est_actif: true, is_active: true, statut: null },
      { est_actif: true, statut: null },
      { est_actif: true }
    ]
    : [
      { est_actif: false, is_active: false, statut: 'inactif' },
      { est_actif: false, statut: 'inactif' },
      { is_active: false, statut: 'inactif' },
      { est_actif: false, is_active: false },
      { is_active: false },
      { statut: 'inactif' }
    ];

  for (const payload of payloads) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update(payload)
        .eq('id', id)
        .select('id')
        .maybeSingle();
      if (!error && data && String(data.id) === id) {
        markLocalAccountDeactivated(id, !nextActive);
        return { ok: true, via: 'table' };
      }
      lastError = error || new Error('La base n’a pas confirmé le changement de statut.');
    } catch (error) {
      lastError = error;
    }
  }

  const detail = lastError && lastError.message ? ` ${lastError.message}` : '';
  throw new Error(`Le statut du compte n’a pas pu être enregistré dans Supabase.${detail}`);
}

/** Retire uniquement le lien d'affectation. Jamais d'élèves/notes/classes. */
export async function releaseClassAssignments(supabase, profileId) {
  const id = profileId ? String(profileId) : '';
  if (!supabase || !id) return { ok: false, via: 'none' };
  try {
    const { data: before, error: readError } = await supabase
      .from('class_teachers')
      .select('teacher_id')
      .eq('teacher_id', id);
    if (readError) throw readError;
    if (!Array.isArray(before)) throw new Error('Impossible de vérifier les affectations de classe.');
    if (!before.length) return { ok: true, removed: 0 };

    const { error: deleteError } = await supabase
      .from('class_teachers')
      .delete()
      .eq('teacher_id', id);
    if (deleteError) throw deleteError;

    const { data: remaining, error: verifyError } = await supabase
      .from('class_teachers')
      .select('teacher_id')
      .eq('teacher_id', id);
    if (verifyError) throw verifyError;
    if (!Array.isArray(remaining) || remaining.length) {
      throw new Error('La base n’a pas confirmé la libération de toutes les affectations de classe.');
    }
    return { ok: true, removed: before.length };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Rattache de nouveau la classe déjà enregistrée sur le profil, si elle existe. */
export async function restoreClassAssignment(supabase, profileId) {
  const id = profileId ? String(profileId) : '';
  if (!supabase || !id) return { ok: false, via: 'none' };
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,class_id,classe_id')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) return { ok: false, error };
    const classId = data.class_id || data.classe_id;
    if (!classId) return { ok: true, skipped: true };
    const { error: linkError } = await supabase
      .from('class_teachers')
      .upsert({ class_id: classId, teacher_id: id }, { onConflict: 'class_id,teacher_id', ignoreDuplicates: true });
    if (linkError) throw linkError;
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export async function deactivateAccount(supabase, profileId, { releaseClass = true } = {}) {
  const status = await setProfileAccountActive(supabase, profileId, false);
  if (!status.ok) throw new Error('La désactivation du compte n’a pas été confirmée.');
  const released = releaseClass ? await releaseClassAssignments(supabase, profileId) : { ok: true };
  return { status, released };
}

export async function reactivateAccount(supabase, profileId, { restoreClass = true } = {}) {
  const status = await setProfileAccountActive(supabase, profileId, true);
  const restored = restoreClass ? await restoreClassAssignment(supabase, profileId) : { ok: true };
  return { status, restored };
}
