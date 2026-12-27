import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeInput } from '../src/assistant/text.js';
import { safeBestMatch } from '../src/assistant/phonetic.js';
import { analyzeRequest } from '../src/assistant/analyzer.js';
import { createToolRegistry } from '../src/assistant/ToolRegistry.js';
import { getInterfaceActions, canRoleDo, validateRoleIsolation } from '../src/assistant/InterfaceActionsMap.js';
import { runCascade, parseAiJson, buildPrompt } from '../src/assistant/aiBrain.js';
import { createAgentCore } from '../src/assistant/AgentCore.js';
import { getLiveScreenSnapshot, resolveEllipticalCommand } from '../src/assistant/screenObserver.js';
import VoiceRecorder from '../src/assistant/voiceRecorder.js';

// Mock localStorage
const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};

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
    if (this._insert) {
      const payload = this._insert;
      const rows = Array.isArray(payload) ? payload : [payload];
      rows.forEach(r => { if (!r.id) r.id = 'id_' + Math.random().toString(36).slice(2,8); arr.push(r); });
      return { data: this._single ? rows[0] : rows, error: null };
    }
    if (this._delete) {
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
  { id: 'e2', full_name: 'OUEDRAOGO Moussa', nom: 'OUEDRAOGO', prenom: 'Moussa', gender: 'M', status: 'Nouveau', class_id: 'c1', school_id: 's1' }
];
const subjects = [
  { id: 'fr', nom: 'Francais', name: 'Francais', bareme: 10, coefficient: 1, class_id: 'c1' }
];

