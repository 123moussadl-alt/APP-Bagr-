import { createSchoolTools, resolveEntity, resolveEntityResolution, queryTable, aggregateStats, computeClassMetrics, summarizeActiveData, recordAudit } from './SchoolTools.js';
import { createToolRegistry } from './ToolRegistry.js';
import { detectIntentWithRules } from './intentRules.js';
import { WRITE_ROLES, isSchoolYearLocked } from '../utils/permissions.js';
import { normalizeText } from './text.js';
import { isContextFollowup, resolveFollowupTerm, updateContextFromText } from './referential.js';
import { getRoleSuggestions } from './roleProfiles.js';
import { saveFormulation } from './formulationMemory.js';
import { logMisunderstanding } from './misunderstandingLog.js';
import { normalizeInput } from './text.js';
import { analyzeRequest } from './analyzer.js';
import { runCascade } from './aiBrain.js';
import { safeBestMatch } from './phonetic.js';

const SPLIT_RE = /\s*(?:,|;|\bet puis\b|\bpuis\b|\bensuite\b|\bet\b)\s*/i;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TECHNICAL_KEYS = new Set([
  'id','uuid','created_at','updated_at','class_id','classe_id','ecole_id','school_id','eleve_id','student_id',
  'matiere_id','subject_id','trimestre','term','classe','school','total','garcons','filles','edi','handicap',
  'global','encadreur','scope','role','modules','views','table','tableA','tableB','fk','pk','columns',
  'element','tag','text','dataset','outerHTML','raw','data','type'
]);
const TECHNICAL_DATA_TOOLS = new Set([
  'info_contexte','permissions','verifier_permission','perimetre_donnees','scanner_interface',
  'decouvrir_schema','decrire_table','rechercher_croise','agreger','classement','compter_eleves'
]);
function isTechnicalValue(v) {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (UUID_RE.test(s)) return true;
  if (/^(super_admin|chef_ceb|chef_personnel|agent_bureau_ceb|titulaire|directeur|encadreur|statisticien|responsable_examens|mutuelle)$/i.test(s)) return true;
  return false;
}
function isStudentLike(v) {
  return v && typeof v === 'object' && !Array.isArray(v) && (v.full_name || (v.nom && v.prenom));
}
function isDomDescriptor(v) {
  return v && typeof v === 'object' && (v.element || v.dataset || (v.text !== undefined && v.tag !== undefined));
}
function formatResultData(data) {
  if (data == null) return '';
  if (Array.isArray(data)) {
    if (!data.length) return '';
    const rows = data.slice(0, 20);
    const lines = rows.map((r, i) => {
      if (typeof r === 'string' || typeof r === 'number') return isTechnicalValue(r) ? null : `${i + 1}. ${r}`;
      if (r && typeof r === 'object') {
        if (isDomDescriptor(r)) return null;
        const pairs = Object.entries(r)
          .filter(([k, v]) => !TECHNICAL_KEYS.has(k) && !isTechnicalValue(v) && typeof v !== 'object' && v !== null && v !== '')
          .slice(0, 6);
        if (!pairs.length) return null;
        return `${i + 1}. ` + pairs.map(([k, v]) => `${k}: ${v}`).join(' | ');
      }
      return `${i + 1}. ${r}`;
    }).filter(Boolean);
    if (!lines.length) return '';
    const suffix = data.length > 20 ? `\n... (${data.length - 20} autres)` : '';
    return '\n' + lines.join('\n') + suffix;
  }
  if (typeof data === 'object') {
    if (isStudentLike(data) || isDomDescriptor(data)) return '';
    const pairs = Object.entries(data)
      .filter(([k, v]) => !TECHNICAL_KEYS.has(k) && !isTechnicalValue(v) && typeof v !== 'object' && v !== null && v !== '')
      .slice(0, 12);
    if (!pairs.length) return '';
    return '\n' + pairs.map(([k, v]) => `${k}: ${v}`).join('\n');
  }
  return isTechnicalValue(data) ? '' : '\n' + String(data);
}

/** Type UI (profil, school, pai...) jamais utilisable comme outil. */
const CARD_UI_TYPES = /^(profil|profile|school|ecole|pai|rank|school-progress|school-users|classe|eleve|utilisateur)$/i;

/** Normalise toutes les cartes @@CARDS@@ : data-tool valide (registre), data-id, data-label. */
export function normalizeCards(cards, registryOrTools = null) {
  const registry = registryOrTools && typeof registryOrTools.has === 'function'
    ? registryOrTools
    : (registryOrTools ? { has: (n) => (registryOrTools instanceof Set ? registryOrTools : new Set(registryOrTools)).has(n) } : null);
  if (!Array.isArray(cards)) return [];
  return cards.map(c => {
    const card = c && typeof c === 'object' ? { ...c } : {};
    const raw = card.tool || card['data-tool'] || card.targetTool || '';
    let tool = typeof raw === 'string' ? raw.trim() : '';
    if (registry) {
      if (!registry.has(tool)) tool = '';
    } else if (!tool || CARD_UI_TYPES.test(tool)) {
      tool = '';
    }
    const id = card.id != null ? card.id : (card['data-id'] != null ? card['data-id'] : (card.targetId != null ? card.targetId : ''));
    const label = card.label || card['data-label'] || card.title || card.name || '';
    if (tool) {
      card.tool = tool;
      card['data-tool'] = tool;
    } else {
      delete card.tool;
      delete card['data-tool'];
    }
    card.id = id;
    card.label = label;
    card['data-id'] = id;
    card['data-label'] = label;
    if (!card.args && card.targetArgs) card.args = card.targetArgs;
    return card;
  });
}

/** En-tete court sur une ligne pour une reponse a cartes (jamais la liste en texte brut). */
export function shortCardHeader(message, maxLen = 140) {
  const s = String(message || '').replace(/@@CARDS@@[\s\S]*$/, '').trim().split(/\r?\n/)[0].trim();
  if (!s) return '';
  const first = s.match(/^[^.;!?→]+[.!?]?/);
  let header = (first ? first[0] : s).trim();
  if (header.length > maxLen) header = header.slice(0, maxLen - 1).trimEnd() + '…';
  return header;
}

function hourGreeting() {
  const h = new Date().getHours();
  return h < 18 ? 'Bonjour' : 'Bonsoir';
}

