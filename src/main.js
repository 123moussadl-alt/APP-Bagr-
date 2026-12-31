/**
 * EDUC CEB — Point d'entrée principal
 */

import { supabase, isDemoMode, ADMIN_MASTER_EMAIL, switchProvince } from './supabaseClient.js';
import { DEFAULT_PROVINCE_ID, resolveInitialCeb, isValidCeb, getProvince, getActiveProvince, getActiveProvinceId } from './config/nakambeRegistry.js';
import { setActiveCeb, getActiveCeb, applyCebIdentity, applyNakambeIdentity } from './utils/provinceSelector.js';
import { setupOnlineSync, syncPendingChanges } from './db.js';
import { resolveSafeView } from './utils/viewGuard.js';
import { toInternalEmail } from './supabaseClient.js';
import { defaultSubjects, esc, formatClassName } from './utils/format.js';
import { getAgentFunction, getEmploymentOptions, getRoleFunction, normalizeEmployment } from './utils/agents.js';
import { DEFAULT_SCHOOL_NAMES, mergeSchoolChoices, resolveOfficialSchoolName, schoolNameKey, resolveSchoolLabel, isSchoolUuidLike, generateUniqueSchoolCode } from './utils/schools.js';
import { DEFAULT_ACTIVE_SCHOOL_YEAR, fetchActiveSchoolYear, getCurrentSchoolYear, previousSchoolYear } from './utils/school-year.js';
import { rolloverStudents } from './utils/rollover.js';
import { compressSignatureCanvas, isSignatureDataUrl, OFFICIAL_BLUE, signatureImageHTML, signatureStorageKey, signatureUrlForProfile } from './utils/signature.js';
import { defaultStampConfig, loadStampConfig, saveStampConfig, STAMP_COLORS, stampHTML, stampSVG } from './utils/stamp.js';
import {
  buildBackupPack,
  workbookToBlob,
  shareOrDownload,
  lastBackupDate,
  rememberBackupDate
} from './utils/backup.js';
import { instrumentSupabaseCache, clearCacheByPrefix } from './utils/fastCache.js';
import { prefetchCoreWorkspace } from './utils/prefetch.js';
import { initAppNavigation, enhanceRoleShell } from './utils/navigation.js';
import { initAgentWidget } from './agent/ui.js';
import { initPwaInstall } from './utils/pwaInstall.js';
import { mountWelcomeHero } from './utils/welcome.js';
import { mountHolidayBanner } from './utils/holidayBanner.js';
import {
  DEACTIVATION_MESSAGE,
  DUPLICATE_ACCOUNT_MESSAGE,
  deactivateAccount,
  findDuplicateAccount,
  isAccountDeactivated,
  markLocalAccountDeactivated,
  normalizePhone
} from './utils/account-status.js';

initPwaInstall();

const viewModules = {
  login: () => import('./views/login.js'),
  'admin-login': () => import('./views/login.js'),
  landing: () => import('./views/landing.js'),
  forgot: () => import('./views/login.js'),
  register: () => import('./views/register.js'),
  dashboard: () => import('./views/dashboard.js'),
  titulaire: () => import('./views/titulaire.js'),
  directeur: () => import('./views/directeur.js'),
  encadreur: () => import('./views/encadreur.js'),
  'chef-ceb': () => import('./views/chef-ceb.js'),
  'chef-personnel': () => import('./views/chef-personnel.js'),
  statisticien: () => import('./views/statisticien.js'),
  'responsable-examens': () => import('./views/responsable-examens.js'),
  'admin-principal': () => import('./admin.js'),
  'agent-bureau-ceb': () => import('./views/agent-bureau-ceb.js')
};

/**
 * Certaines erreurs signifient simplement que le navigateur garde l'ancien
 * `index.html` et demande un chunk dont le hash a changé après un déploiement.
 * `window.location.reload()` récupère alors la nouvelle version.
 */
const STALE_CHUNK_RELOAD_KEY = 'educceb_stale_chunk_reload_at';
const STALE_CHUNK_RELOAD_WINDOW_MS = 60000;

function isStaleAssetError(error) {
  const message = String((error && (error.message || error)) || '');
  return /failed to fetch dynamically imported module/i.test(message)
    || /error loading dynamically imported module/i.test(message)
    || /importing a module script failed/i.test(message);
}

function clearStaleAssetReloadFlag() {
  try { sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY); } catch (error) { /* stockage indisponible */ }
}

/** Recharge une seule fois (garde sessionStorage) pour éviter toute boucle. */
function reloadOnceForStaleAssets(error) {
  if (!isStaleAssetError(error)) return false;
  try {
    const last = Number(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY) || 0);
    if (last && (Date.now() - last) < STALE_CHUNK_RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, String(Date.now()));
  } catch (storageError) { /* mode privé : on recharge quand même */ }
  try { clearCacheByPrefix(''); } catch (cacheError) { /* cache non disponible */ }
  window.location.reload();
  return true;
}

const state = {
  user: null,
  profile: null,
  authenticatedAppRole: null,
  activeSchoolYear: DEFAULT_ACTIVE_SCHOOL_YEAR,
  view: 'login',
  schools: [],
  classes: [],
  ecole: null,
  classe: null,
  students: [],
  grades: [],
  examBlancs: [],
  forgotPrefill: ''
};

const appRoot = document.getElementById('app');
const toastEl = document.getElementById('toast');

// ---------------------------------------------------------------------------
// Mode démonstration : stockage local des comptes et de la session
// ---------------------------------------------------------------------------
const DEMO_ACCOUNTS_KEY = 'educ_ceb_accounts';
const DEMO_SESSION_KEY = 'educ_ceb_session';

function demoGetAccounts() {
  try {
    const raw = localStorage.getItem(DEMO_ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function demoSaveAccounts(list) {
  localStorage.setItem(DEMO_ACCOUNTS_KEY, JSON.stringify(list));
}

function demoSetSession(userId) {
  localStorage.setItem(DEMO_SESSION_KEY, userId);
}

function demoClearSession() {
  localStorage.removeItem(DEMO_SESSION_KEY);
}

function demoGetSessionUserId() {
  return localStorage.getItem(DEMO_SESSION_KEY);
}

function applyDemoUser(account) {
  const role = 'titulaire';
  state.user = { id: account.id, email: account.email };
  state.authenticatedRole = role;
  state.profile = {
    id: account.id,
    identifiant: account.identifiant,
    full_name: account.fullName,
    nom: account.nom || null,
    prenom: account.prenom || null,
    gender: account.sexe || account.gender || null,
    sexe: account.sexe || account.gender || null,
    matricule: account.matricule || null,
    date_naissance: account.date_naissance || null,
    niveau_etude: account.niveau_etude || null,
    date_prise_service_ceb: account.date_prise_service_ceb || null,
    classe_tenue: account.classeTenue || null,
    classe_niveau: account.classeNiveau || null,
    classe_id: account.classId || null,
    emploi: normalizeEmployment(account.emploi || account.fonction, role) || null,
    fonction: getRoleFunction(role) || null,
    ecole_id: account.schoolId || null,
    ecole_nom: account.schoolName || account.schoolId || null,
    school_id: account.schoolId || null,
    class_id: account.classId || null,
    ecole_id: account.schoolId || null,
    ecole_nom: account.schoolName || null,
    classe_id: account.classId || null,
    ecoles_encadrees: account.ecolesEncadrees || account.followedSchools || [],
    structure: account.structure || (account.schoolName || ''),
    whatsapp_phone: account.whatsapp || account.whatsappPhone,
    whatsapp: account.whatsapp || account.whatsappPhone,
    statut: account.statut || null,
    is_active: account.is_active,
    role,
    school_id: account.schoolId,
    followed_schools: account.ecolesEncadrees || account.followedSchools || []
  };
  state.ecole = account.schoolId ? { id: account.schoolId, name: account.schoolName || account.schoolId } : null;
  state.classe = account.classRecord || null;
  routeToDashboard();
}

let authSubscription = null;

async function handleAuthStateChange(event, session) {
  // Événement initial sans session : getSession() gère déjà ce cas.
  if (event === 'INITIAL_SESSION' && !session) return;
  if (session) {
    state.user = session.user;
    try {
      await loadProfile();
    } catch (profileError) {
      console.error('Impossible de charger le compte authentifié :', profileError);
      const userEmail = String(state.user?.email || '').trim().toLowerCase();
      const isSuperAdmin = userEmail === ADMIN_MASTER_EMAIL || state.user?.app_metadata?.role === 'super_admin' || state.authenticatedAppRole === 'super_admin';
      if (isSuperAdmin) {
        state.profile = {
          id: state.user?.id || '',
          email: state.user?.email || ADMIN_MASTER_EMAIL,
          role: 'super_admin',
          is_super_admin: true,
          active: true,
          est_actif: true,
          full_name: 'Diallo Moussa',
        };
        state.authenticatedAppRole = 'super_admin';
        state.authenticatedRole = 'super_admin';
        state.activeSchoolYear = getCurrentSchoolYear();
        try { routeToDashboard(); } catch (_) {}
        return;
      }
      const techMsg = (profileError && profileError.message) ? ` (${profileError.message})` : '';
      showToast('Impossible de charger votre compte. Vérifiez votre connexion ou contactez l’administrateur.' + techMsg);
      renderLoginView();
      return;
    }
    try {
      if (await blockDeactivatedSession(state.profile)) return;
    } catch (deactError) {
      console.warn('Vérification de désactivation impossible :', deactError);
    }
    try {
      if (isSubscriptionExpired(state.profile)) {
        state.renewalRequired = true;
        renderSubscriptionLock(state.profile);
        return;
      }
    } catch (subError) {
      console.warn('Vérification d’abonnement impossible :', subError);
    }
    state.renewalRequired = false;
    try {
      setupOnlineSync(() => {
        showToast('Connexion rétablie — enregistrement à nouveau possible.');
      });
    } catch (syncError) {
      console.warn('Synchronisation en ligne impossible :', syncError);
    }
    if (state.user) {
      try { window.addEventListener('online', () => { if (state.user) syncPendingChanges(state.user).catch(() => {}); }); } catch (_) {}
      try { document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.user) syncPendingChanges(state.user).catch(() => {}); }); } catch (_) {}
    }
    try { routeToDashboard(); } catch (routeError) {
      console.error('Routage impossible :', routeError);
    }
  } else {
    state.user = null;
    state.profile = null;
    state.realProfile = null;
    state.preview = null;
    state.authenticatedAppRole = null;
    state.authenticatedRole = null;
    state.activeSchoolYear = DEFAULT_ACTIVE_SCHOOL_YEAR;
    stopPresenceTracking();
    // Un autre utilisateur peut se connecter sur le même navigateur.
    clearOfflineDataCache();
    clearCacheByPrefix('');
    corePrefetchSignature = '';
    renderLoginView();
  }
}

/** (Re)branche l'écoute de session sur le client Supabase actif (province). */
function bindAuthListener() {
  if (isDemoMode) return;
  if (authSubscription) {
    try { authSubscription.unsubscribe(); } catch (_) {}
    authSubscription = null;
  }
  try {
    const { data } = supabase.auth.onAuthStateChange(handleAuthStateChange);
    authSubscription = data && data.subscription ? data.subscription : null;
  } catch (error) {
    console.warn('Écoute de session indisponible :', error);
  }
}

/** Changement de province (Région du Nakambé) : bascule du client Supabase. */
function handleProvinceChange(provinceId) {
  const province = switchProvince(provinceId);
  bindAuthListener();
  if (!isDemoMode) {
    try { instrumentSupabaseCache(supabase); } catch (_) {}
  }
  try { clearCacheByPrefix(''); } catch (_) {}
  try {
    const ceb = resolveInitialCeb(province.id);
    setActiveCeb(ceb, province.id, false);
  } catch (_) {
    /* Pas de titre CEB avant connexion. */
  }
  return province;
}

async function init() {
  try {
    initAppNavigation();
    setupOfflineSafety();
    // Toute mutation Supabase invalide immédiatement le cache des vues.
    if (!isDemoMode) instrumentSupabaseCache(supabase);

    if (isDemoMode) {
      showToast('Mode démonstration : fonctionnement local sans Supabase');
      const uid = demoGetSessionUserId();
      if (uid) {
        const account = demoGetAccounts().find(a => a.id === uid);
        if (account) {
          if (isAccountDeactivated(account)) {
            demoClearSession();
            showToast(DEACTIVATION_MESSAGE, 10000);
            renderLoginView();
            return;
          }
          applyDemoUser(account);
          return;
        }
        demoClearSession();
      }
      renderLoginView();
      return;
    }

    bindAuthListener();

    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      state.user = session.user;
      try {
        await loadProfile();
      } catch (profileError) {
        console.error('Erreur d\'initialisation :', profileError);
        const userEmail = String(state.user?.email || '').trim().toLowerCase();
        const isSuperAdmin = userEmail === ADMIN_MASTER_EMAIL || state.user?.app_metadata?.role === 'super_admin' || state.authenticatedAppRole === 'super_admin';
        if (isSuperAdmin) {
          state.profile = {
            id: state.user?.id || '',
            email: state.user?.email || ADMIN_MASTER_EMAIL,
            role: 'super_admin',
            is_super_admin: true,
            active: true,
            est_actif: true,
            full_name: 'Diallo Moussa',
          };
          state.authenticatedAppRole = 'super_admin';
          state.authenticatedRole = 'super_admin';
          state.activeSchoolYear = getCurrentSchoolYear();
          try { routeToDashboard(); } catch (_) { try { render(); } catch (__) {} }
          return;
        }
        const techMsg = (profileError && profileError.message) ? ` (${profileError.message})` : '';
        showToast('Erreur d’initialisation. Vérifiez la connexion et la configuration de la base.' + techMsg);
        try { renderLoginView(); } catch (e) { console.error('Erreur rendu login :', e); }
        return;
      }
      try {
        if (await blockDeactivatedSession(state.profile)) return;
      } catch (deactError) {
        console.warn('Vérification de désactivation impossible :', deactError);
      }
      try {
        if (isSubscriptionExpired(state.profile)) {
          state.renewalRequired = true;
          renderSubscriptionLock(state.profile);
          return;
        }
      } catch (subError) {
        console.warn('Vérification d’abonnement impossible :', subError);
      }
      state.renewalRequired = false;
      try {
        setupOnlineSync(() => {
          showToast('Connexion rétablie — enregistrement à nouveau possible.');
        });
      } catch (syncError) {
        console.warn('Synchronisation en ligne impossible :', syncError);
      }
      if (state.user) {
        try { window.addEventListener('online', () => { if (state.user) syncPendingChanges(state.user).catch(() => {}); }); } catch (_) {}
        try { document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.user) syncPendingChanges(state.user).catch(() => {}); }); } catch (_) {}
      }
      try { routeToDashboard(); } catch (routeError) {
        console.error('Routage impossible :', routeError);
      }
    } else {
      renderLoginView();
    }
  } catch (err) {
    console.error('Erreur d\'initialisation :', err);
    const userEmail = String(state.user?.email || '').trim().toLowerCase();
    const isSuperAdmin = userEmail === ADMIN_MASTER_EMAIL || state.user?.app_metadata?.role === 'super_admin' || state.authenticatedAppRole === 'super_admin';
    if (isSuperAdmin) {
      // Super Admin : construire le profil en mémoire et afficher /admin sans erreur
      state.profile = {
        id: state.user?.id || '',
        email: state.user?.email || ADMIN_MASTER_EMAIL,
        role: 'super_admin',
        is_super_admin: true,
        active: true,
        est_actif: true,
        full_name: 'Diallo Moussa',
      };
      state.authenticatedAppRole = 'super_admin';
      state.authenticatedRole = 'super_admin';
      state.activeSchoolYear = getCurrentSchoolYear();
      try { routeToDashboard(); } catch (_) { try { render(); } catch (__) {} }
      return;
    }
    const outerTechMsg = (err && err.message) ? ` (${err.message})` : '';
    showToast('Erreur d’initialisation. Vérifiez la connexion et la configuration de la base.' + outerTechMsg);
    try {
      renderLoginView();
    } catch (e) {
      console.error('Erreur rendu login :', e);
      appRoot.innerHTML = '<div style="padding:2rem;color:#dc2626">Erreur de chargement de l\'application. Vérifiez la console.</div>';
    }
  }
}

let presenceTrackingStarted = false;
let lastPresenceAt = 0;
const PRESENCE_THROTTLE_MS = 10 * 60 * 1000;

/**
 * Présence légère : plus aucune boucle `setInterval` en arrière-plan.
 * La date d'activité n'est rafraîchie qu'au démarrage puis, au plus toutes
 * les 10 minutes, lorsqu'un utilisateur revient sur l'onglet.
 */
async function touchPresence(force = false) {
  if (!state.user || !state.user.id || isDemoMode) return;
  const now = Date.now();
  if (!force && now - lastPresenceAt < PRESENCE_THROTTLE_MS) return;
  lastPresenceAt = now;
  try {
    await supabase.from('profiles').update({ derniere_activite: new Date().toISOString() }).eq('id', state.user.id);
  } catch (error) {
    console.warn('Présence non enregistrée :', error);
  }
}

