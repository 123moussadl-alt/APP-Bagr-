/**
 * Suivi « sale » des notes : permet de n'envoyer à Supabase que les notes
 * réellement nouvelles ou modifiées depuis le dernier enregistrement.
 * Aucune donnée existante n'est supprimée ici.
 */

export const NO_PENDING_GRADES_MESSAGE =
  'Aucune nouvelle note ou modification à enregistrer (tout est déjà à jour).';

export const SAVE_NOTES_LABEL = '💾 Enregistrer les notes';

/** Clé stable : élève + matière + trimestre (ou portée équivalente). */
export function gradeSnapshotKey(studentId, subjectId, scope) {
  return `${String(studentId)}_${String(subjectId)}_${String(scope == null ? '' : scope)}`;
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
    if (dirtyKeys.has(key)) input.dataset.dirty = '1';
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
