/**
 * 🤝 Mutuelle de la CEB — module partagé (mobile-first, transparent).
 * Lecture seule pour tous les utilisateurs de la CEB.
 * Écriture strictement réservée aux profils `role_mutuelle` = 'president'
 * ou 'tresorier'. L'Administrateur principal est exclu des listes et actions.
 */

import { esc } from '../utils/format.js';
import { exportPDF, downloadXLSX } from '../utils/export.js';
import { loadDirectoryProfiles, isMainAdmin } from '../utils/profileLite.js';
import { mergeSchoolChoices, resolveOfficialSchoolName, schoolNameKey } from '../utils/schools.js';

export const EVENT_CATEGORIES = ['Mariage', 'Baptême', 'Décès', 'Maladie / Autre dépense', 'Autres dépenses'];
const MONTH_NAMES = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
];
const ROLE_LABELS = { president: 'Président(e) de la Mutuelle', tresorier: 'Trésorier(ère) de la Mutuelle' };

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function keyOf(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function fmtFCFA(value) {
  const n = Number(value) || 0;
  return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
}

function fmtDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : (value || '—');
}

function displayName(profile) {
  if (!profile) return '—';
  if (profile.full_name) return String(profile.full_name).trim();
  return [profile.nom, profile.prenom].filter(Boolean).join(' ').trim() || '—';
}

