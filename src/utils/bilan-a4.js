import { esc } from './format.js';

export const BILAN_FIXED_SHEET_CSS = `
  @page { size: A4 portrait; margin: 0; }
  .fiche-synthese-preview {
    overflow-x: auto !important;
    background: #e2e8f0 !important;
    padding: 16px !important;
  }
  .fiche-synthese-a4 {
    width: 210mm !important;
    min-width: 210mm !important;
    max-width: 210mm !important;
    height: 297mm !important;
    min-height: 297mm !important;
    max-height: 297mm !important;
    margin: 0 auto !important;
    padding: 10mm !important;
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
    width: 210mm !important;
    min-width: 210mm !important;
    max-width: 210mm !important;
    height: 297mm !important;
    min-height: 297mm !important;
    max-height: 297mm !important;
    padding: 10mm !important;
    margin: 0 auto !important;
    box-sizing: border-box !important;
    flex-direction: column !important;
    justify-content: space-between !important;
    overflow: hidden !important;
  }
  #syntheseSheet.fiche-synthese-a4 > .synthese-sheet,
  #schoolTermSheet.fiche-synthese-a4 > .synthese-sheet {
    width: 190mm !important;
    min-width: 190mm !important;
    max-width: 190mm !important;
    height: 277mm !important;
    min-height: 277mm !important;
    max-height: 277mm !important;
    margin: 0 !important;
    padding: 0 !important;
    box-sizing: border-box !important;
    grid-template-columns: 82mm 104mm !important;
    column-gap: 4mm !important;
    row-gap: 1.5mm !important;
    align-content: space-between !important;
    font-family: "Times New Roman", serif !important;
  }
  #syntheseSheet .synthese-signatures > div:last-child,
  #schoolTermSheet .synthese-signatures > div:last-child {
    display: flex !important;
    justify-content: space-between !important;
    gap: 8mm !important;
    margin-top: 10px !important;
    min-height: 65px !important;
  }
  #syntheseSheet .synthese-signatures > div:last-child > div,
  #schoolTermSheet .synthese-signatures > div:last-child > div {
    flex: 1 !important;
    min-width: 0 !important;
    text-align: center !important;
  }
  #syntheseSheet .synthese-signatures > div:last-child > div:nth-child(2)::after,
  #schoolTermSheet .synthese-signatures > div:last-child > div:nth-child(2)::after {
    content: "";
    display: block;
    min-height: 15mm;
  }
  #syntheseSheet .synthese-signatures > div:last-child .digital-signature-person,
  #syntheseSheet .synthese-director-signature strong,
  #schoolTermSheet .synthese-signatures > div:last-child .digital-signature-person,
  #schoolTermSheet .synthese-director-signature strong {
    font-size: 11pt !important;
  }
  #syntheseSheet .director-stamp-inline,
  #schoolTermSheet .director-stamp-inline {
    display: none !important;
  }
  @media print {
    html, body {
      width: 210mm !important;
      height: 297mm !important;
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
      width: 210mm !important;
      height: 297mm !important;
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
          @page { size: A4 portrait; margin: 0; }
          html, body { width: 210mm; height: 297mm; margin: 0; padding: 0; background: #fff; }
          body { overflow: hidden; }
        </style>
      </head>
      <body>
        <div class="fiche-synthese-preview">
          <div id="${esc(sheet.id)}" class="${esc(sheet.className)}">${sheet.innerHTML}</div>
        </div>
      </body>
    </html>`);
  printDoc.close();
  printWindow.focus();
  window.setTimeout(() => {
    if (!printWindow.closed) printWindow.print();
  }, 250);
}
