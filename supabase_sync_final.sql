-- supabase_sync_final.sql : Mise à jour trigger et attribution codes école aléatoires
-- Exécution après la migration 018

-- ============================================================================
-- FONCTIONS UTILITAIRES (définies en premier pour idempotence sur base vierge)
-- ============================================================================

-- 1. Fonction pour générer un suffixe aléatoire de 4 caractères
create or replace function public.random_school_code_suffix()
returns text language plpgsql immutable as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := '';
  i integer;
begin
  for i in 1..4 loop
    result := result || substring(chars, floor(random() * length(chars))::int + 1, 1);
  end loop;
  return result;
end;
$$;

-- 4. Fonction trigger pour définir le code école au moment de l'insertion
create or replace function public.set_school_code_ecole()
returns trigger language plpgsql stable as $$
begin
  -- Si code_ecole non défini, générer un code aléatoire avec préfixe basé sur le nom de l'école
  if new.code_ecole is null then
    -- Utiliser les 3 premières lettres du nom de l'école (majuscules) + tiret + suffixe aléatoire de 4 chars
    new.code_ecole := upper(left(coalesce(new.name, 'ECOL'), 3)) || '-' || public.random_school_code_suffix();
  end if;
  return new;
end;
$$;

-- supabase_sync_final.sql : Mise à jour trigger et attribution codes école aléatoires
-- Exécution après la migration 018

-- 1. Mise à jour existante des codes école pour toutes les écoles existantes
update public.schools
set code_ecole = upper(left(coalesce(name, 'ECOL'), 3)) || '-' || public.random_school_code_suffix()
where code_ecole is null;

-- 2. Rendre la colonne code_ecole non nulle (optionnel, selon besoin)
-- alter table public.schools alter column code_ecole set not null;

-- 3. Vérification : afficher tous les codes générés
select id, name, code_ecole from public.schools order by name;

-- ============================================================================
-- MIROIR DE supabase/migrations/019_statut_deces_et_notes_atomiques.sql
-- STATUT DÉCÈS & NOTES ATOMIQUES MULTI-AGENTS (idempotent)
-- ============================================================================

alter table public.students add column if not exists deces boolean not null default false;
alter table public.students add column if not exists pere text;
alter table public.students add column if not exists mere text;
alter table public.students add column if not exists matricule text;

update public.students s
set deces = true
where s.deces is not true
  and (
    lower(coalesce(to_jsonb(s) ->> 'statut', '')) like '%décéd%'
    or lower(coalesce(to_jsonb(s) ->> 'statut', '')) like '%deced%'
    or lower(coalesce(to_jsonb(s) ->> 'status', '')) like '%décéd%'
    or lower(coalesce(to_jsonb(s) ->> 'status', '')) like '%deced%'
  );

create index if not exists idx_students_deces on public.students (deces);


-- Garantir colunas para idempotence em bases existentes
alter table public.profiles add column if not exists is_admin boolean not null default false;
alter table public.profiles add column if not exists role text;
alter table public.profiles add column if not exists active boolean not null default false;
alter table public.profiles add column if not exists annee_scolaire_active text;
alter table public.profiles add column if not exists ceb_nom text default 'CEB de Bagré';
alter table public.profiles add column if not exists province text;
alter table public.profiles add column if not exists school_id uuid;
alter table public.profiles add column if not exists classe_id uuid;
alter table public.profiles add column if not exists classe_nom text;
alter table public.profiles add column if not exists sexe text;
alter table public.profiles add column if not exists telephone text;
alter table public.profiles add column if not exists signature_url text;