function onPresenceActivity() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  touchPresence(false);
}

function startPresenceTracking() {
  if (presenceTrackingStarted) {
    touchPresence(false);
    return;
  }
  presenceTrackingStarted = true;
  touchPresence(true);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onPresenceActivity);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onPresenceActivity);
  }
}

function stopPresenceTracking() {
  lastPresenceAt = 0;
  if (!presenceTrackingStarted) return;
  presenceTrackingStarted = false;
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onPresenceActivity);
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('focus', onPresenceActivity);
  }
}

async function loadProfile() {
  if (!state.user) return;

  const userEmail = String(state.user?.email || '').trim().toLowerCase();
  const isMasterAdmin = userEmail === ADMIN_MASTER_EMAIL;
  const appRole = state.user?.app_metadata?.role || state.authenticatedAppRole;
  const isSuperAdmin = isMasterAdmin || appRole === 'super_admin';

  // Récupérer la session user sans lever d'erreur pour le super_admin
  let authData = { user: state.user };
  try {
    const { data, error: authError } = await supabase.auth.getUser();
    if (!authError && data?.user) {
      authData = data;
      state.user = data.user;
    }
  } catch (_) {
    /* getUser a planté, on garde la session existante */
  }

  state.authenticatedAppRole = authData.user?.app_metadata?.role || state.authenticatedAppRole || (isSuperAdmin ? 'super_admin' : null);

  let profileData = null;
  let profileError = null;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', state.user.id)
      .limit(1);
    profileData = Array.isArray(data) ? data[0] || null : data;
    profileError = error;
  } catch (e) {
    profileError = e;
  }

  if (isSuperAdmin && (profileError || !profileData || !profileData.role)) {
    // Profil introuvable au démarrage pour super_admin : construire en mémoire    state.profile = {
      id: state.user.id,
      email: state.user.email,
      role: 'super_admin',
      is_super_admin: true,
      active: true,
      est_actif: true,
      full_name: 'Diallo Moussa',
    };
    state.authenticatedAppRole = 'super_admin';
    state.authenticatedRole = 'super_admin';
    state.activeSchoolYear = getCurrentSchoolYear();
    startPresenceTracking();
    return;
  }

  if (profileError || !profileData) {
    throw profileError || new Error('Profil introuvable.');
  }

  state.profile = profileData;

  // Affiche toujours le nom officiel de l'école (même si la ligne en base est ancienne).
  if (state.profile.ecole_nom) {
    const canonicalSchoolName = resolveOfficialSchoolName(state.profile.ecole_nom);
    if (canonicalSchoolName && canonicalSchoolName !== state.profile.ecole_nom) {
      state.profile.ecole_nom = canonicalSchoolName;
      supabase.from('profiles').update({ ecole_nom: canonicalSchoolName }).eq('id', state.user.id).then(() => {}, () => {});
    }
  }
  if (state.profile.structure && state.profile.structure !== '') {
    state.profile.structure = resolveOfficialSchoolName(state.profile.structure);
  }
  state.authenticatedRole = profileData.role;

  // Le rôle Super Admin peut être porté par le profil (et pas seulement par app_metadata).
  const masterEmail = String(state.user.email || '').trim().toLowerCase() === ADMIN_MASTER_EMAIL;
  if (String(profileData.role || '').trim().toLowerCase() === 'super_admin' || masterEmail) {
    state.authenticatedAppRole = 'super_admin';
    state.authenticatedRole = 'super_admin';
    // Le profil en mémoire porte aussi le rôle : le verrouillage annuel et la désactivation exemptent ainsi toujours le compte maître.
    state.profile = { ...state.profile, role: 'super_admin', is_super_admin: true };
  }

  // Auto-resolve class from Paramètres (École + Classe tenue) after end-of-year reset
  const profile = profileData;
  const schoolId = profile.school_id || profile.ecole_id;
  const classTenue = profile.classe_tenue || profile.classe_niveau;
  if (!isAccountDeactivated(profile) &&
    (profile.role === 'titulaire' || profile.role === 'directeur') &&
    schoolId && classTenue && !(profile.class_id || profile.classe_id)) {
    try {
      const { data: existing } = await supabase.from('classes').select('*').eq('school_id', schoolId).limit(200);
      let cls = (existing || []).find(c =>
        String(c.name || '').trim().toLowerCase() === String(classTenue).trim().toLowerCase() ||
        String(c.level || '').trim().toLowerCase() === String(classTenue).trim().toLowerCase()
      );
      if (!cls) {
        const { data: created } = await supabase.from('classes').insert({
          name: classTenue, level: classTenue, school_id: schoolId, titulaire_id: profile.id,
          year: state.activeSchoolYear || '2026-2027', subjects: []
        }).select().single();
        cls = created || null;
      }
      if (cls && cls.id) {
        await supabase.from('class_teachers').upsert({ class_id: cls.id, teacher_id: profile.id }, { onConflict: 'class_id,teacher_id', ignoreDuplicates: true });
        await supabase.from('profiles').update({ class_id: cls.id, classe_id: cls.id }).eq('id', profile.id);
        state.profile = { ...state.profile, class_id: cls.id, classe_id: cls.id };
      }
    } catch (e) { console.warn('Auto-resolve class failed:', e); }
  }
  state.activeSchoolYear = getCurrentSchoolYear();
  // Bascule automatique des élèves N -> N+1 au 15 septembre (idempotent, une fois par année).
  if (state.profile && state.profile.role === 'super_admin' && !isDemoMode && supabase) {
    try {
      const markerKey = 'educ_ceb_rollover_done_for_year';
      const currentYear = getCurrentSchoolYear();
      const done = localStorage.getItem(markerKey);
      if (done !== currentYear) {
        const fromYear = previousSchoolYear(currentYear);
        await rolloverStudents(supabase, { fromYear, toYear: currentYear });
        localStorage.setItem(markerKey, currentYear);
      }
    } catch (e) { console.warn('Rollover automatique indisponible :', e); }
  }
  startPresenceTracking();
}

let corePrefetchSignature = '';

/** Préchargement silencieux : les onglets s'ouvrent depuis le cache. */
function warmCoreWorkspace() {
  if (isDemoMode || !state.profile) return;
  const profile = state.profile;
  const classId = state.preview?.classId || profile.class_id || profile.classe_id || '';
  const schoolId = profile.school_id || profile.ecole_id || '';
  const signature = `${profile.id || ''}|${classId}|${schoolId}`;
  if (corePrefetchSignature === signature) return;
  corePrefetchSignature = signature;
  prefetchCoreWorkspace(supabase, { schoolId, classId });
}

function routeToDashboard() {
  if (!state.profile) return;
  try { applyBrandingForProfile(); } catch (_) {}
  if (isAdminEntryRequested()) {
    state.view = isPrincipalAdmin() ? 'admin-principal' : 'admin-login';
    render();
    return;
  }
  if (state.isDualDirector === undefined) {
    state.isDualDirector = (state.profile.role === 'directeur' && !!(state.profile.class_id || state.profile.classe_id));
  }
  switch (state.profile.role) {
    case 'titulaire': state.view = 'titulaire'; break;
    case 'directeur': state.view = 'directeur'; break;
    case 'encadreur': state.view = 'encadreur'; break;
    case 'chef_ceb': state.view = 'chef-ceb'; break;
    case 'chef_personnel': state.view = 'chef-personnel'; break;
    case 'statisticien': state.view = 'statisticien'; break;
    case 'responsable_examens': state.view = 'responsable-examens'; break;
    case 'super_admin': state.view = 'admin-principal'; break;
    default: state.view = 'dashboard';
  }
  warmCoreWorkspace();
  render();
}

window.switchToClasseMode = () => {
  if (!state.profile || (state.authenticatedRole !== 'directeur' && !state.preview)) return;
  state.realProfile = state.realProfile || { ...state.profile };
  state.profile = { ...state.profile, role: 'titulaire' };
  state.isDualDirector = true;
  state.view = 'titulaire';
  render();
};

window.switchToDirectionMode = () => {
  if (!state.profile) return;
  // If already Directeur role, just ensure view is correct
  if (state.authenticatedRole === 'directeur' || state.profile.role === 'directeur') {
    state.isDualDirector = true;
    state.view = 'directeur';
    render();
    return;
  }
  // Transition from Titulaire / other role to Directeur
  state.realProfile = state.realProfile || { ...state.profile };
  state.profile = { ...state.profile, role: 'directeur' };
  state.isDualDirector = true;
  state.view = 'directeur';
  render();
};

function showToast(msg, duration = 3000) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), duration);
}

/**
 * Bloque une session dont le compte a été désactivé (affectation hors
 * province). Message exact, puis déconnexion : aucun accès au tableau de bord.
 */
async function blockDeactivatedSession(profile) {
  if (!profile || isSuperAdminProfile(profile)) return false;
  if (!isAccountDeactivated(profile)) return false;
  showToast(DEACTIVATION_MESSAGE, 10000);
  try {
    if (isDemoMode) demoClearSession();
    else await supabase.auth.signOut();
  } catch (_) {
    /* déconnexion best-effort : le rendu ci-dessous bloque déjà l'accès. */
  }
  state.user = null;
  state.profile = null;
  state.realProfile = null;
  state.preview = null;
  state.authenticatedAppRole = null;
  state.authenticatedRole = null;
  stopPresenceTracking();
  renderLoginView();
  return true;
}

/**
 * Verrouillage automatique des abonnements au 1er octobre.
 * Excepté le Super Admin, un compte dont `annee_scolaire_active` ne correspond
 * pas à l'année scolaire en cours est bloqué et invité à renouveler.
 */
/**
 * Compte maître (admin@ceb-bagre.bf) ou Super Admin : jamais bloqué par le
 * renouvellement annuel ni par une désactivation, même si la ligne profiles
 * n'a pas encore le rôle `super_admin`.
 */
function isSuperAdminProfile(profile, email) {
  if (!profile && !email) return false;
  const role = String((profile && profile.role) || '').trim().toLowerCase();
  const knownEmail = String(email || (state.user && state.user.email) || '').trim().toLowerCase();
  return role === 'super_admin'
    || (profile && profile.is_super_admin === true)
    || knownEmail === ADMIN_MASTER_EMAIL;
}

function isSubscriptionExpired(profile) {
  if (!profile) return false;
  if (isSuperAdminProfile(profile)) return false;
  const current = getCurrentSchoolYear();
  // Année scolaire 2026-2027 (et antérieures) : libre accès, aucun verrouillage.
  // Tout compte déjà activé (active === true) est autorisé, même si
  // annee_scolaire_active est null ou vide.
  if (current < '2027-2028') {
    const isActiveAccount = profile.active === true
      || profile.est_actif === true
      || profile.is_active === true;
    if (isActiveAccount) return false;
    // Pendant 2026-2027, aucun compte n'est bloqué pour renouvellement.
    return false;
  }
  // À partir de 2027-2028 : verrouillage si annee_scolaire_active !== année en cours.
  const active = String(profile.annee_scolaire_active || '').trim();
  return active !== current;
}

function subscriptionRenewalWhatsAppURL(profile) {
  const current = getCurrentSchoolYear();
  const name = profile.full_name || profile.identifiant || '';
  const fonction = profile.fonction || profile.emploi || profile.role || '';
  let provinceLabel = '';
  let cebLabel = '';
  try {
    const province = getActiveProvince();
    provinceLabel = province?.label || '';
    cebLabel = profile.ceb_nom || profile.ceb || province?.defaultCeb || '';
  } catch (_) {}
  const ecole = profile.ecole_nom || profile.school_name || profile.structure || '';
  const text = `Bonjour, je souhaite renouveler mon abonnement à Éduc' Nakambé pour l'année scolaire ${current}.\n` +
    `Nom : ${name}\nFonction : ${fonction}\nProvince : ${provinceLabel}\nCEB : ${cebLabel}\nÉcole : ${ecole}`;
  return `https://wa.me/22657537666?text=${encodeURIComponent(text)}`;
}

function renderSubscriptionLock(profile) {
  const current = getCurrentSchoolYear();
  const url = subscriptionRenewalWhatsAppURL(profile || {});
  appRoot.innerHTML = `
    <div style="max-width:640px;margin:60px auto;padding:32px;background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center;font-family:inherit;border-top:6px solid #16a34a">
      <div style="font-size:42px;margin-bottom:10px">📲</div>
      <h2 style="margin:0 0 8px;color:#14532d">Renouvelez votre abonnement pour vous connecter</h2>
      <p style="color:#475569;margin:0 0 6px;font-weight:700">Année scolaire ${esc(current)}</p>
      <p style="color:#64748b;margin:0 0 22px;font-size:13px">Votre abonnement n'est pas actif pour cette année scolaire. Contactez l'administrateur sur WhatsApp pour le renouveler.</p>
      <a class="btn" href="${esc(url)}" target="_blank" rel="noopener" style="background:#16a34a;color:#fff;display:inline-block;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">📲 Renouveler mon abonnement sur WhatsApp</a>
      <p style="color:#64748b;margin:16px 0 0;font-size:13px">WhatsApp : +226 57 53 76 66</p>
      <button type="button" class="btn secondary" onclick="window.logout()" style="margin-top:18px">Se déconnecter</button>
    </div>`;
}

/** Badge discret de connexion : visible en mode lecture seule hors ligne. */
function setupNetworkStatusBadge() {
  if (typeof document === 'undefined' || document.getElementById('networkStatusBadge')) return;
  const badge = document.createElement('div');
  badge.id = 'networkStatusBadge';
  badge.className = 'network-status-badge';
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-live', 'polite');
  badge.style.display = 'none';
  document.body.appendChild(badge);

  let hideTimer = null;
  const paint = () => {
    if (navigator.onLine === false) {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = null;
      badge.textContent = '🟠 Hors ligne (lecture seule)';
      badge.classList.add('offline');
      badge.classList.remove('online');
      badge.style.display = 'block';
      return;
    }
    badge.textContent = '🟢 En ligne';
    badge.classList.add('online');
    badge.classList.remove('offline');
    badge.style.display = 'block';
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      badge.style.display = 'none';
      hideTimer = null;
    }, 3500);
  };

  window.addEventListener('offline', paint);
  window.addEventListener('online', paint);
  paint();
}

function clearOfflineDataCache() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  const controller = navigator.serviceWorker.controller;
  if (controller) controller.postMessage({ type: 'CLEAR_DATA_CACHE' });
}

function setupOfflineSafety() {
  setupNetworkStatusBadge();
  window.addEventListener('educceb:offline-write-blocked', () => {
    showToast('🟠 Hors ligne — lecture seule : enregistrement impossible. Reconnectez-vous à Internet.', 6000);
  });
}

function friendlyError(err, fallback) {
  const msg = (err && err.message) || '';
  if (/failed to fetch|networkerror|network error|load failed|err_internet|fetch/i.test(msg)) {
    return 'Impossible de joindre le serveur Supabase. Vérifiez que le projet est actif et que l\'URL (.supabase.co) est correcte.';
  }
  return msg || fallback;
}

const viewExports = {
  titulaire: 'Titulaire',
  directeur: 'Directeur',
  encadreur: 'Encadreur',
  'chef-ceb': 'ChefCEB',
  'chef-personnel': 'ChefPersonnel',
  statisticien: 'Statisticien',
  'responsable-examens': 'ResponsableExamens',
  'admin-principal': 'AdminPrincipal',
  'agent-bureau-ceb': 'AgentBureauCEB',
  landing: 'Landing',
  forgot: 'ForgotPassword'
};

function renderViewFallback(view, error) {
  const message = error && error.message ? error.message : String(error || 'Erreur inconnue');
  appRoot.innerHTML = `
    <div style="max-width:720px;margin:40px auto;padding:24px;background:#fff;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:10px;font-family:inherit">
      <h2 style="margin:0 0 8px;color:#b91c1c;font-size:18px">Erreur de chargement de la vue</h2>
      <p style="margin:0 0 8px;color:#475569">La vue « ${esc(view || 'inconnue')} » n'a pas pu être chargée.</p>
      <pre style="white-space:pre-wrap;word-break:break-word;background:#fef2f2;color:#991b1b;padding:10px;border-radius:6px;font-size:12px;margin:0 0 14px">${esc(message)}</pre>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" id="viewErrorRetry">🔄 Réessayer</button>
        <button type="button" class="btn secondary" id="viewErrorHome">🏠 Retour à l'accueil</button>
      </div>
    </div>`;
  const retry = appRoot.querySelector('#viewErrorRetry');
  if (retry) retry.addEventListener('click', () => render());
  const home = appRoot.querySelector('#viewErrorHome');
  if (home) {
    home.addEventListener('click', () => {
      state.view = viewForRole((state.profile || {}).role) || 'dashboard';
      render();
    });
  }
}

// Monte ou réaffiche le bouton de l'agent dès que l'utilisateur est connecté.
function syncAgentWidget() {
  if (state.user) {
    try {
      initAgentWidget(state, render, () => supabase);
      const agentRoot = document.getElementById('educ-agent-root');
      if (agentRoot) agentRoot.style.display = 'block';
    } catch (agentError) {
      console.warn('Agent IA non initialisé :', agentError);
    }
  } else if (window.__educAgentWidget && window.__educAgentWidget.root) {
    window.__educAgentWidget.root.style.display = 'none';
  }
}

