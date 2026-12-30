/**
 * Vue d'inscription — Champs : Matricule, Nom, Prénom, Sexe, Rôle, École,
 * Classe tenue (titulaire et directeur), Contact WhatsApp + identifiant / mot de passe.
 */

import { isDemoMode, supabase, getActiveProvince, getActiveProvinceId, switchProvince, supabase as currentSupabase } from '../supabaseClient.js';
import { getProvince, DEFAULT_PROVINCE_ID, isValidCeb, normalizeCebKey, ADMIN_WHATSAPP } from '../config/nakambeRegistry.js';
import {
  renderProvinceSelect,
  renderCebOptions,
  getActiveCeb,
  setActiveCeb,
  applyCebIdentity,
  applyNakambeIdentity,
  cebBrandTitle,
  cebSlogan
} from '../utils/provinceSelector.js';
import { DEFAULT_SCHOOL_NAMES, mergeSchoolChoices } from '../utils/schools.js';
import { getEmploymentOptions } from '../utils/agents.js';
import { esc } from '../utils/format.js';

export function renderRegister({ onLogin, onRegister }) {
  const brandTitle = "Éduc' Nakambé";
  const slogan = "";
  return `
    <div class="auth-container">
      <div class="auth-top-nav" style="width:100%;max-width:440px;margin:0 auto">
        <button type="button" class="auth-back-home" data-action="go-home">← Retour à l'accueil</button>
      </div>
      <div class="auth-card">
        <div class="auth-header">
          <div class="auth-welcome-badge">🌿 Rejoignez la communauté éducative de Éduc' Nakambé</div>
          <img src="/logo.png" alt="Logo" style="width: 72px; height: 72px; border-radius: 16px; object-fit: cover; margin: 0 auto 12px; display: block;" />
          <h1 data-ceb-title>${esc(brandTitle)}</h1>
          <p class="auth-welcome-sub">Créez votre compte : inscription simple et sécurisée.</p>
          <p class="auth-welcome-quote" data-ceb-slogan></p>
        </div>

        <p class="auth-switch">
          Déjà un compte ? <button type="button" class="auth-link" data-action="go-login">Se connecter</button>
        </p>

        <form id="registerForm" class="auth-form">
          ${renderProvinceSelect(undefined, 'provinceSelect', { includeAutre: true, emptyProvinceLabel: '-- Choisir une province --', emptyCebLabel: '-- Choisir une CEB --' })}
          <div class="form-group">
            <label for="lieuTravailSelect">Lieu de travail</label>
            <select name="lieu_travail" id="lieuTravailSelect">
              <option value="">-- Choisir --</option>
              <option value="Ecole">École</option>
              <option value="CEB">Bureau de la CEB</option>
            </select>
            <small>« École » pour les titulaires et directeurs ; « Bureau de la CEB » pour le personnel de la circonscription.</small>
          </div>
          <div class="form-group">
            <label>Matricule (optionnel)</label>
            <input type="text" name="matricule" placeholder="Ex: MAT-001">
          </div>
          <div class="form-group">
            <label>Nom</label>
            <input type="text" name="nom" placeholder="Ex: DIALLO" required>
          </div>
          <div class="form-group">
            <label>Prénom</label>
            <input type="text" name="prenom" placeholder="Ex: Moussa" required>
          </div>
          <div class="form-group">
            <label>Sexe</label>
            <select name="sexe" required>
              <option value="">-- Choisir --</option>
              <option value="M">Homme</option>
              <option value="F">Femme</option>
            </select>
          </div>
          <div class="form-group">
            <label>Fonction</label>
            <select name="role" id="roleSelect" required>
              <option value="">-- Choisir une fonction --</option>
              <option value="titulaire">Agent / Titulaire de classe</option>
              <option value="directeur">Directeur / Directrice d'école</option>
              <option value="chef_ceb">Chef de la CEB</option>
              <option value="encadreur">Encadreur pédagogique</option>
              <option value="chef_personnel">Chef du personnel</option>
              <option value="statisticien">Statisticien</option>
              <option value="responsable_examens">Responsable examens et concours</option>
              <option value="agent_bureau_ceb">Agent de bureau CEB</option>
            </select>
            <small>Sélectionnez votre fonction puis remplissez les champs correspondants.</small>
          </div>
          <div class="form-group">
            <label>Emploi</label>
            <select name="emploi" id="employmentSelect" required disabled>
              <option value="">-- Choisir un emploi --</option>
              <option value="PE">PE — Professeur des Écoles</option>
              <option value="PCE">PCE — Professeur Certifié des Écoles</option>
              <option value="IEPNF">IEPNF — Inspecteur de l'Éducation Préscolaire et Non Formelle</option>
            </select>
          </div>


          <div id="roleFields" style="display:none;margin-top:12px;padding:12px;background:#f1f5f9;border-radius:6px">
            <div id="schoolClassFields">
            <div class="form-group" id="schoolCodeGroup" style="display:none">
              <label for="schoolCodeInput" style="font-weight:700">🔑 Code École (fourni par votre directeur)</label>
              <input type="text" id="schoolCodeInput" name="school_code" placeholder="Ex: BAG-01" autocomplete="off" style="text-transform:uppercase;font-weight:700;font-size:1.05rem;letter-spacing:1px">
              <small id="schoolCodeHint">Saisissez le Code École pour rejoindre directement votre école.</small>
              <div id="schoolCodeBox" style="display:none;margin-top:8px;padding:10px 12px;background:#ecfdf5;border:1px solid #86efac;border-radius:8px;color:#166534;font-weight:600;font-size:0.9rem"></div>
            </div>
            <div class="form-group" id="schoolListToggleGroup" style="display:none;margin-top:-4px">
              <button type="button" id="toggleSchoolListBtn" class="auth-link" style="font-size:0.85rem;text-decoration:underline">Ou choisir dans la liste des écoles existantes :</button>
            </div>
            <div class="form-group" id="schoolSelectGroup">
              <label id="schoolLabel">École</label>
              <select name="schoolName" id="schoolSelect">
                <option value="">-- Choisir une école --</option>
                ${DEFAULT_SCHOOL_NAMES.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" id="createSchoolGroup" style="display:none">
              <button type="button" class="btn secondary" id="toggleCreateSchoolBtn" style="width:100%">➕ Créer mon école</button>
              <div id="createSchoolFields" style="display:none;margin-top:8px">
                <label for="newSchoolNameInput" id="newSchoolNameLabel">Nom officiel de la nouvelle école</label>
                <input type="text" id="newSchoolNameInput" name="new_school_name" placeholder="Ex: École Primaire de Kankou">
                <small id="newSchoolNameHint">Son Code École unique sera généré automatiquement à la validation.</small>
              </div>
            </div>
            <div id="titulaireClassGroup" style="display:none;margin-top:10px">
              <div class="form-group">
                <label for="classLevelSelect" id="classLevelLabel">Classe tenue — Niveau</label>
                <select name="classLevel" id="classLevelSelect">
                  <option value="">-- Choisir le niveau --</option>
                  <option value="CP1">CP1</option>
                  <option value="CP2">CP2</option>
                  <option value="CE1">CE1</option>
                  <option value="CE2">CE2</option>
                  <option value="CM1">CM1</option>
                  <option value="CM2">CM2</option>
                </select>
              </div>
              <div class="form-group" id="classNameGroup">
                <label for="classNameInput" id="classNameLabel">Classe tenue — Nom (optionnel)</label>
                <input type="text" name="className" id="classNameInput" placeholder="Ex: CM2 A">
              </div>
              <div class="form-group">
                <label for="divisionSelect">Division / Groupe</label>
                <select name="division_classe" id="divisionSelect">
                  <option value="">Classe unique</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
                <small>« Classe unique » affiche « CP1 » ; « A » affiche « CP1 A ».</small>
              </div>
            </div>
            </div>
            <div id="encadreurSchoolsGroup" class="form-group" style="display:none">
              <label>Écoles encadrées / Zone d'encadrement</label>
              <div id="encadreurSchoolsList" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px"></div>
            </div>
            <div id="districtStructureGroup" class="form-group" style="display:none">
              <label for="districtStructure">Structure</label>
              <input id="districtStructure" value="" readonly>
              <small>Votre fonction est rattachée à la circonscription.</small>
            </div>
            <p id="schoolLoadStatus" role="status" aria-live="polite"></p>
          </div>

          <div class="form-group">
            <label>Contact WhatsApp (indicatif +226)</label>
            <input type="tel" name="whatsapp" placeholder="Ex: 07 01 23 45 67" required>
          </div>
          <div class="form-group">
            <label>Identifiant (téléphone ou nom d'utilisateur)</label>
            <input type="text" name="identifiant" placeholder="Ex: 0701234567 ou m.diallo" required>
          </div>
          <div class="form-group">
            <label>Mot de passe</label>
            <input type="password" name="password" placeholder="Min. 6 caractères" minlength="6" required>
          </div>

          <button type="submit" class="btn-primary" id="registerSubmit" style="width:100%;margin-top:8px">
            ✓ Valider l'inscription
          </button>
        </form>

        <p class="auth-footer">
          Déjà un compte ? <button type="button" class="auth-link" id="goLoginBtn" data-action="go-login">Se connecter</button>
        </p>
      </div>
      <p class="ceb-devise" data-ceb-slogan style="text-align:center;font-size:12px;color:#64748b;margin:14px 0 0;font-style:italic">${esc(slogan)}</p>
    </div>
  `;
}

