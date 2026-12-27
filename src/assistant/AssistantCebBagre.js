import { createAgentCore } from './AgentCore.js';
import { normalizeText } from './text.js';
import { getRoleGuide } from './roleProfiles.js';

const SESSIONS_KEY = 'ceb_assistant_sessions';

function loadSessions(userId) {
  try { return JSON.parse(localStorage.getItem(SESSIONS_KEY + '_' + (userId||'anon')) || '[]'); } catch { return []; }
}
function saveSessions(userId, sessions) {
  try { localStorage.setItem(SESSIONS_KEY + '_' + (userId||'anon'), JSON.stringify(sessions)); } catch {}
}

const MASCOT_SVG = `<svg width="44" height="56" viewBox="0 0 44 56" fill="none" xmlns="http://www.w3.org/2000/svg">
  <ellipse cx="22" cy="54" rx="10" ry="2" fill="rgba(0,0,0,.15)"/>
  <rect x="14" y="38" width="6" height="14" rx="3" fill="#1e3a8a"/>
  <rect x="24" y="38" width="6" height="14" rx="3" fill="#1e3a8a"/>
  <rect x="10" y="20" width="24" height="22" rx="6" fill="#2563eb"/>
  <rect x="16" y="24" width="12" height="14" rx="2" fill="#fff"/>
  <line x1="22" y1="24" x2="22" y2="38" stroke="#cbd5e1" stroke-width="1"/>
  <circle cx="22" cy="14" r="9" fill="#fde68a"/>
  <circle cx="19" cy="13" r="1.3" fill="#1e293b"/>
  <circle cx="25" cy="13" r="1.3" fill="#1e293b"/>
  <path d="M18.5 16.5 Q22 19 25.5 16.5" stroke="#1e293b" stroke-width="1.2" fill="none" stroke-linecap="round"/>
  <rect x="30" y="22" width="9" height="12" rx="2" fill="#fbbf24" stroke="#92400e" stroke-width="1"/>
  <line x1="30" y1="26" x2="39" y2="26" stroke="#92400e" stroke-width=".8"/>
</svg>`;

const COPY_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CHECK_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
const TRASH_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;

let mounted = false;
let container = null;
let agent = null;
let stateRef = null;
let renderRef = null;
let supabaseRef = null;
let currentSessionId = null;
let sessions = [];
let isOpen = false;
let drawerOpen = false;
let helpOpen = false;
let missionStatus = '';

export function mountAssistant({ state, render, supabase }) {
  if (mounted) return;
  if (!state || !state.profile) return;
  if (state.view === 'login' || state.view === 'register' || state.view === 'landing' || state.view === 'forgot' || state.view === 'admin-login') return;
  stateRef = state;
  renderRef = render;
  supabaseRef = supabase;
  agent = createAgentCore({ state, supabase, render });
  state.assistantAgent = agent;
  sessions = loadSessions(state.profile.id);
  if (!sessions.length) {
    sessions = [newSession()];
    saveSessions(state.profile.id, sessions);
  }
  currentSessionId = sessions[0].id;
  isOpen = false;
  drawerOpen = false;
  buildUI();
  togglePanel(false);
  mounted = true;
}

export function closeAssistantPanel() {
  isOpen = false;
  drawerOpen = false;
  if (container) togglePanel(false);
}

export function unmountAssistant() {
  if (container) { container.remove(); container = null; }
  mounted = false;
  isOpen = false;
  drawerOpen = false;
  agent = null;
}