function render() {
  if (!appRoot) return;
  syncAgentWidget();
  if (state.renewalRequired && state.profile) {
    renderSubscriptionLock(state.profile);
    return;
  }
  if (state.profile && state.authenticatedAppRole !== 'super_admin' && !state.preview) {
    if (isAccountDeactivated(state.profile)) {
      appRoot.innerHTML = `
        <div style="max-width:680px;margin:60px auto;padding:32px;background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center;font-family:inherit;border-top:6px solid #b91c1c">
          <div style="font-size:42px;margin-bottom:10px">🚪</div>
          <h2 style="margin:0 0 12px;color:#991b1b">Compte désactivé</h2>
          <p style="color:#475569;margin:0 0 22px;line-height:1.55">${esc(DEACTIVATION_MESSAGE)}</p>
          <p style="color:#64748b;margin:0 0 22px;font-size:13px">Vos élèves, notes et classes sont conservés. Votre Directeur ou l'Administrateur peut réactiver votre compte.</p>
          <button type="button" class="btn" onclick="window.logout()">Se déconnecter</button>
        </div>`;
      return;
    }
    if (state.profile.est_actif === false) {
      appRoot.innerHTML = `
        <div style="max-width:640px;margin:60px auto;padding:32px;background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center;font-family:inherit">
          <div style="font-size:42px;margin-bottom:10px">⏳</div>
          <h2 style="margin:0 0 10px">Compte en attente d'autorisation</h2>
          <p style="color:#475569;margin:0 0 22px">Compte en attente d'autorisation par l'Administrateur Principal de la CEB</p>
          <button type="button" class="btn" onclick="window.logout()">Se déconnecter</button>
        </div>`;
      return;
    }
  }
  if (isPrincipalAdmin()) initPreviewBar();
  else removePreviewBar();
  initSettings();
  appRoot.innerHTML = '';

  if (state.view === 'admin-principal' && !isPrincipalAdmin()) {
    state.view = 'dashboard';
    showToast('Accès réservé à l’Administrateur Principal.');
  }

  // Protection de l'ecran : aucune vue absente de viewModules ne peut etre rendue.
  const fallbackView = viewForRole((state.profile || {}).role) || 'dashboard';
  const safeView = resolveSafeView(state.view, fallbackView, viewModules);
  if (state.view !== safeView) state.view = safeView;

  const view = state.view;
  const loader = viewModules[view];
  if (!loader) return;

  loader().then(module => {
    clearStaleAssetReloadFlag();
    try {
      if (view === 'login' || view === 'admin-login' || view === 'register' || view === 'landing' || view === 'forgot') {
      const isLoginView = view === 'login' || view === 'admin-login';
      const isLandingView = view === 'landing';
      const isForgotView = view === 'forgot';
      const setupFn = isLoginView ? module.setupLogin : module.setupRegister;
      const renderFn = view === 'register'
        ? module.renderRegister
        : isLandingView
          ? module.renderLanding
          : isForgotView
            ? module.renderForgotPassword
            : view === 'admin-login'
              ? module.renderAdminLogin
              : module.renderLogin;
      if (!renderFn) return;
      if (isLandingView) {
        const handlers = {
          onGoLogin: () => { state.view = 'login'; render(); },
          onGoRegister: () => { state.view = 'register'; render(); }
        };
        appRoot.innerHTML = renderFn(handlers);
        if (module.setupLanding) module.setupLanding(appRoot, handlers);
      } else if (isForgotView) {
        const handlers = {
          onDone: () => { state.forgotPrefill = ''; state.view = 'login'; render(); },
          supabase,
          prefillIdentifiant: state.forgotPrefill || ''
        };
        appRoot.innerHTML = renderFn(handlers);
        if (module.setupForgotPassword) module.setupForgotPassword(appRoot, handlers);
      } else if (isLoginView) {
        const handlers = {
          onRegister: () => { state.view = 'register'; render(); },
          onLogin: handleLogin,
          onForgot: (identifiant) => {
            state.forgotPrefill = String(identifiant || '').trim();
            state.view = 'forgot';
            render();
          },
          onGoLogin: () => { state.view = 'login'; render(); },
          onGoRegister: () => { state.view = 'register'; render(); },
          onGoHome: () => { state.view = 'landing'; render(); },
          onProvinceChange: handleProvinceChange
        };
        appRoot.innerHTML = renderFn(handlers);
        if (setupFn) setupFn(appRoot, handlers);
      } else {
        const handlers = {
          onLogin: () => { state.view = 'login'; render(); },
          onRegister: handleRegister,
          onGoHome: () => { state.view = 'landing'; render(); },
          onProvinceChange: handleProvinceChange
        };
        appRoot.innerHTML = renderFn(handlers);
        if (setupFn) setupFn(appRoot, handlers);
      }
      try {
        applyNakambeIdentity();
      } catch (_) {}
      return;
    }

    if (view === 'dashboard') {
      appRoot.innerHTML = module.renderDashboard(state, render);
      mountSettingsButton();
      return;
    }

    const suffix = viewExports[view] || '';
    const renderFn = module[`render${suffix}`] || module.default;
    if (!renderFn) return;
    appRoot.innerHTML = renderFn(state, render, supabase) || '';
    try { mountSettingsButton(); } catch (buttonError) { console.warn('Barre de paramètres non montée :', buttonError); }

    const setupFn = module[`setup${suffix}`];
    if (setupFn) {
      try {
        setupFn(appRoot, state, render, supabase);
      } catch (setupError) {
        console.error('Erreur dans l’initialisation de la vue « ' + view + ' » :', setupError);
        showToast('La vue s’est chargée partiellement : ' + (setupError && setupError.message ? setupError.message : setupError));
      }
    }
    try {
      enhanceRoleShell(appRoot, {
        view,
        state,
        showToast
      });
    } catch (navError) {
      console.warn('Navigation shell non montée :', navError);
    }
    try { mountWelcomeHero(appRoot, state, view); } catch (heroError) { console.warn('Bandeau d’accueil non monté :', heroError); }
    try { mountHolidayBanner(appRoot, state); } catch (holidayError) { console.warn('Bandeau de fête non monté :', holidayError); }
    } catch (error) {
      console.error('Erreur de rendu de la vue « ' + view + ' » :', error);
      renderViewFallback(view, error);
    }
  }).catch(err => {
    console.error('Erreur de chargement du module de vue « ' + view + ' » :', err);
    // Ancien hash d'asset après un déploiement : recharge une seule fois avec
    // la nouvelle version au lieu de laisser l'utilisateur bloqué.
    if (reloadOnceForStaleAssets(err)) return;
    renderViewFallback(view, err);
  });
  // Appel de fin de render() : garantit la présence du bouton à chaque rafraîchissement.
  syncAgentWidget();
}

// ---------------------------------------------------------------------------
// Paramètres d'affichage (thème, arrière-plan, confort)
// ---------------------------------------------------------------------------
const SETTINGS_KEY = 'educ_ceb_settings';
const ENCADREUR_SCHOOLS_STORAGE_PREFIX = 'educ_ceb_ecoles_encadrees_';

function parseSchoolIdList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (error) {
    console.warn('Liste des écoles encadrées invalide.', error);
    return [];
  }
}

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch (e) {
    return {};
  }
}

function saveSettings(next) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next || {}));
}

function applySettings() {
  const s = loadSettings();
  document.body.classList.remove('bg-white', 'bg-sky', 'bg-mint', 'bg-dark', 'bg-emerald', 'bg-royal', 'bg-forest', 'comfortable');
  const bg = s.bg || '';
  if (bg) document.body.classList.add('bg-' + bg);
  if (s.size === 'comfortable') document.body.classList.add('comfortable');
}

