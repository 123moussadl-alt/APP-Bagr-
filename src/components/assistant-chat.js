/**
 * 💬 « Discuter avec moi » — assistant global d'App Bagré.
 * Présent sur tous les espaces connectés (Titulaire, Directeur, Encadreur,
 * Chef CEB, Chef du personnel, Statisticien, Mutuelle CEB).
 * - Ouvre et présente les vues utiles selon le rôle.
 * - Répond aux questions (taux de réussite, présences, EDF/ESH, personnel,
 *   mutuelle) sans jamais exposer les listes nominatives aux membres simples.
 * - Propose des actions en 1 clic avec carte ✅ Confirmer / ❌ Annuler :
 *   matières, appel, Abandon/Actif, décision de fin d'année, cotisations et
 *   événements de la Mutuelle (bureau uniquement).
 * - Conversation naturelle multi-tours en français via Pollinations.ai,
 *   avec repli hors ligne.
 */

const ROOT_ID = 'bagreAssistantRoot';
const STYLE_ID = 'bagreAssistantStyles';
const POLLINATIONS_URL = 'https://text.pollinations.ai/';
const WELCOME_TEXT = 'Bonjour ! Que voulez-vous savoir ou faire sur votre plateforme ?';
const QUICK_CHIPS = [
  'Vérifier ce qui manque',
  'Comment dicter les notes ?',
  'Mettre un élève en abandon',
  'Faire redoubler un élève'
];
const ROLE_CHIPS = {
  titulaire: [
    'Présente-moi ma fiche synthèse',
    'Cahier classé',
    'Synoptique de la classe',
    'Registre d\'appel',
    'Comment dicter les notes ?',
    'Vérifier ce qui manque'
  ],
  directeur: [
    'Présente-moi le synoptique de l\'école',
    'Bilan et synthèse des trimestres',
    'Qui parmi les agents est absent aujourd\'hui ?',
    'Synoptique de la classe',
    'Ouvre la mutuelle'
  ],
  encadreur: [
    'Présente-moi la synthèse CEB du CP',
    'Synoptique de l\'école',
    'Liste des responsables',
    'Ouvre la mutuelle'
  ],
  chef_ceb: [
    'Présente-moi la synthèse CEB du CP',
    'Synoptique de l\'école',
    'Liste des responsables / agents',
    'Ouvre la mutuelle'
  ],
  chef_personnel: [
    'Effectifs du personnel',
    'Bilans mensuels des agents',
    'Ouvre la mutuelle'
  ],
  statisticien: [
    'Combien d\'élèves EDF / ESH dans la CEB ?',
    'Ouvre la mutuelle'
  ]
};
const ROLE_LABELS = {
  titulaire: 'Titulaire',
  directeur: "Directeur d'école",
  encadreur: 'Encadreur',
  chef_ceb: 'Chef de la CEB',
  chef_personnel: 'Chef du personnel',
  statisticien: 'Statisticien',
  responsable_examens: 'Responsable des examens',
  super_admin: 'Administrateur principal',
  agent_bureau_ceb: 'Agent du bureau CEB'
};
const SYSTEM_PROMPT_BASE = [
  "Tu es l'assistant d'App Bagré, l'application de gestion scolaire de la CEB de Bagré (Burkina Faso).",
  "Réponds en français simple, en 3 phrases maximum, sans jargon.",
  "Aide sur : la saisie des notes et la dictée vocale, les élèves, l'Abandon, les décisions de fin d'année (Redouble, Passe, Exclu), les bulletins, la fiche synthèse, le PAI, les synoptiques, les statistiques EDF/ESH, le personnel et la Mutuelle de la CEB.",
  "Ne demande jamais de données personnelles et ne donne pas d'instructions dangereuses."
].join(' ');

// Conversation conservée tant que le même utilisateur reste connecté.
let persistedConversation = { owner: '', messages: [], llm: [] };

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

function formatPercent(ok, total) {
  if (!total) return '—';
  return `${Math.round((ok / total) * 1000) / 10} % (${ok}/${total})`;
}

