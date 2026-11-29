/**
 * Barèmes officiels CEP — Épreuve de Sport (EPS) : Vitesse & Saut en longueur.
 *
 * Vitesse : chrono en secondes, plus petit = meilleur. Si le temps saisi
 * n'est pas dans la grille, on retient le palier immédiatement plus lent
 * (performance inférieure), c'est-à-dire le premier palier >= temps.
 *
 * Saut en longueur : distance en mètres, plus grand = meilleur. Si la
 * distance saisie n'est pas dans la grille, on retient le palier
 * immédiatement inférieur, c'est-à-dire le dernier palier <= distance.
 *
 * Les notes /20 sont ensuite ramenées sur /10 par (vitesse + saut) / 4,
 * puis arrondies au demi-point supérieur : Math.ceil(raw * 2) / 2.
 */

const EPSILON = 1e-9;

export const AGE_BRACKETS = Object.freeze({
  UNDER_12: '-12 ans',
  TWELVE_TO_FOURTEEN: '12, 13, 14 ans',
  FIFTEEN_PLUS: '15 ans et plus'
});

const AGE_BRACKET_LIST = [
  AGE_BRACKETS.UNDER_12,
  AGE_BRACKETS.TWELVE_TO_FOURTEEN,
  AGE_BRACKETS.FIFTEEN_PLUS
];

/** Âge entier en années, ou null si la saisie est absente / invalide. */
export function normalizeStudentAge(value) {
  if (value === '' || value == null) return null;
  const age = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(age) && Number.isInteger(age) && age >= 0 ? age : null;
}

/** Classification officielle CEP en 3 tranches d'âge. */
export function ageBracket(age) {
  const years = normalizeStudentAge(age);
  if (years == null) return null;
  if (years < 12) return AGE_BRACKETS.UNDER_12;
  if (years <= 14) return AGE_BRACKETS.TWELVE_TO_FOURTEEN;
  return AGE_BRACKETS.FIFTEEN_PLUS;
}

export function genderKey(gender) {
  const value = String(gender || '').trim().toUpperCase();
  return value === 'F' ? 'F' : (value === 'M' ? 'M' : '');
}

