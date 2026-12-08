/**
 * Fin d'année : décisions, propositions nominatives et tableau statistique.
 * - Feuille 1 : liste nominative (T1-T2-T3, moyenne, rang, décision, EDF, Handicap)
 * - Feuille 2 : Tableau Statistique de Fin d'Année (3 blocs + Grand Total), G/F/T
 *
 * Utilisé par Titulaire, Directeur, Chef CEB, Statisticien.
 */
import { esc, formatClassName } from './format.js';
import { sortStudents } from './students.js';
import { getStudentAnnual, rankSuffix } from './stats.js';
import { downloadXLSX } from './export.js';
import { signatureImageHTML, signatureStackHTML, signatureUrlForProfile } from './signature.js';
import { cacheKey, cacheKeys, getCached, setCached, swrQuery } from './fastCache.js';

export const FIN_ANNEE_DECISIONS = [
  'Passe', 'Admis au CEPD', 'Redouble', 'Abandon'
];

function normDecision(value, nextClass = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return nextClass ? (String(nextClass).toUpperCase() === '6E' ? 'Admis au CEPD' : 'Passe') : 'Passe';
  if (raw.includes('redoubl')) return 'Redouble';
  if (raw.includes('exclu')) return 'Exclus';
  if (raw.includes('abandon') || raw === 'a') return 'Abandon';
  if (raw.includes('transf')) return 'Transféré';
  if (raw.includes('déc') || raw.includes('dece') || raw.includes('decede')) return 'Décédé';
  if (raw.includes('cepd') || (raw.includes('admis') && raw.includes('6'))) return 'Admis au CEPD';
  // Décision du conseil : toujours « Passe », sans nom de classe suivante.
  if (raw.includes('passe') || raw.includes('promu') || raw.includes('admis')) return 'Passe';
  return String(value).trim() || 'Passe';
}

export function isEDF(student) {
  return student?.edi === true || student?.edi === 1 || student?.edi === 'true';
}

export function isHandicap(student) {
  return !!(student?.is_handicap || String(student?.handicap || '').trim() || ['DV', 'M', 'L', 'E'].includes(String(student?.type_handicap || '').trim().toUpperCase()));
}

export function getHandicapCode(student) {
  const raw = String(student?.type_handicap ?? student?.handicap_type ?? '').trim().toUpperCase();
  if (['DV', 'M', 'L', 'E'].includes(raw)) return raw;
  const legacy = String(student?.handicap || '').trim().toUpperCase();
  if (['DV', 'M', 'L', 'E'].includes(legacy)) return legacy;
  return '';
}

export function baseScolariteYearsForLevel(levelOrName = '') {
  const upper = String(levelOrName || '').toUpperCase();
  const match = upper.match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/);
  const level = match ? match[1] : '';
  return ({ CP1: 1, CP2: 2, CE1: 3, CE2: 4, CM1: 5, CM2: 6 })[level] || 0;
}

export function computeStudentScolarite(student, classLevelOrName = '') {
  const base = baseScolariteYearsForLevel(classLevelOrName || student?.class_level || student?.level || student?.classe || '');
  if (!base) {
    const existing = Number(student?.annees_scolarite ?? student?.scolarite ?? student?.annee_scolarite ?? 0) || 0;
    return existing > 0 ? existing : 0;
  }
  const status = String(student?.statut ?? student?.status ?? '').trim().toLowerCase();
  const isRepeater = status === 'redoublant' || status === 'r' || status === 'redoublante';
  const computed = base + (isRepeater ? 1 : 0);
  const existing = Number(student?.annees_scolarite ?? student?.scolarite ?? student?.annee_scolarite ?? 0) || 0;
  return Math.max(computed, existing);
}

function storageKey(classId) {
  return `educ_ceb_fin_annee_${classId || 'classe'}`;
}

/** Clé locale de secours : une décision de conseil par classe et par année. */
export function councilStorageKey(classId, schoolYear) {
  return `educ_ceb_conseil_${classId || 'classe'}_${schoolYear || 'annee'}`;
}

export function readCouncilDecisions(classId, schoolYear) {
  try {
    const raw = localStorage.getItem(councilStorageKey(classId, schoolYear));
    const parsed = raw ? JSON.parse(raw) : null;
    const decisions = parsed && typeof parsed.decisions === 'object' && parsed.decisions
      ? parsed.decisions
      : {};
    return decisions;
  } catch (error) {
    console.warn('Lecture locale des décisions du conseil impossible.', error);
    return {};
  }
}

