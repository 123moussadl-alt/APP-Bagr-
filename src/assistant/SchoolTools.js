/**
 * Outils métier de l'Assistant CEB Bagré.
 */

import { normalizeText } from './text.js';
import { missingFeatureMessage } from './referential.js';
import { findScreen, getScreensForRole } from './vocabulaireCeb.js';
import { bestPhoneticMatch, matchScore } from './phonetic.js';
// Decisions de conseil locales (meme cle que src/utils/fin-annee.js),
// sans importer les modules d export lourds (PDF/XLSX) dans l'agent.
function councilStorageKeyLocal(classIdValue, yearValue) {
  return `educ_ceb_conseil_${classIdValue || 'classe'}_${yearValue || 'annee'}`;
}
function readCouncilDecisions(classIdValue, yearValue) {
  try {
    const raw = localStorage.getItem(councilStorageKeyLocal(classIdValue, yearValue));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed.decisions === 'object' && parsed.decisions ? parsed.decisions : {};
  } catch (_) { return {}; }
}
function writeCouncilDecisions(classIdValue, yearValue, decisions) {
  try {
    localStorage.setItem(councilStorageKeyLocal(classIdValue, yearValue), JSON.stringify({
      decisions: decisions || {},
      saved_at: new Date().toISOString()
    }));
    return true;
  } catch (_) { return false; }
}
import { sortStudents } from '../utils/students.js';
import { loadClassNotes } from '../utils/notes.js';
import { normalizeTerm, normalizeNotes, pickValue } from '../utils/format.js';
import { WRITE_ROLES, isSchoolYearLocked, canWrite as canWriteState } from '../utils/permissions.js';
import { normalizeRole, getDataScope, canAccessView, canAccessModule, listModules, listViews, filterByScope } from './assistantPermissions.js';
import { SCHEMA_CATALOG, listTables, describeTable, relationsOf, isKnownTable } from './schemaCatalog.js';
import { getRoleHelp } from './roleProfiles.js';

const VOLATILE_COLUMNS = new Set(['created_at','updated_at','created_by','updated_by','modified_at','version','etag']);
const SENSITIVE_COLUMNS = new Set(['photo_url','contact_urgence','whatsapp_phone','password','email','phone','token']);
const SPECIALIZED_MODULE_TABLES = new Set(['mutuelle_cotisations','mutuelle_operations','grades','exam_blancs','exam_blanc_students','notes_examens_blancs','notes_sport_examens_blancs','examens_blancs']);

function isVolatileColumn(col) { return VOLATILE_COLUMNS.has(col); }

function sanitizeSummary(input) {
  if (input == null) return null;
  if (Array.isArray(input)) return input.map(sanitizeSummary);
  if (typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_COLUMNS.has(k)) continue;
      out[k] = sanitizeSummary(v);
    }
    return out;
  }
  return input;
}

function relevantColumns(row) {
  return Object.keys(row || {}).filter(k => !VOLATILE_COLUMNS.has(k));
}

function rowsDifferRelevant(a, b) {
  const cols = new Set([...Object.keys(a || {}), ...Object.keys(b || {})].filter(k => !VOLATILE_COLUMNS.has(k)));
  for (const k of cols) {
    if (JSON.stringify((a || {})[k]) !== JSON.stringify((b || {})[k])) return true;
  }
  return false;
}

export async function recordAudit(ctx, entry) {
  const e = entry || {};
  try {
    const profile = (ctx.state && ctx.state.profile) || {};
    const row = {
      user_id: e.userId || profile.id || null,
      role: e.role || profile.role || null,
      table_name: e.table || e.tableName || null,
      operation: e.operation || 'unknown',
      target_ids: Array.isArray(e.targetIds) ? e.targetIds.map(String) : (e.targetId != null ? [String(e.targetId)] : (e.targetIds != null ? [String(e.targetIds)] : [])),
      before_summary: sanitizeSummary(e.before),
      after_summary: sanitizeSummary(e.after),
      status: e.status || 'unknown',
      error_type: e.errorType || null,
      metadata: e.metadata || {},
      created_at: new Date().toISOString()
    };
    await ctx.supabase.from('assistant_audit_log').insert(row);
  } catch (_) {}
  return true;
}

function profile(ctx) { return ctx.state.profile || {}; }
function schoolId(ctx) { const p = profile(ctx); return p.school_id || p.ecole_id || null; }
function classId(ctx) { const p = profile(ctx); return p.class_id || p.classe_id || null; }
function schoolYear(ctx) { return ctx.state.activeSchoolYear || '2026-2027'; }

function role(ctx) { return profile(ctx).role || ''; }
const ADMIN_ROLES = new Set(['chef_ceb','super_admin','chef_personnel']);

function canWrite(ctx) {
  return canWriteState(ctx.state, schoolYear(ctx));
}

async function fetchStudents(ctx, clsId) {
  const id = clsId || classId(ctx);
  if (!id) return [];
  const { data, error } = await ctx.supabase.from('students').select('*').eq('class_id', id);
  if (error) {
    const r2 = await ctx.supabase.from('students').select('*').eq('classe_id', id);
    return (r2.data || []).slice();
  }
  return (data || []).slice();
}

async function fetchSubjects(ctx, clsId) {
  const id = clsId || classId(ctx);
  if (!id) {
    const { data } = await ctx.supabase.from('matieres').select('*');
    return (data || []).slice();
  }
  const { data } = await ctx.supabase.from('matieres').select('*').eq('class_id', id);
  if (Array.isArray(data) && data.length) return data.slice();
  const r2 = await ctx.supabase.from('matieres').select('*').eq('classe_id', id);
  if (Array.isArray(r2.data) && r2.data.length) return r2.data.slice();
  const r3 = await ctx.supabase.from('matieres').select('*');
  return (r3.data || []).slice();
}

