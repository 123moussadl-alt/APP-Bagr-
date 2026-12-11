import { esc } from './format.js';

export const BILAN_FIXED_SHEET_CSS = `
  @page { size: A4 landscape; margin: 0; }
  .fiche-synthese-preview {
    overflow-x: auto !important;
    background: #e2e8f0 !important;
    padding: 16px !important;
  }
  .fiche-synthese-a4 {
    width: 297mm !important;
    min-width: 297mm !important;
    max-width: 297mm !important;
    height: 210mm !important;
    min-height: 210mm !important;
    max-height: 210mm !important;
    margin: 0 auto !important;
    padding: 7mm !important;
    box-sizing: border-box !important;
    background: #ffffff !important;
    color: #000000 !important;
    font-family: "Times New Roman", serif !important;
    font-size: 11pt !important;
    display: flex !important;
    flex-direction: column !important;
    justify-content: space-between !important;
    overflow: hidden !important;
    box-shadow: 0 2px 12px rgba(15, 23, 42, .16);
  }
  #syntheseSheet.fiche-synthese-a4,
  #schoolTermSheet.fiche-synthese-a4 {
    display: flex !important;
    width: 297mm !important;
    min-width: 297mm !important;
    max-width: 297mm !important;
    height: 210mm !important;
    min-height: 210mm !important;
    max-height: 210mm !important;
    padding: 7mm !important;
    margin: 0 auto !important;
    box-sizing: border-box !important;
    flex-direction: column !important;
    justify-content: space-between !important;
    overflow: hidden !important;
  }
  #syntheseSheet.fiche-synthese-a4,
  #schoolTermSheet.fiche-synthese-a4 {
    border: 2px solid #1e293b !important;
    outline: 1px solid #1e293b !important;
    outline-offset: -4px !important;
  }
  #syntheseSheet.fiche-synthese-a4 > .synthese-sheet,
  #schoolTermSheet.fiche-synthese-a4 > .synthese-sheet {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
    height: 100% !important;
    min-height: 0 !important;
    max-height: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    box-sizing: border-box !important;
    grid-template-columns: minmax(0, 38fr) minmax(0, 62fr) !important;
    column-gap: 2mm !important;
    row-gap: 1.5mm !important;
    align-content: space-between !important;
    font-family: "Times New Roman", serif !important;
    font-size: 8.5pt !important;
    font-weight: 700 !important;
    line-height: 1.15 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet table,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet table,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet th,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet th,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet td {
    font-size: 7pt !important;
    font-weight: 700 !important;
    line-height: 1.08 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child table,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child table,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) table,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-pai-panel table,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-pai-panel table {
    font-size: 7pt !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child th,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child th,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child td,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) th,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) th,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:nth-child(2) td,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-pai-panel th,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-pai-panel th,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-pai-panel td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-pai-panel td {
    font-size: 7pt !important;
    font-weight: 700 !important;
    line-height: 1.08 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table {
    table-layout: fixed !important;
    font-size: var(--synthese-subject-font, 7.5px) !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table th,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table th,
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table td {
    font-size: var(--synthese-subject-font, 7.5px) !important;
    padding: 1.5px 2px !important;
    line-height: 1.1 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-average-distribution .synthese-average-table td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-average-distribution .synthese-average-table td {
    padding: .5mm .2mm !important;
    white-space: nowrap !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-average-distribution .synthese-average-table td:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-average-distribution .synthese-average-table td:first-child {
    width: 18mm !important;
    white-space: normal !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-average-distribution .synthese-average-table td:not(:first-child),
  #schoolTermSheet.fiche-synthese-a4 .synthese-average-distribution .synthese-average-table td:not(:first-child) {
    width: calc((100% - 18mm) / 11) !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-header > div,
  #schoolTermSheet.fiche-synthese-a4 .synthese-header > div,
  #syntheseSheet.fiche-synthese-a4 .synthese-header strong,
  #schoolTermSheet.fiche-synthese-a4 .synthese-header strong {
    font-size: 11pt !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-header,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-header {
    height: auto !important;
    min-height: 0 !important;
    max-height: none !important;
    padding-bottom: 1.5mm !important;
    margin-bottom: 1.5mm !important;
    align-items: flex-start !important;
    line-height: 1.25 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-title,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-title {
    margin: 1.5mm 0 1.5mm !important;
    line-height: 1.2 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview {
    margin-top: 1mm !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child > div:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview > div:first-child > div:first-child {
    margin-top: 3mm !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-sheet .director-stamp-inline .blue-circular-stamp,
  #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .director-stamp-inline .blue-circular-stamp {
    width: var(--synthese-stamp-size, 76px) !important;
    height: var(--synthese-stamp-size, 76px) !important;
    min-width: var(--synthese-stamp-size, 76px) !important;
    min-height: var(--synthese-stamp-size, 76px) !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-title strong,
  #schoolTermSheet.fiche-synthese-a4 .synthese-title strong {
    font-size: 13pt !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-overview > div:nth-child(2) > div:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-overview > div:nth-child(2) > div:first-child,
  #syntheseSheet.fiche-synthese-a4 .synthese-signatures > div:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-signatures > div:first-child {
    font-size: 11pt !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-signatures > div:nth-child(2),
  #schoolTermSheet.fiche-synthese-a4 .synthese-signatures > div:nth-child(2),
  #syntheseSheet.fiche-synthese-a4 .synthese-signatures > div:nth-child(2) .synthese-teacher-signature > div:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-signatures > div:nth-child(2) .synthese-teacher-signature > div:first-child {
    font-size: 8.5pt !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-average-distribution > div:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-average-distribution > div:first-child,
  #syntheseSheet.fiche-synthese-a4 .synthese-pai-panel > div:first-child,
  #schoolTermSheet.fiche-synthese-a4 .synthese-pai-panel > div:first-child {
    font-size: 9pt !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-mini-table tr:first-child td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-mini-table tr:first-child td {
    color: #16a34a !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .synthese-mini-table tr:nth-child(2) td,
  #schoolTermSheet.fiche-synthese-a4 .synthese-mini-table tr:nth-child(2) td {
    color: #dc2626 !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .average-band-low,
  #schoolTermSheet.fiche-synthese-a4 .average-band-low {
    color: #dc2626 !important;
    background-color: #ffffff !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .average-band-mid,
  #schoolTermSheet.fiche-synthese-a4 .average-band-mid {
    color: #b45309 !important;
    background-color: #fef9c3 !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 .average-band-high,
  #schoolTermSheet.fiche-synthese-a4 .average-band-high {
    color: #16a34a !important;
    background-color: #ffffff !important;
    font-weight: 700 !important;
  }
  #syntheseSheet.fiche-synthese-a4 #paiEcart,
  #schoolTermSheet.fiche-synthese-a4 #paiEcart {
    font-weight: 700 !important;
  }
  #syntheseSheet .synthese-signatures > div:last-child,
  #schoolTermSheet .synthese-signatures > div:last-child {
    display: flex !important;
    justify-content: space-between !important;
    gap: 8mm !important;
    margin-top: var(--synthese-footer-gap, 4px) !important;
    min-height: 0 !important;
  }
  #syntheseSheet .synthese-signatures > div:last-child > div,
  #schoolTermSheet .synthese-signatures > div:last-child > div {
    flex: 1 !important;
    min-width: 0 !important;
    text-align: center !important;
  }
  #syntheseSheet .synthese-signatures > div:last-child .digital-signature-person,
  #syntheseSheet .synthese-director-signature strong,
  #schoolTermSheet .synthese-signatures > div:last-child .digital-signature-person,
  #schoolTermSheet .synthese-director-signature strong {
    font-size: 8.5pt !important;
  }
  @media print {
    #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-header,
    #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-header {
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
      padding-bottom: 2mm !important;
      margin-bottom: 2mm !important;
    }
    #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table,
    #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table {
      table-layout: fixed !important;
      width: 100% !important;
      font-size: var(--synthese-subject-font, 7.5px) !important;
    }
    #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table th,
    #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table th,
    #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table td,
    #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-overview table.synthese-subject-table td {
      font-size: var(--synthese-subject-font, 7.5px) !important;
      line-height: 1.1 !important;
      padding: 1.5px 2px !important;
    }
    #syntheseSheet.fiche-synthese-a4 .synthese-sheet .synthese-signatures,
    #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .synthese-signatures {
      margin-top: var(--synthese-footer-gap, 4px) !important;
    }
    #syntheseSheet.fiche-synthese-a4 .synthese-sheet .director-stamp-inline .blue-circular-stamp,
    #schoolTermSheet.fiche-synthese-a4 .synthese-sheet .director-stamp-inline .blue-circular-stamp {
      width: var(--synthese-stamp-size, 76px) !important;
      height: var(--synthese-stamp-size, 76px) !important;
      min-width: var(--synthese-stamp-size, 76px) !important;
      min-height: var(--synthese-stamp-size, 76px) !important;
    }
    html, body {
      width: 297mm !important;
      height: 210mm !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: hidden !important;
      background: #ffffff !important;
    }
    body * { visibility: hidden !important; }
    .fiche-synthese-preview,
    .fiche-synthese-a4,
    .fiche-synthese-a4 * { visibility: visible !important; }
    .fiche-synthese-preview {
      width: 297mm !important;
      height: 210mm !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: visible !important;
      background: #ffffff !important;
      position: static !important;
    }
    .fiche-synthese-a4 {
      position: fixed !important;
      left: 0 !important;
      top: 0 !important;
      margin: 0 !important;
      box-shadow: none !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  }
`;

