/**
 * 💬 « Discuter avec moi » — assistant global d'App Bagré (CEB de Bagré).
 *
 * Architecture volontairement simple : AUCUNE règle locale d'interprétation
 * des messages. Chaque message (saisi, dicté ou issu d'une suggestion) est
 * envoyé tel quel à l'agent Pollinations sans clé, avec un instantané JSON
 * des données autorisées de l'utilisateur connecté. L'IA répond uniquement
 * en JSON : { reply, action }. Les actions de modification passent toujours
 * par une carte ✅ Confirmer / ❌ Annuler avant toute écriture Supabase.
 *
 * En cas d'absence de réseau ou d'échec de l'appel, seul le message de repli
 * officiel est affiché. Aucune commande n'est traitée localement.
 */

import { setProfileAccountActive, deactivateAccount } from '../utils/account-status.js';
import { invalidateTable } from '../utils/fastCache.js';
import { sortStudents, studentFullName } from '../utils/students.js';
import { loadCouncilDecisions } from '../utils/fin-annee.js';

const ROOT_ID = 'bagreAssistantRoot';
const STYLE_ID = 'bagreAssistantStyles';
const POLLINATIONS_URL = 'https://text.pollinations.ai/';
const WELCOME_TEXT = 'Bonjour ! Que voulez-vous savoir ou faire sur votre plateforme ?';
const FALLBACK_REPLY = "Je ne suis pas en mesure d'exécuter cette commande pour l'instant. Essayez de reformuler votre demande autrement.";
const AI_TIMEOUT_MS = 25000;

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

const ROLE_CHIPS = {
  titulaire: [
    'Quel est le nom du 8e élève de ma liste ?',
    'Qui est le dernier de ma classe ?',
    'Rappelle-moi mon PAI',
    'Présente-moi ma fiche synthèse',
    'Comment dicter les notes ?'
  ],
  directeur: [
    'Qui est absent aujourd’hui ?',
    'Présente-moi le synoptique de l’école',
    'Combien d’élèves ont eu la moyenne ?',
    'Ouvre la mutuelle'
  ],
  encadreur: [
    'Présente-moi la synthèse CEB',
    'Combien d’élèves ont eu tous les examens blancs ?',
    'Liste des responsables'
  ],
  chef_ceb: [
    'Présente-moi la synthèse CEB',
    'Combien d’élèves ont eu tous les examens blancs ?',
    'Ouvre le bilan des examens blancs'
  ],
  chef_personnel: ['Effectifs du personnel', 'Bilans mensuels des agents'],
  statisticien: ['Combien d’élèves EDF / ESH ?', 'Ouvre la mutuelle'],
  super_admin: [
    'Qui est en attente ?',
    'Combien de notes sont saisies ?',
    'Ouvre le suivi des notes'
  ]
};

const DEFAULT_CHIPS = ['Que pouvez-vous faire ?', 'Rappelle-moi mon PAI', 'Ouvre ma fiche synthèse'];

const VIEW_ALIASES = {
  cahierclasse: 'notes',
  cahierdenotes: 'notes',
  saisiepareleve: 'notes',
  fichesynthese: 'synthese',
  bilanetsynthese: 'fiche-synthese',
  registredappel: 'registre',
  propositiondefindannee: 'proposition',
  syntheseceb: 'ceb-synthese',
  synoptiqueclasse: 'class-synthese',
  synoptiquecole: 'school-synthese',
  examensblancs: 'examens-blancs',
  mutuelleceb: 'mutuelle'
};

const AGENT_ACTIONS = new Set([
  'navigate',
  'update_grade',
  'start_vertical_dictation',
  'mark_attendance',
  'update_student_status',
  'manage_subject',
  'update_synthese_notes',
  'mutuelle_record',
  'admin_user_access'
]);

const SYSTEM_PROMPT = [
  "Tu es l'agent d'App Bagré, l'application de gestion scolaire de la CEB de Bagré (Burkina Faso).",
  "Tu réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, sans balise Markdown :",
  '{"reply":"Réponse claire et naturelle en français","action":null}',
  'ou {"reply":"...","action":{"type":"...","payload":{...}}}',
  "RÈGLE ABSOLUE : pour toute question factuelle (nom, qui, quel, combien, moyenne, rang, liste, PAI, examens blancs, absences, mutuelle, statistiques), réponds directement dans \"reply\" en une ou deux phrases courtes et mets \"action\": null. Ne change jamais de page pour ce type de question.",
  'Exemple : « Quel est le nom du 8e élève ? » → {"reply":"Le 8e élève de votre liste est [nom réel].","action":null}.',
  'Exemple : « Combien de garçons ont eu la moyenne ? » → {"reply":"[nombre] garçons ont eu la moyenne.","action":null}.',
  'Exemple : « Rappelle-moi mon PAI » → {"reply":"[résumé du PAI présent dans le contexte]","action":null}.',
  'Pour une demande explicite d’ouverture (ouvre, affiche, montre, présente-moi, bulletin de…), utilise {"type":"navigate","payload":{"target":"clé de vue","studentId":"id optionnel"}}.',
  "Choisis `target` parmi les clés de `available_views` fournies dans le contexte. N'invente jamais de clé.",
  "Pour une modification, renvoie une action avec un payload complet. L'interface affichera toujours ✅ Confirmer / ❌ Annuler avant d'écrire.",
  'Actions disponibles et payloads :',
  '- navigate : {"target":"vue","studentId":"id optionnel"}',
  '- update_grade : {"studentId":"id","subjectId":"id","value":15,"trimestre":1}',
  '- start_vertical_dictation : {"subjectId":"id","start":1}',
  '- mark_attendance : {"studentId":"id","absent":true,"period":"MS","date":"AAAA-MM-JJ"} ou {"all":true,"absent":false}',
  '- update_student_status : {"studentId":"id","status":"actif|abandon|redouble|passe|exclu"}',
  '- manage_subject : {"operation":"add|remove","name":"Matière","max":10}',
  '- update_synthese_notes : {"field":"difficultes|suggestions","value":"texte","trimestre":1}',
  '- mutuelle_record : {"kind":"cotisation|don|mariage|bapteme|deces","member":"Nom","amount":3000}',
  '- admin_user_access : {"operation":"grant|block","profileId":"id"}',
  "Utilise exclusivement les identifiants, noms et valeurs présents dans le contexte JSON. N'invente aucune donnée.",
  "Ne demande jamais de mot de passe, de code bancaire ni de donnée personnelle absente du contexte."
].join('\n');

