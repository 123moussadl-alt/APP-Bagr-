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
