/**
 * Normaliseur phonétique & tolérance aux fautes (français oral, SMS, accents).
 * 100 % local, aucune dépendance externe.
 */

export function stripAccents(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae');
}

/** Abréviations SMS / oral -> français courant (token par token). */
const SMS_MAP = {
  ki: 'qui', koi: 'quoi', kel: 'quel', kelle: 'quelle', kels: 'quels', kelles: 'quelles',
  ya: 'il y a', y: 'il y a', na: 'n a', pa: 'pas', an: 'en',
  // t1 / t2 / t3 restent intacts : ils désignent les trimestres scolaires.
  pk: 'pourquoi', pq: 'pourquoi', stp: 's il te plait', svp: 's il vous plait',
  bjr: 'bonjour', slt: 'salut', bsr: 'bonsoir', mn: 'mon', ma: 'ma', ta: 'ta',
  ajd: 'aujourd hui', ajdhui: 'aujourd hui', tjrs: 'toujours', tjr: 'toujours',
  vs: 'vous', ns: 'nous', ds: 'dans', dmd: 'demande', dmde: 'demande',
  b1: 'bien', m2: 'meme', pcq: 'parce que', psk: 'parce que',
  jveux: 'je veux', jsui: 'je suis', chui: 'je suis', jai: 'j ai',
  f: 'faire', faud: 'faut', fo: 'faut', fodra: 'faudra',
  c: 'c est', j: 'je', k: 'que', ke: 'que', keske: 'qu est ce que',
  kestceque: 'qu est ce que', kestceke: 'qu est ce que',
  nn: 'non', wi: 'oui', wé: 'oui', we: 'oui',
  eleve: 'eleve', elev: 'eleve', prof: 'enseignant', maitre: 'enseignant',
  maths: 'mathematiques', math: 'mathematiques', matho: 'mathematiques',
  franc: 'francais', fr: 'francais', angl: 'anglais',
  mut: 'mutuelle', cotis: 'cotisation', cotisations: 'cotisation',
  presence: 'presence', presences: 'presence', abs: 'absent', absents: 'absent',
  suppr: 'supprimer', supprime: 'supprimer', modif: 'modifier', modifie: 'modifier',
  enreg: 'enregistrer', enregistre: 'enregistrer', ajout: 'ajouter', ajoute: 'ajouter',
  mont: 'montant', mt: 'montant', nb: 'nombre', nbr: 'nombre',
  qlq: 'quelques', qq: 'quelques', tt: 'tout', tte: 'toute',
  '5ooo': '5000', '5k': '5000', '10k': '10000', '3k': '3000',
  g: 'garcon', fill: 'fille', filles: 'fille'
};

const MOIS_TOKENS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

/** Découpe en tokens normalisés (sans accents, minuscules, SMS étendus). */
export function tokenize(value) {
  let text = stripAccents(String(value ?? '').toLowerCase());
  text = text.replace(/[’'`]/g, ' ').replace(/[^a-z0-9\s<>=\-_/.,]/g, ' ');
  text = text.replace(/[.,;:_/\\-]+/g, ' ');
  const raw = text.split(/\s+/).filter(Boolean);
  // développe aussi les tokens collés type "5ooo"
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const t = raw[i];
    if (t.length === 4 && /^[1-9]ooo$/.test(t)) { out.push(String(t[0]) + '000'); continue; }
    const mapped = SMS_MAP[t];
    if (mapped) {
      mapped.split(' ').forEach(p => { if (p) out.push(p); });
    } else {
      out.push(t);
    }
  }
  // fusion "aujourd hui" -> "aujourdhui"
  const merged = [];
  for (let i = 0; i < out.length; i += 1) {
    if (out[i] === 'aujourd' && out[i + 1] === 'hui') { merged.push('aujourdhui'); i += 1; continue; }
    if (out[i] === 'il' && out[i + 1] === 'y' && out[i + 2] === 'a') { merged.push('ilya'); i += 2; continue; }
    merged.push(out[i]);
  }
  return merged;
}

/** Texte normalisé : accents retirés, SMS étendus, ponctuation légère. */
export function normalizeText(value) {
  return tokenize(value).join(' ');
}

/**
 * Clé phonétique française : sert à rapprocher « lektur » de « lecture »,
 * « not » de « note », « bapteme » de « baptême », etc.
 */
export function phoneticKey(value) {
  let s = stripAccents(String(value ?? '').toLowerCase()).replace(/[^a-z]/g, '');
  if (!s) return '';
  s = s
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/q/g, 'k')
    .replace(/ch/g, 'sh')
    .replace(/ge/g, 'j')
    .replace(/gi/g, 'ji')
    .replace(/gu([ei])/g, 'g$1')
    .replace(/c([ei])/g, 's$1')
    .replace(/c/g, 'k')
    .replace(/eau/g, 'o')
    .replace(/au/g, 'o')
    .replace(/ai|ei/g, 'e')
    .replace(/oi/g, 'wa')
    .replace(/ou/g, 'u')
    .replace(/gn/g, 'ni')
    .replace(/y/g, 'i')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1');
  // muettes finales courantes
  s = s.replace(/(es|s|t|d|x)$/g, (m, _g, offset, full) => (full.length > 3 ? '' : m));
  s = s.replace(/e$/g, '');
  return s;
}

