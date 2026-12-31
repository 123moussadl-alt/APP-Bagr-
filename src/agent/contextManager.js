/**
 * Agent — Mémoire conversationnelle légère (élève, matière, trimestre, document,
 * dernière intention) pour comprendre les relances courtes.
 */

export function createContextManager() {
  const memory = {
    lastRaw: '',
    lastIntent: '',        // moyennes | taux | absences | notes | cahier | proposition | mutuelle | export | registre | effectifs
    lastDocument: '',      // vue documentaire cible : notes | bulletins | bulletins-annuels | synthese | proposition | registre | annuels | cartes-scolaires | mutuelle
    studentId: '',
    studentName: '',
    subjectId: '',
    subjectName: '',
    term: null,
    classId: '',
    noteMode: '',
    history: []
  };

  function update(patch = {}) {
    Object.keys(patch).forEach(key => {
      if (patch[key] !== undefined && Object.prototype.hasOwnProperty.call(memory, key)) {
        memory[key] = patch[key];
      }
    });
    if (patch.lastRaw) {
      memory.history.push({
        raw: patch.lastRaw,
        intent: memory.lastIntent,
        studentId: memory.studentId,
        subjectId: memory.subjectId,
        term: memory.term,
        document: memory.lastDocument,
        at: Date.now()
      });
      if (memory.history.length > 20) memory.history.shift();
    }
  }

  function get() { return { ...memory, history: memory.history.slice(-8) }; }

  function reset() {
    memory.lastRaw = '';
    memory.lastIntent = '';
    memory.lastDocument = '';
    memory.studentId = '';
    memory.studentName = '';
    memory.subjectId = '';
    memory.subjectName = '';
    memory.term = null;
    memory.classId = '';
    memory.noteMode = '';
    memory.history = [];
  }

  return { update, get, reset };
}

export function greetingForHour(date = new Date()) {
  const h = date.getHours();
  if (h < 13) return 'Bonjour';
  if (h < 18) return 'Bon après-midi';
  return 'Bonsoir';
}

export function userDisplayName(state = {}) {
  const p = state.profile || {};
  const full = String(p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ')).trim();
  if (full) return full.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  return p.prenom || p.nom || '';
}
