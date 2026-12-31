/**
 * Agent — Lecture locale de documents de notes (Excel, CSV, PDF, photo).
 * - Excel/CSV : lecture locale avec SheetJS (xlsx).
 * - PDF : extraction texte locale simple, sinon analyse via Puter.js.
 * - Image : analyse via Puter.js (vision, gratuit) avec repli Pollinations.
 * Aucune clé API payante, aucun envoi vers un service propriétaire de l'école.
 */

const PUTER_SRC = 'https://js.puter.com/v2/';
const VISION_PROMPT = `Tu lis un document scolaire (photo ou PDF) contenant des notes d'élèves.
Retourne UNIQUEMENT un tableau JSON valide, sans texte autour, au format :
[{"nom":"NOM Prénom ou nom complet","matiere":"Matière si visible","note":8.5}]
Règles : une entrée par note lisible ; si la matière n'est pas visible, mets "". N'invente aucune note.`;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    Promise.resolve(promise).then(
      v => { clearTimeout(timer); resolve(v); },
      e => { clearTimeout(timer); reject(e); }
    );
  });
}

function loadPuterScript(timeout = 5000) {
  return new Promise((resolve, reject) => {
    try {
      if (window.puter && window.puter.ai) { resolve(true); return; }
      const existing = document.querySelector(`script[src="${PUTER_SRC}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(true), { once: true });
        setTimeout(() => resolve(!!(window.puter && window.puter.ai)), timeout);
        return;
      }
      const script = document.createElement('script');
      script.src = PUTER_SRC;
      script.async = true;
      const timer = setTimeout(() => reject(new Error('script timeout')), timeout);
      script.onload = () => { clearTimeout(timer); resolve(true); };
      script.onerror = () => { clearTimeout(timer); reject(new Error('script error')); };
      document.head.appendChild(script);
    } catch (error) { reject(error); }
  });
}

function textFromPuter(result) {
  if (result == null) return '';
  if (typeof result === 'string') return result;
  if (typeof result.text === 'string') return result.text;
  if (result.message && typeof result.message.content === 'string') return result.message.content;
  if (Array.isArray(result)) return result.map(textFromPuter).filter(Boolean).join('\n');
  if (typeof result.content === 'string') return result.content;
  return '';
}

async function visionPuter(dataUrl, prompt) {
  try {
    await loadPuterScript();
    if (!window.puter || !window.puter.ai || typeof window.puter.ai.chat !== 'function') return null;
    const text = textFromPuter(await withTimeout(window.puter.ai.chat(prompt, dataUrl), 28000));
    return text ? text.trim() : null;
  } catch (_) { return null; }
}

async function visionPollinations(dataUrl, prompt) {
  try {
    if (typeof fetch !== 'function') return null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 28000) : null;
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller ? controller.signal : undefined,
      body: JSON.stringify({
        model: 'openai',
        messages: [{ role: 'user', content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: dataUrl } }
        ] }]
      })
    });
    if (timer) clearTimeout(timer);
    if (!res || !res.ok) return null;
    const json = await res.json().catch(() => null);
    const content = json?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content.trim() : null;
  } catch (_) { return null; }
}

function extractJsonArray(text) {
  const src = String(text || '');
  const start = src.indexOf('[');
  const end = src.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  const raw = src.slice(start, end + 1);
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    // Corrige les virgules finales et les guillemets simples
    try {
      const fixed = raw.replace(/,\s*([\]}])/g, '$1').replace(/'/g, '"');
      const parsed = JSON.parse(fixed);
      return Array.isArray(parsed) ? parsed : null;
    } catch (__) { return null; }
  }
}

function normalizeAIEntries(rows) {
  const entries = [];
  (rows || []).forEach(row => {
    if (!row || typeof row !== 'object') return;
    const nom = String(row.nom || row.name || row.élève || row.eleve || row.student || '').trim();
    const matiere = String(row.matiere || row.matière || row.subject || '').trim();
    const rawNote = row.note ?? row.valeur ?? row.score ?? '';
    const note = typeof rawNote === 'number' ? rawNote : parseFloat(String(rawNote).replace(',', '.'));
    if (!nom && !Number.isFinite(note)) return;
    if (!Number.isFinite(note)) return;
    entries.push({ name: nom, subject: matiere, note, suspicion: false });
  });
  return entries;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
      reader.readAsDataURL(file);
    } catch (error) { reject(error); }
  });
}

function fileToText(file) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
      reader.readAsText(file);
    } catch (error) { reject(error); }
  });
}

async function parseSpreadsheet(file) {
  const buffer = await file.arrayBuffer();
  let XLSX;
  try {
    XLSX = await import('xlsx');
    XLSX = XLSX.default || XLSX;
  } catch (_) { throw new Error('Module Excel indisponible.'); }
  const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  const entries = [];
  const sheetName = wb.SheetNames && wb.SheetNames[0];
  if (!sheetName) return entries;
  const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });
  if (!matrix.length) return entries;
  const norm = v => String(v ?? '').trim();
  let headerIdx = matrix.findIndex(row => row.some(c => /nom|élève|eleve|prénom|prenom|note|matière|matiere/i.test(norm(c))));
  if (headerIdx < 0) headerIdx = 0;
  const header = matrix[headerIdx].map(c => norm(c));
  const lower = header.map(h => h.toLowerCase());
  const colName = lower.findIndex(h => /nom|élève|eleve|étudiant|etudiant/.test(h));
  const colNote = lower.findIndex(h => /^note$|note\b|moyenne|valeur/.test(h));
  const colSubject = lower.findIndex(h => /matière|matiere|discipline|subject/.test(h));
  const subjectCols = [];
  header.forEach((h, i) => {
    if (i === colName || i === colNote || i === colSubject) return;
    if (i > 0 && h && !/prénom|prenom|sexe|genre|classe|statut|observation|total|moyenne|rang/i.test(h)) {
      subjectCols.push({ index: i, label: h });
    }
  });
  const dataRows = matrix.slice(headerIdx + 1).filter(row => row.some(c => norm(c) !== ''));
  if (colName >= 0 && subjectCols.length) {
    // Tableau croisé : une colonne par matière
    dataRows.forEach(row => {
      const name = norm(row[colName]);
      if (!name) return;
      subjectCols.forEach(sc => {
        const raw = norm(row[sc.index]);
        const val = parseFloat(raw.replace(',', '.'));
        if (raw !== '' && Number.isFinite(val)) entries.push({ name, subject: sc.label, note: val, suspicion: false });
      });
    });
    return entries;
  }
  if (colName >= 0 && colNote >= 0) {
    dataRows.forEach(row => {
      const name = norm(row[colName]);
      const raw = norm(row[colNote]);
      const val = parseFloat(raw.replace(',', '.'));
      if (!name || !Number.isFinite(val)) return;
      entries.push({
        name,
        subject: colSubject >= 0 ? norm(row[colSubject]) : '',
        note: val,
        suspicion: false
      });
    });
    return entries;
  }
  // Dernier recours : colonne 0 = nom, colonne 1 = note
  dataRows.forEach(row => {
    const name = norm(row[0]);
    const val = parseFloat(norm(row[1]).replace(',', '.'));
    if (name && Number.isFinite(val)) entries.push({ name, subject: '', note: val, suspicion: false });
  });
  return entries;
}

function parsePdfTextLoose(text) {
  // Extraction simple des chaînes entre parenthèses des flux PDF non compressés.
  const entries = [];
  const clean = String(text || '').replace(/\\([()\\])/g, '$1');
  const chunks = clean.match(/\(([^()]{2,120})\)/g) || [];
  const tokens = chunks.map(c => c.slice(1, -1)).filter(t => /\d|[A-Za-zÀ-ÿ]{3,}/.test(t));
  const rows = [];
  for (let i = 0; i < tokens.length; i += 3) {
    const name = tokens[i];
    const next = tokens[i + 1];
    const maybeNote = tokens[i + 2];
    if (name && maybeNote && /^\d+(?:[.,]\d+)?\s*(\/\s*10)?$/.test(maybeNote.trim())) {
      const val = parseFloat(maybeNote.replace(',', '.').split('/')[0]);
      if (Number.isFinite(val) && /[A-Za-zÀ-ÿ]{2,}/.test(name)) {
        rows.push({ name: name.trim(), subject: next && !/^\d/.test(next) ? next.trim() : '', note: val, suspicion: false });
      }
    }
  }
  if (rows.length) entries.push(...rows);
  return entries;
}

/**
 * Lit un fichier et retourne les notes détectées.
 * @returns {Promise<{entries: Array, source: string, warning?: string}>}
 */
export async function parseNotesDocument(file) {
  if (!file) throw new Error('Aucun fichier fourni.');
  const name = String(file.name || 'document');
  const type = String(file.type || '');
  const ext = (name.split('.').pop() || '').toLowerCase();
  const isImage = type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext);
  const isExcel = /sheet|excel/.test(type) || ['xlsx', 'xls', 'csv'].includes(ext);
  const isPdf = type === 'application/pdf' || ext === 'pdf';

  if (isExcel) {
    if (ext === 'csv') {
      // CSV simple : nom ; note
      const text = await fileToText(file);
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const entries = [];
      lines.forEach((line, idx) => {
        const parts = line.split(/[;,]\s*|\t/).map(p => p.trim());
        if (idx === 0 && /nom|eleve|élève|note/i.test(line)) return;
        if (parts.length >= 2) {
          const val = parseFloat(String(parts[parts.length - 1]).replace(',', '.'));
          if (parts[0] && Number.isFinite(val)) entries.push({ name: parts[0], subject: parts.length >= 3 ? parts[1] : '', note: val, suspicion: false });
        }
      });
      return { entries, source: 'csv' };
    }
    const entries = await parseSpreadsheet(file);
    return { entries, source: 'tableur' };
  }

  if (isImage) {
    const dataUrl = await fileToDataUrl(file);
    let text = await visionPuter(dataUrl, VISION_PROMPT);
    if (!text) text = await visionPollinations(dataUrl, VISION_PROMPT);
    if (!text) throw new Error('Analyse de la photo impossible. Vérifiez la connexion ou saisissez les notes manuellement.');
    const entries = normalizeAIEntries(extractJsonArray(text));
    if (!entries.length) throw new Error('Aucune note lisible détectée sur la photo.');
    return { entries, source: 'photo' };
  }

  if (isPdf) {
    // 1. Analyse visuelle via Puter si disponible (document en base64)
    try {
      const dataUrl = await fileToDataUrl(file);
      let text = await visionPuter(dataUrl, VISION_PROMPT);
      if (!text) text = await visionPollinations(dataUrl, VISION_PROMPT);
      const aiEntries = text ? normalizeAIEntries(extractJsonArray(text)) : [];
      if (aiEntries.length) return { entries: aiEntries, source: 'pdf-ia' };
    } catch (_) {}
    // 2. Extraction texte locale simple
    try {
      const text = await fileToText(file);
      const entries = parsePdfTextLoose(text);
      if (entries.length) return { entries, source: 'pdf-texte', warning: 'Lecture PDF approximative : vérifiez chaque note avant de confirmer.' };
    } catch (_) {}
    throw new Error('Ce PDF ne contient pas de texte lisible et l’analyse IA n’a pas répondu. Exportez-le en image ou utilisez le tableur.');
  }

  throw new Error('Format non pris en charge. Utilisez une photo, un PDF, un fichier Excel ou CSV.');
}
