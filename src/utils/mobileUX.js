/**
 * Aides d'interface « téléphone d'abord », 100 % côté client.
 * - clavier numérique + touche « Suivant » sur les notes ;
 * - passage automatique à l'élève suivant (touche Entrée / Suivant) ;
 * - bref surlignage vert de la note acceptée ;
 * - pastilles de progression des notes par matière.
 * Aucune écriture Supabase, aucun changement de calcul.
 */

export const GRADE_INPUT_SELECTOR =
  '.grade-input, .eval-grade-input, .exam-grade-input, .dir-eval-grade, .sport-input';

function gradeClassOf(input) {
  return ['grade-input', 'eval-grade-input', 'exam-grade-input', 'dir-eval-grade', 'sport-input']
    .find(name => input.classList.contains(name)) || '';
}

function inputIsValid(input) {
  if (!input || String(input.value).trim() === '') return false;
  const value = Number(input.value);
  if (!Number.isFinite(value)) return false;
  const rawMax = input.dataset.maxScale || input.getAttribute('max');
  const max = Number(rawMax);
  if (Number.isFinite(max) && max > 0 && (value < 0 || value > max)) return false;
  return value >= 0;
}

function flashSaved(input) {
  if (!inputIsValid(input)) return;
  input.classList.remove('mobile-grade-saved');
  // Force le navigateur à rejouer l'animation si la même case est revalidée.
  void input.offsetWidth;
  input.classList.add('mobile-grade-saved');
  window.setTimeout(() => input.classList.remove('mobile-grade-saved'), 1000);
}

/**
 * Installe une seule fois les garde-fous mobiles sur tout le document :
 * attributs de clavier et navigation « élève suivant ».
 */
export function installMobileGradeUX() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.__educcebMobileGradeUX) return;
  window.__educcebMobileGradeUX = true;

  const tagInput = input => {
    if (!input || input.tagName !== 'INPUT') return;
    if (!input.getAttribute('inputmode')) input.setAttribute('inputmode', 'decimal');
    if (!input.getAttribute('enterkeyhint')) input.setAttribute('enterkeyhint', 'next');
  };

  document.addEventListener('focusin', event => {
    const input = event.target;
    if (input && input.matches && input.matches(GRADE_INPUT_SELECTOR)) tagInput(input);
  }, { passive: true });

  document.addEventListener('keydown', event => {
    const input = event.target;
    if (!input || !input.matches || !input.matches(GRADE_INPUT_SELECTOR)) return;
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    flashSaved(input);
    const name = gradeClassOf(input);
    if (!name) return;
    const inputs = Array.from(document.querySelectorAll(`input.${name}`))
      .filter(candidate => candidate.offsetParent !== null && !candidate.disabled && !candidate.readOnly);
    const index = inputs.indexOf(input);
    const next = index >= 0 ? inputs[index + 1] : null;
    if (next) {
      next.focus({ preventScroll: false });
      try { next.select(); } catch (_) { /* type number : select ignoré */ }
    } else {
      input.blur();
    }
  });

  // Une valeur validée par le navigateur (sortie de champ) est confirmée en vert.
  document.addEventListener('change', event => {
    const input = event.target;
    if (input && input.matches && input.matches(GRADE_INPUT_SELECTOR)) flashSaved(input);
  }, true);
}

/**
 * Progression par matière.
 * `rows`: lignes d'élèves ; `readValue(row, subjectId)` renvoie la note brute.
 */
export function computeGradeProgress(subjects, rows, readValue) {
  const list = Array.isArray(subjects) ? subjects : [];
  const total = (rows || []).length;
  return list.map(subject => {
    const done = (rows || []).reduce((count, row) => {
      const value = readValue ? readValue(row, String(subject.id)) : '';
      return count + (String(value == null ? '' : value).trim() === '' ? 0 : 1);
    }, 0);
    return {
      id: String(subject.id),
      name: subject.name || 'Matière',
      done,
      total,
      missing: Math.max(0, total - done)
    };
  });
}

export function gradeProgressHTML(progress) {
  const items = Array.isArray(progress) ? progress : [];
  if (!items.length) return '';
  return items.map(item => {
    const complete = item.total > 0 && item.missing === 0;
    const classes = ['grade-chip', complete ? 'is-complete' : 'has-missing'];
    const detail = complete
      ? `${item.done}/${item.total} ✅`
      : `${item.done}/${item.total} ⚠️ (${item.missing} manquant${item.missing > 1 ? 's' : ''})`;
    return `<button type="button" class="${classes.join(' ')}" data-action="grade-progress-chip" data-subject="${item.id}" data-missing="${item.missing}" title="Afficher les élèves sans note">${item.name} : ${detail}</button>`;
  }).join('');
}