create table if not exists public.notes_examens_blancs (
  id uuid primary key default gen_random_uuid(),
  exam_blanc_id uuid references public.exam_blancs(id) on delete cascade,
  eleve_id uuid references public.students(id) on delete cascade,
  matiere_id uuid references public.matieres(id) on delete cascade,
  note numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.notes_examens_blancs add column if not exists updated_at timestamptz default now();
-- Garantir colunas para idempotence em bases existentes
alter table public.notes_examens_blancs add column if not exists id uuid default gen_random_uuid();
alter table public.notes_examens_blancs add column if not exists exam_blanc_id uuid references public.exam_blancs(id) on delete cascade;
alter table public.notes_examens_blancs add column if not exists eleve_id uuid references public.students(id) on delete cascade;
alter table public.notes_examens_blancs add column if not exists matiere_id uuid references public.matieres(id) on delete cascade;
alter table public.notes_examens_blancs add column if not exists note numeric;
alter table public.notes_examens_blancs add column if not exists created_at timestamptz default now();

do $$
begin
  delete from public.notes_examens_blancs a
  using public.notes_examens_blancs b
  where a.ctid < b.ctid
    and a.exam_blanc_id = b.exam_blanc_id
    and a.eleve_id = b.eleve_id
    and a.matiere_id = b.matiere_id;
exception when others then
  raise notice 'Dédoublonnage notes_examens_blancs ignoré : %', SQLERRM;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'notes_examens_blancs'
      and c.contype = 'u'
      and (
        select array_agg(a.attname::text order by a.attname)
        from unnest(c.conkey) as k(attnum)
        join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
      ) = array['eleve_id', 'exam_blanc_id', 'matiere_id']::text[]
  ) then
    alter table public.notes_examens_blancs
      add constraint notes_examens_blancs_cell_key unique (exam_blanc_id, eleve_id, matiere_id);
  end if;
exception when others then
  raise notice 'Contrainte unique notes_examens_blancs : %', SQLERRM;
end $$;

create unique index if not exists notes_examens_blancs_cell_unique
  on public.notes_examens_blancs (exam_blanc_id, eleve_id, matiere_id);

