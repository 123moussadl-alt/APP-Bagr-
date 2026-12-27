/**
 * Moteur phonetique francais autonome pour l'Assistant CEB Bagre.
 * Aucune cle API, aucune dependance externe.
 *
 * Associe une requete orale/ecrite aux libelles reels des interfaces, aux
 * eleves, aux matieres et aux tables du profil connecte.
 */

import { normalizeText, tokenize, levenshtein } from './text.js';

/** Transforme un mot francais en cle phonetique stable. */
export function frenchPhonetic(word) {
  let s = normalizeText(word).replace(/[^a-z]/g, '');
  if (!s) return '';
  s = s
    .replace(/ph/g, 'f')
    .replace(/qu|q/g, 'k')
    .replace(/gu(?=[ei])/g, 'g')
    .replace(/ch/g, 's')
    .replace(/sch/g, 's')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/gea|geo/g, 'jo')
    .replace(/eau|au|aux/g, 'o')
    .replace(/ai|ei|ay|ey/g, 'e')
    .replace(/oi/g, 'wa')
    .replace(/ou/g, 'u')
    .replace(/eu|oeu/g, 'e')
    .replace(/y/g, 'i')
    .replace(/x|z/g, 's')
    .replace(/h/g, '')
    .replace(/(.)\1+/g, '$1');
  // Terminaisons muettes du francais
  s = s.replace(/(es|s|t|d|x|p)$/g, '');
  s = s.replace(/e$/, '');
  return s;
}

/** Cle phonetique par phrase (tokens separes par espace). */
export function phoneticKey(text) {
  return tokenize(text).map(frenchPhonetic).join(' ').trim();
}

/** Distance de Levenshtein sur les cles phonetiques (0 = identique). */
export function phoneticLevenshtein(a, b) {
  return levenshtein(phoneticKey(a), phoneticKey(b));
}

/** Similarite 0..1 (normalisee sur la plus grande chaine). */
export function phoneticSimilarity(a, b) {
  const ka = phoneticKey(a);
  const kb = phoneticKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const max = Math.max(ka.length, kb.length);
  return Math.max(0, 1 - levenshtein(ka, kb) / max);
}

export function rawSimilarity(a, b) {
  const na = normalizeText(a).replace(/\s+/g, ' ');
  const nb = normalizeText(b).replace(/\s+/g, ' ');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  return Math.max(0, 1 - levenshtein(na, nb) / Math.max(na.length, nb.length));
}

/**
 * Score de correspondance (0..100) entre une requete et un libelle.
 * Combine texte exact, inclusion, tokens, phonetique et Levenshtein.
 */
export function matchScore(query, candidate) {
  const q = normalizeText(query);
  const t = normalizeText(candidate);
  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.includes(q)) return 85 - Math.min(10, t.length - q.length);
  if (q.includes(t)) return 80 - Math.min(15, q.length - t.length);

  const qPh = phoneticKey(q);
  const tPh = phoneticKey(t);
  if (qPh && tPh) {
    if (qPh === tPh) return 78;
    if (tPh.includes(qPh) || qPh.includes(tPh)) return 65 - Math.min(10, Math.abs(tPh.length - qPh.length));
  }

  const qtoks = q.split(/\s+/).filter(Boolean);
  const ttoks = t.split(/\s+/).filter(Boolean);
  let tokenHits = 0;
  qtoks.forEach(qt => {
    const qtp = frenchPhonetic(qt);
    const hit = ttoks.some(tt => tt.includes(qt) || qt.includes(tt) || (qtp && (frenchPhonetic(tt) === qtp || tt.startsWith(qtp))));
    if (hit) tokenHits += 1;
  });
  if (qtoks.length && tokenHits) {
    const ratio = tokenHits / qtoks.length;
    if (ratio >= 0.5) return Math.round(30 + ratio * 30);
  }

  const phSim = phoneticSimilarity(q, t);
  if (phSim >= 0.8) return Math.round(phSim * 55);
  const rSim = rawSimilarity(q, t);
  if (rSim >= 0.75) return Math.round(rSim * 45);
  return 0;
}

/**
 * Meilleur candidat par phonetique + Levenshtein.
 * `candidates` = tableau d'objets ; `getText` = acceseur du libelle.
 */
/** Choix prudent : null si les deux meilleurs candidats sont trop proches (pas d'invention). */
export function safeBestMatch(query, candidates, options = {}) {
  const ranked = rankPhoneticMatches(query, candidates, { ...options, limit: 2 });
  if (!ranked.length) return { best: null, score: 0, ambiguous: false };
  if (ranked.length >= 2 && (ranked[0].score - ranked[1].score) < 5) {
    return { best: null, score: ranked[0].score, ambiguous: true, candidates: ranked.map(r => r.item) };
  }
  return { best: ranked[0].item, score: ranked[0].score, ambiguous: false };
}

export function bestPhoneticMatch(query, candidates, options = {}) {
  const { getText, threshold = 35 } = options;
  const textOf = typeof getText === 'function'
    ? getText
    : (c) => (typeof c === 'string' ? c : (c && (c.label || c.nom || c.name || c.full_name || c.text)) || '');
  const list = Array.isArray(candidates) ? candidates : [];
  let best = null;
  let bestScore = -1;
  for (const c of list) {
    const score = matchScore(query, textOf(c));
    if (score > bestScore) { bestScore = score; best = c; }
  }
  if (!best || bestScore < threshold) return { best: null, score: Math.max(0, bestScore) };
  return { best, score: bestScore };
}

/** Classe des candidats par score, au-dessus du seuil. */
export function rankPhoneticMatches(query, candidates, options = {}) {
  const { getText, threshold = 35, limit = 5 } = options;
  const textOf = typeof getText === 'function'
    ? getText
    : (c) => (typeof c === 'string' ? c : (c && (c.label || c.nom || c.name || c.full_name || c.text)) || '');
  return (Array.isArray(candidates) ? candidates : [])
    .map(c => ({ item: c, score: matchScore(query, textOf(c)) }))
    .filter(x => x.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
