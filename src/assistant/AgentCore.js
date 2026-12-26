import { createSchoolTools, resolveEntity, queryTable, aggregateStats, computeClassMetrics, summarizeActiveData } from './SchoolTools.js';
import { normalizeText } from './text.js';
import { isSchoolYearLocked } from '../utils/school-year.js';

const SPLIT_RE = /\s*(?:,|;|\bet puis\b|\bpuis\b|\bensuite\b|\bet\b)\s*/i;

function hourGreeting() {
  const h = new Date().getHours();
  return h < 18 ? 'Bonjour' : 'Bonsoir';
}

export function createAgentCore({ state, supabase, render }) {
  const { tools, ctx, confirmDeleteStudent, confirmDeleteSubject, confirmOverwriteNote, confirmOverwriteNotes, confirmClickElement, confirmGenericWrite, scanCurrentInterface, openOrClickUiElement } = createSchoolTools({ state, supabase, render });
  const toolMap = Object.fromEntries(tools.map(t => [t.name, t]));
  const __aliases = {
    scan_interface: 'scanner_interface', scan_ui: 'scanner_interface', inspecter_interface: 'scanner_interface', scanCurrentInterface: 'scanner_interface',
    open_ui_element: 'cliquer_element_ui', openOrClickUiElement: 'cliquer_element_ui', cliquer_bouton: 'cliquer_element_ui', ouvrir_section: 'cliquer_element_ui',
    creer_matiere: 'ajouter_matiere', maj_matiere: 'modifier_matiere',
    saisir_notes: 'saisir_notes_multiples', dictee_notes: 'saisir_notes_multiples',
    classement_classe: 'classement', major_classe: 'classement', premier_classe: 'classement', major: 'classement', rang_classe: 'classement',
    partager_pdf: 'exporter_pdf', whatsapp: 'partager_whatsapp', pdf_whatsapp: 'exporter_pdf_whatsapp',
    resolve_entity: 'resoudre_entite', resolveEntity: 'resoudre_entite', find_entity: 'resoudre_entite', get_entity: 'resoudre_entite',
    query_table: 'lire_table', read_table: 'lire_table', table_query: 'lire_table', queryTable: 'lire_table',
    aggregate: 'agreger', aggregate_stats: 'agreger', stats: 'agreger',
    compute_class_metrics: 'metriques_classe', class_metrics: 'metriques_classe',
    summarize: 'resumer_donnees', summarize_data: 'resumer_donnees', summarizeActiveData: 'resumer_donnees',
    write_table: 'ecrire_table', generic_write: 'ecrire_table', write_record: 'ecrire_table', writeTable: 'ecrire_table'
  };
  for (const [alias, target] of Object.entries(__aliases)) {
    if (toolMap[target] && !toolMap[alias]) {
      toolMap[alias] = toolMap[target];
      tools.push({ name: alias, description: toolMap[target].description, params: toolMap[target].params, run: toolMap[target].run });
    }
  }

  const memory = {
    lastStudent: null,
    lastSubject: null,
    lastTerm: 1,
    lastView: null,
    messages: []
  };

  let pendingConfirmation = null;
  let aiConfig = loadAiConfig();

  function loadAiConfig() {
    try { return JSON.parse(localStorage.getItem('ceb_assistant_ai') || '{}'); } catch { return {}; }
  }
  function saveAiConfig(cfg) { aiConfig = cfg || {}; try { localStorage.setItem('ceb_assistant_ai', JSON.stringify(aiConfig)); } catch {} }

  function toolListForAI() {
    return tools.map(t => ({ name: t.name, description: t.description, parameters: t.params }));
  }

  // ---------- Autonomous parser ----------
  function resolvePronouns(text, mem) {
    let t = text;
    if (/\b(lui|cet eleve|cette eleve|le meme|celui-la|celle-la)\b/i.test(t) && mem.lastStudent) {
      const name = mem.lastStudent.full_name || (mem.lastStudent.nom + ' ' + mem.lastStudent.prenom);
      t = t.replace(/\b(lui|cet eleve|cette eleve|le meme|celui-la|celle-la)\b/gi, name);
    }
    if (/\b(meme matiere|la meme matiere)\b/i.test(t) && mem.lastSubject) {
      t = t.replace(/\b(meme matiere|la meme matiere)\b/gi, mem.lastSubject);
    }
    if (/\b(deuxieme|2eme|second)\b/i.test(t) && !/\d/.test(t)) {
      // leave as is; findStudent handles ordinals
    }
    return t;
  }

  function parseMultiNotes(clause) {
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
    const c = normalizeText(clause);
    if (!c) return null;
    // scan interface
    if (/scan|inspecter/.test(c) && /interface|onglet|bouton/.test(c)) return { tool:'scanner_interface', args:{} };
    // multi notes handled above
    const __multi = parseMultiNotes(clause);
    if (__multi) return { tool:'saisir_notes_multiples', args:{ eleve: __multi.student, trimestre: __multi.term, notes: __multi.items } };
    // navigation
    if (/\b(ouvre|va|affiche|montre|ouvrir|clique)\b/.test(c)) {
      // universal DOM click if available
      if (typeof document !== 'undefined') {
        try {
          const items = scanCurrentInterface();
          const q = normalizeText(clause);
          const found = items.some(item => {
            const t = normalizeText(item.text);
            if (!t) return false;
            if (t.includes(q) || q.includes(t)) return true;
            const qtoks = q.split(/\s+/).filter(Boolean);
            const ttoks = t.split(/\s+/).filter(Boolean);
            return qtoks.some(qt => ttoks.some(tt => tt.includes(qt) || qt.includes(tt)));
          });
          if (found) return { tool:'cliquer_element_ui', args:{ query: clause } };
        } catch (_) {}
      }
      if (/registre/.test(c)) return { tool:'naviguer', args:{ view:'titulaire' }, note:'ouverture registre' };
      if (/cahier|note/.test(c)) return { tool:'naviguer', args:{ view:'titulaire' } };
      if (/bulletin/.test(c)) return { tool:'naviguer', args:{ view:'titulaire' } };
      if (/bilan/.test(c)) return { tool:'naviguer', args:{ view:'titulaire' } };
      if (/fin d.annee|proposition/.test(c)) return { tool:'naviguer', args:{ view:'titulaire' } };
      if (/examen/.test(c)) return { tool:'naviguer', args:{ view:'titulaire' } };
      if (/effectif/.test(c)) return { tool:'naviguer', args:{ view:'directeur' } };
      if (/agent/.test(c)) return { tool:'naviguer', args:{ view:'chef-personnel' } };
      if (/mutuelle/.test(c)) return { tool:'naviguer', args:{ view:'chef-ceb' } };
      if (/admin/.test(c)) return { tool:'naviguer', args:{ view:'admin-principal' } };
    }
    // contexte
    if (/contexte|qui suis je|mon role|mon ecole/.test(c)) return { tool:'info_contexte', args:{} };
    // compter
    if (/combien|nombre|effectif/.test(c)) {
      let filtre = '';
      if (/fille/.test(c)) filtre = 'filles';
      if (/garcon/.test(c)) filtre = 'garcons';
      if (/edi/.test(c)) filtre = 'EDI';
      return { tool:'compter_eleves', args:{ filtre } };
    }
    // notes manquantes
    if (/manquante|manquant/.test(c)) {
      const tm = c.match(/t\s?(\d)/); 
      return { tool:'notes_manquantes', args:{ trimestre: tm ? +tm[1] : (memory.lastTerm||1) } };
    }
    // classement / major
    if (/major|premier de la classe|classement|rang|meilleur/.test(c)) {
      const tm = c.match(/t\s?(\d)/);
      return { tool:'classement', args:{ trimestre: tm ? +tm[1] : (memory.lastTerm||1) } };
    }
    // whatsapp
    if (/whatsapp|wa\.me/.test(c)) return { tool:'partager_whatsapp', args:{ text: clause } };
    // moyenne
    if (/moyenne/.test(c)) {
      const tm = c.match(/t\s?(\d)/);
      return { tool:'moyenne_classe', args:{ trimestre: tm ? +tm[1] : (memory.lastTerm||1) } };
    }
    // mutuelle
    if (/mutuelle|cotisation|solde/.test(c)) return { tool:'mutuelle_solde', args:{} };
    // export pdf
    if (/export|pdf|imprim/.test(c)) return { tool:'exporter_pdf', args:{} };
    // matieres
    if (/matiere/.test(c)) {
      if (/ajout|nouvelle|creer|ajouter/.test(c)) {
        let q = clause.replace(/ajout[a-z]*|nouvelle?|creer|matiere|la|le|les|une/gi,'').trim();
        return { tool:'ajouter_matiere', args:{ nom: q || clause } };
      }
      if (/supprim/.test(c)) {
        let q = clause.replace(/supprim[a-z]*|matiere|la|le|les|une/gi,'').trim();
        return { tool:'supprimer_matiere', args:{ matiere: q || clause } };
      }
      if (/renomm|modif/.test(c)) {
        return { tool:'modifier_matiere', args:{ matiere: clause } };
      }
    }
    // absence / pointage
    if (/absent|absence|retard|pointer/.test(c)) {
      // extract student query: remove keywords
      let q = clause.replace(/absent|absence|retard|pointer|ce matin|cet apres.midi|aujourd'hui/gi,'').trim();
      // ordinal detection kept in q
      const demi = /apres.midi|midi/i.test(c) ? 'apres-midi' : 'matin';
      return { tool:'pointer_absence', args:{ eleve: q || memory.lastStudent && (memory.lastStudent.full_name || memory.lastStudent.nom+' '+memory.lastStudent.prenom), demi } };
    }
    // suppression
    if (/supprim|efface|delete/.test(c)) {
      let q = clause.replace(/supprim[a-z]*|efface[a-z]*|delete/gi,'').trim();
      return { tool:'supprimer_eleve', args:{ query: q } };
    }
    // saisie note: patterns "mets 8 à X en maths", "note X maths = 8", "X 8 en maths"
    const noteMatch = c.match(/(?:mets|mettre|saisir|note|donne)\s+(\d+(?:[.,]\d+)?)\s*(?:a|à|pour)?\s*(.+?)(?:\s+en\s+|\s+matiere\s+)(.+)/i)
      || c.match(/(.+?)\s+(\d+(?:[.,]\d+)?)\s+en\s+(.+)/i);
    if (noteMatch) {
      const noteVal = parseFloat(noteMatch[1].replace(',','.'));
      // determine which group is student vs subject by trying: if first group numeric -> student second
      let student, subject;
      if (!isNaN(noteVal)) {
        // noteMatch[1] is number
        student = noteMatch[2].trim();
        subject = noteMatch[3].trim().replace(/\s+t\s?\d\b.*$/i, '').replace(/\s+trimestre\s*\d.*$/i, '').trim();
      }
      const tm = c.match(/t\s?(\d)/);
      return { tool:'saisir_note', args:{ eleve: student, matiere: subject, note: noteVal, trimestre: tm ? +tm[1] : (memory.lastTerm||1) } };
    }
    // recherche eleve
    if (/eleve|élève/.test(c)) {
      let q = clause.replace(/trouve|recherche|cherche|eleve|élève/gi,'').trim();
      if (q) return { tool:'rechercher_eleve', args:{ query: q } };
    }
    // ajout eleve
    if (/ajoute|ajouter|nouveau eleve|nouvel eleve/.test(c)) {
      const m = c.match(/ajout[a-z]*\s+(.+?)\s+(garcon|fille|m|f)?$/i);
      return { tool:'ajouter_eleve', args:{ nom: (m?m[1]:'').trim(), prenom:'', genre: /fille|f/i.test(c)?'F':'M' } };
    }
    return null;
  }

  function planMessage(text) {
    const resolved = resolvePronouns(text, memory);
    const __multi = parseMultiNotes(resolved);
    if (__multi && Array.isArray(__multi.items) && __multi.items.length >= 2) {
      return [{ tool:'saisir_notes_multiples', args:{ eleve: __multi.student, trimestre: __multi.term, notes: __multi.items } }];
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

  async function executeStep(step) {
    const tool = toolMap[step.tool];
    if (!tool) return { ok:false, message:`Outil inconnu: ${step.tool}` };
    // role/lock check for writes
    const writeTools = new Set(['ajouter_eleve','saisir_note','saisir_notes_multiples','pointer_absence','supprimer_eleve','ajouter_matiere','modifier_matiere','renommer_matiere','supprimer_matiere','ecrire_table']);
    if (writeTools.has(step.tool)) {
      if (!['titulaire','directeur','encadreur','chef_ceb','chef_personnel','statisticien','responsable_examens','super_admin','agent_bureau_ceb','mutuelle'].includes((state.profile||{}).role)) {
        return { ok:false, message:'Droits insuffisants pour cette action.' };
      }
      if (isSchoolYearLocked(state.activeSchoolYear)) {
        return { ok:false, message:'Annee scolaire verrouillee : ecriture impossible.' };
      }
    }
    const res = await tool.run(step.args, ctx);
    // update memory
    if (res && res.data && res.data.full_name) memory.lastStudent = res.data;
    if (step.tool === 'saisir_note') {
      if (step.args.matiere) memory.lastSubject = step.args.matiere;
      if (step.args.trimestre) memory.lastTerm = step.args.trimestre;
    }
    if (step.tool === 'saisir_notes_multiples') {
      if (step.args.trimestre) memory.lastTerm = step.args.trimestre;
      if (Array.isArray(step.args.notes) && step.args.notes.length) memory.lastSubject = step.args.notes[0].matiere || step.args.notes[0].subject;
    }
    if (step.tool === 'naviguer') memory.lastView = step.args.view;
    return res;
  }

  async function processMessage(text) {
    const input = String(text || '').trim();
    if (!input) return [];
    memory.messages.push({ role:'user', text: input, at: Date.now() });

    // pending confirmation handling
    if (pendingConfirmation) {
      const c = normalizeText(input);
      if (/^(oui|ok|confirme|confirmer|confirm|yes|d.accord)$/i.test(c)) {
        const pc = pendingConfirmation; pendingConfirmation = null;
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
          }
        } else if (pc.type === 'overwrite_notes') {
          res = await confirmOverwriteNotes(pc);
          if (res && res.ok) { memory.lastTerm = pc.term; }
        } else if (pc.type === 'click_element') {
          res = await confirmClickElement(pc);
        } else if (pc.type === 'generic_write') {
          res = await confirmGenericWrite(pc, ctx);
        } else {
          res = { ok:false, message:'Confirmation non geree.' };
        }
        const out = [res.message];
        memory.messages.push({ role:'assistant', text: out.join(' '), at: Date.now() });
        if (render && res.ok) render();
        return out;
      }
      if (/^(non|no|annule|annuler|cancel)$/i.test(c)) {
        pendingConfirmation = null;
        const msg = 'Action annulee.';
        memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
        return [msg];
      }
    }

    // AI mode
    if (aiConfig && aiConfig.apiKey && aiConfig.provider) {
      const aiRes = await runAiMode(input, memory);
      if (aiRes) {
        memory.messages.push({ role:'assistant', text: aiRes.join(' '), at: Date.now() });
        return aiRes;
      }
    }

    // autonomous
    const steps = planMessage(input);
    const results = [];
    if (!steps.length) {
      const msg = `${hourGreeting()} ! Je n'ai pas compris. Essaie par exemple : "combien d'eleves", "mets 8 a Marie en maths T1", "mets le premier eleve absent".`;
      memory.messages.push({ role:'assistant', text: msg, at: Date.now() });
      return [msg];
    }
    for (const step of steps) {
      const res = await executeStep(step);
      if (res.requiresConfirmation) {
        pendingConfirmation = res.pending;
        results.push(res.message);
        break;
      }
      results.push(res.message);
      if (!res.ok) break;
    }
    const final = results.join(' ');
    memory.messages.push({ role:'assistant', text: final, at: Date.now() });
    if (render && results.some(r => /enregistre|ajoute|pointe|supprime|navigation/i.test(r))) render();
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
          const r = await tool.run(args, ctx);
          if (r.requiresConfirmation) { pendingConfirmation = r.pending; }
          outputs.push(r.message);
        }
        return outputs.length ? outputs : [msg.content || 'OK'];
      }
      return [msg.content || 'OK'];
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
        { role:'system', content: `Tu es l'Assistant CEB Bagre. Reponds en francais, phrases courtes. Role utilisateur: ${state.profile?.role}. Ecole: ${state.profile?.ecole_nom}. Classe: ${state.profile?.classe_tenue||state.profile?.class_id}. Annee: ${state.activeSchoolYear}.` },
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
    pendingConfirmation = null;
  }

  // expose for tests
  const api = {
    processMessage,
    planMessage,
    detectIntent,
    resolvePronouns,
    resetSession,
    setAiConfig,
    scanCurrentInterface,
    openOrClickUiElement: (q) => openOrClickUiElement(q, ctx),
    setPendingConfirmation: (pc) => { pendingConfirmation = pc; },
    confirmGenericWrite: (pc) => confirmGenericWrite(pc, ctx),
    resolveEntity: (table, query) => resolveEntity(ctx, table, query),
    queryTable: (table, filters) => queryTable(ctx, table, filters),
    aggregateStats: (table, field, operation, filters) => aggregateStats(ctx, table, field, operation, filters),
    computeClassMetrics: (term) => computeClassMetrics(ctx, term),
    summarizeActiveData: () => summarizeActiveData(ctx),
    get memory() { return memory; },
    get pendingConfirmation() { return pendingConfirmation; },
    tools,
    toolMap
  };
  return api;
}
