/**
 * Agent — module Mutuelle intégral (consultations + écritures sécurisées).
 * Utilise uniquement le client Supabase actif transmis par l'application.
 */

import { esc } from '../utils/format.js';
import { canWrite } from '../utils/permissions.js';
import { contextCardLine } from './contextLoader.js';
import { normalizeText, extractNumbers } from './phoneticNormalizer.js';

const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const MONTH_LABELS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const EVENT_CATEGORIES = ['Mariage', 'Baptême', 'Décès', 'Maladie / Autre dépense', 'Autres dépenses'];

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function fmtFCFA(value) {
  const n = Number(value) || 0;
  return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
}

function fmtDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (value || '—');
}

function keyOf(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function amountOf(row) {
  const v = Number(row && (row.montant ?? row.amount ?? 0));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

function displayName(profile) {
  if (!profile) return '—';
  if (profile.full_name) return String(profile.full_name).trim();
  return [profile.nom, profile.prenom].filter(Boolean).join(' ').trim() || profile.identifiant || '—';
}

export function isMainAdminProfile(profile) {
  if (!profile) return false;
  const role = String(profile.role || '').toLowerCase();
  const email = String(profile.email || profile.identifiant || '').toLowerCase();
  return role === 'super_admin' || role === 'admin' || profile.is_admin === true
    || email === 'admin@ceb-bagre.bf' || email === 'admin';
}

export function schoolYearStart(activeYear) {
  const match = String(activeYear || '').match(/(\d{4})/);
  if (match) return parseInt(match[1], 10);
  const now = new Date();
  return now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
}

export function resolveCotisYear(state = {}) {
  const active = String(state.activeSchoolYear || '').match(/^(\d{4})-(\d{4})$/);
  if (active) return active[0];
  const start = schoolYearStart(state.activeSchoolYear);
  return `${start}-${start + 1}`;
}

export function isMutuelleWriter(state = {}, data = null) {
  const profile = state.realProfile || state.profile || {};
  if (isMainAdminProfile(profile)) return false;
  let roleMut = String(profile.role_mutuelle || '').toLowerCase();
  if (!roleMut && data && Array.isArray(data.profiles)) {
    const me = data.profiles.find(p => String(p.id) === String(state.user?.id || profile.id || ''));
    if (me) roleMut = String(me.role_mutuelle || '').toLowerCase();
  }
  if (!roleMut) {
    try {
      if (window.__bagreMutuelleContext?.isActive?.()) roleMut = String(window.__bagreMutuelleContext?.role || '').toLowerCase();
    } catch (_) {}
  }
  return roleMut === 'president' || roleMut === 'tresorier';
}

/** Libellé d'une période : { value:'annee' | 'YYYY-MM', label } */
export function parsePeriod(normalizedText, state = {}) {
  const start = schoolYearStart(state.activeSchoolYear);
  let monthIndex = -1;
  let year = null;
  MONTHS.forEach((m, idx) => {
    if (new RegExp(`\\b${m}\\b`).test(normalizedText)) monthIndex = idx;
  });
  const yearMatch = normalizedText.match(/\b(20\d{2})\b/);
  if (yearMatch) year = parseInt(yearMatch[1], 10);
  if (monthIndex >= 0) {
    if (!year) {
      // Année scolaire : octobre-décembre = année de début, janvier-septembre = année suivante
      year = monthIndex >= 9 ? start : start + 1;
    }
    const value = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const label = `Arrêt Mensuel — ${MONTH_LABELS[monthIndex]} ${year}`;
    return { value, label, isAnnual: false, monthIndex };
  }
  const annual = {
    value: 'annee',
    label: `Bilan de la mutuelle ${start}-${start + 1}`,
    isAnnual: true,
    monthIndex: -1
  };
  return annual;
}

function periodDateRange(period, state) {
  const start = schoolYearStart(state.activeSchoolYear);
  if (period.isAnnual) return { startISO: `${start}-10-01`, endISO: `${start + 1}-09-30` };
  return { startISO: `${period.value}-01`, endISO: `${period.value}-31` };
}

function categoryOf(operation) {
  const type = String(operation?.type_operation || '').toLowerCase();
  if (type === 'entree') return 'Entrée activité';
  if (type !== 'depense') return 'Don';
  const raw = keyOf(operation.categorie);
  return EVENT_CATEGORIES.find(c => keyOf(c) === raw) || 'Maladie / Autre dépense';
}

export function mutuelleMembers(data, state = {}) {
  const profiles = Array.isArray(data?.profiles) ? data.profiles : [];
  const list = profiles.filter(p => p && !isMainAdminProfile(p));
  const current = state.realProfile || state.profile;
  if (current && !isMainAdminProfile(current) && !list.some(p => String(p.id) === String(current.id))) {
    list.unshift(current);
  }
  return list.map(profile => {
    const schoolName = profile.ecole_nom || profile.structure || '';
    return {
      id: String(profile.id),
      name: displayName(profile),
      schoolId: String(profile.school_id || profile.ecole_id || ''),
      schoolName,
      profile
    };
  }).filter(m => m.id);
}

export function buildMutuelleSummary(data, state = {}, periodOverride = null) {
  const year = resolveCotisYear(state);
  const period = periodOverride || { value: 'annee', label: `Bilan de la mutuelle ${year}`, isAnnual: true };
  const { startISO, endISO } = periodDateRange(period, state);
  const members = mutuelleMembers(data, state);
  const cotisations = Array.isArray(data?.cotisations) ? data.cotisations : [];
  const operations = Array.isArray(data?.operations) ? data.operations : [];

  const inRange = value => {
    const d = String(value || '').slice(0, 10);
    return !!d && d >= startISO && d <= endISO;
  };
  const isYearCot = row => {
    const y = row?.annee_scolaire;
    if (y == null || y === '') return true;
    return String(y) === year;
  };

  const periodCots = cotisations.filter(row => period.isAnnual
    ? (isYearCot(row) || inRange(row.date_paiement))
    : inRange(row.date_paiement));
  const periodOps = operations.filter(row => inRange(row.date_operation));
  const incomeOps = periodOps.filter(row => ['don', 'entree'].includes(String(row.type_operation || '').toLowerCase()));
  const depenseRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'depense');

  const fallbackAmount = (() => {
    const known = cotisations.map(row => Number(row?.montant)).find(v => Number.isFinite(v) && v > 0);
    return known || 0;
  })();

  const cotisationsTotal = periodCots.reduce((sum, row) => sum + (amountOf(row) || fallbackAmount), 0);
  const donsRows = incomeOps.filter(row => String(row.type_operation || '').toLowerCase() === 'don');
  const entreeRows = incomeOps.filter(row => String(row.type_operation || '').toLowerCase() === 'entree');
  const donsTotal = incomeOps.reduce((sum, row) => sum + amountOf(row), 0);
  const depensesTotal = depenseRows.reduce((sum, row) => sum + amountOf(row), 0);

  const catStat = (cat, list = depenseRows) => {
    const rows = list.filter(row => categoryOf(row) === cat);
    return { count: rows.length, amount: rows.reduce((sum, row) => sum + amountOf(row), 0), rows };
  };
  const categories = {
    Mariage: catStat('Mariage'),
    'Baptême': catStat('Baptême'),
    'Décès': catStat('Décès'),
    'Maladie / Autre dépense': catStat('Maladie / Autre dépense'),
    'Autres dépenses': catStat('Autres dépenses')
  };

  const paidSet = new Set(periodCots.map(row => String(row.profile_id || '')).filter(Boolean));
  const paidMembers = members.filter(m => paidSet.has(String(m.id)));
  const unpaidMembers = members.filter(m => !paidSet.has(String(m.id)));
  const solde = cotisationsTotal + donsTotal - depensesTotal;

  return {
    year, period, members, fallbackAmount,
    periodCots, periodOps, incomeOps, depenseRows, donsRows, entreeRows,
    cotisationsTotal, donsTotal, depensesTotal, solde,
    categories, paidSet, paidMembers, unpaidMembers,
    totalTeachers: members.length, upToDate: paidMembers.length,
    myPaid: paidSet.has(String(state.user?.id || state.profile?.id || ''))
  };
}

function listHtml(items, emptyLabel) {
  if (!items.length) return `<p style="color:#64748b;margin:6px 0">${esc(emptyLabel)}</p>`;
  return `<ul style="margin:6px 0 6px 18px;padding:0">${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
}

/**
 * Répond à une question libre sur la mutuelle.
 * Retourne { html } (réponse prête à afficher) ou null si non concerné.
 */
export function answerMutuelleQuery(normalizedText, data, state = {}) {
  const n = normalizedText || '';
  const period = parsePeriod(n, state);
  const s = buildMutuelleSummary(data, state, period);
  const scopeTitle = period.isAnnual ? s.period.label : s.period.label;
  const periodNote = period.isAnnual ? '' : '';

  // Questions ciblées
  const eventMention = /(bapteme|mariage|deces|maladie|depense|don)/.test(n);
  const unpaidIntent = /(pas pay|non pay|pas a jour|retard|impay|n a pas paye|n ont pas paye|doit encore|doivent encore|reste a payer)/.test(n)
    || /(qui|lesquels|quels|liste).*(doit|doivent|pas paye|pas cotise|non cotise)/.test(n);
  if (unpaidIntent && !eventMention) {
    const items = s.unpaidMembers.map(m => `<strong>${esc(m.name)}</strong>${m.schoolName ? ` — ${esc(m.schoolName)}` : ''}`);
    return {
      html: `<strong>🤝 Mutuelle ${esc(s.year)} — agents non à jour</strong><br>`
        + `<p style="margin:4px 0">${s.upToDate} agent(s) à jour sur ${s.totalTeachers}. Non payés : <strong style="color:#b91c1c">${s.unpaidMembers.length}</strong>.</p>`
        + listHtml(items, 'Tous les agents sont à jour ✅')
        + (s.fallbackAmount ? `<p style="color:#64748b;margin:4px 0">Cotisation annuelle de référence : ${esc(fmtFCFA(s.fallbackAmount))}.</p>` : '')
    };
  }

  if (/(liste|qui).*(a jour|paye|cotisant)|cotisant/.test(n)) {
    const items = s.paidMembers.map(m => `<strong>${esc(m.name)}</strong>${m.schoolName ? ` — ${esc(m.schoolName)}` : ''}`);
    return {
      html: `<strong>✅ Agents à jour — Mutuelle ${esc(s.year)}</strong><br>`
        + `<p style="margin:4px 0">${s.upToDate} cotisant(s) sur ${s.totalTeachers}.</p>`
        + listHtml(items, 'Aucune cotisation enregistrée pour cette période.')
    };
  }

  // Détail d'une catégorie
  const catMatchers = [
    ['Mariage', /\b(mariage|mariages|marie)\b/],
    ['Baptême', /\b(bapteme|baptemes|baptise|baptiser)\b/],
    ['Décès', /\b(deces|deces|enterrement|deuil)\b/],
    ['Maladie / Autre dépense', /\b(maladie|malades|sante)\b/]
  ];
  for (const [cat, re] of catMatchers) {
    if (re.test(n) && !/(enregistr|saluer|ajouter|ajoute|mettre|mets|faire|noter|nouveau|nouvelle|declarer)/.test(n)) {
      const st = s.categories[cat];
      return {
        html: `<strong>Mutuelle — ${esc(cat)} (${esc(scopeTitle)})</strong><br>`
          + `<p style="margin:4px 0">Nombre : <strong>${st.count}</strong> — Montant total : <strong style="color:#dc2626">${esc(fmtFCFA(st.amount))}</strong>.</p>`
          + listHtml(st.rows.map(r => `${esc(fmtDate(r.date_operation))} — ${esc(r.member_name || r.note || '—')} : <strong>${esc(fmtFCFA(amountOf(r)))}</strong>`), 'Aucun événement de ce type sur la période.')
      };
    }
  }

  if (/\bdons?\b/.test(n) && !/(enregistr|ajouter|ajoute|mettre|mets|faire|noter|nouveau)/.test(n)) {
    return {
      html: `<strong>Mutuelle — Dons (${esc(scopeTitle)})</strong><br>`
        + `<p style="margin:4px 0">Total des dons : <strong style="color:#16a34a">${esc(fmtFCFA(s.donsTotal))}</strong> (${s.donsRows.length} don(s)).</p>`
        + listHtml(s.donsRows.slice(0, 30).map(r => `${esc(fmtDate(r.date_operation))} — ${esc(r.member_name || r.note || '—')} : <strong>${esc(fmtFCFA(amountOf(r)))}</strong>`), 'Aucun don enregistré sur la période.')
    };
  }

  if (/\b(entrees?|recettes?|activite)\b/.test(n) && !/(enregistr|ajouter|ajoute|mettre|mets|faire|noter|nouvelle)/.test(n)) {
    const totalEntrees = s.cotisationsTotal + s.donsTotal;
    return {
      html: `<strong>Mutuelle — Entrées (${esc(scopeTitle)})</strong><br>`
        + `<p style="margin:4px 0">Cotisations : <strong>${esc(fmtFCFA(s.cotisationsTotal))}</strong> · Dons : <strong>${esc(fmtFCFA(s.donsTotal))}</strong> · Total des entrées : <strong style="color:#16a34a">${esc(fmtFCFA(totalEntrees))}</strong>.</p>`
        + listHtml(s.entreeRows.map(r => `${esc(fmtDate(r.date_operation))} — ${esc(r.note || r.member_name || 'Entrée')} : <strong>${esc(fmtFCFA(amountOf(r)))}</strong>`), 'Aucune entrée d’activité sur la période.')
    };
  }

  if (/\b(solde|caisse|reste|disponible)\b/.test(n) && !/(bilan|complet|resume)/.test(n)) {
    return {
      html: `<strong>💰 Solde en caisse — Mutuelle ${esc(s.year)}</strong><br>`
        + `<p style="margin:4px 0;font-size:15px">Solde restant en caisse : <strong style="color:#16a34a">${esc(fmtFCFA(s.solde))}</strong></p>`
        + `<p style="margin:4px 0;color:#475569">Cotisations ${esc(fmtFCFA(s.cotisationsTotal))} + Dons ${esc(fmtFCFA(s.donsTotal))} − Dépenses ${esc(fmtFCFA(s.depensesTotal))}.</p>`
    };
  }

  // Bilan complet (par défaut pour toute question mutuelle)
  const catLine = (label, st) => `<li>${esc(label)} : <strong>${st.count}</strong> — <span style="color:#dc2626">${esc(fmtFCFA(st.amount))}</span></li>`;
  return {
    html: `<strong>🤝 ${esc(scopeTitle)} — Mutuelle CEB</strong>`
      + `<p style="margin:4px 0;color:#475569">${period.isAnnual ? `Année scolaire ${esc(s.year)}` : `Période : ${esc(MONTH_LABELS[period.monthIndex] || '')} ${esc(s.year)}`}</p>`
      + `<ul style="margin:6px 0 6px 18px;padding:0">`
      + `<li>Enseignants de la CEB : <strong>${s.totalTeachers}</strong> — À jour : <strong style="color:#16a34a">${s.upToDate}</strong> — Non payés : <strong style="color:#b91c1c">${s.unpaidMembers.length}</strong></li>`
      + `<li>Cotisations encaissées : <strong style="color:#16a34a">${esc(fmtFCFA(s.cotisationsTotal))}</strong> (${s.periodCots.length} cotisant(s))</li>`
      + `<li>Dons : <strong style="color:#16a34a">${esc(fmtFCFA(s.donsTotal))}</strong> · Entrées d'activité : <strong style="color:#16a34a">${esc(fmtFCFA(s.entreeRows.reduce((t, r) => t + amountOf(r), 0)))}</strong></li>`
      + catLine('Mariages salués', s.categories.Mariage)
      + catLine('Baptêmes salués', s.categories['Baptême'])
      + catLine('Décès salués', s.categories['Décès'])
      + catLine('Maladies / autres dépenses', s.categories['Maladie / Autre dépense'])
      + catLine('Autres dépenses', s.categories['Autres dépenses'])
      + `<li>Total des dépenses : <strong style="color:#dc2626">${esc(fmtFCFA(s.depensesTotal))}</strong></li>`
      + `<li>Solde en caisse : <strong style="color:#16a34a;font-size:15px">${esc(fmtFCFA(s.solde))}</strong></li>`
      + `</ul>`
      + (periodNote ? `<p style="margin:4px 0;color:#64748b;font-size:12px">${esc(periodNote)}</p>` : '')
      + `<p style="margin:6px 0 0;color:#64748b;font-size:12px">Écrivez par exemple « qui n'a pas payé ? », « les mariages », « saluer un baptême de 5000 » ou « arrêt mensuel de mars ».</p>`
  };
}

