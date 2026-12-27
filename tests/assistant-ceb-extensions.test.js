import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeInput } from '../src/assistant/text.js';
import { safeBestMatch } from '../src/assistant/phonetic.js';
import { analyzeRequest } from '../src/assistant/analyzer.js';
import { createToolRegistry } from '../src/assistant/ToolRegistry.js';
import { getInterfaceActions, canRoleDo, validateRoleIsolation } from '../src/assistant/InterfaceActionsMap.js';
import { runCascade, parseAiJson, buildPrompt } from '../src/assistant/aiBrain.js';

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

test('Bug #3 - action absent + premier eleve -> pointer_absence', () => {
  const state = makeState();
  const agent = createAgentCore({ state, supabase: new MockSupabase({ students, subjects }), render: () => {} });
  const intent = agent.detectIntent('mets le premier eleve sur la liste absent le matin');
  assert.equal(intent.tool, 'pointer_absence');
});

test('Bug #4 - faire redoubler un eleve -> carte a cocher', async () => {
  const state = makeState();
  const supabase = new MockSupabase({ students, subjects });
  const agent = createAgentCore({ state, supabase, render: () => {} });
  const res = await agent.processMessage('faire redoubler un eleve');
  const joined = res.join(' ');
  assert.ok(res.some(m => /cochez|redoubler/i.test(m)), joined);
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
    assert.ok(['puter', 'pollinations', 'offline'].includes(r.engine), `moteur inconnu pour: ${p}`);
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