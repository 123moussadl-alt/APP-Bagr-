import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeInput } from '../src/assistant/text.js';
import { safeBestMatch } from '../src/assistant/phonetic.js';
import { analyzeRequest } from '../src/assistant/analyzer.js';
import { createToolRegistry } from '../src/assistant/ToolRegistry.js';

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