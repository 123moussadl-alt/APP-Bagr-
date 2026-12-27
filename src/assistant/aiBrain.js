/**
 * aiBrain.js — Cerveau IA universel sans clé API pour l'assistant CEB Bagré.
 *
 * Cascade de 3 moteurs (RÈGLE D'OR) :
 *   1. Puter.js (window.puter.ai.chat) — mode JSON strict
 *   2. Pollinations.ai (fetch https://text.pollinations.ai/) — sans clé API
 *   3. Secours hors-ligne (analyzer.js + intentRules.js) — fonctionne sans réseau
 *
 * Format de sortie JSON imposé :
 *   { type, target, params, reply }
 *   type ∈ { "navigate", "action_card", "query", "clarify", "forbidden" }
 *
 * Aucune clé API requise. Aucun service externe obligatoire.
 */

import { analyzeRequest } from './analyzer.js';
import { detectIntentWithRules } from './intentRules.js';
import { normalizeInput, normalizeText } from './text.js';
import { getInterfaceActions } from './InterfaceActionsMap.js';
import { getLiveScreenSnapshot } from './screenObserver.js';

const VALID_TYPES = new Set(['navigate', 'action_card', 'query', 'clarify', 'forbidden']);

const DEFAULT_AI_WORKER_URL = 'https://bagre-a-replay.123moussa-dl.workers.dev';

export function getAiWorkerUrl() {
  try {
    return (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_AI_WORKER_URL) || DEFAULT_AI_WORKER_URL;
  } catch (_) { return DEFAULT_AI_WORKER_URL; }
}

const PUTER_TIMEOUT_MS = 2500;
const POLLINATIONS_TIMEOUT_MS = 2500;
const WORKER_TIMEOUT_MS = 4000;

/**
 * Appelle le Worker Cloudflare (Llama 3.3) via l'endpoint /understand.
 * Retourne null si indisponible ou timeout.
 */
async function tryWorkerUnderstand(message, role, screenSnapshot, availableTools) {
  const workerUrl = getAiWorkerUrl();
  if (!workerUrl || typeof fetch === 'undefined') return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WORKER_TIMEOUT_MS);
    const res = await fetch(`${workerUrl}/understand`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: message,
        role: role,
        screenSnapshot: screenSnapshot || null,
        availableTools: availableTools || []
      }),
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.reply) return null;
    return data;
  } catch (e) {
    return null;
  }
}

/**
 * Construit le prompt strict pour les moteurs IA.
 * @param {Object} ctx - { role, views, actions, context, message }
 * @returns {string}
 */
export function buildPrompt({ role, views, actions, context, message }) {
  const viewsList = (views || []).map(v => `${v.id} (${v.label})`).join(', ');
  const actionsList = (actions || []).join(', ');
  const ctxStr = context ? JSON.stringify(context) : '{}';
  return `Tu es l'assistant de l'application CEB Bagré. Tu DOIS répondre UNIQUEMENT avec un JSON valide, sans texte autour.

Rôle connecté : ${role}
Vues accessibles (id et libellé) : ${viewsList}
Actions autorisées : ${actionsList}
Contexte de l'écran actif : ${ctxStr}
Message de l'utilisateur : ${message}

Réponds avec ce JSON strict :
{
  "type": "navigate" | "action_card" | "query" | "clarify" | "forbidden",
  "target": "nom_exact_de_la_vue_ou_outil",
  "params": { ... },
  "reply": "Phrase courte en français simple"
}

Règles :
- Si l'utilisateur demande d'ouvrir un écran : type="navigate", target=id de la vue.
- Si l'utilisateur demande une action d'écriture (note, absence, ajout, etc.) : type="action_card", target=nom de l'outil, params=paramètres.
- Si l'utilisateur demande un comptage ou une consultation : type="query", target=nom de l'outil.
- Si information manquante (ex. élève introuvable, matière manquante) : type="clarify".
- Si action interdite pour ce rôle : type="forbidden".
- Pas de texte hors du JSON.`;
}

/**
 * Parse une réponse IA en JSON strict. Retourne null si invalide.
 * @param {string} text
 * @returns {Object|null}
 */
export function parseAiJson(text) {
  if (!text) return null;
  const raw = String(text).trim();
  // Cherche le premier bloc JSON
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const obj = JSON.parse(match[0]);
    if (!obj || typeof obj !== 'object') return null;
    if (!VALID_TYPES.has(obj.type)) return null;
    if (typeof obj.target !== 'string') return null;
    if (typeof obj.reply !== 'string') return null;
    if (!obj.params || typeof obj.params !== 'object') obj.params = {};
    return obj;
  } catch (e) {
    return null;
  }
}

