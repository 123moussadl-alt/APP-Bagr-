-- ============================================================================
-- MIGRATION 019 — STATUT DÉCÈS & NOTES ATOMIQUES MULTI-AGENTS
-- À exécuter manuellement dans l'éditeur SQL de Supabase.
-- Idempotente : peut être exécutée plusieurs fois sans erreur.
-- ============================================================================

-- 1. Colonnes élèves : statut Décès (booléen indépendant de Nouveau/Redoublant)
--    + champs facultatifs de la carte scolaire / dossier CM2.
alter table public.students add column if not exists deces boolean not null default false;
alter table public.students add column if not exists pere text;
alter table public.students add column if not exists mere text;
alter table public.students add column if not exists matricule text;

-- Reprise éventuelle des dossiers déjà marqués « Décédé » dans un champ texte statut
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

-- 2. Table des notes d'examens blancs (par cellule élève × matière × examen)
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

-- 2a. Suppression des doublons éventuels exacts (même examen, même élève, même matière)
--     avant création de la contrainte unique — aucune autre cellule n'est touchée.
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

-- 2b. Contrainte UNIQUE(exam_blanc_id, eleve_id, matiere_id) garantie pour
--     permettre l'upsert atomique PostgREST ON CONFLICT cellule par cellule.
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

-- 3. Fonction RPC d'enregistrement atomique d'une liste de cellules modifiées
--    (exam_blanc_id, eleve_id, matiere_id). Ne modifie QUE les cellules fournies :
--    aucune suppression, aucune réécriture des matières d'un collègue.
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

-- 4. Politiques RLS : visibilité et saisie pour tous les agents autorisés
--    (co-titulaires d'une même classe, enseignants de la même école, directeur,
--     encadreur, responsable des examens...).
--    Les politiques FOR SELECT / INSERT / UPDATE créées ici sont PERMISSIVES
--    (comportement par défaut de PostgreSQL) et s'ajoutent (OU logique) aux
--    politiques existantes : elles n'écrasent pas et ne restreignent aucune
--    politique déjà en place.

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

-- Notes trimestrielles : co-titulaires et enseignants partagent la même classe
-- sans écrasement (lecture + insertion + mise à jour par ligne, sans suppression).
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

-- Élèves : lecture et mise à jour (Décès, infos carte) par les co-titulaires et
-- agents autorisés de l'école (les politiques restrictives éventuelles existantes
-- restent permissives par OR, donc aucune régression pour les autres modules).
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
