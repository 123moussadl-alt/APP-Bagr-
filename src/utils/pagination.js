/**
 * Pagination universelle des documents imprimables.
 *
 * Objectif :
 * - découper les longues listes en pages A4 distinctes (aperçu écran) ;
 * - afficher un pied de page « Page X / Y » sur chaque page ;
 * - répéter les en-têtes de tableau à l'impression ;
 * - éviter qu'une ligne d'élève soit coupée entre deux pages.
 *
 * Le module ne touche jamais aux données : il ne manipule que du HTML.
 */

export const PRINT_PAGE_FOOTER_CLASS = 'print-page-footer';
export const PRINT_PAGE_BREAK_CLASS = 'print-page-break-marker';
export const PRINT_PAGE_CARD_CLASS = 'paginated-page-card';

/** Découpe un tableau en paquets de taille fixe. */
export function chunkArray(items, size) {
  const list = Array.isArray(items) ? items : [];
  const perPage = Math.max(1, Number(size) || 1);
  const out = [];
  for (let i = 0; i < list.length; i += perPage) out.push(list.slice(i, i + perPage));
  return out.length ? out : [[]];
}

/** Pied de page « Page X / Y », aligné à droite. */
export function pageFooterHTML(page, total) {
  return `<div class="${PRINT_PAGE_FOOTER_CLASS}" aria-hidden="true">Page ${page} / ${total}</div>`;
}

/** Indicateur visuel de saut de page (masqué à l'impression par le CSS). */
export function pageBreakMarkerHTML(nextPage, total) {
  return `<div class="${PRINT_PAGE_BREAK_CLASS}" aria-hidden="true">--- Saut de page — Page ${nextPage} / ${total} ---</div>`;
}

function createPageFooter(page, total) {
  const el = document.createElement('div');
  el.className = PRINT_PAGE_FOOTER_CLASS;
  el.setAttribute('aria-hidden', 'true');
  el.textContent = `Page ${page} / ${total}`;
  return el;
}

function createPageBreakMarker(nextPage, total) {
  const el = document.createElement('div');
  el.className = PRINT_PAGE_BREAK_CLASS;
  el.setAttribute('aria-hidden', 'true');
  el.textContent = `--- Saut de page — Page ${nextPage} / ${total} ---`;
  return el;
}

const SHEET_SELECTOR = [
  '.proposition-sheet',
  '.fin-annee-liste-sheet',
  '.preview-doc-sheet',
  '.monthly-register-sheet',
  '.fiche-synthese-a4',
  '.school-term-sheet',
  '.wide-sheet',
  '.landscape-sheet',
  '.portrait-sheet',
  '.bulletin-sheet'
].join(',');

/**
 * Formulaires et fiches qui doivent rester sur une seule page :
 * on ne les découpe jamais, même si un tableau interne est long.
 */
const SINGLE_PAGE_SELECTOR = [
  '.fiche-synthese-a4',
  '.synthese-sheet',
  '.ceb-bilan-fiche',
  '.bilan-sheet',
  '.arret-mois'
].join(',');

function isLandscapeSheet(sheet) {
  if (!sheet) return false;
  if (sheet.classList.contains('landscape-sheet')) return true;
  const className = String(sheet.className || '');
  const style = String(sheet.getAttribute('style') || '');
  return /landscape/i.test(className) || /landscape/i.test(style);
}

function unclipSheet(sheet) {
  if (!sheet || !sheet.style) return;
  sheet.style.maxHeight = 'none';
  sheet.style.height = 'auto';
  sheet.style.overflow = 'visible';
}

function isEmptyPlaceholderRow(row) {
  if (!row) return false;
  const text = String(row.textContent || '').trim();
  return row.cells && row.cells.length === 1 && /^aucun\b/i.test(text);
}

/**
 * Remplace une table trop longue par plusieurs tables paginées.
 * Les en-têtes (`<thead>`) sont clonés sur chaque page.
 */
function paginateTable(table, rowsPerPage, totalPagesHint) {
  const tbody = table.tBodies && table.tBodies[0];
  if (!tbody) return false;
  const rows = Array.from(tbody.rows).filter(row => !isEmptyPlaceholderRow(row));
  if (!rows.length || rows.length <= rowsPerPage) return false;

  const chunks = chunkArray(rows, rowsPerPage);
  const total = chunks.length;
  const wrapper = document.createElement('div');
  wrapper.className = 'print-paginated-tables';

  chunks.forEach((chunk, index) => {
    if (index > 0) wrapper.appendChild(createPageBreakMarker(index + 1, total));

    const page = document.createElement('div');
    page.className = PRINT_PAGE_CARD_CLASS;

    const clone = table.cloneNode(false);
    // Conserve la structure largeur + les en-têtes/pieds répétés.
    Array.from(table.children).forEach(child => {
      const tag = String(child.tagName || '').toLowerCase();
      if (tag === 'colgroup' || tag === 'thead' || tag === 'tfoot') {
        clone.appendChild(child.cloneNode(true));
      }
    });
    const newBody = document.createElement('tbody');
    chunk.forEach(row => newBody.appendChild(row.cloneNode(true)));
    clone.appendChild(newBody);

    page.appendChild(clone);
    page.appendChild(createPageFooter(index + 1, total));
    wrapper.appendChild(page);
  });

  table.replaceWith(wrapper);
  return true;
}

/**
 * Pagine automatiquement toutes les grandes tables d'une zone imprimable.
 * À appeler après l'injection du HTML (aperçu, avant impression/PDF).
 */
export function autoPaginatePrintArea(root, options = {}) {
  if (!root) return;
  const tables = Array.from(root.querySelectorAll('table')).filter(table => {
    const tbody = table.tBodies && table.tBodies[0];
    return !!(tbody && tbody.rows && tbody.rows.length);
  });

  // Les tables les plus profondes d'abord pour ne pas invalider les références.
  tables.reverse().forEach(table => {
    if (!table.isConnected) return;
    if (table.closest('.print-paginated-tables')) return;
    if (table.closest('.proposition-pages')) return;
    if (table.closest(SINGLE_PAGE_SELECTOR)) return;

    const tbody = table.tBodies[0];
    const rows = Array.from(tbody.rows).filter(row => !isEmptyPlaceholderRow(row));
    if (rows.length <= 1) return;

    const sheet = table.closest(SHEET_SELECTOR);
    const landscape = isLandscapeSheet(sheet);
    const rowsPerPage = Number(options.rowsPerPage)
      || (landscape ? Number(options.landscapeRows) || 22 : Number(options.portraitRows) || 32);

    if (rows.length <= rowsPerPage) return;
    if (sheet) unclipSheet(sheet);
    paginateTable(table, rowsPerPage);
  });
}

/**
 * Pagine le contenu d'une feuille déjà découpée manuellement
 * (ex. Propositions de fin d'année) : ne fait rien si tout tient sur une page.
 */
export function paginateElement(root, options = {}) {
  autoPaginatePrintArea(root, options);
}
