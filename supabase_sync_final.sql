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