function schoolLabel(school) {
  return school?.name || school?.id || '';
}

export function findMember(members, text) {
  const n = normalizeText(text || '');
  if (!n) return null;
  let best = null; let bestScore = 0;
  const qTokens = n.split(' ').filter(t => t.length > 1);
  members.forEach(m => {
    const nameTokens = normalizeText(m.name).split(' ').filter(Boolean);
    let hits = 0;
    nameTokens.forEach(nt => {
      if (qTokens.some(q => q === nt || (q.length >= 3 && nt.startsWith(q)) || (nt.length >= 3 && q.startsWith(nt)))) hits += 1;
    });
    const score = nameTokens.length ? hits / nameTokens.length : 0;
    if (score > bestScore) { bestScore = score; best = m; }
  });
  return bestScore >= 0.5 ? best : null;
}

export function findSchool(schools, text) {
  const n = normalizeText(text || '');
  if (!n) return null;
  let best = null; let bestScore = 0;
  schools.forEach(school => {
    const tokens = normalizeText(school.name || '').split(' ').filter(t => t.length > 2);
    if (!tokens.length) return;
    const hits = tokens.filter(t => n.includes(t)).length;
    const score = hits / tokens.length;
    if (score > bestScore) { bestScore = score; best = school; }
  });
  return bestScore >= 0.6 ? best : null;
}