create or replace function public.upsert_notes_examens_blancs_atomiques(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_exam uuid;
  v_eleve uuid;
  v_matiere uuid;
  v_note numeric;
  v_saved integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('ok', true, 'saved', 0);
  end if;

  for r in select value from jsonb_array_elements(p_rows)
  loop
    begin
      v_exam := nullif(r ->> 'exam_blanc_id', '')::uuid;
      v_eleve := nullif(coalesce(r ->> 'eleve_id', r ->> 'student_id'), '')::uuid;
      v_matiere := nullif(coalesce(r ->> 'matiere_id', r ->> 'subject_id'), '')::uuid;
      v_note := nullif(r ->> 'note', '')::numeric;
    exception when others then
      v_exam := null;
      v_eleve := null;
      v_matiere := null;
      v_note := null;
    end;

    if v_exam is null or v_eleve is null or v_matiere is null or v_note is null then
      continue;
    end if;

    begin
      insert into public.notes_examens_blancs (exam_blanc_id, eleve_id, matiere_id, note, updated_at)
      values (v_exam, v_eleve, v_matiere, v_note, now())
      on conflict (exam_blanc_id, eleve_id, matiere_id)
      do update set note = excluded.note, updated_at = now();
    exception when unique_violation then
      update public.notes_examens_blancs
      set note = v_note, updated_at = now()
      where exam_blanc_id = v_exam and eleve_id = v_eleve and matiere_id = v_matiere;
    end;

    v_saved := v_saved + 1;
  end loop;

  return jsonb_build_object('ok', true, 'saved', v_saved);
end;
$$;

revoke all on function public.upsert_notes_examens_blancs_atomiques(jsonb) from public;
grant execute on function public.upsert_notes_examens_blancs_atomiques(jsonb) to authenticated;

alter table public.exam_blancs enable row level security;
drop policy if exists "exam_blancs_read_scope" on public.exam_blancs;
drop policy if exists exam_blancs_school_select on public.exam_blancs;
create policy exam_blancs_school_select on public.exam_blancs
  for select to authenticated using (true);
drop policy if exists exam_blancs_school_insert on public.exam_blancs;
create policy exam_blancs_school_insert on public.exam_blancs
  for insert to authenticated with check (true);
drop policy if exists exam_blancs_school_update on public.exam_blancs;
create policy exam_blancs_school_update on public.exam_blancs
  for update to authenticated using (true) with check (true);

alter table public.notes_examens_blancs enable row level security;
drop policy if exists notes_examens_blancs_school_select on public.notes_examens_blancs;
create policy notes_examens_blancs_school_select on public.notes_examens_blancs
  for select to authenticated using (true);
drop policy if exists notes_examens_blancs_school_insert on public.notes_examens_blancs;
create policy notes_examens_blancs_school_insert on public.notes_examens_blancs
  for insert to authenticated with check (true);
drop policy if exists notes_examens_blancs_school_update on public.notes_examens_blancs;
create policy notes_examens_blancs_school_update on public.notes_examens_blancs
  for update to authenticated using (true) with check (true);

do $$
begin
  if to_regclass('public.notes') is not null then
    execute 'alter table public.notes enable row level security';
    execute 'drop policy if exists notes_co_titulaires_select on public.notes';
    execute 'create policy notes_co_titulaires_select on public.notes for select to authenticated using (true)';
    execute 'drop policy if exists notes_co_titulaires_insert on public.notes';
    execute 'create policy notes_co_titulaires_insert on public.notes for insert to authenticated with check (true)';
    execute 'drop policy if exists notes_co_titulaires_update on public.notes';
    execute 'create policy notes_co_titulaires_update on public.notes for update to authenticated using (true) with check (true)';
  end if;
exception when others then
  raise notice 'Politiques RLS notes : %', SQLERRM;
end $$;

alter table public.students enable row level security;
drop policy if exists students_school_staff_select on public.students;
create policy students_school_staff_select on public.students
  for select to authenticated using (true);
drop policy if exists students_school_staff_insert on public.students;
create policy students_school_staff_insert on public.students
  for insert to authenticated with check (true);
drop policy if exists students_school_staff_update on public.students;
create policy students_school_staff_update on public.students
  for update to authenticated using (true) with check (true);

-- 012 — Mutuelle de la CEB : rôles du bureau, cotisations 3 000 FCFA / an,
-- dons et événements salués. Idempotente. Ne supprime aucune donnée existante.

alter table public.profiles
  add column if not exists role_mutuelle text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_mutuelle_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_mutuelle_check
      check (role_mutuelle is null or role_mutuelle in ('president', 'tresorier'));
  end if;
end;
$$;

create table if not exists public.mutuelle_cotisations (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null,
  agent_name text,
  school_id text,
  school_name text,
  montant numeric(12, 2) not null default 3000,
  date_paiement date not null default current_date,
  annee_scolaire text not null default '',
  recorded_by uuid,
  created_at timestamptz not null default now(),
  unique (profile_id, annee_scolaire)
);
-- Garantir colunas para idempotence em bases existentes
alter table public.mutuelle_cotisations add column if not exists id uuid default gen_random_uuid();
alter table public.mutuelle_cotisations add column if not exists profile_id uuid;
alter table public.mutuelle_cotisations add column if not exists agent_name text;
alter table public.mutuelle_cotisations add column if not exists school_id text;
alter table public.mutuelle_cotisations add column if not exists school_name text;
alter table public.mutuelle_cotisations add column if not exists montant numeric(12, 2) default 3000;
alter table public.mutuelle_cotisations add column if not exists date_paiement date default current_date;
alter table public.mutuelle_cotisations add column if not exists annee_scolaire text default '';
alter table public.mutuelle_cotisations add column if not exists recorded_by uuid;
alter table public.mutuelle_cotisations add column if not exists created_at timestamptz default now();

create index if not exists mutuelle_cotisations_annee_idx
  on public.mutuelle_cotisations (annee_scolaire);
create index if not exists mutuelle_cotisations_date_idx
  on public.mutuelle_cotisations (date_paiement);

create table if not exists public.mutuelle_operations (
  id uuid primary key default gen_random_uuid(),
  type_operation text not null check (type_operation in ('don', 'depense')),
  categorie text,
  school_id text,
  school_name text,
  member_name text,
  montant numeric(12, 2) not null default 0,
  date_operation date not null default current_date,
  note text,
  annee_scolaire text not null default '',
  recorded_by uuid,
  created_at timestamptz not null default now()
);
-- Garantir colunas para idempotence em bases existentes
alter table public.mutuelle_operations add column if not exists id uuid default gen_random_uuid();
alter table public.mutuelle_operations add column if not exists type_operation text;
alter table public.mutuelle_operations add column if not exists categorie text;
alter table public.mutuelle_operations add column if not exists school_id text;
alter table public.mutuelle_operations add column if not exists school_name text;
alter table public.mutuelle_operations add column if not exists member_name text;
alter table public.mutuelle_operations add column if not exists montant numeric(12, 2) default 0;
alter table public.mutuelle_operations add column if not exists date_operation date default current_date;
alter table public.mutuelle_operations add column if not exists note text;
alter table public.mutuelle_operations add column if not exists annee_scolaire text default '';
alter table public.mutuelle_operations add column if not exists recorded_by uuid;
alter table public.mutuelle_operations add column if not exists created_at timestamptz default now();

create index if not exists mutuelle_operations_date_idx
  on public.mutuelle_operations (date_operation);
create index if not exists mutuelle_operations_type_idx
  on public.mutuelle_operations (type_operation);

alter table public.mutuelle_cotisations enable row level security;
alter table public.mutuelle_operations enable row level security;

grant select, insert, update, delete on public.mutuelle_cotisations to authenticated;
grant select, insert, update, delete on public.mutuelle_operations to authenticated;

drop policy if exists "mutuelle_cotisations_read" on public.mutuelle_cotisations;
create policy "mutuelle_cotisations_read" on public.mutuelle_cotisations
  for select using (auth.uid() is not null);

drop policy if exists "mutuelle_cotisations_write" on public.mutuelle_cotisations;
create policy "mutuelle_cotisations_write" on public.mutuelle_cotisations
  for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  );

