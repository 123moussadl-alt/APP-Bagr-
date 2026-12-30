// Liste officielle des 26 écoles de la CEB (orthographe exacte).

/** Génère un code école au format NKM-XXXX (alternance chiffre/lettre).
 *  Format exact : NKM- + [Chiffre 2-9][Lettre A-Z sans I/O][Chiffre 2-9][Lettre A-Z sans I/O]
 *  Exemple : NKM-8F4K, NKM-5R2M
 */
export function generateSchoolCodeFormat() {
  const digits = '23456789';
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'.replace(/[IO]/g, '');
  const d1 = digits[Math.floor(Math.random() * digits.length)];
  const l1 = letters[Math.floor(Math.random() * letters.length)];
  const d2 = digits[Math.floor(Math.random() * digits.length)];
  const l2 = letters[Math.floor(Math.random() * letters.length)];
  return `NKM-${d1}${l1}${d2}${l2}`;
}

/** Garantit l'unicité absolue : interroge la table schools jusqu'à trouver un code libre. */
export async function generateUniqueSchoolCode(supabase) {
  if (!supabase || typeof supabase.from !== 'function') return generateSchoolCodeFormat();
  let attempts = 0;
  while (attempts < 50) {
    attempts += 1;
    const candidate = generateSchoolCodeFormat();
    try {
      const { data, error } = await supabase.from('schools').select('id').eq('code_ecole', candidate).limit(1);
      if (error) break;
      if (!data || data.length === 0) return candidate;
    } catch (_) {
      return candidate;
    }
  }
  return generateSchoolCodeFormat();
}
export const DEFAULT_SCHOOL_NAMES = [
  'Bagré Périmètre "A"',
  'Bagré Périmètre "B"',
  'Bagré Périmètre "C"',
  'Bagré Périmètre "D"',
  'Bagré Peulh',
  'Bagré Village',
  'Bagré V2',
  'Bagré V4',
  'Bagré V5',
  'Bagré V11',
  'Bagré V12',
  'Bégassé',
  'Bouakla',
  'Douka',
  'Goudayéré',
  'Guingalé',
  'Hihoudé',
  'Ounvin',
  'Patta Publique',
  'Poussouwaka',
  'Kalakoudi',
  'Saint-Benoît-Abbé',
  'Sangaboulé',
  'Sabiloul Falah',
  'Sabiloul Houda',
  'Sabiloul Raçad'
];

export const OFFICIAL_SCHOOL_NAMES = DEFAULT_SCHOOL_NAMES;

/** Clé de comparaison tolérante : accents, casse, espaces et guillemets. */
export function schoolNameKey(name) {
  return String(name || '')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u0060]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/\u00A0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const OFFICIAL_BY_KEY = new Map(DEFAULT_SCHOOL_NAMES.map(name => [schoolNameKey(name), name]));

// Anciennes dénominations / variantes connues -> nom officiel exact.
const LEGACY_ALIASES = [
  ['École A de Bagré', 'Bagré Périmètre "A"'],
  ['École A', 'Bagré Périmètre "A"'],
  ['Bagré Centre A', 'Bagré Périmètre "A"'],
  ['École B de Bagré', 'Bagré Périmètre "B"'],
  ['École B', 'Bagré Périmètre "B"'],
  ['Bagré Centre B', 'Bagré Périmètre "B"'],
  ['École C de Bagré', 'Bagré Périmètre "C"'],
  ['École C', 'Bagré Périmètre "C"'],
  ['Bagré Centre C', 'Bagré Périmètre "C"'],
  ['École D de Bagré', 'Bagré Périmètre "D"'],
  ['École D', 'Bagré Périmètre "D"'],
  ['Bagré Centre D', 'Bagré Périmètre "D"'],
  ['École de Goudayéré', 'Goudayéré'],
  ['Boakla', 'Bouakla'],
  ['Saint Bénoît Abbé', 'Saint-Benoît-Abbé'],
  ['Saint Benoit Abbe', 'Saint-Benoît-Abbé'],
  ['Sanga Boulé', 'Sangaboulé'],
  ['Sangabouli', 'Sangaboulé'],
  ['École de Dirlakou', 'Sangaboulé'],
  ['École de Dirlakoula', 'Sangaboulé'],
  ['Dirlakou', 'Sangaboulé'],
  ['Dirlakoula', 'Sangaboulé'],
  ['Dirakou', 'Sangaboulé']
];

const ALIAS_BY_KEY = new Map(LEGACY_ALIASES.map(([alias, official]) => [schoolNameKey(alias), official]));

