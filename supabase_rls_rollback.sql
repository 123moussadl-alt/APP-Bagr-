-- ============================================================================
-- ROLLBACK : restauration des politiques permissives
-- ============================================================================
-- A executer uniquement si la proposition (supabase_rls_proposal.sql) a ete
-- appliquee et provoque des blocages. Restaure l'etat actuel (using (true)).
-- ============================================================================

-- students
drop policy if exists students_write_roles on public.students;
drop policy if exists students_update_roles on public.students;
drop policy if exists students_delete_admins on public.students;
create policy students_write_staff on public.students for all to authenticated using (true) with check (true);

-- grades
drop policy if exists grades_write_roles on public.grades;
drop policy if exists grades_update_roles on public.grades;
drop policy if exists grades_delete_admins on public.grades;
create policy grades_write_staff on public.grades for all to authenticated using (true) with check (true);

-- classes
drop policy if exists classes_write_roles on public.classes;
drop policy if exists classes_update_roles on public.classes;
drop policy if exists classes_delete_admins on public.classes;
create policy classes_write_staff on public.classes for all to authenticated using (true) with check (true);

-- matieres
drop policy if exists matieres_write_roles on public.matieres;
create policy app_access on public.matieres for all to authenticated using (true) with check (true);

-- presences
drop policy if exists presences_write_roles on public.presences;
create policy app_access on public.presences for all to authenticated using (true) with check (true);

-- notes
drop policy if exists notes_write_roles on public.notes;
create policy app_access on public.notes for all to authenticated using (true) with check (true);

-- exam_blancs
drop policy if exists exam_blancs_write_roles on public.exam_blancs;
create policy exam_blancs_write_staff on public.exam_blancs for all to authenticated using (true) with check (true);

-- mutuelle
drop policy if exists mutuelle_write_roles on public.mutuelle_cotisations;
create policy app_access on public.mutuelle_cotisations for all to authenticated using (true) with check (true);

-- Note : verifier que les noms de politiques correspondent a ceux en production
-- avant d'executer. Sauvegarder d'abord la base (backup Supabase).