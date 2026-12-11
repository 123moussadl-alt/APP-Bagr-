/**
 * Suivi « sale » des notes : permet de n'envoyer à Supabase que les notes
 * réellement nouvelles ou modifiées depuis le dernier enregistrement.
 * Aucune donnée existante n'est supprimée ici.
 */

export const NO_PENDING_GRADES_MESSAGE =
  'Aucune nouvelle note ou modification à enregistrer (tout est déjà à jour).';

export const SAVE_NOTES_LABEL = '💾 Enregistrer les notes';

export const GRADE_DRAFT_RESTORED_MESSAGE = (count) =>
  `💾 Brouillon local restauré (${count} note(s) récupérée(s) automatiquement). Cliquez sur Enregistrer les notes pour valider.`;

/** Clé stable : élève + matière + trimestre (ou portée équivalente). */
export function gradeSnapshotKey(studentId, subjectId, scope) {
  return `${String(studentId)}_${String(subjectId)}_${String(scope == null ? '' : scope)}`;
}

/** Clé du brouillon local : classe + trimestre + année scolaire. */
export function gradeDraftKey(classId, scope, schoolYear = '') {
  return `draft_grades_${classId || 'classe'}_${scope || '0'}_${schoolYear || ''}`;
}

/**
 * Normalise une valeur de note pour la comparaison.
 * `5`, `5.0`, `05`, `5,0` et `" 5 "` donnent tous `"5"`.
 */
export function gradeValueToken(value) {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  if (text === '') return '';
  const normalized = text.replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) ? String(number) : normalized;
}

export function snapshotValue(snapshot, key) {
  return snapshot && typeof snapshot.has === 'function' && snapshot.has(key)
    ? snapshot.get(key)
    : '';
}

/** Lit le brouillon local et ne garde que les valeurs non vides. */
export function readGradeDraft(draftKey) {
  if (!draftKey || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(draftKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const values = parsed && typeof parsed === 'object'
      ? (parsed.values && typeof parsed.values === 'object' ? parsed.values : parsed)
      : {};
    return Object.entries(values).reduce((acc, [key, value]) => {
      const token = gradeValueToken(value);
      if (token !== '') acc[key] = token;
      return acc;
    }, {});
  } catch (error) {
    return {};
  }
}

/** Écrit le brouillon local ; supprime la clé s'il n'y a plus rien à garder. */
export function writeGradeDraft(draftKey, values) {
  if (!draftKey || typeof localStorage === 'undefined') return;
  try {
    const entries = Object.entries(values || {}).filter(([, value]) => gradeValueToken(value) !== '');
    if (!entries.length) {
      localStorage.removeItem(draftKey);
      return;
    }
    localStorage.setItem(draftKey, JSON.stringify({
      saved_at: new Date().toISOString(),
      values: Object.fromEntries(entries.map(([key, value]) => [key, gradeValueToken(value)]))
    }));
  } catch (error) {
    console.warn('Impossible de sauvegarder le brouillon local des notes.', error);
  }
}

export function clearGradeDraft(draftKey) {
  if (!draftKey || typeof localStorage === 'undefined') return;
  try { localStorage.removeItem(draftKey); } catch (error) { /* stockage indisponible */ }
}

/** Valeurs du brouillon correspondant aux champs actuellement modifiés. */
export function buildGradeDraftValues({ root, selector, scope, snapshot }) {
  if (!root) return {};
  const values = {};
  root.querySelectorAll(selector).forEach(input => {
    const studentId = input.dataset.student;
    const subjectId = input.dataset.subject;
    if (!studentId || !subjectId) return;
    const key = gradeSnapshotKey(studentId, subjectId, scope);
    const next = gradeValueToken(input.value);
    const previous = snapshotValue(snapshot, key);
    if (next !== previous) values[key] = next;
  });
  return values;
}

/**
 * Fusionne le brouillon local dans les champs, après chargement de Supabase.
 * Ne remplace jamais une note enregistrée par une valeur identique.
 * Retourne le nombre de notes réellement restaurées.
 */
export function applyGradeDraftToInputs({ root, selector, scope, snapshot, draft }) {
  if (!root || !draft || !Object.keys(draft).length) return 0;
  const restoredKeys = new Set();
  root.querySelectorAll(selector).forEach(input => {
    const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, scope);
    if (!Object.prototype.hasOwnProperty.call(draft, key)) return;
    const next = gradeValueToken(draft[key]);
    const previous = snapshotValue(snapshot, key);
    if (next === previous) return;
    input.value = next;
    restoredKeys.add(key);
  });
  return restoredKeys.size;
}

