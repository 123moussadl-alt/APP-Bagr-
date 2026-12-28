-- ============================================================================
-- 018 — Codes Écoles aléatoires et imprévisibles
-- ============================================================================
-- Script idempotent et NON DESTRUCTIF :
--   * aucun DROP / TRUNCATE / DELETE sur les tables existantes ;
--   * les comptes, écoles, classes, élèves et notes restent intacts ;
--   * remplace les codes séquentiels (BAG-01, BAG-02, …) par des codes
--     alphanumériques aléatoires de 4 caractères (BAG-7K4M, ECO-9P2X, …)
--     en évitant les caractères ambigus 0/O et 1/I/L ;
--   * le trigger de génération automatique produit désormais des codes
--     aléatoires avec vérification d'unicité dans public.schools.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Fonction utilitaire : génération d'un suffixe aléatoire de 4 caractères
--    (sans 0, O, 1, I, L)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 2. Attribution de nouveaux codes aléatoires aux écoles existantes dont le
--    code est séquentiel (format XXX-NN) ou vide. Les codes non séquentiels
--    déjà saisis sont conservés.
-- ----------------------------------------------------------------------------
do $$
declare
  rec record;
  base text;
  candidate text;
  attempts integer;
begin
  -- Normalise en majuscules les codes déjà saisis.
  update public.schools
  set code_ecole = upper(btrim(code_ecole))
  where code_ecole is not null
    and code_ecole <> upper(btrim(code_ecole));

  -- Vider les doublons (aucune suppression de données).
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
    update public.schools
    set code_ecole = candidate
    where id = rec.id;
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
    update public.schools
    set code_ecole = candidate
    where id = rec.id;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Mise à jour du trigger : génération aléatoire pour les nouvelles écoles
-- ----------------------------------------------------------------------------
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

-- Rafraîchissement du cache de l'API Supabase.
notify pgrst, 'reload schema';