function formatFCFA(value) {
  const n = Number(value) || 0;
  return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function todayFR() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function wait(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

async function waitFor(predicate, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = predicate();
      if (value) return value;
    } catch (error) { /* ignore */ }
    await wait(120);
  }
  return null;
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
    'Je peux quand même répondre aux commandes de votre espace :',
    '• « Présente-moi … » pour ouvrir une vue (synoptique, fiche synthèse, registre, synthèse CEB, etc.) ;',
    '• « Taux de réussite en [Matière] » ou « Combien d’élèves EDF / ESH ? » ;',
    '• « Ouvre la mutuelle », « Combien a été collecté ? », « Est-ce que ma cotisation est à jour ? » ;',
    '• les actions avec confirmation (matières, appel, Abandon, redoublement, cotisation, événement salué).'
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

function isMutuelleTopic(q) {
  if (/\bmutuelle\b/.test(q)) return true;
  if (/\b(?:cotisation|cotisations)\b/.test(q)) return true;
  if (/\b(?:solde|caisse)\b/.test(q)) return true;
  if (/\bcollect/.test(q)) return true;
  if (/\b(?:mariages?|baptemes?|deces)\b/.test(q)) return true;
  if (/\b(?:encaisse|encaisser|encaissez|salue|saluer|saluez|salues)\b/.test(q)) return true;
  if (/\bdons?\b/.test(q) && /\b(?:mutuelle|recu|total|montant)\b/.test(q)) return true;
  return false;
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
      height: 40px; padding: 0 14px; border-radius: 999px;
      border: 1px solid #0f3d23; background: #0f3d23; color: #fff;
      font: 800 13px/1 Arial, Helvetica, sans-serif;
      box-shadow: 0 6px 18px rgba(15,23,42,.22);
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
      white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-fab:active { transform: scale(.97); }
    #${ROOT_ID} .bagre-assistant-panel {
      position: fixed; right: 12px; bottom: 60px; z-index: 900;
      width: min(380px, calc(100vw - 24px)); max-height: min(74vh, 580px);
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
    #${ROOT_ID} .bagre-assistant-head-actions { display: inline-flex; align-items: center; gap: 6px; }
    #${ROOT_ID} .bagre-assistant-clear {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 8px; font-weight: 700; font-size: 12px; cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-close {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      width: 28px; height: 28px; font-weight: 800; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-messages {
      flex: 1 1 auto; overflow-y: auto; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 8px; background: #f8fafc;
      min-height: 140px;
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

function profileDisplayName(profile) {
  if (!profile) return '—';
  if (profile.full_name) return String(profile.full_name).trim();
  return [profile.nom, profile.prenom].filter(Boolean).join(' ').trim() || '—';
}

function profileSchoolLabel(profile) {
  if (!profile) return '';
  return profile.ecole_nom || profile.structure || profile.school_name || '';
}

function matchMembersByName(profiles, query) {
  const tokens = normalizeNameTokens(query);
  if (!tokens.length) return [];
  const results = [];
  (profiles || []).forEach(profile => {
    const nameNorm = normalizeText(profileDisplayName(profile));
    const nameTokens = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const allMatch = tokens.every(token =>
      nameTokens.some(nt => nt === token || nt.startsWith(token) || (token.length >= 3 && nt.includes(token)))
    );
    if (!allMatch) return;
    const exact = nameTokens.slice().sort().join(' ') === tokens.slice().sort().join(' ');
    results.push({ profile, exact });
  });
  const exact = results.filter(item => item.exact);
  if (exact.length === 1) return [exact[0].profile];
  return results.map(item => item.profile);
}

function isEshRow(row) {
  const truthy = value => {
    if (value === true || value === 1) return true;
    if (typeof value === 'string') return ['true', '1', 'oui', 'yes', 'o'].includes(value.trim().toLowerCase());
    return false;
  };
  const textFlag = names => names.some(name => {
    const value = row[name];
    if (value === undefined || value === null) return false;
    const text = String(value).trim().toUpperCase();
    return !!text && !['NON', 'NO', 'FALSE', '0', 'AUCUN', 'AUCUNE', 'NEANT', 'NÉANT'].includes(text);
  });
  if (['esh', 'handicape', 'handicapé', 'is_handicapped', 'is_handicap'].some(key => truthy(row[key]))) return true;
  return textFlag(['type_handicap', 'handicap_type', 'handicap']);
}

function isEdfRow(row) {
  const truthy = value => {
    if (value === true || value === 1) return true;
    if (typeof value === 'string') return ['true', '1', 'oui', 'yes', 'o'].includes(value.trim().toLowerCase());
    return false;
  };
  const textFlag = names => names.some(name => {
    const value = row[name];
    if (value === undefined || value === null) return false;
    const text = String(value).trim().toUpperCase();
    return !!text && !['NON', 'NO', 'FALSE', '0', 'AUCUN', 'AUCUNE', 'NEANT', 'NÉANT'].includes(text);
  });
  if (['edf', 'is_edf', 'deplace', 'deplace_interne', 'statut_deplace', 'edi'].some(key => truthy(row[key]))) return true;
  return textFlag(['edf', 'statut_deplace', 'deplacement', 'statut_deplacement']);
}

export function mountAssistantChat({ appRoot, showToast, state, supabase } = {}) {
  if (!appRoot || typeof document === 'undefined') return;
  const previous = document.getElementById(ROOT_ID);
  if (previous) previous.remove();
  injectStyles();

  function getRoleKey() {
    const profileRole = String((state && state.profile && state.profile.role) || '').toLowerCase();
    if (state && state.view === 'titulaire' && profileRole === 'directeur') return 'titulaire';
    if (profileRole) return profileRole;
    return String((state && state.authenticatedRole) || '').toLowerCase();
  }

  function getRoleLabel() {
    const key = getRoleKey();
    return ROLE_LABELS[key] || 'Utilisateur';
  }

  function getCurrentUserName() {
    const profile = (state && (state.realProfile || state.profile)) || {};
    if (!state || state.view !== 'directeur') {
      return profileDisplayName((state && state.profile) || profile);
    }
    return profileDisplayName(profile);
  }

  const roleChips = ROLE_CHIPS[getRoleKey()] || QUICK_CHIPS;
  const ownerKey = `${(state && state.user && state.user.id) || 'anon'}:${getRoleKey()}`;

  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.innerHTML = `
    <button type="button" class="bagre-assistant-fab" aria-label="Ouvrir Discuter avec moi" aria-expanded="false">💬 Discuter avec moi</button>
    <section class="bagre-assistant-panel" role="dialog" aria-label="Discuter avec moi" hidden>
      <div class="bagre-assistant-head">
        <span>💬 Discuter avec moi</span>
        <div class="bagre-assistant-head-actions">
          <button type="button" class="bagre-assistant-clear" aria-label="Effacer la conversation">🗑️ Effacer</button>
          <button type="button" class="bagre-assistant-close" aria-label="Fermer">✕</button>
        </div>
      </div>
      <div class="bagre-assistant-messages" aria-live="polite"></div>
      <div class="bagre-assistant-chips" role="group" aria-label="Questions rapides">
        ${roleChips.map(chip => `<button type="button" data-chip="${escapeHtml(chip)}">${escapeHtml(chip)}</button>`).join('')}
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
  const clearBtn = root.querySelector('.bagre-assistant-clear');

  let messages = [];
  let llmHistory = [];
  let actionRegistry = new Map();
  let msgSeq = 0;
  let actSeq = 0;
  let busy = false;

  if (persistedConversation.owner === ownerKey) {
    messages = (persistedConversation.messages || []).map(item => ({
      id: ++msgSeq,
      role: item.role === 'user' ? 'user' : 'assistant',
      text: item.text || '',
      actions: []
    }));
    llmHistory = (persistedConversation.llm || []).slice(-10);
  }

  function persistConversation() {
    persistedConversation = {
      owner: ownerKey,
      messages: messages.slice(-40).map(item => ({ role: item.role, text: item.text })),
      llm: llmHistory.slice(-10)
    };
  }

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
    persistConversation();
    renderMessages();
  }

  function addWelcome() {
    addMessage('assistant', WELCOME_TEXT);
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

  function clearConversation() {
    messages = [];
    actionRegistry = new Map();
    llmHistory = [];
    persistedConversation = { owner: ownerKey, messages: [], llm: [] };
    addWelcome();
    try { input.focus(); } catch (error) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Navigation et sélection dans la vue active                          */
  /* ------------------------------------------------------------------ */
  async function openRoleView(view) {
    const nav = document.querySelector(`.role-nav .nav-item[data-view="${view}"]`)
      || document.querySelector(`.role-nav [data-view="${view}"]`);
    if (!nav || nav.disabled) return false;
    nav.click();
    await wait(500);
    return true;
  }

  function selectByText(select, query) {
    if (!select || !query) return false;
    const qNorm = normalizeText(query);
    const stop = new Set(['de', 'du', 'la', 'le', 'les', 'ecole', 'synoptique', 'classe', 'presente', 'moi', 'pour', 'dans']);
    const tokens = qNorm.split(/\s+/).filter(token => token && !stop.has(token));
    const options = Array.from(select.options || []);
    let best = null;
    let bestScore = 0;
    options.forEach(option => {
      const label = normalizeText(option.textContent);
      if (!label) return;
      if (label === qNorm) {
        best = option;
        bestScore = 999;
        return;
      }
      const matched = tokens.filter(token => label.includes(token)).length;
      if (matched > bestScore) {
        best = option;
        bestScore = matched;
      }
    });
    if (!best || !tokens.length) return false;
    if (bestScore < Math.ceil(tokens.length * 0.6)) return false;
    if (select.value === best.value) return true;
    select.value = best.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function selectOptionMatchingQuestion(select, q) {
    if (!select) return false;
    const options = Array.from(select.options || []);
    let best = null;
    let bestScore = 0;
    options.forEach(option => {
      const label = normalizeText(option.textContent);
      if (!label) return;
      const optionTokens = label.split(/\s+/).filter(token => token.length > 1);
      if (!optionTokens.length) return;
      const matched = optionTokens.filter(token => q.includes(token)).length;
      if (matched === optionTokens.length && matched > bestScore) {
        best = option;
        bestScore = matched;
      }
    });
    if (!best) return false;
    if (select.value === best.value) return true;
    select.value = best.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Diagnostic et actions Titulaire                                     */
  /* ------------------------------------------------------------------ */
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

  async function showGenericConfirmation(text, handler) {
    const confirmAction = makeAction('✅ Confirmer', 'is-confirm', async () => {
      setBusy(true);
      try {
        await handler();
        if (typeof showToast === 'function') showToast('✅ Action enregistrée par l’assistant.');
      } catch (error) {
        addMessage('assistant', `❌ Action impossible : ${error?.message || error}`);
      } finally {
        setBusy(false);
      }
    });
    const cancelAction = makeAction('❌ Annuler', 'is-cancel', () => {
      addMessage('assistant', 'Action annulée. Rien n’a été modifié.');
    });
    addMessage('assistant', text, [confirmAction, cancelAction]);
  }

  /* ------------------------------------------------------------------ */
  /* Questions Titulaire                                                 */
  /* ------------------------------------------------------------------ */
  async function answerSubjectRate(question) {
    const ctx = getActiveContext();
    if (!ctx) {
      addMessage('assistant', 'Ouvrez l’espace Titulaire (votre classe), puis redemandez le taux de réussite.');
      return;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    const qNorm = normalizeText(question);
    const subjects = snap.subjects || [];
    let subject = subjects.find(item => qNorm.includes(normalizeText(item.name)));
    if (!subject) {
      const match = qNorm.match(/reussite\s+(?:en|de|pour)\s+(.+)$/);
      if (match) {
        const wanted = normalizeText(match[1]);
        subject = subjects.find(item => {
          const name = normalizeText(item.name);
          return name.includes(wanted) || wanted.includes(name);
        });
      }
    }
    if (!subject) {
      addMessage('assistant', `Je ne trouve pas cette matière dans ${snap.className}. Matières disponibles : ${subjects.map(item => item.name).join(', ') || 'aucune'}.`);
      return;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    const max = Number(subject.max) || 10;
    const stats = { M: { ok: 0, total: 0 }, F: { ok: 0, total: 0 }, all: { ok: 0, total: 0 } };
    active.forEach(student => {
      const note = (snap.notes || []).find(row =>
        String(row.studentId) === String(student.id)
        && String(row.subjectId) === String(subject.id)
        && row.value !== null && row.value !== undefined && String(row.value).trim() !== ''
        && Number.isFinite(Number(row.value))
      );
      if (!note) return;
      const value = Number(note.value);
      const ok = value >= max / 2;
      const gender = String(student.gender || '').toUpperCase();
      stats.all.total += 1;
      if (ok) stats.all.ok += 1;
      if (gender === 'M' || gender === 'F') {
        stats[gender].total += 1;
        if (ok) stats[gender].ok += 1;
      }
    });
    if (!stats.all.total) {
      addMessage('assistant', `Aucune note saisie en ${subject.name} pour le trimestre ${snap.term} (${snap.className}).`);
      return;
    }
    addMessage(
      'assistant',
      `📊 Taux de réussite en ${subject.name} — ${snap.className} — Trimestre ${snap.term}\n`
      + `• Total : ${formatPercent(stats.all.ok, stats.all.total)}\n`
      + `• Garçons : ${formatPercent(stats.M.ok, stats.M.total)}\n`
      + `• Filles : ${formatPercent(stats.F.ok, stats.F.total)}\n`
      + `Seuil de réussite : ${max / 2}/${max}.`
    );
  }

  async function showAttendanceConfirmation(ctx, intent) {
    if (!ctx) {
      addMessage('assistant', 'Cette action concerne votre classe. Ouvrez l’espace Titulaire (votre classe), puis redemandez-moi.');
      return;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    if (!active.length) {
      addMessage('assistant', 'Aucun élève actif dans votre classe.');
      return;
    }
    const date = todayISO();
    if (intent.all) {
      await showGenericConfirmation(
        `Confirmer : marquer tous les élèves présents aujourd’hui (${todayFR()}) — ${snap.className} (${active.length} élève(s)) ?`,
        async () => {
          const result = await ctx.markAttendance({ all: true, date });
          addMessage('assistant', `✅ Appel du ${todayFR()} enregistré : tous les élèves de ${snap.className} sont présents (${result.total} élève(s)).`);
        }
      );
      return;
    }
    let pool = active;
    if (intent.absent) {
      pool = active;
    }
    if (!intent.name) {
      const choices = pool.slice(0, 40).map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
        showAttendanceConfirmation(ctx, { ...intent, name: student.name });
      }));
      addMessage('assistant', `Quel élève de ${snap.className} voulez-vous marquer ${intent.absent ? 'absent' : 'présent'} aujourd’hui ? Choisissez :`, choices);
      return;
    }
    const matches = matchStudentsByName(pool, intent.name);
    if (!matches.length) {
      addMessage('assistant', `Aucun élève actif de votre classe ne correspond à « ${intent.name} ».`);
      return;
    }
    if (matches.length > 1) {
      const choices = matches.map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
        showAttendanceConfirmation(ctx, { ...intent, name: student.name });
      }));
      addMessage('assistant', `Plusieurs élèves correspondent à « ${intent.name} ». Choisissez :`, choices);
      return;
    }
    const student = matches[0];
    await showGenericConfirmation(
      `Confirmer : marquer ${student.name} (N° ${student.number}) ${intent.absent ? 'absent(e)' : 'présent(e)'} aujourd’hui (${todayFR()}) — ${snap.className} ?`,
      async () => {
        const result = await ctx.markAttendance({ studentId: student.id, absent: intent.absent, date });
        addMessage('assistant', `✅ ${student.name} est maintenant marqué ${result.absent ? 'absent(e)' : 'présent(e)'} pour l’appel du ${todayFR()} (${snap.className}).`);
      }
    );
  }

  async function handleSubjectIntent(q, raw, ctx) {
    if (!ctx) return false;
    const addMatch = q.match(/\b(?:ajoute[rz]?|ajouter|ajoute|cree[rz]?|creer|cree|insere[rz]?|inserer|insere)\s+(?:la\s+|une\s+|la\s+matiere\s+|matiere\s+)?matiere\s+(.+)$/)
      || q.match(/\b(?:ajoute[rz]?|ajouter|ajoute)\s+(?:la\s+)?matiere\s+(.+)$/);
    if (addMatch) {
      let rest = addMatch[1].trim();
      let maxArg = 10;
      const surMatch = rest.match(/\bsur\s+(\d+(?:[.,]\d+)?)/);
      if (surMatch) {
        maxArg = parseFloat(surMatch[1].replace(',', '.')) || 10;
        rest = rest.replace(/\bsur\s+\d+(?:[.,]\d+)?.*$/, '').trim();
      }
      const name = rest.replace(/\b(?:stp|svp|merci|s il te plait|s il vous plait)\b.*$/g, '').trim();
      if (!name) {
        addMessage('assistant', 'Quel nom de matière voulez-vous ajouter ? Exemple : « Ajoute la matière Calcul sur 10 ».');
        return true;
      }
      await showGenericConfirmation(
        `Confirmer : ajouter la matière « ${name} » (barème sur ${maxArg}) dans votre classe ?`,
        async () => {
          const created = await ctx.addSubject(name, maxArg);
          addMessage('assistant', `✅ Matière « ${created.name} » ajoutée (barème sur ${created.max}). Elle est disponible dans le Cahier de notes.`);
        }
      );
      return true;
    }
    const removeMatch = q.match(/\b(?:supprime[rz]?|supprimer|supprime|retire[rz]?|retirer|retire|enleve[rz]?|enlever|enleve)\s+(?:la\s+|une\s+|la\s+matiere\s+|matiere\s+)?matiere\s+(.+)$/)
      || q.match(/\b(?:supprime[rz]?|supprimer|supprime)\s+(?:la\s+)?matiere\s+(.+)$/);
    if (removeMatch) {
      const name = removeMatch[1].replace(/\b(?:stp|svp|merci|s il te plait|s il vous plait)\b.*$/g, '').trim();
      if (!name) {
        addMessage('assistant', 'Quel nom de matière voulez-vous supprimer ? Exemple : « Supprime la matière Calcul ».');
        return true;
      }
      await showGenericConfirmation(
        `Confirmer : supprimer la matière « ${name} » de votre classe ?`,
        async () => {
          const removed = await ctx.removeSubject(name);
          addMessage('assistant', `✅ Matière « ${removed.name} » supprimée de votre classe.`);
        }
      );
      return true;
    }
    return false;
  }

  async function handleAttendanceIntent(q, raw, ctx) {
    if (!ctx) return false;
    if (!/\b(?:present|presente|presents|presentes|absent|absente|absents|absentes)\b/.test(q)) return false;
    // Toute la classe présente
    if (/\b(?:tous|toutes|tout le monde|classe entiere)\b/.test(q) && /\bpresent/.test(q)) {
      await showAttendanceConfirmation(ctx, { all: true });
      return true;
    }
    const absentMatch = q.match(/\b(?:marque[rz]?|marquer|marque|met[sz]?|mettre|met|signale[rz]?|signaler|signale|declare[rz]?|declarer|declare|rends?|rendre)\s+(.+?)\s+(?:en\s+)?absent(?:e)?\b/)
      || q.match(/\babsent(?:e)?\s+(?:aujourd hui\s+)?(?:l\s+)?(?:eleve\s+)?(.+)$/);
    if (absentMatch) {
      const name = cleanIntentName(absentMatch[1]);
      if (/\b(?:tous|toutes|tout le monde|classe)\b/.test(name)) {
        if (/\bpresent/.test(q)) { await showAttendanceConfirmation(ctx, { all: true }); return true; }
      }
      await showAttendanceConfirmation(ctx, { absent: true, name });
      return true;
    }
    const presentMatch = q.match(/\b(?:marque[rz]?|marquer|marque|met[sz]?|mettre|met|remets?|remettre|signale[rz]?|signaler|signale|declare[rz]?|declarer|declare)\s+(.+?)\s+(?:present|presente)\b/);
    if (presentMatch) {
      const name = cleanIntentName(presentMatch[1]);
      if (/\b(?:tous|toutes|tout le monde|classe)\b/.test(name)) {
        await showAttendanceConfirmation(ctx, { all: true });
        return true;
      }
      await showAttendanceConfirmation(ctx, { absent: false, name });
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Questions Directeur / Encadreur / Chef CEB                          */
  /* ------------------------------------------------------------------ */
  async function resolveSchoolIdInQuestion(q) {
    const profile = (state && state.profile) || {};
    const directId = profile.school_id || profile.ecole_id || '';
    try {
      const { data } = await supabase.from('schools').select('id,name').order('name');
      const schools = data || [];
      if (schools.length) {
        let best = null;
        let bestScore = 0;
        schools.forEach(school => {
          const label = normalizeText(school.name);
          const tokens = label.split(/\s+/).filter(token => token.length > 1);
          if (!tokens.length) return;
          const matched = tokens.filter(token => q.includes(token)).length;
          if (matched === tokens.length && matched > bestScore) {
            best = school;
            bestScore = matched;
          }
        });
        if (best) return { schoolId: best.id, schoolName: best.name, schools };
      }
      if (directId) {
        const own = schools.find(school => String(school.id) === String(directId));
        return { schoolId: directId, schoolName: own ? own.name : (profile.ecole_nom || ''), schools };
      }
      return { schoolId: '', schoolName: '', schools };
    } catch (error) {
      return { schoolId: directId, schoolName: profile.ecole_nom || '', schools: [] };
    }
  }

  async function answerSchoolSubjectRate(question, role) {
    const qNorm = normalizeText(question);
    let schoolId = '';
    let schoolName = '';
    if (role === 'directeur') {
      const profile = (state && state.profile) || {};
      schoolId = profile.school_id || profile.ecole_id || '';
      schoolName = profile.ecole_nom || '';
      if (!schoolId) {
        addMessage('assistant', 'Votre compte n’est rattaché à aucune école.');
        return;
      }
    } else {
      const resolved = await resolveSchoolIdInQuestion(qNorm);
      schoolId = resolved.schoolId;
      schoolName = resolved.schoolName;
      if (!schoolId) {
        addMessage('assistant', 'Pour quelle école voulez-vous le taux de réussite ? Précisez le nom de l’école (ex. « … en Calcul à Bagré Périmètre A »).');
        return;
      }
    }
    try {
      const { data: classes, error: classError } = await supabase
        .from('classes').select('id,name,level').eq('school_id', schoolId);
      if (classError) throw classError;
      const classIds = (classes || []).map(cls => String(cls.id));
      if (!classIds.length) {
        addMessage('assistant', 'Aucune classe trouvée pour cette école.');
        return;
      }
      const { data: subjects, error: subjectError } = await supabase
        .from('matieres').select('id,class_id,nom,bareme').in('class_id', classIds);
      if (subjectError) throw subjectError;
      const grouped = new Map();
      (subjects || []).forEach(subject => {
        const key = normalizeText(subject.nom || subject.name || '');
        if (!key) return;
        if (!grouped.has(key)) grouped.set(key, { name: subject.nom || subject.name, ids: [], max: Number(subject.bareme) || 10 });
        grouped.get(key).ids.push(String(subject.id));
      });
      let picked = null;
      grouped.forEach((value, key) => {
        if (!picked && qNorm.includes(key)) picked = value;
      });
      if (!picked) {
        const match = qNorm.match(/(?:reussite|resultat)\s+(?:en|de|pour)\s+(.+)$/);
        if (match) {
          const wanted = normalizeText(match[1]).split(/\s+/)[0];
          grouped.forEach((value, key) => {
            if (!picked && wanted && (key.includes(wanted) || wanted.includes(key))) picked = value;
          });
        }
      }
      if (!picked) {
        const names = Array.from(grouped.values()).map(item => item.name);
        addMessage('assistant', `Je ne trouve pas cette matière dans cette école. Matières disponibles : ${names.slice(0, 15).join(', ') || 'aucune'}.`);
        return;
      }
      const { data: students, error: studentError } = await supabase
        .from('students').select('id,class_id,gender,status').in('class_id', classIds);
      if (studentError) throw studentError;
      const active = (students || []).filter(student => String(student.status || '') !== 'A');
      const { data: notes, error: noteError } = await supabase
        .from('notes').select('*').in('classe_id', classIds);
      if (noteError) throw noteError;
      const subjectIdSet = new Set(picked.ids);
      const studentById = new Map(active.map(student => [String(student.id), student]));
      const stats = { M: { ok: 0, total: 0 }, F: { ok: 0, total: 0 }, all: { ok: 0, total: 0 } };
      (notes || []).forEach(row => {
        const subjectId = String(row.matiere_id || row.subject_id || '');
        if (!subjectIdSet.has(subjectId)) return;
        const student = studentById.get(String(row.eleve_id || row.student_id || ''));
        if (!student) return;
        const value = Number(String(row.note ?? row.valeur ?? '').replace(',', '.'));
        if (!Number.isFinite(value)) return;
        const ok = value >= picked.max / 2;
        const gender = String(student.gender || student.sexe || '').toUpperCase();
        stats.all.total += 1;
        if (ok) stats.all.ok += 1;
        if (gender === 'M' || gender === 'F') {
          stats[gender].total += 1;
          if (ok) stats[gender].ok += 1;
        }
      });
      if (!stats.all.total) {
        addMessage('assistant', `Aucune note saisie en ${picked.name} pour ${schoolName || 'cette école'}.`);
        return;
      }
      addMessage(
        'assistant',
        `📊 Taux de réussite en ${picked.name} — ${schoolName || 'École'}\n`
        + `• Total : ${formatPercent(stats.all.ok, stats.all.total)}\n`
        + `• Garçons : ${formatPercent(stats.M.ok, stats.M.total)}\n`
        + `• Filles : ${formatPercent(stats.F.ok, stats.F.total)}\n`
        + `Seuil de réussite : ${picked.max / 2}/${picked.max}.`
      );
    } catch (error) {
      addMessage('assistant', `❌ Impossible de calculer le taux de réussite : ${error?.message || error}`);
    }
  }

  async function handleAgentsAttendance(question) {
    const profile = (state && state.profile) || {};
    const schoolId = profile.school_id || profile.ecole_id || '';
    if (!schoolId) {
      addMessage('assistant', 'Votre compte n’est rattaché à aucune école.');
      return;
    }
    const qNorm = normalizeText(question);
    let date = todayISO();
    let wd = new Date(date + 'T00:00:00').getDay();
    while (wd === 0 || wd === 6) {
      const d = new Date(date + 'T00:00:00');
      d.setDate(d.getDate() - 1);
      date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      wd = d.getDay();
    }
    try {
      const [profilesRes, presencesRes] = await Promise.all([
        supabase.from('profiles').select('id,full_name,nom,prenom,role,school_id,ecole_id').eq('school_id', schoolId),
        supabase.from('presences_agents').select('*').eq('ecole_id', schoolId).eq('date_jour', date)
      ]);
      if (profilesRes.error) throw profilesRes.error;
      if (presencesRes.error) throw presencesRes.error;
      const currentId = String((state && state.user && state.user.id) || profile.id || '');
      const agents = (profilesRes.data || []).filter(agent =>
        String(agent.role || '').toLowerCase() !== 'directeur' && String(agent.id) !== currentId
      );
      if (!agents.length) {
        addMessage('assistant', 'Aucun agent trouvé dans votre école.');
        return;
      }
      const recordById = new Map((presencesRes.data || []).map(record => [String(record.agent_id), record]));
      const absents = [];
      const presents = [];
      agents.forEach(agent => {
        const record = recordById.get(String(agent.id));
        const isAbsent = !!record && (record.absent === true || record.present === false || Number(record.heure) > 0 || Number(record.jour) > 0);
        if (isAbsent) absents.push(profileDisplayName(agent));
        else presents.push(profileDisplayName(agent));
      });
      const lines = [];
      lines.push(`🗓️ Présence des agents — ${date.split('-').reverse().join('/')}`);
      if (!recordById.size && !absents.length) {
        lines.push('Aucun appel n’est encore enregistré pour ce jour dans la vue « Présence des agents ».');
      } else {
        lines.push(`✅ Présents : ${presents.length} — ❌ Absents : ${absents.length}`);
        if (absents.length) lines.push(`Absents : ${absents.join(', ')}.`);
      }
      if (qNorm.includes('present') && !qNorm.includes('absent')) {
        lines.push(`Présents : ${presents.join(', ') || 'aucun'}.`);
      }
      addMessage('assistant', lines.join('\n'));
      const opened = await openRoleView('agents');
      if (opened) addMessage('assistant', 'La vue « Présence des agents » est ouverte à l’écran.');
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire la présence des agents : ${error?.message || error}`);
    }
  }

  async function answerEdfEsh(question) {
    const qNorm = normalizeText(question);
    try {
      const [studentsRes, classesRes] = await Promise.all([
        supabase.from('students').select('*'),
        supabase.from('classes').select('id,level,school_id')
      ]);
      if (studentsRes.error) throw studentsRes.error;
      if (classesRes.error) throw classesRes.error;
      const classById = new Map((classesRes.data || []).map(cls => [String(cls.id), cls]));
      const students = (studentsRes.data || []).filter(student => String(student.status || '') !== 'A');
      let selectedSchoolId = '';
      const resolved = await resolveSchoolIdInQuestion(qNorm);
      if (qNorm.includes('ceb') || qNorm.includes('toutes les ecoles')) selectedSchoolId = '';
      else if (resolved.schoolId) selectedSchoolId = resolved.schoolId;
      const scope = selectedSchoolId ? (resolved.schoolName || 'École') : 'Toute la CEB de Bagré';
      const pool = students.filter(student => {
        if (!selectedSchoolId) return true;
        const cls = classById.get(String(student.class_id || ''));
        const sid = cls && cls.school_id ? String(cls.school_id) : String(student.school_id || '');
        return sid === String(selectedSchoolId);
      });
      const stats = {
        edf: { M: 0, F: 0, total: 0 },
        esh: { M: 0, F: 0, total: 0 }
      };
      pool.forEach(student => {
        const gender = String(student.gender || student.sexe || '').toUpperCase();
        if (gender !== 'M' && gender !== 'F') return;
        const edf = isEdfRow(student);
        const esh = isEshRow(student);
        const key = gender === 'F' ? 'F' : 'M';
        if (edf) { stats.edf[key] += 1; stats.edf.total += 1; }
        if (esh) { stats.esh[key] += 1; stats.esh.total += 1; }
      });
      const line = (label, entry) => `• ${label} : ${entry.total} (Garçons ${entry.M}, Filles ${entry.F})`;
      addMessage(
        'assistant',
        `📊 Élèves vulnérables — ${scope}\n${line('EDF (déplacés forcés)', stats.edf)}\n${line('ESH (situation de handicap)', stats.esh)}`
      );
      if (roleIs('statisticien')) {
        const opened = await openRoleView('stats');
        if (opened) addMessage('assistant', 'La vue « Effectifs & Statistiques EDF / ESH » est ouverte à l’écran.');
      }
    } catch (error) {
      addMessage('assistant', `❌ Impossible de calculer les effectifs EDF / ESH : ${error?.message || error}`);
    }
  }

  async function answerPersonnelCount() {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id,full_name,nom,prenom,role,sexe,gender,school_id,ecole_id,lieu_travail,emploi,fonction');
      if (error) throw error;
      const profiles = (data || []).filter(profile => !['super_admin', 'admin_principal'].includes(String(profile.role || '').toLowerCase()));
      const men = profiles.filter(profile => String(profile.sexe || profile.gender || '').toUpperCase() === 'M').length;
      const women = profiles.filter(profile => String(profile.sexe || profile.gender || '').toUpperCase() === 'F').length;
      const byRole = {};
      profiles.forEach(profile => {
        const key = String(profile.role || 'autre').toLowerCase();
        byRole[key] = (byRole[key] || 0) + 1;
      });
      const roles = Object.keys(byRole).sort((a, b) => byRole[b] - byRole[a]).slice(0, 5)
        .map(key => `${key} : ${byRole[key]}`).join(' · ');
      addMessage(
        'assistant',
        `👥 Effectifs du personnel de la CEB\n• Total : ${profiles.length} agent(s)\n• Hommes : ${men} · Femmes : ${women}\n• Répartition : ${roles || '—'}`
      );
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire les effectifs du personnel : ${error?.message || error}`);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Mutuelle de la CEB                                                  */
  /* ------------------------------------------------------------------ */
  async function refreshMutuelleActive() {
    try {
      const mctx = window.__bagreMutuelleContext;
      if (mctx && typeof mctx.isActive === 'function' && mctx.isActive() && typeof mctx.refresh === 'function') {
        await mctx.refresh();
      }
    } catch (error) { /* ignore */ }
  }

  async function loadMutuelleState() {
    const profile = (state && (state.realProfile || state.profile)) || {};
    const currentId = String((state && state.user && state.user.id) || profile.id || '');
    const activeYearRaw = (state && state.activeSchoolYear) || '';
    let startYear = 0;
    const yearMatch = String(activeYearRaw).match(/(\d{4})/);
    if (yearMatch) startYear = parseInt(yearMatch[1], 10);
    if (!startYear) {
      const now = new Date();
      startYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
    }
    const yearLabel = activeYearRaw || `${startYear}-${startYear + 1}`;
    const [cotRes, opsRes, profRes] = await Promise.all([
      supabase.from('mutuelle_cotisations').select('*'),
      supabase.from('mutuelle_operations').select('*'),
      supabase.from('profiles').select('id,full_name,nom,prenom,school_id,ecole_id,ecole_nom,structure,role')
    ]);
    if (cotRes.error || opsRes.error) {
      throw new Error('Base Mutuelle incomplète. Vérifiez la migration supabase/migrations/012_mutuelle.sql.');
    }
    let roleMutuelle = String(profile.role_mutuelle || '').toLowerCase();
    try {
      const roleRes = await supabase.from('profiles').select('role_mutuelle').eq('id', currentId).maybeSingle();
      if (!roleRes.error && roleRes.data) roleMutuelle = String(roleRes.data.role_mutuelle || roleMutuelle).toLowerCase();
    } catch (error) { /* colonne absente : rôle local */ }
    const isMainAdmin = String(profile.role || '').toLowerCase() === 'super_admin'
      || String((state && state.authenticatedAppRole) || '').toLowerCase() === 'super_admin';
    const isBureau = !isMainAdmin && (roleMutuelle === 'president' || roleMutuelle === 'tresorier');
    const startISO = `${startYear}-10-01`;
    const endISO = `${startYear + 1}-09-30`;
    const inRange = value => {
      const date = String(value || '').slice(0, 10);
      return !!date && date >= startISO && date <= endISO;
    };
    const amountOf = (row, fallback = 0) => {
      const raw = Number(row && (row.montant ?? row.amount ?? fallback));
      return Number.isFinite(raw) && raw > 0 ? raw : fallback;
    };
    const isCurrentYearCot = row => {
      const year = row && row.annee_scolaire;
      if (year == null || year === '') return true;
      return String(year) === String(yearLabel);
    };
    const cots = cotRes.data || [];
    const ops = opsRes.data || [];
    const profiles = profRes.data || [];
    const paidSet = new Set(cots.filter(isCurrentYearCot).map(row => String(row.profile_id || '')).filter(Boolean));
    const periodCots = cots.filter(row => isCurrentYearCot(row) || inRange(row.date_paiement));
    const periodOps = ops.filter(row => inRange(row.date_operation));
    const cotTotal = periodCots.reduce((sum, row) => sum + amountOf(row, 3000), 0);
    const donRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'don');
    const depRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'depense');
    const donsTotal = donRows.reduce((sum, row) => sum + amountOf(row), 0);
    const depTotal = depRows.reduce((sum, row) => sum + amountOf(row), 0);
    const solde = cotTotal + donsTotal - depTotal;
    const categories = {
      Mariage: { count: 0, amount: 0 },
      'Baptême': { count: 0, amount: 0 },
      'Décès': { count: 0, amount: 0 },
      'Maladie / Autre dépense': { count: 0, amount: 0 }
    };
    depRows.forEach(row => {
      const rawCat = normalizeText(row.categorie || '');
      let cat = 'Maladie / Autre dépense';
      Object.keys(categories).forEach(key => {
        if (normalizeText(key) === rawCat) cat = key;
      });
      categories[cat].count += 1;
      categories[cat].amount += amountOf(row);
    });
    return {
      profile, currentId, yearLabel, isBureau, roleMutuelle, profiles, cots, ops, paidSet,
      cotTotal, donsTotal, depTotal, solde, categories,
      myPaid: paidSet.has(currentId),
      myName: profileDisplayName(profile) || 'Moi'
    };
  }

  function buildMutuelleSummary(mstate) {
    const lines = [
      `🤝 Mutuelle de la CEB — ${mstate.yearLabel}`,
      `• Cotisations encaissées : ${formatFCFA(mstate.cotTotal)}`,
      `• Dons : ${formatFCFA(mstate.donsTotal)}`,
      `• Dépenses : ${formatFCFA(mstate.depTotal)}`,
      `• Solde restant en caisse : ${formatFCFA(mstate.solde)}`,
      `• Cotisants à jour : ${mstate.paidSet.size}`,
      `• Mariages salués : ${mstate.categories.Mariage.count} · Baptêmes : ${mstate.categories['Baptême'].count} · Décès : ${mstate.categories['Décès'].count}`
    ];
    if (!mstate.isBureau) {
      lines.push('');
      lines.push(`👤 Ma cotisation annuelle (3 000 FCFA) : ${mstate.myPaid ? 'À jour ✅' : 'Non encore enregistrée ❌'}`);
      lines.push('🔒 Les actions d’encaissement sont réservées au Président(e) et au Trésorier(ère) de la Mutuelle.');
    }
    return lines.join('\n');
  }

  async function handleMutuelle(q, raw) {
    if (!isMutuelleTopic(q)) return false;
    let mstate;
    try {
      mstate = await loadMutuelleState();
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire la Mutuelle : ${error?.message || error}`);
      return true;
    }

    const wantsOpenOnly = /^(?:ouvre|ouvrir|affiche|afficher|montre|montrer|presente|presenter|va sur|va dans|emmene|amene)\b/.test(q)
      && !/combien|quel|quelle|est ce que|qui /.test(q);
    if (wantsOpenOnly && !/encaisse|cotisation|salue|mariage|bapteme|deces/.test(q)) {
      const opened = await openRoleView('mutuelle');
      addMessage('assistant', opened ? '✅ J’ai ouvert la 🤝 Mutuelle de la CEB.' : 'La Mutuelle n’est pas accessible depuis cet espace.');
      return true;
    }

    // --- Action : encaisser la cotisation d'un membre (bureau seulement)
    const payIntent = /(?:encaisse|encaisser|encaissez|enregistre|enregistrer|enregistrez|marque|marquer|marquez|valide|valider|validez)\s+(?:la\s+|une\s+)?cotisation/.test(q)
      && !/combien|quel|quelle|est ce que|ma cotisation/.test(q);
    if (payIntent) {
      if (!mstate.isBureau) {
        addMessage('assistant', '🔒 Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
        return true;
      }
      const mName = raw.match(/cotisation\s+(?:de\s+|pour\s+|du\s+|d['’]\s*|d\s+)?(.+)$/i);
      let memberQuery = cleanIntentName(mName ? mName[1] : '');
      memberQuery = memberQuery.replace(/\b(?:pour|annee|scolaire|aujourd hui|ce jour|stp|svp|merci)\b.*$/g, '').trim();
      const unpaid = mstate.profiles.filter(profile => !mstate.paidSet.has(String(profile.id)) && String(profile.role || '').toLowerCase() !== 'super_admin');
      const proposePay = profiles => {
        const choices = profiles.slice(0, 12).map(profile => makeAction(profileDisplayName(profile), '', async () => {
          await showGenericConfirmation(
            `Confirmer : encaisser la cotisation annuelle de ${profileDisplayName(profile)} ?\nMontant : 3 000 FCFA — date du jour : ${todayFR()} — année ${mstate.yearLabel}.`,
            async () => {
              const payload = {
                profile_id: profile.id,
                agent_name: profileDisplayName(profile),
                school_id: profile.school_id || profile.ecole_id || null,
                school_name: profile.ecole_nom || profile.structure || '',
                montant: 3000,
                date_paiement: todayISO(),
                annee_scolaire: mstate.yearLabel,
                recorded_by: mstate.currentId || null
              };
              let { error } = await supabase.from('mutuelle_cotisations').insert(payload);
              if (error && /recorded_by|column/i.test(error.message || '')) {
                const fallback = { ...payload };
                delete fallback.recorded_by;
                ({ error } = await supabase.from('mutuelle_cotisations').insert(fallback));
              }
              if (error) throw error;
              await refreshMutuelleActive();
              addMessage('assistant', `✅ Cotisation de 3 000 FCFA encaissée pour ${profileDisplayName(profile)} (${todayFR()}).`);
            }
          );
        }));
        addMessage('assistant', 'Quel agent voulez-vous encaisser ? Choisissez :', choices);
      };
      if (memberQuery) {
        const matches = matchMembersByName(mstate.profiles, memberQuery);
        if (!matches.length) {
          addMessage('assistant', `Aucun agent ne correspond à « ${memberQuery} ». Vérifiez le nom ou choisissez dans la liste.`);
          return true;
        }
        if (matches.length > 1) {
          proposePay(matches);
          return true;
        }
        const member = matches[0];
        if (mstate.paidSet.has(String(member.id))) {
          addMessage('assistant', `ℹ️ La cotisation de ${profileDisplayName(member)} est déjà à jour pour ${mstate.yearLabel}.`);
          return true;
        }
        await showGenericConfirmation(
          `Confirmer : encaisser la cotisation annuelle de ${profileDisplayName(member)} ?\nMontant : 3 000 FCFA — date du jour : ${todayFR()} — année ${mstate.yearLabel}.`,
          async () => {
            const payload = {
              profile_id: member.id,
              agent_name: profileDisplayName(member),
              school_id: member.school_id || member.ecole_id || null,
              school_name: member.ecole_nom || member.structure || '',
              montant: 3000,
              date_paiement: todayISO(),
              annee_scolaire: mstate.yearLabel,
              recorded_by: mstate.currentId || null
            };
            let { error } = await supabase.from('mutuelle_cotisations').insert(payload);
            if (error && /recorded_by|column/i.test(error.message || '')) {
              const fallback = { ...payload };
              delete fallback.recorded_by;
              ({ error } = await supabase.from('mutuelle_cotisations').insert(fallback));
            }
            if (error) throw error;
            await refreshMutuelleActive();
            addMessage('assistant', `✅ Cotisation de 3 000 FCFA encaissée pour ${profileDisplayName(member)} (${todayFR()}).`);
          }
        );
        return true;
      }
      if (!unpaid.length) {
        addMessage('assistant', `Tous les agents sont déjà à jour pour ${mstate.yearLabel}.`);
        return true;
      }
      addMessage('assistant', 'Précisez le nom de l’agent à encaisser (ex. « Encaisse la cotisation de [Nom Prénom] »).');
      proposePay(unpaid);
      return true;
    }

    // --- Action : saluer un mariage / baptême / décès (bureau seulement)
    const category = /\bmariage\b/.test(q) ? 'Mariage'
      : /\bbapteme\b/.test(q) ? 'Baptême'
        : /\bdeces\b/.test(q) ? 'Décès'
          : '';
    const salueIntent = /\b(?:salue|saluer|saluez|salues)\b/.test(q)
      || /\b(?:enregistre|enregistrer|enregistrez)\s+(?:un|une)?\s*(?:evenement|mariage|bapteme|deces)/.test(q);
    if (category && salueIntent && !/combien|quel|quelle|nombre/.test(q)) {
      if (!mstate.isBureau) {
        addMessage('assistant', '🔒 Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
        return true;
      }
      const cleanRaw = raw.replace(/\u00a0/g, ' ');
      const amountMatch = cleanRaw.match(/(\d[\d\s.,]*)\s*(?:fcfa|f\s*cfa|francs?|f)\b/i)
        || cleanRaw.match(/(?:de|montant(?:\s+de)?|somme(?:\s+de)?)\s+(\d[\d\s.,]*)/i);
      let amount = NaN;
      if (amountMatch) {
        const digits = String(amountMatch[1]).replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
        amount = Number(digits);
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        addMessage('assistant', `Quel montant en FCFA voulez-vous verser pour ce ${category.toLowerCase()} ? Exemple : « Salue un ${category.toLowerCase()} de 5 000 FCFA pour [Nom] ».`);
        return true;
      }
      const mPour = raw.match(/\bpour\s+(?:le\s+|la\s+|l['’])?(.+)$/i);
      let memberNameRaw = mPour ? mPour[1] : '';
      memberNameRaw = memberNameRaw
        .replace(/\b(?:aujourd['’]hui|ce jour|maintenant|stp|svp|merci)\b.*$/i, '')
        .replace(/[.!?]+$/g, '')
        .trim();
      if (!memberNameRaw) {
        addMessage('assistant', `Pour quel membre voulez-vous saluer ce ${category.toLowerCase()} (${formatFCFA(amount)}) ? Précisez le nom.`);
        return true;
      }
      const matches = matchMembersByName(mstate.profiles, memberNameRaw);
      const memberProfile = matches.length === 1 ? matches[0] : (matches.length > 1 ? null : null);
      if (matches.length > 1) {
        const choices = matches.slice(0, 10).map(profile => makeAction(profileDisplayName(profile), '', async () => {
          await showEventConfirmation(profileDisplayName(profile), profile, category, amount, mstate);
        }));
        addMessage('assistant', `Plusieurs membres correspondent à « ${memberNameRaw} ». Choisissez :`, choices);
        return true;
      }
      const canonicalName = memberProfile ? profileDisplayName(memberProfile) : memberNameRaw;
      await showEventConfirmation(canonicalName, memberProfile, category, amount, mstate);
      return true;
    }

    // --- Questions Mutuelle (lecture, sans noms pour les membres simples)
    if (/ma cotisation|je suis a jour|ma situation|mon statut|mon paiement/.test(q)) {
      addMessage('assistant', `👤 ${mstate.myName} — cotisation annuelle (3 000 FCFA) : ${mstate.myPaid ? 'À jour ✅' : 'Non encore enregistrée ❌'} pour ${mstate.yearLabel}.`);
      return true;
    }
    if (/\b(?:solde|caisse)\b/.test(q)) {
      addMessage(
        'assistant',
        `💰 Solde restant en caisse (${mstate.yearLabel}) : ${formatFCFA(mstate.solde)}\n`
        + `Cotisations ${formatFCFA(mstate.cotTotal)} + Dons ${formatFCFA(mstate.donsTotal)} − Dépenses ${formatFCFA(mstate.depTotal)}.`
      );
      return true;
    }
    if (/\b(?:mariages?|baptemes?|deces)\b/.test(q)) {
      addMessage(
        'assistant',
        `💐 Événements salués (${mstate.yearLabel})\n`
        + `• Mariages : ${mstate.categories.Mariage.count} (${formatFCFA(mstate.categories.Mariage.amount)})\n`
        + `• Baptêmes : ${mstate.categories['Baptême'].count} (${formatFCFA(mstate.categories['Baptême'].amount)})\n`
        + `• Décès : ${mstate.categories['Décès'].count} (${formatFCFA(mstate.categories['Décès'].amount)})`
      );
      return true;
    }
    if (/\bcollect|combien.*(?:cotisation|mutuelle|encaisse|percu|recu)|montant.*collecte/.test(q)) {
      addMessage(
        'assistant',
        `🤝 Mutuelle de la CEB — ${mstate.yearLabel}\n`
        + `• Montant collecté (cotisations) : ${formatFCFA(mstate.cotTotal)}\n`
        + `• Dons : ${formatFCFA(mstate.donsTotal)}\n`
        + `• Cotisants à jour : ${mstate.paidSet.size}\n`
        + `• Solde restant en caisse : ${formatFCFA(mstate.solde)}`
      );
      return true;
    }
    addMessage('assistant', buildMutuelleSummary(mstate));
    return true;
  }

  async function showEventConfirmation(memberName, memberProfile, category, amount, mstate) {
    const dateLabel = todayFR();
    await showGenericConfirmation(
      `Confirmer : saluer un ${category.toLowerCase()} de ${formatFCFA(amount)} pour ${memberName} — date du jour : ${dateLabel} — année ${mstate.yearLabel} ?`,
      async () => {
        const profile = mstate.profile || {};
        const schoolId = (memberProfile && (memberProfile.school_id || memberProfile.ecole_id))
          || profile.school_id || profile.ecole_id || null;
        const schoolName = (memberProfile && (memberProfile.ecole_nom || memberProfile.structure))
          || profile.ecole_nom || profile.structure || 'CEB de Bagré';
        const payload = {
          type_operation: 'depense',
          categorie: category,
          school_id: schoolId,
          school_name: schoolName,
          member_name: memberName,
          montant: amount,
          date_operation: todayISO(),
          note: '',
          annee_scolaire: mstate.yearLabel,
          recorded_by: mstate.currentId || null
        };
        let { error } = await supabase.from('mutuelle_operations').insert(payload);
        if (error && /recorded_by|annee_scolaire|column/i.test(error.message || '')) {
          const fallback = { ...payload };
          delete fallback.recorded_by;
          delete fallback.annee_scolaire;
          ({ error } = await supabase.from('mutuelle_operations').insert(fallback));
        }
        if (error) throw error;
        await refreshMutuelleActive();
        addMessage('assistant', `✅ ${category} salué : ${formatFCFA(amount)} pour ${memberName} (${dateLabel}).`);
      }
    );
  }

  /* ------------------------------------------------------------------ */
  /* Navigation / présentation des vues                                  */
  /* ------------------------------------------------------------------ */
  function roleIs(role) {
    return getRoleKey() === role;
  }

  async function presentView(view, label, extra = '') {
    const opened = await openRoleView(view);
    if (!opened) {
      addMessage('assistant', `La vue « ${label} » n’est pas disponible dans cet espace.`);
      return false;
    }
    addMessage('assistant', `✅ J’ai ouvert « ${label} »${extra ? ` — ${extra}` : ''}. Elle est affichée à l’écran.`);
    return true;
  }

  async function handleNavigation(raw) {
    const q = normalizeText(raw);
    const role = getRoleKey();
    const wantsCebSyn = /synthese\s+ceb/.test(q) || /\bceb\b.*synthese/.test(q);
    const wantsSchoolSyn = /synoptique.*ecole/.test(q);
    const wantsClassSyn = /synoptique.*classe/.test(q);
    const wantsFiche = /fiche\s+synthese|bilan\s+et\s+synthese|bilan\s+synthese/.test(q);
    const wantsCahier = /cahier/.test(q);
    const wantsRegistre = /registre|appel\b/.test(q) && !/absent|present|marque|marquer|met|mettre/.test(q);
    const wantsBulletin = /bulletin/.test(q);
    const wantsExamBilan = /bilan.*examen/.test(q);
    const wantsExam = /examen/.test(q);
    const wantsProposition = /proposition|fin d\s+annee/.test(q);
    const wantsAgentsList = /liste\s+des\s+(?:agents|responsables)|responsables|liste.*agents/.test(q);
    const wantsMutuelle = /\bmutuelle\b/.test(q);

    if (wantsMutuelle) {
      const opened = await openRoleView('mutuelle');
      addMessage('assistant', opened ? '✅ J’ai ouvert la 🤝 Mutuelle de la CEB.' : 'La Mutuelle n’est pas accessible depuis cet espace.');
      return true;
    }

    if (role === 'titulaire') {
      if (wantsFiche) { await presentView('synthese', 'Fiche Synthèse'); return true; }
      if (wantsClassSyn) { await presentView('class-synthese', 'Synoptique de la classe'); return true; }
      if (wantsSchoolSyn) { await presentView('school-synthese', "Synoptique de l'école"); return true; }
      if (wantsCahier) { await presentView('notes', 'Cahier de notes'); return true; }
      if (wantsRegistre) { await presentView('registre', "Registre d'appel"); return true; }
      if (wantsBulletin) {
        let extra = '';
        try {
          const ctx = getActiveContext();
          const snap = ctx ? await ctx.getSnapshot() : null;
          if (snap && snap.ready) {
            const subjectMatch = raw.match(/\bde\s+(.+)$/i);
            const wanted = subjectMatch ? cleanIntentName(subjectMatch[1]) : '';
            if (wanted) {
              const matches = matchStudentsByName(snap.students, wanted);
              if (matches.length === 1) extra = `bulletin de ${matches[0].name} (N° ${matches[0].number}) dans la liste`;
            }
          }
        } catch (error) { /* ignore */ }
        await presentView('bulletins', 'Bulletins trimestriels', extra);
        return true;
      }
      if (/matieres?/.test(q) && /(ouvre|presente|affiche|montre|gerer|gestion)/.test(q)) { await presentView('matieres', 'Matières'); return true; }
      if (wantsProposition) { await presentView('proposition', "Propositions de fin d'année"); return true; }
      if (/moyenne annuelle/.test(q)) { await presentView('annuel', 'Moyenne annuelle'); return true; }
      if (/\beleves?\b/.test(q) && /(ouvre|presente|affiche|montre|liste|gerer)/.test(q)) { await presentView('eleves', 'Élèves'); return true; }
      if (/ma classe/.test(q) && /(ouvre|presente|affiche|montre|retour)/.test(q)) { await presentView('maclasse', 'Ma classe'); return true; }
      return false;
    }

    if (role === 'directeur') {
      if (wantsSchoolSyn) { await presentView('school-synthese', "Synoptique de l'école"); return true; }
      if (wantsClassSyn) { await presentView('class-synthese', 'Synoptique de la classe'); return true; }
      if (wantsFiche || /bilan.*trimestre|synthese.*trimestre/.test(q)) { await presentView('fiche-synthese', 'Fiche Synthèse — Bilan et synthèse des trimestres'); return true; }
      if (/presence.*agents|agents|quotidienne/.test(q)) { await presentView('agents', 'Présence quotidienne des agents'); return true; }
      if (/effectifs?/.test(q) && !/edf|esh/.test(q)) { await presentView('effectifs', 'Effectifs centralisés'); return true; }
      if (wantsRegistre) { await presentView('registre', "Registre d'appel"); return true; }
      if (wantsBulletin) { await presentView('bulletins', 'Bulletins'); return true; }
      if (/toutes les classes|liste des classes/.test(q)) { await presentView('classes', 'Toutes les classes'); return true; }
      if (wantsProposition) { await presentView('proposition', "Proposition de fin d'année"); return true; }
      if (/evaluer/.test(q)) { await presentView('evaluer', 'Évaluer une classe'); return true; }
      if (/mon ecole|presente.*ecole/.test(q)) { await presentView('ecole', 'Mon école'); return true; }
      return false;
    }

    if (role === 'encadreur') {
      if (wantsCebSyn) {
        const opened = await openRoleView('ceb-synthese');
        if (!opened) { addMessage('assistant', 'La Synthèse CEB n’est pas disponible dans cet espace.'); return true; }
        const cycle = /\bcp\b/.test(q) ? 'CP' : /\bce\b/.test(q) ? 'CE' : /\bcm\b/.test(q) ? 'CM' : '';
        if (cycle) {
          const btn = await waitFor(() => document.querySelector(`[data-ceb-cycle="${cycle}"]`), 3000);
          if (btn) { btn.click(); await wait(450); }
        }
        addMessage('assistant', `✅ J’ai ouvert la « Synthèse CEB »${cycle ? ` — division ${cycle}` : ''}. Elle est affichée à l’écran.`);
        return true;
      }
      if (wantsSchoolSyn || (/\bsynoptique\b/.test(q) && !wantsClassSyn)) {
        const opened = await openRoleView('school-synthese');
        if (!opened) { addMessage('assistant', "Le synoptique de l’école n’est pas disponible dans cet espace."); return true; }
        const select = await waitFor(() => document.querySelector('#encSynSchool'), 3500);
        if (select && selectOptionMatchingQuestion(select, q)) await wait(900);
        addMessage('assistant', '✅ J’ai ouvert le « Synoptique de l’école ». Il est affiché à l’écran.');
        return true;
      }
      if (wantsClassSyn) { await presentView('class-synthese', 'Synoptique de la classe'); return true; }
      if (wantsFiche) { await presentView('fiche-synthese', 'Fiche Synthèse'); return true; }
      if (wantsRegistre) { await presentView('registre', "Registre d'appel"); return true; }
      if (wantsExamBilan) { await presentView('bilan-examens-blancs', 'Bilan Examens Blancs CEB'); return true; }
      if (wantsExam) { await presentView('examens-blancs', 'Examens Blancs'); return true; }
      if (wantsAgentsList) { await presentView('ecoles', 'Écoles, titulaires et responsables'); return true; }
      if (wantsProposition) { await presentView('proposition', "Proposition de fin d'année"); return true; }
      return false;
    }

    if (role === 'chef_ceb') {
      if (wantsCebSyn) {
        const opened = await openRoleView('ceb-synthese');
        if (!opened) { addMessage('assistant', 'La Synthèse CEB n’est pas disponible dans cet espace.'); return true; }
        const cycle = /\bcp\b/.test(q) ? 'CP' : /\bce\b/.test(q) ? 'CE' : /\bcm\b/.test(q) ? 'CM' : '';
        if (cycle) {
          const btn = await waitFor(() => document.querySelector(`[data-ceb-cycle="${cycle}"]`), 3000);
          if (btn) { btn.click(); await wait(450); }
        }
        addMessage('assistant', `✅ J’ai ouvert la « Synthèse CEB »${cycle ? ` — division ${cycle}` : ''}. Elle est affichée à l’écran.`);
        return true;
      }
      if (wantsSchoolSyn || /\bsynoptique\b/.test(q)) {
        const opened = await openRoleView('synoptique');
        if (!opened) { addMessage('assistant', "Le synoptique de l’école n’est pas disponible dans cet espace."); return true; }
        const select = await waitFor(() => document.querySelector('#chefSynSchool'), 3500);
        if (select && selectOptionMatchingQuestion(select, q)) await wait(900);
        addMessage('assistant', '✅ J’ai ouvert le « Synoptique de l’école ». Il est affiché à l’écran.');
        return true;
      }
      if (wantsFiche) { await presentView('fiches', 'Fiche Synthèse'); return true; }
      if (/directeurs|contacts/.test(q)) { await presentView('directeurs', 'Liste des Directeurs et Contacts'); return true; }
      if (wantsAgentsList || /\bagents?\b/.test(q)) { await presentView('agents', 'Liste de tous les agents de la CEB'); return true; }
      if (wantsRegistre) { await presentView('registres', "Registre d'appel journalier & Fiche d'arrêt mensuel"); return true; }
      if (wantsExamBilan) { await presentView('bilan-examens-blancs', 'Bilan Examens Blancs CEB'); return true; }
      if (wantsExam) { await presentView('examens-blancs', 'Examens Blancs'); return true; }
      if (wantsProposition) { await presentView('fin-annee', "Proposition de fin d'année"); return true; }
      return false;
    }

    if (role === 'chef_personnel') {
      if (/bilan.*agents|bilan mensuel|presence.*agents|depots?|soumissions?/.test(q)) {
        await presentView('agent-reports', 'Bilans mensuels des agents (par école)');
        return true;
      }
      if (/personnel|effectifs?|mouvement|agents?|enseignants?/.test(q)) {
        await presentView('personnel', 'Personnel de la CEB — Effectifs et mouvement du personnel');
        return true;
      }
      return false;
    }

    if (role === 'statisticien') {
      if (/edf|esh|stats?|statistiques?|effectifs?|eleves?|mouvement/.test(q)) {
        await presentView('stats', 'Effectifs & Statistiques EDF / ESH');
        return true;
      }
      return false;
    }

    // Autres rôles : reconnaissance simple des vues de la barre latérale.
    const navItems = Array.from(document.querySelectorAll('.role-nav .nav-item[data-view]'));
    const match = navItems.find(item => {
      const label = normalizeText(item.textContent);
      const tokens = label.split(/\s+/).filter(token => token.length > 3);
      return tokens.some(token => q.includes(token));
    });
    if (match && /(ouvre|presente|affiche|montre|va|voir|liste)/.test(q)) {
      const label = match.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim() || 'la vue';
      await presentView(match.dataset.view, label);
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Conversation libre (Pollinations.ai, multi-tours)                   */
  /* ------------------------------------------------------------------ */
  async function generalAnswer(question) {
    const roleLabel = getRoleLabel();
    const screen = (document.querySelector('.role-nav .nav-item.active')?.textContent || '')
      .replace(/^[^\p{L}\p{N}]+/u, '').trim()
      || (document.getElementById('pageTitle')?.textContent || '').trim()
      || 'Écran principal';
    llmHistory.push({ role: 'user', content: String(question || '') });
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (!online) {
      const fallback = offlineFallbackText();
      llmHistory.push({ role: 'assistant', content: fallback });
      persistConversation();
      addMessage('assistant', fallback);
      return;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 20000) : null;
    try {
      const systemPrompt = `${SYSTEM_PROMPT_BASE} L'utilisateur est connecté avec le rôle « ${roleLabel} ». Écran actif : « ${screen} ».`;
      const history = llmHistory.slice(-8);
      const response = await fetch(POLLINATIONS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          model: 'openai',
          referrer: 'app-bagre',
          messages: [
            { role: 'system', content: systemPrompt },
            ...history
          ]
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = String(await response.text() || '').trim();
      if (!text) throw new Error('Réponse vide');
      const clipped = text.slice(0, 1200);
      llmHistory.push({ role: 'assistant', content: clipped });
      persistConversation();
      addMessage('assistant', clipped);
    } catch (error) {
      const fallback = offlineFallbackText('⚠️ L’aide en ligne ne répond pas pour le moment.');
      llmHistory.pop();
      llmHistory.push({ role: 'assistant', content: fallback });
      persistConversation();
      addMessage('assistant', fallback);
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  async function processQuestion(rawText) {
    const q = normalizeText(rawText);
    if (!q) return;
    const role = getRoleKey();

    if (isDictationQuestion(q)) {
      addMessage('assistant', dictationHelpText());
      return;
    }
    if (role === 'titulaire' && isCompletionQuestion(q)) {
      await completionReport(getActiveContext());
      return;
    }

    // Mutuelle (tous les rôles, en respectant la confidentialité).
    if (await handleMutuelle(q, rawText)) return;

    // Taux de réussite.
    if (/taux de reussite|reussite\s+(?:en|de|pour)/.test(q)) {
      if (role === 'titulaire') { await answerSubjectRate(rawText); return; }
      if (role === 'directeur' || role === 'encadreur' || role === 'chef_ceb') {
        await answerSchoolSubjectRate(rawText, role);
        return;
      }
    }

    // Présence des agents (Directeur).
    if (/presence.*agents|agents.*(?:present|absent)|(?:present|absent).*agents|presence quotidienne|qui.*agents.*(?:present|absent)/.test(q)) {
      if (role === 'directeur') { await handleAgentsAttendance(rawText); return; }
      if (role === 'chef_personnel') {
        await presentView('agent-reports', 'Bilans mensuels des agents (par école)');
        return;
      }
    }

    // EDF / ESH.
    if (/\b(?:edf|esh)\b/.test(q) || /eleves (?:deplaces|handicapes|vulnerables)/.test(q)) {
      await answerEdfEsh(rawText);
      return;
    }

    // Effectifs / mouvement du personnel.
    if (role === 'chef_personnel' && (/combien.*(?:agents?|personnel|enseignants?|hommes|femmes)|effectifs?\s+(?:du|des)?\s*personnel|mouvement\s+(?:du|des)?\s*personnel/.test(q))) {
      await answerPersonnelCount();
      return;
    }

    // Actions Titulaire.
    if (role === 'titulaire') {
      const ctx = getActiveContext();
      if (await handleSubjectIntent(q, rawText, ctx)) return;
      if (await handleAttendanceIntent(q, rawText, ctx)) return;
      const intent = parseStudentIntent(q);
      if (intent) {
        await handleStudentIntent(intent, ctx);
        return;
      }
    }

    // Navigation / présentation des vues.
    if (await handleNavigation(rawText)) return;

    // Conversation libre en français.
    await generalAnswer(rawText);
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
  clearBtn.addEventListener('click', clearConversation);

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
    persistConversation();
    renderMessages();
    try {
      await handler();
    } catch (error) {
      addMessage('assistant', `❌ Erreur inattendue : ${error?.message || error}`);
    }
  });

  if (!messages.length) addWelcome();
  else renderMessages();
}
