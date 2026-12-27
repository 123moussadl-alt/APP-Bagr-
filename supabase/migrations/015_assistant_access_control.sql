-- ============================================================================
-- 015 — Controle d'acces de l'assistant IA (option / abonnement)
-- Colonnes : profiles.assistant_enabled, schools.assistant_enabled
-- RPC : admin_toggle_assistant(target_user_id, enabled)
--       admin_toggle_school_assistant(target_school_id, enabled)
-- Cette migration est FOURNIE mais NON APPLIQUEE a la production.
-- Appliquer uniquement apres validation explicite.
-- ============================================================================

alter table public.profiles
  add column if not exists assistant_enabled boolean not null default false;

alter table public.schools
  add column if not exists assistant_enabled boolean not null default false;

create or replace function public.admin_toggle_assistant(
  target_user_id uuid,
  enabled boolean
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_role text;
  updated_rows integer;
begin
  select p.role into caller_role
  from public.profiles p
  where p.id = auth.uid();

  if caller_role is distinct from 'super_admin' then
    raise exception 'Acces reserve au super administrateur.';
  end if;

  update public.profiles
     set assistant_enabled = coalesce(enabled, false)
   where id = target_user_id;
  get diagnostics updated_rows = row_count;
  return updated_rows > 0;
end;
$$;

create or replace function public.admin_toggle_school_assistant(
  target_school_id uuid,
  enabled boolean
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_role text;
  updated_rows integer;
begin
  select p.role into caller_role
  from public.profiles p
  where p.id = auth.uid();

  if caller_role is distinct from 'super_admin' then
    raise exception 'Acces reserve au super administrateur.';
  end if;

  update public.schools
     set assistant_enabled = coalesce(enabled, false)
   where id = target_school_id;
  get diagnostics updated_rows = row_count;
  return updated_rows > 0;
end;
$$;

revoke all on function public.admin_toggle_assistant(uuid, boolean) from public;
revoke all on function public.admin_toggle_school_assistant(uuid, boolean) from public;
grant execute on function public.admin_toggle_assistant(uuid, boolean) to authenticated;
grant execute on function public.admin_toggle_school_assistant(uuid, boolean) to authenticated;

-- Lecture : le profil peut lire son propre drapeau ; les administrateurs
-- lisent tous les drapeaux (meme politique que la lecture des profils).
drop policy if exists profiles_assistant_enabled_read on public.profiles;
create policy profiles_assistant_enabled_read on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role = 'super_admin'
    )
  );
