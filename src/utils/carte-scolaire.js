/**
 * Carte d'Identité Scolaire (CM2) — Educ CEB Bagré
 *
 * - Capture photo interactive (cadrage portrait, tête + épaules) puis
 *   compression automatique en JPEG 150 × 180 px (< 15 Ko) dans `photo_url`.
 * - Rendu de la carte recto 85,6 × 54 mm, 8 cartes par page A4 avec traits
 *   de coupe, et export PDF prêt à imprimer / plastifier.
 * - Le cachet circulaire de l'école utilise le format standardisé :
 *   « C.E.B. BAGRÉ » (haut), « ÉCOLE [Nom] » (bas), « LE DIRECTEUR » ou
 *   « LA DIRECTRICE » (centre).
 */

import { esc } from './format.js';
import { sortStudents, studentNameParts } from './students.js';
import { resolveOfficialSchoolName } from './schools.js';
import { fetchDirectorProfile, loadStampMetadata, loadStampConfig, stampSVG } from './stamp.js';
import { signatureUrlForProfile } from './signature.js';
import { exportPDF } from './export.js';

export const PHOTO_WIDTH = 150;
export const PHOTO_HEIGHT = 180;
export const PHOTO_MAX_BYTES = 15 * 1024;
const CARDS_PER_PAGE = 8;

/* -------------------------------------------------------------------------- */
/* 1. Capture / recadrage photo (modale 3:4 portrait, glisser + zoom)        */
/* -------------------------------------------------------------------------- */

function dataUrlByteSize(dataUrl) {
  const text = String(dataUrl || '');
  const comma = text.indexOf(',');
  if (comma < 0) return text.length;
  const base64 = text.slice(comma + 1);
  const padding = base64.endsWith('==') ? 2 : (base64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor(base64.length * 3 / 4) - padding);
}

function compressCropCanvas(canvas) {
  const qualities = [0.86, 0.78, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.22, 0.12, 0.06, 0.03, 0.01];
  for (const quality of qualities) {
    let url = '';
    try {
      url = canvas.toDataURL('image/jpeg', quality);
    } catch (error) {
      return '';
    }
    if (!url) continue;
    if (dataUrlByteSize(url) < PHOTO_MAX_BYTES) return url;
  }
  return '';
}

/**
 * Ouvre la modale de capture photo de l'élève (CM2).
 * Résout avec une data URL JPEG 150×180 (< 15 Ko), ou null si annulé.
 */
