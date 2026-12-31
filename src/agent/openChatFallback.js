/**
 * Agent — repli IA gratuit pour les questions pédagogiques ouvertes.
 * Essaie d'abord Puter.js (gratuit, sans clé), puis Pollinations (texte).
 * Retourne toujours une chaîne ou null. Aucune clé n'est stockée.
 */

const PUTER_SRC = 'https://js.puter.com/v2/';
const DEFAULT_SYSTEM = "Tu es Éduc'IA, assistant scolaire pour une école primaire du Burkina Faso. Réponds en français simple, court et concret.";

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    Promise.resolve(promise).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

function loadScript(src, timeout = 4500) {
  return new Promise((resolve, reject) => {
    try {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(true); return; }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      const timer = setTimeout(() => reject(new Error('script timeout')), timeout);
      script.onload = () => { clearTimeout(timer); resolve(true); };
      script.onerror = () => { clearTimeout(timer); reject(new Error('script error')); };
      document.head.appendChild(script);
    } catch (error) { reject(error); }
  });
}

function textFromPuterResult(result) {
  if (result == null) return '';
  if (typeof result === 'string') return result;
  if (typeof result.text === 'string') return result.text;
  if (result.message && typeof result.message.content === 'string') return result.message.content;
  if (Array.isArray(result)) {
    return result.map(part => textFromPuterResult(part)).filter(Boolean).join(' ');
  }
  if (typeof result.content === 'string') return result.content;
  return '';
}

async function tryPuter(prompt, system) {
  try {
    if (!window.puter || !window.puter.ai || typeof window.puter.ai.chat !== 'function') {
      await loadScript(PUTER_SRC);
    }
    if (!window.puter || !window.puter.ai || typeof window.puter.ai.chat !== 'function') return null;
    const full = `${system}\n\nQuestion : ${prompt}`;
    const result = await withTimeout(window.puter.ai.chat(full), 15000);
    return textFromPuterResult(result).trim() || null;
  } catch (_) {
    return null;
  }
}

async function tryPollinations(prompt, system) {
  try {
    if (typeof fetch !== 'function') return null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 14000) : null;
    const full = `${system}\n\nQuestion : ${prompt}`;
    const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(full)}`, {
      method: 'GET',
      signal: controller ? controller.signal : undefined
    });
    if (timer) clearTimeout(timer);
    if (!res || !res.ok) return null;
    const text = await res.text();
    const clean = String(text || '').trim();
    if (!clean || /^<!doctype|^<html/i.test(clean)) return null;
    return clean.length > 2500 ? `${clean.slice(0, 2500)}…` : clean;
  } catch (_) {
    return null;
  }
}

/**
 * Pose une question ouverte. Renvoie le texte de réponse ou null.
 * @param {string} prompt
 * @param {{ system?: string }} options
 */
export async function askOpenAI(prompt, options = {}) {
  const clean = String(prompt || '').trim();
  if (!clean) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const system = options.system || DEFAULT_SYSTEM;
  const puter = await tryPuter(clean, system);
  if (puter) return puter;
  return await tryPollinations(clean, system);
}
