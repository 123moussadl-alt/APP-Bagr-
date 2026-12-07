-- Deactivate an account and release only its class-teacher links in one
-- transaction. Student, note, grade, and class rows remain untouched.
create or replace function public.set_account_active(p_profile_id uuid, p_active boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_caller_role text;
  v_caller_school uuid;
  v_target_school uuid;
  v_target_exists boolean;
begin
  if v_caller is null then
    raise exception 'Authentification requise' using errcode = '42501';
  end if;

  select p.role::text, coalesce(p.school_id, p.ecole_id)
    into v_caller_role, v_caller_school
  from public.profiles p
  where p.id = v_caller;

  select coalesce(p.school_id, p.ecole_id), true
    into v_target_school, v_target_exists
  from public.profiles p
  where p.id = p_profile_id;

  if not coalesce(v_target_exists, false) then
    raise exception 'Compte introuvable' using errcode = 'P0002';
  end if;

  if not (
    public.is_principal_admin()
    or (v_caller = p_profile_id and p_active = false)
    or (
      v_caller_role in ('directeur', 'chef_ceb', 'chef_personnel', 'chef-personnel', 'encadreur', 'statisticien')
      and v_caller_school is not null
      and v_target_school = v_caller_school
    )
  ) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;

  update public.profiles
  set est_actif = p_active,
      is_active = p_active,
      statut = case when p_active then null else 'inactif' end
  where id = p_profile_id;

  if not found then
    raise exception 'Compte introuvable' using errcode = 'P0002';
  end if;

  if not p_active then
    delete from public.class_teachers
    where teacher_id = p_profile_id;
  end if;

  return true;
end;
$$;

revoke all on function public.set_account_active(uuid, boolean) from public, anon;
grant execute on function public.set_account_active(uuid, boolean) to authenticated;
