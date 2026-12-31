/**
 * Agent — Cerveau sémantique local (NLU + requêtes de données + orchestration).
 * Combine TF-IDF/Fuse.js, N-grammes, phonétique et Levenshtein pour comprendre
 * toutes les formulations (familier, courant, soutenu, fautes, SMS).
 */

import Fuse from 'fuse.js';
import {
  tokenize, normalizeText, correctTokens, extractNumbers, tokenSimilarity,
  phraseScore, stripAccents
} from './phoneticNormalizer.js';
import {
  loadWorkspaceData, scanDomActions, VIEW_CATALOG, ROLE_VIEWS,
  contextBadge, contextCardLine, escapeHtml, invalidateContext
} from './contextLoader.js';
import { createExecutor, noteMatchesSubject } from './executor.js';
import {
  answerMutuelleQuery, buildOperationCard, buildCotisationCard, mutuelleMembers,
  findMember, findSchool, resolveCotisYear, isMutuelleWriter
} from './mutuelleAgent.js';
import { pickValue, normalizeTerm, formatDecimal2 } from '../utils/format.js';
import { isActiveStudent, studentFullName, isStudentDeces } from '../utils/students.js';
import { isEDF, isHandicap, getHandicapCode } from '../utils/fin-annee.js';

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

const nf = new Intl.NumberFormat('fr-FR');
const fmtNum = v => (Number.isFinite(Number(v)) ? nf.format(Math.round(Number(v) * 100) / 100) : '—');
const fmt10 = v => `${formatDecimal2(v)}/10`;
const fmt20 = v => `${formatDecimal2(Number(v) * 2)}/20`;
const fmtMoney = v => `${fmtNum(v)} FCFA`;
const ul = (items, empty = 'Aucun élément.') => (items && items.length
  ? `<ul style="margin:6px 0 6px 18px;padding:0">${items.map(i => `<li>${i}</li>`).join('')}</ul>`
  : `<p style="margin:6px 0;color:#64748b">${escapeHtml(empty)}</p>`);

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function normKey(value) {
  return stripAccents(String(value ?? '').toLowerCase()).trim();
}

function sId(s) { return String(pickValue(s && s.id, s && s.eleve_id, s && s.student_id, '') ?? ''); }
function sClassId(s) { return String(pickValue(s && s.class_id, s && s.classe_id, '') || ''); }
function sName(s) {
  const full = studentFullName ? studentFullName(s) : '';
  return full || pickValue(s && s.full_name, [s && s.nom, s && s.prenom].filter(Boolean).join(' '), '') || 'Élève';
}
function sGender(s) {
  const g = String(pickValue(s && s.gender, s && s.sexe, '') || '').toLowerCase();
  if (g.startsWith('f')) return 'F';
  if (g.startsWith('m')) return 'M';
  return '';
}
function sStatus(s) { return String(pickValue(s && s.statut, s && s.status, '') || 'Nouveau'); }
function nSid(n) { return String(pickValue(n && n.eleve_id, n && n.student_id, '') ?? ''); }
function nSubjId(n) { return String(pickValue(n && n.matiere_id, n && n.subject_id, '') ?? ''); }
function nVal(n) {
  const v = Number(pickValue(n && n.note, n && n.valeur, n && n.score));
  return Number.isFinite(v) ? v : null;
}
function nTerm(n) { return normalizeTerm(pickValue(n && n.trimestre, n && n.trimester, n && n.term)); }

/* Vocabulaire de base pour la correction orthographique */
const BASE_WORDS = [
  'bonjour', 'salut', 'bonsoir', 'merci', 'aide', 'aider', 'peux', 'veux', 'comment', 'quoi', 'qui', 'quand',
  'pas', 'non', 'oui', 'ne', 'n', 'y', 'si', 'ou', 'donc', 'alors', 'aussi', 'encore', 'deja', 'jamais', 'rien',
  'personne', 'chaque', 'meme', 'entre', 'vers', 'chez', 'sous', 'apres', 'avant', 'pendant', 'depuis', 'lors', 'ici',
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et', 'en', 'au', 'aux', 'ce', 'cette', 'cet', 'ces', 'son', 'sa',
  'ses', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'notre', 'nos', 'votre', 'vos', 'leur', 'leurs', 'je', 'tu', 'il',
  'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'est', 'sont', 'suis', 'es', 'sommes', 'etes', 'a', 'ai', 'as', 'avons',
  'avez', 'ont', 'avoir', 'etre', 'pour', 'par', 'sur', 'avec', 'dans', 'plus', 'moins', 'tres', 'bien', 'tout', 'tous',
  'toutes', 'toute', 'autre', 'autres', 'quelque', 'quelques', 'chaque', 'plusieurs', 'aucun', 'aucune',
  'combien', 'quel', 'quelle', 'quels', 'quelles', 'liste', 'affiche', 'afficher', 'montre', 'montrer', 'ouvre', 'ouvrir',
  'va', 'aller', 'page', 'onglet', 'ecran', 'espace', 'bouton', 'appuie', 'appuyer', 'clique', 'cliquer', 'lance', 'lancer',
  'eleve', 'eleves', 'classe', 'classes', 'matiere', 'matieres', 'note', 'notes', 'moyenne', 'moyennes', 'effectif', 'effectifs',
  'garcon', 'garcons', 'fille', 'filles', 'total', 'absent', 'absents', 'absente', 'presents', 'present', 'matin', 'soir',
  'journee', 'aujourdhui', 'hier', 'demain', 'semaine', 'mois', 'trimestre', 'annee', 'scolaire', 'sans', 'avec', 'pour',
  'dans', 'sur', 'tous', 'toutes', 'toute', 'toute', 'aucun', 'aucune', 'plus', 'moins', 'inferieur', 'inferieures',
  'superieur', 'superieures', 'premier', 'premiere', 'dernier', 'derniere', 'meilleur', 'meilleure', 'faible', 'taux',
  'reussite', 'reussi', 'redoublant', 'redoublants', 'redouble', 'transfere', 'transferes', 'abandon', 'decede', 'deces',
  'handicap', 'handicape', 'handicapes', 'besoins', 'specifiques', 'candidat', 'candidats', 'cep', 'contact', 'contacts',
  'telephone', 'telephones', 'whatsapp', 'numero', 'joindre', 'directeur', 'directeurs', 'agent', 'agents', 'enseignant',
  'enseignants', 'personnel', 'presence', 'presences', 'appel', 'valider', 'valide', 'cloturer', 'cloture', 'viser', 'visa',
  'registre', 'fiche', 'arret', 'mensuel', 'bilan', 'mutuelle', 'cotisation', 'cotisations', 'cotisant', 'cotisants',
  'don', 'dons', 'saluer', 'mariage', 'mariages', 'bapteme', 'baptemes', 'maladie', 'maladies', 'depense', 'depenses',
  'entree', 'entrees', 'recette', 'recettes', 'caisse', 'solde', 'encaisse', 'encaisser', 'payer', 'paye', 'payes',
  'ajouter', 'ajoute', 'modifier', 'modifie', 'supprimer', 'supprime', 'enregistrer', 'enregistre', 'mettre', 'mets', 'met',
  'marquer', 'marque', 'changer', 'change', 'corriger', 'corrige', 'remplacer', 'remplace', 'creer', 'cree', 'inscrire',
  'inscris', 'exporter', 'export', 'imprimer', 'telecharger', 'partager', 'apercu', 'pdf', 'excel', 'word', 'fichier',
  'parametres', 'sauvegarde', 'sauvegarder', 'donnees', 'profil', 'compte', 'comptes', 'utilisateurs', 'statut', 'sexe',
  'handicap', 'age', 'naissance', 'nom', 'prenom', 'bareme', 'coefficient', 'reordonner', 'reordonne', 'deplacer',
  'decision', 'conseil', 'fin', 'passage', 'passe', 'admis', 'cepd', 'pai', 'proposition', 'bulletin', 'bulletins',
  'synoptique', 'synthese', 'examen', 'examens', 'blanc', 'blancs', 'cartes', 'scolaires', 'effectifs', 'centralises',
  'existent', 'existe', 'manquent', 'manque', 'sont', 'est', 'ont', 'avoir', 'etre', 'faire', 'faut', 'falloir',
  'maths', 'mathematiques', 'math', 'francais', 'lecture', 'ecriture', 'eveil', 'sciences', 'eps', 'sport', 'anglais',
  'dessin', 'chant', 'morale', 'histoire', 'geographie', 'svt', 'calcul', 'dictee', 'grammaire', 'redaction',
  'kermesse', 'vente', 'jardin', 'activite', 'recette', 'autre', 'autres', 'divers', 'motif', 'libelle', 'observation',
  'administration', 'administrateur', 'principal', 'chef', 'encadreur', 'statisticien', 'responsable', 'bureau', 'agent',
  'secretaire', 'trésorier', 'tresorier', 'president', 'presidente', 'ecriture', 'lecture', 'seule', 'seul'
].concat(Array.from({ length: 20 }, (_, i) => String(i + 1)));

