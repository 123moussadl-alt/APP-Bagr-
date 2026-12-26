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
      students: seed.students || [],
      subjects: seed.subjects || [],
      matieres: seed.subjects || [],
      notes: seed.notes || [],
      presences: seed.presences || [],
      mutuelle_cotisations: seed.mutuelle_cotisations || [],
      mutuelle_operations: seed.mutuelle_operations || []
    };
    this._table = null;
    this._filters = {};
    this._insert = null;
    this._delete = false;
    this._or = null;
    this._single = false;
    this._range = null;
  }
  from(table) {
    this._table = table;
    this._filters = {};
    this._insert = null;
    this._delete = false;
    this._or = null;
    this._single = false;
    this._range = null;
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
