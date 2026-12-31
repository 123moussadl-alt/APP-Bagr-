/**
 * Agent — Interface moderne style ChatGPT (panneau latéral PC / bottom-sheet mobile).
 * Déclencheur discret déplaçable, historique fluide, cartes interactives,
 * dictée vocale fr-FR et suggestions dynamiques selon l'écran actif.
 */

import { createEngine } from './semanticBrain.js';
import { contextBadge, escapeHtml, isAgentAllowedRole } from './contextLoader.js';

function storedAgentName() {
  try { return String(localStorage.getItem('educ_agent_name') || '').trim() || "Éduc'IA"; } catch (_) { return "Éduc'IA"; }
}

const STYLE_ID = 'educ-agent-styles';
const POS_KEY = 'educ_agent_fab_pos';

const CSS = `
#educ-agent-root, #educ-agent-root * { box-sizing: border-box; }
#educ-agent-root.edu-agent-denied { display: none !important; }
.edu-agent-erase {
  height: 34px; padding: 0 10px; border-radius: 999px; border: 0; cursor: pointer; flex: 0 0 auto;
  background: #fef2f2; color: #b91c1c; font: 700 11.5px/1 inherit; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 4px; transition: background .15s ease;
}
.edu-agent-erase:hover { background: #fee2e2; }
#educ-agent-fab {
  position: fixed; top: 12px; right: 64px; bottom: auto; left: auto; z-index: 99999;
  display: inline-flex; align-items: center; gap: 7px;
  height: 46px; padding: 0 15px; border-radius: 999px; border: 0; cursor: pointer;
  background: linear-gradient(135deg,#14532d,#16a34a); color: #fff; font-family: inherit; font-size: 13px; font-weight: 700; line-height: 1;
  box-shadow: 0 8px 24px rgba(20,83,45,.35); touch-action: none; user-select: none;
  transition: transform .15s ease, box-shadow .15s ease; white-space: nowrap;
}
#educ-agent-fab:hover { transform: translateY(-1px); box-shadow: 0 10px 28px rgba(20,83,45,.45); }
#educ-agent-fab svg { width: 16px; height: 16px; flex: 0 0 auto; }
#educ-agent-fab.dragging { cursor: grabbing; transform: scale(1.04); }
#educ-agent-fab[hidden] { display: none; }

#educ-agent-panel {
  position: fixed; z-index: 99985; top: 14px; right: 14px; bottom: 14px; width: min(420px, calc(100vw - 28px));
  display: flex; flex-direction: column; background: #fff; color: #111827;
  border: 1px solid #e5e7eb; border-radius: 22px; overflow: hidden;
  box-shadow: 0 24px 70px rgba(15,23,42,.30); font-family: inherit;
  transform: translateY(18px) scale(.98); opacity: 0; pointer-events: none;
  transition: transform .18s ease, opacity .18s ease;
}
#educ-agent-panel.open { transform: translateY(0) scale(1); opacity: 1; pointer-events: auto; }

.edu-agent-head {
  display: flex; align-items: center; gap: 8px; padding: 11px 12px;
  background: #fff; border-bottom: 1px solid #eef0f3; flex: 0 0 auto;
}
.edu-agent-reset {
  width: 34px; height: 34px; border-radius: 999px; border: 0; cursor: pointer; flex: 0 0 auto;
  background: #f3f4f6; color: #374151; display: inline-flex; align-items: center; justify-content: center;
  transition: background .15s ease;
}
.edu-agent-reset:hover { background: #e5e7eb; }
.edu-agent-reset svg { width: 17px; height: 17px; }
.edu-agent-headtext { flex: 1 1 auto; min-width: 0; }
.edu-agent-title { font-weight: 800; font-size: 14px; line-height: 1.2; color: #14532d; margin: 0; }
.edu-agent-badge {
  display: block; margin-top: 2px; font-size: 10.5px; font-weight: 600; color: #6b7280;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.edu-agent-close {
  width: 34px; height: 34px; border-radius: 999px; border: 0; cursor: pointer; flex: 0 0 auto;
  background: #f3f4f6; color: #111827; font-size: 15px; font-weight: 700;
}
.edu-agent-close:hover { background: #e5e7eb; }

.edu-agent-messages {
  flex: 1 1 auto; overflow-y: auto; padding: 14px 12px 6px; display: flex; flex-direction: column; gap: 10px;
  background: #f9fafb; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
}
.edu-agent-row { display: flex; width: 100%; }
.edu-agent-row.user { justify-content: flex-end; }
.edu-agent-row.bot { justify-content: flex-start; }
.edu-agent-bubble {
  max-width: 92%; padding: 10px 13px; border-radius: 18px; font-size: 13.5px; line-height: 1.48;
  word-wrap: break-word; overflow-wrap: anywhere;
}
.edu-agent-row.user .edu-agent-bubble {
  background: #15803d; color: #fff; border-bottom-right-radius: 5px; white-space: pre-wrap;
}
.edu-agent-row.bot .edu-agent-bubble {
  background: #fff; color: #111827; border: 1px solid #e5e7eb; border-bottom-left-radius: 5px;
  box-shadow: 0 1px 2px rgba(15,23,42,.04);
}
.edu-agent-bubble a { color: #15803d; }
.edu-agent-bubble ul { margin: 6px 0 6px 17px; padding: 0; }
.edu-agent-typing { display: inline-flex; gap: 4px; align-items: center; padding: 4px 2px; }
.edu-agent-typing i { width: 6px; height: 6px; border-radius: 50%; background: #9ca3af; animation: eduAgentDot 1s infinite ease-in-out; }
.edu-agent-typing i:nth-child(2) { animation-delay: .15s; }
.edu-agent-typing i:nth-child(3) { animation-delay: .3s; }
@keyframes eduAgentDot { 0%,80%,100% { opacity:.25; transform:translateY(0); } 40% { opacity:1; transform:translateY(-3px); } }

.edu-agent-chips {
  display: flex; gap: 7px; overflow-x: auto; padding: 8px 12px 4px; flex: 0 0 auto;
  background: #fff; scrollbar-width: none;
}
.edu-agent-chips::-webkit-scrollbar { display: none; }
.edu-agent-chip {
  flex: 0 0 auto; max-width: 78vw; border: 1px solid #d1d5db; background: #fff; color: #14532d;
  border-radius: 999px; padding: 7px 12px; font: 600 12px/1.2 inherit; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: background .15s ease, border-color .15s ease;
}
.edu-agent-chip:hover { background: #f0fdf4; border-color: #86efac; }
.edu-agent-chip.action { white-space: normal; text-align: left; }

.edu-agent-inputbar {
  flex: 0 0 auto; display: flex; align-items: flex-end; gap: 7px; margin: 6px 10px 10px; padding: 6px 6px 6px 14px;
  background: #fff; border: 1.5px solid #d1d5db; border-radius: 26px; box-shadow: 0 2px 10px rgba(15,23,42,.05);
}
.edu-agent-inputbar:focus-within { border-color: #16a34a; box-shadow: 0 0 0 3px rgba(22,163,74,.12); }
.edu-agent-input {
  flex: 1 1 auto; border: 0; outline: 0; resize: none; background: transparent; color: #111827;
  font: 14px/1.4 inherit; min-height: 22px; max-height: 108px; padding: 7px 0; margin: 0;
}
.edu-agent-input::placeholder { color: #9ca3af; }
.edu-agent-mic {
  width: 38px; height: 38px; border-radius: 999px; border: 0; cursor: pointer; flex: 0 0 auto;
  background: #f3f4f6; color: #374151; display: inline-flex; align-items: center; justify-content: center;
  transition: background .15s ease, color .15s ease;
}
.edu-agent-mic:hover { background: #e5e7eb; }
.edu-agent-mic svg { width: 18px; height: 18px; }
.edu-agent-mic.listening { background: #fee2e2; color: #b91c1c; animation: eduAgentPulse 1.2s infinite ease-in-out; }
@keyframes eduAgentPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(220,38,38,.35); } 50% { box-shadow: 0 0 0 7px rgba(220,38,38,0); } }
.edu-agent-send {
  width: 38px; height: 38px; border-radius: 999px; border: 0; cursor: pointer; flex: 0 0 auto;
  background: #111827; color: #fff; display: inline-flex; align-items: center; justify-content: center;
  transition: background .15s ease, opacity .15s ease;
}
.edu-agent-send:hover { background: #15803d; }
.edu-agent-send:disabled { opacity: .45; cursor: not-allowed; }
.edu-agent-send svg { width: 18px; height: 18px; }

.edu-agent-card {
  margin-top: 9px; border: 1px solid #dbeafe; border-radius: 14px; overflow: hidden; background: #fff;
}
.edu-agent-card.warn { border-color: #fcd34d; }
.edu-agent-card.danger { border-color: #fca5a5; }
.edu-agent-card-head {
  padding: 10px 12px; background: #f0fdf4; border-bottom: 1px solid #e5e7eb;
}
.edu-agent-card.warn .edu-agent-card-head { background: #fffbeb; }
.edu-agent-card.danger .edu-agent-card-head { background: #fef2f2; }
.edu-agent-card-head strong { font-size: 13.5px; color: #111827; }
.edu-agent-card-ctx {
  margin-top: 4px; font-size: 10.5px; color: #64748b; line-height: 1.35;
}
.edu-agent-card-body { padding: 10px 12px; font-size: 13px; color: #111827; }
.edu-agent-fields { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.edu-agent-field label {
  display: block; font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 3px;
}
.edu-agent-field input[type="text"], .edu-agent-field input[type="number"],
.edu-agent-field input[type="date"], .edu-agent-field select, .edu-agent-field textarea {
  width: 100%; padding: 9px 10px; border: 1px solid #cbd5e1; border-radius: 10px;
  font: 14px/1.3 inherit; color: #111827; background: #fff; outline: 0;
}
.edu-agent-field textarea { min-height: 54px; resize: vertical; }
.edu-agent-field input:focus, .edu-agent-field select:focus, .edu-agent-field textarea:focus {
  border-color: #16a34a; box-shadow: 0 0 0 3px rgba(22,163,74,.12);
}
.edu-agent-check { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: #374151; }
.edu-agent-check input { width: 20px; height: 20px; accent-color: #16a34a; }
.edu-agent-card-actions { display: flex; gap: 8px; flex-wrap: wrap; padding: 0 12px 12px; }
.edu-agent-confirm {
  flex: 1 1 120px; min-height: 44px; border-radius: 12px; border: 0; cursor: pointer;
  background: #16a34a; color: #fff; font: 800 13.5px/1 inherit; padding: 10px 12px;
  transition: filter .15s ease;
}
.edu-agent-card.danger .edu-agent-confirm { background: #dc2626; }
.edu-agent-confirm:hover { filter: brightness(1.06); }
.edu-agent-cancel {
  flex: 1 1 100px; min-height: 44px; border-radius: 12px; border: 1px solid #cbd5e1; cursor: pointer;
  background: #fff; color: #334155; font: 700 13.5px/1 inherit; padding: 10px 12px;
}
.edu-agent-confirm:disabled, .edu-agent-cancel:disabled { opacity: .5; cursor: not-allowed; }
.edu-agent-card-result { padding: 10px 12px; font-size: 13px; font-weight: 600; }
.edu-agent-card-result.ok { color: #166534; background: #f0fdf4; }
.edu-agent-card-result.err { color: #b91c1c; background: #fef2f2; }
.edu-agent-card-result.muted { color: #64748b; background: #f8fafc; }
.edu-agent-card.cancelled { opacity: .65; }

@media (max-width: 640px) {
  #educ-agent-panel {
    top: auto; left: 0; right: 0; bottom: 0; width: 100%; height: min(88vh, 760px);
    border-radius: 22px 22px 0 0; border-left: 0; border-right: 0; border-bottom: 0;
    transform: translateY(40px); padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  #educ-agent-panel.open { transform: translateY(0); }
  .edu-agent-bubble { font-size: 14px; }
  .edu-agent-input { font-size: 16px; } /* évite le zoom automatique iOS */
  #educ-agent-fab { height: 50px; padding: 0 16px; font-size: 14px; }
}
`;

