import test from 'node:test';
import assert from 'node:assert/strict';

// Mock localStorage
const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};

import { createAgentCore } from '../src/assistant/AgentCore.js';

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
      students: (seed.students || []).slice(),
      subjects: (seed.subjects || []).slice(),
      matieres: (seed.subjects || []).slice(),
      notes: (seed.notes || []).slice(),
      presences: (seed.presences || []).slice(),
      mutuelle_cotisations: (seed.mutuelle_cotisations || []).slice(),
      mutuelle_operations: (seed.mutuelle_operations || []).slice()
    };
    this._table = null;
    this._filters = {};
    this._insert = null;
    this._delete = false;
    this._or = null;
    this._single = false;
    this._range = null;
    this._update = null;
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
    if (!this.data[table]) this.data[table] = [];
    return this;
  }
  select() { return this; }
  eq(col, val) { this._filters[col] = val; return this; }
  in(col, vals) { this._filters[col + '__in'] = vals; return this; }
  or(str) { this._or = str; return this; }
  order() { return this; }
  range() { return this; }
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
    if (this._insert) {
      const payload = this._insert;
      const rows = Array.isArray(payload) ? payload : [payload];
      rows.forEach(r => { if (!r.id) r.id = 'id_' + Math.random().toString(36).slice(2,8); arr.push(r); });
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
    const filtered = arr.filter(r => this._match(r));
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

test('pointage absence', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets le premier eleve absent ce matin');
  assert.ok(res.some(m => /pointe absent/i.test(m)));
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
  assert.ok(res2.some(m => /supprime/i.test(m)));
  assert.equal(supabase.data.students.length, before - 1);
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
  assert.ok(res.some(m => /2 eleves/i.test(m) || /eleves/i.test(m)));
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
  assert.ok(res.some(m => /Major/i.test(m)));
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
  assert.match(s, /students/i);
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