async function openBackupModal() {
  const existing = document.getElementById('backupOverlay');
  if (existing) { existing.remove(); return; }
  const overlay = document.createElement('div');
  overlay.id = 'backupModalOverlay';
  overlay.className = 'app-modal-overlay open';
  overlay.innerHTML = `
    <div id="backupModal" role="dialog" aria-modal="true" aria-label="Sauvegarder mes données">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <h3 style="margin:0">☁️ Sauvegarder mes données</h3>
        <button type="button" class="btn secondary" id="backupModalCloseX" aria-label="Fermer">✕ Fermer</button>
      </div>
      <p style="color:#475569">Générez un classeur Excel (.xlsx) de vos données, puis enregistrez-le dans Google Drive.</p>
      <p id="backupModalStatus" role="status" aria-live="polite"></p>
      <div class="settings-actions">
        <button type="button" class="btn" id="backupModalBtn">☁️ Générer et sauvegarder mon pack sur Google Drive</button>
        <a class="btn secondary" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener">📂 Ouvrir Google Drive</a>
        <button type="button" class="btn secondary" id="backupModalClose">Fermer</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const status = overlay.querySelector('#backupModalStatus');
  const userId = state.user && state.user.id ? state.user.id : ((state.profile || {}).id || '');
  const last = lastBackupDate(userId);
  status.textContent = last
    ? `Dernière sauvegarde : ${new Date(last).toLocaleString('fr-FR')}`
    : 'Aucune sauvegarde enregistrée.';
  const closeBackup = () => { overlay.remove(); try { window.__educPopModalState?.(); } catch(_){} };
  overlay.querySelector('#backupModalClose')?.addEventListener('click', closeBackup);
  overlay.querySelector('#backupModalCloseX')?.addEventListener('click', closeBackup);
  overlay.addEventListener('click', event => { if (event.target === overlay) closeBackup(); });
  try { window.__educPushModalState?.(); } catch(_){}
  overlay.querySelector('#backupModalBtn')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    status.textContent = 'Génération du pack…';
    status.style.color = '#475569';
    try {
      const { workbook, filename } = await buildBackupPack(state, supabase);
      const blob = workbookToBlob(workbook);
      const outcome = await shareOrDownload(blob, filename);
      rememberBackupDate(userId);
      status.textContent = outcome === 'shared'
        ? 'Pack généré — choisissez « Enregistrer dans Drive ».'
        : (outcome === 'cancelled' ? 'Partage annulé.' : `Sauvegarde téléchargée : ${filename}`);
      status.style.color = '#15803d';
    } catch (error) {
      status.textContent = 'Erreur : ' + (error && error.message ? error.message : String(error));
      status.style.color = '#dc2626';
    } finally {
      button.disabled = false;
    }
  });
}

async function openSettings() {
  try {
  const existing = document.getElementById('settingsOverlay') || document.getElementById('settingsModalOverlay');
  if (existing) { existing.remove(); return; }
  const s = loadSettings();
  const profile = state.realProfile || state.profile || {};
  const nameParts = String(profile.full_name || '').trim().split(/\s+/);
  const nom = profile.nom || nameParts.slice(1).join(' ');
  const prenom = profile.prenom || nameParts[0] || '';
  const levelOptions = ['BEPC', 'BAC', 'Licence', 'Master', 'Doctorat', 'Autre'];
  const profileRole = state.isDualDirector && profile.role === 'titulaire' ? 'directeur' : profile.role;
  const emploiOptions = getEmploymentOptions(profileRole);
  const classOptions = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];
  const isSchoolRole = profileRole === 'titulaire' || profileRole === 'directeur';
  const isStampRole = profileRole === 'chef_ceb' || profileRole === 'directeur';
  const stampCenterOptions = profileRole === 'chef_ceb'
    ? ['LE CHEF DE LA CEB', 'LA CHEFFE DE LA CEB']
    : ['LE DIRECTEUR', 'LA DIRECTRICE'];
  const isEncadreur = profileRole === 'encadreur';
  const isDistrictRole = ['chef_ceb', 'chef_personnel', 'chef-personnel', 'statisticien'].includes(profileRole);
  const canAssignClass = isSchoolRole;
  const isSuperAdminSettings = state.authenticatedAppRole === 'super_admin' || profile.role === 'super_admin';
  let schools = mergeSchoolChoices();
  let schoolsError = null;
  if (isDemoMode) {
    const demoSchoolNames = [...new Set([
      ...DEFAULT_SCHOOL_NAMES,
      ...demoGetAccounts().map(account => account.schoolId).filter(Boolean)
    ])];
    schools = mergeSchoolChoices(demoSchoolNames.map(name => ({ id: name, name })));
  } else {
    try {
      const result = await supabase.from('schools').select('id,name,ceb,code_ecole').order('name');
      schools = mergeSchoolChoices(result.data || []);
      schoolsError = result.error;
    } catch (error) {
      schoolsError = error;
    }
  }
  const profileSchoolId = profile.ecole_id || profile.school_id || '';
  let stampSchool = (state.schools || []).find(item => String(item.id) === String(profileSchoolId)) || null;
  if (!stampSchool) stampSchool = schools.find(item => String(item.id) === String(profileSchoolId)) || null;
  if (!stampSchool && (profile.school_name || profile.ecole_nom)) {
    const wantedName = String(profile.school_name || profile.ecole_nom).trim();
    stampSchool = (state.schools || []).find(item => String(item.name || '').trim() === wantedName) || null;
    if (!stampSchool) stampSchool = schools.find(item => String(item.name || '').trim() === wantedName) || null;
  }
  if (!stampSchool && profileSchoolId && !isDemoMode && supabase && typeof supabase.from === 'function') {
    try {
      let result = await supabase.from('schools').select('id,name,ceb,code_ecole').eq('id', profileSchoolId).maybeSingle();
      if (result.error && /column/i.test(result.error.message || '')) {
        result = await supabase.from('schools').select('id,name,ceb').eq('id', profileSchoolId).maybeSingle();
      }
      if (result.data) stampSchool = result.data;
    } catch (error) {
      console.warn('Lecture école impossible :', error);
    }
  }
  const schoolNameForStamp = stampSchool?.name || profile.ecole_nom || profile.school_name || '';
  const schoolCebForStamp = stampSchool?.ceb || profile.ceb || '';
  state.schools = Array.isArray(schools) && schools.length ? schools : (state.schools || []);
  const resolvedSchoolDisplayName = await resolveSchoolLabel(state, profile, supabase);
  const savedStampConfig = loadStampConfig({ ...profile, role: profileRole, ceb: schoolCebForStamp }, schoolNameForStamp);
  const normalizedStampConfig = config => ({
    enabled: config.enabled !== false,
    topText: String(config.topText || '').trim(),
    centerLabel: String(config.centerLabel || '').trim(),
    bottomText: String(config.bottomText || '').trim(),
    color: config.color || savedStampConfig.color
  });
  async function persistStampConfig(userId, config) {
    const normalized = normalizedStampConfig(config);
    saveStampConfig(userId, normalized);
    if (isDemoMode || !userId) return;
    const legacyFields = {
      stamp_enabled: normalized.enabled,
      stamp_center_label: normalized.centerLabel || null,
      stamp_top_text: normalized.topText || null
    };
    try {
      const { error } = await supabase.from('profiles').update(legacyFields).eq('id', userId);
      if (error) throw error;
    } catch (error) {
      console.warn('Cachet sauvegardé localement (métadonnées profil indisponibles).', error);
      return;
    }
    try {
      // Colonne légère optionnelle : texte JSON, jamais d'image.
      const { error } = await supabase
        .from('profiles')
        .update({ stamp_config: JSON.stringify(normalized) })
        .eq('id', userId);
      if (error) console.warn('Colonne stamp_config indisponible : cachet conservé localement.', error.message || error);
    } catch (error) {
      console.warn('Colonne stamp_config indisponible : cachet conservé localement.', error);
    }
  }
  let savedSignature = signatureUrlForProfile(profile);
  const currentClass = profile.classe_niveau || profile.classe_tenue || '';
  const currentDivision = (String(profile.division_classe || '').trim().toUpperCase() === 'A' || String(profile.division_classe || '').trim().toUpperCase() === 'B' || String(profile.division_classe || '').trim().toUpperCase() === 'C')
    ? String(profile.division_classe).trim().toUpperCase()
    : '';
  let savedEncadreeIds = parseSchoolIdList(profile.ecoles_encadrees);
  if (!savedEncadreeIds.length) savedEncadreeIds = parseSchoolIdList(profile.followed_schools);
  if (!savedEncadreeIds.length && profile.id) {
    try {
      savedEncadreeIds = parseSchoolIdList(localStorage.getItem(ENCADREUR_SCHOOLS_STORAGE_PREFIX + profile.id));
    } catch (error) {
      console.warn('Impossible de lire les écoles encadrées en local.', error);
    }
  }
  const currentLevelMissing = profile.niveau_etude && !levelOptions.includes(profile.niveau_etude);
  const currentEmploi = normalizeEmployment(profile.emploi || profile.fonction, profileRole) ||
    (emploiOptions.length === 1 ? emploiOptions[0].value : '');
  const currentFonction = getAgentFunction({ ...profile, role: profileRole });
  const currentLieuTravail = (String(profile.lieu_travail || '').trim().toLowerCase() === 'ceb')
    ? 'CEB'
    : ((String(profile.lieu_travail || '').trim().toLowerCase() === 'ecole') ? 'Ecole' : (isSchoolRole ? 'Ecole' : 'CEB'));
  const overlay = document.createElement('div');
  overlay.id = 'settingsModalOverlay';
  overlay.className = 'app-modal-overlay open';
  overlay.innerHTML = `
    <div id="settingsModal" role="dialog" aria-modal="true" aria-label="Paramètres">
      <h3>⚙️ Paramètres</h3>
      ${isSuperAdminSettings ? `
      <section class="settings-section">
        <h4>Gestion de l'Année Scolaire</h4>
        <div class="settings-profile-grid">
          <div class="form-group">
            <label for="settingsSchoolYearSelect">Année scolaire</label>
            <select id="settingsSchoolYearSelect">
              <option value="2026-2027">2026-2027</option>
              <option value="2027-2028">2027-2028</option>
              <option value="2028-2029">2028-2029</option>
              <option value="2029-2030">2029-2030</option>
              <option value="__custom__">Autre / Saisir une nouvelle année...</option>
            </select>
          </div>
          <div class="form-group">
            <label for="settingsSchoolYearCustom">Nouvelle année (AAAA-AAAA)</label>
            <input id="settingsSchoolYearCustom" type="text" inputmode="numeric" placeholder="Ex: 2026-2027">
          </div>
        </div>
        <div class="settings-actions"><button type="button" class="btn" id="settingsSchoolYearSave">💾 Enregistrer et activer l'année</button></div>
        <p id="settingsSchoolYearStatus" role="status" aria-live="polite"></p>
      </section>
      <section class="settings-section">
        <h4>Gestion & Autorisation des Comptes Utilisateurs</h4>
        <p style="color:#475569">Donnez l'accès (« ✅ Donner accès »), désactivez un agent affecté ailleurs (« 🚪 Désactiver ») ou réactivez-le (« ♻️ Réactiver ») depuis le panneau Administrateur Principal. La désactivation libère l'affectation de classe sans jamais supprimer les élèves, notes ou classes. La suppression définitive (🗑️) reste réservée aux comptes de test vides.</p>
        <div class="settings-actions"><button type="button" class="btn" id="settingsOpenAdminAccounts">👥 Gérer les comptes utilisateurs</button></div>
      </section>` : `
      <section class="settings-section">
        <h4>Mes paramètres</h4>
        <div class="settings-profile-grid">
          <div class="form-group"><label for="settingsMatricule">Matricule</label><input id="settingsMatricule" value="${esc(profile.matricule || '')}"></div>
          <div class="form-group"><label for="settingsNom">Nom</label><input id="settingsNom" required value="${esc(nom)}"></div>
          <div class="form-group"><label for="settingsPrenom">Prénom</label><input id="settingsPrenom" required value="${esc(prenom)}"></div>
          <div class="form-group"><label for="settingsSexe">Sexe</label><select id="settingsSexe"><option value="">-- Choisir --</option><option value="M">M</option><option value="F">F</option></select></div>
          <div class="form-group"><label for="settingsBirth">Date de naissance</label><input id="settingsBirth" type="date" value="${esc(profile.date_naissance || '')}"></div>
          <div class="form-group"><label for="settingsStudy">Niveau d'étude</label><select id="settingsStudy"><option value="">-- Choisir --</option>${currentLevelMissing ? `<option value="${esc(profile.niveau_etude)}">${esc(profile.niveau_etude)}</option>` : ''}${levelOptions.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></div>
          <div class="form-group"><label for="settingsEmploi">Emploi</label><select id="settingsEmploi" required><option value="">-- Choisir --</option>${emploiOptions.map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}</select></div>
          <div class="form-group"><label for="settingsFunction">Fonction</label><input id="settingsFunction" value="${esc(currentFonction)}" readonly aria-readonly="true"><small>La fonction détermine les accès et ne peut pas être modifiée depuis ce profil.</small></div>
          <div class="form-group"><label for="settingsServiceDate">Date de prise de service à la CEB</label><input id="settingsServiceDate" type="date" value="${esc(profile.date_prise_service_ceb || '')}"></div>
          <div class="form-group"><label for="settingsLieuTravail">Lieu de travail</label><select id="settingsLieuTravail"><option value="Ecole"${currentLieuTravail === 'Ecole' ? ' selected' : ''}>École</option><option value="CEB"${currentLieuTravail === 'CEB' ? ' selected' : ''}>Bureau de la CEB</option></select></div>
          ${isSchoolRole ? (isSuperAdminSettings ? `<div class="form-group"><label for="settingsSchool">École</label><select id="settingsSchool"><option value="">-- Choisir --</option>${schools.map(school => `<option value="${esc(school.id)}">${esc(school.name)}${school.code_ecole ? ' (' + esc(String(school.code_ecole).trim()) + ')' : ''}</option>`).join('')}</select></div>` : `<div class="form-group"><label for="settingsSchool">École</label><input id="settingsSchool" value="${esc(resolvedSchoolDisplayName || '—')}" disabled readonly><small>Rattachement verrouillé — contactez l'administrateur pour toute mutation</small></div>`) : ''}
          <div class="form-group"><label>Province (Région du Nakambé)</label><input value="${esc((getActiveProvince() || {}).label || '—')}" disabled readonly><small>Rattachement verrouillé — contactez l'administrateur pour toute mutation</small></div>
          <div class="form-group"><label>Circonscription (CEB)</label><input value="${esc(getActiveCeb(getActiveProvinceId()) || '—')}" disabled readonly><small>Rattachement verrouillé — contactez l'administrateur pour toute mutation</small></div>
          ${canAssignClass ? `<div class="form-group"><label for="settingsClass">Classe tenue</label><select id="settingsClass" required><option value="">-- Choisir --</option>${classOptions.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></div>` : ''}
          ${canAssignClass ? `<div class="form-group"><label for="settingsDivision">Division / Groupe</label><select id="settingsDivision"><option value="">Classe unique</option><option value="A"${currentDivision === 'A' ? ' selected' : ''}>A</option><option value="B"${currentDivision === 'B' ? ' selected' : ''}>B</option><option value="C"${currentDivision === 'C' ? ' selected' : ''}>C</option></select><small>« Classe unique » affiche « CP1 » ; « A » affiche « CP1 A ».</small></div>` : ''}
          ${isEncadreur ? `<div class="form-group" style="grid-column:1/-1"><label>Écoles encadrées / Zone d'encadrement</label><div id="settingsEncadreeSchools" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px">${schools.map(school => `<label style="display:flex;align-items:center;gap:8px;padding:8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff"><input type="checkbox" name="settingsEncadreeSchool" value="${esc(school.id)}" ${savedEncadreeIds.includes(String(school.id)) ? 'checked' : ''}><span>${esc(school.name)}</span></label>`).join('')}</div></div>` : ''}
          ${isDistrictRole ? `<div class="form-group"><label for="settingsStructure">Structure</label><input id="settingsStructure" value="" readonly></div>` : ''}
          <div class="form-group"><label for="settingsWhatsApp">Contact WhatsApp</label><input id="settingsWhatsApp" type="tel" value="${esc(profile.whatsapp || profile.whatsapp_phone || '')}"></div>
          <div class="form-group settings-signature-field">
            <label>Signature (encre bleue officielle)</label>
            <div id="settingsSignaturePreview">${savedSignature ? signatureImageHTML(savedSignature, 'Signature enregistrée') : '<span class="signature-empty">Aucune signature enregistrée</span>'}</div>
            <button type="button" class="btn secondary" id="settingsSignatureOpen">Signer / Modifier ma signature</button>
          </div>
          ${isStampRole ? `
          <div class="form-group settings-stamp-field" style="grid-column:1/-1">
            <label>Cachet &amp; Signature</label>
            <div class="settings-stamp-layout">
              <div id="settingsStampPreview" class="settings-stamp-preview">${stampHTML(savedStampConfig) || stampSVG(savedStampConfig)}</div>
              <div class="settings-stamp-controls">
                <label class="settings-stamp-toggle"><input type="checkbox" id="settingsStampEnabled" ${savedStampConfig.enabled ? 'checked' : ''}> Activer le cachet sur les documents officiels</label>
                <div class="form-group">
                  <label for="settingsStampTop">Mention haut du cercle</label>
                  <input id="settingsStampTop" value="${esc(savedStampConfig.topText)}" placeholder="CEB">
                </div>
                <div class="form-group">
                  <label for="settingsStampBottom">Nom de l'école bas du cercle</label>
                  <input id="settingsStampBottom" value="${esc(savedStampConfig.bottomText)}" placeholder="Nom de l'école">
                </div>
                <div class="form-group">
                  <label for="settingsStampCenter">Titre au centre : Le Directeur / La Directrice</label>
                  <input id="settingsStampCenter" list="settingsStampCenterOptions" value="${esc(savedStampConfig.centerLabel)}">
                  <datalist id="settingsStampCenterOptions">${stampCenterOptions.map(option => `<option value="${esc(option)}"></option>`).join('')}</datalist>
                </div>
                <div class="form-group">
                  <label for="settingsStampColor">Couleur d'encre</label>
                  <select id="settingsStampColor">${STAMP_COLORS.map(color => `<option value="${esc(color.value)}"${savedStampConfig.color === color.value ? ' selected' : ''}>${esc(color.label)}</option>`).join('')}</select>
                </div>
                <p id="settingsStampStatus" role="status" aria-live="polite"></p>
                <button type="button" class="btn" id="settingsStampSave">💾 Enregistrer le cachet</button>
              </div>
            </div>
          </div>` : ''}
        </div>
        <p id="settingsProfileStatus" role="status" aria-live="polite"></p>
        <div class="settings-actions"><button class="btn" id="settingsProfileSave">Enregistrer mes paramètres</button></div>
      </section>`}
      ${!isSuperAdminSettings && profile.id ? `
      <section class="settings-section" style="border:1px solid #fecaca;background:#fff7f7;border-radius:12px;padding:14px">
        <h4 style="margin-top:0;color:#991b1b">🚪 Affectation hors de la province</h4>
        <p style="color:#475569;line-height:1.5">Si vous êtes affecté(e) hors de la province de Bagré, vous pouvez désactiver votre compte. <strong>Vos élèves, notes et classes sont conservés</strong> ; seule votre affectation de classe est libérée.</p>
        <div class="settings-actions">
          <button type="button" class="btn" id="settingsDeactivateAccount" style="background:#b91c1c;color:#fff;border-color:#991b1b">🚪 Affecté hors de la province — Désactiver mon compte</button>
        </div>
        <p id="settingsDeactivateStatus" role="status" aria-live="polite"></p>
      </section>` : ''}
      <section class="settings-section">
        <h4>Options</h4>
        <div class="settings-profile-grid">
          <div class="form-group">
            <label for="setBg">Arrière-plan</label>
            <select id="setBg">
              <option value="">Bleu Nuit & Sarcelle (Par défaut)</option>
              <option value="emerald">Vert Émeraude & Bleu Lagon</option>
              <option value="royal">Bleu Royal & Turquoise Doux</option>
              <option value="forest">Vert Forêt & Bleu Sarcelle Clair</option>
            </select>
          </div>
          <div class="form-group">
            <label for="setSize">Confort d'affichage</label>
            <select id="setSize">
              <option value="">Standard</option>
              <option value="comfortable">Confortable (texte plus grand)</option>
            </select>
          </div>
        </div>
        <div class="settings-actions"><button class="btn" id="setSave">Enregistrer l'apparence</button></div>
      </section>
      <section class="settings-section">
        <h4>☁️ Sauvegarde de mes données</h4>
        <p style="color:#475569">Générez un classeur Excel (.xlsx) de vos données puis enregistrez-le dans Google Drive.</p>
        <div class="settings-actions">
          <button type="button" class="btn" id="settingsBackupBtn">☁️ Générer et sauvegarder mon pack sur Google Drive</button>
          <a class="btn secondary" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener">📂 Ouvrir Google Drive</a>
        </div>
        <p id="settingsBackupStatus" role="status" aria-live="polite"></p>
      </section>
      <div class="settings-actions">
        <button class="btn secondary" id="setClose">✕ Fermer</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const bgSel = overlay.querySelector('#setBg');
  const sizeSel = overlay.querySelector('#setSize');
  const sexeSel = overlay.querySelector('#settingsSexe');
  const studySel = overlay.querySelector('#settingsStudy');
  const emploiSel = overlay.querySelector('#settingsEmploi');
  const schoolSel = overlay.querySelector('#settingsSchool');
  const classSel = overlay.querySelector('#settingsClass');
  if (bgSel) bgSel.value = s.bg || '';
  if (sizeSel) sizeSel.value = s.size || '';
  if (sexeSel) sexeSel.value = profile.sexe || profile.gender || '';
  if (studySel) studySel.value = profile.niveau_etude || '';
  if (emploiSel) emploiSel.value = currentEmploi;
  if (schoolSel && isSuperAdminSettings) schoolSel.value = profileSchoolId;
  if (classSel) classSel.value = currentClass;
  const status = overlay.querySelector('#settingsProfileStatus');
  if (schoolsError && status) {
    status.textContent = 'Impossible de charger la liste des écoles : ' + schoolsError.message;
    status.style.color = '#dc2626';
  }
  const closeSettings = () => { overlay.remove(); try { window.__educPopModalState?.(); } catch(_){} };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSettings(); });
  overlay.querySelector('#setClose')?.addEventListener('click', closeSettings);
  try { window.__educPushModalState?.(); } catch(_){}
  const openAccountsPanel = () => {
    overlay.remove();
    if (!isPrincipalAdmin()) { showToast('Accès réservé à l’Administrateur Principal.'); return; }
    openAdminPrincipal();
    setTimeout(() => {
      const card = document.getElementById('accountsCard') || document.getElementById('adminAccounts');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 400);
  };
  overlay.querySelector('#settingsOpenAdmin')?.addEventListener('click', openAccountsPanel);
  overlay.querySelector('#settingsOpenAdminAccounts')?.addEventListener('click', openAccountsPanel);

  const settingsSchoolYearSelect = overlay.querySelector('#settingsSchoolYearSelect');
  const settingsSchoolYearCustom = overlay.querySelector('#settingsSchoolYearCustom');
  const settingsSchoolYearSave = overlay.querySelector('#settingsSchoolYearSave');
  const settingsSchoolYearStatus = overlay.querySelector('#settingsSchoolYearStatus');
  const syncSettingsSchoolYearCustom = () => {
    const isCustom = settingsSchoolYearSelect && settingsSchoolYearSelect.value === '__custom__';
    if (settingsSchoolYearCustom) {
      settingsSchoolYearCustom.style.display = isCustom ? '' : 'none';
      settingsSchoolYearCustom.required = !!isCustom;
    }
  };
  if (settingsSchoolYearSelect) {
    const activeYear = state.activeSchoolYear || DEFAULT_ACTIVE_SCHOOL_YEAR;
    const exists = Array.from(settingsSchoolYearSelect.options).some(option => option.value === activeYear);
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = activeYear;
      opt.textContent = activeYear;
      settingsSchoolYearSelect.insertBefore(opt, settingsSchoolYearSelect.querySelector('option[value="__custom__"]'));
    }
    settingsSchoolYearSelect.value = activeYear;
    settingsSchoolYearSelect.addEventListener('change', syncSettingsSchoolYearCustom);
  }
  syncSettingsSchoolYearCustom();
  if (settingsSchoolYearSave) {
    settingsSchoolYearSave.addEventListener('click', async () => {
      const year = settingsSchoolYearSelect && settingsSchoolYearSelect.value === '__custom__'
        ? (settingsSchoolYearCustom ? settingsSchoolYearCustom.value.trim() : '')
        : (settingsSchoolYearSelect ? settingsSchoolYearSelect.value : '');
      if (!/^\d{4}-\d{4}$/.test(year)) {
        if (settingsSchoolYearStatus) { settingsSchoolYearStatus.textContent = 'Format attendu : AAAA-AAAA (ex. 2026-2027).'; settingsSchoolYearStatus.style.color = '#b91c1c'; }
        return;
      }
      settingsSchoolYearSave.disabled = true;
      const { data, error } = await supabase.rpc('admin_set_school_year', { p_year: year });
      if (error) {
        if (settingsSchoolYearStatus) { settingsSchoolYearStatus.textContent = `Échec : ${error.message}`; settingsSchoolYearStatus.style.color = '#b91c1c'; }
        settingsSchoolYearSave.disabled = false;
        return;
      }
      const activeYear = data || year;
      state.activeSchoolYear = activeYear;
      try { localStorage.setItem('educ_ceb_active_school_year', activeYear); } catch (e) {}
      try {
        const { error: anneesError } = await supabase.from('annees_scolaires').upsert({ year: activeYear, is_active: true }, { onConflict: 'year' });
        if (anneesError) console.warn('annees_scolaires indisponible :', anneesError.message);
      } catch (e) { console.warn(e); }
      if (settingsSchoolYearStatus) { settingsSchoolYearStatus.textContent = `Année active : ${activeYear}`; settingsSchoolYearStatus.style.color = '#15803d'; }
      settingsSchoolYearSave.disabled = false;
      if (settingsSchoolYearSelect) {
        const exists2 = Array.from(settingsSchoolYearSelect.options).some(option => option.value === activeYear);
        if (!exists2) {
          const opt = document.createElement('option');
          opt.value = activeYear;
          opt.textContent = activeYear;
          settingsSchoolYearSelect.insertBefore(opt, settingsSchoolYearSelect.querySelector('option[value="__custom__"]'));
        }
        settingsSchoolYearSelect.value = activeYear;
        syncSettingsSchoolYearCustom();
      }
      showToast('Année scolaire activée : ' + activeYear);
    });
  }

  overlay.querySelector('#settingsSignatureOpen')?.addEventListener('click', () => {
    const signatureOverlay = document.createElement('div');
    signatureOverlay.id = 'signatureModalOverlay';
    signatureOverlay.className = 'app-modal-overlay open';
    signatureOverlay.style.cssText = 'position:fixed;inset:0;z-index:12050;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px';
    signatureOverlay.innerHTML = `
      <section id="signatureModal" role="dialog" aria-modal="true" aria-labelledby="signatureModalTitle">
        <div class="signature-modal-heading">
          <div>
            <h4 id="signatureModalTitle">Ma signature</h4>
            <p>Signez dans la zone blanche avec votre doigt ou votre souris — encre bleue officielle.</p>
          </div>
          <button type="button" class="signature-close btn secondary" aria-label="Fermer" style="min-width:auto;padding:6px 10px">✕ Fermer</button>
        </div>
        <div class="signature-pad-shell">
          <canvas id="signatureCanvas" class="signature-canvas" aria-label="Zone de signature tactile"></canvas>
        </div>
        <p id="signatureSaveStatus" role="status" aria-live="polite"></p>
        <div class="signature-modal-actions">
          <button type="button" class="btn secondary" id="signatureClear">Effacer</button>
          <button type="button" class="btn" id="signatureValidate">Valider la signature</button>
        </div>
      </section>`;
    overlay.appendChild(signatureOverlay);
    try { window.__educPushModalState?.(); } catch(_){} 
    const closeSig = () => { signatureOverlay.remove(); try { window.__educPopModalState?.(); } catch(_){} };
    signatureOverlay.addEventListener('click', (e) => { if (e.target === signatureOverlay) closeSig(); });
    const canvas = signatureOverlay.querySelector('#signatureCanvas');
    const context = canvas.getContext('2d');
    const canvasRatio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * canvasRatio);
    canvas.height = Math.round(rect.height * canvasRatio);
    context.scale(canvasRatio, canvasRatio);
    context.lineWidth = 2.8;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = OFFICIAL_BLUE;
    let drawing = false;
    let hasInk = false;
    const pointFrom = (x, y) => {
      const bounds = canvas.getBoundingClientRect();
      return { x: x - bounds.left, y: y - bounds.top };
    };
    const beginAt = (point) => {
      drawing = true;
      context.beginPath();
      context.moveTo(point.x, point.y);
    };
    const drawAt = (point) => {
      if (!drawing) return;
      context.lineTo(point.x, point.y);
      context.stroke();
      hasInk = true;
    };
    const endDrawing = () => { drawing = false; };
    canvas.addEventListener('mousedown', event => beginAt(pointFrom(event.clientX, event.clientY)));
    canvas.addEventListener('mousemove', event => drawAt(pointFrom(event.clientX, event.clientY)));
    canvas.addEventListener('mouseup', endDrawing);
    canvas.addEventListener('mouseleave', endDrawing);
    canvas.addEventListener('touchstart', event => {
      event.preventDefault();
      const touch = event.changedTouches[0];
      beginAt(pointFrom(touch.clientX, touch.clientY));
    }, { passive: false });
    canvas.addEventListener('touchmove', event => {
      event.preventDefault();
      const touch = event.changedTouches[0];
      drawAt(pointFrom(touch.clientX, touch.clientY));
    }, { passive: false });
    canvas.addEventListener('touchend', event => {
      event.preventDefault();
      endDrawing();
    }, { passive: false });
    canvas.addEventListener('touchcancel', endDrawing);

    signatureOverlay.querySelector('.signature-close').addEventListener('click', closeSig);
    signatureOverlay.addEventListener('click', event => {
      if (event.target === signatureOverlay) closeSig();
    });
    signatureOverlay.querySelector('#signatureClear').addEventListener('click', () => {
      context.clearRect(0, 0, rect.width, rect.height);
      hasInk = false;
    });
    signatureOverlay.querySelector('#signatureValidate').addEventListener('click', async event => {
      const validateButton = event.currentTarget;
      const signatureStatus = signatureOverlay.querySelector('#signatureSaveStatus');
      if (!hasInk) {
        signatureStatus.textContent = 'Veuillez signer avant de valider.';
        signatureStatus.style.color = '#dc2626';
        return;
      }
      const userId = state.user && state.user.id ? state.user.id : profile.id;
      if (!userId) {
        signatureStatus.textContent = 'Identifiant utilisateur introuvable.';
        signatureStatus.style.color = '#dc2626';
        return;
      }
      validateButton.disabled = true;
      signatureStatus.textContent = 'Compression et enregistrement de la signature…';
      signatureStatus.style.color = '#475569';
      try {
        const compressed = compressSignatureCanvas(canvas);
        const signatureUrl = compressed.dataUrl;
        if (!isSignatureDataUrl(signatureUrl)) throw new Error('La signature générée est invalide.');
        const sizeKb = Math.max(1, Math.round(compressed.bytes / 1024));
        if (isDemoMode) {
          const accounts = demoGetAccounts();
          const accountIndex = accounts.findIndex(item => item.id === userId);
          if (accountIndex < 0) throw new Error('Profil local introuvable.');
          accounts[accountIndex] = { ...accounts[accountIndex], signature_url: signatureUrl };
          demoSaveAccounts(accounts);
        } else {
          const { data: existingProfile, error: lookupError } = await supabase
            .from('profiles')
            .select('id')
            .eq('id', userId)
            .maybeSingle();
          if (lookupError) throw lookupError;
          if (existingProfile) {
            const { error: updateError } = await supabase
              .from('profiles')
              .update({ signature_url: signatureUrl })
              .eq('id', userId);
            if (updateError) throw updateError;
          } else {
            if (!profile.role) throw new Error('Le rôle du profil est manquant.');
            const { error: insertError } = await supabase
              .from('profiles')
              .insert({
                id: userId,
                role: profile.role,
                identifiant: profile.identifiant || (state.user && state.user.email) || userId,
                signature_url: signatureUrl
              });
            if (insertError) throw insertError;
          }
        }
        localStorage.setItem(signatureStorageKey(userId), signatureUrl);
        savedSignature = signatureUrl;
        if (state.realProfile && state.realProfile.id === userId) {
          state.realProfile = { ...state.realProfile, signature_url: signatureUrl };
        }
        if (state.profile && state.profile.id === userId) {
          state.profile = { ...state.profile, signature_url: signatureUrl };
        }
        if (state.preview && state.profile) state.preview = { ...state.preview, signature_url: signatureUrl };
        const preview = overlay.querySelector('#settingsSignaturePreview');
        preview.innerHTML = signatureImageHTML(signatureUrl, 'Signature enregistrée');
        signatureStatus.textContent = `Signature enregistrée (${sizeKb} Ko, compressée).`;
        signatureStatus.style.color = '#15803d';
        showToast(`Signature enregistrée (${sizeKb} Ko).`);
        signatureOverlay.remove();
        render();
      } catch (error) {
        console.error('Impossible d’enregistrer la signature.', error);
        signatureStatus.textContent = error && error.message ? error.message : String(error);
        signatureStatus.style.color = '#dc2626';
      } finally {
        validateButton.disabled = false;
      }
    });
  });
  if (isStampRole) {
    const stampEnabledInput = overlay.querySelector('#settingsStampEnabled');
    const stampCenterInput = overlay.querySelector('#settingsStampCenter');
    const stampTopInput = overlay.querySelector('#settingsStampTop');
    const stampBottomInput = overlay.querySelector('#settingsStampBottom');
    const stampColorInput = overlay.querySelector('#settingsStampColor');
    const stampPreview = overlay.querySelector('#settingsStampPreview');
    const stampStatus = overlay.querySelector('#settingsStampStatus');
    const stampSaveButton = overlay.querySelector('#settingsStampSave');
    const readStampConfig = () => normalizedStampConfig({
      enabled: stampEnabledInput.checked,
      topText: stampTopInput.value.trim() || savedStampConfig.topText,
      centerLabel: stampCenterInput.value.trim() || savedStampConfig.centerLabel,
      bottomText: stampBottomInput.value.trim() || savedStampConfig.bottomText,
      color: stampColorInput.value || savedStampConfig.color
    });
    const refreshStampPreview = () => {
      stampPreview.innerHTML = stampSVG({ ...readStampConfig(), role: profileRole, schoolName: schoolNameForStamp });
      stampPreview.style.opacity = stampEnabledInput.checked ? '1' : '0.45';
    };
    [stampEnabledInput, stampCenterInput, stampTopInput, stampBottomInput, stampColorInput].forEach(input => {
      input.addEventListener('input', refreshStampPreview);
      input.addEventListener('change', refreshStampPreview);
    });
    let stampCenterTouched = false;
    stampCenterInput.addEventListener('input', () => { stampCenterTouched = true; });
    overlay.querySelector('#settingsSexe')?.addEventListener('change', event => {
      if (stampCenterTouched) return;
      stampCenterInput.value = defaultStampConfig(profileRole, { sexe: event.target.value, ceb: schoolCebForStamp }, schoolNameForStamp).centerLabel;
      refreshStampPreview();
    });
    stampSaveButton?.addEventListener('click', async () => {
      const userId = state.user && state.user.id ? state.user.id : profile.id;
      if (!userId) {
        stampStatus.textContent = 'Identifiant utilisateur introuvable.';
        stampStatus.style.color = '#dc2626';
        return;
      }
      const config = readStampConfig();
      stampSaveButton.disabled = true;
      stampStatus.textContent = 'Enregistrement du cachet…';
      stampStatus.style.color = '#475569';
      try {
        await persistStampConfig(userId, config);
        const stampFields = {
          stamp_enabled: config.enabled,
          stamp_center_label: config.centerLabel,
          stamp_top_text: config.topText,
          stamp_config: JSON.stringify(config)
        };
        if (state.realProfile && state.realProfile.id === userId) {
          state.realProfile = { ...state.realProfile, ...stampFields };
        }
        if (state.profile && state.profile.id === userId) {
          state.profile = { ...state.profile, ...stampFields };
        }
        stampStatus.textContent = 'Cachet enregistré (paramètres légers, aucune image).';
        stampStatus.style.color = '#15803d';
        showToast('Cachet enregistré.');
        refreshStampPreview();
      } catch (error) {
        stampStatus.textContent = error && error.message ? error.message : String(error);
        stampStatus.style.color = '#dc2626';
      } finally {
        stampSaveButton.disabled = false;
      }
    });
  }

  overlay.querySelector('#settingsProfileSave')?.addEventListener('click', async (event) => {
    const saveButton = event.currentTarget;
    if (isEncadreur && schoolsError) {
      status.textContent = 'Impossible d’enregistrer les écoles encadrées car la liste est indisponible : ' + (schoolsError.message || schoolsError);
      status.style.color = '#dc2626';
      return;
    }
    const nomValue = overlay.querySelector('#settingsNom').value.trim();
    const prenomValue = overlay.querySelector('#settingsPrenom').value.trim();
    const sexeValue = sexeSel.value;
    const emploiValue = normalizeEmployment(emploiSel.value, profileRole);
    if (!nomValue || !prenomValue || !['M', 'F'].includes(sexeValue) || !emploiValue || (canAssignClass && !classSel.value)) {
      status.textContent = 'Veuillez renseigner le nom, le prénom, le sexe, un emploi valide et la classe tenue si nécessaire.';
      status.style.color = '#dc2626';
      return;
    }
    const userId = state.user && state.user.id ? state.user.id : profile.id;
    if (!userId) {
      status.textContent = 'Identifiant utilisateur introuvable.';
      status.style.color = '#dc2626';
      return;
    }
    const whatsappValue = overlay.querySelector('#settingsWhatsApp').value.trim();
    let schoolId = isSchoolRole && schoolSel && isSuperAdminSettings ? (schoolSel.value || null) : (profile.ecole_id || profile.school_id || null);
    let school = schools.find(item => String(item.id) === String(schoolId)) || null;
    const classLevel = classSel ? (classSel.value || null) : null;
    const shouldLinkClass = canAssignClass && !!classLevel && classLevel !== 'Aucune';
    const settingsDivision = canAssignClass && overlay.querySelector('#settingsDivision')
      ? (overlay.querySelector('#settingsDivision').value || '').trim().toUpperCase()
      : '';
    const canonicalClassName = classLevel
      ? (settingsDivision && settingsDivision !== 'UNIQUE' ? `${classLevel} ${settingsDivision}` : classLevel)
      : null;
    const directorProfile = profile.role === 'directeur' || !!state.isDualDirector;
    let ecolesEncadrees = isEncadreur
      ? Array.from(overlay.querySelectorAll('input[name="settingsEncadreeSchool"]:checked')).map(input => input.value)
      : [];
    saveButton.disabled = true;
    status.textContent = 'Enregistrement de vos paramètres…';
    status.style.color = '#475569';
    try {
      if (!isDemoMode) {
        if (school && school.isFallback) schoolId = await ensureSchoolId(school.name);
        if (isEncadreur) {
          ecolesEncadrees = await Promise.all(ecolesEncadrees.map(async value => {
            const selectedSchool = schools.find(item => String(item.id) === String(value));
            return selectedSchool && selectedSchool.isFallback
              ? ensureSchoolId(selectedSchool.name)
              : value;
          }));
        }
      }
      school = schools.find(item => String(item.id) === String(schoolId)) || school;
      const structure = isDistrictRole || isEncadreur
        ? ''
        : (school ? school.name : null);
      if (shouldLinkClass && !schoolId) {
        throw new Error('Choisissez une école avant d’affecter une classe.');
      }

      let linkedClass = null;
      let classId = null;
      if (shouldLinkClass) {
        if (isDemoMode) {
          const accounts = demoGetAccounts();
          const account = accounts.find(item => item.id === userId);
          const previousClass = account && account.classRecord;
          linkedClass = previousClass && previousClass.school_id === schoolId && previousClass.level === classLevel
            ? previousClass
            : {
              id: `demo-class-${schoolId}-${canonicalClassName}`,
              name: canonicalClassName,
              level: classLevel,
              division: settingsDivision && settingsDivision !== 'UNIQUE' ? settingsDivision : 'Unique',
              school_id: schoolId,
              titulaire_id: userId,
              titulaire_nom: `${nomValue} ${prenomValue}`.trim(),
              co_titulaires: [userId],
              subjects: defaultSubjects(classLevel)
            };
        } else {
          const { data: existingClasses, error: classLookupError } = await supabase
            .from('classes')
            .select('*')
            .eq('school_id', schoolId)
            .order('created_at', { ascending: true })
            .limit(200);
          if (classLookupError) throw classLookupError;
          const normalizedSettingsDivision = (settingsDivision && settingsDivision !== 'UNIQUE') ? settingsDivision : 'Unique';
          const existingClass = (existingClasses || []).find(cls => {
            const sameCanonicalName = String(cls.name || '').trim().toLowerCase() === String(canonicalClassName || '').trim().toLowerCase();
            const sameLevel = String(cls.level || cls.niveau || '').trim().toLowerCase() === String(classLevel || '').trim().toLowerCase();
            const sameDivision = String(cls.division || 'Unique').trim().toLowerCase() === normalizedSettingsDivision.toLowerCase();
            return sameCanonicalName || (sameLevel && sameDivision);
          }) || null;

          if (existingClass) {
            const coTeachers = Array.isArray(existingClass.co_titulaires) ? existingClass.co_titulaires.map(String) : [];
            const { data: linkedTeachers, error: linkedTeachersError } = await supabase
              .from('class_teachers')
              .select('teacher_id')
              .eq('class_id', existingClass.id);
            if (linkedTeachersError) throw linkedTeachersError;
            const assigned = new Set([
              ...coTeachers,
              ...(linkedTeachers || []).map(row => String(row.teacher_id || ''))
            ].filter(Boolean));
            if (!assigned.has(String(userId)) && assigned.size >= 2) {
              throw new Error('Cette classe compte déjà 2 titulaires. Choisissez une autre classe ou retirez un co-titulaire.');
            }
            assigned.add(String(userId));
            const updatedCoTeachers = Array.from(assigned).slice(0, 2);
            const { error: classUpdateError } = await supabase
              .from('classes')
              .update({ co_titulaires: updatedCoTeachers })
              .eq('id', existingClass.id);
            if (classUpdateError) throw classUpdateError;
            linkedClass = { ...existingClass, co_titulaires: updatedCoTeachers };
          } else {
            const { data: createdClass, error: classInsertError } = await supabase
              .from('classes')
              .insert({
                name: canonicalClassName,
                level: classLevel,
                division: normalizedSettingsDivision,
                school_id: schoolId,
                titulaire_id: userId,
                titulaire_nom: `${nomValue} ${prenomValue}`.trim(),
                co_titulaires: [userId],
                year: state.activeSchoolYear || '2026-2027',
                subjects: defaultSubjects(classLevel)
              })
              .select('*')
              .single();
            if (classInsertError) throw classInsertError;
            linkedClass = createdClass;
          }

        }
        classId = linkedClass.id;
      }

      const fullName = `${prenomValue} ${nomValue}`.trim();
      const nomComplet = `${nomValue} ${prenomValue}`.trim();
      const classTenue = canAssignClass ? canonicalClassName : null;
      const classNiveau = canAssignClass && classLevel ? classLevel : null;
      const legacyPhone = whatsappValue || profile.whatsapp_phone || '';
      const stampConfig = isStampRole ? normalizedStampConfig({
        enabled: overlay.querySelector('#settingsStampEnabled').checked,
        centerLabel: overlay.querySelector('#settingsStampCenter').value.trim() || savedStampConfig.centerLabel,
        topText: overlay.querySelector('#settingsStampTop').value.trim() || savedStampConfig.topText,
        bottomText: overlay.querySelector('#settingsStampBottom').value.trim() || savedStampConfig.bottomText,
        color: overlay.querySelector('#settingsStampColor').value || savedStampConfig.color
      }) : null;
      const stampProfileFields = stampConfig ? {
        stamp_enabled: stampConfig.enabled,
        stamp_center_label: stampConfig.centerLabel,
        stamp_top_text: stampConfig.topText,
        stamp_config: JSON.stringify(stampConfig)
      } : {};
      const profilePayload = {
        matricule: overlay.querySelector('#settingsMatricule').value.trim() || null,
        nom: nomValue,
        prenom: prenomValue,
        nom_complet: nomComplet,
        sexe: sexeValue,
        date_naissance: overlay.querySelector('#settingsBirth').value || null,
        niveau_etude: studySel.value || null,
        emploi: emploiValue,
        fonction: currentFonction,
        date_prise_service_ceb: overlay.querySelector('#settingsServiceDate').value || null,
        lieu_travail: (overlay.querySelector('#settingsLieuTravail') && overlay.querySelector('#settingsLieuTravail').value) || currentLieuTravail,
        ecole_id: schoolId,
        ecole_nom: school ? school.name : (schoolId ? profile.ecole_nom || null : null),
        classe_id: classId,
        classe_nom: canAssignClass ? canonicalClassName : null,
        classe_niveau: classNiveau,
        classe_tenue: classTenue,
        division_classe: canAssignClass ? (settingsDivision && settingsDivision !== 'UNIQUE' ? settingsDivision : null) : null,
        ecoles_encadrees: ecolesEncadrees,
        followed_schools: ecolesEncadrees,
        structure,
        whatsapp: whatsappValue || null,
        telephone: whatsappValue || null,
        signature_url: savedSignature || null,
        full_name: fullName,
        gender: sexeValue,
        school_id: schoolId,
        class_id: classId,
        whatsapp_phone: legacyPhone
      };

      if (isDemoMode) {
        const accounts = demoGetAccounts();
        const accountIndex = accounts.findIndex(item => item.id === userId);
        if (accountIndex < 0) throw new Error('Profil local introuvable.');
        accounts[accountIndex] = {
          ...accounts[accountIndex],
          ...profilePayload,
          ...stampProfileFields,
          fullName,
          schoolId,
          schoolName: school ? school.name : '',
          ecolesEncadrees,
          followedSchools: ecolesEncadrees,
          structure,
          classId,
          classLevel: classNiveau,
          classRecord: linkedClass,
          classeTenue: classTenue,
          classeNiveau: classNiveau,
          whatsappPhone: legacyPhone
        };
        demoSaveAccounts(accounts);
      } else {
        const { data: existingProfile, error: lookupError } = await supabase
          .from('profiles')
          .select('id')
          .eq('id', userId)
          .maybeSingle();
        if (lookupError) throw lookupError;
        if (existingProfile) {
          const { error: updateError } = await supabase
            .from('profiles')
            .update(profilePayload)
            .eq('id', userId);
          if (updateError) throw updateError;
        } else {
          if (!profile.role) throw new Error('Le rôle du profil est manquant.');
          const { error: insertError } = await supabase
            .from('profiles')
            .insert({
              ...profilePayload,
              id: userId,
              role: profile.role,
              identifiant: profile.identifiant || (state.user && state.user.email) || userId
            });
          if (insertError) throw insertError;
        }
      }

      if (stampConfig) {
        await persistStampConfig(userId, stampConfig);
      }

      if (linkedClass && !isDemoMode) {
        // Changement de classe : retirer d'abord l'ancien lien du titulaire,
        // puis rattacher uniquement la classe active (maximum 2 co-titulaires).
        const { error: unlinkError } = await supabase
          .from('class_teachers')
          .delete()
          .eq('teacher_id', userId)
          .neq('class_id', linkedClass.id);
        if (unlinkError) throw unlinkError;
        const { error: teacherLinkError } = await supabase
          .from('class_teachers')
          .upsert(
            { class_id: linkedClass.id, teacher_id: userId },
            { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
          );
        if (teacherLinkError) throw teacherLinkError;
      }

      try {
        localStorage.setItem(ENCADREUR_SCHOOLS_STORAGE_PREFIX + userId, JSON.stringify(ecolesEncadrees));
      } catch (storageError) {
        console.warn('Impossible de sauvegarder localement les écoles encadrées.', storageError);
      }

      const updatedProfile = { ...profile, id: userId, ...profilePayload, ...stampProfileFields };
      if (state.realProfile && state.realProfile.id === userId) state.realProfile = updatedProfile;
      if (state.preview && state.realProfile) {
        const previewName = (state.profile || {}).full_name;
        state.profile = {
          ...(state.profile || {}),
          ...updatedProfile,
          role: state.preview.role,
          full_name: previewName
        };
        state.preview = { ...state.preview, schoolId, classId };
      } else {
        state.profile = updatedProfile;
      }
      const wasDirectorClassMode = directorProfile && state.profile.role === 'titulaire';
      state.isDualDirector = directorProfile && !!classId;
      if (wasDirectorClassMode && !classId) {
        state.profile = { ...state.profile, role: 'directeur' };
        state.view = 'directeur';
      }
      state.ecole = school;
      state.classe = linkedClass;
      if (school && !state.schools.some(item => item.id === school.id)) state.schools = [...state.schools, school];
      if (linkedClass && !state.classes.some(item => item.id === linkedClass.id)) state.classes = [...state.classes, linkedClass];
      const brand = document.querySelector('.role-brand span');
      if (brand) {
        const roleNames = { titulaire: 'Titulaire', directeur: 'Directeur', encadreur: 'Encadreur', chef_ceb: 'Chef CEB', chef_personnel: 'Chef du Personnel', statisticien: 'Statisticien', responsable_examens: 'Responsable des Examens et Concours' };
        const currentProfile = state.profile || {};
        brand.textContent = `${roleNames[currentProfile.role] || 'Utilisateur'} — ${currentProfile.full_name || ''}`;
      }
      status.textContent = 'Paramètres enregistrés.';
      status.style.color = '#15803d';
      render();
      showToast('Paramètres enregistrés.');
    } catch (error) {
      console.error('Impossible d’enregistrer le profil.', error);
      status.textContent = error && error.message ? error.message : String(error);
      status.style.color = '#dc2626';
    } finally {
      saveButton.disabled = false;
    }
  });
  overlay.querySelector('#settingsDeactivateAccount')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const targetProfile = state.realProfile || state.profile || {};
    const profileId = targetProfile.id;
    const deactivateStatus = overlay.querySelector('#settingsDeactivateStatus');
    if (!profileId) {
      if (deactivateStatus) {
        deactivateStatus.textContent = 'Impossible d’identifier votre compte. Réessayez après reconnexion.';
        deactivateStatus.style.color = '#b91c1c';
      }
      return;
    }
    const confirmed = window.confirm(
      'Confirmez-vous la désactivation de votre compte suite à votre affectation hors de la province ?\n\n' +
      'Vos élèves, notes et classes restent intacts. Seule votre affectation de classe sera libérée. ' +
      'Vous pourrez demander la réactivation à votre Directeur ou à l’Administrateur.'
    );
    if (!confirmed) return;
    button.disabled = true;
    button.textContent = 'Désactivation en cours…';
    try {
      const result = await deactivateAccount(isDemoMode ? null : supabase, profileId, { releaseClass: !isDemoMode });
      if (!result.status.ok) throw new Error('La désactivation du compte n’a pas été confirmée.');
      if (!result.released.ok) {
        const detail = result.released.error && result.released.error.message
          ? ` ${result.released.error.message}`
          : '';
        if (deactivateStatus) {
          deactivateStatus.textContent = `Compte désactivé, mais la libération de l’affectation n’a pas été confirmée.${detail}`;
          deactivateStatus.style.color = '#b91c1c';
        }
        showToast('Compte désactivé, mais l’affectation de classe n’a pas été libérée. Contactez l’Administrateur.', 10000);
        setTimeout(() => { try { window.logout(); } catch (_) {} }, 900);
        return;
      }
      markLocalAccountDeactivated(profileId, true);
      if (isDemoMode) {
        const accounts = demoGetAccounts();
        const index = accounts.findIndex(account => String(account.id) === String(profileId));
        if (index >= 0) {
          accounts[index] = { ...accounts[index], statut: 'inactif', is_active: false, est_actif: false };
          demoSaveAccounts(accounts);
        }
      }
      if (deactivateStatus) {
        deactivateStatus.textContent = '✅ Compte désactivé. Vos élèves, notes et classes sont conservés.';
        deactivateStatus.style.color = '#15803d';
      }
      showToast('Votre compte a été désactivé. Contactez votre Directeur ou l’Administrateur pour le réactiver.', 8000);
      setTimeout(() => { try { window.logout(); } catch (_) {} }, 900);
    } catch (error) {
      console.error('Impossible de désactiver le compte :', error);
      if (deactivateStatus) {
        deactivateStatus.textContent = 'Échec de la désactivation : ' + (error && error.message ? error.message : String(error));
        deactivateStatus.style.color = '#b91c1c';
      }
      button.disabled = false;
      button.textContent = '🚪 Affecté hors de la province — Désactiver mon compte';
    }
  });
  overlay.querySelector('#setSave').addEventListener('click', () => {
    const next = { bg: (bgSel && bgSel.value) || '', size: (sizeSel && sizeSel.value) || '' };
    saveSettings(next);
    applySettings();
    overlay.remove();
    showToast('Paramètres enregistrés.');
  });
  overlay.querySelector('#settingsBackupBtn')?.addEventListener('click', () => openBackupModal());
  } catch (error) {
    console.error('openSettings error:', error);
    try { showToast('Impossible d\'ouvrir les Paramètres : ' + (error && error.message ? error.message : error)); } catch (_) {}
  }
}

function initSettings() {
  applySettings();
  const oldButton = document.getElementById('settingsBtn');
  if (oldButton) oldButton.remove();
}

function insertBeforeSafe(parent, node, reference) {
  if (!parent || !node) return;
  if (node.parentNode === parent) return;
  if (reference && reference.parentNode === parent) parent.insertBefore(node, reference);
  else parent.appendChild(node);
}

function mountSettingsButton() {
  const roleHeader = document.querySelector('.role-topbar');
  const header = roleHeader || document.querySelector('.topbar');
  if (!header) return;
  const roleLayout = header.closest('.role-layout');
  const roleBrand = roleLayout && roleLayout.querySelector('.role-brand');
  if (roleBrand) roleBrand.remove();

  if (roleHeader) {
    const heading = roleHeader.querySelector('h1');
    const subtitle = roleHeader.querySelector('p');
    const profile = state.realProfile || state.profile || {};
    const roleLabels = {
      titulaire: 'Titulaire',
      directeur: 'Directeur',
      encadreur: 'Encadreur',
      chef_ceb: 'Chef de la CEB',
      chef_personnel: 'Chef du Personnel',
      statisticien: 'Statisticien',
      responsable_examens: 'Responsable des Examens et Concours',
      super_admin: 'Administrateur Principal'
    };
    if (heading && subtitle) {
      const headingContainer = heading.parentElement;
      let brand = roleHeader.querySelector('.role-header-brand');
      if (!brand) {
        brand = document.createElement('div');
        brand.className = 'role-header-brand';
        const brandTitle = document.createElement('strong');
        const identity = document.createElement('span');
        const cebSource = [
          profile.ceb_nom,
          profile.ceb,
          /^CEB\b/i.test(String(profile.structure || '')) ? profile.structure : '',
          state.school?.ceb_nom,
          state.school?.ceb
        ].map(v => String(v || '').trim()).find(Boolean) || '';
        brandTitle.textContent = cebSource ? `Éduc' ${cebSource}` : "Éduc' Nakambé";
        try { applyBrandingForProfile(profile); } catch (_) {}
        identity.textContent = `${profile.full_name || 'Utilisateur'}`;
        brand.append(brandTitle, identity);
        insertBeforeSafe(roleHeader, brand, headingContainer);
      }
      if (headingContainer) headingContainer.classList.add('role-page-heading');
    }

    const pageActions = roleHeader.querySelector('.top-actions');
    const roleMain = roleLayout && roleLayout.querySelector('.role-main');
    if (pageActions && roleMain) {
      pageActions.classList.add('role-page-actions');
      insertBeforeSafe(roleMain, pageActions, roleMain.firstChild);
    }
  }

  let actions = roleHeader
    ? header.querySelector('.account-header-actions')
    : header.querySelector('.topbar-right');
  if (!actions) {
    actions = document.createElement('div');
    header.appendChild(actions);
  }
  actions.classList.add('account-header-actions');

  const oldBadge = header.querySelector('.user-badge');
  if (oldBadge) oldBadge.remove();

  let settingsButton = actions.querySelector('[data-action="open-settings"]');
  if (!settingsButton) {
    settingsButton = document.createElement('button');
    settingsButton.type = 'button';
    settingsButton.className = 'btn-settings';
    settingsButton.dataset.action = 'open-settings';
    settingsButton.onclick = function (e) { e.preventDefault(); try { openSettings(); } catch (err) { console.error('openSettings error:', err); } };
  }
  settingsButton.onclick = function (e) { e.preventDefault(); try { openSettings(); } catch (err) { console.error('openSettings error:', err); } };
  settingsButton.textContent = '⚙️ Paramètres';

  let backupButton = actions.querySelector('[data-action="quick-backup"]');
  if (!backupButton) {
    backupButton = document.createElement('button');
    backupButton.type = 'button';
    backupButton.className = 'btn-settings';
    backupButton.dataset.action = 'quick-backup';
    backupButton.addEventListener('click', () => openBackupModal());
    insertBeforeSafe(actions, backupButton, settingsButton);
  }
  backupButton.textContent = '💾 Sauvegarder';

  let logoutButton = actions.querySelector('.btn-logout') ||
    document.querySelector('.btn-logout') ||
    header.querySelector('.topbar-left button[onclick*="logout"]');
  if (!logoutButton) {
    logoutButton = document.createElement('button');
    logoutButton.type = 'button';
    logoutButton.className = 'btn-logout';
    logoutButton.addEventListener('click', () => window.logout());
    actions.appendChild(logoutButton);
  } else {
    logoutButton.className = 'btn-logout';
    actions.appendChild(logoutButton);
    const footer = logoutButton.closest('.role-footer');
    if (footer) footer.remove();
    const oldLeftActions = logoutButton.closest('.topbar-left');
    if (oldLeftActions && !oldLeftActions.children.length) oldLeftActions.remove();
  }
  logoutButton.textContent = '🚪 Quitter';
  insertBeforeSafe(actions, settingsButton, logoutButton || null);
  mountProvinceBadge(actions, backupButton || settingsButton || logoutButton || null);
}

