-- Statut de compte : désactivation sûre (affectation hors province) et
-- réactivation. Aucune donnée pédagogique n'est concernée.
-- Cette migration est optionnelle au démarrage : le client bascule sur un
-- marqueur local si elle n'a pas encore été exécutée.

alter table public.profiles
  add column if not exists statut text,
  add column if not exists is_active boolean default true;

-- Autorise la mise à jour des colonnes de statut (les politiques RLS restent
-- maîtresses). Sans ce grant, un agent ne peut pas désactiver son propre compte.
grant update (est_actif, is_active, statut) on public.profiles to authenticated;

-- RPC sécurité-definer : permet à un compte de se désactiver lui-même, au
-- Directeur de gérer les comptes de son école et au Super Admin de gérer tous
-- les comptes. Elle ne supprime jamais élèves, notes, classes ni affectations :
-- la libération de `class_teachers` est faite côté client, uniquement sur le
-- lien d'affectation.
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

  -- Super Admin : tous les comptes. Chaque utilisateur : uniquement sa propre
  -- désactivation (jamais sa réactivation). Directeur / personnel d'encadrement :
  -- les comptes de son école.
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

  return found;
end;
$$;

revoke all on function public.set_account_active(uuid, boolean) from public, anon;
grant execute on function public.set_account_active(uuid, boolean) to authenticated;

-- Vérification des doublons avant inscription : le visiteur n'est pas encore
-- authentifié et ne peut donc pas lire `profiles` (RLS). Cette fonction
-- SECURITY DEFINER ne renvoie qu'un booléen, jamais les données des comptes.
create or replace function public.account_exists(
  p_identifiant text,
  p_whatsapp text,
  p_matricule text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_id text := lower(trim(coalesce(p_identifiant, '')));
  v_mat text := lower(trim(coalesce(p_matricule, '')));
  v_phone text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
begin
  return exists (
    select 1
    from public.profiles p
    where (v_id <> '' and lower(trim(coalesce(p.identifiant, ''))) = v_id)
       or (v_mat <> '' and lower(trim(coalesce(p.matricule, ''))) = v_mat)
       or (
         v_phone <> '' and v_phone in (
           regexp_replace(coalesce(p.whatsapp_phone, ''), '\D', '', 'g'),
           regexp_replace(coalesce(p.whatsapp, ''), '\D', '', 'g'),
           regexp_replace(coalesce(p.telephone, ''), '\D', '', 'g')
         )
       )
  );
end;
$$;

revoke all on function public.account_exists(text, text, text) from public;
grant execute on function public.account_exists(text, text, text) to anon, authenticated;
