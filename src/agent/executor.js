/**
 * Agent — Exécuteur universel des actions (avec cartes de confirmation).
 * Respecte canWrite(), le mode hors-ligne, les alias de colonnes Supabase
 * et n'utilise que le client Supabase actif transmis par src/main.js.
 */

import Fuse from 'fuse.js';
import { canWrite } from '../utils/permissions.js';
import { invalidateTable } from '../utils/fastCache.js';
import { pickValue, normalizeTerm, formatDecimal2, esc } from '../utils/format.js';
import { studentFullName, isActiveStudent, isStudentDeces, sortStudents } from '../utils/students.js';
import { getStudentAnnual } from '../utils/stats.js';
import { persistSubjectOrder, sortSubjectsByOrder } from '../utils/matieres.js';
import { FIN_ANNEE_DECISIONS, loadCouncilDecisions, saveCouncilDecisions } from '../utils/fin-annee.js';
import { loadPaiRecord, savePaiRecord } from '../utils/pai.js';
import { monthNameForDate } from '../utils/agents.js';
import { sumHalfDays, formatVisaStampDate } from '../utils/registre.js';
import { signatureUrlForProfile } from '../utils/signature.js';
import {
  detectColumns, findDomElement, scanDomActions, contextCardLine, invalidateContext,
  escapeHtml, ROLE_VIEWS, isCriticalLabel
} from './contextLoader.js';
import {
  tokenize, normalizeText, tokenSimilarity, extractNumbers, phoneticKey
} from './phoneticNormalizer.js';
import { buildOperationCard, buildCotisationCard } from './mutuelleAgent.js';
import { waitForSelector } from './domObserver.js';

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'de', 'du', 'des', 'un', 'une', 'et', 'en', 'au', 'aux', 'pour', 'par', 'sur', 'avec',
  'dans', 'ce', 'cette', 'cet', 'mon', 'ma', 'mes', 'son', 'sa', 'ses', 'est', 'sont', 'a', 'ai', 'as', 'ont',
  'avoir', 'etre', 'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'que', 'qui', 'quoi',
  'quel', 'quelle', 'quels', 'quelles', "s'il", 'te', 'plait', 'svp', 'stp', 'mets', 'met', 'mettre', 'mis',
  'ajoute', 'ajouter', 'ajoutez', 'supprime', 'supprimer', 'modifie', 'modifier', 'change', 'changer',
  'marque', 'marquer', 'note', 'notes', 'enregistre', 'enregistrer', 'donne', 'donner', 'affiche', 'afficher',
  'montre', 'montrer', 'ouvre', 'ouvrir', 'va', 'aller', 'appuie', 'clique', 'cliquer', 'bouton', 'eleve',
  'eleves', 'classe', 'classes', 'matiere', 'matieres', 'maths', 'mathematiques', 'math', 'francais', 'lecture',
  'absent', 'absente', 'presents', 'present', 'matin', 'soir', 'journee', 'aujourdhui', 'hier', 'demain',
  'mutuelle', 'bilan', 'don', 'saluer', 'bapteme', 'mariage', 'deces', 'maladie', 'depense', 'cotisation',
  'encaisse', 'encaisser', 'annule', 'annuler', 'mois', 'trimestre', 'moyenne', 'effectif', 'effectifs',
  'garcon', 'garcons', 'fille', 'filles', 'total', 'liste', 'combien', 'nombre', 'taux', 'reussite', 'premier',
  'derniere', 'dernier', 'meilleur', 'meilleure', 'faible', 'sans', 'tous', 'toutes', 'annee', 'scolaire',
  'pour', 'merci', 'peux', 'veux', 'faut', 'faire', 'stp', 'svp', 'vite', 'alors', 'donc', 'svp', 'encore',
  'tres', 'bien', 'bon', 'ok', 'oui', 'non', 'celui', 'celle', 'ceux', 'celles', 'son', 'leur', 'leurs',
  'cloturer', 'cloture', 'valider', 'valide', 'exporter', 'export', 'imprimer', 'telecharger', 'pdf', 'excel',
  'word', 'fichier', 'document', 'donnees', 'classe', 'ecole', 'ceb', 'active', 'nouveau', 'nouvelle',
  'ajout', 'modification', 'suppression', 'decision', 'conseil', 'fin', 'passage', 'etat', 'statut', 'sexe',
  'age', 'date', 'naissance', 'handicap', 'edf', 'esh', 'redoublant', 'transfere', 'abandon', 'decede'
]);

const TOP_VIEWS = ['dashboard', 'titulaire', 'directeur', 'encadreur', 'chef-ceb', 'chef-personnel', 'statisticien', 'responsable-examens', 'admin-principal', 'agent-bureau-ceb'];

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  try {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch (_) { return true; }
}

function dateFromText(normalized) {
  if (/\bhier\b/.test(normalized)) {
    const d = new Date(); d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  const m = normalized.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const iso = normalized.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];
  return todayISO();
}

function studentIdOf(s) {
  return String(pickValue(s && s.id, s && s.eleve_id, s && s.student_id) ?? '');
}

function studentClassId(s) {
  return String(pickValue(s && s.class_id, s && s.classe_id, '') || '');
}

function studentGenderOf(s) {
  const g = String(pickValue(s && s.gender, s && s.sexe, '') || '').trim().toLowerCase();
  if (g.startsWith('f')) return 'F';
  if (g.startsWith('m')) return 'M';
  return '';
}

function studentStatusOf(s) {
  return String(pickValue(s && s.statut, s && s.status, '') || 'Nouveau');
}

function studentNameOf(s) {
  const full = studentFullName ? studentFullName(s) : '';
  return full || pickValue(s && s.full_name, [s && s.nom, s && s.prenom].filter(Boolean).join(' '), '') || 'Élève';
}

function detectNoteShape(notes) {
  const sample = Array.isArray(notes) && notes.length ? notes[0] : null;
  const has = key => !!(sample && Object.prototype.hasOwnProperty.call(sample, key));
  return {
    eleveCol: has('eleve_id') ? 'eleve_id' : (has('student_id') ? 'student_id' : 'eleve_id'),
    matiereCol: has('matiere_id') ? 'matiere_id' : (has('subject_id') ? 'subject_id' : 'matiere_id'),
    noteCol: has('note') ? 'note' : (has('valeur') ? 'valeur' : (has('score') ? 'score' : 'note')),
    termCol: has('trimestre') ? 'trimestre' : (has('term') ? 'term' : (has('trimester') ? 'trimester' : 'trimestre')),
    has: has
  };
}

function noteStudentId(n) {
  return String(pickValue(n && n.eleve_id, n && n.student_id, '') ?? '');
}

function noteSubjectId(n) {
  return String(pickValue(n && n.matiere_id, n && n.subject_id, '') ?? '');
}

function noteValue(n) {
  const v = pickValue(n && n.note, n && n.valeur, n && n.score);
  const num = Number(v);
  return Number.isFinite(num) ? num : null;
}

function noteTerm(n) {
  return normalizeTerm(pickValue(n && n.trimestre, n && n.trimester, n && n.term));
}

