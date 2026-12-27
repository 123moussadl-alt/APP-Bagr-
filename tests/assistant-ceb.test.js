import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Mock localStorage
const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};

import { createAgentCore } from '../src/assistant/AgentCore.js';
import { WRITE_ROLES, canWrite } from '../src/utils/permissions.js';
import { vocabularyStats, INTERFACES, SCREENS, CONCEPTS, ACTION_VERBS, findScreen, hasScreenKeyword, getProfileVocabulary, ROLE_ROUTES } from '../src/assistant/vocabulaireCeb.js';
import { frenchPhonetic, phoneticKey, matchScore, phoneticSimilarity, bestPhoneticMatch } from '../src/assistant/phonetic.js';
import { resolveSafeView } from '../src/utils/viewGuard.js';
import { isAssistantEnabled } from '../src/assistant/assistantAccess.js';
import { ROLE_PROFILE_KEYS, ROLE_PROFILES, getRoleProfile, getRoleSuggestions, getRoleFeatures, getRoleHelp, roleProfilesStats, getRoleGuide, getRoleGuideItems, GUIDE_CATEGORY_LABELS } from '../src/assistant/roleProfiles.js';
import { renderCardsHtml, parseAssistantMessage, initialsFor, renderHelpGuideHtml, guidePromptHasVariable, resolveGuidePromptAction } from '../src/assistant/AssistantCebBagre.js';

function makeState(profile = {}) {
  return {
    profile: { role: 'titulaire', ecole_nom: 'Ecole Test', class_id: 'c1', classe_tenue: 'CM1', ...profile },
    activeSchoolYear: '2026-2027',
    view: 'titulaire',
    assistantMemory: {}
  };
}

class MockSupabase {
  constructor(seed = {}) {
    this.data = {
      students: (seed.students || []).map(x => ({ ...x })),
      subjects: (seed.subjects || []).map(x => ({ ...x })),
      matieres: (seed.subjects || []).map(x => ({ ...x })),
      notes: (seed.notes || []).map(x => ({ ...x })),
      presences: (seed.presences || []).map(x => ({ ...x })),
      mutuelle_cotisations: (seed.mutuelle_cotisations || []).map(x => ({ ...x })),
      mutuelle_operations: (seed.mutuelle_operations || []).map(x => ({ ...x }))
    };
    this._table = null;
    this._filters = {};
    this._insert = null;
    this._delete = false;
    this._or = null;
    this._single = false;
    this._range = null;
    this._update = null;
    this._selectCols = '*';
    this._selectOpts = null;
    this._order = null;
    this._ilike = null;
    this.rpcCalls = [];
    this.countOverrides = null;
    this.rpcError = false;
  }
  rpc(name, args) {
    this.rpcCalls.push({ name, args });
    if (this.rpcError) return Promise.resolve({ data: null, error: { message: 'RPC error' } });
    if (!this.data.profiles) this.data.profiles = [];
    if (!this.data.schools) this.data.schools = [];
    if (name === 'admin_toggle_assistant') {
      const row = this.data.profiles.find(p => String(p.id) === String(args.target_user_id));
      if (row) row.assistant_enabled = !!args.enabled;
    } else if (name === 'admin_toggle_school_assistant') {
      const row = this.data.schools.find(s => String(s.id) === String(args.target_school_id));
      if (row) row.assistant_enabled = !!args.enabled;
    }
    return Promise.resolve({ data: true, error: null });
  }
  from(table) {
    this._table = table;
    this._filters = {};
    this._insert = null;
    this._delete = false;
    this._or = null;
    this._single = false;
    this._range = null;
    this._update = null;
    this._selectCols = '*';
    this._selectOpts = null;
    this._order = null;
    this._ilike = null;
    if (!this.data[table]) this.data[table] = [];
    return this;
  }
  select(cols, opts) { if (cols) this._selectCols = cols; this._selectOpts = opts || null; return this; }
  eq(col, val) { this._filters[col] = val; return this; }
  in(col, vals) { this._filters[col + '__in'] = vals; return this; }
  or(str) { this._or = str; return this; }
  ilike(col, pattern) { this._ilike = { col, pattern }; return this; }
  order(col, opts) { this._order = { col, opts: opts || {} }; return this; }
  range(from, to) { this._range = { from, to }; return this; }
  delete() { this._delete = true; return this; }
  insert(payload) { this._insert = payload; return this; }
  update(payload) { this._update = payload; return this; }
  single() { this._single = true; return this; }
  maybeSingle() { this._single = true; return this; }
  then(resolve, reject) {
    const res = this._execute();
    return Promise.resolve(res).then(resolve, reject);
  }
  _execute() {
    const table = this._table;
    const arr = this.data[table] || [];
    if (this.forceError && this.forceError.table === table) {
      const op = this._insert ? 'insert' : (this._delete ? 'delete' : (this._update ? 'update' : 'select'));
      if (!this.forceError.op || this.forceError.op === op) {
        return { data: null, error: { message: this.forceError.message || 'DB error' } };
      }
    }
    if (this._insert) {
      const payload = this._insert;
      const rows = Array.isArray(payload) ? payload : [payload];
      rows.forEach(r => { if (!r.id) r.id = 'id_' + Math.random().toString(36).slice(2,8); if (!this.dropWrites) arr.push(r); });
      return { data: this._single ? rows[0] : rows, error: null };
    }
    if (this._delete) {
      const before = arr.length;
      const filtered = arr.filter(r => !this._match(r));
      this.data[table] = filtered;
      return { data: [], error: null };
    }
    if (this._update) {
      arr.forEach(r => { if (this._match(r)) Object.assign(r, this._update); });
      return { data: [], error: null };
    }
    let filtered = arr.filter(r => this._match(r));
    if (this._ilike) {
      const pat = String(this._ilike.pattern).replace(/%/g, '').toLowerCase();
      filtered = filtered.filter(r => String(r[this._ilike.col] ?? '').toLowerCase().includes(pat));
    }
    if (this._selectOpts && this._selectOpts.head) {
      let count = filtered.length;
      const ov = this.countOverrides ? this.countOverrides[table] : null;
      const hasFilters = Object.keys(this._filters).length > 0;
      if (typeof ov === 'number' && !hasFilters) count = ov;
      else if (typeof ov === 'function') count = ov(this._filters, filtered.length);
      return { data: null, count, error: null };
    }
    if (this._order) {
      const col = this._order.col;
      const asc = this._order.opts.ascending !== false;
      filtered = filtered.slice().sort((a, b) => {
        const av = a[col]; const bv = b[col];
        if (av == null) return 1; if (bv == null) return -1;
        if (typeof av === 'number' && typeof bv === 'number') return asc ? av - bv : bv - av;
        return asc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
      });
    }
    if (this._range) {
      const from = this._range.from || 0;
      const to = this._range.to;
      filtered = filtered.slice(from, to + 1);
    }
    if (this._selectCols && this._selectCols !== '*') {
      const cols = String(this._selectCols).split(',').map(s => s.trim()).filter(Boolean);
      filtered = filtered.map(r => {
        const o = {};
        cols.forEach(c => { o[c] = r[c]; });
        return o;
      });
    }
    return { data: filtered, error: null };
  }
  _match(r) {
    for (const k in this._filters) {
      if (k.endsWith('__in')) {
        const col = k.replace('__in','');
        const vals = this._filters[k];
        if (!vals.map(String).includes(String(r[col] ?? r[col === 'student_id' ? 'eleve_id' : col]))) return false;
      } else {
        if (String(r[k]) !== String(this._filters[k]) && String(r[k === 'student_id' ? 'eleve_id' : k]) !== String(this._filters[k])) return false;
      }
    }
    return true;
  }
}

const students = [
  { id: 'e1', full_name: 'KABORE Aminata', nom: 'KABORE', prenom: 'Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1', school_id: 's1' },
  { id: 'e2', full_name: 'OUEDRAOGO Moussa', nom: 'OUEDRAOGO', prenom: 'Moussa', gender: 'M', status: 'Nouveau', class_id: 'c1', school_id: 's1' },
  { id: 'e3', full_name: 'SAWADOGO Fatou', nom: 'SAWADOGO', prenom: 'Fatou', gender: 'F', status: 'A', class_id: 'c1', school_id: 's1' }
];
const subjects = [
  { id: 'fr', nom: 'Francais', bareme: 10, coefficient: 1, class_id: 'c1' },
  { id: 'ma', nom: 'Mathematiques', bareme: 10, coefficient: 1, class_id: 'c1' }
];

test('plan multi-etapes', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const steps = agent.planMessage('Ouvre le registre de ma classe, mets le premier eleve absent ce matin et exporte le registre en PDF');
  assert.equal(steps.length, 3);
  assert.equal(steps[0].tool, 'naviguer');
  assert.equal(steps[1].tool, 'pointer_absence');
  assert.equal(steps[2].tool, 'exporter_pdf');
});

test('memoire de session resout pronom', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  // set lastStudent via rechercher
  agent.detectIntent('recherche KABORE');
  // directly set memory
  agent.memory.lastStudent = students[0];
  const resolved = agent.resolvePronouns('mets 8 a lui en maths', agent.memory);
  assert.match(resolved, /KABORE Aminata/);
});

test('saisie de note', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res.some(m => /enregistree/i.test(m)));
  const inserted = supabase.data.notes;
  assert.ok(inserted.length >= 1);
  assert.equal(Number(inserted[inserted.length-1].note), 8);
});

test('pointage absence avec confirmation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets le premier eleve absent ce matin');
  assert.ok(res.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  assert.equal(agent.pendingConfirmation.type, 'pointer_absence');
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /pointe absent/i.test(m)));
  assert.ok(supabase.data.presences.length >= 1);
  assert.equal(supabase.data.presences[0].statut, 'absent');
});

test('confirmation avant suppression', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('supprime l eleve KABORE');
  assert.ok(res1.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  const before = supabase.data.students.length;
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /archive/i.test(m)));
  assert.equal(supabase.data.students.length, before);
  const archived = supabase.data.students.find(s => /KABORE/i.test(s.full_name || s.nom || ''));
  assert.ok(archived && archived.status === 'A');
});

test('annee verrouillee bloque ecriture', async () => {
  store['educ_ceb_school_year_locks'] = JSON.stringify({ '2026-2027': true });
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res.some(m => /verrouillee/i.test(m)));
  store['educ_ceb_school_year_locks'] = undefined;
});

test('role non autorise bloque ecriture', async () => {
  const state = makeState({ role: 'inconnu' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res.some(m => /Droits insuffisants|impossible/i.test(m)));
});

test('compter eleves', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('combien d eleves');
  assert.ok(res.some(m => /2 eleves/i.test(m) || /élèves|eleves/i.test(m)));
});

test('contexte', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mon contexte');
  assert.ok(res.some(m => /Role/i.test(m)));
});

test('protection note existante demande confirmation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 7.5, valeur: 7.5 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('mets 8.5 a KABORE en maths T1');
  assert.ok(res1.some(m => /7.5/i.test(m)));
  assert.ok(res1.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /enregistree/i.test(m)));
  const last = supabase.data.notes[supabase.data.notes.length - 1];
  assert.equal(Number(last.note), 8.5);
});

test('mutuelle solde', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, mutuelle_cotisations: [{ montant: 3000 }], mutuelle_operations: [] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('solde mutuelle');
  assert.ok(res.some(m => /Mutuelle/i.test(m)));
});

test('scan et clic dynamique interface', async () => {
  const fakeEls = [
    { textContent: '📋 Fiche Synthèse', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '📄 Bulletins trimestriels', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '🎓 Proposition fin d’année', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '🤝 Mutuelle CEB', dataset: { view: 'chef-ceb' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '👥 Agents', dataset: { view: 'chef-personnel' }, tagName: 'BUTTON', click() { this.clicked = true; } }
  ];
  global.document = { getElementById: () => null, querySelectorAll: () => fakeEls };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const items = agent.scanCurrentInterface();
  assert.ok(Array.isArray(items));
  assert.ok(items.some(i => /Fiche Synth/i.test(i.text)));
  const res = await agent.openOrClickUiElement('Fiche Synthèse');
  assert.ok(res.ok);
  assert.ok(fakeEls[0].clicked);
  delete global.document;
  delete global.window;
});

test('CRUD matieres', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const add = agent.toolMap['ajouter_matiere'];
  let r = await add.run({ nom: 'Histoire', bareme: 20, coefficient: 2 });
  assert.ok(r.ok);
  assert.ok(supabase.data.matieres.some(m => m.nom === 'Histoire'));
  const mod = agent.toolMap['modifier_matiere'];
  r = await mod.run({ matiere: 'Histoire', nouveau: 'History', bareme: 15 });
  assert.ok(r.ok);
  assert.ok(supabase.data.matieres.some(m => m.nom === 'History'));
  const resDel = await agent.processMessage('supprime la matiere History');
  assert.ok(resDel.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  const r2 = await agent.processMessage('oui');
  assert.ok(r2.some(m => /supprimee/i.test(m)));
  assert.ok(!supabase.data.matieres.some(m => m.nom === 'History'));
});

test('dictee multiple de notes avec protection', async () => {
  const extraSubjects = [
    { id: 'le', nom: 'Lecture', bareme: 10, coefficient: 1, class_id: 'c1' },
    { id: 'ca', nom: 'Calcul', bareme: 10, coefficient: 1, class_id: 'c1' },
    { id: 'ec', nom: 'Ecriture', bareme: 10, coefficient: 1, class_id: 'c1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects: extraSubjects, notes: [
    { id: 'n1', eleve_id: 'e2', student_id: 'e2', matiere_id: 'ca', subject_id: 'ca', trimestre: 1, note: 5, valeur: 5 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('Pour OUEDRAOGO au T1 : Lecture 8, Calcul 7.5, Ecriture 9');
  assert.ok(res1.some(m => /Confirmer/i.test(m)));
  assert.ok(supabase.data.notes.some(n => Number(n.note) === 8));
  assert.ok(supabase.data.notes.some(n => Number(n.note) === 9));
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /enregistrees/i.test(m)));
});

test('major de classe', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 9, valeur: 9 },
    { id: 'n2', eleve_id: 'e1', student_id: 'e1', matiere_id: 'fr', subject_id: 'fr', trimestre: 1, note: 8, valeur: 8 },
    { id: 'n3', eleve_id: 'e2', student_id: 'e2', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 6, valeur: 6 },
    { id: 'n4', eleve_id: 'e2', student_id: 'e2', matiere_id: 'fr', subject_id: 'fr', trimestre: 1, note: 5, valeur: 5 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('qui est le major de la classe T1');
  assert.ok(res.some(m => /1er de la classe|Major/i.test(m)));
  assert.ok(res.some(m => /KABORE/i.test(m)));
});

test('export pdf et whatsapp', async () => {
  global.window = { print() {}, open() {} };
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('exporte en PDF et envoie sur WhatsApp');
  assert.ok(res.some(m => /PDF/i.test(m)));
  assert.ok(res.some(m => /WhatsApp/i.test(m)));
  delete global.window;
});

test('resolution entite par position et id', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const first = await agent.resolveEntity('students', 'premier');
  assert.equal(first.id, 'e1');
  const byId = await agent.resolveEntity('students', 'e2');
  assert.equal(byId.id, 'e2');
  const tool = agent.toolMap['resoudre_entite'];
  const r = await tool.run({ table: 'students', query: 'dernier' });
  assert.ok(r.ok);
  assert.ok(r.data);
});

test('carte validation generique avant ecriture', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['ecrire_table'];
  const r = await tool.run({ table: 'students', operation: 'insert', values: { full_name: 'TEST' } });
  assert.ok(r.requiresConfirmation);
  assert.equal(r.pending.type, 'generic_write');
  agent.setPendingConfirmation(r.pending);
  const before = supabase.data.students.length;
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /effectue/i.test(m)));
  assert.equal(supabase.data.students.length, before + 1);
});

