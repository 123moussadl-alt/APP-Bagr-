/**
 * 💬 Assistant App Bagré — aide flottante, diagnostic de classe et actions sûres.
 * - Diagnostic : inspecte la classe chargée par le titulaire (élèves, matières,
 *   notes, trimestre actif, taux PAI) via window.__bagreAssistantContext.
 * - Actions : Abandon / Actif et Redouble / Passe / Exclu, limitées à la classe
 *   du titulaire, avec carte de confirmation ✅ Confirmer / ❌ Annuler.
 * - Questions générales : POST sans clé vers https://text.pollinations.ai/
 *   avec repli hors ligne propre.
 */

const ROOT_ID = 'bagreAssistantRoot';
const STYLE_ID = 'bagreAssistantStyles';
const POLLINATIONS_URL = 'https://text.pollinations.ai/';
const QUICK_CHIPS = [
  'Vérifier ce qui manque',
  'Comment dicter les notes ?',
  'Mettre un élève en abandon',
  'Faire redoubler un élève'
];
const SYSTEM_PROMPT = [
  "Tu es l'assistant d'App Bagré, l'application de gestion scolaire de la CEB de Bagré (Burkina Faso).",
  "Réponds en français simple, en 3 phrases maximum, sans jargon.",
  "Tu peux aider sur : la saisie des notes, la dictée vocale, les élèves, l'Abandon, les propositions de fin d'année (Redouble, Passe, Exclu), les bulletins, la fiche synthèse et le PAI.",
  "Ne demande jamais de données personnelles et ne donne pas d'instructions dangereuses."
].join(' ');

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[.,!?;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAbandonStatus(status) {
  const raw = String(status || '').trim().toLowerCase();
  return raw === 'a' || raw.includes('abandon');
}

function hasNoteValue(notes, studentId, subjectId) {
  return (notes || []).some(note =>
    String(note.studentId) === String(studentId)
    && String(note.subjectId) === String(subjectId)
    && note.value !== null
    && note.value !== undefined
    && String(note.value).trim() !== ''
  );
}

function formatRate(value) {
  const num = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(num)) return String(value);
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function dictationHelpText() {
  const supported = typeof window !== 'undefined'
    && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  return [
    '🎤 Dicter les notes :',
    '1. Ouvrez « Notes » puis l’onglet « 👤 Saisie par élève ».',
    '2. Touchez « 🎤 Dicter les notes » et autorisez le microphone.',
    '3. Dites une note (« 7 », « 7,5 », « 7 virgule 5 ») : elle s’écrit et la matière suivante s’allume en vert.',
    '4. Dites « passer » ou « suivant » pour sauter une matière, « corriger » ou « retour » pour revenir en arrière.',
    '5. La dictée s’arrête seule à la dernière matière : vérifiez puis touchez « Enregistrer & Élève suivant → ».',
    supported
      ? 'Astuce : parlez dans un endroit calme, près du micro.'
      : '⚠️ Ce navigateur ne propose pas la dictée vocale. Utilisez Chrome ou Edge sur Android ou ordinateur.'
  ].join('\n');
}

function offlineFallbackText(prefix = '') {
  return [
    prefix,
    '📴 Je n’ai pas accès à l’aide en ligne pour l’instant.',
    'Je peux quand même :',
    '• vérifier ce qui manque dans votre classe (« Vérifier ce qui manque ») ;',
    '• expliquer la dictée des notes (« Comment dicter les notes ? ») ;',
    '• préparer un Abandon, un redoublement ou un passage (avec confirmation).'
  ].filter(Boolean).join('\n');
}

function cleanIntentName(raw) {
  let name = normalizeText(raw)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  name = name.replace(/^(?:l\s+)?(?:eleve|etudiant|etudiante)\s+/, '');
  name = name.replace(/\s+(?:stp|svp|merci|s il te plait|s il vous plait)$/, '').trim();
  if (!name || /^(?:un|une|l|le|la)?\s*(?:eleve|etudiant|etudiante)$/.test(name)) return '';
  return name;
}

function parseStudentIntent(q) {
  let m;
  // Fin d'année — Redouble
  m = q.match(/(?:fais|faire|fais le|mets?|mettre|met|envoie[rz]?|envoyer|propose[rz]?|proposer)\s+redoubler\s+(.+)$/)
    || q.match(/(?:fais|faire|mets?|mettre|met|envoie[rz]?|envoyer|propose[rz]?|proposer)\s+(.+?)\s+en\s+redoublement$/)
    || q.match(/^(?:redoubler|redouble)\s+(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'decision', decision: 'Redouble', name, label: 'faire redoubler (Redouble)', confirmLabel: 'faire redoubler (Redouble)' };
  }
  // Fin d'année — Passe
  m = q.match(/(?:fais|faire)\s+passer\s+(.+)$/)
    || q.match(/(?:mets?|mettre|met|passe[rz]?|passer)\s+(.+?)\s+en\s+(?:passe|passage)$/)
    || q.match(/(?:fais|faire)\s+(.+?)\s+passer$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'decision', decision: 'Passe', name, label: 'faire passer (Passe)', confirmLabel: 'faire passer (Passe)' };
  }
  // Fin d'année — Exclu
  m = q.match(/(?:mets?|mettre|met|exclure|exclus?|exclu)\s+(.+?)\s+(?:en\s+)?exclu(?:s|e|sion)?$/)
    || q.match(/^(?:exclure|exclus|exclu)\s+(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'decision', decision: 'Exclu', name, label: 'proposer Exclu', confirmLabel: 'proposer Exclu' };
  }
  // Statut — enlever l'Abandon (remettre Actif)
  m = q.match(/(?:enleve[rz]?|enlever|retire[rz]?|retirer|supprime[rz]?|supprimer|sortir|sors)\s+(?:l\s+)?abandon\s+(?:de\s+|pour\s+|a\s+)?(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'status', active: true, name, label: 'remettre Actif', confirmLabel: 'remettre Actif' };
  }
  m = q.match(/(?:remets?|remettre|reactive[rz]?|reactiver|mets?|mettre|met)\s+(.+?)\s+(?:actif|active|en\s+actif)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'status', active: true, name, label: 'remettre Actif', confirmLabel: 'remettre Actif' };
  }
  if (!/\babandon\b/.test(q) && !/\bredoubl/.test(q)) {
    m = q.match(/(?:remets?|remettre|reactive[rz]?|reactiver)\s+(.+)$/);
    if (m) {
      const name = cleanIntentName(m[1]);
      return { kind: 'status', active: true, name, label: 'remettre Actif', confirmLabel: 'remettre Actif' };
    }
  }
  // Statut — mettre en Abandon
  m = q.match(/(?:mets?|mettre|met|passer?|passe|basculer?|mise?|marquer?|declare[rz]?)\s+(.+?)\s+(?:en\s+)?abandon(?:ne|e)?$/)
    || q.match(/(.+?)\s+en\s+abandon$/)
    || q.match(/^abandon\s+(?:de\s+|pour\s+)?(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'status', active: false, name, label: 'mettre en Abandon', confirmLabel: 'mettre en Abandon' };
  }
  return null;
}