function normKey(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function subjectSlug(name) {
  return normKey(name).replace(/[^a-z0-9]+/g, '');
}

/** Associe une note à une matière (par id, subject_id ou nom). */
export function noteMatchesSubject(note, subject) {
  if (!note || !subject) return false;
  const nId = noteSubjectId(note);
  if (!nId) return false;
  if (String(nId) === String(subject.id)) return true;
  const nKey = normKey(nId);
  const candidates = [subject.id, subject.nom, subject.name, subject.slug].filter(Boolean).map(v => normKey(v));
  if (candidates.includes(nKey)) return true;
  const nSlug = nKey.replace(/[^a-z0-9]+/g, '');
  const sSlug = subjectSlug(subject.nom || subject.name || '');
  if (nSlug && sSlug && (nSlug === sSlug || sSlug.startsWith(nSlug) || nSlug.startsWith(sSlug))) return true;
  // matière texte sur la note
  const noteSubjectName = normKey(pickValue(note.matiere, note.matiere_nom, note.subject_name, ''));
  if (noteSubjectName && sSlug && subjectSlug(noteSubjectName) === sSlug) return true;
  return tokenSimilarity(nId, subject.nom || '') >= 0.86 && !/^[0-9a-f-]{20,}$/i.test(nId);
}

export function createExecutor(ctx) {
  const { state, render, getSupabase } = ctx;
  const refs = typeof getSupabase === 'function' ? getSupabase : () => getSupabase;

  function supabase() { return refs(); }

  function refresh(table) {
    try { if (table) invalidateTable(table); } catch (_) {}
    try { invalidateContext(table); } catch (_) {}
    try { if (typeof ctx.onChanged === 'function') ctx.onChanged(table); } catch (_) {}
  }

  function guardWrite(extra = '') {
    if (!canWrite(state)) {
      return `⛔ Écriture non autorisée pour votre rôle (${state.profile?.role || 'inconnu'}) ou année scolaire verrouillée.${extra ? ' ' + extra : ''}`;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return '🟠 Hors ligne — lecture seule : enregistrement impossible. Reconnectez-vous à Internet puis réessayez.';
    }
    return '';
  }

  function classOf(data) {
    const profile = state.profile || {};
    const preferredId = state.classe?.id || profile.class_id || profile.classe_id || '';
    const list = Array.isArray(data?.classes) ? data.classes : [];
    if (preferredId) {
      const found = list.find(c => String(c.id) === String(preferredId));
      if (found) return found;
    }
    const wanted = normKey(state.classe?.name || profile.classe_tenue || profile.classe_niveau || '');
    if (wanted) {
      const found = list.find(c => normKey(`${c.name || ''} ${c.level || ''}`).includes(wanted) || normKey(c.name || '') === wanted);
      if (found) return found;
    }
    return null;
  }

  function classLabel(c) {
    return [c?.level, c?.name, c?.division && normKey(c.division) !== 'unique' ? c.division : '']
      .filter(Boolean).join(' ') || c?.name || c?.id || '—';
  }

  /** Élèves actifs triés comme l'interface officielle (numéros d'ordre 1..N). */
  function studentOrderList(data, classId = '') {
    const pool = (Array.isArray(data?.students) ? data.students : []).filter(s => {
      if (!s || !isActiveStudent(s)) return false;
      const cid = studentClassId(s);
      return !classId || !cid || cid === String(classId);
    });
    return sortStudents(pool.slice());
  }

  /** Numéros d'ordre cités (« numéro 5 », « n° 12 », « numéros 3, 7 et 14 », « élève 8 »). */
  function parseOrderNumbers(text, data, classId = '') {
    const normalized = normalizeText(text || '');
    if (!normalized) return [];
    const cleaned = normalized
      .replace(/\b[123]\s*(?:er|e|eme)\s*trimestre\b/g, ' ')
      .replace(/\btrimestre\s*[123]\b/g, ' ')
      .replace(/\bt[123]\b/g, ' ');
    const max = studentOrderList(data, classId).length || (data?.students || []).length;
    if (!max) return [];
    const found = [];
    const markerRe = /\b(?:numeros?|numero|num|no|n|eleves?|eleve)\b/g;
    let m;
    while ((m = markerRe.exec(cleaned)) !== null) {
      const segment = cleaned.slice(m.index + m[0].length, m.index + m[0].length + 45);
      // On garde les nombres avant une éventuelle nouvelle consigne
      const cut = segment.split(/\b(?:en|au|a|pour|avec|absent|absente|present|redoubler|redoublement|matin|soir)\b/)[0];
      extractNumbers(cut).forEach(v => {
        const num = Number(v);
        if (Number.isInteger(num) && num >= 1 && num <= max && !found.includes(num)) found.push(num);
      });
    }
    return found;
  }

  /**
   * Résout un ou plusieurs élèves cités par numéro d'ordre, prénom seul,
   * nom complet (fautes/phonétique via Fuse.js + similarité).
   * Retourne { students, ambiguous, orders, pool, classId }.
   */
  function resolveStudentsInText(text, data, options = {}) {
    const classId = options.classId != null ? String(options.classId || '') : String(classOf(data)?.id || '');
    let pool = studentOrderList(data, classId);
    if (!pool.length) pool = studentOrderList(data, '');
    const orders = parseOrderNumbers(text, data, classId);
    if (orders.length) {
      const byOrder = [];
      const seen = new Set();
      orders.forEach(num => {
        const s = pool[num - 1];
        if (s && !seen.has(studentIdOf(s))) { seen.add(studentIdOf(s)); byOrder.push(s); }
      });
      return { students: byOrder, ambiguous: [], orders, pool, classId };
    }
    const qTokens = tokenize(text).filter(t => t.length > 1 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
    if (!qTokens.length || !pool.length) return { students: [], ambiguous: [], orders: [], pool, classId };
    const candidates = [];
    pool.forEach(s => {
      const name = studentNameOf(s);
      const nameTokens = tokenize(name).filter(t => t.length > 1);
      if (!nameTokens.length) return;
      const hitTokens = [];
      const matchedQ = [];
      qTokens.forEach(q => {
        const hit = nameTokens.find(nt => q === nt || (q.length >= 3 && nt.length >= 3 && tokenSimilarity(q, nt) >= 0.84));
        if (hit) {
          if (!hitTokens.includes(hit)) hitTokens.push(hit);
          matchedQ.push(q);
        }
      });
      if (!hitTokens.length) return;
      candidates.push({ s, hits: hitTokens.length, matchedQ, total: nameTokens.length, fullMatch: hitTokens.length === nameTokens.length });
    });
    if (!candidates.length) {
      // Repli Fuse.js (fautes de frappe, noms collés)
      try {
        const fuse = new Fuse(pool.map(s => ({ s, name: studentNameOf(s) })), {
          keys: ['name'], threshold: 0.34, includeScore: true, ignoreLocation: true
        });
        const hits = fuse.search(qTokens.join(' '));
        if (hits.length && (hits[0].score ?? 1) <= 0.3) {
          const bestScore = hits[0].score ?? 1;
          const near = hits.filter(h => (h.score ?? 1) <= bestScore + 0.05).map(h => h.item.s);
          if (near.length > 1) return { students: [], ambiguous: near, orders: [], pool, classId };
          return { students: [hits[0].item.s], ambiguous: [], orders: [], pool, classId };
        }
      } catch (_) {}
      return { students: [], ambiguous: [], orders: [], pool, classId };
    }
    const full = candidates.filter(c => c.fullMatch);
    let bestGroup;
    if (full.length) bestGroup = full;
    else {
      const maxHits = Math.max(...candidates.map(c => c.hits));
      bestGroup = candidates.filter(c => c.hits === maxHits);
    }
    // Favorise la classe active en cas d'égalité hors classe
    if (bestGroup.length > 1 && classId) {
      const inClass = bestGroup.filter(c => !studentClassId(c.s) || studentClassId(c.s) === String(classId));
      if (inClass.length) bestGroup = inClass;
    }
    if (bestGroup.length > 1) {
      if (full.length > 1) {
        // Homonymes complets : choisir en un clic
        return { students: [], ambiguous: bestGroup.map(c => c.s), orders: [], pool, classId };
      }
      // Plusieurs élèves distincts cités (ex. « Ali et Moussa ») : chaque nom couvre un mot différent.
      // Si un même mot correspond à plusieurs homonymes, on demande de préciser.
      const groups = new Map();
      bestGroup.forEach(c => {
        const sig = c.matchedQ.slice().sort().join('|');
        if (!groups.has(sig)) groups.set(sig, []);
        groups.get(sig).push(c);
      });
      const hasHomonym = Array.from(groups.values()).some(g => g.length > 1);
      if (groups.size > 1 && !hasHomonym) {
        return { students: bestGroup.map(c => c.s), ambiguous: [], orders: [], pool, classId };
      }
      return { students: [], ambiguous: bestGroup.map(c => c.s), orders: [], pool, classId };
    }
    return { students: [bestGroup[0].s], ambiguous: [], orders: [], pool, classId };
  }

  function findStudentInText(text, data, classId = '') {
    const res = resolveStudentsInText(text, data, { classId });
    if (res.students.length === 1) return res.students[0];
    if (res.students.length > 1) return res.students[0];
    return null;
  }

  function findSubjectInText(text, data, classId = '') {
    const tokens = tokenize(text);
    const subjects = Array.isArray(data?.matieres) && data.matieres.length ? data.matieres : [];
    let pool = subjects.map(m => ({ id: m.id, nom: m.nom || m.name || 'Matière', raw: m, bareme: m.bareme, coefficient: m.coefficient }));
    const classFiltered = classId ? pool.filter(m => String(m.raw.class_id || m.raw.classe_id || '') === String(classId)) : [];
    if (classFiltered.length) pool = classFiltered.concat(pool.filter(m => !classFiltered.includes(m)));
    let best = null; let bestScore = 0;
    pool.forEach(sub => {
      const sTokens = tokenize(sub.nom).filter(t => t.length > 1);
      if (!sTokens.length) return;
      let hits = 0;
      sTokens.forEach(st => {
        if (tokens.some(q => q === st || (q.length >= 3 && tokenSimilarity(q, st) >= 0.84))) hits += 1;
      });
      const score = hits / sTokens.length;
      if (score > bestScore) { bestScore = score; best = sub; }
    });
    if (bestScore >= 0.66) return best;
    // Synonymes de matières même absentes de la table
    const aliases = [
      ['mathematiques', ['maths', 'math', 'calcul', 'mathematique', 'arithmetique']],
      ['francais', ['francais', 'lecture', 'ecriture', 'expression', 'redaction', 'grammaire', 'dictee']],
      ['eveil', ['eveil', 'sciences', 'svt', 'science', 'histoire', 'geographie', 'hg']],
      ['eps', ['eps', 'sport', 'education physique', 'physique']],
      ['anglais', ['anglais', 'english']],
      ['dessin', ['dessin', 'art', 'arts plastiques']],
      ['chant', ['chant', 'musique', 'chanson']],
      ['morale', ['morale', 'education civique', 'civique', 'ecm']]
    ];
    for (const [canonical, words] of aliases) {
      if (words.some(w => tokens.includes(w) || tokens.some(q => (w.includes(' ') ? false : tokenSimilarity(q, w) >= 0.84)))) {
        const found = pool.find(s => subjectSlug(s.nom).includes(canonical) || canonical.includes(subjectSlug(s.nom)) && subjectSlug(s.nom).length >= 3);
        if (found) return found;
        return { id: canonical, nom: canonical.charAt(0).toUpperCase() + canonical.slice(1), raw: null, virtual: true, bareme: 10, coefficient: 1 };
      }
    }
    return null;
  }

  function parseTerm(text, fallback = 1) {
    const n = normalizeText(text);
    const m1 = n.match(/\btrimestre\s*([123])\b/) || n.match(/\bt\s*([123])\b/);
    if (m1) return Number(m1[1]);
    const m2 = n.match(/\b([123])\s*(?:er|e|eme)?\s*trimestre\b/);
    if (m2) return Number(m2[1]);
    if (/\bpremier trimestre\b/.test(n)) return 1;
    if (/\bdeuxieme trimestre\b/.test(n)) return 2;
    if (/\btroisieme trimestre\b/.test(n)) return 3;
    return fallback;
  }

  function filterPayload(cols, payload) {
    if (!Array.isArray(cols) || !cols.length) return { ...payload };
    const out = {};
    Object.keys(payload).forEach(k => { if (cols.includes(k)) out[k] = payload[k]; });
    return out;
  }

  async function insertWithColumnFallback(table, payloadList) {
    const client = supabase();
    const cols = await detectColumns(client, table);
    const candidates = Array.isArray(payloadList) ? payloadList : [payloadList];
    let lastError = null;
    for (const raw of candidates) {
      const payload = filterPayload(cols, raw);
      if (!Object.keys(payload).length) continue;
      const { data, error } = await client.from(table).insert(payload);
      if (!error) return { data, error: null };
      lastError = error;
    }
    return { data: null, error: lastError || new Error('Enregistrement impossible') };
  }

  /* --------------------------- Navigation --------------------------- */

  function roleHomeView() {
    const role = state.profile?.role || state.realProfile?.role || '';
    const map = {
      titulaire: 'titulaire', directeur: 'directeur', encadreur: 'encadreur', chef_ceb: 'chef-ceb',
      chef_personnel: 'chef-personnel', statisticien: 'statisticien', responsable_examens: 'responsable-examens',
      super_admin: 'admin-principal', agent_bureau_ceb: 'agent-bureau-ceb'
    };
    return map[role] || 'dashboard';
  }

  function clickNavSelector(selector) {
    const els = Array.from(document.querySelectorAll(selector))
      .filter(el => !el.closest('#educ-agent-root') && !el.closest('.app-drawer-overlay'));
    if (!els.length) return false;
    const visible = els.find(isVisible);
    (visible || els[0]).click();
    return true;
  }

  async function navigateTo(viewId, options = {}) {
    if (!viewId) return false;
    const adminTab = options.adminTab || '';
    if (adminTab) {
      if (state.view !== 'admin-principal') {
        state.view = 'admin-principal';
        render();
        await wait(380);
      }
      const ok = clickNavSelector(`[data-admin-tab="${adminTab}"]`);
      await wait(180);
      return ok;
    }
    // 1. Élément de navigation déjà présent dans l'espace courant
    if (clickNavSelector(`[data-view="${viewId}"]`)) {
      await wait(220);
      return true;
    }
    // 2. Vue de premier niveau (module de vue)
    if (TOP_VIEWS.includes(viewId)) {
      if (state.view !== viewId) {
        state.view = viewId;
        render();
        await wait(420);
      }
      return true;
    }
    // 3. Vue du rôle courant : ouvrir d'abord l'espace du rôle
    const home = roleHomeView();
    if (state.view !== home) {
      state.view = home;
      render();
      await wait(420);
      if (clickNavSelector(`[data-view="${viewId}"]`)) { await wait(220); return true; }
    }
    // 4. Directeur dual : basculer en mode classe
    if (state.isDualDirector && typeof window.switchToClasseMode === 'function'
      && (ROLE_VIEWS.titulaire || []).some(([id]) => id === viewId)) {
      try { window.switchToClasseMode(); } catch (_) {}
      await wait(450);
      if (clickNavSelector(`[data-view="${viewId}"]`)) { await wait(220); return true; }
    }
    // 5. Directeur dual : retour direction
    if (state.realProfile && state.realProfile.role === 'directeur' && typeof window.switchToDirectionMode === 'function'
      && (ROLE_VIEWS.directeur || []).some(([id]) => id === viewId)) {
      try { window.switchToDirectionMode(); } catch (_) {}
      await wait(450);
      if (clickNavSelector(`[data-view="${viewId}"]`)) { await wait(220); return true; }
      if (TOP_VIEWS.includes(viewId)) {
        state.view = viewId; render(); await wait(350); return true;
      }
    }
    // 6. Repli : essayer une dernière fois après le rendu de l'espace
    if (clickNavSelector(`[data-view="${viewId}"]`)) { await wait(220); return true; }
    return false;
  }

  function clickItem(item) {
    const el = findDomElement(item);
    if (!el) return false;
    if (el.disabled) return false;
    try { el.click(); } catch (_) { return false; }
    return true;
  }

  async function waitForAction(predicate, timeout = 2000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      const items = scanDomActions(document);
      const hit = items.find(predicate);
      if (hit) return hit;
      await wait(140);
    }
    return null;
  }

  function actionCardFor(item, options = {}) {
    const label = item.label || item.action || item.mutAction || item.adminTab || item.view || 'Action';
    const danger = item.critical || options.danger;
    return {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tone: danger ? 'danger' : 'info',
      title: `${danger ? '⚠️ Confirmer l’action' : 'Action à confirmer'} — ${label}`,
      context: contextCardLine(state),
      html: `<p style="margin:0 0 6px"><strong>${escapeHtml(label)}</strong></p>`
        + (options.viewToOpen ? `<p style="margin:0 0 4px;color:#475569;font-size:12px">Écran : ${escapeHtml(options.viewToOpen)}</p>` : '')
        + `<p style="margin:0;color:${danger ? '#b91c1c' : '#475569'};font-size:12px">${danger
          ? 'Cette action peut modifier ou supprimer des données. Vérifiez le contexte avant de confirmer.'
          : 'Confirmez pour déclencher ce bouton de l’interface.'}</p>`,
      fields: [],
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async () => {
        if (options.viewToOpen) {
          await navigateTo(options.viewToOpen, { adminTab: options.adminTab || '' });
          await wait(300);
        }
        let target = item;
        // Re-localise l'élément après navigation
        const fresh = scanDomActions(document).find(a => a.key === item.key)
          || scanDomActions(document).find(a => (item.action && a.action === item.action)
            || (item.view && a.view === item.view)
            || (item.adminTab && a.adminTab === item.adminTab)
            || (item.mutAction && a.mutAction === item.mutAction));
        if (fresh) target = fresh;
        const clicked = clickItem(target);
        if (!clicked) throw new Error(`Bouton introuvable à l’écran : « ${label} ».`);
        return { html: `✅ Action déclenchée : <strong>${escapeHtml(label)}</strong>.` };
      }
    };
  }

  /* --------------------------- Élèves --------------------------- */

  function studentFields(data, options = {}) {
    const pool = options.pool || data.students || [];
    const list = pool.slice(0, 400);
    return [{
      name: 'student', label: 'Élève', type: 'select',
      value: options.value || '',
      options: [{ value: '', label: list.length ? '— Choisir un élève —' : 'Aucun élève chargé' },
        ...list.map(s => ({ value: studentIdOf(s), label: `${studentNameOf(s)}${studentClassId(s) ? '' : ''}` }))]
    }];
  }

  function classSelectField(data, value = '') {
    const classes = Array.isArray(data.classes) ? data.classes : [];
    return {
      name: 'class', label: 'Classe', type: 'select', value: value || '',
      options: [{ value: '', label: '— Choisir une classe —' }, ...classes.map(c => ({ value: c.id, label: classLabel(c) }))]
    };
  }

  function buildAddStudentCard(data, parsed = {}) {
    const cls = classOf(data);
    const level = normKey(cls?.level || cls?.name || '');
    const ageAllowed = !/^(cp1|cp2|ce1|ce2)/.test(level) && !!level;
    const fields = [];
    if (!cls) fields.push(classSelectField(data, parsed.classId || ''));
    fields.push(
      { name: 'nom', label: 'Nom', type: 'text', value: parsed.nom || '', required: true },
      { name: 'prenom', label: 'Prénom(s)', type: 'text', value: parsed.prenom || '', required: true },
      { name: 'sexe', label: 'Sexe', type: 'select', value: parsed.sexe || 'M', options: [{ value: 'M', label: 'Masculin' }, { value: 'F', label: 'Féminin' }] },
      { name: 'statut', label: 'Statut', type: 'select', value: parsed.statut || 'Nouveau', options: ['Nouveau', 'Redoublant', 'Transféré', 'Abandon', 'Décédé'].map(v => ({ value: v, label: v })) },
      { name: 'edf', label: 'EDF (élève à besoins spécifiques)', type: 'checkbox', value: !!parsed.edf },
      { name: 'handicap', label: 'Type de handicap (ESH)', type: 'select', value: parsed.handicap || '', options: [{ value: '', label: 'Aucun' }, { value: 'DV', label: 'DV — Déficience visuelle' }, { value: 'M', label: 'M — Moteur' }, { value: 'L', label: 'L — Langage' }, { value: 'E', label: 'E — Écoute / autre' }] }
    );
    if (ageAllowed || parsed.age) {
      fields.push({ name: 'age', label: 'Âge', type: 'number', value: parsed.age || '', min: 3, max: 25 });
      fields.push({ name: 'date_naissance', label: 'Date de naissance', type: 'date', value: parsed.date_naissance || '' });
    }
    return {
      id: `student-add-${Date.now()}`,
      tone: 'info',
      title: '👥 Ajouter un élève',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">Nouvel élève${cls ? ` dans <strong>${escapeHtml(classLabel(cls))}</strong>` : ''}.</p>`
        + (ageAllowed ? '' : `<p style="margin:0;color:#64748b;font-size:12px">${cls ? 'Niveau CP1–CE2 : âge et date de naissance ne sont pas demandés.' : 'Sélectionnez d’abord la classe.'}</p>`),
      fields,
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const nom = String(values.nom || '').trim();
        const prenom = String(values.prenom || '').trim();
        if (!nom) throw new Error('Le nom est obligatoire.');
        const targetClass = cls || (data.classes || []).find(c => String(c.id) === String(values.class));
        if (!targetClass) throw new Error('Choisissez une classe.');
        const sexe = values.sexe === 'F' ? 'F' : 'M';
        const statut = String(values.statut || 'Nouveau');
        const handicap = String(values.handicap || '').trim().toUpperCase();
        const payload = {
          nom, prenom, full_name: `${nom} ${prenom}`.trim(),
          sexe, gender: sexe, statut, status: statut,
          class_id: targetClass.id,
          school_id: targetClass.school_id || state.profile?.school_id || state.profile?.ecole_id || null,
          is_edf: !!values.edf, edi: !!values.edf,
          is_handicap: !!handicap, handicap: handicap || '', type_handicap: handicap,
          deces: statut === 'Décédé'
        };
        const targetLevel = normKey(targetClass.level || targetClass.name || '');
        if (!/^(cp1|cp2|ce1|ce2)/.test(targetLevel) || Number(values.age)) {
          if (Number(values.age)) payload.age = Number(values.age);
          if (values.date_naissance) payload.date_naissance = values.date_naissance;
        }
        const res = await insertWithColumnFallback('students', [payload, { full_name: payload.full_name, nom, prenom, sexe, statut, class_id: payload.class_id, school_id: payload.school_id }]);
        if (res.error) throw new Error(res.error.message || String(res.error));
        refresh('students');
        return { html: `✅ Élève <strong>${escapeHtml(payload.full_name)}</strong> ajouté${targetClass ? ` en ${escapeHtml(classLabel(targetClass))}` : ''}.` };
      }
    };
  }

  function buildEditStudentCard(data, parsed = {}) {
    const matched = parsed.studentId
      ? (data.students || []).find(s => studentIdOf(s) === String(parsed.studentId))
      : findStudentInText(parsed.text || '', data, classOf(data)?.id || '');
    const fields = [];
    fields.push(...studentFields(data, { value: matched ? studentIdOf(matched) : (parsed.studentId || '') }));
    const nText = normalizeText(parsed.text || '');
    let currentSexe = matched ? (studentGenderOf(matched) || 'M') : (parsed.sexe || 'M');
    if (/\b(fille|feminin|femme)\b/.test(nText)) currentSexe = 'F';
    if (/\b(garcon|masculin|homme)\b/.test(nText)) currentSexe = 'M';
    let currentStatus = matched ? studentStatusOf(matched) : 'Nouveau';
    if (/redoubl/.test(nText)) currentStatus = 'Redoublant';
    else if (/transf/.test(nText)) currentStatus = 'Transféré';
    else if (/abandon/.test(nText)) currentStatus = 'Abandon';
    else if (/decede|deces/.test(nText)) currentStatus = 'Décédé';
    const currentHandicap = matched ? String(pickValue(matched.type_handicap, matched.handicap, '') || '').toUpperCase() : '';
    let edfNow = !!(matched && (matched.edi === true || matched.is_edf === true || pickValue(matched.edi, matched.is_edf) === 'true'));
    if (/\bedf\b/.test(nText) && !/pas edf|non edf/.test(nText)) edfNow = true;
    fields.push(
      { name: 'nom', label: 'Nom', type: 'text', value: matched ? String(pickValue(matched.nom, studentNameOf(matched).split(' ').slice(1).join(' '), '')) : '', required: true },
      { name: 'prenom', label: 'Prénom(s)', type: 'text', value: matched ? String(pickValue(matched.prenom, studentNameOf(matched).split(' ')[0], '')) : '' },
      { name: 'sexe', label: 'Sexe', type: 'select', value: currentSexe, options: [{ value: 'M', label: 'Masculin' }, { value: 'F', label: 'Féminin' }] },
      { name: 'statut', label: 'Statut', type: 'select', value: /^(Nouveau|Redoublant|Transféré|Abandon|Décédé)$/i.test(currentStatus) ? (currentStatus.charAt(0).toUpperCase() + currentStatus.slice(1).toLowerCase()) : 'Nouveau', options: ['Nouveau', 'Redoublant', 'Transféré', 'Abandon', 'Décédé'].map(v => ({ value: v, label: v })) },
      { name: 'edf', label: 'EDF', type: 'checkbox', value: edfNow },
      { name: 'handicap', label: 'Type de handicap (ESH)', type: 'select', value: ['DV', 'M', 'L', 'E'].includes(currentHandicap) ? currentHandicap : '', options: [{ value: '', label: 'Aucun' }, { value: 'DV', label: 'DV' }, { value: 'M', label: 'M' }, { value: 'L', label: 'L' }, { value: 'E', label: 'E' }] }
    );
    const currentSummary = matched
      ? `<p style="margin:0 0 4px"><strong>${escapeHtml(studentNameOf(matched))}</strong></p><p style="margin:0;color:#475569;font-size:12px">Actuel : sexe ${currentSexe} · statut ${escapeHtml(currentStatus)} · EDF ${edfNow ? 'oui' : 'non'} · handicap ${escapeHtml(currentHandicap || 'aucun')}</p>`
      : '<p style="margin:0;color:#64748b;font-size:12px">Élève non reconnu : choisissez-le dans la liste.</p>';
    return {
      id: `student-edit-${Date.now()}`,
      tone: 'info',
      title: '✏️ Modifier un élève',
      context: contextCardLine(state),
      html: currentSummary,
      fields,
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const id = String(values.student || '') || (matched ? studentIdOf(matched) : '');
        const target = (data.students || []).find(s => studentIdOf(s) === id);
        if (!target) throw new Error('Choisissez un élève.');
        const nom = String(values.nom || '').trim();
        if (!nom) throw new Error('Le nom est obligatoire.');
        const prenom = String(values.prenom || '').trim();
        const sexe = values.sexe === 'F' ? 'F' : 'M';
        const statut = String(values.statut || 'Nouveau');
        const handicap = String(values.handicap || '').trim().toUpperCase();
        const payload = {
          nom, prenom, full_name: `${nom} ${prenom}`.trim(), sexe, gender: sexe, statut, status: statut,
          is_edf: !!values.edf, edi: !!values.edf, is_handicap: !!handicap, handicap: handicap || '', type_handicap: handicap,
          deces: statut === 'Décédé'
        };
        const cols = await detectColumns(supabase(), 'students');
        const filtered = filterPayload(cols, payload);
        const { error } = await supabase().from('students').update(filtered).eq('id', id);
        if (error) throw new Error(error.message || String(error));
        refresh('students');
        return { html: `✅ Élève <strong>${escapeHtml(payload.full_name)}</strong> modifié.` };
      }
    };
  }

  function buildDeleteStudentCard(data, parsed = {}) {
    const matched = parsed.studentId
      ? (data.students || []).find(s => studentIdOf(s) === String(parsed.studentId))
      : findStudentInText(parsed.text || '', data, classOf(data)?.id || '');
    const fields = [...studentFields(data, { value: matched ? studentIdOf(matched) : (parsed.studentId || '') })];
    return {
      id: `student-del-${Date.now()}`,
      tone: 'danger',
      title: '🗑️ Supprimer un élève',
      context: contextCardLine(state),
      html: matched
        ? `<p style="margin:0 0 4px;color:#b91c1c"><strong>Suppression définitive</strong> de <strong>${escapeHtml(studentNameOf(matched))}</strong>.</p><p style="margin:0;color:#475569;font-size:12px">Ses notes et présences liées seront supprimées (cascade). Action irréversible.</p>`
        : '<p style="margin:0;color:#b91c1c;font-size:13px">Aucun élève reconnu : sélectionnez-le. La suppression est définitive.</p>',
      fields,
      confirmLabel: '✅ Confirmer la suppression',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const id = matched ? studentIdOf(matched) : String(values.student || '');
        const target = (data.students || []).find(s => studentIdOf(s) === id);
        if (!target) throw new Error('Choisissez un élève.');
        const { error } = await supabase().from('students').delete().eq('id', id);
        if (error) throw new Error(error.message || String(error));
        refresh('students');
        return { html: `🗑️ Élève <strong>${escapeHtml(studentNameOf(target))}</strong> supprimé.` };
      }
    };
  }

  /* --------------------------- Matières --------------------------- */

  function subjectOptions(data) {
    const list = Array.isArray(data.matieres) ? data.matieres : [];
    return [{ value: '', label: list.length ? '— Choisir une matière —' : 'Aucune matière chargée' },
      ...list.map(m => ({ value: m.id, label: m.nom || m.name || 'Matière' }))];
  }

  function buildSubjectCard(mode, data, parsed = {}) {
    const cls = classOf(data);
    const matched = parsed.subjectId
      ? (data.matieres || []).find(m => String(m.id) === String(parsed.subjectId))
      : findSubjectInText(parsed.text || '', data, cls?.id || '');
    const real = matched && !matched.virtual ? (data.matieres || []).find(m => String(m.id) === String(matched.id)) : null;
    const fields = [];
    if (mode !== 'add' && !real) fields.push({ name: 'subject', label: 'Matière', type: 'select', value: '', options: subjectOptions(data) });
    if (mode === 'add' && !cls) fields.push(classSelectField(data, ''));
    if (mode !== 'delete') {
      fields.push(
        { name: 'nom', label: 'Nom de la matière', type: 'text', value: real ? (real.nom || real.name || '') : (parsed.nom || ''), required: true },
        { name: 'bareme', label: 'Barème (note maximale)', type: 'number', value: real ? (real.bareme ?? 10) : (parsed.bareme || 10), min: 1, required: true },
        { name: 'coefficient', label: 'Coefficient', type: 'number', value: real ? (real.coefficient ?? 1) : (parsed.coefficient || 1), min: 1, step: 0.5 }
      );
    }
    const title = mode === 'add' ? '📚 Ajouter une matière' : (mode === 'delete' ? '🗑️ Supprimer une matière' : '✏️ Modifier une matière');
    const danger = mode === 'delete';
    return {
      id: `subject-${mode}-${Date.now()}`,
      tone: danger ? 'danger' : 'info',
      title,
      context: contextCardLine(state),
      html: danger
        ? `<p style="margin:0;color:#b91c1c"><strong>Suppression définitive</strong>${real ? ` de la matière « ${escapeHtml(real.nom || real.name || '')} »` : ' de la matière sélectionnée'}.</p>`
        : `<p style="margin:0;color:#475569;font-size:12px">${mode === 'add' ? `Nouvelle matière${cls ? ` pour ${escapeHtml(classLabel(cls))}` : ''}.` : (real ? `Matière actuelle : <strong>${escapeHtml(real.nom || real.name || '')}</strong> — barème ${escapeHtml(real.bareme ?? '—')} · coefficient ${escapeHtml(real.coefficient ?? '—')}.` : 'Sélectionnez la matière à modifier.')}</p>`,
      fields,
      confirmLabel: danger ? '✅ Confirmer la suppression' : '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const client = supabase();
        if (mode === 'delete') {
          const id = real ? real.id : String(values.subject || '');
          const target = (data.matieres || []).find(m => String(m.id) === id);
          if (!target) throw new Error('Choisissez une matière.');
          const { error } = await client.from('matieres').delete().eq('id', id);
          if (error) throw new Error(error.message || String(error));
          refresh('matieres');
          return { html: `🗑️ Matière <strong>${escapeHtml(target.nom || target.name || '')}</strong> supprimée.` };
        }
        const nom = String(values.nom || '').trim();
        if (!nom) throw new Error('Le nom de la matière est obligatoire.');
        const bareme = Number(values.bareme);
        const coefficient = Number(values.coefficient);
        if (!Number.isFinite(bareme) || bareme <= 0) throw new Error('Barème invalide.');
        if (!Number.isFinite(coefficient) || coefficient <= 0) throw new Error('Coefficient invalide.');
        if (mode === 'add') {
          const targetClass = cls || (data.classes || []).find(c => String(c.id) === String(values.class));
          if (!targetClass) throw new Error('Choisissez une classe.');
          const payload = {
            nom, name: nom, bareme, coefficient,
            class_id: targetClass.id,
            ecole_id: targetClass.school_id || state.profile?.school_id || state.profile?.ecole_id || null
          };
          const res = await insertWithColumnFallback('matieres', [payload, { nom, bareme, coefficient, class_id: targetClass.id }, { nom, bareme, coefficient, ecole_id: payload.ecole_id }]);
          if (res.error) throw new Error(res.error.message || String(res.error));
          refresh('matieres');
          return { html: `✅ Matière <strong>${escapeHtml(nom)}</strong> ajoutée${targetClass ? ` (${escapeHtml(classLabel(targetClass))})` : ''} — barème ${bareme}, coefficient ${coefficient}.` };
        }
        const id = real ? real.id : String(values.subject || '');
        const target = (data.matieres || []).find(m => String(m.id) === id);
        if (!target) throw new Error('Choisissez une matière.');
        const cols = await detectColumns(client, 'matieres');
        const payload = { nom, name: nom, bareme, coefficient };
        const { error } = await client.from('matieres').update(filterPayload(cols, payload)).eq('id', id);
        if (error) throw new Error(error.message || String(error));
        refresh('matieres');
        return { html: `✅ Matière <strong>${escapeHtml(nom)}</strong> modifiée (barème ${bareme}, coefficient ${coefficient}).` };
      }
    };
  }

  function buildReorderSubjectCard(data, parsed = {}) {
    const cls = classOf(data);
    const subjects = sortSubjectsByOrder((data.matieres || []).filter(m => !cls || String(m.class_id || m.classe_id || cls.id) === String(cls.id)), cls?.id || '');
    const matched = findSubjectInText(parsed.text || '', data, cls?.id || '');
    return {
      id: `subject-order-${Date.now()}`,
      tone: 'info',
      title: '🔀 Réordonner les matières',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">Placer <strong>${escapeHtml(matched?.nom || 'la matière')}</strong> en tête de liste.</p>`
        + `<p style="margin:0;color:#475569;font-size:12px">Ordre actuel : ${escapeHtml(subjects.map(m => m.nom || m.name || '').filter(Boolean).join(' · ') || '—')}</p>`,
      fields: matched && !matched.virtual ? [] : [{ name: 'subject', label: 'Matière', type: 'select', value: '', options: subjectOptions(data) }],
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        if (!cls) throw new Error('Classe introuvable.');
        const id = matched && !matched.virtual ? matched.id : String(values.subject || '');
        const target = subjects.find(m => String(m.id) === String(id));
        if (!target) throw new Error('Choisissez une matière.');
        const ordered = [target, ...subjects.filter(m => String(m.id) !== String(id))];
        try { await persistSubjectOrder(supabase(), cls.id, ordered); } catch (error) {
          throw new Error(error?.message || String(error));
        }
        refresh('matieres');
        return { html: `✅ Matière <strong>${escapeHtml(target.nom || target.name || '')}</strong> placée en tête.` };
      }
    };
  }

  /* --------------------------- Notes --------------------------- */

  function buildNoteCard(data, entry = {}) {
    const cls = classOf(data);
    const classId = cls?.id || '';
    const poolStudents = (data.students || []).filter(s => !classId || !studentClassId(s) || studentClassId(s) === String(classId));
    const matchedStudent = entry.studentId
      ? (data.students || []).find(s => studentIdOf(s) === String(entry.studentId))
      : findStudentInText(entry.studentName || entry.text || '', data, classId);
    const matchedSubject = entry.subjectId
      ? (data.matieres || []).find(m => String(m.id) === String(entry.subjectId))
      : findSubjectInText(entry.subjectName || entry.text || '', data, classId);
    const term = Number(entry.term) >= 1 && Number(entry.term) <= 3 ? Number(entry.term) : parseTerm(entry.text || '', 1);
    const subjectList = (data.matieres || []).filter(m => !classId || !String(m.class_id || m.classe_id || '') || String(m.class_id || m.classe_id || '') === String(classId));
    const subjectsForSelect = subjectList.length ? subjectList : (data.matieres || []);
    const existing = matchedStudent && matchedSubject && !matchedSubject.virtual
      ? (data.notes || []).find(n => noteStudentId(n) === studentIdOf(matchedStudent)
        && noteMatchesSubject(n, matchedSubject)
        && (noteTerm(n) == null || noteTerm(n) === term))
      : null;
    const oldVal = existing ? noteValue(existing) : null;
    const newVal = Number.isFinite(Number(entry.note)) ? Number(entry.note) : '';

    const fields = [];
    fields.push(...studentFields(data, { pool: poolStudents, value: matchedStudent ? studentIdOf(matchedStudent) : (entry.studentId || '') }));
    fields.push({
      name: 'subject', label: 'Matière', type: 'select',
      value: matchedSubject && !matchedSubject.virtual ? matchedSubject.id : '',
      options: [{ value: '', label: subjectsForSelect.length ? '— Choisir une matière —' : 'Aucune matière (ajoutez-en d’abord)' },
        ...subjectsForSelect.map(m => ({ value: m.id, label: m.nom || m.name || 'Matière' }))]
    });
    fields.push(
      { name: 'note', label: 'Note', type: 'number', value: newVal, min: 0, step: 0.01, required: true },
      { name: 'term', label: 'Trimestre', type: 'select', value: String(term), options: [1, 2, 3].map(t => ({ value: String(t), label: `Trimestre ${t}` })) }
    );

    const studentLabel = matchedStudent ? studentNameOf(matchedStudent) : 'Élève à choisir';
    const subjectLabel = matchedSubject && !matchedSubject.virtual ? (matchedSubject.nom || matchedSubject.name) : 'Matière à choisir';
    return {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      tone: 'info',
      title: `✍️ Note — ${studentLabel} · ${subjectLabel}`,
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">${escapeHtml(studentLabel)} — <strong>${escapeHtml(subjectLabel)}</strong> · Trimestre ${term}</p>`
        + `<p style="margin:0 0 4px;font-size:14px"><strong>${existing ? `Ancienne note : ${escapeHtml(formatDecimal2(oldVal))}` : 'Aucune note existante'}</strong> → <strong style="color:#16a34a">Nouvelle note : ${newVal === '' ? 'à saisir' : escapeHtml(formatDecimal2(newVal))}</strong></p>`
        + `<p style="margin:0;color:#64748b;font-size:12px">La note est enregistrée avec votre identifiant (recorded_by).</p>`,
      fields,
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const client = supabase();
        const idStudent = String(values.student || '') || (matchedStudent ? studentIdOf(matchedStudent) : '');
        const student = (data.students || []).find(s => studentIdOf(s) === idStudent);
        if (!student) throw new Error('Choisissez un élève.');
        const subjId = String(values.subject || '') || (matchedSubject && !matchedSubject.virtual ? matchedSubject.id : '');
        const subject = (data.matieres || []).find(m => String(m.id) === subjId);
        if (!subject) throw new Error('Choisissez une matière.');
        const noteNum = Number(String(values.note).replace(',', '.'));
        if (!Number.isFinite(noteNum) || noteNum < 0) throw new Error('Note invalide.');
        const bareme = Number(subject.bareme) > 0 ? Number(subject.bareme) : 10;
        if (noteNum > bareme) throw new Error(`La note ne peut pas dépasser le barème (${bareme}).`);
        const termVal = Number(values.term) || term;
        const existingNow = (data.notes || []).find(n => noteStudentId(n) === idStudent
          && noteMatchesSubject(n, subject) && (noteTerm(n) == null || noteTerm(n) === termVal));
        const cols = await detectColumns(client, 'notes');
        const shape = detectNoteShape(Array.isArray(cols) && cols.length ? [Object.fromEntries(cols.map(k => [k, null]))] : data.notes);
        const classIdVal = studentClassId(student) || classOf(data)?.id || null;
        const nowISO = new Date().toISOString();
        const base = {
          [shape.eleveCol]: idStudent,
          [shape.matiereCol]: subject.id,
          [shape.noteCol]: noteNum,
          [shape.termCol]: termVal,
          recorded_by: state.user?.id || state.profile?.id || null
        };
        const extras = {};
        if (shape.has('eleve_id')) extras.eleve_id = idStudent;
        if (shape.has('student_id')) extras.student_id = idStudent;
        if (shape.has('matiere_id')) extras.matiere_id = subject.id;
        if (shape.has('subject_id')) extras.subject_id = subject.id;
        if (shape.has('note')) extras.note = noteNum;
        if (shape.has('valeur')) extras.valeur = noteNum;
        if (shape.has('score')) extras.score = noteNum;
        if (shape.has('trimestre')) extras.trimestre = termVal;
        if (shape.has('term')) extras.term = termVal;
        if (shape.has('trimester')) extras.trimester = termVal;
        if (shape.has('class_id') && classIdVal) extras.class_id = classIdVal;
        if (shape.has('classe_id') && classIdVal) extras.classe_id = classIdVal;
        if (shape.has('bareme')) extras.bareme = bareme;
        if (shape.has('updated_at')) extras.updated_at = nowISO;
        if (existingNow && existingNow.id) {
          const updatePayload = filterPayload(cols, { ...base, ...extras });
          // ne modifier que les colonnes utiles
          const slim = {};
          ['note', 'valeur', 'score', 'updated_at', 'trimestre', 'term', 'trimester'].forEach(k => {
            if (Object.prototype.hasOwnProperty.call(updatePayload, k)) slim[k] = updatePayload[k];
          });
          if (!Object.keys(slim).length) slim[shape.noteCol] = noteNum;
          const { error } = await client.from('notes').update(slim).eq('id', existingNow.id);
          if (error) throw new Error(error.message || String(error));
        } else {
          const payload = filterPayload(cols, { ...base, ...extras });
          let res = await client.from('notes').insert(payload);
          if (res.error) {
            const fallback = filterPayload(cols, {
              eleve_id: idStudent, student_id: idStudent, matiere_id: subject.id, subject_id: subject.id,
              note: noteNum, valeur: noteNum, score: noteNum, trimestre: termVal, term: termVal,
              class_id: classIdVal, classe_id: classIdVal, bareme, recorded_by: base.recorded_by
            });
            res = await client.from('notes').insert(fallback);
          }
          if (res.error) throw new Error(res.error.message || String(res.error));
        }
        refresh('notes');
        return { html: `✅ Note enregistrée : <strong>${escapeHtml(studentNameOf(student))}</strong> — ${escapeHtml(subject.nom || subject.name || '')} · T${termVal} : ${existingNow ? `${escapeHtml(formatDecimal2(noteValue(existingNow)))} → ` : ''}<strong>${escapeHtml(formatDecimal2(noteNum))}</strong>.` };
      }
    };
  }

  /* --------------------------- Présences / Registre --------------------------- */

  function buildAttendanceCard(data, parsed = {}) {
    const cls = classOf(data);
    const classId = cls?.id || '';
    const pool = (data.students || []).filter(s => !classId || !studentClassId(s) || studentClassId(s) === String(classId));
    const matched = findStudentInText(parsed.text || '', data, classId);
    const date = parsed.date || dateFromText(normalizeText(parsed.text || ''));
    const n = normalizeText(parsed.text || '');
    let demi = parsed.demi || 'M';
    if (parsed.text) {
      if (/\b(soir|apres midi|apresmidi|S)\b/.test(n) && !/matin/.test(n)) demi = 'S';
      else if (/\b(journee|toute la journee|toute|matin et soir|M et S)\b/.test(n)) demi = 'J';
      else if (/matin/.test(n)) demi = 'M';
    }
    const absent = parsed.absent !== false;
    const fields = [];
    fields.push(...studentFields(data, { pool, value: matched ? studentIdOf(matched) : (parsed.studentId || '') }));
    fields.push(
      { name: 'date', label: 'Date', type: 'date', value: date },
      { name: 'demi', label: 'Période', type: 'select', value: demi === 'J' ? 'J' : (demi === 'S' ? 'S' : 'M'), options: [{ value: 'M', label: 'Matin' }, { value: 'S', label: 'Soir' }, { value: 'J', label: 'Journée' }] },
      { name: 'statut', label: 'Statut', type: 'select', value: absent ? 'A' : 'P', options: [{ value: 'A', label: 'Absent' }, { value: 'P', label: 'Présent' }] }
    );
    return {
      id: `att-${Date.now()}`,
      tone: absent ? 'warn' : 'info',
      title: `📅 ${absent ? 'Marquer absent' : 'Marquer présent'}${matched ? ` — ${studentNameOf(matched)}` : ''}`,
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">${matched ? `<strong>${escapeHtml(studentNameOf(matched))}</strong>` : 'Élève à choisir'} — ${escapeHtml(cls ? classLabel(cls) : 'classe à choisir')} · ${escapeHtml(date)} · ${demi === 'J' ? 'Journée' : demi === 'S' ? 'Soir' : 'Matin'}.</p>`
        + `<p style="margin:0;color:#64748b;font-size:12px">Le registre utilise le format d’absence par demi-journée. Mercredi : matin uniquement.</p>`,
      fields,
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const client = supabase();
        const idStudent = String(values.student || '') || (matched ? studentIdOf(matched) : '');
        const student = (data.students || []).find(s => studentIdOf(s) === idStudent);
        if (!student) throw new Error('Choisissez un élève.');
        const targetClassId = studentClassId(student) || classId || classOf(data)?.id;
        if (!targetClassId) throw new Error('Classe introuvable.');
        const day = String(values.date || date);
        const period = String(values.demi || demi);
        const d = new Date(`${day}T00:00:00`);
        const isWednesday = d.getDay() === 3;
        const demis = period === 'J' ? (isWednesday ? ['M'] : ['M', 'S']) : [period === 'S' ? 'S' : 'M'];
        const moisd = monthNameForDate(day);
        const schoolIdVal = student.school_id || cls?.school_id || state.profile?.school_id || state.profile?.ecole_id || null;
        const isAbsent = String(values.statut || (absent ? 'A' : 'P')) === 'A';
        for (const dm of demis) {
          if (dm === 'S' && isWednesday) continue;
          try {
            await client.from('presences').delete()
              .eq('eleve_id', idStudent).eq('date_jour', day).eq('demi_journee', dm);
          } catch (_) {
            try { await client.from('presences').delete().eq('student_id', idStudent).eq('date_jour', day).eq('demi_journee', dm); } catch (__) {}
          }
          if (isAbsent) {
            const payload = {
              classe_id: targetClassId, class_id: targetClassId, ecole_id: schoolIdVal,
              eleve_id: idStudent, student_id: idStudent, date_jour: day, demi_journee: dm, statut: 'A', mois: moisd
            };
            const cols = await detectColumns(client, 'presences');
            const res = await client.from('presences').insert(filterPayload(cols, payload));
            if (res.error) throw new Error(res.error.message || String(res.error));
          }
        }
        refresh('presences');
        return { html: `✅ <strong>${escapeHtml(studentNameOf(student))}</strong> — ${isAbsent ? 'absent' : 'présent'} le ${escapeHtml(day)} (${demis.map(dm => dm === 'M' ? 'matin' : 'soir').join(' et ')}).` };
      }
    };
  }

  function buildCloseMonthCard(data, parsed = {}) {
    const cls = classOf(data);
    const today = todayISO();
    const nText = normalizeText(parsed.text || '');
    const monthNames = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
    let monthName = monthNameForDate(today);
    monthNames.forEach((m, i) => {
      if (new RegExp(`\\b${m}\\b`).test(nText)) monthName = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][i];
    });
    return {
      id: `cloture-${Date.now()}`,
      tone: 'danger',
      title: '🛑 Clôturer le mois — Registre d’appel',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px;color:#b91c1c"><strong>Clôture du mois de ${escapeHtml(monthName)}</strong>${cls ? ` — ${escapeHtml(classLabel(cls))}` : ''}.</p><p style="margin:0;color:#475569;font-size:12px">Le registre du mois passera en lecture seule (mois clôturé).</p>`,
      fields: [
        ...(cls ? [] : [classSelectField(data, '')]),
        { name: 'mois', label: 'Mois', type: 'text', value: monthName, required: true }
      ],
      confirmLabel: '✅ Confirmer la clôture',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const client = supabase();
        const targetClass = cls || (data.classes || []).find(c => String(c.id) === String(values.class));
        if (!targetClass) throw new Error('Choisissez une classe.');
        const mois = String(values.mois || monthName).trim();
        const { data: existing } = await client.from('registre_configs').select('*').eq('classe_id', targetClass.id).eq('mois', mois).limit(1);
        const row = existing && existing[0];
        const jours = Array.isArray(row?.jours_valides) ? row.jours_valides : [];
        const demi = sumHalfDays(jours);
        let error;
        if (row) {
          ({ error } = await client.from('registre_configs').update({ mois_cloture: true, jours_valides: jours, nb_demi_journees: demi }).eq('id', row.id));
        } else {
          ({ error } = await client.from('registre_configs').insert({ classe_id: targetClass.id, mois, mois_cloture: true, jours_valides: jours, nb_demi_journees: demi }));
        }
        if (error) throw new Error(error.message || String(error));
        refresh('registre_configs');
        return { html: `✅ Mois de <strong>${escapeHtml(mois)}</strong> clôturé${targetClass ? ` pour ${escapeHtml(classLabel(targetClass))}` : ''}.` };
      }
    };
  }

  function buildVisaCard(data, parsed = {}) {
    const cls = classOf(data);
    const profile = state.realProfile || state.profile || {};
    const role = profile.role || '';
    const nText = normalizeText(parsed.text || '');
    let monthName = monthNameForDate(todayISO());
    const monthNames = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
    monthNames.forEach((m, i) => {
      if (new RegExp(`\\b${m}\\b`).test(nText)) monthName = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][i];
    });
    return {
      id: `visa-${Date.now()}`,
      tone: 'warn',
      title: '🖋️ Viser le registre / l’arrêt mensuel',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">Visa du mois de <strong>${escapeHtml(monthName)}</strong>${cls ? ` — ${escapeHtml(classLabel(cls))}` : ''}.</p><p style="margin:0;color:#475569;font-size:12px">Le visa est signé avec votre profil (${escapeHtml(profile.full_name || role || '')}).</p>`,
      fields: [
        ...(cls ? [] : [classSelectField(data, '')]),
        { name: 'mois', label: 'Mois', type: 'text', value: monthName, required: true }
      ],
      confirmLabel: '✅ Confirmer le visa',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        if (!/directeur|encadreur|chef_ceb/i.test(role)) throw new Error('Le visa est réservé au Directeur, à l’Encadreur ou au Chef de la CEB.');
        const client = supabase();
        const targetClass = cls || (data.classes || []).find(c => String(c.id) === String(values.class));
        if (!targetClass) throw new Error('Choisissez une classe.');
        const mois = String(values.mois || monthName).trim();
        const stampDate = formatVisaStampDate();
        const name = profile.full_name || '';
        const sig = signatureUrlForProfile(profile);
        const isEncadreur = /encadreur/i.test(role);
        const payload = isEncadreur
          ? { visa_encadreur: `Visé par l’Encadreur : ${name} le ${stampDate}`, visa_encadreur_date: stampDate, visa_encadreur_nom: name, visa_encadreur_signature: sig }
          : { visa_directeur: `Visé par le Directeur : ${name} le ${stampDate}`, visa_directeur_date: stampDate, visa_directeur_nom: name, visa_directeur_signature: sig };
        const { data: existing, error: findError } = await client.from('registre_configs').select('*').eq('classe_id', targetClass.id).eq('mois', mois).limit(1);
        if (findError) throw new Error(findError.message || String(findError));
        let error;
        if (existing && existing[0]) {
          ({ error } = await client.from('registre_configs').update(payload).eq('id', existing[0].id));
        } else {
          ({ error } = await client.from('registre_configs').insert({ classe_id: targetClass.id, mois, ...payload }));
        }
        if (error) throw new Error(error.message || String(error));
        refresh('registre_configs');
        return { html: `✅ Arrêt du mois de <strong>${escapeHtml(mois)}</strong> visé.` };
      }
    };
  }

  function buildAgentPresenceCard(data, parsed = {}) {
    const profile = state.realProfile || state.profile || {};
    const selfId = String(state.user?.id || profile.id || '');
    const schoolId = profile.school_id || profile.ecole_id || state.ecole?.id || '';
    const agents = (data.profiles || []).filter(p => {
      if (!p || !p.id) return false;
      if (String(p.id) === selfId) return false;
      const role = String(p.role || '').toLowerCase();
      if (['super_admin', 'admin'].includes(role) || p.is_admin === true) return false;
      if (schoolId && String(p.school_id || p.ecole_id || '') && String(p.school_id || p.ecole_id) !== String(schoolId)) return false;
      return true;
    }).map(p => ({
      id: String(p.id),
      name: p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ') || p.identifiant || 'Agent',
      role: p.role || ''
    }));
    const n = normalizeText(parsed.text || '');
    const isAbsent = /(absent|absence|pas present|indisponible)/.test(n) && !/present\b/.test(n.replace(/pas present/g, ''));
    const date = dateFromText(n);
    const matched = agents.find(a => {
      const tokens = tokenize(a.name).filter(t => t.length > 1);
      return tokens.length && tokens.every(t => n.split(' ').some(q => q === t || tokenSimilarity(q, t) >= 0.86));
    });
    const name = matched?.name || '';
    if (!agents.length) {
      return { id: `agentpres-${Date.now()}`, tone: 'info', title: '👥 Présence des agents', context: contextCardLine(state), html: '<p style="margin:0;color:#64748b">Aucun agent trouvé pour votre école (le directeur lui-même est exclu).</p>', fields: [], confirmLabel: '✅ Confirmer', cancelLabel: '❌ Annuler', onConfirm: async () => { throw new Error('Aucun agent disponible.'); } };
    }
    return {
      id: `agentpres-${Date.now()}`,
      tone: isAbsent ? 'warn' : 'info',
      title: '👥 Présence des agents',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">Enregistrer la présence des agents de l’école (directeur exclu).</p><p style="margin:0;color:#64748b;font-size:12px">Date : ${escapeHtml(date)}.</p>`,
      fields: [
        { name: 'agent', label: 'Agent', type: 'select', value: matched?.id || '', options: [{ value: '', label: '— Choisir un agent —' }, ...agents.map(a => ({ value: a.id, label: `${a.name}${a.role ? ' — ' + a.role : ''}` }))] },
        { name: 'date', label: 'Date', type: 'date', value: date },
        { name: 'present', label: 'Statut', type: 'select', value: isAbsent ? 'absent' : 'present', options: [{ value: 'present', label: 'Présent' }, { value: 'absent', label: 'Absent' }] },
        { name: 'observation', label: 'Observation', type: 'text', value: parsed.note || '' }
      ],
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        if (!/directeur/i.test(profile.role || '') && !/super_admin|chef_ceb/i.test(profile.role || '')) {
          throw new Error('La présence des agents est enregistrée par le Directeur.');
        }
        const client = supabase();
        const agent = agents.find(a => String(a.id) === String(values.agent));
        if (!agent) throw new Error('Choisissez un agent.');
        if (agent.id === selfId) throw new Error('Le directeur ne peut pas marquer sa propre présence.');
        const day = String(values.date || date);
        const school = (data.schools || []).find(s => String(s.id) === String(schoolId));
        const payload = {
          ecole_id: schoolId || null,
          ecole_nom: school?.name || state.ecole?.name || profile.ecole_nom || '',
          agent_id: agent.id,
          date_jour: day,
          mois: monthNameForDate(day),
          present: values.present !== 'absent',
          observation: String(values.observation || '')
        };
        const cols = await detectColumns(client, 'presences_agents');
        const { error } = await client.from('presences_agents').upsert(filterPayload(cols, payload), { onConflict: 'agent_id,date_jour' });
        if (error) throw new Error(error.message || String(error));
        refresh('presences_agents');
        return { html: `✅ ${escapeHtml(agent.name)} marqué <strong>${payload.present ? 'présent' : 'absent'}</strong> le ${escapeHtml(day)}.` };
      }
    };
  }

  /* --------------------------- Fin d'année / PAI --------------------------- */

  function buildFinAnneeCard(data, parsed = {}) {
    const cls = classOf(data);
    const classId = cls?.id || '';
    const pool = (data.students || []).filter(s => !classId || !studentClassId(s) || studentClassId(s) === String(classId));
    const matched = findStudentInText(parsed.text || '', data, classId);
    const n = normalizeText(parsed.text || '');
    let decision = 'Passe';
    if (/redoubl/.test(n)) decision = 'Redouble';
    else if (/abandon/.test(n)) decision = 'Abandon';
    else if (/decede|deces/.test(n)) decision = 'Décédé';
    else if (/cepd/.test(n) || /admis au cepd/.test(n)) decision = 'Admis au CEPD';
    return {
      id: `finannee-${Date.now()}`,
      tone: 'info',
      title: '🎓 Décision de fin d’année',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">Enregistrer la décision du conseil${matched ? ` pour <strong>${escapeHtml(studentNameOf(matched))}</strong>` : ''}.</p><p style="margin:0;color:#64748b;font-size:12px">Année scolaire : ${escapeHtml(state.activeSchoolYear || '—')}.</p>`,
      fields: [
        ...(matched ? [] : [studentFields(data, { pool, value: parsed.studentId || '' })]),
        { name: 'decision', label: 'Décision', type: 'select', value: decision, options: FIN_ANNEE_DECISIONS.map(d => ({ value: d, label: d })) }
      ],
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const targetClass = cls || classOf(data);
        if (!targetClass) throw new Error('Classe introuvable.');
        const idStudent = matched ? studentIdOf(matched) : String(values.student || '');
        const student = (data.students || []).find(s => studentIdOf(s) === idStudent);
        if (!student) throw new Error('Choisissez un élève.');
        const decisionVal = String(values.decision || decision);
        const year = state.activeSchoolYear || '';
        const client = supabase();
        const existing = await loadCouncilDecisions(client, targetClass.id, year);
        const decisions = { ...(existing || {}) };
        decisions[idStudent] = decisionVal;
        const ok = await saveCouncilDecisions(client, { classId: targetClass.id, schoolYear: year, decisions });
        if (!ok) throw new Error('Synchronisation de la décision impossible (table fin_annee_decisions indisponible).');
        refresh('fin_annee_decisions');
        return { html: `✅ Décision <strong>${escapeHtml(decisionVal)}</strong> enregistrée pour <strong>${escapeHtml(studentNameOf(student))}</strong>.` };
      }
    };
  }

  function buildPaiCard(data, parsed = {}) {
    const cls = classOf(data);
    const term = parseTerm(parsed.text || '', 1);
    const n = normalizeText(parsed.text || '');
    const decision = /redoubl/.test(n) ? 'Redouble' : (/abandon/.test(n) ? 'Abandon' : 'Poursuivre');
    return {
      id: `pai-${Date.now()}`,
      tone: 'info',
      title: '📋 Enregistrer le PAI',
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">Plan d’Action Individuel — trimestre <strong>${term}</strong>${cls ? ` · ${escapeHtml(classLabel(cls))}` : ''}.</p><p style="margin:0;color:#64748b;font-size:12px">Les champs sont modifiables ; l’enregistrement utilise la table pai (upsert par classe + trimestre).</p>`,
      fields: [
        { name: 'trimestre', label: 'Trimestre', type: 'select', value: String(term), options: [1, 2, 3].map(t => ({ value: String(t), label: `Trimestre ${t}` })) },
        { name: 'discipline', label: 'Discipline visée', type: 'text', value: parsed.discipline || '' },
        { name: 'taux_depart', label: 'Taux de début d’année (%)', type: 'number', value: parsed.tauxDepart ?? '', min: 0, max: 100, step: 0.01 },
        { name: 'taux_trimestre', label: 'Taux du trimestre (%)', type: 'number', value: parsed.tauxTrimestre ?? '', min: 0, max: 100, step: 0.01 },
        { name: 'decision', label: 'Décision', type: 'select', value: decision, options: ['Poursuivre', 'Redouble', 'Abandon'].map(v => ({ value: v, label: v })) },
        { name: 'difficultes', label: 'Difficultés', type: 'textarea', value: '' },
        { name: 'suggestions', label: 'Suggestions', type: 'textarea', value: '' }
      ],
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const targetClass = cls || classOf(data);
        if (!targetClass) throw new Error('Classe introuvable.');
        const client = supabase();
        const termVal = Number(values.trimestre) || term;
        const profile = state.profile || {};
        const schoolId = targetClass.school_id || profile.school_id || profile.ecole_id || null;
        const tauxDepart = values.taux_depart === '' ? null : Number(values.taux_depart);
        const tauxTrim = values.taux_trimestre === '' ? null : Number(values.taux_trimestre);
        const ecart = (tauxDepart != null && tauxTrim != null) ? Math.round((tauxTrim - tauxDepart) * 100) / 100 : null;
        const record = {
          classe_id: targetClass.id, ecole_id: schoolId, trimestre: termVal,
          discipline: String(values.discipline || '').trim(),
          taux_depart: Number.isFinite(tauxDepart) ? tauxDepart : null,
          taux_trimestre: Number.isFinite(tauxTrim) ? tauxTrim : null,
          ecart,
          decision: String(values.decision || 'Poursuivre'),
          difficultes: String(values.difficultes || ''),
          suggestions: String(values.suggestions || '')
        };
        try {
          await savePaiRecord(client, record);
        } catch (error) {
          throw new Error(error?.message || String(error));
        }
        refresh('pai');
        return { html: `✅ PAI du trimestre <strong>${termVal}</strong> enregistré${targetClass ? ` pour ${escapeHtml(classLabel(targetClass))}` : ''}.` };
      }
    };
  }

  /* --------------------------- Exports / Paramètres --------------------------- */

  function detectExportFormat(text) {
    const n = normalizeText(text);
    if (/excel|xlsx|tableur|classeur/.test(n)) return { key: 'excel', words: ['excel', 'xlsx', 'tableur', 'classeur'] };
    if (/word|docx|texte/.test(n)) return { key: 'word', words: ['word', 'docx'] };
    if (/imprim|print/.test(n)) return { key: 'print', words: ['imprim', 'print'] };
    if (/partag|share|whatsapp/.test(n)) return { key: 'share', words: ['partag', 'share'] };
    if (/apercu|previsual|preview/.test(n)) return { key: 'preview', words: ['apercu', 'previsual', 'preview'] };
    if (/pdf/.test(n)) return { key: 'pdf', words: ['pdf'] };
    return { key: 'export', words: ['export', 'telecharg', 'exporter'] };
  }

  function findExportAction(format, viewHint) {
    const items = scanDomActions(document).filter(i => !i.critical || /export|imprim|partag|apercu|pdf|excel|word/i.test(i.label));
    const words = format.words;
    const matchScore = item => {
      const n = normKey(item.label);
      const hasFormat = words.some(w => n.includes(w));
      const hasExport = /(export|telecharg|imprim|partag|apercu|pdf|excel|word)/.test(n);
      if (!hasFormat && !(format.key === 'export' && hasExport)) return 0;
      let score = hasFormat ? 2 : 0;
      if (hasExport) score += 1;
      if (viewHint && item.visible) score += 0.5;
      return score;
    };
    return items.map(i => ({ item: i, score: matchScore(i) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score)[0]?.item || null;
  }

  async function triggerExport(text, viewHint = '') {
    const format = detectExportFormat(text);
    let item = findExportAction(format, viewHint);
    if (!item && viewHint) {
      await navigateTo(viewHint);
      await wait(500);
      item = await waitForAction(i => {
        const n = normKey(i.label);
        const hasFormat = format.words.some(w => n.includes(w));
        return hasFormat && /(export|telecharg|imprim|partag|pdf|excel|word|apercu)/.test(n);
      }, 1800);
    }
    if (!item) {
      return { html: `Je n’ai pas trouvé de bouton ${escapeHtml(format.key.toUpperCase())} sur cet écran. Ouvrez la page du document à exporter (par exemple « cahier de notes », « bulletins », « registre ») puis redemandez « exporter en ${escapeHtml(format.key)} ».` };
    }
    const ok = clickItem(item);
    if (!ok) return { html: `Le bouton « ${escapeHtml(item.label)} » est présent mais n’a pas pu être déclenché.` };
    return { html: `📤 Export déclenché : <strong>${escapeHtml(item.label)}</strong>. Le téléchargement / l’aperçu s’ouvre dans l’application.` };
  }

  async function openModal(actionName) {
    const selector = actionName === 'backup' ? '[data-action="quick-backup"]' : '[data-action="open-settings"]';
    let el = Array.from(document.querySelectorAll(selector)).find(e => !e.closest('#educ-agent-root') && isVisible(e))
      || document.querySelector(selector);
    if (!el) {
      await wait(400);
      el = Array.from(document.querySelectorAll(selector)).find(e => !e.closest('#educ-agent-root'));
    }
    if (!el) return { html: `Le bouton « ${actionName === 'backup' ? 'Sauvegarder mes données' : 'Paramètres'} » n’est pas disponible sur cet écran.` };
    el.click();
    return { html: actionName === 'backup' ? '☁️ Fenêtre de sauvegarde ouverte.' : '⚙️ Paramètres ouverts.' };
  }

  /** Déclenche une entrée de bouton scannée (avec carte si critique). */
  function performDomAction(item, options = {}) {
    if (!item) return { html: 'Action introuvable.' };
    if (item.critical) return { cards: [actionCardFor(item, options)] };
    const clicked = clickItem(item);
    if (!clicked) return { html: `Le bouton « ${escapeHtml(item.label || '')} » n’a pas pu être déclenché.` };
    return { html: `✅ Action déclenchée : <strong>${escapeHtml(item.label || item.action || '')}</strong>.` };
  }

  /* --------------------------- Trimestre / Cahier classé --------------------------- */

  const MONTHS_FR = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

  function isoLocalDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function workdayISO(value) {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? new Date(`${value}T00:00:00`) : new Date();
    if (Number.isNaN(base.getTime())) return todayISO();
    const wd = base.getDay();
    if (wd === 6) base.setDate(base.getDate() - 1);
    else if (wd === 0) base.setDate(base.getDate() - 2);
    return isoLocalDate(base);
  }

  /** Sélectionne un trimestre partout : localStorage, boutons .term-btn et listes déroulantes. */
  async function applyTerm(term) {
    const t = Number(term);
    if (![1, 2, 3].includes(t)) return false;
    try { localStorage.setItem('bagre_active_trimestre', String(t)); } catch (_) {}
    const terms = Array.from(document.querySelectorAll('.term-btn[data-term]'))
      .filter(el => !el.closest('#educ-agent-root') && String(el.dataset.term) === String(t) && isVisible(el));
    if (terms.length) {
      terms[0].click();
      await wait(650);
    }
    const selects = Array.from(document.querySelectorAll('select')).filter(sel => {
      if (sel.closest('#educ-agent-root')) return false;
      if (sel.id === 'termSelect' || /(term|trimestre)/i.test(sel.id || '') || /trimestre/i.test(sel.getAttribute('aria-label') || '')) return true;
      return Array.from(sel.options || []).some(o => /^(?:[123](?:er|e|eme)?\s+)?trimestre\s*[123]$|^[123](?:er|e)\s+trimestre$/i.test(String(o.textContent || '').trim()));
    });
    let changed = false;
    selects.forEach(sel => {
      if (!isVisible(sel)) return;
      if (!Array.from(sel.options || []).some(o => String(o.value) === String(t))) return;
      if (String(sel.value) !== String(t)) {
        sel.value = String(t);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        changed = true;
      }
    });
    if (changed) await wait(500);
    return true;
  }

  /** Ouvre le cahier de notes, sélectionne le trimestre et déclenche le cahier classé. */
  async function openRankedNotes(term) {
    const ok = await navigateTo('notes');
    await wait(550);
    if (!ok) return { ok: false, clicked: false };
    if (term) await applyTerm(term);
    await wait(300);
    const item = await waitForAction(a => a.action === 'preview-notes-ranked', 2000)
      || { action: 'preview-notes-ranked', label: 'Cahier classé' };
    const clicked = clickItem(item);
    if (clicked) await wait(700);
    return { ok: true, clicked };
  }

  /** Ouvre la proposition de fin d'année (et l'aperçu si demandé). */
  async function openProposition(withPreview = false) {
    const ok = await navigateTo('proposition');
    await wait(650);
    if (!ok) return { ok: false, preview: false };
    let preview = false;
    if (withPreview) {
      const titBtn = await waitForAction(a => a.action === 'preview-prop', 1200);
      if (titBtn) {
        preview = clickItem(titBtn);
      } else {
        const dirBtn = document.querySelector('#dirPropPreviewBtn');
        if (dirBtn) { dirBtn.click(); preview = true; }
      }
      if (preview) await wait(450);
    }
    return { ok: true, preview };
  }

  /** Mode redoublement : pré-coche les élèves puis carte de confirmation pour valider. */
  async function buildRedoublerFlow(targets, data, parsed = {}) {
    const list = Array.isArray(targets) ? targets.filter(Boolean) : [];
    if (!list.length) return { html: '🔁 Précisez le ou les élèves à faire redoubler (numéro, prénom ou nom complet).' };
    const cls = classOf(data);
    const navOk = await navigateTo('proposition');
    await wait(700);
    if (!navOk) return { html: '⛔ Impossible d’ouvrir la proposition de fin d’année.' };
    const toggle = await waitForAction(a => a.action === 'toggle-redoubler', 1400);
    if (toggle) {
      clickItem(toggle);
      await wait(550);
    }
    const checks = Array.from(document.querySelectorAll('.prop-redoubler-check'));
    if (!checks.length) {
      return { html: '⛔ Le mode redoublement n’est pas disponible sur cet écran. Seul le titulaire (ou un directeur basculé en mode classe) peut modifier la décision du conseil.' };
    }
    const targetIds = new Set(list.map(studentIdOf));
    let found = 0;
    checks.forEach(box => {
      const id = String(box.dataset.redoublerId || '');
      if (targetIds.has(id)) { box.checked = true; found += 1; }
    });
    const ordered = studentOrderList(data, cls?.id || '');
    const orderMap = new Map(ordered.map((s, i) => [studentIdOf(s), i + 1]));
    const missing = list.filter(s => !document.querySelector(`.prop-redoubler-check[data-redoubler-id="${studentIdOf(s)}"]`));
    return {
      cards: [{
        id: `redoubler-${Date.now()}`,
        tone: 'warn',
        title: '🔁 Redoublement — décision du conseil',
        context: contextCardLine(state),
        html: `<p style="margin:0 0 4px">Pré-cocher comme <strong>redoublant</strong> :</p>`
          + `<ul style="margin:6px 0 6px 18px;padding:0">${list.map(s => `<li><strong>${escapeHtml(studentNameOf(s))}</strong>${orderMap.get(studentIdOf(s)) ? ` — n° ${orderMap.get(studentIdOf(s))}` : ''}</li>`).join('')}</ul>`
          + (missing.length ? `<p style="margin:0 0 4px;color:#b91c1c;font-size:12px">${missing.length} élève(s) introuvable(s) dans la liste de la proposition (vérifiez la classe).</p>` : '')
          + `<p style="margin:0;color:#475569;font-size:12px">La validation déclenche le bouton <strong>Valider la décision du conseil</strong> de l’écran.</p>`,
        fields: [],
        confirmLabel: '✅ Valider la décision du conseil',
        cancelLabel: '❌ Annuler',
        onConfirm: async () => {
          const blocked = guardWrite();
          if (blocked) throw new Error(blocked);
          const validate = scanDomActions(document).find(a => a.action === 'validate-redoubler')
            || (document.querySelector('[data-action="validate-redoubler"]') ? { action: 'validate-redoubler', label: 'Valider la décision du conseil' } : null);
          if (!validate) throw new Error('Bouton « Valider la décision du conseil » introuvable. Ouvrez la proposition de fin d’année puis réessayez.');
          clickItem(validate);
          await wait(1200);
          refresh('fin_annee_decisions');
          const status = document.querySelector('#conseilDecisionStatus');
          return { html: `✅ Décision du conseil envoyée : <strong>${found || list.length}</strong> redoublant(s) validé(s)${status?.textContent ? ` — ${escapeHtml(status.textContent)}` : ''}.` };
        }
      }]
    };
  }

  /* --------------------------- Absences multi-élèves --------------------------- */

  function buildAttendanceGroupCard(data, parsed = {}) {
    const cls = classOf(data);
    const targets = Array.isArray(parsed.students) ? parsed.students.filter(Boolean) : [];
    const n = normalizeText(parsed.text || '');
    const day = workdayISO(parsed.date || dateFromText(n));
    let periods = parsed.periods;
    if (!periods) {
      if (/\bsoir\b/.test(n) && !/matin/.test(n)) periods = ['S'];
      else if (/\b(journee|toute la journee|toute|matin et soir|jour)\b/.test(n)) periods = ['M', 'S'];
      else periods = ['M'];
    }
    const absent = parsed.absent !== false;
    const ordered = studentOrderList(data, cls?.id || '');
    const orderMap = new Map(ordered.map((s, i) => [studentIdOf(s), i + 1]));
    const periodLabel = p => (p.includes('M') && p.includes('S')) ? 'Journée (matin et soir)' : (p.includes('S') ? 'Soir' : 'Matin');
    return {
      id: `attgroup-${Date.now()}`,
      tone: absent ? 'warn' : 'info',
      title: `📅 ${absent ? 'Absences groupées' : 'Présences groupées'} — ${targets.length} élève(s)`,
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px"><strong>${escapeHtml(cls ? classLabel(cls) : 'Classe')}</strong> — ${escapeHtml(periodLabel(periods))} · ${targets.length} élève(s).</p>`
        + `<ul style="margin:6px 0 6px 18px;padding:0">${targets.map(s => `<li><strong>${escapeHtml(studentNameOf(s))}</strong>${orderMap.get(studentIdOf(s)) ? ` — n° ${orderMap.get(studentIdOf(s))}` : ''}</li>`).join('')}</ul>`
        + `<p style="margin:0;color:#64748b;font-size:12px">Le registre s’ouvre sur le jour ouvrable, les cases ${absent ? 'A' : 'P'} sont cochées puis l’appel est validé.</p>`,
      fields: [
        { name: 'date', label: 'Date (jour ouvrable)', type: 'date', value: day },
        { name: 'period', label: 'Période', type: 'select', value: periods.includes('M') && periods.includes('S') ? 'J' : (periods.includes('S') ? 'S' : 'M'), options: [{ value: 'M', label: 'Matin' }, { value: 'S', label: 'Soir' }, { value: 'J', label: 'Journée (matin et soir)' }] }
      ],
      confirmLabel: '✅ Confirmer et valider l’appel',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const targetDay = workdayISO(values.date || day);
        const valueP = String(values.period || 'M');
        const demis = valueP === 'J' ? ['M', 'S'] : [valueP];
        const ok = await navigateTo('registre');
        await wait(750);
        if (!ok) throw new Error('Impossible d’ouvrir le registre d’appel.');
        const dObj = new Date(`${targetDay}T00:00:00`);
        const monthSelect = document.querySelector('#regMonth');
        if (monthSelect) {
          const wantedYear = String(dObj.getFullYear());
          const wantedMonth = MONTHS_FR[dObj.getMonth()];
          const opt = Array.from(monthSelect.options || []).find(o => {
            const txt = normKey(o.textContent || '');
            return txt.includes(wantedYear) && txt.startsWith(wantedMonth);
          });
          if (opt && monthSelect.value !== opt.value) {
            monthSelect.value = opt.value;
            monthSelect.dispatchEvent(new Event('change', { bubbles: true }));
            await wait(750);
          }
        }
        let dayBtn = document.querySelector(`[data-action="select-day"][data-date="${targetDay}"]`);
        if (!dayBtn) {
          dayBtn = Array.from(document.querySelectorAll('[data-action="select-day"][data-date]'))
            .filter(el => !el.closest('#educ-agent-root') && isVisible(el))[0] || null;
        }
        if (!dayBtn) throw new Error(`Jour ${targetDay} introuvable dans le registre. Vérifiez que le mois est ouvert.`);
        const actualDay = String(dayBtn.dataset.date || targetDay);
        dayBtn.click();
        await wait(800);
        const isWednesday = new Date(`${actualDay}T00:00:00`).getDay() === 3;
        const effectiveDemis = demis.filter(dm => !(dm === 'S' && isWednesday));
        const value = absent ? 'A' : 'P';
        let toggled = 0; let missing = 0;
        targets.forEach(s => {
          const eid = studentIdOf(s);
          effectiveDemis.forEach(dm => {
            const btn = document.querySelector(`.pa-toggle[data-action="pa-toggle"][data-eleve="${eid}"][data-date="${actualDay}"][data-demi="${dm}"][data-value="${value}"]`);
            if (!btn) { missing += 1; return; }
            const selected = value === 'A' ? btn.classList.contains('selected-a') : btn.classList.contains('selected-p');
            if (!selected) btn.click();
            toggled += 1;
          });
        });
        await wait(300);
        const validate = document.querySelector('[data-action="validate-day"]');
        if (!validate) throw new Error('Bouton « Valider l’appel du jour » introuvable.');
        validate.click();
        await wait(1000);
        refresh('presences');
        return { html: `✅ Appel mis à jour pour <strong>${targets.length}</strong> élève(s) — ${escapeHtml(actualDay)} (${escapeHtml(periodLabel(effectiveDemis))}) : <strong>${absent ? 'absent(s)' : 'présent(s)'}</strong>, validation jour déclenchée${missing ? ` (${missing} case(s) non trouvée(s))` : ''}.` };
      }
    };
  }

  /* --------------------------- Moyenne annuelle élève / PAI --------------------------- */

  async function studentAnnualReport(student, data, term = null) {
    const cid = studentClassId(student) || classOf(data)?.id || '';
    const cls = (data.classes || []).find(c => String(c.id) === String(cid)) || classOf(data);
    if (!cls) throw new Error('Classe de l’élève introuvable.');
    const roster = studentOrderList(data, cid);
    let rows = [];
    try { rows = await getStudentAnnual(supabase(), cls, roster.slice()); } catch (_) { rows = []; }
    const sid = studentIdOf(student);
    const row = rows.find(r => studentIdOf(r.s || {}) === sid || String(r.s?.id) === sid) || null;
    const subjects = (data.matieres || []).filter(m => !String(m.class_id || m.classe_id || '') || String(m.class_id || m.classe_id || '') === String(cid));
    const notes = (data.notes || []).filter(n => noteStudentId(n) === sid && nVal(n) != null);
    const perSubject = [];
    const seen = new Set();
    subjects.forEach(sub => {
      const list = notes.filter(note => noteMatchesSubject(note, { id: sub.id, nom: sub.nom || sub.name, name: sub.name }));
      if (!list.length) return;
      seen.add(String(sub.id));
      const relevant = term ? list.filter(note => noteTerm(note) == null || noteTerm(note) === Number(term)) : list;
      if (!relevant.length) return;
      const bareme = Number(sub.bareme) > 0 ? Number(sub.bareme) : 10;
      const vals = relevant.map(note => nVal(note) / bareme * 10);
      const termNotes = term ? relevant : list;
      perSubject.push({
        nom: sub.nom || sub.name || 'Matière',
        bareme,
        avg10: vals.reduce((a, b) => a + b, 0) / vals.length,
        count: term ? relevant.length : list.length,
        termNotes
      });
    });
    // Notes dont la matière est un texte libre (hors table matieres)
    notes.forEach(note => {
      const nid = noteSubjectId(note);
      if (seen.has(String(nid))) return;
      const known = subjects.some(m => String(m.id) === String(nid) || noteMatchesSubject(note, { id: m.id, nom: m.nom || m.name, name: m.name }));
      if (known) return;
      const label = pickValue(note.matiere, note.matiere_nom, note.subject_name, nid) || 'Autre matière';
      const relevant = term ? [note].filter(n => noteTerm(n) == null || noteTerm(n) === Number(term)) : [note];
      if (!relevant.length) return;
      const bareme = Number(note.bareme) > 0 ? Number(note.bareme) : 10;
      const vals = relevant.map(n => nVal(n) / bareme * 10);
      perSubject.push({ nom: String(label), bareme, avg10: vals.reduce((a, b) => a + b, 0) / vals.length, count: relevant.length, termNotes: relevant });
      seen.add(String(nid));
    });
    const order = roster.findIndex(s => studentIdOf(s) === sid) + 1;
    return { cls, row, order: order > 0 ? order : null, perSubject, term };
  }

  async function readPai(data, termVal) {
    const cls = classOf(data);
    if (!cls) return null;
    const term = Number(termVal) || 1;
    const inData = (data.pai || []).find(r => String(pickValue(r.classe_id, r.class_id, '') || '') === String(cls.id)
      && Number(pickValue(r.trimestre, r.term, r.trimester, term)) === term);
    if (inData) return inData;
    try {
      const rec = await loadPaiRecord(supabase(), cls.id, term, {
        schoolId: cls.school_id || state.profile?.school_id || state.profile?.ecole_id || '',
        schoolYear: state.activeSchoolYear || ''
      });
      return rec || null;
    } catch (_) { return null; }
  }

  /* --------------------------- Mois / Évaluer / Aperçus / Notes rapides --------------------------- */

  const MONTH_SLUGS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

  function gradeMaxOf(subject) {
    const raw = Number(pickValue(subject?.bareme, subject?.max, 10));
    return Number.isFinite(raw) && raw > 0 ? raw : 10;
  }

  /** Sélectionne un mois dans le registre (#regMonth). */
  async function selectMonth(rawText) {
    const n = normalizeText(rawText || '');
    let idx = -1;
    MONTH_SLUGS.forEach((m, i) => { if (new RegExp(`\\b${m}\\b`).test(n)) idx = i; });
    if (idx < 0) return { ok: false, reason: 'mois non reconnu' };
    const sel = document.querySelector('#regMonth');
    if (!sel) return { ok: false, reason: 'liste des mois introuvable' };
    const opts = Array.from(sel.options || []);
    const target = opts.find(o => normKey(o.textContent || '').startsWith(MONTH_SLUGS[idx]))
      || opts.find(o => new RegExp(MONTH_SLUGS[idx], 'i').test(o.textContent || ''));
    if (!target) return { ok: false, reason: 'mois absent du registre' };
    if (sel.value !== target.value) {
      sel.value = target.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(700);
    }
    return { ok: true, label: target.textContent };
  }

  /** Sélectionne une classe/niveau dans l'écran « Évaluer une classe ». */
  async function selectEvaluerClass(raw, data) {
    const sel = await waitForSelector('#evalClassSelect, select[id*="eval" i], select[id*="class" i]', { timeout: 1800 });
    if (!sel) return { ok: false, reason: 'liste des classes introuvable' };
    const classes = Array.isArray(data?.classes) ? data.classes : [];
    const n = normalizeText(raw || '');
    const tokens = n.split(' ').filter(Boolean);
    const match = classes.find(c => {
      const level = normKey(c.level || '').replace(/\s+/g, '');
      const name = normKey(c.name || '');
      if (level && (tokens.includes(level) || n.includes(level))) return true;
      const nameTokens = name.split(' ').filter(t => t.length > 1);
      return nameTokens.length > 0 && nameTokens.every(t => tokens.includes(t));
    });
    if (!match) return { ok: false, reason: 'classe non reconnue' };
    const opt = Array.from(sel.options || []).find(o => String(o.value) === String(match.id));
    if (!opt) return { ok: false, reason: 'classe absente de la liste' };
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(750);
    return { ok: true, label: classLabel(match) };
  }

  /** Cartes scolaires CM2 : aperçu / PDF / impression. */
  async function triggerCartes(mode = 'apercu') {
    const ok = await navigateTo('cartes-scolaires');
    await wait(1300);
    if (!ok) return { ok: false };
    const selector = mode === 'pdf' ? '[data-csm-pdf]' : (mode === 'imprimer' ? '[data-csm-print]' : '[data-csm-preview]');
    const btn = await waitForSelector(selector, { timeout: 2200 });
    if (!btn) return { ok: true, clicked: false };
    btn.click();
    await wait(600);
    return { ok: true, clicked: true, label: mode };
  }

  /** Ouvre un document puis déclenche son aperçu ou son export. */
  async function triggerDocumentAction(viewId, mode = 'apercu', selectors = []) {
    const ok = await navigateTo(viewId);
    await wait(650);
    if (!ok) return { ok: false, clicked: false };
    let btn = null;
    for (const sel of selectors) {
      btn = await waitForSelector(sel, { timeout: 1600 });
      if (btn) break;
    }
    if (!btn) return { ok: true, clicked: false };
    if (btn.disabled) return { ok: true, clicked: false };
    btn.click();
    await wait(650);
    return { ok: true, clicked: true };
  }

  /* ---- Cahier de notes : données & enregistrement en lot ---- */

  function notesContext(data, options = {}) {
    const cls = classOf(data);
    const classId = options.classId || cls?.id || '';
    const students = studentOrderList(data, classId).map((s, i) => ({
      id: studentIdOf(s), order: i + 1, name: studentNameOf(s), isGirl: studentGenderOf(s) === 'F'
    }));
    const subjects = [];
    (data?.matieres || []).forEach(m => {
      const cid = String(m.class_id || m.classe_id || '');
      if (classId && cid && cid !== String(classId)) return;
      subjects.push({ id: String(m.id), nom: m.nom || m.name || 'Matière', bareme: gradeMaxOf(m) });
    });
    if (!subjects.length) {
      (cls?.subjects || []).forEach(s => subjects.push({
        id: String(s.id), nom: s.name || s.nom || 'Matière',
        bareme: Number(s.max) > 0 ? Number(s.max) : 10
      }));
    }
    let activeTerm = 1;
    try { activeTerm = Number(localStorage.getItem('bagre_active_trimestre')) || 1; } catch (_) {}
    const term = [1, 2, 3].includes(Number(options.term)) ? Number(options.term) : activeTerm;
    const existingMap = {};
    (data?.notes || []).forEach(note => {
      const val = nVal(note);
      if (val == null) return;
      const sid = noteStudentId(note);
      const t = noteTerm(note) == null ? term : noteTerm(note);
      const subject = subjects.find(sub => String(sub.id) === String(noteSubjectId(note))
        || noteMatchesSubject(note, { id: sub.id, nom: sub.nom, name: sub.nom }));
      if (!subject) return;
      existingMap[`${sid}|${subject.id}|${t}`] = val;
    });
    return { cls, clsLabel: cls ? classLabel(cls) : '', classId, students, subjects, term, existingMap };
  }

  async function saveNotesBatch(data, payloadList, term) {
    const blocked = guardWrite();
    if (blocked) throw new Error(blocked);
    const client = supabase();
    const cols = await detectColumns(client, 'notes');
    const shape = detectNoteShape(Array.isArray(cols) && cols.length ? [Object.fromEntries(cols.map(k => [k, null]))] : data?.notes);
    let saved = 0;
    const errors = [];
    for (const entry of (payloadList || [])) {
      const student = (data.students || []).find(s => studentIdOf(s) === String(entry.studentId));
      const subject = (data.matieres || []).find(m => String(m.id) === String(entry.subjectId));
      if (!student || !subject) { errors.push('Élève ou matière introuvable'); continue; }
      const bareme = gradeMaxOf(subject);
      const noteNum = Number(entry.note);
      if (!Number.isFinite(noteNum) || noteNum < 0 || noteNum > bareme) { errors.push(`${studentNameOf(student)} — note invalide (0 à ${bareme})`); continue; }
      const termVal = Number(entry.term) || Number(term) || 1;
      const existingNow = (data.notes || []).find(n => noteStudentId(n) === studentIdOf(student)
        && noteMatchesSubject(n, subject) && (noteTerm(n) == null || noteTerm(n) === termVal));
      const classIdVal = studentClassId(student) || classOf(data)?.id || null;
      const nowISO = new Date().toISOString();
      const base = {
        [shape.eleveCol]: studentIdOf(student),
        [shape.matiereCol]: subject.id,
        [shape.noteCol]: noteNum,
        [shape.termCol]: termVal,
        recorded_by: state.user?.id || state.profile?.id || null
      };
      const extras = {};
      if (shape.has('eleve_id')) extras.eleve_id = studentIdOf(student);
      if (shape.has('student_id')) extras.student_id = studentIdOf(student);
      if (shape.has('matiere_id')) extras.matiere_id = subject.id;
      if (shape.has('subject_id')) extras.subject_id = subject.id;
      if (shape.has('note')) extras.note = noteNum;
      if (shape.has('valeur')) extras.valeur = noteNum;
      if (shape.has('score')) extras.score = noteNum;
      if (shape.has('trimestre')) extras.trimestre = termVal;
      if (shape.has('term')) extras.term = termVal;
      if (shape.has('trimester')) extras.trimester = termVal;
      if (shape.has('class_id') && classIdVal) extras.class_id = classIdVal;
      if (shape.has('classe_id') && classIdVal) extras.classe_id = classIdVal;
      if (shape.has('bareme')) extras.bareme = bareme;
      if (shape.has('updated_at')) extras.updated_at = nowISO;
      try {
        if (existingNow && existingNow.id) {
          const updatePayload = filterPayload(cols, { ...base, ...extras });
          const slim = {};
          ['note', 'valeur', 'score', 'updated_at', 'trimestre', 'term', 'trimester'].forEach(k => {
            if (Object.prototype.hasOwnProperty.call(updatePayload, k)) slim[k] = updatePayload[k];
          });
          if (!Object.keys(slim).length) slim[shape.noteCol] = noteNum;
          const { error } = await client.from('notes').update(slim).eq('id', existingNow.id);
          if (error) throw error;
        } else {
          const payload = filterPayload(cols, { ...base, ...extras });
          let res = await client.from('notes').insert(payload);
          if (res.error) {
            const fallback = filterPayload(cols, {
              eleve_id: studentIdOf(student), student_id: studentIdOf(student),
              matiere_id: subject.id, subject_id: subject.id,
              note: noteNum, valeur: noteNum, score: noteNum,
              trimestre: termVal, term: termVal, class_id: classIdVal, classe_id: classIdVal,
              bareme, recorded_by: base.recorded_by
            });
            res = await client.from('notes').insert(fallback);
          }
          if (res.error) throw res.error;
        }
        saved += 1;
      } catch (error) {
        errors.push(`${studentNameOf(student)} — ${error?.message || String(error)}`);
      }
    }
    refresh('notes');
    return { saved, errors };
  }

  /** Tableau de prévisualisation éditable + [✅ Confirmer] avant écriture des notes. */
  function buildNotesConfirmCard(data, entries, term, meta = {}) {
    const ctxNotes = notesContext(data, { term });
    const rows = (entries || []).map(entry => {
      const student = (data.students || []).find(s => studentIdOf(s) === String(entry.studentId));
      const subject = ctxNotes.subjects.find(sub => String(sub.id) === String(entry.subjectId))
        || (data.matieres || []).map(m => ({ id: String(m.id), nom: m.nom || m.name || 'Matière', bareme: gradeMaxOf(m) })).find(sub => String(sub.id) === String(entry.subjectId));
      const bareme = subject ? subject.bareme : 10;
      const note = entry.note == null || entry.note === '' ? null : Number(entry.note);
      const order = student ? ctxNotes.students.findIndex(s => s.id === studentIdOf(student)) + 1 : 0;
      const oldVal = student && subject ? ctxNotes.existingMap[`${studentIdOf(student)}|${subject.id}|${ctxNotes.term}`] : undefined;
      const suspect = !student || !subject || note == null || !Number.isFinite(note) || note < 0 || note > bareme;
      return { student, subject, bareme, note, order, oldVal, suspect };
    });
    const validRows = rows.filter(r => r.student && r.subject);
    const tableHtml = `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">`
      + `<thead><tr><th style="text-align:left;padding:4px">N°</th><th style="text-align:left;padding:4px">Élève</th><th style="text-align:left;padding:4px">Matière</th><th style="padding:4px">Ancienne</th><th style="padding:4px">Nouvelle</th><th style="text-align:left;padding:4px">État</th></tr></thead><tbody>`
      + rows.map((r, i) => {
        const bg = r.suspect ? 'background:#fff7ed;' : '';
        const flag = r.suspect ? '<span style="color:#b45309;font-weight:700">⚠️ à vérifier</span>' : '<span style="color:#16a34a">OK</span>';
        return `<tr style="${bg}border-bottom:1px solid #e5e7eb">`
          + `<td style="padding:4px">${r.order || '—'}</td>`
          + `<td style="padding:4px">${escapeHtml(r.student ? studentNameOf(r.student) : 'Élève non reconnu')}</td>`
          + `<td style="padding:4px">${escapeHtml(r.subject ? r.subject.nom : 'Matière ?')}${r.subject ? ` /${r.bareme}` : ''}</td>`
          + `<td style="padding:4px;text-align:center">${r.oldVal != null ? escapeHtml(formatDecimal2(r.oldVal)) : '—'}</td>`
          + `<td style="padding:4px;text-align:center">${r.note != null ? escapeHtml(formatDecimal2(r.note)) : '—'}</td>`
          + `<td style="padding:4px">${flag}</td></tr>`;
      }).join('')
      + `</tbody></table></div>`;
    const fields = validRows.map((r, i) => ({
      name: `note_${i}`,
      label: `${r.order ? `N°${r.order} ` : ''}${studentNameOf(r.student)} — ${r.subject.nom} (/${r.bareme})${r.oldVal != null ? ` · ancienne : ${formatDecimal2(r.oldVal)}` : ''}`,
      type: 'number', value: r.note != null && Number.isFinite(r.note) ? r.note : '', min: 0, max: r.bareme, step: 0.01, required: true
    }));
    const suspectCount = rows.filter(r => r.suspect).length;
    return {
      id: `notes-batch-${Date.now()}`,
      tone: suspectCount ? 'warn' : 'info',
      title: `✍️ ${meta.title || 'Saisie rapide des notes'} — Trimestre ${ctxNotes.term}`,
      context: contextCardLine(state),
      html: `<p style="margin:0 0 4px">${escapeHtml(ctxNotes.clsLabel || 'Classe')} — <strong>${validRows.length}</strong> note(s) à enregistrer${suspectCount ? ` · <span style="color:#b45309;font-weight:700">${suspectCount} ligne(s) en orange à vérifier</span>` : ''}.</p>`
        + tableHtml
        + `<p style="margin:4px 0 0;color:#64748b;font-size:12px">Corrigez les valeurs ci-dessous si besoin, puis confirmez. Les lignes sans élève reconnu ne seront pas enregistrées.</p>`,
      fields,
      confirmLabel: '✅ Confirmer',
      cancelLabel: '❌ Annuler',
      onConfirm: async (values) => {
        const blocked = guardWrite();
        if (blocked) throw new Error(blocked);
        const payload = [];
        for (let i = 0; i < validRows.length; i += 1) {
          const r = validRows[i];
          const raw = values[`note_${i}`];
          const num = Number(String(raw ?? '').replace(',', '.'));
          if (!Number.isFinite(num) || num < 0 || num > r.bareme) {
            throw new Error(`Note invalide pour ${studentNameOf(r.student)} en ${r.subject.nom} : 0 à ${r.bareme}.`);
          }
          payload.push({ studentId: studentIdOf(r.student), subjectId: r.subject.id, note: num, term: ctxNotes.term });
        }
        if (!payload.length) throw new Error('Aucune note valide à enregistrer.');
        const result = await saveNotesBatch(data, payload, ctxNotes.term);
        if (result.errors.length && !result.saved) throw new Error(result.errors[0]);
        return { html: `✅ <strong>${result.saved}</strong> note(s) enregistrée(s)${result.errors.length ? ` — ${result.errors.length} erreur(s) : ${escapeHtml(result.errors[0])}` : ''}.` };
      }
    };
  }

  return {
    // navigation & DOM
    navigateTo, clickItem, clickNavSelector, waitForAction, scanDomActions,
    actionCardFor, performDomAction, triggerExport, openModal, dateFromText,
    // élèves
    buildAddStudentCard, buildEditStudentCard, buildDeleteStudentCard, findStudentInText,
    resolveStudentsInText, studentOrderList,
    // trimestre / cahier classé / proposition / redoublement / absences groupées
    applyTerm, openRankedNotes, openProposition, buildRedoublerFlow, buildAttendanceGroupCard,
    studentAnnualReport, readPai, workdayISO,
    selectMonth, selectEvaluerClass, triggerCartes, triggerDocumentAction,
    notesContext, buildNotesConfirmCard, saveNotesBatch,
    // matières
    buildSubjectCard, buildReorderSubjectCard, findSubjectInText,
    // notes
    buildNoteCard, parseTerm,
    // présences & registre
    buildAttendanceCard, buildCloseMonthCard, buildVisaCard, buildAgentPresenceCard,
    // fin d'année & PAI
    buildFinAnneeCard, buildPaiCard,
    // mutuelle (délégué)
    buildOperationCard: (kind, parsed, extra) => buildOperationCard(kind, parsed, {
      ...ctx, data: extra?.data,
      invalidate: (t) => refresh(t || 'mutuelle_operations'),
      refresh: () => refresh('')
    }),
    buildCotisationCard: (mode, parsed, extra) => buildCotisationCard(mode, parsed, {
      ...ctx, data: extra?.data,
      invalidate: (t) => refresh(t || 'mutuelle_cotisations'),
      refresh: () => refresh('')
    }),
    // utilitaires
    classOf, classLabel, guardWrite, refresh, subjectSlug, findDomAction: findExportAction
  };
}