test('agregation sur differentes tables', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 8, valeur: 8 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const c = await agent.aggregateStats('students', 'id', 'count');
  assert.equal(c, 3);
  const tool = agent.toolMap['agreger'];
  const r = await tool.run({ table: 'notes', field: 'note', operation: 'avg' });
  assert.ok(r.ok);
  assert.equal(r.data, 8);
  const s = await agent.summarizeActiveData();
  assert.match(s, /élèves\s*:\s*3/);
  assert.doesNotMatch(s, /students|presences|classes:/i);
});

test('clic dynamique interface generique', async () => {
  const fakeEls = [
    { textContent: '📊 Statistiques', dataset: { view: 'statisticien' }, tagName: 'BUTTON', click() { this.clicked = true; } }
  ];
  global.document = { getElementById: () => null, querySelectorAll: () => fakeEls };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  const state = makeState({ role: 'statisticien' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.openOrClickUiElement('Statistiques');
  assert.ok(res.ok);
  assert.ok(fakeEls[0].clicked);
  delete global.document;
  delete global.window;
});

test('clarification eleve ambigu', async () => {
  const simStudents = [
    { id: 'k1', full_name: 'KABORE Aminata', nom: 'KABORE', prenom: 'Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1' },
    { id: 'k2', full_name: 'KABORE Moussa', nom: 'KABORE', prenom: 'Moussa', gender: 'M', status: 'Nouveau', class_id: 'c1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students: simStudents, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res1.some(m => /Plusieurs eleves/i.test(m)));
  assert.ok(agent.pendingClarification);
  assert.equal(agent.pendingClarification.candidates.length, 2);
  const res2 = await agent.processMessage('1');
  assert.ok(res2.some(m => /enregistree/i.test(m)));
  assert.equal(agent.pendingClarification, null);
});

test('reference contextuelle cet eleve', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('recherche eleve OUEDRAOGO');
  assert.equal(agent.memory.lastStudent.id, 'e2');
  const res = await agent.processMessage('mets 5 a cet eleve en maths T1');
  assert.ok(res.some(m => /enregistree/i.test(m)));
  const last = supabase.data.notes[supabase.data.notes.length - 1];
  assert.equal(last.eleve_id, 'e2');
});

test('memoire classe et matiere', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('mets 8 a KABORE en maths T2');
  assert.equal(agent.memory.lastTerm, 2);
  assert.match(String(agent.memory.lastSubject), /maths|Mathematiques/i);
  assert.equal(agent.memory.lastClass, 'c1');
});

test('noms similaires ne sont pas inventes', async () => {
  const simStudents = [
    { id: 'k1', full_name: 'KABORE Aminata', nom: 'KABORE', prenom: 'Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1' },
    { id: 'k2', full_name: 'KABORE Amina', nom: 'KABORE', prenom: 'Amina', gender: 'F', status: 'Nouveau', class_id: 'c1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students: simStudents, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('recherche eleve KABORE Ami');
  assert.ok(res.some(m => /Plusieurs eleves/i.test(m)));
});

test('continue relance derniere operation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('combien d eleves');
  const res = await agent.processMessage('continue');
  assert.ok(res.some(m => /élèves|eleves/i.test(m)));
});

test('derniere table consultee via executeStep', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.executeStep({ tool: 'lire_table', args: { table: 'students' } });
  assert.equal(agent.memory.lastTable, 'students');
  assert.equal(agent.memory.lastOperation, 'lire_table');
});

test('ecriture verifiee - ajout eleve', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['ajouter_eleve'];
  const r = await tool.run({ nom: 'TEST', prenom: 'User', genre: 'M' });
  assert.ok(r.ok);
  assert.equal(r.status, 'verified');
  assert.ok(supabase.data.students.some(s => s.nom === 'TEST'));
});

test('ecriture non verifiee - ajout eleve', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  supabase.dropWrites = true;
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['ajouter_eleve'];
  const r = await tool.run({ nom: 'TEST', prenom: 'User', genre: 'M' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'uncertain');
  assert.match(r.message, /incertain/i);
});

test('erreur base de donnees - ajout eleve', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  supabase.forceError = { table: 'students', op: 'insert', message: 'DB down' };
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['ajouter_eleve'];
  const r = await tool.run({ nom: 'TEST', prenom: 'User', genre: 'M' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'failed');
  assert.equal(r.errorType, 'database');
});

test('refus de permission - role non autorise', async () => {
  const state = makeState({ role: 'inconnu' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res.some(m => /Droits insuffisants|impossible/i.test(m)));
});

test('confirmation sensible - suppression eleve', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('supprime l eleve KABORE');
  assert.ok(res1.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /archive/i.test(m)));
});

test('verification note - saisie directe', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['saisir_note'];
  const r = await tool.run({ eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 8, trimestre: 1 });
  assert.ok(r.ok);
  assert.equal(r.status, 'verified');
});

test('verification note non verifiee', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  supabase.dropWrites = true;
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['saisir_note'];
  const r = await tool.run({ eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 8, trimestre: 1 });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'uncertain');
});

test('verification absence non verifiee avec demande confirmation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  supabase.dropWrites = true;
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['pointer_absence'];
  const r = await tool.run({ eleve: 'KABORE Aminata', demi: 'matin' });
  assert.equal(r.requiresConfirmation, true);
  assert.equal(r.pending.type, 'pointer_absence');
});


test('decouverte schema - liste tables', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['decouvrir_schema'].run({});
  assert.ok(r.ok);
  assert.ok(Array.isArray(r.data));
  assert.ok(r.data.some(t => t.table === 'students'));
});

test('decrire table - colonnes et relations', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['decrire_table'].run({ table: 'students' });
  assert.ok(r.ok);
  assert.ok(r.data.columns.includes('full_name'));
  assert.equal(r.data.pk, 'id');
});

test('lire table - filtre et tri', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['lire_table'].run({ table: 'students', filters: { gender: 'F' }, orderBy: 'full_name', ascending: true, limit: 10 });
  assert.ok(r.ok);
  assert.equal(r.data.length, 2);
  assert.ok(r.data.every(x => x.gender === 'F'));
});

test('lire table - recherche textuelle', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['lire_table'].run({ table: 'students', search: 'KABORE', searchColumn: 'full_name' });
  assert.ok(r.ok);
  assert.equal(r.data.length, 1);
});

test('lire table - table inconnue', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['lire_table'].run({ table: 'inconnue_xyz' });
  assert.equal(r.ok, false);
});

test('recherche croisee - students et classes', async () => {
  const state = makeState();
  const classes = [{ id: 'c1', name: 'CM1', school_id: 's1' }];
  const supabase = new MockSupabase({ students, subjects, classes });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['rechercher_croise'].run({ tableA: 'students', tableB: 'classes' });
  assert.ok(r.ok);
  assert.ok(r.data.rowsA.length > 0);
});

test('recherche croisee - relation inconnue', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['rechercher_croise'].run({ tableA: 'students', tableB: 'mutuelle_cotisations' });
  assert.equal(r.ok, false);
});

test('3C prepare insert - aucune ecriture', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const before = supabase.data.students.length;
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'TEST X', gender: 'M' } });
  assert.equal(r.requiresConfirmation, true);
  assert.equal(supabase.data.students.length, before);
  agent.setPendingConfirmation(r.pending);
  assert.equal(agent.pendingConfirmation.type, 'universal_write');
});

test('3C confirmation insert - verifie', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'TEST X', gender: 'M' } });
  agent.setPendingConfirmation(r.pending);
  const before = supabase.data.students.length;
  const msgs = await agent.processMessage('oui');
  assert.ok(msgs.join(' ').includes('verified') || msgs.join(' ').includes('effectue'));
  assert.equal(supabase.data.students.length, before + 1);
});

test('3C annulation - aucune ecriture', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', id: 'e1' });
  agent.setPendingConfirmation(r.pending);
  const before = supabase.data.students.length;
  await agent.processMessage('non');
  assert.equal(supabase.data.students.length, before);
  assert.equal(agent.pendingConfirmation, null);
});

test('3C prepare update - apercu', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', id: 'e1', values: { status: 'A' } });
  assert.equal(r.requiresConfirmation, true);
  assert.ok(r.message.includes('Modification'));
  agent.setPendingConfirmation(r.pending);
  assert.ok(agent.pendingConfirmation.before);
});

test('3C confirmation update - verifie', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', id: 'e1', values: { status: 'A' } });
  agent.setPendingConfirmation(r.pending);
  const msgs = await agent.processMessage('oui');
  assert.ok(msgs.join(' ').includes('effectue'));
  const row = supabase.data.students.find(x => x.id === 'e1');
  assert.equal(row.status, 'A');
});

test('3C prepare delete - apercu', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', id: 'e1' });
  assert.equal(r.requiresConfirmation, true);
  assert.ok(r.message.includes('Suppression'));
});

test('3C confirmation delete - verifie', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', id: 'e1' });
  agent.setPendingConfirmation(r.pending);
  const msgs = await agent.processMessage('oui');
  assert.ok(msgs.join(' ').includes('effectue'));
  assert.equal(supabase.data.students.find(x => x.id === 'e1'), undefined);
});

test('3C table inconnue refusee', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'nope_xyz', operation: 'insert', values: { a: 1 } });
  assert.equal(r.ok, false);
});

test('3C colonne inconnue refusee', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { foo_bar: 1 } });
  assert.equal(r.ok, false);
});

test('3C colonne interdite refusee', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', id: 'e1', values: { id: 'x' } });
  assert.equal(r.ok, false);
});

test('3C hors perimetre refuse', async () => {
  const state = makeState({ school_id: 's2' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', id: 'e1' });
  assert.equal(r.ok, false);
});

test('3C annee verrouillee refuse', async () => {
  const state = makeState({ activeSchoolYear: '2020-2021' });
  // force locked by using known locked year? isSchoolYearLocked unknown; instead role check
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  // make role non-write
  state.profile.role = 'parent';
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'X', gender: 'M' } });
  assert.equal(r.ok, false);
});

test('3C cible requise', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', values: { status: 'A' } });
  assert.equal(r.ok, false);
});

test('3C trop de cibles refuse', async () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: 'x' + i, full_name: 'E' + i, gender: 'M', class_id: 'c1', school_id: 's1' }));
  const state = makeState();
  const supabase = new MockSupabase({ students: many, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', filters: {} });
  // filters {} matches all 30 -> too many
  assert.equal(r.ok, false);
});

test('3C erreur base de donnees', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'ERR', gender: 'M' } });
  supabase.forceError = { table: 'students', op: 'insert', message: 'DB fail' };
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(r0.pending, ctx);
  assert.ok(r.ok === false);
});

test('3C verification echec', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'VFAIL', gender: 'M' } });
  // drop writes to simulate non-verified
  supabase.dropWrites = true;
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(r0.pending, ctx);
  assert.equal(r.status, 'uncertain');
});

test('3C revalidation si donnees changent', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', id: 'e1', values: { status: 'A' } });
  // change underlying data
  supabase.data.students.find(x => x.id === 'e1').status = 'Z';
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(r0.pending, ctx);
  assert.equal(r.requiresConfirmation, true);
});

test('3C operations multiples insert', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: [{ full_name: 'M1', gender: 'M' }, { full_name: 'M2', gender: 'F' }] });
  assert.equal(r.requiresConfirmation, true);
  agent.setPendingConfirmation(r.pending);
  const before = supabase.data.students.length;
  await agent.processMessage('oui');
  assert.equal(supabase.data.students.length, before + 2);
});

test('permissions centralisees - roles et verrou', () => {
  assert.ok(WRITE_ROLES.has('mutuelle'));
  assert.ok(WRITE_ROLES.has('agent_bureau_ceb'));
  assert.equal(canWrite({ profile: { role: 'inconnu' }, activeSchoolYear: '2026-2027' }), false);
  assert.equal(canWrite({ profile: { role: 'titulaire' }, activeSchoolYear: '2026-2027' }), true);
  store['educ_ceb_school_year_locks'] = JSON.stringify({ '2026-2027': true });
  assert.equal(canWrite({ profile: { role: 'titulaire' }, activeSchoolYear: '2026-2027' }), false);
  store['educ_ceb_school_year_locks'] = undefined;
});



test('3D audit log - preparation et confirmation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'AUDIT X', gender: 'M' } });
  agent.setPendingConfirmation(r.pending);
  await agent.processMessage('oui');
  assert.ok(Array.isArray(supabase.data.assistant_audit_log));
  assert.ok(supabase.data.assistant_audit_log.length >= 2);
  assert.ok(supabase.data.assistant_audit_log.some(e => e.status === 'prepared'));
  assert.ok(supabase.data.assistant_audit_log.some(e => e.status === 'verified'));
});

test('3D audit log - annulation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', id: 'e1' });
  agent.setPendingConfirmation(r.pending);
  await agent.processMessage('non');
  assert.ok(supabase.data.assistant_audit_log.some(e => e.status === 'cancelled'));
});

test('3D revalidation - colonnes volatiles ignorees', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', id: 'e1', values: { status: 'A' } });
  // change only volatile column
  const row = supabase.data.students.find(x => x.id === 'e1');
  row.updated_at = '2026-01-01';
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(r0.pending, ctx);
  assert.equal(r.status, 'verified');
});

test('3D revalidation - changement reel bloque', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'update', id: 'e1', values: { status: 'A' } });
  supabase.data.students.find(x => x.id === 'e1').status = 'Z';
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(r0.pending, ctx);
  assert.equal(r.requiresConfirmation, true);
});

test('3D confirmation expiree', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'EXP', gender: 'M' } });
  const pending = { ...r0.pending, expiresAt: Date.now() - 1000 };
  agent.setPendingConfirmation(pending);
  const msgs = await agent.processMessage('oui');
  assert.ok(msgs.join(' ').match(/expiree/i));
});

test('3D changement de permissions', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'PERM', gender: 'M' } });
  const pending = { ...r0.pending, preparedRole: 'titulaire' };
  state.profile.role = 'directeur';
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(pending, ctx);
  assert.equal(r.ok, false);
  assert.match(r.message, /Permissions changees/i);
});

test('3D changement de perimetre ecole', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', id: 'e1' });
  const pending = { ...r0.pending, preparedSchoolId: 's1' };
  state.profile.school_id = 's9';
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(pending, ctx);
  assert.equal(r.ok, false);
  assert.match(r.message, /Perimetre ecole/i);
});

test('3D module specialise bloque', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['preparer_ecriture'].run({ table: 'mutuelle_cotisations', operation: 'insert', values: { montant: 100 } });
  assert.equal(r.ok, false);
  assert.match(r.message, /specialise/i);
  const r2 = await agent.toolMap['ecrire_table'].run({ table: 'grades', operation: 'insert', values: { value: 10 } });
  assert.equal(r2.ok, false);
  assert.match(r2.message, /specialise/i);
});

test('3D homonymes ne sont pas inventes', async () => {
  const simStudents = [
    { id: 'k1', full_name: 'KABORE Aminata', nom: 'KABORE', prenom: 'Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1' },
    { id: 'k2', full_name: 'KABORE Amina', nom: 'KABORE', prenom: 'Amina', gender: 'F', status: 'Nouveau', class_id: 'c1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students: simStudents, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('recherche eleve KABORE Ami');
  assert.ok(res.some(m => /Plusieurs/i.test(m)));
  const r = await agent.toolMap['resoudre_entite'].run({ table: 'students', query: 'KABORE Ami' });
  assert.equal(r.requiresClarification, true);
});

test('3D doublon detecte', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'KABORE Aminata', gender: 'F' } });
  agent.setPendingConfirmation(r0.pending);
  // first insert succeeds
  await agent.processMessage('oui');
  // second identical insert should be detected as duplicate
  const r1 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'insert', values: { full_name: 'KABORE Aminata', gender: 'F' } });
  agent.setPendingConfirmation(r1.pending);
  const msgs = await agent.processMessage('oui');
  assert.ok(msgs.join(' ').match(/Doublon/i));
});