export function openStudentPhotoCropModal({ currentPhoto = '' } = {}) {
  return new Promise(resolve => {
    const existing = document.getElementById('photoCropModalOverlay');
    if (existing) existing.remove();

    const STAGE_W = 240;
    const STAGE_H = 320;
    let settled = false;
    let loaded = false;
    let naturalW = 0;
    let naturalH = 0;
    let baseScale = 1;
    let zoom = 1;
    let offsetX = 0;
    let offsetY = 0;
    let dragging = false;
    let dragPointerId = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let originX = 0;
    let originY = 0;

    const overlay = document.createElement('div');
    overlay.id = 'photoCropModalOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:30000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.72);box-sizing:border-box;font-family:inherit';
    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-label="Photo de l'élève (CM2)" style="width:min(380px,100%);max-height:94vh;overflow:auto;background:#fff;border-radius:16px;padding:16px;box-shadow:0 24px 70px rgba(0,0,0,.45);box-sizing:border-box">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">
          <h3 style="margin:0;font-size:16px;color:#0f3d23">📷 Photo de l'élève (CM2)</h3>
          <button type="button" class="btn secondary" data-photo-cancel aria-label="Fermer" style="min-width:34px;padding:4px 10px">✕</button>
        </div>

        <div id="photoCropEmpty" style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:18px 10px;border:1px dashed #86efac;border-radius:12px;background:#f0fdf4;text-align:center">
          <div style="width:66px;height:79px;border-radius:8px;border:1px solid #86efac;background:#fff;display:flex;align-items:center;justify-content:center;font-size:30px;color:#94a3b8">👤</div>
          <p style="margin:0;font-size:13px;color:#475569">Photo portrait 3:4 — tête et épaules.<br>L'image sera compressée en 150×180 px (&lt; 15 Ko).</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
            <label class="btn" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">
              📷 Prendre une photo
              <input id="photoCropFileCamera" type="file" accept="image/*" capture="environment" style="display:none">
            </label>
            <label class="btn secondary" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">
              🖼️ Choisir dans le téléphone
              <input id="photoCropFileGallery" type="file" accept="image/*" style="display:none">
            </label>
          </div>
        </div>

        <div id="photoCropStageWrap" style="display:none">
          <div id="photoCropStage" style="position:relative;width:${STAGE_W}px;height:${STAGE_H}px;max-width:100%;overflow:hidden;margin:0 auto;background:#0f172a;border-radius:12px;touch-action:none;cursor:grab;user-select:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.15)">
            <img id="photoCropImg" alt="" draggable="false" style="position:absolute;left:0;top:0;max-width:none;max-height:none;transform-origin:0 0;pointer-events:none;user-select:none;-webkit-user-drag:none">
            <div style="position:absolute;inset:0;pointer-events:none">
              <div style="position:absolute;left:23%;top:7%;width:54%;height:45%;border:1.5px dashed rgba(255,255,255,.92);border-radius:50%;box-sizing:border-box"></div>
              <div style="position:absolute;left:6%;bottom:4%;width:88%;height:37%;border:1.5px dashed rgba(255,255,255,.92);border-radius:50% 50% 0 0 / 100% 100% 0 0;box-sizing:border-box"></div>
              <div style="position:absolute;left:50%;top:0;bottom:0;width:1px;background:rgba(255,255,255,.28)"></div>
              <div style="position:absolute;left:8px;right:8px;top:8px;text-align:center;font-size:11px;font-weight:700;color:#fff;background:rgba(15,23,42,.55);border-radius:999px;padding:3px 8px">Centrez la tête et les épaules</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;margin:10px 4px 6px">
            <span style="font-size:12px;font-weight:700;color:#475569">Zoom</span>
            <input id="photoCropZoom" type="range" min="1" max="3" step="0.01" value="1" style="flex:1">
          </div>
          <p style="margin:0 0 10px;font-size:11px;color:#475569;text-align:center">Glissez la photo pour la centrer, utilisez le zoom, puis validez.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
            <button type="button" class="btn secondary" id="photoCropChange">Changer la photo</button>
            <button type="button" class="btn secondary" data-photo-cancel>Annuler</button>
            <button type="button" class="btn" id="photoCropValidate">Valider la photo</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const emptyEl = overlay.querySelector('#photoCropEmpty');
    const stageWrap = overlay.querySelector('#photoCropStageWrap');
    const stage = overlay.querySelector('#photoCropStage');
    const img = overlay.querySelector('#photoCropImg');
    const fileInputCamera = overlay.querySelector('#photoCropFileCamera');
    const fileInputGallery = overlay.querySelector('#photoCropFileGallery');
    const zoomInput = overlay.querySelector('#photoCropZoom');
    const changeBtn = overlay.querySelector('#photoCropChange');
    const validateBtn = overlay.querySelector('#photoCropValidate');

    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); close(null); }
    };

    function close(result) {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      resolve(result || null);
    }

    function clampOffsets() {
      if (!loaded) return;
      const scale = baseScale * zoom;
      const drawW = naturalW * scale;
      const drawH = naturalH * scale;
      if (drawW <= STAGE_W) offsetX = (STAGE_W - drawW) / 2;
      else offsetX = Math.min(0, Math.max(STAGE_W - drawW, offsetX));
      if (drawH <= STAGE_H) offsetY = (STAGE_H - drawH) / 2;
      else offsetY = Math.min(0, Math.max(STAGE_H - drawH, offsetY));
    }

    function resetPosition() {
      if (!loaded) return;
      baseScale = Math.max(STAGE_W / naturalW, STAGE_H / naturalH);
      const drawW = naturalW * baseScale;
      const drawH = naturalH * baseScale;
      offsetX = (STAGE_W - drawW) / 2;
      offsetY = (STAGE_H - drawH) / 2;
      clampOffsets();
    }

    function render() {
      if (!loaded) return;
      const scale = baseScale * zoom;
      img.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
    }

    function zoomTo(nextZoom) {
      if (!loaded) return;
      const clamped = Math.min(3, Math.max(1, Number(nextZoom) || 1));
      const ratio = clamped / zoom;
      offsetX = STAGE_W / 2 - (STAGE_W / 2 - offsetX) * ratio;
      offsetY = STAGE_H / 2 - (STAGE_H / 2 - offsetY) * ratio;
      zoom = clamped;
      if (zoomInput) zoomInput.value = String(zoom.toFixed(2));
      clampOffsets();
      render();
    }

    function loadSource(src) {
      if (!src) return;
      img.onload = () => {
        naturalW = img.naturalWidth || img.width || PHOTO_WIDTH;
        naturalH = img.naturalHeight || img.height || PHOTO_HEIGHT;
        loaded = true;
        zoom = 1;
        if (zoomInput) zoomInput.value = '1';
        emptyEl.style.display = 'none';
        stageWrap.style.display = '';
        resetPosition();
        render();
      };
      img.onerror = () => {
        loaded = false;
        stageWrap.style.display = 'none';
        emptyEl.style.display = 'flex';
        alert("Impossible de lire cette image. Choisissez une autre photo.");
      };
      img.src = src;
    }

    function handleCropFile(fileInput) {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (file.type && !/^image\//i.test(file.type)) {
        alert('Veuillez choisir une image.');
        fileInput.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => loadSource(String(reader.result || ''));
      reader.onerror = () => alert('Impossible de lire cette image.');
      reader.readAsDataURL(file);
      fileInput.value = '';
    }
    fileInputCamera?.addEventListener('change', () => handleCropFile(fileInputCamera));
    fileInputGallery?.addEventListener('change', () => handleCropFile(fileInputGallery));

    changeBtn?.addEventListener('click', () => fileInputCamera?.click());

    zoomInput?.addEventListener('input', () => zoomTo(parseFloat(zoomInput.value) || 1));

    stage?.addEventListener('wheel', event => {
      if (!loaded) return;
      event.preventDefault();
      zoomTo(zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08));
    }, { passive: false });

    stage?.addEventListener('pointerdown', event => {
      if (!loaded) return;
      event.preventDefault();
      dragging = true;
      dragPointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      originX = offsetX;
      originY = offsetY;
      try { stage.setPointerCapture(event.pointerId); } catch (_) {}
      stage.style.cursor = 'grabbing';
    });

    stage?.addEventListener('pointermove', event => {
      if (!dragging || event.pointerId !== dragPointerId) return;
      event.preventDefault();
      offsetX = originX + (event.clientX - dragStartX);
      offsetY = originY + (event.clientY - dragStartY);
      clampOffsets();
      render();
    });

    const endDrag = event => {
      if (!dragging) return;
      if (event && dragPointerId != null && event.pointerId !== dragPointerId) return;
      dragging = false;
      dragPointerId = null;
      stage.style.cursor = 'grab';
    };
    stage?.addEventListener('pointerup', endDrag);
    stage?.addEventListener('pointercancel', endDrag);

    validateBtn?.addEventListener('click', () => {
      if (!loaded || !naturalW || !naturalH) return;
      const canvas = document.createElement('canvas');
      canvas.width = PHOTO_WIDTH;
      canvas.height = PHOTO_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) { alert('Compression de la photo impossible sur ce navigateur.'); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, PHOTO_WIDTH, PHOTO_HEIGHT);
      try {
        const scale = baseScale * zoom;
        // Zone 3:4 de la scène convertie sans déformation vers 150 × 180 px.
        const cropStageH = STAGE_W * PHOTO_HEIGHT / PHOTO_WIDTH; // 288 px
        const cropStageY = (STAGE_H - cropStageH) / 2; // 16 px
        const sx = (0 - offsetX) / scale;
        const sy = (cropStageY - offsetY) / scale;
        const sw = STAGE_W / scale;
        const sh = cropStageH / scale;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, PHOTO_WIDTH, PHOTO_HEIGHT);
      } catch (error) {
        alert('Impossible de recadrer cette image : ' + (error?.message || error));
        return;
      }
      const dataUrl = compressCropCanvas(canvas);
      if (!dataUrl) { alert('Compression de la photo impossible.'); return; }
      close(dataUrl);
    });

    overlay.addEventListener('click', event => {
      if (event.target === overlay || event.target.closest('[data-photo-cancel]')) {
        event.preventDefault();
        close(null);
      }
    });
    document.addEventListener('keydown', onKey);

    if (currentPhoto) {
      loadSource(currentPhoto);
    } else {
      emptyEl.style.display = 'flex';
    }
  });
}

