/**
 * Vue Responsable des Examens et Concours — Candidats au CEP (CM2) de la CEB de Bagré.
 * Lecture seule : filtres École / Option CEP, KPI, tableau officiel, exports PDF / Excel / Word.
 */

import { esc } from '../utils/format.js';
import { sortStudents } from '../utils/students.js';
import { downloadCSV, printPage, wirePDFExportButton, downloadWord } from '../utils/export.js';
import {
  computeSportRows,
  isExamClass,
  loadSportRecords,
  renderSportSheetHTML,
  sportCSVRows
} from '../utils/examens-blancs-sport.js';
import { examSessionLabel } from '../utils/examens-blancs.js';
import { swrQuery, cacheKey, cacheKeys, setCached } from '../utils/fastCache.js';
import { installNumberInputGuards } from '../utils/numberInput.js';

installNumberInputGuards();

const CEP_OPTIONS = ['CEP seul', 'CEP + EG', 'CEP + BP'];

export function renderResponsableExamens(state, render, supabase) {
  const profile = state.profile;
  if (!profile) return '<div>Chargement...</div>';

  return `
    <div class="role-layout">
      <div class="role-content">
        <header class="role-topbar">
          <div>
            <h1>🎓 Responsable des Examens et Concours</h1>
            <p>Candidats au CEP — CEB de Bagré</p>
          </div>
          <div class="top-actions">
            <button class="btn" data-action="re-export-pdf">📄 PDF</button>
            <button class="btn" data-action="re-export-csv">📥 Excel (sans macros)</button>
            <button class="btn secondary" data-action="re-export-word">📝 Word</button>
            <button class="btn secondary" data-action="re-print">🖨️ Imprimer</button>
          </div>
        </header>

        <main class="role-main">
          <div class="card no-print" style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-action="re-tab" data-tab="candidats">🎓 Candidats CEP</button>
            <button class="btn secondary" data-action="re-tab" data-tab="sport">🏃 Épreuve de Sport (EPS) — CM1 / CM2</button>
          </div>
          <div id="reCandidatePanel" style="margin-top:16px">
            <div class="card">
              <h3 style="margin-top:0">🎓 Espace Responsable des Examens et Concours — Candidats au CEP</h3>
              <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
                <div class="form-group" style="margin:0;min-width:300px">
                  <label>École</label>
                  <select id="reSchoolFilter">
                    <option value="">Toutes les écoles de la CEB (Liste globale)</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;min-width:220px">
                  <label>Option CEP</label>
                  <select id="reOptionFilter">
                    <option value="">Toutes les options</option>
                    <option value="CEP seul">CEP seul</option>
                    <option value="CEP + EG">CEP + EG</option>
                    <option value="CEP + BP">CEP + BP</option>
                  </select>
                </div>
              </div>

              <div id="reKpis" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px"></div>

              <div class="table-wrap" style="margin-top:16px">
                <div id="reSheet"></div>
              </div>
            </div>
          </div>
          <div id="reSportPanel" style="display:none;margin-top:16px">
            <div class="card">
              <div class="no-print" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;justify-content:space-between">
                <div class="form-group" style="margin:0;min-width:280px">
                  <label>Classe (CM1 / CM2 uniquement)</label>
                  <select id="reSportClass">
                    <option value="">-- Choisir une classe --</option>
                  </select>
                </div>
                <div class="top-actions">
                  <div style="display:flex;flex-direction:column;gap:2px">
                    <button type="button" class="btn secondary" data-action="re-sport-print">🖨️ Imprimer / PDF</button>
                    <span class="btn-caption">Imprime la fiche EPS au format A4.</span>
                  </div>
                  <button type="button" class="btn" data-action="re-sport-csv">📊 Exporter Excel</button>
                </div>
              </div>
              <div id="reSportSheet" style="margin-top:12px"></div>
            </div>
          </div>
        </main>
      </div>
    </div>
  `;
}

