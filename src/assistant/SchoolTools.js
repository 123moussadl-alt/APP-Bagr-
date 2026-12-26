/**
 * Outils métier de l'Assistant CEB Bagré.
 * Chaque outil expose un nom, une description, des paramètres et une fonction
 * `run(args, ctx)` qui renvoie { ok, message, data?, requiresConfirmation? }.
 */

import { normalizeText } from './text.js';
import { sortStudents } from '../utils/students.js';
import { loadClassNotes } from '../utils/notes.js';
import { normalizeTerm, normalizeNotes } from '../utils/format.js';
import { isSchoolYearLocked } from '../utils/school-year.js';

function profile(ctx) { return ctx.state.profile || {}; }
function schoolId(ctx) { const p = profile(ctx); return p.school_id || p.ecole_id || null; }
function classId(ctx) { const p = profile(ctx); return p.class_id || p.classe_id || null; }
function schoolYear(ctx) { return ctx.state.activeSchoolYear || '2026-2027'; }

function role(ctx) { return profile(ctx).role || ''; }
const WRITE_ROLES = new Set(['titulaire','directeur','encadreur','chef_ceb','chef_personnel','statisticien','responsable_examens','super_admin']);
const ADMIN_ROLES = new Set(['chef_ceb','super_admin','chef_personnel']);

function canWrite(ctx) {
  if (!WRITE_ROLES.has(role(ctx))) return false;
  if (isSchoolYearLocked(schoolYear(ctx))) return false;
  return true;
}

async function fetchStudents(ctx, clsId) {
  const id = clsId || classId(ctx);
  if (!id) return [];
  const { data, error } = await ctx.supabase.from('students').select('*').eq('class_id', id);
  if (error) {
    const r2 = await ctx.supabase.from('students').select('*').eq('classe_id', id);
    return (r2.data || []).slice();
  }
  return (data || []).slice();
}

async function fetchSubjects(ctx, clsId) {
  const id = clsId || classId(ctx);
  if (!id) return [];
  const { data } = await ctx.supabase.from('matieres').select('*').eq('class_id', id);
  return (data || []).slice();
}

