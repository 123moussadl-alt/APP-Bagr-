-- ============================================================================
-- Educ'CEB Bagré — SYNCHRONISATION FINALE DU SCHÉMA SUPABASE
-- ============================================================================
-- Script idempotent : toutes les instructions peuvent être relancées sans
-- erreur. À exécuter avec le rôle postgres / service_role (SQL Editor Supabase
-- ou psql), jamais avec la clé anon.
--
-- Périmètre : tables, colonnes, indexes de rapidité, fonctions RPC, RLS et
-- grants attendus par src/ et par les migrations 001..005.
-- Les tables de base issues de la migration 001 (schools, classes, profiles,
-- students, exam_blancs, exam_blanc_students) doivent déjà exister.
-- Les renommages d'écoles et backfills de données de supabase_setup.sql sont
-- volontairement exclus : ils modifient des données métier et ne sont pas
-- nécessaires au fonctionnement de l'application.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABLES DE BASE (créées uniquement si absentes)
-- ----------------------------------------------------------------------------

create table if not exists public.app_settings (
  setting_key text primary key,
  setting_value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.annees_scolaires (
  id uuid primary key default gen_random_uuid(),
  libelle text,
  est_active boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.examens_blancs (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid references public.classes(id) on delete cascade,
  ecole_id uuid references public.schools(id) on delete cascade,
  created_at timestamptz default now()
);

create table if not exists public.matieres (
  id uuid primary key default gen_random_uuid(),
  class_id uuid references public.classes(id) on delete cascade,
  nom text,
  bareme numeric,
  coefficient numeric default 1,
  created_at timestamptz default now()
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid references public.classes(id) on delete cascade,
  eleve_id uuid references public.students(id) on delete cascade,
  matiere_id uuid,
  trimestre integer,
  note numeric,
  bareme numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.presences (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid references public.classes(id) on delete cascade,
  ecole_id uuid references public.schools(id) on delete cascade,
  eleve_id uuid references public.students(id) on delete cascade,
  date_jour date,
  demi_journee text,
  statut text,
  mois text,
  created_at timestamptz default now()
);

create table if not exists public.pai (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid references public.classes(id) on delete cascade,
  trimestre integer,
  created_at timestamptz default now()
);

create table if not exists public.registre_configs (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid references public.classes(id) on delete cascade,
  mois text,
  created_at timestamptz default now()
);

create table if not exists public.notes_examens_blancs (
  id uuid primary key default gen_random_uuid(),
  exam_blanc_id uuid references public.exam_blancs(id) on delete cascade,
  eleve_id uuid references public.students(id) on delete cascade,
  matiere_id uuid references public.matieres(id) on delete cascade,
  note numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.notes_sport_examens_blancs (
  id uuid primary key default gen_random_uuid(),
  exam_blanc_id uuid references public.exam_blancs(id) on delete cascade,
  eleve_id uuid references public.students(id) on delete cascade,
  vitesse numeric,
  saut numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);


-- ----------------------------------------------------------------------------
-- 2. COLONNES MANQUANTES
-- ----------------------------------------------------------------------------

-- Année scolaire active : l'application lit/écrit `year` et `is_active`
-- (src/views/admin-principal.js:349) alors que la base a `libelle`/`est_active`.
alter table public.annees_scolaires
  add column if not exists year text,
  add column if not exists is_active boolean default false;

-- Paramètres globaux (source de vérité de get_active_school_year()).
alter table public.app_settings
  add column if not exists setting_key text,
  add column if not exists setting_value text,
  add column if not exists updated_at timestamptz default now();

-- Cachet numérique (migration 003).
alter table public.profiles
  add column if not exists stamp_enabled boolean default true,
  add column if not exists stamp_center_label text,
  add column if not exists stamp_top_text text;

-- Champs d'identité utilisés par l'annuaire et les fiches.
alter table public.profiles
  add column if not exists matricule text,
  add column if not exists nom text,
  add column if not exists prenom text,
  add column if not exists nom_complet text,
  add column if not exists sexe text,
  add column if not exists date_naissance date,
  add column if not exists niveau_etude text,
  add column if not exists date_prise_service_ceb date,
  add column if not exists fonction text,
  add column if not exists emploi text,
  add column if not exists signature_url text,
  add column if not exists whatsapp text,
  add column if not exists whatsapp_phone text,
  add column if not exists telephone text,
  add column if not exists structure text default 'CEB de Bagré',
  add column if not exists classe_nom text,
  add column if not exists gender text,
  add column if not exists poste text,
  add column if not exists est_actif boolean default true,
  add column if not exists lieu_travail text,
  add column if not exists division_classe text,
  add column if not exists derniere_activite timestamptz;

-- Code École & CEB (migration 016).
alter table public.schools
  add column if not exists code_ecole text,
  add column if not exists ceb_nom text default 'CEB de Bagré';

update public.schools
set ceb_nom = 'CEB de Bagré'
where ceb_nom is null or btrim(ceb_nom) = '';

alter table public.classes
  add column if not exists titulaire_nom text,
  add column if not exists co_titulaires uuid[] not null default '{}',
  add column if not exists niveau text,
  add column if not exists division text,
  add column if not exists ecole_id uuid references public.schools(id) on delete set null,
  add column if not exists ecole_nom text;

-- `age` (migration 005) et données de naissance des élèves.
alter table public.students
  add column if not exists age integer,
  add column if not exists date_naissance date,
  add column if not exists lieu_naissance text,
  add column if not exists option_cep text,
  add column if not exists nom text,
  add column if not exists prenom text;

-- Colonnes de compatibilité détectées par le code (anciens alias).
alter table public.notes
  add column if not exists class_id uuid,
  add column if not exists student_id uuid,
  add column if not exists subject_id text,
  add column if not exists valeur numeric,
  add column if not exists updated_at timestamptz default now();

-- Niveau / session des examens blancs (supabase_setup.sql:678-679).
-- Les deux tables sont maintenues : `exam_blancs` est utilisée par l'app,
-- `examens_blancs` reste pour l'administration/backup.
alter table public.exam_blancs
  add column if not exists niveau text,
  add column if not exists session_label text;

alter table public.examens_blancs
  add column if not exists niveau text;

-- Notes d'examens blancs : clé étrangère attendue par toutes les vues.
alter table public.notes_examens_blancs
  add column if not exists exam_blanc_id uuid references public.exam_blancs(id) on delete cascade,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

-- Visas directeur / encadreur du registre (supabase_setup.sql:664-669).
alter table public.registre_configs
  add column if not exists visa_directeur text,
  add column if not exists visa_encadreur text,
  add column if not exists visa_directeur_date text,
  add column if not exists visa_directeur_nom text,
  add column if not exists visa_directeur_signature text,
  add column if not exists visa_encadreur_date text,
  add column if not exists visa_encadreur_nom text,
  add column if not exists visa_encadreur_signature text,
  add column if not exists visas_journaliers jsonb default '{}'::jsonb,
  add column if not exists jours_valides jsonb,
  add column if not exists jours_pointes jsonb,
  add column if not exists nb_demi_journees integer,
  add column if not exists mois_cloture boolean default false,
  add column if not exists demi_journees_ouvrables integer,
  add column if not exists nb_demi_journee integer;

-- Effectifs saisis manuellement de la fiche synthèse (migration 004).
alter table public.pai
  add column if not exists effectif_debut_garcons integer,
  add column if not exists effectif_debut_filles integer,
  add column if not exists compose_garcons integer,
  add column if not exists compose_filles integer,
  add column if not exists decision text;

-- Fiches A/B des agents (migration 002).
alter table public.presences_agents
  add column if not exists heure numeric default 0,
  add column if not exists jour numeric default 0,
  add column if not exists present boolean default true,
  add column if not exists absent boolean default false,
  add column if not exists heure_appel text,
  add column if not exists mesures_prises text,
  add column if not exists references_pieces text;


-- ----------------------------------------------------------------------------
-- 3. INDEXES DE RAPIDITÉ
-- ----------------------------------------------------------------------------

create index if not exists idx_students_class on public.students (class_id);
create index if not exists idx_students_school on public.students (school_id);
create index if not exists idx_students_class_name on public.students (class_id, full_name);
create index if not exists idx_students_school_name on public.students (school_id, full_name);
create index if not exists idx_classes_school on public.classes (school_id);
create index if not exists idx_classes_school_name on public.classes (school_id, name);
create index if not exists idx_profiles_school on public.profiles (school_id);
create index if not exists idx_profiles_role on public.profiles (role);
create index if not exists idx_profiles_role_school_name on public.profiles (role, school_id, full_name);
create index if not exists idx_schools_name on public.schools (name);
create unique index if not exists schools_code_ecole_uniq
  on public.schools (upper(code_ecole))
  where code_ecole is not null;
create index if not exists idx_notes_classe_trimestre on public.notes (classe_id, trimestre);
create index if not exists idx_notes_eleve on public.notes (eleve_id);
create index if not exists idx_notes_eleve_matiere_trimestre on public.notes (eleve_id, matiere_id, trimestre);
create index if not exists idx_notes_examens_exam on public.notes_examens_blancs (exam_blanc_id);
create index if not exists idx_matieres_class on public.matieres (class_id);
create index if not exists idx_matieres_class_created on public.matieres (class_id, created_at);
create index if not exists idx_registre_configs_classe_mois on public.registre_configs (classe_id, mois);
create index if not exists idx_pai_classe_trimestre on public.pai (classe_id, trimestre);
create index if not exists idx_presences_classe_date on public.presences (classe_id, date_jour);
create index if not exists idx_exam_blancs_class on public.exam_blancs (class_id);
create index if not exists idx_exam_blancs_class_created on public.exam_blancs (class_id, created_at);
create index if not exists idx_exam_blancs_school_year on public.exam_blancs (school_id, year);
create index if not exists idx_grades_student on public.grades (student_id);
create index if not exists idx_grades_exam on public.grades (exam_blanc_id);
create index if not exists idx_sport_exam_eleve on public.notes_sport_examens_blancs (exam_blanc_id, eleve_id);
create unique index if not exists notes_examens_blancs_exam_eleve_matiere_uidx
  on public.notes_examens_blancs (exam_blanc_id, eleve_id, matiere_id);
create unique index if not exists notes_sport_examens_blancs_exam_eleve_uidx
  on public.notes_sport_examens_blancs (exam_blanc_id, eleve_id);
create unique index if not exists presences_agents_agent_day_uidx
  on public.presences_agents (agent_id, date_jour);
create index if not exists presences_agents_school_day_idx
  on public.presences_agents (ecole_id, date_jour);
create index if not exists presences_agents_agent_month_idx
  on public.presences_agents (agent_id, mois);
create unique index if not exists bilans_agents_school_month_year_uidx
  on public.bilans_agents_mensuels (ecole_id, annee_scolaire, mois);
create index if not exists bilans_agents_month_year_idx
  on public.bilans_agents_mensuels (annee_scolaire, mois);
create index if not exists bilans_agents_month_school_year_idx
  on public.bilans_agents_mensuels (mois, annee_scolaire);
create unique index if not exists annees_scolaires_year_uidx on public.annees_scolaires (year);


-- ----------------------------------------------------------------------------
-- 4. FONCTIONS RPC
-- ----------------------------------------------------------------------------

-- Politiques RLS qui utilisent les fonctions d'aide ci-dessous : on les
-- retire avant le DROP, elles sont recréées intégralement en section 5.
drop policy if exists schools_manage_chef_ceb on public.schools;
drop policy if exists profiles_read_chef_ceb_directory on public.profiles;
drop policy if exists profiles_read_admin on public.profiles;
drop policy if exists profiles_read_ceb_signer on public.profiles;
drop policy if exists profiles_read_agent_attendance on public.profiles;
drop policy if exists profiles_update_chef_ceb_director_contact on public.profiles;
drop policy if exists presences_agents_read_scope on public.presences_agents;
drop policy if exists bilans_agents_read_scope on public.bilans_agents_mensuels;

drop function if exists public.current_agent_app_role() cascade;
create or replace function public.current_agent_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role::text from public.profiles p where p.id = auth.uid() limit 1
$$;

drop function if exists public.current_agent_app_school_id() cascade;
create or replace function public.current_agent_app_school_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p.school_id, p.ecole_id)
  from public.profiles p
  where p.id = auth.uid()
  limit 1
$$;

drop function if exists public.is_principal_admin() cascade;
create or replace function public.is_principal_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'super_admin'
$$;

drop function if exists public.get_active_school_year();
create or replace function public.get_active_school_year()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select setting_value
  from public.app_settings
  where setting_key = 'active_school_year'
  limit 1
$$;

drop function if exists public.admin_set_school_year(text);
create or replace function public.admin_set_school_year(p_year text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  start_year integer;
  end_year integer;
begin
  if not public.is_principal_admin() then
    raise exception 'Administrateur Principal requis' using errcode = '42501';
  end if;
  if p_year is null or p_year !~ '^[0-9]{4}-[0-9]{4}$' then
    raise exception 'Format attendu : AAAA-AAAA' using errcode = '22023';
  end if;

  start_year := split_part(p_year, '-', 1)::integer;
  end_year := split_part(p_year, '-', 2)::integer;
  if end_year <> start_year + 1 then
    raise exception 'L''année scolaire doit être consécutive' using errcode = '22023';
  end if;

  insert into public.app_settings (setting_key, setting_value, updated_at)
  values ('active_school_year', p_year, now())
  on conflict (setting_key)
  do update set setting_value = excluded.setting_value, updated_at = now();

  return p_year;
end
$$;

drop function if exists public.admin_update_profile(uuid, text, text, uuid, uuid[]);
create or replace function public.admin_update_profile(
  p_profile_id uuid,
  p_role text,
  p_emploi text,
  p_school_id uuid,
  p_followed_schools uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_role text;
  school_name text;
  role_function text;
  selected_school_id uuid;
  selected_school_count integer;
  clean_emploi text;
begin
  if not public.is_principal_admin() then
    raise exception 'Administrateur Principal requis' using errcode = '42501';
  end if;
  if p_profile_id = auth.uid() then
    raise exception 'Modification de son propre compte interdite' using errcode = '42501';
  end if;

  select role::text into current_role
  from public.profiles
  where id = p_profile_id
  for update;
  if not found then
    raise exception 'Profil introuvable' using errcode = 'P0002';
  end if;
  if current_role = 'super_admin' then
    raise exception 'Compte administrateur protégé' using errcode = '42501';
  end if;
  if p_role is null or p_role not in (
    'titulaire', 'directeur', 'encadreur', 'chef_ceb',
    'chef-personnel', 'chef_personnel', 'statisticien', 'responsable_examens',
    'agent_bureau_ceb'
  ) then
    raise exception 'Fonction invalide' using errcode = '22023';
  end if;

  if p_role in ('titulaire', 'directeur') then
    if p_school_id is null then
      raise exception 'Une école est requise pour cette fonction' using errcode = '22023';
    end if;
    select name into school_name from public.schools where id = p_school_id;
    if not found then
      raise exception 'École introuvable' using errcode = 'P0002';
    end if;
    selected_school_id := p_school_id;
  elsif p_role = 'encadreur' then
    if coalesce(cardinality(p_followed_schools), 0) = 0 then
      raise exception 'Au moins une école est requise pour un encadreur' using errcode = '22023';
    end if;
    select count(*) into selected_school_count
    from public.schools
    where id = any(p_followed_schools);
    if selected_school_count <> cardinality(p_followed_schools) then
      raise exception 'Une ou plusieurs écoles sont introuvables' using errcode = 'P0002';
    end if;
    school_name := 'CEB de Bagré';
    selected_school_id := null;
  else
    school_name := 'CEB de Bagré';
    selected_school_id := null;
  end if;

  clean_emploi := upper(trim(coalesce(p_emploi, '')));
  if p_role in ('encadreur', 'chef_ceb') then
    if clean_emploi not in ('IEPNF', 'AASU', 'AISU') then
      raise exception 'Cette fonction requiert IEPNF, AASU ou AISU' using errcode = '22023';
    end if;
  elsif p_role in ('chef_personnel', 'chef-personnel', 'statisticien', 'responsable_examens', 'agent_bureau_ceb') then
    if clean_emploi not in ('PE', 'PCE', 'AASU', 'AISU') then
      raise exception 'Cette fonction requiert PE, PCE, AASU ou AISU' using errcode = '22023';
    end if;
  elsif clean_emploi not in ('PE', 'PCE') then
    raise exception 'Cette fonction requiert PE ou PCE' using errcode = '22023';
  end if;

  role_function := case p_role
    when 'titulaire' then 'Agent'
    when 'directeur' then 'Directeur'
    when 'encadreur' then 'Encadreur'
    when 'chef_personnel' then 'Chef du Personnel'
    when 'chef-personnel' then 'Chef du Personnel'
    when 'statisticien' then 'Statisticien'
    when 'responsable_examens' then 'Responsable des Examens'
    when 'chef_ceb' then 'Chef de la CEB'
    when 'agent_bureau_ceb' then 'Agent de bureau CEB'
  end;

  update public.profiles
  set role = p_role,
      emploi = clean_emploi,
      fonction = role_function,
      school_id = selected_school_id,
      ecole_id = selected_school_id,
      ecole_nom = school_name,
      structure = school_name,
      ecoles_encadrees = to_jsonb(coalesce(p_followed_schools, '{}'::uuid[])),
      followed_schools = coalesce(p_followed_schools, '{}'::uuid[])
  where id = p_profile_id;
end
$$;

drop function if exists public.self_reset_password(text, text, text, text);
create or replace function public.self_reset_password(
  p_identifiant text,
  p_matricule text,
  p_telephone text,
  p_new_password text
) returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid;
begin
  select id into v_user_id
  from public.profiles
  where lower(identifiant) = lower(trim(p_identifiant))
     or lower(full_name) = lower(trim(p_identifiant))
  limit 1;

  if v_user_id is null then
    return false;
  end if;

  if not exists (
    select 1 from public.profiles
    where id = v_user_id
      and lower(coalesce(matricule, '')) = lower(trim(p_matricule))
      and regexp_replace(coalesce(whatsapp, whatsapp_phone, telephone, ''), '[^0-9]', '', 'g')
          = regexp_replace(coalesce(p_telephone, ''), '[^0-9]', '', 'g')
  ) then
    return false;
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
      updated_at = now()
  where id = v_user_id;

  return true;
end
$$;

drop function if exists public.admin_reset_password(uuid, text);
create or replace function public.admin_reset_password(
  target_user_id uuid,
  new_password text
) returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.is_principal_admin() then
    raise exception 'Accès réservé à l''Administrateur Principal.';
  end if;
  if new_password is null or length(new_password) < 6 then
    raise exception 'Mot de passe trop court.';
  end if;
  update auth.users
  set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')),
      updated_at = now()
  where id = target_user_id;
  return true;
end
$$;

-- Appelée par src/views/admin-principal.js:300, absente de supabase_setup.sql
-- et des migrations 001..005 : définie ici pour la première fois.
drop function if exists public.admin_delete_user(uuid);
create or replace function public.admin_delete_user(target_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_principal_admin() then
    raise exception 'Administrateur Principal requis' using errcode = '42501';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'Suppression de son propre compte interdite' using errcode = '42501';
  end if;
  delete from auth.users where id = target_user_id;
  return found;
end
$$;

revoke all on function public.current_agent_app_role() from public, anon;
revoke all on function public.current_agent_app_school_id() from public, anon;
revoke all on function public.is_principal_admin() from public, anon;
revoke all on function public.get_active_school_year() from public, anon;
revoke all on function public.admin_set_school_year(text) from public, anon;
revoke all on function public.admin_update_profile(uuid, text, text, uuid, uuid[]) from public, anon;
revoke all on function public.self_reset_password(text, text, text, text) from public;
revoke all on function public.admin_reset_password(uuid, text) from public;
revoke all on function public.admin_delete_user(uuid) from public, anon;

grant execute on function public.current_agent_app_role() to authenticated;
grant execute on function public.current_agent_app_school_id() to authenticated;
grant execute on function public.is_principal_admin() to authenticated;
grant execute on function public.get_active_school_year() to authenticated;
grant execute on function public.admin_set_school_year(text) to authenticated;
grant execute on function public.admin_update_profile(uuid, text, text, uuid, uuid[]) to authenticated;
grant execute on function public.self_reset_password(text, text, text, text) to anon, authenticated;
grant execute on function public.admin_reset_password(uuid, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- Les ADD COLUMN IF NOT EXISTS ne corrigent pas les DEFAULT d'une colonne
-- déjà présente : on les (re)pose explicitement ici.
alter table public.annees_scolaires alter column libelle set default '';
alter table public.annees_scolaires alter column is_active set default false;
alter table public.presences_agents alter column heure set default 0;
alter table public.presences_agents alter column jour set default 0;
alter table public.presences_agents alter column present set default true;
alter table public.presences_agents alter column absent set default false;

-- Valeur initiale de l'année active (sans écraser une valeur existante).
insert into public.app_settings (setting_key, setting_value)
values ('active_school_year', '2026-2027')
on conflict (setting_key) do nothing;


-- ----------------------------------------------------------------------------
-- 4bis. CODE ÉCOLE & CRÉATION AUTONOME D'ÉCOLE (migration 016)
-- ----------------------------------------------------------------------------
-- Attribution de codes aléatoires aux écoles existantes (migration 018).
do $$
declare
  rec record;
  base text;
  candidate text;
  attempts integer;
begin
  update public.schools
  set code_ecole = upper(btrim(code_ecole))
  where code_ecole is not null
    and code_ecole <> upper(btrim(code_ecole));

  update public.schools s
  set code_ecole = null
  from (
    select id,
           row_number() over (partition by upper(btrim(code_ecole)) order by created_at nulls last, id) as rn
    from public.schools
    where code_ecole is not null and btrim(code_ecole) <> ''
  ) dup
  where s.id = dup.id and dup.rn > 1;

  -- Remplacer les codes séquentiels (XXX-NN) par des codes aléatoires.
  for rec in
    select id, name
    from public.schools
    where upper(btrim(coalesce(code_ecole, ''))) ~ '^[A-Z]{3}-[0-9]{1,2}$'
    order by created_at nulls last, name, id
  loop
    base := public.school_code_prefix(rec.name);
    attempts := 0;
    loop
      attempts := attempts + 1;
      candidate := base || '-' || public.random_school_code_suffix(4);
      exit when not exists (
        select 1 from public.schools s
        where upper(btrim(coalesce(s.code_ecole, ''))) = candidate
      ) or attempts > 1000;
    end loop;
    update public.schools set code_ecole = candidate where id = rec.id;
  end loop;

  -- Attribuer un code aux écoles sans code.
  for rec in
    select id, name
    from public.schools
    where code_ecole is null or btrim(code_ecole) = ''
    order by created_at nulls last, name, id
  loop
    base := public.school_code_prefix(rec.name);
    attempts := 0;
    loop
      attempts := attempts + 1;
      candidate := base || '-' || public.random_school_code_suffix(4);
      exit when not exists (
        select 1 from public.schools s
        where upper(btrim(coalesce(s.code_ecole, ''))) = candidate
      ) or attempts > 1000;
    end loop;
    update public.schools set code_ecole = candidate where id = rec.id;
  end loop;
end $$;

drop function if exists public.random_school_code_suffix(integer);
create or replace function public.random_school_code_suffix(p_length integer default 4)
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := '';
  i integer;
begin
  for i in 1..greatest(1, coalesce(p_length, 4)) loop
    result := result || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
  end loop;
  return result;
end;
$$;

drop function if exists public.school_code_prefix(text);
create or replace function public.school_code_prefix(p_name text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  cleaned text;
  words text[];
  word text;
  initials text := '';
  meaningful text := '';
  candidate text;
  stop_words text[] := array[
    'de', 'du', 'des', 'd', 'la', 'le', 'les', 'l',
    'ecole', 'ecoles', 'primaire', 'publique', 'public',
    'village', 'centre', 'perimetre', 'et', 'en', 'au', 'aux',
    'sur', 'sous', 'chez', 'a', 'b', 'c'
  ];
begin
  cleaned := translate(
    lower(coalesce(p_name, '')),
    'àáâãäåçèéêëìíîïñòóôõöùúûüýÿœæ',
    'aaaaaaceeeeiiiinooooouuuuyyoa'
  );
  cleaned := regexp_replace(cleaned, '[^a-z0-9]+', ' ', 'g');
  cleaned := btrim(cleaned);
  if cleaned = '' then
    return 'ECO';
  end if;

  words := regexp_split_to_array(cleaned, '\s+');
  foreach word in array words loop
    if word = '' or word = any(stop_words) then
      continue;
    end if;
    meaningful := meaningful || word;
    initials := initials || left(word, 1);
  end loop;

  candidate := initials;
  if length(candidate) < 3 then
    candidate := candidate || substr(meaningful, length(initials) + 1);
  end if;

  candidate := upper(left(regexp_replace(candidate, '[^a-z]', '', 'g'), 3));
  if length(candidate) < 3 then
    candidate := rpad(candidate, 3, 'X');
  end if;
  return candidate;
end;
$$;

-- Le trigger dépend de la fonction : on le retire avant le DROP, il est
-- recréé juste après la fonction.
drop trigger if exists trg_schools_code_ecole on public.schools;
drop function if exists public.set_school_code_ecole() cascade;
create or replace function public.set_school_code_ecole()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base text;
  candidate text;
  attempts integer := 0;
begin
  if new.ceb_nom is null or btrim(new.ceb_nom) = '' then
    new.ceb_nom := 'CEB de Bagré';
  end if;

  if new.code_ecole is null or btrim(new.code_ecole) = '' then
    base := public.school_code_prefix(new.name);
    loop
      attempts := attempts + 1;
      candidate := base || '-' || public.random_school_code_suffix(4);
      exit when not exists (
        select 1 from public.schools s
        where upper(btrim(coalesce(s.code_ecole, ''))) = candidate
      ) or attempts > 1000;
    end loop;
    new.code_ecole := candidate;
  else
    new.code_ecole := upper(btrim(new.code_ecole));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_schools_code_ecole on public.schools;
create trigger trg_schools_code_ecole
  before insert or update of code_ecole, ceb_nom on public.schools
  for each row execute function public.set_school_code_ecole();

drop function if exists public.create_autonomous_school(text, text);
create or replace function public.create_autonomous_school(
  p_name text,
  p_ceb_nom text default 'CEB de Bagré'
)
returns table (id uuid, name text, code_ecole text, ceb_nom text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_ceb text := coalesce(nullif(btrim(coalesce(p_ceb_nom, '')), ''), 'CEB de Bagré');
  v_row public.schools;
begin
  if v_name = '' then
    raise exception 'school_name_required' using errcode = '22023';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'school_name_too_long' using errcode = '22023';
  end if;

  select s.* into v_row
  from public.schools s
  where lower(btrim(s.name)) = lower(v_name)
    and upper(coalesce(s.ceb, '')) <> 'ARCHIVE'
  order by s.created_at nulls last
  limit 1;

  if not found then
    insert into public.schools (name, ceb, ceb_nom)
    values (v_name, 'BAGRÉ', v_ceb)
    returning * into v_row;
  elsif v_row.ceb_nom is null or btrim(v_row.ceb_nom) = '' then
    update public.schools s
    set ceb_nom = v_ceb
    where s.id = v_row.id
    returning * into v_row;
  end if;

  return query select v_row.id, v_row.name, v_row.code_ecole, v_row.ceb_nom;
end;
$$;

revoke all on function public.create_autonomous_school(text, text) from public, anon;
grant execute on function public.create_autonomous_school(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. ACTIVATION RLS ET POLITIQUES
-- ----------------------------------------------------------------------------

alter table public.schools enable row level security;
alter table public.classes enable row level security;
alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.grades enable row level security;
alter table public.exam_blancs enable row level security;
alter table public.exam_blanc_students enable row level security;
alter table public.evaluator_codes enable row level security;
alter table public.convocations enable row level security;
alter table public.sync_queue enable row level security;
alter table public.class_teachers enable row level security;
alter table public.presences_agents enable row level security;
alter table public.bilans_agents_mensuels enable row level security;
alter table public.app_settings enable row level security;
alter table public.annees_scolaires enable row level security;
alter table public.matieres enable row level security;
alter table public.pai enable row level security;
alter table public.registre_configs enable row level security;
alter table public.notes enable row level security;
alter table public.presences enable row level security;
alter table public.notes_examens_blancs enable row level security;
alter table public.notes_sport_examens_blancs enable row level security;

-- Lecture publique nécessaire à l'inscription / au login.
drop policy if exists schools_read_registration on public.schools;
create policy schools_read_registration on public.schools
  for select to anon, authenticated using (true);

drop policy if exists schools_manage_chef_ceb on public.schools;
create policy schools_manage_chef_ceb on public.schools
  for all to authenticated
  using (public.current_agent_app_role() = 'chef_ceb')
  with check (public.current_agent_app_role() = 'chef_ceb');

-- ensureSchoolId() crée une école pendant l'inscription, avant tout rôle CEB.
drop policy if exists schools_insert_registration on public.schools;
create policy schools_insert_registration on public.schools
  for insert to authenticated with check (true);

-- Annuaires : lecture selon le rôle métier.
drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists profiles_read_chef_ceb_directory on public.profiles;
create policy profiles_read_chef_ceb_directory on public.profiles
  for select to authenticated
  using (public.current_agent_app_role() = 'chef_ceb');

drop policy if exists profiles_read_admin on public.profiles;
create policy profiles_read_admin on public.profiles
  for select to authenticated using (public.is_principal_admin());

drop policy if exists profiles_read_ceb_signer on public.profiles;
create policy profiles_read_ceb_signer on public.profiles
  for select to authenticated
  using (role = 'chef_ceb' and public.current_agent_app_role() = 'directeur');

drop policy if exists profiles_read_agent_attendance on public.profiles;
create policy profiles_read_agent_attendance on public.profiles
  for select to authenticated
  using (
    public.current_agent_app_role() in ('chef_personnel', 'chef-personnel')
    or (
      public.current_agent_app_role() = 'directeur'
      and school_id = public.current_agent_app_school_id()
    )
  );

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (
    auth.uid() = id
    and role::text in (
      'titulaire', 'directeur', 'encadreur', 'chef_ceb',
      'chef_personnel', 'chef-personnel', 'statisticien', 'responsable_examens'
    )
  );

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists profiles_update_chef_ceb_director_contact on public.profiles;
create policy profiles_update_chef_ceb_director_contact on public.profiles
  for update to authenticated
  using (public.current_agent_app_role() = 'chef_ceb' and role::text = 'directeur')
  with check (public.current_agent_app_role() = 'chef_ceb' and role::text = 'directeur');

drop policy if exists classes_read_all on public.classes;
create policy classes_read_all on public.classes
  for select to anon, authenticated using (true);

-- Création/renommage de classes par les utilisateurs authentifiés.
drop policy if exists classes_write_staff on public.classes;
create policy classes_write_staff on public.classes
  for all to authenticated using (true) with check (true);

drop policy if exists students_read_all on public.students;
create policy students_read_all on public.students
  for select to authenticated using (true);

drop policy if exists students_write_staff on public.students;
create policy students_write_staff on public.students
  for all to authenticated using (true) with check (true);

drop policy if exists grades_read_all on public.grades;
create policy grades_read_all on public.grades
  for select to authenticated using (true);

drop policy if exists grades_write_staff on public.grades;
create policy grades_write_staff on public.grades
  for all to authenticated using (true) with check (true);

drop policy if exists exam_blancs_read_all on public.exam_blancs;
create policy exam_blancs_read_all on public.exam_blancs
  for select to authenticated using (true);

drop policy if exists exam_blancs_write_staff on public.exam_blancs;
create policy exam_blancs_write_staff on public.exam_blancs
  for all to authenticated using (true) with check (true);

-- Tables opérationnelles : accès complet aux utilisateurs authentifiés.
-- Le périmètre métier fin (par école) reste assuré par les vues et le code.
drop policy if exists app_access on public.exam_blanc_students;
create policy app_access on public.exam_blanc_students
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.evaluator_codes;
create policy app_access on public.evaluator_codes
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.convocations;
create policy app_access on public.convocations
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.sync_queue;
create policy app_access on public.sync_queue
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.class_teachers;
create policy app_access on public.class_teachers
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.matieres;
create policy app_access on public.matieres
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.pai;
create policy app_access on public.pai
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.registre_configs;
create policy app_access on public.registre_configs
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.notes;
create policy app_access on public.notes
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.presences;
create policy app_access on public.presences
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.notes_examens_blancs;
create policy app_access on public.notes_examens_blancs
  for all to authenticated using (true) with check (true);

drop policy if exists app_access on public.notes_sport_examens_blancs;
create policy app_access on public.notes_sport_examens_blancs
  for all to authenticated using (true) with check (true);

drop policy if exists app_settings_read_authenticated on public.app_settings;
create policy app_settings_read_authenticated on public.app_settings
  for select to authenticated using (true);

drop policy if exists app_access on public.annees_scolaires;
create policy app_access on public.annees_scolaires
  for all to authenticated using (true) with check (true);

drop policy if exists presences_agents_read_scope on public.presences_agents;
create policy presences_agents_read_scope on public.presences_agents
  for select to authenticated
  using (
    public.current_agent_app_role() in ('chef_personnel', 'chef-personnel', 'chef_ceb')
    or (
      public.current_agent_app_role() = 'directeur'
      and ecole_id = public.current_agent_app_school_id()
    )
  );

drop policy if exists presences_agents_write_school on public.presences_agents;
create policy presences_agents_write_school on public.presences_agents
  for all to authenticated using (true) with check (true);

drop policy if exists bilans_agents_read_scope on public.bilans_agents_mensuels;
create policy bilans_agents_read_scope on public.bilans_agents_mensuels
  for select to authenticated
  using (
    public.current_agent_app_role() in ('chef_personnel', 'chef-personnel')
    or (
      public.current_agent_app_role() = 'directeur'
      and ecole_id = public.current_agent_app_school_id()
    )
  );

drop policy if exists bilans_agents_write_school on public.bilans_agents_mensuels;
create policy bilans_agents_write_school on public.bilans_agents_mensuels
  for all to authenticated using (true) with check (true);


-- ----------------------------------------------------------------------------
-- 6. GRANTS (PostgREST)
-- ----------------------------------------------------------------------------

grant usage on schema public to authenticated;
grant select on public.schools to anon, authenticated;
grant insert, update, delete on public.schools to authenticated;
grant execute on function public.create_autonomous_school(text, text) to authenticated;
-- Profils : update uniquement par colonnes, `role` reste réservé à la RPC
-- admin_update_profile() (sécurité : éviter l'élévation de privilèges).
grant select, insert on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (
  matricule, nom, prenom, nom_complet, sexe, date_naissance, niveau_etude,
  emploi, fonction, date_prise_service_ceb, ecole_id, ecole_nom, classe_id,
  classe_niveau, classe_tenue, whatsapp, telephone, full_name, gender,
  school_id, class_id, whatsapp_phone, signature_url, ecoles_encadrees,
  structure, followed_schools, identifiant, est_actif, lieu_travail,
  division_classe, derniere_activite, stamp_enabled, stamp_center_label,
  stamp_top_text
) on public.profiles to authenticated;
grant select, insert, update, delete on public.classes to authenticated;
grant select, insert, update, delete on public.students to authenticated;
grant select, insert, update, delete on public.grades to authenticated;
grant select, insert, update, delete on public.exam_blancs to authenticated;
grant select, insert, update, delete on public.exam_blanc_students to authenticated;
grant select, insert, update, delete on public.evaluator_codes to authenticated;
grant select, insert, update, delete on public.convocations to authenticated;
grant select, insert, update, delete on public.sync_queue to authenticated;
grant select, insert, update, delete on public.class_teachers to authenticated;
grant select, insert, update, delete on public.presences_agents to authenticated;
grant select, insert, update, delete on public.bilans_agents_mensuels to authenticated;
grant select on public.app_settings to authenticated;
grant select, insert, update, delete on public.annees_scolaires to authenticated;
grant select, insert, update, delete on public.matieres to authenticated;
grant select, insert, update, delete on public.pai to authenticated;
grant select, insert, update, delete on public.registre_configs to authenticated;
grant select, insert, update, delete on public.notes to authenticated;
grant select, insert, update, delete on public.presences to authenticated;
grant select, insert, update, delete on public.notes_examens_blancs to authenticated;
grant select, insert, update, delete on public.notes_sport_examens_blancs to authenticated;

-- Rafraîchissement immédiat du cache de l'API Supabase.
NOTIFY pgrst, 'reload schema';
