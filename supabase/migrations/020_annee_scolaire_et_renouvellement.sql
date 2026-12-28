-- 020 — Année scolaire automatique & renouvellement d'abonnement.
-- Idempotent. Ne supprime aucune donnée existante.
-- Intègre aussi toutes les colonnes/règles de 012_mutuelle.sql.

-- ============================================================================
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

-- Tous les comptes déjà activés reçoivent l'année scolaire 2026-2027 (aucun blocage).
update public.profiles
set annee_scolaire_active = '2026-2027'
where coalesce(est_actif, true) = true
  and coalesce(is_active, true) = true
  and lower(coalesce(statut, '')) not in ('inactif', 'désactivé', 'desactive', 'deactivated');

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
  if (coalesce(new.est_actif, false) = true or coalesce(new.is_active, false) = true) then
    if (tg_op = 'INSERT') then
      if (new.annee_scolaire_active is null or btrim(new.annee_scolaire_active) = '') then
        new.annee_scolaire_active := v_current;
      end if;
    else
      if (coalesce(old.est_actif, false) = false and coalesce(old.is_active, false) = false)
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