export function writeCouncilDecisions(classId, schoolYear, decisions) {
  try {
    localStorage.setItem(councilStorageKey(classId, schoolYear), JSON.stringify({
      decisions: decisions || {},
      saved_at: new Date().toISOString()
    }));
    return true;
  } catch (error) {
    console.warn('Sauvegarde locale des décisions du conseil impossible.', error);
    return false;
  }
}

/** La table Supabase est optionnelle : en cas d'absence, le localStorage prend le relais. */
let councilRemoteUnavailable = false;

export async function loadCouncilDecisions(supabase, classId, schoolYear) {
  const local = readCouncilDecisions(classId, schoolYear);
  if (!supabase || !classId || councilRemoteUnavailable) return local;
  try {
    const { data, error } = await supabase
      .from('fin_annee_decisions')
      .select('decisions')
      .eq('class_id', classId)
      .eq('school_year', schoolYear || '')
      .maybeSingle();
    if (error) throw error;
    const remote = data && data.decisions && typeof data.decisions === 'object'
      ? data.decisions
      : {};
    return { ...local, ...remote };
  } catch (error) {
    councilRemoteUnavailable = true;
    console.warn('Table Supabase des décisions du conseil indisponible ; sauvegarde locale utilisée.', error);
    return local;
  }
}

export async function saveCouncilDecisions(supabase, { classId, schoolYear = '', decisions = {} } = {}) {
  writeCouncilDecisions(classId, schoolYear, decisions);
  if (!supabase || !classId || councilRemoteUnavailable) return false;
  try {
    const { error } = await supabase.from('fin_annee_decisions').upsert({
      class_id: classId,
      school_year: schoolYear || '',
      decisions,
      updated_at: new Date().toISOString()
    }, { onConflict: 'class_id,school_year' });
    if (error) throw error;
    return true;
  } catch (error) {
    councilRemoteUnavailable = true;
    console.warn('Synchronisation Supabase des décisions du conseil impossible ; sauvegarde locale conservée.', error);
    return false;
  }
}

export function loadFinAnneeState(classId) {
  try {
    const raw = localStorage.getItem(storageKey(classId));
    const parsed = raw ? JSON.parse(raw) : {};
    const decisions = parsed && typeof parsed.decisions === 'object' && parsed.decisions ? parsed.decisions : {};
    const ccebDecisions = parsed && typeof parsed.ccebDecisions === 'object' && parsed.ccebDecisions ? parsed.ccebDecisions : {};
    const flags = parsed && typeof parsed.flags === 'object' && parsed.flags ? parsed.flags : {};
    return { decisions, ccebDecisions, flags };
  } catch {
    return { decisions: {}, ccebDecisions: {}, flags: {} };
  }
}

export function saveFinAnneeState(classId, state) {
  try {
    localStorage.setItem(storageKey(classId), JSON.stringify({
      decisions: state.decisions || {},
      ccebDecisions: state.ccebDecisions || {},
      flags: state.flags || {}
    }));
  } catch (error) {
    console.warn("Sauvegarde fin d'année impossible.", error);
  }
}

export function getStudentFlag(state, studentId, key) {
  const flags = (state.flags || {})[String(studentId)] || {};
  return !!flags[key];
}

function defaultPassDecision(row, nextClass = '') {
  if (row?.abandon || row?.s?.status === 'A') return 'Abandon';
  if (String(nextClass || '').toUpperCase() === '6E') return 'Admis au CEPD';
  return 'Passe';
}

export function getStudentDecision(state, row, nextClass = '') {
  const id = String(row?.s?.id || row?.id || '');
  const savedRaw = (state.decisions || {})[id];
  if (savedRaw) return normDecision(savedRaw, nextClass);
  return defaultPassDecision(row, nextClass);
}

export function nextClassLevel(levelOrName = '') {
  const upper = String(levelOrName || '').toUpperCase();
  const match = upper.match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/);
  const level = match ? match[1] : '';
  const map = { CP1: 'CP2', CP2: 'CE1', CE1: 'CE2', CE2: 'CM1', CM1: 'CM2', CM2: '6e' };
  return map[level] || '';
}

