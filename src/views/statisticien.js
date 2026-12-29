/**
 * Vue Statisticien — rapports ESH et EDF filtrés par école, classe et catégorie.
 */

import { esc, formatClassName } from '../utils/format.js';
import { isActiveStudent, sortStudents } from '../utils/students.js';
import { downloadCSV, printPage, wirePDFExportButton } from '../utils/export.js';
import { openPreview } from '../utils/preview.js';
import { signatureBlockHTML } from '../utils/signature.js';
import { mergeSchoolChoices } from '../utils/schools.js';
import { swrQuery, cacheKey } from '../utils/fastCache.js';
import { mountMutuelleView } from './mutuelle.js';

const ALL_SCHOOLS_VALUE = '';
const ALL_CLASSES_VALUE = '';
const CLASS_LEVELS = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'];
const CATEGORY_OPTIONS = [
  { id: 'all', label: 'Tous (EDF + ESH)' },
  { id: 'edf', label: 'EDF uniquement' },
  { id: 'esh', label: 'ESH uniquement' }
];

export function renderStatisticien(state) {
  const profile = state.profile;
  const cebName = profile.ceb || profile.structure || '';
  if (!profile) return '<div>Chargement...</div>';

  return `
    <div class="role-layout">
      <aside class="role-sidebar">
        <div class="role-brand">
          <strong>Éduc' Nakambé</strong>
          <span>Statisticien — ${esc(profile.full_name)}</span>
        </div>
        <nav class="role-nav">
          <button class="nav-item active" data-view="stats">📊 ESH / EDF</button>
          <button class="nav-item" data-view="mutuelle">🤝 Mutuelle CEB</button>
        </nav>
        <div class="role-footer">
          <button class="btn-logout" onclick="window.logout()">🚪 Quitter</button>
        </div>
      </aside>

      <div class="role-content">
        <header class="role-topbar">
          <div>
            <span class="role-topbar-brand">Éduc' Nakambé</span>
            <h1 id="pageTitle">Statistiques de la CEB</h1>
            <p id="pageSubtitle">Élèves en Situation de Handicap (ESH) et Élèves Déplacés Forcés (EDF)</p>
          </div>
          <div class="top-actions">
            <button class="btn" data-action="preview-stats">👁 Aperçu</button>
            <button class="btn" data-action="export-stats">📥 Exporter en Excel</button>
            <button class="btn" data-action="export-pdf">📄 Exporter en PDF</button>
            <button class="btn secondary" data-action="print-stats">🖨️ Imprimer</button>
          </div>
        </header>

        <main class="role-main">
          <div id="viewContainer"></div>
        </main>
      </div>
    </div>
  `;
}