/** Badge discret : province et CEB actives dans l'en-tête connecté. */
function mountProvinceBadge(actions, reference) {
  if (!actions) return;
  const province = getActiveProvince();
  const profile = state.realProfile || state.profile || {};
  let badge = document.getElementById('nakambeProvinceBadge');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'nakambeProvinceBadge';
    badge.className = 'nakambe-province-badge';
    badge.style.cssText = 'display:inline-flex;align-items:center;padding:4px 8px;border-radius:999px;background:#f1f5f9;border:1px solid #cbd5e1;color:#334155;font-size:11px;font-weight:600;white-space:nowrap';
    badge.title = 'Province et CEB actives (Région du Nakambé)';
  }
  const paint = cebName => {
    const ceb = String(cebName || '').trim();
    badge.textContent = `Nakambé • ${province.name}${ceb ? ' — ' + ceb : ''}`;
    if (ceb) {
      try {
        if (isValidCeb(province.id, ceb)) setActiveCeb(ceb, province.id);
        else applyCebIdentity(ceb);
      } catch (_) {}
    }
  };
  let cebLabel = '';
  const structure = String(profile.structure || '').trim();
  if (/^CEB\b/i.test(structure)) cebLabel = structure;
  else if (profile.ceb_nom) cebLabel = String(profile.ceb_nom).trim();
  else if (profile.ceb) cebLabel = String(profile.ceb).trim();
  paint(cebLabel);
  insertBeforeSafe(actions, badge, reference);
  const schoolId = profile.school_id || profile.ecole_id;
  if (!cebLabel && schoolId && !isDemoMode) {
    const fillFromSchool = async () => {
      let { data, error } = await supabase.from('schools').select('ceb_nom,ceb').eq('id', schoolId).maybeSingle();
      if (error && /column/i.test(error.message || '')) {
        ({ data } = await supabase.from('schools').select('ceb').eq('id', schoolId).maybeSingle());
      }
      const found = data && (data.ceb_nom || data.ceb);
      const normalized = String(found || '').trim();
      if (normalized && normalized.toUpperCase() !== 'ARCHIVE') {
        paint(normalized);
      }
    };
    try { fillFromSchool().catch(() => {}); } catch (_) {}
  }
}