export function classDivisionSuffix(name = '') {
  const raw = String(name || '').trim().toUpperCase();
  const m = raw.match(/\b(?:CP1|CP2|CE1|CE2|CM1|CM2)\s*([A-Z0-9]+)\b/);
  if (!m) return '';
  const suffix = m[1];
  return suffix === 'UNIQUE' ? '' : suffix;
}

export function buildNextClassName(currentName = '', nextLevel = '') {
  if (!nextLevel || nextLevel === '6e') return '';
  const suffix = classDivisionSuffix(currentName);
  return suffix ? `${nextLevel} ${suffix}` : nextLevel;
}

export function setStudentDecision(state, studentId, decision, nextClass = '') {
  state.decisions[String(studentId)] = normDecision(decision, nextClass);
}

export function setStudentFlag(state, studentId, key, value) {
  const id = String(studentId);
  if (!state.flags[id]) state.flags[id] = {};
  state.flags[id][key] = !!value;
}

export function setStudentCCEBDecision(state, studentId, decision) {
  if (!state.ccebDecisions) state.ccebDecisions = {};
  state.ccebDecisions[String(studentId)] = String(decision || '').trim();
}

export async function loadAnnualRows(supabase, cls) {
  const students = await swrQuery(cacheKeys.students(cls.id), async () => {
    const { data, error } = await supabase.from('students').select('*').eq('class_id', cls.id).order('full_name');
    if (error) throw error;
    return data || [];
  }, null).catch(async () => {
    const { data } = await supabase.from('students').select('*').eq('class_id', cls.id).order('full_name');
    return data || [];
  });
  const list = sortStudents(students || []);
  const cacheKeyAnnual = cacheKey('annual', { class_id: cls.id, year: cls.year || '' });
  const cached = getCached(cacheKeyAnnual);
  if (cached !== undefined) {
    // refresh in background
    getStudentAnnual(supabase, cls, list).then(rows => setCached(cacheKeyAnnual, rows)).catch(() => {});
    return cached;
  }
  const rows = await getStudentAnnual(supabase, cls, list);
  setCached(cacheKeyAnnual, rows);
  return rows;
}

export function buildFinAnneeRows(annualRows, state, options = {}) {
  const nextClass = options.nextClass || '';
  return (annualRows || []).map(row => {
    const id = String(row.s.id);
    const decision = getStudentDecision(state, row, nextClass);
    const decisionExplicit = Object.prototype.hasOwnProperty.call(state.decisions || {}, id)
      && !!state.decisions[id];
    const edf = getStudentFlag(state, id, 'edf') || isEDF(row.s);
    const handicap = getStudentFlag(state, id, 'handicap') || isHandicap(row.s);
    const ccebDecision = String((state.ccebDecisions || {})[id] || '');
    return { ...row, decision, decisionExplicit, ccebDecision, edf, handicap };
  }).sort((a, b) => {
    if (a.abandon && !b.abandon) return 1;
    if (!a.abandon && b.abandon) return -1;
    if (a.annual == null && b.annual == null) return 0;
    if (a.annual == null) return 1;
    if (b.annual == null) return -1;
    return b.annual - a.annual;
  });
}

function gftCounts(list, predicate) {
  const matched = (list || []).filter(predicate);
  const g = matched.filter(r => r.s?.gender === 'M').length;
  const f = matched.filter(r => r.s?.gender === 'F').length;
  return { g, f, t: g + f };
}