function buildVocabulary(data, domItems = []) {
  const set = new Set(BASE_WORDS);
  const addText = txt => tokenize(txt || '').forEach(t => { if (t.length > 1 && !/^\d+$/.test(t)) set.add(t); });
  (data?.students || []).forEach(s => addText(sName(s)));
  (data?.matieres || []).forEach(m => addText(m.nom || m.name || ''));
  (data?.classes || []).forEach(c => addText(`${c.name || ''} ${c.level || ''} ${c.division || ''}`));
  (data?.schools || []).forEach(s => addText(s.name || ''));
  (data?.profiles || []).forEach(p => addText(p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ')));
  VIEW_CATALOG.forEach(v => addText(v.label));
  Object.values(ROLE_VIEWS).forEach(list => list.forEach(([, label]) => addText(label)));
  (domItems || []).forEach(i => addText(i.label));
  return Array.from(set);
}

function prepare(text, data, domItems = []) {
  const rawTokens = tokenize(text);
  const vocab = buildVocabulary(data, domItems);
  const corrected = correctTokens(rawTokens, vocab, 0.72);
  const normalized = corrected.tokens.join(' ');
  return { normalized, tokens: corrected.tokens, rawTokens, vocab, corrections: corrected.corrections };
}

/** Nombres utiles hors mention de trimestre (« trimestre 2 », « T2 »). */
function numbersForValue(raw, normalized) {
  const cleaned = String(normalized || '')
    .replace(/\btrimestre\s*[123]\b/g, ' ')
    .replace(/\bt\s*[123]\b/g, ' ')
    .replace(/\b[123]\s*(?:er|e|eme)?\s*trimestre\b/g, ' ');
  return extractNumbers(cleaned).length ? extractNumbers(cleaned) : extractNumbers(raw);
}

/* ------------------------------------------------------------------ */
/* Moteur                                                              */
/* ------------------------------------------------------------------ */

export function createEngine({ state, render, getSupabase }) {
  let dataRef = null;

  const executor = createExecutor({
    state, render, getSupabase,
    onChanged: () => { dataRef = null; invalidateContext(); }
  });

  async function getData(force = false) {
    if (!force && dataRef) return dataRef;
    dataRef = await loadWorkspaceData(getSupabase, state, { force });
    return dataRef;
  }

  function scopeClassIds(n) {
    return targetClasses(n, dataRef || {}).map(c => String(c.id));
  }

  function targetClasses(n, data) {
    const classes = Array.isArray(data?.classes) ? data.classes : [];
    const tokens = String(n || '').split(' ').filter(Boolean);
    let matched = classes.filter(c => {
      const level = normKey(c.level || '');
      const name = normKey(c.name || '');
      const nameTokens = name.split(' ').filter(t => t.length > 1);
      if (level && tokens.includes(level)) return true;
      if (name && tokens.includes(name)) return true;
      if (nameTokens.length && nameTokens.every(t => tokens.includes(t))) return true;
      if (nameTokens.length && tokens.includes(nameTokens[0]) && /(cm2|cm1|ce2|ce1|cp2|cp1)/.test(nameTokens[0])) return true;
      return false;
    });
    // Division (A/B) si plusieurs classes du même niveau
    const singleLetters = tokens.filter(t => t.length === 1 && /[a-z]/.test(t));
    if (matched.length > 1 && singleLetters.length) {
      const refined = matched.filter(c => {
        const division = normKey(c.division || '');
        const nameTokens = normKey(c.name || '').split(' ').filter(Boolean);
        return (division && singleLetters.includes(division)) || nameTokens.some(t => singleLetters.includes(t));
      });
      if (refined.length) matched = refined;
    }
    if (matched.length) return matched;
    const cur = executor.classOf(data);
    if (cur) return [cur];
    return [];
  }

  function studentsInScope(data, n, options = {}) {
    const classes = targetClasses(n, data);
    const ids = new Set(classes.map(c => String(c.id)));
    let students = Array.isArray(data?.students) ? data.students : [];
    if (ids.size) students = students.filter(s => !sClassId(s) || ids.has(sClassId(s)));
    if (options.activeOnly !== false) students = students.filter(isActiveStudent);
    return { students, classes };
  }

  function classLabelOf(data, classId) {
    const c = (data?.classes || []).find(x => String(x.id) === String(classId));
    return c ? executor.classLabel(c) : '';
  }

  function studentLabel(data, s) {
    const cls = classLabelOf(data, sClassId(s));
    return `${escapeHtml(sName(s))}${cls ? ` <span style="color:#64748b">(${escapeHtml(cls)})</span>` : ''}`;
  }

  function findStudent(n, data) {
    // Utilise le texte brut de la requête (noms propres conservés)
    return executor.findStudentInText(n, data, executor.classOf(data)?.id || '');
  }

  function subjectsForScope(data, classIds) {
    let list = Array.isArray(data?.matieres) ? data.matieres : [];
    if (classIds && classIds.length) {
      const ids = new Set(classIds.map(String));
      const filtered = list.filter(m => !String(m.class_id || m.classe_id || '') || ids.has(String(m.class_id || m.classe_id || '')));
      if (filtered.length) list = filtered;
    }
    return list;
  }

  function resolveSubject(n, data, classIds) {
    const cls = executor.classOf(data);
    let subject = executor.findSubjectInText(n, data, classIds?.[0] || cls?.id || '');
    // Vérifie que la matière existe pour la classe
    return subject;
  }

  function subjectKeyOfNote(note, data) {
    const id = nSubjId(note);
    const matieres = Array.isArray(data?.matieres) ? data.matieres : [];
    const found = matieres.find(m => String(m.id) === id
      || normKey(m.nom || m.name || '').replace(/[^a-z0-9]+/g, '') === normKey(id).replace(/[^a-z0-9]+/g, ''));
    if (found) return { key: String(found.id), nom: found.nom || found.name || 'Matière', bareme: Number(found.bareme) > 0 ? Number(found.bareme) : (Number(note?.bareme) > 0 ? Number(note.bareme) : 10), coefficient: Number(found.coefficient) > 0 ? Number(found.coefficient) : 1 };
    return {
      key: id || 'autre',
      nom: pickValue(note?.matiere, note?.matiere_nom, note?.subject_name, id) || 'Matière',
      bareme: Number(note?.bareme) > 0 ? Number(note.bareme) : 10,
      coefficient: 1
    };
  }

  function normalizedNotes(data, { classIds = [], term = null, subject = null, studentId = null } = {}) {
    const idSet = new Set((classIds || []).map(String));
    let studentPool = Array.isArray(data?.students) ? data.students : [];
    if (studentId) studentPool = studentPool.filter(s => sId(s) === String(studentId));
    else if (idSet.size) studentPool = studentPool.filter(s => !sClassId(s) || idSet.has(sClassId(s)));
    const ids = new Set(studentPool.map(sId));
    return (data?.notes || []).filter(note => {
      if (ids.size && !ids.has(nSid(note))) return false;
      if (term != null && nTerm(note) != null && nTerm(note) !== term) return false;
      if (subject && !noteMatchesSubject(note, subject)) return false;
      return nVal(note) != null;
    });
  }

  function computeAverages(data, { classIds = [], term = null, subject = null, studentId = null } = {}) {
    const notes = normalizedNotes(data, { classIds, term, subject, studentId });
    const students = (data?.students || []).filter(s => {
      if (studentId) return sId(s) === String(studentId);
      const ids = new Set((classIds || []).map(String));
      return !ids.size || !sClassId(s) || ids.has(sClassId(s));
    });
    const byStudent = new Map();
    notes.forEach(note => {
      const sid = nSid(note);
      if (!byStudent.has(sid)) byStudent.set(sid, []);
      byStudent.get(sid).push(note);
    });
    const results = [];
    students.forEach(student => {
      const list = byStudent.get(sId(student)) || [];
      if (!list.length) return;
      if (subject) {
        const vals = list.map(note => {
          const b = Number(subject.bareme) > 0 ? Number(subject.bareme) : (Number(note.bareme) > 0 ? Number(note.bareme) : 10);
          return nVal(note) / b * 10;
        });
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        results.push({ student, avg10: avg, count: list.length });
        return;
      }
      const bySubject = new Map();
      list.forEach(note => {
        const info = subjectKeyOfNote(note, data);
        if (!bySubject.has(info.key)) bySubject.set(info.key, { info, vals: [] });
        bySubject.get(info.key).vals.push(nVal(note) / info.bareme * 10);
      });
      let sumW = 0; let sum = 0;
      bySubject.forEach(({ info, vals }) => {
        const m = vals.reduce((a, b) => a + b, 0) / vals.length;
        const w = Number(info.coefficient) > 0 ? Number(info.coefficient) : 1;
        sum += m * w; sumW += w;
      });
      if (sumW > 0) results.push({ student, avg10: sum / sumW, count: list.length });
    });
    return { results, notes };
  }

  function dataScopeNote(data) {
    const classes = targetClasses('', data);
    return classes.length ? ` (${classes.map(c => escapeHtml(executor.classLabel(c))).join(', ')})` : '';
  }

  /* ------------------------------------------------------------------ */
  /* Requêtes de données                                                 */
  /* ------------------------------------------------------------------ */

  function answerEffectifs(n, data) {
    if (/(combien|nombre).*(classe)/.test(n)) {
      const classes = data.classes || [];
      return { html: `🏫 Il y a <strong>${classes.length}</strong> classe(s) enregistrée(s) : ${classes.map(c => escapeHtml(executor.classLabel(c))).join(' · ') || '—'}.` };
    }
    const { students, classes } = studentsInScope(data, n);
    const active = students.filter(isActiveStudent);
    const boys = active.filter(s => sGender(s) === 'M');
    const girls = active.filter(s => sGender(s) === 'F');
    const unknown = active.length - boys.length - girls.length;
    const scopeLabel = classes.length ? classes.map(c => executor.classLabel(c)).join(', ') : 'périmètre chargé';
    const styleM = 'color:#334155;font-weight:800';
    const styleF = 'color:#dc2626;font-weight:800';
    const styleT = 'color:#16a34a;font-weight:800';
    let html = `<strong>👥 Effectifs — ${escapeHtml(scopeLabel)}</strong><br>`
      + `<p style="margin:6px 0;font-size:15px">`
      + `Garçons : <span style="${styleM}">${boys.length}</span> · `
      + `Filles : <span style="${styleF}">${girls.length}</span> · `
      + `Total : <span style="${styleT}">${active.length}</span>`
      + (unknown ? ` · Non précisé : ${unknown}` : '')
      + `</p>`;
    if (classes.length > 1) {
      html += `<ul style="margin:6px 0 6px 18px;padding:0">${classes.map(c => {
        const list = active.filter(s => sClassId(s) === String(c.id));
        return `<li><strong>${escapeHtml(executor.classLabel(c))}</strong> : garçons <span style="${styleM}">${list.filter(s => sGender(s) === 'M').length}</span> · filles <span style="${styleF}">${list.filter(s => sGender(s) === 'F').length}</span> · total <span style="${styleT}">${list.length}</span></li>`;
      }).join('')}</ul>`;
    }
    return { html };
  }

  function subjectForQuery(n, data, classIds) {
    const subject = resolveSubject(n, data, classIds);
    return subject;
  }

  function answerSansNote(n, data) {
    const classIds = targetClasses(n, data).map(c => String(c.id));
    const subject = subjectForQuery(n, data, classIds);
    const { students } = studentsInScope(data, n);
    if (!subject) {
      const subs = subjectsForScope(data, classIds).map(m => m.nom || m.name).filter(Boolean);
      return { html: `📝 Précisez la matière : « élèves sans note en mathématiques ». ${subs.length ? `Matières disponibles : ${escapeHtml(subs.join(' · '))}.` : ''}` };
    }
    const term = /(trimestre|\bt[123]\b)/.test(n) ? executor.parseTerm(n, null) : null;
    const termLabel = term ? ` — Trimestre ${term}` : ' — tous trimestres confondus';
    const notes = normalizedNotes(data, { classIds, subject, term })
      .filter(note => students.some(s => sId(s) === nSid(note)));
    const withNote = new Set(notes.map(n => nSid(n)));
    const missing = students.filter(s => !withNote.has(sId(s)));
    const subjectLabel = subject.nom || 'Matière';
    const buttons = [{ label: '📝 Ouvrir le cahier de notes', kind: 'navigate', view: 'notes' }];
    return {
      html: `<strong>📝 Élèves sans note en ${escapeHtml(subjectLabel)}${escapeHtml(dataScopeNote(data))}${escapeHtml(termLabel)}</strong><br>`
        + `<p style="margin:4px 0"><strong>${missing.length}</strong> élève(s) sans note sur ${students.length}.</p>`
        + ul(missing.slice(0, 80).map(s => studentLabel(data, s)), 'Tous les élèves ont une note dans cette matière ✅'),
      buttons
    };
  }

  function answerNotesComparison(n, data) {
    const below = /(moins de|inferieur|inferieures|au dessous|plus petit|plus faible|<)/.test(n);
    const above = /(plus de|superieur|superieures|au dessus|plus grand|meilleur|>)/.test(n);
    if (!below && !above) return null;
    const nums = numbersForValue('', n);
    const threshold = nums.length ? nums[0] : null;
    if (threshold == null) return { html: '📊 Précisez le seuil, par exemple : « notes inférieures à 5 en mathématiques ».' };
    const classIds = targetClasses(n, data).map(c => String(c.id));
    const subject = subjectForQuery(n, data, classIds);
    const term = /(trimestre|\bt[123]\b)/.test(n) ? executor.parseTerm(n, null) : null;
    const student = findStudent(n, data);
    const notes = normalizedNotes(data, { classIds, subject, term, studentId: student ? sId(student) : null })
      .filter(note => {
        const v = nVal(note);
        return below ? v < threshold : v > threshold;
      })
      .sort((a, b) => (below ? nVal(a) - nVal(b) : nVal(b) - nVal(a)));
    const studentById = new Map((data.students || []).map(s => [sId(s), s]));
    const label = `${below ? 'inférieures à' : 'supérieures à'} ${formatDecimal2(threshold)}`
      + (subject ? ` en ${subject.nom || ''}` : '')
      + (term ? ` (T${term})` : '');
    return {
      html: `<strong>📊 Notes ${escapeHtml(label)}</strong><br>`
        + `<p style="margin:4px 0"><strong>${notes.length}</strong> note(s) trouvée(s).</p>`
        + ul(notes.slice(0, 80).map(note => {
          const s = studentById.get(nSid(note));
          const info = subjectKeyOfNote(note, data);
          return `${s ? escapeHtml(sName(s)) : 'Élève'} — ${escapeHtml(info.nom)} : <strong>${escapeHtml(formatDecimal2(nVal(note)))}/${escapeHtml(info.bareme)}</strong>${nTerm(note) ? ` (T${nTerm(note)})` : ''}`;
        }), 'Aucune note ne correspond à ce critère.')
    };
  }

  function answerMoyennes(n, data) {
    const classIds = targetClasses(n, data).map(c => String(c.id));
    const term = /(trimestre|\bt[123]\b)/.test(n) ? executor.parseTerm(n, null) : null;
    const subject = subjectForQuery(n, data, classIds);
    const student = findStudent(n, data);
    const termLabel = term ? ` — Trimestre ${term}` : ' — tous trimestres';
    if (student) {
      const { results } = computeAverages(data, { classIds: [], term, subject, studentId: sId(student) });
      const r = results[0];
      if (!r) return { html: `📊 Aucune note trouvée pour <strong>${escapeHtml(sName(student))}</strong>${subject ? ` en ${escapeHtml(subject.nom || '')}` : ''}${escapeHtml(termLabel)}.` };
      return {
        html: `<strong>📊 Moyenne de ${escapeHtml(sName(student))}</strong>${subject ? ` en ${escapeHtml(subject.nom || '')}` : ''}${escapeHtml(termLabel)}<br>`
          + `<p style="margin:6px 0;font-size:15px">Moyenne : <strong style="color:#16a34a">${escapeHtml(fmt10(r.avg10))}</strong> (soit ${escapeHtml(fmt20(r.avg10))}) — ${r.count} note(s).</p>`
      };
    }
    if (subject) {
      const notes = normalizedNotes(data, { classIds, subject, term });
      if (!notes.length) return { html: `📊 Aucune note en <strong>${escapeHtml(subject.nom || '')}</strong>${escapeHtml(termLabel)}.` };
      const bareme = Number(subject.bareme) > 0 ? Number(subject.bareme) : (Number(notes[0].bareme) > 0 ? Number(notes[0].bareme) : 10);
      const vals = notes.map(note => nVal(note) / bareme * 10);
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      return {
        html: `<strong>📊 Moyenne en ${escapeHtml(subject.nom || '')}${escapeHtml(dataScopeNote(data))}${escapeHtml(termLabel)}</strong><br>`
          + `<p style="margin:6px 0;font-size:15px">Moyenne : <strong style="color:#16a34a">${escapeHtml(fmt10(avg))}</strong> (soit ${escapeHtml(fmt20(avg))}) — ${notes.length} note(s), ${vals.length} élève(s).</p>`
      };
    }
    const { results } = computeAverages(data, { classIds, term });
    if (!results.length) return { html: `📊 Aucune note trouvée${escapeHtml(dataScopeNote(data))}${escapeHtml(termLabel)} pour calculer une moyenne.` };
    const classAvg = results.reduce((sum, r) => sum + r.avg10, 0) / results.length;
    const sorted = results.slice().sort((a, b) => b.avg10 - a.avg10);
    return {
      html: `<strong>📊 Moyenne de la classe${escapeHtml(dataScopeNote(data))}${escapeHtml(termLabel)}</strong><br>`
        + `<p style="margin:6px 0;font-size:15px">Moyenne générale : <strong style="color:#16a34a">${escapeHtml(fmt10(classAvg))}</strong> (soit ${escapeHtml(fmt20(classAvg))}) sur ${results.length} élève(s) noté(s).</p>`
        + `<p style="margin:4px 0;color:#475569;font-size:13px">Meilleure moyenne : <strong>${escapeHtml(sName(sorted[0].student))}</strong> (${escapeHtml(fmt10(sorted[0].avg10))}) · Plus faible : <strong>${escapeHtml(sName(sorted[sorted.length - 1].student))}</strong> (${escapeHtml(fmt10(sorted[sorted.length - 1].avg10))}).</p>`
    };
  }

  function answerTauxReussite(n, data) {
    const classIds = targetClasses(n, data).map(c => String(c.id));
    const term = /(trimestre|\bt[123]\b)/.test(n) ? executor.parseTerm(n, null) : null;
    const nums = numbersForValue('', n);
    let seuil10 = 5;
    if (nums.length) {
      const x = nums[0];
      seuil10 = x > 10 ? x / 2 : x;
    }
    const { results } = computeAverages(data, { classIds, term });
    if (!results.length) return { html: `📊 Aucune note trouvée${escapeHtml(dataScopeNote(data))} pour calculer le taux de réussite.` };
    const passed = results.filter(r => r.avg10 >= seuil10);
    const pct = Math.round((passed.length / results.length) * 10000) / 100;
    return {
      html: `<strong>📊 Taux de réussite${escapeHtml(dataScopeNote(data))}${term ? ` — Trimestre ${term}` : ''}</strong><br>`
        + `<p style="margin:6px 0;font-size:15px">Seuil ${escapeHtml(formatDecimal2(seuil10))}/10 (${escapeHtml(formatDecimal2(seuil10 * 2))}/20) : <strong style="color:#16a34a">${escapeHtml(String(pct))}%</strong> — ${passed.length} élève(s) réussi(s) sur ${results.length} noté(s).</p>`
    };
  }

  function answerPremierDernier(n, data) {
    const classIds = targetClasses(n, data).map(c => String(c.id));
    const term = /(trimestre|\bt[123]\b)/.test(n) ? executor.parseTerm(n, null) : null;
    const subject = subjectForQuery(n, data, classIds);
    const { results } = computeAverages(data, { classIds, term, subject });
    if (!results.length) return { html: `📊 Aucune note trouvée${escapeHtml(dataScopeNote(data))} pour établir un classement.` };
    const sorted = results.slice().sort((a, b) => b.avg10 - a.avg10);
    const last = /dernier|derniere|plus faible|bas/.test(n) && !/premier|meilleur|tete/.test(n);
    if (last) {
      const worst = sorted.slice().reverse().slice(0, 5);
      return {
        html: `<strong>📊 Derniers du classement${escapeHtml(dataScopeNote(data))}${subject ? ` — ${escapeHtml(subject.nom || '')}` : ''}${term ? ` (T${term})` : ''}</strong><br>`
          + ul(worst.map((r, i) => `<strong>${escapeHtml(sName(r.student))}</strong> : ${escapeHtml(fmt10(r.avg10))}`))
      };
    }
    const best = sorted.slice(0, 5);
    return {
      html: `<strong>🏆 Premiers du classement${escapeHtml(dataScopeNote(data))}${subject ? ` — ${escapeHtml(subject.nom || '')}` : ''}${term ? ` (T${term})` : ''}</strong><br>`
        + ul(best.map((r, i) => `<strong>${escapeHtml(sName(r.student))}</strong> : ${escapeHtml(fmt10(r.avg10))}`))
    };
  }

  function answerAbsents(n, data) {
    const date = executor.dateFromText(n);
    const classIds = targetClasses(n, data).map(c => String(c.id));
    const idSet = new Set(classIds.map(String));
    const studentIds = new Set((data.students || []).filter(s => !idSet.size || !sClassId(s) || idSet.has(sClassId(s))).map(sId));
    const rows = (data.presences || []).filter(p => {
      const d = String(p.date_jour || p.date || '').slice(0, 10);
      if (d !== date) return false;
      const isAbsent = String(p.statut || '').toUpperCase() === 'A' || p.absent === true || p.present === false;
      if (!isAbsent) return false;
      const eid = String(pickValue(p.eleve_id, p.student_id, '') ?? '');
      if (studentIds.size && eid && !studentIds.has(eid)) return false;
      return true;
    });
    const onlyMorning = /matin/.test(n) && !/soir/.test(n);
    const onlyEvening = /soir/.test(n) && !/matin/.test(n);
    const studentById = new Map((data.students || []).map(s => [sId(s), s]));
    const namesFor = demi => rows
      .filter(p => String(p.demi_journee || p.demi || 'M').toUpperCase() === demi)
      .map(p => {
        const s = studentById.get(String(pickValue(p.eleve_id, p.student_id, '') ?? ''));
        return s ? studentLabel(data, s) : escapeHtml(String(pickValue(p.eleve_id, p.student_id, 'Élève')));
      });
    const matin = namesFor('M');
    const soir = namesFor('S');
    const dateLabel = date === todayISO() ? `aujourd’hui (${date})` : date;
    const parts = [];
    if (!onlyEvening) parts.push(`<strong>Matin</strong> : ${matin.length} absent(s)${matin.length ? '' : ''}${matin.length ? ul(matin, '') : ''}`);
    if (!onlyMorning) parts.push(`<strong>Soir</strong> : ${soir.length} absent(s)${soir.length ? ul(soir, '') : ''}`);
    if (!rows.length) {
      return {
        html: `<strong>📅 Absents du ${escapeHtml(dateLabel)}${escapeHtml(dataScopeNote(data))}</strong><br><p style="margin:4px 0;color:#16a34a">Aucune absence enregistrée pour cette date.</p>`,
        buttons: [{ label: '📅 Ouvrir le registre d’appel', kind: 'navigate', view: 'registre' }]
      };
    }
    return {
      html: `<strong>📅 Absents du ${escapeHtml(dateLabel)}${escapeHtml(dataScopeNote(data))}</strong><br>${parts.join('')}`,
      buttons: [{ label: '📅 Ouvrir le registre d’appel', kind: 'navigate', view: 'registre' }]
    };
  }

  function answerFlags(n, data) {
    const { students, classes } = studentsInScope(data, n, { activeOnly: false });
    const scope = ` (${classes.map(c => executor.classLabel(c)).join(', ') || 'périmètre chargé'})`;
    const listOf = (label, list, extra) => `<strong>${escapeHtml(label)}${escapeHtml(scope)}</strong><br><p style="margin:4px 0"><strong>${list.length}</strong> élève(s).</p>${ul(list.slice(0, 80).map(s => `${studentLabel(data, s)}${extra ? ` — ${escapeHtml(extra(s))}` : ''}`))}`;
    if (/\besh\b|handicap|besoins specifiques|handicape/.test(n)) {
      const list = students.filter(s => isHandicap(s) || String(pickValue(s.handicap, s.type_handicap, '') || '').trim());
      return { html: listOf('ESH — Élèves en situation de handicap', list, s => getHandicapCode(s) || 'Handicap') };
    }
    if (/\bedf\b|deplace|is_edf/.test(n)) {
      const list = students.filter(s => isEDF(s) || s.is_edf === true || s.edi === true);
      return { html: listOf('EDF — Élèves déplacés / à besoins spécifiques', list) };
    }
    if (/redoubl/.test(n)) {
      const list = students.filter(s => /redoubl/i.test(sStatus(s)));
      return { html: listOf('Redoublants', list, s => sStatus(s)) };
    }
    if (/transfere|transfert/.test(n)) {
      const list = students.filter(s => /transf/i.test(sStatus(s)));
      return { html: listOf('Élèves transférés', list, s => sStatus(s)) };
    }
    if (/abandon/.test(n)) {
      const list = students.filter(s => /abandon/i.test(sStatus(s)));
      return { html: listOf('Élèves en abandon', list, s => sStatus(s)) };
    }
    if (/decede|deces/.test(n)) {
      const list = students.filter(s => isStudentDeces(s) || /decede/i.test(sStatus(s)));
      return { html: listOf('Élèves décédés', list, s => sStatus(s)) };
    }
    if (/\bcep\b|candidat/.test(n)) {
      const cm2 = classes.filter(c => /cm2/i.test(`${c.level || ''} ${c.name || ''}`));
      const cm2Ids = new Set(cm2.map(c => String(c.id)));
      const list = (data.students || []).filter(s => isActiveStudent(s) && cm2Ids.has(sClassId(s)));
      return {
        html: `<strong>🎓 Candidats au CEP (CM2)${escapeHtml(scope)}</strong><br><p style="margin:4px 0"><strong>${list.length}</strong> candidat(s).</p>`
          + ul(list.slice(0, 100).map(s => `${studentLabel(data, s)}${pickValue(s.option_cep) ? ` — option ${escapeHtml(String(s.option_cep))}` : ''}`), 'Aucun élève en CM2 trouvé.')
      };
    }
    return null;
  }

  function answerPresenceAgents(n, data) {
    const date = executor.dateFromText(n);
    const rows = (data.presencesAgents || []).filter(p => String(p.date_jour || '').slice(0, 10) === date);
    const profileById = new Map((data.profiles || []).map(p => [String(p.id), p]));
    const nameOf = id => {
      const p = profileById.get(String(id));
      return p ? (p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ') || 'Agent') : 'Agent';
    };
    const dateLabel = date === todayISO() ? `aujourd’hui (${date})` : date;
    if (!rows.length) {
      return {
        html: `<strong>👥 Présence des agents — ${escapeHtml(dateLabel)}</strong><br><p style="margin:4px 0;color:#64748b">Aucun appel des agents enregistré pour cette date.</p>`,
        buttons: [{ label: '👥 Ouvrir Présence des agents', kind: 'navigate', view: 'agents' }]
      };
    }
    const presents = rows.filter(r => r.present !== false && !r.absent);
    const absents = rows.filter(r => r.present === false || r.absent === true);
    return {
      html: `<strong>👥 Présence des agents — ${escapeHtml(dateLabel)}</strong><br>`
        + `<p style="margin:4px 0">Présents : <strong style="color:#16a34a">${presents.length}</strong> · Absents : <strong style="color:#b91c1c">${absents.length}</strong></p>`
        + (absents.length ? `<p style="margin:4px 0"><strong>Absents :</strong></p>${ul(absents.map(r => escapeHtml(nameOf(r.agent_id))))}` : '')
        + (presents.length ? `<details style="margin-top:4px"><summary style="cursor:pointer;color:#475569;font-size:12px">Voir les ${presents.length} présents</summary>${ul(presents.map(r => escapeHtml(nameOf(r.agent_id))))}</details>` : '')
    };
  }

  function answerContacts(n, data) {
    const profiles = Array.isArray(data.profiles) ? data.profiles : [];
    const tokens = n.split(' ').filter(t => t.length > 1);
    const directOnly = /directeur|directeurs/.test(n);
    let list = profiles.filter(p => p && p.id);
    if (directOnly) {
      const dirs = list.filter(p => /directeur/i.test(String(p.role || '')));
      if (dirs.length) list = dirs;
    } else if (/agent|enseignant|personnel/.test(n)) {
      list = list.filter(p => !/super_admin|admin/i.test(String(p.role || '')));
    }
    // Recherche d'une personne précise
    const named = list.filter(p => {
      const name = p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ');
      const nt = tokenize(name).filter(t => t.length > 2);
      return nt.length && nt.some(t => tokens.some(q => q === t || tokenSimilarity(q, t) >= 0.86));
    });
    if (named.length) list = named;
    if (!list.length) return { html: `📞 Aucun contact trouvé${directOnly ? ' pour les directeurs' : ''}.` };
    const rows = list.slice(0, 60).map(p => {
      const name = p.full_name || [p.nom, p.prenom].filter(Boolean).join(' ') || p.identifiant || '—';
      const phone = p.whatsapp_phone || p.whatsapp || p.telephone || '';
      const school = p.ecole_nom || p.structure || '';
      return `<strong>${escapeHtml(name)}</strong>${p.role ? ` — ${escapeHtml(p.role)}` : ''}${school ? ` · ${escapeHtml(school)}` : ''} : ${phone ? `<a href="tel:${escapeHtml(phone)}" style="color:#16a34a;font-weight:700">${escapeHtml(phone)}</a>` : '<span style="color:#94a3b8">pas de téléphone</span>'}`;
    });
    return { html: `<strong>📞 Contacts${directOnly ? ' des directeurs' : ''}</strong>${ul(rows)}` };
  }

  function answerLists(n, data) {
    const { students, classes } = studentsInScope(data, n);
    if (/liste|tous|toutes|montre|affiche|donne/.test(n) && /eleve/.test(n)) {
      return { html: `<strong>👥 Liste des élèves${escapeHtml(dataScopeNote(data))}</strong> — ${students.length} élève(s)${ul(students.slice(0, 100).map(s => `${studentLabel(data, s)} — ${sGender(s) === 'F' ? 'Fille' : (sGender(s) === 'M' ? 'Garçon' : '—')} · ${escapeHtml(sStatus(s))}`), 'Aucun élève.' )}` };
    }
    if (/liste|toutes|affiche|montre/.test(n) && /classe/.test(n)) {
      const list = classes.length ? classes : (data.classes || []);
      return { html: `<strong>🏫 Classes</strong> — ${list.length}${ul(list.map(c => `<strong>${escapeHtml(executor.classLabel(c))}</strong> — ${(data.students || []).filter(s => sClassId(s) === String(c.id) && isActiveStudent(s)).length} élève(s)`))}` };
    }
    if (/liste|toutes|affiche|montre/.test(n) && /matiere/.test(n)) {
      const ids = targetClasses(n, data).map(c => String(c.id));
      const list = subjectsForScope(data, ids);
      return { html: `<strong>📚 Matières</strong> — ${list.length}${ul(list.map(m => `<strong>${escapeHtml(m.nom || m.name || '')}</strong> — barème ${escapeHtml(String(m.bareme ?? '—'))} · coefficient ${escapeHtml(String(m.coefficient ?? '—'))}`), 'Aucune matière.' )}` };
    }
    if (/liste|tous|toutes|affiche|montre/.test(n) && /(agent|enseignant|personnel)/.test(n)) {
      return answerContacts(n, data);
    }
    if (/liste|toutes|affiche|montre/.test(n) && /ecole/.test(n)) {
      const list = data.schools || [];
      return { html: `<strong>🏫 Écoles</strong> — ${list.length}${ul(list.map(s => `${escapeHtml(s.name || '')}${s.code_ecole ? ` — code ${escapeHtml(s.code_ecole)}` : ''}`), 'Aucune école chargée.' )}` };
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Détection des intentions                                            */
  /* ------------------------------------------------------------------ */

  function detectMutuelleQuery(n, raw) {
    const mentions = /\b(mutuelle|cotisation|cotisations|cotisant|cotisants|dons?|solde|caisse|cotiser)\b/.test(n);
    const events = /\b(mariage|mariages|bapteme|baptemes|deces|maladie|maladies|depense|depenses|entree|entrees|recette|recettes)\b/.test(n);
    const hints = /\b(bilan|combien|quel|quelle|liste|qui|montant|total|solde|caisse|resume|detail|nombre|statistique|presente|presenter|balance|affiche|afficher|montre|montrer|donne|donner|parle|parler)\b/.test(n);
    if (/\barret mensuel\b/.test(n) && !/registre|classe|eleve|bulletin/.test(n)) return true;
    if (mentions && (hints || events || /mutuelle/.test(n))) return true;
    if (events && hints && !/eleve|classe|note|presence|registre/.test(n)) return true;
    return false;
  }

  function mutuelleWriteIntent(n, raw) {
    if (/\b(eleve|eleves|classe|classes|note|notes|presence|presences|registre)\b/.test(n) && !/\bmutuelle\b/.test(n)) return null;
    const writeVerb = /\b(enregistr[a-z]*|ajout|ajoute|ajouter|saluer|salue|noter|note|mettre|mets|met|faire|fais|declarer|declare|nouveau|nouvelle|encaisse|encaisser|annul|annule|annuler|marquer|marque|payer|paye)\b/.test(n);
    const hasPerson = /\b(pour|de|a)\s+[a-z]{3,}/.test(n) && !/mutuelle|bilan|solde/.test(n) && /\b(mariage|bapteme|deces|maladie|don|depense|cotisation)\b/.test(n);
    // Annulation / encaissement de cotisation
    if (/\bcotisation\b/.test(n) && (/\b(annul|annule|annuler|supprim|supprime|retir|retire)\b/.test(n))) return { kind: 'cotisation', mode: 'cancel' };
    if (/\bcotisation\b/.test(n) && (/\b(encaisse|encaisser|enregistr[a-z]*|mettre|mets|met|marquer|marque|payer|paye|a jour)\b/.test(n)) && !/\b(qui|liste|combien|bilan|solde|resume)\b/.test(n)) {
      return { kind: 'cotisation', mode: 'pay' };
    }
    if (/\bdon\b|\bdons\b/.test(n) && (writeVerb || /\bdon\s*(de|d)\b/.test(n))) return { kind: 'don' };
    if (/\b(autre|autres)\b.*\b(depense|depenses)\b/.test(n) && writeVerb) return { kind: 'autre-depense' };
    if (/\b(entree|entrees|recette|recettes|kermesse|vente|activite)\b/.test(n) && writeVerb) return { kind: 'entree' };
    if (/\b(saluer|salue|enregistr[a-z]*|declarer|declare|noter|note)\b/.test(n) && /\b(mariage|bapteme|deces|maladie|evenement)\b/.test(n)) return { kind: 'depense' };
    if (/\b(depense|depenses)\b/.test(n) && writeVerb && /(mariage|bapteme|deces|maladie|evenement)/.test(n)) return { kind: 'depense' };
    if (/\b(mariage|bapteme|deces)\b/.test(n) && /\b(un|une|le|la|ce|cette)\b/.test(n) && writeVerb) return { kind: 'depense' };
    if (/\b(faut|il faut)\b/.test(n) && /\b(don|depense|entree|mariage|bapteme|deces|maladie)\b/.test(n)) {
      if (/\bdon\b/.test(n)) return { kind: 'don' };
      if (/\bentree\b/.test(n)) return { kind: 'entree' };
      return { kind: 'depense' };
    }
    return null;
  }

  function buildMutuelleWriteReply(intent, n, raw, data, numbers) {
    const members = mutuelleMembers(data, state);
    const schools = Array.isArray(data.schools) ? data.schools.filter(s => s && s.id && s.name) : [];
    const matchedMember = findMember(members, raw);
    const matchedSchool = findSchool(schools, raw);
    const memberName = matchedMember?.name || '';
    let schoolName = matchedSchool?.name || '';
    if (!schoolName && matchedMember?.schoolName) schoolName = matchedMember.schoolName;
    const effectiveNumbers = numbersForValue(raw, n);
    const montant = effectiveNumbers.length ? effectiveNumbers[0] : undefined;
    if (intent.kind === 'cotisation') {
      return { cards: [executor.buildCotisationCard(intent.mode, { memberName, montant }, { data })] };
    }
    let category = '';
    if (/\bmariage/.test(n)) category = 'Mariage';
    else if (/\bbapteme/.test(n)) category = 'Baptême';
    else if (/\bdeces/.test(n)) category = 'Décès';
    else if (/\bmaladie/.test(n)) category = 'Maladie / Autre dépense';
    const note = '';
    const parsed = { montant: montant || '', category, memberName, schoolName, note };
    return { cards: [executor.buildOperationCard(intent.kind, parsed, { data })] };
  }

  function detectAttendanceWrite(n) {
    if (/\b(absent|absente|absence|present|presents)\b/.test(n)
      && /\b(mets|met|mettre|marque|marquer|declare|declarer|signale|signaler|enregistre|enregistrer|passe|rendre|rends|note)\b/.test(n)) return true;
    if (/\b(absent|absente)\b/.test(n) && /\b(matin|soir|journee|aujourdhui)\b/.test(n) && !/\b(qui|liste|combien|bilan)\b/.test(n)) return true;
    return false;
  }

  function detectNoteWrite(n, raw, data, numbers) {
    const hasWriteVerb = /\b(mets|met|mettre|modifie|modifier|change|changer|corrige|corriger|ajoute|ajouter|saisis|saisir|enregistre|enregistrer|donne|donner|attribue|attribuer|remplace|remplacer|passe)\b/.test(n);
    const hasNumber = numbersForValue(raw, n).length > 0;
    const noteWord = /\b(note|notes)\b/.test(n);
    const classId = executor.classOf(data)?.id || '';
    const subject = executor.findSubjectInText(n, data, classId);
    if (/(moyenne|moyennes|taux|reussite|classement|premier|dernier|meilleur|faible|comparaison|inferieur|superieur|moins de|plus de)/.test(n)) return false;
    if (/\bfaut\b|\bfalloir\b/.test(n) && !hasWriteVerb) return false;
    if (hasNumber && noteWord && (subject || /maths|mathematiques|francais|lecture|eveil|eps|sport/.test(n))) return true;
    if (hasNumber && hasWriteVerb && subject) return true;
    if (hasNumber && hasWriteVerb && /\b(maths|mathematiques|francais|lecture|eveil|eps|sport|matiere)\b/.test(n)) return true;
    return false;
  }

  function detectStudentWrite(n) {
    if (/\b(eleve|eleves)\b/.test(n)) {
      if (/\b(supprim|supprime|supprimer|effac|efface|effacer|retir|retire|enleve|enlever)\b/.test(n)) return 'delete';
      if (/\b(ajout|ajoute|ajouter|inscri|inscrire|inscris|creer|cree|nouvel|nouvelle|nouveau)\b/.test(n)) return 'add';
      if (/\b(modifi|modifie|modifier|change|changer|renomme|renommer|corrige|corriger|mettre a jour|mets a jour|mets|met|marque|marquer|declare|declarer)\b/.test(n)) return 'edit';
    }
    if (/\b(redoubl\w*|transf\w*|abandon\w*|deced\w*|edf|handicap\w*)\b/.test(n) && /\b(mets|met|mettre|marque|marquer|declare|declarer|change|changer|modifie|modifier)\b/.test(n) && !/mutuelle|don|depense|cotisation/.test(n)) {
      if (!/\b(mariage|bapteme|deces|maladie|note|notes)\b/.test(n)) return 'edit';
    }
    return null;
  }

  function detectSubjectWrite(n) {
    if (!/\b(matiere|matieres)\b/.test(n) && !/\b(bareme|coefficient)\b/.test(n)) return null;
    if (/\b(supprim|supprime|supprimer|effac|efface|retir|retire)\b/.test(n)) return 'delete';
    if (/\b(reordonn|reordonne|reordonner|monter|monte|deplacer|deplace|mettre en premier|en tete|premier)\b/.test(n)) return 'reorder';
    if (/\b(ajout|ajoute|ajouter|creer|cree|nouvelle|nouveau)\b/.test(n)) return 'add';
    if (/\b(modifi|modifie|modifier|change|changer|corrige|corriger|mets|met|mettre)\b/.test(n) || /\b(bareme|coefficient)\b/.test(n)) return 'edit';
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Recherche d'écran / bouton                                          */
  /* ------------------------------------------------------------------ */

  function catalogEntries() {
    const entries = [];
    const role = state.profile?.role === 'chef_ceb' ? 'chef-ceb'
      : state.profile?.role === 'chef_personnel' ? 'chef-personnel'
        : state.profile?.role === 'responsable_examens' ? 'responsable-examens'
          : state.profile?.role === 'super_admin' ? 'admin-principal' : state.profile?.role || '';
    // vues du rôle courant d'abord, puis toutes les vues accessibles
    const push = (roleKey, list) => list.forEach(([id, label]) => entries.push({
      id, label, type: roleKey === 'admin-principal' ? 'admin-tab' : 'view', role: roleKey,
      keywords: `${id} ${label} ${roleKey}`, scoreHint: roleKey === role ? 0.06 : 0
    }));
    if (ROLE_VIEWS[role]) push(role, ROLE_VIEWS[role]);
    Object.entries(ROLE_VIEWS).forEach(([r, list]) => { if (r !== role) push(r, list); });
    entries.push({ id: 'settings', label: 'Paramètres', type: 'action', action: 'open-settings', keywords: 'parametres reglages theme profil mot de passe', scoreHint: 0 });
    entries.push({ id: 'backup', label: 'Sauvegarder mes données', type: 'action', action: 'quick-backup', keywords: 'sauvegarde backup google drive pack excel', scoreHint: 0 });
    return entries;
  }

  function findCatalogTarget(n, data) {
    const tokens = n.split(' ').filter(t => t.length > 1);
    const entries = catalogEntries();
    const vocab = buildVocabulary(data, []);
    let best = null; let bestScore = 0;
    entries.forEach(entry => {
      let score = phraseScore(tokens, entry.label, vocab);
      const labelTokens = tokenize(entry.label).filter(t => t.length > 1);
      if (labelTokens.length && labelTokens.every(lt => tokens.some(q => q === lt || tokenSimilarity(q, lt) >= 0.86))) score = Math.max(score, 0.9);
      score += entry.scoreHint || 0;
      // Bonus vue du rôle courant
      if (score > bestScore) { bestScore = score; best = entry; }
    });
    // Fuse en secours (tolérance aux fautes)
    try {
      const fuse = new Fuse(entries, { keys: ['label', 'keywords'], threshold: 0.4, ignoreLocation: true, includeScore: true });
      const hit = fuse.search(n)[0];
      if (hit) {
        const s = (1 - (hit.score || 0)) * 0.82 + (hit.item.scoreHint || 0);
        if (s > bestScore) { bestScore = s; best = hit.item; }
      }
    } catch (_) {}
    return bestScore >= 0.56 ? { entry: best, score: bestScore } : null;
  }

  function findBestDomAction(n, data, tokens) {
    const items = scanDomActions(document);
    if (!items.length) return null;
    const vocab = buildVocabulary(data, items);
    let best = null; let bestScore = 0;
    items.forEach(item => {
      let score = phraseScore(tokens, item.label || item.keywords, vocab);
      const label = normKey(item.label);
      if (label && n.includes(label) && label.length >= 4) score = Math.max(score, 0.95);
      if (item.visible) score += 0.04;
      if (score > bestScore) { bestScore = score; best = item; }
    });
    try {
      const fuse = new Fuse(items, { keys: ['label', 'keywords'], threshold: 0.42, ignoreLocation: true, includeScore: true });
      const hit = fuse.search(n)[0];
      if (hit) {
        const s = (1 - (hit.score || 0)) * 0.8 + (hit.item.visible ? 0.04 : 0);
        if (s > bestScore) { bestScore = s; best = hit.item; }
      }
    } catch (_) {}
    return bestScore >= 0.52 ? { item: best, score: bestScore } : null;
  }

  async function navigateIntent(n, data) {
    const tokens = n.split(' ').filter(t => t.length > 1);
    // Retour
    if (/\b(retour|retourner|revenir|back)\b/.test(n)) {
      const items = scanDomActions(document);
      const back = items.find(i => /^(app-retour|app-simple-retour)$/.test(i.action) || /retour/i.test(i.label))
        || items.find(i => /retour/i.test(i.label));
      if (back) return { html: `↩️ ${executor.clickItem(back) ? 'Retour effectué.' : 'Impossible de revenir en arrière.'}` };
      return { html: '↩️ Aucun bouton Retour disponible sur cet écran.' };
    }
    // Déconnexion -> confirmation rouge
    if (/\b(deconnexion|deconnecter|deconnecte|logout)\b/.test(n)) {
      const items = scanDomActions(document);
      const quit = items.find(i => /quitter|deconnect/i.test(i.label));
      if (quit) return { cards: [executor.actionCardFor(quit, { danger: true })] };
    }
    // Recherche d'un bouton explicite dans l'interface active
    const explicitClick = /\b(appuie|appuyer|clique|cliquer|bouton|actionne|actionner|lance|lancer)\b/.test(n);
    if (explicitClick) {
      const domHit = findBestDomAction(n, data, tokens);
      if (domHit && domHit.score >= 0.58) {
        return executor.performDomAction(domHit.item);
      }
    }
    // Recherche d'un écran
    const cat = findCatalogTarget(n, data);
    const domHit = findBestDomAction(n, data, tokens);
    if (cat && (!domHit || cat.score >= domHit.score || cat.score >= 0.7)) {
      const entry = cat.entry;
      if (entry.type === 'action') {
        if (entry.action === 'open-settings') return executor.openModal('settings');
        if (entry.action === 'quick-backup') return executor.openModal('backup');
      }
      if (entry.type === 'admin-tab') {
        const ok = await executor.navigateTo('admin-principal', { adminTab: entry.id });
        return ok
          ? { html: `📂 Onglet ouvert : <strong>${escapeHtml(entry.label)}</strong>.` }
          : { html: `⛔ Impossible d’ouvrir « ${escapeHtml(entry.label)} » : accès réservé à l’Administrateur Principal.` };
      }
      const ok = await executor.navigateTo(entry.id);
      return ok
        ? { html: `📂 Écran ouvert : <strong>${escapeHtml(entry.label)}</strong>.` }
        : { html: `⛔ Je n’ai pas pu ouvrir « ${escapeHtml(entry.label)} » avec votre rôle actuel (${escapeHtml(state.profile?.role || '')}).` };
    }
    if (domHit && domHit.score >= 0.58) {
      return executor.performDomAction(domHit.item);
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Suggestions dynamiques                                              */
  /* ------------------------------------------------------------------ */

  function getSuggestions() {
    const activeView = (() => {
      try {
        const active = document.querySelector('.role-nav .nav-item.active[data-view]');
        if (active) return active.dataset.view;
        const adminTab = document.querySelector('.admin-tab.active[data-admin-tab]');
        if (adminTab) return `admin:${adminTab.dataset.adminTab}`;
      } catch (_) {}
      return state.view || '';
    })();
    if (activeView === 'mutuelle' || activeView === 'bureau-mutuelle') {
      return ['Bilan de la mutuelle', 'Qui n’a pas payé ?', 'Saluer un baptême de 5000', 'Arrêt mensuel de mars', 'Enregistrer un don'];
    }
    if (/registre|registres/.test(activeView)) {
      return ['Absents du jour', 'Mets Ali absent ce matin', 'Valider l’appel du jour', 'Clôturer le mois'];
    }
    if (/notes|evaluer|examblanc|bulletins|annuel|synthese|stats/.test(activeView)) {
      return ['Élèves sans note en mathématiques', 'Notes inférieures à 5', 'Moyenne de la classe', 'Mettre 8 en maths à un élève'];
    }
    if (/eleves|maclasse|ecole|ecoles|effectifs|classes|agents|personnel/.test(activeView)) {
      return ['Effectifs garçons filles', 'Élèves ESH EDF', 'Absents du jour', 'Ajouter un élève'];
    }
    if (/^admin:/.test(activeView)) {
      return ['Suivi des notes saisies', 'Comptes & Utilisateurs', 'Ouvrir la mutuelle'];
    }
    return ['Bilan de la mutuelle', 'Effectifs garçons filles', 'Absents du jour', 'Élèves sans note en mathématiques', 'Ouvrir le cahier de notes'];
  }

  /* ------------------------------------------------------------------ */
  /* Routage principal                                                   */
  /* ------------------------------------------------------------------ */

  async function send(text) {
    const raw = String(text || '').trim();
    if (!raw) return { html: '' };
    const data = await getData();
    const domItems = scanDomActions(document);
    const prep = prepare(raw, data, domItems);
    const n = prep.normalized;
    const tokens = prep.tokens;
    const numbers = numbersForValue(raw, n);

    try {
      // 0. Salutations / aide
      if (/^(bonjour|salut|bonsoir|hello|coucou|bjr|slt|merci|ok|oui|non)\b/.test(n) && tokens.length <= 4
        && !/(ouvre|affiche|mets|ajoute|supprime|bilan|effectif|absent|note|mutuelle)/.test(n)) {
        return {
          html: `Bonjour 👋 Je suis votre assistant Éduc' Nakambé. Je comprends le français familier, courant, soutenu, avec fautes ou SMS. Demandez-moi un écran (« ouvre le cahier de notes »), une action (« mets Ali absent ce matin », « saluer un baptême de 5000 ») ou une statistique (« effectifs garçons filles », « élèves sans note en maths »).`,
          buttons: [{ label: '📊 Bilan de la mutuelle', kind: 'send', text: 'bilan de la mutuelle' }]
        };
      }
      if (/\b(aide|aider|que sais tu|que peux tu|comment utiliser|commandes)\b/.test(n)) {
        return {
          html: `<strong>🤖 Ce que je sais faire</strong>`
            + `<p style="margin:4px 0;color:#475569;font-size:13px">Je couvre toutes les vues et tous les boutons de votre espace, et je comprends tous les registres de langue.</p>`
            + ul([
              '<strong>Ouvrir un écran</strong> : « ouvre le cahier de notes », « montre-moi la mutuelle », « onglet comptes utilisateurs »',
              '<strong>Élèves</strong> : « ajoute un élève », « modifie Ali en redoublant », « supprime l’élève Kaboré »',
              '<strong>Notes</strong> : « mets 8 en maths à Ali », « élèves sans note en lecture », « notes inférieures à 5 », « moyenne de la classe »',
              '<strong>Présences</strong> : « mets Ali absent ce matin », « absents du jour », « clôturer le mois », « viser le registre »',
              '<strong>Mutuelle</strong> : « bilan de la mutuelle », « qui n’a pas payé ? », « saluer un baptême de 5000 », « arrêt mensuel de mars »',
              '<strong>Exports</strong> : « appuie sur exporter pdf », « exporter le bilan en excel »'
            ])
            + `<p style="margin:4px 0;color:#64748b;font-size:12px">Toute écriture, suppression ou action critique passe par une carte de confirmation.</p>`
        };
      }

      // 1. Exports / boutons critiques explicites
      if (/\b(export|exporter|telecharger|imprimer|partager|apercu|pdf|excel|xlsx|word|docx)\b/.test(n)
        && !/\b(mutuelle|bilan)\b/.test(n) && !/note|eleve|matiere/.test(n)) {
        const viewHint = /registre/.test(n) ? 'registre' : (/bulletin/.test(n) ? 'bulletins' : (/synthese/.test(n) ? 'synthese' : ''));
        return await executor.triggerExport(n, viewHint);
      }
      if (/\b(export|exporter|pdf|excel|xlsx|word)\b/.test(n) && /\b(mutuelle|bilan|arret mensuel)\b/.test(n)) {
        await executor.navigateTo('mutuelle');
        await executor.waitForAction(a => /export/i.test(a.label) || a.mutAction === 'export-pdf' || a.mutAction === 'export-excel', 1800);
        return await executor.triggerExport(n, 'mutuelle');
      }

      // 2. Mutuelle — écriture
      const mutWrite = mutuelleWriteIntent(n, raw);
      if (mutWrite) {
        return buildMutuelleWriteReply(mutWrite, n, raw, data, numbers);
      }

      // 3. Mutuelle — consultation
      if (detectMutuelleQuery(n, raw)) {
        return answerMutuelleQuery(n, data, state);
      }

      // 4. Paramètres / sauvegarde
      if (/\b(parametres|parametres?|reglages|theme|sauvegarde|sauvegarder|backup)\b/.test(n)
        && !/\b(eleve|note|matiere|mutuelle|registre|classe|export)\b/.test(n)) {
        if (/sauvegarde|backup/.test(n)) return await executor.openModal('backup');
        return await executor.openModal('settings');
      }

      // 5. Présence / absences — écriture
      if (detectAttendanceWrite(n)) {
        const student = findStudent(raw, data);
        const absent = !/\b(present|presents|presente)\b/.test(n) || /\b(absent|absente|absence)\b/.test(n);
        return { cards: [executor.buildAttendanceCard(data, { text: raw, studentId: student ? sId(student) : '', absent })] };
      }

      // 6. Notes — écriture
      if (detectNoteWrite(n, raw, data, numbers)) {
        const classId = executor.classOf(data)?.id || '';
        const subject = executor.findSubjectInText(n, data, classId);
        if (subject) {
          let noteVal = numbersForValue(raw, n)[0];
          const allNums = numbersForValue(raw, n);
          if (allNums.length > 1 && /\b(remplace|remplacer|passe de|de .* a|ancienne|nouvelle|au lieu)\b/.test(n)) noteVal = allNums[allNums.length - 1];
          const student = findStudent(raw, data);
          const term = /(trimestre|\bt[123]\b)/.test(n) ? executor.parseTerm(n, 1) : 1;
          // Plusieurs élèves + plusieurs notes : une carte par élève
          const pairs = [];
          if (/\bet\b|,/.test(raw)) {
            const parts = raw.split(/\s+et\s+|[,;]/i);
            parts.forEach(part => {
              const s = findStudent(part, data);
              const nums = numbersForValue(part, normalizeText(part));
              if (s && nums.length) pairs.push({ student: s, note: nums[0] });
            });
          }
          if (pairs.length > 1) {
            return { cards: pairs.map(p => executor.buildNoteCard(data, { studentId: sId(p.student), subjectName: subject.nom, note: p.note, term, text: raw })) };
          }
          return { cards: [executor.buildNoteCard(data, {
            studentId: student ? sId(student) : '',
            subjectName: subject.nom || '',
            note: noteVal,
            term,
            text: raw
          })] };
        }
      }

      // 7. Élèves — écriture
      const studentWrite = detectStudentWrite(n);
      if (studentWrite === 'add') return { cards: [executor.buildAddStudentCard(data, {})] };
      if (studentWrite === 'delete') return { cards: [executor.buildDeleteStudentCard(data, { text: raw })] };
      if (studentWrite === 'edit') return { cards: [executor.buildEditStudentCard(data, { text: raw })] };

      // 8. Matières — écriture
      const subjectWrite = detectSubjectWrite(n);
      if (subjectWrite === 'reorder') return { cards: [executor.buildReorderSubjectCard(data, { text: raw })] };
      if (subjectWrite) {
        let nomMatiere = '';
        if (subjectWrite === 'add') {
          const rt = tokenize(raw);
          const idx = rt.findIndex(t => t === 'matiere' || t === 'matieres');
          const fillers = new Set(['une', 'un', 'de', 'du', 'des', 'la', 'le', 'les', 'nouvelle', 'nouveau', 'ajoute', 'ajouter', 'cree', 'creer', 'avec', 'bareme', 'coefficient', 'matiere', 'matieres']);
          const after = (idx >= 0 ? rt.slice(idx + 1) : rt.slice()).filter(t => !fillers.has(t) && !/^\d+$/.test(t));
          nomMatiere = after.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        }
        return { cards: [executor.buildSubjectCard(subjectWrite, data, { text: raw, nom: nomMatiere })] };
      }

      // 9. Registre : validation appel, clôture, visa, présence agents
      if (/\b(valide|valider|enregistre|enregistrer)\b/.test(n) && /\b(appel|presence|presences)\b/.test(n)
        && !/\b(agent|agents|personnel)\b/.test(n)) {
        await executor.navigateTo('registre');
        const item = await executor.waitForAction(a => a.action === 'validate-day' || /valider.*appel/i.test(normKey(a.label)), 1800);
        if (item) return { cards: [executor.actionCardFor(item)] };
        return { html: '📅 Je n’ai pas trouvé le bouton « Valider l’appel du jour » sur l’écran du registre. Vérifiez que la classe est chargée.' };
      }
      if (/\b(clotur|cloture|cloturer|arreter|arrete)\b/.test(n) && /\b(mois)\b/.test(n)) {
        return { cards: [executor.buildCloseMonthCard(data, { text: raw })] };
      }
      if (/\b(vis|viser|visa)\b/.test(n) && /\b(registre|arret|mensuel|mois)\b/.test(n)) {
        return { cards: [executor.buildVisaCard(data, { text: raw })] };
      }
      if (/\b(presence|presences|present|absent|appel)\b/.test(n) && /\b(agent|agents|personnel|enseignant|enseignants)\b/.test(n)) {
        if (detectAttendanceWrite(n) && !/\bagent|personnel|enseignant/.test(raw)) { /* déjà traité */ }
        return { cards: [executor.buildAgentPresenceCard(data, { text: raw })] };
      }

      // 10. Fin d'année / PAI
      if (/\bpai\b/.test(n)) return { cards: [executor.buildPaiCard(data, { text: raw })] };
      if (/\b(decision|conseil|fin d annee|fin d annee|passage|promu|proposition)\b/.test(n)
        && /\b(enregistr[a-z]*|met|mets|mettre|marque|marquer|donne|decide|decider|passe|redouble|admis)\b/.test(n)) {
        return { cards: [executor.buildFinAnneeCard(data, { text: raw })] };
      }

      // 11. Requêtes de données
      if (/\b(sans note|sans notes|pas de note|n a pas de note|na pas de note|sans aucune note)\b/.test(n)) {
        return answerSansNote(n, data);
      }
      const flagsAnswer = answerFlags(n, data);
      if (flagsAnswer) return flagsAnswer;
      if (/\b(absent|absents|absente|absences)\b/.test(n) && !/\b(agent|agents|personnel)\b/.test(n)) {
        return answerAbsents(n, data);
      }
      if (/\b(presence|presences|appel)\b/.test(n) && /\b(agent|agents|personnel|enseignant|enseignants)\b/.test(n)) {
        return answerPresenceAgents(n, data);
      }
      if (/\b(contact|contacts|telephone|numeros?|whatsapp|joindre|appeler)\b/.test(n)) {
        return answerContacts(n, data);
      }
      if (/\b(moyenne|moyennes)\b/.test(n)) return answerMoyennes(n, data);
      if (/\b(taux de reussite|taux de reussite|reussite|taux)\b/.test(n)) return answerTauxReussite(n, data);
      if (/\b(premier|premiere|meilleur|meilleure|tete|dernier|derniere|plus faible|bas du classement)\b/.test(n)) {
        return answerPremierDernier(n, data);
      }
      const compare = answerNotesComparison(n, data);
      if (compare) return compare;
      if (/\b(effectif|effectifs|combien.*eleve|nombre.*eleve|garcon|garcons|fille|filles)\b/.test(n)) {
        return answerEffectifs(n, data);
      }
      const lists = answerLists(n, data);
      if (lists) return lists;
      if (/\b(combien|nombre)\b/.test(n) && /\b(eleve|eleves)\b/.test(n)) return answerEffectifs(n, data);

      // 12. Navigation / clic / recherche sémantique universelle
      const navReply = await navigateIntent(n, data);
      if (navReply) return navReply;

      // 13. Repli : essayer une dernière recherche DOM
      const tokensNoStop = tokens.filter(t => !['peux', 'tu', 'je', 'veux', 'merci', 'svp', 'stp', 'faut', 'faire'].includes(t));
      const domHit = findBestDomAction(tokensNoStop.join(' '), data, tokensNoStop);
      if (domHit && domHit.score >= 0.55) {
        return executor.performDomAction(domHit.item);
      }
      return {
        html: `🤔 Je n’ai pas compris « ${escapeHtml(raw)} ». Reformulez librement, par exemple : « ouvre le cahier de notes », « effectifs garçons filles », « mets Ali absent ce matin », « bilan de la mutuelle » ou « élèves sans note en maths ».`,
        buttons: [{ label: '❓ Aide', kind: 'send', text: 'aide' }]
      };
    } catch (error) {
      console.error('[Agent] Erreur :', error);
      return { html: `❌ ${escapeHtml(error?.message || String(error))}` };
    }
  }

  return {
    send,
    getData,
    reset: () => { dataRef = null; },
    prewarm: () => { getData().catch(() => {}); },
    getSuggestions,
    contextBadge: () => contextBadge(state),
    contextLine: () => contextCardLine(state),
    navigateView: async (view) => {
      const ok = await executor.navigateTo(view);
      return { html: ok ? `📂 Écran ouvert : <strong>${escapeHtml(view)}</strong>.` : `⛔ Impossible d’ouvrir « ${escapeHtml(view)} ».` };
    }
  };
}