function isPrincipalAdmin() {
  return !isDemoMode && (
    state.authenticatedAppRole === 'super_admin' ||
    state.authenticatedRole === 'super_admin' ||
    state.profile?.role === 'super_admin'
  );
}

function openAdminPrincipal() {
  if (!isPrincipalAdmin()) return;
  if (state.preview) {
    state.preview = null;
    state.profile = state.realProfile;
    state.realProfile = null;
  }
  state.view = 'admin-principal';
  render();
}

// ---------------------------------------------------------------------------
// Mode Aperçu Concepteur (super-admin) : basculer instantanément entre les vues
// de tous les rôles, avec un sélecteur d'école / classe, sans se déconnecter.
// ---------------------------------------------------------------------------
const PREVIEW_ROLES = [
  ['titulaire', '👨‍🏫 Titulaire'],
  ['directeur', '🏫 Directeur'],
  ['encadreur', '🧭 Encadreur'],
  ['chef_ceb', '🏛️ Chef CEB'],
  ['chef_personnel', '👥 Chef du Personnel'],
  ['statisticien', '📊 Statisticien'],
  ['responsable_examens', '🎓 Responsable Examens']
];

let previewBarEl = null;

function removePreviewBar() {
  if (previewBarEl) {
    previewBarEl.remove();
    previewBarEl = null;
  }
}