function newSession() {
  return { id: 's_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), title: 'Nouvelle discussion', messages: [] };
}

function currentSession() {
  return sessions.find(s => s.id === currentSessionId) || sessions[0];
}

function buildUI() {
  container = document.createElement('div');
  container.id = 'cebAssistantRoot';
  container.innerHTML = `
    <button id="cebAssistantFab" class="ceb-fab" aria-label="Assistant CEB Bagre" type="button">
      <span class="ceb-fab-mascot">${MASCOT_SVG}</span>
      <span class="ceb-fab-badge">Discute avec moi</span>
    </button>
    <div id="cebAssistantPanel" class="ceb-panel" aria-hidden="true">
      <div class="ceb-panel-header">
        <button id="cebHamburger" class="ceb-icon-btn ceb-hamburger" type="button" aria-label="Menu conversations">
          <span class="ceb-hamburger-line"></span>
          <span class="ceb-hamburger-line"></span>
        </button>
        <div class="ceb-panel-title">Assistant CEB Bagre</div>
        <button id="cebHelpBtn" class="ceb-icon-btn ceb-help-btn" type="button" aria-label="Exemples de questions" title="Que puis-je demander ?">💡 Exemples</button>
        <button id="cebPanelToggleSize" class="ceb-icon-btn" type="button" aria-label="Basculer taille">⇕</button>
        <button id="cebPanelClose" class="ceb-icon-btn" type="button" aria-label="Fermer">✕</button>
      </div>
      <div id="cebDrawer" class="ceb-drawer" aria-hidden="true">
        <div class="ceb-drawer-header">
          <div class="ceb-drawer-title">Conversations</div>
          <button id="cebDrawerClose" class="ceb-icon-btn ceb-drawer-close" type="button" aria-label="Fermer menu">✕</button>
        </div>
        <div id="cebSessions" class="ceb-sessions"></div>
      </div>
      <div id="cebDrawerBackdrop" class="ceb-drawer-backdrop"></div>
      <div id="cebHelpDrawer" class="ceb-help-drawer" aria-hidden="true">
        <div class="ceb-drawer-header">
          <div class="ceb-drawer-title">💡 Que puis-je demander ?</div>
          <button id="cebHelpClose" class="ceb-icon-btn ceb-drawer-close" type="button" aria-label="Fermer exemples">✕</button>
        </div>
        <div id="cebHelpContent" class="ceb-help-content"></div>
      </div>
      <div id="cebHelpBackdrop" class="ceb-drawer-backdrop ceb-help-backdrop"></div>
      <div class="ceb-panel-body">
        <div id="cebStatus" class="ceb-status" style="display:none"></div>
        <div id="cebChat" class="ceb-chat"></div>
      </div>
      <div class="ceb-composer">
        <button id="cebFileBtn" class="ceb-composer-icon" type="button" title="Importer fichier" aria-label="Importer">+</button>
        <input id="cebFileInput" type="file" accept=".xlsx,.xls,.csv" style="display:none">
        <textarea id="cebInput" class="ceb-input" rows="1" placeholder="Ecris ton message..."></textarea>
        <button id="cebVoiceBtn" class="ceb-composer-icon" type="button" title="Dictée vocale" aria-label="Dictée">🎤</button>
        <button id="cebSendBtn" class="ceb-send-btn" type="button" aria-label="Envoyer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
        </button>
      </div>
      <div id="cebRecordingBar" class="ceb-recording-bar" style="display:none">
        <button id="cebRecCancel" class="ceb-rec-btn ceb-rec-cancel" type="button" aria-label="Annuler">✕</button>
        <div class="ceb-rec-waves"><span></span><span></span><span></span><span></span><span></span></div>
        <span id="cebRecTimer" class="ceb-rec-timer">0:00</span>
        <button id="cebRecValidate" class="ceb-rec-btn ceb-rec-validate" type="button" aria-label="Valider">✓</button>
      </div>
      <div id="cebSettings" class="ceb-settings" style="display:none">
        <h4>Cle API IA (optionnel)</h4>
        <select id="cebProvider"><option value="">Mode autonome (sans cle)</option><option value="gemini">Google Gemini</option><option value="groq">Groq</option><option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option></select>
        <input id="cebApiKey" type="password" placeholder="Cle API">
        <input id="cebModel" type="text" placeholder="Modele (optionnel)">
        <button id="cebSaveAi" class="ceb-btn" type="button">Enregistrer</button>
      </div>
    </div>
  `;
  document.body.appendChild(container);

  // styles
  injectStyles();

  // Garantir l'état fermé par défaut, même après un montage précédent.
  container.querySelector('#cebAssistantPanel')?.classList.remove('open');
  container.querySelector('#cebAssistantPanel')?.setAttribute('aria-hidden', 'true');
  container.querySelector('#cebDrawer')?.classList.remove('open');
  container.querySelector('#cebDrawer')?.setAttribute('aria-hidden', 'true');
  container.querySelector('#cebDrawerBackdrop')?.classList.remove('open');
  container.querySelector('#cebHelpDrawer')?.classList.remove('open');
  container.querySelector('#cebHelpDrawer')?.setAttribute('aria-hidden', 'true');
  container.querySelector('#cebHelpBackdrop')?.classList.remove('open');

  const fab = container.querySelector('#cebAssistantFab');
  const panel = container.querySelector('#cebAssistantPanel');
  fab.addEventListener('click', () => togglePanel(true));
  container.querySelector('#cebPanelClose').addEventListener('click', () => togglePanel(false));
  const hamburger = container.querySelector('#cebHamburger');
  if (hamburger) hamburger.addEventListener('click', () => toggleDrawer(true));
  const drawerClose = container.querySelector('#cebDrawerClose');
  if (drawerClose) drawerClose.addEventListener('click', () => toggleDrawer(false));
  const backdrop = container.querySelector('#cebDrawerBackdrop');
  if (backdrop) backdrop.addEventListener('click', () => toggleDrawer(false));
  container.querySelector('#cebPanelToggleSize').addEventListener('click', () => {
    const panel = container.querySelector('#cebAssistantPanel');
    panel.classList.toggle('ceb-panel-fullscreen');
    if (isOpen) togglePanel(true);
  });
  const helpBtn = container.querySelector('#cebHelpBtn');
  if (helpBtn) helpBtn.addEventListener('click', () => toggleHelp(!helpOpen));
  const helpClose = container.querySelector('#cebHelpClose');
  if (helpClose) helpClose.addEventListener('click', () => toggleHelp(false));
  const helpBackdrop = container.querySelector('#cebHelpBackdrop');
  if (helpBackdrop) helpBackdrop.addEventListener('click', () => toggleHelp(false));
  const helpContent = container.querySelector('#cebHelpContent');
  if (helpContent) helpContent.addEventListener('click', (e) => {
    const target = e.target && e.target.closest ? e.target.closest('.ceb-help-item') : null;
    if (target && target.dataset) selectHelpPrompt(target.dataset.prompt);
  });

  container.querySelector('#cebSendBtn').addEventListener('click', sendMessage);
  const input = container.querySelector('#cebInput');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });

  // file import
  const fileBtn = container.querySelector('#cebFileBtn');
  const fileInput = container.querySelector('#cebFileInput');
  fileBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', handleFileImport);

  // voice
  container.querySelector('#cebVoiceBtn').addEventListener('click', toggleVoice);
  const recCancel = container.querySelector('#cebRecCancel');
  if (recCancel) recCancel.addEventListener('click', () => { if (listening && recognition) { recognition.stop(); } listening = false; hideRecordingBar(); });
  const recValidate = container.querySelector('#cebRecValidate');
  if (recValidate) recValidate.addEventListener('click', () => { if (listening && recognition) { recognition.stop(); } listening = false; hideRecordingBar(); const input = container.querySelector('#cebInput'); if (input && input.value.trim()) sendMessage(); });

  // settings toggle via double-click title
  container.querySelector('.ceb-panel-title').addEventListener('dblclick', () => {
    const s = container.querySelector('#cebSettings');
    s.style.display = s.style.display === 'none' ? 'block' : 'none';
  });
  container.querySelector('#cebSaveAi').addEventListener('click', () => {
    const cfg = {
      provider: container.querySelector('#cebProvider').value,
      apiKey: container.querySelector('#cebApiKey').value.trim(),
      model: container.querySelector('#cebModel').value.trim()
    };
    agent.setAiConfig(cfg);
    addMessage('assistant', 'Configuration IA enregistree.');
  });

  renderSessions();
  renderChat();
}

