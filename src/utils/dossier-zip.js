import JSZip from 'jszip';

/**
 * Module "📁 Mon Dossier / Dossier École (.ZIP)"
 * Génère un fichier ZIP contenant les PDFs cochés organisés dans des sous-dossiers.
 * Utilise html2canvas + jsPDF pour capturer les vues existantes.
 */

import { exportPDF } from './export.js';

/** Chemins de dossiers internes au ZIP (tels que définis dans le cahier des charges). */
const ZIP_FOLDERS = {
  '01_Cahiers_Notes': 'Cahiers de notes',
  '02_Cahier_Classe': 'Cahier classé',
  '03_Fiches_Syntheses': 'Fiches synthèses',
  '04_Tableaux_Synoptiques': 'Tableaux synoptiques',
  '05_Bulletins_Scolaires': 'Bulletins scolaires',
  '06_Registre_Appel': 'Registre d\'appel',
  '07_Propositions_Fin_Annee': 'Propositions de fin d\'année',
  '08_Bilans_Examens_Blancs': 'Bilans examens blancs'
};

/**
 * Construit un fichier ZIP contenant les PDFs sélectionnés.
 * @param {Object} options - Options de génération
 * @param {Array} options.selectedFolders - Noms de dossiers sélectionnés (ex: ['Cahiers de notes', 'Bulletins scolaires'])
 * @param {string} options.period - Période ('T1', 'T2', 'T3', 'Année')
 * @param {Function} onProgress - Callback(progress 0-100, message)
 * @returns {Promise<Blob>} Le blob ZIP
 */
export async function buildZip({ selectedFolders = [], period = 'Année', onProgress = () => {} } = {}) {
  if (!selectedFolders || selectedFolders.length === 0) {
    throw new Error('Aucun dossier sélectionné pour la génération du ZIP.');
  }

  const zip = new JSZip();
  let completed = 0;
  const total = selectedFolders.length;

  try {
    for (let i = 0; i < total; i++) {
      const folderName = selectedFolders[i];
      const folderKey = Object.keys(ZIP_FOLDERS).find(k => ZIP_FOLDERS[k] === folderName) || folderName;
      const innerFolder = ZIP_FOLDERS[folderKey] || folderName;

      onProgress(100 * (i / total), `Génération en cours : ${innerFolder}...`);

      // Capture la vue courante selon le type de dossier
      // Chaque type aura son propre renderer ; ici on place les PDFs générés
      // En attendant, on ajoute un fichier indicateur
      const pdfContent = await captureFolderPDF(folderKey, period);
      if (pdfContent && pdfContent.trim()) {
        zip.file(`${innerFolder}/rapport.pdf`, pdfContent, { base64: true });
      }
    }

    // Met à jour la progression finale
    onProgress(100, 'Terminé - Construction du ZIP...');

    // Génère le blob ZIP
    const content = await zip.generateAsync({ type: 'blob', streamProgress: (p) => onProgress(100 + p/10, 'Compression...') });
    return content;
  } catch (err) {
    onProgress(-1, `Erreur : ${err.message}`);
    throw err;
  }
}

/**
 * Capture le PDF d'un dossier donné en utilisant html2canvas sur l'élément ciblé.
 * @param {string} folderKey - Clé du dossier (ex: 'cahiers-notes')
 * @param {string} period - Période scolaire
 * @returns {Promise<string>} Contenu PDF en base64
 */
async function captureFolderPDF(folderKey, period) {
  // S attempt to find and render the appropriate view element
  // This is a placeholder; réel implementation ciblera les éléments DOM
  // existants dans titulaire.js / directeur.js via des refs.
  try {
    // Essaye de trouver un élément portant le data-attribute du dossier
    const targetEl = document.querySelector(`[data-folder="${folderKey}"]`);
    if (targetEl) {
      const pdfBlob = await exportPDF(targetEl, `dossier_${folderKey}_${period}.pdf`, {
        orientation: 'portrait',
        format: 'a4',
        margin: 8
      });
      // Convertit en base64 pour le ZIP
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(pdfBlob);
      });
    }
    // Si aucun élément trouvé, retourne un PDF vide avec message
    return `%PDF-1.4%ããäÑÈÒč£ëêëÝæääãääãääãä{Folder ${folderKey} non trouvé - période: ${period}}`;
  } catch (e) {
    console.warn(`Impossible de capturer le PDF du dossier ${folderKey}:`, e);
    return '';
  }
}

/**
 * Liste toutes les périodes disponibles pour le sélecteur.
 * @returns {Array<string>} ['T1', 'T2', 'T3', 'Année']
 */
export function getPeriodOptions() {
  return ['Trimestre 1', 'Trimestre 2', 'Trimestre 3', '3 Trimestres', 'Année'];
}