export function computeFinAnneeStats(rows) {
  const all = rows || [];
  const byDecision = dec => r => normDecision(r.decision) === dec;
  const isPromu = r => {
    const d = normDecision(r.decision);
    return d === 'Passe' || d === 'Admis au CEPD';
  };
  const makeBlock = (label, list) => {
    const debut = gftCounts(list, () => true);
    const finList = list.filter(r => !['Décédé', 'Transféré', 'Abandon', 'Exclus'].includes(normDecision(r.decision)));
    const fin = gftCounts(list, r => finList.includes(r));
    return {
      label, debut, fin,
      promus: gftCounts(list, isPromu),
      redoublants: gftCounts(list, byDecision('Redouble')),
      exclus: gftCounts(list, byDecision('Exclus')),
      abandons: gftCounts(list, byDecision('Abandon')),
      abandonsDeclares: gftCounts(list, r => normDecision(r.decision) === 'Abandon' && r.decisionExplicit),
      abandonsNonDeclares: gftCounts(list, r => normDecision(r.decision) === 'Abandon' && !r.decisionExplicit),
      transferts: gftCounts(list, byDecision('Transféré')),
      deces: gftCounts(list, byDecision('Décédé'))
    };
  };
  const classe = makeBlock('Ensemble de la classe', all);
  const handicap = makeBlock('Élèves en situation de handicap', all.filter(r => r.handicap || isHandicap(r.s)));
  const edf = makeBlock('Élèves déplacés forcés (EDF)', all.filter(r => r.edf || isEDF(r.s)));
  const total = { ...makeBlock('GRAND TOTAL', all) }; // ensemble = grand total (sous-ensembles inclus)
  return { classe, handicap, edf, total };
}

export function aggregateFinAnneeStats(statsList) {
  const sumGFT = items => items.reduce((a,b)=>({g:a.g+(b?.g||0),f:a.f+(b?.f||0),t:a.t+(b?.t||0)}), {g:0,f:0,t:0});
  const sumBlock = (label, blocks) => ({
    label,
    debut: sumGFT(blocks.map(b=>b?.debut)),
    fin: sumGFT(blocks.map(b=>b?.fin)),
    promus: sumGFT(blocks.map(b=>b?.promus)),
    redoublants: sumGFT(blocks.map(b=>b?.redoublants)),
    exclus: sumGFT(blocks.map(b=>b?.exclus)),
    abandons: sumGFT(blocks.map(b=>b?.abandons)),
    abandonsDeclares: sumGFT(blocks.map(b=>b?.abandonsDeclares)),
    abandonsNonDeclares: sumGFT(blocks.map(b=>b?.abandonsNonDeclares)),
    transferts: sumGFT(blocks.map(b=>b?.transferts)),
    deces: sumGFT(blocks.map(b=>b?.deces))
  });
  const list = (statsList || []).filter(Boolean);
  return {
    classe: sumBlock('Ensemble de la classe', list.map(s=>s.classe)),
    handicap: sumBlock('Élèves en situation de handicap', list.map(s=>s.handicap)),
    edf: sumBlock('Élèves déplacés forcés (EDF)', list.map(s=>s.edf)),
    total: sumBlock('GRAND TOTAL', list.map(s=>s.total))
  };
}

export function applyStatsOverrides(stats, overrides) {
  if (!overrides || typeof overrides !== 'object') return stats;
  const out = JSON.parse(JSON.stringify(stats));
  ['classe','handicap','edf','total'].forEach(block => {
    const b = overrides[block]; if (!b) return;
    ['debut','fin','promus','redoublants','exclus','abandons','abandonsDeclares','abandonsNonDeclares','transferts','deces'].forEach(field => {
      const f = b[field]; if (!f) return;
      ['g','f','t'].forEach(k => { if (f[k] !== undefined && f[k] !== null && f[k] !== '') out[block][field][k] = Number(f[k]) || 0; });
    });
  });
  return out;
}

export function readStatsOverridesFromDOM(root) {
  const overrides = {};
  (root || document).querySelectorAll('[data-finstats-block]').forEach(inp => {
    const block = inp.dataset.finstatsBlock, field = inp.dataset.finstatsField, gft = inp.dataset.finstatsGft;
    if (!block || !field || !gft) return;
    if (!overrides[block]) overrides[block] = {};
    if (!overrides[block][field]) overrides[block][field] = {};
    overrides[block][field][gft] = Number(inp.value || 0);
  });
  return overrides;
}

function cellGFT(value, color, bold = false) {
  return `<td style="text-align:center;border:1px solid #334155;padding:5px;${color ? `color:${color};` : ''}${bold ? 'font-weight:800;' : ''}">${value ?? 0}</td>`;
}