export function createAgentCore({ state, supabase, render }) {
  const { tools, ctx, confirmDeleteStudent, confirmDeleteSubject, confirmOverwriteNote, confirmOverwriteNotes, confirmClickElement, confirmDecisionFinAnnee, confirmDecisionFinAnneeList, confirmGenericWrite, confirmUniversalWrite, confirmAssistantAccess, confirmAccountAccess, confirmPointerAbsencesGroupees, confirmSaisirNotesGroupees, verifyExists, scanCurrentInterface, openOrClickUiElement } = createSchoolTools({ state, supabase, render });
  tools.push({ name: 'ouvrir_ecran', description: 'Ouvrir un ecran/onglet par son nom (clic reel).', params: { ecran_cible: 'string' }, run: async ({ ecran_cible }) => openOrClickUiElement(ecran_cible, ctx) });
  tools.push({ name: 'importer_fichier', description: 'Importer un fichier (photo, galerie, Excel, CSV, PDF) avec consigne libre.', params: { fichier: 'string?', consigne: 'string?' }, run: async ({ consigne }) => ({ ok:true, message: `Import recu. ${consigne || ''}`.trim() }) });
  const baseToolMap = Object.fromEntries(tools.map(t => [t.name, t]));
  const __aliases = {
    open_ui_element: 'cliquer_element_ui', openOrClickUiElement: 'cliquer_element_ui', cliquer_bouton: 'cliquer_element_ui', ouvrir_section: 'cliquer_element_ui', ouvrir_ecran: 'ouvrir_ecran',
    preparer_absences: 'pointer_absence', preparer_notes: 'saisir_note', pointer_agent: 'pointer_absence', evaluer_classe: 'analyser_classe', consulter_donnees: 'compter_donnees', importer_fichier: 'importer_fichier',
    creer_matiere: 'ajouter_matiere', maj_matiere: 'modifier_matiere',
    saisir_notes: 'saisir_notes_multiples', dictee_notes: 'saisir_notes_multiples',
    classement_classe: 'classement', major_classe: 'classement', premier_classe: 'classement', major: 'classement', rang_classe: 'classement',
    partager_pdf: 'exporter_pdf', whatsapp: 'partager_whatsapp', pdf_whatsapp: 'exporter_pdf_whatsapp',
    resolve_entity: 'resoudre_entite', resolveEntity: 'resoudre_entite', find_entity: 'resoudre_entite', get_entity: 'resoudre_entite',
    query_table: 'lire_table', read_table: 'lire_table', table_query: 'lire_table', queryTable: 'lire_table',
    aggregate: 'agreger', aggregate_stats: 'agreger', stats: 'agreger',
    compute_class_metrics: 'metriques_classe', class_metrics: 'metriques_classe',
    summarize: 'resumer_donnees', summarize_data: 'resumer_donnees', summarizeActiveData: 'resumer_donnees',
    analyser: 'analyser_classe', analyser_classe: 'analyser_classe', analyse: 'analyser_classe', analyze: 'analyser_classe', diagnostic: 'analyser_classe', analyser_donnees: 'analyser_classe',
    permissions: 'permissions', mes_permissions: 'permissions', mes_droits: 'permissions', droits: 'permissions', acces: 'permissions', modules_accessibles: 'permissions', verifier_permission: 'verifier_permission', verifier_acces: 'verifier_permission', access_check: 'verifier_permission', perimetre_donnees: 'perimetre_donnees', mon_perimetre: 'perimetre_donnees', perimetre: 'perimetre_donnees', scope: 'perimetre_donnees',
    examens_blancs: 'examens_blancs', examens_blancs_liste: 'examens_blancs', liste_examens_blancs: 'examens_blancs', exam_blancs: 'examens_blancs', examens: 'examens_blancs',
    notes_examens_blancs: 'notes_examens_blancs', notes_examens: 'notes_examens_blancs', examen_notes: 'notes_examens_blancs',
    mutuelle_cotisations: 'mutuelle_cotisations', liste_cotisations: 'mutuelle_cotisations', cotisations_mutuelle: 'mutuelle_cotisations',
    mutuelle_operations: 'mutuelle_operations', liste_operations_mutuelle: 'mutuelle_operations', operations_mutuelle: 'mutuelle_operations',
    mutuelle_ajouter_cotisation: 'mutuelle_ajouter_cotisation', enregistrer_cotisation: 'mutuelle_ajouter_cotisation', cotiser_mutuelle: 'mutuelle_ajouter_cotisation', payer_cotisation: 'mutuelle_ajouter_cotisation',
    mutuelle_ajouter_operation: 'mutuelle_ajouter_operation', enregistrer_operation_mutuelle: 'mutuelle_ajouter_operation', don_mutuelle: 'mutuelle_ajouter_operation', depense_mutuelle: 'mutuelle_ajouter_operation',
    mutuelle_annuler_cotisation: 'mutuelle_annuler_cotisation', annuler_cotisation: 'mutuelle_annuler_cotisation',
    examens_blancs_saisir_note: 'examens_blancs_saisir_note', saisir_note_examen_blanc: 'examens_blancs_saisir_note', noter_examen_blanc: 'examens_blancs_saisir_note',
    examens_blancs_moyennes: 'examens_blancs_moyennes', moyennes_examen_blanc: 'examens_blancs_moyennes',
    analyser_classe: 'analyser_classe', bilan_classe: 'analyser_classe', analyse_classe: 'analyser_classe',
    analyser_ecole: 'analyser_ecole', bilan_ecole: 'analyser_ecole', analyse_ecole: 'analyser_ecole',
    comparer_trimestres: 'comparer_trimestres', comparaison_trimestres: 'comparer_trimestres',
    tendances_eleves: 'tendances_eleves', progression_eleves: 'tendances_eleves', regression_eleves: 'tendances_eleves',
    detecter_anomalies: 'detecter_anomalies', anomalies: 'detecter_anomalies',
    recommandations: 'recommandations', recommandations_pedagogiques: 'recommandations',
    synthese_ceb: 'synthese_ceb', bilan_ceb: 'synthese_ceb', bilan_general: 'synthese_ceb',
    comparer_ecoles: 'comparer_ecoles', comparaison_ecoles: 'comparer_ecoles',
    decouvrir_schema: 'decouvrir_schema', discover_schema: 'decouvrir_schema', schema: 'decouvrir_schema',
    decrire_table: 'decrire_table', describe_table: 'decrire_table', describeTable: 'decrire_table',
    rechercher_croise: 'rechercher_croise', cross_search: 'rechercher_croise', join_tables: 'rechercher_croise',
    write_table: 'ecrire_table', generic_write: 'ecrire_table', write_record: 'ecrire_table', writeTable: 'ecrire_table',
    preparer_ecriture: 'preparer_ecriture', prepare_write: 'preparer_ecriture', prepareWrite: 'preparer_ecriture', universal_write: 'preparer_ecriture'
  };
  for (const [alias, target] of Object.entries(__aliases)) {
    if (baseToolMap[target] && !baseToolMap[alias]) {
      baseToolMap[alias] = baseToolMap[target];
      tools.push({ name: alias, description: baseToolMap[target].description, params: baseToolMap[target].params, run: baseToolMap[target].run });
    }
  }
  const registry = createToolRegistry(tools);
  const toolMap = new Proxy({}, { get(_t, prop) { return registry.get(prop); } });

  const __am = (state && state.assistantMemory) || {};
  const memory = {
    lastStudent: __am.lastStudent || null,
    lastSubject: __am.lastSubject || null,
    lastTerm: __am.lastTerm || 1,
    lastClass: __am.lastClass || (state && state.profile ? (state.profile.class_id || state.profile.classe_id || null) : null),
    lastTable: __am.lastTable || null,
    lastOperation: __am.lastOperation || null,
    lastActionOpened: false,
    dataChanged: false,
    lastSteps: null,
    lastView: __am.lastView || null,
    contextUpdatedAt: null,
    lastQueryResult: null,
    messages: [],
    currentTask: null,
    tasks: [],
    context: { topic: null, classId: null, term: null, subject: null, filters: null, updatedAt: null }
  };

  let pendingConfirmation = null;
  let pendingClarification = null;
  const tasks = [];
  let currentTask = null;
  if (memory && Array.isArray(memory.tasks)) { memory.tasks = tasks; }
  function attachExpiry(pc) {
    if (!pc || typeof pc !== 'object') return pc;
    if (!pc.expiresAt) pc.expiresAt = Date.now() + 5*60*1000;
    return pc;
  }
  let aiConfig = loadAiConfig();

  function loadAiConfig() {
    try { return JSON.parse(localStorage.getItem('ceb_assistant_ai') || '{}'); } catch { return {}; }
  }
  function saveAiConfig(cfg) { aiConfig = cfg || {}; try { localStorage.setItem('ceb_assistant_ai', JSON.stringify(aiConfig)); } catch {} }

  function toolListForAI() {
    return registry.toAiTools().map(t => ({ name: t.name, description: t.description, parameters: t.params }));
  }

  // ---------- Autonomous parser ----------
  function resolvePronouns(text, mem) {
    let t = text;
    const m = mem || memory;
    const stateMem = (state && state.assistantMemory) || {};
    const lastStudent = m.lastStudent || stateMem.lastStudent;
    const lastSubject = m.lastSubject || stateMem.lastSubject;
    const lastClass = m.lastClass || stateMem.lastClass;
    if (lastStudent) {
      const name = lastStudent.full_name || ((lastStudent.nom || '') + ' ' + (lastStudent.prenom || '')).trim();
      if (name) t = t.replace(/\b(lui|elle|cet eleve|cette eleve|le meme eleve|la meme eleve|celui la|celle la|les memes|les memes eleves)\b/gi, name);
    }
    if (lastSubject) {
      t = t.replace(/\b(meme matiere|la meme matiere|cette matiere)\b/gi, lastSubject);
    }
    if (lastClass) {
      t = t.replace(/\b(cette classe|la meme classe)\b/gi, String(lastClass));
    }
    return t;
  }

  function parseMultiNotes(clause) {
    // Format multi-eleves ("KABORE : maths 8 ; OUEDRAOGO : maths 9") : laisser passer.
    if ((String(clause).match(/:/g) || []).length > 1) return null;
    const termMatch = String(clause).match(/t\s?(\d)|trimestre\s?(\d)/i);
    const term = termMatch ? (termMatch[1] || termMatch[2]) : null;
    let student = '';
    let rest = String(clause);
    const colonIdx = rest.indexOf(':');
    if (colonIdx >= 0) {
      student = rest.slice(0, colonIdx).replace(/pour|au|trimestre|t\s?\d/gi, ' ').trim();
      rest = rest.slice(colonIdx + 1);
    }
    const pairs = [];
    const segments = rest.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    const parseSeg = (seg) => {
      const m = seg.trim().match(/^(.*?)[\s:]+(\d+(?:[.,]\d+)?)\s*$/);
      if (m && m[1].trim()) pairs.push({ matiere: m[1].trim(), note: parseFloat(m[2].replace(',', '.')) });
    };
    if (segments.length) segments.forEach(parseSeg);
    if (!pairs.length) {
      const re = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s]{1,}?)\s+(\d+(?:[.,]\d+)?)/g;
      let m;
      while ((m = re.exec(rest)) !== null) pairs.push({ matiere: m[1].trim(), note: parseFloat(m[2].replace(',', '.')) });
    }
    const clean = pairs.filter(p => p.matiere && !isNaN(p.note));
    if (clean.length >= 2 || (colonIdx >= 0 && clean.length >= 1)) {
      return { student: student.trim(), term: term ? Number(term) : undefined, items: clean };
    }
    return null;
  }

  function detectIntent(clause) {
    // Routage conversationnel 100 % semantique : aucun scan DOM, aucun dump technique.
    const normalized = normalizeInput(clause);
    return detectIntentWithRules(normalized, memory, {
      parseMultiNotes,
      role: (state && state.profile && state.profile.role) || ''
    });
  }

  function planMessage(text) {
    // Normalisation libre : accents, ponctuation, fautes, nombres et dates en mots.
    const normalizedText = normalizeInput(text);
    const t = String(normalizedText || '').trim();
    if (/^continue$/i.test(normalizeText(t)) && memory.lastSteps && memory.lastSteps.length) {
      return memory.lastSteps.map(s => ({ tool: s.tool, args: { ...(s.args || {}) } }));
    }
    // Supprimer « aussi/pareil/idem/meme » avant la resolution des pronoms.
    let cleaned = normalizedText.replace(/\b(aussi|pareil|idem|meme)\b/gi, '').replace(/\s+/g, ' ').trim();
    // Reordonner « mets lui 7 en maths » -> « mets 7 en maths à lui » pour le parseur.
    cleaned = cleaned.replace(/\b(mets|mettre|saisir\w*|note\w*|donne\w*)\s+(lui|elle)\s+(\d+(?:[.,]\d+)?)\s+en\s+([a-zà-ÿ][a-zà-ÿ\s]*?)(\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i, '$1 $3 en $4 à $2$5');
    let resolved = resolvePronouns(cleaned, memory);
    const singleNoteDirect = /^\s*(?:mets|mettre|saisir|donne|note)\s+\d+(?:[.,]\d+)?\s+en\s+[a-zà-ÿ][a-zà-ÿ\s]*?\s+(?:a|à|pour)\s+/i.test(resolved);
    const __multi = singleNoteDirect ? null : parseMultiNotes(resolved);
    if (__multi && Array.isArray(__multi.items) && __multi.items.length >= 2) {
      return [{ tool:'saisir_notes_multiples', args:{ eleve: __multi.student, trimestre: __multi.term, notes: __multi.items } }];
    }
    // Commandes groupees (plusieurs absents / plusieurs eleves ou matieres) : detectees
    // sur le texte complet AVANT le decoupage par virgules / "et" / points-virgules.
    const wholeGrouped = detectIntent(resolved);
    if (wholeGrouped && ['pointer_absences_groupees', 'saisir_notes_groupees', 'gerer_acces_compte'].includes(wholeGrouped.tool)) {
      return [wholeGrouped];
    }
    const clauses = resolved.split(SPLIT_RE).map(s => s.trim()).filter(Boolean);
    const steps = [];
    for (const cl of clauses) {
      const intent = detectIntent(cl);
      if (intent) steps.push(intent);
    }
    if (!steps.length) {
      // try whole text
      const intent = detectIntent(resolved);
      if (intent) steps.push(intent);
    }
    return steps;
  }

  function persistMemory() {
    if (!state) return;
    state.assistantMemory = state.assistantMemory || {};
    state.assistantMemory.lastStudent = memory.lastStudent;
    state.assistantMemory.lastSubject = memory.lastSubject;
    state.assistantMemory.lastTerm = memory.lastTerm;
    state.assistantMemory.lastClass = memory.lastClass;
    state.assistantMemory.lastTable = memory.lastTable;
    state.assistantMemory.lastOperation = memory.lastOperation;
    state.assistantMemory.lastView = memory.lastView;
  }

  function updateMemoryFromStep(step, res) {
    if (!step || !step.tool) return;
    const cid = state && state.profile ? (state.profile.class_id || state.profile.classe_id || null) : null;
    if (cid) memory.lastClass = cid;
    memory.lastOperation = step.tool;
    if (res && res.data && res.data.full_name) memory.lastStudent = res.data;
    if (res && res.data && res.data.id && step.tool === 'rechercher_eleve') memory.lastStudent = res.data;
    if (res && Array.isArray(res.data) && res.data.length) memory.lastQueryResult = res.data;
    if (step.tool === 'saisir_note') {
      const am = (state && state.assistantMemory) || {};
      memory.lastSubject = am.lastSubject || step.args.matiere || memory.lastSubject;
      memory.lastTerm = am.lastTerm || step.args.trimestre || memory.lastTerm;
      memory.lastStudent = am.lastStudent || memory.lastStudent;
    }
    if (step.tool === 'saisir_notes_multiples') {
      const am = (state && state.assistantMemory) || {};
      memory.lastTerm = am.lastTerm || step.args.trimestre || memory.lastTerm;
      memory.lastSubject = am.lastSubject || (Array.isArray(step.args.notes) && step.args.notes.length ? (step.args.notes[0].matiere || step.args.notes[0].subject) : memory.lastSubject);
      memory.lastStudent = am.lastStudent || memory.lastStudent;
    }
    if (step.tool === 'naviguer') memory.lastView = step.args.view;
    memory.context = memory.context || {};
    memory.context.topic = step.tool;
    memory.context.classId = cid;
    memory.context.updatedAt = Date.now();
    if (step.tool === 'saisir_note' || step.tool === 'saisir_notes_multiples') {
      memory.context.term = memory.lastTerm;
      memory.context.subject = memory.lastSubject;
    }
    if (step.tool === 'pointer_absence') {
      const am = (state && state.assistantMemory) || {};
      if (am.lastStudent) memory.lastStudent = am.lastStudent;
    }
    if (step.tool === 'lire_table' || step.tool === 'ecrire_table') memory.lastTable = step.args.table || memory.lastTable;
    memory.lastActionOpened = !!(res && res.opened);
    if (res && res.ok && !res.opened && (res.status === 'verified' || res.status === 'success')) memory.dataChanged = true;
    persistMemory();
  }

  function candidateLabel(c) {
    return c.full_name || ((c.nom || '') + ' ' + (c.prenom || '')).trim() || c.nom || c.name || String(c.id || '');
  }

  function matchCandidate(candidates, input) {
    const q = normalizeText(input);
    if (!q) return null;
    const exact = candidates.filter(c => normalizeText(candidateLabel(c)) === q);
    if (exact.length === 1) return exact[0];
    const partial = candidates.filter(c => normalizeText(candidateLabel(c)).includes(q) || q.includes(normalizeText(candidateLabel(c))));
    if (partial.length === 1) return partial[0];
    const toks = q.split(/\s+/).filter(Boolean);
    const scored = candidates.map(c => {
      const label = normalizeText(candidateLabel(c));
      let score = 0;
      toks.forEach(t => { if (label.includes(t)) score += 1; });
      return { c, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
    if (!scored.length) return null;
    if (scored.length > 1 && scored[0].score === scored[1].score) return null;
    return scored[0].c;
  }

  function classifyRequest(text) {
    const c = normalizeText(text || '');
    if (!c) return 'conversation';
    if (/^(bonjour|salut|bonsoir|merci|ok|oui|non|annule)$/i.test(c)) return 'conversation';
    if (/mets|ajoute|supprim|modif|prepare|saisir|pointer|export|cree|renomme|enregistre/i.test(c)) return 'action';
    if (/trouve|cherche|recherche|liste|quels|quelles|qui sont|sans note|pas de note/i.test(c)) return 'search';
    if (/combien|quel|quelle|ou |comment|moyenne|bilan|analyse|resultat|absence/i.test(c)) return 'question';
    return 'question';
  }

  function createTask(objective) {
    const task = {
      id: 'task_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      objective: String(objective || ''),
      type: classifyRequest(objective),
      status: 'pending',
      plan: [],
      completedSteps: [],
      remainingSteps: [],
      intermediateResults: {},
      errors: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      finalResult: null
    };
    tasks.push(task);
    memory.tasks = tasks;
    return task;
  }

  function planTask(taskOrObjective) {
    let task = taskOrObjective;
    if (typeof task === 'string') task = createTask(task);
    if (!task || !task.id) task = createTask(taskOrObjective);
    task.status = 'planning';
    const steps = planMessage(task.objective);
    task.plan = (steps || []).map((s, i) => ({
      id: task.id + '_step_' + (i + 1),
      index: i + 1,
      tool: s.tool,
      args: { ...(s.args || {}) },
      status: 'pending',
      result: null,
      error: null
    }));
    task.remainingSteps = task.plan.map(s => s.id);
    task.completedSteps = [];
    task.intermediateResults = {};
    task.errors = [];
    task.updatedAt = Date.now();
    if (!task.plan.length) { task.status = 'failed'; }
    else { task.status = 'pending'; }
    return task;
  }

  async function executeTask(taskOrId) {
    const task = (typeof taskOrId === 'string') ? tasks.find(t => t.id === taskOrId) : taskOrId;
    if (!task) return null;
    currentTask = task;
    memory.currentTask = task;
    if (!task.plan || !task.plan.length) planTask(task);
    task.status = 'running';
    task.updatedAt = Date.now();
    const results = [];
    for (const step of task.plan) {
      if (step.status === 'completed' || step.status === 'skipped' || step.status === 'cancelled') continue;
      if (task.status === 'cancelled') break;
      step.status = 'running';
      try {
        const res = await executeStep({ tool: step.tool, args: step.args });
        step.result = res;
        task.intermediateResults[step.id] = res;
        if (res && res.requiresConfirmation) {
          step.status = 'waiting_confirmation';
          task.status = 'waiting_confirmation';
          task.remainingSteps = task.plan.filter(s => s.status === 'pending' || s.status === 'running').map(s => s.id);
          results.push(res.message);
          break;
        }
        if (res && res.requiresClarification) {
          step.status = 'pending';
          task.status = 'pending';
          task.remainingSteps = task.plan.filter(s => s.status === 'pending' || s.status === 'running').map(s => s.id);
          results.push(res.message);
          break;
        }
        if (!res || !res.ok) {
          step.status = 'failed';
          const err = { step: step.id, message: res ? res.message : 'unknown', errorType: res ? res.errorType : null };
          task.errors.push(err);
          task.status = 'failed';
          results.push(res ? res.message : 'Erreur inconnue.');
          break;
        }
        step.status = 'completed';
        task.completedSteps.push(step.id);
        results.push(res.message);
      } catch (e) {
        step.status = 'failed';
        task.errors.push({ step: step.id, message: String(e && e.message ? e.message : e) });
        task.status = 'failed';
        results.push(String(e && e.message ? e.message : e));
        break;
      }
    }
    if (task.status === 'running') {
      task.status = 'completed';
      task.remainingSteps = [];
      task.finalResult = results.join(' ');
    }
    task.updatedAt = Date.now();
    currentTask = task;
    memory.currentTask = task;
    memory.lastTask = task;
    persistMemory();
    return task;
  }

  function cancelTask(taskOrId) {
    const task = (typeof taskOrId === 'string') ? tasks.find(t => t.id === taskOrId) : (taskOrId || currentTask);
    if (!task) return null;
    task.status = 'cancelled';
    task.updatedAt = Date.now();
    if (currentTask && currentTask.id === task.id) currentTask = null;
    memory.currentTask = currentTask;
    return task;
  }

  function resumeTask(taskOrId) {
    const task = (typeof taskOrId === 'string') ? tasks.find(t => t.id === taskOrId) : (taskOrId || currentTask);
    if (!task) return null;
    if (task.status === 'cancelled' || task.status === 'completed' || task.status === 'failed') {
      // create a new task with same objective
      const nt = createTask(task.objective);
      planTask(nt);
      return executeTask(nt);
    }
    return executeTask(task);
  }

  async function executeStep(step) {
    const tool = toolMap[step.tool];
    if (!tool) return { ok:false, message:`Outil inconnu: ${step.tool}` };
    const cid = state && state.profile ? (state.profile.class_id || state.profile.classe_id || null) : null;
    if (cid) memory.lastClass = cid;
    // role/lock check for writes
    const writeTools = new Set(['ajouter_eleve','modifier_eleve','saisir_note','saisir_notes_multiples','saisir_notes_groupees','pointer_absence','pointer_absences_groupees','supprimer_eleve','ajouter_matiere','modifier_matiere','renommer_matiere','supprimer_matiere','decision_fin_annee','ecrire_table','preparer_ecriture']);
    if (writeTools.has(step.tool)) {
      const __role = (state.profile || {}).role || '';
      if (!WRITE_ROLES.has(__role)) {
        return { ok:false, status:'failed', errorType:'permission', message:'Droits insuffisants pour cette action.' };
      }
      if (isSchoolYearLocked(state.activeSchoolYear)) {
        return { ok:false, status:'failed', errorType:'permission', message:'Annee scolaire verrouillee : ecriture impossible.' };
      }
    }
    const res = await tool.run(step.args, ctx);
    try {
      if (res && Array.isArray(res.cards) && res.cards.length) {
        // Cartes UI modernes : data-tool valide dans le registre, data-id, data-label.
        // En-tete court d'une seule ligne : la liste n'est jamais repetee en texte brut.
        res.cards = normalizeCards(res.cards, registry);
        res.message = (res.message || '') + '\n@@CARDS@@' + JSON.stringify(res.cards);
      } else if (res && res.data != null && !TECHNICAL_DATA_TOOLS.has(step.tool)) {
        res.message = (res.message || '') + formatResultData(res.data);
      }
    } catch (_) {}
    updateMemoryFromStep(step, res);
    return res;
  }

  /** Clic direct sur une carte : appele l'outil cible avec { id, label }, sans parseur de texte libre. */
  async function executeDirectTool(tool, { id, label, ...rest } = {}) {
    const toolName = String(tool || rest.targetTool || '');
    if (!registry.has(toolName)) return ['Action indisponible.'];
    const args = { ...(rest.args || rest.targetArgs || {}), id, label };
    if (toolName === 'compter_donnees') {
      args.liste = args.liste !== undefined ? args.liste : true;
      args.ecole = args.ecole || label || '';
      args.schoolId = args.schoolId !== undefined ? args.schoolId : id;
      args.count = 'exact';
      if (!args.entity) args.entity = rest.cardType === 'school-progress' ? 'notes' : 'profiles';
    } else if (toolName === 'gerer_acces_assistant') {
      args.cible = label || '';
      args.id = id;
      args.targetType = args.targetType || rest.targetType || 'profile';
      if (args.enabled === undefined && rest.enabled !== undefined) args.enabled = rest.enabled;
    } else if (toolName === 'gerer_acces_compte') {
      args.action = args.action || 'activate';
      args.cible = label || '';
      args.id = id;
    } else if (toolName === 'lire_table') {
      args.filters = args.filters || (id ? { id } : {});
    }
    const res = await executeStep({ tool: toolName, args });
    if (res && res.requiresConfirmation) pendingConfirmation = attachExpiry(res.pending);
    if (res && res.requiresClarification) pendingClarification = { type:'clarify', field: res.field || 'entity', candidates: res.candidates || [], originalStep: { tool: toolName, args } };
    const out = [res ? res.message : 'Action indisponible.'];
    memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
    if (render && res && res.ok) { try { render(); } catch (_) {} }
    return out;
  }

  async function processMessage(text) {
    const input = String(text || '').trim();
    if (!input) return [];

    // --- MODE CONVERSATIONNEL : salutations et politesses ---
    const greetings = /\b(salut|bonjour|bonsoir|merci|au revoir)\b/i;
    if (greetings.test(input)) {
      const role = (state && state.profile && state.profile.role) || '';
      const replies = {
        titulaire: '\u00c0 vous ! Comment puis-je vous aider dans votre classe ?',
        directeur: 'Bonjour ! Que puis-je faire pour vous aujourd\'hui ?',
        encadreur: 'Salut ! Quelle est votre demande ?',
        chef_ceb: 'Bonjour ! Comment puis-je vous assister ?',
        chef_personnel: 'Bonjour ! Que puis-je faire pour le personnel ?',
        statisticien: 'Bonjour ! Que pouvez-vous analyser ?',
        responsable_examens: 'Bonjour ! Comment puis-je vous aider concernant les examens ?',
        super_admin: 'Bonjour ! Que puis-je faire en tant qu\'admin ?'
      };
      const reply = replies[role] || 'Bonjour ! Comment puis-je vous aider ?';
      memory.messages.push({ role:'assistant', text: reply, at: Date.now() });
      return [reply];
    }

    memory.lastActionOpened = false;
    memory.dataChanged = false;
    if (memory.context && memory.context.updatedAt && (Date.now() - memory.context.updatedAt) > 10 * 60 * 1000) {
      memory.context = { topic: null, classId: memory.lastClass, term: memory.lastTerm, subject: memory.lastSubject, filters: null, updatedAt: null };
    }
    memory.messages.push({ role:'user', text: input, at: Date.now() });

    // pending clarification handling
    if (pendingClarification) {
      const pc = pendingClarification;
      const c = normalizeText(input);
      // If user answers 'lui aussi' or similar, use previous entity
      if (/\blui\b|\baussi\b|\bpareil\b|\bidem\b/i.test(c)) {
        const step = pc.originalStep ? { tool: pc.originalStep.tool, args: { ...(pc.originalStep.args || {}) } } : null;
        if (step && step.args) {
          if (pc.field === 'eleve' && memory.lastStudent) {
            step.args.eleve = (memory.lastStudent.full_name || memory.lastStudent).toString();
            pendingClarification = null;
            const res = await executeStep(step);
            if (res.requiresConfirmation) {
              pendingConfirmation = attachExpiry(res.pending);
              const out = [res.message];
              memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
              if (render && res.ok) render();
              return out;
            }
            const out = [res.message];
            memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
            if (render && res.ok) render();
            return out;
          }
          if (pc.field === 'matiere' && memory.lastSubject) {
            step.args.matiere = memory.lastSubject;
            pendingClarification = null;
            const res = await executeStep(step);
            if (res.requiresConfirmation) {
              pendingConfirmation = attachExpiry(res.pending);
              const out = [res.message];
              memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
              if (render && res.ok) render();
              return out;
            }
            const out = [res.message];
            memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
            if (render && res.ok) render();
            return out;
          }
        }
      }
      let chosen = null;
      if (/^(annule|annuler|cancel|non|no)$/i.test(c)) {
        pendingClarification = null;
        const msg = 'Clarification annulee.';
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
      const numOnly = c.match(/^(\d+)$/);
      if (numOnly) {
        const idx = parseInt(numOnly[1], 10) - 1;
        if (idx >= 0 && idx < (pc.candidates || []).length) chosen = pc.candidates[idx];
      }
      if (!chosen) chosen = matchCandidate(pc.candidates || [], input);
      if (!chosen) {
        const msg = `Precise parmi : ${(pc.candidates || []).map((x, i) => `${i + 1}. ${candidateLabel(x)}`).join(', ')}.`;
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
      pendingClarification = null;
      const step = pc.originalStep ? { tool: pc.originalStep.tool, args: { ...(pc.originalStep.args || {}) } } : null;
      if (step && step.args) {
        const field = pc.field || 'eleve';
        const argKey = (field === 'matiere' || field === 'subject') ? 'matiere' : (field === 'table' ? 'table' : ((field === 'cible' || field === 'ecole') ? 'cible' : 'eleve'));
        step.args[argKey] = candidateLabel(chosen);
      }
      // update memory with chosen entity
      if (pc.field === 'eleve' || pc.field === 'student') {
        memory.lastStudent = chosen;
        if (state) { state.assistantMemory = state.assistantMemory || {}; state.assistantMemory.lastStudent = chosen; }
      }
      if (pc.field === 'matiere' || pc.field === 'subject') {
        memory.lastSubject = candidateLabel(chosen);
        if (state) { state.assistantMemory = state.assistantMemory || {}; state.assistantMemory.lastSubject = memory.lastSubject; }
      }
      if (!step) {
        const msg = 'Clarification resolue.';
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
      const res = await executeStep(step);
      if (res.requiresConfirmation) {
        pendingConfirmation = attachExpiry(res.pending);
        const out = [res.message];
        memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
        if (render && res.ok) render();
        return out;
      }
      if (res.requiresClarification) {
        pendingClarification = { type:'clarify', field: res.field || pc.field, candidates: res.candidates || [], originalStep: step };
        const out = [res.message];
        memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
        return out;
      }
      const out = [res.message];
      memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
      if (render && res.ok) render();
      return out;
    }

    // pending confirmation handling
    if (pendingConfirmation) {
      const pc = pendingConfirmation;
      if (pc.expiresAt && Date.now() > pc.expiresAt) {
        pendingConfirmation = null;
        const msg = 'Confirmation expiree. Nouvelle preparation requise.';
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
      const c = normalizeText(input);
      if (/^(oui|ok|confirme|confirmer|confirm|yes|d.accord)$/i.test(c)) {
        pendingConfirmation = null;
        let res;
        if (pc.type === 'delete_student') {
          res = await confirmDeleteStudent(pc.id, pc.name);
        } else if (pc.type === 'delete_subject') {
          res = await confirmDeleteSubject(pc);
        } else if (pc.type === 'overwrite_note') {
          res = await confirmOverwriteNote(pc);
          if (res && res.ok) {
            memory.lastTerm = pc.term;
            if (pc.subjectName) memory.lastSubject = pc.subjectName;
            persistMemory();
          }
        } else if (pc.type === 'overwrite_notes') {
          res = await confirmOverwriteNotes(pc);
          if (res && res.ok) { memory.lastTerm = pc.term; persistMemory(); }
        } else if (pc.type === 'click_element') {
          res = await confirmClickElement(pc);
        } else if (pc.type === 'decision_fin_annee') {
          res = await confirmDecisionFinAnnee(pc);
        } else if (pc.type === 'decision_fin_annee_list') {
          // List mode: no eleve given, show checklist and then confirm
          res = await confirmDecisionFinAnneeList(pc, ctx);
        } else if (pc.type === 'assistant_access') {
          res = await confirmAssistantAccess(pc, ctx);
        } else if (pc.type === 'account_access') {
          res = await confirmAccountAccess(pc, ctx);
        } else if (pc.type === 'pointer_absences_groupees') {
          res = await confirmPointerAbsencesGroupees(pc, ctx);
        } else if (pc.type === 'pointer_absence') {
          const profile = ctx.state.profile || {};
          const cid = profile.class_id || profile.classe_id || null;
          const sid = profile.school_id || profile.ecole_id || null;
          const studentName = pc.studentName || '';
          const demiVal = pc.demi || 'matin';
          const studentId = pc.studentId;
          const today = new Date().toISOString().slice(0, 10);
          try {
            const { data, error } = await ctx.supabase.from('presences').insert({ classe_id: cid, ecole_id: sid, eleve_id: studentId, date_jour: today, demi_journee: demiVal, statut: 'absent', mois: new Date().toLocaleString('fr-FR', { month:'long' }) }).select().single();
            if (error) throw error;
            const verified = data && data.id ? await verifyExists(ctx, 'presences', { id: data.id }) : await verifyExists(ctx, 'presences', { eleve_id: studentId, date_jour: today });
            if (!verified) throw new Error('Verification echouee');
            ctx.state.assistantMemory = ctx.state.assistantMemory || {};
            if (render) render();
            res = { ok:true, message:`${studentName} pointe absent (${demiVal}).` };
          } catch (e) { res = { ok:false, message:`Echec : ${e && e.message ? e.message : e}` };
          }
        } else if (pc.type === 'cloturer_mois') {
          const profile = ctx.state.profile || {};
          const cid = profile.class_id || profile.classe_id || null;
          const sid = profile.school_id || profile.ecole_id || null;
          const monthName = pc.mois || new Date().toLocaleString('fr-FR', { month:'long' });
          try {
            const { data: existing, error: findError } = await ctx.supabase.from('registre_configs').select('*').eq('classe_id', cid).eq('mois', monthName).limit(1);
            if (findError) throw findError;
            const localConfig = {};
            const jours = (existing && existing[0] && existing[0].jours_valides) || localConfig.jours_valides || [];
            const demi = Array.isArray(jours) ? jours.reduce((s, j) => s + (j === 'am' || j === 'pm' ? 0.5 : 1), 0) : 0;
            if (existing && existing[0]) {
              const { error } = await ctx.supabase.from('registre_configs').update({ mois_cloture: true }).eq('id', existing[0].id);
              if (error) throw error;
            } else {
              const { error } = await ctx.supabase.from('registre_configs').insert({ classe_id: cid, mois: monthName, mois_cloture: true, jours_valides: jours, nb_demi_journees: demi });
              if (error) throw error;
            }
            ctx.state.assistantMemory = ctx.state.assistantMemory || {};
            if (render) render();
            res = { ok:true, message:`Mois de ${monthName} cloture avec succes.` };
          } catch (e) { res = { ok:false, message:`Echec : ${e && e.message ? e.message : e}` }; }
        } else if (pc.type === 'saisir_notes_groupees') {
          res = await confirmSaisirNotesGroupees(pc, ctx);
          if (res && res.ok) { memory.lastTerm = pc.term || memory.lastTerm; persistMemory(); }
        } else if (pc.type === 'generic_write') {
          res = await confirmGenericWrite(pc, ctx);
        } else if (pc.type === 'universal_write') {
          res = await confirmUniversalWrite(pc, ctx);
        } else if (pc.type === 'mutuelle_cotisation') {
          const bureau = String((state.profile || {}).role_mutuelle || '').toLowerCase();
          if (bureau !== 'president' && bureau !== 'tresorier') { res = { ok:false, message:'Acces refuse : bureau de la mutuelle requis.' }; }
          else if (isSchoolYearLocked(state.activeSchoolYear)) { res = { ok:false, message:'Annee scolaire verrouillee : ecriture impossible.' }; }
          else if (!(Number(pc.payload && pc.payload.montant) > 0)) { res = { ok:false, message:'Echec : montant de la cotisation non defini.' }; }
          else {
            try {
              const payload = { ...pc.payload };
              let { error } = await supabase.from('mutuelle_cotisations').insert(payload);
              if (error && /recorded_by|column/i.test(error.message || '')) {
                const fallback = { ...payload }; delete fallback.recorded_by;
                ({ error } = await supabase.from('mutuelle_cotisations').insert(fallback));
              }
              if (error) throw error;
              const { data } = await supabase.from('mutuelle_cotisations').select('*');
              const found = (data||[]).find(r => String(r.agent_name||'') === String(payload.agent_name) && String(r.annee_scolaire||'') === String(payload.annee_scolaire));
              if (!found) throw new Error('Verification echouee');
              res = { ok:true, message:`Cotisation enregistree pour ${payload.agent_name}.` };
            } catch (e) { res = { ok:false, message:`Echec : ${e && e.message ? e.message : e}` }; }
          }
          if (res && res.ok) { await recordAudit(ctx, { table:'mutuelle_cotisations', operation:'insert', targetIds:[pc.payload.agent_name], before: null, after: pc.payload, status:'success' }); }
          else { await recordAudit(ctx, { table:'mutuelle_cotisations', operation:'insert', targetIds:[pc.payload.agent_name], status:'failed', errorType:'verification' }); }
        } else if (pc.type === 'mutuelle_operation') {
          const bureau = String((state.profile || {}).role_mutuelle || '').toLowerCase();
          if (bureau !== 'president' && bureau !== 'tresorier') { res = { ok:false, message:'Acces refuse : bureau de la mutuelle requis.' }; }
          else if (isSchoolYearLocked(state.activeSchoolYear)) { res = { ok:false, message:'Annee scolaire verrouillee : ecriture impossible.' }; }
          else {
            try {
              const payload = { ...pc.payload };
              let { error } = await supabase.from('mutuelle_operations').insert(payload);
              if (error && /recorded_by|annee_scolaire|column/i.test(error.message || '')) {
                const fallback = { ...payload }; delete fallback.recorded_by; delete fallback.annee_scolaire;
                ({ error } = await supabase.from('mutuelle_operations').insert(fallback));
              }
              if (error) throw error;
              const { data } = await supabase.from('mutuelle_operations').select('*');
              const found = (data||[]).find(r => String(r.member_name||'') === String(payload.member_name) && Number(r.montant) === Number(payload.montant));
              if (!found) throw new Error('Verification echouee');
              res = { ok:true, message:`Operation enregistree pour ${payload.member_name}.` };
            } catch (e) { res = { ok:false, message:`Echec : ${e && e.message ? e.message : e}` }; }
          }
          if (res && res.ok) { await recordAudit(ctx, { table:'mutuelle_operations', operation: pc.payload.type_operation, targetIds:[pc.payload.member_name], after: pc.payload, status:'success' }); }
          else { await recordAudit(ctx, { table:'mutuelle_operations', operation: pc.payload.type_operation, targetIds:[pc.payload.member_name], status:'failed', errorType:'verification' }); }
        } else if (pc.type === 'mutuelle_annuler_cotisation') {
          const bureau = String((state.profile || {}).role_mutuelle || '').toLowerCase();
          if (bureau !== 'president' && bureau !== 'tresorier') { res = { ok:false, message:'Acces refuse : bureau de la mutuelle requis.' }; }
          else if (isSchoolYearLocked(state.activeSchoolYear)) { res = { ok:false, message:'Annee scolaire verrouillee : ecriture impossible.' }; }
          else {
            try {
              const { error } = await supabase.from('mutuelle_cotisations').delete().eq('id', pc.targetId);
              if (error) throw error;
              const { data } = await supabase.from('mutuelle_cotisations').select('*');
              const found = (data||[]).find(r => String(r.id) === String(pc.targetId));
              if (found) throw new Error('Suppression non verifiee');
              res = { ok:true, message:`Cotisation annulee pour ${pc.agentName}.` };
            } catch (e) { res = { ok:false, message:`Echec : ${e && e.message ? e.message : e}` }; }
          }
          if (res && res.ok) { await recordAudit(ctx, { table:'mutuelle_cotisations', operation:'delete', targetIds:[pc.targetId], status:'success' }); }
          else { await recordAudit(ctx, { table:'mutuelle_cotisations', operation:'delete', targetIds:[pc.targetId], status:'failed', errorType:'verification' }); }
        } else if (pc.type === 'examen_blanc_note') {
          const role = (state.profile || {}).role || '';
          if (!['titulaire','directeur','super_admin'].includes(role)) { res = { ok:false, message:'Acces refuse.' }; }
          else if (isSchoolYearLocked(state.activeSchoolYear)) { res = { ok:false, message:'Annee scolaire verrouillee : ecriture impossible.' }; }
          else {
            try {
              const payload = { ...pc.payload };
              if (pc.operation === 'update' && payload.id) {
                const { error } = await supabase.from('notes_examens_blancs').update({ note: payload.note }).eq('id', payload.id);
                if (error) throw error;
              } else {
                const { error } = await supabase.from('notes_examens_blancs').insert({ exam_blanc_id: payload.exam_blanc_id, eleve_id: payload.eleve_id, matiere_id: payload.matiere_id, note: payload.note });
                if (error) throw error;
              }
              const { data } = await supabase.from('notes_examens_blancs').select('*');
              const found = (data||[]).find(n => String(n.exam_blanc_id) === String(payload.exam_blanc_id) && String(n.eleve_id) === String(payload.eleve_id) && String(n.matiere_id) === String(payload.matiere_id) && Number(n.note) === Number(payload.note));
              if (!found) throw new Error('Verification echouee');
              res = { ok:true, message:`Note ${pc.operation === 'update' ? 'corrigee' : 'enregistree'}.` };
            } catch (e) { res = { ok:false, message:`Echec : ${e && e.message ? e.message : e}` }; }
          }
          if (res && res.ok) { await recordAudit(ctx, { table:'notes_examens_blancs', operation: pc.operation, targetIds:[pc.payload.eleve_id], after: pc.payload, status:'success' }); }
          else { await recordAudit(ctx, { table:'notes_examens_blancs', operation: pc.operation, targetIds:[pc.payload.eleve_id], status:'failed', errorType:'verification' }); }
        } else {
          res = { ok:false, message:'Confirmation non geree.' };
        }
        if (res && res.ok && ['mutuelle_cotisation','mutuelle_operation','mutuelle_annuler_cotisation','examen_blanc_note','assistant_access','account_access','pointer_absences_groupees','saisir_notes_groupees'].includes(pc.type)) memory.dataChanged = true;
        if (res && res.requiresConfirmation && res.pending) pendingConfirmation = attachExpiry(res.pending);
        // task tracking
        if (currentTask && currentTask.status === 'waiting_confirmation') {
          const wstep = currentTask.plan.find(s => s.status === 'waiting_confirmation');
          if (wstep) {
            if (res && res.requiresConfirmation && res.pending) {
              wstep.status = 'waiting_confirmation';
              currentTask.status = 'waiting_confirmation';
            } else if (res && res.ok) {
              wstep.status = 'completed';
              if (!currentTask.completedSteps.includes(wstep.id)) currentTask.completedSteps.push(wstep.id);
              const hasPending = currentTask.plan.some(s => s.status === 'pending');
              if (hasPending) {
                // continue asynchronously not awaited? await to keep consistency
                await executeTask(currentTask);
              } else {
                currentTask.status = 'completed';
                currentTask.finalResult = res.message;
              }
            } else {
              wstep.status = 'failed';
              currentTask.errors.push({ step: wstep.id, message: res ? res.message : 'failed' });
              currentTask.status = 'failed';
            }
            currentTask.updatedAt = Date.now();
            memory.currentTask = currentTask;
          }
        }
        const out = [res.message];
        memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
        if (render && res.ok) render();
        return out;
      }
      if (/^(non|no|annule|annuler|cancel)$/i.test(c)) {
        if (pc && (pc.type === 'universal_write' || pc.type === 'mutuelle_cotisation' || pc.type === 'mutuelle_operation' || pc.type === 'mutuelle_annuler_cotisation' || pc.type === 'examen_blanc_note')) {
          let cancelTable = pc.table || 'assistant_audit_log';
          if (pc.type === 'mutuelle_cotisation' || pc.type === 'mutuelle_annuler_cotisation') cancelTable = 'mutuelle_cotisations';
          else if (pc.type === 'mutuelle_operation') cancelTable = 'mutuelle_operations';
          else if (pc.type === 'examen_blanc_note') cancelTable = 'notes_examens_blancs';
          let cancelTargets = pc.targetIds;
          if (!cancelTargets) {
            if (pc.payload && (pc.payload.agent_name || pc.payload.eleve_id)) cancelTargets = [pc.payload.agent_name || pc.payload.eleve_id];
            else if (pc.targetId) cancelTargets = [pc.targetId];
            else cancelTargets = [];
          }
          await recordAudit(ctx, { table: cancelTable, operation: pc.operation || pc.type, targetIds: cancelTargets, before: pc.before || pc.snapshot, status: 'cancelled', metadata: { reason: 'user_cancelled' } });
        }
        pendingConfirmation = null;
        const msg = 'Action annulee.';
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
    }

    // task cancellation
    if (currentTask && /^(annule|annuler|cancel)$/i.test(normalizeText(input)) && !pendingConfirmation && !pendingClarification) {
      cancelTask(currentTask.id);
      const msg = 'Tache annulee.';
      memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
      return [msg];
    }

    // continue handling
    if (/^continue$/i.test(normalizeText(input))) {
      if (memory.lastSteps && memory.lastSteps.length) {
        // fall through to re-run below by setting input? Instead execute directly.
        const steps = memory.lastSteps.map(s => ({ tool: s.tool, args: { ...(s.args || {}) } }));
        const results = [];
        for (const step of steps) {
          const res = await executeStep(step);
          if (res.requiresConfirmation) { pendingConfirmation = attachExpiry(res.pending); results.push(res.message); break; }
          if (res.requiresClarification) { pendingClarification = { type:'clarify', field: res.field, candidates: res.candidates || [], originalStep: step }; results.push(res.message); break; }
          results.push(res.message);
          if (!res.ok) break;
        }
        const final = results.join(' ');
        memory.messages.push({ role:'assistant', text: final, at: Date.now() });
        if (render && memory.dataChanged) render();
        return results;
      }
      const msg = 'Aucune operation precedente a continuer. Precise ta demande.';
      memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
      return [msg];
    }

    // AI mode
    if (aiConfig && aiConfig.apiKey && aiConfig.provider) {
      const aiRes = await runAiMode(input, memory);
      if (aiRes) {
        memory.messages.push({ role:'assistant', text: aiRes.join(' '), at: Date.now() });
        return aiRes;
      }
    }

    // Expiration du contexte
    if (memory.contextUpdatedAt && (Date.now() - memory.contextUpdatedAt) > 10 * 60 * 1000) {
      memory.lastSteps = null;
      memory.contextUpdatedAt = null;
    }

    // Suivi contextuel : "Et pour le T2 ?", "pareil pour...", "et les absents ?"
    if (isContextFollowup(input) && memory.lastSteps && memory.lastSteps.length) {
      const c = normalizeText(input);
      if (/autre classe|autre ecole/.test(c)) {
        const msg = 'Precise la classe ou l ecole souhaitee pour appliquer la meme demande.';
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
      memory.contextUpdatedAt = Date.now();
      // Comparaison explicite
      if (/compare/.test(c) && memory.lastTerm) {
        const steps = [{ tool: 'comparer_trimestres', args: { t1: Math.max(1, memory.lastTerm - 1), t2: memory.lastTerm } }];
        memory.lastSteps = steps.map(s => ({ tool: s.tool, args: { ...s.args } }));
        const results = [];
        for (const step of steps) {
          const res = await executeStep(step);
          results.push(res.message);
          if (!res.ok) break;
        }
        const final = results.join(' ');
        memory.messages.push({ role:'assistant', text: final, at: Date.now() });
        return results;
      }
      // Changement de trimestre
      const newTerm = resolveFollowupTerm(input, memory);
      const wantsTermChange = /t\s?\d|trimestre/.test(c);
      // Filtre complementaire (filles/garcons/absents)
      let filterOverride = null;
      if (/fille/.test(c)) filterOverride = 'filles';
      if (/garcon/.test(c)) filterOverride = 'garcons';
      if (/absent/.test(c)) filterOverride = 'absents';
      const steps = memory.lastSteps.map(s => {
        const args = { ...(s.args || {}) };
        if (wantsTermChange && args.trimestre !== undefined) args.trimestre = newTerm;
        if (wantsTermChange && args.t1 !== undefined && args.t2 !== undefined) { args.t1 = Math.max(1, newTerm - 1); args.t2 = newTerm; }
        if (filterOverride && s.tool === 'compter_eleves') args.filtre = filterOverride;
        return { tool: s.tool, args };
      });
      if (wantsTermChange) memory.lastTerm = newTerm;
      updateContextFromText(input, memory);
      memory.lastSteps = steps.map(s => ({ tool: s.tool, args: { ...s.args } }));
      const results = [];
      for (const step of steps) {
        const res = await executeStep(step);
        if (res.requiresConfirmation) { pendingConfirmation = attachExpiry(res.pending); results.push(res.message); break; }
        if (res.requiresClarification) { pendingClarification = { type:'clarify', field: res.field, candidates: res.candidates || [], originalStep: step }; results.push(res.message); break; }
        results.push(res.message);
        if (!res.ok) break;
      }
      const final = results.join(' ');
      memory.messages.push({ role:'assistant', text: final, at: Date.now() });
      if (render && memory.dataChanged) render();
      return results;
    }



    // autonomous
    const task = createTask(input);
    planTask(task);
    const steps = task.plan.map(s => ({ tool: s.tool, args: { ...(s.args || {}) } }));
    if (steps && steps.length) memory.lastSteps = steps.map(s => ({ tool: s.tool, args: { ...(s.args || {}) } }));
    if (steps && steps.length && steps[0] && steps[0].tool) saveFormulation(state, input, steps[0].tool);
    const results = [];
    if (!steps.length) {
      task.status = 'failed';
      logMisunderstanding(state, input);
      const roleKey = (state && state.profile && state.profile.role) || '';
      const examples = getRoleSuggestions(roleKey, 3);
      const exText = examples.length ? examples.map(e => `"${e}"`).join(', ') : '"aide"';
      const msg = `${hourGreeting()} ! Je n'ai pas compris. Essaie par exemple : ${exText}.`;
      memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
      return [msg];
    }
    task.status = 'running';
    currentTask = task;
    memory.currentTask = task;
    for (const step of task.plan) {
      if (task.status === 'cancelled') break;
      step.status = 'running';
      const res = await executeStep({ tool: step.tool, args: step.args });
      step.result = res;
      task.intermediateResults[step.id] = res;
      if (res.requiresConfirmation) {
        pendingConfirmation = attachExpiry(res.pending);
        step.status = 'waiting_confirmation';
        task.status = 'waiting_confirmation';
        results.push(res.message);
        break;
      }
      if (res.requiresClarification) {
        pendingClarification = { type:'clarify', field: res.field || 'entity', candidates: res.candidates || [], originalStep: { tool: step.tool, args: { ...(step.args || {}) } } };
        step.status = 'pending';
        task.status = 'pending';
        results.push(res.message);
        break;
      }
      results.push(res.message);
      if (!res.ok) { step.status = 'failed'; task.status = 'failed'; task.errors.push({ step: step.id, message: res.message }); break; }
      step.status = 'completed';
      task.completedSteps.push(step.id);
    }
    if (task.status === 'running') {
      task.status = 'completed';
      task.remainingSteps = [];
      task.finalResult = results.join(' ');
    } else {
      task.remainingSteps = task.plan.filter(s => s.status === 'pending' || s.status === 'running').map(s => s.id);
    }
    task.updatedAt = Date.now();
    const final = results.join(' ');
    memory.contextUpdatedAt = Date.now();
    memory.messages.push({ role:'assistant', text: final, at: Date.now() });
    if (render && memory.dataChanged) render();
    return results;
  }

  async function runAiMode(input, mem) {
    try {
      const url = aiEndpoint(aiConfig.provider);
      if (!url) return null;
      const body = buildAiBody(aiConfig, input, mem, toolListForAI());
      const resp = await fetch(url, {
        method:'POST',
        headers: aiHeaders(aiConfig),
        body: JSON.stringify(body)
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      // Generic: expect OpenAI-like choices with tool_calls; handle one round
      const msg = data?.choices?.[0]?.message;
      if (!msg) return null;
      if (msg.tool_calls && msg.tool_calls.length) {
        const outputs = [];
        for (const tc of msg.tool_calls) {
          const name = tc.function?.name;
          let args = {};
          try { args = JSON.parse(tc.function?.arguments || '{}'); } catch {}
          const tool = toolMap[name];
          if (!tool) { outputs.push(`Outil inconnu ${name}`); continue; }
          const r = await executeStep({ tool: name, args: args || {} });
          if (r && r.requiresConfirmation) { pendingConfirmation = attachExpiry(r.pending); }
          if (r && r.requiresClarification) { pendingClarification = { type:'clarify', field: r.field || 'entity', candidates: r.candidates || [], originalStep: { tool: name, args: args || {} } }; }
          outputs.push((r && r.message) || 'OK');
        }
        return outputs.length ? outputs : [msg.content || 'OK'];
      }
      const content = msg.content || 'OK';
      try { if (render) render(); } catch (_) {}
      return [content];
    } catch (e) {
      return null;
    }
  }

  function aiEndpoint(provider) {
    switch (provider) {
      case 'openai': return 'https://api.openai.com/v1/chat/completions';
      case 'groq': return 'https://api.groq.com/openai/v1/chat/completions';
      case 'openrouter': return 'https://openrouter.ai/api/v1/chat/completions';
      case 'gemini': return 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
      default: return null;
    }
  }
  function aiHeaders(cfg) {
    const h = { 'Content-Type':'application/json' };
    h['Authorization'] = `Bearer ${cfg.apiKey}`;
    if (cfg.provider === 'openrouter') h['HTTP-Referer'] = window.location.origin;
    return h;
  }
  function buildAiBody(cfg, input, mem, tools) {
    const model = cfg.model || (cfg.provider === 'gemini' ? 'gemini-1.5-flash' : cfg.provider === 'groq' ? 'llama-3.1-8b-instant' : 'gpt-4o-mini');
    return {
      model,
      messages: [
        { role:'system', content: `Tu es l'Assistant CEB Bagre. Reponds en francais, phrases courtes. Tu dois utiliser les outils (function calling) plutot que du texte. Role utilisateur: ${state.profile?.role}. Ecole: ${state.profile?.ecole_nom}. Classe: ${state.profile?.classe_tenue||state.profile?.class_id}. Annee: ${state.activeSchoolYear}. Trimestre courant: ${mem.lastTerm||1}. Utilise uniquement les outils autorises pour ce role et les ecrans de son interface.` },
        ...mem.messages.slice(-10).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text })),
        { role:'user', content: input }
      ],
      tools: tools.map(t => ({ type:'function', function: { name:t.name, description:t.description, parameters: { type:'object', properties: Object.fromEntries(Object.keys(t.parameters).map(k=>[k,{type: t.parameters[k].replace('?','') === 'number' ? 'number' : 'string'}])), required: Object.keys(t.parameters).filter(k=>!t.parameters[k].includes('?')) } } })),
      tool_choice: 'auto'
    };
  }

  function setAiConfig(cfg) { saveAiConfig(cfg); }

  function resetSession() {
    memory.messages = [];
    memory.lastStudent = null;
    memory.lastSubject = null;
    memory.lastTerm = 1;
    memory.lastClass = state && state.profile ? (state.profile.class_id || state.profile.classe_id || null) : null;
    memory.lastTable = null;
    memory.lastOperation = null;
    memory.lastSteps = null;
    memory.lastView = null;
    pendingConfirmation = null;
    pendingClarification = null;
    if (state) state.assistantMemory = {};
  }

  // expose for tests
  const api = {
    executeStep,
    executeDirectTool,
    processMessage,
    planMessage,
    detectIntent,
    resolvePronouns,
    resetSession,
    setAiConfig,
    runAiBrain: async (opts) => runCascade({ role: (state && state.profile && state.profile.role) || 'titulaire', message: (opts && opts.message) || '', context: (opts && opts.context) || {}, file: (opts && opts.file) || null, ...(opts || {}) }),
    scanCurrentInterface,
    openOrClickUiElement: (q) => openOrClickUiElement(q, ctx),
    setPendingConfirmation: (pc) => { pendingConfirmation = pc; },
    setPendingClarification: (pc) => { pendingClarification = pc; },
    confirmGenericWrite: (pc) => confirmGenericWrite(pc, ctx),
    confirmUniversalWrite: (pc) => confirmUniversalWrite(pc, ctx),
    resolveEntity: (table, query) => resolveEntity(ctx, table, query),
    resolveEntityResolution: (table, query) => resolveEntityResolution(ctx, table, query),
    queryTable: (table, filters) => queryTable(ctx, table, filters),
    aggregateStats: (table, field, operation, filters) => aggregateStats(ctx, table, field, operation, filters),
    computeClassMetrics: (term) => computeClassMetrics(ctx, term),
    summarizeActiveData: () => summarizeActiveData(ctx),
    get memory() { return memory; },
    get tasks() { return tasks; },
    get currentTask() { return currentTask; },
    createTask,
    planTask,
    executeTask,
    cancelTask,
    resumeTask,
    classifyRequest,
    get pendingConfirmation() { return pendingConfirmation; },
    get pendingClarification() { return pendingClarification; },
    tools,
    toolMap,
    registry
  };
  return api;
}