function togglePanel(open) {
  if (!container) return;
  isOpen = open;
  if (!open) { toggleDrawer(false); toggleHelp(false); }
  const panel = container.querySelector('#cebAssistantPanel');
  if (!panel) return;
  panel.classList.toggle('open', open);
  panel.setAttribute('aria-hidden', String(!open));
  const app = document.getElementById('app');
  if (app) {
    if (open && !panel.classList.contains('ceb-panel-fullscreen')) {
      if (window.innerWidth > 768) app.style.marginRight = '360px';
      else app.style.paddingBottom = '46vh';
    } else {
      app.style.marginRight = '';
      app.style.paddingBottom = '';
    }
  }
  if (open) {
    // welcome message if empty session
    const sess = currentSession();
    if (sess.messages.length === 0) {
      const greet = new Date().getHours() < 18 ? 'Bonjour ! Comment puis-je t aider ?' : 'Bonsoir ! Comment puis-je t aider ?';
      sess.messages.push({ role:'assistant', text: greet, at: Date.now() });
      saveSessions(stateRef.profile.id, sessions);
      renderChat();
    }
    setTimeout(() => container.querySelector('#cebInput')?.focus(), 100);
  }
}

function toggleDrawer(open) {
  if (!container) return;
  drawerOpen = open;
  const drawer = container.querySelector('#cebDrawer');
  const backdrop = container.querySelector('#cebDrawerBackdrop');
  if (drawer) {
    drawer.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
  }
  if (backdrop) backdrop.classList.toggle('open', open);
  if (!open) {
    drawerOpen = false;
  }
}

function toggleHelp(open) {
  if (!container) return;
  helpOpen = !!open;
  const help = container.querySelector('#cebHelpDrawer');
  const backdrop = container.querySelector('#cebHelpBackdrop');
  if (help) {
    if (helpOpen) {
      const content = container.querySelector('#cebHelpContent');
      const role = (stateRef && stateRef.profile && stateRef.profile.role) || '';
      if (content) content.innerHTML = renderHelpGuideHtml(getRoleGuide(role), role);
    }
    help.classList.toggle('open', helpOpen);
    help.setAttribute('aria-hidden', String(!helpOpen));
  }
  if (backdrop) backdrop.classList.toggle('open', helpOpen);
  if (helpOpen) toggleDrawer(false);
}

function selectHelpPrompt(prompt) {
  const p = String(prompt || '').trim();
  if (!p || !container) return;
  toggleHelp(false);
  const input = container.querySelector('#cebInput');
  if (resolveGuidePromptAction(p) === 'execute') {
    if (input) input.value = p;
    sendMessage();
    return;
  }
  if (input) {
    input.value = p;
    input.focus();
    try {
      const start = p.indexOf('[');
      const end = p.indexOf(']');
      if (start >= 0 && end > start) input.setSelectionRange(start, end + 1);
      else input.setSelectionRange(p.length, p.length);
    } catch (_) {}
    try { input.dispatchEvent(new Event('input')); } catch (_) {}
  }
}

function deleteSession(id) {
  const idx = sessions.findIndex(s => s.id === id);
  if (idx === -1) return;
  sessions.splice(idx, 1);
  if (sessions.length === 0) {
    const ns = newSession();
    sessions.push(ns);
    currentSessionId = ns.id;
  } else if (currentSessionId === id) {
    currentSessionId = sessions[0].id;
  }
  agent.resetSession();
  saveSessions(stateRef.profile.id, sessions);
  renderSessions();
  renderChat();
}

function deleteAllSessions() {
  sessions = [newSession()];
  currentSessionId = sessions[0].id;
  agent.resetSession();
  saveSessions(stateRef.profile.id, sessions);
  renderSessions();
  renderChat();
}