function findStudent(students, query) {
  const q = normalizeText(query);
  if (!q) return null;
  // numéro de rang : "le premier", "le 2", "deuxième"
  const ordinals = { 'premier':1,'premiere':1,'1er':1,'1ere':1,'deuxieme':2,'2eme':2,'troisieme':3,'3eme':3,'quatrieme':4,'4eme':4,'cinquieme':5,'5eme':5 };
  let rank = null;
  for (const k in ordinals) if (q.includes(k)) { rank = ordinals[k]; break; }
  const numMatch = q.match(/(\d+)/);
  if (rank == null && numMatch) rank = parseInt(numMatch[1], 10);
  if (rank != null && rank >= 1 && rank <= students.length) {
    const sorted = sortStudents(students.slice());
    return sorted[rank - 1];
  }
  // recherche par nom
  const scored = students.map(s => {
    const name = normalizeText((s.full_name || s.nom + ' ' + s.prenom));
    let score = 0;
    q.split(/\s+/).forEach(tok => { if (name.includes(tok)) score += 1; });
    return { s, score };
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score);
  return scored.length ? scored[0].s : null;
}

function subjectByName(subjects, name) {
  const q = normalizeText(name);
  if (!q) return null;
  const q4 = q.slice(0,4);
  const found = subjects.find(s => {
    const n = normalizeText(s.nom || s.name);
    return n.includes(q) || q.includes(n) || (q4.length>=3 && n.startsWith(q4));
  });
  return found || null;
}

export function createSchoolTools({ state, supabase, render }) {
  const ctx = { state, supabase, render };

  const tools = [
    {
      name: 'naviguer',
      description: 'Changer de vue/onglet de l application.',
      params: { view: 'string' },
      run: async ({ view }) => {
        const allowed = ['titulaire','directeur','encadreur','chef-ceb','chef-personnel','statisticien','responsable-examens','admin-principal','dashboard'];
        const v = String(view || '').toLowerCase();
        const map = { 'registre':'titulaire', 'cahier':'titulaire', 'notes':'titulaire', 'bulletins':'titulaire', 'bilan':'titulaire', 'fin':'titulaire', 'examens':'titulaire', 'effectifs':'directeur', 'agents':'chef-personnel', 'mutuelle':'chef-ceb', 'admin':'admin-principal' };
        const target = allowed.includes(v) ? v : (map[v] || null);
        if (!target) return { ok:false, message:'Vue inconnue.' };
        state.view = target;
        if (render) render();
        return { ok:true, message:`Navigation vers ${target}.` };
      }
    },
    {
      name: 'compter_eleves',
      description: 'Compter les eleves de la classe (total, garcons, filles, EDI, handicap).',
      params: { filtre: 'string?' },
      run: async ({ filtre }) => {
        const students = await fetchStudents(ctx);
        const active = students.filter(s => s.status !== 'A');
        const boys = active.filter(s => s.gender === 'M').length;
        const girls = active.filter(s => s.gender === 'F').length;
        const edi = active.filter(s => s.edi).length;
        const hand = active.filter(s => s.handicap).length;
        const total = active.length;
        let msg = `Classe : ${total} eleves (${boys} garcons, ${girls} filles)`;
        if (edi) msg += `, ${edi} EDI`;
        if (hand) msg += `, ${hand} en situation de handicap`;
        if (filtre) msg += ` (filtre: ${filtre})`;
        return { ok:true, message: msg + '.', data: { total, boys, girls, edi, hand } };
      }
    },
    {
      name: 'rechercher_eleve',
      description: 'Trouver un eleve par nom ou par rang (premier, deuxieme...).',
      params: { query: 'string' },
      run: async ({ query }) => {
        const students = await fetchStudents(ctx);
        const sorted = sortStudents(students.slice());
        const s = findStudent(sorted, query);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        ctx.state.assistantMemory = ctx.state.assistantMemory || {};
        ctx.state.assistantMemory.lastStudent = s;
        return { ok:true, message:`Eleve trouve : ${s.full_name || (s.nom+' '+s.prenom)} (${s.gender === 'M' ? 'garcon' : 'fille'}).`, data: s };
      }
    },
    {
      name: 'ajouter_eleve',
      description: 'Ajouter un eleve dans la classe.',
      params: { nom: 'string', prenom: 'string', genre: 'M|F', status: 'string?' },
      run: async ({ nom, prenom, genre, status }) => {
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        if (!cid) return { ok:false, message:'Aucune classe selectionnee.' };
        const payload = { class_id: cid, school_id: sid, full_name: `${nom} ${prenom}`.trim(), nom, prenom, gender: genre === 'F' ? 'F' : 'M', status: status || 'Nouveau' };
        // fallback alias
        payload.classe_id = cid; payload.ecole_id = sid;
        const { data, error } = await ctx.supabase.from('students').insert(payload).select().single();
        if (error) return { ok:false, message:'Erreur ajout eleve : ' + error.message };
        if (render) render();
        return { ok:true, message:`Eleve ${nom} ${prenom} ajoute.` , data };
      }
    },
    {
      name: 'supprimer_eleve',
      description: 'Supprimer un eleve (confirmation requise).',
      params: { query: 'string' },
      run: async ({ query }) => {
        const students = await fetchStudents(ctx);
        const s = findStudent(students, query);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        return { ok:false, requiresConfirmation:true, pending: { type:'delete_student', id: s.id, name: s.full_name || (s.nom+' '+s.prenom) }, message:`Confirmer la suppression de ${s.full_name || (s.nom+' '+s.prenom)} ? Reponds oui pour confirmer.` };
      }
    },
    {
      name: 'saisir_note',
      description: 'Saisir ou remplacer une note (trimestre ou examen blanc).',
      params: { eleve: 'string', matiere: 'string', note: 'number', trimestre: 'number?' },
      run: async ({ eleve, matiere, note, trimestre }) => {
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const s = findStudent(students, eleve);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const subjects = await fetchSubjects(ctx);
        const sub = subjectByName(subjects, matiere);
        if (!sub) return { ok:false, message:'Matiere introuvable.' };
        const term = trimestre ? Number(trimestre) : (ctx.state.assistantMemory?.lastTerm || 1);
        const bareme = sub.bareme || 10;
        const studentName = s.full_name || (s.nom + ' ' + s.prenom);
        const subjectName = sub.nom || sub.name;
        // Verifie si une note non nulle existe deja pour cet eleve/matiere/trimestre.
        const seen = new Set();
        const existingRows = [];
        for (const studentCol of ['eleve_id', 'student_id']) {
          for (const subjectCol of ['matiere_id', 'subject_id']) {
            for (const termCol of ['trimestre', 'trimester', 'term']) {
              try {
                const { data } = await ctx.supabase.from('notes').select('*').eq(studentCol, s.id).eq(subjectCol, sub.id).eq(termCol, term);
                if (Array.isArray(data)) data.forEach(r => {
                  const k = r.id != null ? String(r.id) : JSON.stringify(r);
                  if (!seen.has(k)) { seen.add(k); existingRows.push(r); }
                });
              } catch (_) {}
            }
          }
        }
        const existing = existingRows.find(r => {
          const v = r.note ?? r.valeur ?? r.score;
          return v !== null && v !== undefined && String(v).trim() !== '';
        }) || null;
        if (existing) {
          const current = existing.note ?? existing.valeur ?? existing.score;
          return {
            ok: false,
            requiresConfirmation: true,
            pending: { type: 'overwrite_note', studentId: s.id, subjectId: sub.id, studentName, subjectName, term, note: Number(note), currentNote: current, bareme },
            data: s,
            message: `Cet eleve a deja ${current}/${bareme} en ${subjectName} au T${term} (déjà enregistree). Voulez-vous la remplacer par ${note}/${bareme} ? Confirmer / Annuler`
          };
        }
        const cid = classId(ctx);
        const payload = { eleve_id: s.id, student_id: s.id, matiere_id: sub.id, subject_id: sub.id, trimestre: term, term, note: Number(note), valeur: Number(note), classe_id: cid, class_id: cid };
        try {
          await ctx.supabase.from('notes').delete().eq('eleve_id', s.id).eq('matiere_id', sub.id).eq('trimestre', term);
        } catch (_) {}
        const { error } = await ctx.supabase.from('notes').insert(payload);
        if (error) return { ok:false, message:'Erreur saisie note : ' + error.message };
        if (render) render();
        return { ok:true, message:`Note ${note} enregistree pour ${studentName} en ${subjectName}, T${term}.`, data: s };
      }
    },
    {
      name: 'pointer_absence',
      description: 'Pointer un eleve absent (matin/apres-midi/journee).',
      params: { eleve: 'string', demi: 'string?' },
      run: async ({ eleve, demi }) => {
        if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
        const students = await fetchStudents(ctx);
        const s = findStudent(students, eleve);
        if (!s) return { ok:false, message:'Eleve introuvable.' };
        const cid = classId(ctx); const sid = schoolId(ctx);
        const today = new Date().toISOString().slice(0,10);
        const payload = { classe_id: cid, class_id: cid, ecole_id: sid, school_id: sid, eleve_id: s.id, student_id: s.id, date_jour: today, demi_journee: demi || 'matin', statut: 'absent', mois: new Date().toLocaleString('fr-FR', { month:'long' }) };
        const { error } = await ctx.supabase.from('presences').insert(payload);
        if (error) return { ok:false, message:'Erreur pointage : ' + error.message };
        if (render) render();
        return { ok:true, message:`${s.full_name || (s.nom+' '+s.prenom)} pointe absent (${demi || 'matin'}).` };
      }
    },
    {
      name: 'notes_manquantes',
      description: 'Lister les notes manquantes pour un trimestre.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const term = trimestre ? Number(trimestre) : 1;
        const students = await fetchStudents(ctx);
        const subjects = await fetchSubjects(ctx);
        const notes = await loadClassNotes(ctx.supabase, classId(ctx), students, term);
        const active = students.filter(s => s.status !== 'A');
        const missing = [];
        active.forEach(s => {
          subjects.forEach(sub => {
            const has = notes.some(n => String(n.eleve_id) === String(s.id) && String(n.matiere_id) === String(sub.id) && n.note != null);
            if (!has) missing.push(`${s.full_name || (s.nom+' '+s.prenom)} - ${sub.nom || sub.name}`);
          });
        });
        if (!missing.length) return { ok:true, message:`Aucune note manquante pour le T${term}.` };
        const preview = missing.slice(0, 8).join('; ');
        return { ok:true, message:`${missing.length} note(s) manquante(s) au T${term} : ${preview}${missing.length>8?'...':''}` };
      }
    },
    {
      name: 'moyenne_classe',
      description: 'Moyenne de la classe pour un trimestre.',
      params: { trimestre: 'number?' },
      run: async ({ trimestre }) => {
        const term = trimestre ? Number(trimestre) : 1;
        const students = await fetchStudents(ctx);
        const subjects = await fetchSubjects(ctx);
        const notes = normalizeNotes(await loadClassNotes(ctx.supabase, classId(ctx), students, term));
        const active = students.filter(s => s.status !== 'A');
        const avgs = [];
        active.forEach(s => {
          let sumPN=0, sumCoef=0, count=0;
          notes.filter(n => String(n.eleve_id)===String(s.id) && n.trimestre===term && n.note!=null).forEach(n => {
            const sub = subjects.find(x=>String(x.id)===String(n.matiere_id));
            const max = sub ? (parseFloat(sub.bareme)||10) : 10;
            const coef = sub ? (parseFloat(sub.coefficient)||1) : 1;
            sumPN += (parseFloat(n.note)/max)*coef; sumCoef += coef; count++;
          });
          if (count>0 && sumCoef>0) avgs.push((sumPN/sumCoef)*10);
        });
        if (!avgs.length) return { ok:true, message:`Pas de notes pour le T${term}.` };
        const avg = Math.round((avgs.reduce((a,b)=>a+b,0)/avgs.length)*100)/100;
        const reussite = Math.round((avgs.filter(v=>v>=5).length/avgs.length)*1000)/10;
        return { ok:true, message:`Moyenne classe T${term} : ${avg}/10 (taux de reussite ${reussite}%).` };
      }
    },
    {
      name: 'mutuelle_solde',
      description: 'Solde et cotisations de la mutuelle.',
      params: {},
      run: async () => {
        const { data: cot } = await ctx.supabase.from('mutuelle_cotisations').select('*');
        const { data: ops } = await ctx.supabase.from('mutuelle_operations').select('*');
        const totalCot = (cot||[]).reduce((a,b)=>a+Number(b.montant||0),0);
        const dons = (ops||[]).filter(o=>o.type_operation==='don').reduce((a,b)=>a+Number(b.montant||0),0);
        const dep = (ops||[]).filter(o=>o.type_operation==='depense').reduce((a,b)=>a+Number(b.montant||0),0);
        const solde = totalCot + dons - dep;
        return { ok:true, message:`Mutuelle : ${ (cot||[]).length } cotisations (${totalCot} FCFA), dons ${dons} FCFA, depenses ${dep} FCFA, solde ${solde} FCFA.` };
      }
    },
    {
      name: 'exporter_pdf',
      description: 'Exporter la vue courante en PDF.',
      params: { filename: 'string?' },
      run: async ({ filename }) => {
        // delegation: trigger print
        if (typeof window !== 'undefined') { window.print(); }
        return { ok:true, message:'Impression/PDF lancee.' };
      }
    },
    {
      name: 'info_contexte',
      description: 'Donner le contexte (role, ecole, classe, annee).',
      params: {},
      run: async () => {
        const p = profile(ctx);
        const locked = isSchoolYearLocked(schoolYear(ctx));
        return { ok:true, message:`Role : ${p.role || '?'} ; Ecole : ${p.ecole_nom || p.school_id || '?'} ; Classe : ${p.classe_tenue || p.class_id || '?'} ; Annee : ${schoolYear(ctx)}${locked ? ' (verrouillee)' : ''}.` };
      }
    }
  ];

  // confirm helper executed by AgentCore
  async function confirmDeleteStudent(id, name) {
    if (!canWrite(ctx)) return { ok:false, message:'Suppression impossible (droits/verrou).' };
    const { error } = await ctx.supabase.from('students').delete().eq('id', id);
    if (error) return { ok:false, message:'Erreur suppression : ' + error.message };
    if (render) render();
    return { ok:true, message:`Eleve ${name} supprime.` };
  }

  async function confirmOverwriteNote(pc) {
    if (!canWrite(ctx)) return { ok:false, message:'Ecriture impossible (annee verrouillee ou droits insuffisants).' };
    for (const studentCol of ['eleve_id', 'student_id']) {
      for (const subjectCol of ['matiere_id', 'subject_id']) {
        for (const termCol of ['trimestre', 'trimester', 'term']) {
          try { await ctx.supabase.from('notes').delete().eq(studentCol, pc.studentId).eq(subjectCol, pc.subjectId).eq(termCol, pc.term); } catch (_) {}
        }
      }
    }
    const cid = classId(ctx);
    const payload = { eleve_id: pc.studentId, student_id: pc.studentId, matiere_id: pc.subjectId, subject_id: pc.subjectId, trimestre: pc.term, term: pc.term, note: Number(pc.note), valeur: Number(pc.note), classe_id: cid, class_id: cid };
    const { error } = await ctx.supabase.from('notes').insert(payload);
    if (error) return { ok:false, message:'Erreur saisie note : ' + error.message };
    if (render) render();
    return { ok:true, message:`Note ${pc.note} enregistree pour ${pc.studentName} en ${pc.subjectName}, T${pc.term}.` };
  }

  return { tools, ctx, confirmDeleteStudent, confirmOverwriteNote };
}
