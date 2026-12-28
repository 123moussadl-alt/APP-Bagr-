/**
 * Tri alphabétique partagé des élèves — Educ CEB Bagré
 *
 * Toutes les listes d'élèves (Liste des élèves, Cahier des notes,
 * Registre d'appel, Bulletins, vues Directeur et Chef de la CEB) passent
 * par ce helper afin que l'ordre et les numéros d'ordre soient identiques
 * partout, y compris juste après l'ajout ou la modification d'un élève.
 */

/**
 * Sépare le nom de famille des prénoms.
 * Les enregistrements historiques ne stockent que `full_name` (« NOM Prénom(s) ») :
 * le premier mot est considéré comme le nom, le reste comme les prénoms.
 */
export function studentNameParts(student) {
  const s = student || {};
  const nom = String(s.nom ?? '').trim();
  const prenom = String(s.prenom ?? '').trim();
  if (nom && prenom) return { nom, prenom };
  const tokens = String(s.full_name ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    nom: nom || tokens[0] || '',
    prenom: prenom || tokens.slice(1).join(' ')
  };
}

/** Nom complet normalisé « Nom Prénom(s) ». */
export function studentFullName(student) {
  const { nom, prenom } = studentNameParts(student);
  return [nom, prenom].filter(Boolean).join(' ');
}

/** Un élève est décédé si la colonne booléenne `deces` est positionnée. */
export function isStudentDeces(s) {
  return s?.deces === true || s?.deces === 1 || s?.deces === 'true' || s?.deces === '1';
}

/** Un élève actif n'est ni décédé ni abandonneur (statut 'A' / « Abandon »). */
export function isActiveStudent(s) {
  return !isStudentDeces(s) && String(s?.status || s?.statut || '').trim() !== 'A' && !/abandon/i.test(String(s?.status || s?.statut || ''));
}

/** Statut affichable dans les tableaux (Décédé / Nouveau / Redoublant / A). */
export function studentStatusLabel(student) {
  if (isStudentDeces(student)) return 'Décédé';
  const status = String((student && student.status) || '').trim();
  if (status === 'A') return 'A';
  if (status === 'Redoublant') return 'Redoublant';
  return 'Nouveau';
}

/**
 * Trie la liste sur place par nom puis prénom, avec comparaison française
 * insensible à la casse et aux accents. Renvoie la liste triée.
 */
export function sortStudents(students) {
  const list = Array.isArray(students) ? students : [];
  list.forEach(student => {
    if (!student || typeof student !== 'object') return;
    if (!student.nom || !student.prenom) {
      const parts = studentNameParts(student);
      if (!student.nom) student.nom = parts.nom;
      if (!student.prenom) student.prenom = parts.prenom;
    }
  });
  return list.sort((a, b) =>
    (a.nom || '').localeCompare(b.nom || '', 'fr', { sensitivity: 'base' })
    || (a.prenom || '').localeCompare(b.prenom || '', 'fr', { sensitivity: 'base' })
  );
}
