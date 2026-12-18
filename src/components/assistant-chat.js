/**
 * 💬 « Discuter avec moi » — assistant global d'App Bagré.
 * Présent sur tous les espaces connectés (Titulaire, Directeur, Encadreur,
 * Chef CEB, Chef du personnel, Statisticien, Mutuelle CEB).
 * - Ouvre et présente les vues utiles selon le rôle.
 * - Répond aux questions (taux de réussite, présences, EDF/ESH, personnel,
 *   mutuelle) sans jamais exposer les listes nominatives aux membres simples.
 * - Propose des actions en 1 clic avec carte ✅ Confirmer / ❌ Annuler :
 *   matières, appel, Abandon/Actif, décision de fin d'année, cotisations et
 *   événements de la Mutuelle (bureau uniquement).
 * - Conversation naturelle multi-tours en français via Pollinations.ai,
 *   avec repli hors ligne.
 */

import { setProfileAccountActive, deactivateAccount, reactivateAccount } from '../utils/account-status.js';
import { invalidateTable } from '../utils/fastCache.js';

const ROOT_ID = 'bagreAssistantRoot';
const STYLE_ID = 'bagreAssistantStyles';
const POLLINATIONS_URL = 'https://text.pollinations.ai/';
const WELCOME_TEXT = 'Bonjour ! Que voulez-vous savoir ou faire sur votre plateforme ?';
const FALLBACK_AGENT_REPLY = "Je ne suis pas en mesure d'exécuter cette commande pour l'instant. Essayez de reformuler votre demande autrement.";
const QUICK_CHIPS = [
  'Vérifier ce qui manque',
  'Comment dicter les notes ?',
  'Mettre un élève en abandon',
  'Faire redoubler un élève'
];
const ROLE_CHIPS = {
  titulaire: [
    'Présente-moi ma fiche synthèse',
    'Cahier classé',
    'Synoptique de la classe',
    'Registre d\'appel',
    'Comment dicter les notes ?',
    'Vérifier ce qui manque'
  ],
  directeur: [
    'Présente-moi le synoptique de l\'école',
    'Bilan et synthèse des trimestres',
    'Qui parmi les agents est absent aujourd\'hui ?',
    'Synoptique de la classe',
    'Ouvre la mutuelle'
  ],
  encadreur: [
    'Présente-moi la synthèse CEB du CP',
    'Synoptique de l\'école',
    'Liste des responsables',
    'Ouvre la mutuelle'
  ],
  chef_ceb: [
    'Présente-moi la synthèse CEB du CP',
    'Synoptique de l\'école',
    'Liste des responsables / agents',
    'Ouvre la mutuelle'
  ],
  chef_personnel: [
    'Effectifs du personnel',
    'Bilans mensuels des agents',
    'Ouvre la mutuelle'
  ],
  statisticien: [
    'Combien d\'élèves EDF / ESH dans la CEB ?',
    'Ouvre la mutuelle'
  ],
  super_admin: [
    'Qui est en attente ?',
    'Qui est en ligne ?',
    'Combien de notes saisies ?',
    'Quelle école n\'a pas encore saisi ?',
    'Ouvre le suivi des notes',
    'Ouvre les cartes CM2'
  ]
};
const ROLE_LABELS = {
  titulaire: 'Titulaire',
  directeur: "Directeur d'école",
  encadreur: 'Encadreur',
  chef_ceb: 'Chef de la CEB',
  chef_personnel: 'Chef du personnel',
  statisticien: 'Statisticien',
  responsable_examens: 'Responsable des examens',
  super_admin: 'Administrateur principal',
  agent_bureau_ceb: 'Agent du bureau CEB'
};
const SYSTEM_PROMPT_BASE = [
  "Tu es l'assistant d'App Bagré, l'application de gestion scolaire de la CEB de Bagré (Burkina Faso).",
  "Réponds en français simple, en 3 phrases maximum, sans jargon.",
  "Aide sur : la saisie des notes et la dictée vocale, les élèves, l'Abandon, les décisions de fin d'année (Redouble, Passe, Exclu), les bulletins, la fiche synthèse, le PAI, les synoptiques, les statistiques EDF/ESH, le personnel et la Mutuelle de la CEB.",
  "Ne demande jamais de données personnelles et ne donne pas d'instructions dangereuses."
].join(' ');
const AGENT_SYSTEM_PROMPT = [
  "Tu es l'agent d'exécution d'App Bagré (CEB de Bagré, Burkina Faso).",
  "Réponds UNIQUEMENT avec un objet JSON strict, sans texte ni balise autour : {\"reply\": \"phrase courte en français\", \"action\": {\"type\": \"...\", ...paramètres}}.",
  "Types d'action autorisés : navigate, update_grade, start_vertical_dictation, mark_attendance, update_student_status, manage_subject, update_synthese_notes, mutuelle_record, admin_user_access.",
  "Utilise exclusivement les identifiants et noms présents dans le contexte autorisé fourni. N'invente aucune donnée.",
  "Pour navigate : {\"type\":\"navigate\",\"view\":\"cle de vue\",\"label\":\"libelle\"}.",
  "Pour update_grade : {\"type\":\"update_grade\",\"student\":\"nom ou rang\",\"subject\":\"matiere\",\"value\":note,\"trimestre\":1}.",
  "Pour start_vertical_dictation : {\"type\":\"start_vertical_dictation\",\"subject\":\"matiere\",\"start\":1}.",
  "Pour mark_attendance : {\"type\":\"mark_attendance\",\"student\":\"nom\",\"absent\":true,\"period\":\"MS\",\"date\":\"AAAA-MM-JJ\"} ou {\"all\":true}.",
  "Pour update_student_status : {\"type\":\"update_student_status\",\"student\":\"nom\",\"status\":\"actif|abandon|redouble|passe|exclu\"}.",
  "Pour manage_subject : {\"type\":\"manage_subject\",\"operation\":\"add|remove\",\"name\":\"matiere\",\"max\":10}.",
  "Pour update_synthese_notes : {\"type\":\"update_synthese_notes\",\"field\":\"difficultes|suggestions\",\"value\":\"texte\",\"trimestre\":1}.",
  "Pour mutuelle_record : {\"type\":\"mutuelle_record\",\"kind\":\"cotisation|don|mariage|bapteme|deces\",\"member\":\"nom\",\"amount\":montant}.",
  "Pour admin_user_access : {\"type\":\"admin_user_access\",\"operation\":\"grant|block\",\"target\":\"nom du compte\"}.",
  "Ne demande jamais de mot de passe, de code bancaire ni de donnée personnelle hors du contexte."
].join(' ');
const SUPPORTED_AGENT_ACTIONS = new Set([
  'navigate',
  'update_grade',
  'start_vertical_dictation',
  'mark_attendance',
  'update_student_status',
  'manage_subject',
  'update_synthese_notes',
  'mutuelle_record',
  'admin_user_access'
]);

// Conversation conservée tant que le même utilisateur reste connecté.
let persistedConversation = { owner: '', messages: [], llm: [] };

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[.,!?;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeKey(value) {
  return normalizeText(value).replace(/[^a-z0-9]/g, '');
}

function isAbandonStatus(status) {
  const raw = String(status || '').trim().toLowerCase();
  return raw === 'a' || raw.includes('abandon');
}

function hasNoteValue(notes, studentId, subjectId) {
  return (notes || []).some(note =>
    String(note.studentId) === String(studentId)
    && String(note.subjectId) === String(subjectId)
    && note.value !== null
    && note.value !== undefined
    && String(note.value).trim() !== ''
  );
}

function formatRate(value) {
  const num = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(num)) return String(value);
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function formatPercent(ok, total) {
  if (!total) return '—';
  return `${Math.round((ok / total) * 1000) / 10} % (${ok}/${total})`;
}

function formatFCFA(value) {
  const n = Number(value) || 0;
  return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function todayFR() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function wait(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

async function waitFor(predicate, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = predicate();
      if (value) return value;
    } catch (error) { /* ignore */ }
    await wait(120);
  }
  return null;
}

function dictationHelpText() {
  const supported = typeof window !== 'undefined'
    && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  return [
    '🎤 Dicter les notes :',
    '1. Ouvrez « Notes » puis l’onglet « 👤 Saisie par élève ».',
    '2. Touchez « 🎤 Dicter les notes » et autorisez le microphone.',
    '3. Dites une note (« 7 », « 7,5 », « 7 virgule 5 ») : elle s’écrit et la matière suivante s’allume en vert.',
    '4. Dites « passer » ou « suivant » pour sauter une matière, « corriger » ou « retour » pour revenir en arrière.',
    '5. La dictée s’arrête seule à la dernière matière : vérifiez puis touchez « Enregistrer & Élève suivant → ».',
    supported
      ? 'Astuce : parlez dans un endroit calme, près du micro.'
      : '⚠️ Ce navigateur ne propose pas la dictée vocale. Utilisez Chrome ou Edge sur Android ou ordinateur.'
  ].join('\n');
}

function offlineFallbackText() {
  return FALLBACK_AGENT_REPLY;
}

function extractJsonObject(text) {
  const raw = String(text || '').trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  if (!raw) return null;
  try {
    const direct = JSON.parse(raw);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;
  } catch (error) { /* tenter l'extraction */ }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (error) { /* JSON invalide */ }
  }
  return null;
}

function cleanIntentName(raw) {
  let name = normalizeText(raw)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  name = name.replace(/^(?:l\s+)?(?:eleve|etudiant|etudiante)\s+/, '');
  name = name.replace(/\s+(?:stp|svp|merci|s il te plait|s il vous plait)$/, '').trim();
  if (!name || /^(?:un|une|l|le|la)?\s*(?:eleve|etudiant|etudiante)$/.test(name)) return '';
  return name;
}

function parseStudentIntent(q) {
  let m;
  // Fin d'année — Redouble
  m = q.match(/(?:fais|faire|fais le|mets?|mettre|met|envoie[rz]?|envoyer|propose[rz]?|proposer)\s+redoubler\s+(.+)$/)
    || q.match(/(?:fais|faire|mets?|mettre|met|envoie[rz]?|envoyer|propose[rz]?|proposer)\s+(.+?)\s+en\s+redoublement$/)
    || q.match(/^(?:redoubler|redouble)\s+(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'decision', decision: 'Redouble', name, label: 'faire redoubler (Redouble)', confirmLabel: 'faire redoubler (Redouble)' };
  }
  // Fin d'année — Passe
  m = q.match(/(?:fais|faire)\s+passer\s+(.+)$/)
    || q.match(/(?:mets?|mettre|met|passe[rz]?|passer)\s+(.+?)\s+en\s+(?:passe|passage)$/)
    || q.match(/(?:fais|faire)\s+(.+?)\s+passer$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'decision', decision: 'Passe', name, label: 'faire passer (Passe)', confirmLabel: 'faire passer (Passe)' };
  }
  // Fin d'année — Exclu
  m = q.match(/(?:mets?|mettre|met|exclure|exclus?|exclu)\s+(.+?)\s+(?:en\s+)?exclu(?:s|e|sion)?$/)
    || q.match(/^(?:exclure|exclus|exclu)\s+(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'decision', decision: 'Exclu', name, label: 'proposer Exclu', confirmLabel: 'proposer Exclu' };
  }
  // Statut — enlever l'Abandon (remettre Actif)
  m = q.match(/(?:enleve[rz]?|enlever|retire[rz]?|retirer|supprime[rz]?|supprimer|sortir|sors)\s+(?:l\s+)?abandon\s+(?:de\s+|pour\s+|a\s+)?(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'status', active: true, name, label: 'remettre Actif', confirmLabel: 'remettre Actif' };
  }
  m = q.match(/(?:remets?|remettre|reactive[rz]?|reactiver|mets?|mettre|met)\s+(.+?)\s+(?:actif|active|en\s+actif)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'status', active: true, name, label: 'remettre Actif', confirmLabel: 'remettre Actif' };
  }
  if (!/\babandon\b/.test(q) && !/\bredoubl/.test(q)) {
    m = q.match(/(?:remets?|remettre|reactive[rz]?|reactiver)\s+(.+)$/);
    if (m) {
      const name = cleanIntentName(m[1]);
      return { kind: 'status', active: true, name, label: 'remettre Actif', confirmLabel: 'remettre Actif' };
    }
  }
  // Statut — mettre en Abandon
  m = q.match(/(?:mets?|mettre|met|passer?|passe|basculer?|mise?|marquer?|declare[rz]?)\s+(.+?)\s+(?:en\s+)?abandon(?:ne|e)?$/)
    || q.match(/(.+?)\s+en\s+abandon$/)
    || q.match(/^abandon\s+(?:de\s+|pour\s+)?(.+)$/);
  if (m) {
    const name = cleanIntentName(m[1]);
    return { kind: 'status', active: false, name, label: 'mettre en Abandon', confirmLabel: 'mettre en Abandon' };
  }
  return null;
}

function isCompletionQuestion(q) {
  return /est ce que tout est (rempli|complet)|tout est (rempli|complet)|verifi(?:e|er|ez)? ce qui manque|qu est ce qui manque|ce qui manque|faire le point|etat de la classe|diagnostic/.test(q);
}

function fr2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return (Math.round(num * 100) / 100).toFixed(2).replace('.', ',');
}

function frNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return String(Math.round(num * 100) / 100).replace('.', ',');
}

function wantsClassRanking(q) {
  const explicitRank = /\b(?:classement|rang|premier|premiere|premiers|premieres|1er|1ere|1re|meilleur|meilleure|meilleurs|meilleures|dernier|derniere|derniers|dernieres|moins bonne moyenne|plus faible moyenne|plus basse moyenne|en tete|tete de classe|major de)\b/.test(q)
    || /\b\d{1,2}\s*(?:er|ere|re|e|eme|ieme)\s+(?:de\s+(?:la|ma)\s+classe|du\s+classement|au\s+classement|de\s+classe)\b/.test(q)
    || /\b(?:deuxieme|second|seconde|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|neuvieme|dixieme|onzieme|douzieme)\b/.test(q);
  const bareOrdinal = /\b\d{1,2}\s*(?:e|eme|ieme)\b/.test(q) && /\b(?:qui est|qui occupe|quelle place|quel rang|qui a|qui obtient)\b/.test(q);
  if (!explicitRank && !bareOrdinal) return false;
  if (/^(?:presente|ouvre|affiche|montre|va|voir|liste)\b/.test(q)) return false;
  if (/(?:absent|present|abandon|redoubl|bulletin|marque|mets|supprime|dicte|saisis|enregistre)\b/.test(q)
    && !/(?:classement|rang|moyenne|classe)/.test(q)) return false;
  return true;
}

function parseClassRankTarget(q) {
  if (/(?:dernier|derniere|derniers|dernieres|moins bonne moyenne|plus faible moyenne|plus basse moyenne|lanterne rouge)/.test(q)) return { type: 'last' };
  const m = q.match(/\brang\s*(?:n\s*)?(\d{1,2})\b/)
    || q.match(/\b(\d{1,2})\s*(?:er|ere|re|e|eme|ieme)\b/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 1) return { type: 'rank', rank: n };
  }
  for (const token of q.split(/\s+/)) {
    if (Object.prototype.hasOwnProperty.call(FRENCH_ORDINALS, token)) return { type: 'rank', rank: FRENCH_ORDINALS[token] };
  }
  if (/(?:premier|premiere|1er|1ere|meilleur|meilleure|en tete|tete de classe|major de)/.test(q)) return { type: 'rank', rank: 1 };
  return null;
}

function wantsSynopticReadiness(q) {
  if (/(?:synoptique|tableau).*(?:pret|prete|disponible|complet|complete)/.test(q)) return true;
  if (/(?:toutes?\s+les?\s+)?(?:classes?|ecoles?|etablissements?).*(?:rempli|saisi|complete|complet|fini).*(?:notes?|bulletins?|synoptique|tableau)?/.test(q)) return true;
  if (/(?:notes?|bulletins?).*(?:toutes?\s+les?\s+classes?|rempli|saisi|complet|pret)/.test(q)) return true;
  if (/(?:manque|incomplet|pas fini).*(?:notes?|classes?|synoptique)/.test(q)) return true;
  return false;
}

function wantsPaiQuery(q) {
  if (!/\bpai\b/.test(q)) return false;
  if (/(?:ouvre|presente|affiche|montre|va voir|voir)\b/.test(q) && !/(?:discipline|taux|ecart|variance|rappelle)/.test(q)) return false;
  return /(?:discipline|taux|ecart|variance|progression|rappelle|mon pai|quel|quelle|donne|info|detail|resume|pai)/.test(q);
}

function wantsOmittedGradesQuery(q) {
  if (/(?:eleves?|etudiants?).*(?:n a pas de note|pas de note|sans note|note manquante|notes manquantes|oublie)/.test(q)) return true;
  if (/notes?\s+(?:oubliee?s?|manquantes?|non saisies?|absentes?)/.test(q)) return true;
  if (/(?:y a t il|est ce qu il y a|il y a).*(?:note oubliee|eleve sans note|eleve qui n a pas de note)/.test(q)) return true;
  // « Combien d'élèves ne sont pas notés ? » / « Nombre d'élèves non notés ».
  if (/(?:combien|nombre|nb)\s+(?:d\s+)?eleves?[^?]*?(?:non notes?|pas notes?|sans note)/.test(q)) return true;
  if (/eleves?\s+(?:non notes?|pas notes?|sans note)/.test(q)) return true;
  return false;
}

function isDictationQuestion(q) {
  if (/(?:je\s+veux|je\s+voudrais|veux|voudrais|commence[rz]?|lancer|lance[rz]?|demarre[rz]?|demarrer)\s+(?:a\s+)?dicter/.test(q)) return false;
  if (/dicter\s+(?:les\s+|des\s+)?notes\s+(?:en|de|pour|dans\s+l\s+ordre|a\s+partir)/.test(q)) return false;
  if (/^(?:dicte|dicter)\s+(?:les\s+|des\s+)?notes/.test(q)) return false;
  return /comment (?:on )?dicte|comment dicter|dictee vocale|comment utiliser (?:le )?micro|micro.*notes/.test(q);
}

