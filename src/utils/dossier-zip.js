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

      // Capture le document du dossier (arraybuffer ou data: URL)
      const pdfContent = await captureFolderPDF(folderKey, period);

      // Ignore proprement tout document vide (byteLength === 0)
      if (pdfContent) {
        let dataToAdd = null;
        if (pdfContent instanceof ArrayBuffer) {
          if (pdfContent.byteLength > 0) dataToAdd = pdfContent;
        } else if (pdfContent instanceof Uint8Array) {
          if (pdfContent.byteLength > 0) dataToAdd = pdfContent;
        } else if (pdfContent instanceof Blob) {
          if (pdfContent.size > 0) {
            const ab = await pdfContent.arrayBuffer();
            if (ab.byteLength > 0) dataToAdd = ab;
          }
        } else if (typeof pdfContent === 'string' && pdfContent.trim()) {
          // Si une chaîne data:...;base64,... → extraire la partie après la virgule, nettoyer, convertir en Uint8Array
          let base64Str = pdfContent;
          if (base64Str.includes(',')) {
            base64Str = base64Str.split(',').pop();
          }
          // Nettoie les espaces/sauts de ligne
          base64Str = base64Str.replace(/\s/g, '');
          if (base64Str) {
            try {
              const binaryStr = atob(base64Str);
              const bytes = new Uint8Array(binaryStr.length);
              for (let j = 0; j < binaryStr.length; j++) {
                bytes[j] = binaryStr.charCodeAt(j);
              }
              if (bytes.byteLength > 0) dataToAdd = bytes;
            } catch (e) {
              console.warn(`Impossible de décoder le base64 pour ${folderKey}:`, e);
            }
          }
        }
        // Ajoute le fichier au ZIP sans { base64: true }
        if (dataToAdd) {
          zip.file(`${innerFolder}/rapport.pdf`, dataToAdd);
        }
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
 * @returns {Promise<ArrayBuffer|Uint8Array|Blob|string>} Contenu PDF sous forme binaire ou data: URL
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
      // Récupère directement sous forme binaire (arraybuffer) pour le ZIP
      if (pdfBlob) {
        if (pdfBlob instanceof Blob) {
          const ab = await pdfBlob.arrayBuffer();
          return ab;
        }
        if (pdfBlob instanceof ArrayBuffer) {
          return pdfBlob;
        }
        return pdfBlob;
      }
    }
    // Si aucun élément trouvé, retourne un PDF vide avec message (ou rien)
    // On ignore les documents vides : ne pas bloquer le ZIP
    return null;
  } catch (e) {
    console.warn(`Impossible de capturer le PDF du dossier ${folderKey}:`, e);
    return null;
  }
}

/**
 * Liste toutes les périodes disponibles pour le sélecteur.
 * @returns {Array<string>} ['T1', 'T2', 'T3', 'Année']
 */
export function getPeriodOptions() {
  return ['Trimestre 1', 'Trimestre 2', 'Trimestre 3', '3 Trimestres', 'Année'];
}
