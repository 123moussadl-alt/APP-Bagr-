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