export function centerBilanClassHeading(sheetElement) {
  const sheet = sheetElement && sheetElement.matches('.synthese-sheet')
    ? sheetElement
    : sheetElement && sheetElement.querySelector('.synthese-sheet');
  const header = sheet && sheet.querySelector('.synthese-header');
  const classHeading = header && header.children[0]
    ? header.children[0].querySelector('strong:last-of-type')
    : null;
  if (classHeading && header.children[1]) {
    classHeading.classList.add('synthese-class-heading');
    header.children[1].append(classHeading);
  }
}

export function openBilanTrimestrielPrintWindow(sheetElement, title = 'BILAN Trimestriel') {
  const sheet = sheetElement && sheetElement.classList.contains('fiche-synthese-a4')
    ? sheetElement
    : sheetElement && sheetElement.querySelector('.fiche-synthese-a4');
  if (!sheet) {
    alert('La fiche BILAN Trimestriel est introuvable.');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Autorisez les fenêtres contextuelles pour imprimer la fiche BILAN Trimestriel.');
    return;
  }

  const printDoc = printWindow.document;
  printDoc.open();
  printDoc.write(`<!doctype html>
    <html lang="fr">
      <head>
        <meta charset="utf-8">
        <title>${esc(title)}</title>
        <style>
          @page { size: A4 landscape; margin: 0; }
          html, body { width: 297mm; height: 210mm; margin: 0; padding: 0; background: #fff; }
          body { overflow: hidden; }
        </style>
      </head>
      <body>
        <div class="fiche-synthese-preview">
          <div id="${esc(sheet.id)}" class="${esc(sheet.className)}">${sheet.innerHTML}</div>
        </div>
        <style>${BILAN_FIXED_SHEET_CSS}</style>
      </body>
    </html>`);
  printDoc.close();
  printWindow.focus();
  window.setTimeout(() => {
    if (!printWindow.closed) printWindow.print();
  }, 250);
}