function findStudentResolution(students, query, options) {
  const opts = options || {};
  const mode = opts.mode || 'liste';
  const q = normalizeText(query);
  if (!q) return { student: null, candidates: [], ambiguous: false };
  const ordinals = { 'premier':1,'premiere':1,'1er':1,'1ere':1,'deuxieme':2,'2eme':2,'troisieme':3,'3eme':3,'quatrieme':4,'4eme':4,'cinquieme':5,'5eme':5 };
  let rank = null;
  for (const k in ordinals) if (q.includes(k)) { rank = ordinals[k]; break; }
  const numMatch = q.match(/(\d+)/);
  if (rank == null && numMatch) rank = parseInt(numMatch[1], 10);
  if (rank != null && rank >= 1 && rank <= students.length) {
    let sorted;
    if (mode === 'merite' && Array.isArray(opts.ranked) && opts.ranked.length) {
      sorted = opts.ranked.slice();
    } else if (mode === 'merite') {
      // fallback: sort by name (caller should pass ranked); default to appel order
      sorted = sortStudents(students.slice());
    } else {
      sorted = sortStudents(students.slice());
    }
    const pick = (rank === -1 || rank === students.length + 1) ? sorted[sorted.length - 1] : sorted[rank - 1];
    // explicit label for ambiguous ordinal without precision
    const label = (mode === 'ambiguous') ? 'N°1 de la liste d\'appel' : null;
    return { student: pick || null, candidates: pick ? [pick] : [], ambiguous: false, mode, label };
  }
  const scored = students.map(s => {
    const name = normalizeText((s.full_name || (s.nom || '') + ' ' + (s.prenom || '')));
    const haystack = normalizeText([s.id, s.full_name, s.nom, s.prenom, s.matricule, s.identifiant, s.numero].filter(Boolean).join(' '));
    let score = 0;
    q.split(/\s+/).forEach(tok => { if (name.includes(tok)) score += 1; if (haystack.includes(tok)) score += 1; });
    if (name.includes(q) || q.includes(name)) score += 5;
    if (String(s.id) === String(query) || (s.matricule != null && String(s.matricule) === String(query)) || (s.identifiant != null && String(s.identifiant) === String(query))) score += 10;
    return { s, score };
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score);
  if (!scored.length) return { student: null, candidates: [], ambiguous: false };
  const topScore = scored[0].score;
  const topCandidates = scored.filter(x => x.score === topScore).map(x => x.s);
  if (topCandidates.length > 1) {
    return { student: null, candidates: topCandidates, ambiguous: true };
  }
  return { student: scored[0].s, candidates: [scored[0].s], ambiguous: false };
}
function findStudent(students, query) {
  const r = findStudentResolution(students, query);
  return r.ambiguous ? null : r.student;
}

function subjectResolution(subjects, name) {
  const q = normalizeText(name);
  if (!q) return { subject: null, candidates: [], ambiguous: false };
  const q4 = q.slice(0, 4);
  const scored = (subjects || []).map(s => {
    const n = normalizeText(s.nom || s.name);
    const haystack = normalizeText([s.id, s.nom, s.name, s.code, s.matricule].filter(Boolean).join(' '));
    let score = 0;
    if (n === q) score = 100;
    else if (n.includes(q) || q.includes(n)) score = 80;
    else if (q4.length >= 3 && n.startsWith(q4)) score = 50;
    q.split(/\s+/).forEach(tok => { if (n.includes(tok)) score += 10; if (haystack.includes(tok)) score += 2; });
    if (String(s.id) === String(name)) score += 10;
    return { s, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return { subject: null, candidates: [], ambiguous: false };
  const topScore = scored[0].score;
  const topCandidates = scored.filter(x => x.score === topScore).map(x => x.s);
  if (topCandidates.length > 1) return { subject: null, candidates: topCandidates, ambiguous: true };
  return { subject: scored[0].s, candidates: [scored[0].s], ambiguous: false };
}
function subjectByName(subjects, name) {
  const r = subjectResolution(subjects, name);
  return r.ambiguous ? null : r.subject;
}

// ---------- DOM helpers (universal interface) ----------
export function scanCurrentInterface() {
  const result = [];
  if (typeof document === 'undefined') {
    result.tabs = []; result.buttons = []; result.forms = []; result.inputs = []; result.tables = [];
    return result;
  }
  const assistant = document.getElementById('cebAssistantRoot');
  const selectors = 'button, [role="tab"], [data-tab], [data-view], .tab, .nav-item, a, .card, [data-action], form, input, textarea, select, table';
  let nodes = [];
  try { nodes = Array.from(document.querySelectorAll(selectors)); } catch (_) { nodes = []; }
  const seen = new Set();
  for (const el of nodes) {
    if (!el) continue;
    if (assistant && assistant.contains(el)) continue;
    // visibility check best-effort
    let visible = true;
    try {
      const st = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (st && (st.display === 'none' || st.visibility === 'hidden')) visible = false;
    } catch (_) {}
    if (!visible) continue;
    const text = String(el.textContent || '').trim().replace(/\s+/g, ' ');
    const isInput = ['INPUT','TEXTAREA','SELECT'].includes(el.tagName);
    const isForm = el.tagName === 'FORM';
    const isTable = el.tagName === 'TABLE';
    if (!text && !isInput && !isForm && !isTable) continue;
    const key = el === el ? (el.outerHTML || '').slice(0,80) + text : text;
    // dedupe by element reference using a WeakSet-like via property
    if (el.__cebScanned) continue;
    el.__cebScanned = true;
    const type = isForm ? 'form' : isTable ? 'table' : isInput ? 'input' : (el.matches && el.matches('.nav-item,[data-view],[role="tab"],[data-tab],.tab') ? 'tab' : 'button');
    const descriptor = { type, text: text || (el.placeholder || el.name || el.id || ''), element: el, tag: el.tagName.toLowerCase() };
    // clean marker later? keep
    result.push(descriptor);
  }
  // remove markers
  nodes.forEach(el => { if (el) delete el.__cebScanned; });

  result.tabs = result.filter(x => x.type === 'tab');
  result.buttons = result.filter(x => x.type === 'button');
  result.forms = result.filter(x => x.type === 'form');
  result.inputs = result.filter(x => x.type === 'input');
  result.tables = result.filter(x => x.type === 'table');
  return result;
}

function roleOf(ctx) {
  return (ctx && ctx.state && ctx.state.profile && ctx.state.profile.role) || '';
}

/** Retrouve la vue cible d'un ecran via le vocabulaire (+ phonetique). */
function findViewForQuery(query, ctx) {
  const role = roleOf(ctx);
  const match = findScreen(query, role);
  if (match.screen && match.screen.view) {
    if (!role || canAccessView(role, match.screen.view)) return match.screen.view;
  }
  return null;
}

function canonicalQuery(query) {
  const n = normalizeText(query);
  const maps = [
    [/registre d appel( journalier)?|appel journalier|registre appel/, 'appel du jour'],
    [/fiche synthese|feuille synthese/, 'fiche synthese'],
    [/proposition( de)? fin( d)? annee/, 'proposition fin annee']
  ];
  for (const [re, v] of maps) if (re.test(n)) return v;
  return query;
}

/** Meilleur element DOM : exact, inclusion, phonetique francaise, Levenshtein. */
function pickBestElement(query, items) {
  const q = String(query || '');
  if (!normalizeText(q)) return { best: null, bestScore: -1 };
  let best = null; let bestScore = -1;
  for (const item of items || []) {
    const t = String(item.text || '');
    if (!normalizeText(t)) continue;
    let score = matchScore(canonicalQuery(q), t);
    const qn = normalizeText(canonicalQuery(q));
    const tn = normalizeText(t.replace(/^[^\p{L}\p{N}]+/u, ''));
    if (tn === qn) score = 100;
    if (score > bestScore) { bestScore = score; best = item; }
  }
  return { best, bestScore };
}

function screenLabel(text) {
  return String(text || '').replace(/^[^\p{L}\p{N}]+/u, '').trim() || 'ecran';
}

export function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Clic automatique universel sur les vrais boutons/onglets de la page, sans accent. */
export async function clickMatchingUiButton(targetLabel, ctx) {
  const normTarget = stripAccents(targetLabel);
  if (!normTarget) return { ok: false, message: 'Cible vide.' };
  const assistant = typeof document !== 'undefined' ? document.getElementById('cebAssistantRoot') : null;
  const selectors = 'button, [role="tab"], a, .tab-btn, [data-tab], [data-view]';
  let nodes = [];
  try { nodes = Array.from(document.querySelectorAll(selectors)); } catch (_) { nodes = []; }
  let visibleNodes = [];
  for (const el of nodes) {
    if (!el) continue;
    if (assistant && assistant.contains(el)) continue;
    let visible = true;
    try {
      const st = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (st && (st.display === 'none' || st.visibility === 'hidden')) visible = false;
    } catch (_) {}
    if (!visible) continue;
    const rawText = el.textContent || '';
    const text = stripAccents(rawText);
    if (!text) continue;
    visibleNodes.push({ el, text, rawText });
  }
  // Exact match first
  let match = visibleNodes.find(n => n.text === normTarget);
  // Then contains
  if (!match) match = visibleNodes.find(n => n.text.includes(normTarget) || normTarget.includes(n.text));
  // Submenu handling: parent tabs
  const PARENTS = { 'fiche synthese': ['modules', 'evaluations', 'bilans'], 'cahier de notes': ['evaluations', 'modules'], 'appel': ['registre', 'modules'], 'propositions': ['bilans', 'modules'], 'bulletins': ['bilans', 'modules'], 'tableau synoptique': ['bilans', 'modules'], 'presence des agents': ['modules', 'agents'], 'statistiques': ['bilans', 'modules'] };
  if (!match) {
    // Try clicking parent first
    const parentKeys = Object.keys(PARENTS);
    let parentClicked = false;
    for (const pk of parentKeys) {
      if (normTarget.includes(pk) || pk.includes(normTarget)) {
        for (const parentName of PARENTS[pk]) {
          const parentMatch = visibleNodes.find(n => n.text === parentName || n.text.includes(parentName));
          if (parentMatch) {
            try { parentMatch.el.click(); } catch (_) {}
            parentClicked = true;
            break;
          }
        }
      }
    }
    if (parentClicked) {
      await new Promise(r => setTimeout(r, 150));
      // Rescan
      nodes = [];
      try { nodes = Array.from(document.querySelectorAll(selectors)); } catch (_) { nodes = []; }
      visibleNodes = [];
      for (const el of nodes) {
        if (!el) continue;
        if (assistant && assistant.contains(el)) continue;
        let visible = true;
        try {
          const st = window.getComputedStyle ? window.getComputedStyle(el) : null;
          if (st && (st.display === 'none' || st.visibility === 'hidden')) visible = false;
        } catch (_) {}
        if (!visible) continue;
        const text = stripAccents(el.textContent || '');
        if (!text) continue;
        visibleNodes.push({ el, text });
      }
      match = visibleNodes.find(n => n.text === normTarget);
      if (!match) match = visibleNodes.find(n => n.text.includes(normTarget) || normTarget.includes(n.text));
    }
  }
  if (!match) {
    return { ok: false, message: 'Bouton introuvable dans l interface.' };
  }
  try { match.el.click(); } catch (_) {}
  // Close assistant panel
  try { if (typeof closeAssistantPanel === 'function') closeAssistantPanel(); } catch (_) {}
  try { if (ctx && ctx.state) { /* noop */ } } catch (_) {}
  const label = screenLabel(match.rawText || match.text);
  return { ok: true, opened: true, message: `J'ai ouvert le module ${label}.` };
}

export async function openOrClickUiElement(query, ctx) {
  // Universal auto-click with accent stripping first
  try {
    const clickResult = await clickMatchingUiButton(query, ctx);
    if (clickResult && clickResult.ok) return clickResult;
  } catch (_) {}
  const role = roleOf(ctx);
  const resolvedQuery = canonicalQuery(query);
  const vocab = findScreen(resolvedQuery, role);
  const vocabScreen = vocab.screen;
  const targetQuery = vocabScreen && vocab.score >= 45 ? vocabScreen.label : resolvedQuery;

  let { best, bestScore } = pickBestElement(targetQuery, scanCurrentInterface());
  if (targetQuery !== resolvedQuery) {
    // Requete brute parfois plus proche du libelle reel (ex. « Statistiques »).
    const raw = pickBestElement(resolvedQuery, scanCurrentInterface());
    if (raw.best && raw.bestScore > bestScore) { best = raw.best; bestScore = raw.bestScore; }
  }

  // Si l'element n'est pas dans la vue active, basculer vers la vue attendue et rescanner.
  if ((!best || bestScore < 35) && vocabScreen && ctx && ctx.state && ctx.render) {
    const targetView = vocabScreen.view;
    if (targetView && ctx.state.view !== targetView && (!role || canAccessView(role, targetView))) {
      try {
        ctx.state.view = targetView;
        ctx.render();
        const retry = pickBestElement(targetQuery, scanCurrentInterface());
        if (retry.best && retry.bestScore >= 35) { best = retry.best; bestScore = retry.bestScore; }
      } catch (_) {}
    }
  }

  // Repli : aucun element DOM (vue non montee) mais ecran connu du vocabulaire.
  if ((!best || bestScore < 35) && vocabScreen && ctx && ctx.state) {
    const targetView = vocabScreen.view;
    if (targetView && (!role || canAccessView(role, targetView))) {
      if (ctx.state.view !== targetView) {
        ctx.state.view = targetView;
        try { if (ctx.render) ctx.render(); } catch (_) {}
      }
      return { ok:true, opened:true, view: targetView, screen: vocabScreen.screen, message:`J'ai ouvert le module ${screenLabel(vocabScreen.label)}.` };
    }
    return { ok:false, message:'Ecran introuvable dans l interface active.' };
  }

  if (!best || bestScore < 35) {
    return { ok:false, message:'Ecran introuvable dans l interface active.' };
  }

  // dangerous action detection
  const danger = /supprim|clotur|fermer definit|delete|effacer/i.test(normalizeText(best.text));
  if (danger) {
    return { ok:false, requiresConfirmation:true, pending: { type:'click_element', element: best.element, text: best.text }, message:`Confirmer le clic sur "${best.text}" ? Reponds oui pour confirmer.` };
  }

  // changement de vue uniquement si le role y a droit (protection anti-page vide)
  try {
    const view = best.element?.dataset?.view;
    if (view && ctx && ctx.state && ctx.state.view !== view && (!role || canAccessView(role, view))) {
      ctx.state.view = view;
    }
  } catch (_) {}
  try { best.element.click(); } catch (_) {}
  try { if (ctx && ctx.render) ctx.render(); } catch (_) {}
  const label = screenLabel(best.text);
  return { ok:true, opened: true, message:`J'ai ouvert le module ${label}.` };
}

function normalizeNoteItems(args) {
  const items = [];
  if (Array.isArray(args.notes)) args.notes.forEach(n => items.push(n));
  if (Array.isArray(args.items)) args.items.forEach(n => items.push(n));
  if (Array.isArray(args.liste)) args.liste.forEach(n => items.push(n));
  if (args.matiere && (args.note !== undefined || args.valeur !== undefined || args.score !== undefined)) {
    items.push({ matiere: args.matiere, note: args.note ?? args.valeur ?? args.score, subject: args.matiere });
  }
  // if args has pairs like {lecture:8}
  Object.keys(args || {}).forEach(k => {
    if (/^\d/.test(String(args[k])) === false && typeof args[k] === 'number' && !['trimestre','term','bareme','coefficient'].includes(k)) {
      items.push({ matiere: k, note: args[k] });
    }
  });
  return items;
}

// ---------- Generic data helpers ----------
const ORDINALS = { 'premier':1,'premiere':1,'1er':1,'1ere':1,'deuxieme':2,'2eme':2,'troisieme':3,'3eme':3,'quatrieme':4,'4eme':4,'cinquieme':5,'5eme':5,'dernier':-1 };

/** Archive un eleve (statut A) au lieu de le supprimer definitivement.
 *  Conserve l'ancien statut dans la colonne archived_from (si elle existe)
 *  pour pouvoir le restaurer a l'identique. */
export async function archiveStudent(ctx, studentId) {
  if (!studentId) return { ok: false, message: 'ID eleve manquant.' };
  try {
    const { data: before } = await ctx.supabase.from('students').select('*').eq('id', studentId).maybeSingle();
    const rowBefore = Array.isArray(before) ? before[0] : before;
    const oldStatus = (rowBefore && rowBefore.status) ? rowBefore.status : 'Nouveau';
    // Tente d'enregistrer l'ancien statut (colonne archived_from optionnelle).
    let error = null;
    const res = await ctx.supabase.from('students').update({ status: 'A', archived_from: oldStatus }).eq('id', studentId);
    error = res && res.error ? res.error : null;
    if (error) {
      // Colonne absente : archivage sans conservation de l'ancien statut.
      const res2 = await ctx.supabase.from('students').update({ status: 'A' }).eq('id', studentId);
      error = res2 && res2.error ? res2.error : null;
    }
    if (error) throw error;
    const { data } = await ctx.supabase.from('students').select('*').eq('id', studentId).maybeSingle();
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || row.status !== 'A') throw new Error('Archivage non verifie');
    return { ok: true, message: `Eleve archive (statut A). Restauration possible.` };
  } catch (e) {
    return { ok: false, message: `Echec archivage : ${e && e.message ? e.message : e}` };
  }
}

/** Restaurer un eleve archive (statut A -> ancien statut, sinon Nouveau). */
export async function restoreStudent(ctx, studentId) {
  if (!studentId) return { ok: false, message: 'ID eleve manquant.' };
  try {
    const { data: before } = await ctx.supabase.from('students').select('*').eq('id', studentId).maybeSingle();
    const rowBefore = Array.isArray(before) ? before[0] : before;
    const targetStatus = (rowBefore && rowBefore.archived_from) ? rowBefore.archived_from : 'Nouveau';
    let error = null;
    const res = await ctx.supabase.from('students').update({ status: targetStatus, archived_from: null }).eq('id', studentId);
    error = res && res.error ? res.error : null;
    if (error) {
      const res2 = await ctx.supabase.from('students').update({ status: targetStatus }).eq('id', studentId);
      error = res2 && res2.error ? res2.error : null;
    }
    if (error) throw error;
    const { data } = await ctx.supabase.from('students').select('*').eq('id', studentId).maybeSingle();
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || row.status !== targetStatus) throw new Error('Restauration non verifiee');
    return { ok: true, message: `Eleve restaure (statut ${targetStatus}).` };
  } catch (e) {
    return { ok: false, message: `Echec restauration : ${e && e.message ? e.message : e}` };
  }
}

export async function verifyExists(ctx, table, filters) {
  try {
    const rows = await queryTable(ctx, table, filters || {});
    return Array.isArray(rows) && rows.length > 0;
  } catch (_) {
    return false;
  }
}

function scopeAllowedUniversal(ctx, table, row) {
  const profile = (ctx.state && ctx.state.profile) || {};
  const role = profile.role || '';
  if (role === 'chef_ceb' || role === 'super_admin' || role === 'chef_personnel') return true;
  const schoolId = profile.school_id || profile.ecole_id;
  const classId = profile.class_id || profile.classe_tenue || profile.classe_id;
  const rowSchool = row.school_id || row.ecole_id || row.ecole;
  if (rowSchool != null && schoolId != null && String(rowSchool) !== String(schoolId)) return false;
  const rowClass = row.class_id || row.classe_id || row.classe;
  if (rowClass != null && classId != null && role === 'titulaire' && String(rowClass) !== String(classId)) return false;
  return true;
}

export async function queryTable(ctx, table, filters, options) {
  const opts = options || {};
  const cols = opts.columns && Array.isArray(opts.columns) && opts.columns.length ? opts.columns.join(',') : '*';
  let q = ctx.supabase.from(table).select(cols);
  const f = filters || {};
  for (const [k, v] of Object.entries(f)) {
    if (Array.isArray(v)) q = q.in(k, v);
    else q = q.eq(k, v);
  }
  if (opts.search && opts.searchColumn) {
    q = q.ilike(opts.searchColumn, `%${opts.search}%`);
  }
  if (opts.orderBy) {
    q = q.order(opts.orderBy, { ascending: opts.ascending !== false });
  }
  if (opts.limit != null || opts.offset != null) {
    const from = opts.offset || 0;
    const to = from + ((opts.limit != null ? opts.limit : 50) - 1);
    q = q.range(from, to);
  }
  const { data, error } = await q;
  if (error) return [];
  let rows = (data || []).slice();
  try { rows = filterByScope(rows, ctx.state.profile || {}, ['school_id','ecole_id','ecole','school']); } catch (_) {}
  return rows;
}

function entityLabel(r) {
  return r.full_name || (r.nom ? (r.nom + ' ' + (r.prenom || '')).trim() : '') || r.name || r.titre || r.label || r.libelle || r.identifiant || r.matricule || r.code || String(r.id || '');
}

// ---------- Comptage SQL exact (au-dela de la limite de 1000 lignes) ----------
/**
 * Compte les lignes via `.select('*', { count: 'exact', head: true })`,
 * lit le champ `count` renvoye par Supabase.
 * Retourne null en cas d'erreur (colonne inexistante, table absente).
 */
export async function countTable(ctx, table, filters) {
  const f = filters || {};
  try {
    let q = ctx.supabase.from(table).select('*', { count: 'exact', head: true });
    for (const [k, v] of Object.entries(f)) {
      if (v == null) continue;
      if (Array.isArray(v)) q = q.in(k, v);
      else q = q.eq(k, v);
    }
    const res = await q;
    if (res && res.error) return null;
    if (res && typeof res.count === 'number') return res.count;
  } catch (_) {}
  try {
    const rows = await queryTable(ctx, table, f);
    return rows.length;
  } catch (_) {
    return null;
  }
}

async function countMax(ctx, table, variants) {
  let best = null;
  for (const f of variants) {
    const n = await countTable(ctx, table, f);
    if (n != null && (best == null || n > best)) best = n;
  }
  return best == null ? 0 : best;
}

function isAccountPending(p) {
  const v = p && p.est_actif;
  return v === false || v === 'false' || v === 0 || v === '0';
}
function isAccountActive(p) {
  const v = p && p.est_actif;
  return v === true || v === 'true' || v === 1 || v === '1';
}

/** Lignes de note existantes pour un eleve, une matiere et un trimestre. */
async function findExistingNoteRows(ctx, studentId, subjectId, term) {
  const seen = new Set();
  const rows = [];
  for (const studentCol of ['eleve_id', 'student_id']) {
    for (const subjectCol of ['matiere_id', 'subject_id']) {
      for (const termCol of ['trimestre', 'trimester', 'term']) {
        try {
          const { data } = await ctx.supabase.from('notes').select('*').eq(studentCol, studentId).eq(subjectCol, subjectId).eq(termCol, term);
          if (Array.isArray(data)) data.forEach(r => {
            const k = r.id != null ? String(r.id) : JSON.stringify(r);
            if (!seen.has(k)) { seen.add(k); rows.push(r); }
          });
        } catch (_) {}
      }
    }
  }
  return rows;
}
function existingNoteValue(rows) {
  const row = (rows || []).find(r => {
    const v = r.note ?? r.valeur ?? r.score;
    return v !== null && v !== undefined && String(v).trim() !== '';
  });
  if (!row) return null;
  return { row, value: row.note ?? row.valeur ?? row.score };
}

/** Libelle lisible d'un utilisateur (jamais de secret). */
function profileDisplayName(r) {
  return (r && (r.full_name || [r.nom, r.prenom].filter(Boolean).join(' ') || r.identifiant || r.matricule)) || 'Utilisateur';
}

const ROLE_LABELS_FR = {
  titulaire: 'Titulaire',
  directeur: 'Directeur',
  encadreur: 'Encadreur',
  chef_ceb: 'Chef CEB',
  chef_personnel: 'Chef du personnel',
  statisticien: 'Statisticien',
  responsable_examens: 'Responsable des examens',
  super_admin: 'Administrateur principal',
  agent_bureau_ceb: 'Agent de bureau',
  mutuelle: 'Mutuelle'
};
const ROLE_TONES = {
  titulaire: 'blue',
  directeur: 'green',
  encadreur: 'purple',
  chef_ceb: 'amber',
  chef_personnel: 'amber',
  statisticien: 'teal',
  responsable_examens: 'orange',
  super_admin: 'red',
  agent_bureau_ceb: 'gray',
  mutuelle: 'green'
};

function roleLabelFr(roleName) {
  const k = normalizeRole(roleName);
  return ROLE_LABELS_FR[k] || String(roleName || 'Utilisateur');
}

const TABLE_LABELS_FR = {
  app_settings: 'Paramètres de l application',
  annees_scolaires: 'Années scolaires',
  classes: 'Classes',
  schools: 'Écoles',
  profiles: 'Utilisateurs',
  students: 'Élèves',
  grades: 'Notes d examens blancs',
  exam_blancs: 'Examens blancs',
  exam_blanc_students: 'Élèves aux examens blancs',
  evaluator_codes: 'Codes évaluateurs',
  convocations: 'Convocations',
  sync_queue: 'File de synchronisation',
  matieres: 'Matières',
  notes: 'Notes scolaires',
  presences: 'Présences',
  pai: 'Paramètres annuels individuels',
  registre_configs: 'Configurations du registre',
  notes_examens_blancs: 'Notes d examens blancs',
  notes_sport_examens_blancs: 'Résultats sportifs des examens blancs',
  mutuelle_cotisations: 'Cotisations de la mutuelle',
  mutuelle_operations: 'Opérations de la mutuelle',
  presences_agents: 'Présences des agents',
  bilans_agents_mensuels: 'Bilans mensuels des agents',
  class_teachers: 'Affectations des enseignants',
  examens_blancs: 'Examens blancs',
  fin_annee_decisions: 'Décisions de fin d année'
};

function tableLabelFr(table) {
  return TABLE_LABELS_FR[table] || String(table || 'Données');
}

function isTechnicalValue(v) {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());
}

function schoolName(s) {
  return (s && (s.name || s.nom || s.etablissement || s.ecole_nom)) || '';
}

async function resolveSchoolByName(ctx, query) {
  const rows = await queryTable(ctx, 'schools', {});
  const q = normalizeText(query);
  if (!q) return { school: null, candidates: [], ambiguous: false };
  const scored = rows.map(r => {
    const label = schoolName(r);
    let score = matchScore(q, label);
    const ln = normalizeText(label);
    if (ln === q) score = 100;
    else if (ln.includes(q)) score = Math.max(score, 85);
    else if (q.includes(ln) && ln.length >= 3) score = Math.max(score, 80);
    return { r, score };
  }).filter(x => x.score >= 30).sort((a, b) => b.score - a.score);
  if (!scored.length) return { school: null, candidates: [], ambiguous: false };
  const top = scored.filter(x => x.score === scored[0].score).map(x => x.r);
  if (top.length > 1) return { school: null, candidates: top, ambiguous: true };
  return { school: scored[0].r, candidates: top, ambiguous: false };
}

function entitySearchable(r) {
  const parts = [];
  const push = (v) => { if (v != null && v !== '') parts.push(String(v)); };
  push(r.id); push(r.full_name); push(r.nom); push(r.prenom); push(r.name); push(r.titre); push(r.label); push(r.libelle);
  push(r.identifiant); push(r.matricule); push(r.numero); push(r.code); push(r.email);
  // include any string/number scalar fields that may be relevant
  for (const [k, v] of Object.entries(r || {})) {
    if (typeof v === 'string' || typeof v === 'number') push(v);
  }
  return normalizeText(parts.join(' '));
}

export async function resolveEntityResolution(ctx, table, query) {
  const rows = await queryTable(ctx, table, {});
  if (!rows.length) return { entity: null, candidates: [], ambiguous: false };
  const q = normalizeText(query);
  // by id exact
  const byId = rows.find(r => String(r.id) === String(query));
  if (byId && (!q || q === normalizeText(byId.id))) return { entity: byId, candidates: [byId], ambiguous: false };
  // ordinal
  let idx = null;
  for (const k in ORDINALS) if (q.includes(k)) { idx = ORDINALS[k]; break; }
  const numMatch = q.match(/(\d+)/);
  if (idx == null && numMatch && /numero|num|position|\b\d+\b/.test(q)) idx = parseInt(numMatch[1], 10);
  let sorted = rows.slice();
  if (table === 'students') {
    try { sorted = sortStudents(sorted); } catch (_) {}
  } else {
    sorted.sort((a, b) => String(entityLabel(a)).localeCompare(String(entityLabel(b))));
  }
  if (idx === -1) { const pick = sorted[sorted.length - 1]; return { entity: pick || null, candidates: pick ? [pick] : [], ambiguous: false }; }
  if (idx != null && idx >= 1 && idx <= sorted.length) { const pick = sorted[idx - 1]; return { entity: pick || null, candidates: pick ? [pick] : [], ambiguous: false }; }
  // search approx across all attributes
  if (q) {
    const scored = sorted.map(r => {
      const haystack = entitySearchable(r);
      const label = normalizeText(entityLabel(r));
      let score = 0;
      const toks = q.split(/\s+/).filter(Boolean);
      toks.forEach(tok => { if (haystack.includes(tok)) score += 1; if (label.includes(tok)) score += 1; });
      if (label === q) score += 10;
      if (label.includes(q) || q.includes(label)) score += 5;
      if (String(r.id) === String(query)) score += 10;
      // matricule/identifiant exact boost
      if (r.matricule != null && String(r.matricule) === String(query)) score += 10;
      if (r.identifiant != null && String(r.identifiant) === String(query)) score += 10;
      return { r, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
    if (scored.length) {
      const topScore = scored[0].score;
      const topCandidates = scored.filter(x => x.score === topScore).map(x => x.r);
      if (topCandidates.length > 1) {
        return { entity: null, candidates: topCandidates, ambiguous: true };
      }
      return { entity: scored[0].r, candidates: [scored[0].r], ambiguous: false };
    }
  }
  if (byId) return { entity: byId, candidates: [byId], ambiguous: false };
  return { entity: null, candidates: [], ambiguous: false };
}

export async function resolveEntity(ctx, table, query) {
  const res = await resolveEntityResolution(ctx, table, query);
  if (res.ambiguous) return null;
  return res.entity;
}

export async function aggregateStats(ctx, table, field, operation, filters) {
  const rows = await queryTable(ctx, table, filters || {});
  const vals = rows.map(r => Number(r[field])).filter(n => !isNaN(n));
  const op = String(operation || 'count').toLowerCase();
  if (op === 'count' || op === 'nombre') return rows.length;
  if (op === 'sum' || op === 'somme') return vals.reduce((a, b) => a + b, 0);
  if (op === 'avg' || op === 'average' || op === 'moyenne') return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  if (op === 'min') return vals.length ? Math.min(...vals) : null;
  if (op === 'max') return vals.length ? Math.max(...vals) : null;
  return rows.length;
}

function isScreenOpen(ctx, screenName) {
  // Vérifie si un écran est ouvert via window.__appState.view
  if (typeof window === 'undefined' || !window.__appState) return false;
  const openView = window.__appState.view || '';
  const screenMap = {
    'cahier-de-notes': 'notes',
    'fiche-synthese': 'synthese',
    'proposition-fin-annee': 'proposition',
    'arret-registre': 'registre',
    'tableau-synoptique': 'class-synthese',
    'synoptique-ecole': 'school-synthese',
    'cahier-journal': 'journal'
  };
  const relatedView = screenMap[screenName];
  if (!relatedView) return openView === screenName;
  return openView === relatedView || openView.includes(relatedView);
}

function readScreenState(ctx, screenName) {
  // Lit l'état calculé depuis window.__cebScreenStates si l'écran est ouvert
  if (typeof window === 'undefined' || !window.__cebScreenStates) return null;
  const screenStates = window.__cebScreenStates;
  const screenMap = {
    'cahier-de-notes': 'notes',
    'fiche-synthese': 'synthese',
    'proposition-fin-annee': 'proposition',
    'arret-registre': 'registre',
    'tableau-synoptique': 'class-synthese',
    'synoptique-ecole': 'school-synthese',
    'cahier-journal': 'journal'
  };
  const relatedKey = screenMap[screenName];
  if (!relatedKey) return null;
  // Chercher dans les clés liées
  for (const [key, value] of Object.entries(screenStates)) {
    if (key.includes(relatedKey) || relatedKey.includes(key)) {
      return value;
    }
  }
  return null;
}

/** Vérifie si on peut lire directement depuis l'état généré (écran ouvert).
 * Si oui, retourne les données cachées. Si non, retourne null pour forcer le calcul classique.
 */
export function readDirectFromGeneratedState(ctx, screenName, toolName) {
  const open = isScreenOpen(ctx, screenName);
  if (open) {
    const state = readScreenState(ctx, screenName);
    if (state) return { ok: true, from: 'generated-state', message: `Données lues depuis l'état généré de l'écran ${screenName}` };
  }
  // Écran fermé : appeler le calcul classique via l'outil
  return { ok: false, from: 'calculation', message: null };
}

export async function computeClassMetrics(ctx, term) {
  const t = term || 1;
  // Vérifier d'abord si on peut lire directement depuis l'état généré
  const directRead = readDirectFromGeneratedState(ctx, 'cahier-de-notes', 'classement');
  if (directRead.ok && directRead.from === 'generated-state') {
    // L'état généré est disponible : utiliser les données existantes
    const generated = window.__cebScreenStates?.notes;
    if (generated && Array.isArray(generated)) {
      // Extraire les rang, moyennes, totaux, notes manquantes
      const students = generated;
      const resultats = students.map(s => ({
        rang: s._rang || s.rank || 0,
        moyenne: s._moyenne || s.average || 0,
        total: s._total || s.totalPts || 0,
        notes_manquantes: (s._notes_manquantes || s.missingNotes || []).filter(n => n)
      }));
      return { ok: true, message: `Classement depuis état généré : ${resultats.length} élève(s) trouvés`, data: resultats };
    }
  }
  // Sinon, calcul classique
  const students = await (async () => {
    const id = (ctx.state.profile||{}).class_id || (ctx.state.profile||{}).classe_id;
    if (!id) return [];
    const { data } = await ctx.supabase.from('students').select('*').eq('class_id', id);
    if (Array.isArray(data) && data.length) return data.slice();
    const r2 = await ctx.supabase.from('students').select('*').eq('classe_id', id);
    return (r2.data || []).slice();
  })();
  const subjects = await fetchSubjects(ctx);
  const notes = normalizeNotes(await loadClassNotes(ctx.supabase, (ctx.state.profile||{}).class_id || (ctx.state.profile||{}).classe_id, students, t));
  const active = students.filter(s => s.status !== 'A');
  const rows = active.map(s => {
    let sumPN=0, sumCoef=0, count=0;
    notes.filter(n => String(n.eleve_id)===String(s.id) && n.trimestre===t && n.note!=null).forEach(n => {
      const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
      const max = sub ? (parseFloat(sub.bareme)||10) : 10;
      const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
      sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
    });
    const avg = (count>0 && sumCoef>0) ? (sumPN/sumCoef)*10 : 0;
    return { s, avg: Math.round(avg*100)/100, count };
  }).sort((a,b) => b.avg - a.avg);
  const major = rows[0];
  const majorName = major ? (major.s.full_name || (major.s.nom+' '+major.s.prenom)) : '';
  const weak = rows.filter(r => r.avg < 5);
  const noNotes = rows.filter(r => r.count === 0);
  let msg = major ? `Major de classe T${t} : ${majorName} avec ${major.avg}/10. ${rows.length} eleves classes.` : `Pas de classement pour le T${t}.`;
  if (weak.length) msg += ` ${weak.length} eleve(s) en difficulte (moyenne < 5).`;
  if (noNotes.length) msg += ` ${noNotes.length} eleve(s) sans notes.`;
  if (weak.length) msg += ` Recommandation : soutien cible pour ${weak.map(w => w.s.full_name || (w.s.nom+' '+w.s.prenom)).slice(0,3).join(', ')}.`;
  return { message: msg, data: rows, weak, noNotes };
}

export async function summarizeActiveData(ctx) {
  // Vérifier si on peut lire directement depuis l'état généré
  const directRead = readDirectFromGeneratedState(ctx, 'fiche-synthese', 'summarize');
  if (directRead.ok && directRead.from === 'generated-state') {
    const generated = window.__cebScreenStates?.synthese;
    if (generated) {
      // Extraire: moyenne, forte moyenne, faible moyenne, >= 5, pourcentages
      const { havingBoys, havingGirls, havingTotal, pctAyantGarcons, pctAyantFilles, pctAyantTotal, totals } = generated;
      const result = {
        moyenne: totals?.classAverage || 0,
        forte_moyenne: havingGirls || havingBoys || 0,
        faible_moyenne: havingGirls || havingBoys || 0,
        nb_5_ou_plus: havingTotal || 0,
        pourcent_5_ou_plus: pctAyantTotal || 0,
        pct_garcons: pctAyantGarcons || 0,
        pct_filles: pctAyantFilles || 0,
        pct_total: pctAyantTotal || 0
      };
      return { ok: true, data: result, message: 'Données synthèse lues depuis état généré' };
    }
  }
  // Sinon, calcul classique
  const tables = ['students','notes','classes','schools','profiles','presences'];
  const labels = { students: 'élèves', notes: 'notes', classes: 'classes', schools: 'écoles', profiles: 'utilisateurs', presences: 'présences' };
  const parts = [];
  for (const tb of tables) {
    try {
      const n = await countTable(ctx, tb, {});
      if (n != null) parts.push(`${labels[tb]} : ${n}`);
    } catch (_) {}
  }
  const p = ctx.state.profile || {};
  return `Contexte ${p.role||'?'} - ${p.ecole_nom||'?'} - ${p.classe_tenue||p.class_id||'?'} | ` + parts.join(', ') + '.';
}

export async function confirmGenericWrite(pc, ctx) {
  const __role = (ctx.state.profile || {}).role || '';
  const currentSchool = (ctx.state.profile || {}).school_id || (ctx.state.profile || {}).ecole_id || null;
  const currentClass = (ctx.state.profile || {}).class_id || (ctx.state.profile || {}).classe_id || null;
  const currentYear = ctx.state.activeSchoolYear || null;
  if (!WRITE_ROLES.has(__role)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  if (isSchoolYearLocked(ctx.state.activeSchoolYear)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  if (pc.expiresAt && Date.now() > pc.expiresAt) return { ok:false, status:'failed', errorType:'validation', message:'Confirmation expiree. Nouvelle preparation requise.', expired: true };
  if (pc.preparedRole && pc.preparedRole !== __role) return { ok:false, status:'failed', errorType:'permission', message:'Permissions changees depuis la preparation. Nouvelle preparation requise.' };
  if (pc.preparedSchoolId != null && String(pc.preparedSchoolId) !== String(currentSchool)) return { ok:false, status:'failed', errorType:'permission', message:'Perimetre ecole change depuis la preparation. Nouvelle preparation requise.' };
  if (pc.preparedClassId != null && String(pc.preparedClassId) !== String(currentClass) && __role === 'titulaire') return { ok:false, status:'failed', errorType:'permission', message:'Perimetre classe change depuis la preparation. Nouvelle preparation requise.' };
  if (pc.preparedYear != null && String(pc.preparedYear) !== String(currentYear)) return { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire changee depuis la preparation. Nouvelle preparation requise.' };
  const { operation, table, target, values, filters } = pc;
  const tb = table || 'students';
  if (SPECIALIZED_MODULE_TABLES.has(tb)) return { ok:false, status:'failed', errorType:'permission', message:'Module specialise : utiliser les outils dedies (mutuelle/examens).' };
  const op = String(operation || 'insert').toLowerCase();
  let insertedId = null;
  try {
    if (op === 'delete') {
      let q = ctx.supabase.from(tb).delete();
      if (target && target.id) q = q.eq('id', target.id);
      else if (filters) for (const [k,v] of Object.entries(filters)) q = q.eq(k, v);
      await q;
    } else if (op === 'update') {
      let q = ctx.supabase.from(tb).update(values || {});
      if (target && target.id) q = q.eq('id', target.id);
      else if (filters) for (const [k,v] of Object.entries(filters)) q = q.eq(k, v);
      await q;
    } else {
      const res = await ctx.supabase.from(tb).insert(values || {}).select().single();
      if (res && res.data && res.data.id) insertedId = res.data.id;
      if (res && res.error) throw res.error;
    }
  } catch (e) {
    return { ok:false, status:'failed', errorType:'database', message:'Erreur ecriture : ' + (e && e.message ? e.message : e) };
  }
  // verification
  if (op === 'delete') {
    if (target && target.id) {
      const stillThere = await verifyExists(ctx, tb, { id: target.id });
      if (stillThere) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : ${target.id} toujours present.` };
    }
  } else if (op === 'update') {
    if (target && target.id) {
      const exists = await verifyExists(ctx, tb, { id: target.id });
      if (!exists) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : cible introuvable.` };
    }
  } else {
    if (insertedId) {
      const exists = await verifyExists(ctx, tb, { id: insertedId });
      if (!exists) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : enregistrement non verifie.` };
    }
  }
  if (ctx.render) ctx.render();
  return { ok:true, status:'verified', message:`${op === 'insert' ? 'Ajout' : op === 'update' ? 'Modification' : 'Suppression'} effectue sur ${tableLabelFr(tb)}.` };
}

export async function confirmUniversalWrite(pc, ctx) {
  const currentRole = (ctx.state.profile || {}).role || '';
  const currentSchool = (ctx.state.profile || {}).school_id || (ctx.state.profile || {}).ecole_id || null;
  const currentClass = (ctx.state.profile || {}).class_id || (ctx.state.profile || {}).classe_id || null;
  const currentYear = ctx.state.activeSchoolYear || null;
  if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  // expired confirmation
  if (pc.expiresAt && Date.now() > pc.expiresAt) {
    const r = { ok:false, status:'failed', errorType:'validation', message:'Confirmation expiree. Nouvelle preparation requise.', expired: true };
    await recordAudit(ctx, { table: pc.table, operation: pc.operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, status: 'expired', errorType: 'validation', metadata: { reason: 'expired' } });
    return r;
  }
  // permission change detection
  if (pc.preparedRole && pc.preparedRole !== currentRole) {
    const r = { ok:false, status:'failed', errorType:'permission', message:'Permissions changees depuis la preparation. Nouvelle preparation requise.' };
    await recordAudit(ctx, { table: pc.table, operation: pc.operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'permission', metadata: { reason: 'permission_changed' } });
    return r;
  }
  // scope change detection
  if (pc.preparedSchoolId != null && String(pc.preparedSchoolId) !== String(currentSchool) ) {
    const r = { ok:false, status:'failed', errorType:'permission', message:'Perimetre ecole change depuis la preparation. Nouvelle preparation requise.' };
    await recordAudit(ctx, { table: pc.table, operation: pc.operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'permission', metadata: { reason: 'school_scope_changed' } });
    return r;
  }
  if (pc.preparedClassId != null && String(pc.preparedClassId) !== String(currentClass) && currentRole === 'titulaire') {
    const r = { ok:false, status:'failed', errorType:'permission', message:'Perimetre classe change depuis la preparation. Nouvelle preparation requise.' };
    await recordAudit(ctx, { table: pc.table, operation: pc.operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'permission', metadata: { reason: 'class_scope_changed' } });
    return r;
  }
  if (pc.preparedYear != null && String(pc.preparedYear) !== String(currentYear)) {
    const r = { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire changee depuis la preparation. Nouvelle preparation requise.' };
    await recordAudit(ctx, { table: pc.table, operation: pc.operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'permission', metadata: { reason: 'year_changed' } });
    return r;
  }
  const operation = String(pc.operation || 'insert').toLowerCase();
  const table = pc.table;
  if (!isKnownTable(table)) return { ok:false, status:'failed', errorType:'validation', message:`Table inconnue: ${table}.` };
  if (SPECIALIZED_MODULE_TABLES.has(table)) {
    const r = { ok:false, status:'failed', errorType:'permission', message:'Module specialise : utiliser les outils dedies (mutuelle/examens).' };
    await recordAudit(ctx, { table, operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'permission', metadata: { reason: 'specialized_module' } });
    return r;
  }
  const values = pc.values;
  const targetIds = pc.targetIds || [];
  // re-fetch current targets
  let current = [];
  if (operation !== 'insert') {
    for (const iid of targetIds) {
      const rows = await queryTable(ctx, table, { id: iid });
      if (rows.length) current.push(rows[0]);
    }
    if (!current.length) {
      const r = { ok:false, status:'failed', errorType:'validation', message:'Cibles introuvables.' };
      await recordAudit(ctx, { table, operation, targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'validation', metadata: { reason: 'targets_not_found' } });
      return r;
    }
    for (const r of current) {
      if (!scopeAllowedUniversal(ctx, table, r)) {
        const rr = { ok:false, status:'failed', errorType:'permission', message:'Operation hors perimetre autorise.' };
        await recordAudit(ctx, { table, operation, targetIds, before: pc.before || pc.snapshot, status: 'failed', errorType: 'permission', metadata: { reason: 'scope_denied' } });
        return rr;
      }
    }
  }
  // check data changes since preview (relevant columns only)
  if (operation !== 'insert' && pc.snapshot && pc.snapshot.length === current.length) {
    const changed = pc.snapshot.some((s, i) => rowsDifferRelevant(s, current[i]));
    if (changed) {
      const newPending = { ...pc, targets: current.map(r => ({ id: r.id })), targetIds: current.map(r => r.id), snapshot: current.map(r => ({ ...r })), before: current.map(r => ({ ...r })), preparedRole: currentRole, preparedSchoolId: currentSchool, preparedClassId: currentClass, preparedYear: currentYear, expiresAt: Date.now() + 5*60*1000 };
      const r = { ok:false, requiresConfirmation:true, pending: newPending, status:'uncertain', errorType:'verification', message:`Donnees changees depuis l apercu. Nouvel apercu : ${current.length} enregistrement(s) — ${tableLabelFr(table)}. → [ Valider ] | [ Annuler ]` };
      await recordAudit(ctx, { table, operation, targetIds: pc.targetIds, before: pc.before || pc.snapshot, after: current, status: 'revalidation_required', errorType: 'verification' });
      return r;
    }
  }
  // duplicate prevention for inserts
  if (operation === 'insert') {
    const payload = Array.isArray(values) ? values : [values || {}];
    for (const v of payload) {
      const filters = {};
      for (const [k, val] of Object.entries(v || {})) {
        if (!VOLATILE_COLUMNS.has(k) && val != null) filters[k] = val;
      }
      // scope filters already in values
      if (Object.keys(filters).length) {
        const existing = await queryTable(ctx, table, filters);
        if (existing.length) {
          const r = { ok:false, status:'failed', errorType:'validation', message:'Doublon detecte : enregistrement deja existant.' };
          await recordAudit(ctx, { table, operation, before: null, after: v, status: 'failed', errorType: 'validation', metadata: { reason: 'duplicate' } });
          return r;
        }
      }
    }
  }
  // execute
  let insertedIds = [];
  let executedIds = [];
  try {
    if (operation === 'delete') {
      for (const iid of targetIds) {
        let q = ctx.supabase.from(table).delete();
        q = q.eq('id', iid);
        await q;
        executedIds.push(iid);
      }
    } else if (operation === 'update') {
      for (const iid of targetIds) {
        let q = ctx.supabase.from(table).update(values || {});
        q = q.eq('id', iid);
        await q;
        executedIds.push(iid);
      }
    } else {
      const payload = Array.isArray(values) ? values : [values || {}];
      const res = await ctx.supabase.from(table).insert(payload).select();
      const data = res && res.data ? res.data : null;
      if (Array.isArray(data)) data.forEach(r => { if (r && r.id) insertedIds.push(r.id); });
      else if (data && data.id) insertedIds.push(data.id);
      if (res && res.error) throw res.error;
    }
  } catch (e) {
    const r = { ok:false, status:'failed', errorType:'database', message:'Erreur ecriture : ' + (e && e.message ? e.message : e) + (executedIds.length ? ` Operation partielle (${executedIds.length} enregistrement(s)).` : '') };
    await recordAudit(ctx, { table, operation, targetIds, before: pc.before || pc.snapshot, after: null, status: 'failed', errorType: 'database', metadata: { executedIds, partial: executedIds.length > 0 && executedIds.length < targetIds.length } });
    return r;
  }
  // verify
  if (operation === 'delete') {
    for (const iid of targetIds) {
      const still = await verifyExists(ctx, table, { id: iid });
      if (still) {
        const r = { ok:false, status:'uncertain', errorType:'verification', message:'Ecriture incertaine : une cible reste present.' };
        await recordAudit(ctx, { table, operation, targetIds, before: pc.before || pc.snapshot, after: null, status: 'uncertain', errorType: 'verification', metadata: { unverified: iid } });
        return r;
      }
    }
  } else if (operation === 'update') {
    for (const iid of targetIds) {
      const exists = await verifyExists(ctx, table, { id: iid });
      if (!exists) {
        const r = { ok:false, status:'uncertain', errorType:'verification', message:'Ecriture incertaine : cible introuvable.' };
        await recordAudit(ctx, { table, operation, targetIds, before: pc.before || pc.snapshot, after: null, status: 'uncertain', errorType: 'verification', metadata: { unverified: iid } });
        return r;
      }
    }
    // verify values applied if possible
    if (values && Object.keys(values).length) {
      for (const iid of targetIds) {
        const rows = await queryTable(ctx, table, { id: iid });
        if (rows.length) {
          const row = rows[0];
          for (const [k, v] of Object.entries(values)) {
            if (row[k] != null && String(row[k]) !== String(v)) {
              const r = { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : valeur non verifiee pour ${k}.` };
              await recordAudit(ctx, { table, operation, targetIds, before: pc.before || pc.snapshot, after: row, status: 'uncertain', errorType: 'verification', metadata: { column: k } });
              return r;
            }
          }
        }
      }
    }
  } else {
    for (const iid of insertedIds) {
      const exists = await verifyExists(ctx, table, { id: iid });
      if (!exists) {
        const r = { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : enregistrement non verifie.` };
        await recordAudit(ctx, { table, operation, targetIds: insertedIds, before: null, after: null, status: 'uncertain', errorType: 'verification' });
        return r;
      }
    }
  }
  // after summary
  let afterSummary = null;
  if (operation !== 'insert') {
    const afterRows = [];
    for (const iid of targetIds) {
      const rows = await queryTable(ctx, table, { id: iid });
      if (rows.length) afterRows.push(rows[0]);
    }
    afterSummary = afterRows.length ? (afterRows.length === 1 ? afterRows[0] : afterRows) : null;
  } else {
    const afterRows = [];
    for (const iid of insertedIds) {
      const rows = await queryTable(ctx, table, { id: iid });
      if (rows.length) afterRows.push(rows[0]);
    }
    afterSummary = afterRows.length ? (afterRows.length === 1 ? afterRows[0] : afterRows) : null;
  }
  await recordAudit(ctx, { table, operation, targetIds: operation === 'insert' ? insertedIds : targetIds, before: pc.before || pc.snapshot, after: afterSummary, status: 'verified', errorType: null, metadata: { count: operation === 'insert' ? insertedIds.length : targetIds.length } });
  if (ctx.render) ctx.render();
  return { ok:true, status:'verified', message:`Opération effectue sur ${tableLabelFr(table)} (${operation === 'insert' ? insertedIds.length : targetIds.length} enregistrement(s)).` };
}

/**
 * Validation d'une activation / desactivation de l'Assistant IA (super_admin).
 * Appelle la RPC admin_toggle_assistant / admin_toggle_school_assistant,
 * avec repli update direct + relecture de verification.
 */
export async function confirmAssistantAccess(pc, ctx) {
  const currentRole = normalizeRole((ctx.state.profile || {}).role || '');
  if (currentRole !== 'super_admin') {
    return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : reserve au super administrateur.' };
  }
  if (pc.expiresAt && Date.now() > pc.expiresAt) {
    return { ok:false, status:'failed', errorType:'validation', message:'Confirmation expiree. Nouvelle demande requise.', expired: true };
  }
  const type = pc.targetType === 'school' ? 'school' : 'profile';
  const table = type === 'school' ? 'schools' : 'profiles';
  const enabled = !!pc.enabled;
  let rpcError = null;
  let usedFallback = false;
  try {
    const rpcName = type === 'school' ? 'admin_toggle_school_assistant' : 'admin_toggle_assistant';
    const rpcArgs = type === 'school' ? { target_school_id: pc.id, enabled } : { target_user_id: pc.id, enabled };
    const rpcRes = typeof ctx.supabase.rpc === 'function' ? await ctx.supabase.rpc(rpcName, rpcArgs) : { error: { message: 'RPC indisponible' } };
    if (rpcRes && rpcRes.error) rpcError = rpcRes.error;
  } catch (e) {
    rpcError = e;
  }
  if (rpcError) {
    usedFallback = true;
    try {
      const { error } = await ctx.supabase.from(table).update({ assistant_enabled: enabled }).eq('id', pc.id);
      if (error) {
        await recordAudit(ctx, { table, operation:'update', targetIds:[pc.id], before: pc.before || null, after: { assistant_enabled: enabled }, status:'failed', errorType:'database', metadata: { assistant_enabled: enabled } });
        return { ok:false, status:'failed', errorType:'database', message:'Erreur modification acces assistant : ' + error.message };
      }
    } catch (e) {
      await recordAudit(ctx, { table, operation:'update', targetIds:[pc.id], before: pc.before || null, after: { assistant_enabled: enabled }, status:'failed', errorType:'database', metadata: { assistant_enabled: enabled } });
      return { ok:false, status:'failed', errorType:'database', message:'Erreur modification acces assistant : ' + (e && e.message ? e.message : e) };
    }
  }
  // Relecture de verification
  let verified = false;
  try {
    const rows = await queryTable(ctx, table, { id: pc.id });
    const row = rows && rows[0];
    if (row) {
      const v = row.assistant_enabled;
      const isOn = v === true || v === 'true' || v === 1;
      verified = enabled ? isOn : !isOn;
    }
  } catch (_) {}
  if (!verified) {
    await recordAudit(ctx, { table, operation:'update', targetIds:[pc.id], before: pc.before || null, after: { assistant_enabled: enabled }, status:'uncertain', errorType:'verification', metadata: { assistant_enabled: enabled, fallback: usedFallback } });
    return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : assistant non verifie pour ${pc.name}.` };
  }
  await recordAudit(ctx, { table, operation:'update', targetIds:[pc.id], before: pc.before || null, after: { assistant_enabled: enabled }, status:'verified', metadata: { assistant_enabled: enabled, fallback: usedFallback } });
  try { if (ctx.render) ctx.render(); } catch (_) {}
  return { ok:true, status:'verified', message:`Assistant IA ${enabled ? 'activé' : 'masqué'} pour ${pc.name}.` };
}

/**
 * Validation de l'activation d'un compte en attente (est_actif = true, sans suspension).
 * Relecture de verification obligatoire avant de declarer le succes.
 */
export async function confirmAccountAccess(pc, ctx) {
  const currentRole = normalizeRole((ctx.state.profile || {}).role || '');
  if (currentRole !== 'super_admin') {
    return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : reserve au super administrateur.' };
  }
  if (pc.expiresAt && Date.now() > pc.expiresAt) {
    return { ok:false, status:'failed', errorType:'validation', message:'Confirmation expiree. Nouvelle demande requise.', expired: true };
  }
  try {
    const { error } = await ctx.supabase.from('profiles').update({ est_actif: true }).eq('id', pc.id);
    if (error) {
      await recordAudit(ctx, { table:'profiles', operation:'update', targetIds:[pc.id], before: pc.before || null, after: { est_actif: true }, status:'failed', errorType:'database' });
      return { ok:false, status:'failed', errorType:'database', message:'Erreur activation du compte : ' + error.message };
    }
  } catch (e) {
    await recordAudit(ctx, { table:'profiles', operation:'update', targetIds:[pc.id], before: pc.before || null, after: { est_actif: true }, status:'failed', errorType:'database' });
    return { ok:false, status:'failed', errorType:'database', message:'Erreur activation du compte : ' + (e && e.message ? e.message : e) };
  }
  let row = null;
  try {
    const rows = await queryTable(ctx, 'profiles', { id: pc.id });
    row = rows && rows[0];
  } catch (_) {}
  if (!row) {
    try {
      const { data } = await ctx.supabase.from('profiles').select('*').eq('id', pc.id);
      row = Array.isArray(data) ? data[0] : (data || null);
    } catch (_) {}
  }
  const verified = !!row && (row.est_actif === true || row.est_actif === 'true' || row.est_actif === 1 || row.est_actif === '1');
  if (!verified) {
    await recordAudit(ctx, { table:'profiles', operation:'update', targetIds:[pc.id], before: pc.before || null, after: { est_actif: true }, status:'uncertain', errorType:'verification' });
    return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : compte de ${pc.name} non active (est_actif non verifie).` };
  }
  await recordAudit(ctx, { table:'profiles', operation:'update', targetIds:[pc.id], before: pc.before || null, after: { est_actif: true }, status:'verified', metadata: { est_actif: true } });
  try { if (ctx.render) ctx.render(); } catch (_) {}
  return { ok:true, status:'verified', message:`Compte de ${pc.name} activé : accès accordé (est_actif = true).` };
}

/** Pointage groupe de plusieurs absences (carte unique, ecriture conforme dans presences). */
export async function confirmPointerAbsencesGroupees(pc, ctx) {
  if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  if (pc.expiresAt && Date.now() > pc.expiresAt) {
    return { ok:false, status:'failed', errorType:'validation', message:'Confirmation expiree. Nouvelle demande requise.', expired: true };
  }
  const cid = classId(ctx);
  const sid = schoolId(ctx);
  const today = new Date().toISOString().slice(0, 10);
  const demi = pc.demi || 'matin';
  const done = [];
  const uncertain = [];
  for (const el of (pc.eleves || [])) {
    const payload = {
      classe_id: cid, ecole_id: sid,
      eleve_id: el.id, date_jour: today, demi_journee: demi,
      statut: 'absent', mois: new Date().toLocaleString('fr-FR', { month:'long' })
    };
    try {
      const { data, error } = await ctx.supabase.from('presences').insert(payload).select().single();
      if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur pointage : ' + error.message };
      const verified = data && data.id ? await verifyExists(ctx, 'presences', { id: data.id }) : await verifyExists(ctx, 'presences', { eleve_id: el.id, date_jour: today });
      if (verified) done.push(el.name); else uncertain.push(el.name);
    } catch (e) {
      return { ok:false, status:'failed', errorType:'database', message:'Erreur pointage : ' + (e && e.message ? e.message : e) };
    }
  }
  if (uncertain.length) {
    await recordAudit(ctx, { table:'presences', operation:'insert', targetIds:(pc.eleves || []).map(e => e.id), status:'uncertain', errorType:'verification', metadata: { demi } });
    try { if (ctx.render) ctx.render(); } catch (_) {}
    return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : ${uncertain.join(', ')} non verifie(s).` };
  }
  await recordAudit(ctx, { table:'presences', operation:'insert', targetIds:(pc.eleves || []).map(e => e.id), after: { eleves: done, demi }, status:'verified', metadata: { demi, count: done.length } });
  try { if (ctx.render) ctx.render(); } catch (_) {}
  return { ok:true, status:'verified', message:`${done.join(', ')} pointés absents (${demi}).` };
}

/** Validation des notes groupees : apercu deja valide, ecriture + verification. */
export async function confirmSaisirNotesGroupees(pc, ctx) {
  if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  if (pc.expiresAt && Date.now() > pc.expiresAt) {
    return { ok:false, status:'failed', errorType:'validation', message:'Confirmation expiree. Nouvelle demande requise.', expired: true };
  }
  const term = Number(pc.term) || 1;
  const cid = classId(ctx);
  const written = [];
  const failed = [];
  for (const it of (pc.items || [])) {
    const payload = {
      eleve_id: it.studentId, student_id: it.studentId,
      matiere_id: it.subjectId, subject_id: it.subjectId,
      trimestre: term, term, note: Number(it.note), valeur: Number(it.note),
      classe_id: cid, class_id: cid
    };
    try {
      try { await ctx.supabase.from('notes').delete().eq('eleve_id', it.studentId).eq('matiere_id', it.subjectId).eq('trimestre', term); } catch (_) {}
      const { data, error } = await ctx.supabase.from('notes').insert(payload).select().single();
      if (error) { failed.push(`${it.subjectName}: ${error.message}`); continue; }
      const verified = data && data.id ? await verifyExists(ctx, 'notes', { id: data.id }) : await verifyExists(ctx, 'notes', { eleve_id: it.studentId, matiere_id: it.subjectId, trimestre: term });
      if (!verified) failed.push(`${it.studentName} ${it.subjectName}: non verifie`);
      else written.push(`${it.studentName} ${it.subjectName} ${it.note}`);
    } catch (e) {
      failed.push(`${it.studentName} ${it.subjectName}: ${e && e.message ? e.message : e}`);
    }
  }
  const auditAfter = { notes: (pc.items || []).map(it => ({ eleve: it.studentName, matiere: it.subjectName, note: it.note })), term };
  if (failed.length) {
    await recordAudit(ctx, { table:'notes', operation:'insert', targetIds:(pc.items || []).map(it => it.studentId), after: auditAfter, status:'uncertain', errorType:'verification', metadata: { term, count: written.length } });
    try { if (ctx.render) ctx.render(); } catch (_) {}
    return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : ${failed.join('; ')}.` };
  }
  await recordAudit(ctx, { table:'notes', operation:'insert', targetIds:(pc.items || []).map(it => it.studentId), after: auditAfter, status:'verified', metadata: { term, count: written.length } });
  ctx.state.assistantMemory = ctx.state.assistantMemory || {};
  ctx.state.assistantMemory.lastTerm = term;
  try { if (ctx.render) ctx.render(); } catch (_) {}
  return { ok:true, status:'verified', message:`Notes enregistrées (T${term}) : ${written.join(' ; ')}.` };
}

export function createSchoolTools({ state, supabase, render }) {
  const ctx = { state, supabase, render };

  const tools = [
    {
      name: 'naviguer',
      description: 'Changer de vue/onglet ou ouvrir un ecran par son nom (clic reel).',
      params: { view: 'string?', screen: 'string?' },
      run: async ({ view, screen }) => {
        // Ouverture reelle : vocabulaire + phonetique + clic DOM.
        if (screen) return openOrClickUiElement(screen, ctx);
        const allowed = ['titulaire','directeur','encadreur','chef-ceb','chef-personnel','statisticien','responsable-examens','admin-principal','dashboard','agent-bureau-ceb'];
        const v = String(view || '').toLowerCase();
        const map = { 'registre':'titulaire', 'cahier':'titulaire', 'notes':'titulaire', 'bulletins':'titulaire', 'bilan':'titulaire', 'fin':'titulaire', 'examens':'titulaire', 'effectifs':'directeur', 'agents':'chef-personnel', 'mutuelle':'chef-ceb', 'admin':'admin-principal', 'statistiques':'statisticien', 'fiche synthese':'titulaire', 'synthese':'titulaire', 'proposition':'titulaire' };
        const target = allowed.includes(v) ? v : (map[v] || null);
        if (!target) return { ok:false, message:'Vue inconnue.' };
        const role = (ctx.state.profile || {}).role || '';
        if (!canAccessView(role, target)) {
          return { ok:false, status:'failed', errorType:'permission', message:`Acces refuse : la vue ${target} n est pas disponible pour le profil ${roleLabelFr(role)}.` };
        }
        state.view = target;
        if (render) render();
        return { ok:true, opened:true, view: target, message:`J'ai ouvert le module ${target}.` };
      }
    },
    {
      name: 'scanner_interface',
      description: 'Scanner l interface active et lister onglets/boutons/champs/tableaux.',
      params: {},
      run: async () => {
        const items = scanCurrentInterface();
        return { ok:true, message: `Interface analysee : ${items.length} elements disponibles.` };
      }
    },
    {
      name: 'cliquer_element_ui',
      description: 'Cliquer/ouvrir un element de l interface par son texte.',
      params: { query: 'string' },
      run: async ({ query }) => openOrClickUiElement(query, ctx)
    },
    {
      name: 'compter_donnees',
      description: 'Compter ou lister les ecoles, notes, eleves, classes, utilisateurs ou presences (comptage SQL exact).',
      params: { entity: 'string', table: 'string?', liste: 'boolean?', ecole: 'string?', schoolId: 'string?', count: 'string?', filters: 'object?' },
      run: async ({ entity, table, liste, ecole, schoolId: schoolIdValue, count: countMode, filters }) => {
        const normRole = normalizeRole(role(ctx));
        const globalScope = normRole === 'super_admin' || normRole === 'chef_ceb';
        let target = String(table || entity || 'schools').toLowerCase();
        if (target === 'eleves') target = 'students';
        if (target === 'utilisateurs') target = 'profiles';
        if (target === 'ecoles') target = 'schools';
        if (target === 'classes') target = 'classes';
        if (target === 'notes') target = 'notes';
        if (target === 'presences') target = 'presences';
        if (target === 'profiles' && normRole !== 'super_admin') {
          return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : seul le super administrateur peut consulter les comptes.' };
        }
        const configs = {
          schools: { table: 'schools', label: 'Écoles', columns: 'id,name,nom,directeur_nom,director_name,directeur_telephone,telephone,assistant_enabled' },
          notes: { table: 'notes', label: 'Notes enregistrées', columns: 'id,eleve_id,matiere_id,trimestre,classe_id,class_id,school_id,ecole_id' },
          classes: { table: 'classes', label: 'Classes', columns: 'id,name,nom,school_id,ecole_id' },
          profiles: { table: 'profiles', label: 'Utilisateurs', columns: 'id,full_name,nom,prenom,role,identifiant,matricule,school_id,ecole_id,ecole_nom,classe_tenue,assistant_enabled' },
          students: { table: 'students', label: 'Élèves', columns: 'id,full_name,nom,prenom,gender,status,class_id,classe_id,school_id,ecole_id' },
          presences: { table: 'presences', label: 'Présences', columns: 'id,eleve_id,classe_id,ecole_id,date_jour,demi_journee,statut,mois' }
        };
        // Table du catalogue hors des 6 entites historiques : comptage SQL exact universel.
        if (!configs[target] && isKnownTable(target)) {
          const exact = await countTable(ctx, target, filters || {});
          const n = exact != null ? exact : 0;
          return { ok:true, message: `${tableLabelFr(target)} : ${n}.`, count: 'exact', data: { count: n } };
        }
        const config = configs[target];
        if (!config) return { ok:false, status:'failed', errorType:'validation', message:'Entite inconnue. Utilise : ecoles, notes, eleves, classes, utilisateurs ou presences.' };
        const sid = schoolId(ctx);
        const cid = classId(ctx);

        // ---- Utilisateurs d'une ecole precise (par ID ou par nom) ----
        if (target === 'profiles') {
          const rows = await queryTable(ctx, 'profiles', {}, { columns: config.columns });
          if (schoolIdValue || ecole) {
            let sch = null;
            if (schoolIdValue) {
              const schools = await queryTable(ctx, 'schools', {});
              sch = schools.find(s => String(s.id) === String(schoolIdValue)) || null;
            } else {
              const resS = await resolveSchoolByName(ctx, ecole);
              if (resS.ambiguous) {
                return { ok:false, requiresClarification:true, candidates: resS.candidates, field:'cible', message:`Plusieurs ecoles correspondent : ${resS.candidates.map(c => schoolName(c) || 'École').join(', ')}. Precise laquelle.` };
              }
              sch = resS.school;
            }
            if (!sch) return { ok:false, status:'failed', errorType:'validation', message:`Ecole introuvable : ${ecole || '?'}.` };
            const schName = schoolName(sch);
            const schNorm = normalizeText(schName);
            const filtered = rows.filter(row => {
              const rs = row.school_id != null ? row.school_id : row.ecole_id;
              if (rs != null && String(rs) === String(sch.id)) return true;
              if (rs == null && row.ecole_nom && schNorm && normalizeText(row.ecole_nom).includes(schNorm)) return true;
              return false;
            });
            const exact = await countTable(ctx, 'profiles', { school_id: sch.id });
            const count = Math.max(filtered.length, exact != null ? exact : 0);
            const schoolLabel = /^(ecole|école)\b/i.test(schName) ? schName : `l'école ${schName}`;
            let msg = `Utilisateurs de ${schoolLabel} : ${count}.`;
            const cards = filtered.slice(0, 40).map(row => {
              const name = entityLabel(row) || 'Utilisateur';
              const rl = roleLabelFr(row.role);
              const sub = [rl, schName, row.classe_tenue || ''].filter(Boolean).join(' — ');
              return { type: 'profile', tool: 'lire_table', id: row.id, label: name, table: 'profiles', title: name, subtitle: sub, badge: rl, tone: ROLE_TONES[normalizeRole(row.role)] || 'blue' };
            });
            return { ok:true, message: msg, cards: cards.length ? cards : undefined };
          }
          const exact = await countTable(ctx, 'profiles', {});
          const count = exact != null ? exact : rows.length;
          let msg = `Utilisateurs : ${count}.`;
          const names = rows.map(row => entityLabel(row)).filter(Boolean);
          if (liste && names.length) msg += ' ' + names.slice(0, 50).join(', ') + (names.length > 50 ? ` ... (${names.length - 50} autres)` : '') + '.';
          let cards = null;
          if (liste && rows.length) {
            const schoolNamesById = {};
            try {
              const sc = await queryTable(ctx, 'schools', {});
              sc.forEach(s => { schoolNamesById[String(s.id)] = schoolName(s); });
            } catch (_) {}
            cards = rows.slice(0, 40).map(row => {
              const name = entityLabel(row) || 'Utilisateur';
              const rl = roleLabelFr(row.role);
              const rs = row.school_id != null ? row.school_id : row.ecole_id;
              const sch = row.ecole_nom || schoolNamesById[String(rs)] || '';
              const sub = [rl, sch, row.classe_tenue || ''].filter(Boolean).join(' — ');
              return { type: 'profile', title: name, subtitle: sub, badge: rl, tone: ROLE_TONES[normalizeRole(row.role)] || 'blue' };
            });
          }
          return { ok:true, message: msg, cards: cards || undefined };
        }

        // ---- Comptage SQL exact des autres tables ----
        let filterVariants = null;
        if (target === 'schools') {
          filterVariants = globalScope ? [{}] : (sid ? [{ id: sid }] : null);
        } else if (target === 'classes') {
          // Classes actives : is_active si la colonne existe, sinon annee scolaire active.
          const sample = await queryTable(ctx, 'classes', {}, { columns: 'id,is_active,school_year,annee_scolaire,school_id,ecole_id' });
          const hasIsActive = sample.some(r => r.is_active === true || r.is_active === false || typeof r.is_active === 'string' || typeof r.is_active === 'number');
          const hasSchoolYear = sample.some(r => typeof r.school_year === 'string' && r.school_year);
          const hasAnnee = sample.some(r => typeof r.annee_scolaire === 'string' && r.annee_scolaire);
          const activeYear = ctx.state.activeSchoolYear || '2026-2027';
          const activeFilter = hasIsActive ? { is_active: true } : (hasSchoolYear ? { school_year: activeYear } : (hasAnnee ? { annee_scolaire: activeYear } : null));
          if (globalScope) {
            filterVariants = activeFilter ? [activeFilter] : [{}];
          } else if (sid) {
            filterVariants = [{ school_id: sid }, { ecole_id: sid }].map(b => activeFilter ? { ...b, ...activeFilter } : b);
          } else {
            filterVariants = null;
          }
        } else if (normRole === 'titulaire' && cid) {
          filterVariants = [{ class_id: cid }, { classe_id: cid }];
        } else if (globalScope) {
          filterVariants = [{}];
        } else if (sid) {
          filterVariants = [{ school_id: sid }, { ecole_id: sid }];
        }
        let count = 0;
        if (filterVariants) {
          for (const f of filterVariants) {
            const n = await countTable(ctx, config.table, f);
            if (n != null && n > count) count = n;
          }
        }
        let msg = `${config.label} : ${count}.`;
        let cards = null;
        if (target === 'schools' && liste) {
          const rows = await queryTable(ctx, 'schools', {}, { columns: config.columns });
          const scoped = globalScope ? rows : rows.filter(row => !sid || String(row.id) === String(sid));
          const names = scoped.map(row => schoolName(row)).filter(Boolean);
          if (names.length) msg += ' ' + names.slice(0, 50).join(', ') + (names.length > 50 ? ` ... (${names.length - 50} autres)` : '') + '.';
          if (scoped.length) {
            cards = scoped.slice(0, 40).map(s => {
              const dir = s.directeur_nom || s.director_name || '';
              const on = s.assistant_enabled === true || s.assistant_enabled === 'true';
              return { type: 'school', title: schoolName(s) || 'École', subtitle: dir ? `Directeur : ${dir}` : 'École de la CEB', badge: on ? 'Assistant activé' : 'École', tone: on ? 'green' : 'blue' };
            });
          }
        }
        return { ok:true, message: msg, cards: cards || undefined };
      }
    },
    {
      name: 'compter_eleves',
      description: 'Compter les élèves EDF et élèves ESH (classe, ecole ou global) : total, garcons, filles.',
      params: { filtre: 'string?', sexe: 'string?' },
      run: async ({ filtre, sexe }) => {
        // Normaliser sexe en filtre si besoin
        if (sexe === 'F' && !filtre) filtre = 'filles';
        if (sexe === 'M' && !filtre) filtre = 'garcons';
        const normRole = normalizeRole(role(ctx));
        const globalScope = normRole === 'super_admin' || normRole === 'chef_ceb';
        const cid = classId(ctx);
        const sid = schoolId(ctx);
        let total = 0, boys = 0, girls = 0, edi = 0, hand = 0;
        if (cid) {
          const students = await fetchStudents(ctx);
          const active = students.filter(s => s.status !== 'A');
          boys = active.filter(s => s.gender === 'M').length;
          girls = active.filter(s => s.gender === 'F').length;
          edi = active.filter(s => s.edi).length;
          hand = active.filter(s => s.handicap).length;
          total = active.length;
        } else if (globalScope || sid) {
          const variantsFor = (extra) => {
            if (globalScope) return [{ ...extra }];
            return [{ ...extra, school_id: sid }, { ...extra, ecole_id: sid }];
          };
          const c = async (extra) => countMax(ctx, 'students', variantsFor(extra));
          const archived = await c({ status: 'A' });
          total = Math.max(0, (await c({})) - archived);
          boys = Math.max(0, (await c({ gender: 'M' })) - (await c({ gender: 'M', status: 'A' })));
          girls = Math.max(0, (await c({ gender: 'F' })) - (await c({ gender: 'F', status: 'A' })));
          edi = await c({ edi: true });
          hand = await c({ handicap: true });
        }
        const className = (ctx.state && ctx.state.profile && (ctx.state.profile.classe_tenue || ctx.state.profile.classe || ctx.state.profile.class_name)) || '';
        let msg;
        if (filtre === 'EDF') msg = `Élèves EDF : ${edi}.`;
        else if (filtre === 'ESH') msg = `Élèves ESH : ${hand}.`;
        else if (filtre === 'garcons') msg = `Garçons : ${boys}.`;
        else if (filtre === 'filles') msg = `Filles : ${girls}.`;
        else {
          msg = `Effectif inscrit : ${total} élèves (${boys} garçons, ${girls} filles). ${edi} élèves EDF, ${hand} élèves ESH.`;
        }
        return { ok:true, message: msg, data: { total, garcons: boys, filles: girls, edf: edi, esh: hand, edi, handicap: hand } };
      }
    },
    {
      name: 'rechercher_eleve',
      description: 'Trouver un eleve par nom ou par rang (premier, deuxieme...).',
      params: { query: 'string' },
      run: async ({ query }) => {
        const students = await fetchStudents(ctx);
        const sorted = sortStudents(students.slice());
        const resolution = findStudentResolution(sorted, query);
        if (resolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: resolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${resolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = resolution.student;
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        ctx.state.assistantMemory = ctx.state.assistantMemory || {};
        ctx.state.assistantMemory.lastStudent = s;
        return { ok:true, message:`Eleve trouve : ${s.full_name || (s.nom+' '+s.prenom)} (${s.gender === 'M' ? 'garcon' : 'fille'}).`, data: s };
      }
    },
    {
      name: 'ajouter_eleve',
      description: 'Ajouter un eleve dans la classe.',
      params: { nom: 'string', prenom: 'string', genre: 'M|F', status: 'string?' },
      run: async ({ nom, prenom, genre, status }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        if (!cid) return { ok:false, status:'failed', errorType:'validation', message:'Aucune classe selectionnee.' };
        if (!nom) return { ok:false, status:'failed', errorType:'validation', message:'Nom manquant.' };
        const payload = { class_id: cid, school_id: sid, full_name: `${nom} ${prenom}`.trim(), nom, prenom, gender: genre === 'F' ? 'F' : 'M', status: status || 'Nouveau' };
        payload.classe_id = cid; payload.ecole_id = sid;
        const { data, error } = await ctx.supabase.from('students').insert(payload).select().single();
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur ajout eleve : ' + error.message };
        // verification post-operation
        const verified = data && data.id ? await verifyExists(ctx, 'students', { id: data.id }) : await verifyExists(ctx, 'students', { full_name: payload.full_name });
        if (!verified) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : eleve ${nom} ${prenom} non retrouve apres enregistrement.` };
        if (render) render();
        return { ok:true, status:'verified', message:`Eleve ${nom} ${prenom} ajoute.` , data };
      }
    },
    {
      name: 'supprimer_eleve',
      description: 'Supprimer un eleve (confirmation requise).',
      params: { query: 'string' },
      run: async ({ query }) => {
        const students = await fetchStudents(ctx);
        const studentResolution = findStudentResolution(students, query);
        if (studentResolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: studentResolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${studentResolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = studentResolution.student;
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        return { ok:false, requiresConfirmation:true, pending: { type:'delete_student', id: s.id, name: s.full_name || (s.nom+' '+s.prenom) }, message:`Confirmer la suppression de ${s.full_name || (s.nom+' '+s.prenom)} ? Reponds oui pour confirmer.` };
      }
    },
    // ---------- Matières CRUD ----------
    {
      name: 'ajouter_matiere',
      description: 'Ajouter une matiere (nom, bareme, coefficient).',
      params: { nom: 'string', bareme: 'number?', coefficient: 'number?' },
      run: async ({ nom, name, bareme, coefficient, coef }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        if (!cid) return { ok:false, status:'failed', errorType:'validation', message:'Aucune classe selectionnee.' };
        const subjectName = nom || name;
        if (!subjectName) return { ok:false, status:'failed', errorType:'validation', message:'Nom de matiere manquant.' };
        const payload = { class_id: cid, classe_id: cid, school_id: sid, ecole_id: sid, nom: subjectName, name: subjectName, bareme: bareme != null ? Number(bareme) : 10, coefficient: (coefficient != null ? Number(coefficient) : (coef != null ? Number(coef) : 1)) };
        const { data, error } = await ctx.supabase.from('matieres').insert(payload).select().single();
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur ajout matiere : ' + error.message };
        const verified = data && data.id ? await verifyExists(ctx, 'matieres', { id: data.id }) : await verifyExists(ctx, 'matieres', { nom: subjectName });
        if (!verified) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : matiere ${subjectName} non retrouvee apres enregistrement.` };
        if (render) render();
        return { ok:true, status:'verified', message:`Matiere ${subjectName} ajoutee.` , data };
      }
    },
    {
      name: 'modifier_matiere',
      description: 'Modifier/renommer une matiere.',
      params: { matiere: 'string?', nom: 'string?', nouveau: 'string?', bareme: 'number?', coefficient: 'number?' },
      run: async (args) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const subjects = await fetchSubjects(ctx);
        const current = args.matiere || args.ancien || args.old || args.subject || args.id;
        let sub = null;
        if (args.id) sub = subjects.find(s => String(s.id) === String(args.id));
        else if (typeof current === 'string') {
          const subjectResolutionResult = subjectResolution(subjects, current);
          if (subjectResolutionResult.ambiguous) {
            return { ok:false, requiresClarification:true, candidates: subjectResolutionResult.candidates, field:'matiere', message:`Plusieurs matieres correspondent : ${subjectResolutionResult.candidates.map(s=>s.nom||s.name).join(', ')}. Precise laquelle.` };
          }
          sub = subjectResolutionResult.subject;
        }
        if (!sub) return { ok:false, status:'failed', errorType:'validation', message:'Matiere introuvable.' };
        const newName = args.nouveau || args.nouveauNom || args.newName || args.nom || sub.nom;
        const payload = {};
        if (newName) { payload.nom = newName; payload.name = newName; }
        if (args.bareme != null) payload.bareme = Number(args.bareme);
        if (args.coefficient != null) payload.coefficient = Number(args.coefficient);
        if (args.coef != null) payload.coefficient = Number(args.coef);
        const { error } = await ctx.supabase.from('matieres').update(payload).eq('id', sub.id);
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur modification matiere : ' + error.message };
        // verify
        const updated = await fetchSubjects(ctx);
        const found = updated.find(s => String(s.id) === String(sub.id));
        const verified = !!found && (newName ? (found.nom === newName || found.name === newName) : true);
        if (!verified) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : matiere ${sub.nom || sub.name} non verifiee.` };
        if (render) render();
        return { ok:true, status:'verified', message:`Matiere ${sub.nom || sub.name} modifiee.` };
      }
    },
    {
      name: 'renommer_matiere',
      description: 'Renommer une matiere.',
      params: { matiere: 'string', nouveau: 'string' },
      run: async (args) => {
        // delegate
        const tool = null;
        const subjects = await fetchSubjects(ctx);
        const subjectResolutionResult = subjectResolution(subjects, args.matiere || args.ancien || args.old || args.nom);
        if (subjectResolutionResult.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: subjectResolutionResult.candidates, field:'matiere', message:`Plusieurs matieres correspondent : ${subjectResolutionResult.candidates.map(s=>s.nom||s.name).join(', ')}. Precise laquelle.` };
        }
        const sub = subjectResolutionResult.subject;
        if (!sub) return { ok:false, message:'Matiere introuvable.' };
        const newName = args.nouveau || args.nouveauNom || args.newName || args.nom;
        if (!newName) return { ok:false, message:'Nouveau nom manquant.' };
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const { error } = await ctx.supabase.from('matieres').update({ nom: newName, name: newName }).eq('id', sub.id);
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur renommage matiere : ' + error.message };
        const updated = await fetchSubjects(ctx);
        const found = updated.find(s => String(s.id) === String(sub.id));
        const verified = !!found && (found.nom === newName || found.name === newName);
        if (!verified) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : matiere non verifiee.` };
        if (render) render();
        return { ok:true, status:'verified', message:`Matiere renommee en ${newName}.` };
      }
    },
    {
      name: 'supprimer_matiere',
      description: 'Supprimer une matiere (confirmation requise).',
      params: { matiere: 'string' },
      run: async ({ matiere, nom, name }) => {
        const subjects = await fetchSubjects(ctx);
        const subjectResolutionResult = subjectResolution(subjects, matiere || nom || name);
        if (subjectResolutionResult.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: subjectResolutionResult.candidates, field:'matiere', message:`Plusieurs matieres correspondent : ${subjectResolutionResult.candidates.map(s=>s.nom||s.name).join(', ')}. Precise laquelle.` };
        }
        const sub = subjectResolutionResult.subject;
        if (!sub) return { ok:false, message:'Matiere introuvable.' };
        return { ok:false, requiresConfirmation:true, pending: { type:'delete_subject', subjectId: sub.id, subjectName: sub.nom || sub.name }, message:`Confirmer la suppression de la matiere ${sub.nom || sub.name} ? Reponds oui pour confirmer.` };
      }
    },
    // ---------- Notes ----------
    {
      name: 'saisir_note',
      description: 'Saisir ou remplacer une note (trimestre).',
      params: { eleve: 'string', matiere: 'string', note: 'number', trimestre: 'number?' },
      run: async ({ eleve, matiere, note, trimestre }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const studentResolution = findStudentResolution(students, eleve);
        if (studentResolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: studentResolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${studentResolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = studentResolution.student;
        if (!s) return { ok:false, status:'failed', errorType:'validation', message:'Eleve introuvable.' };
        const subjects = await fetchSubjects(ctx);
        const subjectResolutionResult = subjectResolution(subjects, matiere);
        if (subjectResolutionResult.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: subjectResolutionResult.candidates, field:'matiere', message:`Plusieurs matieres correspondent : ${subjectResolutionResult.candidates.map(s=>s.nom||s.name).join(', ')}. Precise laquelle.` };
        }
        const sub = subjectResolutionResult.subject;
        if (!sub) return { ok:false, status:'failed', errorType:'validation', message:'Matiere introuvable.' };
        const term = trimestre ? Number(trimestre) : (ctx.state.assistantMemory?.lastTerm || 1);
        const bareme = sub.bareme || 10;
        const studentName = s.full_name || (s.nom + ' ' + s.prenom);
        const subjectName = sub.nom || sub.name;
        // check existing
        const seen = new Set(); const existingRows = [];
        for (const studentCol of ['eleve_id', 'student_id']) {
          for (const subjectCol of ['matiere_id', 'subject_id']) {
            for (const termCol of ['trimestre', 'trimester', 'term']) {
              try {
                const { data } = await ctx.supabase.from('notes').select('*').eq(studentCol, s.id).eq(subjectCol, sub.id).eq(termCol, term);
                if (Array.isArray(data)) data.forEach(r => { const k = r.id != null ? String(r.id) : JSON.stringify(r); if (!seen.has(k)) { seen.add(k); existingRows.push(r); } });
              } catch (_) {}
            }
          }
        }
        const existing = existingRows.find(r => { const v = r.note ?? r.valeur ?? r.score; return v !== null && v !== undefined && String(v).trim() !== ''; }) || null;
        if (existing) {
          const current = existing.note ?? existing.valeur ?? existing.score;
          return { ok:false, requiresConfirmation:true, pending: { type:'overwrite_note', studentId: s.id, subjectId: sub.id, studentName, subjectName, term, note: Number(note), currentNote: current, bareme }, data: s, message: `Cet eleve a deja ${current}/${bareme} en ${subjectName} au T${term} (déjà enregistree). Voulez-vous la remplacer par ${note}/${bareme} ? Confirmer / Annuler` };
        }
        const cid = classId(ctx);
        const payload = { eleve_id: s.id, student_id: s.id, matiere_id: sub.id, subject_id: sub.id, trimestre: term, term, note: Number(note), valeur: Number(note), classe_id: cid, class_id: cid };
        try { await ctx.supabase.from('notes').delete().eq('eleve_id', s.id).eq('matiere_id', sub.id).eq('trimestre', term); } catch (_) {}
        const { data, error } = await ctx.supabase.from('notes').insert(payload).select().single();
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur saisie note : ' + error.message };
        const verified = data && data.id ? await verifyExists(ctx, 'notes', { id: data.id }) : await verifyExists(ctx, 'notes', { eleve_id: s.id, matiere_id: sub.id, trimestre: term });
        if (!verified) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : note non verifiee.` };
        ctx.state.assistantMemory = ctx.state.assistantMemory || {};
        ctx.state.assistantMemory.lastStudent = s;
        ctx.state.assistantMemory.lastSubject = subjectName;
        ctx.state.assistantMemory.lastTerm = term;
        if (render) render();
        return { ok:true, status:'verified', message:`Note ${note} enregistree pour ${studentName} en ${subjectName}, T${term}.`, data: s };
      }
    },
    {
      name: 'saisir_notes_multiples',
      description: 'Dicter plusieurs notes pour un eleve.',
      params: { eleve: 'string', notes: 'array?', trimestre: 'number?' },
      run: async (args) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const studentResolution = findStudentResolution(students, args.eleve || args.student || args.nom);
        if (studentResolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: studentResolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${studentResolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = studentResolution.student;
        if (!s) return { ok:false, status:'failed', errorType:'validation', message:'Eleve introuvable.' };
        const subjects = await fetchSubjects(ctx);
        const term = args.trimestre ? Number(args.trimestre) : (ctx.state.assistantMemory?.lastTerm || 1);
        const items = normalizeNoteItems(args);
        if (!items.length) return { ok:false, message:'Aucune note a enregistrer.' };
        const studentName = s.full_name || (s.nom + ' ' + s.prenom);
        const inserted = [];
        const pending = [];
        let lastInsertedSubject = null;
        for (const it of items) {
          const subjectResolutionResult = subjectResolution(subjects, it.matiere || it.subject || it.nom);
          if (subjectResolutionResult.ambiguous) {
            return { ok:false, requiresClarification:true, candidates: subjectResolutionResult.candidates, field:'matiere', message:`Plusieurs matieres correspondent : ${subjectResolutionResult.candidates.map(s=>s.nom||s.name).join(', ')}. Precise laquelle.` };
          }
          const sub = subjectResolutionResult.subject;
          if (!sub) { inserted.push(`matiere introuvable: ${it.matiere}`); continue; }
          const noteVal = Number(it.note ?? it.valeur ?? it.score);
          const bareme = sub.bareme || 10;
          const subjectName = sub.nom || sub.name;
          // existing?
          const seen = new Set(); const existingRows = [];
          for (const studentCol of ['eleve_id', 'student_id']) {
            for (const subjectCol of ['matiere_id', 'subject_id']) {
              for (const termCol of ['trimestre', 'trimester', 'term']) {
                try {
                  const { data } = await ctx.supabase.from('notes').select('*').eq(studentCol, s.id).eq(subjectCol, sub.id).eq(termCol, term);
                  if (Array.isArray(data)) data.forEach(r => { const k = r.id != null ? String(r.id) : JSON.stringify(r); if (!seen.has(k)) { seen.add(k); existingRows.push(r); } });
                } catch (_) {}
              }
            }
          }
          const existing = existingRows.find(r => { const v = r.note ?? r.valeur ?? r.score; return v !== null && v !== undefined && String(v).trim() !== ''; }) || null;
          if (existing) {
            pending.push({ studentId: s.id, subjectId: sub.id, studentName, subjectName, term, note: noteVal, currentNote: existing.note ?? existing.valeur ?? existing.score, bareme });
          } else {
            const cid = classId(ctx);
            const payload = { eleve_id: s.id, student_id: s.id, matiere_id: sub.id, subject_id: sub.id, trimestre: term, term, note: noteVal, valeur: noteVal, classe_id: cid, class_id: cid };
            try { await ctx.supabase.from('notes').delete().eq('eleve_id', s.id).eq('matiere_id', sub.id).eq('trimestre', term); } catch (_) {}
            const { data: insData, error } = await ctx.supabase.from('notes').insert(payload).select().single();
            if (error) inserted.push(`erreur ${subjectName}: ${error.message}`);
            else {
              const verified = insData && insData.id ? await verifyExists(ctx, 'notes', { id: insData.id }) : await verifyExists(ctx, 'notes', { eleve_id: s.id, matiere_id: sub.id, trimestre: term });
              if (!verified) inserted.push(`non verifie ${subjectName}`);
              else { inserted.push(`${subjectName} ${noteVal}`); lastInsertedSubject = subjectName; }
            }
          }
        }
        if (pending.length) {
          return { ok:false, requiresConfirmation:true, pending: { type:'overwrite_notes', studentId: s.id, studentName, term, items: pending }, message: `Notes existantes pour ${pending.map(p=>p.subjectName).join(', ')}. Voulez-vous remplacer ? Confirmer / Annuler` };
        }
        const hasUnverified = inserted.some(x => /^non verifie/.test(x));
        const hasError = inserted.some(x => /^erreur/.test(x));
        ctx.state.assistantMemory = ctx.state.assistantMemory || {};
        ctx.state.assistantMemory.lastStudent = s;
        ctx.state.assistantMemory.lastSubject = lastInsertedSubject || ctx.state.assistantMemory.lastSubject || null;
        ctx.state.assistantMemory.lastTerm = term;
        if (hasUnverified) {
          if (render) render();
          return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : ${inserted.join(', ')}.` };
        }
        if (render) render();
        return { ok:true, status:'verified', message:`Notes enregistrees pour ${studentName} : ${inserted.join(', ')}.` };
      }
    },
    {
      name: 'pointer_absence',
      description: 'Pointer un eleve absent (matin/apres-midi/journee) - confirmation requise.',
      params: { eleve: 'string', demi: 'string?' },
      run: async ({ eleve, demi }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const studentResolution = findStudentResolution(students, eleve);
        if (studentResolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: studentResolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${studentResolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = studentResolution.student;
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        const today = new Date().toISOString().slice(0,10);
        const demiVal = demi || 'matin';
        const studentName = s.full_name || (s.nom + ' ' + s.prenom);
        const pending = { type:'pointer_absence', studentId: s.id, studentName, demi: demiVal, date: today, preparedRole: (ctx.state.profile || {}).role || '', preparedSchoolId: sid, preparedClassId: cid, preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000 };
        return { ok:false, requiresConfirmation:true, pending, message:`Confirmer le pointage absent pour ${studentName} (${demiVal}) le ${today} ? Reponds oui pour confirmer.` };
      }
    },
    {
      name: 'consulter_absences',
      description: 'Consulter la liste des eleves absents (lecture seule).',
      params: { demi: 'string?', mois: 'string?', classe: 'string?' },
      run: async ({ demi, mois, classe }) => {
        let cid = classe ? classe : classId(ctx);
        const sid = schoolId(ctx);
        const today = new Date().toISOString().slice(0, 10);
        let q = ctx.supabase.from('presences').select('*').eq('statut', 'absent');
        if (cid) q = q.eq('classe_id', cid);
        if (sid) q = q.eq('ecole_id', sid);
        if (demi) q = q.eq('demi_journee', demi);
        if (mois) q = q.eq('mois', mois);
        if (!demi && !mois) { q = q.eq('date_jour', today); }
        const { data, error } = await q;
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur lecture absences : ' + error.message };
        const rows = Array.isArray(data) ? data : [];
        const students = await fetchStudents(ctx);
        const byId = new Map(students.map(s => [String(s.id), s]));
        const list = rows.map(r => {
          const s = byId.get(String(r.eleve_id || r.student_id));
          return s ? (s.full_name || (s.nom + ' ' + s.prenom)) : (r.eleve_id || r.student_id);
        });
        return { ok:true, message:`${rows.length} absence(s) trouvee(s) aujourd'hui.`, data: list };
      }
    },
    {
      name: 'cloturer_mois',
      description: 'Preparer la cloture mensuelle (recapitulatif + confirmation).',
      params: { mois: 'string?' },
      run: async ({ mois }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const cid = classId(ctx) || null;
        const sid = schoolId(ctx) || null;
        const monthName = mois || new Date().toLocaleString('fr-FR', { month:'long' });
        // Count presences for the month
        let totalAbsences = 0;
        try {
          const q = ctx.supabase.from('presences').select('*');
          if (cid) q.eq('classe_id', cid);
          if (sid) q.eq('ecole_id', sid);
          const { data } = await q;
          const rows = Array.isArray(data) ? data : [];
          totalAbsences = rows.filter(r => r.mois === monthName && r.statut === 'absent').length;
        } catch (_) {}
        const students = await fetchStudents(ctx);
        const active = students.filter(s => s.status !== 'A');
        const effectif = active.length;
        const present = effectif > 0 ? effectif : 1;
        const taux = effectif > 0 ? Math.round(((present - totalAbsences) / present) * 1000) / 10 : 0;
        const summary = `Recapitulatif ${monthName} : effectif ${effectif}, absences ${totalAbsences}, taux de presence ${taux}%.`;
        const pending = { type:'cloturer_mois', mois: monthName, preparedRole: (ctx.state.profile || {}).role || '', preparedSchoolId: sid, preparedClassId: cid, preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000 };
        return { ok:false, requiresConfirmation:true, pending, message:`${summary} Confirmer la cloture du mois de ${monthName} ? Reponds oui pour confirmer.` };
      }
    },
    {
      name: 'consulter_pai',
      description: 'Consulter et resumer le PAI par trimestre (lecture seule).',
      params: { classe: 'string?', trimestre: 'number?' },
      run: async ({ classe, trimestre }) => {
        const cid = classe ? classe : classId(ctx);
        let q = ctx.supabase.from('pai').select('*');
        if (cid) q = q.eq('classe_id', cid);
        if (trimestre) q = q.eq('trimestre', Number(trimestre));
        const { data, error } = await q;
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur lecture PAI : ' + error.message };
        const rows = Array.isArray(data) ? data : [];
        const t = trimestre ? Number(trimestre) : (ctx.state.assistantMemory?.lastTerm || null);
        if (!rows.length) {
          return { ok:true, message: `Aucun enregistrement PAI pour le trimestre ${t ? 'T' + t : 'demande'}.` };
        }
        const byTerm = {};
        rows.forEach(r => { const k = String(r.trimestre || t || '-'); if (!byTerm[k]) byTerm[k] = 0; byTerm[k] += 1; });
        const details = [];
        const cards = [];
        rows.slice(0, 20).forEach(r => {
          const eleve = r.eleve_nom || r.eleve || r.nom || r.full_name || r.eleve_id || 'Élève';
          const raw = r.disciplines ?? r.donnees ?? r.data ?? r.modules ?? r.pai ?? r.contenu ?? '';
          let summary = '';
          if (raw && typeof raw === 'object') {
            try {
              summary = Object.entries(raw).map(([k, v]) => `${k}: ${v && typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ');
            } catch (_) { summary = ''; }
          } else if (raw) summary = String(raw);
          const cls = r.classe_nom || r.classe || (r.classe_id ? 'Classe' : '');
          const tr = r.trimestre || t || '';
          details.push(`${eleve}${summary ? ' : ' + summary : ''}`);
          cards.push({
            type: 'pai',
            title: String(eleve),
            subtitle: [cls, tr ? `T${tr}` : ''].filter(Boolean).join(' — ') || 'PAI',
            badge: tr ? `T${tr}` : 'PAI',
            tone: 'teal'
          });
        });
        const terms = Object.keys(byTerm).sort().join(', ');
        let msg = `Synthèse PAI${t ? ' T' + t : ''} : ${rows.length} enregistrement(s)`;
        if (terms) msg += ` (trimestre(s) ${terms})`;
        msg += '.';
        if (details.length) msg += ' ' + details.slice(0, 8).join(' ; ') + (details.length > 8 ? ' ...' : '') + '.';
        return { ok:true, message: msg, cards: cards.length ? cards : undefined };
      }
    },
    {
      name: 'consulter_notes',
      description: 'Consulter les notes d une classe ou d un eleve (lecture seule).',
      params: { classe: 'string?', eleve: 'string?', matiere: 'string?', trimestre: 'number?' },
      run: async ({ classe, eleve, matiere, trimestre }) => {
        const cid = classe ? classe : classId(ctx);
        const sid = schoolId(ctx);
        let q = ctx.supabase.from('notes').select('*');
        if (cid) q = q.eq('classe_id', cid);
        if (eleve) {
          // resolve student id by name is not done here; filter by search not supported. Return all class notes.
        }
        if (trimestre) q = q.eq('trimestre', Number(trimestre));
        const { data, error } = await q;
        if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur lecture notes : ' + error.message };
        const rows = Array.isArray(data) ? data : [];
        return { ok:true, message:`${rows.length} note(s) trouvee(s).`, data: rows };
      }
    },
    {
      name: 'notes_manquantes',
      description: 'Lister les notes manquantes pour un trimestre.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const term = trimestre ? Number(trimestre) : 1;
        const students = await fetchStudents(ctx);
        const subjects = await fetchSubjects(ctx);
        const notes = await loadClassNotes(ctx.supabase, classId(ctx), students, term);
        const active = students.filter(s => s.status !== 'A');
        const missing = [];
        active.forEach(s => {
          subjects.forEach(sub => {
            const has = notes.some(n => String(n.eleve_id) === String(s.id) && String(n.matiere_id) === String(sub.id) && n.note != null);
            if (!has) missing.push(`${s.full_name || (s.nom+' '+s.prenom)} - ${sub.nom || sub.name}`);
          });
        });
        if (!missing.length) return { ok:true, message:`Aucune note manquante pour le T${term}.` };
        const preview = missing.slice(0, 8).join('; ');
        return { ok:true, message:`${missing.length} note(s) manquante(s) au T${term} : ${preview}${missing.length>8?'...':''}` };
      }
    },
    {
      name: 'moyenne_classe',
      description: 'Moyenne de la classe pour un trimestre.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const term = trimestre ? Number(trimestre) : 1;
        const students = await fetchStudents(ctx);
        const subjects = await fetchSubjects(ctx);
        const notes = normalizeNotes(await loadClassNotes(ctx.supabase, classId(ctx), students, term));
        const active = students.filter(s => s.status !== 'A');
        const avgs = [];
        active.forEach(s => {
          let sumPN=0, sumCoef=0, count=0;
          notes.filter(n => String(n.eleve_id)===String(s.id) && n.trimestre===term && n.note!=null).forEach(n => {
            const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
            const max = sub ? (parseFloat(sub.bareme)||10) : 10;
            const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
            sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
          });
          if (count>0 && sumCoef>0) avgs.push({ s, avg: (sumPN/sumCoef)*10 });
        });
        if (!avgs.length) return { ok:true, message:`Pas de notes pour le T${term}.` };
        const avg = Math.round((avgs.reduce((a,b)=>a+b.avg,0)/avgs.length)*100)/100;
        const reussite = Math.round((avgs.filter(v=>v.avg>=5).length/avgs.length)*1000)/10;
        return { ok:true, message:`Moyenne classe T${term} : ${avg}/10 (taux de reussite ${reussite}%).` };
      }
    },
    {
      name: 'classement',
      description: 'Classement et major de la classe.',
      params: { trimestre: 'number?', top: 'number?' },
      run: async ({ trimestre, top }) => {
        const term = trimestre ? Number(trimestre) : 1;
        const students = await fetchStudents(ctx);
        const subjects = await fetchSubjects(ctx);
        const notes = normalizeNotes(await loadClassNotes(ctx.supabase, classId(ctx), students, term));
        const active = students.filter(s => s.status !== 'A');
        const rows = active.map(s => {
          let sumPN=0, sumCoef=0, count=0, totalPts=0;
          notes.filter(n => String(n.eleve_id)===String(s.id) && n.trimestre===term && n.note!=null).forEach(n => {
            const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
            const max = sub ? (parseFloat(sub.bareme)||10) : 10;
            const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
            sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
            totalPts += parseFloat(n.note) || 0;
          });
          const avg = (count>0 && sumCoef>0) ? (sumPN/sumCoef)*10 : 0;
          return { s, avg: Math.round(avg*100)/100, count, totalPts: Math.round(totalPts*100)/100 };
        }).sort((a,b) => b.avg - a.avg);
        const n = top ? Number(top) : Math.min(rows.length, 5);
        const preview = rows.slice(0, n).map((r, i) => `${i+1}. ${r.s.full_name || (r.s.nom+' '+r.s.prenom)} (${r.avg}/10)`).join('; ');
        const major = rows[0];
        const majorName = major ? (major.s.full_name || (major.s.nom+' '+major.s.prenom)) : '';
        const cards = rows.slice(0, n).map((r, i) => {
          const name = r.s.full_name || ((r.s.nom || '') + ' ' + (r.s.prenom || '')).trim();
          return { type:'rank', title: name || 'Élève', subtitle: `Moyenne ${r.avg}/10 — ${r.count} note(s)`, badge: `#${i + 1}`, tone: i === 0 ? 'amber' : 'blue' };
        });
        if (n === 1) {
          const className = (ctx.state && ctx.state.profile && (ctx.state.profile.classe_tenue || ctx.state.profile.classe_nom || ctx.state.profile.classe_niveau)) || '';
          const majorTotal = major ? major.totalPts : 0;
          const msg = major ? `1er de la classe (${className} — T${term}) : ${majorName} avec une moyenne de ${major.avg}/10 (Total : ${majorTotal} pts).` : `Pas de classement pour le T${term}.`;
          return { ok:true, message: msg, cards: cards.length ? cards.slice(0, 1) : undefined, data: rows.slice(0, 1) };
        }
        return { ok:true, message: major ? `Major de classe T${term} : ${majorName} avec ${major.avg}/10. Classement : ${preview}.` : `Pas de classement pour le T${term}.`, cards: cards.length ? cards : undefined, data: rows };
      }
    },
    {
      name: 'mutuelle_solde',
      description: 'Solde et cotisations de la mutuelle.',
      params: {},
      run: async () => {
        const { data: cot } = await ctx.supabase.from('mutuelle_cotisations').select('*');
        const { data: ops } = await ctx.supabase.from('mutuelle_operations').select('*');
        const totalCot = (cot||[]).reduce((a,b)=>a+Number(b.montant||0),0);
        const dons = (ops||[]).filter(o=>o.type_operation==='don').reduce((a,b)=>a+Number(b.montant||0),0);
        const dep = (ops||[]).filter(o=>o.type_operation==='depense').reduce((a,b)=>a+Number(b.montant||0),0);
        const solde = totalCot + dons - dep;
        return { ok:true, message:`Mutuelle : ${ (cot||[]).length } cotisations (${totalCot} FCFA), dons ${dons} FCFA, depenses ${dep} FCFA, solde ${solde} FCFA.` };
      }
    },
    {
      name: 'exporter_pdf',
      description: 'Exporter la vue courante en PDF (clic reel sur le bouton PDF, sinon impression).',
      params: { filename: 'string?' },
      run: async ({ filename }) => {
        const items = scanCurrentInterface();
        const found = (Array.isArray(items) ? items : []).find(i => /\bpdf\b/i.test(i.text || ''));
        if (found && found.element && typeof found.element.click === 'function') {
          try { found.element.click(); } catch (_) {}
          return { ok:true, message:'Export PDF lance.' };
        }
        if (typeof window !== 'undefined') { try { window.print(); } catch (_) {} }
        return { ok:true, message:'Export PDF lance.' };
      }
    },
    {
      name: 'partager_whatsapp',
      description: 'Partager via WhatsApp (bouton Partager/WhatsApp de l interface, sinon wa.me).',
      params: { text: 'string?' },
      run: async ({ text }) => {
        const msg = text || 'Document CEB Bagre';
        const items = scanCurrentInterface();
        const found = (Array.isArray(items) ? items : []).find(i => /whatsapp/i.test(i.text || ''));
        if (found && found.element && typeof found.element.click === 'function') {
          try { found.element.click(); } catch (_) {}
          return { ok:true, message:'Partage WhatsApp lance.' };
        }
        if (typeof window !== 'undefined') {
          try {
            const url = 'https://wa.me/?text=' + encodeURIComponent(msg);
            window.open(url, '_blank');
          } catch (_) {}
        }
        return { ok:true, message:'Partage WhatsApp pret.' };
      }
    },
    {
      name: 'exporter_pdf_whatsapp',
      description: 'Exporter en PDF et partager via WhatsApp.',
      params: {},
      run: async () => {
        if (typeof window !== 'undefined') { try { window.print(); } catch (_) {} }
        if (typeof window !== 'undefined') { try { window.open('https://wa.me/?text=' + encodeURIComponent('Document CEB Bagre'), '_blank'); } catch (_) {} }
        return { ok:true, message:'Export PDF et partage WhatsApp lances.' };
      }
    },
    {
      name: 'modifier_eleve',
      description: 'Modifier un eleve (nom, prenom, genre, statut, élèves EDF, élèves ESH) avec confirmation.',
      params: { eleve: 'string', nom: 'string?', prenom: 'string?', genre: 'string?', status: 'string?', edi: 'boolean?', handicap: 'boolean?' },
      run: async (args) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const resolution = findStudentResolution(students, args.eleve || args.query || args.nom || '');
        if (resolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: resolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${resolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = resolution.student;
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const values = {};
        if (args.nom || args.prenom) {
          const nom = args.nom || s.nom || '';
          const prenom = args.prenom || s.prenom || '';
          values.nom = nom; values.prenom = prenom; values.full_name = `${nom} ${prenom}`.trim();
        }
        if (args.genre) values.gender = String(args.genre).toUpperCase().startsWith('F') ? 'F' : 'M';
        if (args.status) { values.status = args.status; values.statut = args.status; }
        if (args.edi !== undefined) values.edi = !!args.edi;
        if (args.handicap !== undefined) values.handicap = !!args.handicap;
        if (!Object.keys(values).length) return { ok:false, status:'failed', errorType:'validation', message:'Aucune modification precisee.' };
        const pending = {
          type:'generic_write', table:'students', operation:'update',
          target: s, targets: [{ id: s.id }], targetIds: [s.id],
          snapshot: [{ ...s }], before: { ...s }, values,
          preparedRole: (ctx.state.profile || {}).role || '',
          preparedSchoolId: schoolId(ctx), preparedClassId: classId(ctx), preparedYear: schoolYear(ctx),
          expiresAt: Date.now() + 5*60*1000
        };
        return { ok:false, requiresConfirmation:true, pending, message:`Confirmer la modification de ${s.full_name || (s.nom+' '+s.prenom)} ? Reponds oui pour confirmer.` };
      }
    },
    {
      name: 'decision_fin_annee',
      description: 'Enregistrer la decision de conseil de fin d annee pour un eleve (passe, redouble, abandon, transfere, decede, admis) avec confirmation.',
      params: { eleve: 'string', decision: 'string' },
      run: async ({ eleve, decision }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const VALID = ['passe','redouble','abandon','transfere','decede','admis'];
        const dec = normalizeText(decision).replace(/e$/, '');
        const normalized = VALID.includes(dec) ? dec : (dec.startsWith('redoubl') ? 'redouble' : (dec.startsWith('transf') ? 'transfere' : (dec.startsWith('deced') || dec.startsWith('deces') ? 'decede' : (dec.startsWith('abandon') ? 'abandon' : (dec.startsWith('admis') ? 'admis' : (dec.startsWith('pass') ? 'passe' : ''))))));
        if (!normalized) return { ok:false, status:'failed', errorType:'validation', message:'Decision invalide. Utilise : passe, redouble, abandon, transfere, decede ou admis.' };
        const students = await fetchStudents(ctx);
        const active = students.filter(s => s.status !== 'A');
        // Mode liste : si aucun eleve nomme, proposer la liste a cocher.
        if (!eleve || !String(eleve).trim()) {
          const cid = classId(ctx);
          const pending = { type:'decision_fin_annee_list', classId: cid, schoolYear: schoolYear(ctx), decision: normalized, students: active.map(s => ({ id: s.id, name: s.full_name || (s.nom + ' ' + s.prenom), checked: false })) };
          return { ok:false, requiresConfirmation:true, pending, message:`Proposition de fin d'annee : cochez les eleves a ${normalized === 'redouble' ? 'redoubler' : normalized} (${active.length} eleves). Reponds oui pour valider.` };
        }
        const resolution = findStudentResolution(students, eleve);
        if (resolution.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: resolution.candidates, field:'eleve', message:`Plusieurs eleves correspondent : ${resolution.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise lequel.` };
        }
        const s = resolution.student;
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const cid = classId(ctx);
        const pending = { type:'decision_fin_annee', classId: cid, schoolYear: schoolYear(ctx), studentId: s.id, decision: normalized, studentName: s.full_name || (s.nom+' '+s.prenom) };
        return { ok:false, requiresConfirmation:true, pending, message:`Confirmer la decision "${normalized}" pour ${pending.studentName} ? Reponds oui pour confirmer.` };
      }
    },
    {
      name: 'exporter_document',
      description: 'Exporter l ecran courant en PDF, Excel/CSV, Word ou WhatsApp (clic reel sur le bouton d export).',
      params: { format: 'string?' },
      run: async ({ format }) => {
        const f = normalizeText(format || 'pdf');
        const items = scanCurrentInterface();
        const list = Array.isArray(items) ? items : [];
        if (f === 'whatsapp' || f === 'wa' || f === 'partage') {
          const found = list.find(i => /whatsapp/i.test(i.text || ''));
          if (found && found.element && typeof found.element.click === 'function') {
            try { found.element.click(); } catch (_) {}
            return { ok:true, message:'Partage WhatsApp lance.' };
          }
          if (typeof window !== 'undefined') {
            try { window.open('https://wa.me/?text=' + encodeURIComponent('Document CEB Bagre'), '_blank'); } catch (_) {}
          }
          return { ok:true, message:'Partage WhatsApp pret.' };
        }
        if (f === 'pdf' || f === 'imprimer' || f === 'print') {
          const found = list.find(i => /\bpdf\b/i.test(i.text || ''));
          if (found && found.element && typeof found.element.click === 'function') {
            try { found.element.click(); } catch (_) {}
            return { ok:true, message:'Export PDF lance.' };
          }
          if (typeof window !== 'undefined') { try { window.print(); } catch (_) {} }
          return { ok:true, message:'Export PDF lance.' };
        }
        const wanted = f === 'word' || f === 'doc' || f === 'docx' ? 'word' : 'excel';
        const { best } = bestPhoneticMatch(wanted === 'word' ? 'Word' : 'Excel', items, { getText: (i) => i.text || '', threshold: 35 });
        if (best && best.element && typeof best.element.click === 'function') {
          try { best.element.click(); } catch (_) {}
          return { ok:true, message:`Export ${wanted === 'word' ? 'Word' : 'Excel'} lance.` };
        }
        return { ok:false, status:'failed', errorType:'validation', message:`Bouton d export ${wanted === 'word' ? 'Word' : 'Excel'} introuvable sur cet ecran.` };
      }
    },
    {
      name: 'info_contexte',
      description: 'Donner le contexte (role, ecole, classe, annee).',
      params: {},
      run: async () => {
        const p = profile(ctx);
        const locked = isSchoolYearLocked(schoolYear(ctx));
        const scope = getDataScope(p);
        const mods = listModules(p.role);
        return { ok:true, message:`Role : ${roleLabelFr(p.role)} ; Ecole : ${p.ecole_nom || 'non renseignee'} ; Classe : ${p.classe_tenue || 'non renseignee'} ; Annee : ${schoolYear(ctx)}${locked ? ' (verrouillee)' : ''}. Perimetre : ${scope.global ? 'toutes les écoles de la CEB' : (scope.encadreur ? 'écoles encadrées' : 'votre école et votre classe')}. Modules accessibles : ${mods.length}.` };
      }
    },
    {
      name: 'permissions',
      description: 'Lister les permissions, modules et perimetres accessibles pour le profil courant.',
      params: { module: 'string?' },
      run: async ({ module }) => {
        const p = profile(ctx);
        const role = p.role || '';
        const mods = listModules(role);
        const scope = getDataScope(p);
        if (module) {
          const m = String(module).trim().toLowerCase();
          const ok = canAccessModule(role, m);
          return { ok: true, message: `Module ${m} : ${ok ? 'accessible' : 'non accessible'} pour ${roleLabelFr(role)}.` };
        }
        return { ok: true, message: `Profil ${roleLabelFr(role)} : ${mods.length} module(s) accessible(s) ; perimetre ${scope.global ? 'toutes les écoles de la CEB' : (scope.encadreur ? 'écoles encadrées' : 'votre école et votre classe')}.` };
      }
    },
    {
      name: 'verifier_permission',
      description: 'Verifier si une action ou vue est autorisee pour le profil courant.',
      params: { cible: 'string' },
      run: async ({ cible }) => {
        const p = profile(ctx);
        const role = p.role || '';
        const t = String(cible || '').trim().toLowerCase();
        if (!t) return { ok: false, message: 'Precise une vue ou un module.' };
        if (canAccessView(role, t)) return { ok: true, message: `Vue ${t} : autorisee pour ${roleLabelFr(role)}.` };
        if (canAccessModule(role, t)) return { ok: true, message: `Module ${t} : autorise pour ${roleLabelFr(role)}.` };
        return { ok: false, status: 'failed', errorType: 'permission', message: `Acces refuse : ${t} n est pas disponible pour ${roleLabelFr(role)}.` };
      }
    },
    {
      name: 'perimetre_donnees',
      description: 'Indiquer le perimetre de donnees accessible (ecole, classe, ecoles encadrees, global).',
      params: {},
      run: async () => {
        const p = profile(ctx);
        const scope = getDataScope(p);
        return { ok: true, message: `Perimetre : ${scope.global ? 'toutes les écoles de la CEB' : (scope.encadreur ? `écoles encadrées (${(scope.followedSchools || []).length})` : 'votre école et votre classe')}.` };
      }
    },
    // ---------- Modules specialises : examens blancs ----------
    {
      name: 'examens_blancs',
      description: 'Lister les examens blancs accessibles.',
      params: { ecole: 'string?' },
      run: async ({ ecole }) => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!canAccessModule(role, 'examens_blancs')) return { ok:false, status:'failed', errorType:'permission', message:`Acces refuse : examens blancs non disponibles pour ${roleLabelFr(role)}.` };
        const tables = ['examens_blancs', 'exam_blancs'];
        let rows = [];
        for (const tb of tables) {
          try {
            const r = await ctx.supabase.from(tb).select('*');
            if (!r.error && Array.isArray(r.data)) { rows = r.data.slice(); break; }
          } catch (_) {}
        }
        if (ecole) rows = rows.filter(r => String(r.ecole_id || r.school_id || r.ecole || '').includes(String(ecole)) || String(r.ecole_nom || '').toLowerCase().includes(String(ecole).toLowerCase()));
        rows = filterByScope(rows, p, ['school_id','ecole_id','ecole']);
        const preview = rows.slice(0, 5).map(r => r.titre || r.nom || r.libelle || r.id).join(', ');
        return { ok:true, message:`${rows.length} examen(s) blanc(s)${preview ? ' : ' + preview : ''}.`, data: rows };
      }
    },
    {
      name: 'notes_examens_blancs',
      description: 'Lister les notes d examens blancs.',
      params: { examen: 'string?' },
      run: async ({ examen }) => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!canAccessModule(role, 'examens_blancs')) return { ok:false, status:'failed', errorType:'permission', message:`Acces refuse : examens blancs non disponibles pour ${roleLabelFr(role)}.` };
        const tables = ['notes_examens_blancs', 'grades'];
        let rows = [];
        for (const tb of tables) {
          try {
            const r = await ctx.supabase.from(tb).select('*');
            if (!r.error && Array.isArray(r.data)) { rows = r.data.slice(); break; }
          } catch (_) {}
        }
        if (examen) rows = rows.filter(r => String(r.exam_blanc_id || r.examen_id || r.exam_id || '') === String(examen) || String(r.exam_blanc_id || '') .includes(String(examen)));
        rows = filterByScope(rows, p, ['school_id','ecole_id','ecole']);
        return { ok:true, message:`${rows.length} note(s) d examen blanc.`, data: rows };
      }
    },
    // ---------- Modules specialises : mutuelle ----------
    {
      name: 'mutuelle_cotisations',
      description: 'Lister les cotisations de la mutuelle.',
      params: {},
      run: async () => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!canAccessModule(role, 'mutuelle')) return { ok:false, status:'failed', errorType:'permission', message:`Acces refuse : mutuelle non disponible pour ${roleLabelFr(role)}.` };
        const { data } = await ctx.supabase.from('mutuelle_cotisations').select('*');
        let rows = (data || []).slice();
        rows = filterByScope(rows, p, ['school_id','ecole_id','ecole']);
        const total = rows.reduce((a,b)=>a+Number(b.montant||0),0);
        return { ok:true, message:`${rows.length} cotisation(s), total ${total} FCFA.`, data: rows };
      }
    },
    {
      name: 'mutuelle_operations',
      description: 'Lister les operations de la mutuelle (dons, depenses).',
      params: {},
      run: async () => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!canAccessModule(role, 'mutuelle')) return { ok:false, status:'failed', errorType:'permission', message:`Acces refuse : mutuelle non disponible pour ${roleLabelFr(role)}.` };
        const { data } = await ctx.supabase.from('mutuelle_operations').select('*');
        let rows = (data || []).slice();
        rows = filterByScope(rows, p, ['school_id','ecole_id','ecole']);
        const dons = rows.filter(o=>o.type_operation==='don').reduce((a,b)=>a+Number(b.montant||0),0);
        const dep = rows.filter(o=>o.type_operation==='depense').reduce((a,b)=>a+Number(b.montant||0),0);
        return { ok:true, message:`${rows.length} operation(s), dons ${dons} FCFA, depenses ${dep} FCFA.`, data: rows };
      }
    },
    // ---------- Modules specialises : ecritures mutuelle ----------
    {
      name: 'mutuelle_ajouter_cotisation',
      description: 'Preparer l enregistrement d une cotisation mutuelle (confirmation requise).',
      params: { agent: 'string', school: 'string?', montant: 'number?' },
      run: async ({ agent, school, montant }) => {
        const p = profile(ctx);
        const bureau = String(p.role_mutuelle || '').toLowerCase();
        if (bureau !== 'president' && bureau !== 'tresorier') return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : bureau de la mutuelle requis.' };
        if (isSchoolYearLocked(schoolYear(ctx))) return { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire verrouillee : ecriture impossible.' };
        const agentName = String(agent || '').trim();
        if (!agentName) return { ok:false, status:'failed', errorType:'validation', message:'Precise le nom de l agent.' };
        const year = schoolYear(ctx);
        const { data } = await ctx.supabase.from('mutuelle_cotisations').select('*');
        const existingRows = data || [];
        const existing = existingRows.find(r => String(r.agent_name||'') === agentName && String(r.annee_scolaire||'') === String(year));
        if (existing) return { ok:false, status:'failed', errorType:'validation', message:`Cotisation deja enregistree pour ${agentName} (${year}).` };
        // Montant fourni, sinon montant deja configure pour la mutuelle (aucune valeur fixe imposee).
        const knownAmount = existingRows
          .map(r => Number(r && r.montant))
          .find(value => Number.isFinite(value) && value > 0);
        const amt = Number(montant) > 0 ? Number(montant) : (knownAmount || 0);
        const schoolId = school ? String(school) : (p.school_id || p.ecole_id || null);
        const payload = {
          profile_id: null,
          agent_name: agentName,
          school_id: schoolId,
          school_name: school ? String(school) : (p.ecole_nom || ''),
          montant: amt,
          date_paiement: new Date().toISOString().slice(0, 10),
          annee_scolaire: year,
          recorded_by: p.id || null
        };
        return { ok:true, requiresConfirmation:true, pending: { type:'mutuelle_cotisation', payload, preparedRole: p.role, preparedBureau: bureau, preparedYear: year, expiresAt: Date.now() + 5*60*1000 }, message: amt > 0 ? `Confirmer l enregistrement de la cotisation de ${amt} FCFA pour ${agentName} ?` : `Montant de la cotisation non defini : indiquez le montant de la cotisation de la mutuelle pour ${agentName}.` };
      }
    },
    {
      name: 'mutuelle_ajouter_operation',
      description: 'Preparer l enregistrement d une operation mutuelle (don ou depense, confirmation requise).',
      params: { type: 'string', school: 'string', member: 'string', montant: 'number', note: 'string?', categorie: 'string?' },
      run: async ({ type, school, member, montant, note, categorie }) => {
        const p = profile(ctx);
        const bureau = String(p.role_mutuelle || '').toLowerCase();
        if (bureau !== 'president' && bureau !== 'tresorier') return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : bureau de la mutuelle requis.' };
        if (isSchoolYearLocked(schoolYear(ctx))) return { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire verrouillee : ecriture impossible.' };
        const opType = /depense|dep/i.test(String(type||'')) ? 'depense' : 'don';
        const schoolName = String(school || '').trim();
        if (!schoolName) return { ok:false, status:'failed', errorType:'validation', message:'Choisissez une ecole.' };
        const memberName = String(member || '').trim();
        if (!memberName) return { ok:false, status:'failed', errorType:'validation', message:'Indiquez le nom du membre.' };
        const amt = Number(montant);
        if (!Number.isFinite(amt) || amt <= 0) return { ok:false, status:'failed', errorType:'validation', message:'Montant invalide (superieur a 0).' };
        const category = String(categorie || (opType === 'depense' ? 'Maladie / Autre depense' : 'Don')).trim();
        const payload = {
          type_operation: opType,
          categorie: category,
          school_id: schoolName,
          school_name: schoolName,
          member_name: memberName,
          montant: amt,
          date_operation: new Date().toISOString().slice(0, 10),
          note: String(note || '').trim(),
          annee_scolaire: schoolYear(ctx),
          recorded_by: p.id || null
        };
        return { ok:true, requiresConfirmation:true, pending: { type:'mutuelle_operation', payload, preparedRole: p.role, preparedBureau: bureau, preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000 }, message:`Confirmer l enregistrement ${opType === 'don' ? 'du don' : 'de la depense'} de ${amt} FCFA pour ${memberName} ?` };
      }
    },
    {
      name: 'mutuelle_annuler_cotisation',
      description: 'Preparer l annulation d une cotisation mutuelle (confirmation requise).',
      params: { agent: 'string' },
      run: async ({ agent }) => {
        const p = profile(ctx);
        const bureau = String(p.role_mutuelle || '').toLowerCase();
        if (bureau !== 'president' && bureau !== 'tresorier') return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : bureau de la mutuelle requis.' };
        if (isSchoolYearLocked(schoolYear(ctx))) return { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire verrouillee : ecriture impossible.' };
        const agentName = String(agent || '').trim();
        if (!agentName) return { ok:false, status:'failed', errorType:'validation', message:'Precise le nom de l agent.' };
        const year = schoolYear(ctx);
        const { data } = await ctx.supabase.from('mutuelle_cotisations').select('*');
        const existing = (data||[]).find(r => String(r.agent_name||'') === agentName && String(r.annee_scolaire||'') === String(year));
        if (!existing) return { ok:false, status:'failed', errorType:'validation', message:`Aucune cotisation trouvee pour ${agentName}.` };
        return { ok:true, requiresConfirmation:true, pending: { type:'mutuelle_annuler_cotisation', targetId: existing.id, agentName, preparedRole: p.role, preparedBureau: bureau, preparedYear: year, expiresAt: Date.now() + 5*60*1000 }, message:`Confirmer l annulation de la cotisation de ${agentName} ?` };
      }
    },
    // ---------- Modules specialises : ecritures examens blancs ----------
    {
      name: 'examens_blancs_saisir_note',
      description: 'Preparer la saisie ou la correction d une note d examen blanc (confirmation requise).',
      params: { examen: 'string', eleve: 'string', matiere: 'string', note: 'number' },
      run: async ({ examen, eleve, matiere, note }) => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!['titulaire','directeur','super_admin'].includes(role)) return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : saisie des examens blancs non autorisee.' };
        if (isSchoolYearLocked(schoolYear(ctx))) return { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire verrouillee : ecriture impossible.' };
        const tables = ['examens_blancs', 'exam_blancs'];
        let exams = [];
        for (const tb of tables) {
          try { const r = await ctx.supabase.from(tb).select('*'); if (!r.error && Array.isArray(r.data)) { exams = r.data.slice(); break; } } catch (_) {}
        }
        const exam = exams.find(e => String(e.id) === String(examen) || String(e.titre||e.nom||e.libelle||'').toLowerCase() === String(examen||'').toLowerCase());
        if (!exam) return { ok:false, status:'failed', errorType:'validation', message:'Examen blanc introuvable.' };
        const scope = getDataScope(p);
        const examSchool = exam.school_id || exam.ecole_id || exam.ecole;
        if (examSchool) {
          const allowedSchools = scope.global ? null : new Set([String(scope.schoolId), ...(scope.followedSchools||[]).map(String)]);
          if (allowedSchools && !allowedSchools.has(String(examSchool))) return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : examen hors perimetre.' };
        } else {
          return { ok:false, status:'failed', errorType:'permission', message:'Périmetre inconnu pour cet examen : operation refusee.' };
        }
        const students = await (async () => { const { data } = await ctx.supabase.from('students').select('*'); return (data||[]).slice(); })();
        const sorted = students.slice().sort((a,b)=>String(a.full_name||a.nom||'').localeCompare(String(b.full_name||b.nom||'')));
        const student = sorted.find(s => String(s.id) === String(eleve) || String(s.full_name|| (s.nom+' '+s.prenom)).toLowerCase() === String(eleve||'').toLowerCase());
        if (!student) return { ok:false, status:'failed', errorType:'validation', message:'Eleve introuvable.' };
        const { data: subjectsData } = await ctx.supabase.from('matieres').select('*');
        const subjects = (subjectsData||[]).slice();
        const subject = subjects.find(s => String(s.id) === String(matiere) || String(s.nom||s.name||'').toLowerCase() === String(matiere||'').toLowerCase());
        if (!subject) return { ok:false, status:'failed', errorType:'validation', message:'Matiere introuvable.' };
        const val = Number(note);
        const bareme = Number(subject.bareme) > 0 ? Number(subject.bareme) : 10;
        if (!Number.isFinite(val) || val < 0 || val > bareme) return { ok:false, status:'failed', errorType:'validation', message:`Note invalide (0 a ${bareme}).` };
        const { data: notesData } = await ctx.supabase.from('notes_examens_blancs').select('*');
        const existing = (notesData||[]).find(n => String(n.exam_blanc_id) === String(exam.id) && String(n.eleve_id) === String(student.id) && String(n.matiere_id) === String(subject.id));
        const operation = existing ? 'update' : 'insert';
        const payload = {
          exam_blanc_id: exam.id,
          eleve_id: student.id,
          matiere_id: subject.id,
          note: val,
          id: existing ? existing.id : null
        };
        const label = (student.full_name || (student.nom + ' ' + (student.prenom||''))).trim();
        return { ok:true, requiresConfirmation:true, pending: { type:'examen_blanc_note', operation, payload, preparedRole: role, preparedSchoolId: examSchool, preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000 }, message:`Confirmer la ${operation === 'update' ? 'correction' : 'saisie'} de la note ${val}/${bareme} pour ${label} en ${subject.nom||subject.name} ?` };
      }
    },
    {
      name: 'examens_blancs_moyennes',
      description: 'Calculer les moyennes des notes d un examen blanc.',
      params: { examen: 'string' },
      run: async ({ examen }) => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!canAccessModule(role, 'examens_blancs')) return { ok:false, status:'failed', errorType:'permission', message:`Acces refuse : examens blancs non disponibles pour ${roleLabelFr(role)}.` };
        const tables = ['examens_blancs', 'exam_blancs'];
        let exams = [];
        for (const tb of tables) {
          try { const r = await ctx.supabase.from(tb).select('*'); if (!r.error && Array.isArray(r.data)) { exams = r.data.slice(); break; } } catch (_) {}
        }
        const exam = exams.find(e => String(e.id) === String(examen) || String(e.titre||e.nom||e.libelle||'').toLowerCase() === String(examen||'').toLowerCase());
        if (!exam) return { ok:false, status:'failed', errorType:'validation', message:'Examen blanc introuvable.' };
        const { data: notesData } = await ctx.supabase.from('notes_examens_blancs').select('*');
        const notes = (notesData||[]).filter(n => String(n.exam_blanc_id) === String(exam.id));
        const { data: studentsData } = await ctx.supabase.from('students').select('*');
        const students = (studentsData||[]).slice();
        const byStudent = {};
        notes.forEach(n => {
          const sid = String(n.eleve_id);
          if (!byStudent[sid]) byStudent[sid] = [];
          byStudent[sid].push(Number(n.note));
        });
        const lines = Object.keys(byStudent).map(sid => {
          const st = students.find(s => String(s.id) === sid);
          const name = st ? (st.full_name || (st.nom + ' ' + (st.prenom||''))) : sid;
          const vals = byStudent[sid].filter(v => !isNaN(v));
          const avg = vals.length ? (vals.reduce((a,b)=>a+b,0)/vals.length) : 0;
          return `${name}: ${Math.round(avg*100)/100}`;
        });
        return { ok:true, message: lines.length ? `Moyennes examen ${exam.titre||exam.nom||exam.id} : ${lines.join('; ')}.` : 'Aucune note pour cet examen.', data: byStudent };
      }
    },
    // ---------- Lot 8 : analyse avancee ----------
    {
      name: 'analyser_classe',
      description: 'Analyser les resultats d une classe (moyennes, difficultes, anomalies, recommandations).',
      params: { trimestre: 'number?', classe: 'string?' },
      run: async ({ trimestre, classe }) => {
        const p = profile(ctx);
        const role = p.role || '';
        if (!canAccessModule(role, 'analyse')) {} // no-op guard
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const classId = classe || p.class_id || p.classe_id || null;
        if (!classId) return { ok:false, status:'failed', errorType:'validation', message:'Classe non determinee.' };
        const students = await (async () => {
          const { data } = await ctx.supabase.from('students').select('*').eq('class_id', classId);
          if (Array.isArray(data) && data.length) return data.slice();
          const r2 = await ctx.supabase.from('students').select('*').eq('classe_id', classId);
          return (r2.data || []).slice();
        })();
        const subjects = await fetchSubjects(ctx);
        const notes = normalizeNotes(await loadClassNotes(ctx.supabase, classId, students, t));
        const active = students.filter(s => s.status !== 'A' && s.status !== 'archive');
        const rows = active.map(s => {
          let sumPN=0, sumCoef=0, count=0;
          notes.filter(n => String(n.eleve_id)===String(s.id) && n.trimestre===t && n.note!=null).forEach(n => {
            const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
            const max = sub ? (parseFloat(sub.bareme)||10) : 10;
            const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
            sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
          });
          const avg = (count>0 && sumCoef>0) ? (sumPN/sumCoef)*10 : null;
          return { student: s, avg: avg==null?null:Math.round(avg*100)/100, count };
        });
        const withNotes = rows.filter(r=>r.avg!=null);
        const classAvg = withNotes.length ? Math.round((withNotes.reduce((a,b)=>a+b.avg,0)/withNotes.length)*100)/100 : null;
        const weak = rows.filter(r=>r.avg!=null && r.avg < 5);
        const noNotes = rows.filter(r=>r.count===0);
        const top = rows.filter(r=>r.avg!=null).sort((a,b)=>b.avg-a.avg).slice(0,3);
        // subject averages
        const subjectStats = subjects.map(sub => {
          const vals = notes.filter(n=>String(n.matiere_id)===String(sub.id) && n.trimestre===t && n.note!=null).map(n=>parseFloat(n.note));
          const bareme = parseFloat(sub.bareme)||10;
          const avg = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null;
          return { subject: sub.nom || sub.name, avg: avg==null?null:Math.round(avg*100)/100, count: vals.length, bareme };
        }).filter(s=>s.count>0).sort((a,b)=> (a.avg||0)-(b.avg||0));
        const weakSubjects = subjectStats.filter(s=> (s.avg||0) < ( (s.bareme||10)*0.5 ));
        // anomalies
        const anomalies = [];
        if (noNotes.length) anomalies.push({ type:'notes_manquantes', certain:true, detail:`${noNotes.length} eleve(s) sans notes au T${t}.` });
        const extreme = notes.filter(n=> n.note!=null && (parseFloat(n.note) < 0 || parseFloat(n.note) > (subjects.find(s=>String(s.id)===String(n.matiere_id))?.bareme||10)));
        if (extreme.length) anomalies.push({ type:'note_extreme', certain:true, detail:`${extreme.length} note(s) hors bareme.` });
        // duplicates
        const seen = new Set();
        const dups = [];
        notes.forEach(n => { const key = `${n.eleve_id}|${n.matiere_id}|${n.trimestre}`; if (seen.has(key)) dups.push(key); seen.add(key); });
        if (dups.length) anomalies.push({ type:'doublon', certain:false, detail:`${dups.length} doublon(s) possible(s) de notes.` });
        if (weak.length > active.length*0.5 && active.length>0) anomalies.push({ type:'classe_faible', certain:false, detail:'Plus de la moitie de la classe est en difficulte.' });
        // recommendations
        const recs = [];
        if (weak.length) recs.push(`Soutien cible pour ${weak.slice(0,5).map(w=>w.student.full_name || (w.student.nom+' '+w.student.prenom)).join(', ')}.`);
        if (weakSubjects.length) recs.push(`Renforcer les matieres : ${weakSubjects.map(s=>s.subject).join(', ')}.`);
        if (noNotes.length) recs.push('Completer les notes manquantes avant bilan definitif.');
        if (!recs.length) recs.push('Maintenir les acquis et poursuivre le suivi.');
        let msg = `Bilan classe T${t} : ${active.length} eleves, moyenne ${classAvg==null?'N/A':classAvg}/10.`;
        if (top.length) msg += ` Major : ${top[0].student.full_name || (top[0].student.nom+' '+top[0].student.prenom)} (${top[0].avg}).`;
        if (weak.length) msg += ` ${weak.length} eleve(s) en difficulte.`;
        if (noNotes.length) msg += ` ${noNotes.length} sans notes.`;
        if (weakSubjects.length) msg += ` Matieres faibles : ${weakSubjects.map(s=>s.subject).join(', ')}.`;
        msg += ` Recommandations : ${recs.join(' ')}`;
        return { ok:true, message: msg, data: { classAvg, rows, subjectStats, weak, noNotes, anomalies, recommendations: recs } };
      }
    },
    {
      name: 'analyser_ecole',
      description: 'Analyser les resultats d une ecole (classes, moyennes, anomalies, recommandations).',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const p = profile(ctx);
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const schoolId = p.school_id || p.ecole_id || null;
        const scope = getDataScope(p);
        const schoolIds = scope.global ? null : [String(scope.schoolId), ...(scope.followedSchools||[]).map(String)].filter(Boolean);
        // fetch classes
        const { data: classesData } = await ctx.supabase.from('classes').select('*');
        const classes = (classesData||[]).slice().filter(c => {
          if (scope.global) return true;
          const cid = c.school_id || c.ecole_id || c.school;
          return !cid || (schoolIds && schoolIds.includes(String(cid)));
        });
        const classResults = [];
        for (const c of classes) {
          const cid = c.id;
          const { data: studs } = await ctx.supabase.from('students').select('*').eq('class_id', cid);
          const students = (studs && studs.length) ? studs.slice() : (await ctx.supabase.from('students').select('*').eq('classe_id', cid)).data || [];
          const active = students.filter(s => s.status !== 'A');
          const notes = normalizeNotes(await loadClassNotes(ctx.supabase, cid, students, t));
          const subjects = await fetchSubjects(ctx);
          const avgs = active.map(s => {
            let sumPN=0, sumCoef=0, count=0;
            notes.filter(n=>String(n.eleve_id)===String(s.id) && n.trimestre===t && n.note!=null).forEach(n=>{
              const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
              const max = sub ? (parseFloat(sub.bareme)||10) : 10;
              const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
              sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
            });
            return (count>0 && sumCoef>0) ? (sumPN/sumCoef)*10 : null;
          }).filter(v=>v!=null);
          const classAvg = avgs.length ? Math.round((avgs.reduce((a,b)=>a+b,0)/avgs.length)*100)/100 : null;
          classResults.push({ classe: c.nom || c.name || cid, classId: cid, avg: classAvg, effectif: active.length, notesCount: notes.length });
        }
        const valid = classResults.filter(c=>c.avg!=null);
        const schoolAvg = valid.length ? Math.round((valid.reduce((a,b)=>a+b.avg,0)/valid.length)*100)/100 : null;
        const weakClasses = classResults.filter(c=> c.avg!=null && c.avg < 5).sort((a,b)=> (a.avg||0)-(b.avg||0));
        const anomalies = [];
        if (weakClasses.length) anomalies.push({ type:'classes_faibles', certain:false, detail:`${weakClasses.length} classe(s) sous 5/10.` });
        const noNotesClasses = classResults.filter(c=> c.notesCount===0);
        if (noNotesClasses.length) anomalies.push({ type:'pas_de_notes', certain:true, detail:`${noNotesClasses.length} classe(s) sans notes.` });
        const recs = [];
        if (weakClasses.length) recs.push(`Accompagnement prioritaire pour : ${weakClasses.map(c=>c.classe).join(', ')}.`);
        if (noNotesClasses.length) recs.push('Completer la saisie des notes.');
        if (!recs.length) recs.push('Resultats globalement satisfaisants ; poursuivre le suivi.');
        let msg = `Bilan ecole T${t} : ${classes.length} classe(s), moyenne ${schoolAvg==null?'N/A':schoolAvg}/10.`;
        if (weakClasses.length) msg += ` Classes faibles : ${weakClasses.map(c=>c.classe).join(', ')}.`;
        msg += ` Recommandations : ${recs.join(' ')}`;
        return { ok:true, message: msg, data: { schoolAvg, classResults, weakClasses, anomalies, recommendations: recs } };
      }
    },
    {
      name: 'comparer_trimestres',
      description: 'Comparer les moyennes de deux trimestres pour une classe.',
      params: { t1: 'number?', t2: 'number?', classe: 'string?' },
      run: async ({ t1, t2, classe }) => {
        const p = profile(ctx);
        const a = Number(t1) || 1;
        const b = Number(t2) || 2;
        const classId = classe || p.class_id || p.classe_id || null;
        if (!classId) return { ok:false, status:'failed', errorType:'validation', message:'Classe non determinee.' };
        const students = await (async () => {
          const { data } = await ctx.supabase.from('students').select('*').eq('class_id', classId);
          if (Array.isArray(data) && data.length) return data.slice();
          const r2 = await ctx.supabase.from('students').select('*').eq('classe_id', classId);
          return (r2.data || []).slice();
        })();
        const subjects = await fetchSubjects(ctx);
        async function classAvgFor(t) {
          const notes = normalizeNotes(await loadClassNotes(ctx.supabase, classId, students, t));
          const active = students.filter(s => s.status !== 'A');
          const avgs = active.map(s => {
            let sumPN=0, sumCoef=0, count=0;
            notes.filter(n=>String(n.eleve_id)===String(s.id) && n.trimestre===t && n.note!=null).forEach(n=>{
              const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
              const max = sub ? (parseFloat(sub.bareme)||10) : 10;
              const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
              sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
            });
            return (count>0 && sumCoef>0) ? (sumPN/sumCoef)*10 : null;
          }).filter(v=>v!=null);
          return avgs.length ? Math.round((avgs.reduce((x,y)=>x+y,0)/avgs.length)*100)/100 : null;
        }
        const avgA = await classAvgFor(a);
        const avgB = await classAvgFor(b);
        if (avgA==null || avgB==null) return { ok:false, status:'failed', errorType:'validation', message:'Donnees insuffisantes pour comparer.' };
        const delta = Math.round((avgB-avgA)*100)/100;
        const trend = delta > 0 ? 'progression' : (delta < 0 ? 'regression' : 'stabilite');
        return { ok:true, message: `Comparaison T${a} (${avgA}/10) vs T${b} (${avgB}/10) : ${trend} de ${Math.abs(delta)} point(s).`, data: { avgA, avgB, delta, trend } };
      }
    },
    {
      name: 'tendances_eleves',
      description: 'Identifier les eleves en progression ou regression entre deux trimestres.',
      params: { t1: 'number?', t2: 'number?', classe: 'string?' },
      run: async ({ t1, t2, classe }) => {
        const p = profile(ctx);
        const a = Number(t1) || 1;
        const b = Number(t2) || 2;
        const classId = classe || p.class_id || p.classe_id || null;
        if (!classId) return { ok:false, status:'failed', errorType:'validation', message:'Classe non determinee.' };
        const students = await (async () => {
          const { data } = await ctx.supabase.from('students').select('*').eq('class_id', classId);
          if (Array.isArray(data) && data.length) return data.slice();
          const r2 = await ctx.supabase.from('students').select('*').eq('classe_id', classId);
          return (r2.data || []).slice();
        })();
        const subjects = await fetchSubjects(ctx);
        async function avgFor(student, t) {
          const { data } = await ctx.supabase.from('notes').select('*').eq('eleve_id', student.id);
          const notes = normalizeNotes(data||[]).filter(n=>n.trimestre===t && n.note!=null);
          let sumPN=0, sumCoef=0, count=0;
          notes.forEach(n=>{
            const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
            const max = sub ? (parseFloat(sub.bareme)||10) : 10;
            const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
            sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
          });
          return (count>0 && sumCoef>0) ? Math.round((sumPN/sumCoef)*10*100)/100 : null;
        }
        const prog = [], reg = [], stable = [];
        for (const s of students.filter(x=>x.status!=='A')) {
          const a1 = await avgFor(s, a);
          const a2 = await avgFor(s, b);
          if (a1==null || a2==null) continue;
          const d = Math.round((a2-a1)*100)/100;
          const name = s.full_name || (s.nom+' '+s.prenom);
          if (d > 0.5) prog.push({ name, delta: d });
          else if (d < -0.5) reg.push({ name, delta: d });
          else stable.push({ name, delta: d });
        }
        let msg = `Tendances T${a}->T${b} : ${prog.length} progression(s), ${reg.length} regression(s), ${stable.length} stable(s).`;
        if (prog.length) msg += ` Progression : ${prog.slice(0,5).map(x=>x.name).join(', ')}.`;
        if (reg.length) msg += ` Regression : ${reg.slice(0,5).map(x=>x.name).join(', ')}.`;
        return { ok:true, message: msg, data: { progression: prog, regression: reg, stable } };
      }
    },
    {
      name: 'detecter_anomalies',
      description: 'Detecter les anomalies et incoherences dans les donnees scolaires.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const p = profile(ctx);
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const scope = getDataScope(p);
        const classId = p.class_id || p.classe_id;
        const schoolId = p.school_id || p.ecole_id;
        // fetch students in scope
        let students = [];
        if (classId) {
          const { data } = await ctx.supabase.from('students').select('*').eq('class_id', classId);
          students = (data && data.length) ? data.slice() : ((await ctx.supabase.from('students').select('*').eq('classe_id', classId)).data || []).slice();
        } else {
          const { data } = await ctx.supabase.from('students').select('*');
          students = (data||[]).slice();
        }
        const subjects = await fetchSubjects(ctx);
        const anomalies = [];
        // students without notes
        const noNotes = [];
        for (const s of students.filter(x=>x.status!=='A')) {
          const { data } = await ctx.supabase.from('notes').select('*').eq('eleve_id', s.id);
          const ns = (data||[]).filter(n=>n.trimestre===t);
          if (!ns.length) noNotes.push(s.full_name || (s.nom+' '+s.prenom));
        }
        if (noNotes.length) anomalies.push({ type:'eleves_sans_notes', certain:true, detail:`${noNotes.length} eleve(s) sans notes au T${t}.`, items: noNotes });
        // extreme notes
        const { data: allNotes } = await ctx.supabase.from('notes').select('*');
        const notesT = (allNotes||[]).filter(n=>n.trimestre===t);
        const extreme = notesT.filter(n => {
          const sub = subjects.find(s=>String(s.id)===String(n.matiere_id));
          const max = sub ? (parseFloat(sub.bareme)||10) : 10;
          const v = parseFloat(n.note);
          return !isNaN(v) && (v < 0 || v > max);
        });
        if (extreme.length) anomalies.push({ type:'notes_extremes', certain:true, detail:`${extreme.length} note(s) hors bareme.`, items: extreme.map(n=>n.id) });
        // duplicates
        const seen = new Set(); const dups = [];
        notesT.forEach(n => { const key = `${n.eleve_id}|${n.matiere_id}|${n.trimestre}`; if (seen.has(key)) dups.push(key); seen.add(key); });
        if (dups.length) anomalies.push({ type:'doublons', certain:false, detail:`${dups.length} doublon(s) possible(s).` });
        // incoherent averages: student avg > 10 or <0 already covered
        // missing notes count vs subjects
        const missingCounts = students.filter(x=>x.status!=='A').map(s => {
          const ns = notesT.filter(n=>String(n.eleve_id)===String(s.id));
          return { name: s.full_name || (s.nom+' '+s.prenom), count: ns.length, expected: subjects.length };
        }).filter(x => x.count > 0 && x.count < x.expected);
        if (missingCounts.length) anomalies.push({ type:'notes_incompletes', certain:true, detail:`${missingCounts.length} eleve(s) avec notes incompletes.` });
        // inconsistent counts: students count vs notes
        if (!anomalies.length) anomalies.push({ type:'aucune', certain:true, detail:'Aucune anomalie majeure detectee.' });
        let msg = `Detection d anomalies T${t} : ${anomalies.filter(a=>a.type!=='aucune').length} anomalie(s). ` + anomalies.map(a=>a.detail).join(' ');
        return { ok:true, message: msg, data: { anomalies, noNotes, missingCounts } };
      }
    },
    {
      name: 'recommandations',
      description: 'Generer des recommandations pedagogiques et administratives a partir des donnees.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const p = profile(ctx);
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const role = p.role || '';
        const a = await (async () => {
          // reuse analyser_classe if class available
          if (p.class_id || p.classe_id) {
            const tool = (ctx._tools || []).find? null : null;
            return null;
          }
          return null;
        })();
        const recs = [];
        if (role === 'titulaire') recs.push('Priorite : soutien aux eleves en difficulte et completion des notes manquantes.');
        if (role === 'directeur') recs.push('Priorite : accompagnement des classes faibles et suivi des titulaires.');
        if (role === 'encadreur') recs.push('Priorite : harmonisation pedagogique entre ecoles du secteur.');
        if (role === 'chef_ceb') recs.push('Priorite : allocation de ressources vers les ecoles en difficulte.');
        if (role === 'statisticien') recs.push('Priorite : consolidation et verification des donnees statistiques.');
        if (role === 'responsable_examens') recs.push('Priorite : verification des notes d examens blancs et calcul des moyennes.');
        if (!recs.length) recs.push('Poursuivre le suivi pedagogique.');
        return { ok:true, message: `Recommandations (${role||'profil'}) T${t} : ${recs.join(' ')}`, data: { recommendations: recs } };
      }
    },
        {
      name: 'synthese_ceb',
      description: 'Synthese globale de la CEB (classes, anomalies, recommandations).',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const schoolCount = await countTable(ctx, 'schools', {});
        const classCount = await countTable(ctx, 'classes', {});
        const studentCount = await countTable(ctx, 'students', {});
        const noteCount = await countTable(ctx, 'notes', {});
        const ecoles = schoolCount != null ? schoolCount : 0;
        const classes = classCount != null ? classCount : 0;
        const eleves = studentCount != null ? studentCount : 0;
        return { ok:true, message: `Synthese CEB T${t} : ${ecoles} ecole(s), ${classes} classe(s), ${eleves} eleve(s), ${noteCount != null ? noteCount : 0} note(s). Consultez analyser_ecole pour le detail.`, data: { ecoles, classes, totalStudents: eleves, notes: noteCount != null ? noteCount : 0 } };
      }
    },
    {
      name: 'comparer_ecoles',
      description: 'Comparer les resultats des ecoles dans le perimetre.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const p = profile(ctx);
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const { data: schools } = await ctx.supabase.from('schools').select('*');
        const list = (schools||[]).slice();
        const results = [];
        for (const sch of list) {
          const { data: classes } = await ctx.supabase.from('classes').select('*');
          const schClasses = (classes||[]).filter(c => String(c.school_id||c.ecole_id||c.school) === String(sch.id));
          let sum=0, n=0;
          for (const c of schClasses) {
            const { data: studs } = await ctx.supabase.from('students').select('*').eq('class_id', c.id);
            const students = (studs && studs.length) ? studs.slice() : [];
            const subjects = await fetchSubjects(ctx);
            const notes = normalizeNotes(await loadClassNotes(ctx.supabase, c.id, students, t));
            const avgs = students.filter(s=>s.status!=='A').map(s=>{
              let sumPN=0,sumCoef=0,count=0;
              notes.filter(nn=>String(nn.eleve_id)===String(s.id) && nn.trimestre===t && nn.note!=null).forEach(nn=>{
                const sub=subjects.find(x=>String(x.id)===String(nn.matiere_id));
                const max=sub?(parseFloat(sub.bareme)||10):10;
                const coef=sub?(parseFloat(sub.coefficient)||1):1;
                sumPN+=(parseFloat(nn.note)/max)*coef; sumCoef+=coef; count++;
              });
              return (count>0 && sumCoef>0)? (sumPN/sumCoef)*10 : null;
            }).filter(v=>v!=null);
            if (avgs.length) { sum += avgs.reduce((a,b)=>a+b,0)/avgs.length; n++; }
          }
          const avg = n ? Math.round((sum/n)*100)/100 : null;
          if (avg != null) results.push({ ecole: sch.nom || sch.name || sch.id, moyenne: avg });
        }
        results.sort((a,b)=>b.moyenne-a.moyenne);
        let msg = `Comparaison des ecoles T${t} : ${results.length} ecole(s).`;
        if (results.length) msg += ' ' + results.map(r=>`${r.ecole}: ${r.moyenne}/10`).join('; ') + '.';
        if (!results.length) msg += ' Donnees insuffisantes.';
        return { ok:true, message: msg, data: results };
      }
    },
    // ---------- Generic data engine ----------
    {
      name: 'resoudre_entite',
      description: 'Resoudre une entite par nom ou position (premier, dernier, numero N) dans une table.',
      params: { table: 'string', query: 'string' },
      run: async ({ table, query }) => {
        const res = await resolveEntityResolution(ctx, table || 'students', query);
        if (res.ambiguous) {
          return { ok:false, requiresClarification:true, candidates: res.candidates, field:'entity', message:`Plusieurs correspondances : ${res.candidates.map(c => entityLabel(c)).join(', ')}. Precise.` };
        }
        const rec = res.entity;
        if (!rec) return { ok:false, message:'Entite introuvable.' };
        ctx.state.assistantMemory = ctx.state.assistantMemory || {};
        return { ok:true, message:`Entite resolue : ${entityLabel(rec)}.`, data: rec };
      }
    },
    {
      name: 'lire_table',
      description: 'Lire/filtrer/trier/paginer une table du schema.',
      params: { table: 'string', filters: 'object?', columns: 'array?', orderBy: 'string?', ascending: 'boolean?', limit: 'number?', offset: 'number?', search: 'string?', searchColumn: 'string?' },
      run: async ({ table, filters, columns, orderBy, ascending, limit, offset, search, searchColumn }) => {
        const t = table || 'students';
        if (!isKnownTable(t)) return { ok:false, status:'failed', errorType:'validation', message:`Table inconnue: ${t}.` };
        const rows = await queryTable(ctx, t, filters || {}, { columns, orderBy, ascending, limit, offset, search, searchColumn });
        return { ok:true, message:`${tableLabelFr(t)} : ${rows.length} enregistrement(s).`, data: rows };
      }
    },
    {
      name: 'decouvrir_schema',
      description: 'Lister les tables accessibles et leur description.',
      params: {},
      run: async () => {
        const tables = listTables();
        return { ok:true, message:`${tables.length} tables connues.`, data: tables.map(t => ({ table: t, description: (describeTable(t) || {}).description })) };
      }
    },
    {
      name: 'decrire_table',
      description: 'Decrire une table: colonnes, cle primaire, relations.',
      params: { table: 'string' },
      run: async ({ table }) => {
        const t = table || '';
        const d = describeTable(t);
        if (!d) return { ok:false, status:'failed', errorType:'validation', message:`Table inconnue: ${t}.` };
        return { ok:true, message:`Table ${t}: ${d.columns.length} colonnes.`, data: d };
      }
    },
    {
      name: 'rechercher_croise',
      description: 'Croiser deux tables via une relation connue (cle etrangere).',
      params: { tableA: 'string', tableB: 'string', fkColumn: 'string?', value: 'string?', search: 'string?', columnsA: 'array?', columnsB: 'array?' },
      run: async ({ tableA, tableB, fkColumn, value, search, columnsA, columnsB, filtersA, filtersB }) => {
        const a = tableA || '';
        const b = tableB || '';
        if (!isKnownTable(a) || !isKnownTable(b)) return { ok:false, status:'failed', errorType:'validation', message:'Table inconnue.' };
        const rels = relationsOf(a);
        let fk = fkColumn;
        if (!fk) {
          for (const [col, ref] of Object.entries(rels)) {
            if (String(ref).split('.')[0] === b) { fk = col; break; }
          }
        }
        if (!fk) return { ok:false, status:'failed', errorType:'validation', message:`Aucune relation connue entre ${a} et ${b}.` };
        let rowsA = await queryTable(ctx, a, filtersA || {}, { columns: columnsA });
        if (search) {
          const qn = normalizeText(search);
          rowsA = rowsA.filter(r => entitySearchable(r).includes(qn));
        }
        const ids = (value ? [value] : rowsA.map(r => r[fk]).filter(Boolean));
        const rowsB = await queryTable(ctx, b, filtersB || {}, { columns: columnsB });
        const refTable = String(relationsOf(a)[fk] || '').split('.')[0];
        let filteredB = rowsB;
        if (refTable === b && ids.length) {
          filteredB = rowsB.filter(r => ids.map(String).includes(String(r.id)));
        }
        if (search && refTable !== b) {
          const qn = normalizeText(search);
          filteredB = filteredB.filter(r => entitySearchable(r).includes(qn));
        }
        return { ok:true, message:`Croisement ${a} x ${b}: ${rowsA.length} + ${filteredB.length}.`, data: { tableA: a, tableB: b, fk, rowsA, rowsB: filteredB } };
      }
    },
    {
      name: 'agreger',
      description: 'Agreger une colonne (count, sum, avg, min, max) sur une table.',
      params: { table: 'string', field: 'string?', operation: 'string?' },
      run: async ({ table, field, operation, filters }) => {
        const val = await aggregateStats(ctx, table || 'students', field || 'id', operation || 'count', filters || {});
        return { ok:true, message:`${tableLabelFr(table || 'students')} : ${val}.`, data: val };
      }
    },
    {
      name: 'metriques_classe',
      description: 'Calculer les metriques de classe pour un trimestre.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const m = await computeClassMetrics(ctx, trimestre ? Number(trimestre) : (ctx.state.assistantMemory?.lastTerm || 1));
        return { ok:true, message: m.message, data: m.data };
      }
    },
    {
      name: 'resumer_donnees',
      description: 'Resumer les donnees actives accessibles au role.',
      params: {},
      run: async () => {
        const s = await summarizeActiveData(ctx);
        return { ok:true, message: s };
      }
    },
    {
      name: 'ecrire_table',
      description: 'Creer/modifier/supprimer un enregistrement (validation generique requise).',
      params: { table: 'string', operation: 'string?', id: 'string?', query: 'string?', values: 'object?' },
      run: async ({ table, operation, id, query, values, filters }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const tb = table || 'students';
        if (SPECIALIZED_MODULE_TABLES.has(tb)) return { ok:false, status:'failed', errorType:'permission', message:'Module specialise : utiliser les outils dedies (mutuelle/examens).' };
        const op = String(operation || 'insert').toLowerCase();
        const target = (id || query) ? await resolveEntity(ctx, table || 'students', id || query) : null;
        const pending = { type:'generic_write', operation: op, table: tb, target, values: values || {}, filters: filters || {}, preparedRole: (ctx.state.profile || {}).role || '', preparedSchoolId: schoolId(ctx), preparedClassId: classId(ctx), preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000 };
        const label = target ? (target.full_name || target.nom || target.name || target.id) : (id || query || '');
        return { ok:false, requiresConfirmation:true, pending, message:`Confirmer ${op} sur ${tableLabelFr(table)}${label ? ' ('+label+')' : ''} ? → [ Valider ] | [ Annuler ]` };
      }
    },
    {
      name: 'preparer_ecriture',
      description: 'Preparer une ecriture universelle (insert/update/delete) avec apercu, sans executer.',
      params: { table: 'string', operation: 'string?', values: 'object?', id: 'string?', ids: 'array?', filters: 'object?' },
      run: async ({ table, operation, values, id, ids, filters }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const tb = table || '';
        if (!isKnownTable(tb)) return { ok:false, status:'failed', errorType:'validation', message:`Table inconnue: ${tb}.` };
        if (SPECIALIZED_MODULE_TABLES.has(tb)) return { ok:false, status:'failed', errorType:'permission', message:'Module specialise : utiliser les outils dedies (mutuelle/examens).' };
        const catalog = describeTable(tb);
        const cols = new Set(catalog.columns || []);
        const forbidden = new Set(['id','created_at','updated_at','created_by']);
        const op = String(operation || 'insert').toLowerCase();
        if (!['insert','update','delete'].includes(op)) return { ok:false, status:'failed', errorType:'validation', message:'Operation inconnue.' };
        // validate values columns
        const valueList = Array.isArray(values) ? values : (values && typeof values === 'object' ? [values] : []);
        if (op !== 'delete' && valueList.length === 0 && op !== 'insert') {}
        for (const v of valueList) {
          for (const k of Object.keys(v || {})) {
            if (!cols.has(k)) return { ok:false, status:'failed', errorType:'validation', message:`Colonne inconnue: ${k}.` };
            if (forbidden.has(k)) return { ok:false, status:'failed', errorType:'validation', message:`Colonne interdite: ${k}.` };
          }
        }
        // inject scope for inserts
        if (op === 'insert') {
          valueList.forEach(v => {
            const prof = ctx.state.profile || {};
            if (cols.has('school_id') && v.school_id == null && prof.school_id) v.school_id = prof.school_id;
            if (cols.has('ecole_id') && v.ecole_id == null && prof.school_id) v.ecole_id = prof.school_id;
            if (cols.has('class_id') && v.class_id == null && prof.class_id) v.class_id = prof.class_id;
            if (cols.has('classe_id') && v.classe_id == null && prof.class_id) v.classe_id = prof.class_id;
          });
        }
        // identify targets for update/delete
        let targets = [];
        if (op !== 'insert') {
          if (Array.isArray(ids) && ids.length) {
            for (const iid of ids) {
              const rows = await queryTable(ctx, tb, { id: iid });
              if (rows.length) targets.push(rows[0]);
            }
          } else if (id || (filters && (filters.id || filters.query))) {
            const q = id || (filters && (filters.id || filters.query));
            const r = await resolveEntity(ctx, tb, q);
            if (r) targets.push(r);
          } else if (filters && Object.keys(filters).length) {
            targets = await queryTable(ctx, tb, filters);
          } else {
            return { ok:false, status:'failed', errorType:'validation', message:'Cible requise (id, ids ou filters).' };
          }
          if (!targets.length) return { ok:false, status:'failed', errorType:'validation', message:'Aucun enregistrement cible.' };
          if (targets.length > 25) return { ok:false, status:'failed', errorType:'validation', message:'Trop d enregistrements cibles (max 25).' };
          for (const r of targets) {
            if (!scopeAllowedUniversal(ctx, tb, r)) return { ok:false, status:'failed', errorType:'permission', message:'Operation hors perimetre autorise.' };
          }
        }
        const snapshot = targets.map(r => ({ ...r }));
        const pending = {
          type: 'universal_write',
          operation: op,
          table: tb,
          values: op === 'insert' ? (Array.isArray(values) ? values : valueList) : (values || {}),
          targets: targets.map(r => ({ id: r.id })),
          targetIds: targets.map(r => r.id),
          filters: filters || {},
          snapshot,
          before: snapshot,
          preparedRole: (ctx.state.profile || {}).role || '',
          preparedSchoolId: schoolId(ctx),
          preparedClassId: classId(ctx),
          preparedYear: schoolYear(ctx),
          preparedAt: Date.now(),
          expiresAt: Date.now() + 5*60*1000
        };
        const targetLabels = targets.map(r => entityLabel(r)).filter(Boolean).join(', ') || `${targets.length} enregistrement(s)`;
        const label = tableLabelFr(tb);
        const valSummary = Object.entries(values || {})
          .filter(([k, v]) => !isTechnicalValue(v) && typeof v !== 'object')
          .map(([k, v]) => `${k} : ${v}`).join(', ');
        const preview = op === 'insert'
          ? `Ajout de ${valueList.length} enregistrement(s) — ${label}${valSummary ? ` (${valSummary})` : ''}.`
          : op === 'update'
            ? `Modification de ${targets.length} enregistrement(s) — ${label} : ${targetLabels}${valSummary ? ` → ${valSummary}` : ''}.`
            : `Suppression de ${targets.length} enregistrement(s) — ${label} : ${targetLabels}.`;
        await recordAudit(ctx, { table: tb, operation: 'prepare_' + op, targetIds: pending.targetIds, before: null, after: pending.values, status: 'prepared', metadata: { operation: op } });
        return { ok:false, requiresConfirmation:true, pending, message: preview + ' → [ Valider ] | [ Annuler ]' };
      }
    }
  ,
    {
      name: 'aide_profil',
      description: 'Afficher l aide, les modules et les exemples adaptes au profil connecte.',
      params: {},
      run: async () => {
        return { ok:true, message: getRoleHelp(role(ctx)) };
      }
    },
    {
      name: 'gerer_acces_assistant',
      description: 'Activer ou masquer l Assistant IA pour un utilisateur ou une ecole (super_admin uniquement, validation requise).',
      params: { targetType: 'string', cible: 'string', enabled: 'boolean?', id: 'string?' },
      run: async ({ targetType, cible, enabled, id }) => {
        if (normalizeRole(role(ctx)) !== 'super_admin') {
          return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : reserve au super administrateur.' };
        }
        const type = targetType === 'school' ? 'school' : 'profile';
        const table = type === 'school' ? 'schools' : 'profiles';
        const rows = await queryTable(ctx, table, {});
        if (!rows.length) {
          return { ok:false, status:'failed', errorType:'validation', message: `Aucune cible enregistree pour ${type === 'school' ? 'les ecoles' : 'les utilisateurs'}.` };
        }
        const labelOf = (r) => type === 'school'
          ? (schoolName(r) || '')
          : (r.full_name || [r.nom, r.prenom].filter(Boolean).join(' ') || r.identifiant || r.matricule || '');
        // Clic direct par ID : aucun parsing du libelle.
        if (id != null && String(id) !== '') {
          const direct = rows.find(r => String(r.id) === String(id));
          if (!direct) return { ok:false, status:'failed', errorType:'validation', message:'Cible introuvable.' };
          const name = labelOf(direct);
          const want = enabled === undefined ? true : !!enabled;
          const pending = {
            type: 'assistant_access', targetType: type, table, id: direct.id, name, enabled: want,
            before: { assistant_enabled: direct.assistant_enabled },
            preparedRole: role(ctx), preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000
          };
          const actionLabel = want ? "Activer l'Assistant IA" : "Masquer l'Assistant IA";
          return { ok:false, requiresConfirmation:true, pending, message: `Cible : ${name} — Action : ${actionLabel} → [ Valider ] | [ Annuler ]` };
        }
        const q = normalizeText(cible);
        // Aucun nom fourni : selection interactive cliquable (cartes).
        const generique = !q || /^(un|une|des|l|le|la|les)\s*(utilisateur|utilisateurs|compte|comptes|profil|profils|agent|agents|enseignant|enseignants|ecole|ecoles)\b/.test(q) || /^(utilisateur|utilisateurs|compte|comptes|profil|profils|agent|agents|enseignant|enseignants|ecole|ecoles)$/.test(q) || /quelqu un|n importe/.test(q);
        if (generique) {
          const want = enabled === undefined ? true : !!enabled;
          const verb = want ? 'active' : 'desactive';
          const cards = rows.slice(0, 40).map(r => {
            const name = type === 'school' ? (schoolName(r) || 'École') : profileDisplayName(r);
            const rl = type === 'school' ? 'École' : roleLabelFr(r.role);
            const on = r.assistant_enabled === true || r.assistant_enabled === 'true';
            const sub = type === 'school'
              ? ((r.directeur_nom || r.director_name) ? `Directeur : ${r.directeur_nom || r.director_name}` : 'École de la CEB')
              : [rl, r.ecole_nom || ''].filter(Boolean).join(' — ');
            const prompt = type === 'school' ? `${verb} l'assistant pour l'école ${name}` : `${verb} l'assistant pour ${name}`;
            return {
              type: type === 'school' ? 'school' : 'profile',
              tool: 'gerer_acces_assistant', id: r.id, label: name,
              'data-tool': 'gerer_acces_assistant', 'data-id': r.id, 'data-label': name,
              targetType: type, enabled: want,
              args: { targetType: type, cible: name, id: r.id, enabled: want },
              title: name, subtitle: sub, badge: on ? 'Assistant activé' : 'Assistant masqué', tone: on ? 'green' : 'gray', prompt
            };
          });
          const label = type === 'school' ? 'une école' : 'un utilisateur';
          return { ok:true, message: `Choisissez ${label} pour ${want ? 'activer' : 'masquer'} l'Assistant IA :`, cards: cards.length ? cards : undefined };
        }
        const scored = rows.map(r => {
          const lab = labelOf(r);
          let score = q ? matchScore(q, lab) : 0;
          const ln = normalizeText(lab);
          if (q && ln === q) score = 100;
          else if (q && ln.includes(q)) score = Math.max(score, 85);
          else if (q && q.includes(ln) && ln.length >= 3) score = Math.max(score, 80);
          return { r, score, lab };
        }).filter(x => x.score >= 30).sort((a, b) => b.score - a.score);
        if (!scored.length) {
          return { ok:false, status:'failed', errorType:'validation', message: `Cible introuvable : ${cible || '?'}.` };
        }
        const top = scored.filter(x => x.score === scored[0].score);
        if (top.length > 1) {
          return { ok:false, requiresClarification:true, candidates: top.map(x => x.r), field:'cible', message: `Plusieurs cibles correspondent : ${top.map(x => x.lab).join(', ')}. Precise laquelle.` };
        }
        const target = scored[0].r;
        const name = scored[0].lab || 'Cible';
        const want = enabled === undefined ? true : !!enabled;
        const pending = {
          type: 'assistant_access',
          targetType: type,
          table,
          id: target.id,
          name,
          enabled: want,
          before: { assistant_enabled: target.assistant_enabled },
          preparedRole: role(ctx),
          preparedYear: schoolYear(ctx),
          expiresAt: Date.now() + 5*60*1000
        };
        const actionLabel = want ? "Activer l'Assistant IA" : "Masquer l'Assistant IA";
        return { ok:false, requiresConfirmation:true, pending, message: `Cible : ${name} — Action : ${actionLabel} → [ Valider ] | [ Annuler ]` };
      }
    },
    {
      name: 'analyser_avancement_ecoles',
      description: 'Suivre la saisie des notes par ecole : ecoles sans aucune note, en cours de saisie, les plus actives.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const t = Number(trimestre) || (ctx.state.assistantMemory?.lastTerm || 1);
        const schools = await queryTable(ctx, 'schools', {});
        if (!schools.length) return { ok:true, message:'Aucune ecole enregistree.' };
        const classes = await queryTable(ctx, 'classes', {});
        const stats = [];
        for (const sch of schools) {
          const schClasses = classes.filter(c => {
            const cs = c.school_id != null ? c.school_id : (c.ecole_id != null ? c.ecole_id : c.school);
            return cs != null && String(cs) === String(sch.id);
          });
          let notes = 0;
          let classesSansNotes = 0;
          for (const c of schClasses) {
            const best = await countMax(ctx, 'notes', [
              { class_id: c.id, trimestre: t }, { classe_id: c.id, trimestre: t },
              { class_id: c.id }, { classe_id: c.id }
            ]);
            if (best === 0) classesSansNotes += 1;
            notes += best;
          }
          if (notes === 0) {
            notes = await countMax(ctx, 'notes', [
              { school_id: sch.id, trimestre: t }, { ecole_id: sch.id, trimestre: t },
              { school_id: sch.id }, { ecole_id: sch.id }
            ]);
          }
          stats.push({ id: sch.id, name: schoolName(sch) || 'École', classes: schClasses.length, classesSansNotes, notes });
        }
        const maxNotes = Math.max(...stats.map(s => s.notes));
        stats.forEach(s => {
          if (s.notes === 0) { s.status = 'aucune'; s.statusLabel = 'Aucune note'; }
          else if (maxNotes > 0 && (s.notes < maxNotes * 0.5 || s.classesSansNotes > 0)) { s.status = 'en_cours'; s.statusLabel = 'En cours de saisie'; }
          else { s.status = 'active'; s.statusLabel = 'École active'; }
        });
        const sorted = stats.slice().sort((a, b) => b.notes - a.notes || a.name.localeCompare(b.name));
        const sans = sorted.filter(s => s.status === 'aucune');
        const encours = sorted.filter(s => s.status === 'en_cours');
        const actives = sorted.filter(s => s.status === 'active');
        let msg = `Avancement des notes T${t} : ${sorted.length} école(s).`;
        msg += sans.length ? ` Sans aucune note : ${sans.map(s => s.name).join(', ')}.` : ' Aucune école sans note.';
        if (encours.length) msg += ` En cours de saisie : ${encours.map(s => s.name).join(', ')}.`;
        if (actives.length) msg += ` Les plus actives : ${actives.map(s => `${s.name} (${s.notes} note(s))`).join(', ')}.`;
        const cards = sorted.map(s => ({
          type: 'school-progress',
          title: s.name,
          subtitle: `${s.classes} classe(s) — ${s.notes} note(s)${s.classesSansNotes ? ` — ${s.classesSansNotes} classe(s) sans note` : ''}`,
          badge: s.statusLabel,
          tone: s.status === 'aucune' ? 'red' : (s.status === 'en_cours' ? 'amber' : 'green')
        }));
        return { ok:true, message: msg, cards, data: { trimestre: t, ecoles: sorted, sansNotes: sans, enCours: encours, actives } };
      }
    },
    {
      name: 'utilisateurs_par_ecole',
      description: 'Repartition du nombre ou des noms des utilisateurs par ecole (selection interactive par cartes cliquables).',
      params: { liste: 'boolean?' },
      run: async ({ liste }) => {
        if (normalizeRole(role(ctx)) !== 'super_admin') {
          return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : seul le super administrateur peut consulter les comptes.' };
        }
        const schools = await queryTable(ctx, 'schools', {});
        const profiles = await queryTable(ctx, 'profiles', {});
        if (!schools.length) return { ok:true, message:'Aucune ecole enregistree.' };
        const totalExact = await countTable(ctx, 'profiles', {});
        const rows = [];
        for (const sch of schools) {
          const name = schoolName(sch) || 'École';
          const normName = normalizeText(name);
          const local = profiles.filter(p => {
            const ps = p.school_id != null ? p.school_id : p.ecole_id;
            if (ps != null && String(ps) === String(sch.id)) return true;
            if (ps == null && p.ecole_nom && normName && normalizeText(p.ecole_nom).includes(normName)) return true;
            return false;
          });
          const exact = await countMax(ctx, 'profiles', [{ school_id: sch.id }, { ecole_id: sch.id }]);
          rows.push({ id: sch.id, name, count: Math.max(local.length, exact) });
        }
        rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
        const totalUsers = totalExact != null ? totalExact : profiles.length;
        let msg = `Utilisateurs par école : ${rows.length} école(s), ${totalUsers} utilisateur(s).`;
        msg += liste ? ' Choisissez une école pour afficher les noms :' : ' Choisissez une école pour afficher ses utilisateurs :';
        const cards = rows.map(r => ({
          type: 'school-users',
          tool: 'compter_donnees', id: r.id, label: r.name,
          'data-tool': 'compter_donnees', 'data-id': r.id, 'data-label': r.name,
          args: { entity: 'profiles', liste: true, ecole: r.name, schoolId: r.id, count: 'exact' },
          title: r.name,
          subtitle: `${r.count} utilisateur(s)`,
          badge: 'Voir',
          tone: r.count > 0 ? 'blue' : 'gray',
          prompt: `donne les utilisateurs de l'école ${r.name}`
        }));
        return { ok:true, message: msg, cards };
      }
    },
    {
      name: 'gerer_acces_compte',
      description: 'Lister les comptes en attente (est_actif = false) ou verifier et activer l acces d un utilisateur (super_admin uniquement).',
      params: { cible: 'string?', action: 'string?', id: 'string?' },
      run: async ({ cible, action, id }) => {
        if (normalizeRole(role(ctx)) !== 'super_admin') {
          return { ok:false, status:'failed', errorType:'permission', message:'Acces refuse : reserve au super administrateur.' };
        }
        const profiles = await queryTable(ctx, 'profiles', {});
        // Clic direct par ID : aucun parsing du libelle.
        if (id != null && String(id) !== '') {
          const direct = profiles.find(r => String(r.id) === String(id));
          if (!direct) return { ok:false, status:'failed', errorType:'validation', message:'Utilisateur introuvable.' };
          const name = profileDisplayName(direct);
          if (isAccountActive(direct)) return { ok:true, message: `${name} a déjà accès (compte actif).` };
          const pending = {
            type: 'account_access', table: 'profiles', id: direct.id, name,
            before: { est_actif: direct.est_actif },
            preparedRole: role(ctx), preparedYear: schoolYear(ctx), expiresAt: Date.now() + 5*60*1000
          };
          return { ok:false, requiresConfirmation:true, pending, message: `Activer le compte de ${name} → [ Valider ] | [ Annuler ]` };
        }
        const normCible = normalizeText(cible);
        const act = (action === 'list' || action === 'list_pending') ? 'list' : 'activate';
        const generiqueCible = !normCible || /^(un|une|les|le|la)\s*(compte|comptes|utilisateur|utilisateurs|profil|profils)$/.test(normCible) || /^(compte|comptes|utilisateur|utilisateurs|profil|profils)$/.test(normCible);
        if (act === 'list' || generiqueCible) {
          const pending = profiles.filter(isAccountPending);
          if (!pending.length) return { ok:true, message:'Aucun compte en attente : tous les utilisateurs ont acces.' };
          const cards = pending.slice(0, 40).map(r => {
            const name = profileDisplayName(r);
            return {
              type: 'profile',
              tool: 'gerer_acces_compte', id: r.id, label: name,
              'data-tool': 'gerer_acces_compte', 'data-id': r.id, 'data-label': name,
              args: { action: 'activate', cible: name, id: r.id },
              title: name,
              subtitle: [roleLabelFr(r.role), r.ecole_nom || ''].filter(Boolean).join(' — '),
              badge: 'En attente',
              tone: 'amber',
              prompt: `donne l'accès à ${name}`
            };
          });
          return { ok:true, message: `Comptes en attente d'accès (est_actif = false) : ${pending.length}. Cliquez sur un compte pour accorder l'accès : ${pending.slice(0, 10).map(profileDisplayName).join(', ')}.`, cards };
        }
        const scored = profiles.map(r => {
          const lab = profileDisplayName(r);
          const ln = normalizeText(lab);
          let score = matchScore(normCible, lab);
          if (ln === normCible) score = 100;
          else if (ln.includes(normCible)) score = Math.max(score, 85);
          else if (normCible.includes(ln) && ln.length >= 3) score = Math.max(score, 80);
          if (r.identifiant && normalizeText(r.identifiant) === normCible) score = Math.max(score, 95);
          if (r.matricule && normalizeText(r.matricule) === normCible) score = Math.max(score, 95);
          return { r, score, lab };
        }).filter(x => x.score >= 30).sort((a, b) => b.score - a.score);
        if (!scored.length) return { ok:false, status:'failed', errorType:'validation', message:`Utilisateur introuvable : ${cible || '?'}.` };
        const top = scored.filter(x => x.score === scored[0].score);
        if (top.length > 1) {
          return { ok:false, requiresClarification:true, candidates: top.map(x => x.r), field:'cible', message:`Plusieurs utilisateurs correspondent : ${top.map(x => x.lab).join(', ')}. Precise lequel.` };
        }
        const target = scored[0].r;
        const name = scored[0].lab;
        if (isAccountActive(target)) {
          return { ok:true, message: `${name} a déjà accès (compte actif : est_actif = true).` };
        }
        const pending = {
          type: 'account_access',
          table: 'profiles',
          id: target.id,
          name,
          before: { est_actif: target.est_actif },
          preparedRole: role(ctx),
          preparedYear: schoolYear(ctx),
          expiresAt: Date.now() + 5*60*1000
        };
        return { ok:false, requiresConfirmation:true, pending, message: `Activer le compte de ${name} → [ Valider ] | [ Annuler ]` };
      }
    },
    {
      name: 'pointer_absences_groupees',
      description: 'Pointer plusieurs eleves absents en une seule validation (matin/soir/journee).',
      params: { cibles: 'array?', eleves: 'array?', demi: 'string?' },
      run: async ({ cibles, eleves, demi }) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const list = (Array.isArray(cibles) ? cibles : (Array.isArray(eleves) ? eleves : [])).map(v => String(v || '').trim()).filter(Boolean);
        if (!list.length) return { ok:false, status:'failed', errorType:'validation', message:'Aucun eleve precise pour le pointage groupe.' };
        const students = await fetchStudents(ctx);
        const resolved = [];
        const missing = [];
        for (const raw of list) {
          const res = findStudentResolution(students, raw);
          if (res.ambiguous) { missing.push(`${raw} (plusieurs eleves)`); continue; }
          if (!res.student) { missing.push(raw); continue; }
          if (!resolved.some(s => String(s.id) === String(res.student.id))) resolved.push(res.student);
        }
        if (missing.length) return { ok:false, status:'failed', errorType:'validation', message:`Eleves introuvables ou ambigus : ${missing.join(', ')}.` };
        const names = resolved.map(s => s.full_name || ((s.nom || '') + ' ' + (s.prenom || '')).trim());
        const d = demi || 'matin';
        const pending = {
          type: 'pointer_absences_groupees',
          demi: d,
          eleves: resolved.map((s, i) => ({ id: s.id, name: names[i] })),
          preparedRole: role(ctx),
          preparedClassId: classId(ctx),
          preparedYear: schoolYear(ctx),
          expiresAt: Date.now() + 5*60*1000
        };
        return { ok:false, requiresConfirmation:true, pending, message: `Confirmer le pointage de ${resolved.length} élève(s) absent(s) (${d}) : ${names.join(', ')} → [ Valider ] | [ Annuler ]` };
      }
    },
    {
      name: 'saisir_notes_groupees',
      description: 'Saisir plusieurs notes groupees (plusieurs eleves ou plusieurs matieres) avec apercu avant/apres et validation.',
      params: { eleve: 'string?', eleves: 'array?', matiere: 'string?', note: 'number?', notes: 'array?', items: 'array?', trimestre: 'number?' },
      run: async (args) => {
        if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        if (!students.length) return { ok:false, status:'failed', errorType:'validation', message:'Aucun eleve dans la classe.' };
        const subjects = await fetchSubjects(ctx);
        const term = args.trimestre ? Number(args.trimestre) : (ctx.state.assistantMemory?.lastTerm || 1);
        const tasks = [];
        if (Array.isArray(args.items) && args.items.length) {
          args.items.forEach(it => tasks.push({ eleve: it.eleve || it.student || args.eleve, matiere: it.matiere || it.subject, note: Number(it.note ?? it.valeur ?? it.score) }));
        } else if (Array.isArray(args.eleves) && args.eleves.length) {
          args.eleves.forEach(el => tasks.push({ eleve: el, matiere: args.matiere, note: Number(args.note) }));
        } else if (args.eleve && Array.isArray(args.notes) && args.notes.length) {
          normalizeNoteItems(args).forEach(it => tasks.push({ eleve: args.eleve, matiere: it.matiere || it.subject, note: Number(it.note ?? it.valeur ?? it.score) }));
        } else if (args.eleve && args.matiere && args.note != null) {
          tasks.push({ eleve: args.eleve, matiere: args.matiere, note: Number(args.note) });
        }
        if (!tasks.length) return { ok:false, status:'failed', errorType:'validation', message:'Aucune note a enregistrer.' };
        const resolvedItems = [];
        for (const tk of tasks) {
          if (!tk.matiere) return { ok:false, status:'failed', errorType:'validation', message:'Matiere manquante dans la saisie groupee.' };
          if (isNaN(tk.note)) return { ok:false, status:'failed', errorType:'validation', message:'Note invalide dans la saisie groupee.' };
          const sres = findStudentResolution(students, tk.eleve || '');
          if (sres.ambiguous) {
            return { ok:false, requiresClarification:true, candidates: sres.candidates, field:'eleve', message:`Plusieurs eleves correspondent a ${tk.eleve} : ${sres.candidates.map(s=>s.full_name||(s.nom+' '+s.prenom)).join(', ')}. Precise.` };
          }
          if (!sres.student) return { ok:false, status:'failed', errorType:'validation', message:`Eleve introuvable : ${tk.eleve}.` };
          const subres = subjectResolution(subjects, tk.matiere);
          if (subres.ambiguous) {
            return { ok:false, requiresClarification:true, candidates: subres.candidates, field:'matiere', message:`Plusieurs matieres correspondent a ${tk.matiere} : ${subres.candidates.map(s=>s.nom||s.name).join(', ')}. Precise.` };
          }
          if (!subres.subject) return { ok:false, status:'failed', errorType:'validation', message:`Matiere introuvable : ${tk.matiere}.` };
          const s = sres.student;
          const sub = subres.subject;
          const existingRows = await findExistingNoteRows(ctx, s.id, sub.id, term);
          const existing = existingNoteValue(existingRows);
          resolvedItems.push({
            studentId: s.id,
            studentName: s.full_name || ((s.nom || '') + ' ' + (s.prenom || '')).trim(),
            subjectId: sub.id,
            subjectName: sub.nom || sub.name,
            note: tk.note,
            currentNote: existing ? existing.value : null,
            isOverwrite: !!existing,
            bareme: sub.bareme || 10
          });
        }
        const seen = new Set();
        const finalItems = [];
        resolvedItems.forEach(it => {
          const k = String(it.studentId) + '|' + String(it.subjectId);
          if (seen.has(k)) {
            const idx = finalItems.findIndex(x => String(x.studentId) === String(it.studentId) && String(x.subjectId) === String(it.subjectId));
            if (idx >= 0) finalItems[idx] = it;
          } else { seen.add(k); finalItems.push(it); }
        });
        const previewLines = finalItems.map(it => `${it.studentName} — ${it.subjectName} : ${it.isOverwrite ? `${it.currentNote} → ${it.note}` : it.note + '/' + it.bareme}`);
        const overwrites = finalItems.filter(it => it.isOverwrite);
        let msg = `Aperçu des notes groupées (T${term}) : ${previewLines.join(' ; ')}.`;
        msg += overwrites.length
          ? ` Attention : ${overwrites.length} note(s) existante(s) seront remplacées après validation.`
          : ' Aucune note existante ne sera écrasée.';
        msg += ' → [ Valider ] | [ Annuler ]';
        const pending = {
          type: 'saisir_notes_groupees',
          term,
          items: finalItems,
          preparedRole: role(ctx),
          preparedClassId: classId(ctx),
          preparedYear: schoolYear(ctx),
          expiresAt: Date.now() + 5*60*1000
        };
        return { ok:false, requiresConfirmation:true, pending, message: msg };
      }
    },
    {
      name: 'signaler_fonctionnalite_absente',
      description: 'Signale qu une fonctionnalite n est pas encore accessible a l agent.',
      params: { texte: 'string?' },
      run: async ({ texte }) => {
        const msg = missingFeatureMessage(texte || '') || 'Cette fonctionnalite n est pas encore accessible a l agent. Amelioration proposee.';
        return { ok: false, status: 'not_available', errorType: 'not_implemented', message: msg };
      }
    }
  ];

  // confirm helpers
  async function confirmDeleteStudent(id, name) {
    if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Suppression impossible (droits/verrou).' };
    // Archivage a la place de la suppression definitive.
    const archived = await archiveStudent(ctx, id);
    if (!archived.ok) return { ok:false, status:'failed', errorType:'database', message: archived.message };
    const stillThere = await verifyExists(ctx, 'students', { id });
    if (!stillThere) return { ok:false, status:'uncertain', errorType:'verification', message:`Archivage incertain : eleve ${name} introuvable.` };
    const row = await ctx.supabase.from('students').select('*').eq('id', id).maybeSingle();
    const data = (row && row.data) ? (Array.isArray(row.data) ? row.data[0] : row.data) : (Array.isArray(row) ? row[0] : row);
    if (!data || data.status !== 'A') return { ok:false, status:'uncertain', errorType:'verification', message:`Archivage non verifie : statut attendu A.` };
    if (render) render();
    return { ok:true, status:'verified', message:`Eleve ${name} archive (statut A). Restauration possible.` };
  }

  async function confirmDeleteSubject(pc) {
    if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Suppression impossible (droits/verrou).' };
    const { error } = await ctx.supabase.from('matieres').delete().eq('id', pc.subjectId);
    if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur suppression matiere : ' + error.message };
    const stillThere = await verifyExists(ctx, 'matieres', { id: pc.subjectId });
    if (stillThere) return { ok:false, status:'uncertain', errorType:'verification', message:`Suppression incertaine : matiere ${pc.subjectName} toujours presente.` };
    if (render) render();
    return { ok:true, status:'verified', message:`Matiere ${pc.subjectName} supprimee.` };
  }

  async function confirmOverwriteNote(pc) {
    if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
    for (const studentCol of ['eleve_id', 'student_id']) {
      for (const subjectCol of ['matiere_id', 'subject_id']) {
        for (const termCol of ['trimestre', 'trimester', 'term']) {
          try { await ctx.supabase.from('notes').delete().eq(studentCol, pc.studentId).eq(subjectCol, pc.subjectId).eq(termCol, pc.term); } catch (_) {}
        }
      }
    }
    const cid = classId(ctx);
    const payload = { eleve_id: pc.studentId, student_id: pc.studentId, matiere_id: pc.subjectId, subject_id: pc.subjectId, trimestre: pc.term, term: pc.term, note: Number(pc.note), valeur: Number(pc.note), classe_id: cid, class_id: cid };
    const { data, error } = await ctx.supabase.from('notes').insert(payload).select().single();
    if (error) return { ok:false, status:'failed', errorType:'database', message:'Erreur saisie note : ' + error.message };
    const verified = data && data.id ? await verifyExists(ctx, 'notes', { id: data.id }) : await verifyExists(ctx, 'notes', { eleve_id: pc.studentId, matiere_id: pc.subjectId, trimestre: pc.term });
    if (!verified) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : note non verifiee.` };
    if (render) render();
    return { ok:true, status:'verified', message:`Note ${pc.note} enregistree pour ${pc.studentName} en ${pc.subjectName}, T${pc.term}.` };
  }

  async function confirmOverwriteNotes(pc) {
    if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
    const items = pc.items || [];
    const messages = [];
    for (const it of items) {
      for (const studentCol of ['eleve_id', 'student_id']) {
        for (const subjectCol of ['matiere_id', 'subject_id']) {
          for (const termCol of ['trimestre', 'trimester', 'term']) {
            try { await ctx.supabase.from('notes').delete().eq(studentCol, it.studentId).eq(subjectCol, it.subjectId).eq(termCol, it.term); } catch (_) {}
          }
        }
      }
      const cid = classId(ctx);
      const payload = { eleve_id: it.studentId, student_id: it.studentId, matiere_id: it.subjectId, subject_id: it.subjectId, trimestre: it.term, term: it.term, note: Number(it.note), valeur: Number(it.note), classe_id: cid, class_id: cid };
      const { data: insData, error } = await ctx.supabase.from('notes').insert(payload).select().single();
      if (error) messages.push(`erreur ${it.subjectName}: ${error.message}`);
      else {
        const verified = insData && insData.id ? await verifyExists(ctx, 'notes', { id: insData.id }) : await verifyExists(ctx, 'notes', { eleve_id: it.studentId, matiere_id: it.subjectId, trimestre: it.term });
        if (!verified) messages.push(`non verifie ${it.subjectName}`);
        else messages.push(`${it.subjectName} ${it.note}`);
      }
    }
    const hasUnverified = messages.some(m => /^non verifie/.test(m));
    const hasError = messages.some(m => /^erreur/.test(m));
    if (render) render();
    if (hasUnverified || hasError) return { ok:false, status:'uncertain', errorType:'verification', message:`Ecriture incertaine : ${messages.join(', ')}.` };
    return { ok:true, status:'verified', message:`Notes enregistrees pour ${pc.studentName} : ${messages.join(', ')}.` };
  }

  async function confirmClickElement(pc) {
    try { if (pc.element && typeof pc.element.click === 'function') pc.element.click(); } catch (_) {}
    return { ok:true, message:`${pc.text} ouvert.` };
  }

  async function confirmDecisionFinAnnee(pc) {
    if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
    const cid = pc.classId || classId(ctx);
    if (!cid) return { ok:false, status:'failed', errorType:'validation', message:'Classe non determinee.' };
    const year = pc.schoolYear || schoolYear(ctx);
    const decisions = readCouncilDecisions(cid, year);
    decisions[pc.studentId] = pc.decision;
    const saved = writeCouncilDecisions(cid, year, decisions);
    if (!saved) return { ok:false, status:'uncertain', errorType:'verification', message:'Ecriture incertaine : decision non enregistree.' };
    const check = readCouncilDecisions(cid, year);
    if (check[pc.studentId] !== pc.decision) return { ok:false, status:'uncertain', errorType:'verification', message:'Ecriture incertaine : decision non verifiee.' };
    await recordAudit(ctx, { table:'fin_annee_decisions', operation:'update', targetIds:[pc.studentId], before:null, after:{ eleve: pc.studentName, decision: pc.decision }, status:'verified' });
    if (render) render();
    return { ok:true, status:'verified', message:`Decision ${pc.decision} enregistree pour ${pc.studentName}.` };
  }

  async function confirmDecisionFinAnneeList(pc, ctx) {
    if (!canWrite(ctx)) return { ok:false, status:'failed', errorType:'permission', message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
    const cid = pc.classId || classId(ctx);
    if (!cid) return { ok:false, status:'failed', errorType:'validation', message:'Classe non determinee.' };
    const year = pc.schoolYear || schoolYear(ctx);
    const decisions = readCouncilDecisions(cid, year);
    const checked = (pc.students || []).filter(s => s.checked);
    for (const s of checked) {
      decisions[s.id] = pc.decision;
    }
    const saved = writeCouncilDecisions(cid, year, decisions);
    if (!saved) return { ok:false, status:'uncertain', errorType:'verification', message:'Ecriture incertaine : decision non enregistree.' };
    const check = readCouncilDecisions(cid, year);
    for (const s of checked) {
      if (check[s.id] !== pc.decision) return { ok:false, status:'uncertain', errorType:'verification', message:'Ecriture incertaine : decision non verifiee.' };
    }
    await recordAudit(ctx, { table:'fin_annee_decisions', operation:'update', targetIds: checked.map(s => s.id), before:null, after:{ decision: pc.decision, count: checked.length }, status:'verified' });
    if (render) render();
    return { ok:true, status:'verified', message:`Decision ${pc.decision} enregistree pour ${checked.length} eleve(s).` };
  }

  return { tools, ctx, confirmDeleteStudent, confirmDeleteSubject, confirmOverwriteNote, confirmOverwriteNotes, confirmClickElement, confirmDecisionFinAnnee, confirmDecisionFinAnneeList, confirmGenericWrite, confirmUniversalWrite, confirmAssistantAccess, confirmAccountAccess, confirmPointerAbsencesGroupees, confirmSaisirNotesGroupees, verifyExists, scanCurrentInterface, openOrClickUiElement };
}
