/**
 * Registre centralisé des outils de l'assistant.
 * Fournit des métadonnées (type d'action, risque, permissions) et
 * une vue unique pour l'IA et l'orchestration.
 */

const WRITE_HINT = /ajout|saisir|pointer|supprim|modif|renommer|ecrire|delete|create|update|insert/i;
const HIGH_RISK_HINT = /supprim|delete|clotur|efface|overwrite/i;

export function createToolRegistry(tools) {
  const list = Array.isArray(tools) ? tools.slice() : [];
  const byName = new Map(list.map(t => [t.name, t]));

  function metadata(name) {
    const tool = byName.get(name);
    if (!tool) return null;
    const write = WRITE_HINT.test(name) || WRITE_HINT.test(tool.description || '');
    const highRisk = HIGH_RISK_HINT.test(name) || HIGH_RISK_HINT.test(tool.description || '');
    return {
      name: tool.name,
      description: tool.description || '',
      params: tool.params || {},
      write,
      risk: highRisk ? 'high' : (write ? 'medium' : 'low'),
      requiresConfirmation: highRisk
    };
  }

  return {
    get(name) { return byName.get(name); },
    has(name) { return byName.has(name); },
    list() { return list.slice(); },
    names() { return list.map(t => t.name); },
    metadata(name) { return metadata(name); },
    allMetadata() { return list.map(t => metadata(t.name)); },
    toAiTools() {
      return list.map(t => ({
        name: t.name,
        description: t.description,
        parameters: t.params
      }));
    }
  };
}