// Conversation conservée tant que le même utilisateur reste connecté.
let persistedConversation = { owner: '', messages: [] };

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function normalizeKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function todayFR() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function parseNumber(value) {
  if (value == null || value === '') return null;
  const num = Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(num) ? num : null;
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function formatRate(value) {
  const num = parseNumber(value);
  if (num == null) return String(value == null ? '—' : value);
  return Number.isInteger(num) ? String(num) : String(round2(num));
}

function formatFCFA(value) {
  const num = Number(value) || 0;
  return `${Math.round(num).toLocaleString('fr-FR')} FCFA`;
}

function wait(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

function extractJsonObject(text) {
  const raw = String(text || '').trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  if (!raw) return null;
  try {
    const direct = JSON.parse(raw);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;
  } catch (error) { /* extraction */ }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (error) { /* JSON invalide */ }
  }
  return null;
}

async function fetchRows(supabase, attempts) {
  if (!supabase) return [];
  for (const attempt of attempts) {
    try {
      let query = supabase.from(attempt.table).select(attempt.columns);
      if (attempt.eq) {
        Object.entries(attempt.eq).forEach(([column, value]) => {
          if (value !== '' && value != null) query = query.eq(column, value);
        });
      }
      if (attempt.in) {
        Object.entries(attempt.in).forEach(([column, values]) => {
          if (Array.isArray(values) && values.length) query = query.in(column, values);
        });
      }
      if (attempt.order) query = query.order(attempt.order, { ascending: attempt.ascending === true });
      if (attempt.limit) query = query.limit(attempt.limit);
      const { data, error } = await query;
      if (!error) return Array.isArray(data) ? data : [];
    } catch (error) { /* tentative suivante */ }
  }
  return [];
}

function teacherAvatarSvg() {
  return `<svg class="bagre-assistant-avatar" viewBox="0 0 64 64" role="img" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <circle cx="32" cy="32" r="31" fill="#fef3c7"/>
    <path d="M12 62c0-12 8-19 20-19s20 7 20 19z" fill="#047857"/>
    <path d="M25 44l7 9 7-9" fill="none" stroke="#facc15" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 52v10" stroke="#facc15" stroke-width="2" stroke-linecap="round"/>
    <rect x="28.5" y="36" width="7" height="8" rx="3" fill="#8d5524"/>
    <circle cx="32" cy="27" r="13" fill="#8d5524"/>
    <circle cx="19" cy="28" r="2.6" fill="#8d5524"/>
    <circle cx="45" cy="28" r="2.6" fill="#8d5524"/>
    <path d="M19 27c0-11 6-16 13-16s13 5 13 16c-2-6-7-9-13-9s-11 3-13 9z" fill="#1f2937"/>
    <circle cx="26.5" cy="27" r="1.7" fill="#0f172a"/>
    <circle cx="37.5" cy="27" r="1.7" fill="#0f172a"/>
    <path d="M23 22.5c2-1.2 4.5-1.2 6.5-.4M34.5 22.1c2-.8 4.5-.8 6.5.4" stroke="#1f2937" stroke-width="1.6" stroke-linecap="round" fill="none"/>
    <path d="M26.5 32.5c1.8 2.4 3.6 3.4 5.5 3.4s3.7-1 5.5-3.4" stroke="#3b1d0e" stroke-width="2" stroke-linecap="round" fill="none"/>
    <rect x="10" y="45" width="13" height="16" rx="2" fill="#facc15" stroke="#b45309" stroke-width="1.5"/>
    <path d="M13.5 50h6M13.5 54h6M13.5 58h4" stroke="#78350f" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="22.5" cy="48" r="3" fill="#8d5524"/>
    <g class="teacher-wave">
      <path d="M49 44l4-7" stroke="#8d5524" stroke-width="4" stroke-linecap="round"/>
      <circle cx="54" cy="35" r="4" fill="#8d5524"/>
      <path d="M52 35v-3M54.5 34.5v-3.5M57 35.5v-2.5" stroke="#8d5524" stroke-width="2.4" stroke-linecap="round"/>
    </g>
  </svg>`;
}

function cleanForSpeech(text) {
  let value = String(text || '');
  value = value.replace(/\*\*|__|`|^#{1,6}\s*/gm, ' ');
  value = value.replace(/^\s*[•\-*]\s*/gm, ' ');
  value = value.replace(/[•·●▪▫–—―\-|_#*~\[\]{}<>]/g, ' ');
  value = value.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{25FF}\u{FE0F}\u{200D}\u{20E3}]/gu, ' ');
  value = value.replace(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/g, '$1 sur $2');
  value = value.replace(/%/g, ' pour cent ');
  value = value.replace(/[^\p{L}\p{N}\s'’,.]/gu, ' ');
  return value.replace(/\s+/g, ' ').trim();
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${ROOT_ID} .bagre-assistant-fab {
      position: fixed; right: 12px; bottom: 12px; z-index: 900;
      height: 44px; padding: 0 14px 0 7px; border-radius: 999px;
      border: 1px solid #0f3d23; background: #0f3d23; color: #fff;
      font: 800 13px/1 Arial, Helvetica, sans-serif;
      box-shadow: 0 6px 18px rgba(15,23,42,.22);
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
      white-space: nowrap; max-width: calc(100vw - 24px);
    }
    #${ROOT_ID} .bagre-assistant-fab:active { transform: scale(.97); }
    #${ROOT_ID} .bagre-assistant-avatar {
      width: 28px; height: 28px; border-radius: 50%; flex: 0 0 auto; display: block;
      box-shadow: 0 0 0 1px rgba(250,204,21,.55);
    }
    #${ROOT_ID} .bagre-assistant-head .bagre-assistant-avatar { width: 26px; height: 26px; }
    #${ROOT_ID} .bagre-assistant-title { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
    #${ROOT_ID}.is-speaking .bagre-assistant-avatar { animation: bagreTeacherPulse .9s ease-in-out infinite; }
    #${ROOT_ID}.is-speaking .teacher-wave {
      animation: bagreTeacherWave .55s ease-in-out infinite alternate;
      transform-box: fill-box; transform-origin: 20% 85%;
    }
    @keyframes bagreTeacherPulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.07); } }
    @keyframes bagreTeacherWave { from { transform: rotate(-9deg); } to { transform: rotate(16deg); } }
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
    #${ROOT_ID} .bagre-assistant-clear, #${ROOT_ID} .bagre-assistant-close {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 8px; font-weight: 700; font-size: 12px; cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-close { width: 28px; padding: 0; font-weight: 800; }
    #${ROOT_ID} .bagre-assistant-voice {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 8px; font-weight: 700; font-size: 12px; cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-voice.is-on { background: #facc15; color: #0f3d23; }
    #${ROOT_ID} .bagre-assistant-voice-pick {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 7px; font-size: 13px; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-messages {
      flex: 1 1 auto; overflow-y: auto; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 8px; background: #f8fafc; min-height: 140px;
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
      padding: 6px 10px; font-size: 12px; font-weight: 700; color: #0f172a; cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-form {
      display: flex; flex-direction: row; align-items: center; gap: 8px;
      padding: 8px 10px; border-top: 1px solid #e2e8f0; background: #fff;
    }
    #${ROOT_ID} .bagre-assistant-form input {
      flex: 1; min-width: 0; padding: 10px 14px; border: 1px solid #cbd5e1;
      border-radius: 22px; font: 14px Arial, sans-serif; outline: none;
    }
    #${ROOT_ID} .bagre-assistant-form input:focus { border-color: #25D366; box-shadow: 0 0 0 2px rgba(37,211,102,.18); }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn {
      width: 42px; height: 42px; min-width: 42px; padding: 0; border-radius: 50%; border: 0;
      background: #25D366; color: #fff; display: inline-flex; align-items: center; justify-content: center;
      cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none;
      transition: background .15s ease, transform .1s ease;
    }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn:active { transform: scale(.95); }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn .wa-icon {
      width: 22px; height: 22px; display: none; fill: #fff; pointer-events: none;
    }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-empty .wa-icon-mic { display: block; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn:not(.is-empty) .wa-icon-send { display: block; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-listening { background: #ef4444; animation: bagreMicPulse 1s infinite; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-listening .wa-icon-mic { display: block; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-listening .wa-icon-send { display: none; }
    #${ROOT_ID} .bagre-assistant-form button:disabled,
    #${ROOT_ID} .bagre-assistant-chips button:disabled { opacity: .55; cursor: wait; }
    @keyframes bagreMicPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,.45); } 50% { box-shadow: 0 0 0 6px rgba(239,68,68,0); } }
    #${ROOT_ID} .bagre-assistant-speak {
      float: right; margin-left: 8px; border: 0; background: transparent; color: #0f3d23;
      cursor: pointer; font-size: 13px; line-height: 1; padding: 2px; opacity: .75;
    }
    #${ROOT_ID} .bagre-assistant-speak:hover { opacity: 1; }
    @media (max-width: 480px) {
      #${ROOT_ID} .bagre-assistant-fab { right: 8px; bottom: 8px; height: 40px; padding: 0 11px 0 6px; font-size: 12px; }
      #${ROOT_ID} .bagre-assistant-panel { right: 8px; bottom: 54px; width: calc(100vw - 16px); max-height: min(72vh, 560px); }
      .role-main { padding-bottom: 56px !important; }
    }
  `;
  document.head.appendChild(style);
}

export function mountAssistantChat({ appRoot, showToast, state, supabase } = {}) {
  if (!appRoot || typeof document === 'undefined') return;
  const previous = document.getElementById(ROOT_ID);
  if (previous) previous.remove();
  injectStyles();

  function getRoleKey() {
    const profileRole = String((state && state.profile && state.profile.role) || '').toLowerCase();
    const viewName = String((state && state.view) || '').toLowerCase();
    const authRole = String((state && (state.authenticatedAppRole || state.authenticatedRole)) || '').toLowerCase();
    if (state && state.view === 'titulaire' && profileRole === 'directeur') return 'titulaire';
    if (viewName === 'admin-principal' || profileRole === 'super_admin' || authRole === 'super_admin') return 'super_admin';
    if (profileRole) return profileRole;
    return authRole;
  }

  const role = getRoleKey();
  const chips = ROLE_CHIPS[role] || DEFAULT_CHIPS;
  const ownerKey = `${(state && state.user && state.user.id) || 'anon'}:${role}`;

  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.innerHTML = `
    <button type="button" class="bagre-assistant-fab" aria-label="Ouvrir Discuter avec moi" aria-expanded="false">${teacherAvatarSvg()}<span>Discuter avec moi</span></button>
    <section class="bagre-assistant-panel" role="dialog" aria-label="Discuter avec moi" hidden>
      <div class="bagre-assistant-head">
        <span class="bagre-assistant-title">${teacherAvatarSvg()}<span>Discuter avec moi</span></span>
        <div class="bagre-assistant-head-actions">
          <button type="button" class="bagre-assistant-voice" aria-pressed="false" title="Lire les réponses à voix haute">🔇 Voix</button>
          <button type="button" class="bagre-assistant-voice-pick" aria-label="Changer la voix française" title="Changer la voix française">🗣️</button>
          <button type="button" class="bagre-assistant-clear" aria-label="Effacer la conversation">🗑️ Effacer</button>
          <button type="button" class="bagre-assistant-close" aria-label="Fermer">✕</button>
        </div>
      </div>
      <div class="bagre-assistant-messages" aria-live="polite"></div>
      <div class="bagre-assistant-chips" role="group" aria-label="Suggestions">
        ${chips.map(chip => `<button type="button" data-chip="${escapeHtml(chip)}">${escapeHtml(chip)}</button>`).join('')}
      </div>
      <form class="bagre-assistant-form">
        <input type="text" placeholder="Écrivez votre question…" aria-label="Votre question" autocomplete="off">
        <button type="button" class="bagre-assistant-mainbtn is-empty" aria-label="Maintenir pour parler" aria-pressed="false" title="Maintenir pour parler">
          <svg class="wa-icon wa-icon-mic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>
          <svg class="wa-icon wa-icon-send" viewBox="0 0 24 24" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
      </form>
    </section>
  `;
  appRoot.appendChild(root);

  const fab = root.querySelector('.bagre-assistant-fab');
  const panel = root.querySelector('.bagre-assistant-panel');
  const messagesEl = root.querySelector('.bagre-assistant-messages');
  const form = root.querySelector('.bagre-assistant-form');
  const input = form.querySelector('input');
  const micBtn = root.querySelector('.bagre-assistant-mainbtn');
  const closeBtn = root.querySelector('.bagre-assistant-close');
  const clearBtn = root.querySelector('.bagre-assistant-clear');
  const voiceBtn = root.querySelector('.bagre-assistant-voice');
  const voicePickBtn = root.querySelector('.bagre-assistant-voice-pick');

  let messages = [];
  let actionRegistry = new Map();
  let msgSeq = 0;
  let actSeq = 0;
  let busy = false;
  let voiceOutputEnabled = false;
  let selectedVoiceURI = '';
  let cachedFrenchVoices = [];
  let speechToken = 0;
  let recognition = null;
  let listening = false;
  let finalTranscript = '';
  let holdActive = false;
  let suppressMicClick = false;
  let silenceTimer = null;

  try { voiceOutputEnabled = localStorage.getItem('educ_ceb_assistant_voice') === '1'; } catch (error) { /* ignore */ }
  try { selectedVoiceURI = localStorage.getItem('educ_ceb_assistant_voice_uri') || ''; } catch (error) { /* ignore */ }
  if (persistedConversation.owner === ownerKey) {
    messages = (persistedConversation.messages || []).map(item => ({
      id: ++msgSeq,
      role: item.role === 'user' ? 'user' : 'assistant',
      text: item.text || '',
      actions: []
    }));
  }

  const SpeechCtor = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
    : null;

  /* ------------------------------- UI --------------------------------- */

  function persistConversation() {
    persistedConversation = {
      owner: ownerKey,
      messages: messages.slice(-40).map(item => ({ role: item.role, text: item.text }))
    };
  }

  function renderMessages() {
    messagesEl.innerHTML = messages.map(message => {
      const actions = (message.actions || []).length
        ? `<div class="bagre-assistant-actions">${message.actions.map(action => `<button type="button" data-chat-action-id="${escapeHtml(action.id)}" class="${escapeHtml(action.style || '')}">${escapeHtml(action.label)}</button>`).join('')}</div>`
        : '';
      const body = escapeHtml(message.text).replace(/\n/g, '<br>');
      const speak = message.role === 'assistant'
        ? `<button type="button" class="bagre-assistant-speak" data-speak-id="${message.id}" aria-label="Écouter ce message" title="Écouter ce message">🔊</button>`
        : '';
      return `<div class="bagre-assistant-msg ${message.role === 'user' ? 'is-user' : 'is-bot'}">${speak}${body}${actions}</div>`;
    }).join('');
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addMessage(role, text, actions = [], options = {}) {
    messages.push({ id: ++msgSeq, role, text: String(text == null ? '' : text), actions });
    persistConversation();
    renderMessages();
    if (role === 'assistant' && voiceOutputEnabled && !options.silent) speakText(messages[messages.length - 1].text);
  }

  function makeAction(label, style, handler) {
    const id = `ast-action-${++actSeq}`;
    actionRegistry.set(id, handler);
    return { id, label, style };
  }

  function setBusy(value) {
    busy = !!value;
    if (input) input.disabled = busy;
    if (micBtn) micBtn.disabled = busy;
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
    stopSpeakingAnimation();
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    stopSilenceTimer();
    if (listening && recognition) { try { recognition.abort(); } catch (error) { /* ignore */ } }
    listening = false;
    holdActive = false;
    messages = [];
    actionRegistry = new Map();
    persistedConversation = { owner: ownerKey, messages: [] };
    addWelcome();
    try { input.focus(); } catch (error) { /* ignore */ }
  }

  function addWelcome() {
    addMessage('assistant', WELCOME_TEXT, [], { silent: true });
  }

  /* --------------------------- Voix naturelle ------------------------- */

  function getUserGender() {
    const candidates = [
      state && state.realProfile,
      state && state.profile,
      state && state.user && state.user.user_metadata
    ];
    for (const profile of candidates) {
      if (!profile) continue;
      const raw = String(profile.sexe || profile.gender || '')
        .trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
      if (raw === 'M' || raw.startsWith('MASCULIN') || raw === 'HOMME' || raw === 'MALE' || raw === 'H') return 'M';
      if (raw === 'F' || raw.startsWith('FEMININ') || raw === 'FEMME' || raw === 'FEMALE' || raw === 'FILLE') return 'F';
    }
    return '';
  }

  function refreshFrenchVoices() {
    if (typeof window === 'undefined' || !window.speechSynthesis
      || typeof window.speechSynthesis.getVoices !== 'function') return cachedFrenchVoices;
    try {
      const all = window.speechSynthesis.getVoices() || [];
      cachedFrenchVoices = all.filter(voice => /^fr(?:[-_]|$)/i.test(voice.lang || ''));
    } catch (error) { /* liste indisponible */ }
    return cachedFrenchVoices;
  }

  function getFrenchVoices() {
    if (!cachedFrenchVoices.length) refreshFrenchVoices();
    return cachedFrenchVoices;
  }

  const ROBOTIC_VOICE_RE = /espeak|pico|sapi|robot|default/i;
  const NATURAL_VOICES = {
    M: [/microsoft henri/i, /\bhenri\b/i, /\bthomas\b/i, /\bpaul\b/i, /google.*fran[cç]ais/i, /google.*french/i, /fr[-_]FR/i],
    F: [/microsoft denise/i, /\bdenise\b/i, /am[eé]lie/i, /\bjulie\b/i, /google.*fran[cç]ais/i, /google.*french/i, /fr[-_]FR/i],
    ANY: [/microsoft denise/i, /microsoft henri/i, /am[eé]lie/i, /\bthomas\b/i, /\bpaul\b/i, /\bjulie\b/i, /\bdenise\b/i, /google.*fran[cç]ais/i, /google.*french/i, /fr[-_]FR/i]
  };

  function pickFrenchVoice(gender) {
    const voices = getFrenchVoices();
    if (!voices.length) return null;
    if (selectedVoiceURI) {
      const manual = voices.find(voice => voice.voiceURI === selectedVoiceURI || voice.name === selectedVoiceURI);
      if (manual) return manual;
    }
    const label = voice => `${voice.name || ''} ${voice.voiceURI || ''}`;
    const natural = voices.filter(voice => !ROBOTIC_VOICE_RE.test(label(voice)));
    const pool = natural.length ? natural : voices;
    for (const pattern of (NATURAL_VOICES[gender] || NATURAL_VOICES.ANY)) {
      const found = pool.find(voice => pattern.test(label(voice)));
      if (found) return found;
    }
    return pool.find(voice => /^fr[-_]FR$/i.test(voice.lang || '')) || pool[0] || null;
  }

  function updateVoicePickButton() {
    if (!voicePickBtn) return;
    const voices = getFrenchVoices();
    const active = selectedVoiceURI
      ? voices.find(voice => voice.voiceURI === selectedVoiceURI || voice.name === selectedVoiceURI)
      : null;
    const gender = getUserGender();
    if (active) voicePickBtn.title = `Voix actuelle : ${active.name} — cliquer pour changer`;
    else voicePickBtn.title = `Voix automatique (${gender === 'M' ? 'masculine' : gender === 'F' ? 'féminine' : 'selon votre profil'}) — cliquer pour changer`;
  }

  function cycleVoice() {
    const voices = getFrenchVoices();
    if (!voices.length) {
      addMessage('assistant', '⚠️ Aucune voix française n’est disponible dans ce navigateur.');
      return;
    }
    const choices = [''].concat(voices.map(voice => voice.voiceURI || voice.name));
    const index = choices.indexOf(selectedVoiceURI);
    selectedVoiceURI = choices[(index + 1) % choices.length] || '';
    try { localStorage.setItem('educ_ceb_assistant_voice_uri', selectedVoiceURI); } catch (error) { /* ignore */ }
    updateVoicePickButton();
    speakText(selectedVoiceURI ? 'Voix changée.' : 'Voix automatique rétablie.');
  }

  function stopSpeakingAnimation() {
    speechToken += 1;
    root.classList.remove('is-speaking');
  }

  function speakText(text) {
    if (typeof window === 'undefined' || !window.speechSynthesis
      || typeof window.SpeechSynthesisUtterance === 'undefined') return;
    const clean = cleanForSpeech(text);
    if (!clean) return;
    refreshFrenchVoices();
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(clean);
      const gender = getUserGender();
      utterance.lang = 'fr-FR';
      utterance.rate = 1;
      utterance.pitch = gender === 'M' ? 0.95 : gender === 'F' ? 1.05 : 1;
      const voice = pickFrenchVoice(gender);
      if (voice) utterance.voice = voice;
      const token = ++speechToken;
      const finish = () => {
        if (token !== speechToken) return;
        root.classList.remove('is-speaking');
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      root.classList.add('is-speaking');
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      root.classList.remove('is-speaking');
    }
  }

  function updateVoiceButton() {
    if (!voiceBtn) return;
    voiceBtn.textContent = voiceOutputEnabled ? '🔊 Voix' : '🔇 Voix';
    voiceBtn.classList.toggle('is-on', voiceOutputEnabled);
    voiceBtn.setAttribute('aria-pressed', voiceOutputEnabled ? 'true' : 'false');
  }

  function setVoiceEnabled(enabled) {
    voiceOutputEnabled = !!enabled;
    try { localStorage.setItem('educ_ceb_assistant_voice', voiceOutputEnabled ? '1' : '0'); } catch (error) { /* ignore */ }
    updateVoiceButton();
    if (!voiceOutputEnabled) {
      stopSpeakingAnimation();
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    }
  }

  function handleVoicesChanged() {
    refreshFrenchVoices();
    updateVoicePickButton();
  }

  /* ------------------- Instantané autorisé pour l'IA ------------------- */

  function collectViews() {
    const nodes = Array.from(document.querySelectorAll('.role-nav .nav-item, .role-nav [data-view]'));
    const seen = new Set();
    const views = [];
    nodes.forEach(node => {
      const key = String(node.dataset.view || '').trim();
      const label = String(node.textContent || '').trim().replace(/^[^\p{L}\p{N}]+/u, '');
      if (!key || seen.has(key)) return;
      seen.add(key);
      views.push({ key, label: label || key });
    });
    return views;
  }

  function currentTerm() {
    const fromState = Number(state && (state.trimestre || state.activeTrimester || state.term));
    if (fromState >= 1 && fromState <= 3) return fromState;
    const month = new Date().getMonth();
    if (month >= 8) return 1;
    if (month <= 2) return 2;
    return 3;
  }

  function rankLabel(rank, gender) {
    if (!rank) return '—';
    if (rank === 1) return gender === 'F' ? '1ère' : '1er';
    return `${rank}e`;
  }

  async function buildLiveContext() {
    const profile = (state && (state.realProfile || state.profile)) || {};
    const schoolId = profile.school_id || profile.ecole_id || '';
    const schoolName = profile.ecole_nom || profile.school_name || profile.schoolName || profile.structure || '';
    const schoolYear = String((state && state.activeSchoolYear) || '');
    const term = currentTerm();
    const classIds = [];
    const directClassId = profile.class_id || profile.classe_id || '';
    if (directClassId) classIds.push(String(directClassId));

    const classRows = await fetchRows(supabase, [
      { table: 'classes', columns: 'id,name,level,niveau,school_id,ecole_id,year', in: { school_id: schoolId ? [schoolId] : [] } },
      { table: 'classes', columns: 'id,name,level,niveau,school_id,ecole_id,year', in: { ecole_id: schoolId ? [schoolId] : [] } },
      { table: 'classes', columns: 'id,name,level,niveau,school_id,ecole_id,year' }
    ]);
    const filteredClasses = schoolYear
      ? classRows.filter(row => !row.year || String(row.year) === schoolYear)
      : classRows;
    filteredClasses.slice(0, 40).forEach(row => {
      const id = String(row.id);
      if (!classIds.includes(id)) classIds.push(id);
    });
    const primaryClass = filteredClasses.find(row => String(row.id) === String(directClassId)) || filteredClasses[0] || null;

    const activeCtx = typeof window !== 'undefined' ? window.__bagreAssistantContext : null;
    let snap = null;
    if (activeCtx && typeof activeCtx.getSnapshot === 'function') {
      try { snap = await activeCtx.getSnapshot(); } catch (error) { snap = null; }
    }
    const useSnap = !!(snap && snap.ready && (snap.students || []).length);

    const subjectRows = useSnap && (snap.subjects || []).length
      ? snap.subjects.map(subject => ({
        id: String(subject.id),
        name: subject.name,
        max: Number(subject.max) || Number(subject.bareme) || 10
      }))
      : (await fetchRows(supabase, [
        { table: 'matieres', columns: 'id,class_id,nom,name,bareme,max,coef', in: { class_id: classIds } },
        { table: 'matieres', columns: 'id,class_id,nom,name,bareme,max,coef' }
      ])).map(subject => ({
        id: String(subject.id),
        name: subject.name || subject.nom || '',
        max: Number(subject.max || subject.bareme) || 10,
        classId: String(subject.class_id || '')
      }));

    let rawStudents = [];
    if (useSnap) {
      rawStudents = snap.students.map(student => ({
        id: String(student.id),
        name: student.name || '',
        gender: String(student.gender || '').toUpperCase(),
        status: student.status || 'Actif',
        classId: String(snap.classId || directClassId)
      }));
    } else {
      const rows = await fetchRows(supabase, [
        { table: 'students', columns: 'id,class_id,classe_id,full_name,nom,prenom,sexe,gender,status,statut', in: { class_id: classIds } },
        { table: 'students', columns: 'id,class_id,classe_id,full_name,nom,prenom,sexe,gender,status,statut', in: { classe_id: classIds } }
      ]);
      rawStudents = rows.map(row => ({
        id: String(row.id),
        name: row.full_name || studentFullName(row) || '',
        gender: String(row.gender || row.sexe || '').toUpperCase(),
        status: String(row.status || row.statut || 'Actif'),
        classId: String(row.class_id || row.classe_id || '')
      }));
      try { rawStudents = sortStudents(rawStudents); } catch (error) { /* ordre conservé */ }
    }
    rawStudents = rawStudents.slice(0, 300);

    const notesRows = useSnap && (snap.notes || []).length
      ? snap.notes.map(note => ({
        studentId: String(note.studentId),
        subjectId: String(note.subjectId),
        value: note.value,
        term: note.term
      }))
      : (await fetchRows(supabase, [
        { table: 'notes', columns: 'eleve_id,student_id,matiere_id,note,trimestre,classe_id', in: { classe_id: classIds } },
        { table: 'notes', columns: 'eleve_id,student_id,matiere_id,note,trimestre,classe_id', in: { class_id: classIds } }
      ])).map(row => ({
        studentId: String(row.eleve_id || row.student_id || ''),
        subjectId: String(row.matiere_id || ''),
        value: row.note,
        term: row.trimestre
      }));
    const termNotes = notesRows.filter(note => Number(note.term) === term || note.term == null);

    // Décisions de fin d'année (propositions), lecture seule.
    const decisionsByStudent = {};
    const decisionClassIds = classIds.slice(0, 5);
    for (const classId of decisionClassIds) {
      try {
        const decisions = await loadCouncilDecisions(supabase, classId, schoolYear);
        Object.entries(decisions || {}).forEach(([studentId, value]) => {
          const text = typeof value === 'string'
            ? value
            : (value && (value.decision || value.proposition || value.label)) || '';
          if (text) decisionsByStudent[String(studentId)] = String(text);
        });
      } catch (error) { /* décisions facultatives */ }
    }

    // Examens blancs et nombre d'épreuves complétées par élève.
    const examRows = await fetchRows(supabase, [
      { table: 'exam_blancs', columns: 'id,class_id,school_id,numero,number,exam_number,created_at', order: 'created_at', limit: 30 },
      { table: 'exam_blancs', columns: '*', order: 'created_at', limit: 30 }
    ]);
    const examIds = examRows.map(row => String(row.id));
    const examNotes = await fetchRows(supabase, [
      { table: 'notes_examens_blancs', columns: 'exam_blanc_id,eleve_id,note', in: { exam_blanc_id: examIds } },
      { table: 'notes_examens_blancs', columns: '*', in: { exam_blanc_id: examIds } }
    ]);
    const examSets = new Map();
    examNotes.forEach(row => {
      if (parseNumber(row.note) == null) return;
      const studentId = String(row.eleve_id || row.student_id || '');
      if (!studentId) return;
      if (!examSets.has(studentId)) examSets.set(studentId, new Set());
      examSets.get(studentId).add(String(row.exam_blanc_id));
    });

    // Absences du jour.
    const presenceRows = await fetchRows(supabase, [
      { table: 'presences', columns: 'eleve_id,demi_journee,statut,classe_id', eq: { date_jour: todayISO() }, in: { classe_id: classIds } }
    ]);
    const absences = presenceRows
      .filter(row => String(row.statut) === 'A')
      .map(row => ({ studentId: String(row.eleve_id || ''), period: row.demi_journee || 'M' }));

    // PAI de la classe principale au trimestre actif.
    const paiRows = await fetchRows(supabase, [
      { table: 'pai', columns: '*', eq: { classe_id: directClassId || (primaryClass && primaryClass.id), trimestre: term } }
    ]);
    const pai = paiRows[0] || (snap && snap.pai) || null;

    // Moyennes, rangs et pass rates.
    const students = rawStudents.map((student, index) => {
      let obtained = 0;
      let scale = 0;
      let count = 0;
      subjectRows.forEach(subject => {
        const note = termNotes.find(item => item.studentId === student.id && item.subjectId === subject.id);
        const value = note ? parseNumber(note.value) : null;
        if (value == null || !subject.max) return;
        obtained += value;
        scale += subject.max;
        count += 1;
      });
      const average = scale ? round2((obtained / scale) * 20) : null;
      return {
        id: student.id,
        position: index + 1,
        name: student.name,
        gender: student.gender,
        status: student.status,
        moyenne: average == null ? null : `${formatRate(average)}/20`,
        notes_count: count,
        examens_blancs_completes: examSets.has(student.id) ? examSets.get(student.id).size : 0,
        proposition: decisionsByStudent[student.id] || ''
      };
    });

    const ranked = students.filter(student => student.moyenne != null)
      .slice().sort((a, b) => parseNumber(b.moyenne) - parseNumber(a.moyenne));
    let previousValue = null;
    let previousRank = 0;
    ranked.forEach((student, index) => {
      const value = parseNumber(student.moyenne);
      const rank = previousValue != null && Math.abs(previousValue - value) < 0.005 ? previousRank : index + 1;
      student.rang = rankLabel(rank, student.gender);
      previousValue = value;
      previousRank = rank;
    });
    students.forEach(student => { if (!student.rang) student.rang = '—'; });

    const matieres = subjectRows.map(subject => {
      const values = termNotes
        .filter(note => note.subjectId === subject.id)
        .map(note => parseNumber(note.value))
        .filter(value => value != null);
      const passed = values.filter(value => value >= subject.max / 2).length;
      return {
        id: subject.id,
        name: subject.name,
        bareme: subject.max,
        notes_count: values.length,
        taux_reussite: values.length ? `${Math.round((passed / values.length) * 1000) / 10} % (${passed}/${values.length})` : '—'
      };
    });

    // Mutuelle : agrégats autorisés, détails réservés au bureau.
    const cotisations = await fetchRows(supabase, [
      { table: 'mutuelle_cotisations', columns: '*', limit: 500 }
    ]);
    const operations = await fetchRows(supabase, [
      { table: 'mutuelle_operations', columns: '*', limit: 500 }
    ]);
    const inScope = row => !schoolId || String(row.school_id || '') === String(schoolId);
    const cotScope = cotisations.filter(inScope);
    const opScope = operations.filter(inScope);
    const sumAmount = rows => rows.reduce((total, row) => total + (Number(row.montant) || 0), 0);
    const cotTotal = sumAmount(cotScope);
    const donsTotal = sumAmount(opScope.filter(row => String(row.categorie || '').toLowerCase() === 'don'));
    const depTotal = sumAmount(opScope.filter(row => String(row.type_operation || '').toLowerCase() === 'depense'));
    const bureau = /president|tresor|bureau/i.test(String(profile.role_mutuelle || ''));
    const mutuelle = {
      annee_scolaire: schoolYear,
      role_mutuelle: profile.role_mutuelle || '',
      total_cotisations: formatFCFA(cotTotal),
      total_dons: formatFCFA(donsTotal),
      total_depenses: formatFCFA(depTotal),
      solde: formatFCFA(cotTotal + donsTotal - depTotal),
      cotisants: new Set(cotScope.map(row => String(row.profile_id || ''))).size,
      evenements: opScope
        .filter(row => /mariage|bapteme|deces/i.test(String(row.categorie || '')))
        .slice(0, 30)
        .map(row => ({ categorie: row.categorie, member: row.member_name, montant: row.montant, date: row.date_operation }))
    };
    if (bureau) mutuelle.membres = cotScope.slice(0, 100).map(row => ({ id: row.profile_id, name: row.agent_name, montant: row.montant }));

    // Statistiques Administration.
    let admin = null;
    if (role === 'super_admin') {
      const adminProfiles = await fetchRows(supabase, [
        { table: 'profiles', columns: 'id,full_name,nom,prenom,role,est_actif,is_active,statut', limit: 1000 }
      ]);
      const schools = await fetchRows(supabase, [{ table: 'schools', columns: 'id,name', limit: 300 }]);
      admin = {
        comptes_total: adminProfiles.length,
        comptes_actifs: adminProfiles.filter(row => row.est_actif === true).length,
        comptes_en_attente: adminProfiles.filter(row => row.est_actif !== true).length,
        classes: filteredClasses.length,
        ecoles: schools.length,
        notes_saisies: termNotes.length
      };
    }

    const listeNumerotee = students.map(student => [
      `${student.position}.`,
      student.name || '—',
      `(${student.gender || 'sexe inconnu'}`,
      student.status || 'Actif',
      `moyenne ${student.moyenne || 'non calculée'}`,
      `rang ${student.rang}`,
      `proposition ${student.proposition || 'non renseignée'})`
    ].join(' '));

    return {
      role,
      role_label: ROLE_LABELS[role] || 'Utilisateur',
      ecole_nom: schoolName,
      classe: useSnap ? (snap.className || '') : (primaryClass && (primaryClass.name || primaryClass.level || primaryClass.niveau)) || (profile.classe_nom || profile.classe_tenue || ''),
      trimestre: term,
      date_du_jour: todayFR(),
      available_views: collectViews(),
      students,
      liste_numerotee: listeNumerotee,
      matieres,
      notes: termNotes.slice(0, 600),
      absences,
      pai,
      examens_blancs: {
        total: examRows.length,
        examens: examRows.slice(0, 30).map(row => ({
          id: String(row.id),
          class_id: row.class_id || null,
          numero: row.numero != null ? row.numero : (row.number != null ? row.number : row.exam_number || null)
        })),
        notes_par_eleve: Object.fromEntries(Array.from(examSets, ([id, set]) => [id, set.size]))
      },
      mutuelle,
      admin
    };
  }

  /* ---------------------------- Appel IA ------------------------------ */

  function sendToAgent(text) {
    return fetch(POLLINATIONS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai',
        referrer: 'app-bagre',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: String(text || '') }
        ]
      })
    });
  }

  async function askAgent(text) {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online) return null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), AI_TIMEOUT_MS) : null;
    try {
      const context = await buildLiveContext();
      const systemPrompt = `${SYSTEM_PROMPT}\n\nContexte autorisé (JSON) :\n${JSON.stringify(context)}\n\n`
        + `Liste numérotée de la classe active :\n${(context.liste_numerotee || []).join('\n') || 'Aucun élève.'}`;
      const response = await fetch(POLLINATIONS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          model: 'openai',
          referrer: 'app-bagre',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: String(text || '') }
          ]
        })
      });
      if (!response.ok) return null;
      const body = String(await response.text() || '').trim();
      if (!body) return null;
      const parsed = extractJsonObject(body);
      return parsed && typeof parsed.reply === 'string' ? parsed : null;
    } catch (error) {
      return null;
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  /* --------------------------- Exécution ------------------------------ */

  function resolveView(target, context) {
    const views = (context && context.available_views) || collectViews();
    const key = normalizeKey(target);
    if (!key) return '';
    const found = views.find(view => view.key === target
      || normalizeKey(view.key) === key
      || normalizeKey(view.label) === key);
    if (found) return found.key;
    if (VIEW_ALIASES[key]) return VIEW_ALIASES[key];
    const partial = views.find(view => normalizeKey(view.label).includes(key) || key.includes(normalizeKey(view.label)));
    return partial ? partial.key : '';
  }

  function findStudent(payload, context) {
    const id = String(payload.studentId || payload.id || '');
    const list = (context && context.students) || [];
    if (id) {
      const byId = list.find(student => String(student.id) === id);
      if (byId) return byId;
    }
    const name = normalizeText(payload.student || payload.name || '');
    if (!name) return null;
    return list.find(student => normalizeText(student.name) === name) || null;
  }

  function findSubject(payload, context) {
    const id = String(payload.subjectId || payload.id || '');
    const list = (context && context.matieres) || [];
    if (id) {
      const byId = list.find(subject => String(subject.id) === id);
      if (byId) return byId;
    }
    const name = normalizeText(payload.subject || payload.name || '');
    if (!name) return null;
    return list.find(subject => normalizeText(subject.name) === name) || null;
  }

  function activeContextApi() {
    return typeof window !== 'undefined' && window.__bagreAssistantContext
      && window.__bagreAssistantContext.isActive && window.__bagreAssistantContext.isActive()
      ? window.__bagreAssistantContext
      : null;
  }

  async function refreshAfterWrite() {
    try {
      const api = activeContextApi();
      if (api && typeof api.refresh === 'function') await api.refresh();
      invalidateTable('students');
      invalidateTable('notes');
      invalidateTable('matieres');
      invalidateTable('presences');
    } catch (error) { /* rafraîchissement best-effort */ }
  }

  async function openView(target, studentId) {
    const api = activeContextApi();
    let opened = false;
    if (api && typeof api.openView === 'function') {
      try { opened = await api.openView(target); } catch (error) { opened = false; }
    }
    if (!opened) {
      const nav = document.querySelector(`.role-nav .nav-item[data-view="${CSS.escape(target)}"]`)
        || document.querySelector(`.role-nav [data-view="${CSS.escape(target)}"]`);
      if (!nav || nav.disabled) return false;
      nav.click();
      await wait(450);
      opened = true;
    }
    if (studentId && opened) {
      const row = document.querySelector(`[data-student-id="${CSS.escape(studentId)}"]`)
        || document.querySelector(`[data-student="${CSS.escape(studentId)}"]`);
      if (row) row.click();
    }
    return opened;
  }

  async function executeAction(action, context) {
    const payload = (action && action.payload && typeof action.payload === 'object')
      ? action.payload
      : (action && typeof action === 'object' ? action : {});
    const type = String(action && action.type || '').toLowerCase();
    const api = activeContextApi();
    const classId = String((context && context.classe && api && api.getSnapshot)
      ? (await api.getSnapshot().catch(() => null))?.classId || ''
      : (state && (state.profile && (state.profile.class_id || state.profile.classe_id))) || '');

    if (type === 'navigate') {
      const target = resolveView(payload.target || payload.view, context);
      if (!target) return 'La vue demandée n’est pas disponible dans cet espace.';
      const opened = await openView(target, payload.studentId || '');
      return opened ? `✅ J’ai ouvert « ${target} ».` : 'La vue demandée n’est pas disponible dans cet espace.';
    }

    if (type === 'update_grade') {
      const student = findStudent(payload, context);
      const subject = findSubject(payload, context);
      const value = parseNumber(payload.value != null ? payload.value : payload.grade);
      if (!student || !subject) return 'Élève ou matière introuvable dans le contexte.';
      if (value == null) return 'Note invalide.';
      if (!api || typeof api.saveNotes !== 'function') return 'La saisie de notes n’est pas disponible dans cet espace.';
      const result = await api.saveNotes([{
        eleveId: student.id,
        matiereId: subject.id,
        note: value,
        bareme: subject.bareme || 10,
        subjectName: subject.name
      }]);
      return `✅ Note ${formatRate(value)}/${formatRate(subject.bareme || 10)} enregistrée pour ${student.name} en ${subject.name}.`;
    }

    if (type === 'start_vertical_dictation') {
      if (!api || typeof api.openNotesMode !== 'function') return 'La dictée vocale n’est pas disponible dans cet espace.';
      await api.openNotesMode('student');
      return '✅ Dictée verticale ouverte dans le cahier de notes.';
    }

    if (type === 'mark_attendance') {
      if (!api || typeof api.markAttendance !== 'function') return 'Le registre d’appel n’est pas disponible dans cet espace.';
      const all = payload.all === true;
      const student = all ? null : findStudent(payload, context);
      if (!all && !student) return 'Élève introuvable dans le contexte.';
      const period = String(payload.period || 'MS').toUpperCase().startsWith('M') ? 'M'
        : String(payload.period || 'MS').toUpperCase().startsWith('S') ? 'S' : 'MS';
      const result = await api.markAttendance({
        studentId: student ? student.id : undefined,
        all,
        absent: payload.absent !== false,
        period,
        date: String(payload.date || todayISO())
      });
      return `✅ Appel enregistré pour ${all ? 'toute la classe' : student.name} (${result && result.periodLabel ? result.periodLabel : period}).`;
    }

    if (type === 'update_student_status') {
      const student = findStudent(payload, context);
      if (!student) return 'Élève introuvable dans le contexte.';
      const status = normalizeText(payload.status || '');
      if (!api) return 'La modification de statut n’est pas disponible dans cet espace.';
      if (/redouble|passe|exclu/.test(status) && typeof api.setStudentDecision === 'function') {
        const decision = /redouble/.test(status) ? 'Redouble' : /exclu/.test(status) ? 'Exclu' : 'Passe';
        await api.setStudentDecision(student.id, decision);
        return `✅ Décision « ${decision} » enregistrée pour ${student.name}.`;
      }
      if (typeof api.setStudentStatus !== 'function') return 'La modification de statut n’est pas disponible dans cet espace.';
      const active = /actif|inscrit|poursuivre/.test(status);
      await api.setStudentStatus(student.id, active);
      return `✅ ${student.name} est maintenant ${active ? 'Actif' : 'en Abandon'}.`;
    }

    if (type === 'manage_subject') {
      if (!api) return 'La gestion des matières n’est pas disponible dans cet espace.';
      const name = String(payload.name || '').trim();
      if (!name) return 'Nom de matière manquant.';
      const operation = normalizeText(payload.operation || 'add');
      if (/remove|delete|supprim|retir/.test(operation)) {
        if (typeof api.removeSubject !== 'function') return 'La suppression de matière n’est pas disponible.';
        await api.removeSubject(name);
        return `✅ Matière « ${name} » retirée.`;
      }
      if (typeof api.addSubject !== 'function') return 'L’ajout de matière n’est pas disponible.';
      await api.addSubject(name, Number(payload.max) || 10);
      return `✅ Matière « ${name} » ajoutée.`;
    }

    if (type === 'update_synthese_notes') {
      if (!supabase || !classId) return 'La fiche synthèse n’est pas disponible dans cet espace.';
      const field = normalizeText(payload.field || '').includes('suggest') ? 'suggestions' : 'difficultes';
      const value = String(payload.value || '').trim();
      if (!value) return 'Texte à enregistrer manquant.';
      const term = Number(payload.trimestre) || (context && context.trimestre) || currentTerm();
      const record = { [field]: value };
      const { data: existing, error: lookupError } = await supabase
        .from('pai').select('classe_id,trimestre').eq('classe_id', classId).eq('trimestre', term).limit(1);
      if (lookupError) return `Enregistrement impossible : ${lookupError.message || lookupError}`;
      const result = existing && existing.length
        ? await supabase.from('pai').update(record).eq('classe_id', classId).eq('trimestre', term)
        : await supabase.from('pai').insert({
          classe_id: classId,
          ecole_id: (state && state.profile && (state.profile.school_id || state.profile.ecole_id)) || null,
          trimestre: term,
          ...record
        });
      if (result.error) return `Enregistrement impossible : ${result.error.message || result.error}`;
      return `✅ ${field === 'difficultes' ? 'Difficultés' : 'Suggestions'} enregistré${field === 'difficultes' ? 'es' : ''} sur la fiche synthèse.`;
    }

    if (type === 'mutuelle_record') {
      if (!supabase) return 'La Mutuelle est indisponible.';
      const amount = parseNumber(payload.amount);
      const member = String(payload.member || '').trim();
      if (!amount || amount <= 0 || !member) return 'Membre ou montant invalide.';
      const kind = normalizeText(payload.kind || 'cotisation');
      const year = String((state && state.activeSchoolYear) || '');
      const schoolId = (state && state.profile && (state.profile.school_id || state.profile.ecole_id)) || null;
      const schoolName = (state && state.profile && (state.profile.ecole_nom || state.profile.structure)) || 'CEB de Bagré';
      let result;
      if (/cotisation/.test(kind)) {
        result = await supabase.from('mutuelle_cotisations').insert({
          agent_name: member,
          school_id: schoolId,
          school_name: schoolName,
          montant: amount,
          date_paiement: todayISO(),
          annee_scolaire: year
        });
      } else {
        const categorie = /mariage/.test(kind) ? 'Mariage'
          : /bapt/.test(kind) ? 'Baptême'
            : /deces/.test(kind) ? 'Décès' : 'Don';
        result = await supabase.from('mutuelle_operations').insert({
          type_operation: categorie === 'Don' ? 'don' : 'depense',
          categorie,
          school_id: schoolId,
          school_name: schoolName,
          member_name: member,
          montant: amount,
          date_operation: todayISO(),
          annee_scolaire: year
        });
      }
      if (result.error) return `Enregistrement impossible : ${result.error.message || result.error}`;
      return `✅ ${formatFCFA(amount)} enregistré pour ${member} dans la Mutuelle.`;
    }

    if (type === 'admin_user_access') {
      if (role !== 'super_admin' || !supabase) return 'Action réservée à l’Administrateur principal.';
      const profileId = String(payload.profileId || payload.id || '');
      if (!profileId) return 'Compte non précisé.';
      if (/grant|autoris|activer|debloquer/.test(normalizeText(payload.operation || 'grant'))) {
        const result = await setProfileAccountActive(supabase, profileId, true);
        if (result && result.error) return `Action impossible : ${result.error.message || result.error}`;
        return '✅ Accès autorisé.';
      }
      await deactivateAccount(supabase, profileId, { releaseClass: true });
      return '✅ Compte bloqué et désactivé.';
    }

    return 'Action non reconnue.';
  }

  function askConfirmation(action, context, label) {
    addMessage('assistant', `${label}\nConfirmez-vous cette action ?`, [
      makeAction('✅ Confirmer', 'is-confirm', async () => {
        const result = await executeAction(action, context);
        addMessage('assistant', result);
        await refreshAfterWrite();
        if (showToast) showToast('Action confirmée.');
      }),
      makeAction('❌ Annuler', 'is-cancel', async () => {
        addMessage('assistant', '❌ Action annulée.');
      })
    ]);
  }

  async function submitText(text) {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    addMessage('user', clean);
    setBusy(true);
    try {
      const parsed = await askAgent(clean);
      if (!parsed) {
        addMessage('assistant', FALLBACK_REPLY);
        return;
      }
      const reply = String(parsed.reply || '').trim();
      const action = parsed.action && typeof parsed.action === 'object' ? parsed.action : null;
      const type = action ? String(action.type || '').toLowerCase() : '';
      if (action && !AGENT_ACTIONS.has(type)) {
        addMessage('assistant', FALLBACK_REPLY);
        return;
      }
      if (!reply) {
        addMessage('assistant', FALLBACK_REPLY);
        return;
      }
      addMessage('assistant', reply);
      if (action) {
        const label = type === 'navigate' ? 'Ouverture de vue' : 'Modification de données';
        if (type === 'navigate') {
          const result = await executeAction(action, null);
          addMessage('assistant', result);
        } else {
          // Le contexte est relu à la confirmation pour rester parfaitement à jour.
          const context = await buildLiveContext().catch(() => null);
          askConfirmation(action, context, label);
        }
      }
    } catch (error) {
      addMessage('assistant', FALLBACK_REPLY);
    } finally {
      setBusy(false);
    }
  }

  /* ------------------------- Dictée vocale ---------------------------- */

  function stopSilenceTimer() {
    if (silenceTimer) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  }

  function armSilenceTimer() {
    stopSilenceTimer();
    silenceTimer = window.setTimeout(() => {
      if (listening && recognition) {
        try { recognition.stop(); } catch (error) { /* ignore */ }
      }
    }, 5000);
  }

  function updateMicButton() {
    if (!micBtn) return;
    const hasText = !!(input && input.value.trim());
    micBtn.classList.toggle('is-empty', !hasText || listening || holdActive);
    micBtn.classList.toggle('is-listening', listening || holdActive);
    micBtn.setAttribute('aria-pressed', listening || holdActive ? 'true' : 'false');
    micBtn.setAttribute('aria-label', hasText && !listening ? 'Envoyer le message' : 'Maintenir pour parler');
    micBtn.title = hasText && !listening ? 'Envoyer le message' : 'Maintenir pour parler';
  }

  function startListening() {
    if (busy) return;
    if (!SpeechCtor) {
      addMessage('assistant', '⚠️ La dictée vocale n’est pas disponible dans ce navigateur. Utilisez Chrome ou Edge.');
      return;
    }
    if (listening && recognition) {
      try { recognition.stop(); } catch (error) { /* ignore */ }
      return;
    }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    finalTranscript = '';
    try { recognition = new SpeechCtor(); } catch (error) {
      addMessage('assistant', '⚠️ Impossible d’activer le microphone.');
      return;
    }
    recognition.lang = 'fr-FR';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      listening = true;
      updateMicButton();
      input.placeholder = '🎤 Parlez maintenant…';
      armSilenceTimer();
    };
    recognition.onresult = event => {
      armSilenceTimer();
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = (result && result[0] && result[0].transcript) || '';
        if (result && result.isFinal) finalTranscript += `${transcript} `;
        else interim += transcript;
      }
      input.value = `${finalTranscript}${interim}`.trim();
      updateMicButton();
    };
    recognition.onerror = event => {
      listening = false;
      holdActive = false;
      stopSilenceTimer();
      updateMicButton();
      input.placeholder = 'Écrivez votre question…';
      const code = event && event.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        addMessage('assistant', '⚠️ Microphone refusé. Autorisez le microphone dans le navigateur puis réessayez.');
      }
    };
    recognition.onend = () => {
      listening = false;
      holdActive = false;
      stopSilenceTimer();
      input.placeholder = 'Écrivez votre question…';
      const transcript = (finalTranscript || input.value || '').trim();
      input.value = '';
      updateMicButton();
      if (transcript) submitText(transcript);
    };
    try {
      recognition.start();
    } catch (error) {
      listening = false;
      updateMicButton();
      addMessage('assistant', '⚠️ Impossible de démarrer le microphone.');
    }
  }

  /* --------------------------- Événements ----------------------------- */

  updateVoiceButton();
  refreshFrenchVoices();
  updateVoicePickButton();
  updateMicButton();
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      const previousHandler = window.speechSynthesis.onvoiceschanged;
      window.speechSynthesis.onvoiceschanged = event => {
        if (typeof previousHandler === 'function') previousHandler(event);
        handleVoicesChanged();
      };
    } catch (error) { /* ignore */ }
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      try { window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged); } catch (error) { /* ignore */ }
    }
    try { window.speechSynthesis.getVoices(); } catch (error) { /* ignore */ }
  }

  fab.addEventListener('click', () => {
    if (panel.hidden) openPanel();
    else closePanel();
  });
  closeBtn.addEventListener('click', closePanel);
  clearBtn.addEventListener('click', clearConversation);
  if (voiceBtn) {
    voiceBtn.addEventListener('click', () => {
      setVoiceEnabled(!voiceOutputEnabled);
      if (voiceOutputEnabled) speakText('Lecture vocale activée.');
    });
  }
  if (voicePickBtn) voicePickBtn.addEventListener('click', cycleVoice);

  if (micBtn) {
    const sendCurrentInput = () => {
      const value = input ? input.value.trim() : '';
      if (!value || busy) return;
      input.value = '';
      updateMicButton();
      submitText(value);
    };
    const startHold = event => {
      if (busy || listening || holdActive) return;
      if (input && input.value.trim()) return;
      if (event && event.button != null && event.button !== 0) return;
      if (event && event.cancelable) event.preventDefault();
      holdActive = true;
      suppressMicClick = true;
      setVoiceEnabled(true);
      updateMicButton();
      startListening();
    };
    const finishHold = event => {
      if (!holdActive) return;
      if (event && event.cancelable) event.preventDefault();
      holdActive = false;
      if (listening && recognition) {
        try { recognition.stop(); } catch (error) { /* ignore */ }
      }
      window.setTimeout(() => { suppressMicClick = false; }, 450);
      updateMicButton();
    };
    micBtn.addEventListener('pointerdown', startHold);
    micBtn.addEventListener('pointerup', finishHold);
    micBtn.addEventListener('pointercancel', finishHold);
    if (!window.PointerEvent) {
      micBtn.addEventListener('touchstart', startHold, { passive: false });
      micBtn.addEventListener('touchend', finishHold, { passive: false });
      micBtn.addEventListener('touchcancel', finishHold, { passive: false });
      micBtn.addEventListener('mousedown', startHold);
      micBtn.addEventListener('mouseup', finishHold);
    }
    micBtn.addEventListener('mouseleave', event => { if (holdActive) finishHold(event); });
    micBtn.addEventListener('contextmenu', event => event.preventDefault());
    micBtn.addEventListener('click', event => {
      event.preventDefault();
      if (suppressMicClick) { suppressMicClick = false; return; }
      sendCurrentInput();
    });
  }

  if (input) {
    input.addEventListener('input', updateMicButton);
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      sendCurrentInput();
    });
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    sendCurrentInput();
  });

  root.querySelectorAll('.bagre-assistant-chips button').forEach(button => {
    button.addEventListener('click', () => {
      if (busy) return;
      submitText(button.dataset.chip || button.textContent);
    });
  });

  messagesEl.addEventListener('click', async event => {
    const speakButton = event.target.closest('[data-speak-id]');
    if (speakButton) {
      const target = messages.find(item => String(item.id) === String(speakButton.dataset.speakId));
      if (target) speakText(target.text);
      return;
    }
    const button = event.target.closest('[data-chat-action-id]');
    if (!button) return;
    const id = button.dataset.chatActionId;
    const handler = actionRegistry.get(id);
    if (!handler) return;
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