function numeric(value) {
  if (value === '' || value == null) return null;
  const number = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

/**
 * Grilles de saut en longueur. Chaque palier est [distance, note /20].
 * Le premier palier de chaque grille correspond à la note 1 ; en dessous, la
 * note est 0. Le dernier palier correspond à la note 20 (et au-delà).
 */
export const BAREME_SAUT = Object.freeze({
  M: Object.freeze({
    [AGE_BRACKETS.FIFTEEN_PLUS]: Object.freeze([
      [2.30, 1], [2.40, 2], [2.50, 3], [2.60, 4], [2.70, 5],
      [2.80, 6], [2.90, 7], [3.00, 8], [3.10, 9], [3.20, 10],
      [3.30, 11], [3.40, 12], [3.50, 13], [3.60, 14], [3.70, 15],
      [3.80, 16], [3.90, 17], [4.00, 18], [4.10, 19], [4.20, 20]
    ]),
    [AGE_BRACKETS.TWELVE_TO_FOURTEEN]: Object.freeze([
      [2.10, 1], [2.20, 2], [2.30, 3], [2.40, 4], [2.50, 5],
      [2.60, 6], [2.70, 7], [2.80, 8], [2.90, 9], [3.00, 10],
      [3.10, 11], [3.20, 12], [3.30, 13], [3.40, 14], [3.50, 15],
      [3.60, 16], [3.70, 17], [3.80, 18], [3.90, 19], [4.00, 20]
    ]),
    [AGE_BRACKETS.UNDER_12]: Object.freeze([
      [1.90, 1], [2.00, 2], [2.10, 3], [2.20, 4], [2.30, 5],
      [2.40, 6], [2.50, 7], [2.60, 8], [2.70, 9], [2.80, 10],
      [2.90, 11], [3.00, 12], [3.10, 13], [3.20, 14], [3.30, 15],
      [3.40, 16], [3.50, 17], [3.60, 18], [3.70, 19], [3.80, 20]
    ])
  }),
  F: Object.freeze({
    [AGE_BRACKETS.FIFTEEN_PLUS]: Object.freeze([
      [2.10, 1], [2.20, 2], [2.30, 3], [2.40, 4], [2.50, 5],
      [2.60, 6], [2.70, 7], [2.80, 8], [2.90, 9], [3.00, 10],
      [3.10, 11], [3.20, 12], [3.30, 13], [3.40, 14], [3.50, 15],
      [3.60, 16], [3.70, 17], [3.80, 18], [3.90, 19], [4.00, 20]
    ]),
    [AGE_BRACKETS.TWELVE_TO_FOURTEEN]: Object.freeze([
      [2.00, 1], [2.10, 2], [2.20, 3], [2.30, 4], [2.40, 5],
      [2.50, 6], [2.60, 7], [2.70, 8], [2.80, 9], [2.90, 10],
      [3.00, 11], [3.10, 12], [3.20, 13], [3.30, 14], [3.40, 15],
      [3.50, 16], [3.60, 17], [3.70, 18], [3.80, 19], [3.90, 20]
    ]),
    [AGE_BRACKETS.UNDER_12]: Object.freeze([
      [1.80, 1], [1.90, 2], [2.00, 3], [2.10, 4], [2.20, 5],
      [2.30, 6], [2.40, 7], [2.50, 8], [2.60, 9], [2.70, 10],
      [2.80, 11], [2.90, 12], [3.00, 13], [3.10, 14], [3.20, 15],
      [3.30, 16], [3.40, 17], [3.50, 18], [3.60, 19], [3.70, 20]
    ])
  })
});

/**
 * Grilles de vitesse. Chaque palier est [temps, note /20], du meilleur
 * temps (note 20) au plus lent (note 1). Au-delà du palier le plus lent,
 * la note est 0.
 */
export const BAREME_VITESSE = Object.freeze({
  M: Object.freeze({
    [AGE_BRACKETS.FIFTEEN_PLUS]: Object.freeze([
      [8.4, 20], [8.6, 19], [8.8, 18], [8.9, 17], [9.1, 16],
      [9.2, 15], [9.3, 14], [9.5, 13], [9.6, 12], [9.8, 11],
      [10.0, 10], [10.1, 9], [10.3, 8], [10.4, 7], [10.6, 6],
      [10.8, 5], [11.0, 4], [11.1, 3], [11.3, 2], [11.5, 1]
    ]),
    [AGE_BRACKETS.TWELVE_TO_FOURTEEN]: Object.freeze([
      [8.8, 20], [8.9, 19], [9.1, 18], [9.2, 17], [9.3, 16],
      [9.5, 15], [9.6, 14], [9.8, 13], [10.0, 12], [10.1, 11],
      [10.3, 10], [10.4, 9], [10.6, 8], [10.8, 7], [11.0, 6],
      [11.1, 5], [11.3, 4], [11.5, 3], [11.7, 2], [11.9, 1]
    ]),
    [AGE_BRACKETS.UNDER_12]: Object.freeze([
      [9.1, 20], [9.2, 19], [9.3, 18], [9.5, 17], [9.6, 16],
      [9.8, 15], [10.0, 14], [10.1, 13], [10.3, 12], [10.4, 11],
      [10.6, 10], [10.8, 9], [11.0, 8], [11.1, 7], [11.3, 6],
      [11.5, 5], [11.7, 4], [11.9, 3], [12.1, 2], [12.3, 1]
    ])
  }),
  F: Object.freeze({
    [AGE_BRACKETS.FIFTEEN_PLUS]: Object.freeze([
      [8.8, 20], [8.9, 19], [9.1, 18], [9.2, 17], [9.3, 16],
      [9.5, 15], [9.6, 14], [9.8, 13], [10.0, 12], [10.1, 11],
      [10.3, 10], [10.4, 9], [10.6, 8], [10.8, 7], [11.0, 6],
      [11.1, 5], [11.3, 4], [11.5, 3], [11.7, 2], [11.9, 1]
    ]),
    [AGE_BRACKETS.TWELVE_TO_FOURTEEN]: Object.freeze([
      [8.9, 20], [9.1, 19], [9.2, 18], [9.3, 17], [9.5, 16],
      [9.6, 15], [9.8, 14], [10.0, 13], [10.1, 12], [10.3, 11],
      [10.4, 10], [10.6, 9], [10.8, 8], [11.0, 7], [11.1, 6],
      [11.3, 5], [11.5, 4], [11.7, 3], [11.9, 2], [12.1, 1]
    ]),
    [AGE_BRACKETS.UNDER_12]: Object.freeze([
      [9.1, 20], [9.2, 19], [9.3, 18], [9.5, 17], [9.6, 16],
      [9.8, 15], [10.1, 14], [10.3, 13], [10.4, 12], [10.6, 11],
      [10.8, 10], [11.0, 9], [11.1, 8], [11.3, 7], [11.5, 6],
      [11.7, 5], [11.9, 4], [12.1, 3], [12.3, 2], [12.7, 1]
    ])
  })
});

function formatThreshold(value, unit) {
  return `${Number(value).toFixed(unit === 'm' ? 2 : 1)} ${unit}`;
}

/**
 * Note de saut /20 et palier retenu.
 * Retourne null si le sexe, l'âge ou la performance n'est pas exploitable.
 */
export function noteSautCEP(gender, age, distance) {
  const key = genderKey(gender);
  const bracket = ageBracket(age);
  const value = numeric(distance);
  if (!key || !bracket || value == null) return null;
  const grid = BAREME_SAUT[key][bracket];
  if (!grid) return null;

  // Dernier palier <= distance (performance inférieure retenue).
  let retained = null;
  for (const [threshold, note] of grid) {
    if (threshold <= value + EPSILON) retained = { threshold, note };
    else break;
  }
  const note = retained ? retained.note : 0;
  const bareme = retained ? formatThreshold(retained.threshold, 'm') : `< ${formatThreshold(grid[0][0], 'm')}`;
  return { note, bareme, bracket, perf: value };
}

/** Note de vitesse /20 et palier retenu (palier immédiatement plus lent). */
export function noteVitesseCEP(gender, age, temps) {
  const key = genderKey(gender);
  const bracket = ageBracket(age);
  const value = numeric(temps);
  if (!key || !bracket || value == null) return null;
  const grid = BAREME_VITESSE[key][bracket];
  if (!grid) return null;

  // Premier palier >= temps (on retient la performance la plus lente).
  let retained = null;
  for (const [threshold, note] of grid) {
    if (value <= threshold + EPSILON) { retained = { threshold, note }; break; }
  }
  const note = retained ? retained.note : 0;
  const bareme = retained
    ? formatThreshold(retained.threshold, 's')
    : `> ${formatThreshold(grid[grid.length - 1][0], 's')}`;
  return { note, bareme, bracket, perf: value };
}

/** Arrondi officiel au demi-point supérieur. */
export function roundSportHalfPoint(raw) {
  if (raw == null || !Number.isFinite(raw)) return null;
  return Math.ceil(raw * 2) / 2;
}

/** (Vitesse + Saut) / 4 puis arrondi CEP au demi-point supérieur. */
export function computeNoteSport(vitesseNote, sautNote) {
  if (vitesseNote == null || sautNote == null) return null;
  const raw = (Number(vitesseNote) + Number(sautNote)) / 4;
  if (!Number.isFinite(raw)) return null;
  return { raw, note: roundSportHalfPoint(raw) };
}

/** Calcul complet pour un élève : notes /20, paliers retenus et note /10. */
export function computeSportResult({ gender, age, vitesse, saut }) {
  const vitesseResult = noteVitesseCEP(gender, age, vitesse);
  const sautResult = noteSautCEP(gender, age, saut);
  const sport = computeNoteSport(
    vitesseResult ? vitesseResult.note : null,
    sautResult ? sautResult.note : null
  );
  return {
    bracket: ageBracket(age),
    vitesse: vitesseResult,
    saut: sautResult,
    rawSport: sport ? sport.raw : null,
    noteSport: sport ? sport.note : null
  };
}

export function formatSportNote(value) {
  return value == null ? '' : Number(value).toFixed(2);
}

export const AGE_BRACKET_OPTIONS = AGE_BRACKET_LIST;