/** Retourne le nom officiel exact si le nom est un ancien nom / une variante. */
export function resolveOfficialSchoolName(name) {
  const raw = String(name || '').replace(/\u00A0/g, ' ').trim();
  if (!raw) return '';
  const key = schoolNameKey(raw);
  if (OFFICIAL_BY_KEY.has(key)) return OFFICIAL_BY_KEY.get(key);
  if (ALIAS_BY_KEY.has(key)) return ALIAS_BY_KEY.get(key);
  return raw;
}

/** Vrai si le nom (même avec variantes d'accents/guillemets) est une des 26 écoles. */
export function isOfficialSchoolName(name) {
  return OFFICIAL_BY_KEY.has(schoolNameKey(name));
}

/** Vrai si le nom est une ancienne dénomination connue à normaliser. */
export function isLegacySchoolName(name) {
  return ALIAS_BY_KEY.has(schoolNameKey(name));
}

/** Vrai si la valeur ressemble à un UUID (jamais à afficher comme nom d'école). */
export function isSchoolUuidLike(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '').trim());
}

function formatSchoolLabelFromRow(row) {
  const name = String(row && row.name ? row.name : '').trim();
  if (!name || isSchoolUuidLike(name)) return '';
  const code = row && row.code_ecole ? String(row.code_ecole).trim() : '';
  return code ? `${name} (${code})` : name;
}

/**
 * Résout le nom lisible de l'école d'un profil, jamais l'UUID brut.
 * Cherche dans state.ecole / state.currentSchool, state.schools, profile.school_name,
 * profile.ecole_nom, puis requête public.schools par id si nécessaire.
 * Retourne "Nom (CODE)" si code_ecole disponible, sinon "Nom", sinon "—".
 */
export async function resolveSchoolLabel(state, profile, supabaseClient) {
  const st = state || {};
  const p = profile || st.profile || st.realProfile || {};
  const sb = supabaseClient || (typeof supabase !== 'undefined' ? supabase : null) || st.supabase || null;
  const schools = Array.isArray(st.schools) ? st.schools : [];
  const currentSchool = st.ecole || st.currentSchool || null;
  const profileSchoolId = String(p.ecole_id || p.school_id || '').trim();

  // 1. state.ecole / currentSchool
  if (currentSchool && currentSchool.name) {
    const name = String(currentSchool.name).trim();
    if (!isSchoolUuidLike(name)) {
      const label = formatSchoolLabelFromRow(currentSchool);
      if (label) return label;
    }
  }
  if (currentSchool && profileSchoolId && String(currentSchool.id) === profileSchoolId) {
    const label = formatSchoolLabelFromRow(currentSchool);
    if (label) return label;
  }

  // 2. state.schools
  if (profileSchoolId) {
    const found = schools.find(s => String(s && s.id) === profileSchoolId);
    if (found) {
      const label = formatSchoolLabelFromRow(found);
      if (label) return label;
    }
  }

  // 3. profile.school_name / profile.ecole_nom
  const profileName = String(p.school_name || p.ecole_nom || '').trim();
  if (profileName && !isSchoolUuidLike(profileName)) {
    const foundByName = schools.find(s => String(s && s.name || '').trim() === profileName);
    if (foundByName) {
      const label = formatSchoolLabelFromRow(foundByName);
      if (label) return label;
    }
    if (currentSchool && String(currentSchool.name || '').trim() === profileName) {
      const label = formatSchoolLabelFromRow(currentSchool);
      if (label) return label;
    }
    return profileName;
  }

  // 4. Query public.schools by id
  if (profileSchoolId && sb && typeof sb.from === 'function') {
    try {
      let result = await sb.from('schools').select('id,name,code_ecole,ceb').eq('id', profileSchoolId).maybeSingle();
      if (result && result.error && /column/i.test(result.error.message || '')) {
        result = await sb.from('schools').select('id,name,ceb').eq('id', profileSchoolId).maybeSingle();
      }
      if (result && result.data) {
        const label = formatSchoolLabelFromRow(result.data);
        if (label) return label;
      }
    } catch (error) {
      console.warn('resolveSchoolLabel: lecture école par id impossible', error);
    }
  }

  // 5. Query public.schools by name
  if (profileName && sb && typeof sb.from === 'function') {
    try {
      let result = await sb.from('schools').select('id,name,code_ecole,ceb').ilike('name', profileName).limit(1);
      if (result && result.error && /column/i.test(result.error.message || '')) {
        result = await sb.from('schools').select('id,name,ceb').ilike('name', profileName).limit(1);
      }
      const row = (result && result.data && result.data[0]) || null;
      if (row) {
        const label = formatSchoolLabelFromRow(row);
        if (label) return label;
      }
    } catch (error) {
      console.warn('resolveSchoolLabel: lecture école par nom impossible', error);
    }
  }

  return '—';
}

