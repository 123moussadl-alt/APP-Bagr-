/**
 * Utilitaires de formatage — Educ CEB Bagré
 */

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatNumber(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    return Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
  }
  return String(val);
}

/**
 * Formateur numérique unique : arrondit à maximum 2 chiffres après la virgule,
 * utilise la virgule française et ne garde pas de décimales inutiles pour
 * les entiers (ex. 6,67 ; 75,50 ; 8,25 ; 10).
 */
export function formatDecimal2(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'boolean') return String(val);
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  const rounded = Math.round(num * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace('.', ',');
}

export function formatClassName(classe) {
  const division = String((classe && classe.division) || '').trim();
  const parts = [classe && classe.level, classe && classe.name, division && division.toLowerCase() !== 'unique' ? division : '']
    .map(value => String(value || '').trim())
    .filter(Boolean);
  const seen = new Set();
  return parts.join(' ').split(/\s+/).filter(token => {
    const key = token.toLocaleUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(' ');
}

export function formatPct(val) {
  const value = Number(val);
  if (!Number.isFinite(value)) return '0%';
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(2)}%`;
}

export function formatPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('226')) return '+' + digits;
  if (digits.startsWith('0') && digits.length === 9) return '+226' + digits.substring(1);
  if (digits.length === 8) return '+226' + digits;
  return phone;
}

export function formatDateFr(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

export function roleLabel(role) {
  const labels = {
    titulaire: 'Titulaire de classe',
    directeur: 'Directeur d\'école',
    encadreur: 'Encadreur',
    chef_ceb: 'Chef CEB',
    chef_personnel: 'Chef du Personnel',
    statisticien: 'Statisticien',
    responsable_examens: 'Responsable des Examens et Concours',
    agent_bureau_ceb: 'Agent de bureau CEB'
  };
  return labels[role] || role;
}

export function levelLabel(level) {
  const labels = { CP1: 'CP1', CP2: 'CP2', CE1: 'CE1', CE2: 'CE2', CM1: 'CM1', CM2: 'CM2' };
  return labels[level] || level;
}

export function defaultSubjects(_level) {
  return [
    { id: 'francais', name: 'Français', max: 10 },
    { id: 'math', name: 'Mathématiques', max: 10 },
    { id: 'eveil', name: 'Éveil / Sciences', max: 10 },
    { id: 'eps', name: 'Éducation Physique', max: 10 }
  ];
}

/** Première valeur réellement renseignée (ignore null/undefined/'', garde 0). */
export function pickValue(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

/**
 * Convertit un trimestre quelconque en numéro 1..3 :
 * `1`, `'1'`, `'T1'`, `'1er Trimestre'`, `'Trimestre 1'`, `2`, `'T2'`…
 */
export function normalizeTerm(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  if (!text) return null;
  const match = text.match(/[1-3]/);
  return match ? parseInt(match[0], 10) : null;
}

/**
 * Normalise les lignes de notes (tolère eleve_id/student_id,
 * matiere_id/subject_id, note/valeur/score, trimestre/trimester/term)
 * vers un format standard { eleve_id, matiere_id, trimestre, note }.
 * Les autres colonnes (id, updated_at, …) sont conservées.
 */
export function normalizeNotes(notes) {
  if (!notes || !notes.length) return [];
  return notes.map(n => {
    const eleveId = pickValue(n.eleve_id, n.student_id);
    const matiereId = pickValue(n.matiere_id, n.subject_id);
    const note = pickValue(n.note, n.valeur, n.score);
    const rawTerm = pickValue(n.trimestre, n.trimester, n.term);
    return {
      ...n,
      eleve_id: eleveId,
      matiere_id: matiereId,
      trimestre: normalizeTerm(rawTerm),
      note
    };
  });
}