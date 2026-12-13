/**
 * Ordre d'affichage des matières d'une classe.
 *
 * L'ordre est mémorisé sur l'appareil (localStorage) pour fonctionner sans
 * colonne SQL. Si la table `matieres` possède déjà une colonne `ordre` ou
 * `position`, il est aussi enregistré dans Supabase. Aucune ligne `notes`
 * n'est modifiée : seul l'ordre d'affichage change.
 */

const ORDER_KEY_PREFIX = 'ceb.subjectOrder.';

function storageAvailable() {
  try {
    return typeof window !== 'undefined' && !!window.localStorage;
  } catch (error) {
    return false;
  }
}

export function subjectOrderKey(classId) {
  return `${ORDER_KEY_PREFIX}${String(classId == null ? '' : classId)}`;
}

export function readStoredSubjectOrder(classId) {
  if (classId == null || !storageAvailable()) return [];
  try {
    const raw = window.localStorage.getItem(subjectOrderKey(classId));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.map(value => String(value)) : [];
  } catch (error) {
    return [];
  }
}

export function writeStoredSubjectOrder(classId, orderedIds) {
  if (classId == null || !storageAvailable()) return;
  try {
    window.localStorage.setItem(subjectOrderKey(classId), JSON.stringify((orderedIds || []).map(value => String(value))));
  } catch (error) {
    /* quota plein ou stockage bloqué : l'ordre reste celui de la base. */
  }
}

/** Renvoie `ordre` ou `position` si la colonne existe réellement sur la table. */
export function detectOrderColumn(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (list.some(row => row && Object.prototype.hasOwnProperty.call(row, 'ordre'))) return 'ordre';
  if (list.some(row => row && Object.prototype.hasOwnProperty.call(row, 'position'))) return 'position';
  return null;
}

function storedRankMap(classId) {
  const stored = readStoredSubjectOrder(classId);
  return new Map(stored.map((id, index) => [String(id), index]));
}

/**
 * Trie une copie de la liste sans jamais toucher aux identifiants.
 * Priorité : ordre mémorisé sur l'appareil, puis colonne SQL, puis ordre reçu.
 */
export function sortSubjectsByOrder(subjects, classId) {
  const list = Array.isArray(subjects) ? subjects.slice() : [];
  if (list.length < 2) return list;
  const storedIndex = storedRankMap(classId);

  return list
    .map((subject, index) => {
      let rank;
      const id = subject && subject.id != null ? String(subject.id) : '';
      if (storedIndex.has(id)) {
        rank = storedIndex.get(id);
      } else {
        const rawValue = subject ? (subject.ordre != null ? subject.ordre : subject.position) : null;
        const numeric = rawValue === null || rawValue === undefined || rawValue === '' ? NaN : Number(rawValue);
        rank = Number.isFinite(numeric) ? numeric : Number.MAX_SAFE_INTEGER;
      }
      return { subject, index, rank };
    })
    .sort((a, b) => (a.rank - b.rank) || (a.index - b.index))
    .map(entry => entry.subject);
}

/**
 * Enregistre l'ordre choisi. Écrit toujours sur l'appareil, puis tente la base
 * uniquement si la colonne `ordre`/`position` existe (sinon zéro erreur SQL).
 */
export async function persistSubjectOrder(supabase, classId, orderedSubjects) {
  const list = (orderedSubjects || []).filter(subject => subject && subject.id != null);
  writeStoredSubjectOrder(classId, list.map(subject => subject.id));
  if (!supabase || classId == null || !list.length) return;
  const column = detectOrderColumn(list);
  if (!column) return;

  for (let index = 0; index < list.length; index += 1) {
    const subject = list[index];
    const { error } = await supabase
      .from('matieres')
      .update({ [column]: index + 1 })
      .eq('id', subject.id);
    if (error) throw error;
    subject[column] = index + 1;
    if (subject.ordre !== undefined) subject.ordre = index + 1;
  }
}