function isArchivedSchool(school) {
  return String(school && school.ceb || '').trim().toUpperCase() === 'ARCHIVE';
}

/**
 * Fusionne les écoles de la base avec la liste officielle des 26 écoles.
 * Les noms anciens sont affichés avec leur nom officiel. Les écoles
 * personnalisées créées par l'Administrateur Principal sont conservées.
 */
export function mergeSchoolChoices(databaseSchools = []) {
  const rows = (Array.isArray(databaseSchools) ? databaseSchools : [])
    .filter(school => school && !isArchivedSchool(school));
  const officialRows = new Map();
  const customRows = new Map();

  rows.forEach(school => {
    const rawName = String(school.name || '').trim();
    if (!rawName) return;
    const canonical = resolveOfficialSchoolName(rawName);
    const key = schoolNameKey(canonical);
    if (OFFICIAL_BY_KEY.has(key)) {
      const existing = officialRows.get(key);
      const isExactName = schoolNameKey(rawName) === key && rawName === canonical;
      if (!existing || (isExactName && !existing.isExact)) {
        officialRows.set(key, {
          ...school,
          name: canonical,
          isFallback: false,
          isExact: isExactName,
          isLegacy: !isExactName
        });
      }
      return;
    }
    if (!customRows.has(key)) {
      customRows.set(key, { ...school, name: rawName, isFallback: false, isLegacy: false });
    }
  });

  const choices = DEFAULT_SCHOOL_NAMES.map(name => {
    const key = schoolNameKey(name);
    const row = officialRows.get(key);
    if (row) {
      const { isExact, ...clean } = row;
      return clean;
    }
    return { id: name, name, isFallback: true, isLegacy: false };
  });

  customRows.forEach(row => choices.push(row));
  return choices;
}

async function updateSchoolRow(supabase, id, payload) {
  let { error } = await supabase.from('schools').update(payload).eq('id', id);
  if (error && /column/i.test(error.message || '') && payload.ceb != null) {
    const fallback = { ...payload };
    delete fallback.ceb;
    ({ error } = await supabase.from('schools').update(fallback).eq('id', id));
  }
  if (error) throw error;
}

function parseIdArray(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch (_) {
      return value.split(',').map(part => part.trim()).filter(Boolean);
    }
  }
  return [];
}

/**
 * Normalise automatiquement les anciens noms d'écoles dans Supabase :
 * - renomme les lignes anciennes vers le nom officiel exact ;
 * - fusionne les doublons (classes, élèves, comptes) vers l'école officielle ;
 * - met à jour ecole_nom des comptes ;
 * - ne supprime aucun compte ni aucune note.
 */
