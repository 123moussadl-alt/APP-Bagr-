/**
 * Chargeur de contexte de l'agent : scanner universel des vues/boutons,
 * lecture silencieuse des données Supabase (client actif uniquement) et
 * mémoire multi-base (clé = province + utilisateur + rôle + école + année).
 */

import { getActiveProvince } from '../config/nakambeRegistry.js';
import { getActiveCeb } from '../utils/provinceSelector.js';
import { normalizeSchoolYear } from '../utils/school-year.js';
import { sortStudents, isActiveStudent } from '../utils/students.js';

/**
 * L'assistant est réservé aux espaces Titulaire et Directeur
 * (y compris un directeur basculé en mode classe / isDualDirector).
 */
export function isAgentAllowedRole(state = {}) {
  const profile = state.profile || {};
  const real = state.realProfile || {};
  const role = String(profile.role || '').trim().toLowerCase();
  const realRole = String(real.role || '').trim().toLowerCase();
  if (role === 'titulaire' || role === 'directeur') return true;
  if (state.isDualDirector && (role === 'titulaire' || realRole === 'directeur')) return true;
  return false;
}

/** Liste active triée comme l'interface officielle (numéros d'ordre 1..N). */
export function orderedActiveStudents(data = {}, classId = '') {
  const pool = (Array.isArray(data.students) ? data.students : []).filter(s => {
    if (!s || !isActiveStudent(s)) return false;
    const cid = String(s.class_id || s.classe_id || '');
    return !classId || !cid || cid === String(classId);
  });
  return sortStudents(pool.slice());
}

/* ------------------------------------------------------------------ */
/* Catalogue statique des vues et onglets (complété par le DOM vivant) */
/* ------------------------------------------------------------------ */

export const ROLE_VIEWS = {
  titulaire: [
    ['maclasse', 'Ma classe'], ['eleves', 'Élèves'], ['cartes-scolaires', 'Cartes scolaires'],
    ['registre', "Registre d'appel"], ['matieres', 'Matières'], ['notes', 'Cahier de notes'],
    ['bulletins', 'Bulletins trimestriels'], ['bulletins-annuels', 'Bulletins annuels'],
    ['synthese', 'Fiche Synthèse'], ['class-synthese', 'Synoptique de la classe'],
    ['school-synthese', "Synoptique de l'école"], ['annuel', 'Moyenne annuelle'],
    ['proposition', "Proposition fin d'année"], ['evaluer', 'Évaluer une classe'],
    ['examblanc', 'Noter un examen blanc'], ['mutuelle', 'Mutuelle CEB'], ['export', 'Exports']
  ],
  directeur: [
    ['ecole', 'Mon école'], ['classes', 'Toutes les classes'], ['eleves', 'Élèves'],
    ['fiche-synthese', 'Fiche Synthèse'], ['class-synthese', 'Synoptique de la classe'],
    ['school-synthese', "Synoptique de l'école"], ['effectifs', 'Effectifs centralisés'],
    ['registre', "Registre d'appel"], ['proposition', "Proposition de fin d'année"],
    ['annee-scolaire', 'Année scolaire & Report'], ['examens-blancs', 'Créer un examen blanc'],
    ['agents', 'Présence des agents'], ['evaluer', 'Évaluer une classe'],
    ['bulletins', 'Bulletins'], ['cartes-scolaires', 'Cartes scolaires (CM2)'],
    ['mutuelle', 'Mutuelle CEB']
  ],
  encadreur: [
    ['ecoles', 'Mes écoles'], ['fiche-synthese', 'Fiche Synthèse'], ['synthese', 'Synthèse Examens Blancs'],
    ['school-synthese', "Synoptique de l'école"], ['class-synthese', 'Synoptique de la classe'],
    ['registre', "Registre d'appel"], ['proposition', "Proposition de fin d'année"],
    ['examens-blancs', 'Examens Blancs'], ['examens-noter', 'Noter un examen blanc'],
    ['bilan-examens-blancs', 'Bilan Examens Blancs CEB'], ['ceb-synthese', 'Synthèse CEB'],
    ['mutuelle', 'Mutuelle CEB']
  ],
  'chef-ceb': [
    ['fiches', 'Fiche Synthèse'], ['examens-blancs', 'Examens Blancs'],
    ['bilan-examens-blancs', 'Bilan Examens Blancs CEB'], ['synoptique', "Synoptique de l'école"],
    ['ceb-synthese', 'Synthèse CEB'], ['registres', "Registre d'appel journalier & Fiche d'arrêt mensuel"],
    ['agents', 'Liste de tous les agents de la CEB'], ['directeurs', 'Liste des Directeurs et Contacts'],
    ['fin-annee', "Proposition de fin d'année"], ['mutuelle', 'Mutuelle CEB'],
    ['bureau-mutuelle', 'Bureau de la Mutuelle CEB']
  ],
  'chef-personnel': [
    ['personnel', 'Personnel de la CEB'], ['agent-reports', 'Bilans mensuels des agents (par école)'],
    ['mutuelle', 'Mutuelle CEB']
  ],
  statisticien: [['stats', 'ESH / EDF'], ['mutuelle', 'Mutuelle CEB']],
  'responsable-examens': [['examens', 'Examens'], ['mutuelle', 'Mutuelle CEB']],
  'agent-bureau-ceb': [['profil', 'Mon profil']],
  'admin-principal': [
    ['year', 'Année Scolaire & Clôture'], ['users', 'Comptes & Utilisateurs'],
    ['notes', 'Suivi des notes saisies'], ['cartes', 'Cartes scolaires (CM2)'],
    ['recap', 'Suivi par CEB & École'], ['settings', 'Paramètres de la plateforme']
  ]
};