function renderSessions() {
  const el = container.querySelector('#cebSessions');
  el.innerHTML = `<button id="cebNewSession" class="ceb-new-session" type="button">+ Nouvelle session</button>` +
    `<button id="cebClearAllSessions" class="ceb-clear-all" type="button" title="Tout effacer">${TRASH_ICON} Tout effacer</button>` +
    sessions.map(s => `<div class="ceb-session-row ${s.id===currentSessionId?'active':''}" data-id="${s.id}">
      <button class="ceb-session-item" data-id="${s.id}" type="button">${escapeHtml(s.title)}</button>
      <button class="ceb-session-delete" data-id="${s.id}" type="button" title="Supprimer" aria-label="Supprimer">${TRASH_ICON}</button>
    </div>`).join('');
  el.querySelector('#cebNewSession').addEventListener('click', () => {
    const ns = newSession();
    sessions.unshift(ns);
    currentSessionId = ns.id;
    agent.resetSession();
    saveSessions(stateRef.profile.id, sessions);
    renderSessions();
    renderChat();
  });
  const clearBtn = el.querySelector('#cebClearAllSessions');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    if (confirm('Effacer toutes les conversations ?')) deleteAllSessions();
  });
  el.querySelectorAll('.ceb-session-item').forEach(btn => {
    btn.addEventListener('click', () => {
      currentSessionId = btn.dataset.id;
      agent.resetSession();
      renderSessions();
      renderChat();
      toggleDrawer(false);
    });
  });
  el.querySelectorAll('.ceb-session-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteSession(btn.dataset.id);
    });
  });
}

const CARDS_MARKER = '@@CARDS@@';

export function initialsFor(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Separe le texte court et les cartes structurees d'un message assistant. */
export function normalizeCardAttributes(cards) {
  if (!Array.isArray(cards)) return [];
  return cards.map((c, i) => {
    const card = c && typeof c === 'object' ? { ...c } : {};
    const rawTool = card.tool || card['data-tool'] || card.targetTool || '';
    const uiTypes = /^(profil|profile|school|ecole|pai|rank|school-progress|school-users|classe|eleve|utilisateur)$/i;
    let tool = (typeof rawTool === 'string' && rawTool.trim() && !uiTypes.test(rawTool.trim())) ? rawTool.trim() : '';
    if (!tool && card.type && !uiTypes.test(card.type)) tool = card.type;
    if (!tool) tool = 'compter_donnees';
    const id = card.id != null ? card.id : (card['data-id'] != null ? card['data-id'] : (card.targetId != null ? card.targetId : ''));
    const label = card.label || card['data-label'] || card.title || card.name || '';
    card.tool = tool;
    card.id = id;
    card.label = label;
    card['data-tool'] = tool;
    card['data-id'] = id;
    card['data-label'] = label;
    return card;
  });
}

export function parseAssistantMessage(text) {
  const raw = String(text ?? '');
  const idx = raw.indexOf(CARDS_MARKER);
  if (idx === -1) return { text: raw, cards: [] };
  const summary = raw.slice(0, idx).trim();
  let cards = [];
  try { cards = JSON.parse(raw.slice(idx + CARDS_MARKER.length)); } catch (_) { cards = []; }
  return { text: summary, cards: normalizeCardAttributes(cards) };
}

/** Rend une liste structuree en cartes modernes (avatar, nom, badge, sous-titre). */
export function renderCardsHtml(cards) {
  if (!Array.isArray(cards) || !cards.length) return '';
  const items = normalizeCardAttributes(cards).map(c => {
    const card = c;
    const title = escapeHtml(card.title || '');
    const subtitle = escapeHtml(card.subtitle || '');
    const badge = escapeHtml(card.badge || '');
    const tone = /^[a-z]+$/.test(String(card.tone || '')) ? String(card.tone) : 'blue';
    const initials = escapeHtml(card.initials || initialsFor(card.title || ''));
    const prompt = card.prompt || card.action || '';
    const tool = escapeAttr(card['data-tool'] || card.tool || '');
    const id = escapeAttr(card['data-id'] != null ? card['data-id'] : (card.id != null ? card.id : ''));
    const label = escapeAttr(card['data-label'] || card.label || card.title || '');
    const inner = `<div class="ceb-card-avatar ceb-card-avatar-${tone}">${initials}</div>
      <div class="ceb-card-body">
        <div class="ceb-card-title">${title}</div>
        ${subtitle ? `<div class="ceb-card-subtitle">${subtitle}</div>` : ''}
      </div>
      ${badge ? `<span class="ceb-card-badge ceb-card-badge-${tone}">${badge}</span>` : ''}`;
    if (tool || prompt) {
      const attrs = `${prompt ? `data-prompt="${escapeAttr(prompt)}" ` : ''}data-tool="${tool}" data-id="${id}" data-label="${label}"`;
      return `<button type="button" class="ceb-card ceb-card-${tone} ceb-card-clickable" ${attrs}>${inner}</button>`;
    }
    return `<div class="ceb-card ceb-card-${tone}" data-tool="${tool}" data-id="${id}" data-label="${label}">${inner}</div>`;
  }).join('');
  return `<div class="ceb-cards">${items}</div>`;
}

/** Un prompt du guide contient-il une variable a completer (ex. [Nom]) ? */
export function guidePromptHasVariable(prompt) {
  return /\[[^\]]+\]/.test(String(prompt || ''));
}