export function setupRegister(container, { onLogin, onRegister, onProvinceChange, onGoHome }) {
  const form = container.querySelector('#registerForm');
  const roleSelect = container.querySelector('#roleSelect');
  const employmentSelect = container.querySelector('#employmentSelect');
  const roleFields = container.querySelector('#roleFields');
  const schoolClassFields = container.querySelector('#schoolClassFields');
  const encadreurSchoolsGroup = container.querySelector('#encadreurSchoolsGroup');
  const encadreurSchoolsList = container.querySelector('#encadreurSchoolsList');
  const schoolLoadStatus = container.querySelector('#schoolLoadStatus');
  const districtStructureGroup = container.querySelector('#districtStructureGroup');
  const schoolSelect = container.querySelector('#schoolSelect');
  const cebGroup = container.querySelector('#cebGroup');
  const cebSelect = container.querySelector('#cebSelect');
  const cebAutreInput = container.querySelector('#cebAutreInput');
  const schoolCodeGroup = container.querySelector('#schoolCodeGroup');
  const schoolCodeInput = container.querySelector('#schoolCodeInput');
  const schoolCodeHint = container.querySelector('#schoolCodeHint');
  const schoolCodeBox = container.querySelector('#schoolCodeBox');
  const schoolListToggleGroup = container.querySelector('#schoolListToggleGroup');
  const toggleSchoolListBtn = container.querySelector('#toggleSchoolListBtn');
  const schoolSelectGroup = container.querySelector('#schoolSelectGroup');
  const schoolLabel = container.querySelector('#schoolLabel');
  let showSchoolList = false;
  let codeAutoSelectedId = null;
  const createSchoolGroup = container.querySelector('#createSchoolGroup');
  const toggleCreateSchoolBtn = container.querySelector('#toggleCreateSchoolBtn');
  const createSchoolFields = container.querySelector('#createSchoolFields');
  const newSchoolNameInput = container.querySelector('#newSchoolNameInput');
  let creatingSchool = false;
  const titulaireClassGroup = container.querySelector('#titulaireClassGroup');
  const classLevelSelect = container.querySelector('#classLevelSelect');
  const classLevelLabel = container.querySelector('#classLevelLabel');
  const classNameGroup = container.querySelector('#classNameGroup');
  const classNameLabel = container.querySelector('#classNameLabel');
  const classNameInput = container.querySelector('#classNameInput');
  const provinceSelect = container.querySelector('#provinceSelect');
  const BAGRE_CEB = 'CEB de Bagré';
  let activeProvince = null;
  let schools = [];
  let schoolRows = [];
  let schoolChoicesReady = isDemoMode;
  let cebChosenByUser = false;

  function currentProvinceId() {
    return (activeProvince && activeProvince.id) || DEFAULT_PROVINCE_ID;
  }

  /** Vrai uniquement pour Province = Boulgou ET CEB = Bagré. */
  function isBagreCeb() {
    return currentProvinceId() === DEFAULT_PROVINCE_ID
      && normalizeCebKey(getSelectedCeb()) === normalizeCebKey(BAGRE_CEB);
  }

  function rowCebKey(row) {
    return normalizeCebKey((row && (row.ceb_nom || row.ceb)) || '');
  }

  /**
   * Filtre strict des écoles selon la province et la CEB sélectionnée :
   * - Boulgou + CEB de Bagré : écoles de la CEB de Bagré (liste officielle + base).
   * - Toute autre CEB (Boulgou, Koulpélogo, Kourittenga) : uniquement les écoles
   *   de la base dont la CEB est exactement la CEB sélectionnée.
   */
  function computeSchoolChoices() {
    if (isBagreCeb()) {
      if (isDemoMode) return mergeSchoolChoices([]);
      const bagreKey = normalizeCebKey(BAGRE_CEB);
      const bagreRows = (schoolRows || []).filter(row => {
        const key = rowCebKey(row);
        return !key || key === bagreKey;
      });
      return mergeSchoolChoices(bagreRows);
    }
    if (isDemoMode) return [];
    const cebKey = normalizeCebKey(getSelectedCeb());
    if (!cebKey) return [];
    const seen = new Set();
    const result = [];
    (schoolRows || []).forEach(row => {
      if (!row || !row.name) return;
      if (rowCebKey(row) !== cebKey) return;
      const key = normalizeCebKey(row.name);
      if (seen.has(key)) return;
      seen.add(key);
      result.push({ ...row, isFallback: false, isLegacy: false });
    });
    return result;
  }

  function isCebWorkplaceSelected() {
    const lieuTravailSelect = container.querySelector('#lieuTravailSelect');
    return !!lieuTravailSelect && lieuTravailSelect.value === 'CEB';
  }

  /** Directeur hors CEB de Bagré : saisie libre du nom de son école. */
  function directorMustTypeSchool() {
    const role = roleSelect ? roleSelect.value : '';
    return role === 'directeur' && !isCebWorkplaceSelected() && !isBagreCeb();
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getSelectedCeb() {
    const fallback = (activeProvince && activeProvince.defaultCeb) || '';
    if (!cebSelect) return fallback;
    if (cebSelect.value === '__autre__') return (cebAutreInput ? cebAutreInput.value : '').trim() || fallback;
    return (cebSelect.value || '').trim() || fallback;
  }

  function syncCebUI() {
    const isAutre = !!(cebSelect && cebSelect.value === '__autre__');
    if (cebAutreInput) {
      cebAutreInput.style.display = isAutre ? 'block' : 'none';
      cebAutreInput.required = isAutre;
    }
    const structureInput = container.querySelector('#districtStructure');
    if (structureInput) structureInput.value = getSelectedCeb() || (activeProvince && activeProvince.defaultCeb) || '';
    if (!cebChosenByUser) return;
    const isAutreEmpty = !!(cebSelect && cebSelect.value === '__autre__') && !(cebAutreInput && cebAutreInput.value.trim());
    if (isAutreEmpty) applyNakambeIdentity();
    else applyCebIdentity(getSelectedCeb());
  }

  function renderCebChoices() {
    if (!cebSelect || !activeProvince) return;
    const current = cebSelect.value;
    const names = (activeProvince.cebs || []).slice();
    const wanted = current && current !== '__autre__' && names.includes(current)
      ? current
      : (getActiveCeb(activeProvince.id) || (activeProvince && activeProvince.defaultCeb));
    cebSelect.innerHTML = renderCebOptions(activeProvince.id, wanted, { includeAutre: true });
    if (wanted && names.includes(wanted)) {
      cebSelect.value = wanted;
    } else if (activeProvince && activeProvince.defaultCeb && names.includes(activeProvince.defaultCeb)) {
      cebSelect.value = (activeProvince && activeProvince.defaultCeb) || '';
    } else if (names.length) {
      cebSelect.value = names[0];
    }
    syncCebUI();
  }

  function findSchoolByCode(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!code) return null;
    return schools.find(school => String(school.code_ecole || '').trim().toUpperCase() === code) || null;
  }

  function getSchoolCeb(school) {
          return String((school && (school.ceb_nom || school.ceb)) || '').trim() || getSelectedCeb() || (activeProvince && activeProvince.defaultCeb) || '';
  }

  function updateSchoolCodeFeedback() {
    const raw = (schoolCodeInput ? schoolCodeInput.value : '').trim();
    if (!raw) {
      if (schoolCodeBox) {
        schoolCodeBox.style.display = 'none';
        schoolCodeBox.textContent = '';
      }
      if (schoolCodeHint) {
        schoolCodeHint.textContent = 'Saisissez le Code École pour rejoindre directement votre école.';
        schoolCodeHint.style.color = '';
      }
      if (codeAutoSelectedId && schoolSelect && String(schoolSelect.value) === String(codeAutoSelectedId)) {
        schoolSelect.value = '';
      }
      codeAutoSelectedId = null;
      return;
    }
    const match = findSchoolByCode(raw);
    if (match) {
      if (schoolCodeBox) {
        schoolCodeBox.textContent = '✓ École reconnue : ' + match.name + ' (' + getSchoolCeb(match) + ')';
        schoolCodeBox.style.display = 'block';
      }
      if (schoolCodeHint) {
        schoolCodeHint.textContent = '';
        schoolCodeHint.style.color = '';
      }
      if (schoolSelect) {
        const option = Array.from(schoolSelect.options).find(opt => String(opt.value) === String(match.id));
        if (option) {
          schoolSelect.value = option.value;
          codeAutoSelectedId = match.id;
        }
      }
    } else {
      if (schoolCodeBox) {
        schoolCodeBox.style.display = 'none';
        schoolCodeBox.textContent = '';
      }
      codeAutoSelectedId = null;
      if (schoolCodeHint) {
        schoolCodeHint.textContent = 'Code École introuvable. Vérifiez le code donné par votre directeur.';
        schoolCodeHint.style.color = '#dc2626';
      }
    }
  }

  function refreshSchoolOptions() {
    schools = computeSchoolChoices();
    if (schoolSelect) {
      const current = schoolSelect.value;
      schoolSelect.innerHTML = '<option value="">-- Choisir une école --</option>' +
        schools.map(school => `<option value="${escapeHtml(school.id)}" data-name="${escapeHtml(school.name)}">${escapeHtml(school.name)}</option>`).join('');
      if (current && Array.from(schoolSelect.options).some(option => option.value === current)) schoolSelect.value = current;
    }
    if (encadreurSchoolsList) {
      encadreurSchoolsList.innerHTML = schools.map(school => `
        <label style="display:flex;align-items:center;gap:8px;padding:8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff">
          <input type="checkbox" name="encadreeSchool" value="${escapeHtml(school.id)}">
          <span>${escapeHtml(school.name)}</span>
        </label>`).join('');
    }
  }

  function renderSchoolChoices() {
    if (cebSelect) renderCebChoices();
    refreshSchoolOptions();
  }

  const ECOLE_ROLE_OPTIONS = [
    { value: 'titulaire', label: 'Agent / Titulaire de classe' },
    { value: 'directeur', label: 'Directeur / Directrice d\'école' }
  ];
  const CEB_ROLE_OPTIONS = [
    { value: 'chef_ceb', label: 'Chef de la CEB' },
    { value: 'encadreur', label: 'Encadreur pédagogique' },
    { value: 'chef_personnel', label: 'Chef du personnel' },
    { value: 'statisticien', label: 'Statisticien' },
    { value: 'responsable_examens', label: 'Responsable examens et concours' },
    { value: 'agent_bureau_ceb', label: 'Agent de bureau CEB' }
  ];

  function updateRoleOptions() {
    if (!roleSelect) return;
    const lieuTravailSelect = container.querySelector('#lieuTravailSelect');
    const lieu = lieuTravailSelect ? lieuTravailSelect.value : '';
    const currentRole = roleSelect.value;
    let options;
    if (lieu === 'Ecole') options = ECOLE_ROLE_OPTIONS;
    else if (lieu === 'CEB') options = CEB_ROLE_OPTIONS;
    else options = [...ECOLE_ROLE_OPTIONS, ...CEB_ROLE_OPTIONS];
    roleSelect.innerHTML = '<option value="">-- Choisir une fonction --</option>' +
      options.map(r => `<option value="${escapeHtml(r.value)}">${escapeHtml(r.label)}</option>`).join('');
    if (options.some(r => r.value === currentRole)) roleSelect.value = currentRole;
  }

  function refreshRoleFields() {
    const lieuTravailSelect = container.querySelector('#lieuTravailSelect');
    if (lieuTravailSelect) {
      const role = roleSelect ? roleSelect.value : '';
      const defaultLieu = (role === 'titulaire' || role === 'directeur') ? 'Ecole' : (role ? 'CEB' : '');
      if (defaultLieu && !lieuTravailSelect.value) lieuTravailSelect.value = defaultLieu;
    }
    updateRoleOptions();
    const role = roleSelect ? roleSelect.value : '';
    const currentLieu = lieuTravailSelect ? lieuTravailSelect.value : '';
    const isCEBWorkplace = currentLieu === 'CEB';
    const needsSchool = !isCEBWorkplace && (role === 'titulaire' || role === 'directeur' || role === 'chef_ceb');
    const isEncadreur = role === 'encadreur';
    const isDistrictRole = ['chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens', 'agent_bureau_ceb'].includes(role);
    const isCebRole = role === 'directeur' || role === 'chef_ceb' || isDistrictRole;
    const canAssignClass = role === 'titulaire' || role === 'directeur';
    const hasClassLevel = classLevelSelect && classLevelSelect.value && classLevelSelect.value !== 'Aucune';

    if (employmentSelect) {
      const currentEmployment = employmentSelect.value;
      const employmentOptions = getEmploymentOptions(role);
      employmentSelect.innerHTML = '<option value="">-- Choisir un emploi --</option>' +
        employmentOptions.map(option => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join('');
      employmentSelect.disabled = !role;
      employmentSelect.required = !!role;
      employmentSelect.value = employmentOptions.length === 1
        ? employmentOptions[0].value
        : (employmentOptions.some(option => option.value === currentEmployment) ? currentEmployment : '');
    }

    if (roleFields) roleFields.style.display = role ? 'block' : 'none';
    const isTeacher = role === 'titulaire';
    const isDirector = role === 'directeur' || role === 'chef_ceb';
    if (cebGroup) cebGroup.style.display = isCebRole ? 'block' : 'none';
    if (schoolClassFields) schoolClassFields.style.display = needsSchool ? 'block' : 'none';
    if (schoolCodeGroup) schoolCodeGroup.style.display = (isTeacher && !isCEBWorkplace) ? 'block' : 'none';
    if (schoolListToggleGroup) schoolListToggleGroup.style.display = (isTeacher && !isCEBWorkplace) ? 'block' : 'none';
    if (toggleSchoolListBtn) {
      toggleSchoolListBtn.textContent = showSchoolList
        ? 'Masquer la liste des écoles'
        : 'Ou choisir dans la liste des écoles existantes :';
    }
    const freeSchoolEntry = directorMustTypeSchool();
    if (createSchoolGroup) createSchoolGroup.style.display = (isDirector && !isCEBWorkplace) ? 'block' : 'none';
    if (toggleCreateSchoolBtn) toggleCreateSchoolBtn.style.display = freeSchoolEntry ? 'none' : '';
    const newSchoolNameLabel = container.querySelector('#newSchoolNameLabel');
    const newSchoolNameHint = container.querySelector('#newSchoolNameHint');
    if (newSchoolNameLabel) {
      newSchoolNameLabel.textContent = freeSchoolEntry ? 'Nom de votre école' : 'Nom officiel de la nouvelle école';
    }
    if (newSchoolNameHint) {
      newSchoolNameHint.textContent = freeSchoolEntry
        ? 'Saisissez directement le nom de votre école dans cette CEB. Son Code École unique sera généré à la validation.'
        : 'Son Code École unique sera généré automatiquement à la validation.';
    }
    if (newSchoolNameInput) newSchoolNameInput.required = freeSchoolEntry;
    if (createSchoolFields) createSchoolFields.style.display = (freeSchoolEntry || creatingSchool) ? 'block' : 'none';
    if (encadreurSchoolsGroup) encadreurSchoolsGroup.style.display = isEncadreur ? 'block' : 'none';
    if (districtStructureGroup) districtStructureGroup.style.display = isDistrictRole ? 'block' : 'none';
    if (schoolSelectGroup) {
      let showSelect = false;
      if (isCEBWorkplace) showSelect = false;
      else if (isTeacher) showSelect = showSchoolList;
      else if (isDirector) showSelect = role === 'directeur' ? (isBagreCeb() && !creatingSchool) : !creatingSchool;
      else if (needsSchool) showSelect = true;
      schoolSelectGroup.style.display = showSelect ? 'block' : 'none';
    }
    if (schoolLabel) {
      schoolLabel.textContent = isDirector
        ? (role === 'directeur' && !isBagreCeb() ? 'École' : 'Sélectionner mon école existante')
        : 'École';
    }
    if (schoolSelect) {
      const hideExisting = isDirector && creatingSchool;
      schoolSelect.disabled = !needsSchool || hideExisting;
      // La validation du choix (liste, Code École ou création) est faite à l'envoi.
      schoolSelect.required = false;
    }
    syncCebUI();
    if (titulaireClassGroup) titulaireClassGroup.style.display = canAssignClass ? 'block' : 'none';
    if (classLevelSelect) {
      classLevelSelect.disabled = !canAssignClass;
      classLevelSelect.required = canAssignClass;
    }
    if (classLevelLabel) classLevelLabel.textContent = 'Classe tenue — Niveau';
    if (classNameGroup) classNameGroup.style.display = canAssignClass && hasClassLevel ? 'block' : 'none';
    if (classNameInput) {
      classNameInput.disabled = !canAssignClass || !hasClassLevel;
      if (classNameLabel) classNameLabel.textContent = 'Classe tenue — Nom (optionnel)';
    }
  }

  const lieuTravailSelect = container.querySelector('#lieuTravailSelect');
  if (roleSelect) roleSelect.addEventListener('change', refreshRoleFields);
  if (classLevelSelect) classLevelSelect.addEventListener('change', refreshRoleFields);
  if (lieuTravailSelect) lieuTravailSelect.addEventListener('change', () => { updateRoleOptions(); refreshRoleFields(); });
  if (cebSelect) {
    cebSelect.addEventListener('change', () => {
      cebChosenByUser = true;
      if (cebSelect.value !== '__autre__' && cebSelect.value) {
        setActiveCeb(cebSelect.value, currentProvinceId());
      }
      syncCebUI();
      refreshSchoolOptions();
      refreshRoleFields();
      if (cebSelect.value === '__autre__' && cebAutreInput) cebAutreInput.focus();
    });
  }
  if (cebAutreInput) cebAutreInput.addEventListener('input', () => {
    cebChosenByUser = true;
    syncCebUI();
    refreshSchoolOptions();
    refreshRoleFields();
  });
  if (toggleCreateSchoolBtn) {
    toggleCreateSchoolBtn.addEventListener('click', () => {
      creatingSchool = !creatingSchool;
      if (createSchoolFields) createSchoolFields.style.display = creatingSchool ? 'block' : 'none';
      toggleCreateSchoolBtn.textContent = creatingSchool ? '↩ Choisir une école existante' : '➕ Créer mon école';
      if (creatingSchool && newSchoolNameInput) newSchoolNameInput.focus();
      refreshRoleFields();
    });
  }
  if (schoolCodeInput) {
    schoolCodeInput.addEventListener('input', updateSchoolCodeFeedback);
  }
  if (toggleSchoolListBtn) {
    toggleSchoolListBtn.addEventListener('click', () => {
      showSchoolList = !showSchoolList;
      refreshRoleFields();
      if (showSchoolList && schoolSelect) schoolSelect.focus();
    });
  }
  if (schoolSelect) {
    schoolSelect.addEventListener('change', () => {
      if (!roleSelect || roleSelect.value !== 'titulaire') return;
      const selected = schools.find(school => String(school.id) === String(schoolSelect.value));
      if (!selected) {
        if (schoolCodeInput) schoolCodeInput.value = '';
        updateSchoolCodeFeedback();
        return;
      }
      const code = String(selected.code_ecole || '').trim();
      if (schoolCodeInput) schoolCodeInput.value = code;
      if (code) {
        updateSchoolCodeFeedback();
      } else {
        if (schoolCodeBox) {
          schoolCodeBox.textContent = '✓ École sélectionnée : ' + selected.name + ' (' + getSchoolCeb(selected) + ')';
          schoolCodeBox.style.display = 'block';
        }
        if (schoolCodeHint) {
          schoolCodeHint.textContent = 'Cette école n’a pas encore de Code École.';
          schoolCodeHint.style.color = '';
        }
      }
    });
  }

  // Bascule vers la connexion : vide la saisie d'inscription en cours.
  const resetAndGoLogin = () => {
    try { if (form) form.reset(); } catch (_) {}
    try {
      container.querySelectorAll('input, select, textarea').forEach(field => {
        if (field.type === 'checkbox' || field.type === 'radio') field.checked = false;
        else if (field.tagName === 'SELECT') field.selectedIndex = 0;
        else field.value = '';
      });
    } catch (_) {}
    if (typeof onLogin === 'function') onLogin();
  };
  container.querySelectorAll('#goLoginBtn, [data-action="go-login"]').forEach(btn => {
    btn.addEventListener('click', resetAndGoLogin);
  });
  container.querySelectorAll('[data-action="go-home"]').forEach(btn => {
    if (typeof onGoHome === 'function') btn.addEventListener('click', () => onGoHome());
  });

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const role = roleSelect ? roleSelect.value : '';
      const needsSchool = role === 'titulaire' || role === 'directeur' || role === 'chef_ceb';
      let schoolName = null;
      let schoolIdValue = null;
      let newSchoolName = null;
      const cebName = getSelectedCeb() || (activeProvince && activeProvince.defaultCeb) || '';
      if (activeProvince && isValidCeb(activeProvince.id, cebName)) setActiveCeb(cebName, activeProvince.id);
      else applyCebIdentity(cebName);
      const selectedSchools = Array.from(container.querySelectorAll('input[name="encadreeSchool"]:checked'))
        .map(input => input.value);

      if ((needsSchool || role === 'encadreur') && !schoolChoicesReady) {
        alert('Attendez le chargement de la liste des écoles avant de continuer.');
        return;
      }
      if (role === 'encadreur' && !selectedSchools.length) {
        alert('Sélectionnez au moins une école à encadrer.');
        return;
      }

      if (role === 'directeur' || role === 'chef_ceb') {
        if (directorMustTypeSchool()) {
          newSchoolName = (newSchoolNameInput ? newSchoolNameInput.value : '').trim();
          if (!newSchoolName) {
            alert('Saisissez le nom de votre école.');
            return;
          }
          schoolName = newSchoolName;
        } else if (creatingSchool) {
          newSchoolName = (newSchoolNameInput ? newSchoolNameInput.value : '').trim();
          if (!newSchoolName) {
            alert('Saisissez le nom officiel de votre nouvelle école.');
            return;
          }
          schoolName = newSchoolName;
        } else if (schoolSelect && schoolSelect.value) {
          schoolIdValue = schoolSelect.value;
          schoolName = schoolSelect.selectedOptions[0]?.dataset.name || schoolSelect.value;
        } else {
          alert('Choisissez une école existante ou créez votre école.');
          return;
        }
      } else if (role === 'titulaire') {
        const rawCode = (schoolCodeInput ? schoolCodeInput.value : '').trim();
        if (rawCode) {
          const match = findSchoolByCode(rawCode);
          if (!match) {
            alert('Code École introuvable : ' + rawCode + '. Vérifiez le code donné par votre directeur.');
            return;
          }
          schoolIdValue = match.id;
          schoolName = match.name;
        } else if (schoolSelect && schoolSelect.value) {
          schoolIdValue = schoolSelect.value;
          schoolName = schoolSelect.selectedOptions[0]?.dataset.name || schoolSelect.value;
        } else {
          alert('Saisissez le Code École fourni par votre directeur (ou choisissez votre école dans la liste).');
          return;
        }
      }

      const submitBtn = container.querySelector('#registerSubmit');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Création en cours...';
      }

      const formData = new FormData(form);
      const classLevel = ((role === 'titulaire' || role === 'directeur') && classLevelSelect) ? (classLevelSelect.value || null) : null;
      const divisionClasse = ((formData.get('division_classe') || '').trim() || '').toUpperCase();
      const canonicalClassName = classLevel && classLevel !== 'Aucune'
        ? (divisionClasse && divisionClasse !== 'UNIQUE' ? `${classLevel} ${divisionClasse}` : classLevel)
        : null;
      const className = (role === 'titulaire' || role === 'directeur') && classLevel && classLevel !== 'Aucune'
        ? ((formData.get('className') || '').trim() || canonicalClassName)
        : null;

      try {
        const userData = {
          matricule: (formData.get('matricule') || '').trim() || null,
          nom: (formData.get('nom') || '').trim(),
          prenom: (formData.get('prenom') || '').trim(),
          sexe: formData.get('sexe') || null,
          role,
          emploi: (formData.get('emploi') || '').trim() || null,
          schoolName,
          schoolId: schoolIdValue,
          schoolCode: role === 'titulaire' && schoolCodeInput ? (schoolCodeInput.value || '').trim() || null : null,
          newSchoolName,
          createSchool: !!newSchoolName,
          cebName,
          followedSchools: role === 'encadreur' ? selectedSchools : [],
          structure: role === 'encadreur' || ['chef_ceb', 'chef_personnel', 'statisticien', 'responsable_examens'].includes(role)
            ? cebName
            : schoolName,
          classLevel,
          className,
          divisionClasse: divisionClasse && divisionClasse !== 'UNIQUE' ? divisionClasse : null,
          lieuTravail: (formData.get('lieu_travail') || '').trim() || null,
          whatsapp: (formData.get('whatsapp') || '').trim(),
          identifiant: formData.get('identifiant'),
          password: formData.get('password')
        };
        const registerResult = await onRegister(userData);
        const autoActivated = !!(registerResult && registerResult.autoActivated);
        if (autoActivated) {
          // Forfait Accès École actif : compte activé immédiatement, sans file d'attente WhatsApp.
          form.style.display = 'none';
          const autoDiv = document.createElement('div');
          autoDiv.style.textAlign = 'center';
          autoDiv.style.marginTop = '20px';
          autoDiv.innerHTML = `
            <div style="background:#f0fdf4; border:1px solid #86efac; border-radius:8px; padding:20px; max-width:340px; margin:0 auto">
              <p style="font-size:1rem; color:#166534; margin:0; font-weight:700">✅ Compte activé automatiquement !</p>
              <p style="font-size:0.9rem; color:#166534; margin:8px 0 0">Votre école est déjà couverte par le Forfait Accès École pour cette année scolaire. Vous pouvez utiliser la plateforme dès maintenant.</p>
            </div>`;
          form.parentNode.insertBefore(autoDiv, form);
          return;
        }
        // Ouvrir WhatsApp automatiquement a l'inscription
        const roleLabelText = ([...ECOLE_ROLE_OPTIONS, ...CEB_ROLE_OPTIONS].find(r => r.value === role) || {}).label || role;
        const provinceInfo = activeProvince || getProvince(getActiveProvinceId()) || { label: '' };
        const message = `Bonjour Administrateur Educ' Nakambe, je viens de creer mon compte : ${esc(userData.nom)} ${esc(userData.prenom)} | Fonction : ${esc(roleLabelText)} | Province : ${esc(provinceInfo.label || '')} | CEB : ${esc(cebName)} | Ecole : ${esc(schoolName || '—')} | WhatsApp : ${esc((formData.get('whatsapp') || '').trim())}. Merci d'activer mon acces.`;
        const whatsappUrl = `https://wa.me/${ADMIN_WHATSAPP}?text=${encodeURIComponent(message)}`;
        const opened = window.open(whatsappUrl, '_blank');
        if (!opened) window.location.href = whatsappUrl;

        // Afficher message a l'ecran
        form.style.display = 'none';
        const successDiv = document.createElement('div');
        successDiv.style.textAlign = 'center';
        successDiv.style.marginTop = '20px';
        successDiv.innerHTML = `
          <div style="background:#f0fdf4; border:1px solid #86efac; border-radius:8px; padding:20px; max-width:320px; margin:0 auto">
            <p style="font-size:1rem; color:#166534; margin:0">⏳ Compte enregistré — En attente d'activation. Appuyez sur Envoyer dans WhatsApp pour finaliser votre demande auprès de l'administrateur.</p>
            <button id="openWhatsAppBtn" style="margin-top:12px; padding:8px 16px; background:#16a34a; color:#fff; border:none; border-radius:4px; font-weight:700; cursor:pointer;">📲 Ouvrir WhatsApp</button>
          </div>`;
        form.parentNode.insertBefore(successDiv, form);
        document.getElementById('openWhatsAppBtn').addEventListener('click', () => window.open(whatsappUrl, '_blank'));
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "✓ Valider l'inscription";
        }
      }
    });
  }

  async function loadSchoolsFromBase() {
    if (isDemoMode) {
      schoolRows = [];
      schoolChoicesReady = true;
      renderSchoolChoices();
      return;
    }
    schoolChoicesReady = false;
    if (schoolLoadStatus) {
      schoolLoadStatus.textContent = 'Chargement des écoles…';
      schoolLoadStatus.style.color = '';
    }
    try {
      let result = await supabase.from('schools').select('id,name,ceb,code_ecole,ceb_nom').order('name');
      if (result.error && /column/i.test(result.error.message || '')) {
        result = await supabase.from('schools').select('id,name,ceb').order('name');
      }
      const { data, error } = result;
      if (error) {
        schoolRows = [];
        schoolChoicesReady = true;
        renderSchoolChoices();
        if (schoolLoadStatus) {
          schoolLoadStatus.textContent = 'Impossible de charger les écoles : ' + error.message;
          schoolLoadStatus.style.color = '#dc2626';
        }
        return;
      }
      schoolRows = data || [];
      schoolChoicesReady = true;
      renderSchoolChoices();
      if (!schools.length && schoolLoadStatus) {
        schoolLoadStatus.textContent = isBagreCeb()
          ? 'Aucune école n’est enregistrée dans la CEB de Bagré.'
          : 'Aucune école enregistrée dans ' + (getSelectedCeb() || 'cette CEB') + '. Le Directeur peut saisir directement le nom de son école.';
        schoolLoadStatus.style.color = '#b45309';
      } else if (schoolLoadStatus) {
        schoolLoadStatus.textContent = '';
      }
    } catch (error) {
      schoolRows = [];
      schoolChoicesReady = true;
      renderSchoolChoices();
      if (schoolLoadStatus) {
        schoolLoadStatus.textContent = 'Impossible de charger les écoles : ' + (error.message || error);
        schoolLoadStatus.style.color = '#dc2626';
      }
    }
  }

  if (provinceSelect) {
    provinceSelect.addEventListener('change', async () => {
      const val = provinceSelect.value;
      if (!val) {
        activeProvince = null;
        if (cebSelect) { cebSelect.disabled = true; cebSelect.innerHTML = '<option value="" selected disabled>-- Choisir une CEB --</option>'; }
        return;
      }
      const next = getProvince(val);
      if (activeProvince && next.id === activeProvince.id) return;
      activeProvince = next;
      schools = [];
      cebAutreInput && (cebAutreInput.value = '');
      if (cebSelect) cebSelect.disabled = false;
      renderSchoolChoices();
      if (schoolCodeInput) schoolCodeInput.value = '';
      updateSchoolCodeFeedback();
      refreshRoleFields();
      if (typeof onProvinceChange === 'function') {
        try { await onProvinceChange(next.id); } catch (error) { console.warn('Changement de province :', error); }
      }
      if (!isDemoMode) {
        switchProvince(next.id);
        supabase = currentSupabaseRef.current;
        currentSupabaseRef.current = supabase;
      }
      cebChosenByUser = false;
      setActiveCeb((next && next.defaultCeb) || '', next.id, false);
      renderCebChoices();
      await loadSchoolsFromBase();
    });
  }

  if (cebSelect) {
    cebSelect.addEventListener('change', () => {
      cebChosenByUser = true;
      if (!cebSelect.value || cebSelect.value === '__autre__') return;
      if (activeProvince) {
        setActiveCeb(cebSelect.value, activeProvince.id);
        applyCebIdentity(cebSelect.value);
        const titleEl = document.querySelector('[data-ceb-title]');
        if (titleEl) titleEl.textContent = "Éduc' " + cebSelect.value;
      }
    });
  }

  refreshRoleFields();
}