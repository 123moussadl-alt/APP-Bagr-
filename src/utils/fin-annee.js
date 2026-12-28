/**
 * Fin d'année : décisions, propositions nominatives et tableau statistique.
 * - Feuille 1 : liste nominative (T1-T2-T3, moyenne, rang, décision, EDF, Handicap)
 * - Feuille 2 : Tableau Statistique de Fin d'Année (3 blocs + Grand Total), G/F/T
 *
 * Utilisé par Titulaire, Directeur, Chef CEB, Statisticien.
 */
import { esc, formatClassName } from './format.js';
import { isStudentDeces, sortStudents } from './students.js';
import { getStudentAnnual, rankSuffix } from './stats.js';
import { downloadXLSX } from './export.js';
import { signatureImageHTML, signatureStackHTML, signatureUrlForProfile } from './signature.js';
import { directorStampContext, stampHTMLForProfile } from './stamp.js';
import { cacheKey, cacheKeys, getCached, setCached, swrQuery } from './fastCache.js';

export const FIN_ANNEE_DECISIONS = [
  'Passe', 'Admis au CEPD', 'Redouble', 'Abandon', 'Décédé'
];

/** Détecte un élève décédé sur une ligne annuelle ou un enregistrement élève. */
function isDecesRow(row) {
  return isStudentDeces(row?.s) || isStudentDeces(row) || row?.deces === true;
}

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

/** Âge entier calculé uniquement depuis la date de naissance. */
export function ageFromBirthDate(student) {
  const raw = String(student?.date_naissance || student?.dateNaissance || '').slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const now = new Date();
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age -= 1;
  return age >= 0 ? String(age) : '';
}

/** Classe de destination d'une promotion (CP1 → CM2 → 6e). */
export function finAnneeNextClass(cls) {
  const order = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];
  const level = String(cls?.level || cls?.niveau || cls?.name || '').toUpperCase().match(/\b(CP1|CP2|CE1|CE2|CM1|CM2)\b/)?.[1] || '';
  const idx = order.indexOf(level);
  if (idx < 0) return '';
  if (level === 'CM2') return '6e';
  return order[idx + 1] || '';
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
  if (isDecesRow(row)) return 'Décédé';
  if (row?.abandon || row?.s?.status === 'A') return 'Abandon';
  if (String(nextClass || '').toUpperCase() === '6E') return 'Admis au CEPD';
  return 'Passe';
}

export function getStudentDecision(state, row, nextClass = '') {
  if (isDecesRow(row)) return 'Décédé';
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
    const deces = isDecesRow(row);
    const decision = deces ? 'Décédé' : getStudentDecision(state, row, nextClass);
    const decisionExplicit = !deces
      && Object.prototype.hasOwnProperty.call(state.decisions || {}, id)
      && !!state.decisions[id];
    const edf = getStudentFlag(state, id, 'edf') || isEDF(row.s);
    const handicap = getStudentFlag(state, id, 'handicap') || isHandicap(row.s);
    const ccebDecision = String((state.ccebDecisions || {})[id] || '');
    return { ...row, deces, decision, decisionExplicit, ccebDecision, edf, handicap };
  }).sort((a, b) => {
    const aInactive = a.abandon || a.deces;
    const bInactive = b.abandon || b.deces;
    if (aInactive && !bInactive) return 1;
    if (!aInactive && bInactive) return -1;
    if (a.annual == null && b.annual == null) return 0;
    if (a.annual == null) return 1;
    if (b.annual == null) return -1;
    return b.annual - a.annual;
  });
}

/**
 * Charge la liste nominative annuelle d'une classe et fusionne les décisions
 * du conseil (Supabase + secours local) avec les décisions enregistrées.
 */
export async function loadPropositionRows(supabase, cls, schoolYear = '') {
  const { data: students, error } = await supabase
    .from('students')
    .select('*')
    .eq('class_id', cls.id)
    .order('full_name');
  if (error) throw error;
  const annual = await getStudentAnnual(supabase, cls, students || []);
  let state = loadFinAnneeState(cls.id);
  const council = await loadCouncilDecisions(supabase, cls.id, schoolYear || cls.year || '');
  if (council && Object.keys(council).length) {
    state = { ...state, decisions: { ...state.decisions, ...council } };
  }
  const rows = buildFinAnneeRows(annual, state, { nextClass: finAnneeNextClass(cls) });
  return { annual, state, rows };
}