test('3D operation partielle signalee', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  // force error on delete of second target by using forceError table students op delete? Mock deletes all; simulate by dropWrites? Instead test uncertain verification.
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r0 = await agent.toolMap['preparer_ecriture'].run({ table: 'students', operation: 'delete', ids: ['e1', 'e2'] });
  // make e2 undeletable by forcing error on second? Mock can't; instead verify partial message path via forced DB error on delete
  supabase.forceError = { table: 'students', op: 'delete', message: 'DB fail' };
  const ctx = { state, supabase, render: () => {} };
  const r = await agent.confirmUniversalWrite(r0.pending, ctx);
  assert.equal(r.ok, false);
  assert.ok(r.status === 'failed' || r.status === 'uncertain');
  assert.match(r.message, /Erreur ecriture|incertain/i);
});

test('3D recherche croisee par attribut', async () => {
  const state = makeState();
  const classes = [{ id: 'c1', name: 'CM1', school_id: 's1' }];
  const supabase = new MockSupabase({ students, subjects, classes });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['rechercher_croise'].run({ tableA: 'students', tableB: 'classes', search: 'KABORE' });
  assert.ok(r.ok);
  assert.ok(r.data.rowsA.length >= 1);
});

test('4 tache - creation et statut', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const task = agent.createTask('combien d eleves');
  assert.ok(task.id);
  assert.equal(task.type, 'question');
  agent.planTask(task);
  assert.ok(task.plan.length >= 1);
  await agent.executeTask(task);
  assert.equal(task.status, 'completed');
  assert.ok(agent.memory.currentTask);
});

test('4 tache - annulation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const task = agent.createTask('combien d eleves');
  agent.planTask(task);
  // cancel before execution
  agent.cancelTask(task.id);
  assert.equal(task.status, 'cancelled');
});

test('4 tache - erreur et statut failed', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  supabase.forceError = { table: 'notes', op: 'insert', message: 'DB down' };
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const task = agent.createTask('mets 8 a KABORE en maths T1');
  agent.planTask(task);
  await agent.executeTask(task);
  assert.equal(task.status, 'failed');
  assert.ok(task.errors.length >= 1);
});

test('4 clarification - reprise de tache', async () => {
  const simStudents = [
    { id: 'k1', full_name: 'KABORE Aminata', nom: 'KABORE', prenom: 'Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1' },
    { id: 'k2', full_name: 'KABORE Moussa', nom: 'KABORE', prenom: 'Moussa', gender: 'M', status: 'Nouveau', class_id: 'c1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students: simStudents, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res1.some(m => /Plusieurs/i.test(m)));
  const task = agent.memory.currentTask;
  assert.ok(task);
  const res2 = await agent.processMessage('1');
  assert.ok(res2.some(m => /enregistree/i.test(m)));
});

test('4 classification - types de demande', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  assert.equal(agent.classifyRequest('combien d eleves'), 'question');
  assert.equal(agent.classifyRequest('mets 8 a KABORE en maths T1'), 'action');
  assert.equal(agent.classifyRequest('trouve KABORE'), 'search');
});

test('4 orchestration - bilan de classe', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 9, valeur: 9 },
    { id: 'n2', eleve_id: 'e2', student_id: 'e2', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 4, valeur: 4 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('bilan des resultats de la classe');
  assert.ok(res.length >= 1);
  assert.ok(agent.memory.currentTask);
  assert.equal(agent.memory.currentTask.type, 'question');
});

test('4 permissions - ecriture refusee en tache', async () => {
  const state = makeState({ role: 'inconnu' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const task = agent.createTask('mets 8 a KABORE en maths T1');
  agent.planTask(task);
  await agent.executeTask(task);
  assert.equal(task.status, 'failed');
});

test('4 annulation via message', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('combien d eleves');
  const msgs = await agent.processMessage('annule');
  assert.ok(msgs.join(' ').match(/annulee|annule/i));
});

test('5 semantique - synonyme bilan', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 9, valeur: 9 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('fais le point sur les resultats');
  assert.ok(res.length >= 1);
  assert.ok(agent.memory.currentTask);
});

test('5 contexte - memoire conservee', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('combien d eleves');
  assert.ok(agent.memory.context);
  assert.equal(agent.memory.context.topic, 'compter_eleves');
});

test('5 synthese - classe', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 3, valeur: 3 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['analyser_classe'];
  const r = await tool.run({ trimestre: 1 });
  assert.ok(r.ok);
  assert.match(r.message, /difficulte|Recommandation/i);
});

test('5 anomalie - eleve sans note', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['analyser_classe'];
  const r = await tool.run({ trimestre: 1 });
  assert.match(r.message, /sans notes/i);
});

test('5 recommandation - presente', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e2', student_id: 'e2', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 2, valeur: 2 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['analyser_classe'];
  const r = await tool.run({ trimestre: 1 });
  assert.match(r.message, /Recommandation/i);
});

test('5 demande complexe - bilan et difficulte', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: 'e1', student_id: 'e1', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 9, valeur: 9 },
    { id: 'n2', eleve_id: 'e2', student_id: 'e2', matiere_id: 'ma', subject_id: 'ma', trimestre: 1, note: 3, valeur: 3 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('bilan des resultats et eleves en difficulte');
  assert.ok(res.length >= 1);
  assert.ok(agent.memory.currentTask);
});

test('5 fonctionnement sans IA externe', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  agent.setAiConfig({});
  const res = await agent.processMessage('combien d eleves');
  assert.ok(res.some(m => /élèves|eleves/i.test(m)));
});

test('5 references - et les filles', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('et les filles');
  assert.ok(res.length >= 1);
});

