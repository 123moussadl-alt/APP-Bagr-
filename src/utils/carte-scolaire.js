/**
 * Carte d'Identité Scolaire (CM2) — Éduc' Nakambé (CEB et école dynamiques)
 *
 * - Capture photo interactive (cadrage portrait, tête + épaules) puis
 *   compression automatique en JPEG 150 × 180 px (< 15 Ko) dans `photo_url`.
 * - Rendu de la carte recto 85,6 × 54 mm, 8 cartes par page A4 avec traits
 *   de coupe, et export PDF prêt à imprimer / plastifier.
 * - Le cachet circulaire de l'école utilise le format standardisé :
 *   « C.E.B. [CEB réelle] » (haut), « ÉCOLE [Nom réel] » (bas), « LE DIRECTEUR » ou
 *   « LA DIRECTRICE » (centre).
 */

import { esc } from './format.js';
import { sortStudents, studentNameParts, isStudentDeces } from './students.js';
import { resolveOfficialSchoolName } from './schools.js';
import { fetchDirectorProfile, loadStampMetadata, loadStampConfig, stampSVG } from './stamp.js';
import { signatureUrlForProfile } from './signature.js';
import { invalidateTable } from './fastCache.js';

export const PHOTO_WIDTH = 150;
export const PHOTO_HEIGHT = 180;
export const PHOTO_MAX_BYTES = 15 * 1024;
const CARDS_PER_PAGE = 8;

/* -------------------------------------------------------------------------- */
/* 0. Persistance signature de l'élève (public.students + cache local)       */
/* -------------------------------------------------------------------------- */

const SIGNATURE_CACHE_KEY = 'educ_carte_signature_eleve_';
const signatureMemoryCache = new Map();

function signatureCacheKey(studentId) {
  return `${SIGNATURE_CACHE_KEY}${String(studentId || '')}`;
}

export function getCachedStudentSignature(studentId) {
  const key = String(studentId || '');
  if (!key) return '';
  if (signatureMemoryCache.has(key)) return String(signatureMemoryCache.get(key) || '');
  try {
    const value = String(localStorage.getItem(signatureCacheKey(key)) || '').trim();
    if (value) signatureMemoryCache.set(key, value);
    return value;
  } catch (_) {
    return '';
  }
}

export function setCachedStudentSignature(studentId, value) {
  const key = String(studentId || '');
  if (!key) return;
  const clean = String(value || '').trim();
  if (clean) signatureMemoryCache.set(key, clean);
  else signatureMemoryCache.delete(key);
  try {
    if (clean) localStorage.setItem(signatureCacheKey(key), clean);
    else localStorage.removeItem(signatureCacheKey(key));
  } catch (_) {}
}

/** Met à jour le cache local de l'élève (state.students + repli localStorage). */
export function syncStudentSignatureCache(student, value, state = null) {
  if (!student || student.id == null) return;
  const id = String(student.id);
  const clean = String(value || '').trim();
  setCachedStudentSignature(id, clean);
  student.signature_eleve = clean;
  const lists = [state?.students, typeof window !== 'undefined' ? window.state?.students : null];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    list.forEach(entry => {
      if (entry && String(entry.id) === id) entry.signature_eleve = clean;
    });
  }
}

function hydrateStudentSignatures(students, state = null) {
  return (students || []).map(student => {
    if (!student) return student;
    const stored = String(student.signature_eleve || '').trim();
    if (stored) {
      setCachedStudentSignature(student.id, stored);
      return student;
    }
    const cached = getCachedStudentSignature(student.id)
      || (Array.isArray(state?.students)
        ? String((state.students.find(s => s && String(s.id) === String(student.id)) || {}).signature_eleve || '').trim()
        : '');
    return cached ? { ...student, signature_eleve: cached } : student;
  });
}

