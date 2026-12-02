import { esc } from './format.js';
import { isDemoMode, supabase } from '../supabaseClient.js';
import {
  canUsePushRole,
  effectiveActorRole,
  ensurePushSubscription,
  fetchMyNotifications,
  getPushStatus,
  markAllNotificationsRead,
  markNotificationRead
} from './push-notifications.js';

let cachedNotifications = [];
let realtimeChannel = null;
let realtimeKey = '';
let activeCallbacks = {
  state: null,
  showToast: null,
  onNavigate: null
};

function actorInfo(options = {}) {
  const state = options.state || activeCallbacks.state || {};
  const profile = state.profile || {};
  const realProfile = state.realProfile || profile;
  const role = effectiveActorRole(profile, state);
  const isAdmin = role === 'super_admin' || role === 'admin_principal';
  const isDirector = role === 'directeur';
  const userId = state.user?.id || realProfile.id || profile.id || '';
  const schoolId = realProfile.school_id || realProfile.ecole_id || profile.school_id || profile.ecole_id || null;
  return { state, profile, realProfile, role, isAdmin, isDirector, userId, schoolId };
}

function matchesActor(row, actor) {
  if (!row) return false;
  if (row.recipient_user_id && actor.userId && String(row.recipient_user_id) === String(actor.userId)) {
    return true;
  }
  if (!row.recipient_user_id && row.recipient_role) {
    if (actor.isAdmin && (row.recipient_role === 'super_admin' || row.recipient_role === 'admin_principal')) {
      return true;
    }
    if (actor.isDirector && row.recipient_role === 'directeur') {
      return !row.school_id || !actor.schoolId || String(row.school_id) === String(actor.schoolId);
    }
  }
  return false;
}

function formatNotifDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return "À l'instant";
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Il y a ${diffHr} h`;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' +
    d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function unreadCount() {
  return cachedNotifications.filter(n => !n.read_at).length;
}

function syncBellBadges() {
  const count = unreadCount();
  document.querySelectorAll('[data-notif-badge]').forEach(badge => {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
  });
  document.querySelectorAll('[data-action="toggle-notif-panel"]').forEach(btn => {
    btn.classList.toggle('has-unread', count > 0);
    btn.setAttribute('aria-label', count > 0 ? `Notifications (${count} non lues)` : 'Notifications');
  });
}

function renderDropdownContent(dropdown, pushStatus, actor) {
  if (!dropdown) return;
  const unreadIds = cachedNotifications.filter(n => !n.read_at).map(n => n.id);
  const showBanner = pushStatus && (!pushStatus.subscribed || pushStatus.permission !== 'granted');
  dropdown.innerHTML = `
    <div class="notif-panel-header">
      <strong>🔔 Notifications</strong>
      <div class="notif-panel-header-actions">
        ${unreadIds.length ? `<button type="button" class="notif-mark-all" data-notif-mark-all>Tout lire</button>` : ''}
        <button type="button" class="notif-close-btn" data-notif-close aria-label="Fermer">✕</button>
      </div>
    </div>
    ${showBanner ? `
      <div class="notif-panel-banner">
        <span>Activez les alertes système pour recevoir les notifications même lorsque l'application est fermée.</span>
        <button type="button" class="notif-panel-enable-btn" data-notif-panel-enable>🔔 Activer les notifications sur cet appareil</button>
      </div>
    ` : ''}
    <div class="notif-panel-list">
      ${cachedNotifications.length ? cachedNotifications.map(n => `
        <button type="button" class="notif-item ${n.read_at ? 'is-read' : 'is-unread'}" data-notif-id="${esc(n.id)}">
          <div class="notif-item-top">
            <span class="notif-item-dot" aria-hidden="true"></span>
            <strong class="notif-item-title">${esc(n.title || 'Notification')}</strong>
            <span class="notif-item-time">${esc(formatNotifDate(n.created_at))}</span>
          </div>
          <div class="notif-item-body">${esc(n.body || '')}</div>
        </button>
      `).join('') : '<div class="notif-empty">Aucune notification pour le moment.</div>'}
    </div>
  `;

  dropdown.querySelector('[data-notif-close]')?.addEventListener('click', () => {
    dropdown.remove();
  });

  dropdown.querySelector('[data-notif-mark-all]')?.addEventListener('click', async () => {
    try {
      await markAllNotificationsRead(unreadIds);
      const now = new Date().toISOString();
      cachedNotifications = cachedNotifications.map(n => n.read_at ? n : { ...n, read_at: now });
      syncBellBadges();
      renderDropdownContent(dropdown, pushStatus, actor);
    } catch (err) {
      activeCallbacks.showToast?.('Impossible de marquer comme lu : ' + (err?.message || err));
    }
  });

  dropdown.querySelector('[data-notif-panel-enable]')?.addEventListener('click', async () => {
    await triggerEnablePush(actor);
    const nextStatus = await getPushStatus(actor.profile, actor.state);
    renderDropdownContent(dropdown, nextStatus, actor);
  });

  dropdown.querySelectorAll('.notif-item[data-notif-id]').forEach(itemBtn => {
    itemBtn.addEventListener('click', async () => {
      const id = itemBtn.dataset.notifId;
      const notif = cachedNotifications.find(n => String(n.id) === String(id));
      dropdown.remove();
      if (!notif) return;
      if (!notif.read_at) {
        notif.read_at = new Date().toISOString();
        syncBellBadges();
        markNotificationRead(notif.id).catch(() => {});
      }
      activeCallbacks.onNavigate?.(notif);
    });
  });
}

async function triggerEnablePush(actor) {
  const showToast = activeCallbacks.showToast;
  const buttons = document.querySelectorAll('[data-action="enable-push"]');
  buttons.forEach(b => { b.disabled = true; });
  try {
    const result = await ensurePushSubscription(actor.profile, actor.state);
    if (result.ok) {
      showToast?.('✅ Notifications activées sur cet appareil (alertes actives même navigateur fermé).', 4500);
    } else if (result.reason === 'permission-denied') {
      showToast?.('🔕 Permission refusée : autorisez les notifications dans les paramètres du site de votre navigateur.', 6000);
    } else if (result.reason === 'missing-vapid') {
      showToast?.('⚠️ Clé VAPID manquante : configurez VITE_VAPID_PUBLIC_KEY et les secrets Edge Function send-web-push.', 6500);
    } else if (result.reason === 'unsupported') {
      showToast?.('Ce navigateur ne supporte pas Web Push (sur iPhone/iPad, installez d’abord l’application sur l’écran d’accueil).', 6500);
    } else {
      showToast?.('Impossible d’activer les notifications : ' + (result.error?.message || result.reason || 'erreur'), 5000);
    }
    await updateEnableButtons(actor);
  } finally {
    buttons.forEach(b => { b.disabled = false; });
  }
}

async function updateEnableButtons(actor) {
  const status = await getPushStatus(actor.profile, actor.state);
  document.querySelectorAll('[data-action="enable-push"]').forEach(btn => {
    const textEl = btn.querySelector('.notif-enable-label');
    if (status.subscribed && status.permission === 'granted') {
      btn.classList.add('is-active');
      btn.classList.remove('is-denied');
      if (textEl) textEl.textContent = 'Notifications actives';
      btn.title = 'Notifications système actives sur cet appareil (même navigateur fermé)';
    } else if (status.permission === 'denied') {
      btn.classList.remove('is-active');
      btn.classList.add('is-denied');
      if (textEl) textEl.textContent = 'Notifications bloquées';
      btn.title = 'Notifications bloquées dans les paramètres du navigateur';
    } else {
      btn.classList.remove('is-active', 'is-denied');
      if (textEl) textEl.textContent = 'Activer les notifications sur cet appareil';
      btn.title = 'Activer les notifications système sur cet appareil';
    }
  });
  return status;
}

function ensureRealtimeSubscription(actor) {
  if (isDemoMode || !actor.userId) return;
  const nextKey = `${actor.userId}|${actor.role}|${actor.schoolId || ''}`;
  if (realtimeChannel && realtimeKey === nextKey) return;

  if (realtimeChannel) {
    try { supabase.removeChannel(realtimeChannel); } catch (_) {}
    realtimeChannel = null;
  }
  realtimeKey = nextKey;

  realtimeChannel = supabase
    .channel(`educ-notif-${actor.userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notifications' },
      payload => {
        const eventType = payload.eventType;
        if (eventType === 'INSERT') {
          const row = payload.new;
          if (!matchesActor(row, actor)) return;
          if (!cachedNotifications.some(n => String(n.id) === String(row.id))) {
            cachedNotifications = [row, ...cachedNotifications].slice(0, 30);
            syncBellBadges();
            activeCallbacks.showToast?.(`🔔 ${row.body || row.title}`, 5500);
            const openDrop = document.getElementById('notifDropdown');
            if (openDrop) {
              getPushStatus(actor.profile, actor.state).then(st => renderDropdownContent(openDrop, st, actor));
            }
          }
        } else if (eventType === 'UPDATE') {
          const row = payload.new;
          const idx = cachedNotifications.findIndex(n => String(n.id) === String(row.id));
          if (idx >= 0) {
            cachedNotifications[idx] = row;
            syncBellBadges();
          }
        }
      }
    )
    .subscribe();
}

