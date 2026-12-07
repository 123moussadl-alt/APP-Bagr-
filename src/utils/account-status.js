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

function profilePhoneValues(profile) {
  return [profile && profile.whatsapp_phone, profile && profile.whatsapp, profile && profile.telephone]
    .map(normalizePhone)
    .filter(Boolean);
}

/**
 * Recherche un compte existant partageant l'identifiant (insensible à la casse)
 * ou le même numéro WhatsApp/téléphone (comparaison sur les chiffres).
 * Renvoie { duplicate, match, reason } sans jamais lever d'exception.
 */
export async function findDuplicateAccount(supabase, { identifiant, whatsapp, matricule, excludeId } = {}) {
  const cleanId = String(identifiant == null ? '' : identifiant).trim();
  const idNorm = normalizeIdentifier(cleanId);
  const phoneNorm = normalizePhone(whatsapp);
  const matriculeNorm = normalizeIdentifier(matricule);
  if (!supabase || (!idNorm && !phoneNorm && !matriculeNorm)) return { duplicate: false, match: null, reason: '' };

  const columns = 'id,identifiant,full_name,matricule,whatsapp_phone,whatsapp,telephone';
  const candidates = new Map();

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
    } catch (_) {
      /* RPC non déployée : repli sur les requêtes table ci-dessous. */
    }
  }

  // 1) Identifiant : requête ciblée insensible à la casse (ilike).
  if (idNorm) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(columns)
        .ilike('identifiant', cleanId)
        .limit(25);
      if (!error && Array.isArray(data)) {
        data.forEach(row => candidates.set(String(row.id), row));
      }
    } catch (_) {
      /* le repli ci-dessous prend le relais. */
    }
  }

  // 2) Téléphone et matricule : comparaison normalisée côté client.
  if (phoneNorm || matriculeNorm) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(columns)
        .limit(5000);
      if (!error && Array.isArray(data)) {
        data.forEach(row => candidates.set(String(row.id), row));
      }
    } catch (_) {
      /* lecture impossible : on ne bloque pas une création pour autant. */
    }
  }

  const match = Array.from(candidates.values()).find(row => {
    if (excludeId && String(row.id) === String(excludeId)) return false;
    if (idNorm && normalizeIdentifier(row.identifiant) === idNorm) return true;
    if (matriculeNorm && normalizeIdentifier(row.matricule) === matriculeNorm) return true;
    if (phoneNorm && profilePhoneValues(row).includes(phoneNorm)) return true;
    return false;
  });

  if (!match) return { duplicate: false, match: null, reason: '' };
  const reason = idNorm && normalizeIdentifier(match.identifiant) === idNorm
    ? 'identifiant'
    : (matriculeNorm && normalizeIdentifier(match.matricule) === matriculeNorm ? 'matricule' : 'telephone');
  return { duplicate: true, match, reason };
}

/**
 * Marque un profil actif/inactif. Trois niveaux de repli :
 * 1. RPC `set_account_active` (migration 008, sécurité definer) ;
 * 2. mise à jour directe des colonnes disponibles ;
 * 3. marqueur localStorage (aucune perte de données).
 */
export async function setProfileAccountActive(supabase, profileId, active) {
  const id = profileId ? String(profileId) : '';
  if (!id) return { ok: false, via: 'none' };
  const nextActive = active !== false;

  if (supabase) {
    try {
      if (typeof supabase.rpc === 'function') {
        const { data, error } = await supabase.rpc('set_account_active', {
          p_profile_id: id,
          p_active: nextActive
        });
        if (!error && data !== false) {
          markLocalAccountDeactivated(id, !nextActive);
          return { ok: true, via: 'rpc' };
        }
      }
    } catch (_) {
      /* RPC absente (migration non déployée) : repli ci-dessous. */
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
        { est_actif: false }
      ];

    for (const payload of payloads) {
      try {
        const { error } = await supabase.from('profiles').update(payload).eq('id', id);
        if (!error) {
          markLocalAccountDeactivated(id, !nextActive);
          return { ok: true, via: 'table' };
        }
      } catch (_) {
        /* colonne absente ou droits insuffisants : essai suivant. */
      }
    }
  }

  markLocalAccountDeactivated(id, !nextActive);
  return { ok: true, via: 'local' };
}

/** Retire uniquement le lien d'affectation. Jamais d'élèves/notes/classes. */
export async function releaseClassAssignments(supabase, profileId) {
  const id = profileId ? String(profileId) : '';
  if (!supabase || !id) return { ok: false, via: 'none' };
  try {
    const { error } = await supabase.from('class_teachers').delete().eq('teacher_id', id);
    if (error) throw error;
    return { ok: true };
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
  const released = releaseClass ? await releaseClassAssignments(supabase, profileId) : { ok: true };
  return { status, released };
}

export async function reactivateAccount(supabase, profileId, { restoreClass = true } = {}) {
  const status = await setProfileAccountActive(supabase, profileId, true);
  const restored = restoreClass ? await restoreClassAssignment(supabase, profileId) : { ok: true };
  return { status, restored };
}