/**
 * Rassemble les trois blocs de signature officiels d'une fiche de fin
 * d'année : titulaires de l'école, directeur (avec cachet) et Chef CEB.
 */
export async function loadFinAnneeSignatureContext(supabase, {
  cls = {},
  schoolName = '',
  cebName = 'BAGRÉ',
  actualProfile = null,
  chefProfile = null,
  chefTitle = 'Le Chef de la Circonscription (CEB de Bagré)'
} = {}) {
  const schoolId = cls?.school_id || cls?.ecole_id || '';
  let teacherSigners = [];
  if (schoolId) {
    try {
      let result = await supabase.from('profiles')
        .select('id,full_name,signature_url,role')
        .eq('school_id', schoolId).eq('role', 'titulaire').order('full_name');
      if (result.error) {
        result = await supabase.from('profiles')
          .select('id,full_name,signature_url,role')
          .eq('ecole_id', schoolId).eq('role', 'titulaire').order('full_name');
      }
      if (!result.error) teacherSigners = result.data || [];
    } catch (_) { teacherSigners = []; }
  }

  let directorContext = {};
  if (schoolId) {
    try {
      directorContext = await directorStampContext(supabase, { schoolId, schoolName }) || {};
    } catch (_) { directorContext = {}; }
  }
  const directorProfile = directorContext.profile
    || (actualProfile && actualProfile.role === 'directeur' ? actualProfile : null);

  let chef = chefProfile || null;
  if (!chef) {
    try {
      let result = await supabase.from('profiles')
        .select('id,full_name,signature_url,sexe,role')
        .eq('role', 'chef_ceb').order('full_name').limit(1).maybeSingle();
      chef = result.data || null;
      if (!chef) {
        result = await supabase.from('profiles')
          .select('id,full_name,signature_url,sexe,role')
          .eq('role', 'encadreur').order('full_name').limit(1).maybeSingle();
        chef = result.data || null;
      }
    } catch (_) { chef = null; }
  }

  return {
    teacherSigners,
    directorName: directorProfile?.full_name || '',
    directorStampHTML: directorContext.stampHTML
      || (directorProfile ? stampHTMLForProfile({ ...directorProfile, role: 'directeur' }, schoolName) : ''),
    directorSignatureUrl: directorContext.signatureUrl
      || (directorProfile ? signatureUrlForProfile(directorProfile) : ''),
    chefName: chef?.full_name || '',
    chefStampHTML: '',
    chefSignatureUrl: chef ? signatureUrlForProfile(chef) : '',
    chefTitle
  };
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
    // `deces` est toujours calculé depuis les lignes : jamais écrasable par un override.
    ['debut','fin','promus','redoublants','exclus','abandons','abandonsDeclares','abandonsNonDeclares','transferts'].forEach(field => {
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

/**
 * Feuille 1 « Liste nominative » de la Proposition de fin d'année.
 * Partagée par le Titulaire, le Directeur, l'Encadreur et le Chef de la CEB
 * afin que tous les profils voient exactement le même document.
 */
export function renderPropositionListHTML({
  rows = [], cls = {}, schoolName = '', cebName = 'BAGRÉ', schoolYear = '',
  editable = false, showChecks = false, passLabel = '', closingHTML = ''
} = {}) {
  const list = rows || [];
  const nextClass = finAnneeNextClass(cls);
  const pass = passLabel || (nextClass === '6e' ? 'Admis au CEPD' : 'Passe');
  const colCount = 13;
  const firstPageRows = 20;
  const firstChunk = list.slice(0, firstPageRows);
  const continuationChunk = list.slice(firstPageRows);
  const yearLabel = schoolYear || cls?.year || '—';
  const cebLabel = cebName || 'BAGRÉ';

  const decisionStyle = decision => {
    const value = String(decision || '');
    if (/d[ée]c[ée]d|deces/i.test(value)) return 'color:#7f1d1d;font-weight:800;';
    if (/redoubl/i.test(value)) return 'color:#dc2626;font-weight:700;';
    if (/passe|promu|admis/i.test(value)) return 'color:#15803d;font-weight:700;';
    return 'color:#0f172a;font-weight:700;';
  };

  const renderRow = (r, globalIndex) => {
    const deces = isDecesRow(r) || String(r.decision || '') === 'Décédé';
    const rg = deces ? '—' : (r.abandon ? 'A' : (r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : '—'));
    const genderColor = r.isGirl ? '#dc2626' : '#0f172a';
    const genderTextStyle = `color:${genderColor};`;
    const genderBoldStyle = `color:${genderColor};font-weight:700;`;
    const nameStyle = `color:${genderColor};font-weight:700;`;
    const annualTxt = deces ? '—' : (r.abandon ? '0.00' : (r.annual != null ? Number(r.annual).toFixed(2) : '—'));
    const decision = deces ? 'Décédé' : String(r.decision || (editable ? pass : ''));
    const ageLabel = ageFromBirthDate(r.s) || '—';
    const scolarite = computeStudentScolarite(r.s, cls?.level || cls?.niveau || cls?.name || '');
    const handicapType = (r.s?.is_handicap || String(r.s?.handicap || '').trim() || getHandicapCode(r.s)) ? getHandicapCode(r.s) : '';
    const handicapStyle = handicapType ? 'color:#dc2626;font-weight:700;' : genderTextStyle;
    const t1Style = 'color:#1d4ed8;background:#eff6ff;font-weight:700;';
    const t2Style = 'color:#6d28d9;background:#f5f3ff;font-weight:700;';
    const t3Style = 'color:#b45309;background:#fffbeb;font-weight:700;';
    const annualStyle = 'color:#15803d;background:#f0fdf4;font-weight:700;';
    const checked = /redoubl/i.test(decision) ? ' checked' : '';
    const numberCell = showChecks && !deces && !r.abandon
      ? `<label class="prop-redoubler-cell"><input type="checkbox" class="prop-redoubler-check no-print" data-redoubler-id="${esc(r.s.id)}"${checked} aria-label="Redoubler ${esc(r.s.full_name || '')}"><span class="prop-row-number">${globalIndex + 1}</span></label>`
      : `${globalIndex + 1}`;
    return `<tr style="${genderTextStyle}">
      <td class="prop-num-cell" style="${genderBoldStyle}">${numberCell}</td>
      <td class="nom-cell" style="${nameStyle}">${esc(r.s.full_name || '')}</td>
      <td class="prop-center-cell" style="${genderBoldStyle}">${r.s.gender === 'M' ? 'M' : (r.s.gender === 'F' ? 'F' : '—')}</td>
      <td class="prop-center-cell" style="${genderTextStyle}">${esc(ageLabel)}</td>
      <td class="prop-center-cell" style="${genderTextStyle}">${scolarite > 0 ? String(scolarite).padStart(2, '0') : '—'}</td>
      <td class="prop-center-cell" style="${handicapStyle}">${esc(handicapType)}</td>
      <td class="prop-center-cell" style="${t1Style}">${r.t1 != null ? Number(r.t1).toFixed(2) : '—'}</td>
      <td class="prop-center-cell" style="${t2Style}">${r.t2 != null ? Number(r.t2).toFixed(2) : '—'}</td>
      <td class="prop-center-cell" style="${t3Style}">${r.t3 != null ? Number(r.t3).toFixed(2) : '—'}</td>
      <td class="prop-center-cell" style="${annualStyle}">${annualTxt}</td>
      <td class="prop-center-cell" style="${genderBoldStyle}">${esc(rg)}</td>
      <td class="prop-decision-cell" style="${decisionStyle(decision)}">${esc(decision)}</td>
      <td class="prop-cceb-cell" style="${genderTextStyle}">${editable
        ? `<input type="text" class="fin-annee-cceb no-print-input" data-id="${esc(r.s.id)}" value="${esc(r.ccebDecision || '')}" placeholder="" style="color:${genderColor}">`
        : esc(r.ccebDecision || '')}</td>
    </tr>`;
  };

  const tableHTML = (chunk, startIndex) => `
    <table class="prop-list-table">
      <colgroup>
        <col class="col-num">
        <col class="col-name">
        <col class="col-narrow"><col class="col-narrow"><col class="col-narrow"><col class="col-narrow">
        <col class="col-narrow"><col class="col-narrow"><col class="col-narrow">
        <col class="col-narrow"><col class="col-narrow">
        <col class="col-decision">
        <col class="col-cceb">
      </colgroup>
      <thead>
        <tr>
          <th class="prop-num-cell">N°</th>
          <th class="prop-name-head">Nom et Prénom(s)</th>
          <th class="vertical-header">Sexe</th>
          <th class="vertical-header">Âge</th>
          <th class="vertical-header">Scolarité</th>
          <th class="vertical-header">Handicap</th>
          <th class="vertical-header">Moy. T1</th>
          <th class="vertical-header">Moy. T2</th>
          <th class="vertical-header">Moy. T3</th>
          <th class="vertical-header">Moy. Gén.</th>
          <th class="vertical-header">Rang</th>
          <th class="prop-decision-head">Proposition</th>
          <th class="prop-cceb-head">Décision du CCEB</th>
        </tr>
      </thead>
      <tbody>
        ${chunk.map((r, i) => renderRow(r, startIndex + i)).join('') || `<tr><td colspan="${colCount}" style="text-align:center;padding:8px">Aucun élève</td></tr>`}
      </tbody>
    </table>`;

  const headerHTML = `
    <div class="prop-list-header">
      <div class="prop-list-header-left">
        <div>Circonscription d'Éducation de Base de ${esc(cebLabel)}</div>
        <div>École : ${esc(schoolName || '—')}</div>
        <div>Classe : ${esc(formatClassName(cls))}</div>
      </div>
      <div class="prop-list-header-right">Année scolaire : ${esc(yearLabel)}</div>
    </div>
    <div class="prop-list-title">PROPOSITIONS DE FIN D'ANNÉE</div>`;

  return `
    <style>
      @page { size: A4 landscape; margin: 5mm; }
      @page finAnneeListe { size: A4 landscape; margin: 5mm; }
      .fin-annee-liste-sheet { page: finAnneeListe; width:100%; max-width:297mm; box-sizing:border-box; background:#fff; border:2px solid #1e293b; outline:1px solid #1e293b; outline-offset:-4px; padding:6mm; margin:0 auto 16px; }
      .proposition-pages { width:100%; overflow:visible; }
      .prop-table-wrap { width:100%; overflow:visible; }
      .prop-list-header { display:flex; justify-content:space-between; align-items:flex-start; gap:14px; border-bottom:2px solid #000; padding-bottom:6px; margin-bottom:10px; font-size:11px; line-height:1.4; font-weight:700; }
      .prop-list-header-left { text-align:left; }
      .prop-list-header-right { text-align:right; white-space:nowrap; }
      .prop-list-title { margin:0 0 8px; text-align:center; font-size:16px; font-weight:800; text-transform:uppercase; }
      .prop-list-table { width:100%; border-collapse:collapse; background:#fff; table-layout:fixed; font-size:9.5pt; }
      .prop-list-table .col-num { width:38px; }
      .prop-list-table .col-name { width:auto; min-width:190px; }
      .prop-list-table .col-narrow { width:42px; }
      .prop-list-table .col-decision { width:110px; min-width:95px; }
      .prop-list-table .col-cceb { width:105px; }
      .prop-list-table th, .prop-list-table td { border:1px solid #000; padding:5px 6px; font-size:9pt; line-height:1.15; vertical-align:middle; overflow-wrap:break-word; word-wrap:break-word; }
      .prop-list-table th { background:#f1f5f9; font-weight:700; white-space:normal; }
      .prop-list-table .vertical-header { width:42px; min-width:38px; max-width:46px; height:82px; padding:4px 2px; writing-mode:vertical-rl; -webkit-writing-mode:vertical-rl; transform:rotate(180deg); white-space:nowrap; text-align:center; vertical-align:middle; }
      .prop-list-table .prop-num-cell { width:38px; text-align:center; padding-left:2px; padding-right:2px; }
      .prop-list-table .prop-name-head { text-align:left; white-space:nowrap; }
      .prop-list-table td.nom-cell { min-width:190px; text-align:left; padding:5px 8px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .prop-list-table .prop-center-cell { text-align:center; }
      .prop-list-table .prop-decision-head,
      .prop-list-table .prop-decision-cell { min-width:95px; text-align:center; font-weight:700; }
      .prop-list-table .prop-cceb-head,
      .prop-list-table .prop-cceb-cell { text-align:center; }
      .prop-list-table .no-print-input { width:100%; min-width:0; box-sizing:border-box; font-size:9pt; padding:2px; border:1px solid #94a3b8; background:#fff; }
      .prop-redoubler-cell { display:inline-flex; align-items:center; justify-content:center; gap:3px; white-space:nowrap; }
      .prop-redoubler-cell input { width:13px; height:13px; margin:0; accent-color:#dc2626; }
      .prop-row-number { font-weight:700; }
      @media screen {
        .prop-continued-wrap .prop-list-table thead { display:none; }
        .prop-continued-wrap { margin-top:-1px; }
      }
      @media print {
        .proposition-pages { overflow:visible !important; }
        .fin-annee-liste-sheet { padding:3mm !important; border:2px solid #1e293b !important; outline:1px solid #1e293b !important; outline-offset:-4px !important; margin:0 !important; }
        .prop-list-table { font-size:8pt !important; }
        .prop-list-table th, .prop-list-table td { padding:4px 3px !important; font-size:8pt !important; line-height:1.05 !important; }
        .prop-list-table .vertical-header { height:82px !important; padding:3px 2px !important; white-space:nowrap !important; }
        .prop-list-table thead { display:table-header-group !important; }
        .prop-list-table tr { break-inside:avoid !important; page-break-inside:avoid !important; }
        .prop-continued-wrap { break-before:page !important; page-break-before:always !important; margin-top:0 !important; }
        .prop-continued-wrap .prop-list-table thead { display:table-header-group !important; }
        .prop-list-table .no-print { display:none !important; }
        .prop-list-table .no-print-input { border:none !important; background:transparent !important; padding:0 !important; appearance:none; -webkit-appearance:none; }
        .prop-list-table select.no-print-input { color:#000 !important; }
      }
    </style>
    <div class="proposition-pages">
      <div class="proposition-sheet landscape-sheet fin-annee-liste-sheet prop-main-sheet">
        ${headerHTML}
        <div class="prop-table-wrap">${tableHTML(firstChunk, 0)}</div>
        ${continuationChunk.length ? `<div class="prop-table-wrap prop-continued-wrap">${tableHTML(continuationChunk, firstPageRows)}</div>` : ''}
      </div>
      ${closingHTML || ''}
    </div>`;
}

/** Export Excel de la Proposition : liste nominative + fiche statistique. */
export function exportPropositionXLSX({
  rows = [], schoolName = '', className = '', schoolYear = '', filename
} = {}) {
  const listHeader = ['N°', 'Nom et Prénom(s)', 'Sexe', 'Âge', 'Scolarité', 'Handicap', 'Moy. T1', 'Moy. T2', 'Moy. T3', 'Moy. Gén.', 'Rang', 'Proposition', 'Décision du CCEB'];
  const listRows = (rows || []).map((r, i) => {
    const deces = isDecesRow(r) || String(r.decision || '') === 'Décédé';
    const rg = deces ? '—' : (r.abandon ? 'A' : (r.rankInfo ? rankSuffix(r.rankInfo.rank, r.isGirl, r.rankInfo.tie) : ''));
    const annual = deces ? '—' : (r.abandon ? '0.00' : (r.annual != null ? Number(r.annual).toFixed(2) : ''));
    const scolarite = computeStudentScolarite(r.s, '');
    return [
      i + 1,
      r.s?.full_name || '',
      r.s?.gender === 'M' ? 'M' : (r.s?.gender === 'F' ? 'F' : ''),
      ageFromBirthDate(r.s),
      scolarite > 0 ? String(scolarite).padStart(2, '0') : '',
      getHandicapCode(r.s),
      r.t1 ?? '', r.t2 ?? '', r.t3 ?? '', annual, rg,
      deces ? 'Décédé' : (r.decision || ''), r.ccebDecision || ''
    ];
  });
  const stats = computeFinAnneeStats(rows || []);
  downloadXLSX(filename || `proposition_fin_annee_${String(className || 'classe').replace(/\s+/g, '_')}.xlsx`, [
    {
      name: 'Liste nominative',
      rows: [
        ['CEB de BAGRÉ'],
        [`École : ${schoolName || ''}`],
        [`Classe : ${className || ''}`, '', '', `Année scolaire : ${schoolYear || ''}`],
        ["PROPOSITIONS DE FIN D'ANNÉE"],
        [],
        listHeader,
        ...listRows
      ]
    },
    { name: 'Fiche statistique', rows: finAnneeStatsToAOA({ stats, schoolName, className, schoolYear }) }
  ]);
}

export function renderFinAnneeClosingSheetHTML({
  rows, stats: statsIn, schoolName = '', className = '', schoolYear = '',
  directorName = '', teacherName = '', directorStampHTML = '',
  directorSignatureUrl = '', teacherSignatureUrl = '',
  chefName = '', chefStampHTML = '', chefSignatureUrl = '',
  teacherSigners = [], editable = false, idPrefix = 'finstats',
  titleScope = '', pageBreakBefore = false,
  teachersTitle = "Les Titulaires de l'école",
  directorTitle = 'Le / La Directeur / Directrice de l\'école',
  chefTitle = 'Le Chef de la Circonscription (CEB de Bagré)'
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
  const cell = (blockKey, field, count, key, color) => editable && field !== 'deces'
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
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:2px solid #0f172a;padding-bottom:6px;margin-bottom:8px">
      <div style="font-size:9px;line-height:1.4;font-weight:700;text-align:left">
        <div>CEB de Bagré</div>
        <div>École : ${esc(schoolName || '—')}</div>
        <div>Classe : ${esc(className || '—')}</div>
      </div>
      <div style="text-align:center;flex:1">
        <div style="font-size:16px;font-weight:900;letter-spacing:.3px">FICHE STATISTIQUE DE FIN D'ANNÉE</div>
        <div style="margin-top:2px;font-weight:700;font-size:9px">Année scolaire : ${esc(schoolYear || '—')}</div>
      </div>
      <div style="min-width:130px"></div>
    </div>
    <div style="text-align:right;font-size:8px;line-height:1.2;max-width:100%;margin-bottom:8px">
      DM : Déficience Motrice ; DA : Déficience Auditive ; DV : Déficience Visuelle ; TL : Trouble de Langage ; DI : Déficience Intellectuelle ; Al : Albinos ; P : Poly handicap ; N : Nanisme, petite taille ; E : Épilepsie ; D : Drépanocytose ; A : Autres
    </div>
    <div style="text-align:center;font-size:14px;font-weight:800;letter-spacing:.3px;margin:0 0 8px">TABLEAU RÉCAPITULATIF</div>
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
      ${signBlock(teachersTitle, teacherSignatures)}
      ${signBlock(directorTitle, directorSignature)}
      ${signBlock(chefTitle, chefSignature)}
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
    if (!editable || field === 'deces') return cellGFT(value, color, false);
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
        <div>CEB de Bagré</div>
        <div>École : ${esc(schoolName || '—')}</div>
        <div>Classe : ${esc(className || '—')}</div>
      </div>
      <div style="text-align:center;flex:1">
        <div style="font-size:20px;font-weight:900;letter-spacing:.4px">TABLEAU STATISTIQUE DE FIN D'ANNÉE</div>
        <div style="margin-top:4px;font-weight:700">${esc(titleScope || ('Année scolaire : ' + (schoolYear || '—')))}</div>
      </div>
      <div style="width:160px"></div>
    </div>
    <div class="table-wrap" style="overflow:auto">
      <table>
        <thead>
          <tr>
            <th rowspan="2" style="border:1px solid #334155;padding:6px;text-align:left;background:#f1f5f9;min-width:170px">Bloc / Indicateur</th>
            ${group("Effectif en début d'année")}${group("Effectif en fin d'année")}${group('Promus')}${group('Redoublants')}${group('Abandons')}${group('Transferts')}${group('Décès')}
          </tr>
          <tr style="background:#f8fafc">${gftHead()}${gftHead()}${gftHead()}${gftHead()}${gftHead()}${gftHead()}${gftHead()}</tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;gap:24px;margin-top:28px;align-items:flex-end">
      ${signBlock('Le Maître chargé du cours', teacherName, teacherSignatureUrl)}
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