/** SELECT students incluant explicitement signature_eleve, avec repli si la colonne SQL n'existe pas encore. */
export async function selectStudentsWithSignature(supabase, buildQuery) {
  try {
    const result = await buildQuery(supabase.from('students').select('*,signature_eleve'));
    if (!result || !result.error) return result || { data: [], error: null };
  } catch (_) {}
  return buildQuery(supabase.from('students').select('*'));
}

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
  const cameraInputId = buttonId + 'Camera';
  const galleryInputId = buttonId + 'Gallery';
  return `
    <div style="grid-column:${gridColumn};display:flex;gap:12px;align-items:center;padding:8px;border:1px dashed #86efac;border-radius:10px;background:#f0fdf4">
      <div id="${esc(previewId)}" style="width:60px;height:72px;border-radius:6px;border:1px solid #86efac;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;flex:0 0 60px;color:#94a3b8;font-size:22px">${preview}</div>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0">
        <input type="hidden" id="${esc(inputId)}" value="${esc(value)}">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <label class="btn small" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">
            📷 Prendre une photo
            <input id="${esc(cameraInputId)}" type="file" accept="image/*" capture="environment" style="display:none">
          </label>
          <label class="btn secondary small" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">
            🖼️ Importer une photo
            <input id="${esc(galleryInputId)}" type="file" accept="image/*" style="display:none">
          </label>
        </div>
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
  const preview = root.querySelector('#' + previewId);
  const cameraInputId = buttonId + 'Camera';
  const galleryInputId = buttonId + 'Gallery';
  const cameraInput = root.querySelector('#' + cameraInputId);
  const galleryInput = root.querySelector('#' + galleryInputId);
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
  const handleFile = async (fileInput) => {
    const file = fileInput?.files && fileInput.files[0];
    if (!file) return;
    if (file.type && !/^image\//i.test(file.type)) {
      alert('Veuillez choisir une image.');
      fileInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      fileInput.value = '';
      if (!dataUrl) return;
      try {
        const result = await openStudentPhotoCropModal({ currentPhoto: dataUrl });
        if (result) update(result);
      } catch (_) {}
    };
    reader.onerror = () => { alert('Impossible de lire cette image.'); fileInput.value = ''; };
    reader.readAsDataURL(file);
  };
  cameraInput?.addEventListener('change', () => handleFile(cameraInput));
  galleryInput?.addEventListener('change', () => handleFile(galleryInput));
  return {
    getValue: () => (input ? String(input.value || '') : ''),
    setValue: update,
    reset: () => update('')
  };
}

function canvasHasInk(ctx, canvas) {
  try {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) return true;
    }
  } catch (_) {
    return true; // lecture impossible : on ne jette jamais un tracé réel
  }
  return false;
}

/** Pavé de signature tactile/souris de l'élève : dessine sur un <canvas> et écrit
 *  la data URL PNG dans l'input caché `data-csm-signature` dès la fin du tracé
 *  (pointerup / mouseup / touchend) ainsi qu'au moment de l'enregistrement. */
function setupStudentSignaturePad(root, { studentId, existingUrl = '', onDrawn = null } = {}) {
  if (!root) return null;
  const canvas = root.querySelector(`canvas[data-csm-sigpad="${studentId}"]`);
  const hidden = root.querySelector(`[data-csm-signature="${studentId}"]`);
  const clearBtn = root.querySelector(`[data-csm-sigclear="${studentId}"]`);
  if (!canvas || !hidden) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let drawing = false;
  let hasInk = false;
  let pointerId = null;
  let lastX = 0;
  let lastY = 0;

  const clearCanvas = () => ctx.clearRect(0, 0, canvas.width, canvas.height);
  const point = event => {
    const source = (event.touches && event.touches[0]) || (event.changedTouches && event.changedTouches[0]) || event;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (Number(source.clientX) - rect.left) * (canvas.width / Math.max(rect.width, 1)),
      y: (Number(source.clientY) - rect.top) * (canvas.height / Math.max(rect.height, 1))
    };
  };
  const start = event => {
    event.preventDefault();
    drawing = true;
    pointerId = event.pointerId != null ? event.pointerId : null;
    const p = point(event);
    lastX = p.x;
    lastY = p.y;
    ctx.fillStyle = '#1e3a8a';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.4, 0, Math.PI * 2);
    ctx.fill();
    hasInk = true;
    if (event.pointerId != null) {
      try { canvas.setPointerCapture(event.pointerId); } catch (_) {}
    }
  };
  const move = event => {
    if (!drawing || (pointerId != null && event.pointerId != null && event.pointerId !== pointerId)) return;
    event.preventDefault();
    const p = point(event);
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastX = p.x;
    lastY = p.y;
    hasInk = true;
  };
  const captureSignature = () => {
    if (!hasInk || !canvasHasInk(ctx, canvas)) {
      // Canvas strictement vierge : on ignore totalement, sans écraser une signature existante.
      hasInk = false;
      return '';
    }
    try {
      const url = canvas.toDataURL('image/png');
      if (url) hidden.value = url;
      return url;
    } catch (_) {
      return String(hidden.value || '').trim();
    }
  };
  const commit = event => {
    if (!drawing) return;
    if (event && pointerId != null && event.pointerId != null && event.pointerId !== pointerId) return;
    drawing = false;
    pointerId = null;
    const value = captureSignature();
    if (typeof onDrawn === 'function') onDrawn(value);
  };

  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', commit);
  canvas.addEventListener('pointercancel', commit);
  canvas.addEventListener('mouseup', commit);
  canvas.addEventListener('touchend', commit);
  canvas.addEventListener('touchcancel', commit);
  if (typeof PointerEvent === 'undefined') {
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
  }

  clearBtn?.addEventListener('click', () => {
    hasInk = false;
    hidden.value = '';
    clearCanvas();
    if (typeof onDrawn === 'function') onDrawn('');
  });

  const existing = String(existingUrl || '').trim();
  if (existing) {
    hidden.value = existing;
    const img = new Image();
    img.onload = () => {
      try {
        const ratio = Math.min(canvas.width / img.width, canvas.height / img.height);
        const w = img.width * ratio;
        const h = img.height * ratio;
        clearCanvas();
        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        hasInk = true;
      } catch (_) {}
    };
    img.src = existing;
  }
  return { clear: clearCanvas, capture: captureSignature };
}

/* -------------------------------------------------------------------------- */
/* 2. Données CM2 + cachet standardisé                                        */
/* -------------------------------------------------------------------------- */

export function isCM2Text(value) {
  return /CM2/i.test(String(value || ''));
}

export function isCM2Class(cls) {
  if (!cls) return false;
  return [cls.level, cls.niveau, cls.name, cls.nom, cls.classe_nom, cls.classe_tenue]
    .some(value => isCM2Text(value));
}

function fallbackStampHTML(schoolName, stampConfig, directorSource, cebNom = '') {
  const config = loadStampConfig(
    { ...(directorSource || {}), role: 'directeur' },
    schoolName,
    cebNom
  );
  const merged = { ...(stampConfig || config), role: 'directeur', schoolName, ceb: cebNom, ceb_nom: cebNom, pxSize: 40 };
  return stampSVG(merged).replace('class="blue-circular-stamp"', 'class="carte-stamp"');
}

/**
 * Charge les élèves CM2 d'une école, le directeur (sexe + signature + cachet)
 * et le cachet circulaire standardisé prêt pour la carte.
 */
export async function loadCartesScolairesData(supabase, { schoolId = '', year = '', profile = null, cebNom: cebNomOption = '', state = null } = {}) {
  const empty = {
    classes: [], students: [], school: null, schoolName: '', year: String(year || ''),
    director: null, directorTitle: 'Le Directeur', directorName: '', signatureUrl: '', stampConfig: null, stampHTML: '', cebNom: '', carteModel: 'faso-emeraude', cartesCm2Active: false
  };
  if (!supabase || !schoolId) return empty;

  let school = null;
  try {
    const { data } = await supabase.from('schools').select('*').eq('id', schoolId).maybeSingle();
    school = data || null;
  } catch (_) {}
  const realCeb = String(
    school?.ceb_nom || school?.ceb || profile?.ceb_nom || profile?.ceb || cebNomOption || ''
  ).trim();
  const rawSchoolName = String(school?.name || school?.nom || profile?.school_name || profile?.ecole_nom || '').trim();
  const schoolName = resolveOfficialSchoolName(rawSchoolName) || rawSchoolName;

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
      let result = await selectStudentsWithSignature(supabase, q => q.in('class_id', classIds));
      if (result.error) result = await selectStudentsWithSignature(supabase, q => q.in('classe_id', classIds));
      if (!result.error) students = result.data || [];
    } catch (_) {}
  }
  if (!students.length) {
    try {
      const { data, error } = await selectStudentsWithSignature(supabase, q => q.eq('school_id', schoolId));
      if (!error) {
        students = (data || []).filter(student => classIds.includes(String(student.class_id || student.classe_id || '')));
      }
    } catch (_) {}
  }
  students = hydrateStudentSignatures(sortStudents(students.filter(s => !isStudentDeces(s)).slice()), state);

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
    schoolName,
    realCeb
  );
  const stampHTML = fallbackStampHTML(schoolName, stampConfig, directorSource, realCeb);
  const signatureUrl = director ? signatureUrlForProfile(director) : '';
  const female = ['F', 'FEMME', 'FILLE', 'FÉMININ', 'FEMININ'].includes(
    String(directorSource?.sexe || directorSource?.gender || '').trim().toUpperCase()
  );
  let storedModel = '';
  try { storedModel = localStorage.getItem(`educ_carte_model_${schoolId}`) || ''; } catch (_) {}
  const schoolModel = normalizeCarteModel(storedModel || school?.carte_model || 'faso-emeraude');
  return {
    classes: cm2Classes,
    students,
    school,
    schoolName,
    year: targetYear || String(school?.year || school?.annee_scolaire || defaultSchoolYear()),
    director: directorSource,
    directorTitle: female ? 'La Directrice' : 'Le Directeur',
    directorName: String(
      directorSource?.full_name
      || [directorSource?.prenom, directorSource?.nom].filter(Boolean).join(' ')
      || school?.directeur_nom || school?.director_name || ''
    ).trim(),
    signatureUrl,
    stampConfig,
    stampHTML,
    cebNom: realCeb,
    carteModel: schoolModel,
    cartesCm2Active: school?.cartes_cm2_active === true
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

/** Normalise le sexe de l'élève (M / F) quelle que soit la valeur enregistrée. */
function normalizeStudentSexe(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return '';
  if (['M', 'MAS', 'MASC', 'MASCULIN', 'HOMME', 'GARCON', 'GARÇON'].includes(raw) || raw.startsWith('MASC') || raw.startsWith('HOM')) return 'M';
  if (['F', 'FEM', 'FEMININ', 'FÉMININ', 'FEMME', 'FILLE'].includes(raw) || raw.startsWith('FEM') || raw.startsWith('FIL')) return 'F';
  return '';
}

/** Libellé lisible du sexe de l'élève pour la carte : Masculin / Féminin. */
function studentSexeLabel(student) {
  const sexe = normalizeStudentSexe(student?.sexe || student?.gender);
  if (sexe === 'M') return 'Masculin';
  if (sexe === 'F') return 'Féminin';
  const raw = String(student?.sexe || student?.gender || '').trim();
  return raw || '—';
}

export function defaultSchoolYear() {
  const now = new Date();
  const y = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  if (month > 9 || (month === 9 && day >= 15)) return `${y}-${y + 1}`;
  return `${y - 1}-${y}`;
}

export const CARTE_MODEL_OPTIONS = [
  { value: 'faso-emeraude', label: 'Modèle 1 — Faso Dan Fani Émeraude & Or' },
  { value: 'faso-bleu-indigo', label: 'Modèle 2 — Faso Dan Fani Bleu Indigo & Blanc' },
  { value: 'faso-blanc-rouge', label: 'Modèle 3 — Faso Dan Fani Blanc & Filets Rouge/Noir' },
  { value: 'faso-chocolat', label: 'Modèle 4 — Faso Dan Fani Marron Chocolat & Blanc' },
  { value: 'faso-bordeaux-or', label: 'Modèle 5 — Faso Dan Fani Bordeaux & Or Sable' }
];

export const CARTE_MODEL_DEFAULT = 'faso-emeraude';

export function carteModelLabel(model) {
  const resolved = normalizeCarteModel(model);
  return (CARTE_MODEL_OPTIONS.find(o => o.value === resolved) || CARTE_MODEL_OPTIONS[0]).label;
}

/* Modèles de carte CM2 — 5 pagnes authentiques Faso Dan Fani */
const CARD_MODELS = {
  'faso-emeraude': {
    name: 'Faso Dan Fani Émeraude & Or',
    bandBackground: '#007A3D',
    bandSubColor: '#fde047',
    bandExtra: '',
    badgeBackground: '#007A3D',
    badgeExtra: '',
    bottomBarColor: '#007A3D',
    trimColor: '#cbd5e1'
  },
  'faso-bleu-indigo': {
    name: 'Faso Dan Fani Bleu Indigo & Blanc',
    bandBackground: 'linear-gradient(135deg,#1e3a8a,#2563eb)',
    bandSubColor: '#e0f2fe',
    bandExtra: '',
    badgeBackground: 'linear-gradient(135deg,#1e3a8a,#2563eb)',
    badgeExtra: '',
    bottomBarColor: '#1e3a8a',
    trimColor: '#1e3a8a'
  },
  'faso-blanc-rouge': {
    name: 'Faso Dan Fani Blanc & Filets Rouge/Noir',
    bandBackground: 'linear-gradient(135deg,#991b1b,#1f2937)',
    bandSubColor: '#fde68a',
    bandExtra: '',
    badgeBackground: 'linear-gradient(135deg,#991b1b,#1f2937)',
    badgeExtra: '',
    bottomBarColor: '#991b1b',
    trimColor: '#991b1b'
  },
  'faso-chocolat': {
    name: 'Faso Dan Fani Marron Chocolat & Blanc',
    bandBackground: 'linear-gradient(135deg,#451a03,#78350f)',
    bandSubColor: '#fef3c7',
    bandExtra: '',
    badgeBackground: 'linear-gradient(135deg,#451a03,#78350f)',
    badgeExtra: '',
    bottomBarColor: '#451a03',
    trimColor: '#451a03'
  },
  'faso-bordeaux-or': {
    name: 'Faso Dan Fani Bordeaux & Or Sable',
    bandBackground: 'linear-gradient(135deg,#7f1d1d,#991b1b)',
    bandSubColor: '#fef3c7',
    bandExtra: ';box-shadow:inset 0 -0.6mm 0 #e7c697',
    badgeBackground: 'linear-gradient(135deg,#7f1d1d,#991b1b)',
    badgeExtra: ';box-shadow:0 0 0 0.3mm #e7c697',
    bottomBarColor: '#7f1d1d',
    trimColor: '#7f1d1d'
  }
};

/** Rétrocompatibilité : ancien identifiant faso-dan-fani (et anciens modèles) → modèle émeraude. */
export function normalizeCarteModel(model) {
  const key = String(model || '').trim();
  if (CARD_MODELS[key]) return key;
  return CARTE_MODEL_DEFAULT;
}

function getModelConfig(model) {
  return CARD_MODELS[normalizeCarteModel(model)] || CARD_MODELS[CARTE_MODEL_DEFAULT];
}

export const CARTES_SHEET_CSS = `
@page { size: A4 portrait; margin: 6mm; }
.cartes-sheet{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#0f172a;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cartes-sheet .cartes-page{width:210mm;height:297mm;box-sizing:border-box;padding:6mm;background:#fff;overflow:hidden;margin:0 auto 12px;box-shadow:0 2px 14px rgba(15,23,42,.14);page-break-after:always;break-after:page}
.cartes-sheet .cartes-page:last-child{page-break-after:auto;break-after:auto}
.cartes-sheet .cartes-grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(4,1fr);gap:4mm;height:282mm;box-sizing:border-box}
.cartes-sheet .carte-cut{position:relative;width:88.6mm;height:57.6mm;margin:auto;box-sizing:border-box;display:flex;align-items:center;justify-content:center;break-inside:avoid;page-break-inside:avoid}
.cartes-sheet .carte-scolaire{break-inside:avoid;page-break-inside:avoid;box-sizing:border-box}
.cartes-sheet .carte-stamp{display:block !important;width:10.6mm !important;height:10.6mm !important;min-width:10.6mm !important;min-height:10.6mm !important;max-width:10.6mm !important;max-height:10.6mm !important}
.cartes-sheet .carte-stamp-sign{position:relative;flex:0 0 40px;width:40px;height:40px;display:flex;align-items:center;justify-content:center;line-height:0;overflow:visible}
.cartes-sheet .carte-footer{padding-bottom:4px !important;overflow:visible;display:flex !important;justify-content:space-between !important;align-items:flex-start !important}
.cartes-sheet .carte-scolaire img{max-width:100%}
.cartes-sheet.cartes-locked,.cartes-sheet.cartes-locked .carte-cut,.cartes-sheet.cartes-locked .carte-scolaire{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.carte-specimen-wm{position:absolute;left:-30%;top:-30%;width:160%;height:160%;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(-28deg);pointer-events:none;z-index:30;overflow:hidden;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.carte-specimen-wm span{display:block;width:100%;text-align:center;font-family:Arial,Helvetica,sans-serif;font-weight:900;font-size:12pt;line-height:2;letter-spacing:1pt;color:rgba(220,38,38,0.25);white-space:nowrap;user-select:none;-webkit-user-select:none}
@media print {
  .cartes-sheet.cartes-locked,.cartes-sheet.cartes-locked .cartes-page{display:none !important}
  .cartes-sheet{background:#fff !important}
  .cartes-sheet .cartes-page{width:198mm;height:282mm;padding:0;margin:0;box-shadow:none;overflow:hidden;page-break-after:always;break-after:page}
  .cartes-sheet .cartes-page:last-child{page-break-after:auto;break-after:auto}
}
`;

/* ---- Modèle « CARTE D'IDENTITÉ SCOLAIRE (FASO DAN FANI) » fidèle à la maquette ---- */

function cleanCebName(value) {
  let text = String(value || '').trim().toUpperCase();
  text = text.replace(/^CIRCONSCRIPTION\s+D['’`]?\s*[ÉE]DUCATION\s+DE\s+BASE\s+(DE\s+|DU\s+|D['’]\s*)?/i, '');
  text = text.replace(/^C\.?\s*E\.?\s*B\.?\s*(DE\s+|DU\s+|D['’]\s*)?/i, '');
  text = text.replace(/^(DE|DU)\s+/i, '');
  return text.trim();
}

/** Génère des bandes diagonales (x - y = offset) à partir d'un motif cyclique [largeur, couleur]. */
function ribbonCycleLines(cycle, from = -120, to = 140) {
  const total = cycle.reduce((sum, item) => sum + item[0], 0) || 1;
  const lines = [];
  for (let start = from; start < to; start += total) {
    let pos = start;
    for (let i = 0; i < cycle.length; i += 1) {
      const width = cycle[i][0];
      const color = cycle[i][1];
      if (color) {
        const offset = pos + width / 2;
        lines.push(`<line x1="${offset}" y1="0" x2="${offset + 100}" y2="100" stroke="${color}" stroke-width="${width}"/>`);
      }
      pos += width;
    }
  }
  return lines;
}

/**
 * Rubans tissés diagonaux (SVG) aux 4 coins, assortis au modèle Faso Dan Fani :
 * - faso-emeraude : bandes vert / bleu / or / blanc (modèle historique).
 * - faso-bleu-indigo : indigo chiné, blanc pur et filets bleu nuit.
 * - faso-blanc-rouge : blanc pur, liseré gris perle et trios de filets noir/rouge/noir.
 * - faso-chocolat : blanc cassé et fines rayures brun chocolat / noir doux.
 * - faso-bordeaux-or : bordeaux profond, bandes beige doré sable et blanc pur.
 */
function cornerRibbonSVG(corner, model = 'faso-emeraude') {
  const kind = normalizeCarteModel(model);
  let baseFill = '';
  let stripes = [];
  let texture = '';
  let borderLine = '';
  if (kind === 'faso-bleu-indigo') {
    stripes = ribbonCycleLines([
      [10, '#2563eb'], [1.6, '#1d4ed8'], [9.5, '#2563eb'], [1.4, '#0f172a'],
      [8, '#ffffff'], [1.6, '#0f172a'], [9.5, '#1d4ed8'], [1.4, '#0f172a'],
      [8, '#ffffff'], [1.6, '#0f172a']
    ]);
    texture = `<rect width="100" height="100" fill="url(#rbt-${kind}-${corner})"/>`;
  } else if (kind === 'faso-blanc-rouge') {
    baseFill = '#ffffff';
    stripes = ribbonCycleLines([
      [1.3, '#111827'], [1.7, null], [1.8, '#b91c1c'], [1.7, null], [1.3, '#111827'],
      [13, null]
    ]);
    for (let start = -120; start < 140; start += 20.8) {
      const offset = start + 14.3;
      stripes.push(`<line x1="${offset}" y1="0" x2="${offset + 100}" y2="100" stroke="#111827" stroke-width="2.6" stroke-dasharray="1.4 2.2"/>`);
    }
    borderLine = `<polyline points="100,0 0,100" fill="none" stroke="#e5e7eb" stroke-width="2.4"/>`;
  } else if (kind === 'faso-chocolat') {
    baseFill = '#fafaf9';
    stripes = ribbonCycleLines([
      [2.2, '#451a03'], [4, null], [1, '#292524'], [3.5, null], [1.4, '#451a03'], [3.5, null],
      [1, '#292524'], [3.5, null], [1.4, '#451a03'], [3.5, null], [1, '#292524'], [3.5, null]
    ]);
  } else if (kind === 'faso-bordeaux-or') {
    baseFill = '#7f1d1d';
    stripes = ribbonCycleLines([
      [7, '#e7c697'], [8, null], [4, '#ffffff'], [3, null], [4, '#ffffff'], [8, null],
      [7, '#e7c697'], [11, null]
    ]);
  } else {
    const colors = ['#1e3a8a', '#2563eb', '#007A3D', '#eab308', '#ffffff'];
    let index = 0;
    for (let c = -96; c <= 96; c += 9) {
      stripes.push(`<line x1="${c}" y1="0" x2="${c + 100}" y2="100" stroke="${colors[index % colors.length]}" stroke-width="5"/>`);
      index += 1;
    }
  }
  const transform = corner === 'tr' ? 'scaleX(-1)' : (corner === 'br' ? 'scale(-1,-1)' : (corner === 'bl' ? 'scaleY(-1)' : 'none'));
  const pos = corner === 'tr' ? 'top:0;right:0' : (corner === 'br' ? 'bottom:0;right:0' : (corner === 'bl' ? 'bottom:0;left:0' : 'top:0;left:0'));
  const uid = `rbc-${kind}-${corner}`;
  const weaveDef = kind === 'faso-bleu-indigo'
    ? `<pattern id="rbt-${kind}-${corner}" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0,1 l2.2,0 M0,3.2 l1.2,0 M2.4,4.4 l1.6,0" stroke="#bfdbfe" stroke-width="0.55" opacity="0.6"/><path d="M1,4 l0,0.8 M3.6,0.2 l0,1" stroke="#1e3a8a" stroke-width="0.8" opacity="0.5"/></pattern>`
    : '';
  return `<svg viewBox="0 0 100 100" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" style="position:absolute;${pos};width:11mm;height:11mm;pointer-events:none;z-index:2;transform:${transform};transform-origin:center"><defs><clipPath id="${uid}"><polygon points="0,0 100,0 0,100"/></clipPath>${weaveDef}</defs><g clip-path="url(#${uid})">${baseFill ? `<rect width="100" height="100" fill="${baseFill}"/>` : ''}${stripes.join('')}${texture}${borderLine}</g></svg>`;
}

/** Filigrane discret en ondes fines pastel. */
function fasoWatermarkSVG() {
  const cols = ['#5B5CE6', '#2563EB', '#10B981', '#F59E0B'];
  const waves = [];
  for (let y = 10, i = 0; y < 200; y += 13, i += 1) {
    waves.push(`<path d="M0,${y} q40,-7 80,0 t80,0 t80,0 t80,0" fill="none" stroke="${cols[i % cols.length]}" stroke-width="1.4"/>`);
  }
  return `<svg viewBox="0 0 320 200" preserveAspectRatio="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.07;pointer-events:none;z-index:0">${waves.join('')}</svg>`;
}

function renderCarteFasoDanFaniHTML({ student, schoolName, schoolYear, stampHTML, signatureUrl, directorTitle, directorName = '', cebNom, model = 'faso-emeraude' }) {
  const parts = studentNameParts(student || {});
  const nom = cleanValue(student?.nom || parts.nom).toUpperCase();
  const prenom = cleanValue(student?.prenom ?? parts.prenom);
  const dob = formatCardDate(student?.date_naissance);
  const lieu = cleanValue(student?.lieu_naissance);
  const pv = cleanValue(student?.numero_pv);
  const sexeLabel = studentSexeLabel(student);
  const studentSignature = String(student?.signature_eleve || '').trim();
  const pNom = String(student?.personne_prevenir_nom || '').trim();
  const pTel = String(student?.personne_prevenir_tel || student?.contact_urgence || '').trim();
  const contactDisplay = pNom || pTel ? `${pNom || '—'}${pTel ? ' — ' + pTel : ''}` : '—';
  const photo = String(student?.photo_url || '').trim();
  const photoInner = photo
    ? `<img src="${esc(photo)}" alt="Photo de l'élève" style="width:100%;height:100%;object-fit:cover;display:block;border:0">`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:18pt;background:#f1f5f9">👤</div>`;
  const cebClean = cleanCebName(cebNom);
  const schoolLabel = cleanValue(schoolName);
  const cebLine = cebClean ? `CIRCONSCRIPTION D'ÉDUCATION DE BASE DE ${cebClean}` : "CIRCONSCRIPTION D'ÉDUCATION DE BASE";
  const cebFontSize = cebLine.length > 70 ? 7.2 : (cebLine.length > 55 ? 8.2 : 9.4);
  const schoolFontSize = schoolLabel.length > 45 ? 4.2 : (schoolLabel.length > 30 ? 4.6 : 5);
  const config = getModelConfig(model);
  const stampBlock = directorStampBlockHTML(stampHTML, signatureUrl);
  const infoLine = (label, value) => `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong style="font-weight:600;color:#1e293b">${label}</strong> <span style="font-weight:900;color:#000000">${value}</span></div>`;
  return `
    <div class="carte-scolaire carte-faso-dan-fani" style="position:relative;width:85.6mm;height:54mm;box-sizing:border-box;overflow:hidden;border-radius:10px;border:1.5px solid ${config.trimColor};background:#fcfdfb;display:flex;flex-direction:column;font-family:Arial,Helvetica,sans-serif;color:#0f172a;break-inside:avoid;page-break-inside:avoid">
      ${fasoWatermarkSVG()}
      ${cornerRibbonSVG('tl', model)}${cornerRibbonSVG('tr', model)}${cornerRibbonSVG('bl', model)}${cornerRibbonSVG('br', model)}
      <div class="carte-top-republic" style="position:relative;z-index:3;flex:0 0 8.6mm;height:8.6mm;display:flex;align-items:center;justify-content:center;gap:10px;padding:0.2mm 2.4mm 0;box-sizing:border-box">
        ${burkinaFlagSVG()}
        <div style="text-align:center;line-height:1.08;flex:0 1 auto;min-width:0">
          <div style="font-size:6.4pt;font-weight:900;color:#000;letter-spacing:0.2pt;white-space:nowrap">BURKINA FASO</div>
          <div style="font-size:4.1pt;font-weight:700;font-style:italic;color:#000;white-space:nowrap">La Patrie ou la Mort, Nous Vaincrons</div>
        </div>
        <img class="carte-armoiries-img" src="/armoire.jpeg" alt="Armoiries du Burkina Faso" style="display:block;height:32px;width:auto;object-fit:contain;flex:0 0 auto">
      </div>
      <div class="carte-fdf-band" style="position:relative;z-index:3;flex:0 0 8.8mm;height:8.8mm;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${config.bandBackground}${config.bandExtra};border-bottom-left-radius:16px;border-bottom-right-radius:16px;box-sizing:border-box;line-height:1.1;padding:0.2mm 1.5mm 0.3mm;overflow:hidden;margin:0 0.6mm">
        <div style="font-size:${cebFontSize}px;font-weight:800;color:#ffffff;letter-spacing:0.1pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;line-height:1.25;text-transform:uppercase;margin-top:-1px;margin-bottom:4px">${esc(cebLine)}</div>
        <div style="font-size:8.8px;font-weight:800;color:#ffffff;letter-spacing:0.4pt;white-space:nowrap;line-height:1.12;margin-bottom:2px">CARTE D'IDENTITÉ SCOLAIRE</div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;font-size:${schoolFontSize}pt;font-weight:800;color:${config.bandSubColor};line-height:1.15">
          <span style="font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1 1 auto;min-width:0">École : ${esc(schoolLabel)}</span>
          <span style="font-weight:800;white-space:nowrap;flex:0 0 auto">Année Scolaire : ${esc(cleanValue(schoolYear))}</span>
        </div>
      </div>
      <div style="position:relative;z-index:3;flex:1 1 auto;min-height:0;display:flex;gap:2.2mm;padding:0.8mm 2.4mm 0.3mm;box-sizing:border-box;overflow:hidden">
          <div style="flex:0 0 30%;max-width:30%;display:flex;flex-direction:column;align-items:center">
            <div style="width:100%;max-width:17mm;height:15.6mm;box-sizing:border-box;border-radius:8px;border:1px solid #94a3b8;overflow:hidden;background:#f1f5f9">${photoInner}</div>
            <div style="margin-top:0.6mm;background:${config.badgeBackground}${config.badgeExtra};color:#fff;font-size:5.5pt;font-weight:800;text-align:center;border-radius:999px;padding:0.5mm 2.4mm;line-height:1.05;white-space:nowrap">Classe : CM2</div>
          </div>
          <div style="flex:1 1 70%;min-width:0;font-size:5.8pt;line-height:1.28;display:flex;flex-direction:column;justify-content:flex-start;overflow:hidden;color:#000">
            ${infoLine('Nom :', esc(nom))}
            ${infoLine('Prénom(s) :', esc(prenom))}
            ${infoLine('Né(e) le :', esc(dob) + ' à ' + esc(lieu))}
            ${infoLine('Sexe :', esc(sexeLabel))}
            ${infoLine('N° PV :', esc(pv))}
            <div style="margin-top:0.8mm;padding-top:0.6mm;border-top:0.2mm solid #94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
              <strong style="font-weight:600;color:#1e293b">Contact personne à prévenir :</strong>
              <span style="font-weight:900;color:#000000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(contactDisplay)}</span>
            </div>
          </div>
        </div>
        <div class="carte-footer" style="position:relative;z-index:3;flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;gap:2mm;padding:0.2mm 2.4mm 4px;box-sizing:border-box">
          <div style="flex:1 1 50%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0;text-align:center">
            <div style="font-size:4.6pt;font-weight:800;color:#0f172a;line-height:1.1;white-space:nowrap;text-decoration:underline;text-underline-offset:0.4mm">Signature du titulaire</div>
            <div style="width:100%;max-width:24mm;height:6mm;margin-top:0.5mm;display:flex;align-items:center;justify-content:center">
              ${studentSignature
                ? `<img class="carte-signature-eleve" src="${esc(studentSignature)}" alt="Signature de l'élève" style="max-width:24mm;max-height:6mm;width:auto;height:auto;object-fit:contain;display:block">`
                : `<div style="width:100%;height:4mm;border-bottom:0.25mm solid #475569"></div>`}
            </div>
          </div>
          <div style="flex:1 1 50%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0;text-align:center">
            <div style="font-size:4.8pt;font-weight:800;color:#0f172a;line-height:1.1;white-space:nowrap;text-decoration:underline;text-underline-offset:0.4mm">${esc(directorTitle || 'Le Directeur')}</div>
          ${stampBlock}
          ${directorName ? `<div style="font-size:4.6pt;font-weight:800;color:#0f172a;line-height:1.15;margin-top:0.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%">${esc(directorName)}</div>` : ''}
        </div>
      </div>
      <div style="position:absolute;left:0;right:0;bottom:0;height:1.1mm;background:${config.bottomBarColor};z-index:4"></div>
    </div>`;
}

/** Cachet rond à gauche + signature manuscrite du Directeur/Directrice à droite,
 *  effleurant le bord droit du cachet sans masquer les mots centraux. */
function directorStampBlockHTML(stampHTML, signatureUrl) {
  const stamp = stampHTML
    ? `<div class="carte-stamp-sign" style="position:relative;flex:0 0 40px;width:40px;height:40px;display:flex;align-items:center;justify-content:center;line-height:0;opacity:.95">${stampHTML}</div>`
    : '';
  const signature = signatureUrl
    ? `<img class="carte-signature carte-signature-right" src="${esc(signatureUrl)}" alt="Signature du directeur" style="display:block;width:auto;height:auto;max-height:5.4mm;max-width:17mm;object-fit:contain;flex:0 0 auto;margin-left:-1.4mm;pointer-events:none;filter:contrast(1.45) brightness(.9) drop-shadow(0 0 0.3px #1e3a8a)">`
    : '';
  if (!stamp && !signature) return '';
  return `<div class="carte-stamp-row" style="display:flex;flex-direction:row;align-items:center;justify-content:center;line-height:0">${stamp}${signature}</div>`;
}

function renderCarteCardHTML({ student, schoolName, schoolYear, stampHTML, signatureUrl, directorTitle, directorName = '', model = 'faso-emeraude', cebNom = '' }) {
  const resolvedModel = normalizeCarteModel(model);
  if (resolvedModel.startsWith('faso-')) {
    return renderCarteFasoDanFaniHTML({ student, schoolName, schoolYear, stampHTML, signatureUrl, directorTitle, directorName, cebNom, model: resolvedModel });
  }
  const config = getModelConfig(resolvedModel);
  const parts = studentNameParts(student || {});
  const nom = cleanValue(student?.nom || parts.nom).toUpperCase();
  const prenom = cleanValue(student?.prenom ?? parts.prenom);
  const dob = formatCardDate(student?.date_naissance);
  const lieu = cleanValue(student?.lieu_naissance);
  const pv = cleanValue(student?.numero_pv);
  const sexeLabel = studentSexeLabel(student);
  const studentSignature = String(student?.signature_eleve || '').trim();
  const prevenirNom = String(student?.personne_prevenir_nom || '').trim();
  const prevenirTel = String(student?.personne_prevenir_tel || student?.contact_urgence || '').trim();
  const prevenirDisplay = prevenirNom || prevenirTel
    ? `${prevenirNom ? prevenirNom : ''}${prevenirNom && prevenirTel ? ' — ' : ''}${prevenirTel ? 'Tél : ' + prevenirTel : ''}`.trim()
    : '—';
  const photo = String(student?.photo_url || '').trim();
  const photoInner = photo
    ? `<img src="${esc(photo)}" alt="Photo de l'élève" style="width:100%;height:100%;object-fit:cover;display:block;border:0">`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:20pt;background:#f1f5f9">👤</div>`;
  const stampWrapper = directorStampBlockHTML(stampHTML, signatureUrl);
  const bandCebLine = `CIRCONSCRIPTION D'ÉDUCATION DE BASE${cebNom ? ` DE ${String(cebNom).trim().toUpperCase()}` : ''}`;
  const bandCebFontSize = bandCebLine.length > 70 ? 6.1 : (bandCebLine.length > 55 ? 6.55 : 7.05);
  const bandSchoolFontSize = cleanValue(schoolName).length > 45 ? 4.6 : (cleanValue(schoolName).length > 30 ? 5 : 5.4);
  return `
    <div class="carte-scolaire" style="position:relative;width:85.6mm;height:54mm;box-sizing:border-box;overflow:hidden;border:0.3mm solid ${config.trimColor};border-radius:1.8mm;background:${config.bgColor};display:flex;flex-direction:column;font-family:Arial,Helvetica,sans-serif;color:#0f172a;break-inside:avoid;page-break-inside:avoid">
      <div class="carte-top-republic" style="flex:0 0 8.6mm;height:8.6mm;display:flex;align-items:center;justify-content:center;gap:10px;padding:0.4mm 1.4mm;background:${config.headerGradient};box-sizing:border-box;overflow:hidden">
        ${burkinaFlagSVG()}
        <div style="flex:0 1 auto;min-width:0;text-align:center;line-height:1.12">
          <div style="font-size:5.5pt;font-weight:800;letter-spacing:0.2pt;color:${config.headerTextColor};white-space:nowrap">BURKINA FASO</div>
          <div style="font-size:3.8pt;font-weight:700;color:${config.headerSubColor};white-space:nowrap">La Patrie ou la Mort, Nous Vaincrons</div>
          <div style="font-size:3.7pt;font-weight:700;color:${config.headerSubColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${String(cebNom || '').trim() ? `CEB DE ${esc(String(cebNom).trim().toUpperCase())}` : "CIRCONSCRIPTION D'ÉDUCATION DE BASE"}</div>
        </div>
        <img class="carte-armoiries-img" src="/armoire.jpeg" alt="Armoiries du Burkina Faso" style="display:block;height:32px;width:auto;object-fit:contain;flex:0 0 auto">
      </div>
      <div style="flex:0 0 7.8mm;height:7.8mm;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${config.bandColor};border-bottom:0.25mm solid ${config.trimColor};box-sizing:border-box;line-height:1.15;padding:0 1mm;overflow:hidden">
        <div style="font-size:${bandCebFontSize}pt;font-weight:800;color:${config.bandTextColor};letter-spacing:0.3pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;line-height:1.25;margin-top:-1px;margin-bottom:4px">${esc(bandCebLine)}</div>
        <div style="font-size:6.6pt;font-weight:800;color:#ffffff;letter-spacing:0.4pt;white-space:nowrap;line-height:1.15;margin-bottom:1.3px">CARTE D'IDENTITÉ SCOLAIRE</div>
        <div style="font-size:${bandSchoolFontSize}pt;font-weight:700;color:${config.bandSubColor};margin-top:0.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%">École : ${esc(cleanValue(schoolName))} · Année Scolaire : ${esc(cleanValue(schoolYear))}</div>
      </div>
      <div style="flex:1 1 auto;min-height:0;display:flex;gap:2mm;padding:1.2mm 2mm 0.8mm;box-sizing:border-box;overflow:hidden;background:${config.bgColor}">
        <div style="flex:0 0 16mm;width:16mm;display:flex;flex-direction:column;align-items:stretch">
          <div style="width:16mm;height:19.2mm;box-sizing:border-box;border:0.45mm solid ${config.photoBorder};border-radius:1.4mm;overflow:hidden;background:#f1f5f9">${photoInner}</div>
          <div style="margin-top:1mm;background:${config.badgeColor};color:#fff;font-size:5.4pt;font-weight:800;text-align:center;border-radius:5mm;padding:0.7mm 0;line-height:1;white-space:nowrap">Classe : CM2</div>
        </div>
        <div style="flex:1 1 auto;min-width:0;font-size:6.3pt;line-height:1.4;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>Nom :</strong> ${esc(nom)}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>Prénom(s) :</strong> ${esc(prenom)}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>Né(e) le :</strong> ${esc(dob)} à ${esc(lieu)}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>Sexe :</strong> ${esc(sexeLabel)}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>École :</strong> ${esc(cleanValue(schoolName))}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>N° PV :</strong> ${esc(pv)}</div>
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><strong>À prévenir :</strong> ${esc(prevenirDisplay)}</div>
        </div>
      </div>
      <div class="carte-footer" style="flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;border-top:0.25mm solid ${config.trimColor};padding:0.4mm 2mm 4px;box-sizing:border-box;background:${config.bgColor}">
        <div style="flex:1 1 50%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0;text-align:center">
          <div style="font-size:4.8pt;font-weight:800;color:#334155;line-height:1.1;text-align:center;text-decoration:underline;text-underline-offset:0.4mm">Signature du titulaire</div>
          <div style="width:100%;max-width:26mm;height:6mm;margin-top:0.6mm;display:flex;align-items:center;justify-content:center">
            ${studentSignature
              ? `<img class="carte-signature-eleve" src="${esc(studentSignature)}" alt="Signature de l'élève" style="max-width:26mm;max-height:6mm;width:auto;height:auto;object-fit:contain;display:block">`
              : `<div style="width:28mm;max-width:92%;height:4mm;border-bottom:0.3mm solid #475569"></div>`}
          </div>
        </div>
        <div style="flex:1 1 50%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0;text-align:center">
          <div style="font-size:5pt;font-weight:900;color:${config.accentText};line-height:1.1;text-align:center;white-space:nowrap">${esc(directorTitle || 'Le Directeur')}</div>
          ${stampWrapper}
          ${directorName ? `<div style="font-size:4.6pt;font-weight:800;color:#0f172a;line-height:1.15;margin-top:0.3mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%">${esc(directorName)}</div>` : ''}
        </div>
      </div>
    </div>`;
}

const SPECIMEN_WATERMARK_HTML = `<div class="carte-specimen-wm" aria-hidden="true">${'<span>SPÉCIMEN • APERÇU NON ACTIVÉ</span>'.repeat(7)}</div>`;

/** Modale valorisante de déblocage de l'impression / export PDF (cartes non activées). */
export function openCartesActivationModal({ schoolName = '', cebNom = '', province = '', effectif = 0 } = {}) {
  document.getElementById('cartesActivationOverlay')?.remove();
  const schoolLabel = String(schoolName || 'notre établissement').trim();
  const cebLabel = String(cebNom || 'CEB').trim();
  const provLabel = String(province || '').trim();
  const count = Number(effectif) || 0;
  const message = `Bonjour Administrateur Éduc' Nakambé, je souhaite débloquer l'export PDF / Impression des Cartes Scolaires CM2 pour notre établissement : ${schoolLabel} (${cebLabel}${provLabel ? ' — ' + provLabel : ''}) | Effectif CM2 : ${count} élèves.`;
  const waUrl = `https://wa.me/22657537666?text=${encodeURIComponent(message)}`;
  const overlay = document.createElement('div');
  overlay.id = 'cartesActivationOverlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:16000;background:rgba(15,23,42,.62);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Arial,Helvetica,sans-serif';
  overlay.innerHTML = `
    <div role="dialog" aria-modal="true" aria-label="Débloquer l'impression et l'export PDF des Cartes Scolaires" style="width:min(520px,100%);background:#fff;border-radius:18px;padding:22px 22px 18px;box-shadow:0 24px 70px rgba(0,0,0,.45);box-sizing:border-box">
      <h3 style="margin:0 0 10px;font-size:19px;line-height:1.3;color:#0f172a">🔒 Débloquer l'impression &amp; l'export PDF des Cartes Scolaires</h3>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#334155">Vos cartes sont prêtes ! Pour retirer le filigrane d'aperçu et débloquer l'export PDF et l'impression (8 cartes/page) pour votre établissement, demandez l'activation auprès de l'administrateur principal.</p>
      <div style="display:flex;flex-direction:column;gap:9px">
        <a href="${waUrl}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none;padding:12px 16px;border-radius:10px;background:#16a34a;color:#fff;font-weight:800;font-size:14.5px">📲 Demander l'activation sur WhatsApp (+226 57 53 76 66)</a>
        <button type="button" data-cartes-activation-close style="padding:10px 14px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;color:#0f172a;font-weight:700;font-size:13.5px;cursor:pointer">✕ Fermer</button>
      </div>
    </div>`;
  overlay.querySelector('[data-cartes-activation-close]')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  return overlay;
}

function renderCutCellHTML(cardHTML, locked = false) {
  const ticks = [
    'left:0;top:0;border-left:0.2mm solid #64748b;border-top:0.2mm solid #64748b',
    'right:0;top:0;border-right:0.2mm solid #64748b;border-top:0.2mm solid #64748b',
    'left:0;bottom:0;border-left:0.2mm solid #64748b;border-bottom:0.2mm solid #64748b',
    'right:0;bottom:0;border-right:0.2mm solid #64748b;border-bottom:0.2mm solid #64748b'
  ].map(style => `<span style="position:absolute;${style};width:2.2mm;height:2.2mm;box-sizing:border-box"></span>`).join('');
  return `
    <div class="carte-cut" style="position:relative;width:88.6mm;height:57.6mm;margin:auto;box-sizing:border-box;display:flex;align-items:center;justify-content:center;break-inside:avoid;page-break-inside:avoid">
      ${ticks}
      ${cardHTML}
      ${locked ? SPECIMEN_WATERMARK_HTML : ''}
    </div>`;
}

/**
 * Feuilles A4 portrait strictes : exactement 8 cartes par feuille (2 colonnes × 4 lignes).
 * Découpe exacte `list.slice(i, i + 8)` et saut de page après chaque paquet sauf la dernière feuille.
 */
export function renderCartesScolairesHTML({
  students = [],
  schoolName = '',
  schoolYear = '',
  stampHTML = '',
  signatureUrl = '',
  directorTitle = 'Le Directeur',
  directorName = '',
  model = 'faso-emeraude',
  cebNom = '',
  locked = false
} = {}) {
  const list = Array.isArray(students) ? students : [];
  const styleTag = `<style>${CARTES_SHEET_CSS}</style>`;
  if (!list.length) {
    return `<div class="cartes-sheet" style="font-family:Arial,Helvetica,sans-serif;background:#fff;color:#0f172a">${styleTag}<div class="cartes-empty" style="padding:24px;text-align:center;color:#475569;background:#fff;border:1px dashed #cbd5e1;border-radius:10px">Aucun élève CM2 inscrit pour cette école.</div></div>`;
  }
  const pages = [];
  for (let i = 0; i < list.length; i += 8) {
    pages.push(list.slice(i, i + 8));
  }
  const pagesHTML = pages.map((pageStudents, pageIndex) => {
    const isLast = pageIndex === pages.length - 1;
    const cards = pageStudents.map(student => renderCutCellHTML(renderCarteCardHTML({
      student, schoolName, schoolYear, stampHTML, signatureUrl, directorTitle, directorName, model, cebNom
    }), locked)).join('');
    const breakStyle = isLast
      ? 'page-break-after:auto;break-after:auto;'
      : 'page-break-after:always;break-after:page;';
    return `<div class="cartes-page" style="width:210mm;height:297mm;box-sizing:border-box;padding:6mm;background:#fff;overflow:hidden;${breakStyle}">
        <div class="cartes-grid" style="display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(4,1fr);gap:4mm;height:282mm;box-sizing:border-box">${cards}</div>
      </div>`;
  }).join('');
  return `<div class="cartes-sheet${locked ? ' cartes-locked' : ''}"${locked ? ' oncontextmenu="return false"' : ''} style="font-family:Arial,Helvetica,sans-serif;background:#fff;color:#0f172a">${styleTag}${pagesHTML}</div>`;
}

function resolveSheetMarkup(source) {
  if (!source) return '';
  if (typeof source === 'string') return source;
  if (source.classList && source.classList.contains('cartes-sheet')) return source.outerHTML;
  const inner = source.querySelector ? source.querySelector('.cartes-sheet') : null;
  if (inner) return inner.outerHTML;
  if (source.outerHTML) return source.outerHTML;
  return String(source);
}

async function waitForImages(root, timeoutMs = 4000) {
  const imgs = Array.from(root.querySelectorAll ? root.querySelectorAll('img') : []);
  await Promise.all(imgs.map(img => {
    if (img.complete && img.naturalWidth > 0) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, timeoutMs);
    });
  }));
}

/**
 * Impression isolée : crée un document propre (iframe dédiée) ne contenant que les
 * feuilles de cartes avec `@page { size: A4 portrait; margin: 6mm; }`.
 * Aucun bouton, menu, modale ou barre latérale n'est imprimé.
 */
export function printCartesScolaires(source) {
  const html = resolveSheetMarkup(source);
  if (!html || !/<div[^>]*class="[^"]*cartes-page/.test(html)) {
    alert('Aucun élève CM2 à imprimer pour cette école.');
    return false;
  }
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;background:#fff;';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  doc.open();
  doc.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cartes scolaires CM2</title>
<style>
html,body{margin:0 !important;padding:0 !important;background:#fff !important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
${CARTES_SHEET_CSS}
@media print {
  html,body{width:210mm;margin:0 !important;padding:0 !important}
  .cartes-sheet{position:static !important;margin:0 !important;padding:0 !important}
  .cartes-sheet .cartes-page{width:198mm;height:282mm;padding:0;margin:0;box-shadow:none;page-break-after:always;break-after:page}
  .cartes-sheet .cartes-page:last-child{page-break-after:auto;break-after:auto}
}
</style></head><body>${html}</body></html>`);
  doc.close();

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    setTimeout(() => { try { iframe.remove(); } catch (_) {} }, 500);
  };

  const triggerPrint = async () => {
    try { await waitForImages(doc, 4000); } catch (_) {}
    const win = iframe.contentWindow;
    if (!win) { cleanup(); return; }
    try {
      win.addEventListener('afterprint', cleanup, { once: true });
      win.focus();
      win.print();
      setTimeout(cleanup, 60000);
    } catch (err) {
      cleanup();
      alert('Impression impossible : ' + (err?.message || err));
    }
  };
  setTimeout(triggerPrint, 120);
  return true;
}

/**
 * Export PDF A4 portrait strict (8 cartes par page) : chaque feuille A4 est capturée
 * individuellement (mémoire légère, aucun canvas géant) puis insérée à sa propre page jsPDF.
 */
export async function exportCartesScolairesPDF(source, filename = 'cartes_identite_scolaires_cm2.pdf', options = {}) {
  const html = resolveSheetMarkup(source);
  const probe = document.createElement('div');
  probe.innerHTML = html;
  const sourcePages = Array.from(probe.querySelectorAll('.cartes-page'));
  if (!sourcePages.length) throw new Error('Aucun élève CM2 à exporter pour cette école.');

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf')
  ]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.className = 'cartes-pdf-host';
  host.style.cssText = 'position:absolute;left:-12000px;top:0;width:210mm;background:#ffffff;z-index:-1;pointer-events:none;';
  document.body.appendChild(host);

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    ${CARTES_SHEET_CSS}
    .cartes-pdf-host, .cartes-pdf-host .cartes-page{width:210mm !important;height:297mm !important;box-sizing:border-box !important;margin:0 !important;padding:0 !important;box-shadow:none !important;background:#ffffff !important;overflow:hidden !important;page-break-after:auto !important;break-after:auto !important}
    .cartes-pdf-host .cartes-page-inner{padding:6mm !important;width:210mm !important;height:297mm !important;box-sizing:border-box !important;overflow:hidden !important;background:#fff !important}
    .cartes-pdf-host .cartes-grid{height:282mm !important}
    .cartes-pdf-host .cartes-page:last-child{page-break-after:auto !important;break-after:auto !important}
  `;
  host.appendChild(styleEl);

  const pxW = Math.round(210 * 96 / 25.4);
  const pxH = Math.round(297 * 96 / 25.4);

  try {
    for (let i = 0; i < sourcePages.length; i++) {
      onProgress?.(i + 1, sourcePages.length);
      const pageBox = document.createElement('div');
      pageBox.className = 'cartes-sheet';
      pageBox.style.cssText = 'width:210mm;height:297mm;margin:0;padding:0;background:#fff;overflow:hidden;box-sizing:border-box;';
      const inner = document.createElement('div');
      inner.className = 'cartes-page-inner';
      const clonedPage = sourcePages[i].cloneNode(true);
      clonedPage.removeAttribute('style');
      clonedPage.style.cssText = 'width:100%;height:282mm;box-sizing:border-box;padding:0;margin:0;background:#fff;overflow:hidden;page-break-after:auto;break-after:auto;box-shadow:none;';
      inner.appendChild(clonedPage);
      pageBox.appendChild(inner);
      host.appendChild(pageBox);

      let canvas;
      try {
        await waitForImages(pageBox, 4000);
        canvas = await html2canvas(pageBox, {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
          windowWidth: pxW,
          width: pxW,
          height: pxH,
          scrollX: 0,
          scrollY: 0
        });
      } finally {
        pageBox.remove();
      }
      if (!canvas || !canvas.width || !canvas.height) {
        throw new Error(`La page ${i + 1} du PDF est vide.`);
      }
      if (i > 0) pdf.addPage('a4', 'portrait');
      const image = canvas.toDataURL('image/jpeg', 0.94);
      pdf.addImage(image, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      canvas.width = 0;
      canvas.height = 0;
    }
    if (options.returnBlob) return pdf.output('blob');
    const safeName = String(filename || 'cartes_identite_scolaires_cm2.pdf').replace(/[^\w.-]+/g, '_');
    pdf.save(safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`);
  } finally {
    host.remove();
  }
}

/**
 * Fenêtre d'aperçu dédiée aux cartes : affiche uniquement les feuilles A4 et propose
 * Imprimer / Exporter PDF / Fermer (+ changement de modèle en direct).
 */
export function openCartesScolairesApercu({ getHTML, model = 'faso-emeraude', onModelChange, onPrint, onExportPDF } = {}) {
  document.getElementById('cartesApercuOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'cartesApercuOverlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:15000;background:rgba(15,23,42,.62);display:flex;flex-direction:column;font-family:Arial,Helvetica,sans-serif';

  const modelOptions = CARTE_MODEL_OPTIONS.map(o => `<option value="${o.value}"${o.value === model ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  overlay.innerHTML = `
    <div style="flex:0 0 auto;background:#fff;border-bottom:1px solid #cbd5e1;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <strong style="font-size:15px;color:#0f172a">👁️ Aperçu — Cartes scolaires CM2</strong>
        <select data-apercu-model style="padding:7px 10px;border:1px solid #94a3b8;border-radius:8px;font-weight:700;font-size:13px;background:#f8fafc;color:#0f172a">${modelOptions}</select>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" data-apercu-print style="padding:9px 14px;border:0;border-radius:8px;background:#1d4ed8;color:#fff;font-weight:700;cursor:pointer">🖨️ Imprimer</button>
        <button type="button" data-apercu-pdf style="padding:9px 14px;border:0;border-radius:8px;background:#047857;color:#fff;font-weight:700;cursor:pointer">📥 Exporter PDF</button>
        <button type="button" data-apercu-close style="padding:9px 14px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;font-weight:700;cursor:pointer">✕ Fermer</button>
      </div>
    </div>
    <div data-apercu-body style="flex:1 1 auto;overflow:auto;padding:18px 10px;background:#e2e8f0"></div>`;

  const body = overlay.querySelector('[data-apercu-body]');
  const refreshBody = () => { body.innerHTML = typeof getHTML === 'function' ? getHTML() : ''; };
  refreshBody();

  const close = () => {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);

  overlay.querySelector('[data-apercu-close]').addEventListener('click', close);
  overlay.querySelector('[data-apercu-model]').addEventListener('change', (e) => {
    if (typeof onModelChange === 'function') onModelChange(e.target.value);
    refreshBody();
  });
  overlay.querySelector('[data-apercu-print]').addEventListener('click', () => {
    if (typeof onPrint === 'function') onPrint();
  });
  const pdfBtn = overlay.querySelector('[data-apercu-pdf]');
  pdfBtn.addEventListener('click', async () => {
    if (typeof onExportPDF !== 'function') return;
    const original = pdfBtn.textContent;
    pdfBtn.disabled = true;
    try { await onExportPDF((done, total) => { pdfBtn.textContent = `Création PDF… ${done}/${total}`; }); }
    catch (err) { alert('Erreur lors de la création du PDF : ' + (err?.message || err)); }
    finally { pdfBtn.disabled = false; pdfBtn.textContent = original; }
  });

  document.body.appendChild(overlay);
  return { close, refresh: refreshBody, element: overlay };
}

/** Mise à jour Supabase tolérante aux colonnes absentes (schéma variable selon écoles). */
async function updateStudentResilient(supabase, studentId, payload) {
  const body = { ...payload };
  const dropped = [];
  for (let attempt = 0; attempt < 15; attempt++) {
    const { data, error } = await supabase.from('students').update(body).eq('id', studentId).select('*').maybeSingle();
    if (!error) return { saved: data || { ...body, id: studentId }, applied: body, dropped };
    const msg = `${error.code || ''} ${error.message || ''} ${error.details || ''}`;
    const match = /Could not find the '([^']+)' column/i.exec(msg)
      || /column\s+"?([a-zA-Z0-9_]+)"?\s+(?:does not exist|of)/i.exec(msg);
    const missingCol = match ? match[1] : '';
    if (missingCol && Object.prototype.hasOwnProperty.call(body, missingCol)) {
      dropped.push(missingCol);
      delete body[missingCol];
      continue;
    }
    if ((/PGRST204|42703/.test(msg)) && /contact_urgence/.test(msg) && 'contact_urgence' in body) {
      dropped.push('contact_urgence');
      delete body.contact_urgence;
      continue;
    }
    throw error;
  }
  const { data, error } = await supabase.from('students').update(body).eq('id', studentId).select('*').maybeSingle();
  if (error) throw error;
  return { saved: data || { ...body, id: studentId }, applied: body, dropped };
}

/** UPDATE dédié de public.students.signature_eleve ; signale explicitement une colonne SQL absente. */
async function saveStudentSignatureToSupabase(supabase, studentId, value) {
  if (!supabase || studentId == null) return { ok: false, error: null, missingColumn: false };
  try {
    const { error } = await supabase
      .from('students')
      .update({ signature_eleve: value || null })
      .eq('id', studentId);
    if (!error) return { ok: true, error: null, missingColumn: false };
    const msg = `${error.code || ''} ${error.message || ''} ${error.details || ''}`;
    return { ok: false, error, missingColumn: /signature_eleve/.test(msg) || /PGRST204|42703/.test(msg) };
  } catch (error) {
    return { ok: false, error, missingColumn: false };
  }
}

/**
 * Vue « 🪪 Cartes scolaires » partagée et identique pour Titulaire/Co-titulaire CM2,
 * Directeur et Super Admin : sélecteur des 5 modèles en direct, grille complétable
 * (photo caméra/galerie + infos), Aperçu / Imprimer / Exporter PDF en 8 cartes/page A4.
 */
export function mountCartesScolairesManager(container, options = {}) {
  if (!container) return null;
  const {
    supabase,
    schools = [],
    profile = null,
    cebNom = '',
    allowSchoolPicker = false,
    canEditPhotos = true,
    onSchoolChange = null,
    state = null
  } = options;
  let currentSchoolId = String(options.schoolId || (allowSchoolPicker && schools[0]?.id) || '');
  let schoolList = Array.isArray(schools) ? schools.slice() : [];
  let initialYear = String(options.year || '').trim();
  let model = 'faso-emeraude';
  let data = null;
  let loading = false;
  let loadSeq = 0;
  let photoFields = [];
  let observers = [];
  const signaturePads = new Map();
  const lastSavedPhoto = {};
  let liveRefreshTimer = null;

  function disconnectObservers() {
    observers.forEach(o => { try { o.disconnect(); } catch (_) {} });
    observers = [];
    signaturePads.clear();
  }

  function printedYear() {
    return (container.querySelector('[data-csm-year]')?.value || initialYear || defaultSchoolYear()).trim();
  }

  function isSuperAdminUser() {
    const roles = [profile?.role, profile?.real_role].map(r => String(r || '').trim().toLowerCase());
    return roles.includes('super_admin');
  }

  /** Filigrane + verrouillage impression/PDF tant que l'école n'a pas l'option active (jamais pour le Super Admin). */
  function cartesLocked() {
    return !isSuperAdminUser() && data?.cartesCm2Active !== true;
  }

  function activationInfo() {
    const school = data?.school || {};
    const schoolName = data?.schoolName || school.name || school.nom || schoolList.find(s => String(s.id) === String(currentSchoolId))?.name || '';
    const cebNom = data?.cebNom || school.ceb_nom || school.ceb || profile?.ceb_nom || profile?.ceb || '';
    const province = school.province || school.province_nom || profile?.province || profile?.province_nom || '';
    return { schoolName, cebNom, province, effectif: data?.students?.length || 0 };
  }

  function openLockedModal() {
    openCartesActivationModal(activationInfo());
  }

  function sheetsHTML() {
    if (!data) return '';
    return renderCartesScolairesHTML({
      students: data.students || [],
      schoolName: data.schoolName || '',
      schoolYear: printedYear(),
      stampHTML: data.stampHTML || '',
      signatureUrl: data.signatureUrl || '',
      directorTitle: data.directorTitle || 'Le Directeur',
      directorName: data.directorName || '',
      model,
      cebNom: data.cebNom || '',
      locked: cartesLocked()
    });
  }

  function renderHeroPreview() {
    const hero = container.querySelector('[data-csm-hero]');
    if (!hero || !data) return;
    const locked = cartesLocked();
    const sampleStudent = (data.students && data.students.find(s => s.photo_url)) || (data.students && data.students[0]) || {
      nom: 'OUÉDRAOGO', prenom: 'Awa', date_naissance: '2016-04-12', lieu_naissance: '', numero_pv: 'CM2-001', sexe: 'F'
    };
    hero.innerHTML = `
      <div style="flex:1 1 300px;min-width:260px">
        <div style="font-weight:800;color:#0f172a;font-size:14px;margin-bottom:4px">${esc(carteModelLabel(model))}</div>
        <p style="margin:0 0 10px;font-size:12px;color:#475569;line-height:1.45">Modèle appliqué en direct sur toutes les cartes CM2 ci-dessous. Cartes de format officiel 85,6 × 54 mm, disposées à raison de <strong>8 cartes par feuille A4 portrait</strong> avec repères de découpe.</p>
        ${locked ? `<div style="margin:0 0 10px;padding:8px 10px;border-radius:9px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:12px;font-weight:700;line-height:1.4">🔒 Aperçu verrouillé (option Cartes CM2 non activée) : filigrane « SPÉCIMEN » actif, impression et export PDF bloqués.</div>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${CARTE_MODEL_OPTIONS.map(o => `<button type="button" data-csm-quick-model="${o.value}" style="padding:7px 11px;border-radius:8px;border:2px solid ${o.value === model ? '#1d4ed8' : '#cbd5e1'};background:${o.value === model ? '#eff6ff' : '#fff'};color:#0f172a;font-weight:700;font-size:12px;cursor:pointer">${esc(o.label.split(' — ')[0])}</button>`).join('')}
        </div>
      </div>
      <div style="flex:1 1 360px;display:flex;justify-content:center;align-items:center;padding:12px;background:#f1f5f9;border-radius:10px;overflow-x:auto">
        <div${locked ? ' oncontextmenu="return false" class="carte-hero-locked"' : ''} style="position:relative;transform:scale(1.18);transform-origin:center;padding:12px">${renderCarteCardHTML({
          student: sampleStudent,
          schoolName: data.schoolName,
          schoolYear: printedYear(),
          stampHTML: data.stampHTML,
          signatureUrl: data.signatureUrl,
          directorTitle: data.directorTitle,
          directorName: data.directorName || '',
          model,
          cebNom: data.cebNom
        })}${locked ? SPECIMEN_WATERMARK_HTML : ''}</div>
      </div>`;
  }

  function renderSheets() {
    const sheetsHost = container.querySelector('[data-csm-sheets]');
    if (!sheetsHost) return;
    sheetsHost.innerHTML = sheetsHTML();
    const count = data?.students?.length || 0;
    const pagesCount = count ? Math.ceil(count / 8) : 0;
    const summary = container.querySelector('[data-csm-summary]');
    if (summary) {
      summary.textContent = loading
        ? 'Chargement…'
        : `${count} élève${count > 1 ? 's' : ''} CM2 · ${pagesCount} feuille${pagesCount > 1 ? 's' : ''} A4 portrait (8 cartes par page max)`;
    }
    renderHeroPreview();
  }

  function fieldInputHTML(sid, field, label, value, type = 'text', placeholder = '') {
    return `<label style="display:flex;flex-direction:column;gap:3px;font-size:11.5px;font-weight:700;color:#334155">${esc(label)}
      <input type="${type}" data-csm-field="${field}" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:7px;font-size:12.5px;font-weight:500;color:#0f172a;background:#fff">
    </label>`;
  }

  function fieldSelectHTML(sid, field, label, options, value) {
    return `<label style="display:flex;flex-direction:column;gap:3px;font-size:11.5px;font-weight:700;color:#334155">${esc(label)}
      <select data-csm-field="${field}" style="width:100%;box-sizing:border-box;padding:6px 8px;min-height:34px;border:1px solid #cbd5e1;border-radius:7px;font-size:12.5px;font-weight:500;color:#0f172a;background:#fff">
        ${options.map(o => `<option value="${esc(o.value)}"${String(o.value) === String(value || '') ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
      </select>
    </label>`;
  }

  function renderEditors() {
    disconnectObservers();
    photoFields = [];
    const host = container.querySelector('[data-csm-editors]');
    if (!host) return;
    const students = hydrateStudentSignatures(data?.students || [], state);
    if (data) data.students = students;
    if (!students.length) {
      host.innerHTML = `<div style="padding:16px;border:1px dashed #cbd5e1;border-radius:10px;background:#f8fafc;color:#475569;text-align:center">Aucun élève CM2 trouvé dans cette école. Vérifiez l'inscription des élèves dans une classe de niveau <strong>CM2</strong>.</div>`;
      return;
    }
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <strong style="font-size:14px;color:#0f172a">👥 Élèves inscrits en CM2 — photos &amp; informations des cartes</strong>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:12px;color:#475569">Les photos choisies sont enregistrées automatiquement.</span>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px">
        ${students.map((s, idx) => {
          const id = String(s.id);
          const dob = String(s.date_naissance || '').slice(0, 10);
          const prenom = s.prenom || studentNameParts(s).prenom || '';
          const nom = s.nom || studentNameParts(s).nom || '';
          const sexeValue = normalizeStudentSexe(s.sexe || s.gender);
          const signatureValue = String(s.signature_eleve || '').trim();
          return `<div data-csm-student="${esc(id)}" style="border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;padding:12px;box-shadow:0 1px 4px rgba(15,23,42,.05);display:flex;flex-direction:column;gap:8px">
            <div style="font-weight:800;color:#0f172a;font-size:13.5px" data-csm-card-title>${esc(nom)} ${esc(prenom)}</div>
            ${canEditPhotos ? studentPhotoFieldHTML({
              photoUrl: s.photo_url || '',
              inputId: `csm_photo_${id}`,
              buttonId: `csm_pbtn_${id}`,
              previewId: `csm_prev_${id}`
            }) : ''}
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px">
              ${fieldInputHTML(id, 'nom', 'Nom', nom)}
              ${fieldInputHTML(id, 'prenom', 'Prénom(s)', prenom)}
              ${fieldSelectHTML(id, 'sexe', 'Sexe', [{ value: '', label: '— Choisir —' }, { value: 'M', label: 'Masculin' }, { value: 'F', label: 'Féminin' }], sexeValue)}
              ${fieldInputHTML(id, 'date_naissance', 'Date de naissance', dob, 'date')}
              ${fieldInputHTML(id, 'lieu_naissance', 'Lieu de naissance', s.lieu_naissance || '', 'text', 'Ex. Tenkodogo')}
              ${fieldInputHTML(id, 'numero_pv', "N° PV (procès-verbal)", s.numero_pv || '')}
              ${fieldInputHTML(id, 'matricule', 'Matricule (optionnel)', s.matricule || '')}
              ${fieldInputHTML(id, 'personne_prevenir_nom', 'Personne à prévenir (nom)', s.personne_prevenir_nom || '')}
              ${fieldInputHTML(id, 'personne_prevenir_tel', 'Téléphone à prévenir', s.personne_prevenir_tel || '', 'tel')}
            </div>
            <div style="display:flex;flex-direction:column;gap:4px">
              <div style="font-size:11.5px;font-weight:700;color:#334155">✍️ Signature de l'élève (titulaire de la carte)</div>
              <div style="position:relative;height:80px;max-width:220px;border:1px dashed #94a3b8;border-radius:8px;background:#fff;overflow:hidden">
                <canvas data-csm-sigpad="${esc(id)}" width="220" height="80" aria-label="Signature tactile de l'élève" style="display:block;width:100%;max-width:220px;height:80px;touch-action:none;cursor:crosshair;user-select:none;-webkit-user-select:none"></canvas>
              </div>
              <input type="hidden" data-csm-signature="${esc(id)}" value="${esc(signatureValue)}">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px">
                <button type="button" data-csm-sigclear="${esc(id)}" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:7px;background:#f8fafc;color:#0f172a;font-weight:700;font-size:11.5px;cursor:pointer">🗑️ Effacer</button>
                <button type="button" data-csm-sigsave="${esc(id)}" style="padding:6px 10px;border:0;border-radius:7px;background:#1d4ed8;color:#fff;font-weight:700;font-size:11.5px;cursor:pointer">✍️ Enregistrer la signature</button>
                <span style="font-size:11px;color:#64748b">Signez, puis enregistrez la signature.</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:2px">
              <button type="button" data-csm-nav="prev" style="padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;font-weight:700;font-size:12px;cursor:pointer" ${idx === 0 ? 'disabled' : ''}>← Élève précédent</button>
              <button type="button" data-csm-save="${esc(id)}" style="padding:8px 14px;border:0;border-radius:8px;background:#1d4ed8;color:#fff;font-weight:700;font-size:12.5px;cursor:pointer">💾 Enregistrer la carte</button>
              <span data-csm-status style="font-size:12px;font-weight:700;color:#475569"></span>
              <button type="button" data-csm-nav="next" style="padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;font-weight:700;font-size:12px;cursor:pointer" ${idx === students.length - 1 ? 'disabled' : ''}>Élève suivant →</button>
            </div>
          </div>`;
        }).join('')}
      </div>`;

    students.forEach(s => {
      const id = String(s.id);
      lastSavedPhoto[id] = String(s.photo_url || '').trim();
      const pad = setupStudentSignaturePad(host, {
        studentId: id,
        existingUrl: s.signature_eleve || getCachedStudentSignature(id),
        onDrawn: value => {
          // Miroir immédiat : le tracé n'est jamais perdu en quittant la vue.
          syncStudentSignatureCache(s, value || '', state);
          scheduleLiveRefresh();
        }
      });
      if (pad) signaturePads.set(id, pad);
      if (!canEditPhotos) return;
      const previewId = `csm_prev_${id}`;
      const inputId = `csm_photo_${id}`;
      setupStudentPhotoField(host, {
        inputId,
        buttonId: `csm_pbtn_${id}`,
        previewId
      });
      const previewEl = host.querySelector('#' + previewId);
      const inputEl = host.querySelector('#' + inputId);
      if (previewEl && inputEl && typeof MutationObserver !== 'undefined') {
        let photoTimer = null;
        const obs = new MutationObserver(() => {
          if (!previewEl.isConnected) { obs.disconnect(); return; }
          clearTimeout(photoTimer);
          photoTimer = setTimeout(async () => {
            if (!inputEl.isConnected) return;
            const nextPhoto = String(inputEl.value || '').trim();
            if (nextPhoto === (lastSavedPhoto[id] || '')) return;
            lastSavedPhoto[id] = nextPhoto;
            try {
              await updateStudentResilient(supabase, s.id, { photo_url: nextPhoto || null });
              s.photo_url = nextPhoto;
              try { invalidateTable('students'); } catch (_) {}
              const statusEl = host.querySelector(`[data-csm-student="${id}"] [data-csm-status]`);
              if (statusEl) {
                statusEl.style.color = '#15803d';
                statusEl.textContent = '📷 Photo enregistrée';
                setTimeout(() => { if (statusEl.isConnected && statusEl.textContent === '📷 Photo enregistrée') statusEl.textContent = ''; }, 3000);
              }
              renderSheets();
            } catch (err) {
              const statusEl = host.querySelector(`[data-csm-student="${id}"] [data-csm-status]`);
              if (statusEl) { statusEl.style.color = '#dc2626'; statusEl.textContent = '⚠️ Échec sauvegarde photo'; }
              console.warn('Sauvegarde photo impossible :', err);
            }
          }, 250);
        });
        obs.observe(previewEl, { childList: true, subtree: true });
        observers.push(obs);
      }
    });
  }

  function setStatus(text, isError = false) {
    const el = container.querySelector('[data-csm-global-status]');
    if (!el) return;
    el.textContent = text || '';
    el.style.color = isError ? '#dc2626' : '#15803d';
  }

  async function applyModel(nextModel, { save = true } = {}) {
    model = normalizeCarteModel(nextModel);
    const select = container.querySelector('[data-csm-model]');
    if (select && select.value !== model) select.value = model;
    try { if (currentSchoolId) localStorage.setItem(`educ_carte_model_${currentSchoolId}`, model); } catch (_) {}
    renderSheets();
    if (save && supabase && currentSchoolId) {
      try { await supabase.from('schools').update({ carte_model: model }).eq('id', currentSchoolId); } catch (_) {}
    }
  }

  function scheduleLiveRefresh() {
    clearTimeout(liveRefreshTimer);
    liveRefreshTimer = setTimeout(() => { if (container.isConnected && !loading) renderSheets(); }, 220);
  }

  async function collectStudentPayload(cardEl) {
    const value = (field) => String(cardEl.querySelector(`[data-csm-field="${field}"]`)?.value || '').trim();
    const nom = value('nom');
    const prenom = value('prenom');
    const pNom = value('personne_prevenir_nom');
    const pTel = value('personne_prevenir_tel');
    const photoInput = cardEl.querySelector('input[type="hidden"][id^="csm_photo_"]');
    const photo = String(photoInput?.value || '').trim();
    const studentKey = String((cardEl.closest('[data-csm-student]') || cardEl).dataset?.csmStudent || '');
    // Recapture systématiquement le canvas au moment de l'Enregistrer (et dès mouseup/touchend).
    const capturedSignature = signaturePads.get(studentKey)?.capture() || '';
    const signatureInput = cardEl.querySelector('[data-csm-signature]');
    const signature = String(capturedSignature || signatureInput?.value || '').trim();
    const sexe = normalizeStudentSexe(value('sexe'));
    return {
      nom,
      prenom,
      full_name: [nom, prenom].filter(Boolean).join(' '),
      sexe: sexe || null,
      gender: sexe || null,
      date_naissance: value('date_naissance') || null,
      lieu_naissance: value('lieu_naissance') || null,
      numero_pv: value('numero_pv') || null,
      personne_prevenir_nom: pNom || null,
      personne_prevenir_tel: pTel || null,
      contact_urgence: [pNom, pTel].filter(Boolean).join(' — ') || null,
      matricule: value('matricule') || null,
      photo_url: photo || null,
      signature_eleve: signature || null
    };
  }

  async function saveStudentById(id) {
    const student = (data?.students || []).find(s => String(s.id) === String(id));
    const cardEl = container.querySelector(`[data-csm-student="${id}"]`);
    if (!student || !cardEl) return false;
    const statusEl = cardEl.querySelector('[data-csm-status]');
    const btn = cardEl.querySelector('[data-csm-save]');
    const btnNext = cardEl.querySelector('[data-csm-save-next]');
    if (statusEl) { statusEl.style.color = '#1d4ed8'; statusEl.textContent = '⏳ Enregistrement en cours...'; }
    if (btn) btn.disabled = true;
    if (btnNext) btnNext.disabled = true;
    const flashStatus = (text, color, ms = 3000) => {
      if (!statusEl) return;
      statusEl.style.color = color;
      statusEl.textContent = text;
      setTimeout(() => { if (statusEl.isConnected && statusEl.textContent === text) statusEl.textContent = ''; }, ms);
    };
    try {
      const payload = await collectStudentPayload(cardEl);
      const signatureValue = String(payload.signature_eleve || '').trim();
      let signatureLocalOnly = false;
      let signatureSyncError = null;
      try {
        const { applied, dropped } = await updateStudentResilient(supabase, student.id, payload);
        Object.assign(student, applied);
        // UPDATE dédié de public.students.signature_eleve (UPDATE students SET ... WHERE id = ...).
        if (signatureValue && dropped.includes('signature_eleve')) {
          const direct = await saveStudentSignatureToSupabase(supabase, student.id, signatureValue);
          if (direct.ok) student.signature_eleve = signatureValue;
          else {
            signatureLocalOnly = !!direct.missingColumn;
            signatureSyncError = direct.error;
          }
        }
      } catch (err) {
        signatureSyncError = err;
        if (signatureValue && /signature_eleve|PGRST204|42703/i.test(`${err?.code || ''} ${err?.message || ''}`)) {
          signatureLocalOnly = true;
        } else {
          throw err;
        }
      }
      // Miroir persistant : state.students + localStorage, même si la colonne SQL manque encore.
      const persistedSignature = signatureValue || String(student.signature_eleve || '').trim();
      syncStudentSignatureCache(student, persistedSignature, state);
      lastSavedPhoto[String(id)] = String(student.photo_url || '').trim();
      try { invalidateTable('students'); } catch (_) {}
      if (signatureLocalOnly) {
        console.warn('Colonne SQL public.students.signature_eleve absente : signature conservée dans le cache local (localStorage / state.students).', signatureSyncError);
        flashStatus('⚠️ Enregistré — signature conservée en local (colonne SQL signature_eleve absente)', '#b45309', 6000);
      } else if (signatureSyncError) {
        console.warn('Sauvegarde signature_eleve impossible :', signatureSyncError);
        flashStatus('⚠️ Signature conservée en local (sauvegarde SQL impossible)', '#b45309', 5000);
      } else {
        flashStatus('✅ Carte enregistrée avec succès !', '#15803d');
      }
      const titleEl = cardEl.querySelector('[data-csm-card-title]');
      if (titleEl) titleEl.textContent = [student.nom, student.prenom].filter(Boolean).join(' ');
      renderSheets();
      return true;
    } catch (err) {
      const captured = String(cardEl.querySelector('[data-csm-signature]')?.value || '').trim();
      if (captured) syncStudentSignatureCache(student, captured, state);
      flashStatus('⚠️ ' + (err?.message || 'Erreur'), '#dc2626', 5000);
      return false;
    } finally {
      if (btn) btn.disabled = false;
      if (btnNext) btnNext.disabled = false;
    }
  }

  async function load() {
    const seq = ++loadSeq;
    loading = true;
    data = null;
    disconnectObservers();
    const sheetsHost = container.querySelector('[data-csm-sheets]');
    const editorsHost = container.querySelector('[data-csm-editors]');
    if (sheetsHost) sheetsHost.innerHTML = `<div style="padding:24px;text-align:center;color:#475569;background:#fff;border-radius:10px">Chargement des cartes CM2…</div>`;
    if (editorsHost) editorsHost.innerHTML = '';
    renderSheets();
    if (!currentSchoolId) {
      loading = false;
      if (sheetsHost) sheetsHost.innerHTML = `<div style="padding:20px;background:#fff;border:1px dashed #cbd5e1;border-radius:10px;color:#475569">Veuillez sélectionner une école ci-dessus pour consulter ses cartes scolaires CM2.</div>`;
      const summary = container.querySelector('[data-csm-summary]');
      if (summary) summary.textContent = 'Sélectionnez une école';
      return;
    }
    try {
      const loaded = await loadCartesScolairesData(supabase, { schoolId: currentSchoolId, year: '', profile, cebNom, state });
      if (seq !== loadSeq || !container.isConnected) return;
      data = loaded;
      data.students = hydrateStudentSignatures(data.students, state);
      model = normalizeCarteModel(loaded.carteModel);
      const yearInput = container.querySelector('[data-csm-year]');
      if (yearInput && !yearInput.value) yearInput.value = initialYear || loaded.year || defaultSchoolYear();
      const select = container.querySelector('[data-csm-model]');
      if (select) select.value = model;
      loading = false;
      renderSheets();
      renderEditors();
    } catch (err) {
      if (seq !== loadSeq) return;
      loading = false;
      if (sheetsHost) sheetsHost.innerHTML = `<div style="padding:20px;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;color:#991b1b">Erreur de chargement : ${esc(err?.message || String(err))}</div>`;
      renderSheets();
    }
  }

  function schoolOptionsHTML() {
    const options = [];
    if (allowSchoolPicker && !currentSchoolId) options.push(`<option value="">— Choisir une école —</option>`);
    let found = false;
    schoolList.forEach(s => {
      const sid = String(s?.id || '');
      if (!sid) return;
      if (sid === String(currentSchoolId)) found = true;
      options.push(`<option value="${esc(sid)}"${sid === String(currentSchoolId) ? ' selected' : ''}>${esc(s.name || s.nom || s.school_name || sid)}</option>`);
    });
    if (currentSchoolId && !found) options.push(`<option value="${esc(currentSchoolId)}" selected>École sélectionnée</option>`);
    return options.join('');
  }

  const modelOptions = CARTE_MODEL_OPTIONS.map(o => `<option value="${o.value}">${esc(o.label)}</option>`).join('');
  container.innerHTML = `
    <div class="cartes-scolaires-manager" style="display:flex;flex-direction:column;gap:14px;font-family:Arial,Helvetica,sans-serif">
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px;box-shadow:0 2px 8px rgba(15,23,42,.04);display:flex;flex-direction:column;gap:12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div>
            <h2 style="margin:0;font-size:20px;color:#0f172a">🪪 Cartes scolaires — CM2</h2>
            <p style="margin:4px 0 0;font-size:13px;color:#475569">5 modèles officiels · impression et export PDF stricts à <strong>8 cartes par feuille A4 portrait</strong>.</p>
          </div>
          <span data-csm-summary style="font-size:12.5px;font-weight:700;color:#1e3a8a;background:#eff6ff;padding:6px 10px;border-radius:999px">Chargement…</span>
        </div>

        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
          ${allowSchoolPicker ? `<label style="flex:1 1 260px;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#334155">🏫 École
            <select data-csm-school style="padding:9px 10px;border:1px solid #94a3b8;border-radius:8px;font-size:13.5px;background:#fff;color:#0f172a">${schoolOptionsHTML()}</select>
          </label>` : ''}
          <label style="flex:1 1 260px;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#334155">🎨 Modèle de carte (aperçu en direct)
            <select data-csm-model style="padding:9px 10px;border:2px solid #1d4ed8;border-radius:8px;font-size:13.5px;font-weight:700;background:#eff6ff;color:#1e3a8a">${modelOptions}</select>
          </label>
          <label style="flex:0 1 170px;display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#334155">📅 Année scolaire
            <input type="text" data-csm-year value="${esc(initialYear)}" placeholder="${defaultSchoolYear()}" style="padding:9px 10px;border:1px solid #94a3b8;border-radius:8px;font-size:13.5px;background:#fff;color:#0f172a">
          </label>
          <button type="button" data-csm-refresh style="padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f172a;font-weight:700;cursor:pointer">🔄 Actualiser</button>
        </div>

        <div data-csm-hero style="display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap;border-top:1px dashed #cbd5e1;padding-top:12px"></div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;border-top:1px solid #e2e8f0;padding-top:12px">
          <button type="button" data-csm-preview style="padding:10px 16px;border:1px solid #1d4ed8;border-radius:9px;background:#eff6ff;color:#1d4ed8;font-weight:800;font-size:14px;cursor:pointer">👁️ Aperçu</button>
          <button type="button" data-csm-print style="padding:10px 16px;border:0;border-radius:9px;background:#1d4ed8;color:#fff;font-weight:800;font-size:14px;cursor:pointer">🖨️ Imprimer</button>
          <button type="button" data-csm-pdf style="padding:10px 16px;border:0;border-radius:9px;background:#047857;color:#fff;font-weight:800;font-size:14px;cursor:pointer">📥 Exporter PDF</button>
          <span data-csm-global-status style="font-size:12.5px;font-weight:700"></span>
        </div>
      </div>

      <div data-csm-editors style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:14px"></div>

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:14px;overflow-x:auto">
        <div style="font-size:12.5px;font-weight:700;color:#475569;margin-bottom:10px">Feuilles A4 (8 cartes par page : 2 colonnes × 4 lignes)</div>
        <div data-csm-sheets></div>
      </div>
    </div>`;

  container.addEventListener('click', async (e) => {
    if (!container.isConnected) return;
    const quickModel = e.target.closest('[data-csm-quick-model]');
    if (quickModel) { applyModel(quickModel.dataset.csmQuickModel); return; }

    if (e.target.closest('[data-csm-refresh]')) { await load(); return; }

    if (e.target.closest('[data-csm-preview]')) {
      if (!data?.students?.length) { alert('Aucun élève CM2 à afficher pour cette école.'); return; }
      openCartesScolairesApercu({
        getHTML: sheetsHTML,
        model,
        onModelChange: (m) => { applyModel(m); },
        onPrint: () => { if (cartesLocked()) { openLockedModal(); return; } printCartesScolaires(sheetsHTML()); },
        onExportPDF: (onProgress) => {
          if (cartesLocked()) { openLockedModal(); return Promise.resolve(); }
          return exportCartesScolairesPDF(sheetsHTML(), pdfFilename(), { onProgress });
        }
      });
      return;
    }

    if (e.target.closest('[data-csm-print]')) {
      if (cartesLocked()) { openLockedModal(); return; }
      printCartesScolaires(sheetsHTML());
      return;
    }

    const pdfBtn = e.target.closest('[data-csm-pdf]');
    if (pdfBtn) {
      if (!data?.students?.length) { alert('Aucun élève CM2 à exporter pour cette école.'); return; }
      if (cartesLocked()) { openLockedModal(); return; }
      const original = pdfBtn.textContent;
      pdfBtn.disabled = true;
      setStatus('');
      try {
        await exportCartesScolairesPDF(sheetsHTML(), pdfFilename(), {
          onProgress: (done, total) => { pdfBtn.textContent = `Création PDF… ${done}/${total}`; setStatus(`Génération page ${done} / ${total}…`); }
        });
        setStatus('✅ PDF exporté avec succès');
        setTimeout(() => setStatus(''), 4000);
      } catch (err) {
        setStatus('⚠️ ' + (err?.message || err), true);
        alert('Erreur lors de la création du PDF : ' + (err?.message || err));
      } finally {
        pdfBtn.disabled = false;
        pdfBtn.textContent = original;
      }
      return;
    }

    const saveBtn = e.target.closest('[data-csm-save]');
    if (saveBtn) { await saveStudentById(saveBtn.dataset.csmSave); return; }

    const navBtn = e.target.closest('[data-csm-nav]');
    if (navBtn) {
      const card = navBtn.closest('[data-csm-student]');
      const cards = Array.from(container.querySelectorAll('[data-csm-student]'));
      const idx = cards.indexOf(card);
      const dir = navBtn.dataset.csmNav === 'prev' ? -1 : 1;
      const target = cards[idx + dir];
      if (target) {
        try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
        const nextSave = target.querySelector('[data-csm-save]');
        if (nextSave) { try { nextSave.focus(); } catch (_) {} }
      }
      return;
    }

    const sigSaveBtn = e.target.closest('[data-csm-sigsave]');
    if (sigSaveBtn) {
      const id = sigSaveBtn.dataset.csmSigsave;
      const pad = signaturePads.get(String(id));
      const cardEl = container.querySelector(`[data-csm-student="${id}"]`);
      const statusEl = cardEl?.querySelector('[data-csm-status]');
      const captured = pad?.capture() || '';
      const student = (data?.students || []).find(s => String(s.id) === String(id));
      if (captured) {
        if (student) syncStudentSignatureCache(student, captured, state);
        const hidden = cardEl?.querySelector('[data-csm-signature]');
        if (hidden) hidden.value = captured;
        if (statusEl) {
          statusEl.style.color = '#15803d';
          statusEl.textContent = '✅ Signature enregistrée';
          setTimeout(() => { if (statusEl.isConnected && statusEl.textContent === '✅ Signature enregistrée') statusEl.textContent = ''; }, 3000);
        }
        scheduleLiveRefresh();
      } else {
        if (statusEl) {
          statusEl.style.color = '#b45309';
          statusEl.textContent = '⚠️ Aucune signature détectée';
          setTimeout(() => { if (statusEl.isConnected && statusEl.textContent === '⚠️ Aucune signature détectée') statusEl.textContent = ''; }, 3000);
        }
      }
      return;
    }

    const saveNextBtn = e.target.closest('[data-csm-save-next]');
    if (saveNextBtn) {
      const id = saveNextBtn.dataset.csmSaveNext;
      const ok = await saveStudentById(id);
      if (ok) {
        // Navigation vers l'élève suivant : scroll / focus sur la carte suivante
        const cards = Array.from(container.querySelectorAll('[data-csm-student]'));
        const idx = cards.findIndex(c => String(c.dataset.csmStudent) === String(id));
        const next = cards[idx + 1];
        if (next) {
          next.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const nextBtn = next.querySelector('[data-csm-save]');
          if (nextBtn) nextBtn.focus();
        }
      }
      return;
    }

    if (e.target.closest('[data-csm-save-all]')) {
      const allBtn = e.target.closest('[data-csm-save-all]');
      const students = data?.students || [];
      const total = students.length;
      if (!allBtn) return;
      const onScreen = () => {
        allBtn.disabled = false;
        allBtn.textContent = '💾 Tout enregistrer';
      };
      allBtn.disabled = true;
      allBtn.textContent = '⏳ Enregistrement en cours…';
      try {
        let ok = 0;
        for (let i = 0; i < total; i++) {
          if (!container.isConnected) break;
          if (await saveStudentById(students[i].id)) ok++;
          setStatus(`Enregistrement ${i + 1} / ${total}…`);
        }
        if (!container.isConnected) return;
        allBtn.disabled = false;
        allBtn.textContent = '✅ Toutes les modifications enregistrées !';
        allBtn.style.background = '#15803d';
        allBtn.style.boxShadow = '0 4px 0 #0b5728';
        try { showToast(`✅ ${ok} / ${total} élève(s) enregistré(s).`, 3200); } catch (_) {}
      } catch (err) {
        if (!container.isConnected) return;
        allBtn.disabled = false;
        allBtn.textContent = '💾 Tout enregistrer';
        onScreen.saveAllError = true;
        try { showToast('⚠️ Échec partiel de l\'enregistrement : ' + (err?.message || 'Erreur'), 5000); } catch (_) {}
        setStatus('⚠️ ' + (err?.message || 'Erreur'), true);
      }
      setTimeout(() => {
        if (!container.isConnected) return;
        if (allBtn.isConnected) {
          allBtn.style.background = '';
          allBtn.style.boxShadow = '';
          if (!onScreen.saveAllError) allBtn.textContent = '💾 Tout enregistrer';
        }
      }, 3000);
    }
  });

  container.addEventListener('input', (e) => {
    if (!container.isConnected) return;
    if (e.target.closest('[data-csm-field]') || e.target.hasAttribute('data-csm-year')) {
      scheduleLiveRefresh();
    }
  });

  container.addEventListener('change', (e) => {
    if (!container.isConnected) return;
    if (e.target.matches('[data-csm-model]')) { applyModel(e.target.value); return; }
    if (e.target.matches('[data-csm-field]')) { scheduleLiveRefresh(); return; }
    if (e.target.matches('[data-csm-school]')) {
      currentSchoolId = e.target.value || '';
      try { if (typeof onSchoolChange === 'function') onSchoolChange(currentSchoolId); } catch (_) {}
      load();
    }
  });

  function pdfFilename() {
    const base = data?.schoolName || currentSchoolId || 'cm2';
    return `cartes_scolaires_cm2_${base}_${model}`.replace(/[^\w-]+/g, '_') + '.pdf';
  }

  load();

  return {
    reload: load,
    async setSchool(nextSchoolId) {
      const next = String(nextSchoolId || '');
      if (next === currentSchoolId) return;
      currentSchoolId = next;
      const schoolSelect = container.querySelector('[data-csm-school]');
      if (schoolSelect) schoolSelect.value = currentSchoolId;
      await load();
    },
    setSchools(list) {
      schoolList = Array.isArray(list) ? list.slice() : [];
      const schoolSelect = container.querySelector('[data-csm-school]');
      if (schoolSelect) schoolSelect.innerHTML = schoolOptionsHTML();
    },
    getSchoolId: () => currentSchoolId,
    destroy() {
      disconnectObservers();
      clearTimeout(liveRefreshTimer);
    }
  };
}
