/**
 * Utilitaires d'export universels (sans macros VBA).
 * - downloadCSV  : CSV compatible Excel / WPS Office / Excel Mobile.
 * - downloadXLSX : classeur .xlsx natif, sans macros.
 * - exportPDF    : téléchargement PDF côté client.
 * - downloadWord : document Word compatible au format HTML .doc.
 * - printPage    : impression via le navigateur.
 */

import html2pdf from 'html2pdf.js';
import * as XLSX from 'xlsx';
import { autoPaginatePrintArea } from './pagination.js';
import { esc, formatDecimal2 } from './format.js';

export function downloadCSV(filename, rows, sep = ';') {
  const csv = rows.map(r => r.map(c => {
    let value = c;
    if (typeof c === 'number' && Number.isFinite(c)) value = Math.round(c * 100) / 100;
    const str = String(value == null ? '' : value);
    return (str.includes(sep) || /["\n\r]/.test(str)) ? '"' + str.replace(/"/g, '""') + '"' : str;
  }).join(sep)).join('\r\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Télécharge un classeur Excel .xlsx (sans macros) construit à partir de
 * feuilles { name, rows }, où rows est un tableau de tableaux (AOA).
 * La première ligne de chaque feuille sert d'en-tête.
 */
export function downloadXLSX(filename, sheets, options = {}) {
  const definitions = Array.isArray(sheets)
    ? sheets
    : [{ name: options.sheetName || 'Donnees', rows: sheets }];

  const workbook = XLSX.utils.book_new();
  definitions.forEach((definition, index) => {
    const rows = Array.isArray(definition?.rows) ? definition.rows : [];
    const worksheet = XLSX.utils.aoa_to_sheet(rows.length ? rows : [['Aucune donnée']]);

    // Nettoyage numérique : arrondi strict à 2 décimales maximum pour toutes
    // les cellules numériques, avec format d'affichage adapté (sans décimales
    // inutiles pour les entiers).
    Object.keys(worksheet).forEach(cellAddress => {
      if (cellAddress.startsWith('!')) return;
      const cell = worksheet[cellAddress];
      if (!cell || cell.t !== 'n' || typeof cell.v !== 'number' || !Number.isFinite(cell.v)) return;
      const rounded = Math.round(cell.v * 100) / 100;
      cell.v = rounded;
      cell.z = Number.isInteger(rounded) ? '0' : '0.##';
    });

    const widths = (rows[0] || []).map((_, columnIndex) => {
      const longest = rows.slice(0, 30).reduce((max, row) => {
        const value = row[columnIndex];
        return Math.max(max, value == null ? 0 : String(value).length);
      }, 0);
      return { wch: Math.min(60, Math.max(10, longest + 2)) };
    });
    if (widths.length) worksheet['!cols'] = widths;

    const fallbackName = `Feuille${index + 1}`;
    const sheetName = String(definition?.name || fallbackName)
      .replace(/[\\/?*[\]:]/g, '_')
      .slice(0, 31) || fallbackName;
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  });

  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeFilename(filename, 'xlsx');
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function safeFilename(filename, extension) {
  const base = String(filename || 'document').replace(/\.[^.]+$/, '');
  const clean = base.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'document';
  return `${clean}.${extension}`;
}

function cloneForExport(element) {
  if (!element) throw new Error('Aucun document à exporter.');
  const clone = element.cloneNode(true);
  const controls = ['select', 'input', 'textarea'];
  controls.forEach(selector => {
    const sources = element.querySelectorAll(selector);
    const copies = clone.querySelectorAll(selector);
    sources.forEach((source, index) => {
      const copy = copies[index];
      if (!copy) return;
      const value = selector === 'select'
        ? source.options[source.selectedIndex]?.text || ''
        : source.value || '';
      const replacement = document.createElement('span');
      replacement.textContent = value;
      copy.replaceWith(replacement);
    });
  });
  clone.querySelectorAll('button, .no-print, script').forEach(node => node.remove());
  clone.querySelectorAll('.table-wrap').forEach(node => {
    node.style.overflow = 'visible';
    node.style.maxWidth = 'none';
  });
  clone.querySelectorAll('.arret-table-wrap').forEach(node => {
    node.style.overflow = 'visible';
    node.style.maxWidth = 'none';
  });
  // Nettoyage PDF : arrondit les nombres à plus de 2 décimales dans le texte.
  const roundTextNode = (text) => text.replace(/-?\d+[.,]\d{3,}/g, (match) => {
    const normalized = match.replace(',', '.');
    const num = Number(normalized);
    if (!Number.isFinite(num)) return match;
    const rounded = Math.round(num * 100) / 100;
    return String(rounded).replace('.', ',');
  });
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT, null);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach(node => {
    if (node.nodeValue) node.nodeValue = roundTextNode(node.nodeValue);
  });
  return clone;
}

function triggerPDFDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Découpe un libellé en colonnes de caractères empilés (max 11 caractères
 * par colonne, soit ~88 px de haut en 8 px).
 */
export function splitVerticalChunks(text, maxChars = 11) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  let current = '';
  words.forEach(word => {
    if (!current) current = word;
    else if ((current + ' ' + word).length <= maxChars) current += ' ' + word;
    else { chunks.push(current); current = word; }
  });
  if (current) chunks.push(current);
  const out = [];
  chunks.forEach(chunk => {
    if (chunk.length <= maxChars) { out.push(chunk); return; }
    for (let i = 0; i < chunk.length; i += maxChars) out.push(chunk.slice(i, i + maxChars));
  });
  return out.length ? out : [''];
}

/**
 * html2canvas (utilisé par html2pdf) ne gère pas `writing-mode` ni de façon
 * fiable le positionnement absolu dans les cellules de tableau. Pour le PDF,
 * on remplace donc l'en-tête vertical par des caractères empilés, qui se
 * rendent à l'identique sur ordinateur et sur téléphone.
 */
function prepareCahierVerticalHeaders(clone) {
  clone.querySelectorAll('.cahier-vertical-header').forEach(node => {
    const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const inline = node.getAttribute('style') || '';
    const colorMatch = inline.match(/(?:^|;)\s*color\s*:\s*([^;]+)/);
    const color = colorMatch ? colorMatch[1].trim() : '#0f172a';
    const fontMatch = inline.match(/(?:^|;)\s*font-size\s*:\s*([\d.]+)px/);
    const fontSize = fontMatch ? Number(fontMatch[1]) : 8;
    const height = 118;
    const maxChars = Math.max(6, Math.floor(height / (fontSize * 1.04)));
    const chunks = splitVerticalChunks(text, maxChars);
    node.setAttribute('style', `display:inline-block;vertical-align:bottom;height:${height}px;white-space:normal;text-align:center;font-size:${fontSize}px;font-weight:700;line-height:1.02;color:${color};margin:0;`);
    // PDF : caractères empilés lus de bas en haut (le premier caractère est en bas).
    node.innerHTML = chunks.map(chunk => `<span class="cahier-vchunk" style="display:inline-block;vertical-align:bottom;text-align:center;">${[...chunk].reverse().map(ch => `<span class="cahier-vchar" style="display:block;line-height:1.02;">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</span>`).join('');
  });
}

function hasBulletinPages(element) {
  if (!element) return false;
  if (element.matches?.('.bulletin-pair, .bulletin-annuel-sheet')) return true;
  return !!(element.querySelector?.('.bulletin-pair, .bulletin-annuel-sheet'));
}

/**
 * Regroupe les bulletins en pages A4 paysage : 2 bulletins trimestriels
 * (paire) ou 2 bulletins annuels côte à côte par page.
 */
function collectBulletinPageMarkup(element) {
  if (!element) return { kind: '', pages: [] };
  const pairs = element.matches?.('.bulletin-pair')
    ? [element]
    : Array.from(element.querySelectorAll('.bulletin-pair'));
  if (pairs.length) {
    return { kind: 'trimester', pages: pairs.map(pair => pair.outerHTML) };
  }
  const annual = element.matches?.('.bulletin-annuel-sheet')
    ? [element]
    : Array.from(element.querySelectorAll('.bulletin-annuel-sheet'));
  if (annual.length) {
    const pages = [];
    for (let i = 0; i < annual.length; i += 3) {
      pages.push(annual.slice(i, i + 3).map(sheet => sheet.outerHTML).join(''));
    }
    return { kind: 'annual', pages };
  }
  return { kind: '', pages: [] };
}

/**
 * Export PDF des bulletins, page par page.
 *
 * Capturer 50 à 100 bulletins dans un seul html2canvas dépasse la mémoire
 * canvas des téléphones (page entièrement blanche). On rend donc chaque page
 * A4 paysage (2 bulletins côte à côte) dans un conteneur hors écran, puis on
 * ajoute l'image au même document jsPDF avant de le télécharger.
 */
export async function exportBulletinsPDF(element, filename, options = {}) {
  const { kind, pages } = collectBulletinPageMarkup(element);
  if (!pages.length) throw new Error('Aucun bulletin à exporter.');
  const margin = typeof options.margin === 'number' ? options.margin : 6;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf')
  ]);
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const usableW = 297 - margin * 2;
  const usableH = 210 - margin * 2;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  // Conteneur visible (jamais display:none, sinon capture blanche) mais placé
  // hors écran, avec largeur A4 paysage en pixels et fond clair explicite.
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:1122px;background:#ffffff;color:#000;z-index:-1;pointer-events:none;';
  document.body.appendChild(host);
  const exportSheetStyle = document.createElement('style');
  exportSheetStyle.textContent = '.print-sheet-box{border:2px solid #000;padding:6mm;box-sizing:border-box;} .bulletin-pair{display:grid;grid-template-columns:1fr 1fr;gap:8mm;}';
  host.appendChild(exportSheetStyle);
  try {
    for (let i = 0; i < pages.length; i++) {
      onProgress?.(i + 1, pages.length);
      const wrapper = document.createElement('div');
      if (kind === 'annual') {
        wrapper.className = 'bulletins-annuels-grid bulletin-pdf-page print-sheet-box';
        wrapper.setAttribute('style', 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6mm;width:1122px;max-width:1122px;background:#ffffff;color:#000;box-sizing:border-box;border:2px solid #000;padding:6mm;');
      } else {
        wrapper.className = 'bulletin-trimestre-grid bulletin-pdf-page';
        wrapper.setAttribute('style', 'display:block;width:1122px;max-width:1122px;background:#ffffff;color:#000;box-sizing:border-box;');
      }
      wrapper.innerHTML = pages[i];
      host.appendChild(wrapper);
      let canvas;
      try {
        canvas = await html2canvas(wrapper, {
          scale: 1.35,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
          windowWidth: 1122,
          scrollX: 0,
          scrollY: 0
        });
      } finally {
        wrapper.remove();
      }
      if (!canvas || !canvas.width || !canvas.height) {
        throw new Error(`La page ${i + 1} du PDF est vide.`);
      }
      if (i > 0) pdf.addPage('a4', 'landscape');
      const image = canvas.toDataURL('image/jpeg', 0.88);
      let drawW = usableW;
      let drawH = drawW * canvas.height / canvas.width;
      if (drawH > usableH) {
        drawH = usableH;
        drawW = drawH * canvas.width / canvas.height;
      }
      pdf.addImage(image, 'JPEG', margin + (usableW - drawW) / 2, margin, drawW, drawH, undefined, 'FAST');
      // Libère la mémoire canvas avant la page suivante (téléphones).
      canvas.width = 0;
      canvas.height = 0;
    }
    if (options.returnBlob) return pdf.output('blob');
    pdf.save(safeFilename(filename, 'pdf'));
  } finally {
    host.remove();
  }
}

/**
 * Force chaque tableau exporté à tenir dans 100 % de la largeur imprimable :
 * largeur fixe à 100 %, cellules qui se replient, puis réduction progressive
 * de la police tant qu'un débordement horizontal subsiste.
 */
function fitTablesToPageWidth(clone, pageWidthPx) {
  const tables = Array.from(clone.querySelectorAll('table'));
  if (!tables.length) return;
  tables.forEach(table => {
    table.style.width = '100%';
    table.style.maxWidth = '100%';
    table.style.tableLayout = 'fixed';
    table.querySelectorAll('th, td').forEach(cell => {
      cell.style.whiteSpace = 'normal';
      cell.style.wordBreak = 'break-word';
      cell.style.overflowWrap = 'anywhere';
    });
  });
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;';
  host.style.width = `${pageWidthPx}px`;
  document.body.appendChild(host);
  const holder = document.createElement('div');
  holder.style.width = `${pageWidthPx}px`;
  holder.appendChild(clone);
  host.appendChild(holder);
  try {
    let overflow = clone.scrollWidth - pageWidthPx;
    let guard = 0;
    while (overflow > 2 && guard < 8) {
      tables.forEach(table => {
        const tableSize = parseFloat(window.getComputedStyle(table).fontSize) || 9;
        table.style.fontSize = `${Math.max(5.5, tableSize * 0.9).toFixed(2)}px`;
        table.querySelectorAll('th, td').forEach(cell => {
          const cellSize = parseFloat(window.getComputedStyle(cell).fontSize) || tableSize;
          cell.style.fontSize = `${Math.max(5.5, cellSize * 0.9).toFixed(2)}px`;
          cell.style.padding = '2px';
          cell.style.lineHeight = '1.15';
        });
      });
      overflow = clone.scrollWidth - pageWidthPx;
      guard += 1;
    }
  } finally {
    holder.removeChild(clone);
    host.remove();
  }
}

/**
 * En-têtes verticaux dans les tableaux très larges (11 colonnes et plus).
 * html2canvas ignore `writing-mode` : on empile donc les caractères, rendu
 * identique à l'écran et dans le PDF.
 */
function prepareWideTableHeaders(clone) {
  clone.querySelectorAll('table').forEach(table => {
    const headRow = table.querySelector('thead tr');
    if (!headRow) return;
    const headers = Array.from(headRow.children);
    if (headers.length < 11) return;
    table.classList.add('pdf-wide-table');
    headers.forEach(cell => {
      const text = String(cell.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      cell.style.verticalAlign = 'bottom';
      cell.style.textAlign = 'center';
      cell.style.padding = '2px';
      cell.style.fontSize = '7px';
      const chunks = splitVerticalChunks(text, 12);
      cell.innerHTML = chunks.map(chunk => `<span style="display:inline-block;vertical-align:bottom;">${[...chunk]
        .map(character => `<span style="display:block;line-height:1;">${character === ' ' ? '&nbsp;' : esc(character)}</span>`)
        .join('')}</span>`).join('');
    });
  });
}

export async function exportPDF(element, filename, options = {}) {
  // Les bulletins sont capturés page par page pour éviter les canvas géants
  // qui reviennent blancs sur téléphone.
  if (hasBulletinPages(element)) {
    return exportBulletinsPDF(element, filename, options);
  }
  const clone = cloneForExport(element);
  prepareCahierVerticalHeaders(clone);
  prepareWideTableHeaders(clone);
  const hasSyntheseSheet = element.matches('.synthese-sheet') || element.querySelector('.synthese-sheet');
  const hasCahierSheet = element.matches('.cahier-notes-sheet') || element.querySelector('.cahier-notes-sheet');
  const hasTrimesterBulletins = element.matches('.bulletin-trimestre-grid') || element.querySelector('.bulletin-trimestre-grid');
  const hasPortraitSheet = !hasTrimesterBulletins && !hasCahierSheet &&
    (element.matches('.portrait-sheet, .arret-mois, .bulletin-sheet') ||
      element.querySelector('.portrait-sheet, .arret-mois, .bulletin-sheet'));
  const hasLandscapeSheet = hasCahierSheet || hasTrimesterBulletins ||
    element.matches('.landscape-sheet, .monthly-register-sheet, .monthly-register-table') ||
    element.querySelector('.landscape-sheet, .monthly-register-sheet, .monthly-register-table');
  const orientation = options.orientation || (hasSyntheseSheet ? 'landscape' : hasPortraitSheet ? 'portrait' : hasLandscapeSheet ? 'landscape' : 'portrait');
  const format = options.format || 'a4';
  const margin = typeof options.margin === 'number' ? options.margin : hasSyntheseSheet ? 7 : (hasCahierSheet || hasTrimesterBulletins) ? 6 : orientation === 'landscape' ? 10 : 12;
  const contentWidth = orientation === 'landscape'
    ? `${297 - margin * 2}mm`
    : `${210 - margin * 2}mm`;
  // Largeur de fenêtre en pixels transmise à html2canvas : garantit un rendu
  // correct même sur un téléphone plus étroit que la page A4.
  const contentPx = Math.round((orientation === 'landscape' ? 297 - margin * 2 : 210 - margin * 2) * 96 / 25.4);
  clone.style.width = contentWidth;
  clone.style.maxWidth = 'none';
  clone.style.margin = '0 auto';
  clone.style.padding = '0';
  clone.style.background = '#fff';

  const exportStyles = document.createElement('style');
  exportStyles.textContent = `
    ${hasSyntheseSheet ? '@page { size: A4 landscape; margin: 7mm; }' : ''}
    * { box-sizing: border-box; }
    .table-wrap { overflow: visible !important; max-width: none !important; }
    .monthly-register-table { width: 100% !important; min-width: 0 !important; table-layout: fixed !important; font-size: 5pt !important; }
    .monthly-register-table th, .monthly-register-table td { padding: 1px !important; white-space: normal !important; overflow-wrap: anywhere !important; }
    .monthly-register-table td[style*="min-width"] { min-width: 0 !important; }
    .arret-mois, .synthese-sheet { max-width: 100% !important; break-inside: avoid; }
    .synthese-sheet { width: 283mm !important; margin: 0 auto !important; }
    .synthese-sheet .synthese-average-layout { display: grid !important; grid-template-columns: minmax(0, 2fr) minmax(230px, 1fr) !important; gap: 3px !important; width: 100% !important; margin-bottom: 2px !important; }
    .synthese-sheet .synthese-average-panel { box-sizing: border-box !important; border: 1px solid #000 !important; padding: 2px !important; background: #fff !important; }
    .synthese-sheet .synthese-average-table { width: 100% !important; table-layout: fixed !important; font-size: 6.5pt !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .synthese-sheet .synthese-average-table td { padding: 1px 2px !important; background-color: #ffffff !important; }
    .synthese-sheet .synthese-mini-table .synthese-average-table { font-size: 6.5pt !important; }
    .synthese-sheet .synthese-mini-table .synthese-average-table td { padding: 1px 2px !important; }
    .synthese-sheet .average-score-number { font-size: 6.5pt !important; font-weight: 700 !important; }
    .synthese-sheet .synthese-average-table td.average-score-cell { min-width: 0 !important; padding: 1px !important; font-size: 6.5pt !important; text-align: center !important; background-color: #ffffff !important; }
    .average-band-low { background-color: #ffffff !important; color: #dc2626 !important; font-weight: 700 !important; }
    .average-band-mid { background-color: #ffffff !important; color: #d97706 !important; font-weight: 700 !important; }
    .average-band-high { background-color: #ffffff !important; color: #16a34a !important; font-weight: 700 !important; }
    .synthese-strong-green { color: #16a34a !important; font-weight: 700 !important; }
    .synthese-strong-red { color: #dc2626 !important; font-weight: 700 !important; }
    .synthese-pai-fields input, .synthese-pai-fields select { width: 100% !important; }
    .pai-decision-control { position: relative !important; display: inline-flex !important; width: 100% !important; min-width: 90px !important; }
    .pai-decision-text { display: block !important; width: 100% !important; min-width: 90px !important; white-space: nowrap !important; overflow: visible !important; padding: 3px 6px !important; }
    .synthese-sheet select.pai-decision { display: none !important; }
    .synthese-sheet select { border: none !important; background: transparent !important; }
    .synthese-sheet { font-size: 7pt !important; line-height: 1.05 !important; page-break-inside: avoid !important; break-inside: avoid !important; page-break-after: avoid !important; break-after: avoid !important; }
    .synthese-sheet tr { page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-sheet > div { margin-top: 2px !important; margin-bottom: 2px !important; }
    .synthese-sheet table:not(.synthese-average-table) { font-size: 6.8pt !important; }
    .synthese-sheet table:not(.synthese-average-table) th,
    .synthese-sheet table:not(.synthese-average-table) td { padding: 1px 2px !important; line-height: 1.05 !important; }
    .synthese-sheet .synthese-average-table td { padding: 1px !important; }
    .synthese-sheet .synthese-mini-table .synthese-average-table td { padding: 1px 2px !important; }
    .synthese-sheet textarea { height: 22px !important; min-height: 22px !important; }
    .synthese-sheet .synthese-signatures { margin-top: 2px !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-sheet .synthese-signatures > div:nth-child(2) { gap: 2px !important; margin: 2px 0 !important; }
    .synthese-sheet .synthese-signatures > div:last-child { gap: 4px !important; }
    .synthese-sheet .synthese-teacher-signature { min-height: 22px !important; padding: 1px !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-sheet .synthese-teacher-signature img { max-height: 14px !important; }
    .synthese-sheet .digital-signature-person { font-size: 6.5pt !important; }
    .synthese-sheet .digital-signature-ink { min-height: 8px !important; height: auto !important; margin: 0 auto !important; }
    .synthese-sheet .digital-signature-people { gap: 2px !important; }
    .synthese-sheet .director-stamp-inline .blue-circular-stamp { width: 118px !important; height: 118px !important; min-width: 118px !important; min-height: 118px !important; }
    .synthese-sheet .synthese-director-signature .digital-signature-stamp { max-height: 14px !important; }
    .synthese-sheet .synthese-average-distribution { padding: 2px !important; margin-bottom: 2px !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-sheet .synthese-difficulties { margin: 2px auto !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .synthese-sheet .synthese-overview { gap: 3px !important; }
    .arret-table-wrap { width: 92% !important; max-width: 680px !important; margin: 16px auto !important; overflow: visible !important; }
    .arret-mois { padding: 6px !important; font-size: 13px !important; line-height: 1.3 !important; break-inside: avoid !important; page-break-inside: avoid !important; }
    .arret-mois table { width: 100% !important; max-width: 100% !important; min-width: 0 !important; table-layout: fixed !important; font-size: 13px !important; line-height: 1.3 !important; }
    .arret-mois th, .arret-mois td { padding: 8px 12px !important; font-size: 13px !important; line-height: 1.3 !important; word-wrap: break-word !important; overflow-wrap: break-word !important; white-space: normal !important; }
    .arret-mois h2 { margin: 8px 0 !important; font-size: 16px !important; line-height: 1.25 !important; }
    .proposition-sheet { width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; }
    .print-sheet-box { border: 2px solid #000 !important; padding: 6mm !important; box-sizing: border-box !important; page-break-after: always !important; break-after: page !important; margin-bottom: 12px !important; }
    .proposition-sheet table, .personnel-directory-table { width: 100% !important; min-width: 0 !important; max-width: 100% !important; table-layout: fixed !important; }
    .proposition-sheet th, .proposition-sheet td, .personnel-directory-table th, .personnel-directory-table td { overflow-wrap: anywhere !important; white-space: normal !important; }
    .landscape-sheet .proposition-sheet th, .landscape-sheet .proposition-sheet td, .personnel-directory-table th, .personnel-directory-table td { padding: 4px 5px !important; font-size: 9.5pt !important; line-height: 1.15 !important; border: 1px solid #000000 !important; }
    .proposition-sheet table { border-collapse: collapse !important; width: 100% !important; }
    .proposition-sheet thead { display: table-header-group !important; }
    .proposition-sheet tr { break-inside: avoid !important; page-break-inside: avoid !important; }
    .agent-monthly-sheet table, .statistician-wide-sheet table, .wide-sheet table { width: 100% !important; table-layout: fixed !important; font-size: 8pt !important; }
    .agent-monthly-sheet th, .agent-monthly-sheet td, .statistician-wide-sheet th, .statistician-wide-sheet td, .wide-sheet th, .wide-sheet td { padding: 3px !important; font-size: 8pt !important; line-height: 1.2 !important; overflow-wrap: anywhere !important; white-space: normal !important; }
    .ceb-staff-scroll { overflow: visible !important; max-width: none !important; }
    .ceb-staff-table { width: 100% !important; min-width: 0 !important; table-layout: fixed !important; font-size: 7pt !important; background: #fff !important; color: #111827 !important; }
    .ceb-staff-table th, .ceb-staff-table td { padding: 4px 5px !important; font-size: 7pt !important; line-height: 1.15 !important; overflow-wrap: anywhere !important; word-wrap: break-word !important; white-space: normal !important; }
    .ceb-staff-table th:nth-child(1), .ceb-staff-table td:nth-child(1) { width: 5% !important; }
    .ceb-staff-table th:nth-child(2), .ceb-staff-table td:nth-child(2) { width: 13% !important; }
    .ceb-staff-table th:nth-child(5), .ceb-staff-table td:nth-child(5) { width: 6% !important; }
    .ceb-staff-table th:nth-child(6), .ceb-staff-table td:nth-child(6) { width: 9% !important; }
    .ceb-staff-table .staff-nowrap { white-space: nowrap !important; overflow-wrap: normal !important; }
    .official-motto { display: flex !important; flex-direction: column !important; align-items: center !important; text-align: center !important; }
    .digital-signature-person { display: flex !important; flex-direction: column !important; align-items: center !important; text-align: center !important; }
    .digital-signature-title, .digital-signature-name { font-weight: 700 !important; text-align: center !important; }
    .digital-signature-stamp { display: block !important; margin: 4px auto !important; max-height: 44px !important; width: auto !important; height: auto !important; object-fit: contain !important; }
    .blue-ink-signature { filter: sepia(100%) hue-rotate(190deg) saturate(450%) brightness(65%) !important; }
    .synthese-sheet .digital-signature-ink { position: relative !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; min-height: 8px !important; }
    .synthese-sheet .blue-circular-stamp { position: absolute !important; left: 50% !important; top: 50% !important; width: 118px !important; height: 118px !important; min-width: 118px !important; min-height: 118px !important; transform: translate(-50%, -50%) !important; opacity: .92 !important; }
    .synthese-director-signature { display: inline-flex !important; align-items: center !important; gap: 8px !important; }
    .synthese-sheet .director-stamp-inline .blue-circular-stamp { position: static !important; left: auto !important; top: auto !important; transform: none !important; width: 118px !important; height: 118px !important; min-width: 118px !important; min-height: 118px !important; }
    .digital-signature-people { display: flex !important; justify-content: center !important; align-items: flex-start !important; flex-wrap: wrap !important; gap: 12px !important; }
    .bulletin-sheet { width: 100% !important; max-width: 100% !important; break-inside: avoid; page-break-after: always; }
    .bulletin-sheet:last-child { break-after: auto; page-break-after: auto; }
    .bulletin-trimestre-grid { display: block !important; width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; }
    .bulletin-trimestre-grid .bulletin-pair { display: grid !important; grid-template-columns: 1fr 1fr !important; gap: 8mm !important; width: 100% !important; page-break-inside: avoid !important; break-inside: avoid !important; page-break-after: always !important; break-after: page !important; }
    .bulletin-trimestre-grid .bulletin-pair:last-child { page-break-after: auto !important; break-after: auto !important; }
    .bulletin-trimestre-grid .bulletin-sheet { width: 100% !important; max-width: 100% !important; page-break-after: auto !important; break-after: auto !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .bulletin-trimestre-grid .bulletin-pair--solo .bulletin-sheet:first-child { border-right: 1.5px solid #000 !important; }
    .bulletins-annuels-grid .bulletin-sheet { page-break-after: auto !important; break-after: auto !important; }
    .bulletins-annuels-grid .bulletin-sheet:nth-child(3n) { page-break-after: always !important; break-after: page !important; }
    .bulletins-annuels-grid .bulletin-sheet:last-child { page-break-after: auto !important; break-after: auto !important; }
    div[style*="min-width:220px"] { position: relative !important; }
    .cahier-notes-sheet { max-width: none !important; box-sizing: border-box !important; padding: 8px 10px !important; page-break-inside: auto !important; break-inside: auto !important; }
    .cahier-notes-sheet .cahier-notes-table { width: 100% !important; max-width: 100% !important; min-width: 0 !important; table-layout: fixed !important; border-collapse: collapse !important; }
    .cahier-notes-sheet table th, .cahier-notes-sheet table td { padding: 3px 2px !important; font-size: 9px !important; line-height: 1.15 !important; overflow: hidden !important; }
    .cahier-notes-sheet thead th { overflow: visible !important; }
    .cahier-notes-sheet .cahier-name-cell { width: 115px !important; max-width: 115px !important; font-size: 9px !important; white-space: normal !important; word-break: break-word !important; overflow-wrap: anywhere !important; }
    /* html2canvas (html2pdf) ignore writing-mode : le PDF utilise des
       caractères empilés (voir prepareCahierVerticalHeaders). */
    .cahier-notes-sheet .cahier-vertical-header { display: inline-block !important; vertical-align: bottom !important; white-space: normal !important; height: 118px !important; }
    .cahier-notes-sheet .cahier-vchunk { display: inline-block !important; vertical-align: bottom !important; text-align: center !important; }
    .cahier-notes-sheet .cahier-vchar { display: block !important; line-height: 1.02 !important; font-size: inherit !important; }
    .cahier-notes-sheet thead { display: table-header-group !important; }
    .cahier-notes-sheet tr { page-break-inside: avoid !important; break-inside: avoid !important; }
    .print-page-break-marker { display: none !important; }
    .cahier-notes-sheet .print-paginated-tables { width: 100% !important; }
    .cahier-notes-sheet .paginated-page-card { width: 100% !important; margin: 0 !important; box-shadow: none !important; page-break-after: always !important; break-after: page !important; page-break-inside: avoid !important; break-inside: avoid !important; }
    .cahier-notes-sheet .paginated-page-card:last-child { page-break-after: auto !important; break-after: auto !important; }
    /* Largeur unique : aucun tableau ne dépasse la page A4. */
    table { width: 100% !important; max-width: 100% !important; table-layout: fixed !important; }
    th, td { word-break: break-word !important; overflow-wrap: anywhere !important; white-space: normal !important; }
    table tr { page-break-inside: avoid !important; break-inside: avoid !important; }
    thead { display: table-header-group !important; }
    .pdf-wide-table th, .pdf-wide-table td { font-size: 7px !important; padding: 2px !important; line-height: 1.15 !important; }
  `;
  clone.prepend(exportStyles);
  // Mesure puis ajustement : 100 % de la largeur A4 imprimable, jamais de
  // troncature à droite.
  fitTablesToPageWidth(clone, contentPx);

  const {
    orientation: requestedOrientation,
    format: requestedFormat,
    margin: requestedMargin,
    jsPDF: jsPdfOptions,
    onProgress: _onProgress,
    returnBlob: returnBlobOnly,
    ...extraOptions
  } = options;
  const exportMargin = typeof requestedMargin === 'number' ? requestedMargin : margin;
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile|Opera Mini/i.test(navigator.userAgent || '');
  const pdfOptions = {
    ...extraOptions,
    margin: exportMargin,
    filename: safeFilename(filename, 'pdf'),
    image: { type: 'jpeg', quality: 0.88 },
    html2canvas: { scale: 1.35, useCORS: true, scrollY: 0, windowWidth: contentPx },
    jsPDF: { unit: 'mm', format: requestedFormat || format, orientation: requestedOrientation || orientation, ...(jsPdfOptions || {}) },
    pagebreak: { mode: ['css', 'legacy'], avoid: ['.arret-mois', '.synthese-sheet', '.bulletin-trimestre-grid .bulletin-pair'] },
  };
  // Téléchargement direct du fichier .pdf : plus fiable que la boîte
  // d'impression ou un onglet ouvert sur téléphone mobile.
  const worker = html2pdf().set(pdfOptions).from(clone);
  let blob = null;
  try {
    blob = await worker.outputPdf('blob');
  } catch (error) {
    blob = null;
  }
  if (blob && typeof blob.size === 'number' && blob.size > 0) {
    if (returnBlobOnly) return blob;
    triggerPDFDownload(blob, pdfOptions.filename);
    return;
  }
  if (returnBlobOnly) return null;
  // Repli : téléchargement géré directement par html2pdf.
  await html2pdf().set(pdfOptions).from(clone).save();
}

/**
 * Partage du PDF généré (WhatsApp, e-mail, Drive…) via `navigator.share`.
 * Sur ordinateur, ou quand le partage de fichiers n'existe pas, le PDF est
 * simplement téléchargé. Le fichier est construit côté client, sans envoi
 * vers Supabase.
 */
export async function sharePDF(element, filename, options = {}) {
  const name = safeFilename(filename, 'pdf');
  const blob = await exportPDF(element, filename, { ...options, returnBlob: true });
  if (!blob || !blob.size) throw new Error('Le PDF est vide.');
  let file = null;
  try {
    file = new File([blob], name, { type: 'application/pdf' });
  } catch (_) {
    file = null;
  }
  const canShareFiles = !!file
    && typeof navigator !== 'undefined'
    && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [file] });
  if (canShareFiles) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (error) {
      // Partage annulé par l'utilisateur : on ne télécharge pas dans son dos.
      if (error && error.name === 'AbortError') return;
    }
  }
  triggerPDFDownload(blob, name);
}

/** Branche un bouton « 📤 Partager le PDF » sur un document. */
export function wirePDFShareButton(button, getElement, getFilename, options = {}) {
  if (!button) return;
  button.addEventListener('click', async () => {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Préparation du partage...';
    try {
      const element = typeof getElement === 'function' ? getElement() : getElement;
      const filename = typeof getFilename === 'function' ? getFilename() : getFilename;
      await sharePDF(element, filename, options);
    } catch (error) {
      alert('Erreur lors du partage du PDF : ' + (error && error.message ? error.message : String(error)));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
}

export function wirePDFExportButton(button, getElement, getFilename, options = {}) {
  if (!button) return;
  button.addEventListener('click', async () => {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Génération du PDF...';
    try {
      const element = typeof getElement === 'function' ? getElement() : getElement;
      const filename = typeof getFilename === 'function' ? getFilename() : getFilename;
      await exportPDF(element, filename, {
        ...options,
        onProgress: (page, total) => {
          button.textContent = `Génération PDF (page ${page}/${total})...`;
        }
      });
    } catch (error) {
      alert('Erreur lors de la génération du PDF : ' + (error && error.message ? error.message : String(error)));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
}

export function downloadWord(element, filename, title = 'Document', options = {}) {
  const clone = cloneForExport(element);
  const hasSyntheseSheet = element.matches('.synthese-sheet') || element.querySelector('.synthese-sheet');
  const orientation = hasSyntheseSheet || options.orientation === 'landscape' ? 'landscape' : 'portrait';
  const pageSize = orientation === 'landscape' ? 'A4 landscape' : 'A4 portrait';
  const pageMargin = hasSyntheseSheet ? '7mm' : orientation === 'landscape' ? '10mm' : '12mm';
  const styles = `
    ${hasSyntheseSheet ? '@page { size: A4 landscape; margin: 7mm; }' : `@page { size: ${pageSize}; margin: ${pageMargin}; }`}
    body { font-family: Arial, sans-serif; color: #111; font-size: 11pt; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #333; padding: 5px; }
    .synthese-sheet { width: 283mm !important; max-width: 100% !important; }
    .synthese-average-layout { display: grid !important; grid-template-columns: minmax(0, 2fr) minmax(230px, 1fr) !important; gap: 10px !important; width: 100% !important; }
    .synthese-average-panel { box-sizing: border-box !important; border: 1px solid #000 !important; padding: 6px !important; background: #fff !important; }
    .synthese-average-table { width: 100% !important; table-layout: fixed !important; font-size: 9pt !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .synthese-average-table td { padding: 5px 3px !important; background-color: #ffffff !important; }
    .synthese-mini-table .synthese-average-table { font-size: 10pt !important; }
    .synthese-mini-table .synthese-average-table td { padding: 6px 4px !important; }
    .average-score-number { font-size: 9.5pt !important; font-weight: 700 !important; }
    .synthese-sheet .synthese-average-table td.average-score-cell { min-width: 28px !important; padding: 4px 5px !important; font-size: 9.5pt !important; text-align: center !important; background-color: #ffffff !important; }
    .average-band-low { background-color: #ffffff !important; color: #dc2626 !important; font-weight: 700 !important; }
    .average-band-mid { background-color: #ffffff !important; color: #d97706 !important; font-weight: 700 !important; }
    .average-band-high { background-color: #ffffff !important; color: #16a34a !important; font-weight: 700 !important; }
    .synthese-strong-green { color: #16a34a !important; font-weight: 700 !important; }
    .synthese-strong-red { color: #dc2626 !important; font-weight: 700 !important; }
    .synthese-pai-fields input, .synthese-pai-fields select { width: 100% !important; }
    .pai-decision-control { position: relative !important; display: inline-flex !important; width: 100% !important; min-width: 90px !important; }
    .pai-decision-text { display: block !important; width: 100% !important; min-width: 90px !important; white-space: nowrap !important; overflow: visible !important; padding: 3px 6px !important; }
    .synthese-sheet select.pai-decision { display: none !important; }
    .synthese-sheet select { border: none !important; background: transparent !important; }
    .synthese-sheet { font-size: 8pt !important; line-height: 1.1 !important; }
    .synthese-sheet > div { margin-top: 4px !important; margin-bottom: 4px !important; }
    .synthese-sheet table:not(.synthese-average-table) { font-size: 8pt !important; }
    .synthese-sheet table:not(.synthese-average-table) th,
    .synthese-sheet table:not(.synthese-average-table) td { padding: 2px 3px !important; }
    .synthese-sheet .synthese-average-table td { padding: 3px 2px !important; }
    .synthese-sheet .synthese-mini-table .synthese-average-table td { padding: 4px 3px !important; }
    .synthese-sheet textarea { height: 38px !important; min-height: 38px !important; }
    .arret-mois { background: #ffffff; color: #111827; padding: 6px !important; font-size: 13px !important; line-height: 1.3 !important; }
    .arret-table-wrap { width: 92% !important; max-width: 680px !important; margin: 16px auto !important; overflow: visible !important; }
    .arret-mois table { width: 100% !important; max-width: 100% !important; min-width: 0 !important; table-layout: fixed; font-size: 13px !important; line-height: 1.3 !important; }
    .arret-mois th, .arret-mois td { border: 1px solid #cbd5e1 !important; padding: 8px 12px !important; word-wrap: break-word; overflow-wrap: break-word; white-space: normal; }
    .arret-mois h2 { margin: 8px 0 !important; font-size: 16px !important; line-height: 1.25 !important; }
    .arret-mois > div:first-child > div { font-size: 13px !important; line-height: 1.3 !important; }
    .official-motto { display: flex !important; flex-direction: column !important; align-items: center !important; text-align: center !important; }
    .digital-signature-person { display: flex !important; flex-direction: column !important; align-items: center !important; text-align: center !important; }
    .digital-signature-title, .digital-signature-name { font-weight: 700 !important; text-align: center !important; }
    .digital-signature-stamp { display: block !important; margin: 4px auto !important; max-height: 44px !important; width: auto !important; height: auto !important; object-fit: contain !important; }
    .blue-ink-signature { filter: sepia(100%) hue-rotate(190deg) saturate(450%) brightness(65%) !important; }
    .digital-signature-ink { position: relative !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; min-height: 148px !important; }
    .blue-circular-stamp { position: absolute !important; left: 50% !important; top: 50% !important; width: 118px !important; height: 118px !important; min-width: 118px !important; min-height: 118px !important; transform: translate(-50%, -50%) !important; opacity: .92 !important; }
    .synthese-director-signature { display: inline-flex !important; align-items: center !important; gap: 8px !important; }
    .director-stamp-inline .blue-circular-stamp { position: static !important; left: auto !important; top: auto !important; transform: none !important; width: 118px !important; height: 118px !important; min-width: 118px !important; min-height: 118px !important; }
    .digital-signature-people { text-align: center !important; }
    .arret-mois > div:last-child { margin-top: 12px !important; gap: 12px !important; font-size: 12px !important; }
    .arret-mois > div:last-child > div { min-width: 0 !important; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  `;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${String(title).replace(/[<&>]/g, '')}</title><style>${styles}</style></head><body>${clone.outerHTML}</body></html>`;
  const blob = new Blob(['\uFEFF', html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeFilename(filename, 'doc');
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function wireWordExportButton(button, getElement, getFilename, getTitle, options = {}) {
  if (!button) return;
  button.addEventListener('click', () => {
    try {
      const element = typeof getElement === 'function' ? getElement() : getElement;
      const filename = typeof getFilename === 'function' ? getFilename() : getFilename;
      const title = typeof getTitle === 'function' ? getTitle() : getTitle;
      downloadWord(element, filename, title, options);
    } catch (error) {
      alert('Erreur lors de la création du document Word : ' + (error && error.message ? error.message : String(error)));
    }
  });
}

export function printPage() {
  // Garantit la pagination des longues listes avant l'ouverture du dialogue
  // d'impression (aperçu déjà ouvert ou feuilles imprimables de la vue).
  try {
    const preview = document.getElementById('previewPaper');
    if (preview) {
      autoPaginatePrintArea(preview);
    } else {
      document.querySelectorAll(
        '.proposition-sheet, .fin-annee-liste-sheet, .monthly-register-sheet, .preview-doc-sheet, .wide-sheet, .landscape-sheet, .portrait-sheet'
      ).forEach(sheet => autoPaginatePrintArea(sheet));
    }
  } catch (error) {
    console.warn('Pagination avant impression impossible.', error);
  }
  window.print();
}