function amountOf(row, fallback = 0) {
  const value = Number(row && (row.montant ?? row.amount ?? 0));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function categoryOf(operation) {
  const type = String(operation && operation.type_operation || '').toLowerCase();
  if (type === 'entree') return 'Entrée activité';
  if (type !== 'depense') return 'Don';
  const raw = keyOf(operation && operation.categorie);
  const match = EVENT_CATEGORIES.find(category => keyOf(category) === raw);
  return match || 'Maladie / Autre dépense';
}

function schoolYearStart(activeYear) {
  const match = String(activeYear || '').match(/(\d{4})/);
  if (match) return parseInt(match[1], 10);
  const now = new Date();
  return now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
}

function buildPeriods(startYear) {
  const periods = [{ value: 'annee', label: `Bilan de la mutuelle ${startYear}-${startYear + 1}` }];
  for (let i = 0; i < 12; i++) {
    const monthIndex = (9 + i) % 12;
    const year = startYear + Math.floor((9 + i) / 12);
    const month = String(monthIndex + 1).padStart(2, '0');
    periods.push({
      value: `${year}-${month}`,
      label: `Arrêt Mensuel — ${MONTH_NAMES[monthIndex]} ${year}`
    });
  }
  return periods;
}

async function safeCall(fn, fallback = { data: [], error: null }) {
  try {
    const result = await fn();
    return result || fallback;
  } catch (error) {
    return { ...fallback, error };
  }
}

export function mountMutuelleView({ container, state, supabase, isActive = () => true }) {
  if (!container) return;
  const currentProfile = state.realProfile || state.profile || {};
  const mutCebName = String(currentProfile.structure || currentProfile.ceb || '').trim();
  const currentId = currentProfile.id || (state.user && state.user.id) || '';
  const startYear = schoolYearStart(state.activeSchoolYear);
  const cotisationYear = state.activeSchoolYear || `${startYear}-${startYear + 1}`;
  const periods = buildPeriods(startYear);

  container.innerHTML = '';
  const root = document.createElement('div');
  root.id = 'mutuelleRoot';
  root.className = 'mutuelle-root';
  container.appendChild(root);

  const model = {
    loading: true,
    loadedOnce: false,
    error: '',
    tablesWarning: '',
    roleColumnMissing: false,
    schools: [],
    members: [],
    cotisations: [],
    operations: [],
    rolesById: {},
    currentRole: currentProfile.role_mutuelle || '',
    selectedSchoolId: '',
    statusFilter: 'all',
    search: '',
    operationPanel: '',
    selectedPeriod: 'annee',
    cotisationAmount: '',
    message: '',
    messageTone: 'info',
    busy: false
  };

  function canWriteNow() {
    if (isMainAdmin(currentProfile)) return false;
    const role = String(model.currentRole || '').toLowerCase();
    return role === 'president' || role === 'tresorier';
  }

  function isCurrentYearCotisation(row) {
    if (!row) return false;
    const year = row.annee_scolaire;
    if (year == null || year === '') return true;
    return String(year) === String(cotisationYear);
  }

  // Montant de la cotisation annuelle défini par le bureau de la mutuelle
  // (repris de la dernière cotisation enregistrée, ou saisi dans le module).
  function configuredCotisationAmount() {
    const value = Number(model.cotisationAmount);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function paidRowsForYear() {
    return model.cotisations.filter(isCurrentYearCotisation);
  }

  function paidSet() {
    return new Set(paidRowsForYear().map(row => String(row.profile_id || '')).filter(Boolean));
  }

  function selectedSchool() {
    return model.schools.find(school => String(school.id) === String(model.selectedSchoolId)) || null;
  }

  function memberSchoolMatches(member, school) {
    if (!school) return false;
    if (String(member.schoolId || '') && String(member.schoolId) === String(school.id)) return true;
    const schoolKey = schoolNameKey(school.name);
    return !!schoolKey && member.schoolKey === schoolKey;
  }

  function agentsForSchool(school) {
    if (!school) return [];
    return model.members
      .filter(member => memberSchoolMatches(member, school))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  function bureauName(role) {
    const id = Object.keys(model.rolesById).find(key => String(model.rolesById[key]).toLowerCase() === role);
    if (!id) {
      if (String(model.currentRole || '').toLowerCase() === role) return displayName(currentProfile);
      return '';
    }
    const member = model.members.find(item => String(item.id) === String(id));
    if (member) return member.name;
    return displayName({});
  }

  async function loadAll() {
    const firstLoad = !model.loadedOnce;
    if (firstLoad) {
      model.loading = true;
      paint();
    }

    const [dirRes, schoolsRes, cotRes, opsRes, roleRes] = await Promise.all([
      safeCall(() => loadDirectoryProfiles(supabase), { data: [], error: null }),
      safeCall(() => supabase.from('schools').select('id,name,ceb').order('name')),
      safeCall(() => supabase.from('mutuelle_cotisations').select('*').order('date_paiement', { ascending: false })),
      safeCall(() => supabase.from('mutuelle_operations').select('*').order('date_operation', { ascending: false })),
      safeCall(() => supabase.from('profiles').select('id,role_mutuelle'))
    ]);

    model.error = '';
    if (dirRes.error) {
      model.error = `Impossible de charger les agents de la CEB : ${dirRes.error.message || dirRes.error}`;
    }

    const schoolChoices = mergeSchoolChoices(schoolsRes.data || []);
    const usable = schoolChoices.filter(school => !school.isFallback);
    model.schools = usable.length ? usable : schoolChoices;

    const rawProfiles = (dirRes.data || []).filter(profile => profile && !isMainAdmin(profile));
    model.members = rawProfiles.map(profile => {
      const rawId = String(profile.school_id || profile.ecole_id || '');
      const rawName = profile.ecole_nom || profile.structure || '';
      const canonical = resolveOfficialSchoolName(rawName);
      const found = model.schools.find(school => String(school.id) === rawId)
        || model.schools.find(school => schoolNameKey(school.name) === schoolNameKey(canonical));
      return {
        id: profile.id,
        name: displayName(profile),
        profile,
        schoolId: found ? String(found.id) : rawId,
        schoolName: found ? found.name : (canonical || ''),
        schoolKey: schoolNameKey(found ? found.name : canonical)
      };
    }).filter(member => member.id);

    const warnings = [];
    if (cotRes.error) {
      warnings.push("Cotisations : " + (cotRes.error.message || cotRes.error));
      model.cotisations = [];
    } else {
      model.cotisations = Array.isArray(cotRes.data) ? cotRes.data : [];
    }
    if (!configuredCotisationAmount()) {
      const known = model.cotisations
        .map(row => Number(row && row.montant))
        .find(value => Number.isFinite(value) && value > 0);
      if (known) model.cotisationAmount = known;
    }
    if (opsRes.error) {
      warnings.push("Opérations : " + (opsRes.error.message || opsRes.error));
      model.operations = [];
    } else {
      model.operations = Array.isArray(opsRes.data) ? opsRes.data : [];
    }
    model.tablesWarning = warnings.length
      ? `Base Mutuelle incomplète (${warnings.join(' · ')}). Appliquez la migration supabase/migrations/012_mutuelle.sql.`
      : '';

    if (roleRes.error) {
      const message = String(roleRes.error.message || roleRes.error || '');
      model.roleColumnMissing = /role_mutuelle|column|schema cache/i.test(message);
      model.currentRole = currentProfile.role_mutuelle || '';
      model.rolesById = {};
    } else {
      model.roleColumnMissing = false;
      model.rolesById = {};
      (roleRes.data || []).forEach(row => {
        if (row && row.id && row.role_mutuelle) model.rolesById[String(row.id)] = String(row.role_mutuelle);
      });
      if (currentId && Object.prototype.hasOwnProperty.call(model.rolesById, String(currentId))) {
        model.currentRole = model.rolesById[String(currentId)];
      } else {
        model.currentRole = currentProfile.role_mutuelle || '';
      }
    }

    if (model.selectedSchoolId && !model.schools.some(school => String(school.id) === String(model.selectedSchoolId))) {
      model.selectedSchoolId = '';
    }

    model.loadedOnce = true;
    model.loading = false;
    paint();
  }

  function closingSnapshot(periodValue) {
    const selected = periods.find(period => period.value === periodValue) || periods[0];
    const isAnnual = selected.value === 'annee';
    const startISO = `${startYear}-10-01`;
    const endISO = `${startYear + 1}-09-30`;

    const inDateRange = value => {
      const date = String(value || '').slice(0, 10);
      if (!date) return false;
      if (isAnnual) return date >= startISO && date <= endISO;
      return date.slice(0, 7) === selected.value;
    };

    const periodCots = model.cotisations.filter(row => {
      if (isAnnual) return isCurrentYearCotisation(row) || inDateRange(row.date_paiement);
      return inDateRange(row.date_paiement);
    });
    const periodOps = model.operations.filter(row => inDateRange(row.date_operation));

    const fallbackAmount = configuredCotisationAmount();
    const cotisationsTotal = periodCots.reduce(
      (sum, row) => sum + amountOf(row, fallbackAmount),
      0
    );
    const incomeOps = periodOps.filter(row => {
      const t = String(row.type_operation || '').toLowerCase();
      return t === 'don' || t === 'entree';
    });
    const depenseRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'depense');
    const donsTotal = incomeOps.reduce((sum, row) => sum + amountOf(row), 0);
    const depensesTotal = depenseRows.reduce((sum, row) => sum + amountOf(row), 0);

    // Lignes du grand livre du Bilan (Date | Libellé | Catégorie | Entrées (+) | Sorties (-))
    const ledgerRows = [];
    periodCots.forEach(row => {
      ledgerRows.push({
        date: row.date_paiement || row.created_at || '',
        libelle: row.agent_name || (model.members.find(m => String(m.id) === String(row.profile_id))?.name) || 'Cotisation',
        category: 'Cotisation',
        entry: amountOf(row, fallbackAmount),
        sortie: 0
      });
    });
    incomeOps.forEach(row => {
      ledgerRows.push({
        date: row.date_operation || row.created_at || '',
        libelle: row.note || row.member_name || 'Entrée',
        category: 'Entrée activité',
        entry: amountOf(row),
        sortie: 0
      });
    });
    depenseRows.forEach(row => {
      const isAutre = categoryOf(row) === 'Autres dépenses';
      ledgerRows.push({
        date: row.date_operation || row.created_at || '',
        libelle: row.note || row.member_name || (isAutre ? 'Autre dépense' : 'Dépense'),
        category: isAutre ? 'Autre dépense' : 'Dépense',
        entry: 0,
        sortie: amountOf(row)
      });
    });
    ledgerRows.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const categoryStat = category => {
      const rows = depenseRows.filter(row => categoryOf(row) === category);
      return { count: rows.length, amount: rows.reduce((sum, row) => sum + amountOf(row), 0) };
    };

    const categories = {
      Mariage: categoryStat('Mariage'),
      'Baptême': categoryStat('Baptême'),
      'Décès': categoryStat('Décès'),
      'Maladie / Autre dépense': categoryStat('Maladie / Autre dépense')
    };

    const paid = paidSet();
    const upToDate = model.members.filter(member => paid.has(String(member.id))).length;
    const solde = cotisationsTotal + donsTotal - depensesTotal;

    return {
      selected,
      isAnnual,
      totalTeachers: model.members.length,
      upToDate,
      cotisationsTotal,
      donsTotal,
      categories,
      depensesTotal,
      solde,
      periodCots,
      periodOps,
      ledgerRows
    };
  }

  function checklistHTML() {
    if (!model.selectedSchoolId) {
      return `<div class="card" style="background:#f8fafc;border:1px dashed #cbd5e1"><p style="margin:0;color:#475569">Choisissez une <strong>École</strong> pour afficher tous les agents de cette école et leur bouton <strong>Encaisser la cotisation</strong>.</p></div>`;
    }
    const school = selectedSchool();
    const agents = agentsForSchool(school);
    const paid = paidSet();
    const canWrite = canWriteNow();
    const search = model.search.trim().toLowerCase();
    const filtered = agents.filter(member => {
      const isPaid = paid.has(String(member.id));
      if (model.statusFilter === 'paid' && !isPaid) return false;
      if (model.statusFilter === 'unpaid' && isPaid) return false;
      if (search && !member.name.toLowerCase().includes(search)) return false;
      return true;
    });
    const rows = filtered.map(member => {
      const isPaid = paid.has(String(member.id));
      const toggle = canWrite
        ? `<label class="mut-toggle" style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-weight:800;color:${isPaid ? '#15803d' : '#475569'}">
            <input type="checkbox" data-mut-toggle="${esc(member.id)}" ${isPaid ? 'checked' : ''} style="width:22px;height:22px;accent-color:#15803d">
            <span>${isPaid ? 'Payé ✅ — Annuler' : 'Encaisser la cotisation'}</span>
          </label>`
        : `<span style="font-weight:800;color:${isPaid ? '#15803d' : '#b91c1c'}">${isPaid ? 'À jour ✅' : 'Non payé ❌'}</span>`;
      return `<div class="mut-agent-row" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;margin-bottom:8px">
        <div><strong>${esc(member.name)}</strong><div style="font-size:12px;color:#64748b">${esc(member.schoolName || (school && school.name) || '—')}</div></div>
        ${toggle}
      </div>`;
    }).join('');

    return `<div>
      <p style="margin:0 0 10px;color:#475569"><strong>${esc(school ? school.name : '')}</strong> — ${agents.length} agent(s), ${agents.filter(member => paid.has(String(member.id))).length} à jour.</p>
      <div class="mut-checklist">${rows || '<div class="empty">Aucun agent correspondant à ce filtre dans cette école.</div>'}</div>
    </div>`;
  }

  function paidListHTML() {
    const rows = paidRowsForYear()
      .map(row => {
        const member = model.members.find(item => String(item.id) === String(row.profile_id));
        return {
          name: row.agent_name || (member && member.name) || '—',
          school: row.school_name || (member && member.schoolName) || '—',
          montant: amountOf(row, configuredCotisationAmount()),
          date: row.date_paiement || row.created_at || ''
        };
      })
      .sort((a, b) => String(a.school).localeCompare(String(b.school), 'fr') || String(a.name).localeCompare(String(b.name), 'fr'));

    return `<h4 style="margin:18px 0 8px">✅ Liste nominative des cotisants à jour</h4>
      <p style="margin:0 0 8px;color:#475569;font-size:13px">${rows.length} cotisant(s) à jour — visible par tous pour la transparence.</p>
      <div class="table-wrap" style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;min-width:520px">
          <thead><tr>
            <th style="text-align:left">Nom &amp; Prénom</th>
            <th style="text-align:left">École</th>
            <th style="text-align:right">Montant (FCFA)</th>
            <th style="text-align:center">Date de paiement</th>
          </tr></thead>
          <tbody>
            ${rows.map(row => `<tr>
              <td><strong>${esc(row.name)}</strong></td>
              <td>${esc(row.school)}</td>
              <td style="text-align:right;color:#16a34a;font-weight:700">${esc(fmtFCFA(row.montant))}</td>
              <td style="text-align:center">${esc(fmtDate(row.date))}</td>
            </tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#64748b">Aucune cotisation enregistrée pour cette année.</td></tr>'}
          </tbody>
        </table>
      </div>`;
  }

  function operationFormHTML() {
    if (!model.operationPanel || !canWriteNow()) return '';
    const isDon = model.operationPanel === 'don';
    const isEntree = model.operationPanel === 'entree';
    const isAutre = model.operationPanel === 'autre-depense';
    const isDepense = model.operationPanel === 'depense' || isAutre;
    const selectedSchoolId = model.selectedSchoolId || '';
    const title = isDon ? '💝 Enregistrer un don' : (isEntree ? '📈 Enregistrer une entrée (activité / recette)' : (isAutre ? '💸 Enregistrer une autre dépense' : '💐 Saluer un événement'));
    const borderColor = isDon || isEntree ? '#15803d' : (isAutre ? '#dc2626' : '#b45309');
    const noteLabel = isEntree ? 'Libellé de l\'entrée (ex. Kermesse, Vente jardin scolaire...)' : (isAutre ? 'Motif / Libellé de la dépense' : 'Note');
    const notePlaceholder = isEntree ? 'Nom exact de l\'entrée' : (isAutre ? 'Motif exact de la dépense' : 'Observation (facultatif)');
    const showCategory = model.operationPanel === 'depense';
    return `<div class="card" style="margin-top:12px;border-left:4px solid ${borderColor};background:#f8fafc">
      <h4 style="margin:0 0 10px">${title}</h4>
      <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
        ${showCategory ? `<div class="form-group" style="margin:0;min-width:210px"><label for="mutOpCategory">Catégorie d'événement</label>
          <select id="mutOpCategory">${EVENT_CATEGORIES.filter(c => c !== 'Autres dépenses').map(category => `<option value="${esc(category)}">${esc(category)}</option>`).join('')}</select></div>` : ''}
        <div class="form-group" style="margin:0;min-width:230px;flex:1"><label for="mutOpSchool">École</label>
          <select id="mutOpSchool"><option value="">-- Choisir une école --</option>
            ${model.schools.map(school => `<option value="${esc(school.id)}"${String(school.id) === String(selectedSchoolId) ? ' selected' : ''}>${esc(school.name)}</option>`).join('')}
          </select></div>
        <div class="form-group" style="margin:0;min-width:220px;flex:1"><label for="mutOpMember">Nom du membre</label>
          <input id="mutOpMember" list="mutMemberNames" placeholder="Nom & Prénom">
          <datalist id="mutMemberNames">${model.members.map(member => `<option value="${esc(member.name)}"></option>`).join('')}</datalist></div>
        <div class="form-group" style="margin:0;min-width:150px"><label for="mutOpAmount">Montant (FCFA)</label>
          <input id="mutOpAmount" type="number" min="1" step="1" inputmode="numeric" placeholder="0"></div>
        <div class="form-group" style="margin:0;min-width:160px"><label for="mutOpDate">Date (automatique)</label>
          <input id="mutOpDate" type="text" value="${esc(fmtDate(todayISO()))}" readonly></div>
        <div class="form-group" style="margin:0;min-width:220px;flex:1"><label for="mutOpNote">${noteLabel}</label>
          <input id="mutOpNote" placeholder="${notePlaceholder}"></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button type="button" class="btn" data-mut-action="save-operation">💾 Enregistrer</button>
        <button type="button" class="btn secondary" data-mut-action="cancel-operation">Annuler</button>
      </div>
    </div>`;
  }

  function operationsListHTML() {
    const rows = model.operations
      .slice()
      .sort((a, b) => String(b.date_operation || '').localeCompare(String(a.date_operation || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .slice(0, 200);
    return `<h4 style="margin:18px 0 8px">📜 Journal des dons et événements salués</h4>
      <div class="table-wrap" style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;min-width:760px">
          <thead><tr>
            <th>Date</th><th>Type</th><th>Catégorie</th><th>École</th><th>Membre</th><th style="text-align:right">Montant</th><th>Note</th>
          </tr></thead>
          <tbody>
            ${rows.map(row => {
              const type = String(row.type_operation || '').toLowerCase();
              const isDon = type === 'don';
              const isEntree = type === 'entree';
              const category = categoryOf(row);
              const isAutre = category === 'Autres dépenses';
              const typeLabel = isDon ? 'Don' : (isEntree ? 'Entrée' : (isAutre ? 'Autre dépense' : 'Dépense'));
              const typeColor = (isDon || isEntree) ? '#16a34a' : '#dc2626';
              return `<tr>
                <td>${esc(fmtDate(row.date_operation))}</td>
                <td style="font-weight:700;color:${typeColor}">${esc(typeLabel)}</td>
                <td>${esc(isDon ? 'Don' : category)}</td>
                <td>${esc(row.school_name || '—')}</td>
                <td>${esc(row.member_name || '—')}</td>
                <td style="text-align:right;font-weight:700;color:${typeColor}">${esc(fmtFCFA(amountOf(row)))}</td>
                <td>${esc(row.note || '—')}</td>
              </tr>`;
            }).join('') || '<tr><td colspan="7" style="text-align:center;color:#64748b">Aucune opération enregistrée.</td></tr>'}
          </tbody>
        </table>
      </div>`;
  }

  function closingSheetHTML(snapshot) {
    const presidentName = bureauName('president');
    const tresorierName = bureauName('tresorier');
    const title = snapshot.isAnnual
      ? `Bilan de la mutuelle — ${cotisationYear}`
      : `Arrêt Mensuel — ${snapshot.selected.label.replace(/^Arrêt Mensuel — /, '')}`;
    const periodOps = Array.isArray(snapshot.periodOps) ? snapshot.periodOps : [];
    const incomeOps = periodOps.filter(row => {
      const t = String(row.type_operation || '').toLowerCase();
      return t === 'don' || t === 'entree';
    });
    const depenseRows = periodOps.filter(row => String(row.type_operation || '').toLowerCase() === 'depense');
    const eventCats = ['Mariage', 'Baptême', 'Décès'];
    const eventStats = eventCats.map(cat => {
      const rows = depenseRows.filter(row => categoryOf(row) === cat);
      const label = cat === 'Mariage' ? 'Mariages salués' : (cat === 'Baptême' ? 'Baptêmes salués' : 'Décès salués');
      return { cat, label, count: rows.length, amount: rows.reduce((s, r) => s + amountOf(r), 0) };
    });
    const eventsTotal = eventStats.reduce((s, g) => s + g.amount, 0);
    const autresDepensesRows = depenseRows.filter(row => !eventCats.includes(categoryOf(row)));
    const autresDepensesTotal = autresDepensesRows.reduce((s, r) => s + amountOf(r), 0);
    const totalEntrees = snapshot.cotisationsTotal + snapshot.donsTotal;
    const totalSorties = snapshot.depensesTotal;
    const cell = (text, style = '') => `<td style="border:1px solid #cbd5e1;padding:6px 10px;${style}">${esc(text)}</td>`;
    const tableStyle = 'width:100%;max-width:760px;margin:0 auto;border-collapse:collapse;table-layout:fixed;font-size:11.5px';
    const thStyle = 'border:1px solid #cbd5e1;padding:6px 10px;background:#f1f5f9';
    return `<div id="mutClosingSheet" class="mutuelle-closing-sheet" style="width:100%;max-width:100%;background:#fff;color:#111827;padding:12px 14px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.45;break-inside:avoid;page-break-inside:avoid">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:2px solid #0f3d23;padding-bottom:8px">
        <div><div style="font-weight:900;font-size:15px;color:#0f3d23">${esc(mutCebName.toUpperCase())}</div><div style="font-weight:700">MUTUELLE DE LA CEB</div></div>
        <div style="text-align:right"><div style="font-weight:800">Burkina Faso</div><div>La Patrie ou la Mort, nous vaincrons</div></div>
      </div>
      <h2 style="text-align:center;font-size:15px;margin:10px 0 4px;text-transform:uppercase"><u>${esc(title)}</u></h2>
      <div style="text-align:center;margin-bottom:8px">Année scolaire : <strong>${esc(cotisationYear)}</strong></div>
      <div style="text-align:center;margin-bottom:6px;font-size:11.5px;color:#475569">Enseignants de la CEB : <strong>${esc(String(snapshot.totalTeachers))}</strong> — À jour : <strong>${esc(String(snapshot.upToDate))}</strong></div>

      <!-- Sous-tableau 1 : ENTRÉES (Recettes) -->
      <table style="${tableStyle};margin-top:10px">
        <colgroup><col style="width:52%"><col style="width:24%"><col style="width:24%"></colgroup>
        <thead>
          <tr><th colspan="3" style="border:1px solid #cbd5e1;padding:6px 10px;background:#dcfce7;color:#166534;font-weight:800;text-align:left">ENTRÉES (Recettes)</th></tr>
          <tr>
            <th style="${thStyle};text-align:left">Nom de l'entrée</th>
            <th style="${thStyle};text-align:center">Détail / Nombre</th>
            <th style="${thStyle};text-align:right">Montant (FCFA)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            ${cell('Cotisations annuelles des membres', 'text-align:left;color:#16a34a;font-weight:600')}
            ${cell(`${snapshot.periodCots.length} cotisant(s) à jour`, 'text-align:center')}
            ${cell(fmtFCFA(snapshot.cotisationsTotal), 'text-align:right;color:#16a34a;font-weight:700')}
          </tr>
          ${incomeOps.map(op => {
            const isDon = String(op.type_operation || '').toLowerCase() === 'don';
            return `<tr>
              ${cell(op.note || op.member_name || 'Entrée', 'text-align:left;color:#16a34a;font-weight:600')}
              ${cell(isDon ? 'Don' : 'Entrée activité', 'text-align:center')}
              ${cell(fmtFCFA(amountOf(op)), 'text-align:right;color:#16a34a;font-weight:700')}
            </tr>`;
          }).join('')}
          <tr>
            ${cell('TOTAL DES ENTRÉES', 'text-align:left;font-weight:800;background:#f0fdf4;color:#16a34a')}
            ${cell('', 'background:#f0fdf4')}
            ${cell(fmtFCFA(totalEntrees), 'text-align:right;font-weight:800;background:#f0fdf4;color:#16a34a')}
          </tr>
        </tbody>
      </table>

      <!-- Sous-tableau 2 : ÉVÉNEMENTS SOCIAUX SALUÉS -->
      <table style="${tableStyle};margin-top:12px">
        <colgroup><col style="width:52%"><col style="width:24%"><col style="width:24%"></colgroup>
        <thead>
          <tr><th colspan="3" style="border:1px solid #cbd5e1;padding:6px 10px;background:#fee2e2;color:#b91c1c;font-weight:800;text-align:left">ÉVÉNEMENTS SOCIAUX SALUÉS</th></tr>
          <tr>
            <th style="${thStyle};text-align:left">Événement salué</th>
            <th style="${thStyle};text-align:center">Nombre</th>
            <th style="${thStyle};text-align:right">Montant (FCFA)</th>
          </tr>
        </thead>
        <tbody>
          ${eventStats.map(g => `<tr>
            ${cell(g.label, 'text-align:left;color:#dc2626;font-weight:600')}
            ${cell(String(g.count), 'text-align:center')}
            ${cell(fmtFCFA(g.amount), 'text-align:right;color:#dc2626;font-weight:700')}
          </tr>`).join('')}
          <tr>
            ${cell('Sous-total Événements salués', 'text-align:left;font-weight:800;background:#fef2f2;color:#dc2626')}
            ${cell(String(eventStats.reduce((s, g) => s + g.count, 0)), 'text-align:center;background:#fef2f2;font-weight:700;color:#dc2626')}
            ${cell(fmtFCFA(eventsTotal), 'text-align:right;font-weight:800;background:#fef2f2;color:#dc2626')}
          </tr>
        </tbody>
      </table>

      <!-- Sous-tableau 3 : AUTRES DÉPENSES -->
      <table style="${tableStyle};margin-top:12px">
        <colgroup><col style="width:76%"><col style="width:24%"></colgroup>
        <thead>
          <tr><th colspan="2" style="border:1px solid #cbd5e1;padding:6px 10px;background:#fee2e2;color:#b91c1c;font-weight:800;text-align:left">AUTRES DÉPENSES</th></tr>
          <tr>
            <th style="${thStyle};text-align:left">Nom de la dépense</th>
            <th style="${thStyle};text-align:right">Montant (FCFA)</th>
          </tr>
        </thead>
        <tbody>
          ${autresDepensesRows.map(op => `<tr>
            ${cell(op.note || op.member_name || 'Dépense', 'text-align:left;color:#dc2626;font-weight:600')}
            ${cell(fmtFCFA(amountOf(op)), 'text-align:right;color:#dc2626;font-weight:700')}
          </tr>`).join('') || `<tr><td colspan="2" style="border:1px solid #cbd5e1;padding:6px 10px;text-align:center;color:#64748b">Aucune autre dépense.</td></tr>`}
          <tr>
            ${cell('Sous-total Autres dépenses', 'text-align:left;font-weight:800;background:#fef2f2;color:#dc2626')}
            ${cell(fmtFCFA(autresDepensesTotal), 'text-align:right;font-weight:800;background:#fef2f2;color:#dc2626')}
          </tr>
        </tbody>
      </table>

      <!-- Bloc récapitulatif final -->
      <table style="${tableStyle};margin-top:14px">
        <colgroup><col style="width:76%"><col style="width:24%"></colgroup>
        <tbody>
          <tr>
            ${cell('TOTAL DES SORTIES (Événements salués + Autres dépenses)', 'text-align:left;font-weight:800;background:#fef2f2;color:#dc2626')}
            ${cell(fmtFCFA(totalSorties), 'text-align:right;font-weight:800;background:#fef2f2;color:#dc2626')}
          </tr>
          <tr>
            <td style="border:1px solid #cbd5e1;padding:6px 10px;text-align:left;font-weight:800;color:#16a34a;font-size:1.6rem">MONTANT RESTANT EN CAISSE</td>
            <td style="border:1px solid #cbd5e1;padding:6px 10px;text-align:right;font-weight:800;color:#16a34a;font-size:1.6rem">${esc(fmtFCFA(snapshot.solde))}</td>
          </tr>
        </tbody>
      </table>

      <div style="display:flex;justify-content:space-between;gap:20px;margin-top:24px;font-size:11.5px">
        <div style="width:48%;text-align:center">
          <div style="font-weight:700;margin-bottom:36px">Le/La Trésorier(ère) de la Mutuelle</div>
          <div style="border-top:1px solid #111827;padding-top:4px">${esc(tresorierName || 'Signature et nom')}</div>
        </div>
        <div style="width:48%;text-align:center">
          <div style="font-weight:700;margin-bottom:36px">Le/La Président(e) de la Mutuelle</div>
          <div style="border-top:1px solid #111827;padding-top:4px">${esc(presidentName || 'Signature et nom')}</div>
        </div>
      </div>
      <div style="text-align:right;margin-top:8px;font-size:10px;color:#475569">Fait le ${esc(fmtDate(todayISO()))}</div>
    </div>`;
  }

  function personalStatusHTML() {
    const myPaid = paidSet().has(String(currentId));
    const amount = configuredCotisationAmount();
    const label = amount
      ? `Ma cotisation annuelle (${fmtFCFA(amount)})`
      : 'Ma cotisation annuelle de la mutuelle';
    return `<section class="card" style="margin-bottom:14px">
      <h3 style="margin:0 0 8px">👤 ${esc(label)}</h3>
      <div style="padding:12px 14px;border-radius:10px;border:1px solid ${myPaid ? '#86efac' : '#fca5a5'};background:${myPaid ? '#f0fdf4' : '#fef2f2'};color:${myPaid ? '#166534' : '#b91c1c'};font-weight:800;font-size:15px">
        ${esc(label)} : ${myPaid ? 'À jour ✅' : 'Non encore enregistrée'}
      </div>
      <p style="margin:10px 0 0;color:#64748b;font-size:13px">🔒 La liste nominative des cotisants et la liste des agents par école sont visibles uniquement par le Président(e) et le Trésorier(ère) de la Mutuelle.</p>
    </section>`;
  }

  function renderShell() {
    if (model.loading && !model.loadedOnce) {
      return `<div class="card"><p style="color:#64748b;margin:0">Chargement de la Mutuelle de la CEB…</p></div>`;
    }
    const canWrite = canWriteNow();
    const roleLabel = ROLE_LABELS[String(model.currentRole || '').toLowerCase()];
    const closing = closingSnapshot(model.selectedPeriod);
    const statusOptions = [
      ['all', 'Tous'],
      ['paid', 'À jour ✅'],
      ['unpaid', 'Non payé ❌']
    ];

    return `
      <div class="card" style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div>
            <h2 style="margin:0 0 4px">🤝 Mutuelle de la CEB</h2>
            <p style="margin:0;color:#475569;font-size:14px">Cotisation annuelle de la mutuelle, dons, événements salués et arrêts mensuels — transparence totale pour tous les agents de la CEB.</p>
          </div>
          <div style="text-align:right">
            <span style="display:inline-block;padding:5px 10px;border-radius:999px;background:${canWrite ? '#dcfce7' : '#e2e8f0'};color:${canWrite ? '#15803d' : '#334155'};font-weight:800;font-size:12px">${canWrite ? `Écriture : ${esc(roleLabel || '')}` : 'Lecture seule'}</span>
            <div style="font-size:12px;color:#64748b;margin-top:4px">Année : ${esc(cotisationYear)}</div>
          </div>
        </div>
        ${model.roleColumnMissing ? `<div class="card" role="alert" style="margin-top:10px;border-left:4px solid #b45309;background:#fffbeb;color:#92400e">La colonne <code>role_mutuelle</code> n'est pas encore disponible. Appliquez <code>supabase/migrations/012_mutuelle.sql</code> pour activer les rôles du bureau.</div>` : ''}
        ${model.tablesWarning ? `<div class="card" role="alert" style="margin-top:10px;border-left:4px solid #b45309;background:#fffbeb;color:#92400e">${esc(model.tablesWarning)}</div>` : ''}
        ${model.error ? `<div class="card" role="alert" style="margin-top:10px;border-left:4px solid #dc2626;background:#fef2f2;color:#b91c1c">${esc(model.error)}</div>` : ''}
        ${model.message ? `<div class="card" role="status" style="margin-top:10px;border-left:4px solid ${model.messageTone === 'error' ? '#dc2626' : '#15803d'};background:${model.messageTone === 'error' ? '#fef2f2' : '#f0fdf4'};color:${model.messageTone === 'error' ? '#b91c1c' : '#166534'}">${esc(model.message)}</div>` : ''}
      </div>

      ${canWrite ? `<section class="card" style="margin-bottom:14px">
        <h3 style="margin:0 0 6px">📋 Cotisations — cotisation annuelle de la mutuelle</h3>
        <p style="margin:0 0 12px;color:#475569;font-size:13px">Indiquez le montant de la cotisation annuelle, sélectionnez une école, puis cochez <strong>Encaisser la cotisation</strong>. Le paiement est daté automatiquement du jour. Décocher annule une saisie accidentelle. Réservé au Président(e) et au Trésorier(ère) de la Mutuelle.</p>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div class="form-group" style="margin:0;min-width:230px;flex:1">
            <label for="mutCotisationAmount">Montant de la cotisation annuelle (FCFA)</label>
            <input id="mutCotisationAmount" type="number" min="0" step="1" inputmode="numeric" value="${configuredCotisationAmount() || ''}" placeholder="Montant fixé par le bureau de la mutuelle">
          </div>
          <div class="form-group" style="margin:0;min-width:240px;flex:1">
            <label for="mutSchoolFilter">École</label>
            <select id="mutSchoolFilter">
              <option value="">-- Choisir une école --</option>
              ${model.schools.map(school => `<option value="${esc(school.id)}"${String(school.id) === String(model.selectedSchoolId) ? ' selected' : ''}>${esc(school.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:170px">
            <label for="mutStatusFilter">Statut</label>
            <select id="mutStatusFilter">
              ${statusOptions.map(([value, label]) => `<option value="${value}"${model.statusFilter === value ? ' selected' : ''}>${label}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:220px;flex:1">
            <label for="mutSearch">Recherche instantanée</label>
            <input id="mutSearch" value="${esc(model.search)}" placeholder="Nom d'un agent…">
          </div>
        </div>
        <div id="mutChecklist" style="margin-top:12px">${checklistHTML()}</div>
        ${paidListHTML()}
      </section>` : personalStatusHTML()}

      <section class="card" style="margin-bottom:14px">
        <h3 style="margin:0 0 6px">💝 Dons &amp; Événements salués</h3>
        <p style="margin:0 0 12px;color:#475569;font-size:13px">Enregistrement réservé au Président(e) et au Trésorier(ère). La date du jour est enregistrée automatiquement.</p>
        ${canWrite ? `<div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn" data-mut-action="open-don">+ Enregistrer un don</button>
          <button type="button" class="btn" data-mut-action="open-entree">📈 Enregistrer une entrée</button>
          <button type="button" class="btn secondary" data-mut-action="open-depense">💐 Saluer un événement</button>
          <button type="button" class="btn" data-mut-action="open-autre-depense">💸 Autres dépenses</button>
        </div>
        ${operationFormHTML()}` : `<p style="margin:0;padding:10px 12px;border-radius:10px;background:#f1f5f9;color:#475569;font-size:13px">🔒 Actions <strong>Don</strong> et <strong>Événement salué</strong> réservées au Président(e) et au Trésorier(ère) de la Mutuelle.</p>`}
        ${operationsListHTML()}
      </section>

      <section class="card" style="margin-bottom:14px">
        <h3 style="margin:0 0 6px">📑 Arrêt Mensuel &amp; Bilan de la mutuelle</h3>
        <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px">
          <div class="form-group" style="margin:0;min-width:280px;flex:1">
            <label for="mutPeriodSelect">Période</label>
            <select id="mutPeriodSelect">
              ${periods.map(period => `<option value="${esc(period.value)}"${period.value === model.selectedPeriod ? ' selected' : ''}>${esc(period.label)}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn" data-mut-action="export-pdf">📄 Exporter l'Arrêt / Bilan en PDF</button>
          <button type="button" class="btn secondary" data-mut-action="export-excel">📥 Exporter en Excel</button>
        </div>
        <div class="mut-closing-wrap" style="overflow-x:auto">${closingSheetHTML(closing)}</div>
        <details style="margin-top:12px;max-width:760px;margin-left:auto;margin-right:auto">
          <summary style="cursor:pointer;font-weight:700;color:#475569">Journal détaillé des mouvements (dates précises)</summary>
          <div class="table-wrap" style="overflow-x:auto;margin-top:8px">
            <table style="width:100%;border-collapse:collapse;min-width:520px;font-size:11.5px">
              <thead><tr>
                <th>Date</th><th>Libellé</th><th>Catégorie</th><th style="text-align:right">Entrées (+)</th><th style="text-align:right">Sorties (-)</th>
              </tr></thead>
              <tbody>
                ${(closing.ledgerRows || []).map(item => `<tr>
                  <td>${esc(fmtDate(item.date))}</td>
                  <td>${esc(item.libelle)}</td>
                  <td style="color:${item.entry > 0 ? '#16a34a' : '#dc2626'};font-weight:600">${esc(item.category)}</td>
                  <td style="text-align:right;color:#16a34a;font-weight:700">${item.entry > 0 ? esc(fmtFCFA(item.entry)) : '—'}</td>
                  <td style="text-align:right;color:#dc2626;font-weight:700">${item.sortie > 0 ? esc(fmtFCFA(item.sortie)) : '—'}</td>
                </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748b">Aucun mouvement.</td></tr>'}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    `;
  }

  function paint() {
    if (!root || !root.isConnected) return;
    if (!isActive() && model.loadedOnce) return;
    root.innerHTML = renderShell();
  }

  async function toggleCotisation(member, checked) {
    if (!canWriteNow()) {
      model.message = 'Action non autorisée : seul le Président(e) ou le Trésorier(ère) de la Mutuelle peut modifier les cotisations.';
      model.messageTone = 'error';
      paint();
      return;
    }
    if (model.busy) return;
    model.busy = true;
    model.message = '';
    try {
      const existing = paidRowsForYear().find(row => String(row.profile_id) === String(member.id));
      if (checked) {
        if (!existing) {
          const amount = configuredCotisationAmount();
          if (!amount) {
            model.message = "Indiquez d'abord le montant de la cotisation annuelle de la mutuelle.";
            model.messageTone = 'error';
            paint();
            return;
          }
          const payload = {
            profile_id: member.id,
            agent_name: member.name,
            school_id: member.schoolId || null,
            school_name: member.schoolName || '',
            montant: amount,
            date_paiement: todayISO(),
            annee_scolaire: cotisationYear,
            recorded_by: currentId || null
          };
          let { error } = await supabase.from('mutuelle_cotisations').insert(payload);
          if (error && /recorded_by|column/i.test(error.message || '')) {
            const fallback = { ...payload };
            delete fallback.recorded_by;
            ({ error } = await supabase.from('mutuelle_cotisations').insert(fallback));
          }
          if (error) throw error;
          model.message = `Cotisation de ${fmtFCFA(amount)} encaissée pour ${member.name}.`;
          model.messageTone = 'info';
        }
      } else if (existing) {
        const { error } = await supabase.from('mutuelle_cotisations').delete().eq('id', existing.id);
        if (error) throw error;
        model.message = `Cotisation annulée pour ${member.name}.`;
        model.messageTone = 'info';
      }
      await loadAll();
    } catch (error) {
      model.message = `Impossible d'enregistrer la cotisation : ${error?.message || error}`;
      model.messageTone = 'error';
      paint();
    } finally {
      model.busy = false;
    }
  }

  async function saveOperation() {
    if (!canWriteNow()) {
      model.message = 'Action réservée au Président(e) et au Trésorier(ère) de la Mutuelle.';
      model.messageTone = 'error';
      paint();
      return;
    }
    const type = model.operationPanel === 'don' ? 'don' : (model.operationPanel === 'entree' ? 'entree' : 'depense');
    const schoolId = root.querySelector('#mutOpSchool')?.value || '';
    const school = model.schools.find(item => String(item.id) === String(schoolId));
    const memberName = String(root.querySelector('#mutOpMember')?.value || '').trim();
    const amountRaw = String(root.querySelector('#mutOpAmount')?.value || '').replace(',', '.');
    const montant = Number(amountRaw);
    const note = String(root.querySelector('#mutOpNote')?.value || '').trim();
    let category = 'Don';
    if (type === 'entree') category = 'Entrée activité';
    if (type === 'depense') {
      if (model.operationPanel === 'autre-depense') category = 'Autres dépenses';
      else category = (root.querySelector('#mutOpCategory')?.value || 'Maladie / Autre dépense');
    }
    if (!school) {
      model.message = 'Choisissez une école.';
      model.messageTone = 'error';
      paint();
      return;
    }
    // Pour entrée et autres dépenses, le libellé/motif est requis au lieu du nom du membre
    const needsNote = model.operationPanel === 'entree' || model.operationPanel === 'autre-depense';
    if (needsNote && !note) {
      model.message = 'Indiquez le libellé du montant.';
      model.messageTone = 'error';
      paint();
      return;
    }
    if (!memberName && !needsNote) {
      model.message = 'Indiquez le nom du membre.';
      model.messageTone = 'error';
      paint();
      return;
    }
    if (!Number.isFinite(montant) || montant <= 0) {
      model.message = 'Indiquez un montant en FCFA supérieur à 0.';
      model.messageTone = 'error';
      paint();
      return;
    }
    const payload = {
      type_operation: type,
      categorie: category,
      school_id: String(school.id),
      school_name: school.name,
      member_name: memberName || note,
      montant,
      date_operation: todayISO(),
      note,
      annee_scolaire: cotisationYear,
      recorded_by: currentId || null
    };
    try {
      let { error } = await supabase.from('mutuelle_operations').insert(payload);
      if (error && /recorded_by|annee_scolaire|column/i.test(error.message || '')) {
        const fallback = { ...payload };
        delete fallback.recorded_by;
        delete fallback.annee_scolaire;
        ({ error } = await supabase.from('mutuelle_operations').insert(fallback));
      }
      if (error) throw error;
      model.message = type === 'don'
        ? `Don de ${fmtFCFA(montant)} enregistré pour ${memberName}.`
        : type === 'entree'
          ? `Entrée « ${note || memberName} » enregistrée : ${fmtFCFA(montant)}.`
          : `Événement « ${category} » salué : ${fmtFCFA(montant)} pour ${memberName}.`;
      model.messageTone = 'info';
      model.operationPanel = '';
      await loadAll();
    } catch (error) {
      model.message = `Impossible d'enregistrer l'opération : ${error?.message || error}`;
      model.messageTone = 'error';
      paint();
    }
  }

  function exportFilename(ext, closing) {
    const period = closing.selected.value === 'annee' ? 'bilan_annuel' : `arret_mensuel_${closing.selected.value}`;
    return `mutuelle_${period}_${String(cotisationYear).replace(/[^\w-]+/g, '_')}.${ext}`;
  }

  async function exportClosingPDF() {
    const sheet = root.querySelector('#mutClosingSheet');
    if (!sheet) return;
    const closing = closingSnapshot(model.selectedPeriod);
    try {
      await exportPDF(sheet, exportFilename('pdf', closing), { orientation: 'portrait', format: 'a4', margin: 8 });
    } catch (error) {
      model.message = `Impossible d'exporter le PDF : ${error?.message || error}`;
      model.messageTone = 'error';
      paint();
    }
  }

  function exportClosingExcel() {
    const closing = closingSnapshot(model.selectedPeriod);
    const presidentName = bureauName('president');
    const tresorierName = bureauName('tresorier');
    const summaryRows = [
      [`${mutCebName.toUpperCase()} — MUTUELLE DE LA CEB`],
      [closing.isAnnual ? 'Bilan de la mutuelle' : 'Arrêt Mensuel', closing.selected.label],
      ['Année scolaire', cotisationYear],
      [],
      ['Rubrique', 'Valeur'],
      ["Nombre d'enseignants de la CEB", closing.totalTeachers],
      ['Nombre à jour', closing.upToDate],
      ['Montant encaissé (Cotisations)', closing.cotisationsTotal],
      ['Dons', closing.donsTotal],
      ['Mariages salués (nb)', closing.categories.Mariage.count],
      ['Mariages salués (montant)', closing.categories.Mariage.amount],
      ['Baptêmes salués (nb)', closing.categories['Baptême'].count],
      ['Baptêmes salués (montant)', closing.categories['Baptême'].amount],
      ['Décès salués (nb)', closing.categories['Décès'].count],
      ['Décès salués (montant)', closing.categories['Décès'].amount],
      ['Total dépensé', closing.depensesTotal],
      ['Solde restant en caisse', closing.solde],
      [],
      ['Le/La Trésorier(ère) de la Mutuelle', tresorierName],
      ['Le/La Président(e) de la Mutuelle', presidentName]
    ];
    const cotRows = [
      ['Nom & Prénom', 'École', 'Montant (FCFA)', 'Date de paiement'],
      ...closing.periodCots.map(row => {
        const member = model.members.find(item => String(item.id) === String(row.profile_id));
        return [
          row.agent_name || (member && member.name) || '',
          row.school_name || (member && member.schoolName) || '',
          amountOf(row, configuredCotisationAmount()),
          fmtDate(row.date_paiement)
        ];
      })
    ];
    const opRows = [
      ['Date', 'Type', 'Catégorie', 'École', 'Membre', 'Montant (FCFA)', 'Note'],
      ...closing.periodOps.map(row => {
        const isDon = String(row.type_operation || '').toLowerCase() === 'don';
        return [
          fmtDate(row.date_operation),
          isDon ? 'Don' : 'Dépense',
          isDon ? 'Don' : categoryOf(row),
          row.school_name || '',
          row.member_name || '',
          amountOf(row),
          row.note || ''
        ];
      })
    ];
    const safeName = closing.isAnnual ? 'Bilan de la mutuelle' : `Arret ${closing.selected.label.replace(/^Arrêt Mensuel — /, '')}`;
    const sheets = [{ name: 'Bilan', rows: summaryRows }];
    if (canWriteNow()) sheets.push({ name: 'Cotisations', rows: cotRows });
    sheets.push({ name: 'Operations', rows: opRows });
    downloadXLSX(exportFilename('xlsx', closing), sheets);
  }

  root.addEventListener('change', async event => {
    const toggle = event.target.closest('input[data-mut-toggle]');
    if (toggle) {
      const member = model.members.find(item => String(item.id) === String(toggle.dataset.mutToggle));
      if (!member) return;
      const checked = toggle.checked;
      toggle.disabled = true;
      await toggleCotisation(member, checked);
      return;
    }
    if (event.target.id === 'mutSchoolFilter') {
      model.selectedSchoolId = event.target.value;
      paint();
    } else if (event.target.id === 'mutStatusFilter') {
      model.statusFilter = event.target.value;
      paint();
    } else if (event.target.id === 'mutPeriodSelect') {
      model.selectedPeriod = event.target.value;
      paint();
    }
  });

  root.addEventListener('input', event => {
    if (event.target.id === 'mutSearch') {
      model.search = event.target.value;
      const host = root.querySelector('#mutChecklist');
      if (host) host.innerHTML = checklistHTML();
    } else if (event.target.id === 'mutCotisationAmount') {
      model.cotisationAmount = event.target.value;
    }
  });

  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-mut-action]');
    if (!button) return;
    const action = button.dataset.mutAction;
    if (action === 'open-don') {
      model.operationPanel = model.operationPanel === 'don' ? '' : 'don';
      paint();
    } else if (action === 'open-entree') {
      model.operationPanel = model.operationPanel === 'entree' ? '' : 'entree';
      paint();
    } else if (action === 'open-depense') {
      model.operationPanel = model.operationPanel === 'depense' ? '' : 'depense';
      paint();
    } else if (action === 'open-autre-depense') {
      model.operationPanel = model.operationPanel === 'autre-depense' ? '' : 'autre-depense';
      paint();
    } else if (action === 'cancel-operation') {
      model.operationPanel = '';
      paint();
    } else if (action === 'save-operation') {
      await saveOperation();
    } else if (action === 'export-pdf') {
      await exportClosingPDF();
    } else if (action === 'export-excel') {
      exportClosingExcel();
    }
  });

  function normalizeMutuelleText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  window.__bagreMutuelleContext = {
    isActive: () => !!root && root.isConnected && (typeof isActive === 'function' ? !!isActive() : true),
    getSummary: async () => {
      if (!model.loadedOnce || model.loading) {
        try { await loadAll(); } catch (error) { /* ignore */ }
      }
      const closing = closingSnapshot(model.selectedPeriod);
      const canWrite = canWriteNow();
      return {
        ready: true,
        year: cotisationYear,
        role: String(model.currentRole || '').toLowerCase(),
        canWrite,
        memberCount: closing.totalTeachers,
        upToDate: closing.upToDate,
        cotisationsTotal: closing.cotisationsTotal,
        donsTotal: closing.donsTotal,
        depensesTotal: closing.depensesTotal,
        solde: closing.solde,
        categories: closing.categories,
        myPaid: paidSet().has(String(currentId)),
        myName: displayName(currentProfile),
        members: canWrite
          ? model.members.map(member => ({
            id: member.id,
            name: member.name,
            schoolName: member.schoolName,
            paid: paidSet().has(String(member.id))
          }))
          : []
      };
    },
    refresh: async () => { await loadAll(); }
  };

  loadAll();
}