function isCompletionQuestion(q) {
  return /est ce que tout est (rempli|complet)|tout est (rempli|complet)|verifi(?:e|er|ez)? ce qui manque|qu est ce qui manque|ce qui manque|faire le point|etat de la classe|diagnostic/.test(q);
}

function isDictationQuestion(q) {
  return /comment (?:on )?dicte|dicter les notes|dictee vocale|comment utiliser (?:le )?micro|micro.*notes/.test(q);
}

function normalizeNameTokens(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function matchStudentsByName(students, query) {
  const tokens = normalizeNameTokens(query);
  if (!tokens.length) return [];
  const results = [];
  (students || []).forEach(student => {
    const nameNorm = normalizeText(student.name);
    const nameTokens = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const allMatch = tokens.every(token =>
      nameTokens.some(nt => nt === token || nt.startsWith(token) || (token.length >= 3 && nt.includes(token)))
    );
    const fullPhrase = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').includes(tokens.join(' '));
    if (!allMatch && !fullPhrase) return;
    const exact = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').trim() === tokens.join(' ')
      || nameTokens.slice().sort().join(' ') === tokens.slice().sort().join(' ');
    results.push({ student, exact, full: fullPhrase });
  });
  const exact = results.filter(item => item.exact);
  if (exact.length === 1) return [exact[0].student];
  const full = results.filter(item => item.full);
  if (full.length === 1) return [full[0].student];
  return results.map(item => item.student);
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${ROOT_ID} .bagre-assistant-fab {
      position: fixed; right: 12px; bottom: 12px; z-index: 900;
      height: 40px; padding: 0 12px; border-radius: 999px;
      border: 1px solid #0f3d23; background: #0f3d23; color: #fff;
      font: 800 13px/1 Arial, Helvetica, sans-serif;
      box-shadow: 0 6px 18px rgba(15,23,42,.22);
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
      max-width: 110px; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-fab:active { transform: scale(.97); }
    #${ROOT_ID} .bagre-assistant-panel {
      position: fixed; right: 12px; bottom: 60px; z-index: 900;
      width: min(360px, calc(100vw - 24px)); max-height: min(72vh, 560px);
      display: flex; flex-direction: column; overflow: hidden;
      background: #fff; border: 1px solid #cbd5e1; border-radius: 14px;
      box-shadow: 0 12px 34px rgba(15,23,42,.25);
      font: 14px/1.4 Arial, Helvetica, sans-serif; color: #0f172a;
    }
    #${ROOT_ID} .bagre-assistant-panel[hidden] { display: none; }
    #${ROOT_ID} .bagre-assistant-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 9px 12px; background: #0f3d23; color: #fff; font-weight: 800; font-size: 14px;
    }
    #${ROOT_ID} .bagre-assistant-close {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      width: 28px; height: 28px; font-weight: 800; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-messages {
      flex: 1 1 auto; overflow-y: auto; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 8px; background: #f8fafc;
      min-height: 120px;
    }
    #${ROOT_ID} .bagre-assistant-msg {
      max-width: 94%; padding: 8px 10px; border-radius: 10px;
      white-space: normal; overflow-wrap: anywhere; font-size: 13.5px;
    }
    #${ROOT_ID} .bagre-assistant-msg.is-bot { align-self: flex-start; background: #fff; border: 1px solid #e2e8f0; }
    #${ROOT_ID} .bagre-assistant-msg.is-user { align-self: flex-end; background: #0f3d23; color: #fff; }
    #${ROOT_ID} .bagre-assistant-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    #${ROOT_ID} .bagre-assistant-actions button {
      border: 1px solid #cbd5e1; background: #fff; color: #0f3d23; border-radius: 8px;
      padding: 6px 10px; font-weight: 700; font-size: 12.5px; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-actions button.is-confirm { border-color: #16a34a; color: #15803d; background: #f0fdf4; }
    #${ROOT_ID} .bagre-assistant-actions button.is-cancel { border-color: #fca5a5; color: #b91c1c; background: #fef2f2; }
    #${ROOT_ID} .bagre-assistant-chips {
      display: flex; gap: 6px; overflow-x: auto; padding: 8px 10px;
      border-top: 1px solid #e2e8f0; background: #fff;
    }
    #${ROOT_ID} .bagre-assistant-chips button {
      flex: 0 0 auto; border: 1px solid #cbd5e1; background: #f1f5f9; border-radius: 999px;
      padding: 6px 10px; font-size: 12px; font-weight: 700; color: #0f172a;
      cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-form { display: flex; gap: 6px; padding: 8px 10px; border-top: 1px solid #e2e8f0; background: #fff; }
    #${ROOT_ID} .bagre-assistant-form input {
      flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid #cbd5e1;
      border-radius: 8px; font: 14px Arial, sans-serif;
    }
    #${ROOT_ID} .bagre-assistant-form button {
      padding: 8px 12px; border-radius: 8px; border: 0; background: #0f3d23;
      color: #fff; font-weight: 800; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-form button:disabled,
    #${ROOT_ID} .bagre-assistant-chips button:disabled { opacity: .55; cursor: wait; }
    @media (max-width: 480px) {
      #${ROOT_ID} .bagre-assistant-panel { right: 8px; bottom: 58px; width: calc(100vw - 16px); }
      .role-main { padding-bottom: 60px !important; }
    }
  `;
  document.head.appendChild(style);
}

function getActiveContext() {
  const ctx = typeof window !== 'undefined' ? window.__bagreAssistantContext : null;
  if (!ctx || typeof ctx !== 'object') return null;
  try {
    if (typeof ctx.isActive === 'function' && !ctx.isActive()) return null;
  } catch (error) {
    return null;
  }
  return ctx;
}

export function mountAssistantChat({ appRoot, showToast } = {}) {
  if (!appRoot || typeof document === 'undefined') return;
  const previous = document.getElementById(ROOT_ID);
  if (previous) previous.remove();
  injectStyles();

  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.innerHTML = `
    <button type="button" class="bagre-assistant-fab" aria-label="Ouvrir l’aide App Bagré" aria-expanded="false">💬 Aide</button>
    <section class="bagre-assistant-panel" role="dialog" aria-label="Assistant App Bagré" hidden>
      <div class="bagre-assistant-head">
        <span>💬 Assistant App Bagré</span>
        <button type="button" class="bagre-assistant-close" aria-label="Fermer l’aide">✕</button>
      </div>
      <div class="bagre-assistant-messages" aria-live="polite"></div>
      <div class="bagre-assistant-chips" role="group" aria-label="Questions rapides">
        ${QUICK_CHIPS.map(chip => `<button type="button" data-chip="${escapeHtml(chip)}">${escapeHtml(chip)}</button>`).join('')}
      </div>
      <form class="bagre-assistant-form">
        <input type="text" placeholder="Écrivez votre question…" aria-label="Votre question" autocomplete="off">
        <button type="submit">Envoyer</button>
      </form>
    </section>
  `;
  appRoot.appendChild(root);

  const fab = root.querySelector('.bagre-assistant-fab');
  const panel = root.querySelector('.bagre-assistant-panel');
  const messagesEl = root.querySelector('.bagre-assistant-messages');
  const form = root.querySelector('.bagre-assistant-form');
  const input = form.querySelector('input');
  const sendBtn = form.querySelector('button[type="submit"]');
  const closeBtn = root.querySelector('.bagre-assistant-close');

  let messages = [];
  let actionRegistry = new Map();
  let msgSeq = 0;
  let actSeq = 0;
  let busy = false;

  function renderMessages() {
    messagesEl.innerHTML = messages.map(message => {
      const actions = (message.actions || []).length
        ? `<div class="bagre-assistant-actions">${message.actions.map(action => `<button type="button" data-chat-action-id="${escapeHtml(action.id)}" class="${escapeHtml(action.style || '')}">${escapeHtml(action.label)}</button>`).join('')}</div>`
        : '';
      const body = escapeHtml(message.text).replace(/\n/g, '<br>');
      return `<div class="bagre-assistant-msg ${message.role === 'user' ? 'is-user' : 'is-bot'}">${body}${actions}</div>`;
    }).join('');
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addMessage(role, text, actions = []) {
    messages.push({ id: ++msgSeq, role, text: String(text == null ? '' : text), actions });
    renderMessages();
  }

  function makeAction(label, style, handler) {
    const id = `ast-action-${++actSeq}`;
    actionRegistry.set(id, handler);
    return { id, label, style };
  }

  function setBusy(value) {
    busy = !!value;
    if (input) input.disabled = busy;
    if (sendBtn) sendBtn.disabled = busy;
    root.querySelectorAll('.bagre-assistant-chips button').forEach(button => { button.disabled = busy; });
  }

  function openPanel() {
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    renderMessages();
    window.setTimeout(() => { try { input.focus(); } catch (error) { /* ignore */ } }, 30);
  }

  function closePanel() {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
  }

  async function completionReport(ctx) {
    if (!ctx) {
      addMessage('assistant', 'Ouvrez d’abord l’espace Titulaire (votre classe), puis redemandez « Vérifier ce qui manque ».');
      return;
    }
    let snap = null;
    try {
      snap = await ctx.getSnapshot();
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    const abandons = snap.students.filter(student => isAbandonStatus(student.status));
    const lines = [];
    lines.push(`📋 Diagnostic — ${snap.className} — Trimestre ${snap.term}`);
    lines.push(`👥 Élèves : ${active.length} actif(s), ${abandons.length} en Abandon${abandons.length ? ` (${abandons.map(s => `${s.name} N° ${s.number}`).join(', ')})` : ''}.`);
    if (!snap.subjects.length) {
      lines.push('⚠️ Aucune matière enregistrée pour cette classe.');
    }
    snap.subjects.forEach(subject => {
      const missing = active.filter(student => !hasNoteValue(snap.notes, student.id, subject.id));
      if (!missing.length) {
        lines.push(`✅ ${subject.name} : complet (${active.length}/${active.length})`);
      } else {
        lines.push(`⚠️ ${subject.name} : ${missing.length} note(s) manquante(s) — N° ${missing.map(student => student.number).join(', ')}`);
      }
    });
    const pai = snap.pai;
    if (!pai) {
      lines.push('⚠️ PAI : fiche non renseignée (taux de départ et taux du trimestre manquants).');
    } else {
      const miss = [];
      if (!pai.discipline) miss.push('discipline');
      if (pai.tauxDepart == null || String(pai.tauxDepart).trim() === '') miss.push('taux de départ');
      let trimRate = pai.tauxTrimestre;
      if ((trimRate == null || String(trimRate).trim() === '') && pai.discipline) {
        const disc = normalizeText(pai.discipline);
        const discSubject = snap.subjects.find(sub => normalizeText(sub.name) === disc);
        if (discSubject && snap.notes.some(note => String(note.subjectId) === String(discSubject.id))) {
          trimRate = 'auto';
        }
      }
      if (trimRate == null || String(trimRate).trim() === '') miss.push('taux du trimestre');
      if (miss.length) {
        lines.push(`⚠️ PAI : ${miss.join(', ')} manquant(s) (Fiche Synthèse).`);
      } else {
        lines.push(`✅ PAI : taux renseignés (départ ${formatRate(pai.tauxDepart)} %, trimestre ${trimRate === 'auto' ? 'calculé' : formatRate(trimRate) + ' %'}).`);
      }
    }
    lines.push('Astuce : demandez « Comment dicter les notes ? » pour remplir plus vite.');
    addMessage('assistant', lines.join('\n'));
  }

  function showConfirmation(snap, student, intent) {
    const actionText = intent.kind === 'status'
      ? (intent.active ? 'remettre Actif' : 'mettre en Abandon')
      : intent.confirmLabel;
    const detail = intent.kind === 'decision'
      ? `La proposition de fin d’année sera enregistrée : ${intent.decision === 'Exclu' ? 'Exclu' : intent.decision}.`
      : (intent.active ? 'L’élève redeviendra actif dans la classe.' : 'L’élève sera marqué Abandon (A).');
    const confirmAction = makeAction('✅ Confirmer', 'is-confirm', async () => {
      await executeConfirmedAction(student, intent);
    });
    const cancelAction = makeAction('❌ Annuler', 'is-cancel', () => {
      addMessage('assistant', 'Action annulée. Rien n’a été modifié.');
    });
    addMessage(
      'assistant',
      `Confirmer : ${actionText} — ${student.name} (N° ${student.number}) ?\nClasse : ${snap.className}. ${detail}`,
      [confirmAction, cancelAction]
    );
  }

  async function executeConfirmedAction(student, intent) {
    const ctx = getActiveContext();
    if (!ctx) {
      addMessage('assistant', '❌ Action impossible : ouvrez votre espace Titulaire puis recommencez.');
      return;
    }
    setBusy(true);
    try {
      if (intent.kind === 'status') {
        await ctx.setStudentStatus(student.id, intent.active);
        addMessage('assistant', `✅ ${student.name} est maintenant ${intent.active ? 'Actif' : 'en Abandon'}. La liste de votre classe est mise à jour.`);
      } else {
        await ctx.setStudentDecision(student.id, intent.decision);
        const shown = intent.decision === 'Exclu' ? 'Exclu' : intent.decision;
        addMessage('assistant', `✅ Proposition enregistrée pour ${student.name} : ${shown}. La liste de fin d’année est mise à jour.`);
      }
      if (typeof showToast === 'function') showToast('✅ Action enregistrée par l’assistant.');
    } catch (error) {
      addMessage('assistant', `❌ Action impossible : ${error?.message || error}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleStudentIntent(intent, ctx) {
    if (!ctx) {
      addMessage('assistant', 'Cette action concerne votre classe. Ouvrez l’espace Titulaire (votre classe), puis redemandez-moi.');
      return;
    }
    let snap = null;
    try {
      snap = await ctx.getSnapshot();
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    if (!snap.students.length) {
      addMessage('assistant', 'Aucun élève dans votre classe pour le moment.');
      return;
    }
    if (!intent.name) {
      let pool = snap.students;
      if (intent.kind === 'status') {
        pool = intent.active
          ? snap.students.filter(student => isAbandonStatus(student.status))
          : snap.students.filter(student => !isAbandonStatus(student.status));
        if (intent.active && !pool.length) {
          addMessage('assistant', 'Aucun élève n’est en Abandon dans votre classe.');
          return;
        }
      } else {
        const actives = snap.students.filter(student => !isAbandonStatus(student.status));
        pool = actives.length ? actives : snap.students;
      }
      if (!pool.length) {
        addMessage('assistant', 'Aucun élève concerné dans votre classe.');
        return;
      }
      const choices = pool.map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
        showConfirmation(snap, student, intent);
      }));
      addMessage('assistant', `Quel élève de ${snap.className} voulez-vous ${intent.label} ? Choisissez :`, choices);
      return;
    }
    const matches = matchStudentsByName(snap.students, intent.name);
    if (!matches.length) {
      addMessage('assistant', `Aucun élève de votre classe ne correspond à « ${intent.name} ». Vérifiez le nom ou demandez « Vérifier ce qui manque ».`);
      return;
    }
    if (matches.length === 1) {
      showConfirmation(snap, matches[0], intent);
      return;
    }
    const choices = matches.map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
      showConfirmation(snap, student, intent);
    }));
    addMessage('assistant', `Plusieurs élèves de votre classe correspondent à « ${intent.name} ». Choisissez :`, choices);
  }

  async function generalAnswer(question) {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (!online) {
      addMessage('assistant', offlineFallbackText());
      return;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 20000) : null;
    try {
      const response = await fetch(POLLINATIONS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          model: 'openai',
          referrer: 'app-bagre',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: String(question || '') }
          ]
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = String(await response.text() || '').trim();
      if (!text) throw new Error('Réponse vide');
      addMessage('assistant', text.slice(0, 1200));
    } catch (error) {
      addMessage('assistant', offlineFallbackText('⚠️ L’aide en ligne ne répond pas pour le moment.'));
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  async function processQuestion(text) {
    const q = normalizeText(text);
    if (!q) return;
    if (isDictationQuestion(q)) {
      addMessage('assistant', dictationHelpText());
      return;
    }
    const ctx = getActiveContext();
    if (isCompletionQuestion(q)) {
      await completionReport(ctx);
      return;
    }
    const intent = parseStudentIntent(q);
    if (intent) {
      await handleStudentIntent(intent, ctx);
      return;
    }
    await generalAnswer(text);
  }

  async function handleUserText(text) {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    addMessage('user', clean);
    setBusy(true);
    try {
      await processQuestion(clean);
    } catch (error) {
      addMessage('assistant', `❌ Erreur inattendue : ${error?.message || error}`);
    } finally {
      setBusy(false);
    }
  }

  fab.addEventListener('click', () => {
    if (panel.hidden) openPanel();
    else closePanel();
  });
  closeBtn.addEventListener('click', closePanel);

  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    input.value = '';
    handleUserText(value);
  });

  root.querySelectorAll('.bagre-assistant-chips button').forEach(button => {
    button.addEventListener('click', () => {
      if (busy) return;
      handleUserText(button.dataset.chip || button.textContent);
    });
  });

  messagesEl.addEventListener('click', async event => {
    const button = event.target.closest('[data-chat-action-id]');
    if (!button) return;
    const id = button.dataset.chatActionId;
    const handler = actionRegistry.get(id);
    if (!handler) return;
    // Retire les boutons de ce message après le choix.
    messages.forEach(message => {
      if (message.actions && message.actions.some(action => action.id === id)) message.actions = [];
    });
    actionRegistry.delete(id);
    renderMessages();
    try {
      await handler();
    } catch (error) {
      addMessage('assistant', `❌ Erreur inattendue : ${error?.message || error}`);
    }
  });

  addMessage(
    'assistant',
    'Bonjour ! Je suis l’assistant d’App Bagré.\nChoisissez une question rapide ou écrivez-moi : diagnostic de la classe, dictée des notes, Abandon ou décision de fin d’année.'
  );
}