/** 'execute' si le prompt peut partir tel quel, sinon 'insert' dans la zone de saisie. */
export function resolveGuidePromptAction(prompt) {
  return guidePromptHasVariable(prompt) ? 'insert' : 'execute';
}

/** Rendu HTML du guide interactif par role (categories + questions cliquables). */
export function renderHelpGuideHtml(guide, role) {
  const cats = Array.isArray(guide) ? guide : [];
  const roleLabel = role ? escapeHtml(String(role).replace(/_/g, ' ')) : '';
  let body = `<div class="ceb-help-intro">Questions et commandes adaptées à votre rôle${roleLabel ? ' (' + roleLabel + ')' : ''}. Cliquez sur une question pour la poser.</div>`;
  cats.forEach(cat => {
    const items = (cat && Array.isArray(cat.items)) ? cat.items : [];
    if (!items.length) return;
    body += `<div class="ceb-help-cat">
      <div class="ceb-help-cat-title">${escapeHtml(cat.label || '')}</div>
      ${items.map(p => `<button type="button" class="ceb-help-item" data-prompt="${escapeAttr(p)}">${escapeHtml(p)}</button>`).join('')}
    </div>`;
  });
  return `<div class="ceb-help-guide">${body}</div>`;
}

function renderChat() {
  const el = container.querySelector('#cebChat');
  const sess = currentSession();
  el.innerHTML = sess.messages.map(m => {
    const cls = m.role === 'user' ? 'ceb-bubble-user' : 'ceb-bubble-assistant';
    const parsed = m.role === 'assistant' ? parseAssistantMessage(m.text) : { text: m.text, cards: [] };
    const cardsHtml = m.role === 'assistant' ? renderCardsHtml(parsed.cards) : '';
    return `<div class="ceb-msg ${cls}">
      <div class="ceb-bubble${cardsHtml ? ' ceb-bubble-has-cards' : ''}">${escapeHtml(parsed.text)}${cardsHtml}</div>
      <button class="ceb-copy-btn" data-text="${escapeAttr(parsed.text)}" type="button" title="Copier">${COPY_ICON}</button>
    </div>`;
  }).join('');
  // copy handlers
  el.querySelectorAll('.ceb-copy-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(btn.dataset.text); } catch {}
      btn.innerHTML = CHECK_ICON;
      setTimeout(() => { btn.innerHTML = COPY_ICON; }, 1500);
    });
  });
  // Cartes @@CARDS@@ : clic direct par ID vers l'outil cible, sans parseur de texte libre.
  el.querySelectorAll('.ceb-card[data-tool]').forEach(card => {
    card.addEventListener('click', async () => {
      if (!agent || typeof agent.executeDirectTool !== 'function') return;
      const tool = card.dataset.tool;
      const id = card.dataset.id;
      const label = card.dataset.label;
      setMissionStatus('Exécution...');
      try {
        const results = await agent.executeDirectTool(tool, { id, label, targetArgs: card._cardArgs });
        (results || []).forEach(r => addMessage('assistant', r));
      } catch (e) {
        addMessage('assistant', 'Erreur : ' + (e && e.message ? e.message : e));
      }
      setMissionStatus('');
    });
  });
  // Guide et cartes sans outil : le clic lance la question associee
  el.querySelectorAll('.ceb-card[data-prompt]:not([data-tool])').forEach(card => {
    card.addEventListener('click', () => selectHelpPrompt(card.dataset.prompt));
  });
  // boutons de confirmation si une action est en attente
  if (agent && typeof agent.pendingConfirmation !== 'undefined' && agent.pendingConfirmation) {
    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:8px;margin:8px 0;padding-left:4px';
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.textContent = 'Confirmer';
    yes.className = 'ceb-btn';
    yes.addEventListener('click', () => { const inp = container.querySelector('#cebInput'); inp.value = 'oui'; sendMessage(); });
    const no = document.createElement('button');
    no.type = 'button';
    no.textContent = 'Annuler';
    no.className = 'ceb-btn';
    no.style.background = '#64748b';
    no.addEventListener('click', () => { const inp = container.querySelector('#cebInput'); inp.value = 'non'; sendMessage(); });
    btns.appendChild(yes);
    btns.appendChild(no);
    el.appendChild(btns);
  }
  // auto scroll
  el.scrollTop = el.scrollHeight;
}

function addMessage(role, text) {
  const sess = currentSession();
  sess.messages.push({ role, text, at: Date.now() });
  if (sess.title === 'Nouvelle discussion' && role === 'user') {
    sess.title = text.slice(0, 40);
  }
  saveSessions(stateRef.profile.id, sessions);
  renderChat();
  renderSessions();
}

function setMissionStatus(status) {
  missionStatus = status || '';
  const el = container.querySelector('#cebStatus');
  if (!el) return;
  if (missionStatus) {
    el.style.display = 'block';
    el.textContent = missionStatus;
  } else {
    el.style.display = 'none';
    el.textContent = '';
  }
}