/* ------------------------------------------------------------------ */
/* Icônes SVG                                                          */
/* ------------------------------------------------------------------ */

const ICON_SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const ICON_RESET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 9h14"/><path d="M5 15h14"/></svg>';
const ICON_MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8.5 21h7"/></svg>';
const ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg>';

function esc(value) { return escapeHtml(value); }

function fieldHtml(field) {
  const name = esc(field.name);
  const req = field.required ? ' required' : '';
  const label = `${esc(field.label || field.name)}${field.required ? ' *' : ''}`;
  if (field.type === 'checkbox') {
    return `<div class="edu-agent-field"><label class="edu-agent-check"><input type="checkbox" data-agent-field="${name}"${field.value ? ' checked' : ''}> ${label}</label></div>`;
  }
  if (field.type === 'select') {
    const opts = (field.options || []).map(opt => {
      const value = typeof opt === 'object' ? opt.value : opt;
      const text = typeof opt === 'object' ? (opt.label ?? opt.value) : opt;
      return `<option value="${esc(value)}"${String(value) === String(field.value ?? '') ? ' selected' : ''}>${esc(text)}</option>`;
    }).join('');
    return `<div class="edu-agent-field"><label>${label}</label><select data-agent-field="${name}"${req}>${opts}</select></div>`;
  }
  if (field.type === 'textarea') {
    return `<div class="edu-agent-field"><label>${label}</label><textarea data-agent-field="${name}"${req} placeholder="${esc(field.placeholder || '')}">${esc(field.value ?? '')}</textarea></div>`;
  }
  const type = field.type === 'number' || field.type === 'date' ? field.type : 'text';
  const extra = [
    type === 'number' && field.min != null ? `min="${esc(field.min)}"` : '',
    type === 'number' && field.max != null ? `max="${esc(field.max)}"` : '',
    type === 'number' && field.step != null ? `step="${esc(field.step)}"` : '',
    type === 'number' ? 'inputmode="decimal"' : ''
  ].filter(Boolean).join(' ');
  return `<div class="edu-agent-field"><label>${label}</label><input type="${type}" data-agent-field="${name}" value="${esc(field.value ?? '')}" placeholder="${esc(field.placeholder || '')}"${extra ? ' ' + extra : ''}${req}></div>`;
}

