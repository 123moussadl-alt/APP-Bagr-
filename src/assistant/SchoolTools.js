/**
 * Outils métier de l'Assistant CEB Bagré.
 */

import { normalizeText } from './text.js';
import { sortStudents } from '../utils/students.js';
import { loadClassNotes } from '../utils/notes.js';
import { normalizeTerm, normalizeNotes, pickValue } from '../utils/format.js';
import { isSchoolYearLocked } from '../utils/school-year.js';

function profile(ctx) { return ctx.state.profile || {}; }
function schoolId(ctx) { const p = profile(ctx); return p.school_id || p.ecole_id || null; }
function classId(ctx) { const p = profile(ctx); return p.class_id || p.classe_id || null; }
function schoolYear(ctx) { return ctx.state.activeSchoolYear || '2026-2027'; }

function role(ctx) { return profile(ctx).role || ''; }
const WRITE_ROLES = new Set(['titulaire','directeur','encadreur','chef_ceb','chef_personnel','statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle']);
const ADMIN_ROLES = new Set(['chef_ceb','super_admin','chef_personnel']);

function canWrite(ctx) {
  if (!WRITE_ROLES.has(role(ctx))) return false;
  if (isSchoolYearLocked(schoolYear(ctx))) return false;
  return true;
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
  return (r2.data || []).slice();
}

