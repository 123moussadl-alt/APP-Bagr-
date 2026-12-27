/**
 * Registre centralisé des outils de l'assistant.
 * Fournit des métadonnées (type d'action, risque, permissions) et
 * une vue unique pour l'IA et l'orchestration.
 */

import { WRITE_ROLES } from '../utils/permissions.js';

const WRITE_HINT = /ajout|saisir|pointer|supprim|modif|renommer|ecrire|delete|create|update|insert/i;
const HIGH_RISK_HINT = /supprim|delete|clotur|efface|overwrite/i;
const ADMIN_HINT = /compte|ecole|assistant|parametre|permission|perimetre/i;

function inferRoles(name, description) {
  const text = `${name || ''} ${description || ''}`;
  if (HIGH_RISK_HINT.test(text) || WRITE_HINT.test(text)) return [...WRITE_ROLES];
  if (ADMIN_HINT.test(text) && /assistant|compte|ecole/i.test(text)) return ['super_admin', 'chef_ceb'];
  return ['*'];
}

function inferRequiredArgs(params) {
  const out = [];
  if (!params || typeof params !== 'object') return out;
  for (const key of Object.keys(params)) {
    if (!key.endsWith('?')) out.push(key);
  }
  return out;
}

function inferVerification(name, description) {
  const text = `${name || ''} ${description || ''}`;
  if (HIGH_RISK_HINT.test(text) || WRITE_HINT.test(text)) return 'database';
  return 'none';
}

export function createToolRegistry(tools) {
  const list = Array.isArray(tools) ? tools.slice() : [];
  const byName = new Map(list.map(t => [t.name, t]));

  function metadata(name) {
    const tool = byName.get(name);
    if (!tool) return null;
    const write = WRITE_HINT.test(name) || WRITE_HINT.test(tool.description || '');
    const highRisk = HIGH_RISK_HINT.test(name) || HIGH_RISK_HINT.test(tool.description || '');
    const roles = inferRoles(name, tool.description);
    const requiredArgs = inferRequiredArgs(tool.params);
    return {
      name: tool.name,
      description: tool.description || '',
      params: tool.params || {},
      write,
      risk: highRisk ? 'high' : (write ? 'medium' : 'low'),
      requiresConfirmation: highRisk,
      roles,
      requiredArgs,
      verification: inferVerification(name, tool.description)
    };
  }

  function canRun(name, role) {
    const meta = metadata(name);
    if (!meta) return false;
    if (meta.roles.includes('*')) return true;
    return meta.roles.includes(role);
  }

  function missingArgs(name, args) {
    const meta = metadata(name);
    if (!meta) return [];
    const a = args || {};
    return meta.requiredArgs.filter(k => a[k] === undefined || a[k] === null || a[k] === '');
  }

  return {
    get(name) { return byName.get(name); },
    has(name) { return byName.has(name); },
    list() { return list.slice(); },
    names() { return list.map(t => t.name); },
    metadata(name) { return metadata(name); },
    allMetadata() { return list.map(t => metadata(t.name)); },
    canRun(name, role) { return canRun(name, role); },
    missingArgs(name, args) { return missingArgs(name, args); },
    toAiTools() {
      return list.map(t => ({
        name: t.name,
        description: t.description,
        parameters: t.params
      }));
    }
  };
}