function blockRows(block, isGrand = false) {
  const rowStyle = isGrand
    ? 'background:#ecfeff;font-weight:800;'
    : 'font-weight:700;background:#f8fafc;';
  const labelStyle = `border:1px solid #334155;padding:6px;text-align:left;${isGrand ? 'font-weight:900;' : 'font-weight:800;'}`;
  const cells = (obj) => `${cellGFT(obj.g, '#0f172a', isGrand)}${cellGFT(obj.f, '#dc2626', isGrand)}${cellGFT(obj.t, '#16a34a', true)}`;
  return `<tr style="${rowStyle}">
    <td style="${labelStyle}">${esc(block.label)}</td>
    ${cells(block.debut)}
    ${cells(block.fin)}
    ${cells(block.promus)}
    ${cells(block.redoublants)}
    ${cells(block.abandons)}
    ${cells(block.transferts)}
    ${cells(block.deces)}
  </tr>`;
}

export function renderFinAnneeClosingSheetHTML({
  rows, stats: statsIn, schoolName = '', className = '', schoolYear = '',
  directorName = '', teacherName = '', directorStampHTML = '',
  directorSignatureUrl = '', teacherSignatureUrl = '',
  chefName = '', chefStampHTML = '', chefSignatureUrl = '',
  teacherSigners = [], editable = false, idPrefix = 'finstats',
  titleScope = '', pageBreakBefore = false
}) {
  const stats = statsIn || computeFinAnneeStats(rows || []);
  const rowsByGroup = [
    { key: 'classe', label: 'Tous les élèves' },
    { key: 'handicap', label: 'Les élèves handicapés uniquement' },
    { key: 'edf', label: 'Les élèves EDI' }
  ];
  const indicators = [
    ['debut', "Effectif en début d'année"],
    ['fin', "Effectif en fin d'année"],
    ['promus', 'Promus'],
    ['redoublants', 'Redoublants'],
    ['exclus', 'Exclus'],
    ['deces', 'Décès'],
    ['transferts', 'Transferts'],
    ['abandonsDeclares', 'Abandons déclarés'],
    ['abandonsNonDeclares', 'Abandons non déclarés']
  ];
  const padCount = value => String(Math.max(0, Number(value) || 0)).padStart(2, '0');
  const cell = (blockKey, field, count, key, color) => editable
    ? `<td><input type="text" inputmode="numeric" pattern="[0-9]*" data-finstats-block="${esc(blockKey)}" data-finstats-field="${esc(field)}" data-finstats-gft="${key}" value="${padCount(count)}" style="width:100%;box-sizing:border-box;text-align:center;border:1px solid #cbd5e1;padding:2px;color:${color};font-weight:700"></td>`
    : `<td style="color:${color};font-weight:700">${padCount(count)}</td>`;
  const groupCells = (blockKey, field, counts, edi = false) => {
    const order = edi ? [['g', '#0f172a'], ['f', '#dc2626'], ['t', '#16a34a']]
      : [['f', '#dc2626'], ['g', '#0f172a'], ['t', '#16a34a']];
    return order.map(([key, color]) => cell(blockKey, field, counts?.[key], key, color)).join('');
  };
  const body = indicators.map(([field, label]) => `
    <tr>
      <th scope="row">${esc(label)}</th>
      ${rowsByGroup.map(group => groupCells(group.key, field, stats[group.key][field])).join('')}
      ${groupCells('edf', field, stats.edf[field], true)}
      <td class="closing-observation"></td>
    </tr>`).join('');
  const groups = rowsByGroup.map(group => `
    <th colspan="3" style="border:1px solid #334155;background:#e2e8f0">${group.label}</th>`).join('')
    + '<th colspan="3" style="border:1px solid #334155;background:#e2e8f0">Les élèves EDI</th>';
  const subHeaders = rowsByGroup.map(() => `
    <th style="color:#dc2626">Filles</th><th>Garçons</th><th style="color:#16a34a">Total</th>`).join('')
    + '<th>Garçons</th><th style="color:#dc2626">Filles</th><th style="color:#16a34a">Total</th>';
  const teachers = teacherSigners.length ? teacherSigners : (teacherName
    ? [{ full_name: teacherName, signature_url: teacherSignatureUrl }]
    : []);
  const signBlock = (title, content) => `
    <div class="fin-annee-signature">
      <div class="fin-annee-signature-title">${esc(title)}</div>
      <div class="fin-annee-signature-content">${content || ''}</div>
    </div>`;
  const teacherSignatures = `<div class="fin-annee-teacher-signers">${teachers.map(person => {
    const name = typeof person === 'string'
      ? person
      : (person && (person.full_name || person.nom_complet || person.name)) || '';
    if (!name) return '';
    const signature = typeof person === 'object' && person
      ? signatureImageHTML(signatureUrlForProfile(person), `Signature de ${name}`, 'display:block;margin:0;max-width:34mm;max-height:8mm;width:auto;height:auto;object-fit:contain;')
      : '';
    return `<div class="fin-annee-teacher-signature-row"><span>${esc(name)}</span>${signature}</div>`;
  }).join('')}</div>`;
  const directorSignature = signatureStackHTML({
    name: directorName,
    signatureUrl: directorSignatureUrl,
    stamp: directorStampHTML,
    style: 'min-height:30mm;justify-content:flex-end;'
  });
  const chefSignature = signatureStackHTML({
    name: chefName,
    signatureUrl: chefSignatureUrl,
    stamp: chefStampHTML,
    style: 'min-height:30mm;justify-content:flex-end;'
  });
  return `
  <div class="fin-annee-stats-sheet fin-annee-closing-sheet landscape-sheet" id="${esc(idPrefix)}Sheet" style="${pageBreakBefore ? 'page-break-before:always;break-before:page;' : ''}background:#fff;color:#0f172a;padding:6mm;font-size:10px">
    <style>
      @page finAnneeStats { size: A4 landscape; margin: 5mm; }
      .fin-annee-stats-sheet { page: finAnneeStats; }
      .fin-annee-closing-sheet { width:100%; min-height:200mm; box-sizing:border-box; display:flex; flex-direction:column; background:#fff; }
      .fin-annee-closing-sheet table { width:100%; border-collapse:collapse; table-layout:fixed; }
      .fin-annee-closing-sheet th,.fin-annee-closing-sheet td { border:1px solid #334155; padding:4px 3px; word-break:break-word; text-align:center; }
      .fin-annee-closing-sheet thead th { font-size:9px; }
      .fin-annee-closing-sheet tbody th { width:210px; min-width:210px; text-align:left; font-weight:600; }
      .fin-annee-closing-sheet .closing-observation { width:10%; }
      .fin-annee-signatures { display:grid; grid-template-columns:1fr 1fr 1fr; gap:14px; margin-top:20px; padding-top:8px; align-items:start; }
      .fin-annee-signature { min-height:32mm; text-align:center; display:flex; flex-direction:column; align-items:center; justify-content:flex-start; }
      .fin-annee-signature-title { min-height:1.2em; font-weight:700; margin-bottom:4px; }
      .fin-annee-signature-content { min-height:28mm; display:flex; align-items:flex-end; justify-content:center; width:100%; }
      .fin-annee-teacher-signers { display:flex;flex-direction:column;gap:2mm;width:100%;align-self:flex-start;text-align:left; }
      .fin-annee-teacher-signature-row { display:flex;align-items:center;justify-content:space-between;gap:4px;width:100%;font-size:9px;line-height:1.2; }
      .fin-annee-teacher-signature-row > span { flex:1; }
      .fin-annee-signature-content .blue-circular-stamp { width:130px !important;height:130px !important;min-width:130px !important;min-height:130px !important; }
      @media print {
        .fin-annee-closing-sheet { min-height:200mm !important; break-inside:avoid !important; page-break-inside:avoid !important; }
        .fin-annee-closing-sheet[style*="page-break-before"] { break-before:page !important; page-break-before:always !important; }
        .fin-annee-closing-sheet th,.fin-annee-closing-sheet td { padding:3px 2px !important; }
        .fin-annee-closing-sheet input { border:0 !important; background:transparent !important; appearance:none; }
        .fin-annee-closing-sheet .blue-circular-stamp { width:130px !important;height:130px !important;min-width:130px !important;min-height:130px !important; }
      }
    </style>
    <div style="text-align:right;font-size:8px;line-height:1.2;max-width:100%;margin-bottom:8px">
      DM : Déficience Motrice ; DA : Déficience Auditive ; DV : Déficience Visuelle ; TL : Trouble de Langage ; DI : Déficience Intellectuelle ; Al : Albinos ; P : Poly handicap ; N : Nanisme, petite taille ; E : Épilepsie ; D : Drépanocytose ; A : Autres
    </div>
    <div style="text-align:center;font-size:18px;font-weight:900;letter-spacing:.3px;margin:0 0 10px">TABLEAU RÉCAPITULATIF</div>
    <div class="table-wrap" style="overflow:visible">
      <table>
        <thead>
          <tr>
            <th rowspan="2" style="text-align:left;width:210px;min-width:210px">Rubriques</th>
            ${groups}
            <th rowspan="2">Observations</th>
          </tr>
          <tr style="background:#f8fafc">${subHeaders}</tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <div class="fin-annee-signatures">
      ${signBlock('Le conseil des enseignants', teacherSignatures)}
      ${signBlock("Le Directeur d'école", directorSignature)}
      ${signBlock("Le Chef de la Circonscription / L'Encadreur délégué", chefSignature)}
    </div>
  </div>`;
}