async function sendMessage() {
  const input = container.querySelector('#cebInput');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  input.style.height = 'auto';
  addMessage('user', text);
  setMissionStatus('Réflexion...');
  // show typing
  const chat = container.querySelector('#cebChat');
  const typing = document.createElement('div');
  typing.className = 'ceb-msg ceb-bubble-assistant';
  typing.innerHTML = '<div class="ceb-bubble ceb-typing">...</div>';
  chat.appendChild(typing);
  chat.scrollTop = chat.scrollHeight;

  setMissionStatus('Exécution...');
  try {
    const results = await agent.processMessage(text);
    typing.remove();
    (results || []).forEach(r => addMessage('assistant', r));
    setMissionStatus('');
    // Ne jamais re-rendre la vue pour une simple question :
    // uniquement si une donnee a ete modifiee en base.
    if (renderRef && agent && agent.memory && agent.memory.dataChanged) {
      try { renderRef(); } catch (_) {}
    }
    // Ecran ouvert par clic reel : reduire le panneau pour laisser voir l'ecran.
    if (agent && agent.memory && agent.memory.lastActionOpened) {
      setTimeout(() => { try { togglePanel(false); } catch (_) {} }, 250);
    }
  } catch (e) {
    typing.remove();
    setMissionStatus('');
    addMessage('assistant', 'Erreur : ' + (e && e.message ? e.message : e));
  }
}

async function handleFileImport(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  addMessage('user', `Import fichier : ${file.name}`);
  try {
    // dynamic import xlsx
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type:'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header:1 });
    addMessage('assistant', `Fichier lu : ${rows.length} lignes. Les eleves peuvent etre ajoutes via "ajoute [nom]".`);
  } catch (err) {
    addMessage('assistant', 'Import impossible : ' + (err && err.message ? err.message : err));
  }
}