export function setupStatisticien(container, state, render, supabase) {
  const viewContainer = container.querySelector('#viewContainer');
  let activeView = 'stats';
  const navItems = Array.from(container.querySelectorAll('.nav-item'));
  navItems.forEach(item => item.addEventListener('click', () => {
    const view = item.dataset.view || 'stats';
    navItems.forEach(node => node.classList.remove('active'));
    item.classList.add('active');
    activeView = view;
    const titleEl = container.querySelector('#pageTitle');
    const subtitleEl = container.querySelector('#pageSubtitle');
    if (view === 'mutuelle') {
      if (titleEl) titleEl.textContent = 'Mutuelle de la CEB';
      if (subtitleEl) subtitleEl.textContent = 'Cotisations, dons et arrêts — transparence totale';
      mountMutuelleView({ container: viewContainer, state, supabase, isActive: () => activeView === 'mutuelle' });
      return;
    }
    if (titleEl) titleEl.textContent = 'Statistiques de la CEB';
    if (subtitleEl) subtitleEl.textContent = 'Élèves en Situation de Handicap (ESH) et Élèves Déplacés Forcés (EDF)';
    renderView();
  }));
  const activeProfile = state.realProfile || state.profile || {};
  const statisticienSigners = activeProfile.role === 'statisticien' ? [activeProfile] : [];
  let students = [];
  let schools = [];
  let classes = [];
  let selectedSchoolId = ALL_SCHOOLS_VALUE;
  let selectedClassLevel = ALL_CLASSES_VALUE;
  let selectedCategory = 'all';
  let showNominative = false;

  const includeEdf = () => selectedCategory !== 'esh';
  const includeEsh = () => selectedCategory !== 'edf';

  function categoryTitle() {
    if (selectedCategory === 'edf') return 'ÉLÈVES DÉPLACÉS FORCÉS (EDF)';
    if (selectedCategory === 'esh') return 'ÉLÈVES EN SITUATION DE HANDICAP (ESH)';
    return 'ÉLÈVES VULNÉRABLES (EDF + ESH)';
  }

  function categoryDescription() {
    if (selectedCategory === 'edf') return 'Élèves Déplacés Forcés (EDF)';
    if (selectedCategory === 'esh') return 'Élèves en Situation de Handicap (ESH)';
    return 'Élèves vulnérables (EDF + ESH)';
  }

  function exportBaseName() {
    const school = schools.find(item => String(item.id) === String(selectedSchoolId));
    const parts = ['Statistiques', selectedCategory.toUpperCase(), school ? school.name : 'CEB_Bagre'];
    if (selectedClassLevel) parts.push(selectedClassLevel);
    return parts.join('_').replace(/[^\w.-]+/g, '_');
  }

  wirePDFExportButton(
    container.querySelector('[data-action="export-pdf"]'),
    () => viewContainer.querySelector('#statDocument'),
    () => `${exportBaseName()}.pdf`,
    { orientation: 'landscape', format: 'a4', margin: 8 }
  );
  container.querySelector('[data-action="print-stats"]')?.addEventListener('click', () => {
    printPage();
  });
  container.querySelector('[data-action="export-stats"]')?.addEventListener('click', () => {
    exportStatsCSV();
  });
  container.querySelector('[data-action="preview-stats"]')?.addEventListener('click', () => {
    previewStats();
  });

  viewContainer.addEventListener('change', event => {
    if (event.target.id === 'statSchoolFilter') { selectedSchoolId = event.target.value; renderView(); }
    else if (event.target.id === 'statClassFilter') { selectedClassLevel = event.target.value; renderView(); }
    else if (event.target.id === 'statCategoryFilter') { selectedCategory = event.target.value; renderView(); }
  });
  viewContainer.addEventListener('click', event => {
    const toggle = event.target.closest('[data-action="toggle-nominative"]');
    if (!toggle) return;
    showNominative = !showNominative;
    renderView();
  });

  // Lecture tolérante : les colonnes ESH/EDF varient selon la version du
  // formulaire d'ajout d'élève. Aucune colonne précise n'est supposée exister.
  function truthyFlag(value) {
    if (value === true || value === 1) return true;
    if (typeof value === 'string') {
      const text = value.trim().toLowerCase();
      return ['true', '1', 'oui', 'yes', 'o'].includes(text);
    }
    return false;
  }

  function textFlag(row, names) {
    return names.some(name => {
      const value = row[name];
      if (value === undefined || value === null) return false;
      const text = String(value).trim().toUpperCase();
      return !!text && !['NON', 'NO', 'FALSE', '0', 'AUCUN', 'AUCUNE', 'NEANT', 'NÉANT'].includes(text);
    });
  }

  function isEshRow(row) {
    if (['esh', 'handicape', 'handicapé', 'is_handicapped', 'is_handicap'].some(key => truthyFlag(row[key]))) return true;
    return textFlag(row, ['type_handicap', 'handicap_type', 'handicap']);
  }

  function isEdfRow(row) {
    if (['edf', 'is_edf', 'deplace', 'deplace_interne', 'statut_deplace', 'edi'].some(key => truthyFlag(row[key]))) return true;
    return textFlag(row, ['edf', 'statut_deplace', 'deplacement', 'statut_deplacement']);
  }

  function isMatched(student) {
    return (includeEdf() && isEdfRow(student)) || (includeEsh() && isEshRow(student));
  }

  function matchedStudents() {
    return students.filter(student => isActiveStudent(student) && isMatched(student));
  }

  function studentLevel(student, classById) {
    const record = classById.get(String(student.class_id || ''));
    return record ? String(record.level || '').toUpperCase() : '';
  }

  function studentSchoolId(student, classById) {
    const record = classById.get(String(student.class_id || ''));
    if (record && record.school_id) return String(record.school_id);
    return student.school_id ? String(student.school_id) : '';
  }

  function emptyStats() {
    return {
      edf: { boys: 0, girls: 0, total: 0 },
      esh: { boys: 0, girls: 0, total: 0 },
      total: { boys: 0, girls: 0, total: 0 }
    };
  }

  function groupStats(rows) {
    const stats = emptyStats();
    rows.forEach(student => {
      const gender = String(student.gender || student.sexe || '').toUpperCase();
      if (gender !== 'M' && gender !== 'F') return;
      const edf = includeEdf() && isEdfRow(student);
      const esh = includeEsh() && isEshRow(student);
      if (!edf && !esh) return;
      const key = gender === 'F' ? 'girls' : 'boys';
      if (edf) { stats.edf[key] += 1; stats.edf.total += 1; }
      if (esh) { stats.esh[key] += 1; stats.esh.total += 1; }
      stats.total[key] += 1;
      stats.total.total += 1;
    });
    return stats;
  }

  function levelRank(level) {
    const index = CLASS_LEVELS.indexOf(level);
    return index === -1 ? CLASS_LEVELS.length : index;
  }

  function currentReport() {
    const classById = new Map(classes.map(cls => [String(cls.id), cls]));
    const pool = matchedStudents().filter(student => !selectedClassLevel || studentLevel(student, classById) === selectedClassLevel);
    const activeSchool = schools.find(school => String(school.id) === String(selectedSchoolId)) || null;

    if (!activeSchool) {
      const rows = schools.map(school => {
        const schoolStudents = pool.filter(student => studentSchoolId(student, classById) === String(school.id));
        const levels = Array.from(new Set(schoolStudents.map(student => studentLevel(student, classById)).filter(Boolean)))
          .sort((a, b) => levelRank(a) - levelRank(b));
        return {
          id: school.id,
          label: school.name,
          detail: levels.length ? levels.join(', ') : '—',
          stats: groupStats(schoolStudents)
        };
      });
      const schoolIds = new Set(schools.map(school => String(school.id)));
      const cebStudents = pool.filter(student => schoolIds.has(studentSchoolId(student, classById)));
      return {
        mode: 'schools',
        rows,
        totals: groupStats(cebStudents),
        scope: selectedClassLevel ? `Toute la CEB — ${selectedClassLevel}` : 'Toute la CEB',
        totalLabel: 'TOTAL CEB'
      };
    }

    const levels = selectedClassLevel ? [selectedClassLevel] : CLASS_LEVELS.slice();
    const rows = levels.map(level => ({
      id: level,
      label: level,
      detail: '',
      stats: groupStats(pool.filter(student => (
        studentSchoolId(student, classById) === String(activeSchool.id) && studentLevel(student, classById) === level
      )))
    }));
    const otherStudents = pool.filter(student => (
      studentSchoolId(student, classById) === String(activeSchool.id)
      && !CLASS_LEVELS.includes(studentLevel(student, classById))
    ));
    if (otherStudents.length) {
      rows.push({ id: 'autres', label: 'Autres / non précisé', detail: '', stats: groupStats(otherStudents) });
    }
    const schoolStudents = pool.filter(student => studentSchoolId(student, classById) === String(activeSchool.id));
    return {
      mode: 'classes',
      rows,
      totals: groupStats(schoolStudents),
      scope: activeSchool.name,
      totalLabel: 'TOTAL ÉCOLE',
      activeSchool
    };
  }

  function studentName(student) {
    if (student.full_name) return String(student.full_name);
    return [student.nom, student.prenom].filter(Boolean).join(' ').trim() || '—';
  }

  function studentCategoryLabel(student) {
    const edf = includeEdf() && isEdfRow(student);
    const esh = includeEsh() && isEshRow(student);
    if (edf && esh) return 'EDF + ESH';
    return edf ? 'EDF' : 'ESH';
  }

  function nominativeStudents() {
    const classById = new Map(classes.map(cls => [String(cls.id), cls]));
    const report = currentReport();
    const list = matchedStudents().filter(student => {
      if (selectedClassLevel && studentLevel(student, classById) !== selectedClassLevel) return false;
      const schoolId = studentSchoolId(student, classById);
      if (report.mode === 'classes') return schoolId === String(report.activeSchool.id);
      return schools.some(school => String(school.id) === schoolId);
    });
    return sortStudents(list.slice());
  }

  const GROUP_LABELS = { edf: 'EDF', esh: 'ESH', total: 'Total' };

  // Colonnes réellement affichées : une seule catégorie = aucune colonne vide.
  function activeGroups(mode = 'classes') {
    if (selectedCategory === 'edf') return ['edf'];
    if (selectedCategory === 'esh') return ['esh'];
    // Vue CEB : pas de colonne « Total » à droite, seulement EDF et ESH.
    return mode === 'schools' ? ['edf', 'esh'] : ['edf', 'esh', 'total'];
  }

  function statCell(value, color, bold = false) {
    return `<td style="text-align:center;${color ? `color:${color};` : ''}${bold ? 'font-weight:700;' : ''}">${value}</td>`;
  }

  function statsCells(stats, groups) {
    return groups.map(group => {
      const entry = stats[group] || { boys: 0, girls: 0, total: 0 };
      return statCell(entry.boys, '#111827')
        + statCell(entry.girls, '#dc2626')
        + statCell(entry.total, '#15803d', true);
    }).join('');
  }

  // En-tête groupé : libellé de groupe puis sous-colonnes G / F / T.
  function groupHeaderRows(groups, leadCells) {
    const firstRow = leadCells
      .map(cell => `<th rowspan="2"${cell.style ? ` style="${cell.style}"` : ''}>${cell.label}</th>`)
      .join('');
    const groupRow = groups.map(group => `<th colspan="3" style="text-align:center">${GROUP_LABELS[group]}</th>`).join('');
    const subRow = groups.map(() => (
      '<th style="text-align:center;color:#111827">G</th>'
      + '<th style="text-align:center;color:#dc2626">F</th>'
      + '<th style="text-align:center;color:#15803d">T</th>'
    )).join('');
    return `<tr>${firstRow}${groupRow}</tr><tr>${subRow}</tr>`;
  }

  function emptyRow(colspan) {
    return `<tr><td colspan="${colspan}" style="text-align:center">Aucune donnée ${esc(categoryDescription())} pour ce périmètre.</td></tr>`;
  }

  function renderView(errorMessage = '') {
    const selectedStillExists = schools.some(school => String(school.id) === String(selectedSchoolId));
    if (selectedSchoolId && !selectedStillExists) selectedSchoolId = ALL_SCHOOLS_VALUE;
    const report = currentReport();
    const nominativeList = showNominative ? nominativeStudents() : [];

    const groups = activeGroups(report.mode);
    const leadCells = report.mode === 'schools'
      ? [{ label: 'École', style: 'width:34%' }]
      : [{ label: 'Classe', style: 'text-align:center' }];
    const reportHead = groupHeaderRows(groups, leadCells);

    const bodyRows = report.rows.map((row, index) => {
      if (report.mode === 'schools') {
        return `<tr>
          <td><strong>${esc(row.label)}</strong></td>
          ${statsCells(row.stats, groups)}
        </tr>`;
      }
      return `<tr>
        <td><strong>${esc(row.label)}</strong></td>
        ${statsCells(row.stats, groups)}
      </tr>`;
    }).join('') || emptyRow(leadCells.length + groups.length * 3);

    const totalRow = `<tr style="background:#f1f5f9;font-weight:800">
        <td>${esc(report.totalLabel)}</td>
        ${statsCells(report.totals, groups)}
      </tr>`;

    const nominativeHTML = showNominative ? `
      <h3 style="margin:20px 0 8px;font-size:15px">Liste nominative (${nominativeList.length})</h3>
      <table style="width:100%;border-collapse:collapse;table-layout:fixed">
        <thead>
          <tr>
            <th style="width:5%;text-align:center">N°</th>
            <th style="width:13%">Matricule</th>
            <th style="width:20%">Nom</th>
            <th style="width:20%">Prénom(s)</th>
            <th style="width:7%;text-align:center">Sexe</th>
            <th style="width:12%">Classe</th>
            <th style="width:23%">Catégorie</th>
          </tr>
        </thead>
        <tbody>
          ${nominativeList.map((student, index) => {
            const classRecord = classes.find(cls => String(cls.id) === String(student.class_id || ''));
            const sex = String(student.gender || student.sexe || '').trim().toUpperCase();
            const isGirl = ['F', 'FILLE', 'FILLES', 'FEMININ', 'FÉMININ', 'FEMALE'].includes(sex);
            const rowStyle = isGirl ? ' style="color:#dc2626;font-weight:500"' : '';
            const girlStyle = isGirl ? 'color:#dc2626;font-weight:500;' : '';
            return `<tr${rowStyle}>
              <td style="${girlStyle}text-align:center">${index + 1}</td>
              <td style="${girlStyle}">${esc(student.matricule || student.code || student.numero || '—')}</td>
              <td style="${girlStyle}">${esc(student.nom || String(student.full_name || '').split(' ').slice(1).join(' ') || '—')}</td>
              <td style="${girlStyle}">${esc(student.prenom || '—')}</td>
              <td style="${girlStyle}text-align:center">${esc(String(student.gender || student.sexe || '—').toUpperCase())}</td>
              <td style="${girlStyle}">${esc(classRecord ? formatClassName(classRecord) : '—')}</td>
              <td style="${girlStyle}">${esc(studentCategoryLabel(student))}</td>
            </tr>`;
          }).join('') || '<tr><td colspan="7" style="text-align:center">Aucun élève correspondant.</td></tr>'}
        </tbody>
      </table>` : '';

    viewContainer.innerHTML = `
      <section class="card no-print" aria-label="Filtres du rapport statistique">
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
          <div class="form-group" style="margin:0;min-width:260px;flex:1">
            <label for="statSchoolFilter">École</label>
            <select id="statSchoolFilter">
              <option value="${ALL_SCHOOLS_VALUE}" ${selectedSchoolId === ALL_SCHOOLS_VALUE ? 'selected' : ''}>Toutes les écoles de la CEB</option>
              ${schools.map(school => `<option value="${esc(school.id)}" ${String(school.id) === String(selectedSchoolId) ? 'selected' : ''}>${esc(school.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:200px">
            <label for="statClassFilter">Classe</label>
            <select id="statClassFilter">
              <option value="${ALL_CLASSES_VALUE}" ${selectedClassLevel === ALL_CLASSES_VALUE ? 'selected' : ''}>Toutes les classes</option>
              ${CLASS_LEVELS.map(level => `<option value="${level}" ${selectedClassLevel === level ? 'selected' : ''}>${level}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0;min-width:220px">
            <label for="statCategoryFilter">Catégorie</label>
            <select id="statCategoryFilter">
              ${CATEGORY_OPTIONS.map(option => `<option value="${option.id}" ${selectedCategory === option.id ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn secondary" data-action="toggle-nominative">${showNominative ? '🙈 Masquer la liste nominative' : '👁 Afficher la liste nominative'}</button>
        </div>
      </section>
      ${errorMessage ? `<div class="card" role="alert" style="color:#b91c1c">${esc(errorMessage)}</div>` : ''}
      <article id="statDocument" class="card landscape-sheet statistician-wide-sheet wide-sheet" style="margin-top:16px;background:#fff;color:#111827">
        <style>@page statistician-landscape { size: A4 landscape; margin: 8mm; } .statistician-wide-sheet { page: statistician-landscape; }</style>
        <header style="display:grid;grid-template-columns:1fr 1fr;align-items:start;gap:16px;margin-bottom:12px">
          <div><strong>CEB de ${cebName || ''}</strong><br><span>École : ${esc(report.scope)}</span></div>
          <div class="official-motto"><strong>Burkina Faso</strong><span>La Patrie ou la Mort, nous vaincrons</span></div>
        </header>
        <h2 style="margin:8px 0;text-align:center;font-size:18px">${esc(categoryTitle())}</h2>
        <p style="margin:0 0 10px;text-align:center"><strong>${esc(categoryDescription())}</strong> — ${esc(report.scope)}</p>
        <div class="stat-row" style="justify-content:center;margin:0 auto 12px">
          ${groups.map(group => `<div class="stat-box"><strong style="color:${group === 'total' ? '#15803d' : '#111827'}">${report.totals[group].total}</strong><span>${group === 'total' ? 'Total' : GROUP_LABELS[group]}</span></div>`).join('')}
        </div>
        <div class="table-wrap">
          <table style="width:100%;border-collapse:collapse;table-layout:fixed">
            <thead>${reportHead}</thead>
            <tbody>
              ${bodyRows}
              ${totalRow}
            </tbody>
          </table>
        </div>
        ${nominativeHTML}
        <div style="display:flex;justify-content:flex-end;margin-top:20px">${signatureBlockHTML('Le Statisticien', statisticienSigners)}</div>
      </article>
    `;
  }

  function exportStatsCSV() {
    const report = currentReport();
    const groups = activeGroups(report.mode);
    const groupTitles = groups.flatMap(group => [`${GROUP_LABELS[group]} G`, `${GROUP_LABELS[group]} F`, `${GROUP_LABELS[group]} T`]);
    const statValues = stats => groups.flatMap(group => {
      const entry = stats[group] || { boys: 0, girls: 0, total: 0 };
      return [entry.boys, entry.girls, entry.total];
    });
    const rows = [
      ['CEB de ' + (cebName || '')],
      ['Rapport', categoryDescription()],
      ['Périmètre', report.scope],
      ['Classe', selectedClassLevel || 'Toutes les classes'],
      [],
      report.mode === 'schools'
        ? ['École', ...groupTitles]
        : ['Classe', ...groupTitles]
    ];
    report.rows.forEach(row => {
      rows.push(report.mode === 'schools'
        ? [row.label, ...statValues(row.stats)]
        : [row.label, ...statValues(row.stats)]);
    });
    rows.push([report.totalLabel, ...statValues(report.totals)]);

    if (showNominative) {
      const classById = new Map(classes.map(cls => [String(cls.id), cls]));
      rows.push([], ['Liste nominative'], ['N°', 'Matricule', 'Nom', 'Prénom(s)', 'Sexe', 'Classe', 'Catégorie']);
      nominativeStudents().forEach((student, index) => {
        const classRecord = classById.get(String(student.class_id || ''));
        rows.push([
          index + 1,
          student.matricule || student.code || student.numero || '',
          student.nom || '',
          student.prenom || '',
          String(student.gender || student.sexe || '').toUpperCase(),
          classRecord ? formatClassName(classRecord) : '',
          studentCategoryLabel(student)
        ]);
      });
    }
    downloadCSV(`${exportBaseName()}.csv`, rows);
  }

  function previewStats() {
    const documentElement = viewContainer.querySelector('#statDocument');
    if (!documentElement) return;
    openPreview({
      title: `Aperçu — ${categoryDescription()}`,
      html: documentElement.outerHTML,
      onPrint: printPage,
      onCSV: exportStatsCSV
    });
  }

  async function load() {
    const key = cacheKey('statisticien_rapports', {
      periode: 'ceb', annee: state.activeSchoolYear || ''
    });
    try {
      await swrQuery(key, async () => {
        const [studentsResult, schoolsResult, classesResult] = await Promise.all([
          // Aucune liste de colonnes explicite : zéro erreur « column does not exist ».
          supabase.from('students').select('*'),
          supabase.from('schools').select('id,name,ceb').order('name'),
          supabase.from('classes').select('id,name,level,school_id').order('level').order('name')
        ]);
        const failedResult = [studentsResult, schoolsResult, classesResult].find(result => result.error);
        if (failedResult) throw failedResult.error;
        return {
          students: studentsResult.data || [],
          schools: schoolsResult.data || [],
          classes: classesResult.data || []
        };
      }, data => {
        students = sortStudents((data.students || []).slice()).filter(isActiveStudent);
        schools = mergeSchoolChoices(data.schools || []);
        classes = data.classes || [];
        if (activeView !== 'mutuelle') renderView();
      });
    } catch (error) {
      console.error('Impossible de charger les statistiques ESH/EDF.', error);
      if (activeView !== 'mutuelle') renderView(error && error.message ? error.message : String(error));
    }
  }

  load();
}