export const VIEW_CATALOG = (() => {
  const out = [];
  const seen = new Set();
  Object.entries(ROLE_VIEWS).forEach(([role, views]) => {
    views.forEach(([id, label]) => {
      const key = `${role}:${id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const isAdminTab = role === 'admin-principal';
      out.push({
        id,
        type: isAdminTab ? 'admin-tab' : 'view',
        role,
        label,
        keywords: `${id} ${label} ${role}`,
        selector: isAdminTab ? `[data-admin-tab="${id}"]` : `[data-view="${id}"]`
      });
    });
  });
  // Paramètres & sauvegarde (modales globales)
  out.push({ id: 'settings', type: 'action', role: '*', label: 'Paramètres', keywords: 'parametres reglages theme mot de passe profil sauvegarde', selector: '[data-action="open-settings"]' });
  out.push({ id: 'backup', type: 'action', role: '*', label: 'Sauvegarder mes données', keywords: 'sauvegarde backup google drive pack excel', selector: '[data-action="quick-backup"]' });
  return out;
})();

/* ------------------------------------------------------------------ */
/* Scanner DOM en temps réel                                           */
/* ------------------------------------------------------------------ */

const CRITICAL_RE = /(supprim|delete|retir|effac|clotur|cloture|reinitialis|reset|valider|valide|enregistr|save|payer|encaiss|vis[ée]r|viser|termin|migr|report|verrouill|debloqu|liberer|desactiv|activer|gener|importer|restaur|arreter|arrete)/i;

export function isCriticalLabel(label = '', action = '') {
  return CRITICAL_RE.test(`${label} ${action || ''}`);
}

function labelOf(el) {
  return String(
    el.getAttribute('aria-label')
    || el.getAttribute('title')
    || el.textContent
    || el.value
    || ''
  ).replace(/\s+/g, ' ').trim().slice(0, 140);
}

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  try {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch (_) {
    return true;
  }
}

/**
 * Scanne tous les boutons, onglets, liens et contrôles de l'interface
 * (active ou modale). Retourne des entrées normalisées.
 */
export function scanDomActions(root = document) {
  const items = [];
  const seen = new Set();
  const selector = [
    'button', '[role="button"]', '[data-action]', '[data-view]', '[data-tab]',
    '[data-admin-tab]', '[data-mut-action]', '[data-term]', 'a.btn'
  ].join(',');
  Array.from(root.querySelectorAll(selector)).forEach(el => {
    if (el.closest('#educ-agent-root')) return;
    const ds = el.dataset || {};
    const action = ds.action || '';
    const view = ds.view || '';
    const tab = ds.tab || '';
    const adminTab = ds.adminTab || '';
    const mutAction = ds.mutAction || '';
    const term = ds.term || '';
    if (!action && !view && !tab && !adminTab && !mutAction && !term && el.tagName !== 'BUTTON') return;
    const label = labelOf(el);
    if (!label && !action && !mutAction) return;
    const key = [action, view, tab, adminTab, mutAction, term, label].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    const critical = isCriticalLabel(label, action || mutAction || '');
    items.push({
      key,
      tag: el.tagName.toLowerCase(),
      label,
      action,
      view,
      tab,
      adminTab,
      mutAction,
      term,
      critical,
      visible: isVisible(el),
      selector: action ? `[data-action="${action}"]`
        : view ? `[data-view="${view}"]`
          : adminTab ? `[data-admin-tab="${adminTab}"]`
            : tab ? `[data-tab="${tab}"]`
              : mutAction ? `[data-mut-action="${mutAction}"]`
                : term ? `[data-term="${term}"]` : '',
      keywords: [label, action, view, tab, adminTab, mutAction, term].filter(Boolean).join(' ')
    });
  });
  return items;
}

/** Retrouve un élément DOM réel correspondant à une entrée scannée. */
export function findDomElement(item) {
  if (!item) return null;
  const root = document;
  const trySelectors = [];
  if (item.mutAction) trySelectors.push(`[data-mut-action="${item.mutAction}"]`);
  if (item.adminTab) trySelectors.push(`[data-admin-tab="${item.adminTab}"]`);
  if (item.view) trySelectors.push(`[data-view="${item.view}"]`);
  if (item.action) trySelectors.push(`[data-action="${item.action}"]`);
  if (item.tab) trySelectors.push(`[data-tab="${item.tab}"]`);
  if (item.term) trySelectors.push(`[data-term="${item.term}"]`);
  for (const sel of trySelectors) {
    const list = Array.from(root.querySelectorAll(sel)).filter(el => !el.closest('#educ-agent-root'));
    const visible = list.find(isVisible);
    if (visible) return visible;
    if (list.length) return list[0];
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Accès Supabase : lecture seule, paginée, avec détection de colonnes */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 1000;
const MAX_PAGES = 8;

async function fetchAll(buildQuery, maxPages = MAX_PAGES) {
  const merged = [];
  const seenIds = new Set();
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * PAGE_SIZE;
    try {
      const query = buildQuery();
      const result = await (query && typeof query.range === 'function'
        ? query.range(from, from + PAGE_SIZE - 1)
        : query);
      if (!result || result.error || !Array.isArray(result.data)) {
        return { data: merged, error: result && result.error ? result.error : null };
      }
      result.data.forEach(row => {
        if (row && row.id != null) {
          const id = String(row.id);
          if (seenIds.has(id)) return;
          seenIds.add(id);
        }
        merged.push(row);
      });
      if (result.data.length < PAGE_SIZE) break;
    } catch (error) {
      return { data: merged, error };
    }
  }
  return { data: merged, error: null };
}

async function safeTable(getSupabase, table, buildQuery, options = {}) {
  const client = typeof getSupabase === 'function' ? getSupabase() : getSupabase;
  if (!client || typeof client.from !== 'function') return { data: [], error: new Error('Client Supabase indisponible') };
  const attempts = Array.isArray(buildQuery) ? buildQuery : [buildQuery];
  let lastError = null;
  for (const attempt of attempts) {
    try {
      const res = await fetchAll(() => attempt(client), options.maxPages || MAX_PAGES);
      if (!res.error) return res;
      lastError = res.error;
    } catch (error) {
      lastError = error;
    }
  }
  return { data: [], error: lastError };
}

const columnCache = new WeakMap();

/** Détecte les colonnes réelles d'une table en lisant une ligne existante. */
export async function detectColumns(supabase, table) {
  if (!supabase || typeof supabase.from !== 'function') return [];
  let perClient = columnCache.get(supabase);
  if (!perClient) { perClient = new Map(); columnCache.set(supabase, perClient); }
  if (perClient.has(table)) return perClient.get(table) || [];
  try {
    const { data, error } = await supabase.from(table).select('*').limit(1);
    if (error || !Array.isArray(data) || !data.length) {
      perClient.set(table, []);
      return [];
    }
    const cols = Object.keys(data[0] || {});
    perClient.set(table, cols);
    return cols;
  } catch (_) {
    perClient.set(table, []);
    return [];
  }
}

export function forgetDetectedColumns(supabase, table) {
  const perClient = columnCache.get(supabase);
  if (perClient) {
    if (table) perClient.delete(table);
    else perClient.clear();
  }
}

/* ------------------------------------------------------------------ */
/* Contexte & identité                                                 */
/* ------------------------------------------------------------------ */

export function getContextInfo(state = {}) {
  const profile = state.profile || {};
  let ceb = '';
  try { ceb = getActiveCeb() || ''; } catch (_) { ceb = ''; }
  if (!ceb) {
    try { ceb = getActiveProvince()?.defaultCeb || ''; } catch (_) { ceb = ''; }
  }
  ceb = ceb || profile.ceb_nom || profile.structure || 'CEB';
  const school = state.ecole?.name || profile.ecole_nom || profile.school_name || '';
  const roleLabels = {
    titulaire: 'Titulaire', directeur: 'Directeur', encadreur: 'Encadreur',
    chef_ceb: 'Chef CEB', chef_personnel: 'Chef du Personnel', statisticien: 'Statisticien',
    responsable_examens: 'Responsable Examens', super_admin: 'Super Admin',
    agent_bureau_ceb: 'Agent de bureau CEB', mutuelle: 'Mutuelle'
  };
  const role = state.realProfile?.role || profile.role || '';
  return {
    ceb,
    school,
    role,
    roleLabel: roleLabels[role] || role || 'Utilisateur',
    year: normalizeSchoolYear(state.activeSchoolYear) || state.activeSchoolYear || '',
    provinceId: (() => { try { return getActiveProvince()?.id || ''; } catch (_) { return ''; } })(),
    className: state.classe?.name || profile.classe_tenue || profile.classe_niveau || ''
  };
}

export function contextBadge(state) {
  const info = getContextInfo(state);
  return [info.ceb, info.school, info.roleLabel].filter(Boolean).join(' · ');
}

export function contextCardLine(state) {
  const info = getContextInfo(state);
  return `CEB active : <strong>${escapeHtml(info.ceb)}</strong>`
    + (info.school ? ` — École : <strong>${escapeHtml(info.school)}</strong>` : '')
    + ` — Rôle : <strong>${escapeHtml(info.roleLabel)}</strong>`
    + (info.year ? ` — Année : <strong>${escapeHtml(info.year)}</strong>` : '');
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

/* ------------------------------------------------------------------ */
/* Chargement silencieux des données                                   */
/* ------------------------------------------------------------------ */

const DATA_CACHE = new Map();

export function invalidateContext(table) {
  if (!table) { DATA_CACHE.clear(); return; }
  DATA_CACHE.clear();
}

export function clearContextCache() {
  DATA_CACHE.clear();
}

function scopeOf(state = {}) {
  const profile = state.profile || {};
  const role = state.realProfile?.role || profile.role || '';
  const classId = state.classe?.id || profile.class_id || profile.classe_id || '';
  const schoolId = state.ecole?.id || profile.school_id || profile.ecole_id || '';
  const isClassRole = role === 'titulaire' || (state.isDualDirector && state.view === 'titulaire');
  return {
    role,
    userId: state.user?.id || profile.id || '',
    classId,
    schoolId,
    isClassRole,
    year: state.activeSchoolYear || ''
  };
}

/**
 * Charge (SELECT uniquement) les données utiles au brain, avec cache.
 * Renvoie toujours un objet complet, même partiel.
 */
export async function loadWorkspaceData(getSupabase, state = {}, options = {}) {
  if (!isAgentAllowedRole(state)) {
    // Rôle non autorisé : aucune requête Supabase, aucune donnée chargée.
    return {
      loadedAt: Date.now(), scope: scopeOf(state), errors: ['Accès assistant réservé aux titulaires et directeurs'],
      schools: [], classes: [], students: [], matieres: [], notes: [], presences: [],
      profiles: [], cotisations: [], operations: [], registreConfigs: [],
      presencesAgents: [], finAnneeDecisions: [], pai: [], exams: []
    };
  }
  const sc = scopeOf(state);
  let provinceId = '';
  try { provinceId = getActiveProvince()?.id || ''; } catch (_) {}
  const key = [provinceId, sc.userId, sc.role, sc.isClassRole ? sc.classId : sc.schoolId, sc.year, state.view || ''].join('|');
  if (!options.force && DATA_CACHE.has(key)) return DATA_CACHE.get(key);

  const data = {
    loadedAt: Date.now(),
    scope: sc,
    errors: [],
    schools: [], classes: [], students: [], matieres: [], notes: [], presences: [],
    profiles: [], cotisations: [], operations: [], registreConfigs: [],
    presencesAgents: [], finAnneeDecisions: [], pai: [], exams: []
  };
  const supabase = typeof getSupabase === 'function' ? getSupabase() : getSupabase;
  if (!supabase || typeof supabase.from !== 'function') {
    data.errors.push('Client Supabase indisponible');
    DATA_CACHE.set(key, data);
    return data;
  }
  const onErr = (label, res) => {
    if (res && res.error) data.errors.push(`${label} : ${res.error.message || res.error}`);
  };

  // 1. Écoles + classes (nécessaires pour le périmètre)
  const [schoolsRes, classesRes] = await Promise.all([
    safeTable(supabase, 'schools', [
      c => c.from('schools').select('id,name,ceb,ceb_nom,code_ecole,director_name,address').order('name'),
      c => c.from('schools').select('id,name,ceb,code_ecole').order('name'),
      c => c.from('schools').select('*').order('name')
    ]),
    safeTable(supabase, 'classes', [
      c => (sc.schoolId && sc.isClassRole === false
        ? c.from('classes').select('*').eq('school_id', sc.schoolId).order('name')
        : c.from('classes').select('*').order('name'))
    ])
  ]);
  data.schools = schoolsRes.data || [];
  onErr('schools', schoolsRes);
  let classes = classesRes.data || [];
  onErr('classes', classesRes);
  if (!classes.length && sc.schoolId) {
    // Directeur/Titulaire : si la première requête a échoué ou renvoie vide, on retente sans filtre.
    const retry = await safeTable(supabase, 'classes', [c => c.from('classes').select('*').order('name')]);
    classes = retry.data || [];
  }
  // Filtre école/classes selon le périmètre
  if (sc.schoolId && sc.role !== 'super_admin' && !['chef_ceb', 'chef_personnel', 'statisticien', 'encadreur', 'responsable_examens', 'mutuelle', 'agent_bureau_ceb'].includes(sc.role)) {
    const scoped = classes.filter(c => String(c.school_id || c.ecole_id || '') === String(sc.schoolId));
    if (scoped.length) classes = scoped;
  }
  const classIds = classes.map(c => c.id).filter(Boolean);
  const targetClassIds = sc.isClassRole && sc.classId ? [sc.classId] : classIds;
  data.classes = classes;

  const inList = (ids) => ids.filter(Boolean).slice(0, 80);
  const buildListQuery = (client, table, column, ids, orderCol, select = '*') => {
    let q = client.from(table).select(select);
    if (ids.length) q = q.in(column, inList(ids));
    if (orderCol) q = q.order(orderCol, { ascending: false });
    return q;
  };

  // 2. Élèves
  const studentsPromise = (async () => {
    if (sc.isClassRole && sc.classId) {
      const res = await safeTable(supabase, 'students', [
        c => c.from('students').select('*').eq('class_id', sc.classId),
        c => c.from('students').select('*').eq('classe_id', sc.classId)
      ]);
      if (!res.error && res.data.length) return res;
    }
    if (sc.schoolId && !['super_admin', 'chef_ceb', 'chef_personnel', 'statisticien', 'encadreur', 'responsable_examens', 'mutuelle'].includes(sc.role)) {
      const res = await safeTable(supabase, 'students', [c => c.from('students').select('*').eq('school_id', sc.schoolId)]);
      if (!res.error && res.data.length) return res;
    }
    return safeTable(supabase, 'students', [c => c.from('students').select('*')], { maxPages: 10 });
  })();

  const matieresPromise = safeTable(supabase, 'matieres', [
    c => (targetClassIds.length
      ? buildListQuery(c, 'matieres', 'class_id', targetClassIds)
      : c.from('matieres').select('*'))
  ]);

  const notesPromise = (async () => {
    const attempts = [];
    if (targetClassIds.length) {
      attempts.push(c => c.from('notes').select('*').in('class_id', inList(targetClassIds)).order('id'));
      attempts.push(c => c.from('notes').select('*').in('classe_id', inList(targetClassIds)).order('id'));
    }
    attempts.push(c => c.from('notes').select('*').order('id'));
    return safeTable(supabase, 'notes', attempts, { maxPages: 10 });
  })();

  const presencesPromise = (async () => {
    const attempts = [];
    if (targetClassIds.length) {
      attempts.push(c => c.from('presences').select('*').in('classe_id', inList(targetClassIds)).order('date_jour', { ascending: false }));
      attempts.push(c => c.from('presences').select('*').in('class_id', inList(targetClassIds)).order('date_jour', { ascending: false }));
    }
    attempts.push(c => c.from('presences').select('*').order('date_jour', { ascending: false }));
    return safeTable(supabase, 'presences', attempts);
  })();

  const profilesPromise = safeTable(supabase, 'profiles', [
    c => c.from('profiles').select('id,identifiant,full_name,nom,prenom,role,role_mutuelle,emploi,fonction,is_admin,school_id,ecole_id,ecole_nom,structure,whatsapp,whatsapp_phone,telephone,class_id,classe_id,classe_tenue,classe_niveau,active,est_actif').order('full_name'),
    c => c.from('profiles').select('id,identifiant,full_name,nom,prenom,role,emploi,fonction,is_admin,school_id,ecole_id,ecole_nom,structure,whatsapp,whatsapp_phone,telephone,class_id,classe_id,classe_tenue,classe_niveau,active,est_actif').order('full_name'),
    c => c.from('profiles').select('*')
  ], { maxPages: 3 });

  const cotisationsPromise = safeTable(supabase, 'mutuelle_cotisations', [
    c => c.from('mutuelle_cotisations').select('*').order('date_paiement', { ascending: false }),
    c => c.from('mutuelle_cotisations').select('*')
  ], { maxPages: 3 });

  const operationsPromise = safeTable(supabase, 'mutuelle_operations', [
    c => c.from('mutuelle_operations').select('*').order('date_operation', { ascending: false }),
    c => c.from('mutuelle_operations').select('*')
  ], { maxPages: 3 });

  const registrePromise = safeTable(supabase, 'registre_configs', [
    c => (targetClassIds.length
      ? c.from('registre_configs').select('*').in('classe_id', inList(targetClassIds))
      : c.from('registre_configs').select('*'))
  ]);

  const schoolIds = data.schools.map(s => s.id).filter(Boolean);
  const agentsPresencePromise = safeTable(supabase, 'presences_agents', [
    c => (sc.schoolId
      ? c.from('presences_agents').select('*').eq('ecole_id', sc.schoolId).order('date_jour', { ascending: false })
      : c.from('presences_agents').select('*').order('date_jour', { ascending: false })),
    c => (schoolIds.length
      ? c.from('presences_agents').select('*').in('ecole_id', schoolIds).order('date_jour', { ascending: false })
      : c.from('presences_agents').select('*')),
    c => c.from('presences_agents').select('*')
  ]);

  const finAnneePromise = safeTable(supabase, 'fin_annee_decisions', [
    c => (targetClassIds.length
      ? c.from('fin_annee_decisions').select('*').in('class_id', inList(targetClassIds))
      : c.from('fin_annee_decisions').select('*'))
  ]);

  const paiPromise = safeTable(supabase, 'pai', [
    c => (targetClassIds.length
      ? c.from('pai').select('*').in('classe_id', inList(targetClassIds))
      : c.from('pai').select('*'))
  ]);

  const examsPromise = safeTable(supabase, 'exam_blancs', [
    c => (targetClassIds.length
      ? c.from('exam_blancs').select('*').in('class_id', inList(targetClassIds))
      : c.from('exam_blancs').select('*'))
  ]);

  const [studentsRes, matieresRes, notesRes, presencesRes, profilesRes, cotRes, opsRes, regRes, paRes, finRes, paiRes, examsRes] = await Promise.all([
    studentsPromise, matieresPromise, notesPromise, presencesPromise, profilesPromise,
    cotisationsPromise, operationsPromise, registrePromise, agentsPresencePromise,
    finAnneePromise, paiPromise, examsPromise
  ]);

  data.students = studentsRes.data || []; onErr('students', studentsRes);
  data.matieres = matieresRes.data || []; onErr('matieres', matieresRes);
  data.notes = notesRes.data || []; onErr('notes', notesRes);
  data.presences = presencesRes.data || [];
  data.profiles = profilesRes.data || [];
  data.cotisations = cotRes.data || [];
  data.operations = opsRes.data || [];
  data.registreConfigs = regRes.data || [];
  data.presencesAgents = paRes.data || [];
  data.finAnneeDecisions = finRes.data || [];
  data.pai = paiRes.data || [];
  data.exams = examsRes.data || [];

  // Filtre de cohérence : si des classes sont connues, limiter élèves/notes au périmètre du rôle.
  if (sc.isClassRole && sc.classId && data.students.length) {
    const scopedStudents = data.students.filter(s => String(s.class_id || s.classe_id || '') === String(sc.classId));
    if (scopedStudents.length) data.students = scopedStudents;
  }

  DATA_CACHE.set(key, data);
  return data;
}