function viewForRole(role) {
  return {
    titulaire: 'titulaire',
    directeur: 'directeur',
    encadreur: 'encadreur',
    chef_ceb: 'chef-ceb',
    chef_personnel: 'chef-personnel',
    statisticien: 'statisticien',
    responsable_examens: 'responsable-examens',
    agent_bureau_ceb: 'agent-bureau-ceb'
  }[role] || 'dashboard';
}

function initPreviewBar() {
  if (previewBarEl || !isPrincipalAdmin()) return;
  previewBarEl = document.createElement('div');
  previewBarEl.id = 'previewBar';
  previewBarEl.setAttribute('aria-label', 'Outils de l’Administrateur Principal');
  document.body.prepend(previewBarEl);
  renderPreviewBar();
}

let previewSchoolsCache = null;

async function renderPreviewBar() {
  if (!previewBarEl) return;
  let schools = previewSchoolsCache || mergeSchoolChoices();
  if (!previewSchoolsCache) {
    try {
      const r = await supabase.from('schools').select('id,name,ceb').order('name');
      schools = mergeSchoolChoices(r.data || []);
      previewSchoolsCache = schools;
    } catch (e) {
      schools = mergeSchoolChoices();
    }
  }

  previewBarEl.innerHTML = `
    <strong style="color:#a78bfa;white-space:nowrap">🛡️ ADMIN PRINCIPAL</strong>
    ${PREVIEW_ROLES.map(([r, l]) => `<button class="pv-role" data-role="${r}" style="background:#1f2937;color:#fff;border:1px solid #374151;border-radius:6px;padding:6px 10px;font-weight:600;cursor:pointer">${l}</button>`).join('')}
    <span style="flex:1"></span>
    <select id="pvSchool" style="background:#1f2937;color:#fff;border:1px solid #374151;border-radius:6px;padding:6px">
      <option value="">Toutes les écoles</option>
      ${schools.map(s => `<option value="${esc(s.id)}" data-fallback="${s.isFallback ? 'true' : 'false'}" ${s.isFallback ? 'disabled' : ''}>${esc(s.name)}</option>`).join('')}
    </select>
    <select id="pvClass" style="background:#1f2937;color:#fff;border:1px solid #374151;border-radius:6px;padding:6px">
      <option value="">Toutes les classes</option>
    </select>
    <button id="pvAccounts" style="background:#7c2d12;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-weight:700;cursor:pointer">Gestion des comptes</button>
    <button id="pvExit" style="background:#dc2626;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-weight:700;cursor:pointer">↩ Mon espace</button>
  `;
  previewBarEl.querySelectorAll('.pv-role').forEach(btn => {
    btn.addEventListener('click', () => enterPreview(btn.dataset.role));
  });
  const schoolSel = previewBarEl.querySelector('#pvSchool');
  schoolSel.addEventListener('change', () => loadPreviewClasses(schoolSel.value));
  previewBarEl.querySelector('#pvAccounts').addEventListener('click', openAdminPrincipal);
  previewBarEl.querySelector('#pvExit').addEventListener('click', exitPreview);
}

async function loadPreviewClasses(schoolId) {
  const sel = previewBarEl && previewBarEl.querySelector('#pvClass');
  if (!sel) return;
  if (!schoolId) {
    sel.innerHTML = '<option value="">Toutes les classes</option>';
    return;
  }
  const schoolSelect = previewBarEl.querySelector('#pvSchool');
  if (schoolSelect && schoolSelect.selectedOptions[0]?.dataset.fallback === 'true') {
    sel.innerHTML = '<option value="">Aucune classe enregistrée</option>';
    return;
  }
  let classes = [];
  try {
    const r = await supabase.from('classes').select('id,name,level').eq('school_id', schoolId).order('name');
    classes = r.data || [];
  } catch (e) { classes = []; }
  sel.innerHTML = '<option value="">Toutes les classes</option>' +
    classes.map(c => `<option value="${esc(c.id)}">${esc(formatClassName(c))}</option>`).join('');
}

function enterPreview(role) {
  if (!isPrincipalAdmin()) return;
  if (!state.realProfile) state.realProfile = state.profile || {};
  const schoolId = (previewBarEl && previewBarEl.querySelector('#pvSchool') && previewBarEl.querySelector('#pvSchool').value) || null;
  const classId = (previewBarEl && previewBarEl.querySelector('#pvClass') && previewBarEl.querySelector('#pvClass').value) || null;
  const currentUserId = state.user && state.user.id ? state.user.id : ((state.realProfile || {}).id || null);
  state.preview = { role, schoolId, classId };
  state.profile = {
    id: currentUserId,
    identifiant: (state.realProfile || {}).identifiant || '',
    full_name: '👁 Aperçu',
    role,
    school_id: schoolId,
    class_id: classId,
    followed_schools: schoolId ? [schoolId] : []
  };
  if (previewBarEl) {
    previewBarEl.querySelectorAll('.pv-role').forEach(b => {
      b.style.background = (b.dataset.role === role) ? '#7c3aed' : '#1f2937';
    });
  }
  state.view = viewForRole(role);
  render();
}

function exitPreview() {
  if (!isPrincipalAdmin()) return;
  state.preview = null;
  if (state.realProfile) {
    state.profile = state.realProfile;
    state.realProfile = null;
  }
  if (state.profile) {
    state.view = viewForRole(state.profile.role);
    render();
  }
}

/** CEB reelle du profil connecte (aucune valeur par defaut). */
function resolveProfileCeb(profile) {
  const p = profile || {};
  const structure = String(p.structure || '').trim();
  const candidates = [
    p.ceb_nom,
    p.ceb,
    /^CEB\b/i.test(structure) ? structure : '',
    state.school?.ceb_nom,
    state.school?.ceb
  ];
  return String(candidates.map(v => String(v || '').trim()).find(Boolean) || '').trim();
}

/** Niveau 2 : titre connecte = Éduc' [CEB reelle], sinon Éduc' Nakambé. */
function applyBrandingForProfile(profile) {
  const p = profile || state.realProfile || state.profile || null;
  if (!p) { applyNakambeIdentity(); return ''; }
  const ceb = resolveProfileCeb(p);
  if (ceb) applyCebIdentity(ceb);
  else applyNakambeIdentity();
  return ceb;
}

function renderLoginView() {
  try { applyNakambeIdentity(); } catch (_) {}
  state.view = isAdminEntryRequested() ? 'admin-login' : 'landing';
  render();
}

function isAdminEntryRequested() {
  return new URLSearchParams(window.location.search).get('admin') === '1' ||
    window.location.hash.toLowerCase() === '#admin';
}

async function handleLogin({ identifiant, password, province } = {}) {
  const cleanId = (identifiant || '').trim();
  const cleanPassword = (password || '').trim();
  const isAdminLogin = cleanId.toLowerCase() === ADMIN_MASTER_EMAIL;
  // Synchronisation obligatoire avant signInWithPassword : le client Supabase
  // pointe sur la province réellement affichée (Base 1 Boulgou par défaut).
  const targetProvinceId = (province ? getProvince(province).id : getActiveProvinceId()) || DEFAULT_PROVINCE_ID;
  handleProvinceChange(targetProvinceId);

  if (isDemoMode && !isAdminLogin) {
    const account = demoGetAccounts().find(
      a => a.identifiant === cleanId && a.password === cleanPassword
    );
    if (!account) {
      showToast('Identifiant ou mot de passe incorrect (ou vérifiez que vous avez bien choisi votre province ci-dessus).');
      throw new Error('invalid_credentials');
    }
    if (isAccountDeactivated(account)) {
      showToast(DEACTIVATION_MESSAGE, 10000);
      throw new Error('account_deactivated');
    }
    demoSetSession(account.id);
    applyDemoUser(account);
    showToast('Connexion réussie.');
    return;
  }

  const email = toInternalEmail(cleanId);

  // Isolation stricte par province : la connexion utilise uniquement la base
  // de la province synchronisée ci-dessus (Base 1 Boulgou par défaut).
  const provinces = [getActiveProvinceId()];
  let lastError = null;
  let loginSucceeded = false;
  for (const pid of provinces) {
    const province = getProvince(pid);
    if (pid !== 'boulgou' && !province.usesOwnDatabase) {
      const notConfiguredMessage = `La base Supabase de la province ${province.name} n'est pas configurée. Contactez l'administrateur.`;
      showToast(notConfiguredMessage);
      const notConfiguredError = new Error('province_database_not_configured');
      if (isAdminLogin) notConfiguredError.adminMessage = notConfiguredMessage;
      throw notConfiguredError;
    }
    handleProvinceChange(pid);
    const { error } = await supabase.auth.signInWithPassword({ email, password: cleanPassword });
    if (!error) {
      loginSucceeded = true;
      break;
    }
    lastError = error;
  }
  if (!loginSucceeded) {
    const failureMessage = isAdminLogin
      ? `Code administrateur incorrect pour la province ${getProvince(provinces[0]).name}.`
      : 'Identifiant ou mot de passe incorrect (ou vérifiez que vous avez bien choisi votre province ci-dessus).';
    const technicalMessage = lastError && lastError.message ? ` (${lastError.message})` : '';
    const displayMessage = failureMessage + technicalMessage;
    showToast(displayMessage);
    const loginError = lastError || new Error('invalid_credentials');
    if (isAdminLogin) loginError.adminMessage = displayMessage;
    throw loginError;
  }

  // Charge le profil et la CEB exacte après connexion réussie
  try {
    await loadProfile();
  } catch (profileError) {
    console.warn('Chargement du profil post-connexion :', profileError);
  }
  try {
    const realCeb = resolveProfileCeb(state.profile);
    if (realCeb) {
      const province = getActiveProvince();
      if (province && isValidCeb(province.id, realCeb)) setActiveCeb(realCeb, province.id);
      else applyCebIdentity(realCeb);
    } else {
      applyNakambeIdentity();
    }
  } catch (cebError) {
    console.warn('Application de la CEB impossible :', cebError);
  }
  // L'écouteur d'authentification se charge du routage (routeToDashboard).
  if (state.profile) {
    try {
      if (isSubscriptionExpired(state.profile)) {
        state.renewalRequired = true;
        renderSubscriptionLock(state.profile);
        return;
      }
    } catch (subError) {
      console.warn('Vérification d’abonnement impossible :', subError);
    }
    state.renewalRequired = false;
    try { routeToDashboard(); } catch (routeError) {
      console.warn('Routage impossible :', routeError);
    }
  }

  if (isAdminLogin) {
    try {
      const isSuperAdmin = await verifyPrincipalAdminAccess();
      if (isSuperAdmin) {
        state.view = 'admin-principal';
        render();
        showToast('Accès Administrateur Principal vérifié.');
        return;
      }
      showToast('Accès réservé à l’Administrateur Principal.');
      return;
    } catch (adminError) {
      console.warn('Vérification admin impossible :', adminError);
    }
  }
}

async function verifyPrincipalAdminAccess() {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return false;
  const normalizedEmail = String(user.email || '').trim().toLowerCase();
  const emailIsMasterAdmin = normalizedEmail === ADMIN_MASTER_EMAIL;
  let profile = null;
  const { data: profileData } = await supabase
    .from('profiles')
    .select('id,role')
    .eq('id', user.id)
    .maybeSingle();
  profile = profileData;
  const isSuperAdmin = emailIsMasterAdmin || user.app_metadata?.role === 'super_admin' || profile?.role === 'super_admin';
  if (isSuperAdmin) {
    state.user = user;
    state.authenticatedAppRole = 'super_admin';
    state.authenticatedRole = 'super_admin';
    state.profile = { ...(state.profile || {}), ...(profile || {}), id: user.id, role: 'super_admin', email: user.email };
  }
  return isSuperAdmin;
}

async function ensureSchoolId(schoolName) {
  const name = resolveOfficialSchoolName((schoolName || '').trim());
  if (!name) return null;
  const { data: allSchools, error: findError } = await supabase
    .from('schools')
    .select('id,name');
  if (findError) throw findError;
  const targetKey = schoolNameKey(name);
  const rows = allSchools || [];
  const match = rows.find(row => String(row.name || '').trim() === name)
    || rows.find(row => schoolNameKey(resolveOfficialSchoolName(row.name)) === targetKey);
  if (match) {
    if (String(match.name || '').trim() !== name) {
      let { error: renameError } = await supabase.from('schools').update({ name, ceb: '' }).eq('id', match.id);
      if (renameError) ({ error: renameError } = await supabase.from('schools').update({ name }).eq('id', match.id));
      if (renameError) throw renameError;
    }
    return match.id;
  }

  let code_ecole = null;
  try {
    code_ecole = await generateUniqueSchoolCode(supabase);
  } catch (_) { code_ecole = null; }
  const { data: created, error: createError } = await supabase
    .from('schools')
    .insert({ name, ceb: '', code_ecole })
    .select('id,code_ecole')
    .single();
  if (createError) throw createError;
  return created.id;
}

/**
 * Création autonome d'une école (Directeur / Chef CEB) : utilise la RPC
 * Supabase si la migration 016 est appliquée, puis retombe sur l'insertion
 * directe (le trigger SQL génère alors le code_ecole). Les écoles existantes
 * de même nom sont réutilisées : aucune donnée n'est supprimée.
 */
async function createAutonomousSchool(schoolName, cebName) {
  const name = resolveOfficialSchoolName((schoolName || '').trim());
  const ceb = (cebName || '').trim() || '';
  if (!name) throw new Error('school_name_required');
  try {
    const { data, error } = await supabase.rpc('create_autonomous_school', { p_name: name, p_ceb_nom: ceb });
    if (!error && data) {
      const row = Array.isArray(data) ? data[0] : data;
      if (row && row.id) {
        return {
          id: row.id,
          name: row.name || name,
          code_ecole: row.code_ecole || null,
          ceb_nom: row.ceb_nom || ceb
        };
      }
    }
    if (error) console.warn('RPC create_autonomous_school indisponible :', error.message || error);
  } catch (rpcError) {
    console.warn('RPC create_autonomous_school indisponible :', rpcError);
  }

  const id = await ensureSchoolId(name);
  try {
    const { error: cebError } = await supabase.from('schools').update({ ceb_nom: ceb }).eq('id', id);
    if (cebError) console.warn('ceb_nom non enregistré :', cebError.message || cebError);
  } catch (cebError) {
    console.warn('ceb_nom non enregistré :', cebError);
  }
  let code = null;
  try {
    const { data: row } = await supabase.from('schools').select('code_ecole').eq('id', id).maybeSingle();
    code = row?.code_ecole || null;
  } catch (codeError) {
    console.warn('code_ecole non lu :', codeError);
  }
  return { id, name, code_ecole: code, ceb_nom: ceb };
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
}

async function resolveSchoolId(selection) {
  const value = String(selection || '').trim();
  if (!value) return null;
  if (isUuid(value)) return value;
  return ensureSchoolId(value);
}

