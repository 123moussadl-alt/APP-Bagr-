/**
 * Utilitaires textuels pour l'agent CEB Bagré.
 * Normalisation, tokenisation, correction de frappe, expansion de synonymes.
 */

export function normalizeText(value) {
  return String(value == null ? '' : value)
    .replace(/['’`´]/g, ' ')
    .replace(/-/g, ' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

export function tokenize(value) {
  return normalizeText(value).split(/[^a-z0-9]+/).filter(Boolean);
}

export function levenshtein(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

const KEY_TERMS = [
  'eleve', 'classe', 'ecole', 'matiere', 'note', 'moyenne', 'absence', 'registre',
  'bulletin', 'synthese', 'synoptique', 'examen', 'blanc', 'mutuelle', 'cotisation',
  'operation', 'agent', 'presence', 'proposition', 'fin', 'annee', 'scolaire',
  'cloture', 'verrouillage', 'report', 'statistique', 'effectif', 'pai', 'sport',
  'eps', 'carte', 'compte', 'parametre', 'permission', 'perimetre', 'contexte',
  'classement', 'major', 'trimestre', 't1', 't2', 't3', 'matin', 'soir', 'major'
];

export function correctToken(tok) {
  const t = normalizeText(tok);
  if (t.length < 4) return t;
  let best = t; let bestD = 2;
  for (const w of KEY_TERMS) {
    if (Math.abs(w.length - t.length) > 2) continue;
    const d = levenshtein(w, t);
    if (d < bestD) { bestD = d; best = w; }
  }
  return bestD <= 2 ? best : t;
}

const NUMBER_WORDS = {
  zero:0, un:1, une:1, deux:2, trois:3, quatre:4, cinq:5, six:6, sept:7, huit:8, neuf:9, dix:10,
  onze:11, douze:12, treize:13, quatorze:14, quinze:15, seize:16, dixsept:17, dixhuit:18, dixneuf:19, vingt:20
};

const DATE_WORDS = {
  premier:1, premiere:1, '1er':1, '1ere':1, deuxieme:2, deuxieme:2, troisieme:3, troisieme:3
};

export function normalizeInput(value) {
  // Normalise accents et ponctuation mais conserve la casse pour les noms propres.
  let s = String(value == null ? '' : value)
    .replace(/['’`´]/g, ' ')
    .replace(/-/g, ' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();
  // Nettoyage ponctuation simple (garder les virgules, deux-points et points-virgules pour le decoupage)
  s = s.replace(/[!?]/g, ' ').replace(/\s+/g, ' ').trim();
  // Correction fautes frequentes
  s = s.replace(/\babsan\b/g, 'absent').replace(/\bnotee\b/g, 'note').replace(/\bmatier\b/g, 'matiere').replace(/\blabsence\b/g, 'l absence');
  // Nombres dits en mots -> chiffres (notes simples), sauf articles (un/une)
  s = s.replace(/\b(deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)\b/g, (m) => {
    const n = NUMBER_WORDS[m];
    return n !== undefined ? String(n) : m;
  });
  // Trimestre dit en mots
  s = s.replace(/\bpremier trimestre\b/g, 'trimestre 1')
       .replace(/\bdeuxieme trimestre\b/g, 'trimestre 2')
       .replace(/\btroisieme trimestre\b/g, 'trimestre 3');
  return s;
}

export function correctTypos(text) {
  const raw = String(text || '');
  return raw.split(/(\s+)/).map(tok => {
    if (!tok.trim() || /[^a-z0-9]/i.test(tok.trim()) && tok.trim().length > 0 && /\d/.test(tok)) return tok;
    const trimmed = tok.trim();
    if (trimmed.length < 4) return tok;
    const corrected = correctToken(trimmed);
    return tok.replace(trimmed, corrected);
  }).join('');
}