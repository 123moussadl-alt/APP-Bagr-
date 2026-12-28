-- Migration 018 : Codes école aléatoires (format XXX-XXXX)
-- Charset : ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (sans 0, O, 1, I, L)
-- Format : XXX-XXXX (ex. BAG-7K4M)

-- 1. Fonction pour générer un suffixe aléatoire de 4 caractères
create or replace function public.random_school_code_suffix()
returns text language sql immutable as $$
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

-- 2. Mise à jour de la table schools : ajout de la colonne code_ecole si inexistante
alter table public.schools add column if not exists code_ecole text;

-- 3. Mise à jour du trigger set_school_code_ecole pour attribuer un code aléatoire
create or replace trigger set_school_code_ecole
before insert on public.schools
for each row
execute function public.set_school_code_ecole();

-- 4. Fonction trigger pour définir le code école au moment de l'insertion
create or replace function public.set_school_code_ecole()
returns trigger language sql stable as $$
begin
  -- Si code_ecole non défini, générer un code aléatoire avec préfixe basé sur le nom de l'école
  if new.code_ecole is null then
    -- Utiliser les 3 premières lettres du nom de l'école (majuscules) + tiret + suffixe aléatoire de 4 chars
    new.code_ecole := upper(left(coalesce(new.name, 'ECOL'), 3)) || '-' || public.random_school_code_suffix();
  end if;
  return new;
end;
$$;