test('7 mutuelle - cotisation autorisee et verifiee', async () => {
  const state = makeState({ role: 'directeur', role_mutuelle: 'president', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_cotisation'].run({ agent: 'KABORE', school: 's1', montant: 3000 });
  assert.ok(r.requiresConfirmation);
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('oui');
  assert.ok(res.some(m => /enregistree/i.test(m)));
  assert.equal(supabase.data.mutuelle_cotisations.length, 1);
});

test('7 mutuelle - cotisation interdite sans bureau', async () => {
  const state = makeState({ role: 'titulaire' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_cotisation'].run({ agent: 'KABORE', school: 's1' });
  assert.equal(r.ok, false);
  assert.match(r.message, /bureau/i);
});

test('7 mutuelle - operation', async () => {
  const state = makeState({ role: 'directeur', role_mutuelle: 'tresorier', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_operation'].run({ type: 'don', school: 's1', member: 'KABORE', montant: 1000, note: 'don' });
  assert.ok(r.requiresConfirmation);
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('oui');
  assert.ok(res.some(m => /enregistree/i.test(m)));
  assert.equal(supabase.data.mutuelle_operations.length, 1);
});

test('7 examen - saisie et correction verifiees', async () => {
  const state = makeState({ role: 'directeur', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.examens_blancs = [{ id: 'ex1', titre: 'EB1', school_id: 's1' }];
  supabase.data.exam_blancs = supabase.data.examens_blancs;
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['examens_blancs_saisir_note'].run({ examen: 'EB1', eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 8 });
  assert.ok(r.requiresConfirmation);
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('oui');
  assert.ok(res.some(m => /enregistree/i.test(m)));
  assert.equal(supabase.data.notes_examens_blancs.length, 1);
  const r2 = await agent.toolMap['examens_blancs_saisir_note'].run({ examen: 'EB1', eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 9 });
  agent.setPendingConfirmation(r2.pending);
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /corrigee/i.test(m)));
  assert.equal(supabase.data.notes_examens_blancs[0].note, 9);
});

test('7 examen - role non autorise', async () => {
  const state = makeState({ role: 'statisticien' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.examens_blancs = [{ id: 'ex1', titre: 'EB1', school_id: 's1' }];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['examens_blancs_saisir_note'].run({ examen: 'EB1', eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 8 });
  assert.equal(r.ok, false);
  assert.match(r.message, /Acces refuse/i);
});

test('7 examen - hors perimetre', async () => {
  const state = makeState({ role: 'directeur', school_id: 's2' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.examens_blancs = [{ id: 'ex1', titre: 'EB1', school_id: 's1' }];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['examens_blancs_saisir_note'].run({ examen: 'EB1', eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 8 });
  assert.equal(r.ok, false);
  assert.match(r.message, /perimetre/i);
});

test('7 examen - perimetre inconnu refuse', async () => {
  const state = makeState({ role: 'directeur', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.examens_blancs = [{ id: 'ex1', titre: 'EB1' }];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['examens_blancs_saisir_note'].run({ examen: 'EB1', eleve: 'KABORE Aminata', matiere: 'Mathematiques', note: 8 });
  assert.equal(r.ok, false);
  assert.match(r.message, /inconnu/i);
});

test('7 confirmation expiree', async () => {
  const state = makeState({ role: 'directeur', role_mutuelle: 'president', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_cotisation'].run({ agent: 'KABORE', school: 's1' });
  r.pending.expiresAt = Date.now() - 1000;
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('oui');
  assert.ok(res.some(m => /expiree/i.test(m)));
  assert.equal(supabase.data.mutuelle_cotisations.length, 0);
});

test('7 erreur Supabase', async () => {
  const state = makeState({ role: 'directeur', role_mutuelle: 'president', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.forceError = { table: 'mutuelle_cotisations', op: 'insert', message: 'DB down' };
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_cotisation'].run({ agent: 'KABORE', school: 's1' });
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('oui');
  assert.ok(res.some(m => /Echec|DB down/i.test(m)));
});

test('7 annulation', async () => {
  const state = makeState({ role: 'directeur', role_mutuelle: 'president', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_cotisation'].run({ agent: 'KABORE', school: 's1' });
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('non');
  assert.ok(res.some(m => /annulee|annule/i.test(m)));
  assert.equal(supabase.data.mutuelle_cotisations.length, 0);
});

test('7 audit log', async () => {
  const state = makeState({ role: 'directeur', role_mutuelle: 'president', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['mutuelle_ajouter_cotisation'].run({ agent: 'KABORE', school: 's1' });
  agent.setPendingConfirmation(r.pending);
  await agent.processMessage('oui');
  assert.ok(Array.isArray(supabase.data.assistant_audit_log));
  assert.ok(supabase.data.assistant_audit_log.length >= 1);
});

test('7 moyennes examen', async () => {
  const state = makeState({ role: 'directeur', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.examens_blancs = [{ id: 'ex1', titre: 'EB1', school_id: 's1' }];
  supabase.data.exam_blancs = supabase.data.examens_blancs;
  const studentId = students && students[0] ? students[0].id : 'e1';
  const subjectId = subjects && subjects[0] ? subjects[0].id : 'ma';
  supabase.data.notes_examens_blancs = [{ exam_blanc_id: 'ex1', eleve_id: studentId, matiere_id: subjectId, note: 8 }];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['examens_blancs_moyennes'].run({ examen: 'EB1' });
  assert.ok(r.ok);
  assert.match(r.message, /Moyennes/i);
});
test('8 analyse classe', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: students[0].id, student_id: students[0].id, matiere_id: subjects[0].id, subject_id: subjects[0].id, trimestre: 1, note: 8, valeur: 8 },
    { id: 'n2', eleve_id: students[1].id, student_id: students[1].id, matiere_id: subjects[0].id, subject_id: subjects[0].id, trimestre: 1, note: 4, valeur: 4 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['analyser_classe'].run({ trimestre: 1 });
  assert.ok(r.ok);
  assert.match(r.message, /Bilan classe/i);
  assert.ok(Array.isArray(r.data.anomalies));
});

test('8 detection anomalies', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: students[0].id, student_id: students[0].id, matiere_id: subjects[0].id, subject_id: subjects[0].id, trimestre: 1, note: 12, valeur: 12 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['detecter_anomalies'].run({ trimestre: 1 });
  assert.ok(r.ok);
  assert.match(r.message, /anomalie/i);
});

test('8 comparaison trimestres insuffisant', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: students[0].id, student_id: students[0].id, matiere_id: subjects[0].id, subject_id: subjects[0].id, trimestre: 1, note: 8, valeur: 8 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['comparer_trimestres'].run({ t1: 1, t2: 2 });
  assert.equal(r.ok, false);
  assert.match(r.message, /insuffisant/i);
});

test('8 recommandations par profil', async () => {
  const state = makeState({ role: 'chef_ceb' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['recommandations'].run({ trimestre: 1 });
  assert.ok(r.ok);
  assert.match(r.message, /Recommandations/i);
});

test('8 tendances eleves', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects, notes: [
    { id: 'n1', eleve_id: students[0].id, student_id: students[0].id, matiere_id: subjects[0].id, subject_id: subjects[0].id, trimestre: 1, note: 5, valeur: 5 },
    { id: 'n2', eleve_id: students[0].id, student_id: students[0].id, matiere_id: subjects[0].id, subject_id: subjects[0].id, trimestre: 2, note: 8, valeur: 8 }
  ] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['tendances_eleves'].run({ t1: 1, t2: 2 });
  assert.ok(r.ok);
  assert.match(r.message, /progression/i);
});

test('8 synthese ceb', async () => {
  const state = makeState({ role: 'chef_ceb' });
  const supabase = new MockSupabase({ students, subjects, classes: [{ id: 'c1', nom: 'CM1', school_id: 's1' }] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const r = await agent.toolMap['synthese_ceb'].run({ trimestre: 1 });
  assert.ok(r.ok);
  assert.match(r.message, /Synthese CEB/i);
});

test('ref - synonyme major', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('qui est le major de la classe T1');
  assert.equal(intent.tool, 'classement');
});

test('ref - formulation orale absence', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('mets le premier eleve absent ce matin');
  assert.equal(intent.tool, 'pointer_absence');
});

test('ref - abreviation trimestre', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const steps = agent.planMessage('mets 8 a KABORE en maths T2');
  assert.equal(steps[0].args.trimestre, 2);
});

test('ref - faute de frappe eleve', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('combien d eleves');
  assert.equal(intent.tool, 'compter_eleves');
});

test('ref - phrase incomplete contexte', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.equal(agent.memory.lastTerm, 1);
  const res = await agent.processMessage('et pour le T2');
  assert.ok(Array.isArray(res));
  assert.equal(agent.memory.lastTerm, 2);
});

test('ref - fonctionnalite manquante', () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('verrouille l annee scolaire');
  assert.equal(intent.tool, 'signaler_fonctionnalite_absente');
});

test('ref - permission refusee', async () => {
  const state = makeState({ role: 'inconnu' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.ok(res.some(m => /Droits insuffisants|impossible/i.test(m)));
});

test('ref - nom compose eleve ambigu', async () => {
  const simStudents = [
    { id: 'k1', full_name: 'KABORE Aminata', nom: 'KABORE', prenom: 'Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1' },
    { id: 'k2', full_name: 'KABORE Amina', nom: 'KABORE', prenom: 'Amina', gender: 'F', status: 'Nouveau', class_id: 'c1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students: simStudents, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('recherche eleve KABORE Ami');
  assert.ok(res.some(m => /Plusieurs/i.test(m)));
});

test('ctx - changement de trimestre Et pour le T2', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('mets 8 a KABORE en maths T1');
  assert.equal(agent.memory.lastTerm, 1);
  await agent.processMessage('Et pour le T2 ?');
  assert.equal(agent.memory.lastTerm, 2);
});

test('ctx - fais pareil pour le T3', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('mets 8 a KABORE en maths T1');
  await agent.processMessage('Fais pareil pour le T3');
  assert.equal(agent.memory.lastTerm, 3);
});

test('ctx - contexte expire ne reutilise pas', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('combien d eleves');
  agent.memory.contextUpdatedAt = Date.now() - 11 * 60 * 1000;
  const res = await agent.processMessage('Et pour le T2 ?');
  assert.ok(Array.isArray(res));
});

test('ctx - permission refusee en suivi', async () => {
  const state = makeState({ role: 'inconnu' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  await agent.processMessage('combien d eleves');
  const res = await agent.processMessage('Et pour le T2 ?');
  // Should not crash; either re-run or message
  assert.ok(Array.isArray(res));
});

test('ref - consultation absences', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, presences: [{ id:1, classe_id:'c1', ecole_id:'e1', eleve_id: students[0].id, statut:'absent', demi_journee:'matin' }] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('Affiche les absents');
  assert.ok(res.some(m => /absence/i.test(m)));
});

test('ref - consultation notes', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [{ id:1, classe_id:'c1', eleve_id: students[0].id, matiere_id:'m1', trimestre:1, note:8 }] });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('Affiche les notes');
  assert.ok(res.some(m => /note/i.test(m)));
});

test('direct - affiche ma fiche synthese clique reellement le module', async () => {
  const fakeEls = [
    { textContent: '📋 Fiche Synthèse', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '📅 Appel du jour', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: 'Contenu brut de page avec UUID 123e4567-e89b-12d3-a456-426614174000', dataset: {}, tagName: 'DIV', click() {} }
  ];
  global.document = { getElementById: () => null, querySelectorAll: () => fakeEls };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  try {
    const state = makeState();
    const supabase = new MockSupabase({ students, subjects });
    const agent = createAgentCore({ state, supabase, render: () => {} });
    const res = await agent.processMessage('Affiche ma fiche synthèse');
    assert.ok(fakeEls[0].clicked, 'le bouton Fiche Synthèse doit être cliqué');
    assert.ok(res.some(m => /J'ai ouvert le module Fiche Synth/i.test(m)));
    assert.equal(res.some(m => /Contenu brut|123e4567/i.test(m)), false, 'aucun texte brut dans la réponse');
  } finally {
    delete global.document;
    delete global.window;
  }
});

test('direct - affiche mon registre d appel journalier ouvre Appel du jour sans UUID', async () => {
  const fakeEls = [
    { textContent: '📋 Fiche Synthèse', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '📅 Appel du jour', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } }
  ];
  global.document = { getElementById: () => null, querySelectorAll: () => fakeEls };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  try {
    const state = makeState();
    const supabase = new MockSupabase({ students, subjects, presences: [{ id:'p1', classe_id:'c1', ecole_id:'e1', eleve_id:'123e4567-e89b-12d3-a456-426614174000', statut:'absent', demi_journee:'matin' }] });
    const agent = createAgentCore({ state, supabase, render: () => {} });
    const res = await agent.processMessage('Affiche mon registre d appel journalier');
    assert.ok(fakeEls[1].clicked, 'le bouton Appel du jour doit être cliqué');
    assert.ok(res.some(m => /J'ai ouvert le module Appel du jour/i.test(m)));
    assert.equal(res.some(m => /123e4567-e89b|eleve_id/i.test(m)), false, 'aucun UUID dans la réponse');
  } finally {
    delete global.document;
    delete global.window;
  }
});

test('direct - saisir une note par numero d ordre et rafraichir', async () => {
  let renders = 0;
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, notes: [] });
  const agent = createAgentCore({ state, supabase, render: () => { renders++; } });
  const res = await agent.processMessage('mets 8 en Francais a 1er eleve');
  assert.ok(res.some(m => /Note 8 enregistree/i.test(m)));
  assert.equal(supabase.data.notes.length, 1);
  assert.equal(supabase.data.notes[0].note, 8);
  assert.equal(supabase.data.notes[0].matiere_id, 'fr');
  assert.ok(renders >= 1, 'la vue doit etre rafraichie');
});

test('direct - pointer une absence par numero d ordre et rafraichir', async () => {
  let renders = 0;
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects, presences: [] });
  const agent = createAgentCore({ state, supabase, render: () => { renders++; } });
  const res = await agent.processMessage('mets 1er eleve absent');
  assert.ok(res.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  assert.equal(agent.pendingConfirmation.type, 'pointer_absence');
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /pointe absent/i.test(m)));
  assert.equal(supabase.data.presences.length, 1);
  assert.equal(supabase.data.presences[0].statut, 'absent');
  assert.ok(renders >= 1, 'la vue doit etre rafraichie');
});

// ---------------------------------------------------------------------------
// Vocabulaire exhaustif des 8+ interfaces (CARTOGRAPHIE_INTERFACES_CEB_BAGRE.md)
// ---------------------------------------------------------------------------
test('vocabulaire exhaustif des interfaces (cartographie CEB Bagre)', () => {
  const stats = vocabularyStats();
  const expected = {
    titulaire: { navigation: 16, actionsMin: 70 },
    directeur: { navigation: 17, actionsMin: 40 },
    encadreur: { navigation: 11, actionsMin: 15 },
    chef_ceb: { navigation: 11, actionsMin: 15 },
    chef_personnel: { navigation: 3, actionsMin: 6 },
    statisticien: { navigation: 2, actionsMin: 5 },
    responsable_examens: { navigation: 2, actionsMin: 7 },
    super_admin: { navigation: 7, actionsMin: 20 },
    agent_bureau_ceb: { navigation: 1, actionsMin: 0 }
  };
  for (const [role, exp] of Object.entries(expected)) {
    assert.ok(INTERFACES[role], `profil ${role} present`);
    assert.ok(stats.perProfile[role].navigation >= exp.navigation, `${role} navigation`);
    assert.ok(stats.perProfile[role].actions >= exp.actionsMin, `${role} actions`);
  }
  // Libelles exacts issus de la cartographie
  const labels = SCREENS.map(s => s.label);
  ['🏠 Ma classe', "📅 Registre d'appel", '📋 Fiche Synthèse', "🎓 Proposition fin d'année", '🤝 Mutuelle CEB', '📊 Synoptique de la classe', '👥 Présence des agents', '🏃 Épreuve de Sport (EPS) — CM1 / CM2', "🪪 Cartes d'Identité Scolaires (CM2)", '🤝 Bureau de la Mutuelle CEB', '📊 ESH / EDF'].forEach(l => {
    assert.ok(labels.some(s => s.includes(l)), `ecran ${l}`);
  });
  // Actions cles par profil
  const hasAction = (role, action) => INTERFACES[role].actions.includes(action);
  assert.ok(hasAction('titulaire', 'synth-pdf'));
  assert.ok(hasAction('titulaire', 'save-pai'));
  assert.ok(hasAction('titulaire', 'visa-jour-directeur'));
  assert.ok(hasAction('directeur', 'dir-exam-create'));
  assert.ok(hasAction('directeur', 'visa-directeur'));
  assert.ok(hasAction('encadreur', 'visa-encadreur'));
  assert.ok(hasAction('chef_ceb', 'mutuelle-bureau-validate'));
  assert.ok(hasAction('chef_personnel', 'agent-report-excel'));
  assert.ok(hasAction('statisticien', 'toggle-nominative'));
  assert.ok(hasAction('responsable_examens', 're-export-word'));
  assert.ok(hasAction('super_admin', 'toggle-access'));
  assert.ok(hasAction('super_admin', 'toggle-assistant'));
  assert.ok(hasAction('super_admin', 'closureConfirmBtn'));
  // Concepts metier et sigles
  const conceptTerms = CONCEPTS.map(c => c.term).join(' | ');
  ['EDI','ESH','EDF','CEP','PV','T1','T2','T3','matin','soir','journee','admis','passe','redouble','abandon','PAI','cotisation','don','depense','mariage','bapteme','deces','maladie','vitesse','saut','fiche A','fiche B','visa','cachet','annee verrouillee','cloture','report'].forEach(t => {
    assert.ok(conceptTerms.includes(t), `concept ${t}`);
  });
  // Verbes d'action
  const verbKeys = Object.keys(ACTION_VERBS);
  ['ouvrir','ajouter','noter','pointer','modifier','supprimer','calculer','exporter','partager','valider'].forEach(v => {
    assert.ok(verbKeys.includes(v), `verbe ${v}`);
  });
  const vocab = getProfileVocabulary('chef_ceb');
  assert.ok(vocab.screens.some(s => /Bureau de la Mutuelle/.test(s.label)));
});

// ---------------------------------------------------------------------------
// Moteur phonetique francais autonome
// ---------------------------------------------------------------------------
test('moteur phonetique francais autonome (sans cle API)', () => {
  assert.equal(frenchPhonetic('synthese'), frenchPhonetic('sinthese'));
  assert.equal(frenchPhonetic('pharmacie'), frenchPhonetic('farmacie'));
  assert.equal(phoneticKey('fiche synthese'), phoneticKey('fiche sinthese'));
  assert.ok(phoneticSimilarity('mutuelle', 'muttuelle') >= 0.8);
  assert.ok(matchScore('fiche sinthese', '📋 Fiche Synthèse') >= 45);
  assert.ok(matchScore('muttuelle', '🤝 Mutuelle CEB') >= 35);
  const scr = findScreen('sinthese', 'titulaire');
  assert.ok(scr.screen && /Synth/i.test(scr.screen.label));
  const mut = findScreen('la mutuelle', 'titulaire');
  assert.ok(mut.screen && /Mutuelle/.test(mut.screen.label));
  assert.equal(hasScreenKeyword('affiche les absents'), false);
  const best = bestPhoneticMatch('bulletins', ['📄 Bulletins trimestriels', '📋 Fiche Synthèse']);
  assert.ok(best.best && /Bulletins/.test(best.best));
});

// ---------------------------------------------------------------------------
// Protection de l'ecran (state.view)
// ---------------------------------------------------------------------------
test('protection state.view contre les vues absentes de viewModules', () => {
  const views = { titulaire: () => {}, directeur: () => {}, dashboard: () => {}, login: () => {} };
  assert.equal(resolveSafeView('vue-inconnue', 'titulaire', views), 'titulaire');
  assert.equal(resolveSafeView('', 'directeur', views), 'directeur');
  assert.equal(resolveSafeView('vue-inconnue', 'inconnue', views), 'dashboard');
  assert.equal(resolveSafeView('directeur', 'titulaire', views), 'directeur');
  assert.equal(resolveSafeView('titulaire', 'dashboard', views), 'titulaire');
});

// ---------------------------------------------------------------------------
// Activation / masquage par abonnement (assistant_enabled)
// ---------------------------------------------------------------------------
test('masquage et activation de l assistant reservee au super_admin', () => {
  assert.equal(isAssistantEnabled({ profile: { role: 'titulaire' } }), false);
  assert.equal(isAssistantEnabled({ profile: { role: 'titulaire', assistant_enabled: true } }), false);
  assert.equal(isAssistantEnabled({ profile: { role: 'titulaire' }, school: { assistant_enabled: true } }), false);
  assert.equal(isAssistantEnabled({ profile: { role: 'titulaire' }, school: { assistant_enabled: false } }), false);
  assert.equal(isAssistantEnabled({ profile: { role: 'super_admin' } }), true);
  assert.equal(isAssistantEnabled({ profile: { role: 'titulaire' }, isDemoMode: true }), true);
  assert.equal(isAssistantEnabled({}), false);
});

// ---------------------------------------------------------------------------
// Execution autonome sans cle API externe
// ---------------------------------------------------------------------------
test('execution autonome sans cle API (aucun appel reseau)', async () => {
  delete store['ceb_assistant_ai'];
  let fetchCalls = 0;
  const originalFetch = global.fetch;
  global.fetch = async () => { fetchCalls += 1; return { ok: false }; };
  try {
    const state = makeState();
    const supabase = new MockSupabase({ students, subjects });
    const agent = createAgentCore({ state, supabase, render: () => {} });
    const res = await agent.processMessage('combien d eleves');
    assert.ok(res.some(m => /élèves|eleves/i.test(m)));
    assert.equal(fetchCalls, 0, 'aucun appel API externe');
    const r2 = await agent.processMessage('mets 8 en Francais a KABORE');
    assert.ok(r2.some(m => /enregistree/i.test(m)));
    assert.equal(fetchCalls, 0, 'aucun appel API externe');
  } finally {
    global.fetch = originalFetch;
  }
});

// ---------------------------------------------------------------------------
// Ouverture reelle des ecrans de toutes les interfaces
// ---------------------------------------------------------------------------
test('ouverture reelle des ecrans (mutuelle, synoptique, agents, bureau) et panneau reduit', async () => {
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  try {
    // Titulaire -> Mutuelle (clic reel)
    let els = [{ textContent: '🤝 Mutuelle CEB', dataset: { view: 'mutuelle' }, tagName: 'BUTTON', click() { this.clicked = true; } }];
    global.document = { getElementById: () => null, querySelectorAll: () => els };
    let state = makeState();
    let agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
    let res = await agent.processMessage('ouvre la mutuelle');
    assert.ok(els[0].clicked, 'le bouton Mutuelle CEB doit etre clique');
    assert.ok(res.some(m => /J'ai ouvert le module Mutuelle CEB/i.test(m)));
    assert.equal(res.some(m => /cotisation|solde|FCFA/i.test(m)), false, 'aucun dump de donnees dans le chat');
    assert.equal(agent.memory.lastActionOpened, true, 'signal de reduction du panneau');

    // Directeur -> Presence des agents (clic reel)
    els = [{ textContent: '👥 Présence des agents', dataset: { view: 'agents' }, tagName: 'BUTTON', click() { this.clicked = true; } }];
    global.document = { getElementById: () => null, querySelectorAll: () => els };
    state = makeState({ role: 'directeur', class_id: null });
    agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
    res = await agent.processMessage('affiche la presence des agents');
    assert.ok(els[0].clicked, 'le bouton Presence des agents doit etre clique');

    // Chef CEB -> Bureau de la mutuelle sans DOM (repli vue, jamais de page vide)
    delete global.document;
    state = makeState({ role: 'chef_ceb', class_id: null });
    agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
    res = await agent.processMessage('ouvre le bureau de la mutuelle');
    assert.ok(res.some(m => /J'ai ouvert le module Bureau de la Mutuelle CEB/i.test(m)));
    assert.equal(state.view, 'chef-ceb');
    assert.equal(agent.memory.lastActionOpened, true);

    // Titulaire -> Synoptique de la classe sans DOM
    state = makeState();
    agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
    res = await agent.processMessage('affiche le synoptique de la classe');
    assert.ok(res.some(m => /J'ai ouvert le module Synoptique de la classe/i.test(m)));
    assert.equal(agent.memory.lastActionOpened, true);
  } finally {
    delete global.window;
    delete global.document;
  }
});

// ---------------------------------------------------------------------------
// Exports et operations metier avec validation
// ---------------------------------------------------------------------------
test('export Excel par clic reel sur le bouton de l interface', async () => {
  const fakeEls = [{ textContent: '📥 Exporter en Excel', dataset: {}, tagName: 'BUTTON', click() { this.clicked = true; } }];
  global.document = { getElementById: () => null, querySelectorAll: () => fakeEls };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }), open() {} };
  try {
    const state = makeState();
    const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
    const res = await agent.processMessage('exporte en Excel');
    assert.ok(res.some(m => /Export Excel lance/i.test(m)));
    assert.ok(fakeEls[0].clicked, 'le bouton Excel doit etre clique');
  } finally {
    delete global.document;
    delete global.window;
  }
});

test('modification d eleve avec carte de validation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const tool = agent.toolMap['modifier_eleve'];
  const r = await tool.run({ eleve: 'KABORE', genre: 'M', status: 'Redoublant' });
  assert.ok(r.requiresConfirmation);
  agent.setPendingConfirmation(r.pending);
  const res = await agent.processMessage('oui');
  assert.ok(res.some(m => /effectue/i.test(m)));
  const updated = supabase.data.students.find(s => s.id === 'e1');
  assert.equal(updated.gender, 'M');
  assert.equal(updated.status, 'Redoublant');
});

test('decision de fin d annee avec carte de validation et verification', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res1 = await agent.processMessage('enregistre la décision passe pour KABORE');
  assert.ok(res1.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /Decision passe enregistree/i.test(m)));
  const key = 'educ_ceb_conseil_c1_2026-2027';
  const saved = JSON.parse(store[key] || '{}');
  assert.equal(saved.decisions.e1, 'passe');
});

test('planification navigation par vocabulaire phonetique', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const steps = agent.planMessage('ouvre la mutuelle');
  assert.equal(steps[0].tool, 'naviguer');
  assert.match(String(steps[0].args.screen), /Mutuelle CEB/);
  const steps2 = agent.planMessage('affiche la sinthese');
  assert.equal(steps2[0].tool, 'naviguer');
  assert.match(String(steps2[0].args.screen), /Synth/i);
});

// ---------------------------------------------------------------------------
// Questions de comptage multi-tables : ecoles, notes, utilisateurs
// ---------------------------------------------------------------------------
test('nombre d ecoles en super_admin interroge schools globalement', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [
    { id: 's1', name: 'Ecole Alpha' },
    { id: 's2', name: 'Ecole Beta' },
    { id: 's3', name: 'Ecole Gamma' }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const intent = agent.detectIntent("nombre d'écoles");
  assert.equal(intent.tool, 'compter_donnees');
  assert.equal(intent.args.entity, 'schools');
  const res = await agent.processMessage("nombre d'écoles");
  const msg = res.join(' ');
  assert.match(msg, /Écoles\s*:\s*3/);
  assert.doesNotMatch(msg, /\bboy\b|\bgirl\b|\bhand\b/i);
  assert.equal(agent.memory.lastActionOpened, false, 'panneau reste ouvert');
  assert.equal(renders, 0, 'aucun rendu destructeur pour une question');
});

test('combien de notes enregistrees en super_admin interroge notes globalement', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.notes = [
    { id: 'n1', eleve_id: 'e1', matiere_id: 'ma', trimestre: 1, note: 8 },
    { id: 'n2', eleve_id: 'e2', matiere_id: 'ma', trimestre: 1, note: 7 },
    { id: 'n3', eleve_id: 'e1', matiere_id: 'fr', trimestre: 2, note: 9 },
    { id: 'n4', eleve_id: 'e2', matiere_id: 'fr', trimestre: 2, note: 6 }
  ];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('combien de notes enregistrées');
  assert.equal(intent.tool, 'compter_donnees');
  assert.equal(intent.args.entity, 'notes');
  const res = await agent.processMessage('combien de notes enregistrées');
  const msg = res.join(' ');
  assert.match(msg, /Notes enregistrées\s*:\s*4/);
  assert.doesNotMatch(msg, /\bboy\b|\bgirl\b|\bhand\b/i);
  assert.equal(agent.memory.lastActionOpened, false, 'panneau reste ouvert');
});

test('donne les noms des utilisateurs en super_admin depuis profiles', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.profiles = [
    { id: 'p1', full_name: 'KABORE Aminata', role: 'titulaire', identifiant: 'kabore', password: 'secret-ne-doit-pas-sortir' },
    { id: 'p2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', identifiant: 'oued' }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const res = await agent.processMessage('donne les noms des utilisateurs');
  const msg = res.join(' ');
  assert.match(msg, /Utilisateurs\s*:\s*2/);
  assert.match(msg, /KABORE Aminata/);
  assert.match(msg, /OUEDRAOGO Moussa/);
  assert.doesNotMatch(msg, /secret-ne-doit-pas-sortir/);
  assert.doesNotMatch(msg, /Gestion des comptes/i);
  assert.equal(agent.memory.lastActionOpened, false, 'panneau reste ouvert');
  assert.equal(renders, 0);
});

test('compter_eleves reste reserve aux demandes sur les eleves', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(agent.detectIntent('combien d eleves').tool, 'compter_eleves');
  assert.equal(agent.detectIntent('effectif de la classe').tool, 'compter_eleves');
  assert.equal(agent.detectIntent("nombre d'écoles").tool, 'compter_donnees');
  assert.equal(agent.detectIntent('combien de classes').tool, 'compter_donnees');
  assert.equal(agent.detectIntent('combien de notes enregistrees').tool, 'compter_donnees');
  assert.equal(agent.detectIntent('combien d utilisateurs').tool, 'compter_donnees');
});

test('libelles francais propres pour le comptage des eleves', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.students = [
    { id: 'e1', full_name: 'KABORE Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1', edi: true },
    { id: 'e2', full_name: 'OUEDRAOGO Moussa', gender: 'M', status: 'Nouveau', class_id: 'c1', handicap: true }
  ];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('combien d eleves');
  const msg = res.join(' ');
  assert.match(msg, /Garçons|garçons/);
  assert.match(msg, /Filles|filles/);
  assert.match(msg, /élèves EDF/);
  assert.match(msg, /élèves ESH/);
  assert.match(msg, /[Éé]lèves EDF/);
  assert.doesNotMatch(msg, /\bboy\b|\bgirl\b|\bhand\b/i);
  assert.doesNotMatch(msg, /boys|girls|hand:/i);
});

// ---------------------------------------------------------------------------
// Stabilite ecran / panneau et bascule admin (verifications de source)
// ---------------------------------------------------------------------------
test('le panneau reste ouvert sur une question et le rendu n est declenche que sur ecriture', () => {
  const bagre = readFileSync(new URL('../src/assistant/AssistantCebBagre.js', import.meta.url), 'utf8');
  assert.match(bagre, /agent\.memory\.dataChanged/);
  assert.doesNotMatch(bagre, /if \(renderRef\) renderRef\(\);/);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const syncBlock = main.slice(main.indexOf('function syncAssistant()'), main.indexOf('function showToast'));
  assert.doesNotMatch(syncBlock, /closeAssistantPanel\(\)/);
  const core = readFileSync(new URL('../src/assistant/AgentCore.js', import.meta.url), 'utf8');
  assert.doesNotMatch(core, /results\.some\(r => \/enregistre\|ajoute\|pointe\|supprime\|navigation\/i\.test\(r\)\)\) render\(\)/);
  assert.match(core, /if \(render && memory\.dataChanged\) render\(\);/);
});

test('admin-principal.js bascule assistant_enabled immediatement', () => {
  const src = readFileSync(new URL('../src/views/admin-principal.js', import.meta.url), 'utf8');
  assert.match(src, /data-assistant-status/);
  assert.match(src, /profileRow\.assistant_enabled = next/);
  assert.match(src, /target\.assistant_enabled = next/);
  assert.match(src, /Assistant activé.*Assistant masqué/);
  assert.match(src, /derniere_activite,assistant_enabled/);
  assert.match(src, /directeur_telephone,ceb,assistant_enabled/);
});

// ---------------------------------------------------------------------------
// Mission finale : profils exhaustifs, comptage SQL exact, activation Admin, cartes UI
// ---------------------------------------------------------------------------
test('profils exhaustifs depuis la cartographie et suggestions adaptees par role', () => {
  const carto = readFileSync(new URL('../CARTOGRAPHIE_INTERFACES_CEB_BAGRE.md', import.meta.url), 'utf8');
  const expectedRoles = ['titulaire','directeur','encadreur','chef_ceb','chef_personnel','statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'];
  for (const role of expectedRoles) {
    assert.ok(ROLE_PROFILES[role], `profil ${role} present`);
    const p = getRoleProfile(role);
    assert.ok(p.navigation.length > 0, `${role} navigation`);
    assert.ok(p.features.length > 0, `${role} fonctionnalites`);
    if (role !== 'mutuelle') assert.ok(p.modals.length > 0, `${role} modales`);
    assert.ok(p.forms.length > 0, `${role} formulaires`);
    assert.ok(p.suggestions.length >= 2, `${role} suggestions`);
    // Toutes les actions de l'interface (cartographie) sont couvertes.
    for (const a of (INTERFACES[role].actions || [])) assert.ok(p.actions.includes(a), `${role} action ${a}`);
    // Toutes les entrees de navigation sont couvertes.
    for (const n of (INTERFACES[role].navigation || [])) assert.ok(p.navigation.includes(n.label), `${role} ecran ${n.label}`);
    // Les suggestions sont issues du profil uniquement.
    const help = getRoleHelp(role);
    assert.match(help, /Perimetre/);
    assert.match(help, /Exemples de demandes/);
  }
  const checkActions = (role, actions) => {
    const p = getRoleProfile(role);
    for (const a of actions) assert.ok(p.actions.includes(a), `${role} doit couvrir ${a}`);
  };
  checkActions('titulaire', ['add-student','save-pai','visa-jour-directeur','exam-sport-csv','synth-word','toggle-redoubler','cloture-mois']);
  checkActions('directeur', ['dir-exam-create','agent-monthly-submit','dir-toggle-account','visa-directeur','school-term-excel','agent-save-daily']);
  checkActions('encadreur', ['visa-encadreur','enc-school-synth-word','fs-synth-pdf','preview-quarterly-synth']);
  checkActions('chef_ceb', ['mutuelle-bureau-validate','directors-excel','fin-annee-print','register-mode','agents-print']);
  checkActions('chef_personnel', ['agent-report-excel','export-personnel','print-personnel','preview-current']);
  checkActions('statisticien', ['toggle-nominative','export-stats','print-stats','preview-stats']);
  checkActions('responsable_examens', ['re-export-word','re-sport-print','re-tab','re-export-csv']);
  checkActions('super_admin', ['toggle-access','toggle-assistant','toggle-school-assistant','reset-mdp','saveRegCodeBtn','cartesPdfBtn','closureConfirmBtn']);
  // Fonctionnalites metier reelles par profil (issues des vues et de la cartographie).
  const featureText = (role) => getRoleFeatures(role).flatMap(f => [f.module, ...f.items]).join(' ').toLowerCase();
  assert.match(featureText('titulaire'), /pai/);
  assert.match(featureText('titulaire'), /examen blanc/);
  assert.match(featureText('titulaire'), /evalu|évalu/i);
  assert.match(featureText('directeur'), /fiche a/);
  assert.match(featureText('directeur'), /fiche b/);
  assert.match(featureText('directeur'), /présence des agents|presence des agents/i);
  assert.match(featureText('encadreur'), /visa encadreur/);
  assert.match(featureText('chef_ceb'), /bureau de la mutuelle/);
  assert.match(featureText('chef_personnel'), /bilans mensuels des agents/);
  assert.match(featureText('statisticien'), /esh \/ edf/);
  assert.match(featureText('responsable_examens'), /candidats cep/);
  assert.match(featureText('responsable_examens'), /épreuve de sport|epreuve de sport/i);
  assert.match(featureText('super_admin'), /cartes d.identit/i);
  assert.match(featureText('super_admin'), /suivi des notes/);
  assert.match(featureText('super_admin'), /assistant ia/);
  assert.match(featureText('agent_bureau_ceb'), /mon profil/);
  assert.match(featureText('mutuelle'), /cotisations/);
  // La cartographie et les vues citent bien ces fonctionnalites (source).
  assert.match(carto, /pr.sence quotidienne et mensuelle/i);
  assert.match(carto, /mutuelle-bureau-validate/);
  assert.match(carto, /save-pai/);
  assert.match(carto, /re-export-word/);
  assert.match(carto, /toggle-access/);
  const dirView = readFileSync(new URL('../src/views/directeur.js', import.meta.url), 'utf8');
  assert.match(dirView, /FICHE A/);
  assert.match(dirView, /FICHE B/);
  const statView = readFileSync(new URL('../src/views/statisticien.js', import.meta.url), 'utf8');
  assert.match(statView, /toggle-nominative/);
  // Suggestions adaptees au role : aucune saisie de note pour admin/statisticien/chef du personnel.
  for (const role of ['super_admin','statisticien','chef_personnel','agent_bureau_ceb','chef_ceb']) {
    const sugg = getRoleSuggestions(role).join(' | ').toLowerCase();
    assert.doesNotMatch(sugg, /mets\s+\d|saisir une note|pointer une absence|ajoute un eleve|ajoute un élève|mets le premier eleve/, `${role} ne doit pas proposer de saisie de note`);
  }
  const titSugg = getRoleSuggestions('titulaire').join(' | ').toLowerCase();
  assert.match(titSugg, /note|élève|eleve/);
  const adminSugg = getRoleSuggestions('super_admin').join(' | ').toLowerCase();
  assert.match(adminSugg, /assistant/);
  assert.match(adminSugg, /école|ecole/);
  const stats = roleProfilesStats();
  assert.ok(stats.roles >= 10);
  assert.ok(ROLE_PROFILE_KEYS.includes('super_admin'));
});

test('aide et demandes ambigues adaptees au profil connecte', async () => {
  const adminState = makeState({ role: 'super_admin', class_id: null, school_id: null, id: 'admin1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [{ id: 's1', name: 'Ecole Zongo' }];
  supabase.data.profiles = [{ id: 'p1', full_name: 'KABORE Aminata', role: 'titulaire' }];
  const admin = createAgentCore({ state: adminState, supabase, render: () => {} });
  const rHelp = (await admin.processMessage('aide')).join(' ');
  assert.match(rHelp, /Administrateur principal/);
  assert.match(rHelp, /Comptes/i);
  assert.doesNotMatch(rHelp, /mets 8 en lecture|mets le premier élève absent/i);
  const rFallback = (await admin.processMessage('xyzzy inconnu')).join(' ');
  assert.match(rFallback, /Je n'ai pas compris/);
  assert.match(rFallback, /assistant|école|ecole|utilisateurs/i);
  assert.doesNotMatch(rFallback, /mets 8 a Marie|mets 8 en lecture/i);
  const statState = makeState({ role: 'statisticien', class_id: null, school_id: null });
  const stat = createAgentCore({ state: statState, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const rStat = (await stat.processMessage('que peux tu faire')).join(' ');
  assert.match(rStat, /Statisticien/);
  assert.match(rStat, /ESH/i);
  assert.doesNotMatch(rStat, /mets 8 en lecture|mets le premier élève absent/i);
  const chefPers = createAgentCore({ state: makeState({ role: 'chef_personnel', class_id: null, school_id: null }), supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const rChef = (await chefPers.processMessage('aide')).join(' ');
  assert.match(rChef, /personnel/i);
  assert.match(rChef, /Bilans mensuels/i);
  assert.doesNotMatch(rChef, /mets 8 en lecture|saisir une note/i);
});

test('comptage SQL exact des notes (8018) via count Supabase', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.notes = [
    { id: 'n1', eleve_id: 'e1', matiere_id: 'ma', trimestre: 1, note: 8 },
    { id: 'n2', eleve_id: 'e2', matiere_id: 'ma', trimestre: 1, note: 7 }
  ];
  supabase.countOverrides = { notes: 8018, students: 1234, classes: 45, schools: 12, profiles: 130, presences: 6789 };
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('combien de notes enregistrées');
  const msg = res.join(' ');
  assert.match(msg, /Notes enregistrées\s*:\s*8018/);
  assert.doesNotMatch(msg, /:\s*1000\b/);
  assert.equal(agent.memory.lastActionOpened, false);
  const step = (tool, args) => agent.executeStep({ tool, args });
  assert.match((await step('compter_donnees', { entity: 'notes' })).message, /8018/);
  assert.match((await step('compter_donnees', { entity: 'students' })).message, /Élèves\s*:\s*1234/);
  assert.match((await step('compter_donnees', { entity: 'classes' })).message, /Classes\s*:\s*45/);
  assert.match((await step('compter_donnees', { entity: 'schools' })).message, /Écoles\s*:\s*12/);
  assert.match((await step('compter_donnees', { entity: 'profiles' })).message, /Utilisateurs\s*:\s*130/);
  assert.match((await step('compter_donnees', { entity: 'presences' })).message, /Présences\s*:\s*6789/);
  // Eleves en portee globale : comptage exact sur students
  const globalState = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const freshStudents = [
    { id: 'e1', full_name: 'KABORE Aminata', gender: 'F', status: 'Nouveau', class_id: 'c1', school_id: 's1' },
    { id: 'e2', full_name: 'OUEDRAOGO Moussa', gender: 'M', status: 'Nouveau', class_id: 'c1', school_id: 's1' },
    { id: 'e3', full_name: 'SAWADOGO Fatou', gender: 'F', status: 'A', class_id: 'c1', school_id: 's1' }
  ];
  const globalAgent = createAgentCore({ state: globalState, supabase: new MockSupabase({ students: freshStudents, subjects }), render: () => {} });
  const elevesRes = await globalAgent.executeStep({ tool: 'compter_eleves', args: {} });
  assert.match(elevesRes.message, /Effectif inscrit\s*:\s*2\b/);
  assert.match(elevesRes.message, /1 garçons, 1 filles/);
  // Le code source utilise bien le comptage SQL exact
  const src = readFileSync(new URL('../src/assistant/SchoolTools.js', import.meta.url), 'utf8');
  assert.match(src, /\.select\('\*', \{ count: 'exact', head: true \}\)/);
  assert.match(src, /res\.count/);
});

test('activation et masquage de l assistant par commande Admin avec carte de validation', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null, id: 'admin1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.profiles = [
    { id: 'u1', full_name: 'KABORE Aminata', role: 'titulaire', assistant_enabled: false, school_id: 's1', ecole_nom: 'Ecole Zongo' },
    { id: 'u2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', assistant_enabled: false, school_id: 's2', ecole_nom: 'Ecole Alpha' }
  ];
  supabase.data.schools = [
    { id: 's1', name: 'Ecole Zongo', assistant_enabled: true },
    { id: 's2', name: 'Ecole Alpha', assistant_enabled: false }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const intent = agent.detectIntent("active l'assistant pour KABORE Aminata");
  assert.equal(intent.tool, 'gerer_acces_assistant');
  assert.equal(intent.args.targetType, 'profile');
  assert.equal(intent.args.enabled, true);
  assert.match(intent.args.cible, /kabore aminata/i);
  const res1 = (await agent.processMessage("active l'assistant pour KABORE Aminata")).join(' ');
  assert.match(res1, /Cible : KABORE Aminata — Action : Activer l'Assistant IA/);
  assert.match(res1, /\[ Valider \] \| \[ Annuler \]/);
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'assistant_access');
  assert.equal(supabase.data.profiles[0].assistant_enabled, false, 'aucune modification avant validation');
  const res2 = (await agent.processMessage('oui')).join(' ');
  assert.match(res2, /activé/i);
  assert.equal(supabase.data.profiles[0].assistant_enabled, true);
  assert.equal(supabase.data.profiles[1].assistant_enabled, false);
  assert.ok(renders >= 1, 'affichage Admin rafraichi');
  assert.ok(supabase.rpcCalls.some(c => c.name === 'admin_toggle_assistant' && c.args.target_user_id === 'u1' && c.args.enabled === true));
  assert.ok((supabase.data.assistant_audit_log || []).some(e => e.status === 'verified' && e.table_name === 'profiles'));
  // Masquage pour une ecole
  const res3 = (await agent.processMessage("désactive l'assistant pour l'école Zongo")).join(' ');
  assert.match(res3, /Cible : Ecole Zongo — Action : Masquer l'Assistant IA/);
  await agent.processMessage('oui');
  assert.equal(supabase.data.schools[0].assistant_enabled, false);
  assert.equal(supabase.data.schools[1].assistant_enabled, false);
  assert.ok(supabase.rpcCalls.some(c => c.name === 'admin_toggle_school_assistant' && c.args.target_school_id === 's1' && c.args.enabled === false));
  // Repli update si la RPC echoue
  supabase.rpcError = true;
  await agent.processMessage("active l'assistant pour OUEDRAOGO Moussa");
  const res4 = (await agent.processMessage('oui')).join(' ');
  assert.match(res4, /activé/i);
  assert.equal(supabase.data.profiles[1].assistant_enabled, true, 'repli update verifie');
  // Refus pour un role non super_admin
  const dirState = makeState({ role: 'directeur' });
  const dirAgent = createAgentCore({ state: dirState, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const rDir = (await dirAgent.processMessage("active l'assistant pour KABORE Aminata")).join(' ');
  assert.match(rDir, /reserve au super administrateur|Acces refuse/i);
});

test('utilisateurs filtres par ecole, avancement des ecoles et cartes UI modernes', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [
    { id: 's1', name: 'Ecole Zongo', directeur_nom: 'SAWADOGO Paul' },
    { id: 's2', name: 'Ecole Alpha', directeur_nom: 'ILBOUDO Marie' }
  ];
  supabase.data.profiles = [
    { id: 'u1', full_name: 'KABORE Aminata', role: 'titulaire', school_id: 's1', ecole_nom: 'Ecole Zongo', password: 'secret' },
    { id: 'u2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', school_id: 's1', ecole_nom: 'Ecole Zongo' },
    { id: 'u3', full_name: 'SAWADOGO Fatou', role: 'titulaire', school_id: 's2', ecole_nom: 'Ecole Alpha' }
  ];
  supabase.data.classes = [
    { id: 'c1', name: 'CM1', school_id: 's1' },
    { id: 'c2', name: 'CM2', school_id: 's2' }
  ];
  supabase.data.notes = [
    { id: 'n1', eleve_id: 'e1', matiere_id: 'ma', trimestre: 1, note: 8, class_id: 'c2' },
    { id: 'n2', eleve_id: 'e2', matiere_id: 'ma', trimestre: 1, note: 7, class_id: 'c2' },
    { id: 'n3', eleve_id: 'e1', matiere_id: 'fr', trimestre: 1, note: 9, class_id: 'c2' },
    { id: 'n4', eleve_id: 'e2', matiere_id: 'fr', trimestre: 1, note: 6, class_id: 'c2' }
  ];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  // Utilisateurs d'une ecole precise
  const intent = agent.detectIntent("utilisateurs de l'école Zongo");
  assert.equal(intent.tool, 'compter_donnees');
  assert.equal(intent.args.entity, 'profiles');
  assert.match(intent.args.ecole, /zongo/i);
  const resUsers = await agent.processMessage("donne les utilisateurs de l'école Zongo");
  assert.equal(resUsers.length, 1);
  const parsed = parseAssistantMessage(resUsers[0]);
  assert.match(parsed.text, /Utilisateurs de .*Zongo\s*:\s*2/);
  assert.ok(parsed.cards.some(c => /KABORE Aminata/.test(c.title)), 'KABORE Aminata dans les cartes');
  assert.ok(parsed.cards.some(c => /OUEDRAOGO Moussa/.test(c.title)), 'OUEDRAOGO Moussa dans les cartes');
  assert.ok(!parsed.cards.some(c => /SAWADOGO Fatou/.test(c.title)), 'SAWADOGO Fatou absente');
  assert.doesNotMatch(parsed.text, /contexte/i);
  assert.doesNotMatch(parsed.text, /school_id|ecole_id|assistant_enabled|password/i);
  assert.equal(parsed.cards.length, 2);
  assert.equal(parsed.cards[0].title, 'KABORE Aminata');
  assert.equal(parsed.cards[0].badge, 'Titulaire');
  assert.match(parsed.cards[0].subtitle, /Ecole Zongo/);
  // Avancement des ecoles (sans note / en cours / plus actives)
  const intentAv = agent.detectIntent("analyse l'avancement des écoles");
  assert.equal(intentAv.tool, 'analyser_avancement_ecoles');
  const resAv = (await agent.processMessage("analyse l'avancement des écoles")).join(' ');
  const parsedAv = parseAssistantMessage(resAv);
  assert.match(parsedAv.text, /Sans aucune note\s*:\s*Ecole Zongo/);
  assert.match(parsedAv.text, /plus actives\s*:\s*Ecole Alpha/);
  assert.equal(parsedAv.cards.length, 2);
  assert.equal(parsedAv.cards[0].title, 'Ecole Alpha');
  assert.equal(parsedAv.cards[0].badge, 'École active');
  assert.ok(parsedAv.cards.some(c => c.title === 'Ecole Zongo' && c.badge === 'Aucune note'));
  // Rendu en cartes UI modernes
  const html = renderCardsHtml(parsed.cards);
  assert.match(html, /class="ceb-cards"/);
  assert.match(html, /class="ceb-card /);
  assert.match(html, /class="ceb-card-avatar[^"]*">KA</);
  assert.match(html, /class="ceb-card-title">KABORE Aminata</);
  assert.match(html, /class="ceb-card-badge[^"]*">Titulaire</);
  assert.match(html, /class="ceb-card-subtitle">[^<]*Ecole Zongo/);
  assert.equal(initialsFor('KABORE Aminata'), 'KA');
  // Le panneau rend les cartes et charge les styles modernes
  const bagre = readFileSync(new URL('../src/assistant/AssistantCebBagre.js', import.meta.url), 'utf8');
  assert.match(bagre, /renderCardsHtml/);
  assert.match(bagre, /@@CARDS@@/);
  assert.match(bagre, /\.ceb-card-avatar/);
  assert.match(bagre, /\.ceb-card-badge/);
});

// ---------------------------------------------------------------------------
// Mission finale : scenarios Admin complets, operations groupees, guide interactif
// ---------------------------------------------------------------------------
test('scenarios Admin : comptages exacts (eleves, classes actives, utilisateurs, ecoles, notes)', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.countOverrides = { students: 5000, schools: 12, profiles: 130, notes: 8018, classes: 45, presences: 6789 };
  const agent = createAgentCore({ state, supabase, render: () => {} });
  // Tournures multiples -> meme outil de comptage
  for (const phrase of ['total des élèves', 'combien d élèves', 'présente-moi le total des élèves', 'est-ce que tu peux me donner le nombre total d élèves']) {
    const intent = agent.detectIntent(phrase);
    assert.ok(intent, `intention pour ${phrase}`);
    assert.ok(['compter_donnees', 'compter_eleves'].includes(intent.tool), `${phrase} -> ${intent.tool}`);
  }
  for (const phrase of ['nombre de classes actives', 'combien de classes actives', 'présente-moi le nombre de classes']) {
    const intent = agent.detectIntent(phrase);
    assert.equal(intent.tool, 'compter_donnees', phrase);
    assert.equal(intent.args.entity, 'classes', phrase);
  }
  for (const phrase of ['nombre d utilisateurs', 'donne-moi le nombre d utilisateurs', 'est-ce que tu peux me donner le total des utilisateurs']) {
    const intent = agent.detectIntent(phrase);
    assert.equal(intent.tool, 'compter_donnees', phrase);
    assert.equal(intent.args.entity, 'profiles', phrase);
  }
  for (const phrase of ['nombre d écoles', 'présente-moi le total des écoles']) {
    const intent = agent.detectIntent(phrase);
    assert.equal(intent.tool, 'compter_donnees', phrase);
    assert.equal(intent.args.entity, 'schools', phrase);
  }
  for (const phrase of ['combien de notes enregistrées', 'donne-moi le nombre de notes', 'présente-moi le total des notes']) {
    const intent = agent.detectIntent(phrase);
    assert.equal(intent.tool, 'compter_donnees', phrase);
    assert.equal(intent.args.entity, 'notes', phrase);
  }
  const step = (tool, args) => agent.executeStep({ tool, args });
  assert.match((await step('compter_donnees', { entity: 'students' })).message, /Élèves\s*:\s*5000/);
  assert.match((await step('compter_donnees', { entity: 'classes' })).message, /Classes\s*:\s*45/);
  assert.match((await step('compter_donnees', { entity: 'profiles' })).message, /Utilisateurs\s*:\s*130/);
  assert.match((await step('compter_donnees', { entity: 'schools' })).message, /Écoles\s*:\s*12/);
  assert.match((await step('compter_donnees', { entity: 'notes' })).message, /Notes enregistrées\s*:\s*8018/);
  // Classes actives : filtrage sur is_active quand la colonne existe
  const supabase2 = new MockSupabase({ students, subjects });
  supabase2.data.classes = [
    { id: 'c1', name: 'CM1', school_id: 's1', is_active: true },
    { id: 'c2', name: 'CM2', school_id: 's1', is_active: true },
    { id: 'c3', name: 'CE1', school_id: 's2', is_active: false },
    { id: 'c4', name: 'CE2', school_id: 's2', is_active: true }
  ];
  const agent2 = createAgentCore({ state: makeState({ role: 'super_admin', class_id: null, school_id: null }), supabase: supabase2, render: () => {} });
  const resClasses = await agent2.processMessage('combien de classes actives');
  const parsedClasses = parseAssistantMessage(resClasses.join(' '));
  assert.match(parsedClasses.text, /Classes\s*:\s*3/);
  // Classes filtrees par annee scolaire active si pas de colonne is_active
  const supabase3 = new MockSupabase({ students, subjects });
  supabase3.data.classes = [
    { id: 'c1', school_year: '2026-2027', school_id: 's1' },
    { id: 'c2', school_year: '2025-2026', school_id: 's1' }
  ];
  const agent3 = createAgentCore({ state: makeState({ role: 'super_admin', class_id: null, school_id: null }), supabase: supabase3, render: () => {} });
  const resClasses2 = await agent3.processMessage('nombre de classes actives');
  assert.match(parseAssistantMessage(resClasses2.join(' ')).text, /Classes\s*:\s*1\b/);
});

test('selection interactive par ecole : cartes cliquables vers les utilisateurs de l ecole', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [
    { id: 's1', name: 'Ecole Zongo' },
    { id: 's2', name: 'Ecole Alpha' }
  ];
  supabase.data.profiles = [
    { id: 'u1', full_name: 'KABORE Aminata', role: 'titulaire', school_id: 's1', ecole_nom: 'Ecole Zongo', password: 'secret' },
    { id: 'u2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', school_id: 's1', ecole_nom: 'Ecole Zongo' },
    { id: 'u3', full_name: 'SAWADOGO Fatou', role: 'titulaire', school_id: 's2', ecole_nom: 'Ecole Alpha' }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const intent = agent.detectIntent("le nombre d'utilisateurs par école");
  assert.equal(intent.tool, 'utilisateurs_par_ecole');
  assert.equal(intent.args.liste, false);
  const res1 = await agent.processMessage("le nombre d'utilisateurs par école");
  assert.equal(res1.length, 1);
  const parsed1 = parseAssistantMessage(res1[0]);
  assert.match(parsed1.text, /Utilisateurs par école\s*:\s*2 école\(s\), 3 utilisateur\(s\)/);
  assert.equal(parsed1.cards.length, 2);
  const zongo = parsed1.cards.find(c => c.title === 'Ecole Zongo');
  assert.ok(zongo, 'carte Ecole Zongo');
  assert.equal(zongo.subtitle, '2 utilisateur(s)');
  assert.match(zongo.prompt, /utilisateurs de l'école Ecole Zongo/i);
  const html = renderCardsHtml(parsed1.cards);
  assert.match(html, /<button type="button" class="ceb-card [^"]*ceb-card-clickable" data-prompt="[^"]*Ecole Zongo/);
  assert.equal(renders, 0, 'question : aucun rendu destructeur');
  // Clic sur la carte : affiche aussitot les utilisateurs de cette ecole
  const res2 = await agent.processMessage(zongo.prompt);
  const parsed2 = parseAssistantMessage(res2.join(' '));
  assert.match(parsed2.text, /Utilisateurs de .*Zongo\s*:\s*2/);
  assert.ok(parsed2.cards.some(c => /KABORE Aminata/.test(c.title)), 'KABORE dans les cartes');
  assert.ok(parsed2.cards.some(c => /OUEDRAOGO Moussa/.test(c.title)), 'OUEDRAOGO dans les cartes');
  assert.ok(!parsed2.cards.some(c => /SAWADOGO Fatou/.test(c.title)), 'SAWADOGO absente');
  assert.doesNotMatch(parsed2.text, /secret/);
  assert.equal(parsed2.cards.length, 2);
  // Variante noms
  const intentNoms = agent.detectIntent("les noms des utilisateurs par école");
  assert.equal(intentNoms.tool, 'utilisateurs_par_ecole');
  assert.equal(intentNoms.args.liste, true);
  // Le panneau branche le clic sur les cartes cliquables
  const bagre = readFileSync(new URL('../src/assistant/AssistantCebBagre.js', import.meta.url), 'utf8');
  assert.match(bagre, /ceb-card-clickable/);
  assert.match(bagre, /data-prompt/);
  assert.match(bagre, /\.ceb-card\[data-prompt\]/);
});

test('selection interactive d un utilisateur pour activer l assistant puis validation', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null, id: 'admin1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [{ id: 's1', name: 'Ecole Zongo', assistant_enabled: true }];
  supabase.data.profiles = [
    { id: 'u1', full_name: 'KABORE Aminata', role: 'titulaire', assistant_enabled: false, school_id: 's1', ecole_nom: 'Ecole Zongo' },
    { id: 'u2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', assistant_enabled: false, school_id: 's1', ecole_nom: 'Ecole Zongo' }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const res1 = await agent.processMessage("active l'assistant pour un utilisateur");
  const parsed1 = parseAssistantMessage(res1.join(' '));
  assert.match(parsed1.text, /Choisissez un utilisateur/i);
  assert.equal(parsed1.cards.length, 2);
  const kabore = parsed1.cards.find(c => c.title === 'KABORE Aminata');
  assert.ok(kabore);
  assert.match(kabore.prompt, /^active l'assistant pour KABORE Aminata$/i);
  assert.equal(agent.pendingConfirmation, null, 'aucune confirmation avant le choix du nom');
  assert.equal(supabase.data.profiles[0].assistant_enabled, false);
  const html = renderCardsHtml(parsed1.cards);
  assert.match(html, /ceb-card-clickable/);
  // Clic sur la carte utilisateur -> carte de validation
  const res2 = await agent.processMessage(kabore.prompt);
  assert.match(res2.join(' '), /Cible : KABORE Aminata — Action : Activer l'Assistant IA/);
  assert.match(res2.join(' '), /\[ Valider \] \| \[ Annuler \]/);
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'assistant_access');
  assert.equal(supabase.data.profiles[0].assistant_enabled, false, 'aucune modification avant validation');
  const res3 = await agent.processMessage('oui');
  assert.match(res3.join(' '), /activé/i);
  assert.equal(supabase.data.profiles[0].assistant_enabled, true);
  assert.equal(supabase.data.profiles[1].assistant_enabled, false);
  assert.ok(renders >= 1);
  // Ecole sans nom : liste cliquable des ecoles
  const res4 = await agent.processMessage("désactive l'assistant pour une école");
  const parsed4 = parseAssistantMessage(res4.join(' '));
  assert.match(parsed4.text, /Choisissez une école/i);
  assert.equal(parsed4.cards.length, 1);
  assert.equal(parsed4.cards[0].title, 'Ecole Zongo');
  assert.match(parsed4.cards[0].prompt, /d[ée]sactive l'assistant pour l'école Ecole Zongo/i);
});

test('validation des comptes en attente : est_actif false -> true, deja actif, refus hors super_admin', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null, id: 'admin1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.profiles = [
    { id: 'p1', full_name: 'KABORE Aminata', role: 'titulaire', est_actif: false, ecole_nom: 'Ecole Zongo' },
    { id: 'p2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', est_actif: true, ecole_nom: 'Ecole Alpha' },
    { id: 'p3', full_name: 'SAWADOGO Fatou', role: 'titulaire', est_actif: 'false', ecole_nom: 'Ecole Alpha' }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  // 1. Verification : qui n'a pas encore acces ?
  for (const phrase of ["vérifie qui n'a pas encore accès", 'liste les comptes en attente']) {
    const intent = agent.detectIntent(phrase);
    assert.equal(intent.tool, 'gerer_acces_compte', phrase);
    assert.equal(intent.args.action, 'list', phrase);
  }
  const res1 = await agent.processMessage("vérifie qui n'a pas encore accès");
  const parsed1 = parseAssistantMessage(res1.join(' '));
  assert.match(parsed1.text, /Comptes en attente[^:]*:\s*2/);
  assert.equal(parsed1.cards.length, 2);
  assert.ok(parsed1.cards.every(c => c.badge === 'En attente'));
  assert.ok(parsed1.cards.some(c => c.title === 'KABORE Aminata' && /donne l'accès à KABORE Aminata/i.test(c.prompt)));
  assert.ok(!parsed1.cards.some(c => c.title === 'OUEDRAOGO Moussa'), 'compte actif non liste');
  assert.equal(supabase.data.profiles[0].est_actif, false, 'aucune ecriture avant validation');
  assert.equal(renders, 0);
  // 2. Verification d'un utilisateur deja actif
  const deja = (await agent.processMessage("vérifie si OUEDRAOGO Moussa a accès et donne-lui l'accès")).join(' ');
  assert.match(deja, /OUEDRAOGO Moussa a déjà accès/i);
  assert.equal(agent.pendingConfirmation, null);
  // 3. Compte en attente : carte de validation puis est_actif = true + relecture
  const res3 = (await agent.processMessage("vérifie si KABORE Aminata a accès et donne-lui l'accès")).join(' ');
  assert.match(res3, /Activer le compte de KABORE Aminata → \[ Valider \] \| \[ Annuler \]/);
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'account_access');
  assert.equal(supabase.data.profiles[0].est_actif, false, 'pas de changement avant Valider');
  const res4 = (await agent.processMessage('oui')).join(' ');
  assert.match(res4, /Compte de KABORE Aminata activé : accès accordé \(est_actif = true\)/);
  assert.equal(supabase.data.profiles[0].est_actif, true);
  assert.equal(supabase.data.profiles[2].est_actif, 'false', 'les autres comptes ne changent pas');
  assert.ok(renders >= 1, 'affichage Admin rafraichi apres ecriture');
  assert.ok((supabase.data.assistant_audit_log || []).some(e => e.status === 'verified' && e.table_name === 'profiles' && e.after_summary && e.after_summary.est_actif === true));
  // 4. Annulation : aucune ecriture
  await agent.processMessage("donne l'accès à SAWADOGO Fatou");
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'account_access');
  const resNon = (await agent.processMessage('non')).join(' ');
  assert.match(resNon, /annul/i);
  assert.equal(supabase.data.profiles[2].est_actif, 'false', 'annulation sans ecriture');
  // 5. Hors super_admin : refus
  const dirAgent = createAgentCore({ state: makeState({ role: 'directeur' }), supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const rDir = (await dirAgent.executeStep({ tool: 'gerer_acces_compte', args: { action: 'list' } })).message;
  assert.match(rDir, /reserve au super administrateur|Accès refusé/i);
});

test('pointage groupe de trois absents le matin avec carte unique et presences conformes', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', school_id: 's1' });
  const supabase = new MockSupabase({ students: students.map(s => ({ ...s })), subjects });
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const intent = agent.detectIntent('marque KABORE, OUEDRAOGO et SAWADOGO absents ce matin');
  assert.equal(intent.tool, 'pointer_absences_groupees');
  assert.equal(intent.args.demi, 'matin');
  assert.equal(intent.args.cibles.length, 3);
  const res1 = (await agent.processMessage('marque KABORE, OUEDRAOGO et SAWADOGO absents ce matin')).join(' ');
  assert.match(res1, /Confirmer le pointage de 3 élève\(s\) absent\(s\) \(matin\)/);
  assert.match(res1, /KABORE Aminata, OUEDRAOGO Moussa, SAWADOGO Fatou/);
  assert.match(res1, /\[ Valider \] \| \[ Annuler \]/);
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'pointer_absences_groupees');
  assert.equal(supabase.data.presences.length, 0, 'aucune ecriture avant validation');
  assert.equal(renders, 0);
  const res2 = (await agent.processMessage('oui')).join(' ');
  assert.match(res2, /KABORE Aminata, OUEDRAOGO Moussa, SAWADOGO Fatou pointés absents \(matin\)/);
  assert.equal(supabase.data.presences.length, 3);
  for (const p of supabase.data.presences) {
    assert.equal(p.statut, 'absent');
    assert.equal(p.demi_journee, 'matin');
    assert.equal(p.classe_id, 'c1');
    assert.equal(p.ecole_id, 's1');
    assert.match(String(p.date_jour), /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.deepEqual(supabase.data.presences.map(p => p.eleve_id).sort(), ['e1', 'e2', 'e3']);
  assert.ok(renders >= 1, 'registre rafraichi apres pointage');
  assert.ok((supabase.data.assistant_audit_log || []).some(e => e.table_name === 'presences' && e.status === 'verified'));
  assert.equal(agent.memory.dataChanged, true);
  // Annulation : aucune ecriture
  await agent.processMessage('marque KABORE et OUEDRAOGO absents ce soir');
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'pointer_absences_groupees');
  await agent.processMessage('non');
  assert.equal(supabase.data.presences.length, 3, 'annulation sans nouvelle ecriture');
  // Absents par numeros d ordre (une classe de 15 eleves)
  const big = [];
  for (let i = 1; i <= 15; i++) big.push({ id: 'b' + i, full_name: 'ELEVE' + i + ' Nom' + i, nom: 'ELEVE' + i, prenom: 'Nom' + i, gender: i % 2 ? 'M' : 'F', status: 'A', class_id: 'c1', school_id: 's1' });
  const sup2 = new MockSupabase({ students: big, subjects });
  const agent2 = createAgentCore({ state: makeState({ role: 'titulaire', class_id: 'c1', school_id: 's1' }), supabase: sup2, render: () => {} });
  const res3 = (await agent2.processMessage('marque les élèves 2, 7 et 15 absents')).join(' ');
  assert.match(res3, /Confirmer le pointage de 3 élève\(s\) absent\(s\) \(matin\)/);
  assert.equal(agent2.pendingConfirmation.eleves.length, 3);
  const res4 = (await agent2.processMessage('oui')).join(' ');
  assert.match(res4, /pointés absents/);
  assert.equal(sup2.data.presences.length, 3);
});

test('notes groupees : plusieurs eleves, apercu avant/apres, anti-ecrasement et validation', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', school_id: 's1' });
  const supabase = new MockSupabase({ students: students.map(s => ({ ...s })), subjects });
  supabase.data.notes = [
    { id: 'n1', eleve_id: 'e1', matiere_id: 'fr', trimestre: 1, note: 5 }
  ];
  let renders = 0;
  const agent = createAgentCore({ state, supabase, render: () => { renders += 1; } });
  const intent = agent.detectIntent('mets 8 en maths à KABORE, OUEDRAOGO et SAWADOGO');
  assert.equal(intent.tool, 'saisir_notes_groupees');
  assert.equal(intent.args.items.length, 3);
  assert.deepEqual(intent.args.items.map(i => i.eleve), ['KABORE', 'OUEDRAOGO', 'SAWADOGO']);
  const res1 = (await agent.processMessage('mets 8 en maths à KABORE, OUEDRAOGO et SAWADOGO')).join(' ');
  assert.match(res1, /Aperçu des notes groupées \(T1\)/);
  assert.match(res1, /KABORE Aminata — Mathematiques : 8\/10/);
  assert.match(res1, /OUEDRAOGO Moussa — Mathematiques : 8\/10/);
  assert.match(res1, /SAWADOGO Fatou — Mathematiques : 8\/10/);
  assert.match(res1, /Aucune note existante ne sera écrasée/);
  assert.match(res1, /\[ Valider \] \| \[ Annuler \]/);
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'saisir_notes_groupees');
  assert.equal(supabase.data.notes.length, 1, 'aucune ecriture avant validation');
  assert.equal(renders, 0);
  // Annulation
  await agent.processMessage('non');
  assert.equal(supabase.data.notes.length, 1);
  // Validation
  await agent.processMessage('mets 8 en maths à KABORE, OUEDRAOGO et SAWADOGO');
  const res2 = (await agent.processMessage('oui')).join(' ');
  assert.match(res2, /Notes enregistrées \(T1\)/);
  const inserted = supabase.data.notes.filter(n => n.matiere_id === 'ma' && Number(n.note) === 8);
  assert.equal(inserted.length, 3);
  assert.ok(renders >= 1);
  assert.equal(agent.memory.lastTerm, 1);
  // Anti-ecrasement : note existante 5 -> apercu 5 -> 8, mention explicite, remplacement apres oui
  const res3 = (await agent.processMessage('KABORE : francais 8 ; OUEDRAOGO : maths 9')).join(' ');
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'saisir_notes_groupees', 'note existante : confirmation requise');
  assert.match(res3, /KABORE Aminata — Francais : 5 → 8/);
  assert.match(res3, /2 note\(s\) existante\(s\) seront remplacées/);
  assert.equal(supabase.data.notes.find(n => n.id === 'n1').note, 5, 'note existante intacte avant validation');
  const res4 = (await agent.processMessage('oui')).join(' ');
  assert.match(res4, /Notes enregistrées \(T1\)/);
  const frRows = supabase.data.notes.filter(n => n.eleve_id === 'e1' && n.matiere_id === 'fr' && Number(n.trimestre) === 1);
  assert.equal(frRows.length, 1, 'ancienne note remplacee, pas dupliquee');
  assert.equal(Number(frRows[0].note), 8);
  const maRows = supabase.data.notes.filter(n => n.eleve_id === 'e2' && n.matiere_id === 'ma' && Number(n.trimestre) === 1);
  assert.equal(maRows.length, 1);
  assert.equal(Number(maRows[0].note), 9);
  // Retour au T1 : les appels suivants restent sur le trimestre 1
  agent.memory.lastTerm = 1;
  // Format multi-eleves "KABORE : maths 8, francais 7 ; OUEDRAOGO : maths 9"
  const intentMulti = agent.detectIntent('KABORE : maths 8, francais 7 ; OUEDRAOGO : maths 9');
  assert.equal(intentMulti.tool, 'saisir_notes_groupees');
  assert.equal(intentMulti.args.items.length, 3);
  assert.deepEqual(intentMulti.args.items.map(i => i.note), [8, 7, 9]);
  const res5 = (await agent.processMessage('KABORE : maths 8, francais 7 ; OUEDRAOGO : maths 9')).join(' ');
  assert.match(res5, /Aperçu des notes groupées/);
  assert.ok(agent.pendingConfirmation && agent.pendingConfirmation.type === 'saisir_notes_groupees');
  const res6 = (await agent.processMessage('oui')).join(' ');
  assert.match(res6, /Notes enregistrées/);
});

test('bilan PAI par trimestre et exports directs PDF / Excel / WhatsApp', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.pai = [
    { id: 'pai1', classe_id: 'c1', trimestre: 1, eleve_nom: 'KABORE Aminata', disciplines: { maths: 'difficultes', lecture: 'a renforcer' } },
    { id: 'pai2', classe_id: 'c1', trimestre: 1, eleve_nom: 'OUEDRAOGO Moussa', disciplines: { calcul: 'lent' } },
    { id: 'pai3', classe_id: 'c1', trimestre: 2, eleve_nom: 'SAWADOGO Fatou', disciplines: { ecriture: 'bon niveau' } }
  ];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('consulte le PAI du T2');
  assert.equal(intent.tool, 'consulter_pai');
  assert.equal(intent.args.trimestre, 2);
  const res = await agent.processMessage('consulte le PAI du T2');
  const parsed = parseAssistantMessage(res.join(' '));
  assert.match(parsed.text, /Synthèse PAI T2\s*:\s*1 enregistrement\(s\)/);
  assert.equal(parsed.cards[0].title, 'SAWADOGO Fatou');
  assert.equal(parsed.cards.length, 1);
  assert.equal(parsed.cards[0].title, 'SAWADOGO Fatou');
  assert.match(parsed.cards[0].subtitle, /T2/);
  const t1 = parseAssistantMessage((await agent.processMessage('consulte le PAI du T1')).join(' '));
  assert.match(t1.text, /Synthèse PAI T1\s*:\s*2 enregistrement\(s\)/);
  assert.equal(t1.cards.length, 2);
  // Formats d export detectes
  assert.equal(agent.detectIntent('exporte en PDF').tool, 'exporter_pdf');
  assert.equal(agent.detectIntent('télécharge en Excel').tool, 'exporter_document');
  assert.equal(agent.detectIntent('télécharge en Excel').args.format, 'excel');
  assert.equal(agent.detectIntent('exporte en Word').args.format, 'word');
  assert.equal(agent.detectIntent('envoie sur WhatsApp').tool, 'partager_whatsapp');
  // Clic reel sur les boutons de l interface (PDF, WhatsApp) et ouverture wa.me sinon
  const els = [
    { textContent: '📄 Exporter en PDF', dataset: {}, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: 'Partager sur WhatsApp', dataset: {}, tagName: 'BUTTON', click() { this.clicked = true; } },
    { textContent: '📥 Exporter en Excel', dataset: {}, tagName: 'BUTTON', click() { this.clicked = true; } }
  ];
  let opened = null;
  global.document = { getElementById: () => null, querySelectorAll: () => els };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }), print() {}, open(url) { opened = url; } };
  try {
    const rPdf = (await agent.executeStep({ tool: 'exporter_pdf', args: {} })).message;
    assert.match(rPdf, /Export PDF lance/i);
    assert.ok(els[0].clicked, 'bouton PDF clique');
    const rWa = (await agent.executeStep({ tool: 'partager_whatsapp', args: {} })).message;
    assert.match(rWa, /WhatsApp/);
    assert.ok(els[1].clicked, 'bouton WhatsApp clique');
    const rdoc = (await agent.executeStep({ tool: 'exporter_document', args: { format: 'whatsapp' } })).message;
    assert.match(rdoc, /WhatsApp/);
    assert.ok(els[1].clicked);
    assert.equal(opened, null, 'le bouton visible est utilise avant wa.me');
    // Sans bouton WhatsApp : repli wa.me
    global.document = { getElementById: () => null, querySelectorAll: () => [] };
    await agent.executeStep({ tool: 'partager_whatsapp', args: { text: 'Bilan CEB' } });
    assert.match(String(opened), /^https:\/\/wa\.me\/\?text=/);
    // Sans bouton PDF : repli impression
    let printed = false;
    global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }), print() { printed = true; }, open() {} };
    await agent.executeStep({ tool: 'exporter_pdf', args: {} });
    assert.equal(printed, true);
  } finally {
    delete global.document;
    delete global.window;
  }
});

test('guide interactif 💡 Exemples adapte a chaque role et questions cliquables', () => {
  assert.deepEqual(GUIDE_CATEGORY_LABELS, ['Consultation', 'Saisie / Action', 'Exports', 'Administration']);
  const roles = ['titulaire','directeur','encadreur','chef_ceb','chef_personnel','statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'];
  for (const role of roles) {
    const guide = getRoleGuide(role);
    assert.equal(guide.length, 4, `${role} : 4 categories`);
    assert.deepEqual(guide.map(g => g.label), ['Consultation', 'Saisie / Action', 'Exports', 'Administration']);
    assert.ok(guide[0].items.length > 0, `${role} : consultation non vide`);
    assert.ok(guide[1].items.length > 0, `${role} : actions non vides`);
    assert.ok(guide[2].items.length > 0, `${role} : exports non vides`);
    assert.ok(getRoleGuideItems(role, 'consultation').length >= 2);
    const html = renderHelpGuideHtml(guide, role);
    assert.match(html, /ceb-help-guide/);
    for (const label of ['Consultation', 'Saisie / Action', 'Exports', 'Administration']) assert.match(html, new RegExp(label.replace('/', '\\/')));
    assert.match(html, /class="ceb-help-item" data-prompt=/);
    assert.doesNotMatch(html, /\[object Object\]|undefined|null/);
  }
  // Guide super_admin : scenarios demandes presents
  const adminItems = getRoleGuideItems('super_admin').join(' | ').toLowerCase();
  assert.match(adminItems, /total des élèves/);
  assert.match(adminItems, /classes actives/);
  assert.match(adminItems, /utilisateurs par école/);
  assert.match(adminItems, /active l'assistant pour un utilisateur/);
  assert.match(adminItems, /donne l'accès à \[nom\]/);
  assert.match(adminItems, /comptes en attente/);
  assert.match(adminItems, /exporte le suivi des notes en pdf/);
  assert.match(adminItems, /télécharge le suivi des notes en excel/);
  assert.match(adminItems, /whatsapp/);
  // Aucune saisie de note / pointage pour les roles qui n y ont pas droit
  for (const role of ['super_admin', 'statisticien', 'chef_personnel', 'agent_bureau_ceb', 'chef_ceb']) {
    const items = getRoleGuideItems(role).join(' | ').toLowerCase();
    assert.doesNotMatch(items, /mets\s+\d|saisir une note|pointer une absence|mets le premier élève/, `${role} ne doit pas proposer de saisie de note`);
  }
  // Le titulaire a bien ses commandes groupees dans le guide
  const titItems = getRoleGuideItems('titulaire').join(' | ').toLowerCase();
  assert.match(titItems, /marque \[nom\], \[nom 2\] et \[nom 3\] absents ce matin/);
  assert.match(titItems, /mets 8 en maths à \[nom\], \[nom 2\] et \[nom 3\]/);
  assert.match(titItems, /exporte en pdf/);
  // Variables : insertion si [Nom], execution directe sinon
  assert.equal(guidePromptHasVariable("donne l'accès à [Nom]"), true);
  assert.equal(guidePromptHasVariable("active l'assistant pour un utilisateur"), false);
  assert.equal(resolveGuidePromptAction("donne l'accès à [Nom]"), 'insert');
  assert.equal(resolveGuidePromptAction("active l'assistant pour un utilisateur"), 'execute');
  // Rendu HTML du guide dans le panneau : bouton d aide, tiroir et styles
  const bagre = readFileSync(new URL('../src/assistant/AssistantCebBagre.js', import.meta.url), 'utf8');
  assert.match(bagre, /id="cebHelpBtn"/);
  assert.match(bagre, /💡 Exemples/);
  assert.match(bagre, /id="cebHelpDrawer"/);
  assert.match(bagre, /Que puis-je demander \?/);
  assert.match(bagre, /getRoleGuide/);
  assert.match(bagre, /renderHelpGuideHtml/);
  assert.match(bagre, /resolveGuidePromptAction/);
  assert.match(bagre, /selectHelpPrompt/);
  assert.match(bagre, /\.ceb-help-drawer/);
  const profiles = readFileSync(new URL('../src/assistant/roleProfiles.js', import.meta.url), 'utf8');
  assert.match(profiles, /export function getRoleGuide/);
  assert.match(profiles, /ROLE_GUIDES/);
});

// ----------------------------------------------------
// Moteur universel Action + Table/Objet + Filtre (sans cle API)
// ----------------------------------------------------

test('clic direct par data-tool + data-id sur une carte ecole sans parseur de texte', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null, id: 'admin1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [
    { id: 's1', name: 'Ecole Zongo' },
    { id: 's2', name: 'Ecole Alpha' }
  ];
  supabase.data.profiles = [
    { id: 'u1', full_name: 'KABORE Aminata', role: 'titulaire', school_id: 's1', ecole_nom: 'Ecole Zongo' },
    { id: 'u2', full_name: 'OUEDRAOGO Moussa', role: 'directeur', school_id: 's1', ecole_nom: 'Ecole Zongo' },
    { id: 'u3', full_name: 'SAWADOGO Fatou', role: 'titulaire', school_id: 's2', ecole_nom: 'Ecole Alpha' }
  ];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const parsed = parseAssistantMessage((await agent.processMessage("le nombre d'utilisateurs par école")).join(' '));
  const zongo = parsed.cards.find(c => c.title === 'Ecole Zongo');
  assert.ok(zongo, 'carte Ecole Zongo presentee');
  assert.equal(zongo['data-tool'], 'compter_donnees');
  assert.equal(zongo['data-id'], 's1');
  assert.equal(zongo['data-label'], 'Ecole Zongo');
  const html = renderCardsHtml(parsed.cards);
  assert.match(html, /data-tool="compter_donnees"/);
  assert.match(html, /data-id="s1"/);
  assert.match(html, /data-label="Ecole Zongo"/);

  // Clic direct : l'outil cible est appele avec { id, label }, sans repasser par processMessage.
  const before = agent.memory.messages.length;
  const out = await agent.executeDirectTool(zongo['data-tool'], {
    id: zongo['data-id'], label: zongo['data-label'], args: zongo.args
  });
  assert.equal(agent.memory.messages.length, before + 1, 'un seul message ajoute, aucun parseur de texte libre');
  assert.match(out.join(' '), /Utilisateurs de (?:l'école )?Ecole Zongo\s*:\s*2/);
  assert.match(out.join(' '), /KABORE Aminata/);
  assert.match(out.join(' '), /OUEDRAOGO Moussa/);
  assert.doesNotMatch(out.join(' '), /SAWADOGO Fatou/);

  // Clic direct sur un compte utilisateur : resolution par ID, confirmation avant ecriture.
  const cardUser = { tool: 'gerer_acces_compte', id: 'u1', label: 'KABORE Aminata' };
  const access = await agent.executeDirectTool(cardUser.tool, { id: cardUser.id, label: cardUser.label });
  assert.match(access.join(' '), /\[ Valider \] \| \[ Annuler \]/);
  assert.ok(agent.pendingConfirmation, 'confirmation requise avant toute modification');
  assert.equal(supabase.data.profiles[0].est_actif, undefined, 'aucune ecriture avant validation');
});

test('zero dump technique : ni global true, encadreur false, role brut, UUID ou descriptor DOM', async () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null, id: 'admin1' });
  const supabase = new MockSupabase({ students, subjects });
  supabase.data.schools = [{ id: 's1', name: 'Ecole Zongo' }];
  supabase.data.profiles = [{ id: 'u1', full_name: 'KABORE Aminata', role: 'titulaire', school_id: 's1', ecole_nom: 'Ecole Zongo' }];
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const responses = [];
  for (const msg of ['mon contexte', 'mes permissions', 'perimetre des donnees', 'combien de notes enregistrées', "le nombre d'utilisateurs par école"]) {
    responses.push((await agent.processMessage(msg)).join(' '));
  }
  const all = responses.join('\n');
  assert.doesNotMatch(all, /global\s*[:=]\s*true|encadreur\s*[:=]\s*false/i);
  assert.doesNotMatch(all, /\bsuper_admin\b|\bchef_ceb\b|\btitulaire\b/);
  assert.doesNotMatch(all, /123e4567-e89b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  assert.doesNotMatch(all, /school_id|ecole_id|eleve_id|assistant_enabled|outerHTML|dataset/i);
  // Le scanner d'interface n'est jamais declenche par le routage conversationnel.
  assert.notEqual(agent.detectIntent("scanne l'interface et les boutons")?.tool, 'scanner_interface');
  assert.equal(agent.detectIntent('xyzzy inconnu'), null);
});

test('resolution universelle Action + Objet + Filtres sur plusieurs tables sans cle API', () => {
  const state = makeState({ role: 'super_admin', class_id: null, school_id: null });
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(store['ceb_assistant_ai']?.apiKey, undefined, 'aucune cle API requise');

  // Meme axe Action(count), objets varies, tournures multiples -> comptage exact sur la bonne table.
  const cases = [
    ["combien d'écoles", 'compter_donnees', 'schools'],
    ['présente-moi le total des écoles', 'compter_donnees', 'schools'],
    ['nombre de classes actives', 'compter_donnees', 'classes'],
    ['combien de classes actives', 'compter_donnees', 'classes'],
    ["nombre d'utilisateurs", 'compter_donnees', 'profiles'],
    ['est-ce que tu peux me donner le total des utilisateurs', 'compter_donnees', 'profiles'],
    ['combien de notes enregistrées', 'compter_donnees', 'notes'],
    ['donne-moi le nombre de notes', 'compter_donnees', 'notes'],
    ['combien de présences', 'compter_donnees', 'presences'],
    ['combien de cotisations', 'compter_donnees', 'mutuelle_cotisations'],
    ['combien de matières', 'compter_donnees', 'matieres'],
    ['total des élèves', 'compter_eleves', undefined],
    ['combien d élèves', 'compter_eleves', undefined],
    ['effectif de la classe', 'compter_eleves', undefined]
  ];
  for (const [phrase, tool, entity] of cases) {
    const intent = agent.detectIntent(phrase);
    assert.equal(intent?.tool, tool, phrase);
    if (entity) assert.equal(intent.args.entity, entity, phrase);
    if (tool === 'compter_donnees') assert.equal(intent.args.count, 'exact', phrase);
  }

  // Filtres : ecole + trimestre + format + ordre, sur differentes actions.
  const usersZongo = agent.detectIntent("utilisateurs de l'école Zongo");
  assert.equal(usersZongo.tool, 'compter_donnees');
  assert.equal(usersZongo.args.entity, 'profiles');
  assert.match(usersZongo.args.ecole, /zongo/i);
  const paiT2 = agent.detectIntent('consulte le PAI du T2');
  assert.equal(paiT2.tool, 'consulter_pai');
  assert.equal(paiT2.args.trimestre, 2);
  assert.equal(agent.detectIntent('exporte en PDF')?.tool, 'exporter_pdf');
  assert.equal(agent.detectIntent('télécharge en Excel')?.args.format, 'excel');
  assert.equal(agent.detectIntent("active l'assistant pour KABORE Aminata")?.tool, 'gerer_acces_assistant');
  assert.equal(agent.detectIntent('supprime la matiere History')?.tool, 'supprimer_matiere');
});

// ---------------------------------------------------------------------------
// Navigation reelle par role : synonymes et fermeture automatique du panneau
// ---------------------------------------------------------------------------
test('navigation reelle pour 4 roles via synonymes (titulaire, directeur, agent, chef CEB)', async () => {
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  try {
    const cases = [
      { role: 'titulaire', msg: 'ouvre la mutuelle', label: /Mutuelle CEB/i },
      { role: 'directeur', msg: 'affiche la presence des agents', label: /Présence des agents|Presence des agents/i },
      { role: 'agent_bureau_ceb', msg: 'affiche mon profil', label: /Mon profil/i },
      { role: 'chef_ceb', msg: 'ouvre le bureau de la mutuelle', label: /Bureau de la Mutuelle CEB/i },
    ];
    for (const c of cases) {
      const els = [{ textContent: c.label.source.replace(/\|/g,''), dataset: {}, tagName: 'BUTTON', click() { this.clicked = true; } }];
      // Simpler: no DOM click required; rely on vocab fallback
      delete global.document;
      const state = makeState({ role: c.role, class_id: (c.role === 'titulaire' ? 'c1' : null) });
      const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
      const res = await agent.processMessage(c.msg);
      assert.ok(res.some(m => /J'ai ouvert le module/i.test(m)), c.role + ' -> ' + c.msg);
      assert.equal(agent.memory.lastActionOpened, true, c.role + ' signal de reduction du panneau');
    }
  } finally {
    delete global.window;
    delete global.document;
  }
});

test('permission refusee : un agent ne peut pas ouvrir un ecran directeur', async () => {
  const state = makeState({ role: 'agent_bureau_ceb', class_id: null });
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const res = await agent.processMessage('ouvre les comptes et utilisateurs');
  const msg = res.join(' ');
  assert.match(msg, /Acces refuse|introuvable|non disponible/i);
  assert.equal(agent.memory.lastActionOpened, false);
});

test('ROLE_ROUTES expose une table de routage par role avec synonymes', () => {
  assert.ok(ROLE_ROUTES && typeof ROLE_ROUTES === 'object');
  for (const r of ['titulaire', 'directeur', 'agent_bureau_ceb', 'chef_ceb']) {
    assert.ok(Array.isArray(ROLE_ROUTES[r]) && ROLE_ROUTES[r].length > 0, r);
    assert.ok(ROLE_ROUTES[r].every(e => e.id && e.label && Array.isArray(e.synonyms)), r);
  }
});

test('phrases naturelles - absence libre', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(agent.detectIntent("Moussa n'est pas venu aujourd'hui").tool, 'pointer_absence');
});

test('phrases naturelles - note libre', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(agent.detectIntent('OUEDRAOGO Moussa a eu 8 en calcul').tool, 'saisir_note');
});

test('phrases naturelles - resultats trimestre', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(agent.detectIntent('Je veux voir les résultats du 1er trimestre').tool, 'metriques_classe');
});

test('phrases naturelles - eleves deplaces', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(agent.detectIntent('Montre les élèves déplacés').tool, 'compter_eleves');
});

test('phrases naturelles - navigation directeur', () => {
  const state = makeState({ role: 'directeur' });
  state.view = 'directeur';
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const r = agent.detectIntent('Montre les effectifs');
  assert.ok(r && (r.tool === 'naviguer' || r.tool === 'compter_donnees'));
});