/**
 * Appelle Puter.js (window.puter.ai.chat) en mode JSON strict.
 * Retourne null si indisponible ou timeout.
 * @param {string} prompt
 * @returns {Promise<Object|null>}
 */
async function tryPuter(prompt) {
  if (typeof window === 'undefined' || !window.puter || !window.puter.ai || typeof window.puter.ai.chat !== 'function') {
    return null;
  }
  try {
    const result = await Promise.race([
      window.puter.ai.chat(prompt, { response_format: { type: 'json_object' } }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), PUTER_TIMEOUT_MS))
    ]);
    const text = (result && (result.message || result.text || result.content)) || (typeof result === 'string' ? result : '');
    return parseAiJson(text);
  } catch (e) {
    return null;
  }
}

/**
 * Appelle Pollinations.ai (fetch sans clé API).
 * Retourne null si indisponible ou timeout.
 * @param {string} prompt
 * @returns {Promise<Object|null>}
 */
async function tryPollinations(prompt) {
  if (typeof fetch === 'undefined') return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), POLLINATIONS_TIMEOUT_MS);
    const res = await fetch('https://text.pollinations.ai/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], json: true }),
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = await res.text();
    return parseAiJson(text);
  } catch (e) {
    return null;
  }
}

/**
 * Secours hors-ligne : utilise analyzer.js + intentRules.js.
 * Retourne toujours un JSON valide (pas de réseau requis).
 * @param {string} role
 * @param {Object} iface - { views, actions }
 * @param {Object} context
 * @param {string} message
 * @param {Object|null} file - fichier joint (image, excel, pdf)
 * @returns {Object}
 */
function offlineFallback(role, iface, context, message, file) {
  const normalized = normalizeInput(message);
  const analysis = analyzeRequest(message, context || {});

  // Intent via règles locales
  let intent = null;
  try {
    intent = detectIntentWithRules(normalized, context || {}, { role });
  } catch (e) {
    intent = null;
  }

  const views = (iface && iface.views) || [];
  const actions = (iface && iface.actions) || [];

  // Navigation : si le message mentionne une vue connue
  const lower = normalized.toLowerCase();
  const matchedView = views.find(v => lower.includes(v.id) || lower.includes(normalizeText(v.label)));
  if (matchedView && (lower.includes('ouvre') || lower.includes('affiche') || lower.includes('montre') || lower.includes('va') || lower.includes('ouvrir'))) {
    return {
      type: 'navigate',
      target: matchedView.id,
      params: {},
      reply: `J'ai ouvert ${matchedView.label}.`,
      engine: 'offline'
    };
  }

  // Comptage / consultation
  if (intent && (intent.tool === 'compter_donnees' || intent.tool === 'compter_eleves' || /combien|compte/i.test(lower))) {
    return {
      type: 'query',
      target: intent.tool || 'compter_donnees',
      params: intent.args || {},
      reply: 'Comptage effectué.',
      engine: 'offline'
    };
  }

  // Écriture / action : carte de confirmation
  if (intent && intent.tool && /ajout|saisir|pointer|supprim|modif|noter|grade/i.test(intent.tool)) {
    return {
      type: 'action_card',
      target: intent.tool,
      params: intent.args || {},
      reply: 'Vérifiez les informations avant validation.',
      engine: 'offline'
    };
  }

  // Clarification : si analyseur détecte un manque
  if (analysis && analysis.confidence < 0.4) {
    return {
      type: 'clarify',
      target: '',
      params: {},
      reply: 'Pouvez-vous préciser votre demande ?',
      engine: 'offline'
    };
  }

  // Fichier joint : carte action_card
  if (file) {
    return {
      type: 'action_card',
      target: 'importer_fichier',
      params: { fichier: file.name || '', consigne: message },
      reply: 'Fichier importé. Vérifiez avant validation.',
      engine: 'offline'
    };
  }

  // Par défaut : navigation si vue trouvée, sinon clarify
  if (matchedView) {
    return {
      type: 'navigate',
      target: matchedView.id,
      params: {},
      reply: `J'ai ouvert ${matchedView.label}.`,
      engine: 'offline'
    };
  }

  return {
    type: 'clarify',
    target: '',
    params: {},
    reply: 'Je n\'ai pas compris. Pouvez-vous reformuler ?',
    engine: 'offline'
  };
}

