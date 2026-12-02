import { supabase } from '../supabaseClient.js';

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();

export function pushSupported() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

export function canUsePushRole(profile) {
  const role = String(profile?.role || '').trim().toLowerCase();
  return role === 'admin_principal' || role === 'super_admin' || role === 'directeur';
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
  if (existing) return existing;
  return navigator.serviceWorker.ready.catch(() => null);
}

export async function ensurePushSubscription(profile) {
  if (!pushSupported() || !canUsePushRole(profile)) return { ok: false, reason: 'unsupported-role' };
  if (!VAPID_PUBLIC_KEY) return { ok: false, reason: 'missing-vapid' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'permission-denied', permission };

  const registration = await getSwRegistration();
  if (!registration) return { ok: false, reason: 'no-sw' };

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
  }

  const json = subscription.toJSON();
  const schoolId = profile?.school_id || profile?.ecole_id || null;
  const role = String(profile?.role || '').trim();
  const userId = profile?.id || profile?.user_id;
  if (!userId) return { ok: false, reason: 'no-user' };

  const payload = {
    user_id: userId,
    role,
    school_id: schoolId,
    subscription_json: json,
    updated_at: new Date().toISOString()
  };

  // Upsert by (user_id, endpoint) if generated column/unique exists; fallback to delete+insert.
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

export async function getPushStatus(profile) {
  if (!pushSupported()) return { supported: false, permission: 'unsupported', subscribed: false };
  const permission = Notification.permission;
  let subscribed = false;
  try {
    const reg = await getSwRegistration();
    const sub = await reg?.pushManager.getSubscription();
    subscribed = !!sub;
  } catch (_) {}
  return { supported: true, permission, subscribed, canUse: canUsePushRole(profile), hasVapid: !!VAPID_PUBLIC_KEY };
}

export async function unsubscribePush(profile) {
  if (!pushSupported()) return { ok: false };
  const reg = await getSwRegistration();
  const sub = await reg?.pushManager.getSubscription();
  const endpoint = sub?.endpoint;
  try { await sub?.unsubscribe(); } catch (_) {}
  if (profile?.id && endpoint) {
    try { await supabase.from('push_subscriptions').delete().eq('user_id', profile.id).eq('subscription_json->>endpoint', endpoint); } catch (_) {}
  }
  return { ok: true };
}

export function bindServiceWorkerNotificationClicks(onClick) {
  if (!pushSupported()) return;
  navigator.serviceWorker.addEventListener('message', event => {
    const data = event.data || {};
    if (data.type === 'NOTIFICATION_CLICK') onClick?.(data);
  });
}

export async function createNotification(record) {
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
  const { error } = await supabase.from('notifications').insert(payload);
  if (error) throw error;
}

export async function createRoleNotifications({ recipient_role, school_id = null, exclude_user_id = null, type, title, body, url = '/', payload = {} }) {
  // Fallback: fan-out to user rows so RLS/read is simple and push edge function can target by user.
  let q = supabase.from('profiles').select('id,role,school_id,ecole_id').eq('role', recipient_role);
  if (school_id) q = q.or(`school_id.eq.${school_id},ecole_id.eq.${school_id}`);
  const { data: profiles, error } = await q;
  if (error) throw error;
  const rows = (profiles || [])
    .filter(p => !exclude_user_id || String(p.id) !== String(exclude_user_id))
    .map(p => ({ recipient_user_id: p.id, recipient_role, school_id: school_id || p.school_id || p.ecole_id || null, type, title, body, url, payload }));
  if (!rows.length) return;
  const { error: insErr } = await supabase.from('notifications').insert(rows);
  if (insErr) throw insErr;
}