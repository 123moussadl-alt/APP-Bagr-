/**
 * Modale d'aperçu universelle (A4) avant téléchargement / impression.
 * Affiche le contenu HTML dans une fenêtre scrollable avec deux boutons
 * standardisés : "📄 Exporter en PDF" et "📥 Exporter en Excel".
 */
import { autoPaginatePrintArea } from './pagination.js';
import { exportPDF } from './export.js';

export function openPreview({
  title, html, onPrint, onCSV, onExportPDF,
  exportLabel = '📥 Exporter en Excel', pdfLabel = '📄 Exporter en PDF', pdfFilename
}) {
  closePreview();

  const overlay = document.createElement('div');
  overlay.id = 'previewOverlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:11000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:20px';

  const modal = document.createElement('div');
  const isPropositionSheet = /class="[^"]*\bproposition-pages\b/.test(html || '');
  modal.style.cssText = `background:#fff;border-radius:8px;width:100%;max-width:${isPropositionSheet ? '1240px' : '920px'};max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.35)`;

  const header = document.createElement('div');
  header.className = 'preview-header no-print';
  header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #e2e8f0;gap:8px;flex-wrap:wrap';
  header.innerHTML = '<strong style="font-size:15px">' + (title || 'Aperçu') + '</strong>';

  const actions = document.createElement('div');
  actions.className = 'preview-actions no-print';
  actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';

  // Télécharge directement un PDF propre (pas de boîte d'impression), ce qui
  // permet aux utilisateurs de téléphone d'obtenir un fichier .pdf.
  const printBtn = document.createElement('button');
  printBtn.className = 'btn';
  printBtn.textContent = pdfLabel;
  printBtn.onclick = async () => {
    if (onExportPDF) {
      try { await onExportPDF(); } catch (error) {
        alert('Erreur lors de la création du PDF : ' + (error && error.message ? error.message : String(error)));
      }
      return;
    }
    const originalText = printBtn.textContent;
    printBtn.disabled = true;
    printBtn.textContent = 'Création du PDF…';
    try {
      await exportPDF(paper, pdfFilename || `${title || 'document'}.pdf`);
    } catch (error) {
      if (onPrint) {
        try { onPrint(); } catch (fallbackError) { /* ignore */ }
      } else {
        alert('Erreur lors de la création du PDF : ' + (error && error.message ? error.message : String(error)));
      }
    } finally {
      printBtn.disabled = false;
      printBtn.textContent = originalText;
    }
  };

  const csvBtn = document.createElement('button');
  csvBtn.className = 'btn secondary';
  csvBtn.textContent = exportLabel;
  csvBtn.onclick = () => { if (onCSV) onCSV(); };

  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn';
  closeBtn.textContent = '✕ Fermer';
  closeBtn.setAttribute('aria-label', 'Fermer l\'aperçu');
  closeBtn.style.fontWeight = '700';
  closeBtn.onclick = () => closePreview(true);

  actions.appendChild(printBtn);
  actions.appendChild(csvBtn);
  actions.appendChild(closeBtn);
  header.appendChild(actions);

  const body = document.createElement('div');
  body.style.cssText = 'overflow:auto;padding:20px;background:#f1f5f9';

  const paper = document.createElement('div');
  const isSyntheseSheet = /class="[^"]*\bsynthese-sheet\b/.test(html || '');
  const isBulletinAnnuelSheet = /bulletin-annuel-sheet|bulletins-annuels-grid/.test(html || '');
  paper.id = 'previewPaper';
  if (isBulletinAnnuelSheet) paper.classList.add('bulletins-annuels-preview');
  paper.style.cssText = `background:#fff;padding:${isPropositionSheet ? '0' : '24px'};box-shadow:0 1px 5px rgba(0,0,0,.12);margin:0 auto;max-width:${isSyntheseSheet || isPropositionSheet || isBulletinAnnuelSheet ? '1122px' : '800px'};min-height:${isSyntheseSheet || isPropositionSheet || isBulletinAnnuelSheet ? '793px' : '500px'}`;

  // La feuille A4 ne contient jamais les actions : elles restent dans la barre ci-dessus.
  const sheet = document.createElement('div');
  sheet.innerHTML = html || '';
  sheet.querySelectorAll('button, .no-print').forEach(node => node.remove());
  sheet.querySelectorAll('div, span, p, a').forEach(node => {
    if (node.querySelector('button, .no-print')) return;
    const text = (node.textContent || '').trim().replace(/^[^\p{L}\p{N}]+/u, '');
    if (/^(Exporter en PDF|Exporter en Excel|Exporter Excel|Imprimer(?:\s*\/\s*PDF)?|Excel\/CSV)\s*$/.test(text)) node.remove();
  });
  paper.innerHTML = sheet.innerHTML;
  // Découpe les longues listes en pages A4 distinctes + pied « Page X / Y ».
  autoPaginatePrintArea(paper);

  body.appendChild(paper);
  modal.appendChild(header);
  modal.appendChild(body);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  document.body.classList.add('preview-open');

  overlay.addEventListener('click', (e) => { if (e.target === overlay) closePreview(true); });
  if (window.__educPushPreviewState) window.__educPushPreviewState();
}

export function closePreview(fromUser = false) {
  const el = document.getElementById('previewOverlay');
  if (!el) { document.body.classList.remove('preview-open'); return; }
  el.remove();
  document.body.classList.remove('preview-open');
  if (fromUser && window.__educPopPreviewState) {
    window.__educPopPreviewState();
  }
}