/**
 * Construit une carte de confirmation pour une opération de mutuelle.
 * kind: 'don' | 'entree' | 'depense' | 'autre-depense'
 * parsed: { montant, category, memberName, schoolName, note }
 */
export function buildOperationCard(kind, parsed, ctx) {
  const { state, getSupabase, invalidate, refresh } = ctx;
  const data = ctx.data || {};
  const year = resolveCotisYear(state);
  const profile = state.realProfile || state.profile || {};
  const members = mutuelleMembers(data, state);
  const schools = Array.isArray(data.schools) ? data.schools.filter(s => s && s.id && s.name) : [];
  const writer = isMutuelleWriter(state, data);
  const writable = canWrite(state) && writer;

  const typeLabels = {
    don: 'Enregistrer un don',
    entree: 'Enregistrer une entrée (activité / recette)',
    depense: 'Saluer un événement',
    'autre-depense': 'Enregistrer une autre dépense'
  };
  const matchedMember = findMember(members, parsed.memberName || '');
  const matchedSchool = findSchool(schools, parsed.schoolName || '') || findSchool(schools, parsed.memberName || '');
  const defaultSchoolId = matchedSchool?.id
    || matchedMember?.schoolId
    || profile.school_id || profile.ecole_id
    || (schools.length === 1 ? schools[0].id : '');
  const categoryDefault = kind === 'depense'
    ? (EVENT_CATEGORIES.slice(0, 4).find(c => keyOf(c) === keyOf(parsed.category || '')) || 'Mariage')
    : (kind === 'don' ? 'Don' : (kind === 'entree' ? 'Entrée activité' : 'Autres dépenses'));

  const fields = [];
  if (kind === 'depense') {
    fields.push({
      name: 'category', label: 'Type d’événement', type: 'select',
      value: categoryDefault,
      options: EVENT_CATEGORIES.slice(0, 4).map(c => ({ value: c, label: c }))
    });
  }
  fields.push({
    name: 'school', label: 'École / CEB', type: 'select', value: defaultSchoolId || '',
    options: [{ value: '', label: '— Choisir une école —' }, ...schools.map(s => ({ value: s.id, label: s.name }))]
  });
  if (kind === 'don' || kind === 'depense') {
    fields.push({
      name: 'member', label: 'Nom du membre', type: 'text',
      value: matchedMember?.name || parsed.memberName || '', placeholder: 'Nom & Prénom', required: true
    });
  }
  fields.push({
    name: 'montant', label: 'Montant (FCFA)', type: 'number', value: parsed.montant || '', min: 1, required: true
  });
  fields.push({
    name: 'date', label: 'Date', type: 'date', value: todayISO()
  });
  fields.push({
    name: 'note', label: (kind === 'entree' || kind === 'autre-depense') ? 'Libellé / motif' : 'Note (facultatif)',
    type: 'text', value: parsed.note || '',
    placeholder: kind === 'entree' ? 'Ex. Kermesse, vente jardin…' : (kind === 'autre-depense' ? 'Motif exact de la dépense' : 'Observation'),
    required: kind === 'entree' || kind === 'autre-depense'
  });

  return {
    id: `mut-${kind}-${Date.now()}`,
    tone: kind === 'don' || kind === 'entree' ? 'info' : 'warn',
    title: `🤝 Mutuelle — ${typeLabels[kind]}`,
    context: contextCardLine(state),
    html: `<p style="margin:0 0 6px"><strong>${esc(typeLabels[kind])}</strong> — année scolaire <strong>${esc(year)}</strong>.</p>`
      + `<p style="margin:0;color:#475569;font-size:12px">Vérifiez les informations puis confirmez. L’écriture sera enregistrée dans la base active de la CEB.</p>`,
    fields,
    confirmLabel: '✅ Confirmer',
    cancelLabel: '❌ Annuler',
    onConfirm: async (values) => {
      if (!canWrite(state)) throw new Error('Écriture impossible : année scolaire verrouillée ou rôle non autorisé.');
      if (!isMutuelleWriter(state, data)) throw new Error('Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
      if (navigator.onLine === false) throw new Error('Hors ligne — lecture seule : enregistrement impossible.');
      const school = schools.find(s => String(s.id) === String(values.school));
      if (!school) throw new Error('Choisissez une école.');
      const montant = Number(String(values.montant || '').replace(',', '.'));
      if (!Number.isFinite(montant) || montant <= 0) throw new Error('Indiquez un montant en FCFA supérieur à 0.');
      const note = String(values.note || '').trim();
      const memberName = String(values.member || '').trim();
      if ((kind === 'don' || kind === 'depense') && !memberName) throw new Error('Indiquez le nom du membre.');
      if ((kind === 'entree' || kind === 'autre-depense') && !note) throw new Error('Indiquez le libellé ou le motif.');
      const supabase = typeof getSupabase === 'function' ? getSupabase() : getSupabase;
      if (!supabase) throw new Error('Client Supabase indisponible.');
      const type = kind === 'don' ? 'don' : (kind === 'entree' ? 'entree' : 'depense');
      const category = kind === 'don' ? 'Don' : (kind === 'entree' ? 'Entrée activité' : (kind === 'autre-depense' ? 'Autres dépenses' : String(values.category || categoryDefault)));
      const payload = {
        type_operation: type,
        categorie: category,
        school_id: String(school.id),
        school_name: school.name,
        member_name: memberName || note,
        montant,
        date_operation: String(values.date || todayISO()),
        note,
        annee_scolaire: year,
        recorded_by: state.user?.id || profile.id || null
      };
      let attempt = { ...payload };
      let lastError = null;
      for (let i = 0; i < 4; i += 1) {
        const { error } = await supabase.from('mutuelle_operations').insert(attempt);
        if (!error) { lastError = null; break; }
        lastError = error;
        const msg = String(error.message || '');
        if (/recorded_by|annee_scolaire|column/i.test(msg)) {
          delete attempt.recorded_by;
          if (/annee_scolaire/i.test(msg)) delete attempt.annee_scolaire;
          continue;
        }
        // Ancien schéma : type 'entree' refusé par la contrainte check -> enregistré comme don
        if (type === 'entree' && /type_operation|check|constraint/i.test(msg)) {
          attempt = { ...attempt, type_operation: 'don', categorie: 'Entrée activité' };
          continue;
        }
        break;
      }
      if (lastError) throw new Error(lastError.message || String(lastError));
      if (typeof invalidate === 'function') { invalidate('mutuelle_operations'); }
      try { if (window.__bagreMutuelleContext?.refresh) await window.__bagreMutuelleContext.refresh(); } catch (_) {}
      if (typeof refresh === 'function') refresh();
      const label = kind === 'don' ? `Don de ${fmtFCFA(montant)} enregistré pour ${memberName}`
        : kind === 'entree' ? `Entrée « ${note || memberName} » enregistrée : ${fmtFCFA(montant)}`
          : `Événement « ${category} » salué : ${fmtFCFA(montant)} pour ${memberName}`;
      return { html: `✅ <strong>${esc(label)}</strong> — ${esc(school.name)} (${esc(year)}).`, buttons: [{ label: 'Voir la mutuelle', action: 'navigate', view: 'mutuelle' }] };
    }
  };
}

/** Carte de confirmation pour encaisser / annuler une cotisation. */
export function buildCotisationCard(mode, parsed, ctx) {
  const { state, getSupabase, invalidate, refresh } = ctx;
  const data = ctx.data || {};
  const year = resolveCotisYear(state);
  const profile = state.realProfile || state.profile || {};
  const members = mutuelleMembers(data, state);
  const summary = buildMutuelleSummary(data, state);
  const matched = findMember(members, parsed.memberName || '');
  const amount = Number(parsed.montant) > 0 ? Number(parsed.montant) : (summary.fallbackAmount || 3000);

  const fields = [];
  if (members.length) {
    fields.push({
      name: 'member', label: 'Agent', type: 'select',
      value: matched?.id || '',
      options: [{ value: '', label: '— Choisir un agent —' }, ...members.map(m => ({ value: m.id, label: `${m.name}${m.schoolName ? ' — ' + m.schoolName : ''}${summary.paidSet.has(m.id) ? ' (payé)' : ''}` }))]
    });
  } else {
    fields.push({ name: 'memberName', label: 'Nom de l’agent', type: 'text', value: matched?.name || parsed.memberName || '', required: true });
  }
  if (mode === 'pay') {
    fields.push({ name: 'montant', label: 'Montant (FCFA)', type: 'number', value: amount, min: 1, required: true });
    fields.push({ name: 'date', label: 'Date de paiement', type: 'date', value: todayISO() });
  }

  return {
    id: `mut-cotis-${mode}-${Date.now()}`,
    tone: mode === 'cancel' ? 'danger' : 'info',
    title: mode === 'cancel' ? '⚠️ Mutuelle — Annuler une cotisation' : '🤝 Mutuelle — Encaisser une cotisation',
    context: contextCardLine(state),
    html: mode === 'cancel'
      ? `<p style="margin:0 0 6px;color:#b91c1c"><strong>Suppression de la cotisation</strong> de l’année <strong>${esc(year)}</strong>.</p><p style="margin:0;color:#475569;font-size:12px">Vérifiez l’agent avant de confirmer.</p>`
      : `<p style="margin:0 0 6px">Encaisser la cotisation annuelle <strong>${esc(year)}</strong>.</p><p style="margin:0;color:#475569;font-size:12px">Montant de référence : ${esc(fmtFCFA(summary.fallbackAmount || 3000))}. La date du paiement est enregistrée.</p>`,
    fields,
    confirmLabel: '✅ Confirmer',
    cancelLabel: '❌ Annuler',
    onConfirm: async (values) => {
      if (!canWrite(state)) throw new Error('Écriture impossible : année scolaire verrouillée ou rôle non autorisé.');
      if (!isMutuelleWriter(state, data)) throw new Error('Action réservée au Président(e) ou au Trésorier(ère) de la Mutuelle.');
      if (navigator.onLine === false) throw new Error('Hors ligne — lecture seule : enregistrement impossible.');
      const supabase = typeof getSupabase === 'function' ? getSupabase() : getSupabase;
      let member = members.find(m => String(m.id) === String(values.member));
      if (!member) {
        const name = String(values.memberName || parsed.memberName || '').trim();
        if (!name) throw new Error('Choisissez un agent.');
        const sName = (data.schools || []).find(s => keyOf(s.name) === keyOf(profile.ecole_nom || profile.structure)) || {};
        member = { id: '', name, schoolId: sName.id || '', schoolName: sName.name || profile.ecole_nom || '' };
      }
      if (!member.id) throw new Error('Choisissez un agent enregistré dans la liste.');
      const existing = Array.isArray(data.cotisations)
        ? data.cotisations.find(r => String(r.profile_id) === String(member.id) && (r.annee_scolaire == null || r.annee_scolaire === '' || String(r.annee_scolaire) === year))
        : null;
      if (mode === 'cancel') {
        if (!existing) throw new Error(`${member.name} n’a pas de cotisation enregistrée pour ${year}.`);
        const { error } = await supabase.from('mutuelle_cotisations').delete().eq('id', existing.id);
        if (error) throw new Error(error.message || String(error));
        if (typeof invalidate === 'function') invalidate('mutuelle_cotisations');
        try { if (window.__bagreMutuelleContext?.refresh) await window.__bagreMutuelleContext.refresh(); } catch (_) {}
        if (typeof refresh === 'function') refresh();
        return { html: `✅ Cotisation annulée pour <strong>${esc(member.name)}</strong> (${esc(year)}).` };
      }
      const montant = Number(String(values.montant || '').replace(',', '.'));
      if (!Number.isFinite(montant) || montant <= 0) throw new Error('Indiquez un montant en FCFA supérieur à 0.');
      const payload = {
        profile_id: member.id,
        agent_name: member.name,
        school_id: member.schoolId || null,
        school_name: member.schoolName || '',
        montant,
        date_paiement: String(values.date || todayISO()),
        annee_scolaire: year,
        recorded_by: state.user?.id || profile.id || null
      };
      let { error } = existing
        ? await supabase.from('mutuelle_cotisations').update(payload).eq('id', existing.id)
        : await supabase.from('mutuelle_cotisations').insert(payload);
      if (error && /recorded_by|column/i.test(error.message || '')) {
        const fallback = { ...payload }; delete fallback.recorded_by;
        ({ error } = existing
          ? await supabase.from('mutuelle_cotisations').update(fallback).eq('id', existing.id)
          : await supabase.from('mutuelle_cotisations').insert(fallback));
      }
      if (error) throw new Error(error.message || String(error));
      if (typeof invalidate === 'function') invalidate('mutuelle_cotisations');
      try { if (window.__bagreMutuelleContext?.refresh) await window.__bagreMutuelleContext.refresh(); } catch (_) {}
      if (typeof refresh === 'function') refresh();
      return { html: `✅ Cotisation de <strong>${esc(fmtFCFA(montant))}</strong> encaissée pour <strong>${esc(member.name)}</strong> (${esc(year)}).` };
    }
  };
}

export { extractNumbers };