export function setupResponsableExamens(container, state, render, supabase) {
  const sheetEl = container.querySelector('#reSheet');
  const kpiEl = container.querySelector('#reKpis');
  const schoolFilter = container.querySelector('#reSchoolFilter');
  const optionFilter = container.querySelector('#reOptionFilter');
  const candidatePanel = container.querySelector('#reCandidatePanel');
  const sportPanel = container.querySelector('#reSportPanel');
  const sportSheetEl = container.querySelector('#reSportSheet');
  const sportClassSelect = container.querySelector('#reSportClass');
  const session = state.activeSchoolYear || '';
  // Année de session sur 4 chiffres : « 2026-2027 » => « 2027 ».
  const sessionLabel = (String(session).match(/(\d{4})\D*$/) || [])[1] || '';

  let schools = [];
  let candidates = [];
  let filtered = [];
  let reTab = 'candidats';
  let sportClasses = [];
  let sportRows = [];
  let sportContext = {};
  let studentsByClass = new Map();

  wirePDFExportButton(
    container.querySelector('[data-action="re-export-pdf"]'),
    () => (reTab === 'sport' ? sportSheetEl : sheetEl),
    () => (reTab === 'sport' ? 'epreuve_sport_eps.pdf' : 'liste_candidats_cep.pdf'),
    { orientation: 'landscape', format: 'a4', margin: 10 }
  );
  container.querySelector('[data-action="re-export-csv"]')?.addEventListener('click', exportCSV);
  container.querySelector('[data-action="re-export-word"]')?.addEventListener('click', exportWord);
  container.querySelector('[data-action="re-print"]')?.addEventListener('click', printPage);

  schoolFilter?.addEventListener('change', applyFilters);
  optionFilter?.addEventListener('change', applyFilters);
  sportClassSelect?.addEventListener('change', () => loadSportForClass(sportClassSelect.value));
  container.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-action="re-tab"]');
    if (tab) {
      setTab(tab.dataset.tab || 'candidats');
      return;
    }
    if (e.target.closest('[data-action="re-sport-print"]')) {
      if (sportSheetEl && sportSheetEl.innerHTML.trim()) printPage();
      return;
    }
    if (e.target.closest('[data-action="re-sport-csv"]')) {
      downloadCSV('epreuve_sport_eps.csv', sportCSVRows(sportRows, sportContext));
    }
  });

  function setTab(tab) {
    reTab = tab === 'sport' ? 'sport' : 'candidats';
    if (candidatePanel) candidatePanel.style.display = reTab === 'sport' ? 'none' : '';
    if (sportPanel) sportPanel.style.display = reTab === 'sport' ? '' : 'none';
    container.querySelectorAll('[data-action="re-tab"]').forEach(button => {
      button.classList.toggle('secondary', button.dataset.tab !== reTab);
    });
  }

  function formatDob(iso) {
    if (!iso) return '';
    const d = new Date(String(iso) + 'T00:00:00');
    if (isNaN(d.getTime())) return String(iso);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  }

  function splitName(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/);
    return { nom: parts[0] || '', prenom: parts.slice(1).join(' ') };
  }

  function applyFilters() {
    const schoolId = schoolFilter ? schoolFilter.value : '';
    const option = optionFilter ? optionFilter.value : '';
    filtered = candidates.filter(c =>
      (!schoolId || String(c.schoolId) === String(schoolId)) &&
      (!option || String(c.option_cep || '').trim() === option)
    );
    renderKpis();
    renderTable();
  }

  function renderKpis() {
    const boys = filtered.filter(c => c.gender === 'M').length;
    const girls = filtered.filter(c => c.gender === 'F').length;
    const total = filtered.length;
    const card = (label, g, f, t) => `
      <div style="flex:1;min-width:190px;border:1px solid #cbd5e1;border-radius:8px;padding:10px 14px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.05)">
        <div style="font-size:13px;color:#64748b;font-weight:700;margin-bottom:6px">${esc(label)}</div>
        <div style="display:flex;gap:16px;font-weight:700;font-size:16px">
          <span style="color:#0f172a">G: ${g}</span>
          <span style="color:#dc2626">F: ${f}</span>
          <span style="color:#16a34a">T: ${t}</span>
        </div>
      </div>`;
    kpiEl.innerHTML =
      card('Total Candidats au CEP', boys, girls, total) +
      CEP_OPTIONS.map(o => {
        const g = filtered.filter(c => c.gender === 'M' && String(c.option_cep || '').trim() === o).length;
        const f = filtered.filter(c => c.gender === 'F' && String(c.option_cep || '').trim() === o).length;
        return card(`Option ${o}`, g, f, g + f);
      }).join('');
  }

  function renderTable() {
    const schoolId = schoolFilter ? schoolFilter.value : '';
    const selectedSchool = schools.find(s => String(s.id) === String(schoolId)) || null;
    const leftBlock = selectedSchool
      ? `<div>Circonscription d'Éducation de Base de Bagré</div><div>École : ${esc(selectedSchool.name)}</div><div>Classe : CM2</div>`
      : "<div>Circonscription d'Éducation de Base de Bagré</div>";
    const headerRows = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;font-size:13px;font-weight:700;line-height:1.4">
        <div style="text-align:left">${leftBlock}</div>
        <div style="text-align:right;white-space:nowrap"><div>Burkina Faso</div><div><em>La Patrie ou la Mort, nous vaincrons</em></div></div>
      </div>
      <h2 style="text-align:center;font-size:16px;font-weight:800;margin:6px 0 10px">LISTE DES CANDIDATS AU CEP — Session ${esc(sessionLabel)}</h2>`;
    sheetEl.innerHTML = headerRows + `
      <table style="border-collapse:collapse;width:100%;min-width:900px">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="border:1px solid #333;padding:6px">N°</th>
            <th style="border:1px solid #333;padding:6px">École</th>
            <th style="border:1px solid #333;padding:6px">Nom</th>
            <th style="border:1px solid #333;padding:6px">Prénom</th>
            <th style="border:1px solid #333;padding:6px">Sexe</th>
            <th style="border:1px solid #333;padding:6px">Date de naissance</th>
            <th style="border:1px solid #333;padding:6px">Lieu de naissance</th>
            <th style="border:1px solid #333;padding:6px">Option CEP</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((c, i) => {
            const { nom, prenom } = splitName(c.full_name);
            const st = c.gender === 'F' ? 'color:#dc2626;font-weight:600;' : '';
            const dob = c.date_naissance ? formatDob(c.date_naissance) : '—';
            return `
              <tr>
                <td style="border:1px solid #333;padding:6px;text-align:center;${st}">${i + 1}</td>
                <td style="border:1px solid #333;padding:6px;${st}">${esc(c.schoolName || '—')}</td>
                <td style="border:1px solid #333;padding:6px;${st}">${esc(nom)}</td>
                <td style="border:1px solid #333;padding:6px;${st}">${esc(prenom)}</td>
                <td style="border:1px solid #333;padding:6px;text-align:center;${st}">${c.gender === 'M' ? 'M' : (c.gender === 'F' ? 'F' : '')}</td>
                <td style="border:1px solid #333;padding:6px;text-align:center;${st}">${esc(dob)}</td>
                <td style="border:1px solid #333;padding:6px;${st}">${esc(c.lieu_naissance || '—')}</td>
                <td style="border:1px solid #333;padding:6px;${st}">${esc(c.option_cep || '—')}</td>
              </tr>`;
          }).join('') || '<tr><td colspan="8" style="border:1px solid #333;padding:6px;text-align:center">Aucun candidat</td></tr>'}
        </tbody>
      </table>`;
  }

  function currentRows() {
    if (reTab === 'sport') return sportCSVRows(sportRows, sportContext);
    return [
      ["Circonscription d'Éducation de Base de Bagré", '', '', '', '', '', '', ''],
      ...(schoolFilter && schoolFilter.value
        ? [[`École : ${(schools.find(s => String(s.id) === String(schoolFilter.value)) || {}).name || ''}`, '', '', '', '', '', '', ''], ['Classe : CM2', '', '', '', '', '', '', '']]
        : []),
      ['Burkina Faso', '', '', '', '', '', '', ''],
      ['La Patrie ou la Mort, nous vaincrons', '', '', '', '', '', '', ''],
      [`LISTE DES CANDIDATS AU CEP — Session ${sessionLabel}`, '', '', '', '', '', '', ''],
      ['N°', 'École', 'Nom', 'Prénom', 'Sexe', 'Date de naissance', 'Lieu de naissance', 'Option CEP'],
      ...filtered.map((c, i) => {
        const { nom, prenom } = splitName(c.full_name);
        return [i + 1, c.schoolName || '', nom, prenom, c.gender || '', formatDob(c.date_naissance), c.lieu_naissance || '', c.option_cep || ''];
      })
    ];
  }

  function exportCSV() {
    downloadCSV('liste_candidats_cep.csv', currentRows());
  }

  function exportWord() {
    const target = reTab === 'sport' ? sportSheetEl : sheetEl;
    if (!target || !target.innerHTML.trim()) return;
    downloadWord(
      target,
      reTab === 'sport' ? 'epreuve_sport_eps.doc' : 'liste_candidats_cep.doc',
      reTab === 'sport' ? 'Épreuve de Sport — Vitesse & Saut' : 'LISTE DES CANDIDATS AU CEP — Session ' + sessionLabel
    );
  }

  async function loadSportForClass(classId) {
    sportRows = [];
    sportContext = {};
    if (!sportSheetEl) return;
    if (!classId) {
      sportSheetEl.innerHTML = '<p style="color:#64748b;margin:0">Sélectionnez une classe CM1 ou CM2.</p>';
      return;
    }
    const key = cacheKey('responsable_examens_sport', { class_id: classId, session: session || 'toutes' });
    await swrQuery(key, async () => {
      // Examen et élèves en parallèle ; les élèves déjà chargés sont réutilisés.
      const knownStudents = studentsByClass.get(String(classId)) || null;
      const [examR, studentsR] = await Promise.all([
        supabase.from('exam_blancs').select('*').eq('class_id', classId).order('created_at', { ascending: false }).limit(1),
        knownStudents
          ? Promise.resolve({ data: knownStudents, error: null })
          : supabase.from('students').select('*').eq('class_id', classId).order('full_name')
      ]);
      const error = examR.error || studentsR.error; if (error) throw error;
      const exam = (examR.data || [])[0];
      if (!exam) return { noExam: true, students: studentsR.data || [], records: {} };
      const records = await loadSportRecords(supabase, exam.id);
      return { noExam: false, students: studentsR.data || [], records, exam };
    }, data => {
      if (!sportSheetEl || String(sportClassSelect?.value || '') !== String(classId)) return;
      if (data.noExam) {
        sportSheetEl.innerHTML = '<p style="color:#64748b;margin:0">Aucun examen blanc enregistré pour cette classe.</p>';
        return;
      }
      sportRows = computeSportRows(data.students || [], data.records);
      const exam = data.exam;
      const cls = sportClasses.find(item => String(item.id) === String(classId)) || {};
      const parts = [cls.name || cls.level || '', examSessionLabel(exam), session].filter(Boolean).join(' — ');
      sportContext = {
        classeLabel: parts,
        sessionLabel: examSessionLabel(exam),
        niveau: exam.niveau || '',
        schoolName: schools.find(school => String(school.id) === String(cls.school_id))?.name
          || (state.profile && (state.profile.ecole_nom || state.profile.schoolName)) || 'CEB de Bagré',
        activeSchoolYear: session
      };
      sportSheetEl.innerHTML = renderSportSheetHTML(sportRows, sportContext);
    });
  }

  async function loadData() {
    const key = cacheKey('responsable_examens_data', { session: session || 'toutes' });
    await swrQuery(key, async () => {
      // Écoles et classes en parallèle, puis une seule requête élèves pour les CM2.
      const [schoolsR, classesR] = await Promise.all([
        supabase.from('schools').select('id,name').order('name'),
        supabase.from('classes').select('id,name,level,niveau,school_id').order('name')
      ]);
      const allClasses = classesR.data || [];
      const cm2Classes = allClasses.filter(c => String(c.level || c.niveau || c.name || '').toUpperCase().includes('CM2'));
      const classIds = cm2Classes.map(c => c.id);
      let students = [];
      if (classIds.length) {
        const studentsR = await supabase.from('students').select('*').in('class_id', classIds).order('full_name');
        students = sortStudents(studentsR.data || []);
      }
      return { schools: schoolsR.data || [], classes: allClasses, students };
    }, data => {
      schools = data.schools || [];
      if (schoolFilter) {
        schoolFilter.innerHTML = '<option value="">Toutes les écoles de la CEB (Liste globale)</option>' +
          schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
      }
      const allClasses = data.classes || [];
      sportClasses = allClasses.filter(isExamClass);
      const cm2Classes = allClasses.filter(c => String(c.level || c.niveau || c.name || '').toUpperCase().includes('CM2'));
      const students = data.students || [];
      studentsByClass = new Map();
      students.forEach(student => {
        const id = String(student.class_id);
        const list = studentsByClass.get(id) || [];
        list.push(student);
        studentsByClass.set(id, list);
      });
      // Réutilisable par les autres vues grâce à la clé partagée.
      studentsByClass.forEach((list, id) => setCached(cacheKeys.students(id), list));
      const classById = {};
      cm2Classes.forEach(c => { classById[c.id] = c; });
      const schoolById = {};
      schools.forEach(s => { schoolById[s.id] = s; });

      candidates = students.map(s => {
        const cls = classById[s.class_id] || {};
        const schoolId = cls.school_id || s.school_id || '';
        const school = schoolById[schoolId] || {};
        return {
          id: s.id,
          schoolId,
          schoolName: school.name || s.ecole_nom || '',
          full_name: s.full_name || '',
          gender: s.gender || '',
          date_naissance: s.date_naissance || '',
          lieu_naissance: s.lieu_naissance || '',
          option_cep: s.option_cep || ''
        };
      });
      applyFilters();
      if (sportClassSelect) {
        sportClassSelect.innerHTML = '<option value="">-- Choisir une classe --</option>' +
          sportClasses.map(cls => `<option value="${esc(cls.id)}">${esc(cls.level || cls.name || cls.id)} — ${esc(schools.find(s => String(s.id) === String(cls.school_id))?.name || '')}</option>`).join('');
        if (sportClasses.length) {
          sportClassSelect.value = sportClasses[0].id;
          loadSportForClass(sportClasses[0].id).catch(error => {
            if (sportSheetEl) sportSheetEl.innerHTML = `<p style="color:#dc2626">Erreur de chargement : ${esc(error && error.message ? error.message : String(error))}</p>`;
          });
        } else if (sportSheetEl) {
          sportSheetEl.innerHTML = '<p style="color:#64748b;margin:0">Aucune classe CM1 ou CM2 dans la CEB.</p>';
        }
      }
    });
  }

  loadData().catch(error => {
    if (sheetEl) sheetEl.innerHTML = `<p style="color:#dc2626">Erreur de chargement : ${esc(error && error.message ? error.message : String(error))}</p>`;
  });
}