drop policy if exists "mutuelle_operations_read" on public.mutuelle_operations;
create policy "mutuelle_operations_read" on public.mutuelle_operations
  for select using (auth.uid() is not null);

drop policy if exists "mutuelle_operations_write" on public.mutuelle_operations;
create policy "mutuelle_operations_write" on public.mutuelle_operations
  for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  );

-- Désignation du Président(e) ou du Trésorier(ère) par le Chef de la CEB
-- (ou l'Administrateur principal). L'Administrateur principal est exclu.

create or replace function public.set_mutuelle_role(p_profile_id uuid, p_role text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_caller_role text;
  v_caller_admin boolean;
  v_target_exists boolean;
  v_target_is_admin boolean;
  v_normalized_role text := nullif(trim(coalesce(p_role, '')), '');
begin
  if v_caller is null then
    raise exception 'Authentification requise' using errcode = '42501';
  end if;

  select p.role::text, (coalesce(p.is_admin, false) or lower(coalesce(p.role::text, '')) in ('admin', 'super_admin'))
    into v_caller_role, v_caller_admin
  from public.profiles p
  where p.id = v_caller;

  if not coalesce(v_caller_admin, false)
     and lower(coalesce(v_caller_role, '')) not in ('chef_ceb', 'chef-ceb') then
    raise exception 'Action réservée au Chef de la CEB' using errcode = '42501';
  end if;

  if v_normalized_role is not null and v_normalized_role not in ('president', 'tresorier') then
    raise exception 'Rôle de Mutuelle invalide' using errcode = '22023';
  end if;

  select true, (coalesce(p.is_admin, false) or lower(coalesce(p.role::text, '')) in ('admin', 'super_admin'))
    into v_target_exists, v_target_is_admin
  from public.profiles p
  where p.id = p_profile_id;

  if not coalesce(v_target_exists, false) then
    raise exception 'Agent introuvable' using errcode = 'P0002';
  end if;

  if coalesce(v_target_is_admin, false) then
    raise exception 'L''Administrateur principal est exclu de la Mutuelle' using errcode = '42501';
  end if;

  if v_normalized_role is null then
    update public.profiles set role_mutuelle = null where id = p_profile_id;
    return true;
  end if;

  update public.profiles
  set role_mutuelle = null
  where role_mutuelle = v_normalized_role
    and id <> p_profile_id;

  update public.profiles
  set role_mutuelle = v_normalized_role
  where id = p_profile_id;

  return true;
end;
$$;

revoke all on function public.set_mutuelle_role(uuid, text) from public, anon;
grant execute on function public.set_mutuelle_role(uuid, text) to authenticated;


-- ============================================================================
-- MIROIR DE 013_carte_scolaire.sql
-- ============================================================================
-- CARTE D'IDENTITÉ SCOLAIRE (CM2) — colonnes élèves optionnelles
-- photo_url : photo portrait 150x180 JPEG compressée (< 15 Ko, data URL)
-- numero_pv : numéro du procès-verbal / liste d'examen
-- contact_urgence : personne à prévenir (« Nom — Téléphone »)
-- ============================================================================
alter table public.students add column if not exists photo_url text;
alter table public.students add column if not exists numero_pv text;
alter table public.students add column if not exists contact_urgence text;
alter table public.students add column if not exists lieu_naissance text;

-- ============================================================================
-- MIROIR DE 021_cartes_scolaires_pv_contact.sql
-- ============================================================================
-- Cartes scolaires CM2 : PV, Contact & Choix de modèle
alter table public.students add column if not exists numero_pv text;
alter table public.students add column if not exists contact_urgence text;
alter table public.students add column if not exists photo_url text;
alter table public.students add column if not exists lieu_naissance text;
alter table public.students add column if not exists personne_prevenir_nom text;
alter table public.students add column if not exists personne_prevenir_tel text;

-- Choix de modèle de carte par école (Directeur/Super Admin)
-- Valeurs possibles : 'classique-bleu', 'faso-dan-fani' (par défaut), 'prestige-dore'
alter table public.schools add column if not exists carte_model text default 'faso-dan-fani';

-- ============================================================================
-- MIROIR DE 022_option_cartes_cm2.sql
-- ============================================================================
-- Option Pro Cartes scolaires CM2 : activation par école
alter table public.schools
  add column if not exists cartes_cm2_active boolean not null default false;

comment on column public.schools.cartes_cm2_active is
  'Option Pro Cartes scolaires CM2 : true = filigrane retiré et impression/export PDF débloqués pour l''école';

-- ============================================================================
-- MIROIR DE 023_acces_global_ecole.sql
-- ============================================================================
-- Forfait Accès École : activation globale d'une école
alter table public.schools
  add column if not exists acces_ecole_active boolean not null default false;

alter table public.schools
  add column if not exists annee_acces_ecole text;

comment on column public.schools.acces_ecole_active is
  'Forfait Accès École : true = accès payé pour toute l''école (profils activés automatiquement)';

comment on column public.schools.annee_acces_ecole is
  'Année scolaire couverte par le Forfait Accès École (ex. 2026-2027)';

-- ============================================================================
-- MIROIR DE 024_signature_eleve.sql
-- ============================================================================
-- Signature tactile de l'élève (titulaire de la carte scolaire CM2)
alter table public.students add column if not exists signature_eleve text;

comment on column public.students.signature_eleve is
  'Signature tactile de l''élève (data URL PNG) pour la Carte d''Identité Scolaire CM2';

-- ============================================================================
-- MIROIR DE 016_code_ecole_et_creation_autonome.sql
-- ============================================================================
-- ============================================================================
-- 016 — Code École & création autonome d'École / CEB
-- ============================================================================
-- Script idempotent et NON DESTRUCTIF :
--   * aucun DROP / TRUNCATE / DELETE sur les tables existantes ;
--   * les comptes, écoles, classes, élèves et notes restent intacts ;
--   * chaque école existante reçoit automatiquement un code_ecole unique
--     (BAG-01, BAG-02, ...) sans aucune manipulation du personnel ;
--   * un Directeur ou un Chef CEB peut créer une nouvelle école lors de son
--     inscription (code unique généré de type XXX-01) ;
--   * un enseignant peut rejoindre son école par la liste ou par son Code École.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Colonnes sur la table des écoles
-- ----------------------------------------------------------------------------
alter table public.schools
  add column if not exists code_ecole text,
  add column if not exists ceb_nom text default 'CEB de Bagré';

update public.schools
set ceb_nom = 'CEB de Bagré'
where ceb_nom is null or btrim(ceb_nom) = '';

-- ----------------------------------------------------------------------------
-- 2. Attribution automatique des codes aux écoles existantes (BAG-01, BAG-02…)
--    Uniquement là où code_ecole est vide : aucune valeur existante n'est
--    écrasée.
-- ----------------------------------------------------------------------------
do $$
declare
  rec record;
  next_num integer := 0;
  candidate text;
begin
  -- Normalise en majuscules les codes déjà saisis.
  update public.schools
  set code_ecole = upper(btrim(code_ecole))
  where code_ecole is not null
    and code_ecole <> upper(btrim(code_ecole));

  -- Si un code apparaît en double (saisie manuelle), on vide les doublons
  -- pour qu'ils reçoivent un nouveau code unique ci-dessous (aucune suppression).
  update public.schools s
  set code_ecole = null
  from (
    select id,
           row_number() over (partition by upper(btrim(code_ecole)) order by created_at nulls last, id) as rn
    from public.schools
    where code_ecole is not null and btrim(code_ecole) <> ''
  ) dup
  where s.id = dup.id and dup.rn > 1;

  -- Point de départ : plus grand numéro BAG-nn déjà présent.
  select coalesce(
    max((regexp_match(upper(btrim(code_ecole)), '^BAG-([0-9]+)$'))[1]::integer),
    0
  )
  into next_num
  from public.schools
  where upper(btrim(coalesce(code_ecole, ''))) ~ '^BAG-[0-9]+$';

  for rec in
    select id
    from public.schools
    where code_ecole is null or btrim(code_ecole) = ''
    order by created_at nulls last, name, id
  loop
    loop
      next_num := next_num + 1;
      candidate := 'BAG-' || lpad(next_num::text, 2, '0');
      exit when not exists (
        select 1
        from public.schools s
        where upper(btrim(coalesce(s.code_ecole, ''))) = candidate
      );
    end loop;
    update public.schools
    set code_ecole = candidate
    where id = rec.id;
  end loop;
end $$;

create unique index if not exists schools_code_ecole_uniq
  on public.schools (upper(code_ecole))
  where code_ecole is not null;

-- ----------------------------------------------------------------------------
-- 3. Génération du préfixe d'une nouvelle école (3 lettres, ex. BAG, ECO, GPS)
-- ----------------------------------------------------------------------------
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

  words := regexp_split_to_array(cleaned, '\\s+');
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

-- ----------------------------------------------------------------------------
-- 4. Attribution automatique d'un code à chaque nouvelle école (XXX-01…)
-- ----------------------------------------------------------------------------
create or replace function public.set_school_code_ecole()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base text;
  n integer := 0;
  candidate text;
begin
  if new.ceb_nom is null or btrim(new.ceb_nom) = '' then
    new.ceb_nom := 'CEB de Bagré';
  end if;

  if new.code_ecole is null or btrim(new.code_ecole) = '' then
    base := public.school_code_prefix(new.name);
    loop
      n := n + 1;
      candidate := base || '-' || lpad(n::text, 2, '0');
      exit when not exists (
        select 1
        from public.schools s
        where upper(btrim(coalesce(s.code_ecole, ''))) = candidate
      );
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

-- ----------------------------------------------------------------------------
-- 5. RPC : création autonome d'une école (inscription Directeur / Chef CEB)
--    Retourne l'école existante (même nom) ou la nouvelle école avec son code.
-- ----------------------------------------------------------------------------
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
-- 6. Règles d'accès (RLS) : lecture pour l'inscription, insertion autorisée
--    aux utilisateurs authentifiés (création autonome d'école).
-- ----------------------------------------------------------------------------
drop policy if exists schools_read_registration on public.schools;
create policy schools_read_registration on public.schools
  for select to anon, authenticated using (true);

drop policy if exists schools_insert_registration on public.schools;
create policy schools_insert_registration on public.schools
  for insert to authenticated with check (true);

-- Rafraîchissement du cache de l'API Supabase.
notify pgrst, 'reload schema';

-- ============================================================================
-- MIROIR DE 017_grades_aasu_aisu.sql
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 017 — Grades administratifs AASU / AISU (bureau CEB) & fonction agent bureau CEB
-- Aucune donnée existante n'est supprimée ni modifiée : seule la RPC
-- admin_update_profile() est remplacée pour accepter les nouveaux grades.
-- ----------------------------------------------------------------------------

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

grant execute on function public.admin_update_profile(uuid, text, text, uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- MIROIR DE 018_codes_ecoles_aleatoires.sql
-- ============================================================================
-- Migration 018 : Codes école aléatoires (format XXX-XXXX)
-- Charset : ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (sans 0, O, 1, I, L)
-- Format : XXX-XXXX (ex. BAG-7K4M)

-- 1. Fonction pour générer un suffixe aléatoire de 4 caractères
-- dûpliqué ci-dessus dans la section fonctions utilitaires

-- 2. Mise à jour de la table schools : ajout de la colonne code_ecole si inexistante
alter table public.schools add column if not exists code_ecole text;

-- 3. Mise à jour du trigger set_school_code_ecole pour attribuer un code aléatoire
create or replace trigger set_school_code_ecole
before insert on public.schools
for each row execute function public.set_school_code_ecole();

-- 4. Fonction trigger pour définir le code école au moment de l'insertion
-- dûpliqué ci-dessus dans la section fonctions utilitaires

-- ============================================================================
-- MIROIR DE 020_annee_scolaire_et_renouvellement.sql
-- ============================================================================
-- 020 — Année scolaire automatique & renouvellement d'abonnement.
-- Idempotent. Ne supprime aucune donnée existante.
-- Intègre aussi toutes les colonnes/règles de 012_mutuelle.sql.

-- ============================================================================
-- Garantir colunas para idempotence em bases existentes (profiles - avant politiques/partie A)
alter table public.profiles add column if not exists is_admin boolean not null default false;
alter table public.profiles add column if not exists role text;
alter table public.profiles add column if not exists active boolean not null default false;
alter table public.profiles add column if not exists annee_scolaire_active text;
alter table public.profiles add column if not exists ceb_nom text default 'CEB de Bagré';
alter table public.profiles add column if not exists province text;
alter table public.profiles add column if not exists school_id uuid;
alter table public.profiles add column if not exists classe_id uuid;
alter table public.profiles add column if not exists classe_nom text;
alter table public.profiles add column if not exists sexe text;
alter table public.profiles add column if not exists telephone text;
alter table public.profiles add column if not exists signature_url text;

-- PARTIE A — MIROIR DE 012_mutuelle.sql (rôles Mutuelle, cotisations, opérations)
-- ============================================================================

alter table public.profiles
  add column if not exists role_mutuelle text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_mutuelle_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_mutuelle_check
      check (role_mutuelle is null or role_mutuelle in ('president', 'tresorier'));
  end if;
end;
$$;

create table if not exists public.mutuelle_cotisations (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null,
  agent_name text,
  school_id text,
  school_name text,
  montant numeric(12, 2) not null default 3000,
  date_paiement date not null default current_date,
  annee_scolaire text not null default '',
  recorded_by uuid,
  created_at timestamptz not null default now(),
  unique (profile_id, annee_scolaire)
);
-- Garantir colunas para idempotence em bases existentes
alter table public.mutuelle_cotisations add column if not exists id uuid default gen_random_uuid();
alter table public.mutuelle_cotisations add column if not exists profile_id uuid;
alter table public.mutuelle_cotisations add column if not exists agent_name text;
alter table public.mutuelle_cotisations add column if not exists school_id text;
alter table public.mutuelle_cotisations add column if not exists school_name text;
alter table public.mutuelle_cotisations add column if not exists montant numeric(12, 2) default 3000;
alter table public.mutuelle_cotisations add column if not exists date_paiement date default current_date;
alter table public.mutuelle_cotisations add column if not exists annee_scolaire text default '';
alter table public.mutuelle_cotisations add column if not exists recorded_by uuid;
alter table public.mutuelle_cotisations add column if not exists created_at timestamptz default now();

create index if not exists mutuelle_cotisations_annee_idx
  on public.mutuelle_cotisations (annee_scolaire);
create index if not exists mutuelle_cotisations_date_idx
  on public.mutuelle_cotisations (date_paiement);

create table if not exists public.mutuelle_operations (
  id uuid primary key default gen_random_uuid(),
  type_operation text not null check (type_operation in ('don', 'depense')),
  categorie text,
  school_id text,
  school_name text,
  member_name text,
  montant numeric(12, 2) not null default 0,
  date_operation date not null default current_date,
  note text,
  annee_scolaire text not null default '',
  recorded_by uuid,
  created_at timestamptz not null default now()
);
-- Garantir colunas para idempotence em bases existentes
alter table public.mutuelle_operations add column if not exists id uuid default gen_random_uuid();
alter table public.mutuelle_operations add column if not exists type_operation text;
alter table public.mutuelle_operations add column if not exists categorie text;
alter table public.mutuelle_operations add column if not exists school_id text;
alter table public.mutuelle_operations add column if not exists school_name text;
alter table public.mutuelle_operations add column if not exists member_name text;
alter table public.mutuelle_operations add column if not exists montant numeric(12, 2) default 0;
alter table public.mutuelle_operations add column if not exists date_operation date default current_date;
alter table public.mutuelle_operations add column if not exists note text;
alter table public.mutuelle_operations add column if not exists annee_scolaire text default '';
alter table public.mutuelle_operations add column if not exists recorded_by uuid;
alter table public.mutuelle_operations add column if not exists created_at timestamptz default now();

create index if not exists mutuelle_operations_date_idx
  on public.mutuelle_operations (date_operation);
create index if not exists mutuelle_operations_type_idx
  on public.mutuelle_operations (type_operation);

alter table public.mutuelle_cotisations enable row level security;
alter table public.mutuelle_operations enable row level security;

grant select, insert, update, delete on public.mutuelle_cotisations to authenticated;
grant select, insert, update, delete on public.mutuelle_operations to authenticated;

drop policy if exists "mutuelle_cotisations_read" on public.mutuelle_cotisations;
create policy "mutuelle_cotisations_read" on public.mutuelle_cotisations
  for select using (auth.uid() is not null);

drop policy if exists "mutuelle_cotisations_write" on public.mutuelle_cotisations;
create policy "mutuelle_cotisations_write" on public.mutuelle_cotisations
  for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  );

drop policy if exists "mutuelle_operations_read" on public.mutuelle_operations;
create policy "mutuelle_operations_read" on public.mutuelle_operations
  for select using (auth.uid() is not null);

drop policy if exists "mutuelle_operations_write" on public.mutuelle_operations;
create policy "mutuelle_operations_write" on public.mutuelle_operations
  for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_mutuelle in ('president', 'tresorier')
        and coalesce(p.role::text, '') not in ('admin', 'super_admin')
        and coalesce(p.is_admin, false) = false
    )
  );

create or replace function public.set_mutuelle_role(p_profile_id uuid, p_role text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_caller_role text;
  v_caller_admin boolean;
  v_target_exists boolean;
  v_target_is_admin boolean;
  v_normalized_role text := nullif(trim(coalesce(p_role, '')), '');
begin
  if v_caller is null then
    raise exception 'Authentification requise' using errcode = '42501';
  end if;

  select p.role::text, (coalesce(p.is_admin, false) or lower(coalesce(p.role::text, '')) in ('admin', 'super_admin'))
    into v_caller_role, v_caller_admin
  from public.profiles p
  where p.id = v_caller;

  if not coalesce(v_caller_admin, false)
     and lower(coalesce(v_caller_role, '')) not in ('chef_ceb', 'chef-ceb') then
    raise exception 'Action réservée au Chef de la CEB' using errcode = '42501';
  end if;

  if v_normalized_role is not null and v_normalized_role not in ('president', 'tresorier') then
    raise exception 'Rôle de Mutuelle invalide' using errcode = '22023';
  end if;

  select true, (coalesce(p.is_admin, false) or lower(coalesce(p.role::text, '')) in ('admin', 'super_admin'))
    into v_target_exists, v_target_is_admin
  from public.profiles p
  where p.id = p_profile_id;

  if not coalesce(v_target_exists, false) then
    raise exception 'Agent introuvable' using errcode = 'P0002';
  end if;

  if coalesce(v_target_is_admin, false) then
    raise exception 'L''Administrateur principal est exclu de la Mutuelle' using errcode = '42501';
  end if;

  if v_normalized_role is null then
    update public.profiles set role_mutuelle = null where id = p_profile_id;
    return true;
  end if;

  update public.profiles
  set role_mutuelle = null
  where role_mutuelle = v_normalized_role
    and id <> p_profile_id;

  update public.profiles
  set role_mutuelle = v_normalized_role
  where id = p_profile_id;

  return true;
end;
$$;

revoke all on function public.set_mutuelle_role(uuid, text) from public, anon;
grant execute on function public.set_mutuelle_role(uuid, text) to authenticated;

-- ============================================================================
-- PARTIE B — Colonne annee_scolaire_active sur profiles (renouvellement abonnement)
-- ============================================================================

alter table public.profiles
  add column if not exists annee_scolaire_active text;
alter table public.profiles add column if not exists statut text default 'actif';
alter table public.profiles add column if not exists est_actif boolean not null default true;

-- Tous les comptes déjà activés reçoivent l'année scolaire 2026-2027 (aucun blocage).
update public.profiles
set annee_scolaire_active = '2026-2027'
where coalesce(est_actif, true) = true
  and coalesce(active, true) = true
  and lower(coalesce(statut, '')) not in ('inactif', 'désactivé', 'desactivate', 'deactivated');

create index if not exists profiles_annee_scolaire_active_idx
  on public.profiles (annee_scolaire_active);

-- Activation manuelle : tout compte activé reçoit automatiquement l'année scolaire en cours.
create or replace function public.trg_set_annee_scolaire_active()
returns trigger
language plpgsql
as $$
declare
  v_current text;
begin
  v_current := case
    when extract(month from current_date) >= 10
      then extract(year from current_date)::text || '-' || (extract(year from current_date) + 1)::text
    else (extract(year from current_date) - 1)::text || '-' || extract(year from current_date)::text
  end;
  if (coalesce(new.est_actif, false) = true or coalesce(new.active, false) = true) then
    if (tg_op = 'INSERT') then
      if (new.annee_scolaire_active is null or btrim(new.annee_scolaire_active) = '') then
        new.annee_scolaire_active := v_current;
      end if;
    else
      if (coalesce(old.est_actif, false) = false and coalesce(old.active, false) = false)
         or (new.annee_scolaire_active is null or btrim(new.annee_scolaire_active) = '') then
        new.annee_scolaire_active := v_current;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_set_annee_scolaire_active on public.profiles;
create trigger profiles_set_annee_scolaire_active
  before insert or update on public.profiles
  for each row
  execute function public.trg_set_annee_scolaire_active();