/** Champ photo (aperçu + bouton) utilisé dans les formulaires CM2. */
export function studentPhotoFieldHTML({
  photoUrl = '',
  inputId = 'stuPhotoUrl',
  buttonId = 'stuPhotoBtn',
  previewId = 'stuPhotoPreview',
  gridColumn = '1/-1'
} = {}) {
  const value = String(photoUrl || '').trim();
  const preview = value
    ? `<img src="${esc(value)}" alt="Photo de l'élève" style="width:100%;height:100%;object-fit:cover;display:block">`
    : '👤';
  return `
    <div style="grid-column:${gridColumn};display:flex;gap:12px;align-items:center;padding:8px;border:1px dashed #86efac;border-radius:10px;background:#f0fdf4">
      <div id="${esc(previewId)}" style="width:60px;height:72px;border-radius:6px;border:1px solid #86efac;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;flex:0 0 60px;color:#94a3b8;font-size:22px">${preview}</div>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0">
        <input type="hidden" id="${esc(inputId)}" value="${esc(value)}">
        <button type="button" class="btn small" id="${esc(buttonId)}" style="align-self:flex-start">📷 Prendre / Choisir la photo</button>
        <span style="font-size:11px;color:#475569">Portrait 3:4 — compressée automatiquement en 150×180 px (&lt; 15 Ko).</span>
      </div>
    </div>`;
}