export async function refreshNotificationsForActor(options = {}) {
  const actor = actorInfo(options);
  if (isDemoMode || !canUsePushRole(actor.profile, actor.state)) return;
  try {
    const rows = await fetchMyNotifications(30);
    cachedNotifications = rows.filter(r => matchesActor(r, actor));
    syncBellBadges();
  } catch (_) {
    // Table may not be migrated yet in some environments; fail gracefully
  }
}

export function stopNotificationListeners() {
  cachedNotifications = [];
  realtimeKey = '';
  if (realtimeChannel) {
    try { supabase.removeChannel(realtimeChannel); } catch (_) {}
    realtimeChannel = null;
  }
  document.getElementById('notifDropdown')?.remove();
}

export function ensureNotificationBell(container, options = {}) {
  if (!container) return;
  if (options.state) activeCallbacks.state = options.state;
  if (options.showToast) activeCallbacks.showToast = options.showToast;
  if (options.onNavigate) activeCallbacks.onNavigate = options.onNavigate;

  const actor = actorInfo(options);
  if (isDemoMode || !canUsePushRole(actor.profile, actor.state)) {
    container.querySelectorAll('.notif-controls-wrap').forEach(el => el.remove());
    return;
  }

  const actions = container.querySelector('.account-header-actions')
    || container.querySelector('.topbar-right')
    || container.querySelector('.role-topbar');
  if (!actions) return;

  let wrap = actions.querySelector('.notif-controls-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'notif-controls-wrap';
    wrap.innerHTML = `
      <button type="button" class="btn-notif-enable" id="notifEnableBtn" data-action="enable-push">
        <span aria-hidden="true">🔔</span>
        <span class="notif-enable-label">Activer les notifications sur cet appareil</span>
      </button>
      <div class="notif-bell-wrap">
        <button type="button" class="btn-notif-bell" id="notifBellBtn" data-action="toggle-notif-panel" aria-label="Notifications">
          <span aria-hidden="true">🔔</span>
          <span class="notif-badge" data-notif-badge style="display:none">0</span>
        </button>
      </div>
    `;
    const firstBtn = actions.querySelector('[data-action="quick-backup"], [data-action="open-settings"], .btn-logout');
    if (firstBtn) actions.insertBefore(wrap, firstBtn);
    else actions.appendChild(wrap);

    wrap.querySelector('[data-action="enable-push"]')?.addEventListener('click', async () => {
      const currentActor = actorInfo();
      const st = await getPushStatus(currentActor.profile, currentActor.state);
      if (st.subscribed && st.permission === 'granted') {
        // Re-sync metadata in case user/role updated, and confirm active
        await ensurePushSubscription(currentActor.profile, currentActor.state).catch(() => {});
        activeCallbacks.showToast?.('✅ Notifications déjà actives sur cet appareil (alertes reçues même application fermée).', 4000);
        return;
      }
      await triggerEnablePush(currentActor);
    });

    wrap.querySelector('[data-action="toggle-notif-panel"]')?.addEventListener('click', async (event) => {
      event.stopPropagation();
      const existing = document.getElementById('notifDropdown');
      if (existing) { existing.remove(); return; }

      const currentActor = actorInfo();
      const dropdown = document.createElement('div');
      dropdown.id = 'notifDropdown';
      dropdown.className = 'notif-dropdown';
      document.body.appendChild(dropdown);

      const rect = event.currentTarget.getBoundingClientRect();
      const top = Math.min(window.innerHeight - 120, Math.round(rect.bottom + 8));
      const right = Math.max(8, Math.round(window.innerWidth - rect.right));
      dropdown.style.top = `${top}px`;
      dropdown.style.right = `${right}px`;

      dropdown.innerHTML = '<div class="notif-empty">Chargement…</div>';
      await refreshNotificationsForActor();
      const pushStatus = await getPushStatus(currentActor.profile, currentActor.state);
      renderDropdownContent(dropdown, pushStatus, currentActor);

      const onDocClick = (e) => {
        if (!dropdown.isConnected) { document.removeEventListener('click', onDocClick); return; }
        if (dropdown.contains(e.target) || wrap.contains(e.target)) return;
        dropdown.remove();
        document.removeEventListener('click', onDocClick);
      };
      setTimeout(() => document.addEventListener('click', onDocClick), 0);
    });
  }

  updateEnableButtons(actor);
  ensureRealtimeSubscription(actor);
  refreshNotificationsForActor(options);
}
