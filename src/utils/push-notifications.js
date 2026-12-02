import { isDemoMode, supabase, supabaseAnonKey, supabaseUrl } from '../supabaseClient.js';

const ENV_VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
let cachedVapidPublicKey = ENV_VAPID_PUBLIC_KEY;

export function pushSupported() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

export function effectiveActorRole(profile, state = null) {
  if (state?.authenticatedAppRole === 'super_admin') return 'super_admin';
  const rawRole = state?.realProfile?.role || profile?.role || state?.authenticatedRole || '';
  return String(rawRole).trim().toLowerCase();
}

export function canUsePushRole(profile, state = null) {
  const role = effectiveActorRole(profile, state);
  return role === 'admin_principal' || role === 'super_admin' || role === 'directeur';
}

export async function resolveVapidPublicKey() {
  if (cachedVapidPublicKey) return cachedVapidPublicKey;
  if (isDemoMode || !supabaseUrl) return '';
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/send-web-push?action=vapid-public-key`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey || '',
        Authorization: `Bearer ${supabaseAnonKey || ''}`
      }
    });
    if (res.ok) {
      const json = await res.json().catch(() => ({}));
      if (json && typeof json.publicKey === 'string' && json.publicKey.trim()) {
        cachedVapidPublicKey = json.publicKey.trim();
        return cachedVapidPublicKey;
      }
    }
  } catch (_) {}
  return '';
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

async function getSwRegistration() {
  if (!pushSupported()) return null;
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    if (existing.active) return existing;
  } else {
    try {
      await navigator.serviceWorker.register('/sw.js');
    } catch (_) {}
  }
  return navigator.serviceWorker.ready.catch(() => existing || null);
}

export async function ensurePushSubscription(profile, state = null) {
  if (isDemoMode) return { ok: false, reason: 'demo-mode' };
  if (!pushSupported()) return { ok: false, reason: 'unsupported' };
  if (!canUsePushRole(profile, state)) return { ok: false, reason: 'unsupported-role' };

  const vapidPublicKey = await resolveVapidPublicKey();
  if (!vapidPublicKey) return { ok: false, reason: 'missing-vapid' };

  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'permission-denied', permission };

  const registration = await getSwRegistration();
  if (!registration) return { ok: false, reason: 'no-sw' };

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
    });
  }

  const json = subscription.toJSON();
  const actorProfile = state?.realProfile || profile || {};
  const actorRole = effectiveActorRole(profile, state);
  const schoolId = actorRole === 'super_admin' || actorRole === 'admin_principal'
    ? null
    : (actorProfile?.school_id || actorProfile?.ecole_id || null);
  const userId = state?.user?.id || actorProfile?.id || actorProfile?.user_id;
  if (!userId) return { ok: false, reason: 'no-user' };

  const payload = {
    user_id: userId,
    role: actorRole,
    school_id: schoolId,
    subscription_json: json,
    updated_at: new Date().toISOString()
  };

  let { error } = await supabase.from('push_subscriptions').upsert(payload, { onConflict: 'user_id,endpoint' });
  if (error) {
    const endpoint = json?.endpoint || '';
    try { await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('subscription_json->>endpoint', endpoint); } catch (_) {}
    const retry = await supabase.from('push_subscriptions').insert(payload);
    error = retry.error;
  }
  if (error) return { ok: false, reason: 'db', error };
  return { ok: true, subscription: json };
}

export async function getPushStatus(profile, state = null) {
  if (!pushSupported()) return { supported: false, permission: 'unsupported', subscribed: false, canUse: canUsePushRole(profile, state) };
  const permission = Notification.permission;
  let subscribed = false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    subscribed = !!sub;
  } catch (_) {}
  return {
    supported: true,
    permission,
    subscribed,
    canUse: canUsePushRole(profile, state),
    hasVapid: !!cachedVapidPublicKey
  };
}

export async function unsubscribePush(profile, state = null) {
  if (!pushSupported()) return { ok: false };
  const reg = await getSwRegistration();
  const sub = await reg?.pushManager.getSubscription();
  const endpoint = sub?.endpoint;
  try { await sub?.unsubscribe(); } catch (_) {}
  const userId = state?.user?.id || profile?.id;
  if (userId && endpoint && !isDemoMode) {
    try { await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('subscription_json->>endpoint', endpoint); } catch (_) {}
  }
  return { ok: true };
}

export function bindServiceWorkerNotificationClicks(onClick) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', event => {
    const data = event.data || {};
    if (data.type === 'NOTIFICATION_CLICK') onClick?.(data);
  });
}

async function dispatchWebPushEdge(record) {
  if (isDemoMode || !record?.id) return;
  try {
    await supabase.functions.invoke('send-web-push', {
      body: { record, notification_id: record.id }
    });
  } catch (_) {
    // Non-blocking fallback: DB trigger/webhook also dispatches when configured.
  }
}

export async function createNotification(record) {
  if (isDemoMode) return null;
  const payload = {
    recipient_user_id: record.recipient_user_id || null,
    recipient_role: record.recipient_role || null,
    school_id: record.school_id || null,
    type: record.type,
    title: record.title,
    body: record.body,
    url: record.url || '/',
    payload: record.payload || {}
  };
  const { data, error } = await supabase
    .from('notifications')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  await dispatchWebPushEdge(data);
  return data;
}

export async function createRoleNotifications({ recipient_role, school_id = null, exclude_user_id = null, type, title, body, url = '/', payload = {} }) {
  if (isDemoMode) return null;
  return createNotification({
    recipient_user_id: null,
    recipient_role,
    school_id,
    type,
    title,
    body,
    url,
    payload: { ...payload, exclude_user_id: exclude_user_id || null }
  });
}

export async function notifyAdminPendingAccount({ profileId, nomComplet, role = '', schoolId = null, schoolName = '' }) {
  if (isDemoMode) return null;
  const displayName = String(nomComplet || '').trim() || 'Nouvel utilisateur';
  return createNotification({
    recipient_user_id: null,
    recipient_role: 'super_admin',
    school_id: schoolId || null,
    type: 'pending_account',
    title: "Nouveau compte en attente d’accès",
    body: `Nouveau compte en attente d’accès : ${displayName}`,
    url: '/?admin=1&notifTab=users',
    payload: {
      profile_id: profileId || null,
      full_name: displayName,
      role: role || '',
      school_id: schoolId || null,
      school_name: schoolName || ''
    }
  });
}

export async function notifyDirectorMonthClosed({ schoolId = null, classId = null, className = '', monthName = '', titulaireId = null, titulaireName = '' }) {
  if (isDemoMode) return null;
  const teacher = String(titulaireName || '').trim() || 'Titulaire';
  const clsLabel = String(className || '').trim() || 'Classe';
  const monthLabel = String(monthName || '').trim() || 'ce mois';
  const params = new URLSearchParams({
    notifTab: 'registre',
    classId: String(classId || ''),
    month: monthLabel
  });
  return createNotification({
    recipient_user_id: null,
    recipient_role: 'directeur',
    school_id: schoolId || null,
    type: 'month_closed',
    title: 'Arrêt mensuel clôturé',
    body: `${teacher} (${clsLabel}) a clôturé le mois de ${monthLabel}`,
    url: `/?${params.toString()}`,
    payload: {
      class_id: classId || null,
      class_name: clsLabel,
      mois: monthLabel,
      school_id: schoolId || null,
      titulaire_id: titulaireId || null,
      titulaire_name: teacher
    }
  });
}

export async function fetchMyNotifications(limit = 30) {
  if (isDemoMode) return [];
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function markNotificationRead(notificationId) {
  if (isDemoMode || !notificationId) return;
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .is('read_at', null);
  if (error) throw error;
}

export async function markAllNotificationsRead(notificationIds = []) {
  if (isDemoMode) return;
  const ids = (notificationIds || []).filter(Boolean);
  if (!ids.length) return;
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .in('id', ids)
    .is('read_at', null);
  if (error) throw error;
}
