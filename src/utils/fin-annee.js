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
import { signaturePeopleHTML } from './signature.js';
import { cacheKey, cacheKeys, getCached, setCached, swrQuery } from './fastCache.js';

export const FIN_ANNEE_DECISIONS = [
  'Passe', 'Admis au CEPD', 'Redouble', 'Abandon'
];

function normDecision(value, nextClass = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return nextClass ? (String(nextClass).toUpperCase() === '6E' ? 'Admis au CEPD' : 'Passe') : 'Passe';
  if (raw.includes('redoubl')) return 'Redouble';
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
    const edf = getStudentFlag(state, id, 'edf') || isEDF(row.s);
    const handicap = getStudentFlag(state, id, 'handicap') || isHandicap(row.s);
    const ccebDecision = String((state.ccebDecisions || {})[id] || '');
    return { ...row, decision, ccebDecision, edf, handicap };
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
    const finList = list.filter(r => !['Décédé', 'Transféré', 'Abandon'].includes(normDecision(r.decision)));
    const fin = gftCounts(list, r => finList.includes(r));
    return {
      label, debut, fin,
      promus: gftCounts(list, isPromu),
      redoublants: gftCounts(list, byDecision('Redouble')),
      abandons: gftCounts(list, byDecision('Abandon')),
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
    abandons: sumGFT(blocks.map(b=>b?.abandons)),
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
    ['debut','fin','promus','redoublants','abandons','transferts','deces'].forEach(field => {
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

export function renderFinAnneeStatsHTML({
  rows, stats: statsIn, schoolName = '', className = '', schoolYear = '',
  directorName = '', teacherName = '', directorStampHTML = '',
  directorSignatureUrl = '', teacherSignatureUrl = '',
  editable = false, idPrefix = 'finstats', titleScope = ''
}) {
  const stats = statsIn || computeFinAnneeStats(rows || []);
  const group = (label) => `<th colspan="3" style="border:1px solid #334155;padding:6px;text-align:center;background:#e2e8f0;font-size:11px">${esc(label)}</th>`;
  const gftHead = () => `<th style="border:1px solid #334155;padding:4px;text-align:center;color:#0f172a;font-size:10px">G</th><th style="border:1px solid #334155;padding:4px;text-align:center;color:#dc2626;font-size:10px">F</th><th style="border:1px solid #334155;padding:4px;text-align:center;color:#16a34a;font-size:10px">T</th>`;
  const inputCell = (blockKey, field, key, value, color) => {
    if (!editable) return cellGFT(value, color, false);
    return `<td style="border:1px solid #334155;padding:2px;text-align:center"><input type="number" min="0" step="1" data-finstats-block="${esc(blockKey)}" data-finstats-field="${esc(field)}" data-finstats-gft="${esc(key)}" value="${Number(value || 0)}" style="width:52px;text-align:center;border:1px solid #cbd5e1;border-radius:4px;padding:2px;${color ? `color:${color};font-weight:700;` : ''}"></td>`;
  };
  const blockLine = (blockKey, block, isGrand = false) => {
    const rowStyle = isGrand ? 'background:#ecfeff;font-weight:800;' : 'font-weight:700;background:#f8fafc;';
    const labelStyle = `border:1px solid #334155;padding:6px;text-align:left;${isGrand ? 'font-weight:900;' : 'font-weight:800;'}`;
    const gft = (field, obj) => editable
      ? `${inputCell(blockKey,field,'g',obj.g,'#0f172a')}${inputCell(blockKey,field,'f',obj.f,'#dc2626')}${inputCell(blockKey,field,'t',obj.t,'#16a34a')}`
      : `${cellGFT(obj.g,'#0f172a',isGrand)}${cellGFT(obj.f,'#dc2626',isGrand)}${cellGFT(obj.t,'#16a34a',true)}`;
    return `<tr style="${rowStyle}">
      <td style="${labelStyle}">${esc(block.label)}</td>
      ${gft('debut',block.debut)}${gft('fin',block.fin)}${gft('promus',block.promus)}${gft('redoublants',block.redoublants)}${gft('abandons',block.abandons)}${gft('transferts',block.transferts)}${gft('deces',block.deces)}
    </tr>`;
  };
  const body = `${blockLine('classe',stats.classe)}${blockLine('handicap',stats.handicap)}${blockLine('edf',stats.edf)}${blockLine('total',stats.total,true)}`;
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