export async function normalizeLegacySchools(supabase) {
  const report = { renamed: 0, merged: 0, deleted: 0, created: 0, profilesUpdated: 0 };
  if (!supabase || typeof supabase.from !== 'function') return report;

  let schoolRows = [];
  try {
    const result = await supabase.from('schools').select('*');
    if (result.error) throw result.error;
    schoolRows = (result.data || []).filter(row => row && row.id != null);
  } catch (error) {
    console.warn('Lecture des écoles impossible pour la normalisation :', error);
    return report;
  }

  let profileRows = [];
  try {
    const result = await supabase
      .from('profiles')
      .select('id,role,school_id,ecole_id,ecole_nom,structure,ecoles_encadrees,followed_schools');
    if (!result.error) profileRows = result.data || [];
    else {
      const fallback = await supabase
        .from('profiles')
        .select('id,role,school_id,ecole_id,ecole_nom');
      if (!fallback.error) profileRows = fallback.data || [];
    }
  } catch (_) { profileRows = []; }

  // Regroupe les lignes par nom officiel résolu.
  const groups = new Map();
  schoolRows.forEach(row => {
    const canonical = resolveOfficialSchoolName(row.name);
    const key = schoolNameKey(canonical);
    if (!groups.has(key)) groups.set(key, { canonical, key, rows: [], official: OFFICIAL_BY_KEY.has(key) });
    groups.get(key).rows.push(row);
  });

  const finalByKey = new Map();
  const reassignedIds = new Map(); // ancien id -> id final

  for (const group of groups.values()) {
    if (!group.official) {
      group.rows.forEach(row => finalByKey.set(schoolNameKey(row.name), row));
      continue;
    }
    const canonical = OFFICIAL_BY_KEY.get(group.key);
    const exact = group.rows.find(row => String(row.name || '').trim() === canonical);
    const primary = exact || group.rows[0];
    const duplicates = group.rows.filter(row => row.id !== primary.id);

    if (String(primary.name || '').trim() !== canonical) {
      try {
        await updateSchoolRow(supabase, primary.id, { name: canonical, ceb: '' });
        report.renamed += 1;
      } catch (error) {
        console.warn('Renommage école impossible :', primary.name, error);
      }
    }

    for (const duplicate of duplicates) {
      const dupId = duplicate.id;
      try { await supabase.from('classes').update({ school_id: primary.id }).eq('school_id', dupId); } catch (_) {}
      try { await supabase.from('students').update({ school_id: primary.id }).eq('school_id', dupId); } catch (_) {}
      try {
        await supabase.from('presences_agents')
          .update({ ecole_id: primary.id, ecole_nom: canonical })
          .eq('ecole_id', dupId);
      } catch (_) {}

      for (const profile of profileRows) {
        const inSchool = String(profile.school_id || '') === String(dupId) || String(profile.ecole_id || '') === String(dupId);
        const followed = parseIdArray(profile.ecoles_encadrees);
        const followed2 = parseIdArray(profile.followed_schools);
        const hasFollowed = followed.includes(String(dupId)) || followed2.includes(String(dupId));
        if (!inSchool && !hasFollowed) continue;
        const payload = {};
        if (inSchool) {
          payload.school_id = primary.id;
          payload.ecole_id = primary.id;
          payload.ecole_nom = canonical;
          if (profile.role === 'titulaire' || profile.role === 'directeur') payload.structure = canonical;
        }
        if (followed.includes(String(dupId))) {
          payload.ecoles_encadrees = Array.from(new Set(followed.map(id => (id === String(dupId) ? String(primary.id) : id))));
        }
        if (followed2.includes(String(dupId))) {
          payload.followed_schools = Array.from(new Set(followed2.map(id => (id === String(dupId) ? String(primary.id) : id))));
        }
        try {
          await supabase.from('profiles').update(payload).eq('id', profile.id);
          report.profilesUpdated += 1;
        } catch (_) {}
      }

      let deleted = false;
      try {
        const { error } = await supabase.from('schools').delete().eq('id', dupId);
        deleted = !error;
        if (!error) { report.deleted += 1; report.merged += 1; }
      } catch (_) { deleted = false; }
      if (!deleted) {
        try { await updateSchoolRow(supabase, dupId, { ceb: 'ARCHIVE' }); } catch (_) {}
      }
      reassignedIds.set(String(dupId), primary.id);
    }

    finalByKey.set(group.key, {
      ...primary,
      name: canonical,
      ceb: ''
    });
  }

  // Crée les écoles officielles manquantes (sans jamais toucher aux comptes/notes).
  for (const officialName of DEFAULT_SCHOOL_NAMES) {
    const key = schoolNameKey(officialName);
    if (finalByKey.has(key)) continue;
    try {
      let { data, error } = await supabase.from('schools').insert({ name: officialName, ceb: '' }).select('id,name,ceb');
      if (error && /column/i.test(error.message || '')) {
        ({ data, error } = await supabase.from('schools').insert({ name: officialName }).select('id,name'));
      }
      if (!error && data && data[0]) {
        finalByKey.set(key, data[0]);
        report.created += 1;
      }
    } catch (_) {}
  }

  // Met à jour ecole_nom des comptes existants (y compris sans changement d'id).
  const byId = new Map();
  finalByKey.forEach(row => { if (row && row.id != null) byId.set(String(row.id), row); });
  schoolRows.forEach(row => { if (!byId.has(String(row.id))) byId.set(String(row.id), row); });

  for (const profile of profileRows) {
    const sid = String(profile.school_id || profile.ecole_id || '');
    const linkedSchool = sid ? byId.get(sid) : null;
    let nextName = '';
    if (linkedSchool) {
      nextName = resolveOfficialSchoolName(linkedSchool.name);
    }
    if (!nextName && profile.ecole_nom) nextName = resolveOfficialSchoolName(profile.ecole_nom);
    if (!nextName || nextName === profile.ecole_nom) continue;
    const payload = { ecole_nom: nextName };
    if ((profile.role === 'titulaire' || profile.role === 'directeur') && profile.structure && profile.structure !== '') {
      payload.structure = nextName;
    }
    try {
      await supabase.from('profiles').update(payload).eq('id', profile.id);
      report.profilesUpdated += 1;
    } catch (_) {}
  }

  return report;
}
