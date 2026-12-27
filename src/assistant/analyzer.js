import { normalizeText, normalizeInput } from './text.js';
import { detectIntentWithRules } from './intentRules.js';
import { resolveCanonicalIds } from './canonicalIds.js';

export function analyzeRequest(text, memory = {}) {
  const raw = String(text || '');
  const normalized = normalizeInput(raw);
  const negation = /\\b(pas|non|jamais|aucun|sans)\\b/.test(normalized);
  const intent = detectIntentWithRules ? detectIntentWithRules(normalized, memory, {}) : null;

  // note (first number that looks like a grade)
  const noteMatch = normalized.match(/\\b(\\d+(?:[.,]\\d+)?)\\b/);
  const note = noteMatch ? Number(noteMatch[1].replace(',', '.')) : null;

  // trimestre
  const termMatch = normalized.match(/t\\s?(\\d)|trimestre\\s?(\\d)/);
  const term = termMatch ? Number(termMatch[1] || termMatch[2]) : (memory && memory.lastTerm) || null;

  // date simple
  const dateMatch = raw.match(/\\b(\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?)\\b/);
  const date = dateMatch ? dateMatch[1] : null;

  // subject (known school subjects) - simple heuristic
  const subjectCandidates = ['maths', 'mathematiques', 'francais', 'lecture', 'calcul', 'ecriture', 'histoire', 'geographie'];
  const subject = subjectCandidates.find(s => normalized.includes(s)) || (memory && memory.lastSubject) || null;

  // class
  const classMatch = normalized.match(/\\b(cm1|cm2|ce1|ce2|cp|sixieme|classe [a-z0-9]+)\\b/);
  const className = classMatch ? classMatch[1].toUpperCase() : null;

  // name: capitalized words (2+ letters) excluding common words
  const stop = new Set(['je', 'tu', 'il', 'elle', 'nous', 'vous', 'ils', 'elles', 'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'a', 'au', 'aux', 'et', 'ou', 'pour', 'pas', 'non']);
  const nameTokens = raw.split(/\\s+/).filter(w => /^[A-ZÀ-ÿ][a-zà-ÿ]{2,}$/.test(w) && !stop.has(normalizeText(w)));
  const name = nameTokens.length ? nameTokens.join(' ') : null;

  const object = intent && intent.tool ? intent.tool : null;
  // IDs canoniques : Synonymes -> ACT_* / OBJ_* -> combinaison
  const canonical = resolveCanonicalIds(raw);
  // Calcul de la confiance : 0.85 si l'intention est claire (comptage, presence, navigation, note), 0.7 sinon.
  let confidence = 0.3;
  if (intent && intent.tool) {
    const tool = String(intent.tool);
    const clearTools = ['compter_eleves', 'compter_donnees', 'pointer_absence', 'pointer_absences_groupees', 'saisir_note', 'naviguer', 'ouvrir_ecran'];
    if (clearTools.includes(tool)) {
      confidence = 0.85;
    } else {
      confidence = 0.7;
    }
  }

  return {
    intent: intent && intent.tool ? intent.tool : null,
    object,
    actionId: canonical.actionId,
    objectId: canonical.objectId,
    combination: canonical.combination,
    canonicalTool: canonical.tool,
    name,
    className,
    date,
    subject,
    note,
    term,
    negation,
    confidence
  };
}