/** Branche le bouton photo sur la modale de recadrage et met à jour l'aperçu. */
export function setupStudentPhotoField(root, {
  inputId = 'stuPhotoUrl',
  buttonId = 'stuPhotoBtn',
  previewId = 'stuPhotoPreview'
} = {}) {
  if (!root) return null;
  const input = root.querySelector('#' + inputId);
  const button = root.querySelector('#' + buttonId);
  const preview = root.querySelector('#' + previewId);
  const update = value => {
    const next = String(value || '').trim();
    if (input) input.value = next;
    if (preview) {
      preview.innerHTML = next
        ? `<img src="${esc(next)}" alt="Photo de l'élève" style="width:100%;height:100%;object-fit:cover;display:block">`
        : '👤';
    }
  };
  if (input) input.setAttribute('value', input.value || '');
  button?.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await openStudentPhotoCropModal({ currentPhoto: input?.value || '' });
      if (result) update(result);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  });
  return {
    getValue: () => (input ? String(input.value || '') : ''),
    setValue: update,
    reset: () => update('')
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Données CM2 + cachet standardisé                                        */
/* -------------------------------------------------------------------------- */

export function isCM2Text(value) {
  return /CM2/i.test(String(value || ''));
}

export function isCM2Class(cls) {
  if (!cls) return false;
  const level = String(cls.level || cls.niveau || '');
  const name = String(cls.name || cls.classe_nom || '');
  return isCM2Text(level) || isCM2Text(name);
}

function fallbackStampHTML(schoolName, stampConfig, directorSource) {
  const config = loadStampConfig(
    { ...(directorSource || {}), role: 'directeur' },
    schoolName
  );
  const merged = { ...(stampConfig || config), role: 'directeur', schoolName, pxSize: 36 };
  return stampSVG(merged).replace('class="blue-circular-stamp"', 'class="carte-stamp"');
}

/**
 * Charge les élèves CM2 d'une école, le directeur (sexe + signature + cachet)
 * et le cachet circulaire standardisé prêt pour la carte.
 */
export async function loadCartesScolairesData(supabase, { schoolId = '', year = '' } = {}) {
  const empty = {
    classes: [], students: [], school: null, schoolName: '', year: String(year || ''),
    director: null, directorTitle: 'Le Directeur', signatureUrl: '', stampConfig: null, stampHTML: '', cebNom: 'BAGRÉ', carteModel: 'faso-dan-fani'
  };
  if (!supabase || !schoolId) return empty;

  let school = null;
  try {
    const { data } = await supabase.from('schools').select('*').eq('id', schoolId).maybeSingle();
    school = data || null;
  } catch (_) {}
  const schoolName = resolveOfficialSchoolName(school?.name || school?.nom || '') || String(school?.name || '');

  let classes = [];
  try {
    let result = await supabase.from('classes').select('*').eq('school_id', schoolId);
    if (result.error) result = await supabase.from('classes').select('*').eq('ecole_id', schoolId);
    if (!result.error) classes = result.data || [];
  } catch (_) {}

  let cm2Classes = classes.filter(isCM2Class);
  const targetYear = String(year || '').trim();
  if (targetYear) {
    const yearMatches = cm2Classes.filter(cls => String(cls.year || cls.annee_scolaire || '').trim() === targetYear);
    if (yearMatches.length) cm2Classes = yearMatches;
  }

  const classIds = cm2Classes.map(cls => cls.id).filter(id => id != null).map(String);
  let students = [];
  if (classIds.length) {
    try {
      let result = await supabase.from('students').select('*').in('class_id', classIds);
      if (result.error) result = await supabase.from('students').select('*').in('classe_id', classIds);
      if (!result.error) students = result.data || [];
    } catch (_) {}
  }
  if (!students.length) {
    try {
      const { data, error } = await supabase.from('students').select('*').eq('school_id', schoolId);
      if (!error) {
        students = (data || []).filter(student => classIds.includes(String(student.class_id || student.classe_id || '')));
      }
    } catch (_) {}
  }
  students = sortStudents(students.slice());

  let director = null;
  try {
    director = await fetchDirectorProfile(supabase, {
      schoolId,
      name: school?.directeur_nom || school?.director_name || ''
    });
  } catch (_) { director = null; }

  let metadata = {};
  if (director?.id) {
    try { metadata = (await loadStampMetadata(supabase, director.id)) || {}; } catch (_) { metadata = {}; }
  }
  const directorSource = director ? { ...director, ...metadata, role: 'directeur' } : null;
  const stampConfig = loadStampConfig(
    directorSource || { role: 'directeur' },
    schoolName
  );
  const stampHTML = fallbackStampHTML(schoolName, stampConfig, directorSource);
  const signatureUrl = director ? signatureUrlForProfile(director) : '';
  const female = ['F', 'FEMME', 'FILLE', 'FÉMININ', 'FEMININ'].includes(
    String(directorSource?.sexe || directorSource?.gender || '').trim().toUpperCase()
  );
  const schoolCeb = school?.ceb_nom || school?.ceb || '';
  const schoolModel = school?.carte_model || 'faso-dan-fani';
  return {
    classes: cm2Classes,
    students,
    school,
    schoolName,
    year: targetYear,
    director: directorSource,
    directorTitle: female ? 'La Directrice' : 'Le Directeur',
    signatureUrl,
    stampConfig,
    stampHTML,
    cebNom: schoolCeb || 'BAGRÉ',
    carteModel: schoolModel
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Rendu des cartes (85,6 × 54 mm, 8 par page A4)                          */
/* -------------------------------------------------------------------------- */

function burkinaFlagSVG() {
  return `<svg viewBox="0 0 30 20" width="4.6mm" height="3.1mm" style="display:inline-block;vertical-align:middle;flex:0 0 auto;border:0.2mm solid #cbd5e1;border-radius:0.4mm" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect width="30" height="10" fill="#ef2b2d"/><rect y="10" width="30" height="10" fill="#009e49"/><polygon points="15,5.8 16.06,8.48 18.94,8.66 16.71,10.51 17.42,13.31 15,11.7 12.58,13.31 13.29,10.51 11.06,8.66 13.94,8.48" fill="#fcd116"/></svg>`;
}

function formatCardDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return raw;
}

function cleanValue(value, fallback = '—') {
  const text = String(value == null ? '' : value).trim();
  return text || fallback;
}

/* Modèles de carte CM2 */
const CARD_MODELS = {
  'classique-bleu': {
    name: 'Classique Bleu Officiel',
    headerGradient: 'linear-gradient(135deg,#1d4ed8,#2563eb)',
    headerTextColor: '#ffffff',
    headerSubColor: '#dbeafe',
    bandColor: '#1d4ed8',
    badgeColor: '#1d4ed8',
    photoBorder: '#1d4ed8',
    bgColor: '#ffffff',
    trimColor: '#1d4ed8',
    ribbons: false,
    parchemin: false
  },
  'faso-dan-fani': {
    name: 'Héritage Faso Dan Fani (Vert & Rubans tissés)',
    headerGradient: 'linear-gradient(135deg,#047857,#007A3D)',
    headerTextColor: '#ffffff',
    headerSubColor: '#fde68a',
    bandColor: '#0f5132',
    badgeColor: '#15803d',
    photoBorder: '#047857',
    bgColor: '#ffffff',
    trimColor: '#0f5132',
    ribbons: true,
    parchemin: false
  },
  'prestige-dore': {
    name: 'Prestige Or & Émeraude (Koko Dunda)',
    headerGradient: 'linear-gradient(135deg,#065f46,#047857)',
    headerTextColor: '#14532d',
    headerSubColor: '#fde68a',
    bandColor: '#d97706',
    badgeColor: '#065f46',
    photoBorder: '#d97706',
    bgColor: '#fdf6e3',
    trimColor: '#d97706',
    ribbons: false,
    parchemin: true
  }
};

function getModelConfig(model) {
  return CARD_MODELS[model] || CARD_MODELS['faso-dan-fani'];
}

function getRibbonSVG(modelConfig) {
  if (!modelConfig.ribbons) return '';
  return `
    <div style="position:absolute;width:40%;height:40%;top:0;left:0;background:linear-gradient(45deg,transparent 49%,rgba(255,255,255,.03) 49%,rgba(255,255,255,.03) 51%,transparent 51%),linear-gradient(-45deg,transparent 49%,rgba(255,255,255,.03) 49%,rgba(255,255,255,.03) 51%,transparent 51%)" aria-hidden="true"></div>`;
  }

function renderCarteCardHTML({ student, schoolName, schoolYear, stampHTML, signatureUrl, directorTitle, model = 'faso-dan-fani', cebNom = '' }) {
  const config = getModelConfig(model);
  const parts = studentNameParts(student || {});
  const nom = cleanValue(parts.nom).toLocaleUpperCase('fr-FR');
  const prenom = cleanValue(parts.prenom);
  const dob = formatCardDate(student?.date_naissance);
  const lieu = cleanValue(student?.lieu_naissance);
  const pv = cleanValue(student?.numero_pv);
  const prevenirNom = cleanValue(student?.personne_prevenir_nom, '');
  const prevenirTel = cleanValue(student?.personne_prevenir_tel || student?.contact_urgence, '');
  const prevenirDisplay = (prevenirNom === '—' && prevenirTel === '—')
    ? '—'
    : `${prevenirNom === '—' ? '' : prevenirNom} — Tél : ${prevenirTel}`.trim();
  const photo = String(student?.photo_url || '').trim();
  const photoHTML = photo
    ? `<img src="${esc(photo)}" alt="Photo de l'élève" style="width:100%;height:100%;object-fit:cover;display:block;border-radius:8px;border:2px solid ${config.photoBorder}">`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:20pt;background:#f1f5f9">👤</div>`;
  const signatureHTML = signatureUrl
    ? `<img class="carte-signature" src="${esc(signatureUrl)}" alt="Signature du directeur" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-height:5.6mm;max-width:22mm;width:auto;height:auto;object-fit:contain;z-index:2;filter:sepia(100%) hue-rotate(190deg) saturate(450%) brightness(65%)">`
    : '';
  const stampWrapper = stampHTML
    ? `<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);line-height:0;opacity:.93;z-index:1">${stampHTML}</div>`
    : '';
  const ribbonHTML = getRibbonSVG(config);
  const bgStyle = `background:${config.bgColor}`;
  const bandStyle = `background:${config.headerGradient}`;
  const trimStyle = `border-color:${config.trimColor}`;
  const headerTextStyle = `color:${config.headerTextColor};font-weight:800;letter-spacing:0.1pt`;
  const headerSubStyle = `color:${config.headerSubColor};font-size:5pt;font-weight:700;letter-spacing:0.1pt`;
  const nomDisplay = cleanValue(nom).toUpperCase();
  const prenomDisplay = cleanValue(prenom);
  const dobDisplay = formatCardDate(student?.date_naissance);
  const lieuDisplay = cleanValue(lieu);
  const prevenirNom2 = cleanValue(student?.personne_prevenir_nom, '');
  const prevenirTel2 = cleanValue(student?.personne_prevenir_tel || student?.contact_urgence, '');
  const prevenirDisplay2 = (prevenirNom2 === '—' && prevenirTel2 === '—')
    ? '—'
    : `${prevenirNom2 === '—' ? '' : prevenirNom2} — Tél : ${prevenirTel2}`.trim();
  return `
    <div class="carte-scolaire" style="position:relative;width:85.6mm;height:54mm;box-sizing:border-box;overflow:hidden;border:0.3mm solid #0f5132;border-radius:1.6mm;${bgStyle};display:flex;flex-direction:column;font-family:Arial,Helvetica,sans-serif;color:#0f172a;break-inside:avoid;page-break-inside:avoid">
      <div style="height:6mm;flex:0 0 6mm;display:flex;align-items:center;justify-content:space-between;gap:1mm;padding:0 1.4mm;background:${config.headerGradient};border-bottom:0.25mm solid ${config.trimColor};box-sizing:border-box;overflow:hidden" aria-labelledby="carte-header\`>
        ${burkinaFlagSVG()}
        <div style="flex:1 1 auto;min-width:0;text-align:center;line-height:1.2;color:${config.headerTextColor}" id="carte-header">
          <div style="font-size:5.2pt;font-weight:800;letter-spacing:0.12pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">BURKINA FASO</div>
          <div style="font-size:4.4pt;font-weight:700;margin-top:0.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">La Patrie ou la Mort, Nous Vaincrons</div>
        </div>
        ${burkinaFlagSVG()}
        <div style="flex:1 1 auto;min-width:0;text-align:center;font-size:4.2pt;margin-top:0.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">CIRCONSCRIPTION D'ÉDUCATION DE BASE DE ${esc(cebNom || 'BAGRÉ')}</div>
        <div style="font-size:5pt;font-weight:700;margin-top:0.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">CARTE D'IDENTITÉ SCOLAIRE</div>
        <div style="font-size:4.4pt;font-weight:700;margin-top:0.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Année Scolaire : ${esc(cleanValue(schoolYear))}</div>
      </div>
      <div style="${bgStyle};flex:0 0 auto;padding:0.75mm 2mm;${trimStyle};text-align:center;line-height:1.12;box-sizing:border-box">
        <div style="font-size:7.6pt;font-weight:900;color:#ffffff;letter-spacing:0.3pt">CARTE D'IDENTITÉ SCOLAIRE</div>
        <div style="font-size:5.6pt;font-weight:700;color:${config.headerSubColor}">Année Scolaire : ${esc(cleanValue(schoolYear))}</div>
      </div>
      <div style="flex:1 1 auto;min-height:0;display:flex;gap:1.6mm;padding:1.2mm 1.8mm 0.7mm;box-sizing:border-box;overflow:hidden">
        <div style="flex:0 0 15mm;width:15mm;display:flex;flex-direction:column;align-items:stretch;gap:0.8mm">
          <div style="width:15mm;height:18mm;box-sizing:border-box;border:2px solid ${config.photoBorder};border-radius:8px;overflow:hidden;background:#f1f5f9">${photoHTML}</div>
          <div style="background:${config.badgeColor};color:#fff;font-size:5.2pt;font-weight:800;text-align:center;border-radius:6mm;padding:0.55mm 0;line-height:1;white-space:nowrap">Classe : CM2</div>
        </div>
        <div style="flex:1 1 auto;min-width:0;font-size:6.2pt;line-height:1.32;display:flex;flex-direction:column;gap:0.2mm;overflow:hidden">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>Nom :</strong> ${nomDisplay}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>Prénom(s) :</strong> ${prenomDisplay}</div>
          <div><strong>Né(e) le :</strong> ${dobDisplay} à ${lieuDisplay}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>École :</strong> ${esc(cleanValue(schoolName))}</div>
          <div><strong>N° PV :</strong> ${esc(pv)}</div>
          ${prevenirDisplay2 !== '—' ? `<div style="overflow-wrap:anywhere"><strong>À prévenir :</strong> ${esc(prevenirDisplay2)}</div>` : ''}
        </div>
      </div>
      <div style="flex:0 0 13.6mm;height:13.6mm;display:flex;border-top:0.25mm solid #cbd5e1;padding:0.6mm 1.8mm 0.4mm;box-sizing:border-box;${bgStyle}">
        <div style="flex:1 1 50%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0">
          <div style="font-size:4.8pt;font-weight:800;color:#334155;line-height:1.1;text-align:center">Signature du titulaire</div>
          <div style="width:26mm;max-width:90%;height:5mm;border-bottom:0.3mm solid #475569;margin-top:2.2mm"></div>
        </div>
        <div style="flex:1 1 50%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0">
          <div style="font-size:5pt;font-weight:900;color:#14532d;line-height:1.1;text-align:center">${esc(directorTitle)}</div>
          <div style="position:relative;width:100%;height:9.6mm;margin-top:0.3mm">
            ${stampWrapper}
            ${ribbonHTML}
            ${signatureHTML}
          </div>
        </div>
      </div>
    </div>`;
}

function renderCutCellHTML(cardHTML) {
  const ticks = [
    'left:0;top:0;border-left:0.2mm solid #64748b;border-top:0.2mm solid #64748b',
    'right:0;top:0;border-right:0.2mm solid #64748b;border-top:0.2mm solid #64748b',
    'left:0;bottom:0;border-left:0.2mm solid #64748b;border-bottom:0.2mm solid #64748b',
    'right:0;bottom:0;border-right:0.2mm solid #64748b;border-bottom:0.2mm solid #64748b'
  ].map(style => `<span style="position:absolute;${style};width:2.2mm;height:2.2mm;box-sizing:border-box"></span>`).join('');
  return `
    <div class="carte-cut" style="position:relative;width:88.6mm;height:57.6mm;box-sizing:border-box;display:flex;align-items:center;justify-content:center;break-inside:avoid;page-break-inside:avoid">
      ${ticks}
      ${cardHTML}
    </div>`;
}

/** Feuille A4 complète : 8 cartes par page (2 colonnes × 4 lignes) + traits de coupe. */
export function renderCartesScolairesHTML({
  students = [],
  schoolName = '',
  schoolYear = '',
  stampHTML = '',
  signatureUrl = '',
  directorTitle = 'Le Directeur',
  model = 'faso-dan-fani',
  cebNom = ''
} = {}) {
  const list = Array.isArray(students) ? students : [];
  if (!list.length) {
    return `<div class="cartes-sheet" style="padding:24px;text-align:center;color:#475569;font-family:Arial,sans-serif">Aucun élève CM2 à imprimer pour cette école.</div>`;
  }
  const pages = [];
  for (let i = 0; i < list.length; i += CARDS_PER_PAGE) {
    pages.push(list.slice(i, i + CARDS_PER_PAGE));
  }
  const styleTag = `<style>
    @page { size: A4 portrait; margin: 6mm; }
    .cartes-sheet{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#0f172a}
    .cartes-sheet .cartes-page{width:210mm;height:297mm;box-sizing:border-box;padding:6mm;background:#fff;overflow:hidden;page-break-after:always;break-after:page}
    .cartes-sheet .cartes-page:last-child{page-break-after:auto;break-after:auto}
    .cartes-sheet .cartes-grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(4,1fr);gap:4mm;height:282mm;box-sizing:border-box}
    .cartes-sheet .carte-cut{position:relative;width:88.6mm;height:57.6mm;box-sizing:border-box;display:flex;align-items:center;justify-content:center;break-inside:avoid;page-break-inside:avoid}
    .cartes-sheet .carte-scolaire{break-inside:avoid;page-break-inside:avoid}
    .cartes-sheet .carte-stamp{display:block !important;width:36px !important;height:36px !important;min-width:36px !important;min-height:36px !important}
    .cartes-sheet .carte-scolaire img{max-width:100%}
  </style>`;
  const pagesHTML = pages.map((pageStudents, pageIndex) => {
    const isLast = pageIndex === pages.length - 1;
    const cards = pageStudents.map(student => renderCutCellHTML(renderCarteCardHTML({
      student, schoolName, schoolYear, stampHTML, signatureUrl, directorTitle, model, cebNom
    }))).join('');
    return `
      <div class="cartes-page" style="width:210mm;height:297mm;box-sizing:border-box;padding:6mm;background:#fff;overflow:hidden;page-break-after:${isLast ? 'auto' : 'always'};break-after:${isLast ? 'auto' : 'page'}">
        <div class="cartes-grid" style="display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(4,1fr);gap:4mm;height:282mm;box-sizing:border-box">${cards}</div>
      </div>`;
  }).join('');
  return `<div class="cartes-sheet" style="font-family:Arial,Helvetica,sans-serif;background:#fff;color:#0f172a">${styleTag}${pagesHTML}</div>`;
}

/** Export PDF A4 portrait : 8 cartes par page, prêt à imprimer et plastifier. */
export async function exportCartesScolairesPDF(sheetElement, filename = 'cartes_identite_scolaires_cm2.pdf') {
  if (!sheetElement) throw new Error('Aucune carte à exporter.');
  return exportPDF(sheetElement, filename, { orientation: 'portrait', format: 'a4', margin: 0 });
}