function findStudent(students, query) {
  const q = normalizeText(query);
  if (!q) return null;
  const ordinals = { 'premier':1,'premiere':1,'1er':1,'1ere':1,'deuxieme':2,'2eme':2,'troisieme':3,'3eme':3,'quatrieme':4,'4eme':4,'cinquieme':5,'5eme':5 };
  let rank = null;
  for (const k in ordinals) if (q.includes(k)) { rank = ordinals[k]; break; }
  const numMatch = q.match(/(\d+)/);
  if (rank == null && numMatch) rank = parseInt(numMatch[1], 10);
  if (rank != null && rank >= 1 && rank <= students.length) {
    const sorted = sortStudents(students.slice());
    return sorted[rank - 1];
  }
  const scored = students.map(s => {
    const name = normalizeText((s.full_name || s.nom + ' ' + s.prenom));
    let score = 0;
    q.split(/\s+/).forEach(tok => { if (name.includes(tok)) score += 1; });
    return { s, score };
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score);
  return scored.length ? scored[0].s : null;
}

function subjectByName(subjects, name) {
  const q = normalizeText(name);
  if (!q) return null;
  const q4 = q.slice(0,4);
  const found = subjects.find(s => {
    const n = normalizeText(s.nom || s.name);
    return n.includes(q) || q.includes(n) || (q4.length>=3 && n.startsWith(q4));
  });
  return found || null;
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

export async function openOrClickUiElement(query, ctx) {
  const q = normalizeText(query);
  const items = scanCurrentInterface();
  if (!items.length) {
    // fallback navigation by keywords
    return { ok:false, message:'Aucun element d interface trouve.' };
  }
  let best = null; let bestScore = -1;
  for (const item of items) {
    const t = normalizeText(item.text);
    if (!t) continue;
    let score = 0;
    if (t === q) score = 100;
    else if (t.includes(q) || q.includes(t)) score = 80 - Math.abs(t.length - q.length);
    else {
      const qtoks = q.split(/\s+/).filter(Boolean);
      const ttoks = t.split(/\s+/).filter(Boolean);
      qtoks.forEach(qt => { if (ttoks.some(tt => tt.includes(qt) || qt.includes(tt))) score += 10; });
    }
    if (score > bestScore) { bestScore = score; best = item; }
  }
  if (!best || bestScore < 5) {
    return { ok:false, message:'Element introuvable dans l interface.' };
  }
  // dangerous action detection
  const danger = /supprim|clotur|fermer definit|delete|effacer/i.test(normalizeText(best.text));
  if (danger) {
    return { ok:false, requiresConfirmation:true, pending: { type:'click_element', element: best.element, text: best.text }, message:`Confirmer le clic sur "${best.text}" ? Reponds oui pour confirmer.` };
  }
  // switch view if element carries data-view
  try {
    const view = best.element?.dataset?.view;
    if (view && ctx && ctx.state) {
      ctx.state.view = view;
      if (ctx.render) ctx.render();
    }
  } catch (_) {}
  try { best.element.click(); } catch (_) {}
  return { ok:true, message:`${best.text} ouvert.` };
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

export async function queryTable(ctx, table, filters) {
  let q = ctx.supabase.from(table).select('*');
  const f = filters || {};
  for (const [k, v] of Object.entries(f)) {
    q = q.eq(k, v);
  }
  const { data, error } = await q;
  if (error) return [];
  return (data || []).slice();
}

export async function resolveEntity(ctx, table, query) {
  const rows = await queryTable(ctx, table, {});
  if (!rows.length) return null;
  const q = normalizeText(query);
  // by id
  const byId = rows.find(r => String(r.id) === String(query));
  if (byId && !q) return byId;
  // ordinal
  let idx = null;
  for (const k in ORDINALS) if (q.includes(k)) { idx = ORDINALS[k]; break; }
  const numMatch = q.match(/(\d+)/);
  if (idx == null && numMatch && /numero|num|position|\b\d+\b/.test(q)) idx = parseInt(numMatch[1], 10);
  let sorted = rows.slice();
  if (table === 'students') {
    try { sorted = sortStudents(sorted); } catch (_) {}
  } else {
    sorted.sort((a, b) => String(a.full_name || a.nom || a.name || a.titre || a.label || a.id).localeCompare(String(b.full_name || b.nom || b.name || b.titre || b.label || b.id)));
  }
  if (idx === -1) return sorted[sorted.length - 1];
  if (idx != null && idx >= 1 && idx <= sorted.length) return sorted[idx - 1];
  // name approx
  if (q) {
    const scored = sorted.map(r => {
      const label = normalizeText(r.full_name || (r.nom ? r.nom + ' ' + (r.prenom||'') : '') || r.name || r.titre || r.label || r.id);
      let score = 0;
      q.split(/\s+/).filter(Boolean).forEach(tok => { if (label.includes(tok)) score += 1; });
      if (label.includes(q) || q.includes(label)) score += 5;
      return { r, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
    if (scored.length) return scored[0].r;
  }
  if (byId) return byId;
  return null;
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

export async function computeClassMetrics(ctx, term) {
  const t = term || 1;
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
  const msg = major ? `Major de classe T${t} : ${majorName} avec ${major.avg}/10. ${rows.length} eleves classes.` : `Pas de classement pour le T${t}.`;
  return { message: msg, data: rows };
}

export async function summarizeActiveData(ctx) {
  const tables = ['students','notes','matieres','presences'];
  const parts = [];
  for (const tb of tables) {
    try {
      const rows = await queryTable(ctx, tb, {});
      parts.push(`${tb}: ${rows.length}`);
    } catch (_) {}
  }
  const p = ctx.state.profile || {};
  return `Contexte ${p.role||'?'} - ${p.ecole_nom||'?'} - ${p.classe_tenue||p.class_id||'?'} | ` + parts.join(', ') + '.';
}

export async function confirmGenericWrite(pc, ctx) {
  const __role = (ctx.state.profile || {}).role || '';
  if (!WRITE_ROLES.has(__role)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  if (isSchoolYearLocked(ctx.state.activeSchoolYear)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
  const { operation, table, target, values, filters } = pc;
  const op = String(operation || 'insert').toLowerCase();
  const tb = table || 'students';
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
      await ctx.supabase.from(tb).insert(values || {});
    }
  } catch (e) {
    return { ok:false, message:'Erreur ecriture : ' + (e && e.message ? e.message : e) };
  }
  if (ctx.render) ctx.render();
  return { ok:true, message:`${op} ${tb} effectue.` };
}

export function createSchoolTools({ state, supabase, render }) {
  const ctx = { state, supabase, render };

  const tools = [
    {
      name: 'naviguer',
      description: 'Changer de vue/onglet de l application.',
      params: { view: 'string' },
      run: async ({ view }) => {
        const allowed = ['titulaire','directeur','encadreur','chef-ceb','chef-personnel','statisticien','responsable-examens','admin-principal','dashboard','agent-bureau-ceb'];
        const v = String(view || '').toLowerCase();
        const map = { 'registre':'titulaire', 'cahier':'titulaire', 'notes':'titulaire', 'bulletins':'titulaire', 'bilan':'titulaire', 'fin':'titulaire', 'examens':'titulaire', 'effectifs':'directeur', 'agents':'chef-personnel', 'mutuelle':'chef-ceb', 'admin':'admin-principal', 'statistiques':'statisticien', 'fiche synthese':'titulaire', 'synthese':'titulaire', 'proposition':'titulaire' };
        const target = allowed.includes(v) ? v : (map[v] || null);
        if (!target) return { ok:false, message:'Vue inconnue.' };
        state.view = target;
        if (render) render();
        return { ok:true, message:`Navigation vers ${target}.` };
      }
    },
    {
      name: 'scanner_interface',
      description: 'Scanner l interface active et lister onglets/boutons/champs/tableaux.',
      params: {},
      run: async () => {
        const items = scanCurrentInterface();
        const texts = items.map(x => x.text).filter(Boolean).slice(0, 40);
        return { ok:true, message: `Interface : ${items.length} elements (${texts.join(', ')}).`, data: items };
      }
    },
    {
      name: 'cliquer_element_ui',
      description: 'Cliquer/ouvrir un element de l interface par son texte.',
      params: { query: 'string' },
      run: async ({ query }) => openOrClickUiElement(query, ctx)
    },
    {
      name: 'compter_eleves',
      description: 'Compter les eleves de la classe (total, garcons, filles, EDI, handicap).',
      params: { filtre: 'string?' },
      run: async ({ filtre }) => {
        const students = await fetchStudents(ctx);
        const active = students.filter(s => s.status !== 'A');
        const boys = active.filter(s => s.gender === 'M').length;
        const girls = active.filter(s => s.gender === 'F').length;
        const edi = active.filter(s => s.edi).length;
        const hand = active.filter(s => s.handicap).length;
        const total = active.length;
        let msg = `Classe : ${total} eleves (${boys} garcons, ${girls} filles)`;
        if (edi) msg += `, ${edi} EDI`;
        if (hand) msg += `, ${hand} en situation de handicap`;
        if (filtre) msg += ` (filtre: ${filtre})`;
        return { ok:true, message: msg + '.', data: { total, boys, girls, edi, hand } };
      }
    },
    {
      name: 'rechercher_eleve',
      description: 'Trouver un eleve par nom ou par rang (premier, deuxieme...).',
      params: { query: 'string' },
      run: async ({ query }) => {
        const students = await fetchStudents(ctx);
        const sorted = sortStudents(students.slice());
        const s = findStudent(sorted, query);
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
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        if (!cid) return { ok:false, message:'Aucune classe selectionnee.' };
        const payload = { class_id: cid, school_id: sid, full_name: `${nom} ${prenom}`.trim(), nom, prenom, gender: genre === 'F' ? 'F' : 'M', status: status || 'Nouveau' };
        payload.classe_id = cid; payload.ecole_id = sid;
        const { data, error } = await ctx.supabase.from('students').insert(payload).select().single();
        if (error) return { ok:false, message:'Erreur ajout eleve : ' + error.message };
        if (render) render();
        return { ok:true, message:`Eleve ${nom} ${prenom} ajoute.` , data };
      }
    },
    {
      name: 'supprimer_eleve',
      description: 'Supprimer un eleve (confirmation requise).',
      params: { query: 'string' },
      run: async ({ query }) => {
        const students = await fetchStudents(ctx);
        const s = findStudent(students, query);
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
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        if (!cid) return { ok:false, message:'Aucune classe selectionnee.' };
        const subjectName = nom || name;
        if (!subjectName) return { ok:false, message:'Nom de matiere manquant.' };
        const payload = { class_id: cid, classe_id: cid, school_id: sid, ecole_id: sid, nom: subjectName, name: subjectName, bareme: bareme != null ? Number(bareme) : 10, coefficient: (coefficient != null ? Number(coefficient) : (coef != null ? Number(coef) : 1)) };
        const { data, error } = await ctx.supabase.from('matieres').insert(payload).select().single();
        if (error) return { ok:false, message:'Erreur ajout matiere : ' + error.message };
        if (render) render();
        return { ok:true, message:`Matiere ${subjectName} ajoutee.` , data };
      }
    },
    {
      name: 'modifier_matiere',
      description: 'Modifier/renommer une matiere.',
      params: { matiere: 'string?', nom: 'string?', nouveau: 'string?', bareme: 'number?', coefficient: 'number?' },
      run: async (args) => {
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const subjects = await fetchSubjects(ctx);
        const current = args.matiere || args.ancien || args.old || args.subject || args.id;
        let sub = null;
        if (args.id) sub = subjects.find(s => String(s.id) === String(args.id));
        else if (typeof current === 'string') sub = subjectByName(subjects, current);
        if (!sub) return { ok:false, message:'Matiere introuvable.' };
        const newName = args.nouveau || args.nouveauNom || args.newName || args.nom || sub.nom;
        const payload = {};
        if (newName) { payload.nom = newName; payload.name = newName; }
        if (args.bareme != null) payload.bareme = Number(args.bareme);
        if (args.coefficient != null) payload.coefficient = Number(args.coefficient);
        if (args.coef != null) payload.coefficient = Number(args.coef);
        const { error } = await ctx.supabase.from('matieres').update(payload).eq('id', sub.id);
        if (error) return { ok:false, message:'Erreur modification matiere : ' + error.message };
        if (render) render();
        return { ok:true, message:`Matiere ${sub.nom || sub.name} modifiee.` };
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
        const sub = subjectByName(subjects, args.matiere || args.ancien || args.old || args.nom);
        if (!sub) return { ok:false, message:'Matiere introuvable.' };
        const newName = args.nouveau || args.nouveauNom || args.newName || args.nom;
        if (!newName) return { ok:false, message:'Nouveau nom manquant.' };
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const { error } = await ctx.supabase.from('matieres').update({ nom: newName, name: newName }).eq('id', sub.id);
        if (error) return { ok:false, message:'Erreur renommage matiere : ' + error.message };
        if (render) render();
        return { ok:true, message:`Matiere renommee en ${newName}.` };
      }
    },
    {
      name: 'supprimer_matiere',
      description: 'Supprimer une matiere (confirmation requise).',
      params: { matiere: 'string' },
      run: async ({ matiere, nom, name }) => {
        const subjects = await fetchSubjects(ctx);
        const sub = subjectByName(subjects, matiere || nom || name);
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
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const s = findStudent(students, eleve);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const subjects = await fetchSubjects(ctx);
        const sub = subjectByName(subjects, matiere);
        if (!sub) return { ok:false, message:'Matiere introuvable.' };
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
        const { error } = await ctx.supabase.from('notes').insert(payload);
        if (error) return { ok:false, message:'Erreur saisie note : ' + error.message };
        if (render) render();
        return { ok:true, message:`Note ${note} enregistree pour ${studentName} en ${subjectName}, T${term}.`, data: s };
      }
    },
    {
      name: 'saisir_notes_multiples',
      description: 'Dicter plusieurs notes pour un eleve.',
      params: { eleve: 'string', notes: 'array?', trimestre: 'number?' },
      run: async (args) => {
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const s = findStudent(students, args.eleve || args.student || args.nom);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const subjects = await fetchSubjects(ctx);
        const term = args.trimestre ? Number(args.trimestre) : (ctx.state.assistantMemory?.lastTerm || 1);
        const items = normalizeNoteItems(args);
        if (!items.length) return { ok:false, message:'Aucune note a enregistrer.' };
        const studentName = s.full_name || (s.nom + ' ' + s.prenom);
        const inserted = [];
        const pending = [];
        for (const it of items) {
          const sub = subjectByName(subjects, it.matiere || it.subject || it.nom);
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
            const { error } = await ctx.supabase.from('notes').insert(payload);
            if (error) inserted.push(`erreur ${subjectName}: ${error.message}`);
            else inserted.push(`${subjectName} ${noteVal}`);
          }
        }
        if (pending.length) {
          return { ok:false, requiresConfirmation:true, pending: { type:'overwrite_notes', studentId: s.id, studentName, term, items: pending }, message: `Notes existantes pour ${pending.map(p=>p.subjectName).join(', ')}. Voulez-vous remplacer ? Confirmer / Annuler` };
        }
        if (render) render();
        return { ok:true, message:`Notes enregistrees pour ${studentName} : ${inserted.join(', ')}.` };
      }
    },
    {
      name: 'pointer_absence',
      description: 'Pointer un eleve absent (matin/apres-midi/journee).',
      params: { eleve: 'string', demi: 'string?' },
      run: async ({ eleve, demi }) => {
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const s = findStudent(students, eleve);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        const today = new Date().toISOString().slice(0,10);
        const payload = { classe_id: cid, class_id: cid, ecole_id: sid, school_id: sid, eleve_id: s.id, student_id: s.id, date_jour: today, demi_journee: demi || 'matin', statut: 'absent', mois: new Date().toLocaleString('fr-FR', { month:'long' }) };
        const { error } = await ctx.supabase.from('presences').insert(payload);
        if (error) return { ok:false, message:'Erreur pointage : ' + error.message };
        if (render) render();
        return { ok:true, message:`${s.full_name || (s.nom+' '+s.prenom)} pointe absent (${demi || 'matin'}).` };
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
          let sumPN=0, sumCoef=0, count=0;
          notes.filter(n => String(n.eleve_id)===String(s.id) && n.trimestre===term && n.note!=null).forEach(n => {
            const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
            const max = sub ? (parseFloat(sub.bareme)||10) : 10;
            const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
            sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
          });
          const avg = (count>0 && sumCoef>0) ? (sumPN/sumCoef)*10 : 0;
          return { s, avg: Math.round(avg*100)/100, count };
        }).sort((a,b) => b.avg - a.avg);
        const n = top ? Number(top) : Math.min(rows.length, 5);
        const preview = rows.slice(0, n).map((r, i) => `${i+1}. ${r.s.full_name || (r.s.nom+' '+r.s.prenom)} (${r.avg}/10)`).join('; ');
        const major = rows[0];
        const majorName = major ? (major.s.full_name || (major.s.nom+' '+major.s.prenom)) : '';
        return { ok:true, message: major ? `Major de classe T${term} : ${majorName} avec ${major.avg}/10. Classement : ${preview}.` : `Pas de classement pour le T${term}.`, data: rows };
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
      description: 'Exporter la vue courante en PDF.',
      params: { filename: 'string?' },
      run: async ({ filename }) => {
        if (typeof window !== 'undefined') { try { window.print(); } catch (_) {} }
        return { ok:true, message:'Export PDF lance.' };
      }
    },
    {
      name: 'partager_whatsapp',
      description: 'Partager via WhatsApp.',
      params: { text: 'string?' },
      run: async ({ text }) => {
        const msg = text || 'Document CEB Bagre';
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
      name: 'info_contexte',
      description: 'Donner le contexte (role, ecole, classe, annee).',
      params: {},
      run: async () => {
        const p = profile(ctx);
        const locked = isSchoolYearLocked(schoolYear(ctx));
        return { ok:true, message:`Role : ${p.role || '?'} ; Ecole : ${p.ecole_nom || p.school_id || '?'} ; Classe : ${p.classe_tenue || p.class_id || '?'} ; Annee : ${schoolYear(ctx)}${locked ? ' (verrouillee)' : ''}.` };
      }
    },
    // ---------- Generic data engine ----------
    {
      name: 'resoudre_entite',
      description: 'Resoudre une entite par nom ou position (premier, dernier, numero N) dans une table.',
      params: { table: 'string', query: 'string' },
      run: async ({ table, query }) => {
        const rec = await resolveEntity(ctx, table || 'students', query);
        if (!rec) return { ok:false, message:'Entite introuvable.' };
        ctx.state.assistantMemory = ctx.state.assistantMemory || {};
        return { ok:true, message:`Entite resolue : ${rec.full_name || rec.nom || rec.name || rec.id}.`, data: rec };
      }
    },
    {
      name: 'lire_table',
      description: 'Lire/filtrer une table du schema.',
      params: { table: 'string', filters: 'object?' },
      run: async ({ table, filters }) => {
        const rows = await queryTable(ctx, table || 'students', filters || {});
        return { ok:true, message:`${rows.length} enregistrement(s) dans ${table}.`, data: rows };
      }
    },
    {
      name: 'agreger',
      description: 'Agreger une colonne (count, sum, avg, min, max) sur une table.',
      params: { table: 'string', field: 'string?', operation: 'string?' },
      run: async ({ table, field, operation, filters }) => {
        const val = await aggregateStats(ctx, table || 'students', field || 'id', operation || 'count', filters || {});
        return { ok:true, message:`${operation || 'count'} ${field || ''} sur ${table} = ${val}.`, data: val };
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
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const op = String(operation || 'insert').toLowerCase();
        const target = (id || query) ? await resolveEntity(ctx, table || 'students', id || query) : null;
        const pending = { type:'generic_write', operation: op, table: table || 'students', target, values: values || {}, filters: filters || {} };
        const label = target ? (target.full_name || target.nom || target.name || target.id) : (id || query || '');
        return { ok:false, requiresConfirmation:true, pending, message:`Confirmer ${op} sur ${table}${label ? ' ('+label+')' : ''} ? Valeurs : ${JSON.stringify(values || {})}. Reponds oui pour confirmer.` };
      }
    }
  ];

  // confirm helpers
  async function confirmDeleteStudent(id, name) {
    if (!canWrite(ctx)) return { ok:false, message:'Suppression impossible (droits/verrou).' };
    const { error } = await ctx.supabase.from('students').delete().eq('id', id);
    if (error) return { ok:false, message:'Erreur suppression : ' + error.message };
    if (render) render();
    return { ok:true, message:`Eleve ${name} supprime.` };
  }

  async function confirmDeleteSubject(pc) {
    if (!canWrite(ctx)) return { ok:false, message:'Suppression impossible (droits/verrou).' };
    const { error } = await ctx.supabase.from('matieres').delete().eq('id', pc.subjectId);
    if (error) return { ok:false, message:'Erreur suppression matiere : ' + error.message };
    if (render) render();
    return { ok:true, message:`Matiere ${pc.subjectName} supprimee.` };
  }

  async function confirmOverwriteNote(pc) {
    if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
    for (const studentCol of ['eleve_id', 'student_id']) {
      for (const subjectCol of ['matiere_id', 'subject_id']) {
        for (const termCol of ['trimestre', 'trimester', 'term']) {
          try { await ctx.supabase.from('notes').delete().eq(studentCol, pc.studentId).eq(subjectCol, pc.subjectId).eq(termCol, pc.term); } catch (_) {}
        }
      }
    }
    const cid = classId(ctx);
    const payload = { eleve_id: pc.studentId, student_id: pc.studentId, matiere_id: pc.subjectId, subject_id: pc.subjectId, trimestre: pc.term, term: pc.term, note: Number(pc.note), valeur: Number(pc.note), classe_id: cid, class_id: cid };
    const { error } = await ctx.supabase.from('notes').insert(payload);
    if (error) return { ok:false, message:'Erreur saisie note : ' + error.message };
    if (render) render();
    return { ok:true, message:`Note ${pc.note} enregistree pour ${pc.studentName} en ${pc.subjectName}, T${pc.term}.` };
  }

  async function confirmOverwriteNotes(pc) {
    if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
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
      const { error } = await ctx.supabase.from('notes').insert(payload);
      if (error) messages.push(`erreur ${it.subjectName}: ${error.message}`);
      else messages.push(`${it.subjectName} ${it.note}`);
    }
    if (render) render();
    return { ok:true, message:`Notes enregistrees pour ${pc.studentName} : ${messages.join(', ')}.` };
  }

  async function confirmClickElement(pc) {
    try { if (pc.element && typeof pc.element.click === 'function') pc.element.click(); } catch (_) {}
    return { ok:true, message:`${pc.text} ouvert.` };
  }

  return { tools, ctx, confirmDeleteStudent, confirmDeleteSubject, confirmOverwriteNote, confirmOverwriteNotes, confirmClickElement, confirmGenericWrite, scanCurrentInterface, openOrClickUiElement };
}