test('Bug #1 - clic auto sans accent sur "affiche ma fiche synthese"', async () => {
  const fakeEls = [
    { textContent: 'Fiche Synthèse', dataset: { view: 'titulaire' }, tagName: 'BUTTON', click() { this.clicked = true; } }
  ];
  global.document = { getElementById: () => null, querySelectorAll: () => fakeEls };
  global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
  try {
    const state = makeState();
    const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
    const res = await agent.processMessage('affiche ma fiche synthese');
    assert.ok(fakeEls[0].clicked, 'le bouton doit être cliqué');
    assert.ok(res.some(m => /J'ai ouvert le module/i.test(m)));
  } finally {
    delete global.document;
    delete global.window;
  }
});

test('Bug #2 - effectif classe compte les eleves, pas les classes', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  assert.equal(agent.detectIntent('combien d eleves dans ma classe').tool, 'compter_eleves');
});

test('InterfaceActionsMap - les 8 roles ont des vues et des actions', () => {
  const roles = ['titulaire', 'directeur', 'encadreur', 'chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens', 'super_admin'];
  for (const r of roles) {
    const iface = getInterfaceActions(r);
    assert.ok(iface, `role ${r} manquant`);
    assert.ok(Array.isArray(iface.views) && iface.views.length > 0, `vues manquantes pour ${r}`);
    assert.ok(Array.isArray(iface.actions) && iface.actions.length > 0, `actions manquantes pour ${r}`);
    for (const v of iface.views) {
      assert.ok(typeof v.id === 'string' && v.id.length > 0);
      assert.ok(typeof v.label === 'string' && v.label.length > 0);
    }
  }
});

test('InterfaceActionsMap - isolation des roles (aucune violation)', () => {
  const res = validateRoleIsolation();
  assert.equal(res.ok, true);
  assert.deepEqual(res.violations, []);
});

test('InterfaceActionsMap - canRoleDo respecte le perimetre', () => {
  assert.equal(canRoleDo('titulaire', 'saisir_note'), true);
  assert.equal(canRoleDo('statisticien', 'saisir_note'), false);
  assert.equal(canRoleDo('inconnu', 'saisir_note'), false);
});

test('aiBrain - parseAiJson valide', () => {
  const obj = parseAiJson('{"type":"query","target":"compter_donnees","params":{"entity":"students"},"reply":"ok"}');
  assert.ok(obj);
  assert.equal(obj.type, 'query');
  assert.equal(obj.target, 'compter_donnees');
});

test('aiBrain - parseAiJson rejette un type invalide', () => {
  const obj = parseAiJson('{"type":"foo","target":"x","params":{},"reply":"ok"}');
  assert.equal(obj, null);
});

test('aiBrain - buildPrompt contient role et message', () => {
  const p = buildPrompt({ role: 'directeur', views: [{id:'ecole',label:'Mon ecole'}], actions: ['compter_donnees'], context: {}, message: 'combien d eleves' });
  assert.match(p, /directeur/);
  assert.match(p, /combien d eleves/);
});

test('aiBrain - cascade hors-ligne retourne un JSON valide pour 10 phrases libres', async () => {
  const phrases = [
    'affiche ma classe',
    'combien de garcons',
    'cherche KABORE',
    'mets 8 en maths a KABORE',
    'pointe l absence de KABORE',
    'ajoute un eleve ALI',
    'modifie le statut de KABORE',
    'exporte le pdf',
    'recommande pour KABORE',
    'analyse ma classe'
  ];
  for (const p of phrases) {
    const r = await runCascade({ role: 'titulaire', message: p });
    assert.ok(r, `pas de resultat pour: ${p}`);
    assert.ok(['navigate','action_card','query','clarify','forbidden'].includes(r.type), `type invalide pour: ${p}`);
    assert.ok(typeof r.reply === 'string' && r.reply.length > 0, `reply vide pour: ${p}`);
    assert.ok(['puter', 'pollinations', 'offline', 'local', 'worker-llama3.3'].includes(r.engine), `moteur inconnu pour: ${p}`);
  }
});

test('aiBrain - cascade sur les 8 roles', async () => {
  const roles = ['titulaire', 'directeur', 'encadreur', 'chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens', 'super_admin'];
  for (const r of roles) {
    const res = await runCascade({ role: r, message: 'affiche le tableau de bord' });
    assert.ok(res, `pas de resultat pour ${r}`);
    assert.ok(['navigate','action_card','query','clarify','forbidden'].includes(res.type));
  }
});


test('normaliseur - nombres et trimestre en mots', () => {
  const s = normalizeInput('Fatimata a eu huit en calcul premier trimestre');
  assert.match(s, /8/);
  assert.match(s, /trimestre 1/);
});

test('recherche prudente - homonymes non inventes', () => {
  const cands = [{ full_name: 'KABORE Aminata' }, { full_name: 'KABORE Amina' }];
  const r = safeBestMatch('KABORE Ami', cands, { getText: x => x.full_name, threshold: 20 });
  assert.equal(r.best, null);
  assert.equal(r.ambiguous, true);
});

test('analyseur - intention et note', () => {
  const a = analyzeRequest('Fatimata a eu 8 en calcul', {});
  assert.ok(a.note === 8 || a.note === null);
  assert.ok(typeof a.negation === 'boolean');
});

test('registre - metadonnees et droits', () => {
  const tools = [{ name: 'saisir_note', description: 'saisir note', params: { eleve: 'string', note: 'number' }, run: async () => ({ ok: true }) }];
  const reg = createToolRegistry(tools);
  const meta = reg.metadata('saisir_note');
  assert.ok(Array.isArray(meta.requiredArgs));
  assert.ok(meta.requiredArgs.includes('eleve'));
  assert.equal(reg.canRun('saisir_note', 'titulaire'), true);
  assert.equal(reg.canRun('saisir_note', 'inconnu'), false);
});


test('Bug #1 - comptage filles appelle compter_eleves (sexe F) et renvoie 18 filles', async () => {
  const girls = [];
  for (let i = 1; i <= 18; i++) {
    girls.push({ id: 'g' + i, full_name: 'FILLE' + i + ' Test', nom: 'FILLE' + i, prenom: 'Test', gender: 'F', status: 'Nouveau', class_id: 'c1', school_id: 's1' });
  }
  const boys = [
    { id: 'b1', full_name: 'GARCON1 Test', nom: 'GARCON1', prenom: 'Test', gender: 'M', status: 'Nouveau', class_id: 'c1', school_id: 's1' }
  ];
  const state = makeState();
  const supabase = new MockSupabase({ students: girls.concat(boys), subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const intent = agent.detectIntent('J ai combien de filles dans ma classe ?');
  assert.equal(intent.tool, 'compter_eleves');
  assert.equal(intent.args.sexe, 'F');
  const res = await agent.processMessage('J ai combien de filles dans ma classe ?');
  const msg = res.join(' ');
  assert.match(msg, /Filles\s*:\s*18/);
});

test('Bug #2 - pointage absence payload sans class_id avec confirmation', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets mon premier eleve absent pour aujourd hui');
  assert.ok(res.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  assert.equal(agent.pendingConfirmation.type, 'pointer_absence');
  const res2 = await agent.processMessage('oui');
  assert.ok(res2.some(m => /pointe absent/i.test(m)));
  const inserted = supabase.data.presences;
  assert.ok(inserted.length >= 1, 'au moins une presence inseree');
  for (const row of inserted) {
    assert.equal(row.class_id, undefined, 'pas de colonne class_id');
    assert.equal(row.school_id, undefined, 'pas de colonne school_id');
    assert.ok(row.classe_id, 'classe_id present');
    assert.ok(row.eleve_id, 'eleve_id present');
    assert.ok(row.date_jour, 'date_jour present');
    assert.ok(row.statut, 'statut present');
  }
});

test('Mandatory confirmation before writing absence (carte validation)', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets le premier eleve absent ce matin');
  assert.ok(res.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  assert.equal(agent.pendingConfirmation.type, 'pointer_absence');
  // Refuse without confirmation  
  const res2 = await agent.processMessage('non');
  assert.ok(res2.some(m => /Action annulee/i.test(m)));
  assert.equal(supabase.data.presences.length, 0);
});

test('voie rapide locale - execution immédiate (Worker ou local)', async () => {
  const r = await runCascade({ role: 'titulaire', message: 'combien de filles dans ma classe' });
  // Nouveau flux : Worker Llama 3.3 d'abord, puis local si hors-ligne ou timeout
  assert.ok(['local', 'worker-llama3.3'].includes(r.engine), `moteur attendu: local|worker-llama3.3, obtenu: ${r.engine}`);
  assert.equal(r.target, 'compter_eleves');
});

test('voie rapide locale - navigation immediate', async () => {
  const r = await runCascade({ role: 'titulaire', message: 'affiche ma classe' });
  // navigation may or may not be local depending on confidence; accept local or offline
  assert.ok(['local', 'offline', 'puter', 'pollinations', 'worker-llama3.3'].includes(r.engine));
});


test("screen observer snapshot", async () => {
  const originalDoc = global.document;
  const originalWindow = global.window;
  global.document = {
    querySelectorAll: () => [
      { textContent: "eleve KABORE", dataset: { eleveId: "e1" }, tagName: "BUTTON", getBoundingClientRect: () => ({ width: 10, height: 10 }), click() {} },
      { textContent: "matiere Calcul", dataset: { matiere: "calcul" }, tagName: "BUTTON", getBoundingClientRect: () => ({ width: 10, height: 10 }), click() {} }
    ]
  };
  global.window = { __appState: { profile: { role: "titulaire", ecole_nom: "Ecole Test", class_id: "c1", classe_tenue: "CM1" } } };
  const snapshot = getLiveScreenSnapshot();
  assert.equal(snapshot.role, "titulaire");
  assert.ok(Array.isArray(snapshot.buttons));
  assert.ok(snapshot.buttons.length >= 1);
  const resolved = resolveEllipticalCommand("mets 8 au premier", snapshot);
  assert.ok(typeof resolved === "object");
  global.document = originalDoc;
  global.window = originalWindow;
});

test('voice recorder repli propre', async () => {
  const recorder = new VoiceRecorder();
  const { isWorkerConfigured, getWorkerUrl } = await import('../src/assistant/voiceRecorder.js');
  assert.equal(isWorkerConfigured(), true);
  assert.ok(getWorkerUrl().includes('bagre-a-replay'));
  assert.equal(typeof recorder.start, 'function');
  recorder.stop();
});

test('confirmation presence sur pointer_absence', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('mets le premier eleve absent ce matin');
  assert.ok(res.some(m => /Confirmer/i.test(m)));
  assert.ok(agent.pendingConfirmation);
  assert.equal(agent.pendingConfirmation.type, 'pointer_absence');
});

test('classement T1 - premier de ma classe', async () => {
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage("Qui est le premier de ma classe au premier trimestre ?");
  const joined = res.join(' ');
  assert.ok(/classement/i.test(joined) || /1er de la classe/i.test(joined) || /Major de classe/i.test(joined), 'devrait appeler classement');
  assert.ok(!/Classes : 3/i.test(joined), 'ne devrait pas afficher Classes : 3');
});

test('salutations conversationnelles', async () => {
  for (const greeting of ['Salut', 'Bonjour', 'Merci']) {
    const state = makeState({ role: 'titulaire' });
    const supabase = new MockSupabase({ students, subjects });
    const agent = createAgentCore({ state, supabase, render: () => {} });
    const res = await agent.processMessage(greeting);
    const joined = res.join(' ');
    assert.ok(joined.length > 0, `devrait repondre a ${greeting}`);
    assert.ok(!/je ne comprends pas/i.test(joined), `ne devrait pas dire je ne comprends pas pour ${greeting}`);
  }
});

test('salutations runCascade', async () => {
  const r = await runCascade({ role: 'titulaire', message: 'Salut' });
  assert.ok(r.reply && r.reply.length > 0);
  assert.ok(!/je ne comprends pas/i.test(r.reply));
});

test('lecture directe - cahier de notes (rang, moyenne, total, notes_manquantes)', async () => {
  const generatedNotes = [
    { id: 'e1', full_name: 'KABORE Aminata', _rang: 1, _moyenne: 8.5, _total: 85, _notes_manquantes: ['maths'] },
    { id: 'e2', full_name: 'OUEDRAOGO Moussa', _rang: 2, _moyenne: 6.2, _total: 62, _notes_manquantes: ['francais'] }
  ];
  global.window = { __appState: { profile: { role: 'titulaire', ecole_nom: 'Ecole Test', class_id: 'c1', classe_tenue: 'CM1' }, view: 'titulaire' }, __cebScreenStates: { notes: generatedNotes } };
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage("Qui est le premier de ma classe au premier trimestre ?");
  const joined = res.join(' ');
  assert.ok(joined.length > 0, 'devrait retourner des données');
  delete global.window;
});

test('lecture directe - fiche synthese (moyenne, forte, faible, >= 5, pourcentages)', async () => {
  const generatedSynthese = {
    havingBoys: 1,
    havingGirls: 1,
    havingTotal: 2,
    pctAyantGarcons: 50,
    pctAyantFilles: 50,
    pctAyantTotal: 100,
    totals: { classAverage: 7.5 }
  };
  global.window = { __appState: { profile: { role: 'titulaire', ecole_nom: 'Ecole Test', class_id: 'c1', classe_tenue: 'CM1' }, view: 'titulaire' }, __cebScreenStates: { synthese: generatedSynthese } };
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage("Moyenne de ma classe au premier trimestre");
  const joined = res.join(' ');
  assert.ok(joined.length > 0, 'devrait retourner des données synthèse');
  delete global.window;
});

test('lecture directe - propositions fin annee (lecture + liste a cocher redouble)', async () => {
  const generatedProposals = [
    { eleve: 'KABORE Aminata', decision: 'Admis' },
    { eleve: 'OUEDRAOGO Moussa', decision: 'Redouble' }
  ];
  global.window = { __appState: { profile: { role: 'titulaire', ecole_nom: 'Ecole Test', class_id: 'c1', classe_tenue: 'CM1' }, view: 'titulaire' }, __cebScreenStates: { proposition: generatedProposals } };
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage("Propositions de fin d'année de ma classe");
  const joined = res.join(' ');
  assert.ok(joined.length > 0, 'devrait retourner des propositions');
  delete global.window;
});

test('lecture directe - arret mensuel/annuel registre et tableau synoptique', async () => {
  const generatedRegistre = { inscrits: 25, presents: 23, absents: 2, tauxFrequence: 92 };
  const generatedSynoptique = { garcons: 12, filles: 13, total: 25, edf: 1, esh: 0 };
  global.window = { __appState: { profile: { role: 'directeur', ecole_nom: 'Ecole Test', school_id: 's1' }, view: 'directeur' }, __cebScreenStates: { registre: generatedRegistre, 'class-synthese': generatedSynoptique } };
  const state = makeState({ role: 'directeur', school_id: 's1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage("Arrêt mensuel du registre d'appel");
  const joined = res.join(' ');
  assert.ok(joined.length > 0, 'devrait retourner des données registre');
  delete global.window;
});

test('lecture directe - cahier journal (ouverture + carte de preparation)', async () => {
  const generatedJournal = { seances: [{ matiere: 'Francais', heure: '08:00' }] };
  global.window = { __appState: { profile: { role: 'titulaire', ecole_nom: 'Ecole Test', class_id: 'c1', classe_tenue: 'CM1' }, view: 'titulaire' }, __cebScreenStates: { journal: generatedJournal } };
  const state = makeState({ role: 'titulaire', class_id: 'c1', classe_tenue: 'CM1' });
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage("Ouvre le cahier journal");
  const joined = res.join(' ');
  assert.ok(joined.length > 0, 'devrait retourner des données journal');
  delete global.window;
});

test('raccourcis 8 roles - aucun echec', async () => {
  const roles = ['titulaire', 'directeur', 'encadreur', 'chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens', 'super_admin'];
  const { getRoleSuggestions } = await import('../src/assistant/roleProfiles.js');
  for (const role of roles) {
    const suggestions = getRoleSuggestions(role);
    for (const s of suggestions) {
      const state = makeState({ role });
      const supabase = new MockSupabase({ students, subjects });
      const agent = createAgentCore({ state, supabase, render: () => {} });
      let res;
      try {
        res = await agent.processMessage(s);
      } catch (e) {
        assert.fail(`Erreur sur ${role}: "${s}" -> ${e && e.message ? e.message : e}`);
      }
      const joined = (res || []).join(' ');
      assert.ok(joined.length > 0, `Pas de reponse pour ${role}: "${s}"`);
    }
  }
});