async function ensureSharedClass({ schoolId, level, name, division, teacherId, teacherName }) {
  try {
    const normalizedDivision = (division && String(division).trim() !== '') ? String(division).trim() : 'Unique';
    const className = String(name || level || '').trim();
    const { data: existing } = await supabase
      .from('classes')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: true })
      .limit(500);
    const match = (existing || []).find(cls => {
      const clsName = String(cls.name || '').trim().toLowerCase();
      const clsDivision = String(cls.division || 'Unique').trim().toLowerCase();
      return clsName === className.toLowerCase() && clsDivision === normalizedDivision.toLowerCase();
    });
    if (match) {
      const cls = match;
      await supabase.from('class_teachers').upsert(
        { class_id: cls.id, teacher_id: teacherId },
        { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
      );
      const co = Array.from(new Set([...(cls.co_titulaires || []), teacherId].map(String)));
      await supabase.from('classes').update({ co_titulaires: co }).eq('id', cls.id);
      await supabase.from('profiles').update({ class_id: cls.id, classe_id: cls.id }).eq('id', teacherId);
      return cls.id;
    }
    const { data: newClass, error } = await supabase.from('classes').insert({
      name: className,
      level,
      division: normalizedDivision,
      school_id: schoolId,
      titulaire_id: teacherId,
      titulaire_nom: teacherName || '',
      co_titulaires: [teacherId],
      year: state.activeSchoolYear || '2026-2027',
      subjects: defaultSubjects(level)
    }).select('id').single();
    if (error || !newClass || !newClass.id) return null;
    await supabase.from('class_teachers').upsert(
      { class_id: newClass.id, teacher_id: teacherId },
      { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
    );
    return newClass.id;
  } catch (error) {
    console.warn('Classe partagée indisponible :', error);
    return null;
  }
}

async function handleRegister({ identifiant, password, matricule, nom, prenom, sexe, role, emploi, schoolName, schoolId: selectedSchoolId, schoolCode, newSchoolName, createSchool, cebName, classLevel, className, divisionClasse, whatsapp, classId, followedSchools, structure, lieuTravail }) {
  const cleanId = (identifiant || '').trim();
  const email = toInternalEmail(cleanId);
  const isSchoolRole = role === 'titulaire' || role === 'directeur';
  const needsSchool = isSchoolRole || role === 'chef_ceb';
  const isEncadreur = role === 'encadreur';
  let cleanCebName = (cebName || '').trim() || '';
  let cleanSchoolName = needsSchool
    ? (resolveOfficialSchoolName((newSchoolName || schoolName || '').trim()) || null)
    : null;
  if (role === 'titulaire' && !cleanSchoolName) {
    showToast(schoolCode
      ? 'Code École introuvable : ' + String(schoolCode).trim() + '. Vérifiez le code donné par votre directeur.'
      : 'Saisissez le Code École fourni par votre directeur, ou choisissez votre école dans la liste.');
    throw new Error('school_required');
  }
  if (isDemoMode && role === 'chef_ceb' && cleanCebName && cleanCebName !== 'CEB') {
    structure = cleanCebName;
  }
  const finalFollowed = isEncadreur && Array.isArray(followedSchools) ? [...new Set(followedSchools.map(String))] : [];
  const cleanNom = (nom || '').trim();
  const cleanPrenom = (prenom || '').trim();
  const fullName = (cleanPrenom + ' ' + cleanNom).trim();
  const cleanWhatsapp = (whatsapp || '').trim();
  const cleanSexe = sexe || null;
  const cleanMatricule = (matricule || '').trim() || null;
  const cleanEmploi = normalizeEmployment(emploi, role);
  const cleanFonction = getRoleFunction(role);
  if (!cleanFonction || !cleanEmploi) {
    showToast('Choisissez une fonction et un emploi correspondant.');
    throw new Error('invalid_function_or_employment');
  }
  const classeTenue = isSchoolRole ? classLevel || null : null;
  const profileStructure = isSchoolRole ? cleanSchoolName : (cleanCebName || structure || '');
  const lieuTravailValue = (lieuTravail === 'Ecole' || lieuTravail === 'CEB')
    ? lieuTravail
    : (isSchoolRole ? 'Ecole' : 'CEB');

  if (isDemoMode) {
    const accounts = demoGetAccounts();
    const duplicate = accounts.find(a =>
      String(a.identifiant || '').trim().toLowerCase() === cleanId.toLowerCase() ||
      (cleanMatricule && String(a.matricule || '').trim().toLowerCase() === cleanMatricule.toLowerCase()) ||
      (cleanWhatsapp && normalizePhone(a.whatsapp || a.whatsappPhone) === normalizePhone(cleanWhatsapp))
    );
    if (duplicate) {
      showToast(DUPLICATE_ACCOUNT_MESSAGE, 9000);
      state.forgotPrefill = duplicate?.identifiant || cleanId;
      state.view = 'forgot';
      render();
      throw new Error('duplicate_identifiant');
    }

    const demoUserId = 'user-' + Date.now();
    const demoClass = isSchoolRole && classLevel
      ? {
        id: `demo-class-${cleanSchoolName || 'sans-ecole'}-${classLevel}`,
        name: (className || '').trim() || classLevel,
        level: classLevel,
        school_id: cleanSchoolName,
        titulaire_id: demoUserId,
        titulaire_nom: `${cleanNom} ${cleanPrenom}`.trim(),
        co_titulaires: [demoUserId],
        subjects: defaultSubjects(classLevel)
      }
      : null;
    const account = {
      id: demoUserId,
      email,
      identifiant: cleanId,
      password,
      fullName,
      nom: cleanNom,
      prenom: cleanPrenom,
      sexe: cleanSexe,
      matricule: cleanMatricule,
      classeTenue,
      emploi: cleanEmploi,
      fonction: cleanFonction,
      whatsapp: cleanWhatsapp,
      whatsappPhone: cleanWhatsapp,
      role,
      schoolId: cleanSchoolName,
      schoolName: cleanSchoolName,
      ecolesEncadrees: finalFollowed,
      followedSchools: finalFollowed,
      structure: profileStructure,
      classId: demoClass ? demoClass.id : (classId || null),
      classRecord: demoClass,
      classLevel: isSchoolRole ? classLevel || null : null,
      className: isSchoolRole ? (className || '').trim() || null : null,
      ecole_id: cleanSchoolName,
      ecole_nom: cleanSchoolName,
      createdAt: new Date().toISOString()
    };
    accounts.push(account);
    demoSaveAccounts(accounts);
    try {
      localStorage.setItem(ENCADREUR_SCHOOLS_STORAGE_PREFIX + account.id, JSON.stringify(finalFollowed));
    } catch (storageError) {
      console.warn('Impossible de sauvegarder localement les écoles encadrées.', storageError);
    }
    demoSetSession(account.id);
    showToast('Compte créé avec succès !');
    applyDemoUser(account);
    return { autoActivated: false };
  }

  // --- Mode Supabase ---
  try {
    const duplicate = await findDuplicateAccount(supabase, { identifiant: cleanId, whatsapp: cleanWhatsapp, matricule: cleanMatricule });
    if (duplicate.duplicate) {
      showToast(DUPLICATE_ACCOUNT_MESSAGE, 9000);
      state.forgotPrefill = duplicate.match?.identifiant || cleanId;
      state.view = 'forgot';
      render();
      throw new Error('duplicate_account');
    }
  } catch (duplicateError) {
    if (duplicateError && duplicateError.message === 'duplicate_account') throw duplicateError;
    // Une vérification indisponible (RPC absente, RLS, réseau) ne doit jamais
    // bloquer un nouvel utilisateur : on poursuit l'inscription.
    console.warn('Vérification des doublons indisponible ; inscription poursuivie.', duplicateError);
  }

  let followedSchoolIds = [];
  if (isEncadreur) {
    try {
      followedSchoolIds = await Promise.all(finalFollowed.map(resolveSchoolId));
    } catch (schoolError) {
      showToast('Impossible de résoudre les écoles encadrées : ' + schoolError.message);
      throw schoolError;
    }
  }
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    if (/already registered|already exists|user.*exists|duplicate|déjà/i.test(error.message || '')) {
      showToast(DUPLICATE_ACCOUNT_MESSAGE, 9000);
      state.forgotPrefill = cleanId;
      state.view = 'forgot';
      render();
      throw new Error('duplicate_account');
    }
    showToast(friendlyError(error, 'Erreur d\'inscription') + (error.message ? ` (${error.message})` : ''));
    throw error;
  }

  if (!data.user) {
    showToast('Inscription impossible. Réessayez.');
    throw new Error('no_user');
  }

  // Supabase peut renvoyer un utilisateur « fantôme » (identities vide) pour un
  // e-mail déjà enregistré, sans lever d'erreur : on bloque aussi ce cas.
  if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    showToast(DUPLICATE_ACCOUNT_MESSAGE, 9000);
    state.forgotPrefill = cleanId;
    state.view = 'forgot';
    render();
    throw new Error('duplicate_account');
  }

  if (!data.session) {
    showToast('Compte créé. Vérifiez votre e-mail pour activer votre compte, puis connectez-vous.');
    state.view = 'login';
    render();
    return;
  }

  let schoolId = null;
  let createdSchoolCode = null;
  if (cleanSchoolName) {
    try {
      if (createSchool || (newSchoolName && (role === 'directeur' || role === 'chef_ceb'))) {
        const createdSchool = await createAutonomousSchool(cleanSchoolName, cleanCebName);
        schoolId = createdSchool.id;
        createdSchoolCode = createdSchool.code_ecole || null;
        cleanSchoolName = createdSchool.name || cleanSchoolName;
      } else {
        schoolId = await ensureSchoolId(cleanSchoolName);
      }
    } catch (schoolError) {
      showToast('Impossible d’affecter l’école : ' + schoolError.message);
      throw schoolError;
    }
  }

  // Forfait Accès École : si l'école est déjà active pour l'année en cours,
  // le nouveau compte est activé immédiatement (pas de file d'attente WhatsApp).
  let autoActivate = false;
  const currentSchoolYear = getCurrentSchoolYear();
  if (schoolId) {
    try {
      const { data: schoolAccess } = await supabase
        .from('schools')
        .select('acces_ecole_active, annee_acces_ecole')
        .eq('id', schoolId)
        .maybeSingle();
      if (schoolAccess
        && schoolAccess.acces_ecole_active === true
        && String(schoolAccess.annee_acces_ecole || '').trim() === currentSchoolYear) {
        autoActivate = true;
      }
    } catch (_) {}
  }

  let createdClassId = classId || null;
  const division = (divisionClasse || '').trim().toUpperCase();
  const canonicalClassName = classLevel
    ? (division && division !== 'UNIQUE' ? `${classLevel} ${division}` : classLevel)
    : null;

  const profilePayload = {
    id: data.user.id,
    identifiant: cleanId,
    full_name: fullName,
    nom: cleanNom,
    prenom: cleanPrenom,
    gender: cleanSexe,
    sexe: cleanSexe,
    matricule: cleanMatricule,
    classe_tenue: classeTenue,
    classe_niveau: isSchoolRole ? classLevel || null : null,
    emploi: cleanEmploi,
    fonction: cleanFonction,
    whatsapp_phone: cleanWhatsapp,
    whatsapp: cleanWhatsapp,
    ecole_id: schoolId,
    ecole_nom: cleanSchoolName,
    classe_id: classId || null,
    ecoles_encadrees: followedSchoolIds,
    followed_schools: followedSchoolIds,
    structure: profileStructure,
    role,
    school_id: schoolId,
    class_id: classId || null,
    lieu_travail: lieuTravailValue,
    division_classe: isSchoolRole && division && division !== 'UNIQUE' ? division : null,
    est_actif: autoActivate
  };
  if (autoActivate) {
    profilePayload.is_active = true;
    profilePayload.annee_scolaire_active = currentSchoolYear;
  }

  const { error: profileError } = await supabase.from('profiles').insert(profilePayload);
  if (profileError) {
    showToast('Erreur de création du profil : ' + profileError.message);
    throw profileError;
  }

  if (isSchoolRole && classLevel && !createdClassId && !isDemoMode) {
    createdClassId = await ensureSharedClass({
      schoolId,
      level: classLevel,
      name: classLevel,
      division: (division && division !== 'UNIQUE') ? division : 'Unique',
      teacherId: data.user.id,
      teacherName: `${cleanNom} ${cleanPrenom}`.trim()
    });
  } else if (isSchoolRole && classLevel && !createdClassId) {
    const name = (className && className.trim()) || classLevel;
    const { data: newClass, error: classError } = await supabase.from('classes').insert({
      name,
      level: classLevel,
      school_id: schoolId,
      titulaire_id: data.user.id,
      titulaire_nom: `${cleanNom} ${cleanPrenom}`.trim(),
      co_titulaires: [data.user.id],
      year: state.activeSchoolYear || '2026-2027',
      subjects: defaultSubjects(classLevel)
    }).select('id').single();
    if (classError) throw classError;
    if (newClass && newClass.id) {
      createdClassId = newClass.id;
      const { error: classProfileError } = await supabase.from('profiles')
        .update({ class_id: newClass.id, classe_id: newClass.id })
        .eq('id', data.user.id);
      if (classProfileError) throw classProfileError;
      const { error: teacherLinkError } = await supabase.from('class_teachers').upsert(
        { class_id: newClass.id, teacher_id: data.user.id },
        { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }
      );
      if (teacherLinkError) throw teacherLinkError;
    }
  }

  try {
    localStorage.setItem(ENCADREUR_SCHOOLS_STORAGE_PREFIX + data.user.id, JSON.stringify(followedSchoolIds));
  } catch (storageError) {
    console.warn('Impossible de sauvegarder localement les écoles encadrées.', storageError);
  }

  state.user = data.user;
  state.authenticatedAppRole = null;
  state.authenticatedRole = role;
  state.profile = {
    id: data.user.id,
    identifiant: cleanId,
    full_name: fullName,
    nom: cleanNom,
    prenom: cleanPrenom,
    gender: cleanSexe,
    sexe: cleanSexe,
    matricule: cleanMatricule,
    classe_tenue: classeTenue,
    classe_niveau: isSchoolRole ? classLevel || null : null,
    classe_id: createdClassId,
    emploi: cleanEmploi,
    fonction: cleanFonction,
    whatsapp_phone: cleanWhatsapp,
    whatsapp: cleanWhatsapp,
    role,
    ecole_id: schoolId,
    ecole_nom: cleanSchoolName,
    school_id: schoolId,
    class_id: createdClassId,
    ecoles_encadrees: followedSchoolIds,
    followed_schools: followedSchoolIds,
    structure: profileStructure
  };
  state.ecole = schoolId ? { id: schoolId, name: cleanSchoolName, code_ecole: createdSchoolCode } : null;
  state.classe = createdClassId ? { id: createdClassId, name: className || classLevel, level: classLevel, school_id: schoolId } : null;
  showToast(autoActivate ? 'Compte créé et activé automatiquement !' : 'Compte créé avec succès !');
  routeToDashboard();
  return { autoActivated: autoActivate };
}

window.navigateTo = (view) => {
  state.view = view;
  render();
};

window.logout = async () => {
  if (isDemoMode) {
    demoClearSession();
  } else {
    await supabase.auth.signOut();
  }
  state.user = null;
  state.profile = null;
  state.authenticatedAppRole = null;
  state.authenticatedRole = null;
  state.preview = null;
  state.realProfile = null;
  state.isDualDirector = undefined;
  state.activeSchoolYear = DEFAULT_ACTIVE_SCHOOL_YEAR;
  stopPresenceTracking();
  clearOfflineDataCache();
  clearCacheByPrefix('');
  corePrefetchSignature = '';
  if (previewBarEl) { previewBarEl.remove(); previewBarEl = null; }
  try { applyNakambeIdentity(); } catch (_) {}
  renderLoginView();
};

function preventClipboardInteraction(event) {
  event.preventDefault();
}

if (typeof document !== 'undefined') {
  ['copy', 'cut', 'contextmenu'].forEach(eventName => {
    document.addEventListener(eventName, preventClipboardInteraction, true);
  });
}

if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('/sw.js').then(registration => {
      registration.update().catch(() => {});
    }).catch(error => {
      console.error('Impossible d’enregistrer le service worker :', error);
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; }
      const active = document.activeElement;
      const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
      if (typing || window.__educHasUnsavedGrades === true) {
        showToast('Mise à jour disponible - rechargez la page pour l’appliquer après l’enregistrement des notes.');
        return;
      }
      window.location.reload();
    });
    window.addEventListener('online', () => {
      navigator.serviceWorker.getRegistration().then(registration => {
        if (registration) registration.update().catch(() => {});
      }).catch(() => {});
    });
  }
  window.addEventListener('hashchange', () => {
    if (!isAdminEntryRequested() && state.view !== 'admin-login' && state.view !== 'admin-principal') return;
    if (state.profile) routeToDashboard();
    else renderLoginView();
  });
  // Démarre même si le module est évalué après DOMContentLoaded.
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
}