export function renderFinAnneeStatsHTML({
  rows, stats: statsIn, schoolName = '', className = '', schoolYear = '',
  directorName = '', teacherName = '', directorStampHTML = '',
  directorSignatureUrl = '', teacherSignatureUrl = '',
  editable = false, idPrefix = 'finstats', titleScope = ''
}) {
  const stats = statsIn || computeFinAnneeStats(rows || []);
  const group = label => `<th colspan="3" style="border:1px solid #334155;padding:6px;text-align:center;background:#e2e8f0;font-size:11px">${esc(label)}</th>`;
  const gftHead = () => `<th style="border:1px solid #334155;padding:4px;text-align:center;color:#0f172a;font-size:10px">G</th><th style="border:1px solid #334155;padding:4px;text-align:center;color:#dc2626;font-size:10px">F</th><th style="border:1px solid #334155;padding:4px;text-align:center;color:#16a34a;font-size:10px">T</th>`;
  const inputCell = (blockKey, field, key, value, color) => {
    if (!editable) return cellGFT(value, color, false);
    return `<td style="border:1px solid #334155;padding:2px;text-align:center"><input type="number" min="0" step="1" data-finstats-block="${esc(blockKey)}" data-finstats-field="${esc(field)}" data-finstats-gft="${esc(key)}" value="${Number(value || 0)}" style="width:52px;text-align:center;border:1px solid #cbd5e1;border-radius:4px;padding:2px;${color ? `color:${color};font-weight:700;` : ''}"></td>`;
  };
  const blockLine = (blockKey, block, isGrand = false) => {
    const rowStyle = isGrand ? 'background:#ecfeff;font-weight:800;' : 'font-weight:700;background:#f8fafc;';
    const labelStyle = `border:1px solid #334155;padding:6px;text-align:left;${isGrand ? 'font-weight:900;' : 'font-weight:800;'}`;
    const gft = (field, obj) => editable
      ? `${inputCell(blockKey, field, 'g', obj.g, '#0f172a')}${inputCell(blockKey, field, 'f', obj.f, '#dc2626')}${inputCell(blockKey, field, 't', obj.t, '#16a34a')}`
      : `${cellGFT(obj.g, '#0f172a', isGrand)}${cellGFT(obj.f, '#dc2626', isGrand)}${cellGFT(obj.t, '#16a34a', true)}`;
    return `<tr style="${rowStyle}">
      <td style="${labelStyle}">${esc(block.label)}</td>
      ${gft('debut', block.debut)}${gft('fin', block.fin)}${gft('promus', block.promus)}${gft('redoublants', block.redoublants)}${gft('abandons', block.abandons)}${gft('transferts', block.transferts)}${gft('deces', block.deces)}
    </tr>`;
  };
  const body = `${blockLine('classe', stats.classe)}${blockLine('handicap', stats.handicap)}${blockLine('edf', stats.edf)}${blockLine('total', stats.total, true)}`;
  const signBlock = (title, name, url) => `
    <div style="flex:1;text-align:center">
      <div style="font-weight:700;margin-bottom:6px">${esc(title)}</div>
      ${url ? `<img src="${esc(url)}" alt="Signature" style="max-height:54px;max-width:180px;object-fit:contain;filter:contrast(1.1)" />` : '<div style="height:54px"></div>'}
      <div style="margin-top:4px;font-weight:600">${esc(name || '')}</div>
    </div>`;
  return `
  <div class="fin-annee-stats-sheet landscape-sheet" id="${esc(idPrefix)}Sheet" style="background:#fff;color:#0f172a;padding:12px;font-size:12px">
    <style>
      @page finAnneeStats { size: A4 landscape; margin: 8mm; }
      .fin-annee-stats-sheet { page: finAnneeStats; }
      .fin-annee-stats-sheet table { width:100%; border-collapse:collapse; table-layout:fixed; }
      .fin-annee-stats-sheet th,.fin-annee-stats-sheet td { word-break:break-word; }
      @media print { .fin-annee-stats-sheet .no-print { display:none !important; } }
    </style>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:10px">
      <div style="line-height:1.5;font-weight:700">
        <div>CEB de Bagr?</div>
        <div>?cole : ${esc(schoolName || '?')}</div>
        <div>Classe : ${esc(className || '?')}</div>
      </div>
      <div style="text-align:center;flex:1">
        <div style="font-size:20px;font-weight:900;letter-spacing:.4px">TABLEAU STATISTIQUE DE FIN D'ANN?E</div>
        <div style="margin-top:4px;font-weight:700">${esc(titleScope || ('Ann?e scolaire : ' + (schoolYear || '?')))}</div>
      </div>
      <div style="width:160px"></div>
    </div>
    <div class="table-wrap" style="overflow:auto">
      <table>
        <thead>
          <tr>
            <th rowspan="2" style="border:1px solid #334155;padding:6px;text-align:left;background:#f1f5f9;min-width:170px">Bloc / Indicateur</th>
            ${group("Effectif en d?but d'ann?e")}${group("Effectif en fin d'ann?e")}${group('Promus')}${group('Redoublants')}${group('Abandons')}${group('Transferts')}${group('D?c?s')}
          </tr>
          <tr style="background:#f8fafc">${gftHead()}${gftHead()}${gftHead()}${gftHead()}${gftHead()}${gftHead()}${gftHead()}</tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;gap:24px;margin-top:28px;align-items:flex-end">
      ${signBlock('Le Ma?tre charg? du cours', teacherName, teacherSignatureUrl)}
      <div style="flex:0 0 170px;text-align:center">${directorStampHTML || ''}</div>
      ${signBlock('Le Directeur / La Directrice', directorName, directorSignatureUrl)}
    </div>
  </div>`;
}