/**
 * Regroupe les champs de note par clé et ne retourne que ceux dont la valeur
 * diffère du snapshot. Le champ actif (focus) est prioritaire pour éviter
 * qu'une ancienne valeur du tableau récapitulatif masque la saisie en cours.
 */
export function collectDirtyGradeGroups({ root, selector, scope, snapshot }) {
  const groups = new Map();
  const container = root || document;
  Array.from(container.querySelectorAll(selector)).forEach(input => {
    if (!input || input.dataset.lockedByOther === '1' || input.disabled || input.readOnly) return;
    // Une saisie refusée (hors barème) a été vidée par la validation : elle ne
    // correspond à aucune modification enregistrable, la note en base reste.
    if (input.dataset.gradeRejected === '1') return;
    const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, scope);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(input);
  });

  const dirty = [];
  groups.forEach((inputs, key) => {
    const saved = snapshotValue(snapshot, key);
    const focused = inputs.find(input => input === document.activeElement);
    const changed = inputs.find(input => gradeValueToken(input.value) !== saved);
    const chosen = focused || changed || inputs[0];
    const value = gradeValueToken(chosen.value);
    if (value !== saved) {
      dirty.push({
        key,
        inputs,
        input: chosen,
        value,
        studentId: chosen.dataset.student,
        subjectId: chosen.dataset.subject
      });
    }
  });
  return dirty;
}

/** Marque ou démarque les champs selon les clés réellement modifiées. */
export function applyDirtyGradeState({ root, selector, scope, dirty }) {
  const dirtyKeys = new Set((dirty || []).map(item => item.key));
  const container = root || document;
  Array.from(container.querySelectorAll(selector)).forEach(input => {
    if (!input || input.dataset.lockedByOther === '1') return;
    const key = gradeSnapshotKey(input.dataset.student, input.dataset.subject, scope);
    if (dirtyKeys.has(key)) input.dataset.dirty = 'true';
    else delete input.dataset.dirty;
  });
}

/** Affiche le nombre de notes en attente sur le bouton d'enregistrement. */
export function updateSaveNotesBadge(button, count, baseLabel = SAVE_NOTES_LABEL) {
  if (!button || button.disabled) return;
  const safeCount = Math.max(0, Number(count) || 0);
  button.textContent = safeCount > 0
    ? `${baseLabel} (${safeCount} modifiée${safeCount > 1 ? 's' : ''})`
    : baseLabel;
}

/**
 * Active un garde-fou de rechargement tant que des notes ne sont pas
 * enregistrées. `window.__educHasUnsavedGrades` est aussi consulté par le
 * service worker pour ne jamais recharger la page pendant une saisie.
 */
export function setUnsavedGradesGuard({ active, message }) {
  if (typeof window === 'undefined') return;
  window.__educHasUnsavedGrades = !!active;
  if (active) {
    if (window.__educBeforeUnloadGuard) return;
    const handler = event => {
      if (!window.__educHasUnsavedGrades) return;
      const text = message || 'Des notes non enregistrées sont présentes. Quitter la page risque de les perdre.';
      event.preventDefault();
      event.returnValue = text;
      return text;
    };
    window.__educBeforeUnloadGuard = handler;
    window.addEventListener('beforeunload', handler);
  } else {
    const handler = window.__educBeforeUnloadGuard;
    if (handler) window.removeEventListener('beforeunload', handler);
    window.__educBeforeUnloadGuard = null;
  }
}