function parseGradeNumber(raw) {
  const s = String(raw || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/virgule/g, ',')
    .replace(/(\d)\s*\/\s*\d+/g, '$1');
  const m = s.match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const value = Number(m[0].replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function findSubjectByQuery(subjects, query) {
  const wanted = normalizeText(query);
  if (!wanted) return null;
  const list = (subjects || []).slice().sort((a, b) => normalizeText(b.name).length - normalizeText(a.name).length);
  return list.find(item => normalizeText(item.name) === wanted)
    || list.find(item => normalizeText(item.name).includes(wanted) || wanted.includes(normalizeText(item.name)))
    || null;
}

function isMutuelleTopic(q) {
  if (/\bmutuelle\b/.test(q)) return true;
  if (/\b(?:cotisation|cotisations)\b/.test(q)) return true;
  if (/\b(?:solde|caisse)\b/.test(q)) return true;
  if (/\bcollect/.test(q)) return true;
  if (/\b(?:mariages?|baptemes?|deces)\b/.test(q)) return true;
  if (/\b(?:encaisse|encaisser|encaissez|salue|saluer|saluez|salues)\b/.test(q)) return true;
  if (/\bdons?\b/.test(q) && /(?:\d|montant|fcfa|francs?|mutuelle|recu|total|enregistre|enregistrer|ajoute|ajouter|note|noter|declare|declarer)/.test(q)) return true;
  return false;
}

function normalizeNameTokens(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function matchStudentsByName(students, query) {
  const tokens = normalizeNameTokens(query);
  if (!tokens.length) return [];
  const results = [];
  (students || []).forEach(student => {
    const nameNorm = normalizeText(student.name);
    const nameTokens = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const allMatch = tokens.every(token =>
      nameTokens.some(nt => nt === token || nt.startsWith(token) || (token.length >= 3 && nt.includes(token)))
    );
    const fullPhrase = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').includes(tokens.join(' '));
    if (!allMatch && !fullPhrase) return;
    const exact = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').trim() === tokens.join(' ')
      || nameTokens.slice().sort().join(' ') === tokens.slice().sort().join(' ');
    results.push({ student, exact, full: fullPhrase });
  });
  const exact = results.filter(item => item.exact);
  if (exact.length === 1) return [exact[0].student];
  const full = results.filter(item => item.full);
  if (full.length === 1) return [full[0].student];
  return results.map(item => item.student);
}

const FRENCH_ORDINALS = {
  premier: 1, premiere: 1, premiers: 1, premieres: 1,
  deuxieme: 2, second: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5,
  sixieme: 6, septieme: 7, huitieme: 8, neuvieme: 9, dixieme: 10,
  onzieme: 11, douzieme: 12, treizieme: 13, quatorzieme: 14, quinzieme: 15,
  seizieme: 16, 'dix-septieme': 17, 'dix-huitieme': 18, 'dix-neuvieme': 19, vingtieme: 20
};
const ORDINAL_FILLERS = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'eleve', 'eleves', 'etudiant', 'etudiante', 'etudiants',
  'numero', 'num', 'no', 'n', 'position', 'rang', 'place', 'celui', 'celle', 'du', 'de', 'd',
  'au', 'aux', 'a'
]);

/**
 * Repère une position (1er, 2e, numéro 5, dernier…) et nettoie le nom restant.
 * Retourne { position, last, cleaned } : position = -1 pour « dernier ».
 */
function parseOrdinalQuery(query) {
  const norm = normalizeText(query);
  const rawTokens = norm.split(/\s+/).filter(Boolean);
  const tokens = [];
  rawTokens.forEach(token => {
    const numMatch = token.match(/^(\d{1,3})(?:eme|e|er|ere|re)$/);
    if (numMatch) { tokens.push(numMatch[1]); return; }
    tokens.push(token);
  });
  let position = 0;
  let last = false;
  const rest = [];
  tokens.forEach(token => {
    if (!position && !last) {
      if (/^\d{1,3}$/.test(token)) { position = parseInt(token, 10); return; }
      if (FRENCH_ORDINALS[token]) { position = FRENCH_ORDINALS[token]; return; }
      if (token === 'dernier' || token === 'derniere' || token === 'derniers') { last = true; return; }
    }
    rest.push(token);
  });
  const hasOrdinal = position > 0 || last;
  const cleaned = rest
    .filter(token => !hasOrdinal || !ORDINAL_FILLERS.has(token))
    .join(' ')
    .trim();
  return { position: last ? -1 : position, last, cleaned, hasOrdinal };
}

/**
 * Résout un élève par nom OU par position dans la liste (1er, 2e, dernier…).
 * Renvoie { student } | { matches } | { error: 'position', ... }.
 */
function resolveStudentQuery(students, query) {
  const list = Array.isArray(students) ? students : [];
  const parsed = parseOrdinalQuery(query);
  if (parsed.hasOrdinal && !parsed.cleaned) {
    const index = parsed.last ? list.length - 1 : parsed.position - 1;
    if (index < 0 || index >= list.length) {
      return { error: 'position', position: Math.abs(parsed.position), size: list.length, last: parsed.last };
    }
    return { student: list[index], position: index + 1, byPosition: true };
  }
  const searchQuery = parsed.cleaned || query;
  const matches = matchStudentsByName(list, searchQuery);
  if (matches.length === 1) return { student: matches[0], matches, byPosition: false };
  return { matches, query: searchQuery, byPosition: false };
}

function teacherAvatarSvg() {
  return `<svg class="bagre-assistant-avatar" viewBox="0 0 64 64" role="img" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <circle cx="32" cy="32" r="31" fill="#fef3c7"/>
    <path d="M12 62c0-12 8-19 20-19s20 7 20 19z" fill="#047857"/>
    <path d="M25 44l7 9 7-9" fill="none" stroke="#facc15" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 52v10" stroke="#facc15" stroke-width="2" stroke-linecap="round"/>
    <rect x="28.5" y="36" width="7" height="8" rx="3" fill="#8d5524"/>
    <circle cx="32" cy="27" r="13" fill="#8d5524"/>
    <circle cx="19" cy="28" r="2.6" fill="#8d5524"/>
    <circle cx="45" cy="28" r="2.6" fill="#8d5524"/>
    <path d="M19 27c0-11 6-16 13-16s13 5 13 16c-2-6-7-9-13-9s-11 3-13 9z" fill="#1f2937"/>
    <circle cx="26.5" cy="27" r="1.7" fill="#0f172a"/>
    <circle cx="37.5" cy="27" r="1.7" fill="#0f172a"/>
    <path d="M23 22.5c2-1.2 4.5-1.2 6.5-.4M34.5 22.1c2-.8 4.5-.8 6.5.4" stroke="#1f2937" stroke-width="1.6" stroke-linecap="round" fill="none"/>
    <path d="M26.5 32.5c1.8 2.4 3.6 3.4 5.5 3.4s3.7-1 5.5-3.4" stroke="#3b1d0e" stroke-width="2" stroke-linecap="round" fill="none"/>
    <rect x="10" y="45" width="13" height="16" rx="2" fill="#facc15" stroke="#b45309" stroke-width="1.5"/>
    <path d="M13.5 50h6M13.5 54h6M13.5 58h4" stroke="#78350f" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="22.5" cy="48" r="3" fill="#8d5524"/>
    <g class="teacher-wave">
      <path d="M49 44l4-7" stroke="#8d5524" stroke-width="4" stroke-linecap="round"/>
      <circle cx="54" cy="35" r="4" fill="#8d5524"/>
      <path d="M52 35v-3M54.5 34.5v-3.5M57 35.5v-2.5" stroke="#8d5524" stroke-width="2.4" stroke-linecap="round"/>
    </g>
  </svg>`;
}

function cleanFicheNoteTail(tail) {
  let rest = String(tail || '').trim();
  rest = rest.replace(/^(?:de\s+|dans\s+|sur\s+|pour\s+)?(?:ma\s+|la\s+|cette\s+|les?\s+)?fiche\s+(?:synth[eè]se|centrale)\b/i, '');
  rest = rest.replace(/^[\s:;,.\-–—]+/, '').trim();
  return rest;
}

function parseFicheNoteCommand(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const verb = '(?:ajoute[rz]?|ajouter|mets?|mettre|met|note[rz]?|noter|inscris?|inscrire|ecris?|écris?|ecrire|écrire)';
  const prefix = `${verb}\\s+(?:dans\\s+|en\\s+|aux?\\s+|sur\\s+)?(?:les?\\s+|mes\\s+|une\\s+)?`;
  const both = text.match(new RegExp(`^${prefix}(?:difficult[ée]s?|difficulte)\\s*(?:et|/|,)\\s*(?:les?\\s+|mes\\s+)?suggestions?\\b(.*)$`, 'i'));
  if (both) return { field: 'both', text: cleanFicheNoteTail(both[1]) };
  const diff = text.match(new RegExp(`^${prefix}(?:difficult[ée]s?|difficulte)\\b(.*)$`, 'i'));
  if (diff) return { field: 'difficultes', text: cleanFicheNoteTail(diff[1]) };
  const sugg = text.match(new RegExp(`^${prefix}suggestions?\\b(.*)$`, 'i'));
  if (sugg) return { field: 'suggestions', text: cleanFicheNoteTail(sugg[1]) };
  return null;
}

function appendFicheText(current, addition) {
  const base = String(current || '').trim();
  const add = String(addition || '').trim();
  if (!add) return base;
  if (!base) return add;
  if (normalizeText(base).includes(normalizeText(add))) return base;
  const sep = /[.!?;]$/.test(base) ? ' ' : ' ; ';
  return `${base}${sep}${add}`;
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${ROOT_ID} .bagre-assistant-fab {
      position: fixed; right: 12px; bottom: 12px; z-index: 900;
      height: 44px; padding: 0 14px 0 7px; border-radius: 999px;
      border: 1px solid #0f3d23; background: #0f3d23; color: #fff;
      font: 800 13px/1 Arial, Helvetica, sans-serif;
      box-shadow: 0 6px 18px rgba(15,23,42,.22);
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
      white-space: nowrap; max-width: calc(100vw - 24px);
    }
    #${ROOT_ID} .bagre-assistant-fab:active { transform: scale(.97); }
    #${ROOT_ID} .bagre-assistant-avatar {
      width: 28px; height: 28px; border-radius: 50%; flex: 0 0 auto; display: block;
      box-shadow: 0 0 0 1px rgba(250,204,21,.55);
    }
    #${ROOT_ID} .bagre-assistant-head .bagre-assistant-avatar { width: 26px; height: 26px; }
    #${ROOT_ID} .bagre-assistant-title { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
    #${ROOT_ID}.is-speaking .bagre-assistant-avatar { animation: bagreTeacherPulse .9s ease-in-out infinite; }
    #${ROOT_ID}.is-speaking .teacher-wave {
      animation: bagreTeacherWave .55s ease-in-out infinite alternate;
      transform-box: fill-box; transform-origin: 20% 85%;
    }
    @keyframes bagreTeacherPulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.07); } }
    @keyframes bagreTeacherWave { from { transform: rotate(-9deg); } to { transform: rotate(16deg); } }
    #${ROOT_ID} .bagre-assistant-panel {
      position: fixed; right: 12px; bottom: 60px; z-index: 900;
      width: min(380px, calc(100vw - 24px)); max-height: min(74vh, 580px);
      display: flex; flex-direction: column; overflow: hidden;
      background: #fff; border: 1px solid #cbd5e1; border-radius: 14px;
      box-shadow: 0 12px 34px rgba(15,23,42,.25);
      font: 14px/1.4 Arial, Helvetica, sans-serif; color: #0f172a;
    }
    #${ROOT_ID} .bagre-assistant-panel[hidden] { display: none; }
    #${ROOT_ID} .bagre-assistant-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 9px 12px; background: #0f3d23; color: #fff; font-weight: 800; font-size: 14px;
    }
    #${ROOT_ID} .bagre-assistant-head-actions { display: inline-flex; align-items: center; gap: 6px; }
    #${ROOT_ID} .bagre-assistant-clear {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 8px; font-weight: 700; font-size: 12px; cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-close {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      width: 28px; height: 28px; font-weight: 800; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-messages {
      flex: 1 1 auto; overflow-y: auto; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 8px; background: #f8fafc;
      min-height: 140px;
    }
    #${ROOT_ID} .bagre-assistant-msg {
      max-width: 94%; padding: 8px 10px; border-radius: 10px;
      white-space: normal; overflow-wrap: anywhere; font-size: 13.5px;
    }
    #${ROOT_ID} .bagre-assistant-msg.is-bot { align-self: flex-start; background: #fff; border: 1px solid #e2e8f0; }
    #${ROOT_ID} .bagre-assistant-msg.is-user { align-self: flex-end; background: #0f3d23; color: #fff; }
    #${ROOT_ID} .bagre-assistant-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    #${ROOT_ID} .bagre-assistant-actions button {
      border: 1px solid #cbd5e1; background: #fff; color: #0f3d23; border-radius: 8px;
      padding: 6px 10px; font-weight: 700; font-size: 12.5px; cursor: pointer;
    }
    #${ROOT_ID} .bagre-assistant-actions button.is-confirm { border-color: #16a34a; color: #15803d; background: #f0fdf4; }
    #${ROOT_ID} .bagre-assistant-actions button.is-cancel { border-color: #fca5a5; color: #b91c1c; background: #fef2f2; }
    #${ROOT_ID} .bagre-assistant-chips {
      display: flex; gap: 6px; overflow-x: auto; padding: 8px 10px;
      border-top: 1px solid #e2e8f0; background: #fff;
    }
    #${ROOT_ID} .bagre-assistant-chips button {
      flex: 0 0 auto; border: 1px solid #cbd5e1; background: #f1f5f9; border-radius: 999px;
      padding: 6px 10px; font-size: 12px; font-weight: 700; color: #0f172a;
      cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-form {
      display: flex; flex-direction: row; align-items: center; gap: 8px;
      padding: 8px 10px; border-top: 1px solid #e2e8f0; background: #fff;
    }
    #${ROOT_ID} .bagre-assistant-form input {
      flex: 1; min-width: 0; padding: 10px 14px; border: 1px solid #cbd5e1;
      border-radius: 22px; font: 14px Arial, sans-serif; outline: none;
    }
    #${ROOT_ID} .bagre-assistant-form input:focus { border-color: #25D366; box-shadow: 0 0 0 2px rgba(37,211,102,.18); }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn {
      width: 42px; height: 42px; min-width: 42px; padding: 0; border-radius: 50%; border: 0;
      background: #25D366; color: #fff; display: inline-flex; align-items: center; justify-content: center;
      cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none;
      transition: background .15s ease, transform .1s ease;
    }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn:active { transform: scale(.95); }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn .wa-icon {
      width: 22px; height: 22px; display: none; fill: #fff; pointer-events: none;
    }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-empty .wa-icon-mic { display: block; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn:not(.is-empty) .wa-icon-send { display: block; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-listening {
      background: #ef4444; animation: bagreMicPulse 1s infinite;
    }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-listening .wa-icon-mic { display: block; }
    #${ROOT_ID} .bagre-assistant-form .bagre-assistant-mainbtn.is-listening .wa-icon-send { display: none; }
    #${ROOT_ID} .bagre-assistant-form button:disabled,
    #${ROOT_ID} .bagre-assistant-chips button:disabled { opacity: .55; cursor: wait; }
    #${ROOT_ID} .bagre-assistant-voice {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 8px; font-weight: 700; font-size: 12px; cursor: pointer; white-space: nowrap;
    }
    #${ROOT_ID} .bagre-assistant-voice.is-on { background: #facc15; color: #0f3d23; }
    #${ROOT_ID} .bagre-assistant-voice-pick {
      border: 0; background: rgba(255,255,255,.15); color: #fff; border-radius: 8px;
      height: 28px; padding: 0 7px; font-weight: 700; font-size: 13px; cursor: pointer; white-space: nowrap;
    }
    @keyframes bagreMicPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,.45); } 50% { box-shadow: 0 0 0 6px rgba(239,68,68,0); } }
    #${ROOT_ID} .bagre-assistant-speak {
      float: right; margin-left: 8px; border: 0; background: transparent; color: #0f3d23;
      cursor: pointer; font-size: 13px; line-height: 1; padding: 2px; opacity: .75;
    }
    #${ROOT_ID} .bagre-assistant-speak:hover { opacity: 1; }
    @media (max-width: 480px) {
      #${ROOT_ID} .bagre-assistant-fab { right: 8px; bottom: 8px; height: 40px; padding: 0 11px 0 6px; font-size: 12px; }
      #${ROOT_ID} .bagre-assistant-fab .bagre-assistant-avatar { width: 25px; height: 25px; }
      #${ROOT_ID} .bagre-assistant-panel { right: 8px; bottom: 54px; width: calc(100vw - 16px); max-height: min(72vh, 560px); }
      .role-main { padding-bottom: 56px !important; }
    }
  `;
  document.head.appendChild(style);
}

function getActiveContext() {
  const ctx = typeof window !== 'undefined' ? window.__bagreAssistantContext : null;
  if (!ctx || typeof ctx !== 'object') return null;
  try {
    if (typeof ctx.isActive === 'function' && !ctx.isActive()) return null;
  } catch (error) {
    return null;
  }
  return ctx;
}

function profileDisplayName(profile) {
  if (!profile) return '—';
  if (profile.full_name) return String(profile.full_name).trim();
  return [profile.nom, profile.prenom].filter(Boolean).join(' ').trim() || '—';
}

function profileSchoolLabel(profile) {
  if (!profile) return '';
  return profile.ecole_nom || profile.structure || profile.school_name || '';
}

function matchMembersByName(profiles, query) {
  const tokens = normalizeNameTokens(query);
  if (!tokens.length) return [];
  const results = [];
  (profiles || []).forEach(profile => {
    const nameNorm = normalizeText(profileDisplayName(profile));
    const nameTokens = nameNorm.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    const allMatch = tokens.every(token =>
      nameTokens.some(nt => nt === token || nt.startsWith(token) || (token.length >= 3 && nt.includes(token)))
    );
    if (!allMatch) return;
    const exact = nameTokens.slice().sort().join(' ') === tokens.slice().sort().join(' ');
    results.push({ profile, exact });
  });
  const exact = results.filter(item => item.exact);
  if (exact.length === 1) return [exact[0].profile];
  return results.map(item => item.profile);
}

function isEshRow(row) {
  const truthy = value => {
    if (value === true || value === 1) return true;
    if (typeof value === 'string') return ['true', '1', 'oui', 'yes', 'o'].includes(value.trim().toLowerCase());
    return false;
  };
  const textFlag = names => names.some(name => {
    const value = row[name];
    if (value === undefined || value === null) return false;
    const text = String(value).trim().toUpperCase();
    return !!text && !['NON', 'NO', 'FALSE', '0', 'AUCUN', 'AUCUNE', 'NEANT', 'NÉANT'].includes(text);
  });
  if (['esh', 'handicape', 'handicapé', 'is_handicapped', 'is_handicap'].some(key => truthy(row[key]))) return true;
  return textFlag(['type_handicap', 'handicap_type', 'handicap']);
}

function isEdfRow(row) {
  const truthy = value => {
    if (value === true || value === 1) return true;
    if (typeof value === 'string') return ['true', '1', 'oui', 'yes', 'o'].includes(value.trim().toLowerCase());
    return false;
  };
  const textFlag = names => names.some(name => {
    const value = row[name];
    if (value === undefined || value === null) return false;
    const text = String(value).trim().toUpperCase();
    return !!text && !['NON', 'NO', 'FALSE', '0', 'AUCUN', 'AUCUNE', 'NEANT', 'NÉANT'].includes(text);
  });
  if (['edf', 'is_edf', 'deplace', 'deplace_interne', 'statut_deplace', 'edi'].some(key => truthy(row[key]))) return true;
  return textFlag(['edf', 'statut_deplace', 'deplacement', 'statut_deplacement']);
}

export function mountAssistantChat({ appRoot, showToast, state, supabase } = {}) {
  if (!appRoot || typeof document === 'undefined') return;
  const previous = document.getElementById(ROOT_ID);
  if (previous) previous.remove();
  injectStyles();

  function getRoleKey() {
    const profileRole = String((state && state.profile && state.profile.role) || '').toLowerCase();
    const viewName = String((state && state.view) || '').toLowerCase();
    const authRole = String((state && (state.authenticatedAppRole || state.authenticatedRole)) || '').toLowerCase();
    if (state && state.view === 'titulaire' && profileRole === 'directeur') return 'titulaire';
    if (viewName === 'admin-principal' || profileRole === 'super_admin' || authRole === 'super_admin') return 'super_admin';
    if (profileRole) return profileRole;
    return authRole;
  }

  function getRoleLabel() {
    const key = getRoleKey();
    return ROLE_LABELS[key] || 'Utilisateur';
  }

  function getCurrentUserName() {
    const profile = (state && (state.realProfile || state.profile)) || {};
    if (!state || state.view !== 'directeur') {
      return profileDisplayName((state && state.profile) || profile);
    }
    return profileDisplayName(profile);
  }

  const roleChips = ROLE_CHIPS[getRoleKey()] || QUICK_CHIPS;
  const ownerKey = `${(state && state.user && state.user.id) || 'anon'}:${getRoleKey()}`;

  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.innerHTML = `
    <button type="button" class="bagre-assistant-fab" aria-label="Ouvrir Discuter avec moi" aria-expanded="false">${teacherAvatarSvg()}<span>Discuter avec moi</span></button>
    <section class="bagre-assistant-panel" role="dialog" aria-label="Discuter avec moi" hidden>
      <div class="bagre-assistant-head">
        <span class="bagre-assistant-title">${teacherAvatarSvg()}<span>Discuter avec moi</span></span>
        <div class="bagre-assistant-head-actions">
          <button type="button" class="bagre-assistant-voice" aria-pressed="false" title="Lire les réponses à voix haute">🔇 Voix</button>
          <button type="button" class="bagre-assistant-voice-pick" aria-label="Changer la voix française" title="Changer la voix française">🗣️</button>
          <button type="button" class="bagre-assistant-clear" aria-label="Effacer la conversation">🗑️ Effacer</button>
          <button type="button" class="bagre-assistant-close" aria-label="Fermer">✕</button>
        </div>
      </div>
      <div class="bagre-assistant-messages" aria-live="polite"></div>
      <div class="bagre-assistant-chips" role="group" aria-label="Questions rapides">
        ${roleChips.map(chip => `<button type="button" data-chip="${escapeHtml(chip)}">${escapeHtml(chip)}</button>`).join('')}
      </div>
      <form class="bagre-assistant-form">
        <input type="text" placeholder="Écrivez votre question…" aria-label="Votre question" autocomplete="off">
        <button type="button" class="bagre-assistant-mainbtn is-empty" aria-label="Maintenir pour parler" aria-pressed="false" title="Maintenir pour parler">
          <svg class="wa-icon wa-icon-mic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>
          <svg class="wa-icon wa-icon-send" viewBox="0 0 24 24" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
      </form>
    </section>
  `;
  appRoot.appendChild(root);

  const fab = root.querySelector('.bagre-assistant-fab');
  const panel = root.querySelector('.bagre-assistant-panel');
  const messagesEl = root.querySelector('.bagre-assistant-messages');
  const form = root.querySelector('.bagre-assistant-form');
  const input = form.querySelector('input');
  const micBtn = root.querySelector('.bagre-assistant-mainbtn');
  const sendBtn = micBtn;
  const closeBtn = root.querySelector('.bagre-assistant-close');
  const clearBtn = root.querySelector('.bagre-assistant-clear');
  const voiceBtn = root.querySelector('.bagre-assistant-voice');
  const voicePickBtn = root.querySelector('.bagre-assistant-voice-pick');

  let messages = [];
  let llmHistory = [];
  let actionRegistry = new Map();
  let msgSeq = 0;
  let actSeq = 0;
  let busy = false;
  let voiceOutputEnabled = false;
  try { voiceOutputEnabled = localStorage.getItem('educ_ceb_assistant_voice') === '1'; } catch (error) { /* ignore */ }
  let recognition = null;
  let listening = false;
  let finalTranscript = '';
  let gradeDictation = null;
  let dictationAutoListen = false;
  let silenceTimer = null;
  let handsFree = false;
  let handsFreeAbort = false;
  let resumeTimer = null;
  let speechToken = 0;
  let holdActive = false;
  let suppressMicClick = false;
  let selectedVoiceURI = '';
  try { selectedVoiceURI = localStorage.getItem('educ_ceb_assistant_voice_uri') || ''; } catch (error) { /* ignore */ }
  const SpeechCtor = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
    : null;

  if (persistedConversation.owner === ownerKey) {
    messages = (persistedConversation.messages || []).map(item => ({
      id: ++msgSeq,
      role: item.role === 'user' ? 'user' : 'assistant',
      text: item.text || '',
      actions: []
    }));
    llmHistory = (persistedConversation.llm || []).slice(-10);
  }

  function persistConversation() {
    persistedConversation = {
      owner: ownerKey,
      messages: messages.slice(-40).map(item => ({ role: item.role, text: item.text })),
      llm: llmHistory.slice(-10)
    };
  }

  function renderMessages() {
    messagesEl.innerHTML = messages.map(message => {
      const actions = (message.actions || []).length
        ? `<div class="bagre-assistant-actions">${message.actions.map(action => `<button type="button" data-chat-action-id="${escapeHtml(action.id)}" class="${escapeHtml(action.style || '')}">${escapeHtml(action.label)}</button>`).join('')}</div>`
        : '';
      const body = escapeHtml(message.text).replace(/\n/g, '<br>');
      const speakBtn = message.role === 'assistant'
        ? `<button type="button" class="bagre-assistant-speak" data-speak-id="${message.id}" aria-label="Écouter ce message" title="Écouter ce message">🔊</button>`
        : '';
      return `<div class="bagre-assistant-msg ${message.role === 'user' ? 'is-user' : 'is-bot'}">${speakBtn}${body}${actions}</div>`;
    }).join('');
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addMessage(role, text, actions = [], options = {}) {
    const entry = { id: ++msgSeq, role, text: String(text == null ? '' : text), actions };
    messages.push(entry);
    persistConversation();
    renderMessages();
    if (role === 'assistant' && voiceOutputEnabled && !options.silent) speakText(entry.text);
  }

  function addWelcome() {
    addMessage('assistant', WELCOME_TEXT, [], { silent: true });
  }

  function makeAction(label, style, handler) {
    const id = `ast-action-${++actSeq}`;
    actionRegistry.set(id, handler);
    return { id, label, style };
  }

  function setBusy(value) {
    busy = !!value;
    if (input) input.disabled = busy;
    if (sendBtn) sendBtn.disabled = busy;
    if (micBtn) micBtn.disabled = busy;
    root.querySelectorAll('.bagre-assistant-chips button').forEach(button => { button.disabled = busy; });
  }

  function openPanel() {
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    renderMessages();
    window.setTimeout(() => { try { input.focus(); } catch (error) { /* ignore */ } }, 30);
  }

  function closePanel() {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
  }

  function clearConversation() {
    stopSpeakingAnimation();
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    stopSilenceTimer();
    gradeDictation = null;
    dictationAutoListen = false;
    handsFree = false;
    if (resumeTimer) { window.clearTimeout(resumeTimer); resumeTimer = null; }
    updateMicButton();
    if (listening && recognition) { try { recognition.abort(); } catch (error) { /* ignore */ } }
    messages = [];
    actionRegistry = new Map();
    llmHistory = [];
    persistedConversation = { owner: ownerKey, messages: [], llm: [] };
    addWelcome();
    try { input.focus(); } catch (error) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Navigation et sélection dans la vue active                          */
  /* ------------------------------------------------------------------ */
  // Les libellés parlés ne correspondent pas toujours au `data-view` exact.
  // On essaie d'abord l'API du Titulaire (qui met à jour `activeView`), puis
  // la navigation réelle du rôle, avec un jeu d'alias déterministe.
  const ROLE_VIEW_ALIASES = {
    synthese: ['synthese', 'fiche-synthese', 'fiches', 'bilan-synthese', 'bilan-et-synthese'],
    'fiche-synthese': ['synthese', 'fiche-synthese', 'fiches', 'bilan-synthese'],
    fiches: ['synthese', 'fiche-synthese'],
    'bilan-synthese': ['synthese', 'fiche-synthese', 'fiches'],
    notes: ['notes', 'cahier', 'cahier-classe', 'cahier-classé', 'cahier-de-notes', 'saisie-par-eleve', 'notes-eleve'],
    cahier: ['notes', 'cahier-classe', 'cahier-classé', 'cahier-de-notes'],
    'cahier-classe': ['notes', 'cahier', 'cahier-classé'],
    'cahier-classé': ['notes', 'cahier', 'cahier-classe'],
    'saisie-par-eleve': ['notes', 'notes-eleve'],
    registre: ['registre', 'registres'],
    'registre-appel': ['registre', 'registres'],
    bulletins: ['bulletins', 'bulletins-annuels'],
    'bulletin-annuel': ['bulletins-annuels', 'bulletins'],
    'class-synthese': ['class-synthese', 'synthese', 'synoptique'],
    'school-synthese': ['school-synthese', 'synoptique', 'ecole'],
    synoptique: ['school-synthese', 'class-synthese', 'synoptique', 'ceb-synthese'],
    'ceb-synthese': ['ceb-synthese', 'synoptique'],
    'examens-blancs': ['examens-blancs', 'examblanc', 'examens'],
    examblanc: ['examblanc', 'examens-blancs'],
    'bilan-examens-blancs': ['bilan-examens-blancs', 'examens-blancs'],
    examens: ['examens-blancs', 'examblanc'],
    mutuelle: ['mutuelle', 'mutuelle-ceb'],
    cartes: ['cartes', 'cartes-cm2', 'carte-scolaire'],
    'cartes-cm2': ['cartes', 'cartes-cm2', 'carte-scolaire'],
    proposition: ['proposition', 'fin-annee'],
    'fin-annee': ['fin-annee', 'proposition']
  };

  function viewCandidates(view) {
    const raw = String(view || '').trim();
    const key = normalizeKey(raw);
    const list = [];
    const push = value => { if (value && !list.includes(value)) list.push(value); };
    push(raw);
    (ROLE_VIEW_ALIASES[key] || []).forEach(push);
    Object.entries(ROLE_VIEW_ALIASES).forEach(([alias, targets]) => {
      if (targets.some(target => normalizeKey(target) === key || normalizeKey(target) === normalizeKey(raw))) push(alias);
    });
    return list;
  }

  async function openRoleView(view) {
    const candidates = viewCandidates(view);
    const ctx = getActiveContext();
    if (ctx && typeof ctx.openView === 'function') {
      for (const candidate of candidates) {
        try {
          if (await ctx.openView(candidate)) return true;
        } catch (error) { /* vue non disponible dans ce rôle */ }
      }
    }
    const navNodes = Array.from(document.querySelectorAll('.role-nav [data-view]'));
    const allNodes = navNodes.length ? navNodes : Array.from(document.querySelectorAll('[data-view]'));
    for (const candidate of candidates) {
      const node = allNodes.find(item => String(item.dataset.view || '') === candidate
        || normalizeKey(item.dataset.view) === normalizeKey(candidate));
      if (!node || node.disabled) continue;
      node.click();
      await wait(500);
      return true;
    }
    const wanted = candidates.map(normalizeKey).filter(Boolean);
    const fallback = allNodes.find(item => {
      const key = normalizeKey(item.dataset.view);
      const label = normalizeKey(item.textContent);
      return wanted.some(value => key.includes(value) || value.includes(key) || label.includes(value));
    });
    if (!fallback || fallback.disabled) return false;
    fallback.click();
    await wait(500);
    return true;
  }

  async function openNotesAndActivate(action, label, selector) {
    const opened = await openRoleView('notes');
    if (!opened) {
      addMessage('assistant', `La vue « ${label} » n’est pas disponible dans cet espace.`);
      return true;
    }
    const button = await waitFor(() => document.querySelector(selector), 4000);
    if (button && !button.disabled) {
      button.click();
      await wait(400);
      addMessage('assistant', `✅ J’ai ouvert « ${label} » dans le cahier de notes.`);
    } else {
      addMessage('assistant', `✅ J’ai ouvert le cahier de notes ; « ${label} » n’est pas disponible ici.`);
    }
    return true;
  }

  async function focusBulletinStudent(name) {
    const wanted = normalizeText(name);
    if (!wanted) return;
    await wait(500);
    const candidates = Array.from(document.querySelectorAll('.bulletin-sheet, [data-student-row], tr'));
    const target = candidates.find(node => normalizeText(node.textContent).includes(wanted));
    if (!target) return;
    try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (error) { /* ignore */ }
    const previous = target.style.outline;
    target.style.outline = '3px solid #25D366';
    window.setTimeout(() => { target.style.outline = previous; }, 4000);
  }

  function selectByText(select, query) {
    if (!select || !query) return false;
    const qNorm = normalizeText(query);
    const stop = new Set(['de', 'du', 'la', 'le', 'les', 'ecole', 'synoptique', 'classe', 'presente', 'moi', 'pour', 'dans']);
    const tokens = qNorm.split(/\s+/).filter(token => token && !stop.has(token));
    const options = Array.from(select.options || []);
    let best = null;
    let bestScore = 0;
    options.forEach(option => {
      const label = normalizeText(option.textContent);
      if (!label) return;
      if (label === qNorm) {
        best = option;
        bestScore = 999;
        return;
      }
      const matched = tokens.filter(token => label.includes(token)).length;
      if (matched > bestScore) {
        best = option;
        bestScore = matched;
      }
    });
    if (!best || !tokens.length) return false;
    if (bestScore < Math.ceil(tokens.length * 0.6)) return false;
    if (select.value === best.value) return true;
    select.value = best.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function selectOptionMatchingQuestion(select, q) {
    if (!select) return false;
    const options = Array.from(select.options || []);
    let best = null;
    let bestScore = 0;
    options.forEach(option => {
      const label = normalizeText(option.textContent);
      if (!label) return;
      const optionTokens = label.split(/\s+/).filter(token => token.length > 1);
      if (!optionTokens.length) return;
      const matched = optionTokens.filter(token => q.includes(token)).length;
      if (matched === optionTokens.length && matched > bestScore) {
        best = option;
        bestScore = matched;
      }
    });
    if (!best) return false;
    if (select.value === best.value) return true;
    select.value = best.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Diagnostic et actions Titulaire                                     */
  /* ------------------------------------------------------------------ */
  async function completionReport(ctx) {
    if (!ctx) {
      addMessage('assistant', 'Ouvrez d’abord l’espace Titulaire (votre classe), puis redemandez « Vérifier ce qui manque ».');
      return;
    }
    let snap = null;
    try {
      snap = await ctx.getSnapshot();
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    const abandons = snap.students.filter(student => isAbandonStatus(student.status));
    const lines = [];
    lines.push(`📋 Diagnostic — ${snap.className} — Trimestre ${snap.term}`);
    lines.push(`👥 Élèves : ${active.length} actif(s), ${abandons.length} en Abandon${abandons.length ? ` (${abandons.map(s => `${s.name} N° ${s.number}`).join(', ')})` : ''}.`);
    if (!snap.subjects.length) {
      lines.push('⚠️ Aucune matière enregistrée pour cette classe.');
    }
    snap.subjects.forEach(subject => {
      const missing = active.filter(student => !hasNoteValue(snap.notes, student.id, subject.id));
      if (!missing.length) {
        lines.push(`✅ ${subject.name} : complet (${active.length}/${active.length})`);
      } else {
        lines.push(`⚠️ ${subject.name} : ${missing.length} note(s) manquante(s) — N° ${missing.map(student => student.number).join(', ')}`);
      }
    });
    const pai = snap.pai;
    if (!pai) {
      lines.push('⚠️ PAI : fiche non renseignée (taux de départ et taux du trimestre manquants).');
    } else {
      const miss = [];
      if (!pai.discipline) miss.push('discipline');
      if (pai.tauxDepart == null || String(pai.tauxDepart).trim() === '') miss.push('taux de départ');
      let trimRate = pai.tauxTrimestre;
      if ((trimRate == null || String(trimRate).trim() === '') && pai.discipline) {
        const disc = normalizeText(pai.discipline);
        const discSubject = snap.subjects.find(sub => normalizeText(sub.name) === disc);
        if (discSubject && snap.notes.some(note => String(note.subjectId) === String(discSubject.id))) {
          trimRate = 'auto';
        }
      }
      if (trimRate == null || String(trimRate).trim() === '') miss.push('taux du trimestre');
      if (miss.length) {
        lines.push(`⚠️ PAI : ${miss.join(', ')} manquant(s) (Fiche Synthèse).`);
      } else {
        lines.push(`✅ PAI : taux renseignés (départ ${formatRate(pai.tauxDepart)} %, trimestre ${trimRate === 'auto' ? 'calculé' : formatRate(trimRate) + ' %'}).`);
      }
    }
    lines.push('Astuce : demandez « Comment dicter les notes ? » pour remplir plus vite.');
    addMessage('assistant', lines.join('\n'));
  }

  function showConfirmation(snap, student, intent) {
    const actionText = intent.kind === 'status'
      ? (intent.active ? 'remettre Actif' : 'mettre en Abandon')
      : intent.confirmLabel;
    const detail = intent.kind === 'decision'
      ? `La proposition de fin d’année sera enregistrée : ${intent.decision === 'Exclu' ? 'Exclu' : intent.decision}.`
      : (intent.active ? 'L’élève redeviendra actif dans la classe.' : 'L’élève sera marqué Abandon (A).');
    const confirmAction = makeAction('✅ Confirmer', 'is-confirm', async () => {
      await executeConfirmedAction(student, intent);
    });
    const cancelAction = makeAction('❌ Annuler', 'is-cancel', () => {
      addMessage('assistant', 'Action annulée. Rien n’a été modifié.');
    });
    addMessage(
      'assistant',
      `Confirmer : ${actionText} — ${student.name} (N° ${student.number}) ?\nClasse : ${snap.className}. ${detail}`,
      [confirmAction, cancelAction]
    );
  }

  async function executeConfirmedAction(student, intent) {
    const ctx = getActiveContext();
    if (!ctx) {
      addMessage('assistant', '❌ Action impossible : ouvrez votre espace Titulaire puis recommencez.');
      return;
    }
    setBusy(true);
    try {
      if (intent.kind === 'status') {
        await ctx.setStudentStatus(student.id, intent.active);
        addMessage('assistant', `✅ ${student.name} est maintenant ${intent.active ? 'Actif' : 'en Abandon'}. La liste de votre classe est mise à jour.`);
      } else {
        await ctx.setStudentDecision(student.id, intent.decision);
        const shown = intent.decision === 'Exclu' ? 'Exclu' : intent.decision;
        addMessage('assistant', `✅ Proposition enregistrée pour ${student.name} : ${shown}. La liste de fin d’année est mise à jour.`);
      }
      if (typeof showToast === 'function') showToast('✅ Action enregistrée par l’assistant.');
    } catch (error) {
      addMessage('assistant', `❌ Action impossible : ${error?.message || error}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleStudentIntent(intent, ctx) {
    if (!ctx) {
      addMessage('assistant', 'Cette action concerne votre classe. Ouvrez l’espace Titulaire (votre classe), puis redemandez-moi.');
      return;
    }
    let snap = null;
    try {
      snap = await ctx.getSnapshot();
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    if (!snap.students.length) {
      addMessage('assistant', 'Aucun élève dans votre classe pour le moment.');
      return;
    }
    let pool = snap.students;
    if (intent.kind === 'status') {
      pool = intent.active
        ? snap.students.filter(student => isAbandonStatus(student.status))
        : snap.students.filter(student => !isAbandonStatus(student.status));
      if (intent.active && !pool.length) {
        addMessage('assistant', 'Aucun élève n’est en Abandon dans votre classe.');
        return;
      }
      if (!intent.active && !pool.length) {
        addMessage('assistant', 'Tous les élèves sont déjà en Abandon dans votre classe.');
        return;
      }
    } else {
      const actives = snap.students.filter(student => !isAbandonStatus(student.status));
      pool = actives.length ? actives : snap.students;
    }
    if (!pool.length) {
      addMessage('assistant', 'Aucun élève concerné dans votre classe.');
      return;
    }
    if (!intent.name) {
      const choices = pool.map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
        showConfirmation(snap, student, intent);
      }));
      addMessage('assistant', `Quel élève de ${snap.className} voulez-vous ${intent.label} ? Choisissez :`, choices);
      return;
    }
    const resolved = resolveStudentQuery(pool, intent.name);
    if (resolved.error === 'position') {
      addMessage('assistant', resolved.last
        ? `Aucun élève dans la liste de ${snap.className}.`
        : `La position ${resolved.position} n’existe pas : ${snap.className} compte ${resolved.size} élève(s) dans la liste.`);
      return;
    }
    if (resolved.student) {
      showConfirmation(snap, resolved.student, intent);
      return;
    }
    const matches = resolved.matches || [];
    if (!matches.length) {
      addMessage('assistant', `Aucun élève de votre classe ne correspond à « ${intent.name} ». Vérifiez le nom, la position (ex. « le 2e ») ou demandez « Vérifier ce qui manque ».`);
      return;
    }
    const choices = matches.map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
      showConfirmation(snap, student, intent);
    }));
    addMessage('assistant', `Plusieurs élèves de votre classe correspondent à « ${intent.name} ». Choisissez :`, choices);
  }

  async function showGenericConfirmation(text, handler) {
    const confirmAction = makeAction('✅ Confirmer', 'is-confirm', async () => {
      setBusy(true);
      try {
        await handler();
        if (typeof showToast === 'function') showToast('✅ Action enregistrée par l’assistant.');
      } catch (error) {
        addMessage('assistant', `❌ Action impossible : ${error?.message || error}`);
      } finally {
        setBusy(false);
      }
    });
    const cancelAction = makeAction('❌ Annuler', 'is-cancel', () => {
      addMessage('assistant', 'Action annulée. Rien n’a été modifié.');
    });
    addMessage('assistant', text, [confirmAction, cancelAction]);
  }

  /* ------------------------------------------------------------------ */
  /* Questions Titulaire                                                 */
  /* ------------------------------------------------------------------ */
  async function answerSubjectRate(question) {
    const ctx = getActiveContext();
    if (!ctx) {
      addMessage('assistant', 'Ouvrez l’espace Titulaire (votre classe), puis redemandez le taux de réussite.');
      return;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    const qNorm = normalizeText(question);
    const subjects = snap.subjects || [];
    let subject = subjects.find(item => qNorm.includes(normalizeText(item.name)));
    if (!subject) {
      const match = qNorm.match(/reussite\s+(?:en|de|pour)\s+(.+)$/);
      if (match) {
        const wanted = normalizeText(match[1]);
        subject = subjects.find(item => {
          const name = normalizeText(item.name);
          return name.includes(wanted) || wanted.includes(name);
        });
      }
    }
    if (!subject) {
      addMessage('assistant', `Je ne trouve pas cette matière dans ${snap.className}. Matières disponibles : ${subjects.map(item => item.name).join(', ') || 'aucune'}.`);
      return;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    const max = Number(subject.max) || 10;
    const stats = { M: { ok: 0, total: 0 }, F: { ok: 0, total: 0 }, all: { ok: 0, total: 0 } };
    active.forEach(student => {
      const note = (snap.notes || []).find(row =>
        String(row.studentId) === String(student.id)
        && String(row.subjectId) === String(subject.id)
        && row.value !== null && row.value !== undefined && String(row.value).trim() !== ''
        && Number.isFinite(Number(row.value))
      );
      if (!note) return;
      const value = Number(note.value);
      const ok = value >= max / 2;
      const gender = String(student.gender || '').toUpperCase();
      stats.all.total += 1;
      if (ok) stats.all.ok += 1;
      if (gender === 'M' || gender === 'F') {
        stats[gender].total += 1;
        if (ok) stats[gender].ok += 1;
      }
    });
    if (!stats.all.total) {
      addMessage('assistant', `Aucune note saisie en ${subject.name} pour le trimestre ${snap.term} (${snap.className}).`);
      return;
    }
    addMessage(
      'assistant',
      `📊 Taux de réussite en ${subject.name} — ${snap.className} — Trimestre ${snap.term}\n`
      + `• Total : ${formatPercent(stats.all.ok, stats.all.total)}\n`
      + `• Garçons : ${formatPercent(stats.M.ok, stats.M.total)}\n`
      + `• Filles : ${formatPercent(stats.F.ok, stats.F.total)}\n`
      + `Seuil de réussite : ${max / 2}/${max}.`
    );
  }

  function detectAttendancePeriod(q) {
    const isMS = /matin\s+et\s+(?:le\s+)?soir|toute\s+la\s+journee|journee\s+entiere|matin\s+comme\s+le\s+soir/.test(q);
    if (isMS) {
      const cleaned = q
        .replace(/\bmatin\s+et\s+(?:le\s+)?soir\b/g, ' ')
        .replace(/\btoute\s+la\s+journee\b|\bjournee\s+entiere\b|\bmatin\s+comme\s+le\s+soir\b/g, ' ')
        .replace(/\s+/g, ' ').trim();
      return { period: 'MS', cleaned };
    }
    if (/\bapres[\s-]*midi\b|\bsoir\b/.test(q)) {
      const cleaned = q
        .replace(/\b(?:ce|cet|aujourd hui)?\s*apres[\s-]*midi\b/g, ' ')
        .replace(/\b(?:ce|cet|aujourd hui|l|le|la)\s+soir\b/g, ' ')
        .replace(/\bsoir\b/g, ' ')
        .replace(/\s+/g, ' ').trim();
      return { period: 'S', cleaned };
    }
    if (/\bmatin\b/.test(q)) {
      const cleaned = q
        .replace(/\b(?:ce|cet|aujourd hui|l|le|la)\s+matin\b/g, ' ')
        .replace(/\bmatin\b/g, ' ')
        .replace(/\s+/g, ' ').trim();
      return { period: 'M', cleaned };
    }
    return { period: 'MS', cleaned: q };
  }

  async function showAttendanceConfirmation(ctx, intent) {
    if (!ctx) {
      addMessage('assistant', 'Cette action concerne votre classe. Ouvrez l’espace Titulaire (votre classe), puis redemandez-moi.');
      return;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    if (!active.length) {
      addMessage('assistant', 'Aucun élève actif dans votre classe.');
      return;
    }
    const date = todayISO();
    const period = intent.period === 'M' || intent.period === 'S' ? intent.period : 'MS';
    const periodLabel = period === 'M' ? 'Matin' : period === 'S' ? 'Soir' : 'Matin et Soir';
    if (intent.all) {
      await showGenericConfirmation(
        `Confirmer : marquer tous les élèves présents (toute la journée, ${todayFR()}) — ${snap.className} (${active.length} élève(s)) ?`,
        async () => {
          const result = await ctx.markAttendance({ all: true, date });
          addMessage('assistant', `✅ Appel du ${todayFR()} enregistré : tous les élèves de ${snap.className} sont présents (${result.total} élève(s)).`);
        }
      );
      return;
    }
    if (!intent.name) {
      const choices = active.slice(0, 40).map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
        showAttendanceConfirmation(ctx, { ...intent, period, name: student.name });
      }));
      addMessage('assistant', `Quel élève de ${snap.className} voulez-vous marquer ${intent.absent ? 'absent' : 'présent'} (${periodLabel}) aujourd’hui ? Choisissez :`, choices);
      return;
    }
    const resolved = resolveStudentQuery(active, intent.name);
    if (resolved.error === 'position') {
      addMessage('assistant', resolved.last
        ? `Aucun élève dans la liste de ${snap.className}.`
        : `La position ${resolved.position} n’existe pas : ${snap.className} compte ${resolved.size} élève(s) actif(s) dans la liste.`);
      return;
    }
    if (!resolved.student) {
      const matches = resolved.matches || [];
      if (matches.length > 1) {
        const choices = matches.map(student => makeAction(`${student.number}. ${student.name}`, '', () => {
          showAttendanceConfirmation(ctx, { ...intent, period, name: student.name });
        }));
        addMessage('assistant', `Plusieurs élèves correspondent à « ${intent.name} ». Choisissez :`, choices);
        return;
      }
      addMessage('assistant', `Aucun élève actif de votre classe ne correspond à « ${intent.name} ». Vérifiez le nom ou la position (ex. « le 2e »).`);
      return;
    }
    const student = resolved.student;
    const positionLabel = student.number || (active.indexOf(student) + 1);
    await showGenericConfirmation(
      `Confirmer : marquer ${student.name} (N° ${positionLabel}) ${intent.absent ? 'absent(e)' : 'présent(e)'} — ${periodLabel} — aujourd’hui (${todayFR()}) — ${snap.className} ?`,
      async () => {
        const result = await ctx.markAttendance({ studentId: student.id, absent: intent.absent, date, period });
        addMessage('assistant', `✅ ${student.name} (N° ${positionLabel}) est maintenant marqué(e) ${result.absent ? 'absent(e)' : 'présent(e)'} — ${result.periodLabel || periodLabel} — pour l’appel du ${todayFR()} (${snap.className}).`);
      }
    );
  }

  function wantsAttendanceStatus(q) {
    if (/(?:marque|marquer|met|mettre|signale|signaler|declare|declarer)\s+.+\b(?:absent|present)/.test(q)) return false;
    return /(?:verifie[rz]?|verifier|controle[rz]?|controler|etat)\s+(?:mon\s+|le\s+|du\s+)?registre/.test(q)
      || /registre.*(?:fait|ok|verifie|aujourd hui|statut|appel)/.test(q)
      || /est ce que (?:l\s+)?appel.*(?:fait|ok|enregistre|commence|ouvert)/.test(q)
      || /appel.*(?:aujourd hui|du jour).*(?:fait|ok|enregistre|commence)/.test(q)
      || /(?:qui|quels?|quelles?)\s+(?:sont\s+|est\s+)?(?:les\s+)?absents?/.test(q)
      || /absents?\s+(?:aujourd hui|du jour)/.test(q)
      || /liste\s+des\s+absents?/.test(q);
  }

  async function handleAttendanceStatusQuery(q, ctx) {
    if (!ctx || !wantsAttendanceStatus(q)) return false;
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    const date = todayISO();
    const wd = new Date(date + 'T00:00:00').getDay();
    if (wd === 0 || wd === 6) {
      addMessage('assistant', `Le ${todayFR()} est un week-end : il n’y a pas d’appel aujourd’hui (${snap.className}).`);
      return true;
    }
    try {
      const { data, error } = await supabase
        .from('presences')
        .select('eleve_id,demi_journee,statut')
        .eq('classe_id', snap.classId)
        .eq('date_jour', date);
      if (error) throw error;
      const rows = (data || []).filter(row => String(row.statut || 'A').toUpperCase() === 'A');
      const demis = wd === 3 ? [['M', 'Matin']] : [['M', 'Matin'], ['S', 'Soir']];
      if (!rows.length) {
        addMessage('assistant', `📅 Appel du ${todayFR()} — ${snap.className}\nAucune absence enregistrée : l’appel n’est pas encore fait (tous les élèves sont considérés présents).`);
        return true;
      }
      const byId = new Map((snap.students || []).map(student => [String(student.id), student]));
      const lines = [`📅 Appel du ${todayFR()} — ${snap.className}`];
      demis.forEach(([key, label]) => {
        const names = rows
          .filter(row => row.demi_journee === key)
          .map(row => {
            const student = byId.get(String(row.eleve_id));
            return student ? `${student.name} (N° ${student.number})` : null;
          })
          .filter(Boolean);
        lines.push(names.length
          ? `• ${label} : ${names.length} absent(s) — ${names.join(', ')}`
          : `• ${label} : aucun absent (tous présents) ✅`);
      });
      lines.push('✅ L’appel du jour est enregistré.');
      addMessage('assistant', lines.join('\n'));
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire le registre : ${error?.message || error}`);
    }
    return true;
  }

  function maybeAutoListenDictation() {
    if (!gradeDictation || !SpeechCtor || !dictationAutoListen || listening || busy || panel.hidden) return;
    window.setTimeout(() => {
      if (!gradeDictation || !SpeechCtor || !dictationAutoListen || listening || busy || panel.hidden) return;
      startListening();
    }, 700);
  }

  function promptDictationStudent() {
    if (!gradeDictation) return;
    const session = gradeDictation;
    if (session.index >= session.queue.length) {
      finishGradeDictation();
      return;
    }
    const student = session.queue[session.index];
    const done = session.entries.length;
    const actions = [
      makeAction('⏭ Passer', '', () => {
        if (!gradeDictation) return;
        gradeDictation.index += 1;
        if (gradeDictation.index >= gradeDictation.queue.length) finishGradeDictation();
        else promptDictationStudent();
      }),
      makeAction('↩ Corriger', '', () => { correctGradeDictation(); }),
      makeAction('⏹ Terminer & Valider', 'is-confirm', () => { finishGradeDictation(); })
    ];
    addMessage(
      'assistant',
      `🎤 Élève ${student.number} : ${student.name} — note en ${session.subject.name} (sur ${session.subject.max})${done ? ` — ${done} note(s) saisie(s)` : ''} :`,
      actions
    );
    maybeAutoListenDictation();
  }

  function correctGradeDictation() {
    if (!gradeDictation) return;
    const session = gradeDictation;
    if (!session.entries.length) {
      addMessage('assistant', 'Aucune note à corriger pour le moment.');
      promptDictationStudent();
      return;
    }
    const last = session.entries.pop();
    session.index = last.index;
    const student = session.queue[session.index];
    addMessage('assistant', `↩ Correction de ${student.name} (N° ${student.number}) : donnez la nouvelle note.`);
    promptDictationStudent();
  }

  function recordDictationNote(value) {
    const session = gradeDictation;
    if (!session) return;
    const student = session.queue[session.index];
    if (!student) { finishGradeDictation(); return; }
    const max = Number(session.subject.max) || 10;
    if (!Number.isFinite(value) || value < 0 || value > max) {
      addMessage('assistant', `⛔ La note doit être comprise entre 0 et ${max}. Redonnez la note de ${student.name}.`);
      return;
    }
    session.entries = session.entries.filter(entry => entry.index !== session.index);
    session.entries.push({
      index: session.index,
      eleveId: student.id,
      name: student.name,
      number: student.number,
      matiereId: session.subject.id,
      subjectName: session.subject.name,
      note: value,
      bareme: max
    });
    session.index += 1;
    if (session.index >= session.queue.length) finishGradeDictation();
    else promptDictationStudent();
  }

  function finishGradeDictation() {
    const session = gradeDictation;
    if (!session) return;
    gradeDictation = null;
    dictationAutoListen = false;
    stopSilenceTimer();
    if (listening && recognition) { try { recognition.abort(); } catch (error) { /* ignore */ } }
    const entries = session.entries.slice().sort((a, b) => a.index - b.index);
    if (!entries.length) {
      addMessage('assistant', '⏹ Dictée terminée : aucune note saisie. Rien n’a été enregistré.');
      return;
    }
    const lines = entries.map(entry => `• ${entry.name} (N° ${entry.number}) : ${formatRate(entry.note)}/${entry.bareme}`);
    const confirm = makeAction('✅ Valider et enregistrer', 'is-confirm', async () => {
      const ctx = getActiveContext();
      if (!ctx) {
        addMessage('assistant', '❌ Ouvrez votre espace Titulaire puis recommencez.');
        return;
      }
      setBusy(true);
      try {
        const result = await ctx.saveNotes(entries);
        addMessage('assistant', `✅ ${result.saved} note(s) enregistrée(s) en ${session.subject.name} — ${session.snap.className} (trimestre ${result.term}).`);
        if (typeof showToast === 'function') showToast('✅ Notes enregistrées par l’assistant.');
      } catch (error) {
        addMessage('assistant', `❌ Enregistrement impossible : ${error?.message || error}`);
      } finally {
        setBusy(false);
      }
    });
    const cancel = makeAction('❌ Annuler', 'is-cancel', () => {
      addMessage('assistant', 'Dictée annulée. Rien n’a été enregistré.');
    });
    addMessage(
      'assistant',
      `📝 Notes dictées en ${session.subject.name} — ${session.snap.className} (trimestre ${session.snap.term}) :\n${lines.join('\n')}`,
      [confirm, cancel]
    );
  }

  async function handleDictationReply(rawText) {
    const q = normalizeText(rawText);
    if (/^(?:passer|passe|suivant|suivante|skip)$/.test(q)) {
      gradeDictation.index += 1;
      if (gradeDictation.index >= gradeDictation.queue.length) finishGradeDictation();
      else promptDictationStudent();
      return;
    }
    if (/^(?:corriger|correction|retour|revenir|precedent|precedente|modifier|recommencer)$/.test(q)) {
      correctGradeDictation();
      return;
    }
    if (/^(?:terminer|termine|valider|valide|finir|fini|stop|arreter|arrete)$/.test(q)) {
      finishGradeDictation();
      return;
    }
    if (/^(?:annuler|quitter|sortir)$/.test(q)) {
      gradeDictation = null;
      dictationAutoListen = false;
      addMessage('assistant', 'Dictée annulée. Rien n’a été enregistré.');
      return;
    }
    const value = parseGradeNumber(rawText);
    if (value == null) {
      addMessage('assistant', 'Je n’ai pas compris. Donnez un nombre (ex. « 7 » ou « 7,5 »), ou dites « passer », « corriger », « terminer ».');
      promptDictationStudent();
      return;
    }
    recordDictationNote(value);
  }

  async function handleGradeDictationStart(q, raw, ctx) {
    if (!ctx) return false;
    const wantsStart = /(?:dicter|dicte|dictee)\s+(?:les\s+|des\s+)?notes/.test(q)
      || /(?:je\s+veux|je\s+voudrais|veux|voudrais|commence[rz]?|lancer|lance[rz]?|demarre[rz]?|demarrer)\s+(?:a\s+)?dicter/.test(q)
      || /saisie\s+vocale\s+(?:des\s+)?notes/.test(q);
    if (!wantsStart) return false;
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    if (!snap.subjects || !snap.subjects.length) {
      addMessage('assistant', `Aucune matière enregistrée dans ${snap.className}. Ajoutez d’abord une matière (ex. « Ajoute la matière Calcul sur 10 »).`);
      return true;
    }
    const qNorm = normalizeText(raw);
    let subject = null;
    const sortedSubjects = snap.subjects.slice().sort((a, b) => normalizeText(b.name).length - normalizeText(a.name).length);
    for (const item of sortedSubjects) {
      const name = normalizeText(item.name);
      if (name && qNorm.includes(name)) { subject = item; break; }
    }
    if (!subject) {
      addMessage('assistant', `Dans quelle matière voulez-vous dicter les notes ? Matières disponibles dans ${snap.className} : ${snap.subjects.map(item => `${item.name} (sur ${item.max})`).join(', ')}.\nExemple : « Je veux dicter les notes en ${snap.subjects[0].name} à partir de l’élève 1 ».`);
      return true;
    }
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    if (!active.length) {
      addMessage('assistant', 'Aucun élève actif dans votre classe.');
      return true;
    }
    let startIndex = 0;
    const startSource = qNorm.split(/\bdans l ordre\b/)[0];
    const startMatch = startSource.match(/(?:a partir de|commence[rz]? (?:a|par)|debuter (?:a|par)|depuis)\s+(.+)$/);
    if (startMatch) {
      const tail = startMatch[1].trim();
      const parsed = parseOrdinalQuery(tail);
      if (parsed.hasOrdinal) {
        const idx = parsed.last ? active.length - 1 : parsed.position - 1;
        if (idx >= 0 && idx < active.length) startIndex = idx;
      } else {
        const resolved = resolveStudentQuery(active, tail);
        if (resolved.student) startIndex = active.indexOf(resolved.student);
      }
    }
    gradeDictation = { subject, snap, queue: active.slice(startIndex), index: 0, entries: [] };
    dictationAutoListen = !!SpeechCtor && !panel.hidden;
    addMessage(
      'assistant',
      `🎤 Dictée des notes en ${subject.name} (sur ${subject.max}) — ${snap.className} — Trimestre ${snap.term}.\nDites la note de chaque élève. Commandes : « passer », « corriger », « terminer ».`
    );
    promptDictationStudent();
    return true;
  }

  async function handleBatchGradeIntent(q, raw, ctx) {
    if (!ctx) return false;
    const rawTrim = String(raw || '').trim();
    const colonIdx = rawTrim.indexOf(':');
    if (colonIdx < 0) return false;
    if (!/^\s*(?:note|notes|mets|mettre|saisis|saisir|enregistre|enregistrer|entre|entrer)\b/i.test(rawTrim)) return false;
    const head = rawTrim.slice(0, colonIdx).trim();
    const body = rawTrim.slice(colonIdx + 1).trim();
    if (!body || !/\d/.test(body)) return false;
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    if (!snap.subjects || !snap.subjects.length) {
      addMessage('assistant', `Aucune matière enregistrée dans ${snap.className}.`);
      return true;
    }
    const segments = body.split(/[,;\n]+/).map(seg => seg.replace(/[.;]+$/g, '').trim()).filter(Boolean);
    if (!segments.length) return false;
    const headClean = head
      .replace(/^(?:note|notes|mets|mettre|saisis|saisir|enregistre|enregistrer|entre|entrer)\s+/i, '')
      .replace(/^(?:la\s+)?note\s+(?:de\s+|en\s+|pour\s+)?/i, '')
      .trim();
    let subject = null;
    const subjectMatch = headClean.match(/^(?:en|de|pour)\s+(.+)$/i);
    if (subjectMatch) subject = findSubjectByQuery(snap.subjects, subjectMatch[1]);
    const studentHead = subject ? '' : headClean.replace(/^(?:de|du|pour|a)\s+(?:l\s+)?(?:eleve\s+)?/i, '').trim();
    const active = snap.students.filter(student => !isAbandonStatus(student.status));
    if (!active.length) {
      addMessage('assistant', 'Aucun élève actif dans votre classe.');
      return true;
    }
    const entries = [];
    const errors = [];
    const parseSegment = segment => {
      const m = segment.match(/^(.*?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(?:\/\s*\d+(?:[.,]\d+)?)?\s*$/);
      if (!m) return null;
      const label = m[1].trim();
      const value = Number(m[2].replace(',', '.'));
      if (!label || !Number.isFinite(value)) return null;
      return { label, value };
    };
    if (subject) {
      const max = Number(subject.max) || 10;
      segments.forEach(segment => {
        const parsed = parseSegment(segment);
        if (!parsed) { errors.push(`« ${segment} » : format non reconnu`); return; }
        const resolved = resolveStudentQuery(active, parsed.label);
        if (!resolved.student) {
          errors.push(resolved.matches && resolved.matches.length > 1
            ? `« ${parsed.label} » : plusieurs élèves`
            : `« ${parsed.label} » : élève introuvable`);
          return;
        }
        if (parsed.value < 0 || parsed.value > max) {
          errors.push(`${resolved.student.name} : note hors barème (0 à ${max})`);
          return;
        }
        entries.push({
          eleveId: resolved.student.id, name: resolved.student.name, number: resolved.student.number,
          matiereId: subject.id, subjectName: subject.name, note: parsed.value, bareme: max
        });
      });
    } else {
      const resolved = resolveStudentQuery(active, studentHead);
      if (!resolved.student) {
        addMessage('assistant', `Je ne trouve pas l’élève « ${studentHead || headClean} » dans ${snap.className}.`);
        return true;
      }
      const student = resolved.student;
      segments.forEach(segment => {
        const parsed = parseSegment(segment);
        if (!parsed) { errors.push(`« ${segment} » : format non reconnu`); return; }
        const found = findSubjectByQuery(snap.subjects, parsed.label);
        if (!found) { errors.push(`« ${parsed.label} » : matière introuvable`); return; }
        const max = Number(found.max) || 10;
        if (parsed.value < 0 || parsed.value > max) {
          errors.push(`${found.name} : note hors barème (0 à ${max})`);
          return;
        }
        entries.push({
          eleveId: student.id, name: student.name, number: student.number,
          matiereId: found.id, subjectName: found.name, note: parsed.value, bareme: max
        });
      });
    }
    if (!entries.length) {
      addMessage('assistant', `Aucune note valide trouvée.${errors.length ? `\n${errors.map(item => `⚠️ ${item}`).join('\n')}` : ''}\nExemple : « Note en ${snap.subjects[0].name} : ${active[0] ? `${active[0].name} 7` : 'Kaboré 7'} » ou « Note ${active[0] ? active[0].name : 'Kaboré'} : ${snap.subjects[0].name} 7 ».`);
      return true;
    }
    const lines = entries.map(entry => `• ${entry.name} (N° ${entry.number}) — ${entry.subjectName} : ${formatRate(entry.note)}/${entry.bareme}`);
    if (errors.length) lines.push(`⚠️ Lignes ignorées : ${errors.join(' · ')}`);
    await showGenericConfirmation(
      `Confirmer : enregistrer ${entries.length} note(s) — ${snap.className} — Trimestre ${snap.term} ?\n${lines.join('\n')}`,
      async () => {
        const result = await ctx.saveNotes(entries);
        addMessage('assistant', `✅ ${result.saved} note(s) enregistrée(s) — ${snap.className} (trimestre ${result.term}).`);
      }
    );
    return true;
  }

  async function handleSubjectIntent(q, raw, ctx) {
    if (!ctx) return false;
    const addMatch = q.match(/\b(?:ajoute[rz]?|ajouter|ajoute|cree[rz]?|creer|cree|insere[rz]?|inserer|insere)\s+(?:la\s+|une\s+|la\s+matiere\s+|matiere\s+)?matiere\s+(.+)$/)
      || q.match(/\b(?:ajoute[rz]?|ajouter|ajoute)\s+(?:la\s+)?matiere\s+(.+)$/);
    if (addMatch) {
      let rest = addMatch[1].trim();
      let maxArg = 10;
      const surMatch = rest.match(/\bsur\s+(\d+(?:[.,]\d+)?)/);
      if (surMatch) {
        maxArg = parseFloat(surMatch[1].replace(',', '.')) || 10;
        rest = rest.replace(/\bsur\s+\d+(?:[.,]\d+)?.*$/, '').trim();
      }
      const name = rest.replace(/\b(?:stp|svp|merci|s il te plait|s il vous plait)\b.*$/g, '').trim();
      if (!name) {
        addMessage('assistant', 'Quel nom de matière voulez-vous ajouter ? Exemple : « Ajoute la matière Calcul sur 10 ».');
        return true;
      }
      await showGenericConfirmation(
        `Confirmer : ajouter la matière « ${name} » (barème sur ${maxArg}) dans votre classe ?`,
        async () => {
          const created = await ctx.addSubject(name, maxArg);
          addMessage('assistant', `✅ Matière « ${created.name} » ajoutée (barème sur ${created.max}). Elle est disponible dans le Cahier de notes.`);
        }
      );
      return true;
    }
    const removeMatch = q.match(/\b(?:supprime[rz]?|supprimer|supprime|retire[rz]?|retirer|retire|enleve[rz]?|enlever|enleve)\s+(?:la\s+|une\s+|la\s+matiere\s+|matiere\s+)?matiere\s+(.+)$/)
      || q.match(/\b(?:supprime[rz]?|supprimer|supprime)\s+(?:la\s+)?matiere\s+(.+)$/);
    if (removeMatch) {
      const name = removeMatch[1].replace(/\b(?:stp|svp|merci|s il te plait|s il vous plait)\b.*$/g, '').trim();
      if (!name) {
        addMessage('assistant', 'Quel nom de matière voulez-vous supprimer ? Exemple : « Supprime la matière Calcul ».');
        return true;
      }
      await showGenericConfirmation(
        `Confirmer : supprimer la matière « ${name} » de votre classe ?`,
        async () => {
          const removed = await ctx.removeSubject(name);
          addMessage('assistant', `✅ Matière « ${removed.name} » supprimée de votre classe.`);
        }
      );
      return true;
    }
    return false;
  }

  async function handleAttendanceIntent(q, raw, ctx) {
    if (!ctx) return false;
    if (!/\b(?:present|presente|presents|presentes|absent|absente|absents|absentes)\b/.test(q)) return false;
    const periodInfo = detectAttendancePeriod(q);
    const period = periodInfo.period;
    const body = periodInfo.cleaned || q;
    // Toute la classe présente
    if (/\b(?:tous|toutes|tout le monde|classe entiere)\b/.test(body) && /\bpresent/.test(body) && !/\babsent/.test(body)) {
      await showAttendanceConfirmation(ctx, { all: true, period: 'MS' });
      return true;
    }
    const absentMatch = body.match(/\b(?:marque[rz]?|marquer|marque|met[sz]?|mettre|met|signale[rz]?|signaler|signale|declare[rz]?|declarer|declare|rends?|rendre)\s+(.+?)\s+(?:en\s+)?absent(?:e)?\b/)
      || body.match(/\babsent(?:e)?\s+(?:aujourd hui\s+)?(?:l\s+)?(?:eleve\s+)?(.+)$/);
    if (absentMatch) {
      const name = cleanIntentName(absentMatch[1]);
      if (/\b(?:tous|toutes|tout le monde|classe)\b/.test(name)) {
        if (/\bpresent/.test(body)) { await showAttendanceConfirmation(ctx, { all: true, period: 'MS' }); return true; }
      }
      await showAttendanceConfirmation(ctx, { absent: true, period, name });
      return true;
    }
    const presentMatch = body.match(/\b(?:marque[rz]?|marquer|marque|met[sz]?|mettre|met|remets?|remettre|signale[rz]?|signaler|signale|declare[rz]?|declarer|declare)\s+(.+?)\s+(?:present|presente)\b/);
    if (presentMatch) {
      const name = cleanIntentName(presentMatch[1]);
      if (/\b(?:tous|toutes|tout le monde|classe)\b/.test(name)) {
        await showAttendanceConfirmation(ctx, { all: true, period: 'MS' });
        return true;
      }
      await showAttendanceConfirmation(ctx, { absent: false, period, name });
      return true;
    }
    // « Absent ce matin » / « Présent cet après-midi » sans nom : proposer la liste.
    if (/\babsent/.test(body) && !/\bpresent/.test(body)) {
      await showAttendanceConfirmation(ctx, { absent: true, period, name: '' });
      return true;
    }
    if (/\bpresent/.test(body)) {
      await showAttendanceConfirmation(ctx, { absent: false, period, name: '' });
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Questions Directeur / Encadreur / Chef CEB                          */
  /* ------------------------------------------------------------------ */
  async function resolveSchoolIdInQuestion(q) {
    const profile = (state && state.profile) || {};
    const directId = profile.school_id || profile.ecole_id || '';
    try {
      const { data } = await supabase.from('schools').select('id,name').order('name');
      const schools = data || [];
      if (schools.length) {
        let best = null;
        let bestScore = 0;
        schools.forEach(school => {
          const label = normalizeText(school.name);
          const tokens = label.split(/\s+/).filter(token => token.length > 1);
          if (!tokens.length) return;
          const matched = tokens.filter(token => q.includes(token)).length;
          if (matched === tokens.length && matched > bestScore) {
            best = school;
            bestScore = matched;
          }
        });
        if (best) return { schoolId: best.id, schoolName: best.name, schools };
      }
      if (directId) {
        const own = schools.find(school => String(school.id) === String(directId));
        return { schoolId: directId, schoolName: own ? own.name : (profile.ecole_nom || ''), schools };
      }
      return { schoolId: '', schoolName: '', schools };
    } catch (error) {
      return { schoolId: directId, schoolName: profile.ecole_nom || '', schools: [] };
    }
  }

  async function answerSchoolSubjectRate(question, role) {
    const qNorm = normalizeText(question);
    let schoolId = '';
    let schoolName = '';
    if (role === 'directeur') {
      const profile = (state && state.profile) || {};
      schoolId = profile.school_id || profile.ecole_id || '';
      schoolName = profile.ecole_nom || '';
      if (!schoolId) {
        addMessage('assistant', 'Votre compte n’est rattaché à aucune école.');
        return;
      }
    } else {
      const resolved = await resolveSchoolIdInQuestion(qNorm);
      schoolId = resolved.schoolId;
      schoolName = resolved.schoolName;
      if (!schoolId) {
        addMessage('assistant', 'Pour quelle école voulez-vous le taux de réussite ? Précisez le nom de l’école (ex. « … en Calcul à Bagré Périmètre A »).');
        return;
      }
    }
    try {
      const { data: classes, error: classError } = await supabase
        .from('classes').select('id,name,level').eq('school_id', schoolId);
      if (classError) throw classError;
      const classIds = (classes || []).map(cls => String(cls.id));
      if (!classIds.length) {
        addMessage('assistant', 'Aucune classe trouvée pour cette école.');
        return;
      }
      const { data: subjects, error: subjectError } = await supabase
        .from('matieres').select('id,class_id,nom,bareme').in('class_id', classIds);
      if (subjectError) throw subjectError;
      const grouped = new Map();
      (subjects || []).forEach(subject => {
        const key = normalizeText(subject.nom || subject.name || '');
        if (!key) return;
        if (!grouped.has(key)) grouped.set(key, { name: subject.nom || subject.name, ids: [], max: Number(subject.bareme) || 10 });
        grouped.get(key).ids.push(String(subject.id));
      });
      let picked = null;
      grouped.forEach((value, key) => {
        if (!picked && qNorm.includes(key)) picked = value;
      });
      if (!picked) {
        const match = qNorm.match(/(?:reussite|resultat)\s+(?:en|de|pour)\s+(.+)$/);
        if (match) {
          const wanted = normalizeText(match[1]).split(/\s+/)[0];
          grouped.forEach((value, key) => {
            if (!picked && wanted && (key.includes(wanted) || wanted.includes(key))) picked = value;
          });
        }
      }
      if (!picked) {
        const names = Array.from(grouped.values()).map(item => item.name);
        addMessage('assistant', `Je ne trouve pas cette matière dans cette école. Matières disponibles : ${names.slice(0, 15).join(', ') || 'aucune'}.`);
        return;
      }
      const { data: students, error: studentError } = await supabase
        .from('students').select('id,class_id,gender,status').in('class_id', classIds);
      if (studentError) throw studentError;
      const active = (students || []).filter(student => String(student.status || '') !== 'A');
      const { data: notes, error: noteError } = await supabase
        .from('notes').select('*').in('classe_id', classIds);
      if (noteError) throw noteError;
      const subjectIdSet = new Set(picked.ids);
      const studentById = new Map(active.map(student => [String(student.id), student]));
      const stats = { M: { ok: 0, total: 0 }, F: { ok: 0, total: 0 }, all: { ok: 0, total: 0 } };
      (notes || []).forEach(row => {
        const subjectId = String(row.matiere_id || row.subject_id || '');
        if (!subjectIdSet.has(subjectId)) return;
        const student = studentById.get(String(row.eleve_id || row.student_id || ''));
        if (!student) return;
        const value = Number(String(row.note ?? row.valeur ?? '').replace(',', '.'));
        if (!Number.isFinite(value)) return;
        const ok = value >= picked.max / 2;
        const gender = String(student.gender || student.sexe || '').toUpperCase();
        stats.all.total += 1;
        if (ok) stats.all.ok += 1;
        if (gender === 'M' || gender === 'F') {
          stats[gender].total += 1;
          if (ok) stats[gender].ok += 1;
        }
      });
      if (!stats.all.total) {
        addMessage('assistant', `Aucune note saisie en ${picked.name} pour ${schoolName || 'cette école'}.`);
        return;
      }
      addMessage(
        'assistant',
        `📊 Taux de réussite en ${picked.name} — ${schoolName || 'École'}\n`
        + `• Total : ${formatPercent(stats.all.ok, stats.all.total)}\n`
        + `• Garçons : ${formatPercent(stats.M.ok, stats.M.total)}\n`
        + `• Filles : ${formatPercent(stats.F.ok, stats.F.total)}\n`
        + `Seuil de réussite : ${picked.max / 2}/${picked.max}.`
      );
    } catch (error) {
      addMessage('assistant', `❌ Impossible de calculer le taux de réussite : ${error?.message || error}`);
    }
  }

  async function loadSchoolAgents(schoolId, profile) {
    const columns = 'id,full_name,nom,prenom,role,school_id,ecole_id,ecole_nom,structure,sexe,gender,matricule,emploi,fonction';
    let result = await supabase.from('profiles').select(columns).eq('school_id', schoolId);
    if (!result.error && !(result.data || []).length) {
      const alt = await supabase.from('profiles').select(columns).eq('ecole_id', schoolId);
      if (!alt.error && (alt.data || []).length) result = alt;
    }
    if (result.error) throw result.error;
    const currentId = String((state && state.user && state.user.id) || profile.id || '');
    return (result.data || []).filter(agent => {
      const role = String(agent.role || '').toLowerCase();
      return role !== 'directeur' && role !== 'super_admin' && String(agent.id) !== currentId;
    });
  }

  async function saveAgentAttendance(profile, schoolId, date, agents, target, absent, allPresent) {
    const { data: existingRows, error } = await supabase
      .from('presences_agents').select('*').eq('ecole_id', schoolId).eq('date_jour', date);
    if (error) throw error;
    const existingById = new Map((existingRows || []).map(row => [String(row.agent_id), row]));
    const mois = new Date(date + 'T00:00:00').toLocaleDateString('fr-FR', { month: 'long' });
    const heureAppelDefault = (existingRows && existingRows[0] && existingRows[0].heure_appel) || '07h30';
    const schoolName = profile.ecole_nom || profile.structure || '';
    const records = agents.map(agent => {
      const current = existingById.get(String(agent.id)) || null;
      let present = current ? (current.present !== false && !current.absent) : true;
      if (allPresent) present = true;
      else if (target && String(agent.id) === String(target.id)) present = !absent;
      return {
        ecole_id: schoolId,
        ecole_nom: (current && current.ecole_nom) || schoolName || '',
        agent_id: String(agent.id),
        date_jour: date,
        mois: (current && current.mois) || mois,
        present,
        absent: !present,
        heure: present ? 0 : Number((current && current.heure) || 0),
        jour: present ? 0 : Number((current && current.jour) || 1),
        heure_appel: (current && current.heure_appel) || heureAppelDefault,
        observation: (current && current.observation) || ''
      };
    });
    const result = await supabase.from('presences_agents').upsert(records, { onConflict: 'agent_id,date_jour' });
    if (result.error) throw result.error;
    try {
      const dctx = window.__bagreDirecteurContext;
      if (dctx && typeof dctx.refresh === 'function' && (typeof dctx.isActive !== 'function' || dctx.isActive())) await dctx.refresh();
    } catch (err) { /* ignore */ }
    return records;
  }

  async function handleAgentAttendanceCommand(qNorm, profile, schoolId, date) {
    try {
      const agents = await loadSchoolAgents(schoolId, profile);
      if (!agents.length) {
        addMessage('assistant', 'Aucun agent trouvé dans votre école.');
        return;
      }
      const dateFr = date.split('-').reverse().join('/');
      const allPresent = /\b(?:tous|toutes|tout le monde)\b/.test(qNorm) && /\bpresent/.test(qNorm) && !/\babsent/.test(qNorm);
      if (allPresent) {
        await showGenericConfirmation(
          `Confirmer : marquer tous les agents présents — ${dateFr} (${agents.length} agent(s)) ?`,
          async () => {
            await saveAgentAttendance(profile, schoolId, date, agents, null, false, true);
            addMessage('assistant', `✅ Appel des agents du ${dateFr} enregistré : tous présents (${agents.length}).`);
          }
        );
        return;
      }
      const m = qNorm.match(/(?:marque[rz]?|marquer|met[sz]?|mettre|signale[rz]?|signaler|declare[rz]?|declarer)\s+(.+?)\s+(?:en\s+)?(absent(?:e)?|present(?:e)?)\b/);
      if (!m) {
        addMessage('assistant', 'Exemple : « Marque l’agent [Nom Prénom] absent aujourd’hui » ou « Tous les agents sont présents ».');
        return;
      }
      const wantedName = cleanIntentName(m[1].replace(/^(?:l\s+)?(?:agent|agents|enseignant|enseignante|personnel)\s+/i, ''));
      const absent = /^absent/.test(m[2]);
      const matches = matchMembersByName(agents, wantedName);
      const confirmFor = async agent => {
        const name = profileDisplayName(agent);
        await showGenericConfirmation(
          `Confirmer : marquer l’agent ${name} ${absent ? 'absent(e)' : 'présent(e)'} — ${dateFr} ?`,
          async () => {
            await saveAgentAttendance(profile, schoolId, date, agents, agent, absent, false);
            addMessage('assistant', `✅ ${name} est maintenant marqué(e) ${absent ? 'absent(e)' : 'présent(e)'} pour l’appel des agents du ${dateFr}.`);
          }
        );
      };
      if (!matches.length) {
        addMessage('assistant', `Aucun agent de votre école ne correspond à « ${wantedName} ».`);
        return;
      }
      if (matches.length > 1) {
        const choices = matches.slice(0, 12).map(agent => makeAction(profileDisplayName(agent), '', () => confirmFor(agent)));
        addMessage('assistant', `Plusieurs agents correspondent à « ${wantedName} ». Choisissez :`, choices);
        return;
      }
      await confirmFor(matches[0]);
    } catch (error) {
      addMessage('assistant', `❌ Impossible d’enregistrer la présence de l’agent : ${error?.message || error}`);
    }
  }

  async function handleAgentsAttendance(question) {
    const profile = (state && state.profile) || {};
    const schoolId = profile.school_id || profile.ecole_id || '';
    if (!schoolId) {
      addMessage('assistant', 'Votre compte n’est rattaché à aucune école.');
      return;
    }
    const qNorm = normalizeText(question);
    let date = todayISO();
    let wd = new Date(date + 'T00:00:00').getDay();
    while (wd === 0 || wd === 6) {
      const d = new Date(date + 'T00:00:00');
      d.setDate(d.getDate() - 1);
      date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      wd = d.getDay();
    }
    const ownsCommand = /(?:marque[rz]?|marquer|met[sz]?|mettre|signale[rz]?|signaler|declare[rz]?|declarer)\s+(.+?)\s+(?:en\s+)?(absent(?:e)?|present(?:e)?)\b/.test(qNorm)
      || (/\b(?:tous|toutes|tout le monde)\b/.test(qNorm) && /\bpresent/.test(qNorm) && !/\babsent/.test(qNorm));
    if (ownsCommand) {
      await handleAgentAttendanceCommand(qNorm, profile, schoolId, date);
      return;
    }
    try {
      const [profilesRes, presencesRes] = await Promise.all([
        supabase.from('profiles').select('id,full_name,nom,prenom,role,school_id,ecole_id').eq('school_id', schoolId),
        supabase.from('presences_agents').select('*').eq('ecole_id', schoolId).eq('date_jour', date)
      ]);
      if (profilesRes.error) throw profilesRes.error;
      if (presencesRes.error) throw presencesRes.error;
      const currentId = String((state && state.user && state.user.id) || profile.id || '');
      const agents = (profilesRes.data || []).filter(agent =>
        String(agent.role || '').toLowerCase() !== 'directeur' && String(agent.id) !== currentId
      );
      if (!agents.length) {
        addMessage('assistant', 'Aucun agent trouvé dans votre école.');
        return;
      }
      const recordById = new Map((presencesRes.data || []).map(record => [String(record.agent_id), record]));
      const absents = [];
      const presents = [];
      agents.forEach(agent => {
        const record = recordById.get(String(agent.id));
        const isAbsent = !!record && (record.absent === true || record.present === false || Number(record.heure) > 0 || Number(record.jour) > 0);
        if (isAbsent) absents.push(profileDisplayName(agent));
        else presents.push(profileDisplayName(agent));
      });
      const lines = [];
      lines.push(`🗓️ Présence des agents — ${date.split('-').reverse().join('/')}`);
      if (!recordById.size && !absents.length) {
        lines.push('Aucun appel n’est encore enregistré pour ce jour dans la vue « Présence des agents ».');
      } else {
        lines.push(`✅ Présents : ${presents.length} — ❌ Absents : ${absents.length}`);
        if (absents.length) lines.push(`Absents : ${absents.join(', ')}.`);
      }
      if (qNorm.includes('present') && !qNorm.includes('absent')) {
        lines.push(`Présents : ${presents.join(', ') || 'aucun'}.`);
      }
      addMessage('assistant', lines.join('\n'));
      const opened = await openRoleView('agents');
      if (opened) addMessage('assistant', 'La vue « Présence des agents » est ouverte à l’écran.');
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire la présence des agents : ${error?.message || error}`);
    }
  }

  async function answerEdfEsh(question) {
    const qNorm = normalizeText(question);
    try {
      const [studentsRes, classesRes] = await Promise.all([
        supabase.from('students').select('*'),
        supabase.from('classes').select('id,level,school_id')
      ]);
      if (studentsRes.error) throw studentsRes.error;
      if (classesRes.error) throw classesRes.error;
      const classById = new Map((classesRes.data || []).map(cls => [String(cls.id), cls]));
      const students = (studentsRes.data || []).filter(student => String(student.status || '') !== 'A');
      let selectedSchoolId = '';
      const resolved = await resolveSchoolIdInQuestion(qNorm);
      if (qNorm.includes('ceb') || qNorm.includes('toutes les ecoles')) selectedSchoolId = '';
      else if (resolved.schoolId) selectedSchoolId = resolved.schoolId;
      const scope = selectedSchoolId ? (resolved.schoolName || 'École') : 'Toute la CEB de Bagré';
      const pool = students.filter(student => {
        if (!selectedSchoolId) return true;
        const cls = classById.get(String(student.class_id || ''));
        const sid = cls && cls.school_id ? String(cls.school_id) : String(student.school_id || '');
        return sid === String(selectedSchoolId);
      });
      const stats = {
        edf: { M: 0, F: 0, total: 0 },
        esh: { M: 0, F: 0, total: 0 }
      };
      pool.forEach(student => {
        const gender = String(student.gender || student.sexe || '').toUpperCase();
        if (gender !== 'M' && gender !== 'F') return;
        const edf = isEdfRow(student);
        const esh = isEshRow(student);
        const key = gender === 'F' ? 'F' : 'M';
        if (edf) { stats.edf[key] += 1; stats.edf.total += 1; }
        if (esh) { stats.esh[key] += 1; stats.esh.total += 1; }
      });
      const line = (label, entry) => `• ${label} : ${entry.total} (Garçons ${entry.M}, Filles ${entry.F})`;
      addMessage(
        'assistant',
        `📊 Élèves vulnérables — ${scope}\n${line('EDF (déplacés forcés)', stats.edf)}\n${line('ESH (situation de handicap)', stats.esh)}`
      );
      if (roleIs('statisticien')) {
        const opened = await openRoleView('stats');
        if (opened) addMessage('assistant', 'La vue « Effectifs & Statistiques EDF / ESH » est ouverte à l’écran.');
      }
    } catch (error) {
      addMessage('assistant', `❌ Impossible de calculer les effectifs EDF / ESH : ${error?.message || error}`);
    }
  }

  async function answerPersonnelCount() {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id,full_name,nom,prenom,role,sexe,gender,school_id,ecole_id,lieu_travail,emploi,fonction');
      if (error) throw error;
      const profiles = (data || []).filter(profile => !['super_admin', 'admin_principal'].includes(String(profile.role || '').toLowerCase()));
      const men = profiles.filter(profile => String(profile.sexe || profile.gender || '').toUpperCase() === 'M').length;
      const women = profiles.filter(profile => String(profile.sexe || profile.gender || '').toUpperCase() === 'F').length;
      const byRole = {};
      profiles.forEach(profile => {
        const key = String(profile.role || 'autre').toLowerCase();
        byRole[key] = (byRole[key] || 0) + 1;
      });
      const roles = Object.keys(byRole).sort((a, b) => byRole[b] - byRole[a]).slice(0, 5)
        .map(key => `${key} : ${byRole[key]}`).join(' · ');
      addMessage(
        'assistant',
        `👥 Effectifs du personnel de la CEB\n• Total : ${profiles.length} agent(s)\n• Hommes : ${men} · Femmes : ${women}\n• Répartition : ${roles || '—'}`
      );
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire les effectifs du personnel : ${error?.message || error}`);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Classement (même calcul de moyenne que les bulletins / fiches)      */
  /* ------------------------------------------------------------------ */
  function rankRows(rows, key) {
    const list = rows.slice().sort((a, b) => b[key] - a[key]);
    for (let i = 0; i < list.length; i += 1) {
      const row = list[i];
      if (i > 0 && Math.abs(list[i - 1][key] - row[key]) < 0.001) {
        row.numericRank = list[i - 1].numericRank;
        row.isExAequo = true;
        list[i - 1].isExAequo = true;
      } else {
        row.numericRank = i + 1;
      }
    }
    list.forEach(row => {
      const isGirl = String(row.gender || '').toUpperCase() === 'F';
      const suffix = row.numericRank === 1 ? (isGirl ? 'ère' : 'er') : 'e';
      row.rankLabel = `${row.numericRank}${suffix}${row.isExAequo ? ' ex' : ''}`;
    });
    return list;
  }

  function parseNoteValue(value) {
    if (value == null) return null;
    const raw = String(value).trim().replace(',', '.').replace(/[^0-9.\-]/g, '');
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  }

  function computeTermRanking(snap, notesForTerm, term) {
    const active = (snap.students || []).filter(student => !isAbandonStatus(student.status));
    const subjects = snap.subjects || [];
    const rows = [];
    active.forEach(student => {
      let totalObtained = 0;
      let totalMax = 0;
      let composed = 0;
      subjects.forEach(subject => {
        const note = (notesForTerm || []).find(row =>
          String(row.studentId) === String(student.id)
          && String(row.subjectId) === String(subject.id)
          && (term == null || row.term == null || Number(row.term) === Number(term))
        );
        const value = note ? parseNoteValue(note.value) : null;
        if (value == null) return;
        composed += 1;
        totalObtained += value;
        totalMax += Number(subject.max) || 10;
      });
      if (!composed || !totalMax) return;
      // Formule exacte de l'application : (totalPoints / totalMaxScale) * 10.
      const average = Math.round(((totalObtained / totalMax) * 10) * 100) / 100;
      rows.push({
        ...student,
        average,
        totalObtained: Math.round(totalObtained * 100) / 100,
        totalMax,
        composed
      });
    });
    return rankRows(rows, 'average');
  }

  function normalizeNoteRow(row) {
    if (!row) return null;
    const studentId = row.eleve_id != null ? row.eleve_id : row.student_id;
    const subjectId = row.matiere_id != null ? row.matiere_id : row.subject_id;
    if (studentId == null || subjectId == null) return null;
    const termRaw = row.trimestre != null ? row.trimestre : (row.trimester != null ? row.trimester : row.term);
    return {
      studentId: String(studentId),
      subjectId: String(subjectId),
      value: row.note != null ? row.note : (row.valeur != null ? row.valeur : row.grade),
      term: termRaw == null || termRaw === '' ? null : Number(termRaw)
    };
  }

  async function fetchAllClassNotes(classId, studentIds) {
    const attempts = [
      () => supabase.from('notes').select('*').eq('classe_id', classId),
      () => supabase.from('notes').select('*').eq('class_id', classId),
      () => supabase.from('notes').select('*').in('eleve_id', studentIds),
      () => supabase.from('notes').select('*').in('student_id', studentIds)
    ];
    for (const run of attempts) {
      try {
        const res = await run();
        if (res && !res.error && Array.isArray(res.data) && res.data.length) {
          return res.data.map(normalizeNoteRow).filter(Boolean);
        }
      } catch (error) { /* essai suivant */ }
    }
    return [];
  }

  async function computeAnnualRanking(snap) {
    const studentIds = (snap.students || []).map(student => String(student.id));
    const fetched = await fetchAllClassNotes(snap.classId, studentIds);
    const allNotes = fetched.length
      ? fetched
      : (snap.notes || []).map(note => ({
        studentId: String(note.studentId),
        subjectId: String(note.subjectId),
        value: note.value,
        term: note.term == null ? Number(snap.term) : Number(note.term)
      }));
    const active = (snap.students || []).filter(student => !isAbandonStatus(student.status));
    const subjects = snap.subjects || [];
    const rows = [];
    active.forEach(student => {
      const termAverages = [];
      let yearObtained = 0;
      let yearMax = 0;
      [1, 2, 3].forEach(term => {
        let totalObtained = 0;
        let totalMax = 0;
        let composed = 0;
        subjects.forEach(subject => {
          const note = allNotes.find(row =>
            row.studentId === String(student.id)
            && row.subjectId === String(subject.id)
            && row.term != null && Number(row.term) === term
          );
          const value = note ? parseNoteValue(note.value) : null;
          if (value == null) return;
          composed += 1;
          totalObtained += value;
          totalMax += Number(subject.max) || 10;
        });
        if (!composed || !totalMax) return;
        termAverages.push(Math.round(((totalObtained / totalMax) * 10) * 100) / 100);
        yearObtained += totalObtained;
        yearMax += totalMax;
      });
      if (!termAverages.length) return;
      const annualAverage = Math.round((termAverages.reduce((sum, value) => sum + value, 0) / termAverages.length) * 100) / 100;
      rows.push({
        ...student,
        average: annualAverage,
        totalObtained: Math.round(yearObtained * 100) / 100,
        totalMax: yearMax,
        composed: termAverages.length
      });
    });
    return rankRows(rows, 'average');
  }

  async function handleClassRankingQuery(q, ctx) {
    if (!ctx || !wantsClassRanking(q)) return false;
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    if (!snap.subjects || !snap.subjects.length) {
      addMessage('assistant', `Aucune matière enregistrée dans ${snap.className} : impossible de calculer le classement.`);
      return true;
    }
    const annual = /(?:fin d\s+annee|fin d annee|annuel|annuelle|proposition|propositions|moyenne annuelle|sur l annee)/.test(q);
    const list = annual ? await computeAnnualRanking(snap) : computeTermRanking(snap, snap.notes || [], snap.term);
    const periodLabel = annual ? 'Moyenne annuelle (propositions)' : `Trimestre ${snap.term}`;
    if (!list.length) {
      addMessage('assistant', `Aucune note saisie pour ${snap.className} (${periodLabel}) : impossible de calculer le classement.`);
      return true;
    }
    const target = parseClassRankTarget(q) || { type: 'rank', rank: 1 };
    const total = list.length;
    let selected;
    let title;
    if (target.type === 'last') {
      const lastRank = list[list.length - 1].numericRank;
      selected = list.filter(row => row.numericRank === lastRank);
      title = 'Dernier de classe';
    } else {
      selected = list.filter(row => row.numericRank === target.rank);
      title = target.rank === 1 ? 'Premier de classe' : `Rang ${target.rank}`;
      if (!selected.length) {
        addMessage('assistant', `Le rang ${target.rank} n’existe pas dans ${snap.className} : ${total} élève(s) classé(s) (${periodLabel}).`);
        return true;
      }
    }
    const lines = [`🏆 Classement — ${snap.className} — ${periodLabel} — ${total} élève(s) classé(s)`];
    lines.push(`${target.type === 'last' ? '📉' : '📌'} ${title} :`);
    selected.forEach(row => {
      lines.push(`• ${row.rankLabel} — ${row.name} (N° ${row.number}) : ${fr2(row.average)} / 10 — ${frNumber(row.totalObtained)} / ${frNumber(row.totalMax)} points`);
    });
    if (selected.length > 1) lines.push(`Ex-æquo : ${selected.length} élèves partagent ce rang.`);
    addMessage('assistant', lines.join('\n'));
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Résumé de classe / Fiche Synthèse (moyennes, admis G/F/T)           */
  /* ------------------------------------------------------------------ */
  function isSummaryActiveStudent(status) {
    const raw = String(status || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
    return !['A', 'ABANDON', 'ABANDONNE', 'ABANDONNEE', 'DECEDE', 'DECES', 'TRANSFERE SORTANT'].includes(raw);
  }

  function summaryGender(student) {
    const value = String((student && (student.gender || student.sexe)) || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
    if (value === 'F' || value === 'FILLE' || value === 'FEMININ') return 'F';
    if (value === 'M' || value === 'GARCON' || value === 'MASCULIN') return 'M';
    return '';
  }

  function wantsAnnualSummary(q) {
    return /(?:annuel|annuelle|fin d\s+annee|fin d annee|sur l\s+annee|sur l annee|moyenne annuelle|bilan annuel|annee scolaire|propositions?)/.test(q);
  }

  function parseSummaryTerm(q, fallbackTerm) {
    const m = q.match(/(?:trimestre|\bt)\s*(?:n\s*)?([123])\b/)
      || q.match(/\b([123])\s*(?:er|ere|re|e|eme|ieme)\s+trimestre\b/)
      || q.match(/\btrimestre\s+([123])\b/);
    if (m) {
      const term = parseInt(m[1], 10);
      if (term >= 1 && term <= 3) return term;
    }
    if (/\bpremier\s+trimestre\b/.test(q)) return 1;
    if (/\b(?:deuxieme|second)\s+trimestre\b/.test(q)) return 2;
    if (/\btroisieme\s+trimestre\b/.test(q)) return 3;
    const fallback = Number(fallbackTerm);
    return fallback >= 1 && fallback <= 3 ? fallback : 1;
  }

  function detectClassSummaryIntent(q) {
    if (/^(?:ouvre|presente|affiche|montre|va|voir)\b/.test(q)
      && !/(?:combien|quel|quelle|donne|nombre|taux|moyenne|resume|bilan)/.test(q)) return null;
    const subjectRate = /(?:taux de reussite|reussite)\s+(?:en|de|pour)\s+(?!(?:(?:la|ma)\s+)?classe\b)/.test(q);
    if (subjectRate) return null;
    if (/(?:resume|bilan|snapshot|point global|etat global).*(?:classe)|(?:ma|la)\s+classe.*(?:resume|bilan)/.test(q)) return 'summary';
    if (/(?:moyenne)\s+(?:de\s+(?:la|ma)\s+classe|generale\s+de\s+(?:la|ma)\s+classe|de\s+classe)/.test(q)) return 'average';
    if (/(?:quelle|quel|donne|calcul|connaitre|combien).*moyenne.*(?:classe)/.test(q)) return 'average';
    if (/(?:taux de reussite).*(?:classe)/.test(q) || (/taux de reussite/.test(q) && /\bclasse\b/.test(q))) return 'passrate';
    if (/(?:ayant|ont eu|ont obtenu|qui ont|avec)\s+(?:eu\s+)?(?:la\s+)?moyenne/.test(q)) {
      if (/\bgarcons?\b/.test(q)) return 'boys';
      if (/\bfilles?\b/.test(q)) return 'girls';
      if (/\beleves?|\betudiants?\b|\bclasse\b/.test(q)) return 'passrate';
    }
    if (/\bgarcons?\b/.test(q) && /\bmoyenne\b/.test(q)) return 'boys';
    if (/\bfilles?\b/.test(q) && /\bmoyenne\b/.test(q)) return 'girls';
    if (/(?:\beleves?|\betudiants?\b)/.test(q) && /\bmoyenne\b/.test(q)) return 'passrate';
    if (/\bclasse\b/.test(q) && /\bmoyenne\b/.test(q)) return 'passrate';
    return null;
  }

  async function loadSummarySubjects(snap) {
    const byId = new Map();
    (snap.subjects || []).forEach(subject => {
      byId.set(String(subject.id), {
        id: String(subject.id),
        name: subject.name || 'Matière',
        max: Number(subject.max) || 10,
        coef: 1
      });
    });
    try {
      const { data, error } = await supabase.from('matieres').select('*').eq('class_id', snap.classId);
      if (!error && Array.isArray(data)) {
        data.forEach(row => {
          const id = String(row.id);
          if (!byId.has(id)) return;
          const current = byId.get(id);
          const max = parseFloat(row.bareme != null ? row.bareme : row.max);
          const coef = parseFloat(row.coefficient != null ? row.coefficient : row.coef);
          byId.set(id, {
            ...current,
            max: Number.isFinite(max) && max > 0 ? max : current.max,
            coef: Number.isFinite(coef) && coef > 0 ? coef : current.coef
          });
        });
      }
    } catch (error) { /* coefficients par défaut : 1 */ }
    return Array.from(byId.values());
  }

  function dedupeSummaryNotes(notes, term) {
    const map = new Map();
    (notes || []).forEach(row => {
      if (!row) return;
      const rowTerm = row.term != null ? row.term : (row.trimestre != null ? row.trimestre : row.trimester);
      if (rowTerm != null && String(rowTerm) !== '' && String(Number(rowTerm)) !== String(term)) return;
      const value = parseNoteValue(row.value != null ? row.value : (row.note != null ? row.note : row.valeur));
      if (value == null) return;
      const sid = row.studentId != null ? row.studentId : (row.eleve_id != null ? row.eleve_id : row.student_id);
      const mid = row.subjectId != null ? row.subjectId : (row.matiere_id != null ? row.matiere_id : row.subject_id);
      if (sid == null || mid == null || sid === '' || mid === '') return;
      map.set(`${String(sid)}_${String(mid)}_${term}`, {
        studentId: String(sid),
        subjectId: String(mid),
        value,
        term
      });
    });
    return Array.from(map.values());
  }

  // Même formule que computeStudentAverages (Fiche Synthèse / bulletins) :
  // moyenne pondérée par coefficient, ramenée sur 10.
  function computeSummaryItems(activeStudents, subjects, notes, term) {
    const deduped = dedupeSummaryNotes(notes, term);
    const items = [];
    activeStudents.forEach(student => {
      const sid = String(student.id);
      let weighted = 0;
      let coefs = 0;
      let count = 0;
      subjects.forEach(subject => {
        const note = deduped.find(row => row.studentId === sid && row.subjectId === String(subject.id));
        if (!note) return;
        const value = parseNoteValue(note.value);
        if (value == null) return;
        const max = Number(subject.max) || 10;
        const coef = Number(subject.coef) || 1;
        weighted += (value / max) * coef;
        coefs += coef;
        count += 1;
      });
      if (!count || coefs <= 0) return;
      const avg = (weighted / coefs) * 10;
      if (!Number.isFinite(avg)) return;
      items.push({
        student,
        name: student.name,
        number: student.number,
        gender: summaryGender(student),
        avg
      });
    });
    return items;
  }

  function buildSummaryMetrics(snap, activeStudents, items) {
    const blank = () => ({ M: 0, F: 0, T: 0 });
    const inscrits = blank();
    activeStudents.forEach(student => {
      const gender = summaryGender(student);
      if (gender === 'M') inscrits.M += 1;
      else if (gender === 'F') inscrits.F += 1;
      inscrits.T += 1;
    });
    const abandonCount = (snap.students || []).filter(student => isAbandonStatus(student.status)).length;
    const composed = blank();
    const passed = blank();
    const failed = blank();
    items.forEach(item => {
      const gender = item.gender;
      if (gender === 'M') composed.M += 1;
      else if (gender === 'F') composed.F += 1;
      composed.T += 1;
      const bucket = item.avg >= 5 ? passed : failed;
      if (gender === 'M') bucket.M += 1;
      else if (gender === 'F') bucket.F += 1;
      bucket.T += 1;
    });
    const pct = (num, den) => (den > 0 ? Math.round((num / den) * 10000) / 100 : 0);
    const values = items.map(item => item.avg);
    const classAverage = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const ranked = rankRows(items.map(item => ({ ...item, average: item.avg })), 'average');
    return {
      inscrits,
      abandonCount,
      composed,
      passed,
      failed,
      pctG: pct(passed.M, composed.M),
      pctF: pct(passed.F, composed.F),
      pctT: pct(passed.T, composed.T),
      classAverage,
      ranked
    };
  }

  function computeSummaryTerm(snap, activeStudents, subjects, notes, term) {
    return buildSummaryMetrics(snap, activeStudents, computeSummaryItems(activeStudents, subjects, notes, term));
  }

  function computeSummaryAnnual(snap, activeStudents, subjects, allNotes) {
    const byStudent = new Map();
    [1, 2, 3].forEach(term => {
      computeSummaryItems(activeStudents, subjects, allNotes, term).forEach(item => {
        const id = String(item.student.id);
        if (!byStudent.has(id)) byStudent.set(id, { ...item, termAverages: [] });
        byStudent.get(id).termAverages.push(item.avg);
      });
    });
    const items = [];
    byStudent.forEach(entry => {
      const avg = entry.termAverages.reduce((a, b) => a + b, 0) / entry.termAverages.length;
      if (Number.isFinite(avg)) {
        items.push({
          student: entry.student,
          name: entry.name,
          number: entry.number,
          gender: entry.gender,
          avg
        });
      }
    });
    return buildSummaryMetrics(snap, activeStudents, items);
  }

  async function handleClassSummaryQuery(q, ctx) {
    const intent = detectClassSummaryIntent(q);
    if (!intent) return false;
    if (!ctx) {
      addMessage('assistant', 'Ouvrez l’espace Titulaire (votre classe), puis redemandez-moi.');
      return true;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    if (!snap.subjects || !snap.subjects.length) {
      addMessage('assistant', `Aucune matière enregistrée dans ${snap.className}.`);
      return true;
    }
    const subjects = await loadSummarySubjects(snap);
    const annual = wantsAnnualSummary(q);
    const term = parseSummaryTerm(q, snap.term);
    const activeStudents = (snap.students || []).filter(student => isSummaryActiveStudent(student.status));
    let metrics;
    if (annual) {
      const studentIds = (snap.students || []).map(student => String(student.id));
      const fetched = await fetchAllClassNotes(snap.classId, studentIds);
      const allNotes = fetched.length
        ? fetched
        : (snap.notes || []).map(note => ({
          studentId: String(note.studentId),
          subjectId: String(note.subjectId),
          value: note.value,
          term: note.term == null ? Number(snap.term) : Number(note.term)
        }));
      metrics = computeSummaryAnnual(snap, activeStudents, subjects, allNotes);
    } else {
      metrics = computeSummaryTerm(snap, activeStudents, subjects, snap.notes || [], term);
    }
    const periodLabel = annual ? 'Moyenne annuelle' : `Trimestre ${term}`;
    const scope = `${snap.className} — ${periodLabel}`;
    if (!metrics.ranked.length) {
      addMessage('assistant', `Aucune note saisie pour ${scope} : impossible de calculer les statistiques.`);
      return true;
    }
    const { inscrits, abandonCount, composed, passed, failed, pctG, pctF, pctT, classAverage, ranked } = metrics;
    const topRank = ranked[0].numericRank;
    const topItems = ranked.filter(row => row.numericRank === topRank);
    const lastRank = ranked[ranked.length - 1].numericRank;
    const lastItems = ranked.filter(row => row.numericRank === lastRank);
    const personLabel = row => `${row.name}${row.number ? ` (N° ${row.number})` : ''}`;
    const topLabel = topItems.map(row => `${row.rankLabel} — ${personLabel(row)} : ${fr2(row.avg)} / 10`).join(' ; ');
    const lastLabel = lastItems.map(row => `${row.rankLabel} — ${personLabel(row)} : ${fr2(row.avg)} / 10`).join(' ; ');
    const lines = [];
    if (intent === 'boys') {
      lines.push(`👦 Garçons ayant eu la moyenne (≥ 5/10) — ${scope}`);
      lines.push(`• Garçons : ${passed.M} sur ${composed.M} ayant composé — ${fr2(pctG)} %`);
      lines.push(`• Total classe : ${passed.T}/${composed.T} — ${fr2(pctT)} %`);
    } else if (intent === 'girls') {
      lines.push(`👧 Filles ayant eu la moyenne (≥ 5/10) — ${scope}`);
      lines.push(`• Filles : ${passed.F} sur ${composed.F} ayant composé — ${fr2(pctF)} %`);
      lines.push(`• Total classe : ${passed.T}/${composed.T} — ${fr2(pctT)} %`);
    } else if (intent === 'average') {
      lines.push(`📈 Moyenne de la classe — ${scope}`);
      lines.push(`• Moyenne de la classe : ${fr2(classAverage)} / 10`);
      lines.push(`• Taux de réussite : ${passed.T}/${composed.T} — ${fr2(pctT)} %`);
      lines.push(`• 1er : ${topLabel}`);
    } else if (intent === 'summary') {
      lines.push(`📋 Fiche Synthèse — ${scope}`);
      lines.push(`• Effectif inscrit : ${inscrits.T} (Garçons ${inscrits.M}, Filles ${inscrits.F}) — Abandon : ${abandonCount}`);
      lines.push(`• Ayant composé : ${composed.T} (Garçons ${composed.M}, Filles ${composed.F})`);
      lines.push(`• Ayant eu la moyenne (≥ 5/10) : Total ${passed.T} (${fr2(pctT)} %) — G ${passed.M} (${fr2(pctG)} %) — F ${passed.F} (${fr2(pctF)} %)`);
      lines.push(`• N’ayant pas eu la moyenne (< 5/10) : Total ${failed.T} — G ${failed.M} — F ${failed.F}`);
      lines.push(`• Moyenne de la classe : ${fr2(classAverage)} / 10`);
      lines.push(`• 1er : ${topLabel}`);
      lines.push(`• Dernier : ${lastLabel}`);
    } else {
      lines.push(`📊 Taux de réussite — ${scope}`);
      lines.push(`• Garçons : ${passed.M} (${fr2(pctG)} %) sur ${composed.M}`);
      lines.push(`• Filles : ${passed.F} (${fr2(pctF)} %) sur ${composed.F}`);
      lines.push(`• Total : ${passed.T} (${fr2(pctT)} %) sur ${composed.T}`);
      lines.push(`• Moyenne de la classe : ${fr2(classAverage)} / 10`);
    }
    addMessage('assistant', lines.join('\n'));
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* PAI                                                                 */
  /* ------------------------------------------------------------------ */
  function resolvePaiTrimesterRate(snap, pai) {
    if (pai && pai.tauxTrimestre != null && String(pai.tauxTrimestre).trim() !== '') {
      const manual = Number(String(pai.tauxTrimestre).replace(',', '.'));
      if (Number.isFinite(manual)) return manual;
    }
    if (!pai || !pai.discipline || !snap) return null;
    const wanted = normalizeText(pai.discipline);
    const subjects = snap.subjects || [];
    const subject = subjects.find(sub => normalizeText(sub.name) === wanted)
      || subjects.find(sub => normalizeText(sub.name).includes(wanted) || wanted.includes(normalizeText(sub.name)));
    if (!subject) return null;
    const max = Number(subject.max) || 10;
    let ok = 0;
    let total = 0;
    (snap.students || []).filter(student => !isAbandonStatus(student.status)).forEach(student => {
      const note = (snap.notes || []).find(row =>
        String(row.studentId) === String(student.id)
        && String(row.subjectId) === String(subject.id)
        && (row.term == null || Number(row.term) === Number(snap.term))
      );
      const value = note ? parseNoteValue(note.value) : null;
      if (value == null) return;
      total += 1;
      if (value >= max / 2) ok += 1;
    });
    return total ? Math.round((ok / total) * 10000) / 100 : null;
  }

  async function handlePaiQuery(q) {
    if (!wantsPaiQuery(q)) return false;
    const role = getRoleKey();
    if (role === 'titulaire') {
      const ctx = getActiveContext();
      if (!ctx) {
        addMessage('assistant', 'Ouvrez l’espace Titulaire (votre classe), puis redemandez votre PAI.');
        return true;
      }
      let snap = null;
      try { snap = await ctx.getSnapshot(); } catch (error) {
        addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
        return true;
      }
      if (!snap || !snap.ready) {
        addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
        return true;
      }
      const pai = snap.pai;
      if (!pai || (!pai.discipline && (pai.tauxDepart == null || String(pai.tauxDepart).trim() === ''))) {
        addMessage('assistant', `⚠️ Aucune fiche PAI n’est renseignée pour ${snap.className} — Trimestre ${snap.term}. Ouvrez « Fiche Synthèse » pour la compléter.`);
        return true;
      }
      const trimRate = resolvePaiTrimesterRate(snap, pai);
      const departRaw = pai.tauxDepart;
      const depart = departRaw != null && String(departRaw).trim() !== ''
        ? Number(String(departRaw).replace(',', '.'))
        : null;
      const lines = [`📌 PAI — ${snap.className} — Trimestre ${snap.term}`];
      lines.push(`• Discipline : ${pai.discipline || '—'}`);
      lines.push(`• Taux de départ : ${Number.isFinite(depart) ? `${fr2(depart)} %` : 'non renseigné'}`);
      lines.push(`• Taux du trimestre : ${trimRate != null ? `${fr2(trimRate)} %` : 'non renseigné'}`);
      if (Number.isFinite(depart) && trimRate != null) {
        const ecart = Math.round((trimRate - depart) * 100) / 100;
        lines.push(`• Écart (variance) : ${ecart > 0 ? '+' : ''}${fr2(ecart)} %`);
      } else {
        lines.push('• Écart (variance) : —');
      }
      if (pai.decision) lines.push(`• Décision : ${pai.decision}`);
      addMessage('assistant', lines.join('\n'));
      return true;
    }
    // Directeur / Encadreur / Chef CEB : PAI des classes de l'école.
    if (!['directeur', 'encadreur', 'chef_ceb'].includes(role)) return false;
    try {
      const profile = (state && (state.realProfile || state.profile)) || {};
      let schoolId = '';
      if (role === 'directeur') schoolId = String(profile.school_id || profile.ecole_id || '');
      else {
        const resolved = await resolveSchoolIdInQuestion(normalizeText(q));
        if (!/(?:ceb|toutes les ecoles)/.test(normalizeText(q)) && resolved.schoolId) schoolId = String(resolved.schoolId);
      }
      let classQuery = supabase.from('classes').select('id,name,level,school_id');
      if (schoolId) classQuery = classQuery.eq('school_id', schoolId);
      const { data: classes, error: classError } = await classQuery;
      if (classError) throw classError;
      const classList = classes || [];
      if (!classList.length) { addMessage('assistant', 'Aucune classe trouvée.'); return true; }
      const classById = new Map(classList.map(cls => [String(cls.id), cls]));
      const term = currentTrimesterFromQuestion(normalizeText(q));
      const { data: paiRows, error: paiError } = await supabase
        .from('pai').select('*').in('classe_id', classList.map(cls => String(cls.id))).eq('trimestre', term);
      if (paiError) throw paiError;
      const rows = paiRows || [];
      if (!rows.length) {
        addMessage('assistant', `⚠️ Aucune fiche PAI renseignée pour le trimestre ${term}.`);
        return true;
      }
      const lines = [`📌 PAI — Trimestre ${term}`];
      rows.slice(0, 25).forEach(row => {
        const cls = classById.get(String(row.classe_id));
        const depart = row.taux_depart != null && row.taux_depart !== '' ? Number(row.taux_depart) : null;
        const trim = row.taux_trimestre != null && row.taux_trimestre !== '' ? Number(row.taux_trimestre) : null;
        const ecart = depart != null && trim != null ? Math.round((trim - depart) * 100) / 100 : null;
        lines.push(`• ${cls ? (cls.name || cls.level || 'Classe') : 'Classe'} : ${row.discipline || '—'} — départ ${depart != null ? `${fr2(depart)} %` : '—'} · trimestre ${trim != null ? `${fr2(trim)} %` : '—'} · écart ${ecart != null ? `${ecart > 0 ? '+' : ''}${fr2(ecart)} %` : '—'}`);
      });
      addMessage('assistant', lines.join('\n'));
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire le PAI : ${error?.message || error}`);
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Notes oubliées (Titulaire)                                          */
  /* ------------------------------------------------------------------ */
  async function handleOmittedGradesQuery(q) {
    if (!wantsOmittedGradesQuery(q)) return false;
    const ctx = getActiveContext();
    if (!ctx) {
      addMessage('assistant', 'Ouvrez l’espace Titulaire (votre classe), puis redemandez les notes oubliées.');
      return true;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    const allSubjects = snap.subjects || [];
    if (!allSubjects.length) {
      addMessage('assistant', `Aucune matière enregistrée dans ${snap.className}.`);
      return true;
    }
    // On ne contrôle que les matières déjà évaluées dans la classe : une
    // matière sans aucune note n'est pas une omission.
    const notes = snap.notes || [];
    const evaluated = note => note && note.value != null && String(note.value).trim() !== '';
    const subjects = allSubjects.filter(subject => notes.some(note =>
      String(note.subjectId) === String(subject.id) && evaluated(note)));
    if (!subjects.length) {
      addMessage('assistant', `Aucune note saisie dans ${snap.className} pour le trimestre ${snap.term} : aucune matière évaluée à contrôler.`);
      return true;
    }
    const active = (snap.students || []).filter(student => !isAbandonStatus(student.status));
    const partial = [];
    const ungraded = [];
    active.forEach(student => {
      const missing = subjects.filter(subject => !hasNoteValue(snap.notes, student.id, subject.id));
      if (!missing.length) return;
      if (missing.length === subjects.length) ungraded.push(student);
      else partial.push({ student, missing });
    });
    if (!partial.length && !ungraded.length) {
      addMessage('assistant', `✅ Aucune note oubliée : tous les élèves actifs de ${snap.className} ont une note dans toutes les matières (Trimestre ${snap.term}).`);
      return true;
    }
    const lines = [`📝 Notes oubliées — ${snap.className} — Trimestre ${snap.term}`];
    if (partial.length) {
      lines.push(`⚠️ Élèves notés partiellement : ${partial.length}`);
      partial.slice(0, 40).forEach(item => {
        lines.push(`• N° ${item.student.number} — ${item.student.name} : manque ${item.missing.map(sub => sub.name).join(', ')}`);
      });
      if (partial.length > 40) lines.push(`… et ${partial.length - 40} autre(s).`);
    }
    if (ungraded.length) {
      lines.push(`⚠️ Élèves sans aucune note : ${ungraded.length}`);
      ungraded.slice(0, 40).forEach(student => {
        lines.push(`• N° ${student.number} — ${student.name} : toutes les matières manquent`);
      });
      if (ungraded.length > 40) lines.push(`… et ${ungraded.length - 40} autre(s).`);
    }
    addMessage('assistant', lines.join('\n'));
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Fiche Synthèse : Difficultés rencontrées & Suggestions              */
  /* ------------------------------------------------------------------ */
  function ensureFicheField(key) {
    const id = key === 'difficultes' ? 'syntheseDifficultes' : 'syntheseSuggestions';
    const existing = document.getElementById(id);
    if (existing) return existing;
    if (key === 'difficultes') return null;
    const container = document.querySelector('.synthese-difficulties');
    if (!container) return null;
    const label = document.createElement('div');
    label.textContent = 'Suggestions';
    label.style.cssText = 'font-weight:700;margin-top:6px;font-size:11px';
    const textarea = document.createElement('textarea');
    textarea.id = 'syntheseSuggestions';
    textarea.rows = 3;
    textarea.setAttribute('aria-label', 'Suggestions');
    textarea.placeholder = 'Suggestions';
    textarea.style.cssText = 'width:100%;padding:4px;border:1px dotted #333;resize:vertical';
    container.appendChild(label);
    container.appendChild(textarea);
    return textarea;
  }

  async function persistFicheSynthese(snap, term, values) {
    let cls = {};
    try {
      const { data, error } = await supabase
        .from('classes').select('id,school_id,year').eq('id', snap.classId).limit(1);
      if (!error && Array.isArray(data) && data[0]) cls = data[0];
    } catch (error) { /* infos facultatives */ }
    const profile = (state && (state.realProfile || state.profile)) || {};
    const schoolId = cls.school_id || cls.ecole_id || profile.school_id || profile.ecole_id || null;
    const valOf = (selector, fallback) => {
      const el = document.querySelector(selector);
      if (el && el.value != null) return el.value;
      return fallback != null ? fallback : '';
    };
    const parseOpt = value => {
      if (value == null || String(value).trim() === '') return null;
      const num = Number(String(value).replace(',', '.'));
      return Number.isFinite(num) ? num : null;
    };
    const pai = snap.pai || {};
    const discipline = String(valOf('#paiDiscipline', pai.discipline) || '').trim();
    const tauxDepart = parseOpt(valOf('#paiTaux', pai.tauxDepart));
    const tauxTrimestre = parseOpt(valOf('#paiTauxTrim', pai.tauxTrimestre));
    const decision = valOf('#paiDecision', pai.decision || 'Poursuivre') || 'Poursuivre';
    const difficultes = values.difficultes != null ? values.difficultes : String(valOf('#syntheseDifficultes', '') || '');
    const suggestions = values.suggestions != null ? values.suggestions : String(valOf('#syntheseSuggestions', '') || '');
    const ecart = tauxDepart != null && tauxTrimestre != null
      ? Math.round((tauxTrimestre - tauxDepart) * 100) / 100
      : null;
    const record = {
      classe_id: snap.classId,
      ecole_id: schoolId,
      trimestre: term,
      discipline,
      taux_depart: tauxDepart,
      taux_trimestre: tauxTrimestre,
      ecart,
      decision,
      difficultes,
      suggestions
    };
    const { data: existing, error: lookupError } = await supabase
      .from('pai').select('classe_id,trimestre')
      .eq('classe_id', snap.classId).eq('trimestre', term).limit(1);
    if (lookupError) throw lookupError;
    if (existing && existing.length) {
      const { error } = await supabase
        .from('pai').update(record)
        .eq('classe_id', snap.classId).eq('trimestre', term);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('pai').insert(record);
      if (error) throw error;
    }
    // Sauvegarde locale alignée sur le helper PAI (même clé que pai.js).
    try {
      const years = Array.from(new Set([cls.year, state && state.activeSchoolYear, snap.year]
        .filter(Boolean).map(String)));
      if (!years.length) years.push('');
      const backup = { ...record, local_saved_at: new Date().toISOString() };
      years.forEach(year => {
        const key = `pai-v2-${encodeURIComponent(String(schoolId || ''))}-${encodeURIComponent(String(snap.classId || ''))}-T${encodeURIComponent(String(term || ''))}-${encodeURIComponent(String(year || ''))}`;
        localStorage.setItem(key, JSON.stringify(backup));
      });
    } catch (error) { /* stockage local indisponible */ }
    const statusEl = document.querySelector('#paiSaveStatus');
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.style.background = '#dcfce7';
      statusEl.style.color = '#166534';
      statusEl.textContent = 'PAI enregistré et mis à jour sur la fiche synthèse';
    }
    return record;
  }

  async function handleFicheNoteCommand(raw, ctx) {
    const cmd = parseFicheNoteCommand(raw);
    if (!cmd) return false;
    const role = getRoleKey();
    if (role !== 'titulaire' || !ctx || typeof ctx.getSnapshot !== 'function') {
      addMessage('assistant', 'Cette commande concerne la Fiche Synthèse du Titulaire. Ouvrez votre classe puis redemandez-moi.');
      return true;
    }
    const labelFor = field => (field === 'suggestions' ? 'les suggestions' : field === 'both' ? 'les difficultés et suggestions' : 'les difficultés');
    if (!cmd.text) {
      addMessage('assistant', `Quel texte voulez-vous ajouter dans ${labelFor(cmd.field)} de la Fiche Synthèse ?\nExemple : « Ajoute dans les difficultés : lecture et calcul ».`);
      return true;
    }
    let snap = null;
    try { snap = await ctx.getSnapshot(); } catch (error) {
      addMessage('assistant', `❌ Impossible de lire votre classe : ${error?.message || error}`);
      return true;
    }
    if (!snap || !snap.ready) {
      addMessage('assistant', (snap && snap.message) || 'Aucune classe chargée pour le moment.');
      return true;
    }
    const term = Number(snap.term) || 1;
    // Ouvrir la Fiche Synthèse si elle n'est pas déjà affichée.
    if (!document.querySelector('#syntheseDifficultes')) {
      try {
        if (typeof ctx.openView === 'function') await ctx.openView('synthese');
        else {
          const nav = document.querySelector('.role-nav .nav-item[data-view="synthese"]');
          if (nav) { nav.click(); await wait(600); }
        }
      } catch (error) { /* on retente via waitFor */ }
    }
    await waitFor(() => document.querySelector('#syntheseDifficultes') || document.querySelector('#synthTerm'), 5000);
    const termSelect = document.querySelector('#synthTerm');
    if (termSelect && String(termSelect.value) !== String(term)) {
      termSelect.value = String(term);
      termSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(500);
      await waitFor(() => document.querySelector('#syntheseDifficultes'), 5000);
    }
    const keys = cmd.field === 'both' ? ['difficultes', 'suggestions'] : [cmd.field];
    const original = {};
    const values = {};
    keys.forEach(key => {
      const el = ensureFicheField(key);
      if (!el) return;
      const before = el.value || '';
      original[key] = before;
      const after = appendFicheText(before, cmd.text);
      el.value = after;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      values[key] = after;
    });
    if (!Object.keys(values).length) {
      addMessage('assistant', '❌ Impossible d’afficher les champs de la Fiche Synthèse. Ouvrez « Fiche Synthèse » puis redemandez-moi.');
      return true;
    }
    const lines = [`📝 Fiche Synthèse — ${snap.className} — Trimestre ${term}`];
    if (values.difficultes != null) {
      lines.push(`• Difficultés rencontrées : « ${values.difficultes} »`);
    }
    if (values.suggestions != null) {
      lines.push(`• Suggestions : « ${values.suggestions} »`);
    }
    lines.push('Vérifiez le texte puis enregistrez la Fiche Synthèse.');
    const confirm = makeAction('✅ Enregistrer la Fiche Synthèse', 'is-confirm', async () => {
      setBusy(true);
      try {
        Object.keys(values).forEach(key => {
          const el = ensureFicheField(key);
          if (el && el.value !== values[key]) el.value = values[key];
        });
        await persistFicheSynthese(snap, term, values);
        addMessage('assistant', `✅ Fiche Synthèse enregistrée dans Supabase — ${snap.className} — Trimestre ${term}.`);
        if (typeof showToast === 'function') showToast('✅ Fiche Synthèse enregistrée par l’assistant.');
      } catch (error) {
        addMessage('assistant', `❌ Enregistrement impossible : ${error?.message || error}`);
      } finally {
        setBusy(false);
      }
    });
    const cancel = makeAction('❌ Annuler', 'is-cancel', () => {
      Object.keys(original).forEach(key => {
        const el = ensureFicheField(key);
        if (!el) return;
        el.value = original[key];
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      addMessage('assistant', 'Action annulée. La Fiche Synthèse n’a pas été modifiée.');
    });
    addMessage('assistant', lines.join('\n'), [confirm, cancel]);
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Synoptique prêt ? (Directeur / Encadreur / Chef CEB)                */
  /* ------------------------------------------------------------------ */
  async function fetchTermNotesForClassIds(classIds, studentIds, term) {
    const attempts = [
      () => supabase.from('notes').select('*').in('classe_id', classIds).eq('trimestre', term),
      () => supabase.from('notes').select('*').in('classe_id', classIds),
      () => supabase.from('notes').select('*').in('eleve_id', studentIds),
      () => supabase.from('notes').select('*').in('student_id', studentIds)
    ];
    let rows = [];
    for (const run of attempts) {
      try {
        const res = await run();
        if (res && !res.error && Array.isArray(res.data)) {
          rows = res.data;
          if (rows.length) break;
        }
      } catch (error) { /* essai suivant */ }
    }
    const normalized = rows.map(normalizeNoteRow).filter(Boolean);
    const hasTerm = normalized.some(row => row.term != null && Number.isFinite(row.term));
    return hasTerm ? normalized.filter(row => Number(row.term) === Number(term)) : normalized;
  }

  async function answerSynopticReadiness(q, role) {
    const qNorm = normalizeText(q);
    const term = currentTrimesterFromQuestion(qNorm);
    const profile = (state && (state.realProfile || state.profile)) || {};
    let schoolId = '';
    let scopeLabel = 'Toute la CEB de Bagré';
    if (role === 'directeur') {
      schoolId = String(profile.school_id || profile.ecole_id || '');
      scopeLabel = profile.ecole_nom || 'Votre école';
      if (!schoolId) { addMessage('assistant', 'Votre compte n’est rattaché à aucune école.'); return; }
    } else {
      const resolved = await resolveSchoolIdInQuestion(qNorm);
      if (!/(?:ceb|toutes les ecoles|toutes les classes)/.test(qNorm) && resolved.schoolId) {
        schoolId = String(resolved.schoolId);
        scopeLabel = resolved.schoolName || 'École';
      }
    }
    try {
      let classQuery = supabase.from('classes').select('id,name,nom,level,school_id');
      if (schoolId) classQuery = classQuery.eq('school_id', schoolId);
      let classRes = await classQuery;
      if (classRes.error) {
        let retry = supabase.from('classes').select('*');
        if (schoolId) retry = retry.eq('school_id', schoolId);
        classRes = await retry;
      }
      if (classRes.error) throw classRes.error;
      const rawClasses = classRes.data || [];
      const year = String((state && state.activeSchoolYear) || '');
      const yearClasses = year ? rawClasses.filter(cls => !cls.year || String(cls.year) === year) : rawClasses;
      const classList = yearClasses.length ? yearClasses : rawClasses;
      if (!classList.length) {
        addMessage('assistant', `Aucune classe trouvée pour ${scopeLabel}.`);
        return;
      }
      const classIds = classList.map(cls => String(cls.id));
      let studentRes = await supabase.from('students').select('id,class_id,status,statut').in('class_id', classIds);
      if (studentRes.error) studentRes = await supabase.from('students').select('*').in('class_id', classIds);
      if (studentRes.error) throw studentRes.error;
      const students = studentRes.data || [];
      const studentIds = students.map(st => String(st.id));
      let subjectRes = await supabase.from('matieres').select('id,class_id,nom,name,bareme').in('class_id', classIds);
      if (subjectRes.error) subjectRes = await supabase.from('matieres').select('*').in('class_id', classIds);
      if (subjectRes.error) throw subjectRes.error;
      const subjects = subjectRes.data || [];
      const schoolNames = new Map();
      try {
        const { data: schools } = await supabase.from('schools').select('id,name');
        (schools || []).forEach(school => schoolNames.set(String(school.id), String(school.name || 'École')));
      } catch (error) { /* noms facultatifs */ }
      const notes = studentIds.length ? await fetchTermNotesForClassIds(classIds, studentIds, term) : [];
      const noteKeys = new Set(notes
        .filter(row => row.value != null && String(row.value).trim() !== '')
        .map(row => `${row.studentId}:${row.subjectId}`));
      const activeStudents = students.filter(st => String(st.class_id || '') && !isAbandonStatus(st.status != null ? st.status : st.statut));
      const results = classList.map(cls => {
        const cid = String(cls.id);
        const clsStudents = activeStudents.filter(st => String(st.class_id || '') === cid);
        const clsSubjects = subjects.filter(sub => String(sub.class_id || '') === cid);
        let filled = 0;
        let missingStudents = 0;
        clsStudents.forEach(st => {
          let missing = 0;
          clsSubjects.forEach(sub => {
            if (noteKeys.has(`${st.id}:${sub.id}`)) filled += 1;
            else missing += 1;
          });
          if (missing > 0) missingStudents += 1;
        });
        const expected = clsStudents.length * clsSubjects.length;
        const rate = expected > 0 ? Math.round((filled / expected) * 100) : 0;
        return {
          schoolName: schoolNames.get(String(cls.school_id || '')) || '',
          name: String(cls.name || cls.nom || cls.level || 'Classe').trim(),
          rate,
          filled,
          expected,
          complete: expected > 0 && filled >= expected,
          students: clsStudents.length,
          subjects: clsSubjects.length,
          missingStudents
        };
      });
      const incomplete = results.filter(item => !item.complete);
      const completeCount = results.length - incomplete.length;
      const lines = [`📊 Synoptique — Trimestre ${term} — ${scopeLabel}`];
      if (!incomplete.length) {
        lines.push(`✅ Toutes les classes ont rempli les notes : le tableau synoptique est prêt (${completeCount}/${results.length} classes 100% complètes ✅).`);
      } else {
        lines.push(`⚠️ Le tableau synoptique n’est pas encore prêt : ${completeCount}/${results.length} classe(s) 100% complètes ✅, ${incomplete.length} incomplète(s).`);
      }
      const multiSchool = new Set(results.map(item => item.schoolName).filter(Boolean)).size > 1;
      results.sort((a, b) => (a.schoolName || '').localeCompare(b.schoolName || '', 'fr') || a.name.localeCompare(b.name, 'fr'));
      results.forEach(item => {
        const label = `${multiSchool && item.schoolName ? `${item.schoolName} — ` : ''}${item.name}`;
        if (item.complete) {
          lines.push(`✅ ${label} : 100% complètes ✅ (${item.filled}/${item.expected} notes)`);
        } else if (!item.expected) {
          lines.push(`⚠️ ${label} : aucune note attendue (${item.students} élève(s), ${item.subjects} matière(s))`);
        } else {
          lines.push(`⚠️ ${label} : ${item.rate}% (${item.filled}/${item.expected} notes) — ${item.missingStudents} élève(s) avec note(s) manquante(s)`);
        }
      });
      addMessage('assistant', lines.join('\n'));
    } catch (error) {
      addMessage('assistant', `❌ Impossible de vérifier les notes : ${error?.message || error}`);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Mutuelle de la CEB                                                  */
  /* ------------------------------------------------------------------ */
  async function refreshMutuelleActive() {
    try {
      const mctx = window.__bagreMutuelleContext;
      if (mctx && typeof mctx.isActive === 'function' && mctx.isActive() && typeof mctx.refresh === 'function') {
        await mctx.refresh();
      }
    } catch (error) { /* ignore */ }
  }

  async function loadMutuelleState() {
    const profile = (state && (state.realProfile || state.profile)) || {};
    const currentId = String((state && state.user && state.user.id) || profile.id || '');
    const activeYearRaw = (state && state.activeSchoolYear) || '';
    let startYear = 0;
    const yearMatch = String(activeYearRaw).match(/(\d{4})/);
    if (yearMatch) startYear = parseInt(yearMatch[1], 10);
    if (!startYear) {
      const now = new Date();
      startYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
    }
    const yearLabel = activeYearRaw || `${startYear}-${startYear + 1}`;
    const [cotRes, opsRes, profRes] = await Promise.all([
      supabase.from('mutuelle_cotisations').select('*'),
      supabase.from('mutuelle_operations').select('*'),
      supabase.from('profiles').select('id,full_name,nom,prenom,school_id,ecole_id,ecole_nom,structure,role')
    ]);
    if (cotRes.error || opsRes.error) {
      throw new Error('Base Mutuelle incomplète. Vérifiez la migration supabase/migrations/012_mutuelle.sql.');
    }
    let roleMutuelle = String(profile.role_mutuelle || '').toLowerCase();
    try {
      const roleRes = await supabase.from('profiles').select('role_mutuelle').eq('id', currentId).maybeSingle();
      if (!roleRes.error && roleRes.data) roleMutuelle = String(roleRes.data.role_mutuelle || roleMutuelle).toLowerCase();
    } catch (error) { /* colonne absente : rôle local */ }
    const isMainAdmin = String(profile.role || '').toLowerCase() === 'super_admin'
      || String((state && state.authenticatedAppRole) || '').toLowerCase() === 'super_admin';
    const isBureau = !isMainAdmin && (roleMutuelle === 'president' || roleMutuelle === 'tresorier');
    const startISO = `${startYear}-10-01`;
    const endISO = `${startYear + 1}-09-30`;
    const inRange = value => {
      const date = String(value || '').slice(0, 10);
      return !!date && date >= startISO && date <= endISO;
    };
    const amountOf = (row, fallback = 0) => {
      const raw = Number(row && (row.montant ?? row.amount ?? fallback));
      return Number.isFinite(raw) && raw > 0 ? raw : fallback;
    };
    const isCurrentYearCot = row => {
      const year = row && row.annee_scolaire;
      if (year == null || year === '') return true;
      return String(year) === String(yearLabel);
    };
    const cots = cotRes.data || [];
    const ops = opsRes.data || [];
    const profiles = profRes.data || [];
    const paidSet = new Set(cots.filter(isCurrentYearCot).map(row => String(row.profile_id || '')).filter(Boolean));
    const periodCots = cots.filter(row => isCurrentYearCot(row) || inRange(row.date_paiement));
    const periodOps = ops.filter(row => inRange(row.date_operation));
    const cotTotal = periodCots.reduce((sum, row) => sum + amountOf(row, 3000), 0);
    const donRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'don');
    const depRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'depense');
    const donsTotal = donRows.reduce((sum, row) => sum + amountOf(row), 0);
    const depTotal = depRows.reduce((sum, row) => sum + amountOf(row), 0);
    const solde = cotTotal + donsTotal - depTotal;
    const categories = {
      Mariage: { count: 0, amount: 0 },
      'Baptême': { count: 0, amount: 0 },
      'Décès': { count: 0, amount: 0 },
      'Maladie / Autre dépense': { count: 0, amount: 0 }
    };
    depRows.forEach(row => {
      const rawCat = normalizeText(row.categorie || '');
      let cat = 'Maladie / Autre dépense';
      Object.keys(categories).forEach(key => {
        if (normalizeText(key) === rawCat) cat = key;
      });
      categories[cat].count += 1;
      categories[cat].amount += amountOf(row);
    });
    return {
      profile, currentId, yearLabel, isBureau, roleMutuelle, profiles, cots, ops, paidSet,
      cotTotal, donsTotal, depTotal, solde, categories,
      myPaid: paidSet.has(currentId),
      myName: profileDisplayName(profile) || 'Moi'
    };
  }

  function buildMutuelleSummary(mstate) {
    const lines = [
      `🤝 Mutuelle de la CEB — ${mstate.yearLabel}`,
      `• Cotisations encaissées : ${formatFCFA(mstate.cotTotal)}`,
      `• Dons : ${formatFCFA(mstate.donsTotal)}`,
      `• Dépenses : ${formatFCFA(mstate.depTotal)}`,
      `• Solde restant en caisse : ${formatFCFA(mstate.solde)}`,
      `• Cotisants à jour : ${mstate.paidSet.size}`,
      `• Mariages salués : ${mstate.categories.Mariage.count} · Baptêmes : ${mstate.categories['Baptême'].count} · Décès : ${mstate.categories['Décès'].count}`
    ];
    if (!mstate.isBureau) {
      lines.push('');
      lines.push(`👤 Ma cotisation annuelle (3 000 FCFA) : ${mstate.myPaid ? 'À jour ✅' : 'Non encore enregistrée ❌'}`);
      lines.push('🔒 Les actions d’encaissement sont réservées au Président(e) et au Trésorier(ère) de la Mutuelle.');
    }
    return lines.join('\n');
  }

  async function loadSchoolsList() {
    try {
      const { data } = await supabase.from('schools').select('id,name').order('name');
      return data || [];
    } catch (error) {
      return [];
    }
  }

  function parseAmountFCFA(rawText, fallback = NaN) {
    const clean = String(rawText || '').replace(/\u00a0/g, ' ');
    const m = clean.match(/(\d[\d\s.,]*)\s*(?:fcfa|f\s*cfa|francs?|f)\b/i)
      || clean.match(/(?:montant(?:\s+de)?|somme(?:\s+de)?|de)\s+(\d[\d\s.,]*)/i)
      || clean.match(/(\d[\d\s.,]*)/);
    if (!m) return fallback;
    const digits = String(m[1]).replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
    const amount = Number(digits);
    return Number.isFinite(amount) && amount > 0 ? amount : fallback;
  }

  function escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function splitMemberAndSchool(rawPhrase, schools) {
    let phrase = normalizeText(rawPhrase)
      .replace(/\b(?:aujourd hui|ce jour|maintenant|stp|svp|merci)\b.*$/, '')
      .trim();
    let school = null;
    if (Array.isArray(schools) && schools.length) {
      const sorted = schools.slice().sort((a, b) => String(b.name || '').length - String(a.name || '').length);
      for (const item of sorted) {
        const tokens = normalizeText(item.name).split(/\s+/).filter(token => token && token !== 'ecole');
        if (!tokens.length) continue;
        const pattern = tokens.map(escapeRegex).join('\\s+');
        const regex = new RegExp(`(?:\\b(?:de|du|d|a|au|aux|pour)\\s+)?(?:\\bl\\s+|\\ble\\s+|\\bla\\s+)?(?:\\becole\\s+)?${pattern}\\b`, 'g');
        if (!regex.test(phrase)) continue;
        phrase = phrase.replace(regex, ' ').replace(/\s+/g, ' ').trim();
        school = item;
        break;
      }
    }
    const nameQuery = phrase.replace(/^(?:(?:de|du|d|a|au|pour|avec|l|le|la|ecole)\s+)+/, '').trim();
    return { nameQuery, school };
  }

  function buildCotisationPayload(member, amount, school, mstate) {
    return {
      profile_id: member.id,
      agent_name: profileDisplayName(member),
      school_id: (school && school.id) || member.school_id || member.ecole_id || null,
      school_name: (school && school.name) || member.ecole_nom || member.structure || '',
      montant: amount,
      date_paiement: todayISO(),
      annee_scolaire: mstate.yearLabel,
      recorded_by: mstate.currentId || null
    };
  }

  async function insertCotisation(member, amount, school, mstate) {
    const payload = buildCotisationPayload(member, amount, school, mstate);
    let { error } = await supabase.from('mutuelle_cotisations').insert(payload);
    if (error && /recorded_by|column/i.test(error.message || '')) {
      const fallback = { ...payload };
      delete fallback.recorded_by;
      ({ error } = await supabase.from('mutuelle_cotisations').insert(fallback));
    }
    if (error) throw error;
    await refreshMutuelleActive();
  }

  async function confirmCotisation(member, amount, school, mstate) {
    const memberName = profileDisplayName(member);
    await showGenericConfirmation(
      `Confirmer : encaisser la cotisation de ${memberName} ?\nMontant : ${formatFCFA(amount)}${school ? ` — école : ${school.name}` : ''} — date du jour : ${todayFR()} — année ${mstate.yearLabel}.`,
      async () => {
        await insertCotisation(member, amount, school, mstate);
        addMessage('assistant', `✅ Cotisation de ${formatFCFA(amount)} encaissée pour ${memberName}${school ? ` (${school.name})` : ''} (${todayFR()}).`);
      }
    );
  }

  async function handleMutuelle(q, raw) {
    if (!isMutuelleTopic(q)) return false;
    let mstate;
    try {
      mstate = await loadMutuelleState();
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire la Mutuelle : ${error?.message || error}`);
      return true;
    }

    const wantsOpenOnly = /^(?:ouvre|ouvrir|affiche|afficher|montre|montrer|presente|presenter|va sur|va dans|emmene|amene)\b/.test(q)
      && !/combien|quel|quelle|est ce que|qui /.test(q);
    if (wantsOpenOnly && !/encaisse|cotisation|salue|mariage|bapteme|deces/.test(q)) {
      const opened = await openRoleView('mutuelle');
      addMessage('assistant', opened ? '✅ J’ai ouvert la 🤝 Mutuelle de la CEB.' : 'La Mutuelle n’est pas accessible depuis cet espace.');
      return true;
    }

    // --- Action : encaisser une cotisation / un montant pour un membre (bureau seulement)
    const directEncaisse = /\b(?:encaisse|encaisser|encaissez)\b/.test(q);
    const payIntent = (directEncaisse
      || /(?:enregistre|enregistrer|enregistrez|marque|marquer|marquez|valide|valider|validez)\s+(?:la\s+|une\s+)?cotisation/.test(q))
      && !/combien|quel|quelle|est ce que|ma cotisation/.test(q);
    if (payIntent) {
      if (!mstate.isBureau) {
        addMessage('assistant', '🔒 Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
        return true;
      }
      let amount = 3000;
      let memberQuery = '';
      let school = null;
      if (directEncaisse) {
        const parsedAmount = parseAmountFCFA(raw, NaN);
        if (Number.isFinite(parsedAmount) && parsedAmount > 0) amount = parsedAmount;
        const schools = await loadSchoolsList();
        const pourMatch = raw.match(/\bpour\s+(.+)$/i);
        const phraseRaw = pourMatch ? pourMatch[1] : raw
          .replace(/\b(?:encaisse|encaisser|encaissez)\b/i, ' ')
          .replace(/\d[\d\s.,]*/g, ' ')
          .replace(/\b(?:fcfa|f\s*cfa|francs?|f)\b/gi, ' ')
          .replace(/\b(?:la\s+|une\s+)?cotisation(?:\s+annuelle)?\b/gi, ' ')
          .trim();
        const split = splitMemberAndSchool(phraseRaw, schools);
        memberQuery = split.nameQuery;
        school = split.school;
      } else {
        const mName = raw.match(/cotisation\s+(?:de\s+|pour\s+|du\s+|d['’]\s*|d\s+)?(.+)$/i);
        memberQuery = cleanIntentName(mName ? mName[1] : '');
        memberQuery = memberQuery.replace(/\b(?:pour|annee|scolaire|aujourd hui|ce jour|stp|svp|merci)\b.*$/g, '').trim();
      }
      const unpaid = mstate.profiles.filter(profile => !mstate.paidSet.has(String(profile.id)) && String(profile.role || '').toLowerCase() !== 'super_admin');
      const proposePay = profiles => {
        const choices = profiles.slice(0, 12).map(profile => makeAction(profileDisplayName(profile), '', async () => {
          await confirmCotisation(profile, amount, school, mstate);
        }));
        addMessage('assistant', 'Quel agent voulez-vous encaisser ? Choisissez :', choices);
      };
      if (memberQuery) {
        let matches = matchMembersByName(mstate.profiles, memberQuery);
        if (school && matches.length > 1) {
          const filtered = matches.filter(profile => String(profile.school_id || profile.ecole_id || '') === String(school.id)
            || normalizeText(profile.ecole_nom || profile.structure || '').includes(normalizeText(school.name)));
          if (filtered.length) matches = filtered;
        }
        if (!matches.length) {
          addMessage('assistant', `Aucun agent ne correspond à « ${memberQuery} »${school ? ` (${school.name})` : ''}. Vérifiez le nom ou choisissez dans la liste.`);
          return true;
        }
        if (matches.length > 1) {
          proposePay(matches);
          return true;
        }
        const member = matches[0];
        if (mstate.paidSet.has(String(member.id))) {
          addMessage('assistant', `ℹ️ La cotisation de ${profileDisplayName(member)} est déjà à jour pour ${mstate.yearLabel}.`);
          return true;
        }
        await confirmCotisation(member, amount, school, mstate);
        return true;
      }
      if (!unpaid.length) {
        addMessage('assistant', `Tous les agents sont déjà à jour pour ${mstate.yearLabel}.`);
        return true;
      }
      addMessage('assistant', 'Précisez le nom de l’agent à encaisser (ex. « Encaisse 3000 FCFA pour [Nom Prénom] »).');
      proposePay(unpaid);
      return true;
    }

    // --- Action : enregistrer un don (bureau seulement)
    const donIntent = /\bdons?\b/.test(q)
      && /\b(?:enregistre[rz]?|enregistrer|ajoute[rz]?|ajouter|note[rz]?|noter|declare[rz]?|declarer|saisi[rs]?|saisir)\b/.test(q)
      && !/combien|quel|quelle|liste|total|historique/.test(q);
    if (donIntent) {
      if (!mstate.isBureau) {
        addMessage('assistant', '🔒 Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
        return true;
      }
      const amount = parseAmountFCFA(raw, NaN);
      if (!Number.isFinite(amount) || amount <= 0) {
        addMessage('assistant', 'Quel montant en FCFA voulez-vous enregistrer pour ce don ? Exemple : « Enregistre un don de 10 000 FCFA ».');
        return true;
      }
      const pourM = raw.match(/\b(?:pour|par)\s+(.+)$/i);
      let donorName = '';
      let donorProfile = null;
      if (pourM) {
        const rawPhrase = pourM[1].replace(/\b(?:aujourd['’]hui|ce jour|maintenant|stp|svp|merci)\b.*$/i, '').replace(/[.!?]+$/g, '').trim();
        if (rawPhrase) {
          const schools = await loadSchoolsList();
          const split = splitMemberAndSchool(rawPhrase, schools);
          donorName = split.nameQuery || rawPhrase;
          const matches = matchMembersByName(mstate.profiles, donorName);
          if (matches.length === 1) { donorProfile = matches[0]; donorName = profileDisplayName(matches[0]); }
        }
      }
      await showGenericConfirmation(
        `Confirmer : enregistrer un don de ${formatFCFA(amount)}${donorName ? ` pour ${donorName}` : ''} — date du jour : ${todayFR()} — année ${mstate.yearLabel} ?`,
        async () => {
          const profile = mstate.profile || {};
          const schoolId = (donorProfile && (donorProfile.school_id || donorProfile.ecole_id)) || profile.school_id || profile.ecole_id || null;
          const schoolName = (donorProfile && (donorProfile.ecole_nom || donorProfile.structure)) || profile.ecole_nom || profile.structure || 'CEB de Bagré';
          const payload = {
            type_operation: 'don',
            categorie: 'Don',
            school_id: schoolId,
            school_name: schoolName,
            member_name: donorName || '',
            montant: amount,
            date_operation: todayISO(),
            note: '',
            annee_scolaire: mstate.yearLabel,
            recorded_by: mstate.currentId || null
          };
          let { error } = await supabase.from('mutuelle_operations').insert(payload);
          if (error && /recorded_by|annee_scolaire|column/i.test(error.message || '')) {
            const fallback = { ...payload };
            delete fallback.recorded_by;
            delete fallback.annee_scolaire;
            ({ error } = await supabase.from('mutuelle_operations').insert(fallback));
          }
          if (error) throw error;
          await refreshMutuelleActive();
          addMessage('assistant', `✅ Don de ${formatFCFA(amount)} enregistré${donorName ? ` pour ${donorName}` : ''} (${todayFR()}).`);
        }
      );
      return true;
    }

    // --- Action : saluer un mariage / baptême / décès (bureau seulement)
    const category = /\bmariage\b/.test(q) ? 'Mariage'
      : /\bbapteme\b/.test(q) ? 'Baptême'
        : /\bdeces\b/.test(q) ? 'Décès'
          : '';
    const salueIntent = /\b(?:salue|saluer|saluez|salues)\b/.test(q)
      || /\b(?:enregistre|enregistrer|enregistrez)\s+(?:un|une)?\s*(?:evenement|mariage|bapteme|deces)/.test(q);
    if (category && salueIntent && !/combien|quel|quelle|nombre/.test(q)) {
      if (!mstate.isBureau) {
        addMessage('assistant', '🔒 Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
        return true;
      }
      const cleanRaw = raw.replace(/\u00a0/g, ' ');
      const amountMatch = cleanRaw.match(/(\d[\d\s.,]*)\s*(?:fcfa|f\s*cfa|francs?|f)\b/i)
        || cleanRaw.match(/(?:de|montant(?:\s+de)?|somme(?:\s+de)?)\s+(\d[\d\s.,]*)/i);
      let amount = NaN;
      if (amountMatch) {
        const digits = String(amountMatch[1]).replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
        amount = Number(digits);
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        addMessage('assistant', `Quel montant en FCFA voulez-vous verser pour ce ${category.toLowerCase()} ? Exemple : « Salue un ${category.toLowerCase()} de 5 000 FCFA pour [Nom] ».`);
        return true;
      }
      const mPour = raw.match(/\bpour\s+(?:le\s+|la\s+|l['’])?(.+)$/i);
      let memberNameRaw = mPour ? mPour[1] : '';
      memberNameRaw = memberNameRaw
        .replace(/\b(?:aujourd['’]hui|ce jour|maintenant|stp|svp|merci)\b.*$/i, '')
        .replace(/[.!?]+$/g, '')
        .trim();
      if (!memberNameRaw) {
        addMessage('assistant', `Pour quel membre voulez-vous saluer ce ${category.toLowerCase()} (${formatFCFA(amount)}) ? Précisez le nom.`);
        return true;
      }
      const schools = await loadSchoolsList();
      const split = splitMemberAndSchool(memberNameRaw, schools);
      const memberQuery = split.nameQuery || memberNameRaw;
      const school = split.school;
      let matches = matchMembersByName(mstate.profiles, memberQuery);
      if (school && matches.length > 1) {
        const filtered = matches.filter(profile => String(profile.school_id || profile.ecole_id || '') === String(school.id));
        if (filtered.length) matches = filtered;
      }
      const memberProfile = matches.length === 1 ? matches[0] : null;
      if (matches.length > 1) {
        const choices = matches.slice(0, 10).map(profile => makeAction(profileDisplayName(profile), '', async () => {
          await showEventConfirmation(profileDisplayName(profile), profile, category, amount, mstate, school);
        }));
        addMessage('assistant', `Plusieurs membres correspondent à « ${memberQuery} ». Choisissez :`, choices);
        return true;
      }
      const canonicalName = memberProfile ? profileDisplayName(memberProfile) : memberQuery;
      await showEventConfirmation(canonicalName, memberProfile, category, amount, mstate, school);
      return true;
    }

    // --- Questions Mutuelle (lecture, sans noms pour les membres simples)
    if (/ma cotisation|je suis a jour|ma situation|mon statut|mon paiement/.test(q)) {
      addMessage('assistant', `👤 ${mstate.myName} — cotisation annuelle (3 000 FCFA) : ${mstate.myPaid ? 'À jour ✅' : 'Non encore enregistrée ❌'} pour ${mstate.yearLabel}.`);
      return true;
    }
    if (/\b(?:solde|caisse)\b/.test(q)) {
      addMessage(
        'assistant',
        `💰 Solde restant en caisse (${mstate.yearLabel}) : ${formatFCFA(mstate.solde)}\n`
        + `Cotisations ${formatFCFA(mstate.cotTotal)} + Dons ${formatFCFA(mstate.donsTotal)} − Dépenses ${formatFCFA(mstate.depTotal)}.`
      );
      return true;
    }
    if (/\b(?:mariages?|baptemes?|deces)\b/.test(q)) {
      addMessage(
        'assistant',
        `💐 Événements salués (${mstate.yearLabel})\n`
        + `• Mariages : ${mstate.categories.Mariage.count} (${formatFCFA(mstate.categories.Mariage.amount)})\n`
        + `• Baptêmes : ${mstate.categories['Baptême'].count} (${formatFCFA(mstate.categories['Baptême'].amount)})\n`
        + `• Décès : ${mstate.categories['Décès'].count} (${formatFCFA(mstate.categories['Décès'].amount)})`
      );
      return true;
    }
    if (/\bcollect|combien.*(?:cotisation|mutuelle|encaisse|percu|recu)|montant.*collecte/.test(q)) {
      addMessage(
        'assistant',
        `🤝 Mutuelle de la CEB — ${mstate.yearLabel}\n`
        + `• Montant collecté (cotisations) : ${formatFCFA(mstate.cotTotal)}\n`
        + `• Dons : ${formatFCFA(mstate.donsTotal)}\n`
        + `• Cotisants à jour : ${mstate.paidSet.size}\n`
        + `• Solde restant en caisse : ${formatFCFA(mstate.solde)}`
      );
      return true;
    }
    addMessage('assistant', buildMutuelleSummary(mstate));
    return true;
  }

  async function showEventConfirmation(memberName, memberProfile, category, amount, mstate, school = null) {
    const dateLabel = todayFR();
    await showGenericConfirmation(
      `Confirmer : saluer un ${category.toLowerCase()} de ${formatFCFA(amount)} pour ${memberName}${school ? ` (${school.name})` : ''} — date du jour : ${dateLabel} — année ${mstate.yearLabel} ?`,
      async () => {
        const profile = mstate.profile || {};
        const schoolId = (school && school.id) || (memberProfile && (memberProfile.school_id || memberProfile.ecole_id))
          || profile.school_id || profile.ecole_id || null;
        const schoolName = (school && school.name) || (memberProfile && (memberProfile.ecole_nom || memberProfile.structure))
          || profile.ecole_nom || profile.structure || 'CEB de Bagré';
        const payload = {
          type_operation: 'depense',
          categorie: category,
          school_id: schoolId,
          school_name: schoolName,
          member_name: memberName,
          montant: amount,
          date_operation: todayISO(),
          note: '',
          annee_scolaire: mstate.yearLabel,
          recorded_by: mstate.currentId || null
        };
        let { error } = await supabase.from('mutuelle_operations').insert(payload);
        if (error && /recorded_by|annee_scolaire|column/i.test(error.message || '')) {
          const fallback = { ...payload };
          delete fallback.recorded_by;
          delete fallback.annee_scolaire;
          ({ error } = await supabase.from('mutuelle_operations').insert(fallback));
        }
        if (error) throw error;
        await refreshMutuelleActive();
        addMessage('assistant', `✅ ${category} salué : ${formatFCFA(amount)} pour ${memberName} (${dateLabel}).`);
      }
    );
  }

  /* ------------------------------------------------------------------ */
  /* Administrateur Principal — pilotage et actions 1 clic              */
  /* ------------------------------------------------------------------ */
  async function fetchAdminProfiles() {
    const columns = 'id,identifiant,full_name,nom,prenom,role,emploi,school_id,ecole_id,ecole_nom,structure,est_actif,statut,is_active,derniere_activite';
    let { data, error } = await supabase.from('profiles').select(columns).order('full_name');
    if (error) {
      const retry = await supabase.from('profiles').select('*');
      if (retry.error) throw retry.error;
      data = retry.data;
    }
    return data || [];
  }

  function currentAdminId() {
    const profile = (state && (state.realProfile || state.profile)) || {};
    return String((state && state.user && state.user.id) || profile.id || '');
  }

  function isAdminSuperRole(profile) {
    return String((profile && profile.role) || '').toLowerCase() === 'super_admin';
  }

  function isPendingAccount(profile) {
    if (!profile || isAdminSuperRole(profile)) return false;
    if (String(profile.id) === currentAdminId()) return false;
    return profile.est_actif === false || profile.est_actif === null || profile.est_actif === undefined;
  }

  function adminRoleName(profile) {
    const role = String((profile && profile.role) || '').toLowerCase();
    return ROLE_LABELS[role] || role || 'Compte';
  }

  async function refreshAdminView() {
    const actx = typeof window !== 'undefined' ? window.__bagreAdminContext : null;
    if (!actx) return;
    try {
      if (typeof actx.isActive === 'function' && !actx.isActive()) return;
      if (typeof actx.refresh === 'function') await actx.refresh();
    } catch (error) { /* ignore */ }
  }

  async function authorizeAdminProfile(profile) {
    await setProfileAccountActive(supabase, profile.id, true);
    invalidateTable('profiles');
  }

  async function authorizeAdminProfiles(list) {
    setBusy(true);
    const ok = [];
    const failed = [];
    try {
      for (const profile of list) {
        try {
          await authorizeAdminProfile(profile);
          ok.push(profileDisplayName(profile));
        } catch (error) {
          failed.push(`${profileDisplayName(profile)} (${error?.message || error})`);
        }
      }
      await refreshAdminView();
      if (ok.length) {
        addMessage('assistant', `✅ Accès autorisé pour : ${ok.join(', ')}.${failed.length ? `\n⚠️ Échec pour : ${failed.join(' · ')}` : ''}`);
        if (typeof showToast === 'function') showToast(`✅ ${ok.length} compte(s) autorisé(s).`);
      } else if (failed.length) {
        addMessage('assistant', `❌ Aucun compte autorisé : ${failed.join(' · ')}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function answerAdminPending() {
    try {
      const profiles = await fetchAdminProfiles();
      const pending = profiles.filter(isPendingAccount);
      if (!pending.length) {
        addMessage('assistant', '✅ Aucun compte en attente : tous les comptes sont autorisés.');
        return;
      }
      const lines = [`⏳ Comptes en attente d’autorisation : ${pending.length}`];
      pending.slice(0, 30).forEach(profile => {
        lines.push(`• ${profileDisplayName(profile)} — ${adminRoleName(profile)}${profileSchoolLabel(profile) ? ` — ${profileSchoolLabel(profile)}` : ''}${profile.identifiant ? ` (${profile.identifiant})` : ''}`);
      });
      if (pending.length > 30) lines.push(`… et ${pending.length - 30} autre(s).`);
      lines.push('Touchez « ✅ Autoriser » pour donner l’accès en 1 clic.');
      const actions = pending.slice(0, 12).map(profile => makeAction('✅ Autoriser', 'is-confirm', async () => {
        await authorizeAdminProfiles([profile]);
      }));
      actions.push(makeAction('✅ Autoriser tous les comptes en attente', 'is-confirm', async () => {
        await authorizeAdminProfiles(pending);
      }));
      addMessage('assistant', lines.join('\n'), actions);
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire les comptes : ${error?.message || error}`);
    }
  }

  async function answerAdminOnline() {
    try {
      const profiles = await fetchAdminProfiles();
      const now = Date.now();
      const activeAccounts = profiles.filter(profile => profile.est_actif === true);
      const online = profiles.filter(profile => {
        const time = Date.parse(profile.derniere_activite || '');
        return Number.isFinite(time) && (now - time) <= 15 * 60 * 1000;
      });
      const lines = [
        `🟢 Comptes actifs : ${activeAccounts.length} sur ${profiles.length}`,
        `👥 En ligne (dernière activité ≤ 15 min) : ${online.length}`
      ];
      activeAccounts.slice(0, 30).forEach(profile => {
        lines.push(`• Actif : ${profileDisplayName(profile)} — ${adminRoleName(profile)}${profileSchoolLabel(profile) ? ` — ${profileSchoolLabel(profile)}` : ''}`);
      });
      if (activeAccounts.length > 30) lines.push(`… et ${activeAccounts.length - 30} autre(s) actif(s).`);
      online.slice(0, 30).forEach(profile => {
        const minutes = Math.max(0, Math.round((now - Date.parse(profile.derniere_activite)) / 60000));
        lines.push(`• ${profileDisplayName(profile)} — ${adminRoleName(profile)}${profileSchoolLabel(profile) ? ` — ${profileSchoolLabel(profile)}` : ''} — il y a ${minutes} min`);
      });
      if (!online.length) lines.push('Aucun compte n’a été actif dans les 15 dernières minutes.');
      addMessage('assistant', lines.join('\n'));
    } catch (error) {
      addMessage('assistant', `❌ Impossible de lire les connexions : ${error?.message || error}`);
    }
  }

  function currentTrimesterFromQuestion(q) {
    const m = q.match(/\btrimestre\s*([123])\b/) || q.match(/\bt\s*([123])\b/);
    if (m) return parseInt(m[1], 10);
    const fromState = Number(state && (state.trimestre || state.activeTrimester || state.term));
    if (fromState >= 1 && fromState <= 3) return fromState;
    const month = new Date().getMonth();
    if (month === 8 || month === 9 || month === 10 || month === 11) return 1;
    if (month === 0 || month === 1 || month === 2) return 2;
    return 3;
  }

  async function fetchAdminNotesRows(term) {
    const attempts = [
      { cols: 'id,classe_id,eleve_id,note,trimestre', filter: true },
      { cols: 'id,classe_id,eleve_id,note', filter: false },
      { cols: 'id,classe_id,eleve_id', filter: false },
      { cols: '*', filter: false }
    ];
    for (const attempt of attempts) {
      try {
        const rows = [];
        for (let page = 0; page < 80; page++) {
          let query = supabase.from('notes').select(attempt.cols);
          if (attempt.filter) query = query.eq('trimestre', term);
          const { data, error } = await query.range(page * 1000, page * 1000 + 999);
          if (error) throw error;
          const batch = Array.isArray(data) ? data : [];
          rows.push(...batch);
          if (batch.length < 1000) break;
        }
        const hasTerm = rows.some(row => row && row.trimestre !== undefined && row.trimestre !== null);
        const filtered = (attempt.filter || !hasTerm)
          ? rows
          : rows.filter(row => Number(row.trimestre) === Number(term));
        return { rows: filtered, hasValue: attempt.cols === '*' || attempt.cols.includes('note') };
      } catch (error) { /* essai suivant */ }
    }
    return { rows: [], hasValue: false };
  }

  async function loadAdminNotesSummary(term) {
    const safeRows = async (table, columns, fallback = '*') => {
      let result = await supabase.from(table).select(columns);
      if (result.error && fallback) result = await supabase.from(table).select(fallback);
      if (result.error) throw result.error;
      return result.data || [];
    };
    const year = String((state && state.activeSchoolYear) || '');
    const [classesRaw, studentsRaw, subjectsRaw, schoolsRaw, notesRes] = await Promise.all([
      safeRows('classes', 'id,name,level,niveau,school_id,ecole_id,year'),
      safeRows('students', 'id,class_id,classe_id,status,statut'),
      safeRows('matieres', 'id,class_id'),
      safeRows('schools', 'id,name').catch(() => []),
      fetchAdminNotesRows(term)
    ]);
    const classYear = cls => String(cls.year || cls.annee_scolaire || '').trim();
    const yearClasses = year ? classesRaw.filter(cls => !classYear(cls) || classYear(cls) === year) : classesRaw;
    const classes = yearClasses.length ? yearClasses : classesRaw;
    const classById = new Map(classes.map(cls => [String(cls.id), cls]));
    const isInactive = status => {
      const raw = String(status || '').trim();
      if (!raw) return false;
      if (raw.toUpperCase() === 'A') return true;
      return /abandon|d[ée]c[ée]d|dece|deces|transf|archiv/i.test(raw);
    };
    const studentById = new Map();
    const studentsByClass = new Map();
    studentsRaw.forEach(student => {
      const classId = String(student.class_id || student.classe_id || '');
      const inactive = isInactive(student.status ?? student.statut);
      studentById.set(String(student.id), { classId, inactive });
      if (inactive || !classId || !classById.has(classId)) return;
      studentsByClass.set(classId, (studentsByClass.get(classId) || 0) + 1);
    });
    const subjectsByClass = new Map();
    subjectsRaw.forEach(subject => {
      const classId = String(subject.class_id || '');
      if (!classId) return;
      subjectsByClass.set(classId, (subjectsByClass.get(classId) || 0) + 1);
    });
    const notesByClass = new Map();
    const { rows, hasValue } = notesRes;
    rows.forEach(row => {
      if (!row) return;
      if (hasValue && (row.note === null || row.note === undefined || row.note === '')) return;
      const studentInfo = studentById.get(String(row.eleve_id || row.student_id || ''));
      const classId = String(row.classe_id || (studentInfo && studentInfo.classId) || '');
      if (!classId || !classById.has(classId)) return;
      notesByClass.set(classId, (notesByClass.get(classId) || 0) + 1);
    });
    const schoolNames = new Map();
    (schoolsRaw || []).forEach(school => {
      if (school && school.id) schoolNames.set(String(school.id), String(school.name || 'École').trim() || 'École');
    });
    const summaryMap = new Map();
    classes.forEach(cls => {
      const classId = String(cls.id);
      const schoolId = String(cls.school_id || cls.ecole_id || '');
      const key = schoolId || 'sans-ecole';
      if (!classById.has(classId)) return;
      if (!summaryMap.has(key)) {
        summaryMap.set(key, {
          id: key,
          name: schoolNames.get(schoolId) || (schoolId ? 'École non nommée' : 'Sans école'),
          classesCount: 0,
          students: 0,
          notes: 0,
          expected: 0
        });
      }
      const entry = summaryMap.get(key);
      const students = studentsByClass.get(classId) || 0;
      const notes = notesByClass.get(classId) || 0;
      entry.classesCount += 1;
      entry.students += students;
      entry.notes += notes;
      entry.expected += students * (subjectsByClass.get(classId) || 0);
    });
    const schoolsSummary = Array.from(summaryMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    const totalNotes = schoolsSummary.reduce((sum, item) => sum + item.notes, 0);
    const withoutNotes = schoolsSummary.filter(item => item.notes === 0);
    return { term, year, totalNotes, schoolsSummary, withoutNotes };
  }

  async function answerAdminGrades(question, mode) {
    try {
      const q = normalizeText(question);
      const term = currentTrimesterFromQuestion(q);
      const summary = await loadAdminNotesSummary(term);
      if (mode === 'missing') {
        if (!summary.schoolsSummary.length) {
          addMessage('assistant', 'Aucune école ou classe trouvée pour cette année.');
          return;
        }
        if (!summary.withoutNotes.length) {
          addMessage('assistant', `✅ Toutes les écoles ont saisi des notes pour le trimestre ${term}.`);
          return;
        }
        const lines = [`📭 Écoles sans aucune note saisie — Trimestre ${term} : ${summary.withoutNotes.length}`];
        summary.withoutNotes.forEach(school => {
          lines.push(`• ${school.name} (${school.classesCount} classe(s), ${school.students} élève(s))`);
        });
        addMessage('assistant', lines.join('\n'));
        return;
      }
      addMessage(
        'assistant',
        `📊 Notes saisies — Trimestre ${term}${summary.year ? ` — ${summary.year}` : ''}\n`
        + `• Total : ${summary.totalNotes.toLocaleString('fr-FR')} note(s) saisie(s).\n`
        + `• Écoles avec notes : ${summary.schoolsSummary.length - summary.withoutNotes.length}/${summary.schoolsSummary.length}.\n`
        + `• Écoles sans aucune note : ${summary.withoutNotes.length ? summary.withoutNotes.map(s => s.name).join(', ') : 'aucune'}.`
      );
    } catch (error) {
      addMessage('assistant', `❌ Impossible de compter les notes : ${error?.message || error}`);
    }
  }

  async function proposeAdminAccountAction(profile, action) {
    const name = profileDisplayName(profile);
    if (isAdminSuperRole(profile) || String(profile.id) === currentAdminId()) {
      addMessage('assistant', `🔒 Le compte « ${name} » est protégé et ne peut pas être modifié.`);
      return;
    }
    if (action === 'grant') {
      await showGenericConfirmation(
        `Confirmer : autoriser l’accès de ${name} (${adminRoleName(profile)}) ?`,
        async () => {
          await authorizeAdminProfile(profile);
          await refreshAdminView();
          addMessage('assistant', `✅ Accès autorisé pour ${name}. Le compte est maintenant actif.`);
        }
      );
      return;
    }
    await showGenericConfirmation(
      `Confirmer : bloquer le compte de ${name} (${adminRoleName(profile)}) ?\nLe compte sera désactivé et son affectation de classe libérée. Les élèves et les notes sont conservés.`,
      async () => {
        const result = await deactivateAccount(supabase, profile.id, { releaseClass: true });
        invalidateTable('profiles');
        invalidateTable('classes');
        await refreshAdminView();
        const detail = result && result.released && result.released.ok === false ? ' (libération d’affectation à vérifier)' : '';
        addMessage('assistant', `🚪 Compte de ${name} bloqué et désactivé${detail}.`);
      }
    );
  }

  async function handleAdminAccountIntent(q, profiles, action) {
    let nameQuery = '';
    if (action === 'grant') {
      let m = q.match(/\b(?:autorise[rz]?|autoriser)\s+(?:l\s+)?acces\s+(?:a|au|pour|de)?\s*(.+)$/);
      if (!m) m = q.match(/\b(?:donne[rz]?|donner|accorde[rz]?|accorder)\s+(?:l\s+)?acces\s+(?:a|au|pour|de)?\s*(.+)$/);
      if (!m) m = q.match(/\b(?:autorise[rz]?|autoriser)\s+(?:le\s+|la\s+)?(?:compte\s+(?:de\s+|a\s+|pour\s+)?)?(.+)$/);
      nameQuery = m ? cleanIntentName(m[1]) : '';
    } else {
      const m = q.match(/\b(?:bloque[rz]?|bloquer|desactive[rz]?|desactiver)\s+(?:l\s+|le\s+|la\s+)?(?:acces\s+(?:de\s+|a\s+|pour\s+)?|compte\s+(?:de\s+|a\s+|pour\s+)?)?(.+)$/);
      nameQuery = m ? cleanIntentName(m[1]) : '';
    }
    if (!nameQuery) {
      addMessage('assistant', action === 'grant'
        ? 'Quel compte voulez-vous autoriser ? Exemple : « Autorise l’accès à [Nom Prénom] ».'
        : 'Quel compte voulez-vous bloquer ? Exemple : « Bloque le compte de [Nom Prénom] ».');
      return;
    }
    const candidates = action === 'block' ? profiles.filter(profile => !isAdminSuperRole(profile)) : profiles;
    const matches = matchMembersByName(candidates, nameQuery);
    if (!matches.length) {
      addMessage('assistant', `Aucun compte ne correspond à « ${nameQuery} ».`);
      return;
    }
    if (matches.length > 1) {
      const choices = matches.slice(0, 10).map(profile => makeAction(profileDisplayName(profile), '', () => {
        proposeAdminAccountAction(profile, action);
      }));
      addMessage('assistant', `Plusieurs comptes correspondent à « ${nameQuery} ». Choisissez :`, choices);
      return;
    }
    await proposeAdminAccountAction(matches[0], action);
  }

  async function openAdminTab(key) {
    const tab = document.querySelector(`[data-admin-tab="${key}"]`);
    if (!tab) return false;
    tab.click();
    await wait(500);
    return true;
  }

  async function handleAdminCartes(raw) {
    const schools = await loadSchoolsList();
    const match = raw.match(/\bcartes?\b.*?\b(?:de|du|pour|a|au)\s+(?:l\s+)?(?:ecole\s+)?(.+)$/i);
    let schoolQuery = match ? String(match[1] || '').replace(/[.!?]+$/g, '').trim() : '';
    if (['cm2', 'carte', 'cartes', 'identite', 'scolaires', 'scolaire'].includes(normalizeText(schoolQuery))) schoolQuery = '';
    let school = null;
    if (schoolQuery) {
      const tokens = normalizeText(schoolQuery).split(/\s+/).filter(token => token.length > 1 && !['ecole', 'pour'].includes(token));
      if (tokens.length) {
        school = schools.find(item => tokens.every(token => normalizeText(item.name).includes(token))) || null;
      }
    }
    const label = school ? school.name : schoolQuery;
    const opened = await openAdminTab('cartes');
    if (!opened) {
      addMessage('assistant', 'Onglet « Cartes CM2 » introuvable dans cet espace.');
      return;
    }
    await wait(400);
    const select = document.querySelector('#carteSchoolFilter');
    if (select && label) {
      const selected = selectByText(select, label) || selectByText(select, `ecole ${label}`);
      if (!selected) addMessage('assistant', `ℹ️ École « ${label} » introuvable : la première école de la liste est affichée.`);
      else await wait(700);
    }
    addMessage('assistant', `✅ Cartes CM2 ouvertes${label ? ` — ${label}` : ''}.`);
  }

  async function handleAdminNotesOpen() {
    const opened = await openAdminTab('notes');
    if (!opened) {
      addMessage('assistant', 'Onglet « Suivi des notes » introuvable dans cet espace.');
      return;
    }
    await wait(900);
    addMessage('assistant', '✅ Le suivi des notes saisies est ouvert à l’écran.');
  }

  async function handleAdminIntent(q, raw) {
    const openVerb = '(?:ouvre|ouvrir|affiche|afficher|montre|montrer|presente|presenter|va sur|va dans)';
    const wantsCartes = /\bcartes?\b/.test(q) && new RegExp(openVerb).test(q);
    if (wantsCartes) {
      await handleAdminCartes(raw);
      return true;
    }
    const wantsNotesOpen = new RegExp(`${openVerb}.*(?:suivi\\s+des\\s+notes|suivi\\s+notes|notes\\s+saisies)`).test(q)
      || new RegExp(`(?:suivi\\s+des\\s+notes|suivi\\s+notes).*${openVerb}`).test(q);
    if (wantsNotesOpen) {
      await handleAdminNotesOpen();
      return true;
    }
    let grantMatch = q.match(/\b(?:autorise[rz]?|autoriser)\s+(?:l\s+)?acces\s+(?:a|au|pour|de)?\s*(.+)$/);
    if (!grantMatch) grantMatch = q.match(/\b(?:donne[rz]?|donner|accorde[rz]?|accorder)\s+(?:l\s+)?acces\s+(?:a|au|pour|de)?\s*(.+)$/);
    if (!grantMatch) grantMatch = q.match(/\b(?:autorise[rz]?|autoriser)\s+(?:le\s+|la\s+)?(?:compte\s+(?:de\s+|a\s+|pour\s+)?)?(.+)$/);
    const blockMatch = q.match(/\b(?:bloque[rz]?|bloquer|desactive[rz]?|desactiver)\s+(?:l\s+|le\s+|la\s+)?(?:acces\s+(?:de\s+|a\s+|pour\s+)?|compte\s+(?:de\s+|a\s+|pour\s+)?)?(.+)$/);
    if (grantMatch || blockMatch) {
      try {
        const profiles = await fetchAdminProfiles();
        if (blockMatch) await handleAdminAccountIntent(q, profiles, 'block');
        else await handleAdminAccountIntent(q, profiles, 'grant');
      } catch (error) {
        addMessage('assistant', `❌ Impossible de lire les comptes : ${error?.message || error}`);
      }
      return true;
    }
    if (/pas autorise|non autorise|en attente|comptes? en attente|sans autorisation|pas encore autorise/.test(q)) {
      await answerAdminPending();
      return true;
    }
    if (/en ligne|connect|combien.*comptes? actifs?|comptes? actifs?|derniere activite|activite recente/.test(q)) {
      await answerAdminOnline();
      return true;
    }
    if (/ecole.*(?:pas|jamais|aucune|sans).*(?:saisi|note)|ecole.*sans note|pas encore saisi|n a pas encore saisi|oublie.*note/.test(q)) {
      await answerAdminGrades(raw, 'missing');
      return true;
    }
    if (/combien.*notes?|notes? saisies?|total.*notes?|nombre.*notes?/.test(q)) {
      await answerAdminGrades(raw, 'total');
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Navigation / présentation des vues                                  */
  /* ------------------------------------------------------------------ */
  function roleIs(role) {
    return getRoleKey() === role;
  }

  async function presentView(view, label, extra = '') {
    const opened = await openRoleView(view);
    if (!opened) {
      addMessage('assistant', `La vue « ${label} » n’est pas disponible dans cet espace.`);
      return false;
    }
    addMessage('assistant', `✅ J’ai ouvert « ${label} »${extra ? ` — ${extra}` : ''}. Elle est affichée à l’écran.`);
    return true;
  }

  async function handleNavigation(raw) {
    const q = normalizeText(raw);
    const role = getRoleKey();
    const wantsCebSyn = /synthese\s+ceb/.test(q) || /\bceb\b.*synthese/.test(q);
    const wantsSchoolSyn = /synoptique.*ecole/.test(q);
    const wantsClassSyn = /synoptique.*classe/.test(q);
    const wantsFiche = /fiche\s+synthese|bilan\s+et\s+synthese|bilan\s+synthese/.test(q);
    const wantsCahier = /cahier/.test(q);
    const wantsSaisieEleve = /saisie\s+par\s+eleve|saisie.*eleve|par\s+eleve/.test(q);
    const wantsRegistre = /registre|appel\b/.test(q) && !/absent|present|marque|marquer|met|mettre/.test(q);
    const wantsBulletin = /bulletin/.test(q);
    const wantsExamBilan = /bilan.*examen/.test(q);
    const wantsExam = /examen/.test(q);
    const wantsProposition = /proposition|fin d\s+annee/.test(q);
    const wantsAgentsList = /liste\s+des\s+(?:agents|responsables)|responsables|liste.*agents/.test(q);
    const wantsMutuelle = /\bmutuelle\b/.test(q);

    if (wantsMutuelle) {
      const opened = await openRoleView('mutuelle');
      addMessage('assistant', opened ? '✅ J’ai ouvert la 🤝 Mutuelle de la CEB.' : 'La Mutuelle n’est pas accessible depuis cet espace.');
      return true;
    }

    if (role === 'titulaire') {
      if (wantsSaisieEleve) {
        return openNotesAndActivate('saisie par élève', '[data-notes-mode="student"]');
      }
      if (wantsFiche) { await presentView('synthese', 'Fiche Synthèse'); return true; }
      if (wantsClassSyn) { await presentView('class-synthese', 'Synoptique de la classe'); return true; }
      if (wantsSchoolSyn) { await presentView('school-synthese', "Synoptique de l'école"); return true; }
      if (wantsCahier) {
        if (/classe|range|trie|ordre|1er/.test(q)) {
          return openNotesAndActivate('Cahier classé (1er → dernier)', '[data-action="preview-notes-ranked"]');
        }
        await presentView('notes', 'Cahier de notes');
        return true;
      }
      if (wantsRegistre) { await presentView('registre', "Registre d'appel"); return true; }
      if (wantsBulletin) {
        let extra = '';
        let focusedName = '';
        try {
          const ctx = getActiveContext();
          const snap = ctx ? await ctx.getSnapshot() : null;
          if (snap && snap.ready) {
            const wanted = cleanIntentName(raw.replace(/^.*?\bbulletin\b\s*(?:de|du|pour)?\s*/i, ''));
            if (wanted) {
              const resolved = resolveStudentQuery(snap.students, wanted);
              if (resolved.student) {
                focusedName = resolved.student.name;
                extra = `bulletin de ${resolved.student.name} (N° ${resolved.student.number}) dans la liste`;
              }
            }
          }
        } catch (error) { /* ignore */ }
        await presentView('bulletins', 'Bulletins trimestriels', extra);
        if (focusedName) await focusBulletinStudent(focusedName);
        return true;
      }
      if (/matieres?/.test(q) && /(ouvre|presente|affiche|montre|gerer|gestion)/.test(q)) { await presentView('matieres', 'Matières'); return true; }
      if (wantsProposition) { await presentView('proposition', "Propositions de fin d'année"); return true; }
      if (/moyenne annuelle/.test(q)) { await presentView('annuel', 'Moyenne annuelle'); return true; }
      if (/\beleves?\b/.test(q) && /(ouvre|presente|affiche|montre|liste|gerer)/.test(q)) { await presentView('eleves', 'Élèves'); return true; }
      if (/ma classe/.test(q) && /(ouvre|presente|affiche|montre|retour)/.test(q)) { await presentView('maclasse', 'Ma classe'); return true; }
      return false;
    }

    if (role === 'directeur') {
      if (wantsSchoolSyn) { await presentView('school-synthese', "Synoptique de l'école"); return true; }
      if (wantsClassSyn) { await presentView('class-synthese', 'Synoptique de la classe'); return true; }
      if (wantsFiche || /bilan.*trimestre|synthese.*trimestre/.test(q)) { await presentView('fiche-synthese', 'Fiche Synthèse — Bilan et synthèse des trimestres'); return true; }
      if (/presence.*agents|agents|quotidienne/.test(q)) { await presentView('agents', 'Présence quotidienne des agents'); return true; }
      if (/effectifs?/.test(q) && !/edf|esh/.test(q)) { await presentView('effectifs', 'Effectifs centralisés'); return true; }
      if (wantsRegistre) { await presentView('registre', "Registre d'appel"); return true; }
      if (wantsBulletin) { await presentView('bulletins', 'Bulletins'); return true; }
      if (/toutes les classes|liste des classes/.test(q)) { await presentView('classes', 'Toutes les classes'); return true; }
      if (wantsProposition) { await presentView('proposition', "Proposition de fin d'année"); return true; }
      if (/evaluer/.test(q)) { await presentView('evaluer', 'Évaluer une classe'); return true; }
      if (/mon ecole|presente.*ecole/.test(q)) { await presentView('ecole', 'Mon école'); return true; }
      return false;
    }

    if (role === 'encadreur') {
      if (wantsCebSyn) {
        const opened = await openRoleView('ceb-synthese');
        if (!opened) { addMessage('assistant', 'La Synthèse CEB n’est pas disponible dans cet espace.'); return true; }
        const cycle = /\bcp\b/.test(q) ? 'CP' : /\bce\b/.test(q) ? 'CE' : /\bcm\b/.test(q) ? 'CM' : '';
        if (cycle) {
          const btn = await waitFor(() => document.querySelector(`[data-ceb-cycle="${cycle}"]`), 3000);
          if (btn) { btn.click(); await wait(450); }
        }
        addMessage('assistant', `✅ J’ai ouvert la « Synthèse CEB »${cycle ? ` — division ${cycle}` : ''}. Elle est affichée à l’écran.`);
        return true;
      }
      if (wantsSchoolSyn || (/\bsynoptique\b/.test(q) && !wantsClassSyn)) {
        const opened = await openRoleView('school-synthese');
        if (!opened) { addMessage('assistant', "Le synoptique de l’école n’est pas disponible dans cet espace."); return true; }
        const select = await waitFor(() => document.querySelector('#encSynSchool'), 3500);
        if (select && selectOptionMatchingQuestion(select, q)) await wait(900);
        addMessage('assistant', '✅ J’ai ouvert le « Synoptique de l’école ». Il est affiché à l’écran.');
        return true;
      }
      if (wantsClassSyn) { await presentView('class-synthese', 'Synoptique de la classe'); return true; }
      if (wantsFiche) { await presentView('fiche-synthese', 'Fiche Synthèse'); return true; }
      if (wantsRegistre) { await presentView('registre', "Registre d'appel"); return true; }
      if (wantsExamBilan) { await presentView('bilan-examens-blancs', 'Bilan Examens Blancs CEB'); return true; }
      if (wantsExam) { await presentView('examens-blancs', 'Examens Blancs'); return true; }
      if (wantsAgentsList) { await presentView('ecoles', 'Écoles, titulaires et responsables'); return true; }
      if (wantsProposition) { await presentView('proposition', "Proposition de fin d'année"); return true; }
      return false;
    }

    if (role === 'chef_ceb') {
      if (wantsCebSyn) {
        const opened = await openRoleView('ceb-synthese');
        if (!opened) { addMessage('assistant', 'La Synthèse CEB n’est pas disponible dans cet espace.'); return true; }
        const cycle = /\bcp\b/.test(q) ? 'CP' : /\bce\b/.test(q) ? 'CE' : /\bcm\b/.test(q) ? 'CM' : '';
        if (cycle) {
          const btn = await waitFor(() => document.querySelector(`[data-ceb-cycle="${cycle}"]`), 3000);
          if (btn) { btn.click(); await wait(450); }
        }
        addMessage('assistant', `✅ J’ai ouvert la « Synthèse CEB »${cycle ? ` — division ${cycle}` : ''}. Elle est affichée à l’écran.`);
        return true;
      }
      if (wantsSchoolSyn || /\bsynoptique\b/.test(q)) {
        const opened = await openRoleView('synoptique');
        if (!opened) { addMessage('assistant', "Le synoptique de l’école n’est pas disponible dans cet espace."); return true; }
        const select = await waitFor(() => document.querySelector('#chefSynSchool'), 3500);
        if (select && selectOptionMatchingQuestion(select, q)) await wait(900);
        addMessage('assistant', '✅ J’ai ouvert le « Synoptique de l’école ». Il est affiché à l’écran.');
        return true;
      }
      if (wantsFiche) { await presentView('fiches', 'Fiche Synthèse'); return true; }
      if (/directeurs|contacts/.test(q)) { await presentView('directeurs', 'Liste des Directeurs et Contacts'); return true; }
      if (wantsAgentsList || /\bagents?\b/.test(q)) { await presentView('agents', 'Liste de tous les agents de la CEB'); return true; }
      if (wantsRegistre) { await presentView('registres', "Registre d'appel journalier & Fiche d'arrêt mensuel"); return true; }
      if (wantsExamBilan) { await presentView('bilan-examens-blancs', 'Bilan Examens Blancs CEB'); return true; }
      if (wantsExam) { await presentView('examens-blancs', 'Examens Blancs'); return true; }
      if (wantsProposition) { await presentView('fin-annee', "Proposition de fin d'année"); return true; }
      return false;
    }

    if (role === 'chef_personnel') {
      if (/bilan.*agents|bilan mensuel|presence.*agents|depots?|soumissions?/.test(q)) {
        await presentView('agent-reports', 'Bilans mensuels des agents (par école)');
        return true;
      }
      if (/personnel|effectifs?|mouvement|agents?|enseignants?/.test(q)) {
        await presentView('personnel', 'Personnel de la CEB — Effectifs et mouvement du personnel');
        return true;
      }
      return false;
    }

    if (role === 'statisticien') {
      if (/edf|esh|stats?|statistiques?|effectifs?|eleves?|mouvement/.test(q)) {
        await presentView('stats', 'Effectifs & Statistiques EDF / ESH');
        return true;
      }
      return false;
    }

    // Autres rôles : reconnaissance simple des vues de la barre latérale.
    const navItems = Array.from(document.querySelectorAll('.role-nav .nav-item[data-view]'));
    const match = navItems.find(item => {
      const label = normalizeText(item.textContent);
      const tokens = label.split(/\s+/).filter(token => token.length > 3);
      return tokens.some(token => q.includes(token));
    });
    if (match && /(ouvre|presente|affiche|montre|va|voir|liste)/.test(q)) {
      const label = match.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim() || 'la vue';
      await presentView(match.dataset.view, label);
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Conversation libre (Pollinations.ai, multi-tours)                   */
  /* ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ */
  /* Agent structuré Pollinations (sans clé) + contexte autorisé          */
  /* ------------------------------------------------------------------ */
  async function buildAgentScopeContext() {
    const role = getRoleKey();
    const profile = (state && (state.realProfile || state.profile)) || {};
    const ctx = getActiveContext();
    const term = currentTrimesterFromQuestion('');
    const scope = {
      role,
      ecole_nom: profile.ecole_nom || profile.school_name || profile.schoolName || profile.structure || '',
      classe: profile.classe_nom || profile.classe_tenue || profile.classe || '',
      trimestre: term,
      date_du_jour: todayFR(),
      students: [],
      matieres: [],
      notes: [],
      absences: [],
      pai: null,
      examens_blancs: [],
      mutuelle: null,
      admin: null
    };

    // Données de classe : uniquement l'espace Titulaire réellement actif.
    if (ctx && typeof ctx.getSnapshot === 'function') {
      try {
        const snap = await ctx.getSnapshot();
        if (snap && snap.ready) {
          scope.classe = snap.className || scope.classe;
          scope.trimestre = Number(snap.term) || term;
          const ranked = computeTermRanking(snap, snap.notes || [], scope.trimestre);
          const rankById = new Map(ranked.map(row => [String(row.id), row]));
          scope.students = (snap.students || []).slice(0, 200).map((student, index) => {
            const row = rankById.get(String(student.id));
            return {
              position: index + 1,
              id: String(student.id),
              name: student.name || '',
              average: row ? row.average : null,
              rank: row ? row.rankLabel : null,
              status: student.status || 'Actif',
              proposition: student.proposition || student.decision || ''
            };
          });
          scope.matieres = (snap.subjects || []).map(subject => {
            const values = (snap.notes || [])
              .filter(note => String(note.subjectId) === String(subject.id)
                && Number(note.term) === Number(scope.trimestre))
              .map(note => parseNoteValue(note.value))
              .filter(value => value != null);
            const max = Number(subject.max) || 10;
            const passed = values.filter(value => value >= max / 2).length;
            return {
              id: String(subject.id),
              name: subject.name || '',
              max,
              notes_count: values.length,
              pass_rate: values.length ? formatPercent(passed, values.length) : '—'
            };
          });
          scope.notes = (snap.notes || []).slice(0, 400).map(note => ({
            studentId: String(note.studentId),
            subjectId: String(note.subjectId),
            value: note.value,
            term: note.term
          }));
          scope.pai = snap.pai || null;

          // Absences du jour (lecture seule).
          try {
            const { data, error } = await supabase
              .from('presences').select('eleve_id,demi_journee,statut')
              .eq('classe_id', snap.classId).eq('date_jour', todayISO());
            if (!error) {
              const nameById = new Map((snap.students || []).map(student => [String(student.id), student.name]));
              scope.absences = (data || []).filter(row => String(row.statut) === 'A').map(row => ({
                name: nameById.get(String(row.eleve_id)) || String(row.eleve_id),
                period: row.demi_journee || 'M'
              }));
            }
          } catch (error) { /* absences facultatives */ }
        }
      } catch (error) { /* snapshot indisponible */ }
    }

    // Examens blancs (lecture bornée).
    try {
      const { data, error } = await supabase
        .from('exam_blancs').select('*').order('created_at', { ascending: false }).limit(20);
      if (!error) {
        scope.examens_blancs = (data || []).map(exam => ({
          id: exam.id,
          class_id: exam.class_id || exam.classe_id || null,
          school_id: exam.school_id || exam.ecole_id || null,
          numero: exam.numero != null ? exam.numero : (exam.number != null ? exam.number : exam.exam_number || null)
        }));
      }
    } catch (error) { /* table facultative */ }

    // Mutuelle : résumé autorisé selon le rôle.
    try {
      const mstate = await loadMutuelleState();
      scope.mutuelle = { resume: buildMutuelleSummary(mstate) };
    } catch (error) { /* mutuelle indisponible */ }

    // Statistiques Administration (rôle autorisé uniquement).
    if (role === 'super_admin') {
      try {
        const [profiles, notes] = await Promise.all([
          fetchAdminProfiles(),
          loadAdminNotesSummary(scope.trimestre)
        ]);
        scope.admin = {
          comptes_total: profiles.length,
          comptes_actifs: profiles.filter(item => item.est_actif === true).length,
          comptes_en_attente: profiles.filter(item => isPendingAccount(item)).length,
          notes_saisies: notes.totalNotes,
          ecoles_sans_notes: notes.withoutNotes.map(item => item.name)
        };
      } catch (error) { /* statistiques facultatives */ }
    }

    return scope;
  }

  async function executeAgentAction(type, action) {
    const params = action && typeof action === 'object' ? action : {};
    const role = getRoleKey();
    const ctx = getActiveContext();
    const snap = ctx && typeof ctx.getSnapshot === 'function'
      ? await ctx.getSnapshot().catch(() => null)
      : null;

    const findStudent = () => {
      const ref = String(params.student || params.eleve || params.student_id || params.name || '').trim();
      if (!snap || !snap.ready || !ref) return null;
      return resolveStudentQuery(snap.students, ref).student;
    };
    const findSubject = () => {
      const ref = String(params.subject || params.matiere || params.subject_name || '').trim();
      if (!snap || !snap.ready || !ref || !(snap.subjects || []).length) return null;
      return findSubjectByQuery(snap.subjects, ref)
        || snap.subjects.find(item => normalizeText(item.name) === normalizeText(ref))
        || null;
    };

    if (type === 'navigate') {
      const view = String(params.view || params.vue || params.cible || '').trim();
      if (!view) throw new Error('Vue non précisée.');
      const label = String(params.label || view);
      const opened = await openRoleView(view);
      addMessage('assistant', opened
        ? `✅ J’ai ouvert « ${label} ».`
        : `La vue « ${label} » n’est pas disponible dans cet espace.`);
      return;
    }

    if (type === 'update_grade') {
      if (!ctx || !snap || !snap.ready || typeof ctx.saveNotes !== 'function') throw new Error('Cahier de notes indisponible.');
      const student = findStudent();
      const subject = findSubject();
      if (!student) throw new Error('Élève introuvable dans la classe active.');
      if (!subject) throw new Error('Matière introuvable dans la classe active.');
      const note = parseNoteValue(params.value != null ? params.value : (params.grade != null ? params.grade : params.note));
      if (note == null) throw new Error('Note invalide.');
      if (params.trimestre != null && Number(params.trimestre) !== Number(snap.term)) {
        throw new Error(`Le trimestre actif est ${snap.term}.`);
      }
      await ctx.saveNotes([{
        eleveId: student.id,
        matiereId: subject.id,
        note,
        bareme: Number(subject.max) || 10,
        subjectName: subject.name
      }]);
      addMessage('assistant', `✅ Note ${formatRate(note)}/${formatRate(subject.max || 10)} enregistrée pour ${student.name} en ${subject.name} (T${snap.term}).`);
      return;
    }

    if (type === 'start_vertical_dictation') {
      if (role !== 'titulaire' || !ctx || !snap || !snap.ready) throw new Error('Dictée vocale disponible uniquement dans le cahier de notes du titulaire.');
      const subject = findSubject();
      const ref = subject ? subject.name : String(params.subject || params.matiere || '');
      const start = Math.max(1, parseInt(params.start || params.position || 1, 10) || 1);
      const raw = `dicter les notes en ${ref} a partir de l eleve ${start}`;
      const started = await handleGradeDictationStart(normalizeText(raw), raw, ctx);
      if (!started) throw new Error('Impossible de démarrer la dictée verticale.');
      return;
    }

    if (type === 'mark_attendance') {
      if (!ctx || !snap || !snap.ready || typeof ctx.markAttendance !== 'function') throw new Error('Registre d’appel indisponible.');
      const all = params.all === true || params.tous === true;
      const student = all ? null : findStudent();
      if (!all && !student) throw new Error('Élève introuvable dans la classe active.');
      const statusText = normalizeText(params.status || params.presence || '');
      const absent = params.absent === true
        || statusText.includes('absent')
        || (!statusText && params.present !== true);
      const periodRaw = String(params.period || params.periode || 'MS').toUpperCase();
      const period = periodRaw.startsWith('S') ? 'S' : periodRaw.startsWith('M') ? 'M' : 'MS';
      const result = await ctx.markAttendance({
        studentId: student ? student.id : undefined,
        all,
        absent,
        period,
        date: String(params.date || todayISO())
      });
      const who = all ? 'toute la classe' : student.name;
      addMessage('assistant', `✅ Appel du ${result && result.date ? result.date : todayFR()} : ${absent ? 'absence' : 'présence'} marquée pour ${who} (${result && result.periodLabel ? result.periodLabel : period}).`);
      return;
    }

    if (type === 'update_student_status') {
      if (!ctx || !snap || !snap.ready) throw new Error('Liste des élèves indisponible.');
      const student = findStudent();
      if (!student) throw new Error('Élève introuvable dans la classe active.');
      const statusText = normalizeText(params.status || params.decision || '');
      if (/redouble|passe|exclu/.test(statusText) && typeof ctx.setStudentDecision === 'function') {
        const decision = /redouble/.test(statusText) ? 'Redouble'
          : /exclu/.test(statusText) ? 'Exclu' : 'Passe';
        await ctx.setStudentDecision(student.id, decision);
        addMessage('assistant', `✅ Décision « ${decision} » enregistrée pour ${student.name}.`);
        return;
      }
      if (typeof ctx.setStudentStatus !== 'function') throw new Error('Changement de statut indisponible.');
      const active = params.active === true || /actif|inscrit|poursuivre/.test(statusText);
      await ctx.setStudentStatus(student.id, active);
      addMessage('assistant', `✅ ${student.name} est maintenant ${active ? 'Actif' : 'en Abandon'}.`);
      return;
    }

    if (type === 'manage_subject') {
      if (!ctx || !snap || !snap.ready) throw new Error('Matières indisponibles.');
      const operation = normalizeText(params.operation || params.action || 'add');
      const name = String(params.name || params.subject || params.matiere || '').trim();
      if (!name) throw new Error('Nom de matière manquant.');
      if (/remove|delete|supprim|retir/.test(operation)) {
        if (typeof ctx.removeSubject !== 'function') throw new Error('Suppression de matière indisponible.');
        const result = await ctx.removeSubject(name);
        addMessage('assistant', `✅ Matière « ${(result && result.name) || name} » retirée de la classe.`);
      } else {
        if (typeof ctx.addSubject !== 'function') throw new Error('Ajout de matière indisponible.');
        const max = Number(params.max || params.bareme) || 10;
        const result = await ctx.addSubject(name, max);
        addMessage('assistant', `✅ Matière « ${(result && result.name) || name} » ajoutée (barème sur ${(result && result.max) || max}).`);
      }
      return;
    }

    if (type === 'update_synthese_notes') {
      if (!ctx || !snap || !snap.ready) throw new Error('Fiche Synthèse indisponible.');
      const field = normalizeText(params.field || params.champ || 'difficultes').includes('suggest') ? 'suggestions' : 'difficultes';
      const value = String(params.value || params.texte || '').trim();
      if (!value) throw new Error('Texte à enregistrer manquant.');
      const term = Number(params.trimestre) || Number(snap.term);
      await persistFicheSynthese(snap, term, { [field]: value });
      addMessage('assistant', `✅ ${field === 'difficultes' ? 'Difficultés' : 'Suggestions'} enregistré${field === 'difficultes' ? 'es' : ''} sur la fiche synthèse (T${term}).`);
      return;
    }

    if (type === 'mutuelle_record') {
      const member = String(params.member || params.membre || params.name || '').trim();
      const amount = Number(String(params.amount || params.montant || '').replace(/\s/g, '').replace(',', '.'));
      if (!member || !Number.isFinite(amount) || amount <= 0) throw new Error('Membre ou montant invalide.');
      const kind = normalizeText(params.kind || params.type_operation || 'cotisation');
      const raw = /mariage/.test(kind) ? `mutuelle : salue un mariage de ${amount} FCFA pour ${member}`
        : /bapt/.test(kind) ? `mutuelle : salue un bapteme de ${amount} FCFA pour ${member}`
          : /deces/.test(kind) ? `mutuelle : salue un deces de ${amount} FCFA pour ${member}`
            : /don/.test(kind) ? `mutuelle : enregistre un don de ${amount} FCFA pour ${member}`
              : `mutuelle : encaisse ${amount} FCFA pour ${member}`;
      const handled = await handleMutuelle(normalizeText(raw), raw);
      if (!handled) throw new Error('Enregistrement mutuelle refusé.');
      return;
    }

    if (type === 'admin_user_access') {
      if (role !== 'super_admin') throw new Error('Action réservée à l’Administrateur principal.');
      const target = String(params.target || params.member || params.user || params.name || '').trim();
      if (!target) throw new Error('Compte non précisé.');
      const operation = normalizeText(params.operation || params.action || 'grant');
      const grant = params.grant === true || /autoris|activer|debloquer|accorder|donner/.test(operation);
      const profiles = await fetchAdminProfiles();
      const raw = grant ? `autorise l acces a ${target}` : `bloque le compte de ${target}`;
      await handleAdminAccountIntent(normalizeText(raw), profiles, grant ? 'grant' : 'block');
      return;
    }

    throw new Error('Action non reconnue.');
  }

  async function generalAnswer(question) {
    const screen = (document.querySelector('.role-nav .nav-item.active')?.textContent || '')
      .replace(/^[^\p{L}\p{N}]+/u, '').trim()
      || (document.getElementById('pageTitle')?.textContent || '').trim()
      || 'Écran principal';
    llmHistory.push({ role: 'user', content: String(question || '') });
    const finishWithFallback = () => {
      const fallback = offlineFallbackText();
      llmHistory.pop();
      llmHistory.push({ role: 'assistant', content: fallback });
      persistConversation();
      addMessage('assistant', fallback);
    };

    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (!online) {
      finishWithFallback();
      return;
    }

    let agent = null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 20000) : null;
    try {
      const scope = await buildAgentScopeContext();
      const systemPrompt = `${AGENT_SYSTEM_PROMPT} Contexte autorisé (JSON) : ${JSON.stringify(scope)}. Écran actif : « ${screen} ».`;
      const response = await fetch(POLLINATIONS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          model: 'openai',
          referrer: 'app-bagre',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: String(question || '') }
          ]
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = String(await response.text() || '').trim();
      if (!text) throw new Error('Réponse vide');
      agent = extractJsonObject(text);
    } catch (error) {
      // Réseau indisponible ou réponse inexploitable : repli exact.
    } finally {
      if (timer) window.clearTimeout(timer);
    }

    const action = agent && agent.action && typeof agent.action === 'object' ? agent.action : null;
    const type = action ? String(action.type || '').trim().toLowerCase() : '';
    if (!SUPPORTED_AGENT_ACTIONS.has(type)) {
      finishWithFallback();
      return;
    }

    const reply = String((agent && agent.reply) || '').trim().slice(0, 600)
      || '✅ Commande comprise.';
    llmHistory.push({ role: 'assistant', content: reply });
    persistConversation();
    addMessage('assistant', reply);
    try {
      await executeAgentAction(type, action);
    } catch (error) {
      addMessage('assistant', `❌ ${error?.message || error}`);
    }
  }

  async function processQuestion(rawText) {
    const q = normalizeText(rawText);
    if (!q) return;
    if (gradeDictation) {
      await handleDictationReply(rawText);
      return;
    }
    const role = getRoleKey();

    if (isDictationQuestion(q)) {
      addMessage('assistant', dictationHelpText());
      return;
    }
    if (parseFicheNoteCommand(rawText)) {
      await handleFicheNoteCommand(rawText, getActiveContext());
      return;
    }
    if (role === 'titulaire' && isCompletionQuestion(q)) {
      await completionReport(getActiveContext());
      return;
    }

    // Classement de la classe (1er / dernier / rang N), PAI, notes oubliées
    // et statistiques de classe connectées à la Fiche Synthèse.
    if (role === 'titulaire') {
      if (await handleClassRankingQuery(q, getActiveContext())) return;
      if (await handlePaiQuery(q)) return;
      if (await handleOmittedGradesQuery(q)) return;
      if (await handleClassSummaryQuery(q, getActiveContext())) return;
    }

    // Préparation du synoptique et PAI (Directeur / Encadreur / Chef CEB).
    if (['directeur', 'encadreur', 'chef_ceb'].includes(role)) {
      if (wantsSynopticReadiness(q)) {
        await answerSynopticReadiness(rawText, role);
        return;
      }
      if (wantsPaiQuery(q)) {
        await handlePaiQuery(q);
        return;
      }
    }

    // Mutuelle (tous les rôles, en respectant la confidentialité).
    if (await handleMutuelle(q, rawText)) return;

    // Administrateur Principal : pilotage et actions 1 clic.
    if (role === 'super_admin') {
      if (await handleAdminIntent(q, rawText)) return;
    }

    // Taux de réussite.
    if (/taux de reussite|reussite\s+(?:en|de|pour)/.test(q)) {
      if (role === 'titulaire') { await answerSubjectRate(rawText); return; }
      if (role === 'directeur' || role === 'encadreur' || role === 'chef_ceb') {
        await answerSchoolSubjectRate(rawText, role);
        return;
      }
    }

    // Présence des agents (Directeur).
    if (/presence.*agents|agents.*(?:present|absent)|(?:present|absent).*agents|presence quotidienne|qui.*agents.*(?:present|absent)/.test(q)
      || (role === 'directeur' && /(?:marque[rz]?|marquer|met[sz]?|mettre|signale[rz]?|signaler|declare[rz]?|declarer)\s+.+\b(?:absent(?:e)?|present(?:e)?)\b/.test(q))) {
      if (role === 'directeur') { await handleAgentsAttendance(rawText); return; }
      if (role === 'chef_personnel') {
        await presentView('agent-reports', 'Bilans mensuels des agents (par école)');
        return;
      }
    }

    // EDF / ESH.
    if (/\b(?:edf|esh)\b/.test(q) || /eleves (?:deplaces|handicapes|vulnerables)/.test(q)) {
      await answerEdfEsh(rawText);
      return;
    }

    // Effectifs / mouvement du personnel.
    if (role === 'chef_personnel' && (/combien.*(?:agents?|personnel|enseignants?|hommes|femmes)|effectifs?\s+(?:du|des)?\s*personnel|mouvement\s+(?:du|des)?\s*personnel/.test(q))) {
      await answerPersonnelCount();
      return;
    }

    // Actions Titulaire.
    if (role === 'titulaire') {
      const ctx = getActiveContext();
      if (await handleAttendanceStatusQuery(q, ctx)) return;
      if (await handleGradeDictationStart(q, rawText, ctx)) return;
      if (await handleBatchGradeIntent(q, rawText, ctx)) return;
      if (await handleSubjectIntent(q, rawText, ctx)) return;
      if (await handleAttendanceIntent(q, rawText, ctx)) return;
      const intent = parseStudentIntent(q);
      if (intent) {
        await handleStudentIntent(intent, ctx);
        return;
      }
    }

    // Navigation / présentation des vues.
    if (await handleNavigation(rawText)) return;

    // Conversation libre en français.
    await generalAnswer(rawText);
  }

  async function handleUserText(text) {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    addMessage('user', clean);
    setBusy(true);
    try {
      await processQuestion(clean);
    } catch (error) {
      addMessage('assistant', `❌ Erreur inattendue : ${error?.message || error}`);
    } finally {
      setBusy(false);
      if (handsFree) scheduleHandsFreeResume(800);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Voix : lecture des réponses (🔊) et dictée du message (🎤)          */
  /* ------------------------------------------------------------------ */
  function cleanForSpeech(text) {
    let s = String(text || '');
    // Retire le balisage Markdown et les puces / tirets décoratifs.
    s = s.replace(/\*\*|__|`|^#{1,6}\s*/gm, ' ');
    s = s.replace(/^\s*[•\-*]\s*/gm, ' ');
    s = s.replace(/[•·●▪▫–—―\-|_#*~\[\]{}<>]/g, ' ');
    // Emojis et symboles décoratifs.
    s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{25FF}\u{FE0F}\u{200D}\u{20E3}]/gu, ' ');
    // Les ratios 38/40 deviennent « 38 sur 40 ».
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/g, '$1 sur $2');
    // Le pourcentage se lit « pour cent ».
    s = s.replace(/%/g, ' pour cent ');
    // Ne garde que les lettres, chiffres et ponctuation utile de phrase.
    s = s.replace(/[^\p{L}\p{N}\s'’,.]/gu, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  function getUserGender() {
    const candidates = [
      state && state.realProfile,
      state && state.profile,
      state && state.user && state.user.user_metadata
    ];
    for (const profile of candidates) {
      if (!profile) continue;
      const raw = String(profile.sexe || profile.gender || '')
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
      if (!raw) continue;
      if (raw === 'M' || raw.startsWith('MASCULIN') || raw === 'HOMME' || raw === 'MALE' || raw === 'H') return 'M';
      if (raw === 'F' || raw.startsWith('FEMININ') || raw === 'FEMME' || raw === 'FEMALE' || raw === 'FILLE') return 'F';
    }
    return '';
  }

  function getFrenchVoices() {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof window.speechSynthesis.getVoices !== 'function') return [];
    try {
      return window.speechSynthesis.getVoices().filter(voice => /^fr(?:[-_]|$)/i.test(voice.lang || ''));
    } catch (error) {
      return [];
    }
  }

  const FRENCH_VOICE_HINTS = {
    M: [/henri/i, /paul/i, /thomas/i, /claude/i, /nicolas/i, /guillaume/i, /remy/i, /yann/i, /\bmale\b/i, /homme/i, /masculin/i],
    F: [/denise/i, /julie/i, /hortense/i, /amelie/i, /amélie/i, /marie/i, /audrey/i, /celine/i, /céline/i, /lea/i, /léa/i, /\bfemale\b/i, /femme/i, /feminin/i]
  };

  function pickFrenchVoice(gender) {
    const voices = getFrenchVoices();
    if (!voices.length) return null;
    if (selectedVoiceURI) {
      const manual = voices.find(voice => voice.voiceURI === selectedVoiceURI || voice.name === selectedVoiceURI);
      if (manual) return manual;
    }
    if (gender && FRENCH_VOICE_HINTS[gender]) {
      for (const pattern of FRENCH_VOICE_HINTS[gender]) {
        const found = voices.find(voice => pattern.test(`${voice.name || ''} ${voice.voiceURI || ''}`));
        if (found) return found;
      }
    }
    return voices.find(voice => /^fr[-_]FR$/i.test(voice.lang || '')) || voices[0];
  }

  function updateVoicePickButton() {
    if (!voicePickBtn) return;
    const voices = getFrenchVoices();
    const active = selectedVoiceURI
      ? voices.find(voice => voice.voiceURI === selectedVoiceURI || voice.name === selectedVoiceURI)
      : null;
    const gender = getUserGender();
    if (active) voicePickBtn.title = `Voix actuelle : ${active.name} — cliquer pour changer`;
    else voicePickBtn.title = `Voix automatique (${gender === 'M' ? 'masculine' : gender === 'F' ? 'féminine' : 'selon votre profil'}) — cliquer pour changer`;
  }

  function cycleVoice() {
    const voices = getFrenchVoices();
    if (!voices.length) {
      addMessage('assistant', '⚠️ Aucune voix française n’est disponible dans ce navigateur.');
      return;
    }
    const choices = [''].concat(voices.map(voice => voice.voiceURI || voice.name));
    const currentIndex = choices.indexOf(selectedVoiceURI);
    selectedVoiceURI = choices[(currentIndex + 1) % choices.length] || '';
    try { localStorage.setItem('educ_ceb_assistant_voice_uri', selectedVoiceURI); } catch (error) { /* ignore */ }
    updateVoicePickButton();
    const chosen = pickFrenchVoice(getUserGender());
    speakText(selectedVoiceURI && chosen
      ? `Voix changée : ${chosen.name || 'voix française'}.`
      : 'Voix automatique rétablie.');
  }

  function stopSpeakingAnimation() {
    speechToken += 1;
    root.classList.remove('is-speaking');
  }

  function speakText(text) {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof window.SpeechSynthesisUtterance === 'undefined') return;
    const clean = cleanForSpeech(text);
    if (!clean) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(clean);
      const gender = getUserGender();
      utterance.lang = 'fr-FR';
      utterance.rate = 1;
      utterance.pitch = gender === 'M' ? 0.95 : gender === 'F' ? 1.05 : 1;
      const frenchVoice = pickFrenchVoice(gender);
      if (frenchVoice) utterance.voice = frenchVoice;
      const token = ++speechToken;
      const finish = () => {
        if (token !== speechToken) return;
        root.classList.remove('is-speaking');
        scheduleHandsFreeResume();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      root.classList.add('is-speaking');
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      root.classList.remove('is-speaking');
    }
  }

  function updateVoiceButton() {
    if (!voiceBtn) return;
    voiceBtn.textContent = voiceOutputEnabled ? '🔊 Voix' : '🔇 Voix';
    voiceBtn.classList.toggle('is-on', voiceOutputEnabled);
    voiceBtn.setAttribute('aria-pressed', voiceOutputEnabled ? 'true' : 'false');
  }

  function setVoiceEnabled(enabled) {
    voiceOutputEnabled = !!enabled;
    try { localStorage.setItem('educ_ceb_assistant_voice', voiceOutputEnabled ? '1' : '0'); } catch (error) { /* ignore */ }
    updateVoiceButton();
    if (!voiceOutputEnabled) {
      stopSpeakingAnimation();
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    }
  }

  function stopSilenceTimer() {
    if (silenceTimer) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  }

  function armSilenceTimer() {
    stopSilenceTimer();
    silenceTimer = window.setTimeout(() => {
      if (listening && recognition) {
        try { recognition.stop(); } catch (error) { /* ignore */ }
      }
    }, 4000);
  }

  function scheduleHandsFreeResume(delay = 650) {
    if (!handsFree || !SpeechCtor || gradeDictation || panel.hidden) return;
    if (resumeTimer) window.clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(() => {
      resumeTimer = null;
      if (!handsFree || !SpeechCtor || gradeDictation || panel.hidden) return;
      if (busy) { scheduleHandsFreeResume(350); return; }
      if (window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
        scheduleHandsFreeResume(350);
        return;
      }
      if (listening) return;
      startListening();
    }, delay);
  }

  function stopHandsFree() {
    handsFree = false;
    if (resumeTimer) { window.clearTimeout(resumeTimer); resumeTimer = null; }
    stopSpeakingAnimation();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    }
    if (listening && recognition) {
      handsFreeAbort = true;
      try { recognition.abort(); } catch (error) { /* ignore */ }
    }
    updateMicButton();
  }

  function updateMicButton() {
    if (!micBtn) return;
    const active = handsFree || listening || holdActive;
    const hasText = !!(input && input.value.trim());
    const micMode = !hasText || active;
    micBtn.classList.toggle('is-empty', micMode);
    micBtn.classList.toggle('is-listening', active);
    micBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    micBtn.setAttribute('aria-label', hasText && !active ? 'Envoyer le message' : (active ? 'Arrêter la dictée' : 'Maintenir pour parler'));
    micBtn.title = hasText && !active
      ? 'Envoyer le message'
      : (active ? 'Relâchez pour envoyer' : 'Maintenir pour parler');
  }

  function startListening() {
    if (busy) return;
    if (!SpeechCtor) {
      handsFree = false;
      updateMicButton();
      addMessage('assistant', '⚠️ La dictée vocale n’est pas disponible dans ce navigateur. Utilisez Chrome ou Edge sur Android ou ordinateur.');
      return;
    }
    if (listening && recognition) {
      try { recognition.stop(); } catch (error) { /* ignore */ }
      return;
    }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (error) { /* ignore */ }
    setVoiceEnabled(true);
    finalTranscript = '';
    try {
      recognition = new SpeechCtor();
    } catch (error) {
      addMessage('assistant', `⚠️ Impossible d’activer le microphone : ${error?.message || error}`);
      return;
    }
    recognition.lang = 'fr-FR';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      listening = true;
      updateMicButton();
      input.placeholder = '🎤 Parlez maintenant…';
      armSilenceTimer();
    };
    recognition.onresult = event => {
      armSilenceTimer();
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = (result && result[0] && result[0].transcript) || '';
        if (result && result.isFinal) finalTranscript += `${transcript} `;
        else interim += transcript;
      }
      input.value = `${finalTranscript}${interim}`.trim();
      updateMicButton();
    };
    recognition.onerror = event => {
      listening = false;
      holdActive = false;
      stopSilenceTimer();
      dictationAutoListen = false;
      updateMicButton();
      input.placeholder = 'Écrivez votre question…';
      const code = event && event.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        handsFree = false;
        updateMicButton();
        addMessage('assistant', '⚠️ Microphone refusé. Autorisez le microphone dans le navigateur puis réessayez.');
      } else if (code && code !== 'no-speech' && code !== 'aborted') {
        addMessage('assistant', `⚠️ Dictée interrompue : ${code}.`);
      }
    };
    recognition.onend = () => {
      listening = false;
      holdActive = false;
      stopSilenceTimer();
      const wasAborted = handsFreeAbort;
      handsFreeAbort = false;
      input.placeholder = 'Écrivez votre question…';
      const transcript = wasAborted ? '' : (finalTranscript || input.value || '').trim();
      if (!wasAborted) input.value = '';
      updateMicButton();
      if (transcript) {
        handleUserText(transcript);
      } else if (gradeDictation) {
        dictationAutoListen = false;
        addMessage('assistant', '🔇 Je n’ai rien entendu. Dites la note, ou utilisez ⏭ Passer / ⏹ Terminer & Valider.');
        promptDictationStudent();
      } else if (handsFree && !wasAborted) {
        scheduleHandsFreeResume(900);
      }
    };
    try {
      recognition.start();
    } catch (error) {
      listening = false;
      updateMicButton();
      addMessage('assistant', `⚠️ Impossible de démarrer le microphone : ${error?.message || error}`);
    }
  }

  updateVoiceButton();
  updateVoicePickButton();
  updateMicButton();
  if (typeof window !== 'undefined' && window.speechSynthesis && typeof window.speechSynthesis.addEventListener === 'function') {
    try { window.speechSynthesis.addEventListener('voiceschanged', updateVoicePickButton); } catch (error) { /* ignore */ }
  }

  fab.addEventListener('click', () => {
    if (panel.hidden) openPanel();
    else closePanel();
  });
  closeBtn.addEventListener('click', closePanel);
  clearBtn.addEventListener('click', clearConversation);
  if (voiceBtn) {
    voiceBtn.addEventListener('click', () => {
      setVoiceEnabled(!voiceOutputEnabled);
      if (voiceOutputEnabled) speakText('Lecture vocale activée.');
    });
  }
  if (voicePickBtn) {
    voicePickBtn.addEventListener('click', cycleVoice);
  }
  if (micBtn) {
    const sendCurrentInput = () => {
      const value = input ? input.value.trim() : '';
      if (!value || busy) return false;
      input.value = '';
      updateMicButton();
      handleUserText(value);
      return true;
    };
    const startHold = event => {
      if (busy || gradeDictation || listening) return;
      if (input && input.value.trim()) return;
      if (event && event.button != null && event.button !== 0) return;
      if (event && event.cancelable) event.preventDefault();
      holdActive = true;
      suppressMicClick = true;
      setVoiceEnabled(true);
      updateMicButton();
      startListening();
    };
    const finishHold = event => {
      if (!holdActive) return;
      if (event && event.cancelable) event.preventDefault();
      holdActive = false;
      if (listening && recognition) {
        try { recognition.stop(); } catch (error) { /* ignore */ }
      }
      window.setTimeout(() => { suppressMicClick = false; }, 450);
      updateMicButton();
    };
    micBtn.addEventListener('pointerdown', startHold);
    micBtn.addEventListener('pointerup', finishHold);
    micBtn.addEventListener('pointercancel', finishHold);
    if (!window.PointerEvent) {
      micBtn.addEventListener('touchstart', startHold, { passive: false });
      micBtn.addEventListener('touchend', finishHold, { passive: false });
      micBtn.addEventListener('touchcancel', finishHold, { passive: false });
      micBtn.addEventListener('mousedown', startHold);
      micBtn.addEventListener('mouseup', finishHold);
    }
    micBtn.addEventListener('mouseleave', event => { if (holdActive) finishHold(event); });
    micBtn.addEventListener('contextmenu', event => event.preventDefault());
    micBtn.addEventListener('click', event => {
      event.preventDefault();
      if (suppressMicClick) { suppressMicClick = false; return; }
      if (busy) return;
      if (input && input.value.trim() && !listening) {
        sendCurrentInput();
        return;
      }
      if (gradeDictation) {
        if (listening && recognition) {
          dictationAutoListen = false;
          try { recognition.stop(); } catch (error) { /* ignore */ }
        } else {
          dictationAutoListen = true;
          startListening();
        }
        return;
      }
      if (input && input.value.trim()) sendCurrentInput();
    });
  }

  if (input) {
    input.addEventListener('input', updateMicButton);
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      if (busy) return;
      const value = input.value.trim();
      if (!value) return;
      input.value = '';
      updateMicButton();
      handleUserText(value);
    });
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy) return;
    const value = input.value.trim();
    if (!value) return;
    input.value = '';
    updateMicButton();
    handleUserText(value);
  });

  root.querySelectorAll('.bagre-assistant-chips button').forEach(button => {
    button.addEventListener('click', () => {
      if (busy) return;
      handleUserText(button.dataset.chip || button.textContent);
    });
  });

  messagesEl.addEventListener('click', async event => {
    const speakButton = event.target.closest('[data-speak-id]');
    if (speakButton) {
      const target = messages.find(item => String(item.id) === String(speakButton.dataset.speakId));
      if (target) speakText(target.text);
      return;
    }
    const button = event.target.closest('[data-chat-action-id]');
    if (!button) return;
    const id = button.dataset.chatActionId;
    const handler = actionRegistry.get(id);
    if (!handler) return;
    // Retire les boutons de ce message après le choix.
    messages.forEach(message => {
      if (message.actions && message.actions.some(action => action.id === id)) message.actions = [];
    });
    actionRegistry.delete(id);
    persistConversation();
    renderMessages();
    try {
      await handler();
    } catch (error) {
      addMessage('assistant', `❌ Erreur inattendue : ${error?.message || error}`);
    }
  });

  if (!messages.length) addWelcome();
  else renderMessages();
}