export function levenshtein(a, b) {
  const s = String(a ?? '');
  const t = String(b ?? '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = new Array(t.length + 1);
  let curr = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j += 1) prev[j] = j;
  for (let i = 1; i <= s.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[t.length];
}

export function similarity(a, b) {
  const s = String(a ?? '');
  const t = String(b ?? '');
  const max = Math.max(s.length, t.length);
  if (!max) return 1;
  return 1 - levenshtein(s, t) / max;
}

export function ngrams(value, n = 2) {
  const s = ` ${String(value ?? '')} `;
  const out = new Map();
  for (let i = 0; i <= s.length - n; i += 1) {
    const g = s.slice(i, i + n);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

export function diceCoefficient(a, b) {
  const ga = ngrams(phoneticKey(a), 2);
  const gb = ngrams(phoneticKey(b), 2);
  let na = 0; let nb = 0;
  ga.forEach(v => { na += v; });
  gb.forEach(v => { nb += v; });
  if (!na || !nb) return 0;
  let inter = 0;
  ga.forEach((v, k) => { if (gb.has(k)) inter += Math.min(v, gb.get(k)); });
  return (2 * inter) / (na + nb);
}

/** Similarité phonétique + Levenshtein + bigrammes (0..1). */
export function tokenSimilarity(a, b) {
  const x = stripAccents(String(a ?? '').toLowerCase());
  const y = stripAccents(String(b ?? '').toLowerCase());
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (phoneticKey(x) && phoneticKey(x) === phoneticKey(y)) return 1;
  const lev = similarity(x, y);
  const dice = diceCoefficient(x, y);
  return Math.max(lev * 0.96, dice);
}

/**
 * Corrige une liste de tokens par rapport à un vocabulaire (mots connus).
 * Retourne le texte corrigé et la liste des corrections effectuées.
 */
export function correctTokens(tokens, vocabulary, threshold = 0.7) {
  const vocab = Array.from(new Set((vocabulary || []).map(v => String(v || '').toLowerCase()).filter(Boolean)));
  const exact = new Set(vocab);
  const byPhonetic = new Map();
  vocab.forEach(word => {
    const key = phoneticKey(word);
    if (!key) return;
    if (!byPhonetic.has(key)) byPhonetic.set(key, []);
    byPhonetic.get(key).push(word);
  });
  const corrections = [];
  const corrected = tokens.map(token => {
    if (/^\d+$/.test(token)) return token;
    if (exact.has(token)) return token;
    if (token.length < 3) return token;
    if (token === 'aujourdhui' || token === 'ilya') return token;
    if (MOIS_TOKENS.includes(token)) return token;
    const pkey = phoneticKey(token);
    if (pkey && byPhonetic.has(pkey)) {
      const candidates = byPhonetic.get(pkey);
      const best = candidates.sort((a, b) => Math.abs(a.length - token.length) - Math.abs(b.length - token.length))[0];
      if (best && best !== token) { corrections.push([token, best]); return best; }
    }
    let best = token;
    let bestScore = 0;
    for (const word of vocab) {
      if (Math.abs(word.length - token.length) > Math.max(3, token.length * 0.45)) continue;
      let score = tokenSimilarity(token, word);
      if (word.startsWith(token) && token.length >= 4) score = Math.max(score, 0.82);
      if (score > bestScore) { bestScore = score; best = word; }
    }
    if (bestScore >= threshold && best !== token) {
      corrections.push([token, best]);
      return best;
    }
    return token;
  });
  return { tokens: corrected, text: corrected.join(' '), corrections };
}

const UNITS = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9,
  dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  'dix-sept': 17, 'dix-huit': 18, 'dix-neuf': 19
};
const TENS = { vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };

function parseFrenchWords(tokens) {
  // Convertit une suite de mots-nombres en valeur numérique (approx. correcte).
  let total = 0; let current = 0; let matched = false;
  for (const t of tokens) {
    if (Object.prototype.hasOwnProperty.call(UNITS, t)) { current += UNITS[t]; matched = true; }
    else if (Object.prototype.hasOwnProperty.call(TENS, t)) { current += TENS[t]; matched = true; }
    else if (t === 'cent' || t === 'cents') { current = (current || 1) * 100; matched = true; }
    else if (t === 'mille') { total += (current || 1) * 1000; current = 0; matched = true; }
    else if (t === 'million' || t === 'millions') { total += (current || 1) * 1000000; current = 0; matched = true; }
    else if (t === 'et') continue;
    else { if (matched) break; }
  }
  return matched ? total + current : null;
}

/** Extrait les nombres d'une phrase (chiffres, « 5 000 », « cinq mille », « 3k »). */
export function extractNumbers(value) {
  const raw = stripAccents(String(value ?? '').toLowerCase());
  const numbers = [];
  // chiffres avec séparateurs de milliers
  const digitRe = /\d+(?:[ .]\d{3})*(?:[.,]\d+)?/g;
  let m;
  while ((m = digitRe.exec(raw)) !== null) {
    const cleaned = m[0].replace(/[ .](?=\d{3})/g, '').replace(',', '.');
    const n = Number(cleaned);
    if (Number.isFinite(n)) numbers.push({ value: n, index: m.index, raw: m[0] });
  }
  const tokens = tokenize(raw);
  let i = 0;
  let cursor = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (Object.prototype.hasOwnProperty.call(UNITS, t) || Object.prototype.hasOwnProperty.call(TENS, t) || t === 'cent' || t === 'mille') {
      const seq = [];
      let j = i;
      while (j < tokens.length) {
        const w = tokens[j];
        const isNum = Object.prototype.hasOwnProperty.call(UNITS, w)
          || Object.prototype.hasOwnProperty.call(TENS, w)
          || w === 'cent' || w === 'cents' || w === 'mille' || w === 'million' || w === 'millions' || w === 'et';
        if (!isNum) break;
        seq.push(w);
        j += 1;
      }
      const val = parseFrenchWords(seq);
      // « un / une » article isolé (ex. « un baptême de 5000 ») n'est pas un nombre
      const isArticle = seq.length === 1 && (seq[0] === 'un' || seq[0] === 'une');
      if (val != null && !isArticle) numbers.push({ value: val, index: cursor, raw: seq.join(' ') });
      i = j;
      cursor += seq.length;
    } else {
      i += 1;
      cursor += 1;
    }
  }
  return numbers.sort((a, b) => a.index - b.index).map(n => n.value);
}

export function firstNumber(value, fallback = null) {
  const list = extractNumbers(value);
  return list.length ? list[0] : fallback;
}

/** Score de recouvrement entre une requête et un libellé (tout registre). */
const FILLER_TOKENS = new Set(['appuie', 'appuyer', 'clique', 'cliquer', 'bouton', 'sur', 'le', 'la', 'les', 'de', 'du', 'des', 'pour', 'stp', 'svp', 'peux', 'tu', 'veux', 'je', 'faut', 'faire', 'merci', 'un', 'une']);

export function phraseScore(queryTokens, candidate, vocabulary = null) {
  const candTokens = tokenize(candidate);
  if (!candTokens.length) return 0;
  const rawQ = (queryTokens || tokenize(query)).filter(t => t.length > 1);
  const noFiller = rawQ.filter(t => !FILLER_TOKENS.has(t));
  const q = noFiller.length ? noFiller : rawQ;
  let corrected = q;
  if (vocabulary && vocabulary.length) corrected = correctTokens(q, vocabulary, 0.72).tokens;
  let hit = 0;
  const used = new Set();
  for (const c of candTokens) {
    if (c.length < 2) continue;
    let best = 0; let bestIdx = -1;
    corrected.forEach((qt, idx) => {
      if (used.has(idx)) return;
      let sc = tokenSimilarity(qt, c);
      if (c.startsWith(qt) && qt.length >= 4) sc = Math.max(sc, 0.85);
      if (sc > best) { best = sc; bestIdx = idx; }
    });
    if (best >= 0.8) { hit += best; if (bestIdx >= 0) used.add(bestIdx); }
  }
  const coverage = hit / candTokens.length;
  const queryCoverage = used.size / Math.max(1, corrected.length);
  // score global : privilégie la couverture du libellé, puis la précision de la requête
  return coverage * 0.72 + queryCoverage * 0.28;
}