/**
 * Lance la cascade Puter.js → Pollinations.ai → secours hors-ligne.
 *
 * Modifié pour essayer d'abord le moteur local (0 ms), puis le réseau seulement si nécessaire.
 *
 * @param {Object} opts
 * @param {string} opts.role - rôle connecté
 * @param {string} opts.message - message libre (écrit ou dicté)
 * @param {Object} [opts.context] - contexte de l'écran actif
 * @param {Object|null} [opts.file] - fichier joint (image, excel, pdf)
 * @param {string[]} [opts.views] - liste de vues (optionnel, sinon via InterfaceActionsMap)
 * @param {string[]} [opts.actions] - liste d'actions (optionnel)
 * @returns {Promise<Object>} JSON { type, target, params, reply, engine }
 */
export async function runCascade(opts) {
  const role = (opts && opts.role) || 'titulaire';
  const message = (opts && opts.message) || '';
  const context = (opts && opts.context) || {};
  const file = (opts && opts.file) || null;

  // --- MODE CONVERSATIONNEL : salutations et politesses (instantané) ---
  const greetings = /\b(salut|bonjour|bonsoir|merci|au revoir)\b/i;
  if (greetings.test(message)) {
    const replies = {
      titulaire: '\u00c0 vous ! Comment puis-je vous aider dans votre classe ?',
      directeur: 'Bonjour ! Que puis-je faire pour vous aujourd\'hui ?',
      encadreur: 'Salut ! Quelle est votre demande ?',
      chef_ceb: 'Bonjour ! Comment puis-je vous assister ?',
      chef_personnel: 'Bonjour ! Que puis-je faire pour le personnel ?',
      statisticien: 'Bonjour ! Que pouvez-vous analyser ?',
      responsable_examens: 'Bonjour ! Comment puis-je vous aider concernant les examens ?',
      super_admin: 'Bonjour ! Que puis-je faire en tant qu\'admin ?'
    };
    const reply = replies[role] || 'Bonjour ! Comment puis-je vous aider ?';
    return { type: 'query', target: '', params: {}, reply, engine: 'local' };
  }

  // --- VOIE PRINCIPALE : Llama 3.3 via Cloudflare Worker (si en ligne) ---
  const isOnline = (typeof navigator === 'undefined') || navigator.onLine !== false;

  if (isOnline) {
    const iface = getInterfaceActions(role) || { views: [], actions: [] };
    const views = (opts && opts.views) || iface.views || [];
    const actions = (opts && opts.actions) || iface.actions || [];
    const availableTools = actions.map(a => ({ name: a, description: a }));
    const screenSnapshot = getLiveScreenSnapshot();

    const workerResult = await tryWorkerUnderstand(message, role, screenSnapshot, availableTools);
    if (workerResult) {
      return {
        type: workerResult.type || 'autre',
        target: workerResult.target || '',
        params: workerResult.params || {},
        reply: workerResult.reply || 'Non compris.',
        engine: 'worker-llama3.3'
      };
    }
  }

  // --- FALLBACK LOCAL : moteur local (analyzer.js + intentRules.js) ---
  const localAnalysis = analyzeRequest(message, context || {});
  const localIntent = detectIntentWithRules(message, context || {}, { role });

  const confidenceThreshold = 0.75;

  if (localIntent && localIntent.tool) {
    const confidence = localAnalysis && typeof localAnalysis.confidence === 'number'
      ? localAnalysis.confidence : 0.7;
    if (confidence >= confidenceThreshold) {
      const tool = localIntent.tool;
      const args = localIntent.args || {};
      const type = tool === 'compter_eleves' || tool === 'compter_donnees' ? 'query' :
                    tool === 'pointer_absence' || tool === 'pointer_absences_groupees' ? 'action_card' :
                    tool === 'naviguer' || tool === 'ouvrir_ecran' ? 'navigate' : 'action_card';
      return {
        type,
        target: tool || '',
        params: args,
        reply: 'Action exécutée localement (moteur rapide).',
        engine: 'local'
      };
    }
  }

  // --- FALLBACK HORS-LIGNE : secours complet ---
  const iface = getInterfaceActions(role) || { views: [], actions: [] };
  const views = (opts && opts.views) || iface.views || [];
  const actions = (opts && opts.actions) || iface.actions || [];
  return offlineFallback(role, { views, actions }, context, message, file);
}

/**
 * Vérifie si Puter.js est disponible
 */
function isPuterAvailable() {
  return typeof window !== 'undefined' && !!(window.puter && window.puter.ai && typeof window.puter.ai.chat === 'function');
}

/**
 * Vérifie si le réseau est disponible
 */
function isNetworkAvailable() {
  return typeof fetch === 'undefined' || typeof AbortController !== 'undefined';
}

export default { runCascade, buildPrompt, parseAiJson, isPuterAvailable, isNetworkAvailable };