let recognition = null;
let listening = false;
let recTimerInterval = null;
let recStart = 0;
function showRecordingBar() {
  const bar = container.querySelector('#cebRecordingBar');
  if (bar) bar.style.display = 'flex';
  recStart = Date.now();
  const timer = container.querySelector('#cebRecTimer');
  if (timer) timer.textContent = '0:00';
  if (recTimerInterval) clearInterval(recTimerInterval);
  recTimerInterval = setInterval(() => {
    const t = Math.floor((Date.now() - recStart) / 1000);
    const m = Math.floor(t / 60);
    const s = t % 60;
    const el = container.querySelector('#cebRecTimer');
    if (el) el.textContent = m + ':' + String(s).padStart(2, '0');
  }, 1000);
}
function hideRecordingBar() {
  const bar = container.querySelector('#cebRecordingBar');
  if (bar) bar.style.display = 'none';
  if (recTimerInterval) { clearInterval(recTimerInterval); recTimerInterval = null; }
}
function toggleVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    addMessage('assistant', 'Dictée vocale non supportée par ce navigateur.');
    return;
  }
  if (listening && recognition) {
    recognition.stop();
    listening = false;
    container.querySelector('#cebVoiceBtn').classList.remove('listening');
    hideRecordingBar();
    return;
  }
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'fr-FR';
  const input = container.querySelector('#cebInput');
  recognition.onresult = (ev) => {
    let transcript = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      transcript += ev.results[i][0].transcript;
    }
    if (transcript) {
      input.value = (input.value ? input.value + ' ' : '') + transcript;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 120) + 'px';
    }
  };
  recognition.onend = () => {
    listening = false;
    container.querySelector('#cebVoiceBtn')?.classList.remove('listening');
    hideRecordingBar();
  };
  recognition.start();
  listening = true;
  container.querySelector('#cebVoiceBtn').classList.add('listening');
  showRecordingBar();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function escapeAttr(s) {
  return String(s ?? '').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function injectStyles() {
  if (document.getElementById('cebAssistantStyles')) return;
  const style = document.createElement('style');
  style.id = 'cebAssistantStyles';
  style.textContent = `
  #cebAssistantRoot{position:fixed;bottom:20px;right:20px;z-index:99999;font-family:Inter,system-ui,sans-serif}
  .ceb-fab{position:fixed;bottom:20px;right:20px;z-index:99999;display:flex;flex-direction:column;align-items:center;gap:4px;background:transparent;border:none;cursor:pointer;padding:0}
  .ceb-fab-mascot{filter:drop-shadow(0 4px 8px rgba(0,0,0,.25));transition:transform .2s}
  .ceb-fab:hover .ceb-fab-mascot{transform:scale(1.08)}
  .ceb-fab-badge{background:#047857;color:#fff;font-size:12px;font-weight:600;padding:4px 10px;border-radius:999px;box-shadow:0 2px 6px rgba(0,0,0,.2)}
  .ceb-panel{position:fixed;bottom:20px;right:20px;width:400px;max-width:100vw;height:calc(100vh - 40px);max-height:calc(100vh - 40px);background:#fff;box-shadow:-4px 0 24px rgba(0,0,0,.15);transform:translateX(100%);transition:transform .25s ease;display:flex;flex-direction:column;z-index:99999}
  .ceb-panel.open{transform:translateX(0)}
  .ceb-panel:not(.open){visibility:hidden;pointer-events:none;}
  .ceb-drawer:not(.open){visibility:hidden;pointer-events:none;}
  @media (min-width:769px){.ceb-panel.open{top:0;right:0;bottom:0;left:auto;width:360px;height:100vh;max-height:100vh;border-radius:0;transform:translateX(0)} .ceb-panel.open.ceb-panel-fullscreen{width:50vw}}
  .ceb-panel-header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #e2e8f0;background:#047857;color:#fff}
  .ceb-panel-title{font-weight:700;font-size:16px}
  .ceb-icon-btn{background:transparent;border:none;cursor:pointer;font-size:18px;color:#fff;padding:4px 8px;border-radius:6px}
  .ceb-icon-btn:hover{background:rgba(255,255,255,.15)}
  .ceb-panel-body{flex:1;display:flex;flex-direction:column;overflow:hidden}
  .ceb-sessions{display:flex;flex-wrap:wrap;gap:6px;padding:10px;border-bottom:1px solid #e2e8f0;max-height:120px;overflow:auto}
  .ceb-new-session{background:#047857;color:#fff;border:none;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;font-weight:600}
  .ceb-session-item{background:#f1f5f9;border:none;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer}
  .ceb-session-item.active{background:#dcfce7;color:#065f46;font-weight:600}
  .ceb-chat{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
  .ceb-msg{display:flex;align-items:flex-end;gap:6px;max-width:100%}
  .ceb-bubble-user{justify-content:flex-end}
  .ceb-bubble{padding:8px 12px;border-radius:12px;font-size:14px;line-height:1.4;max-width:85%;white-space:pre-wrap;word-break:break-word}
  .ceb-bubble-user .ceb-bubble{background:#047857;color:#fff;border-bottom-right-radius:4px}
  .ceb-bubble-assistant .ceb-bubble{background:#f1f5f9;color:#1e293b;border-bottom-left-radius:4px}
  .ceb-copy-btn{background:transparent;border:none;cursor:pointer;color:#94a3b8;padding:2px;opacity:0;transition:opacity .15s}
  .ceb-msg:hover .ceb-copy-btn{opacity:1}
  .ceb-composer{display:flex;align-items:flex-end;gap:6px;padding:10px;border-top:1px solid #e2e8f0;background:#fff}
  .ceb-input{flex:1;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font-size:14px;resize:none;max-height:120px;font-family:inherit}
  .ceb-send-btn{background:#047857;color:#fff;border:none;border-radius:10px;padding:8px 10px;cursor:pointer;display:flex;align-items:center}
  .ceb-send-btn:hover{background:#065f46}
  .ceb-icon-btn.listening{color:#dc2626}
  .ceb-typing{opacity:.6;font-style:italic}
  .ceb-bubble-has-cards{max-width:100%;width:100%}
  .ceb-cards{display:flex;flex-direction:column;gap:8px;margin-top:10px;white-space:normal;text-align:left}
  .ceb-card{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;box-shadow:0 1px 3px rgba(15,23,42,.06)}
  .ceb-card-avatar{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;color:#fff;flex-shrink:0;letter-spacing:.5px}
  .ceb-card-avatar-blue{background:#2563eb}.ceb-card-avatar-green{background:#059669}.ceb-card-avatar-amber{background:#d97706}.ceb-card-avatar-red{background:#dc2626}.ceb-card-avatar-purple{background:#7c3aed}.ceb-card-avatar-teal{background:#0d9488}.ceb-card-avatar-orange{background:#ea580c}.ceb-card-avatar-gray{background:#64748b}
  .ceb-card-body{flex:1;min-width:0}
  .ceb-card-title{font-weight:700;font-size:14px;color:#0f172a;line-height:1.3;word-break:break-word}
  .ceb-card-subtitle{font-size:12px;color:#64748b;margin-top:2px;line-height:1.35;word-break:break-word}
  .ceb-card-badge{font-size:11px;font-weight:600;padding:3px 9px;border-radius:999px;white-space:nowrap;flex-shrink:0}
  .ceb-card-badge-blue{background:#dbeafe;color:#1d4ed8}.ceb-card-badge-green{background:#dcfce7;color:#166534}.ceb-card-badge-amber{background:#fef3c7;color:#92400e}.ceb-card-badge-red{background:#fee2e2;color:#b91c1c}.ceb-card-badge-purple{background:#ede9fe;color:#6d28d9}.ceb-card-badge-teal{background:#ccfbf1;color:#0f766e}.ceb-card-badge-orange{background:#ffedd5;color:#c2410c}.ceb-card-badge-gray{background:#e2e8f0;color:#334155}
  .ceb-settings{padding:10px;border-top:1px solid #e2e8f0;background:#f8fafc}
  .ceb-settings h4{margin:0 0 6px;font-size:13px}
  .ceb-settings input,.ceb-settings select{width:100%;margin-bottom:6px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px}
  .ceb-btn{background:#047857;color:#fff;border:none;border-radius:6px;padding:6px 12px;cursor:pointer;font-size:13px}
  @media (max-width:768px){.ceb-panel.open{top:auto;left:0;right:0;bottom:0;width:100vw;height:44vh;max-height:44vh;border-radius:18px 18px 0 0;transform:translateX(0)} .ceb-panel.open.ceb-panel-fullscreen{height:100dvh;border-radius:0} .ceb-panel-header{padding-top:calc(env(safe-area-inset-top,0px)+14px) !important}}
  .ceb-hamburger{display:flex;flex-direction:column;gap:3px;padding:6px 8px}
  .ceb-hamburger-line{display:block;width:18px;height:2px;background:#fff;border-radius:2px}
  .ceb-drawer{position:absolute;top:0;left:0;width:260px;max-width:80vw;height:100%;background:#fff;box-shadow:2px 0 12px rgba(0,0,0,.15);transform:translateX(-100%);transition:transform .25s ease;z-index:10;display:flex;flex-direction:column}
  .ceb-drawer.open{transform:translateX(0)}
  .ceb-drawer-backdrop{position:absolute;inset:0;background:rgba(0,0,0,.35);opacity:0;pointer-events:none;transition:opacity .25s ease;z-index:9}
  .ceb-drawer-backdrop.open{opacity:1;pointer-events:auto}
  .ceb-drawer-header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #e2e8f0;background:#047857;color:#fff}
  .ceb-drawer-title{font-weight:700;font-size:15px}
  .ceb-drawer-close{color:#fff}
  .ceb-drawer .ceb-sessions{flex:1;max-height:none;flex-direction:column;flex-wrap:nowrap;overflow:auto;padding:10px}
  .ceb-drawer .ceb-session-item{width:100%;text-align:left}
  .ceb-status{padding:6px 12px;font-size:12px;color:#065f46;background:#dcfce7;border-bottom:1px solid #bbf7d0}
  .ceb-composer{display:flex;align-items:center;gap:6px;padding:8px 10px;border-top:1px solid #e2e8f0;background:#fff;border-radius:0 0 12px 12px}
  .ceb-composer-icon{background:transparent;border:none;cursor:pointer;font-size:18px;color:#64748b;padding:4px 6px;border-radius:8px}
  .ceb-composer-icon:hover{background:#f1f5f9}
  .ceb-input{flex:1;border:1px solid #cbd5e1;border-radius:999px;padding:8px 14px;font-size:14px;resize:none;max-height:120px;font-family:inherit;background:#f8fafc}
  .ceb-send-btn{background:#047857;color:#fff;border:none;border-radius:999px;padding:8px 10px;cursor:pointer;display:flex;align-items:center;justify-content:center;min-width:36px;min-height:36px}
  .ceb-send-btn:hover{background:#065f46}
  @media (max-width:768px){.ceb-drawer{width:85vw}}
  .ceb-help-btn{font-size:12px;font-weight:600;padding:5px 9px;white-space:nowrap}
  .ceb-help-drawer{position:absolute;top:0;right:0;bottom:0;width:320px;max-width:88%;background:#fff;box-shadow:-2px 0 14px rgba(0,0,0,.18);transform:translateX(100%);transition:transform .25s ease;z-index:12;display:flex;flex-direction:column}
  .ceb-help-drawer.open{transform:translateX(0)}
  .ceb-help-drawer:not(.open){visibility:hidden;pointer-events:none}
  .ceb-help-backdrop{z-index:11}
  .ceb-help-content{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:12px}
  .ceb-help-intro{font-size:12px;color:#475569;line-height:1.4}
  .ceb-help-cat-title{font-size:12px;font-weight:700;color:#047857;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px}
  .ceb-help-item{display:block;width:100%;text-align:left;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font-size:13px;color:#0f172a;cursor:pointer;margin-bottom:5px;line-height:1.35}
  .ceb-help-item:hover{background:#dcfce7;border-color:#86efac}
  .ceb-card-clickable{cursor:pointer;font-family:inherit;width:100%;text-align:left;transition:transform .12s ease,box-shadow .12s ease}
  .ceb-card-clickable:hover{transform:translateY(-1px);box-shadow:0 4px 10px rgba(15,23,42,.12);border-color:#86efac}
  .ceb-session-row{display:flex;align-items:center;gap:4px;width:100%}
  .ceb-session-row .ceb-session-item{flex:1;min-width:0}
  .ceb-session-delete{background:transparent;border:none;cursor:pointer;color:#94a3b8;padding:4px;border-radius:6px;display:flex;align-items:center}
  .ceb-session-delete:hover{color:#dc2626;background:#fee2e2}
  .ceb-clear-all{background:#f1f5f9;border:none;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;color:#475569;display:flex;align-items:center;gap:4px;margin-bottom:6px;width:100%}
  .ceb-clear-all:hover{background:#fee2e2;color:#dc2626}
  .ceb-recording-bar{display:flex;align-items:center;gap:10px;padding:8px 12px;border-top:1px solid #e2e8f0;background:#fef2f2}
  .ceb-rec-btn{border:none;border-radius:999px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:16px;font-weight:700}
  .ceb-rec-cancel{background:#e2e8f0;color:#475569}
  .ceb-rec-cancel:hover{background:#cbd5e1}
  .ceb-rec-validate{background:#047857;color:#fff}
  .ceb-rec-validate:hover{background:#065f46}
  .ceb-rec-waves{display:flex;align-items:center;gap:3px;flex:1;justify-content:center;height:24px}
  .ceb-rec-waves span{display:block;width:3px;height:8px;background:#dc2626;border-radius:2px;animation:cebWave 1s ease-in-out infinite}
  .ceb-rec-waves span:nth-child(2){animation-delay:.1s}
  .ceb-rec-waves span:nth-child(3){animation-delay:.2s}
  .ceb-rec-waves span:nth-child(4){animation-delay:.3s}
  .ceb-rec-waves span:nth-child(5){animation-delay:.4s}
  @keyframes cebWave{0%,100%{height:8px}50%{height:20px}}
  .ceb-rec-timer{font-size:13px;font-weight:600;color:#dc2626;min-width:36px;text-align:center}
  `;
  document.head.appendChild(style);
}

export { MASCOT_SVG };