/**
 * Point d'entrée public. Appelé par src/main.js dès que state.user et state.profile sont actifs.
 * Idempotent : un seul widget par page.
 */
export function initAgentWidget(state, render, getSupabase) {
  if (typeof document === 'undefined' || !document.body) return null;
  if (window.__educAgentWidget) {
    window.__educAgentWidget.updateRefs(state, render, getSupabase);
    const existingRoot = document.getElementById('educ-agent-root');
    if (existingRoot && isAgentAllowedRole(state || {})) {
      existingRoot.style.display = 'block';
      const existingFab = existingRoot.querySelector('#educ-agent-fab');
      if (existingFab && !existingRoot.querySelector('#educ-agent-panel.open')) existingFab.hidden = false;
    }
    return window.__educAgentWidget;
  }

  // Conteneur résiduel sans widget associé (ancien montage) : on le remplace proprement.
  const staleRoot = document.getElementById('educ-agent-root');
  if (staleRoot) staleRoot.remove();

  // Styles
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const root = document.createElement('div');
  root.id = 'educ-agent-root';
  root.innerHTML = `
    <button id="educ-agent-fab" type="button" aria-label="Ouvrir l'assistant IA">
      ${ICON_SPARK}<span>Agent</span>
    </button>
    <section id="educ-agent-panel" role="dialog" aria-modal="false" aria-label="Assistant IA Éduc' Nakambé">
      <header class="edu-agent-head">
        <button class="edu-agent-reset" type="button" title="Réinitialiser la discussion" aria-label="Réinitialiser la discussion">${ICON_RESET}</button>
        <div class="edu-agent-headtext">
          <div class="edu-agent-title" id="educ-agent-title">Éduc'IA</div>
          <span class="edu-agent-badge" id="educ-agent-badge"></span>
        </div>
        <button class="edu-agent-erase" type="button" title="Effacer la conversation" aria-label="Effacer la conversation">🗑️ Effacer</button>
        <button class="edu-agent-close" type="button" aria-label="Fermer l'assistant">✕</button>
      </header>
      <div class="edu-agent-messages" id="educ-agent-messages" aria-live="polite"></div>
      <div class="edu-agent-chips" id="educ-agent-chips"></div>
      <div class="edu-agent-inputbar">
        <textarea class="edu-agent-input" id="educ-agent-input" rows="1" placeholder="Posez votre question ou demandez une action…" autocomplete="off"></textarea>
        <button class="edu-agent-mic" type="button" title="Dicter à la voix" aria-label="Dicter à la voix">${ICON_MIC}</button>
        <button class="edu-agent-send" type="button" title="Envoyer" aria-label="Envoyer">${ICON_SEND}</button>
      </div>
    </section>`;
  document.body.appendChild(root);

  const $ = sel => root.querySelector(sel);
  const fab = $('#educ-agent-fab');
  const panel = $('#educ-agent-panel');
  const messages = $('#educ-agent-messages');
  const chips = $('#educ-agent-chips');
  const input = $('#educ-agent-input');
  const sendBtn = root.querySelector('.edu-agent-send');
  const micBtn = root.querySelector('.edu-agent-mic');
  const resetBtn = root.querySelector('.edu-agent-reset');
  const eraseBtn = root.querySelector('.edu-agent-erase');
  const closeBtn = root.querySelector('.edu-agent-close');
  const badge = $('#educ-agent-badge');
  const titleEl = $('#educ-agent-title');

  let refs = { state, render, getSupabase };
  let engine = createEngine({ state, render, getSupabase });
  let opened = false;
  let pending = false;
  let welcomed = false;
  let recognizing = false;
  let recognition = null;

  function applyAccess() {
    const ok = isAgentAllowedRole(refs.state || {});
    root.classList.toggle('edu-agent-denied', !ok);
    if (!ok) {
      opened = false;
      panel.classList.remove('open');
      fab.hidden = true;
      try { stopRecognition(); } catch (_) {}
      return false;
    }
    return true;
  }

  function refreshTitle() {
    const name = storedAgentName();
    if (titleEl) titleEl.textContent = name;
    fab.setAttribute('aria-label', `Ouvrir ${name}`);
    panel.setAttribute('aria-label', `Assistant ${name}`);
  }

  function updateRefs(nextState, nextRender, nextGetSupabase) {
    refs = { state: nextState, render: nextRender, getSupabase: nextGetSupabase };
    engine.updateRefs?.({ state: nextState, render: nextRender, getSupabase: nextGetSupabase });
    refreshTitle();
    if (!applyAccess()) return;
    // Toujours réafficher le conteneur et le bouton s'il n'est pas en cours d'ouverture.
    root.style.display = 'block';
    if (!opened) fab.hidden = false;
    refreshBadge();
  }

  function refreshBadge() {
    try {
      badge.textContent = engine.contextBadge() || '';
      badge.title = badge.textContent;
    } catch (_) { badge.textContent = ''; }
  }

  function scrollBottom() {
    try { messages.scrollTop = messages.scrollHeight; } catch (_) {}
  }

  function pushUser(text) {
    const row = document.createElement('div');
    row.className = 'edu-agent-row user';
    const bubble = document.createElement('div');
    bubble.className = 'edu-agent-bubble';
    bubble.textContent = text;
    row.appendChild(bubble);
    messages.appendChild(row);
    scrollBottom();
  }

  function pushBot(html, options = {}) {
    const row = document.createElement('div');
    row.className = 'edu-agent-row bot';
    const bubble = document.createElement('div');
    bubble.className = 'edu-agent-bubble';
    bubble.innerHTML = html || '';
    row.appendChild(bubble);
    messages.appendChild(row);
    scrollBottom();
    return bubble;
  }

  function pushTyping() {
    const row = document.createElement('div');
    row.className = 'edu-agent-row bot';
    row.dataset.typing = '1';
    row.innerHTML = '<div class="edu-agent-bubble"><span class="edu-agent-typing"><i></i><i></i><i></i></span></div>';
    messages.appendChild(row);
    scrollBottom();
    return row;
  }

  function removeTyping() {
    messages.querySelectorAll('[data-typing="1"]').forEach(el => el.remove());
  }

  function renderSuggestions() {
    let list = [];
    try { list = engine.getSuggestions() || []; } catch (_) { list = []; }
    chips.innerHTML = '';
    list.slice(0, 6).forEach(text => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'edu-agent-chip';
      btn.textContent = text;
      btn.addEventListener('click', () => sendMessage(text));
      chips.appendChild(btn);
    });
  }

  function renderCard(card, bubble) {
    const wrap = document.createElement('div');
    wrap.className = `edu-agent-card ${card.tone === 'danger' ? 'danger' : (card.tone === 'warn' ? 'warn' : '')}`;
    wrap.dataset.cardId = card.id || '';
    wrap.innerHTML = `
      <div class="edu-agent-card-head">
        <strong>${esc(card.title || 'Confirmation')}</strong>
        ${card.context ? `<div class="edu-agent-card-ctx">${card.context}</div>` : ''}
      </div>
      <div class="edu-agent-card-body">
        ${card.html || ''}
        ${card.fields && card.fields.length ? `<div class="edu-agent-fields">${card.fields.map(fieldHtml).join('')}</div>` : ''}
      </div>
      <div class="edu-agent-card-actions">
        <button type="button" class="edu-agent-confirm">${esc(card.confirmLabel || '✅ Confirmer')}</button>
        <button type="button" class="edu-agent-cancel">${esc(card.cancelLabel || '❌ Annuler')}</button>
      </div>`;
    const confirmBtn = wrap.querySelector('.edu-agent-confirm');
    const cancelBtn = wrap.querySelector('.edu-agent-cancel');
    const actions = wrap.querySelector('.edu-agent-card-actions');
    const body = wrap.querySelector('.edu-agent-card-body');

    const finish = (tone, html) => {
      actions.remove();
      body.querySelectorAll('input,select,textarea,button').forEach(el => { el.disabled = true; });
      wrap.classList.add('cancelled');
      const res = document.createElement('div');
      res.className = `edu-agent-card-result ${tone}`;
      res.innerHTML = html;
      wrap.appendChild(res);
      scrollBottom();
    };

    cancelBtn.addEventListener('click', () => {
      finish('muted', 'Action annulée. Aucune donnée n’a été modifiée.');
    });

    confirmBtn.addEventListener('click', async () => {
      if (pending) return;
      const values = {};
      wrap.querySelectorAll('[data-agent-field]').forEach(el => {
        const key = el.dataset.agentField;
        values[key] = el.type === 'checkbox' ? el.checked : el.value;
      });
      // Validation native simple
      for (const field of (card.fields || [])) {
        if (field.required) {
          const v = values[field.name];
          if (v === '' || v == null) {
            const res = wrap.querySelector('.edu-agent-card-result');
            if (res) res.remove();
            const err = document.createElement('div');
            err.className = 'edu-agent-card-result err';
            err.textContent = `Champ obligatoire : ${field.label || field.name}`;
            wrap.appendChild(err);
            scrollBottom();
            return;
          }
        }
      }
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      const oldLabel = confirmBtn.textContent;
      confirmBtn.textContent = '⏳ Traitement…';
      try {
        const result = await card.onConfirm(values);
        finish('ok', result?.html || '✅ Action effectuée.');
        if (result?.buttons?.length) renderActionButtons(result.buttons, body);
        refreshBadge();
        renderSuggestions();
      } catch (error) {
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        confirmBtn.textContent = oldLabel;
        const res = wrap.querySelector('.edu-agent-card-result');
        if (res) res.remove();
        const err = document.createElement('div');
        err.className = 'edu-agent-card-result err';
        err.textContent = '❌ ' + (error?.message || String(error));
        wrap.appendChild(err);
        scrollBottom();
      }
    });
    bubble.appendChild(wrap);
    if (bubble.scrollHeight) scrollBottom();
  }

  function renderActionButtons(buttons, container) {
    if (!buttons || !buttons.length) return;
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;gap:7px;flex-wrap:wrap;margin-top:9px';
    buttons.forEach(btn => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'edu-agent-chip action';
      el.textContent = btn.label || 'Action';
      el.addEventListener('click', async () => {
        if (btn.kind === 'navigate') {
          pushUser(btn.label);
          const reply = await engine.navigateView(btn.view);
          pushBot(reply.html);
        } else if (btn.kind === 'send') {
          sendMessage(btn.text || btn.label);
        }
        renderSuggestions();
      });
      box.appendChild(el);
    });
    container.appendChild(box);
    scrollBottom();
  }

  function renderReply(reply) {
    if (!reply) return;
    if (reply.html) {
      const bubble = pushBot(reply.html);
      if (reply.buttons?.length) renderActionButtons(reply.buttons, bubble);
    }
    if (Array.isArray(reply.cards)) {
      reply.cards.forEach(card => {
        const row = document.createElement('div');
        row.className = 'edu-agent-row bot';
        const bubble = document.createElement('div');
        bubble.className = 'edu-agent-bubble';
        bubble.style.width = '100%';
        bubble.style.maxWidth = '100%';
        bubble.style.padding = '0';
        bubble.style.border = '0';
        bubble.style.background = 'transparent';
        bubble.style.boxShadow = 'none';
        row.appendChild(bubble);
        messages.appendChild(row);
        renderCard(card, bubble);
      });
    }
    scrollBottom();
  }

  async function sendMessage(text) {
    const clean = String(text ?? '').trim();
    if (!clean || pending) return;
    if (!refs.state?.user || !refs.state?.profile) {
      pushBot('🔐 Connectez-vous pour utiliser l’assistant.');
      return;
    }
    pending = true;
    sendBtn.disabled = true;
    input.value = '';
    input.style.height = 'auto';
    pushUser(clean);
    const typing = pushTyping();
    try {
      // micro-délai pour laisser le rendu se faire (interface fluide)
      await new Promise(resolve => setTimeout(resolve, 30));
      const reply = await engine.send(clean);
      typing.remove();
      renderReply(reply);
    } catch (error) {
      typing.remove();
      pushBot(`❌ ${esc(error?.message || String(error))}`);
    } finally {
      pending = false;
      sendBtn.disabled = false;
      refreshTitle();
      renderSuggestions();
      refreshBadge();
      scrollBottom();
    }
  }

  function showWelcome(force = false) {
    if (welcomed && !force) return;
    welcomed = true;
    if (force) messages.innerHTML = '';
    refreshTitle();
    refreshBadge();
    const name = storedAgentName();
    pushBot(`👋 <strong>Bonjour !</strong> Je suis <strong>${esc(name)}</strong>, votre assistant pour l’espace Titulaire et Directeur.<br>Demandez-moi d’ouvrir un écran, de consulter un élève par son numéro ou son prénom, le cahier classé, le PAI, les propositions de fin d’année, les absences groupées ou d’enregistrer une action. Toute écriture passe par une carte de confirmation.<br><span style="color:#64748b;font-size:12px">Parlez librement : familier, courant, soutenu, avec fautes ou SMS. Vous pouvez aussi me renommer : « Tu t’appelles [Nom] ».</span>`);
    renderSuggestions();
  }

  /* ---------- Ouverture / fermeture ---------- */

  function openPanel() {
    if (!refs.state?.user || !refs.state?.profile) return;
    if (!applyAccess()) return;
    opened = true;
    panel.classList.add('open');
    fab.hidden = true;
    showWelcome();
    renderSuggestions();
    refreshBadge();
    engine.prewarm?.();
    setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (_) {} }, 180);
  }

  function closePanel() {
    opened = false;
    panel.classList.remove('open');
    fab.hidden = false;
    stopRecognition();
  }

  fab.addEventListener('click', openPanel);
  closeBtn.addEventListener('click', closePanel);
  resetBtn.addEventListener('click', () => {
    engine.reset?.();
    showWelcome(true);
    refreshBadge();
    try { input.focus({ preventScroll: true }); } catch (_) {}
  });
  eraseBtn.addEventListener('click', () => {
    engine.reset?.();
    messages.innerHTML = '';
    welcomed = false;
    stopRecognition();
    showWelcome(true);
    refreshBadge();
    renderSuggestions();
    try { input.focus({ preventScroll: true }); } catch (_) {}
  });
  sendBtn.addEventListener('click', () => sendMessage(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage(input.value);
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 108) + 'px';
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && opened) closePanel();
  });

  /* ---------- Déplacement du déclencheur (doigt / souris) ---------- */

  (function setupDrag() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); } catch (_) {}
    const clamp = (left, top) => {
      const w = fab.offsetWidth || 110; const h = fab.offsetHeight || 46;
      return {
        left: Math.max(8, Math.min(window.innerWidth - w - 8, left)),
        top: Math.max(8, Math.min(window.innerHeight - h - 8, top))
      };
    };
    const place = (left, top) => {
      const p = clamp(left, top);
      fab.style.left = p.left + 'px';
      fab.style.top = p.top + 'px';
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    };
    const useDefaultPosition = () => {
      try { localStorage.removeItem(POS_KEY); } catch (_) {}
      fab.style.left = '';
      fab.style.top = '';
      fab.style.right = '';
      fab.style.bottom = '';
    };
    const insideViewport = (pos) => {
      if (!pos || !Number.isFinite(pos.left) || !Number.isFinite(pos.top)) return false;
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      if (vw <= 0 || vh <= 0) return false;
      const w = fab.offsetWidth || 110;
      const h = fab.offsetHeight || 46;
      return pos.left >= 8 && pos.top >= 8 && pos.left + w <= vw - 8 && pos.top + h <= vh - 8;
    };
    if (saved && insideViewport(saved)) {
      requestAnimationFrame(() => place(saved.left, saved.top));
    } else if (saved) {
      // Ancienne position enregistrée hors écran : retour à la position par défaut (haut droite).
      useDefaultPosition();
    }
    let drag = null;
    let moved = false;
    fab.addEventListener('pointerdown', (event) => {
      if (event.button != null && event.button !== 0) return;
      const rect = fab.getBoundingClientRect();
      drag = { startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top, id: event.pointerId };
      moved = false;
      try { fab.setPointerCapture(event.pointerId); } catch (_) {}
    });
    fab.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      fab.classList.add('dragging');
      place(drag.left + dx, drag.top + dy);
    });
    const end = (event) => {
      if (!drag || (event.pointerId != null && event.pointerId !== drag.id)) return;
      const wasMoved = moved;
      drag = null;
      fab.classList.remove('dragging');
      if (wasMoved) {
        const rect = fab.getBoundingClientRect();
        try { localStorage.setItem(POS_KEY, JSON.stringify({ left: rect.left, top: rect.top })); } catch (_) {}
        // Empêche le clic d'ouverture après un glissement
        const swallow = (e) => { e.preventDefault(); e.stopPropagation(); fab.removeEventListener('click', swallow, true); };
        fab.addEventListener('click', swallow, true);
      }
    };
    fab.addEventListener('pointerup', end);
    fab.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => {
      try {
        const raw = localStorage.getItem(POS_KEY);
        if (!raw) return;
        const pos = JSON.parse(raw);
        if (insideViewport(pos)) place(pos.left, pos.top);
        else useDefaultPosition();
      } catch (_) {}
    });
  })();

  /* ---------- Dictée vocale (Web Speech API, fr-FR) ---------- */

  function stopRecognition() {
    if (recognition && recognizing) {
      try { recognition.stop(); } catch (_) {}
    }
    recognizing = false;
    micBtn.classList.remove('listening');
  }

  function toggleRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      pushBot('🎤 La dictée vocale n’est pas prise en charge par ce navigateur. Vous pouvez écrire votre demande.');
      return;
    }
    if (recognizing) { stopRecognition(); return; }
    try {
      recognition = new SR();
    } catch (_) {
      pushBot('🎤 Impossible de démarrer la dictée vocale sur cet appareil.');
      return;
    }
    recognition.lang = 'fr-FR';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    const baseValue = input.value ? `${input.value.trim()} ` : '';
    recognition.onstart = () => {
      recognizing = true;
      micBtn.classList.add('listening');
      micBtn.title = 'Arrêter la dictée';
    };
    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript || '';
      }
      input.value = baseValue + transcript;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 108) + 'px';
    };
    recognition.onerror = (event) => {
      recognizing = false;
      micBtn.classList.remove('listening');
      micBtn.title = 'Dicter à la voix';
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        pushBot('🎤 Micro refusé. Autorisez le microphone dans le navigateur puis réessayez.');
      } else if (event.error === 'no-speech') {
        // silence : rien à signaler
      } else if (event.error !== 'aborted') {
        pushBot('🎤 Dictée interrompue. Réessayez ou écrivez votre demande.');
      }
    };
    recognition.onend = () => {
      recognizing = false;
      micBtn.classList.remove('listening');
      micBtn.title = 'Dicter à la voix';
    };
    try { recognition.start(); } catch (_) {
      recognizing = false;
      micBtn.classList.remove('listening');
    }
  }
  micBtn.addEventListener('click', toggleRecognition);

  /* ---------- Mise à jour des suggestions quand l'écran change ---------- */

  let navTimer = null;
  try {
    const target = document.getElementById('app') || document.body;
    const observer = new MutationObserver(() => {
      if (!opened) return;
      if (navTimer) clearTimeout(navTimer);
      navTimer = setTimeout(() => { refreshBadge(); renderSuggestions(); }, 450);
    });
    observer.observe(target, { childList: true, subtree: false });
    document.addEventListener('click', (event) => {
      if (!opened) return;
      const nav = event.target.closest?.('.nav-item[data-view], [data-admin-tab], [data-tab]');
      if (nav) setTimeout(() => { refreshBadge(); renderSuggestions(); }, 500);
    }, true);
  } catch (_) {}

  const widget = {
    root, engine,
    updateRefs,
    open: openPanel,
    close: closePanel,
    reset: () => { engine.reset?.(); showWelcome(true); },
    refresh: () => { refreshBadge(); renderSuggestions(); }
  };
  window.__educAgentWidget = widget;
  refreshTitle();
  if (!applyAccess()) {
    root.style.display = 'none';
    refreshBadge();
    return widget;
  }
  refreshBadge();
  return widget;
}