export function finAnneeStatsToAOA({ rows, stats: statsIn, schoolName = '', className = '', schoolYear = '' }) {
  const stats = statsIn || computeFinAnneeStats(rows || []);
  const header1 = ['Bloc / Indicateur',
    "Effectif début d'année", '', '', "Effectif fin d'année", '', '',
    'Promus', '', '', 'Redoublants', '', '', 'Abandons', '', '', 'Transferts', '', '', 'Décès', '', ''];
  const header2 = ['', 'G', 'F', 'T', 'G', 'F', 'T', 'G', 'F', 'T', 'G', 'F', 'T', 'G', 'F', 'T', 'G', 'F', 'T', 'G', 'F', 'T'];
  const blockRow = b => [b.label,
    b.debut.g, b.debut.f, b.debut.t, b.fin.g, b.fin.f, b.fin.t,
    b.promus.g, b.promus.f, b.promus.t, b.redoublants.g, b.redoublants.f, b.redoublants.t,
    b.abandons.g, b.abandons.f, b.abandons.t, b.transferts.g, b.transferts.f, b.transferts.t,
    b.deces.g, b.deces.f, b.deces.t];
  return [
    ['CEB de Bagré'],
    [`École : ${schoolName || ''}`],
    [`Classe : ${className || ''}`, '', '', `Année scolaire : ${schoolYear || ''}`],
    ["TABLEAU STATISTIQUE DE FIN D'ANNÉE"],
    [],
    header1,
    header2,
    blockRow(stats.classe),
    blockRow(stats.handicap),
    blockRow(stats.edf),
    blockRow(stats.total)
  ];
}

export function exportFinAnneeStatsXLSX({ rows, stats, schoolName = '', className = '', schoolYear = '', filename }) {
  const aoa = finAnneeStatsToAOA({ rows, stats, schoolName, className, schoolYear });
  downloadXLSX(filename || `tableau_statistique_fin_annee_${String(className || 'classe').replace(/\s+/g, '_')}.xlsx`, [
    { name: 'Stat fin annee', rows: aoa }
  ]);
}
