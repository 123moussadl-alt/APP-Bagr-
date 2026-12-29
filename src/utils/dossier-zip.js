import JSZip from 'jszip';
import { exportPDF } from './export.js';

/** Module "📁 Mon Dossier / Dossier École (.ZIP)"
 * Génère un fichier ZIP contenant les PDFs cochés organisés dans des sous-dossiers.
 * Utilise les fonctions d'export PDF existantes du projet (exportPDF) en mode silencieux,
 * récupère pdf.output via arrayBuffer, jamais { base64: true }.
 */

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

/** Mapping des noms de dossiers vers les sélecteurs/éléments HTML à capturer.
 * Les valeurs peuvent être des sélecteurs CSS ou des noms de classes qui
 * correspondent aux feuilles générées par les modules (cahier-notes, synthèse,
 *bulletin, registre, etc.). Si l'élément n'est pas trouvé dans le DOM actuel,
 * la fonction tentera tout de même l'export en utilisant le conteneur racine.
 */
const FOLDER_RENDER_MAP = {
  'Cahiers de notes': '.cahier-notes-sheet',
  'Cahier classé': '.cahier-notes-sheet',
  'Fiches synthèses': '.synthese-sheet',
  'Tableaux synoptiques': '.pdf-wide-table',
  'Bulletins scolaires': '.bulletin-trimestre-grid',
  'Registre d\'appel': '.monthly-register-sheet',
  'Propositions de fin d\'année': '.proposition-sheet',
  'Bilans examens blancs': '.synthese-sheet'
};

/** Construit un fichier ZIP contenant les PDFs sélectionnés.
 * @param {Object} options - Options de génération
 * @param {Array} options.selectedFolders - Noms de dossiers sélectionnés (ex: ['Cahiers de notes', 'Bulletins scolaires'])
 * @param {string} options.period - Période scolaire
 * @param {Function} onProgress - Callback(progress 0-100, message)
 * @returns {Promise<Blob>} Le blob ZIP
 */
export async function buildZip({ selectedFolders = [], period = 'Année', onProgress = () => {} } = {}) {
  if (!selectedFolders || selectedFolders.length === 0) {
    throw new Error('Aucun dossier sélectionné pour la génération du ZIP.');
  }

  const zip = new JSZip();
  const total = selectedFolders.length;

  try {
    for (let i = 0; i < total; i++) {
      const folderName = selectedFolders[i];
      // Match flexible : le nom sélectionné peut varier (ex: 'Bulletins scolaires — 3 Trimestres')
      // On cherche le dossier ZIP dont le libellé est inclus dans le nom sélectionné.
      const folderKey = Object.keys(ZIP_FOLDERS).find(k => {
        const label = ZIP_FOLDERS[k].toLowerCase();
        return folderName.toLowerCase().includes(label);
      }) || folderName;
      const innerFolder = folderKey;

      onProgress(100 * (i / total), `Génération en cours : ${innerFolder}...`);

      // Récupère l'élément DOM cible pour ce dossier (match flexible)
      const renderSelector = Object.keys(FOLDER_RENDER_MAP).find(k => {
        const label = k.toLowerCase();
        return folderName.toLowerCase().includes(label);
      });
      const selector = renderSelector ? FOLDER_RENDER_MAP[renderSelector] : null;
      // Essaye d'abord le sélecteur, puis le conteneur courant
      let targetEl = selector ? document.querySelector(selector) : null;
      if (!targetEl) {
        targetEl = document.querySelector('.app-layout') || document.body;
      }

      // Exporte le PDF en mode silencieux (retourne blob, pas de téléchargement individuel)
      let pdfBlob = null;
      try {
        if (targetEl) {
          pdfBlob = await exportPDF(targetEl, `dossier_${folderKey}_${period}.pdf`, {
            orientation: 'portrait',
            format: 'a4',
            margin: 8,
            returnBlob: true
          });
        }
      } catch (e) {
        console.warn(`Erreur exportPDF pour ${folderName}:`, e);
      }

      // Ignore proprement tout document vide ou indéfiné
      if (!pdfBlob || pdfBlob.size === 0) {
        onProgress(100 * (i / total) + 10, `Aucune données pour ${innerFolder} - passage au suivant.`);
        continue;
      }

      // Convertit le blob en arrayBuffer (jamais { base64: true })
      let arrayBuffer = null;
      try {
        arrayBuffer = await pdfBlob.arrayBuffer();
      } catch (e) {
        console.warn(`Erreur arrayBuffer pour ${folderName}:`, e);
      }
      if (!arrayBuffer || arrayBuffer.byteLength === 0) {
        onProgress(100 * (i / total) + 10, `PDF vide pour ${innerFolder} - ignoré.`);
        continue;
      }

      // Ajoute le fichier au ZIP sans { base64: true }
      zip.file(`${innerFolder}/rapport.pdf`, arrayBuffer);
      onProgress(100 * (i / total) + 20, `${innerFolder} ajouté au ZIP.`);
    }

    // Vérifie qu'au moins un document a été ajouté
    const hasContent = Object.keys(zip.files).length > 0;
    if (!hasContent) {
      throw new Error('Aucune donnée disponible pour les dossiers cochés. L\'archive ZIP n\'a pas été générée.');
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

/** Liste toutes les périodes disponibles pour le sélecteur.
 * @returns {Array<string>} ['T1', 'T2', 'T3', 'Année']
 */
export function getPeriodOptions() {
  return ['Trimestre 1', 'Trimestre 2', 'Trimestre 3', '3 Trimestres', 'Année'];
}